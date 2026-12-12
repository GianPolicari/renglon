// Percepciones page: share the result ("me cobraron $X") by WhatsApp or as an image, so people pass the tool on.
// Only the rounded net total and the year go out, and only when the person presses a button. Never file names, banks,
// card numbers or any line of the statement. app.js tells this file the total with a 'renglon:perc' event.
(function () {
  'use strict';
  const box = document.getElementById('percShare'), wa = document.getElementById('shareWa'), imgBtn = document.getElementById('shareImg');
  if (!box || !wa) return;
  const SITE = 'https://renglon.com.ar/percepciones/';   // always the public site, also from a preview or the test copy
  const T = (type, data) => { try { window.RenglonTelemetry && window.RenglonTelemetry.send(type, data); } catch (e) {} };
  const pesos = v => '$ ' + Math.round(v).toLocaleString('es-AR', { maximumFractionDigits: 0 });
  let cur = null, png = null, pngKey = '';

  function message(c, src) {
    return `Me cobraron ${pesos(c.neto)} de percepciones del dólar tarjeta${c.year ? ' en ' + c.year : ''}, y se pueden pedir de vuelta a ARCA. ` +
      `Fijate cuánto te cobraron a vos con Renglón, gratis y sin subir tus resúmenes: ${SITE}?utm_source=${src}`;
  }

  // ---- the image: 1200 x 630, drawn here with the site's own fonts ----
  function fit(ctx, text, font, size, max) {
    let s = size; ctx.font = font.replace('{s}', s);
    while (ctx.measureText(text).width > max && s > 20) { s -= 4; ctx.font = font.replace('{s}', s); }
    return s;
  }
  async function draw(c) {
    try { await Promise.all(['600 120px "Source Serif 4"', '400 36px "IBM Plex Sans"', '600 36px "IBM Plex Sans"'].map(f => document.fonts.load(f))); } catch (e) {}
    const W = 1200, H = 630, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d'), L = 80, serif = '600 {s}px "Source Serif 4", Georgia, serif', sans = '{w} {s}px "IBM Plex Sans", system-ui, sans-serif';
    x.fillStyle = '#102a43'; x.fillRect(0, 0, W, H);
    x.fillStyle = '#a3803e'; x.fillRect(0, H - 14, W, 14);
    x.textBaseline = 'alphabetic';
    x.fillStyle = '#ffffff'; x.font = serif.replace('{s}', 44); x.fillText('Renglón', L, 104);
    x.fillStyle = 'rgba(255,255,255,.72)'; x.font = sans.replace('{w}', 400).replace('{s}', 26); x.textAlign = 'right'; x.fillText('renglon.com.ar', W - L, 104); x.textAlign = 'left';
    x.fillStyle = 'rgba(255,255,255,.86)'; x.font = sans.replace('{w}', 400).replace('{s}', 40); x.fillText('Me cobraron', L, 222);
    x.fillStyle = '#ffffff'; fit(x, pesos(c.neto), serif, 128, W - 2 * L); x.fillText(pesos(c.neto), L, 352);
    x.fillStyle = 'rgba(255,255,255,.86)'; const sub = `de percepciones del dólar tarjeta${c.year ? ' en ' + c.year : ''}`;
    fit(x, sub, sans.replace('{w}', 400), 40, W - 2 * L); x.fillText(sub, L, 418);
    x.fillStyle = '#e0c48a'; x.font = sans.replace('{w}', 600).replace('{s}', 30); x.fillText('Se pueden pedir de vuelta a ARCA.', L, 520);
    x.fillStyle = 'rgba(255,255,255,.86)'; x.font = sans.replace('{w}', 400).replace('{s}', 30);
    x.fillText('Sumá las tuyas gratis en renglon.com.ar/percepciones', L, 566);
    return new Promise(res => cv.toBlob(b => res(b), 'image/png'));
  }
  async function prepare(c) {
    const key = c.neto + '|' + c.year;
    if (key === pngKey && png) return png;
    pngKey = key; png = null;
    const b = await draw(c);
    if (pngKey === key) png = b;
    return b;
  }

  const fileOf = b => new File([b], 'renglon-percepciones.png', { type: 'image/png' });
  let canFiles = false;
  try { canFiles = !!(navigator.canShare && navigator.canShare({ files: [new File([new Blob(['x'])], 'x.png', { type: 'image/png' })] })); } catch (e) {}
  if (imgBtn) imgBtn.textContent = canFiles ? 'Compartir como imagen' : 'Bajar la imagen para compartir';

  document.addEventListener('renglon:perc', e => {
    const d = e.detail || {};
    // only for the person's own statements (never the made-up sample) and when there is something to ask back
    const show = !!(d.neto > 0);   // DEMO BRANCH ONLY: also for the sample, for screenshots
    box.hidden = !show;
    if (!show) { cur = null; return; }
    cur = { neto: d.neto, year: d.years && d.years.length === 1 ? d.years[0] : '' };
    wa.href = 'https://wa.me/?text=' + encodeURIComponent(message(cur, 'whatsapp'));
    if (imgBtn) prepare(cur).then(b => { const r = new FileReader(); r.onload = () => { let i = document.getElementById('demoImg'); if (!i) { i = document.createElement('img'); i.id = 'demoImg'; i.alt = 'imagen para compartir'; i.style.cssText = 'display:block;width:600px;max-width:100%;margin:12px 0;border:1px solid #ccc'; box.appendChild(i); } i.src = r.result; }; r.readAsDataURL(b); }).catch(() => {});   // DEMO: show the image   // ready before the press, so sharing it keeps the tap's permission
  });

  wa.addEventListener('click', () => { if (cur) T('share', { format: 'whatsapp' }); });
  if (imgBtn) imgBtn.addEventListener('click', async () => {
    if (!cur) return;
    const b = png || await prepare(cur);
    if (!b) return;
    T('share', { format: 'image' });
    if (canFiles) {
      try { await navigator.share({ files: [fileOf(b)], text: message(cur, 'imagen') }); return; }
      catch (err) { if (err && err.name === 'AbortError') return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'renglon-percepciones.png';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  });
})();
