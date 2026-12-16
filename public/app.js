// Converter page: read the PDF in the browser, parse it (resumen.js), show the balance check, export xlsx/csv.
(function () {
  'use strict';
  const P = window.ResumenParser;
  const APP_VERSION = '0.1.0';
  // PDF.js (ES module) and its worker (about 1.7 MB) are fetched at the first sign of a person on the page (the mouse moves,
  // a tap, a key, a scroll, a file dragged in), so a conversion also works with the network off: anyone can load the page,
  // cut the connection and convert to see that nothing is sent. Programs that only load the page never fetch it.
  let pdfjsLoading = null;
  function pdfLib() {
    if (!pdfjsLoading) {
      pdfjsLoading = import('/vendor/pdfjs/pdf.min.mjs').then(m => {
        m.GlobalWorkerOptions.workerPort = new Worker('/vendor/pdfjs/pdf.worker.min.mjs', { type: 'module' });
        return m;
      }).catch(e => { pdfjsLoading = null; throw new Stop('error', 'No se pudo cargar el lector de PDF. Revisá la conexión y recargá la página.'); });
    }
    return pdfjsLoading;
  }
  const WARM_ON = ['pointermove', 'pointerdown', 'touchstart', 'keydown', 'scroll', 'wheel', 'dragenter', 'focusin'];
  const warmUp = () => { WARM_ON.forEach(t => removeEventListener(t, warmUp, true)); pdfLib().catch(() => {}); };
  WARM_ON.forEach(t => addEventListener(t, warmUp, { capture: true, passive: true }));
  // pages carry different parts of the converter (the percepciones page has no balance check, download or rows):
  // a part that is not on the page is a detached stand-in, so the code that fills it does nothing
  const absent = new Map();
  const $ = s => document.querySelector(s) || absent.get(s) || (absent.set(s, document.createElement('div')), absent.get(s));
  const PERC = document.body.dataset.page === '/percepciones';   // the percepciones tool: several statements, summed by month
  const fmt = v => v == null ? '' : v.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dmy = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '';
  const T = (type, data) => { try { window.RenglonTelemetry && window.RenglonTelemetry.send(type, data); } catch (e) {} };
  let result = null, baseName = 'resumen', shownName = 'resumen', runId = 0, fid = null, lastLayout = null, lastOutcome = null, isSample = false, lastPages = null;

  // Safety limits: a hostile or broken PDF must not freeze the browser.
  const LIMITS = { bytes: 25 * 1024 * 1024, pages: 300, textChars: 3000000, itemsPerPage: 25000, totalMs: 60000, pageMs: 8000, ocrPages: 20, ocrMs: 240000 };
  class Stop extends Error { constructor(outcome, msg) { super(msg); this.outcome = outcome; } }
  const withTimeout = (p, ms, outcome, msg) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Stop(outcome, msg)), ms))]);
  const isPdf = buf => String.fromCharCode.apply(null, new Uint8Array(buf, 0, Math.min(1024, buf.byteLength))).indexOf('%PDF-') !== -1;

  // ---- password-protected statements (ICBC and others): the password is typed here, used by PDF.js in this page and
  // kept only in memory for this visit, so the next statement with the same password opens by itself. It is never sent.
  const PW_STOP = 'Este PDF tiene contraseña. Escribila para abrirlo (no sale de tu navegador), o bajá una copia sin contraseña desde el home banking.';
  let lastPw = null;
  function askPassword(wrong) {
    const form = $('#pwForm'), inp = $('#pwInput');
    if (!form.querySelector) return Promise.resolve(null);   // a page without the form
    $('#pwMsg').textContent = wrong ? 'La contraseña no es correcta. Probá de nuevo.' : '';
    form.hidden = false; inp.value = ''; inp.focus();
    return new Promise(resolve => {
      const done = v => { form.hidden = true; form.onsubmit = null; $('#pwCancel').onclick = null; resolve(v); };
      form.onsubmit = e => { e.preventDefault(); if (inp.value) done(inp.value); };
      $('#pwCancel').onclick = () => done(null);
    });
  }
  // opens the document; the time limit stops while the person types the password
  function openDoc(task) {
    return new Promise((resolve, reject) => {
      let timer = null, triedLast = false;
      const arm = () => { clearTimeout(timer); timer = setTimeout(() => reject(new Stop('timeout', 'Abrir el PDF tardó demasiado.')), 15000); };
      task.onPassword = (update, reason) => {
        clearTimeout(timer);
        if (lastPw && !triedLast) { triedLast = true; arm(); update(lastPw); return; }
        $('#status').textContent = ''; $('#status').dataset.state = '';   // the form says it
        askPassword(reason === 2 && !!task._askedOnce).then(pw => {   // 2: the password typed was wrong
          task._askedOnce = true;
          if (pw == null) { task.destroy(); reject(new Stop('password', PW_STOP)); return; }
          lastPw = pw; $('#status').textContent = 'Leyendo el PDF…'; arm(); update(pw);
        });
      };
      arm();
      task.promise.then(d => { clearTimeout(timer); resolve(d); }, e => { clearTimeout(timer); reject(e); });
    });
  }

  async function extract(buf, run) {
    const task = (await pdfLib()).getDocument({ data: buf, isEvalSupported: false, disableFontFace: true, useSystemFonts: false,
      disableAutoFetch: true, disableStream: true, stopAtErrors: false, enableXfa: false });
    let doc;
    try { doc = await openDoc(task); }
    catch (e) {
      if (e && e.name === 'PasswordException') throw new Stop('password', PW_STOP);
      throw e;
    }
    const started = performance.now();
    try {
      if (doc.numPages > LIMITS.pages) throw new Stop('too_many_pages', `Este PDF tiene ${doc.numPages} páginas. El límite es ${LIMITS.pages}.`);
      const pages = []; let chars = 0;
      for (let i = 1; i <= doc.numPages; i++) {
        if (performance.now() - started > LIMITS.totalMs) throw new Stop('timeout', 'La lectura tardó demasiado y se frenó. Probá de nuevo dejando esta pestaña abierta mientras lee, o desde una computadora.');
        const tc = await withTimeout(doc.getPage(i).then(pg => pg.getTextContent()), LIMITS.pageMs, 'timeout', `La página ${i} tardó demasiado y se frenó.`);
        if (tc.items.length > LIMITS.itemsPerPage) throw new Stop('too_much_text', `La página ${i} tiene una cantidad de texto fuera de lo común y no se procesó.`);
        const items = tc.items.map(it => ({ str: String(it.str || '').slice(0, 500), x: it.transform[4], y: it.transform[5], w: it.width }));
        chars += items.reduce((a, it) => a + it.str.length, 0);
        if (chars > LIMITS.textChars) throw new Stop('too_much_text', 'Este PDF tiene una cantidad de texto fuera de lo común y no se procesó.');
        pages.push(items);
        if (run === runId) $('#status').textContent = `Leyendo la página ${i} de ${doc.numPages}…`;
      }
      return pages;
    } finally { doc.destroy(); }
  }

  // ---- statements that are a picture (a scan, a photo, or BBVA's account PDFs, which carry no text): read here with
  // character recognition (Tesseract, self-hosted, in a worker of this page). Its files (about 6 MB) are fetched only for these.
  let ocrLoading = null;
  function ocrEngine() {
    if (!ocrLoading) {
      ocrLoading = new Promise((res, rej) => {
        if (window.Tesseract) return res(window.Tesseract);
        const sc = document.createElement('script'); sc.src = '/vendor/tesseract/tesseract.min.js';
        sc.onload = () => window.Tesseract ? res(window.Tesseract) : rej(new Error('ocr'));
        sc.onerror = () => rej(new Error('ocr'));
        document.head.appendChild(sc);
      }).then(Tess => {
        // the faster engine for browsers with SIMD (nearly all), the plain one for the rest
        const simd = WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
        return Tess.createWorker('spa', 1, { workerPath: '/vendor/tesseract/worker.min.js', corePath: `/vendor/tesseract/tesseract-core-${simd ? 'simd-' : ''}lstm.wasm.js`,
          langPath: '/vendor/tesseract/lang', gzip: true, workerBlobURL: false, cacheMethod: 'none' });
      }).catch(e => { ocrLoading = null; throw new Stop('ocr_load', 'No se pudo cargar el lector de imágenes. Revisá la conexión y probá de nuevo.'); });
    }
    return ocrLoading;
  }
  async function ocrExtract(buf, run) {
    const engine = await withTimeout(ocrEngine(), 90000, 'timeout', 'Cargar el lector de imágenes tardó demasiado. Revisá la conexión y probá de nuevo.');
    // maxImageSize: a picture far larger than a 600 dpi scan (50 megapixels; a hostile PDF) is skipped instead of filling the memory
    const task = (await pdfLib()).getDocument({ data: buf, isEvalSupported: false, disableFontFace: true, useSystemFonts: false,
      disableAutoFetch: true, disableStream: true, stopAtErrors: false, enableXfa: false, maxImageSize: 50e6 });
    const doc = await openDoc(task);
    const started = performance.now();
    try {
      const n = Math.min(doc.numPages, LIMITS.ocrPages), pages = [];
      for (let i = 1; i <= n; i++) {
        if (performance.now() - started > LIMITS.ocrMs) throw new Stop('timeout', 'Leer las imágenes tardó demasiado y se frenó.');
        if (run !== runId) return pages;
        $('#status').textContent = `Este PDF es una imagen: leyendo el texto de la página ${i} de ${n}… (tarda unos segundos por página)`;
        const pg = await doc.getPage(i);
        const base = pg.getViewport({ scale: 1 });
        const scale = Math.min(3, 3500 / Math.max(base.width, base.height));
        const vp = pg.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        await withTimeout(pg.render({ canvasContext: ctx, viewport: vp }).promise, 20000, 'timeout', `La página ${i} tardó demasiado y se frenó.`);
        const { data } = await withTimeout(engine.recognize(canvas, {}, { blocks: true, text: false }), 60000, 'timeout', `La página ${i} tardó demasiado y se frenó.`);
        pages.push(P.fromOcr(data.blocks, scale, base.height));
        canvas.width = canvas.height = 0;
      }
      pages.skipped = doc.numPages - n;
      return pages;
    } finally { doc.destroy(); }
  }
  // the date of today here (not in UTC, which is already tomorrow from 21:00 in Argentina)
  const localIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  // buf is null for a file over the size limit, which is never read into memory (size: its size in bytes)
  async function handle(buf, name, size) {
    const run = ++runId;
    fid = window.RenglonTelemetry ? window.RenglonTelemetry.newFileId() : null;
    const bytes = buf ? buf.byteLength : size || 0, sizeKb = Math.round(bytes / 1024);
    T('select', { fid, size_kb: sizeKb });
    ['#results', '#warnCard', '#dlCard', '#rowsCard', '#layoutCard', '#tfb'].forEach(s => $(s).hidden = true);
    $('#percNow').hidden = true;
    result = null; lastLayout = null;
    baseName = (name || 'resumen').replace(/\.pdf$/i, '').replace(/[^\w.\- ]+/g, '_').slice(0, 80) || 'resumen';
    // the name as the person sees it in their folder (shown only as text); baseName is the safe one for downloaded files
    shownName = (name || 'resumen').replace(/\.pdf$/i, '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 80) || 'resumen';
    const t0 = performance.now();
    const fail = (outcome, msg, error) => { if (run !== runId) return { error: msg }; $('#status').textContent = msg; $('#status').dataset.state = 'bad'; T('convert', { fid, outcome, error: error || outcome, size_kb: sizeKb, ms: Math.round(performance.now() - t0) }); return { error: msg }; };
    if (!buf || bytes > LIMITS.bytes) return fail('too_large', `Este archivo pesa ${(bytes / 1048576).toFixed(1)} MB y el límite es 25 MB. Si junta varios meses, bajá del home banking el resumen de un mes por vez.`);
    if (!isPdf(buf)) return fail('not_pdf', 'Este archivo no es un PDF. Bajá el resumen en PDF desde el home banking (no sirve una captura de pantalla ni un Excel).');
    $('#status').textContent = 'Leyendo el PDF…'; $('#status').dataset.state = '';
    try {
      // PDF.js takes the bytes it is given, so it gets a copy: a picture statement is opened a second time to read its images
      let pages = await extract(buf.slice(0), run);
      if (run !== runId) return;
      let ocr = false;
      if (pages.reduce((a, p) => a + p.reduce((b, i) => b + i.str.length, 0), 0) < 50) {
        pages = await ocrExtract(buf, run);
        if (run !== runId) return;
        ocr = true;
        if (pages.reduce((a, p) => a + p.reduce((b, i) => b + i.str.length, 0), 0) < 50) return fail('no_text', 'No encontramos texto en este PDF, ni leyendo sus imágenes. Si es una foto o un escaneo, probá con el PDF original del home banking; si tiene contraseña, la podés escribir acá.');
      }
      lastPages = pages;
      result = P.parse(pages);
      if (ocr) {
        result.ocr = true;
        result.warnings.unshift('Este PDF es una imagen, así que su texto se leyó con reconocimiento de caracteres. Puede confundir algún número: revisá los importes contra el resumen, sobre todo si los saldos no cierran.'
          + (pages.skipped ? ` Se leyeron las primeras ${LIMITS.ocrPages} páginas de ${LIMITS.ocrPages + pages.skipped}.` : ''));
      }
      const ms = Math.round(performance.now() - t0);
      render(result, pages.length);
      showPerc();
      // take the person to the download (and the checks under it) when it is off screen; on the percepciones page, to the totals
      const dl = PERC ? $('#percCard') : $('#dlCard');
      if (!dl.hidden && dl.getBoundingClientRect().top > innerHeight * 0.8) dl.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      const st = result.check.state;
      const outcome = !result.rows.length ? 'no_rows' : st === 'ok' ? 'ok' : st === 'mismatch' ? 'mismatch' : 'no_total';
      lastOutcome = outcome;
      lastLayout = outcome === 'ok' ? null : buildLayout(pages);
      offerLayout();
      if (outcome === 'no_rows' && !isSample) $('#layoutCard').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
      T('convert', { fid, outcome, error: outcome === 'ok' ? null : outcome === 'no_rows' ? (result.diagnosis || 'layout_not_recognized') : outcome, software: result.kind, broker: result.issuer,
        pages: pages.length, rows: result.rows.length, sections: accts().length || 1, sections_ok: accts().length ? accts().filter(a => a.state === 'ok').length : (st === 'ok' ? 1 : 0), flagged: result.rows.filter(r => r.flags.length).length, ms, size_kb: sizeKb });
      return outcome === 'no_rows' ? { error: $('#status').textContent } : {};
    } catch (e) {
      if (e instanceof Stop) return fail(e.outcome, e.message);
      console.error(e);
      return fail('error', 'No se pudo leer este PDF: puede estar dañado o tener un formato que todavía no leemos. Probá bajarlo de nuevo del home banking; si sigue igual, escribinos a gianfrancopolicari@gmail.com.', ((e && e.name) || 'unknown').replace(/[^A-Za-z0-9_]/g, '').toLowerCase().slice(0, 40) || 'unknown');
    }
  }

  // several accounts in one statement (pesos, dollars, checking): each one has its own check
  const accts = () => (result && result.check && result.check.accounts) || [];
  const acctName = (a, i) => a.title || `Cuenta ${i + 1}${a.currency !== 'ARS' ? ' en ' + a.currency : ''}`;
  const esc = x => String(x).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const STATE = { ok: ['ok', 'Cierra'], mismatch: ['bad', 'No cierra'], 'no-total': ['warn', 'Sin saldo para controlar'] };
  // reconciliation: opening + additions - subtractions = calculated closing, against the statement's own figures.
  // lines: [op, label, value, statementFigure?] where a statement figure is shown as a "según el resumen" line.
  function card(title, sub, c, lines) {
    const [cls, txt] = STATE[c.state] || STATE['no-total'];
    const v = x => x == null ? '<span class="na">—</span>' : fmt(x);
    const differs = (a, b) => a != null && b != null && Math.abs(a - b) > 0.011;
    const body = lines.map(([op, label, val, stmt, stmtLabel]) =>
      `<tr><td class="op">${op}</td><th scope="row">${label}</th><td class="n">${v(val)}</td></tr>` +
      (stmt != null ? `<tr class="stmt sub${differs(val, stmt) ? ' off' : ''}"><td class="op"></td><th scope="row">${stmtLabel}</th><td class="n">${v(stmt)}</td></tr>` : '')).join('');
    const el = document.createElement('div'); el.className = 'box ' + cls;
    el.innerHTML = `<div class="h"><div class="t"><b>${esc(title)}</b><span>${esc(sub)}</span></div><span class="pill ${cls}">${c.state === 'ok' ? '✓ ' : ''}${txt}</span></div>
      <table class="rec"><tbody>
      <tr><td class="op"></td><th scope="row">Saldo anterior</th><td class="n">${v(c.opening)}</td></tr>
      ${body}
      <tr class="total"><td class="op">=</td><th scope="row">Saldo calculado</th><td class="n">${v(c.expected)}</td></tr>
      <tr class="stmt${differs(c.expected, c.closing) ? ' off' : ''}"><td class="op"></td><th scope="row">Saldo final según el resumen</th><td class="n">${v(c.closing)}</td></tr>
      </tbody></table>`;
    return el;
  }
  const r2 = x => Math.round(x * 100) / 100;
  // the value of a total, written next to its formula for the viewers that do not calculate
  const colSum = (rows, i) => r2(rows.reduce((a, r) => a + (r[i] && typeof r[i].money === 'number' ? r[i].money : 0), 0));

  function render(res, nPages) {
    const n = res.rows.length, st = res.check.state;
    if (PERC) {   // only the percepciones matter here: no balance check, download or rows
      $('#status').textContent = n ? `${shownName}: se leyeron ${n} movimientos de ${nPages} página${nPages === 1 ? '' : 's'}.` + (res.ocr ? ' Es una imagen y se leyó con reconocimiento de caracteres: revisá los importes contra el resumen.' : '') : `${shownName}: no se encontraron movimientos. Puede que su formato todavía no esté soportado.`;
      $('#status').dataset.state = n ? 'ok' : 'bad';
      return;
    }
    $('#status').textContent = !n ? 'No se encontraron movimientos en este PDF. Puede que su formato todavía no esté soportado.'
      : `Se leyeron ${n} movimiento${n === 1 ? '' : 's'} de ${nPages} página${nPages === 1 ? '' : 's'}. ` + (st === 'ok' ? 'Los saldos cierran.' : st === 'mismatch' ? 'Los saldos no cierran: puede faltar o sobrar algún movimiento. Abajo, en "Control de saldos", comparalo con tu resumen.' : 'No encontramos el saldo anterior o el final para controlar: compará los totales con tu resumen.');
    $('#status').dataset.state = !n ? 'bad' : st === 'ok' ? 'ok' : 'warn';
    const sum = $('#sum'); sum.replaceChildren();
    if (res.kind === 'cuenta') {
      const parts = accts().length ? accts().map((c, i) => [acctName(c, i), c, res.rows.filter(r => r.acct === i + 1)]) : [['Cuenta', res.check, res.rows]];
      for (const [name, c, rows] of parts) {
        const cred = r2(rows.reduce((a, r) => a + (r.credit || 0), 0)), deb = r2(rows.reduce((a, r) => a + (r.debit || 0), 0));
        sum.appendChild(card(name, `${rows.length} movimientos${c.currency && c.currency !== 'ARS' ? ' en ' + c.currency : ''}${c.breaks ? `, ${c.breaks} con el saldo cortado` : ''}`, c,
          [['+', 'Créditos', cred, c.totalCredits ? c.totalCredits.statement : null, 'Total créditos según el resumen'], ['−', 'Débitos', deb, c.totalDebits ? c.totalDebits.statement : null, 'Total débitos según el resumen']]));
      }
    } else {
      for (const [key, title, word] of [['ars', 'Pesos', 'en pesos'], ['usd', 'Dólares', 'en dólares']]) {
        const c = res.check[key]; if (!c) continue;
        const count = res.rows.filter(r => r[key] != null).length;
        sum.appendChild(card(title, `${count} movimientos ${word}`, c, [
          ['+', 'Consumos', c.consumos, c.subtotal, 'Total consumos según el resumen'],
          ['+', 'Impuestos, cargos e intereses', c.cargos],
          ['−', 'Pagos y devoluciones', c.pagos]]));
      }
    }
    $('#results').hidden = !n;
    // the balance check folds away when it closes, and opens by itself when it does not
    $('#results').open = st !== 'ok';
    const [pcls, ptxt] = STATE[st] || STATE['no-total'];
    $('#sumState').className = 'pill ' + pcls; $('#sumState').textContent = (st === 'ok' ? '✓ ' : '') + ptxt;
    $('#convShare').hidden = isSample || !n;   // pass the site on (only its link) after a real statement
    const q = $('#tfb'); q.hidden = isSample || !n; delete q.dataset.done;
    q.querySelector('.fbq').textContent = '¿Los saldos coinciden con tu resumen?'; q.querySelectorAll('button').forEach(b => { b.hidden = false; });

    const warns = res.warnings.slice();
    const flagged = res.rows.filter(r => r.flags.length).length;
    if (flagged) warns.push(`${flagged} movimiento${flagged === 1 ? '' : 's'} para revisar: están en amarillo en "Movimientos leídos del PDF", más abajo, y en la columna "Revisar" del Excel.`);
    if (accts().length) warns.push(`Este resumen tiene ${accts().length} cuentas: cada una se controla por separado y en el Excel están en la columna "Cuenta".`);
    if (res.kind === 'cuenta' && res.check.derivedOpening) warns.push('El resumen no muestra el saldo anterior: lo calculamos con el primer movimiento.');
    const w = $('#warns'); w.replaceChildren();
    warns.forEach(x => { const li = document.createElement('li'); li.textContent = x; w.appendChild(li); });
    $('#warnCard').hidden = !warns.length || !n;
    $('#dlCard').hidden = !n; $('#rowsCard').hidden = !n;
    document.body.classList.toggle('has-result', !!n);   // on phones the selling points give way to the result
    $('#rowCount').textContent = `(${n})`;
    renderRows();
  }

  const TYPE = { consumo: 'Consumo', cargo: 'Impuesto o cargo', pago: 'Pago o devolución' };
  const COLS = {
    cuenta: [['Cuenta', r => r.acct ? acctName(accts()[r.acct - 1], r.acct - 1) : null], ['Fecha', r => dmy(r.date)], ['Descripción', r => r.desc], ['Referencia', r => r.ref], ['Débito', r => fmt(r.debit), 1], ['Crédito', r => fmt(r.credit), 1], ['Saldo', r => fmt(r.balance), 1], ['Pág.', r => r.page], ['Revisar', r => r.flags.join('; ')]],
    tarjeta: [['Fecha', r => dmy(r.date)], ['Descripción', r => r.desc], ['Tipo', r => TYPE[r.type] || ''], ['Comprobante', r => r.ref], ['Cuota', r => r.cuota], ['Pesos', r => fmt(r.ars), 1], ['Dólares', r => fmt(r.usd), 1], ['Pág.', r => r.page], ['Revisar', r => r.flags.join('; ')]],
  };
  function renderRows() {
    if (!result) return;
    const cols = COLS[result.kind].filter(c => c[0] !== 'Cuenta' || accts().length);
    const th = $('#thead'); th.innerHTML = '<tr>' + cols.map(c => `<th${c[2] ? ' class="n"' : ''}>${c[0]}</th>`).join('') + '</tr>';
    const only = $('#onlyFlag').checked, tb = $('#tbody'); tb.replaceChildren();
    const frag = document.createDocumentFragment();
    for (const r of result.rows) {
      if (only && !r.flags.length) continue;
      const tr = document.createElement('tr'); if (r.flags.length) tr.className = 'flag';
      for (const c of cols) { const td = document.createElement('td'); td.textContent = c[1](r) ?? ''; if (c[2]) td.className = 'n'; tr.appendChild(td); }
      frag.appendChild(tr);
    }
    tb.appendChild(frag);
  }
  $('#onlyFlag').addEventListener('change', renderRows);
  $('#convWa').addEventListener('click', () => T('share', { format: 'whatsapp' }));

  // ---- exports ----
  // the movements table; money: indexes of the columns that get a total
  function sheet() {
    const M = v => v == null ? '' : { money: v }, D = iso => iso ? { date: iso } : '';
    if (result.kind === 'cuenta') {
      const local = result.rows.some(r => r.local != null), many = accts().length > 0, k = many ? 1 : 0;
      // no running balance on the statement (wallets): compute it from the opening balance, and say so in the heading
      const calc = !many && !result.rows.some(r => r.balance != null) && result.check && result.check.opening != null;
      let run = calc ? result.check.opening : 0;
      const bal = r => calc ? (run = Math.round((run + (r.amount || 0)) * 100) / 100) : r.balance;
      const sh = n => n.map(i => i + k);
      return { head: [...(many ? ['Cuenta'] : []), 'Fecha', 'Descripción', 'Referencia', 'Débito', 'Crédito', 'Importe', calc ? 'Saldo (calculado)' : 'Saldo', ...(local ? ['Moneda local', 'Monto local'] : []), 'Página', 'Revisar'],
        widths: [...(many ? [30] : []), 12, 46, 14, 15, 15, 15, 16, ...(local ? [9, 15] : []), 8, 34], money: sh([3, 4, 5]), right: sh([3, 4, 5, 6, ...(local ? [8] : [])]), descCol: 1 + k,
        rows: result.rows.map(r => [...(many ? [acctName(accts()[r.acct - 1], r.acct - 1)] : []), D(r.date), r.desc, r.ref, M(r.debit), M(r.credit), M(r.amount), M(bal(r)), ...(local ? [r.localCur || '', M(r.local)] : []), r.page, r.flags.join('; ')]) };
    }
    return { head: ['Fecha', 'Descripción', 'Tipo', 'Comprobante', 'Cuota', 'Pesos', 'Dólares', 'Página', 'Revisar'], widths: [12, 44, 18, 13, 8, 16, 14, 8, 34], money: [5, 6], right: [5, 6],
      rows: result.rows.map(r => [D(r.date), r.desc, TYPE[r.type] || '', r.ref, r.cuota, M(r.ars), M(r.usd), r.page, r.flags.join('; ')]) };
  }
  const BANKS = { galicia: 'Banco Galicia', santander: 'Santander', nacion: 'Banco Nación', provincia: 'Banco Provincia', bbva: 'BBVA', macro: 'Banco Macro',
    ciudad: 'Banco Ciudad', icbc: 'ICBC', supervielle: 'Supervielle', patagonia: 'Banco Patagonia', credicoop: 'Credicoop', hipotecario: 'Banco Hipotecario',
    comafi: 'Banco Comafi', columbia: 'Banco Columbia', brubank: 'Brubank', uala: 'Ualá', mercadopago: 'Mercado Pago', naranjax: 'Naranja X', arq: 'ARQ',
    hsbc: 'HSBC', bancor: 'Bancor', santafe: 'Banco Santa Fe', amex: 'American Express', cabal: 'Cabal', mastercard: 'Mastercard', visa: 'Visa', sample: 'ejemplo inventado' };
  // Excel: a "Resumen" sheet with the balance check, then the movements with totals, filters and the rows to review highlighted
  // ---- Percepciones del dólar tarjeta: this statement, and every statement read in this visit (kept in memory only) ----
  const yearPerc = new Map();   // key: file + dates + total -> { name, bank, p }
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const monthName = ym => /^\d{4}-\d{2}$/.test(ym) ? `${MONTHS[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}` : ym;
  const money = v => (v < 0 ? '− ' : '') + '$\u00a0' + fmt(Math.abs(v || 0));
  const num = v => (v < 0 ? '−\u00a0' : '') + fmt(Math.abs(v || 0));   // table cells: the heading says pesos
  // every statement read is summed together, so a refund in one statement lowers the month of the percepción it gives back
  const yearCalc = () => P.percepciones([].concat(...[...yearPerc.values()].map(x => x.rows)));
  // the lines under the table: refunds of statements not read, and the last month's percepciones the bank may still give back
  function yearNotes(yc) {
    const t = yc.total, out = [];
    // statements of two years: ARCA takes the refund request one year at a time
    const years = [...new Set(yc.months.filter(m => m.percepciones || m.devoluciones).map(m => m.ym.slice(0, 4)))].filter(y => /^\d{4}$/.test(y)).sort();
    if (years.length > 1) out.push(`Sumaste meses de ${years.slice(0, -1).join(', ')} y ${years[years.length - 1]}, y la devolución se pide por año: ` +
      years.map(y => `${y} suma ${money(r2(yc.months.filter(m => m.ym.startsWith(y)).reduce((a, m) => a + m.neto, 0)))}`).join(' y ') + ' de neto.');
    if (t.anteriores) out.push(`El banco también devolvió ${money(-t.anteriores)} de percepciones de un resumen que no sumaste: no se restan de ningún mes. Si sumás ese resumen, se descuentan del mes que corresponde.`);
    if (t.pendiente) out.push(`El banco todavía no devolvió los ${money(t.pendiente)} de ${monthName(t.pendienteYm)}. Si pagás esos consumos en dólares, suele devolverlos en el resumen siguiente: esperá a tenerlo antes de pedir ese mes.`);
    if (t.sinDevolucion) out.push(`Pagaste en dólares después de ${money(t.sinDevolucion)} de percepciones de ${t.sinDevolucionYm.map(monthName).join(', ')}, y el banco no muestra devolución. Si al pagar restaste la percepción (Santander y otros bancos lo permiten), no la pagaste: no la pidas y restala del neto.`);
    for (const d of t.repetidas || []) out.push(`${d.files[0]} y ${d.files[1]} repiten ${d.lines === 1 ? 'una percepción' : d.lines + ' percepciones'} (${money(d.pesos)}): si es el mismo resumen o el de una tarjeta adicional que ya está en el del titular, sacá uno y volvé a sumar.`);
    return out;
  }
  // why a statement added nothing: an account in dollars is said apart, since the percepciones are charged in pesos
  function noPercWhy(res) {
    const c = res.check || {}, accs = c.accounts || [];
    const foreign = res.kind === 'cuenta' && ((c.currency && c.currency !== 'ARS') || (accs.length && accs.every(a => a.currency !== 'ARS')));
    const other = P.percepciones(res.rows).otraMoneda.length;
    if (foreign) return 'es una cuenta en dólares y no se suma. Las percepciones del dólar tarjeta se cobran en pesos: sumá el resumen de la tarjeta de crédito, o el de la cuenta en pesos si pagaste con débito.';
    if (other) return `no tiene percepciones en pesos. ${other === 1 ? 'La que está' : `Las ${other} que están`} en la cuenta en dólares no se ${other === 1 ? 'suma' : 'suman'}: la devolución es en pesos.`;
    if (res.kind === 'cuenta') return 'es un resumen de cuenta, no de tarjeta, y no tiene percepciones. Las percepciones del dólar tarjeta vienen en el resumen de la tarjeta de crédito; en la cuenta solo aparecen si pagaste en el exterior con tarjeta de débito.';
    return 'no tiene percepciones.';
  }
  function showPerc() {
    const p = result && result.rows.length ? P.percepciones(result.rows) : null;
    if (!PERC) {   // converter pages: one line that leads to the percepciones tool when this statement has them
      const h = $('#percHint'), t = p && p.total;
      h.hidden = !(t && t.percepciones);
      if (!h.hidden) {
        const a = document.createElement('a'); a.href = '/percepciones/'; a.textContent = 'Sumá las de todo el año';
        h.replaceChildren(`Este resumen tiene ${money(t.neto)} de percepciones del dólar tarjeta (neto de devoluciones). `, a, ' para pedir la devolución.');
      }
      return;
    }
    const has = !!(p && p.lines.length);
    // on the percepciones page the sample is summed too (to show the table), and the first real statement replaces it
    if (has && (!isSample || PERC)) {
      if (!isSample) for (const [k, v] of yearPerc) if (v.sample) yearPerc.delete(k);
      const dates = result.rows.map(r => r.date).filter(Boolean).sort();
      // the same statement loaded twice (even renamed) counts once
      const key = [dates[0], dates[dates.length - 1], result.rows.length, p.total.neto, p.total.iva4240].join('|');
      // banks name every month's file the same ("resumen.pdf"): each statement keeps a name of its own, so a refund is not
      // taken for one of the same statement and the same percepción in two of them is still noticed
      let name = shownName;
      for (let i = 2; [...yearPerc].some(([k, v]) => k !== key && v.name === name); i++) name = `${shownName} (${i})`;
      yearPerc.set(key, { name, bank: BANKS[result.issuer] || '', p, sample: isSample,
        rows: result.rows.filter(r => P.taxKind(r.desc) || (r.type === 'pago' && r.usd < 0)).map(r => Object.assign({}, r, { file: name })) });
    }
    const now = $('#percNow');
    now.hidden = !has;
    if (has) {
      const t = p.total, extra = [];
      if (t.iva4240) extra.push(`IVA RG 4240 de servicios digitales: ${money(t.iva4240)}`);
      if (t.iibb) extra.push(`percepciones de Ingresos Brutos: ${money(t.iibb)}`);
      const main = t.percepciones || t.devoluciones
        ? `En este resumen: ${money(t.percepciones)} de percepciones a cuenta de Ganancias` + (t.devoluciones ? ` y ${money(-t.devoluciones)} devueltos por el banco, neto ${money(t.neto)}` : '') + '.'
        : 'En este resumen no hay percepciones a cuenta de Ganancias.';
      const back = t.anteriores ? ` El banco devolvió además ${money(-t.anteriores)} de percepciones del resumen anterior: se restan del mes de ese resumen cuando lo sumás.` : '';
      const other = p.otraMoneda.length ? ` ${p.otraMoneda.length === 1 ? 'Una línea de impuestos' : p.otraMoneda.length + ' líneas de impuestos'} de la cuenta en dólares no se ${p.otraMoneda.length === 1 ? 'suma' : 'suman'}: no están en pesos.` : '';
      now.textContent = main + back + other + (extra.length ? ` Aparte, ${extra.join(' y ')}: no entran en esta devolución.` : '') + (isSample && !PERC ? ' (Es el ejemplo: no se suma al año.)' : '');
    }
    const yc = yearCalc(), months = yc.months.filter(m => m.percepciones || m.devoluciones), tb = $('#percRows'); tb.replaceChildren();
    for (const m of months) {
      const tr = document.createElement('tr');
      for (const [v, cls] of [[monthName(m.ym), ''], [num(m.percepciones), 'n'], [m.devoluciones ? num(m.devoluciones) : '–', 'n'], [num(m.neto), 'n']]) { const td = document.createElement('td'); td.textContent = v; if (cls) td.className = cls; tr.appendChild(td); }
      tb.appendChild(tr);
    }
    const tot = months.reduce((a, m) => r2(a + m.neto), 0);
    $('#percTotal').textContent = money(tot);
    $('#percCount').textContent = yearPerc.size === 1 ? '1 resumen sumado' : `${yearPerc.size} resúmenes sumados`;
    $('#percYear').hidden = !yearPerc.size;
    // share.js shows the "share your result" buttons from this: the net total, its years, and whether any real statement is in it
    document.dispatchEvent(new CustomEvent('renglon:perc', { detail: { neto: tot, years: [...new Set(months.map(m => m.ym.slice(0, 4)))], real: [...yearPerc.values()].some(v => !v.sample) } }));
    // the statements summed, each with its own net, and the files that could not be read
    const fl = $('#percFiles'); fl.replaceChildren();
    for (const { name, bank, p: q, sample } of yearPerc.values()) {
      const li = document.createElement('li');
      li.textContent = `${name}${bank && !sample ? ' (' + bank + ')' : ''}${sample ? ' (ejemplo inventado)' : ''}: ` + (q.total.percepciones ? `${money(q.total.percepciones)} de percepciones` : 'sin percepciones a cuenta de Ganancias')
        + (q.total.anteriores ? ` y ${money(-q.total.anteriores)} devueltos por el banco` : '');
      fl.appendChild(li);
    }
    for (const x of yearNotes(yc)) { const li = document.createElement('li'); li.className = 'skip'; li.textContent = x; fl.appendChild(li); }
    for (const x of percSkipped) { const li = document.createElement('li'); li.className = 'skip'; li.textContent = x; fl.appendChild(li); }
    $('#percCard').hidden = !has && !yearPerc.size && !percSkipped.length;
  }
  const percSkipped = [];   // percepciones page: "file: why it was not summed"
  $('#percReset').addEventListener('click', () => { yearPerc.clear(); percSkipped.length = 0; $('#percNow').hidden = true; showPerc(); });
  $('#percX').addEventListener('click', () => {
    const yc = yearCalc(), months = yc.months; if (!months.length) return;
    const M = v => ({ money: v });
    const R = [[{ v: 'Percepciones del dólar tarjeta', s: 'title' }], [{ v: `${yearPerc.size === 1 ? '1 resumen sumado' : yearPerc.size + ' resúmenes sumados'} con renglon.com.ar, el ${dmy(localIso())}`, s: 'sub' }], [],
      ['Mes', 'Percepciones (RG 5617)', 'Devoluciones del banco', 'Neto', 'IVA RG 4240', 'IIBB'].map(v => ({ v, s: 'head' }))];
    for (const m of months) R.push([monthName(m.ym), M(m.percepciones), M(m.devoluciones), M(m.neto), M(m.iva4240), M(m.iibb)]);
    const n = months.length, col = c => `${c}5:${c}${n + 4}`;
    R.push([{ v: 'Total', s: 'totalLabel' }, ...['B', 'C', 'D', 'E', 'F'].map((c, i) => ({ f: `SUM(${col(c)})`, v: colSum(R.slice(4), i + 1), s: 'totalMoney' }))], []);
    R.push([{ v: 'Resúmenes sumados', s: 'section' }]);
    for (const { name, bank } of yearPerc.values()) R.push([{ v: name + (bank ? ' (' + bank + ')' : ''), s: 'plain' }]);
    for (const x of yearNotes(yc)) R.push([], [{ v: x, s: 'note' }]);
    R.push([], [{ v: 'Compará el neto de cada mes con "Mis Retenciones" en ARCA antes de pedir la devolución. Si falta alguna, consultá antes de cargarla a mano: ARCA revisa las que se cargan manualmente. El IVA RG 4240 y las percepciones de Ingresos Brutos no entran en esta devolución.', s: 'note' }],
      [{ v: 'Renglón convierte datos y no es asesoramiento contable ni impositivo. Los PDF se leyeron en tu navegador y no se subieron a ningún servidor.', s: 'note' }]);
    const last = R.length;
    const lines = [['Fecha', 'Resumen', 'Descripción', 'Tipo', 'Pesos', 'Se resta de'].map(v => ({ v, s: 'head' }))];
    for (const l of yc.lines) lines.push([l.date ? { date: l.date } : '', l.file || '', l.desc, l.kind === 'ganancias' ? (l.refund ? 'Devolución' : 'Percepción') : l.kind === 'iva4240' ? 'IVA RG 4240' : 'IIBB', M(l.pesos),
      l.refund ? (l.forYm ? monthName(l.forYm) : 'un resumen que no sumaste') : '']);
    const out = window.RenglonXlsx.buildBook([
      { name: 'Por mes', rows: R, widths: [24, 22, 22, 18, 16, 14], grid: false, heights: { 1: 30, [last - 1]: 30, [last]: 30 }, merges: ['A1:F1', 'A2:F2', `A${last - 1}:F${last - 1}`, `A${last}:F${last}`] },
      { name: 'Líneas', rows: lines, widths: [12, 28, 44, 14, 16, 24], freeze: 1, headRow: 1, rightCols: [4], filter: `A1:F${lines.length}` },
    ]);
    T('download', { fid, format: 'xlsx', broker: 'percepciones', software: 'tarjeta' });
    download('percepciones-dolar-tarjeta.xlsx', new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  });

  function workbook() {
    const s = sheet(), n = s.rows.length, c = result.check, card = result.kind === 'tarjeta';
    const M = v => v == null ? '' : { money: v }, letter = i => window.RenglonXlsx.colName(i);
    const flagCol = s.head.length - 1;
    const mov = [s.head, ...s.rows.map(r => r.map((v, i) => i === flagCol && v ? { v, s: 'flag' } : v))];
    const total = s.head.map((_, i) => i === (s.descCol || 1) ? { v: 'Total', s: 'totalLabel' } : s.money.includes(i) ? { f: `SUBTOTAL(9,${letter(i)}2:${letter(i)}${n + 1})`, v: colSum(s.rows, i), s: 'totalMoney' } : { v: '', s: 'totalLabel' });
    mov.push(total);
    const dates = result.rows.map(r => r.date).filter(Boolean).sort();
    const bank = BANKS[result.issuer] || '';
    const title = (card ? 'Resumen de tarjeta' : 'Resumen de cuenta') + (bank ? ' · ' + bank : '');
    const period = dates.length ? `Movimientos del ${dmy(dates[0])} al ${dmy(dates[dates.length - 1])}` : '';
    const today = localIso();
    const flagged = result.rows.filter(r => r.flags.length).length;
    const verdict = st => st === 'ok' ? { v: 'Cierra: la suma de los movimientos da el saldo del resumen', s: 'ok' }
      : st === 'mismatch' ? { v: 'No cierra: revisá las filas marcadas en la hoja Movimientos', s: 'bad' }
      : { v: 'Sin saldo final en el resumen para controlar', s: 'warn' };
    const R = [
      [{ v: title, s: 'title' }], [{ v: [period, `${n} movimientos`, `convertido el ${dmy(today)} con renglon.com.ar`].filter(Boolean).join(', '), s: 'sub' }], [],
      [{ v: 'Control de saldos', s: 'section' }, { v: '', s: 'section' }, { v: '', s: 'section' }]];
    if (!card) {
      const parts = accts().length ? accts().map((a, i) => [acctName(a, i) + (a.currency !== 'ARS' ? ` (${a.currency})` : ''), a, result.rows.filter(r => r.acct === i + 1)]) : [[null, c, result.rows]];
      parts.forEach(([name, a, rows], i) => {
        if (name) R.push(...(i ? [[]] : []), [{ v: name, s: 'label' }]);
        R.push([{ v: 'Saldo anterior', s: 'label' }, { v: M(a.opening), s: 'moneyBold' }],
          [{ v: 'Créditos', s: 'label' }, { v: M(r2(rows.reduce((x, r) => x + (r.credit || 0), 0))), s: 'moneyBold' }],
          [{ v: 'Débitos', s: 'label' }, { v: M(-r2(rows.reduce((x, r) => x + Math.abs(r.debit || 0), 0))), s: 'moneyBold' }],
          [{ v: '= Saldo calculado', s: 'totalLabel' }, { v: M(a.expected), s: 'totalMoney' }],
          [{ v: 'Saldo según el resumen', s: 'label' }, { v: M(a.closing), s: 'moneyBold' }], [verdict(a.state)]);
      });
      if (parts.length > 1) R.push([], [{ v: 'Cada cuenta se controla con sus propios saldos. En la hoja Movimientos, filtrá la columna "Cuenta" para ver los totales de una sola.', s: 'plain' }]);
    } else {
      R.push([{ v: '', s: 'label' }, { v: 'Pesos', s: 'label' }, { v: 'Dólares', s: 'label' }]);
      const both = (label, k, sign, st) => [{ v: label, s: st || 'label' }, ...['ars', 'usd'].map(cur => ({ v: M(c[cur] && c[cur][k] != null ? (sign < 0 ? -Math.abs(c[cur][k]) : c[cur][k]) : null), s: st ? 'totalMoney' : 'moneyBold' }))];
      R.push(both('Saldo anterior', 'opening', 1), both('Consumos', 'consumos', 1), both('Impuestos, cargos e intereses', 'cargos', 1), both('Pagos y devoluciones', 'pagos', -1),
        both('= Saldo calculado', 'expected', 1, 'totalLabel'), both('Total según el resumen', 'closing', 1), [], [verdict(c.state)]);
    }
    R.push([], [{ v: flagged ? `${flagged} movimiento${flagged > 1 ? 's' : ''} para revisar: están en amarillo en la hoja Movimientos.` : 'Ningún movimiento quedó marcado para revisar.', s: flagged ? 'warn' : 'plain' }]);
    if (result.rows.some(r => r.local != null)) R.push([{ v: 'Las columnas "Moneda local" y "Monto local" muestran cuánto fue cada movimiento en la moneda en que se pagó.', s: 'plain' }]);
    const pc = P.percepciones(result.rows);
    if (pc.lines.length) {
      R.push([], [{ v: 'Percepciones del dólar tarjeta', s: 'section' }, { v: '', s: 'section' }, { v: '', s: 'section' }],
        [{ v: 'Percepciones a cuenta de Ganancias (RG 5617)', s: 'label' }, { v: M(pc.total.percepciones), s: 'moneyBold' }],
        [{ v: 'Devueltas por el banco', s: 'label' }, { v: M(pc.total.devoluciones), s: 'moneyBold' }],
        [{ v: '= Neto para la devolución de ARCA', s: 'totalLabel' }, { v: M(pc.total.neto), s: 'totalMoney' }]);
      if (pc.total.anteriores) R.push([{ v: 'Devueltas de un resumen anterior (se restan de su mes)', s: 'label' }, { v: M(pc.total.anteriores), s: 'moneyBold' }]);
      if (pc.total.iva4240) R.push([{ v: 'IVA RG 4240 (no entra en la devolución)', s: 'label' }, { v: M(pc.total.iva4240), s: 'moneyBold' }]);
      if (pc.total.iibb) R.push([{ v: 'Ingresos Brutos (no entra en la devolución)', s: 'label' }, { v: M(pc.total.iibb), s: 'moneyBold' }]);
    }
    R.push([], [{ v: 'Renglón convierte datos y no es asesoramiento contable ni impositivo. Compará siempre con tu resumen. El PDF se leyó en tu navegador y no se subió a ningún servidor.', s: 'note' }]);
    const last = R.length;
    return window.RenglonXlsx.buildBook([
      { name: 'Resumen', rows: R, widths: [34, 20, 20, 12], grid: false, heights: { 1: 30, [last]: 30 }, merges: ['A1:D1', 'A2:D2', `A${last}:D${last}`] },
      { name: 'Movimientos', rows: mov, widths: s.widths, freeze: 1, headRow: 1, rightCols: s.right, filter: `A1:${letter(s.head.length - 1)}${n + 1}`, heights: { 1: 22 } },
    ]);
  }
  function download(name, blob) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  $('#dlX').addEventListener('click', () => {
    if (!result) return;
    const out = workbook();
    T('download', { fid, format: 'xlsx', broker: result.issuer, software: result.kind });
    download(`${baseName}.xlsx`, new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  });
  $('#dlC').addEventListener('click', () => {
    if (!result) return;
    const s = sheet();
    const text = window.RenglonXlsx.csv([s.head, ...s.rows]);
    T('download', { fid, format: 'csv', broker: result.issuer, software: result.kind });
    download(`${baseName}.csv`, new Blob([text], { type: 'text/csv;charset=utf-8' }));
  });

  // ---- does it match the paper statement? (not asked for the samples) ----
  document.querySelectorAll('#tfb [data-tfb]').forEach(b => b.addEventListener('click', () => {
    const q = $('#tfb'); if (q.dataset.done) return;
    T('feedback', { fid, feedback: b.dataset.tfb }); q.dataset.done = '1';
    q.querySelector('.fbq').textContent = b.dataset.tfb === 'totals_match' ? 'Gracias. Ese es el control que más importa.'
      : 'Gracias. Contanos qué no coincide (qué línea y qué importe) a gianfrancopolicari@gmail.com, o mandanos el diseño del resumen sin tus datos desde abajo.';
    q.querySelectorAll('button').forEach(x => { x.hidden = true; });
    if (b.dataset.tfb === 'totals_differ' && !lastLayout && lastPages) { lastLayout = buildLayout(lastPages); offerLayout('differ'); }
  }));

  // ---- layout of an unrecognized statement, safe to share ----
  // Heading lines keep only words from a fixed vocabulary of statement column and section labels (every other word
  // becomes T, every digit 9); other lines keep only the kind and position of each value (D date, M amount, N number, T word).
  const LAYOUT_KEYWORDS = /fecha|concepto|descripci[oó]n|detalle|movimiento|referencia|comprobante|d[eé]bito|cr[eé]dito|saldo|importe|pesos|d[oó]lares|u\$s|cuota|total|anterior|actual|final|pago|consumos|transporte/i;
  const LAYOUT_VOCAB = /^(fecha|fec|concepto|descripci[oó]n|detalle|de|del|la|el|movimientos?|referencia|ref|comprobante|nro|n[º°]|d[eé]bitos?|cr[eé]ditos?|debe|haber|saldos?|importes?|monto|pesos|d[oó]lares|u\$s|usd|\$|cuotas?|total|totales|anterior|actual|final|inicial|pago|m[ií]nimo|consumos|transacci[oó]n|operaci[oó]n|cierre|vencimiento|per[ií]odo|al|en|su)$/i;
  const layoutWord = s => { const w = s.replace(/^[(\[]+|[)\],.:;]+$/g, ''); return LAYOUT_VOCAB.test(w) ? s.replace(/\d/g, '9').slice(0, 24) : /^[\d$,.()\-–—\/]+$/.test(s) ? s.replace(/\d/g, '9').slice(0, 16) : 'T'; };
  function buildLayout(pages, anyPage) {
    const out = []; let budget = 11000;
    pages.slice(0, 12).forEach((items, pi) => {
      const lines = P.toLines(items);
      if (!anyPage && !lines.some(l => LAYOUT_KEYWORDS.test(l.text))) return;
      out.push(`--- page ${pi + 1}`);
      for (const l of lines) {
        let row = LAYOUT_KEYWORDS.test(l.text)
          ? 'H ' + l.tokens.map(t => layoutWord(t.s) + '@' + Math.round(t.x)).join(' ')
          : 'R ' + l.tokens.map(t => (/^\d{1,2}[\/\-.]\d{1,2}([\/\-.]\d{2,4})?$/.test(t.s) ? 'D' : P.isAmount(t.s) ? 'M' : /^[\d,.]+$/.test(t.s) ? 'N' : /^[$\-–—*]+$/.test(t.s) ? t.s.slice(0, 2) : 'T') + '@' + Math.round(t.x)).join(' ');
        if (row.length > 400) row = row.slice(0, 400);
        budget -= row.length + 1; if (budget < 0) return;
        out.push(row);
      }
    });
    if (!out.length && !anyPage) return buildLayout(pages.slice(0, 2), true);   // no heading word anywhere: the first pages, as types only
    return out.join('\n');
  }
  function offerLayout(reason) {
    $('#layoutCard').hidden = !lastLayout || isSample;
    $('#layoutWhy').textContent = reason === 'differ' ? 'Si algo no coincide con tu resumen, podés mandarnos ' : 'Este formato no se pudo leer completo. Podés mandarnos ';
    $('#layoutPreview').textContent = lastLayout || ''; $('#layoutPreview').hidden = true;
    $('#layoutMsg').textContent = ''; $('#layoutSend').disabled = false;
  }
  $('#layoutShow').addEventListener('click', () => { const pre = $('#layoutPreview'); pre.hidden = !pre.hidden; });
  $('#layoutSend').addEventListener('click', async () => {
    if (!lastLayout) return;
    $('#layoutSend').disabled = true;
    try {
      const r = await fetch('/api/layout', { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ broker: result ? result.issuer : 'unknown', outcome: lastOutcome, pages: Math.min(5000, (lastLayout.match(/^--- page/gm) || []).length), version: (window.RenglonTelemetry && window.RenglonTelemetry.version) || APP_VERSION, layout: lastLayout }) });
      $('#layoutMsg').textContent = r.ok ? 'Enviado. Gracias: así se suman bancos nuevos.' : 'No se pudo enviar ahora. Probá más tarde.';
      if (!r.ok) $('#layoutSend').disabled = false;
    } catch (e) { $('#layoutMsg').textContent = 'No se pudo enviar ahora. Probá más tarde.'; $('#layoutSend').disabled = false; }
  });

  // ---- file input, drag and drop, samples ----
  const input = $('#file'), drop = $('#drop');
  const own = () => { isSample = false; $('#sampleNote').hidden = true; };
  // the percepciones page takes several statements at once, read one after the other
  async function take(list) {
    const files = Array.from(list || []).slice(0, PERC ? 36 : 1); if (!files.length) return;
    own();
    if (PERC) for (const [k, v] of yearPerc) if (v.sample) yearPerc.delete(k);   // your own statements replace the sample
    let notSummed = 0;
    for (const f of files) {
      // a file over the limit (a video dropped by mistake) is never read into memory
      let buf = null;
      if (!(f.size > LIMITS.bytes)) {
        try { buf = await f.arrayBuffer(); }
        catch (e) { const st = $('#status'); st.textContent = 'No se pudo abrir el archivo. Probá elegirlo de nuevo.'; st.dataset.state = 'bad'; if (PERC) { notSummed++; percSkipped.push(`${f.name.replace(/\.pdf$/i, '')}: no se pudo abrir.`); showPerc(); } continue; }
      }
      const out = await handle(buf, f.name, f.size);
      if (!PERC) {
        // this page reads one statement at a time: say so instead of dropping the others without a word
        const n = (list && list.length) || 0;
        if (n > 1) { const st = $('#status'); st.textContent += ` Soltaste ${n} archivos y se leyó solo «${f.name}». Pasá los otros de a uno.`; if (st.dataset.state === 'ok') st.dataset.state = 'warn'; }
        continue;
      }
      if (out && out.error) notSummed++;
      if (out && out.error) percSkipped.push(`${f.name.replace(/\.pdf$/i, "")}: no se sumó. ${out.error}`);
      else if (result && !P.percepciones(result.rows).lines.length) percSkipped.push(`${f.name.replace(/\.pdf$/i, "")}: ${noPercWhy(result)}`);
      showPerc();
    }
    if (PERC && files.length > 1) { const st = $('#status'); st.textContent = notSummed ? `De ${files.length} archivos, ${notSummed === 1 ? '1 no se pudo leer' : notSummed + ' no se pudieron leer'}: abajo dice por qué.` : `Se leyeron los ${files.length} archivos.`; st.dataset.state = notSummed ? 'warn' : 'ok'; }
    // more than 36 at once: the rest were never read, so the total is short of them
    const left = ((list && list.length) || 0) - files.length;
    if (PERC && left > 0) { const st = $('#status'); st.textContent += ` Se leyeron los primeros ${files.length}; faltan ${left}: sumalos en otra tanda.`; st.dataset.state = 'warn'; }
  }
  input.addEventListener('change', async () => { const fs = input.files; await take(fs); input.value = ''; });
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => { take(e.dataTransfer.files); });

  const SAMPLES = { cuenta: '/samples/sample_cuenta.pdf', importe: '/samples/sample_cuenta_importe.pdf', tarjeta: '/samples/sample_tarjeta.pdf', percepciones: '/samples/sample_tarjeta_consolidado.pdf' };
  async function demo(key) {
    const file = SAMPLES[key]; isSample = true;
    const a = document.createElement('a'); a.href = file; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Abrí el PDF de ejemplo';
    const n = $('#sampleNote'); n.replaceChildren('Es un resumen inventado (banco y datos de ejemplo). ', a, ' para compararlo con el resultado.'); n.hidden = false;
    let buf = null;
    try { const r = await fetch(file); if (r.ok) buf = await r.arrayBuffer(); } catch (e) {}
    if (!buf) { $('#status').textContent = 'No se pudo cargar el ejemplo. Revisá la conexión y probá de nuevo.'; $('#status').dataset.state = 'bad'; return; }
    handle(buf, file.split('/').pop());
  }
  $('#demo1').addEventListener('click', () => demo('cuenta'));
  $('#demo2').addEventListener('click', () => demo('importe'));
  $('#demo3').addEventListener('click', () => demo('tarjeta'));
  $('#demoPerc').addEventListener('click', () => demo('percepciones'));
  const wanted = new URLSearchParams(location.search).get('ejemplo');
  if (Object.prototype.hasOwnProperty.call(SAMPLES, wanted)) demo(wanted);
})();
