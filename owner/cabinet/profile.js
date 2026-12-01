(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const form = el('owner-name-form');
  const firstDialog = el('owner-first-choice');
  const input = el('owner-name');
  const edit = el('owner-name-edit');
  const save = el('owner-name-save');
  const skip = el('owner-name-skip');
  const status = el('owner-name-status');
  const retry = el('owner-profile-retry');
  let owner = '';
  let generation = 0;
  let profile;
  let busy = false;
  let editing = false;
  const profileFeedback = el('profile-email-feedback');
  const loginStatus = el('login-email-confirmation');
  let linkMessage = '';
  let linkVerified = false;
  let emailAttempt = 0;

  function showConfirmation() {
    el('email-inbox-hint').hidden = !owner || !profile?.email || profile.email_verified || Boolean(linkMessage);
    profileFeedback.hidden = !owner || !linkMessage || linkVerified;
    profileFeedback.textContent = profileFeedback.hidden ? '' : linkMessage;
    loginStatus.hidden = Boolean(owner) || !linkMessage;
    loginStatus.textContent = loginStatus.hidden ? '' : linkMessage;
  }

  async function captureEmailLink() {
    if (!location.hash.startsWith('#verify-email=')) return;
    if (document.prerendering) {
      document.addEventListener('prerenderingchange', captureEmailLink, {once: true});
      return;
    }
    const match = /^#verify-email=(?:([a-f0-9]{64})\.)?([a-f0-9]{64})$/.exec(location.hash);
    const attempt = ++emailAttempt;
    history.replaceState(null, '', location.pathname + location.search + '#profile');
    const invalid = 'Ссылка недействительна. Откройте последнее письмо от QUD.';
    linkVerified = false;
    linkMessage = match ? 'Подтверждаем почту…' : invalid;
    showConfirmation();
    if (!match) return;
    try {
      const response = await fetch('/owner/api/confirm-email', {
        method: 'POST', credentials: 'omit', cache: 'no-store',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({reference: match[1], token: match[2]})
      });
      const data = await response.json();
      if (attempt !== emailAttempt) return;
      if (!response.ok || data.ok !== true || data.verified !== true) throw new Error(data.error);
      linkVerified = true;
      linkMessage = 'Почта подтверждена.';
      showConfirmation();
      if (owner) await load();
    } catch (error) {
      if (attempt !== emailAttempt) return;
      linkMessage = error.message === 'INVALID_EMAIL_LINK' ? invalid
        : 'Не удалось проверить ссылку. Откройте письмо и попробуйте ещё раз.';
      showConfirmation();
    }
  }

  captureEmailLink();
  window.addEventListener('hashchange', captureEmailLink);

  function maskedEmail(address) {
    const at = address.lastIndexOf('@');
    return at > 0 ? address.slice(0, 1) + '…' + address.slice(at) : '';
  }

  function formatKeyIssued(value) {
    if (!value) return '—';
    // Calendar dates from older profiles have no time zone.
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (dateOnly) return dateOnly.slice(1).reverse().join('.');
    if (/^\d{2}\.\d{2}\.\d{4}(?:[ ,]+\d{2}:\d{2}(?::\d{2})?)?$/.test(value)) return value;
    if (!/^\d{4}-\d{2}-\d{2}T/.test(value)) return '—';
    const issued = new Date(value);
    if (!Number.isFinite(issued.getTime())) return '—';
    return new Intl.DateTimeFormat('ru-RU', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
    }).format(issued);
  }

  const noticeForm = el('support-email-form');
  const noticeOpt = el('support-email-opt');
  const noticeSave = el('support-email-save');
  const noticeEdit = el('support-email-edit');
  const noticeFeedback = el('support-email-feedback');
  let savingNotice = false;
  let editingNotice = false;

  function renderNotice() {
    noticeForm.hidden = !profile || !owner;
    if (!editingNotice) noticeOpt.checked = profile?.support_email === true;
    noticeOpt.disabled = savingNotice || !profile?.email_verified;
    noticeEdit.hidden = editingNotice || !profile?.email_verified;
    noticeSave.hidden = !editingNotice;
    noticeSave.disabled = savingNotice;
    if (profile && !profile.email_verified) noticeFeedback.textContent = 'Для уведомлений подтвердите почту.';
  }

  function editNotice() {
    editingNotice = true;
    noticeFeedback.textContent = '';
    renderNotice();
  }
  noticeEdit.onclick = () => {
    editNotice();
    noticeOpt.focus();
  };
  noticeOpt.onchange = editNotice;
  noticeForm.onsubmit = async event => {
    event.preventDefault();
    if (!editingNotice || savingNotice || !owner || !profile?.email_verified) return;
    const token = generation;
    const enabled = noticeOpt.checked;
    savingNotice = true;
    noticeFeedback.textContent = '';
    renderNotice();
    try {
      if (enabled !== (profile.support_email === true)) {
        const result = await request('POST', {mode:'support_email', enabled});
        if (token !== generation) return;
        if (result.support_email !== enabled) throw Error();
        profile.support_email = enabled;
      }
      editingNotice = false;
    } catch {
      if (token === generation) noticeFeedback.textContent = 'Не удалось сохранить. Попробуйте ещё раз.';
    } finally {
      if (token === generation) {
        savingNotice = false;
        renderNotice();
        if (!editingNotice) noticeEdit.focus();
      }
    }
  };

  function showAccess(data) {
    const active = data?.access_active === true;
    const status = el('overview-access-status');
    status.textContent = data ? (active ? 'Активно' : 'Не активно') : '—';
    el('access-pause-note').hidden = !data || active || !data.period_end;
    status.dataset.accessStatus = active ? 'active' : 'inactive';
    el('overview-access-type').textContent = data?.access_type || '—';
    el('overview-tariff').textContent = data?.tariff || '—';
    const date = value => value.split('-').reverse().join('.');
    el('overview-period').textContent = data?.period_start && data?.period_end
      ? 'с ' + date(data.period_start) + ' по ' + date(data.period_end) : 'Не назначен';
    window.dispatchEvent(new CustomEvent('owner:access', {detail:{active, loaded:Boolean(data)}}));
  }

  let refreshing = false;
  async function refreshAccess() {
    if (!owner || !profile || refreshing || document.hidden) return;
    const token = generation;
    refreshing = true;
    try {
      const current = await request('GET');
      if (generation === token) {
        for (const field of ['access_active','access_type','tariff','period_start','period_end']) profile[field] = current[field];
        showAccess(profile);
      }
    } catch { if (generation === token) showAccess(null); }
    finally { refreshing = false; }
  }
  window.addEventListener('focus', refreshAccess);
  window.setInterval(refreshAccess, 60000);

  function render() {
    showConfirmation();
    const email = profile?.email || '';
    const name = profile?.name?.trim();
    el('overview-greeting').textContent = name ? name + ', добро пожаловать' : 'Добро пожаловать';
    el('header-owner-id').textContent = profile?.name || 'Мой профиль';
    el('header-owner-email').textContent = maskedEmail(email);
    el('profile-email').textContent = email || '—';
    const emailStatus = el('profile-email-status');
    emailStatus.classList.toggle('is-verified', Boolean(profile?.email_verified));
    emailStatus.classList.toggle('is-unverified', Boolean(profile && !profile.email_verified));
    emailStatus.textContent = profile
      ? (profile.email_verified ? 'Подтверждена' : 'Ожидает подтверждения') : '—';
    showAccess(profile);
    el('profile-key-issued').textContent = formatKeyIssued(profile?.key_issued);
    const first = profile && !profile.chosen;
    if (!first && firstDialog.open) firstDialog.close();
    const container = first ? el('first-name-editor') : el('owner-profile-editor');
    if (form.parentElement !== container) container.appendChild(form);
    form.hidden = !profile;
    skip.hidden = !first;
    input.required = Boolean(first);
    input.readOnly = !first && !editing;
    if (!editing) input.value = profile?.name || '';
    edit.hidden = !profile?.chosen || editing;
    el('owner-name-hint').hidden = !first;
    if (first) input.setAttribute('aria-describedby', 'owner-name-hint');
    else input.removeAttribute('aria-describedby');
    save.textContent = first ? 'Сохранить имя' : 'Сохранить';
    updateSave();
    if (first && !firstDialog.open) firstDialog.showModal();
  }

  function updateSave() {
    save.hidden = !profile || (profile.chosen && (!editing || input.value.trim() === (profile.name || '')));
  }

  async function request(method, body) {
    const response = await fetch('/owner/api/profile', {
      method, credentials: 'same-origin', cache: 'no-store',
      headers: {'X-QUD-Profile-Owner': owner, ...(body ? {'Content-Type': 'application/json'} : {})},
      ...(body ? {body: JSON.stringify(body)} : {})
    });
    const data = await response.json();
    if (!response.ok || !data.ok || !data.profile) throw new Error(data.error || 'PROFILE_UNAVAILABLE');
    return data.profile;
  }

  async function load() {
    const token = ++generation;
    retry.hidden = true;
    el('owner-profile-state').textContent = 'Загружаем профиль…';
    try {
      const data = await request('GET');
      if (generation !== token) return;
      profile = data;
      renderNotice();
      render();
      el('owner-profile-state').textContent = '';
    } catch {
      if (generation !== token) return;
      el('owner-profile-state').textContent = 'Не удалось загрузить профиль.';
      retry.hidden = false;
    }
  }

  async function submit(mode) {
    if (busy || !profile || (mode === 'edit' && save.hidden)) return;
    const token = generation;
    busy = true;
    save.disabled = skip.disabled = input.disabled = true;
    status.textContent = 'Сохраняем…';
    try {
      const data = await request('POST', {mode, name: mode === 'skip' ? '' : input.value.trim()});
      if (token !== generation) return;
      editing = false;
      profile = {...data, support_email:profile.support_email};
      render();
      if (mode === 'edit') edit.focus();
      status.textContent = mode === 'edit' ? 'Имя сохранено.' : '';
    } catch (error) {
      if (token !== generation) return;
      status.textContent = error.message === 'INVALID_NAME' ? 'Введите имя длиной до 60 знаков. Допустимы буквы, пробел, дефис и апостроф.'
        : 'Не удалось подтвердить сохранение. Обновите профиль и проверьте результат.';
    } finally {
      if (token === generation) {
        busy = false;
        save.disabled = skip.disabled = input.disabled = false;
      }
    }
  }
  edit.addEventListener('click', () => {
    editing = true;
    status.textContent = '';
    render();
    input.focus();
    input.select();
  });
  input.addEventListener('input', updateSave);
  input.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !editing || busy) return;
    event.preventDefault();
    editing = false;
    status.textContent = '';
    render();
    edit.focus();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    submit(profile?.chosen ? 'edit' : 'save');
  });
  skip.addEventListener('click', () => submit('skip'));
  firstDialog.addEventListener('cancel', event => {
    event.preventDefault();
    submit('skip');
  });
  retry.addEventListener('click', load);
  window.addEventListener('owner:session', event => {
    const id = event.detail.authenticated ? event.detail.owner_id : '';
    if (id && id === owner) return;
    ++generation;
    owner = id;
    editing = false;
    profile = null;
    savingNotice = false;
    editingNotice = false;
    noticeFeedback.textContent = '';
    renderNotice();
    busy = false;
    save.disabled = skip.disabled = input.disabled = false;
    status.textContent = el('owner-profile-state').textContent = '';
    retry.hidden = true;
    render();
    if (owner) load();
  });
})();
