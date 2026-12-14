// Made-up bank account statements with the balances printed again above the table, the way banks do it
// (one line with $ and U$S, a grid of headings with the amounts under them, amounts with no thousands separators,
// a trailing minus, a dollar account). Every name and amount is invented. Each must close with the right opening and closing.
const P = require('../public/resumen.js');
let fails = 0;
const r2 = v => Math.round(v * 100) / 100;
const sep = v => Math.abs(v).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, '#').replace('.', ',').replace(/#/g, '.');
const nosep = v => Math.abs(v).toFixed(2).replace('.', ',');
function page(lines) { const out = []; let y = 800; for (const ln of lines) { for (const [x, s] of ln) { if (s == null) continue; const w = s.length * 4.4; out.push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y, w } : { str: s, x, y, w }); } y -= 12; } return [out]; }
const MOVES = [[2, 'TRANSFERENCIA RECIBIDA', 250000], [5, 'PAGO SERVICIOS', -18430.5], [9, 'COMPRA DEBITO SUPERMERCADO', -64120.75], [14, 'IMPUESTO LEY 25413', -1250.33], [20, 'EXTRACCION CAJERO', -40000], [27, 'ACREDITACION HABERES', 1180000]];
function statement(o) {
  const open = o.open, num = o.num || sep, cur = o.cur || '$';
  let bal = open; const rows = [];
  for (const [d, desc, a] of MOVES) { const v = o.scale ? r2(a * o.scale) : a; bal = r2(bal + v); rows.push([d, desc, v, bal]); }
  const close = bal, L = [[[40, 'Banco Ejemplo S.A. - resumen sintetico para pruebas']], [[40, o.title || 'CAJA DE AHORRO EN PESOS']]];
  if (o.top === 'linea') L.push([[40, 'Saldo anterior'], [200, cur], ['R:300', num(open)], ...(o.both ? [[340, 'U$S'], ['R:420', '0,00']] : [])], [[40, 'Saldo al 30/10/2026'], [200, cur], ['R:300', num(close)]]);
  if (o.top === 'grilla') L.push([[40, 'Saldo anterior'], [150, 'Débitos'], [250, 'Créditos'], [350, 'Saldo actual']],
    [['R:110', num(open)], ['R:200', num(-rows.filter(r => r[2] < 0).reduce((a, r) => a + r[2], 0))], ['R:310', num(rows.filter(r => r[2] > 0).reduce((a, r) => a + r[2], 0))], ['R:420', num(close)]]);
  const neg = v => (v < 0 ? (o.trailing ? num(v) + '-' : '-' + num(v)) : num(v));
  if (o.single) {
    L.push([[40, 'FECHA'], [100, 'CONCEPTO'], ['R:450', 'IMPORTE'], ['R:540', 'SALDO']]);
    if (!o.noTableOpening) L.push([[100, 'SALDO ANTERIOR'], ['R:540', neg(open)]]);
    for (const [d, desc, v, b] of rows) L.push([[40, `${String(d).padStart(2, '0')}/10/2026`], [100, desc], ['R:450', neg(v)], ['R:540', neg(b)]]);
  } else {
    L.push([[40, 'FECHA'], [100, 'CONCEPTO'], ['R:380', 'DEBITOS'], ['R:460', 'CREDITOS'], ['R:540', 'SALDO']]);
    if (!o.noTableOpening) L.push([[100, 'SALDO ANTERIOR'], ['R:540', neg(open)]]);
    for (const [d, desc, v, b] of rows) L.push([[40, `${String(d).padStart(2, '0')}/10/2026`], [100, desc], [v < 0 ? 'R:380' : 'R:460', num(v)], ['R:540', neg(b)]]);
  }
  L.push([[100, 'SALDO FINAL'], ['R:540', neg(close)]]);
  return { pages: page(L), open, close, rows: rows.length };
}
const cases = {
  'saldos arriba en una línea ($)': { open: 152340.1, top: 'linea' },
  'saldos arriba con $ y U$S en la misma línea': { open: 152340.1, top: 'linea', both: true },
  'grilla de saldos arriba': { open: 152340.1, top: 'grilla' },
  'sin separador de miles': { open: 3418207.56, top: 'linea', num: nosep },
  'sin separador de miles y sin saldo anterior en la tabla': { open: 3418207.56, top: 'linea', num: nosep, noTableOpening: true },
  'una columna Importe con signo al final': { open: 152340.1, top: 'linea', single: true, trailing: true },
  'saldo anterior negativo (descubierto) con signo al final': { open: -35210.4, top: 'linea', single: true, trailing: true },
  'saldo anterior en cero': { open: 0, top: 'linea' },
  'cuenta en dólares (U$S arriba)': { open: 1500, top: 'linea', cur: 'U$S', title: 'CAJA DE AHORRO EN DOLARES', scale: 0.001 },
};
const near = (a, b) => a != null && b != null && Math.abs(a - b) < 0.011;
for (const [name, o] of Object.entries(cases)) {
  const s = statement(o), res = P.parse(s.pages), c = res.check, bad = [];
  if (res.kind !== 'cuenta') bad.push('kind ' + res.kind);
  if (res.rows.length !== s.rows) bad.push(`rows ${res.rows.length}/${s.rows}`);
  if (c.state !== 'ok') bad.push('check ' + c.state);
  if (!near(c.opening, s.open)) bad.push(`saldo anterior ${c.opening} / ${s.open}`);
  if (!near(c.closing, s.close)) bad.push(`saldo final ${c.closing} / ${s.close}`);
  if (bad.length) fails++;
  console.log((bad.length ? 'FAIL ' : 'ok   ') + name + (bad.length ? '\n      ' + bad.join('\n      ') : ''));
}
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
