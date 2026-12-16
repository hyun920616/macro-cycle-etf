#!/usr/bin/env node
/**
 * tools/r36_shadow_log.mjs — 36R 전진 섀도우 기록 (L0 밴드 1%p vs ±5%p)
 *
 * docs/r36-preregistration.md §8의 규칙을 그대로 따른다.
 *  - 기준점: 2026-12-15 종가(사전 등록 커밋 직전 마지막 데이터). 섀도우 계산은 2026-12-16(다음 거래일)부터.
 *  - 관측: 사전 등록 이후 첫 월말(2026-12-31)을 O0(앵커)로, 이후 완료된 월말마다 O1, O2, … 기록.
 *  - 최소 36개월 관측 후 36/48/60개월에만 승격 게이트 G1~G6 판정(두 계좌 모두·모든 게이트).
 *  - 조기 중단: 6개월~ |MDD|>30% 또는 |MDD| 격차 ≥3.0%p / 12개월~ 누적 TWR 격차 ≤ −2.0%p (한 계좌라도).
 *  - 실패(조기 중단·60개월 미달) → 현행 1%p 유지, 기준 완화·재심사 금지.
 *  - 기록 전용: 앱 코드·1번 탭 실전 비중·엔진(legacy-excel)을 바꾸지 않는다.
 *
 * 사용:
 *   node tools/r36_shadow_log.mjs --status   # 현재 기록 상태 읽기(파일 수정 없음)
 *   node tools/r36_shadow_log.mjs            # data/backtest.json 기준으로 관측 갱신 → data/r36-shadow-log.json
 *   node tools/r36_shadow_log.mjs --init     # 템플릿이 없을 때만 생성
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { simulate } from '../engine/backtest.js';
import { resolveRoles } from '../engine/filters.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const BT_PATH = path.join(ROOT, 'data', 'backtest.json');
const LOG_PATH = path.join(ROOT, 'data', 'r36-shadow-log.json');

const PREREG = { doc: 'docs/r36-preregistration.md', commit: '8e5842b', errataCommit: 'a9f67b9', registeredAt: '2026-12-16' };
const BASELINE = '2026-12-15';
const ACCOUNTS = ['us-direct', 'us-isa'];
const BAND_CURRENT = 1;
const BAND_CHALLENGER = 5;
const COSTS = [10, 25, 50];
const BASE_COST = 10;
const CAP = { 'us-direct': 30, 'us-isa': 30 };
const DCA_AMOUNT = { 'us-direct': 1000, 'us-isa': 1000000 };
const ALLOWED_MDD = 30.0;
const MARGIN_PP = 0.25;
const TAIL_MARGIN_PP = 1.0;
const TURNOVER_CAP = 50.0;
const EARLY = { drawdownMinObs: 6, drawdownGapPp: 3.0, cumulativeMinObs: 12, cumulativeGapPp: 2.0 };
const SHADOW = { minObservationMonths: 36, evaluationMonths: [36, 48, 60], maxMonths: 60 };

const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
function daysBetween(a, b) {
  return (new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000;
}

function loadData() {
  return JSON.parse(fs.readFileSync(BT_PATH, 'utf8'));
}

let BT_CACHE = null;
function getBT() {
  if (!BT_CACHE) BT_CACHE = loadData();
  return BT_CACHE;
}

function newTemplate(builtAt) {
  return {
    kind: 'r36-shadow-log',
    version: 1,
    createdAt: new Date().toISOString(),
    preregistration: PREREG,
    comparison: {
      current: 'L0 밴드 1%p (현행)',
      challenger: 'L0 밴드 ±5%p (도전)',
      sensitivityNotRecorded: '±7%p 는 선택 불가 민감도 — 섀도우 승격 기록에 쓰지 않는다',
    },
    baseline: { date: BASELINE, dataBuiltAt: builtAt || null, note: '사전 등록 커밋(8e5842b) 직전 마지막 데이터 관측. 섀도우 계산은 2026-12-16(다음 거래일)부터. 2026-12-31 월말(O0)이 앵커.' },
    parameters: {
      accounts: ACCOUNTS,
      currency: { 'us-direct': 'USD', 'us-isa': 'KRW' },
      taxRate: { 'us-direct': 0.22, 'us-isa': 0 },
      dcaAmount: DCA_AMOUNT,
      costBps: COSTS,
      baseCostBps: BASE_COST,
      cycleCapPct: CAP,
      mode: 'dca',
      strategy: 'L0 legacy-excel (macro.seasons + targetsBySeason, C6 OFF)',
    },
    thresholds: {
      source: 'docs/r36-preregistration.md §6-3·§8-4·§8-5',
      minObservationMonths: SHADOW.minObservationMonths,
      evaluationMonths: SHADOW.evaluationMonths,
      maxMonths: SHADOW.maxMonths,
      gates: {
        G1: 'DCA·10bp CAGR·XIRR ≥ 1%p − 0.25%p (각 계좌)',
        G2: '|MDD| ≤ 30.0% (각 계좌)',
        G3: 'Calmar(표시 3자리) ≥ 1%p Calmar (P3 게이트 유지·교체 금지)',
        G4: '연 회전율(양방향) ≤ 50.0%',
        G5: '25bp·50bp 각각 CAGR·XIRR ≥ 1%p',
        G6: '최악 롤링 3년(36개월 누적) ≥ 1%p − 1.0%p',
        diagnostics: 'Sortino·UPI·Sharpe·연변동성·최악 5년·최장 수중기간·회복 개월·거래 건수·실현세금 — 필수 병기(게이트 아님)',
      },
      earlyStop: {
        drawdownMinObs: EARLY.drawdownMinObs,
        drawdownAbsolutePct: ALLOWED_MDD,
        drawdownGapPp: EARLY.drawdownGapPp,
        cumulativeMinObs: EARLY.cumulativeMinObs,
        cumulativeGapPp: EARLY.cumulativeGapPp,
        note: '한 계좌라도 조건 해당 시 즉시 조기 중단(실패) → 현행 1%p 유지, 기준 완화·재심사·기간 연장 금지',
      },
      combined: '두 계좌 모두 모든 게이트(G1~G6)를 동시에 충족해야 승격 후보. 한 계좌라도 미달이면 승격 후보 아님·개선 표현 금지·현행 1%p 유지. 승격 후보 판정도 실전 변경 아님(37R 검수+사용자 확인).',
      promotionMarginPp: MARGIN_PP,
      allowedMddPct: ALLOWED_MDD,
      turnoverCapPct: TURNOVER_CAP,
      tailMarginPp: TAIL_MARGIN_PP,
    },
    status: '관측 대기(기준점 2026-12-15, 사전 등록 이후 미관측 기간 데이터 없음)',
    observationCount: 0,
    anchor: null,
    observations: [],
    evaluations: [],
    earlyStop: null,
    final: null,
  };
}

function accountFor(id, costBps, data) {
  const A = data.accounts[id];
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

/** 섀도우 시작(2026-12-16) 이후 ~ 관측일(obsDate)까지의 지표. */
function shadowMetrics(id, bandPp, costBps, obsDate, startDate) {
  const data = getBT();
  const A = data.accounts[id];
  const acc = accountFor(id, costBps, data);
  const sim = simulate({
    dates: A.dates,
    prices: A.prices,
    account: acc,
    seasons: data.macro.seasons,
    config: {
      mode: 'dca',
      amount: DCA_AMOUNT[id],
      start: startDate,
      end: obsDate,
      bandPp,
      pause: { enabled: false, triggerDrawdownPct: 15, durationMonths: 12 },
      withStarts: false,
      cycleCapPct: CAP[id],
    },
  });
  const monthly = sim.monthly;
  const m0 = monthly[0];
  const m1 = monthly[monthly.length - 1];
  const intervals = monthly.length - 1; // O0 → O1 … 월간 수익률 구간 수
  const days = Math.max(daysBetween(m0.date, m1.date), 1e-9);
  let cagrRaw = null;
  if (intervals >= 1 && m0.unitValue > 0) {
    const yrs = Math.max(days / 365.25, 1 / 365.25);
    cagrRaw = ((m1.unitValue / m0.unitValue) ** (1 / yrs) - 1) * 100;
  }
  const cagr = round(cagrRaw, 2);
  const xirrRaw = irrRaw(sim.cashFlows, sim.value, sim.end);
  const xirr = round(xirrRaw, 2);

  /* MDD — 엔진 maxDrawdown(일별 단위가치, 시작~관측일) 소수 1자리 */
  const mdd = sim.mdd?.pct ?? null;
  const calmar = cagr != null && mdd ? round(cagr / Math.abs(mdd), 3) : null;

  /* Sortino — MAR 0, 전체 N개월 목표 하방편차 */
  const rets = [];
  for (let i = 1; i < monthly.length; i += 1) {
    const a = monthly[i - 1].unitValue;
    const b = monthly[i].unitValue;
    if (a > 0) rets.push(b / a - 1);
  }
  let sortino = null;
  let downsideDeviation = null;
  if (rets.length >= 2) {
    let sq = 0;
    for (const r of rets) {
      const neg = Math.min(0, r);
      sq += neg * neg;
    }
    downsideDeviation = Math.sqrt(sq / rets.length) * Math.sqrt(12) * 100;
    if (cagrRaw != null && downsideDeviation > 0) sortino = cagrRaw / downsideDeviation;
  }

  /* UPI — 일별 단위가치 Ulcer Index */
  let ulcerIndex = null;
  let upi = null;
  if (sim.dailyUnit && sim.dailyUnit.length) {
    let peak = sim.dailyUnit[0];
    let sq = 0;
    for (let i = 0; i < sim.dailyUnit.length; i += 1) {
      if (sim.dailyUnit[i] > peak) peak = sim.dailyUnit[i];
      const ddPct = peak > 0 ? (sim.dailyUnit[i] / peak - 1) * 100 : 0;
      sq += ddPct * ddPct;
    }
    ulcerIndex = Math.sqrt(sq / sim.dailyUnit.length);
    if (cagrRaw != null && ulcerIndex > 0) upi = cagrRaw / ulcerIndex;
  }

  /* 최악 롤링 3년(36개월 누적) — 36개 구간 이상일 때만 */
  let worst3y = null;
  if (monthly.length >= 37) {
    for (let i = 36; i < monthly.length; i += 1) {
      const a = monthly[i - 36].unitValue;
      const b = monthly[i].unitValue;
      if (!(a > 0)) continue;
      const r = (b / a - 1) * 100;
      if (worst3y == null || r < worst3y) worst3y = r;
    }
  }

  /* 회전율(양방향, 연환산) — 35R 정의 */
  const meanValue = monthly.reduce((s, m) => s + (m.value || 0), 0) / Math.max(1, monthly.length);
  const turnoverRaw = (sim.turnover / Math.max(1, meanValue) / Math.max(0.5, sim.years)) * 100;

  const cumulativeTwrPct = intervals >= 1 && m0.unitValue > 0 ? (m1.unitValue / m0.unitValue - 1) * 100 : 0;
  return {
    bandPp,
    costBps,
    observationDate: obsDate,
    window: { from: m0.date, to: m1.date },
    intervals,
    unitValueLast: m1.unitValue,
    cumulativeTwrPct: round(cumulativeTwrPct, 4),
    cagr,
    xirr,
    mdd,
    mddPeak: sim.mdd?.peakDate ?? null,
    mddTrough: sim.mdd?.troughDate ?? null,
    calmar,
    sortino: round(sortino, 3),
    upi: round(upi, 3),
    ulcerIndex: round(ulcerIndex, 2),
    downsideDeviation: round(downsideDeviation, 4),
    worst3y: round(worst3y, 1),
    turnover: round(turnoverRaw, 1),
    value: round(sim.value, 0),
    contributed: round(sim.contributed, 0),
    trades: sim.trades,
    realizedTax: round(sim.realizedTax, 0),
    raw: { cagr: cagrRaw, xirr: xirrRaw, mdd, calmar: cagrRaw != null && mdd ? cagrRaw / Math.abs(mdd) : null, sortino, upi, turnover: turnoverRaw, cumulativeTwrPct },
  };
}

/** 관측 행 하나 계산: 두 계좌 × 두 규칙(10bp) + 25/50bp 는 평가 시점에만. */
function buildObservation(log, data, obsDate, observationNo, startDate, isEvaluation) {
  const row = { observation: observationNo, date: obsDate, month: obsDate.slice(0, 7), isAnchor: observationNo === 0, accounts: {} };
  for (const id of ACCOUNTS) {
    const metrics = {};
    for (const cost of isEvaluation ? COSTS : [BASE_COST]) {
      metrics[`band1_${cost}bp`] = shadowMetrics(id, BAND_CURRENT, cost, obsDate, startDate);
      metrics[`band5_${cost}bp`] = shadowMetrics(id, BAND_CHALLENGER, cost, obsDate, startDate);
    }
    const m1 = metrics[`band1_${BASE_COST}bp`];
    const m5 = metrics[`band5_${BASE_COST}bp`];
    row.accounts[id] = {
      band1: m1,
      band5: m5,
      diff: {
        cagrPp: round((m5.cagr ?? 0) - (m1.cagr ?? 0), 2),
        xirrPp: round((m5.xirr ?? 0) - (m1.xirr ?? 0), 2),
        mddPp: round((m5.mdd ?? 0) - (m1.mdd ?? 0), 2),
        calmar: round((m5.calmar ?? 0) - (m1.calmar ?? 0), 3),
        turnoverPp: round((m5.turnover ?? 0) - (m1.turnover ?? 0), 1),
        sortino: round((m5.sortino ?? 0) - (m1.sortino ?? 0), 3),
        upi: round((m5.upi ?? 0) - (m1.upi ?? 0), 3),
        cumulativeTwrGapPp: round((m5.cumulativeTwrPct ?? 0) - (m1.cumulativeTwrPct ?? 0), 4),
      },
      costStress: isEvaluation
        ? {
            '25bp': { band1: metrics[`band1_25bp`], band5: metrics[`band5_25bp`] },
            '50bp': { band1: metrics[`band1_50bp`], band5: metrics[`band5_50bp`] },
          }
        : undefined,
    };
  }
  return row;
}

/** 조기 중단 조건 점검 (§8-5). 관측 k(앵커 O0=0, 월간 구간 수) 기준. */
function checkEarlyStop(row, k) {
  const triggers = [];
  if (k >= EARLY.drawdownMinObs) {
    for (const id of ACCOUNTS) {
      const a = row.accounts[id];
      const m5 = Math.abs(a.band5.mdd ?? 0);
      const m1 = Math.abs(a.band1.mdd ?? 0);
      if (m5 > ALLOWED_MDD + 1e-9) {
        triggers.push({ code: 'a', account: id, reason: `절대 낙폭 한도 위반 |MDD(±5%p)| ${m5}% > ${ALLOWED_MDD}%`, value: m5, threshold: ALLOWED_MDD });
      }
      if (m5 - m1 >= EARLY.drawdownGapPp - 1e-9) {
        triggers.push({ code: 'b', account: id, reason: `낙폭 악화 |MDD(±5%p)|−|MDD(1%p)| = ${round(m5 - m1, 1)}%p ≥ ${EARLY.drawdownGapPp}%p`, value: round(m5 - m1, 2), threshold: EARLY.drawdownGapPp });
      }
    }
  }
  if (k >= EARLY.cumulativeMinObs) {
    for (const id of ACCOUNTS) {
      const a = row.accounts[id];
      const gap = (a.band5.cumulativeTwrPct ?? 0) - (a.band1.cumulativeTwrPct ?? 0);
      if (gap <= -EARLY.cumulativeGapPp + 1e-9) {
        triggers.push({ code: 'c', account: id, reason: `누적 성과 이탈 ±5%p−1%p = ${round(gap, 2)}%p ≤ −${EARLY.cumulativeGapPp}%p`, value: round(gap, 4), threshold: -EARLY.cumulativeGapPp });
      }
    }
  }
  return triggers;
}

/** 승격 게이트 G1~G6 (§8-4). 두 계좌 각각, 모든 게이트 동시 충족만 승격 후보. */
function evaluateGates(row) {
  const eps = 1e-9;
  const accounts = {};
  for (const id of ACCOUNTS) {
    const a = row.accounts[id];
    const b1 = a.band1;
    const b5 = a.band5;
    const c25_1 = a.costStress['25bp'].band1;
    const c25_5 = a.costStress['25bp'].band5;
    const c50_1 = a.costStress['50bp'].band1;
    const c50_5 = a.costStress['50bp'].band5;
    const gates = [];
    gates.push({ id: 'G1', pass: b5.cagr != null && b1.cagr != null && b5.cagr >= b1.cagr - MARGIN_PP - eps && b5.xirr != null && b1.xirr != null && b5.xirr >= b1.xirr - MARGIN_PP - eps, cagrDiff: round((b5.cagr ?? 0) - (b1.cagr ?? 0), 2), xirrDiff: round((b5.xirr ?? 0) - (b1.xirr ?? 0), 2) });
    gates.push({ id: 'G2', pass: Math.abs(b5.mdd ?? 0) <= ALLOWED_MDD + eps, mdd: b5.mdd });
    gates.push({ id: 'G3', pass: b5.calmar != null && b1.calmar != null && b5.calmar >= b1.calmar - eps, cand: b5.calmar, base: b1.calmar });
    gates.push({ id: 'G4', pass: b5.turnover != null && b5.turnover <= TURNOVER_CAP + eps, turnover: b5.turnover });
    gates.push({
      id: 'G5',
      pass: c25_5.cagr >= c25_1.cagr - eps && c25_5.xirr >= c25_1.xirr - eps && c50_5.cagr >= c50_1.cagr - eps && c50_5.xirr >= c50_1.xirr - eps,
      at25: { cagrDiff: round(c25_5.cagr - c25_1.cagr, 2), xirrDiff: round(c25_5.xirr - c25_1.xirr, 2) },
      at50: { cagrDiff: round(c50_5.cagr - c50_1.cagr, 2), xirrDiff: round(c50_5.xirr - c50_1.xirr, 2) },
    });
    gates.push({ id: 'G6', pass: b5.worst3y != null && b1.worst3y != null && b5.worst3y >= b1.worst3y - TAIL_MARGIN_PP - eps, cand: b5.worst3y, base: b1.worst3y });
    accounts[id] = { gates, failed: gates.filter((g) => !g.pass).map((g) => g.id), passAll: gates.every((g) => g.pass) };
  }
  const passed = ACCOUNTS.every((id) => accounts[id].passAll);
  return { accounts, allAccountsPass: passed };
}

function updateLog() {
  const data = loadData();
  BT_CACHE = data;
  let log;
  if (fs.existsSync(LOG_PATH)) log = JSON.parse(fs.readFileSync(LOG_PATH, 'utf8'));
  else log = newTemplate(data.meta?.builtAt || null);

  if (log.final || log.status?.startsWith('조기 중단') || log.status === '종결(실패)') return { log, changed: false, note: '이미 종결된 섀도우 기록 — 갱신하지 않음' };

  const dates = data.accounts['us-direct'].dates;
  const startIdx = dates.findIndex((d) => d > BASELINE);
  if (startIdx < 0) {
    log.status = '관측 대기(기준점 2026-12-15, 사전 등록 이후 미관측 기간 데이터 없음)';
    log.baseline.dataBuiltAt = data.meta?.builtAt || log.baseline.dataBuiltAt;
    fs.writeFileSync(LOG_PATH, JSON.stringify(log, null, 1));
    return { log, changed: false, newObs: 0, note: '기준점 이후 데이터 없음(관측 0개월)' };
  }
  const startDate = dates[startIdx];
  if (!log.baseline.shadowStart) log.baseline.shadowStart = startDate;

  /* 완료된 월말만 관측으로 센다: 다음 달 데이터가 존재하는 달의 마지막 거래일.
     사전 등록 이후 첫 완료 월말(2026-12-31)이 O0(앵커), 그 뒤부터 O1, O2, … */
  const monthLastIdx = new Map();
  dates.forEach((d, i) => {
    if (d <= BASELINE) return;
    const mk = d.slice(0, 7);
    monthLastIdx.set(mk, i); // 오름차순이므로 마지막 인덱스가 그 달 마지막 거래일
  });
  const monthsAll = [...monthLastIdx.keys()].sort();
  const completedMonths = monthsAll.filter((mk) => monthsAll.some((m) => m > mk));
  const obsDates = [];
  for (const mk of completedMonths) {
    const idx = monthLastIdx.get(mk);
    const d = dates[idx];
    // 그 달의 마지막 거래일 직후에 다음 달 데이터가 있는지(=월이 완료됐는지) 확인
    if (idx + 1 < dates.length && dates[idx + 1].slice(0, 7) > mk) obsDates.push(d);
  }
  if (obsDates.length === 0) {
    log.status = '관측 대기(기준점 2026-12-15, 사전 등록 이후 미관측 기간 데이터 없음)';
    log.baseline.dataBuiltAt = data.meta?.builtAt || log.baseline.dataBuiltAt;
    fs.writeFileSync(LOG_PATH, JSON.stringify(log, null, 1));
    return { log, changed: false, newObs: 0, note: '완료된 월말 관측 없음(관측 0개월)' };
  }

  /* 기존 관측 유지, 새 관측만 추가 */
  let newObs = 0;
  for (let oi = 0; oi < obsDates.length; oi += 1) {
    const obsDate = obsDates[oi];
    const observationNo = oi; // O0 = 앵커
    const k = observationNo; // 앵커 이후 월간 수익률 구간 수
    const isEvaluation = SHADOW.evaluationMonths.includes(k);
    if (log.observations.some((o) => o.date === obsDate)) continue;
    const row = buildObservation(log, data, obsDate, observationNo, startDate, isEvaluation);
    const triggers = checkEarlyStop(row, k);
    row.earlyStopCheck = { observation: k, triggers, triggered: triggers.length > 0 };
    log.observations.push(row);
    newObs += 1;
    if (observationNo === 0) log.anchor = { date: obsDate, month: obsDate.slice(0, 7), note: '사전 등록 이후 첫 월말 앵커(O0). 관측 개월 수는 이 앵커 이후 월간 수익률 구간 수.' };

    if (triggers.length > 0) {
      log.earlyStop = { observation: k, date: obsDate, triggers };
      log.status = '조기 중단(실패) — 현행 1%p 유지';
      log.final = { type: 'early_stop_failed', observation: k, date: obsDate, note: '기준 완화·재심사·기간 연장 금지(사전 등록 §8-5). 실전 비중·코드 불변.' };
      break;
    }
    if (isEvaluation) {
      const ev = evaluateGates(row);
      const evaluation = { observation: k, date: obsDate, ...ev, verdict: ev.allAccountsPass ? '승격 후보' : '미달' };
      log.evaluations.push(evaluation);
      if (ev.allAccountsPass) {
        log.status = '승격 후보(37R 검수·사용자 확인 필요)';
        log.final = { type: 'promotion_candidate', observation: k, date: obsDate, note: '승격 후보 판정 — 실전 규칙 변경은 별도 라운드(37R 단톡방 검수+사용자 확인)에서만. 그때까지 1번 탭 실전 1%p 유지.' };
        break;
      }
      if (k >= SHADOW.maxMonths) {
        log.status = '종결(실패) — 60개월 미달, 현행 1%p 유지';
        log.final = { type: 'max_months_failed', observation: k, date: obsDate, failed: ev.accounts };
        break;
      }
    }
  }

  log.observationCount = Math.max(0, log.observations.length - (log.observations.some((o) => o.observation === 0) ? 1 : 0));
  if (!log.final) {
    const lastObs = log.observationCount;
    if (lastObs < SHADOW.minObservationMonths) {
      log.status = `관측 중(${lastObs}개월 / 최소 ${SHADOW.minObservationMonths}개월, 조기 중단 점검 중)`;
    } else {
      log.status = `관측 중(${lastObs}개월, 다음 판정 ${SHADOW.evaluationMonths.find((m) => m > lastObs) ?? '없음'})`;
    }
  }
  fs.writeFileSync(LOG_PATH, JSON.stringify(log, null, 1));
  return { log, changed: newObs > 0, newObs };
}

function printStatus() {
  const data = loadData();
  const log = fs.existsSync(LOG_PATH) ? JSON.parse(fs.readFileSync(LOG_PATH, 'utf8')) : newTemplate(data.meta?.builtAt || null);
  const dates = data.accounts['us-direct'].dates;
  const after = dates.filter((d) => d > BASELINE);
  console.log('=== 36R 전진 섀도우 상태 ===');
  console.log('사전 등록:', log.preregistration.doc, `커밋 ${log.preregistration.commit}` + (log.preregistration.errataCommit ? ` (정정 ${log.preregistration.errataCommit})` : ''));
  console.log('비교:', log.comparison.current, 'vs', log.comparison.challenger, '(±7%p 기록 안 함)');
  console.log('기준점:', log.baseline.date, '· 데이터 builtAt:', data.meta?.builtAt || '?');
  console.log('기준점 이후 데이터 일수:', after.length, after.length ? `(${after[0]} ~ ${after[after.length - 1]})` : '(없음)');
  console.log('상태:', log.status);
  console.log('관측 개월 수:', log.observationCount, `(최소 ${log.thresholds.minObservationMonths}개월, 판정 월 ${log.thresholds.evaluationMonths.join('/')})`);
  console.log('관측 행:', log.observations.length, '· 앵커:', log.anchor?.date || '없음', '· 평가 기록:', log.evaluations.length);
  if (log.earlyStop) console.log('조기 중단:', JSON.stringify(log.earlyStop));
  if (log.final) console.log('최종:', JSON.stringify(log.final));
  console.log('규칙: 최소 36개월 후 36/48/60개월 판정 · 조기 중단 6개월~(MDD) / 12개월~(누적) · 두 계좌 모두 전 게이트 충족만 승격 후보');
}

export { shadowMetrics, checkEarlyStop, evaluateGates, newTemplate, updateLog };

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const args = process.argv.slice(2);
  if (args.includes('--status')) {
    printStatus();
  } else if (args.includes('--init')) {
    if (fs.existsSync(LOG_PATH)) {
      console.log('이미 존재:', path.relative(ROOT, LOG_PATH));
    } else {
      const data = loadData();
      fs.writeFileSync(LOG_PATH, JSON.stringify(newTemplate(data.meta?.builtAt || null), null, 1));
      console.log('생성:', path.relative(ROOT, LOG_PATH));
    }
  } else {
    const res = updateLog();
    console.log('갱신:', path.relative(ROOT, LOG_PATH), '· 새 관측:', res.newObs ?? 0, res.note ? `· ${res.note}` : '');
    printStatus();
  }
}
