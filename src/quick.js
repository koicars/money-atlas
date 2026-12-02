// One-tap favourites and the yearly review. Pure functions over plain data, so they are easy to test.

import { monthly } from './recurring.js';

const DAY = 864e5;

/**
 * Combinations the user records again and again (same category, amount and memo) in the
 * last `days` days, most frequent first. They become one-tap buttons in the record sheet.
 * Entries posted by recurring items are left out: those record themselves.
 */
export function favourites(entries, today, { days = 90, min = 3, limit = 6 } = {}) {
  const since = new Date(new Date(today + 'T00:00:00').getTime() - days * DAY).toISOString().slice(0, 10);
  const groups = new Map();
  for (const e of entries) {
    if (e.date < since || e.date > today || e.recurringId || !(e.amount > 0)) continue;
    const key = `${e.categoryId}|${e.amount}|${(e.memo ?? '').trim()}`;
    const g = groups.get(key) ?? { categoryId: e.categoryId, amount: e.amount, memo: (e.memo ?? '').trim(), count: 0, last: '', tags: {} };
    g.count++;
    if (e.date > g.last) g.last = e.date;
    g.tags[e.tag ?? 'none'] = (g.tags[e.tag ?? 'none'] ?? 0) + 1;
    groups.set(key, g);
  }
  return [...groups.values()]
    .filter((g) => g.count >= min)
    .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last))
    .slice(0, limit)
    .map(({ tags, ...g }) => {
      const tag = Object.entries(tags).sort((a, b) => b[1] - a[1])[0][0];
      return { ...g, tag: tag === 'none' ? null : tag };
    });
}

/** The year at a glance: totals, NEED/GROW/WASTE, the previous year, top categories, subscriptions per year. */
export function yearReview(entries, recurring, year) {
  const y = String(year), prev = String(year - 1);
  const sum = (yy) => {
    const t = { total: 0, need: 0, grow: 0, waste: 0, none: 0, byCat: {} };
    for (const e of entries) {
      if (!e.date.startsWith(yy)) continue;
      t.total += e.amount;
      t[e.tag ?? 'none'] += e.amount;
      t.byCat[e.categoryId] = (t.byCat[e.categoryId] ?? 0) + e.amount;
    }
    return t;
  };
  const cur = sum(y), last = sum(prev);
  const topCategories = Object.entries(cur.byCat).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([categoryId, amount]) => ({ categoryId, amount }));
  const subscriptionsPerYear = recurring.filter((r) => r.active && r.kind === 'subscription').reduce((s, r) => s + monthly(r) * 12, 0);
  return {
    year, total: cur.total, need: cur.need, grow: cur.grow, waste: cur.waste,
    last: { total: last.total, grow: last.grow, waste: last.waste },
    topCategories, subscriptionsPerYear,
  };
}
