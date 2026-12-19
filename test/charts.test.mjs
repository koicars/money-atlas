import { test } from 'node:test';
import assert from 'node:assert/strict';
import { everydaySeries, breakdown } from '../src/charts.js';

const cats = [
  { id: 'food', kind: 'variable', carryover: 'reset' },
  { id: 'housing', kind: 'fixed', carryover: 'reset' },
  { id: 'clothing', kind: 'sinking', carryover: 'both' },
];
const e = (date, categoryId, amount, tag = 'need') => ({ date, categoryId, amount, tag });

test('everydaySeries: everyday spending per month by category, with each month\'s budget', () => {
  const cats = [{ id: 'food', kind: 'variable' }, { id: 'hobby', kind: 'variable' }, { id: 'old', kind: 'variable', archived: true }, { id: 'housing', kind: 'fixed' }, { id: 'clothing', kind: 'sinking' }];
  const budget = { by: 'category', standard: { food: 30000, hobby: 5000 }, overrides: { '2026-11': { food: 40000 } }, startMonth: '2026-10' };
  const entries = [
    e('2026-11-02', 'food', 1000), e('2026-11-09', 'hobby', 6000), e('2026-11-03', 'housing', 90000), e('2026-11-04', 'clothing', 50000), e('2026-11-05', 'old', 7),
    e('2026-09-01', 'food', 500), e('2025-01-01', 'food', 9),
  ];
  const s = everydaySeries({ entries, categories: cats, budget, endMonth: '2026-11', n: 3, from: '2026-10' });
  assert.deepEqual(s.map((r) => r.month), ['2026-09', '2026-10', '2026-11']);
  assert.deepEqual(s[2].byCat, { food: 1000, hobby: 6000 }, 'fixed, saving-up and deleted categories are left out');
  assert.equal(s[2].total, 7000);
  assert.equal(s[2].budget, 45000, 'the month\'s own amount counts');
  assert.equal(s[1].budget, 35000);
  assert.equal(s[0].budget, 0, 'no budget before budgeting started');
  assert.equal(s[0].total, 500);
});

test('everydaySeries for one category measures it against its own budget', () => {
  const cats = [{ id: 'food', kind: 'variable' }, { id: 'hobby', kind: 'variable' }];
  const entries = [e('2026-11-02', 'food', 1000), e('2026-11-09', 'hobby', 6000)];
  const byCat = { by: 'category', standard: { food: 30000, hobby: 5000 }, overrides: {}, startMonth: '2026-11' };
  const s = everydaySeries({ entries, categories: cats, budget: byCat, endMonth: '2026-11', n: 1, only: 'hobby', byCategory: true, from: '2026-11' });
  assert.deepEqual(s[0], { month: '2026-11', byCat: { hobby: 6000 }, total: 6000, budget: 5000 });
  const total = { by: 'total', simple: 40000, standard: {}, overrides: {}, startMonth: '2026-11' };
  assert.equal(everydaySeries({ entries, categories: cats, budget: total, endMonth: '2026-11', n: 1, only: 'hobby', from: '2026-11' })[0].budget, 0, 'with one overall amount a category has no budget of its own');
  assert.equal(everydaySeries({ entries, categories: cats, budget: total, endMonth: '2026-11', n: 1, from: '2026-11' })[0].budget, 40000);
});

test('everydaySeries adds the leftover carried over', () => {
  const cats = [{ id: 'food', kind: 'variable' }];
  const budget = { by: 'total', simple: 40000, standard: {}, overrides: {}, startMonth: '2026-10', carry: { on: true, from: '2026-10' } };
  const s = everydaySeries({ entries: [e('2026-10-03', 'food', 30000)], categories: cats, budget, endMonth: '2026-11', n: 2, from: '2026-10' });
  assert.deepEqual(s.map((r) => r.budget), [40000, 50000]);
});

test('breakdown ranks categories with share, budget and overspend', () => {
  const budget = { startMonth: '2026-11', standard: { food: 100, clothing: 500 } };
  const rows = breakdown([e('2026-11-01', 'food', 300), e('2026-11-01', 'housing', 700)], cats, budget, '2026-11');
  assert.deepEqual(rows.map((r) => [r.category.id, r.amount]), [['housing', 700], ['food', 300], ['clothing', 0]]);
  assert.equal(rows[1].share, 0.3);
  assert.equal(rows[1].over, true);
  assert.equal(rows[0].limit, 0, 'fixed costs have no budget');
});

test('breakdown leaves everyday budgets out while one overall amount is used', () => {
  const budget = { startMonth: '2026-11', standard: { food: 100 }, simple: 5000, by: 'total' };
  const rows = breakdown([e('2026-11-01', 'food', 300)], cats, budget, '2026-11');
  assert.equal(rows[0].limit, 0);
  assert.equal(rows[0].over, false);
});

test('a saving-up category with nothing set aside has no fund, so no negative balance', () => {
  const cats = [{ id: 'travel', kind: 'sinking', carryover: 'both' }];
  const budget = { by: 'total', simple: 60000, standard: {}, overrides: {}, startMonth: '2026-10' };
  const entries = [{ date: '2026-10-05', categoryId: 'travel', amount: 30000 }, { date: '2026-12-02', categoryId: 'travel', amount: 5000 }];
  assert.equal(breakdown(entries, cats, budget, '2026-12')[0].limit, 0);
  const funded = { ...budget, standard: { travel: 10000 } };
  assert.equal(breakdown(entries, cats, funded, '2026-12')[0].limit, 10000 + (10000 - 30000) + 10000);
});
