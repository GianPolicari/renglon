// Made-up card statements in the shape of each issuer's layout (Prisma Visa, First Data Mastercard, Santander, Amex,
// Naranja X, Brubank, Mercado Pago): every name and amount is invented. Each one is read three ways (plain, with a payment
// in dollars, with a purchase given back without a voucher number) and must close, keep every movement and find the percepción.
const P = require('../public/resumen.js');
let fails = 0;
// Made-up card statements in the shape of each bank's layout; checks the balance check and the percepciones totals.
const fmt = v => Math.abs(v).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, '#').replace('.', ',').replace(/#/g, '.');
const r2 = v => Math.round(v * 100) / 100;
function items(lines) { const out = []; let y = 800; for (const ln of lines) { if (ln === 'BREAK') { out.push('BREAK'); y = 800; continue; } for (const [x, s] of ln) { if (s == null || s === '') continue; const w = s.length * 4.4; out.push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y, w } : { str: s, x, y, w }); } y -= 12; } 
  const pages = [[]]; for (const it of out) { if (it === 'BREAK') pages.push([]); else pages[pages.length - 1].push(it); } return pages; }
// cfg: cols {date,ref,desc,cuota,ars,usd} x positions; heads: words; date(d,m,y,first); neg(v): text of a negative amount; cur: prefix for amounts
function build(cfg, mv) {
  const L = [];
  if (cfg.top) L.push(...cfg.top);
  const head = cfg.heads.map(([x, s]) => [x, s]);
  L.push(head);
  const money = (v, cur) => v == null ? null : (v < 0 ? cfg.neg(fmt(v), cur) : (cfg.cur ? cfg.cur(cur) : '') + fmt(v));
  const row = m => {
    const out = [];
    if (m.date !== false && m.d) out.push([cfg.cols.date, cfg.date(m.d, m.m, m.y, m.first)]);
    if (m.ref && cfg.cols.ref) out.push([cfg.cols.ref, m.ref]);
    let desc = m.desc; if (m.cuota && !cfg.cols.cuota) desc += ' ' + cfg.cuota(m.cuota);
    out.push([cfg.cols.desc, desc]);
    if (m.cuota && cfg.cols.cuota) out.push([cfg.cols.cuota, cfg.cuota(m.cuota)]);
    if (m.ars != null) out.push([cfg.cols.ars, money(m.ars, 'ars')]);
    if (m.usd != null) out.push([cfg.cols.usd || cfg.cols.ars, money(m.usd, 'usd')]);
    return out;
  };
  for (const m of mv) { if (m === 'BREAK') { L.push('BREAK'); L.push(head); continue; } if (m.raw) { L.push(m.raw); continue; } L.push(row(m)); }
  return items(L);
}
const MES = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
const MESL = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const p2 = n => String(n).padStart(2, '0');
// one statement: closing Oct 30 2026 unless cfg.close
function scenario(o = {}) {
  const m = o.m || 10, y = o.y || 2026;
  const opA = o.opA != null ? o.opA : 150000, opU = o.opU != null ? o.opU : 12.5;
  const buys = [[3, '123456', 'SUPERMERCADO EJEMPLO', 45210.33], [7, '234567', 'FARMACIA EJEMPLO', 8120.5, '01/03'], [12, '345678', 'COMBUSTIBLE EJEMPLO', 30500], [18, '456789', 'LIBRERIA EJEMPLO', 1999.99, '02/06']];
  const ubuys = [[9, '567890', 'NETFLIX.COM', 15.99], [21, '678901', 'AIRBNB * HMXXXX', 230.4]];
  const taxes = o.taxes || o.cfgTaxes || [['DB.RG 5617 30% ( 82000,00 )', 24600], ['IVA RG 4240 21%( 20000,00)', 4200], ['IIBB PERCEP-CABA 2,00%( 20000,00)', 400], ['IMPUESTO DE SELLOS', 1830.12]];
  const mv = [{ raw: null }];
  return { m, y, opA, opU, buys, ubuys, taxes };
}
function statement(cfg, o = {}) {
  const s = scenario(Object.assign({ cfgTaxes: cfg.taxes }, o)), { m, y } = s;
  const mv = [];
  const label = (txt, ars, usd) => ({ raw: [[cfg.cols.labelX || cfg.cols.desc, txt], ...(ars != null ? [[cfg.cols.ars, ars < 0 ? cfg.neg(fmt(ars), 'ars') : (cfg.cur ? cfg.cur('ars') : '') + fmt(ars)]] : []), ...(usd != null && cfg.cols.usd ? [[cfg.cols.usd, usd < 0 ? cfg.neg(fmt(usd), 'usd') : (cfg.cur ? cfg.cur('usd') : '') + fmt(usd)]] : [])] });
  const twoCur = cfg.cols.usd || cfg.usdInAmount;
  const label2 = (txt, a, u) => { mv.push(label(txt, a, cfg.cols.usd ? u : null)); if (cfg.usdInAmount && u != null) mv.push({ raw: [[cfg.cols.desc, txt + ' en dólares'], [cfg.cols.ars, (u < 0 ? cfg.neg(fmt(u), 'usd') : cfg.cur('usd') + fmt(u))]] }); };
  label2(cfg.opening || 'SALDO ANTERIOR', s.opA, twoCur ? s.opU : null);
  const payA = -s.opA, payU = o.usdPay ? -s.opU : null;
  mv.push({ d: 2, m, y, first: true, desc: cfg.pay || 'SU PAGO EN PESOS', ars: payA });
  if (payU != null) mv.push({ d: 2, m, y, desc: 'SU PAGO EN USD', usd: payU });
  let cA = 0, cU = 0, rows = 1 + (payU != null ? 1 : 0);
  for (const [d, ref, desc, a, cu] of s.buys) { mv.push({ d, m, y, ref, desc, ars: a, cuota: cu }); cA += a; rows++; }
  if (cfg.cols.usd || cfg.usdInAmount) for (const [d, ref, desc, u] of s.ubuys) { mv.push({ d, m, y, ref, desc, usd: u }); cU += u; rows++; }
  if (o.refundInside) { mv.push({ d: 20, m, y, ref: '999999', desc: 'DEVOLUCION COMPRA EJEMPLO', ars: -1000 }); cA -= 1000; rows++; }
  if (o.extraBefore) for (const x of o.extraBefore) mv.push(x);
  label2(cfg.totalLabel || 'TARJETA 1234 Total Consumos de NOMBRE EJEMPLO', r2(cA), twoCur ? r2(cU) : null);
  let tA = 0;
  for (const [desc, a] of s.taxes) { mv.push(cfg.taxDated === false ? { date: false, desc, ars: a } : { d: 30, m, y, desc, ars: a }); tA += a; rows++; }
  if (o.after) for (const x of o.after) { mv.push(x); tA += x.ars || 0; rows++; }
  const clA = r2(s.opA + payA + cA + tA), clU = r2((twoCur ? s.opU : 0) + (payU || 0) + cU);
  label2(cfg.closing || 'SALDO ACTUAL', clA, twoCur ? clU : null);
  const top = [[[40, 'CIERRE ACTUAL'], [120, cfg.cierre ? cfg.cierre(30, m, y) : `30-${MES[m - 1]}-${String(y).slice(2)}`]], [[40, 'Banco: ' + (cfg.bank || 'Ejemplo')]]];
  // the summary printed again above the table, the way each bank does it (the table keeps its own lines)
  const opU = twoCur ? s.opU : 0, ns = v => fmt(v).replace(/\./g, '');
  if (o.box === 'recuadro') top.push(   // Ciudad / First Data: a box of headings with their values under them, and the previous balance written without thousands separators
    [[330, 'VENCIMIENTO'], [390, 'SALDO $'], [430, 'SALDO U$S'], [475, 'PAGO MIN.$'], [520, 'PAGO MIN.U$S']],
    [[330, '10 Nov 26'], ['R:425', fmt(clA)], ['R:458', fmt(clU)], ['R:505', '1.000,00'], ['R:545', '-,--']],
    [[20, 'VTO. ANTERIOR'], [90, '05 Oct 26'], [150, 'SALDO ANTERIOR'], [220, '$'], ['R:305', ns(s.opA)], [314, 'U$S'], ['R:390', ns(opU)], [416, 'PROXIMO CIERRE'], [500, '30 Nov 26']],
    [[20, 'CIERRE ANTERIOR'], [90, '30 Sep 26'], [150, 'PAGO MIN. ANT.'], [220, '$'], ['R:305', '900,00']]);
  if (o.box === 'recuadro2') top.push(  // the same box with the labels on one line and the values on the next
    [[330, 'VENCIMIENTO'], [390, 'SALDO $'], [430, 'SALDO U$S'], [475, 'PAGO MIN.$']],
    [[330, '10 Nov 26'], ['R:425', fmt(clA)], ['R:458', fmt(clU)], ['R:505', '1.000,00']],
    [[20, 'VTO. ANTERIOR'], [150, 'SALDO ANTERIOR'], [220, '$'], [314, 'U$S']],
    [[90, '05 Oct 26'], ['R:305', ns(s.opA)], ['R:390', ns(opU)]]);
  if (o.box === 'linea') top.push(      // "Saldo anterior $ 150.000,00   U$S 12,50" on one line, before the table
    [[40, 'Saldo anterior'], [200, '$'], ['R:300', fmt(s.opA)], [340, 'U$S'], ['R:420', fmt(opU)]],
    [[40, 'Saldo actual'], [200, '$'], ['R:300', fmt(clA)], [340, 'U$S'], ['R:420', fmt(clU)]]);
  if (o.box === 'dolares-primero') top.push(
    [[40, 'SALDO ANTERIOR'], [200, 'U$S'], ['R:280', fmt(opU)], [320, '$'], ['R:420', fmt(s.opA)]],
    [[40, 'SALDO ACTUAL'], [200, 'U$S'], ['R:280', fmt(clU)], [320, '$'], ['R:420', fmt(clA)]]);
  if (o.box === 'grilla') top.push(     // Galicia-style grid: headings in a row, the pesos under them
    [[40, 'SALDO ANTERIOR'], [150, 'PAGOS'], [250, 'CONSUMOS'], [350, 'SALDO ACTUAL'], [460, 'PAGO MINIMO']],
    [['R:110', fmt(s.opA)], ['R:200', fmt(s.opA)], ['R:310', fmt(clA - s.opA + s.opA)], ['R:420', fmt(clA)], ['R:520', '1.000,00']]);
  if (o.box === 'vencimiento') top.push(   // a box of due date, balance and minimum with "Fecha" in it: not the table of movements
    [[300, 'FECHA DE VENCIMIENTO'], ['R:480', 'SALDO ACTUAL'], ['R:560', 'PAGO MINIMO']],
    [[300, '10/11/26'], ['R:480', fmt(clA)], ['R:560', '1.000,00']]);
  if (o.box === 'cierre') top.push(        // closing date and both balances under "Fecha de cierre  Saldo $  Saldo U$S"
    [[300, 'Fecha de cierre'], ['R:480', 'Saldo $'], ['R:560', 'Saldo U$S']],
    [[300, '30/10/26'], ['R:480', fmt(clA)], ['R:560', fmt(clU)]]);
  if (o.box === 'pesos-dolares') top.push( // "Vencimiento  Pesos  Dólares" with the amounts to pay under them
    [[300, 'Vencimiento'], ['R:480', 'Pesos'], ['R:560', 'Dólares']],
    [[300, '10/11/26'], ['R:480', fmt(clA)], ['R:560', fmt(clU)]]);
  if (o.box === 'legal') top.push(         // a sentence of the legal text that names "pesos" and "fecha", then a line with a date and amounts
    [[40, 'Los consumos en dólares podrán ser cancelados en pesos hasta la fecha de vencimiento de dicho resumen.']],
    [[40, '10/11/26'], ['R:480', fmt(clA)], ['R:560', fmt(clU)]]);
  const pages = build(Object.assign({}, cfg, { top }), mv);
  return { pages, expect: { rows, ars: { opening: s.opA, closing: clA }, usd: twoCur ? { opening: s.opU, closing: clU } : null } };
}
const trail = (v) => v + '-', lead = v => '-' + v;
const PRISMA = { bank: 'Banco Galicia Visa', heads: [[40, 'FECHA'], [100, 'COMPROBANTE'], [170, 'DETALLE DE TRANSACCION'], ['R:480', 'PESOS'], ['R:560', 'DOLARES']], cols: { date: 40, ref: 100, desc: 170, ars: 'R:480', usd: 'R:560' }, date: (d, m, y) => `${p2(d)}-${p2(m)}-${String(y).slice(2)}`, neg: trail, cuota: c => 'C.' + c };
const profiles = {
  'prisma (Visa: Galicia, Nación, BBVA, Macro, Ciudad, Provincia, Patagonia)': PRISMA,
  'prisma con mes en letras (Galicia)': Object.assign({}, PRISMA, { date: (d, m, y) => `${p2(d)}-${MES[m - 1]}-${String(y).slice(2)}` }),
  'prisma con puntos 05.10.26': Object.assign({}, PRISMA, { date: (d, m, y) => `${p2(d)}.${p2(m)}.${String(y).slice(2)}` }),
  'mastercard first data (impuestos sin fecha)': { bank: 'Mastercard', heads: [[40, 'FECHA'], [100, 'NRO. CUPON'], [170, 'DETALLE DE TRANSACCION'], ['R:480', 'PESOS'], ['R:560', 'DOLARES']], cols: { date: 40, ref: 100, desc: 170, ars: 'R:480', usd: 'R:560' }, date: (d, m, y) => `${p2(d)} ${MES[m - 1]} ${String(y).slice(2)}`, neg: trail, cuota: c => 'C.' + c, taxDated: false,
    taxes: [['PERCEPCION RG 5617 30%', 24600], ['IVA RG 4240 21%', 4200], ['PERCEP. IIBB CABA', 400], ['IMPUESTO DE SELLOS', 1830.12]] },
  'santander (fecha 26 Octubre 05)': { bank: 'Santander', heads: [[40, 'FECHA'], [110, 'COMPROBANTE'], [170, 'DETALLE DE TRANSACCION'], ['R:480', 'PESOS'], ['R:560', 'DOLARES']], cols: { date: 40, ref: 110, desc: 170, ars: 'R:480', usd: 'R:560' }, date: (d, m, y, first) => first ? `${String(y).slice(2)} ${MESL[m - 1]} ${p2(d)}` : p2(d), neg: lead, cuota: c => 'C.' + c,
    taxes: [['DB RG 5617 (30%)', 24600], ['IVA RG 4240 21%', 4200], ['IMPUESTO DE SELLOS', 1830.12]] },
  'amex (Importe en $ / U$S)': { bank: 'American Express', heads: [[40, 'Fecha'], [100, 'Detalle'], ['R:470', 'Importe en $'], ['R:560', 'Importe en U$S']], cols: { date: 40, desc: 100, ars: 'R:470', usd: 'R:560' }, date: (d, m, y) => `${p2(d)}/${p2(m)}/${String(y).slice(2)}`, neg: lead, cuota: c => 'C.' + c,
    taxes: [['PERCEPCION RG 5617 30%', 24600], ['IVA RG 4240 21%', 4200]] },
  'naranja x (Pesos y Dólares)': { bank: 'Naranja X', heads: [[40, 'Fecha'], [100, 'Descripción'], [330, 'Cuotas'], ['R:480', 'Pesos'], ['R:560', 'Dólares']], cols: { date: 40, desc: 100, cuota: 330, ars: 'R:480', usd: 'R:560' }, date: (d, m, y) => `${p2(d)}/${p2(m)}/${String(y).slice(2)}`, neg: lead, cuota: c => c,
    taxes: [['Percepción RG 5617 ARCA ($ 82.000,00)', 24600], ['IVA RG 4240 ($ 20.000,00)', 4200]], closing: 'Total a pagar' },
  'brubank ($ y US$ delante)': { bank: 'Brubank', heads: [[40, 'Fecha'], [110, 'Descripción'], [330, 'Cuotas'], ['R:480', 'Pesos'], ['R:560', 'Dólares']], cols: { date: 40, desc: 110, cuota: 330, ars: 'R:480', usd: 'R:560' }, date: (d, m, y) => `${p2(d)}/${p2(m)}/${y}`, neg: (v, c) => (c === 'usd' ? '-US$ ' : '-$ ') + v, cur: c => c === 'usd' ? 'US$ ' : '$ ', cuota: c => c.replace('/', ' de '),
    taxes: [['Percepción RG 5617', 24600], ['IVA servicios digitales RG 4240', 4200]] },
  'mercado pago (una columna Monto, $ y US$)': { bank: 'Mercado Pago', usdInAmount: true, heads: [[40, 'Fecha'], [110, 'Descripción'], [330, 'Cuota'], ['R:560', 'Monto']], cols: { date: 40, desc: 110, cuota: 330, ars: 'R:560' }, date: (d, m) => `${p2(d)}/${p2(m)}`, neg: (v, c) => (c === 'usd' ? '-US$ ' : '-$ ') + v, cur: c => c === 'usd' ? 'US$ ' : '$ ', cuota: c => 'Cuota ' + c.replace(/^0/, '').replace('/0', '/').replace('/', ' de '),
    taxes: [['Percepción RG 5617 Ganancias', 24600], ['IVA RG 4240', 4200]], closing: 'Total a pagar' },
};
const results = [];
const BOXES = [{ box: 'recuadro' }, { box: 'recuadro', opU: 0 }, { box: 'recuadro2' }, { box: 'linea' }, { box: 'linea', opU: 0 }, { box: 'dolares-primero' }, { box: 'grilla' }, { box: 'recuadro', opA: 0.5 }, { box: 'linea', opA: 3418207.56, opU: 0 }, { box: 'vencimiento' }, { box: 'cierre' }, { box: 'pesos-dolares' }, { box: 'legal' }];
for (const [name, cfg] of Object.entries(profiles)) for (const opt of [{}, { usdPay: true }, { refundInside: true }, ...BOXES]) {
  const { pages, expect } = statement(cfg, opt);
  let res, err = null;
  try { res = P.parse(pages); } catch (e) { err = e.message; }
  const tag = name + (opt.usdPay ? ' +pago USD' : opt.refundInside ? ' +devolución de compra' : '') + (opt.box ? ` +saldos arriba (${opt.box}${opt.opU === 0 ? ', U$S 0' : ''}${opt.opA != null ? ', anterior ' + opt.opA : ''})` : '');
  if (err) { fails++; console.log('ERROR', tag, err); continue; }
  const c = res.check, near = (a, b) => a != null && b != null && Math.abs(a - b) < 0.011;
  const bad = [];
  if (res.kind !== 'tarjeta') bad.push('kind ' + res.kind);
  if (res.rows.length !== expect.rows) bad.push(`rows ${res.rows.length}/${expect.rows}`);
  if (c.ars && !near(c.ars.opening, expect.ars.opening)) bad.push('saldo anterior $ ' + c.ars.opening + ' / ' + expect.ars.opening);
  if (c.ars && !near(c.ars.closing, expect.ars.closing)) bad.push('saldo final $ ' + c.ars.closing + ' / ' + expect.ars.closing);
  if (expect.usd && !(c.usd && near(c.usd.opening, expect.usd.opening) && near(c.usd.closing, expect.usd.closing))) bad.push('saldos U$S ' + JSON.stringify(c.usd && [c.usd.opening, c.usd.closing]) + ' / ' + JSON.stringify([expect.usd.opening, expect.usd.closing]));
  if (c.state !== 'ok') bad.push('check ' + c.state + ' ' + JSON.stringify({ ars: c.ars && [c.ars.expected, c.ars.closing, c.ars.consumos, c.ars.subtotal], usd: c.usd && [c.usd.expected, c.usd.closing, c.usd.consumos, c.usd.subtotal] }));
  if (res.rows.some(r => !/^\d{4}-\d{2}-\d{2}$/.test(r.date || ''))) bad.push('rows without date ' + res.rows.filter(r => !r.date).map(r => r.desc).join('|'));
  const t = P.percepciones(res.rows).total;
  if (t.percepciones !== 24600) bad.push('percepciones ' + t.percepciones);
  if (t.iva4240 !== 4200) bad.push('iva ' + t.iva4240);
  const pr = res.rows.find(r => P.taxKind(r.desc) === 'ganancias');
  if (pr && pr.date !== '2026-10-30') bad.push('percepción fechada ' + pr.date);
  if (cfg.usdInAmount) { const nf = res.rows.find(r => /NETFLIX/.test(r.desc)); if (!nf || nf.usd !== 15.99 || nf.ars != null) bad.push('USD en columna única: ' + JSON.stringify(nf && { ars: nf.ars, usd: nf.usd, amount: nf.amount })); }
  if (bad.length) fails++;
  console.log((bad.length ? 'FAIL ' : 'ok   ') + tag + (bad.length ? '\n      ' + bad.join('\n      ') : ''));
}

// "1.234,56 CR": a credit (American Express style)
{
  const pg = lines => { const out = []; let y = 800; for (const ln of lines) { for (const [x, s] of ln) { const w = s.length * 4.4; out.push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y, w } : { str: s, x, y, w }); } y -= 12; } return out; };
  const res = P.parse([pg([[[40, 'Fecha'], [100, 'Detalle'], ['R:470', 'Importe en $'], ['R:560', 'Importe en U$S']], [[100, 'SALDO ANTERIOR'], ['R:470', '1.000,00']],
    [[40, '01/10/26'], [100, 'PAGO RECIBIDO, GRACIAS'], ['R:470', '1.000,00 CR']], [[40, '05/10/26'], [100, 'COMPRA'], ['R:470', '500,00']], [[100, 'SALDO ACTUAL'], ['R:470', '500,00']]])]);
  const ok = res.check.state === 'ok' && res.rows[0].ars === -1000 && res.rows[0].desc === 'PAGO RECIBIDO, GRACIAS';
  if (!ok) fails++;
  console.log((ok ? 'ok   ' : 'FAIL ') + 'credit written with CR');
}
// two different "saldo anterior" printed (one above the table that is not the card's): the pair of printed balances that closes wins
{
  const pg = lines => { const out = []; let y = 800; for (const ln of lines) { for (const [x, s] of ln) { const w = s.length * 4.4; out.push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y, w } : { str: s, x, y, w }); } y -= 12; } return out; };
  const res = P.parse([pg([[[40, 'SALDO ANTERIOR FINANCIADO'], ['R:300', '900,00']],
    [[40, 'FECHA'], [100, 'COMPROBANTE'], [170, 'DETALLE DE TRANSACCION'], ['R:480', 'PESOS'], ['R:560', 'DOLARES']],
    [[170, 'SALDO ANTERIOR'], ['R:480', '1.000,00'], ['R:560', '0,00']], [[40, '01-10-26'], [170, 'SU PAGO EN PESOS'], ['R:480', '1.000,00-']],
    [[40, '05-10-26'], [100, '123456'], [170, 'COMPRA'], ['R:480', '500,00']], [[170, 'SALDO ACTUAL'], ['R:480', '500,00'], ['R:560', '0,00']]])]);
  const ok = res.check.state === 'ok' && res.check.ars.opening === 1000;
  if (!ok) fails++;
  console.log((ok ? 'ok   ' : 'FAIL ') + 'two different previous balances printed: the one that closes');
}
// a previous balance that does not close with any printed pair stays a mismatch (it is never made up)
{
  const pg = lines => { const out = []; let y = 800; for (const ln of lines) { for (const [x, s] of ln) { const w = s.length * 4.4; out.push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y, w } : { str: s, x, y, w }); } y -= 12; } return out; };
  const res = P.parse([pg([[[40, 'FECHA'], [100, 'COMPROBANTE'], [170, 'DETALLE DE TRANSACCION'], ['R:480', 'PESOS'], ['R:560', 'DOLARES']],
    [[170, 'SALDO ANTERIOR'], ['R:480', '1.000,00'], ['R:560', '0,00']], [[40, '05-10-26'], [100, '123456'], [170, 'COMPRA'], ['R:480', '500,00']], [[170, 'SALDO ACTUAL'], ['R:480', '1.400,00'], ['R:560', '0,00']]])]);
  const ok = res.check.state === 'mismatch';
  if (!ok) fails++;
  console.log((ok ? 'ok   ' : 'FAIL ') + 'a statement that does not add up is still flagged');
}
// a sentence of the legal text at the foot of page 1 ("…cancelados en pesos hasta la fecha…") is not a heading:
// page 2, which does not repeat the headings, keeps the columns of the table
{
  const pg = lines => { const out = []; let y = 800; for (const ln of lines) { for (const [x, s] of ln) { const w = s.length * 4.4; out.push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y, w } : { str: s, x, y, w }); } y -= 12; } return out; };
  const res = P.parse([pg([[[40, 'FECHA'], [100, 'COMPROBANTE'], [170, 'DETALLE DE TRANSACCION'], ['R:480', 'PESOS'], ['R:560', 'DOLARES']],
    [[170, 'SALDO ANTERIOR'], ['R:480', '1.000,00'], ['R:560', '10,00']], [[40, '01-10-26'], [170, 'SU PAGO EN PESOS'], ['R:480', '1.000,00-']],
    [[40, '05-10-26'], [100, '123456'], [170, 'COMPRA'], ['R:480', '500,00']],
    [[40, 'Los consumos en dólares podrán ser cancelados en pesos hasta la fecha de vencimiento de dicho resumen.']]]),
    pg([[[40, '06-10-26'], [100, '123457'], [170, 'NETFLIX'], ['R:560', '5,00']], [[40, '07-10-26'], [100, '123458'], [170, 'SUPER'], ['R:480', '250,00']],
      [[170, 'SALDO ACTUAL'], ['R:480', '750,00'], ['R:560', '15,00']]])]);
  const ok = res.check.state === 'ok' && res.rows.length === 4;
  if (!ok) fails++;
  console.log((ok ? 'ok   ' : 'FAIL ') + 'legal text at the foot of a page is not read as headings');
}
// a page that repeats the bank's letterhead (with the card's limits) above the headings, and page-break carry lines
// worded in other ways: neither is a movement
for (const carry of ['SALDO A TRANSPORTAR', 'Saldo transportado', 'Pasan a hoja siguiente', 'Total hoja', 'SUBTOTAL HOJA']) {
  const pg = lines => { const out = []; let y = 800; for (const ln of lines) { for (const [x, s] of ln) { const w = s.length * 4.4; out.push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y, w } : { str: s, x, y, w }); } y -= 12; } return out; };
  const H = [[40, 'FECHA'], [100, 'COMPROBANTE'], [170, 'DETALLE DE TRANSACCION'], ['R:480', 'PESOS'], ['R:560', 'DOLARES']];
  const res = P.parse([pg([H, [[170, 'SALDO ANTERIOR'], ['R:480', '1.000,00'], ['R:560', '10,00']], [[40, '01-10-26'], [170, 'SU PAGO EN PESOS'], ['R:480', '1.000,00-']],
    [[40, '05-10-26'], [100, '123456'], [170, 'COMPRA'], ['R:480', '500,00']], [[170, carry], ['R:480', '500,00'], ['R:560', '10,00']]]),
    pg([[[40, 'Banco Ejemplo S.A.']], [[300, 'Límite de compra'], ['R:480', '500.000,00']], [[300, 'Límite de financiación'], ['R:480', '250.000,00']], H,
      [[170, carry], ['R:480', '500,00'], ['R:560', '10,00']], [[40, '06-10-26'], [100, '123457'], [170, 'NETFLIX'], ['R:560', '5,00']], [[40, '07-10-26'], [100, '123458'], [170, 'SUPER'], ['R:480', '250,00']],
      [[170, 'SALDO ACTUAL'], ['R:480', '750,00'], ['R:560', '15,00']]])]);
  const ok = res.check.state === 'ok' && res.rows.length === 4;
  if (!ok) fails++;
  console.log((ok ? 'ok   ' : 'FAIL ') + `letterhead with limits above the headings of page 2, and "${carry}"`);
}
// "30-09-26 SALDO ANTERIOR 1.000,00": balance lines that start with a date are the balances, not movements
{
  const pg = lines => { const out = []; let y = 800; for (const ln of lines) { for (const [x, s] of ln) { const w = s.length * 4.4; out.push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y, w } : { str: s, x, y, w }); } y -= 12; } return out; };
  const res = P.parse([pg([[[40, 'FECHA'], [100, 'COMPROBANTE'], [170, 'DETALLE DE TRANSACCION'], ['R:480', 'PESOS'], ['R:560', 'DOLARES']],
    [[40, '30-09-26'], [170, 'SALDO ANTERIOR'], ['R:480', '1.000,00'], ['R:560', '10,00']], [[40, '01-10-26'], [170, 'SU PAGO EN PESOS'], ['R:480', '1.000,00-']],
    [[40, '05-10-26'], [100, '123456'], [170, 'COMPRA'], ['R:480', '500,00']], [[40, '30-10-26'], [170, 'SALDO ACTUAL'], ['R:480', '500,00'], ['R:560', '10,00']]])]);
  const ok = res.check.state === 'ok' && res.rows.length === 2 && res.check.ars.opening === 1000 && res.check.usd.closing === 10;
  if (!ok) fails++;
  console.log((ok ? 'ok   ' : 'FAIL ') + 'previous and current balance lines with a date');
}
// dates without a year (dd/mm) take it from the statement's own dates, not from an old date printed first
// ("Cliente desde 15/03/2015", "Ley 25.065 del 14/12/1998") nor from a far one ("Promoción válida hasta 30/06/2029")
for (const extra of ['Cliente desde 15/03/2015', 'Ley 25.065 del 14/12/1998', 'Promoción válida hasta el 30/06/2029']) {
  const pg = lines => { const out = []; let y = 800; for (const ln of lines) { for (const [x, s] of ln) { const w = s.length * 4.4; out.push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y, w } : { str: s, x, y, w }); } y -= 12; } return out; };
  const res = P.parse([pg([[[40, 'Mercado Pago - tarjeta de crédito']], [[40, extra]], [[40, 'Cierre 05/01/2027']], [[40, 'Saldo anterior'], ['R:560', '$ 0,00']],
    [[40, 'Fecha'], [110, 'Descripción'], ['R:560', 'Monto']], [[40, '28/12'], [110, 'COMPRA SUPERMERCADO'], ['R:560', '$ 1.000,00']], [[40, '03/01'], [110, 'COMPRA FARMACIA'], ['R:560', '$ 500,00']],
    [[110, 'Total a pagar'], ['R:560', '$ 1.500,00']]])]);
  const ok = res.check.state === 'ok' && res.rows.map(r => r.date).join() === '2026-12-28,2027-01-03';
  if (!ok) fails++;
  console.log((ok ? 'ok   ' : 'FAIL ') + `year of dd/mm dates with "${extra}" printed on the statement` + (ok ? '' : ' ' + res.rows.map(r => r.date).join()));
}
// one "Monto" column for pesos and dollars, with the currency written other ways: glued ("US$9,99"), "u$s", "U$D", "ARS"/"USD"
for (const [pre, upre] of [['$', 'US$'], ['$ ', 'u$s '], ['$ ', 'U$D '], ['ARS ', 'USD ']]) {
  const pg = lines => { const out = []; let y = 800; for (const ln of lines) { for (const [x, s] of ln) { const w = s.length * 4.4; out.push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y, w } : { str: s, x, y, w }); } y -= 12; } return out; };
  const res = P.parse([pg([[[40, 'Tarjeta de crédito Ejemplo']], [[40, 'Saldo anterior'], ['R:560', pre + '0,00']], [[40, 'Fecha'], [110, 'Descripción'], ['R:560', 'Monto']],
    [[40, '03/10/2026'], [110, 'COMPRA SUPERMERCADO'], ['R:560', pre + '1.000,00']], [[40, '05/10/2026'], [110, 'NETFLIX'], ['R:560', upre + '9,99']],
    [[40, '06/10/2026'], [110, 'DEVOLUCION'], ['R:560', '-' + pre + '100,00']], [[110, 'Total a pagar'], ['R:560', pre + '900,00']]])]);
  const nf = res.rows.find(r => /NETFLIX/.test(r.desc)), dv = res.rows.find(r => /DEVOLUCION/.test(r.desc));
  const ok = res.rows.length === 3 && nf && nf.usd === 9.99 && nf.ars == null && dv && dv.ars === -100 && res.check.ars.expected === 900 && res.check.ars.closing === 900;
  if (!ok) fails++;
  console.log((ok ? 'ok   ' : 'FAIL ') + `currency written "${pre.trim()}" and "${upre.trim()}" in one column`);
}
// balances above the table on their own lines, the dollars first ("Saldo anterior en dólares 10,00"), and a credit "1.000,00CR"
{
  const pg = lines => { const out = []; let y = 800; for (const ln of lines) { for (const [x, s] of ln) { const w = s.length * 4.4; out.push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y, w } : { str: s, x, y, w }); } y -= 12; } return out; };
  const res = P.parse([pg([[[40, 'Saldo anterior en dólares'], ['R:300', '10,00']], [[40, 'Saldo anterior en pesos'], ['R:300', '1.000,00']], [[40, 'Saldo actual en dólares'], ['R:300', '15,00']], [[40, 'Saldo actual en pesos'], ['R:300', '500,00']],
    [[40, 'FECHA'], [100, 'COMPROBANTE'], [170, 'DETALLE DE TRANSACCION'], ['R:480', 'PESOS'], ['R:560', 'DOLARES']],
    [[40, '01-10-26'], [170, 'SU PAGO EN PESOS'], ['R:480', '1.000,00CR']], [[40, '05-10-26'], [100, '123456'], [170, 'COMPRA'], ['R:480', '500,00']], [[40, '06-10-26'], [100, '123457'], [170, 'NETFLIX'], ['R:560', '5,00']]])]);
  const c = res.check, ok = c.state === 'ok' && res.rows.length === 3 && c.usd && c.usd.opening === 10 && c.usd.closing === 15 && c.ars.opening === 1000 && res.rows[0].ars === -1000;
  if (!ok) fails++;
  console.log((ok ? 'ok   ' : 'FAIL ') + 'balances in dollars and pesos on their own lines above the table, and a credit written 1.000,00CR');
}
// a description on two lines, the amount on the first one, with the voucher column left of the description (Prisma Visa)
{
  const pg = lines => { const out = []; let y = 800; for (const ln of lines) { for (const [x, s] of ln) { const w = s.length * 4.4; out.push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y, w } : { str: s, x, y, w }); } y -= 12; } return out; };
  const res = P.parse([pg([[[40, 'FECHA'], [100, 'COMPROBANTE'], [170, 'DETALLE DE TRANSACCION'], ['R:480', 'PESOS'], ['R:560', 'DOLARES']],
    [[40, '07-10-26'], [100, '123458'], [170, 'SUPERMERCADO EJEMPLO'], ['R:480', '250,00']], [[170, 'SUCURSAL CENTRO']], [[40, '08-10-26'], [100, '123459'], [170, 'FARMACIA'], ['R:480', '100,00']]])]);
  const ok = res.rows.length === 2 && res.rows[0].desc === 'SUPERMERCADO EJEMPLO SUCURSAL CENTRO' && res.rows[1].desc === 'FARMACIA';
  if (!ok) fails++;
  console.log((ok ? 'ok   ' : 'FAIL ') + 'second line of a description, with the voucher column left of it');
}
// one "Total consumos" per cardholder and then the total of the period: the last one is their sum, not one more
for (const grand of ['TOTAL CONSUMOS DEL PERIODO', 'SUBTOTAL']) {
  const pg = lines => { const out = []; let y = 800; for (const ln of lines) { for (const [x, s] of ln) { const w = s.length * 4.4; out.push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y, w } : { str: s, x, y, w }); } y -= 12; } return out; };
  const res = P.parse([pg([[[40, 'FECHA'], [100, 'COMPROBANTE'], [170, 'DETALLE DE TRANSACCION'], ['R:480', 'PESOS'], ['R:560', 'DOLARES']],
    [[170, 'SALDO ANTERIOR'], ['R:480', '1.000,00'], ['R:560', '0,00']], [[40, '01-10-26'], [170, 'SU PAGO EN PESOS'], ['R:480', '1.000,00-']],
    [[40, '05-10-26'], [100, '123456'], [170, 'COMPRA TITULAR'], ['R:480', '500,00']], [[170, 'TARJETA 1111 Total Consumos de TITULAR EJEMPLO'], ['R:480', '500,00'], ['R:560', '0,00']],
    [[40, '06-10-26'], [100, '123457'], [170, 'COMPRA ADICIONAL'], ['R:480', '300,00']], [[170, 'TARJETA 2222 Total Consumos de ADICIONAL EJEMPLO'], ['R:480', '300,00'], ['R:560', '0,00']],
    [[170, grand], ['R:480', '800,00'], ['R:560', '0,00']], [[40, '30-10-26'], [170, 'IMPUESTO DE SELLOS'], ['R:480', '10,00']], [[170, 'SALDO ACTUAL'], ['R:480', '810,00'], ['R:560', '0,00']]])]);
  const ok = res.check.state === 'ok' && res.check.ars.subtotal === 800 && res.rows.length === 4;
  if (!ok) fails++;
  console.log((ok ? 'ok   ' : 'FAIL ') + `two cardholders' totals and "${grand}" of both`);
}
// a charge without a date that names a balance ("INTERESES S/SALDO ANTERIOR") is a movement, not the balance
for (const t of ['INTERESES S/SALDO ANTERIOR', 'COMISION SALDO TOTAL ADEUDADO', 'PUNITORIOS SALDO AL 30/09']) {
  const pg = lines => { const out = []; let y = 800; for (const ln of lines) { for (const [x, s] of ln) { const w = s.length * 4.4; out.push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y, w } : { str: s, x, y, w }); } y -= 12; } return out; };
  const res = P.parse([pg([[[40, 'FECHA'], [100, 'COMPROBANTE'], [170, 'DETALLE DE TRANSACCION'], ['R:480', 'PESOS'], ['R:560', 'DOLARES']],
    [[170, 'SALDO ANTERIOR'], ['R:480', '1.000,00'], ['R:560', '0,00']], [[40, '05-10-26'], [100, '123456'], [170, 'COMPRA'], ['R:480', '500,00']],
    [[170, t], ['R:480', '50,00']], [[170, 'SALDO ACTUAL'], ['R:480', '1.550,00'], ['R:560', '0,00']]])]);
  const ok = res.check.state === 'ok' && res.rows.length === 2 && res.rows[1].ars === 50;
  if (!ok) fails++;
  console.log((ok ? 'ok   ' : 'FAIL ') + `charge "${t}" read as a movement`);
}
// amounts drawn 3 or 4 points above or below their row's baseline (a larger font, or centred in the cell)
for (const d of [3, -3, 4, -4]) {
  const out = []; let y = 800;
  for (const ln of [[[40, 'FECHA'], [100, 'COMPROBANTE'], [170, 'DETALLE DE TRANSACCION'], ['R:480', 'PESOS'], ['R:560', 'DOLARES']],
    [[170, 'SALDO ANTERIOR'], ['R:480', '1.000,00', d], ['R:560', '0,00', d]], [[40, '05-10-26'], [100, '123456'], [170, 'COMPRA'], ['R:480', '500,00', d]],
    [[40, '06-10-26'], [100, '123457'], [170, 'COMPRA 2'], ['R:480', '250,00', d]], [[170, 'SALDO ACTUAL'], ['R:480', '1.750,00', d], ['R:560', '0,00', d]]]) {
    for (const [x, s, dy] of ln) { const w = s.length * 4.4; out.push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y: y + (dy || 0), w } : { str: s, x, y: y + (dy || 0), w }); } y -= 14;
  }
  const res = P.parse([out]);
  const ok = res.check.state === 'ok' && res.rows.length === 2;
  if (!ok) fails++;
  console.log((ok ? 'ok   ' : 'FAIL ') + `amounts ${d} points off the row's baseline`);
}
// a box beside the table, right of its last column, at the height of the movements: not part of them
{
  const pg = lines => { const out = []; let y = 800; for (const ln of lines) { for (const [x, s] of ln) { const w = s.length * 4.4; out.push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y, w } : { str: s, x, y, w }); } y -= 12; } return out; };
  const res = P.parse([pg([[[40, 'FECHA'], [100, 'COMPROBANTE'], [170, 'DETALLE DE TRANSACCION'], ['R:420', 'PESOS'], ['R:480', 'DOLARES']], [[170, 'SALDO ANTERIOR'], ['R:420', '1.000,00'], ['R:480', '0,00']],
    [[40, '05-10-26'], [100, '123456'], [170, 'COMPRA'], ['R:420', '500,00'], [500, 'Pago mínimo'], ['R:575', '100,00']],
    [[40, '06-10-26'], [100, '123457'], [170, 'COMPRA 2'], ['R:420', '250,00'], [500, 'Vencimiento'], [560, '10/11/26']], [[500, 'Pago mínimo U$S'], ['R:575', '0,00']],
    [[170, 'SALDO ACTUAL'], ['R:420', '1.750,00'], ['R:480', '0,00']]])]);
  const ok = res.check.state === 'ok' && res.rows.length === 2 && res.rows[0].desc === 'COMPRA' && res.rows[0].usd == null && res.rows[1].desc === 'COMPRA 2';
  if (!ok) fails++;
  console.log((ok ? 'ok   ' : 'FAIL ') + 'a box beside the table is not part of the movements');
}
// undated charges at the top of a page that repeats the headings (First Data prints taxes without a date)
{
  const pg = lines => { const out = []; let y = 800; for (const ln of lines) { for (const [x, s] of ln) { const w = s.length * 4.4; out.push(typeof x === 'string' ? { str: s, x: +x.slice(2) - w, y, w } : { str: s, x, y, w }); } y -= 12; } return out; };
  const H = [[40, 'FECHA'], [100, 'NRO. CUPON'], [170, 'DETALLE DE TRANSACCION'], ['R:480', 'PESOS'], ['R:560', 'DOLARES']];
  const res = P.parse([pg([H, [[170, 'SALDO ANTERIOR'], ['R:480', '1.000,00'], ['R:560', '0,00']], [[40, '05 Oct 26'], [100, '123456'], [170, 'COMPRA'], ['R:480', '500,00']]]),
    pg([[[40, 'Banco Ejemplo - Hoja 2']], H, [[170, 'IMPUESTO DE SELLOS'], ['R:480', '10,00']], [[170, 'INTERESES FINANCIACION'], ['R:480', '20,00']], [[170, 'SALDO ACTUAL'], ['R:480', '1.530,00'], ['R:560', '0,00']]])]);
  const ok = res.check.state === 'ok' && res.rows.length === 3;
  if (!ok) fails++;
  console.log((ok ? 'ok   ' : 'FAIL ') + 'undated charges right under the headings repeated on the next page');
}
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
