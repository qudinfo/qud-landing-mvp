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
    tag('js', new Date());
    // A single Google tag config sends the initial page_view.
    tag('config', id, {
      page_location: page.href, page_referrer: referrer,
      allow_google_signals: false, allow_ad_personalization_signals: false,
      cookie_domain: 'fx-qud.com', cookie_expires: lifetime, cookie_update: false,
      cookie_flags: 'SameSite=Lax;Secure'
    });
    const loader = document.createElement('script');
    loader.async = true;
    loader.referrerPolicy = 'no-referrer';
    loader.src = 'https://www.googletagmanager.com/gtag/js?id=' + id;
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

  const panel = document.createElement('aside');
  panel.id = 'qud-analytics';
  panel.hidden = true;
  panel.setAttribute('aria-label', ru ? 'Уведомление о куки' : 'Cookie notice');
  const caption = document.createElement('p');
  caption.id = 'qud-cookie-description';
  const details = document.createElement('a');
  details.href = (ru ? '/ru' : '') + '/privacy-policy/#analytics';
  details.textContent = ru ? 'куки' : 'cookies';
  details.target = '_blank';
  details.rel = 'noopener noreferrer';
  details.setAttribute('aria-label', ru ? 'О куки и настройках аналитики' : 'Cookie information and analytics settings');
  if (ru) caption.append('Мы используем ', details, ' Google Analytics, чтобы делать сайт удобным для вас');
  else caption.append('We use Google Analytics ', details, ' to make the site easier to use.');
  const ok = document.createElement('button');
  ok.type = 'button';
  ok.className = 'qud-cookie-ok';
  ok.textContent = ru ? 'Хорошо' : 'OK';
  ok.setAttribute('aria-describedby', caption.id);
  ok.addEventListener('click', () => choose(true));
  panel.append(caption, ok);
  document.body.append(panel);

  // Keep withdrawal available after the notice is dismissed, in either language.
  const anchor = document.querySelector('.qud-footer-row .qud-back-top');
  const footerChoice = document.createElement('button');
  footerChoice.id = 'qud-analytics-choice';
  footerChoice.type = 'button';
  if (anchor) anchor.before(footerChoice);
  const choices = [footerChoice, document.getElementById('qud-policy-choice')].filter(Boolean);
  let current = null;
  for (const control of choices) {
    control.addEventListener('click', () => choose(current === false));
  }

  function applyChoice(allow) {
    current = allow;
    panel.hidden = allow !== null;
    const label = allow === false
      ? (ru ? 'Включить Google Analytics' : 'Enable Google Analytics')
      : allow === true
        ? (ru ? 'Отключить Google Analytics' : 'Disable Google Analytics')
        : (ru ? 'Продолжить без аналитики' : 'Continue without analytics');
    for (const control of choices) {
      control.textContent = label;
      control.hidden = false;
    }
    if (allow === true) enable();
    else if (loaded || allow === false) disable();
  }

  function choose(allow) {
    try {
      localStorage.setItem(pref, JSON.stringify({allow, until: Date.now() + lifetime * 1000}));
    } catch { /* Choice applies to this page only. */ }
    applyChoice(allow);
  }
  function sync() {
    applyChoice(readPreference());
  }
  window.addEventListener('storage', event => {
    if (event.key === pref || event.key === null) sync();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) sync(); });
  sync();
})();
