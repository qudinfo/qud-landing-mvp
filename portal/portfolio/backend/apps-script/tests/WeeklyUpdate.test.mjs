import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'WeeklyUpdate.gs'), 'utf8');

const requestHeaders = [
  'request_id', 'portfolio_id', 'strategy_id', 'is_latest_strategy_request',
  'status', 'allocated_balance_usd', 'current_balance_usd', 'peak_balance_usd',
  'strategy_return_usd', 'strategy_return_pct', 'current_drawdown_pct',
  'max_drawdown_limit_pct', 'start_date_utc', 'end_date_utc',
  'last_applied_period_end_utc', 'completed_at_utc', 'created_at_utc'
];
const strategyHistoryHeaders = [
  'request_id', 'portfolio_id', 'strategy_id', 'period_start_utc',
  'period_end_utc', 'opening_balance_usd', 'period_return_pct',
  'profit_loss_usd', 'closing_balance_usd', 'peak_balance_usd',
  'drawdown_pct', 'status_after_update', 'applied_at_utc', 'qa_status'
];
const portfolioHistoryHeaders = [
  'portfolio_id', 'period_end_utc', 'total_allocated_usd',
  'opening_balance_usd', 'profit_loss_usd', 'closing_balance_usd',
  'peak_balance_usd', 'portfolio_return_usd', 'portfolio_return_pct',
  'drawdown_pct', 'active_strategies_count', 'status_after_update',
  'updated_at_utc', 'qa_status'
];

function sheet(name, headers, records) {
  const rows = records.map((record) => headers.map((header) => record[header] ?? ''));
  const values = (row, column, height, width) => Array.from({ length: height }, (_, i) =>
    Array.from({ length: width }, (_, j) => {
      const sourceRow = row + i === 1 ? headers : rows[row + i - 2] || [];
      return sourceRow[column + j - 1] ?? '';
    }));
  return {
    getName: () => name,
    getLastRow: () => rows.length + 1,
    getLastColumn: () => headers.length,
    getDataRange: () => ({ getValues: () => [headers, ...rows].map((row) => [...row]) }),
    getRange(row, column, height = 1, width = 1) {
      return {
        getValues: () => values(row, column, height, width),
        getDisplayValue: () => {
          if (headers[column - 1] === 'qa_status' && rows[row - 2]?.[0]) return 'OK';
          return String(values(row, column, 1, 1)[0][0]);
        },
        setValues(input) {
          for (let i = 0; i < height; i += 1) {
            while (rows.length < row + i - 1) rows.push([]);
            for (let j = 0; j < width; j += 1) rows[row + i - 2][column + j - 1] = input[i][j];
          }
        },
        setValue(input) {
          while (rows.length < row - 1) rows.push([]);
          rows[row - 2][column - 1] = input;
        },
        clearContent() {
          for (let i = 0; i < height; i += 1) {
            for (let j = 0; j < width; j += 1) rows[row + i - 2][column + j - 1] = '';
          }
        }
      };
    },
    records: () => rows.filter((row) => row[0] !== '').map((row) =>
      Object.fromEntries(headers.map((header, index) => [header, row[index] ?? ''])))
  };
}

function fixture({ returns = [2, 3], limit = 10, endDate = '2099-01-01' } = {}) {
  const request = {
    request_id: 'QSR-TEST-001', portfolio_id: 'QVP-TEST-001',
    strategy_id: 'QST-TEST-001', is_latest_strategy_request: true,
    status: 'ACTIVE', allocated_balance_usd: 1000,
    current_balance_usd: 1000, peak_balance_usd: 1000,
    strategy_return_usd: 0, strategy_return_pct: 0,
    current_drawdown_pct: 0, max_drawdown_limit_pct: limit,
    start_date_utc: '2020-01-06', end_date_utc: endDate,
    created_at_utc: '2020-01-06T00:00:00Z'
  };
  const periods = returns.map((value, index) => ({
    strategy_id: request.strategy_id, period_type: 'WEEK',
    period_start_utc: index === 0 ? '2020-01-06' : '2020-01-13',
    period_end_utc: index === 0 ? '2020-01-10' : '2020-01-17',
    period_return_pct: value
  }));
  const sheets = {
    'Владельцы':sheet('owners',['Owner ID','ID портфеля VP'],[]),
    'Периоды доступа':sheet('periods',['Owner ID','Тип доступа','Доступ с','Конец'],[]),
    portfolios: sheet('portfolios', ['portfolio_id', 'status', 'last_recalc_utc'],
      [{ portfolio_id: request.portfolio_id, status: 'ACTIVE' }]),
    portfolio_strategy_requests: sheet('portfolio_strategy_requests', requestHeaders, [request]),
    strategy_period_history: sheet('strategy_period_history',
      ['strategy_id', 'period_type', 'period_start_utc', 'period_end_utc', 'period_return_pct'], periods),
    portfolio_strategy_history: sheet('portfolio_strategy_history', strategyHistoryHeaders, []),
    portfolio_history: sheet('portfolio_history', portfolioHistoryHeaders, [])
  };
  const props = new Map();
  const context = vm.createContext({
    PropertiesService: {getScriptProperties:()=>({
      getProperty:key=>props.get(key), getKeys:()=>[...props.keys()],
      setProperty:(k,v)=>props.set(k,v), deleteProperty:k=>props.delete(k)
    })},
    SpreadsheetApp: {
      openById: () => ({ getSpreadsheetTimeZone:()=>"Europe/Kirov", getSheetByName: (name) => sheets[name] || null }),
      flush: () => {}
    },
    Utilities: { formatDate: (date) => date.toISOString().slice(0, 10), sleep: () => {} }
  });
  vm.runInContext(source, context);
  return { context, sheets, props };
}

test('a prepared week compounds from the observation balance once and persists matching history', () => {
  const { context, sheets } = fixture();
  const first = context.vpw_run_();
  assert.equal(first.applied_strategy_periods, 2);
  const request = sheets.portfolio_strategy_requests.records()[0];
  const strategy = sheets.portfolio_strategy_history.records();
  const portfolio = sheets.portfolio_history.records();
  assert.equal(request.current_balance_usd, 1050.6);
  assert.ok(Math.abs(request.strategy_return_pct - 5.06) < 1e-9);
  assert.deepEqual(strategy.map((row) => row.opening_balance_usd), [1000, 1020]);
  assert.deepEqual(strategy.map((row) => row.closing_balance_usd), [1020, 1050.6]);
  assert.deepEqual(portfolio.map((row) => row.closing_balance_usd), [1020, 1050.6]);
  assert.equal(portfolio.at(-1).portfolio_return_usd, request.strategy_return_usd);
  assert.equal(request.last_applied_period_end_utc, '2020-01-17');

  const again = context.vpw_run_();
  assert.equal(again.applied_strategy_periods, 0);
  assert.equal(sheets.portfolio_strategy_history.records().length, 2);
  assert.equal(sheets.portfolio_history.records().length, 2);
  assert.equal(sheets.portfolio_strategy_requests.records()[0].current_balance_usd, 1050.6);
});

test('the first completed week reaching the drawdown limit stops the observation', () => {
  const { context, sheets } = fixture({ returns: [-6, 10], limit: 5 });
  const result = context.vpw_run_();
  assert.equal(result.applied_strategy_periods, 1);
  assert.equal(result.stopped_by_drawdown, 1);
  assert.equal(sheets.portfolio_strategy_requests.records()[0].status, 'STOPPED_DD');
  assert.equal(sheets.portfolio_strategy_requests.records()[0].current_balance_usd, 940);
  assert.equal(sheets.portfolio_strategy_history.records()[0].status_after_update, 'STOPPED_DD');
});

test('the end date completes an observation and excludes later periods', () => {
  const { context, sheets } = fixture({ endDate: '2020-01-10' });
  const result = context.vpw_run_();
  assert.equal(result.applied_strategy_periods, 1);
  assert.equal(result.completed_requests, 1);
  assert.equal(sheets.portfolio_strategy_requests.records()[0].status, 'COMPLETED');
  assert.equal(sheets.portfolio_strategy_history.records()[0].period_end_utc, '2020-01-10');
});

test('expiration without a completed week does not invent financial history', () => {
  const { context, sheets } = fixture({ returns: [], endDate: '2020-01-10' });
  const result = context.vpw_run_();
  assert.equal(result.applied_strategy_periods, 0);
  assert.equal(result.completed_requests, 1);
  assert.equal(sheets.portfolio_strategy_requests.records()[0].status, 'COMPLETED');
  assert.equal(sheets.portfolio_strategy_history.records().length, 0);
  assert.equal(sheets.portfolio_history.records().length, 0);
});

const week = {strategy_id:'QST-TEST-001',period_type:'WEEK',period_start_utc:'2020-01-04',
  period_end_utc:'2020-01-10',period_return_pct:2,updated_at_utc:'2020-01-12T06:12:00Z'};
const cutoff = '2020-01-08T12:00:00Z';
const ts = t=>Date.parse('2020-01-'+t+'Z');
const ledger = {start:week.period_start_utc,end:week.period_end_utc,opening:10000,closing:10200,fills:[
  {opened:ts('06T10:20:00'),closed:ts('07T10:20:00'),net:100},
  {opened:ts('07T11:00:00'),closed:ts('09T12:00:00'),net:300},
  {opened:ts('08T12:00:00'),closed:ts('10T09:00:00'),net:-100},
  {opened:ts('08T12:00:01'),closed:ts('10T11:00:00'),net:-100}
]};
const headers = ['strategy_id','week_key','source_version','part','parts','payload'];
function proofRows(w,l) {
  const str=JSON.stringify(l),mid=Math.floor(str.length/2);
  return [str.slice(0,mid),str.slice(mid)].map((str,i)=>({strategy_id:w.strategy_id,
    week_key:'W'+w.period_end_utc,source_version:w.updated_at_utc,part:i+1,parts:2,payload:JSON.stringify(str)}));
}
function partialFixture(options={}) {
  const f=fixture(),{sheets}=f;
  const req={...sheets.portfolio_strategy_requests.records()[0],start_date_utc:'2020-01-08',
    created_at_utc:cutoff,...options.request};
  sheets.portfolio_strategy_requests=sheet('requests',requestHeaders,[req]);
  sheets.strategy_period_history=sheet('strategy_period_history',Object.keys(week),options.periods||[week]);
  sheets.strategy_observation_week=sheet('strategy_observation_week',headers,options.proofs||proofRows(week,ledger));
  return f;
}
test('published partial week excludes earlier and simultaneous opens; rerun does not charge again',()=>{
  const {context:c,sheets:s}=partialFixture();
  const trigger=readFileSync(join(dirname(fileURLToPath(import.meta.url)),'..','WeeklyTrigger.gs'),'utf8');
  vm.runInContext(trigger,c);
  assert.equal(c.vpw_hasScheduledWork_(),true);
  assert.equal(c.vpw_run_().applied_strategy_periods,1);
  const record=s.portfolio_strategy_history.records()[0];
  assert.equal(record.period_start_utc,'2020-01-08');
  assert.equal(record.period_return_pct,-100/10100*100);
  const balance = 1000-1000*100/10100;
  assert.equal(s.portfolio_strategy_requests.records()[0].current_balance_usd,balance);
  assert.equal(c.vpw_hasScheduledWork_(),false);
  assert.equal(c.vpw_run_().applied_strategy_periods,0);
  assert.equal(s.portfolio_history.records().length,1);
  assert.equal(s.portfolio_strategy_history.records().length,1);
  assert.equal(s.portfolio_strategy_requests.records()[0].current_balance_usd,balance);
});
test('source missing, stale, truncated or unreconciled waits even when the request expires',()=>{
  const good=proofRows(week,ledger);
  for(const proofs of [[],[good[0]],good.map(r=>({...r,source_version:'2020-01-11T00:00:00Z'})),
    proofRows(week,{...ledger,closing:10001})]){
    const {context:c,sheets:s}=partialFixture({proofs,request:{end_date_utc:week.period_end_utc}});
    assert.equal(c.vpw_run_().pending_observations,1);
    assert.equal(s.portfolio_strategy_history.records().length,0);
    assert.equal(s.portfolio_strategy_requests.records()[0].status,'ACTIVE');
    s.strategy_observation_week=sheet('proofs',headers,good);
    assert.equal(c.vpw_run_().completed_requests,1);
    assert.equal(c.vpw_run_().applied_strategy_periods,0);
  }
});
test('no publication yet or missing connection time does not invent a zero',()=>{
  for(const options of [{periods:[],request:{end_date_utc:week.period_end_utc}},
    {request:{created_at_utc:''}}]) {
    const {context:c,sheets:s}=partialFixture(options);
    assert.equal(c.vpw_run_().pending_observations,1);
    assert.equal(s.portfolio_strategy_history.records().length,0);
  }
});
test('a position opened before connection and closed next week remains excluded; proven zero is stored once',()=>{
  const next={...week,period_start_utc:'2020-01-11',period_end_utc:'2020-01-17',period_return_pct:1};
  const l={start:next.period_start_utc,end:next.period_end_utc,opening:10200,closing:10302,
    fills:[{opened:ts('07T13:00:00'),closed:ts('14T11:00:00'),net:102}]};
  const {context:c,sheets:s}=partialFixture({periods:[week,next],
    proofs:[...proofRows(week,ledger),...proofRows(next,l)]});
  assert.equal(c.vpw_run_().applied_strategy_periods,2);
  const rows=s.portfolio_strategy_history.records();
  assert.equal(rows[1].period_return_pct,0);
  assert.equal(rows[1].opening_balance_usd,rows[1].closing_balance_usd);
  assert.equal(c.vpw_run_().applied_strategy_periods,0);
});
test('two connections on the same day have independent returns',()=>{
  const {context:c,sheets:s}=partialFixture();
  const req=s.portfolio_strategy_requests.records()[0];
  s.portfolio_strategy_requests=sheet('requests',requestHeaders,[req,{...req,request_id:'second',portfolio_id:'second-portfolio',
    created_at_utc:'2020-01-08T14:00:00Z'}]);
  s.portfolios=sheet('portfolios',['portfolio_id','status','last_recalc_utc'],
    [req.portfolio_id,'second-portfolio'].map(portfolio_id=>({portfolio_id,status:'ACTIVE'})));
  assert.equal(c.vpw_run_().applied_strategy_periods,2);
  assert.deepEqual(s.portfolio_strategy_history.records().map(r=>r.period_return_pct),[-100/10100*100,0]);
  assert.equal(c.vpw_run_().applied_strategy_periods,0);
});
test('retry after an interrupted request or portfolio write reuses the single booked history row',()=>{
  for (const failedCall of ['vpw_writeRequestState_','vpw_buildPortfolioSnapshot_']) {
    const {context:c,sheets:s,props}=partialFixture();
    const original=c[failedCall];
    c[failedCall]=()=>{throw Error('simulated interruption')};
    assert.throws(()=>c.vpw_run_(),/simulated interruption/);
    assert.equal(props.size,1);
    c[failedCall]=original;
    assert.equal(c.vpw_run_().applied_strategy_periods,0);
    assert.equal(props.size,0);
    const [h]=s.portfolio_strategy_history.records();
    assert.equal(s.portfolio_strategy_history.records().length,1);
    assert.equal(s.portfolio_history.records().length,1);
    assert.equal(s.portfolio_history.records()[0].closing_balance_usd,h.closing_balance_usd);
    assert.equal(s.portfolio_strategy_requests.records()[0].current_balance_usd,h.closing_balance_usd);
    assert.equal(c.vpw_run_().applied_strategy_periods,0);
  }
});

test('a partially published Friday waits until the weekend even if its source has arrived', () => {
  const {context:c,sheets:s}=partialFixture({request:{end_date_utc:'2020-01-10'}});
  vm.runInContext("Date = class extends Date { constructor(...args) {super(...(args.length ? args : ['2020-01-10T23:00:00Z']));} };",c);
  assert.equal(c.vpw_run_().pending_observations,1);
  assert.equal(s.portfolio_strategy_history.records().length,0);
});

test('expired access preserves balances, renewal midweek includes only positions inside the renewed window',()=>{
  const {sheets:s,context:c}=fixture({returns:[2,3]});
  const owner='QUD-observer';
  s['Владельцы'].getRange(2,1,1,2).setValues([[owner,'QVP-TEST-001']]);
  const date=d=>new Date('2020-01-'+d+'T00:00:00Z');
  const grants=s['Периоды доступа'];
  grants.getRange(2,1,1,4).setValues([[owner,'Гостевой',date('01'),date('11')]]);
  assert.equal(c.vpw_run_().applied_strategy_periods,1);
  const old=s.portfolio_strategy_history.records();
  assert.equal(old[0].closing_balance_usd,1020);
  assert.equal(c.vpw_run_().applied_strategy_periods,0);
  const resumed={...week,period_start_utc:'2020-01-20',period_end_utc:'2020-01-24',period_return_pct:3};
  const statement={start:resumed.period_start_utc,end:resumed.period_end_utc,opening:1000,closing:1030,
    fills:[{opened:+date('20'),closed:+date('23'),net:20},{opened:+date('22'),closed:+date('24'),net:10}]};
  const existing=s.strategy_period_history.records();
  s.strategy_period_history=sheet('source',Object.keys(resumed),[...existing,resumed]);
  grants.getRange(3,1,1,4).setValues([[owner,'Клубный',date('22'),date('31')]]);
  assert.equal(c.vpw_run_().pending_observations,1);
  s.strategy_observation_week=sheet('proof',headers,proofRows(resumed,statement));
  assert.equal(c.vpw_run_().applied_strategy_periods,1);
  const history=s.portfolio_strategy_history.records();
  assert.deepEqual(history.slice(0,1),old);
  assert.equal(history.length,2);
  assert.equal(history[1].closing_balance_usd,1030.2);
  assert.equal(c.vpw_run_().applied_strategy_periods,0);
});

function scheduledFixture(options = {}) {
  const f = partialFixture(options), {context:c, sheets:s} = f;
  vm.runInContext(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'WeeklyTrigger.gs'), 'utf8'), c);
  c.LockService = {getScriptLock:()=>({waitLock(){},releaseLock(){}})};
  c.vpw_assertConsistencyWithRetry_ = () => ({});
  s.api_strategy_slots=s.portfolio_strategy_requests;
  s.api_strategy_history=s.portfolio_strategy_history;
  s.api_portfolio_history=s.portfolio_history;
  return f;
}

test('the installed poll catches Monday publications and the daily pass cannot reapply them',()=>{
  const {context:c, sheets:s}=scheduledFixture();
  vm.runInContext("Date = class extends Date { constructor(...a) {super(...(a.length ? a : ['2026-12-21T11:00:00Z']));} };",c);
  s.portfolios.getRange(3,1,1,3).setValues([['unrelated','ACTIVE','unchanged']]);
  assert.equal(c.runQudVirtualPortfolioWeekendUpdate().applied_strategy_periods,1);
  const rows=s.portfolios.records();
  assert.ok(rows[0].last_recalc_utc);
  assert.equal(rows[1].last_recalc_utc,'unchanged');
  assert.equal(c.runQudVirtualPortfolioScheduledUpdate().skipped,true);
  assert.equal(c.runQudVirtualPortfolioWeekendUpdate().skipped,true);
  assert.equal(c.vpw_run_().applied_strategy_periods,0);
  assert.deepEqual(s.portfolios.records(),rows);
  assert.equal(s.portfolio_history.records().length,1);
  assert.equal(s.portfolio_strategy_history.records().length,1);
});

test('missing proof is retried and an overdue publication notifies once without account identifiers',()=>{
  const {context:c, sheets:s,props}=scheduledFixture({proofs:[]});
  const t=Date.parse(week.updated_at_utc);
  c.now=t+29*60000;
  vm.runInContext('Date.now=()=>now',c);
  assert.equal(c.runQudVirtualPortfolioWeekendUpdate().skipped,true);
  c.now+=60001;
  assert.throws(()=>c.runQudVirtualPortfolioWeekendUpdate(),e=>e.message.includes('30 минут')&&!e.message.includes('TEST'));
  assert.equal(c.runQudVirtualPortfolioWeekendUpdate().skipped,true);
  assert.equal(s.portfolio_history.records().length,0);
  s.strategy_observation_week=sheet('proofs',headers,proofRows(week,ledger));
  assert.equal(c.runQudVirtualPortfolioWeekendUpdate().applied_strategy_periods,1);
  assert.equal(props.size,0);
});

test('no alert when there is no publication or the whole week is outside access',()=>{
  const absent=scheduledFixture({periods:[]});
  assert.equal(absent.context.runQudVirtualPortfolioWeekendUpdate().skipped,true);
  const {context:c,sheets:s,props}=scheduledFixture();
  s['Владельцы'].getRange(2,1,1,2).setValues([['owner','QVP-TEST-001']]);
  assert.equal(c.runQudVirtualPortfolioScheduledUpdate().skipped,true);
  assert.equal(props.size,0);
});

test('lagging cabinet view raises one alert and never books the week again',()=>{
  const {context:c,sheets:s,props}=scheduledFixture();
  s.api_portfolio_history=sheet('lagging',portfolioHistoryHeaders,[]);
  assert.equal(c.runQudVirtualPortfolioWeekendUpdate().applied_strategy_periods,1);
  vm.runInContext('Date.now=()=>+new Date()+31*60000',c);
  assert.equal(c.runQudVirtualPortfolioScheduledUpdate().skipped,true);
  assert.throws(()=>c.runQudVirtualPortfolioWeekendUpdate(),/30 минут/);
  assert.equal(c.runQudVirtualPortfolioWeekendUpdate().skipped,true);
  s.api_portfolio_history=s.portfolio_history;
  assert.equal(c.runQudVirtualPortfolioWeekendUpdate().skipped,true);
  assert.equal(props.size,0);
  assert.equal(s.portfolio_history.records().length,1);
});
