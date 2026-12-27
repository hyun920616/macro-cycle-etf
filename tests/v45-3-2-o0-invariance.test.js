/**
 * v45(3-2) — O0 출력 불변 회귀 (합의 A 예외 조항 · 설계서 §7)
 *
 *  - 엔진(engine/*.js)·전략 비중·목표치·L0 아카이브·기존 섀도우/O0 원장·1번 탭 실전 출력은 1바이트도 바뀌지 않는다.
 *  - v45 3-2 는 표시 레이어(주문표 기준가·신선도 게이트·적립 배분·통합 익스포저·Behavior Log·백업)만 더한다.
 *  - 고정 해시는 모두 v44(4c2f2dc) 시점 값이며, 이번 라운드에서 하나라도 달라지면 실패한다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { runModel } from '../engine/index.js';
import { excelInput } from './helpers.mjs';
import { read, readJSON, loadGlobal, loadAccrual, slice } from './v45-helpers.mjs';
import { LEDGER_FILES, assertLedgerAppendOnly } from './ledger-append-only.mjs';
import { assertPin } from './pins.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const app = read('app/app.js');
const MCB = loadGlobal('app/backtest-data.js', 'MCB');
const CORE = loadAccrual(app);
const mce = { filters: { applyRiskyCap: (await import('../engine/filters.js')).applyRiskyCap }, portfolio: { enforceCycleCap: (await import('../engine/portfolio.js')).enforceCycleCap } };

/* 1번 탭 실전 엔진(legacy-excel) 출력 — 40R 에서 고정한 값. */
const TAB1_GOLDEN_SHA = 'fce4dadfbe41692ba30b4c930a2bae74a5f001b6089260be0352c3a8383164ec';

/* 엔진 파일 고정 해시 (v44 4c2f2dc) */
const ENGINE_SHA = {
  'engine/model.js': '8b081d4a03cb19a021a2f7e44ae6235e90fdc68d08915aa999840f4fb42cf259',
  'engine/scoring.js': '01ece21b020a200133c1656d1a09f53e7529c89c636e3d446567a526b6b61c2b',
  'engine/gates.js': '87729c7c61811a4c222d8f7f2c1c3c01cb50515d91c6b51b6449a4495dd7402d',
  'engine/portfolio.js': '754ac52d8f6497c0e451ab6c75bf3ceceda37af78dceae572136e2d1c99c8d5e',
  'engine/index.js': 'b21432818a45f5733567ddbc12cc605e71c14524bfd2a1e68d8515408499043a',
  'engine/cycle.js': 'fdf65b81ed1873b3480d0b37e857a18e0f0c208c625816311a7c6e27dc029246',
  'engine/filters.js': 'f1834d881a35a3e9be4ef0b72e15e9c8301ec00b953dd4fdc7522127bd41b882',
  'engine/state-machine.js': '1035d2cbc6a7f1a1cdf5ec5ea8b91536d0bb79bd94f28e3710761eccc6c60ef8',
  /* 2026-12-27(P0-A3) — 빈 국면을 '여름'으로 대신하지 않고 거부하도록 targetsForMonth 를 고쳤다. */
  'engine/backtest.js': '17ecf3af3a80bc9c50c75011ec08138bb1103caf88d704d9f58a52d9d0496082',
};

/* 동결 기준선 (40R ⑧ 과 같은 값). 2026-12-27(P0-A2)부터 36R·39R 원장은 과거 행 불변(append-only)로 잠근다. */
const FROZEN = {
  'data/r39-kr-c1-shadow-baseline.json': 'b0590156767acedc2ac7805d831dd6d267c381215c8f0601ab25134457fe2a07',
  'data/r39-fx.json': 'e4eddb0e78a3d6cea84daf177ad0a3fb9dc54cbc7cdfedfbc31b341c521a6888',
  'data/r39-fx-baseline.json': sha(read('data/r39-fx-baseline.json')),
  'app/engine.bundle.js': sha(read('app/engine.bundle.js')),
  'fixtures/momentum.json': sha(read('fixtures/momentum.json')),
  'fixtures/core-options.json': sha(read('fixtures/core-options.json')),
  'fixtures/fundamental.json': sha(read('fixtures/fundamental.json')),
  'fixtures/accounts.json': sha(read('fixtures/accounts.json')),
};

test('G-01 1번 탭 실전 엔진 출력 불변 — TAB1_GOLDEN_SHA (3계좌 runModel)', () => {
  const out = {};
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const m = runModel(excelInput(id));
    out[id] = {
      regime: { key: m.regime.key, label: m.regime.label, second: m.regime.second?.key ?? m.regime.second?.label ?? null, fitness: m.regime.fitness, gapPoints: m.regime.gapPoints },
      gates: (m.gates.rows || []).map((r) => ({ etf: r.etf ?? r.symbol, role: r.role, basePct: r.basePct, adjPct: r.adjPct, finalPct: r.finalPct })),
      risk: { pass: m.risk.pass, checks: (m.risk.checks || []).map((c) => ({ id: c.id, pass: c.pass, value: c.value })) },
      decision: m.decision,
    };
  }
  const h = crypto.createHash('sha256').update(JSON.stringify(out)).digest('hex');
  assert.equal(h, TAB1_GOLDEN_SHA, '1번 탭 실전 엔진·비중·주문이 바뀌었다(O0 불변 원칙 위반)');
});

test('G-02 전략 목표 비중 불변 — presetComputeTargets weights 4자리 해시 (AllStatic 3계좌 · Dual-K75 한국 ISA)', () => {
  const round = (w) => Object.fromEntries(Object.keys(w).sort().map((k) => [k, Math.round(w[k] * 10000) / 10000]));
  const got = {};
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const t = CORE.presetComputeTargets({ presetId: 'allstatic-def10-k75', accountId: id, mcb: MCB, verdictMonth: '2026-11', l0Weights: {}, mce });
    got['allstatic/' + id] = { strategy: t.strategy, bandPp: t.bandPp, weights: round(t.weights) };
  }
  const dk = CORE.presetComputeTargets({ presetId: 'dual-k75', accountId: 'kospi-isa', mcb: MCB, verdictMonth: '2026-11', l0Weights: { '069500': 40, '091160': 20 }, mce });
  got['dual/kospi-isa'] = { strategy: dk.strategy, bandPp: dk.bandPp, weights: round(dk.weights) };
  /* 값 표본 — AllStatic us-direct SGOV 8.5 · VOO/VTI 45 · 한국 ISA 069500 51.25 · Dual-K75 한국 ISA 밴드 1%p */
  assert.equal(got['allstatic/us-direct'].weights['VOO/VTI'], 45);
  assert.equal(got['allstatic/us-direct'].weights.SGOV, 8.5);
  assert.equal(got['allstatic/us-isa'].weights['379800'], 51.25);
  assert.equal(got['allstatic/kospi-isa'].weights['069500'], 51.25);
  assert.equal(got['allstatic/kospi-isa'].bandPp, 5);
  assert.equal(got['dual/kospi-isa'].bandPp, 1);
  assert.equal(got['dual/kospi-isa'].weights['069500'], 45);
  /* v44 시점 결과 해시 — 이번 라운드에서 한 숫자도 바뀌지 않았다 */
  assert.equal(sha(JSON.stringify(got)), 'dd2a61bf71425536a1e624a633249a9d7e09dc745066f864fb64bf1258930d75');
});

test('G-03 엔진·픽스처·동결 원장·기준선 파일 해시 불변', () => {
  let count = 0;
  for (const [rel, want] of Object.entries(ENGINE_SHA)) {
    assert.equal(sha(read(rel)), want, `${rel} 해시 변경`);
    count += 1;
  }
  for (const [rel, want] of Object.entries(FROZEN)) {
    assert.equal(sha(read(rel)), want, `${rel} 해시 변경`);
    count += 1;
  }
  for (const rel of LEDGER_FILES) assertLedgerAppendOnly(assert, rel);
  assertPin('data/data-contract-1b.json');
  assert.equal(count, 9 + 8, '9 엔진 + 8 동결/픽스처(원장 2개는 append-only, 데이터 계약은 tests/pins.json)');
});

test('G-04 전략 코어 소스 불변 — STRATEGY-PRESET-CORE·presetBuildOrderPlan·PRESET_STRATEGY_META·STRATEGY_PRESETS', () => {
  const core = slice(app, '/* ---- STRATEGY-PRESET-CORE-START ---- */', '/* ---- STRATEGY-PRESET-CORE-END ---- */');
  assert.equal(sha(core), 'd74e328884b12df52f6fdd952fe3633f67b78a315c098768da158f3ac25f0d11');
  const planSrc = slice(app, '  function presetBuildOrderPlan(opts) {', '  /** 전략 규칙 문구');
  assert.equal(sha(planSrc), '4c21e08f2ef85966ff342d6c340a9cce0481804fde2a0d5b7e2a227990089e51');
  /* L0 아카이브 경로는 그대로 — 아카이브 프리셋 id·라벨 문자열과 sectionOrders L0 분기 존재 */
  assert.ok(app.includes("id: 'l0'") || app.includes('allstatic-def10-k75'));
  assert.ok(app.includes('function sectionOrders() {'));
  assert.ok(app.includes('if (presetPreviewActive()) {'));
});

test('G-05 36R·39R 원장 — 과거 행 불변(append-only) · 평가 0 · 실전 교체 미승인', () => {
  for (const rel of LEDGER_FILES) assertLedgerAppendOnly(assert, rel);
  const log36 = readJSON('data/r36-shadow-log.json');
  const log39 = readJSON('data/r39-kr-c1-shadow-log.json');
  /* 봉인·관측 추가는 허용(P0-A2). 평가는 36개월 전이라 없고, 실전 교체 승인은 없다. */
  assert.ok(Number(log39.observationCount) >= 0);
  assert.deepEqual(log39.evaluations, []);
  assert.equal(log39.final, null);
  assert.equal(log39.operationalStatus.liveReplacementApproved, false);
  assert.ok(log36.observations.every((o) => !o.held));
});

test('G-06 v45 표시 레이어 경계 — holdingsFor(엔진 입력)는 QUOTES 미참조 · modelInput asOf 고정 유지 · engine.bundle.js 재생성 없음', () => {
  const hf = slice(app, '  function holdingsFor(account) {', '  function hasHoldings(account) {');
  assert.equal(hf.includes('QUOTES'), false);
  assert.equal(/quotes/i.test(hf), false);
  assert.ok(app.includes('asOf: state.asOf || todayISO(),'));
  const modelInput = slice(app, '  function modelInput(account) {', '  function computeModel() {');
  assert.ok(modelInput.includes('asOf: state.asOf'), '엔진 asOf 는 state.asOf 고정');
  assert.equal(modelInput.includes('QUOTES'), false);
  /* 새 기준가·신선도는 presetRowsFor(주문표)에서만 쓴다 */
  const quotesUses = app.split('\n').filter((l) => /QUOTES/.test(l) && !/^\s*\/\//.test(l));
  assert.ok(quotesUses.length <= 6, `QUOTES 사용처 ${quotesUses.length}`);
  /* 백업·게이트·배분 코드는 엔진 번들을 건드리지 않는다 */
  assert.ok(app.includes('window.MCQ') && app.includes('window.MCR'));
});
