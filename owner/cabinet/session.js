(() => {
  'use strict';
  const isRu = new URLSearchParams(location.search).get('lang') === 'ru';
  const t = (ru, en) => isRu ? ru : en;
  const byId = (id) => document.getElementById(id);
  const screens = { loading: byId('owner-loading'), login: byId('owner-login'), unavailable: byId('owner-unavailable'), shell: byId('owner-shell') };
  const form = byId('owner-login-form');
  const key = byId('owner-key');
  const submit = byId('owner-login-submit');
  const message = byId('owner-login-message');
  let busy = false;
  let authenticated = false;
  let expiryTimer;

  const community = document.querySelector('.community-strip');
  const participantForms = {one: 'участник', few: 'участника', many: 'участников', other: 'участников'};
  const participantPlural = new Intl.PluralRules('ru');
  let communityRequest = 0;
  async function refreshCommunity(signedIn) {
    if (!community) return;
    const version = ++communityRequest;
    if (!signedIn) {
      community.hidden = true;
      return;
    }
    try {
      const response = await fetch('/owner/api/community', {credentials: 'same-origin', cache: 'no-store'});
      if (!response.ok) throw new Error('COMMUNITY_UNAVAILABLE');
      const {ok, count} = await response.json();
      if (version !== communityRequest) return;
      if (ok !== true || !Number.isSafeInteger(count) || count < 0) throw new Error('INVALID_COUNT');
      community.querySelector('strong').textContent = '· ' + count.toLocaleString('ru-RU') + ' ' + participantForms[participantPlural.select(count)];
      community.hidden = false;
    } catch {
      if (version === communityRequest) community.hidden = true;
    }
  }
  window.addEventListener('owner:session', ({detail}) => refreshCommunity(detail?.authenticated));
  window.setInterval(() => {
    if (authenticated && document.visibilityState === 'visible' && byId('view-overview').classList.contains('is-active')) {
      refreshCommunity(true);
    }
  }, 60000);


  let entering = false, access = null, portfolio = null;
  let deadline, slowHint;
  const subtitle = screens.loading.querySelector('p');
  const initialHint = subtitle.textContent;
  function stopEntry() {
    entering = false;
    clearTimeout(deadline);
    clearTimeout(slowHint);
    screens.shell.inert = false;
    screens.loading.hidden = true;
    subtitle.textContent = initialHint;
  }
  function entryError() {
    show('unavailable');
    byId('unavailable-title').textContent = t('Не удалось загрузить данные кабинета', 'Unable to load account data');
  }
  function checkEntry() {
    if (!entering || access === null) return;
    if (access && ['#overview','#portfolio',''].includes(location.hash)) {
      if (portfolio === null) return;
      if (!portfolio) return entryError();
    }
    stopEntry();
    window.dispatchEvent(new Event('owner:entry-ready'));
  }
  window.addEventListener('owner:access', ({detail}) => {
    if (entering && detail.loaded) { access = detail.active; checkEntry(); }
  });
  window.addEventListener('owner:portfolio-loaded', ({detail}) => {
    if (entering) { portfolio = detail.ok; checkEntry(); }
  });
  function show(name, text = '') {
    if (name !== 'shell') stopEntry();
    Object.entries(screens).forEach(([id, element]) => { element.hidden = id !== name; });
    document.querySelector('.skip-link').hidden = name !== 'shell';
    if (name !== 'shell') {
      byId('demo-toast').hidden = true;
      authenticated = false;
      clearTimeout(expiryTimer);

      window.dispatchEvent(new CustomEvent('owner:session', { detail: { authenticated: false } }));
    }
    if (name !== 'unavailable') {
      byId('unavailable-title').textContent = t('Не удалось проверить сессию', 'Unable to check your session');
      byId('owner-retry').textContent = t('Повторить', 'Try again');
      delete byId('owner-retry').dataset.action;
    }
    message.textContent = text;
    if (name === 'login') { key.value = ''; if (!matchMedia('(pointer: coarse)').matches) key.focus(); }
  }

  async function request(method, accessKey) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch('/owner/api/session', {
        method, credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
        headers: { Accept: 'application/json', ...(method === 'GET' && !authenticated ? {'X-QUD-Include-Profile':'1'} : {}), ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
        ...(method === 'POST' ? { body: JSON.stringify({ access_key: accessKey, email: byId('owner-email').value.trim() }) } : {})
      });
      const data = await response.json();
      if (!response.ok || data.ok !== true || typeof data.authenticated !== 'boolean') {
        const error = new Error('SESSION_REQUEST_FAILED');
        error.code = data.error;
        throw error;
      }
      return data;
    } finally { clearTimeout(timeout); }
  }

  function accept(data, wasAuthenticated = false) {
    if (!data.authenticated) {
      show('login', wasAuthenticated ? t('Сессия завершена. Введите ключ доступа снова.', 'Your session has ended. Please enter your access key again.') : '');
      return;
    }
    if (screens.login.contains(document.activeElement)) document.activeElement.blur();
    if (!wasAuthenticated) {
      entering = true;
      access = portfolio = null;
      screens.shell.inert = true;
      deadline = setTimeout(entryError, 45000);
      slowHint = setTimeout(() => {
        subtitle.textContent = access === true
          ? t('Профиль загружен. Получаем данные портфеля', 'Profile loaded. Retrieving portfolio data')
          : t('Загрузка занимает больше времени, чем обычно', 'Loading is taking longer than usual');
      }, 10000);
    }
    show('shell');
    screens.loading.hidden = !entering;
    if (!wasAuthenticated && matchMedia('(max-width: 820px)').matches) {
      window.scrollTo(0, 0);
      byId('cabinet-content').scrollTop = 0;
    }

    authenticated = true;
    window.dispatchEvent(new CustomEvent('owner:session', { detail: { authenticated: true, owner_id: data.owner_id, profile: data.profile } }));
    key.value = '';
    clearTimeout(expiryTimer);
    if (Number.isFinite(data.expires_at)) {
      expiryTimer = setTimeout(() => checkSession(true), Math.max(0, data.expires_at * 1000 - Date.now()));
    }
  }

  async function checkSession(wasAuthenticated = authenticated) {
    if (busy) return;
    busy = true;
    if (!wasAuthenticated) show('loading');
    try { accept(await request('GET'), wasAuthenticated); }
    catch { show('unavailable'); }
    finally { busy = false; }
  }

  window.addEventListener('owner:profile-unavailable', () => {
    if (authenticated) {
      show('unavailable');
      byId('unavailable-title').textContent = t('Не удалось загрузить профиль', 'Unable to load your profile');
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    const accessKey = key.value.trim();
    if (!accessKey) { message.textContent = t('Введите ключ доступа.', 'Enter your access key.'); key.focus(); return; }
    busy = true;
    screens.loading.hidden = false;
    screens.login.inert = true;
    submit.disabled = true;
    key.disabled = true;
    submit.textContent = t('Вход…', 'Signing in…');
    message.textContent = '';
    try { accept(await request('POST', accessKey)); }
    catch (error) {
      message.textContent = error.code === 'INVALID_ACCESS_KEY'
        ? t('Неверный ключ доступа. Проверьте ключ и попробуйте снова.', 'Incorrect access key. Please try again.')
        : error.code === 'TOO_MANY_ATTEMPTS'
          ? t('Слишком много попыток входа. Попробуйте позже.', 'Too many sign-in attempts. Please try again later.')
          : t('Не удалось выполнить вход. Сервис временно недоступен. Попробуйте ещё раз.', 'Unable to sign in. Please try again later.');
    } finally {
      screens.login.inert = false;
      if (!authenticated) screens.loading.hidden = true;
      key.value = '';
      key.disabled = false;
      submit.disabled = false;
      submit.textContent = t('Войти', 'Log in');
      busy = false;
      if (!screens.login.hidden) key.focus();
    }
  });

  byId('logout-button').addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    show('loading');
    try {
      const data = await request('DELETE');
      if (data.authenticated) throw new Error('LOGOUT_FAILED');
      show('login');
    } catch {
      // Do not claim logout succeeded while the server cookie may still exist.
      show('unavailable');
      byId('unavailable-title').textContent = t('Не удалось завершить сессию', 'Unable to sign out');
      byId('owner-retry').textContent = t('Повторить выход', 'Try signing out again');
      byId('owner-retry').dataset.action = 'logout';
    } finally { busy = false; }
  });

  byId('owner-retry').addEventListener('click', () => {
    if (byId('owner-retry').dataset.action === 'logout') byId('logout-button').click();
    else checkSession();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && authenticated) checkSession(true);
  });
  window.addEventListener('pageshow', (event) => { if (event.persisted) checkSession(authenticated); });
  checkSession();
})();
