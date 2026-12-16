// Edge worker for the bank statement converter (Renglón, renglon.com.ar).
// Shares the D1 database with Cleanbasis but uses its own tables (rs_*).
// - Static files come from public/ (assets binding). This script runs for /api/*, the home page,
//   /admin* and /robots.txt (assets.run_worker_first), to tell three hostnames apart:
//     PROD_HOSTS  the public site; counts usage. /admin also opens the panel here (noindex, not cached).
//     ADMIN_HOST  the usage monitor at its root.
//     any other   test copy (test.renglon.com.ar, preview URLs): same site, stores nothing, not indexed.
// - POST /api/event      anonymous usage rs_events (no IP, no file content, no amounts).
// - GET  /api/admin/*    dashboard data, requires the ADMIN_TOKEN secret (a few POSTs for the visibility section).
// - scheduled (daily)    mentions scan and IndexNow notice, see visibility.js.

import { underDailyCap, dailyCleanup } from './daily.js';
import { logCrawl, scanMentions, pingIndexNow, adminVisibility, adminVisibilityPost, VIS_REF_SOURCES } from './visibility.js';

const MAX_BODY = 2048;                 // bytes per event
// hard stop inside the D1 free plan, shared with Cleanbasis: each event writes about 5 rows (its row, 3 index entries,
// the day's counter) of the 100,000 a day the plan allows
const DAILY_EVENT_CAP = 15000;
const TYPES = new Set(['view', 'select', 'convert', 'download', 'feedback', 'jserror', 'share', 'engage', 'notify']);   // engage: first tap, click, key or scroll of a page view; notify: "Avisame" on a tool that is not out yet
const NOTIFY_TOOLS = new Set(['siradig', 'monotributo']);
const OUTCOMES = new Set(['ok', 'mismatch', 'no_total', 'no_rows', 'no_text', 'error', 'password', 'too_large', 'too_many_pages', 'timeout', 'not_pdf', 'too_much_text', 'ocr_load']);
// kind of statement: bank account or credit card
const SOFTWARE = new Set(['cuenta', 'tarjeta', 'other']);
// issuer detected in the PDF (column name kept as 'broker' to share the admin panel code)
const BROKERS = new Set(['galicia', 'santander', 'nacion', 'provincia', 'bbva', 'macro', 'ciudad', 'icbc', 'supervielle', 'patagonia', 'credicoop', 'hsbc', 'bancor', 'santafe', 'hipotecario', 'comafi', 'columbia', 'brubank', 'arq', 'uala', 'mercadopago', 'naranjax', 'amex', 'visa', 'mastercard', 'cabal', 'sample', 'percepciones', 'unknown']);
const FORMATS = new Set(['xlsx', 'csv', 'whatsapp', 'image']);   // download formats, and how a result was shared (share)
const PAGES = new Set(['/', '/admin', '/preguntas', '/privacidad', '/terminos', '/acerca', '/404', '/percepciones', '/percepciones/devolucion', '/siradig']);
const REF_SOURCES = new Set(['direct', 'google', 'bing', 'duckduckgo', 'reddit', 'facebook', 'instagram', 'linkedin', 'x', 'youtube', 'whatsapp', 'chatgpt', 'perplexity', 'email', 'other', ...VIS_REF_SOURCES]);
const DEVICES = new Set(['desktop', 'mobile', 'tablet']);
const FEEDBACK = new Set(['totals_match', 'totals_differ']);
// columns added after the first release; created on the fly if missing
const EXTRA_COLUMNS = { sid: 'TEXT', fid: 'TEXT', ref: 'TEXT', utm: 'TEXT', device: 'TEXT', flagged: 'INTEGER', repeat_visit: 'INTEGER', feedback: 'TEXT', owner: 'INTEGER', bot: 'TEXT', ref_host: 'TEXT', browser: 'TEXT', browser_ver: 'INTEGER', os: 'TEXT', sig: 'INTEGER', tool: 'TEXT' };

const SCHEMA = `CREATE TABLE IF NOT EXISTS rs_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  type TEXT NOT NULL,
  page TEXT,
  country TEXT,
  outcome TEXT,
  error TEXT,
  software TEXT,
  broker TEXT,
  pages INTEGER,
  rows INTEGER,
  sections INTEGER,
  sections_ok INTEGER,
  ms INTEGER,
  size_kb INTEGER,
  format TEXT,
  version TEXT,
  ua TEXT
);
CREATE INDEX IF NOT EXISTS rs_events_ts ON rs_events(ts);`;

const LAYOUT_SCHEMA = `CREATE TABLE IF NOT EXISTS rs_layouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, country TEXT, broker TEXT, outcome TEXT, pages INTEGER, version TEXT, layout TEXT NOT NULL
)`;
const MAX_LAYOUT = 16384;
const LAYOUT_CHARS = /^[\x20-\x7E\n–—áéíóúüñÁÉÍÓÚÜÑº°ª]*$/;
const DAILY_LAYOUT_CAP = 300;
// The heading words buildLayout() keeps (app.js LAYOUT_VOCAB; test/worker.js checks the two are the same). Every other word
// becomes T, so a layout carrying any other word did not come from the page and is refused.
const LAYOUT_VOCAB = /^(fecha|fec|concepto|descripci[oó]n|detalle|de|del|la|el|movimientos?|referencia|ref|comprobante|nro|n[º°]|d[eé]bitos?|cr[eé]ditos?|debe|haber|saldos?|importes?|monto|pesos|d[oó]lares|u\$s|usd|\$|cuotas?|total|totales|anterior|actual|final|inicial|pago|m[ií]nimo|consumos|transacci[oó]n|operaci[oó]n|cierre|vencimiento|per[ií]odo|al|en|su)$/i;
// every word LAYOUT_VOCAB takes, spelled out: a line cut at 400 characters may end in the first letters of one
const VOCAB_WORDS = ['fecha', 'fec', 'concepto', 'descripción', 'descripcion', 'detalle', 'de', 'del', 'la', 'el', 'movimiento', 'movimientos', 'referencia', 'ref',
  'comprobante', 'nro', 'nº', 'n°', 'débito', 'débitos', 'debito', 'debitos', 'crédito', 'créditos', 'credito', 'creditos', 'debe', 'haber', 'saldo', 'saldos',
  'importe', 'importes', 'monto', 'pesos', 'dólares', 'dolares', 'u$s', 'usd', '$', 'cuota', 'cuotas', 'total', 'totales', 'anterior', 'actual', 'final',
  'inicial', 'pago', 'mínimo', 'minimo', 'consumos', 'transacción', 'transaccion', 'operación', 'operacion', 'cierre', 'vencimiento', 'período', 'periodo', 'al', 'en', 'su'];
const MASKED = /^[9$,.()\-–—\/]+$/;      // a number with every digit turned into 9
const ROW_TYPE = /^(D|M|N|T|[$\-–—*]{1,2})$/;
const headingWord = w => w === 'T' || MASKED.test(w) || LAYOUT_VOCAB.test(w.replace(/^[(\[]+|[)\],.:;]+$/g, '').replace(/9/g, ''));
// 'H Fecha@40 T@90', 'R D@40 M@300', '--- page 2'. Anything else, or any other word, did not come from buildLayout().
function layoutOk(layout) {
  for (const line of layout.split('\n')) {
    if (/^--- page \d{1,2}$/.test(line)) continue;
    const kind = line.slice(0, 2);
    if (kind !== 'H ' && kind !== 'R ') return false;
    const toks = line.slice(2).split(' ');
    for (let i = 0; i < toks.length; i++) {
      const m = toks[i].match(/^(.+)@(-?\d+)$/);
      if (m && (kind === 'R ' ? ROW_TYPE.test(m[1]) : headingWord(m[1]))) continue;
      // the last token of a line cut at 400 characters: only the start of a token buildLayout() makes
      if (line.length >= 400 && i === toks.length - 1) {
        const w = toks[i].replace(/@-?\d*$/, '');
        if (kind === 'R ' ? /^(D|M|N|T|[$\-–—*]{0,2})$/.test(w) : (headingWord(w) || /^[(\[]*$/.test(w) || VOCAB_WORDS.some(v => v.startsWith(w.replace(/^[(\[]+/, '').toLowerCase())))) continue;
      }
      return false;
    }
  }
  return true;
}

const EXT_VIEW = 'CREATE VIEW rs_ext AS SELECT * FROM rs_events WHERE COALESCE(owner, 0) = 0 AND bot IS NULL';

let schemaReady = false;
async function ensureSchema(db) {
  if (schemaReady) return;
  const stmts = SCHEMA.split(';').map(x => x.trim()).filter(Boolean).map(x => db.prepare(x));
  await db.batch(stmts);
  const { results } = await db.prepare('PRAGMA table_info(rs_events)').all();
  const have = new Set(results.map(r => r.name));
  const add = Object.entries(EXTRA_COLUMNS).filter(([c]) => !have.has(c)).map(([c, t]) => db.prepare(`ALTER TABLE rs_events ADD COLUMN ${c} ${t}`));
  if (add.length) await db.batch(add);
  // statistics ignore the owner's own visits and automated ones; the live feed and file list still show them, labelled.
  // The view is rebuilt when its definition changes (it predates the bot column).
  const view = await db.prepare("SELECT sql FROM sqlite_master WHERE type='view' AND name='rs_ext'").first();
  if (!view || view.sql !== EXT_VIEW) await db.batch([db.prepare('DROP VIEW IF EXISTS rs_ext'), db.prepare(EXT_VIEW)]);
  await db.batch([db.prepare('CREATE INDEX IF NOT EXISTS rs_events_fid ON rs_events(fid)'), db.prepare('CREATE INDEX IF NOT EXISTS rs_events_sid ON rs_events(sid)'), db.prepare(LAYOUT_SCHEMA)]);
  schemaReady = true;
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};

// _headers is not applied to responses that pass through this script, so the page policy is repeated here.
const PAGE_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self'; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; upgrade-insecure-requests",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

// The page's own origin only. A missing, opaque ("null") or malformed Origin is refused, never an exception.
function sameOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
}

// Reads at most max bytes of the body: a request without Content-Length (chunked) cannot make the worker buffer more.
// Returns null when the body is larger.
async function readCapped(request, max) {
  if (Number(request.headers.get('Content-Length') || 0) > max) return null;
  if (!request.body) return '';
  const reader = request.body.getReader(), parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { try { await reader.cancel(); } catch {} return null; }
    parts.push(value);
  }
  const all = new Uint8Array(size); let o = 0;
  for (const p of parts) { all.set(p, o); o += p.byteLength; }
  return new TextDecoder().decode(all);
}

// Only the public site stores anything. Without PROD_HOSTS configured nothing is stored (fail closed), so a copy
// deployed with a missing variable can never write to the real statistics.
function isProdHost(request, env) {
  return hostList(env.PROD_HOSTS).includes(new URL(request.url).hostname.toLowerCase());
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...SECURITY_HEADERS } });
}

const int = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max) ? v : null;
const pick = (v, set) => (typeof v === 'string' && set.has(v)) ? v : null;
const code = v => (typeof v === 'string' && /^[a-z0-9_]{1,40}$/.test(v)) ? v : null;
const rid = v => (typeof v === 'string' && /^[a-z0-9]{8,16}$/.test(v)) ? v : null;

function browserFamily(ua) {
  if (!ua) return 'unknown';
  if (/Edg\//.test(ua)) return 'edge';
  if (/Firefox\//.test(ua)) return 'firefox';
  if (/Chrome\//.test(ua)) return 'chrome';
  if (/Safari\//.test(ua)) return 'safari';
  if (/bot|crawl|spider/i.test(ua)) return 'bot';
  return 'other';
}

// Browser, its major version and the operating system, from the User-Agent (kept as these three words, never the string).
// In-app browsers (Instagram, Facebook, TikTok…) and the iPhone versions of Chrome, Firefox and Edge are told apart from
// the browsers they are built on. Order matters: most of them also say "Chrome" or "Safari".
const BROWSERS = [
  ['instagram', /Instagram/], ['facebook', /FBAN|FBAV|FB_IAB/], ['tiktok', /musical_ly|TikTok|BytedanceWebview/i], ['linkedin', /LinkedInApp/],
  ['whatsapp', /WhatsApp/], ['telegram', /Telegram/], ['gsa', /\bGSA\/(\d+)/], ['chrome_ios', /CriOS\/(\d+)/], ['firefox_ios', /FxiOS\/(\d+)/], ['edge_ios', /EdgiOS\/(\d+)/],
  ['opera', /OPR\/(\d+)|Opera\/(\d+)/], ['samsung', /SamsungBrowser\/(\d+)/], ['yandex', /YaBrowser\/(\d+)/], ['vivaldi', /Vivaldi\/(\d+)/],
  ['edge', /Edg(?:e|A)?\/(\d+)/], ['firefox', /Firefox\/(\d+)/], ['webview', /; wv\).*Chrome\/(\d+)/], ['chrome', /(?:Headless)?Chrome\/(\d+)/], ['safari', /Version\/(\d+)[.\d]* (?:Mobile\/\S+ )?Safari\//],
];
const OSES = [['ios', /iPhone|iPad|iPod/], ['android', /Android/], ['chromeos', /CrOS/], ['windows', /Windows/], ['macos', /Mac OS X|Macintosh/], ['linux', /Linux|X11/]];
function parseUA(ua) {
  if (!ua) return { browser: 'unknown', ver: null, os: 'unknown' };
  let browser = 'other', ver = null;
  for (const [name, re] of BROWSERS) { const m = ua.match(re); if (m) { browser = name; const v = m.slice(1).find(Boolean); ver = v ? Math.min(Number(v), 999) : null; break; } }
  if (browser === 'other' && /bot|crawl|spider/i.test(ua)) browser = 'bot';
  const os = (OSES.find(([, re]) => re.test(ua)) || ['other'])[0];
  return { browser, ver, os };
}

// Why a visit looks automated, or null for a person. Only events sent by the page's own script reach here,
// so these are programs that run JavaScript: crawlers, link previewers, uptime and security scanners.
//   'auto'   the browser says it is remote-controlled (navigator.webdriver: Puppeteer, Playwright, Selenium)
//   'ua'     the User-Agent names a crawler, a headless browser or an HTTP library
//   'dc'     the connection comes from a cloud or hosting network, where people do not browse from
// Cloudflare, Akamai and Fastly are left out of 'dc' on purpose: iCloud Private Relay sends real Safari users through them.
// Facebook / Meta Platforms: the link checks Meta runs from its own network seconds after a post (two from the US and Sweden
// landed on /404 on 15/12); people in the Facebook app browse from their own provider.
const BOT_UA = /bot\b|bot\/|crawl|spider|slurp|scan|headless|lighthouse|pagespeed|gtmetrix|pingdom|uptime|facebookexternalhit|embedly|curl|wget|python|go-http|java\/|okhttp|axios|node-fetch|undici|scrapy|phantom|puppeteer|playwright|selenium/i;
const DATACENTER = /google|amazon|aws|microsoft|azure|digitalocean|ovh|hetzner|linode|akamai connected cloud|oracle|alibaba|tencent|huawei cloud|vultr|choopa|contabo|leaseweb|scaleway|m247|datacamp|cdn77|colocrossing|hostinger|ionos|hostroyale|psychz|quadranet|servers\.com|g-core|gcore|constant|online s\.a\.s|netcup|hostwinds|interserver|limestone|tzulo|censys|shodan|internet measurement|palo alto|stark industries|pfcloud|aeza|kamatera|ipxo|dataforseo|semrush|ahrefs|facebook|meta platforms/i;
//   'headless' the page itself saw signs of a scripted browser (sig, see telemetry.js): no languages, "HeadlessChrome"
//              among its brands, a Chrome without window.chrome, a screen of 0×0
//   'hdr'    the request lacks headers every current browser sends with fetch(): Accept-Language, or Sec-Fetch-Mode from
//            Chrome/Edge 80+, Firefox 90+ and Safari 17+ (a script calling the address directly)
//   'dc'     the connection comes from a cloud or hosting network, where people do not browse from
function botReason(request, e) {
  if (e.wd === 1) return 'auto';
  const ua = request.headers.get('User-Agent') || '';
  if (BOT_UA.test(ua)) return 'ua';
  if (Number.isInteger(e.sig) && e.sig > 0) return 'headless';
  const { browser, ver } = parseUA(ua);
  const fetchMeta = (browser === 'chrome' || browser === 'edge') ? ver >= 80 : browser === 'firefox' ? ver >= 90 : browser === 'safari' ? ver >= 17 : false;
  if (!request.headers.get('Accept-Language') || (fetchMeta && !request.headers.get('Sec-Fetch-Mode'))) return 'hdr';
  const org = (request.cf && request.cf.asOrganization) || '';
  if (DATACENTER.test(org)) return 'dc';
  return null;
}

// constant-time comparison for the admin token
function safeEqual(a, b) {
  const enc = new TextEncoder();
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

async function handleEvent(request, env) {
  if (request.method !== 'POST') return json({ error: 'method' }, 405);
  // same-origin only: the page itself is the only legitimate sender
  if (!sameOrigin(request)) return json({ error: 'origin' }, 403);
  if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) return json({ error: 'type' }, 415);
  if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY) return json({ error: 'size' }, 413);

  // per-IP rate limit (the IP is used only here, in memory, never stored)
  if (env.EVENT_LIMIT) {
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const { success } = await env.EVENT_LIMIT.limit({ key: ip });
    if (!success) return json({ error: 'rate' }, 429);
  }

  const text = await readCapped(request, MAX_BODY);
  if (text == null) return json({ error: 'size' }, 413);
  let e;
  try { e = JSON.parse(text); } catch { return json({ error: 'json' }, 400); }
  if (!e || typeof e !== 'object' || Array.isArray(e)) return json({ error: 'shape' }, 400);
  const type = pick(e.type, TYPES);
  if (!type) return json({ error: 'event' }, 400);

  const db = env.DB;
  if (!db) return json({ ok: true, stored: false });
  // test/preview copies (other hostnames) never write to the real statistics
  if (!isProdHost(request, env)) return json({ ok: true, stored: false, reason: 'preview' });
  await ensureSchema(db);

  if (!(await underDailyCap(db, 'events', DAILY_EVENT_CAP))) return json({ ok: true, stored: false });

  const row = {
    ts: Date.now(),
    type,
    page: pick(e.page, PAGES) || (typeof e.page === 'string' && /^\/bancos(\/[a-z0-9-]{2,24})?$/.test(e.page) ? e.page : null),
    country: (request.cf && /^[A-Z]{2}$/.test(request.cf.country || '')) ? request.cf.country : 'XX',
    outcome: pick(e.outcome, OUTCOMES),
    error: code(e.error),
    software: pick(e.software, SOFTWARE),
    broker: pick(e.broker, BROKERS),
    pages: int(e.pages, 5000),
    rows: int(e.rows, 1000000),
    sections: int(e.sections, 20),
    sections_ok: int(e.sections_ok, 20),
    ms: int(e.ms, 600000),
    size_kb: int(e.size_kb, 1000000),
    format: pick(e.format, FORMATS),
    version: (typeof e.version === 'string' && /^[0-9a-z.\-]{1,16}$/.test(e.version)) ? e.version : null,
    ua: browserFamily(request.headers.get('User-Agent')),
    ...(({ browser, ver, os }) => ({ browser: e.br === 1 && browser === 'chrome' ? 'brave' : browser, browser_ver: ver, os }))(parseUA(request.headers.get('User-Agent'))),
    sig: int(e.sig, 255),
    tool: type === 'notify' ? pick(e.tool, NOTIFY_TOOLS) : null,
    sid: rid(e.sid),
    fid: rid(e.fid),
    ref: pick(e.ref, REF_SOURCES),
    utm: code(e.utm),
    device: pick(e.device, DEVICES),
    flagged: int(e.flagged, 1000000),
    repeat_visit: e.returning === 1 ? 1 : (e.returning === 0 ? 0 : null),
    feedback: pick(e.feedback, FEEDBACK),
    owner: e.owner === 1 ? 1 : 0,
    bot: botReason(request, e),
    // the site that had the link (domain only, never the full address)
    ref_host: (typeof e.ref_host === 'string' && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(e.ref_host) && e.ref_host.length <= 60) ? e.ref_host : null,
  };
  const cols = Object.keys(row);
  await db.prepare(`INSERT INTO rs_events (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).bind(...cols.map(c => row[c])).run();
  // retention (privacy policy): about 1 request in 200 deletes rs_events and rs_layouts older than 24 months
  if (Math.random() < 0.005) {
    const cutoff = Date.now() - 730 * 86400000;
    try { await db.batch([db.prepare('DELETE FROM rs_events WHERE ts < ?').bind(cutoff), db.prepare('DELETE FROM rs_layouts WHERE ts < ?').bind(cutoff), dailyCleanup(db, cutoff)]); } catch (err) { /* rs_layouts table may not exist yet */ }
  }
  return json({ ok: true });
}

// Layout of an unrecognized statement (headings with digits masked + value positions). See app.js buildLayout().
async function handleLayout(request, env) {
  if (request.method !== 'POST') return json({ error: 'method' }, 405);
  if (!sameOrigin(request)) return json({ error: 'origin' }, 403);
  if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) return json({ error: 'type' }, 415);
  if (Number(request.headers.get('Content-Length') || 0) > MAX_LAYOUT + 1024) return json({ error: 'size' }, 413);
  if (env.EVENT_LIMIT) {
    const { success } = await env.EVENT_LIMIT.limit({ key: 'layout:' + (request.headers.get('CF-Connecting-IP') || 'unknown') });
    if (!success) return json({ error: 'rate' }, 429);
  }
  const text = await readCapped(request, MAX_LAYOUT + 1024);
  if (text == null) return json({ error: 'size' }, 413);
  let e; try { e = JSON.parse(text); } catch { return json({ error: 'json' }, 400); }
  const layout = e && typeof e.layout === 'string' ? e.layout : '';
  // only the characters buildLayout() can produce (the heading words it keeps carry Spanish accents: Descripción,
  // Débito, Nº); anything else is rejected outright
  if (!layout || layout.length > MAX_LAYOUT || !LAYOUT_CHARS.test(layout)) return json({ error: 'layout' }, 400);
  if (!layoutOk(layout)) return json({ error: 'words' }, 400);
  if (/\d{2,}/.test(layout.replace(/@-?\d+/g, '').replace(/--- page \d+/g, '').replace(/9+/g, ''))) return json({ error: 'digits' }, 400);
  const db = env.DB; if (!db) return json({ ok: true, stored: false });
  if (!isProdHost(request, env)) return json({ ok: true, stored: false, reason: 'preview' });
  await ensureSchema(db);
  if (!(await underDailyCap(db, 'layouts', DAILY_LAYOUT_CAP))) return json({ ok: true, stored: false });
  await db.prepare('INSERT INTO rs_layouts (ts, country, broker, outcome, pages, version, layout) VALUES (?,?,?,?,?,?,?)').bind(
    Date.now(), (request.cf && /^[A-Z]{2}$/.test(request.cf.country || '')) ? request.cf.country : 'XX',
    pick(e.broker, BROKERS), pick(e.outcome, OUTCOMES), int(e.pages, 5000),
    (typeof e.version === 'string' && /^[0-9a-z.\-]{1,16}$/.test(e.version)) ? e.version : null, layout).run();
  return json({ ok: true });
}

const ADMIN_POST = new Set(['/api/admin/aicheck', '/api/admin/alerts', '/api/admin/scan']);
async function handleAdmin(request, env, path) {
  if (request.method !== 'GET' && !(request.method === 'POST' && ADMIN_POST.has(path))) return json({ error: 'method' }, 405);
  if (env.ADMIN_LIMIT) {
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const { success } = await env.ADMIN_LIMIT.limit({ key: ip });
    if (!success) return json({ error: 'rate' }, 429);
  }
  // the panel's data is served only to the admin host, where the panel lives
  if (!env.ADMIN_HOST || new URL(request.url).hostname.toLowerCase() !== String(env.ADMIN_HOST).toLowerCase()) return json({ error: 'host' }, 403);
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!env.ADMIN_TOKEN || env.ADMIN_TOKEN.length < 24) return json({ error: 'admin_token_not_configured' }, 503);
  if (!token || !safeEqual(token, env.ADMIN_TOKEN)) return json({ error: 'unauthorized' }, 401);
  const db = env.DB;
  if (!db) return json({ error: 'no_database' }, 503);
  await ensureSchema(db);

  if (request.method === 'POST') {
    if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) return json({ error: 'type' }, 415);
    const text = await readCapped(request, 2048);
    if (text == null) return json({ error: 'size' }, 413);
    let body; try { body = JSON.parse(text); } catch { return json({ error: 'json' }, 400); }
    const out = await adminVisibilityPost(db, env, path, body && typeof body === 'object' ? body : {});
    return out ? json(out, out.error ? 400 : 200) : json({ error: 'not_found' }, 404);
  }
  if (path === '/api/admin/visibility') return json(await adminVisibility(db));
  if (path === '/api/admin/feed') {
    const since = Number(new URL(request.url).searchParams.get('since') || 0);
    const { results } = await db.prepare('SELECT * FROM rs_events WHERE id > ? ORDER BY id DESC LIMIT 200').bind(Number.isFinite(since) ? since : 0).all();
    return json({ events: results });
  }
  if (path === '/api/admin/summary') {
    const now = Date.now();
    const q = async (sql, ...b) => (await db.prepare(sql).bind(...b).all()).results;
    const day = now - 86400000, week = now - 7 * 86400000;
    // conversions and downloads of the made-up samples (the demo buttons) are not counted as use: they always close
    const REAL = "COALESCE(broker,'')<>'sample'";
    const [totals] = await q(`SELECT
        SUM(type='view' AND ts>=?1) AS views_24h,
        SUM(type='convert' AND ${REAL} AND ts>=?1) AS conv_24h,
        SUM(type='convert' AND outcome='ok' AND ${REAL} AND ts>=?1) AS ok_24h,
        SUM(type='download' AND ${REAL} AND ts>=?1) AS dl_24h,
        SUM(type='view' AND ts>=?2) AS views_7d,
        SUM(type='convert' AND ${REAL} AND ts>=?2) AS conv_7d,
        SUM(type='convert' AND outcome='ok' AND ${REAL} AND ts>=?2) AS ok_7d,
        SUM(type='download' AND ${REAL} AND ts>=?2) AS dl_7d
      FROM rs_ext`, day, week);
    const countries = await q(`SELECT country, COUNT(*) AS n FROM rs_ext WHERE ts>=? GROUP BY country ORDER BY n DESC LIMIT 15`, week);
    const outcomes = await q(`SELECT outcome, COUNT(*) AS n FROM rs_ext WHERE type='convert' AND ${REAL} AND ts>=? GROUP BY outcome ORDER BY n DESC`, week);
    const errors = await q(`SELECT COALESCE(error, outcome) AS error, COUNT(*) AS n FROM rs_ext WHERE type='convert' AND outcome<>'ok' AND ts>=? GROUP BY 1 ORDER BY n DESC LIMIT 15`, week);
    const brokers = await q(`SELECT broker, COUNT(*) AS n, SUM(outcome='ok') AS ok FROM rs_ext WHERE type='convert' AND ts>=? GROUP BY broker ORDER BY n DESC`, week);
    const hourly = await q(`SELECT (ts/3600000)*3600000 AS hour, SUM(type='view') AS views, SUM(type='convert') AS conv FROM rs_ext WHERE ts>=? GROUP BY hour ORDER BY hour`, day);
    return json({ totals, countries, outcomes, errors, brokers, hourly });
  }
  if (path === '/api/admin/files') {
    const week = Date.now() - 7 * 86400000;
    const { results } = await db.prepare(`SELECT c.id, c.ts, c.country, c.broker, c.outcome, c.error, c.pages, c.rows, c.sections, c.sections_ok,
        c.flagged, c.ms, c.size_kb, c.ua, c.browser, c.browser_ver, c.os, c.device, c.software, c.owner, c.bot,
        (SELECT GROUP_CONCAT(DISTINCT d.format) FROM rs_events d WHERE d.type='download' AND d.fid=c.fid AND c.fid IS NOT NULL) AS downloads,
        (SELECT f.feedback FROM rs_events f WHERE f.type='feedback' AND f.fid=c.fid AND c.fid IS NOT NULL AND f.feedback LIKE 'totals%' ORDER BY f.id DESC LIMIT 1) AS totals_feedback
      FROM rs_events c WHERE c.type='convert' AND c.ts>=? ORDER BY c.id DESC LIMIT 300`).bind(week).all();
    return json({ files: results });
  }
  if (path === '/api/admin/layouts') {
    const { results } = await db.prepare('SELECT id, ts, country, broker, outcome, pages, version, layout FROM rs_layouts ORDER BY id DESC LIMIT 50').all();
    return json({ layouts: results });
  }
  if (path === '/api/admin/funnel') {
    const week = Date.now() - 7 * 86400000;
    const r = await db.prepare(`SELECT
        COUNT(DISTINCT CASE WHEN type='view' THEN sid END) AS visited,
        COUNT(DISTINCT CASE WHEN type='select' THEN sid END) AS selected,
        COUNT(DISTINCT CASE WHEN type='convert' AND outcome='ok' AND broker<>'sample' THEN sid END) AS converted,
        COUNT(DISTINCT CASE WHEN type='download' AND COALESCE(broker,'')<>'sample' THEN sid END) AS downloaded,
        COUNT(DISTINCT CASE WHEN type='feedback' AND feedback='totals_match' THEN sid END) AS imported,
        COUNT(DISTINCT CASE WHEN type='view' AND repeat_visit=1 THEN sid END) AS repeat_visits
      FROM rs_ext WHERE ts>=? AND sid IS NOT NULL`).bind(week).first();
    const refs = (await db.prepare(`SELECT COALESCE(ref,'unknown') AS ref, COUNT(DISTINCT sid) AS n FROM rs_ext WHERE type='view' AND ts>=? GROUP BY 1 ORDER BY n DESC LIMIT 12`).bind(week).all()).results;
    const devices = (await db.prepare(`SELECT COALESCE(device,'unknown') AS device, COUNT(DISTINCT sid) AS n FROM rs_ext WHERE type='view' AND ts>=? GROUP BY 1 ORDER BY n DESC`).bind(week).all()).results;
    const jserrors = (await db.prepare(`SELECT error, COUNT(*) AS n FROM rs_ext WHERE type='jserror' AND ts>=? GROUP BY error ORDER BY n DESC LIMIT 10`).bind(week).all()).results;
    // browsers and systems of people (owner and automated visits left out), one count per visit
    const browsers = (await db.prepare(`SELECT COALESCE(browser, ua, 'unknown') AS browser, COALESCE(os, 'unknown') AS os, COUNT(DISTINCT sid) AS n FROM rs_ext WHERE type='view' AND ts>=? GROUP BY 1, 2 ORDER BY n DESC LIMIT 20`).bind(week).all()).results;
    // automated visits by reason, from every event (rs_ext leaves them out), and how many visits of people did anything
    const bots = (await db.prepare(`SELECT bot, COUNT(DISTINCT sid) AS n FROM rs_events WHERE type='view' AND bot IS NOT NULL AND COALESCE(owner, 0) = 0 AND ts>=? GROUP BY bot ORDER BY n DESC`).bind(week).all()).results;
    const human = await db.prepare(`SELECT COUNT(DISTINCT CASE WHEN type='view' THEN sid END) AS visits,
        COUNT(DISTINCT CASE WHEN type IN ('engage', 'select', 'convert', 'download', 'share', 'feedback') THEN sid END) AS engaged FROM rs_ext WHERE ts>=? AND sid IS NOT NULL`).bind(week).first();
    // people who asked to be told when a tool comes out ("Avisame"), from the start
    const notify = (await db.prepare(`SELECT tool, COUNT(DISTINCT sid) AS n FROM rs_ext WHERE type='notify' AND tool IS NOT NULL GROUP BY tool ORDER BY n DESC`).all()).results;
    return json({ funnel: r, refs, devices, jserrors, browsers, bots, human, notify });
  }
  return json({ error: 'not_found' }, 404);
}

const hostList = v => String(v || '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean);

function withHeaders(res, extra = {}) {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries({ ...PAGE_HEADERS, ...extra })) out.headers.set(k, v);
  return out;
}

// Pages and robots.txt per hostname (see the header comment).
async function handlePage(request, env, url) {
  const host = url.hostname.toLowerCase();
  const admin = host === String(env.ADMIN_HOST || '').toLowerCase();
  const prod = hostList(env.PROD_HOSTS).includes(host);
  const isAdminPath = url.pathname === '/admin' || url.pathname.startsWith('/admin/');

  if (url.pathname === '/robots.txt') {
    if (prod) return withHeaders(await env.ASSETS.fetch(request));
    return withHeaders(new Response('User-agent: *\nDisallow: /\n', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }));
  }
  const private_ = { 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store' };
  if (admin) {
    if (url.pathname === '/') return withHeaders(await env.ASSETS.fetch(new Request(new URL('/admin/', url), request)), private_);
    if (isAdminPath) return withHeaders(await env.ASSETS.fetch(request), private_);
    return Response.redirect(new URL('/', url), 302);
  }
  if (prod) {
    // the panel lives only on the admin host (its key is kept by the browser per site, so never on the public site's, and the
    // admin host can sit behind Cloudflare Access); the owner's usual renglon.com.ar/admin is sent there
    if (isAdminPath) return env.ADMIN_HOST ? Response.redirect(`https://${env.ADMIN_HOST}/`, 301) : json({ error: 'not_found' }, 404);
    return withHeaders(await env.ASSETS.fetch(request));
  }
  // test copy: same files, a visible notice on the converter and kept out of search engines
  const res = withHeaders(await env.ASSETS.fetch(request), { 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store' });
  if (!(res.headers.get('Content-Type') || '').includes('text/html')) return res;
  res.headers.delete('ETag');
  return new HTMLRewriter()
    .on('head', { element: e => e.append('<meta name="robots" content="noindex,nofollow">', { html: true }) })
    .on('body', { element: e => e.prepend('<div class="envbar" role="note">Copia de prueba: lo que hagas acá no se guarda en las estadísticas.</div>', { html: true }) })
    .transform(res);
}

export default {
  // once a day (wrangler.jsonc triggers): look for mentions of the site and tell search engines about changed pages
  async scheduled(event, env, ctx) {
    // a failure of one job does not stop the other; both are logged (Workers Observability)
    ctx.waitUntil(Promise.allSettled([scanMentions(env), pingIndexNow(env)]).then(rs => rs.forEach((r, i) => {
      if (r.status === 'rejected') console.log('cron', i ? 'indexnow' : 'mentions', String((r.reason && r.reason.message) || r.reason).slice(0, 200));
    })));
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/api/event') return await handleEvent(request, env);
      if (url.pathname === '/api/layout') return await handleLayout(request, env);
      if (url.pathname.startsWith('/api/admin/')) return await handleAdmin(request, env, url.pathname);
      if (url.pathname.startsWith('/api/')) return json({ error: 'not_found' }, 404);
    } catch (err) {
      console.log('api error', err && err.message);
      return json({ error: 'server' }, 500);
    }
    if (url.pathname === '/' || url.pathname === '/robots.txt' || url.pathname === '/admin' || url.pathname.startsWith('/admin/')) {
      // search engines and AI crawlers that read the public site (bot name only)
      if ((url.pathname === '/' || url.pathname === '/robots.txt') && hostList(env.PROD_HOSTS).includes(url.hostname.toLowerCase()) && ctx) ctx.waitUntil(logCrawl(env, request, url.pathname));
      return handlePage(request, env, url);
    }
    return env.ASSETS.fetch(request);
  },
};
