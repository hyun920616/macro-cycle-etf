#!/usr/bin/env node
/**
 * tools/r31_p0_backtest.mjs — 31라운드 P0 백테스트 검증 (30R 합의 H항 P0-②~⑤)
 *
 * 이 스크립트가 하는 일
 *  - docs/r31-preregistration.md 에서 **먼저 고정한** 목적함수·합격기준·임계(2.11/2.27/3.00)·
 *    실험군 39건·N=125·발표시차·α 선택 규칙을 그대로 실행한다. 결과를 보고 규칙을 바꾸지 않는다.
 *  - V0·V1·V2(+사전 고정 임계 2종) × C6 ON/OFF × 계좌 3종, Static Mix·위험수준 대응 Static,
 *    한국 환율 0/5/10%, 표본외 1회 평가, 롤링 시작연도·워크포워드, 비용 2배·세후·최악 3/5년·수중기간.
 *  - CAGR·TWR·IRR 계산 정합성을 별도로 검산해 trace 를 남긴다(P0-②).
 *  - 실전 엔진·비중은 건드리지 않는다(읽기 전용 계산).
 *
 * 실행
 *   node tools/r31_p0_backtest.mjs                 # 전체(b→c→d→merge) → data/r31-p0.json
 *   node tools/r31_p0_backtest.mjs --phase=b       # 단계별 실행(부분 결과 캐시)
 *   node tools/r31_p0_backtest.mjs --md            # 요약 표를 markdown 으로도 출력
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
import { staticMix } from '../engine/portfolio.js';
import { makeFilterTransform } from '../engine/filters.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, 'tools', '.cache', 'cycle');
const OUT = path.join(ROOT, 'data', 'r31-p0.json');
const PREREG = path.join(ROOT, 'data', 'r31-prereg-thresholds.json');

const BT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'backtest.json'), 'utf8'));
const CONF = JSON.parse(fs.readFileSync(PREREG, 'utf8'));
const T = CONF.chosen; // { inflationLevelFloor, inflationLevelWarn, inflationLevelSticky }
const N_TRIALS = 125;
const ACCOUNTS = ['us-direct', 'us-isa', 'kospi-isa'];

const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const p2 = (x) => (x == null ? '—' : (x >= 0 ? '+' : '') + round(x, 2));
const pad = (s, n) => String(s).padEnd(n, ' ');

/* =================================================================== *
 * 0. 원자료
 * =================================================================== */
function readFred(id) {
  const f = path.join(CACHE, `fred_${id}.csv`);
  if (!fs.existsSync(f)) throw new Error(`FRED 캐시 없음: ${id}`);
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
/** 발표 시차 적용: 값 month M 을 month M+lag 로 밀어 '그때 알 수 있던 값'만 쓰게 한다. */
function lagMap(map, lagMonths) {
  if (!lagMonths) return map;
  const out = new Map();
  for (const [k, v] of map) out.set(monthAdd(k, lagMonths), v);
  return out;
}

const FRED_RAW = {
  cfnai: monthlyLast(readFred('CFNAIMA3')),
  claims: monthlyAvg(readFred('IC4WSA')),
  coreCpi: monthlyLast(readFred('CPILFESL')),
  corePce: monthlyLast(readFred('PCEPILFE')),
  dfii5: monthlyAvg(readFred('DFII5')),
  dff: monthlyAvg(readFred('DFF')),
  nfci: monthlyAvg(readFred('NFCI')),
  t10y3m: monthlyAvg(readFred('T10Y3M')),
  t5yifr: monthlyAvg(readFred('T5YIFR')),
  dgs2: monthlyAvg(readFred('DGS2')),
  usdkrw: monthlyLast(readFred('DEXKOUS')),
};
/** 사전 고정 발표 시차(개월) — docs/r31-preregistration.md §7 */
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

/* =================================================================== *
 * 1. 미국 v26 시계열 (임계·피벗·시차를 손잡이로)
 * =================================================================== */
function usSeries({ levelGate = true, pivot = 'v26', pivotMonths = 6, spikeRatio = 1.15, level = {}, lag = true } = {}) {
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
    if (pivot === 'v26') {
      if (cur != null && cur >= 0 && prev != null && prev < 0) countdown = pivotMonths;
      else if (cur != null && cur < 0) countdown = 0;
      else if (countdown > 0) countdown -= 1;
    }
    const win = claims.slice(Math.max(0, i - 11), i + 1).filter((v) => v != null && v > 0);
    const low = win.length >= 6 ? Math.min(...win) : null;
    const spiked = claims[i] != null && low != null && claims[i] >= low * spikeRatio;
    let pivotV26 = false;
    if (pivot === 'v26') pivotV26 = countdown > 0 && spiked;
    else if (pivot === 'v25') pivotV26 = Boolean(row.pivot);

    const cpiYoY = cpi[i] != null && backValue(cpi, i, 12) > 0 ? (cpi[i] / backValue(cpi, i, 12) - 1) * 100 : null;
    const pceYoY = pce[i] != null && backValue(pce, i, 12) > 0 ? (pce[i] / backValue(pce, i, 12) - 1) * 100 : null;
    const ys = [cpiYoY, pceYoY].filter((v) => v != null);
    const coreYoy = ys.length ? round(ys.reduce((a, b) => a + b, 0) / ys.length, 2) : row.parts?.coreYoy ?? null;
    return { ...row, pivotV26, parts: { ...row.parts, coreYoy, countdown, spiked } };
  });

  const params = {
    ...CYCLE_PARAMS_V26,
    ...(levelGate ? {} : { inflationLevelFloor: -99, inflationLevelWarn: -99, inflationLevelSticky: 1e9 }),
    ...level,
  };
  const rows = confirmSeasons(classifySidesV26(enriched, params));
  return { rows, params, inputs };
}

/* 한국 v26 G_kr 조립(환율 가중·수출규칙 조절) */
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
  longRate: new Map(readFred('IRLTLT01KRM156N').map((r) => [monthOf(r.d), r.v])),
  usdkrw: FRED_RAW.usdkrw,
  corp3: ecosMonthly('ecos_817Y002_010300000_monthly_2006.json'),
  gov3: ecosMonthly('ecos_817Y002_010200000_monthly_2006.json'),
};
const krCredit = new Map();
for (const [k, v] of KR_SRC.corp3) {
  const g = KR_SRC.gov3.get(k);
  if (typeof v === 'number' && typeof g === 'number') krCredit.set(k, round(v - g, 3));
}

function krSeries({ usG = null, fxWeight = 0.0, exportsMode = 'winsor', levelGate = true, level = {} } = {}) {
  const months = KR_MONTHS;
  const leading = alignSeries(months, KR_SRC.leading);
  const exportsV = alignSeries(months, KR_SRC.exports);
  const core = alignSeries(months, KR_SRC.coreCpi);
  const base = alignSeries(months, KR_SRC.baseRate);
  const usdkrw = alignSeries(months, KR_SRC.usdkrw);
  const usGArr = usG ? alignSeries(months, usG) : months.map(() => null);
  const spread = alignSeries(months, krCredit);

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

  const fxImp = months.map((_, i) => {
    const a = backValue(usdkrw, i, 3);
    const b = usdkrw[i];
    if (a == null || b == null || a <= 0 || b <= 0) return null;
    return -(Math.log(b) - Math.log(a)) * 100;
  });
  const fxZ = rollingZ(fxImp, { window: CYCLE_PARAMS.zWindow, min: CYCLE_PARAMS.zMin, clipTo: CYCLE_PARAMS.zClip });

  const wFx = fxWeight;
  const rest = 1 - wFx;
  const base3 = { usGrowth: 0.35, leadMom3: 0.35, exportsWin: 0.15 };
  const scale = rest / (base3.usGrowth + base3.leadMom3 + base3.exportsWin);
  const W = { usGrowth: base3.usGrowth * scale, leadMom3: base3.leadMom3 * scale, exportsWin: base3.exportsWin * scale, fxStability: wFx };

  const raw = months.map((m, i) => {
    let expUse = expZ[i];
    if (exportsMode === 'exclude40' && expWin[i] != null && Math.abs(expWin[i]) > 40) expUse = null;
    const parts = [];
    if (usGArr[i] != null) parts.push([usGArr[i], W.usGrowth]);
    if (leadZ[i] != null) parts.push([leadZ[i], W.leadMom3]);
    if (expUse != null) parts.push([expUse, W.exportsWin]);
    if (fxZ[i] != null) parts.push([fxZ[i], W.fxStability]);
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
    return {
      m,
      g,
      i: infl,
      r: null,
      nfci: null,
      pivot: false,
      pivotV26: false,
      krCreditSpread: spread[i] == null ? null : round(spread[i], 2),
      parts: {
        usG: usGArr[i] == null ? null : round(usGArr[i], 3),
        leadMomZ: leadZ[i] == null ? null : round(leadZ[i], 3),
        expZ: expUse == null ? null : round(expUse, 3),
        fxZ: fxZ[i] == null ? null : round(fxZ[i], 3),
        coreYoy,
        realPolicy,
        weightCoverage: round(wSum, 2),
      },
    };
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
  return { rows: confirmSeasons(classifySidesV26(raw, params)), weights: W, params };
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
 * 2. 계좌·실행 래퍼
 * =================================================================== */
function accountFor(id, targetsBySeason, costX = 1, cycleCapPct) {
  const A = BT.accounts[id];
  const acc = {
    keys: A.keys,
    roles: Array.isArray(A.roles) ? Object.fromEntries(A.keys.map((k, i) => [k, A.roles[i]])) : A.roles || {},
    targetsBySeason,
    costBps: A.costBps * costX,
    taxRate: A.taxRate,
    lotSize: A.lotSize,
    annualCap: A.annualCap,
    currency: A.currency,
    id,
    limits: cycleCapPct == null ? undefined : { cycleCap: cycleCapPct },
  };
  return acc;
}

function monthlyStats(monthly) {
  const rets = [];
  for (let i = 1; i < monthly.length; i += 1) {
    const a = monthly[i - 1].unitValue;
    if (a > 0) rets.push(monthly[i].unitValue / a - 1);
  }
  if (rets.length < 3) return { n: rets.length, mean: null, sd: null, srMonthly: null, skew: null, kurt: null };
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
  };
}

/** 최악 롤링 n개월 TWR·최장 수중 기간(개월) */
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
  let startUnder = null;
  let longest = { months: 0, from: null, to: null };
  let current = { months: 0, from: null, to: null };
  for (const m of monthly) {
    const v = m.unitValue;
    if (v >= peak) {
      peak = v;
      peakAt = m.date;
      if (startUnder) {
        longest = current.months > longest.months ? { ...current } : longest;
        startUnder = null;
      }
      current = { months: 0, from: null, to: null };
    } else {
      if (!startUnder) {
        startUnder = m.date;
        current = { months: 0, from: m.date, to: m.date };
      }
      current.months += 1;
      current.to = m.date;
      if (current.months > longest.months) longest = { ...current };
    }
  }
  return { longestUnderwaterMonths: longest.months, from: longest.from, to: longest.to, lastPeak: peakAt };
}

function runOnce(id, seasons, { c6 = false, costX = 1, mode = 'dca', amount = null, start = null, end = null, targets = null, cycleCapPct = null } = {}) {
  const A = BT.accounts[id];
  const acc = accountFor(id, targets || A.targetsBySeason, costX, cycleCapPct);
  const unit = A.currency === 'USD' ? 1 : 10000;
  const amt = amount == null ? (A.currency === 'USD' ? 1000 : 100) * unit : amount;
  const config = {
    mode,
    amount: amt,
    start: start || `${A.start.slice(0, 4)}-01-01`,
    end: end || A.end,
    bandPp: 1,
    pause: { enabled: false, triggerDrawdownPct: 15, durationMonths: 12 },
    withStarts: false,
    cycleCapPct,
  };
  /* C6 — 계좌 roles 를 넣어야 필터가 실제로 작동한다(앱 화면 경로는 roles 를 넘기지 않아 no-op). */
  let ft = null;
  if (c6) {
    const sig = BT.filters?.accounts?.[id]?.months || null;
    if (sig) {
      ft = makeFilterTransform({ account: acc, signals: sig, seasons, c6: true, c7: false, c8: false });
      config.targetsTransform = ft.transform;
    }
  }
  const res = runBacktest({ series: { dates: A.dates, prices: A.prices, seasons }, account: acc, indexKey: A.indexKey, config });
  const h = res.headline;
  const afterTax = id === 'us-direct' ? h.value - 0.22 * Math.max(0, h.value - h.contributed) : h.value;
  const meanValue = res.monthly.reduce((s, m) => s + (m.value || 0), 0) / Math.max(1, res.monthly.length);
  const st = monthlyStats(res.monthly);
  const uw = underwater(res.monthly);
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
    ...uw,
    monthlyStats: st,
    cycleCap: res.meta.cycleCap,
    c6Months: ft ? ft.decisions.filter((d) => d.cap < 100).length : 0,
    costBps: acc.costBps,
  };
}

/* 정적 혼합 — seasons 무시(fixedTargets) */
function runStatic(id, { costX = 1, mode = 'dca', amount = null, start = null, end = null, mix = null, cycleCapPct = null } = {}) {
  const A = BT.accounts[id];
  const acc = accountFor(id, A.targetsBySeason, costX, cycleCapPct);
  const unit = A.currency === 'USD' ? 1 : 10000;
  const amt = amount == null ? (A.currency === 'USD' ? 1000 : 100) * unit : amount;
  const res = runBacktest({
    series: { dates: A.dates, prices: A.prices, seasons: {} },
    account: acc,
    indexKey: A.indexKey,
    config: {
      mode,
      amount: amt,
      start: start || `${A.start.slice(0, 4)}-01-01`,
      end: end || A.end,
      bandPp: 1,
      withStarts: false,
      fixedTargets: mix || staticMix(A.targetsBySeason),
      cycleCapPct,
    },
  });
  const h = res.headline;
  const meanValue = res.monthly.reduce((s, m) => s + (m.value || 0), 0) / Math.max(1, res.monthly.length);
  return {
    account: id,
    years: round(res.meta.years, 2),
    window: { start: res.meta.start, end: res.meta.end },
    contributed: Math.round(h.contributed),
    value: Math.round(h.value),
    afterTax: Math.round(id === 'us-direct' ? h.value - 0.22 * Math.max(0, h.value - h.contributed) : h.value),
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
    monthlyStats: monthlyStats(res.monthly),
    cycleCap: res.meta.cycleCap,
  };
}

/* =================================================================== *
 * 3. 엔진 정의(사전 고정 실험군 5종)
 * =================================================================== */
const LEGACY = BT.macro.seasons;
const buildCache = new Map();
function usSeasons(name, lag = true) {
  const key = `${name}|lag=${lag}`;
  if (buildCache.has(key)) return buildCache.get(key);
  let s;
  if (name === 'E1') s = seasonalMap(usSeries({ lag, level: {} }).rows); // v26 현행 임계 2.0/2.2/3.0
  else if (name === 'E2') s = seasonalMap(usSeries({ lag, level: {}, pivot: 'v25' }).rows);
  else if (name === 'E3') s = seasonalMap(usSeries({ lag, level: T }).rows);
  else if (name === 'E4') s = seasonalMap(usSeries({ lag, level: T, pivot: 'v25' }).rows);
  else if (name === 'E3rev') s = seasonalMap(usSeries({ lag, level: { inflationLevelFloor: 2.12, inflationLevelWarn: 2.24, inflationLevelSticky: 3.0 } }).rows);
  else throw new Error(`unknown engine ${name}`);
  buildCache.set(key, s);
  return s;
}
const usV26Rows = usSeries({}).rows;
const US_G = new Map(usV26Rows.filter((r) => r.g != null).map((r) => [r.m, r.g]));
/** v25 신호(buildKrRows) 위에 v26 물가 레벨 게이트만 얹은 것 — V2 격리(r29 와 같은 정의) */
function krLevelOnly(level) {
  const rows = buildKrRows({
    months: KR_MONTHS,
    leading: KR_SRC.leading,
    exports: KR_SRC.exports,
    coreCpi: KR_SRC.coreCpi,
    baseRate: KR_SRC.baseRate,
    longRate: KR_SRC.longRate,
  }).map((r) => ({ ...r, pivotV26: false }));
  return seasonalMap(confirmSeasons(classifySidesV26(rows, { ...CYCLE_PARAMS_V26, ...level })));
}
function krSeasons(name) {
  const key = `kr|${name}`;
  if (buildCache.has(key)) return buildCache.get(key);
  let s;
  if (name === 'E0') s = seasonalMap(confirmSeasons(buildKrRows({
    months: KR_MONTHS,
    leading: KR_SRC.leading,
    exports: KR_SRC.exports,
    coreCpi: KR_SRC.coreCpi,
    baseRate: KR_SRC.baseRate,
    longRate: KR_SRC.longRate,
  })));
  else if (name === 'E1') s = seasonalMap(krSeries({ usG: US_G, fxWeight: 0, level: {} }).rows);
  else if (name === 'E2') s = krLevelOnly({});
  else if (name === 'E3') s = seasonalMap(krSeries({ usG: US_G, fxWeight: 0, level: T }).rows);
  else if (name === 'E4') s = krLevelOnly(T);
  else throw new Error(`unknown kr engine ${name}`);
  buildCache.set(key, s);
  return s;
}
function seasonsFor(account, engine) {
  if (account === 'kospi-isa') return engine === 'E0' ? LEGACY : krSeasons(engine);
  if (engine === 'E0') return LEGACY;
  return usSeasons(engine);
}

const ENGINES = [
  ['E0', 'V0 legacy 3지표(현행)'],
  ['E1', 'V1 v26 통합(현행 임계 2.0/2.2/3.0)'],
  ['E2', 'V2 물가 레벨 단독(현행 임계)'],
  ['E3', 'E1+사전고정 임계 2.11/2.27/3.00'],
  ['E4', 'E2+사전고정 임계'],
];
const TRAIN = { start: '2004-01-01', end: '2015-12-31' };
const OOS = { start: '2016-01-01', end: '2026-12-15' };

/* =================================================================== *
 * 4. 통계 검정 (PSR / Deflated Sharpe)
 * =================================================================== */
function normCdf(x) {
  /* Abramowitz-Stegun 7.1.26 오차함수 근사 */
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804014327 * Math.exp((-x * x) / 2);
  const p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - p : p;
}
function normInv(p) {
  /* Acklam 근사 */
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
/** PSR: 확률적 샤프 비율이 SR* 를 넘을 확률 */
function psr(sr, t, skew, kurt, srStar = 0) {
  if (sr == null || !(t > 2)) return null;
  const g3 = skew ?? 0;
  const g4 = kurt ?? 3;
  const den = 1 - g3 * sr + ((g4 - 1) / 4) * sr * sr;
  if (!(den > 0)) return null;
  return round(normCdf(((sr - srStar) * Math.sqrt(t - 1)) / Math.sqrt(den)), 4);
}
function deflatedSharpe(sr, t, skew, kurt, trialSharpes, nTrials = N_TRIALS) {
  const xs = trialSharpes.filter((v) => v != null && Number.isFinite(v));
  if (!xs.length || sr == null) return { dsr: null, srStar: null, sdTrials: null, nTrials };
  const mean = xs.reduce((s, v) => s + v, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, xs.length - 1));
  const g = 0.5772156649;
  const srStar = sd * ((1 - g) * normInv(1 - 1 / nTrials) + g * normInv(1 - 1 / (nTrials * Math.E)));
  return { dsr: psr(sr, t, skew, kurt, srStar), srStar: round(srStar, 4), sdTrials: round(sd, 4), nTrials, nTrialObs: xs.length };
}

/* =================================================================== *
 * 5. 위험수준 대응 Static Mix
 * =================================================================== */
function riskMatchedMix(id, alpha) {
  const A = BT.accounts[id];
  const roles = accountFor(id, A.targetsBySeason, 1).roles;
  const staticW = staticMix(A.targetsBySeason);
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

/* =================================================================== *
 * 단계 B — 엔진×C6×계좌 (전 기간·학습·표본외) + Static
 * =================================================================== */
function phaseB() {
  const out = { generatedAt: new Date().toISOString(), configs: [], runs: {}, static: {}, trials: [] };
  out.conditions = {
    data: 'data/backtest.json (앱이 쓰는 그 파일) · 월말 판정 → 다음 거래일 종가 체결 · 1%p 밴드',
    split: { train: TRAIN, oos: OOS, note: '한국 ISA 는 2017-10 시작 → 학습 구간 없음(표본외 판정 불가)' },
    lag: 'E1~E4 는 사전 고정 발표 시차 적용(CFNAI·CPI·PCE +1개월). E0 은 사전 계산된 macro.seasons 라 시차 미적용',
    c6: 'C6 ON 은 계좌 roles 를 넘겨 실제 작동시킨다(앱 화면 경로는 roles 미전달로 no-op). C6 신호는 data/backtest.json filters 사전 계산값',
    cost: 'us-direct 10bp · ISA 20bp (비용 2배는 ×2), 미국 직투 매도 실현차익 22%',
    cagr: 'TWR 연율(twrAnnual) · Sharpe = 월수익률×√12 무위험 0 · Calmar = TWR연율/|MDD|',
    cycleCap: 'P0-③ 강제: 계좌별 상한(미국 30 · 한국 35)을 목표비중 단계에서 적용',
  };
  const capFor = (id) => (id === 'kospi-isa' ? 35 : 30);

  for (const id of ACCOUNTS) {
    const periods = id === 'kospi-isa' ? [['full', null, null]] : [['full', null, null], ['train', TRAIN.start, TRAIN.end], ['oos', OOS.start, OOS.end]];
    for (const [label, start, end] of periods) {
      for (const [code, name] of ENGINES) {
        for (const c6 of [false, true]) {
          const seasons = seasonsFor(id, code);
          const key = `${id}|${label}|${code}|c6=${c6 ? 'on' : 'off'}`;
          const r = runOnce(id, seasons, { c6, costX: 1, start, end, cycleCapPct: capFor(id) });
          out.runs[key] = { key, engine: code, engineName: name, c6, period: label, ...r };
          out.configs.push(key);
          if (label === 'train' && r.monthlyStats.srMonthly != null) out.trials.push({ key, srMonthly: r.monthlyStats.srMonthly });
        }
      }
      /* Static Mix (참고) · 같은 상한 적용 */
      out.static[`${id}|${label}`] = runStatic(id, { costX: 1, start, end, cycleCapPct: capFor(id) });
    }
    /* 비용 2배·세후는 전 기간만 */
    for (const [code] of [['E0'], ['E3']]) {
      for (const c6 of [false, true]) {
        const key = `${id}|full|${code}|c6=${c6 ? 'on' : 'off'}|cost2`;
        out.runs[key] = { key, engine: code, c6, period: 'full', costX: 2, ...runOnce(id, seasonsFor(id, code), { c6, costX: 2, cycleCapPct: capFor(id) }) };
      }
    }
    out.static[`${id}|full|cost2`] = runStatic(id, { costX: 2, cycleCapPct: capFor(id) });
  }
  fs.writeFileSync(path.join(ROOT, 'data', 'r31-part-b.json'), JSON.stringify(out, null, 1));
  return out;
}

/* =================================================================== *
 * 단계 C — α 선택(학습) → 표본외 1회 평가 → 판정
 * =================================================================== */
function pickAlpha(id, b) {
  if (id === 'kospi-isa') return { alpha: null, reason: '학습 구간 없음' };
  const cand = b.runs[`${id}|train|E3|c6=on`];
  const target = cand.mdd;
  const grid = [];
  for (let a = 0.30; a <= 1.0001; a += 0.01) {
    const mix = riskMatchedMix(id, a);
    const r = runStatic(id, { start: TRAIN.start, end: TRAIN.end, mix, cycleCapPct: id === 'kospi-isa' ? 35 : 30 });
    grid.push({ alpha: round(a, 2), cagr: r.cagr, mdd: r.mdd, diff: round(Math.abs(r.mdd - target), 2) });
  }
  const best = grid.reduce((m, g) => (g.diff < m.diff || (g.diff === m.diff && g.alpha > m.alpha) ? g : m), grid[0]);
  return { alpha: best.alpha, targetMdd: target, matchedMdd: best.mdd, grid };
}

function phaseC(b) {
  const out = { generatedAt: new Date().toISOString(), alpha: {}, rows: {}, verdict: {}, dsr: {} };
  const trialSharpes = b.trials.map((t) => t.srMonthly);
  for (const id of ACCOUNTS) {
    const cap = id === 'kospi-isa' ? 35 : 30;
    const pick = pickAlpha(id, b);
    out.alpha[id] = { alpha: pick.alpha, targetMdd: pick.targetMdd, matchedMdd: pick.matchedMdd, reason: pick.reason || null };
    out.alpha[`${id}_grid`] = pick.grid;
    const mix = pick.alpha == null ? staticMix(BT.accounts[id].targetsBySeason) : riskMatchedMix(id, pick.alpha);
    const period = id === 'kospi-isa' ? 'full' : 'oos';
    const start = id === 'kospi-isa' ? null : OOS.start;
    const end = id === 'kospi-isa' ? null : OOS.end;
    const rm = runStatic(id, { start, end, mix, cycleCapPct: cap });
    const rm2 = runStatic(id, { start, end, mix, cycleCapPct: cap, costX: 2 });
    const cand = b.runs[`${id}|${period}|E3|c6=on`];
    const cand2 = runOnce(id, seasonsFor(id, 'E3'), { c6: true, costX: 2, start, end, cycleCapPct: cap });
    const st = cand.monthlyStats;
    const dsr = deflatedSharpe(st.srMonthly, st.n, st.skew, st.kurt, trialSharpes);
    const checks = [
      { id: 'C1', label: 'MDD ≥ −35.0%', value: cand.mdd, pass: cand.mdd != null && cand.mdd >= -35.0 },
      { id: 'C2', label: 'CAGR ≥ 위험대응 Static +0.25%p', value: round(cand.cagr - rm.cagr, 2), pass: cand.cagr - rm.cagr >= 0.25 },
      { id: 'C3', label: 'Calmar ≥ 위험대응 Static', value: round(cand.calmar - rm.calmar, 3), pass: cand.calmar >= rm.calmar },
      { id: 'C4', label: 'DSR ≥ 0.95', value: dsr.dsr, pass: dsr.dsr != null && dsr.dsr >= 0.95 },
      { id: 'C5', label: '비용 2배에서도 CAGR 우위', value: round(cand2.cagr - rm2.cagr, 2), pass: cand2.cagr >= rm2.cagr },
      { id: 'C6', label: '최악 롤링 3년(Static−1.0%p 이상)', value: round(cand.worst3y - rm.worst3y, 1), pass: cand.worst3y >= rm.worst3y - 1.0 },
    ];
    out.rows[id] = {
      period,
      candidate: { ...cand, costX: 1 },
      candidateCost2: cand2,
      riskMatchedStatic: { alpha: pick.alpha, ...rm },
      riskMatchedStaticCost2: rm2,
      staticFull: b.static[`${id}|${period}`],
      checks,
    };
    out.dsr[id] = dsr;
    out.verdict[id] =
      id === 'kospi-isa'
        ? { status: '판정보류', reason: '학습 구간(2004~2015) 없음 — 표본외 분리 불가', failed: [] }
        : { status: checks.every((c) => c.pass) ? '통과' : '불합격', failed: checks.filter((c) => !c.pass).map((c) => c.id) };
  }
  fs.writeFileSync(path.join(ROOT, 'data', 'r31-part-c.json'), JSON.stringify(out, null, 1));
  return out;
}

/* =================================================================== *
 * 단계 D — 워크포워드·롤링 시작연도·한국 환율·CAGR/TWR/IRR 검산
 * =================================================================== */
function coreYoyByMonth(lag = true) {
  const inputs = usInputs(lag);
  const cpi = alignSeries(inputs.months, inputs.coreCpi);
  const pce = alignSeries(inputs.months, inputs.corePce);
  const out = new Map();
  inputs.months.forEach((m, i) => {
    const a = cpi[i] != null && backValue(cpi, i, 12) > 0 ? (cpi[i] / backValue(cpi, i, 12) - 1) * 100 : null;
    const b = pce[i] != null && backValue(pce, i, 12) > 0 ? (pce[i] / backValue(pce, i, 12) - 1) * 100 : null;
    const xs = [a, b].filter((v) => v != null);
    if (xs.length) out.set(m, xs.reduce((s, v) => s + v, 0) / xs.length);
  });
  return out;
}
function quantile(sorted, q) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
function thresholdsFromMonths(coreYoy, months) {
  const vals = months.map((m) => coreYoy.get(m)).filter((v) => v != null).sort((a, b) => a - b);
  if (vals.length < 24) return null;
  return {
    inflationLevelFloor: round(Math.max(quantile(vals, 0.7), 2.0), 2),
    inflationLevelWarn: round(Math.max(quantile(vals, 0.85), 2.2), 2),
    inflationLevelSticky: round(Math.max(quantile(vals, 0.95), 3.0), 2),
    n: vals.length,
  };
}
function stitchedSeasons({ mode }) {
  const coreYoy = coreYoyByMonth(true);
  const map = {};
  const refits = [];
  for (let y = 2016; y <= 2026; y += 1) {
    const endPrev = `${y - 1}-12`;
    const window = mode === 'expanding' ? monthsRange('2004-01', endPrev) : monthsRange(monthAdd(endPrev, -119), endPrev);
    const th = thresholdsFromMonths(coreYoy, window);
    const s = seasonalMap(usSeries({ lag: true, level: th }).rows);
    refits.push({ year: y, thresholds: th, windowFrom: window[0], windowTo: window.at(-1) });
    for (let m = 1; m <= 12; m += 1) map[`${y}-${String(m).padStart(2, '0')}`] = s[`${y}-${String(m).padStart(2, '0')}`];
  }
  return { map, refits };
}

function phaseD(b, c) {
  const out = { generatedAt: new Date().toISOString(), walkForward: {}, rollingStarts: {}, krFx: {}, validation: {}, lagCompare: {} };

  /* D-1 워크포워드(expanding / rolling-10y) — 미국 두 계좌 */
  const wf = {};
  for (const mode of ['expanding', 'rolling10y']) {
    const st = stitchedSeasons({ mode });
    for (const id of ['us-direct', 'us-isa']) {
      const cap = 30;
      const r = runOnce(id, st.map, { c6: true, start: OOS.start, end: OOS.end, cycleCapPct: cap });
      const alpha = c.alpha[id]?.alpha ?? 1;
      const rm = runStatic(id, { start: OOS.start, end: OOS.end, mix: riskMatchedMix(id, alpha), cycleCapPct: cap });
      wf[`${mode}|${id}`] = { ...r, riskMatched: { alpha, cagr: rm.cagr, mdd: rm.mdd, calmar: rm.calmar, sharpe: rm.sharpe }, refits: st.refits };
    }
  }
  out.walkForward = wf;

  /* D-2 롤링 시작연도 10년 창 */
  for (const id of ['us-direct', 'us-isa']) {
    const arr = [];
    const alpha = c.alpha[id]?.alpha ?? 1;
    for (let y = 2004; y <= 2016; y += 1) {
      const start = `${y}-01-01`;
      const endY = y + 10;
      if (endY > 2027) break;
      const end = `${endY}-01-01`;
      const r = runOnce(id, seasonsFor(id, 'E3'), { c6: true, start, end, cycleCapPct: 30 });
      const rm = runStatic(id, { start, end, mix: riskMatchedMix(id, alpha), cycleCapPct: 30 });
      const s = b.static[`${id}|full`];
      arr.push({ startYear: y, end, years: r.years, cagr: r.cagr, mdd: r.mdd, calmar: r.calmar, staticCagr: rm.cagr, staticMdd: rm.mdd, staticCalmar: rm.calmar, diff: round(r.cagr - rm.cagr, 2) });
    }
    const diffs = arr.map((x) => x.diff).sort((a, b2) => a - b2);
    out.rollingStarts[id] = {
      windows: arr,
      summary: { n: arr.length, medianDiff: diffs[Math.floor(diffs.length / 2)], minDiff: diffs[0], maxDiff: diffs.at(-1), winCount: arr.filter((x) => x.diff > 0).length },
    };
  }

  /* D-3 한국 환율 실험군(0% 대조 vs 5%/10%) — C6 OFF 고정 */
  for (const fx of [0, 0.05, 0.1]) {
    const s = seasonalMap(krSeries({ usG: US_G, fxWeight: fx, level: T }).rows);
    const r = runOnce('kospi-isa', s, { c6: false, cycleCapPct: 35 });
    out.krFx[`fx${fx}`] = {
      fx,
      ...r,
      dsr: deflatedSharpe(r.monthlyStats.srMonthly, r.monthlyStats.n, r.monthlyStats.skew, r.monthlyStats.kurt, b.trials.map((t) => t.srMonthly)),
    };
  }
  const base = out.krFx.fx0;
  for (const fx of [0.05, 0.1]) {
    const k = out.krFx[`fx${fx}`];
    out.krFx[`fx${fx}`].checks = [
      { id: 'F1', label: 'CAGR ≥ 0% +0.25%p', value: round(k.cagr - base.cagr, 2), pass: k.cagr - base.cagr >= 0.25 },
      { id: 'F2', label: 'MDD 악화 ≤ 2.0%p', value: round(k.mdd - base.mdd, 2), pass: k.mdd >= base.mdd - 2.0 },
      { id: 'F3', label: 'Calmar ≥ 0%', value: round(k.calmar - base.calmar, 3), pass: k.calmar >= base.calmar },
      { id: 'F4', label: 'DSR ≥ 0.95', value: k.dsr?.dsr, pass: k.dsr?.dsr != null && k.dsr.dsr >= 0.95 },
    ];
  }

  /* D-4 시차 미적용 비교(참고 행) */
  for (const id of ['us-direct', 'us-isa']) {
    const s = usSeasons('E3', false);
    out.lagCompare[id] = {
      withLag: b.runs[`${id}|full|E3|c6=on`],
      noLag: runOnce(id, s, { c6: true, cycleCapPct: 30 }),
    };
  }

  /* D-5 CAGR·TWR·IRR 검산 — 독립 계산과 비교 */
  const val = {};
  for (const id of ACCOUNTS) {
    const r = b.runs[`${id}|full|E3|c6=on`];
    const A = BT.accounts[id];
    /* 독립 재계산: 같은 조건을 simulate 로 다시 돌려 월별 단위가치에서 TWR·IRR 을 따로 푼다 */
    const acc = accountFor(id, A.targetsBySeason, 1, id === 'kospi-isa' ? 35 : 30);
    const unit = A.currency === 'USD' ? 1 : 10000;
    const config = {
      mode: 'dca',
      amount: (A.currency === 'USD' ? 1000 : 100) * unit,
      start: `${A.start.slice(0, 4)}-01-01`,
      end: A.end,
      bandPp: 1,
      withStarts: false,
      cycleCapPct: id === 'kospi-isa' ? 35 : 30,
    };
    const sig = BT.filters?.accounts?.[id]?.months || null;
    if (sig) config.targetsTransform = makeFilterTransform({ account: acc, signals: sig, seasons: seasonsFor(id, 'E3'), c6: true, c7: false, c8: false }).transform;
    const res = runBacktest({ series: { dates: A.dates, prices: A.prices, seasons: seasonsFor(id, 'E3') }, account: acc, indexKey: A.indexKey, config });
    const m = res.monthly;
    /* TWR: 단위가치 비율의 연율화 (1+twr) = unitEnd/unitStart */
    const years = (new Date(m.at(-1).date) - new Date(m[0].date)) / 86400000 / 365.25;
    const twrAnnual = ((m.at(-1).unitValue / m[0].unitValue) ** (1 / years) - 1) * 100;
    /* IRR: 현금흐름으로 독립 이분법(엔진과 다른 시작점) */
    const flows = [];
    let prev = 0;
    for (const row of m) {
      const add = row.contributed - prev;
      prev = row.contributed;
      if (add > 0.005) flows.push({ t: (new Date(row.date) - new Date(m[0].date)) / 86400000 / 365.25, amount: -add });
    }
    const lastV = res.headline.value;
    const npv = (rate) => flows.reduce((s, f) => s + f.amount / (1 + rate) ** f.t, 0) + lastV / (1 + rate) ** years;
    let lo = -0.99;
    let hi = 1.0;
    for (let k = 0; k < 200; k += 1) {
      const mid = (lo + hi) / 2;
      if (npv(lo) * npv(mid) <= 0) hi = mid;
      else lo = mid;
    }
    const irrIndep = ((lo + hi) / 2) * 100;
    /* 단조성 검산: 납입액 합 + 손익 = 최종 평가액 */
    const pnlIdentity = Math.abs(res.headline.contributed + res.headline.pnl - res.headline.value);
    /* TWR 복리 항등식: Π(1+월수익률) = 단위가치 비율 */
    let prod = 1;
    for (let i = 1; i < m.length; i += 1) prod *= m[i].unitValue / m[i - 1].unitValue;
    const unitRatio = m.at(-1).unitValue / m[0].unitValue;
    /* MDD 독립 재계산: meta.nav(일별 단위가치)에서 직접 */
    const nav = res.meta.nav || [];
    let peak = nav[0] ?? 0;
    let mddIndep = 0;
    for (const v of nav) {
      if (v > peak) peak = v;
      if (peak > 0) mddIndep = Math.min(mddIndep, v / peak - 1);
    }
    val[id] = {
      engine: { cagr: r.cagr, irr: r.irr, mdd: r.mdd, years: r.years },
      independent: { twrAnnual: round(twrAnnual, 2), irr: round(irrIndep, 2), mdd: round(mddIndep * 100, 2), years: round(years, 2) },
      diff: { twrAnnualPp: round(twrAnnual - r.cagr, 3), irrPp: round(irrIndep - r.irr, 3), mddPp: round(mddIndep * 100 - r.mdd, 3) },
      identity: {
        contributed: res.headline.contributed,
        pnl: res.headline.pnl,
        value: res.headline.value,
        absError: round(pnlIdentity, 2),
        twrProductError: round(prod - unitRatio, 10),
      },
      cashFlows: flows.length,
      notes: '독립 TWR = (unitEnd/unitStart)^(1/년수)−1 · 독립 IRR = 월별 납입현금흐름+최종평가액 이분법 · 독립 MDD = meta.nav 일별 단위가치에서 직접',
    };
  }
  out.validation = val;

  fs.writeFileSync(path.join(ROOT, 'data', 'r31-part-d.json'), JSON.stringify(out, null, 1));
  return out;
}

/* =================================================================== *
 * 단계 E — 설명용(판정 미사용): 사후 OOS 위험 일치 Static · 국면 판정 차이
 * =================================================================== */
function phaseE(b) {
  const out = { generatedAt: new Date().toISOString(), postHocOosMatch: {}, seasonDiff: {}, distributions: {} };

  /* E-1 사후(post-hoc): OOS 구간에서 MDD 를 맞춘 Static — 판정에는 쓰지 않는다 */
  for (const id of ['us-direct', 'us-isa']) {
    const cand = b.runs[`${id}|oos|E3|c6=on`];
    const grid = [];
    for (let a = 0.2; a <= 1.0001; a += 0.02) {
      const r = runStatic(id, { start: OOS.start, end: OOS.end, mix: riskMatchedMix(id, a), cycleCapPct: 30 });
      grid.push({ alpha: round(a, 2), cagr: r.cagr, mdd: r.mdd, calmar: r.calmar, diffMdd: round(Math.abs(r.mdd - cand.mdd), 2) });
    }
    const best = grid.reduce((m, g) => (g.diffMdd < m.diffMdd ? g : m), grid[0]);
    out.postHocOosMatch[id] = {
      candidate: { cagr: cand.cagr, mdd: cand.mdd, calmar: cand.calmar },
      matched: best,
      timingEffectPp: round(cand.cagr - best.cagr, 2),
      note: '사후(표본외 MDD 일치) 참고값. 사전 고정 판정에는 쓰지 않는다 — 위험을 OOS 에서 맞추면 표본외 정보를 쓰는 셈이다.',
      grid,
    };
  }

  /* E-2 엔진별 국면 판정 차이(2016~2026 및 전 기간) */
  const maps = {};
  for (const code of ['E1', 'E2', 'E3', 'E4', 'E3rev']) maps[code] = usSeasons(code);
  maps.E0 = LEGACY;
  const diff = (a, c2, from, to) => {
    let n = 0;
    let tot = 0;
    for (const m of Object.keys(maps[a])) {
      if (m < from || m > to) continue;
      const x = maps[a][m];
      const y = maps[c2][m];
      if (!x || !y) continue;
      tot += 1;
      if (x !== y) n += 1;
    }
    return { changedMonths: n, comparedMonths: tot, changedPct: tot ? round((n / tot) * 100, 1) : null };
  };
  for (const [a, c2] of [['E0', 'E1'], ['E1', 'E2'], ['E1', 'E3'], ['E3', 'E3rev']]) {
    out.seasonDiff[`${a} vs ${c2}`] = { full: diff(a, c2, '2004-01', '2026-12'), oos: diff(a, c2, '2016-01', '2026-12') };
  }
  for (const [code, map] of Object.entries(maps)) {
    const dist = { winter: 0, spring: 0, summer: 0, autumn: 0 };
    let tot = 0;
    for (const [m, s] of Object.entries(map)) {
      if (m < '2016-01' || m > '2026-12') continue;
      if (!s) continue;
      dist[s] += 1;
      tot += 1;
    }
    out.distributions[code] = { oos: Object.fromEntries(Object.entries(dist).map(([k, v]) => [k, tot ? round((v / tot) * 100, 1) : null])) };
  }

  /* E-3 월별 trace — 이 파일 하나로 CAGR 이 어떻게 나오는지 재현할 수 있게 남긴다 */
  const trace = { generatedAt: new Date().toISOString(), note: 'E3(사전고정)+C6 ON · 계좌별 주 평가 구간의 월별 단위가치·납입·평가액·국면·C6 상한', accounts: {} };
  for (const id of ACCOUNTS) {
    const A = BT.accounts[id];
    const cap = id === 'kospi-isa' ? 35 : 30;
    const period = id === 'kospi-isa' ? 'full' : 'oos';
    const start = period === 'full' ? null : OOS.start;
    const end = period === 'full' ? null : OOS.end;
    const seasons = seasonsFor(id, 'E3');
    const acc = accountFor(id, A.targetsBySeason, 1, cap);
    const unit = A.currency === 'USD' ? 1 : 10000;
    const config = {
      mode: 'dca',
      amount: (A.currency === 'USD' ? 1000 : 100) * unit,
      start: start || `${A.start.slice(0, 4)}-01-01`,
      end: end || A.end,
      bandPp: 1,
      withStarts: false,
      cycleCapPct: cap,
    };
    let ft = null;
    if (BT.filters?.accounts?.[id]?.months) {
      ft = makeFilterTransform({ account: acc, signals: BT.filters.accounts[id].months, seasons, c6: true, c7: false, c8: false });
      config.targetsTransform = ft.transform;
    }
    const res = runBacktest({ series: { dates: A.dates, prices: A.prices, seasons }, account: acc, indexKey: A.indexKey, config });
    const m = res.monthly;
    const years = (new Date(m.at(-1).date) - new Date(m[0].date)) / 86400000 / 365.25;
    const cagrFromTrace = ((m.at(-1).unitValue / m[0].unitValue) ** (1 / years) - 1) * 100;
    trace.accounts[id] = {
      period,
      headline: { cagr: round(res.headline.twrAnnual, 2), mdd: round(res.headline.mdd.pct, 2), irr: res.headline.irr, value: Math.round(res.headline.value) },
      cagrFromTrace: round(cagrFromTrace, 2),
      cagrDiffPp: round(cagrFromTrace - res.headline.twrAnnual, 3),
      filters: ft ? ft.decisions.filter((d) => d.monthEnd).map((d) => ({ month: d.month, signals: d.signals, cap: d.cap })) : null,
      monthly: m.map((x) => ({ date: x.date, contributed: x.contributed, value: x.value, unitValue: x.unitValue, season: x.season, benchmark: x.benchmark })),
    };
  }
  fs.writeFileSync(path.join(ROOT, 'data', 'r31-p0-trace.json'), JSON.stringify(trace));
  out.trace = { path: 'data/r31-p0-trace.json', accounts: Object.fromEntries(Object.entries(trace.accounts).map(([k, v]) => [k, { months: v.monthly.length, cagrFromTrace: v.cagrFromTrace, cagrDiffPp: v.cagrDiffPp }])) };
  fs.writeFileSync(path.join(ROOT, 'data', 'r31-part-e.json'), JSON.stringify(out, null, 1));
  return out;
}

/* =================================================================== *
 * merge + 요약 출력
 * =================================================================== */
function merge(b, c, d, e) {
  const out = {
    round: '31R P0',
    generatedAt: new Date().toISOString(),
    preregistration: {
      doc: 'docs/r31-preregistration.md',
      commit: '0d7e5da',
      thresholds: T,
      nTrials: N_TRIALS,
      thresholdsSource: CONF.chosenSource,
      quantileRule: CONF.quantileRule,
    },
    conditions: b.conditions,
    engineGrid: b.runs,
    static: b.static,
    riskMatched: c.rows,
    alpha: Object.fromEntries(Object.entries(c.alpha).filter(([k]) => !k.endsWith('_grid'))),
    alphaGrid: Object.fromEntries(Object.entries(c.alpha).filter(([k]) => k.endsWith('_grid'))),
    dsr: c.dsr,
    verdict: c.verdict,
    walkForward: d.walkForward,
    rollingStarts: d.rollingStarts,
    krFx: d.krFx,
    lagCompare: d.lagCompare,
    validation: d.validation,
    trace: e ? e.trace : null,
    postHoc: e ? { postHocOosMatch: e.postHocOosMatch, seasonDiff: e.seasonDiff, distributions: e.distributions } : null,
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  return out;
}

const which = process.argv.find((a) => a.startsWith('--phase='));
const phases = which ? which.split('=')[1].split(',') : ['b', 'c', 'd', 'e'];
const part = (n) => path.join(ROOT, 'data', `r31-part-${n}.json`);
let b = null;
let c = null;
let d = null;
if (phases.includes('b')) {
  b = phaseB();
  console.log(`[b] ${Object.keys(b.runs).length}개 실행 · 학습 trial ${b.trials.length}개 → data/r31-part-b.json`);
} else b = JSON.parse(fs.readFileSync(part('b'), 'utf8'));
if (phases.includes('c')) {
  c = phaseC(b);
  console.log('[c] α·표본외 1회 평가·판정 → data/r31-part-c.json');
} else if (fs.existsSync(part('c'))) c = JSON.parse(fs.readFileSync(part('c'), 'utf8'));
if (phases.includes('d')) {
  d = phaseD(b, c);
  console.log('[d] 워크포워드·롤링·환율·검산 → data/r31-part-d.json');
} else if (fs.existsSync(part('d'))) d = JSON.parse(fs.readFileSync(part('d'), 'utf8'));
let e = null;
if (phases.includes('e')) {
  e = phaseE(b);
  console.log('[e] 사후 위험일치·국면 판정 차이(설명용) → data/r31-part-e.json');
} else if (fs.existsSync(part('e'))) e = JSON.parse(fs.readFileSync(part('e'), 'utf8'));
if (!c || !d) {
  console.log('\n일부 단계만 실행했다. 전체 결과는 --phase=b,c,d,e (기본값)로 합친다.');
  process.exit(0);
}
const out = merge(b, c, d, e);

/* ---- 화면 요약 ---- */
const line = (r) =>
  `CAGR ${p2(r.cagr)}% · IRR ${p2(r.irr)}% · MDD ${p2(r.mdd)}% · Sharpe ${r.sharpe} · Calmar ${r.calmar} · 최악3y ${p2(r.worst3y)}% · 회전 ${r.turnover}%/년`;
console.log('\n[실험군] 계좌·기간별 E3(사전고정)+C6 ON vs 위험수준 대응 Static');
for (const id of ACCOUNTS) {
  const row = c.rows[id];
  console.log(`\n■ ${id} (${row.period}) · α=${row.riskMatchedStatic.alpha}`);
  console.log('  후보 E3+C6 :', line(row.candidate));
  console.log('  위험대응Static:', line(row.riskMatchedStatic));
  console.log('  판정:', JSON.stringify(c.verdict[id]), 'DSR', c.dsr[id]?.dsr);
}
console.log('\n[판정 요약]', JSON.stringify(c.verdict));
if (process.argv.includes('--md')) {
  console.log('\n--- markdown ---');
  for (const id of ACCOUNTS) {
    const r = c.rows[id];
    console.log(`| ${id} | ${p2(r.candidate.cagr)} | ${p2(r.candidate.mdd)} | ${r.candidate.sharpe} | ${r.candidate.calmar} | ${p2(r.riskMatchedStatic.cagr)} | ${p2(r.riskMatchedStatic.mdd)} | ${r.riskMatchedStatic.calmar} | ${c.dsr[id]?.dsr} | ${c.verdict[id].status} |`);
  }
}
