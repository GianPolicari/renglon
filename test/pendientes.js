// Layouts and cases found in the December review (made-up amounts).
const P = require('../public/resumen.js');
let fails = 0;
const ok = (cond, label, extra) => { if (cond) console.log('ok  ', label); else { fails++; console.log('FAIL', label, extra === undefined ? '' : JSON.stringify(extra)); } };
const L = (y, cells) => cells.map(([x, s]) => ({ str: s, x, y, w: s.length * 5 }));

// 1. pesos and dollars side by side, each with its own "Importe" column
const sbs = [
  ...L(780, [[20, 'Banco Ejemplo'], [300, 'Tarjeta de crédito']]),
  ...L(765, [[20, 'Consumos en pesos'], [320, 'Consumos en dólares']]),
  ...L(750, [[20, 'Saldo anterior'], [200, '10.000,00'], [320, 'Saldo anterior'], [500, '100,00']]),
  ...L(740, [[20, 'Fecha'], [70, 'Descripción'], [200, 'Importe'], [320, 'Fecha'], [370, 'Descripción'], [500, 'Importe']]),
  ...L(720, [[20, '02/10/26'], [70, 'SUPERMERCADO'], [200, '1.500,00'], [320, '03/10/26'], [370, 'NETFLIX'], [500, '10,00']]),
  ...L(700, [[20, '05/10/26'], [70, 'FARMACIA'], [200, '500,00'], [320, '07/10/26'], [370, 'SPOTIFY'], [500, '5,00']]),
  ...L(680, [[20, 'Saldo actual'], [200, '12.000,00'], [320, 'Saldo actual'], [500, '115,00']]),
];
let r = P.parse([sbs]);
ok(r.rows.length === 4, 'side by side: 4 rows', r.rows.map(x => x.desc));
ok(r.rows.find(x => x.desc === 'NETFLIX').usd === 10 && r.rows.find(x => x.desc === 'FARMACIA').ars === 500, 'side by side: currencies apart');
ok(r.check.state === 'ok', 'side by side: both balances close', r.check);
// the next page has no heading: the same split goes on
const p2 = [...L(780, [[20, '08/10/26'], [70, 'KIOSCO'], [200, '100,00'], [320, '09/10/26'], [370, 'STEAM'], [500, '3,00']])];
r = P.parse([sbs.filter(i => i.y > 690), p2]);
ok(r.rows.some(x => x.desc === 'KIOSCO' && x.ars === 100) && r.rows.some(x => x.desc === 'STEAM' && x.usd === 3), 'side by side: goes on over the next page', r.rows);

// 2. a refund dated before its percepción in the same statement (the percepción printed undated, at the closing date)
const same = P.percepciones([
  { date: '2026-10-28', desc: 'DB.RG 5617 30% ( 3333,33 )', ars: 1000 },
  { date: '2026-10-20', desc: 'DEV.IMP. RG 5617 30%( 3333,33)', ars: -1000 },
]);
ok(Math.abs(same.total.neto) < 0.011 && !same.total.anteriores, 'refund before its charge, same statement', same.total);
// a refund of an earlier statement (another base) still stays apart
const apart = P.percepciones([
  { date: '2026-10-28', desc: 'DB.RG 5617 30% ( 3333,33 )', ars: 1000 },
  { date: '2026-10-05', desc: 'DEV.IMP. RG 5617 30%( 3100,00)', ars: -930 },
]);
ok(Math.abs(apart.total.neto - 1000) < 0.011 && Math.abs(apart.total.anteriores + 930) < 0.011, 'earlier refund with another base stays apart', apart.total);
// across two files the date order still holds
const files = P.percepciones([
  { date: '2026-10-28', desc: 'DB.RG 5617 30% ( 3333,33 )', ars: 1000, file: 'oct.pdf' },
  { date: '2026-10-20', desc: 'DEV.IMP. RG 5617 30%( 3333,33)', ars: -1000, file: 'sep.pdf' },
]);
ok(Math.abs(files.total.neto - 1000) < 0.011, 'refund in another file is not matched backwards', files.total);

// 3. a statement that is a picture: the words character recognition read (Tesseract, page drawn at 3x) become text items.
// The words were read from test/layouts/bbva_multi.pdf turned into an image; the browser does the same with a scanned PDF.
const blocks = JSON.parse(require('fs').readFileSync(__dirname + '/ocr/bbva_multi.blocks.json', 'utf8'));
r = P.parse([P.fromOcr(blocks, 3, 841.89)]);
ok(r.rows.length === 24 && r.check.state === 'ok', 'picture statement read by recognition: 24 rows, balances close', { rows: r.rows.length, state: r.check.state });
const fixed = P.fromOcr([{ paragraphs: [{ lines: [{ words: [{ text: '|', bbox: { x0: 0, y0: 0, x1: 3, y1: 30 } }, { text: '1.5O0,0O', bbox: { x0: 300, y0: 0, x1: 390, y1: 30 } }, { text: 'Oct', bbox: { x0: 30, y0: 0, x1: 60, y1: 30 } }] }] }] }], 3, 800);
ok(fixed.length === 2 && fixed[0].str === '1.500,00' && fixed[1].str === 'Oct', 'recognition: borders dropped, O read as 0 only inside numbers', fixed);

console.log(fails ? fails + ' failed' : '\nall passed');
process.exit(fails ? 1 : 0);
