// Percepciones del dólar tarjeta: line names from bank help pages and the example statements.
const P = require('../public/resumen.js');
const cases = [
  ['DB.RG 5617 30% ( 35000,00 )', 'ganancias'], ['DB. RG 5617 30%', 'ganancias'], ['PERCEP. AFIP RG 4815 30%', 'ganancias'],
  ['DB.RG 5463 30%', 'ganancias'], ['DEV.IMP. RG 5617 30%( 8200,00)', 'ganancias'], ['Percepción RG 5617', 'ganancias'],
  ['PERC. A CUENTA DE GANANCIAS', 'ganancias'], ['IVA RG 4240 21%( 20000,00)', 'iva4240'], ['IIBB PERCEP-CABA 2,00%( 20000,00)', 'iibb'],
  ['DB IVA $ 21% 30.750,00', null], ['NETFLIX.COM', null], ['IMP. DE SELLOS', null], ['SU PAGO EN PESOS', null],
];
let fails = 0;
for (const [d, k] of cases) { const got = P.taxKind(d); if (got !== k) { fails++; console.log('FAIL taxKind', d, got, '!=', k); } }
const rows = [
  { date: '2026-09-28', desc: 'DB.RG 5617 30% ( 35000,00 )', ars: 10500 },
  { date: '2026-09-07', desc: 'DEV.IMP. RG 5617 30%( 8200,00)', ars: -2460 },
  { date: '2026-09-28', desc: 'IVA RG 4240 21%( 20000,00)', ars: 4200 },
  { date: '2026-10-15', desc: 'PERCEP. AFIP RG 4815 30%', ars: 3000 },
  { date: '2026-10-20', desc: 'DEV.IMP. RG 5617 30%', ars: 900 },              // printed without a minus: still a refund
  { date: '2026-10-21', desc: 'PERCEPCION RG 5617', debit: -1500 },             // bank account (debit card abroad)
  { date: '2026-10-22', desc: 'NETFLIX.COM', ars: 9000 },
];
const p = P.percepciones(rows);
const want = { percepciones: 15000, devoluciones: -3360, neto: 11640, iva4240: 4200, iibb: 0 };
for (const k in want) if (Math.abs(p.total[k] - want[k]) > 0.001) { fails++; console.log('FAIL total', k, p.total[k], '!=', want[k]); }
if (p.months.length !== 2 || p.months[0].ym !== '2026-09' || Math.abs(p.months[1].neto - 3600) > 0.001) { fails++; console.log('FAIL months', JSON.stringify(p.months)); }
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
