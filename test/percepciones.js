// Percepciones del dólar tarjeta: line names from bank help pages and the example statements.
const P = require('../public/resumen.js');
const cases = [
  ['DB.RG 5617 30% ( 35000,00 )', 'ganancias'], ['DB. RG 5617 30%', 'ganancias'], ['PERCEP. AFIP RG 4815 30%', 'ganancias'],
  ['DB.RG 5463 30%', 'ganancias'], ['DEV.IMP. RG 5617 30%( 8200,00)', 'ganancias'], ['Percepción RG 5617', 'ganancias'],
  ['PERC. A CUENTA DE GANANCIAS', 'ganancias'], ['IVA RG 4240 21%( 20000,00)', 'iva4240'], ['IIBB PERCEP-CABA 2,00%( 20000,00)', 'iibb'],
  ['PERC.IIBB CABA 2%', 'iibb'], ['IIBB PERC. CABA', 'iibb'], ['RETENCION IIBB', null],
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
// the September refund gives back a percepción of a statement that was not read: it lowers no month;
// the October one has no base, so it lowers the latest earlier percepción (October)
const want = { percepciones: 15000, devoluciones: -900, neto: 14100, iva4240: 4200, iibb: 0, anteriores: -2460 };
const check = (got, want, label) => { for (const k in want) if (Math.abs(got[k] - want[k]) > 0.001) { fails++; console.log('FAIL', label, k, got[k], '!=', want[k]); } };
check(p.total, want, 'total');
if (p.months.length !== 2 || p.months[0].ym !== '2026-09' || Math.abs(p.months[0].neto - 10500) > 0.001 || Math.abs(p.months[1].neto - 3600) > 0.001) { fails++; console.log('FAIL months', JSON.stringify(p.months)); }

// Paying the dollar purchases in dollars: each statement charges the 30% and the next one gives it back (made-up amounts).
// Read together, every month nets to zero but the last, whose refund has not come yet; a refund of an earlier statement stays apart.
const usd = [
  { date: '2026-07-13', desc: 'DEV.IMP. RG 5617 30%( 10000,00)', ars: -3000 },    // gives back June, not read
  { date: '2026-07-30', desc: 'DB.RG 5617 30% ( 20000,00 )', ars: 6000 },
  { date: '2026-08-07', desc: 'DEV.IMP. RG 5617 30%( 20000,00)', ars: -6000 },
  { date: '2026-08-27', desc: 'DB.RG 5617 30% ( 8000,00 )', ars: 2400 },
  { date: '2026-09-04', desc: 'DEV.IMP. RG 5617 30%( 8000,00)', ars: -2400 },
  { date: '2026-10-01', desc: 'DB.RG 5617 30% ( 7000,00 )', ars: 2100 },
  { date: '2026-10-09', desc: 'DEV.IMP. RG 5617 30%( 7000,00)', ars: -2100 },
  { date: '2026-10-29', desc: 'DB.RG 5617 30% ( 25000,00 )', ars: 7500 },
  { date: '2026-11-11', desc: 'DEV.IMP. RG 5617 30%( 25000,00)', ars: -7500 },
  { date: '2026-11-26', desc: 'DB.RG 5617 30% ( 9000,00 )', ars: 2700 },
];
const u = P.percepciones(usd);
check(u.total, { percepciones: 20700, devoluciones: -18000, neto: 2700, anteriores: -3000, pendiente: 2700 }, 'paid in dollars');
if (u.total.pendienteYm !== '2026-11' || u.months.some(m => m.ym !== '2026-11' && Math.abs(m.neto) > 0.001)) { fails++; console.log('FAIL paid in dollars months', JSON.stringify(u.months)); }
// one statement alone: its percepción counts, the refund of the statement before it stays apart
const one = P.percepciones(usd.slice(2, 4));
check(one.total, { percepciones: 2400, devoluciones: 0, neto: 2400, anteriores: -6000, pendiente: 0 }, 'one statement');
// the same base in June and October (a subscription at a steady rate), the refund in November: it gives back October's,
// the one of the statement just before it, in whatever order the statements were read
for (const order of [[0, 1, 2], [2, 1, 0], [1, 2, 0]]) {
  const same = [{ date: '2026-06-28', desc: 'DB.RG 5617 30% ( 10000,00 )', ars: 3000, file: 'junio.pdf' },
    { date: '2026-10-28', desc: 'DB.RG 5617 30% ( 10000,00 )', ars: 3000, file: 'octubre.pdf' },
    { date: '2026-11-07', desc: 'DEV.IMP. RG 5617 30%( 10000,00)', ars: -3000, file: 'noviembre.pdf' }];
  const q = P.percepciones(order.map(i => same[i]));
  const jun = q.months.find(m => m.ym === '2026-06'), oct = q.months.find(m => m.ym === '2026-10');
  if (!jun || !oct || jun.neto !== 3000 || oct.neto !== 0 || q.total.pendiente !== 0) { fails++; console.log('FAIL refund goes to the latest earlier percepción', order.join(), JSON.stringify(q.months)); }
}
// refunds printed without a minus: "ANUL PERCEP" with no dot, "CRED.PERC." with no space
for (const d of ['ANUL PERCEP RG 5617 30%', 'CRED.PERC.RG 5617']) {
  const q = P.percepciones([{ date: '2026-03-10', desc: 'DB.RG 5617 30%', ars: 4500 }, { date: '2026-04-07', desc: d, ars: 4500 }]).total;
  if (q.neto !== 0 || q.devoluciones !== -4500) { fails++; console.log('FAIL refund wording', d, JSON.stringify(q)); }
}
// Bank accounts in dollars: their amounts are dollars, never summed as pesos (made-up statements).
{
  const fmt = v => (v < 0 ? '-' : '') + Math.abs(v).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, '#').replace('.', ',').replace(/#/g, '.');
  const pages = spec => { const out = []; let y = 800; for (const ln of spec) { for (const [x, s] of ln) { if (!s) continue; const w = s.length * 4.4; out.push({ str: s, x: typeof x === 'string' ? +x.slice(2) - w : x, y, w }); } y -= 12; } return [out]; };
  const H = [[40, 'Fecha'], [100, 'Descripción'], [330, 'Débito'], [400, 'Crédito'], [470, 'Saldo']];
  const acct = (title, open, moves) => {
    let bal = open; const L = [[[40, title]], H, [[100, 'Saldo anterior'], ['R:520', fmt(bal)]]];
    for (const [d, desc, v] of moves) { bal = Math.round((bal + v) * 100) / 100; L.push([[40, d], [100, desc], v < 0 ? ['R:370', fmt(-v)] : [0, ''], v > 0 ? ['R:440', fmt(v)] : [0, ''], ['R:520', fmt(bal)]]); }
    L.push([[100, 'Saldo final'], ['R:520', fmt(bal)]]); return L;
  };
  const usdM = [['02/10/2026', 'TRANSFERENCIA RECIBIDA', 500], ['05/10/2026', 'COMPRA DEBITO TIENDA EJEMPLO', -120], ['05/10/2026', 'PERCEPCION RG 5617 30%', -36], ['09/10/2026', 'PERC IIBB CABA 2%', -2.4]];
  const arsM = [['03/10/2026', 'ACREDITACION HABERES', 900000], ['06/10/2026', 'COMPRA DEBITO STREAMING EJEMPLO', -12000], ['06/10/2026', 'PERCEPCION RG 5617 30%', -3600]];
  const head = [[[40, 'Banco Ejemplo - Resumen de cuenta']], [[40, 'Período 01/10/2026 al 31/10/2026']]];
  const cases = [
    ['one account in dollars', [...head, ...acct('CAJA DE AHORRO EN DOLARES', 1000, usdM)], 0, 2, 'USD'],
    ['an account in pesos and one in dollars', [...head, ...acct('CAJA DE AHORRO EN PESOS', 50000, arsM), ...acct('CAJA DE AHORRO EN DOLARES U$S', 1000, usdM)], 3600, 2, null],
    ['one account in pesos', [...head, ...acct('CAJA DE AHORRO EN PESOS', 50000, arsM)], 3600, 0, null],
    // "U$S 0,00" printed above an account in pesos does not make it a dollar account
    ['an account in pesos with a U$S balance above it', [...head, [[40, 'Saldo anterior'], [200, '$'], ['R:300', '50.000,00'], [340, 'U$S'], ['R:420', '0,00']], ...acct('MOVIMIENTOS', 50000, arsM)], 3600, 0, null],
    // the title above the table is a movement-like line, the account is named at the top: "Resumen de dólares"
    ['a wallet statement of dollars', [[[40, 'Billetera Ejemplo - Resumen de dolares']], ...acct('DETALLE DE MOVIMIENTOS DEL PERIODO', 1000, usdM)], 0, 2, 'USD'],
    ['a "cotización del dólar" line is not the account currency', [[[40, 'Banco Ejemplo - Resumen de cuenta']], ...acct('Cotización del dólar al cierre 1.450,00', 50000, arsM)], 3600, 0, null],
  ];
  for (const [name, L, want, other, cur] of cases) {
    const r = P.parse(pages(L)), q = P.percepciones(r.rows);
    if (r.check.state !== 'ok' || q.total.percepciones !== want || q.otraMoneda.length !== other || (r.check.currency || null) !== cur || q.total.iibb !== 0) {
      fails++; console.log('FAIL dollar account:', name, r.check.state, r.check.currency, JSON.stringify(q.total), q.otraMoneda.length);
    }
  }
}
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
