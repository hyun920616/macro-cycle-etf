#!/usr/bin/env node
/**
 * tools/r36_l0_band_backtest.mjs — 36R L0 리밸런싱 밴드 A/B 역사 구간 재확인 (읽기 전용 계산)
 *
 * docs/r36-preregistration.md (커밋 8e5842b, 계산 전 커밋 · 정정 a9f67b9)의 규칙을 그대로 실행한다.
 *  - 주비교: L0 밴드 1%p(현행) vs L0 밴드 ±5%p(도전) — 실행규칙 단일 변수
 *  - ±7%p: 선택 불가 민감도 진단 전용
 *  - 계좌: us-direct(USD·과세) · us-isa(KRW·과세이연) 각각 독립 계산·동시 보고
 *  - 비용 10/25/50bp 균일, DCA·거치식, Sortino·UPI 필수 병기, 손익분기 보유기간
 *  - 반올림 전 원시값(raw) 공개, 25bp·50bp 원시값 포함
 *  - 역사 구간은 재확인용(승격 판정 아님 — 승격은 사전 등록 이후 전진 섀도우로만)
 *  - 원칙: app/*, sw.js, engine/*, 실전 비중·주문은 바꾸지 않는다.
 *
 * 실행: node tools/r36_l0_band_backtest.mjs → data/r36-l0-band.json
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { simulate, riskStats, irrFromFlows } from '../engine/backtest.js';
import { resolveRoles } from '../engine/filters.js';

const ROOT = path.resolve(import.meta.dirname, '..');
/* 사전 등록 시점 데이터 스냅숏(e36a693 data/backtest.json, builtAt 2026-12-15T23:13:30.045Z).
 * 2026-12-16 10:36Z 자동 수집이 과거 가격 일부를 1센트 단위로 수정해 라이브 파일만으로는
 * 33R·35R 패리티(사전 등록 §9-3)를 재현할 수 없으므로, 고정 스냅숏을 기본 입력으로 쓴다.
 * --bt <path> 로 다른 파일을 지정할 수 있다(패리티 실패 시 실행 중단). */
const SNAPSHOT_PATH = path.join(ROOT, 'data', 'r36-snapshot-backtest-2026-12-15.json.gz');
const btArgIdx = process.argv.indexOf('--bt');
let BT_BYTES; let BT_SOURCE;
if (btArgIdx >= 0 && process.argv[btArgIdx + 1]) {
  BT_SOURCE = path.resolve(process.argv[btArgIdx + 1]);
  BT_BYTES = fs.readFileSync(BT_SOURCE);
} else if (fs.existsSync(SNAPSHOT_PATH)) {
  BT_SOURCE = 'data/r36-snapshot-backtest-2026-12-15.json.gz';
  BT_BYTES = zlib.gunzipSync(fs.readFileSync(SNAPSHOT_PATH));
} else {
  BT_SOURCE = 'data/backtest.json';
  BT_BYTES = fs.readFileSync(path.join(ROOT, 'data', 'backtest.json'));
}
const BT = JSON.parse(BT_BYTES.toString('utf8'));
const BT_SHA256 = crypto.createHash('sha256').update(BT_BYTES).digest('hex');
/* 스냅숏 .json.gz 파일 자체의 SHA-256(압축 해제 JSON 바이트의 해시는 BT_SHA256) */
const SNAPSHOT_FILE = 'data/r36-snapshot-backtest-2026-12-15.json.gz';
const SNAPSHOT_FILE_SHA256 = fs.existsSync(SNAPSHOT_PATH) ? crypto.createHash('sha256').update(fs.readFileSync(SNAPSHOT_PATH)).digest('hex') : null;
const R33 = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'r33-p0.json'), 'utf8'));
const R35 = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'r35-transition.json'), 'utf8'));
const OUT = path.join(ROOT, 'data', 'r36-l0-band.json');

const PREREG_COMMIT = '8e5842b';
const PREREG_ERRATA_COMMIT = 'a9f67b9'; // 부록 A: 33R us-isa L0 패리티 비용 기준 20bp 정정(규칙 불변)
const ACCOUNTS = ['us-direct', 'us-isa'];
const OOS = { start: '2016-01-01', end: '2026-12-15' };
const COSTS = [10, 25, 50];
const CAP = { 'us-direct': 30, 'us-isa': 30 };
const DCA_AMOUNT = { 'us-direct': 1000, 'us-isa': 1000000 };
const LUMP_AMOUNT = { 'us-direct': 1000000, 'us-isa': 10000000 };
const RULES = [
  { key: 'band1', bandPp: 1, role: '현행(baseline)' },
  { key: 'band5', bandPp: 5, role: '주비교(도전)' },
  { key: 'band7', bandPp: 7, role: '민감도 진단(선택 불가)' },
];
const ALLOWED_MDD = 30.0;
const MARGIN_PP = 0.25;
const TAIL_MARGIN_PP = 1.0;
const TURNOVER_CAP = 50.0;
const HYPOTHETICAL_SWITCH_COSTS = [0.25, 0.5, 1.0]; // %p 가상 전환비용(참고 민감도)
const LEGACY = BT.macro.seasons;

const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const p2 = (x) => (x == null ? '—' : (x >= 0 ? '+' : '') + round(x, 2));

function daysBetween(a, b) {
  return (new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000;
}

/* =================================================================== *
 * 1. 계좌·시뮬레이션 (엔진 simulate 그대로 — 35R·33R과 같은 호출)
 * =================================================================== */
function accountFor(id, costBps) {
  const A = BT.accounts[id];
  return {
    id,
    keys: A.keys,
    roles: resolveRoles(A).roles,
    targetsBySeason: A.targetsBySeason,
    costBps,
    taxRate: A.taxRate,
    lotSize: A.lotSize,
    annualCap: A.annualCap,
    currency: A.currency,
    limits: { cycleCap: CAP[id] },
  };
}

function runL0(id, { mode = 'dca', costBps = 10, bandPp = 1, start = OOS.start, end = OOS.end } = {}) {
  const A = BT.accounts[id];
  const acc = accountFor(id, costBps);
  const config = {
    mode,
    amount: mode === 'lump' ? LUMP_AMOUNT[id] : DCA_AMOUNT[id],
    start,
    end,
    bandPp,
    pause: { enabled: false, triggerDrawdownPct: 15, durationMonths: 12 },
    withStarts: false,
    cycleCapPct: CAP[id],
  };
  return simulate({ dates: A.dates, prices: A.prices, account: acc, seasons: LEGACY, config });
}

/* =================================================================== *
 * 2. 지표 — 표시값(35R 반올림 규칙) + 반올림 전 원시값(raw)
 * =================================================================== */
function rawMddPct(dailyUnit) {
  if (!dailyUnit || !dailyUnit.length) return 0;
  let peak = dailyUnit[0];
  let best = 0;
  for (let i = 1; i < dailyUnit.length; i += 1) {
    if (dailyUnit[i] > peak) peak = dailyUnit[i];
    const dd = peak > 0 ? dailyUnit[i] / peak - 1 : 0;
    if (dd < best) best = dd;
  }
  return best * 100;
}

function rollingWorstRaw(monthly, n) {
  let worst = null;
  for (let i = n; i < monthly.length; i += 1) {
    const a = monthly[i - n].unitValue;
    const b = monthly[i].unitValue;
    if (!(a > 0)) continue;
    const r = (b / a - 1) * 100;
    if (!worst || r < worst.raw) worst = { raw: r, from: monthly[i - n].date, to: monthly[i].date };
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

/** 엔진 solveIrr 과 같은 이분법이되 2자리 반올림 없이 원시 연율(%)을 돌려준다. */
function irrRaw(flows, finalValue, endDate) {
  if (!flows || flows.length === 0) return null;
  const t0 = flows[0].date;
  const series = flows
    .filter((f) => f.amount > 1e-9)
    .map((f) => ({ t: daysBetween(t0, f.date) / 365.25, amount: -f.amount }));
  if (!series.length) return null;
  const endT = daysBetween(t0, endDate) / 365.25;
  series.push({ t: Math.max(endT, 1 / 365.25), amount: finalValue });
  const npv = (r) => series.reduce((s, f) => s + f.amount / (1 + r) ** f.t, 0);
  let lo = -0.9999;
  let hi = 2.0;
  if (npv(lo) * npv(hi) > 0) return (npv(lo) > 0 ? lo : hi) * 100;
  for (let n = 0; n < 200; n += 1) {
    const mid = (lo + hi) / 2;
    if (npv(lo) * npv(mid) <= 0) hi = mid;
    else lo = mid;
  }
  return ((lo + hi) / 2) * 100;
}

/** Sortino — MAR=0, 무위험 0, 분모는 전체 N개월 목표 하방편차(연율, %). */
function sortinoStats(monthly) {
  const rets = [];
  for (let i = 1; i < monthly.length; i += 1) {
    const a = monthly[i - 1].unitValue;
    const b = monthly[i].unitValue;
    if (a > 0) rets.push(b / a - 1);
  }
  const N = rets.length;
  if (N < 2) return { downsideDeviation: null, sortino: null, N };
  let sumSq = 0;
  for (const r of rets) {
    const neg = Math.min(0, r);
    sumSq += neg * neg;
  }
  const downsideDeviation = Math.sqrt(sumSq / N) * Math.sqrt(12) * 100;
  return { downsideDeviation, N };
}

/** UPI — 일별 단위가치의 직전 고점 대비 낙폭(%) 제곱평균의 제곱근 = Ulcer Index. */
function ulcerStats(dailyUnit) {
  if (!dailyUnit || dailyUnit.length === 0) return { ulcerIndex: null, D: 0 };
  let peak = dailyUnit[0];
  let sumSq = 0;
  for (let i = 0; i < dailyUnit.length; i += 1) {
    if (dailyUnit[i] > peak) peak = dailyUnit[i];
    const ddPct = peak > 0 ? (dailyUnit[i] / peak - 1) * 100 : 0;
    sumSq += ddPct * ddPct;
  }
  return { ulcerIndex: Math.sqrt(sumSq / dailyUnit.length), D: dailyUnit.length };
}

function summarize(id, sim, meta) {
  const monthly = sim.monthly;
  const m0 = monthly[0];
  const m1 = monthly[monthly.length - 1];
  const days = Math.max(daysBetween(m0.date, m1.date), 1e-9);
  const yearsMonthly = Math.max(days / 365.25, 1 / 365.25);
  const cagrRaw = ((m1.unitValue / m0.unitValue) ** (1 / yearsMonthly) - 1) * 100;
  const cagrDisp = round(cagrRaw, 2);
  const xirrRaw = irrRaw(sim.cashFlows, sim.value, sim.end);
  const xirrDisp = round(xirrRaw, 2);

  const mddRaw = rawMddPct(sim.dailyUnit);
  const mddDisp = round(sim.mdd?.pct ?? null, 2); // 엔진 maxDrawdown 은 소수 1자리
  const calmarDisp = mddDisp ? round(cagrDisp / Math.abs(mddDisp), 3) : null;
  const calmarRaw = mddRaw !== 0 ? cagrRaw / Math.abs(mddRaw) : null;

  const rs = riskStats(monthly);
  const sort = sortinoStats(monthly);
  const sortinoRaw = sort.downsideDeviation && sort.downsideDeviation > 0 ? cagrRaw / sort.downsideDeviation : null;
  const ul = ulcerStats(sim.dailyUnit);
  const upiRaw = ul.ulcerIndex && ul.ulcerIndex > 0 ? cagrRaw / ul.ulcerIndex : null;

  /* 원시 변동성·샤프(엔진 riskStats 와 같은 표본표준편차, 반올림 전) */
  const rets = [];
  for (let i = 1; i < monthly.length; i += 1) {
    const a = monthly[i - 1].unitValue;
    const b = monthly[i].unitValue;
    if (a > 0) rets.push(b / a - 1);
  }
  let volRaw = null;
  let sharpeRaw = null;
  if (rets.length >= 2) {
    const mean = rets.reduce((s, r) => s + r, 0) / rets.length;
    const varr = rets.reduce((s, r) => s + (r - mean) ** 2, 0) / (rets.length - 1);
    volRaw = Math.sqrt(varr) * Math.sqrt(12) * 100;
    const cagrMonthlyYears = ((m1.unitValue / m0.unitValue) ** (12 / monthly.length) - 1) * 100;
    sharpeRaw = volRaw > 0 ? cagrMonthlyYears / volRaw : null;
  }

  const w3 = rollingWorstRaw(monthly, 36);
  const w5 = rollingWorstRaw(monthly, 60);
  const uw = underwater(monthly);

  const meanValue = monthly.reduce((s, m) => s + (m.value || 0), 0) / Math.max(1, monthly.length);
  const turnoverRaw = (sim.turnover / Math.max(1, meanValue) / Math.max(0.5, sim.years)) * 100;
  const afterTaxRaw = id === 'us-direct' ? sim.value - 0.22 * Math.max(0, sim.value - sim.contributed) : sim.value;

  if (xirrDisp !== sim.irr) {
    /* 엔진 irr(2자리)과 원시 이분법 반올림이 다르면 회계 차이 — 조용히 넘기지 않는다 */
    throw new Error(`XIRR 불일치 ${id}/${meta.rule}: raw ${xirrRaw} → ${xirrDisp} vs engine ${sim.irr}`);
  }

  return {
    account: id,
    rule: meta.key,
    bandPp: meta.bandPp,
    role: meta.role,
    mode: meta.mode,
    costBps: meta.costBps,
    /* --- 표시값(사전 등록 §4-4 반올림 규칙) --- */
    years: round(sim.years, 2),
    window: { start: m0.date, end: m1.date },
    observations: monthly.length,
    returnIntervals: monthly.length - 1,
    contributed: round(sim.contributed, 0),
    value: round(sim.value, 0),
    afterTax: round(afterTaxRaw, 0),
    cagr: cagrDisp,
    xirr: xirrDisp,
    mdd: mddDisp,
    mddPeak: sim.mdd?.peakDate ?? null,
    mddTrough: sim.mdd?.troughDate ?? null,
    recoveryMonths: sim.mdd?.recoveryMonths ?? null,
    vol: rs.volatility,
    sharpe: rs.sharpe,
    calmar: calmarDisp,
    sortino: round(sortinoRaw, 3),
    upi: round(upiRaw, 3),
    ulcerIndex: round(ul.ulcerIndex, 2),
    worst3y: w3 ? round(w3.raw, 1) : null,
    worst3yWindow: w3 ? { from: w3.from, to: w3.to } : null,
    worst5y: w5 ? round(w5.raw, 1) : null,
    longestUnderwaterMonths: uw.longestUnderwaterMonths,
    turnover: round(turnoverRaw, 1),
    turnoverOneWayApprox: round(turnoverRaw / 2, 1),
    trades: sim.trades,
    realizedTax: round(sim.realizedTax, 0),
    /* --- 반올림 전 원시값 --- */
    raw: {
      cagr: cagrRaw,
      xirr: xirrRaw,
      mdd: mddRaw,
      calmar: calmarRaw,
      calmarDisplayFormula: calmarDisp,
      sortino: sortinoRaw,
      downsideDeviation: sort.downsideDeviation,
      sortinoMonths: sort.N,
      upi: upiRaw,
      ulcerIndex: ul.ulcerIndex,
      ulcerDays: ul.D,
      vol: volRaw,
      sharpe: sharpeRaw,
      worst3y: w3 ? w3.raw : null,
      worst5y: w5 ? w5.raw : null,
      turnover: turnoverRaw,
      value: sim.value,
      afterTax: afterTaxRaw,
      contributed: sim.contributed,
      realizedTax: sim.realizedTax,
      years: yearsMonthly,
      days,
      turnoverAmount: sim.turnover,
      meanValue,
    },
    engineMdd: sim.mdd, // 엔진 MDD 원 객체(소수 1자리 pct·peakDate·troughDate·recoveryMonths)
    _sim: sim, // 내부용(출력 전 제거)
  };
}

function stripInternal(summary) {
  const { _sim, ...rest } = summary;
  return rest;
}

/* =================================================================== *
 * 3. 패리티 재현 기준 (사전 등록 §9-3)
 * =================================================================== */
const parity = { note: '사전 등록 §9-3 패리티·정합성 검사 (실패 시 실행 중단)' };

function compareRef(ours, ref, keys) {
  const rows = {};
  let ok = true;
  for (const k of keys) {
    const o = ours[k];
    const r = ref[k];
    const match = o === r;
    if (!match) ok = false;
    rows[k] = { ours: o, ref: r, match };
  }
  return { ok, rows };
}

const parityChecks = [];
/* 33R 재현 — L0 밴드 1%p·DCA·10bp */
const simCache = {};
function getSim(id, rule, opts = {}) {
  const cacheKey = `${id}|${rule.key}|${opts.mode || 'dca'}|${opts.costBps ?? 10}|${opts.start || OOS.start}|${opts.end || OOS.end}`;
  if (!simCache[cacheKey]) simCache[cacheKey] = runL0(id, { mode: opts.mode || 'dca', costBps: opts.costBps ?? 10, bandPp: rule.bandPp, start: opts.start || OOS.start, end: opts.end || OOS.end });
  return simCache[cacheKey];
}
for (const id of ACCOUNTS) {
  const rule1 = RULES.find((r) => r.key === 'band1');
  /* 33R 은 계좌 기본 costBps 를 썼다: us-direct 10bp, us-isa 20bp (부록 A 정정) */
  const refBps = id === 'us-isa' ? 20 : 10;
  const sim1 = refBps === 10 ? getSim(id, rule1) : runL0(id, { bandPp: rule1.bandPp, costBps: refBps });
  const s1 = summarize(id, sim1, { ...rule1, mode: 'dca', costBps: refBps });
  const ref33raw = R33.results[id].runs.L0;
  const ref33 = { ...ref33raw, xirr: ref33raw.xirr ?? ref33raw.irr };
  const cmp = compareRef(s1, ref33, ['cagr', 'xirr', 'mdd', 'calmar', 'turnover', 'value', 'afterTax', 'worst3y']);
  parityChecks.push({ check: `33R L0 1%p 재현 (${id}, ${refBps}bp)`, ok: cmp.ok, rows: cmp.rows });
}
/* 35R 재현 — L0 밴드 ±5%p·DCA·10bp, ±7%p(us-direct 보조) */
for (const id of ACCOUNTS) {
  const rule5 = RULES.find((r) => r.key === 'band5');
  const s5 = summarize(id, getSim(id, rule5), { ...rule5, mode: 'dca', costBps: 10 });
  const ref35 = R35.results[id].main.L0;
  const cmp = compareRef(s5, ref35, ['cagr', 'xirr', 'mdd', 'calmar', 'turnover', 'value', 'afterTax', 'worst3y']);
  parityChecks.push({ check: `35R L0 ±5%p 재현 (${id})`, ok: cmp.ok, rows: cmp.rows });
}
{
  const id = 'us-direct';
  const rule7 = RULES.find((r) => r.key === 'band7');
  const s7 = summarize(id, getSim(id, rule7), { ...rule7, mode: 'dca', costBps: 10 });
  const ref35 = R35.results[id].auxRules.band7.L0;
  const cmp = compareRef(s7, ref35, ['cagr', 'xirr', 'mdd', 'calmar', 'turnover', 'value']);
  parityChecks.push({ check: '35R L0 ±7%p 재현 (us-direct)', ok: cmp.ok, rows: cmp.rows });
}
/* 목표비중 합계 100% 검사 */
const weightChecks = [];
for (const id of ACCOUNTS) {
  const A = BT.accounts[id];
  const sums = {};
  for (const season of ['winter', 'spring', 'summer', 'autumn']) {
    const sum = A.keys.reduce((s, k) => s + (A.targetsBySeason[season]?.[k] || 0), 0);
    sums[season] = round(sum, 4);
    if (Math.abs(sum - 100) > 0.01) throw new Error(`${id} ${season} 목표비중 합계 ${sum} ≠ 100`);
  }
  weightChecks.push({ account: id, sums, ok: true });
}
parity.checks = parityChecks;
parity.targetWeights = weightChecks;
parity.pass = parityChecks.every((c) => c.ok);
if (!parity.pass) {
  const failed = parityChecks.filter((c) => !c.ok).map((c) => c.check);
  throw new Error(`패리티 실패 — 리포트 작성 중단: ${failed.join(', ')}\n${JSON.stringify(parityChecks.filter((c) => !c.ok), null, 1)}`);
}

/* =================================================================== *
 * 4. 본 계산 — 역사 구간 재확인
 * =================================================================== */
const out = {
  round: '36R L0 리밸런싱 밴드 A/B 역사 구간 재확인',
  generatedAt: new Date().toISOString(),
  preregistration: {
    doc: 'docs/r36-preregistration.md',
    commit: PREREG_COMMIT,
    errataCommit: PREREG_ERRATA_COMMIT,
    errataNote: '부록 A: 33R us-isa L0 패리티 기준은 계좌 기본 20bp(참조 비용 기준 정정, 규칙·문턱·비교 조건 불변)',
    note: '규칙(밴드 정의·체결·회전율·비용·세금 순서·지표 산식·게이트·계좌별 판정·전진 섀도우·조기 중단)은 이 커밋 이후 바꾸지 않았다. 이 역사 구간은 재확인용이며 승격 판정이 아니다.',
    mainCompare: { current: 'band1 (1%p)', challenger: 'band5 (±5%p)' },
    sensitivityOnly: 'band7 (±7%p) — 선택 불가',
    allowedMddPct: ALLOWED_MDD,
    promotionMarginPp: MARGIN_PP,
    tailMarginPp: TAIL_MARGIN_PP,
    turnoverCapPct: TURNOVER_CAP,
    shadow: { minObservationMonths: 36, evaluationMonths: [36, 48, 60], maxMonths: 60, earlyStopDrawdownMinObs: 6, earlyStopDrawdownGapPp: 3.0, earlyStopCumMinObs: 12, earlyStopCumGapPp: 2.0 },
  },
  conditions: {
    data: `data/r36-snapshot-backtest-2026-12-15.json.gz (= e36a693 data/backtest.json, builtAt ${BT.meta?.builtAt || '?'}, sha256 ${BT_SHA256}) · 월말 판정 → 다음 거래일 종가 체결 · 신규 적립금 우선 배분`,
    dataSource: {
      source: BT_SOURCE,
      file: SNAPSHOT_FILE,
      fileSha256: SNAPSHOT_FILE_SHA256,
      sha256: BT_SHA256,
      jsonSha256: BT_SHA256,
      builtAt: BT.meta?.builtAt || null,
      builtAtKst: '2026-12-16T08:13:30.045+09:00',
      sourceCommit: 'e36a693',
      autoCollection: {
        commit: 'a454486',
        builtAt: '2026-12-16T10:36:50.484Z',
        commitAt: '2026-12-16T10:40:02Z',
        note: '같은 날 자동 수집(라이브 data/backtest.json, builtAt 2026-12-16T10:36:50.484Z)이 과거 가격 일부를 1센트 단위로 수정해 라이브 파일만으로는 33R·35R 패리티를 재현할 수 없음. UTC 선후관계: 스냅숏 builtAt 2026-12-15T23:13:30.045Z → e36a693 커밋 2026-12-16T10:33:56Z → 사전 등록 8e5842b 작성·자동 수집 builtAt 10:36:50Z대 → 부록 A 정정 a9f67b9 작성 10:38:10Z → 자동 수집 a454486 커밋 10:40:02Z → 사전 등록·정정 커밋 10:41:52Z → 리포트 6eb053b 커밋 10:43:27Z.',
      },
      note: '사전 등록 시점 데이터 스냅숏 고정. fileSha256 = .json.gz 파일 자체의 SHA-256, sha256/jsonSha256 = 압축 해제한 JSON 바이트의 SHA-256(패리티 검증 기준값).',
    },
    runtime: {
      script: 'tools/r36_l0_band_backtest.mjs',
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      runAt: new Date().toISOString(),
      input: btArgIdx >= 0 ? path.relative(ROOT, BT_SOURCE) : SNAPSHOT_FILE,
      preregistrationCommit: PREREG_COMMIT,
      errataCommit: PREREG_ERRATA_COMMIT,
    },
    period: { evaluation: OOS, observations: 132, returnIntervals: 131, start: '2016-01-29', end: '2026-12-15', label: '역사적 탐색·재확인(표본외 아님) · 2016~2026 미국 강세·원화 약세 레짐 상한 · 2026-12 는 12/15 부분월(월말 판정 신호는 다음 거래일이 없어 미체결)' },
    strategy: 'L0 = legacy-excel(macro.seasons 3지표 국면 + targetsBySeason 원 배분표, C6 OFF, cycleCap 30%)',
    accounts: {
      'us-direct': { currency: 'USD', taxRate: 0.22, annualCap: null, dca: 1000, lump: 1000000, dcaUnit: 'USD/월', lumpUnit: 'USD' },
      'us-isa': { currency: 'KRW', taxRate: 0, annualCap: 20000000, dca: 1000000, lump: 10000000, dcaUnit: 'KRW/월', lumpUnit: 'KRW', note: '국내 상장 미국 ETF 원화 프록시 · 환노출 포함(구조 효과, 알파 아님) · 과세이연(taxRate 0)' },
    },
    costsBps: COSTS,
    rules: RULES.map((r) => ({ key: r.key, bandPp: r.bandPp, role: r.role })),
    bandRule: '월말 종가 판정 → 다음 거래일 종가 체결. |현재 비중 − 목표 비중| ≥ 밴드 폭인 자산만 목표로 복귀. 경계값(정확히 밴드 폭)은 이탈(발동).',
    turnover: '연 회전율(양방향 %) = (매수+매도) ÷ 평균 월말 평가액 ÷ 연수 × 100. 납입금 배분 매수 포함.',
    tax: 'us-direct 매도 실현차익 22% 즉시 과세 + 표의 세후 = 평가액 − 22%×max(0, 평가액 − 누적납입액) 청산 가정(보수적) · us-isa 과세이연(taxRate 0)',
    rounding: '표시: CAGR·XIRR 2자리, MDD 1자리(음수), Calmar 3자리(=CAGR 표시값 ÷ |MDD 표시값|, 35R 동일), 회전율 1자리, 최악3/5년 1자리, Sortino·UPI 3자리, 변동성 1자리, 최종자산 0자리. 게이트 비교는 표시값, 반올림 전 원시값은 raw 블록에 공개(엔진 반환 단위가치 6자리 위에서 계산).',
    formulas: {
      cagr: '(UV_last / UV_first)^(365.25/days) − 1 × 100 (단위가치=납입 제거)',
      xirr: '실제 납입일 현금흐름 + 최종 평가액 연율 IRR (이분법)',
      mdd: '일별 단위가치 최대 낙폭(peak→trough, 음수 %). |MDD| 를 위험 한도에 사용',
      calmar: 'CAGR(표시 2자리) ÷ |MDD(표시 1자리)|, 소수 3자리. 원시 Calmar = CAGR_raw ÷ |MDD_raw| 병기',
      sortino: 'CAGR_raw ÷ [sqrt((1/N)·Σ min(0, r_i)^2) × √12 × 100], N=131 월간 수익률, MAR=0, rf=0. 분모는 전체 N개월 목표 하방편차. 필수 병기 진단지표(게이트 아님)',
      upi: 'CAGR_raw ÷ sqrt((1/D)·Σ (UV_d/max_{j≤d}UV_j − 1)^2 × 100^2), 일별 단위가치 D일. 필수 병기 진단지표(게이트 아님)',
    },
    breakEven: {
      definition: '단순 손익분기(년) = 가상 1회 전환비용 C(%p) ÷ 연율 CAGR 우위 d(%p/년, raw). C=0%p이면 해당 없음(F-1), d≤0이면 회수 불가. 경로 기반: 시작일(2016-01-04)부터 매월 말 세후자산 상대 차이(±5%p ÷ 1%p − 1 × 100, %p)가 C%p 이상이 된 최초 월말까지의 기간(년). 끝까지 넘지 못하면 미회수.',
      hypotheticalCostsPct: HYPOTHETICAL_SWITCH_COSTS,
    },
    shadowNote: '사전 등록 이후 미관측 기간의 전진 섀도우 기록으로만 승격 여부 판정(최소 36개월, 36/48/60개월 판정, 조기 중단 6/12개월~). 이 파일의 역사 수치는 재확인용이며 승격 판정이 아니다.',
  },
  parity: {
    pass: parity.pass,
    checks: parityChecks.map((c) => ({ check: c.check, ok: c.ok, mismatches: Object.fromEntries(Object.entries(c.rows).filter(([, v]) => !v.match)) })),
    targetWeights: weightChecks,
  },
  results: {},
};

const l0SeasonLatest = LEGACY[Object.keys(LEGACY).filter((k) => k <= '2026-12').sort().pop()] || 'summer';
out.conditions.latestL0Season = l0SeasonLatest;

/* ---- 역사 재확인: 계좌별 × 규칙별 × 비용별 (DCA·거치식) ---- */
for (const id of ACCOUNTS) {
  const rec = { id, currency: BT.accounts[id].currency, rules: RULES.map((r) => r.key) };
  rec.latestTargets = BT.accounts[id].targetsBySeason[l0SeasonLatest];

  /* 주조건(DCA 10bp) + 보조 비용(DCA 25/50bp) */
  rec.main = {}; // DCA 10bp
  rec.costStress = { '10': {}, '25': {}, '50': {} };
  rec.lump = { '10': {}, '25': {}, '50': {} };
  for (const rule of RULES) {
    for (const c of COSTS) {
      const s = summarize(id, getSim(id, rule, { mode: 'dca', costBps: c }), { ...rule, mode: 'dca', costBps: c });
      rec.costStress[String(c)][rule.key] = stripInternal(s);
      const l = summarize(id, getSim(id, rule, { mode: 'lump', costBps: c }), { ...rule, mode: 'lump', costBps: c });
      rec.lump[String(c)][rule.key] = stripInternal(l);
      if (c === 10) rec.main[rule.key] = stripInternal(s);
    }
  }

  /* 월별 경로 — 단위가치·평가액·납입액(밴드별), 손익분기 경로 계산용 */
  rec.paths = {};
  for (const rule of RULES) {
    const sim = getSim(id, rule);
    rec.paths[rule.key] = sim.monthly.map((m) => ({ date: m.date, unitValue: m.unitValue, value: m.value, contributed: m.contributed }));
  }
  rec.mddWindow = {};
  for (const rule of RULES) {
    const sim = getSim(id, rule);
    rec.mddWindow[rule.key] = { peakDate: sim.mdd?.peakDate ?? null, troughDate: sim.mdd?.troughDate ?? null };
  }

  /* 차이(±5%p − 1%p) — 표시·원시 */
  const b1 = rec.main.band1;
  const b5 = rec.main.band5;
  rec.diffMain = {
    cagrPp: round(b5.cagr - b1.cagr, 2),
    xirrPp: round(b5.xirr - b1.xirr, 2),
    mddPp: round(b5.mdd - b1.mdd, 2), // 양수 = 도전의 낙폭이 얕음
    calmar: round(b5.calmar - b1.calmar, 3),
    turnoverPp: round(b5.turnover - b1.turnover, 1),
    sortino: round(b5.sortino - b1.sortino, 3),
    upi: round(b5.upi - b1.upi, 3),
    raw: {
      cagrPp: b5.raw.cagr - b1.raw.cagr,
      xirrPp: b5.raw.xirr - b1.raw.xirr,
      mddPp: b5.raw.mdd - b1.raw.mdd,
      calmar: b5.raw.calmar - b1.raw.calmar,
      turnoverPp: b5.raw.turnover - b1.raw.turnover,
      sortino: b5.raw.sortino != null && b1.raw.sortino != null ? b5.raw.sortino - b1.raw.sortino : null,
      upi: b5.raw.upi != null && b1.raw.upi != null ? b5.raw.upi - b1.raw.upi : null,
    },
  };

  /* 손익분기 보유기간 (사전 등록 §7-3) */
  const dRaw = b5.raw.cagr - b1.raw.cagr; // %p/년
  const simple = {
    actualSwitchCostPct: 0,
    actualStatus: '해당 없음(전환비용 0%p, F-1: 전환 시점 즉시 매매 없는 경우 한정)',
    cagrAdvantageRawPpPerYear: dRaw,
    hypothetical: {},
  };
  for (const C of HYPOTHETICAL_SWITCH_COSTS) {
    simple.hypothetical[String(C)] = dRaw > 0 ? { switchCostPct: C, breakEvenYears: C / dRaw, note: '가상 전환비용 기준 단순 C÷d' } : { switchCostPct: C, breakEvenYears: null, note: '회수 불가(우위 없음 d≤0)' };
  }
  /* 경로 기반: 매월 말 세후자산 상대 차이 */
  const afterTaxOf = (m) => (id === 'us-direct' ? m.value - 0.22 * Math.max(0, m.value - m.contributed) : m.value);
  const pathBand1 = rec.paths.band1;
  const pathBand5 = rec.paths.band5;
  const pathDiff = [];
  for (let i = 0; i < pathBand1.length; i += 1) {
    const a1 = afterTaxOf(pathBand1[i]);
    const a5 = afterTaxOf(pathBand5[i]);
    pathDiff.push({ date: pathBand1[i].date, afterTax1: a1, afterTax5: a5, diffPct: a1 > 0 ? (a5 / a1 - 1) * 100 : null });
  }
  const firstReach = (threshold) => {
    for (const row of pathDiff) {
      if (row.diffPct != null && row.diffPct >= threshold) {
        return { reached: true, date: row.date, years: daysBetween('2016-01-04', row.date) / 365.25, diffPctAtReachRaw: row.diffPct };
      }
    }
    return { reached: false, date: null, years: null, label: '미회수' };
  };
  const pathBased = {
    cost0: firstReach(0),
    hypothetical: Object.fromEntries(HYPOTHETICAL_SWITCH_COSTS.map((C) => [String(C), firstReach(C)])),
    finalDiffPctRaw: pathDiff[pathDiff.length - 1].diffPct,
    everPositive: pathDiff.some((r) => r.diffPct != null && r.diffPct >= 0),
    path: pathDiff.map((r) => ({ date: r.date, diffPct: round(r.diffPct, 4) })),
  };
  rec.breakEven = { simple, pathBased };

  /* 역사 재확인용 게이트 G1~G6 (+G7 us-direct) — 판정 아님 */
  const eps = 1e-9;
  const gates = [];
  gates.push({ id: 'G1', label: 'CAGR·XIRR ≥ 1%p − 0.25%p', cagrDiff: round(b5.cagr - b1.cagr, 2), xirrDiff: round(b5.xirr - b1.xirr, 2), pass: b5.cagr >= b1.cagr - MARGIN_PP - eps && b5.xirr >= b1.xirr - MARGIN_PP - eps });
  gates.push({ id: 'G2', label: '|MDD| ≤ 30.0%', mdd: b5.mdd, pass: Math.abs(b5.mdd) <= ALLOWED_MDD + eps });
  gates.push({ id: 'G3', label: 'Calmar ≥ 1%p Calmar (P3 게이트 유지)', cand: b5.calmar, base: b1.calmar, rawDiff: b5.raw.calmar - b1.raw.calmar, pass: b5.calmar >= b1.calmar - eps });
  gates.push({ id: 'G4', label: '연 회전율(양방향) ≤ 50.0%', turnover: b5.turnover, pass: b5.turnover <= TURNOVER_CAP + eps });
  {
    const c25 = rec.costStress['25'].band5;
    const l25 = rec.costStress['25'].band1;
    const c50 = rec.costStress['50'].band5;
    const l50 = rec.costStress['50'].band1;
    gates.push({
      id: 'G5',
      label: '25bp·50bp 각각 CAGR·XIRR ≥ 1%p',
      at25: { cagrDiff: round(c25.cagr - l25.cagr, 2), xirrDiff: round(c25.xirr - l25.xirr, 2), cagrDiffRaw: c25.raw.cagr - l25.raw.cagr, xirrDiffRaw: c25.raw.xirr - l25.raw.xirr },
      at50: { cagrDiff: round(c50.cagr - l50.cagr, 2), xirrDiff: round(c50.xirr - l50.xirr, 2), cagrDiffRaw: c50.raw.cagr - l50.raw.cagr, xirrDiffRaw: c50.raw.xirr - l50.raw.xirr },
      pass: c25.cagr >= l25.cagr - eps && c25.xirr >= l25.xirr - eps && c50.cagr >= l50.cagr - eps && c50.xirr >= l50.xirr - eps,
    });
  }
  gates.push({ id: 'G6', label: '최악 롤링 3년(누적) ≥ 1%p − 1.0%p', cand: b5.worst3y, base: b1.worst3y, diff: round(b5.worst3y - b1.worst3y, 1), pass: b5.worst3y >= b1.worst3y - TAIL_MARGIN_PP - eps });
  rec.gateReference = { note: '역사 구간 재확인용 — 승격 판정 아님(사전 등록 §8-1). 게이트 비교는 표시 반올림 값 기준, 경계값 통과(≥/≤).', gates };

  /* 다중 시작연도(2016~2022) — us-direct 역사 참고 G7 */
  if (id === 'us-direct') {
    rec.multiStart = { band1: [], band5: [], band7: [] };
    for (let y = 2016; y <= 2022; y += 1) {
      for (const rule of RULES) {
        const s = summarize(id, getSim(id, rule, { start: `${y}-01-01`, end: OOS.end }), { ...rule, mode: 'dca', costBps: 10 });
        rec.multiStart[rule.key].push({ startYear: y, cagr: s.cagr, xirr: s.xirr, mdd: s.mdd, calmar: s.calmar, worst3y: s.worst3y, raw: { cagr: s.raw.cagr } });
      }
    }
    const median = (xs) => {
      const a = [...xs].sort((x, y) => x - y);
      const n = a.length;
      return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
    };
    const diffs = rec.multiStart.band5.map((x, i) => round(x.cagr - rec.multiStart.band1[i].cagr, 2));
    const med5 = median(rec.multiStart.band5.map((x) => x.cagr));
    const med1 = median(rec.multiStart.band1.map((x) => x.cagr));
    const g7 = { id: 'G7', label: '다중 시작연도(2016~2022) 중위수 ≥ 1%p−0.25%p & 최악 연도 ≥ −1.0%p (역사 참고)', medianCand: round(med5, 2), medianBase: round(med1, 2), perYearDiff: diffs, worstYearDiff: Math.min(...diffs), pass: med5 >= med1 - MARGIN_PP - eps && Math.min(...diffs) >= -TAIL_MARGIN_PP - eps };
    rec.gateReference.gates.push(g7);
  }
  rec.gateReference.failed = rec.gateReference.gates.filter((g) => !g.pass).map((g) => g.id);
  rec.gateReference.passAll = rec.gateReference.failed.length === 0;
  out.results[id] = rec;
}

/* ---- 계좌별 독립 판정 / 통합 참고(역사 재확인용) ---- */
const accountVerdicts = {};
for (const id of ACCOUNTS) {
  const r = out.results[id];
  accountVerdicts[id] = {
    failedGates: r.gateReference.failed,
    passAll: r.gateReference.passAll,
    primaryGatesPass: r.gateReference.gates.filter((g) => g.id !== 'G7').every((g) => g.pass),
  };
}
const bothPass = ACCOUNTS.every((id) => accountVerdicts[id].primaryGatesPass);
out.historicalReference = {
  only: '역사 구간(2016~2026)은 재확인용이다. 이미 35R에서 관측된 구간이므로 승격 판정·표본외 주장에 쓰지 않는다. 승격 여부는 사전 등록 이후 전진 섀도우 기록으로만 판정한다(data/r36-shadow-log.json).',
  accounts: accountVerdicts,
  allAccountsPassPrimaryGates: bothPass,
  conclusion: bothPass
    ? '역사 참고: 두 계좌 모두 G1~G6 충족 — 그러나 승격 아님(전진 섀도우 판정 대기). Sortino·UPI 병기 확인.'
    : `역사 참고: 한 계좌 이상 게이트 미달(${ACCOUNTS.filter((id) => !accountVerdicts[id].primaryGatesPass).map((id) => `${id}: ${accountVerdicts[id].failedGates.join(',')}`).join(' / ')}) — 개선·승격 표현 금지, 현행 1%p 유지·전진 섀도우가 승격 판정.`,
  noRetroactive: '이 기준을 35R의 S0·SR 판정에 소급 적용하지 않는다(35R E항).',
};

fs.writeFileSync(OUT, JSON.stringify(out, null, 1));

/* ---------- 콘솔 요약 ---------- */
const fmt = (r) => `CAGR ${p2(r.cagr)}% · XIRR ${p2(r.xirr)}% · MDD ${p2(r.mdd)}% · Calmar ${r.calmar} · Sortino ${r.sortino} · UPI ${r.upi} · 회전 ${r.turnover}% · 최악3y ${p2(r.worst3y)}% · 최종 ${r.value} (세후 ${r.afterTax})`;
console.log('[패리티]', parity.pass ? '통과' : '실패');
for (const c of parityChecks) console.log(`  ${c.ok ? '✓' : '✗'} ${c.check}`);
for (const id of ACCOUNTS) {
  const rec = out.results[id];
  console.log(`\n■ ${id} (${rec.main.band1.window.start} ~ ${rec.main.band1.window.end}) · DCA · 10bp`);
  for (const rule of RULES) console.log(`  ${rule.key.padEnd(5)} ${fmt(rec.main[rule.key])}`);
  console.log('  차이(band5−band1):', JSON.stringify(rec.diffMain));
  console.log('  비용 스트레스(band1 / band5 CAGR·XIRR):');
  for (const c of COSTS) {
    const a = rec.costStress[String(c)].band1;
    const b = rec.costStress[String(c)].band5;
    const s = rec.costStress[String(c)].band7;
    console.log(`    ${c}bp: 1%p ${a.cagr}%/${a.xirr}% · ±5%p ${b.cagr}%/${b.xirr}% · ±7%p ${s.cagr}%/${s.xirr}%`);
  }
  console.log('  거치식 10bp:', Object.fromEntries(RULES.map((r) => [r.key, `CAGR ${rec.lump['10'][r.key].cagr}% XIRR ${rec.lump['10'][r.key].xirr}% MDD ${rec.lump['10'][r.key].mdd}% Calmar ${rec.lump['10'][r.key].calmar}`])));
  console.log('  역사 참고 게이트:', rec.gateReference.gates.map((g) => `${g.id}:${g.pass ? '✓' : '✗'}`).join(' '), '· 미달:', rec.gateReference.failed.join(',') || '없음');
  console.log('  손익분기(단순):', rec.breakEven.simple.actualStatus, '· 가상:', JSON.stringify(Object.fromEntries(Object.entries(rec.breakEven.simple.hypothetical).map(([c, v]) => [c, v.breakEvenYears == null ? '회수 불가' : `${round(v.breakEvenYears, 3)}년`]))));
  console.log('  손익분기(경로): C=0', rec.breakEven.pathBased.cost0.reached ? `${rec.breakEven.pathBased.cost0.date} (${round(rec.breakEven.pathBased.cost0.years, 2)}년)` : '미회수', '· 최종 차이', round(rec.breakEven.pathBased.finalDiffPctRaw, 3), '%p');
}
console.log('\n[역사 참고 결론]', out.historicalReference.conclusion);
console.log(`→ ${path.relative(ROOT, OUT)}`);
