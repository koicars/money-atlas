import { test } from 'node:test';
import assert from 'node:assert/strict';
import { L, setLang, resolveLang, count, monthLabel, monthShort, dayLabel, dayWithWeekday, listDay, categoryName } from '../src/i18n.js';

test('L picks the language', () => {
  setLang('ja'); assert.equal(L('保存', 'Save'), '保存');
  setLang('en'); assert.equal(L('保存', 'Save'), 'Save');
  setLang('ja');
});

test('a chosen language wins over the device', () => {
  assert.equal(resolveLang('en'), 'en');
  assert.equal(resolveLang('ja'), 'ja');
});

test('counts and dates read naturally in both', () => {
  setLang('en');
  assert.equal(count(1, '件', 'record'), '1 record');
  assert.equal(count(1200, '件', 'record'), '1,200 records');
  assert.equal(monthLabel('2026-12'), 'December 2026');
  assert.equal(monthShort('2026-03'), 'Mar');
  assert.equal(dayLabel('2026-12-03', '2026'), 'Dec 3');
  assert.equal(dayLabel('2025-12-03', '2026'), 'Dec 3, 2025');
  assert.equal(dayWithWeekday('2026-12-13'), 'Sun, Dec 13');
  assert.equal(listDay('2026-12-13', '2026-12-20'), 'Sun, 13');
  setLang('ja');
  assert.equal(count(3, '件', 'record'), '3 件');
  assert.equal(monthLabel('2026-12'), '2026年12月');
  assert.equal(dayLabel('2025-12-03', '2026'), '2025年12月3日');
  assert.equal(dayWithWeekday('2026-12-13'), '12月13日（日）');
  assert.equal(listDay('2026-12-13', '2026-12-20'), '13日（日）');
  assert.equal(listDay('2026-11-13', '2026-12-20'), '11月13日（金）');
});

test('built-in categories are translated only while they keep their name', () => {
  setLang('en');
  assert.equal(categoryName({ id: 'food', name: '食費' }), 'Food');
  assert.equal(categoryName({ id: 'food', name: 'ごはん' }), 'ごはん');
  assert.equal(categoryName({ id: 'c-x1', name: '食費' }), '食費');
  setLang('ja');
  assert.equal(categoryName({ id: 'food', name: '食費' }), '食費');
});
