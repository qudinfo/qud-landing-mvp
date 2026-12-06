const OWNER_API_PREFIX = '/owner/api/';
const SESSION_PATH = '/owner/api/session';
const STRATEGIES_PATH = '/owner/api/strategies';
const VP_API_PREFIX = '/owner/api/vp/';
const COOKIE_NAME = 'qud_owner_session';
const SESSION_TTL_SECONDS = 12 * 60 * 60;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILURES = 5;

const JSON_HEADERS = Object.freeze({
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store, max-age=0',
  pragma: 'no-cache',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()'
});

// Best-effort per-isolate limiter for the one-user MVP. Durable rate limiting
// can replace these two functions later without changing the API contract.
const loginFailures = new Map();

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);

      if (!url.pathname.startsWith(OWNER_API_PREFIX)) {
        return jsonResponse({ ok: false, error: 'NOT_FOUND' }, 404);
      }

      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: {
            ...JSON_HEADERS,
            allow: 'GET, POST, DELETE, OPTIONS'
          }
        });
      }

      if (url.pathname === SESSION_PATH) {
        return await handleSession(request, env);
      }

      if (url.pathname === '/owner/api/claim-invitation') {
        if (request.method !== 'POST') return methodNotAllowed('POST');
        if (request.headers.get('origin') !== url.origin || request.headers.get('content-type')?.split(';')[0] !== 'application/json')
          return jsonResponse({ok:false,error:'INVALID_REQUEST'},403);
        const {id,token,key} = await readJson(request);
        if (typeof id !== 'string' || !/^[a-zA-Zа-яА-ЯёЁ0-9_.-]{1,80}$/.test(id) ||
            typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) || typeof key !== 'string' || key.length !== 10)
          return jsonResponse({ok:false,error:'INVALID_INVITATION'},400);
        const result = await postProfileAction(env,{action:'claim_invitation',id,token,key});
        const failure = normalizeUpstreamError(result);
        if (failure) return failure;
        return result.payload?.claimed === true ? jsonResponse({ok:true,claimed:true}) :
          jsonResponse({ok:false,error:'UPSTREAM_UNAVAILABLE'},502);
      }

      if (url.pathname === '/owner/api/confirm-email') {
        return await handleEmailLink(request, env);
      }

      const session = await readSession(request, env);
      if (!session) {
        return jsonResponse(
          { ok: false, authenticated: false, error: 'UNAUTHENTICATED' },
          401
        );
      }

      // Each broker registry operation verifies the owner's current permissions inside Apps Script.
      if (url.pathname === '/owner/api/broker-accounts') {
        return await handleBrokerAccounts(request, env, session.owner_id);
      }
      if (url.pathname === '/owner/api/broker-applications') {
        return await handleBrokerApplications(request, env, session.owner_id);
      }
      const permission = await postProfileAction(env, {action:'owner_profile', mode:'read', owner_id:session.owner_id});
      const permissionError = normalizeUpstreamError(permission);
      if (permissionError) return permissionError;
      const profile = permission.payload?.profile;
      if (profile?.owner_enabled !== true) return jsonResponse({ok:false,error:'OWNER_BLOCKED'},403);
      if (url.pathname === '/owner/api/broker-encryption') {
        if (request.method !== 'GET') return methodNotAllowed('GET');
        const error = brokerRequestError(request, session.owner_id);
        if (error) return error;
        if (profile.access_active !== true) return jsonResponse({ok:false,error:'ACCESS_PAUSED'},403);
        return jsonResponse({ok:true,owner_id:session.owner_id,...await brokerEncryptionConfig(env)});
      }
      const basic = ['/owner/api/profile','/owner/api/community','/owner/api/support','/owner/api/support/read'];
      if (!basic.includes(url.pathname) && profile.access_active !== true) return jsonResponse({ok:false,error:'ACCESS_PAUSED'},403);

      if (url.pathname === '/owner/api/support' || url.pathname === '/owner/api/support/read') {
        const isRead = url.pathname.endsWith('/read');
        if (request.method !== 'POST' && (request.method !== 'GET' || isRead)) {
          return methodNotAllowed(isRead ? 'POST' : 'GET, POST');
        }
        if (request.headers.get('x-qud-support-owner') !== session.owner_id) {
          return jsonResponse({ok: false, error: 'SESSION_CHANGED'}, 409);
        }
        const action = {action: 'owner_support', owner_id: session.owner_id, mode: 'list'};
        if (request.method === 'POST') {
          if (request.headers.get('origin') !== url.origin || request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
            return jsonResponse({ok: false, error: 'INVALID_REQUEST'}, 403);
          }
          const body = await readJson(request);
          if (typeof body.message_id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(body.message_id)) {
            return jsonResponse({ok: false, error: 'INVALID_MESSAGE_ID'}, 400);
          }
          action.mode = isRead ? 'mark_read' : 'send';
          action.message_id = body.message_id;
          if (!isRead) {
            if (typeof body.message !== 'string' || !body.message.trim() || body.message.length > 4000) {
              return jsonResponse({ok: false, error: 'INVALID_MESSAGE'}, 400);
            }
            action.message = body.message.trim();
          }
        }
        const result = await postProfileAction(env, action);
        const failure = normalizeUpstreamError(result);
        if (failure) return failure;
        if (result.payload?.ok !== true || (action.mode === 'list' && !Array.isArray(result.payload.messages))) {
          return jsonResponse({ok: false, error: 'INVALID_UPSTREAM_RESPONSE'}, 502);
        }
        return jsonResponse(result.payload);
      }

      if (url.pathname === '/owner/api/community') {
        if (request.method !== 'GET') return methodNotAllowed('GET');
        const result = await postProfileAction(env, {action: 'community_count'});
        const failure = normalizeUpstreamError(result);
        if (failure) return failure;
        const count = result.payload?.count;
        if (result.payload?.ok !== true || !Number.isSafeInteger(count) || count < 0) {
          return jsonResponse({ok: false, error: 'INVALID_UPSTREAM_RESPONSE'}, 502);
        }
        return jsonResponse({ok: true, count});
      }

      if (url.pathname === '/owner/api/profile') {
        return await handleOwnerProfile(request, env, session, profile);
      }

      if (url.pathname === STRATEGIES_PATH) {
        if (request.method !== 'GET') {
          return methodNotAllowed('GET');
        }
        return await handleStrategyList(env);
      }

      if (url.pathname.startsWith(VP_API_PREFIX)) {
        return await handleOwnerPortfolio(request, env, session);
      }

      const strategyId = strategyIdFromPath(url.pathname);
      if (strategyId) {
        if (request.method !== 'GET') {
          return methodNotAllowed('GET');
        }
        return await handleStrategyDetail(env, strategyId);
      }

      return jsonResponse({ ok: false, error: 'NOT_FOUND' }, 404);
    } catch (error) {
      return jsonResponse(
        { ok: false, error: safeErrorCode(error) },
        normalizeHttpStatus(error && error.status)
      );
    }
  }
};

const BROKER_ACCOUNT_ID = /^brk-[a-f0-9]{64}$/;
const BROKER_SEALED_FIELDS = ['request_id','broker','login_suffix','key_id','login_box','password_box'];
const BROKER_REQUEST_ID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const BROKER_STRATEGY_ID = /^QST-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
const BROKER_APPLICATION_FIELDS = ['request_id','account_id','strategy_id','period_months','instruments','instrument_list','risk_limit','request_type'];

function validBrokerName(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 120 &&
    !/[\u0000-\u001f\u007f]/.test(value) && !value.trimStart().startsWith('=');
}

function validSealedField(value, maxLength) {
  if (typeof value !== 'string' || value.length > 530 + maxLength) return false;
  const parts = value.split('.');
  if (parts.length !== 3 || !/^[A-Za-z0-9_-]{512}$/.test(parts[0]) || !/^[A-Za-z0-9_-]{16}$/.test(parts[1])) return false;
  const text = parts[2];
  if (text.length < 23 || text.length > maxLength || !/^[A-Za-z0-9_-]+$/.test(text)) return false;
  // Reject excess trailing bits and invalid unpadded base64 lengths.
  switch (text.length % 4) {
    case 0: return true;
    case 2: return /[AQgw]$/.test(text);
    case 3: return /[AEIMQUYcgkosw048]$/.test(text);
    default: return false;
  }
}

async function brokerEncryptionConfig(env) {
  const keyId = env.BROKER_SHEET_KEY_ID;
  const publicKey = env.BROKER_SHEET_PUBLIC_KEY;
  try {
    if (typeof keyId !== 'string' || !/^[0-9a-f]{64}$/.test(keyId) ||
        typeof publicKey !== 'string' || publicKey.length > 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(publicKey)) throw Error();
    const der = Uint8Array.from(atob(publicKey), c => c.charCodeAt(0));
    const key = await crypto.subtle.importKey('spki', der, {name:'RSA-OAEP',hash:'SHA-256'}, false, ['wrapKey']);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', der));
    if (Array.from(digest, byte => byte.toString(16).padStart(2,'0')).join('') !== keyId ||
        key.algorithm.modulusLength !== 3072 || key.algorithm.publicExponent.join(',') !== '1,0,1') throw Error();
    return {key_id:keyId, public_key:publicKey};
  } catch {
    throw apiError('BROKER_ENCRYPTION_UNAVAILABLE',503);
  }
}

function brokerRequestError(request, ownerId) {
  if (request.method !== 'POST' && request.method !== 'GET') return methodNotAllowed('GET, POST');
  const expectedOwner = request.headers.get('x-qud-broker-owner');
  if ((request.method === 'POST' || expectedOwner !== null) && expectedOwner !== ownerId) {
    return jsonResponse({ok: false, error: 'SESSION_CHANGED'}, 409);
  }
  if (request.method === 'POST' && (request.headers.get('origin') !== new URL(request.url).origin ||
      request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')) {
    return jsonResponse({ok: false, error: 'INVALID_REQUEST'}, 403);
  }
  return null;
}

async function handleBrokerAccounts(request, env, ownerId) {
  const error = brokerRequestError(request, ownerId);
  if (error) return error;
  const action = {action: 'owner_broker_accounts', mode: 'list', owner_id: ownerId};
  if (request.method === 'POST') {
    const body = await readJson(request);
    const {key_id} = await brokerEncryptionConfig(env);
    if (Object.keys(body).some(key => !BROKER_SEALED_FIELDS.includes(key)) ||
        typeof body.request_id !== 'string' || !BROKER_REQUEST_ID.test(body.request_id) ||
        body.request_id !== body.request_id.toLowerCase() || !validBrokerName(body.broker) ||
        typeof body.login_suffix !== 'string' || !/^(?:[0-9]{4})?$/.test(body.login_suffix) ||
        body.key_id !== key_id || !validSealedField(body.login_box,75) ||
        !validSealedField(body.password_box,1387) || body.password_box === body.login_box) {
      return jsonResponse({ok:false, error:'INVALID_REQUEST'},400);
    }
    Object.assign(action, body, {broker:body.broker.trim(), mode:'save_encrypted'});
  }
  const accounts = await brokerRegistryAccounts(env, action);
  return jsonResponse({ok: true, accounts});
}

async function brokerRegistryAction(env, action) {
  let upstream;
  try {
    upstream = await postProfileAction(env, action);
  } catch {
    throw apiError('BROKER_REGISTRY_UNAVAILABLE', 503);
  }
  const result = upstream.payload;
  if (!upstream.response.ok) throw apiError('BROKER_REGISTRY_UNAVAILABLE', 503);
  if (result?.ok !== true) {
    const statuses = {INVALID_REQUEST:400, ACCESS_PAUSED:403, OWNER_BLOCKED:403, BROKER_ACCOUNT_CONFLICT:409, BROKER_REQUEST_CONFLICT:409,
      BROKER_APPLICATION_CONFLICT:409, BROKER_CONNECTION_CONFLICT:409, BROKER_ACCOUNT_NOT_FOUND:404,
      STRATEGY_NOT_FOUND:404, BROKER_TARIFF_UNAVAILABLE:422};
    if (result?.ok === false && typeof result.error === 'string' && Object.hasOwn(statuses, result.error)) {
      throw apiError(result.error, statuses[result.error]);
    }
    throw apiError('BROKER_REGISTRY_UNAVAILABLE', 503);
  }
  return result;
}

async function brokerRegistryAccounts(env, action) {
  const result = await brokerRegistryAction(env, action);
  if (!Array.isArray(result.accounts)) throw apiError('BROKER_REGISTRY_UNAVAILABLE', 503);
  const accounts = result.accounts.map(row => {
    if (typeof row?.account_id !== 'string' || !BROKER_ACCOUNT_ID.test(row.account_id) || !validBrokerName(row.broker) ||
        typeof row.login_suffix !== 'string' || !/^(?:[0-9]{1,4})?$/.test(row.login_suffix) ||
        (row.owner_id !== undefined && row.owner_id !== action.owner_id)) {
      throw apiError('BROKER_REGISTRY_UNAVAILABLE', 503);
    }
    const account = {account_id: row.account_id, broker: row.broker, login_suffix: row.login_suffix};
    if (row.strategy_id) {
      if (typeof row.strategy_id !== 'string' || !BROKER_STRATEGY_ID.test(row.strategy_id)) {
        throw apiError('BROKER_REGISTRY_UNAVAILABLE', 503);
      }
      account.strategy_id = row.strategy_id;
    }
    return account;
  });
  if (action.mode === 'save_encrypted' && !accounts.some(account => account.account_id === result.account_id &&
      account.broker === action.broker && account.login_suffix === action.login_suffix)) {
    throw apiError('BROKER_REGISTRY_UNAVAILABLE', 503);
  }
  return accounts;
}

async function handleBrokerApplications(request, env, ownerId) {
  const error = brokerRequestError(request, ownerId);
  if (error) return error;
  const action = {action:'owner_broker_applications', mode:'list', owner_id:ownerId};
  if (request.method === 'POST') {
    const body = await readJson(request);
    if (Object.keys(body).some(key => !BROKER_APPLICATION_FIELDS.includes(key)) ||
        typeof body.request_id !== 'string' || !BROKER_REQUEST_ID.test(body.request_id) ||
        typeof body.account_id !== 'string' || !BROKER_ACCOUNT_ID.test(body.account_id) ||
        typeof body.strategy_id !== 'string' || !BROKER_STRATEGY_ID.test(body.strategy_id) ||
        ![3,6].includes(body.period_months) || !['initial','renewal'].includes(body.request_type) ||
        !Number.isInteger(body.risk_limit) || body.risk_limit < 1 || body.risk_limit > 5 ||
        !['liquid','custom'].includes(body.instruments) || typeof body.instrument_list !== 'string' ||
        body.instrument_list.length > 600 ||
        (body.instruments === 'liquid' ? body.instrument_list !== '' : !body.instrument_list.trim())) {
      return jsonResponse({ok:false, error:'INVALID_REQUEST'}, 400);
    }
    for (const key of BROKER_APPLICATION_FIELDS) action[key] = body[key];
    action.request_id = body.request_id.toLowerCase();
    action.mode = 'submit';
  }
  const result = await brokerRegistryAction(env, action);
  if (!Array.isArray(result.applications) || !Array.isArray(result.periods)) throw apiError('BROKER_REGISTRY_UNAVAILABLE', 503);
  const applications = result.applications.map(row => publicBrokerServiceRow(row, ownerId, false));
  const periods = result.periods.map(row => publicBrokerServiceRow(row, ownerId, true));
  const paidAccounts = new Set(periods.filter(row => row.start && row.end).map(row => row.account_id + '/' + row.strategy_id));
  const connected = new Set(applications.filter(row => row.status === 'Подключение выполнено' &&
    paidAccounts.has(row.account_id + '/' + row.strategy_id)).map(row => row.strategy_id));
  const quotes = Array.isArray(result.renewal_strategies) ? result.renewal_strategies : [];
  const renewalStrategies = quotes.filter(row => connected.has(row?.strategy_id) &&
    Number.isFinite(row.trust_score) && row.trust_score >= 0 && row.trust_score <= 100)
    .map(row => ({strategy_id:row.strategy_id, trust_score:row.trust_score}));
  const output = {ok:true, applications, periods, renewal_strategies:renewalStrategies};
  if (action.mode === 'submit') {
    if (!applications.some(row => row.application_id === result.application_id && row.account_id === action.account_id &&
        row.strategy_id === action.strategy_id)) throw apiError('BROKER_REGISTRY_UNAVAILABLE', 503);
    output.application_id = result.application_id;
  }
  return jsonResponse(output);
}

function publicBrokerServiceRow(row, ownerId, period) {
  if (typeof row?.application_id !== 'string' || !row.application_id.startsWith('QBA-') ||
      !BROKER_REQUEST_ID.test(row.application_id.slice(4)) || typeof row.account_id !== 'string' ||
      !BROKER_ACCOUNT_ID.test(row.account_id) || typeof row.strategy_id !== 'string' ||
      !BROKER_STRATEGY_ID.test(row.strategy_id) || ![3,6].includes(row.period_months) ||
      ![59,79,100].includes(row.tariff_level) || !Number.isFinite(row.amount) || row.amount <= 0 ||
      row.currency !== 'USD' || (row.owner_id !== undefined && row.owner_id !== ownerId)) {
    throw apiError('BROKER_REGISTRY_UNAVAILABLE', 503);
  }
  const result = {
    application_id:row.application_id, account_id:row.account_id, strategy_id:row.strategy_id,
    tariff_level:row.tariff_level, period_months:row.period_months, amount:row.amount, currency:row.currency, status:row.status
  };
  if (period) {
    if (!['Ожидает подключения','Активен','Предстоящий','Завершён'].includes(row.status)) throw apiError('BROKER_REGISTRY_UNAVAILABLE', 503);
    if (row.start === '' && row.end === '' && row.status === 'Ожидает подключения') return {...result, start:'', end:''};
    if (typeof row.start !== 'string' || typeof row.end !== 'string' || row.start > row.end) throw apiError('BROKER_REGISTRY_UNAVAILABLE', 503);
    return {...result, start:requiredDateOnly(row.start), end:requiredDateOnly(row.end)};
  }
  if (!['Заявка получена','Оплата поступила','Подключение выполнено'].includes(row.status) ||
      !Number.isFinite(row.trust_score) || row.trust_score < 0 || row.trust_score > 100 ||
      !['initial','renewal'].includes(row.request_type) || typeof row.created_at !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(row.created_at)) {
    throw apiError('BROKER_REGISTRY_UNAVAILABLE', 503);
  }
  return {...result, trust_score:row.trust_score, request_type:row.request_type, created_at:row.created_at};
}

async function handleEmailLink(request, env) {
  if (request.method !== 'POST') return methodNotAllowed('POST');
  if (request.headers.get('origin') !== new URL(request.url).origin ||
      request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    return jsonResponse({ok: false, error: 'INVALID_REQUEST'}, 403);
  }
  const {token, reference} = await readJson(request);
  const hex = /^[a-f0-9]{64}$/;
  if (typeof token !== 'string' || !hex.test(token) ||
      (reference !== undefined && (typeof reference !== 'string' || !hex.test(reference)))) {
    return jsonResponse({ok: false, error: 'INVALID_EMAIL_LINK'}, 400);
  }
  // Token-only invitations were issued by the original single-owner deployment.
  const result = await postProfileAction(env, {action: 'confirm_email_link', token, reference,
    legacy_owner: reference === undefined ? env.QUD_OWNER_ID : undefined});
  if (result.payload?.ok === false && result.response.ok && Number(result.payload.status) < 500) {
    return jsonResponse({ok: false, error: 'INVALID_EMAIL_LINK'}, 400);
  }
  if (!result.response.ok || result.payload?.ok !== true || result.payload.verified !== true) {
    return jsonResponse({ok: false, error: 'UPSTREAM_UNAVAILABLE'}, 502);
  }
  return jsonResponse({ok: true, verified: true});
}

async function handleOwnerProfile(request, env, session, checkedProfile) {
  const method = request.method;
  if (method !== 'GET' && method !== 'POST') return methodNotAllowed('GET, POST');
  if (request.headers.get('x-qud-profile-owner') !== session.owner_id) {
    return jsonResponse({ok: false, error: 'SESSION_CHANGED'}, 409);
  }
  if (method === 'GET') return jsonResponse({ok:true, profile:publicOwnerProfile(checkedProfile)});
  let mode = 'read';
  let name = '';
  let verificationToken;
  let enabled;
  if (method === 'POST') {
    if (request.headers.get('origin') !== new URL(request.url).origin ||
        request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
      return jsonResponse({ok: false, error: 'INVALID_REQUEST'}, 403);
    }
    const body = await readJson(request);
    mode = body.mode;
    if (mode === 'support_email') {
      enabled = body.enabled;
      if (typeof enabled !== 'boolean') return jsonResponse({ok: false, error: 'INVALID_CHOICE'}, 400);
    } else if (mode === 'verify_email') {
      verificationToken = body.token;
      if (typeof verificationToken !== 'string' || !/^[a-f0-9]{64}$/.test(verificationToken)) {
        return jsonResponse({ok: false, error: 'INVALID_EMAIL_LINK'}, 400);
      }
    } else {
      name = body.name;
      if (!['save', 'skip', 'edit'].includes(mode) || typeof name !== 'string' || name.length > 120) {
        return jsonResponse({ok: false, error: 'INVALID_CHOICE'}, 400);
      }
    }
  }
  const {response, payload} = await postProfileAction(env, {action: 'owner_profile',
    owner_id: session.owner_id, mode, name, enabled, token: verificationToken});
  const failure = normalizeUpstreamError({response, payload});
  if (failure) return failure;
  return jsonResponse({ok:true, profile:publicOwnerProfile(payload.profile)});
}

function publicOwnerProfile(p) {
  if (!p || typeof p.name !== 'string' || typeof p.chosen !== 'boolean' ||
      typeof p.email !== 'string' || typeof p.email_verified !== 'boolean' || typeof p.key_issued !== 'string') {
    throw apiError('INVALID_UPSTREAM_RESPONSE', 502);
  }
  const renewals = (Array.isArray(p.renewals) ? p.renewals : []).map(r => {
    if (!r || typeof r.id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(r.id) ||
        r.type !== 'Стандарт' || !['3 мес','6 мес'].includes(r.tariff) || !['scheduled','active','ended'].includes(r.state)) {
      throw apiError('INVALID_UPSTREAM_RESPONSE', 502);
    }
    const start = requiredDateOnly(r.start), end = requiredDateOnly(r.end);
    if (start > end) throw apiError('INVALID_UPSTREAM_RESPONSE', 502);
    return {id:r.id, type:r.type, tariff:r.tariff, start, end, state:r.state};
  });
  const open = p.open_renewal;
  if (open != null && (!open || typeof open.id !== 'string' ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(open.id) ||
      open.type !== 'Стандарт' || !['3 мес','6 мес'].includes(open.tariff))) {
    throw apiError('INVALID_UPSTREAM_RESPONSE', 502);
  }
  const openRenewal = open ? {id:open.id, type:open.type, tariff:open.tariff} : null;
  return {renewals, open_renewal:openRenewal, name: p.name, chosen: p.chosen, email: p.email,
    broker_account_active:p.broker_account_active === true, club_period_start:p.club_period_start ? requiredDateOnly(p.club_period_start) : '',
    club_period_end:p.club_period_end ? requiredDateOnly(p.club_period_end) : '', base_access_active:p.base_access_active === true,
    base_access_type:['Стандарт','Гостевой'].includes(p.base_access_type) ? p.base_access_type : '',
    base_period_start:p.base_period_start ? requiredDateOnly(p.base_period_start) : '', base_period_end:p.base_period_end ? requiredDateOnly(p.base_period_end) : '',
    access_active:p.access_active === true, period_start:p.period_start, period_end:p.period_end, tariff:p.tariff, access_type: ['Гостевой','Стандарт','Клубный'].includes(p.access_type) ? p.access_type : '', email_verified: p.email_verified, key_issued: p.key_issued, support_email: p.support_email === true};
}

async function postProfileAction(env, action) {
  const {secret} = requireUpstream(env);
  const url = new URL(env.QUD_OWNER_PROFILE_URL);
  if (url.origin !== 'https://script.google.com' || !/^\/macros\/s\/[\w-]+\/exec$/.test(url.pathname)) {
    throw apiError('PROFILE_NOT_CONFIGURED', 500);
  }
  const response = await fetch(url, {
    method: 'POST', headers: {'content-type': 'application/json'},
    body: JSON.stringify({...action, proxy_secret: secret})
  });
  const payload = await response.json();
  return {response, payload};
}

async function handleSession(request, env) {
  if (request.method === 'GET') {
    const session = await readSession(request, env);

    if (!session) {
      return jsonResponse({ ok: true, authenticated: false }, 200);
    }

    const permission = await postProfileAction(env,{action:'owner_profile',owner_id:session.owner_id,mode:'read'});
    const failure = normalizeUpstreamError(permission);
    if (failure) return failure;
    if (permission.payload?.profile?.owner_enabled !== true) return jsonResponse({ok:true,authenticated:false});
    return jsonResponse({
      ok: true,
      authenticated: true,
      owner_id: session.owner_id,
      expires_at: session.expires_at,
      ...(request.headers.get('x-qud-include-profile') === '1' ? {profile:publicOwnerProfile(permission.payload.profile)} : {})
    });
  }

  if (request.method === 'POST') {
    const rateKey = request.headers.get('cf-connecting-ip') || 'unknown';
    const blockedFor = rateLimitRemaining(rateKey);

    if (blockedFor > 0) {
      const retryAfter = Math.ceil(blockedFor / 1000);
      return jsonResponse(
        {
          ok: false,
          authenticated: false,
          error: 'TOO_MANY_ATTEMPTS',
          retry_after_seconds: retryAfter
        },
        429,
        { 'retry-after': String(retryAfter) }
      );
    }

    const body = await readJson(request);
    const suppliedKey = String(body.access_key || '').trim();
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const ownerIdentity = await resolveOwnerLogin(suppliedKey, email, env);

    if (!ownerIdentity) {
      recordLoginFailure(rateKey);
      return jsonResponse(
        { ok: false, authenticated: false, error: 'INVALID_ACCESS_KEY' },
        401
      );
    }

    loginFailures.delete(rateKey);
    const now = Math.floor(Date.now() / 1000);
    const session = {
      version: 1,
      owner_id: ownerIdentity.ownerId,
      issued_at: now,
      expires_at: Math.min(now + SESSION_TTL_SECONDS, ownerIdentity.until ?? Infinity)
    };

    const token = await createSessionToken(session, env);
    return jsonResponse(
      {
        ok: true,
        authenticated: true,
        owner_id: session.owner_id,
        expires_at: session.expires_at
      },
      200,
      { 'set-cookie': sessionCookie(token, session.expires_at - now) }
    );
  }

  if (request.method === 'DELETE') {
    return jsonResponse(
      { ok: true, authenticated: false },
      200,
      { 'set-cookie': sessionCookie('', 0) }
    );
  }

  return methodNotAllowed('GET, POST, DELETE');
}

async function handleStrategyList(env) {
  const upstream = await callUpstreamGet(env, { action: 'strategies' });
  const errorResponse = normalizeUpstreamError(upstream);
  if (errorResponse) return errorResponse;

  if (!Array.isArray(upstream.payload && upstream.payload.strategies)) {
    throw apiError('INVALID_UPSTREAM_RESPONSE', 502);
  }

  return jsonResponse({
    ok: true,
    strategies: upstream.payload.strategies.map(publicListStrategy)
  });
}

async function handleStrategyDetail(env, strategyId) {
  const upstream = await callUpstreamGet(env, {
    action: 'strategy',
    strategy_id: strategyId
  });
  const errorResponse = normalizeUpstreamError(upstream);
  if (errorResponse) return errorResponse;

  const payload = upstream.payload;
  if (
    !payload ||
    !payload.strategy ||
    !Array.isArray(payload.history)
  ) {
    throw apiError('INVALID_UPSTREAM_RESPONSE', 502);
  }

  const strategy = publicDetailStrategy(payload.strategy);
  if (strategy.strategy_id !== strategyId) {
    throw apiError('INVALID_UPSTREAM_RESPONSE', 502);
  }

  return jsonResponse({
    ok: true,
    strategy,
    history: payload.history.map(publicHistoryRow)
  });
}

/** Owner cookie is the only browser identity. Portfolio IDs never come from the client. */
async function handleOwnerPortfolio(request, env, session) {
  const identity = ownerPortfolioIdentity(session, env);
  const vpRequest = (method, fields) => requestOwnerVp(env, session.owner_id, identity, method, fields);
  const path = new URL(request.url).pathname;
  const portfolioPath = VP_API_PREFIX + 'portfolio';
  const strategiesPath = VP_API_PREFIX + 'strategies';
  const portfoliosPath = VP_API_PREFIX + 'portfolios';
  if (request.method === 'GET' && path === portfoliosPath) {
    return ownerVpResult(await vpRequest('GET', {action: 'portfolios'}));
  }
  if (request.method === 'GET' && path === portfolioPath) {
    return ownerVpResult(await vpRequest('GET', {
      action: 'portfolio'
    }));
  }
  if (request.method === 'GET' && path === strategiesPath) {
    return ownerVpResult(await vpRequest('GET', {
      action: 'strategies'
    }));
  }
  if (request.method === 'POST' && path === portfolioPath) {
    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin)
      throw apiError('FORBIDDEN_ORIGIN', 403);
    const body = await readJson(request);
    if (!body || typeof body !== 'object' || Array.isArray(body))
      throw apiError('INVALID_JSON', 400);
    const strategyId = String(body.strategy_id || '').trim();
    const period = String(body.period_code || body.period || '').trim();
    const key = String(body.idempotency_key || '').trim();
    const amount = Number(body.allocated_balance_usd ?? body.start_balance_usd);
    const limit = Number(body.max_drawdown_limit_pct);
    if (!strategyId || strategyId.length > 128 || !period || !key || key.length > 128 ||
        !Number.isFinite(amount) || !Number.isFinite(limit))
      throw apiError('INVALID_OBSERVATION', 400);
    return ownerVpResult(await vpRequest('POST', {
      action: 'create_strategy_request', strategy_id: strategyId,
      allocated_balance_usd: amount, max_drawdown_limit_pct: limit,
      period_code: period, idempotency_key: key
    }));
  }
  return jsonResponse({ok:false,error:'NOT_FOUND'},404);
}

function ownerPortfolioIdentity(session, env) {
  let map;
  try { map = JSON.parse(String(env.QUD_OWNER_VP_IDENTITY_MAP || '')); }
  catch { throw apiError('VP_IDENTITY_NOT_CONFIGURED', 503); }
  if (!map || typeof map !== 'object' || Array.isArray(map))
    throw apiError('VP_IDENTITY_NOT_CONFIGURED', 503);
  const ownerId = session.owner_id;
  const personal = /^QUD-[a-f0-9]{32}$/.test(ownerId)
    ? {subscriberId: 'QSUB-O-' + ownerId.slice(4), portfolioId: 'QVP-O-' + ownerId.slice(4)} : null;
  const entry = map[ownerId];
  const subscriberId = String(entry?.subscriber_id || '').trim();
  const portfolioId = String(entry?.portfolio_id || '').trim();
  const primary = ownerId === (env.QUD_OWNER_ID || 'TEST-OWNER-001');
  const reserved = subscriberId.startsWith('QSUB-O-') || portfolioId.startsWith('QVP-O-');
  const shared = !primary && Object.entries(map).some(([owner, other]) => owner !== ownerId &&
    (String(other?.subscriber_id || '').trim() === subscriberId ||
     String(other?.portfolio_id || '').trim() === portfolioId));
  if (subscriberId && portfolioId && !shared && !reserved)
    return {subscriberId, portfolioId, personal};
  if (personal) return {...personal, personal};
  throw apiError('VP_IDENTITY_NOT_CONFIGURED', 503);
}

async function requestOwnerVp(env, ownerId, identity, method, fields) {
  const list = fields.action === 'portfolios';
  async function requestFor(pair) {
    const params = {...fields, subscriber_id: pair.subscriberId};
    if (!list) params.portfolio_id = pair.portfolioId;
    const result = await ownerVpUpstream(env, method, params);
    if (list && result?.ok) {
      const rows = Array.isArray(result.portfolios) ? result.portfolios : result.items;
      if (!Array.isArray(rows)) throw apiError('INVALID_VP_RESPONSE', 502);
      const own = rows.filter(row => String(row.portfolio_id) === pair.portfolioId);
      return {...result, portfolios: own, items: own};
    }
    return result;
  }
  const result = await requestFor(identity);
  const missing = (list && result?.ok === true && result.portfolios.length === 0) ||
    (result?.ok === false && result.error === 'PORTFOLIO_NOT_FOUND' && Number(result.status) === 404);
  if (!identity.personal || !missing) return result;
  // Only a definite missing portfolio can trigger provisioning or replay.
  const {response, payload} = await postProfileAction(env, {action: 'ensure_owner_portfolio', owner_id: ownerId});
  if (!response.ok || payload?.ok !== true || payload.portfolio_id !== identity.personal.portfolioId ||
      payload.subscriber_id !== identity.personal.subscriberId)
    throw apiError('VP_PROVISIONING_UNAVAILABLE', 503);
  return requestFor(identity.personal);
}

function ownerVpUpstreamConfig(env) {
  const value=String(env.QUD_VP_APPS_SCRIPT_URL || '').trim();
  const secret=String(env.QUD_VP_PROXY_SECRET || '').trim();
  let url;
  try { url=new URL(value); } catch { throw apiError('VP_UPSTREAM_NOT_CONFIGURED',503); }
  if(url.protocol!=='https:' || url.hostname!=='script.google.com' ||
      !/^\/macros\/s\/[^/]+\/exec$/.test(url.pathname) || !secret)
    throw apiError('VP_UPSTREAM_NOT_CONFIGURED',503);
  return {url,secret};
}

async function ownerVpUpstream(env, method, fields) {
  const upstream=ownerVpUpstreamConfig(env);
  const url=new URL(upstream.url);
  const options={method,redirect:'follow',headers:{accept:'application/json'}};
  if(method==='GET') {
    Object.entries(fields).forEach(([name,value])=>url.searchParams.set(name,String(value)));
    url.searchParams.set('proxy_secret',upstream.secret);
  } else {
    options.headers['content-type']='application/json';
    options.body=JSON.stringify({...fields,proxy_secret:upstream.secret});
  }
  const response=await fetch(url.toString(),options);
  if(!response.ok) throw apiError('VP_UPSTREAM_UNAVAILABLE',502);
  try { return await response.json(); }
  catch { throw apiError('INVALID_VP_RESPONSE',502); }
}

function ownerVpResult(result) {
  if (!result || typeof result !== 'object' || typeof result.ok !== 'boolean')
    throw apiError('INVALID_VP_RESPONSE',502);
  const status=result.ok ? 200 : Number(result.status);
  return jsonResponse(result,result.ok ? 200 :
    (Number.isInteger(status) && status>=400 && status<=499 ? status : 502));
}

async function callUpstreamGet(env, params) {
  const upstream = requireUpstream(env);
  const url = new URL(upstream.url);

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, String(value));
  }
  url.searchParams.set('proxy_secret', upstream.secret);

  const response = await fetch(url.toString(), {
    method: 'GET',
    redirect: 'follow',
    headers: { accept: 'application/json' }
  });
  let payload;

  try {
    payload = await response.json();
  } catch {
    throw apiError('INVALID_UPSTREAM_RESPONSE', 502);
  }

  return { response, payload };
}

function normalizeUpstreamError(upstream) {
  if (!upstream.response.ok) {
    return jsonResponse({ ok: false, error: 'UPSTREAM_UNAVAILABLE' }, 502);
  }

  const payload = upstream.payload;
  if (!payload || payload.ok !== false) return null;

  const status = normalizeUpstreamStatus(payload.status);
  const code = safeUpstreamErrorCode(payload.error);

  // Proxy authentication and internal data errors are deployment concerns,
  // not browser authentication errors. Do not expose their internal codes.
  if (status === 401 || status >= 500) {
    return jsonResponse({ ok: false, error: 'UPSTREAM_UNAVAILABLE' }, 502);
  }

  return jsonResponse({ ok: false, error: code }, status);
}

function publicListStrategy(value) {
  const row = requiredObject(value);

  return {
    strategy_id: requiredStrategyId(row.strategy_id),
    trust_score: requiredNumber(row.trust_score),
    trust_zone: requiredText(row.trust_zone),
    win_ratio_pct: requiredNumber(row.win_ratio_pct),
    history_weeks_count: requiredNumber(row.history_weeks_count),
    data_period_end: requiredDateOnly(row.data_period_end),
    data_status: requiredText(row.data_status)
  };
}

function publicDetailStrategy(value) {
  const row = requiredObject(value);

  return {
    strategy_id: requiredStrategyId(row.strategy_id),
    trust_score: requiredNumber(row.trust_score),
    trust_zone: requiredText(row.trust_zone),
    history_weeks_count: requiredNumber(row.history_weeks_count),
    closed_trades_total: requiredNumber(row.closed_trades_total),
    strategy_return_since_start_pct: requiredNumber(
      row.strategy_return_since_start_pct
    ),
    max_drawdown_since_start_pct: optionalNumber(
      row.max_drawdown_since_start_pct
    ),
    win_ratio_pct: requiredNumber(row.win_ratio_pct),
    profit_factor: optionalNumber(row.profit_factor),
    average_risk_pct: optionalNumber(row.average_risk_pct),
    sl_safe_pct: optionalNumber(row.sl_safe_pct),
    risk_cv_pct: optionalNumber(row.risk_cv_pct),
    data_period_end: requiredDateOnly(row.data_period_end),
    data_status: requiredText(row.data_status)
  };
}

function publicHistoryRow(value) {
  const row = requiredObject(value);
  const periodStart = requiredDateOnly(row.period_start);
  const periodEnd = requiredDateOnly(row.period_end);

  if (periodStart > periodEnd) {
    throw apiError('INVALID_UPSTREAM_RESPONSE', 502);
  }

  return {
    period_start: periodStart,
    period_end: periodEnd,
    period_return_pct: requiredNumber(row.period_return_pct),
    strategy_return_since_start_pct: requiredNumber(
      row.strategy_return_since_start_pct
    ),
    closed_trades_period: requiredNumber(row.closed_trades_period),
    trust_score_snapshot: row.closed_trades_period === 0 &&
      row.trust_score_snapshot === null && row.trust_zone_snapshot === 'NO_TRADES'
        ? null : requiredNumber(row.trust_score_snapshot),
    trust_zone_snapshot: requiredText(row.trust_zone_snapshot)
  };
}

function strategyIdFromPath(pathname) {
  const prefix = `${STRATEGIES_PATH}/`;
  if (!pathname.startsWith(prefix)) return '';

  const encoded = pathname.slice(prefix.length);
  if (!encoded || encoded.includes('/')) return '';

  let decoded;
  try {
    decoded = decodeURIComponent(encoded);
  } catch {
    throw apiError('INVALID_STRATEGY_ID', 400);
  }

  return requiredStrategyId(decoded);
}

function requiredStrategyId(value) {
  const strategyId = String(value || '').trim().toUpperCase();
  if (!/^QST-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(strategyId)) {
    throw apiError('INVALID_STRATEGY_ID', 400);
  }
  return strategyId;
}

function requiredObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw apiError('INVALID_UPSTREAM_RESPONSE', 502);
  }
  return value;
}

function requiredText(value) {
  const text = String(value === null || value === undefined ? '' : value)
    .trim();
  if (!text) throw apiError('INVALID_UPSTREAM_RESPONSE', 502);
  return text;
}

function requiredNumber(value) {
  if (value === '' || value === null || value === undefined) {
    throw apiError('INVALID_UPSTREAM_RESPONSE', 502);
  }

  const number = Number(value);
  if (!Number.isFinite(number)) {
    throw apiError('INVALID_UPSTREAM_RESPONSE', 502);
  }
  return number;
}

function optionalNumber(value) {
  if (value === '' || value === null || value === undefined) return null;
  return requiredNumber(value);
}

function requiredDateOnly(value) {
  const text = String(value || '').trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) throw apiError('INVALID_UPSTREAM_RESPONSE', 502);

  const date = new Date(`${text}T00:00:00Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== text
  ) {
    throw apiError('INVALID_UPSTREAM_RESPONSE', 502);
  }
  return text;
}

function requireUpstream(env) {
  const value = String(env.QUD_OWNER_APPS_SCRIPT_URL || '').trim();
  const secret = String(env.QUD_OWNER_PROXY_SECRET || '').trim();
  let url;

  try {
    url = new URL(value);
  } catch {
    throw apiError('UPSTREAM_NOT_CONFIGURED', 500);
  }

  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'script.google.com' ||
    !/^\/macros\/s\/[^/]+\/exec$/.test(url.pathname) ||
    !secret
  ) {
    throw apiError('UPSTREAM_NOT_CONFIGURED', 500);
  }

  return { url: url.toString(), secret };
}

function requiredEnv(env, name) {
  const value = String(env[name] || '').trim();
  if (!value) throw apiError(`${name}_NOT_CONFIGURED`, 500);
  return value;
}

async function resolveOwnerLogin(key, email, env) {
  const legacy = authenticateOwnerAccessKey(key, env);
  if (legacy && !email) return legacy; // Existing key-only clients.
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  if (legacy) {
    const {response,payload} = await postProfileAction(env,{action:'owner_profile', mode:'read', owner_id:legacy.ownerId});
    if (!response.ok || payload?.ok !== true) throw apiError('UPSTREAM_UNAVAILABLE',502);
    return payload.profile?.owner_enabled === true && payload.profile.email?.trim().toLowerCase() === email ? legacy : null;
  }
  if (key.length !== 10) return null;
  const {response,payload} = await postProfileAction(env,{action:'pilot_login', email, access_key:key});
  if (!response.ok || payload?.ok !== true) throw apiError('UPSTREAM_UNAVAILABLE',502);
  const login = payload.login;
  if (login === null) return null;
  if (!/^(TEST-OWNER-002|QUD-[a-f0-9]{32})$/.test(login?.owner_id) || (login.until !== undefined && !Number.isSafeInteger(login.until))) throw apiError('INVALID_UPSTREAM_RESPONSE',502);
  return login.until === undefined || login.until > Date.now()/1000 ? {ownerId:login.owner_id,until:login.until} : null;
}

function authenticateOwnerAccessKey(suppliedKey, env) {
  const expectedKey = requiredEnv(env, 'QUD_OWNER_ACCESS_KEY');
  const ownerId = String(env.QUD_OWNER_ID || 'TEST-OWNER-001').trim();

  if (!ownerId) {
    throw apiError('QUD_OWNER_ID_NOT_CONFIGURED', 500);
  }

  if (
    suppliedKey.length > 512 ||
    !constantTimeEqual(suppliedKey, expectedKey)
  ) {
    return null;
  }

  return { ownerId };
}

async function readSession(request, env) {
  const cookie = parseCookies(request.headers.get('cookie') || '')[COOKIE_NAME];
  if (!cookie) return null;

  const dot = cookie.lastIndexOf('.');
  if (dot <= 0) return null;

  const payloadPart = cookie.slice(0, dot);
  const signaturePart = cookie.slice(dot + 1);
  const expected = await signText(payloadPart, sessionSigningSecret(env));
  if (!constantTimeEqual(signaturePart, expected)) return null;

  try {
    const session = JSON.parse(base64UrlDecode(payloadPart));
    const now = Math.floor(Date.now() / 1000);

    if (session.version !== 1) return null;
    if (!session.owner_id) return null;
    if (!session.expires_at || Number(session.expires_at) <= now) return null;
    return session;
  } catch {
    return null;
  }
}

async function createSessionToken(session, env) {
  const payloadPart = base64UrlEncode(JSON.stringify(session));
  const signature = await signText(payloadPart, sessionSigningSecret(env));
  return `${payloadPart}.${signature}`;
}

function sessionSigningSecret(env) {
  const secret = String(
    env.QUD_OWNER_SESSION_SECRET || env.QUD_OWNER_ACCESS_KEY || ''
  ).trim();
  if (!secret) throw apiError('SESSION_SECRET_NOT_CONFIGURED', 500);
  return secret;
}

async function signText(value, secret) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(value)
  );
  return bytesToBase64Url(new Uint8Array(signature));
}

function sessionCookie(value, maxAge) {
  const encoded = encodeURIComponent(value);
  return `${COOKIE_NAME}=${encoded}; Path=/owner; Max-Age=${maxAge}; ` +
    'HttpOnly; Secure; SameSite=Strict';
}

function parseCookies(header) {
  return header.split(';').reduce(function(result, part) {
    const separator = part.indexOf('=');
    if (separator < 0) return result;

    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(value);
      } catch {
        result[key] = '';
      }
    }
    return result;
  }, {});
}

function rateLimitRemaining(key) {
  const now = Date.now();
  const entry = loginFailures.get(key);
  if (!entry) return 0;

  if (now - entry.startedAt >= LOGIN_WINDOW_MS) {
    loginFailures.delete(key);
    return 0;
  }

  if (entry.count < LOGIN_MAX_FAILURES) return 0;
  return LOGIN_WINDOW_MS - (now - entry.startedAt);
}

function recordLoginFailure(key) {
  const now = Date.now();
  const current = loginFailures.get(key);

  if (!current || now - current.startedAt >= LOGIN_WINDOW_MS) {
    loginFailures.set(key, { count: 1, startedAt: now });
    return;
  }

  current.count += 1;
  loginFailures.set(key, current);
}

function constantTimeEqual(left, right) {
  const first = new TextEncoder().encode(String(left));
  const second = new TextEncoder().encode(String(right));
  const length = Math.max(first.length, second.length);
  let difference = first.length ^ second.length;

  for (let index = 0; index < length; index += 1) {
    difference |= (first[index] || 0) ^ (second[index] || 0);
  }

  return difference === 0;
}

function base64UrlEncode(value) {
  return bytesToBase64Url(new TextEncoder().encode(value));
}

function base64UrlDecode(value) {
  const padding = '='.repeat((4 - value.length % 4) % 4);
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/') + padding;
  const binary = atob(base64);
  const bytes = Uint8Array.from(binary, function(character) {
    return character.charCodeAt(0);
  });
  return new TextDecoder().decode(bytes);
}

function bytesToBase64Url(bytes) {
  let binary = '';
  bytes.forEach(function(byte) {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function readJson(request) {
  try {
    const value = await request.json();
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw apiError('INVALID_JSON', 400);
    }
    return value;
  } catch {
    throw apiError('INVALID_JSON', 400);
  }
}

function normalizeUpstreamStatus(value) {
  const status = Number(value);
  if (!Number.isInteger(status) || status < 400 || status > 599) return 502;
  return status;
}

function safeUpstreamErrorCode(value) {
  const code = String(value || 'UPSTREAM_ERROR');
  return /^[A-Z0-9_-]{2,100}$/.test(code) ? code : 'UPSTREAM_ERROR';
}

function methodNotAllowed(allow) {
  return jsonResponse({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, {
    allow
  });
}

function apiError(code, status) {
  const error = new Error(code);
  error.code = code;
  error.status = status;
  return error;
}

function safeErrorCode(error) {
  const value = String(
    error && (error.code || error.message) || 'INTERNAL_ERROR'
  );
  return /^[A-Z0-9_-]{2,100}$/.test(value)
    ? value
    : 'INTERNAL_ERROR';
}

function normalizeHttpStatus(value) {
  const status = Number(value);
  return Number.isInteger(status) && status >= 400 && status <= 599
    ? status
    : 500;
}

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders }
  });
}
