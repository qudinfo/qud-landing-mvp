/* QUD site analytics. Only included on public pages listed in the sitemap. */
(() => {
  'use strict';
  const id = 'G-WEX0Z8S3B5';
  const pages = new Set([
  "/",
  "/traders/tradermap/",
  "/owner/access/",
  "/ru/",
  "/ru/traders/tradermap/",
  "/ru/owner/access/",
  "/privacy-policy/",
  "/risk-disclosure/",
  "/disclaimer/",
  "/partnership/",
  "/industry/",
  "/industry/skills/trader-skills-ai/",
  "/about/",
  "/ru/about/",
  "/ru/disclaimer/",
  "/ru/industry/",
  "/ru/industry/skills/trader-skills-ai/",
  "/ru/partnership/",
  "/ru/privacy-policy/",
  "/ru/risk-disclosure/"
]);
  const path = location.pathname.replace(/\/index\.html$/, '/');
  if (location.origin !== 'https://fx-qud.com' || !pages.has(path) ||
      !/^G-[A-Z0-9]{6,20}$/.test(id) || document.getElementById('qud-analytics')) return;

  const ru = document.documentElement.lang === 'ru';
  const pref = 'qud_analytics_v1';
  const lifetime = 180 * 86400;
  const off = 'ga-disable-' + id;
  let loaded = false;
  function readPreference() {
    try {
      const choice = JSON.parse(localStorage.getItem(pref));
      if (choice && choice.until > Date.now() && typeof choice.allow === 'boolean') return choice.allow;
    } catch { /* Missing or blocked storage defaults to no collection. */ }
    return null;
  }

  // Never send the raw URL, URL fragment, referral codes or form values.
  const page = new URL(path, location.origin);
  const input = new URLSearchParams(location.search);
  for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
    const value = input.get(key);
    if (value && /^[a-z][a-z0-9_.-]{0,79}$/i.test(value) && !/\d{7}/.test(value)) {
      page.searchParams.set(key, value);
    }
  }
  let referrer = '';
  try {
    const from = new URL(document.referrer);
    if (/^https?:$/.test(from.protocol)) referrer = from.origin + '/';
  } catch { /* Direct visit. */ }

  function enable() {
    if (loaded && !window[off]) return;
    window[off] = false;
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    const tag = window.gtag;
    if (!loaded) {
      tag('consent', 'default', {
        ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
        analytics_storage: 'denied'
      });
    }
    tag('consent', 'update', {analytics_storage: 'granted'});
    if (loaded) return;
    loaded = true;
    tag('set', {
      page_location: page.href, page_referrer: referrer,
      allow_google_signals: false, allow_ad_personalization_signals: false,
      cookie_domain: 'fx-qud.com', cookie_expires: lifetime, cookie_update: false,
      cookie_flags: 'SameSite=Lax;Secure'
    });
    tag('js', new Date());
    const loader = document.createElement('script');
    loader.async = true;
    loader.referrerPolicy = 'no-referrer';
    loader.src = 'https://www.googletagmanager.com/gtm.js?id=' + id;
    document.head.append(loader);
  }

  function disable() {
    window[off] = true;
    if (loaded) window.gtag('consent', 'update', {analytics_storage: 'denied'});
    try {
      for (const key of ['_ga', '_ga_' + id.slice(2)]) {
        const clear = key + '=; Path=/; Max-Age=0; Secure; SameSite=Lax';
        document.cookie = clear + '; Domain=fx-qud.com';
        document.cookie = clear;
      }
    } catch { /* Cookies already blocked. */ }
  }

  const panel = document.createElement('div');
  panel.id = 'qud-analytics';
  const label = document.createElement('label');
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.setAttribute('role','switch');
  const caption = document.createElement('span');
  caption.textContent = ru ? 'Разрешить cookie Google Analytics' : 'Allow Google Analytics cookies';
  label.append(box, caption);
  const details = document.createElement('a');
  details.href = (ru ? '/ru' : '') + '/privacy-policy/#analytics';
  details.textContent = ru ? 'Подробнее' : 'Learn more';
  details.target = '_blank';
  details.rel = 'noopener noreferrer';
  panel.append(label, details);
  const anchor = document.querySelector('.qud-footer-row .qud-back-top');
  if (!anchor) return;
  anchor.before(panel);
  function choose(allow) {
    try {
      localStorage.setItem(pref, JSON.stringify({allow, until: Date.now() + lifetime * 1000}));
    } catch { /* Choice applies to this page only. */ }
    allow ? enable() : disable();
  }
  box.addEventListener('change', () => choose(box.checked));
  function sync() {
    const approved = readPreference();
    box.checked = approved === true;
    if (box.checked) enable();
    else if (loaded) disable();
  }
  window.addEventListener('storage', event => {
    if (event.key === pref || event.key === null) sync();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) sync(); });
  sync();
})();
