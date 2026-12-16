// The converter page (public/app.js) run in Node with a stand-in page and a stand-in PDF reader, so its exports are
// checked as a person gets them: percepciones of several statements summed, and a statement's .xlsx and .csv.
// The statements are made-up lines (no real data), handed over as the text items PDF.js would give.
const fs = require('fs'), path = require('path'), vm = require('vm');
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL ' + m); } };
const PUB = path.join(__dirname, '..', 'public');

// a made-up PDF: '%PDF-' and the page as JSON; each line is [x, text] pairs, 'R:x' right-aligns the text at x (amounts)
function pdf(lines) {
  const items = []; let y = 800;
  for (const ln of lines) { for (const [x, s] of ln) { const w = s.length * 4.4; items.push({ str: s, x: typeof x === 'string' ? +x.slice(2) - w : x, y, w }); } y -= 12; }
  const b = Buffer.from('%PDF-1.4\n' + JSON.stringify([items]));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}
const fakePdfjs = {
  getDocument({ data }) {
    const pages = JSON.parse(Buffer.from(data).toString().slice(9));
    const doc = { numPages: pages.length, destroy() {}, getPage: i => Promise.resolve({ getTextContent: () => Promise.resolve({ items: pages[i - 1].map(it => ({ str: it.str, transform: [1, 0, 0, 1, it.x, it.y], width: it.w })) }) }) };
    return { promise: Promise.resolve(doc), destroy() {} };
  },
};

function page(kind) {
  const downloads = [], blobs = new Map(), ids = new Map(); let nb = 0;
  class El {
    constructor(tag) { this.tagName = tag; this.hidden = false; this.textContent = ''; this.dataset = {}; this.style = {}; this.children = []; this.checked = false; this.files = []; this.value = '';
      this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false }; this._on = {}; }
    addEventListener(ev, fn) { (this._on[ev] = this._on[ev] || []).push(fn); }
    async fire(ev) { for (const fn of this._on[ev] || []) await fn({ preventDefault() {} }); }
    click() { if (this.tagName === 'a' && this.download) downloads.push({ name: this.download, blob: blobs.get(this.href) }); return this.fire('click'); }
    appendChild(c) { this.children.push(c); return c; } append(...c) { this.children.push(...c); } remove() {}
    replaceChildren(...c) { this.children = c; } querySelector() { return new El('div'); } querySelectorAll() { return []; }
    getBoundingClientRect() { return { top: 0 }; } scrollIntoView() {} focus() {} setAttribute() {}
  }
  const document = { body: new El('body'), head: new El('head'), createElement: t => new El(t), createDocumentFragment: () => new El('frag'), dispatchEvent() {}, addEventListener() {},
    querySelector: s => { if (!ids.has(s)) ids.set(s, new El('div')); return ids.get(s); }, querySelectorAll: () => [] };
  document.body.dataset.page = kind;
  const ctx = { document, console, setTimeout, clearTimeout, URLSearchParams, TextEncoder, Blob, innerHeight: 800, location: { search: '' },
    performance: { now: () => Date.now() }, matchMedia: () => ({ matches: true }), CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    URL: { createObjectURL: b => { const u = 'blob:' + ++nb; blobs.set(u, b); return u; }, revokeObjectURL() {} }, fetch: () => Promise.reject(new Error('offline')), __pdfjs: fakePdfjs, addEventListener() {}, removeEventListener() {} };
  ctx.window = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  for (const f of ['resumen.js', 'xlsx-lite.js']) vm.runInContext(fs.readFileSync(path.join(PUB, f), 'utf8'), ctx, { filename: f });
  // the page loads PDF.js as a module from /vendor: here it gets the stand-in reader
  const src = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8').replace(/import\('\/vendor\/pdfjs\/pdf\.min\.mjs'\)\.then\(m => \{[\s\S]*?return m;\s*\}\)/, 'Promise.resolve(__pdfjs)');
  ok(src.includes('Promise.resolve(__pdfjs)'), 'the PDF reader is swapped in');
  vm.runInContext(src, ctx, { filename: 'app.js' });
  const $ = s => document.querySelector(s);
  return { $, downloads,
    async drop(files) { $('#file').files = files.map(([name, buf]) => ({ name, arrayBuffer: () => Promise.resolve(buf) })); await $('#file').fire('change'); },
    press: id => $(id).fire('click') };
}
// the files of a stored (uncompressed) zip, by name
function unzip(blobBuf) {
  const buf = new Uint8Array(blobBuf), out = {}, dv = new DataView(buf.buffer);
  for (let o = 0; dv.getUint32(o, true) === 0x04034b50;) {
    const size = dv.getUint32(o + 18, true), nl = dv.getUint16(o + 26, true), xl = dv.getUint16(o + 28, true);
    out[Buffer.from(buf.subarray(o + 30, o + 30 + nl)).toString()] = Buffer.from(buf.subarray(o + 30 + nl + xl, o + 30 + nl + xl + size)).toString(); o += 30 + nl + xl + size;
  }
  return out;
}
const cells = xml => [...xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*?(?:\/>|>([\s\S]*?)<\/c>)/g)].reduce((a, m) => { a[m[1]] = (m[2] || '').replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/^\||\|$/g, ''); return a; }, {});

const H = [[40, 'FECHA'], [100, 'COMPROBANTE'], [180, 'DESCRIPCION'], [330, 'CUOTA'], ['R:460', 'PESOS'], ['R:540', 'DOLARES']];
// a card statement of one month: a purchase in dollars, a purchase in cuotas and the 30% on the dollars
const stmt = (mm, base, perc, extra) => pdf([[[40, 'CIERRE ANTERIOR'], [120, `28-${mm === '10' ? 'Sep' : 'Oct'}-26`], [220, 'CIERRE ACTUAL'], [300, `28-${mm === '10' ? 'Oct' : 'Nov'}-26`]], H,
  [[40, `05-${mm}-26`], [100, '123456'], [180, 'NETFLIX.COM'], ['R:540', '15,00']],
  [[40, `06-${mm}-26`], [100, '000777'], [180, 'GARBARINO'], [330, '02/06'], ['R:460', '10.000,00']],
  ...(extra || []),
  [[40, `28-${mm}-26`], [180, `DB.RG 5617 30% ( ${base} )`], ['R:460', perc]]]);

(async () => {
  // 1) the percepciones page: two statements named the same, as banks name every month's file, and the same one again
  const pp = page('/percepciones');
  await pp.drop([['resumen.pdf', stmt('10', '20000,00', '6.000,00')], ['resumen.pdf', stmt('11', '10000,00', '3.000,00',
    [[[40, '07-11-26'], [180, 'DEV.IMP. RG 5617 30%( 20000,00)'], ['R:460', '-6.000,00']]])], ['resumen.pdf', stmt('10', '20000,00', '6.000,00')]]);
  const names = pp.$('#percFiles').children.filter(li => li.className !== 'skip').map(li => li.textContent);
  ok(names.length === 2 && /^resumen:/.test(names[0]) && /^resumen \(2\):/.test(names[1]), 'two statements with the same file name keep apart, the same one twice counts once: ' + JSON.stringify(names));
  ok(pp.$('#percTotal').textContent === '$ 3.000,00', 'net of the two months: ' + pp.$('#percTotal').textContent);
  await pp.press('#percX');
  const px = pp.downloads.pop(); ok(px && px.name === 'percepciones-dolar-tarjeta.xlsx', 'percepciones workbook downloaded');
  const pf = unzip(await px.blob.arrayBuffer()), pm = cells(pf['xl/worksheets/sheet1.xml']), pl = cells(pf['xl/worksheets/sheet2.xml']);
  ok(pm.A5 === 'octubre 2026' && pm.D5 === '0' && pm.A6 === 'noviembre 2026' && pm.D6 === '3000', 'month by month, the refund in October: ' + JSON.stringify([pm.A5, pm.D5, pm.A6, pm.D6]));
  ok(pm.D7 === 'SUM(D5:D6)|3000' && pm.B7 === 'SUM(B5:B6)|9000', 'totals with their value: ' + pm.D7 + ' ' + pm.B7);
  ok(pl.B2 === 'resumen' && pl.B3 === 'resumen (2)' && pl.F3 === 'octubre 2026' && pl.D3 === 'Devolución', 'each line says its statement and the month a refund lowers: ' + JSON.stringify(pl));

  // the holder's statement and an additional card's, both "resumen.pdf", repeat the same percepción: the note still shows
  const ap = page('/percepciones');
  await ap.drop([['resumen.pdf', stmt('10', '20000,00', '6.000,00')], ['resumen.pdf', stmt('10', '20000,00', '6.000,00', [[[40, '09-10-26'], [180, 'KIOSCO'], ['R:460', '500,00']]])]]);
  const notes = ap.$('#percFiles').children.filter(li => li.className === 'skip').map(li => li.textContent);
  ok(notes.some(n => /^resumen y resumen \(2\) repiten una percepción/.test(n)), 'repeated percepción between two files of the same name: ' + JSON.stringify(notes));

  // 2) the converter: one statement, its .xlsx and its .csv
  const cp = page('/');
  await cp.drop([['Resumen Octubre.pdf', stmt('10', '20000,00', '6.000,00')]]);
  await cp.press('#dlX'); await cp.press('#dlC');
  const [x, c] = cp.downloads;
  ok(x && x.name === 'Resumen Octubre.xlsx' && c && c.name === 'Resumen Octubre.csv', 'file names ' + JSON.stringify(cp.downloads.map(d => d.name)));
  const xf = unzip(await x.blob.arrayBuffer()), mv = cells(xf['xl/worksheets/sheet2.xml']);
  ok(mv.A2 === '46300' && mv.E3 === '02/06' && mv.F3 === '10000', 'dates as Excel days, the cuota as text, pesos as a number: ' + JSON.stringify([mv.A2, mv.E3, mv.F3]));
  ok(mv.F5 === 'SUBTOTAL(9,F2:F4)|16000' && mv.G5 === 'SUBTOTAL(9,G2:G4)|15', 'totals with their value: ' + mv.F5 + ' ' + mv.G5);
  const csv = Buffer.from(await c.blob.arrayBuffer()).toString('utf8').split('\r\n');
  ok(csv[0] === '﻿Fecha;Descripción;Tipo;Comprobante;Cuota;Pesos;Dólares;Página;Revisar', 'csv heading ' + csv[0]);
  ok(csv[2] === '06/10/2026;GARBARINO;Consumo;"=""000777""";"=""02/06""";10000,00;;1;', 'csv row with cuota and comprobante as text: ' + csv[2]);
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL', e); process.exit(1); });
