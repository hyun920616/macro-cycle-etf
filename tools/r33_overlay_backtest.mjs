#!/usr/bin/env node
/**
 * tools/r33_overlay_backtest.mjs — 33라운드 P0 실측 (사전 등록 1회 평가)
 *
 * 이 스크립트는 docs/r33-preregistration.md (커밋 9c414cd, 백테스트 실행 전) 의 규칙을 **그대로** 실행한다.
 * 결과를 보고 규칙·단계표·합격 기준·M 목록을 바꾸지 않는다.
 *
 * 실험군
 *  - O1  비대칭 하방 오버레이: Static 100% + C6(필터) 위험신호 단계별 −0~−20%p 축소 → SGOV, 히스테리시스
 *  - O0  선형 블렌딩 0.8·Static + 0.2·Cycle
 *  - O3  O0 에서 물가 레벨 게이트 제거(게이트 기여 진단, 성과 판정 없음)
 *  - O4  O1 에서 C6(필터) OFF = S0 와 같아야 함(정합성 검증군)
 *  - S0  Static 100% · SR 위험대응 Static(학습 MDD 일치 α) · L0 legacy-excel · E3 31R 탈락 후보
 *  - 민감도 0.9/0.1 (선택 금지·N계상)
 *  - US-ISA 분해 진단(승격 아님): 달러/원화 → 거치식/적립식 → 프록시 추적손실
 *
 * 실행: node tools/r33_overlay_backtest.mjs → data/r33-p0.json
 * 원칙: 실전 엔진·비중·주문은 건드리지 않는다(읽기 전용 계산).
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  CYCLE_PARAMS,
  CYCLE_PARAMS_V26,
  buildUsRows,
  buildKrRows,
  classifySidesV26,
  confirmSeasons,
  alignSeries,
  backValue,
  rollingZ,
} from '../engine/cycle.js';
import { runBacktest } from '../engine/backtest.js';
import { staticMix, enforceCycleCap } from '../engine/portfolio.js';
import { resolveRoles } from '../engine/filters.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, 'tools', '.cache', 'cycle');
const FRED_CACHE = path.join(ROOT, 'tools', '.cache', 'backtest');
const OUT = path.join(ROOT, 'data', 'r33-p0.json');

const BT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'backtest.json'), 'utf8'));
const CONF = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'r31-prereg-thresholds.json'), 'utf8'));
const V26 = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures', 'accounts-v26.json'), 'utf8'));
const T = CONF.chosen; // 2.11 / 2.27 / 3.00 — 31R 사전 고정
const N_BASE = 125;
const M_TRIALS = 22; // docs/r33-preregistration.md §5
const N_TRIALS = N_BASE + M_TRIALS; // 147
const ACCOUNTS = ['us-direct', 'us-isa', 'kospi-isa'];
const US_MAIN = 'us-direct';

const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const p2 = (x) => (x == null ? '—' : (x >= 0 ? '+' : '') + round(x, 2));
const TRAIN = { start: '2004-01-01', end: '2015-12-31' };
const OOS = { start: '2016-01-01', end: '2026-12-15' };

/* =================================================================== *
 * 0. 원자료 (31R 과 같은 경로·같은 발표 시차)
 * =================================================================== */
function readFredDir(dir, id) {
  const f = path.join(dir, `fred_${id}.csv`);
  if (!fs.existsSync(f)) throw new Error(`FRED 캐시 없음: ${f}`);
  const lines = fs.readFileSync(f, 'utf8').trim().split('\n');
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const [d, v] = lines[i].split(',');
    if (!d || v == null || v === '' || v === '.') continue;
    const num = Number(v);
    if (Number.isFinite(num)) rows.push({ d: d.trim(), v: num });
  }
  return rows;
}
const monthOf = (d) => String(d).slice(0, 7);
function monthlyLast(rows) {
  const m = new Map();
  for (const r of rows) m.set(monthOf(r.d), r.v);
  return m;
}
function monthlyAvg(rows) {
  const agg = new Map();
  for (const r of rows) {
    const k = monthOf(r.d);
    if (!agg.has(k)) agg.set(k, []);
    agg.get(k).push(r.v);
  }
  return new Map([...agg].map(([k, xs]) => [k, xs.reduce((a, b) => a + b, 0) / xs.length]));
}
function monthAdd(mk, n) {
  const [y, m] = String(mk).split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
function monthsRange(from, to) {
  const out = [];
  let [y, m] = from.split('-').map(Number);
  for (;;) {
    const k = `${y}-${String(m).padStart(2, '0')}`;
    if (k > to) break;
    out.push(k);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}
function lagMap(map, lagMonths) {
  if (!lagMonths) return map;
  const out = new Map();
  for (const [k, v] of map) out.set(monthAdd(k, lagMonths), v);
  return out;
}

/* FRED 원자료는 31R 과 같은 tools/.cache/cycle 을 쓴다(같은 실행을 재현하기 위해). */
const FRED_RAW = {
  cfnai: monthlyLast(readFredDir(CACHE, 'CFNAIMA3')),
  claims: monthlyAvg(readFredDir(CACHE, 'IC4WSA')),
  coreCpi: monthlyLast(readFredDir(CACHE, 'CPILFESL')),
  corePce: monthlyLast(readFredDir(CACHE, 'PCEPILFE')),
  dfii5: monthlyAvg(readFredDir(CACHE, 'DFII5')),
  dff: monthlyAvg(readFredDir(CACHE, 'DFF')),
  nfci: monthlyAvg(readFredDir(CACHE, 'NFCI')),
  t10y3m: monthlyAvg(readFredDir(CACHE, 'T10Y3M')),
  t5yifr: monthlyAvg(readFredDir(CACHE, 'T5YIFR')),
  dgs2: monthlyAvg(readFredDir(CACHE, 'DGS2')),
  usdkrw: monthlyLast(readFredDir(CACHE, 'DEXKOUS')),
};
const LAG = { cfnai: 1, claims: 0, coreCpi: 1, corePce: 1, dfii5: 0, dff: 0, nfci: 0, t10y3m: 0, t5yifr: 0, dgs2: 0 };

const US_MONTHS = monthsRange('1980-01', '2026-10');
function usInputs(lag = false) {
  const g = (k) => (lag ? lagMap(FRED_RAW[k], LAG[k]) : FRED_RAW[k]);
  return {
    months: US_MONTHS,
    cfnai: g('cfnai'),
    claims: g('claims'),
    coreCpi: g('coreCpi'),
    corePce: g('corePce'),
    dfii5: g('dfii5'),
    dff: g('dff'),
    nfci: g('nfci'),
    t10y3m: g('t10y3m'),
    t5yifr: g('t5yifr'),
    dgs2: g('dgs2'),
  };
}

/** 미국 v26 시계열. levelGate=false 면 물가 레벨 게이트를 끈 것(O3 의 CycleNG). */
function usSeries({ levelGate = true, level = {}, lag = true } = {}) {
  const inputs = usInputs(lag);
  const base = buildUsRows(inputs);
  const months = inputs.months;
  const t10y3m = alignSeries(months, inputs.t10y3m);
  const claims = alignSeries(months, inputs.claims);
  const cpi = alignSeries(months, inputs.coreCpi);
  const pce = alignSeries(months, inputs.corePce);

  let countdown = 0;
  const enriched = base.map((row, i) => {
    const cur = t10y3m[i];
    const prev = i > 0 ? t10y3m[i - 1] : null;
    if (cur != null && cur >= 0 && prev != null && prev < 0) countdown = 6;
    else if (cur != null && cur < 0) countdown = 0;
    else if (countdown > 0) countdown -= 1;
    const win = claims.slice(Math.max(0, i - 11), i + 1).filter((v) => v != null && v > 0);
    const low = win.length >= 6 ? Math.min(...win) : null;
    const spiked = claims[i] != null && low != null && claims[i] >= low * 1.15;
    const cpiYoY = cpi[i] != null && backValue(cpi, i, 12) > 0 ? (cpi[i] / backValue(cpi, i, 12) - 1) * 100 : null;
    const pceYoY = pce[i] != null && backValue(pce, i, 12) > 0 ? (pce[i] / backValue(pce, i, 12) - 1) * 100 : null;
    const ys = [cpiYoY, pceYoY].filter((v) => v != null);
    const coreYoy = ys.length ? round(ys.reduce((a, b) => a + b, 0) / ys.length, 2) : row.parts?.coreYoy ?? null;
    return { ...row, pivotV26: countdown > 0 && spiked, parts: { ...row.parts, coreYoy, countdown, spiked } };
  });
  const params = {
    ...CYCLE_PARAMS_V26,
    ...(levelGate ? {} : { inflationLevelFloor: -99, inflationLevelWarn: -99, inflationLevelSticky: 1e9 }),
    ...level,
  };
  return { rows: confirmSeasons(classifySidesV26(enriched, params)), params };
}

/* 한국 (kospi-isa 참고용) — 31R 과 같은 G_kr 4요소 */
const KR_MONTHS = monthsRange('2000-01', '2026-10');
function ecosMonthly(file) {
  const f = path.join(CACHE, file);
  if (!fs.existsSync(f)) return new Map();
  const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
  const rows = raw?.StatisticSearch?.row || raw?.row || (Array.isArray(raw) ? raw : []);
  const m = new Map();
  for (const r of rows) {
    const t = String(r.TIME ?? '');
    const v = Number(r.DATA_VALUE);
    if (/^\d{6}$/.test(t) && Number.isFinite(v)) m.set(`${t.slice(0, 4)}-${t.slice(4, 6)}`, v);
  }
  return m;
}
function kosisCoreMonthly(file) {
  const f = path.join(CACHE, file);
  if (!fs.existsSync(f)) return new Map();
  const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
  const list = Array.isArray(raw) ? raw : raw?.StatisticSearch?.row || [];
  const m = new Map();
  for (const r of list) {
    if (r.C1 && r.C1 !== 'QA') continue;
    if (r.ITM_ID && r.ITM_ID !== 'T') continue;
    const t = String(r.PRD_DE ?? r.TIME ?? '');
    const v = Number(r.DT ?? r.DATA_VALUE);
    if (/^\d{6}$/.test(t) && Number.isFinite(v)) m.set(`${t.slice(0, 4)}-${t.slice(4, 6)}`, v);
  }
  return m;
}
const KR_SRC = {
  leading: ecosMonthly('ecos_901Y067_I16E_199001_209912.json'),
  exports: ecosMonthly('ecos_901Y118_T002_199001_209912.json'),
  coreCpi: kosisCoreMonthly('kosis_core_cpi_200501_209912.json'),
  baseRate: ecosMonthly('ecos_722Y001_0101000_199001_209912.json'),
  usdkrw: FRED_RAW.usdkrw,
};

function krSeries({ usG = null, levelGate = true, level = {} } = {}) {
  const months = KR_MONTHS;
  const leading = alignSeries(months, KR_SRC.leading);
  const exportsV = alignSeries(months, KR_SRC.exports);
  const core = alignSeries(months, KR_SRC.coreCpi);
  const base = alignSeries(months, KR_SRC.baseRate);
  const usGArr = usG ? alignSeries(months, usG) : months.map(() => null);

  const leadMom3 = months.map((_, i) => {
    const a = backValue(leading, i, 3);
    return a == null || leading[i] == null ? null : leading[i] - a;
  });
  const leadZ = rollingZ(leadMom3, { window: CYCLE_PARAMS.zWindow, min: CYCLE_PARAMS.zMin, clipTo: CYCLE_PARAMS.zClip });
  const expWin = months.map((_, i) => {
    const w = (end) => {
      if (end < 2) return null;
      const s = exportsV.slice(end - 2, end + 1);
      return s.length === 3 && s.every((v) => v != null) ? s.reduce((a, b) => a + b, 0) / 3 : null;
    };
    const now = w(i);
    const prev = w(i - 12);
    if (now == null || prev == null || prev <= 0) return null;
    return round((now / prev - 1) * 100, 3);
  });
  const expZ = rollingZ(expWin, { window: CYCLE_PARAMS.zWindow, min: CYCLE_PARAMS.zMin, clipTo: 2 });

  const W = { usGrowth: 0.35, leadMom3: 0.35, exportsWin: 0.15, fxStability: 0.15 };
  const raw = months.map((m, i) => {
    const parts = [];
    if (usGArr[i] != null) parts.push([usGArr[i], W.usGrowth]);
    if (leadZ[i] != null) parts.push([leadZ[i], W.leadMom3]);
    if (expZ[i] != null) parts.push([expZ[i], W.exportsWin]);
    const wSum = parts.reduce((s, [, wt]) => s + wt, 0);
    const g = wSum >= 0.5 ? round(parts.reduce((s, [v, wt]) => s + v * wt, 0) / wSum, 3) : null;
    const pi3 = (() => {
      const a = i >= 3 ? core[i - 3] : null;
      return a && core[i] ? (core[i] / a) ** 4 * 100 - 100 : null;
    })();
    const pi6 = (() => {
      const a = i >= 6 ? core[i - 6] : null;
      return a && core[i] ? (core[i] / a) ** 2 * 100 - 100 : null;
    })();
    const infl = pi3 == null || pi6 == null ? null : round(pi3 - pi6, 3);
    const cBase = backValue(core, i, 12);
    const coreYoy = core[i] != null && cBase ? round((core[i] / cBase - 1) * 100, 2) : null;
    const realPolicy = base[i] != null && coreYoy != null ? round(base[i] - coreYoy, 2) : null;
    return { m, g, i: infl, r: null, nfci: null, pivot: false, pivotV26: false, parts: { usG: usGArr[i], leadMomZ: leadZ[i], expZ: expZ[i], coreYoy, realPolicy, weightCoverage: round(wSum, 2) } };
  });
  const realZ = rollingZ(raw.map((r) => r.parts.realPolicy), { window: CYCLE_PARAMS.zWindow, min: CYCLE_PARAMS.zMin, clipTo: CYCLE_PARAMS.zClip });
  raw.forEach((r, i) => {
    r.r = realZ[i] == null ? null : round(realZ[i], 3);
  });
  const params = {
    ...CYCLE_PARAMS_V26,
    ...(levelGate ? {} : { inflationLevelFloor: -99, inflationLevelWarn: -99, inflationLevelSticky: 1e9 }),
    ...level,
  };
  return { rows: confirmSeasons(classifySidesV26(raw, params)), params };
}

function seasonalMap(rows, fallback = 'summer') {
  const map = {};
  let last = null;
  for (const r of rows) {
    const s = r.season || r.rawSeason || null;
    if (s) last = s;
    map[r.m] = last || fallback;
  }
  const keys = Object.keys(map);
  const first = keys.map((k) => map[k]).find(Boolean) || fallback;
  for (const k of keys) if (!map[k]) map[k] = first;
  return map;
}

/* =================================================================== *
 * 1. 계좌·실행 래퍼
 * =================================================================== */
function accountFor(id, targetsBySeason, costX = 1, cycleCapPct = null) {
  const A = BT.accounts[id];
  return {
    keys: A.keys,
    roles: resolveRoles(A).roles,
    targetsBySeason,
    costBps: A.costBps * costX,
    taxRate: A.taxRate,
    lotSize: A.lotSize,
    annualCap: A.annualCap,
    currency: A.currency,
    id,
    limits: cycleCapPct == null ? undefined : { cycleCap: cycleCapPct },
  };
}

function monthlyStats(monthly) {
  const rets = [];
  for (let i = 1; i < monthly.length; i += 1) {
    const a = monthly[i - 1].unitValue;
    if (a > 0) rets.push(monthly[i].unitValue / a - 1);
  }
  if (rets.length < 3) return { n: rets.length, mean: null, sd: null, srMonthly: null, skew: null, kurt: null, returns: rets };
  const n = rets.length;
  const mean = rets.reduce((s, r) => s + r, 0) / n;
  const m2 = rets.reduce((s, r) => s + (r - mean) ** 2, 0) / n;
  const sd = Math.sqrt(rets.reduce((s, r) => s + (r - mean) ** 2, 0) / (n - 1));
  const m3 = rets.reduce((s, r) => s + (r - mean) ** 3, 0) / n;
  const m4 = rets.reduce((s, r) => s + (r - mean) ** 4, 0) / n;
  return {
    n,
    mean: round(mean * 100, 4),
    sd: round(sd * 100, 4),
    srMonthly: sd > 0 ? round(mean / sd, 4) : null,
    skew: m2 > 0 ? round(m3 / m2 ** 1.5, 3) : null,
    kurt: m2 > 0 ? round(m4 / m2 ** 2, 3) : null,
    returns: rets,
  };
}

function rollingWorst(monthly, n) {
  let worst = null;
  for (let i = n; i < monthly.length; i += 1) {
    const a = monthly[i - n].unitValue;
    const b = monthly[i].unitValue;
    if (!(a > 0)) continue;
    const r = (b / a - 1) * 100;
    if (!worst || r < worst.pct) worst = { pct: round(r, 1), from: monthly[i - n].date, to: monthly[i].date };
  }
  return worst;
}
function underwater(monthly) {
  let peak = -Infinity;
  let peakAt = null;
  let inUnder = false;
  let longest = { months: 0, from: null, to: null };
  let current = { months: 0, from: null, to: null };
  for (const m of monthly) {
    if (m.unitValue >= peak) {
      peak = m.unitValue;
      peakAt = m.date;
      if (inUnder && current.months > longest.months) longest = { ...current };
      inUnder = false;
      current = { months: 0, from: null, to: null };
    } else {
      if (!inUnder) {
        inUnder = true;
        current = { months: 0, from: m.date, to: m.date };
      }
      current.months += 1;
      current.to = m.date;
      if (current.months > longest.months) longest = { ...current };
    }
  }
  return { longestUnderwaterMonths: longest.months, from: longest.from, to: longest.to, lastPeak: peakAt };
}

function summarizeRun(id, res, { costX = 1, extra = {} } = {}) {
  const h = res.headline;
  const meanValue = res.monthly.reduce((s, m) => s + (m.value || 0), 0) / Math.max(1, res.monthly.length);
  const afterTax = id === 'us-direct' ? h.value - 0.22 * Math.max(0, h.value - h.contributed) : h.value;
  return {
    account: id,
    years: round(res.meta.years, 2),
    window: { start: res.meta.start, end: res.meta.end },
    contributed: Math.round(h.contributed),
    value: Math.round(h.value),
    afterTax: Math.round(afterTax),
    cagr: round(h.twrAnnual, 2),
    irr: round(h.irr, 2),
    mdd: round(h.mdd?.pct ?? null, 2),
    mddPeak: h.mdd?.peakDate ?? null,
    mddTrough: h.mdd?.troughDate ?? null,
    recoveryMonths: h.mdd?.recoveryMonths ?? null,
    vol: round(h.volatility, 2),
    sharpe: round(h.sharpe, 2),
    calmar: h.mdd?.pct ? round(h.twrAnnual / Math.abs(h.mdd.pct), 3) : null,
    turnover: round((h.turnover / Math.max(1, meanValue) / Math.max(0.5, res.meta.years)) * 100, 1),
    trades: h.trades,
    worst3y: rollingWorst(res.monthly, 36)?.pct ?? null,
    worst5y: rollingWorst(res.monthly, 60)?.pct ?? null,
    ...underwater(res.monthly),
    monthlyStats: { ...monthlyStats(res.monthly), returns: undefined },
    cycleCap: res.meta.cycleCap,
    costBps: Math.round((BT.accounts[id].costBps * costX) * 100) / 100,
    ...extra,
  };
}

/** 계좌의 고정 Static Mix(4계절 단순평균) */
function staticFor(id) {
  return staticMix(BT.accounts[id].targetsBySeason);
}
/** v26 후보 배분표 */
function v26Targets(id) {
  const a = V26.accounts.find((x) => x.id === id);
  return Object.fromEntries(
    ['winter', 'spring', 'summer', 'autumn'].map((s) => [s, Object.fromEntries(a.etfs.map((e) => [e.key, e.alloc[s] ?? 0]))]),
  );
}
const CAP = (id) => (id === 'kospi-isa' ? 35 : 30);
/** O1 이동처(초단기채) — 사전 등록: US 직투 SGOV · US ISA 0048J0(미국머니마켓) · 한국 423160(KOFR) */
const PARK = { 'us-direct': 'SGOV', 'us-isa': '0048J0', 'kospi-isa': '423160' };

/** 범용 실행: 월 → 목표비중 함수를 targetsTransform 으로 넣는다(엔진이 cycleCap·밴드·비용·세금을 처리). */
function runStrategy(id, targetFn, { costX = 1, start = null, end = null, mode = 'dca', amount = null, capPct = null, pricesOverride = null, extraDragBps = 0 } = {}) {
  const A = BT.accounts[id];
  const acc = accountFor(id, A.targetsBySeason, costX, capPct);
  if (extraDragBps) acc.costBps += extraDragBps;
  const unit = A.currency === 'USD' ? 1 : 10000;
  const amt = amount == null ? (A.currency === 'USD' ? 1000 : 1000000) : amount;
  const config = {
    mode,
    amount: amt,
    start: start || `${A.start.slice(0, 4)}-01-01`,
    end: end || A.end,
    bandPp: 1,
    pause: { enabled: false, triggerDrawdownPct: 15, durationMonths: 12 },
    withStarts: false,
  };
  if (capPct != null) config.cycleCapPct = capPct;
  if (targetFn) config.targetsTransform = ({ month, monthEnd }) => targetFn(month, monthEnd);
  const prices = pricesOverride || A.prices;
  const res = runBacktest({ series: { dates: A.dates, prices, seasons: {}, }, account: acc, indexKey: A.indexKey, config });
  return res;
}

/* 정적 실행(고정 혼합) — 엔진 fixedTargets 경로 */
function runStaticMix(id, mix, { costX = 1, start = null, end = null, mode = 'dca', amount = null, capPct = null } = {}) {
  const A = BT.accounts[id];
  const acc = accountFor(id, A.targetsBySeason, costX, capPct);
  const unit = A.currency === 'USD' ? 1 : 10000;
  const amt = amount == null ? (A.currency === 'USD' ? 1000 : 1000000) : amount;
  const config = {
    mode,
    amount: amt,
    start: start || `${A.start.slice(0, 4)}-01-01`,
    end: end || A.end,
    bandPp: 1,
    withStarts: false,
    fixedTargets: mix,
  };
  if (capPct != null) config.cycleCapPct = capPct;
  return runBacktest({ series: { dates: A.dates, prices: A.prices, seasons: {} }, account: acc, indexKey: A.indexKey, config });
}

/* =================================================================== *
 * 2. 통계 (PSR / Deflated Sharpe) — 31R 과 같은 구현
 * =================================================================== */
function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804014327 * Math.exp((-x * x) / 2);
  const p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - p : p;
}
function normInv(p) {
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const plow = 0.02425;
  if (p < plow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - plow) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = p - 0.5;
  const r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
function psr(sr, t, skew, kurt, srStar = 0) {
  if (sr == null || !(t > 2)) return null;
  const g3 = skew ?? 0;
  const g4 = kurt ?? 3;
  const den = 1 - g3 * sr + ((g4 - 1) / 4) * sr * sr;
  if (!(den > 0)) return null;
  return round(normCdf(((sr - srStar) * Math.sqrt(t - 1)) / Math.sqrt(den)), 4);
}
function deflatedSharpe(sr, t, skew, kurt, sdTrials, nTrials = N_TRIALS) {
  if (sr == null || sdTrials == null) return { dsr: null, srStar: null, sdTrials, nTrials };
  const g = 0.5772156649;
  const srStar = sdTrials * ((1 - g) * normInv(1 - 1 / nTrials) + g * normInv(1 - 1 / (nTrials * Math.E)));
  return { dsr: psr(sr, t, skew, kurt, srStar), srStar: round(srStar, 4), sdTrials, nTrials };
}

/* =================================================================== *
 * 3. 엔진 국면·신호 (사전 등록 정의)
 * =================================================================== */
const LEGACY = BT.macro.seasons; // L0
const usRowsV26 = usSeries({ level: {} }).rows;
const US_G = new Map(usRowsV26.filter((r) => r.g != null).map((r) => [r.m, r.g]));
const SEASONS = {
  legacy: LEGACY,
  cycle: seasonalMap(usSeries({ level: T }).rows), // Cycle(=E3, 임계 2.11/2.27/3.00)
  cycleNoGate: seasonalMap(usSeries({ levelGate: false }).rows), // O3 의 CycleNG
  krCycle: seasonalMap(krSeries({ usG: US_G, level: T }).rows),
  krCycleNoGate: seasonalMap(krSeries({ usG: US_G, levelGate: false }).rows),
};
const SIGNALS = {};
for (const id of ACCOUNTS) SIGNALS[id] = new Map((BT.filters?.accounts?.[id]?.months || []).map((m) => [m.m, m]));

/* ---------------- O1 상태기계 (사전 고정 단계표·히스테리시스) ---------------- */
const O1_STEPS = { 0: 0, 1: 5, 2: 10, 3: 15, 4: 20 }; // cutPp
function makeO1({ id, maxCutPp = 20, steps = O1_STEPS }) {
  const signals = SIGNALS[id];
  const acct = BT.accounts[id];
  const roles = resolveRoles(acct).roles;
  const risky = acct.keys.filter((k) => roles[k] === 'CORE' || roles[k] === 'CYCLE');
  const staticW = staticFor(id);
  const riskySum = risky.reduce((s, k) => s + (staticW[k] || 0), 0);
  const park = PARK[id];
  const stepFor = (c) => Math.min(maxCutPp, steps[Math.min(4, Math.max(0, c ?? 0))] * (maxCutPp / 20));
  const state = { cutPp: 0, lowStreak: 0, months: [], triggers: 0 };
  const apply = () => {
    const out = { ...staticW };
    if (state.cutPp <= 0 || riskySum <= 0) return out;
    const cut = Math.min(state.cutPp, riskySum);
    const scale = (riskySum - cut) / riskySum;
    for (const k of risky) out[k] = (staticW[k] || 0) * scale;
    out[park] = (out[park] || 0) + cut;
    return out;
  };
  return {
    state,
    target: (month, monthEnd) => {
      if (monthEnd) {
        const s = signals.get(month) || null;
        const desired = s ? stepFor(s.c) : state.cutPp;
        if (desired > state.cutPp) {
          state.cutPp = desired;
          state.lowStreak = 0;
        } else if (desired < state.cutPp) {
          state.lowStreak += 1;
          if (state.lowStreak >= 2 && s && s.n) {
            state.cutPp = Math.max(desired, state.cutPp - 5);
            state.lowStreak = 0;
          }
        } else state.lowStreak = 0;
        if (state.cutPp > 0) state.triggers += 1;
        state.months.push({ month, c: s ? s.c : null, n: s ? Boolean(s.n) : null, cutPp: state.cutPp });
      }
      return apply();
    },
    summary: () => ({
      cutMonths: state.months.filter((m) => m.cutPp > 0).length,
      maxCutPp: state.months.reduce((m, x) => Math.max(m, x.cutPp), 0),
      avgCutPpActive: (() => {
        const a = state.months.filter((m) => m.cutPp > 0);
        return a.length ? round(a.reduce((s, m) => s + m.cutPp, 0) / a.length, 1) : 0;
      })(),
      stepDistribution: state.months.reduce((acc, m) => {
        acc[m.cutPp] = (acc[m.cutPp] || 0) + 1;
        return acc;
      }, {}),
      series: state.months,
      riskySumStatic: round(riskySum, 2),
      park,
    }),
  };
}

/* ---------------- O0 / O3: 선형 혼합 ---------------- */
function makeBlend({ id, cycleTargets, seasons, cycleMix = 0.2, c6 = true, capPct = null }) {
  const staticW = staticFor(id);
  const acct = BT.accounts[id];
  const roles = resolveRoles(acct).roles;
  const signals = SIGNALS[id];
  const risky = acct.keys.filter((k) => roles[k] === 'CORE' || roles[k] === 'CYCLE');
  const prevMonth = (mk) => monthAdd(mk, -1);
  const capOf = (mk) => {
    if (!c6) return 100;
    const s = signals.get(mk);
    return s ? s.cap : 100;
  };
  return (month, monthEnd) => {
    const sigMonth = monthEnd ? month : prevMonth(month);
    const season = seasons[month];
    const cyc = cycleTargets[season] || cycleTargets.summer || {};
    const cap = capOf(sigMonth);
    let cycAdj = { ...cyc };
    if (cap < 100) {
      const riskySum = risky.reduce((s, k) => s + (cycAdj[k] || 0), 0);
      if (riskySum > cap) {
        const scale = cap / riskySum;
        const freed = riskySum - cap;
        const def = acct.keys.filter((k) => !risky.includes(k) && (cycAdj[k] || 0) > 0);
        const defSum = def.reduce((s, k) => s + (cycAdj[k] || 0), 0);
        for (const k of risky) cycAdj[k] = (cycAdj[k] || 0) * scale;
        if (defSum > 0) for (const k of def) cycAdj[k] = (cycAdj[k] || 0) + (freed * (cycAdj[k] || 0)) / defSum;
        else cycAdj[PARK[id]] = (cycAdj[PARK[id]] || 0) + freed;
      }
    }
    const out = {};
    for (const k of acct.keys) out[k] = (1 - cycleMix) * (staticW[k] || 0) + cycleMix * (cycAdj[k] || 0);
    if (capPct != null) {
      const capped = enforceCycleCap(out, { roles, capPct });
      return capped.targets;
    }
    return out;
  };
}

/* =================================================================== *
 * 4. 위험대응 Static (α는 학습 구간에서만)
 * =================================================================== */
function riskMatchedMix(id, alpha) {
  const A = BT.accounts[id];
  const roles = resolveRoles(A).roles;
  const staticW = staticFor(id);
  const risky = A.keys.filter((k) => roles[k] === 'CORE' || roles[k] === 'CYCLE');
  const other = A.keys.filter((k) => roles[k] !== 'CORE' && roles[k] !== 'CYCLE');
  const riskySum = risky.reduce((s, k) => s + (staticW[k] || 0), 0);
  const otherSum = other.reduce((s, k) => s + (staticW[k] || 0), 0);
  const otherTarget = 100 - alpha * riskySum;
  const mix = {};
  for (const k of risky) mix[k] = alpha * (staticW[k] || 0);
  for (const k of other) mix[k] = otherSum > 0 ? (otherTarget * (staticW[k] || 0)) / otherSum : 0;
  return mix;
}
function pickAlpha(id, targetMdd) {
  if (id === 'kospi-isa') return { alpha: null, reason: '학습 구간 없음' };
  const grid = [];
  for (let a = 0.3; a <= 1.0001; a += 0.01) {
    const r = runStaticMix(id, riskMatchedMix(id, a), { start: TRAIN.start, end: TRAIN.end, capPct: CAP(id) });
    const h = r.headline;
    grid.push({ alpha: round(a, 2), cagr: round(h.twrAnnual, 2), mdd: round(h.mdd?.pct ?? null, 2), diff: round(Math.abs((h.mdd?.pct ?? 0) - targetMdd), 2) });
  }
  const best = grid.reduce((m, g) => (g.diff < m.diff || (g.diff === m.diff && g.alpha > m.alpha) ? g : m), grid[0]);
  return { alpha: best.alpha, targetMdd, matchedMdd: best.mdd, grid };
}

/* =================================================================== *
 * 5. 메인 평가
 * =================================================================== */
const out = {
  round: '33R P0',
  generatedAt: new Date().toISOString(),
  preregistration: {
    doc: 'docs/r33-preregistration.md',
    commit: '9c414cd',
    note: '규칙·단계표·합격기준·M 목록은 이 문서 커밋 이후 바꾸지 않았다.',
    stepsO1: O1_STEPS,
    inflationThresholds: T,
    nTrials: N_TRIALS,
    nBase: N_BASE,
    mTrials: M_TRIALS,
  },
  conditions: {
    data: `data/backtest.json (builtAt ${BT.meta?.builtAt || '?'}) · 월말 판정 → 다음 거래일 종가 체결 · 1%p 밴드`,
    period: { evaluation: OOS, train: TRAIN, label: '2016~2026 은 역사적 탐색·재검증(표본외 아님)' },
    accounts: { 'us-direct': 'DCA $1,000/월 · 10bp · 매도 실현차익 22%', 'us-isa': 'DCA 100만원/월 · 20bp · ISA 과세이연', 'kospi-isa': 'DCA 100만원/월 · 20bp · 참고(학습 구간 없음)' },
    cycleCap: { 'us-direct': 30, 'us-isa': 30, 'kospi-isa': 35 },
    c6: 'C6(필터) = 18R 사전 계산 신호(filters.accounts.*.months) · 역할은 resolveRoles 로 확정',
    staticMix: '계좌 4국면 배분표의 단순평균(계절 평균) 고정 비중',
    cycle: 'v26 통합 엔진 국면 + 31R 사전 고정 임계 2.11/2.27/3.00 + v26 후보 배분표 + C6(필터) ON',
    summaryScale: '전체 +0.25%p 를 20% 슬리브로 환산한 +1.25%p 는 선형 근사치(합격 기준 아님)',
    dsr: 'N = 125(29R 86 + 31R 39) + M 22 = 147 · V[SR] 은 31R 학습 trial 분산 0.0263 고정',
  },
  signalCheck: 'data/r33-signal-check.json',
  runs: {},
};

/* 5-1. 공통 실행 */
function evalAccount(id) {
  const cap = CAP(id);
  const A = BT.accounts[id];
  const rec = { id, period: OOS, runs: {}, monthly: {} };
  const seasonsCycle = id === 'kospi-isa' ? SEASONS.krCycle : SEASONS.cycle;
  const seasonsNoGate = id === 'kospi-isa' ? SEASONS.krCycleNoGate : SEASONS.cycleNoGate;
  const cycT = v26Targets(id);

  /* S0 */
  const s0 = runStaticMix(id, staticFor(id), { start: OOS.start, end: OOS.end, capPct: cap });
  rec.monthly.s0 = monthlyStats(s0.monthly).returns;
  rec.runs.S0 = summarizeRun(id, s0);

  /* L0 legacy-excel (1번 탭 현행, C6 OFF) */
  const l0 = runStrategy(id, null, { start: OOS.start, end: OOS.end, capPct: null });
  rec.runs.L0 = summarizeRun(id, l0);
  /* L0 는 계절표를 써야 하므로 seasons 를 넘긴 별도 실행으로 다시 계산 */
  const l0b = (() => {
    const acc = accountFor(id, A.targetsBySeason, 1, null);
    const config = { mode: 'dca', amount: A.currency === 'USD' ? 1000 : 1000000, start: OOS.start, end: OOS.end, bandPp: 1, withStarts: false };
    return runBacktest({ series: { dates: A.dates, prices: A.prices, seasons: LEGACY }, account: acc, indexKey: A.indexKey, config });
  })();
  rec.monthly.l0 = monthlyStats(l0b.monthly).returns;
  rec.runs.L0 = summarizeRun(id, l0b);

  /* E3 = Cycle 100% */
  const e3 = (() => {
    const ftBlend = makeBlend({ id, cycleTargets: cycT, seasons: seasonsCycle, cycleMix: 1, c6: true, capPct: cap });
    const r = runStrategy(id, ftBlend, { start: OOS.start, end: OOS.end, capPct: cap });
    return r;
  })();
  rec.monthly.cycle = monthlyStats(e3.monthly).returns;
  rec.runs.E3 = summarizeRun(id, e3);

  /* O0 = 0.8 S0 + 0.2 Cycle */
  const o0 = runStrategy(id, makeBlend({ id, cycleTargets: cycT, seasons: seasonsCycle, cycleMix: 0.2, c6: true, capPct: cap }), { start: OOS.start, end: OOS.end, capPct: cap });
  rec.monthly.o0 = monthlyStats(o0.monthly).returns;
  rec.runs.O0 = summarizeRun(id, o0);

  /* O1 = Static + C6 하방 오버레이 */
  const o1 = makeO1({ id });
  const o1r = runStrategy(id, (m, e) => o1.target(m, e), { start: OOS.start, end: OOS.end, capPct: cap });
  rec.monthly.o1 = monthlyStats(o1r.monthly).returns;
  rec.runs.O1 = summarizeRun(id, o1r, { extra: { overlay: o1.summary() } });

  /* O3 = 0.8 S0 + 0.2 CycleNG (물가 게이트 제거) */
  const o3 = runStrategy(id, makeBlend({ id, cycleTargets: cycT, seasons: seasonsNoGate, cycleMix: 0.2, c6: true, capPct: cap }), { start: OOS.start, end: OOS.end, capPct: cap });
  rec.monthly.o3 = monthlyStats(o3.monthly).returns;
  rec.runs.O3 = summarizeRun(id, o3);

  /* O4 = O1 with C6 OFF → S0 와 같아야 한다(정합성) */
  const o1off = makeO1({ id, maxCutPp: 0 });
  const o4 = runStrategy(id, (m, e) => o1off.target(m, e), { start: OOS.start, end: OOS.end, capPct: cap });
  rec.runs.O4 = summarizeRun(id, o4);
  rec.integrity = {
    o4EqualsS0: o4.headline.value === s0.headline.value && Math.abs((o4.headline.twrAnnual ?? 0) - (s0.headline.twrAnnual ?? 0)) < 1e-9,
    o4Value: Math.round(o4.headline.value),
    s0Value: Math.round(s0.headline.value),
  };

  /* 민감도 0.9/0.1 */
  const o0s = runStrategy(id, makeBlend({ id, cycleTargets: cycT, seasons: seasonsCycle, cycleMix: 0.1, c6: true, capPct: cap }), { start: OOS.start, end: OOS.end, capPct: cap });
  rec.runs['O0_sens9/1'] = summarizeRun(id, o0s);
  const o1s = makeO1({ id, maxCutPp: 10 });
  const o1sr = runStrategy(id, (m, e) => o1s.target(m, e), { start: OOS.start, end: OOS.end, capPct: cap });
  rec.runs['O1_sens-10'] = summarizeRun(id, o1sr, { extra: { overlay: o1s.summary() } });

  /* 비용 2배 */
  for (const key of ['O1', 'O0', 'S0']) {
    const builder = {
      O1: () => {
        const o = makeO1({ id });
        return runStrategy(id, (m, e) => o.target(m, e), { start: OOS.start, end: OOS.end, capPct: cap, costX: 2 });
      },
      O0: () => runStrategy(id, makeBlend({ id, cycleTargets: cycT, seasons: seasonsCycle, cycleMix: 0.2, c6: true, capPct: cap }), { start: OOS.start, end: OOS.end, capPct: cap, costX: 2 }),
      S0: () => runStaticMix(id, staticFor(id), { start: OOS.start, end: OOS.end, capPct: cap, costX: 2 }),
    }[key];
    rec.runs[`${key}_cost2`] = summarizeRun(id, builder(), { costX: 2 });
  }

  rec.seasonDiff = (() => {
    let n = 0;
    let tot = 0;
    for (const [m, s] of Object.entries(seasonsCycle)) {
      if (m < '2016-01' || m > '2026-12') continue;
      const s2 = seasonsNoGate[m];
      if (!s || !s2) continue;
      tot += 1;
      if (s !== s2) n += 1;
    }
    return { gateVsNoGate: { changedMonths: n, comparedMonths: tot, changedPct: tot ? round((n / tot) * 100, 1) : null } };
  })();

  return rec;
}

/* 5-2. 학습 구간 O1 (α 선택용) */
function trainO1Mdd(id) {
  const o = makeO1({ id });
  const r = runStrategy(id, (m, e) => o.target(m, e), { start: TRAIN.start, end: TRAIN.end, capPct: CAP(id) });
  return { mdd: round(r.headline.mdd?.pct ?? null, 2), cagr: round(r.headline.twrAnnual, 2) };
}

const dsrTrialSd = 0.0263; // 31R 학습 trial 20개 월 Sharpe 분산
const results = {};
for (const id of ACCOUNTS) {
  const rec = evalAccount(id);
  /* α·판정은 미국 두 계좌만(한국은 학습 구간 없음) */
  if (id !== 'kospi-isa') {
    const train = trainO1Mdd(id);
    const pick = pickAlpha(id, train.mdd);
    const sr = runStaticMix(id, riskMatchedMix(id, pick.alpha), { start: OOS.start, end: OOS.end, capPct: CAP(id) });
    const sr2 = runStaticMix(id, riskMatchedMix(id, pick.alpha), { start: OOS.start, end: OOS.end, capPct: CAP(id), costX: 2 });
    const srRec = summarizeRun(id, sr);
    const srRec2 = summarizeRun(id, sr2, { costX: 2 });
    rec.runs.SR = srRec;
    rec.runs.SR_cost2 = srRec2;
    rec.alpha = { ...pick, grid: undefined, train, chosenOn: 'train MDD 일치(O1 학습 MDD)' };

    for (const key of ['O1', 'O0']) {
      const cand = rec.runs[key];
      const cand2 = rec.runs[`${key}_cost2`];
      const st = cand.monthlyStats;
      const dsr = deflatedSharpe(st.srMonthly, st.n, st.skew, st.kurt, dsrTrialSd, N_TRIALS);
      rec[`dsr_${key}`] = dsr;
      rec[`checks_${key}`] = [
        { id: 'C1', label: '|MDD| ≤ 35.0%', value: cand.mdd, pass: cand.mdd != null && cand.mdd >= -35.0 },
        { id: 'C2', label: 'CAGR ≥ SR +0.25%p', value: round(cand.cagr - srRec.cagr, 2), pass: cand.cagr - srRec.cagr >= 0.25 },
        { id: 'C3', label: 'Calmar ≥ SR', value: round(cand.calmar - srRec.calmar, 3), pass: cand.calmar >= srRec.calmar },
        { id: 'C4', label: 'DSR ≥ 0.95', value: dsr.dsr, pass: dsr.dsr != null && dsr.dsr >= 0.95 },
        { id: 'C5', label: '비용 2배 CAGR ≥ SR(2배)', value: round(cand2.cagr - srRec2.cagr, 2), pass: cand2.cagr >= srRec2.cagr },
        { id: 'C6(기준)', label: '최악 롤링 3년 ≥ SR −1.0%p', value: round(cand.worst3y - srRec.worst3y, 1), pass: cand.worst3y >= srRec.worst3y - 1.0 },
      ];
    }
    const o1c = rec.checks_O1;
    rec.verdict_O1 = {
      status: o1c.every((c) => c.pass) ? '통과' : '불합격',
      failed: o1c.filter((c) => !c.pass).map((c) => c.id),
      note: id === 'us-direct' ? '1차 가설 · P0 판정 대상' : '진단(별도 트랙) — 승격 판정 아님',
    };
    const o0c = rec.checks_O0;
    rec.verdict_O0 = { status: o0c.every((c) => c.pass) ? '통과' : '불합격', failed: o0c.filter((c) => !c.pass).map((c) => c.id), note: '대조군 — 승격 후보 아님' };

    /* 사후 위험일치(진단) */
    const o1mdd = rec.runs.O1.mdd;
    const grid = [];
    for (let a = 0.2; a <= 1.0001; a += 0.02) {
      const r = runStaticMix(id, riskMatchedMix(id, a), { start: OOS.start, end: OOS.end, capPct: CAP(id) });
      grid.push({ alpha: round(a, 2), cagr: round(r.headline.twrAnnual, 2), mdd: round(r.headline.mdd.pct, 2), diff: round(Math.abs(r.headline.mdd.pct - o1mdd), 2) });
    }
    const best = grid.reduce((m, g) => (g.diff < m.diff ? g : m), grid[0]);
    rec.postHoc = { alpha: best.alpha, cagr: best.cagr, mdd: best.mdd, timingEffectPp: round(rec.runs.O1.cagr - best.cagr, 2), note: '진단용 — 표본외 정보를 쓰므로 판정 미사용' };
  } else {
    rec.verdict_O1 = { status: '판정보류', failed: [], note: '학습 구간 없음 — 참고 수치만(P1 과제)' };
  }
  /* 31R US-ISA 6/6 통과의 재현 확인(판정 아님·출처 특정용): 31R 이 쓴 α=0.80 위험대응 Static 과 E3 를 같은 기준으로 본다. */
  if (id === 'us-isa') {
    const sr80 = runStaticMix(id, riskMatchedMix(id, 0.8), { start: OOS.start, end: OOS.end, capPct: CAP(id) });
    const sr80rec = summarizeRun(id, sr80);
    const e3 = rec.runs.E3;
    const st = rec.runs.O0.monthlyStats; /* DSR 은 별도 계산 */
    const e3st = (() => {
      /* E3 의 월수익 통계를 다시 계산하지 않고, DSR 은 O0/E3 별도 계산이 필요하므로 여기서 재실행 없이 생략 */
      return null;
    })();
    rec.reproduce31R = {
      note: '31R US-ISA 6/6 통과 재현 확인(승격 논의 아님). 31R 은 α=0.80 위험대응 Static 을 비교군으로 썼다.',
      alpha31R: 0.8,
      riskMatchedStatic: sr80rec,
      candidateE3: e3,
      checks: [
        { id: 'C1', value: e3.mdd, pass: e3.mdd >= -35 },
        { id: 'C2', value: round(e3.cagr - sr80rec.cagr, 2), pass: e3.cagr - sr80rec.cagr >= 0.25 },
        { id: 'C3', value: round(e3.calmar - sr80rec.calmar, 3), pass: e3.calmar >= sr80rec.calmar },
        { id: 'C6(기준)', value: round(e3.worst3y - sr80rec.worst3y, 1), pass: e3.worst3y >= sr80rec.worst3y - 1.0 },
      ],
    };
  }
  results[id] = rec;
}
out.results = results;

/** S0 위험자산 바스켓의 월수익률(사전 등록 하방 포착률 계산용, 비중은 Static 위험자산 정규화) */
function riskyBasketMonthly(id) {
  const A = BT.accounts[id];
  const roles = resolveRoles(A).roles;
  const risky = A.keys.filter((k) => roles[k] === 'CORE' || roles[k] === 'CYCLE');
  const sw = staticFor(id);
  const sum = risky.reduce((s, k) => s + (sw[k] || 0), 0);
  const w = Object.fromEntries(risky.map((k) => [k, (sw[k] || 0) / sum]));
  const monthEnd = new Map();
  A.dates.forEach((d, i) => monthEnd.set(d.slice(0, 7), i));
  const months = [...monthEnd.keys()].sort();
  const ret = {};
  for (let i = 1; i < months.length; i += 1) {
    const i0 = monthEnd.get(months[i - 1]);
    const i1 = monthEnd.get(months[i]);
    let r = 0;
    let ok = true;
    for (const k of risky) {
      const p0 = A.prices[k]?.[i0];
      const p1 = A.prices[k]?.[i1];
      if (!(p0 > 0 && p1 > 0)) {
        ok = false;
        break;
      }
      r += w[k] * (p1 / p0 - 1);
    }
    if (ok) ret[months[i]] = r;
  }
  return { ret, risky, weights: w };
}

/* 5-3. 진단 지표(판정 미사용) */
function diagnostics(id) {
  const rec = results[id];
  const s0 = rec.monthly.s0;
  const cyc = rec.monthly.cycle;
  const o1 = rec.monthly.o1;
  const n = Math.min(s0?.length || 0, cyc?.length || 0);
  const diff = [];
  for (let i = 0; i < n; i += 1) diff.push(cyc[i] - s0[i]);
  const mean = diff.length ? diff.reduce((a, b) => a + b, 0) / diff.length : null;
  const sd = diff.length > 1 ? Math.sqrt(diff.reduce((s, x) => s + (x - mean) ** 2, 0) / (diff.length - 1)) : null;
  /* 하방 포착률: C6 축소 발동 달의 다음 달 Static 위험 바스켓(≈S0) 수익률이 음이었던 비율 */
  const o1run = rec.runs.O1;
  const triggerMonths = [];
  return {
    tiltSleeve: {
      excessAnnualPp: mean == null ? null : round(mean * 12 * 100, 2),
      trackingErrorAnnualPp: sd == null ? null : round(sd * Math.sqrt(12) * 100, 2),
      note: '사이클 슬리브(Cycle=E3) 월수익 − Static 월수익, 연율화 · O0 가중 20% 로 환산하면 ×0.2',
    },
    overlay: {
      ...(o1run.overlay || {}),
      pureEffectPp: round(o1run.cagr - rec.runs.S0.cagr, 2),
    },
    downsideCapture: (() => {
      const m = Math.min(s0?.length || 0, o1?.length || 0);
      const down = [];
      for (let i = 0; i < m; i += 1) if (s0[i] < 0) down.push([o1[i], s0[i]]);
      const up = [];
      for (let i = 0; i < m; i += 1) if (s0[i] > 0) up.push([o1[i], s0[i]]);
      const avg = (arr, k) => (arr.length ? arr.reduce((s, x) => s + x[k], 0) / arr.length : null);
      return {
        downMonths: down.length,
        downCapture: avg(down, 1) ? round((avg(down, 0) / avg(down, 1)) * 100, 1) : null,
        upMonths: up.length,
        upCapture: avg(up, 1) ? round((avg(up, 0) / avg(up, 1)) * 100, 1) : null,
      };
    })(),
    cutHitRate: (() => {
      const { ret } = riskyBasketMonthly(id);
      const series = rec.runs.O1.overlay?.series || [];
      const cut = series.filter((m) => m.cutPp > 0);
      const pairs = cut
        .map((m) => {
          const next = monthAdd(m.month, 1);
          return ret[next] == null ? null : { month: m.month, next: ret[next], cutPp: m.cutPp };
        })
        .filter(Boolean);
      const allVals = Object.entries(ret).filter(([m]) => m >= '2016-01' && m <= '2026-12').map(([, v]) => v);
      const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
      const down = pairs.filter((p) => p.next < 0);
      return {
        cutMonths: pairs.length,
        negativeNextMonth: down.length,
        hitRate: pairs.length ? round((down.length / pairs.length) * 100, 1) : null,
        avgNextMonthReturnPct: avg(pairs.map((p) => p.next)) == null ? null : round(avg(pairs.map((p) => p.next)) * 100, 2),
        avgNextMonthWhenHitPct: down.length ? round(avg(down.map((p) => p.next)) * 100, 2) : null,
        avgAllMonthsReturnPct: round(avg(allVals) * 100, 2),
        note: '축소가 켜져 있던 달의 다음 달 S0 위험자산 바스켓 수익률이 음이었던 비율(사전 등록 정의). 발동이 늦으면 하방을 피하지 못한다.',
      };
    })(),
    note: '진단 지표 — 공식 판정은 전체 포트폴리오 C1~C6 (32R D항)',
  };
}
out.diagnostics = Object.fromEntries(ACCOUNTS.map((id) => [id, diagnostics(id)]));

/* =================================================================== *
 * 6. US-ISA 분해 진단 (승격 아님·토글 순서 고정)
 * =================================================================== */
function isaDecomposition() {
  const id = 'us-isa';
  const A = BT.accounts[id];
  const cap = CAP(id);
  const cycT = v26Targets(id);
  const seasons = SEASONS.cycle;
  const out2 = { note: '승격 판정 아님 — 31R 6/6 통과의 출처 특정용 진단. 토글 순서 고정(달러 → 원화 → 적립식 → 프록시 추적손실)', steps: {} };

  /* 환율 제거한 달러 가격: us-isa 가격은 원화 환산(환헤지 상품은 환효과 0)이므로 fx 로 나눠 되돌린다 */
  const usdPrices = {};
  for (const k of A.keys) {
    const p = A.prices[k] || [];
    usdPrices[k] = p.map((v, i) => (v == null ? null : A.fx && A.fx[i] ? round(v / A.fx[i], 6) : v));
  }

  const runOne = ({ label, mode, amount, prices, costX = 1, dragBps = 0 }) => {
    const blend = makeBlend({ id, cycleTargets: cycT, seasons, cycleMix: 0.2, c6: true, capPct: cap });
    const o1 = makeO1({ id });
    const r = (fn) => {
      const acc = accountFor(id, A.targetsBySeason, costX, cap);
      if (dragBps) acc.costBps += dragBps;
      const config = {
        mode,
        amount,
        start: OOS.start,
        end: OOS.end,
        bandPp: 1,
        withStarts: false,
        cycleCapPct: cap,
        targetsTransform: ({ month, monthEnd }) => fn(month, monthEnd),
      };
      return runBacktest({ series: { dates: A.dates, prices: prices || A.prices, seasons: {} }, account: acc, indexKey: A.indexKey, config });
    };
    const s0 = runStaticMix(id, staticFor(id), { mode, amount, start: OOS.start, end: OOS.end, capPct: cap });
    const o0 = r((m, e) => blend(m, e));
    const o1r = r((m, e) => o1.target(m, e));
    /* E3(31R 판정 대상) 도 같은 토글에 넣어 '6/6 통과가 어디서 나왔는지'를 귀속한다.
       E3 는 이미 125 안에 계상된 구성이라 이 재현은 새 시험이 아니다(사전 등록 §5). */
    const e3 = r((m, e) => makeBlend({ id, cycleTargets: cycT, seasons, cycleMix: 1, c6: true, capPct: cap })(m, e));
    out2.steps[label] = {
      mode,
      amount,
      prices: prices ? 'USD(환율 제거)' : 'KRW(원화 환산)',
      dragBps,
      S0: summarizeRun(id, s0),
      O0: summarizeRun(id, o0),
      O1: summarizeRun(id, o1r),
      E3: summarizeRun(id, e3),
    };
  };

  /* account 의 amount 는 통화 단위 그대로다. 거치식은 원화 1,000만원 / 달러 100만 달러로 고정한다
     (CAGR·MDD 같은 비율 지표는 납입 규모에 대해 불변 — 절대 금액은 표시용). */
  const lumpAmountKrw = 10000000;
  const lumpAmountUsd = 1000000;
  /* 1단계 — 거치식 + 달러 원수익률 */
  runOne({ label: '1a_lump_usd', mode: 'lump', amount: lumpAmountUsd, prices: usdPrices });
  /* 1단계 b — 거치식 + 원화 환산 */
  runOne({ label: '1b_lump_krw', mode: 'lump', amount: lumpAmountKrw });
  /* 2단계 — 적립식(월 100만원, 연 2,000만원 한도는 계좌 annualCap) */
  runOne({ label: '2a_dca_krw', mode: 'dca', amount: 1000000 });
  /* 2단계 b — 프록시 비용·추적손실 연 0.30%p 추가(거래비용 30bp 추가로 근사) */
  runOne({ label: '2b_dca_krw_drag', mode: 'dca', amount: 1000000, dragBps: 30 });

  const s = out2.steps;
  const at = (a, b, key) => round(s[a][key].cagr - s[b][key].cagr, 2);
  const mddAt = (a, b, key) => round(s[a][key].mdd - s[b][key].mdd, 2);
  out2.attribution = {
    fxEffectPp: { O1: at('1a_lump_usd', '1b_lump_krw', 'O1'), O0: at('1a_lump_usd', '1b_lump_krw', 'O0'), E3: at('1a_lump_usd', '1b_lump_krw', 'E3') },
    fxEffectMddPp: { O1: mddAt('1a_lump_usd', '1b_lump_krw', 'O1'), O0: mddAt('1a_lump_usd', '1b_lump_krw', 'O0'), E3: mddAt('1a_lump_usd', '1b_lump_krw', 'E3') },
    dcaVsLumpPp: { O1: at('1b_lump_krw', '2a_dca_krw', 'O1'), O0: at('1b_lump_krw', '2a_dca_krw', 'O0'), E3: at('1b_lump_krw', '2a_dca_krw', 'E3') },
    proxyDragPp: { O1: at('2a_dca_krw', '2b_dca_krw_drag', 'O1'), O0: at('2a_dca_krw', '2b_dca_krw_drag', 'O0'), E3: at('2a_dca_krw', '2b_dca_krw_drag', 'E3') },
    note: '각 값은 CAGR 차이(%p). fxEffect = 달러 − 원화, dcaVsLump = 거치식 − 적립식, proxyDrag = 추가 비용 전 − 후. 양수 = 앞 단계가 더 높음',
  };
  out2.lumpAmount = { krw: lumpAmountKrw, usd: lumpAmountUsd };
  return out2;
}
out.isaDecomposition = isaDecomposition();

/* =================================================================== *
 * 7. 저장 + 콘솔 요약
 * =================================================================== */
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));

const line = (r) => `CAGR ${p2(r.cagr)} · MDD ${p2(r.mdd)} · Calmar ${r.calmar} · Sharpe ${r.sharpe} · 최악3y ${p2(r.worst3y)} · 회전 ${r.turnover}%`;
for (const id of ACCOUNTS) {
  const rec = results[id];
  console.log(`\n■ ${id} (${OOS.start}~${OOS.end})`);
  for (const k of ['S0', 'O1', 'O0', 'E3', 'O3', 'L0', 'SR'].filter((x) => rec.runs[x])) console.log(`  ${k.padEnd(4)} ${line(rec.runs[k])}`);
  console.log(`  O4 정합성(S0와 동일해야): ${rec.integrity.o4EqualsS0 ? 'OK' : '불일치!'} (${rec.integrity.o4Value} vs ${rec.integrity.s0Value})`);
  if (rec.checks_O1) {
    console.log(`  O1 판정: ${JSON.stringify(rec.verdict_O1)} · DSR ${rec.dsr_O1?.dsr} (SR* ${rec.dsr_O1?.srStar}, N=${rec.dsr_O1?.nTrials})`);
    console.log(`  O0 판정(대조군): ${JSON.stringify(rec.verdict_O0)} · DSR ${rec.dsr_O0?.dsr}`);
  }
  const d = out.diagnostics[id];
  console.log(`  진단: 슬리브 초과 ${d.tiltSleeve.excessAnnualPp}%p/년 · 추적오차 ${d.tiltSleeve.trackingErrorAnnualPp}%p · 오버레이 순수 ${d.overlay.pureEffectPp}%p · 발동 ${d.overlay.cutMonths}개월(최대 −${d.overlay.maxCutPp}%p) · 하방포착 ${d.downsideCapture.downCapture}%`);
}
console.log('\n[ISA 분해]', JSON.stringify(out.isaDecomposition.attribution));
for (const [k, v] of Object.entries(out.isaDecomposition.steps)) console.log(`  ${k}: O1 ${p2(v.O1.cagr)}% / ${p2(v.O1.mdd)}% · O0 ${p2(v.O0.cagr)}% · S0 ${p2(v.S0.cagr)}%`);
console.log(`\n→ ${path.relative(ROOT, OUT)}`);
