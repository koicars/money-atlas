import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, toYen, press, isCalculation } from '../src/calc.js';

test('evaluate follows × ÷ before + −', () => {
  assert.equal(evaluate('12.5×160'), 2000);
  assert.equal(evaluate('3000÷3+200'), 1200);
  assert.equal(evaluate('100+2×3'), 106);
  assert.equal(evaluate('100−20−5'), 75);
  assert.equal(evaluate('780'), 780);
});

test('evaluate rejects incomplete or odd input', () => {
  assert.ok(Number.isNaN(evaluate('12×')));
  assert.ok(Number.isNaN(evaluate('×12')));
  assert.ok(Number.isNaN(evaluate('5÷0')));
  assert.ok(Number.isNaN(evaluate('1+alert(1)')));
});

test('toYen rounds to whole yen and refuses non-positive results', () => {
  assert.equal(toYen('9.99×151.3'), 1511);
  assert.equal(toYen('1000÷3'), 333);
  assert.equal(toYen('500−800'), 0);
  assert.equal(toYen('12×'), 0);
});

test('press builds sensible expressions', () => {
  const type = (keys) => keys.reduce((e, k) => press(e, k), '0');
  assert.equal(type(['1', '2', '.', '5', '×', '1', '6', '0']), '12.5×160');
  assert.equal(type(['×', '5']), '5', 'no leading operator');
  assert.equal(type(['5', '+', '×', '2']), '5×2', 'last operator wins');
  assert.equal(type(['1', '.', '.', '5']), '1.5', 'one point per number');
  assert.equal(type(['.', '5']), '0.5');
  assert.equal(type(['0', '0', '7']), '7', 'no leading zeros');
  assert.equal(type(['1', '2', '×', '3', '=']), '36');
  assert.equal(type(['1', '0', '÷', '3', '=']), '3.33');
  assert.equal(type(['1', '2', 'del', 'del']), '0');
  assert.equal(type(['1', '2', '+', '3', 'clear']), '0');
  assert.equal(type(['5', '00']), '500');
  assert.ok(isCalculation('12×3'));
  assert.ok(!isCalculation('1200'));
});
