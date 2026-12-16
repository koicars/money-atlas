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

/**
 * What last month's leftover adds to `month`, while carry-over is on (`budget.carry = { on, from }`).
 * It counts from the month `from` (the month before the switch was turned on): each month's
 * everyday budget plus what it received, minus what it spent, goes on to the next month.
 * Only leftovers carry: a month that goes over budget passes on nothing, never a debt.
 */
export function carryIn({ budget, categories, entries, month }) {
  const from = budget.carry?.on ? budget.carry.from : null;
  if (!from || month <= from) return 0;
  const ids = new Set(everydayCategories(categories).map((c) => c.id));
  const spent = {};
  for (const e of entries) {
    const m = e.date.slice(0, 7);
    if (m >= from && m < month && ids.has(e.categoryId)) spent[m] = (spent[m] ?? 0) + e.amount;
  }
  let carry = 0;
  for (let m = from; m < month; m = addMonths(m, 1)) {
    carry = Math.max(0, carry + everydayBase({ budget, categories, month: m }) - (spent[m] ?? 0));
  }
  return carry;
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
 * The numbers behind the Today screen.
 * @returns {{ budget:number, perDay:number, spent:number, left:number, daysLeft:number, today:number, spentToday:number, ratio:number }}
 */
export function todaySummary({ budget, categories, entries, today }) {
  const month = monthOf(today);
  const variable = everydayCategories(categories);
  const ids = new Set(variable.map((c) => c.id));
  const total = everydayBudget({ budget, categories, entries, month });

  let spent = 0;
  let spentToday = 0;
  for (const e of entries) {
    if (!ids.has(e.categoryId) || !e.date.startsWith(month)) continue;
    spent += e.amount;
    if (e.date === today) spentToday += e.amount;
  }
  const daysLeft = daysInMonth(month) - Number(today.slice(8, 10)) + 1;
  // Spread what was left this morning over the remaining days, then take off today's spending.
  const leftThisMorning = total - (spent - spentToday);
  const perDay = Math.floor(leftThisMorning / daysLeft);
  const todayAllowance = perDay - spentToday;
  return {
    budget: total,
    perDay,
    spent,
    left: total - spent,
    daysLeft,
    today: todayAllowance,
    spentToday,
    ratio: total > 0 ? Math.min(1, Math.max(0, spent / total)) : 0,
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
