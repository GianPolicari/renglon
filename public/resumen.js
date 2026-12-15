// Reads an Argentine bank account or credit card statement (text extracted from the PDF by pdf.js)
// and returns its movements, the statement's own totals and a check of one against the other.
// Works in the browser (window.ResumenParser) and in Node (tests). No network, no eval.
(function (root) {
  'use strict';

  // ---- amounts -------------------------------------------------------------------------------
  // Argentine format 1.234.567,89; also 1234,56, -1.234,56, 1.234,56-, (1.234,56) and $ prefixes.
  // A US-format amount (1,234.56) is accepted only when it cannot be Argentine.
  const AMOUNT_RE = /^\(?[-−]?(?:\$|U\$S|US\$|USD)?\s?[-−]?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}[-−]?\)?$|^\(?[-−]?(?:\$|U\$S|US\$|USD)?\s?[-−]?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}[-−]?\)?$/;
  function parseAmount(s) {
    if (s == null) return null;
    let t = String(s).trim().replace(/−/g, '-').replace(/^(?:U\$S|US\$|USD|\$)\s?/, '');
    if (!t) return null;
    let neg = false;
    if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
    t = t.replace(/^(?:U\$S|US\$|USD|\$)\s?/, '');
    if (t.endsWith('-')) { neg = !neg; t = t.slice(0, -1); }
    if (t.startsWith('-')) { neg = !neg; t = t.slice(1); }
    t = t.replace(/^(?:U\$S|US\$|USD|\$)\s?/, '');
    let v;
    if (/^(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}$/.test(t)) v = Number(t.replace(/\./g, '').replace(',', '.'));
    else if (/^(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}$/.test(t)) v = Number(t.replace(/,/g, ''));
    else return null;
    if (!isFinite(v)) return null;
    return Math.round((neg ? -v : v) * 100) / 100;
  }
  const isAmount = s => AMOUNT_RE.test(String(s).trim().replace(/−/g, '-'));
  const r2 = v => Math.round(v * 100) / 100;

  // ---- dates ---------------------------------------------------------------------------------
  const MONTHS = { ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12, dec: 12 };
  const DATE_FULL = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2}|\d{4})$/;           // 05/10/2026, 5-10-26
  const DATE_MON = /^(\d{1,2})[\-\s.\/]?([A-Za-zÁÉÍÓÚáéíóú]{3})[a-z.]*[\-\s.\/]?(\d{2}|\d{4})?$/; // 05-Oct-26, 05Oct, 05-oct
  const DATE_SHORT = /^(\d{1,2})[\/\-](\d{1,2})$/;                                   // 05/10 (year from the statement)
  const fullYear = y => (y < 100 ? 2000 + y : y);
  function validDate(d, m, y) {
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCMonth() === m - 1 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
  }
  // Date at the start of a line: returns { iso | partial: {d, m}, used } where used = tokens consumed.
  const monthOf = w => { const k = String(w || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[.,]$/, ''); return /^[a-z]{3,10}$/.test(k) ? MONTHS[k.slice(0, 3)] || null : null; };
  const WEEKDAY = /^(lunes|martes|miercoles|jueves|viernes|sabado|domingo|lun|mie|jue|vie|sab|dom)[.,]?$/;
  const DATE_ISO = /^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/;                       // 2026-11-19
  // A date at the start of the token list. Returns { iso | partial: {d, m}, used } where used = tokens consumed.
  function readDate(tokens) {
    if (!tokens.length) return null;
    const clean = s => (s == null ? s : String(s).replace(/[,;:]$/, ''));
    // "Martes 19 de noviembre" / "Mar. 19/11": a weekday name before the date
    const w0 = String(tokens[0].s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (tokens.length > 1 && (WEEKDAY.test(w0) || (/^mar[.,]?$/.test(w0) && /^\d{1,2}/.test(tokens[1].s)))) {
      const r = readDate(tokens.slice(1));
      return r ? Object.assign(r, { used: r.used + 1 }) : null;
    }
    const a = clean(tokens[0].s), b = clean(tokens[1] && tokens[1].s), c = clean(tokens[2] && tokens[2].s);
    const d4 = clean(tokens[3] && tokens[3].s), e = clean(tokens[4] && tokens[4].s);
    let m;
    if ((m = DATE_FULL.exec(a))) { const iso = validDate(+m[1], +m[2], fullYear(+m[3])); return iso ? { iso, used: 1 } : null; }
    if ((m = DATE_ISO.exec(a))) { const iso = validDate(+m[3], +m[2], +m[1]); return iso ? { iso, used: 1 } : null; }
    if ((m = DATE_MON.exec(a)) && MONTHS[m[2].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').slice(0, 3)]) {
      const mo = MONTHS[m[2].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').slice(0, 3)];
      if (m[3]) { const iso = validDate(+m[1], mo, fullYear(+m[3])); return iso ? { iso, used: 1 } : null; }
      return { partial: { d: +m[1], m: mo }, used: 1 };
    }
    // "19 de noviembre de 2026" / "19 de noviembre"
    if (/^\d{1,2}$/.test(a) && /^de$/i.test(b || '') && monthOf(c)) {
      const mo = monthOf(c);
      if (/^de$/i.test(d4 || '') && /^\d{4}$/.test(e || '')) { const iso = validDate(+a, mo, +e); return iso ? { iso, used: 5 } : null; }
      return { partial: { d: +a, m: mo }, used: 3 };
    }
    // "05 Oct 26", "19 nov. 2026" or "05 Oct" written as separate words
    if (/^\d{1,2}$/.test(a) && monthOf(b) && /^[A-Za-zÁÉÍÓÚáéíóú.]{3,11}$/.test(b)) {
      const mo = monthOf(b);
      if (c && /^(\d{2}|\d{4})$/.test(c)) { const iso = validDate(+a, mo, fullYear(+c)); return iso ? { iso, used: 3 } : null; }
      return { partial: { d: +a, m: mo }, used: 2 };
    }
    // "Nov 19, 2026" / "noviembre 19"
    if (monthOf(a) && /^\d{1,2}$/.test(b || '')) {
      const mo = monthOf(a);
      if (c && /^\d{4}$/.test(c)) { const iso = validDate(+b, mo, +c); return iso ? { iso, used: 3 } : null; }
      return { partial: { d: +b, m: mo }, used: 2 };
    }
    if ((m = DATE_SHORT.exec(a))) { const d = +m[1], mo = +m[2]; if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) return { partial: { d, m: mo }, used: 1 }; }
    return null;
  }

  // ---- lines and words ------------------------------------------------------------------------
  // items: [{str, x, y, w}] for one page (pdf.js text items). Words keep their left and right edge.
  function toLines(items) {
    const sorted = items.filter(i => i.str && i.str.trim()).slice().sort((p, q) => q.y - p.y || p.x - q.x);
    const lines = [];
    for (const it of sorted) {
      const ln = lines.length ? lines[lines.length - 1] : null;
      if (ln && Math.abs(ln.y - it.y) <= 2.5) ln.items.push(it); else lines.push({ y: it.y, items: [it] });
    }
    // amounts drawn a few points off their row's baseline (in a larger font, or centred in their cell): when a line of nothing but
    // amounts is that close to another and none of their words sit over each other, they are one row
    const over = (a, b) => a.items.some(p => b.items.some(q => p.x < q.x + (q.w || q.str.length * 4.5) - 1 && q.x < p.x + (p.w || p.str.length * 4.5) - 1));
    const numbers = ln => ln.items.every(i => i.str.trim().split(/\s+/).every(w => isAmount(w) || /^[-−+]?(?:\$|U\$S|US\$|USD)$|^[-−+]$|^CR$/i.test(w)));
    for (let i = 0; i + 1 < lines.length; i++) {
      const a = lines[i], b = lines[i + 1];
      if (a.y - b.y <= 4.5 && (numbers(a) || numbers(b)) && !over(a, b)) { a.items.push(...b.items); if (b.items.length > a.items.length - b.items.length) a.y = b.y; lines.splice(i + 1, 1); i--; }
    }
    for (const ln of lines) {
      ln.items.sort((p, q) => p.x - q.x);
      ln.tokens = words(ln.items);
      ln.text = ln.tokens.map(t => t.s).join(' ');
    }
    return lines;
  }
  // a bare number after an explicit sign: 35.2, 100, 56,689.95, 95.696,6 (the last separator with 1-2 digits is the decimal one)
  function signedNumber(s) {
    if (!/^\d[\d.,]*$/.test(s)) return null;
    const last = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
    const dec = last >= 0 && s.length - last - 1 <= 2 ? s.slice(last + 1) : '';
    const int = (dec ? s.slice(0, last) : s).replace(/[.,]/g, '');
    if (!/^\d+$/.test(int) || int.length > 12) return null;
    return Number(int + '.' + (dec || '0'));
  }
  const fmtAr = v => (v < 0 ? '-' : '') + Math.abs(v).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, '#').replace('.', ',').replace(/#/g, '.');
  function words(items) {
    const out = [];
    for (const it of items) {
      const str = it.str.replace(/[\u2010-\u2015\u2212]/g, '-'), cw = str.length ? (it.w || str.length * 4.5) / str.length : 4.5;   // typographic dashes and minus signs
      const re = /\S+/g; let m;
      while ((m = re.exec(str))) out.push({ s: m[0], x: it.x + m.index * cw, r: it.x + (m.index + m[0].length) * cw });
    }
    // "$" or "U$S" drawn apart from its amount, and "1.234,56" "-" drawn apart from its trailing sign
    const merged = [];
    for (let i = 0; i < out.length; i++) {
      const t = out[i], n = out[i + 1];
      if (n && /^[+\-−]$/.test(t.s) && n.x - t.r < 10) { const v = signedNumber(n.s); if (v != null) { merged.push({ s: fmtAr(t.s === '+' ? v : -v), x: t.x, r: n.r }); i++; continue; } }
      // (also "u$s", "U$D" and "ARS", written the way the amount reader takes them: "-ARS 100,00" is "-$ 100,00")
      const cm = n && /^([-−]?)(\$|ARS|U\$S|U\$D|US\$|USD)$/i.exec(t.s);
      if (cm && isAmount(n.s) && n.x - t.r < 14) { const ars = /^(\$|ars)$/i.test(cm[2]); merged.push({ s: (/^(\$|U\$S|US\$|USD)$/.test(cm[2]) ? t.s : cm[1] + (ars ? '$' : 'U$S')) + ' ' + n.s, x: t.x, r: n.r, cur: ars ? 'ARS' : 'USD', code: /^ars$/i.test(cm[2]) ? 'ARS' : null }); i++; continue; }
      if (n && isAmount(t.s) && /^[-−]$/.test(n.s) && n.x - t.r < 6) { merged.push({ s: t.s + '-', x: t.x, r: n.r }); i++; continue; }
      // "US$9,99" or "$1.234,56" written as one word: the prefix says the currency
      const gl = isAmount(t.s) && /^[-−(]?\s?(\$|U\$S|US\$|USD)/.exec(t.s);
      merged.push(gl ? Object.assign({}, t, { cur: gl[1] === '$' ? 'ARS' : 'USD' }) : t);
    }
    // "$   3418207,56   U$S   0,00": a currency label with nothing but space before an amount says which currency it is.
    // Only a hint (summary lines use it when the amount is not under a pesos or dollars heading): rows go by their column.
    for (let i = 1; i < merged.length; i++) {
      const t = merged[i], p = merged[i - 1];
      if (!t.cur && isAmount(t.s) && /^(?:\$|U\$S|US\$|USD)$/.test(p.s) && t.x - p.r < 60) t.curHint = p.s === '$' ? 'ARS' : 'USD';
    }
    // "1.234,56 CR" (credit): the amount is a negative one
    for (let i = merged.length - 2; i >= 0; i--) {
      const t = merged[i], n = merged[i + 1];
      if (/^CR\.?$/i.test(n.s) && isAmount(t.s) && !/[-−)]$/.test(t.s) && n.x - t.r < 10) { merged.splice(i, 2, Object.assign({}, t, { s: t.s + '-', r: n.r })); }
    }
    // "1.234,56CR" written as one word
    for (let i = 0; i < merged.length; i++) { const m = /^(.*\d)CR\.?$/i.exec(merged[i].s); if (m && isAmount(m[1]) && !/[-−)]$/.test(m[1])) merged[i] = Object.assign({}, merged[i], { s: m[1] + '-' }); }
    return merged;
  }

  // ---- column headings ------------------------------------------------------------------------
  const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9$]/g, '');
  // one heading word (or two joined) -> column role
  function roleOf(w) {
    const n = norm(w);
    if (/^fecha|^fec$|^dia$/.test(n)) return 'date';
    if (/^(conceptos?|descripcion|descripciones|detalle|detalles|movimientos?|leyenda|operacion|operaciones|transaccion|transacciones|establecimiento|comercios?)$/.test(n)) return 'desc';
    if (/^(referencias?|ref|refer|comprobantes?|comprob|nrocomprobante|cupon|numero|nro|origen|codigo|cod)$/.test(n)) return 'ref';
    if (/^cuotas?$|^plan$/.test(n)) return 'cuota';
    if (/^(debitos?|debe|egresos?|retiros?|cargos?)$/.test(n)) return 'debit';
    if (/^(creditos?|haber|ingresos?|depositos?|abonos?)$/.test(n)) return 'credit';
    if (/^saldos?$/.test(n)) return 'balance';
    if (/^(importe|importes|monto|montos)$/.test(n)) return 'amount';
    if (/^(pesos|ars|\$)$/.test(n)) return 'ars';
    if (/^(dolares|usd|us\$|u\$s|dolar)$/.test(n) || /^u\$s$|^us\$$/i.test(w)) return 'usd';
    return null;
  }
  // a heading written on two lines, read as one phrase ("Caja de Ahorro / en pesos", "Cotización / del dólar")
  function roleOfPhrase(w) {
    const n = norm(w);
    if (/^(cajadeahorros?|cuentacorriente)/.test(n)) return 'amount';
    if (/^(cotizacion|tipodecambio|equivalente|pesosusados|montolocal)/.test(n)) return null;
    if (/^(importe|monto|valor)/.test(n)) return /dolar|u\$s|usd/.test(n) ? 'usd' : 'amount';
    if (/^saldo/.test(n)) return 'balance';
    return roleOf(w);
  }
  // join the heading cells of the line above to the cells they sit on (a cell: words one space apart)
  function cells(tokens) {
    const out = [];
    for (const t of tokens) {
      const c = out[out.length - 1];
      if (c && t.x - c.r < 6) { c.toks.push(t); c.r = t.r; } else out.push({ toks: [t], x: t.x, r: t.r });
    }
    return out;
  }
  function stack(cur, above) {
    const groups = cells(cur).map(c => ({ low: [c], up: [] }));
    for (const a of cells(above)) {
      const hit = groups.filter(g => g.low.some(t => t.x < a.r + 1 && t.r > a.x - 1));
      if (!hit.length) continue;
      for (const g of hit.slice(1)) { hit[0].low.push(...g.low); hit[0].up.push(...g.up); groups.splice(groups.indexOf(g), 1); }
      hit[0].up.push(a);
    }
    const byX = (p, q) => p.x - q.x, out = [];
    for (const g of groups) {
      if (!g.up.length) { for (const c of g.low) out.push(...c.toks); continue; }   // nothing above: the words as they were
      const all = [...g.up.sort(byX), ...g.low.sort(byX)];
      out.push({ s: all.map(c => c.toks.map(t => t.s).join(' ')).join(' '), x: Math.min(...all.map(c => c.x)), r: Math.max(...all.map(c => c.r)), multi: true });
    }
    return out;
  }
  const MONEY = new Set(['debit', 'credit', 'balance', 'amount', 'ars', 'usd']);
  const BOX_WORD = /^(vencimiento|vto|venc|cierre|minimo|limite|limites|disponible|pagar|anterior|actual)$/;
  const PROSE_WORD = /^(de|del|la|las|el|los|en|hasta|que|por|para|con|su|sus|se|y|o|a|al)$/;
  // A heading line names a date column and at least one money column. `above`: the line right above, for headings on two lines.
  function readHeader(line, above) {
    if (line.tokens.some(t => isAmount(t.s))) return null;   // a heading has words, not amounts
    const plain = headerFrom(line.tokens);
    if (!above || Math.abs(above.y - line.y) > 14 || above.tokens.some(t => isAmount(t.s)) || readDate(above.tokens)) return plain;
    const st = headerFrom(stack(line.tokens, above.tokens));
    if (!st) return plain;
    if (!plain) return st.some(c => c.role === 'date') ? st : null;
    // the two-line reading wins when it keeps every non-money column and finds at least as many money columns
    const non = cs => cs.filter(c => !MONEY.has(c.role)).map(c => c.role).sort().join();
    const money = cs => cs.filter(c => MONEY.has(c.role)).length;
    return st.joined && non(st) === non(plain) && money(st) >= money(plain) ? st : plain;
  }
  function headerFrom(tokens) {
    const cols = [], others = [];
    let joined = false, lastTok = null, lastCol = null;
    for (const t of tokens) {
      const role = t.multi ? roleOfPhrase(t.s) : roleOf(t.s);
      if (t.multi) joined = true;
      if (!role) {
        // "Saldo en cuenta": words one space after a heading word belong to that heading
        if (lastCol && !t.multi && t.x - lastTok.r < 6) { lastCol.r = t.r; lastCol.c = (lastCol.x + lastCol.r) / 2; lastTok = t; continue; }
        others.push({ s: t.s, x: t.x, r: t.r, c: (t.x + t.r) / 2 }); lastCol = null; lastTok = t; continue;
      }
      const prev = cols.length ? cols[cols.length - 1] : null;
      lastTok = t;
      if (prev && prev.role === role && !t.multi && !prev.multi) { prev.r = t.r; prev.c = (prev.x + prev.r) / 2; lastCol = prev; continue; }         // "Saldo" "Saldos" side by side
      cols.push({ role, x: t.x, r: t.r, c: (t.x + t.r) / 2, multi: !!t.multi }); lastCol = cols[cols.length - 1];
    }
    const roles = new Set(cols.map(c => c.role));
    const money = cols.filter(c => MONEY.has(c.role)).length;
    if (!money || cols.length < 2) return null;
    if (!roles.has('date') && money < 2) return null;      // "PESOS DÓLARES" alone is a heading too
    // "SALDO $  SALDO U$S  PAGO MIN.$" with no date: the summary box at the top of a card statement, not a table of movements
    if (!roles.has('date') && roles.has('balance') && (roles.has('ars') || roles.has('usd'))) return null;
    // "Fecha de vencimiento  Saldo actual  Pago mínimo", "Vencimiento  Pesos  Dólares": the other boxes above the table name due dates,
    // closings, minimums and limits, and have no description, voucher, debit or credit column ("Fecha  Comprobante  Débitos
    // Créditos  Saldo actual" is a table); their values under them are not a movement
    if (!['desc', 'ref', 'debit', 'credit'].some(r => roles.has(r)) && tokens.some(t => t.s.split(/\s+/).some(w => BOX_WORD.test(norm(w))))) return null;
    // "…cancelados en pesos hasta la fecha de vencimiento de dicho resumen.": a sentence of the legal text, not headings
    // (a heading that is a phrase, "Descripción de la operación y comprobante", starts with the name of its column)
    const prose = c => c.toks.length >= 6 && c.toks.filter(t => PROSE_WORD.test(t.s)).length >= 2 && !(c.toks[0].multi ? roleOfPhrase : roleOf)(c.toks[0].s);
    if (cells(tokens).some(prose)) return null;
    cols.others = others; cols.joined = joined;
    // "Saldo en $" or "Débitos $" on a bank account: the "$" names the currency, not a pesos column
    if (roles.has('ars') && !roles.has('usd') && (roles.has('debit') || roles.has('credit') || roles.has('balance'))) return keep(cols.filter(c => c.role !== 'ars'));
    // "Importe" next to "Pesos"/"Dólares" headings is a group title, not a column of its own
    if (roles.has('ars') || roles.has('usd')) return keep(cols.filter(c => c.role !== 'amount'));
    return cols;
    function keep(list) { list.others = others; list.joined = joined; return list; }
  }
  // Which money column an amount belongs to: amounts are right-aligned under their heading.
  function moneyColumn(cols, tok) {
    let best = null, bd = Infinity;
    for (const c of cols) {
      if (!MONEY.has(c.role)) continue;
      if (tok.r < c.x - 25 || tok.r > c.r + 100) continue;  // not under this heading (wide columns: heading left, amount right)
      const d = Math.min(Math.abs(tok.r - c.r), Math.abs((tok.x + tok.r) / 2 - c.c));
      if (d < bd) { bd = d; best = c; }
    }
    // closer to a heading that is not a money column (e.g. "Equivalente"): it belongs there
    if (best && cols.others && cols.others.some(o => o.s.length > 3 && Math.min(Math.abs(tok.r - o.r), Math.abs((tok.x + tok.r) / 2 - o.c)) < bd - 4 && o.x > best.r)) return null;
    return best;
  }

  // ---- summary lines -------------------------------------------------------------------------
  const SUMMARY = [
    ['opening', /balance (de inicio|inicial)|saldo (anterior|inicial|al inicio)|saldo del (resumen|periodo) anterior|saldo ultimo (resumen|extracto)/],
    ['closing', /balance final|saldo (final|actual|al cierre|a la fecha|total)|saldo al\b|nuevo saldo|saldo del periodo|total a pagar|saldo de cierre/],
    ['total_debits', /total (de )?(debitos|debe|egresos)/],
    ['total_credits', /total (de )?(creditos|haber|ingresos)/],
    ['minimum', /pago minimo/],
    ['subtotal', /total (de )?consumos|subtotal/],
  ];
  function summaryKind(text) {
    const t = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    for (const [k, re] of SUMMARY) if (re.test(t)) return k;
    return null;
  }

  // "Saldo al 30/09/2026": the date a balance is at. Printed at the start and at the end, the earlier one is the opening balance
  function balanceAt(tokens) {
    for (let k = 0; k + 2 < tokens.length; k++) if (/^saldo$/i.test(tokens[k].s) && /^al$/i.test(tokens[k + 1].s)) { const d = readDate(tokens.slice(k + 2)); return (d && d.iso) || null; }
    return null;
  }
  // a balance line that starts with its date ("30-09-26 SALDO ANTERIOR 1.000,00") in a table with no balance column
  const BALANCE_LINE_RE = /^(saldo (anterior|inicial|actual|final|total|al)\b|nuevo saldo|total a pagar)/i;

  const CURRENCY_CODE = /^(ARS|BRL|USD|EUR|UYU|CLP|MXN|PYG|COP|PEN|BOB|GBP|CAD|AUD|JPY|CNY|CHF)$/;
  const hasLocal = cols => !!(cols && cols.others && cols.others.some(o => /^(equivalente|local)$|^pesos usados/i.test(o.s)));
  // a token that belongs to the local-currency columns: its code or its amount, right of the money column
  function takeLocal(cols, row, t) {
    if (!hasLocal(cols)) return false;
    if (CURRENCY_CODE.test(t.s) && !row.localCur) { row.localCur = t.s; return true; }
    const right = Math.max(...cols.filter(c => MONEY.has(c.role)).map(c => c.r));
    if (isAmount(t.s) && row.local == null && t.x > right) { row.local = parseAmount(t.s); if (t.code && !row.localCur) row.localCur = t.code; return true; }
    return false;
  }
  const CUOTA_RE = /^(?:c\.?|cuota)?\s?(\d{1,2})\/(\d{1,2})$/i;
  // "Cuota 1 de 3" or "01 de 03" under a "Cuotas" heading: read as "01/03"
  function joinCuotas(cols, list) {
    const cc = cols.find(c => c.role === 'cuota'), out = [];
    for (let i = 0; i < list.length; i++) {
      const a = list[i], b = list[i + 1], c = list[i + 2];
      if (b && c && /^\d{1,2}$/.test(a.s) && /^de$/i.test(b.s) && /^\d{1,2}$/.test(c.s) && +a.s >= 1 && +a.s <= +c.s) {
        const named = out.length && /^cuotas?:?$/i.test(out[out.length - 1].s);
        const under = cc && a.x <= cc.r + 30 && c.r >= cc.x - 30;
        if (named || under) { const x = named ? out.pop().x : a.x; out.push({ s: `${a.s}/${c.s}`, x, r: c.r }); i += 2; continue; }
      }
      out.push(a);
    }
    return out;
  }

  // ---- issuer --------------------------------------------------------------------------------
  const ISSUERS = [
    ['galicia', /banco galicia|galicia/i], ['santander', /santander/i], ['nacion', /banco de la naci[oó]n|banco naci[oó]n|\bbna\b/i],
    ['provincia', /banco provincia|bancoprovincia|provincia de buenos aires/i], ['bbva', /bbva|franc[eé]s/i], ['macro', /banco macro|\bmacro\b/i],
    ['ciudad', /banco ciudad|ciudad de buenos aires/i], ['icbc', /icbc/i], ['supervielle', /supervielle/i], ['patagonia', /patagonia/i],
    ['credicoop', /credicoop/i], ['hsbc', /hsbc/i], ['bancor', /\bbancor\b|banco de c[oó]rdoba/i], ['santafe', /banco (de )?santa fe/i], ['hipotecario', /hipotecario/i], ['comafi', /comafi/i], ['columbia', /banco columbia/i],
    ['brubank', /brubank/i], ['arq', /arqfinance|d[oó]larapp|\barq\b/i], ['uala', /ual[aá]/i], ['mercadopago', /mercado ?pago/i], ['naranjax', /naranja/i],
    ['amex', /american express|\bamex\b/i], ['cabal', /cabal/i], ['mastercard', /mastercard/i], ['visa', /\bvisa\b/i],
    ['sample', /banco ejemplo|ejemplo s\.a\.|resumen sint[eé]tico/i],
  ];
  function detectIssuer(pagesText) {
    const t = pagesText.slice(0, 6000);
    for (const [k, re] of ISSUERS) if (k === 'sample' && re.test(t)) return k;
    for (const [k, re] of ISSUERS) if (re.test(t)) return k;
    return 'unknown';
  }

  // ---- main ----------------------------------------------------------------------------------
  // pages: array of pdf.js text item arrays. Returns { kind, rows, summary, check, warnings, issuer }.
  // page-break carry-over lines ("Transporte", "Van", "Vienen") repeat a balance; they are not movements
  const CARRY_RE = /^(transporte|saldo transporte|saldo a transportar|saldo transportado|transportado|a transportar|de transporte|van|vienen|pasan|saldo que pasa|saldo que viene|(sub)?total (de (la )?)?(hoja|p[aá]gina))\b/i;
  // the card's limits ("Límite de compra 500.000,00", "Disponible para adelantos"), repeated at the top of a page: not a movement
  const CHARGE_RE = /^(intereses?|int\.|punitorios?|cargos?|comisi[oó]n|iva|impuestos?|percep\S*|sellos|seguro)\b/i;
  const LIMIT_RE = /^(l[ií]mites?|disponible)\b/i;
  // a line that names one of the statement's own dates (its period, closing, due date or issue date)
  const STATEMENT_DATE_RE = /cierre|vencimiento|\bvto\b|per[ií]odo|emisi[oó]n|fecha (del|de) (resumen|extracto)/i;
  const LEADING_DATE = /^\d{1,2}[\/\-.]\d{1,2}(?:[\/\-.]\d{2,4})?\s+/;
  function dateOnly(ln) { const d = readDate(ln.tokens); return d && d.used === ln.tokens.length ? d : null; }

  // where a page holds tables side by side: the x of each heading after the first, or null.
  // A heading line that names a date column more than once, where every part from one date to the next is a heading by itself.
  function sideBySide(items) {
    for (const ln of toLines(items)) {
      const dates = ln.tokens.filter(t => roleOf(t.s) === 'date');
      if (dates.length < 2 || ln.tokens.some(t => isAmount(t.s))) continue;
      const cuts = dates.slice(1).map(t => t.x - 2);
      const edges = [-Infinity, ...cuts, Infinity];
      const ok = edges.slice(0, -1).every((e, k) => { const h = headerFrom(ln.tokens.filter(t => t.x >= e && t.x < edges[k + 1])); return h && h.some(c => c.role === 'date'); });
      if (ok) return cuts;
    }
    return null;
  }

  function parse(pages) {
    const rows = [], warnings = [], summary = { ars: {}, usd: {} };
    let cols = null, last = null, latestIso = null, groupDate = null, refIso = null, keyIso = null, lastSubtotalAt = -1, lastDated = null, cierreIso = null, held = null;
    const allText = [], fullDates = new Set();
    const stats = { headers: 0, dateLines: 0, chars: 0, plain: 0 };   // only to say why nothing was read
    // one statement can hold several accounts (pesos, dollars, checking): each gets its own section and its own check
    const sections = [{ title: '', summary: {}, rows: 0 }];
    let sec = sections[0], lastPlain = '', headTitle = '', preHead = '';
    const near = (a, b) => a != null && b != null && Math.abs(a - b) < 0.011;
    // every opening and closing balance printed on the statement, per currency (a box at the top and the table may both print it)
    const printed = { ars: { opening: [], closing: [] }, usd: { opening: [], closing: [] } };
    const seen = (cur, k, v) => { if (v != null && !printed[cur][k].some(x => near(x, v))) printed[cur][k].push(v); };
    const balAt = {}, subCount = {};   // the first "Saldo al <date>" read above the table, per currency
    function running() {
      let bal = sec.summary.opening != null ? sec.summary.opening : null;
      for (const r of rows) {
        if (r.acct !== sections.length - 1) continue;
        if (r.balance != null) bal = r.balance;
        else if (bal != null) bal = r2(bal + (r.amount != null ? r.amount : (r.credit || 0) - Math.abs(r.debit || 0)));
      }
      return bal;
    }

    // two or more tables side by side on a page (pesos and dollars, or two cardholders): each is read on its own, left first
    let cuts = null;
    const parts = [], slotCur = [];
    pages.forEach((items, pi) => {
      const found = sideBySide(items);
      if (found) cuts = found; else if (!toLines(items).some(l => readHeader(l))) { /* no heading on this page: the tables of the page before go on */ } else cuts = null;
      if (!cuts) { slotCur.length = 0; parts.push([items, pi]); return; }
      const edges = [-Infinity, ...cuts, Infinity];
      for (let k = 0; k < edges.length - 1; k++) {
        const part = items.filter(i => i.x >= edges[k] && i.x < edges[k + 1]);
        // a table titled in dollars ("Consumos en dólares") whose column only says "Importe": its amounts are dollars
        const ls = toLines(part), hi = ls.findIndex(l => readHeader(l));
        const title = ls.slice(0, hi < 0 ? 0 : hi + 1).map(l => l.text).join(' ');
        if (hi >= 0) slotCur[k] = /d[oó]lar|u\$s|us\$|\busd\b/i.test(title) && !/\bpesos\b/i.test(title) ? 'USD' : null;
        parts.push([part, pi, slotCur[k] || null, k]);
      }
    });
    const slotCols = [];
    parts.forEach(([items, pi, partCur, slot]) => {
      // each table keeps its own columns when it goes on over the next page
      if (slot != null) { if (slotCols[slot]) cols = slotCols[slot]; last = null; held = null; }
      const lines = toLines(items);
      // a page that repeats the headings: what is printed above them (the bank's letterhead, limits, the page number) is not
      // a movement, nor the rest of the last movement of the page before
      const firstHead = lines.findIndex((l, i) => readHeader(l, lines[i - 1]));
      const carried = last;
      // ...unless the table of the page before goes on above them (a movement, a date, a balance line): then the headings start
      // another table further down (another account, "Cuotas a vencer"), and the lines above them are read as usual
      const goesOn = l => {
        if (LIMIT_RE.test(l.text) || CARRY_RE.test(l.text.replace(LEADING_DATE, ''))) return false;
        if (summaryKind(l.text) || l.tokens.some(t => isAmount(t.s) && moneyColumn(cols, t))) return true;
        const dc = cols.find(c => c.role === 'date'), t0 = l.tokens[0];
        return !!(readDate(l.tokens) && (!dc || (t0.x <= dc.r + 15 && t0.r >= dc.x - 15)));
      };
      const top = firstHead > 0 && !(cols && lines.slice(0, firstHead).some(goesOn)) ? firstHead : 0;
      if (top > 0) { last = null; held = null; }
      if (partCur) for (const ln of lines) for (const t of ln.tokens) if (!t.cur && isAmount(t.s)) t.cur = partCur;
      allText.push(lines.map(l => l.text).join('\n'));
      let descLeft = null, descRight = null, fromBefore = null;   // the movement of the page before, carried over repeated headings
      if (slot != null && cols) setDescBounds();
      for (const ln of lines) { stats.chars += ln.text.length; stats.plain += (ln.text.match(/[A-Za-z0-9ÁÉÍÓÚÑáéíóúñ .,:\/$%()*\-]/g) || []).length; }
      for (let li = 0; li < lines.length; li++) {
        const ln = lines[li];
        const h = readHeader(ln, lines[li - 1]);
        // the same headings repeated at the top of a new page: undated charges and the rest of a description under them
        // still go with the last movement of the page before
        const repeat = h && li === firstHead && pi > 0 && carried && cols && h.map(c => c.role).join() === cols.map(c => c.role).join();
        if (h && !stats.headers) preHead = allText.slice(0, -1).concat(lines.slice(0, li).map(l => l.text)).join('\n');   // what is printed above the first table
        if (h) { cols = h; last = repeat ? carried : null; fromBefore = repeat ? carried : null; held = null; stats.headers++; headTitle = lastPlain; setDescBounds(); continue; }
        // the statement's closing date ("Cierre actual 28-Sep-26", not "Próximo cierre" nor "Cierre anterior"):
        // card taxes are charged on it, and ARCA lists the percepciones with that date
        for (let k = 0; k < ln.tokens.length && !cierreIso; k++) {
          if (!/^cierre/i.test(ln.tokens[k].s) || (k && /^pr[oó]x/i.test(ln.tokens[k - 1].s))) continue;
          for (let j = k + 1; j < Math.min(ln.tokens.length, k + 5); j++) {
            if (/^(anterior|pr[oó]x|siguiente)/i.test(ln.tokens[j].s)) break;
            const dd = readDate(ln.tokens.slice(j)); if (dd && dd.iso) { cierreIso = dd.iso; break; }
          }
        }
        // full dates anywhere on the statement: the first one, and the latest (a period like "01-09-2026 AL 30-11-2026" ends at the latter)
        for (let k = 0; k < ln.tokens.length; k++) {
          const dd = readDate(ln.tokens.slice(k)); if (!dd || !dd.iso) continue;
          if (!refIso) refIso = dd.iso;
          if (!keyIso && STATEMENT_DATE_RE.test(ln.text)) keyIso = dd.iso;
          fullDates.add(dd.iso);
        }
        if (!cols) {
          const sk = summaryKind(ln.text), am = ln.tokens.filter(t => isAmount(t.s));
          if ((sk === 'opening' || sk === 'closing') && am.length === 1) {
            // "Saldo anterior U$S 12,50" or "Saldo anterior en dólares 12,50" goes with the dollars of a card; a bank account takes it either way
            const named = /d[oó]lares|u\$s|us\$|\busd\b/i.test(ln.text) && !/\bpesos\b|\$\s/i.test(ln.text.replace(/u\$s|us\$/ig, ''));
            const cur = (am[0].cur || am[0].curHint || (named ? 'USD' : null)) === 'USD' ? 'usd' : 'ars', v = parseAmount(am[0].s);
            let k = sk;
            const at = sk === 'closing' ? balanceAt(ln.tokens) : null, p = at && balAt[cur];
            if (at && !p) balAt[cur] = { at, v };
            else if (p && at < p.at) k = 'opening';
            else if (p && at > p.at) {   // the one read first was the opening balance, this one is the closing
              for (const o of [summary[cur], sec.summary]) { if (o.opening == null) o.opening = p.v; if (near(o.closing, p.v)) o.closing = v; }
              seen(cur, 'opening', p.v);
            }
            if (summary[cur][k] == null) summary[cur][k] = v;
            if (sec.summary[k] == null) sec.summary[k] = v;
            seen(cur, k, v);
          } else if ((sk === 'opening' || sk === 'closing') && am.length === 2 && am.every(t => t.cur || t.curHint)) {
            // "Saldo anterior $ 1.234,56 U$S 0,00": one amount for each currency
            for (const t of am) { const cur = (t.cur || t.curHint) === 'USD' ? 'usd' : 'ars', v = parseAmount(t.s); if (summary[cur][sk] == null) summary[cur][sk] = v; seen(cur, sk, v); }
          }
          if (!sk && ln.text.length < 120) lastPlain = ln.text;
          continue;
        }
        let toks = ln.tokens;
        // a box beside the table, right of its last column ("Pago mínimo 100,00", "Vencimiento 10/11/26" next to the movements):
        // from its first word on, nothing belongs to the movement
        // (only when the money columns are the last ones: a description or a local-currency column may come after them;
        // tables side by side are already cut apart)
        const edge = Math.max(...cols.filter(c => MONEY.has(c.role)).map(c => c.r));
        const side = slot != null || [...cols, ...(cols.others || [])].some(c => c.x > edge) ? -1 : toks.findIndex(t => t.x > edge + 8 && !isAmount(t.s) && /[A-Za-zÁÉÍÓÚáéíóú]{3}/.test(t.s));
        if (side === 0) continue;
        if (side > 0) toks = toks.slice(0, side);
        const lineText = side > 0 ? toks.map(t => t.s).join(' ') : ln.text;   // the line without the box beside it
        if (CARRY_RE.test(ln.text.replace(LEADING_DATE, ''))) continue;
        if (dateOnly(ln)) { stats.dateLines++; groupDate = dateOnly(ln); continue; }   // a date alone: for the movement beside it, or for the ones under it
        // the date may not be the first word (a code before it): take the one under the "Fecha" heading
        if (!readDate(toks)) {
          const dc = cols.find(c => c.role === 'date');
          const i = dc ? toks.findIndex(t => t.x <= dc.r + 15 && t.r >= dc.x - 15 && readDate([t])) : -1;
          if (i > 0) toks = [toks[i], ...toks.slice(0, i), ...toks.slice(i + 1)];
        }
        const amounts = toks.filter(t => isAmount(t.s));
        let kind = summaryKind(lineText);
        // "INTERESES S/SALDO ANTERIOR 50,00", "COMISION SALDO TOTAL ADEUDADO": a charge that names a balance, not the balance
        if ((kind === 'opening' || kind === 'closing') && CHARGE_RE.test(lineText.replace(LEADING_DATE, '').replace(/^\d{3,}\s+/, ''))) kind = null;
        // "Saldo al 30/09/2026" before any movement of the account: its opening balance
        if (kind === 'closing' && !sec.rows && sec.summary.opening == null && balanceAt(toks)) kind = 'opening';
        const onlyBalance = !amounts.some(t => { const c = moneyColumn(cols, t); return c && c.role !== 'balance'; });
        const lead = readDate(toks), hasBalance = cols.some(c => c.role === 'balance');
        const balanceLine = (kind === 'opening' || kind === 'closing') && (hasBalance ? onlyBalance : lead && BALANCE_LINE_RE.test(toks.slice(lead.used).map(t => t.s).join(' ')));
        if (kind && (!lead || balanceLine)) {   // "Saldo anterior ... 12.345,67"
          for (const t of amounts) {
            const c = moneyColumn(cols, t);
            const hint = t.cur || (c && (c.role === 'ars' || c.role === 'usd') ? null : t.curHint);
            if (!c && !hint) continue;
            const cur = hint === 'USD' || (c && c.role === 'usd') ? 'usd' : 'ars';
            if (kind === 'opening' || kind === 'closing') seen(cur, kind, parseAmount(t.s));
            // several cardholders: one "Total consumos" each, and they add up
            // (and a "Total consumos del período" after two or more of them that is their sum: the total of those, not one more)
            if (kind === 'subtotal') {
              const v = parseAmount(t.s);
              if ((subCount[cur] || 0) >= 2 && near(v, summary[cur].subtotal)) continue;
              summary[cur].subtotal = r2((summary[cur].subtotal || 0) + v); subCount[cur] = (subCount[cur] || 0) + 1;
            } else if (summary[cur][kind] == null) summary[cur][kind] = parseAmount(t.s);
            // bank accounts: the balance column of opening and closing lines
            if (!c || (c.role !== 'balance' && !(kind === 'total_debits' || kind === 'total_credits'))) continue;
            const v = parseAmount(t.s);
            if (kind === 'opening') {
              // an opening balance that does not follow from what came before starts another account
              const fresh = sec.summary.opening == null && !sec.rows && sec.summary.closing == null;
              if (!fresh && (sec.rows ? !near(v, running()) : (sec.summary.closing != null || !near(v, sec.summary.opening)))) {
                sec = { title: headTitle, summary: {}, rows: 0 }; sections.push(sec);
              }
              if (sec.summary.opening == null) sec.summary.opening = v;
              if (!sec.title) sec.title = headTitle;
            } else if (kind === 'closing') {
              // the last closing line wins; one in the middle ("saldo final del día") is the balance after the movement above it
              sec.summary.closing = v;
              if (last && last.balance == null && last.acct === sections.length - 1) last.balance = v;
            } else if (sec.summary[kind] == null) sec.summary[kind] = v;
          }
          if (kind === 'subtotal') lastSubtotalAt = rows.length;
          last = null;
          continue;
        }
        let d = readDate(toks);
        if (d && d.iso && d.used === 3 && /^\d{2}$/.test(toks[0].s) && /^\d{1,2}$/.test(toks[2].s)) {
          const ry = +(latestIso || refIso || new Date().toISOString()).slice(0, 4), y = +d.iso.slice(0, 4), alt = validDate(+toks[2].s, +d.iso.slice(5, 7), fullYear(+toks[0].s));
          if (alt && Math.abs(y - ry) > 1 && Math.abs(+alt.slice(0, 4) - ry) <= 1) d = { iso: alt, used: 3 };
        }
        if (!d && lastDated && /^\d{1,2}$/.test(toks[0].s) && +toks[0].s >= 1 && +toks[0].s <= 31 && toks.length > 2) {
          const dc = cols.find(c => c.role === 'date'), t0 = toks[0];
          const inDateCol = dc ? t0.x <= dc.r + 40 && t0.r >= dc.x - 10 : t0.x < (descLeft != null ? descLeft : 0);
          const iso = inDateCol && amounts.some(t => moneyColumn(cols, t)) ? validDate(+t0.s, +lastDated.slice(5, 7), +lastDated.slice(0, 4)) : null;
          if (iso) d = { iso, used: 1 };
        }
        if (d) stats.dateLines++;
        if (d) {
          const row = { date: d.iso || null, partial: d.partial || null, desc: '', ref: '', cuota: '', debit: null, credit: null, amount: null, balance: null, ars: null, usd: null, page: pi + 1, flags: [] };
          if (d.iso && (!latestIso || d.iso > latestIso)) latestIso = d.iso;
          const text = [];
          for (const t of joinCuotas(cols, toks.slice(d.used))) {
            if (isAmount(t.s) && moneyColumn(cols, t)) {
              const c = moneyColumn(cols, t);
              const v = parseAmount(t.s);
              const role = t.cur === 'USD' && cols.some(k => k.role === 'usd') ? 'usd' : c.role;
              if (row[role] == null) { row[role] = v; if (role === 'amount' && t.cur) row.amountCur = t.cur; } else row.flags.push('dos importes en la misma columna');
              continue;
            }
            const cm = CUOTA_RE.exec(t.s);
            if (cm && +cm[1] <= +cm[2] && +cm[2] <= 99) { row.cuota = `${cm[1].padStart(2, '0')}/${cm[2].padStart(2, '0')}`; continue; }
            // a voucher or reference number: digits, under a "Comprobante"/"Referencia" heading (some banks title the description "Referencia")
            const mid = (t.x + t.r) / 2;
            const refCol = cols.filter(c => c.role === 'ref').sort((p, q) => Math.abs(p.c - mid) - Math.abs(q.c - mid))[0];
            if (/^_+$/.test(t.s)) continue;   // a stray underline drawn as text
            if (refCol && /^[\dA-Z\-]{3,}\*?$/.test(t.s) && (/\d{5,}/.test(t.s) || (/^\d{4}$/.test(t.s) && !text.length && Math.abs(mid - refCol.c) < 25)) && Math.abs(mid - refCol.c) < 40 && !row.ref) { row.ref = t.s.replace(/\*$/, ''); continue; }
            if (takeLocal(cols, row, t)) continue;
            text.push(t.s);
          }
          row.desc = text.join(' ');
          if (row.cuota) row.desc = row.desc.replace(/\s+(?:cta|cuota|cuotas)\.?$/i, '');
          const hasMoney = ['debit', 'credit', 'amount', 'ars', 'usd'].some(k => row[k] != null);
          // a date line with no amount: not a movement by itself, but its amount may come on the next line
          // ("28/10 PERCEPCION A CUENTA DEL IMPUESTO" / "A LAS GANANCIAS RG 5617 30%   4.500,00")
          if (!hasMoney && row.balance == null) { last = null; held = row.desc ? { row, page: pi, y: ln.y, li } : null; continue; }
          held = null;
          row.acct = sections.length - 1; sec.rows++;
          rows.push(row); last = row; if (row.date) lastDated = row.date;
          continue;
        }
        // a line without a date: description continued on the next line, or a movement with no date of its own
        // (the line right after it may be further down when the font is large: up to 30 points)
        const near14 = held && held.page === pi && (Math.abs(held.y - ln.y) <= 14 || (li === held.li + 1 && Math.abs(held.y - ln.y) <= 30)) && !kind ? held : null;
        if (near14 && !amounts.some(t => moneyColumn(cols, t)) && lineText.length < 120) { held.row.desc += ' ' + lineText; held.y = ln.y; held.li = li; continue; }
        // (not to the movement of the page before, over repeated headings: a line with no amount there is a title,
        // "TARJETA 5678 CONSUMOS DE OTRA PERSONA"; only a charge with an amount goes with it)
        if (!amounts.some(t => moneyColumn(cols, t)) && last && last !== fromBefore && lineText.length < 120 && descLeft != null && toks[0].x >= descLeft - 30 && toks[0].x <= descRight + 30) {
          last.desc = (last.desc + ' ' + lineText).trim();
          continue;
        }
        if (!amounts.length && lineText.length < 120) lastPlain = lineText;
        if (li < top || LIMIT_RE.test(ln.text)) continue;
        // the date printed on its own line, centred on a two-line movement (Santander and others)
        let nd = null;
        for (const j of [li + 1, li - 1]) { const o = lines[j]; if (o && Math.abs(o.y - ln.y) <= 10 && dateOnly(o)) { nd = dateOnly(o); break; } }
        if (!nd && groupDate && (!last || groupDate !== last.groupDate)) nd = groupDate;
        // a tax line with no date right after "Total consumos" or at the top of a page (nothing above it to take the date from)
        // (not a summary that repeats them: "Total percepciones RG 5617", "Incluye percepción…")
        const taxAlone = !last && !nd && !near14 && lastDated && taxKind(lineText) && !SUMMARY_TAX_RE.test(lineText);
        if (amounts.some(t => moneyColumn(cols, t)) && (last || nd || near14 || taxAlone) && toks.some(t => !isAmount(t.s)) && !kind) {
          // taxes and charges printed under the last movement without a date (common on card statements)
          const blank = (date, partial, flags) => ({ date, partial, desc: '', ref: '', cuota: '', debit: null, credit: null, amount: null, balance: null, ars: null, usd: null, page: pi + 1, flags });
          const row = near14 ? Object.assign(blank(near14.row.date, near14.row.partial, []), { ref: near14.row.ref, cuota: near14.row.cuota })
            : nd ? blank(nd.iso || null, nd.partial || null, [])
            : last ? blank(last.date, last.partial, ['sin fecha en el resumen: se usó la del movimiento anterior'])
            : blank(lastDated, null, ['sin fecha en el resumen: se usó la del movimiento anterior']);
          if (!near14 && !nd && taxKind(lineText)) row.undatedTax = true;
          if (taxAlone) row.taxAlone = true;   // dated with the closing date below, when the statement prints one
          if (nd && nd.iso && (!latestIso || nd.iso > latestIso)) latestIso = nd.iso;
          const text = [];
          for (const t of toks) {
            const c = isAmount(t.s) ? moneyColumn(cols, t) : null;
            if (c) {
              const role = t.cur === 'USD' && cols.some(k => k.role === 'usd') ? 'usd' : c.role;
              if (row[role] == null) { row[role] = parseAmount(t.s); if (role === 'amount' && t.cur) row.amountCur = t.cur; }
              continue;
            }
            const mid = (t.x + t.r) / 2, refCol = cols.find(k => k.role === 'ref' && Math.abs(mid - k.c) < 40);
            if (refCol && !row.ref && /^\d{3,}$/.test(t.s)) { row.ref = t.s; continue; }
            if (takeLocal(cols, row, t)) continue;
            text.push(t.s);
          }
          row.desc = (near14 ? near14.row.desc + ' ' : '') + text.join(' ');
          held = null;
          row.acct = sections.length - 1; sec.rows++;
          rows.push(row); last = row;
        }
      }
      function setDescBounds() {
        const dc = cols.find(c => c.role === 'desc');
        const dateC = cols.find(c => c.role === 'date');
        const firstMoney = cols.filter(c => MONEY.has(c.role) || c.role === 'ref' || c.role === 'cuota').map(c => c.x).filter(x => x > (dc ? dc.x : dateC ? dateC.r : -Infinity)).sort((a, b) => a - b)[0];   // (a voucher column left of the description does not end it)
        descLeft = dc ? dc.x : (dateC ? dateC.r : null);
        descRight = firstMoney != null ? firstMoney : (dc ? dc.r + 200 : null);
      }
      if (slot != null) slotCols[slot] = cols;
    });

    // dates printed without a year take it from the latest full date on the statement: a movement's if any has one,
    // else the latest date printed anywhere (the period's end), so a quarter from September to November stays in one year
    // the statement's own dates (period, closing, due dates) sit close together; one far from the rest ("Cliente desde 15/03/2015",
    // "Ley 25.065 del 14/12/1998", "Promoción válida hasta 2028") does not: the period ends at the latest date within a year of the
    // date with the most dates near it (on a tie, the one nearest the closing date, or the first date on a line that names the
    // period, closing or due date, or else the first full date printed: never today's date, so the result does not change with the day)
    let maxIso = null;
    if (fullDates.size) {
      const ds = [...fullDates].sort(), t = ds.map(Date.parse), close = (a, b) => Math.abs(a - b) < 100 * 864e5, at = Date.parse(cierreIso || keyIso || refIso);
      let anchor = 0, most = -1;
      t.forEach((v, i) => { const n = t.filter(w => close(v, w)).length; if (n > most || (n === most && Math.abs(v - at) < Math.abs(t[anchor] - at))) { most = n; anchor = i; } });
      ds.forEach((d, i) => { if (Math.abs(t[i] - t[anchor]) < 400 * 864e5) maxIso = d; });
    }
    const ref = latestIso || maxIso || refIso || null;
    for (const r of rows) {
      if (r.date || !r.partial) continue;
      if (!ref) { r.flags.push('fecha sin año'); continue; }
      const ry = +ref.slice(0, 4), rm = +ref.slice(5, 7);
      const y = r.partial.m > rm + 1 ? ry - 1 : ry;
      r.date = validDate(r.partial.d, r.partial.m, y);
    }
    for (const r of rows) delete r.partial;
    // card taxes printed without a date are charged on the closing date: that is the month ARCA lists them in
    // a tax line read on its own that repeats one already in the detail (same tax, same amount) is a summary, not a second charge
    for (let i = rows.length - 1; i >= 0; i--) {
      const r = rows[i]; if (!r.taxAlone) continue;
      const k = taxKind(r.desc), v = r.ars != null ? Math.abs(r.ars) : null;
      if (v != null && rows.some(o => o !== r && !o.taxAlone && o.ars != null && Math.abs(o.ars) === v && taxKind(o.desc) === k)) rows.splice(i, 1);
      else delete r.taxAlone;
    }
    for (const r of rows) {
      if (r.undatedTax && cierreIso && r.date !== cierreIso && Math.abs(Date.parse(cierreIso) - Date.parse(r.date || cierreIso)) < 62 * 864e5) {
        r.date = cierreIso; r.flags = r.flags.filter(f => !/^sin fecha/.test(f)).concat('sin fecha en el resumen: se usó la del cierre');
      }
      delete r.undatedTax;
    }

    let kind = rows.some(r => r.ars != null || r.usd != null) ? 'tarjeta' : 'cuenta';
    const text6 = allText.join('\n').slice(0, 20000);
    if (kind === 'cuenta' && rows.length && !rows.some(r => r.balance != null || r.debit != null || r.credit != null)
        && (summary.ars.minimum != null || /total a pagar|pago m[ií]nimo|tarjeta de cr[eé]dito/i.test(text6))) {
      kind = 'tarjeta';
      // one "Monto" column for both currencies: the amounts written "US$ 9,99" are dollars (when others are not)
      const mixed = rows.some(r => r.amountCur === 'USD') && rows.some(r => r.amount != null && r.amountCur !== 'USD');
      for (const r of rows) { if (mixed && r.amountCur === 'USD') r.usd = r.amount; else r.ars = r.amount; r.amount = null; }
    }
    for (const r of rows) delete r.amountCur;
    // signed amount of every movement (credits positive, debits negative) for bank accounts
    if (kind === 'cuenta') {
      for (const r of rows) {
        if (r.amount == null && (r.debit != null || r.credit != null)) r.amount = r2((r.credit || 0) - Math.abs(r.debit || 0));
        if (r.debit != null && r.debit < 0) r.debit = Math.abs(r.debit);
        // a single signed "Importe" column: split it into debit and credit for the spreadsheet
        if (r.debit == null && r.credit == null && r.amount != null) { if (r.amount < 0) r.debit = -r.amount; else r.credit = r.amount; }
      }
    }
    // card statements: what each line is, so purchases can be checked against the statement's own "Total consumos"
    // a purchase given back in the same statement (negative, with its voucher number, among the purchases) is part of "Total consumos"
    if (kind === 'tarjeta') rows.forEach((r, i) => {
      const neg = (r.ars || 0) < 0 || (r.usd || 0) < 0;
      r.type = neg && r.ref && i < lastSubtotalAt ? 'consumo'
        : neg ? 'pago'
        : lastSubtotalAt >= 0 ? (i < lastSubtotalAt ? 'consumo' : 'cargo')
        : (r.ref || r.cuota) ? 'consumo' : 'cargo';
    });
    // a purchase given back with no voucher number ("DEVOLUCION COMPRA", among the purchases) reads as a payment above;
    // it is part of "Total consumos" when counting it there is exactly what makes that total match
    if (kind === 'tarjeta' && lastSubtotalAt >= 0) for (const key of ['ars', 'usd']) {
      const sub = summary[key].subtotal; if (sub == null) continue;
      const consumos = r2(rows.reduce((a, r) => a + (r.type === 'consumo' ? r[key] || 0 : 0), 0));
      const back = rows.filter((r, i) => i < lastSubtotalAt && r.type === 'pago' && (r[key] || 0) < 0 && !/\bpagos?\b/i.test(r.desc));
      if (back.length && Math.abs(consumos - sub) > 0.011 && Math.abs(r2(consumos + back.reduce((a, r) => a + r[key], 0)) - sub) <= 0.011) for (const r of back) r.type = 'consumo';
    }
    // newest first (some banks print it that way): each account's movements go in date order, so balances can be followed
    sections.forEach((x, idx) => {
      const seg = rows.filter(r => r.acct === idx), d = seg.map(r => r.date).filter(Boolean);
      if (d.length < 3 || d[0] <= d[d.length - 1] || d.some((v, i) => i && v > d[i - 1])) return;
      rows.splice(rows.indexOf(seg[0]), seg.length, ...seg.reverse());
      x.reversed = true;
    });
    if (sections.some(x => x.reversed)) warnings.push('El resumen lista los movimientos del más nuevo al más viejo: acá están ordenados por fecha.');
    const used = sections.filter(x => x.rows);
    let check;
    if (kind !== 'cuenta') check = checkCard(rows, summary, printed);
    else if (used.length <= 1) {
      const one = used[0] || sections[0];
      check = checkAccount(rows, Object.assign({}, summary.ars, one.summary));
      // one account in dollars ("Caja de ahorro en dólares", "Resumen de dólares"): said by its title or, when the statement holds
      // no other account, by what is printed above the table
      const cur = acctCurrency(one.title, true) || (sections.length === 1 && acctCurrency(preHead, true)) || 'ARS';
      if (cur !== 'ARS') { check.currency = cur; for (const r of rows) r.cur = cur; }
    } else {
      // several accounts: each one is checked against its own balances
      const groups = used.map(x => rows.filter(r => r.acct === sections.indexOf(x)));
      groups.forEach((g, i) => { for (const r of g) r.acct = i + 1; });
      const parts = used.map((x, i) => {
        const mine = groups[i];
        const cur = acctCurrency(x.title) || 'ARS';
        if (cur !== 'ARS') for (const r of mine) r.cur = cur;
        return Object.assign(checkAccount(mine, x.summary), { title: x.title.replace(/\s+/g, ' ').trim().slice(0, 60), currency: cur, count: mine.length });
      });
      check = { state: parts.every(x => x.state === 'ok') ? 'ok' : parts.some(x => x.state === 'mismatch') ? 'mismatch' : 'no-total',
        breaks: parts.reduce((a, x) => a + x.breaks, 0), derivedOpening: parts.some(x => x.derivedOpening), accounts: parts };
    }
    if (!(check.accounts)) for (const r of rows) delete r.acct;
    if (!rows.length) warnings.push('No se encontraron movimientos. Puede que el formato de este resumen todavía no esté soportado.');
    // why nothing was read, as a code (never content): helps decide what to fix
    const diagnosis = rows.length ? null
      : stats.chars < 50 ? 'no_text'
      : stats.plain / stats.chars < 0.7 ? 'garbled_text'
      : !stats.headers ? 'no_header'
      : !stats.dateLines ? 'no_dates'
      : 'no_amounts_in_columns';
    return { kind, rows, summary, check, warnings, diagnosis, issuer: detectIssuer(allText.join('\n')) };
  }

  // the currency of a bank account from its title; from the text above the table only when it names the account itself
  // ("Caja de ahorro en dólares", "Cuenta en U$S", "Resumen de dólares", "Moneda: USD"), not a "U$S 0,00" balance of another one
  function acctCurrency(text, strict) {
    const t = String(text || '');
    if (!strict) return /u\$s|us\$|usd|d[oó]lar/i.test(t) ? 'USD' : /\beur|euro/i.test(t) ? 'EUR' : null;
    if (/\b(?:caja\s+de\s+ahorros?|cuenta(?:\s+corriente)?|c\.?\s?a\.?|cc|resumen)\s+(?:en\s+|de\s+)?(?:d[oó]lares|u\$s|us\$|usd)\b|\bmoneda:?\s*(?:usd|u\$s|d[oó]lar)/i.test(t)) return 'USD';
    if (/\b(?:caja\s+de\s+ahorros?|cuenta(?:\s+corriente)?|resumen)\s+(?:en\s+|de\s+)?euros?\b|\bmoneda:?\s*(?:eur|euro)/i.test(t)) return 'EUR';
    return null;
  }

  // Bank account: every running balance must follow from the one before it, and the last one must be the closing balance.
  function checkAccount(rows, s) {
    const withBal = rows.filter(r => r.balance != null);
    let opening = s.opening, derivedOpening = false;
    if (opening == null && withBal.length && withBal[0] === rows[0] && rows[0].amount != null) { opening = r2(rows[0].balance - rows[0].amount); derivedOpening = true; }
    const sum = r2(rows.reduce((a, r) => a + (r.amount || 0), 0));
    let prev = opening, breaks = 0;
    for (const r of rows) {
      if (r.amount == null) { r.flags.push('sin importe'); continue; }
      if (prev != null) prev = r2(prev + r.amount);
      if (r.balance != null) {
        if (prev != null && Math.abs(prev - r.balance) > 0.011) { r.flags.push('el saldo no coincide con el anterior más este movimiento'); breaks++; }
        prev = r.balance;
      }
    }
    const closing = s.closing != null ? s.closing : (withBal.length ? withBal[withBal.length - 1].balance : null);
    const result = { opening, closing, sum, expected: opening != null ? r2(opening + sum) : null, breaks, derivedOpening, closingFromRows: s.closing == null };
    if (opening == null || closing == null) result.state = 'no-total';
    else result.state = Math.abs(result.expected - closing) <= 0.011 && !breaks ? 'ok' : 'mismatch';
    if (s.total_debits != null) result.totalDebits = { statement: Math.abs(s.total_debits), read: r2(rows.reduce((a, r) => a + Math.abs(r.debit || 0), 0)) };
    if (s.total_credits != null) result.totalCredits = { statement: s.total_credits, read: r2(rows.reduce((a, r) => a + (r.credit || 0), 0)) };
    if (result.totalDebits && Math.abs(result.totalDebits.statement - result.totalDebits.read) > 0.011) result.state = 'mismatch';
    if (result.totalCredits && Math.abs(result.totalCredits.statement - result.totalCredits.read) > 0.011) result.state = 'mismatch';
    return result;
  }

  // Credit card: previous balance + every movement (purchases, payments, taxes) = new balance, in pesos and in dollars.
  function checkCard(rows, s, printed) {
    const one = (cur) => {
      const key = cur === 'usd' ? 'usd' : 'ars';
      const used = rows.some(r => r[key] != null) || s[key].closing != null;
      if (!used) return null;
      const sum = r2(rows.reduce((a, r) => a + (r[key] || 0), 0));
      let opening = s[key].opening != null ? s[key].opening : null, closing = s[key].closing != null ? s[key].closing : null;
      // the statement prints its balances more than once (a box at the top, then the table) and the first one read does not close:
      // when exactly one pair of printed balances closes with the movements, those are the statement's balances
      const pr = printed && printed[key];
      if (pr && opening != null && closing != null && Math.abs(r2(opening + sum) - closing) > 0.011) {
        const os = pr.opening.length ? pr.opening : [opening], cs = pr.closing.length ? pr.closing : [closing], fits = [];
        for (const o of os) for (const c of cs) if (Math.abs(r2(o + sum) - c) <= 0.011) fits.push([o, c]);
        if (fits.length === 1) { [opening, closing] = fits[0]; s[key].opening = opening; s[key].closing = closing; }
      }
      const expected = opening != null ? r2(opening + sum) : null;
      const part = t => r2(rows.filter(r => r.type === t).reduce((a, r) => a + (r[key] || 0), 0));
      const consumos = part('consumo'), cargos = part('cargo'), pagos = r2(-part('pago'));
      const subtotal = s[key].subtotal != null ? s[key].subtotal : null;   // "Total consumos" printed on the statement
      let state = opening == null || closing == null ? 'no-total' : Math.abs(expected - closing) <= 0.011 ? 'ok' : 'mismatch';
      if (subtotal != null && Math.abs(subtotal - consumos) > 0.011 && state === 'ok') state = 'mismatch';
      return { opening, closing, sum, expected, state, consumos, cargos, pagos, subtotal };
    };
    const ars = one('ars'), usd = one('usd');
    const parts = [ars, usd].filter(Boolean);
    const state = parts.some(p => p.state === 'mismatch') ? 'mismatch' : parts.length && parts.every(p => p.state === 'ok') ? 'ok' : 'no-total';
    return { ars, usd, state };
  }

  // ---- Percepciones (dollar-card taxes) ----
  // The 30% charged on purchases in foreign currency, on account of Ganancias / Bienes Personales, can be claimed back from ARCA.
  // Banks label it "DB.RG 5617 30%" (Visa, Amex), "PERCEP. AFIP RG 4815 30%" (Mastercard), older "DB.RG 5463" / "RG 5272",
  // and refund it as "DEV.IMP. RG 5617". IVA RG 4240 (digital services) and IIBB percepciones are shown apart: they are not part of that refund.
  // Other wordings seen or likely on other banks: "R.G. N° 5617", "Res. Gral. 5617", "PERC.GANANCIAS", "PERCEP. A CTA GCIAS.",
  // "PERCEPCION A CUENTA DEL IMPUESTO A LAS GANANCIAS", "PERC. BS. PERSONALES", "PERCEPCION AFIP 30%" (the only 30% percepción).
  const SUMMARY_TAX_RE = /\b(total(es)?|subtotal|incluye|incluido|saldo)\b/i;
  const PERC_RE = /\bR\.?\s*G\.?\s*(?:N[°ºo]?\.?\s*)?(?:5617|4815|5463|5272|5232)\b|\bres(?:\.|oluci[oó]n)?\s*(?:gral\.?|general)\s*(?:N[°ºo]?\.?\s*)?(?:afip\s+|arca\s+)?(?:5617|4815|5463|5272|5232)\b|\bperc(?:ep(?:ci[oó]n)?)?\.?\s*(?:a\s+(?:cuenta|cta\.?)\s+(?:de(?:l)?\s+)?)?(?:imp(?:uesto)?\.?\s+(?:a\s+las\s+)?)?(?:ganancias|gcias\b|(?:bs\.?|bienes)\s*pers)|impuesto\s+a\s+las\s+ganancias|\bimp\.?\s+ganancias/i;
  const PERC30_RE = /\bperc(?:ep(?:ci[oó]n)?)?\b.*\b30\s?%|\b30\s?%.*\bperc(?:ep(?:ci[oó]n)?)?\b/i;
  const NOT30_RE = /\biva\b|\biibb\b|ingresos\s+brutos|sellos|\bpa[ií]s\b/i;
  const RET_RE = /\bret(?:\.|enci[oó]n|encion)/i;
  const DEV_RE = /\bdev(?:\.|ol\b|oluci[oó]n|olucion)|\breintegro|\breverso|\banulaci[oó]n|\banul(?:\.|\b)|\bbonif|\bajuste\s+a\s+favor|\bcr[eé]d(?:ito)?\.?\s*(?:por\s+)?(?:dev|perc|imp|r\.?\s*g)|\bcr\.\s*r\.?\s*g\b/i;
  const IVA_DIGITAL_RE = /\bR\.?\s*G\.?\s*4240\b/i;
  const IIBB_RE = /\bIIBB\b|ingresos\s+brutos/i;
  function taxKind(desc) {
    const d = String(desc || '');
    // a "retención de Ganancias" (on interest, on a salary) is not the dollar percepción, unless it names its RG
    if (PERC_RE.test(d) && !(RET_RE.test(d) && !/\b(?:5617|4815|5463|5272|5232)\b/.test(d))) return 'ganancias';
    if (PERC30_RE.test(d) && !NOT30_RE.test(d)) return 'ganancias';
    if (IVA_DIGITAL_RE.test(d)) return 'iva4240';
    if (IIBB_RE.test(d) && /percep|\bperc\b/i.test(d)) return 'iibb';
    return null;
  }
  // amount in pesos charged (+) or given back (-) by a row: card rows carry it in pesos, account rows as a debit or credit
  function pesosCharged(r) {
    if (r.ars != null) return r.ars;
    if (r.debit != null) return Math.abs(r.debit);
    if (r.credit != null) return -Math.abs(r.credit);
    if (r.amount != null) return -r.amount;
    return null;
  }
  // the base a tax line was computed on, printed in parentheses: "DB.RG 5617 30% ( 33196,24 )", "DEV.IMP. RG 5617 30%( 33196,24)"
  function taxBase(desc) {
    const m = /\(\s*(?:\$|U\$S|US\$|USD)?\s*([\d.,]+)\s*\)/i.exec(String(desc || ''));
    return m ? parseAmount(m[1]) : null;
  }
  // Totals by month for the Ganancias percepciones, net of the bank's refunds, plus IVA RG 4240 and IIBB for reference.
  // A refund ("DEV.IMP. RG 5617") gives back the percepción of an earlier statement (the person paid those purchases in dollars),
  // so it is counted in the month of the percepción it reverses, not in the month it shows up: that is how ARCA lists them.
  // It is matched by the base in parentheses (or the same amount), else applied to the latest earlier percepción read.
  // A refund whose percepción is in a statement that was not read goes apart ("anteriores") and does not lower any month.
  function percepciones(rows) {
    const months = new Map(), lines = [];
    const month = ym => { if (!months.has(ym)) months.set(ym, { ym, percepciones: 0, devoluciones: 0, neto: 0, iva4240: 0, iibb: 0 }); return months.get(ym); };
    const charges = [], refunds = [], usdPaid = [], otherCur = [];
    for (const r of rows) {
      const kind = taxKind(r.desc);
      if (!kind) { if (r.type === 'pago' && r.usd < 0 && r.date) usdPaid.push(r.date); continue; }   // "SU PAGO EN USD": for the note below
      // a line of an account in dollars (or euros) is not in pesos: it is listed apart, never summed
      if (r.cur && r.cur !== 'ARS') { otherCur.push({ date: r.date, desc: r.desc, kind, cur: r.cur, amount: r.debit != null ? Math.abs(r.debit) : r.credit != null ? -Math.abs(r.credit) : -(r.amount || 0), file: r.file }); continue; }
      let v = pesosCharged(r); if (v == null) continue;
      const refund = DEV_RE.test(r.desc) || v < 0;
      v = refund ? -Math.abs(v) : Math.abs(v);
      const ym = r.date ? r.date.slice(0, 7) : 'sin fecha';
      const line = { date: r.date, desc: r.desc, kind, refund, pesos: v, page: r.page, ym, file: r.file };
      lines.push(line);
      if (kind !== 'ganancias') { const m = month(ym); m[kind] = r2(m[kind] + v); continue; }
      line.base = taxBase(r.desc);
      if (refund) refunds.push(line); else { month(ym).percepciones = r2(month(ym).percepciones + v); line.left = v; charges.push(line); }
    }
    const before = (c, d) => !d.date || !c.date || c.date <= d.date;
    // a refund dated before its percepción in the same statement (the percepción printed without a date takes the closing date,
    // a payment in dollars before the closing gives it back): it gives back that one when base or amount match to the cent
    const sameStatement = (c, d) => c.file === d.file;
    const near = (a, b) => a != null && b != null && Math.abs(a - b) <= 0.011;
    const apply = (d, c, amount) => { c.left = r2(c.left - amount); d.forYm = c.ym; d.forDate = c.date; const m = month(c.ym); m.devoluciones = r2(m.devoluciones - amount); };
    const open = refunds.slice().sort((a, b) => (a.date || '') < (b.date || '') ? -1 : 1);
    // the latest first: a refund gives back the percepción of the statement just before it, whatever order the files were read in
    const latest = list => list.slice().sort((a, b) => (a.date || '') < (b.date || '') ? 1 : (a.date || '') > (b.date || '') ? -1 : 0)[0];
    // 1) the same base, or the same amount: the whole percepción was given back
    for (const d of open.slice()) {
      const amt = -d.pesos;
      const match = c => c.left > 0.011 && near(c.left, c.pesos) && (d.base != null && c.base != null ? near(c.base, d.base) : near(c.pesos, amt));
      const c = latest(charges.filter(c => before(c, d) && match(c))) || charges.find(c => !before(c, d) && sameStatement(c, d) && match(c));
      if (c) { apply(d, c, amt); open.splice(open.indexOf(d), 1); }
    }
    // 2) otherwise the latest earlier percepción that still has that much left (a partial refund)
    for (const d of open) {
      const amt = -d.pesos;
      const c = latest(charges.filter(c => before(c, d) && c.left >= amt - 0.011));
      if (c) apply(d, c, amt); else d.earlier = true;
    }
    for (const m of months.values()) m.neto = r2(m.percepciones + m.devoluciones);
    const list = [...months.values()].sort((a, b) => a.ym < b.ym ? -1 : 1);
    const sum = k => r2(list.reduce((a, m) => a + m[k], 0));
    // percepciones of the last month read that the bank has not given back yet, when it did give back earlier ones:
    // whoever pays in dollars usually gets them back in the next statement
    const lastYm = charges.reduce((a, c) => (c.ym > a ? c.ym : a), '');
    const refunded = charges.some(c => c.left < c.pesos - 0.011);
    const pendiente = refunded ? r2(charges.filter(c => c.ym === lastYm).reduce((a, c) => a + c.left, 0)) : 0;
    // Percepciones followed by a payment in dollars (within the next statement) that the bank never gave back. Some banks
    // (Santander) let you take the percepción off when you pay the dollar balance in dollars: then no refund line shows,
    // the percepción was never paid and must not be claimed. Others refund it in the next statement. It is only flagged.
    const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
    const unpaid = charges.filter(c => c.ym !== lastYm && c.date && c.left >= c.pesos - 0.011 && usdPaid.some(d => days(c.date, d) > 0 && days(c.date, d) <= 50));
    const sinDevolucion = r2(unpaid.reduce((a, c) => a + c.left, 0));
    // the same percepción line in two different files: usually the holder's statement plus an additional card's own,
    // or the same statement in two formats. Both are summed; the note asks to remove one.
    const seen = new Map(), dup = new Map();
    for (const l of lines) {
      if (l.kind !== 'ganancias' || !l.file) continue;
      const k = [l.date, l.desc.replace(/\s+/g, ' ').trim().toLowerCase(), l.pesos].join('|');
      const f = seen.get(k);
      if (f && f !== l.file) { const pk = [f, l.file].sort().join('\u0000'); const x = dup.get(pk) || { files: [f, l.file].sort(), lines: 0, pesos: 0 }; x.lines++; x.pesos = r2(x.pesos + l.pesos); dup.set(pk, x); }
      else if (!f) seen.set(k, l.file);
    }
    return { months: list, lines, total: { percepciones: sum('percepciones'), devoluciones: sum('devoluciones'), neto: sum('neto'), iva4240: sum('iva4240'), iibb: sum('iibb'),
      anteriores: r2(refunds.filter(d => d.earlier).reduce((a, d) => a + d.pesos, 0)), pendiente, pendienteYm: pendiente > 0.011 ? lastYm : null,
      sinDevolucion, sinDevolucionYm: [...new Set(unpaid.map(c => c.ym))].sort(), repetidas: [...dup.values()] }, otraMoneda: otherCur };
  }

  // words read by character recognition (Tesseract blocks, from a page drawn at `scale`) as the text items of a PDF page:
  // x from the left and y from the bottom, in PDF points. Table borders read as "|" are dropped, and the letters
  // recognition mixes up with digits are put right inside numbers and dates ("1.5O0,0O" is 1.500,00).
  function fromOcr(blocks, scale, height) {
    const items = [];
    for (const b of blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const w of l.words || []) {
      let s = String(w.text || '').replace(/^[|¦\[\]]+|[|¦\[\]]+$/g, '').trim();
      if (!s || /^[|¦_=~'"`«»,.:;]+$/.test(s)) continue;
      if (/^[-−(]?[$]?[\dOoIl.,/]+[)]?$/.test(s) && (s.match(/\d/g) || []).length >= 2) s = s.replace(/[Oo]/g, '0').replace(/[Il]/g, '1');
      const bb = w.bbox; if (!bb) continue;
      items.push({ str: s.slice(0, 500), x: bb.x0 / scale, y: height - bb.y1 / scale, w: (bb.x1 - bb.x0) / scale });
    }
    return items;
  }

  const api = { fromOcr, parse, parseAmount, isAmount, readDate, toLines, readHeader, summaryKind, detectIssuer, percepciones, taxKind };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ResumenParser = api;
})(typeof self !== 'undefined' ? self : this);
