// Percepciones written the way other banks print them (made-up lines, no real statement): wordings, undated tax lines,
// an amount on the line under its description, and the closing date of a statement that crosses the new year.
const P = require('../public/resumen.js');
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL ' + m); } };
// pdf.js-like items: each line is [x, text] pairs; 'R:x' right-aligns the text at x (amounts)
function page(lines) {
  const items = []; let y = 800;
  for (const ln of lines) { for (const [x, s] of ln) { const w = s.length * 4.4; items.push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y, w } : { str: s, x, y, w }); } y -= 12; }
  return items;
}
const H = [[40, 'FECHA'], [100, 'COMPROBANTE'], [180, 'DESCRIPCION'], ['R:460', 'PESOS'], ['R:540', 'DOLARES']];
const perc = pages => P.percepciones(P.parse(pages).rows).total;

for (const [d, k] of [['R.G. N° 5617 PERCEPCION', 'ganancias'], ['RES. GRAL. 5617 30%', 'ganancias'], ['PERC.GANANCIAS', 'ganancias'], ['PERCEP. A CTA GANANCIAS', 'ganancias'],
  ['PERC. A CTA. GCIAS. Y BS. PERS.', 'ganancias'], ['PERCEPCION A CUENTA DEL IMPUESTO A LAS GANANCIAS', 'ganancias'], ['IMP. GANANCIAS 30%', 'ganancias'],
  ['PERCEPCION AFIP 30%', 'ganancias'], ['Visa perc RG 5617 ARCA', 'ganancias'], ['RETENCION GANANCIAS', null], ['RET. IMP. GANANCIAS PLAZO FIJO', null],
  ['IMPUESTO PAIS 30%', null], ['PERCEPCION IVA RG 4240', 'iva4240'], ['IIBB PERCEP-BSAS 2,00%', 'iibb']])
  ok(P.taxKind(d) === k, `taxKind ${d}: ${P.taxKind(d)}`);

// Naranja X: "Créd perc RG 5617 ARCA pago dólar" is a refund even when printed without a minus; base "($ 15.000,00)"
let t = perc([page([H, [[40, '12/02/26'], [180, 'SEVEN ELEVEN'], ['R:540', '10,00']],
  [[40, '10/03/26'], [180, 'Percepción RG 5617 ARCA ($ 15.000,00) ......'], ['R:460', '4.500,00']],
  [[40, '10/03/26'], [180, 'Créd perc RG 5617 ARCA pago dólar ($ 15.000,00)'], ['R:460', '4.500,00']]])]);
ok(t.percepciones === 4500 && t.devoluciones === -4500 && t.neto === 0, 'credit line is a refund ' + JSON.stringify(t));

// taxes with no date of their own right after "Total consumos" (nothing above them to take a date from)
t = perc([page([H, [[40, '05-10-26'], [100, '123456'], [180, 'NETFLIX.COM'], ['R:540', '15,99']],
  [[180, 'TOTAL CONSUMOS DEL PERIODO'], ['R:460', '0,00'], ['R:540', '15,99']],
  [[180, 'DB.RG 5617 30% ( 20000,00 )'], ['R:460', '6.000,00']], [[180, 'IVA RG 4240 21%( 20000,00)'], ['R:460', '4.200,00']]])]);
ok(t.percepciones === 6000 && t.iva4240 === 4200, 'undated taxes after the total ' + JSON.stringify(t));

// the tax block at the top of the next page, under the repeated heading
t = perc([page([H, [[40, '05-10-26'], [100, '123456'], [180, 'NETFLIX.COM'], ['R:540', '15,99']]]), page([H, [[180, 'PERCEPCION RG 5617 30%'], ['R:460', '6.000,00']]])]);
ok(t.percepciones === 6000, 'undated tax at the top of a page ' + JSON.stringify(t));

// the description on two lines, the amount on the second
t = perc([page([H, [[40, '05/10/26'], [180, 'COMPRA EXTERIOR'], ['R:540', '10,00']], [[40, '28/10/26'], [180, 'PERCEPCION A CUENTA DEL IMPUESTO']],
  [[180, 'A LAS GANANCIAS RG 5617 30%'], ['R:460', '4.500,00']]])]);
ok(t.percepciones === 4500, 'amount on the line under the description ' + JSON.stringify(t));

// December purchases on a statement that closes on January 2: the undated percepción is January's, as ARCA lists it
const res = P.parse([page([[[40, 'CIERRE ANTERIOR'], [120, '28-Nov-26'], [220, 'CIERRE ACTUAL'], [300, '02-Ene-27'], [380, 'PROXIMO CIERRE'], [470, '30-Ene-27']], H,
  [[40, '20-12-26'], [100, '123456'], [180, 'AIRBNB'], ['R:540', '100,00']], [[180, 'TOTAL CONSUMOS'], ['R:460', '0,00'], ['R:540', '100,00']],
  [[180, 'DB.RG 5617 30% ( 145000,00 )'], ['R:460', '43.500,00']]])]);
const pr = res.rows.find(r => /5617/.test(r.desc));
ok(pr && pr.date === '2027-01-02', 'undated percepción takes the closing date: ' + (pr && pr.date));

// Santander-style "restá la percepción al pagar": a percepción, then a payment in dollars, and no refund ever shows
const pay = (date, usd, file) => ({ date, desc: 'SU PAGO EN USD', type: 'pago', usd, file });
const pc = (date, ars, file, desc) => ({ date, desc: desc || 'DB RG 5617 (30%)', ars, file });
t = P.percepciones([pc('2026-03-10', 4500, 'a.pdf'), pay('2026-03-28', -10, 'b.pdf'), pc('2026-04-10', 1200, 'b.pdf')]).total;
ok(t.sinDevolucion === 4500 && t.sinDevolucionYm.join() === '2026-03', 'percepción never refunded after a USD payment ' + JSON.stringify(t));
// refunded later: no note; the last month is left to "pendiente"; a payment in pesos is not a payment in dollars
t = P.percepciones([pc('2026-03-10', 4500), pay('2026-03-28', -10), pc('2026-04-10', -4500, null, 'DEV RG 5617 (30%)')]).total;
ok(!t.sinDevolucion, 'refunded percepción gets no note ' + JSON.stringify(t));
t = P.percepciones([pc('2026-03-10', 4500), pay('2026-03-28', -10)]).total;
ok(!t.sinDevolucion, 'last month is not flagged ' + JSON.stringify(t));
t = P.percepciones([pc('2026-03-10', 4500), { date: '2026-03-28', desc: 'SU PAGO EN PESOS', type: 'pago', ars: -50000 }, pc('2026-04-10', 1200)]).total;
ok(!t.sinDevolucion, 'payment in pesos is not flagged ' + JSON.stringify(t));

// the holder's statement and an additional card's own statement repeat the same percepción
t = P.percepciones([pc('2026-03-10', 4500, 'titular.pdf'), pc('2026-03-10', 4500, 'adicional.pdf'), pc('2026-03-12', 900, 'adicional.pdf')]).total;
ok(t.repetidas.length === 1 && t.repetidas[0].lines === 1 && t.repetidas[0].pesos === 4500 && t.repetidas[0].files.join() === 'adicional.pdf,titular.pdf', 'repeated percepción across files ' + JSON.stringify(t.repetidas));
// the same line twice in one file is two real charges, not a repeat
t = P.percepciones([pc('2026-03-10', 4500, 'a.pdf'), pc('2026-03-10', 4500, 'a.pdf')]).total;
ok(!t.repetidas.length && t.percepciones === 9000, 'two charges in one file are not a repeat ' + JSON.stringify(t));

// a summary under the total that repeats the percepción of the detail is not a second charge
for (const sum of ['TOTAL PERCEPCIONES RG 5617', 'Incluye percepción RG 5617 a cuenta de Ganancias', 'PERCEPCION RG 5617 30%']) {
  t = perc([page([H, [[40, '05-03-26'], [100, '123456'], [180, 'NETFLIX.COM'], ['R:540', '15,00']], [[40, '10-03-26'], [180, 'PERCEPCION RG 5617 30%'], ['R:460', '6.000,00']],
    [[180, 'TOTAL CONSUMOS DEL PERIODO'], ['R:460', '6.000,00'], ['R:540', '15,00']], [[180, sum], ['R:460', '6.000,00']]])]);
  ok(t.percepciones === 6000, `summary "${sum}" is not counted again ` + JSON.stringify(t));
}

console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
