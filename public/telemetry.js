// Anonymous usage events. Never sends file names, file contents, amounts or descriptions.
// Country is added by the server from the connection; the IP address is not stored.
// sid: random id for this browser tab session only (sessionStorage), to follow one visit
// through view -> select -> convert -> download. No persistent user id is kept.
(function () {
  'use strict';
  const VERSION = '0.7.1';
  const optOut = navigator.globalPrivacyControl === true || navigator.doNotTrack === '1';
  const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => (b % 36).toString(36)).join('') + Date.now().toString(36).slice(-4);
  let sid = null, returning = 0, owner = 0;
  // "#soy-yo" (a link from the admin panel; fragments never reach the server) marks this browser as the owner's
  try { if (location.hash === '#soy-yo') { localStorage.setItem('td_owner', '1'); history.replaceState(null, '', location.pathname + location.search); } } catch (e) {}
  try { owner = localStorage.getItem('td_owner') === '1' ? 1 : 0; } catch (e) {}
  try { sid = sessionStorage.getItem('td_sid'); if (!sid) { sid = rand(); sessionStorage.setItem('td_sid', sid); } } catch (e) { sid = rand(); }
  try { returning = localStorage.getItem('td_seen') ? 1 : 0; localStorage.setItem('td_seen', '1'); } catch (e) {}

  // the site that had the link, domain only (never the full address), when it is another site
  function refHost() {
    try { const h = document.referrer ? new URL(document.referrer).hostname.toLowerCase().replace(/^www\./, '') : ''; return h && h !== location.hostname && h.length <= 60 ? h : undefined; } catch (e) { return undefined; }
  }
  function refSource() {
    let host = '';
    try { host = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : ''; } catch (e) {}
    if (!host || host === location.hostname) return 'direct';
    const map = [['gemini', /gemini\.google\.com|bard\.google\.com/], ['copilot', /copilot\.microsoft\.com|copilot\.cloud\.microsoft/], ['chatgpt', /chatgpt\.com|openai\.com/],
      ['perplexity', /perplexity\.ai/], ['claude', /claude\.ai/], ['deepseek', /deepseek\.com/], ['grok', /grok\.com/], ['meta_ai', /meta\.ai/], ['you', /^you\.com$/],
      ['google', /google\./], ['bing', /bing\.com/], ['yahoo', /yahoo\./], ['ecosia', /ecosia\.org/], ['brave', /search\.brave\.com/], ['duckduckgo', /duckduckgo/], ['reddit', /reddit\.com/], ['facebook', /facebook\.com|fb\.com/], ['instagram', /instagram\.com/],
      ['linkedin', /linkedin\.com/], ['x', /^(x|twitter|t)\.co(m)?$/], ['youtube', /youtube\.com/], ['whatsapp', /whatsapp\.com|wa\.me/], ['email', /mail\./]];
    for (const [k, re] of map) if (re.test(host)) return k;
    return 'other';
  }
  const device = /iPad|Tablet/i.test(navigator.userAgent) ? 'tablet' : /Mobi|Android/i.test(navigator.userAgent) ? 'mobile' : 'desktop';
  // signs of a scripted browser, as one number (each bit one sign; the server only counts it as automated when not 0):
  // 1 no languages · 4 "HeadlessChrome" among the browser's brands · 8 says Chrome but has no window.chrome · 16 a screen of 0×0
  // (2, a window of 0×0, is left out: a page Chrome loads ahead of time or in a minimized window can show it)
  let sig = 0;
  try {
    if (!navigator.languages || !navigator.languages.length) sig |= 1;
    if (navigator.userAgentData && navigator.userAgentData.brands.some(b => /headless/i.test(b.brand))) sig |= 4;
    if (/Chrome\//.test(navigator.userAgent) && !/Edg\/|OPR\/|SamsungBrowser|; wv\)/.test(navigator.userAgent) && !window.chrome) sig |= 8;
    if (!screen.width || !screen.height) sig |= 16;
  } catch (e) {}
  const brave = navigator.brave ? 1 : undefined;   // Brave says Chrome in its User-Agent
  const utm = (new URLSearchParams(location.search).get('utm_source') || '').toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 40) || undefined;

  function send(type, data) {
    if (optOut) return;
    const body = JSON.stringify(Object.assign({ type, version: VERSION, page: document.body.dataset.page, software: document.body.dataset.software, sid, device, owner: owner || undefined, wd: navigator.webdriver ? 1 : undefined, sig: sig || undefined, br: brave }, data || {}));
    if (body.length > 1800) return;
    try {
      fetch('/api/event', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true, credentials: 'omit' }).catch(() => {});
    } catch (e) { /* telemetry must never break the page */ }
  }
  // unexpected script errors: only the error type, never the message (it could contain data)
  let jsErrors = 0;
  window.addEventListener('error', ev => {
    if (++jsErrors > 3) return;
    const name = ((ev.error && ev.error.name) || 'error').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 40) || 'error';
    send('jserror', { error: name });
  });
  window.RenglonTelemetry = { send, newFileId: rand, off: optOut, version: VERSION };
  // a page Chrome loads ahead of time (prerender from search results) counts only when the person actually opens it
  const view = () => send('view', { ref: refSource(), ref_host: refHost(), utm, returning });
  if (document.prerendering) document.addEventListener('prerenderingchange', view, { once: true }); else view();
  // the first tap, click, key or scroll of this page: tells people from programs that load the page and do nothing
  const engage = () => { ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'].forEach(t => removeEventListener(t, engage, true)); send('engage'); };
  ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'].forEach(t => addEventListener(t, engage, { capture: true, passive: true }));
})();
