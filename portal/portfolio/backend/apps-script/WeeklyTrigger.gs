const QUD_VP_SCHEDULE_CONFIG = Object.freeze({
  handler: 'runQudVirtualPortfolioScheduledUpdate',
  hourUtc: 5,
  minuteUtc: 0,
  timeZone: 'Etc/UTC',
  lagMs: 30 * 60 * 1000
});

function runQudVirtualPortfolioScheduledUpdate() {
  return vpw_poll_(false);
}

function vpw_poll_(monitorLag) {
  const checkedAtUtc = new Date().toISOString();
  const state = vpw_scheduleState_();
  const result = state.hasWork ? runQudVirtualPortfolioWeeklyUpdate() : {
    ok: true, skipped: true, reason: 'NO_NEW_COMPLETED_PERIODS_OR_EXPIRATIONS'
  };
  // Only alert for unresolved delays, never for a successful catch-up.
  if (monitorLag) vpw_checkLag_(state.hasWork ? vpw_scheduleState_() : state);
  if (!result.skipped) {
    console.log(JSON.stringify({applied: result.applied_strategy_periods,
      newSnapshots: result.created_portfolio_snapshots, pending: result.pending_observations}));
  }
  result.scheduled = true;
  result.checked_at_utc = checkedAtUtc;
  return result;
}

function installQudVirtualPortfolioDailyTrigger() {
  removeQudVirtualPortfolioDailyTrigger();

  ScriptApp.newTrigger(QUD_VP_SCHEDULE_CONFIG.handler)
    .timeBased()
    .atHour(QUD_VP_SCHEDULE_CONFIG.hourUtc)
    .nearMinute(QUD_VP_SCHEDULE_CONFIG.minuteUtc)
    .everyDays(1)
    .inTimezone(QUD_VP_SCHEDULE_CONFIG.timeZone)
    .create();

  ScriptApp.newTrigger('runQudVirtualPortfolioWeekendUpdate')
    .timeBased().everyMinutes(15).create();
  return getQudVirtualPortfolioDailyTriggerStatus();
}

function runQudVirtualPortfolioWeekendUpdate() {
  // Retain the installed handler name. It polls every 15 minutes on all seven days.
  return vpw_poll_(true);
}

function removeQudVirtualPortfolioDailyTrigger() {
  let removed = 0;

  ScriptApp.getProjectTriggers().forEach((trigger) => {
    if (![QUD_VP_SCHEDULE_CONFIG.handler,'runQudVirtualPortfolioWeekendUpdate'].includes(trigger.getHandlerFunction())) return;
    ScriptApp.deleteTrigger(trigger);
    removed += 1;
  });

  return {
    ok: true,
    removed_triggers: removed
  };
}

function getQudVirtualPortfolioDailyTriggerStatus() {
  const all = ScriptApp.getProjectTriggers();
  const poll = all.filter(t => t.getHandlerFunction() === 'runQudVirtualPortfolioWeekendUpdate');
  const triggers = all
    .filter((trigger) => (
      trigger.getHandlerFunction() === QUD_VP_SCHEDULE_CONFIG.handler
    ));

  return {
    ok: true,
    installed: triggers.length === 1,
    weekend_poll_installed: poll.length === 1, // compatibility with previous status consumers
    polling_installed: poll.length === 1,
    polling_minutes: 15,
    polling_days: 7,
    trigger_count: triggers.length,
    handler: QUD_VP_SCHEDULE_CONFIG.handler,
    target_time_utc: '05:00',
    scheduling_precision: 'APPROX_PLUS_MINUS_15_MINUTES',
    time_zone: QUD_VP_SCHEDULE_CONFIG.timeZone,
    trigger_ids: triggers.map((trigger) => trigger.getUniqueId())
  };
}

function vpw_hasScheduledWork_() {
  return vpw_scheduleState_().hasWork;
}

function vpw_scheduleState_() {
  const recovery = PropertiesService.getScriptProperties().getKeys().some(
    key => key.startsWith('VP_PENDING_OBSERVATION:'));
  const spreadsheet = SpreadsheetApp.openById(QUD_VP_WEEKLY_CONFIG.spreadsheetId);

  const requestTable = vpw_readTable_(
    vpw_sheet_(spreadsheet, QUD_VP_WEEKLY_CONFIG.sheets.requests)
  );

  const sourcePeriodTable = vpw_readTable_(
    vpw_sheet_(spreadsheet, QUD_VP_WEEKLY_CONFIG.sheets.sourcePeriods)
  );

  const strategyHistoryTable = vpw_readTable_(
    vpw_sheet_(spreadsheet, QUD_VP_WEEKLY_CONFIG.sheets.strategyHistory)
  );

  const today = vpw_utcDate_(new Date());

  const activeRequests = requestTable.objects.filter((row) => (
    vpw_boolean_(row.is_latest_strategy_request) &&
    String(row.status) === 'ACTIVE'
  ));

  const strategyHistoryKeys = new Set(
    strategyHistoryTable.objects.map((row) => (
      String(row.request_id) + '|' + vpw_dateKey_(row.period_end_utc)
    ))
  );

  const periodsByStrategy =
    vpw_groupSourcePeriods_(sourcePeriodTable.objects);

  // On quiet days skip both the trade ledger and the separate access workbook.
  const candidates = activeRequests.filter(r => vpw_date_(r.end_date_utc) <= today ||
    (periodsByStrategy.get(String(r.strategy_id)) || []).some(p =>
      vpw_unappliedWeek_(r, p, today)));
  const pending = new Set(), waiting = [];
  let hasWork = recovery;
  if (candidates.length) {
    const access = vpw_accessWindows_();
    const events = vpw_buildEvents_(candidates, periodsByStrategy, strategyHistoryKeys,
      today, vpw_entryProofs_(spreadsheet), pending, access);
    hasWork = hasWork || events.length > 0 || candidates.some(request =>
      !pending.has(String(request.request_id)) && vpw_date_(request.end_date_utc) <= today);
    for (const r of candidates) {
      const windows = access.get(String(r.portfolio_id));
      const week = (periodsByStrategy.get(String(r.strategy_id)) || []).find(p =>
        vpw_unappliedWeek_(r, p, today) && (!windows || windows.some(w =>
          w.from < vpw_date_(p.period_end_utc) + 86400000 && w.until > vpw_date_(p.period_start_utc))));
      if (week) waiting.push({id: String(r.request_id), end: vpw_dateKey_(week.period_end_utc),
        since: week.updated_at_utc});
    }
  }
  return {hasWork, waiting, spreadsheet, requests: requestTable.objects,
    history: strategyHistoryTable.objects};
}

function vpw_unappliedWeek_(request, period, today) {
  const end = vpw_date_(period.period_end_utc);
  const cutoff = vpw_entryInstant_(request);
  if (cutoff !== null && end + 86400000 <= cutoff) return false;
  return end < today && end >= vpw_date_(request.start_date_utc) &&
    end <= vpw_date_(request.end_date_utc) && (!request.last_applied_period_end_utc ||
      end > vpw_date_(request.last_applied_period_end_utc));
}

// Check the same three views used by the investor cabinet, including a final
// week that stopped or completed an observation. Never rebook a missing API row.
function vpw_checkLag_(state) {
  const latest = state.requests.filter(r => vpw_boolean_(r.is_latest_strategy_request) &&
    r.status !== 'CANCELLED' && r.last_applied_period_end_utc);
  const waiting = state.waiting.slice();
  if (latest.length) {
    const rows = name => vpw_readTable_(vpw_sheet_(state.spreadsheet, name)).objects;
    const key = (id, end) => String(id) + '|' + vpw_dateKey_(end);
    const slots = new Set(rows('api_strategy_slots').filter(r => r.last_applied_period_end_utc)
      .map(r => key(r.request_id, r.last_applied_period_end_utc)));
    const trades = new Set(rows('api_strategy_history').map(r => key(r.request_id, r.period_end_utc)));
    const portfolios = new Set(rows('api_portfolio_history').map(r => key(r.portfolio_id, r.period_end_utc)));
    const receipts = new Map(state.history.map(r => [key(r.request_id, r.period_end_utc), r.applied_at_utc]));
    for (const r of latest) {
      const end = vpw_dateKey_(r.last_applied_period_end_utc), id = String(r.request_id);
      const k = key(id, end);
      if (!slots.has(k) || !trades.has(k) || !portfolios.has(key(r.portfolio_id, end))) {
        waiting.push({id, end, since: receipts.get(k)});
      }
    }
  }
  vpw_reportLag_(waiting);
}

function vpw_reportLag_(waiting) {
  const prefix = 'VP_LAG:', props = PropertiesService.getScriptProperties();
  if (!waiting.length && !props.getKeys().some(k => k.startsWith(prefix))) return;
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const now = Date.now(), active = new Set();
    let overdue = 0;
    for (const row of waiting) {
      const k = prefix + row.id + '|' + row.end;
      active.add(k);
      const prior = props.getProperty(k);
      if (prior === 'notified') continue;
      const stamp = new Date(row.since).getTime();
      const since = prior ? Number(prior) : (Number.isFinite(stamp) && stamp <= now ? stamp : now);
      if (now - since >= QUD_VP_SCHEDULE_CONFIG.lagMs) {
        props.setProperty(k, 'notified');
        overdue++;
      } else if (!prior) props.setProperty(k, String(since));
    }
    props.getKeys().filter(k => k.startsWith(prefix) && !active.has(k)).forEach(k => props.deleteProperty(k));
    // The 15-minute trigger notifies its owner immediately on failure. Keep
    // the daily recovery job from consuming the alert with its daily digest.
    if (overdue) throw new Error('QUD VP: задержка обновления более 30 минут. Проверьте недельные данные и выдачу кабинета. Наблюдений: ' + overdue);
  } finally {
    lock.releaseLock();
  }
}
