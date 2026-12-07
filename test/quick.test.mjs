import { test } from 'node:test';
import assert from 'node:assert/strict';
import { favourites, combos, byAmount, yearReview } from '../src/quick.js';

const e = (date, categoryId, amount, memo = '', tag = 'need', extra = {}) => ({ date, categoryId, amount, memo, tag, ...extra });

test('favourites: repeated category + amount + memo, most frequent first', () => {
  const entries = [
    e('2026-11-01', 'cafe', 450, 'Cafe'), e('2026-11-05', 'cafe', 450, 'Cafe'), e('2026-11-09', 'cafe', 450, 'Cafe '), e('2026-11-20', 'cafe', 450, 'Cafe'),
    e('2026-11-02', 'food', 780), e('2026-11-03', 'food', 780), e('2026-11-04', 'food', 780, '', 'waste'), e('2026-11-06', 'food', 780, '', 'waste'), e('2026-11-07', 'food', 780, '', 'waste'),
    e('2026-11-02', 'food', 1700), e('2026-11-03', 'food', 1700),                 // only twice
    e('2026-11-01', 'phone', 3000, 'iPhone', 'need', { recurringId: 'r1' }),
    e('2026-11-02', 'phone', 3000, 'iPhone', 'need', { recurringId: 'r1' }),
    e('2026-11-03', 'phone', 3000, 'iPhone', 'need', { recurringId: 'r1' }),       // posted by recurring
    e('2026-06-01', 'cafe', 300, 'Old'), e('2026-06-02', 'cafe', 300, 'Old'), e('2026-06-03', 'cafe', 300, 'Old'), // too old
  ];
  const f = favourites(entries, '2026-11-30');
  assert.deepEqual(f.map((x) => [x.categoryId, x.amount, x.memo, x.count]), [['food', 780, '', 5], ['cafe', 450, 'Cafe', 4]]);
  assert.equal(f[0].tag, 'waste', 'uses the tag given most often');
});

test('byAmount offers recent amounts that start with the digits typed so far', () => {
  const entries = [
    e('2026-11-01', 'food', 750), e('2026-11-02', 'food', 750), e('2026-11-03', 'food', 750),   // 3 times
    e('2026-11-04', 'cafe', 700, 'Cafe'), e('2026-11-05', 'cafe', 700, 'Cafe'),                // twice
    e('2026-11-06', 'books', 7700, 'Kindle'), e('2026-11-07', 'books', 7700, 'Kindle'),        // twice, starts with 7 too
    e('2026-11-08', 'food', 780),                                                              // only once
    e('2026-11-09', 'food', 150), e('2026-11-10', 'food', 150),
    e('2026-11-11', 'phone', 7000, 'iPhone', 'need', { recurringId: 'r1' }),
    e('2026-11-12', 'phone', 7000, 'iPhone', 'need', { recurringId: 'r1' }),                  // posted by recurring
  ];
  const pool = combos(entries, '2026-11-30');
  const pick = (typed) => byAmount(pool, typed).map((x) => `${x.categoryId} ${x.amount}`);
  assert.deepEqual(pick('7'), ['food 750', 'books 7700', 'cafe 700'], 'most used first, then most recent');
  assert.deepEqual(pick('75'), ['food 750']);
  assert.deepEqual(pick('77'), ['books 7700']);
  assert.deepEqual(pick('9'), []);
  assert.deepEqual(pick('0'), [], 'nothing typed yet');
  assert.deepEqual(pick('7×2'), [], 'not while calculating');
  assert.deepEqual(pick('7.5'), []);
});

test('yearReview totals the year, compares with last year, ranks categories', () => {
  const entries = [
    e('2026-01-01', 'food', 100), e('2026-05-01', 'books', 300, '', 'grow'), e('2026-06-01', 'clothing', 50, '', 'waste'),
    e('2025-03-01', 'food', 70), e('2025-03-02', 'clothing', 400, '', 'waste'),
  ];
  const recurring = [
    { active: true, kind: 'subscription', cycle: 'monthly', amount: 1000 },
    { active: true, kind: 'subscription', cycle: 'yearly', amount: 6000 },
    { active: false, kind: 'subscription', cycle: 'monthly', amount: 999 },
    { active: true, kind: 'fixed', cycle: 'monthly', amount: 90000 },
  ];
  const r = yearReview(entries, recurring, 2026);
  assert.equal(r.total, 450);
  assert.equal(r.grow, 300);
  assert.equal(r.waste, 50);
  assert.equal(r.last.waste, 400);
  assert.deepEqual(r.topCategories.map((c) => c.categoryId), ['books', 'food', 'clothing']);
  assert.equal(r.subscriptionsPerYear, 18000);
});
