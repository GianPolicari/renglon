// Regressions found when reviewing the parser against the previous release: made-up statements that the release read right
// and a later change broke. Every name and amount is invented.
const P = require('../public/resumen.js');
let fails = 0;
const fmt = v => (v < 0 ? '-' : '') + Math.abs(v).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, '#').replace('.', ',').replace(/#/g, '.');
// pages from lines of [x, text] ([x] a left edge, ['R:x'] a right edge); 'BREAK' starts a new page, { gap } leaves space
function pages(spec) {
  const out = [[]]; let y = 800;
  for (const ln of spec) {
    if (ln === 'BREAK') { out.push([]); y = 800; continue; }
    if (ln.gap) { y -= ln.gap; continue; }
    for (const [x, s] of ln) { if (!s) continue; const w = s.length * 4.4; out[out.length - 1].push({ str: s, x: typeof x === 'string' ? +x.slice(2) - w : x, y, w }); }
    y -= 12;
  }
  return out;
}
function report(name, bad) { if (bad.length) fails++; console.log((bad.length ? 'FAIL ' : 'ok   ') + name + (bad.length ? '\n      ' + bad.join('\n      ') : '')); }

// 1a. an account whose movements go on at the top of page 2 (a date alone, then undated movements) with no headings repeated,
// and a second account (same headings) further down the page: the movements above it belong to the first account
{
  const H = [[40, 'Fecha'], [100, 'Descripción'], [330, 'Débito'], [400, 'Crédito'], [470, 'Saldo']];
  const row = (desc, deb, cred, bal) => [[100, desc], deb != null ? ['R:370', fmt(deb)] : [0, ''], cred != null ? ['R:440', fmt(cred)] : [0, ''], ['R:520', fmt(bal)]];
  let bal = 1000; const L = [[[40, 'Banco Ejemplo - Resumen de cuenta']], [[40, 'Período 01/09/2026 al 30/09/2026']], H, [[100, 'Saldo anterior'], ['R:520', fmt(bal)]], [[40, '01/09/2026']]];
  for (let i = 1; i <= 5; i++) { bal += 100; L.push(row('Deposito ' + i, null, 100, bal)); }
  L.push('BREAK', [[40, '15/09/2026']]);
  for (let i = 6; i <= 8; i++) { bal -= 50; L.push(row('Pago ' + i, 50, null, bal)); }
  L.push([[100, 'Saldo final'], ['R:520', fmt(bal)]], [[40, 'CAJA DE AHORRO EN DOLARES']], H, [[100, 'Saldo anterior'], ['R:520', fmt(10)]], [[40, '20/09/2026']], row('Deposito U', null, 5, 15), [[100, 'Saldo final'], ['R:520', fmt(15)]]);
  const res = P.parse(pages(L)), bad = [], acc = res.check.accounts || [];
  if (res.rows.length !== 9) bad.push(`rows ${res.rows.length}/9`);
  if (res.check.state !== 'ok') bad.push('check ' + res.check.state);
  if (acc.length !== 2 || acc[0].count !== 8 || acc[1].count !== 1) bad.push('accounts ' + JSON.stringify(acc.map(a => [a.count, a.state])));
  report('movements at the top of a page go with the account above, not the one whose headings come further down', bad);
}
// 1b. a card whose purchases go on at the top of page 2, with taxes under the last one, and the "Cuotas a vencer" table further down
{
  const H = [[40, 'FECHA'], [100, 'COMPROBANTE'], [180, 'DETALLE DE TRANSACCION'], [420, 'PESOS'], [490, 'DOLARES']];
  const row = (d, ref, desc, a) => [[40, d], [100, ref], [180, desc], ['R:450', fmt(a)]];
  const L = [[[40, 'CIERRE ACTUAL'], [120, '30-Sep-26']], H, [[180, 'SALDO ANTERIOR'], ['R:450', fmt(1000)], ['R:520', fmt(0)]], row('02-Sep-26', '', 'SU PAGO EN PESOS', -1000)];
  let tot = 0; for (let i = 3; i <= 9; i++) { L.push(row(`0${i}-Sep-26`, '12345' + i, 'COMERCIO ' + i, 100)); tot += 100; }
  L.push('BREAK', row('15-Sep-26', '223451', 'TIENDA', 50)); tot += 50;
  L.push([[180, 'DB.RG 5617 30% ( 1000,00 )'], ['R:450', fmt(300)]], [[180, 'IMPUESTO DE SELLOS'], ['R:450', fmt(10)]]); tot += 310;
  L.push([[180, 'SALDO ACTUAL'], ['R:450', fmt(tot)], ['R:520', fmt(0)]], { gap: 20 }, [[40, 'CUOTAS A VENCER']], [[40, 'FECHA'], [180, 'DETALLE'], [420, 'PESOS']]);
  const res = P.parse(pages(L)), bad = [];
  if (res.rows.length !== 11) bad.push(`rows ${res.rows.length}/11`);
  if (res.check.state !== 'ok') bad.push('check ' + res.check.state);
  const perc = P.percepciones(res.rows).total.percepciones;
  if (perc !== 300) bad.push('percepciones ' + perc + '/300');
  report('taxes at the top of a page go with the purchase above, with another table further down', bad);
}
// 2. headings with no description column, or a description heading that is a long phrase, are still the table's headings
{
  const run = H => {
    let bal = 1000; const L = [[[40, 'Banco Ejemplo']], H, [[100, 'Saldo anterior'], ['R:520', fmt(bal)]]];
    for (let i = 1; i <= 4; i++) { bal += 100; L.push([[40, `0${i}/09/2026`], [100, 'Deposito ' + i], ['R:440', fmt(100)], ['R:520', fmt(bal)]]); }
    L.push([[100, 'Saldo final'], ['R:520', fmt(bal)]]);
    return P.parse(pages(L));
  };
  for (const H of [
    [[40, 'Fecha'], [100, 'Comprobante'], [330, 'Débitos'], [400, 'Créditos'], [470, 'Saldo actual']],
    [[40, 'Fecha'], [100, 'Descripción de la operación y comprobante'], [330, 'Débito'], [400, 'Crédito'], [470, 'Saldo']],
    [[40, 'Fecha'], [100, 'Concepto'], [330, 'Débito'], [400, 'Crédito'], [470, 'Saldo actual']],
  ]) {
    const res = run(H), bad = [];
    if (res.rows.length !== 4) bad.push(`rows ${res.rows.length}/4`);
    if (res.check.state !== 'ok') bad.push('check ' + res.check.state);
    report('headings "' + H.map(h => h[1]).join(' | ') + '"', bad);
  }
}
// 3. the title of a second cardholder right under the headings repeated on page 2 is not part of the last purchase of page 1
{
  const H = [[40, 'FECHA'], [100, 'COMPROBANTE'], [180, 'DETALLE DE TRANSACCION'], [420, 'PESOS'], [490, 'DOLARES']];
  const row = (d, ref, desc, a) => [[40, d], [100, ref], [180, desc], ['R:450', fmt(a)]];
  const L = [[[40, 'CIERRE ACTUAL'], [120, '30-Sep-26']], H, [[180, 'SALDO ANTERIOR'], ['R:450', fmt(1000)], ['R:520', fmt(0)]], row('02-Sep-26', '', 'SU PAGO EN PESOS', -1000)];
  let tot = 0; for (let i = 3; i <= 8; i++) { L.push(row(`0${i}-Sep-26`, '12345' + i, 'COMERCIO ' + i, 100)); tot += 100; }
  L.push('BREAK', [[40, 'Banco Ejemplo   Página 2']], H, [[180, 'TARJETA 5678 CONSUMOS DE OTRA PERSONA']]);
  for (let i = 10; i <= 12; i++) { L.push(row(`${i}-Sep-26`, '22345' + i, 'TIENDA ' + i, 50)); tot += 50; }
  L.push([[180, 'IMPUESTO DE SELLOS'], ['R:450', fmt(10)]], [[180, 'SALDO ACTUAL'], ['R:450', fmt(tot + 10)], ['R:520', fmt(0)]]);
  const res = P.parse(pages(L)), bad = [];
  const c8 = res.rows.find(r => /COMERCIO 8/.test(r.desc));
  if (res.rows.length !== 11) bad.push(`rows ${res.rows.length}/11`);
  if (res.check.state !== 'ok') bad.push('check ' + res.check.state);
  if (!c8 || c8.desc !== 'COMERCIO 8') bad.push('desc ' + (c8 && c8.desc));
  if (res.rows[res.rows.length - 1].desc !== 'IMPUESTO DE SELLOS') bad.push('last row ' + res.rows[res.rows.length - 1].desc);
  report('a title under the headings repeated on page 2 is not glued to the last purchase of page 1', bad);
}
// 4. an undated tax with a box beside it ("Pago mínimo 100,00") is still a charge: the box's words do not make it a summary line
{
  const res = P.parse(pages([[[40, 'FECHA'], [100, 'COMPROBANTE'], [170, 'DETALLE DE TRANSACCION'], ['R:420', 'PESOS'], ['R:480', 'DOLARES']], [[170, 'SALDO ANTERIOR'], ['R:420', '1.000,00'], ['R:480', '0,00']],
    [[40, '05-10-26'], [100, '123456'], [170, 'COMPRA'], ['R:420', '500,00']],
    [[170, 'IMPUESTO DE SELLOS'], ['R:420', '10,00'], [500, 'Pago mínimo'], ['R:575', '100,00']],
    [[170, 'SALDO ACTUAL'], ['R:420', '1.510,00'], ['R:480', '0,00']]]));
  const bad = [];
  if (res.rows.length !== 2) bad.push(`rows ${res.rows.length}/2`);
  if (res.check.state !== 'ok') bad.push('check ' + res.check.state);
  if (res.rows[1] && res.rows[1].desc !== 'IMPUESTO DE SELLOS') bad.push('desc ' + res.rows[1].desc);
  report('an undated charge with a box beside it is not read as the box', bad);
}
// 5. the year of dates printed as dd/mm does not depend on the day the statement is read
{
  const L = [[[40, 'Banco Ejemplo']], [[40, 'Cliente desde'], [120, '15/03/2015']], [[40, 'Vencimiento'], [120, '10/11/2026']],
    [[40, 'Fecha'], [110, 'Descripción'], ['R:560', 'Monto']], [[110, 'Saldo anterior'], ['R:560', '1.000,00']],
    [[40, '05/10'], [110, 'COMPRA'], ['R:560', '500,00']], [[40, '06/10'], [110, 'COMPRA 2'], ['R:560', '250,00']],
    [[110, 'Total a pagar'], ['R:560', '1.750,00']]];
  const real = Date.now, years = [];
  for (const now of ['2015-06-01', '2026-12-14', '2031-01-01']) {
    Date.now = () => Date.parse(now);
    try { years.push(P.parse(pages(L)).rows.map(r => r.date).join()); } finally { Date.now = real; }
  }
  const bad = [];
  if (new Set(years).size !== 1) bad.push('dates change with the day: ' + years.join(' / '));
  if (years[0] !== '2026-10-05,2026-10-06') bad.push('dates ' + years[0]);
  report('dd/mm dates take their year from the statement, not from today', bad);
}
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
