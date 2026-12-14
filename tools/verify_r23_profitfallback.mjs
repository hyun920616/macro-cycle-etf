#!/usr/bin/env node
/**
 * tools/verify_r23_profitfallback.mjs — 23라운드 ② CPATAX A안 회귀 검증 (앱 파일은 건드리지 않는다)
 *
 * 과제(합의 C-③) — "CPATAX 보완만으로 WATCH 가 풀리거나 과거 주문이 바뀌지 않도록
 *                    264개월 전체 시계열 회귀 테스트로 검증한다."
 *
 * 방법
 *  - data/backtest.json 의 macro.months(2004-11~2026-10, 264개월)를 시간축으로 쓴다.
 *  - 매달 M 의 판정 입력은 M-1월까지의 값만 쓴다(1개월 시차) — build_backtest 와 같은 규칙.
 *  - 1번 4축 엔진(engine/scoring.js)으로 그 달의 축을 다시 계산한다.
 *      · us-4~us-10 은 tools/lib/indicators.mjs(생산 코드)로 FRED 캐시에서 재계산
 *      · us-1~3 (ISM 3종)은 과거 이력이 없어 **결측(판정 제외)** 으로 둔다 — 값을 만들어 넣지 않는다.
 *  - 이익축을 두 방식으로 넣고, engine/index.js 와 **같은 배선**(profitBase→국면·agreement·단계)을 쓴다.
 *      base   : 폴백 없음(기존)
 *      withFb : CPATAX 폴백 적용(23라운드) — 표시 축에만 반영
 *    → 두 실행의 단계·execPct(주문)가 달라지면 실패.
 *  - 추가로 '금지 배선'(폴백 포함 축으로 국면·agreement·단계를 정하는 것)을 같은 264개월에 돌려
 *    몇 개월에서 단계·주문이 바뀌었을지 센다 — 이 가드가 왜 필요한지 숫자로 남긴다.
 *
 * 한계(숨기지 않음)
 *  - ISM 3종 이력이 없어 runModel 전체(데이터 품질 LOW 잠금 포함)를 264개월 돌릴 수 없다.
 *    그래서 데이터 품질 잠금을 끈 상태로 '축 → 국면 → agreement → 단계 → execPct' 구간만 돌린다.
 *    runModel 전체 경로의 동일성은 tests/round25.test.js 가 오늘 스냅숏으로 확인한다.
 *
 * 사용
 *   node tools/verify_r23_profitfallback.mjs [--out <file>]
 * 결과: tools/.cache/verify/r23-profitfallback.json (기본)
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseFredRows, computeIndicators } from './lib/indicators.mjs';
import { legacyRegimeTable, axisScores } from '../engine/scoring.js';
import { profitAxisInput, fundamentalTable } from '../engine/gates.js';
import { agreement, regimeFromAxes, decideStage, executionTargets } from '../engine/state-machine.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const BCACHE = path.join(ROOT, 'tools', '.cache', 'backtest');
const outIdx = process.argv.indexOf('--out');
const OUT = outIdx > 0 ? path.resolve(process.argv[outIdx + 1]) : path.join(ROOT, 'tools', '.cache', 'verify', 'r23-profitfallback.json');
fs.mkdirSync(path.dirname(OUT), { recursive: true });

const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const readCache = (name) => parseFredRows(fs.readFileSync(path.join(BCACHE, name), 'utf8'));

const BT = readJson('data/backtest.json');
const MACRO_US = readJson('fixtures/macro-us.json');
const PROFIT = BT.profitFallback;
if (!PROFIT || typeof PROFIT.score !== 'number') {
  console.error('data/backtest.json 에 profitFallback(CPATAX) 이 없다 — tools/build_backtest.mjs 를 먼저 실행하세요.');
  process.exit(1);
}

/* 이익축은 engine/gates.js 의 생산 함수로 만든다.
 *  - base    : 폴백 없음(변경 전·판정 입력)
 *  - display : CPATAX 폴백 표시 축(변경 후·화면 표기)
 *  계좌 종목 EPS 픽스처는 달마다 바뀌지 않으므로 한 번만 계산해도 된다. */
const FUND_ROWS = fundamentalTable(readJson('fixtures/fundamental.json')['us-direct']);
const PROFIT_INPUT = {
  base: profitAxisInput(FUND_ROWS),
  display: profitAxisInput(FUND_ROWS, PROFIT),
};

/* ---------------- 원자료 ---------------- */
const series = {
  GDPC1: readCache('fred_GDPC1.csv'),
  UNRATE: readCache('fred_UNRATE.csv'),
  PAYEMS: readCache('fred_PAYEMS.csv'),
  CPILFESL: readCache('fred_CPILFESL.csv'),
  DFEDTARU: readCache('fred_DFEDTARU.csv'),
  DFEDTARL: readCache('fred_DFEDTARL.csv'),
  T10Y2Y: readCache('fred_T10Y2Y.csv'),
  BAMLH0A0HYM2: readCache('fred_BAMLH0A0HYM2.csv'),
  NFCI: readCache('fred_NFCI.csv'),
};

/** 하이일드 OAS 는 FRED 공개 CSV 가 2023-12 이후만 준다 — 그 이전은 build_backtest 와 같은 고정 계수 역추정. */
function oasWithProxy(rows, nfciRows) {
  const nfci = new Map();
  for (const r of nfciRows) {
    const mk = r.d.slice(0, 7);
    if (!nfci.has(mk)) nfci.set(mk, []);
    nfci.get(mk).push(r.v);
  }
  const monthly = new Map([...nfci].map(([k, xs]) => [k, xs.reduce((a, b) => a + b, 0) / xs.length]));
  const have = new Set(rows.map((r) => r.d.slice(0, 7)));
  const out = rows.slice();
  for (const [mk, v] of monthly) {
    if (have.has(mk)) continue;
    out.push({ d: `${mk}-01`, v: Math.min(25, Math.max(1.5, 4.887 + 3.859 * v)) });
  }
  return out.sort((a, b) => (a.d < b.d ? -1 : 1));
}
series.BAMLH0A0HYM2 = oasWithProxy(series.BAMLH0A0HYM2, series.NFCI);

const cutoffOf = (mk) => {
  const [y, m] = mk.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10); // 직전 달 마지막 날
};
const sliceUpTo = (rows, cutoff) => {
  const out = [];
  for (const r of rows) {
    if (r.d > cutoff) break;
    out.push(r);
  }
  return out;
};

/** 그 달(M) 판정 입력 — M-1월까지의 값만. ISM 3종은 이력이 없어 결측으로 둔다. */
function indicatorsAt(mk) {
  const cutoff = cutoffOf(mk);
  const sliced = {};
  for (const [k, rows] of Object.entries(series)) sliced[k] = sliceUpTo(rows, cutoff);
  const auto = computeIndicators({ series: sliced, collectedAt: cutoff });
  const byId = new Map(auto.filter((i) => !i.failed).map((i) => [i.id, i]));
  return MACRO_US.indicators.map((ind) => {
    if (ind.id === 'us-1' || ind.id === 'us-2' || ind.id === 'us-3') {
      return { ...ind, current: null, prior: null, prior2: null, obsDate: null };
    }
    const a = byId.get(ind.id);
    if (!a) return { ...ind, current: null, prior: null, prior2: null, obsDate: null };
    return { ...ind, current: a.current, prior: a.prior, prior2: a.prior2, obsDate: a.obsDate };
  });
}

const PROFIT_BASE = PROFIT_INPUT.base;
const PROFIT_DISPLAY = PROFIT_INPUT.display;

/* 주문(execPct) 비교용 표본 — 배포본 계좌의 목표·현재 비중 모양 그대로. */
const GATE_ROWS = [
  { etf: 'VOO/VTI', currentPct: 50, finalPct: 53.2 },
  { etf: 'XLK', currentPct: 9, finalPct: 9.1 },
  { etf: 'SGOV', currentPct: 12, finalPct: 7.7 },
  { etf: 'GLD', currentPct: 4, finalPct: 5.8 },
];

/** engine/index.js 와 같은 배선: 국면·agreement·단계는 폴백 제외(profitBase) 축만 쓴다.
 *  decisionAxes='display' 는 '금지 배선' — 폴백 포함 축으로 판정하는 것(합의 C-③ 이 막는 것). */
function runMonth({ mk, inds, prior, decisionAxes = 'base' }) {
  const legacy = legacyRegimeTable('us', inds);
  const axesBase = axisScores('us', inds, { profit: PROFIT_BASE }).axes;
  const axesDisplay = axisScores('us', inds, { profit: PROFIT_DISPLAY }).axes;
  const axes = decisionAxes === 'display' ? axesDisplay : axesBase;
  const regime = regimeFromAxes({ axes, legacyTop: legacy.top });
  const agr = agreement(axes);
  const agrBase = agreement(axesBase);
  const agrDisplay = agreement(axesDisplay);
  const decision = decideStage({
    now: { regime, second: legacy.second, gapPoints: legacy.gapPoints, legacyTransition: legacy.transition },
    prior,
    dataQuality: { locked: false, quality: 'HIGH', rows: [], counts: {} },
    agreement: agr,
    stopList: { buyLocked: false, headline: '' },
    manualStage: null,
    evacuation: null,
  });
  const exec = executionTargets({
    stage: decision.stage,
    rows: GATE_ROWS,
    buyLocked: decision.buyLocked,
    evacuation: null,
    cashParkKey: 'SGOV',
  });
  return { legacy, axesBase, axesDisplay, regime, agr, agrBase, agrDisplay, decision, exec };
}

/* 264개월 창 — 2004-11~2026-10 (합의 보고서와 같은 구간). */
const months = ((BT.macro && BT.macro.months) || []).filter((m) => m >= '2004-11' && m <= '2026-10');
const rows = [];
let priorA = { stage: 'HOLD', regime: null, second: null, asOf: null };
let priorA2 = { stage: 'HOLD', regime: null, second: null, asOf: null };
let priorB = { stage: 'HOLD', regime: null, second: null, asOf: null };
let changedB = 0;

for (const mk of months) {
  const inds = indicatorsAt(mk);

  /* A — 폴백 없음(기존). A2 — 폴백 있음(23라운드 표시 축). 판정 입력은 둘 다 base 축. */
  const a = runMonth({ mk, inds, prior: priorA, decisionAxes: 'base' });
  const a2 = runMonth({ mk, inds, prior: priorA2, decisionAxes: 'base' });
  /* B — 금지 배선(폴백 포함 축으로 판정). */
  const b = runMonth({ mk, inds, prior: priorB, decisionAxes: 'display' });

  const sameA = a.decision.stage === a2.decision.stage && a.decision.basis === a2.decision.basis;
  const sameOrders = JSON.stringify(a.exec.map((r) => [r.etf, r.execPct])) === JSON.stringify(a2.exec.map((r) => [r.etf, r.execPct]));
  const diffStage = a.decision.stage !== b.decision.stage;
  if (diffStage) changedB += 1;

  rows.push({
    m: mk,
    growthAvailable: Boolean(a.axesBase.growth && a.axesBase.growth.available),
    agrBase: `${a.agrBase.count}/${a.agrBase.availableAxes}`,
    agrWithFallback: `${a.agrDisplay.count}/${a.agrDisplay.availableAxes}`,
    profitAxisAvailableBase: Boolean(a.axesBase.profit && a.axesBase.profit.available),
    profitAxisAvailableDisplay: Boolean(a.axesDisplay.profit && a.axesDisplay.profit.available),
    regimeBase: a.regime.key,
    regimeWithFallback: b.regime.key,
    weakFlagBase: a.agr.ok,
    weakFlagWithFallback: b.agr.ok,
    stageBase: a.decision.stage,
    stageFallbackDisplayOnly: a2.decision.stage,
    stageIfFallbackUsedForDecision: b.decision.stage,
    stageUnchanged: sameA,
    ordersUnchanged: sameOrders,
    stageChangedByForbiddenWiring: diffStage,
  });

  priorA = { stage: a.decision.stage, regime: a.regime.label, second: a.legacy.second.label, asOf: mk };
  priorA2 = { stage: a2.decision.stage, regime: a2.regime.label, second: a2.legacy.second.label, asOf: mk };
  priorB = { stage: b.decision.stage, regime: b.regime.label, second: b.legacy.second.label, asOf: mk };
}

const count = (key) => rows.reduce((acc, r) => ({ ...acc, [String(r[key])]: (acc[String(r[key])] || 0) + 1 }), {});
const badStage = rows.filter((r) => !r.stageUnchanged);
const badOrders = rows.filter((r) => !r.ordersUnchanged);
const result = {
  meta: {
    generatedAt: new Date().toISOString(),
    months: months.length,
    first: months[0],
    last: months[months.length - 1],
    lag: 'M월 판정에는 M-1월까지의 값만 사용',
    ism: 'ISM 3종(us-1~3)은 과거 이력이 없어 결측(판정 제외) — 값으로 채우지 않았다',
    dataQualityLock: '데이터 품질 잠금은 끈 상태(축→국면→agreement→단계→execPct 구간만 검증)',
    profitFallback: PROFIT,
    wiring: {
      A: '구현본 — 국면·agreement·단계 판정에 폴백 제외 축만 사용(engine/index.js)',
      B: '금지 배선 — 폴백 포함 축으로 판정(합의 C-③ 이 막는 것)',
    },
  },
  verdict: {
    months: months.length,
    stageUnchangedMonths: months.length - badStage.length,
    ordersUnchangedMonths: months.length - badOrders.length,
    stageChangedMonths: badStage.map((r) => r.m),
    ordersChangedMonths: badOrders.map((r) => r.m),
    stageChangesIfFallbackWiredIntoDecision: changedB,
    stageDistributionBase: count('stageBase'),
    stageDistributionForbiddenWiring: count('stageIfFallbackUsedForDecision'),
    agreementTextChangedMonths: rows.filter((r) => r.agrWithFallback !== r.agrBase).length,
    weakAgreementClearedMonths: rows.filter((r) => r.weakFlagBase === false && r.weakFlagWithFallback === true).length,
    regimeChangedByForbiddenWiringMonths: rows.filter((r) => r.regimeBase !== r.regimeWithFallback).length,
  },
  rows,
};

fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
console.log(`\n23라운드 ② CPATAX 회귀 — ${months.length}개월 (${months[0]} ~ ${months[months.length - 1]})`);
console.log(`  폴백 점수 ${PROFIT.score} (${PROFIT.m}, YoY ${PROFIT.yoy}%, 가속 ${PROFIT.accel}%p)`);
console.log(`  A(구현본) 단계 변경 ${badStage.length} / 주문 변경 ${badOrders.length}  ← 0 이어야 통과`);
console.log(`  폴백을 판정에 섞는 금지 배선이면 단계가 바뀌었을 개월: ${changedB}/${months.length}`);
console.log(`  agreement 표기가 달라지는 개월: ${result.verdict.agreementTextChangedMonths} (WEAK 경고가 사라질 개월 ${result.verdict.weakAgreementClearedMonths})`);
console.log(`  금지 배선이면 국면 자체가 바뀌었을 개월: ${result.verdict.regimeChangedByForbiddenWiringMonths}`);
console.log(`  A 단계 분포: ${JSON.stringify(result.verdict.stageDistributionBase)}`);
console.log(`wrote ${path.relative(ROOT, OUT)}`);
if (badStage.length || badOrders.length) process.exitCode = 1;
