(() => {
  'use strict';

  const ownerMode = Boolean(document.getElementById('view-portfolio'));
  const ENDPOINTS = Object.freeze(ownerMode ? {
    session: '/owner/api/session',
    portfolios: '/owner/api/vp/portfolios',
    portfolio: '/owner/api/vp/portfolio',
    strategies: '/owner/api/vp/strategies'
  } : {
    session: '/portal/vp/session',
    portfolios: '/portal/vp/portfolios',
    portfolio: '/portal/vp/portfolio',
    strategies: '/portal/vp/strategies'
  });

  const portfolioCheckInterval = 2 * 60 * 1000;
  let workspaceVersion = 0;
  const state = {
    portfolios: [],
    portfolioId: null,
    sessionPortfolioId: null,
    payload: null,
    availableStrategies: [],
    selectedRequestId: null,
    submitting: false,
    refresh: null,
    nextCheckAt: 0
  };

  const dom = {
    headerStatus: document.getElementById('header-status'),
    accessView: document.getElementById('access-view'),
    workspace: document.getElementById('workspace'),
    accessForm: document.getElementById('access-form'),
    accessKey: document.getElementById('access-key'),
    accessMessage: document.getElementById('access-message'),
    loginButton: document.getElementById('login-button'),
    logoutButton: document.getElementById('logout-button'),
    updateLabel: document.getElementById('update-label'),
    portfolioIdentity: document.getElementById('portfolio-identity'),
    portfolioStatus: document.getElementById('portfolio-status'),
    metricAllocated: document.getElementById('metric-allocated'),
    metricBalance: document.getElementById('metric-balance'),
    metricReturnUsd: document.getElementById('metric-return-usd'),
    metricReturnPct: document.getElementById('metric-return-pct'),
    metricDrawdown: document.getElementById('metric-drawdown'),
    metricActive: document.getElementById('metric-active'),
    portfolioChart: document.getElementById('portfolio-chart'),
    portfolioChartCount: document.getElementById('portfolio-chart-count'),
    strategyList: document.getElementById('strategy-list'),
    toggleObservation: document.getElementById('toggle-observation'),
    closeObservation: document.getElementById('close-observation'),
    observationForm: document.getElementById('observation-form'),
    observationMessage: document.getElementById('observation-message'),
    submitObservation: document.getElementById('submit-observation'),
    strategySelect: document.getElementById('strategy-select'),
    strategyAvailabilityNote: document.getElementById('strategy-availability-note'),
    strategyPreview: document.getElementById('strategy-preview'),
    previewReturn: document.getElementById('preview-return'),
    previewDd: document.getElementById('preview-dd'),
    previewTrades: document.getElementById('preview-trades'),
    previewWinrate: document.getElementById('preview-winrate'),
    previewPf: document.getElementById('preview-pf'),
    previewTrust: document.getElementById('preview-trust'),
    capitalInput: document.getElementById('capital-input'),
    periodSelect: document.getElementById('period-select'),
    drawdownInput: document.getElementById('drawdown-input'),
    strategyEmptyState: document.getElementById('strategy-empty-state'),
    strategyContent: document.getElementById('strategy-content'),
    strategyDetailTitle: document.getElementById('strategy-detail-title'),
    strategyRequestId: document.getElementById('strategy-request-id'),
    strategyStatus: document.getElementById('strategy-status'),
    detailAllocated: document.getElementById('detail-allocated'),
    detailBalance: document.getElementById('detail-balance'),
    detailReturn: document.getElementById('detail-return'),
    detailDrawdown: document.getElementById('detail-drawdown'),
    detailLimit: document.getElementById('detail-limit'),
    detailPeriod: document.getElementById('detail-period'),
    qualityReturn: document.getElementById('quality-return'),
    qualityDd: document.getElementById('quality-dd'),
    qualityTrades: document.getElementById('quality-trades'),
    qualityWinrate: document.getElementById('quality-winrate'),
    qualityPf: document.getElementById('quality-pf'),
    qualityTrust: document.getElementById('quality-trust'),
    strategyChart: document.getElementById('strategy-chart'),
    strategyChartCount: document.getElementById('strategy-chart-count'),
    historyContainer: document.getElementById('history-container'),
    emptyChartTemplate: document.getElementById('empty-chart-template')
  };

  const moneyFormatter = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  const compactNumberFormatter = new Intl.NumberFormat('ru-RU', {
    maximumFractionDigits: 2
  });
  const dateFormatter = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'UTC',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });

  function valueFrom(object, names) {
    for (const name of names) {
      const value = object && object[name];
      if (value !== undefined && value !== null && value !== '') return value;
    }
    return null;
  }

  function finiteNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  const integerFormatter = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });

  function formatMoney(value, formatter = moneyFormatter) {
    const number = finiteNumber(value);
    return number === null ? '—' : `$${formatter.format(number)}`;
  }

  function formatSignedMoney(value, formatter = moneyFormatter) {
    const number = finiteNumber(value);
    if (number === null) return '—';
    if (formatter === integerFormatter && Math.abs(number) < 0.5) return '$0';
    return `${number > 0 ? '+' : ''}$${formatter.format(number)}`;
  }

  function formatPercent(value, signed = false) {
    const number = finiteNumber(value);
    if (number === null) return '—';
    return `${signed && number > 0 ? '+' : ''}${compactNumberFormatter.format(number)}%`;
  }

  function formatDrawdown(value) {
    const number = finiteNumber(value);
    if (number === null) return '—';
    const magnitude = compactNumberFormatter.format(Math.abs(number));
    return magnitude === '0' ? '0%' : `-${magnitude}%`;
  }

  function formatNumber(value, formatter = compactNumberFormatter) {
    const number = finiteNumber(value);
    return number === null ? '—' : formatter.format(number);
  }

  function parseDate(value) {
    if (value === null || value === undefined || value === '') return null;
    if (value instanceof Date) return value;
    if (typeof value === 'number' && Number.isFinite(value)) {
      return new Date(Date.UTC(1899, 11, 30) + Math.round(value * 86400000));
    }
    const text = String(value).trim();
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (dateOnly) {
      return new Date(Date.UTC(
        Number(dateOnly[1]),
        Number(dateOnly[2]) - 1,
        Number(dateOnly[3])
      ));
    }
    const parsed = new Date(text);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  function formatDate(value) {
    const date = parseDate(value);
    return date ? dateFormatter.format(date) : '—';
  }

  function formatChartDate(value) {
    const date = parseDate(value);
    if (!date) return '—';
    return `${String(date.getUTCDate()).padStart(2, '0')}.${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  }

  function formatPeriod(code, startDate, endDate) {
    const labels = {
      '2_weeks': '2 недели',
      '1_month': '1 месяц',
      '3_months': '3 месяца'
    };
    const label = labels[String(code)] || String(code || 'Период');
    const start = formatDate(startDate);
    const end = formatDate(endDate);
    return start === '—' && end === '—' ? label : `${label} · ${start} — ${end}`;
  }

  function statusView(status) {
    const normalized = String(status || '').toUpperCase();
    const map = {
      ACTIVE: { label: 'Активна', className: 'is-active' },
      STOPPED_DD: { label: 'Остановлена по лимиту', className: 'is-stopped' },
      COMPLETED: { label: 'Завершена', className: 'is-completed' },
      CANCELLED: { label: 'Отменена', className: 'is-completed' }
    };
    return map[normalized] || { label: normalized || '—', className: '' };
  }

  function applyStatus(element, status) {
    const view = statusView(status);
    element.textContent = view.label;
    element.className = 'status-badge';
    if (view.className) element.classList.add(view.className);
  }

  function applySignedClass(element, value) {
    const number = finiteNumber(value);
    element.classList.remove('value-positive', 'value-negative');
    if (number > 0) element.classList.add('value-positive');
    if (number < 0) element.classList.add('value-negative');
  }

  function visibleReturn(value, precision) {
    const number = finiteNumber(value);
    return number !== null && Math.abs(number) < 0.5 * 10 ** -precision ? 0 : value;
  }

  function pluralWeeks(count) {
    const value = Number(count) || 0;
    const mod10 = value % 10;
    const mod100 = value % 100;
    if (mod10 === 1 && mod100 !== 11) return `${value} неделя`;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${value} недели`;
    return `${value} недель`;
  }

  function randomIdempotencyKey() {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
      return `vp-${globalThis.crypto.randomUUID()}`;
    }
    return `vp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  async function readJson(response) {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }

  async function apiRequest(url, options = {}) {
    const response = await fetch(url, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
      },
      ...options
    });
    const data = await readJson(response);

    if (response.status === 401 || response.status === 403) {
      const error = new Error('SESSION_EXPIRED');
      error.code = 'SESSION_EXPIRED';
      error.data = data;
      throw error;
    }

    if (!response.ok || data?.ok === false) {
      const error = new Error(data?.error || `HTTP_${response.status}`);
      error.code = data?.error || `HTTP_${response.status}`;
      error.status = data?.status || response.status;
      error.details = data?.details || null;
      error.data = data;
      throw error;
    }

    return data;
  }

  function showAccess(message = '') {
    state.refresh?.abort();
    workspaceVersion++;
    dom.toggleObservation.disabled = true;
    state.payload = null;
    state.portfolioId = null;
    state.sessionPortfolioId = null;
    state.availableStrategies = [];
    state.selectedRequestId = null;
    dom.workspace.hidden = true;
    dom.accessView.hidden = false;
    dom.accessMessage.textContent = message;
    dom.headerStatus.textContent = 'Защищённый кабинет';
    if (!ownerMode) dom.accessKey.focus();
  }

  function showWorkspace() {
    dom.accessView.hidden = true;
    dom.workspace.hidden = false;
    dom.accessMessage.textContent = '';
    dom.headerStatus.textContent = 'Сессия активна';
  }

  function handleApiError(error, fallback) {
    if (error?.code === 'SESSION_EXPIRED') {
      showAccess('Сессия завершена. Введите ключ повторно.');
      return true;
    }
    console.error(error);
    return fallback;
  }

  function extractPortfolios(data) {
    if (Array.isArray(data?.portfolios)) return data.portfolios;
    if (Array.isArray(data?.items)) return data.items;
    if (Array.isArray(data)) return data;
    return [];
  }

  function captureSessionPortfolioId(data) {
    const candidates = [
      data?.portfolio_id,
      data?.portfolioId,
      data?.session?.portfolio_id,
      data?.session?.portfolioId,
      data?.identity?.portfolio_id,
      data?.identity?.portfolioId,
      data?.data?.portfolio_id,
      data?.data?.portfolioId
    ];
    const value = candidates.find((item) => String(item || '').trim());
    if (value) state.sessionPortfolioId = String(value).trim();
    return state.sessionPortfolioId;
  }

  function safeErrorCode(error) {
    const value = String(error?.code || error?.message || '').trim();
    return /^[A-Z0-9_\-]{2,80}$/.test(value) ? value : 'DATA_ROUTE_ERROR';
  }

  function extractPayload(data) {
    const source = data?.portfolio_payload || data;
    const portfolio = source?.portfolio || source?.data?.portfolio || null;
    if (!portfolio) return null;

    const strategySlots = Array.isArray(source?.strategy_slots)
      ? source.strategy_slots
      : Array.isArray(source?.strategies)
        ? source.strategies
        : Array.isArray(source?.data?.strategy_slots)
          ? source.data.strategy_slots
          : [];
    const strategyHistory = Array.isArray(source?.strategy_history)
      ? source.strategy_history
      : Array.isArray(source?.data?.strategy_history)
        ? source.data.strategy_history
        : [];
    const portfolioHistory = Array.isArray(source?.portfolio_history)
      ? source.portfolio_history
      : Array.isArray(source?.data?.portfolio_history)
        ? source.data.portfolio_history
        : [];
    const availableStrategies = Array.isArray(source?.available_strategies)
      ? source.available_strategies
      : [];

    const enrichedSlots = strategySlots.map((slot) => ({
      ...slot,
      history: Array.isArray(slot.history)
        ? slot.history
        : strategyHistory.filter((row) => String(row.request_id) === String(slot.request_id))
    }));

    return {
      portfolio,
      strategySlots: enrichedSlots,
      strategyHistory,
      portfolioHistory,
      availableStrategies
    };
  }

  function extractAvailable(data, fallback = []) {
    const source = Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data?.available_strategies)
        ? data.available_strategies
        : Array.isArray(data?.all_items)
          ? data.all_items.filter((row) => row.is_available === true || String(row.is_available).toUpperCase() === 'TRUE')
          : fallback;
    return source.filter((item) => {
      if (typeof item === 'string') return Boolean(item.trim());
      return Boolean(String(item?.strategy_id || '').trim());
    });
  }

  function latestDateValue(candidates) {
    const values = candidates.filter(Boolean);
    if (!values.length) return null;
    return values
      .map((value) => ({ value, date: parseDate(value) }))
      .filter((item) => item.date)
      .sort((a, b) => b.date - a.date)[0]?.value || null;
  }

  function latestPortfolioChangeValue(payload) {
    return latestDateValue([
      payload?.portfolio?.last_recalc_utc,
      ...payload?.strategySlots?.flatMap((row) => [
        row.created_at_utc,
        row.completed_at_utc,
        row.last_update_utc,
        row.last_applied_period_end_utc
      ]) || []
    ]);
  }

  function latestHistoryPeriodValue(payload) {
    return latestDateValue(
      payload?.portfolioHistory?.map((row) => row.period_end_utc) || []
    );
  }

  function renderPortfolioSummary(payload) {
    const portfolio = payload.portfolio;
    const portfolioId = valueFrom(portfolio, ['portfolio_id', 'portfolioId']);
    dom.portfolioIdentity.textContent = portfolioId
      ? `Портфель ${portfolioId}`
      : 'Виртуальный портфель';
    applyStatus(dom.portfolioStatus, valueFrom(portfolio, ['status']));

    const allocated = valueFrom(portfolio, ['total_allocated_usd']);
    const balance = valueFrom(portfolio, ['current_balance_usd']);
    const returnUsd = visibleReturn(valueFrom(portfolio, ['portfolio_return_usd']), ownerMode ? 0 : 2);
    const returnPct = visibleReturn(valueFrom(portfolio, ['portfolio_return_pct']), 2);
    const drawdown = valueFrom(portfolio, ['current_drawdown_pct']);
    const active = valueFrom(portfolio, ['active_strategies_count']);

    const summaryFormatter = ownerMode ? integerFormatter : moneyFormatter;
    dom.metricAllocated.textContent = formatMoney(allocated, summaryFormatter);
    dom.metricBalance.textContent = formatMoney(balance, summaryFormatter);
    dom.metricReturnUsd.textContent = formatSignedMoney(returnUsd, summaryFormatter);
    dom.metricReturnPct.textContent = formatPercent(returnPct, true);
    dom.metricDrawdown.textContent = formatDrawdown(drawdown);
    dom.metricDrawdown.classList.toggle('has-drawdown', dom.metricDrawdown.textContent.startsWith('-'));
    dom.metricActive.textContent = formatNumber(active);
    applySignedClass(dom.metricReturnUsd, returnUsd);
    applySignedClass(dom.metricReturnPct, returnPct);

    const portfolioChanged = latestPortfolioChangeValue(payload);
    const historyCalculated = latestHistoryPeriodValue(payload);
    if (portfolioChanged && historyCalculated) {
      dom.updateLabel.textContent = `Портфель изменён: ${formatDate(portfolioChanged)} · История рассчитана по: ${formatDate(historyCalculated)}`;
    } else if (portfolioChanged) {
      dom.updateLabel.textContent = `Портфель изменён: ${formatDate(portfolioChanged)} · История ожидает первого расчёта`;
    } else if (historyCalculated) {
      dom.updateLabel.textContent = `История рассчитана по: ${formatDate(historyCalculated)}`;
    } else {
      dom.updateLabel.textContent = 'Ожидание первого обновления';
    }

    const history = [...payload.portfolioHistory].sort((a, b) => {
      return (parseDate(a.period_end_utc)?.getTime() || 0) -
        (parseDate(b.period_end_utc)?.getTime() || 0);
    });
    dom.portfolioChartCount.textContent = pluralWeeks(history.length);

    const balancePoints = [];
    const allocatedPoints = [];
    const firstHistory = history[0];
    const startingBalance = firstHistory
      ? finiteNumber(firstHistory.opening_balance_usd) ?? finiteNumber(firstHistory.total_allocated_usd)
      : null;
    const firstClosing = firstHistory ? finiteNumber(firstHistory.closing_balance_usd) : null;
    if (ownerMode && startingBalance !== null && firstClosing !== null &&
        Math.abs(startingBalance - firstClosing) > 0.005) {
      const firstEnd = parseDate(firstHistory.period_end_utc);
      const previousWeek = firstEnd
        ? new Date(firstEnd.getTime() - 7 * 86400000).toISOString().slice(0, 10)
        : firstHistory.period_end_utc;
      balancePoints.push({
        date: firstHistory.period_start_utc || previousWeek,
        value: startingBalance,
        allocated: startingBalance
      });
    }
    history.forEach((row) => {
      const closing = finiteNumber(row.closing_balance_usd);
      const allocatedForPeriod = finiteNumber(row.total_allocated_usd);
      if (closing !== null) {
        balancePoints.push({ date: row.period_end_utc, value: closing, allocated: allocatedForPeriod });
      }
      if (allocatedForPeriod !== null) {
        allocatedPoints.push({ date: row.period_end_utc, value: allocatedForPeriod });
      }
    });
    renderLineChart(
      dom.portfolioChart,
      balancePoints,
      'Тренд общего баланса портфеля',
      {
        referencePoints: allocatedPoints,
        referenceLabel: 'Распределено',
        ownerPortfolio: ownerMode,
        startingBalance
      }
    );
    if (ownerMode) renderOwnerOverview(payload, balancePoints, returnUsd, returnPct);
  }

  function renderOwnerOverview(payload, balancePoints, returnUsd, returnPct) {
    const portfolio = payload.portfolio;
    const values = {
      'overview-vp-allocated': formatMoney(valueFrom(portfolio, ['total_allocated_usd']), integerFormatter),
      'overview-vp-balance': formatMoney(valueFrom(portfolio, ['current_balance_usd']), integerFormatter),
      'overview-vp-result': formatSignedMoney(returnUsd, integerFormatter),
      'overview-vp-return': formatPercent(returnPct, true),
      'overview-vp-drawdown': formatDrawdown(valueFrom(portfolio, ['current_drawdown_pct'])),
      'overview-vp-active': formatNumber(valueFrom(portfolio, ['active_strategies_count']))
    };
    Object.entries(values).forEach(([id, value]) => {
      const element = document.getElementById(id);
      if (element) {
        element.textContent = value;
        if (id === 'overview-vp-drawdown') element.classList.toggle('has-drawdown', value.startsWith('-'));
      }
    });
    [
      ['overview-vp-result', returnUsd],
      ['overview-vp-return', returnPct]
    ].forEach(([id, value]) => {
      const card = document.getElementById(id)?.closest('.metric-card');
      if (!card) return;
      card.classList.toggle('is-positive', Number(value) > 0);
      card.classList.toggle('is-negative', Number(value) < 0);
    });
    const overviewChart = document.getElementById('overview-portfolio-chart');
    if (overviewChart) renderSparkline(overviewChart, balancePoints);
  }

  function renderSparkline(container, points) {
    container.replaceChildren();
    if (points.length < 2) {
      container.textContent = 'Тренд появится после второго обновления';
      return;
    }
    const values = points.map((point) => Number(point.value));
    const low = Math.min(...values);
    const high = Math.max(...values);
    const spread = Math.max(high - low, Math.abs(high) * .02, 1);
    const width = 300;
    const height = 90;
    const x = (index) => 10 + index / (points.length - 1) * 280;
    const y = (value) => 73 - (value - low) / spread * 55;
    const coordinates = values.map((value, index) => [x(index), y(value)]);
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('aria-hidden', 'true');
    const line = document.createElementNS(ns, 'path');
    line.setAttribute('d', coordinates.map(([px, py], index) =>
      `${index ? 'L' : 'M'} ${px.toFixed(2)} ${py.toFixed(2)}`).join(' '));
    line.setAttribute('class', 'sparkline-line');
    const endpoint = document.createElementNS(ns, 'circle');
    endpoint.setAttribute('cx', String(coordinates.at(-1)[0]));
    endpoint.setAttribute('cy', String(coordinates.at(-1)[1]));
    endpoint.setAttribute('r', '4');
    endpoint.setAttribute('class', 'sparkline-endpoint');
    svg.append(line, endpoint);
    container.append(svg);
  }

  function renderOwnerOverviewStrategies(slots) {
    const container = document.getElementById('overview-vp-strategies');
    if (!container) return;
    container.replaceChildren();
    if (!slots.length) {
      const empty = document.createElement('p');
      empty.className = 'vp-note';
      empty.textContent = 'Наблюдений пока нет.';
      container.append(empty);
      return;
    }
    slots.forEach((slot) => {
      const row = document.createElement('div');
      row.className = 'strategy-row';
      const name = document.createElement('span');
      const title = document.createElement('strong');
      title.textContent = String(slot.strategy_id || 'Стратегия');
      const subtitle = document.createElement('small');
      subtitle.textContent = `Наблюдение ${String(slot.request_id || '—')}`;
      name.append(title, subtitle);
      const status = document.createElement('em');
      status.textContent = statusView(slot.status).label;
      const result = document.createElement('span');
      result.className = 'result';
      result.textContent = formatPercent(slot.strategy_return_pct, true);
      if (Number(slot.strategy_return_pct) > 0) result.classList.add('positive');
      row.append(name, result, status);
      container.append(row);
    });
  }

  function renderStrategyList(payload) {
    dom.strategyList.replaceChildren();
    const slots = payload.strategySlots;
    if (ownerMode) renderOwnerOverviewStrategies(slots);
    if (!slots.length) {
      const empty = document.createElement('p');
      empty.className = 'strategy-list-empty';
      empty.textContent = ownerMode
        ? 'Стратегии пока не добавлены, начните первое наблюдение.'
        : 'Стратегии пока не добавлены. Начните первое наблюдение.';
      dom.strategyList.append(empty);
      clearStrategyDetail();
      return;
    }

    slots.forEach((slot) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'strategy-item';
      button.dataset.requestId = String(slot.request_id || '');
      if (String(slot.request_id) === String(state.selectedRequestId)) {
        button.classList.add('is-selected');
      }

      const title = document.createElement('span');
      title.className = 'strategy-item-title';
      title.textContent = String(slot.strategy_id || 'Стратегия');
      const meta = document.createElement('span');
      meta.className = 'strategy-item-meta';
      const status = document.createElement('span');
      status.textContent = statusView(slot.status).label;
      const result = document.createElement('span');
      result.textContent = formatPercent(slot.strategy_return_pct, true);
      meta.append(status, result);
      button.append(title, meta);
      button.addEventListener('click', () => selectStrategy(slot.request_id));
      dom.strategyList.append(button);
    });
  }

  function selectStrategy(requestId) {
    const slot = state.payload?.strategySlots.find((item) => {
      return String(item.request_id) === String(requestId);
    });
    if (!slot) return;
    state.selectedRequestId = slot.request_id;
    renderStrategyList(state.payload);
    renderStrategyDetail(slot);
  }

  function clearStrategyDetail() {
    state.selectedRequestId = null;
    dom.strategyContent.hidden = true;
    dom.strategyEmptyState.hidden = false;
  }

  function renderStrategyDetail(slot) {
    dom.strategyEmptyState.hidden = true;
    dom.strategyContent.hidden = false;
    dom.strategyDetailTitle.textContent = String(slot.strategy_id || 'Стратегия');
    dom.strategyRequestId.textContent = slot.request_id
      ? (ownerMode ? `№ наблюдения: ${slot.request_id}` : `Наблюдение ${slot.request_id}`)
      : (ownerMode ? '№ наблюдения: —' : 'Наблюдение');
    applyStatus(dom.strategyStatus, slot.status);

    dom.detailAllocated.textContent = formatMoney(slot.allocated_balance_usd, ownerMode ? integerFormatter : moneyFormatter);
    dom.detailBalance.textContent = formatMoney(slot.current_balance_usd, ownerMode ? integerFormatter : moneyFormatter);
    const result = ownerMode ? visibleReturn(slot.strategy_return_pct, 2) : slot.strategy_return_pct;
    dom.detailReturn.textContent = formatPercent(result, true);
    applySignedClass(dom.detailReturn, result);
    if (ownerMode) {
      const drawdown = formatDrawdown(slot.current_drawdown_pct);
      dom.detailDrawdown.textContent = drawdown;
      dom.detailDrawdown.classList.toggle('value-negative', drawdown.startsWith('-'));
    } else {
      dom.detailDrawdown.textContent = formatPercent(slot.current_drawdown_pct);
    }
    dom.detailLimit.textContent = formatPercent(slot.max_drawdown_limit_pct);
    const periodText = formatPeriod(
      slot.period_code,
      slot.start_date_utc,
      slot.end_date_utc
    );
    if (ownerMode) {
      const [periodLabel, periodDates] = periodText.split(' · ');
      const labelLine = document.createElement('span');
      labelLine.textContent = periodLabel;
      dom.detailPeriod.replaceChildren(labelLine);
      if (periodDates) {
        const datesLine = document.createElement('span');
        datesLine.textContent = periodDates;
        dom.detailPeriod.append(datesLine);
      }
    } else {
      dom.detailPeriod.textContent = periodText;
    }

    dom.qualityReturn.textContent = formatPercent(slot.strategy_return_since_start_pct, true);
    dom.qualityDd.textContent = formatPercent(slot.max_drawdown_since_start_pct);
    dom.qualityTrades.textContent = formatNumber(slot.closed_trades_total);
    dom.qualityWinrate.textContent = formatPercent(slot.win_ratio_pct);
    dom.qualityPf.textContent = formatNumber(slot.profit_factor);
    dom.qualityTrust.textContent = formatNumber(slot.trust_score, ownerMode ? integerFormatter : compactNumberFormatter);
    applySignedClass(dom.qualityReturn, slot.strategy_return_since_start_pct);

    const history = [...(slot.history || [])].sort((a, b) => {
      return (parseDate(a.period_end_utc)?.getTime() || 0) -
        (parseDate(b.period_end_utc)?.getTime() || 0);
    });
    dom.strategyChartCount.textContent = pluralWeeks(history.length);
    const chartPoints = [];
    const startingBalance = history.length
      ? finiteNumber(history[0].opening_balance_usd) ?? finiteNumber(slot.allocated_balance_usd)
      : finiteNumber(slot.allocated_balance_usd);
    if (history.length) {
      const firstOpening = finiteNumber(history[0].opening_balance_usd);
      if (firstOpening !== null) {
        chartPoints.push({
          date: history[0].period_start_utc || slot.start_date_utc,
          value: firstOpening,
          allocated: startingBalance
        });
      }
      history.forEach((row) => {
        const closing = finiteNumber(row.closing_balance_usd);
        if (closing !== null) chartPoints.push({
          date: row.period_end_utc,
          value: closing,
          allocated: finiteNumber(slot.allocated_balance_usd)
        });
      });
    }
    renderLineChart(dom.strategyChart, chartPoints, `История баланса ${slot.strategy_id}`, {
      ownerPortfolio: ownerMode,
      startingBalance
    });
    renderHistory(history, slot);
  }

  function renderHistory(history, slot) {
    dom.historyContainer.replaceChildren();
    if (!history.length) {
      const empty = document.createElement('p');
      empty.className = 'history-empty';
      empty.textContent = slot.status === 'ACTIVE'
        ? 'Ожидаем подтверждения первого периода.'
        : 'Завершённые недельные обновления пока отсутствуют.';
      dom.historyContainer.append(empty);
      return;
    }

    const scroll = document.createElement('div');
    scroll.className = 'history-scroll';
    const table = document.createElement('table');
    const thead = document.createElement('thead');
    thead.innerHTML = '<tr><th>Неделя</th><th>Открытие</th><th>Результат</th><th>P/L</th><th>Закрытие</th><th>Просадка</th><th>Статус</th></tr>';
    const tbody = document.createElement('tbody');

    history.forEach((row, index) => {
      const tr = document.createElement('tr');
      const start = parseDate(row.period_start_utc);
      const end = parseDate(row.period_end_utc);
      const days = start && end ? (end - start) / 86400000 : null;
      const firstPartial = index === 0 && days !== null && days >= 0 && days < 6 &&
        formatDate(row.period_start_utc) === formatDate(slot.start_date_utc);
      const values = [
        firstPartial ? formatDate(row.period_start_utc) + ' – ' + formatDate(row.period_end_utc)
          : formatDate(row.period_end_utc),
        formatMoney(row.opening_balance_usd),
        formatPercent(row.period_return_pct, true),
        formatSignedMoney(row.profit_loss_usd),
        formatMoney(row.closing_balance_usd),
        formatPercent(row.drawdown_pct),
        statusView(row.status_after_update).label
      ];
      values.forEach((value) => {
        const td = document.createElement('td');
        td.textContent = value;
        tr.append(td);
      });
      tbody.append(tr);
    });

    table.append(thead, tbody);
    scroll.append(table);
    dom.historyContainer.append(scroll);
  }

  function niceChartStep(value) {
    const magnitude = 10 ** Math.floor(Math.log10(Math.max(value, 0.000001)));
    return [1, 2, 2.5, 5, 10].find((factor) => factor * magnitude >= value) * magnitude;
  }

  function renderLineChart(container, points, ariaLabel, options = {}) {
    container.replaceChildren();
    if (points.length < 2) {
      container.append(dom.emptyChartTemplate.content.cloneNode(true));
      return;
    }

    const referencePoints = Array.isArray(options.referencePoints)
      ? options.referencePoints.filter((point) => finiteNumber(point?.value) !== null)
      : [];
    const ownerPortfolio = options.ownerPortfolio === true;
    const referenceLabel = String(options.referenceLabel || 'Распределено');
    const width = 920;
    const height = container.classList.contains('small') ? 230 : 275;
    const padding = { top: 24, right: 22, bottom: 36, left: 70 };
    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;
    const values = ownerPortfolio
      ? points.map((point) => point.value)
      : [...points.map((point) => point.value), ...referencePoints.map((point) => point.value)];
    let min = Math.min(...values);
    let max = Math.max(...values);
    let yTicks = [];
    const startingBalance = finiteNumber(options.startingBalance) ?? points[0].value;
    if (ownerPortfolio) {
      const step = niceChartStep(Math.max(max - min, Math.abs(max) * 0.005, 1) / 4);
      min = min >= startingBalance
        ? startingBalance
        : Math.floor(min / step) * step;
      max = Math.ceil(max / step) * step;
      if (max <= min) max = min + step;
      for (let tick = Math.ceil(min / step) * step; tick <= max + step * 0.001; tick += step) {
        yTicks.push(Number(tick.toFixed(6)));
      }
    } else {
      const spread = max - min;
      const buffer = spread === 0
        ? Math.max(Math.abs(max) * 0.015, 1)
        : spread * 0.17;
      min -= buffer;
      max += buffer;
    }

    const x = (index) => padding.left + (index / (points.length - 1)) * chartWidth;
    const y = (value) => padding.top + ((max - value) / (max - min)) * chartHeight;
    const coordinates = points.map((point, index) => ({
      ...point,
      x: x(index),
      y: y(point.value)
    }));
    const linePath = coordinates.map((point, index) => {
      return `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
    }).join(' ');
    const pointIndexByDate = new Map(
      points.map((point, index) => [String(point.date || ''), index])
    );
    const referenceCoordinates = referencePoints.map((point, index) => {
      const matchedIndex = pointIndexByDate.has(String(point.date || ''))
        ? pointIndexByDate.get(String(point.date || ''))
        : Math.min(index, points.length - 1);
      return {
        ...point,
        x: x(matchedIndex),
        y: y(point.value)
      };
    });
    const referenceLinePath = !ownerPortfolio && referenceCoordinates.length >= 2
      ? referenceCoordinates.map((point, index) => {
          return `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
        }).join(' ')
      : '';
    const baseY = padding.top + chartHeight;
    const areaPath = `${linePath} L ${coordinates[coordinates.length - 1].x.toFixed(2)} ${baseY.toFixed(2)} L ${coordinates[0].x.toFixed(2)} ${baseY.toFixed(2)} Z`;

    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('class', 'chart-svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', ariaLabel);

    const gradientId = `qud-chart-fill-${String(container.id || 'chart').replace(/[^a-zA-Z0-9_-]/g, '')}`;
    if (!ownerPortfolio) {
      const defs = document.createElementNS(svgNs, 'defs');
      const gradient = document.createElementNS(svgNs, 'linearGradient');
      gradient.id = gradientId;
      gradient.setAttribute('x1', '0');
      gradient.setAttribute('y1', '0');
      gradient.setAttribute('x2', '0');
      gradient.setAttribute('y2', '1');
      const topStop = document.createElementNS(svgNs, 'stop');
      topStop.setAttribute('offset', '0%');
      topStop.setAttribute('stop-color', ownerMode ? '#aeb5bb' : '#74b47d');
      topStop.setAttribute('stop-opacity', ownerMode ? '0.20' : '0.30');
      const bottomStop = document.createElementNS(svgNs, 'stop');
      bottomStop.setAttribute('offset', '100%');
      bottomStop.setAttribute('stop-color', ownerMode ? '#aeb5bb' : '#74b47d');
      bottomStop.setAttribute('stop-opacity', '0');
      gradient.append(topStop, bottomStop);
      defs.append(gradient);
      svg.append(defs);
    }

    const gridLevels = ownerPortfolio
      ? yTicks.map(y)
      : Array.from({ length: 4 }, (_, index) => padding.top + (index / 3) * chartHeight);
    gridLevels.forEach((lineY) => {
      const line = document.createElementNS(svgNs, 'line');
      line.setAttribute('class', 'chart-grid-line');
      line.setAttribute('x1', String(padding.left));
      line.setAttribute('x2', String(padding.left + chartWidth));
      line.setAttribute('y1', String(lineY));
      line.setAttribute('y2', String(lineY));
      svg.append(line);
    });

    const area = document.createElementNS(svgNs, 'path');
    area.setAttribute('class', 'chart-area');
    area.setAttribute('d', areaPath);
    if (!ownerPortfolio) area.style.fill = `url(#${gradientId})`;
    svg.append(area);

    if (referenceLinePath) {
      const referenceLine = document.createElementNS(svgNs, 'path');
      referenceLine.setAttribute('class', 'chart-reference-line');
      referenceLine.setAttribute('d', referenceLinePath);
      svg.append(referenceLine);

      referenceCoordinates.forEach((point) => {
        const circle = document.createElementNS(svgNs, 'circle');
        circle.setAttribute('class', 'chart-reference-point');
        circle.setAttribute('cx', String(point.x));
        circle.setAttribute('cy', String(point.y));
        circle.setAttribute('r', '3');
        const title = document.createElementNS(svgNs, 'title');
        title.textContent = `${referenceLabel}: ${formatMoney(point.value)} · ${formatDate(point.date)}`;
        circle.append(title);
        svg.append(circle);
      });
    }

    const line = document.createElementNS(svgNs, 'path');
    line.setAttribute('class', 'chart-line');
    line.setAttribute('d', linePath);
    svg.append(line);

    const hoverTargets = [];
    coordinates.forEach((point) => {
      const group = ownerPortfolio ? document.createElementNS(svgNs, 'g') : svg;
      const circle = document.createElementNS(svgNs, 'circle');
      circle.setAttribute('class', 'chart-point');
      circle.setAttribute('cx', String(point.x));
      circle.setAttribute('cy', String(point.y));
      circle.setAttribute('r', ownerPortfolio ? '2.25' : '4');
      group.append(circle);
      if (ownerPortfolio) {
        const hit = document.createElementNS(svgNs, 'circle');
        hit.setAttribute('class', 'chart-hit-target');
        hit.setAttribute('cx', String(point.x));
        hit.setAttribute('cy', String(point.y));
        hit.setAttribute('r', '14');
        group.append(hit);
        group.setAttribute('tabindex', '0');
        group.setAttribute('role', 'img');
        group.setAttribute('aria-label', `Баланс ${formatMoney(point.value)} на ${formatDate(point.date)}`);
        svg.append(group);
        hoverTargets.push({ group, point });
      } else {
        const title = document.createElementNS(svgNs, 'title');
        title.textContent = `Баланс: ${formatMoney(point.value)} · ${formatDate(point.date)}`;
        circle.append(title);
      }
    });

    const axisMoney = (value) => `$${new Intl.NumberFormat('ru-RU', {
      maximumFractionDigits: Number.isInteger(value) ? 0 : 2
    }).format(value)}`;
    const axisLabels = ownerPortfolio
      ? yTicks.map((tick) => ({ x: 4, y: y(tick) + 4, text: axisMoney(tick), anchor: 'start' }))
      : [
          { x: 4, y: padding.top + 4, text: formatMoney(max), anchor: 'start' },
          { x: 4, y: baseY, text: formatMoney(min), anchor: 'start' }
        ];
    if (ownerPortfolio && !yTicks.some((tick) => Math.abs(y(tick) - y(startingBalance)) < 13)) {
      axisLabels.push({ x: 4, y: y(startingBalance) + 4, text: axisMoney(startingBalance), anchor: 'start' });
    }
    axisLabels.push(
      { x: padding.left, y: height - 8, text: formatChartDate(points[0].date), anchor: 'start' },
      { x: padding.left + chartWidth, y: height - 8, text: formatChartDate(points[points.length - 1].date), anchor: 'end' }
    );
    axisLabels.forEach((label) => {
      const text = document.createElementNS(svgNs, 'text');
      text.setAttribute('class', 'chart-label');
      text.classList.add(label.y === height - 8 ? 'chart-label-date' : 'chart-label-money');
      text.setAttribute('x', String(label.x));
      text.setAttribute('y', String(label.y));
      text.setAttribute('text-anchor', label.anchor);
      text.textContent = label.text;
      svg.append(text);
    });

    container.append(svg);
    if (ownerPortfolio) {
      const tooltip = document.createElement('div');
      tooltip.className = 'chart-tooltip';
      tooltip.hidden = true;
      container.append(tooltip);
      const showTooltip = (point) => {
        tooltip.textContent = formatMoney(point.value);
        tooltip.hidden = false;
        const scale = svg.getBoundingClientRect().width / width;
        tooltip.style.left = `${Math.max(4, Math.min(point.x * scale + 12, container.clientWidth - tooltip.offsetWidth - 4))}px`;
        const top = point.y * scale - tooltip.offsetHeight - 8;
        tooltip.style.top = `${top < 4 ? point.y * scale + 16 : top}px`;
      };
      hoverTargets.forEach(({ group, point }) => {
        group.addEventListener('pointerenter', () => showTooltip(point));
        group.addEventListener('pointerleave', () => { tooltip.hidden = true; });
        group.addEventListener('focus', () => showTooltip(point));
        group.addEventListener('blur', () => { tooltip.hidden = true; });
      });
    }
  }

  function renderAvailableStrategies(items) {
    state.availableStrategies = items.map((item) => {
      return typeof item === 'string' ? { strategy_id: item } : item;
    });
    dom.strategySelect.replaceChildren();

    if (ownerMode) dom.strategyAvailabilityNote.hidden = state.availableStrategies.length > 0;
    if (!state.availableStrategies.length) {
      dom.strategySelect.append(new Option('Нет доступных стратегий', ''));
      dom.strategySelect.disabled = true;
      dom.submitObservation.disabled = true;
      dom.strategyAvailabilityNote.textContent = 'Все доступные стратегии уже активны в портфеле.';
      dom.strategyPreview.hidden = true;
      return;
    }

    dom.strategySelect.append(new Option('Выберите стратегию', ''));
    state.availableStrategies.forEach((item) => {
      const strategyId = String(item.strategy_id || '').trim();
      const returnPct = finiteNumber(item.strategy_return_since_start_pct);
      const label = returnPct === null
        ? strategyId
        : `${strategyId} · ${formatPercent(returnPct, true)}`;
      dom.strategySelect.append(new Option(label, strategyId));
    });
    dom.strategySelect.disabled = false;
    dom.submitObservation.disabled = false;
    dom.strategyAvailabilityNote.textContent = `Доступно стратегий: ${state.availableStrategies.length}.`;
    renderStrategyPreview();
  }

  function renderStrategyPreview() {
    const strategyId = dom.strategySelect.value;
    const item = state.availableStrategies.find((row) => String(row.strategy_id) === strategyId);
    if (!item) {
      dom.strategyPreview.hidden = true;
      return;
    }
    dom.strategyPreview.hidden = false;
    dom.previewReturn.textContent = formatPercent(item.strategy_return_since_start_pct, true);
    dom.previewDd.textContent = formatPercent(item.max_drawdown_since_start_pct);
    dom.previewTrades.textContent = formatNumber(item.closed_trades_total);
    dom.previewWinrate.textContent = formatPercent(item.win_ratio_pct);
    dom.previewPf.textContent = formatNumber(item.profit_factor);
    dom.previewTrust.textContent = formatNumber(item.trust_score, ownerMode ? integerFormatter : compactNumberFormatter);
    applySignedClass(dom.previewReturn, item.strategy_return_since_start_pct);
  }

  async function loadPortfolio(portfolioId, version = workspaceVersion) {
    const requestedId = String(portfolioId || '').trim();
    const portfolioUrl = requestedId
      ? `${ENDPOINTS.portfolio}?portfolio_id=${encodeURIComponent(requestedId)}`
      : ENDPOINTS.portfolio;
    const portfolioData = await apiRequest(portfolioUrl);
    const payload = extractPayload(portfolioData);
    if (!payload) throw new Error('PORTFOLIO_PAYLOAD_MISSING');

    const resolvedId = String(
      payload.portfolio.portfolio_id || requestedId || state.sessionPortfolioId || ''
    ).trim();
    if (!resolvedId) throw new Error('PORTFOLIO_ID_MISSING');


    let strategiesData = null;
    try {
      const strategiesUrl = `${ENDPOINTS.strategies}?portfolio_id=${encodeURIComponent(resolvedId)}`;
      strategiesData = await apiRequest(strategiesUrl);
    } catch (error) {
      if (error?.code === 'SESSION_EXPIRED') throw error;
      try {
        strategiesData = await apiRequest(ENDPOINTS.strategies);
      } catch (fallbackError) {
        if (fallbackError?.code === 'SESSION_EXPIRED') throw fallbackError;
        strategiesData = { items: payload.availableStrategies || [] };
      }
    }

    if (version !== workspaceVersion) return;
    const draft = ownerMode && !dom.observationForm.hidden && state.portfolioId === resolvedId
      ? dom.strategySelect.value : '';
    state.portfolioId = resolvedId;
    state.sessionPortfolioId = state.sessionPortfolioId || resolvedId;
    payload.availableStrategies = extractAvailable(strategiesData, payload.availableStrategies);
    renderPortfolio(payload);
    renderAvailableStrategies(payload.availableStrategies);
    if (draft && state.availableStrategies.some(item => String(item.strategy_id) === draft)) {
      dom.strategySelect.value = draft;
      renderStrategyPreview();
    }
  }

  function renderPortfolio(payload) {
    state.payload = payload;
    state.nextCheckAt = Date.now() + portfolioCheckInterval;
    renderPortfolioSummary(payload);
    if (!state.selectedRequestId || !payload.strategySlots.some((slot) => String(slot.request_id) === String(state.selectedRequestId))) {
      const active = payload.strategySlots.find((slot) => String(slot.status) === 'ACTIVE');
      state.selectedRequestId = (active || payload.strategySlots[0] || {}).request_id || null;
    }
    renderStrategyList(payload);
    if (state.selectedRequestId) selectStrategy(state.selectedRequestId);
    else clearStrategyDetail();
  }

  function portfolioVisible() {
    return document.visibilityState === 'visible' && !dom.workspace.hidden &&
      document.getElementById('owner-shell')?.hidden === false &&
      document.querySelector('#view-portfolio:not([hidden]), #view-overview:not([hidden]) .portfolio-summary:not([hidden])');
  }

  async function checkPortfolioUpdate() {
    if (state.refresh || state.submitting || dom.toggleObservation.disabled ||
        Date.now() < state.nextCheckAt || !portfolioVisible() ||
        !state.payload?.strategySlots.some(slot => slot.status === 'ACTIVE')) return;

    state.nextCheckAt = Date.now() + portfolioCheckInterval;
    const controller = new AbortController();
    state.refresh = controller;
    const {signal} = controller;
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      // Read just the owner summary on unchanged weeks. A zero-return week also
      // advances last_recalc_utc, even if the balance has not moved.
      const summaries = extractPortfolios(await apiRequest(ENDPOINTS.portfolios, {signal}));
      const summary = summaries.find(row => String(row.portfolio_id) === state.portfolioId);
      if (signal.aborted || !summary || !portfolioVisible()) return;
      const fields = ['last_recalc_utc', 'current_balance_usd', 'total_allocated_usd', 'active_strategies_count'];
      if (summary.last_recalc_utc && fields.every(key => summary[key] === state.payload.portfolio[key])) return;

      const payload = extractPayload(await apiRequest(ENDPOINTS.portfolio, {signal}));
      if (signal.aborted || !portfolioVisible() || String(payload?.portfolio.portfolio_id) !== state.portfolioId) return;
      renderPortfolio(payload);
      if (dom.observationForm.hidden) renderAvailableStrategies(payload.availableStrategies);
    } catch (error) {
      // A transient error leaves the previous history on screen until the next check.
      if (!signal.aborted && error?.code === 'SESSION_EXPIRED') handleApiError(error, false);
    } finally {
      clearTimeout(timeout);
      state.refresh = null;
    }
  }

  async function loadWorkspace(sessionData = null) {
    state.refresh?.abort();
    const version = ++workspaceVersion;
    showWorkspace();
    dom.toggleObservation.disabled = true;
    captureSessionPortfolioId(sessionData);
    dom.updateLabel.textContent = 'Загрузка данных…';

    try {
      let portfolios = [];
      try {
        const portfoliosData = await apiRequest(ENDPOINTS.portfolios);
        portfolios = extractPortfolios(portfoliosData);
      } catch (error) {
        if (error?.code === 'SESSION_EXPIRED') throw error;
      }
      if (version !== workspaceVersion) return;
      state.portfolios = portfolios;

      const queryId = ownerMode ? '' : String(
        new URLSearchParams(window.location.search).get('portfolio_id') || ''
      ).trim();
      const listed = portfolios.find((item) => (
        String(item.portfolio_id || '') === queryId
      ));
      const selectedId = queryId
        ? (listed?.portfolio_id || queryId)
        : (portfolios[0]?.portfolio_id || state.sessionPortfolioId || null);

      try {
        await loadPortfolio(selectedId, version);
      } catch (error) {
        if (error?.code === 'SESSION_EXPIRED') throw error;
        if (version !== workspaceVersion) return;
        if (!queryId && selectedId) {
          await loadPortfolio(null, version);
        } else {
          throw error;
        }
      }
      if (version === workspaceVersion) {
        dom.toggleObservation.disabled = false;
        if (ownerMode) window.dispatchEvent(new CustomEvent('owner:portfolio-loaded', {detail:{ok:true}}));
      }
    } catch (error) {
      if (version !== workspaceVersion) return;
      if (ownerMode) window.dispatchEvent(new CustomEvent('owner:portfolio-loaded', {detail:{ok:false}}));
      if (handleApiError(error, false)) return;
      const code = safeErrorCode(error);
      dom.updateLabel.textContent = `Не удалось загрузить данные · ${code}`;
      dom.portfolioIdentity.textContent = 'Ошибка загрузки портфеля';
      dom.toggleObservation.disabled = true;
    }
  }

  async function checkSession() {
    try {
      const response = await fetch(ENDPOINTS.session, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      });
      const data = await readJson(response);
      if (response.ok && data?.ok === true && data?.authenticated === true) {
        captureSessionPortfolioId(data);
        await loadWorkspace(data);
        return;
      }
      showAccess();
    } catch {
      showAccess('Не удалось проверить защищённую сессию. Повторите вход.');
    }
  }

  function setObservationForm(open) {
    dom.observationForm.hidden = !open;
    dom.toggleObservation.hidden = open;
    dom.observationMessage.textContent = '';
    dom.observationMessage.classList.remove('is-success');
    if (open) dom.strategySelect.focus();
  }

  const observationAmounts = [1000, 5000, 10000, 15000, 20000, 25000];
  if (ownerMode) {
    const amountFormat = new Intl.NumberFormat('ru-RU');
    for (const amount of observationAmounts) {
      dom.capitalInput.add(new Option(amountFormat.format(amount), String(amount)));
    }
    for (let limit = 4; limit <= 10; limit += 1) {
      dom.drawdownInput.add(new Option(amountFormat.format(limit) + '%', String(limit)));
    }
  }

  function validateObservation() {
    const strategyId = dom.strategySelect.value.trim();
    const capital = finiteNumber(dom.capitalInput.value);
    const drawdown = finiteNumber(dom.drawdownInput.value);
    const period = dom.periodSelect.value;

    if (!strategyId) return { error: 'Выберите стратегию.' };
    if (!observationAmounts.includes(capital)) {
      return { error: 'Выберите одну из сумм: 1 000, 5 000, 10 000, 15 000, 20 000 или 25 000 USD.' };
    }
    if (!Number.isInteger(drawdown) || drawdown < 4 || drawdown > 10) {
      return { error: 'Выберите целое число от 4 до 10%.' };
    }
    if (!['2_weeks', '1_month', '3_months'].includes(period)) {
      return { error: 'Выберите допустимый период.' };
    }
    return { strategyId, capital, drawdown, period };
  }

  function observationErrorMessage(error) {
    const messages = {
      INVALID_ALLOCATED_BALANCE: 'Выберите одну из сумм: 1 000, 5 000, 10 000, 15 000, 20 000 или 25 000 USD.',
      INVALID_DRAWDOWN_LIMIT: 'Выберите целое число от 4 до 10%.',
      INVALID_PERIOD_CODE: 'Выбран недопустимый период.',
      ACTIVE_REQUEST_EXISTS: 'Эта стратегия уже находится под активным наблюдением.',
      STRATEGY_NOT_AVAILABLE: 'Стратегия сейчас недоступна для нового наблюдения.',
      STRATEGY_NOT_FOUND: 'Стратегия не найдена.',
      PORTFOLIO_NOT_FOUND: 'Портфель не найден или недоступен.',
      IDEMPOTENCY_KEY_CONFLICT: 'Запрос уже использован с другими параметрами. Повторите отправку.'
    };
    return messages[error?.code] || 'Не удалось начать наблюдение. Повторите попытку.';
  }

  if (!ownerMode) dom.accessForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const key = dom.accessKey.value.trim();
    dom.accessMessage.textContent = '';
    if (!key) {
      dom.accessMessage.textContent = 'Введите ключ доступа.';
      dom.accessKey.focus();
      return;
    }

    dom.loginButton.disabled = true;
    dom.accessKey.disabled = true;
    dom.loginButton.textContent = 'Проверка…';
    try {
      const response = await fetch(ENDPOINTS.session, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ access_key: key })
      });
      const data = await readJson(response);
      if (!response.ok || data?.ok !== true || data?.authenticated !== true) {
        dom.accessMessage.textContent = response.status === 429
          ? 'Слишком много попыток. Повторите позднее.'
          : 'Ключ доступа не принят.';
        return;
      }
      dom.accessKey.value = '';
      captureSessionPortfolioId(data);
      await loadWorkspace(data);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      dom.accessMessage.textContent = 'Не удалось подключиться к защищённому сервису.';
    } finally {
      dom.accessKey.value = '';
      dom.loginButton.disabled = false;
      dom.accessKey.disabled = false;
      dom.loginButton.textContent = 'Войти';
      if (!dom.accessView.hidden) dom.accessKey.focus();
    }
  });

  if (!ownerMode) dom.logoutButton.addEventListener('click', async () => {
    dom.logoutButton.disabled = true;
    dom.logoutButton.textContent = 'Выход…';
    try {
      await apiRequest(ENDPOINTS.session, { method: 'DELETE' });
      showAccess();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      if (!handleApiError(error, false)) {
        dom.updateLabel.textContent = 'Не удалось завершить сессию';
      }
    } finally {
      dom.logoutButton.disabled = false;
      dom.logoutButton.textContent = 'Выйти';
    }
  });

  dom.toggleObservation.addEventListener('click', () => setObservationForm(true));
  dom.closeObservation.addEventListener('click', () => setObservationForm(false));
  dom.strategySelect.addEventListener('change', renderStrategyPreview);

  dom.observationForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    dom.observationMessage.classList.remove('is-success');
    dom.observationMessage.textContent = '';
    const validated = validateObservation();
    if (validated.error) {
      dom.observationMessage.textContent = validated.error;
      return;
    }

    state.refresh?.abort();
    state.submitting = true;
    dom.submitObservation.disabled = true;
    dom.submitObservation.textContent = 'Запуск…';
    try {
      const data = await apiRequest(ENDPOINTS.portfolio, {
        method: 'POST',
        body: JSON.stringify({
          portfolio_id: state.portfolioId,
          strategy_id: validated.strategyId,
          start_balance_usd: validated.capital,
          max_drawdown_limit_pct: validated.drawdown,
          period: validated.period,
          idempotency_key: randomIdempotencyKey()
        })
      });

      const payload = extractPayload(data);
      if (payload) {
        state.payload = payload;
        state.selectedRequestId = data?.request?.request_id || payload.strategySlots.find((slot) => String(slot.strategy_id) === validated.strategyId)?.request_id || null;
      }
      dom.observationMessage.textContent = 'Наблюдение запущено. Стратегия добавлена в портфель.';
      dom.observationMessage.classList.add('is-success');
      dom.capitalInput.value = ownerMode ? '' : '1000';
      dom.drawdownInput.value = ownerMode ? '' : '7';
      dom.periodSelect.value = ownerMode ? '' : '2_weeks';
      await loadPortfolio(state.portfolioId);
      setTimeout(() => setObservationForm(false), 900);
    } catch (error) {
      if (handleApiError(error, false)) return;
      dom.observationMessage.textContent = observationErrorMessage(error);
    } finally {
      state.submitting = false;
      dom.submitObservation.disabled = false;
      dom.submitObservation.textContent = 'Начать наблюдение';
    }
  });

  if (ownerMode) {
    // The cabinet already refreshes access every minute while visible.
    window.addEventListener('owner:access', ({detail}) => {
      if (detail?.loaded && detail.active) checkPortfolioUpdate();
      else state.refresh?.abort();
    });
    window.addEventListener('owner:session', (event) => {
      if (event.detail?.authenticated === true) loadWorkspace();
      else showAccess();
    });
    const refresh = document.getElementById('vp-refresh');
    refresh?.addEventListener('click', () => loadWorkspace());
    // Owner session.js performs the only login. Inspect its shell to close the
    // race where the first event arrived before this listener was registered.
    if (document.getElementById('owner-shell')?.hidden === false) loadWorkspace();
    else showAccess();
  } else {
    checkSession();
  }
})();
