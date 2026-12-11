(() => {
  'use strict';

  // Owner session is managed separately in session.js.
  const allowedViews = new Set([
    'overview',
    'strategies',
    'portfolio',
    'real-account',
    'profile'
  ]);

  const sidebar = document.getElementById('sidebar');
  const menuButton = document.getElementById('menu-button');
  const closeButton = document.getElementById('sidebar-close');
  const backdrop = document.getElementById('sidebar-backdrop');
  const viewTitle = document.getElementById('view-title');
  const topbarSectionIcon = document.querySelector('.topbar-section-icon use');
  const brokerApplicationDialog = document.getElementById('broker-application-dialog');
  const brokerApplicationForm = document.getElementById('broker-application-form');
  const brokerAccountDialog = document.getElementById('broker-account-dialog');
  const brokerAccountForm = document.getElementById('broker-account-form');
  const brokerAccountCard = document.querySelector('.broker-account-card');
  const brokerAccountTemplate = document.getElementById('broker-account-template');
  const brokerAccountButton = document.getElementById('open-broker-account');
  const brokerAccountsStatus = document.getElementById('broker-accounts-status');
  const brokerAccountsRetry = document.getElementById('retry-broker-accounts');
  const brokerAccountFeedback = document.getElementById('broker-account-feedback');
  const brokerAccountBroker = document.getElementById('broker-account-input-broker');
  const brokerAccountNumber = document.getElementById('broker-account-input-number');
  const brokerAccountPassword = document.getElementById('broker-account-input-password');
  const brokerAccountClose = document.getElementById('close-broker-account');
  const applicationStrategy = document.getElementById('application-strategy');
  const applicationPeriod = document.getElementById('application-period');
  const applicationAccount = document.getElementById('application-account');
  const applicationAccountHelp = document.getElementById('application-account-help');
  const customInstruments = document.getElementById('application-custom-instruments');
  const instrumentList = document.getElementById('application-instrument-list');
  const savedInstrumentList = document.getElementById('application-saved-instruments');
  const saveInstrumentList = document.getElementById('save-instrument-list');
  const editInstrumentList = document.getElementById('edit-instrument-list');
  const instrumentFeedback = document.getElementById('application-instrument-feedback');
  const costStrategy = document.getElementById('broker-cost-strategy');
  const costPeriod = document.getElementById('broker-cost-period');
  const costAmount = document.getElementById('broker-cost-amount');
  const costNote = document.getElementById('broker-cost-note');
  const submitNote = document.getElementById('broker-submit-note');
  const tariffBlock = document.getElementById('broker-tariffs');
  const threeMonthOption = applicationPeriod.querySelector('option[value="3"]');
  const brokerApplicationClose = document.getElementById('close-broker-application');
  const brokerApplicationButton = document.getElementById('open-broker-application');
  const brokerApplicationSubmit = document.getElementById('submit-broker-application');
  const brokerApplicationTitle = document.getElementById('broker-dialog-title');
  const brokerApplicationFields = brokerApplicationForm.querySelector('.broker-application-fields');
  const brokerQuoteRetry = document.getElementById('retry-broker-quote');
  const brokerHistory = document.getElementById('broker-history-list');
  const brokerHistoryStatus = document.getElementById('broker-history-status');
  const brokerHistoryRefresh = document.getElementById('refresh-broker-history');
  const brokerCurrency = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 0});
  const content = document.getElementById('cabinet-content');
  const ownerShell = document.getElementById('owner-shell');
  const ownerLogin = document.getElementById('owner-login');
  const toast = document.getElementById('demo-toast');
  const strategyView = document.getElementById('view-strategies');
  const strategyCatalog = document.getElementById('strategy-catalog');
  const catalogMetrics = document.getElementById('catalog-metrics');
  const catalogDescription = document.getElementById('catalog-description');
  const catalogIntro = catalogDescription.textContent;
  const navItems = Array.from(document.querySelectorAll('.nav-item[data-view]'));
  const viewTriggers = Array.from(document.querySelectorAll('[data-view], [data-open-view]'));
  const demoTriggers = Array.from(document.querySelectorAll('[data-demo-action]'));
  const views = new Map(
    Array.from(document.querySelectorAll('.view')).map((view) => [
      view.id.replace('view-', ''),
      view
    ])
  );

  let toastTimer;
  let strategyState = 'initial';
  let strategyCache = null;
  let strategyRequest = 0;
  let strategyController;
  const strategyDetailCache = new Map();
  let selectedStrategyId = '';
  let strategyDetailRequest = 0;
  let strategyDetailController;
  let applicationStrategies = null;
  let applicationSubmitAttempted = false;
  let applicationRequest = 0;
  let applicationController;
  const brokerAccountsPath = '/owner/api/broker-accounts';
  const brokerApplicationsPath = '/owner/api/broker-applications';
  let brokerApplications = [];
  let brokerPeriods = [];
  let brokerRenewalStrategies = [];
  let brokerApplicationsState = 'idle';
  let brokerApplicationsLoad;
  let brokerApplicationSave;
  let brokerApplicationRequestId;
  let brokerRenewalAccount;
  let brokerOwner = '';
  let brokerAccounts = [];
  let brokerAccountsState = 'idle';
  let brokerAccountsLoad;
  let brokerAccountSave;
  let brokerAccountRequestId;
  let sealedBrokerSubmission;
  const metricTip = document.createElement('div');
  metricTip.id = 'catalog-metric-tip';
  metricTip.className = 'metric-tooltip';
  metricTip.setAttribute('role', 'tooltip');
  metricTip.hidden = true;
  document.body.append(metricTip);

  let helpAnchor;
  let helpHideTimer;
  const helpObserver = new MutationObserver(positionMetricHelp);

  function closeMetricHelp() {
    clearTimeout(helpHideTimer);
    helpObserver.disconnect();
    helpAnchor?.removeAttribute('aria-describedby');
    helpAnchor = null;
    metricTip.hidden = true;
  }

  function positionMetricHelp() {
    if (!helpAnchor) return;
    const anchor = helpAnchor.getBoundingClientRect();
    const dialog = helpAnchor.closest('dialog');
    const bounds = dialog ? dialog.getBoundingClientRect() : {
      left: 0, top: 0, right: document.documentElement.clientWidth, bottom: document.documentElement.clientHeight
    };
    if (!anchor.width || anchor.bottom <= bounds.top || anchor.top >= bounds.bottom || anchor.right <= bounds.left || anchor.left >= bounds.right) {
      closeMetricHelp();
      return;
    }
    const box = metricTip.getBoundingClientRect();
    const left = Math.min(bounds.right - box.width - 8, Math.max(bounds.left + 8, anchor.left + anchor.width / 2 - box.width / 2));
    const top = anchor.bottom + 6 + box.height <= bounds.bottom - 8 ? anchor.bottom + 6 : Math.max(bounds.top + 8, anchor.top - box.height - 6);
    metricTip.style.left = left + 'px';
    metricTip.style.top = top + 'px';
  }

  function deferHelpClose() {
    clearTimeout(helpHideTimer);
    helpHideTimer = setTimeout(() => {
      if (document.activeElement !== helpAnchor && !helpAnchor?.matches(':hover') && !metricTip.matches(':hover')) closeMetricHelp();
    }, 180);
  }

  function addMetricHelp(labelElement, description) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'metric-help';
    button.textContent = '?';
    button.setAttribute('aria-label', 'Пояснение: ' + labelElement.textContent.trim().replace(/\s+/g, ' '));
    labelElement.append(button);
    bindHelp(button, description);
  }

  function bindHelp(button, description) {
    function show() {
      closeMetricHelp();
      helpAnchor = button;
      const dialog = button.closest('dialog');
      const host = dialog || document.body;
      if (metricTip.parentNode !== host) host.append(metricTip);
      metricTip.textContent = typeof description === 'function' ? description() : description;
      metricTip.hidden = false;
      button.setAttribute('aria-describedby', metricTip.id);
      positionMetricHelp();
      helpObserver.observe(dialog || button.closest('.view') || strategyView, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'open'] });
    }
    button.addEventListener('pointerenter', event => { if (event.pointerType !== 'touch') show(); });
    button.addEventListener('focus', show);
    button.addEventListener('click', event => { event.stopPropagation(); show(); });
    button.addEventListener('pointerleave', deferHelpClose);
    button.addEventListener('blur', deferHelpClose);
  }

  const tickerMotion = matchMedia('(max-width: 820px) and (prefers-reduced-motion: no-preference)');
  let tickerVisible = false;
  let tickerTouch = false;
  let tickerFrame = 0;
  let tickerTime = 0;
  let tickerPosition = 0;

  function advanceTicker(now) {
    const copy = catalogMetrics.querySelector('.ticker-copy');
    if (copy && !tickerTouch && !catalogMetrics.contains(helpAnchor) &&
        !catalogMetrics.matches(':focus-within')) {
      const width = copy.offsetLeft - catalogMetrics.firstElementChild.offsetLeft;
      if (width > catalogMetrics.clientWidth) {
        if (Math.abs(catalogMetrics.scrollLeft - tickerPosition) > 1) tickerPosition = catalogMetrics.scrollLeft;
        tickerPosition = (tickerPosition + Math.min(now - (tickerTime || now), 80) * 0.022) % width;
        catalogMetrics.scrollLeft = tickerPosition;
      }
    }
    tickerTime = now;
    tickerFrame = requestAnimationFrame(advanceTicker);
  }
  function syncTicker() {
    cancelAnimationFrame(tickerFrame);
    tickerTime = 0;
    if (tickerVisible && tickerMotion.matches && !document.hidden) tickerFrame = requestAnimationFrame(advanceTicker);
  }
  new IntersectionObserver(([entry]) => {
    tickerVisible = entry.isIntersecting;
    syncTicker();
  }).observe(catalogMetrics);
  catalogMetrics.addEventListener('touchstart', () => { tickerTouch = true; }, {passive:true});
  for (const event of ['touchend','touchcancel']) catalogMetrics.addEventListener(event, () => { tickerTouch = false; });
  tickerMotion.addEventListener('change', syncTicker);
  document.addEventListener('visibilitychange', syncTicker);

  document.querySelectorAll('[data-portfolio-help]').forEach(label => {
    addMetricHelp(label, label.dataset.portfolioHelp);
  });

  document.querySelectorAll('[data-term-help]').forEach(button => bindHelp(button, () => button.dataset.termHelp));

  metricTip.addEventListener('pointerenter', () => clearTimeout(helpHideTimer));
  metricTip.addEventListener('pointerleave', deferHelpClose);
  document.addEventListener('pointerdown', event => {
    if (helpAnchor && !helpAnchor.contains(event.target) && !metricTip.contains(event.target)) closeMetricHelp();
  }, true);
  document.addEventListener('keydown', event => {
    if (helpAnchor && event.key === 'Escape') {
      if (helpAnchor.closest('dialog[open]')) event.preventDefault();
      closeMetricHelp();
    }
  });
  document.addEventListener('scroll', positionMetricHelp, true);
  window.addEventListener('resize', positionMetricHelp);
  window.addEventListener('hashchange', closeMetricHelp);
  window.addEventListener('owner:session', closeMetricHelp);

  const viewIcons = {
    overview: '#icon-overview',
    strategies: '#icon-strategies',
    portfolio: '#icon-portfolio',
    'real-account': '#icon-account',
    documents: '#icon-documents',
    profile: '#icon-users'
  };

  function closeSidebar({ restoreFocus = false } = {}) {
    sidebar.classList.remove('is-open');
    menuButton.setAttribute('aria-expanded', 'false');
    backdrop.hidden = true;
    if (restoreFocus && window.innerWidth <= 820) menuButton.focus();
  }

  function openSidebar() {
    sidebar.classList.add('is-open');
    menuButton.setAttribute('aria-expanded', 'true');
    backdrop.hidden = false;
    closeButton.focus();
  }

  function hideToast() {
    window.clearTimeout(toastTimer);
    toast.classList.remove('is-visible');
    toast.hidden = true;
  }

  function showDemoToast(title, message) {
    window.clearTimeout(toastTimer);
    toast.querySelector('strong').textContent = title;
    toast.querySelector('span').textContent = message;
    toast.hidden = false;
    toast.classList.remove('is-visible');
    window.requestAnimationFrame(() => toast.classList.add('is-visible'));
    toastTimer = window.setTimeout(hideToast, 3600);
  }

  function formatWeeks(value) {
    const lastTwo = value % 100;
    const last = value % 10;
    if (lastTwo >= 11 && lastTwo <= 14) return `${value} недель`;
    if (last === 1) return `${value} неделя`;
    if (last >= 2 && last <= 4) return `${value} недели`;
    return `${value} недель`;
  }

  async function loadCatalogMetrics(strategies, requestId, signal) {
    const confirmed = strategies.filter(s => s.data_status.toUpperCase() === 'CONFIRMED' && !s.strategy_id.includes('-DEMO-'));
    if (!confirmed.length) return;
    const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
    const score = confirmed.reduce((sum, s) => sum + s.trust_score, 0) / confirmed.length;
    function display(weekly = null, wins = null, trades = null, week = null) {
      if (requestId !== strategyRequest) return;
      const winRatio = trades > 0 && wins !== null ? number.format(100 * wins / trades) + '%' : '—';
      const weeklyReturn = weekly === null ? '—' : number.format(weekly) + '%';
      const metrics = [
        ['Закрыто сделок\nза всё время', trades === null ? '—' : number.format(trades),
          trades === null ? 'Сколько сделок трейдеры завершили за всю подтверждённую историю стратегий каталога.'
            : `Всего закрытых сделок по стратегиям каталога — ${number.format(trades)}. Открытые сделки войдут в статистику после закрытия.`],
        ['Win Ratio\nза всё время', winRatio,
          winRatio === '—' ? 'Доля прибыльных сделок среди всех закрытых сделок каталога.'
            : `С прибылью закрыто ${number.format(wins)} из ${number.format(trades)} сделок. Это ${winRatio}. Размер прибыли у каждой сделки может быть разным.`],
        ['Средний\nTrust Score', number.format(score),
          `QUD оценивает, как трейдеры управляют риском. Средняя оценка стратегий каталога — ${number.format(score)} из 100. У каждой стратегии одинаковый вес.`],
        ['Средняя доходность\nза последнюю неделю', weeklyReturn,
          week ? `С ${formatDate(week.period_start)} по ${formatDate(week.period_end)} средняя доходность составила ${weeklyReturn}. Количество стратегий в расчёте — ${number.format(confirmed.length)}. У каждой одинаковый вес.`
            : 'Среднее значение доходности стратегий за одну отчётную неделю. Для расчёта нужны результаты каждой стратегии за тот же период.']
      ];
      catalogMetrics.replaceChildren(...[...metrics, ...metrics].map(([label, value, help], index) => {
        const pair = document.createElement('div');
        const term = document.createElement('dt');
        const result = document.createElement('dd');
        term.textContent = label;
        addMetricHelp(term, help);
        if (index >= metrics.length) {
          pair.className = 'ticker-copy';
          pair.setAttribute('aria-hidden', 'true');
          term.querySelector('button').tabIndex = -1;
        }
        result.textContent = value;
        pair.append(term, result);
        return pair;
      }));
      catalogMetrics.hidden = false;
    }
    display();
    const details = [];
    // Limit concurrent requests and reuse the data when a strategy is opened.
    const pending = confirmed.values();
    async function loadNext() {
      for (const item of pending) {
        const id = item.strategy_id;
        let detail = strategyDetailCache.get(id);
        if (!detail) {
          const response = await fetch('/owner/api/strategies/' + encodeURIComponent(id), {
            credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(15000)])
          });
          if (!response.ok) throw new Error('CATALOG_DETAIL_UNAVAILABLE');
          detail = await response.json();
        }
        if (!isValidStrategyDetail(detail, id) || detail.strategy.data_status.toUpperCase() !== 'CONFIRMED' ||
            detail.strategy.data_period_end !== item.data_period_end) throw new Error('CATALOG_SNAPSHOT_CHANGED');
        if (requestId !== strategyRequest) return;
        strategyDetailCache.set(id, detail);
        details.push(detail);
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(3, confirmed.length) }, loadNext));
    } catch {
      return;
    }
    if (details.length !== confirmed.length || requestId !== strategyRequest) return;
    const end = confirmed.reduce((latest, s) => s.data_period_end > latest ? s.data_period_end : latest, '');
    const weeks = details.map(d => d.history.find(h => h.period_end === end));
    const sameWeek = weeks.every(h => h && h.period_start === weeks[0].period_start);
    const weekly = sameWeek ? weeks.reduce((sum, h) => sum + h.period_return_pct, 0) / weeks.length : null;
    let trades = 0, wins = 0, exact = true;
    for (const { strategy } of details) {
      const n = strategy.closed_trades_total;
      if (!Number.isSafeInteger(n) || n < 0) return;
      trades += n;
      const count = confirmedWinCount(strategy);
      if (count === null) exact = false;
      else wins += count;
    }
    display(weekly, exact ? wins : null, trades, sameWeek ? weeks[0] : null);
  }

  function isValidStrategy(value) {
    return value &&
      /^QST-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(value.strategy_id) &&
      Number.isFinite(value.trust_score) &&
      typeof value.trust_zone === 'string' && value.trust_zone.trim() !== '' &&
      Number.isFinite(value.win_ratio_pct) &&
      Number.isInteger(value.history_weeks_count) && value.history_weeks_count >= 0 &&
      typeof value.data_period_end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.data_period_end) &&
      typeof value.data_status === 'string' && value.data_status.trim() !== '';
  }

  function isOptionalNumber(value) {
    return value === null || Number.isFinite(value);
  }

  function isValidStrategyDetail(data, strategyId) {
    const strategy = data && data.strategy;
    return data && data.ok === true &&
      strategy && strategy.strategy_id === strategyId &&
      Number.isFinite(strategy.trust_score) &&
      typeof strategy.trust_zone === 'string' && strategy.trust_zone.trim() !== '' &&
      Number.isInteger(strategy.history_weeks_count) && strategy.history_weeks_count >= 0 &&
      Number.isFinite(strategy.closed_trades_total) &&
      Number.isFinite(strategy.strategy_return_since_start_pct) &&
      isOptionalNumber(strategy.max_drawdown_since_start_pct) &&
      Number.isFinite(strategy.win_ratio_pct) &&
      isOptionalNumber(strategy.profit_factor) &&
      isOptionalNumber(strategy.average_risk_pct) &&
      isOptionalNumber(strategy.sl_safe_pct) &&
      isOptionalNumber(strategy.risk_cv_pct) &&
      typeof strategy.data_period_end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(strategy.data_period_end) &&
      typeof strategy.data_status === 'string' && strategy.data_status.trim() !== '' &&
      Array.isArray(data.history) && data.history.every((row) =>
        row &&
        typeof row.period_start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.period_start) &&
        typeof row.period_end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.period_end) &&
        row.period_start <= row.period_end &&
        Number.isFinite(row.period_return_pct) &&
        Number.isFinite(row.strategy_return_since_start_pct) &&
        Number.isFinite(row.closed_trades_period) &&
        (Number.isFinite(row.trust_score_snapshot) ||
          (row.closed_trades_period === 0 && row.trust_score_snapshot === null &&
            row.trust_zone_snapshot === 'NO_TRADES')) &&
        typeof row.trust_zone_snapshot === 'string' && row.trust_zone_snapshot.trim() !== ''
      );
  }

  function formatPercent(value, signed = false) {
    const normalized = Math.abs(value) < 0.005 ? 0 : value;
    const prefix = signed && normalized > 0 ? '+' : '';
    return `${prefix}${normalized.toFixed(2).replace(/\.00$/, '')}%`;
  }

  function formatTrustScore(value) {
    return Number.isFinite(value) ? String(Math.round(value)) : '—';
  }

  function formatNumber(value) {
    return value.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
  }

  function formatDate(value) {
    const [year, month, day] = value.split('-');
    return `${day}.${month}.${year}`;
  }

  const helpNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
  const trustScoreHelp = 'Оценка от 0 до 100 баллов по методике QUD. Учитывает, как трейдер управляет риском и какой историей это подтверждено. Это один из основных показателей допуска стратегии в каталог.';

  function trustZoneHelp(strategy) {
    return 'Для допуска в каталог нужно набрать минимум 40 баллов Trust Score. С 40 баллов начинается QUD Room, с 80 — QUD Elite. ' +
      `У этой стратегии ${helpNumber.format(strategy.trust_score)} из 100. Категория — ${strategy.trust_zone}.`;
  }

  function confirmedWinCount(strategy) {
    const trades = strategy.closed_trades_total;
    const ratio = strategy.win_ratio_pct;
    if (!Number.isSafeInteger(trades) || trades < 0 || !Number.isFinite(ratio) || ratio < 0 || ratio > 100) return null;
    const raw = ratio * trades / 100;
    const wins = Math.round(raw);
    return Math.abs(raw - wins) <= 8 * Number.EPSILON * Math.max(1, trades) ? wins : null;
  }

  function winRatioHelp(strategy) {
    const detail = strategyDetailCache.get(strategy.strategy_id);
    const info = detail && detail.strategy;
    if (info && info.closed_trades_total === 0) return 'У стратегии пока нет закрытых сделок, по которым можно определить долю прибыльных.';
    const wins = info && confirmedWinCount(info);
    if (Number.isInteger(wins)) {
      return `Закрытых сделок — ${helpNumber.format(info.closed_trades_total)}, из них прибыльных — ${helpNumber.format(wins)}. Их доля — ${helpNumber.format(info.win_ratio_pct)}%.`;
    }
    return `Доля прибыльных сделок среди всех закрытых сделок стратегии — ${helpNumber.format(strategy.win_ratio_pct)}%. Берётся из истории сделок: каждая сделка учитывается один раз независимо от суммы.`;
  }

  function historyHelp(strategy) {
    const detail = strategyDetailCache.get(strategy.strategy_id);
    const history = detail && detail.history;
    const weeks = `В истории стратегии — ${formatWeeks(strategy.history_weeks_count)} с подтверждёнными результатами.`;
    return history && history.length
      ? weeks + ` Первый отчёт начинается ${formatDate(history[0].period_start)}, последний заканчивается ${formatDate(history[history.length - 1].period_end)}.`
      : weeks;
  }

  function createMetric(label, value, help) {
    const metric = document.createElement('span');
    metric.className = 'strategy-metric';
    const caption = document.createElement('small');
    const result = document.createElement('strong');
    caption.textContent = label;
    addMetricHelp(caption, help);
    result.textContent = value;
    metric.append(caption, result);
    return metric;
  }

  function renderStrategies(strategies) {
    strategyCatalog.replaceChildren();
    strategyCatalog.setAttribute('aria-busy', 'false');
    catalogDescription.textContent = strategies.length && strategies.some(strategy =>
      strategy.data_status.toUpperCase() !== 'CONFIRMED' || strategy.strategy_id.includes('-DEMO-')
    ) ? 'Каталог QUD предназначен для анализа торговых стратегий. Демонстрационные значения не являются основанием для инвестиционных решений.' : catalogIntro;

    if (strategies.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'strategy-state';
      empty.textContent = 'Пока нет доступных стратегий.';
      strategyCatalog.append(empty);
      return;
    }

    strategies.forEach((strategy) => {
      const row = document.createElement('div');
      row.className = 'strategy-catalog-row panel';
      row.addEventListener('click', event => {
        if (!event.target.closest('button')) openStrategy(strategy.strategy_id);
      });

      const identity = document.createElement('span');
      identity.className = 'strategy-identity';
      const identityCopy = document.createElement('span');
      const identityLabel = document.createElement('small');
      const identityValue = document.createElement('strong');
      identityLabel.textContent = 'Strategy ID';
      identityValue.textContent = strategy.strategy_id;
      identityCopy.append(identityLabel, identityValue);
      identity.append(identityCopy);

      row.append(
        identity,
        createMetric('Trust Score', formatTrustScore(strategy.trust_score), trustScoreHelp),
        createMetric('Trust Zone', strategy.trust_zone, trustZoneHelp(strategy)),
        createMetric('Win Ratio', `${strategy.win_ratio_pct.toFixed(1).replace(/\.0$/, '')}%`, () => winRatioHelp(strategy)),
        createMetric('История', formatWeeks(strategy.history_weeks_count), () => historyHelp(strategy))
      );
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'strategy-row-open';
      open.setAttribute('aria-label', `Открыть стратегию ${strategy.strategy_id}`);
      open.addEventListener('click', () => openStrategy(strategy.strategy_id));
      open.innerHTML = '<svg><use href="#icon-chevron"></use></svg>';
      row.append(open);
      strategyCatalog.append(row);
    });
  }

  function createDetailMetric(label, value, help, className = '') {
    const metric = document.createElement('div');
    metric.className = `strategy-detail-metric${className ? ` ${className}` : ''}`;
    const caption = document.createElement('dt');
    const result = document.createElement('dd');
    caption.textContent = label;
    addMetricHelp(caption, help);
    result.textContent = value;
    metric.append(caption, result);
    return metric;
  }

  function createStrategyChart(history, strategyId) {
    const section = document.createElement('section');
    section.className = 'strategy-chart panel';
    const heading = document.createElement('div');
    heading.className = 'strategy-section-heading';
    heading.innerHTML = '<div><p class="eyebrow">Performance History</p><h3>Динамика стратегии</h3></div><span>Накопительный результат, %</span>';
    section.append(heading);

    if (history.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'strategy-chart-empty';
      empty.textContent = 'Недостаточно подтверждённых данных для построения графика.';
      section.append(empty);
      return section;
    }

    const namespace = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(namespace, 'svg');
    svg.setAttribute('class', 'strategy-history-chart');
    svg.setAttribute('viewBox', '0 0 900 320');
    svg.setAttribute('role', 'group');
    svg.setAttribute('aria-label', `Динамика накопительного результата стратегии ${strategyId}`);

    const values = history.map((row) => row.strategy_return_since_start_pct);
    const rawMin = Math.min(0, ...values);
    const rawMax = Math.max(0, ...values);
    const rawSpan = rawMax - rawMin;
    const padding = rawSpan === 0 ? Math.max(Math.abs(rawMax) * 0.15, 1) : rawSpan * 0.12;
    const min = rawMin - padding;
    const max = rawMax + padding;
    const left = 66;
    const right = 22;
    const top = 24;
    const bottom = 54;
    const width = 900 - left - right;
    const height = 320 - top - bottom;
    const xAt = (index) => history.length === 1
      ? left + width / 2
      : left + (index / (history.length - 1)) * width;
    const yAt = (value) => top + ((max - value) / (max - min)) * height;
    const addSvg = (name, attributes, text = '') => {
      const element = document.createElementNS(namespace, name);
      Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
      if (text) element.textContent = text;
      svg.append(element);
      return element;
    };

    const points = values.map((value, index) => `${xAt(index)},${yAt(value)}`).join(' ');
    if (history.length > 1) {
      const base = top + height;
      addSvg('polygon', { class: 'chart-result-area', points: `${points} ${xAt(history.length - 1)},${base} ${xAt(0)},${base}` });
    }

    for (let index = 0; index <= 4; index += 1) {
      const value = max - ((max - min) * index / 4);
      const y = yAt(value);
      addSvg('line', { class: 'chart-grid-line', x1: left, x2: 900 - right, y1: y, y2: y });
      addSvg('text', { class: 'chart-axis-label', x: left - 12, y: y + 4, 'text-anchor': 'end' }, formatPercent(value));
    }

    const zeroY = yAt(0);
    addSvg('line', { class: 'chart-zero-line', x1: left, x2: 900 - right, y1: zeroY, y2: zeroY });
    addSvg('polyline', { class: 'chart-result-line', points });
    const plot = document.createElement('div');
    plot.className = 'strategy-chart-plot';
    const label = document.createElement('span');
    label.className = 'chart-point-value';
    label.hidden = true;
    label.setAttribute('aria-hidden', 'true');
    const hitWidth = Math.min(48, width / Math.max(1, history.length - 1));
    history.forEach((row, index) => {
      const cx = xAt(index);
      const cy = yAt(values[index]);
      const value = formatPercent(values[index], true).replace('.', ',');
      addSvg('circle', { class: 'chart-result-point', cx, cy, r: 2.25 });
      const hit = addSvg('rect', {
        class: 'chart-point-hit', x: cx - hitWidth / 2, y: cy - 24,
        width: hitWidth, height: 48, tabindex: 0, role: 'img',
        'aria-label': `${formatDate(row.period_end)}, ${value}`
      });
      const showValue = () => {
        label.textContent = value;
        label.style.left = `${cx / 900 * 100}%`;
        label.style.top = `${cy / 320 * 100}%`;
        label.classList.toggle('align-start', cx < left + 50);
        label.classList.toggle('align-end', cx > 900 - right - 50);
        label.hidden = false;
      };
      const hideValue = () => { label.hidden = true; };
      hit.addEventListener('pointerenter', showValue);
      hit.addEventListener('pointerleave', (event) => {
        if (event.pointerType !== 'touch') hideValue();
      });
      hit.addEventListener('focus', showValue);
      hit.addEventListener('blur', hideValue);
      hit.addEventListener('click', () => {
        hit.focus({ preventScroll: true });
        showValue();
      });
      hit.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') hideValue();
      });
    });

    const mobileLabelIndexes = new Set([
      0,
      Math.floor((history.length - 1) / 2),
      history.length - 1
    ]);
    const labelIndexes = history.length <= 5
      ? history.map((_, index) => index)
      : [...mobileLabelIndexes];
    [...new Set(labelIndexes)].forEach((index) => {
      addSvg('text', {
        class: `chart-axis-label chart-date-label${mobileLabelIndexes.has(index) ? '' : ' chart-date-intermediate'}`,
        x: xAt(index),
        y: 300,
        'text-anchor': index === 0 && history.length > 1 ? 'start' : index === history.length - 1 && history.length > 1 ? 'end' : 'middle'
      }, formatDate(history[index].period_end));
    });
    plot.append(svg, label);
    section.append(plot);
    return section;
  }

  function createPeriodHistory(history) {
    function element(tag, cls, text) {
      const node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text !== undefined) node.textContent = text;
      return node;
    }
    function percent(value) {
      const rounded = Number(value.toFixed(2)) || 0;
      return element('strong', rounded > 0 ? 'positive' : rounded < 0 ? 'negative' : '', formatPercent(rounded, true));
    }
    const section = element('section', 'period-history panel');
    section.append(element('small', 'eyebrow', 'История'), element('h3', '', 'Подтверждённые периоды'));
    if (!history.length) {
      section.append(element('p', 'period-note', 'Подтверждённая история пока отсутствует.'));
      return section;
    }
    const rows = [...history].sort((a,b) => b.period_end.localeCompare(a.period_end));
    const groups = new Map();
    for (const row of rows) {
      const key = row.period_end.slice(0,7);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    const monthFormat = new Intl.DateTimeFormat('ru-RU', {month:'long', year:'numeric', timeZone:'UTC'});
    const months = Array.from(groups, ([key, periods]) => ({
      key, periods, title: monthFormat.format(new Date(key + '-01T00:00:00Z')),
      value: (periods.reduce((factor, row) => factor * (1 + row.period_return_pct / 100), 1) - 1) * 100
    }));
    const range = row => formatDate(row.period_start) + ' — ' + formatDate(row.period_end);
    const records = element('div', 'period-records');
    const details = element('div', 'period-breakdown');
    details.hidden = true;
    details.id = 'strategy-period-breakdown';
    const buttons = new Map();
    function openMonth(month, highlight) {
      for (const [key, button] of buttons) button.setAttribute('aria-expanded', String(key === month?.key));
      details.replaceChildren();
      details.hidden = !month;
      if (!month) return;
      details.append(element('h4', '', month.title));
      for (const row of month.periods) {
        const item = element('div', 'period-item');
        item.append(element('span', '', range(row)), percent(row.period_return_pct),
          element('small', 'period-note', 'С начала: ' + formatPercent(row.strategy_return_since_start_pct, true) + ' · Закрыто сделок: ' + row.closed_trades_period));
        details.append(item);
        if (row === highlight) {
          item.tabIndex = -1;
          item.focus({preventScroll:true});
          item.scrollIntoView({block:'nearest'});
        }
      }
    }
    for (const [label, best] of [['Лучший период', true], ['Худший период', false]]) {
      const row = rows.reduce((winner, item) => (best ? item.period_return_pct > winner.period_return_pct : item.period_return_pct < winner.period_return_pct) ? item : winner);
      const record = element('button', 'period-record');
      record.type = 'button';
      record.append(element('small', 'eyebrow', label), percent(row.period_return_pct), element('small', 'period-note', range(row)));
      record.onclick = () => openMonth(months.find(month => month.key === row.period_end.slice(0,7)), row);
      records.append(record);
    }
    section.append(records, element('h4', '', 'Доходность по месяцам'),
      element('p', 'period-note', 'По подтверждённым периодам, завершившимся в этом месяце.'));
    const scale = Math.max(...months.map(month => Math.abs(month.value)), 0.01);
    for (const month of months) {
      const button = element('button', 'period-month');
      button.type = 'button';
      button.setAttribute('aria-controls', details.id);
      button.setAttribute('aria-expanded', 'false');
      const track = element('span', 'period-track');
      const bar = element('i', month.value < 0 ? 'loss' : 'gain');
      bar.style.width = Math.abs(month.value) / scale * 50 + '%';
      track.append(bar);
      const arrow = element('span', 'period-chevron');
      arrow.setAttribute('aria-hidden','true');
      button.append(element('span', '', month.title), percent(month.value), track, arrow);
      buttons.set(month.key, button);
      button.onclick = () => openMonth(button.getAttribute('aria-expanded') === 'true' ? null : month);
      section.append(button);
    }
    section.append(details);
    return section;
  }

  function renderStrategyDetail(data) {
    const { strategy, history } = data;
    strategyCatalog.replaceChildren();
    strategyCatalog.setAttribute('aria-busy', 'false');

    const back = document.createElement('button');
    back.className = 'strategy-back';
    back.type = 'button';
    back.textContent = '← Все стратегии';
    back.addEventListener('click', showStrategyList);

    const header = document.createElement('section');
    header.className = 'strategy-detail-header panel';
    const identity = document.createElement('div');
    identity.innerHTML = `<p class="eyebrow">Strategy ID</p><h2>${strategy.strategy_id}</h2><p>Подтверждённые показатели стратегии QUD</p>`;
    const trust = document.createElement('dl');
    trust.className = 'strategy-trust-summary';
    const scoreMetric = createDetailMetric('Trust Score', formatTrustScore(strategy.trust_score), trustScoreHelp);
    const latestPeriod = history.find(row => row.period_end === strategy.data_period_end);
    if (latestPeriod && latestPeriod.trust_zone_snapshot === 'NO_TRADES') {
      const rated = history.filter(row => Number.isFinite(row.trust_score_snapshot) &&
        row.period_end < latestPeriod.period_end).sort((a, b) => b.period_end.localeCompare(a.period_end))[0];
      if (rated && rated.trust_score_snapshot === strategy.trust_score && rated.trust_zone_snapshot === strategy.trust_zone) {
        const date = document.createElement('small');
        date.className = 'strategy-rating-date';
        date.textContent = 'Оценка на ' + formatDate(rated.period_end);
        scoreMetric.querySelector('dd').append(date);
      }
    }
    trust.append(
      scoreMetric,
      createDetailMetric('Trust Zone', strategy.trust_zone, trustZoneHelp(strategy))
    );
    header.append(identity, trust);

    const metrics = document.createElement('dl');
    metrics.className = 'strategy-detail-metrics';
    const latest = history.find(row => row.period_end === strategy.data_period_end);
    const countedTrades = helpNumber.format(strategy.closed_trades_total);
    const lastDate = formatDate(strategy.data_period_end);
    function withReading(explanation, value) {
      return explanation + (value === null
        ? ' Подтверждённых данных для расчёта пока недостаточно.'
        : ` Значение на ${lastDate} — ${helpNumber.format(value)}%.`);
    }
    metrics.append(
      createDetailMetric('Закрытых сделок', formatNumber(strategy.closed_trades_total),
        `С начала наблюдения по этой стратегии закрыто сделок — ${countedTrades}.` +
        (latest ? ` За последний отчётный период закрыто сделок: ${helpNumber.format(latest.closed_trades_period)}.` : '')),
      createDetailMetric('Доходность с начала', formatPercent(strategy.strategy_return_since_start_pct, true),
        `На сколько процентов изменился результат стратегии с начала наблюдения. К ${lastDate} он составил ${helpNumber.format(strategy.strategy_return_since_start_pct)}%.`),
      createDetailMetric('Max Drawdown', strategy.max_drawdown_since_start_pct === null ? 'Недостаточно подтверждённых данных' : formatPercent(strategy.max_drawdown_since_start_pct),
        strategy.max_drawdown_since_start_pct === null
          ? 'Самое большое снижение от ранее достигнутого максимума по недельным итогам. Подтверждённых данных о его размере пока недостаточно.'
          : `Самый большой спад по недельным итогам: от достигнутого максимума результат снизился на ${helpNumber.format(Math.abs(strategy.max_drawdown_since_start_pct))}%.`,
        strategy.max_drawdown_since_start_pct === null ? 'metric-insufficient' : ''),
      createDetailMetric('Profit Factor', strategy.profit_factor === null ? '—' : formatNumber(strategy.profit_factor),
        'Прибыль по всем выигрышным сделкам делим на сумму потерь по всем убыточным.' +
        (strategy.profit_factor === null ? ' Для расчёта пока недостаточно данных.' : ` Соотношение прибыли и потерь у этой стратегии — ${helpNumber.format(strategy.profit_factor)} к 1.`)),
      createDetailMetric('Average Risk', strategy.average_risk_pct === null ? '—' : formatPercent(strategy.average_risk_pct),
        withReading('Какой долей капитала трейдер в среднем планировал рискнуть в одной сделке.', strategy.average_risk_pct)),
      createDetailMetric('SL Safe', strategy.sl_safe_pct === null ? 'Недостаточно подтверждённых данных' : formatPercent(strategy.sl_safe_pct),
        withReading('Стоп-лосс — заданная цена для автоматического выхода из сделки, если рынок идёт против трейдера. SL Safe показывает долю проверенных сделок, в которых трейдер соблюдал правила QUD по установке и изменению этой границы.', strategy.sl_safe_pct),
        strategy.sl_safe_pct === null ? 'metric-insufficient' : ''),
      createDetailMetric('Risk CV', strategy.risk_cv_pct === null ? '—' : formatPercent(strategy.risk_cv_pct),
        'Насколько менялся плановый риск от сделки к сделке. Чем меньше значение, тем ровнее трейдер выбирал риск.' +
        (strategy.risk_cv_pct === null ? ' Подтверждённых данных для расчёта пока недостаточно.' : '')),
      createDetailMetric('Обновлено', lastDate, `${lastDate} — последний день, за который в карточке учтены подтверждённые результаты.`)
    );

    const summary = document.createElement('div');
    summary.className = 'strategy-detail-summary';
    summary.append(header, metrics);
    const dashboard = document.createElement('div');
    dashboard.className = 'strategy-detail-dashboard';
    dashboard.append(summary, createStrategyChart(history, strategy.strategy_id));

    strategyCatalog.append(back, dashboard, createPeriodHistory(history));
    const backControl = matchMedia('(max-width: 820px)').matches ? mobileBack : strategyCatalog.querySelector('.strategy-back');
    backControl.focus({ preventScroll: true });
  }

  function renderStrategyDetailState(kind, strategyId) {
    strategyCatalog.replaceChildren();
    strategyCatalog.setAttribute('aria-busy', kind === 'loading' ? 'true' : 'false');
    const state = document.createElement('div');
    state.className = `strategy-state${kind === 'error' ? ' strategy-state-error' : ''}`;
    state.setAttribute('role', kind === 'loading' ? 'status' : 'alert');
    const message = document.createElement('p');
    message.textContent = kind === 'loading'
      ? 'Загрузка стратегии…'
      : kind === 'not-found'
        ? 'Стратегия недоступна.'
        : 'Не удалось загрузить данные стратегии.';
    state.append(message);
    if (kind === 'error') {
      const retry = document.createElement('button');
      retry.className = 'button button-primary';
      retry.type = 'button';
      retry.textContent = 'Повторить';
      retry.addEventListener('click', () => loadStrategyDetail(strategyId));
      state.append(retry);
    }
    const back = document.createElement('button');
    back.className = 'strategy-back strategy-back-state';
    back.type = 'button';
    back.textContent = '← Все стратегии';
    back.addEventListener('click', showStrategyList);
    strategyCatalog.append(back, state);
  }

  function showStrategyList() {
    strategyDetailRequest += 1;
    if (strategyDetailController) strategyDetailController.abort();
    strategyDetailController = undefined;
    selectedStrategyId = '';
    strategyView.classList.remove('is-detail');
    if (strategyCache) renderStrategies(strategyCache);
    content.scrollTop = 0;
  }

  function openStrategy(strategyId) {
    selectedStrategyId = strategyId;
    strategyView.classList.add('is-detail');
    content.scrollTop = 0;
    if (strategyDetailCache.has(strategyId)) {
      renderStrategyDetail(strategyDetailCache.get(strategyId));
      return;
    }
    loadStrategyDetail(strategyId);
  }

  async function loadStrategyDetail(strategyId) {
    if (strategyDetailController) strategyDetailController.abort();
    renderStrategyDetailState('loading', strategyId);
    const requestId = ++strategyDetailRequest;
    const controller = new AbortController();
    strategyDetailController = controller;
    const timeout = window.setTimeout(() => controller.abort(), 15000);

    try {
      const response = await fetch(`/owner/api/strategies/${encodeURIComponent(strategyId)}`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
        headers: { Accept: 'application/json' }
      });
      if (response.status === 401) {
        window.location.reload();
        return;
      }
      if (requestId !== strategyDetailRequest || selectedStrategyId !== strategyId) return;
      if (response.status === 404) {
        renderStrategyDetailState('not-found', strategyId);
        return;
      }
      const data = await response.json();
      if (!response.ok || !isValidStrategyDetail(data, strategyId)) {
        throw new Error('INVALID_STRATEGY_DETAIL_RESPONSE');
      }
      strategyDetailCache.set(strategyId, data);
      renderStrategyDetail(data);
    } catch {
      if (requestId !== strategyDetailRequest || selectedStrategyId !== strategyId) return;
      renderStrategyDetailState('error', strategyId);
    } finally {
      window.clearTimeout(timeout);
      if (strategyDetailController === controller) strategyDetailController = undefined;
    }
  }

  function renderStrategyError() {
    strategyCatalog.replaceChildren();
    strategyCatalog.setAttribute('aria-busy', 'false');
    catalogMetrics.hidden = true;
    const error = document.createElement('div');
    error.className = 'strategy-state strategy-state-error';
    const message = document.createElement('p');
    message.textContent = 'Не удалось загрузить стратегии.';
    const retry = document.createElement('button');
    retry.className = 'button button-primary';
    retry.type = 'button';
    retry.textContent = 'Повторить';
    retry.addEventListener('click', loadStrategies);
    error.append(message, retry);
    strategyCatalog.append(error);
  }

  async function loadStrategies() {
    if (strategyState === 'loading' || strategyState === 'loaded') return;
    strategyState = 'loading';
    catalogDescription.textContent = catalogIntro;
    strategyCatalog.setAttribute('aria-busy', 'true');
    strategyCatalog.innerHTML = '<div class="strategy-state" role="status">Загрузка стратегий…</div>';
    catalogMetrics.hidden = true;

    const requestId = ++strategyRequest;
    const controller = new AbortController();
    strategyController = controller;
    const timeout = window.setTimeout(() => controller.abort(), 15000);

    try {
      const response = await fetch('/owner/api/strategies', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
        headers: { Accept: 'application/json' }
      });

      if (response.status === 401) {
        window.location.reload();
        return;
      }

      const data = await response.json();
      if (!response.ok || data.ok !== true || !Array.isArray(data.strategies) || !data.strategies.every(isValidStrategy)) {
        throw new Error('INVALID_STRATEGY_RESPONSE');
      }

      if (requestId !== strategyRequest) return;
      strategyCache = data.strategies;
      strategyState = 'loaded';
      renderStrategies(strategyCache);
      window.clearTimeout(timeout);
      await loadCatalogMetrics(strategyCache, requestId, controller.signal);
    } catch {
      if (requestId !== strategyRequest) return;
      strategyState = 'error';
      renderStrategyError();
    } finally {
      window.clearTimeout(timeout);
      if (strategyController === controller) strategyController = undefined;
    }
  }

  function maybeLoadStrategies() {
    const strategiesView = views.get('strategies');
    if (strategiesView && !strategiesView.hidden && !ownerShell.hidden && strategyState === 'initial') {
      loadStrategies();
    }
  }

  function resetStrategyLibrary() {
    strategyRequest += 1;
    if (strategyController) strategyController.abort();
    strategyController = undefined;
    strategyCache = null;
    strategyDetailCache.clear();
    selectedStrategyId = '';
    strategyDetailRequest += 1;
    if (strategyDetailController) strategyDetailController.abort();
    strategyDetailController = undefined;
    strategyView.classList.remove('is-detail');
    strategyState = 'initial';
    catalogMetrics.hidden = true;
    strategyCatalog.setAttribute('aria-busy', 'false');
    strategyCatalog.innerHTML = '<div class="strategy-state" role="status">Загрузка стратегий…</div>';
    applicationRequest += 1;
    if (applicationController) applicationController.abort();
    applicationController = undefined;
    applicationStrategies = null;
    applicationStrategy.disabled = true;
    applicationStrategy.replaceChildren(new Option('Загрузка стратегий…', ''));
  }

  function renderApplicationStrategies(strategies) {
    applicationStrategies = strategies;
    applicationStrategy.replaceChildren(new Option(
      strategies.length ? 'Выберите стратегию' : 'Доступных стратегий пока нет',
      ''
    ));
    strategies.forEach((strategy) => {
      applicationStrategy.add(new Option(strategy.strategy_id, strategy.strategy_id));
    });
    applicationStrategy.disabled = strategies.length === 0;
    updateApplicationCost();
    updateApplicationFeedback();
  }

  function hasPendingBrokerApplication(accountId) {
    return brokerApplications.some((item) => item.account_id === accountId && item.status !== 'Подключение выполнено');
  }

  function renderApplicationAccounts() {
    if (brokerApplicationDialog.open && brokerApplicationForm.dataset.submitState !== 'editing') return;
    const selection = applicationAccount.value;
    const available = brokerAccountsState !== 'ready' ? [] : brokerRenewalAccount
      ? brokerAccounts.filter((account) => account.account_id === brokerRenewalAccount.account_id)
      : brokerAccounts.filter((account) => !account.strategy_id && !hasPendingBrokerApplication(account.account_id));
    const placeholder = brokerAccountsState === 'error'
      ? 'Не удалось загрузить счета'
      : brokerAccountsState !== 'ready'
        ? 'Загрузка счетов…'
        : available.length ? 'Выберите счёт' : 'Нет счетов для нового подключения';
    applicationAccount.replaceChildren(new Option(placeholder, ''));
    available.forEach((account) => {
      applicationAccount.add(new Option(brokerAccountLabel(account), account.account_id));
    });
    const wanted = brokerRenewalAccount?.account_id || selection;
    if (available.some((account) => account.account_id === wanted)) applicationAccount.value = wanted;
    applicationAccount.disabled = Boolean(brokerRenewalAccount) || available.length === 0;
    applicationAccountHelp.dataset.termHelp = brokerRenewalAccount
      ? 'Продление действует для выбранного подключённого счёта.'
      : 'Выберите счёт без подключённой стратегии и открытой заявки.';
  }

  function getApplicationStrategy() {
    if (brokerRenewalAccount && brokerApplicationsState !== 'ready') return undefined;
    const choices = brokerRenewalAccount ? brokerRenewalStrategies : applicationStrategies;
    return choices?.find((strategy) => strategy.strategy_id === applicationStrategy.value);
  }

  const startCapital = document.getElementById('start-capital');
  const startOption = applicationPeriod.querySelector('option[value="start"]');
  function startEligible() {
    return !brokerRenewalAccount && brokerApplicationsState === 'ready' && !brokerApplications.length &&
      !brokerPeriods.length && !brokerAccounts.some(account => account.strategy_id);
  }
  function selectedMonths() {
    return applicationPeriod.value === 'start' ? 3 : Number(applicationPeriod.value);
  }
  function clubQuote(strategy, months) {
    const trust = strategy?.trust_score;
    if (!Number.isFinite(trust) || trust < 0 || trust > 100) return null;
    const tier = Array.from(tariffBlock.querySelectorAll('[data-tariff-level]'))
      .find((row) => trust <= Number(row.dataset.tariffLevel));
    const rate = tier?.querySelector(`[data-months="${months}"][data-amount]`);
    const amount = Number(rate?.dataset.amount);
    return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
  }

  function applicationQuote(strategy, months) {
    if (applicationPeriod.value === 'start') return strategy && startEligible() ? 45 : null;
    return clubQuote(strategy, months);
  }

  function updateApplicationCost() {
    startOption.disabled = !startEligible();
    if (startOption.disabled && applicationPeriod.value === 'start') applicationPeriod.value = '';
    const starting = applicationPeriod.value === 'start';
    document.getElementById('start-capital-field').hidden = !starting;
    startCapital.disabled = !starting;
    startCapital.required = starting;
    const strategyLabel = applicationStrategy.value ? applicationStrategy.selectedOptions[0].label : '';
    costStrategy.textContent = strategyLabel || 'Не выбрана';
    costStrategy.classList.toggle('is-empty', !strategyLabel);
    const months = selectedMonths();
    costPeriod.textContent = months === 3 ? '3 месяца' : months === 6 ? '6 месяцев' : 'Не выбран';
    costPeriod.classList.toggle('is-empty', !months);
    const strategy = getApplicationStrategy();
    for (const option of applicationPeriod.querySelectorAll('option[value="3"], option[value="6"]')) {
      const term = Number(option.value);
      const price = clubQuote(strategy, term);
      const rates = Array.from(tariffBlock.querySelectorAll('[data-months="' + term + '"][data-amount]'), cell => Number(cell.dataset.amount));
      const cost = price ? '$' + price : strategy ? 'недоступно' : 'от $' + Math.min(...rates);
      option.textContent = 'КЛУБНЫЙ · ' + (term === 3 ? '3 месяца' : '6 месяцев') + ' · ' + cost;
    }
    const amount = applicationQuote(strategy, months);
    costAmount.textContent = amount ? brokerCurrency.format(amount) : '—';
    costAmount.classList.toggle('is-empty', !amount);
    brokerQuoteRetry.hidden = !brokerRenewalAccount || Boolean(strategy);
    brokerQuoteRetry.disabled = brokerApplicationsState === 'loading';
    if (brokerRenewalAccount && !strategy) {
      costNote.textContent = brokerApplicationsState === 'loading'
        ? 'Загружаем актуальную стоимость…'
        : 'Не удалось получить актуальную стоимость продления.';
    } else if (strategyLabel && months && !amount) {
      costNote.textContent = 'Для выбранного срока нет тарифа.';
    } else if (starting) {
      costNote.textContent = 'Первое подключение · все уровни Trust Score';
    } else if (Number.isFinite(strategy?.trust_score)) {
      costNote.textContent = 'Текущий Trust Score стратегии: ' + helpNumber.format(strategy.trust_score);
    } else {
      costNote.textContent = '';
    }
  }

  function syncInstrumentEditor() {
    const custom = brokerApplicationForm.elements.instruments.value === 'custom';
    const saved = Boolean(savedInstrumentList.value);
    customInstruments.hidden = !custom;
    instrumentList.disabled = !custom;
    instrumentList.readOnly = saved;
    savedInstrumentList.disabled = !custom || !saved;
    saveInstrumentList.hidden = saved;
    editInstrumentList.hidden = !saved;
  }

  function updateApplicationFeedback() {
    if (!applicationSubmitAttempted || brokerApplicationForm.dataset.submitState !== 'editing') return false;
    const values = brokerApplicationForm.elements;
    const missing = [
      [applicationStrategy, 'стратегию'],
      [applicationPeriod, 'период обслуживания'],
      [applicationAccount, 'брокерский счёт'],
      [values.instruments, 'инструменты'],
      [values.risk_limit, 'предел риска на одну позицию']
    ].filter(([field]) => !field.disabled && !field.value).map(([, label]) => label);
    const messages = [];
    if (applicationPeriod.value === 'start' && (!startEligible() || !startCapital.value || !startCapital.validity.valid))
      messages.push('Для тарифа СТАРТ укажите капитал счёта до $2 500 включительно.');
    if (missing.length) {
      messages.push('Выберите ' + new Intl.ListFormat('ru').format(missing) + '.');
    }
    if (applicationStrategy.disabled && !applicationStrategy.value) {
      const status = applicationStrategy.options[0]?.label || 'Выберите стратегию';
      messages.push(status.endsWith('…') ? status : status + '.');
    }
    if (applicationAccount.disabled && !applicationAccount.value) {
      messages.push(brokerAccountsState === 'ready'
        ? 'Выберите сохранённый счёт без подключённой стратегии и открытой заявки.'
        : 'Список брокерских счетов пока недоступен.');
    }
    if (values.instruments.value === 'custom' && !savedInstrumentList.value) {
      messages.push(instrumentList.value.trim()
        ? 'Сохраните перечень инструментов.'
        : 'Введите хотя бы один инструмент и сохраните перечень.');
    }
    if (!messages.length && !applicationQuote(getApplicationStrategy(), selectedMonths())) {
      messages.push('Проверьте, что для заявки доступна актуальная стоимость.');
    }
    submitNote.textContent = messages.join(' ');
    return messages.length === 0;
  }

  function syncApplicationPeriod() {
    const strategy = getApplicationStrategy();
    threeMonthOption.disabled = Boolean(strategy && strategy.trust_score > 79);
    if (threeMonthOption.disabled && applicationPeriod.value !== 'start') applicationPeriod.value = '6';
    updateApplicationCost();
  }

  async function loadApplicationStrategies() {
    applicationStrategy.disabled = true;
    applicationStrategy.replaceChildren(new Option('Загрузка стратегий…', ''));
    updateApplicationCost();
    const requestId = ++applicationRequest;
    const controller = new AbortController();
    applicationController = controller;
    const timeout = window.setTimeout(() => controller.abort(), 15000);

    try {
      const response = await fetch('/owner/api/strategies', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
        headers: { Accept: 'application/json' }
      });
      if (response.status === 401) {
        window.location.reload();
        return;
      }
      const data = await response.json();
      if (!response.ok || data.ok !== true || !Array.isArray(data.strategies) ||
          !data.strategies.every(isValidStrategy)) {
        throw new Error('INVALID_STRATEGY_RESPONSE');
      }
      if (requestId !== applicationRequest || !brokerApplicationDialog.open) return;
      renderApplicationStrategies(data.strategies);
    } catch {
      if (requestId !== applicationRequest || !brokerApplicationDialog.open) return;
      applicationStrategy.replaceChildren(new Option('Не удалось загрузить стратегии', ''));
      updateApplicationFeedback();
    } finally {
      window.clearTimeout(timeout);
      if (applicationController === controller) applicationController = undefined;
    }
  }

  const mobileBack = document.getElementById('mobile-back');
  const visitedViews = [];
  let currentView;
  let accessReady = false, fullAccess = false;
  const basicViews = new Set(['overview','profile']);
  window.addEventListener('owner:access', ({detail}) => {
    const previouslyReady = accessReady;
    accessReady = detail.loaded;
    fullAccess = detail.active;
    if (!fullAccess) {
      if (brokerAccountDialog.open) closeBrokerAccount();
      if (brokerApplicationDialog.open && !brokerRenewalAccount) closeBrokerApplication();
    }
    renderBrokerAccounts();
    refreshBrokerApplicationAccess();
    for (const button of viewTriggers) {
      const view = button.dataset.view || button.dataset.openView;
      if (view === 'strategies' || view === 'portfolio') button.disabled = !fullAccess;
      if (view === 'real-account') button.disabled = !accessReady || !brokerOwner;
    }
    for (const block of document.querySelectorAll('.portfolio-summary,.overview-vp-lower')) block.hidden = !fullAccess;
    if (!fullAccess && !basicViews.has(currentView) &&
        !(currentView === 'real-account' && accessReady && brokerOwner)) activateView('overview');
    else if (!previouslyReady && accessReady) activateView(location.hash.slice(1));
  });
  mobileBack.addEventListener('click', () => {
    if (currentView === 'strategies' && selectedStrategyId) {
      showStrategyList();
      return;
    }
    activateView(visitedViews.pop() || 'overview', { returning: true, moveFocus: true });
  });

  function activateView(requestedView, { updateHash = true, moveFocus = false, returning = false } = {}) {
    const brokerViewAllowed = requestedView === 'real-account' && accessReady && Boolean(brokerOwner);
    const viewName = allowedViews.has(requestedView) && (basicViews.has(requestedView) || fullAccess || brokerViewAllowed)
      ? requestedView : 'overview';
    const activeView = views.get(viewName);
    if (!activeView) return;
    const viewChanged = currentView !== viewName;
    if (currentView && viewChanged && !returning) visitedViews.push(currentView);
    currentView = viewName;
    mobileBack.hidden = !visitedViews.length && viewName === 'overview';

    views.forEach((view, name) => {
      const isActive = name === viewName;
      view.hidden = !isActive;
      view.classList.toggle('is-active', isActive);
    });

    navItems.forEach((item) => {
      const isActive = item.dataset.view === viewName;
      item.classList.toggle('is-active', isActive);
      if (isActive) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });

    viewTitle.textContent = activeView.dataset.title || 'Owner Cabinet';
    topbarSectionIcon.setAttribute('href', viewIcons[viewName]);
    if (viewName === 'real-account') {
      if (viewChanged) {
        loadBrokerAccounts();
        loadBrokerApplications();
      }
    } else {
      if (brokerAccountDialog.open) closeBrokerAccount();
      if (brokerApplicationDialog.open) closeBrokerApplication();
    }
    document.title = `${viewTitle.textContent} — QUD Capital Owner`;

    if ((accessReady || basicViews.has(requestedView)) && (updateHash || (requestedView && requestedView !== viewName)) && window.location.hash !== `#${viewName}`) {
      window.history.replaceState(null, '', `#${viewName}`);
    }

    content.scrollTop = 0;
    closeSidebar();
    hideToast();
    maybeLoadStrategies();
    if (moveFocus) content.focus({ preventScroll: true });
  }

  viewTriggers.forEach((trigger) => {
    trigger.addEventListener('click', (event) => {
      if (trigger.tagName === 'A') event.preventDefault();
      activateView(trigger.dataset.view || trigger.dataset.openView, { moveFocus: true });
    });
  });

  demoTriggers.forEach((trigger) => {
    trigger.addEventListener('click', () => {
      const action = trigger.dataset.demoAction;
      const title = action === 'document'
        ? 'Документ пока не подключён'
        : 'Раздел помощи пока не подключён';
      showDemoToast(
        title,
        'Сейчас это визуальный placeholder frontend-каркаса.'
      );
    });
  });

  const bcsScreenshotDialog = document.getElementById('bcs-screenshot-dialog');
  const bcsScreenshotTitle = document.getElementById('bcs-screenshot-title');
  const bcsScreenshot = document.getElementById('bcs-screenshot');

  document.querySelectorAll('.broker-recommendation-toggle').forEach(toggle => {
    const details = document.getElementById(toggle.getAttribute('aria-controls'));
    toggle.addEventListener('click', () => {
      details.hidden = !details.hidden;
      toggle.setAttribute('aria-expanded', String(!details.hidden));
    });
  });

  document.querySelectorAll('.broker-instructions-dialog').forEach(dialog => {
    document.querySelectorAll('button[aria-controls="' + dialog.id + '"]').forEach(button => {
      button.addEventListener('click', () => dialog.showModal());
    });
    dialog.querySelector('.broker-dialog-header button').addEventListener('click', () => dialog.close());
  });
  document.getElementById('close-bcs-screenshot').addEventListener('click', () => bcsScreenshotDialog.close());

  document.querySelectorAll('.broker-instructions-dialog [data-broker-preview]').forEach((preview) => {
    preview.addEventListener('click', () => {
      bcsScreenshotTitle.textContent = preview.dataset.brokerPreview;
      bcsScreenshot.replaceChildren(preview.firstElementChild.cloneNode(true));
      bcsScreenshotDialog.showModal();
    });
  });
  bcsScreenshotDialog.addEventListener('close', () => bcsScreenshot.replaceChildren());

  const brokerGuides = document.querySelectorAll('.broker-connect-aside details');
  document.addEventListener('click', (event) => {
    for (const guide of brokerGuides) {
      if (guide.open && !guide.contains(event.target)) guide.open = false;
    }
  }, true);

  function brokerAccountMask(account) {
    return account.login_suffix ? `•••• ${account.login_suffix}` : '••••';
  }

  function brokerAccountLabel(account) {
    const label = account.broker + ' · ' + brokerAccountMask(account);
    const matches = brokerAccounts.filter(item => item.login_suffix === account.login_suffix &&
      item.broker.trim().toLowerCase() === account.broker.trim().toLowerCase());
    if (matches.length < 2) return label;
    const id = account.account_id.slice(4);
    let length = 4;
    while (length < id.length && matches.some(item => item.account_id !== account.account_id &&
      item.account_id.slice(4,4+length) === id.slice(0,length))) length++;
    return label + ' · № ' + id.slice(0,length);
  }

  function brokerBase64Url(bytes) {
    return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  }

  async function brokerSha256(bytes) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return Array.from(digest, value => value.toString(16).padStart(2, '0')).join('');
  }

  async function sealBrokerAccount(owner, controller, requestId, broker, login, password) {
    if (!window.isSecureContext || !window.crypto?.subtle) {
      throw new Error('BROKER_ENCRYPTION_UNAVAILABLE');
    }
    const encode = new TextEncoder();
    const config = await requestBrokerData('/owner/api/broker-encryption', owner, controller);
    if (config.owner_id !== owner || !/^[0-9a-f]{64}$/.test(config.key_id) ||
        typeof config.public_key !== 'string' || config.public_key.length > 1024) throw new Error('INVALID_BROKER_KEY');
    const spki = Uint8Array.from(atob(config.public_key), char => char.charCodeAt(0));
    if (await brokerSha256(spki) !== config.key_id) throw new Error('INVALID_BROKER_KEY');
    const publicKey = await crypto.subtle.importKey('spki', spki,
      {name:'RSA-OAEP', hash:'SHA-256'}, false, ['wrapKey']);
    if (publicKey.algorithm.modulusLength !== 3072 || publicKey.algorithm.publicExponent.join(',') !== '1,0,1') throw new Error('INVALID_BROKER_KEY');

    async function sealField(field, value) {
      const aes = await crypto.subtle.generateKey({name:'AES-GCM', length:256}, true, ['encrypt']);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const additionalData = encode.encode(JSON.stringify(['qud-mt5-v1',config.key_id,owner,requestId,field]));
      const [wrappedKey, sealed] = await Promise.all([
        crypto.subtle.wrapKey('raw', aes, publicKey, {name:'RSA-OAEP'}),
        crypto.subtle.encrypt({name:'AES-GCM', iv, additionalData, tagLength:128}, aes, encode.encode(value))
      ]);
      return [wrappedKey,iv,sealed].map(brokerBase64Url).join('.');
    }
    const [loginBox,passwordBox] = await Promise.all([sealField('login', login), sealField('master_password', password)]);
    return {request_id:requestId, broker, login_suffix:login.length > 4 ? login.slice(-4) : '',
      key_id:config.key_id, login_box:loginBox, password_box:passwordBox};
  }

  async function requestBrokerData(path, owner, controller, body) {
    const headers = { Accept: 'application/json', 'X-QUD-Broker-Owner': owner };
    const options = { credentials: 'same-origin', cache: 'no-store', signal: controller.signal, headers };
    if (body) {
      headers['Content-Type'] = 'application/json';
      options.method = 'POST';
      options.body = JSON.stringify(body);
    }
    const timeoutMs = path === brokerAccountsPath && !body ? 25000 : 90000;
    const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(path, options);
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.ok !== true) {
        const error = new Error('BROKER_REQUEST_FAILED');
        error.code = data?.error;
        error.status = response.status;
        throw error;
      }
      return data;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  async function requestBrokerAccounts(owner, controller, body) {
    const data = await requestBrokerData(brokerAccountsPath, owner, controller, body);
    if (!Array.isArray(data.accounts)) throw new Error('INVALID_BROKER_ACCOUNTS_RESPONSE');
    return data.accounts.map((account) => {
      if (typeof account?.account_id !== 'string' || !account.account_id ||
          typeof account.broker !== 'string' || !account.broker ||
          typeof account.login_suffix !== 'string' || !/^[0-9]{0,4}$/.test(account.login_suffix)) {
        throw new Error('INVALID_BROKER_ACCOUNTS_RESPONSE');
      }
      return {
        account_id: account.account_id,
        broker: account.broker,
        login_suffix: account.login_suffix,
        strategy_id: typeof account.strategy_id === 'string' ? account.strategy_id : ''
      };
    });
  }

  function updateBrokerAccountStates() {
    for (const entry of brokerAccountCard.children) {
      const label = entry.querySelector('[data-account-active-strategy]');
      const active = brokerPeriods.some(period => period.account_id === entry.dataset.accountId &&
        period.strategy_id === label.textContent && period.status === 'Активен');
      label.hidden = !active;
      const status = entry.querySelector('[data-account-status]');
      status.textContent = active ? 'Активно' : 'Сохранён';
      status.classList.toggle('is-active', active);
    }
  }

  function renderBrokerAccounts(openAccountId) {
    const expanded = new Set(Array.from(brokerAccountCard.querySelectorAll('details[open]'),
      (entry) => entry.dataset.accountId));
    brokerAccountCard.replaceChildren(...brokerAccounts.map((account) => {
      const entry = brokerAccountTemplate.content.firstElementChild.cloneNode(true);
      entry.dataset.accountId = account.account_id;
      entry.querySelector('[data-account-name]').textContent = brokerAccountLabel(account);
      entry.querySelector('[data-account-active-strategy]').textContent = account.strategy_id;
      entry.querySelector('[data-account-broker]').textContent = account.broker;
      entry.querySelector('[data-account-number]').textContent = brokerAccountMask(account);
      entry.querySelector('[data-account-strategy]').textContent = account.strategy_id || '—';
      entry.open = account.account_id === openAccountId || expanded.has(account.account_id);
      return entry;
    }));
    updateBrokerAccountStates();
    brokerAccountCard.hidden = brokerAccounts.length === 0;
    brokerAccountButton.disabled = brokerAccountsState !== 'ready' || !fullAccess;
    brokerAccountsRetry.hidden = brokerAccountsState !== 'error';
    brokerAccountsStatus.textContent = brokerAccountsState === 'loading'
      ? 'Загрузка брокерских счетов…'
      : brokerAccountsState === 'error' ? 'Не удалось загрузить счета. Нажмите «Повторить», чтобы обновить список.' : '';
    renderApplicationAccounts();
    renderBrokerHistory();
    if (brokerApplicationDialog.open) updateApplicationFeedback();
  }

  async function loadBrokerAccounts() {
    if (!brokerOwner || brokerAccountsLoad || brokerAccountSave) return;
    const controller = new AbortController();
    brokerAccountsLoad = controller;
    brokerAccountsState = 'loading';
    renderBrokerAccounts();
    try {
      const accounts = await requestBrokerAccounts(brokerOwner, controller);
      if (brokerAccountsLoad !== controller) return;
      brokerAccounts = accounts;
      brokerAccountsState = 'ready';
    } catch {
      if (brokerAccountsLoad !== controller) return;
      brokerAccountsState = 'error';
    } finally {
      if (brokerAccountsLoad === controller) {
        brokerAccountsLoad = undefined;
        renderBrokerAccounts();
      }
    }
  }

  function setBrokerAccountBusy(busy) {
    Array.from(brokerAccountForm.elements).forEach((input) => { input.disabled = busy; });
    brokerAccountClose.disabled = busy;
  }

  function resetBrokerAccountForm() {
    brokerAccountSave?.abort();
    brokerAccountSave = undefined;
    brokerAccountRequestId = undefined;
    sealedBrokerSubmission = undefined;
    brokerAccountForm.reset();
    brokerAccountFeedback.textContent = '';
    setBrokerAccountBusy(false);
    brokerAccountBroker.setCustomValidity('');
  }

  function closeBrokerAccount() {
    resetBrokerAccountForm();
    brokerAccountDialog.close();
  }

  function clearBrokerAccounts() {
    brokerAccountsLoad?.abort();
    brokerAccountsLoad = undefined;
    brokerAccounts = [];
    brokerAccountsState = 'idle';
    if (brokerAccountDialog.open) closeBrokerAccount();
    if (brokerApplicationDialog.open) closeBrokerApplication();
    renderBrokerAccounts();
  }

  window.addEventListener('owner:session', ({ detail }) => {
    const nextOwner = detail.authenticated === true && typeof detail.owner_id === 'string' ? detail.owner_id : '';
    if (brokerOwner === nextOwner) return;
    brokerOwner = nextOwner;
    clearBrokerAccounts();
    clearBrokerApplications();
    if (brokerOwner && currentView === 'real-account') {
      loadBrokerAccounts();
      loadBrokerApplications();
    }
  });

  brokerAccountsRetry.addEventListener('click', loadBrokerAccounts);
  brokerAccountButton.addEventListener('click', () => {
    if (!brokerOwner || !fullAccess || brokerAccountsState !== 'ready') return;
    resetBrokerAccountForm();
    brokerAccountDialog.showModal();
    brokerAccountBroker.focus();
  });
  brokerAccountClose.addEventListener('click', closeBrokerAccount);
  document.getElementById('cancel-broker-account').addEventListener('click', closeBrokerAccount);
  brokerAccountDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (!brokerAccountSave) closeBrokerAccount();
  });
  brokerAccountForm.addEventListener('input', () => {
    brokerAccountRequestId = undefined;
    sealedBrokerSubmission = undefined;
    brokerAccountBroker.setCustomValidity('');
    brokerAccountFeedback.textContent = '';
  });
  brokerAccountForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!brokerAccountDialog.open || !brokerOwner || !fullAccess ||
        brokerAccountsState !== 'ready' || brokerAccountSave) return;
    const broker = brokerAccountBroker.value.trim();
    if (!broker) {
      brokerAccountBroker.setCustomValidity('Укажите брокера.');
      brokerAccountBroker.reportValidity();
      return;
    }
    const controller = new AbortController();
    brokerAccountSave = controller;
    brokerAccountRequestId ??= crypto.randomUUID();
    setBrokerAccountBusy(true);
    brokerAccountFeedback.textContent = 'Сохраняем счёт…';
    let reloadAccounts = false;
    try {
      const owner = brokerOwner;
      let payload;
      try {
        payload = sealedBrokerSubmission || await sealBrokerAccount(owner, controller, brokerAccountRequestId,
          broker, brokerAccountNumber.value, brokerAccountPassword.value);
      } catch (error) {
        if (['SESSION_CHANGED','OWNER_BLOCKED','ACCESS_PAUSED'].includes(error.code) || error.status === 401) throw error;
        throw Object.assign(new Error('Encryption unavailable'), {code:'BROKER_ENCRYPTION_UNAVAILABLE'});
      }
      if (brokerAccountSave !== controller || controller.signal.aborted || brokerOwner !== owner) return;
      sealedBrokerSubmission = payload;
      const accounts = await requestBrokerAccounts(owner, controller, payload);
      if (brokerAccountSave !== controller) return;
      const added = accounts.find((account) =>
        !brokerAccounts.some((previous) => previous.account_id === account.account_id));
      brokerAccounts = accounts;
      renderBrokerAccounts(added?.account_id);
      closeBrokerAccount();
      brokerAccountsStatus.textContent = 'Брокерский счёт сохранён.';
    } catch (error) {
      if (brokerAccountSave !== controller) return;
      if (error.status === 401 || error.code === 'SESSION_CHANGED' || error.code === 'ACCESS_PAUSED' ||
          error.code === 'OWNER_BLOCKED') {
        brokerAccountPassword.value = '';
        brokerAccountFeedback.textContent = 'Доступ к кабинету изменился. Обновите страницу и войдите снова.';
      } else if (error.code === 'BROKER_ACCOUNT_CONFLICT') {
        brokerAccountFeedback.textContent = 'Такой счёт уже сохранён. Проверьте список брокерских счетов.';
        reloadAccounts = true;
      } else if (error.code === 'BROKER_REQUEST_CONFLICT') {
        brokerAccountRequestId = undefined;
        sealedBrokerSubmission = undefined;
        brokerAccountFeedback.textContent = 'Проверьте реквизиты брокерского счёта и повторите попытку.';
      } else if (error.code === 'BROKER_ENCRYPTION_UNAVAILABLE') {
        brokerAccountFeedback.textContent = 'Не удалось зашифровать реквизиты. Счёт не отправлен. Повторите попытку.';
      } else if (error.code === 'INVALID_REQUEST') {
        brokerAccountFeedback.textContent = 'Проверьте реквизиты брокерского счёта и повторите попытку.';
      } else {
        brokerAccountFeedback.textContent = 'Не удалось подтвердить сохранение счёта. Нажмите «Добавить счёт» ещё раз.';
      }
    } finally {
      if (brokerAccountSave === controller) {
        brokerAccountSave = undefined;
        setBrokerAccountBusy(false);
        if (reloadAccounts) loadBrokerAccounts();
      }
    }
  });

  function refreshBrokerApplicationAccess() {
    brokerApplicationButton.disabled = !fullAccess || !brokerOwner;
  }

  const brokerRequestDate = new Intl.DateTimeFormat('ru-RU', {day:'2-digit', month:'2-digit', year:'numeric'});

  function brokerPeriodDescription(period) {
    if (!period.start || !period.end) return period.status;
    const start = formatDate(period.start);
    const end = formatDate(period.end);
    switch (period.status) {
      case 'Активен': return `Текущий период с ${start} по ${end}`;
      case 'Предстоящий': return `Начнётся ${start} · оплачено по ${end}`;
      case 'Завершён': return `Завершённый период с ${start} по ${end}`;
      default: return `${period.status} · с ${start} по ${end}`;
    }
  }

  function renderBrokerHistory() {
    brokerHistoryRefresh.disabled = brokerApplicationsState === 'loading';
    brokerHistoryStatus.textContent = brokerApplicationsState === 'loading' ? 'Загрузка заявок…'
      : brokerApplicationsState === 'error' ? 'Не удалось загрузить историю. Нажмите стрелку рядом с заголовком.'
        : brokerApplicationsState === 'ready' && !brokerApplications.length ? 'Заявок пока нет.' : '';
    const periods = new Map(brokerPeriods.map((period) => [period.application_id, period]));
    const newestConfirmed = new Map();
    for (const period of brokerPeriods) {
      if (!period.end || period.status === 'Ожидает подключения') continue;
      const previous = newestConfirmed.get(period.account_id);
      if (!previous || period.end > previous.end) newestConfirmed.set(period.account_id, period);
    }
    // The registry appends applications. For equal timestamps, show the later row first.
    const newestFirst = [...brokerApplications].reverse().sort((a, b) => b.created_at.localeCompare(a.created_at));
    brokerHistory.replaceChildren(...newestFirst.map((application) => {
      const row = document.createElement('li');
      const summary = document.createElement('div');
      summary.className = 'broker-history-details';
      const heading = document.createElement('strong');
      const account = brokerAccounts.find((item) => item.account_id === application.account_id);
      const status = application.status === 'Заявка получена' && application.application_id
        ? `Заявка ••${application.application_id.slice(-4)} получена`
        : application.status;
      const labels = [application.strategy_id];
      if (application.request_type === 'renewal' && application.status === 'Подключение выполнено') {
        labels.push('Продление оплачено');
      } else {
        if (application.request_type === 'renewal') labels.push('Продление');
        labels.push(status);
      }
      heading.textContent = labels.join(' · ');
      summary.append(heading);
      const period = periods.get(application.application_id);
      if (period) {
        const active = period.status === 'Активен';
        if (active || period.status === 'Предстоящий' || period.status === 'Ожидает подключения') {
          const state = document.createElement('span');
          state.className = 'broker-history-state';
          state.classList.toggle('is-active', active);
          state.textContent = active ? 'Активно' : 'В очереди';
          heading.append(' · ', state);
        }
        const serviceDates = document.createElement('span');
        serviceDates.textContent = brokerPeriodDescription(period);
        summary.append(serviceDates);
      }
      const details = ['Заявка от ' + brokerRequestDate.format(new Date(application.created_at)),
        application.plan || 'КЛУБНЫЙ', application.period_months + ' мес.', brokerCurrency.format(application.amount)];
      if (account) details.push(brokerAccountLabel(account));
      const requestDetails = document.createElement('span');
      requestDetails.className = 'broker-history-meta';
      requestDetails.textContent = details.join(' · ');
      summary.append(requestDetails);
      row.append(summary);
      if (account && newestConfirmed.get(account.account_id) === period && period?.strategy_id === account.strategy_id &&
          !hasPendingBrokerApplication(account.account_id)) {
        const renew = document.createElement('button');
        renew.type = 'button';
        renew.className = 'broker-site-button';
        renew.textContent = 'Продлить';
        renew.addEventListener('click', () => openBrokerApplication(account));
        row.append(renew);
      }
      return row;
    }));
  }

  function applyBrokerApplications(data) {
    if (!Array.isArray(data.applications) || !Array.isArray(data.periods) ||
        (data.renewal_strategies !== undefined && !Array.isArray(data.renewal_strategies))) {
      throw new Error('INVALID_BROKER_APPLICATIONS_RESPONSE');
    }
    brokerApplications = data.applications;
    brokerPeriods = data.periods;
    updateBrokerAccountStates();
    brokerRenewalStrategies = data.renewal_strategies || [];
    brokerApplicationsState = 'ready';
    if (brokerApplicationDialog.open) updateApplicationCost();
  }

  async function loadBrokerApplications() {
    if (!brokerOwner || brokerApplicationsLoad || brokerApplicationSave) return;
    const controller = new AbortController();
    brokerApplicationsLoad = controller;
    brokerApplicationsState = 'loading';
    renderBrokerHistory();
    if (brokerRenewalAccount) syncApplicationPeriod();
    try {
      const data = await requestBrokerData(brokerApplicationsPath, brokerOwner, controller);
      if (brokerApplicationsLoad === controller) applyBrokerApplications(data);
    } catch {
      if (brokerApplicationsLoad === controller) {
        brokerApplicationsState = 'error';
        brokerRenewalStrategies = [];
      }
    } finally {
      if (brokerApplicationsLoad === controller) {
        brokerApplicationsLoad = undefined;
        renderBrokerHistory();
        if (brokerApplicationDialog.open) {
          renderApplicationAccounts();
          syncApplicationPeriod();
          updateApplicationFeedback();
        }
      }
    }
  }

  function clearBrokerApplications() {
    brokerApplicationsLoad?.abort();
    brokerApplicationsLoad = undefined;
    brokerApplications = [];
    brokerPeriods = [];
    brokerRenewalStrategies = [];
    brokerApplicationsState = 'idle';
    renderBrokerHistory();
    refreshBrokerApplicationAccess();
  }

  function setBrokerApplicationState(state) {
    brokerApplicationForm.dataset.submitState = state;
    brokerApplicationFields.inert = state !== 'editing';
    brokerApplicationSubmit.disabled = state !== 'editing';
    brokerApplicationClose.disabled = state === 'sending';
  }

  function openBrokerApplication(renewalAccount) {
    if (!brokerOwner || (!renewalAccount && !fullAccess)) return;
    if (renewalAccount && hasPendingBrokerApplication(renewalAccount.account_id)) return;
    applicationSubmitAttempted = false;
    brokerApplicationRequestId = undefined;
    brokerRenewalAccount = renewalAccount;
    submitNote.textContent = '';
    brokerApplicationTitle.textContent = renewalAccount ? 'Продление обслуживания' : 'Заявка на сервисное обслуживание';
    brokerApplicationForm.reset();
    setBrokerApplicationState('editing');
    savedInstrumentList.value = '';
    instrumentFeedback.textContent = '';
    instrumentList.removeAttribute('aria-invalid');
    syncInstrumentEditor();
    threeMonthOption.disabled = false;
    renderApplicationAccounts();
    brokerApplicationDialog.showModal();
    if (renewalAccount) {
      applicationStrategy.replaceChildren(new Option(renewalAccount.strategy_id, renewalAccount.strategy_id, true, true));
      applicationStrategy.disabled = true;
      syncApplicationPeriod();
      loadBrokerApplications();
    } else {
      updateApplicationCost();
      loadApplicationStrategies();
    }
  }

  brokerHistoryRefresh.addEventListener('click', () => {
    loadBrokerAccounts();
    loadBrokerApplications();
  });
  brokerQuoteRetry.addEventListener('click', () => {
    if (brokerRenewalAccount) loadBrokerApplications();
    else loadApplicationStrategies();
  });
  document.querySelectorAll('button[aria-controls="broker-application-dialog"]').forEach((button) => {
    button.addEventListener('click', () => openBrokerApplication());
  });
  function closeBrokerApplication() {
    applicationRequest += 1;
    applicationController?.abort();
    applicationController = undefined;
    brokerApplicationSave?.abort();
    brokerApplicationSave = undefined;
    brokerApplicationRequestId = undefined;
    brokerRenewalAccount = undefined;
    setBrokerApplicationState('editing');
    brokerApplicationDialog.close();
  }

  brokerApplicationClose.addEventListener('click', closeBrokerApplication);
  brokerApplicationDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (!brokerApplicationSave) closeBrokerApplication();
  });
  applicationStrategy.addEventListener('change', syncApplicationPeriod);
  applicationPeriod.addEventListener('change', updateApplicationCost);
  saveInstrumentList.addEventListener('click', () => {
    const text = instrumentList.value.trim();
    if (!text) {
      instrumentFeedback.textContent = 'Введите хотя бы один инструмент.';
      instrumentList.setAttribute('aria-invalid', 'true');
      instrumentList.focus();
      return;
    }
    instrumentList.value = text;
    savedInstrumentList.value = text;
    brokerApplicationRequestId = undefined;
    syncInstrumentEditor();
    updateApplicationFeedback();
    editInstrumentList.focus();
  });
  editInstrumentList.addEventListener('click', () => {
    savedInstrumentList.value = '';
    brokerApplicationRequestId = undefined;
    syncInstrumentEditor();
    updateApplicationFeedback();
    instrumentList.focus();
  });
  instrumentList.addEventListener('input', () => {
    instrumentFeedback.textContent = '';
    instrumentList.removeAttribute('aria-invalid');
    updateApplicationFeedback();
  });
  brokerApplicationForm.addEventListener('change', (event) => {
    brokerApplicationRequestId = undefined;
    if (event.target.name === 'instruments') syncInstrumentEditor();
    updateApplicationFeedback();
  });
  brokerApplicationForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!brokerApplicationDialog.open || !brokerOwner || brokerApplicationSave ||
        (!fullAccess && !brokerRenewalAccount)) return;
    applicationSubmitAttempted = true;
    if (!updateApplicationFeedback()) return;
    const controller = new AbortController();
    const values = brokerApplicationForm.elements;
    brokerApplicationRequestId ??= crypto.randomUUID();
    const body = {
      request_id: brokerApplicationRequestId,
      account_id: applicationAccount.value,
      strategy_id: applicationStrategy.value,
      period_months: selectedMonths(),
      ...(applicationPeriod.value === 'start' ? {start_capital_usd:startCapital.valueAsNumber} : {}),
      instruments: values.instruments.value,
      instrument_list: values.instruments.value === 'custom' ? savedInstrumentList.value : '',
      risk_limit: Number(values.risk_limit.value),
      request_type: brokerRenewalAccount ? 'renewal' : 'initial'
    };
    brokerApplicationSave = controller;
    setBrokerApplicationState('sending');
    submitNote.textContent = 'Отправляем заявку…';
    try {
      const data = await requestBrokerData(brokerApplicationsPath, brokerOwner, controller, body);
      if (brokerApplicationSave !== controller) return;
      if (!data.applications?.some((item) => item.application_id === data.application_id &&
          item.account_id === body.account_id && item.strategy_id === body.strategy_id)) {
        throw new Error('BROKER_APPLICATION_NOT_CONFIRMED');
      }
      applyBrokerApplications(data);
      brokerApplicationsLoad?.abort();
      brokerApplicationsLoad = undefined;
      renderBrokerHistory();
      setBrokerApplicationState('sent');
      brokerQuoteRetry.hidden = true;
      submitNote.textContent = 'Заявка отправлена в чат поддержки';
      submitNote.scrollIntoView({ block: 'nearest' });
    } catch (error) {
      if (brokerApplicationSave !== controller) return;
      setBrokerApplicationState('editing');
      const messages = {
        ACCESS_PAUSED: 'Действующий доступ необходим для нового подключения.',
        SESSION_CHANGED: 'Сессия изменилась. Обновите страницу и войдите снова.',
        OWNER_BLOCKED: 'Доступ к кабинету ограничен.',
        BROKER_APPLICATION_CONFLICT: 'По счёту уже есть заявка. Проверьте историю.',
        BROKER_CONNECTION_CONFLICT: 'Подключение счёта изменилось. Обновите историю.',
        BROKER_ACCOUNT_NOT_FOUND: 'Счёт недоступен. Обновите список счетов.',
        STRATEGY_NOT_FOUND: 'Стратегия сейчас недоступна.',
        BROKER_TARIFF_UNAVAILABLE: 'Тариф изменился. Обновите стоимость.',
        INVALID_REQUEST: 'Проверьте условия заявки.'
      };
      submitNote.textContent = error.status === 401 ? messages.SESSION_CHANGED
        : Object.hasOwn(messages, error.code) ? messages[error.code]
          : 'Не удалось подтвердить отправку. Повторите попытку.';
      if (error.code === 'BROKER_TARIFF_UNAVAILABLE') brokerQuoteRetry.hidden = false;
    } finally {
      if (brokerApplicationSave === controller) brokerApplicationSave = undefined;
    }
  });
  refreshBrokerApplicationAccess();

  menuButton.addEventListener('click', () => {
    if (sidebar.classList.contains('is-open')) closeSidebar({ restoreFocus: true });
    else openSidebar();
  });
  closeButton.addEventListener('click', () => closeSidebar({ restoreFocus: true }));
  backdrop.addEventListener('click', () => closeSidebar({ restoreFocus: true }));

  window.addEventListener('hashchange', () => {
    activateView(window.location.hash.slice(1), { updateHash: false });
  });

  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (sidebar.classList.contains('is-open')) closeSidebar({ restoreFocus: true });
    else if (!toast.hidden) hideToast();
  });

  window.addEventListener('resize', () => {
    if (window.innerWidth > 820) closeSidebar();
  });

  new MutationObserver(maybeLoadStrategies)
    .observe(ownerShell, { attributes: true, attributeFilter: ['hidden'] });
  new MutationObserver(() => {
    if (!ownerLogin.hidden) resetStrategyLibrary();
  }).observe(ownerLogin, { attributes: true, attributeFilter: ['hidden'] });

  activateView(window.location.hash.slice(1), { updateHash: false });
})();

// Support uses only the authenticated Owner API. No email or Owner ID is sent by the browser.
(() => {
  'use strict';
  const byId = (id) => document.getElementById(id);
  const dialog = byId('support-dialog');
  const openButton = byId('open-support');
  const unreadBadge = byId('support-unread');
  const historyState = byId('support-history-state');
  const historyCount = byId('support-history-count');
  const messages = byId('support-messages');
  const messageInput = byId('support-message');
  const feedback = byId('support-feedback');
  const sendButton = byId('support-send');
  const endpoint = '/owner/api/support';
  let sessionOwner = '';
  let outgoingId = '';
  let authenticated = false;
  let available = false;
  let ownerEmail = '';
  let unreadCount = 0;
  let refreshTimer;
  let requestVersion = 0;
  let sending = false;
  const readTimers = new Map();
  let readIds = new Set();

  function showUnread(count) {
    unreadCount = Math.max(0, Math.min(Number(count) || 0, 999));
    unreadBadge.hidden = unreadCount === 0;
    unreadBadge.textContent = unreadCount > 9 ? '9+' : String(unreadCount);
    const label = unreadCount ? `Поддержка, новых сообщений: ${unreadCount}` : 'Поддержка';
    openButton.setAttribute('aria-label', label);
    openButton.title = label;
  }

  function fitMessageInput() {
    if (!dialog.open) return;
    messageInput.style.height = 'auto';
    const borders = messageInput.offsetHeight - messageInput.clientHeight;
    messageInput.style.height = (messageInput.scrollHeight + borders) + 'px';
  }

  window.addEventListener('resize', fitMessageInput);

  function updateComposer() {
    fitMessageInput();
    const canSend = authenticated && available && ownerEmail && !sending;
    messageInput.disabled = !authenticated || sending;
    sendButton.disabled = !canSend || !messageInput.value.trim();
  }

  async function supportRequest(path, options = {}) {
    const response = await fetch(path, {
      credentials: 'same-origin', cache: 'no-store',
      headers: { Accept: 'application/json', 'X-QUD-Support-Owner': sessionOwner, ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
      ...options
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || payload.ok !== true) {
      const error = new Error('SUPPORT_UNAVAILABLE');
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  let history = [];
  let pending = null;
  const receiptStart = Date.parse('2026-11-26T08:55:00Z');
  const conversationPause = 24 * 60 * 60 * 1000;

  function supportMessageText(item) {
    if (item.direction !== 'owner') return item.body;
    const header = /^(?:Подключение|Продление) брокерского счёта\. Заявка QBA-([a-f0-9-]{36})\.(?=\n)/.exec(item.body);
    if (!header || header[1] !== item.id) return item.body;
    const details = item.body.slice(header[0].length).replace(/(Стоимость: )(\d+(?:\.\d+)?) USD\.$/,
      (_, label, amount) => label + '$' + amount + '.');
    return 'Заявка ••' + item.id.slice(-4) + details;
  }

  function renderMessages() {
    const items = [];
    let lastActivity = -Infinity;
    for (const message of history) {
      items.push(message);
      const time = Date.parse(message.created_at);
      if (message.direction === 'owner' && time >= receiptStart && time - lastActivity >= conversationPause) {
        items.push({ id: 'receipt-' + message.id, direction: 'qud', automatic: true, read: true,
          body: 'Спасибо, ваше сообщение получено, поддержка ответит в этом чате.',
          created_at: message.created_at });
      }
      if (Number.isFinite(time)) lastActivity = Math.max(lastActivity, time);
    }
    if (pending) items.push(pending);
    messages.replaceChildren();
    historyCount.textContent = items.length ? `${items.length} сообщ.` : '';
    historyState.hidden = items.length > 0;
    if (!items.length) historyState.textContent = 'Сообщений пока нет.';
    items.forEach((item) => {
      if (!item || typeof item.id !== 'string' ||
          !['owner', 'qud'].includes(item.direction) || typeof item.body !== 'string') return;
      const entry = document.createElement('article');
      entry.className = `support-message support-message-${item.direction}`;
      const label = document.createElement('strong');
      label.textContent = item.automatic ? 'QUD · Автоответ' : item.direction === 'qud' ? 'QUD' : 'Вы';
      const date = document.createElement('time');
      if (typeof item.created_at === 'string') {
        const parsed = new Date(item.created_at);
        if (Number.isFinite(parsed.getTime())) {
          date.dateTime = parsed.toISOString();
          date.textContent = new Intl.DateTimeFormat('ru-RU', {
            dateStyle: 'short', timeStyle: 'short'
          }).format(parsed);
        }
      }
      const body = document.createElement('p');
      body.textContent = supportMessageText(item);
      entry.append(label, date);
      if (item.direction === 'owner') {
        const checks = document.createElement('span');
        checks.className = 'support-checks';
        checks.textContent = item.pending ? '✓' : '✓✓';
        checks.setAttribute('role', 'img');
        checks.setAttribute('aria-label', item.pending ? 'Доставка пока не подтверждена' : 'Сообщение доставлено');
        date.append(checks);
      }
      entry.append(body);
      if (item.direction === 'qud' && !item.read) {
        entry.dataset.unreadId = item.id;
        const newLabel = document.createElement('em');
        newLabel.textContent = 'Новое';
        newLabel.hidden = readIds.has(item.id);
        entry.append(newLabel);
      }
      messages.append(entry);
    });
    syncReadIndicators();
    updateReadTimers();
  }

  async function refreshSupport() {
    if (!authenticated) return;
    const version = ++requestVersion;
    try {
      const data = await supportRequest(endpoint);
      if (version !== requestVersion || !authenticated) return;
      if (!Array.isArray(data.messages)) throw new Error('INVALID_SUPPORT_RESPONSE');
      available = true;
      const email = typeof data.owner_email === 'string' ? data.owner_email.trim() : '';
      ownerEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
      history = data.messages;
      if (pending && history.some(message => message.id === pending.id)) {
        if (outgoingId === pending.id) {
          outgoingId = '';
          messageInput.value = '';
        }
        pending = null;
      }
      renderMessages();
      feedback.textContent = ownerEmail
        ? ''
        : 'Отправка недоступна: к кабинету не привязан подтверждённый email.';
    } catch (error) {
      if (version !== requestVersion || !authenticated) return;
      available = false;
      ownerEmail = '';
      renderMessages();
      if (!history.length && !pending) historyState.textContent = 'Не удалось загрузить переписку. Откройте поддержку ещё раз.';
      feedback.textContent = 'Можно написать сообщение. Отправка станет доступна после подключения.';
    }
    updateComposer();
  }

  function syncReadIndicators() {
    let count = 0;
    for (const entry of messages.querySelectorAll('[data-unread-id]')) {
      const read = readIds.has(entry.dataset.unreadId);
      entry.querySelector('em').hidden = read;
      if (!read) count++;
    }
    showUnread(count);
  }

  function visibleUnreadIds() {
    const ids = new Set();
    if (!authenticated || !dialog.open || document.hidden) return ids;
    const list = messages.getBoundingClientRect();
    const panel = dialog.getBoundingClientRect();
    const top = Math.max(0, list.top, panel.top);
    const bottom = Math.min(window.innerHeight, list.bottom, panel.bottom);
    if (bottom <= top) return ids;
    for (const entry of messages.querySelectorAll('[data-unread-id]')) {
      const id = entry.dataset.unreadId;
      const rect = entry.getBoundingClientRect();
      if (!readIds.has(id) && rect.bottom > top && rect.top < bottom) ids.add(id);
    }
    return ids;
  }

  function updateReadTimers() {
    const visible = visibleUnreadIds();
    for (const [id, timer] of readTimers) {
      if (!visible.has(id)) {
        clearTimeout(timer);
        readTimers.delete(id);
      }
    }
    for (const id of visible) {
      if (readTimers.has(id)) continue;
      readTimers.set(id, setTimeout(() => {
        readTimers.delete(id);
        if (visibleUnreadIds().has(id)) markRead(id);
      }, 5000));
    }
  }

  async function markRead(id) {
    if (readIds.has(id)) return;
    const sessionReads = readIds;
    sessionReads.add(id);
    syncReadIndicators();
    try {
      await supportRequest(`${endpoint}/read`, {
        method: 'POST', body: JSON.stringify({ message_id: id })
      });
    } catch {
      if (readIds !== sessionReads) return;
      sessionReads.delete(id);
      syncReadIndicators();
      // The next refresh or interaction can retry.
    }
  }

  dialog.addEventListener('close', updateReadTimers);
  dialog.addEventListener('scroll', updateReadTimers, true);
  document.addEventListener('visibilitychange', updateReadTimers);
  window.addEventListener('resize', updateReadTimers);

  openButton.addEventListener('click', () => {
    dialog.showModal();
    updateReadTimers();
    fitMessageInput();
    refreshSupport();
    byId('close-support').focus();
  });
  byId('close-support').addEventListener('click', () => dialog.close());
  messageInput.addEventListener('input', () => {
    outgoingId = '';
    if (pending) { pending = null; renderMessages(); }
    if (messageInput.value.trim()) {
      for (const id of visibleUnreadIds()) markRead(id);
    }
    updateComposer();
    updateReadTimers();
  });
  byId('support-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const body = messageInput.value.trim();
    if (!authenticated || !available || !ownerEmail || !body || sending) return;
    sending = true;
    updateComposer();
    const owner = sessionOwner;
    outgoingId ||= crypto.randomUUID();
    const draft = { id: outgoingId, body, direction: 'owner', created_at: new Date().toISOString(), pending: true };
    pending = draft;
    renderMessages();
    feedback.textContent = '';
    try {
      await supportRequest(endpoint, { method: 'POST', body: JSON.stringify({ message: body, message_id: draft.id }) });
      if (owner !== sessionOwner) return;
      requestVersion++;
      if (!history.some(message => message.id === draft.id)) history.push({ ...draft, pending: false });
      pending = null;
      outgoingId = '';
      messageInput.value = '';
      renderMessages();
      await refreshSupport();
    } catch {
      if (owner !== sessionOwner || !pending) return;
      feedback.textContent = 'Доставка пока не подтверждена. Можно повторить отправку.';
    } finally {
      if (owner !== sessionOwner) return;
      sending = false;
      updateComposer();
    }
  });

  window.addEventListener('owner:session', (event) => {
    authenticated = event.detail && event.detail.authenticated === true;
    const nextOwner = authenticated ? event.detail.owner_id : '';
    if (nextOwner !== sessionOwner) {
      sessionOwner = nextOwner;
      history = [];
      pending = null;
      readIds = new Set();
      available = false;
      ownerEmail = '';
      outgoingId = '';
      sending = false;
      messageInput.value = '';
      messages.replaceChildren();
      updateReadTimers();
      historyCount.textContent = '';
      historyState.hidden = false;
      historyState.textContent = 'Загружаем переписку…';
      showUnread(0);
      updateComposer();
    }
    clearInterval(refreshTimer);
    requestVersion++;
    if (!authenticated) {
      if (dialog.open) dialog.close();
      available = false;
      ownerEmail = '';
      messageInput.value = '';
      messages.replaceChildren();
      showUnread(0);
      updateComposer();
      return;
    }
    const supportUrl = new URL(location.href);
    if (supportUrl.searchParams.get('open') === 'support') {
      supportUrl.searchParams.delete('open');
      window.history.replaceState(window.history.state, '', supportUrl);
      if (!dialog.open) openButton.click();
    } else {
      refreshSupport();
    }
    refreshTimer = setInterval(() => {
      if (document.visibilityState === 'visible') refreshSupport();
    }, 60000);
  });
})();

document.querySelectorAll('[data-help-dialog]').forEach(button => {
  const dialog = document.getElementById(button.dataset.helpDialog);
  button.addEventListener('click', () => dialog.showModal());
});
