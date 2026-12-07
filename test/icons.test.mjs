import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ICONS, ICON_KEYS, ICON_GROUPS, DEFAULT_ICON_KEYS, iconSvg } from '../src/icons.js';
import { STARTER_CATEGORIES, FIXED_CATEGORIES, EXPENSEBOOK_CATEGORIES, BUILTIN_ORDER } from '../src/model.js';

// Keys are stored on categories: one that disappears would reset someone's chosen icon.
const KEYS_SINCE_0_6 = 'onigiri bowl cart cup beer wine gamepad film music ball dumbbell bottle box train car fuel plane bed scissors sparkle pill heart cross book study pen palette laptop camera shirt shoe gift paw person home bulb phone wifi repeat shield bank wallet sprout tag bus bike ticket tv cake pizza receipt piggy card briefcase baby dog cat plug droplet flame'.split(' ');

test('every icon from earlier versions is still there', () => {
  for (const k of KEYS_SINCE_0_6) assert.ok(ICONS[k], k);
});

test('the picker shows every icon exactly once, by theme', () => {
  const placed = ICON_GROUPS.flatMap((g) => g.keys);
  assert.equal(placed.length, new Set(placed).size, 'no icon in two groups');
  assert.deepEqual([...placed].sort(), [...ICON_KEYS].sort());
  assert.ok(ICON_KEYS.length >= 250, `a wide choice (${ICON_KEYS.length})`);
  for (const g of ICON_GROUPS) assert.ok(g.keys.length >= 10, g.label);
});

test('icons are plain shapes in the current colour', () => {
  for (const [k, inner] of Object.entries(ICONS)) {
    assert.match(inner, /^(<(path|circle|rect|line|polyline|polygon|ellipse) [^<>]*\/>)+$/, k);
    assert.ok(!/on[a-z]+=|script|href/i.test(inner), k);
  }
  assert.match(iconSvg('guitar', 20), /^<svg class="ic" width="20"/);
});

test('starter categories: general, short enough for the record buttons, each with an icon and a place', () => {
  const ids = STARTER_CATEGORIES.map((c) => c.id);
  assert.equal(ids.length, new Set(ids).size);
  for (const c of STARTER_CATEGORIES) {
    if (c.kind !== 'fixed') assert.ok([...c.name].length <= 4, c.name);
    assert.ok(ICONS[DEFAULT_ICON_KEYS[c.id]], `icon for ${c.id}`);
  }
  for (const c of [...STARTER_CATEGORIES, ...FIXED_CATEGORIES, ...Object.values(EXPENSEBOOK_CATEGORIES)]) {
    assert.ok(BUILTIN_ORDER.includes(c.id), `order for ${c.id}`);
  }
  assert.ok(!ids.some((id) => ['design', 'car', 'cafe'].includes(id)), 'no personal categories');
});
