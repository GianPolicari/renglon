// What search engines and AI assistants read: titles, descriptions, canonicals, robots meta, structured data (JSON-LD),
// sitemap.xml, robots.txt and llms.txt. Checks the built pages in public/ (run tools/build_pages.py first).
// Rules from Google Search Central (title links, snippets, canonical, sitemaps, structured data policies) and Bing Webmaster Guidelines.
const fs = require('fs'), path = require('path');
const PUB = path.join(__dirname, '..', 'public');
const SITE = 'https://renglon.com.ar';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const all = (re, s) => [...s.matchAll(re)].map(m => m[1]);

// every HTML page but the admin panel
const pages = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { if (!/^(admin|vendor|media|samples|assets)$/.test(e.name)) walk(f); }
    else if (e.name.endsWith('.html')) pages.push(f);
  }
})(PUB);
const urlOf = f => { const r = path.relative(PUB, f).split(path.sep).join('/'); return r === '404.html' ? null : SITE + '/' + r.replace(/index\.html$/, ''); };

const sitemap = fs.readFileSync(path.join(PUB, 'sitemap.xml'), 'utf8');
const inSitemap = new Set(all(/<loc>([^<]+)<\/loc>/g, sitemap));
const titles = new Map(), descs = new Map(), ids = new Set(), refs = [];

for (const f of pages) {
  const html = fs.readFileSync(f, 'utf8'), url = urlOf(f), name = url || '404';
  const robots = (html.match(/<meta name="robots" content="([^"]*)"/) || [])[1] || '';
  const indexable = !/noindex/.test(robots);
  const t = all(/<title>([^<]*)<\/title>/g, html), d = all(/<meta name="description" content="([^"]*)"/g, html);
  ok(t.length === 1 && t[0].length >= 10 && t[0].length <= 70, `${name}: one <title> of 10 to 70 characters (${t[0] && t[0].length})`);
  ok(d.length === 1 && d[0].length >= 50 && d[0].length <= 170, `${name}: one meta description of 50 to 170 characters (${d[0] && d[0].length})`);
  ok((html.match(/<h1[\s>]/g) || []).length === 1, `${name}: exactly one <h1>`);
  // link preview: one image, a file the site serves, 1200x630 as declared (pages people share get their own, see tools/make_images.py)
  const og = all(/<meta property="og:image" content="([^"]+)">/g, html);
  const ogFile = og.length === 1 && og[0].startsWith(SITE + '/') ? path.join(PUB, og[0].slice(SITE.length + 1)) : null;
  const dims = ogFile && fs.existsSync(ogFile) ? (b => [b.readUInt32BE(16), b.readUInt32BE(20)])(fs.readFileSync(ogFile)) : null;
  ok(dims && dims[0] === 1200 && dims[1] === 630, `${name}: og:image exists and is 1200x630 (${og[0]})`);
  if (/\/(percepciones|siradig|bancos\/[a-z-]+)\/$/.test(url || '')) ok(!og[0].endsWith('/og.png'), `${name}: has its own link preview`);
  ok(!/nosnippet|noarchive|nocache|max-snippet/i.test(html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')),
     `${name}: nothing that stops search engines or AI answers from quoting the page (nosnippet, noarchive, nocache)`);
  if (indexable) {
    if (titles.has(t[0])) ok(false, `${name}: title also used by ${titles.get(t[0])}`); titles.set(t[0], name);
    if (descs.has(d[0])) ok(false, `${name}: description also used by ${descs.get(d[0])}`); descs.set(d[0], name);
    const canon = all(/<link rel="canonical" href="([^"]+)">/g, html);
    ok(canon.length === 1 && canon[0] === url, `${name}: canonical is its own absolute URL`);
    ok(inSitemap.has(url), `${name}: listed in sitemap.xml`);
  } else ok(!url || !inSitemap.has(url), `${name}: noindex page left out of sitemap.xml`);
  // structured data: valid JSON with @context and @type; every {"@id": ...} reference points to an entity defined on the site
  for (const block of all(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, html)) {
    let j = null; try { j = JSON.parse(block); } catch (e) { }
    ok(j && j['@context'] === 'https://schema.org' && j['@type'], `${name}: JSON-LD ${j ? j['@type'] : '(invalid JSON)'} parses, with @context and @type`);
    (function visit(o) {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) return o.forEach(visit);
      if (o['@id'] && Object.keys(o).length === 1) refs.push([name, o['@id']]); else if (o['@id']) ids.add(o['@id']);
      Object.values(o).forEach(visit);
    })(j);
  }
}
for (const [name, id] of refs) ok(ids.has(id), `${name}: structured data reference ${id} is defined on some page`);

// sitemap: only existing pages, dates in the past
const today = new Date().toISOString().slice(0, 10);
for (const loc of inSitemap) ok(pages.some(f => urlOf(f) === loc), `sitemap: ${loc} is a built page`);
for (const m of all(/<lastmod>([^<]+)<\/lastmod>/g, sitemap)) if (!/^\d{4}-\d\d-\d\d$/.test(m) || m > today) ok(false, `sitemap: lastmod ${m} is a date not in the future`);

// robots.txt: search engines and AI search crawlers may read the public pages (a crawler follows only the group that names it)
const robots = fs.readFileSync(path.join(PUB, 'robots.txt'), 'utf8');
const groups = robots.split(/\n\s*\n/).map(g => ({ agents: all(/^User-agent:\s*(.+)$/gim, g).map(a => a.trim().toLowerCase()), rules: g }));
for (const bot of ['Googlebot', 'Bingbot', 'OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Applebot', 'DuckAssistBot']) {
  const g = groups.find(x => x.agents.includes(bot.toLowerCase())) || groups.find(x => x.agents.includes('*'));
  ok(g && !/^Disallow:\s*\/\s*$/im.test(g.rules) && /^Disallow:\s*\/api\//im.test(g.rules), `robots.txt: ${bot} reads the site but not /api/`);
}
ok(/^Sitemap: https:\/\/renglon\.com\.ar\/sitemap\.xml$/m.test(robots), 'robots.txt: points to the sitemap');

// llms.txt (llmstxt.org): H1 with the name, then a blockquote summary; every link is a page of the site
const llms = fs.readFileSync(path.join(PUB, 'llms.txt'), 'utf8');
ok(/^# .+\n\n> .+/.test(llms), 'llms.txt: H1 and summary blockquote');
for (const u of all(/\]\((https:\/\/renglon\.com\.ar[^)]*)\)/g, llms)) ok(pages.some(f => urlOf(f) === u), `llms.txt: ${u} is a built page`);

console.log(fails ? `\n${fails} failed` : '\nall seo checks passed');
process.exit(fails ? 1 : 0);
