// Money Atlas — app shell and screens. Plain JS modules, no framework.
import * as db from './db.js';
import { STARTER_CATEGORIES, FIXED_CATEGORIES, BUILTIN_ORDER, DEFAULT_ICONS, FALLBACK_ICON, SCHEMA_VERSION } from './model.js';
import { decodeExpenseBook, importExpenseBook } from './import/expensebook.js';
import { monthOf, isoDate, addMonths, daysInMonth, budgetFor, carryInto, carryIn, leftoverChain, everydayBase, everydayBudget, simpleFor, spentByCategory, todaySummary, tagTotals, growShare, fundStatus, goalStatus } from './budget.js';
import { postDue, upcoming, suggest, monthly, daysUntil, toICS, advance } from './recurring.js';
import { everydaySeries, breakdown } from './charts.js';
import { ICON_KEYS, ICON_GROUPS, DEFAULT_ICON_KEYS, iconSvg } from './icons.js';
import { favourites, combos, byAmount, yearReview } from './quick.js';
import { press, toYen, isCalculation } from './calc.js';
import { L, count, setLang, resolveLang, getLang, monthLabel, monthShort, dayLabel, dayWithWeekday, listDay, categoryName } from './i18n.js';

const VERSION = '0.34.0';
const KIND_LABEL = {
  get fixed() { return L('固定費', 'Bills'); },
  get subscription() { return L('サブスク', 'Subscriptions'); },
  get savings() { return L('先取り貯蓄', 'Savings'); },
};
const KIND_ADD = { get fixed() { return L('＋ 固定費を追加', '＋ Add a bill'); }, get subscription() { return L('＋ サブスクを追加', '＋ Add a subscription'); }, get savings() { return L('＋ 先取り貯蓄を追加', '＋ Add savings'); } };
const TAG_LABEL = { need: 'NEED', grow: 'GROW', waste: 'WASTE' };

const state = {
  entries: [],        // newest first
  categories: [],
  recurring: [],
  skips: [],          // money not spent and put toward a goal: { id, date, amount, categoryId, goalId, memo }
  budget: { standard: {}, overrides: {}, startMonth: null },
  settings: { theme: 'auto', lastBackup: null, dismissed: [], startOnRecord: true },
  tab: 'today',
  reportMonth: monthOf(new Date()),
  reportCat: null,       // Insights: the one everyday category the monthly chart shows (null: all)
  reportList: null,      // Insights: the category whose records are open
  reportScroll: 0,
  settingsView: 'main',   // 'main' | 'month' | 'categories' | 'help'
  budgetView: 'main',     // the Budget tab: 'main' | 'month' (Change one month)
  homeView: 'main',       // 'main' | 'records'
  homeMonth: monthOf(new Date()), // the month Home's budget box shows; the records below follow it
  goalView: null,         // the goal whose page is open (a fund's category id), over whichever tab opened it
  goalScroll: 0,
  recMonth: monthOf(new Date()),
  recQuery: '',
  budgetMonth: monthOf(new Date()),
};

// ---------- helpers ----------
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const yen = (n) => (n < 0 ? '−' : '') + '¥' + Math.abs(n).toLocaleString('ja-JP');
const num = (n) => Math.abs(n).toLocaleString('ja-JP');
/** For small tiles: a million yen or more as 万 (¥123.5万), so the figure stays whole. */
const yenShort = (n) => (Math.abs(n) >= 1e6
  ? `${n < 0 ? '−' : ''}¥${L(`${(Math.abs(n) / 1e4).toFixed(Math.abs(n) >= 1e7 ? 0 : 1)}万`, `${(Math.abs(n) / 1e6).toFixed(Math.abs(n) >= 1e8 ? 0 : 1)}M`)}`.replace(/\.0(?=万|M)/, '')
  : yen(n));
const today = () => isoDate(new Date());
/** A big amount for the money boxes (Home, Insights). `red` marks an amount that is over. */
const bigYen = (n, red = false) => {
  const a = Math.abs(n);
  const body = a >= 1e6 ? L(`${(a / 1e4).toFixed(a >= 1e7 ? 0 : 1)}万`, `${(a / 1e6).toFixed(a >= 1e8 ? 0 : 1)}M`) : a.toLocaleString('ja-JP');
  return `<span class="t-value${n < 0 || red ? ' negative' : ''}${body.length > 7 ? ' long' : ''}"><span class="u">${n < 0 ? '−' : ''}¥</span>${body}</span>`;
};
const catById = (id) => state.categories.find((c) => c.id === id);
const catName = (id) => (catById(id) ? categoryName(catById(id)) : id);
/** A category's name as shown (English for an untouched built-in one in English). */
const cname = (c) => categoryName(c);
const catIcon = (id) => catById(id)?.icon ?? FALLBACK_ICON;
const ico = (id) => `<span class="cat-icon" aria-hidden="true">${iconSvg(catIcon(id), 17)}</span>`;
const startOnRecord = () => state.settings.startOnRecord !== false;
const newId = () => 'e-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function dateLabel(iso) {
  const d = new Date(iso + 'T00:00:00');
  const t = today();
  if (iso === t) return L('今日', 'Today');
  if (iso === isoDate(new Date(Date.now() - 864e5))) return L('昨日', 'Yesterday');
  return dayLabel(iso, t.slice(0, 4));
}
function sortEntries() { state.entries.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt.localeCompare(a.createdAt))); }

let toastTimer;
function toast(msg, action = null) {
  let el = $('.toast');
  if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.append(el); }
  el.textContent = msg; el.hidden = false;
  if (action) {
    const b = document.createElement('button');
    b.className = 'toast-action'; b.textContent = action.label;
    b.addEventListener('click', () => { el.hidden = true; clearTimeout(toastTimer); action.run(); }, { once: true });
    el.append(b);
  }
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, action ? 5000 : 2600);
}

const KEY_LETTERS = { '2': 'ABC', '3': 'DEF', '4': 'GHI', '5': 'JKL', '6': 'MNO', '7': 'PQRS', '8': 'TUV', '9': 'WXYZ' };
const ICON = {
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>',
  backspace: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M8.5 5H20a1.5 1.5 0 0 1 1.5 1.5v11A1.5 1.5 0 0 1 20 19H8.5L2.5 12z"/><path d="M11.5 9.5l5 5M16.5 9.5l-5 5"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>',
  pencil: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.2 6.8a2.5 2.5 0 0 0-3.5-3.5L4.5 16.5 3.5 20.5l4-1z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 4.5v15M4.5 12h15"/></svg>',
  left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
};

// ---------- theme ----------
function applyTheme() {
  const t = state.settings.theme;
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = t;
}

// ---------- load / save ----------
async function load() {
  const [entries, categories, recurring, budget, settings, skips] = await Promise.all([
    db.getAll('entries'), db.getAll('categories'), db.getAll('recurring'), db.getKV('budget'), db.getKV('settings'), db.getKV('skips'),
  ]);
  state.entries = entries;
  state.skips = Array.isArray(skips) ? skips : [];
  state.categories = categories;
  state.recurring = recurring;
  if (budget) state.budget = budget;
  if (settings) state.settings = { ...state.settings, ...settings };
  // The backup reminder counts 30 days from here when there has never been a backup.
  if (!state.settings.since) { state.settings.since = new Date().toISOString(); await saveSettings(); }
  // Seed the defaults, and add any category a newer version introduced.
  const missing = [];
  const have = new Set(state.categories.map((c) => c.id));
  // A new install starts with everyday categories most people share (an ExpenseBook import adds its own).
  if (!state.categories.length) {
    for (const c of STARTER_CATEGORIES) if (!have.has(c.id)) { have.add(c.id); missing.push({ ...c, archived: false }); }
  }
  for (const c of FIXED_CATEGORIES) if (!have.has(c.id)) missing.push({ ...c });
  if (missing.length) { state.categories.push(...missing); await db.putMany('categories', missing); }
  // Give older categories an icon and a fixed position (storage returns them sorted by id).
  const fix = [];
  for (const c of state.categories) {
    let changed = false;
    // Missing, or one of the old default emoji: switch to the line icon.
    if (!c.icon || (!ICON_KEYS.includes(c.icon) && (!DEFAULT_ICONS[c.id] || c.icon === DEFAULT_ICONS[c.id]))) { c.icon = DEFAULT_ICON_KEYS[c.id] ?? FALLBACK_ICON; changed = true; }
    if (typeof c.order !== 'number') { const i = BUILTIN_ORDER.indexOf(c.id); c.order = i >= 0 ? i : 100 + state.categories.indexOf(c); changed = true; }
    if (changed) fix.push(c);
  }
  if (fix.length) await db.putMany('categories', fix);
  state.categories.sort((a, b) => a.order - b.order);
  sortEntries();
  await postRecurring();
}

/** Record every subscription or bill that has come due since the app was last opened. */
async function postRecurring() {
  const { entries, recurring } = postDue(state.recurring, new Set(state.entries.map((e) => e.id)), today());
  if (!entries.length && !recurring.length) return;
  state.entries.push(...entries);
  state.recurring = state.recurring.map((r) => recurring.find((x) => x.id === r.id) ?? r);
  sortEntries();
  await db.putMany('entries', entries);
  await db.putMany('recurring', recurring);
}
const saveBudget = () => db.setKV('budget', state.budget);
const saveSettings = () => db.setKV('settings', state.settings);
const saveSkips = () => db.setKV('skips', state.skips);

// ---------- screens ----------
function viewToday() {
  if (state.homeView === 'records') return viewRecords();
  const t = today();
  const s = todaySummary({ budget: state.budget, categories: state.categories, entries: state.entries, skips: state.skips, today: t });
  // The page opens on two boxes of the same size, then the records.
  // The second box, the point of the app: how much of the money spent by choice goes to growing
  // (a year, so one big purchase does not swing it; fixed costs left out).
  const fixedIds = new Set(state.categories.filter((c) => c.kind === 'fixed').map((c) => c.id));
  const g = growShare(state.entries, monthOf(t), fixedIds);
  const before = growShare(state.entries, addMonths(monthOf(t), -12), fixedIds);
  const pct = (x) => (x * 100).toFixed(1);
  // One honest bar per year, GROW | NEED | WASTE in proportion, this year above last year,
  // so the change reads without a scale to learn. The big number is the one that matters.
  const parts = (x) => {
    const need = Math.max(0, 1 - x.share - x.wasteShare);
    // a share above zero always gets a sliver, so a small WASTE is still seen
    const w = (v) => (v > 0 ? `max(3px, ${(v * 100).toFixed(2)}%)` : '0');
    return { need, bar: `<span class="mix-bar"><i class="seg-grow" style="width:${w(x.share)}"></i><i class="seg-need" style="flex:1"></i><i class="seg-waste" style="width:${w(x.wasteShare)}"></i></span>` };
  };
  // A share from a few days of records says little (one lunch reads as "0% GROW"), so wait two weeks.
  const oldest = state.entries.at(-1)?.date;
  const daysIn = oldest ? Math.round((new Date(t) - new Date(oldest)) / 864e5) + 1 : 0;
  const WAIT_DAYS = 14;
  // A slim row: a picture on the left, a title and a line under it, the number on the right, a bar below.
  const slimTop = (lead, title, sub, value) => `<span class="sr-top">${lead}<span class="sr-text"><span class="sr-title">${title}</span>${sub ? `<span class="t-sub">${sub}</span>` : ''}</span>${value ? `<span class="sr-value">${value}</span>` : ''}<span class="chev" aria-hidden="true">${ICON.right}</span></span>`;
  let growBody = slimTop(`<span class="tile-icon grow sr-lead" aria-hidden="true">${iconSvg('sprout', 18)}</span>`, oldest
    ? L(`記録が2週間分たまると出ます（あと${WAIT_DAYS - daysIn}日）`, `Shows after two weeks of records (${WAIT_DAYS - daysIn} ${WAIT_DAYS - daysIn === 1 ? 'day' : 'days'} to go)`)
    : L('記録がたまると出ます', 'Shows once you have some records'), '', '');
  let growLabel = L('まだなし', 'not yet');
  if (g.share !== null && daysIn >= WAIT_DAYS) {
    const now = parts(g);
    const diff = before.share !== null ? (g.share - before.share) * 100 : null;
    const change = diff === null ? '' : `<span class="t-change ${diff >= 0 ? 'up' : 'down'}">${L(`1年前より ${diff >= 0 ? '+' : '−'}${Math.abs(diff).toFixed(1)}pt`, `${diff >= 0 ? '+' : '−'}${Math.abs(diff).toFixed(1)} pts vs. a year ago`)}</span>`;
    const rows = before.share !== null
      ? `<span class="mix-row"><span class="mix-k">${L('直近1年', 'Past year')}</span>${now.bar}</span><span class="mix-row"><span class="mix-k">${L('1年前', 'Year before')}</span>${parts(before).bar}</span>`
      : `<span class="mix-row">${now.bar}</span>`;
    const sub = diff !== null
      ? `<span class="t-change ${diff >= 0 ? 'up' : 'down'}">${L(`1年前より ${diff >= 0 ? '+' : '−'}${Math.abs(diff).toFixed(1)}pt`, `${diff >= 0 ? '+' : '−'}${Math.abs(diff).toFixed(1)} pts vs. a year ago`)}</span>`
      : `NEED ${Math.round(now.need * 100)}% · WASTE ${Math.round(g.wasteShare * 100)}%`;
    growBody = slimTop(`<span class="tile-icon grow sr-lead" aria-hidden="true">${iconSvg('sprout', 18)}</span>`, L('直近1年', 'Past year'), sub, `${pct(g.share)}%`)
      + `<span class="sr-bar" aria-hidden="true">${now.bar}</span>`;
    growLabel = L(
      `自己投資 ${pct(g.share)}%、必要 ${pct(now.need)}%、無駄 ${pct(g.wasteShare)}%${diff === null ? '' : `、1年前より ${diff >= 0 ? 'プラス' : 'マイナス'}${Math.abs(diff).toFixed(1)}ポイント`}`,
      `Growth ${pct(g.share)}%, needs ${pct(now.need)}%, waste ${pct(g.wasteShare)}%${diff === null ? '' : `, ${diff >= 0 ? 'up' : 'down'} ${Math.abs(diff).toFixed(1)} points from a year ago`}`);
  }
  // Under the budget, two slim rows with a heading each, so the records below stay in view.
  const grow = `
    <div class="section-head home-head"><span>${L('自己投資の割合', 'Invested in yourself')}</span></div>
    <button class="home-tile wide slim-row" data-action="tab" data-tab="report" aria-label="${L(`直近1年の使い方。${growLabel}。分析を開く`, `Your past year: ${growLabel}. Opens Insights`)}">
      ${growBody}
    </button>`;
  // The goal (a fund with an amount to reach), unless turned off in Settings.
  const hg = homeGoal();
  const hgs = hg ? goalOf(hg) : null;
  const goal = hg ? `
    <div class="section-head home-head"><span>${L('目標', 'Goal')}</span></div>
    <button class="home-tile wide slim-row slim-goal" data-action="goal-open" data-cat="${esc(hg.id)}" aria-label="${esc(L(`目標 ${goalName(hg)}。${yen(hgs.saved)} / ${yen(hgs.target)}、${pct1(hgs.progress)}%${hgs.daysLeft !== null ? `、あと${hgs.daysLeft}日` : ''}。開く`, `Goal: ${goalName(hg)}, ${yen(hgs.saved)} of ${yen(hgs.target)}, ${pct1(hgs.progress)}%${hgs.daysLeft !== null ? `, ${hgs.daysLeft} days left` : ''}. Opens it`))}">
      ${slimTop(goalThumb(hg, 'sr-lead'), esc(goalName(hg)), `${yenShort(hgs.saved)} / ${yenShort(hgs.target)}${hgs.daysLeft !== null ? L(` · あと${hgs.daysLeft.toLocaleString('ja-JP')}日`, ` · ${hgs.daysLeft.toLocaleString('en-US')} ${hgs.daysLeft === 1 ? 'day' : 'days'} left`) : ''}`, `${pct1(hgs.progress)}%`)}
      <span class="sr-bar" aria-hidden="true"><span class="goal-bar"><i style="width:${(hgs.progress * 100).toFixed(1)}%"></i></span></span>
    </button>` : '';
  // Above it, this month's budget, built like the GROW card so the two boxes match:
  // a label, two numbers at the same size (spent | left), a bar of the same, and per day in small.
  // Per day is this morning's balance over the days left, so it holds steady through the day.
  const days = L(`あと${s.daysLeft}日`, `${s.daysLeft} ${s.daysLeft === 1 ? 'day' : 'days'} to go`);
  const nums = (left) => `<span class="money-nums">
        <span class="money-k">${spentLabel(coming)}${bigYen(s.spent + bills + funds)}</span>
        <span class="money-k right"><span class="t-sub">${L('残り', 'Left')}</span>${left}</span>
      </span>`;
  const over = s.left < 0;
  // Bills and subscriptions count from the 1st, in the budget and in Spent alike: Left and Per day don't move.
  const bills = s.budget > 0 ? billsFor(monthOf(new Date())) : 0;
  const coming = s.budget > 0 ? billsComing(monthOf(new Date())) : 0;
  const funds = s.budget > 0 ? kindSpent(monthOf(new Date()), 'sinking') : 0;
  // Once the month is over budget there is nothing left to share out, so per day is ¥0 (in red).
  const perDay = over ? 0 : Math.max(0, s.perDay);
  const allowance = s.budget > 0 ? `
    <button class="home-tile wide home-money" data-action="open-insights" aria-label="${esc(L(
      `今月の予算 ${yen(s.budget + bills + funds)}。使った ${yen(s.spent + bills + funds)}${bills || funds ? `（${spentSpoken(bills, coming, funds, s.spent)}）` : ''}、残り ${yen(s.left)}、1日あたり ${yen(perDay)}、${days}。今月の分析を開く`,
      `This month’s budget ${yen(s.budget + bills + funds)}: spent ${yen(s.spent + bills + funds)}${bills || funds ? ` (${spentSpoken(bills, coming, funds, s.spent)})` : ''}, ${yen(s.left)} left, ${yen(perDay)} per day, ${days}. Opens this month in Insights`))}">
      <span class="t-head"><span class="t-label">${L('今月の予算', 'This month’s budget')}<span class="amt">${yenShort(s.budget + bills + funds)}</span></span><span class="t-sub">${days}</span></span>
      ${nums(bigYen(s.left))}
      ${budgetBar(bills, s.budget, s.spent, s.moved, funds)}
      ${spentLegend(bills, funds, s.spent, over)}
      <span class="money-foot${over ? ' over' : ''}" aria-hidden="true"><span>${L('1日あたり', 'Per day')} <b>${yen(perDay)}</b></span><span class="foot-notes">${s.moved > 0 ? `<span class="moved-note"><i class="dot seg-goal"></i>${L('我慢して貯めた', 'Skipped')} <b>${yen(s.moved)}</b></span>` : ''}</span></span>
    </button>`
    : `
    <button class="home-tile wide home-money" data-action="open-budget">
      <span class="t-head"><span class="t-label">${L('今月の予算', 'This month’s budget')}</span><span class="t-sub">${days}</span></span>
      ${nums('<span class="t-value">—</span>')}
      <span class="t-sub link">${L('予算を決めると、残りと1日あたりが出ます', 'Set a budget to see what’s left and per day')}</span>
    </button>`;

  // The budget box slides month by month (up to a year back, not before the first record), this month at the right end.
  const cur = monthOf(new Date());
  const first = state.entries.length ? state.entries.at(-1).date.slice(0, 7) : cur;
  const months = [];
  for (let m = addMonths(cur, -11); m <= cur; m = addMonths(m, 1)) if (m >= first) months.push(m);
  if (!months.includes(state.homeMonth)) state.homeMonth = cur;
  const track = months.length > 1
    ? `<div class="month-track" id="month-track" role="group" aria-label="${L('月ごとの予算（左右にスワイプ）', 'Budget by month (swipe sideways)')}">${months.map((m) => `<div class="month-page" data-month="${m}">${m === cur ? allowance : pastMonthBox(m)}</div>`).join('')}</div>`
    : allowance;
  const dots = months.length > 1 ? `<div class="month-dots" id="month-dots" aria-hidden="true">${months.map((m) => `<i${m === state.homeMonth ? ' class="on"' : ''}></i>`).join('')}</div>` : '';
  const list = state.entries.length ? monthRecords(state.homeMonth) : `<section class="group"><div class="empty">${L('まだ記録がありません。下の ＋ から記録できます。', 'No records yet. Tap ＋ below to add one.')}</div></section>`;
  // The one time the app speaks up: money is about to leave on its own.
  const soon = upcoming(state.recurring, t);
  const renewal = soon.length ? `
    <section class="group renewal">
      <button class="row plain entry-row" data-action="tab" data-tab="recurring">
        <span class="tile-icon brand" aria-hidden="true">${iconSvg('repeat', 18)}</span>
        <span class="main stack"><span class="title">${esc(soon[0].name)}</span><span class="sub soon">${soon[0].days === 0 ? L('今日更新', 'Renews today') : L(`あと${soon[0].days}日で更新`, `Renews in ${soon[0].days} ${soon[0].days === 1 ? 'day' : 'days'}`)}${soon.length > 1 ? L(` · ほか${soon.length - 1}件`, ` · ${soon.length - 1} more`) : ''}</span></span>
        <span class="amount">${yen(soon[0].amount)}</span>
        <span class="chev" aria-hidden="true">${ICON.right}</span>
      </button>
    </section>` : '';
  const more = state.entries.length ? `
    <section class="group" style="margin-top:12px">
      <button class="row plain" data-action="home-view" data-view="records">
        <span class="main"><span class="title">${L('すべての記録', 'All records')}</span><span class="sub">${L('月ごとに見る・探す', 'By month, or search')}</span></span>
        <span class="chev" aria-hidden="true">${ICON.right}</span>
      </button>
    </section>` : '';
  return `
    <div class="topbar"></div>
    <h1 class="large-title">${L('ホーム', 'Home')}</h1>
    ${installHint()}
    <div class="home-tiles">${track}</div>${dots}
    ${grow}${goal}
    ${renewal}
    ${state.entries.length ? `<div class="section-head" id="home-list-head"><span>${recordsHead(state.homeMonth)}</span><button class="link-btn with-icon" data-action="home-view" data-view="records">${ICON.search}${L('すべて・検索', 'All & search')}</button></div>` : ''}
    <div id="home-list">${list}</div>
    ${more}`;
}

/**
 * In Safari itself (not added to the Home Screen) the browser may clear the data of a site
 * that has not been opened for a while. Say so once, until it is closed.
 */
function installHint() {
  if (navigator.standalone !== false || state.settings.installHintClosed) return '';
  return `
    <section class="hint-card" aria-label="${L('ホーム画面に追加', 'Add to Home Screen')}">
      <div class="hint-text">
        <span class="hint-title">${L('ホーム画面に追加しましょう', 'Add it to your Home Screen')}</span>
        <span>${L('Safari のままだと、しばらく開かないうちにデータが消えることがあります。共有ボタンから「ホーム画面に追加」を選ぶと、アプリとして使え、データも消えにくくなります。', 'In Safari, data can be cleared if you don’t open the site for a while. Tap Share, then “Add to Home Screen” to use it as an app and keep your data safer.')}</span>
      </div>
      <button class="icon-btn" data-action="install-hint-close" aria-label="${L('閉じる', 'Close')}">${ICON.close}</button>
    </section>`;
}

/** Every record: one month at a time, or everything that matches a search. */
function viewRecords() {
  return `
    <div class="topbar" style="justify-content:flex-start"><button class="text-back" data-action="home-view" data-view="main">${ICON.left}Home</button></div>
    <h1 class="large-title">${L('すべての記録', 'All records')}</h1>
    <label class="search-field">${ICON.search}<input type="search" id="rec-q" data-rec-query enterkeyhint="search" autocomplete="off" placeholder="${L('メモ・カテゴリ・金額で探す', 'Search by note, category or amount')}" value="${esc(state.recQuery)}" aria-label="${L('記録を探す', 'Search records')}"></label>
    <div id="rec-body">${recordsBody()}</div>`;
}

function recordsBody() {
  const q = state.recQuery.trim().toLowerCase();
  if (q) {
    const digits = q.replace(/[¥￥,円\s]/g, '');
    const byAmount = /^\d+$/.test(digits);
    const hits = state.entries.filter((e) => (e.memo ?? '').toLowerCase().includes(q) || catName(e.categoryId).toLowerCase().includes(q) || (catById(e.categoryId)?.name ?? '').toLowerCase().includes(q) || (byAmount && String(e.amount).includes(digits)));
    const shown = hits.slice(0, 200);
    return `
      <div class="section-head"><span>${count(hits.length, '件', 'record')}${hits.length > shown.length ? L('（新しい200件を表示）', ' (showing the latest 200)') : ''}</span><span>${yen(hits.reduce((s, e) => s + e.amount, 0))}</span></div>
      ${shown.length ? dayGroups(shown) : `<section class="group"><div class="empty">${L('見つかりませんでした。', 'Nothing found.')}</div></section>`}`;
  }
  const m = state.recMonth;
  const items = state.entries.filter((e) => e.date.startsWith(m));
  const first = state.entries.length ? monthOf(new Date(state.entries[state.entries.length - 1].date + 'T00:00:00')) : m;
  return `
    <section class="group pad" style="margin-top:12px">
      <div class="month-nav">
        <button class="icon-btn" data-action="rec-month" data-step="-1" aria-label="${L('前の月', 'Previous month')}" ${m <= first ? 'disabled' : ''}>${ICON.left}</button>
        <span class="label">${monthLabel(m)}</span>
        <button class="icon-btn" data-action="rec-month" data-step="1" aria-label="${L('次の月', 'Next month')}" ${m >= monthOf(new Date()) ? 'disabled' : ''}>${ICON.right}</button>
      </div>
      <div class="rec-total"><span>${count(items.length, '件', 'record')}</span><span>${yen(items.reduce((s, e) => s + e.amount, 0))}</span></div>
    </section>
    ${items.length ? dayGroups(items) : `<section class="group" style="margin-top:12px"><div class="empty">${L('この月の記録はありません。', 'No records this month.')}</div></section>`}`;
}

/** The heading over Home's records: this month, or the month the box was slid to. */
const recordsHead = (m) => (m === monthOf(new Date()) ? L('今月の記録', 'This month') : L(`${monthLabel(m)}の記録`, monthLabel(m)));

/** A month's records on Home, newest first: the latest ~40, whole days (the rest are under すべての記録). */
function monthRecords(m) {
  const items = state.entries.filter((e) => e.date.startsWith(m));
  if (!items.length) return `<section class="group"><div class="empty">${m === monthOf(new Date()) ? L('今月の記録はまだありません。上の予算を右にスワイプすると、先月が見られます。', 'No records yet this month. Swipe the budget right to see last month.') : L('この月の記録はありません。', 'No records this month.')}</div></section>`;
  const shown = [];
  for (const e of items) { if (shown.length >= 40 && shown.at(-1).date !== e.date) break; shown.push(e); }
  return dayGroups(shown);
}

/** A past month's budget box on Home: how it ended, bills and subscriptions included as in this month's box. */
function pastMonthBox(m) {
  const ids = everydayIds();
  const spent = state.entries.reduce((sum, e) => sum + (ids.has(e.categoryId) && e.date.startsWith(m) ? e.amount : 0), 0);
  const bills = billsFor(m);
  const funds = kindSpent(m, 'sinking');
  const budget = m >= budgetFrom() ? everydayBudget({ budget: state.budget, categories: state.categories, entries: state.entries, skips: state.skips, month: m }) : 0;
  const label = monthLabel(m);
  if (!budget) {
    return `<button class="home-tile wide home-money past" data-action="open-insights" data-month="${m}" aria-label="${esc(L(`${label}。使った ${yen(spent + bills + funds)}。予算を決める前の月です。分析を開く`, `${label}: spent ${yen(spent + bills + funds)}, before you set a budget. Opens it in Insights`))}">
      <span class="t-head"><span class="t-label">${label}</span></span>
      <span class="money-nums"><span class="money-k"><span class="t-sub">${L('使った', 'Spent')}</span>${bigYen(spent + bills + funds)}</span></span>
      ${spentLegend(bills, funds, spent, false)}
      <span class="money-foot" aria-hidden="true"><span>${L('予算を決める前の月です', 'Before you set a budget')}</span></span>
    </button>`;
  }
  const moved = everydaySkips(m);
  const left = budget - spent - moved, over = left < 0;
  const result = over ? L('予算を超えた月', 'Went over budget') : L('予算内で終わりました', 'Finished under budget');
  return `<button class="home-tile wide home-money past" data-action="open-insights" data-month="${m}" aria-label="${esc(L(`${label}の予算 ${yen(budget + bills + funds)}。使った ${yen(spent + bills + funds)}${bills || funds ? `（${spentSpoken(bills, 0, funds, spent)}）` : ''}。${over ? `${yen(-left)} 超過` : `${yen(left)} 残り`}。分析を開く`, `${label} budget ${yen(budget + bills + funds)}: spent ${yen(spent + bills + funds)}${bills || funds ? ` (${spentSpoken(bills, 0, funds, spent)})` : ''}, ${over ? `${yen(-left)} over` : `${yen(left)} left`}. Opens it in Insights`))}">
      <span class="t-head"><span class="t-label">${L(`${label}の予算`, `${label} budget`)}<span class="amt">${yenShort(budget + bills + funds)}</span></span></span>
      <span class="money-nums">
        <span class="money-k"><span class="t-sub">${L('使った', 'Spent')}</span>${bigYen(spent + bills + funds)}</span>
        <span class="money-k right"><span class="t-sub${over ? ' over' : ''}">${over ? L('超過', 'Over') : L('残り', 'Left')}</span>${over ? bigYen(-left, true) : bigYen(left)}</span>
      </span>
      ${budgetBar(bills, budget, spent, moved, funds)}
      ${spentLegend(bills, funds, spent, over)}
      <span class="money-foot${over ? ' over' : ''}" aria-hidden="true"><span>${result}</span></span>
    </button>`;
}

/** After a slide settles, the month in view becomes Home's month: dots, heading and records follow (no re-render, so the slide stays smooth). */
let monthScrollTimer;
function onMonthScroll(ev) {
  const track = ev.currentTarget;
  clearTimeout(monthScrollTimer);
  monthScrollTimer = setTimeout(() => {
    const pages = [...track.children];
    const x = track.scrollLeft + pages[0].offsetLeft;
    const page = pages.reduce((best, p) => (Math.abs(p.offsetLeft - x) < Math.abs(best.offsetLeft - x) ? p : best), pages[0]);
    const m = page.dataset.month;
    if (m === state.homeMonth) return;
    state.homeMonth = m;
    $('#month-dots')?.querySelectorAll('i').forEach((d, i) => d.classList.toggle('on', pages[i] === page));
    const head = $('#home-list-head span'); if (head) head.textContent = recordsHead(m);
    const list = $('#home-list'); if (list) list.innerHTML = monthRecords(m);
  }, 90);
}

/** Records (newest first) under one heading per day, with the day's total. */
function dayGroups(items) {
  const days = [];
  for (const e of items) {
    const last = days[days.length - 1];
    if (last?.date === e.date) last.items.push(e); else days.push({ date: e.date, items: [e] });
  }
  return days.map((d) => `
    <div class="section-head day-head"><span>${d.date === today() ? L('今日', 'Today') : listDay(d.date, today())}</span><span>${yen(d.items.reduce((s, e) => s + e.amount, 0))}</span></div>
    <section class="group">${d.items.map(entryRow).join('')}</section>`).join('');
}

/** Date for list rows: "Sunday, 29" this month; "Fri, Oct 31" (plus the year for older years) otherwise. */

function entryRow(e) {
  const name = catName(e.categoryId);
  // The icon tile carries the tag: NEED is the usual case, so only GROW and WASTE are coloured.
  const tag = e.tag === 'grow' || e.tag === 'waste' ? e.tag : '';
  return `<button class="row entry-row swipe" data-action="edit" data-id="${esc(e.id)}" data-del="${L('削除', 'Delete')}">
    <span class="tile-icon${tag ? ' ' + tag : ''}" ${tag ? `role="img" aria-label="${TAG_LABEL[tag]}"` : 'aria-hidden="true"'}>${iconSvg(catIcon(e.categoryId), 18)}</span>
    <span class="main stack"><span class="title">${esc(e.memo || name)}</span>${e.memo ? `<span class="sub">${esc(name)}</span>` : ''}</span>
    <span class="amount">${yen(e.amount)}</span>
  </button>`;
}

/** How everyday spending is budgeted: 'total' (one amount) or 'category'. Older data decides by what is filled in. */
function budgetBy() {
  return state.budget.by ?? (state.categories.some((c) => c.kind === 'variable' && !c.archived && state.budget.standard[c.id] > 0) ? 'category' : 'total');
}
const CAT_KIND_LABEL = {
  get variable() { return L('ふだん', 'Everyday'); },
  get sinking() { return L('積み立て', 'Funds'); },
  get fixed() { return L('固定費', 'Fixed costs'); },
};

/** Records plus skips of things in a fund: a skipped coat comes out of the clothes fund, as if bought. */
const potEntries = (entries = state.entries) => {
  const fromPots = state.skips.filter((x) => catById(x.categoryId)?.kind === 'sinking');
  return fromPots.length ? entries.concat(fromPots) : entries;
};
/** Where a fund (a category with 「余った分を積み立てる」 on) stands this month. */
const fundOf = (c, entries = state.entries) => fundStatus({ budget: state.budget, category: c, entries: potEntries(entries), month: monthOf(new Date()) });
/** Goals: funds given an amount to reach. A skip goes to one of them. */
const goalCats = () => state.categories.filter((c) => c.kind === 'sinking' && !c.archived && c.goal?.amount > 0);
const goalOf = (c, skips = state.skips) => goalStatus({ budget: state.budget, category: c, categories: state.categories, entries: state.entries, skips, today: today() });
const goalName = (c) => c.goal?.name || cname(c);
/** The goal's photo, or the category's icon when it has none. */
const goalThumb = (c, cls = '') => (c.goal?.photo
  ? `<img class="goal-photo ${cls}" src="${esc(c.goal.photo)}" alt="">`
  : `<span class="tile-icon goal-photo ${cls}" aria-hidden="true">${iconSvg(c.icon, 18)}</span>`);
/** The goal Home shows: the one chosen in Settings, else the first with an amount; none when turned off. */
function homeGoal() {
  if (state.settings.homeGoalOff) return null;
  const live = goalCats();
  return live.find((c) => c.id === state.settings.homeGoalId) ?? live[0] ?? null;
}
/** Where everyday leftovers go while carry-over is on: a goal's id, or null for next month. */
const carryTo = () => {
  const id = state.budget.carry?.on ? state.budget.carry.to?.id : null;
  return id && goalCats().some((c) => c.id === id) ? id : null;
};
/**
 * Stop sending leftovers to a goal. What it received so far is written into it (goal.start), and
 * counting starts again this month, so nothing is lost or counted twice.
 */
async function stopRouting() {
  const c = state.budget.carry, to = c?.to;
  if (!to) return;
  const m = monthOf(new Date());
  if (to.from < m) {
    const { routed } = leftoverChain({ budget: state.budget, categories: state.categories, entries: state.entries, skips: state.skips, month: m });
    const cat = catById(to.id);
    if (cat?.goal && routed > 0) {
      const upd = { ...cat, goal: { ...cat.goal, start: (cat.goal.start ?? 0) + routed } };
      state.categories = state.categories.map((x) => (x.id === upd.id ? upd : x));
      await db.put('categories', upd);
    }
    c.from = m;
  }
  delete c.to;
}
/** Skips that come off the everyday budget in month `m` (not those of things in a fund; none while the setting keeps skips off the budget). */
const everydaySkips = (m) => state.budget.skipsKeepBudget ? 0 : state.skips.reduce((a, x) => a + (x.date.startsWith(m) && !['sinking', 'fixed'].includes(catById(x.categoryId)?.kind) ? x.amount : 0), 0);
/** "いま ¥34,000 · コートまで あと7か月" */
function fundLine(st) {
  const now = L(`いま ${yen(st.balance)}`, `${yen(st.balance)} saved`);
  if (!st.goal) return now;
  const what = st.goal.name;
  if (st.balance >= st.goal.amount) return L(`${now} · ${what ? `${what}に届きました` : '目標に届きました'}`, `${now} · ${what ? `enough for ${what}` : 'goal reached'}`);
  if (st.monthsToGoal) return L(`${now} · ${what || '目標'}まで あと${st.monthsToGoal}か月`, `${now} · ${count(st.monthsToGoal, 'か月', 'month')} to ${what || 'your goal'}`);
  return L(`${now} · ${what || '目標'}まで あと${yen(st.goal.amount - st.balance)}`, `${now} · ${yen(st.goal.amount - st.balance)} to ${what || 'your goal'}`);
}
/** "いま ¥120,000 · 自転車まで あと¥180,000": a goal counts everything put toward it, not only its fund. */
function goalLine(c) {
  const g = goalOf(c), what = goalName(c);
  if (g.reached) return L(`いま ${yen(g.saved)} · ${what}に届きました`, `${yen(g.saved)} saved · enough for ${what}`);
  // With a monthly amount, how many months it takes at that pace alone (skips only make it sooner).
  const monthly = fundOf(c).monthly;
  if (monthly > 0) { const n = Math.ceil(g.toGo / monthly); return L(`いま ${yen(g.saved)} · ${what}まで あと${n}か月`, `${yen(g.saved)} saved · ${count(n, 'か月', 'month')} to ${what}`); }
  return L(`いま ${yen(g.saved)} · ${what}まで あと${yen(g.toGo)}`, `${yen(g.saved)} saved · ${yen(g.toGo)} to ${what}`);
}
const isGoal = (c) => c?.kind === 'sinking' && c.goal?.amount > 0;
/** The line under a fund's name on the budget page, with a bar when it has a goal. */
function fundSub(c) {
  if (isGoal(c)) return `<span class="sub">${esc(goalLine(c))}</span><span class="fund-bar" aria-hidden="true"><i style="width:${(goalOf(c).progress * 100).toFixed(1)}%"></i></span>`;
  const st = fundOf(c);
  if (!st.shown) return `<span class="sub">${L('毎月の金額を入れると貯まり始めます', 'Enter a monthly amount to start saving')}</span>`;
  return `<span class="sub${st.balance < 0 ? ' tag-waste' : ''}">${esc(fundLine(st))}</span>${st.goal ? `<span class="fund-bar" aria-hidden="true"><i style="width:${(st.progress * 100).toFixed(1)}%"></i></span>` : ''}`;
}

/** Monthly budget totals for Settings: everyday, sinking funds, recurring (planned), and all together. */
function budgetTotals(month = null) {
  const live = state.categories.filter((c) => !c.archived);
  const amount = (c) => (month ? budgetFor(state.budget, c.id, month) : state.budget.standard[c.id] ?? 0);
  const std = (kind) => live.filter((c) => c.kind === kind).reduce((s, c) => s + amount(c), 0);
  // Every bill category counts, archived ones too: their payments are still recorded each month.
  const fixed = state.categories.filter((c) => c.kind === 'fixed').reduce((s, c) => s + plannedFor(c.id), 0);
  const variable = budgetBy() === 'total' ? (month ? simpleFor(state.budget, month) : state.budget.simple ?? 0) : std('variable'), sinking = std('sinking');
  return { variable, sinking, fixed, total: variable + sinking + fixed };
}
function budgetSummary(month = null) {
  const t = budgetTotals(month);
  return `
    <div class="hero-label">${month ? L(`${monthLabel(month)}の合計`, `Total for ${monthLabel(month)}`) : L('1か月の合計', 'Monthly total')}</div>
    <div class="hero-amount" style="font-size:36px;margin:2px 0 8px"><span class="yen">¥</span>${num(t.total)}</div>
    <div class="legend"><span>${CAT_KIND_LABEL.variable}<b>${yen(t.variable)}</b></span><span>${CAT_KIND_LABEL.sinking}<b>${yen(t.sinking)}</b></span><span>${CAT_KIND_LABEL.fixed}<b>${yen(t.fixed)}</b></span></div>`;
}

/** Data lives only on this device: nudge (quietly) when the last backup is over 30 days old. */
function needsBackup() {
  if (state.entries.length < 10) return false;
  const last = new Date(state.settings.lastBackup ?? state.settings.since ?? Date.now()).getTime();
  return Date.now() - last > 30 * 864e5;
}

// ---------- insights ----------
const niceMax = (v) => {
  if (v <= 0) return 10000;
  const step = 10 ** Math.floor(Math.log10(v));
  for (const k of [1, 2, 2.5, 5, 10]) if (k * step >= v) return k * step;
  return 10 * step;
};
const pctOf = (v, max) => ((v / max) * 100).toFixed(2);
const everydayIds = () => new Set(state.categories.filter((c) => c.kind === 'variable' && !c.archived).map((c) => c.id));
/** Budgets count from the month they were first set (older data: from this month). */
const budgetFrom = () => state.budget.startMonth ?? monthOf(new Date());

/**
 * Everyday categories that keep a colour: the five with the most spending over the past year,
 * numbered in category order so a colour stays with its category. The rest share grey (slot 0).
 */
function catSlots() {
  const from = addMonths(monthOf(new Date()), -11);
  const sum = {};
  for (const e of state.entries) if (e.date.slice(0, 7) >= from) sum[e.categoryId] = (sum[e.categoryId] ?? 0) + e.amount;
  const everyday = state.categories.filter((c) => c.kind === 'variable' && !c.archived && c.id !== 'other');
  const top = new Set(everyday.filter((c) => sum[c.id] > 0).sort((a, b) => sum[b.id] - sum[a.id]).slice(0, 5).map((c) => c.id));
  const slots = {};
  let i = 0;
  for (const c of everyday) if (top.has(c.id)) slots[c.id] = ++i;
  return slots;
}

/** A month's bills and subscriptions (fixed-cost categories), counted from the 1st: what is already recorded,
 *  plus, in this month, recurring payments whose day has not come yet. The budget box adds this to both the
 *  budget and Spent, so Left and Per day stay about everyday spending. Funds and savings stay out. */
function billsFor(m) { return billsComing(m) + kindSpent(m, 'fixed'); }
/** What the month's records in categories of one kind add up to (deleted categories included). */
function kindSpent(m, kind) {
  const ids = new Set(state.categories.filter((c) => c.kind === kind).map((c) => c.id));
  return state.entries.reduce((sum, e) => sum + (ids.has(e.categoryId) && e.date.startsWith(m) ? e.amount : 0), 0);
}
/** Bills and subscriptions still to come this month (none for other months). */
function billsComing(m) {
  if (m !== monthOf(new Date())) return 0;
  const fixed = new Set(state.categories.filter((c) => c.kind === 'fixed').map((c) => c.id));
  // A payment is recorded on its day and its next date moves on, so a next date still in this month is still to come.
  return state.recurring.filter((r) => r.active && r.kind !== 'savings' && fixed.has(r.categoryId) && r.nextDate?.startsWith(m)).reduce((sum, r) => sum + r.amount, 0);
}

/**
 * Spent in a budget box adds up what went out in the month: bills and subscriptions (those still to come
 * this month included, from the 1st), what was paid from funds, and everyday spending. The bills and the
 * fund spending are added to the budget too, so Left and Per day are about everyday spending alone.
 * The line under the bar spells the sum out, so Spent can be checked against the records.
 */
function spentLegend(bills, funds, everyday, over) {
  if (!(bills > 0 || funds > 0)) return '';
  const item = (cls, label, n) => `<span class="legend-item"><i class="dot ${cls}"></i>${label} <b>${yen(n)}</b></span>`;
  return `<span class="spent-legend" aria-hidden="true">${[
    bills > 0 ? item('seg-bills', L('固定費・サブスク', 'Bills & subs'), bills) : '',
    funds > 0 ? item('seg-funds', L('積み立てから', 'From funds'), funds) : '',
    item(over ? 'seg-over' : 'seg-spend', L('ふだん', 'Everyday'), everyday),
  ].join('')}</span>`;
}
/** The label over Spent: bills still to come this month are in it before they are recorded, so say how much. */
const spentLabel = (coming) => `<span class="t-sub">${L('使った', 'Spent')}${coming > 0 ? `<span class="spent-coming">${L(`うち ${yen(coming)} はこれから`, `incl. ${yen(coming)} to come`)}</span>` : ''}</span>`;
/** The same sum for screen readers. */
const spentSpoken = (bills, coming, funds, everyday) => [
  bills > 0 ? L(`固定費・サブスク ${yen(bills)}${coming > 0 ? `（うち ${yen(coming)} はこれから）` : ''}`, `bills and subscriptions ${yen(bills)}${coming > 0 ? ` (${yen(coming)} still to come)` : ''}`) : '',
  funds > 0 ? L(`積み立てから ${yen(funds)}`, `from funds ${yen(funds)}`) : '',
  bills > 0 || funds > 0 ? L(`ふだん ${yen(everyday)}`, `everyday ${yen(everyday)}`) : '',
].filter(Boolean).join(L('、', ', '));

/** The budget box's bar: bills first in grey, then spending from funds in a lighter grey, then everyday spending (red once over), then skips. */
function budgetBar(bills, everyday, spent, moved, funds = 0) {
  const total = bills + funds + everyday;
  if (!(total > 0)) return '<span class="spend-bar" aria-hidden="true"></span>';
  const w = (n) => `${Math.max(0, (n / total) * 100).toFixed(1)}%`;
  const over = spent + moved > everyday;
  const room = Math.max(0, total - bills - funds);
  return `<span class="spend-bar${over ? ' over' : ''}" aria-hidden="true">${bills > 0 ? `<i class="bills" style="width:${w(bills)}"></i>` : ''}${funds > 0 ? `<i class="funds" style="width:${w(funds)}"></i>` : ''}<i style="width:${over ? w(room) : w(Math.min(spent, everyday))}"></i>${!over && moved > 0 ? `<i class="moved" style="width:${w(Math.min(moved, everyday - spent))}"></i>` : ''}</span>`;
}



/** The month's everyday spending against its budget: the same numbers as Home's box, for any month. */
function reportSummary(m) {
  const ids = everydayIds();
  const spent = state.entries.reduce((s, e) => s + (ids.has(e.categoryId) && e.date.startsWith(m) ? e.amount : 0), 0);
  const isNow = m === monthOf(new Date());
  const budget = m >= budgetFrom() ? everydayBudget({ budget: state.budget, categories: state.categories, entries: state.entries, skips: state.skips, month: m }) : 0;
  if (!budget) {
    return `<section class="home-tile wide report-sum">
      <span class="t-head"><span class="t-label">${L('ふだんの出費', 'Everyday spending')}</span></span>
      <span class="money-nums"><span class="money-k">${bigYen(spent)}</span></span>
      ${isNow ? `<button class="link-btn" data-action="open-budget">${L('予算を決めると、予算との比較が出ます', 'Set a budget to compare against it')}</button>`
        : `<span class="t-sub">${L('この月は予算を決める前です', 'Before you set a budget')}</span>`}
    </section>`;
  }
  const moved = everydaySkips(m);
  const left = budget - spent - moved;
  const over = left < 0;
  // As on Home: bills and subscriptions count from the 1st, in the budget and in Spent, so Left is about everyday.
  const bills = billsFor(m);
  const coming = billsComing(m);
  const funds = kindSpent(m, 'sinking');
  let foot;
  if (isNow) {
    const s = todaySummary({ budget: state.budget, categories: state.categories, entries: state.entries, skips: state.skips, today: today() });
    const days = daysInMonth(m);
    const pace = Math.round((budget * (days - s.daysLeft + 1)) / days);
    const diff = pace - spent - moved;
    foot = `<span class="${diff < 0 ? 'over' : ''}">${diff >= 0 ? L(`予算のペースより <b>${yen(diff)}</b> 少なめ`, `<b>${yen(diff)}</b> under budget pace`) : L(`予算のペースより <b>${yen(-diff)}</b> 多め`, `<b>${yen(-diff)}</b> over budget pace`)}</span>
      <span class="${over ? 'over' : ''}">${L('1日あたり', 'Per day')} <b>${yen(over ? 0 : Math.max(0, s.perDay))}</b></span>`;
  } else {
    foot = over ? `<span class="over">${L(`予算を <b>${yen(-left)}</b> 超えました`, `Went <b>${yen(-left)}</b> over budget`)}</span>`
      : `<span>${L(`予算より <b>${yen(left)}</b> 少なく済みました`, `Came in <b>${yen(left)}</b> under budget`)}</span>`;
  }
  return `<section class="home-tile wide report-sum">
      <span class="t-head"><span class="t-label">${L('予算', 'Budget')}<span class="amt">${yenShort(budget + bills + funds)}</span></span>${isNow ? `<span class="t-sub">${L(`あと${daysInMonth(m) - Number(today().slice(8, 10)) + 1}日`, `${daysInMonth(m) - Number(today().slice(8, 10)) + 1} days to go`)}</span>` : ''}</span>
      <span class="money-nums">
        <span class="money-k">${spentLabel(coming)}${bigYen(spent + bills + funds)}</span>
        <span class="money-k right"><span class="t-sub${over ? ' over' : ''}">${over ? L('超過', 'Over') : L('残り', 'Left')}</span>${over ? bigYen(-left, true) : bigYen(left)}</span>
      </span>
      ${budgetBar(bills, budget, spent, moved, funds)}
      ${spentLegend(bills, funds, spent, over)}
      <span class="money-foot report-foot">${foot}</span>
      ${moved > 0 ? `<span class="money-foot report-foot">${moved > 0 ? `<span class="moved-note"><i class="dot seg-goal"></i>${L('我慢して目標へ', 'Skipped, toward a goal')} <b>${yen(moved)}</b></span>` : ''}</span>` : ''}
    </section>`;
}

/** One category against its budget: a grey box as long as the budget, filled as far as was spent, red past it. */
function budgetRow(r, kind, max, slots, groupSum, m) {
  const c = r.category;
  const lim = r.limit, amt = r.amount;
  const inside = lim > 0 ? Math.min(amt, lim) : amt;
  const past = lim > 0 ? Math.max(0, amt - lim) : 0;
  let note, said;
  if (kind === 'sinking') {
    const f = fundStatus({ budget: state.budget, category: c, entries: potEntries(), month: m });
    // What is still in the pot, carried-over months included: 「残り」 as for everyday categories.
    note = !f.shown ? '' : f.balance >= 0 ? L(`残り ${yen(f.balance)}`, `${yen(f.balance)} left`) : `<span class="over">${L('不足', 'Short')} ${yen(-f.balance)}</span>`;
    said = !f.shown ? '' : f.balance >= 0 ? L(`積み立ての残り ${yen(f.balance)}`, `${yen(f.balance)} left in the fund`) : L(`積み立てが ${yen(-f.balance)} 不足`, `the fund is ${yen(-f.balance)} short`);
  } else if (lim > 0) {
    note = past > 0 ? `<span class="over">${L('超過', 'Over')} ${yen(past)}</span>` : L(`残り ${yen(lim - amt)}`, `${yen(lim - amt)} left`);
    said = L(`予算 ${yen(lim)}、`, `budget ${yen(lim)}, `) + (past > 0 ? L(`${yen(past)} 超過`, `${yen(past)} over`) : L(`残り ${yen(lim - amt)}`, `${yen(lim - amt)} left`));
  } else if (kind === 'variable' && budgetBy() === 'category') {
    note = L('予算なし', 'No budget');
    said = note;
  } else {
    note = `${Math.round((amt / Math.max(1, groupSum)) * 100)}%`;
    said = L(`ふだんの出費の${note}`, `${note} of everyday spending`);
  }
  // A category with its own budget is measured against it alone, so one big month elsewhere never
  // squashes it: the outlined box is the budget, and when spending goes past it the bar runs on in red
  // while the box shrinks to show by how much. With one overall amount, the rows share one scale.
  const share = kind === 'variable' && budgetBy() === 'total';
  const scale = lim > 0 ? Math.max(amt, lim) : share ? max : 0;
  const hue = kind === 'variable' ? `c${slots[c.id] ?? 0}` : 'cf';
  return `<button class="row plain bud-row" data-action="cat-records" data-cat="${esc(c.id)}" aria-label="${esc(`${cname(c)} ${yen(amt)}${said ? L('、', ', ') + said : ''}${L('。記録を見る', '. Shows its records')}`)}">
      <span class="bud-top"><span class="title">${ico(c.id)}${esc(cname(c))}</span><span class="amount">${yen(amt)}${lim > 0 ? `<span class="of"> / ${yen(lim)}</span>` : ''}</span></span>
      <span class="bud-line" aria-hidden="true">
        <span class="bud-bar">${!scale ? '' : `${lim > 0 ? `<span class="bud-cap" style="width:max(4px, ${pctOf(lim, scale)}%)"></span>` : ''}${inside > 0 ? `<span class="bud-fill ${hue}" style="width:max(4px, ${pctOf(inside, scale)}%)"></span>` : ''}${past > 0 ? `<span class="bud-over" style="left:calc(max(4px, ${pctOf(lim, scale)}%) + 2px);right:0"></span>` : ''}`}</span>
        <span class="bud-note">${note}</span>
      </span>
      <span class="chev" aria-hidden="true">${ICON.right}</span>
    </button>`;
}

/** The month by category, in three groups: everyday (against the budget), saving up, fixed costs. */
function categoryGroups(m, slots) {
  const rows = breakdown(state.entries, state.categories, state.budget, m);
  const groups = [['variable', L('ふだんの出費', 'Everyday')], ['sinking', L('積み立て', 'Funds')], ['fixed', L('固定費', 'Fixed costs')]];
  const html = groups.map(([kind, label]) => {
    const list = rows.filter((r) => r.category.kind === kind && (r.amount > 0 || r.limit > 0));
    if (!list.length) return '';
    const sum = list.reduce((s, r) => s + r.amount, 0);
    const max = Math.max(1, ...list.map((r) => Math.max(r.amount, r.limit)));
    const body = list.map((r) => (kind === 'fixed'
      ? `<button class="row plain" data-action="cat-records" data-cat="${esc(r.category.id)}"><span class="main"><span class="title">${ico(r.category.id)}${esc(cname(r.category))}</span></span><span class="amount">${yen(r.amount)}</span><span class="chev" aria-hidden="true">${ICON.right}</span></button>`
      : budgetRow(r, kind, max, slots, sum, m))).join('');
    return `<div class="section-head"><span>${label}</span><span>${yen(sum)}</span></div><section class="group bud-group">${body}</section>`;
  }).join('');
  return html || `<section class="group" style="margin-top:12px"><div class="empty">${L('この月の記録はありません。', 'No records this month.')}</div></section>`;
}

/** Everyday spending month by month, stacked by category, with the budget as a dashed line. */
function everydayTrend(m, slots) {
  const now = monthOf(new Date());
  const first = state.entries.at(-1)?.date.slice(0, 7) ?? now;
  // Up to two years (from the first record), never fewer than six columns, and always the month shown.
  let start = addMonths(now, -23);
  if (first > start) start = first;
  if (start > addMonths(now, -5)) start = addMonths(now, -5);
  if (m < start) start = m;
  let n = 1;
  for (let x = start; x < now; x = addMonths(x, 1)) n++;
  const ids = everydayIds();
  const only = state.reportCat && ids.has(state.reportCat) ? state.reportCat : null;
  if (!only) state.reportCat = null;
  const series = everydaySeries({ entries: state.entries, skips: state.skips, categories: state.categories, budget: state.budget, endMonth: now, n, only, byCategory: budgetBy() === 'category', from: budgetFrom() });
  // One huge month (a one-off purchase, say) would flatten every other column. The scale follows the
  // ordinary months: totals are judged against the other totals and budgets against the other budgets,
  // and a month that still does not fit is drawn cut (≈), with its real total on top.
  const median = (xs) => { const v = xs.filter((x) => x > 0).sort((a, b) => a - b); return v.length >= 4 ? v[Math.floor((v.length - 1) / 2)] : Infinity; };
  const mTotal = median(series.map((r) => r.total)), mBudget = median(series.map((r) => r.budget));
  const max = niceMax(Math.max(1, ...series.map((r) => Math.max(r.total > mTotal * 2.5 ? 0 : r.total, r.budget > mBudget * 2.5 ? 0 : r.budget))) * 1.15);
  const anyCut = series.some((r) => r.total > max);
  const anyBudget = series.some((r) => r.budget > 0);
  const anyOver = series.some((r) => r.budget > 0 && r.total > r.budget);

  const cols = series.map((r) => {
    const parts = [];
    let grey = 0;
    for (const [id, v] of Object.entries(r.byCat)) { if (slots[id]) parts.push([slots[id], v]); else grey += v; }
    parts.sort((a, b) => a[0] - b[0]);
    if (grey) parts.push([0, grey]);
    const over = r.budget > 0 && r.total > r.budget;
    const cut = r.total > max;
    const h = cut ? '90' : pctOf(r.total, max);
    const yr = r.month.endsWith('-01') ? `<small>${r.month.slice(0, 4)}</small>` : '';
    return `<button class="tcol${r.month === m ? ' on' : ''}" data-action="month-pick" data-month="${r.month}" aria-pressed="${r.month === m}" aria-label="${esc(`${monthLabel(r.month)} ${yen(r.total)}${r.budget ? L(`、予算 ${yen(r.budget)}`, `, budget ${yen(r.budget)}`) : ''}${over ? L('、予算オーバー', ', over budget') : ''}`)}">
        <span class="plot">
          ${r.budget && r.budget <= max ? `<span class="tbud" style="bottom:${pctOf(r.budget, max)}%"></span>` : ''}
          ${r.total ? `<span class="tstack" style="height:${h}%">${over ? '<i class="tover" style="flex-grow:1"></i>' : parts.map(([s, v]) => `<i class="c${s}" style="flex-grow:${v}"></i>`).join('')}</span>
          ${over && r.budget <= max ? `<span class="tbud on-bar" style="bottom:${pctOf(r.budget, max)}%"></span>` : ''}
          ${cut ? '<span class="tcut" aria-hidden="true"></span>' : ''}
          <span class="tcap${over ? ' over' : ''}" style="bottom:${h}%">${num(r.total)}</span>` : ''}
        </span>
        <span class="m">${yr}<span>${monthShort(r.month)}</span></span>
      </button>`;
  }).join('');

  // Chips: all, then each everyday category spent on in this window (coloured ones first). They are the legend too.
  const spent = new Set(state.entries.filter((e) => ids.has(e.categoryId) && e.date.slice(0, 7) >= start).map((e) => e.categoryId));
  const chipCats = state.categories.filter((c) => spent.has(c.id)).sort((a, b) => (slots[a.id] ?? 99) - (slots[b.id] ?? 99));
  const chips = [`<button class="chip" data-action="trend-cat" data-cat="" aria-pressed="${!only}">${L('すべて', 'All')}</button>`,
    ...chipCats.map((c) => `<button class="chip" data-action="trend-cat" data-cat="${esc(c.id)}" aria-pressed="${c.id === only}"><i class="swatch c${slots[c.id] ?? 0}" aria-hidden="true"></i>${esc(cname(c))}</button>`)].join('');
  return `
    <div class="section-head"><span>${only ? L(`${cname(catById(only))}の推移`, `${cname(catById(only))} by month`) : L('ふだんの出費の推移', 'Everyday spending by month')}</span><span>${L('タップで月を切り替え', 'Tap a month to show it')}</span></div>
    <div class="chips trend-chips" role="group" aria-label="${L('カテゴリで絞り込む', 'Filter by category')}">${chips}</div>
    <section class="group pad">
      <div class="trend2" role="group" aria-label="${L('月ごとのふだんの出費', 'Everyday spending by month')}">${cols}</div>
      ${anyBudget || anyCut ? `<div class="chart-legend">${anyBudget ? `<span><i class="swatch line-budget"></i>${L('予算', 'Budget')}</span>` : ''}${anyOver ? `<span><i class="swatch over"></i>${L('予算オーバーの月', 'Over budget')}</span>` : ''}${anyCut ? `<span><i class="swatch cut"></i>${L('途中を省略', 'Shortened to fit')}</span>` : ''}</div>` : ''}
    </section>`;
}

function viewReport() {
  if (!state.entries.length) {
    return `
    <div class="topbar"></div>
    <h1 class="large-title">${L('分析', 'Insights')}</h1>
    <section class="group"><div class="empty">${L('記録がたまると、ここに予算と実際の使い方、月ごとの移り変わりが出ます。<br>まずは下の ＋ から記録してみてください。', 'As records build up, this compares your spending with your budget and shows how it changes month by month.<br>Start by tapping ＋ below.')}</div></section>`;
  }
  const m = state.reportMonth;
  const slots = catSlots();
  const t = tagTotals(state.entries, m);
  const pct = (v) => (t.total ? (v / t.total) * 100 : 0).toFixed(1);
  const skipped = state.skips.reduce((a, x) => (x.date.startsWith(m) ? { n: a.n + 1, sum: a.sum + x.amount } : a), { n: 0, sum: 0 });

  const thisYear = Number(m.slice(0, 4));
  // Years from the first one with records (at most six): no empty years before you started.
  const firstYear = Number(state.entries.at(-1)?.date.slice(0, 4) ?? thisYear);
  const years = [];
  for (let y = Math.max(thisYear - 5, firstYear); y <= thisYear; y++) years.push({ y, ...tagTotals(state.entries, String(y)) });
  // One row per year, amounts written out: a big year never leaves the others as unreadable stubs.
  // The first year says when it began, so a short first year does not look like a thrifty one.
  const max = Math.max(1, ...years.map((y) => Math.max(y.grow, y.waste)));
  const firstMonth = Number(state.entries.at(-1)?.date.slice(5, 7) ?? 1);
  const bar = (k, v) => `<span class="ybar"><i class="seg-${k}" style="width:${v ? `max(3px, ${pctOf(v, max)}%)` : '0'}"></i></span><b>${yen(v)}</b>`;
  const yearRows = years.map((y) => `<div class="yrow" role="img" aria-label="${esc(L(`${y.y}年 GROW ${num(y.grow)}円 WASTE ${num(y.waste)}円`, `${y.y}: GROW ¥${num(y.grow)}, WASTE ¥${num(y.waste)}`))}">
      <span class="yy">${y.y}${y.y === firstYear && firstMonth > 1 ? `<small>${L(`${firstMonth}月〜`, `from ${monthShort(`${y.y}-${String(firstMonth).padStart(2, '0')}`)}`)}</small>` : ''}</span>
      <span class="ylines"><span class="yline">${bar('grow', y.grow)}</span><span class="yline">${bar('waste', y.waste)}</span></span>
    </div>`).join('');

  return `
    <div class="topbar"></div>
    <h1 class="large-title">${L('分析', 'Insights')}</h1>
    <div class="month-nav report-nav">
      <button class="icon-btn" data-action="month" data-step="-1" aria-label="${L('前の月', 'Previous month')}">${ICON.left}</button>
      <span class="label">${monthLabel(m)}</span>
      <button class="icon-btn" data-action="month" data-step="1" aria-label="${L('次の月', 'Next month')}" ${m >= monthOf(new Date()) ? 'disabled' : ''}>${ICON.right}</button>
    </div>
    ${reportSummary(m)}
    ${categoryGroups(m, slots)}
    ${everydayTrend(m, slots)}

    <div class="section-head"><span>${L('NEED・GROW・WASTE', 'NEED · GROW · WASTE')}</span></div>
    <section class="group pad">
      <div class="chart-head"><span class="chart-value">${yen(t.total)}</span><span class="chart-sub">${L(`${monthShort(m)}のすべての支出`, `All spending in ${monthShort(m)}`)}</span></div>
      <div class="stack-bar" role="img" aria-label="NEED ${pct(t.need)}%、GROW ${pct(t.grow)}%、WASTE ${pct(t.waste)}%">
        <span class="seg-need" style="width:${pct(t.need)}%"></span><span class="seg-grow" style="width:${pct(t.grow)}%"></span><span class="seg-waste" style="width:${pct(t.waste)}%"></span>
      </div>
      <div class="legend">
        <span><i class="dot seg-need"></i>NEED<b>${yen(t.need)}</b></span>
        <span><i class="dot seg-grow"></i>GROW<b>${yen(t.grow)}</b></span>
        <span><i class="dot seg-waste"></i>WASTE<b>${yen(t.waste)}</b></span>
      </div>
      ${skipped.n ? `<div class="skip-line"><span>${L(`我慢したもの ${skipped.n}回`, `Skipped ${count(skipped.n, '', 'time')}`)}</span><b>${yen(skipped.sum)}</b></div>` : ''}
      ${years.length > 1 ? `<div class="sub-head">${L('GROW と WASTE（年ごと）', 'GROW and WASTE by year')}</div>
      <div class="yrows">${yearRows}</div>` : ''}
    </section>
    <section class="group" style="margin-top:12px">
      <button class="row plain" data-action="year-review" data-year="${thisYear}">
        <span class="main"><span class="title">${L(`${thisYear}年の足あと`, `Your ${thisYear}`)}</span><span class="sub">${L('1年のまとめ', 'The year in review')}</span></span>
        <span class="chev" aria-hidden="true">${ICON.right}</span>
      </button>
    </section>`;
}

/** One category's records for the month shown in Insights. */
function viewReportList() {
  const c = catById(state.reportList);
  const m = state.reportMonth;
  const items = state.entries.filter((e) => e.categoryId === c.id && e.date.startsWith(m));
  const sum = items.reduce((s, e) => s + e.amount, 0);
  const r = breakdown(state.entries, state.categories, state.budget, m).find((x) => x.category.id === c.id);
  const lim = c.kind === 'variable' ? r?.limit ?? 0 : 0;
  return `
    <div class="topbar" style="justify-content:flex-start"><button class="text-back" data-action="report-list-close">${ICON.left}${L('分析', 'Insights')}</button></div>
    <h1 class="large-title">${esc(cname(c))}</h1>
    <section class="group pad" style="margin-top:12px">
      <div class="rec-total"><span>${monthLabel(m)} · ${count(items.length, '件', 'record')}</span><span>${yen(sum)}</span></div>
      ${lim ? `<div class="rec-budget">${L(`予算 ${yen(lim)}`, `Budget ${yen(lim)}`)} · ${sum > lim ? `<span class="over">${L(`超過 ${yen(sum - lim)}`, `Over ${yen(sum - lim)}`)}</span>` : L(`残り ${yen(lim - sum)}`, `${yen(lim - sum)} left`)}</div>` : ''}
    </section>
    ${items.length ? dayGroups(items) : `<section class="group" style="margin-top:12px"><div class="empty">${L('この月の記録はありません。', 'No records this month.')}</div></section>`}`;
}

/** A goal's own page: where it stands, what it needs, where last month's money came from, and the skips. */
function viewGoal() {
  const c = catById(state.goalView);
  const g = goalOf(c);
  const back = state.tab === 'report' ? L('分析', 'Insights') : state.tab === 'settings' ? L('設定', 'Settings') : L('ホーム', 'Home');
  const m = monthOf(new Date());
  const mine = state.skips.filter((x) => x.goalId === c.id);
  const thisMonth = mine.filter((x) => x.date.startsWith(m)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.createdAt ?? '').localeCompare(a.createdAt ?? '')));
  const lastCount = mine.filter((x) => x.date.startsWith(g.last.month)).length;
  const days = g.daysLeft;
  const byText = c.goal.by ? dayLabel(c.goal.by, '') : '';
  const pace = days && g.toGo > 0 ? `
    <div class="section-head" style="padding-left:4px"><span>${L('期限に間に合わせるには', 'To get there in time')}</span></div>
    <section class="group goal-pace">
      <div><b>${yen(g.perDay)}</b><span>${L('1日あたり', 'a day')}</span></div>
      <div><b>${yen(g.perWeek)}</b><span>${L('1週あたり', 'a week')}</span></div>
      <div><b>${yen(g.perMonth)}</b><span>${L('1か月あたり', 'a month')}</span></div>
    </section>` : '';
  // Last month: one bar, budgets not spent (ochre) then skips (navy, the goal colour), against what a month needs.
  const inflow = g.last.fromBudget + g.last.skipped;
  const need = days && g.toGo > 0 ? g.perMonth : 0;
  const scale = Math.max(inflow, need, 1) * 1.08;
  const w = (v) => `${((v / scale) * 100).toFixed(1)}%`;
  const verdict = !need ? '' : inflow >= need ? `<span class="ok">${L('ペースに足りています', 'On pace')}</span>`
    : L(`必要 ${yen(need)} · あと ${yen(need - inflow)}`, `${yen(need)} needed · ${yen(need - inflow)} short`);
  // A goal started this month has no last month yet: say when that part begins, rather than call it short.
  const fresh = (!c.fundFrom || c.fundFrom > g.last.month) && inflow === 0 && !g.last.spent;
  const line = (dot, title, sub, amount) => `<div class="row plain goal-line"><span class="main stack"><span class="title">${dot ? `<i class="dot ${dot}"></i>` : ''}${title}</span>${sub ? `<span class="sub">${sub}</span>` : ''}</span><span class="amount">${amount}</span></div>`;
  return `
    <div class="topbar" style="justify-content:flex-start"><button class="text-back" data-action="goal-close">${ICON.left}${back}</button></div>
    <h1 class="large-title">${esc(goalName(c))}</h1>
    <section class="group pad goal-hero">
      <div class="gh-top">
        <div class="gh-nums">
          <span class="gh-label">${L('貯まった額', 'Saved')}</span>
          <span class="gh-big">${yen(g.saved)}</span>
          <span class="gh-of">${g.reached ? L(`目標 ${yen(g.target)} に届きました`, `You’ve reached ${yen(g.target)}`) : L(`目標 ${yen(g.target)} · あと <b>${yen(g.toGo)}</b>`, `of ${yen(g.target)} · <b>${yen(g.toGo)}</b> to go`)}</span>
        </div>
        ${c.goal.photo ? `<img class="gh-photo" src="${esc(c.goal.photo)}" alt="">` : ''}
      </div>
      <span class="goal-bar gh-bar" aria-hidden="true"><i style="width:${(g.progress * 100).toFixed(1)}%"></i></span>
      <div class="gh-foot"><span><b>${pct1(g.progress)}%</b> ${L('達成', 'there')}</span>${days !== null ? `<span>${L(`期限 ${byText} · あと <b>${days.toLocaleString('ja-JP')}日</b>`, `By ${byText} · <b>${days.toLocaleString('en-US')} ${days === 1 ? 'day' : 'days'}</b> left`)}</span>` : `<button class="link-btn" data-action="goal-edit">${L('期限を決める', 'Set a date')}</button>`}</div>
    </section>
    ${pace}
    ${fresh ? `<p class="note goal-fresh" style="padding-left:4px">${L(`先月の振り返りは、${monthLabel(addMonths(m, 1))}からここに出ます。`, `A look back at last month shows here from ${monthLabel(addMonths(m, 1))}.`)}</p>` : `
    <div class="section-head" style="padding-left:4px"><span>${L(`先月 · ${monthLabel(g.last.month)}`, `Last month · ${monthLabel(g.last.month)}`)}</span></div>
    <section class="group pad goal-last">
      <div class="gl-bar" aria-hidden="true">${g.last.fromBudget > 0 ? `<i class="from-budget" style="width:${w(g.last.fromBudget)}"></i>` : ''}${g.last.skipped > 0 ? `<i class="from-skips" style="width:${w(g.last.skipped)}"></i>` : ''}${need ? `<span class="gl-need" style="left:${w(need)}"></span>` : ''}</div>
      <div class="gl-cap"><span>${L(`${yen(inflow)} 貯まりました`, `${yen(inflow)} put away`)}</span><span>${verdict}</span></div>
    </section>
    <section class="group" style="margin-top:8px">
      ${line('from-budget', L('予算の余り', 'Left over from budgets'), L('使わなかった予算', 'Budget you didn’t spend'), yen(g.last.fromBudget))}
      ${line('seg-goal', L('我慢した', 'Skipped'), count(lastCount, '回', 'time'), yen(g.last.skipped))}
      ${g.last.spent > 0 ? line('', L('使った', 'Spent from it'), '', `−${yen(g.last.spent)}`) : ''}
    </section>`}
    <div class="section-head" style="padding-left:4px"><span>${L('今月我慢したもの', 'Skipped this month')}</span><span>${thisMonth.length ? yen(g.skippedThisMonth) : ''}</span></div>
    ${thisMonth.length ? `<section class="group">${thisMonth.map((x) => `<button class="row plain" data-action="skip-open" data-id="${esc(x.id)}"><span class="main stack"><span class="title">${esc(x.memo || catName(x.categoryId))}</span><span class="sub">${esc(catName(x.categoryId))} · ${dateLabel(x.date)}</span></span><span class="amount">${yen(x.amount)}</span></button>`).join('')}</section>`
      : `<section class="group"><div class="empty">${L('まだありません。記録の画面で「我慢した」を選ぶと、ここに貯まります。', 'Nothing yet. On the record screen, choose “Skipped” to put money here.')}</div></section>`}
    <section class="group" style="margin-top:20px">
      <button class="row plain" data-action="goal-edit"><span class="main"><span class="title">${L('目標を編集', 'Edit goal')}</span></span><span class="chev" aria-hidden="true">${ICON.right}</span></button>
    </section>`;
}

/** Recurring payments planned per month for a fixed category (savings are not spending). */
const plannedFor = (id) => state.recurring.filter((r) => r.active && r.categoryId === id && r.kind !== 'savings').reduce((s, r) => s + monthly(r), 0);

/** The carry-over switch under everyday spending, with what it adds this month. */
function carryRow() {
  const on = !!state.budget.carry?.on;
  const goals = goalCats();
  const to = carryTo();
  const args = { budget: state.budget, categories: state.categories, entries: state.entries, skips: state.skips, month: monthOf(new Date()) };
  const add = on ? carryIn(args) : 0;
  const routed = to ? leftoverChain(args).routed : 0;
  const note = !on
    ? L(`ふだんの出費が予算より少なかった月は、残りを翌月の予算に足します${goals.length ? '（目標に貯めることもできます）' : ''}。使いすぎた月は、繰り越しがゼロに戻ります。`, `When a month’s everyday spending stays under budget, what’s left is added to next month${goals.length ? ' (or put toward a goal)' : ''}. A month that goes over starts again from zero.`)
    : to
      ? L(`月が変わると、その月の余りが「${esc(goalName(catById(to)))}」に入ります。${routed > 0 ? `これまでに <b>${yen(routed)}</b> 入りました。` : ''}使いすぎた月は、何も入りません。`, `When a month ends, what’s left goes to “${esc(goalName(catById(to)))}”.${routed > 0 ? ` <b>${yen(routed)}</b> has gone in so far.` : ''} A month that goes over sends nothing.`)
    : add > 0
      ? L(`先月までの残り <b>${yen(add)}</b> を足して、今月のふだんの予算は <b>${yen(everydayBase(args) + add)}</b> です。`, `<b>${yen(add)}</b> left over is added, so this month’s everyday budget is <b>${yen(everydayBase(args) + add)}</b>.`)
      : L('先月からの繰り越しはありません。今月余った分は、来月の予算に足されます。', 'Nothing carried over from last month. What’s left this month will be added to next month.');
  return `<section class="group" style="margin-top:12px">
      <button class="row plain" role="switch" aria-checked="${on}" data-action="budget-carry">
        <span class="main"><span class="title">${goals.length ? L('余った分を繰り越す', 'Carry leftovers over') : L('余った分を翌月に繰り越す', 'Carry leftovers into next month')}</span></span>
        <span class="switch" aria-hidden="true"></span>
      </button>
      ${on && goals.length ? `<div class="carry-to">
        <span class="pick-label" id="carry-to-label">${L('余った分の行き先', 'Where leftovers go')}</span>
        <div class="seg" role="group" aria-labelledby="carry-to-label" style="grid-template-columns:repeat(${Math.min(3, goals.length + 1)},minmax(0,1fr))">${[['', L('翌月の予算', 'Next month')], ...goals.map((c) => [c.id, esc(goalName(c))])].map(([v, l]) => `<button data-action="carry-to" data-to="${esc(v)}" aria-pressed="${(to ?? '') === v}">${l}</button>`).join('')}</div>
      </div>` : ''}
    </section>
    <p class="note">${note}</p>`;
}

/** Whether a skip comes off this month's budget at once, or only out of the leftover at month end. */
function skipBudgetRow() {
  const on = !state.budget.skipsKeepBudget;
  const carry = !!state.budget.carry?.on;
  const note = on
    ? L('我慢した額は、使ったのと同じだけ今月の残りと1日あたりから引きます。浮いたお金をそのまま目標に回せます。', 'A skip lowers Left and Per day as if you’d spent it, so the money you didn’t spend goes straight to the goal.')
    : carry
      ? L('我慢しても、今月の残りと1日あたりは減りません。月末に、繰り越す前の余りから先に取り分けます（余りがマイナスになることはありません）。', 'A skip doesn’t lower Left or Per day. At month end it comes out of what’s left before that carries over (never below zero).')
      : L('我慢しても、今月の残りと1日あたりは減りません。目標の額にだけ足します。', 'A skip doesn’t lower Left or Per day. It only adds to the goal.');
  return `<section class="group" style="margin-top:12px">
      <button class="row plain" role="switch" aria-checked="${on}" data-action="skips-budget">
        <span class="main"><span class="title">${L('我慢した額を今月の予算から引く', 'Take skips off this month’s budget')}</span></span>
        <span class="switch" aria-hidden="true"></span>
      </button>
    </section>
    <p class="note">${note}</p>`;
}

/** The plan against take-home pay: bills and subscriptions go out, savings and funds go to the future, everyday is to spend. */
function planTotals() {
  const t = budgetTotals();
  const savings = state.recurring.filter((r) => r.active && r.kind === 'savings').reduce((s, r) => s + monthly(r), 0);
  const income = state.budget.income ?? 0;
  const out = t.fixed, future = savings + t.sinking, spend = t.variable;
  return { income, out, savings, funds: t.sinking, future, spend, left: income - out - future - spend };
}

/** Everything under the take-home pay: the split bar, the three parts, and what is left to plan (or how far over). */
function planBody() {
  const p = planTotals();
  const key = (cls, label, sub, n, extra = '') => `<div class="plan-key${extra}"><i class="plan-dot ${cls}" aria-hidden="true"></i><span class="plan-name">${label}<small>${sub}</small></span><b>${yen(n)}</b></div>`;
  const keys = key('out', L('出ていく', 'Goes out'), L('固定費・サブスク', 'Bills and subscriptions'), p.out)
    + key('future', L('未来へ', 'For the future'), L('先取り貯蓄・積み立て', 'Savings and funds'), p.future)
    + key('spend', L('使う', 'To spend'), L('ふだんの出費', 'Everyday spending'), p.spend);
  if (!p.income) return `${keys}<p class="plan-hint">${L('毎月の手取りを入れると、ぜんぶが手取りの中に収まっているか分かります。', 'Enter your monthly take-home pay to see whether everything fits in it.')}</p>`;
  const over = p.left < 0;
  // Scaled to the pay, or to the plan when the plan is bigger (the pay is then marked on the bar).
  const scale = Math.max(p.income, p.out + p.future + p.spend);
  const w = (n) => `${((n / scale) * 100).toFixed(2)}%`;
  const bar = `<div class="plan-bar" aria-hidden="true">${p.out ? `<i class="out" style="width:${w(p.out)}"></i>` : ''}${p.future ? `<i class="future" style="width:${w(p.future)}"></i>` : ''}${p.spend ? `<i class="spend" style="width:${w(p.spend)}"></i>` : ''}${over ? `<span class="plan-over-zone" style="left:${w(p.income)}"></span>` : ''}</div>`;
  const last = over
    ? `<button class="plan-key plan-left over" data-action="plan-open" data-mode="over"><i class="plan-dot over" aria-hidden="true"></i><span class="plan-name">${L('手取りをオーバー', 'Over your take-home pay')}<small>${L('押して、減らすところを選ぶ', 'Tap to choose what to trim')}</small></span><b>${yen(-p.left)}</b><span class="chev" aria-hidden="true">${ICON.right}</span></button>`
    : p.left === 0
      ? `<div class="plan-key plan-left done"><i class="plan-dot rest" aria-hidden="true"></i><span class="plan-name">${L('ぜんぶ割り当てました', 'All planned')}<small>${L('手取りをちょうど使い切る計画です', 'Every yen of your pay has a job')}</small></span><b class="plan-check"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></b></div>`
      : `<button class="plan-key plan-left" data-action="plan-open"><i class="plan-dot rest" aria-hidden="true"></i><span class="plan-name">${L('まだ割り当てていない', 'Not planned yet')}<small>${L('押して、行き先を決める', 'Tap to choose where it goes')}</small></span><b>${yen(p.left)}</b><span class="chev" aria-hidden="true">${ICON.right}</span></button>`;
  return bar + keys + last;
}

/** The top of the Budget tab: take-home pay, typed straight in, and the plan under it. */
function planCard() {
  const v = state.budget.income;
  return `<section class="group pad plan-card">
      <label class="hero-label" for="b-income">${L('毎月の手取り', 'Take-home pay')}</label>
      <div class="plan-pay"><span class="yen">¥</span><input id="b-income" class="plan-input" inputmode="numeric" data-budget="__income" value="${v ? num(v) : ''}" placeholder="0" autocomplete="off" aria-label="${L('毎月の手取り', 'Monthly take-home pay')}">${ICON.pencil}</div>
      <div id="plan-body">${planBody()}</div>
    </section>`;
}

/** Refresh the plan and the section totals after an amount changes, without re-rendering (focus stays put). */
function refreshPlan() {
  const body = $('#plan-body'); if (body) body.innerHTML = planBody();
  const t = budgetTotals();
  const f = $('[data-plan-sum="funds"]'); if (f) f.textContent = yen(t.sinking);
  const e = $('[data-plan-sum="everyday"]'); if (e) e.textContent = yen(t.variable);
}

const nameBtn = (c) => `<button class="cat-name" data-action="c-edit" data-id="${esc(c.id)}" aria-label="${esc(L(`${cname(c)}を編集`, `Edit ${cname(c)}`))}">${ico(c.id)}<span class="title">${esc(cname(c))}</span></button>`;
const budgetInput = (c) => `<span style="color:var(--ink-soft)">¥</span><input class="budget-input" id="b-${esc(c.id)}" inputmode="numeric" data-budget="${esc(c.id)}" value="${state.budget.standard[c.id] ? num(state.budget.standard[c.id]) : ''}" placeholder="0" aria-label="${esc(L(`${cname(c)}の毎月の予算`, `Monthly budget for ${cname(c)}`))}">`;

/** Funds in the Budget tab: the monthly amount, and where each stands (and how far from its goal). */
function planFunds() {
  const funds = state.categories.filter((c) => !c.archived && c.kind === 'sinking');
  // The status gets its own full-width line under the name, so it never squeezes beside the amount.
  const rows = funds.map((c) => `<div class="row plain fund-row">
      ${nameBtn(c)}${budgetInput(c)}
      <button class="fund-detail" data-action="c-edit" data-id="${esc(c.id)}" tabindex="-1" aria-hidden="true"><span class="fund-sub">${fundSub(c)}</span></button>
    </div>`).join('');
  return `<div class="section-head"><span><i class="plan-dot future" aria-hidden="true"></i>${CAT_KIND_LABEL.sinking}</span><span class="plan-sum" data-plan-sum="funds">${yen(budgetTotals().sinking)}</span></div>
    <section class="group">${rows}<button class="row plain add-row" data-action="c-new"><span class="main"><span class="title">${L('＋ 積み立てを追加', '＋ Add a fund')}</span></span></button></section>
    <p class="note">${L('使わなかった分が貯まっていく、別枠のお金です。「今日の残り」には入りません。カテゴリを押すと、目標を決めたり、積み立てをやめたりできます。', 'Pots that build up with what you don’t spend. Not part of “Left for today”. Tap one to set a goal or stop saving.')}</p>`;
}

/** Everyday spending in the Budget tab: one amount or by category, then the carry-over switch. */
function planEveryday() {
  const by = budgetBy();
  const cats = state.categories.filter((c) => !c.archived && c.kind === 'variable');
  return `<div class="section-head" id="plan-everyday"><span><i class="plan-dot spend" aria-hidden="true"></i>${L('ふだんの出費', 'Everyday spending')}</span><span class="plan-sum" data-plan-sum="everyday">${yen(budgetTotals().variable)}</span></div>
    <div class="seg" role="group" aria-label="${L('ふだんの出費の決め方', 'How to budget everyday spending')}" style="margin-bottom:10px;grid-template-columns:repeat(2,minmax(0,1fr))">
      <button data-action="budget-by" data-by="total" aria-pressed="${by === 'total'}">${L('まとめて決める', 'One amount')}</button>
      <button data-action="budget-by" data-by="category" aria-pressed="${by === 'category'}">${L('カテゴリごとに決める', 'By category')}</button>
    </div>
    ${by === 'total' ? `<section class="group">
      <div class="row plain">
        <span class="main"><span class="title">${L('1か月に使うお金', 'To spend each month')}</span></span>
        <span style="color:var(--ink-soft)">¥</span><input class="budget-input" id="b-simple" inputmode="numeric" data-budget="__simple" value="${state.budget.simple ? num(state.budget.simple) : ''}" placeholder="0" aria-label="${L('ふだんの出費に1か月に使うお金', 'Monthly amount for everyday spending')}">
      </div>
    </section>
    <p class="note">${L('食費や日用品などを分けずに、1つの金額で決めます。ホームの「今月の予算」と「今日の残り」は、この金額から計算します。', 'One amount for food, daily needs and the rest. This month’s budget on Home, and what’s left for today, come from it.')}</p>`
    : `<section class="group">${cats.map((c) => `<div class="row plain">${nameBtn(c)}${budgetInput(c)}</div>`).join('')}</section>
    <p class="note">${L('カテゴリごとの金額の合計から「今日の残り」を計算します。', '“Left for today” is worked out from the total of these amounts.')}</p>`}
    ${carryRow()}`;
}
/** Amounts that can differ for one month: the overall amount or the everyday categories (whichever is in use), and funds. Fixed costs follow Recurring. */
function monthIds() {
  const by = budgetBy();
  const ids = state.categories.filter((c) => !c.archived && (c.kind === 'sinking' || (c.kind === 'variable' && by === 'category'))).map((c) => c.id);
  return by === 'total' ? ['__simple', ...ids] : ids;
}
/** Months from this one on that have amounts of their own. */
function changedMonths() {
  const ids = new Set(monthIds()), from = monthOf(new Date());
  return Object.entries(state.budget.overrides ?? {}).filter(([m, o]) => m >= from && Object.keys(o).some((k) => ids.has(k))).map(([m]) => m).sort();
}

/** Every category by kind: tap one to rename it, change its icon or tag, save up in it, or delete it. */
function viewCategories() {
  const live = state.categories.filter((c) => !c.archived);
  const chev = `<span class="chev" aria-hidden="true">${ICON.right}</span>`;
  const row = (c, sub = '') => `<button class="row plain" data-action="c-edit" data-id="${esc(c.id)}" aria-label="${esc(L(`${cname(c)}を編集`, `Edit ${cname(c)}`))}">${ico(c.id)}<span class="main"><span class="title">${esc(cname(c))}</span>${sub}</span>${chev}</button>`;
  const part = (kind, head) => {
    const list = live.filter((c) => c.kind === kind);
    return list.length ? `<div class="section-head"><span>${head}</span></div><section class="group">${list.map((c) => row(c)).join('')}</section>` : '';
  };
  const hidden = state.categories.filter((c) => c.archived).map((c) => row(c, `<span class="sub">${L('タップして戻す', 'Tap to restore')}</span>`)).join('');
  return `
    <div class="topbar" style="justify-content:flex-start"><button class="text-back" data-action="settings-view" data-view="main">${ICON.left}${L('設定', 'Settings')}</button></div>
    <h1 class="large-title">${L('カテゴリ', 'Categories')}</h1>
    ${part('variable', L('ふだんの出費', 'Everyday spending'))}
    ${part('sinking', CAT_KIND_LABEL.sinking)}
    ${part('fixed', CAT_KIND_LABEL.fixed)}
    <section class="group" style="margin-top:20px">
      <button class="row plain add-row" data-action="c-new"><span class="main"><span class="title">${L('＋ カテゴリを追加', '＋ Add a category')}</span></span></button>
    </section>
    <p class="note">${L('カテゴリを押すと、名前やアイコン、最初に選ばれるタグの変更、積み立て、削除ができます。', 'Tap a category to rename it, change its icon or starting tag, save up in it, or delete it.')}</p>
    ${hidden ? `<div class="section-head"><span>${L('削除したカテゴリ', 'Deleted categories')}</span></div><section class="group">${hidden}</section>` : ''}`;
}

function viewBudgetMonth(month) {
  const o = state.budget.overrides?.[month] ?? {};
  const by = budgetBy();
  const live = state.categories.filter((c) => !c.archived);
  // One row: a label (with 変更 once this month differs) and the month's amount, the usual one greyed as the placeholder.
  const amountRow = (id, label, usual, aria) => `<div class="row plain${id in o ? ' is-over' : ''}">
      <span class="cat-name static">${label}<span class="pill override">${L('変更', 'Changed')}</span></span>
      <span style="color:var(--ink-soft)">¥</span><input class="budget-input" inputmode="numeric" data-budget="${esc(id)}" data-month="${month}" value="${id in o ? num(o[id]) : ''}" placeholder="${num(usual)}" aria-label="${esc(aria)}">
    </div>`;
  const catRow = (c) => amountRow(c.id, `${ico(c.id)}<span class="title">${esc(cname(c))}</span>`, state.budget.standard[c.id] ?? 0, L(`${cname(c)}の${monthLabel(month)}の予算`, `${cname(c)} budget for ${monthLabel(month)}`));
  // Only amounts set on the budget page can change for one month; fixed costs follow Recurring.
  const everyday = by === 'total'
    ? amountRow('__simple', `<span class="title">${L('1か月の金額', 'Amount')}</span>`, state.budget.simple ?? 0, L(`${monthLabel(month)}のふだんの出費`, `Everyday spending in ${monthLabel(month)}`))
    : live.filter((c) => c.kind === 'variable').map(catRow).join('');
  const sinking = live.filter((c) => c.kind === 'sinking').map(catRow).join('');
  return `
    <div class="topbar" style="justify-content:flex-start">${state.tab === 'recurring'
      ? `<button class="text-back" data-action="plan-back">${ICON.left}${L('予算', 'Budget')}</button>`
      : `<button class="text-back" data-action="settings-view" data-view="main">${ICON.left}${L('設定', 'Settings')}</button>`}</div>
    <h1 class="large-title">${L('特定の月だけ変える', 'Change one month')}</h1>
    <section class="group pad" style="margin-bottom:12px"><div class="month-nav">
      <button class="icon-btn" data-action="budget-month" data-step="-1" aria-label="${L('前の月', 'Previous month')}">${ICON.left}</button>
      <span class="label">${monthLabel(month)}</span>
      <button class="icon-btn" data-action="budget-month" data-step="1" aria-label="${L('次の月', 'Next month')}">${ICON.right}</button>
    </div></section>
    <section class="group pad" id="budget-summary">${budgetSummary(month)}</section>
    <div class="section-head"><span>${L('ふだんの出費', 'Everyday spending')}</span></div>
    <section class="group">${everyday}</section>
    ${sinking ? `<div class="section-head"><span>${CAT_KIND_LABEL.sinking}</span></div><section class="group">${sinking}</section>` : ''}
    <p class="note">${L('空欄はいつもの金額のままです（薄い数字）。この月だけ変えたいところに金額を入れてください。固定費は「予算」タブの定期の金額のままです。', 'Empty fields keep the usual amount (in grey). Enter an amount only where this month is different. Fixed costs follow Recurring.')}</p>
    <section class="group" id="budget-reset" style="margin-top:12px" ${Object.keys(o).length ? '' : 'hidden'}><button class="row plain" data-action="budget-reset-month"><span class="main"><span class="title tag-waste">${L('この月をいつもの金額に戻す', 'Reset this month to usual')}</span></span></button></section>`;
}

function viewSettings() {
  if (state.settingsView === 'month') return viewBudgetMonth(state.budgetMonth);
  if (state.settingsView === 'categories') return viewCategories();
  if (state.settingsView === 'help') return viewHelp();
  const themes = [['auto', L('自動', 'Auto')], ['light', L('ライト', 'Light')], ['dark', L('ダーク', 'Dark')]];
  const langs = [['auto', L('自動', 'Auto')], ['ja', '日本語'], ['en', 'English']];
  const lastBackup = state.settings.lastBackup ? dateLabel(state.settings.lastBackup.slice(0, 10)) : L('まだありません', 'never');
  const t = budgetTotals(), changed = changedMonths();
  const goals = goalCats(), hg = homeGoal();
  const goalRows = goals.map((c) => {
    const g = goalOf(c);
    return `<button class="row plain goal-row" data-action="goal-open" data-cat="${esc(c.id)}">${goalThumb(c)}<span class="main stack"><span class="title">${esc(goalName(c))}</span><span class="sub">${yenShort(g.saved)} / ${yenShort(g.target)} · ${pct1(g.progress)}%</span></span><span class="chev" aria-hidden="true">${ICON.right}</span></button>`;
  }).join('');
  return `
    <div class="topbar"></div>
    <h1 class="large-title">${L('設定', 'Settings')}</h1>
    <div class="section-head"><span>${L('予算', 'Budget')}</span></div>
    <section class="group settings-budget">
      <button class="row plain" data-action="open-budget">
        <span class="main stack"><span class="title">${L('いつもの予算', 'Monthly budget')}</span><span class="sub">${L('「予算」タブで、手取り・定期・予算をまとめて決めます', 'Set pay, recurring and budgets in the Budget tab')}</span></span>
        <span class="amount" style="font-weight:400;color:var(--ink-soft)">${t.variable || t.sinking ? yen(t.variable) : L('未設定', 'Not set')}</span>
        <span class="chev" aria-hidden="true">${ICON.right}</span>
      </button>
      <button class="row plain" data-action="settings-view" data-view="month">
        <span class="main stack"><span class="title">${L('特定の月だけ変える', 'Change one month')}</span><span class="sub">${changed.length ? L(`変更中：${changed.map(monthShort).join('・')}`, `Changed: ${changed.map(monthShort).join(', ')}`) : L('年末や旅行の月などに', 'For a holiday month, say')}</span></span>
        <span class="chev" aria-hidden="true">${ICON.right}</span>
      </button>
    </section>

    <div class="section-head"><span>${L('目標', 'Goals')}</span></div>
    <section class="group">
      ${goalRows}
      <button class="row plain add-row" data-action="goal-new"><span class="main"><span class="title">${L('＋ 目標を追加', '＋ Add a goal')}</span></span></button>
    </section>
    ${goals.length ? `<section class="group" style="margin-top:12px">
      <button class="row plain" role="switch" aria-checked="${!!hg}" data-action="home-goal">
        <span class="main"><span class="title">${L('ホームに目標を出す', 'Show a goal on Home')}</span></span>
        <span class="switch" aria-hidden="true"></span>
      </button>
      ${hg && goals.length > 1 ? `<div class="carry-to">
        <span class="pick-label" id="home-goal-label">${L('出す目標', 'Which goal')}</span>
        <div class="seg" role="group" aria-labelledby="home-goal-label" style="grid-template-columns:repeat(${Math.min(3, goals.length)},minmax(0,1fr))">${goals.map((c) => `<button data-action="home-goal-pick" data-id="${esc(c.id)}" aria-pressed="${c.id === hg.id}">${esc(goalName(c))}</button>`).join('')}</div>
      </div>` : ''}
    </section>` : ''}
    <p class="note">${goals.length
      ? L('目標には、記録の画面で「我慢した」金額と、積み立ての余りが貯まります。予算の余りも、「いつもの予算」で目標に回せます。', 'A goal fills with what you mark as “Skipped” on the record screen and what its fund doesn’t spend. Under Monthly budget, leftovers can go to it too.')
      : L('欲しいものや行きたい場所の金額を決めておくと、買うのを我慢した金額をそこに貯められます。', 'Set an amount for something you want, and put what you skip buying toward it.')}</p>
    ${goals.length ? skipBudgetRow() : ''}

    <section class="group" style="margin-top:12px">
      <button class="row plain" data-action="settings-view" data-view="categories">
        <span class="main stack"><span class="title">${L('カテゴリ', 'Categories')}</span><span class="sub">${L('名前・アイコン・追加・削除', 'Names, icons, add, delete')}</span></span>
        <span class="amount" style="font-weight:400;color:var(--ink-soft)">${state.categories.filter((c) => !c.archived).length}</span>
        <span class="chev" aria-hidden="true">${ICON.right}</span>
      </button>
      <button class="row plain" data-action="settings-view" data-view="help">
        <span class="main stack"><span class="title">${L('使い方', 'How it works')}</span><span class="sub">${L('記録・タグ・ホーム・積み立て・目標・定期', 'Records, tags, Home, saving up, goals, recurring')}</span></span>
        <span class="chev" aria-hidden="true">${ICON.right}</span>
      </button>
    </section>

    <div class="section-head"><span>${L('データ', 'Data')}</span><span class="${needsBackup() ? 'tag-waste' : ''}">${needsBackup() ? '● ' : ''}${L(`最後のバックアップ：${lastBackup}`, `Last backup: ${lastBackup}`)}</span></div>
    <section class="group">
      <button class="row plain" data-action="backup"><span class="main"><span class="title">${L('バックアップを書き出す', 'Export a backup')}</span></span></button>
      <button class="row plain" data-action="pick" data-input="file-restore"><span class="main"><span class="title">${L('バックアップから戻す', 'Restore from a backup')}</span></span></button>
    </section>
    <p class="note">${L('データはこの端末の中だけにあります。ときどきバックアップを書き出して、「ファイル」や AirDrop で端末の外にも残してください。', 'Your data lives only on this device. Export a backup now and then, and keep it in Files or send it with AirDrop.')}</p>

    <div class="section-head"><span>${L('記録', 'Recording')}</span></div>
    <section class="group">
      <button class="row plain" role="switch" aria-checked="${startOnRecord()}" data-action="start-on-record">
        <span class="main"><span class="title">${L('開いたら記録画面から始める', 'Open on the record screen')}</span></span>
        <span class="switch" aria-hidden="true"></span>
      </button>
    </section>

    <div class="section-head"><span>${L('表示', 'Display')}</span></div>
    <section class="group pad">
      <div class="seg" role="group" aria-label="${L('テーマ', 'Theme')}">${themes.map(([v, l]) => `<button data-action="theme" data-theme-value="${v}" aria-pressed="${state.settings.theme === v}">${l}</button>`).join('')}</div>
    <div class="section-head"><span>${L('言語', 'Language')}</span></div>
    <div class="seg" role="group" aria-label="${L('言語', 'Language')}">${langs.map(([v, l]) => `<button data-action="lang" data-lang="${v}" aria-pressed="${(state.settings.lang ?? 'auto') === v}">${l}</button>`).join('')}</div>
    </section>

    <div class="section-head"><span>${L('ほかのアプリから', 'From another app')}</span></div>
    <section class="group">
      <button class="row plain" data-action="pick" data-input="file-eb"><span class="main"><span class="title">${L('ExpenseBook から読み込む（CSV）', 'Import from ExpenseBook (CSV)')}</span></span></button>
    </section>

    <section class="group" style="margin-top:28px">
      <button class="row plain" data-action="wipe"><span class="main"><span class="title tag-waste">${L('すべてのデータを削除', 'Delete all data')}</span></span></button>
    </section>
    <p class="note">Money Atlas ${VERSION} · ${L(`${state.entries.length.toLocaleString('ja-JP')} 件の記録`, count(state.entries.length, '', 'record'))}</p>`;
}

/** A short guide: what each part is for, in the order people meet them. */
function viewHelp() {
  const part = (title, body) => `<div class="section-head"><span>${title}</span></div><section class="group pad help">${body}</section>`;
  return `
    <div class="topbar" style="justify-content:flex-start"><button class="text-back" data-action="settings-view" data-view="main">${ICON.left}${L('設定', 'Settings')}</button></div>
    <h1 class="large-title">${L('使い方', 'How it works')}</h1>
    <p class="help-lead">${L('Money Atlas は、使ったお金を記録して、ムダを減らし、自分を育てることにお金を回すためのアプリです。', 'Money Atlas helps you record what you spend, cut waste, and put more of your money into growing yourself.')}</p>
    ${part(L('記録する', 'Recording'), L(`<p>下の ＋ を押して、金額とカテゴリを選んで保存します。キーパッドは電卓にもなります（＋ − × ÷）。</p>
      <p>よく使う組み合わせ（ランチ ¥580 など）は、金額を打つと候補に出るので、ワンタップで記録できます。いらない候補は、左の鉛筆を押すか候補を長押しして、× で外せます（記録は消えません）。</p>
      <p>入力画面は、下にスワイプすると閉じます。記録は一覧で押すと直せて、左にスワイプすると削除できます（すぐなら「元に戻す」で戻せます）。</p>`, `<p>Tap ＋ below, enter the amount, pick a category and save. The keypad works as a calculator too (＋ − × ÷).</p>
      <p>Things you often buy (lunch ¥580, say) show up as suggestions once you type an amount, so one tap records them. To remove a suggestion, tap the pencil on the left or press and hold it, then tap × (your records stay).</p>
      <p>Swipe the record screen down to close it. Tap a record in the list to change it, or swipe it left to delete it (tap Undo right after if you didn’t mean to).</p>`))}
    ${part(L('タグ', 'Tags'), L(`<p><b class="tag-need">NEED</b>　暮らしに必要なもの。</p>
      <p><b class="tag-grow">GROW</b>　自分を育てるもの（本、講座、学びの道具など）。自己投資です。</p>
      <p><b class="tag-waste">WASTE</b>　あとから見てムダだったもの。正直に付けるほど、次に減らせます。</p>
      <p>カテゴリごとに、最初に選ばれるタグを決めておけます（設定 → カテゴリ → カテゴリ名を押す）。</p>`, `<p><b class="tag-need">NEED</b>　Things you need to live.</p>
      <p><b class="tag-grow">GROW</b>　Things that help you grow (books, courses, tools for learning). An investment in yourself.</p>
      <p><b class="tag-waste">WASTE</b>　Things that, looking back, were a waste. The more honest you are, the easier it is to cut next time.</p>
      <p>Each category can start on a tag of your choice (Settings → Categories → tap the category).</p>`))}
    ${part(L('ホームの数字', 'The numbers on Home'), L(`<p><b>今月の予算</b>　予算のうち「使った」分と「残り」です。下の「1日あたり」は、残りを月末までの日数で割った金額です（その日の朝の残りで計算するので、1日の中では変わりません。予算を超えたら ¥0 です）。記録画面の「記録後、今日の残り」は、1日あたりから今日使った分を引いた残りです。家賃などの固定費と、積み立てをオンにしたカテゴリの出費は入りません。予算は設定の「いつもの予算」で決めます（まとめて1つの金額でも、カテゴリごとでも）。年末や旅行の月は「特定の月だけ変える」で変えられます。押すと今月の記録が開きます。</p>
      <p><b>自己投資</b>　直近1年に自分で選んで使ったお金のうち、GROW の割合です。家賃などの固定費は含めません。大きな買い物1回で揺れないよう、1年で見ます。</p>`, `<p><b>This month’s budget</b>　What you’ve spent of the budget, and what’s left. “Per day” underneath is what’s left divided by the days to go (worked out from the morning’s balance, so it holds steady through the day; ¥0 once you’re over budget). On the record screen, “left for today” is the per-day amount minus what you’ve spent today. Fixed costs like rent and spending in categories you save up in aren’t included. Set the budget in Settings → Monthly budget (as one amount or by category), and use Change one month for a holiday month. Tap it to open this month’s records.</p>
      <p><b>Invested in yourself</b>　Of the money you chose to spend over the past year, the share tagged GROW. Fixed costs like rent are left out. It looks at a whole year so one big purchase doesn’t swing it.</p>`))}
    ${part(L('積み立て', 'Funds'), L(`<p>服や旅行など、大きな買い物のために貯めたいカテゴリは、設定の「カテゴリ」でカテゴリを押して、「余った分を積み立てる」をオンにします。</p>
      <p>毎月の予算のうち使わなかった分が貯まっていきます。目標（例：コート ¥120,000）を決めると、あと何か月で届くかが出ます。</p>
      <p>積み立てたお金は「今日の残り」に入らないので、ふだんの出費で減りません。貯まる前に買ったときはマイナスになり、翌月からの分で埋まります。数え始めは、オンにした月からです。</p>`, `<p>For a category you want to save up in for bigger buys (clothes, travel…), go to Settings → Categories, tap the category and turn on “Save up what’s left”.</p>
      <p>What you don’t spend of its monthly amount builds up. Set a goal (say, a coat for ¥120,000) to see how many months are left.</p>
      <p>Money saved up isn’t part of “Left for today”, so everyday spending won’t eat into it. Buy before it’s full and it goes below zero, then fills up again over the next months. It counts from the month you turn it on.</p>`))}
    ${part(L('目標と「我慢した」', 'Goals and skips'), L(`<p>車や旅行など、欲しいものの金額を目標にできます（設定 →「＋ 目標を追加」）。期限を入れると、1日・1週間・1か月あたりにいくら必要かが出ます。写真も付けられます。</p>
      <p>買うのをやめたときは、記録の画面の上で「我慢した」を選んで金額を入れます。使ったつもりで今月の予算から引かれ、そのぶん目標に貯まります（予算から引かないようにもできます：設定 → 目標）。ムダを1つ減らすたびに、目標が近づきます。</p>
      <p>目標には、積み立ての余りと、「いつもの予算」で行き先を目標にした月の余りも入ります。ホームに出すかどうかと、どの目標を出すかは設定で選べます。</p>`, `<p>Make something you want (a car, a trip) a goal: Settings → “＋ Add a goal”. Give it a date to see how much it needs a day, a week and a month. You can add a photo too.</p>
      <p>When you decide not to buy something, choose “Skipped” at the top of the record screen and enter the amount. It comes off this month’s budget as if you’d spent it, and goes into the goal (you can keep skips off the budget under Settings → Goals). Every bit of waste you cut brings the goal closer.</p>
      <p>A goal also fills with what its fund doesn’t spend, and with the month’s leftovers when Monthly budget sends them there. Settings decides whether Home shows a goal, and which one.</p>`))}
    ${part(L('定期の支払い', 'Recurring payments'), L(`<p>家賃、光熱費、サブスクなどを「予算」タブに登録すると、支払日に自動で記録されます。</p>
      <p>サブスクは更新の数日前にホームでお知らせします。続けるか見直すきっかけにしてください。</p>
      <p>先取り貯蓄は、支出には数えずに、毎月いくら未来に回しているかだけを表示します。</p>`, `<p>Add rent, utilities, subscriptions and so on in the Budget tab, and they’re recorded automatically on the day they’re paid.</p>
      <p>A few days before a subscription renews, Home lets you know — a good moment to ask whether to keep it.</p>
      <p>Savings aren’t counted as spending; they only show how much you put toward the future each month.</p>`))}
    ${part(L('分析', 'Insights'), L('<p>ホームの「今月の予算」をタップしても開きます。月ごとに、ふだんの出費が予算に対してどうだったか、カテゴリごとの予算と実際、月ごとの移り変わり（赤い数字は予算オーバーの月）、GROW と WASTE を見られます。カテゴリをタップすると、その月の記録が出ます。</p>', '<p>Tapping This month’s budget on Home opens it too. For each month it shows everyday spending against the budget, each category against its own budget, how spending changes month by month (red numbers are months over budget), and GROW and WASTE. Tap a category to see its records for the month.</p>'))}
    ${part(L('データ', 'Data'), L(`<p>データはこの端末の中だけにあり、どこにも送りません。そのぶん、端末をなくすと消えてしまいます。</p>
      <p>設定の「バックアップを書き出す」で、ときどき「ファイル」や AirDrop に残してください。30日以上バックアップがないと、設定に点が付きます。</p>
      <p>iPhone では、Safari の共有ボタンから「ホーム画面に追加」して使うと、データが消えにくくなります。</p>`, `<p>Your data stays on this device and is never sent anywhere. That also means it’s gone if you lose the device.</p>
      <p>Now and then, use Settings → Export a backup and keep the file in Files or send it with AirDrop. After 30 days without a backup, a dot appears on Settings.</p>
      <p>On iPhone, add the app to your Home Screen from Safari’s Share button; your data is less likely to be cleared.</p>`))}`;
}

function viewRecurring() {
  if (state.budgetView === 'month') return viewBudgetMonth(state.budgetMonth);
  const t = today();
  const active = state.recurring.filter((r) => r.active);
  const sum = (kind) => active.filter((r) => r.kind === kind).reduce((s, r) => s + monthly(r), 0);
  const fixed = sum('fixed'), subs = sum('subscription'), savings = sum('savings');
  const paused = state.recurring.filter((r) => !r.active && r.kind === 'subscription').reduce((s, r) => s + (r.cycle === 'yearly' ? r.amount : r.amount * 12), 0);
  const subsYear = active.filter((r) => r.kind === 'subscription').reduce((s, r) => s + (r.cycle === 'yearly' ? r.amount : r.amount * 12), 0);

  const dismissed = new Set(state.settings.dismissed ?? []);
  const ideas = suggest(state.entries, state.recurring, t).filter((s) => !dismissed.has(s.name.trim().toLowerCase())).slice(0, 3);
  const ideaRows = ideas.map((s, i) => `
    <div class="row plain">
      <span class="main"><span class="title">${esc(s.name)} ${yen(s.amount)}</span><span class="sub">${L(`${s.months}か月続いています`, `${s.months} months in a row`)}</span></span>
      <button class="btn tinted" style="min-height:30px;padding:0 12px;font-size:13px" data-action="r-suggest" data-i="${i}">${L('登録', 'Add')}</button>
      <button class="link-btn" style="color:var(--ink-soft);min-height:30px" data-action="r-dismiss" data-name="${esc(s.name)}">${L('無視', 'Ignore')}</button>
    </div>`).join('');
  recurringIdeas = ideas;

  const section = (kind) => {
    const items = state.recurring.filter((r) => r.kind === kind).sort((a, b) => (a.active === b.active ? a.nextDate.localeCompare(b.nextDate) : a.active ? -1 : 1));
    // Each kind ends with its own add row, so a new item lands where it will be listed.
    const add = `<button class="row plain add-row" data-action="r-new" data-kind="${kind}"><span class="main"><span class="title">${KIND_ADD[kind]}</span></span></button>`;
    // A bill or subscription filed under an everyday category or a fund is paid from that budget: it is
    // counted there, so it shows in grey and stays out of this total (never counted twice).
    const counted = (r) => r.active && (kind === 'savings' || catById(r.categoryId)?.kind === 'fixed');
    const total = items.filter(counted).reduce((sum, r) => sum + monthly(r), 0);
    const elsewhere = items.some((r) => r.active && !counted(r));
    return `<div class="section-head"><span><i class="plan-dot ${kind === 'savings' ? 'future' : 'out'}" aria-hidden="true"></i>${KIND_LABEL[kind]}</span><span class="plan-sum">${yen(total)}</span></div><section class="group">${items.map((r) => {
      const days = daysUntil(r.nextDate, t);
      const soon = r.active && r.remindDaysBefore != null && days <= r.remindDaysBefore;
      const when = !r.active ? L('休止中', 'Paused') : soon
      ? `<span class="soon">${days === 0 ? L('今日更新', 'Renews today') : L(`あと${days}日で更新`, `Renews in ${days} ${days === 1 ? 'day' : 'days'}`)}</span>`
      : L(`次回 ${dateLabel(r.nextDate)}`, `Next ${dateLabel(r.nextDate)}`);
      // Same icon tile as the records: GROW and WASTE coloured, NEED plain.
      const tag = kind !== 'savings' && (r.tag === 'grow' || r.tag === 'waste') ? r.tag : '';
      const icon = kind === 'savings' ? 'piggy' : catIcon(r.categoryId);
      const cat = kind !== 'savings' && !(kind === 'subscription' && r.categoryId === 'subscriptions') && catById(r.categoryId);
      const open = `<span class="tile-icon${tag ? ' ' + tag : ''}" ${tag ? `role="img" aria-label="${TAG_LABEL[tag]}"` : 'aria-hidden="true"'}>${iconSvg(icon, 18)}</span>
        <span class="main stack"><span class="title">${esc(r.name)}</span><span class="sub">${cat ? `${esc(cname(cat))} · ` : ''}${when} · ${r.cycle === 'yearly' ? L(`毎年（月 ${yen(monthly(r))}）`, `Yearly (${yen(monthly(r))}/mo)`) : L('毎月', 'Monthly')}</span></span>
        <span class="amount${r.active && !counted(r) ? ' faint-amt' : ''}">${yen(r.amount)}</span>`;
      // Subscriptions come and go with use, so they get a switch on the row itself.
      if (kind !== 'subscription') return `<button class="row entry-row" data-action="r-edit" data-id="${esc(r.id)}">${open}</button>`;
      return `<div class="row entry-row sw-row${r.active ? '' : ' paused'}">
        <button class="sw-open" data-action="r-edit" data-id="${esc(r.id)}">${open}</button>
        <button class="sw-btn" role="switch" aria-checked="${r.active}" aria-label="${esc(r.active ? L(`${r.name}を休止する`, `Pause ${r.name}`) : L(`${r.name}を再開する`, `Resume ${r.name}`))}" data-action="r-switch" data-id="${esc(r.id)}"><span class="switch"></span></button>
      </div>`;
    }).join('')}${add}</section>${elsewhere ? `<p class="note">${L('薄い金額は、ふだんの出費や積み立ての予算から払う分です。そちらで数えるので、この合計には入れていません。', 'Amounts in grey are paid from an everyday or fund budget, so they’re counted there, not in this total.')}</p>` : ''}`;
  };

  // Pay and plan first, then bills (the biggest fixed part), then the budgets you set and change most
  // (everyday, funds, one month), then subscriptions and savings; the subscription details come last.
  return `
    <div class="topbar"></div>
    <h1 class="large-title">${L('予算', 'Budget')}</h1>
    ${planCard()}
    ${state.recurring.length ? '' : `<p class="note" style="padding:12px 4px 0">${L('家賃、保険、サブスクなどを登録すると、支払日に自動で記録されます。', 'Add rent, insurance, subscriptions and so on, and they’re recorded automatically on the day they’re paid.')}</p>`}
    ${section('fixed')}
    ${planEveryday()}
    ${planFunds()}
    <section class="group" style="margin-top:20px">
      <button class="row plain" data-action="plan-month"><span class="main"><span class="title">${L('特定の月だけ変える', 'Change one month')}</span></span><span class="chev" aria-hidden="true">${ICON.right}</span></button>
    </section>
    ${section('subscription')}
    ${subsYear ? `<p class="note">${L('サブスク費を一年に換算すると', 'Subscriptions over a year:')} <b style="color:var(--ink)">${yen(subsYear)}</b>${paused ? L(`。休止中のサブスクで <b class="goal-ink">年換算 ${yen(paused)}</b> 浮いています`, `. Paused subscriptions save you <b class="goal-ink">${yen(paused)} a year</b>`) : ''}</p>` : ''}
    ${section('savings')}
    ${ideas.length ? `<div class="section-head"><span>${L('履歴から見つけました', 'Found in your records')}</span></div><section class="group">${ideaRows}</section>` : ''}
    ${(() => {
      const subsList = active.filter((r) => r.kind === 'subscription').map((r) => ({ r, year: monthly(r) * 12 })).sort((a, b) => b.year - a.year);
      if (subsList.length < 2) return '';
      const max = subsList[0].year;
      return `<div class="section-head"><span>${L('サブスクの年額（大きい順）', 'Subscriptions per year, largest first')}</span></div><section class="group">${subsList.map(({ r, year }) => `
        <button class="row plain share-row" data-action="r-edit" data-id="${esc(r.id)}">
          <span class="main"><span class="title">${esc(r.name)}</span><span class="sub">${L(`月 ${yen(monthly(r))}`, `${yen(monthly(r))}/mo`)}</span></span>
          <span class="amount">${yen(year)}</span>
          <span class="share-bar" aria-hidden="true"><span class="${r.tag === 'grow' ? 'grow' : r.tag === 'waste' ? 'over' : ''}" style="width:${((year / max) * 100).toFixed(1)}%"></span></span>
        </button>`).join('')}</section>`;
    })()}
`;
}
let recurringIdeas = [];

/** The tab bar is in index.html; its labels follow the language. */
const TAB_LABEL = {
  get today() { return L('ホーム', 'Home'); }, get report() { return L('分析', 'Insights'); },
  get recurring() { return L('予算', 'Budget'); }, get settings() { return L('設定', 'Settings'); },
};
function applyLang() {
  setLang(resolveLang(state.settings.lang));
  for (const b of document.querySelectorAll('.tabbar [data-tab]')) { const l = b.querySelector('.tab-label'); if (l) l.textContent = TAB_LABEL[b.dataset.tab]; }
  document.querySelector('.tabbar')?.setAttribute('aria-label', L('メイン', 'Main'));
  document.querySelector('.tabbar .add')?.setAttribute('aria-label', L('支出を記録する', 'Record spending'));
}

const viewFor = () => (state.goalView && catById(state.goalView) ? viewGoal() : state.tab === 'report' ? (state.reportList && catById(state.reportList) ? viewReportList() : viewReport()) : state.tab === 'settings' ? viewSettings() : state.tab === 'recurring' ? viewRecurring() : viewToday());
function render() {
  const main = $('#main');
  main.innerHTML = viewFor();
  // The monthly chart scrolls sideways: bring the month shown into the middle (the latest sits at the right end).
  const trend = main.querySelector('.trend2');
  const on = trend?.querySelector('.tcol.on');
  if (on) trend.scrollLeft += on.getBoundingClientRect().left - trend.getBoundingClientRect().left - (trend.clientWidth - on.offsetWidth) / 2;
  // Home's budget slides by month: open on the month in view (this month unless slid), without animation.
  const track = main.querySelector('#month-track');
  if (track) {
    const page = track.querySelector(`[data-month="${state.homeMonth}"]`);
    if (page) track.scrollLeft = page.offsetLeft - track.firstElementChild.offsetLeft;
    track.addEventListener('scroll', onMonthScroll, { passive: true });
  }
  const chips = main.querySelector('.trend-chips');
  const chip = chips?.querySelector('[aria-pressed="true"]');
  if (chip) chips.scrollLeft += chip.getBoundingClientRect().left - chips.getBoundingClientRect().left - (chips.clientWidth - chip.offsetWidth) / 2;
  for (const b of document.querySelectorAll('.tabbar button')) b.setAttribute('aria-current', b.dataset.tab === state.tab ? 'page' : 'false');
  const settingsTab = document.querySelector('.tabbar [data-tab=settings]');
  settingsTab?.classList.toggle('has-dot', needsBackup());
  settingsTab?.setAttribute('aria-label', needsBackup() ? L('設定（バックアップをおすすめします）', 'Settings (a backup is recommended)') : L('設定', 'Settings'));
}

// ---------- saving guard ----------
// A save awaits storage (and sometimes a confirm), so the sheet stays open for a moment.
// Extra taps on 保存 during that time must not save again.
let saving = false;
async function once(fn) {
  if (saving) return;
  saving = true;
  for (const b of document.querySelectorAll('#sheet [data-action=save], #sheet [data-action=r-save], #sheet [data-action=c-save]')) b.disabled = true;
  try { await fn(); } finally {
    saving = false;
    for (const b of document.querySelectorAll('#sheet [data-action=save], #sheet [data-action=r-save], #sheet [data-action=c-save]')) b.disabled = false;
  }
}

// ---------- entry sheet ----------
let sheet = null; // { entry|null, amount, categoryId, tag, tagTouched, memo, date }

/** The goal a new skip goes to: the last one used, else Home's, else the first fund. */
function defaultGoalId() {
  const live = goalCats();
  return live.find((c) => c.id === state.settings.lastGoal)?.id ?? homeGoal()?.id ?? live[0]?.id ?? null;
}

/** Open the record sheet: a new record, a record to edit, or (opts.skip) a skip to edit. */
function openSheet(entry, opts = {}) {
  rsheet = null;
  const skip = opts.skip ?? null;
  const recentCat = state.entries[0]?.categoryId ?? 'food';
  const cat = entry ? entry.categoryId : skip ? skip.categoryId : (catById(recentCat) ? recentCat : state.categories[0]?.id);
  const live = (f) => catById(f.categoryId) && !catById(f.categoryId).archived;
  const fixed = entry || skip;
  sheet = {
    entry,
    skip,
    mode: skip || opts.mode === 'skip' ? 'skip' : 'spent',
    goalId: skip?.goalId ?? defaultGoalId(),
    amount: fixed ? String(fixed.amount) : '0',
    categoryId: cat,
    tag: entry ? entry.tag : (catById(cat)?.defaultTag ?? 'need'),
    tagTouched: !!entry,
    memo: fixed?.memo ?? '',
    date: fixed?.date ?? today(),
    newId: newId(),
    favs: fixed ? [] : favourites(state.entries.filter(notHiddenQuick), today()).filter(live),
    pool: fixed ? [] : combos(state.entries.filter(notHiddenQuick), today()).filter(live),
    editSuggest: false,
    quick: [],
  };
  $('#sheet').innerHTML = sheetMarkup();
  markOpened();
  $('#sheet').hidden = false; $('#backdrop').hidden = false;
  requestAnimationFrame(() => { $('#sheet').classList.add('open'); $('#backdrop').classList.add('open'); });
}

// What a sheet looked like when it opened, so closing it without saving can tell whether
// anything typed would be lost.
const ENTRY_KEYS = ['mode', 'amount', 'categoryId', 'tag', 'goalId', 'memo', 'date'];
const RECURRING_KEYS = ['name', 'amountText', 'cycle', 'nextDate', 'categoryId', 'tag', 'kind', 'remindDaysBefore'];
const fingerprint = (o, keys) => JSON.stringify(keys.map((k) => o[k] ?? null));
let openedAs = null;
const markOpened = () => { openedAs = sheet ? fingerprint(sheet, ENTRY_KEYS) : rsheet ? fingerprint(rsheet, RECURRING_KEYS) : null; };

/**
 * Closing without saving (a swipe down, a tap outside, the × button, Esc). A swipe is easy to do
 * by accident, so when something was typed the sheet goes away but can come back as it was.
 * No question first: closing on purpose stays one gesture.
 */
function dismissSheet() {
  const draft = sheet && fingerprint(sheet, ENTRY_KEYS) !== openedAs ? { entry: sheet }
    : rsheet && fingerprint(rsheet, RECURRING_KEYS) !== openedAs ? { recurring: rsheet } : null;
  const was = openedAs;
  closeSheet();
  if (!draft) return;
  toast(L('入力を閉じました', 'Closed without saving'), { label: L('元に戻す', 'Undo'), run: () => {
    if (sheet || rsheet || csheet || ysheet || psheet) return; // another sheet is open now
    sheet = draft.entry ?? null; rsheet = draft.recurring ?? null;
    $('#sheet').innerHTML = sheet ? sheetMarkup() : recurringMarkup();
    openedAs = was;
    $('#sheet').hidden = false; $('#backdrop').hidden = false;
    requestAnimationFrame(() => { $('#sheet').classList.add('open'); $('#backdrop').classList.add('open'); });
  } });
}

function closeSheet() {
  sheet = null; rsheet = null; csheet = null; ysheet = null; psheet = null; openedAs = null;
  $('#sheet').classList.remove('open'); $('#backdrop').classList.remove('open');
  setTimeout(() => { if (!sheet && !rsheet && !csheet && !ysheet && !psheet) { $('#sheet').hidden = true; $('#backdrop').hidden = true; } }, 280);
}

// Suggestions taken out by the user (the one-tap row and the メモ chips). Records are untouched.
const quickKey = (x) => `${x.categoryId}|${x.amount}|${(x.memo ?? '').trim()}`;
const memoKey = (categoryId, memo) => `${categoryId}|${memo}`;
const notHiddenQuick = (e) => !(state.settings.hiddenQuick ?? []).includes(quickKey(e));

function memoSuggestions() {
  const counts = new Map();
  const hidden = new Set(state.settings.hiddenMemos ?? []);
  for (const e of state.entries.slice(0, 600)) {
    if (e.categoryId !== sheet.categoryId || !e.memo || hidden.has(memoKey(e.categoryId, e.memo))) continue;
    counts.set(e.memo, (counts.get(e.memo) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([m]) => m);
}

/** The amount area: the calculation (if any) above the yen that will be recorded. */
function amountMarkup() {
  const e = sheet.amount;
  const pretty = (x) => x.replace(/\d+(?:\.\d*)?/g, (n) => {
    const [i, d] = n.split('.');
    return Number(i).toLocaleString('ja-JP') + (d !== undefined ? '.' + d : '');
  }).replace(/([+−×÷])/g, ' $1 ');
  if (isCalculation(e)) {
    const v = toYen(e);
    return `<div class="calc-expr">${esc(pretty(e))} =</div><span class="yen">¥</span>${v ? num(v) : '—'}`;
  }
  return `<div class="calc-expr"></div><span class="yen">¥</span>${esc(pretty(e))}`;
}

// Red once the hint goes below zero: past today's share, or a fund spent past what it holds.
let hintOver = false;
function hintMarkup() { const t = sheetHint(); return `<div class="amount-hint${hintOver ? ' over' : ''}">${esc(t)}</div>`; }
function paintHint() { const h = $('#sheet .amount-hint'); if (!h) return; h.textContent = sheetHint(); h.classList.toggle('over', hintOver); }
function sheetHint() {
  hintOver = false;
  const amount = toYen(sheet.amount);
  const cat = catById(sheet.categoryId);
  // A skip: say where the money comes from.
  if (sheet.mode === 'skip') {
    return cat?.kind === 'sinking' ? L(`${cname(cat)}の積み立てから移します`, `Moves it out of your ${cname(cat)} fund`)
      : state.budget.skipsKeepBudget ? L('今月の予算は減りません', 'Leaves this month’s budget as it is')
      : L('今月の予算から、使ったつもりで引きます', 'Comes off this month’s budget, as if you’d spent it');
  }
  const others = sheet.entry ? state.entries.filter((e) => e.id !== sheet.entry.id) : state.entries;
  // A fund: what it will hold after this record (it may go below zero).
  if (cat?.kind === 'sinking') {
    const st = fundOf(cat, [...others, { date: sheet.date, categoryId: cat.id, amount }]);
    hintOver = st.shown && st.balance < 0;
    return st.shown ? L(`記録後、積み立ての残り ${yen(st.balance)}`, `After this, ${yen(st.balance)} saved up`) : L('「今日の残り」には入りません', 'Not part of what’s left for today');
  }
  if (sheet.date !== today() || cat?.kind !== 'variable') return '';
  const s = todaySummary({ budget: state.budget, categories: state.categories, skips: state.skips, entries: [...others, { date: sheet.date, categoryId: cat.id, amount }], today: today() });
  hintOver = s.budget > 0 && s.today < 0;
  return s.budget > 0 ? L(`記録後、今日の残り ${yen(s.today)}`, `After this, ${yen(s.today)} left for today`) : '';
}

function sheetMarkup() {
  // Fixed costs record themselves, so they stay out of the picker (unless this record already uses one).
  const cats = state.categories.filter((c) => !c.archived && (c.kind !== 'fixed' || c.id === sheet.categoryId));
  const keys = ['1', '2', '3', '÷', 'del', '4', '5', '6', '×', 'clear', '7', '8', '9', '−', '=', '00', '0', '.', '+'];
  const keyClass = (k) => (['÷', '×', '−', '+'].includes(k) ? 'op' : k === '=' ? 'eq' : ['del', 'clear', '00', '.'].includes(k) ? 'fn' : '');
  const keyLabel = (k) => (k === 'del' ? ICON.backspace : k === 'clear' ? '<span class="k small">AC</span>' : k === '=' ? eqLabel() : `<span class="k">${k}</span><span class="l">${KEY_LETTERS[k] ?? ''}</span>`);
  const keyAria = { del: L('1文字消す', 'Delete'), clear: L('クリア', 'Clear'), '=': L('計算する', 'Calculate'), '÷': L('割る', 'Divide'), '×': L('かける', 'Multiply'), '−': L('ひく', 'Subtract'), '+': L('たす', 'Add'), '.': L('小数点', 'Decimal point') };
  return `
    <div class="grabber" aria-hidden="true"></div>
    <div class="sheet-bar">
      <button class="close-btn left" data-action="close" aria-label="${L('閉じる', 'Close')}">${ICON.close}</button>
      ${showModeSeg() ? `<span class="sheet-title" id="sheet-title"><span class="sr-only">${sheet.mode === 'skip' ? L('我慢した', 'Skipped it') : L('記録する', 'New record')}</span>
        <span class="seg mode-seg" role="group" aria-label="${L('記録の種類', 'What to record')}"><button data-action="sheet-mode" data-mode="spent" aria-pressed="${sheet.mode === 'spent'}">${L('使った', 'Spent')}</button><button data-action="sheet-mode" data-mode="skip" aria-pressed="${sheet.mode === 'skip'}">${L('我慢した', 'Skipped')}</button></span></span>`
      : `<span class="sheet-title" id="sheet-title">${sheet.entry ? L('記録を編集', 'Edit record') : sheet.skip ? L('我慢したもの', 'Skipped it') : L('記録する', 'New record')}</span>`}
      <span class="right bar-actions">${sheet.entry || sheet.skip ? `<button class="icon-btn danger" data-action="delete" aria-label="${L('この記録を削除', 'Delete this record')}">${ICON.trash}</button>` : ''}<button class="text-btn strong" data-action="save" ${toYen(sheet.amount) > 0 ? '' : 'disabled'}>${L('保存', 'Save')}</button></span>
    </div>
    <div class="sheet-body">
      ${hasQuickRow() && sheet.mode === 'spent' ? `<div class="quick" role="group" aria-label="${L('ワンタップで記録', 'Record with one tap')}">${quickMarkup()}</div>` : ''}
      <div class="amount-display" aria-live="polite">${amountMarkup()}</div>
      ${hintMarkup()}
      <div class="cat-grid" role="group" aria-label="${L('カテゴリ', 'Category')}">${cats.map((c) => `<button class="cat-btn" data-action="cat" data-cat="${esc(c.id)}" aria-pressed="${sheet.categoryId === c.id}">${iconSvg(c.icon, 16)}<span>${esc(cname(c))}</span></button>`).join('')}</div>
      ${sheet.mode === 'skip' ? goalPickMarkup() : `<div class="seg" role="group" aria-label="${L('タグ', 'Tag')}" style="margin-top:10px">${['need', 'grow', 'waste'].map((t) => `<button class="tag-${t}" data-action="tag" data-tag="${t}" aria-pressed="${sheet.tag === t}"><i class="tdot" aria-hidden="true"></i>${TAG_LABEL[t]}</button>`).join('')}</div>
      ${showTagHint() ? `<p class="tag-hint tag-${sheet.tag}">${TAG_HINT[sheet.tag]}</p>` : ''}`}
      <section class="group" style="margin-top:10px">
        <label class="field-row date-row"><span>${L('日付', 'Date')}</span><span class="date-chip">${dateChipLabel(sheet.date)}${ICON.down}<input type="date" data-field="date" value="${esc(sheet.date)}" max="${today()}" aria-label="${L('日付', 'Date')}"></span></label>
        <div class="field-row"><label for="f-memo">${L('メモ', 'Note')}</label><input id="f-memo" data-field="memo" value="${esc(sheet.memo)}" placeholder="${L('例：ランチ', 'e.g. Lunch')}" autocomplete="off" enterkeyhint="done"></div>
      </section>
      <div class="chips memo-chips">${(sheet.mode === 'skip' ? [] : memoSuggestions()).map((m) => `<button class="chip small${sheet.editSuggest ? ' editing' : ''}" data-action="memo" data-memo="${esc(m)}"${sheet.editSuggest ? ` aria-label="${esc(L(`「${m}」を候補から外す`, `Remove “${m}” from suggestions`))}"` : ''}>${esc(m)}${sheet.editSuggest ? `<i class="x" aria-hidden="true">${ICON.close}</i>` : ''}</button>`).join('')}</div>
      ${canMakeRecurring() ? `<button class="btn tinted block with-icon" style="margin-top:12px" data-action="make-recurring">${iconSvg('repeat', 17)}<span>${L('毎月にする', 'Repeat monthly')}</span></button>` : ''}
    </div>
    <div class="keypad calc">${keys.map((k) => `<button class="${keyClass(k)}" data-action="key" data-key="${k}" aria-label="${k === '=' ? eqAria() : keyAria[k] ?? k}"${k === '=' ? eqDisabled() : ''}>${keyLabel(k)}</button>`).join('')}</div>`;
}

/** The Spent | Skipped switch sits in the title, on a new record, once there is a goal to put a skip toward. */
const showModeSeg = () => !sheet.entry && !sheet.skip && goalCats().length > 0;

/** Skips as they would be with the one in the sheet saved, for previews. */
function skipsWithSheet() {
  const amount = toYen(sheet.amount);
  const others = state.skips.filter((x) => x.id !== sheet.skip?.id);
  return amount > 0 ? [...others, { id: '_', date: sheet.date, amount, categoryId: sheet.categoryId, goalId: sheet.goalId }] : others;
}
const pct1 = (p) => (Math.floor(p * 1000) / 10).toFixed(1);
/** Under the goals: what this skip does to the chosen one. */
function goalHint() {
  const c = catById(sheet.goalId);
  if (!c) return '';
  const amount = toYen(sheet.amount);
  const g = goalOf(c, skipsWithSheet());
  const name = goalName(c);
  if (!g.target) return amount > 0 ? L(`${name}に ${yen(amount)}。いま ${yen(g.saved)}`, `${yen(amount)} goes to ${name}: ${yen(g.saved)} saved`) : L(`${name}はいま ${yen(g.saved)}`, `${name}: ${yen(g.saved)} saved`);
  if (g.reached) return L(`${name}に届きます`, `That’s enough for ${name}`);
  return amount > 0 ? L(`${name}に ${yen(amount)}。${pct1(g.progress)}%まで来ます`, `${yen(amount)} goes to ${name}: ${pct1(g.progress)}% of the way`)
    : L(`${name}はいま ${pct1(g.progress)}%`, `${name} is ${pct1(g.progress)}% of the way`);
}
/** In a skip, the goals take the place of NEED / GROW / WASTE. */
function goalPickMarkup() {
  const live = goalCats();
  return `<div class="pick-label">${L('どこに貯める？', 'Put it toward')}</div>
      <div class="goal-pick" role="group" aria-label="${L('貯める先', 'Put it toward')}">${live.map((c) => {
        const g = goalOf(c);
        const sub = g.target ? `${yenShort(g.saved)} / ${yenShort(g.target)}` : L(`いま ${yenShort(g.saved)}`, `${yenShort(g.saved)} saved`);
        return `<button class="goal-btn" data-action="skip-goal" data-goal="${esc(c.id)}" aria-pressed="${sheet.goalId === c.id}">${goalThumb(c)}<span class="gb-text"><b>${esc(goalName(c))}</b><small>${sub}</small></span></button>`;
      }).join('')}</div>
      <p class="tag-hint goal-hint">${esc(goalHint())}</p>`;
}

/** The one-tap row: the usual ones, or, once digits are typed, recent amounts that start with them (7 → ¥750). */
function quickItems() {
  if (!sheet || sheet.entry) return [];
  if (sheet.amount === '0') return sheet.favs;
  return isCalculation(sheet.amount) ? [] : byAmount(sheet.pool, sheet.amount);
}
// The row keeps its place while typing, even when nothing matches, so the amount never jumps.
const hasQuickRow = () => !sheet.entry && (sheet.favs.length > 0 || sheet.pool.some((g) => g.count >= 2));
function quickMarkup() {
  sheet.quick = quickItems();
  const x = sheet.editSuggest ? `<i class="x" aria-hidden="true">${ICON.close}</i>` : '';
  const toggle = `<button class="quick-edit${sheet.editSuggest ? ' on' : ''}" data-action="suggest-edit" aria-label="${sheet.editSuggest ? L('候補の編集を終える', 'Done editing suggestions') : L('候補を編集', 'Edit suggestions')}">${sheet.editSuggest ? L('完了', 'Done') : ICON.pencil}</button>`;
  return toggle + sheet.quick.map((f, i) => `
        <button class="quick-btn${x ? ' editing' : ''}" data-action="quick" data-i="${i}"${x ? ` aria-label="${esc(L(`「${f.memo || catName(f.categoryId)} ${yen(f.amount)}」を候補から外す`, `Remove “${f.memo || catName(f.categoryId)} ${yen(f.amount)}” from suggestions`))}"` : ''}>${iconSvg(catIcon(f.categoryId), 15)}<span>${esc(f.memo || catName(f.categoryId))}</span><b>${yen(f.amount)}</b>${x}</button>`).join('');
}

/** Take a suggestion out of the one-tap row or the メモ chips, with 元に戻す. */
async function hideSuggestion(kind, key, label) {
  const list = kind === 'quick' ? 'hiddenQuick' : 'hiddenMemos';
  state.settings[list] = [...(state.settings[list] ?? []), key];
  await saveSettings();
  if (kind === 'quick') { sheet.favs = sheet.favs.filter((f) => quickKey(f) !== key); sheet.pool = sheet.pool.filter((f) => quickKey(f) !== key); }
  refreshSheet();
  toast(L(`「${label}」を候補から外しました`, `Removed “${label}” from suggestions`), { label: L('元に戻す', 'Undo'), run: async () => {
    state.settings[list] = (state.settings[list] ?? []).filter((k) => k !== key);
    await saveSettings();
    if (sheet && kind === 'quick') {
      const live = (f) => catById(f.categoryId) && !catById(f.categoryId).archived;
      sheet.favs = favourites(state.entries.filter(notHiddenQuick), today()).filter(live);
      sheet.pool = combos(state.entries.filter(notHiddenQuick), today()).filter(live);
    }
    if (sheet) refreshSheet();
  } });
}

/** A record can become a monthly payment, unless it came from one or one by that name exists. */
function canMakeRecurring() {
  const e = sheet.entry;
  if (!e || e.recurringId) return false;
  const name = (sheet.memo.trim() || catName(sheet.categoryId)).toLowerCase();
  return !state.recurring.some((r) => r.name.trim().toLowerCase() === name);
}

// The big key: "=" while there is a calculation to finish, otherwise "保存".
const eqLabel = () => (isCalculation(sheet.amount) ? '<span class="k">=</span>' : `<span class="k save">${L('保存', 'Save')}</span>`);
const eqAria = () => (isCalculation(sheet.amount) ? L('計算する', 'Calculate') : L('保存', 'Save'));
const eqDisabled = () => (!isCalculation(sheet.amount) && !(toYen(sheet.amount) > 0) ? ' disabled' : '');
function refreshEqKey() {
  const b = $('#sheet .keypad [data-key="="]');
  if (!b) return;
  b.innerHTML = eqLabel(); b.setAttribute('aria-label', eqAria()); b.disabled = !!eqDisabled();
}

/** "今日", "昨日", or "12月3日（水）". */
function dateChipLabel(iso) {
  if (iso === today()) return L('今日', 'Today');
  const y = new Date(today() + 'T00:00:00'); y.setDate(y.getDate() - 1);
  if (iso === isoDate(y)) return L('昨日', 'Yesterday');
  return dayWithWeekday(iso);
}

/** What each tag means, said under the tags while someone is new (or has just picked one). */
const TAG_HINT = {
  get need() { return L('暮らしに必要なもの（食費・日用品など）', 'Things you need (food, daily needs…)'); },
  get grow() { return L('自分を育てるもの（本・講座・学びの道具など）', 'Things that help you grow (books, courses…)'); },
  get waste() { return L('あとから見てムダだったもの', 'Looking back, a waste'); },
};
const showTagHint = () => state.entries.length < 30 || !!sheet?.tagTapped;

function refreshSheet() {
  const focused = document.activeElement?.dataset?.field;
  $('#sheet').innerHTML = sheetMarkup();
  if (focused) $(`#sheet [data-field="${focused}"]`)?.focus();
}

function pressKey(k) {
  sheet.amount = press(sheet.amount, k);
  $('#sheet .amount-display').innerHTML = amountMarkup();
  paintHint();
  const gh = $('#sheet .goal-hint');
  if (gh) gh.textContent = goalHint();
  $('#sheet [data-action="save"]').disabled = !(toYen(sheet.amount) > 0);
  refreshEqKey();
  const q = $('#sheet .quick');
  if (q) { q.innerHTML = quickMarkup(); q.scrollLeft = 0; }
}

async function saveSheet() {
  if (!sheet) return; // a late extra tap after the sheet closed
  if (sheet.mode === 'skip') {
    const isNew = !sheet.skip;
    const x = await writeSkip();
    if (!x) return;
    closeSheet(); render();
    const c = catById(x.goalId), g = goalOf(c);
    if (isNew) toast(g.target ? L(`${goalName(c)}に ${yen(x.amount)} · ${pct1(g.progress)}%`, `${yen(x.amount)} to ${goalName(c)} · ${pct1(g.progress)}%`)
      : L(`${goalName(c)}に ${yen(x.amount)}`, `${yen(x.amount)} to ${goalName(c)}`));
    return;
  }
  const before = sheet.entry;
  const e = await writeSheetEntry();
  if (!e) return;
  closeSheet(); render();
  if (before) await followRecurring(before, e);
}

/** Store the skip in the sheet. Returns it, or null when the amount or the goal is missing. */
async function writeSkip() {
  const amount = toYen(sheet.amount);
  if (!(amount > 0) || !catById(sheet.goalId)) return null;
  const now = new Date().toISOString();
  const fields = { date: sheet.date, amount, categoryId: sheet.categoryId, goalId: sheet.goalId, memo: sheet.memo.trim(), updatedAt: now };
  const x = sheet.skip ? { ...sheet.skip, ...fields } : { id: 's-' + sheet.newId.slice(2), ...fields, createdAt: now };
  state.skips = [...state.skips.filter((y) => y.id !== x.id), x];
  await saveSkips();
  if (state.settings.lastGoal !== x.goalId) { state.settings.lastGoal = x.goalId; await saveSettings(); }
  return x;
}

/** Store the record in the sheet without closing it. Returns the record, or null when the amount is not valid. */
async function writeSheetEntry() {
  const amount = toYen(sheet.amount);
  if (!(amount > 0)) return null;
  const now = new Date().toISOString();
  let e;
  if (sheet.entry) {
    e = { ...sheet.entry, amount, categoryId: sheet.categoryId, memo: sheet.memo.trim(), date: sheet.date, updatedAt: now };
    if (e.tag !== sheet.tag) { e.tag = sheet.tag; e.tagHistory = [...(e.tagHistory ?? []), { tag: sheet.tag, at: now, by: 'user' }]; }
    state.entries = state.entries.map((x) => (x.id === e.id ? e : x));
  } else {
    e = {
      id: sheet.newId, date: sheet.date, amount, categoryId: sheet.categoryId, memo: sheet.memo.trim(),
      tag: sheet.tag, tagHistory: sheet.tag ? [{ tag: sheet.tag, at: now, by: 'user' }] : [],
      payment: null, recurringId: null, flags: [], source: null, createdAt: now, updatedAt: now,
    };
    state.entries = [...state.entries.filter((x) => x.id !== e.id), e];
  }
  sortEntries();
  await db.put('entries', e);
  // Home shows the month the record went into, so it is seen there.
  state.homeMonth = e.date.slice(0, 7);
  return e;
}

/**
 * A payment the app recorded by itself was corrected: from now on, record the new amount
 * (rent going up, a phone bill that changes). Only the latest payment speaks for the next one,
 * and the toast offers to keep the change to this payment alone.
 */
async function followRecurring(before, after) {
  if (!before.recurringId || before.amount === after.amount) return;
  const item = state.recurring.find((r) => r.id === before.recurringId);
  if (!item || item.amount === after.amount) return;
  const latest = state.entries.filter((x) => x.recurringId === item.id).reduce((m, x) => (x.date > m ? x.date : m), '');
  if (after.date < latest) return;
  const old = item.amount;
  const put = async (amount) => {
    const next = { ...state.recurring.find((r) => r.id === item.id), amount, updatedAt: new Date().toISOString() };
    state.recurring = state.recurring.map((r) => (r.id === item.id ? next : r));
    await db.put('recurring', next);
    render();
  };
  await put(after.amount);
  toast(L(`${item.name}は次回から ${yen(after.amount)}`, `${item.name} is ${yen(after.amount)} from now on`), { label: L('今回だけ', 'Just this time'), run: () => put(old) });
}

/** Turn a record into a monthly payment: the recurring sheet opens, filled in from the record. */
let converting = false;
async function makeRecurring() {
  if (!sheet?.entry || converting) return;
  converting = true;
  try {
    const e = await writeSheetEntry(); // keep any change made in the sheet first
    if (!e) return;
    const cat = catById(e.categoryId);
    const fixed = cat?.kind === 'fixed';
    const kind = fixed && cat.id !== 'subscriptions' ? 'fixed' : 'subscription';
    const day = Number(e.date.slice(8, 10));
    // The next payment still to come: never post past months on its own.
    let next = advance(e.date, 'monthly', day);
    while (next <= today()) next = advance(next, 'monthly', day);
    render();
    openRecurringSheet(null, {
      name: e.memo || catName(e.categoryId), amount: e.amount, cycle: 'monthly', anchorDay: day, nextDate: next,
      categoryId: fixed ? e.categoryId : 'subscriptions', tag: e.tag ?? 'need', kind,
      remindDaysBefore: null,
    });
  } finally { converting = false; }
}

async function deleteEntry() {
  if (sheet.skip) { const gone = sheet.skip; closeSheet(); await removeSkip(gone); return; }
  const removed = sheet.entry;
  closeSheet();
  await removeEntry(removed);
}
/** Delete one skip, with 元に戻す. */
async function removeSkip(gone) {
  state.skips = state.skips.filter((x) => x.id !== gone.id);
  await saveSkips(); render();
  toast(L('削除しました', 'Deleted'), { label: L('元に戻す', 'Undo'), run: async () => {
    state.skips = [...state.skips.filter((x) => x.id !== gone.id), gone];
    await saveSkips(); render();
  } });
}
/** Delete one record, with 元に戻す for a few seconds (from the record sheet, or a swipe on the list). */
async function removeEntry(removed) {
  state.entries = state.entries.filter((e) => e.id !== removed.id);
  await db.remove('entries', removed.id);
  render();
  toast(L('削除しました', 'Deleted'), { label: L('元に戻す', 'Undo'), run: async () => {
    state.entries.push(removed); sortEntries(); await db.put('entries', removed); render();
  } });
}

async function quickAdd(i) {
  const f = sheet?.quick?.[i];
  if (!f) return;
  const now = new Date().toISOString();
  const e = {
    id: sheet.newId, date: sheet.date, amount: f.amount, categoryId: f.categoryId, memo: f.memo,
    tag: f.tag ?? catById(f.categoryId)?.defaultTag ?? 'need', tagHistory: [], payment: null, recurringId: null,
    flags: [], source: null, createdAt: now, updatedAt: now,
  };
  if (e.tag) e.tagHistory.push({ tag: e.tag, at: now, by: 'user' });
  state.entries = [...state.entries.filter((x) => x.id !== e.id), e];
  sortEntries();
  await db.put('entries', e);
  closeSheet(); render();
  toast(L(`記録しました：${f.memo || catName(f.categoryId)} ${yen(f.amount)}`, `Recorded: ${f.memo || catName(f.categoryId)} ${yen(f.amount)}`), { label: L('元に戻す', 'Undo'), run: async () => {
    state.entries = state.entries.filter((x) => x.id !== e.id); await db.remove('entries', e.id); render();
  } });
}

// ---------- year review sheet ----------
let ysheet = null;
function openYearReview(year) {
  sheet = null; rsheet = null; csheet = null; psheet = null; ysheet = { year };
  $('#sheet').innerHTML = yearMarkup();
  $('#sheet').hidden = false; $('#backdrop').hidden = false;
  requestAnimationFrame(() => { $('#sheet').classList.add('open'); $('#backdrop').classList.add('open'); });
}
function yearMarkup() {
  const y = yearReview(state.entries, state.recurring, ysheet.year);
  const diff = (a, b) => (b ? `${a >= b ? '+' : '−'}${yen(Math.abs(a - b)).slice(1)}` : '');
  const line = y.grow >= y.waste
    ? L(`GROW が WASTE を ${yen(y.grow - y.waste)} 上回りました。`, `GROW beat WASTE by ${yen(y.grow - y.waste)}.`)
    : L(`WASTE が GROW を ${yen(y.waste - y.grow)} 上回りました。`, `WASTE beat GROW by ${yen(y.waste - y.grow)}.`);
  const max = Math.max(1, ...y.topCategories.map((c) => c.amount));
  return `
    <div class="grabber" aria-hidden="true"></div>
    <div class="sheet-bar">
      <span class="left"></span>
      <span class="sheet-title" id="sheet-title">${L(`${y.year}年の足あと`, `Your ${y.year}`)}</span>
      <button class="text-btn strong right" data-action="close">${L('閉じる', 'Close')}</button>
    </div>
    <div class="sheet-body" style="padding-bottom:calc(var(--safe-b) + 20px)">
      <div class="month-nav" style="margin-bottom:8px">
        <button class="icon-btn" data-action="year-step" data-step="-1" aria-label="${L('前の年', 'Previous year')}">${ICON.left}</button>
        <span class="label">${L(`${y.year}年`, `${y.year}`)}</span>
        <button class="icon-btn" data-action="year-step" data-step="1" aria-label="${L('次の年', 'Next year')}" ${y.year >= new Date().getFullYear() ? 'disabled' : ''}>${ICON.right}</button>
      </div>
      <section class="group pad">
        <div class="hero-label">${L('1年の出費', 'Spent this year')}</div>
        <div class="hero-amount" style="font-size:36px"><span class="yen">¥</span>${num(y.total)}</div>
        <div class="hero-foot"><span>${y.last.total ? L(`${y.year - 1}年より ${diff(y.total, y.last.total)}`, `${diff(y.total, y.last.total)} vs. ${y.year - 1}`) : ''}</span></div>
      </section>
      <div class="section-head"><span>${L('GROW と WASTE', 'GROW and WASTE')}</span></div>
      <section class="group pad">
        <div class="legend">
          <span><i class="dot seg-grow"></i>GROW<b>${yen(y.grow)}</b><small>${y.last.grow ? L(`前年 ${yen(y.last.grow)}`, `Last year ${yen(y.last.grow)}`) : ''}</small></span>
          <span><i class="dot seg-waste"></i>WASTE<b>${yen(y.waste)}</b><small>${y.last.waste ? L(`前年 ${yen(y.last.waste)}`, `Last year ${yen(y.last.waste)}`) : ''}</small></span>
          <span><i class="dot seg-need"></i>NEED<b>${yen(y.need)}</b></span>
        </div>
        <p class="note" style="padding:12px 0 0;font-size:14px;color:var(--ink)">${y.total ? line : L('この年の記録はありません。', 'No records this year.')}</p>
      </section>
      <div class="section-head"><span>${L('多く使ったカテゴリ', 'Top categories')}</span></div>
      <section class="group">${y.topCategories.map((c) => `
        <div class="row plain share-row"><span class="main"><span class="title">${ico(c.categoryId)}${esc(catName(c.categoryId))}</span></span>
          <span class="amount">${yen(c.amount)}</span>
          <span class="share-bar" aria-hidden="true"><span style="width:${((c.amount / max) * 100).toFixed(1)}%"></span></span></div>`).join('') || `<div class="empty">${L('記録がありません。', 'No records.')}</div>`}</section>
      ${y.subscriptionsPerYear ? `<div class="section-head"><span>${L('今のサブスクを1年続けると', 'Your subscriptions over a year')}</span></div>
      <section class="group pad"><div class="hero-amount" style="font-size:28px;margin:0"><span class="yen">¥</span>${num(y.subscriptionsPerYear)}</div></section>` : ''}
    </div>`;
}

// ---------- plan the rest: put what's left of the pay toward savings, a fund or everyday ----------
let psheet = null; // { mode: 'rest' | 'over', amountText }

/** Where the rest of the pay can go: monthly savings transfers, funds (goals included), and everyday spending. */
function planTargets() {
  const live = state.categories.filter((c) => !c.archived);
  const savings = state.recurring.filter((r) => r.active && r.kind === 'savings' && r.cycle !== 'yearly')
    .map((r) => ({ key: `r:${r.id}`, icon: 'piggy', name: r.name, sub: L('毎月の先取り貯蓄', 'Monthly savings'), now: r.amount }));
  const funds = live.filter((c) => c.kind === 'sinking')
    .map((c) => ({ key: `c:${c.id}`, cat: c.id, name: goalName(c), sub: c.goal ? L('目標', 'Goal') : L('積み立て', 'Fund'), now: state.budget.standard[c.id] ?? 0 }));
  const spend = budgetBy() === 'total'
    ? [{ key: 'simple', name: L('ふだんの出費', 'Everyday spending'), sub: L('まとめた金額', 'One amount'), now: state.budget.simple ?? 0 }]
    : live.filter((c) => c.kind === 'variable').map((c) => ({ key: `c:${c.id}`, cat: c.id, name: cname(c), now: state.budget.standard[c.id] ?? 0 }));
  return { future: [...savings, ...funds], spend };
}

const planAmount = () => Number((psheet?.amountText ?? '').replace(/[^0-9]/g, ''));

function openPlanSheet(mode = 'rest') {
  const left = planTotals().left;
  if (mode === 'rest' ? left <= 0 : left >= 0) return;
  sheet = null; rsheet = null; csheet = null; ysheet = null; psheet = { mode, amountText: num(Math.abs(left)) };
  $('#sheet').innerHTML = planMarkup();
  $('#sheet').hidden = false; $('#backdrop').hidden = false;
  requestAnimationFrame(() => { $('#sheet').classList.add('open'); $('#backdrop').classList.add('open'); });
}

/** The rows: each shows what it is now and what it becomes, so one tap is a known change. */
function planTargetRows() {
  const amt = planAmount(), t = planTargets();
  const row = (x) => `<button class="row plain plan-target" data-action="plan-put" data-key="${esc(x.key)}"${amt > 0 ? '' : ' disabled'}>
      ${x.cat ? ico(x.cat) : `<span class="cat-icon" aria-hidden="true">${iconSvg(x.icon, 17)}</span>`}
      <span class="main stack"><span class="title">${esc(x.name)}</span>${x.sub ? `<span class="sub">${x.sub}</span>` : ''}</span>
      <span class="plan-change">${yen(x.now)} → <b>${yen(x.now + amt)}</b></span>
    </button>`;
  return `<div class="section-head"><span><i class="plan-dot future" aria-hidden="true"></i>${L('未来へ', 'For the future')}</span></div>
    <section class="group">${t.future.map(row).join('')}
      <button class="row plain add-row" data-action="plan-new-savings"${amt > 0 ? '' : ' disabled'}><span class="main"><span class="title">${L('＋ 新しい先取り貯蓄にする', '＋ Start a new monthly saving')}</span></span></button>
    </section>
    <div class="section-head"><span><i class="plan-dot spend" aria-hidden="true"></i>${L('使う', 'To spend')}</span></div>
    <section class="group">${t.spend.map(row).join('')}</section>`;
}

/** What the amount typed leaves unplanned, or how far it would take the plan over the pay. */
function planLeftNote() {
  const rest = planTotals().left - planAmount();
  return rest > 0 ? L(`あと ${yen(rest)} が未割り当てで残ります。`, `${yen(rest)} will still be unplanned.`)
    : rest === 0 ? L('これで手取りをぜんぶ割り当てます。', 'This plans all of your pay.')
      : `<span class="over-ink">${L(`手取りを ${yen(-rest)} オーバーします。`, `This goes ${yen(-rest)} over your pay.`)}</span>`;
}

function planMarkup() {
  if (psheet.mode === 'over') return trimMarkup();
  return `
    <div class="grabber" aria-hidden="true"></div>
    <div class="sheet-bar">
      <button class="close-btn left" data-action="close" aria-label="${L('閉じる', 'Close')}">${ICON.close}</button>
      <span class="sheet-title" id="sheet-title">${L('残りを割り当てる', 'Plan the rest')}</span>
      <span class="right"></span>
    </div>
    <div class="sheet-body" style="padding-bottom:calc(var(--safe-b) + 20px)">
      <section class="group pad">
        <label class="hero-label" for="p-amount">${L('割り当てる金額', 'Amount to plan')}</label>
        <div class="plan-pay"><span class="yen">¥</span><input id="p-amount" class="plan-input" inputmode="numeric" data-pfield="amount" value="${esc(psheet.amountText)}" autocomplete="off" aria-describedby="p-left">${ICON.pencil}</div>
        <p class="plan-hint" id="p-left">${planLeftNote()}</p>
      </section>
      <div id="p-rows">${planTargetRows()}</div>
      <p class="note">${L('押したところに、毎月の金額として足します。先取り貯蓄は毎月記録される金額が、予算はいつもの金額が変わります。', 'Tap where it should go. It’s added every month: to a saving’s monthly transfer, or to a usual budget.')}</p>
    </div>`;
}

/** What can be trimmed when the plan is over the pay: everyday budgets, subscriptions counted in Goes out, then funds and savings.
 *  Bills are left out: rent is not trimmed with a tap. */
function trimTargets() {
  const live = state.categories.filter((c) => !c.archived);
  const byAmount = (a, b) => b.now - a.now;
  const spend = budgetBy() === 'total'
    ? (state.budget.simple > 0 ? [{ key: 'simple', name: L('ふだんの出費', 'Everyday spending'), sub: L('まとめた金額', 'One amount'), now: state.budget.simple }] : [])
    : live.filter((c) => c.kind === 'variable' && state.budget.standard[c.id] > 0).map((c) => ({ key: `c:${c.id}`, cat: c.id, name: cname(c), now: state.budget.standard[c.id] })).sort(byAmount);
  // Only subscriptions counted in Goes out: pausing one paid from an everyday budget would not change the plan.
  const subs = state.recurring.filter((r) => r.active && r.kind === 'subscription' && catById(r.categoryId)?.kind === 'fixed')
    .map((r) => ({ key: `p:${r.id}`, icon: 'repeat', name: r.name, waste: r.tag === 'waste', now: monthly(r), pause: true }))
    .sort((a, b) => (a.waste === b.waste ? b.now - a.now : a.waste ? -1 : 1));
  const future = [
    ...live.filter((c) => c.kind === 'sinking' && state.budget.standard[c.id] > 0).map((c) => ({ key: `c:${c.id}`, cat: c.id, name: goalName(c), sub: c.goal ? L('目標', 'Goal') : L('積み立て', 'Fund'), now: state.budget.standard[c.id] })),
    ...state.recurring.filter((r) => r.active && r.kind === 'savings' && r.cycle !== 'yearly' && r.amount > 0).map((r) => ({ key: `r:${r.id}`, icon: 'piggy', name: r.name, sub: L('毎月の先取り貯蓄', 'Monthly savings'), now: r.amount })),
  ].sort(byAmount);
  return { spend, subs, future };
}

function trimRows() {
  const amt = planAmount(), t = trimTargets();
  const paused = L('休止', 'Paused');
  const row = (x) => {
    // A saving trimmed to nothing is paused, not kept at ¥0; a subscription is paused whole.
    const whole = x.pause || (x.key.startsWith('r:') && amt >= x.now);
    const after = `<b>${whole ? paused : yen(Math.max(0, x.now - amt))}</b>`;
    const sub = x.pause ? `${x.waste ? '<span class="tag-waste">WASTE</span> · ' : ''}${L('解約するなら', 'Only if you cancel it')}` : x.sub;
    return `<button class="row plain plan-target" data-action="plan-trim" data-key="${esc(x.key)}"${amt > 0 || x.pause ? '' : ' disabled'}>
      ${x.cat ? ico(x.cat) : `<span class="cat-icon" aria-hidden="true">${iconSvg(x.icon, 17)}</span>`}
      <span class="main stack"><span class="title">${esc(x.name)}</span>${sub ? `<span class="sub">${sub}</span>` : ''}</span>
      <span class="plan-change">${yen(x.now)} → ${after}</span>
    </button>`;
  };
  const group = (dot, head, list) => (list.length ? `<div class="section-head"><span><i class="plan-dot ${dot}" aria-hidden="true"></i>${head}</span></div><section class="group">${list.map(row).join('')}</section>` : '');
  const all = group('spend', L('ふだんの予算を下げる', 'Lower an everyday budget'), t.spend)
    + group('out', L('サブスクを休止する', 'Pause a subscription'), t.subs)
    + group('future', L('未来へ回す分を減らす', 'Put less toward the future'), t.future);
  return all || `<p class="note">${L('ここで減らせるものがありません。固定費は、その支払いを開いて変えてください。', 'Nothing here can be trimmed. To change a bill, open the payment itself.')}</p>`;
}

/** After trimming the typed amount: still over, a fit, or room left. */
function trimLeftNote() {
  const rest = -planTotals().left - planAmount();
  return rest > 0 ? `<span class="over-ink">${L(`まだ ${yen(rest)} オーバーします。`, `Still ${yen(rest)} over.`)}</span>`
    : rest === 0 ? L('これで手取りに収まります。', 'This makes it fit.')
      : L(`収まって、${yen(-rest)} が未割り当てで残ります。`, `It fits, with ${yen(-rest)} left to plan.`);
}

function trimMarkup() {
  return `
    <div class="grabber" aria-hidden="true"></div>
    <div class="sheet-bar">
      <button class="close-btn left" data-action="close" aria-label="${L('閉じる', 'Close')}">${ICON.close}</button>
      <span class="sheet-title" id="sheet-title">${L('手取りに収める', 'Make it fit')}</span>
      <span class="right"></span>
    </div>
    <div class="sheet-body" style="padding-bottom:calc(var(--safe-b) + 20px)">
      <section class="group pad">
        <label class="hero-label" for="p-amount">${L('減らす金額', 'Amount to trim')}</label>
        <div class="plan-pay"><span class="yen">¥</span><input id="p-amount" class="plan-input" inputmode="numeric" data-pfield="amount" value="${esc(psheet.amountText)}" autocomplete="off" aria-describedby="p-left">${ICON.pencil}</div>
        <p class="plan-hint" id="p-left">${trimLeftNote()}</p>
      </section>
      <div id="p-rows">${trimRows()}</div>
      <p class="note">${L('押したところから、毎月の金額を減らします。サブスクは休止になります（サービス側の解約もお忘れなく）。固定費は、その支払いを開いて変えてください。', 'Tap what to trim; it comes off every month. A subscription is paused (cancel it with the service too). To change a bill, open the payment itself.')}</p>
    </div>`;
}

/** Trim where it was tapped. The sheet stays open while the plan is still over, so more can come off; Undo takes each one back. */
async function planTrim(key) {
  const amt = planAmount();
  let undo, msg;
  if (key.startsWith('p:') || key.startsWith('r:')) {
    const r = state.recurring.find((x) => x.id === key.slice(2));
    if (!r) return;
    const pause = key.startsWith('p:') || amt >= r.amount;
    if (!pause && !(amt > 0)) return;
    const next = pause ? { ...r, active: false, updatedAt: new Date().toISOString() } : { ...r, amount: r.amount - amt, updatedAt: new Date().toISOString() };
    state.recurring = state.recurring.map((x) => (x.id === r.id ? next : x));
    await db.put('recurring', next);
    msg = pause ? (r.kind === 'subscription' ? L(`${r.name}を休止しました。解約もお忘れなく`, `Paused ${r.name}. Cancel it with the service too`) : L(`${r.name}を休止しました`, `Paused ${r.name}`))
      : L(`${r.name}を ${yen(amt)} 減らしました`, `Lowered ${r.name} by ${yen(amt)}`);
    undo = async () => { state.recurring = state.recurring.map((x) => (x.id === r.id ? r : x)); await db.put('recurring', r); };
  } else {
    if (!(amt > 0)) return;
    const id = key === 'simple' ? null : key.slice(2);
    const cat = id && catById(id);
    const had = (id ? state.budget.standard[id] : state.budget.simple) ?? 0;
    const v = Math.max(0, had - amt);
    const put = (x) => { if (id) { if (x > 0) state.budget.standard[id] = x; else delete state.budget.standard[id]; } else if (x > 0) state.budget.simple = x; else delete state.budget.simple; };
    put(v);
    await saveBudget();
    const name = id ? (cat?.kind === 'sinking' ? goalName(cat) : cname(cat)) : L('ふだんの出費', 'Everyday spending');
    msg = L(`${name}を ${yen(had - v)} 下げました`, `Lowered ${name} by ${yen(had - v)}`);
    undo = async () => { put(had); await saveBudget(); };
  }
  const over = -planTotals().left;
  const refresh = () => { render(); if (psheet?.mode === 'over') { const o = -planTotals().left; if (o > 0) { psheet.amountText = num(o); $('#sheet').innerHTML = trimMarkup(); } } };
  if (over > 0) { psheet.amountText = num(over); $('#sheet').innerHTML = trimMarkup(); render(); }
  else { closeSheet(); render(); msg += L('。手取りに収まりました', '. It fits your pay now'); }
  toast(msg, { label: L('元に戻す', 'Undo'), run: async () => { await undo(); refresh(); } });
}

/** Put the amount where it was tapped, then offer to take it back. */
async function planPut(key) {
  const amt = planAmount();
  if (!(amt > 0)) return;
  const month = monthOf(new Date());
  let undo, name;
  if (key.startsWith('r:')) {
    const r = state.recurring.find((x) => x.id === key.slice(2));
    if (!r) return;
    const before = r.amount;
    r.amount = before + amt; name = r.name;
    await db.put('recurring', r);
    undo = async () => { r.amount = before; await db.put('recurring', r); };
  } else {
    const id = key === 'simple' ? null : key.slice(2);
    const cat = id && catById(id);
    const had = id ? state.budget.standard[id] : state.budget.simple;
    const hadStart = state.budget.startMonth, hadFrom = cat?.fundFrom;
    if (id) state.budget.standard[id] = (had ?? 0) + amt; else state.budget.simple = (had ?? 0) + amt;
    state.budget.startMonth ??= month;
    // A fund that had no amount starts counting now, as when an amount is typed on the budget page.
    if (cat?.kind === 'sinking' && !cat.fundFrom && !(had > 0)) { cat.fundFrom = month; await db.put('categories', cat); }
    name = id ? (cat?.kind === 'sinking' ? goalName(cat) : cname(cat)) : L('ふだんの出費', 'Everyday spending');
    await saveBudget();
    undo = async () => {
      const put = (v) => { if (id) { if (v === undefined) delete state.budget.standard[id]; else state.budget.standard[id] = v; } else if (v === undefined) delete state.budget.simple; else state.budget.simple = v; };
      put(had);
      if (hadStart === undefined) delete state.budget.startMonth;
      if (cat && cat.fundFrom !== hadFrom) { if (hadFrom === undefined) delete cat.fundFrom; else cat.fundFrom = hadFrom; await db.put('categories', cat); }
      await saveBudget();
    };
  }
  closeSheet(); render();
  toast(L(`${name}に ${yen(amt)} 足しました`, `Added ${yen(amt)} to ${name}`), { label: L('元に戻す', 'Undo'), run: async () => { await undo(); render(); } });
}

// ---------- recurring sheet ----------
let rsheet = null; // a draft recurring item being edited, plus { isNew, originalCategory }

function openRecurringSheet(item, draft = null) {
  const base = item ?? {
    name: '', amount: 0, cycle: 'monthly', nextDate: today(), categoryId: 'subscriptions',
    tag: 'need', kind: 'subscription', remindDaysBefore: null, active: true, ...draft,
  };
  psheet = null; ysheet = null;
  rsheet = { ...base, amountText: base.amount ? String(base.amount) : '', isNew: !item };
  rsheet.id ??= 'rc-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  if (draft && !draft.keepCategory && catById(draft.categoryId)?.kind !== 'fixed' && draft.months) rsheet.categoryId = 'subscriptions';
  sheet = null;
  $('#sheet').innerHTML = recurringMarkup();
  markOpened();
  $('#sheet').hidden = false; $('#backdrop').hidden = false;
  requestAnimationFrame(() => { $('#sheet').classList.add('open'); $('#backdrop').classList.add('open'); });
}

/** What the payment date means once saved, so a date left at today is a choice, not a surprise. */
function recurringDateNote(r) {
  if (!r.nextDate || r.kind === 'savings' || !r.active) return '';
  const t = today(), day = dayLabel(r.nextDate, t.slice(0, 4));
  if (r.nextDate > t) return L(`${day}に自動で記録されます。`, `It’s recorded automatically on ${day}.`);
  const n = postDue([{ ...r, active: true, anchorDay: Number(r.nextDate.slice(8, 10)) }], new Set(state.entries.map((e) => e.id)), t).entries.length;
  if (n > 1) return L(`保存すると、${day}から${n}回分の支払いが記録されます。`, `Saving records ${n} payments, from ${day} on.`);
  return r.nextDate === t ? L('保存すると、今日の支払いとして記録されます。', 'Saving records it as paid today.')
    : L(`保存すると、${day}の支払いとして記録されます。`, `Saving records it as paid on ${day}.`);
}

/** Where a recurring payment is counted, so a bill filed under the wrong category shows before it is saved. */
function recurringCatNote(r) {
  const c = catById(r.categoryId);
  if (!c) return '';
  if (c.kind === 'fixed') return L('固定費として数えます。ふだんの予算には入りません。', 'Counted as a fixed cost, outside your everyday budget.');
  if (c.kind === 'sinking') return L(`「${cname(c)}」の積み立てから払います。`, `Paid from your ${cname(c)} fund.`);
  return budgetBy() === 'category'
    ? L(`「${cname(c)}」の予算に入ります。`, `Counts toward your ${cname(c)} budget.`)
    : L('ふだんの出費の予算に入ります。', 'Counts toward your everyday budget.');
}

function recurringMarkup() {
  const r = rsheet;
  const seg = (action, current, options) => `<div class="seg" role="group" style="grid-template-columns:repeat(${options.length},minmax(0,1fr))">${options.map(([v, l]) =>
    `<button data-action="${action}" data-v="${v}" aria-pressed="${String(current) === String(v)}">${l}</button>`).join('')}</div>`;
  const cats = [...state.categories.filter((c) => !c.archived && c.kind === 'fixed'), ...state.categories.filter((c) => !c.archived && c.kind !== 'fixed')];
  const valid = r.name.trim() && Number(r.amountText) > 0 && r.nextDate;
  return `
    <div class="grabber" aria-hidden="true"></div>
    <div class="sheet-bar">
      <button class="close-btn left" data-action="close" aria-label="${L('閉じる', 'Close')}">${ICON.close}</button>
      <span class="sheet-title" id="sheet-title">${r.isNew ? L('定期支出を追加', 'New payment') : L('定期支出を編集', 'Edit payment')}</span>
      <span class="right bar-actions">${r.isNew ? '' : `<button class="icon-btn danger" data-action="r-delete" aria-label="${esc(L(`「${r.name}」を削除`, `Delete “${r.name}”`))}">${ICON.trash}</button>`}<button class="text-btn strong" data-action="r-save" ${valid ? '' : 'disabled'}>${L('保存', 'Save')}</button></span>
    </div>
    <div class="sheet-body" style="padding-bottom:calc(var(--safe-b) + 16px)">
      <section class="group" style="margin-top:8px">
        <div class="field-row"><label for="r-name">${L('名前', 'Name')}</label><input id="r-name" data-rfield="name" value="${esc(r.name)}" placeholder="${L('例：YouTube', 'e.g. YouTube')}" autocomplete="off"></div>
        <div class="field-row"><label for="r-amount">${L('金額', 'Amount')}</label><input id="r-amount" data-rfield="amountText" inputmode="numeric" pattern="[0-9]*" value="${esc(r.amountText)}" placeholder="¥0"></div>
        <div class="field-row"><label for="r-date">${r.isNew ? L('初回の支払日', 'First payment') : L('次の支払日', 'Next payment')}</label><input id="r-date" type="date" data-rfield="nextDate" value="${esc(r.nextDate)}" min="${r.isNew ? monthOf(today()) + '-01' : ''}"></div>
      </section>
      <p class="note" id="r-date-note" style="padding-left:4px">${recurringDateNote(r)}</p>
      <div class="section-head" style="padding-left:4px"><span>${L('くり返し', 'Repeats')}</span></div>
      ${seg('r-cycle', r.cycle, [['monthly', L('毎月', 'Monthly')], ['yearly', L('毎年', 'Yearly')]])}
      <div class="section-head" style="padding-left:4px"><span>${L('種類', 'Type')}</span></div>
      ${seg('r-kind', r.kind, [['fixed', KIND_LABEL.fixed], ['subscription', KIND_LABEL.subscription], ['savings', KIND_LABEL.savings]])}
      ${r.kind === 'savings' ? `<p class="note" style="padding-left:4px">${L('先取り貯蓄は支出として記録しません。毎月いくら未来に回しているかを見えるようにするためのものです。', 'Savings aren’t recorded as spending. They show how much you put toward the future each month.')}</p>` : `
      <div class="section-head" style="padding-left:4px"><span>${L('カテゴリ', 'Category')}</span></div>
      <div class="chips r-cats" style="padding-top:0">${cats.map((c) => `<button class="chip" data-action="r-cat" data-cat="${esc(c.id)}" aria-pressed="${r.categoryId === c.id}">${iconSvg(c.icon, 16)}${esc(cname(c))}</button>`).join('')}</div>
      <p class="note" style="padding:2px 4px 0">${esc(recurringCatNote(r))}</p>
      <div class="section-head" style="padding-left:4px"><span>${L('タグ', 'Tag')}</span></div>
      <div class="seg" role="group">${['need', 'grow', 'waste'].map((t) => `<button class="tag-${t}" data-action="r-tag" data-v="${t}" aria-pressed="${r.tag === t}"><i class="tdot" aria-hidden="true"></i>${TAG_LABEL[t]}</button>`).join('')}</div>
      <div class="section-head" style="padding-left:4px"><span>${L('更新前のお知らせ（アプリ内）', 'Reminder before renewal (in the app)')}</span></div>
      ${seg('r-remind', r.remindDaysBefore ?? 'none', [['none', L('なし', 'None')], ['1', L('前日', '1 day')], ['3', L('3日前', '3 days')], ['7', L('7日前', '7 days')]])}`}
      ${r.isNew ? '' : `
      <section class="group" style="margin-top:12px">
        <button class="row plain" data-action="r-toggle"><span class="main stack"><span class="title">${r.active ? L('休止する', 'Pause') : L('再開する', 'Resume')}</span><span class="sub">${r.active ? L('使わない月や解約したとき。過去の記録は残ります', 'For months you don’t use it, or after cancelling. Past records stay.') : resumeNote(r)}</span></span></button>
        ${r.kind === 'savings' ? '' : `<button class="row plain" data-action="r-ics"><span class="main stack"><span class="title" style="color:var(--brand-ink)">${L('カレンダーに追加', 'Add to Calendar')}</span><span class="sub">${L('更新前に iPhone のカレンダーから通知が届きます', 'Your iPhone Calendar reminds you before it renews')}</span></span></button>`}
      </section>`}
    </div>`;
}

function refreshRecurringSheet() {
  const focused = document.activeElement?.dataset?.rfield;
  $('#sheet').innerHTML = recurringMarkup();
  if (focused) { const el = $(`#sheet [data-rfield="${focused}"]`); el?.focus(); if (el?.setSelectionRange && el.type !== 'date') el.setSelectionRange(el.value.length, el.value.length); }
}

async function saveRecurring() {
  if (!rsheet) return;
  const r = rsheet;
  const now = new Date().toISOString();
  const key = (n) => n.trim().toLowerCase();
  if (r.isNew && !state.recurring.some((x) => x.id === r.id)) {
    const same = state.recurring.find((x) => key(x.name) === key(r.name));
    if (same && !confirm(L(`「${same.name}」はすでに登録されています。もう1件追加しますか？`, `“${same.name}” is already in your list. Add another one?`))) return;
  }
  const item = {
    id: r.id,
    name: r.name.trim(), amount: Number(r.amountText), cycle: r.cycle, nextDate: r.nextDate,
    anchorDay: Number(r.nextDate.slice(8, 10)), categoryId: r.kind === 'savings' ? null : r.categoryId,
    tag: r.tag, kind: r.kind, remindDaysBefore: r.kind === 'savings' ? null : r.remindDaysBefore,
    active: r.active, createdAt: r.createdAt ?? now, updatedAt: now,
  };
  state.recurring = [...state.recurring.filter((x) => x.id !== item.id), item];
  await db.put('recurring', item);

  // Past payments with the same name may sit in an everyday category (rent filed under 日用品).
  // Offer to move them, so this month's allowance and the reports stay honest.
  if (item.categoryId) {
    const key = item.name.toLowerCase();
    const past = state.entries.filter((e) => e.memo && e.memo.trim().toLowerCase() === key && e.categoryId !== item.categoryId);
    if (past.length && confirm(L(`過去の「${item.name}」の記録 ${past.length} 件も「${catName(item.categoryId)}」に移しますか？\n移すと、1日あたりの金額や分析が正しく計算されます。`, `Move ${count(past.length, '', 'past record')} for “${item.name}” to “${catName(item.categoryId)}” as well?\nThat keeps “Left for today” and Insights correct.`))) {
      const moved = past.map((e) => ({ ...e, categoryId: item.categoryId, updatedAt: now }));
      const byId = new Map(moved.map((e) => [e.id, e]));
      state.entries = state.entries.map((e) => byId.get(e.id) ?? e);
      await db.putMany('entries', moved);
    }
  }
  closeSheet();
  await postRecurring();
  render();
}

async function deleteRecurring() {
  const removed = state.recurring.find((x) => x.id === rsheet.id);
  state.recurring = state.recurring.filter((x) => x.id !== removed.id);
  await db.remove('recurring', removed.id);
  closeSheet(); render();
  toast(L(`「${removed.name}」を削除しました`, `Deleted “${removed.name}”`), { label: L('元に戻す', 'Undo'), run: async () => {
    state.recurring = [...state.recurring, removed]; await db.put('recurring', removed); render();
  } });
}

/**
 * Pause or resume a recurring item.
 * Paused: nothing is recorded, and it leaves the monthly totals; its next date is kept.
 * Resumed before that date (the paid period has not run out): carry on as if nothing happened.
 * Resumed after it: a subscription starts again today, so today's payment is recorded and the
 * renewal day moves to today; a bill just carries on from its next date, never back-posting.
 */
async function setRecurringActive(id, on) {
  const t = today();
  const item = { ...state.recurring.find((x) => x.id === id), active: on, updatedAt: new Date().toISOString() };
  let charged = false;
  if (on && item.nextDate < t) {
    if (item.kind === 'subscription') { item.nextDate = t; item.anchorDay = Number(t.slice(8, 10)); charged = true; }
    else while (item.nextDate < t) item.nextDate = advance(item.nextDate, item.cycle, item.anchorDay);
  }
  state.recurring = state.recurring.map((x) => (x.id === item.id ? item : x));
  await db.put('recurring', item);
  if (charged) await postRecurring();
  render();
  if (!on) toast(item.kind === 'subscription' ? L('休止しました。サービス側の解約もお忘れなく', 'Paused. Remember to cancel with the service too') : L('休止しました', 'Paused'));
  else toast(charged ? L(`再開しました。今日の ${yen(item.amount)} を記録しました`, `Resumed. Today’s ${yen(item.amount)} is recorded`) : L('再開しました', 'Resumed'));
}

/** What resuming will do, shown under 再開する. */
function resumeNote(r) {
  if (r.nextDate >= today()) return L(`${dateLabel(r.nextDate)}の支払いから再び記録します`, `Recording starts again with the payment on ${dateLabel(r.nextDate)}`);
  return r.kind === 'subscription' ? L('今日の支払いを記録して、今日から毎月にします', 'Records today’s payment and repeats monthly from today') : L('次の支払日から再び記録します', 'Recording starts again on the next payment date');
}

async function toggleRecurring() {
  const id = rsheet.id, on = !rsheet.active;
  closeSheet();
  await setRecurringActive(id, on);
}

function addToCalendar() {
  const item = state.recurring.find((x) => x.id === rsheet.id);
  const url = URL.createObjectURL(new Blob([toICS(item)], { type: 'text/calendar' }));
  // Opening the file (rather than saving it) lets iPhone offer "Add to Calendar".
  location.href = url;
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---------- category sheet ----------
let csheet = null;

function openCategorySheet(cat, opts = {}) {
  sheet = null; rsheet = null;
  csheet = cat
    ? { ...cat, name: cname(cat), storedName: cat.name, budgetText: state.budget.standard[cat.id] ? num(state.budget.standard[cat.id]) : '', goalName: cat.goal?.name ?? '', goalText: cat.goal?.amount ? num(cat.goal.amount) : '', goalBy: cat.goal?.by ?? '', goalStartText: cat.goal?.start ? num(cat.goal.start) : '', goalPhoto: cat.goal?.photo ?? null, isNew: false }
    : { id: 'c-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), isNewId: true, name: '', icon: 'tag', kind: 'variable', carryover: 'reset', defaultTag: 'need', archived: false, budgetText: '', isNew: true, ...(opts.goal ? { kind: 'sinking', icon: 'star', goalNew: true } : {}) };
  $('#sheet').innerHTML = categoryMarkup();
  $('#sheet').hidden = false; $('#backdrop').hidden = false;
  requestAnimationFrame(() => { $('#sheet').classList.add('open'); $('#backdrop').classList.add('open'); });
}

function categoryMarkup() {
  const c = csheet;
  const seg = (action, current, options) => `<div class="seg" role="group" style="grid-template-columns:repeat(${options.length},minmax(0,1fr))">${options.map(([v, l]) =>
    `<button data-action="${action}" data-v="${v}" aria-pressed="${current === v}">${l}</button>`).join('')}</div>`;
  const used = state.entries.filter((e) => e.categoryId === c.id).length;
  const fund = c.kind === 'sinking';
  const saved = c.isNew ? null : catById(c.id);
  return `
    <div class="grabber" aria-hidden="true"></div>
    <div class="sheet-bar">
      <button class="close-btn left" data-action="close" aria-label="${L('閉じる', 'Close')}">${ICON.close}</button>
      <span class="sheet-title" id="sheet-title">${c.goalNew ? L('目標を追加', 'New goal') : c.isNew ? L('カテゴリを追加', 'New category') : L('カテゴリを編集', 'Edit category')}</span>
      <button class="text-btn strong right" data-action="c-save" ${c.name.trim() ? '' : 'disabled'}>${L('保存', 'Save')}</button>
    </div>
    <div class="sheet-body" style="padding-bottom:calc(var(--safe-b) + 16px)">
      <div class="icon-preview" aria-hidden="true">${iconSvg(c.icon, 44)}</div>
      <section class="group">
        <div class="field-row"><label for="c-name">${L('名前', 'Name')}</label><input id="c-name" data-cfield="name" value="${esc(c.name)}" placeholder="${L('例：ペット', 'e.g. Pets')}" autocomplete="off"></div>
        ${c.kind === 'fixed' || (c.kind === 'variable' && budgetBy() === 'total') ? '' : `<div class="field-row"><label for="c-budget">${L('毎月の予算', 'Monthly budget')}</label><input id="c-budget" data-cfield="budgetText" inputmode="numeric" value="${esc(c.budgetText)}" placeholder="¥0"></div>`}
      </section>
      <div class="section-head" style="padding-left:4px"><span>${L('種類', 'Type')}</span></div>
      ${seg('c-kind', fund ? 'variable' : c.kind, [['variable', CAT_KIND_LABEL.variable], ['fixed', CAT_KIND_LABEL.fixed]])}
      ${c.kind === 'fixed' ? `<p class="note" style="padding-left:4px">${L('家賃やサブスクなど。「予算」タブに登録した支払いが入ります。', 'Rent, subscriptions and so on. Filled by your payments in the Budget tab.')}</p>` : `
      <section class="group" style="margin-top:10px">
        <button class="row plain" role="switch" aria-checked="${fund}" data-action="c-fund">
          <span class="main"><span class="title">${L('余った分を積み立てる', 'Save up what’s left')}</span></span>
          <span class="switch" aria-hidden="true"></span>
        </button>
      </section>
      <p class="note" style="padding-left:4px">${fund
        ? L(`「今日の残り」には入らない、別枠のお金になります。毎月の予算のうち使わなかった分が貯まっていきます。足りないときはマイナスになり、翌月からの分で埋まります。${budgetBy() === 'total' ? 'この金額は「1か月に使うお金」とは別です。' : ''}`, `This becomes its own pot, outside “Left for today”. What you don’t spend of the monthly amount builds up. Spend more and it goes below zero, then fills up again over the next months.${budgetBy() === 'total' ? ' This amount is on top of your monthly everyday amount.' : ''}`)
        : L('服や旅行など、大きな買い物のために貯めたいときにオンにします。', 'Turn this on to save up for bigger buys, like clothes or travel.')}</p>
      ${fund ? `
      <div class="section-head" style="padding-left:4px"><span>${L('目標（なくても大丈夫）', 'Goal (optional)')}</span></div>
      <section class="group">
        <div class="field-row"><label for="c-goal-name">${L('目標', 'Goal')}</label><input id="c-goal-name" data-cfield="goalName" value="${esc(c.goalName ?? '')}" placeholder="${L('例：コート', 'e.g. A coat')}" autocomplete="off"></div>
        <div class="field-row"><label for="c-goal">${L('金額', 'Amount')}</label><input id="c-goal" data-cfield="goalText" inputmode="numeric" value="${esc(c.goalText ?? '')}" placeholder="¥0"></div>
        <label class="field-row date-row"><span>${L('期限', 'By')}</span><span class="date-chip">${c.goalBy ? dayWithWeekday(c.goalBy) : L('なし', 'None')}${ICON.down}<input type="date" data-cfield="goalBy" value="${esc(c.goalBy ?? '')}" min="${today()}" aria-label="${L('期限', 'By')}"></span></label>
        <div class="field-row"><label for="c-goal-start">${L('すでに貯めた額', 'Saved already')}</label><input id="c-goal-start" data-cfield="goalStartText" inputmode="numeric" value="${esc(c.goalStartText ?? '')}" placeholder="¥0"></div>
        <div class="field-row goal-photo-row"><span>${L('写真', 'Photo')}</span>
          <span class="goal-photo-pick">${c.goalPhoto ? `<img class="goal-photo" src="${esc(c.goalPhoto)}" alt=""><button class="link-btn" data-action="c-photo-clear">${L('外す', 'Remove')}</button>` : ''}<button class="link-btn" data-action="pick" data-input="file-goal-photo">${c.goalPhoto ? L('変える', 'Change') : L('選ぶ', 'Choose')}</button></span></div>
      </section>
      <p class="note" style="padding-left:4px">${L('目標を決めると、記録の画面で「我慢した」額をここに貯められます。期限を入れると、1日あたりに必要な額が出ます。', 'With a goal, the record screen lets you put what you skipped buying toward it. Add a date to see how much it needs a day.')}</p>
      ${isGoal(saved) ? `<p class="note fund-now" style="padding-left:4px">${esc(goalLine(saved))}</p>` : saved?.kind === 'sinking' && fundOf(saved).shown ? `<p class="note fund-now" style="padding-left:4px">${esc(fundLine(fundOf(saved)))}</p>` : ''}` : ''}`}
      <div class="section-head" style="padding-left:4px"><span>${L('記録するときのタグ（最初に選ばれるもの）', 'Starting tag when recording')}</span></div>
      <div class="seg" role="group">${['need', 'grow', 'waste'].map((t) => `<button class="tag-${t}" data-action="c-tag" data-v="${t}" aria-pressed="${c.defaultTag === t}">${TAG_LABEL[t]}</button>`).join('')}</div>
      ${!c.isNew && !c.showIcons ? `
      <section class="group" style="margin-top:20px">
        <button class="row plain" data-action="c-icons"><span class="main"><span class="title">${L('アイコンを変える', 'Change icon')}</span></span><span class="cat-icon" aria-hidden="true">${iconSvg(c.icon, 20)}</span><span class="chev" aria-hidden="true">${ICON.right}</span></button>
      </section>` : `
      <div class="section-head" style="padding-left:4px"><span>${L('アイコン', 'Icon')}</span></div>
      ${ICON_GROUPS.map((g) => `
      <div class="icon-group-label">${L(g.label, g.en)}</div>
      <div class="icon-grid" role="group" aria-label="${L(g.label, g.en)}">${g.keys.map((k) => `<button data-action="c-icon" data-v="${k}" aria-pressed="${c.icon === k}" aria-label="${k}">${iconSvg(k, 22)}</button>`).join('')}</div>`).join('')}`}
      ${c.isNew ? '' : `
      <section class="group" style="margin-top:20px">
        <button class="row plain" data-action="c-archive"><span class="main stack"><span class="title ${c.archived ? '' : 'tag-waste'}">${c.archived ? L('このカテゴリを戻す', 'Restore this category') : L('このカテゴリを削除', 'Delete this category')}</span><span class="sub">${c.archived ? L('記録するときの一覧に、また出るようになります', 'It shows again when you record') : L(`${used ? `記録 ${used}件はそのまま残ります` : 'まだ記録はありません'}。あとで戻せます`, `${used ? `Its ${count(used, '', 'record')} stay` : 'No records yet'}. You can restore it later`)}</span></span></button>
      </section>`}

    </div>`;
}

function refreshCategorySheet() {
  const focused = document.activeElement?.dataset?.cfield;
  const top = $('#sheet .sheet-body')?.scrollTop ?? 0; // the icon list is long: stay where the user was
  $('#sheet').innerHTML = categoryMarkup();
  $('#sheet .sheet-body').scrollTop = top;
  if (focused) $(`#sheet [data-cfield="${focused}"]`)?.focus({ preventScroll: true });
}

async function saveCategory() {
  if (!csheet) return;
  const c = csheet;
  const icon = c.icon || FALLBACK_ICON;
  const before = c.isNew ? null : catById(c.id);
  const amount = Number(String(c.budgetText).replace(/[^0-9]/g, ''));
  // Turning 積み立て off ends the fund: say what it held first.
  if (before?.kind === 'sinking' && c.kind !== 'sinking') {
    const st = fundOf(before);
    if (st.shown && st.balance !== 0 && !confirm(L(`積み立ての残り ${yen(st.balance)} はなくなります（記録はそのままです）。積み立てをやめますか？`, `The ${yen(st.balance)} saved up here will be gone (your records stay). Stop saving up?`))) return;
  }
  // A fund counts from now: from the month its switch goes on, or (older ¥0 funds) when it first gets an amount.
  let fundFrom = c.kind === 'sinking' ? c.fundFrom : undefined;
  const goalAmount = Number(String(c.goalText ?? '').replace(/[^0-9]/g, ''));
  // A goal counts from now too, so an older ¥0 fund never starts it below zero.
  if (c.kind === 'sinking' && (before?.kind !== 'sinking' || (!fundFrom && amount > 0 && !(state.budget.standard[c.id] > 0)) || (!fundFrom && goalAmount > 0))) fundFrom = monthOf(new Date());
  const goalStart = Number(String(c.goalStartText ?? '').replace(/[^0-9]/g, ''));
  const goal = c.kind !== 'sinking' ? c.goal ?? null : goalAmount > 0 ? {
    name: String(c.goalName ?? '').trim(), amount: goalAmount,
    ...(c.goalBy ? { by: c.goalBy } : {}), ...(goalStart > 0 ? { start: goalStart } : {}), ...(c.goalPhoto ? { photo: c.goalPhoto } : {}),
  } : null;
  const cat = {
    id: c.id ?? 'c-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    // An untouched built-in name shown in English keeps its stored (Japanese) name.
    name: c.storedName && c.name.trim() === categoryName({ id: c.id, name: c.storedName }) ? c.storedName : c.name.trim(), icon, kind: c.kind,
    carryover: c.kind === 'sinking' ? 'both' : c.kind === 'fixed' ? 'reset' : (c.carryover === 'both' ? 'reset' : c.carryover ?? 'reset'),
    defaultTag: c.defaultTag, archived: !!c.archived,
    order: typeof c.order === 'number' ? c.order : Math.max(0, ...state.categories.map((x) => x.order ?? 0)) + 1,
    ...(fundFrom ? { fundFrom } : {}),
    goal,
  };
  // Keep the category's place in the list; new ones go at the end.
  state.categories = state.categories.some((x) => x.id === cat.id)
    ? state.categories.map((x) => (x.id === cat.id ? cat : x))
    : [...state.categories, cat];
  await db.put('categories', cat);
  if (state.budget.carry?.to?.id === cat.id && !(cat.kind === 'sinking' && !cat.archived && cat.goal?.amount > 0)) { await stopRouting(); await saveBudget(); }
  if (cat.kind !== 'fixed') {
    const v = amount;
    if (v > 0) state.budget.standard[cat.id] = v; else delete state.budget.standard[cat.id];
    if (v > 0) state.budget.startMonth ??= monthOf(new Date());
    await saveBudget();
  } else delete state.budget.standard[cat.id];
  closeSheet(); render();
}

async function toggleArchiveCategory() {
  csheet.archived = !csheet.archived;
  const { id, name, archived } = csheet;
  await saveCategory();
  // Deleting only hides it (records keep their category), so it can come straight back.
  if (archived) toast(L(`「${name}」を削除しました`, `Deleted “${name}”`), { label: L('元に戻す', 'Undo'), run: async () => {
    const cat = { ...state.categories.find((x) => x.id === id), archived: false };
    state.categories = state.categories.map((x) => (x.id === id ? cat : x));
    await db.put('categories', cat); render();
  } });
  else toast(L(`「${name}」を戻しました`, `Restored “${name}”`));
}

// ---------- duplicate recurring items ----------
/** Groups of identical recurring items (a double-tapped 保存 before 0.4.5 could create them). */
function duplicateRecurring() {
  const groups = new Map();
  for (const r of state.recurring) {
    const k = [r.name.trim().toLowerCase(), r.amount, r.cycle, r.kind, r.categoryId, r.nextDate, r.active].join('|');
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

async function offerDuplicateCleanup() {
  const dups = duplicateRecurring();
  if (!dups.length) return;
  const extra = dups.reduce((s, g) => s + g.length - 1, 0);
  const names = dups.map((g) => `${g[0].name} ×${g.length}`).join(L('、', ', '));
  if (!confirm(L(`同じ定期支出が重複して登録されています（${names}）。1件ずつにまとめますか？`, `Some payments are listed more than once (${names}). Merge them into one each?`))) return;
  const removeIds = new Set();
  for (const g of dups) {
    const [, ...rest] = [...g].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    for (const r of rest) removeIds.add(r.id);
  }
  const removeEntries = state.entries.filter((e) => e.recurringId && removeIds.has(e.recurringId));
  for (const id of removeIds) await db.remove('recurring', id);
  for (const e of removeEntries) await db.remove('entries', e.id);
  state.recurring = state.recurring.filter((r) => !removeIds.has(r.id));
  state.entries = state.entries.filter((e) => !removeEntries.includes(e));
  render();
  toast(L(`${extra} 件の重複をまとめました`, `Merged ${count(extra, '', 'duplicate')}`));
}

// ---------- data ----------
function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function backup() {
  const data = await db.exportAll();
  const name = `money-atlas-backup-${today()}.json`;
  const text = JSON.stringify({ app: 'money-atlas', schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString(), ...data });
  // On a phone the share sheet can put the file in Files, AirDrop or mail: off this device.
  const file = typeof File === 'function' ? new File([text], name, { type: 'application/json' }) : null;
  let shared = false;
  if (file && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: L('Money Atlas のバックアップ', 'Money Atlas backup') }); shared = true; }
    catch (err) { if (err.name === 'AbortError') return; } // cancelled: not backed up; anything else: download instead
  }
  if (!shared) download(name, text);
  state.settings.lastBackup = new Date().toISOString();
  await saveSettings(); render();
}

async function importExpenseBookFile(file) {
  try {
    const { entries, categories, report } = importExpenseBook(decodeExpenseBook(await file.arrayBuffer()));
    const existing = new Set(state.entries.map((e) => e.id));
    const added = entries.filter((e) => !existing.has(e.id));
    if (!confirm(L(`${entries.length.toLocaleString('ja-JP')} 件のうち、新しい ${added.length.toLocaleString('ja-JP')} 件を読み込みます。よろしいですか？`, `Import ${count(added.length, '', 'new record')} out of ${entries.length.toLocaleString('en-US')}?`))) return;
    let next = Math.max(0, ...state.categories.map((c) => c.order ?? 0));
    const newCats = categories.filter((c) => !catById(c.id)).map((c) => ({ ...c, icon: DEFAULT_ICON_KEYS[c.id] ?? FALLBACK_ICON, order: ++next }));
    state.categories.push(...newCats);
    state.entries.push(...added);
    sortEntries();
    await db.putMany('categories', newCats);
    await db.putMany('entries', added);
    const flagged = Object.values(report.flagged).reduce((s, ids) => s + ids.length, 0);
    render();
    toast(L(`${added.length.toLocaleString('ja-JP')} 件を読み込みました${flagged ? `（要確認 ${flagged} 件）` : ''}`, `Imported ${count(added.length, '', 'record')}${flagged ? ` (${flagged} to check)` : ''}`));
  } catch (err) {
    alert(L('読み込めませんでした：', 'Couldn’t import: ') + err.message);
  }
}

async function restoreFile(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'money-atlas') throw new Error(L('Money Atlas のバックアップではありません', 'This isn’t a Money Atlas backup'));
    if (!confirm(L(`${data.entries.length.toLocaleString('ja-JP')} 件の記録で、今のデータをすべて置き換えます。よろしいですか？`, `Replace all your current data with ${count(data.entries.length, '', 'record')} from the backup?`))) return;
    await db.importAll(data);
    await load(); applyTheme(); applyLang(); render(); toast(L('バックアップから戻しました', 'Restored from the backup'));
  } catch (err) {
    alert(L('戻せませんでした：', 'Couldn’t restore: ') + err.message);
  }
}

async function wipeAll() {
  if (!confirm(L('すべての記録・予算・設定を削除します。元に戻せません。', 'This deletes all records, budgets and settings. It can’t be undone.'))) return;
  if (!confirm(L('本当に削除しますか？先にバックアップを書き出すことをおすすめします。', 'Delete everything? Exporting a backup first is a good idea.'))) return;
  await db.wipe();
  state.entries = []; state.categories = []; state.budget = { standard: {}, overrides: {}, startMonth: null };
  state.settings = { theme: 'auto', lastBackup: null, since: new Date().toISOString() };
  await load(); applyTheme(); applyLang(); render(); toast(L('削除しました', 'Deleted'));
  if (needsWelcome()) { welcome = { step: 1, amountText: '' }; showWelcome(); }
}

// ---------- events ----------
// Pressing and holding a suggestion (as on the iPhone Home Screen) also starts editing them.
let holdTimer = null, held = false;
document.addEventListener('pointerdown', (ev) => {
  const chip = ev.target.closest('#sheet .quick-btn, #sheet .memo-chips .chip');
  held = false;
  if (!chip || !sheet || sheet.editSuggest) return;
  holdTimer = setTimeout(() => { held = true; sheet.editSuggest = true; refreshSheet(); navigator.vibrate?.(10); }, 500);
});
for (const t of ['pointerup', 'pointercancel', 'pointermove']) document.addEventListener(t, (ev) => {
  if (t === 'pointermove' && Math.abs(ev.movementX) + Math.abs(ev.movementY) < 4) return;
  clearTimeout(holdTimer);
});
document.addEventListener('contextmenu', (ev) => { if (ev.target.closest('#sheet .quick-btn, #sheet .memo-chips .chip')) ev.preventDefault(); });

document.addEventListener('click', async (ev) => {
  if (held) { held = false; ev.preventDefault(); return; } // the click that ends a long press
  // A tap while a swiped record shows 削除: on 削除 it deletes, anywhere else in the list it only closes it.
  if (swallowClick) { swallowClick = false; ev.preventDefault(); return; }
  if (openRow && !openRow.isConnected) openRow = null;
  if (openRow) {
    const r = openRow;
    if (ev.target.closest('.swipe') === r) {
      ev.preventDefault();
      if (ev.clientX >= r.getBoundingClientRect().right - SWIPE_OPEN) swipeDelete(r); else closeRow(r);
      return;
    }
    closeRow(r);
  }
  const el = ev.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  if (a === 'tab') { state.tab = el.dataset.tab; state.settingsView = 'main'; state.budgetView = 'main'; state.homeView = 'main'; state.homeMonth = monthOf(new Date()); state.reportList = null; state.goalView = null; render(); scrollTo(0, 0); }
  else if (a === 'goal-open') { state.goalScroll = scrollY; state.goalView = el.dataset.cat; render(); scrollTo(0, 0); }
  else if (a === 'goal-edit') { const c = catById(state.goalView); if (c) openCategorySheet(c); }
  else if (a === 'goal-close') { state.goalView = null; render(); scrollTo(0, state.goalScroll); }
  else if (a === 'open-insights' && el.dataset.month && el.dataset.month !== state.homeMonth && el.closest('#month-track')) {
    // A tap on the month peeking in at the edge slides to it; a tap on the month in view opens it in Insights.
    const track = el.closest('#month-track');
    track.scrollTo({ left: el.parentElement.offsetLeft - track.firstElementChild.offsetLeft, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  else if (a === 'open-insights') { state.goalView = null; state.tab = 'report'; state.reportMonth = el.dataset.month ?? monthOf(new Date()); state.reportCat = null; state.reportList = null; render(); scrollTo(0, 0); }
  else if (a === 'cat-records') { state.reportScroll = scrollY; state.reportList = el.dataset.cat; render(); scrollTo(0, 0); }
  else if (a === 'report-list-close') { state.reportList = null; render(); scrollTo(0, state.reportScroll); }
  else if (a === 'open-budget') { state.tab = 'recurring'; state.budgetView = 'main'; render(); scrollTo(0, 0); }
  else if (a === 'plan-open') openPlanSheet(el.dataset.mode ?? 'rest');
  else if (a === 'plan-trim') once(() => planTrim(el.dataset.key));
  else if (a === 'plan-put') once(() => planPut(el.dataset.key));
  else if (a === 'plan-new-savings') { const amount = planAmount(); if (amount > 0) openRecurringSheet(null, { kind: 'savings', amount, categoryId: null, tag: 'need' }); }
  else if (a === 'plan-month') { state.budgetView = 'month'; state.budgetMonth = monthOf(new Date()); render(); scrollTo(0, 0); }
  else if (a === 'plan-back') { state.budgetView = 'main'; render(); scrollTo(0, 0); }
  else if (a === 'home-view') { state.homeView = el.dataset.view; if (el.dataset.view === 'records') { state.recQuery = ''; state.recMonth = state.homeMonth ?? monthOf(new Date()); } render(); scrollTo(0, 0); }
  else if (a === 'rec-month') { state.recMonth = addMonths(state.recMonth, Number(el.dataset.step)); $('#rec-body').innerHTML = recordsBody(); }
  else if (a === 'install-hint-close') { state.settings.installHintClosed = true; await saveSettings(); render(); }
  else if (a === 'settings-view') {
    state.settingsView = el.dataset.view;
    if (el.dataset.view === 'month') state.budgetMonth = monthOf(new Date());
    render(); scrollTo(0, 0);
  }
  else if (a === 'budget-by') {
    state.budget.by = el.dataset.by;
    state.budget.startMonth ??= monthOf(new Date());
    await saveBudget(); render();
    if (state.budget.by === 'total' && !state.budget.simple) $('#b-simple')?.focus();
  }
  else if (a === 'budget-carry') {
    // Counting starts with last month, so its leftover shows up as soon as the switch is on.
    if (state.budget.carry?.on) await stopRouting();
    state.budget.carry = state.budget.carry?.on ? { on: false } : { on: true, from: addMonths(monthOf(new Date()), -1) };
    await saveBudget(); render();
  }
  else if (a === 'carry-to') {
    const next = el.dataset.to || null;
    if ((state.budget.carry.to?.id ?? null) === next) return;
    await stopRouting();
    // This month's leftover is the first to go to the goal.
    if (next) state.budget.carry.to = { id: next, from: monthOf(new Date()) };
    await saveBudget(); render();
  }
  else if (a === 'skips-budget') {
    if (state.budget.skipsKeepBudget) delete state.budget.skipsKeepBudget; else state.budget.skipsKeepBudget = true;
    await saveBudget(); render();
  }
  else if (a === 'home-goal') { state.settings.homeGoalOff = !state.settings.homeGoalOff; await saveSettings(); render(); }
  else if (a === 'home-goal-pick') { state.settings.homeGoalId = el.dataset.id; await saveSettings(); render(); }
  else if (a === 'goal-new') openCategorySheet(null, { goal: true });
  else if (a === 'budget-month') { state.budgetMonth = addMonths(state.budgetMonth, Number(el.dataset.step)); render(); }
  else if (a === 'budget-reset-month') {
    if (!confirm(L(`${monthLabel(state.budgetMonth)}だけの金額を消して、いつもの予算に戻しますか？`, `Clear the amounts for ${monthLabel(state.budgetMonth)} and go back to your monthly budget?`))) return;
    delete state.budget.overrides?.[state.budgetMonth];
    await saveBudget(); render();
  }
  else if (a === 'new') openSheet(null);
  else if (a === 'edit') openSheet(state.entries.find((e) => e.id === el.dataset.id));
  else if (a === 'close') dismissSheet();
  else if (a === 'save') once(saveSheet);
  else if (a === 'delete') deleteEntry();
  else if (a === 'make-recurring') makeRecurring();
  else if (a === 'start-on-record') { state.settings.startOnRecord = !startOnRecord(); await saveSettings(); render(); }
  else if (a === 'key') {
    if (el.dataset.key === '=' && !isCalculation(sheet.amount)) once(saveSheet);
    else pressKey(el.dataset.key);
  }
  else if (a === 'sheet-mode') { sheet.mode = el.dataset.mode === 'skip' ? 'skip' : 'spent'; if (!sheet.goalId) sheet.goalId = defaultGoalId(); refreshSheet(); }
  else if (a === 'skip-goal') { sheet.goalId = el.dataset.goal; refreshSheet(); }
  else if (a === 'skip-open') { const x = state.skips.find((y) => y.id === el.dataset.id); if (x) openSheet(null, { skip: x }); }
  else if (a === 'tag') { sheet.tag = el.dataset.tag; sheet.tagTouched = true; sheet.tagTapped = true; refreshSheet(); }
  else if (a === 'cat') {
    sheet.categoryId = el.dataset.cat;
    if (!sheet.tagTouched) sheet.tag = catById(sheet.categoryId)?.defaultTag ?? 'need';
    refreshSheet();
  }
  else if (a === 'memo') {
    if (sheet.editSuggest) hideSuggestion('memo', memoKey(sheet.categoryId, el.dataset.memo), el.dataset.memo);
    else { sheet.memo = el.dataset.memo; refreshSheet(); }
  }
  else if (a === 'suggest-edit') { sheet.editSuggest = !sheet.editSuggest; refreshSheet(); }
  else if (a === 'month') { state.reportMonth = addMonths(state.reportMonth, Number(el.dataset.step)); render(); }
  else if (a === 'month-pick') { state.reportMonth = el.dataset.month; render(); }
  else if (a === 'trend-cat') { state.reportCat = el.dataset.cat || null; render(); }
  else if (a === 'theme') { state.settings.theme = el.dataset.themeValue; applyTheme(); await saveSettings(); render(); }
  else if (a === 'lang') { state.settings.lang = el.dataset.lang; applyLang(); await saveSettings(); render(); }
  else if (a === 'r-new') {
    const kind = el.dataset.kind ?? 'subscription';
    const draft = kind === 'fixed' ? { kind, categoryId: 'housing', remindDaysBefore: null }
      : kind === 'savings' ? { kind, categoryId: null, remindDaysBefore: null } : { kind };
    openRecurringSheet(null, draft);
  }
  else if (a === 'r-edit') openRecurringSheet(state.recurring.find((r) => r.id === el.dataset.id));
  else if (a === 'r-suggest') openRecurringSheet(null, recurringIdeas[Number(el.dataset.i)]);
  else if (a === 'r-dismiss') {
    state.settings.dismissed = [...(state.settings.dismissed ?? []), el.dataset.name.trim().toLowerCase()];
    await saveSettings(); render();
  }
  else if (a === 'r-kind') { rsheet.kind = el.dataset.v; refreshRecurringSheet(); }
  else if (a === 'r-cycle') { rsheet.cycle = el.dataset.v; refreshRecurringSheet(); }
  else if (a === 'r-cat') { rsheet.categoryId = el.dataset.cat; refreshRecurringSheet(); }
  else if (a === 'r-tag') { rsheet.tag = el.dataset.v; refreshRecurringSheet(); }
  else if (a === 'r-remind') { rsheet.remindDaysBefore = el.dataset.v === 'none' ? null : Number(el.dataset.v); refreshRecurringSheet(); }
  else if (a === 'r-save') once(saveRecurring);
  else if (a === 'r-delete') deleteRecurring();
  else if (a === 'r-toggle') toggleRecurring();
  else if (a === 'r-switch') { const r = state.recurring.find((x) => x.id === el.dataset.id); if (r) setRecurringActive(r.id, !r.active); }
  else if (a === 'r-ics') addToCalendar();
  else if (a === 'quick') {
    const f = sheet?.quick?.[Number(el.dataset.i)];
    if (sheet?.editSuggest) { if (f) hideSuggestion('quick', quickKey(f), `${f.memo || catName(f.categoryId)} ${yen(f.amount)}`); }
    else once(() => quickAdd(Number(el.dataset.i)));
  }
  else if (a === 'year-review') openYearReview(Number(el.dataset.year));
  else if (a === 'year-step') { ysheet.year += Number(el.dataset.step); $('#sheet').innerHTML = yearMarkup(); }
  else if (a === 'c-edit') openCategorySheet(catById(el.dataset.id));
  else if (a === 'c-new') openCategorySheet(null);
  else if (a === 'c-icon') {
    // Mark the choice in place: redrawing ~280 icons would also lose the scroll position.
    csheet.icon = el.dataset.v;
    for (const b of document.querySelectorAll('#sheet [data-action="c-icon"]')) b.setAttribute('aria-pressed', String(b.dataset.v === csheet.icon));
    $('#sheet .icon-preview').innerHTML = iconSvg(csheet.icon, 44);
  }
  else if (a === 'c-kind') { if (!(el.dataset.v === 'variable' && csheet.kind === 'sinking')) csheet.kind = el.dataset.v; refreshCategorySheet(); }
  else if (a === 'c-fund') { csheet.kind = csheet.kind === 'sinking' ? 'variable' : 'sinking'; refreshCategorySheet(); }
  else if (a === 'c-tag') { csheet.defaultTag = el.dataset.v; refreshCategorySheet(); }
  else if (a === 'c-save') once(saveCategory);
  else if (a === 'c-archive') toggleArchiveCategory();
  else if (a === 'c-icons') { csheet.showIcons = true; refreshCategorySheet(); }
  else if (a === 'pick') $('#' + el.dataset.input).click();
  else if (a === 'c-photo-clear') { csheet.goalPhoto = null; refreshCategorySheet(); }
  else if (a === 'backup') backup();
  else if (a === 'wipe') wipeAll();
});

$('#backdrop').addEventListener('click', dismissSheet);

// Swipe a sheet down to close it, as on iOS: from anywhere above the scrolling part, or from the
// scrolling part when it is already at the top. A short flick left or right closes it too, from
// anywhere in the sheet (except a row that scrolls sideways, or a text field). A tap works as before.
(() => {
  const el = $('#sheet'), shade = $('#backdrop');
  let x0 = 0, y0 = 0, dy = 0, dx = 0, armed = false, sideOk = false, mode = null, trail = [];
  /** A row of chips that really scrolls sideways keeps the swipe for itself. */
  const scrollsSideways = (t) => { for (let n = t; n && n !== el; n = n.parentElement) if (n.scrollWidth > n.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return true; return false; };
  el.addEventListener('touchstart', (ev) => {
    const body = ev.target.closest('.sheet-body');
    const one = ev.touches.length === 1;
    armed = one && (!body || body.scrollTop <= 0);
    sideOk = one && !ev.target.closest('input, textarea, select') && !scrollsSideways(ev.target);
    mode = null; dy = 0; dx = 0;
    x0 = ev.touches[0].clientX; y0 = ev.touches[0].clientY; trail = [];
  }, { passive: true });
  el.addEventListener('touchmove', (ev) => {
    if (!armed && !sideOk) return;
    const x = ev.touches[0].clientX - x0, y = ev.touches[0].clientY - y0;
    if (!mode) {
      if (sideOk && Math.abs(x) > 10 && Math.abs(x) > Math.abs(y) * 1.2) mode = 'side';
      else if (armed && y >= 10 && Math.abs(x) <= y) mode = 'down';
      else if (y < -6 || Math.abs(y) > 10 || Math.abs(x) > 10) { armed = sideOk = false; return; } // scrolling
      else return;
      el.style.transition = shade.style.transition = 'none';
    }
    ev.preventDefault();
    if (mode === 'down') {
      dy = Math.max(0, y);
      trail.push([ev.timeStamp, dy]);
      el.style.transform = `translateY(${dy}px)`;
      shade.style.opacity = String(1 - Math.min(1, dy / el.offsetHeight));
    } else {
      dx = x;
      trail.push([ev.timeStamp, Math.abs(dx)]);
      el.style.transform = `translateX(${dx}px)`;
      shade.style.opacity = String(1 - Math.min(1, Math.abs(dx) / el.offsetWidth));
    }
    while (trail.length > 2 && ev.timeStamp - trail[0][0] > 100) trail.shift();
  }, { passive: false });
  const end = (ev) => {
    armed = sideOk = false;
    if (!mode) return;
    const was = mode; mode = null;
    // A quick flick closes too: speed over the last tenth of a second, in px per ms.
    const [t1, d1] = trail[0] ?? [0, 0], [t2, d2] = trail[trail.length - 1] ?? [1, 0];
    const speed = (d2 - d1) / Math.max(1, t2 - t1);
    if (was === 'side') {
      // Sideways, a short flick is enough: there is nothing to scroll that way.
      const go = Math.abs(dx) > Math.min(80, el.offsetWidth * 0.2) || (speed > 0.2 && Math.abs(dx) > 24);
      if (!go) { el.style.transition = shade.style.transition = el.style.transform = shade.style.opacity = ''; return; }
      // Carry on out the side it was flicked to, then close as usual (nothing typed is lost: Undo).
      const out = `translateX(${dx < 0 ? -110 : 110}%)`;
      if (calm()) { el.hidden = true; el.style.transition = shade.style.transition = el.style.transform = shade.style.opacity = ''; dismissSheet(); return; }
      el.style.transition = 'transform .2s ease-out'; shade.style.transition = 'opacity .2s';
      el.style.transform = out; shade.style.opacity = '0';
      setTimeout(() => { el.hidden = true; el.style.transition = shade.style.transition = el.style.transform = shade.style.opacity = ''; dismissSheet(); }, 200);
      return;
    }
    el.style.transition = shade.style.transition = el.style.transform = shade.style.opacity = '';
    if (dy > Math.min(140, el.offsetHeight * 0.25) || (speed > 0.4 && dy > 40)) dismissSheet();
  };
  el.addEventListener('touchend', end);
  el.addEventListener('touchcancel', (ev) => { dy = 0; dx = 0; end(ev); });
})();

// Swipe a record to the left, as in Mail: a short swipe shows 削除, a long one deletes at once.
// Swipe from the left edge of the screen to go back one screen, as in any iPhone app.
const SWIPE_OPEN = 88, EDGE = 24;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches; // Reduce Motion: no slides, just the result
const pause = (ms) => new Promise((ok) => setTimeout(ok, calm() ? 0 : ms));
let openRow = null, swallowClick = false;
function closeRow(row = openRow) {
  if (!row) return;
  row.style.setProperty('--dx', '0px');
  if (row === openRow) openRow = null;
}
async function swipeDelete(row) {
  if (row === openRow) openRow = null;
  const e = state.entries.find((x) => x.id === row.dataset.id);
  if (!e) return;
  row.style.setProperty('--dx', `-${row.offsetWidth}px`);
  await pause(180);
  // Fold the row away, so the list closes up before it is drawn again.
  row.style.height = `${row.offsetHeight}px`;
  row.classList.add('gone');
  void row.offsetHeight;
  row.style.height = row.style.minHeight = '0'; row.style.paddingTop = row.style.paddingBottom = '0';
  await pause(200);
  await removeEntry(e);
}
/** One step back from a sub-screen, or null on a main screen. */
function backStep() {
  if (!$('#sheet').hidden || $('#welcome')) return null;
  if (state.goalView) return () => { state.goalView = null; return state.goalScroll; };
  if (state.tab === 'today' && state.homeView === 'records') return () => { state.homeView = 'main'; };
  if (state.tab === 'report' && state.reportList) return () => { state.reportList = null; return state.reportScroll; };
  if (state.tab === 'recurring' && state.budgetView === 'month') return () => { state.budgetView = 'main'; };
  if (state.tab === 'settings' && state.settingsView !== 'main') return () => { state.settingsView = 'main'; };
  return null;
}
(() => {
  let mode = null; // 'row?' | 'row' | 'edge?' | 'edge'
  let x0 = 0, y0 = 0, dx = 0, base = 0, row = null, step = null, peek = null, trail = [];
  const main = $('#main');
  const speed = () => { const [t1, a] = trail[0] ?? [0, 0], [t2, b] = trail.at(-1) ?? [1, 0]; return (b - a) / Math.max(1, t2 - t1); };

  // The screen being returned to waits underneath, a little to the left and dimmed, as on iOS.
  const startEdge = () => {
    mode = 'edge';
    const saved = { homeView: state.homeView, settingsView: state.settingsView, budgetView: state.budgetView, reportList: state.reportList, goalView: state.goalView };
    step(); const html = viewFor(); Object.assign(state, saved);
    peek = document.createElement('div');
    peek.className = 'peek'; peek.setAttribute('aria-hidden', 'true');
    peek.innerHTML = `<div class="app">${html}</div><i class="peek-dim"></i>`;
    document.body.prepend(peek);
    main.classList.add('edge-drag');
  };
  const moveEdge = (d, animate = false) => {
    const p = Math.min(1, d / innerWidth), ease = animate ? 'transform .25s cubic-bezier(.2,.8,.2,1)' : 'none';
    main.style.transition = peek.firstChild.style.transition = ease;
    peek.lastChild.style.transition = animate ? 'opacity .25s' : 'none';
    main.style.transform = `translateX(${d}px)`;
    peek.firstChild.style.transform = `translateX(${-30 * (1 - p)}%)`;
    peek.lastChild.style.opacity = String(0.12 * (1 - p));
  };
  const endEdge = (go) => {
    moveEdge(go ? innerWidth : 0, !calm());
    const back = step, shade = peek;
    setTimeout(() => {
      shade.remove();
      main.classList.remove('edge-drag'); main.style.transition = main.style.transform = '';
      if (go) { const y = back(); render(); scrollTo(0, typeof y === 'number' ? y : 0); }
    }, calm() ? 0 : 250);
    peek = null;
  };

  document.addEventListener('touchstart', (ev) => {
    mode = null; swallowClick = false;
    if (ev.touches.length !== 1 || peek) return;
    const t = ev.touches[0];
    x0 = t.clientX; y0 = t.clientY; dx = 0; trail = [];
    if (ev.target.closest('#sheet, #welcome, .tabbar, .toast')) return;
    step = x0 <= EDGE ? backStep() : null;
    if (step) { closeRow(); mode = 'edge?'; return; }
    row = ev.target.closest('#main .swipe');
    if (openRow && openRow !== row) { closeRow(); swallowClick = true; }
    if (row) { mode = 'row?'; base = row === openRow ? -SWIPE_OPEN : 0; }
  }, { passive: true });

  document.addEventListener('touchmove', (ev) => {
    if (!mode) return;
    const t = ev.touches[0], x = t.clientX - x0, y = t.clientY - y0;
    if (mode === 'edge?') {
      // Decided on the first real move, before the page starts to scroll.
      if (Math.abs(x) < 3 && Math.abs(y) < 3) return;
      if (x > 0 && x >= Math.abs(y)) startEdge(); else { mode = null; return; }
    } else if (mode === 'row?') {
      if (Math.abs(x) < 8 && Math.abs(y) < 8) return;
      if (Math.abs(x) <= Math.abs(y) || (x > 0 && !base)) { mode = null; return; } // scrolling, or a swipe right on a closed row
      mode = 'row'; row.classList.add('dragging');
    }
    if (ev.cancelable) ev.preventDefault();
    trail.push([ev.timeStamp, x]); while (trail.length > 2 && ev.timeStamp - trail[0][0] > 100) trail.shift();
    if (mode === 'row') {
      const d = base + x;
      dx = d > 0 ? d / 4 : d; // a little give past closed
      row.style.setProperty('--dx', `${Math.round(dx)}px`);
    } else { dx = Math.max(0, x); moveEdge(dx); }
  }, { passive: false });

  const end = (cancelled) => {
    const m = mode; mode = null;
    if (m === 'row') {
      row.classList.remove('dragging');
      swallowClick = true; // whatever click the browser makes of the swipe
      setTimeout(() => { swallowClick = false; }, 400);
      const v = speed(), w = row.offsetWidth;
      if (!cancelled && (dx < -w * 0.6 || (v < -1.2 && dx < -SWIPE_OPEN))) swipeDelete(row);
      else if (!cancelled && v < 0.4 && (dx < -SWIPE_OPEN / 2 || v < -0.4)) { row.style.setProperty('--dx', `-${SWIPE_OPEN}px`); openRow = row; }
      else closeRow(row);
    } else if (m === 'edge') endEdge(!cancelled && (dx > innerWidth * 0.35 || (speed() > 0.5 && dx > 30)));
  };
  document.addEventListener('touchend', () => end(false));
  document.addEventListener('touchcancel', () => end(true));
})();

document.addEventListener('input', (ev) => {
  if (psheet && ev.target.dataset?.pfield === 'amount') {
    const v = Number(ev.target.value.replace(/[^0-9]/g, ''));
    psheet.amountText = v > 0 ? num(v) : '';
    if (psheet.mode === 'over') { $('#p-rows').innerHTML = trimRows(); $('#p-left').innerHTML = trimLeftNote(); }
    else { $('#p-rows').innerHTML = planTargetRows(); $('#p-left').innerHTML = planLeftNote(); }
    return;
  }
  if (ev.target.dataset?.recQuery !== undefined) {
    // Only the results change, so the field keeps focus and the keyboard stays up.
    state.recQuery = ev.target.value;
    $('#rec-body').innerHTML = recordsBody();
    return;
  }
  const f = ev.target.dataset?.field;
  if (f && sheet) {
    sheet[f] = ev.target.value;
    if (f === 'date') {
      if (!sheet.date) { sheet.date = today(); ev.target.value = sheet.date; } // iOS "clear" leaves it empty
      paintHint();
      $('#sheet .date-chip').firstChild.textContent = dateChipLabel(sheet.date);
    }
  }
  const cf = ev.target.dataset?.cfield;
  if (cf && csheet) {
    csheet[cf] = ev.target.value;
    $('#sheet [data-action="c-save"]').disabled = !csheet.name.trim();
  }
  const rf = ev.target.dataset?.rfield;
  if (rf && rsheet) {
    rsheet[rf] = rf === 'amountText' ? ev.target.value.replace(/[^0-9]/g, '') : ev.target.value;
    if (rf === 'amountText' && ev.target.value !== rsheet.amountText) ev.target.value = rsheet.amountText;
    $('#sheet [data-action="r-save"]').disabled = !(rsheet.name.trim() && Number(rsheet.amountText) > 0 && rsheet.nextDate);
    if (rf === 'nextDate') $('#r-date-note').textContent = recurringDateNote(rsheet);
  }
});

document.addEventListener('change', async (ev) => {
  // Amounts in the category sheet get their commas once typed (12000 → 12,000).
  const cf = ev.target.dataset?.cfield;
  if (csheet && cf === 'goalBy') { refreshCategorySheet(); return; }
  if (csheet && (cf === 'budgetText' || cf === 'goalText' || cf === 'goalStartText')) {
    const v = Number(ev.target.value.replace(/[^0-9]/g, ''));
    ev.target.value = v > 0 ? num(v) : ''; csheet[cf] = ev.target.value;
  }
  const id = ev.target.dataset?.budget;
  if (id === '__income') {
    const v = Number(ev.target.value.replace(/[^0-9]/g, ''));
    if (v > 0) state.budget.income = v; else delete state.budget.income;
    ev.target.value = v > 0 ? num(v) : '';
    await saveBudget();
    refreshPlan();
    return;
  }
  if (id === '__simple' && !ev.target.dataset.month) {
    const v = Number(ev.target.value.replace(/[^0-9]/g, ''));
    if (v > 0) state.budget.simple = v; else delete state.budget.simple;
    ev.target.value = v > 0 ? num(v) : '';
    state.budget.startMonth ??= monthOf(new Date());
    await saveBudget();
    const el = $('#budget-summary'); if (el) el.innerHTML = budgetSummary(null);
    refreshPlan();
    return;
  }
  if (id) {
    const raw = ev.target.value.replace(/[^0-9]/g, '');
    const v = Number(raw);
    const month = ev.target.dataset.month;
    if (month) {
      // A month's own amount; empty (or the same as the standard) means "use the standard".
      state.budget.overrides ??= {};
      const o = (state.budget.overrides[month] ??= {});
      const usual = id === '__simple' ? state.budget.simple ?? 0 : state.budget.standard[id] ?? 0;
      if (raw === '' || v === usual) delete o[id]; else o[id] = v;
      if (!Object.keys(o).length) delete state.budget.overrides[month];
      ev.target.value = id in o ? num(o[id]) : '';
      ev.target.closest('.row')?.classList.toggle('is-over', id in o);
      $('#budget-reset')?.toggleAttribute('hidden', !state.budget.overrides[month]);
    } else {
      const had = state.budget.standard[id] > 0;
      if (v > 0) state.budget.standard[id] = v; else delete state.budget.standard[id];
      ev.target.value = state.budget.standard[id] ? num(state.budget.standard[id]) : '';
      const cat = catById(id);
      if (cat?.kind === 'sinking') {
        if (!cat.fundFrom && v > 0 && !had) { cat.fundFrom = monthOf(new Date()); await db.put('categories', cat); }
        const line = ev.target.closest('.fund-row')?.querySelector('.fund-sub');
        if (line) line.innerHTML = fundSub(cat);
      }
    }
    state.budget.startMonth ??= monthOf(new Date());
    await saveBudget();
    // Update only the total: re-rendering would steal focus from the next field being typed in.
    const el = $('#budget-summary'); if (el) el.innerHTML = budgetSummary(month || null);
    if (!month) refreshPlan();
  }
});

$('#file-eb').addEventListener('change', (ev) => { const f = ev.target.files[0]; ev.target.value = ''; if (f) importExpenseBookFile(f); });
$('#file-restore').addEventListener('change', (ev) => { const f = ev.target.files[0]; ev.target.value = ''; if (f) restoreFile(f); });
$('#file-goal-photo').addEventListener('change', async (ev) => {
  const f = ev.target.files[0]; ev.target.value = '';
  if (!f || !csheet) return;
  try { csheet.goalPhoto = await shrinkPhoto(f); refreshCategorySheet(); } catch { toast(L('この写真は読み込めませんでした', 'Couldn’t read that photo')); }
});

/** A goal's photo, made small enough to keep on the device and in backups (about 30 KB). */
async function shrinkPhoto(file, max = 360) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas');
    cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && (sheet || rsheet || csheet || ysheet || psheet)) { dismissSheet(); return; }
  if (!sheet) return;
  if (ev.target.matches('input')) { if (ev.key === 'Enter' && ev.target.dataset.field === 'memo') ev.target.blur(); return; }
  const map = { '*': '×', x: '×', '/': '÷', '-': '−', '+': '+', '.': '.', '=': '=' };
  if (/^[0-9]$/.test(ev.key)) pressKey(ev.key);
  else if (map[ev.key]) pressKey(map[ev.key]);
  else if (ev.key === 'Backspace') pressKey('del');
  else if (ev.key === 'Enter') once(saveSheet);
});

// Most visits are to record something, so the app starts on the record sheet (Settings can turn this off):
// on launch, and when it comes back after a few minutes away, the way iPhone resumes a web app.
const AWAY_MS = 3 * 60 * 1000;
let hiddenAt = 0;
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (sheet || rsheet || csheet || ysheet || psheet) return;
  await postRecurring(); // and refresh "today": it may be past midnight
  const record = startOnRecord() && state.entries.length > 0 && hiddenAt > 0 && Date.now() - hiddenAt >= AWAY_MS;
  if (record) { state.tab = 'today'; state.settingsView = 'main'; state.homeView = 'main'; }
  render();
  if (record && !(sheet || rsheet || csheet || ysheet || psheet)) openSheet(null);
});

// ---------- first run ----------
// Three short steps for someone opening the app for the first time: what it is for,
// one monthly amount, and where recurring payments go. Never shown once there are records.
let welcome = null; // { step: 1..3, amountText }
const needsWelcome = () => !state.settings.welcomed && !state.entries.length;

function welcomeMarkup() {
  const dots = [1, 2, 3].map((n) => `<i class="${n === welcome.step ? 'on' : ''}"></i>`).join('');
  const head = `<div class="wl-top"><span class="wl-dots" aria-label="${welcome.step} / 3">${dots}</span><button class="text-btn" data-action="wl-done">${L('スキップ', 'Skip')}</button></div>`;
  if (welcome.step === 1) return `${head}
    <div class="wl-body">
      <img class="wl-icon" src="icons/icon-180.png" alt="">
      <h1>${L('Money Atlas へようこそ', 'Welcome to Money Atlas')}</h1>
      <p>${L('使ったお金を記録して、ムダを減らし、自分を育てることにお金を回すための家計簿です。', 'A spending log that helps you cut waste and put more of your money into growing yourself.')}</p>
      <p class="wl-k">${L('記録するときに、3つから選びます', 'Each record gets one of three tags')}</p>
      <div class="wl-tags">
        <div><b class="tag-need">NEED</b><span>${TAG_HINT.need}</span></div>
        <div><b class="tag-grow">GROW</b><span>${TAG_HINT.grow}</span></div>
        <div><b class="tag-waste">WASTE</b><span>${TAG_HINT.waste}</span></div>
      </div>
      <p>${L('ホームには、自分で選んで使ったお金のうち GROW がどれだけかが出ます。この割合を少しずつ増やしていくのが目標です。', 'Home shows how much of the money you choose to spend goes to GROW. The goal is to raise that share, little by little.')}</p>
    </div>
    <div class="wl-foot"><button class="btn primary block" data-action="wl-next">${L('次へ', 'Next')}</button></div>`;
  if (welcome.step === 2) return `${head}
    <div class="wl-body">
      <h1>${L('1か月に使うお金は？', 'How much do you spend a month?')}</h1>
      <p>${L('食費や日用品など、ふだんの出費に使う金額です。家賃やサブスクは入れません。', 'For everyday things like food and daily needs. Leave out rent and subscriptions.')}</p>
      <label class="wl-amount"><span class="yen">¥</span><input id="wl-amount" inputmode="numeric" data-wfield="amountText" value="${welcome.amountText ? num(Number(welcome.amountText)) : ''}" placeholder="50,000" aria-label="${L('1か月に使うお金', 'To spend each month')}"></label>
      <p class="note">${L('この金額から、今日あといくら使えるかを毎日出します。あとで設定の「いつもの予算」で変えたり、カテゴリごとに分けたりできます。', 'Each day, this works out how much you have left for today. You can change it, or split it by category, later in Settings → Monthly budget.')}</p>
    </div>
    <div class="wl-foot">
      <button class="btn primary block" data-action="wl-next">${L('次へ', 'Next')}</button>
      <button class="text-btn wl-later" data-action="wl-skip-budget">${L('あとで決める', 'Decide later')}</button>
    </div>`;
  return `${head}
    <div class="wl-body">
      <h1>${L('家賃やサブスクは？', 'Rent or subscriptions?')}</h1>
      <p>${L('「予算」タブに登録しておくと、支払日に自動で記録されます。サブスクは、更新の前にホームでお知らせすることもできます。続けるか見直すきっかけになります。', 'Add them in the Budget tab and they’re recorded on the day they’re paid. Home can also remind you before a subscription renews — a good moment to ask if it’s worth keeping.')}</p>
      <p class="note">${L('使い方は、いつでも設定の「使い方」で見られます。', 'You can always find “How it works” in Settings.')}</p>
    </div>
    <div class="wl-foot">
      <button class="btn primary block" data-action="wl-recurring">${L('定期に登録する', 'Add in Budget')}</button>
      <button class="text-btn wl-later" data-action="wl-done">${L('あとで（記録をはじめる）', 'Later — start recording')}</button>
    </div>`;
}

function showWelcome() {
  let el = $('#welcome');
  if (!welcome) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'welcome'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', L('はじめに', 'Getting started'));
    document.body.append(el);
  }
  el.innerHTML = welcomeMarkup();
  el.scrollTop = 0;
}

async function saveWelcomeBudget() {
  const v = Number(welcome.amountText || 0);
  if (v > 0) {
    state.budget.simple = v; state.budget.by = 'total';
    state.budget.startMonth ??= monthOf(new Date());
    await saveBudget();
  }
}

async function finishWelcome(then) {
  welcome = null; showWelcome();
  state.settings.welcomed = true; await saveSettings();
  if (then === 'recurring') { state.tab = 'recurring'; state.settingsView = 'main'; render(); scrollTo(0, 0); return; }
  state.tab = 'today'; render();
  if (then === 'record') openSheet(null);
}

document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('#welcome [data-action]');
  if (!el || !welcome) return;
  const a = el.dataset.action;
  if (a === 'wl-next') { if (welcome.step === 2) await saveWelcomeBudget(); welcome.step += 1; showWelcome(); }
  else if (a === 'wl-skip-budget') { welcome.amountText = ''; welcome.step = 3; showWelcome(); }
  else if (a === 'wl-recurring') await finishWelcome('recurring');
  else if (a === 'wl-done') await finishWelcome(welcome.step === 3 ? 'record' : 'home');
});
document.addEventListener('input', (ev) => {
  if (ev.target.dataset?.wfield !== 'amountText' || !welcome) return;
  welcome.amountText = ev.target.value.replace(/[^0-9]/g, '');
});
document.addEventListener('change', (ev) => {
  if (ev.target.dataset?.wfield !== 'amountText' || !welcome) return;
  ev.target.value = welcome.amountText ? num(Number(welcome.amountText)) : '';
});

// ---------- boot ----------
(async () => {
  await load();
  applyTheme();
  applyLang();
  render();
  if (needsWelcome()) { welcome = { step: 1, amountText: '' }; showWelcome(); }
  else if (startOnRecord() && state.entries.length > 0) openSheet(null);
  db.persist();
  setTimeout(offerDuplicateCleanup, 400);
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
    // When a newer version takes over, reload once so the new screens show right away
    // (not on the first install, and never while a sheet is open).
    const updating = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!updating || reloaded || sheet || rsheet || csheet) return;
      reloaded = true;
      location.reload();
    });
    navigator.serviceWorker.register('sw.js').then((reg) => reg.update()).catch(() => {});
  }
})();
