// Data behind the Insights charts. Pure functions over plain data, so they are easy to test.

import { addMonths, budgetFor, carryInto, spentByCategory, everydayBudget } from './budget.js';

/** The month's spending by category, largest first, with each one's share and budget. */
export function breakdown(entries, categories, budget, month) {
  const spent = spentByCategory(entries, month);
  const total = Object.values(spent).reduce((s, v) => s + v, 0);
  // With one overall budget, everyday categories keep their old amounts but none of them counts.
  const counts = (c) => c.kind === 'sinking' || (c.kind === 'variable' && budget.by !== 'total');
  return categories
    .filter((c) => spent[c.id] || (!c.archived && counts(c) && budgetFor(budget, c.id, month)))
    .map((c) => {
      const amount = spent[c.id] ?? 0;
      // Everyday leftovers carry over as one sum (budget.carry), so only sinking funds carry here,
      // and only while something is set aside each month: with nothing set aside there is no fund.
      const set = budgetFor(budget, c.id, month);
      const limit = !counts(c) ? 0 : c.kind === 'sinking' ? (set > 0 ? set + carryInto(budget, c, entries, month) : 0) : set;
      return { category: c, amount, share: total ? amount / total : 0, limit, over: limit > 0 && amount > limit };
    })
    .sort((a, b) => b.amount - a.amount);
}

/**
 * Everyday ('variable') spending for the `n` months ending with `endMonth`, oldest first, split by
 * category, with each month's everyday budget (carry-over included): [{ month, byCat, total, budget }].
 * Months before `from` (when budgeting started) have no budget. With `only`, just that category,
 * measured against its own budget when the budget is set per category (`byCategory`).
 */
export function everydaySeries({ entries, skips = [], categories, budget, endMonth, n = 12, only = null, byCategory = false, from = null }) {
  const ids = new Set(categories.filter((c) => c.kind === 'variable' && !c.archived).map((c) => c.id));
  const start = addMonths(endMonth, -(n - 1));
  const rows = new Map();
  for (let m = start; m <= endMonth; m = addMonths(m, 1)) rows.set(m, { month: m, byCat: {}, total: 0, budget: 0 });
  for (const e of entries) {
    if (!ids.has(e.categoryId) || (only && e.categoryId !== only)) continue;
    const r = rows.get(e.date.slice(0, 7));
    if (!r) continue;
    r.byCat[e.categoryId] = (r.byCat[e.categoryId] ?? 0) + e.amount;
    r.total += e.amount;
  }
  for (const r of rows.values()) {
    if (!from || r.month < from) continue;
    r.budget = !only ? everydayBudget({ budget, categories, entries, skips, month: r.month }) : byCategory ? budgetFor(budget, only, r.month) : 0;
  }
  return [...rows.values()];
}
