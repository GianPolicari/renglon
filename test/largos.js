// Long made-up statements (20 to 420 movements, up to 12 pages), cards and bank accounts, built with a fixed seed: with or without
// the headings repeated on every page, the bank's letterhead and limits above them, "Saldo a transportar"/"Transporte" lines,
// a box of due date and balances above the table and descriptions on two lines. Every one must keep every movement and close.
const P = require('../public/resumen.js');
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const fmt = v => (v < 0 ? '' : '') + Math.abs(v).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, '#').replace('.', ',').replace(/#/g, '.');
const r2 = v => Math.round(v * 100) / 100;
let bad = 0;
for (let run = 0; run < 200; run++) {
  const card = rnd() < 0.5;
  const pages = [[]]; let y = 780;
  const put = (x, s) => { const w = s.length * 4.4; pages[pages.length - 1].push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y, w } : { str: s, x, y, w }); };
  const H = card ? [[40, 'FECHA'], [100, 'COMPROBANTE'], [170, 'DETALLE DE TRANSACCION'], ['R:480', 'PESOS'], ['R:560', 'DOLARES']] : [[40, 'FECHA'], [100, 'CONCEPTO'], ['R:380', 'DEBITOS'], ['R:460', 'CREDITOS'], ['R:540', 'SALDO']];
  const repeatHead = rnd() < 0.7, letter = rnd() < 0.5, carry = rnd() < 0.5;
  const head = () => { for (const [x, s] of H) put(x, s); y -= 12; };
  const nl = () => { y -= 12; if (y < 80) { if (carry) { put(card ? 170 : 100, 'SALDO A TRANSPORTAR'); put(card ? 'R:480' : 'R:540', fmt(bal)); } pages.push([]); y = 780; if (letter) { put(40, 'Banco Ejemplo S.A. - Hoja ' + pages.length); y -= 12; put(300, 'Límite de compra'); put('R:480', '500.000,00'); y -= 12; } if (repeatHead || pages.length === 1) head(); if (carry) { put(card ? 170 : 100, 'TRANSPORTE'); put(card ? 'R:480' : 'R:540', fmt(bal)); y -= 12; } } };
  if (rnd() < 0.5) { put(300, 'FECHA DE VENCIMIENTO'); put('R:480', 'SALDO ACTUAL'); put('R:560', 'PAGO MINIMO'); y -= 12; put(300, '10/11/26'); put('R:480', '1,00'); put('R:560', '1,00'); y -= 24; }
  head();
  let bal = r2(rnd() * 100000), open = bal; const n = 20 + Math.floor(rnd() * 400);
  put(card ? 170 : 100, 'SALDO ANTERIOR'); put(card ? 'R:480' : 'R:540', fmt(open)); if (card) put('R:560', '0,00'); nl();
  for (let i = 0; i < n; i++) {
    const v = r2((rnd() < 0.3 ? -1 : 1) * rnd() * 50000) || 1; bal = r2(bal + (card ? v : v));
    const d = 1 + Math.floor(i * 28 / n); const ds = `${String(d).padStart(2, '0')}/10/2026`;
    put(40, card ? ds.slice(0, 6) + '26' : ds);
    if (card) { put(100, String(100000 + i)); put(170, 'COMERCIO EJEMPLO ' + i); put('R:480', fmt(v) + (v < 0 ? '-' : '')); }
    else { put(100, 'MOVIMIENTO EJEMPLO ' + i); put(v < 0 ? 'R:380' : 'R:460', fmt(v)); put('R:540', (bal < 0 ? '-' : '') + fmt(bal)); }
    if (rnd() < 0.1) { nl(); put(card ? 170 : 100, 'DETALLE ADICIONAL'); }
    nl();
  }
  put(card ? 170 : 100, card ? 'SALDO ACTUAL' : 'SALDO FINAL'); put(card ? 'R:480' : 'R:540', (bal < 0 ? '-' : '') + fmt(bal)); if (card) put('R:560', '0,00');
  const res = P.parse(pages);
  const c = res.check;
  const ok = res.rows.length === n && c.state === 'ok';
  if (!ok) { bad++; if (bad < 6) console.log('FAIL', run, { card, repeatHead, letter, carry, pages: pages.length, rows: res.rows.length, n, state: c.state }); }
}
console.log(bad ? `\n${bad} FAILED` : 'all 200 passed'); process.exit(bad ? 1 : 0);
