const QUD_VP_WEEKLY_CONFIG = Object.freeze({
  spreadsheetId: '1XVsMiFtpLSuB7z4OcQ1heDj4oD2JhJ_Su3QwyzSQyG8',
  sheets: Object.freeze({
    portfolios: 'portfolios',
    apiPortfolios: 'api_portfolios',
    requests: 'portfolio_strategy_requests',
    sourcePeriods: 'strategy_period_history',
    strategyHistory: 'portfolio_strategy_history',
    portfolioHistory: 'portfolio_history'
  })
});

/**
 * Manual production entry point.
 *
 * Applies confirmed WEEK returns or the observer’s eligible executions from a published week.
 * The main QUD spreadsheet is never opened or modified by this module.
 *
 * The consistency guard is part of this entry point and cannot be bypassed by
 * choosing the legacy function name from the Apps Script function selector.
 */
function runQudVirtualPortfolioWeeklyUpdate() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);

  const startedAtMs = Date.now();
  try {
    const result = vpw_run_();
    const validation = vpw_assertConsistencyWithRetry_({
      historyRowsSinceMs: startedAtMs,
      requireRunHistory: Number(result.applied_strategy_periods) > 0,
      compareHistory: result.created_portfolio_snapshots + result.updated_portfolio_snapshots > 0,
      mode: 'WEEKLY_RUN'
    });

    result.validated_portfolios = validation.validated_portfolios;
    result.validated_history_snapshots = validation.validated_history_snapshots;
    result.validated_strategy_history_snapshots =
      validation.validated_strategy_history_snapshots;
    return result;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Backward-compatible entry point.
 * It delegates to the guarded production function, so the check cannot be skipped.
 */
function runQudVirtualPortfolioWeeklyUpdateValidated() {
  return runQudVirtualPortfolioWeeklyUpdate();
}

/**
 * Read-only current-state check.
 *
 * Does not change financial data, request states, timestamps, or history.
 * Compares `portfolios`, `api_portfolios`, and the latest `portfolio_history`
 * snapshot for every portfolio.
 */
function runQudVirtualPortfolioConsistencyCheck() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);

  try {
    const result = vpw_assertConsistencyWithRetry_({
      historyRowsSinceMs: null,
      requireRunHistory: false,
      compareHistory: true,
      mode: 'READ_ONLY_CURRENT_STATE'
    });

    result.ok = true;
    result.checked_at_utc = new Date().toISOString();
    return result;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Deterministically rebuilds existing portfolio_history snapshots from the
 * canonical request-level strategy history. It never reapplies a WEEK return,
 * never creates strategy history rows and never changes request balances.
 *
 * This is an administrative recovery tool for cases where snapshot aggregation
 * logic changes or a consistency guard detects a derived-history mismatch.
 */
function runQudVirtualPortfolioHistoryRepair() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);

  try {
    const spreadsheet = SpreadsheetApp.openById(
      QUD_VP_WEEKLY_CONFIG.spreadsheetId
    );
    const requestTable = vpw_readTable_(
      vpw_sheet_(spreadsheet, QUD_VP_WEEKLY_CONFIG.sheets.requests)
    );
    const strategyHistoryTable = vpw_readTable_(
      vpw_sheet_(spreadsheet, QUD_VP_WEEKLY_CONFIG.sheets.strategyHistory)
    );
    const portfolioHistorySheet = vpw_sheet_(
      spreadsheet,
      QUD_VP_WEEKLY_CONFIG.sheets.portfolioHistory
    );
    const portfolioHistoryTable = vpw_readTable_(portfolioHistorySheet);
    const historyRows = portfolioHistoryTable.objects.slice().sort((a, b) => {
      const byDate = vpw_date_(a.period_end_utc) - vpw_date_(b.period_end_utc);
      if (byDate !== 0) return byDate;
      return String(a.portfolio_id).localeCompare(String(b.portfolio_id));
    });

    let rebuiltSnapshots = 0;

    historyRows.forEach((historyRow) => {
      const snapshot = vpw_buildPortfolioSnapshot_({
        requests: requestTable.objects,
        strategyHistoryRows: strategyHistoryTable.objects,
        portfolioHistoryRows: portfolioHistoryTable.objects,
        portfolioId: historyRow.portfolio_id,
        periodEndKey: historyRow.period_end_utc
      });
      const updatedAt = new Date().toISOString();
      const historyValues = [
        snapshot.portfolio_id,
        snapshot.period_end_utc,
        snapshot.total_allocated_usd,
        snapshot.opening_balance_usd,
        snapshot.profit_loss_usd,
        snapshot.closing_balance_usd,
        snapshot.peak_balance_usd,
        snapshot.portfolio_return_usd,
        snapshot.portfolio_return_pct,
        snapshot.drawdown_pct,
        snapshot.active_strategies_count,
        String(historyRow.status_after_update || 'ACTIVE'),
        updatedAt
      ];

      vpw_replaceAndAssert_(
        portfolioHistorySheet,
        historyRow._rowNumber,
        historyValues
      );
      Object.assign(historyRow, snapshot, {
        status_after_update: String(historyRow.status_after_update || 'ACTIVE'),
        updated_at_utc: updatedAt
      });
      rebuiltSnapshots += 1;
    });

    SpreadsheetApp.flush();

    const validation = vpw_assertConsistencyWithRetry_({
      historyRowsSinceMs: null,
      requireRunHistory: false,
      compareHistory: true,
      mode: 'HISTORY_REPAIR'
    });

    return {
      ok: true,
      rebuilt_portfolio_snapshots: rebuiltSnapshots,
      validated_portfolios: validation.validated_portfolios,
      validated_history_snapshots: validation.validated_history_snapshots,
      validated_strategy_history_snapshots:
        validation.validated_strategy_history_snapshots,
      repaired_at_utc: new Date().toISOString()
    };
  } finally {
    lock.releaseLock();
  }
}

function vpw_run_() {
  const spreadsheet = SpreadsheetApp.openById(QUD_VP_WEEKLY_CONFIG.spreadsheetId);
  const portfolioSheet = vpw_sheet_(spreadsheet, QUD_VP_WEEKLY_CONFIG.sheets.portfolios);
  const requestSheet = vpw_sheet_(spreadsheet, QUD_VP_WEEKLY_CONFIG.sheets.requests);
  const sourcePeriodSheet = vpw_sheet_(spreadsheet, QUD_VP_WEEKLY_CONFIG.sheets.sourcePeriods);
  const strategyHistorySheet = vpw_sheet_(spreadsheet, QUD_VP_WEEKLY_CONFIG.sheets.strategyHistory);
  const portfolioHistorySheet = vpw_sheet_(spreadsheet, QUD_VP_WEEKLY_CONFIG.sheets.portfolioHistory);

  const portfolioTable = vpw_readTable_(portfolioSheet);
  const requestTable = vpw_readTable_(requestSheet);
  const sourcePeriodTable = vpw_readTable_(sourcePeriodSheet);
  const strategyHistoryTable = vpw_readTable_(strategyHistorySheet);
  const portfolioHistoryTable = vpw_readTable_(portfolioHistorySheet);
  const strategyHistoryRows = strategyHistoryTable.objects.slice();
  const portfolioHistoryRows = portfolioHistoryTable.objects.slice();

  const today = vpw_utcDate_(new Date());
  const strategyHistoryKeys = new Set(
    strategyHistoryRows.map((row) => (
      String(row.request_id) + '|' + vpw_dateKey_(row.period_end_utc)
    ))
  );
  const portfolioHistoryByKey = new Map(
    portfolioHistoryRows.map((row) => [
      String(row.portfolio_id) + '|' + vpw_dateKey_(row.period_end_utc),
      row
    ])
  );

  const portfoliosById = new Map(
    portfolioTable.objects.map((row) => [String(row.portfolio_id), row])
  );
  let appliedStrategyPeriods = 0;
  let createdPortfolioSnapshots = 0;
  let updatedPortfolioSnapshots = 0;
  let stoppedByDrawdown = 0;
  let completedRequests = 0;

  function saveSnapshot(portfolioId,periodEndKey) {
    const portfolio = portfoliosById.get(portfolioId);
    if (!portfolio) {
      throw new Error('PORTFOLIO_NOT_FOUND_' + portfolioId);
    }

    const historyKey = portfolioId + '|' + periodEndKey;
    const existingHistory = portfolioHistoryByKey.get(historyKey) || null;
    const snapshot = vpw_buildPortfolioSnapshot_({
      requests: requestTable.objects,
      strategyHistoryRows: strategyHistoryRows,
      portfolioHistoryRows: portfolioHistoryRows,
      portfolioId: portfolioId,
      periodEndKey: periodEndKey
    });
    const updatedAt = new Date().toISOString();
    const historyValues = [
      portfolioId,
      periodEndKey,
      snapshot.total_allocated_usd,
      snapshot.opening_balance_usd,
      snapshot.profit_loss_usd,
      snapshot.closing_balance_usd,
      snapshot.peak_balance_usd,
      snapshot.portfolio_return_usd,
      snapshot.portfolio_return_pct,
      snapshot.drawdown_pct,
      snapshot.active_strategies_count,
      String(portfolio.status || 'ACTIVE'),
      updatedAt
    ];

    let historyRow = existingHistory;
    if (existingHistory) {
      vpw_replaceAndAssert_(
        portfolioHistorySheet,
        existingHistory._rowNumber,
        historyValues
      );
      updatedPortfolioSnapshots += 1;
    } else {
      const rowNumber = vpw_appendAndAssert_(
        portfolioHistorySheet,
        historyValues
      );
      historyRow = { _rowNumber: rowNumber };
      portfolioHistoryRows.push(historyRow);
      portfolioHistoryByKey.set(historyKey, historyRow);
      createdPortfolioSnapshots += 1;
    }
    Object.assign(historyRow, snapshot, {
      portfolio_id: portfolioId,
      period_end_utc: periodEndKey,
      status_after_update: String(portfolio.status || 'ACTIVE'),
      updated_at_utc: updatedAt
    });

    // Columns D:J contain permanent KPI formulas. Only the timestamp is written.
    portfolio.peak_balance_usd = snapshot.peak_balance_usd;
    portfolio.last_recalc_utc = updatedAt;
    vpw_touchPortfolio_(
      portfolioSheet,
      portfolioTable.headers,
      portfolio
    );
  }

  function savePortfolioFrom(portfolioId,end) {
    saveSnapshot(portfolioId,end);
    // A second strategy may have published more recent periods in this portfolio.
    // Rebuild those aggregate rows in order, from booked request histories.
    portfolioHistoryRows.filter(row=>String(row.portfolio_id) === portfolioId &&
      vpw_dateKey_(row.period_end_utc) > end).map(row=>vpw_dateKey_(row.period_end_utc))
      .sort().forEach(later=>saveSnapshot(portfolioId,later));
  }

  const journal = PropertiesService.getScriptProperties();
  const prefix = 'VP_PENDING_OBSERVATION:';
  const unfinished = journal.getKeys().filter(key => key.startsWith(prefix));
  // A history row is the debit/credit receipt. Complete the derived writes from
  // that receipt instead of applying the percentage to the balance a second time.
  unfinished.forEach(key => {
    const [requestId,portfolioId,end] = JSON.parse(journal.getProperty(key));
    const rows = strategyHistoryRows.filter(row => String(row.request_id) === requestId &&
      vpw_dateKey_(row.period_end_utc) === end);
    if (rows.length > 1) throw new Error('DUPLICATE_STRATEGY_HISTORY_'+requestId);
    if (rows.length) {
      const row = rows[0];
      const request = requestTable.objects.find(r => String(r.request_id) === requestId);
      if (!request || String(row.portfolio_id) !== portfolioId || String(request.portfolio_id) !== portfolioId ||
          request.strategy_id !== row.strategy_id) throw new Error('PENDING_REQUEST_IDENTITY_CONFLICT');
      if (request.last_applied_period_end_utc && vpw_dateKey_(request.last_applied_period_end_utc) > end)
        throw new Error('PENDING_WEEK_OUT_OF_ORDER');
      const qaColumn = strategyHistoryTable.headers.indexOf('qa_status') + 1;
      if (!qaColumn || strategyHistorySheet.getRange(row._rowNumber,qaColumn).getDisplayValue() !== 'OK')
        throw new Error('PENDING_WEEK_QA');
      if (request.status !== 'CANCELLED') persistRequest(request,row,end);
      savePortfolioFrom(portfolioId,end);
      SpreadsheetApp.flush();
    }
    journal.deleteProperty(key);
  });
  const latestRequests = requestTable.objects.filter((row) => (
    vpw_boolean_(row.is_latest_strategy_request) &&
    String(row.status) !== 'CANCELLED'
  ));
  const activeRequests = latestRequests.filter(
    (row) => String(row.status) === 'ACTIVE'
  );
  const periodsByStrategy = vpw_groupSourcePeriods_(sourcePeriodTable.objects);
  const pending = new Set();
  const events = vpw_buildEvents_(
    activeRequests,
    periodsByStrategy,
    strategyHistoryKeys,
    today, vpw_entryProofs_(spreadsheet), pending, vpw_accessWindows_()
  );
  const groups = vpw_groupEventsByPeriod_(events);


  function persistRequest(request,row,end) {
    request.current_balance_usd = row.closing_balance_usd;
    request.peak_balance_usd = row.peak_balance_usd;
    request.strategy_return_usd = row.closing_balance_usd - Number(request.allocated_balance_usd);
    request.strategy_return_pct = Number(request.allocated_balance_usd) > 0
      ? request.strategy_return_usd / Number(request.allocated_balance_usd) * 100 : 0;
    request.current_drawdown_pct = row.drawdown_pct;
    request.last_applied_period_end_utc = end;
    request.status = row.status_after_update;
    if (request.status !== 'ACTIVE') request.completed_at_utc = row.applied_at_utc;
    vpw_writeRequestState_(requestSheet, requestTable.headers, request);
  }

  groups.forEach((group, periodEndKey) => {
    const journalKeys = [];
    const appliedPortfolioIds = new Set();

    group.forEach((event) => {
      const request = event.request;
      if (String(request.status) !== 'ACTIVE') return;

      const historyKey = String(request.request_id) + '|' + periodEndKey;
      if (strategyHistoryKeys.has(historyKey)) return;

      const openingBalance = Number(request.current_balance_usd);
      const periodReturnPct = Number(event.period.period_return_pct);
      const profitLossUsd = openingBalance * periodReturnPct / 100;
      const closingBalance = openingBalance + profitLossUsd;
      const previousPeak = Math.max(
        Number(request.peak_balance_usd) || 0,
        Number(request.allocated_balance_usd) || 0
      );
      const peakBalance = Math.max(previousPeak, closingBalance);
      const drawdownPct = peakBalance > 0
        ? Math.max(0, (peakBalance - closingBalance) / peakBalance * 100)
        : 0;

      let statusAfterUpdate = 'ACTIVE';
      const drawdownLimit = Number(request.max_drawdown_limit_pct);

      if (drawdownPct >= drawdownLimit) {
        statusAfterUpdate = 'STOPPED_DD';
        stoppedByDrawdown += 1;
      } else if (event.periodEndDate >= vpw_date_(request.end_date_utc)) {
        statusAfterUpdate = 'COMPLETED';
        completedRequests += 1;
      }

      const appliedAt = new Date().toISOString();
      const strategyHistoryValues = [
        request.request_id,
        request.portfolio_id,
        request.strategy_id,
        vpw_dateKey_(event.period.period_start_utc),
        periodEndKey,
        openingBalance,
        periodReturnPct,
        profitLossUsd,
        closingBalance,
        peakBalance,
        drawdownPct,
        statusAfterUpdate,
        appliedAt
      ];
      const receiptKey = prefix + String(request.request_id);
      journal.setProperty(receiptKey,JSON.stringify([String(request.request_id),String(request.portfolio_id),periodEndKey]));
      journalKeys.push(receiptKey);
      const strategyHistoryRowNumber = vpw_appendAndAssert_(
        strategyHistorySheet,
        strategyHistoryValues
      );
      strategyHistoryRows.push({
        _rowNumber: strategyHistoryRowNumber,
        request_id: request.request_id,
        portfolio_id: request.portfolio_id,
        strategy_id: request.strategy_id,
        period_start_utc: vpw_dateKey_(event.period.period_start_utc),
        period_end_utc: periodEndKey,
        opening_balance_usd: openingBalance,
        period_return_pct: periodReturnPct,
        profit_loss_usd: profitLossUsd,
        closing_balance_usd: closingBalance,
        peak_balance_usd: peakBalance,
        drawdown_pct: drawdownPct,
        status_after_update: statusAfterUpdate,
        applied_at_utc: appliedAt
      });

      persistRequest(request,strategyHistoryRows[strategyHistoryRows.length-1],periodEndKey);
      strategyHistoryKeys.add(historyKey);
      appliedPortfolioIds.add(String(request.portfolio_id));
      appliedStrategyPeriods += 1;
    });

    SpreadsheetApp.flush();

    appliedPortfolioIds.forEach(id => savePortfolioFrom(id,periodEndKey));

    SpreadsheetApp.flush();
    journalKeys.forEach(key=>journal.deleteProperty(key));
  });

  // A request can expire without a confirmed week ending exactly on its end date.
  activeRequests.forEach((request) => {
    if (String(request.status) !== 'ACTIVE') return;
    if (vpw_date_(request.end_date_utc) > today) return;
    if (pending.has(String(request.request_id))) return;

    request.status = 'COMPLETED';
    request.completed_at_utc = new Date().toISOString();
    vpw_writeRequestState_(requestSheet, requestTable.headers, request);
    // saveSnapshot already marks every portfolio with a booked or recovered week.
    // An expiration with no new week changes only the associated portfolio.
    const portfolio = portfoliosById.get(String(request.portfolio_id));
    if (!portfolio) throw new Error('EXPIRING_PORTFOLIO_NOT_FOUND');
    portfolio.last_recalc_utc = request.completed_at_utc;
    vpw_touchPortfolio_(portfolioSheet, portfolioTable.headers, portfolio);
    completedRequests += 1;
  });

  const finalTimestamp = new Date().toISOString();
  SpreadsheetApp.flush();

  return {
    ok: true,
    applied_strategy_periods: appliedStrategyPeriods,
    created_portfolio_snapshots: createdPortfolioSnapshots,
    updated_portfolio_snapshots: updatedPortfolioSnapshots,
    stopped_by_drawdown: stoppedByDrawdown,
    completed_requests: completedRequests,
    pending_observations: pending.size,
    processed_at_utc: finalTimestamp
  };
}

function vpw_groupSourcePeriods_(periods) {
  const result = new Map();

  periods.forEach((period) => {
    if (String(period.period_type).toUpperCase() !== 'WEEK') return;
    if (!Number.isFinite(Number(period.period_return_pct))) return;

    const strategyId = String(period.strategy_id);
    if (!result.has(strategyId)) result.set(strategyId, []);
    result.get(strategyId).push(period);
  });

  result.forEach((rows) => {
    rows.sort(
      (a, b) =>
        vpw_date_(a.period_end_utc) - vpw_date_(b.period_end_utc)
    );
  });

  return result;
}

function vpw_entryProofs_(spreadsheet) {
  const sheet = spreadsheet.getSheetByName('strategy_observation_week');
  const proofs = new Map();
  if (!sheet) return proofs;
  const parts = new Map();
  vpw_readTable_(sheet).objects.forEach(row => {
    const stamp = new Date(row.source_version).getTime();
    const key = JSON.stringify([String(row.strategy_id),String(row.week_key),stamp]);
    if (!parts.has(key)) parts.set(key,[]);
    parts.get(key).push(row);
  });
  parts.forEach((rows,key) => {
    rows.sort((a,b)=>a.part-b.part);
    if (!rows.every((row,i)=>row.parts === rows.length && row.part === i+1)) return;
    try {
      proofs.set(key,JSON.parse(rows.map(row=>JSON.parse(row.payload)).join('')));
    } catch (_) { /* Incomplete data is retried on the next publication. */ }
  });
  return proofs;
}

function vpw_entryInstant_(request) {
  const value = request.created_at_utc;
  if (Object.prototype.toString.call(value) !== '[object Date]' && !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(String(value))) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? Math.max(vpw_date_(request.start_date_utc),time) : null;
}

function vpw_entryReturn_(proof,period,cutoff,until = Infinity) {
  if (!proof || proof.start !== vpw_dateKey_(period.period_start_utc) ||
      proof.end !== vpw_dateKey_(period.period_end_utc) || !Array.isArray(proof.fills) ||
      !Number.isFinite(proof.opening) || proof.opening <= 0 || !Number.isFinite(proof.closing)) return null;
  let opening = proof.opening, total = 0, eligible = 0;
  for (const fill of proof.fills) {
    if (!Number.isSafeInteger(fill.opened) || !Number.isSafeInteger(fill.closed) ||
        fill.closed < fill.opened || !Number.isFinite(fill.net)) return null;
    total += fill.net;
    if (fill.closed <= cutoff) opening += fill.net;
    if (fill.opened > cutoff && fill.closed < until) eligible += fill.net;
  }
  if (!(opening > 0) || Math.abs(proof.opening + total - proof.closing) > 0.000001 ||
      Math.abs((proof.closing/proof.opening-1)*100 - Number(period.period_return_pct)) > 0.000001) return null;
  return eligible/opening*100;
}

// Calendar boundaries are inclusive in the servicing workbook (Europe/Kirov).
function vpw_accessWindows_() {
  const book = SpreadsheetApp.openById('1UF3oZAUeW-bnwHTy5gWE1qn2d-mjmq8pH0cBUemTNqM');
  const owners = book.getSheetByName('Владельцы').getDataRange().getValues();
  const periods = book.getSheetByName('Периоды доступа').getDataRange().getValues();
  const portfolioColumn = owners[0].indexOf('ID портфеля VP');
  if (owners[0][0] !== 'Owner ID' || portfolioColumn < 0 ||
      periods[0][0] !== 'Owner ID' || periods[0][2] !== 'Доступ с') throw Error('ACCESS_SCHEMA_CHANGED');
  const result = new Map(), byOwner = new Map();
  for (const row of owners.slice(1)) {
    const id = String(row[0]);
    if (!id) continue;
    const windows = [];
    if (byOwner.has(id)) throw Error('AMBIGUOUS_ACCESS_OWNER');
    byOwner.set(id,windows);
    const ids = new Set([String(row[portfolioColumn] || '')]);
    if (/^QUD-[a-f0-9]{32}$/.test(id)) ids.add('QVP-O-'+id.slice(4));
    for (const pid of ids) {
      if (!pid) continue;
      if (result.has(pid)) throw Error('AMBIGUOUS_ACCESS_PORTFOLIO');
      result.set(pid,windows);
    }
  }
  function midnight(value) {
    const day = Utilities.formatDate(value,book.getSpreadsheetTimeZone(),'yyyy-MM-dd');
    return Date.parse(day+'T00:00:00+03:00');
  }
  for (const [owner,,start,end] of periods.slice(1)) {
    if (!byOwner.has(String(owner))) continue;
    const from = midnight(start), until = midnight(end)+86400000;
    if (!Number.isFinite(from) || !Number.isFinite(until) || from >= until) throw Error('INVALID_ACCESS_PERIOD');
    byOwner.get(String(owner)).push({from,until});
  }
  // An uninterrupted renewal is one observation window.
  for (const windows of byOwner.values()) {
    windows.sort((a,b)=>a.from-b.from);
    const merged = [];
    for (const w of windows) {
      const prev = merged[merged.length-1];
      if (prev && prev.until >= w.from) prev.until=Math.max(prev.until,w.until);
      else merged.push(w);
    }
    windows.splice(0,windows.length,...merged);
  }
  return result;
}

function vpw_buildEvents_(requests, periodsByStrategy, historyKeys, today, proofs = new Map(), pending = new Set(), access = new Map()) {
  const events = [];

  requests.forEach((request) => {
    const requestId = String(request.request_id);
    const startDate = vpw_date_(request.start_date_utc);
    const endDate = vpw_date_(request.end_date_utc);
    const periods =
      periodsByStrategy.get(String(request.strategy_id)) || [];

    const windows = access.get(String(request.portfolio_id));
    if (!windows && String(request.portfolio_id).startsWith('QVP-O-')) throw Error('MISSING_OWNER_ACCESS');
    const cutoff = vpw_entryInstant_(request);
    const first = cutoff === null ? null : periods.find(row =>
      vpw_date_(row.period_start_utc) < cutoff && cutoff < vpw_date_(row.period_end_utc) + 86400000);
    const firstEnd = first && vpw_dateKey_(first.period_end_utc);
    // A short request may expire on Friday before its first source is published.
    if (!first && cutoff !== null && cutoff > startDate && !request.last_applied_period_end_utc) {
      const day = vpw_utcDate_(new Date(cutoff));
      const friday = day + ((5 - new Date(day).getUTCDay() + 7) % 7) * 86400000;
      if (friday <= today && friday <= endDate && !periods.some(row => vpw_date_(row.period_end_utc) === friday)) { pending.add(requestId); return; }
    }
    const appliedThrough = request.last_applied_period_end_utc && vpw_dateKey_(request.last_applied_period_end_utc);
    // Existing settled full weeks are immutable; never insert an earlier debit/credit.
    if (cutoff === null && !appliedThrough && periods.some(row =>
      vpw_date_(row.period_start_utc) <= startDate && startDate <= vpw_date_(row.period_end_utc) &&
      vpw_date_(row.period_end_utc) <= Math.min(today,endDate))) {
      pending.add(requestId);
      return;
    }
    const tracked = first && (!appliedThrough || appliedThrough < firstEnd ||
      historyKeys.has(requestId + '|' + firstEnd));
    let expectedEnd = tracked ? (appliedThrough ? vpw_date_(appliedThrough)+604800000 : vpw_date_(firstEnd)) : null;
    periods.forEach((period) => {
      const periodStart = vpw_date_(period.period_start_utc);
      const periodEnd = vpw_date_(period.period_end_utc);
      const periodEndKey = vpw_dateKey_(period.period_end_utc);
      const historyKey = requestId + '|' + periodEndKey;

      if (pending.has(requestId) || (appliedThrough && periodEndKey <= appliedThrough)) return;
      if (periodEnd < startDate || (cutoff !== null && periodEnd + 86400000 <= cutoff)) return;
      if (periodStart < startDate && !(tracked && period === first)) return;
      if (periodEnd > endDate || periodEnd > today) return;
      if (historyKeys.has(historyKey)) return;

      const weekUntil = periodEnd + 86400000;
      const eligibleWindows = windows && windows.filter(w=>w.from < weekUntil && periodStart < w.until);
      if (eligibleWindows && !eligibleWindows.length) {
        if (expectedEnd !== null && periodEnd === expectedEnd) expectedEnd += 604800000;
        return;
      }
      while (expectedEnd !== null && expectedEnd < periodEnd && windows &&
          !windows.some(w=>w.from < expectedEnd+86400000 && w.until > expectedEnd-6*86400000)) expectedEnd+=604800000;
      if (tracked && expectedEnd !== null && windows) {
        while (expectedEnd < periodEnd && !windows.some(w =>
          w.from < expectedEnd+86400000 && w.until > expectedEnd-6*86400000)) expectedEnd += 604800000;
      }
      let applicable = period;
      if (tracked && periodEndKey >= firstEnd) {
        if (periodEnd >= today || periodEnd !== expectedEnd) { pending.add(requestId); return; }
        expectedEnd = periodEnd + 604800000;
        const key = JSON.stringify([String(request.strategy_id),'W'+periodEndKey,new Date(period.updated_at_utc).getTime()]);
        const pct = vpw_entryReturn_(proofs.get(key),period,cutoff);
        if (pct === null) {
          pending.add(requestId);
          return;
        }
        applicable = Object.assign({},period,{period_return_pct:pct,
          period_start_utc:period === first ? new Date(cutoff).toISOString().slice(0,10) : period.period_start_utc});
      }
      // Even in a later week a close from a position opened during a gap is excluded.
      if (eligibleWindows && !eligibleWindows.some(w=>w.from <= startDate && w.until >= weekUntil)) {
        const key = JSON.stringify([String(request.strategy_id),'W'+periodEndKey,new Date(period.updated_at_utc).getTime()]);
        let factor = 1;
        for (const window of eligibleWindows) {
          const from = Math.max(cutoff ?? startDate-1,window.from-1);
          const pct = vpw_entryReturn_(proofs.get(key),period,from,window.until);
          if (pct === null) { pending.add(requestId); return; }
          factor *= 1+pct/100;
        }
        applicable = Object.assign({},applicable,{period_return_pct:(factor-1)*100});
      }
      events.push({
        request: request,
        period: applicable,
        periodEndKey: periodEndKey,
        periodEndDate: periodEnd
      });
    });
  });

  events.sort((a, b) => {
    const byDate = a.periodEndDate - b.periodEndDate;
    if (byDate !== 0) return byDate;
    return String(a.request.request_id).localeCompare(
      String(b.request.request_id)
    );
  });

  return events;
}

function vpw_groupEventsByPeriod_(events) {
  const groups = new Map();

  events.forEach((event) => {
    if (!groups.has(event.periodEndKey)) {
      groups.set(event.periodEndKey, []);
    }
    groups.get(event.periodEndKey).push(event);
  });

  return groups;
}

function vpw_aggregatePortfolio_(latestRequests, portfolioId) {
  return latestRequests
    .filter((request) => (
      String(request.portfolio_id) === String(portfolioId) &&
      String(request.status) !== 'CANCELLED'
    ))
    .reduce((result, request) => {
      result.totalAllocated +=
        Number(request.allocated_balance_usd) || 0;
      result.currentBalance +=
        Number(request.current_balance_usd) || 0;
      if (String(request.status) === 'ACTIVE') {
        result.activeCount += 1;
      }
      return result;
    }, {
      totalAllocated: 0,
      currentBalance: 0,
      activeCount: 0
    });
}


/**
 * Rebuilds one portfolio period from request-level strategy history.
 * Existing portfolio snapshots are never used as the opening/P&L source.
 */
function vpw_buildPortfolioSnapshot_(options) {
  const portfolioId = String(options.portfolioId);
  const periodEndKey = vpw_dateKey_(options.periodEndKey);
  const periodEndMs = vpw_date_(periodEndKey);
  const requestCutoffMs = vpw_snapshotRequestCutoff_(
    options.strategyHistoryRows,
    portfolioId,
    periodEndMs
  );
  const selectedRequests = vpw_selectRequestsAtPeriodEnd_(
    options.requests,
    portfolioId,
    periodEndMs,
    requestCutoffMs
  );
  if (selectedRequests.length === 0) {
    throw new Error(
      'NO_REQUESTS_FOR_PORTFOLIO_PERIOD_' + portfolioId + '_' + periodEndKey
    );
  }

  let totalAllocated = 0;
  let openingBalance = 0;
  let profitLossUsd = 0;
  let closingBalance = 0;
  let activeCount = 0;

  selectedRequests.forEach((request) => {
    const requestId = String(request.request_id);
    const allocated = vpw_finiteNumber_(
      request.allocated_balance_usd,
      'ALLOCATED_BALANCE_' + requestId
    );
    const historyRows = options.strategyHistoryRows
      .filter((row) => (
        String(row.request_id) === requestId &&
        vpw_date_(row.period_end_utc) <= periodEndMs
      ))
      .sort((a, b) => (
        vpw_date_(a.period_end_utc) - vpw_date_(b.period_end_utc)
      ));
    const exactRows = historyRows.filter((row) => (
      vpw_date_(row.period_end_utc) === periodEndMs
    ));
    if (exactRows.length > 1) {
      throw new Error(
        'DUPLICATE_STRATEGY_HISTORY_' + requestId + '_' + periodEndKey
      );
    }

    const exactRow = exactRows[0] || null;
    const latestRow = historyRows.length
      ? historyRows[historyRows.length - 1]
      : null;
    const requestClosing = latestRow
      ? vpw_finiteNumber_(
          latestRow.closing_balance_usd,
          'STRATEGY_CLOSING_' + requestId
        )
      : allocated;
    const requestOpening = exactRow
      ? vpw_finiteNumber_(
          exactRow.opening_balance_usd,
          'STRATEGY_OPENING_' + requestId
        )
      : requestClosing;
    const requestProfitLoss = exactRow
      ? vpw_finiteNumber_(
          exactRow.profit_loss_usd,
          'STRATEGY_PROFIT_LOSS_' + requestId
        )
      : 0;
    if (!vpw_numbersClose_(
      requestOpening + requestProfitLoss,
      requestClosing
    )) {
      throw new Error(
        'STRATEGY_HISTORY_MATH_FAILED_' + requestId + '_' + periodEndKey
      );
    }

    let statusAtPeriodEnd = latestRow
      ? String(latestRow.status_after_update || 'ACTIVE')
      : 'ACTIVE';
    if (
      statusAtPeriodEnd === 'ACTIVE' &&
      vpw_date_(request.end_date_utc) <= periodEndMs
    ) {
      statusAtPeriodEnd = 'COMPLETED';
    }

    totalAllocated += allocated;
    openingBalance += requestOpening;
    profitLossUsd += requestProfitLoss;
    closingBalance += requestClosing;
    if (statusAtPeriodEnd === 'ACTIVE') activeCount += 1;
  });

  if (!vpw_numbersClose_(
    openingBalance + profitLossUsd,
    closingBalance
  )) {
    throw new Error(
      'PORTFOLIO_PERIOD_MATH_FAILED_' + portfolioId + '_' + periodEndKey
    );
  }

  const previousPeak = options.portfolioHistoryRows
    .filter((row) => (
      String(row.portfolio_id) === portfolioId &&
      vpw_date_(row.period_end_utc) < periodEndMs
    ))
    .reduce((maximum, row) => Math.max(
      maximum,
      Number(row.peak_balance_usd) || 0
    ), 0);
  const peakBalance = vpw_portfolioPeak_(
    previousPeak,
    totalAllocated,
    openingBalance,
    closingBalance
  );
  const portfolioReturnUsd = closingBalance - totalAllocated;
  const portfolioReturnPct = totalAllocated > 0
    ? portfolioReturnUsd / totalAllocated * 100
    : 0;
  const drawdownPct = peakBalance > 0
    ? Math.max(0, (peakBalance - closingBalance) / peakBalance * 100)
    : 0;

  return {
    portfolio_id: portfolioId,
    period_end_utc: periodEndKey,
    total_allocated_usd: totalAllocated,
    opening_balance_usd: openingBalance,
    profit_loss_usd: profitLossUsd,
    closing_balance_usd: closingBalance,
    peak_balance_usd: peakBalance,
    portfolio_return_usd: portfolioReturnUsd,
    portfolio_return_pct: portfolioReturnPct,
    drawdown_pct: drawdownPct,
    active_strategies_count: activeCount
  };
}

function vpw_snapshotRequestCutoff_(strategyHistoryRows, portfolioId, periodEndMs) {
  const appliedAtValues = strategyHistoryRows
    .filter((row) => (
      String(row.portfolio_id) === String(portfolioId) &&
      vpw_date_(row.period_end_utc) === periodEndMs
    ))
    .map((row) => Date.parse(String(row.applied_at_utc || '')))
    .filter((value) => Number.isFinite(value));

  if (appliedAtValues.length === 0) {
    throw new Error(
      'SNAPSHOT_MEMBERSHIP_CUTOFF_MISSING_' +
      String(portfolioId) + '_' +
      vpw_dateKey_(periodEndMs)
    );
  }

  return Math.max.apply(null, appliedAtValues);
}

function vpw_portfolioPeak_(
  previousPeak,
  totalAllocated,
  openingBalance,
  closingBalance
) {
  return Math.max(
    Number(previousPeak) || 0,
    Number(totalAllocated) || 0,
    Number(openingBalance) || 0,
    Number(closingBalance) || 0
  );
}

function vpw_selectRequestsAtPeriodEnd_(
  requests,
  portfolioId,
  periodEndMs,
  requestCutoffMs
) {
  const selectedByStrategy = new Map();
  requests.forEach((request) => {
    if (String(request.portfolio_id) !== String(portfolioId)) return;
    if (String(request.status) === 'CANCELLED') return;
    if (vpw_date_(request.start_date_utc) > periodEndMs) return;
    if (!vpw_requestExistedByCutoff_(request, requestCutoffMs)) return;
    const strategyId = String(request.strategy_id);
    const existing = selectedByStrategy.get(strategyId);
    if (!existing || vpw_requestIsLater_(request, existing)) {
      selectedByStrategy.set(strategyId, request);
    }
  });
  return Array.from(selectedByStrategy.values());
}

function vpw_requestExistedByCutoff_(request, requestCutoffMs) {
  const createdAtMs = Date.parse(String(request.created_at_utc || ''));

  // New requests always have created_at_utc. Legacy/migrated rows without a
  // parseable timestamp remain eligible because their historical existence
  // cannot be disproved from the available data.
  if (!Number.isFinite(createdAtMs)) return true;

  return createdAtMs <= requestCutoffMs;
}

function vpw_requestIsLater_(candidate, existing) {
  const candidateStart = vpw_date_(candidate.start_date_utc);
  const existingStart = vpw_date_(existing.start_date_utc);
  if (candidateStart !== existingStart) return candidateStart > existingStart;
  const candidateCreated = Date.parse(String(candidate.created_at_utc || ''));
  const existingCreated = Date.parse(String(existing.created_at_utc || ''));
  const candidateSafe = Number.isFinite(candidateCreated) ? candidateCreated : 0;
  const existingSafe = Number.isFinite(existingCreated) ? existingCreated : 0;
  if (candidateSafe !== existingSafe) return candidateSafe > existingSafe;
  return Number(candidate._rowNumber || 0) > Number(existing._rowNumber || 0);
}

function vpw_finiteNumber_(value, label) {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error('INVALID_NUMBER_' + label);
  return number;
}

function vpw_writeRequestState_(sheet, headers, request) {
  const map = vpw_headerMap_(headers);
  const values = {
    status: request.status,
    current_balance_usd: request.current_balance_usd,
    peak_balance_usd: request.peak_balance_usd,
    strategy_return_usd: request.strategy_return_usd,
    strategy_return_pct: request.strategy_return_pct,
    current_drawdown_pct: request.current_drawdown_pct,
    last_applied_period_end_utc: request.last_applied_period_end_utc,
    completed_at_utc: request.completed_at_utc || ''
  };

  Object.keys(values).forEach((header) => {
    if (map[header] === undefined) {
      throw new Error('MISSING_REQUEST_COLUMN_' + header);
    }
    sheet
      .getRange(request._rowNumber, map[header] + 1)
      .setValue(values[header]);
  });
}

function vpw_touchPortfolio_(sheet, headers, portfolio) {
  const map = vpw_headerMap_(headers);

  if (map.last_recalc_utc === undefined) {
    throw new Error(
      'MISSING_PORTFOLIO_COLUMN_last_recalc_utc'
    );
  }

  sheet
    .getRange(portfolio._rowNumber, map.last_recalc_utc + 1)
    .setValue(portfolio.last_recalc_utc);
}

function vpw_appendAndAssert_(sheet, values) {
  const rowNumber = vpw_firstEmptyRow_(sheet, 1, 2);
  sheet
    .getRange(rowNumber, 1, 1, values.length)
    .setValues([values]);
  SpreadsheetApp.flush();
  vpw_assertQa_(sheet, rowNumber, values.length);
  return rowNumber;
}

function vpw_replaceAndAssert_(sheet, rowNumber, values) {
  sheet
    .getRange(rowNumber, 1, 1, values.length)
    .setValues([values]);
  SpreadsheetApp.flush();
  vpw_assertQa_(sheet, rowNumber, values.length);
}

function vpw_assertQa_(sheet, rowNumber, dataWidth) {
  const headers = sheet
    .getRange(1, 1, 1, sheet.getLastColumn())
    .getValues()[0];
  const map = vpw_headerMap_(
    headers.map((value) => String(value).trim())
  );

  if (map.qa_status === undefined) {
    throw new Error('MISSING_QA_STATUS_' + sheet.getName());
  }

  let status = '';
  for (let attempt = 0; attempt < 3; attempt += 1) {
    SpreadsheetApp.flush();
    status = String(
      sheet
        .getRange(rowNumber, map.qa_status + 1)
        .getDisplayValue()
    ).trim();

    if (status) break;
    Utilities.sleep(100);
  }

  if (status !== 'OK') {
    sheet
      .getRange(rowNumber, 1, 1, dataWidth)
      .clearContent();
    SpreadsheetApp.flush();
    throw new Error(
      'QA_FAILED_' +
      sheet.getName() +
      '_ROW_' +
      rowNumber +
      '_' +
      status
    );
  }
}

/**
 * Retries formula-backed comparisons to avoid a false mismatch while Sheets
 * is still recalculating after SpreadsheetApp.flush().
 */
function vpw_assertConsistencyWithRetry_(options) {
  let result = null;

  for (let attempt = 0; attempt < 8; attempt += 1) {
    SpreadsheetApp.flush();
    if (attempt > 0) Utilities.sleep(250);

    result = vpw_collectConsistency_(options);
    if (result.mismatches.length === 0) {
      return {
        mode: options.mode,
        validated_portfolios: result.validatedPortfolios,
        validated_history_snapshots:
          result.validatedHistorySnapshots,
        validated_strategy_history_snapshots:
          result.validatedStrategyHistorySnapshots
      };
    }
  }

  throw new Error(
    'PORTFOLIO_CONSISTENCY_FAILED_' +
    options.mode +
    '_' +
    JSON.stringify(result.mismatches.slice(0, 25))
  );
}

function vpw_collectConsistency_(options) {
  const spreadsheet = SpreadsheetApp.openById(
    QUD_VP_WEEKLY_CONFIG.spreadsheetId
  );
  const portfolioTable = vpw_readTable_(
    vpw_sheet_(
      spreadsheet,
      QUD_VP_WEEKLY_CONFIG.sheets.portfolios
    )
  );
  const apiPortfolioTable = vpw_readTable_(
    vpw_sheet_(
      spreadsheet,
      QUD_VP_WEEKLY_CONFIG.sheets.apiPortfolios
    )
  );
  const historyTable = vpw_readTable_(
    vpw_sheet_(
      spreadsheet,
      QUD_VP_WEEKLY_CONFIG.sheets.portfolioHistory
    )
  );
  const requestTable = vpw_readTable_(
    vpw_sheet_(spreadsheet, QUD_VP_WEEKLY_CONFIG.sheets.requests)
  );
  const strategyHistoryTable = vpw_readTable_(
    vpw_sheet_(spreadsheet, QUD_VP_WEEKLY_CONFIG.sheets.strategyHistory)
  );

  const mismatches = [];
  const portfolioById = vpw_mapById_(
    portfolioTable.objects,
    'portfolio_id',
    mismatches,
    'PORTFOLIOS'
  );
  const apiById = vpw_mapById_(
    apiPortfolioTable.objects,
    'portfolio_id',
    mismatches,
    'API_PORTFOLIOS'
  );

  vpw_assertSameIdSet_(
    portfolioById,
    apiById,
    mismatches,
    'PORTFOLIOS',
    'API_PORTFOLIOS'
  );

  const apiPairs = [
    ['portfolio_id', 'portfolio_id', 'TEXT'],
    ['subscriber_id', 'subscriber_id', 'TEXT'],
    ['status', 'status', 'TEXT'],
    ['total_allocated_usd', 'total_allocated_usd', 'NUMBER'],
    ['current_balance_usd', 'current_balance_usd', 'NUMBER'],
    ['peak_balance_usd', 'peak_balance_usd', 'NUMBER'],
    ['portfolio_return_usd', 'portfolio_return_usd', 'NUMBER'],
    ['portfolio_return_pct', 'portfolio_return_pct', 'NUMBER'],
    ['current_drawdown_pct', 'current_drawdown_pct', 'NUMBER'],
    ['active_strategies_count', 'active_strategies_count', 'NUMBER']
  ];

  portfolioById.forEach((portfolioRow, portfolioId) => {
    const apiRow = apiById.get(portfolioId);
    if (!apiRow) return;

    vpw_compareRows_(
      portfolioRow,
      apiRow,
      apiPairs,
      mismatches,
      'PORTFOLIOS',
      'API_PORTFOLIOS',
      portfolioId
    );
  });


  const latestRequestsForValidation = requestTable.objects.filter((row) => (
    vpw_boolean_(row.is_latest_strategy_request) &&
    String(row.status) !== 'CANCELLED'
  ));
  const maxHistoryPeakByPortfolio = new Map();
  historyTable.objects.forEach((row) => {
    const portfolioId = String(row.portfolio_id);
    const peak = Number(row.peak_balance_usd) || 0;
    maxHistoryPeakByPortfolio.set(
      portfolioId,
      Math.max(maxHistoryPeakByPortfolio.get(portfolioId) || 0, peak)
    );
  });

  portfolioById.forEach((portfolioRow, portfolioId) => {
    const aggregate = vpw_aggregatePortfolio_(
      latestRequestsForValidation,
      portfolioId
    );
    const peakBalance = vpw_portfolioPeak_(
      maxHistoryPeakByPortfolio.get(portfolioId) || 0,
      aggregate.totalAllocated,
      aggregate.currentBalance,
      aggregate.currentBalance
    );
    const returnUsd = aggregate.currentBalance - aggregate.totalAllocated;
    const returnPct = aggregate.totalAllocated > 0
      ? returnUsd / aggregate.totalAllocated * 100
      : 0;
    const drawdownPct = peakBalance > 0
      ? Math.max(
          0,
          (peakBalance - aggregate.currentBalance) /
            peakBalance * 100
        )
      : 0;
    const rebuiltCurrent = {
      total_allocated_usd: aggregate.totalAllocated,
      current_balance_usd: aggregate.currentBalance,
      peak_balance_usd: peakBalance,
      portfolio_return_usd: returnUsd,
      portfolio_return_pct: returnPct,
      current_drawdown_pct: drawdownPct,
      active_strategies_count: aggregate.activeCount
    };
    const currentPairs = [
      ['total_allocated_usd', 'total_allocated_usd', 'NUMBER'],
      ['current_balance_usd', 'current_balance_usd', 'NUMBER'],
      ['peak_balance_usd', 'peak_balance_usd', 'NUMBER'],
      ['portfolio_return_usd', 'portfolio_return_usd', 'NUMBER'],
      ['portfolio_return_pct', 'portfolio_return_pct', 'NUMBER'],
      ['current_drawdown_pct', 'current_drawdown_pct', 'NUMBER'],
      ['active_strategies_count', 'active_strategies_count', 'NUMBER']
    ];
    vpw_compareRows_(
      rebuiltCurrent,
      portfolioRow,
      currentPairs,
      mismatches,
      'REBUILT_FROM_LATEST_REQUESTS',
      'PORTFOLIOS',
      portfolioId
    );
  });

  let candidateHistoryRows = historyTable.objects.slice();

  if (options.historyRowsSinceMs !== null) {
    const lowerBound = Number(options.historyRowsSinceMs) - 1000;
    candidateHistoryRows = candidateHistoryRows.filter((row) => {
      const value = Date.parse(String(row.updated_at_utc || ''));
      return Number.isFinite(value) && value >= lowerBound;
    });
  }

  if (
    options.requireRunHistory &&
    candidateHistoryRows.length === 0
  ) {
    mismatches.push({
      type: 'RUN_HISTORY_MISSING',
      history_rows_since_ms: options.historyRowsSinceMs
    });
  }

  const latestHistoryByPortfolio =
    vpw_latestHistoryByPortfolio_(candidateHistoryRows);

  if (options.compareHistory) {
    // Portfolio history is a financial snapshot. Request expiration can change
    // active-count/status after the snapshot without changing its financial KPI,
    // so those two operational fields are intentionally checked only between
    // `portfolios` and `api_portfolios`.
    const historyPairs = [
      ['portfolio_id', 'portfolio_id', 'TEXT'],
      ['total_allocated_usd', 'total_allocated_usd', 'NUMBER'],
      ['current_balance_usd', 'closing_balance_usd', 'NUMBER'],
      ['peak_balance_usd', 'peak_balance_usd', 'NUMBER'],
      ['portfolio_return_usd', 'portfolio_return_usd', 'NUMBER'],
      ['portfolio_return_pct', 'portfolio_return_pct', 'NUMBER'],
      ['current_drawdown_pct', 'drawdown_pct', 'NUMBER']
    ];

    const historyPortfolioIds =
      Array.from(latestHistoryByPortfolio.keys());

    historyPortfolioIds.forEach((portfolioId) => {
      const portfolioRow = portfolioById.get(portfolioId);
      const historyRow = latestHistoryByPortfolio.get(portfolioId);

      if (!portfolioRow) {
        mismatches.push({
          type: 'PORTFOLIO_MISSING_FOR_HISTORY',
          portfolio_id: portfolioId
        });
        return;
      }

      if (!historyRow) {
        mismatches.push({
          type: 'LATEST_HISTORY_MISSING',
          portfolio_id: portfolioId,
          history_scope:
            options.historyRowsSinceMs === null
              ? 'ALL'
              : 'CURRENT_RUN'
        });
        return;
      }

      // During a weekly run the new snapshot must match the current
      // portfolio. In a read-only check, a user may have added capital or a
      // strategy after the last closed week; that is valid and is checked
      // separately against the latest requests above.
      if (options.historyRowsSinceMs !== null) {
        vpw_compareRows_(
          portfolioRow,
          historyRow,
          historyPairs,
          mismatches,
          'PORTFOLIOS',
          'PORTFOLIO_HISTORY',
          portfolioId
        );

        const apiRow = apiById.get(portfolioId);
        if (apiRow) {
          vpw_compareRows_(
            apiRow,
            historyRow,
            historyPairs,
            mismatches,
            'API_PORTFOLIOS',
            'PORTFOLIO_HISTORY',
            portfolioId
          );
        }
      }

      try {
        const rebuilt = vpw_buildPortfolioSnapshot_({
          requests: requestTable.objects,
          strategyHistoryRows: strategyHistoryTable.objects,
          portfolioHistoryRows: historyTable.objects,
          portfolioId: portfolioId,
          periodEndKey: historyRow.period_end_utc
        });
        const rebuiltPairs = [
          ['total_allocated_usd', 'total_allocated_usd', 'NUMBER'],
          ['opening_balance_usd', 'opening_balance_usd', 'NUMBER'],
          ['profit_loss_usd', 'profit_loss_usd', 'NUMBER'],
          ['closing_balance_usd', 'closing_balance_usd', 'NUMBER'],
          ['peak_balance_usd', 'peak_balance_usd', 'NUMBER'],
          ['portfolio_return_usd', 'portfolio_return_usd', 'NUMBER'],
          ['portfolio_return_pct', 'portfolio_return_pct', 'NUMBER'],
          ['drawdown_pct', 'drawdown_pct', 'NUMBER'],
          ['active_strategies_count', 'active_strategies_count', 'NUMBER']
        ];
        vpw_compareRows_(
          rebuilt,
          historyRow,
          rebuiltPairs,
          mismatches,
          'REBUILT_FROM_STRATEGY_HISTORY',
          'PORTFOLIO_HISTORY',
          portfolioId
        );
      } catch (error) {
        mismatches.push({
          type: 'STRATEGY_HISTORY_REBUILD_FAILED',
          portfolio_id: portfolioId,
          period_end_utc: historyRow.period_end_utc,
          error: String(error && error.message || error)
        });
      }
    });
  }

  return {
    mismatches: mismatches,
    validatedPortfolios: portfolioById.size,
    validatedHistorySnapshots:
      options.compareHistory
        ? latestHistoryByPortfolio.size
        : 0,
    validatedStrategyHistorySnapshots:
      options.compareHistory
        ? latestHistoryByPortfolio.size
        : 0
  };
}

function vpw_compareRows_(
  leftRow,
  rightRow,
  pairs,
  mismatches,
  leftName,
  rightName,
  portfolioId
) {
  pairs.forEach((pair) => {
    const leftField = pair[0];
    const rightField = pair[1];
    const valueType = pair[2];
    const leftValue = leftRow[leftField];
    const rightValue = rightRow[rightField];
    const matches = valueType === 'NUMBER'
      ? vpw_numbersClose_(leftValue, rightValue)
      : String(leftValue).trim() ===
        String(rightValue).trim();

    if (!matches) {
      mismatches.push({
        type: 'VALUE_MISMATCH',
        portfolio_id: portfolioId,
        left_table: leftName,
        left_field: leftField,
        left_value: leftValue,
        right_table: rightName,
        right_field: rightField,
        right_value: rightValue
      });
    }
  });
}

function vpw_mapById_(
  rows,
  idField,
  mismatches,
  tableName
) {
  const result = new Map();

  rows.forEach((row) => {
    const id = String(row[idField] || '').trim();

    if (!id) {
      mismatches.push({
        type: 'EMPTY_ID',
        table: tableName,
        row_number: row._rowNumber
      });
      return;
    }

    if (result.has(id)) {
      mismatches.push({
        type: 'DUPLICATE_ID',
        table: tableName,
        id: id
      });
      return;
    }

    result.set(id, row);
  });

  return result;
}

function vpw_assertSameIdSet_(
  leftMap,
  rightMap,
  mismatches,
  leftName,
  rightName
) {
  leftMap.forEach((unused, id) => {
    if (!rightMap.has(id)) {
      mismatches.push({
        type: 'ID_MISSING',
        id: id,
        present_in: leftName,
        missing_from: rightName
      });
    }
  });

  rightMap.forEach((unused, id) => {
    if (!leftMap.has(id)) {
      mismatches.push({
        type: 'ID_MISSING',
        id: id,
        present_in: rightName,
        missing_from: leftName
      });
    }
  });
}

function vpw_latestHistoryByPortfolio_(rows) {
  const result = new Map();

  rows.forEach((row) => {
    const portfolioId = String(row.portfolio_id || '').trim();
    if (!portfolioId) return;

    const existing = result.get(portfolioId);
    if (!existing || vpw_historyIsLater_(row, existing)) {
      result.set(portfolioId, row);
    }
  });

  return result;
}

function vpw_historyIsLater_(candidate, existing) {
  let candidatePeriod = 0;
  let existingPeriod = 0;

  try {
    candidatePeriod = vpw_date_(candidate.period_end_utc);
  } catch (error) {
    candidatePeriod = 0;
  }

  try {
    existingPeriod = vpw_date_(existing.period_end_utc);
  } catch (error) {
    existingPeriod = 0;
  }

  if (candidatePeriod !== existingPeriod) {
    return candidatePeriod > existingPeriod;
  }

  const candidateUpdatedAt = Date.parse(
    String(candidate.updated_at_utc || '')
  );
  const existingUpdatedAt = Date.parse(
    String(existing.updated_at_utc || '')
  );

  return (
    (Number.isFinite(candidateUpdatedAt)
      ? candidateUpdatedAt
      : 0) >
    (Number.isFinite(existingUpdatedAt)
      ? existingUpdatedAt
      : 0)
  );
}

function vpw_numbersClose_(left, right) {
  const leftNumber = Number(left);
  const rightNumber = Number(right);

  if (
    !Number.isFinite(leftNumber) ||
    !Number.isFinite(rightNumber)
  ) {
    return false;
  }

  const tolerance =
    Math.max(
      1,
      Math.abs(leftNumber),
      Math.abs(rightNumber)
    ) * 1e-9;

  return Math.abs(leftNumber - rightNumber) <= tolerance;
}

function vpw_readTable_(sheet) {
  const values = sheet.getDataRange().getValues();
  if (!values.length) return { headers: [], objects: [] };

  const headers = values[0].map(
    (value) => String(value).trim()
  );
  const objects = values
    .slice(1)
    .map((row, index) => {
      const object = { _rowNumber: index + 2 };
      headers.forEach((header, column) => {
        if (header) object[header] = row[column];
      });
      return object;
    })
    .filter((object) => {
      const firstHeader = headers[0];
      return (
        firstHeader &&
        object[firstHeader] !== '' &&
        object[firstHeader] !== null
      );
    });

  return { headers: headers, objects: objects };
}

function vpw_firstEmptyRow_(sheet, column, startRow) {
  const lastRow = Math.max(
    sheet.getLastRow(),
    startRow - 1
  );
  if (lastRow < startRow) return startRow;

  const values = sheet
    .getRange(
      startRow,
      column,
      lastRow - startRow + 1,
      1
    )
    .getValues();

  for (let index = 0; index < values.length; index += 1) {
    if (
      values[index][0] === '' ||
      values[index][0] === null
    ) {
      return startRow + index;
    }
  }

  return lastRow + 1;
}

function vpw_headerMap_(headers) {
  const map = {};

  headers.forEach((header, index) => {
    if (header) map[header] = index;
  });

  return map;
}

function vpw_sheet_(spreadsheet, name) {
  const sheet = spreadsheet.getSheetByName(name);
  if (!sheet) throw new Error('SHEET_NOT_FOUND_' + name);
  return sheet;
}

function vpw_boolean_(value) {
  if (value === true) return true;
  return String(value).trim().toUpperCase() === 'TRUE';
}

function vpw_date_(value) {
  if (value instanceof Date) {
    return Date.UTC(
      value.getUTCFullYear(),
      value.getUTCMonth(),
      value.getUTCDate()
    );
  }

  if (
    typeof value === 'number' &&
    Number.isFinite(value)
  ) {
    const sheetsEpoch = Date.UTC(1899, 11, 30);
    return sheetsEpoch + Math.round(value) * 86400000;
  }

  const text = String(value || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);

  if (!match) throw new Error('INVALID_DATE_' + text);

  return Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3])
  );
}

function vpw_utcDate_(date) {
  return Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate()
  );
}

function vpw_dateKey_(value) {
  return Utilities.formatDate(
    new Date(vpw_date_(value)),
    'UTC',
    'yyyy-MM-dd'
  );
}
