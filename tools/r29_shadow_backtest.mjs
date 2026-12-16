#!/usr/bin/env node
/**
 * tools/r29_shadow_backtest.mjs — 29라운드 섀도우·V0~V8 분리 검증 (30라운드 승격 심사 자료)
 *
 * 하는 일
 *  1) 앱의 `backtest.js simulate()` 와 **같은 조건**으로 3지표 사이클(현행)과 Static Mix 를 다시 돌려
 *     제미나이 v26 문서의 3지표 수치(10.28 / −50.60 / 0.46 vs 9.80 / −43.58 / 0.51)와 비교한다.
 *     → 문서 수치는 앱 재현과 불일치하므로 '산출 조건'을 함께 공개한다(29라운드 합의 C).
 *  2) V0(현행) ~ V8(전체) 를 한 번에 하나씩 바꿔 같은 조건에서 비교한다(합의 I).
 *  3) 파라미터 민감도(pivot 3/6/9/12개월·10/15/20%, 물가 레벨 게이트 ±0.3%p, 한국 G_kr 환율 0/5/10/15%,
 *     수출 0%(28R) vs 윈저+Z±2)와 헬스케어 0% vs 봄 3~5%·5~10% 를 같은 조건으로 돌린다(합의 D·E·F·G).
 *
 * 원칙
 *  - 실전 비중·주문은 건드리지 않는다. 이 스크립트는 **읽기 전용 계산**이다.
 *  - 가짜 수치 금지: 원자료는 data/backtest.json(앱이 쓰는 그 파일)과 tools/.cache/cycle 의 FRED 캐시뿐이다.
 *  - 조건이 다른 숫자를 섞지 않는다: 모든 표에 계좌·기간·납입·비용·세금·필터(C6)를 함께 적는다.
 *
 * 실행
 *   node tools/r29_shadow_backtest.mjs            # 결과 → data/r29-shadow.json + 화면 요약
 *   node tools/r29_shadow_backtest.mjs --md       # 같은 결과를 markdown 으로도 출력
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
  seasonWeights,
  summarize,
  alignSeries,
  backValue,
  rollingZ,
  clip,
} from '../engine/cycle.js';
import { runBacktest } from '../engine/backtest.js';
import { staticMix } from '../engine/portfolio.js';
import { makeFilterTransform } from '../engine/filters.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, 'tools', '.cache', 'cycle');
const OUT = path.join(ROOT, 'data', 'r29-shadow.json');
const BT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'backtest.json'), 'utf8'));
const ACC_V25 = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures', 'accounts.json'), 'utf8'));
const ACC_V26 = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures', 'accounts-v26.json'), 'utf8'));

const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const p2 = (x) => (x == null ? '—' : (x >= 0 ? '+' : '') + round(x, 2));

/* ---------------- FRED 캐시 읽기 (build_cycle 과 같은 원자료) ---------------- */
function readFred(id) {
  const f = path.join(CACHE, `fred_${id}.csv`);
  if (!fs.existsSync(f)) throw new Error(`FRED 캐시 없음: ${id} — node tools/build_cycle.mjs 를 먼저 실행하세요`);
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
const monthAdd = (mk, n) => {
  const [y, m] = String(mk).split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/* ---------------- 미국 v26 시계열(파라미터 조절 가능) ---------------- */
const FRED = {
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
const US_MONTHS = monthsRange('1980-01', '2026-10');
const US_INPUTS = {
  months: US_MONTHS,
  cfnai: FRED.cfnai,
  claims: FRED.claims,
  coreCpi: FRED.coreCpi,
  corePce: FRED.corePce,
  dfii5: FRED.dfii5,
  dff: FRED.dff,
  nfci: FRED.nfci,
  t10y3m: FRED.t10y3m,
  t5yifr: FRED.t5yifr,
  dgs2: FRED.dgs2,
};

/**
 * 미국 시계열 — buildUsRows(v25) 위에 v26 요소를 골라 얹는다(한 번에 하나씩 켜기 위한 손잡이).
 *  opts.levelGate  : 물가 레벨 게이트 사용 여부
 *  opts.pivot      : 'v25'(역전 해제 1개월) | 'v26'(6개월 창 × 실업수당 +15%) | 'none'
 */
function usSeries({ levelGate = true, pivot = 'v26', pivotMonths = 6, spikeRatio = 1.15, level = {} } = {}) {
  const base = buildUsRows(US_INPUTS);
  const months = US_INPUTS.months;
  const t10y3m = alignSeries(months, US_INPUTS.t10y3m);
  const claims = alignSeries(months, US_INPUTS.claims);
  const cpi = alignSeries(months, US_INPUTS.coreCpi);
  const pce = alignSeries(months, US_INPUTS.corePce);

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
  return { rows, params };
}

/* ---------------- 한국 v26 시계열(가중치·수출 규칙 조절) ---------------- */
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
  usdkrw: FRED.usdkrw,
  corp3: ecosMonthly('ecos_817Y002_010300000_monthly_2006.json'),
  gov3: ecosMonthly('ecos_817Y002_010200000_monthly_2006.json'),
};
for (const key of ['leading', 'exports', 'coreCpi', 'baseRate']) {
  if (!KR_SRC[key].size) throw new Error(`한국 원자료 캐시 없음: ${key} (tools/build_cycle.mjs 를 먼저 실행)`);
}
const krCredit = new Map();
for (const [k, v] of KR_SRC.corp3) {
  const g = KR_SRC.gov3.get(k);
  if (typeof v === 'number' && typeof g === 'number') krCredit.set(k, round(v - g, 3));
}

/** v26 한국 G_kr 을 손으로 조립한다(가중치·수출규칙·환율가중 실험용). */
function krSeries({
  usG = null,
  fxWeight = 0.15,
  exportsMode = 'winsor', // 'winsor' | 'exclude40'
  level = {},
} = {}) {
  const months = KR_MONTHS;
  const leading = alignSeries(months, KR_SRC.leading);
  const exportsV = alignSeries(months, KR_SRC.exports);
  const core = alignSeries(months, KR_SRC.coreCpi);
  const base = alignSeries(months, KR_SRC.baseRate);
  const longRate = alignSeries(months, KR_SRC.longRate);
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
    ...(level.levelGate === false ? { inflationLevelFloor: -99, inflationLevelWarn: -99, inflationLevelSticky: 1e9 } : {}),
    ...(level.params || {}),
  };
  return { rows: confirmSeasons(classifySidesV26(raw, params)), weights: W };
}

/* ---------------- 계절 맵 → 백테스트 ---------------- */
function seasonalMap(rows, fallback = 'summer') {
  const map = {};
  let last = null;
  for (const r of rows) {
    const s = r.season || r.rawSeason || null;
    if (s) last = s;
    map[r.m] = last || fallback;
  }
  // 아직 판정 전 구간(초반)은 첫 판정으로 채운다
  const keys = Object.keys(map);
  const first = keys.map((k) => map[k]).find(Boolean) || fallback;
  for (const k of keys) if (!map[k]) map[k] = first;
  return map;
}

function accountFor(id, targetsBySeason, costX = 1) {
  const A = BT.accounts[id];
  return {
    keys: A.keys,
    /* data/backtest.json 의 roles 는 keys 와 같은 순서의 배열이다 — filters.roleMap 은 맵을 기대하므로 변환해 넣는다.
       (앱 app.js 는 roles 를 넘기지 않아 C6 필터가 사실상 no-op 이다 — 별도 확인 사항) */
    roles: Array.isArray(A.roles) ? Object.fromEntries(A.keys.map((k, i) => [k, A.roles[i]])) : A.roles || {},
    targetsBySeason,
    costBps: A.costBps * costX,
    taxRate: A.taxRate,
    lotSize: A.lotSize,
    annualCap: A.annualCap,
    currency: A.currency,
    id,
  };
}

function targetsOf(fixture, id) {
  const a = fixture.accounts.find((x) => x.id === id);
  return Object.fromEntries(
    ['winter', 'spring', 'summer', 'autumn'].map((s) => [s, Object.fromEntries(a.etfs.map((e) => [e.key, e.alloc[s] ?? 0]))]),
  );
}

/**
 * 앱 runBt 와 같은 조건. c6: 18라운드 시장 리스크 필터(앱 기본 ON) — 엔진 차이만 보려면 false.
 */
function run(id, seasons, { mode = 'dca', amount = null, costX = 1, c6 = false, targets = null, start = null } = {}) {
  const A = BT.accounts[id];
  const acc = accountFor(id, targets || A.targetsBySeason, costX);
  const unit = A.currency === 'USD' ? 1 : 10000;
  const amt = amount == null ? (A.currency === 'USD' ? 1000 : 100) * unit : amount;
  const config = {
    mode,
    amount: amt,
    start: start || `${A.start.slice(0, 4)}-01-01`,
    end: A.end,
    bandPp: 1,
    pause: { enabled: false, triggerDrawdownPct: 15, durationMonths: 12 },
    withStarts: false,
  };
  if (c6) {
    const sig = BT.filters?.accounts?.[id]?.months || null;
    if (sig) config.targetsTransform = makeFilterTransform({ account: acc, signals: sig, seasons, c6: true, c7: false, c8: false }).transform;
  }
  const res = runBacktest({ series: { dates: A.dates, prices: A.prices, seasons }, account: acc, indexKey: A.indexKey, config });
  const h = res.headline;
  const afterTax = id === 'us-direct' ? h.value - 0.22 * Math.max(0, h.value - h.contributed) : h.value;
  const meanValue = res.monthly.reduce((s, m) => s + (m.value || 0), 0) / Math.max(1, res.monthly.length);
  return {
    cagr: round(h.twrAnnual, 2),
    irr: round(h.irr, 2),
    mdd: round(h.mdd?.pct ?? null, 2),
    vol: round(h.volatility, 2),
    sharpe: round(h.sharpe, 2),
    /* 회전율 = 누적 거래금액 ÷ 평균 평가액 ÷ 년수 × 100 (%/년) */
    turnover: round((h.turnover / Math.max(1, meanValue) / Math.max(0.5, res.meta.years)) * 100, 1),
    trades: h.trades,
    value: Math.round(h.value),
    afterTax: Math.round(afterTax),
    contributed: Math.round(h.contributed),
    years: round(res.meta.years, 2),
  };
}

/* 정적 혼합은 fixedTargets 로 돌려야 seasons 와 무관하다 — runBacktest 를 직접 부른다. */
function runStatic(id, { mode = 'dca', amount = null, costX = 1, targets = null } = {}) {
  const A = BT.accounts[id];
  const acc = accountFor(id, targets || A.targetsBySeason, costX);
  const unit = A.currency === 'USD' ? 1 : 10000;
  const amt = amount == null ? (A.currency === 'USD' ? 1000 : 100) * unit : amount;
  const mix = staticMix(acc.targetsBySeason);
  const res = runBacktest({
    series: { dates: A.dates, prices: A.prices, seasons: {} },
    account: acc,
    indexKey: A.indexKey,
    config: { mode, amount: amt, start: `${A.start.slice(0, 4)}-01-01`, end: A.end, bandPp: 1, withStarts: false, fixedTargets: mix },
  });
  const h = res.headline;
  const meanValue = res.monthly.reduce((s, m) => s + (m.value || 0), 0) / Math.max(1, res.monthly.length);
  return {
    cagr: round(h.twrAnnual, 2),
    irr: round(h.irr, 2),
    mdd: round(h.mdd?.pct ?? null, 2),
    vol: round(h.volatility, 2),
    sharpe: round(h.sharpe, 2),
    turnover: round((h.turnover / Math.max(1, meanValue) / Math.max(0.5, res.meta.years)) * 100, 1),
    value: Math.round(h.value),
    afterTax: id === 'us-direct' ? Math.round(h.value - 0.22 * Math.max(0, h.value - h.contributed)) : Math.round(h.value),
    contributed: Math.round(h.contributed),
    years: round(res.meta.years, 2),
  };
}

/* ---------------- 배분표 실험(헬스케어·방어자산·cycleCap) ---------------- */
function krTableVariant(kind) {
  const v25 = targetsOf(ACC_V25, 'kospi-isa');
  const v26 = targetsOf(ACC_V26, 'kospi-isa');
  if (kind === 'v25') return v25;
  if (kind === 'v26') return v26;
  const seasons = ['winter', 'spring', 'summer', 'autumn'];
  if (kind === 'health0-kofr') {
    /* 헬스케어 266420 만 0% 로 빼고 그 비중을 같은 계절 KOFR(423160) 로 옮긴다. */
    const out = JSON.parse(JSON.stringify(v25));
    for (const s of seasons) {
      out[s]['423160'] = (out[s]['423160'] || 0) + (out[s]['266420'] || 0);
      out[s]['266420'] = 0;
    }
    return out;
  }
  if (kind === 'defense-only') {
    /* 방어자산 재배치만 — 헬스케어는 v25 그대로 두고 KOFR·국고3년·고배당만 v26 값으로 올린다.
       합계 100%는 CORE(KODEX 200) 잔차로 맞춘다. */
    const out = JSON.parse(JSON.stringify(v25));
    for (const s of seasons) {
      for (const k of ['423160', '114260', '279530']) out[s][k] = v26[s][k];
      const sum = Object.values(out[s]).reduce((a, b) => a + b, 0);
      out[s]['069500'] = round((out[s]['069500'] || 0) + (100 - sum), 2);
    }
    return out;
  }
  if (kind.startsWith('spring-health')) {
    /* v26 배분표에서 봄 헬스케어를 CYCLE 로 p% 살린다 — 봄 CYCLE 총액은 유지(다른 CYCLE 비례 축소). */
    const p = Number(kind.split('-')[2]);
    const out = JSON.parse(JSON.stringify(v26));
    const s = 'spring';
    const cycKeys = Object.keys(out[s]).filter((k) => k !== '266420' && v25[s][k] != null && ['091160', '266390', '091180', '091170', '102970', '117680'].includes(k));
    const cycSum = cycKeys.reduce((a, k) => a + out[s][k], 0);
    out[s]['266420'] = cycSum * p;
    for (const k of cycKeys) out[s][k] = out[s][k] * (1 - p);
    return out;
  }
  throw new Error(`unknown table variant ${kind}`);
}

/* ---------------- 실행 ---------------- */
const out = { generatedAt: new Date().toISOString(), conditions: {}, pairs: {}, sensitivity: {}, tables: {} };

const usV26 = usSeries({});
const usV26NoLevel = usSeries({ levelGate: false });
const usV25Pivot = usSeries({ levelGate: false, pivot: 'v25' });
const legacySeasons = BT.macro.seasons;

out.conditions = {
  data: 'data/backtest.json (앱이 쓰는 그 파일) · 월말 판정 → 다음 거래일 종가 체결 · 1%p 밴드',
  start: '계좌 데이터 시작연도 1월 1일',
  amounts: { dca: 'us-direct $1,000/월 · us-isa 1,000,000원/월 · kospi-isa 1,000,000원/월', lump: 'us-direct $10,000 일시불' },
  cost: '10bp(직투) · 20bp(ISA) × costX, 매도 실현차익 22%(직투)',
  afterTax: '미국 직투 청산 상한 = 평가액 − 22% × (평가액 − 납입액). ISA 는 세후 = 세전(과세이연)',
  c6: '18라운드 시장 리스크 필터(C6)는 기본 OFF — 엔진 차이만 보기 위해서다. C6 ON 은 roles 맵을 넣은 별도 실행(pairs.repro.*_c6_on)으로 병기',
  metric: 'CAGR = TWR 연율(irrFromMonthly 아님) · Sharpe = 월수익률×√12 − 무위험 0 가정(riskStats)',
  seasons: '계절 맵 = 각 엔진의 확정 국면(2개월 확인). 값이 없는 달은 직전 국면 유지(legacy 와 같은 carry)',
};

/* 1) 재현 — 3지표(현행) vs Static Mix, C6 on/off */
const repro = {};
for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
  repro[id] = {
    cycle_1x: run(id, legacySeasons, { costX: 1 }),
    cycle_2x: run(id, legacySeasons, { costX: 2 }),
    static_1x: runStatic(id, { costX: 1 }),
    static_2x: runStatic(id, { costX: 2 }),
    cycle_c6: run(id, legacySeasons, { costX: 1, c6: true }),
    static_c6: runStatic(id, { costX: 1 }),
  };
}
out.pairs.repro = repro;
/* C6 를 실제로 적용한 실행(roles 맵 전달) — 앱 화면 경로는 roles 를 안 넘겨 C6 가 no-op 이다. */
out.pairs.c6Real = {};
for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
  out.pairs.c6Real[id] = { off: run(id, legacySeasons, { costX: 1 }), on: run(id, legacySeasons, { costX: 1, c6: true }) };
}

/* 2) V0~V8 — 한 번에 하나씩(같은 조건) */
const krKr = krSeries({ usG: new Map(usV26.rows.filter((r) => r.g != null).map((r) => [r.m, r.g])) });
const vTg25 = targetsOf(ACC_V25, 'kospi-isa');
const vTg26 = targetsOf(ACC_V26, 'kospi-isa');
const v26SeasonMap = seasonalMap(usV26.rows);
const krSeasons = seasonalMap(krKr.rows);
const krSeasonsNoLevel = seasonalMap(krSeries({ usG: new Map(usV26.rows.filter((r) => r.g != null).map((r) => [r.m, r.g])), level: { levelGate: false } }).rows);
const krSeasonsV25 = seasonalMap(confirmSeasons(buildKrRows({
  months: KR_MONTHS,
  leading: KR_SRC.leading,
  exports: KR_SRC.exports,
  coreCpi: KR_SRC.coreCpi,
  baseRate: KR_SRC.baseRate,
  longRate: KR_SRC.longRate,
})));
/* v25 신호에 v26 물가 레벨 게이트만 얹은 것(V2 격리) */
const krLevelOnly = (() => {
  const rows = buildKrRows({
    months: KR_MONTHS,
    leading: KR_SRC.leading,
    exports: KR_SRC.exports,
    coreCpi: KR_SRC.coreCpi,
    baseRate: KR_SRC.baseRate,
    longRate: KR_SRC.longRate,
  }).map((r) => ({ ...r, pivotV26: false }));
  return seasonalMap(confirmSeasons(classifySidesV26(rows, CYCLE_PARAMS_V26)));
})();

const rowOut = (name, r, extra = {}) => ({ name, ...r, ...extra });

/* --- 미국: 계절 신호(엔진) 차이만. 배분표는 v25·v26 이 같다. --- */
out.tables.V_us = {
  conditions: 'us-direct · DCA $1,000/월 · 2004-11~2026-12 · 비용 10bp · 매도 실현차익 22% · C6 OFF',
  rows: [
    rowOut('V0 현행(3지표 축약 규칙)', run('us-direct', legacySeasons, { costX: 1 }), { cost2: run('us-direct', legacySeasons, { costX: 2 }).cagr }),
    rowOut('V1 통합 엔진만(v26 신호: 물가 레벨+6개월 피벗)', run('us-direct', v26SeasonMap, { costX: 1 }), { cost2: run('us-direct', v26SeasonMap, { costX: 2 }).cagr }),
    rowOut('V2 물가 레벨 게이트만(피벗 v25)', run('us-direct', seasonalMap(usSeries({ pivot: 'v25' }).rows), { costX: 1 }), { cost2: run('us-direct', seasonalMap(usSeries({ pivot: 'v25' }).rows), { costX: 2 }).cagr }),
    rowOut('V3 pivotV26만(레벨 게이트 없음)', run('us-direct', seasonalMap(usV26NoLevel.rows), { costX: 1 }), { cost2: run('us-direct', seasonalMap(usV26NoLevel.rows), { costX: 2 }).cagr }),
    rowOut('V8 전체(v26 신호 + v26 배분표 = V1과 동일)', run('us-direct', v26SeasonMap, { costX: 1 }), { cost2: run('us-direct', v26SeasonMap, { costX: 2 }).cagr }),
  ],
  static: rowOut('Static Mix(4계절 평균 고정)', runStatic('us-direct', { costX: 1 }), { cost2: runStatic('us-direct', { costX: 2 }).cagr }),
  isa: [
    rowOut('V0 현행(3지표)', run('us-isa', legacySeasons, { costX: 1 }), { cost2: run('us-isa', legacySeasons, { costX: 2 }).cagr }),
    rowOut('V1 통합 엔진만', run('us-isa', v26SeasonMap, { costX: 1 }), { cost2: run('us-isa', v26SeasonMap, { costX: 2 }).cagr }),
    rowOut('V2 물가 레벨만', run('us-isa', seasonalMap(usSeries({ pivot: 'v25' }).rows), { costX: 1 }), { cost2: run('us-isa', seasonalMap(usSeries({ pivot: 'v25' }).rows), { costX: 2 }).cagr }),
    rowOut('V3 피벗만', run('us-isa', seasonalMap(usV26NoLevel.rows), { costX: 1 }), { cost2: run('us-isa', seasonalMap(usV26NoLevel.rows), { costX: 2 }).cagr }),
  ],
  isaStatic: rowOut('Static Mix', runStatic('us-isa', { costX: 1 }), { cost2: runStatic('us-isa', { costX: 2 }).cagr }),
  lump: rowOut('일시불 $10,000 · 현행 3지표', run('us-direct', legacySeasons, { mode: 'lump', amount: 10000, costX: 1 })),
  lumpV26: rowOut('일시불 $10,000 · v26 통합', run('us-direct', v26SeasonMap, { mode: 'lump', amount: 10000, costX: 1 })),
  lumpStatic: rowOut('일시불 $10,000 · Static Mix', runStatic('us-direct', { mode: 'lump', amount: 10000, costX: 1 })),
};

/* --- 한국(kospi-isa): 자체신호·배분표를 하나씩 --- */
out.tables.V_kr = {
  conditions: 'kospi-isa · DCA 100,000원/월(×1만) · 2017-10~2026-12 · 비용 10bp · 세후=세전(ISA) · C6 OFF',
  rows: [
    rowOut('V0 현행(미국 3지표 신호 + v25 배분표)', run('kospi-isa', legacySeasons, { costX: 1 })),
    rowOut('V0′ 현행 신호 자리에 한국 자체신호 v25', run('kospi-isa', krSeasonsV25, { costX: 1 })),
    rowOut('V1 통합 엔진만(v26 신호) + v25 배분표', run('kospi-isa', krSeasons, { costX: 1 })),
    rowOut('V2 물가 레벨 게이트만(v25 신호 위에) + v25 배분표', run('kospi-isa', krLevelOnly, { costX: 1 })),
    rowOut('V3 pivotV26만 → 한국 자체신호에는 T10Y3M 이 없어 변화 없음', run('kospi-isa', krSeasonsV25, { costX: 1 })),
    rowOut('V4 한국 G_kr 4요소만(레벨 게이트 OFF) + v25 배분표', run('kospi-isa', krSeasonsNoLevel, { costX: 1 })),
    rowOut('V5 헬스케어 0%만(그 비중 KOFR) + v25 신호', run('kospi-isa', legacySeasons, { costX: 1, targets: krTableVariant('health0-kofr') })),
    rowOut('V6 방어자산 재배치만(헬스케어 유지, CORE 잔차) + v25 신호', run('kospi-isa', legacySeasons, { costX: 1, targets: krTableVariant('defense-only') })),
    rowOut('V7 v26 배분표 전체(cap 30 · CYCLE 트림) + v25 신호', run('kospi-isa', legacySeasons, { costX: 1, targets: vTg26 })),
    rowOut('V8 전체(v26 신호 + v26 배분표)', run('kospi-isa', krSeasons, { costX: 1, targets: vTg26 })),
  ],
  static: rowOut('Static Mix(v25 표 4계절 평균)', runStatic('kospi-isa', { costX: 1 })),
  selfSignal5y: rowOut('한국 자체신호 v25 · 2021-12 시작(5년)', run('kospi-isa', krSeasonsV25, { costX: 1 })),
};

/* 3) 파라미터 민감도 */
const sens = {};
/* 3-1. 물가 레벨 게이트 임계(±0.3%p) */
const levelVariants = [
  ['한·미 공통 2.0/2.2/3.0 (v26 안)', {}],
  ['-0.3%p 낮게 1.7/1.9/2.7', { inflationLevelFloor: 1.7, inflationLevelWarn: 1.9, inflationLevelSticky: 2.7 }],
  ['+0.3%p 높게 2.3/2.5/3.3', { inflationLevelFloor: 2.3, inflationLevelWarn: 2.5, inflationLevelSticky: 3.3 }],
  ['게이트 없음(v25 임계)', { inflationLevelFloor: -99, inflationLevelWarn: -99, inflationLevelSticky: 1e9 }],
];
sens.levelGate_us = levelVariants.map(([name, level]) => {
  const s = usSeries({ level, pivot: 'v26' });
  const dist = { winter: 0, spring: 0, summer: 0, autumn: 0 };
  for (const r of s.rows) if (r.season) dist[r.season] += 1;
  const tot = Object.values(dist).reduce((a, b) => a + b, 0) || 1;
  return {
    name,
    dist: Object.fromEntries(Object.entries(dist).map(([k, v]) => [k, round((v / tot) * 100, 1)])),
    ...run('us-direct', seasonalMap(s.rows), { costX: 1 }),
    cost2: run('us-direct', seasonalMap(s.rows), { costX: 2 }).cagr,
  };
});

/* 3-2. pivot 창·급증 임계 */
const pivots = [];
for (const months of [3, 6, 9, 12]) {
  for (const ratio of [1.1, 1.15, 1.2]) {
    const s = usSeries({ pivotMonths: months, spikeRatio: ratio });
    const hits = s.rows.filter((r) => r.pivotV26).length;
    const p = run('us-direct', seasonalMap(s.rows), { costX: 1 });
    pivots.push({ months, ratio, pivotTriggered: hits, cagr: p.cagr, mdd: p.mdd, sharpe: p.sharpe, turnover: p.turnover });
  }
}
sens.pivot = pivots;
{
  const s = usSeries({ levelGate: false, pivot: 'v25' });
  const p = run('us-direct', seasonalMap(s.rows), { costX: 1 });
  sens.pivotV25 = { label: 'v25 규칙(역전 해제 1개월)', hit: s.rows.filter((r) => r.pivotV26).length, ...p };
}

/* 3-3. 한국 G_kr — 수출 규칙·환율 가중 */
const krSens = [];
for (const fx of [0, 0.05, 0.1, 0.15]) {
  for (const mode of ['winsor', 'exclude40']) {
    const s = krSeries({ usG: new Map(usV26.rows.filter((r) => r.g != null).map((r) => [r.m, r.g])), fxWeight: fx, exportsMode: mode });
    const last = s.rows[s.rows.length - 1];
    const dist = { winter: 0, spring: 0, summer: 0, autumn: 0 };
    for (const r of s.rows) if (r.season) dist[r.season] += 1;
    const tot = Object.values(dist).reduce((a, b) => a + b, 0) || 1;
    krSens.push({
      fx,
      exportsMode: mode,
      weights: Object.fromEntries(Object.entries(s.weights).map(([k, v]) => [k, round(v, 3)])),
      gLast: last.g,
      seasonLast: last.season,
      seasonDist: Object.fromEntries(Object.entries(dist).map(([k, v]) => [k, round((v / tot) * 100, 1)])),
      bt: run('kospi-isa', seasonalMap(s.rows), { costX: 1 }),
    });
  }
}
sens.krGrowth = krSens;

/* 3-4. 헬스케어·방어자산·cycleCap 분리 */
sens.krTables = ['v25', 'health0-kofr', 'defense-only', 'v26', 'spring-health-0.03', 'spring-health-0.05', 'spring-health-0.10'].map((kind) => {
  const targets = krTableVariant(kind);
  const cap = ['v25', 'health0-kofr', 'defense-only'].includes(kind) ? 35 : 30;
  return { table: kind, cycleCap: cap, ...run('kospi-isa', krSeasons, { targets, costX: 1 }) };
});

/* 3-5. 헬스케어 하락 포착률(문서 0.73 정의 확인) — 월말 종가 기준 월수익률 */
{
  const A = BT.accounts['kospi-isa'];
  const idx = A.indexPrices.__KOSPI;
  const hc = A.prices['266420'];
  const k200 = A.prices['069500'] || null;
  const monthEnd = (arr) => {
    const m = new Map();
    A.dates.forEach((d, i) => {
      if (arr[i] != null) m.set(d.slice(0, 7), arr[i]);
    });
    return m;
  };
  const toReturns = (m) => {
    const keys = [...m.keys()].sort();
    const r2 = new Map();
    for (let i = 1; i < keys.length; i += 1) r2.set(keys[i], m.get(keys[i]) / m.get(keys[i - 1]) - 1);
    return r2;
  };
  const hcm = toReturns(monthEnd(hc));
  const km = toReturns(monthEnd(k200 || idx));
  const common = [...km.keys()].filter((k) => hcm.has(k));
  const down = common.filter((k) => km.get(k) < 0);
  const sumH = down.reduce((a, k) => a + hcm.get(k), 0);
  const sumK = down.reduce((a, k) => a + km.get(k), 0);
  const rets = common.map((k) => hcm.get(k));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((s2, v) => s2 + (v - mean) ** 2, 0) / (rets.length - 1));
  const eq = rets.reduce((a, b) => a * (1 + b), 1);
  let peak = 1;
  let mdd = 0;
  let eqv = 1;
  for (const k of common.sort()) {
    eqv *= 1 + hcm.get(k);
    peak = Math.max(peak, eqv);
    mdd = Math.min(mdd, eqv / peak - 1);
  }
  sens.healthcare = {
    key: '266420',
    months: common.length,
    cagr: round((eq ** (12 / rets.length) - 1) * 100, 2),
    volatilityAnnualPct: round(sd * Math.sqrt(12) * 100, 2),
    mddPct: round(mdd * 100, 2),
    downsideCapture: round(sumH / sumK, 3),
    downMonths: down.length,
    note: '포착률(하락) = Σ 헬스케어 월수익률(지수 하락월) ÷ Σ 지수 월수익률(하락월). 문서의 0.73 과 같은 정의로 계산. CAGR·변동성·MDD 는 2017-10~2026-12 월수익률(원화 종가, 배당 재투자 아님).',
  };
}
sens.krSelfSignal = {
  v25: run('kospi-isa', krSeasonsV25, { costX: 1 }),
  v26: run('kospi-isa', krSeasons, { costX: 1 }),
  v25_5y: run('kospi-isa', krSeasonsV25, { costX: 1, start: '2021-12-01' }),
  v26_5y: run('kospi-isa', krSeasons, { costX: 1, start: '2021-12-01' }),
};
out.sensitivity = sens;

/* 4) 저장 */
out.tables.V_us_us_direct_extra = {
  lump_1x: run('us-direct', legacySeasons, { mode: 'lump', amount: 10000, costX: 1 }),
  lump_v26: run('us-direct', v26SeasonMap, { mode: 'lump', amount: 10000, costX: 1 }),
  static_lump: runStatic('us-direct', { mode: 'lump', amount: 10000, costX: 1 }),
};

fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(`wrote ${path.relative(ROOT, OUT)}`);

/* 5) 화면 요약 */
const line = (r) =>
  `CAGR ${p2(r.cagr)}% · IRR ${p2(r.irr)}% · MDD ${p2(r.mdd)}% · Sharpe ${r.sharpe} · 회전 ${r.turnover}%/년 · 최종 ${Number(r.value).toLocaleString('ko-KR')}`;
console.log('\n[재현] us-direct DCA $1,000/월 · 앱 simulate() 와 같은 조건');
console.log('  현행 3지표 1x :', line(repro['us-direct'].cycle_1x));
console.log('  Static Mix 1x:', line(repro['us-direct'].static_1x));
console.log('  현행 3지표 2x :', line(repro['us-direct'].cycle_2x));
console.log('\n[V표] 미국 us-direct');
for (const r of out.tables.V_us.rows) console.log(`  ${r.name}: ${line(r)} (비용2배 CAGR ${p2(r.cost2)})`);
console.log('  ' + out.tables.V_us.static.name + ':', line(out.tables.V_us.static));
console.log('\n[V표] 미국 ISA');
for (const r of out.tables.V_us.isa) console.log(`  ${r.name}: ${line(r)}`);
console.log('  ' + out.tables.V_us.isaStatic.name + ':', line(out.tables.V_us.isaStatic));
console.log('\n[V표] 한국 kospi-isa');
for (const r of out.tables.V_kr.rows) console.log(`  ${r.name}: ${line(r)}`);
console.log('\n[일시불]');
for (const k of ['lump', 'lumpV26', 'lumpStatic']) console.log(`  ${out.tables.V_us[k].name}: ${line(out.tables.V_us[k])}`);
console.log('\n[민감도] pivot');
for (const r of sens.pivot) console.log(`  ${r.months}개월 × ${r.ratio}: CAGR ${p2(r.cagr)}% MDD ${p2(r.mdd)}% Sharpe ${r.sharpe} (발동 ${r.pivotTriggered}회)`);
console.log(`  v25 규칙: 발동 ${sens.pivotV25.hit}회 · CAGR ${p2(sens.pivotV25.cagr)}% MDD ${p2(sens.pivotV25.mdd)}%`);
console.log('\n[민감도] 물가 레벨 게이트');
for (const r of sens.levelGate_us) console.log(`  ${r.name}: 분포 ${JSON.stringify(r.dist)} CAGR ${p2(r.cagr)}% MDD ${p2(r.mdd)}%`);
console.log('\n[민감도] 한국 G_kr');
for (const r of sens.krGrowth) console.log(`  환율 ${r.fx} ${r.exportsMode}: G ${r.gLast} CAGR ${p2(r.bt.cagr)}% MDD ${p2(r.bt.mdd)}% Sharpe ${r.bt.sharpe}`);
console.log('\n[민감도] 배분표');
for (const r of sens.krTables) console.log(`  ${r.table}(cap ${r.cycleCap}): CAGR ${p2(r.cagr)}% IRR ${p2(r.irr)}% MDD ${p2(r.mdd)}% Sharpe ${r.sharpe} 회전 ${r.turnover}%`);
console.log('\n[한국 자체신호]', JSON.stringify(sens.krSelfSignal));
console.log('\n[헬스케어]', JSON.stringify(sens.healthcare));

if (process.argv.includes('--md')) {
  const rows = (arr, f) => arr.map(f).join('\n');
  console.log('\n--- markdown ---');
  console.log(rows(out.tables.V_us.rows, (r) => `| ${r.name} | ${p2(r.cagr)} | ${p2(r.mdd)} | ${r.sharpe} | ${r.turnover} | ${p2(r.cost2)} |`));
}
