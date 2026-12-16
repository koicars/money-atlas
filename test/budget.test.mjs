import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, daysInMonth, budgetFor, carryInto, todaySummary, tagTotals, growShare, everydayBudget, carryIn, fundStatus } from '../src/budget.js';

const cats = [
  { id: 'food', kind: 'variable', carryover: 'reset' },
  { id: 'hobby', kind: 'variable', carryover: 'surplus' },
  { id: 'clothing', kind: 'sinking', carryover: 'both' },
];
const e = (date, categoryId, amount, tag = 'need') => ({ date, categoryId, amount, tag });

test('month helpers', () => {
  assert.equal(addMonths('2026-11', 2), '2027-01');
  assert.equal(addMonths('2026-01', -1), '2025-12');
  assert.equal(daysInMonth('2026-02'), 28);
  assert.equal(daysInMonth('2028-02'), 29);
});

test('budgetFor uses the month override, else the standard', () => {
  const b = { standard: { food: 20000 }, overrides: { '2026-12': { food: 30000 } } };
  assert.equal(budgetFor(b, 'food', '2026-11'), 20000);
  assert.equal(budgetFor(b, 'food', '2026-12'), 30000);
  assert.equal(budgetFor(b, 'hobby', '2026-11'), 0);
});

test('carry-over: reset never carries, surplus keeps only leftovers, both keeps overspend too', () => {
  const b = { startMonth: '2026-09', standard: { food: 10000, hobby: 10000, clothing: 5000 } };
  const entries = [
    e('2026-09-10', 'food', 2000), e('2026-09-10', 'hobby', 4000), e('2026-09-10', 'clothing', 20000),
    e('2026-10-10', 'hobby', 15000),
  ];
  assert.equal(carryInto(b, cats[0], entries, '2026-11'), 0);
  // hobby: Sep leaves 6000; Oct 6000+10000-15000 = 1000
  assert.equal(carryInto(b, cats[1], entries, '2026-11'), 1000);
  // clothing: Sep 5000-20000 = -15000; Oct -15000+5000 = -10000
  assert.equal(carryInto(b, cats[2], entries, '2026-11'), -10000);
  assert.equal(carryInto(b, cats[1], entries, '2026-09'), 0, 'nothing carries into the start month');
});

test('surplus never goes negative even after a big overspend', () => {
  const b = { startMonth: '2026-09', standard: { hobby: 10000 } };
  const entries = [e('2026-09-01', 'hobby', 50000)];
  assert.equal(carryInto(b, cats[1], entries, '2026-10'), 0);
});

test("today's allowance spreads this morning's balance over the days left", () => {
  const budget = { startMonth: '2026-11', standard: { food: 30000, hobby: 0, clothing: 5000 } };
  const entries = [
    e('2026-11-01', 'food', 10000),
    e('2026-11-26', 'food', 800),        // spent today
    e('2026-11-02', 'clothing', 48900),  // sinking: ignored
  ];
  const s = todaySummary({ budget, categories: cats, entries, today: '2026-11-26' });
  assert.equal(s.budget, 30000);
  assert.equal(s.spent, 10800);
  assert.equal(s.left, 19200);
  assert.equal(s.daysLeft, 5);
  // (30000 - 10000) / 5 = 4000, minus 800 spent today
  assert.equal(s.today, 3200);
});

test('allowance can go negative when overspent', () => {
  const budget = { startMonth: '2026-11', standard: { food: 1000 } };
  const s = todaySummary({ budget, categories: cats, entries: [e('2026-11-30', 'food', 5000)], today: '2026-11-30' });
  assert.equal(s.today, -4000);
});

test('tag totals for a month and a year', () => {
  const entries = [e('2026-11-01', 'food', 100), e('2026-11-02', 'food', 50, 'waste'), e('2025-01-01', 'food', 7, 'grow'), e('2026-10-01', 'food', 9, null)];
  assert.deepEqual(tagTotals(entries, '2026-11'), { need: 100, grow: 0, waste: 50, none: 0, total: 150 });
  assert.equal(tagTotals(entries, '2026').total, 159);
});

test('GROW share over the last 12 months, this month included', () => {
  const entries = [
    { date: '2026-12-03', amount: 1000, tag: 'grow' },
    { date: '2026-06-10', amount: 3000, tag: 'need' },
    { date: '2026-01-01', amount: 1000, tag: null },
    { date: '2026-02-01', amount: 80000, tag: 'need', categoryId: 'rent' }, // fixed: left out
    { date: '2025-12-31', amount: 9000, tag: 'grow' }, // 13 months back: left out
    { date: '2027-01-01', amount: 9000, tag: 'grow' }, // after the month: left out
  ];
  {
    const r = growShare(entries, '2026-12', new Set(['rent']));
    assert.equal(r.grow, 1000); assert.equal(r.total, 5000); assert.equal(r.share, 0.2);
    assert.equal(r.wasteShare, r.waste / r.total);
  }
  assert.equal(growShare(entries, '2026-12').total, 85000);
  assert.equal(growShare(entries, '2025-12').share, 1);
  assert.equal(growShare([], '2026-12').share, null);
});

test('one overall budget is used only while no category has its own', () => {
  const categories = [{ id: 'food', kind: 'variable' }, { id: 'hobby', kind: 'variable' }, { id: 'rent', kind: 'fixed' }];
  const month = '2026-12';
  assert.equal(everydayBudget({ budget: { standard: {}, simple: 60000 }, categories, entries: [], month }), 60000);
  assert.equal(everydayBudget({ budget: { standard: { food: 30000 }, simple: 60000 }, categories, entries: [], month }), 30000);
  assert.equal(everydayBudget({ budget: { standard: {} }, categories, entries: [], month }), 0);
  const s = todaySummary({ budget: { standard: {}, simple: 31000 }, categories, entries: [], today: '2026-12-01' });
  assert.equal(s.today, 1000);
});

test('the chosen way of budgeting wins over what happens to be filled in', () => {
  const categories = [{ id: 'food', kind: 'variable' }, { id: 'hobby', kind: 'variable' }];
  const month = '2026-12';
  const budget = { standard: { food: 30000, hobby: 5000 }, simple: 60000 };
  assert.equal(everydayBudget({ budget: { ...budget, by: 'total' }, categories, entries: [], month }), 60000);
  assert.equal(everydayBudget({ budget: { ...budget, by: 'category' }, categories, entries: [], month }), 35000);
  assert.equal(everydayBudget({ budget: { standard: {}, simple: 60000, by: 'category' }, categories, entries: [], month }), 0);
});

test('one overall amount can be changed for a single month', () => {
  const categories = [{ id: 'food', kind: 'variable' }];
  const budget = { by: 'total', simple: 60000, standard: {}, overrides: { '2026-12': { __simple: 80000 } } };
  assert.equal(everydayBudget({ budget, categories, entries: [], month: '2026-12' }), 80000);
  assert.equal(everydayBudget({ budget, categories, entries: [], month: '2027-01' }), 60000);
  // Switched to budgets by category, the month's overall amount is not used.
  assert.equal(everydayBudget({ budget: { ...budget, by: 'category', standard: { food: 30000 } }, categories, entries: [], month: '2026-12' }), 30000);
  // It carries over like any other month.
  const carry = { ...budget, carry: { on: true, from: '2026-12' } };
  assert.equal(everydayBudget({ budget: carry, categories, entries: [e('2026-12-05', 'food', 50000)], month: '2027-01' }), 60000 + 30000);
});

test('carry-over off: the everyday budget is only what was set', () => {
  const budget = { by: 'total', simple: 60000, standard: {}, startMonth: '2026-09', carry: { on: false } };
  const entries = [e('2026-10-05', 'food', 20000)];
  assert.equal(everydayBudget({ budget, categories: cats, entries, month: '2026-11' }), 60000);
});

test('carry-over on: leftovers pile up, an over-budget month passes on nothing', () => {
  const budget = { by: 'total', simple: 60000, standard: {}, carry: { on: true, from: '2026-09' } };
  const entries = [
    e('2026-09-05', 'food', 50000),     // Sep leaves 10000
    e('2026-09-06', 'clothing', 90000), // sinking: not everyday
    e('2026-10-05', 'food', 55000),     // Oct: 60000 + 10000 - 55000 = 15000
    e('2026-11-05', 'hobby', 80000),    // Nov: 60000 + 15000 - 80000 < 0 → 0
  ];
  const args = (month) => ({ budget, categories: cats, entries, month });
  assert.equal(carryIn(args('2026-09')), 0, 'the first counted month receives nothing');
  assert.equal(carryIn(args('2026-10')), 10000);
  assert.equal(everydayBudget(args('2026-11')), 75000);
  assert.equal(carryIn(args('2026-12')), 0, 'no debt after going over');
  assert.equal(everydayBudget(args('2027-01')), 120000, 'Dec had no spending: 60000 carried');
});

test('carry-over works the same with budgets by category, and one category carry does not double it', () => {
  const budget = { by: 'category', standard: { food: 30000, hobby: 10000 }, startMonth: '2026-09', carry: { on: true, from: '2026-10' } };
  const entries = [e('2026-10-05', 'food', 25000), e('2026-10-06', 'hobby', 4000)]; // 11000 left
  const s = todaySummary({ budget, categories: cats, entries, today: '2026-11-01' });
  assert.equal(s.budget, 51000);
});

test('a fund counts from the month its switch was turned on, not from old purchases', () => {
  // Budgeting began in May, when a ¥117,000 coat was bought; the fund was switched on in December.
  const budget = { startMonth: '2026-05', standard: { clothing: 12000 } };
  const fund = { id: 'clothing', kind: 'sinking', carryover: 'both', fundFrom: '2026-12' };
  const entries = [e('2026-05-20', 'clothing', 117000), e('2026-12-03', 'clothing', 4000)];
  assert.equal(carryInto(budget, fund, entries, '2026-12'), 0);
  const dec = fundStatus({ budget, category: fund, entries, month: '2026-12' });
  assert.equal(dec.balance, 8000);
  assert.equal(dec.shown, true);
  // Nothing spent in January: 8,000 carried + 12,000.
  assert.equal(fundStatus({ budget, category: fund, entries, month: '2027-01' }).balance, 20000);
  // Older data without fundFrom still counts from startMonth.
  assert.equal(carryInto(budget, { ...fund, fundFrom: undefined }, entries, '2026-06'), 12000 - 117000);
});

test('a fund may go below zero and fills up again; the goal shows months to go', () => {
  const budget = { startMonth: '2026-01', standard: { clothing: 10000 } };
  const fund = { id: 'clothing', kind: 'sinking', carryover: 'both', fundFrom: '2026-10', goal: { name: 'コート', amount: 120000 } };
  const entries = [e('2026-10-05', 'clothing', 30000)];
  const oct = fundStatus({ budget, category: fund, entries, month: '2026-10' });
  assert.equal(oct.balance, -20000);
  assert.equal(oct.progress, 0);
  assert.equal(oct.monthsToGoal, 14); // (120,000 + 20,000) / 10,000
  const dec = fundStatus({ budget, category: fund, entries, month: '2026-12' });
  assert.equal(dec.balance, 0);
  assert.equal(dec.monthsToGoal, 12);
  const full = fundStatus({ budget: { ...budget, standard: { clothing: 200000 } }, category: fund, entries: [], month: '2026-10' });
  assert.equal(full.progress, 1);
  assert.equal(full.monthsToGoal, null, 'reached');
});

test('a ¥0 fund that was never switched on here has no balance to show', () => {
  const budget = { startMonth: '2026-01', standard: {} };
  const travel = { id: 'travel', kind: 'sinking', carryover: 'both' };
  const s = fundStatus({ budget, category: travel, entries: [e('2026-03-01', 'travel', 50000)], month: '2026-03' });
  assert.equal(s.shown, false);
  assert.equal(s.goal, null);
  assert.equal(s.monthsToGoal, null);
});
