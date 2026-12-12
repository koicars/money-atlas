// Money Atlas — app shell and screens. Plain JS modules, no framework.
import * as db from './db.js';
import { STARTER_CATEGORIES, FIXED_CATEGORIES, BUILTIN_ORDER, DEFAULT_ICONS, FALLBACK_ICON, SCHEMA_VERSION } from './model.js';
import { decodeExpenseBook, importExpenseBook } from './import/expensebook.js';
import { monthOf, isoDate, addMonths, budgetFor, carryInto, spentByCategory, todaySummary, tagTotals, growShare } from './budget.js';
import { postDue, upcoming, suggest, monthly, daysUntil, toICS, advance } from './recurring.js';
import { monthlySeries, paceSeries, categorySeries, breakdown } from './charts.js';
import { ICON_KEYS, ICON_GROUPS, DEFAULT_ICON_KEYS, iconSvg } from './icons.js';
import { favourites, combos, byAmount, yearReview } from './quick.js';
import { press, toYen, isCalculation } from './calc.js';

const VERSION = '0.17.0';
const KIND_LABEL = { fixed: '固定費', subscription: 'サブスク', savings: '先取り貯蓄' };
const TAG_LABEL = { need: 'NEED', grow: 'GROW', waste: 'WASTE' };
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

const state = {
  entries: [],        // newest first
  categories: [],
  recurring: [],
  budget: { standard: {}, overrides: {}, startMonth: null },
  settings: { theme: 'auto', lastBackup: null, dismissed: [], startOnRecord: true },
  tab: 'today',
  reportMonth: monthOf(new Date()),
  reportCat: null,
  settingsView: 'main',   // 'main' | 'budget'
  homeView: 'main',       // 'main' | 'records'
  recMonth: monthOf(new Date()),
  recQuery: '',
  budgetMode: 'standard', // 'standard' | 'month'
  budgetMonth: monthOf(new Date()),
};

// ---------- helpers ----------
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const yen = (n) => (n < 0 ? '−' : '') + '¥' + Math.abs(n).toLocaleString('ja-JP');
const num = (n) => Math.abs(n).toLocaleString('ja-JP');
/** For small tiles: a million yen or more as 万 (¥123.5万), so the figure stays whole. */
const yenShort = (n) => (Math.abs(n) >= 1e6 ? `${n < 0 ? '−' : ''}¥${(Math.abs(n) / 1e4).toFixed(Math.abs(n) >= 1e7 ? 0 : 1)}万` : yen(n));
const today = () => isoDate(new Date());
const catById = (id) => state.categories.find((c) => c.id === id);
const catName = (id) => catById(id)?.name ?? id;
const catIcon = (id) => catById(id)?.icon ?? FALLBACK_ICON;
const ico = (id) => `<span class="cat-icon" aria-hidden="true">${iconSvg(catIcon(id), 17)}</span>`;
const startOnRecord = () => state.settings.startOnRecord !== false;
const newId = () => 'e-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function dateLabel(iso) {
  const d = new Date(iso + 'T00:00:00');
  const t = today();
  if (iso === t) return '今日';
  if (iso === isoDate(new Date(Date.now() - 864e5))) return '昨日';
  const sameYear = iso.slice(0, 4) === t.slice(0, 4);
  return `${sameYear ? '' : d.getFullYear() + '年'}${d.getMonth() + 1}月${d.getDate()}日`;
}
function monthLabel(m) { const [y, mm] = m.split('-'); return `${y}年${Number(mm)}月`; }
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
  const [entries, categories, recurring, budget, settings] = await Promise.all([
    db.getAll('entries'), db.getAll('categories'), db.getAll('recurring'), db.getKV('budget'), db.getKV('settings'),
  ]);
  state.entries = entries;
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

// ---------- screens ----------
function viewToday() {
  if (state.homeView === 'records') return viewRecords();
  const t = today();
  const s = todaySummary({ budget: state.budget, categories: state.categories, entries: state.entries, today: t });
  // The page opens on two numbers, then the records.
  // Left, the point of the app: how much of the money spent by choice goes to growing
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
  let growBody = `<span class="t-sub">${oldest ? `記録が2週間分たまると出ます（あと${WAIT_DAYS - daysIn}日）` : '記録がたまると出ます'}</span>`;
  let growLabel = 'まだなし';
  if (g.share !== null && daysIn >= WAIT_DAYS) {
    const now = parts(g);
    const diff = before.share !== null ? (g.share - before.share) * 100 : null;
    const change = diff === null ? '' : `<span class="t-change ${diff >= 0 ? 'up' : 'down'}">1年前より ${diff >= 0 ? '+' : '−'}${Math.abs(diff).toFixed(1)}pt</span>`;
    const rows = before.share !== null
      ? `<span class="mix-row"><span class="mix-k">直近1年</span>${now.bar}</span><span class="mix-row"><span class="mix-k">1年前</span>${parts(before).bar}</span>`
      : `<span class="mix-row">${now.bar}</span>`;
    growBody = `
      <span class="t-line"><span class="t-value grow">${pct(g.share)}<span class="u">%</span></span>${change}</span>
      <span class="mix" aria-hidden="true">${rows}</span>
      <span class="mix-legend" aria-hidden="true"><span><i class="dot seg-grow"></i>GROW ${pct(g.share)}%</span><span><i class="dot seg-need"></i>NEED ${pct(now.need)}%</span><span><i class="dot seg-waste"></i>WASTE ${pct(g.wasteShare)}%</span></span>`;
    growLabel = `自己投資 ${pct(g.share)}%、必要 ${pct(now.need)}%、無駄 ${pct(g.wasteShare)}%${diff === null ? '' : `、1年前より ${diff >= 0 ? 'プラス' : 'マイナス'}${Math.abs(diff).toFixed(1)}ポイント`}`;
  }
  const grow = `
    <button class="home-tile wide" data-action="tab" data-tab="report" aria-label="直近1年の使い方。${growLabel}。Insights を開く">
      <span class="t-head"><span class="t-label">自己投資の割合</span>${before.share === null && daysIn >= WAIT_DAYS ? '<span class="t-sub">直近1年</span>' : ''}</span>
      ${growBody}
    </button>`;
  // Below, today's allowance: the number on the left, the month on the right.
  const allowance = s.budget > 0 ? `
    <div class="home-tile wide row-tile">
      <span class="t-main">
        <span class="t-label">今日使える</span>
        <span class="t-value${s.today < 0 ? ' negative' : ''}"><span class="u">${s.today < 0 ? '−' : ''}¥</span>${num(s.today)}</span>
      </span>
      <span class="t-side">
        <span class="t-sub">今月の残り ${yenShort(s.left)}</span>
        <span class="t-sub">あと${s.daysLeft}日</span>
      </span>
    </div>`
    : `
    <button class="home-tile wide row-tile" data-action="open-budget">
      <span class="t-main">
        <span class="t-label">今日使える</span>
        <span class="t-value">—</span>
      </span>
      <span class="t-side">
        <span class="t-sub">予算を決めると出ます</span>
        <span class="t-sub link">予算を設定する</span>
      </span>
    </button>`;

  const list = state.entries.length ? recentByDay() : '<section class="group"><div class="empty">まだ記録がありません。下の ＋ から記録できます。</div></section>';
  // The one time the app speaks up: money is about to leave on its own.
  const soon = upcoming(state.recurring, t);
  const renewal = soon.length ? `
    <section class="group renewal">
      <button class="row plain entry-row" data-action="tab" data-tab="recurring">
        <span class="tile-icon brand" aria-hidden="true">${iconSvg('repeat', 18)}</span>
        <span class="main stack"><span class="title">${esc(soon[0].name)}</span><span class="sub soon">${soon[0].days === 0 ? '今日更新' : `あと${soon[0].days}日で更新`}${soon.length > 1 ? ` · ほか${soon.length - 1}件` : ''}</span></span>
        <span class="amount">${yen(soon[0].amount)}</span>
        <span class="chev" aria-hidden="true">${ICON.right}</span>
      </button>
    </section>` : '';
  const more = state.entries.length ? `
    <section class="group" style="margin-top:12px">
      <button class="row plain" data-action="home-view" data-view="records">
        <span class="main"><span class="title">すべての記録</span><span class="sub">月ごとに見る・探す</span></span>
        <span class="chev" aria-hidden="true">${ICON.right}</span>
      </button>
    </section>` : '';
  return `
    <div class="topbar"></div>
    <h1 class="large-title">Home</h1>
    ${installHint()}
    <div class="home-tiles">${grow}${allowance}</div>
    ${renewal}
    ${state.entries.length ? `<div class="section-head"><span>最近の記録</span><button class="link-btn with-icon" data-action="home-view" data-view="records">${ICON.search}すべて・検索</button></div>` : ''}
    ${list}
    ${more}`;
}

/**
 * In Safari itself (not added to the Home Screen) the browser may clear the data of a site
 * that has not been opened for a while. Say so once, until it is closed.
 */
function installHint() {
  if (navigator.standalone !== false || state.settings.installHintClosed) return '';
  return `
    <section class="hint-card" aria-label="ホーム画面に追加">
      <div class="hint-text">
        <span class="hint-title">ホーム画面に追加しましょう</span>
        <span>Safari のままだと、しばらく開かないうちにデータが消えることがあります。共有ボタンから「ホーム画面に追加」を選ぶと、アプリとして使え、データも消えにくくなります。</span>
      </div>
      <button class="icon-btn" data-action="install-hint-close" aria-label="閉じる">${ICON.close}</button>
    </section>`;
}

/** Every record: one month at a time, or everything that matches a search. */
function viewRecords() {
  return `
    <div class="topbar" style="justify-content:flex-start"><button class="text-back" data-action="home-view" data-view="main">${ICON.left}Home</button></div>
    <h1 class="large-title">すべての記録</h1>
    <label class="search-field">${ICON.search}<input type="search" id="rec-q" data-rec-query enterkeyhint="search" autocomplete="off" placeholder="内容・カテゴリ・金額で探す" value="${esc(state.recQuery)}" aria-label="記録を探す"></label>
    <div id="rec-body">${recordsBody()}</div>`;
}

function recordsBody() {
  const q = state.recQuery.trim().toLowerCase();
  if (q) {
    const digits = q.replace(/[¥￥,円\s]/g, '');
    const byAmount = /^\d+$/.test(digits);
    const hits = state.entries.filter((e) => (e.memo ?? '').toLowerCase().includes(q) || catName(e.categoryId).toLowerCase().includes(q) || (byAmount && String(e.amount).includes(digits)));
    const shown = hits.slice(0, 200);
    return `
      <div class="section-head"><span>${hits.length.toLocaleString('ja-JP')} 件${hits.length > shown.length ? '（新しい200件を表示）' : ''}</span><span>${yen(hits.reduce((s, e) => s + e.amount, 0))}</span></div>
      ${shown.length ? dayGroups(shown) : '<section class="group"><div class="empty">見つかりませんでした。</div></section>'}`;
  }
  const m = state.recMonth;
  const items = state.entries.filter((e) => e.date.startsWith(m));
  const first = state.entries.length ? monthOf(new Date(state.entries[state.entries.length - 1].date + 'T00:00:00')) : m;
  return `
    <section class="group pad" style="margin-top:12px">
      <div class="month-nav">
        <button class="icon-btn" data-action="rec-month" data-step="-1" aria-label="前の月" ${m <= first ? 'disabled' : ''}>${ICON.left}</button>
        <span class="label">${monthLabel(m)}</span>
        <button class="icon-btn" data-action="rec-month" data-step="1" aria-label="次の月" ${m >= monthOf(new Date()) ? 'disabled' : ''}>${ICON.right}</button>
      </div>
      <div class="rec-total"><span>${items.length.toLocaleString('ja-JP')} 件</span><span>${yen(items.reduce((s, e) => s + e.amount, 0))}</span></div>
    </section>
    ${items.length ? dayGroups(items) : '<section class="group" style="margin-top:12px"><div class="empty">この月の記録はありません。</div></section>'}`;
}

/** The latest ~40 records, one group per day (the day's last record is never cut off). */
function recentByDay() {
  const days = [];
  for (const e of state.entries) {
    const last = days[days.length - 1];
    if (last?.date === e.date) last.items.push(e);
    else if (state.entries.indexOf(e) >= 40) break;
    else days.push({ date: e.date, items: [e] });
  }
  return dayGroups(days.flatMap((d) => d.items));
}

/** Records (newest first) under one heading per day, with the day's total. */
function dayGroups(items) {
  const days = [];
  for (const e of items) {
    const last = days[days.length - 1];
    if (last?.date === e.date) last.items.push(e); else days.push({ date: e.date, items: [e] });
  }
  return days.map((d) => `
    <div class="section-head day-head"><span>${d.date === today() ? 'Today' : shortDate(d.date)}</span><span>${yen(d.items.reduce((s, e) => s + e.amount, 0))}</span></div>
    <section class="group">${d.items.map(entryRow).join('')}</section>`).join('');
}

/** Date for list rows: "Sunday, 29" this month; "Fri, Oct 31" (plus the year for older years) otherwise. */
const WD_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function shortDate(iso) {
  const t = today();
  const d = new Date(iso + 'T00:00:00');
  if (iso.slice(0, 7) === t.slice(0, 7)) return `${WD_EN[d.getDay()]}, ${d.getDate()}`;
  return `${WD_EN[d.getDay()].slice(0, 3)}, ${MON_EN[d.getMonth()]} ${d.getDate()}${iso.slice(0, 4) === t.slice(0, 4) ? '' : ` ’${iso.slice(2, 4)}`}`;
}

function entryRow(e) {
  const name = catName(e.categoryId);
  // The icon tile carries the tag: NEED is the usual case, so only GROW and WASTE are coloured.
  const tag = e.tag === 'grow' || e.tag === 'waste' ? e.tag : '';
  return `<button class="row entry-row" data-action="edit" data-id="${esc(e.id)}">
    <span class="tile-icon${tag ? ' ' + tag : ''}" ${tag ? `role="img" aria-label="${TAG_LABEL[tag]}"` : 'aria-hidden="true"'}>${iconSvg(catIcon(e.categoryId), 18)}</span>
    <span class="main stack"><span class="title">${esc(e.memo || name)}</span>${e.memo ? `<span class="sub">${esc(name)}</span>` : ''}</span>
    <span class="amount">${yen(e.amount)}</span>
  </button>`;
}

/** How everyday spending is budgeted: 'total' (one amount) or 'category'. Older data decides by what is filled in. */
function budgetBy() {
  return state.budget.by ?? (state.categories.some((c) => c.kind === 'variable' && !c.archived && state.budget.standard[c.id] > 0) ? 'category' : 'total');
}
const CAT_KIND_LABEL = { variable: 'ふだん', sinking: 'ためて使う', fixed: '決まった支払い' };

/** Monthly budget totals for Settings: everyday, sinking funds, recurring (planned), and all together. */
function budgetTotals(month = null) {
  const live = state.categories.filter((c) => !c.archived);
  const amount = (c) => (month ? budgetFor(state.budget, c.id, month) : state.budget.standard[c.id] ?? 0);
  const std = (kind) => live.filter((c) => c.kind === kind).reduce((s, c) => s + amount(c), 0);
  const fixed = live.filter((c) => c.kind === 'fixed')
    .reduce((s, c) => s + state.recurring.filter((r) => r.active && r.categoryId === c.id && r.kind !== 'savings').reduce((a, r) => a + monthly(r), 0), 0);
  const variable = budgetBy() === 'total' ? state.budget.simple ?? 0 : std('variable'), sinking = std('sinking');
  return { variable, sinking, fixed, total: variable + sinking + fixed };
}
function budgetSummary(month = null) {
  const t = budgetTotals(month);
  return `
    <div class="hero-label">${month ? `${monthLabel(month)}の予算` : '1か月の予算'}</div>
    <div class="hero-amount" style="font-size:36px;margin:2px 0 8px"><span class="yen">¥</span>${num(t.total)}</div>
    <div class="legend"><span>${CAT_KIND_LABEL.variable}<b>${yen(t.variable)}</b></span><span>${CAT_KIND_LABEL.sinking}<b>${yen(t.sinking)}</b></span><span>${CAT_KIND_LABEL.fixed}<b>${yen(t.fixed)}</b></span></div>`;
}

/** Data lives only on this device: nudge (quietly) when the last backup is over 30 days old. */
function needsBackup() {
  if (state.entries.length < 10) return false;
  const last = new Date(state.settings.lastBackup ?? state.settings.since ?? Date.now()).getTime();
  return Date.now() - last > 30 * 864e5;
}

// ---------- charts ----------
const manYen = (n) => (n >= 10000 ? `¥${Math.round(n / 10000).toLocaleString('ja-JP')}万` : yen(n));
function niceMax(v) {
  if (v <= 0) return 10000;
  const step = 10 ** Math.floor(Math.log10(v));
  for (const k of [1, 2, 2.5, 5, 10]) if (k * step >= v) return k * step;
  return 10 * step;
}

function paceChart(p, month) {
  if (!p.variableBudget && !p.fixed) {
    return '<p class="note" style="padding:4px 0 0">毎月の予算を設定すると、今月のペースが出ます。</p>';
  }
  const W = 334, H = 200, top = 14, maxY = niceMax(Math.max(p.total, p.actual) * 1.05);
  const x = (d) => ((d - 1) / Math.max(1, p.days - 1)) * W;
  const y = (v) => H - (v / maxY) * (H - top);
  const ticks = [maxY / 2, maxY];
  let path = '';
  if (p.points.length) {
    path = `M 0 ${y(0).toFixed(1)} L 0 ${y(p.fixed).toFixed(1)}`;
    let last = p.fixed;
    for (const pt of p.points) { path += ` L ${x(pt.day).toFixed(1)} ${y(last).toFixed(1)} L ${x(pt.day).toFixed(1)} ${y(pt.value).toFixed(1)}`; last = pt.value; }
  }
  const cur = p.points.length && p.lastDay < p.days;
  const xd = p.lastDay ? x(p.lastDay) : 0;
  const labelRight = xd > W * 0.6;
  const diff = Math.round(p.pace - p.actual);
  const status = !p.points.length ? '' : diff >= 0
    ? `<span class="pace-status good">予算のペースより ${yen(diff)} 少なめ</span>`
    : `<span class="pace-status over">予算のペースより ${yen(-diff)} 多め</span>`;
  return `
    <div class="chart-head"><span class="chart-value">${yen(p.actual)}</span><span class="chart-sub">${cur ? `${p.lastDay}日まで` : `予算 ${yen(p.total)}`}</span></div>
    ${status}
    <svg class="chart" viewBox="0 0 ${W} ${H + 20}" role="img" aria-label="${esc(`${monthLabel(month)}の累計支出は固定費を含めて${p.actual}円。予算のペースでは${Math.round(p.pace)}円、予算は${p.total}円`)}">
      ${p.fixed ? `<rect x="0" y="${y(p.fixed).toFixed(1)}" width="${W}" height="${(H - y(p.fixed)).toFixed(1)}" class="fixed-band"></rect>
      <text x="6" y="${(y(p.fixed) + 14).toFixed(1)}" class="t-fixed">固定費 ${yen(p.fixed)}</text>` : ''}
      ${ticks.map((v) => `<line x1="0" x2="${W}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="grid"></line><text x="${W}" y="${(y(v) - 4).toFixed(1)}" text-anchor="end" class="t-axis">${manYen(v)}</text>`).join('')}
      <line x1="0" x2="${W}" y1="${H}" y2="${H}" class="axis"></line>
      <line x1="0" y1="${y(p.fixed).toFixed(1)}" x2="${W}" y2="${y(p.total).toFixed(1)}" class="pace-line"></line>
      ${cur ? `<line x1="${xd.toFixed(1)}" x2="${xd.toFixed(1)}" y1="${top}" y2="${H}" class="today-line"></line>` : ''}
      ${path ? `<path d="${path}" class="actual-line"></path>` : ''}
      ${p.points.length ? `<circle cx="${xd.toFixed(1)}" cy="${y(p.actual).toFixed(1)}" r="5" class="actual-dot"></circle>` : ''}
      ${p.points.length ? `<text x="${(labelRight ? xd - 8 : xd + 8).toFixed(1)}" y="${(y(p.actual) + 18).toFixed(1)}" text-anchor="${labelRight ? 'end' : 'start'}" class="t-strong">${cur ? '今日 ' : ''}${yen(p.actual)}</text>` : ''}
      <text x="0" y="${H + 16}" class="t-axis">1日</text>
      <text x="${x(15).toFixed(1)}" y="${H + 16}" text-anchor="middle" class="t-axis">15日</text>
      <text x="${W}" y="${H + 16}" text-anchor="end" class="t-axis">${p.days}日</text>
    </svg>
    <div class="chart-legend"><span><i class="swatch line-actual"></i>実際</span><span><i class="swatch line-pace"></i>予算のペース</span></div>`;
}

function trendChart(series, selected) {
  const max = niceMax(Math.max(...series.map((r) => r.total)));
  const cols = series.map((r) => {
    const parts = [['need', r.need + r.none], ['grow', r.grow], ['waste', r.waste]].filter(([, v]) => v > 0);
    const topKey = parts.length ? parts[parts.length - 1][0] : '';
    const segs = parts.map(([k, v]) => `<span class="seg-${k}${k === topKey ? ' top' : ''}" style="height:${Math.max(2, (v / max) * 100).toFixed(2)}%"></span>`).join('');
    const m = Number(r.month.slice(5));
    return `<button class="trend-col${r.month === selected ? ' on' : ''}" data-action="month-pick" data-month="${r.month}" aria-label="${m}月 ${yen(r.total)}">
      <span class="stack">${segs}</span><span class="m">${m}</span></button>`;
  }).join('');
  return `
    <div class="trend" role="group" aria-label="直近12か月の支出（タップでその月を表示）">
      <span class="trend-grid" style="top:calc((100% - 18px) / 2)"><i>${manYen(max / 2)}</i></span>
      <span class="trend-grid" style="top:0"><i>${manYen(max)}</i></span>
      ${cols}
    </div>
    <div class="chart-legend"><span><i class="swatch seg-need"></i>NEED</span><span><i class="swatch seg-grow"></i>GROW</span><span><i class="swatch seg-waste"></i>WASTE</span></div>`;
}

function categoryTrendChart(series, cat) {
  const max = niceMax(Math.max(1, ...series.map((r) => r.amount)));
  // Average over the months since recording began, not over empty months before it.
  const first = state.entries.at(-1)?.date.slice(0, 7) ?? '';
  const counted = series.filter((r) => r.month >= first);
  const avg = Math.round(counted.reduce((s, r) => s + r.amount, 0) / Math.max(1, counted.length));
  const last = series.length - 1;
  return `
    <div class="chart-head"><span class="chart-value">${yen(avg)}</span><span class="chart-sub">月平均 · ${esc(cat.name)}</span></div>
    <div class="cat-trend" role="img" aria-label="${esc(`${cat.name}の直近12か月。月平均${avg}円`)}">
      <span class="avg-line" style="bottom:${((avg / max) * 100).toFixed(2)}%"><i>平均</i></span>
      ${series.map((r, i) => `<span class="bar${i === last ? ' now' : ''}" style="height:${Math.max(r.amount ? 2 : 0, (r.amount / max) * 100).toFixed(2)}%" title="${Number(r.month.slice(5))}月 ${yen(r.amount)}"></span>`).join('')}
    </div>
    <div class="cat-trend-labels">${series.map((r) => `<span>${Number(r.month.slice(5))}</span>`).join('')}</div>`;
}

function viewReport() {
  if (!state.entries.length) {
    return `
    <div class="topbar"></div>
    <h1 class="large-title">Insights</h1>
    <section class="group"><div class="empty">記録がたまると、ここに月ごとの使い方や、自己投資（GROW）とムダ（WASTE）の移り変わりが出ます。<br>まずは下の ＋ から記録してみてください。</div></section>`;
  }
  const m = state.reportMonth;
  const t = tagTotals(state.entries, m);
  const pct = (v) => (t.total ? (v / t.total) * 100 : 0).toFixed(1);

  const pace = paceSeries({ entries: state.entries, categories: state.categories, budget: state.budget, recurring: state.recurring, month: m, today: today() });
  const trend = monthlySeries(state.entries, m, 12);

  const rows = breakdown(state.entries, state.categories, state.budget, m);
  const maxAmount = Math.max(1, ...rows.map((r) => r.amount));
  const pickable = rows.filter((r) => r.amount > 0);
  if (!state.reportCat || !catById(state.reportCat)) state.reportCat = (pickable.find((r) => r.category.kind !== 'fixed') ?? pickable[0])?.category.id ?? 'food';
  const catRows = rows.map((r) => {
    const c = r.category;
    const note = c.kind === 'fixed' ? CAT_KIND_LABEL.fixed : c.kind === 'sinking' ? (r.limit ? `ためた分の残り ${yen(r.limit - r.amount)}` : CAT_KIND_LABEL.sinking) : (r.limit ? `予算 ${yen(r.limit)}` : '');
    return `<button class="row plain share-row${c.id === state.reportCat ? ' on' : ''}" data-action="cat-pick" data-cat="${esc(c.id)}">
      <span class="main"><span class="title">${ico(c.id)}${esc(c.name)}</span><span class="sub${r.over ? ' tag-waste' : ''}">${note}</span></span>
      <span class="share">${Math.round(r.share * 100)}%</span><span class="amount">${yen(r.amount)}</span>
      <span class="share-bar" aria-hidden="true"><span class="${c.kind === 'fixed' ? 'fixed' : r.over ? 'over' : ''}" style="width:${((r.amount / maxAmount) * 100).toFixed(1)}%"></span></span>
    </button>`;
  }).join('');

  const chipCats = state.categories.filter((c) => !c.archived && state.entries.some((e) => e.categoryId === c.id && e.date >= addMonths(m, -11) && e.date.slice(0, 7) <= m));
  const reportCat = catById(state.reportCat);
  const chips = chipCats.map((c) => `<button class="chip" data-action="cat-pick" data-cat="${esc(c.id)}" aria-pressed="${c.id === state.reportCat}">${iconSvg(c.icon, 16)}${esc(c.name)}</button>`).join('');

  const thisYear = Number(m.slice(0, 4));
  const years = [];
  for (let y = thisYear - 5; y <= thisYear; y++) years.push({ y, ...tagTotals(state.entries, String(y)) });
  const max = Math.max(1, ...years.map((y) => Math.max(y.grow, y.waste)));
  const bars = years.map((y) => `<div class="col"><span class="seg-grow" style="height:${(y.grow / max) * 100}%"></span><span class="seg-waste" style="height:${(y.waste / max) * 100}%"></span></div>`).join('');
  const yearAria = years.map((y) => `${y.y}年 GROW ${num(y.grow)}円 WASTE ${num(y.waste)}円`).join('、');

  return `
    <div class="topbar"></div>
    <h1 class="large-title">Insights</h1>
    <section class="group pad">
      <div class="month-nav">
        <button class="icon-btn" data-action="month" data-step="-1" aria-label="前の月">${ICON.left}</button>
        <span class="label">${monthLabel(m)}</span>
        <button class="icon-btn" data-action="month" data-step="1" aria-label="次の月" ${m >= monthOf(new Date()) ? 'disabled' : ''}>${ICON.right}</button>
      </div>
      <div class="hero-amount" style="font-size:36px;margin:8px 0 0">${yen(t.total)}</div>
      <div class="stack-bar" role="img" aria-label="NEED ${pct(t.need)}%、GROW ${pct(t.grow)}%、WASTE ${pct(t.waste)}%">
        <span class="seg-need" style="width:${pct(t.need)}%"></span><span class="seg-grow" style="width:${pct(t.grow)}%"></span><span class="seg-waste" style="width:${pct(t.waste)}%"></span>
      </div>
      <div class="legend">
        <span><i class="dot seg-need"></i>NEED<b>${yen(t.need)}</b></span>
        <span><i class="dot seg-grow"></i>GROW<b>${yen(t.grow)}</b></span>
        <span><i class="dot seg-waste"></i>WASTE<b>${yen(t.waste)}</b></span>
      </div>
    </section>

    <div class="section-head"><span>${m === monthOf(new Date()) ? '今月のペース' : `${Number(m.slice(5))}月のペース`}</span><span>固定費は月初に計上</span></div>
    <section class="group pad">${paceChart(pace, m)}</section>

    <div class="section-head"><span>月ごとの推移</span><span>タップで月を切り替え</span></div>
    <section class="group pad">${trendChart(trend, m)}</section>

    <div class="section-head"><span>カテゴリの内訳</span></div>
    <section class="group">${catRows || '<div class="empty">この月の記録はありません。</div>'}</section>

    ${reportCat ? `<div class="section-head"><span>カテゴリの推移</span><span>直近12か月</span></div>
    <div class="chips" style="padding-top:0;padding-bottom:8px">${chips}</div>
    <section class="group pad">${categoryTrendChart(categorySeries(state.entries, reportCat.id, m, 12), reportCat)}</section>` : ''}

    <div class="section-head"><span>GROW と WASTE（年ごと）</span></div>
    <section class="group pad">
      <div class="years" role="img" aria-label="${esc(yearAria)}">${bars}</div>
      <div class="year-labels">${years.map((y) => `<span>${y.y}</span>`).join('')}</div>
    </section>
    <section class="group" style="margin-top:12px">
      <button class="row plain" data-action="year-review" data-year="${thisYear}">
        <span class="main"><span class="title">${thisYear}年の足あと</span><span class="sub">1年のまとめ</span></span>
        <span class="chev" aria-hidden="true">${ICON.right}</span>
      </button>
    </section>`;
}

/** Recurring payments planned per month for a fixed category (savings are not spending). */
const plannedFor = (id) => state.recurring.filter((r) => r.active && r.categoryId === id && r.kind !== 'savings').reduce((s, r) => s + monthly(r), 0);

function viewBudget() {
  const month = state.budgetMode === 'month' ? state.budgetMonth : null;
  return month ? viewBudgetMonth(month) : viewBudgetStandard();
}

function viewBudgetStandard() {
  const by = budgetBy();
  const live = state.categories.filter((c) => !c.archived);
  const ofKind = (k) => live.filter((c) => c.kind === k);
  const chev = `<span class="chev" aria-hidden="true">${ICON.right}</span>`;
  const nameBtn = (c, extra = '') => `<button class="cat-name" data-action="c-edit" data-id="${esc(c.id)}" aria-label="${esc(c.name)}を編集">${ico(c.id)}<span class="title">${esc(c.name)}</span>${extra}</button>`;
  const input = (c) => `<span style="color:var(--ink-soft)">¥</span><input class="budget-input" id="b-${esc(c.id)}" inputmode="numeric" data-budget="${esc(c.id)}" value="${state.budget.standard[c.id] ? num(state.budget.standard[c.id]) : ''}" placeholder="0" aria-label="${esc(c.name)}の毎月の予算">`;
  // With one overall amount, everyday categories are only names to tap (to rename or change the icon).
  const everyday = ofKind('variable').map((c) => by === 'total'
    ? `<button class="row plain" data-action="c-edit" data-id="${esc(c.id)}" aria-label="${esc(c.name)}を編集">${ico(c.id)}<span class="main"><span class="title">${esc(c.name)}</span></span>${chev}</button>`
    : `<div class="row plain">${nameBtn(c)}${input(c)}</div>`).join('');
  const sinking = ofKind('sinking').map((c) => `<div class="row plain">${nameBtn(c)}${input(c)}</div>`).join('');
  const fixed = ofKind('fixed').map((c) => `<div class="row plain">${nameBtn(c)}<span class="fixed-amount">${plannedFor(c.id) ? yen(plannedFor(c.id)) : '<span class="faint">なし</span>'}</span></div>`).join('');
  const hidden = state.categories.filter((c) => c.archived).map((c) => `<div class="row plain">${nameBtn(c, '<span class="sub">タップして戻す</span>')}</div>`).join('');
  return `
    <div class="topbar" style="justify-content:flex-start"><button class="text-back" data-action="settings-view" data-view="main">${ICON.left}Settings</button></div>
    <h1 class="large-title">カテゴリと予算</h1>
    <section class="group pad" id="budget-summary">${budgetSummary(null)}</section>

    <div class="section-head"><span>ふだんの出費</span></div>
    <div class="seg" role="group" aria-label="ふだんの出費の決め方" style="margin-bottom:10px;grid-template-columns:repeat(2,minmax(0,1fr))">
      <button data-action="budget-by" data-by="total" aria-pressed="${by === 'total'}">まとめて決める</button>
      <button data-action="budget-by" data-by="category" aria-pressed="${by === 'category'}">カテゴリごとに決める</button>
    </div>
    ${by === 'total' ? `<section class="group">
      <div class="row plain">
        <span class="main"><span class="title">1か月に使うお金</span></span>
        <span style="color:var(--ink-soft)">¥</span><input class="budget-input" id="b-simple" inputmode="numeric" data-budget="__simple" value="${state.budget.simple ? num(state.budget.simple) : ''}" placeholder="0" aria-label="ふだんの出費に1か月に使うお金">
      </div>
    </section>
    <p class="note">食費や日用品などを分けずに、1つの金額で決めます。この金額から「今日使える」を計算します。</p>
    <section class="group">${everyday}</section>`
    : `<section class="group">${everyday}</section>
    <p class="note">カテゴリごとの金額の合計から「今日使える」を計算します。</p>`}

    ${sinking ? `<div class="section-head"><span>ためて使う</span></div>
    <section class="group">${sinking}</section>
    <p class="note">旅行や服など、ときどきの大きな出費のために毎月ためておく分です。使わなかった分は翌月に残ります。「今日使える」には入りません。</p>` : ''}

    <div class="section-head"><span>決まった支払い</span></div>
    <section class="group">
      ${fixed}
      <button class="row plain" data-action="tab" data-tab="recurring"><span class="main"><span class="title link">Recurring で登録・変更する</span></span>${chev}</button>
    </section>
    <p class="note">家賃やサブスクなど。金額は Recurring に登録した支払いから自動で入ります。</p>

    <section class="group" style="margin-top:20px">
      <button class="row plain add-row" data-action="c-new"><span class="main"><span class="title">＋ カテゴリを追加</span></span></button>
      ${by === 'category' || sinking ? `<button class="row plain" data-action="budget-mode" data-mode="month"><span class="main"><span class="title">この月だけ金額を変える</span></span>${chev}</button>` : ''}
    </section>
    <p class="note">カテゴリ名を押すと、名前やアイコンの変更、削除ができます。</p>
    ${hidden ? `<div class="section-head"><span>削除したカテゴリ</span></div><section class="group">${hidden}</section>` : ''}`;
}

function viewBudgetMonth(month) {
  const o = state.budget.overrides?.[month] ?? {};
  const by = budgetBy();
  // Only amounts typed in this page can change for one month; fixed costs follow Recurring.
  const cats = state.categories.filter((c) => !c.archived && (c.kind === 'sinking' || (c.kind === 'variable' && by === 'category')));
  const rows = cats.map((c) => {
    const has = c.id in o;
    return `<div class="row plain${has ? ' is-over' : ''}">
      <span class="cat-name static">${ico(c.id)}<span class="title">${esc(c.name)}</span>${c.kind === 'sinking' ? `<span class="pill soft">${CAT_KIND_LABEL.sinking}</span>` : ''}<span class="pill override">変更</span></span>
      <span style="color:var(--ink-soft)">¥</span><input class="budget-input" inputmode="numeric" data-budget="${esc(c.id)}" data-month="${month}" value="${has ? num(o[c.id]) : ''}" placeholder="${num(state.budget.standard[c.id] ?? 0)}" aria-label="${esc(c.name)}の${monthLabel(month)}の予算">
    </div>`;
  }).join('');
  return `
    <div class="topbar" style="justify-content:flex-start"><button class="text-back" data-action="budget-mode" data-mode="standard">${ICON.left}カテゴリと予算</button></div>
    <h1 class="large-title">この月だけ変える</h1>
    <section class="group pad" style="margin-bottom:12px"><div class="month-nav">
      <button class="icon-btn" data-action="budget-month" data-step="-1" aria-label="前の月">${ICON.left}</button>
      <span class="label">${monthLabel(month)}</span>
      <button class="icon-btn" data-action="budget-month" data-step="1" aria-label="次の月">${ICON.right}</button>
    </div></section>
    <section class="group pad" id="budget-summary">${budgetSummary(month)}</section>
    <div class="section-head"><span>${monthLabel(month)}の金額</span></div>
    <section class="group">${rows}</section>
    <p class="note">空欄はいつもの金額のままです（薄い数字）。この月だけ変えたいところに金額を入れてください。</p>
    <section class="group" id="budget-reset" style="margin-top:12px" ${Object.keys(o).length ? '' : 'hidden'}><button class="row plain" data-action="budget-reset-month"><span class="main"><span class="title tag-waste">この月をいつもの金額に戻す</span></span></button></section>`;
}

function viewSettings() {
  if (state.settingsView === 'budget') return viewBudget();
  if (state.settingsView === 'help') return viewHelp();
  const themes = [['auto', '自動'], ['light', 'ライト'], ['dark', 'ダーク']];
  const lastBackup = state.settings.lastBackup ? dateLabel(state.settings.lastBackup.slice(0, 10)) : 'まだありません';
  return `
    <div class="topbar"></div>
    <h1 class="large-title">Settings</h1>
    <div class="section-head"><span>予算</span></div>
    <section class="group">
      <button class="row plain" data-action="settings-view" data-view="budget">
        <span class="main"><span class="title">カテゴリと予算</span><span class="sub">カテゴリの名前・アイコン、毎月の予算</span></span>
        <span class="amount" style="font-weight:400;color:var(--ink-soft)">${budgetTotals().total ? yen(budgetTotals().total) : '未設定'}</span>
        <span class="chev" aria-hidden="true">${ICON.right}</span>
      </button>
    </section>

    <section class="group" style="margin-top:12px">
      <button class="row plain" data-action="settings-view" data-view="help">
        <span class="main"><span class="title">使い方</span><span class="sub">記録・タグ・Home の数字・定期の支払い</span></span>
        <span class="chev" aria-hidden="true">${ICON.right}</span>
      </button>
    </section>

    <div class="section-head"><span>データ</span><span class="${needsBackup() ? 'tag-waste' : ''}">${needsBackup() ? '● ' : ''}最後のバックアップ：${lastBackup}</span></div>
    <section class="group">
      <button class="row plain" data-action="pick" data-input="file-eb"><span class="main"><span class="title">ExpenseBook から読み込む（CSV）</span></span></button>
      <button class="row plain" data-action="backup"><span class="main"><span class="title">バックアップを書き出す</span></span></button>
      <button class="row plain" data-action="pick" data-input="file-restore"><span class="main"><span class="title">バックアップから戻す</span></span></button>
      <button class="row plain" data-action="wipe"><span class="main"><span class="title tag-waste">すべてのデータを削除</span></span></button>
    </section>
    <p class="note">データはこの端末の中だけにあります。ときどきバックアップを書き出して、「ファイル」や AirDrop で端末の外にも残してください。</p>

    <div class="section-head"><span>記録</span></div>
    <section class="group">
      <button class="row plain" role="switch" aria-checked="${startOnRecord()}" data-action="start-on-record">
        <span class="main"><span class="title">開いたら記録画面から始める</span></span>
        <span class="switch" aria-hidden="true"></span>
      </button>
    </section>

    <div class="section-head"><span>表示</span></div>
    <section class="group pad">
      <div class="seg" role="group" aria-label="テーマ">${themes.map(([v, l]) => `<button data-action="theme" data-theme-value="${v}" aria-pressed="${state.settings.theme === v}">${l}</button>`).join('')}</div>
    </section>
    <p class="note">Money Atlas ${VERSION} · ${state.entries.length.toLocaleString('ja-JP')} 件の記録</p>`;
}

/** A short guide: what each part is for, in the order people meet them. */
function viewHelp() {
  const part = (title, body) => `<div class="section-head"><span>${title}</span></div><section class="group pad help">${body}</section>`;
  return `
    <div class="topbar" style="justify-content:flex-start"><button class="text-back" data-action="settings-view" data-view="main">${ICON.left}Settings</button></div>
    <h1 class="large-title">使い方</h1>
    <p class="help-lead">Money Atlas は、使ったお金を記録して、ムダを減らし、自分を育てることにお金を回すためのアプリです。</p>
    ${part('記録する', `<p>下の ＋ を押して、金額とカテゴリを選んで保存します。キーパッドは電卓にもなります（＋ − × ÷）。</p>
      <p>よく使う組み合わせ（ランチ ¥580 など）は、金額を打つと候補に出るので、ワンタップで記録できます。いらない候補は、左の鉛筆を押すか候補を長押しして、× で外せます（記録は消えません）。</p>
      <p>入力画面は、下にスワイプすると閉じます。記録は一覧で押すと直せます。</p>`)}
    ${part('タグ', `<p><b class="tag-need">NEED</b>　暮らしに必要なもの。</p>
      <p><b class="tag-grow">GROW</b>　自分を育てるもの（本、講座、学びの道具など）。自己投資です。</p>
      <p><b class="tag-waste">WASTE</b>　あとから見てムダだったもの。正直に付けるほど、次に減らせます。</p>
      <p>カテゴリごとに、最初に選ばれるタグを決めておけます（カテゴリと予算 → カテゴリ名を押す）。</p>`)}
    ${part('Home の数字', `<p><b>自己投資</b>　直近1年に自分で選んで使ったお金のうち、GROW の割合です。家賃などの固定費は含めません。大きな買い物1回で揺れないよう、1年で見ます。</p>
      <p><b>今日使える</b>　今月の予算の残りを、月末までの日数で割った金額から、今日使った分を引いたものです。予算は Settings の「カテゴリと予算」で決めます（まとめて1つの金額でも、カテゴリごとでも）。</p>`)}
    ${part('定期の支払い', `<p>家賃、光熱費、サブスクなどを Recurring に登録すると、支払日に自動で記録されます。</p>
      <p>サブスクは更新の数日前に Home でお知らせします。続けるか見直すきっかけにしてください。</p>
      <p>先取り貯蓄は、支出には数えずに、毎月いくら未来に回しているかだけを表示します。</p>`)}
    ${part('Insights', `<p>月ごとの使い方、今月のペース、カテゴリの内訳、GROW と WASTE の年ごとの移り変わりを見られます。</p>`)}
    ${part('データ', `<p>データはこの端末の中だけにあり、どこにも送りません。そのぶん、端末をなくすと消えてしまいます。</p>
      <p>Settings の「バックアップを書き出す」で、ときどき「ファイル」や AirDrop に残してください。30日以上バックアップがないと、Settings に点が付きます。</p>
      <p>iPhone では、Safari の共有ボタンから「ホーム画面に追加」して使うと、データが消えにくくなります。</p>`)}`;
}

function viewRecurring() {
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
      <span class="main"><span class="title">${esc(s.name)} ${yen(s.amount)}</span><span class="sub">${s.months}か月続いています</span></span>
      <button class="btn tinted" style="min-height:30px;padding:0 12px;font-size:13px" data-action="r-suggest" data-i="${i}">登録</button>
      <button class="link-btn" style="color:var(--ink-soft);min-height:30px" data-action="r-dismiss" data-name="${esc(s.name)}">無視</button>
    </div>`).join('');
  recurringIdeas = ideas;

  const section = (kind) => {
    const items = state.recurring.filter((r) => r.kind === kind).sort((a, b) => (a.active === b.active ? a.nextDate.localeCompare(b.nextDate) : a.active ? -1 : 1));
    // Each kind ends with its own add row, so a new item lands where it will be listed.
    const add = `<button class="row plain add-row" data-action="r-new" data-kind="${kind}"><span class="main"><span class="title">＋ ${KIND_LABEL[kind]}を追加</span></span></button>`;
    return `<div class="section-head"><span>${KIND_LABEL[kind]}</span></div><section class="group">${items.map((r) => {
      const days = daysUntil(r.nextDate, t);
      const soon = r.active && r.remindDaysBefore != null && days <= r.remindDaysBefore;
      const when = !r.active ? '休止中' : soon ? `<span class="tag-waste">${days === 0 ? '今日' : `あと${days}日で`}更新</span>` : `次回 ${dateLabel(r.nextDate)}`;
      // Same icon tile as the records: GROW and WASTE coloured, NEED plain.
      const tag = kind !== 'savings' && (r.tag === 'grow' || r.tag === 'waste') ? r.tag : '';
      const icon = kind === 'savings' ? 'piggy' : catIcon(r.categoryId);
      const open = `<span class="tile-icon${tag ? ' ' + tag : ''}" ${tag ? `role="img" aria-label="${TAG_LABEL[tag]}"` : 'aria-hidden="true"'}>${iconSvg(icon, 18)}</span>
        <span class="main stack"><span class="title">${esc(r.name)}</span><span class="sub">${when} · ${r.cycle === 'yearly' ? '毎年' : '毎月'}</span></span>
        <span class="amount">${yen(r.amount)}</span>`;
      // Subscriptions come and go with use, so they get a switch on the row itself.
      if (kind !== 'subscription') return `<button class="row entry-row" data-action="r-edit" data-id="${esc(r.id)}">${open}</button>`;
      return `<div class="row entry-row sw-row${r.active ? '' : ' paused'}">
        <button class="sw-open" data-action="r-edit" data-id="${esc(r.id)}">${open}</button>
        <button class="sw-btn" role="switch" aria-checked="${r.active}" aria-label="${esc(r.name)}を${r.active ? '休止する' : '再開する'}" data-action="r-switch" data-id="${esc(r.id)}"><span class="switch"></span></button>
      </div>`;
    }).join('')}${add}</section>`;
  };

  return `
    <div class="topbar"></div>
    <h1 class="large-title">Recurring</h1>
    <section class="group pad">
      <div class="hero-label">毎月の固定費とサブスク</div>
      <div class="hero-amount" style="font-size:36px"><span class="yen">¥</span>${num(fixed + subs)}</div>
      <div class="legend">
        <span>固定費<b>${yen(fixed)}</b></span><span>サブスク<b>${yen(subs)}</b></span><span>先取り貯蓄<b>${yen(savings)}</b></span>
      </div>
      ${subsYear ? `<p class="note" style="padding:12px 0 0">サブスク費を一年に換算すると <b style="color:var(--ink)">${yen(subsYear)}</b></p>` : ''}
      ${paused ? `<p class="note" style="padding:6px 0 0">休止中のサブスクで <b class="tag-grow">年換算 ${yen(paused)}</b> 浮いています</p>` : ''}
    </section>
    ${(() => {
      const subsList = active.filter((r) => r.kind === 'subscription').map((r) => ({ r, year: monthly(r) * 12 })).sort((a, b) => b.year - a.year);
      if (subsList.length < 2) return '';
      const max = subsList[0].year;
      return `<div class="section-head"><span>サブスクの年額（大きい順）</span></div><section class="group">${subsList.map(({ r, year }) => `
        <button class="row plain share-row" data-action="r-edit" data-id="${esc(r.id)}">
          <span class="main"><span class="title">${esc(r.name)}</span><span class="sub">月 ${yen(monthly(r))}</span></span>
          <span class="amount">${yen(year)}</span>
          <span class="share-bar" aria-hidden="true"><span class="${r.tag === 'grow' ? 'grow' : r.tag === 'waste' ? 'over' : ''}" style="width:${((year / max) * 100).toFixed(1)}%"></span></span>
        </button>`).join('')}</section>`;
    })()}
    ${ideas.length ? `<div class="section-head"><span>履歴から見つけました</span></div><section class="group">${ideaRows}</section>` : ''}
    ${section('fixed')}${section('subscription')}${section('savings')}
    ${state.recurring.length ? '' : '<p class="note" style="padding:12px 4px 0">家賃、保険、サブスクなどを登録すると、支払日に自動で記録されます。</p>'}
`;
}
let recurringIdeas = [];

function render() {
  const main = $('#main');
  main.innerHTML = state.tab === 'report' ? viewReport() : state.tab === 'settings' ? viewSettings() : state.tab === 'recurring' ? viewRecurring() : viewToday();
  for (const b of document.querySelectorAll('.tabbar button')) b.setAttribute('aria-current', b.dataset.tab === state.tab ? 'page' : 'false');
  const settingsTab = document.querySelector('.tabbar [data-tab=settings]');
  settingsTab?.classList.toggle('has-dot', needsBackup());
  settingsTab?.setAttribute('aria-label', needsBackup() ? 'Settings（バックアップをおすすめします）' : 'Settings');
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

function openSheet(entry) {
  rsheet = null;
  const recentCat = state.entries[0]?.categoryId ?? 'food';
  const cat = entry ? entry.categoryId : (catById(recentCat) ? recentCat : state.categories[0]?.id);
  const live = (f) => catById(f.categoryId) && !catById(f.categoryId).archived;
  sheet = {
    entry,
    amount: entry ? String(entry.amount) : '0',
    categoryId: cat,
    tag: entry ? entry.tag : (catById(cat)?.defaultTag ?? 'need'),
    tagTouched: !!entry,
    memo: entry?.memo ?? '',
    date: entry?.date ?? today(),
    newId: newId(),
    favs: entry ? [] : favourites(state.entries.filter(notHiddenQuick), today()).filter(live),
    pool: entry ? [] : combos(state.entries.filter(notHiddenQuick), today()).filter(live),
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
const ENTRY_KEYS = ['amount', 'categoryId', 'tag', 'memo', 'date'];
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
  toast('入力を閉じました', { label: '元に戻す', run: () => {
    if (sheet || rsheet || csheet || ysheet) return; // another sheet is open now
    sheet = draft.entry ?? null; rsheet = draft.recurring ?? null;
    $('#sheet').innerHTML = sheet ? sheetMarkup() : recurringMarkup();
    openedAs = was;
    $('#sheet').hidden = false; $('#backdrop').hidden = false;
    requestAnimationFrame(() => { $('#sheet').classList.add('open'); $('#backdrop').classList.add('open'); });
  } });
}

function closeSheet() {
  sheet = null; rsheet = null; csheet = null; ysheet = null; openedAs = null;
  $('#sheet').classList.remove('open'); $('#backdrop').classList.remove('open');
  setTimeout(() => { if (!sheet && !rsheet && !csheet && !ysheet) { $('#sheet').hidden = true; $('#backdrop').hidden = true; } }, 280);
}

// Suggestions taken out by the user (the one-tap row and the 内容 chips). Records are untouched.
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

function sheetHint() {
  const amount = toYen(sheet.amount);
  const cat = catById(sheet.categoryId);
  if (sheet.date !== today() || cat?.kind !== 'variable') return cat?.kind === 'sinking' ? 'ためた分から使います' : '';
  const others = sheet.entry ? state.entries.filter((e) => e.id !== sheet.entry.id) : state.entries;
  const s = todaySummary({ budget: state.budget, categories: state.categories, entries: [...others, { date: sheet.date, categoryId: cat.id, amount }], today: today() });
  return s.budget > 0 ? `記録後、今日使える ${yen(s.today)}` : '';
}

function sheetMarkup() {
  // Fixed costs record themselves, so they stay out of the picker (unless this record already uses one).
  const cats = state.categories.filter((c) => !c.archived && (c.kind !== 'fixed' || c.id === sheet.categoryId));
  const keys = ['1', '2', '3', '÷', 'del', '4', '5', '6', '×', 'clear', '7', '8', '9', '−', '=', '00', '0', '.', '+'];
  const keyClass = (k) => (['÷', '×', '−', '+'].includes(k) ? 'op' : k === '=' ? 'eq' : ['del', 'clear', '00', '.'].includes(k) ? 'fn' : '');
  const keyLabel = (k) => (k === 'del' ? ICON.backspace : k === 'clear' ? '<span class="k small">AC</span>' : k === '=' ? eqLabel() : `<span class="k">${k}</span><span class="l">${KEY_LETTERS[k] ?? ''}</span>`);
  const keyAria = { del: '1文字消す', clear: 'クリア', '=': '計算する', '÷': '割る', '×': 'かける', '−': 'ひく', '+': 'たす', '.': '小数点' };
  return `
    <div class="grabber" aria-hidden="true"></div>
    <div class="sheet-bar">
      <button class="close-btn left" data-action="close" aria-label="閉じる">${ICON.close}</button>
      <span class="sheet-title" id="sheet-title">${sheet.entry ? '記録を編集' : '記録する'}</span>
      <span class="right bar-actions">${sheet.entry ? `<button class="icon-btn danger" data-action="delete" aria-label="この記録を削除">${ICON.trash}</button>` : ''}<button class="text-btn strong" data-action="save" ${toYen(sheet.amount) > 0 ? '' : 'disabled'}>保存</button></span>
    </div>
    <div class="sheet-body">
      ${hasQuickRow() ? `<div class="quick" role="group" aria-label="ワンタップで記録">${quickMarkup()}</div>` : ''}
      <div class="amount-display" aria-live="polite">${amountMarkup()}</div>
      <div class="amount-hint">${esc(sheetHint())}</div>
      <div class="cat-grid" role="group" aria-label="カテゴリ">${cats.map((c) => `<button class="cat-btn" data-action="cat" data-cat="${esc(c.id)}" aria-pressed="${sheet.categoryId === c.id}">${iconSvg(c.icon, 16)}<span>${esc(c.name)}</span></button>`).join('')}</div>
      <div class="seg" role="group" aria-label="タグ" style="margin-top:10px">${['need', 'grow', 'waste'].map((t) => `<button class="tag-${t}" data-action="tag" data-tag="${t}" aria-pressed="${sheet.tag === t}">${TAG_LABEL[t]}</button>`).join('')}</div>
      ${showTagHint() ? `<p class="tag-hint tag-${sheet.tag}">${TAG_HINT[sheet.tag]}</p>` : ''}
      <section class="group" style="margin-top:10px">
        <label class="field-row date-row"><span>日付</span><span class="date-chip">${dateChipLabel(sheet.date)}${ICON.down}<input type="date" data-field="date" value="${esc(sheet.date)}" max="${today()}" aria-label="日付"></span></label>
        <div class="field-row"><label for="f-memo">内容</label><input id="f-memo" data-field="memo" value="${esc(sheet.memo)}" placeholder="なし" autocomplete="off" enterkeyhint="done"></div>
      </section>
      <div class="chips memo-chips">${memoSuggestions().map((m) => `<button class="chip small${sheet.editSuggest ? ' editing' : ''}" data-action="memo" data-memo="${esc(m)}"${sheet.editSuggest ? ` aria-label="「${esc(m)}」を候補から外す"` : ''}>${esc(m)}${sheet.editSuggest ? `<i class="x" aria-hidden="true">${ICON.close}</i>` : ''}</button>`).join('')}</div>
      ${canMakeRecurring() ? `<button class="btn tinted block with-icon" style="margin-top:12px" data-action="make-recurring">${iconSvg('repeat', 17)}<span>毎月にする</span></button>` : ''}
    </div>
    <div class="keypad calc">${keys.map((k) => `<button class="${keyClass(k)}" data-action="key" data-key="${k}" aria-label="${k === '=' ? eqAria() : keyAria[k] ?? k}"${k === '=' ? eqDisabled() : ''}>${keyLabel(k)}</button>`).join('')}</div>`;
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
  const toggle = `<button class="quick-edit${sheet.editSuggest ? ' on' : ''}" data-action="suggest-edit" aria-label="${sheet.editSuggest ? '候補の編集を終える' : '候補を編集'}">${sheet.editSuggest ? '完了' : ICON.pencil}</button>`;
  return toggle + sheet.quick.map((f, i) => `
        <button class="quick-btn${x ? ' editing' : ''}" data-action="quick" data-i="${i}"${x ? ` aria-label="「${esc(f.memo || catName(f.categoryId))} ${yen(f.amount)}」を候補から外す"` : ''}>${iconSvg(catIcon(f.categoryId), 15)}<span>${esc(f.memo || catName(f.categoryId))}</span><b>${yen(f.amount)}</b>${x}</button>`).join('');
}

/** Take a suggestion out of the one-tap row or the 内容 chips, with 元に戻す. */
async function hideSuggestion(kind, key, label) {
  const list = kind === 'quick' ? 'hiddenQuick' : 'hiddenMemos';
  state.settings[list] = [...(state.settings[list] ?? []), key];
  await saveSettings();
  if (kind === 'quick') { sheet.favs = sheet.favs.filter((f) => quickKey(f) !== key); sheet.pool = sheet.pool.filter((f) => quickKey(f) !== key); }
  refreshSheet();
  toast(`「${label}」を候補から外しました`, { label: '元に戻す', run: async () => {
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
const eqLabel = () => (isCalculation(sheet.amount) ? '<span class="k">=</span>' : '<span class="k save">保存</span>');
const eqAria = () => (isCalculation(sheet.amount) ? '計算する' : '保存');
const eqDisabled = () => (!isCalculation(sheet.amount) && !(toYen(sheet.amount) > 0) ? ' disabled' : '');
function refreshEqKey() {
  const b = $('#sheet .keypad [data-key="="]');
  if (!b) return;
  b.innerHTML = eqLabel(); b.setAttribute('aria-label', eqAria()); b.disabled = !!eqDisabled();
}

/** "今日", "昨日", or "12月3日（水）". */
function dateChipLabel(iso) {
  if (iso === today()) return '今日';
  const d = new Date(iso + 'T00:00:00');
  const y = new Date(today() + 'T00:00:00'); y.setDate(y.getDate() - 1);
  if (iso === isoDate(y)) return '昨日';
  return `${d.getMonth() + 1}月${d.getDate()}日（${'日月火水木金土'[d.getDay()]}）`;
}

/** What each tag means, said under the tags while someone is new (or has just picked one). */
const TAG_HINT = {
  need: '暮らしに必要なもの（食費・日用品など）',
  grow: '自分を育てるもの（本・講座・学びの道具など）',
  waste: 'あとから見てムダだったもの',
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
  $('#sheet .amount-hint').textContent = sheetHint();
  $('#sheet [data-action="save"]').disabled = !(toYen(sheet.amount) > 0);
  refreshEqKey();
  const q = $('#sheet .quick');
  if (q) { q.innerHTML = quickMarkup(); q.scrollLeft = 0; }
}

async function saveSheet() {
  if (!sheet) return; // a late extra tap after the sheet closed
  const before = sheet.entry;
  const e = await writeSheetEntry();
  if (!e) return;
  closeSheet(); render();
  if (before) await followRecurring(before, e);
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
  toast(`${item.name}は次回から ${yen(after.amount)}`, { label: '今回だけ', run: () => put(old) });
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
      remindDaysBefore: kind === 'subscription' ? 3 : null,
    });
  } finally { converting = false; }
}

async function deleteEntry() {
  const removed = sheet.entry;
  state.entries = state.entries.filter((e) => e.id !== removed.id);
  await db.remove('entries', removed.id);
  closeSheet(); render();
  toast('削除しました', { label: '元に戻す', run: async () => {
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
  toast(`記録しました：${f.memo || catName(f.categoryId)} ${yen(f.amount)}`, { label: '元に戻す', run: async () => {
    state.entries = state.entries.filter((x) => x.id !== e.id); await db.remove('entries', e.id); render();
  } });
}

// ---------- year review sheet ----------
let ysheet = null;
function openYearReview(year) {
  sheet = null; rsheet = null; csheet = null; ysheet = { year };
  $('#sheet').innerHTML = yearMarkup();
  $('#sheet').hidden = false; $('#backdrop').hidden = false;
  requestAnimationFrame(() => { $('#sheet').classList.add('open'); $('#backdrop').classList.add('open'); });
}
function yearMarkup() {
  const y = yearReview(state.entries, state.recurring, ysheet.year);
  const diff = (a, b) => (b ? `${a >= b ? '+' : '−'}${yen(Math.abs(a - b)).slice(1)}` : '');
  const line = y.grow >= y.waste
    ? `GROW が WASTE を ${yen(y.grow - y.waste)} 上回りました。`
    : `WASTE が GROW を ${yen(y.waste - y.grow)} 上回りました。`;
  const max = Math.max(1, ...y.topCategories.map((c) => c.amount));
  return `
    <div class="grabber" aria-hidden="true"></div>
    <div class="sheet-bar">
      <span class="left"></span>
      <span class="sheet-title" id="sheet-title">${y.year}年の足あと</span>
      <button class="text-btn strong right" data-action="close">閉じる</button>
    </div>
    <div class="sheet-body" style="padding-bottom:calc(var(--safe-b) + 20px)">
      <div class="month-nav" style="margin-bottom:8px">
        <button class="icon-btn" data-action="year-step" data-step="-1" aria-label="前の年">${ICON.left}</button>
        <span class="label">${y.year}年</span>
        <button class="icon-btn" data-action="year-step" data-step="1" aria-label="次の年" ${y.year >= new Date().getFullYear() ? 'disabled' : ''}>${ICON.right}</button>
      </div>
      <section class="group pad">
        <div class="hero-label">1年の出費</div>
        <div class="hero-amount" style="font-size:36px"><span class="yen">¥</span>${num(y.total)}</div>
        <div class="hero-foot"><span>${y.last.total ? `${y.year - 1}年より ${diff(y.total, y.last.total)}` : ''}</span></div>
      </section>
      <div class="section-head"><span>GROW と WASTE</span></div>
      <section class="group pad">
        <div class="legend">
          <span><i class="dot seg-grow"></i>GROW<b>${yen(y.grow)}</b><small>${y.last.grow ? `前年 ${yen(y.last.grow)}` : ''}</small></span>
          <span><i class="dot seg-waste"></i>WASTE<b>${yen(y.waste)}</b><small>${y.last.waste ? `前年 ${yen(y.last.waste)}` : ''}</small></span>
          <span><i class="dot seg-need"></i>NEED<b>${yen(y.need)}</b></span>
        </div>
        <p class="note" style="padding:12px 0 0;font-size:14px;color:var(--ink)">${y.total ? line : 'この年の記録はありません。'}</p>
      </section>
      <div class="section-head"><span>多く使ったカテゴリ</span></div>
      <section class="group">${y.topCategories.map((c) => `
        <div class="row plain share-row"><span class="main"><span class="title">${ico(c.categoryId)}${esc(catName(c.categoryId))}</span></span>
          <span class="amount">${yen(c.amount)}</span>
          <span class="share-bar" aria-hidden="true"><span style="width:${((c.amount / max) * 100).toFixed(1)}%"></span></span></div>`).join('') || '<div class="empty">記録がありません。</div>'}</section>
      ${y.subscriptionsPerYear ? `<div class="section-head"><span>今のサブスクを1年続けると</span></div>
      <section class="group pad"><div class="hero-amount" style="font-size:28px;margin:0"><span class="yen">¥</span>${num(y.subscriptionsPerYear)}</div></section>` : ''}
    </div>`;
}

// ---------- recurring sheet ----------
let rsheet = null; // a draft recurring item being edited, plus { isNew, originalCategory }

function openRecurringSheet(item, draft = null) {
  const base = item ?? {
    name: '', amount: 0, cycle: 'monthly', nextDate: '', categoryId: 'subscriptions',
    tag: 'need', kind: 'subscription', remindDaysBefore: 3, active: true, ...draft,
  };
  rsheet = { ...base, amountText: base.amount ? String(base.amount) : '', isNew: !item };
  rsheet.id ??= 'rc-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  if (draft && !draft.keepCategory && catById(draft.categoryId)?.kind !== 'fixed' && draft.months) rsheet.categoryId = 'subscriptions';
  sheet = null;
  $('#sheet').innerHTML = recurringMarkup();
  markOpened();
  $('#sheet').hidden = false; $('#backdrop').hidden = false;
  requestAnimationFrame(() => { $('#sheet').classList.add('open'); $('#backdrop').classList.add('open'); });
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
      <button class="close-btn left" data-action="close" aria-label="閉じる">${ICON.close}</button>
      <span class="sheet-title" id="sheet-title">${r.isNew ? '定期支出を追加' : '定期支出を編集'}</span>
      <span class="right bar-actions">${r.isNew ? '' : `<button class="icon-btn danger" data-action="r-delete" aria-label="「${esc(r.name)}」を削除">${ICON.trash}</button>`}<button class="text-btn strong" data-action="r-save" ${valid ? '' : 'disabled'}>保存</button></span>
    </div>
    <div class="sheet-body" style="padding-bottom:calc(var(--safe-b) + 16px)">
      <section class="group" style="margin-top:8px">
        <div class="field-row"><label for="r-name">名前</label><input id="r-name" data-rfield="name" value="${esc(r.name)}" placeholder="例：YouTube" autocomplete="off"></div>
        <div class="field-row"><label for="r-amount">金額</label><input id="r-amount" data-rfield="amountText" inputmode="numeric" pattern="[0-9]*" value="${esc(r.amountText)}" placeholder="¥0"></div>
        <div class="field-row"><label for="r-date">${r.isNew ? '初回の支払日' : '次の支払日'}</label><input id="r-date" type="date" data-rfield="nextDate" value="${esc(r.nextDate)}" min="${r.isNew ? monthOf(today()) + '-01' : ''}"></div>
      </section>
      ${r.isNew ? '' : `
      <section class="group" style="margin-top:12px">
        <button class="row plain" data-action="r-toggle"><span class="main stack"><span class="title">${r.active ? '休止する' : '再開する'}</span><span class="sub">${r.active ? '使わない月や解約したとき。過去の記録は残ります' : resumeNote(r)}</span></span></button>
        ${r.kind === 'savings' ? '' : '<button class="row plain" data-action="r-ics"><span class="main stack"><span class="title" style="color:var(--brand-ink)">カレンダーに追加</span><span class="sub">更新前に iPhone のカレンダーから通知が届きます</span></span></button>'}
      </section>`}
      <div class="section-head" style="padding-left:4px"><span>種類</span></div>
      ${seg('r-kind', r.kind, [['fixed', '固定費'], ['subscription', 'サブスク'], ['savings', '先取り貯蓄']])}
      <div class="section-head" style="padding-left:4px"><span>くり返し</span></div>
      ${seg('r-cycle', r.cycle, [['monthly', '毎月'], ['yearly', '毎年']])}
      ${r.kind === 'savings' ? '<p class="note" style="padding-left:4px">先取り貯蓄は支出として記録しません。毎月いくら未来に回しているかを見えるようにするためのものです。</p>' : `
      <div class="section-head" style="padding-left:4px"><span>カテゴリ</span></div>
      <div class="chips" style="padding-top:0">${cats.map((c) => `<button class="chip" data-action="r-cat" data-cat="${esc(c.id)}" aria-pressed="${r.categoryId === c.id}">${iconSvg(c.icon, 16)}${esc(c.name)}</button>`).join('')}</div>
      <div class="section-head" style="padding-left:4px"><span>タグ</span></div>
      <div class="seg" role="group">${['need', 'grow', 'waste'].map((t) => `<button class="tag-${t}" data-action="r-tag" data-v="${t}" aria-pressed="${r.tag === t}">${TAG_LABEL[t]}</button>`).join('')}</div>
      <div class="section-head" style="padding-left:4px"><span>更新前のお知らせ（アプリ内）</span></div>
      ${seg('r-remind', r.remindDaysBefore ?? 'none', [['none', 'なし'], ['1', '前日'], ['3', '3日前'], ['7', '7日前']])}`}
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
    if (same && !confirm(`「${same.name}」はすでに登録されています。もう1件追加しますか？`)) return;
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
    if (past.length && confirm(`過去の「${item.name}」の記録 ${past.length} 件も「${catName(item.categoryId)}」に移しますか？\n移すと、1日あたりの金額や Insights が正しく計算されます。`)) {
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
  toast(`「${removed.name}」を削除しました`, { label: '元に戻す', run: async () => {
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
  if (!on) toast(item.kind === 'subscription' ? '休止しました。サービス側の解約もお忘れなく' : '休止しました');
  else toast(charged ? `再開しました。今日の ${yen(item.amount)} を記録しました` : '再開しました');
}

/** What resuming will do, shown under 再開する. */
function resumeNote(r) {
  if (r.nextDate >= today()) return `${dateLabel(r.nextDate)}の支払いから再び記録します`;
  return r.kind === 'subscription' ? '今日の支払いを記録して、今日から毎月にします' : '次の支払日から再び記録します';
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

function openCategorySheet(cat) {
  sheet = null; rsheet = null;
  csheet = cat
    ? { ...cat, budgetText: state.budget.standard[cat.id] ? num(state.budget.standard[cat.id]) : '', isNew: false }
    : { id: 'c-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), isNewId: true, name: '', icon: 'tag', kind: 'variable', carryover: 'reset', defaultTag: 'need', archived: false, budgetText: '', isNew: true };
  $('#sheet').innerHTML = categoryMarkup();
  $('#sheet').hidden = false; $('#backdrop').hidden = false;
  requestAnimationFrame(() => { $('#sheet').classList.add('open'); $('#backdrop').classList.add('open'); });
}

function categoryMarkup() {
  const c = csheet;
  const seg = (action, current, options) => `<div class="seg" role="group" style="grid-template-columns:repeat(${options.length},minmax(0,1fr))">${options.map(([v, l]) =>
    `<button data-action="${action}" data-v="${v}" aria-pressed="${current === v}">${l}</button>`).join('')}</div>`;
  const used = state.entries.filter((e) => e.categoryId === c.id).length;
  return `
    <div class="grabber" aria-hidden="true"></div>
    <div class="sheet-bar">
      <button class="close-btn left" data-action="close" aria-label="閉じる">${ICON.close}</button>
      <span class="sheet-title" id="sheet-title">${c.isNew ? 'カテゴリを追加' : 'カテゴリを編集'}</span>
      <button class="text-btn strong right" data-action="c-save" ${c.name.trim() ? '' : 'disabled'}>保存</button>
    </div>
    <div class="sheet-body" style="padding-bottom:calc(var(--safe-b) + 16px)">
      <div class="icon-preview" aria-hidden="true">${iconSvg(c.icon, 44)}</div>
      <section class="group">
        <div class="field-row"><label for="c-name">名前</label><input id="c-name" data-cfield="name" value="${esc(c.name)}" placeholder="例：ペット" autocomplete="off"></div>
        ${c.kind === 'fixed' || (c.kind === 'variable' && budgetBy() === 'total') ? '' : `<div class="field-row"><label for="c-budget">${c.kind === 'sinking' ? '毎月ためる額' : '毎月の予算'}</label><input id="c-budget" data-cfield="budgetText" inputmode="numeric" value="${esc(c.budgetText)}" placeholder="¥0"></div>`}
      </section>
      <div class="section-head" style="padding-left:4px"><span>種類</span></div>
      ${seg('c-kind', c.kind, [['variable', CAT_KIND_LABEL.variable], ['sinking', CAT_KIND_LABEL.sinking], ['fixed', CAT_KIND_LABEL.fixed]])}
      <p class="note" style="padding-left:4px">${c.kind === 'variable' ? '食費や日用品など。「今日使える」の計算に入ります。' : c.kind === 'sinking' ? '旅行や服など、ときどきの大きな出費のために毎月ためておく分です。使わなかった分は翌月に残ります。' : '家賃やサブスクなど。Recurring に登録した支払いが入ります。'}</p>
      <div class="section-head" style="padding-left:4px"><span>記録するときのタグ（最初に選ばれるもの）</span></div>
      <div class="seg" role="group">${['need', 'grow', 'waste'].map((t) => `<button class="tag-${t}" data-action="c-tag" data-v="${t}" aria-pressed="${c.defaultTag === t}">${TAG_LABEL[t]}</button>`).join('')}</div>
      ${!c.isNew && !c.showIcons ? `
      <section class="group" style="margin-top:20px">
        <button class="row plain" data-action="c-icons"><span class="main"><span class="title">アイコンを変える</span></span><span class="cat-icon" aria-hidden="true">${iconSvg(c.icon, 20)}</span><span class="chev" aria-hidden="true">${ICON.right}</span></button>
      </section>` : `
      <div class="section-head" style="padding-left:4px"><span>アイコン</span></div>
      ${ICON_GROUPS.map((g) => `
      <div class="icon-group-label">${g.label}</div>
      <div class="icon-grid" role="group" aria-label="${g.label}">${g.keys.map((k) => `<button data-action="c-icon" data-v="${k}" aria-pressed="${c.icon === k}" aria-label="${k}">${iconSvg(k, 22)}</button>`).join('')}</div>`).join('')}`}
      ${c.isNew ? '' : `
      <section class="group" style="margin-top:20px">
        <button class="row plain" data-action="c-archive"><span class="main stack"><span class="title ${c.archived ? '' : 'tag-waste'}">${c.archived ? 'このカテゴリを戻す' : 'このカテゴリを削除'}</span><span class="sub">${c.archived ? '記録するときの一覧に、また出るようになります' : `${used ? `記録 ${used}件はそのまま残ります` : 'まだ記録はありません'}。あとで戻せます`}</span></span></button>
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
  const cat = {
    id: c.id ?? 'c-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    name: c.name.trim(), icon, kind: c.kind,
    carryover: c.kind === 'sinking' ? 'both' : c.kind === 'fixed' ? 'reset' : (c.carryover === 'both' ? 'reset' : c.carryover ?? 'reset'),
    defaultTag: c.defaultTag, archived: !!c.archived,
    order: typeof c.order === 'number' ? c.order : Math.max(0, ...state.categories.map((x) => x.order ?? 0)) + 1,
  };
  // Keep the category's place in the list; new ones go at the end.
  state.categories = state.categories.some((x) => x.id === cat.id)
    ? state.categories.map((x) => (x.id === cat.id ? cat : x))
    : [...state.categories, cat];
  await db.put('categories', cat);
  if (cat.kind !== 'fixed') {
    const v = Number(String(c.budgetText).replace(/[^0-9]/g, ''));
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
  if (archived) toast(`「${name}」を削除しました`, { label: '元に戻す', run: async () => {
    const cat = { ...state.categories.find((x) => x.id === id), archived: false };
    state.categories = state.categories.map((x) => (x.id === id ? cat : x));
    await db.put('categories', cat); render();
  } });
  else toast(`「${name}」を戻しました`);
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
  const names = dups.map((g) => `${g[0].name} ×${g.length}`).join('、');
  if (!confirm(`同じ定期支出が重複して登録されています（${names}）。1件ずつにまとめますか？`)) return;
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
  toast(`${extra} 件の重複をまとめました`);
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
    try { await navigator.share({ files: [file], title: 'Money Atlas のバックアップ' }); shared = true; }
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
    if (!confirm(`${entries.length.toLocaleString('ja-JP')} 件のうち、新しい ${added.length.toLocaleString('ja-JP')} 件を読み込みます。よろしいですか？`)) return;
    let next = Math.max(0, ...state.categories.map((c) => c.order ?? 0));
    const newCats = categories.filter((c) => !catById(c.id)).map((c) => ({ ...c, icon: DEFAULT_ICON_KEYS[c.id] ?? FALLBACK_ICON, order: ++next }));
    state.categories.push(...newCats);
    state.entries.push(...added);
    sortEntries();
    await db.putMany('categories', newCats);
    await db.putMany('entries', added);
    const flagged = Object.values(report.flagged).reduce((s, ids) => s + ids.length, 0);
    render();
    toast(`${added.length.toLocaleString('ja-JP')} 件を読み込みました${flagged ? `（要確認 ${flagged} 件）` : ''}`);
  } catch (err) {
    alert('読み込めませんでした：' + err.message);
  }
}

async function restoreFile(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'money-atlas') throw new Error('Money Atlas のバックアップではありません');
    if (!confirm(`${data.entries.length.toLocaleString('ja-JP')} 件の記録で、今のデータをすべて置き換えます。よろしいですか？`)) return;
    await db.importAll(data);
    await load(); applyTheme(); render(); toast('バックアップから戻しました');
  } catch (err) {
    alert('戻せませんでした：' + err.message);
  }
}

async function wipeAll() {
  if (!confirm('すべての記録・予算・設定を削除します。元に戻せません。')) return;
  if (!confirm('本当に削除しますか？先にバックアップを書き出すことをおすすめします。')) return;
  await db.wipe();
  state.entries = []; state.categories = []; state.budget = { standard: {}, overrides: {}, startMonth: null };
  state.settings = { theme: 'auto', lastBackup: null, since: new Date().toISOString() };
  await load(); applyTheme(); render(); toast('削除しました');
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
  const el = ev.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  if (a === 'tab') { state.tab = el.dataset.tab; state.settingsView = 'main'; state.homeView = 'main'; render(); scrollTo(0, 0); }
  else if (a === 'open-budget') { state.tab = 'settings'; state.settingsView = 'budget'; state.budgetMode = 'standard'; render(); scrollTo(0, 0); }
  else if (a === 'home-view') { state.homeView = el.dataset.view; if (el.dataset.view === 'records') { state.recQuery = ''; state.recMonth = monthOf(new Date()); } render(); scrollTo(0, 0); }
  else if (a === 'rec-month') { state.recMonth = addMonths(state.recMonth, Number(el.dataset.step)); $('#rec-body').innerHTML = recordsBody(); }
  else if (a === 'install-hint-close') { state.settings.installHintClosed = true; await saveSettings(); render(); }
  else if (a === 'settings-view') { state.settingsView = el.dataset.view; state.budgetMode = 'standard'; render(); scrollTo(0, 0); }
  else if (a === 'budget-mode') { state.budgetMode = el.dataset.mode; render(); scrollTo(0, 0); }
  else if (a === 'budget-by') {
    state.budget.by = el.dataset.by;
    state.budget.startMonth ??= monthOf(new Date());
    await saveBudget(); render();
    if (state.budget.by === 'total' && !state.budget.simple) $('#b-simple')?.focus();
  }
  else if (a === 'budget-month') { state.budgetMonth = addMonths(state.budgetMonth, Number(el.dataset.step)); render(); }
  else if (a === 'budget-reset-month') {
    if (!confirm(`${monthLabel(state.budgetMonth)}だけの金額を消して、いつもの予算に戻しますか？`)) return;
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
  else if (a === 'cat-pick') {
    state.reportCat = el.dataset.cat; render();
    document.querySelector('.cat-trend')?.closest('section')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  else if (a === 'theme') { state.settings.theme = el.dataset.themeValue; applyTheme(); await saveSettings(); render(); }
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
  else if (a === 'r-kind') { rsheet.kind = el.dataset.v; if (rsheet.kind === 'fixed' && rsheet.remindDaysBefore === 3) rsheet.remindDaysBefore = null; refreshRecurringSheet(); }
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
  else if (a === 'c-kind') { csheet.kind = el.dataset.v; refreshCategorySheet(); }
  else if (a === 'c-tag') { csheet.defaultTag = el.dataset.v; refreshCategorySheet(); }
  else if (a === 'c-save') once(saveCategory);
  else if (a === 'c-archive') toggleArchiveCategory();
  else if (a === 'c-icons') { csheet.showIcons = true; refreshCategorySheet(); }
  else if (a === 'pick') $('#' + el.dataset.input).click();
  else if (a === 'backup') backup();
  else if (a === 'wipe') wipeAll();
});

$('#backdrop').addEventListener('click', dismissSheet);

// Swipe a sheet down to close it, as on iOS: from anywhere above the scrolling part, or from the
// scrolling part when it is already at the top. A tap or a sideways swipe works as before.
(() => {
  const el = $('#sheet'), shade = $('#backdrop');
  let x0 = 0, y0 = 0, dy = 0, armed = false, dragging = false, trail = [];
  el.addEventListener('touchstart', (ev) => {
    const body = ev.target.closest('.sheet-body');
    armed = ev.touches.length === 1 && (!body || body.scrollTop <= 0);
    dragging = false; dy = 0;
    x0 = ev.touches[0].clientX; y0 = ev.touches[0].clientY; trail = [];
  }, { passive: true });
  el.addEventListener('touchmove', (ev) => {
    if (!armed) return;
    const x = ev.touches[0].clientX - x0, y = ev.touches[0].clientY - y0;
    if (!dragging) {
      if (y < -6 || Math.abs(x) > 10) { armed = false; return; } // scrolling up, or sideways
      if (y < 10 || Math.abs(x) > y) return;
      dragging = true;
      el.style.transition = shade.style.transition = 'none';
    }
    ev.preventDefault();
    dy = Math.max(0, y);
    trail.push([ev.timeStamp, dy]); while (trail.length > 2 && ev.timeStamp - trail[0][0] > 100) trail.shift();
    el.style.transform = `translateY(${dy}px)`;
    shade.style.opacity = String(1 - Math.min(1, dy / el.offsetHeight));
  }, { passive: false });
  const end = (ev) => {
    armed = false;
    if (!dragging) return;
    dragging = false;
    // A quick flick closes too: speed over the last tenth of a second, in px per ms.
    const [t1, y1] = trail[0] ?? [0, dy], [t2, y2] = trail[trail.length - 1] ?? [1, dy];
    const fast = (y2 - y1) / Math.max(1, t2 - t1) > 0.4;
    el.style.transition = shade.style.transition = el.style.transform = shade.style.opacity = '';
    if (dy > Math.min(140, el.offsetHeight * 0.25) || (fast && dy > 40)) dismissSheet();
  };
  el.addEventListener('touchend', end);
  el.addEventListener('touchcancel', (ev) => { dy = 0; end(ev); });
})();

document.addEventListener('input', (ev) => {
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
      $('#sheet .amount-hint').textContent = sheetHint();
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
  }
});

document.addEventListener('change', async (ev) => {
  const id = ev.target.dataset?.budget;
  if (id === '__simple') {
    const v = Number(ev.target.value.replace(/[^0-9]/g, ''));
    if (v > 0) state.budget.simple = v; else delete state.budget.simple;
    ev.target.value = v > 0 ? num(v) : '';
    state.budget.startMonth ??= monthOf(new Date());
    await saveBudget();
    const el = $('#budget-summary'); if (el) el.innerHTML = budgetSummary(null);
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
      if (raw === '' || v === (state.budget.standard[id] ?? 0)) delete o[id]; else o[id] = v;
      if (!Object.keys(o).length) delete state.budget.overrides[month];
      ev.target.value = id in o ? num(o[id]) : '';
      ev.target.closest('.row')?.classList.toggle('is-over', id in o);
      $('#budget-reset')?.toggleAttribute('hidden', !state.budget.overrides[month]);
    } else {
      if (v > 0) state.budget.standard[id] = v; else delete state.budget.standard[id];
      ev.target.value = state.budget.standard[id] ? num(state.budget.standard[id]) : '';
    }
    state.budget.startMonth ??= monthOf(new Date());
    await saveBudget();
    // Update only the total: re-rendering would steal focus from the next field being typed in.
    const el = $('#budget-summary'); if (el) el.innerHTML = budgetSummary(month || null);
  }
});

$('#file-eb').addEventListener('change', (ev) => { const f = ev.target.files[0]; ev.target.value = ''; if (f) importExpenseBookFile(f); });
$('#file-restore').addEventListener('change', (ev) => { const f = ev.target.files[0]; ev.target.value = ''; if (f) restoreFile(f); });

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && (sheet || rsheet || csheet || ysheet)) { dismissSheet(); return; }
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
  if (sheet || rsheet || csheet || ysheet) return;
  await postRecurring(); // and refresh "today": it may be past midnight
  const record = startOnRecord() && state.entries.length > 0 && hiddenAt > 0 && Date.now() - hiddenAt >= AWAY_MS;
  if (record) { state.tab = 'today'; state.settingsView = 'main'; state.homeView = 'main'; }
  render();
  if (record && !(sheet || rsheet || csheet || ysheet)) openSheet(null);
});

// ---------- first run ----------
// Three short steps for someone opening the app for the first time: what it is for,
// one monthly amount, and where recurring payments go. Never shown once there are records.
let welcome = null; // { step: 1..3, amountText }
const needsWelcome = () => !state.settings.welcomed && !state.entries.length;

function welcomeMarkup() {
  const dots = [1, 2, 3].map((n) => `<i class="${n === welcome.step ? 'on' : ''}"></i>`).join('');
  const head = `<div class="wl-top"><span class="wl-dots" aria-label="${welcome.step} / 3">${dots}</span><button class="text-btn" data-action="wl-done">スキップ</button></div>`;
  if (welcome.step === 1) return `${head}
    <div class="wl-body">
      <img class="wl-icon" src="icons/icon-180.png" alt="">
      <h1>Money Atlas へようこそ</h1>
      <p>使ったお金を記録して、ムダを減らし、自分を育てることにお金を回すための家計簿です。</p>
      <p class="wl-k">記録するときに、3つから選びます</p>
      <div class="wl-tags">
        <div><b class="tag-need">NEED</b><span>${TAG_HINT.need}</span></div>
        <div><b class="tag-grow">GROW</b><span>${TAG_HINT.grow}</span></div>
        <div><b class="tag-waste">WASTE</b><span>${TAG_HINT.waste}</span></div>
      </div>
      <p>Home には、自分で選んで使ったお金のうち GROW がどれだけかが出ます。この割合を少しずつ増やしていくのが目標です。</p>
    </div>
    <div class="wl-foot"><button class="btn primary block" data-action="wl-next">次へ</button></div>`;
  if (welcome.step === 2) return `${head}
    <div class="wl-body">
      <h1>1か月に使うお金は？</h1>
      <p>食費や日用品など、ふだんの出費に使う金額です。家賃やサブスクは入れません。</p>
      <label class="wl-amount"><span class="yen">¥</span><input id="wl-amount" inputmode="numeric" data-wfield="amountText" value="${welcome.amountText ? num(Number(welcome.amountText)) : ''}" placeholder="50,000" aria-label="1か月に使うお金"></label>
      <p class="note">この金額から、今日あといくら使えるかを毎日出します。あとで Settings の「カテゴリと予算」で変えたり、カテゴリごとに分けたりできます。</p>
    </div>
    <div class="wl-foot">
      <button class="btn primary block" data-action="wl-next">次へ</button>
      <button class="text-btn wl-later" data-action="wl-skip-budget">あとで決める</button>
    </div>`;
  return `${head}
    <div class="wl-body">
      <h1>家賃やサブスクは？</h1>
      <p>Recurring に登録しておくと、支払日に自動で記録されます。サブスクは更新の数日前に Home でお知らせするので、続けるか見直すきっかけになります。</p>
      <p class="note">使い方は、いつでも Settings の「使い方」で見られます。</p>
    </div>
    <div class="wl-foot">
      <button class="btn primary block" data-action="wl-recurring">Recurring に登録する</button>
      <button class="text-btn wl-later" data-action="wl-done">あとで（記録をはじめる）</button>
    </div>`;
}

function showWelcome() {
  let el = $('#welcome');
  if (!welcome) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'welcome'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'はじめに');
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
