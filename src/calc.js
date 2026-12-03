// A tiny calculator for the amount keypad: numbers with + − × ÷ and a decimal point.
// No eval: the expression is tokenised and evaluated with the usual precedence (× ÷ before + −).

export const OPS = ['+', '−', '×', '÷'];

/** The value of an expression like "12.5×160" or "3000÷3+200", or NaN when it is not complete. */
export function evaluate(expr) {
  const tokens = String(expr).match(/\d+(?:\.\d*)?|\.\d+|[+−×÷]/g);
  if (!tokens || tokens.join('') !== String(expr)) return NaN;
  // Numbers and operators must alternate, starting and ending with a number.
  for (let i = 0; i < tokens.length; i++) {
    const isOp = OPS.includes(tokens[i]);
    if (isOp === (i % 2 === 0)) return NaN;
  }
  if (tokens.length % 2 === 0) return NaN;
  const vals = [Number(tokens[0])];
  const ops = [];
  for (let i = 1; i < tokens.length; i += 2) {
    const op = tokens[i], n = Number(tokens[i + 1]);
    if (op === '×') vals.push(vals.pop() * n);
    else if (op === '÷') { const a = vals.pop(); vals.push(n === 0 ? NaN : a / n); }
    else { ops.push(op); vals.push(n); }
  }
  let total = vals[0];
  ops.forEach((op, i) => { total = op === '+' ? total + vals[i + 1] : total - vals[i + 1]; });
  return total;
}

/** Yen to record: the expression's value rounded to a whole yen (0 when not a positive number). */
export function toYen(expr) {
  const v = evaluate(expr);
  return Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
}

/** True when the expression has an operator, i.e. it is a calculation and not a plain amount. */
export const isCalculation = (expr) => OPS.some((op) => String(expr).includes(op));

/**
 * Apply one key to the expression. Keys: digits, '00', '.', the four operators, 'del', 'clear', '='.
 * Keeps the expression always sensible: no leading operator, one operator in a row, one point per number.
 */
export function press(expr, key) {
  let e = String(expr ?? '');
  if (e === '0') e = '';
  const last = e.slice(-1);
  const current = e.split(/[+−×÷]/).pop();
  if (key === 'clear') return '0';
  if (key === 'del') return e.length > 1 ? e.slice(0, -1) : '0';
  if (key === '=') {
    const v = evaluate(e);
    if (!Number.isFinite(v)) return e || '0';
    return String(Math.round(v * 100) / 100);
  }
  if (OPS.includes(key)) {
    if (!e) return '0';
    if (OPS.includes(last)) return e.slice(0, -1) + key;
    if (last === '.') return e.slice(0, -1) + key;
    return e + key;
  }
  if (key === '.') {
    if (current.includes('.')) return e || '0';
    return e + (current === '' ? '0.' : '.');
  }
  if (e.length >= 24) return e || '0';
  if (key === '00') return current === '' || current === '0' ? (e || '0') : e + '00';
  if (current === '0') return e.slice(0, -1) + key; // no leading zeros
  return e + key;
}
