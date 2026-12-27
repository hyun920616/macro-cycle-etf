#!/usr/bin/env node
/**
 * tools/r39_kr_c1_shadow_log.mjs — 39R C1(국내 2축 60/30/10) 전진 섀도우 전용 원장.
 *
 * docs/r39-kr-c1-preregistration.md 의 규칙을 그대로 따른다.
 *  - 대상: `kospi-isa` 단독. `069500` 60% + `114260` 30% + `423160` 10% 고정, ±5%p 밴드,
 *          DCA 100만원/월, 10bp, 세율 0(과세이연), cycleCap 없음.
 *  - 비교군: L0(현행 legacy-excel 12자산·cycleCap 35%) · W1 동일위험 정적 벤치마크 SR(α=0.30).
 *  - 시작: 38R 마지막 관측 거래일(2026-12-16) 다음 거래일. 앵커 O0 = 2026년 12월 마지막 거래일(기준 2026-12-31).
 *  - 관측: 앵커 이후 완료된 월말마다 O1, O2, … (O0 = 0개월).
 *  - 판정: 36개월 중간 심사 · 60개월 최종. 게이트 = Calmar(C1) ≥ Calmar(L0) · A1 · A3 · A4 · W1,
 *          R1~R4 병기. 36개월에 위기(단위가치 MDD ≤ −15.0%)가 없으면 A1·A4 미검증으로 기록하고 조기 승격 금지.
 *  - **40R 합의 B-1 ①~④(2026-12-17)**: 월말 마지막 거래일 검증 전 pending(12/30 오기·중복 방지),
 *    원장ID+YYYY-MM 중복 차단 · MDD 결측은 A1 미검증 · 진행 중 수중은 A4 미검증(우측 검열) ·
 *    **36개월 = 중간 안전성 점검(승격 판정 아님·원장 계속)**, 60개월 최종에서만 승격 후보·종결 ·
 *    결측 보류는 `heldAttempts` 로 확정과 분리(복구 시 그 달 확정 1건·추가 0건).
 *  - 조기 중단 이원화: (i) 운용 불가능 = 중단·재설계 / (ii) A1 −40.0% 돌파 = 승격 자격 상실·관측 계속.
 *          단순 성과 부진·기준점 리셋으로 중단하지 않는다.
 *  - 기록 전용: 1번 탭 실전 엔진·비중·주문·앱 UI·서비스워커, 36R 전진 섀도우, 37R·38R 원본을 바꾸지 않는다.
 *    이 스크립트는 36R 모듈을 import 하지 않고, 36R 파일을 읽거나 쓰지 않는다(전용 원장 `38R-kr-c1-shadow`).
 *
 * 사용:
 *   node tools/r39_kr_c1_shadow_log.mjs --status               # 현재 원장 상태 읽기(파일 수정 없음)
 *   node tools/r39_kr_c1_shadow_log.mjs                        # 관측 갱신 → data/r39-kr-c1-shadow-log.json
 *   node tools/r39_kr_c1_shadow_log.mjs --init                 # 원장이 없을 때만 초기 상태 생성
 *   node tools/r39_kr_c1_shadow_log.mjs --suspend="사유"        # (i) 운용 불가능 → 중단·재설계 기록
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { shadowSimulate as simulate } from './lib/shadow-simulate.mjs';
import { staticMix } from '../engine/portfolio.js';
import { resolveMonthEnds, diagnoseRecordedMonths, monthKeyOf, loadCalendar, calendarStamp } from './lib/month-end.mjs';
import { applyInputFreeze, buildInputFreeze, extendInputFreeze, verifyFreezeUnchanged } from './lib/ledger-input-freeze.mjs';
import { assertSeasonsReady } from './lib/season-table.mjs';
import { writeLedgerFile, assertLedgerWrite, LedgerWriteBlocked } from './lib/ledger-gate.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA_PATH = path.join(ROOT, 'data', 'backtest.json');
const DEFAULT_LOG_PATH = path.join(ROOT, 'data', 'r39-kr-c1-shadow-log.json');
/* 로드맵 90 0단계 — 모의 원장·드라이런을 위해 경로를 바꿔 끼울 수 있다(실제 원장 경로가 기본). */
let LOG_PATH = process.env.MCS_R39_LOG_PATH ? path.resolve(process.env.MCS_R39_LOG_PATH) : DEFAULT_LOG_PATH;
export function setLogPath(p) {
  LOG_PATH = p ? path.resolve(p) : DEFAULT_LOG_PATH;
}
export function getLogPath() {
  return LOG_PATH;
}
const BASELINE_PATH = path.join(ROOT, 'data', 'r39-kr-c1-shadow-baseline.json');

/* 사전 등록 — docs/r39-kr-c1-preregistration.md (선커밋, 성과 계산 전). */
const PREREG = { doc: 'docs/r39-kr-c1-preregistration.md', commit: '76c70cd', registeredAt: '2026-12-16' };
const LEDGER_ID = '38R-kr-c1-shadow';
const SCHEMA_REVISION = 'r39-kr-c1-shadow-v1';
const ACCOUNT_ID = 'kospi-isa';

/* 39R 합의 A·C항(2026-12-17) — 사전 등록 등급표 문구는 바꾸지 않고 운용 상태를 병기한다. */
const OPERATIONAL_STATUS = {
  label: '전진 검증 대상 · 실전 적용 미승인 · 실전 교체 미승인',
  preObservationPerformance: '검증 개시 전 — 성과 판정 불가',
  promotionApproved: false,
  liveReplacementApproved: false,
  since: '2026-12-17',
  basis: '39R 합의 A·C·E항',
  note: '실전 교체 승인이 아니다. 사전 등록 등급표 문구(승격 후보(위험 한도 충족))는 변경하지 않고 운용 상태만 병기한다.',
};
function r39WithOperationalStatus(status, observationCount) {
  const base = String(status ?? '').split(' · 전진 검증 대상')[0];
  const perf = observationCount === 0 ? ` · ${OPERATIONAL_STATUS.preObservationPerformance}` : '';
  return `${base} · ${OPERATIONAL_STATUS.label}${perf}`;
}

/* 시작점·앵커 — 38R 마지막 관측 거래일 다음 거래일 / 2026년 12월 마지막 거래일. */
const LAST_OBSERVED_BY_38R = '2026-12-16';
const ANCHOR_MONTH = '2026-12';
const ANCHOR_REFERENCE_DATE = '2026-12-31';

/* C1 고정 정의 — 38R `AXIS_MAIN`·`accountAxis` 그대로. */
const C1_KEYS = ['069500', '114260', '423160'];
const C1_TARGETS = { '069500': 60, '114260': 30, '423160': 10 };
const C1_ROLES = { '069500': 'CORE', '114260': 'DEFENSE', '423160': 'DEFENSE' };
const BAND_PP = 5;
const DCA_KRW = 1000000;

/* 비용·세제 — 주 조건 10bp, 스트레스 20bp·50bp(판정 시점에만). 세율은 계좌(0). */
const BASE_COST_BPS = 10;
const STRESS_COST_BPS = [20, 50];

/* L0(현행) — 1번 탭 실전 규칙 그대로, 12자산·cycleCap 35%. */
const L0_CYCLE_CAP = 35;

/* W1 동일위험 정적 벤치마크 — 38R §4-4가 C1에 고정한 SR(α=0.30). */
const BENCHMARK_ALPHA = 0.30;
const BENCHMARK_CYCLE_CAP = 35;

/* 사전 등록 문턱 — 결과를 보고 바꾸지 않는다. */
const LIMITS = { A1: 40.0, A3: -20.0, A4: 60.0 };
const REL_MARGIN = { R1_CAGR_PP: 0.25, R3_TAIL_PP: 1.0 };
const CRISIS_MDD_PCT = -15.0;
const CHECKPOINTS = { interim: 36, final: 60, maxObservationMonths: 60 };

/* 결측·무결성 규칙 — §3. */
const DATA_RULES = {
  maxConsecutiveMissingDays: 5,
  maxConsecutiveHeldMonths: 2,
  jumpWarnPct: 25,
  missingHandling: '결측 1거래일이라도 있으면 그 달은 관측으로 기록하지 않고 dataGaps에 남긴다(보간·대체 없음). 5거래일 연속 결측 또는 2개월 연속 보류 → 운용 불가능(i).',
};

/* 실거래 추적오차 — 진단·기록 전용(판정 미사용). */
const TRACKING = {
  formula: 'd_t = (1 + r_ledger,t)/(1 + r_ideal,t) − 1 · r_ideal,t = Σ w_i (P_i,t/P_i,t−1 − 1) (고정 60/30/10·실제 종가·현금·수수료 없음) · 연율화 = SD(d_t)×√12×100 (%p), 월 2개부터 · 평균 괴리 = mean(d_t)×12 (%p/년)',
  judgmentUse: false,
};

const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const daysBetween = (a, b) => (new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000;

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
function sha256Json(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
function gitHead() {
  try {
    return execSync('git rev-parse HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ *
 * 1. 데이터 — 실제 ETF 가격만 (합성 금리 금지)
 * ------------------------------------------------------------------ */

function loadData() {
  return JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
}

/** 원장 갱신에 쓰는 계좌(3자산) — 실제 종가만 쓴다. */
function r39AccountC1(account, costBps) {
  return {
    id: `${ACCOUNT_ID}-c1`,
    keys: [...C1_KEYS],
    roles: { ...C1_ROLES },
    targetsBySeason: null,
    costBps,
    taxRate: account.taxRate,
    lotSize: account.lotSize,
    annualCap: account.annualCap,
    currency: account.currency,
    limits: { cycleCap: null },
  };
}

/** L0(현행) — 12자산·국면 신호·cycleCap 35%. */
function r39AccountL0(account, costBps) {
  return {
    id: ACCOUNT_ID,
    keys: [...account.keys],
    roles: { ...account.roles },
    targetsBySeason: account.targetsBySeason,
    costBps,
    taxRate: account.taxRate,
    lotSize: account.lotSize,
    annualCap: account.annualCap,
    currency: account.currency,
    limits: { cycleCap: L0_CYCLE_CAP },
  };
}

/**
 * W1 벤치마크 가중치 — 38R `riskMatchedMix(0.30)` 산식 그대로.
 * S0(= targetsBySeason 4계절 단순평균)의 위험자산(CORE·CYCLE)을 α배로 줄이고,
 * 줄인 만큼을 S0 내부 방어 비율로 되돌린 고정 혼합. 사전 등록 시점에 계산해 원장에 고정한다.
 */
function r39BenchmarkWeights(account) {
  const staticWeights = staticMix(account.targetsBySeason);
  const risky = account.keys.filter((k) => account.roles[k] === 'CORE' || account.roles[k] === 'CYCLE');
  const defense = account.keys.filter((k) => !risky.includes(k));
  const riskySum = risky.reduce((s, k) => s + (staticWeights[k] || 0), 0);
  const defenseSum = defense.reduce((s, k) => s + (staticWeights[k] || 0), 0);
  const out = {};
  for (const k of risky) out[k] = round(BENCHMARK_ALPHA * (staticWeights[k] || 0), 6);
  for (const k of defense) out[k] = defenseSum > 0 ? round(((100 - BENCHMARK_ALPHA * riskySum) * (staticWeights[k] || 0)) / defenseSum, 6) : 0;
  return out;
}

/** 결측·점프 무결성 — 창(시작~관측일) 안에서만 센다. */
function r39DataIntegrity(account, startDate, endDate) {
  const out = { window: { start: startDate, end: endDate }, byKey: {}, missingDays: 0, consecutiveMissingMax: 0, jumpWarnCount: 0, lastDate: {} };
  for (const k of C1_KEYS) {
    const series = account.prices[k];
    let missing = 0;
    let run = 0;
    let runMax = 0;
    let jumps = 0;
    let last = null;
    let prev = null;
    for (let i = 0; i < account.dates.length; i += 1) {
      const d = account.dates[i];
      if (d < startDate || d > endDate) continue;
      const v = Number(series?.[i]);
      if (!(v > 0)) {
        missing += 1;
        run += 1;
        runMax = Math.max(runMax, run);
        continue;
      }
      run = 0;
      last = { date: d, price: v };
      if (prev && prev.price > 0) {
        const chg = (v / prev.price - 1) * 100;
        if (Math.abs(chg) > DATA_RULES.jumpWarnPct) jumps += 1;
      }
      prev = { date: d, price: v };
    }
    out.byKey[k] = { missingDays: missing, consecutiveMissingMax: runMax, jumpWarnCount: jumps, lastDate: last?.date ?? null, lastPrice: round(last?.price ?? null, 2) };
    out.missingDays += missing;
    out.consecutiveMissingMax = Math.max(out.consecutiveMissingMax, runMax);
    out.jumpWarnCount += jumps;
    out.lastDate[k] = last?.date ?? null;
  }
  out.clean = out.missingDays === 0;
  return out;
}

/* ------------------------------------------------------------------ *
 * 2. 지표 — §5 산식 (앵커~관측일 CAGR · 시작일~관측일 MDD · 고점 리셋 없음)
 * ------------------------------------------------------------------ */

function r39MonthReturns(monthly) {
  const out = [];
  for (let i = 1; i < monthly.length; i += 1) {
    const a = monthly[i - 1].unitValue;
    const b = monthly[i].unitValue;
    if (a > 0) out.push(b / a - 1);
  }
  return out;
}

/**
 * 최장 수중 — 월말 단위가치 기준 고점 미회복 최장 개월(30.44일 = 1개월).
 *
 * 40R 합의 B-1 ②: 마지막 달이 아직 고점 미회복이면 그 구간은 **진행 중(우측 검열)** 이다.
 *  예전에는 진행 중 구간을 완료 구간처럼 세어 40개월 ≤ 60개월 → A4 통과로 읽었다.
 *  이제 `ongoing: true` 로 표시하고, A4 는 그 상태를 '미검증'으로 적는다(기간 연장 우회 금지).
 */
function r39LongestUnderwater(monthly) {
  let peak = -Infinity;
  let peakI = 0;
  let best = { months: 0, from: null, to: null };
  for (let i = 0; i < monthly.length; i += 1) {
    const v = monthly[i].unitValue;
    if (v >= peak) {
      peak = v;
      peakI = i;
    } else {
      const months = daysBetween(monthly[peakI].date, monthly[i].date) / 30.44;
      if (months > best.months) best = { months: round(months, 1), from: monthly[peakI].date, to: monthly[i].date, peakDate: monthly[peakI].date };
    }
  }
  const lastI = monthly.length - 1;
  const ongoing = lastI >= 0 && monthly[lastI].unitValue < peak;
  const ongoingMonths = ongoing ? round(daysBetween(monthly[peakI].date, monthly[lastI].date) / 30.44, 1) : 0;
  const completeMonths = ongoing ? round(best.months, 1) : round(best.months, 1);
  return {
    months: Math.max(completeMonths, ongoingMonths),
    from: best.from ?? (ongoing ? monthly[peakI].date : null),
    to: ongoing ? monthly[lastI].date : best.to,
    completeMonths,
    ongoingMonths,
    ongoing,
    peakDate: ongoing ? monthly[peakI].date : best.peakDate ?? null,
    lastDate: monthly[lastI]?.date ?? null,
    rule: '진행 중(마지막 달 고점 미회복)이면 우측 검열 — A4 는 미검증으로 적고 승격 불가(40R B-1 ②).',
  };
}

/** 최악 롤링 n개월 누적 — 월말 단위가치. */
function r39RollingWorst(monthly, n) {
  let worst = null;
  for (let i = n; i < monthly.length; i += 1) {
    const a = monthly[i - n].unitValue;
    const b = monthly[i].unitValue;
    if (!(a > 0)) continue;
    const r = (b / a - 1) * 100;
    if (!worst || r < worst.pct) worst = { pct: round(r, 1), from: monthly[i - n].date, to: monthly[i].date, months: n };
  }
  return worst;
}

/** 실거래 추적오차 — 월별 구현 괴리(진단 전용). */
function r39TrackingError(monthly, prices, weights, keys) {
  const diffs = [];
  for (let i = 1; i < monthly.length; i += 1) {
    const d0 = monthly[i - 1].date;
    const d1 = monthly[i].date;
    let ideal = null;
    let totalWeight = 0;
    for (const k of keys) {
      const w = (weights[k] || 0) / 100;
      const map = prices[k]?.__map;
      if (!map) continue;
      const p0 = map.get(d0);
      const p1 = map.get(d1);
      if (!(p0 > 0) || !(p1 > 0)) continue;
      ideal = (ideal ?? 0) + w * (p1 / p0 - 1);
      totalWeight += w;
    }
    if (ideal == null || totalWeight <= 0) continue;
    const ledgerR = monthly[i - 1].unitValue > 0 ? monthly[i].unitValue / monthly[i - 1].unitValue - 1 : null;
    if (ledgerR == null) continue;
    diffs.push({ month: monthly[i].month, from: d0, to: d1, ledgerPct: round(ledgerR * 100, 4), idealPct: round(ideal * 100, 4), diffPct: round(((1 + ledgerR) / (1 + ideal) - 1) * 100, 4) });
  }
  if (diffs.length === 0) return { months: 0, annualizedPct: null, meanAnnualPct: null, series: [], formula: TRACKING.formula, judgmentUse: false };
  const xs = diffs.map((d) => d.diffPct / 100);
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const variance = xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length;
  return {
    months: diffs.length,
    annualizedPct: round(Math.sqrt(variance) * Math.sqrt(12) * 100, 2),
    meanAnnualPct: round(mean * 12 * 100, 2),
    formula: TRACKING.formula,
    judgmentUse: false,
    series: diffs,
  };
}

/** 지표 요약 — 한 전략의 창(시작~관측일) 결과. */
function r39Summarize(sim, { startDate, obsDate, priceMaps, weights, keys }) {
  const m = sim.monthly || [];
  const days = m.length > 1 ? daysBetween(m[0].date, m[m.length - 1].date) : 0;
  const cagrRaw = m.length > 1 && m[0].unitValue > 0 ? ((m[m.length - 1].unitValue / m[0].unitValue) ** (365.25 / Math.max(days, 1)) - 1) * 100 : null;
  const mddPctRaw = sim.mdd?.pct ?? null;
  const mddPct = mddPctRaw === 0 ? 0 : mddPctRaw;
  const meanValue = m.length ? m.reduce((s, x) => s + (x.value || 0), 0) / m.length : 0;
  const te = priceMaps ? r39TrackingError(m, priceMaps, weights, keys) : null;
  return {
    start: startDate,
    end: obsDate,
    observationMonths: Math.max(0, m.length - 1),
    cagr: round(cagrRaw, 2),
    xirr: round(sim.irr, 2),
    mdd: mddPct,
    mddPeak: sim.mdd?.peakDate ?? null,
    mddTrough: sim.mdd?.troughDate ?? null,
    mddRecoveryMonths: sim.mdd?.recoveryMonths ?? null,
    calmar: cagrRaw != null && mddPct ? round(round(cagrRaw, 2) / Math.abs(round(mddPct, 1)), 3) : null,
    worst36: r39RollingWorst(m, 36),
    underwater: r39LongestUnderwater(m),
    turnoverPct: meanValue > 0 ? round((sim.turnover / Math.max(1, meanValue) / Math.max(0.5, sim.years)) * 100, 1) : null,
    turnoverAmount: round(sim.turnover, 0),
    trades: sim.trades,
    value: sim.value,
    contributed: sim.contributed,
    realizedTax: round(sim.realizedTax, 0),
    lossVsContrib: sim.lossVsContrib ? { pct: sim.lossVsContrib.pct, date: sim.lossVsContrib.date } : null,
    unitValueLast: m.length ? m[m.length - 1].unitValue : null,
    trackingError: te,
    raw: { cagr: cagrRaw, mdd: mddPct, calmar: cagrRaw != null && mddPct ? cagrRaw / Math.abs(mddPct) : null },
  };
}

/* ------------------------------------------------------------------ *
 * 3. 전략 실행 — C1 · L0 · W1 (모두 같은 계좌·납입·밴드·비용)
 * ------------------------------------------------------------------ */

function sortedJson39(v) {
  if (Array.isArray(v)) return JSON.stringify(v.map((x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x)));
  if (v && typeof v === 'object') return JSON.stringify(Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])));
  return JSON.stringify(v ?? null);
}

/** C1·L0·W1 상태 패리티 — 보유량·현금·평단/세무 원가·미체결 주문·단위가치·비용(회전율)까지 모두 대조. */
export function r39StateParity(a, b) {
  if (!a || !b) return { ok: false, diffs: ['상태 없음'] };
  const diffs = [];
  const numDiff = (x, y, tol, name) => {
    if (!Number.isFinite(Number(x)) || !Number.isFinite(Number(y)) || Math.abs(Number(x) - Number(y)) > tol) diffs.push(`${name} ${x} ≠ ${y}`);
  };
  if (a.asOf !== b.asOf) diffs.push(`asOf ${a.asOf} ≠ ${b.asOf}`);
  numDiff(a.unitValue, b.unitValue, 1e-6, 'unitValue');
  numDiff(a.unitValueRaw ?? a.unitValue, b.unitValueRaw ?? b.unitValue, 1e-9, 'unitValueRaw');
  numDiff(a.peakUnit, b.peakUnit, 1e-9, 'peakUnit');
  numDiff(a.cash, b.cash, 1e-4, 'cash');
  numDiff(a.units, b.units, 1e-9, 'units');
  numDiff(a.contributed, b.contributed, 1e-4, 'contributed');
  numDiff(a.turnover, b.turnover, 1e-6, 'turnover');
  numDiff(a.trades, b.trades, 1e-9, 'trades');
  numDiff(a.realizedTax, b.realizedTax, 1e-6, 'realizedTax');
  for (const k of new Set([...Object.keys(a.shares ?? {}), ...Object.keys(b.shares ?? {})])) {
    numDiff(a.shares?.[k], b.shares?.[k], 1e-6, `shares.${k}`);
    numDiff(a.avgCost?.[k], b.avgCost?.[k], 1e-6, `avgCost.${k}`);
  }
  if (sortedJson39(a.pendingTarget ?? null) !== sortedJson39(b.pendingTarget ?? null)) diffs.push('pendingTarget 다름(미체결 주문)');
  if (sortedJson39(a.contributedByYear ?? {}) !== sortedJson39(b.contributedByYear ?? {})) diffs.push('contributedByYear 다름');
  if (JSON.stringify(a.cashFlows ?? []) !== JSON.stringify(b.cashFlows ?? [])) diffs.push(`cashFlows 다름(${(a.cashFlows ?? []).length} vs ${(b.cashFlows ?? []).length})`);
  /* firstMonth 는 구간 시작 월 메타데이터라 상태 스텝과 전체 재생에서 다르다 — 대조 제외. */
  return { ok: diffs.length === 0, diffs: diffs.slice(0, 12) };
}

function r39Run({ data, strategy, startDate, obsDate, costBps, benchmarkWeights, initialState = null }) {
  const account = data.accounts[ACCOUNT_ID];
  const config = {
    mode: 'dca',
    amount: DCA_KRW,
    start: startDate,
    end: obsDate,
    bandPp: BAND_PP,
    pause: { enabled: false, triggerDrawdownPct: 15, durationMonths: 12 },
    withStarts: false,
    ...(initialState ? { initialState } : {}),
  };
  if (strategy === 'C1') {
    return simulate({
      dates: account.dates,
      prices: account.prices,
      account: r39AccountC1(account, costBps),
      seasons: {},
      config: { ...config, fixedTargets: { ...C1_TARGETS }, cycleCapPct: null },
    });
  }
  if (strategy === 'L0') {
    return simulate({
      dates: account.dates,
      prices: account.prices,
      account: r39AccountL0(account, costBps),
      seasons: data.macro.seasons,
      config: { ...config, cycleCapPct: L0_CYCLE_CAP },
    });
  }
  if (strategy === 'W1') {
    return simulate({
      dates: account.dates,
      prices: account.prices,
      account: r39AccountL0(account, costBps),
      seasons: {},
      config: { ...config, fixedTargets: { ...benchmarkWeights }, cycleCapPct: BENCHMARK_CYCLE_CAP },
    });
  }
  throw new Error(`unknown strategy ${strategy}`);
}

function priceMapsFor(data) {
  const account = data.accounts[ACCOUNT_ID];
  const maps = {};
  for (const k of C1_KEYS) {
    const map = new Map();
    account.dates.forEach((d, i) => map.set(d, Number(account.prices[k]?.[i])));
    maps[k] = { __map: map };
  }
  return maps;
}

/* ------------------------------------------------------------------ *
 * 4. 판정 — 게이트 · 조기 중단 이원화 · 승격 (사전 등록 §6·§7)
 * ------------------------------------------------------------------ */

function r39GateSummary(row) {
  const { c1, l0, w1 } = row;
  const eps = 1e-9;
  const pass = (x) => x === true;
  const gates = [
    { id: 'Calmar-L0', pass: c1.calmar != null && l0.calmar != null ? c1.calmar >= l0.calmar - eps : null, c1: c1.calmar, l0: l0.calmar, rule: 'Calmar(C1) ≥ Calmar(L0) — 섀도우 구간·10bp·표시 3자리' },
    /* 40R B-1 ② — MDD 결측(null)을 0% 로 바꿔 통과시키지 않는다. 값이 없으면 미검증(null). */
    { id: 'A1', pass: c1.mdd == null ? null : Math.abs(c1.mdd) <= LIMITS.A1 + eps, value: c1.mdd, limit: LIMITS.A1, unverified: c1.mdd == null ? 'mdd_missing' : undefined, rule: '|MDD| ≤ 40.0% (납입 제거 일별 단위가치, 고점 리셋 없음) — 결측은 미검증' },
    { id: 'A3', pass: c1.worst36?.pct != null ? c1.worst36.pct >= LIMITS.A3 - eps : null, value: c1.worst36?.pct ?? null, limit: LIMITS.A3, rule: '최악 롤링 3년 ≥ −20.0%' },
    /* 40R B-1 ② — 진행 중 수중(우측 검열)은 완료 구간이 아니므로 A4 판정을 하지 않는다(미검증). */
    {
      id: 'A4',
      pass: c1.underwater?.months == null ? null : c1.underwater.ongoing === true ? null : c1.underwater.months <= LIMITS.A4 + eps,
      value: c1.underwater?.months ?? null,
      limit: LIMITS.A4,
      unverified: c1.underwater?.months == null ? 'underwater_missing' : c1.underwater.ongoing === true ? 'right_censored' : undefined,
      rule: '최장 수중 ≤ 60.0개월 — 60개월 판정 시점 수중 미회복은 미검증(우측 검열)·승격 불가',
    },
    { id: 'W1', pass: c1.calmar != null && w1.calmar != null ? c1.calmar >= w1.calmar - eps : null, c1: c1.calmar, w1: w1.calmar, rule: 'Calmar(C1) ≥ Calmar(W1 동일위험 정적 벤치마크)' },
  ];
  const relative = [
    { id: 'R1', pass: c1.cagr != null && l0.cagr != null ? c1.cagr >= l0.cagr - REL_MARGIN.R1_CAGR_PP - eps : null, value: round((c1.cagr ?? 0) - (l0.cagr ?? 0), 2), rule: 'CAGR(C1) ≥ CAGR(L0) − 0.25%p' },
    { id: 'R2', pass: c1.calmar != null && l0.calmar != null ? c1.calmar >= l0.calmar - eps : null, value: round((c1.calmar ?? 0) - (l0.calmar ?? 0), 3), rule: 'Calmar(C1) ≥ Calmar(L0)' },
    { id: 'R3', pass: c1.worst36?.pct != null && l0.worst36?.pct != null ? c1.worst36.pct >= l0.worst36.pct - REL_MARGIN.R3_TAIL_PP - eps : null, value: round((c1.worst36?.pct ?? 0) - (l0.worst36?.pct ?? 0), 1), rule: '최악 3년(C1) ≥ 최악 3년(L0) − 1.0%p' },
    { id: 'R4', pass: null, value: null, rule: '50bp 에서 R1·R2 유지(판정 시점에만 계산)' },
  ];
  const deciding = ['Calmar-L0', 'A1', 'A3', 'A4', 'W1'];
  const decidingPass = deciding.every((id) => {
    const g = gates.find((x) => x.id === id);
    return pass(g?.pass);
  });
  return {
    gates,
    relative,
    decidingIds: deciding,
    decidingPass,
    notEvaluated: gates.filter((g) => g.pass === null).map((g) => g.id),
    failed: gates.filter((g) => g.pass === false).map((g) => g.id),
    note: '판정 게이트 5개(Calmar-L0·A1·A3·A4·W1) 전부 통과해야 승격 후보. R1~R4는 병기 전용이며 승격을 막지도 구제하지도 않는다(사전 등록 §6-1).',
  };
}

/** 조기 중단 이원화 — §7. (i) 운용 불가능 = 중단·재설계 / (ii) A1 돌파 = 승격 자격 상실·관측 계속 */
function r39CheckEarlyStop(row, k, heldMonths = 0) {
  const integrity = row.dataIntegrity;
  const unusableReasons = [];
  if (integrity?.consecutiveMissingMax >= DATA_RULES.maxConsecutiveMissingDays) {
    unusableReasons.push({ code: 'data_error_runs', reason: `${integrity.consecutiveMissingMax}거래일 연속 결측(≥${DATA_RULES.maxConsecutiveMissingDays})`, detail: integrity });
  }
  if (integrity?.missingDays > 0) {
    unusableReasons.push({ code: 'data_error_any', reason: `창 내 결측 ${integrity.missingDays}건 — 그 달 관측 보류`, detail: null });
  }
  if (heldMonths >= DATA_RULES.maxConsecutiveHeldMonths) {
    unusableReasons.push({ code: 'data_error_held_months', reason: `${heldMonths}개월 연속 관측 보류(≥${DATA_RULES.maxConsecutiveHeldMonths})`, detail: null });
  }
  const hardDataError = unusableReasons.some((r) => r.code !== 'data_error_any');
  /* MDD 결측을 0% 로 읽어 '돌파 아님'을 확정하지 않는다 — 값이 있을 때만 판정한다(40R B-1 ②). */
  const riskBreach = row.c1.mdd == null ? false : Math.abs(row.c1.mdd) > LIMITS.A1 + 1e-9;
  return {
    observation: k,
    date: row.date,
    classified: {
      unusable: { triggered: hardDataError, action: '중단·재설계', reasons: unusableReasons.filter((r) => r.code !== 'data_error_any') },
      riskLimit: { triggered: riskBreach, action: '승격 자격 상실·관측 계속', mdd: row.c1.mdd, limit: LIMITS.A1 },
    },
    dataGap: unusableReasons.filter((r) => r.code === 'data_error_any'),
    stopShadow: hardDataError,
    promotionEligible: !riskBreach,
    note: '단순 성과 부진(L0 대비 열위·음수 수익)·기준점 리셋은 중단 사유가 아니다(사전 등록 §7-3).',
  };
}

/**
 * 승격 판정 — §6-3·§6-4.
 *
 * 40R 합의 B-1 ③(판정 계약 확정): **k=36 은 '중간 안전성 점검'이며 승격 판정이 아니다.**
 *  예전에는 36개월에 위기+게이트 통과면 `promotion_candidate`·`promotionJudgment=true` 를 돌려주고
 *  호출부가 `log.final` 을 만들어 원장을 36개월에 종결했다(37개월 기록 불가) — 문서 §6-3 불릿과 상충했다.
 *  이제 36개월은 점검 결과만 남기고(`interim_safety_only`), 승격 후보·종결은 60개월 최종에서만 낸다.
 */
function r39DecidePromotion(k, row) {
  const gates = row.gates;
  const crisisExists = row.crisis?.exists === true;
  const eligible = row.earlyStop?.promotionEligible !== false;
  const base = { observation: k, checkpoint: k === CHECKPOINTS.interim ? 'interim' : k === CHECKPOINTS.final ? 'final' : 'none', crisis: row.crisis ?? null, gates: { decidingPass: gates.decidingPass, failed: gates.failed, notEvaluated: gates.notEvaluated }, promotionEligible: eligible };
  if (!eligible) {
    return {
      ...base,
      decision: 'blocked_disqualified',
      verdict: '승격 자격 상실(A1 돌파) — 관측 계속',
      promotionJudgment: false,
      note: 'A1 |MDD| > 40.0% 는 영구 자격 상실. 36개월은 안전성 점검일 뿐 승격 판정이 아니며, 원장 기록은 60개월까지 계속한다(사전 등록 §6-3·§7-2).',
    };
  }
  if (k !== CHECKPOINTS.interim && k !== CHECKPOINTS.final) {
    return { ...base, decision: 'none', verdict: '판정 시점 아님(36·60개월에만 판정)', promotionJudgment: false, note: '매월 조기 중단 점검·원장 기록만 한다.' };
  }
  if (k === CHECKPOINTS.interim) {
    const unverified = gates.notEvaluated.length ? `A1·A4 미검증(${gates.notEvaluated.join('·')})` : 'A1·A4 검증됨';
    return {
      ...base,
      decision: 'interim_safety_only',
      verdict: crisisExists ? '36개월 중간 안전성 점검 — 승격 판정 아님' : '36개월 중간 안전성 점검 — 위기 없음(A1·A4 미검증), 승격 판정 아님',
      promotionJudgment: false,
      safetyCheck: {
        crisisExists,
        decidingPass: gates.decidingPass,
        failed: gates.failed,
        notEvaluated: gates.notEvaluated,
        unverified,
      },
      note: '36개월은 위기 존재·안전성만 확인하는 중간 점검이며 승격 판정 아님(승격 심사 아님) — 사전 등록 §6-3, 40R 합의 B-1 ③). 승격 후보·종결은 60개월 최종에서만 낸다 — 원장은 37개월부터 계속 기록한다. 기준 완화·기간 연장 없음.',
    };
  }
  if (!crisisExists) {
    return {
      ...base,
      decision: k === CHECKPOINTS.final ? 'closed_no_crisis' : 'deferred_no_crisis',
      verdict: k === CHECKPOINTS.final ? '종결 — A1·A4 미검증(위기 없음)' : '승격 판정 보류 — A1·A4 미검증(위기 없음)',
      promotionJudgment: false,
      note: '36개월(60개월) 구간에 위기(단위가치 MDD ≤ −15.0%)가 없으면 A1·A4는 검증되지 않은 것으로 적고, 수익이 좋아도 조기 승격하지 않는다(사전 등록 §6-3·§6-4).',
    };
  }
  if (gates.decidingPass) {
    return {
      ...base,
      decision: 'promotion_candidate',
      verdict: '승격 후보(전진 검증 통과) — 섀도우 판정 종료',
      promotionJudgment: true,
      note: '60개월 최종 판정이다. 실전 교체 승인이 아니다 — 운용 상태: 실전 교체 미승인 · R1~R4 병기 · 실전 변경은 별도 라운드 + 사용자 확인(사전 등록 §6-2).',
    };
  }
  /* 최종 판정에서 게이트가 하나도 '실패'하지 않았는데 미검증(null)이 있으면 실패가 아니라 미검증이다. */
  const failedDeciding = gates.gates.filter((g) => (gates.decidingIds || []).includes(g.id) && g.pass === false);
  if (k === CHECKPOINTS.final && failedDeciding.length === 0 && gates.notEvaluated.length > 0) {
    return {
      ...base,
      decision: 'closed_unverified',
      verdict: `종결 — 미검증(${gates.notEvaluated.join('·')}) → 승격 요건 미충족(승격 불가)`,
      promotionJudgment: true,
      note: '판정 게이트가 미검증이다(예: 60개월 시점 수중 미회복 = A4 우측 검열). 실질 미달로 소급 표기하지 않고, 관측 기간 연장으로 문턱을 우회하지 않는다(사전 등록 §6-3).',
    };
  }
  return {
    ...base,
    decision: k === CHECKPOINTS.final ? 'closed_failed' : 'continue_below',
    verdict: k === CHECKPOINTS.final ? '종결(실패) — 현행 L0 유지' : '미달(계속 관측)',
    promotionJudgment: true,
    note: k === CHECKPOINTS.final ? '60개월 미달 — 기준 완화·기간 연장 없음(사전 등록 §6-3).' : '종료가 아니다. 60개월 판정까지 계속한다.',
  };
}
/**
 * 판정 → 원장 종결 종류(없으면 null). 36개월 안전성 점검은 절대 종결이 되지 않는다.
 *  호출부는 이 값이 null 이 아니면 그때만 `log.final` 을 만든다(40R 합의 B-1 ③).
 */
function r39TerminalOutcome(decision) {
  if (!decision || typeof decision !== 'object') return null;
  const d = decision.decision;
  if (d === 'promotion_candidate' || d === 'closed_failed' || d === 'closed_no_crisis' || d === 'closed_unverified') {
    /* 최종(60개월) 판정에서만 종결한다 — 36개월 점검은 종결이 아니다. */
    return decision.checkpoint === 'final' ? d : null;
  }
  if (d === 'unusable_suspend') return 'unusable_suspend';
  return null;
}

/**
 * 지금 기록해야 할 월 — 확정된 월말 중 아직 확정 관측이 없는 달만.
 *  · 보류(heldAttempts)는 확정이 아니므로 복구되면 그 달을 한 번 기록한다.
 *  · 이미 확정된 달은 몇 번을 다시 돌려도 추가 확정하지 않는다(보간·대체 없음).
 */
function r39MonthsToRecord(resolved, log) {
  const confirmed = new Set((log?.observations || []).filter((o) => !o.held && o?.month).map((o) => o.month));
  return (resolved?.observations || []).filter((o) => !confirmed.has(o.month));
}

/* ------------------------------------------------------------------ *
 * 5. 원장 — 생성·갱신·상태
 * ------------------------------------------------------------------ */

function r39RunContext(data) {
  let snapshot = null;
  try {
    const b = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
    snapshot = { file: path.relative(ROOT, BASELINE_PATH), sha256: sha256File(BASELINE_PATH), range: b.range, seriesSha256: Object.fromEntries(Object.entries(b.series).map(([k, v]) => [k, v.sha256])) };
  } catch { /* 스냅숏이 없으면 null(테스트가 잠근다) */ }
  return {
    at: new Date().toISOString(),
    data: { file: 'data/backtest.json', sha256: sha256File(DATA_PATH), builtAt: data.meta?.builtAt ?? null },
    snapshot,
    codeCommit: gitHead(),
    runtime: { node: process.version, platform: process.platform },
    preregistration: PREREG,
  };
}

function r39NewLog(data) {
  const now = new Date().toISOString();
  const account = data.accounts[ACCOUNT_ID];
  const benchmarkWeights = r39BenchmarkWeights(account);
  const baseline = (() => {
    try {
      const b = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
      return { file: path.relative(ROOT, BASELINE_PATH), sha256: sha256File(BASELINE_PATH), range: b.range, seriesSha256: Object.fromEntries(Object.entries(b.series).map(([k, v]) => [k, v.sha256])) };
    } catch {
      return null;
    }
  })();
  return {
    kind: 'r39-kr-c1-shadow-log',
    version: 1,
    schemaRevision: SCHEMA_REVISION,
    ledgerId: LEDGER_ID,
    createdAt: now,
    updatedAt: now,
    preregistration: PREREG,
    separation: {
      ledgerId: LEDGER_ID,
      distinctFrom: ['36R 전진 섀도우(us-direct·us-isa 전용, 자체 원장·자체 판정 G1~G6)'],
      noSharedLedger: true,
      noSharedModule: true,
      rule: '36R 원장·변수·판정식과 파일·변수 단위로 분리한다. 상호 참조·값 복사·합산을 금지하고, 이 원장의 수치를 36R 문턱·계속/종료 조건에 쓰지 않는다(사전 등록 §8).',
    },
    c1: {
      account: `${ACCOUNT_ID} (KRW, taxRate ${account.taxRate}, lotSize ${account.lotSize}, annualCap ${account.annualCap})`,
      keys: [...C1_KEYS],
      roles: { ...C1_ROLES },
      targetsPct: { ...C1_TARGETS },
      bandPp: BAND_PP,
      dcaKrwPerMonth: DCA_KRW,
      costBps: BASE_COST_BPS,
      stressCostBps: [...STRESS_COST_BPS],
      taxRate: account.taxRate,
      cycleCap: null,
      initialUnitValue: 1,
      signal: '없음 — 고정 60/30/10(시장 타이밍·국면 신호 미사용)',
      execution: '월말 마지막 거래일 종가 판정 → 다음 거래일 종가 체결 · 신규 납입금 우선 배분',
    },
    comparison: {
      l0: { name: 'L0(현행) — 1번 탭 실전 규칙 그대로', cycleCapPct: L0_CYCLE_CAP, bandPp: BAND_PP, costBps: BASE_COST_BPS, note: '12자산·macro.seasons·targetsBySeason, C6 OFF' },
      benchmark: {
        id: 'W1',
        name: '동일위험 정적 벤치마크 SR(α=0.30)',
        source: '38R §4-4 — C1 학습 MDD(−31.8%)와 가장 가까운 α(학습 −33.3%, 격차 1.5%p, ±1.0%p 밖)',
        alpha: BENCHMARK_ALPHA,
        cycleCapPct: BENCHMARK_CYCLE_CAP,
        weightsPct: benchmarkWeights,
        weightSumPct: round(Object.values(benchmarkWeights).reduce((a, b) => a + b, 0), 6),
        note: '가중치는 사전 등록 시점에 고정한다(사후 재선택 금지).',
      },
    },
    baseline: {
      lastObservedBy38R: LAST_OBSERVED_BY_38R,
      anchorMonth: ANCHOR_MONTH,
      anchorReferenceDate: ANCHOR_REFERENCE_DATE,
      anchorRule: '2026년 12월의 마지막 거래일(기준일 2026-12-31, 휴장이면 그 이전 마지막 거래일)',
      shadowStart: null,
      shadowStartRule: '2026-12-16 다음 거래일(첫 관측 때 확정·기록)',
      dataBuiltAt: data.meta?.builtAt ?? null,
      dataSha256: sha256File(DATA_PATH),
    },
    dataSource: {
      file: 'data/backtest.json',
      account: ACCOUNT_ID,
      keys: [...C1_KEYS],
      priceBasis: {
        type: 'Yahoo Finance adjusted close — 수정주가(TR)',
        dividendReinvestment: '조정계수에 반영(ex-date 기준), 별도 배당 현금흐름 없음',
        segment: '2017-10-17~ 전부 실측 ETF 가격(프록시·합성 없음)',
      },
      synthetic: false,
      syntheticBan: '합성 국고3Y·합성 단기금리(SYNTH_*) 사용 금지(38R 합의 E항).',
      snapshot: baseline,
      integrityRule: DATA_RULES,
    },
    thresholds: {
      source: PREREG.doc,
      limits: { ...LIMITS },
      relativeMargins: { ...REL_MARGIN },
      crisisDefinition: { mddPct: CRISIS_MDD_PCT, rule: '섀도우 구간(시작일~관측일) 일별 단위가치 고점 대비 낙폭 15.0% 이상이 한 번이라도 존재하면 위기 존재(MDD ≤ −15.0%)' },
      checkpoints: {
        interimMonths: CHECKPOINTS.interim,
        finalMonths: CHECKPOINTS.final,
        maxObservationMonths: CHECKPOINTS.maxObservationMonths,
        a4Note: 'A4(최장 수중 60개월)는 60개월 판정에서만 실질 검증된다 — 36개월에 대체하지 않는다.',
        earlyPromotionBan: '36개월에 위기가 없으면 A1·A4 미검증으로 적고, 수익이 좋다는 이유로 조기 승격하지 않는다.',
        safetyCheckNote: '36개월 = 안전성 점검(승격 심사 아님). 위기 정의(MDD ≤ −15.0%) 미달 시 A1·A4 미검증으로 적고 조기 승격 금지(39R 합의 E항).',
        a4RightCensoring: '60개월 시점 수중 미회복 = A4 미검증(우측 검열) → 승격 요건 미충족(승격 불가). 실질 미달 소급 표기 없음·관측 기간 연장으로 문턱 우회 금지·회복 추적은 판정 외 진단 부록으로만(39R 합의 E항).',
      },
      promotionRule: {
        basis: '미관측 섀도우 구간(앵커~관측일) · 10bp · 동일 산식',
        deciding: 'Calmar(C1) ≥ Calmar(L0) · A1 · A3 · A4 · W1 전부 통과',
        relative: 'R1·R2·R3·R4 병기(승격을 막지도 구제하지도 않음)',
        notSubstituteForL0: 'C1 승격을 L0 실전 대체 승인으로 해석하지 않는다. 실전 변경은 별도 라운드 + 사용자 확인.',
      },
      d1HistoricalBaseline: {
        rule: '38R T 구간(252개월)·10bp Calmar는 과거 검증 기준선으로만 기록하고 39R 승격 판정에 쓰지 않는다(D-1).',
        r38T: { window: '2006-01-02~2026-12-16', months: 252, costBps: 10, c1: { cagr: 7.35, mdd: -31.8, calmar: 0.231 }, l0: { cagr: 8.33, mdd: -42.8, calmar: 0.195 }, w1BenchmarkCalmar: 0.181, w1GapPp: 1.5 },
        r38R: { window: '2017-10-17~2026-12-16', months: 111, costBps: 10, c1: { cagr: 9.12, mdd: -31.5, calmar: 0.29 }, l0: { cagr: 10.0, mdd: -41.0, calmar: 0.244 } },
        r38Verdict: 'C1 `승격 후보(위험 한도 충족)` · 운용 상태 「전진 검증 대기·실전 교체 미승인·R1·R4 미달」 (R1 −0.98%p, R4 ✗)',
        status: 'historical_baseline_only',
      },
      earlyStopDuality: {
        i: { kind: 'unusable', action: '중단·재설계', reasons: ['상품 폐지·상장폐지·코드 변경', '원천 데이터 오류(결측 규칙 초과·값 오류)', '세제·운용 규칙의 중대한 변경'] },
        ii: { kind: 'risk_limit', action: '승격 자격 상실·관측 계속', threshold: `|MDD| > ${LIMITS.A1}%` },
        forbidden: ['단순 성과 부진으로 중단 금지', '기준점(앵커)·고점 리셋 금지', '문턱 완화·재심사·기간 연장 금지'],
      },
      trackingError: TRACKING,
      userConfirmation: {
        at: '2026-12-16',
        item: '단위가치 −40% 부근에서의 행동(감내 수준)',
        answer: '단위가치 −40% 부근에서도 적립을 중단하지 않고 계속 매수("그래도 사야지")',
        effect: '행동 전제(납입 계속)의 확인. A1 40.0% 문턱은 38R 선고정 그대로이며 이 확인으로 조정하지 않았다.',
      },
    },
    execution: {
      script: 'tools/r39_kr_c1_shadow_log.mjs',
      reproduce: 'node tools/r39_kr_c1_shadow_log.mjs',
      status: 'node tools/r39_kr_c1_shadow_log.mjs --status',
    },
    operationalStatus: { ...OPERATIONAL_STATUS },
    status: r39WithOperationalStatus('관측 대기(앵커 2026-12-31 이전 · 관측 0개월 · 앵커 없음)', 0),
    observationCount: 0,
    anchor: null,
    observations: [],
    ledger: [],
    evaluations: [],
    earlyStop: null,
    riskLimitBreach: null,
    promotionEligible: true,
    scheduleState: null,
    final: null,
    changeLog: [],
  };
}

/** 관측 1건 계산 — C1 · L0 · W1 (10bp) + 판정 시점이면 20/50bp 스트레스. */
function r39BuildObservation({ data, log, shadowStart, obsDate, observationNo }) {
  const k = observationNo;
  const isEvaluation = k === CHECKPOINTS.interim || k === CHECKPOINTS.final;
  const costs = isEvaluation ? [BASE_COST_BPS, ...STRESS_COST_BPS] : [BASE_COST_BPS];
  const priceMaps = priceMapsFor(data);
  const benchmarkWeights = log.comparison.benchmark.weightsPct;
  const runs = {};
  const sims = {};
  for (const cost of costs) {
    for (const strategy of ['C1', 'L0']) {
      const sim = r39Run({ data, strategy, startDate: shadowStart, obsDate, costBps: cost, benchmarkWeights });
      sims[`${strategy}_${cost}`] = sim;
      const weights = strategy === 'C1' ? C1_TARGETS : null;
      runs[`${strategy}_${cost}`] = r39Summarize(sim, { startDate: shadowStart, obsDate, priceMaps: strategy === 'C1' ? priceMaps : null, weights, keys: C1_KEYS });
    }
    const simB = r39Run({ data, strategy: 'W1', startDate: shadowStart, obsDate, costBps: cost, benchmarkWeights });
    runs[`W1_${cost}`] = r39Summarize(simB, { startDate: shadowStart, obsDate, priceMaps: null, weights: null, keys: null });
  }
  const c1 = runs[`C1_${BASE_COST_BPS}`];
  const l0 = runs[`L0_${BASE_COST_BPS}`];
  const w1 = runs[`W1_${BASE_COST_BPS}`];
  const dataIntegrity = r39DataIntegrity(data.accounts[ACCOUNT_ID], shadowStart, obsDate);
  /* v34 P0-2 — 직전 확정 상태에서 한 구간만 진행(엔진 상태 스텝) → 기록된 상태와 패리티 확인. */
  const prevObs = (log.observations || []).filter((o) => !o.held).at(-1) ?? null;
  const stateC1 = sims[`C1_${BASE_COST_BPS}`]?.finalState ?? null;
  const stateL0 = sims[`L0_${BASE_COST_BPS}`]?.finalState ?? null;
  const stateW1 = sims[`W1_${BASE_COST_BPS}`]?.finalState ?? null;
  const prevC1 = prevObs?.state?.c1 ?? null;
  const stateByStrategy = { c1: [prevObs?.state?.c1 ?? null, stateC1, 'C1'], l0: [prevObs?.state?.l0 ?? null, stateL0, 'L0'], w1: [prevObs?.state?.w1 ?? null, stateW1, 'W1'] };
  const perStrategy = {};
  let incremental = { mode: prevObs?.state?.c1 ? 'state_step' : 'anchor_full_run', ok: true };
  const allDiffs = [];
  for (const [sid, [prevState, curState, strategy]] of Object.entries(stateByStrategy)) {
    if (!(prevState && curState)) { perStrategy[sid] = { strategy, parity: prevState ? 'no_state' : 'anchor', diffs: [] }; continue; }
    const acc = data.accounts[ACCOUNT_ID];
    const start = acc.dates.find((d) => d > prevState.asOf);
    if (!start) {
      perStrategy[sid] = { strategy, parity: 'mismatch', diffs: ['직전 확정 이후 거래일 없음'] };
      allDiffs.push(`${strategy}: 직전 확정 이후 거래일 없음`);
      continue;
    }
    const stepSim = r39Run({ data, strategy, startDate: start, obsDate, costBps: BASE_COST_BPS, benchmarkWeights, initialState: prevState });
    const parity = r39StateParity(curState, stepSim.finalState);
    perStrategy[sid] = { strategy, from: prevState.asOf, start, parity: parity.ok ? 'identical' : 'mismatch', diffs: parity.diffs };
    if (!parity.ok) allDiffs.push(`${strategy}: ${parity.diffs.join(', ')}`);
  }
  if (prevC1 && stateC1) {
    const c1p = perStrategy.c1;
    incremental = { mode: 'state_step', from: prevC1.asOf, start: c1p.start ?? null, parity: allDiffs.length === 0 ? 'identical' : 'mismatch', diffs: allDiffs.slice(0, 12), strategies: perStrategy };
    if (allDiffs.length) throw new Error(`상태 패리티 실패(C1·L0·W1 ${obsDate}): 직전 확정 상태 진행 ≠ 동결 입력 재생 — ${JSON.stringify(allDiffs.slice(0, 12))}`);
  } else if (prevObs?.state && (prevObs.state.l0 || prevObs.state.w1)) {
    incremental = { mode: 'state_step', parity: allDiffs.length === 0 ? 'identical' : 'mismatch', diffs: allDiffs.slice(0, 12), strategies: perStrategy };
    if (allDiffs.length) throw new Error(`상태 패리티 실패(L0·W1 ${obsDate}): 직전 확정 상태 진행 ≠ 동결 입력 재생 — ${JSON.stringify(allDiffs.slice(0, 12))}`);
  }
  const row = { observation: k, date: obsDate, month: obsDate.slice(0, 7), isEvaluation, c1, l0, w1, costStress: isEvaluation ? { '20bp': { c1: runs[`C1_20`], l0: runs[`L0_20`], w1: runs[`W1_20`] }, '50bp': { c1: runs[`C1_50`], l0: runs[`L0_50`], w1: runs[`W1_50`] } } : null, dataIntegrity, state: { c1: stateC1, l0: stateL0, w1: stateW1, incremental } };
  row.crisis = { exists: c1.mdd != null && c1.mdd <= CRISIS_MDD_PCT, mdd: c1.mdd, thresholdPct: CRISIS_MDD_PCT, rule: '단위가치 MDD ≤ −15.0% 이면 위기 존재(사전 등록 §6-4)' };
  row.gates = r39GateSummary(row);
  if (isEvaluation && row.costStress) {
    const c50 = row.costStress['50bp'];
    const r4 = { id: 'R4', pass: c50.c1.cagr != null && c50.l0.cagr != null ? c50.c1.cagr >= c50.l0.cagr - REL_MARGIN.R1_CAGR_PP - 1e-9 && c50.c1.calmar != null && c50.l0.calmar != null && c50.c1.calmar >= c50.l0.calmar - 1e-9 : null, value: { cagrDiff: round((c50.c1.cagr ?? 0) - (c50.l0.cagr ?? 0), 2), calmarDiff: round((c50.c1.calmar ?? 0) - (c50.l0.calmar ?? 0), 3) }, rule: '50bp 에서 R1·R2 유지' };
    row.gates.relative = row.gates.relative.map((g) => (g.id === 'R4' ? r4 : g));
  }
  /* 조기 중단은 관측 행에서 계산하되, 연속 보류 개월은 갱신 루프가 넘긴다. */
  return row;
}

function r39AppendChangeLog(log, data, action, detail = {}) {
  log.changeLog.push({ seq: log.changeLog.length, action, ...r39RunContext(data), detail });
}

/** 월별 원장 1행 — 신호·체결·현금흐름·거래비용·세금·회전율·단위가치·고점·낙폭·추적오차·게이트. */
function r39BuildLedgerEntry({ row, data, shadowStart }) {
  const account = data.accounts[ACCOUNT_ID];
  const dates = account.dates;
  const month = row.date.slice(0, 7);
  const idx = dates.indexOf(row.date);
  const nextTradingDay = idx >= 0 && idx + 1 < dates.length ? dates[idx + 1] : null;
  const prices = {};
  for (const k of C1_KEYS) {
    const i = idx;
    const p = i >= 0 ? Number(account.prices[k]?.[i]) : null;
    prices[k] = p > 0 ? round(p, 2) : null;
  }
  const m = row.c1;
  const recordedAt = new Date().toISOString();
  return {
    ledgerId: LEDGER_ID,
    observation: row.observation,
    observationMonths: row.observation,
    date: row.date,
    month,
    recordedAt,
    revision: 1,
    revisions: [{ revision: 1, at: recordedAt, changes: ['최초 원장 기록 — 신호·체결·현금흐름·거래비용·회전율·단위가치·추적오차·게이트'] }],
    signal: {
      kind: 'fixed',
      targetsPct: { ...C1_TARGETS },
      note: '고정 60/30/10 — 국면·타이밍 신호 없음. 월말 마지막 거래일 종가에 괴리 ±5%p 이상인 자산만 목표 복귀.',
    },
    execution: {
      trades: m.trades,
      turnoverAmount: m.turnoverAmount,
      bandPp: BAND_PP,
      nextTradingDay,
      status: nextTradingDay ? `다음 거래일(${nextTradingDay}) 종가 체결` : '미체결 — 다음 거래일 데이터 없음(부분월·마지막 관측)',
    },
    cashFlow: { dcaKrwPerMonth: DCA_KRW, contributedCumulative: m.contributed, unitValue: m.unitValueLast },
    tradingCosts: { costBps: BASE_COST_BPS, feeApprox: round(((m.turnoverAmount ?? 0) * BASE_COST_BPS) / 10000, 2), note: '거래금액 × bp(매수·매도 각각)' },
    taxes: { taxRate: account.taxRate, realizedTax: m.realizedTax, note: 'ISA 과세이연 — 세후=세전' },
    turnover: { twoWayPct: m.turnoverPct },
    prices,
    unitValue: { value: m.unitValueLast, peak: null, drawdownPct: null, note: '고점·낙폭 원시값은 관측 행(c1.mdd·mddPeak·mddTrough)에 있다' },
    drawdown: { mddPct: m.mdd, mddPeak: m.mddPeak, mddTrough: m.mddTrough, underwater: m.underwater, highestPeakRule: '고점은 섀도우 시작일부터 누적 — 앵커에서 리셋하지 않는다' },
    trackingError: m.trackingError ? { annualizedPct: m.trackingError.annualizedPct, meanAnnualPct: m.trackingError.meanAnnualPct, months: m.trackingError.months, monthDiffPct: m.trackingError.series.at(-1)?.diffPct ?? null, judgmentUse: false } : null,
    comparison: { l0: { cagr: row.l0.cagr, mdd: row.l0.mdd, calmar: row.l0.calmar }, w1: { cagr: row.w1.cagr, mdd: row.w1.mdd, calmar: row.w1.calmar }, c1: { cagr: m.cagr, mdd: m.mdd, calmar: m.calmar } },
    dataIntegrity: { missingDays: row.dataIntegrity.missingDays, jumpWarnCount: row.dataIntegrity.jumpWarnCount, clean: row.dataIntegrity.clean },
    gates: { evaluated: row.isEvaluation, observationMonths: row.observation, result: row.isEvaluation ? row.gates : null, verdict: row.isEvaluation ? null : '판정 시점(36·60개월) 아님 — 게이트 판정 없음' },
  };
}

function r39EnsureSchema(log, data) {
  const t = r39NewLog(data);
  for (const key of ['kind', 'version', 'schemaRevision', 'ledgerId', 'preregistration', 'separation', 'c1', 'comparison', 'baseline', 'dataSource', 'thresholds', 'execution']) {
    if (log[key] === undefined) log[key] = t[key];
  }
  if (!Array.isArray(log.observations)) log.observations = [];
  if (!Array.isArray(log.ledger)) log.ledger = [];
  if (!Array.isArray(log.evaluations)) log.evaluations = [];
  if (!Array.isArray(log.changeLog)) log.changeLog = [];
  if (!Array.isArray(log.heldAttempts)) log.heldAttempts = [];
  if (log.promotionEligible === undefined) log.promotionEligible = true;
  if (!log.operationalStatus) log.operationalStatus = { ...OPERATIONAL_STATUS };
  return log;
}

/**
 * 38R 마지막 관측일 이후의 날짜(섀도우 시작 후보)를 데이터 달력에서 찾는다.
 *
 * 40R 합의 B-1 ①: '다음 달 데이터가 있다'만으로 그 달 마지막 거래일을 확정하지 않는다.
 *  원천 마지막 거래일이 확인된 월말만 관측 후보로 돌려주고, 확인 전이면 `pendingMonths` 에 남긴다.
 */
function r39ShadowDates(dates, { calendar = undefined, calendarVersion = null } = {}) {
  const after = dates.filter((d) => d > LAST_OBSERVED_BY_38R);
  const shadowStart = after.length ? after[0] : null;
  /* 기본은 저장소의 거래소 공식 달력(data/market-calendars.json)을 쓴다. 테스트·검수는 직접 넣는다. */
  const cal = calendar === undefined ? loadCalendar({ root: ROOT }) : { calendar, version: calendarVersion };
  const resolved = resolveMonthEnds({ dates, after, anchorMonth: ANCHOR_MONTH, market: 'XKRX', calendar: cal.calendar, calendarVersion: cal.version });
  const monthLastIdx = new Map();
  after.forEach((d) => monthLastIdx.set(monthKeyOf(d), d));
  const months = resolved.months;
  const anchorMonthKey = months.includes(ANCHOR_MONTH) ? ANCHOR_MONTH : null;
  const observationDates = resolved.observations.map((o) => o.date);
  const anchorCandidates = resolved.observations.filter((o) => o.month === ANCHOR_MONTH);
  return {
    after,
    shadowStart,
    observationDates,
    anchorDate: anchorCandidates.length ? anchorCandidates[0].date : null,
    anchorMonthKey,
    months,
    observations: resolved.observations,
    pending: resolved.pending,
    pendingMonths: resolved.pending ? [resolved.pending] : [],
  };
}

function r39Update({ upToMonth = null } = {}) {
  /* v34 P0-1 — 실제 원장 쓰기는 단일 게이트를 통과해야 한다(쓰기 전에 먼저 확인). */
  assertLedgerWrite(LOG_PATH, { what: '39R C1 원장' });
  const liveData = loadData();
  const existed = fs.existsSync(LOG_PATH);
  let log = existed ? JSON.parse(fs.readFileSync(LOG_PATH, 'utf8')) : r39NewLog(liveData);
  r39EnsureSchema(log, liveData);
  /* v34 P0-2 — 확정 월 입력 동결(과거는 동결본, 동결 이후만 라이브). */
  const applied = applyInputFreeze(liveData, log.inputFreeze);
  const data = applied.data;
  if (applied.conflicts?.length) {
    log.freezeConflicts = [...(Array.isArray(log.freezeConflicts) ? log.freezeConflicts : []), ...applied.conflicts].slice(-200);
  }
  if (log.final) return { log, changed: false, newObs: 0, note: '이미 종결된 섀도우 — 갱신하지 않음' };

  const cal = loadCalendar({ root: ROOT });
  const resolved = r39ShadowDates(data.accounts[ACCOUNT_ID].dates, { calendar: cal.calendar, calendarVersion: cal.version });
  if (upToMonth) resolved.observations = resolved.observations.filter((o) => o.month <= upToMonth);
  const { after, shadowStart, observationDates, anchorDate } = resolved;
  if (!Array.isArray(log.heldAttempts)) log.heldAttempts = [];
  /* ① 중복·불일치 차단 — 이미 기록된 월과 확인된 마지막 거래일이 다르면 새 행을 만들지 않고 멈춘다. */
  const conflicts = diagnoseRecordedMonths({ ledgerId: LEDGER_ID, observations: log.observations.filter((o) => !o.held), resolved, anchorMonth: log.anchor?.month ?? ANCHOR_MONTH });
  if (conflicts.length > 0) {
    throw new Error(`원장ID+YYYY-MM 중복·불일치 차단: ${conflicts.map((c) => c.message).join(' / ')}`);
  }
  const prevDataSha = log.baseline.dataSha256;
  log.baseline.dataBuiltAt = data.meta?.builtAt ?? log.baseline.dataBuiltAt;
  log.baseline.dataSha256 = sha256File(DATA_PATH);

  if (!shadowStart || observationDates.length === 0) {
    const waiting = resolved.pending ? ` · 달력상 마지막 세션 대기(${resolved.pending.month}: 원천 ${resolved.pending.observedLastDate} → 달력 ${resolved.pending.expectedLastSession ?? resolved.pending.expectedLastWeekday})` : '';
    log.status = r39WithOperationalStatus(`관측 대기(앵커 ${ANCHOR_REFERENCE_DATE} 이전 · 관측 0개월 · 앵커 없음)${waiting}`, 0);
    log.pendingMonth = resolved.pending ? { month: resolved.pending.month, market: resolved.pending.market ?? null, observedLastDate: resolved.pending.observedLastDate, expectedLastSession: resolved.pending.expectedLastSession ?? null, expectedLastWeekday: resolved.pending.expectedLastWeekday, calendarVersion: resolved.calendarVersion ?? null, verification: resolved.pending.verification ?? null, blocked: Boolean(resolved.pending.blocked), reason: resolved.pending.reason } : null;
    log.calendar = { ...calendarStamp(cal.calendar, { file: cal.file, sha256: cal.sha256, tableHash: cal.tableHash, integrity: cal.integrity }), error: cal.error, checkedAt: new Date().toISOString() };
    let changed = false;
    if (existed && prevDataSha && prevDataSha !== log.baseline.dataSha256) {
      changed = true;
      r39AppendChangeLog(log, data, 'data_refreshed_no_observation', { previousDataSha256: prevDataSha, dataSha256: log.baseline.dataSha256, note: `38R 마지막 관측일(${LAST_OBSERVED_BY_38R}) 이후 데이터 ${after.length}일 — 완료된 월말 관측 없음` });
    }
    if (changed) {
      log.updatedAt = new Date().toISOString();
      writeLedgerFile(LOG_PATH, `${JSON.stringify(log, null, 1)}\n`);
    }
    return { log, changed, newObs: 0, note: `기준일(${LAST_OBSERVED_BY_38R}) 이후 완료된 월말 관측 없음(관측 0개월)` };
  }

  log.baseline.shadowStart = log.baseline.shadowStart || shadowStart;
  if (log.anchor && log.anchor.date !== anchorDate) {
    throw new Error(`앵커 변경 감지: ${log.anchor.date} → ${anchorDate}. 앵커 재설정은 사전 등록 §2에서 금지된다.`);
  }

  let newObs = 0;
  let heldMonths = 0;
  log.pendingMonth = resolved.pending ? { month: resolved.pending.month, market: resolved.pending.market ?? null, observedLastDate: resolved.pending.observedLastDate, expectedLastSession: resolved.pending.expectedLastSession ?? null, expectedLastWeekday: resolved.pending.expectedLastWeekday, calendarVersion: resolved.calendarVersion ?? null, verification: resolved.pending.verification ?? null, blocked: Boolean(resolved.pending.blocked), reason: resolved.pending.reason } : null;
  log.calendar = { ...calendarStamp(cal.calendar, { file: cal.file, sha256: cal.sha256, tableHash: cal.tableHash, integrity: cal.integrity }), error: cal.error, checkedAt: new Date().toISOString() };
  const toRecord = r39MonthsToRecord(resolved, log);
  for (const target of toRecord) {
    /* O번호 = 앵커 월로부터 **달력 월 차이**(로드맵 90 0단계). 목록 인덱스(findIndex)를 쓰지 않는다. */
    const observationNo = target.observation;
    if (observationNo == null || !Number.isInteger(observationNo) || observationNo < 0) {
      throw new Error(`O번호 계산 실패: ${target.month} (달력 월 차이 필요 — 빠진 달 건너뛰기 금지)`);
    }
    const obsDate = target.date;
    if (observationNo < 0) continue;
    /* C1 은 고정 비중이지만 비교 기준 L0 가 국면을 쓴다 — 빈 국면을 summer 로 대신해 비교하지 않는다. */
    assertSeasonsReady(data.macro?.seasons, monthKeyOf(log.baseline.shadowStart), target.month, '39R C1 원장(비교 기준 L0)');
    const row = r39BuildObservation({ data, log, shadowStart: log.baseline.shadowStart, obsDate, observationNo });

    /* 결측이 있으면 그 달은 관측으로 기록하지 않는다(§3) — 보류는 확정과 별도 이력에 남긴다. */
    if (!row.dataIntegrity.clean) {
      heldMonths += 1;
      const attempt = {
        observation: observationNo,
        month: target.month,
        date: obsDate,
        verification: target.verification,
        reason: '결측 — 관측 보류(확정 아님·보간 없음)',
        attemptedAt: new Date().toISOString(),
        dataIntegrity: row.dataIntegrity,
      };
      const prevAttempt = log.heldAttempts.filter((h) => h.month === target.month).length;
      const lastAttempt = log.heldAttempts.filter((h) => h.month === target.month).at(-1);
      const sameGap = lastAttempt && lastAttempt.date === obsDate && JSON.stringify(lastAttempt.dataIntegrity?.byKey ?? null) === JSON.stringify(row.dataIntegrity.byKey ?? null);
      if (sameGap) {
        /* 같은 결측이 반복되면 이력을 늘리지 않고 "몇 번째 시도"만 센다(원장 비대 방지). */
        lastAttempt.lastSeenAt = attempt.attemptedAt;
        lastAttempt.attempts = (lastAttempt.attempts ?? 1) + 1;
      } else {
        log.heldAttempts.push({ ...attempt, attempt: prevAttempt + 1 });
      }
      row.earlyStop = r39CheckEarlyStop(row, observationNo, heldMonths);
      if (row.earlyStop.classified.unusable.triggered) {
        log.earlyStop = { ...row.earlyStop, mode: 'unusable', status: '중단(운용 불가) — 재설계' };
        log.final = { type: 'unusable_suspend', observation: observationNo, date: obsDate, reasons: row.earlyStop.classified.unusable.reasons, note: '원천 데이터 오류 — 중단·재설계(사전 등록 §7-1). C1의 실패 판정이 아니다.' };
        log.status = '중단(운용 불가) — 재설계';
        r39AppendChangeLog(log, data, 'unusable_suspend', { observation: observationNo, date: obsDate, reasons: row.earlyStop.classified.unusable.reasons });
        break;
      }
      r39AppendChangeLog(log, data, 'observation_held', { observation: observationNo, date: obsDate, dataIntegrity: row.dataIntegrity, note: '보류를 확정과 별도 이력(heldAttempts)에 남긴다 — 복구되면 그 달을 한 번 확정한다' });
      continue;
    }
    heldMonths = 0;

    row.earlyStop = r39CheckEarlyStop(row, observationNo, 0);
    row.promotion = r39DecidePromotion(observationNo, row);
    log.observations.push(row);
    const ledgerEntry = r39BuildLedgerEntry({ row, data, shadowStart: log.baseline.shadowStart });
    ledgerEntry.gates.verdict = row.isEvaluation ? row.promotion.verdict : '판정 시점 아님';
    ledgerEntry.gates.result = row.gates;
    log.ledger.push(ledgerEntry);
    newObs += 1;
    if (observationNo === 0) {
      log.anchor = { date: obsDate, month: obsDate.slice(0, 7), verification: target.verification, note: '앵커 O0 — 원천 마지막 거래일이 확인된 첫 월말. 관측 개월 수는 이 앵커 이후 월간 구간 수.' };
    }
    r39AppendChangeLog(log, data, 'observation_added', { observation: observationNo, date: obsDate, ledgerId: `${LEDGER_ID}/O${observationNo}`, note: `월별 원장 추가(신호·체결·현금흐름·비용·회전율·단위가치·추적오차)` });

    if (row.earlyStop.classified.riskLimit.triggered && log.promotionEligible) {
      log.promotionEligible = false;
      log.riskLimitBreach = { observation: observationNo, date: obsDate, mdd: row.c1.mdd, limit: LIMITS.A1, note: 'A1 |MDD| > 40.0% — 승격 자격 상실(영구). 관측은 60개월까지 계속한다(사전 등록 §7-2).' };
      r39AppendChangeLog(log, data, 'risk_limit_breach', { observation: observationNo, date: obsDate, mdd: row.c1.mdd, limit: LIMITS.A1 });
    }
    if (row.c1.mdd != null && Math.abs(row.c1.mdd) > LIMITS.A1) log.promotionEligible = false;

    if (row.isEvaluation) {
      log.evaluations.push({ observation: observationNo, date: obsDate, ...row.promotion });
      log.scheduleState = row.promotion;
      const terminal = r39TerminalOutcome(row.promotion);
      if (terminal === 'promotion_candidate') {
        log.status = '승격 후보(전진 검증 통과) — 실전 교체 미승인';
        log.final = { type: 'promotion_candidate', observation: observationNo, date: obsDate, note: '60개월 최종 판정이다. 실전 교체 승인이 아니다 — 별도 라운드 + 사용자 확인 전까지 1번 탭 실전·비중 불변.' };
        break;
      }
      if (terminal === 'closed_failed' || terminal === 'closed_no_crisis' || terminal === 'closed_unverified') {
        log.status = row.promotion.verdict;
        log.final = { type: terminal, observation: observationNo, date: obsDate, note: row.promotion.note };
        break;
      }
      /* 36개월 안전성 점검(interim_safety_only)은 종결도 승격도 아니다 — 계속 기록한다. */
    }
  }

  log.observationCount = log.observations.filter((o) => !o.held && o.observation > 0).length;
  if (!log.final) {
    const n = log.observationCount;
    log.status = n === 0
      ? r39WithOperationalStatus(`관측 대기(앵커 ${anchorDate ?? ANCHOR_REFERENCE_DATE} 기록됨 · 관측 0개월)`, 0)
      : r39WithOperationalStatus(`관측 중(${n}개월 / 중간 심사 ${CHECKPOINTS.interim}개월 · 최종 ${CHECKPOINTS.final}개월)${log.promotionEligible ? '' : ' · 승격 자격 상실'}`, n);
  } else {
    log.status = r39WithOperationalStatus(log.status, log.observationCount);
  }
  /* v34 P0-2 — 확정된 마지막 관측일까지 입력 동결 + 기존 동결 구간 불변 검증. */
  const lastObs = (log.observations || []).filter((o) => !o.held).at(-1) ?? null;
  if (lastObs?.date) {
    const beforeFreeze = log.inputFreeze ?? null;
    const nextFreeze = beforeFreeze
      ? extendInputFreeze({ freeze: beforeFreeze, data: liveData, asOfDate: lastObs.date })
      : buildInputFreeze({ ledgerId: LEDGER_ID, data: liveData, asOfDate: lastObs.date, accounts: [ACCOUNT_ID] });
    const check = verifyFreezeUnchanged({ before: beforeFreeze, after: nextFreeze });
    if (!check.ok) throw new Error(`입력 동결 변조 차단: ${check.note}`);
    log.inputFreeze = nextFreeze;
    log.inputFreezeRule = '확정 월 입력(날짜·가격·환율·국면)은 동결(inputFreeze)되어 이후 라이브 파일 수정이 과거 성과를 바꾸지 않는다. 다음 달은 동결 구간 + 새 달 라이브 값만 쓴다.';
  }
  if (newObs > 0) log.updatedAt = new Date().toISOString();
  if (newObs > 0 || existed) writeLedgerFile(LOG_PATH, `${JSON.stringify(log, null, 1)}\n`);
  return { log, changed: newObs > 0, newObs };
}

/** (i) 운용 불가능 — 수동 기록(상품 폐지·규칙 변경 등 코드가 알 수 없는 사유). */
function r39Suspend(reason) {
  const data = loadData();
  const log = fs.existsSync(LOG_PATH) ? JSON.parse(fs.readFileSync(LOG_PATH, 'utf8')) : r39NewLog(data);
  r39EnsureSchema(log, data);
  if (log.final) return { log, note: '이미 종결된 섀도우 — 변경 없음' };
  const at = new Date().toISOString();
  log.earlyStop = { mode: 'unusable', at, reason, action: '중단·재설계', note: '사전 등록 §7-1 (i) 운용 불가능 — C1의 실패 판정이 아니다.' };
  log.final = { type: 'unusable_suspend', at, reason, note: '중단·재설계. 재개는 새 사전 등록으로만.' };
  log.status = '중단(운용 불가) — 재설계';
  log.updatedAt = at;
  log.changeLog.push({ seq: log.changeLog.length, action: 'unusable_suspend_manual', ...r39RunContext(data), detail: { reason } });
  log.status = r39WithOperationalStatus(log.status, log.observationCount);
  writeLedgerFile(LOG_PATH, `${JSON.stringify(log, null, 1)}\n`);
  return { log, note: `중단 기록: ${reason}` };
}

function r39PrintStatus() {
  const data = loadData();
  const log = fs.existsSync(LOG_PATH) ? JSON.parse(fs.readFileSync(LOG_PATH, 'utf8')) : r39NewLog(data);
  const account = data.accounts[ACCOUNT_ID];
  const { after, shadowStart, observationDates, anchorDate } = r39ShadowDates(account.dates);
  console.log('=== 39R C1 전진 섀도우 상태 (원장 38R-kr-c1-shadow) ===');
  console.log('사전 등록:', log.preregistration.doc, `· 선커밋 ${log.preregistration.commit}`);
  console.log('대상:', `C1 ${C1_TARGETS['069500']}/${C1_TARGETS['114260']}/${C1_TARGETS['423160']}`, `· 밴드 ±${BAND_PP}%p · ${DCA_KRW.toLocaleString()}원/월 · ${BASE_COST_BPS}bp · 세율 ${account.taxRate}`);
  console.log('비교:', 'L0(현행 12자산·cycleCap 35%)', '· W1 = SR(α=0.30) 동일위험 정적 벤치마크');
  console.log('38R 마지막 관측일:', LAST_OBSERVED_BY_38R, '· 그 이후 데이터:', after.length, after.length ? `(${after[0]} ~ ${after.at(-1)})` : '(없음)');
  console.log('섀도우 시작일:', log.baseline.shadowStart ?? (shadowStart ? `${shadowStart} (데이터 확인, 첫 관측 때 확정)` : '아직 데이터 없음'));
  console.log('앵커 O0:', log.anchor?.date ?? (anchorDate ? `${anchorDate}` : `없음(기준 ${ANCHOR_REFERENCE_DATE} 이전)`));
  console.log('데이터:', 'data/backtest.json', '· builtAt', data.meta?.builtAt, '· SHA-256', sha256File(DATA_PATH).slice(0, 12) + '…');
  console.log('원천 스냅숏:', log.dataSource?.snapshot ? `${log.dataSource.snapshot.file} · ${log.dataSource.snapshot.sha256.slice(0, 12)}…` : '(없음)');
  console.log('합성 금리 사용:', log.dataSource?.synthetic === true ? '사용' : '없음(실제 ETF 가격만)');
  console.log('상태:', log.status);
  console.log('관측 개월 수:', log.observationCount, `/ 중간 심사 ${CHECKPOINTS.interim} · 최종 ${CHECKPOINTS.final}`);
  console.log('관측 행:', log.observations.length, '· 앵커:', log.anchor?.date ?? '없음', '· 판정 기록:', log.evaluations.length, '· 원장:', log.ledger.length, '· 변경 이력:', log.changeLog.length);
  console.log('결측 보류 이력(확정 아님):', (log.heldAttempts || []).length, '건');
  if (log.pendingMonth) console.log('원천 마지막 거래일 확인 대기:', JSON.stringify(log.pendingMonth));
  console.log('승격 자격:', log.promotionEligible === false ? '상실(A1 돌파)' : '유지');
  if (log.riskLimitBreach) console.log('A1 돌파:', JSON.stringify(log.riskLimitBreach));
  if (log.earlyStop) console.log('조기 중단:', JSON.stringify(log.earlyStop));
  if (log.final) console.log('최종:', JSON.stringify(log.final));
  console.log('판정 규칙: 36개월 중간 심사 · 60개월 최종 · 게이트 = Calmar(C1)≥Calmar(L0) · A1 |MDD|≤40.0% · A3 최악3년≥−20.0% · A4 수중≤60개월 · W1 ≥ 동일위험 벤치 · R1~R4 병기');
  console.log('위기 정의(§6-4): 단위가치 MDD ≤ −15.0% 가 한 번이라도 있으면 위기 존재 — 없으면 A1·A4 미검증·조기 승격 금지');
  console.log('조기 중단 이원화: (i) 운용 불가능=중단·재설계 / (ii) A1 −40.0% 돌파=승격 자격 상실·관측 계속 · 성과 부진·기준점 리셋 중단 금지');
}

export {
  LEDGER_ID,
  SCHEMA_REVISION,
  PREREG,
  C1_KEYS,
  C1_TARGETS,
  BAND_PP,
  DCA_KRW,
  BASE_COST_BPS,
  LIMITS,
  CHECKPOINTS,
  CRISIS_MDD_PCT,
  DATA_RULES,
  r39NewLog,
  r39Update,
  r39Suspend,
  r39BuildObservation,
  r39BuildLedgerEntry,
  r39Summarize,
  r39CheckEarlyStop,
  r39DecidePromotion,
  r39TerminalOutcome,
  r39MonthsToRecord,
  r39LongestUnderwater,
  r39GateSummary,
  r39BenchmarkWeights,
  r39DataIntegrity,
  r39Run,
  r39ShadowDates,
  r39TrackingError,
};

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const args = process.argv.slice(2);
  const guarded = (fn, label) => {
    try {
      fn();
    } catch (err) {
      if (err instanceof LedgerWriteBlocked) {
        console.error(`[차단] ${label}: ${err.message}`);
        console.error(' → 실제 원장 기록은 상위 실행기 한 곳으로 통합됐다: node tools/p0_preflight.mjs && node tools/record_shadow_month.mjs --real --p0-evidence=data/roadmap-90-p0-evidence.json [--approve-o0]');
        process.exit(2);
      }
      throw err;
    }
  };
  if (args.includes('--status')) {
    r39PrintStatus();
  } else if (args.includes('--init')) {
    guarded(() => {
      if (fs.existsSync(LOG_PATH)) {
        console.log('이미 존재:', path.relative(ROOT, LOG_PATH));
      } else {
        writeLedgerFile(LOG_PATH, `${JSON.stringify(r39NewLog(loadData()), null, 1)}\n`);
        console.log('생성:', path.relative(ROOT, LOG_PATH));
      }
    }, '39R C1 원장 --init');
  } else if (args.some((a) => a.startsWith('--suspend='))) {
    const reason = args.find((a) => a.startsWith('--suspend=')).slice('--suspend='.length).replace(/^"|"$/g, '');
    if (!reason) {
      console.error('사유가 필요합니다: --suspend="사유"');
      process.exit(2);
    }
    guarded(() => {
      const res = r39Suspend(reason);
      console.log(res.note);
      r39PrintStatus();
    }, '39R C1 원장 --suspend');
  } else {
    guarded(() => {
      const res = r39Update();
      console.log('갱신:', path.relative(ROOT, LOG_PATH), '· 새 관측:', res.newObs ?? 0, res.note ? `· ${res.note}` : '');
      r39PrintStatus();
    }, '39R C1 원장 갱신');
  }
}
