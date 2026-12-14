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
// "Saldo al 30/09/2026" and "Saldo al 31/10/2026" above the table: the earlier one is the opening balance
// (and a table with a single "Importe" column and no balance column, whose balance lines start with their date)
{
  const H = [[40, 'FECHA'], [100, 'CONCEPTO'], ['R:380', 'DEBITOS'], ['R:460', 'CREDITOS'], ['R:540', 'SALDO']];
  const mv = [[[40, '02/10/2026'], [100, 'TRANSFERENCIA RECIBIDA'], ['R:460', '250.000,00'], ['R:540', '350.000,00']], [[40, '05/10/2026'], [100, 'PAGO SERVICIOS'], ['R:380', '50.000,00'], ['R:540', '300.000,00']]];
  const cases = {
    'saldo al 30/09 y saldo al 31/10 arriba de la tabla': page([[[40, 'Saldo al 30/09/2026'], ['R:300', '100.000,00']], [[40, 'Saldo al 31/10/2026'], ['R:300', '300.000,00']], H, ...mv]),
    'saldo al 31/10 antes que saldo al 30/09 arriba de la tabla': page([[[40, 'Saldo al 31/10/2026'], ['R:300', '300.000,00']], [[40, 'Saldo al 30/09/2026'], ['R:300', '100.000,00']], H, ...mv]),
    'columna Importe sin saldo, saldos con fecha': page([[[40, 'FECHA'], [100, 'CONCEPTO'], ['R:450', 'IMPORTE']], [[40, '30/09/2026'], [100, 'SALDO ANTERIOR'], ['R:450', '100.000,00']],
      [[40, '02/10/2026'], [100, 'TRANSFERENCIA RECIBIDA'], ['R:450', '250.000,00']], [[40, '05/10/2026'], [100, 'PAGO SERVICIOS'], ['R:450', '-50.000,00']], [[40, '31/10/2026'], [100, 'SALDO FINAL'], ['R:450', '300.000,00']]]),
  };
  for (const [name, pages] of Object.entries(cases)) {
    const res = P.parse(pages), c = res.check, bad = [];
    if (res.rows.length !== 2) bad.push(`rows ${res.rows.length}/2`);
    if (c.state !== 'ok') bad.push('check ' + c.state);
    if (!near(c.opening, 100000) || !near(c.closing, 300000)) bad.push(`saldos ${c.opening} / ${c.closing}`);
    if (bad.length) fails++;
    console.log((bad.length ? 'FAIL ' : 'ok   ') + name + (bad.length ? '\n      ' + bad.join('\n      ') : ''));
  }
}
// a movement on two lines with its amounts on the second one, in a statement with wide line spacing (16 and 20 points)
for (const dy of [16, 20]) {
  const out = []; let y = 800;
  for (const ln of [[[40, 'FECHA'], [100, 'CONCEPTO'], ['R:380', 'DEBITOS'], ['R:460', 'CREDITOS'], ['R:540', 'SALDO']], [[100, 'SALDO ANTERIOR'], ['R:540', '100.000,00']],
    [[40, '02/10/2026'], [100, 'TRANSFERENCIA RECIBIDA'], ['R:460', '250.000,00'], ['R:540', '350.000,00']], [[40, '05/10/2026'], [100, 'TRANSFERENCIA A']],
    [[100, 'NOMBRE EJEMPLO'], ['R:380', '50.000,00'], ['R:540', '300.000,00']], [[100, 'SALDO FINAL'], ['R:540', '300.000,00']]]) {
    for (const [x, s] of ln) { const w = s.length * 4.4; out.push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y, w } : { str: s, x, y, w }); } y -= dy;
  }
  const res = P.parse([out]), r = res.rows[1];
  const ok = res.check.state === 'ok' && res.rows.length === 2 && r && r.date === '2026-10-05' && r.desc === 'TRANSFERENCIA A NOMBRE EJEMPLO';
  if (!ok) fails++;
  console.log((ok ? 'ok   ' : 'FAIL ') + `amounts on the line below the date, ${dy} points apart`);
}
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
