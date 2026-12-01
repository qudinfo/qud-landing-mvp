const QUD_VP_SCHEDULE_CONFIG = Object.freeze({
  handler: 'runQudVirtualPortfolioScheduledUpdate',
  hourUtc: 5,
  minuteUtc: 0,
  timeZone: 'Etc/UTC'
});

function runQudVirtualPortfolioScheduledUpdate() {
  const checkedAtUtc = new Date().toISOString();

  if (!vpw_hasScheduledWork_()) {
    return {
      ok: true,
      skipped: true,
      reason: 'NO_NEW_COMPLETED_PERIODS_OR_EXPIRATIONS',
      checked_at_utc: checkedAtUtc
    };
  }

  const result = runQudVirtualPortfolioWeeklyUpdate();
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
  const day = new Date().getUTCDay();
  if (day === 6 || day === 0) return runQudVirtualPortfolioScheduledUpdate();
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
  const triggers = ScriptApp.getProjectTriggers()
    .filter((trigger) => (
      trigger.getHandlerFunction() === QUD_VP_SCHEDULE_CONFIG.handler
    ));

  return {
    ok: true,
    installed: triggers.length === 1,
    weekend_poll_installed: ScriptApp.getProjectTriggers().filter(trigger =>
      trigger.getHandlerFunction() === 'runQudVirtualPortfolioWeekendUpdate').length === 1,
    trigger_count: triggers.length,
    handler: QUD_VP_SCHEDULE_CONFIG.handler,
    target_time_utc: '05:00',
    scheduling_precision: 'APPROX_PLUS_MINUS_15_MINUTES',
    time_zone: QUD_VP_SCHEDULE_CONFIG.timeZone,
    trigger_ids: triggers.map((trigger) => trigger.getUniqueId())
  };
}

function vpw_hasScheduledWork_() {
  if (PropertiesService.getScriptProperties().getKeys().some(key => key.startsWith('VP_PENDING_OBSERVATION:'))) return true;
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

  const pending = new Set();
  const events = vpw_buildEvents_(
    activeRequests,
    periodsByStrategy,
    strategyHistoryKeys,
    today, vpw_entryProofs_(spreadsheet), pending, vpw_accessWindows_()
  );

  return events.length > 0 || activeRequests.some(request =>
    !pending.has(String(request.request_id)) && vpw_date_(request.end_date_utc) <= today);
}
