// Budget math. Pure functions over plain data, so they are easy to test.
//
// Only 'variable' categories feed the daily allowance. 'sinking' categories are the ones whose
// switch 「余った分を積み立てる」 is on (clothes, travel…): funds you save into and spend from in
// lumps, so a big purchase there never wrecks the month's daily number.

const pad = (n) => String(n).padStart(2, '0');

/** 'YYYY-MM' of a 'YYYY-MM-DD' date or a Date. */
export function monthOf(d) {
  if (typeof d === 'string') return d.slice(0, 7);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/** 'YYYY-MM-DD' in local time. */
export function isoDate(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

export function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/** The budget for one category in one month: the month's override, else the standard. */
export function budgetFor(budget, categoryId, month) {
  const o = budget.overrides?.[month];
  if (o && categoryId in o) return o[categoryId];
  return budget.standard?.[categoryId] ?? 0;
}

/** Spending per category for one month: { categoryId: yen }. */
export function spentByCategory(entries, month) {
  const out = {};
  for (const e of entries) {
    if (e.date.startsWith(month)) out[e.categoryId] = (out[e.categoryId] ?? 0) + e.amount;
  }
  return out;
}

/**
 * What rolls into `month` for one category, following its carry-over rule. A fund counts from
 * the month its switch was turned on (`category.fundFrom`), so turning it on never pulls in old
 * purchases; older data without one counts from the month budgeting started (`budget.startMonth`).
 * Used for funds; everyday leftovers carry as one sum through `carryIn`.
 */
export function carryInto(budget, category, entries, month) {
  const from = category.fundFrom ?? budget.startMonth;
  if (category.carryover === 'reset' || !from || month <= from) return 0;
  let carry = 0;
  for (let m = from; m < month; m = addMonths(m, 1)) {
    const left = carry + budgetFor(budget, category.id, m) - (spentByCategory(entries, m)[category.id] ?? 0);
    carry = category.carryover === 'surplus' ? Math.max(0, left) : left;
  }
  return carry;
}

/**
 * Where a fund stands in `month`: what was carried in, plus this month's amount, minus this month's
 * spending. It may go below zero (bought before it was full) and fills up again month by month.
 * A fund that was never given an amount nor switched on here (`fundFrom`) has no balance to show.
 * @returns {{ monthly:number, balance:number, shown:boolean, goal:{name:string, amount:number}|null, progress:number, monthsToGoal:number|null }}
 */
export function fundStatus({ budget, category, entries, month }) {
  const monthly = budgetFor(budget, category.id, month);
  const spent = spentByCategory(entries, month)[category.id] ?? 0;
  const balance = carryInto(budget, { ...category, carryover: 'both' }, entries, month) + monthly - spent;
  const goal = category.goal?.amount > 0 ? category.goal : null;
  const reached = goal ? balance >= goal.amount : false;
  return {
    monthly,
    balance,
    shown: monthly > 0 || !!category.fundFrom,
    goal,
    progress: goal ? Math.min(1, Math.max(0, balance / goal.amount)) : 0,
    monthsToGoal: goal && !reached && monthly > 0 ? Math.ceil((goal.amount - balance) / monthly) : null,
  };
}

/** Everyday categories: the ones that feed "Left for today". */
const everydayCategories = (categories) => categories.filter((c) => c.kind === 'variable' && !c.archived);

/** How everyday spending is budgeted. Older data has no `by`: then the categories count when any has a budget. */
function budgetedBy(budget, variable, month) {
  return budget.by ?? (variable.some((c) => budgetFor(budget, c.id, month) > 0) ? 'category' : 'total');
}

/** The one overall amount for `month`: that month's own (`overrides[month].__simple`), else the usual one. */
export function simpleFor(budget, month) {
  const v = budget.overrides?.[month]?.__simple ?? budget.simple;
  return v > 0 ? v : 0;
}

/** The month's everyday budget as set, before anything carried over. */
export function everydayBase({ budget, categories, month }) {
  const variable = everydayCategories(categories);
  if (budgetedBy(budget, variable, month) === 'total') return simpleFor(budget, month);
  return variable.reduce((s, c) => s + budgetFor(budget, c.id, month), 0);
}

/** Skips (money not spent and put toward a goal) that come off the everyday budget, per month. */
function everydaySkipsByMonth(skips, categories) {
  const notEveryday = new Set(categories.filter((c) => c.kind === 'sinking' || c.kind === 'fixed').map((c) => c.id));
  const out = {};
  for (const s of skips) if (!notEveryday.has(s.categoryId)) { const m = s.date.slice(0, 7); out[m] = (out[m] ?? 0) + s.amount; }
  return out;
}

/**
 * Where each month's everyday leftover went, while carry-over is on (`budget.carry = { on, from, to }`).
 * Counting starts with the month `from` (the month before the switch was turned on): each month's
 * everyday budget plus what it received, minus what it spent and what was put toward a goal
 * (skips), is its leftover. Only leftovers count: a month that goes over passes on nothing.
 * (Skips come out here at the end of the month even while `budget.skipsKeepBudget` keeps them off
 * the month's own numbers, so the same yen never reaches a goal twice.)
 * Normally the leftover goes on to the next month. From the month `to.from` on, it goes to the goal
 * `to.id` instead, and the next month starts from its own budget.
 * @returns {{ carry:number, routed:number, routedId:string|null, byMonth:Object<string, number> }}
 *   carry: what rolls into `month`; routed: what the goal has received before `month`.
 */
export function leftoverChain({ budget, categories, entries, skips = [], month }) {
  const on = !!budget.carry?.on;
  const from = on ? budget.carry.from : null;
  const to = on && budget.carry.to?.id ? budget.carry.to : null;
  const out = { carry: 0, routed: 0, routedId: to?.id ?? null, byMonth: {} };
  if (!from || month <= from) return out;
  const ids = new Set(everydayCategories(categories).map((c) => c.id));
  const spent = {};
  for (const e of entries) {
    const m = e.date.slice(0, 7);
    if (m >= from && m < month && ids.has(e.categoryId)) spent[m] = (spent[m] ?? 0) + e.amount;
  }
  const moved = everydaySkipsByMonth(skips, categories);
  let carry = 0;
  for (let m = from; m < month; m = addMonths(m, 1)) {
    const left = Math.max(0, carry + everydayBase({ budget, categories, month: m }) - (spent[m] ?? 0) - (moved[m] ?? 0));
    if (to && m >= to.from) { out.routed += left; out.byMonth[m] = left; carry = 0; } else carry = left;
  }
  out.carry = carry;
  return out;
}

/** What last month's leftover adds to `month` (0 while the leftovers go to a goal). */
export function carryIn(args) {
  return leftoverChain(args).carry;
}

/**
 * The month's budget for everyday ('variable') spending: one overall amount (`budget.simple`) when
 * `budget.by` is 'total', the categories' own budgets when it is 'category', plus last month's
 * leftover when carry-over is on.
 */
export function everydayBudget(args) {
  return everydayBase(args) + carryIn(args);
}

/**
 * The numbers behind the Today screen. A skip (money not spent and put toward a goal) comes off
 * the month's budget as if it had been spent: it is in `moved`, not in `spent`. With
 * `budget.skipsKeepBudget` on, skips leave the month's numbers alone (`moved` is 0) and only come
 * out of the leftover at the end of the month (see leftoverChain).
 * @returns {{ budget:number, perDay:number, spent:number, moved:number, left:number, daysLeft:number, today:number, spentToday:number, ratio:number }}
 */
export function todaySummary({ budget, categories, entries, skips = [], today }) {
  const month = monthOf(today);
  const variable = everydayCategories(categories);
  const ids = new Set(variable.map((c) => c.id));
  const total = everydayBudget({ budget, categories, entries, skips, month });

  let spent = 0;
  let spentToday = 0;
  for (const e of entries) {
    if (!ids.has(e.categoryId) || !e.date.startsWith(month)) continue;
    spent += e.amount;
    if (e.date === today) spentToday += e.amount;
  }
  const notEveryday = new Set(categories.filter((c) => c.kind === 'sinking' || c.kind === 'fixed').map((c) => c.id));
  let moved = 0;
  let movedToday = 0;
  for (const s of budget.skipsKeepBudget ? [] : skips) {
    if (notEveryday.has(s.categoryId) || !s.date.startsWith(month)) continue;
    moved += s.amount;
    if (s.date === today) movedToday += s.amount;
  }
  const daysLeft = daysInMonth(month) - Number(today.slice(8, 10)) + 1;
  // Spread what was left this morning over the remaining days, then take off today's spending.
  const leftThisMorning = total - (spent - spentToday) - (moved - movedToday);
  const perDay = Math.floor(leftThisMorning / daysLeft);
  const todayAllowance = perDay - spentToday - movedToday;
  return {
    budget: total,
    perDay,
    spent,
    moved,
    left: total - spent - moved,
    daysLeft,
    today: todayAllowance,
    spentToday,
    ratio: total > 0 ? Math.min(1, Math.max(0, (spent + moved) / total)) : 0,
  };
}

/** Whole days from `from` to `to` ('YYYY-MM-DD'), counting neither end twice; negative when `to` is past. */
export function daysBetween(from, to) {
  return Math.round((new Date(to + 'T00:00:00') - new Date(from + 'T00:00:00')) / 864e5);
}

/**
 * Where a goal stands. A goal sits on a fund (a category whose 「余った分を積み立てる」 switch is on)
 * and fills from three places: the fund's own monthly amount not spent, everyday leftovers when
 * carry-over sends them to this goal, and skips put toward it. Spending from the fund (and skips
 * of things in it) takes from it. `goal.start` is what was already saved before (or banked when
 * the leftovers stopped coming here).
 */
export function goalStatus({ budget, category, categories, entries, skips = [], today }) {
  const month = monthOf(today);
  const id = category.id;
  const goal = category.goal ?? {};
  const fromPot = skips.filter((s) => s.categoryId === id);
  const potEntries = fromPot.length ? entries.concat(fromPot) : entries;
  const pot = fundStatus({ budget, category, entries: potEntries, month });
  const chain = leftoverChain({ budget, categories, entries, skips, month });
  const routed = chain.routedId === id ? chain.routed : 0;
  const into = skips.filter((s) => s.goalId === id);
  const skipped = into.reduce((a, s) => a + s.amount, 0);
  const saved = (pot.shown ? pot.balance : 0) + (goal.start ?? 0) + skipped + routed;
  const target = goal.amount > 0 ? goal.amount : 0;
  const toGo = Math.max(0, target - saved);
  const daysLeft = goal.by ? Math.max(0, daysBetween(today, goal.by)) : null;
  const pace = (n) => (toGo > 0 && n > 0 ? Math.ceil(toGo / n) : 0);
  // Last month, piece by piece: what came in from budgets, what was skipped, what was spent from it.
  const last = addMonths(month, -1);
  const counted = (m) => pot.shown && (!category.fundFrom || m >= category.fundFrom);
  const lastFromBudget = (counted(last) ? budgetFor(budget, id, last) : 0) + (chain.routedId === id ? chain.byMonth[last] ?? 0 : 0);
  const lastSkipped = into.filter((s) => s.date.startsWith(last)).reduce((a, s) => a + s.amount, 0);
  const lastSpent = counted(last) ? potEntries.filter((e) => e.categoryId === id && e.date.startsWith(last)).reduce((a, e) => a + e.amount, 0) : 0;
  return {
    saved,
    target,
    toGo,
    progress: target > 0 ? Math.min(1, Math.max(0, saved / target)) : 0,
    reached: target > 0 && saved >= target,
    daysLeft,
    perDay: daysLeft ? pace(daysLeft) : 0,
    perWeek: daysLeft ? pace(daysLeft / 7) : 0,
    perMonth: daysLeft ? pace(Math.max(1, Math.round(daysLeft / 30.4375))) : 0,
    skippedThisMonth: into.filter((s) => s.date.startsWith(month)).reduce((a, s) => a + s.amount, 0),
    last: { month: last, fromBudget: lastFromBudget, skipped: lastSkipped, spent: lastSpent, total: lastFromBudget + lastSkipped - lastSpent },
  };
}

/** Totals per tag for a month (or a year when `period` is 'YYYY'). */
export function tagTotals(entries, period) {
  const out = { need: 0, grow: 0, waste: 0, none: 0, total: 0 };
  for (const e of entries) {
    if (!e.date.startsWith(period)) continue;
    out[e.tag ?? 'none'] += e.amount;
    out.total += e.amount;
  }
  return out;
}

/**
 * How much of the money spent by choice went to GROW over the `months` months ending with `month`
 * (this month included). Fixed costs (rent, bills) are left out: registering them later must not
 * make the share drop when nothing about the spending changed.
 * @param {Set<string>} fixedIds categories whose spending is left out
 * @returns {{ grow:number, total:number, share:number|null }} share is null when nothing was spent.
 */
export function growShare(entries, month, fixedIds = new Set(), months = 12) {
  const from = addMonths(month, -(months - 1));
  let grow = 0, waste = 0, total = 0;
  for (const e of entries) {
    const m = e.date.slice(0, 7);
    if (m < from || m > month || fixedIds.has(e.categoryId)) continue;
    total += e.amount;
    if (e.tag === 'grow') grow += e.amount;
    else if (e.tag === 'waste') waste += e.amount;
  }
  return {
    grow, waste, total,
    share: total > 0 ? grow / total : null,
    wasteShare: total > 0 ? waste / total : null,
  };
}
