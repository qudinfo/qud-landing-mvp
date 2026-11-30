const QUD_OWNER_PROFILE_DEFAULT_SHEET = '1UF3oZAUeW-bnwHTy5gWE1qn2d-mjmq8pH0cBUemTNqM'; // Set privately at deployment or use the script property.
// The spreadsheet ID is configured only in the deployed Apps Script project.
function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    qudOwnerApiAssertProxySecret_({parameter: {proxy_secret: body.proxy_secret}});
    if (body.action !== 'community_count' && body.action !== 'owner_profile' && body.action !== 'confirm_email_link' && body.action !== 'pilot_login' && body.action !== 'claim_invitation' && body.action !== 'owner_support' && body.action !== 'ensure_owner_portfolio') throw qudOwnerApiError_('NOT_FOUND', 404);
    const sheetId = PropertiesService.getScriptProperties().getProperty('QUD_OWNER_SERVICE_SHEET_ID') || QUD_OWNER_PROFILE_DEFAULT_SHEET;
    const sheet = SpreadsheetApp.openById(sheetId).getSheetByName('Владельцы');
    if (!sheet) throw qudOwnerApiError_('PROFILE_CONFIGURATION', 500);
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      if (body.action === 'community_count') {
        return qudOwnerApiJson_({ok: true, count: qudCommunityCount_(sheet)});
      }
      if (body.action === 'ensure_owner_portfolio') {
        return qudOwnerApiJson_(qudEnsureOwnerPortfolio_(sheet, body.owner_id));
      }
      if (body.action === 'owner_support') {
        const result = qudOwnerSupport_(sheet, body);
        SpreadsheetApp.flush();
        return qudOwnerApiJson_(result);
      }
      if (body.action === 'claim_invitation') {
        return qudOwnerApiJson_({ok:true, ...qudClaimInvitation_(sheet,body)});
      }
      if (body.action === 'pilot_login') {
        const login = qudPilotLogin_(sheet, body);
        return qudOwnerApiJson_({ok:true, login:login});
      }
      if (body.action === 'confirm_email_link') {
        const ownerId = qudEmailLinkOwner_(sheet, body);
        qudOwnerProfileRow_(sheet, {owner_id: ownerId, mode: 'verify_email', token: body.token});
        SpreadsheetApp.flush();
        return qudOwnerApiJson_({ok: true, verified: true});
      }
      const profile = qudOwnerProfileRow_(sheet, body);
      if (/^(TEST-OWNER-002|QUD-[a-f0-9]{32})$/.test(body.owner_id) && body.mode === 'read') qudPilotFirstVisit_(sheet,body.owner_id,profile.email);
      SpreadsheetApp.flush();
      return qudOwnerApiJson_({ok: true, profile: profile});
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    return qudOwnerApiErrorResponse_(error);
  }
}

function qudOwnerProfileRow_(sheet, body) {
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  function column(label) {
    const n = headers.indexOf(label);
    if (n < 0 || headers.lastIndexOf(label) !== n) throw qudOwnerApiError_('PROFILE_CONFIGURATION', 500);
    return n;
  }
  const id = column('Owner ID');
  const name = column('Имя для обращения');
  const choice = column('Дата выбора имени или пропуска');
  const email = column('Email владельца');
  const verified = column('Почта подтверждена (дата)');
  const issued = column('Дата выдачи ключа');
  if (choice !== name + 1) throw qudOwnerApiError_('PROFILE_CONFIGURATION', 500);
  if (typeof body.owner_id !== 'string' || !body.owner_id.trim()) throw qudOwnerApiError_('PROFILE_UNAVAILABLE', 404);
  const count = sheet.getLastRow() - 1;
  const ids = count > 0 ? sheet.getRange(2, id + 1, count, 1).getValues() : [];
  const matches = [];
  ids.forEach((cell, index) => { if (String(cell[0]).trim() === body.owner_id) matches.push(index + 2); });
  if (matches.length !== 1) throw qudOwnerApiError_('PROFILE_UNAVAILABLE', matches.length ? 409 : 404);
  const row = matches[0];
  const values = sheet.getRange(row, 1, 1, headers.length).getValues()[0];
  let currentName = String(values[name] || '');
  let chosen = Boolean(values[choice]);
  const preference = 'Почтовые уведомления поддержки';
  let prefCol = headers.indexOf(preference);
  if (prefCol !== headers.lastIndexOf(preference)) throw qudOwnerApiError_('PROFILE_CONFIGURATION', 500);
  const address = String(values[email] || '').trim().toLowerCase();
  let notices = Boolean(values[verified] && address && values[prefCol] === address);
  if (body.mode === 'support_email') {
    if (typeof body.enabled !== 'boolean' || (body.enabled && (!address || !values[verified]))) {
      throw qudOwnerApiError_('INVALID_CHOICE', 400);
    }
    if (prefCol < 0) {
      prefCol = headers.length;
      sheet.getRange(1, prefCol + 1).setValue(preference);
    }
    sheet.getRange(row, prefCol + 1).setValue(body.enabled ? address : '');
    notices = body.enabled;
  } else if (body.mode === 'verify_email') {
    values[verified] = qudVerifyOwnerEmail_(sheet, row, verified + 1, values[verified],
      body.owner_id, String(values[email]).trim().toLowerCase(), body.token);
  } else if (body.mode !== 'read') {
    const edit = body.mode === 'edit';
    if (!edit && body.mode !== 'skip' && body.mode !== 'save') throw qudOwnerApiError_('INVALID_CHOICE', 400);
    const value = typeof body.name === 'string' ? body.name.trim() : null;
    if (value === null || (body.mode === 'save' && !value) || (body.mode === 'skip' && value) ||
        (value && !/^[\p{L}][\p{L}\p{M} ’'\-]{0,59}$/u.test(value))) throw qudOwnerApiError_('INVALID_NAME', 400);
    if (edit || !chosen) {
      // One operation for both fields. Preserve the first choice date on later edits.
      sheet.getRange(row, name + 1, 1, 2).setValues([[value, values[choice] || new Date()]]);
      currentName = value;
      chosen = true;
    }
  }
  return {...qudAccessPeriod_(sheet.getParent(), body.owner_id, values[headers.indexOf('Статус доступа')]), name: currentName, chosen: chosen, support_email: notices, email: String(values[email] || ''),
    email_verified: Boolean(values[verified]), key_issued: String(values[issued] instanceof Date ? values[issued].toISOString() : values[issued] || '')};
}


// New links identify an issuance record. The secret is still verified against
// the latest issuance, the current email and the owner under the same lock.
function qudEmailLinkOwner_(sheet, body) {
  if (!/^[a-f0-9]{64}$/.test(body.token || '')) throw qudOwnerApiError_('INVALID_EMAIL_LINK', 400);
  if (!body.reference && body.legacy_owner) return body.legacy_owner;
  if (!/^[a-f0-9]{64}$/.test(body.reference || '')) throw qudOwnerApiError_('INVALID_EMAIL_LINK', 400);
  const log = sheet.getParent().getSheetByName('История доступа');
  if (!log) throw qudOwnerApiError_('PROFILE_CONFIGURATION', 500);
  const count = log.getLastRow() - 1;
  if (count > 0) {
    const match = log.getRange(2, 1, count, 1).createTextFinder('EM-' + body.reference)
      .matchEntireCell(true).matchCase(true).findAll();
    if (match.length === 1) return String(log.getRange(match[0].getRow(), 2).getValue());
  }
  throw qudOwnerApiError_('INVALID_EMAIL_LINK', 400);
}

function qudVerifyOwnerEmail_(sheet, row, column, confirmed, ownerId, email, token) {
  function invalidLink() { return qudOwnerApiError_('INVALID_EMAIL_LINK', 400); }
  if (!email || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw invalidLink();
  const log = sheet.getParent().getSheetByName('История доступа');
  const headers = ['ID события','Owner ID','Дата и время','Действие','Кто выполнил','Результат'];
  if (!log || log.getRange(1, 1, 1, 6).getValues()[0].some((value, i) => value !== headers[i])) {
    throw qudOwnerApiError_('PROFILE_CONFIGURATION', 500);
  }
  const length = log.getLastRow() - 1;
  const entries = length > 0 ? log.getRange(2, 1, length, 6).getValues() : [];
  let index = entries.length - 1;
  while (index >= 0 && !(entries[index][1] === ownerId && entries[index][3] === 'Подтверждение почты')) index--;
  if (index < 0) throw invalidLink();
  const event = entries[index];
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    [ownerId, email, token].join('\n'), Utilities.Charset.UTF_8);
  const expected = 'EM-' + digest.map(byte => ('0' + (byte & 255).toString(16)).slice(-2)).join('');
  if (!qudOwnerApiConstantTimeEqual_(String(event[0]), expected)) throw invalidLink();
  if (event[5] === 'Подтверждено' && confirmed) return confirmed;
  const start = new Date(event[2]).getTime();
  const age = Date.now() - start;
  if (event[5] !== 'Ожидает подтверждения' || !Number.isFinite(age) || age < 0 || age > 86400000) throw invalidLink();
  const date = confirmed || new Date();
  if (!confirmed) {
    sheet.getRange(row, column).setValue(date);
    SpreadsheetApp.flush();
  }
  log.getRange(index + 2, 6).setValue('Подтверждено');
  return date;
}


function qudPilotLogin_(owners, body) {
  const verified = qudInvitationLogin_(body.email, body.access_key);
  if (!verified || !/^(TEST-OWNER-002|QUD-[a-f0-9]{32})$/.test(verified.owner)) return null;
  const book = owners.getParent();
  const rows = owners.getDataRange().getValues().slice(1).filter(r => r[0] === verified.owner || r[1] === body.email);
  if (rows.length !== 1 || rows[0][0] !== verified.owner || rows[0][1] !== body.email || rows[0][3] !== 'Активен') return null;
  const periods = book.getSheetByName('Периоды доступа').getDataRange().getValues().slice(1)
    .filter(r => r[4] === verified.request);
  if (periods.length !== 1 || periods[0][0] !== verified.owner) return null;
  const [, ,start,end] = periods[0];
  if (!(start instanceof Date) || !(end instanceof Date)) return null;
  const text = d => Utilities.formatDate(d,book.getSpreadsheetTimeZone(),'yyyy-MM-dd');
  const tz = 'Europe/Kirov';
  const today = Utilities.formatDate(new Date(),tz,'yyyy-MM-dd');
  if (today < text(start) || today > text(end)) return null;
  const until = Utilities.parseDate(text(end)+' 23:59:59',tz,'yyyy-MM-dd HH:mm:ss').getTime() / 1000 + 1;
  return {owner_id:verified.owner, until:until};
}

function qudPilotFirstVisit_(owners, ownerId, email) {
  const sheet = owners.getParent().getSheetByName('Выдача доступа');
  const rows = sheet.getDataRange().getValues();
  if (rows[0][8] !== 'Owner ID' || rows[0][10] !== 'Первый вход') return;
  const matches = rows.map((r,i)=>({r,i})).filter(o=>o.r[8]===ownerId && o.r[1]===email);
  if (matches.length===1 && !matches[0].r[10]) sheet.getRange(matches[0].i+1,11).setValue(new Date());
}

// A claimed invitation records both dates and the active status on the owner row.
function qudCommunityCount_(sheet) {
  const fields = ['Owner ID', 'Email владельца', 'Почта подтверждена (дата)', 'Статус доступа', 'Дата выдачи ключа'];
  const header = sheet.getRange(1, 1, 1, fields.length).getValues()[0];
  if (fields.some((name, i) => name !== header[i])) throw qudOwnerApiError_('PROFILE_CONFIGURATION', 500);
  const length = sheet.getLastRow() - 1;
  if (length <= 0) return 0;
  const ids = sheet.getRange(2, 1, length, 1).getValues();
  const states = sheet.getRange(2, 3, length, 3).getValues();
  const active = new Set();
  ids.forEach(([id], i) => {
    const [verified, status, issued] = states[i];
    if (/^QUD-[a-f0-9]{32}$/.test(id) && status === 'Активен' && verified && issued) active.add(id);
  });
  return active.size;
}

function qudAccessPeriod_(book, owner, status) {
  const periods = book.getSheetByName('Периоды доступа');
  if (!periods || periods.getLastRow() < 2)
    return {owner_enabled:status === 'Активен',access_active:false,access_type:'',period_start:'',period_end:'',tariff:''};
  const zone = book.getSpreadsheetTimeZone();
  const day = value => value instanceof Date ? Utilities.formatDate(value, zone, 'yyyy-MM-dd')
    : typeof value === 'number' ? new Date((value - 25569) * 86400000).toISOString().slice(0, 10) : '';
  const today = day(new Date());
  const rows = periods && periods.getLastRow() > 1
    ? periods.getDataRange().getValues().slice(1).filter(row => row[0] === owner)
      .map(row => ({type:row[1], start:day(row[2]), end:day(row[3]), tariff:row[5]}))
      .filter(row => row.start && row.end && row.start <= row.end).sort((a,b)=>a.start.localeCompare(b.start)) : [];
  const active = rows.filter(row => row.start <= today && today <= row.end);
  const shown = active[0] || rows.find(row=>row.start > today) || rows[rows.length-1];
  const type = shown?.type === 'Акция QUD' ? 'Гостевой' : shown?.type === 'Стандартный' ? 'Стандарт' : shown?.type;
  return {owner_enabled:status === 'Активен', access_active:status === 'Активен' && active.length === 1,
    access_type:type || '', period_start:shown?.start || '', period_end:shown?.end || '',
    tariff:type === 'Гостевой' ? 'Без оплаты' : type === 'Клубный' ? 'Персонально' : shown?.tariff || ''};
}
