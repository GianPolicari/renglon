// What may leave the browser and what the server keeps: the worker's closed lists, the "Mandar el diseño" layout, the
// security headers, and the .xlsx writer. Everything runs offline against an in-memory stand-in for the D1 database.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { pagesOf } = require('./run.js');
const P = require('../public/resumen.js');
const X = require('../public/xlsx-lite.js');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };

// ---- a D1 stand-in: records every statement, answers counts with 0 ----
function mockDB() {
  const writes = [];
  const db = {
    writes,
    prepare(sql) {
      const st = { sql, args: [], bind(...a) { st.args = a; return st; },
        async run() { if (/^\s*(INSERT|DELETE|UPDATE)/i.test(sql)) writes.push({ sql, args: st.args }); return { meta: { changes: 1 } }; },
        async first() { return /COUNT\(/i.test(sql) ? { n: 0 } : null; },
        async all() { return { results: [] }; } };
      return st;
    },
    async batch(list) { for (const st of list) if (/^\s*(INSERT|DELETE|UPDATE)/i.test(st.sql)) writes.push({ sql: st.sql, args: st.args }); return []; },
  };
  return db;
}
const ENV = (over = {}) => Object.assign({ PROD_HOSTS: 'renglon.com.ar', ADMIN_HOST: 'admin.renglon.com.ar', DB: mockDB(), ADMIN_TOKEN: 'x'.repeat(32),
  ASSETS: { fetch: async () => new Response('<!doctype html><html><head></head><body>hola</body></html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }) } }, over);
const post = (url, body, headers = {}) => new Request(url, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
  headers: Object.assign({ 'Content-Type': 'application/json', Origin: new URL(url).origin }, headers) });
const inserted = env => env.DB.writes.filter(w => /^INSERT INTO rs_(events|layouts)/.test(w.sql));
const row = w => { const cols = w.sql.match(/\(([^)]*)\) VALUES/)[1].split(/\s*,\s*/); return Object.fromEntries(cols.map((c, i) => [c, w.args[i]])); };

// buildLayout() exactly as the page runs it, taken from app.js (it lives inside the page script)
const APP = read('public/app.js');
const layoutSrc = APP.slice(APP.indexOf('  const LAYOUT_KEYWORDS'), APP.indexOf('  function offerLayout'));
const { buildLayout, LAYOUT_VOCAB } = new Function('P', layoutSrc + '\nreturn { buildLayout, LAYOUT_VOCAB };')(P);

(async () => {
  const W = (await import(path.join(ROOT, 'src', 'worker.js'))).default;
  const call = (req, env) => W.fetch(req, env, { waitUntil() {} });
  const SITE = 'https://renglon.com.ar';

  console.log('\n== /api/event: only closed-list fields are stored');
  {
    const env = ENV();
    const r = await call(post(SITE + '/api/event', { type: 'convert', outcome: 'ok', broker: 'galicia', pages: 3, rows: 40,
      error: 'JUAN PEREZ 20-12345678-9', desc: 'TRANSFERENCIA A JUAN PEREZ', amount: 123456.78, cuit: '20123456789', name: 'Juan', ref_host: 'https://mail.example.com/inbox?id=1',
      utm: 'Juan Perez', version: 'x'.repeat(40), page: '/../../etc', fid: 'ABCDEF<script>' }), env);
    ok(r.status === 200, 'event accepted');
    const w = inserted(env);
    ok(w.length === 1, 'one row inserted');
    const v = row(w[0]);
    const all = JSON.stringify(w[0].args);
    ok(!/juan|perez|20-?12345678|123456|transferencia|etc|script/i.test(all), 'no name, CUIT, amount or description stored: ' + all);
    ok(v.broker === 'galicia' && v.outcome === 'ok' && v.pages === 3 && v.rows === 40, 'listed fields kept');
    ok(v.error === null && v.utm === null && v.ref_host === null && v.version === null && v.page === null && v.fid === null, 'fields outside their pattern dropped');
    ok(!('desc' in v) && !('amount' in v) && !('cuit' in v) && !('name' in v), 'unknown fields never reach the table');
  }
  // browser, version and system, and why a visit counts as automated (real User-Agents of each browser)
  {
    const H = { 'Accept-Language': 'es-AR,es;q=0.9', 'Sec-Fetch-Mode': 'cors' };
    const UAS = [
      ['Chrome on Windows', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'chrome', 131, 'windows'],
      ['Edge on Windows', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.86', 'edge', 131, 'windows'],
      ['Firefox on macOS', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.6; rv:133.0) Gecko/20100101 Firefox/133.0', 'firefox', 133, 'macos'],
      ['Safari on iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', 'safari', 18, 'ios'],
      ['Safari on Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15', 'safari', 18, 'macos'],
      ['Chrome on iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1', 'chrome_ios', 131, 'ios'],
      ['Chrome on Android', 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', 'chrome', 131, 'android'],
      ['Samsung Internet', 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36', 'samsung', 26, 'android'],
      ['Opera', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0', 'opera', 115, 'windows'],
      ['Instagram on iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101 (iPhone15,3; iOS 17_5; es_AR)', 'instagram', null, 'ios'],
      ['Facebook on Android', 'Mozilla/5.0 (Linux; Android 13; SM-A135M Build/TP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.39 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.38.109;]', 'facebook', null, 'android'],
      ['Android web view', 'Mozilla/5.0 (Linux; Android 13; SM-A135M Build/TP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.39 Mobile Safari/537.36', 'webview', 131, 'android'],
      ['Google app on iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/343.0.695551749 Mobile/15E148 Safari/604.1', 'gsa', 343, 'ios'],
      ['Chromebook', 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'chrome', 131, 'chromeos'],
    ];
    let good = 0;
    for (const [label, ua, browser, ver, os] of UAS) {
      const env = ENV();
      await call(post(SITE + '/api/event', { type: 'view' }, Object.assign({ 'User-Agent': ua }, H)), env);
      const v = row(inserted(env)[0]);
      if (v.browser === browser && v.browser_ver === ver && v.os === os && v.bot === null) good++;
      else ok(false, `${label}: ${v.browser} ${v.browser_ver} ${v.os} bot=${v.bot}`);
    }
    ok(good === UAS.length, `${good} of ${UAS.length} browsers told apart (in-app ones too), none counted as a bot`);
    const CHROME = UAS[0][1];
    const reason = async (body, headers) => { const env = ENV(); await call(post(SITE + '/api/event', Object.assign({ type: 'view' }, body), headers), env); return row(inserted(env)[0]); };
    ok((await reason({ br: 1 }, Object.assign({ 'User-Agent': CHROME }, H))).browser === 'brave', 'Brave, which says Chrome, is told apart by the page');
    ok((await reason({ wd: 1 }, Object.assign({ 'User-Agent': CHROME }, H))).bot === 'auto', 'remote-controlled browser: auto');
    ok((await reason({}, Object.assign({ 'User-Agent': CHROME.replace('Chrome/', 'HeadlessChrome/') }, H))).bot === 'ua', 'HeadlessChrome in the User-Agent: ua');
    const hl = await reason({ sig: 9 }, Object.assign({ 'User-Agent': CHROME }, H));
    ok(hl.bot === 'headless' && hl.sig === 9, 'signs seen by the page (no languages, no window.chrome): headless, and the signs are kept');
    ok((await reason({}, { 'User-Agent': CHROME, 'Sec-Fetch-Mode': 'cors' })).bot === 'hdr', 'no Accept-Language: hdr');
    ok((await reason({}, { 'User-Agent': CHROME, 'Accept-Language': 'es' })).bot === 'hdr', 'Chrome 131 without Sec-Fetch-Mode (a script, not the page): hdr');
    ok((await reason({}, { 'User-Agent': UAS[5][1], 'Accept-Language': 'es' })).bot === null, 'Chrome on iPhone without Sec-Fetch-Mode is not flagged (WebKit)');
    ok((await reason({ sig: 999 }, Object.assign({ 'User-Agent': CHROME }, H))).sig === null, 'signs outside their range are not stored');
    ok((await reason({ type: 'engage' }, Object.assign({ 'User-Agent': CHROME }, H))).type === 'engage', 'engage events are kept');
  }
  for (const [label, headers, status] of [['no Origin', { Origin: '' }, 403], ['opaque Origin "null"', { Origin: 'null' }, 403], ['malformed Origin', { Origin: 'not a url' }, 403],
    ['another site', { Origin: 'https://evil.example' }, 403], ['form post', { 'Content-Type': 'text/plain' }, 415]]) {
    const env = ENV(), h = Object.assign({}, headers); if (h.Origin === '') { delete h.Origin; }
    const req = post(SITE + '/api/event', { type: 'view' }, h); if (headers.Origin === '') req.headers.delete('Origin');
    const r = await call(req, env);
    ok(r.status === status && !inserted(env).length, `${label}: ${r.status}, nothing stored`);
  }
  {
    const env = ENV();
    const big = new ReadableStream({ start(c) { for (let i = 0; i < 64; i++) c.enqueue(new TextEncoder().encode('x'.repeat(1024))); c.close(); } });
    const r = await call(new Request(SITE + '/api/event', { method: 'POST', body: big, duplex: 'half', headers: { 'Content-Type': 'application/json', Origin: SITE } }), env);
    ok(r.status === 413, 'a body without Content-Length is cut at the limit: ' + r.status);
    for (const [body, st] of [['{"type":', 400], ['[1,2]', 400], ['{"type":"hack"}', 400], ['null', 400]]) {
      const r2 = await call(post(SITE + '/api/event', body), env);
      ok(r2.status === st, `bad body ${body}: ${r2.status}`);
    }
  }
  for (const [label, url, env] of [['test copy', 'https://test.renglon.com.ar', ENV()], ['preview URL', 'https://abc123-renglon.gian.workers.dev', ENV()],
    ['no PROD_HOSTS configured', SITE, ENV({ PROD_HOSTS: '' })]]) {
    const r = await call(post(url + '/api/event', { type: 'view' }), env);
    const j = await r.json();
    ok(r.status === 200 && j.stored === false && !env.DB.writes.length, `${label}: nothing written`);
  }
  {
    const env = ENV({ DB: undefined });
    const j = await (await call(post(SITE + '/api/event', { type: 'view' }), env)).json();
    ok(j.stored === false, 'no database binding (branch previews): answers stored:false');
  }

  console.log('\n== what the page sends is in the server\'s lists');
  const RS = read('public/resumen.js'), TEL = read('public/telemetry.js');
  const issuers = [...RS.slice(RS.indexOf('const ISSUERS'), RS.indexOf('function detectIssuer')).matchAll(/\['([a-z]+)',/g)].map(m => m[1]).concat(['unknown', 'percepciones']);
  const outcomes = [...new Set([...APP.matchAll(/new Stop\('([a-z_]+)'/g), ...APP.matchAll(/fail\('([a-z_]+)'/g)].map(m => m[1]).concat(['ok', 'mismatch', 'no_total', 'no_rows']))];
  const diagnoses = [...RS.slice(RS.indexOf('const diagnosis'), RS.indexOf('return { kind, rows')).matchAll(/'([a-z_]+)'/g)].map(m => m[1]);
  const refs = [...TEL.matchAll(/\['([a-z_]+)', \//g)].map(m => m[1]).concat(['direct', 'other']);
  const pages = [...new Set(execFileSync('grep', ['-rhoE', 'data-page="[^"]*"', path.join(ROOT, 'public'), '--include=*.html']).toString().match(/"[^"]*"/g).map(s => s.slice(1, -1)))];
  const env = ENV();
  const sent = [];
  for (const b of issuers) sent.push([{ type: 'convert', broker: b }, 'broker', b]);
  for (const o of outcomes) sent.push([{ type: 'convert', outcome: o }, 'outcome', o]);
  for (const d of diagnoses) sent.push([{ type: 'convert', error: d }, 'error', d]);
  for (const x of refs) sent.push([{ type: 'view', ref: x }, 'ref', x]);
  for (const p of pages) sent.push([{ type: 'view', page: p }, 'page', p]);
  for (const f of ['xlsx', 'csv', 'whatsapp', 'image']) sent.push([{ type: 'download', format: f }, 'format', f]);
  for (const [body, col, want] of sent) {
    const before = inserted(env).length;
    await call(post(SITE + '/api/event', body), env);
    const w = inserted(env);
    if (w.length !== before + 1 || row(w[w.length - 1])[col] !== want) ok(false, `${col} "${want}" is lost by the server`);
  }
  ok(true, `${issuers.length} issuers, ${outcomes.length} outcomes, ${diagnoses.length} diagnoses, ${refs.length} referrers and ${pages.length} pages all kept`);

  console.log('\n== /api/layout ("Mandar el diseño")');
  const files = fs.readdirSync(path.join(__dirname, 'layouts')).filter(f => f.endsWith('.pdf') && !f.endsWith('_chars.pdf')).map(f => path.join(__dirname, 'layouts', f))
    .concat(fs.readdirSync(path.join(ROOT, 'public', 'samples')).map(f => path.join(ROOT, 'public', 'samples', f)));
  let accepted = 0;
  for (const f of files) {
    const pagesRead = await pagesOf(f);
    const layout = buildLayout(pagesRead);
    // nothing of the statement's own words or numbers: every word kept is from the fixed vocabulary, every digit is 9
    const words = new Set(pagesRead.flat().map(i => i.str).join(' ').split(/\s+/).filter(w => w.length > 3 && /[a-záéíóúñ]/i.test(w) && !LAYOUT_VOCAB.test(w.replace(/^[(\[]+|[)\],.:;]+$/g, ''))));
    const leaked = layout.split(/[\s@]+/).filter(t => words.has(t));
    const digits = layout.replace(/@-?\d+/g, '').replace(/--- page \d+/g, '').match(/[0-8]/g);
    const envL = ENV();
    const r = await call(post(SITE + '/api/layout', { broker: 'unknown', outcome: 'no_rows', pages: 1, version: '0.6.0', layout }), envL);
    const stored = inserted(envL).length === 1;
    if (stored) accepted++;
    if (leaked.length || digits || !stored) ok(false, `${path.basename(f)}: status ${r.status}${leaked.length ? ', words of the statement: ' + leaked.slice(0, 5).join(' ') : ''}${digits ? ', digits other than 9' : ''}`);
  }
  ok(accepted === files.length, `${accepted} of ${files.length} statement layouts accepted, none with the statement's words or numbers`);
  for (const [label, layout, st] of [['two digits', 'H Saldo@10 12345@40', 400], ['an account number', 'R T@1 0123-4567/8@20', 400], ['a non-Latin letter', 'H Saldo@10 Ж@20', 400],
    ['a position left of the page', 'R D@-12 M@40', 200], ['accents of heading words', 'H Descripción@10 Débito@50 Crédito@90 Nº@120 PERÍODO@150', 200]]) {
    const envL = ENV();
    const r = await call(post(SITE + '/api/layout', { layout }), envL);
    ok(r.status === st, `${label}: ${r.status}`);
  }
  // only what buildLayout() can make: any other text (a link, a message, markup) is refused before it reaches the database
  for (const [label, layout] of [['markup', '<script>'], ['a word outside the list', 'H Saldo@10 hola@40'], ['free text', 'visitá mi sitio'],
    ['a word in a row', 'R D@10 casa@40'], ['a line cut at 400 that ends in another word', 'H ' + 'Saldo@100 '.repeat(39) + 'spamspam']]) {
    const envL = ENV();
    const r = await call(post(SITE + '/api/layout', { layout }), envL);
    ok(r.status === 400 && !inserted(envL).length, `${label}: refused (${r.status})`);
  }
  {
    const envL = ENV();
    const r = await call(post(SITE + '/api/layout', { layout: 'H ' + 'Saldo@100 '.repeat(38) + 'Descripción@120 Dé' }), envL);
    ok(r.status === 200, `a line cut at 400 in the middle of a heading word is accepted (${r.status})`);
  }
  {
    const wv = read('src/worker.js').match(/const LAYOUT_VOCAB = (\/.*\/i);/)[1];
    ok(wv === String(LAYOUT_VOCAB), 'the worker and the page keep the same heading words');
  }
  {
    const envL = ENV();
    const r = await call(post('https://test.renglon.com.ar/api/layout', { layout: 'H Saldo@10' }), envL);
    ok(r.status === 200 && !envL.DB.writes.length, 'test copy: layout not stored');
  }

  console.log('\n== admin');
  {
    const A = 'https://admin.renglon.com.ar';
    const auth = { Authorization: 'Bearer ' + 'x'.repeat(32) };
    ok((await call(new Request(A + '/api/admin/feed'), ENV())).status === 401, 'no key: 401');
    ok((await call(new Request(A + '/api/admin/feed', { headers: { Authorization: 'Bearer ' + 'y'.repeat(32) } }), ENV())).status === 401, 'wrong key: 401');
    ok((await call(new Request(A + '/api/admin/feed', { headers: auth }), ENV({ ADMIN_TOKEN: 'short' }))).status === 503, 'a short ADMIN_TOKEN is refused');
    ok((await call(new Request(A + '/api/admin/feed?since=1%20OR%201=1', { headers: auth }), ENV())).status === 200, 'feed with key: 200');
    const envT = ENV();
    const r = await call(post('https://test.renglon.com.ar/api/admin/aicheck', { engine: 'claude', result: 'named' }, auth), envT);
    ok(r.status === 403 && !envT.DB.writes.length, 'admin writes refused on the test copy: ' + r.status);
    const envA = ENV();
    const r2 = await call(post(A + '/api/admin/aicheck', { engine: 'claude', result: 'named', note: 'ok' }, auth), envA);
    ok(r2.status === 200 && envA.DB.writes.length === 1, 'admin write on the admin host');
  }

  console.log('\n== security headers: the pages the worker serves get the same policy as the static files');
  {
    const block = read('public/_headers').split(/\n(?=\S)/).find(b => b.startsWith('/*\n'));
    const want = Object.fromEntries(block.split('\n').slice(1).filter(l => /^\s+\S/.test(l)).map(l => { const i = l.indexOf(':'); return [l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()]; }));
    for (const [label, url, extra] of [['home', SITE + '/', {}], ['admin panel', 'https://admin.renglon.com.ar/', { 'x-robots-tag': 'noindex, nofollow' }], ['robots.txt of the test copy', 'https://test.renglon.com.ar/robots.txt', {}]]) {
      const r = await call(new Request(url), ENV());
      const off = Object.entries(Object.assign({}, want, extra)).filter(([k, v]) => r.headers.get(k) !== v).map(([k]) => k);
      ok(!off.length, `${label}: ${off.length ? 'differs in ' + off.join(', ') : 'same headers'}`);
    }
    const csp = want['content-security-policy'];
    ok(/connect-src 'self'/.test(csp) && /default-src 'none'/.test(csp) && !/unsafe-(inline|eval)|wasm-unsafe-eval/.test(csp) && /frame-ancestors 'none'/.test(csp), 'page policy: no outside connections, no eval, no framing');
    const tess = read('public/_headers').split(/\n(?=\S)/).find(b => b.startsWith('/vendor/tesseract/*'));
    ok(/connect-src 'self'/.test(tess) && /'wasm-unsafe-eval'/.test(tess) && !/'unsafe-eval'|'unsafe-inline'/.test(tess), 'character recognition files: WebAssembly only, still no outside connections');
    ok((read('public/_headers').split('\n').filter(l => !l.startsWith('#')).join('\n').match(/wasm-unsafe-eval/g) || []).length === 1, "'wasm-unsafe-eval' appears only for /vendor/tesseract/*");
  }

  console.log('\n== the page loads PDF.js safely');
  ok((APP.match(/getDocument\(\{/g) || []).length === (APP.match(/isEvalSupported: false/g) || []).length, 'every getDocument call has isEvalSupported: false');
  ok(!/innerHTML\s*=[^;]*\b(desc|r\.ref|baseName|name)\b/.test(APP), 'statement text and file names never go into innerHTML');

  console.log('\n== .xlsx writer');
  {
    const book = X.buildBook([{ name: 'Movimientos', rows: [['Fecha', 'Descripción'], [{ date: '2026-01-31' }, 'A & B <script> "x" \u0001\u0008 fin'], ['=HYPERLINK("http://x")', { money: -1234.5 }]], filter: 'A1:B3', freeze: 1, headRow: 1 }]);
    const tmp = path.join(require('os').tmpdir(), 'renglon-test.xlsx'); fs.writeFileSync(tmp, book);
    let out = '';
    try {
      out = execFileSync('python3', ['-I', '-c', `import zipfile,sys,xml.dom.minidom as m
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
for n in z.namelist(): m.parseString(z.read(n))
s=z.read('xl/worksheets/sheet1.xml').decode()
print('formula' if '<f>' in s else 'noformula', 'escaped' if 'A &amp; B &lt;script&gt;' in s else 'raw')`, tmp]).toString().trim();
    } catch (e) { out = 'error ' + e.message.split('\n')[0]; }
    ok(out === 'noformula escaped', 'valid zip and XML, text escaped, a cell starting with = stays text: ' + out);
  }

  // the panel lives only on admin.renglon.com.ar: renglon.com.ar/admin sends you there and the public site serves no panel data
  {
    for (const u of ['https://renglon.com.ar/admin', 'https://renglon.com.ar/admin/']) {
      const r = await W.fetch(new Request(u), ENV(), { waitUntil() {} });
      ok(r.status === 301 && r.headers.get('Location') === 'https://admin.renglon.com.ar/', u + ' redirects to the admin host');
    }
    const auth = { Authorization: 'Bearer ' + 'x'.repeat(32) };
    const envP = ENV();
    const w = await W.fetch(post('https://renglon.com.ar/api/admin/aicheck', { engine: 'claude', result: 'named' }, auth), envP, { waitUntil() {} });
    ok(w.status === 403 && envP.DB.writes.length === 0, 'no admin write through the public site');
    ok((await W.fetch(new Request('https://renglon.com.ar/api/admin/feed', { headers: auth }), ENV(), { waitUntil() {} })).status === 403, 'no admin data through the public site');
    ok((await W.fetch(new Request('https://test.renglon.com.ar/api/admin/feed', { headers: auth }), ENV(), { waitUntil() {} })).status === 403, 'no admin data through the test copy');
    ok(/^Disallow: \/admin$/m.test(read('public/robots.txt')), 'robots.txt keeps /admin out of search engines');
  }
  console.log('\n== IndexNow and the daily scan');
  {
    const V = await import(path.join(ROOT, 'src', 'visibility.js'));
    const realFetch = global.fetch, asked = [];
    // the shared endpoint refuses (as it did every day), Bing accepts
    global.fetch = async (u, o) => { const url = String(u); asked.push(url); return new Response('', { status: url.includes('bing.com') ? 202 : 429 }); };
    const env = ENV({ ASSETS: { fetch: async () => new Response('<urlset><url><loc>https://renglon.com.ar/</loc></url><url><loc>https://renglon.com.ar/percepciones/</loc></url></urlset>') } });
    const st = await V.pingIndexNow(env, true);
    ok(st.http === 202 && st.engine === 'bing' && asked.length === 1, `IndexNow goes to Bing first and stops when it accepts (${JSON.stringify(st.tried)})`);
    asked.length = 0;
    global.fetch = async u => { const url = String(u); asked.push(url); return new Response('', { status: url.includes('yandex') ? 200 : 429 }); };
    const st2 = await V.pingIndexNow(env, true);
    ok(st2.http === 200 && st2.engine === 'yandex' && asked.length === 2, 'when Bing refuses, Yandex is asked');
    // the scan deletes crawler visits and mentions older than 24 months
    global.fetch = async () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    const env3 = ENV();
    const scan = await V.scanMentions(env3);
    ok(!('reddit' in scan.sources), 'Reddit, which refuses cloud servers, is not asked');
    ok(env3.DB.writes.some(w => /DELETE FROM rs_crawl WHERE ts < \?/.test(w.sql)) && env3.DB.writes.some(w => /DELETE FROM rs_mentions WHERE first_seen < \?/.test(w.sql)), 'the daily scan deletes crawler visits and mentions older than 24 months');
    global.fetch = realFetch;
  }

  console.log('\n== "Avisame": only which tool, from a closed list');
  {
    const e1 = ENV(); await call(post(SITE + '/api/event', { type: 'notify', tool: 'siradig' }), e1);
    ok(inserted(e1).length === 1 && row(inserted(e1)[0]).tool === 'siradig', 'a notify for SiRADIG is stored with its tool');
    const e2 = ENV(); await call(post(SITE + '/api/event', { type: 'notify', tool: 'alguien@mail.com' }), e2);
    ok(row(inserted(e2)[0]).tool === null, 'anything else in tool is dropped');
    const e3 = ENV(); await call(post(SITE + '/api/event', { type: 'view', tool: 'siradig' }), e3);
    ok(row(inserted(e3)[0]).tool === null, 'tool is kept only on notify events');
    const pages = ['index.html', 'siradig/index.html'].map(f => read('public/' + f)).join('');
    ok([...pages.matchAll(/data-notify="([^"]+)"/g)].every(m => ['siradig', 'monotributo'].includes(m[1])) && /data-notify="siradig"/.test(pages) && /data-notify="monotributo"/.test(pages), 'the pages send only tools the server takes');
  }

  console.log('\n== daily caps: one counter row, never a count of the day\'s rows');
  {
    // a D1 stand-in whose daily counter answers n; every statement is recorded
    const capped = n => { const db = mockDB(), seen = []; const prep = db.prepare.bind(db);
      db.prepare = sql => { seen.push(sql); const st = prep(sql); if (/INTO rs_daily/.test(sql)) st.first = async () => ({ n }); return st; }; db.seen = seen; return db; };
    const ev = { type: 'view', page: '/' };
    const under = ENV({ DB: capped(1) });
    await call(post(SITE + '/api/event', ev), under);
    ok(inserted(under).length === 1, 'an event under the cap is stored');
    ok(!under.DB.seen.some(s => /COUNT\(/i.test(s)), 'storing an event does not count the day\'s rows (that read every row of the day each time)');
    ok(under.DB.seen.some(s => /INSERT INTO rs_daily .*ON CONFLICT .*RETURNING n/.test(s)), 'it adds one to the day\'s counter instead');
    const over = ENV({ DB: capped(1e9) });
    const r = await (await call(post(SITE + '/api/event', ev), over)).json();
    ok(inserted(over).length === 0 && r.stored === false, 'past the cap nothing is stored');
    const lay = ENV({ DB: capped(1e9) });
    await call(post(SITE + '/api/layout', { layout: 'H Fecha@40 Saldo@500\nR D@40 M@500' }), lay);
    ok(inserted(lay).length === 0, 'past the layouts cap no layout is stored');
  }

  console.log(fails ? `\n${fails} FAILED` : '\nall passed');
  process.exit(fails ? 1 : 0);
})();
