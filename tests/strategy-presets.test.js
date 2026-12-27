/**
 * 2026-12-24 v43 — 전략 프리셋 선택기(운영 2개: AllStatic-Def10-K75 · ① Dual-K75)
 *
 * AI 단톡방 만장일치 합의(2026-12-24) 반영 검증 항목
 *  - 운영 버튼은 딱 2개: allstatic-def10-k75(기본 · 완전고정 방어형) · dual-k75(수익 우선형)
 *  - l0(오리지널 4계절) · 옛 def10k75(③ Def10-K75 (Core45))는 아카이브(비버튼)로 계산·정의 보존
 *  - 저장값 l0 / def10k75 / def10-k75-c45 → allstatic-def10-k75, dual-k75-c45 → dual-k75 로 안전 이전
 *  - A_B5_K75 = 4계절 평균 고정 + K75 변환(주식 75% 상한 · 코어 45% 하한) — 코어 51.25% 고정 · 비주식 25% · ±5%p
 *  - K75_Core45 = C6 상한 → CYCLE 35% → 주식 75% 상한 → 코어 45% 하한 사수 (±1%p · 계절 신호 적용)
 *  - 한국 ISA 드리프트 주의(목표 51.25/75/25, 실보유는 지금 주문표 규칙의 실측 HYBRID_SELL_MEASURED 에서 읽는다)
 *  - 간이 전략 시뮬레이션 탭 비교 카드: ISA 만기세 9.9% 반영 실측 · L0 참고·미통과 행 · 아카이브/섀도우 각주
 *  - 1번 탭 전역이 활성 전략 기준(히어로·30초 판단·1분 주문표·이번 달 조정·용어 풀이), L0 상세는 참고 표기
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { applyRiskyCap } from '../engine/filters.js';
import { enforceCycleCap, staticMix } from '../engine/portfolio.js';
import { pinDecisions } from './app-dom.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const readJSON = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, p))).digest('hex');

const app = read('app/app.js');
const html = read('app/index.html');
const css = read('app/styles.css');
const sw = read('app/sw.js');

/* app/backtest-data.js → MCB (브라우저와 같은 데이터) */
function loadMCB() {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(read('app/backtest-data.js'), sandbox);
  return sandbox.window.MCB;
}
const MCB = loadMCB();
const LIVE_MCB = MCB;

/* app/app.js 의 순수 계산 구간(STRATEGY-PRESET-CORE)을 그대로 떼어 내 평가한다. */
const coreStart = '/* ---- STRATEGY-PRESET-CORE-START ---- */';
const coreEnd = '/* ---- STRATEGY-PRESET-CORE-END ---- */';
function loadCore() {
  const i = app.indexOf(coreStart);
  const j = app.indexOf(coreEnd);
  assert.ok(i > -1 && j > i, 'STRATEGY-PRESET-CORE 마커가 app.js 에 있다');
  const code = app.slice(i + coreStart.length, j);
  const factory = new Function(
    'MCE',
    code +
      '\nreturn { PRESET_STRATEGY_META, PRESET_ACCOUNT_STRATEGY, ARCHIVED_PRESET_ACCOUNT_STRATEGY, PRESET_EQUITY_KEYS, PRESET_KOSPI_STOCK_KEYS, PRESET_A_B5_K75_DRIFT_NOTE, PRESET_TARGET_DRIFT_NOTE, presetDriftWarning, presetAccountStrategy, presetAccountBand, presetStaticMix, presetDef10Mix, presetLatestFilterCap, presetK75Core45Transform, presetComputeTargets, presetBuildOrderPlan, presetRuleText };',
  );
  return factory({ filters: { applyRiskyCap }, portfolio: { enforceCycleCap } });
}
const CORE = loadCore();
const MCE_DEPS = { filters: { applyRiskyCap }, portfolio: { enforceCycleCap } };

const near = (a, b, eps = 1e-5) => Math.abs(a - b) <= eps;
const sum = (o) => Object.values(o).reduce((s, v) => s + Number(v), 0);

/* ---------------- 1. 프리셋 정의·라벨·기본값 ---------------- */

test('SP-1 프리셋은 운영 2개뿐 — AllStatic-Def10-K75(기본) · ① Dual-K75, l0/def10k75/AllStatic-K75 는 버튼 아님', () => {
  const presetsBlock = app.slice(app.indexOf('var STRATEGY_PRESETS = ['), app.indexOf('/* 운영 버튼 아님'));
  assert.ok(presetsBlock.includes("id: 'allstatic-def10-k75'") && presetsBlock.includes("label: 'AllStatic-Def10-K75'"));
  assert.ok(presetsBlock.includes("id: 'dual-k75'") && presetsBlock.includes("label: '① Dual-K75'"));
  assert.ok(presetsBlock.includes("short: 'AllStatic-Def10-K75'") && presetsBlock.includes("short: '① Dual-K75'"));
  assert.ok(presetsBlock.includes("badge: '완전고정 방어형'") && presetsBlock.includes("badge: '수익 우선형'"));
  assert.equal((presetsBlock.match(/id: '/g) || []).length, 2, '운영 버튼은 딱 2개');
  assert.ok(!presetsBlock.includes("id: 'l0'"), 'l0 는 운영 버튼 아님');
  assert.ok(!presetsBlock.includes("id: 'def10k75'"), '옛 def10k75 는 운영 버튼 아님');
  assert.ok(!presetsBlock.includes("id: 'def10-k75-c45'"), '옛 ID 재사용 금지');
  assert.ok(!presetsBlock.includes("id: 'allstatic-k75'"), 'AllStatic-K75 는 운영 버튼 금지');
  assert.ok(!app.includes('② ISA-L0'), '② ISA-L0 없음');

  /* 아카이브(비버튼)에 l0 와 옛 def10k75 가 보존된다 */
  const archBlock = app.slice(app.indexOf('var ARCHIVED_STRATEGY_PRESETS = ['), app.indexOf('/* 예전 저장값 이전표'));
  assert.ok(archBlock.includes("id: 'l0'") && archBlock.includes("archived: true"), 'l0 아카이브 보존');
  assert.ok(archBlock.includes("id: 'def10k75'") && archBlock.includes("legacyIds: ['def10-k75-c45']"), '옛 def10k75 + 옛 ID 보존');
  assert.ok(archBlock.includes('archiveNote'), '아카이브 사유 기록');

  assert.ok(app.includes("var PRESET_STORE = 'mcpwa.strategyPreset.v1';"), '분리된 현재 보기 키');
  assert.ok(app.includes("var PRESET_DEFAULT_STORE = 'mcpwa.strategyDefault.v1';"), '저장된 기본 전략 키');
  assert.ok(app.includes("var PRESET_DEFAULT = 'allstatic-def10-k75';"), '기본값 = AllStatic-Def10-K75 (합의 1위)');
  assert.ok(app.includes("'dual-k75-c45': 'dual-k75'"), '옛 ① ID 이전');
  assert.ok(app.includes("l0: 'allstatic-def10-k75'") && app.includes("def10k75: 'allstatic-def10-k75'") && app.includes("'def10-k75-c45': 'allstatic-def10-k75'"), 'l0·def10k75 이전');
  assert.ok(app.includes('function normalizePresetId(raw, fallback)'));
  assert.ok(app.includes('function loadDefaultStrategyPreset()') && app.includes('function saveDefaultStrategyPreset(id)'));
  assert.ok(app.includes('function loadStrategyPreset()') && app.includes('function saveStrategyPreset(id)'));
  assert.ok(app.includes('var defaultStrategyPreset = loadDefaultStrategyPreset();'));
  assert.ok(app.includes('var strategyPreset = loadStrategyPreset();'));
});

test('SP-2 계좌별 전략 매핑 — AllStatic-Def10-K75: A_B5_Def10·A_B5·A_B5_K75 / ① Dual-K75: A_B5·A_B5·K75_Core45 + 아카이브 보존', () => {
  assert.deepEqual(CORE.PRESET_ACCOUNT_STRATEGY['allstatic-def10-k75'], { 'us-direct': 'A_B5_Def10', 'us-isa': 'A_B5', 'kospi-isa': 'A_B5_K75' });
  assert.deepEqual(CORE.PRESET_ACCOUNT_STRATEGY['dual-k75'], { 'us-direct': 'A_B5', 'us-isa': 'A_B5', 'kospi-isa': 'K75_Core45' });
  assert.equal(Object.keys(CORE.PRESET_ACCOUNT_STRATEGY).length, 2, '운영 매핑 2개');
  assert.equal(CORE.presetAccountStrategy('allstatic-def10-k75', 'us-direct'), 'A_B5_Def10');
  assert.equal(CORE.presetAccountStrategy('allstatic-def10-k75', 'us-isa'), 'A_B5');
  assert.equal(CORE.presetAccountStrategy('allstatic-def10-k75', 'kospi-isa'), 'A_B5_K75');
  assert.equal(CORE.presetAccountStrategy('dual-k75', 'us-direct'), 'A_B5');
  assert.equal(CORE.presetAccountStrategy('dual-k75', 'kospi-isa'), 'K75_Core45');
  /* 아카이브 계산 보존 — l0 / 옛 def10k75 */
  assert.equal(CORE.presetAccountStrategy('l0', 'us-direct'), 'L0');
  assert.equal(CORE.presetAccountStrategy('def10k75', 'us-direct'), 'A_B5_Def10');
  assert.equal(CORE.presetAccountStrategy('def10k75', 'kospi-isa'), 'K75_Core45');
  assert.equal(CORE.presetAccountStrategy('def10-k75-c45', 'us-direct'), 'A_B5_Def10');
  /* 밴드 — AllStatic-Def10-K75 는 3계좌 모두 ±5%p, ① Dual-K75 는 한국 ISA 만 ±1%p */
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) assert.equal(CORE.presetAccountBand('allstatic-def10-k75', id), 5, `${id} ±5%p`);
  assert.equal(CORE.presetAccountBand('dual-k75', 'us-direct'), 5);
  assert.equal(CORE.presetAccountBand('dual-k75', 'us-isa'), 5);
  assert.equal(CORE.presetAccountBand('dual-k75', 'kospi-isa'), 1);
  assert.equal(CORE.presetAccountBand('l0', 'kospi-isa'), 1);
});

/* ---------------- 2. A_B5 · Def10 · A_B5_K75 비중 ---------------- */

test('SP-3 A_B5 = 4계절 단순평균 고정(엔진 staticMix 와 일치, 합 100) · 밴드 ±5%p · C6 OFF', () => {
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const acc = MCB.accounts[id];
    const ours = CORE.presetStaticMix(acc.targetsBySeason, acc.keys);
    const eng = staticMix(acc.targetsBySeason);
    assert.ok(near(sum(ours), 100, 1e-9), `${id} 합 100`);
    for (const k of acc.keys) assert.ok(near(ours[k], eng[k], 1e-9), `${id} ${k} staticMix 일치`);
    const meta = CORE.PRESET_STRATEGY_META.A_B5;
    assert.equal(meta.bandPp, 5);
    assert.equal(meta.c6, false);
    assert.equal(meta.fixed, true);
  }
  const us = CORE.presetStaticMix(MCB.accounts['us-direct'].targetsBySeason, MCB.accounts['us-direct'].keys);
  assert.ok(near(us['VOO/VTI'], 51.25));
  assert.ok(near(us.SGOV, 5.5));
  assert.ok(near(us.GLD, 6.75));
});

test('SP-4 A_B5_Def10 = 코어 45.00% · 섹터 7종 24.75% · SGOV 8.50% · IEF 10.00% · TLT 3.00% · GLD 8.75% · 합 100%', () => {
  const acc = MCB.accounts['us-direct'];
  const A = CORE.presetStaticMix(acc.targetsBySeason, acc.keys);
  const d = CORE.presetDef10Mix(A);
  const sectors = ['XLK', 'XLY', 'XLI', 'XLF', 'XLV', 'XLP', 'XLU'];
  assert.ok(near(d['VOO/VTI'], 45.0));
  assert.ok(near(d.SGOV, 8.5));
  assert.ok(near(d.IEF, 10.0));
  assert.ok(near(d.TLT, 3.0));
  assert.ok(near(d.GLD, 8.75));
  assert.ok(near(sum(Object.fromEntries(sectors.map((k) => [k, d[k]]))), 24.75, 1e-5), '섹터 7종 합 24.75');
  assert.ok(near(sum(d), 100, 1e-5), 'Def10 합계 100%');
  for (const k of acc.keys) assert.ok(d[k] != null && d[k] >= 0, `${k} 비중 존재`);
  assert.ok(near(d.XLK, 5.644737, 1e-5));
  const targets = CORE.presetComputeTargets({ presetId: 'allstatic-def10-k75', accountId: 'us-direct', mcb: MCB, verdictMonth: '2026-12', l0Weights: {}, mce: MCE_DEPS });
  assert.equal(targets.strategy, 'A_B5_Def10');
  assert.equal(targets.bandPp, 5);
  assert.equal(targets.c6, false);
  assert.ok(near(sum(targets.weights), 100, 1e-5));
});

test('SP-4b A_B5_K75 = 4계절 평균 고정 + 주식 75% 상한 → 코어 51.25% · 총주식 75% · 비주식 25% · 합 100% (보고서 §2·§5-1 4자리 일치)', () => {
  const acc = MCB.accounts['kospi-isa'];
  const t = CORE.presetComputeTargets({ presetId: 'allstatic-def10-k75', accountId: 'kospi-isa', mcb: MCB, verdictMonth: '2026-12', l0Weights: {}, mce: MCE_DEPS });
  assert.equal(t.strategy, 'A_B5_K75');
  assert.equal(t.bandPp, 5);
  assert.equal(t.c6, false);
  assert.equal(t.meta.fixed, true);
  assert.ok(near(t.weights['069500'], 51.25, 1e-9), '코어 069500 51.25%');
  assert.ok(near(t.weights['423160'], 12.5, 1e-9) && near(t.weights['114260'], 12.5, 1e-9), 'KOFR 12.5% + 국고채3년 12.5%');
  const stock = CORE.PRESET_KOSPI_STOCK_KEYS.reduce((s, k) => s + (Number(t.weights[k]) || 0), 0);
  assert.ok(near(stock, 75, 1e-9), '총주식 정확히 75%');
  assert.ok(near(sum(t.weights), 100, 1e-9), '합계 100%');
  /* 보고서 §2 비중(4자리) — 반도체 4.45 · 경기소비재 2.14 · 자동차 2.31 · 은행 2.64 · 증권 1.48 · 철강 1.48 · 헬스케어 3.46 · 필수소비재 2.47 · 고배당 3.30 */
  const want = { '091160': 4.4531, '266390': 2.1441, '091180': 2.309, '091170': 2.6389, '102970': 1.4844, '117680': 1.4844, '266420': 3.4635, '266410': 2.474, '279530': 3.2986 };
  for (const [k, v] of Object.entries(want)) assert.ok(near(t.weights[k], v, 1e-4), `${k} ≈ ${v}`);
  for (const k of acc.keys) assert.ok(t.weights[k] != null && t.weights[k] >= 0, `${k} 비중`);
  assert.equal(t.k75.c6Applied, false, 'C6 미적용');
  assert.equal(t.k75.stockCapApplied, true, '주식 75% 상한 발동');
  assert.equal(t.k75.coreFloorApplied, false, '코어 51.25% ≥ 45% 라 하한 미발동');
  assert.ok(near(t.k75.coreAfter, 51.25, 1e-9) && near(t.k75.stockAfter, 75, 1e-6) && near(t.k75.nonStockAfter, 25, 1e-6));
  /* 시즌과 무관하게 같은 고정 목표(완전 고정형)임을 확인 — 다른 기준월에도 동일 */
  const t2 = CORE.presetComputeTargets({ presetId: 'allstatic-def10-k75', accountId: 'kospi-isa', mcb: MCB, verdictMonth: '2020-03', l0Weights: {}, mce: MCE_DEPS });
  assert.deepEqual(t2.weights, t.weights, '완전 고정형 — 기준월·C6 신호와 무관');
});

test('SP-4c AllStatic-Def10-K75 3계좌 목표 — 미국 직투 Def10, 미국 ISA A_B5, 한국 ISA A_B5_K75 (C6 모두 OFF)', () => {
  for (const [id, st] of [['us-direct', 'A_B5_Def10'], ['us-isa', 'A_B5'], ['kospi-isa', 'A_B5_K75']]) {
    const t = CORE.presetComputeTargets({ presetId: 'allstatic-def10-k75', accountId: id, mcb: MCB, verdictMonth: '2026-12', l0Weights: {}, mce: MCE_DEPS });
    assert.equal(t.strategy, st, id);
    assert.equal(t.bandPp, 5, id);
    assert.equal(t.c6, false, id);
    assert.equal(t.meta.fixed, true, id);
    assert.ok(near(sum(t.weights), 100, 1e-4), `${id} 합 100`);
  }
});

/* ---------------- 3. K75_Core45 — 코어 45% 사수 · 주식 75% 상한 · 비주식 25% ---------------- */

function k75orcu(base, cap = 100) {
  const acc = MCB.accounts['kospi-isa'];
  return CORE.presetK75Core45Transform({
    baseWeights: base,
    roles: acc.roles,
    riskyCapAccount: acc,
    applyRiskyCap,
    enforceCycleCap,
    c6Cap: cap,
  });
}
const KOSPI_STOCK = CORE.PRESET_EQUITY_KEYS['kospi-isa'];
const stockTotal = (w) => KOSPI_STOCK.reduce((s, k) => s + (Number(w[k]) || 0), 0);

test('SP-5 K75_Core45 주식 75% 상한 — 초과 시 코어 유지·코어 외 주식 비례 축소, 비주식 KOFR 12.5%+국고채 12.5%', () => {
  const base = { '069500': 50, '091160': 10, '266390': 5, '091180': 5, '091170': 5, '102970': 5, '266420': 3, '266410': 2, '279530': 5, '423160': 5, '114260': 5 };
  const { weights: w, info } = k75orcu(base, 100);
  assert.equal(info.stockCapApplied, true);
  assert.ok(near(stockTotal(w), 75, 1e-6), '총 주식 75%');
  assert.ok(near(w['423160'], 12.5) && near(w['114260'], 12.5), 'KOFR 12.5 · 국고채 12.5');
  assert.ok(near(w['069500'], 50), '코어는 유지');
  assert.equal(info.coreFloorApplied, false, '코어 50 ≥ 45 라 하한 미발동');
  assert.ok(near(sum(w), 100, 1e-6), '합계 100%');
  assert.ok(near(w['091160'], 6.25) && near(w['266420'], 1.875), '코어 외 주식 비례 축소');
});

test('SP-6 K75_Core45 코어 45% 하한 사수 — C6 상한(65%) 후 코어가 45% 미만이면 부족분만큼 코어 외 주식 비례 축소', () => {
  const base = { '069500': 52.1134, '091160': 7.9794, '091180': 3.9258, '091170': 4.3959, '102970': 2.5031, '266390': 3.4928, '117680': 2.7381, '266420': 4.5608, '266410': 3.3361, '279530': 4.5237, '423160': 6.4639, '114260': 3.967 };
  const { weights: w, info } = k75orcu(base, 65);
  assert.equal(info.c6Applied, true);
  assert.equal(info.stockCapApplied, true, 'C6 후에도 주식이 75%를 넘어 상한 발동');
  assert.equal(info.coreFloorApplied, true, 'C6 후 코어가 45% 미만이라 하한 발동');
  assert.ok(near(w['069500'], 45, 1e-9), '코어 정확히 45.00%');
  assert.ok(near(stockTotal(w), 75, 1e-6), '총 주식 75% 유지');
  assert.ok(near(w['423160'], 12.5) && near(w['114260'], 12.5), '비주식 25% = KOFR 12.5 + 국고채 12.5');
  assert.ok(near(sum(w), 100, 1e-6), '합계 100%');
  assert.ok(info.stockAfter <= 75 + 1e-6 && info.nonStockAfter >= 25 - 1e-6 && info.coreAfter >= 45 - 1e-6);
  assert.ok(info.coreBefore < 45 && info.shortfall > 0 && info.floorScale > 0 && info.floorScale < 1);
});

test('SP-7 K75_Core45 극단 상한(C6 30%)에서도 코어 45% 사수·주식 ≤75·비주식 ≥25·합계 100', () => {
  const base = { '069500': 45, '091160': 0, '266390': 0, '091180': 0, '091170': 2, '102970': 0, '117680': 0, '266420': 10, '266410': 8, '279530': 8, '423160': 17, '114260': 10 };
  const { weights: w, info } = k75orcu(base, 30);
  assert.equal(info.c6Applied, true);
  assert.ok(near(w['069500'], 45, 1e-9), '코어 45% 사수');
  assert.ok(stockTotal(w) <= 75 + 1e-6, '주식 75% 이하');
  assert.ok(near(w['423160'] + w['114260'], 100 - stockTotal(w), 1e-6), '비주식 합 = 100 − 주식');
  assert.ok(w['423160'] + w['114260'] >= 25 - 1e-6, '비주식 25% 이상');
  assert.ok(near(sum(w), 100, 1e-6), '합계 100%');
  const zv = Object.values(w);
  assert.ok(zv.every((v) => v >= -1e-9), '음수 없음');
});

test('SP-8 K75_Core45 — L0 4계절 평균에 2026-12-27 의 위험 신호(C6 65%)를 걸어도 규칙 통과', () => {
  /* 12월 신호는 월말까지 매일 바뀐다. 그날 값을 적어 두고 쓴다. */
  const MCB = { ...LIVE_MCB, filters: { accounts: { 'kospi-isa': { months: [{ m: '2026-11', cap: 65 }, { m: '2026-12', cap: 65 }] } } } };
  const acc = MCB.accounts['kospi-isa'];
  const base = CORE.presetStaticMix(acc.targetsBySeason, acc.keys);
  const cap = CORE.presetLatestFilterCap(MCB.filters.accounts['kospi-isa'].months, '2026-12');
  assert.equal(cap.cap, 65);
  assert.equal(cap.month, '2026-12');
  const capped = CORE.presetLatestFilterCap([{ m: '2026-11', cap: 80 }, { m: '2026-12', cap: 65 }, { m: '2027-01', cap: 100 }], '2026-12');
  assert.equal(capped.cap, 65);
  const { weights: w, info } = k75orcu(base, cap.cap);
  assert.ok(w['069500'] >= 45 - 1e-9, '코어 ≥ 45%');
  assert.ok(near(w['069500'], 45.4778, 1e-3), 'C6 후 코어 하한 없이 45.48%');
  assert.equal(info.coreFloorApplied, false);
  assert.ok(near(stockTotal(w), 75, 1e-6), '주식 75% 상한 발동');
  assert.ok(near(w['423160'], 12.5) && near(w['114260'], 12.5));
  assert.ok(info.stockCapApplied);
  assert.ok(near(sum(w), 100, 1e-6));
  const t = CORE.presetComputeTargets({ presetId: 'dual-k75', accountId: 'kospi-isa', mcb: MCB, verdictMonth: '2026-12', l0Weights: base, mce: MCE_DEPS });
  assert.equal(t.strategy, 'K75_Core45');
  assert.equal(t.bandPp, 1);
  assert.equal(t.c6, true);
  assert.equal(t.meta.fixed, false, 'Dual-K75 한국 ISA 는 계절 신호 적용');
  assert.ok(t.k75 && t.k75.coreAfter >= 45 && t.k75.stockAfter <= 75 && t.k75.nonStockAfter >= 25);
});

test('SP-9 규칙 문구 — K75_Core45 계절·±1%p, A_B5·Def10 완전 고정형, A_B5_K75 계절 신호 미적용·드리프트', () => {
  const k = CORE.presetRuleText('K75_Core45');
  assert.ok(CORE.PRESET_STRATEGY_META.K75_Core45.label.includes('K75_Core45'));
  assert.ok(k.includes('코어 45%') && k.includes('사수') && k.includes('주식 75% 상한') && k.includes('비주식 25%') && k.includes('KOFR 12.5%') && k.includes('국고채3년 12.5%') && k.includes('±1%p') && k.includes('계절 신호 적용'));
  assert.ok(k.includes('목표 비중 기준') && k.includes('드리프트가 발생'));
  const a = CORE.presetRuleText('A_B5');
  assert.ok(a.includes('4계절 평균 고정') && a.includes('±5%p') && a.includes('C6 OFF') && a.includes('계절 신호 미적용'));
  const d = CORE.presetRuleText('A_B5_Def10');
  assert.ok(d.includes('45%') && d.includes('24.75%') && d.includes('8.5%') && d.includes('10%') && d.includes('3%') && d.includes('8.75%') && d.includes('계절 신호 미적용'));
  const ak = CORE.presetRuleText('A_B5_K75');
  assert.ok(CORE.PRESET_STRATEGY_META.A_B5_K75.label.includes('A_B5_K75'));
  assert.ok(ak.includes('4계절 평균 고정') && ak.includes('계절 신호 미적용'));
  assert.ok(ak.includes('51.25%') && ak.includes('75%') && ak.includes('25%') && ak.includes('KOFR 12.5%') && ak.includes('국고채3년 12.5%') && ak.includes('±5%p') && ak.includes('C6 OFF'));
  assert.ok(ak.includes('목표 비중 기준') && ak.includes('드리프트가 발생'));
});

test('SP-9b 한국 ISA 드리프트 주의 문구 — 목표 51.25/75/25 · 실보유 밴드 드리프트 코어 최저 38.98% · 총주식 최대 79.43% · 비주식 최소 20.52% · 무관리형 아님', () => {
  const w = CORE.presetDriftWarning();
  assert.equal(w, CORE.PRESET_A_B5_K75_DRIFT_NOTE);
  for (const s of ['51.25%', '총주식 75%', '비주식 25%', '38.98%', '79.43%', '20.52%', '2026-11-25', '2026-02-26', '±5%p', '무관리형이 아닙니다']) assert.ok(w.includes(s), `드리프트 문구 누락: ${s}`);
  assert.ok(CORE.PRESET_TARGET_DRIFT_NOTE.includes('주식 75% 상한') && CORE.PRESET_TARGET_DRIFT_NOTE.includes('코어 45% 하한') && CORE.PRESET_TARGET_DRIFT_NOTE.includes('목표 비중 기준') && CORE.PRESET_TARGET_DRIFT_NOTE.includes('드리프트가 발생'));
  /* 위 상수는 옛 엔진(매달 75% 상한 점검)의 값이라 화면에는 쓰지 않는다. 화면은 지금 주문표 규칙의 실측을 읽는다. */
  assert.equal(app.split('PRESET_A_B5_K75_DRIFT_NOTE').length, 3, '정의와 presetDriftWarning 뿐');
  assert.equal(app.split('presetDriftWarning').length, 2, '화면에서 부르지 않는다');
  assert.ok(app.includes('function presetDriftNoteHtml()') && app.includes('function krDriftText()') && app.includes('function presetDriftBrief()'));
});

/* ---------------- 4. 1분 매수 주문표 — 밴드·매수/매도·이유 ---------------- */

const usAcc = MCB.accounts['us-direct'];
const A5 = CORE.presetStaticMix(usAcc.targetsBySeason, usAcc.keys);
const prices = { 'VOO/VTI': 100, XLK: 50, XLY: 40, XLI: 30, XLF: 25, XLV: 20, XLP: 20, XLU: 20, SGOV: 100, IEF: 90, TLT: 90, GLD: 200 };
function mkRows(weightsPct, totalValue) {
  return usAcc.keys.map((k) => ({ etf: k, role: usAcc.roles[k], price: prices[k], heldQty: totalValue > 0 ? (totalValue * ((weightsPct[k] || 0) / 100)) / prices[k] : 0, heldValue: totalValue * ((weightsPct[k] || 0) / 100) }));
}

test('SP-10 빈 계좌 — 신규 현금 $1,000 을 A_B5 목표 비율대로 첫 매수, 합계 ≤ $1,000', () => {
  const plan = CORE.presetBuildOrderPlan({ weights: A5, rows: mkRows({}, 0), bandPp: 5, contribution: 1000, cash: 0, addCash: 0, lotSize: 0 });
  assert.equal(plan.empty, true);
  assert.equal(plan.sellCount, 0);
  assert.ok(plan.buyCount >= 10, '목표 > 0 종목은 첫 매수');
  assert.ok(plan.buyTotal <= 1000 + 1e-6 && plan.buyTotal > 990, '신규 현금 한도');
  const voo = plan.rows.find((r) => r.etf === 'VOO/VTI');
  assert.equal(voo.side, '매수');
  assert.ok(near(voo.amount, 512.5, 1.0), 'VOO 51.25% × $1,000');
  assert.ok(voo.reason.includes('첫 매수'));
});

test('SP-11 밴드 안 — 목표와 같은 비중이면 매도 없이 신규 현금만 목표 비율대로 매수', () => {
  const plan = CORE.presetBuildOrderPlan({ weights: A5, rows: mkRows(A5, 100000), bandPp: 5, contribution: 1000, cash: 0, addCash: 0, lotSize: 0 });
  assert.equal(plan.empty, false);
  assert.equal(plan.rebal.needed, false);
  assert.equal(plan.sellCount, 0);
  assert.ok(plan.buyCount >= 10);
  assert.ok(Math.abs(plan.buyTotal - 1000) < 2, '신규 현금 거의 전액 배분');
  assert.ok(plan.rows.every((r) => r.reason.includes('밴드 ±5%p 안')), '이유에 밴드 안 표시');
});

test('SP-12 밴드 ±5%p 초과 — SGOV 100% 보유에서 A_B5 로: 초과 종목 매도·부족 종목 매수, 밴드 1%p 와 결과가 다르다', () => {
  const hold = { SGOV: 100 };
  const plan5 = CORE.presetBuildOrderPlan({ weights: A5, rows: mkRows(hold, 100000), bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0 });
  assert.equal(plan5.rebal.needed, true);
  const sgov = plan5.rows.find((r) => r.etf === 'SGOV');
  assert.equal(sgov.side, '매도');
  assert.ok(sgov.reason.includes('밴드 ±5%p 초과') && sgov.reason.includes('−94.5%p'));
  assert.ok(plan5.sellTotal > 0 && plan5.buyTotal > 0);
  assert.ok(plan5.buyTotal <= plan5.sellTotal + 1e-6, '매도 대금 안에서 매수');
  assert.ok(plan5.sellCount >= 1 && plan5.buyCount >= 8);
  assert.ok(plan5.buyTotal > 94000, '남은 현금을 부족 종목에까지 배분(현금 방치 없음)');
  const drift = { ...A5, SGOV: A5.SGOV + 3, GLD: A5.GLD - 3 };
  const inBand = CORE.presetBuildOrderPlan({ weights: A5, rows: mkRows(drift, 100000), bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0 });
  assert.equal(inBand.rebal.needed, false);
  assert.equal(inBand.buyCount + inBand.sellCount, 0, '밴드 5%p 안이면 주문 없음');
});

test('SP-13 밴드 ±1%p(K75_Core45) — 3%p 이탈이면 매도/매수 발동, 밴드 5%p(A_B5)에서는 같은 이탈이 유지', () => {
  const drift5 = { ...A5, SGOV: A5.SGOV + 3, GLD: A5.GLD - 3 };
  const rows = mkRows(drift5, 100000);
  const p1 = CORE.presetBuildOrderPlan({ weights: A5, rows, bandPp: 1, contribution: 0, cash: 0, addCash: 0, lotSize: 0 });
  const p5 = CORE.presetBuildOrderPlan({ weights: A5, rows, bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0 });
  assert.equal(p1.rebal.needed, true);
  assert.equal(p1.rows.find((r) => r.etf === 'SGOV').side, '매도');
  assert.equal(p1.rows.find((r) => r.etf === 'GLD').side, '매수');
  assert.ok(p1.rows.find((r) => r.etf === 'SGOV').reason.includes('밴드 ±1%p 초과'));
  assert.equal(p5.rebal.needed, false);
  assert.equal(p5.buyCount + p5.sellCount, 0);
});

test('SP-14 주문표 이유 문구 — 각 주문에 목표/현재/차이/밴드 이유가 붙는다 (매수·매도·유지 모두)', () => {
  const plan = CORE.presetBuildOrderPlan({ weights: A5, rows: mkRows({ SGOV: 100 }, 100000), bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0 });
  assert.ok(plan.rows.every((r) => typeof r.reason === 'string' && r.reason.length > 0), '모든 종목 이유 있음');
  assert.ok(plan.rows.filter((r) => r.side === '매수').every((r) => (r.reason.includes('목표') && r.reason.includes('현재')) || r.reason.includes('첫 매수')));
  const kept = plan.rows.find((r) => r.side === '유지');
  assert.ok(kept === undefined || kept.reason.includes('유지') || kept.reason.includes('밴드'), '유지 종목 문구');
});

test('SP-14b A_B5_K75 주문표 동기화 — 코어 51.25% 목표·±5%p 밴드로 매수/매도가 같은 목표를 향한다', () => {
  const acc = MCB.accounts['kospi-isa'];
  const t = CORE.presetComputeTargets({ presetId: 'allstatic-def10-k75', accountId: 'kospi-isa', mcb: MCB, verdictMonth: '2026-12', l0Weights: {}, mce: MCE_DEPS });
  const kPrices = {};
  for (const k of acc.keys) kPrices[k] = 10000;
  const mkK = (w, total) => acc.keys.map((k) => ({ etf: k, role: acc.roles[k], price: kPrices[k], heldQty: total > 0 ? ((total * ((w[k] || 0) / 100)) / kPrices[k]) : 0, heldValue: total * ((w[k] || 0) / 100) }));
  /* 목표 그대로면 밴드 안 — 매도 없음 */
  const at = CORE.presetBuildOrderPlan({ weights: t.weights, rows: mkK(t.weights, 10000000), bandPp: t.bandPp, contribution: 1000000, cash: 0, addCash: 0, lotSize: 1 });
  assert.equal(at.rebal.needed, false);
  assert.equal(at.sellCount, 0);
  /* 코어를 6%p 빼고 다른 주식으로 밀어 드리프트 → 밴드 ±5%p 초과 매도/매수 */
  const drift = { ...t.weights, '069500': 45.25, '091160': 10.45 };
  const pl = CORE.presetBuildOrderPlan({ weights: t.weights, rows: mkK(drift, 10000000), bandPp: t.bandPp, contribution: 0, cash: 0, addCash: 0, lotSize: 1 });
  assert.equal(pl.rebal.needed, true);
  const coreRow = pl.rows.find((r) => r.etf === '069500');
  assert.equal(coreRow.side, '매수', '줄어든 코어를 목표 51.25%까지 매수');
  assert.ok(near(coreRow.targetPct, 51.25, 1e-6));
  const semiRow = pl.rows.find((r) => r.etf === '091160');
  assert.equal(semiRow.side, '매도', '늘어난 반도체를 목표 4.45%까지 매도');
  assert.ok(pl.sellTotal > 0 && pl.buyTotal > 0);
  assert.ok(pl.buyTotal <= pl.sellTotal + 1e-6, '매도 대금 안에서 매수');
  /* 3%p 드리프트는 ±5%p 밴드 안 — 새 현금만 배분 */
  const mild = { ...t.weights, '069500': 48.25, '091160': 7.45 };
  const pm = CORE.presetBuildOrderPlan({ weights: t.weights, rows: mkK(mild, 10000000), bandPp: t.bandPp, contribution: 1000000, cash: 0, addCash: 0, lotSize: 1 });
  assert.equal(pm.rebal.needed, false, '3%p 이탈은 ±5%p 밴드 안');
  assert.equal(pm.sellCount, 0);
});

/* ---------------- 5. 화면 연동 (소스 검증) ---------------- */

test('SP-15 기본 경로 보존 — l0 계산 경로(legacy quick30Html·contributionResultHtml 3열 매수 전용)는 아카이브용으로 그대로', () => {
  const q = app.slice(app.indexOf('function quick30Html() {'), app.indexOf('function btMixList('));
  assert.ok(q.indexOf('presetPreviewActive()') > -1 && q.indexOf('presetPreviewActive()') < q.indexOf('var m = model;'), '프리셋일 때만 전략 기준으로 분기');
  const c = app.slice(app.indexOf('function contributionResultHtml() {'), app.indexOf('function buySheetHtml() {'));
  /* 2026-12-27(D2) — 프리셋 경로가 비면(backtest-data 실패) 폐기된 L0 주문표로 넘어가지 않고 막는다. */
  assert.ok(c.includes('if (presetPreviewActive()) {') && c.includes('var pvc = presetContributionHtml();') && c.includes('if (pvc) return pvc;'));
  assert.ok(c.includes('MCE.portfolio.planContribution({ rows: contribRows(), amount: c.amount, lotSize: lot })'));
  assert.ok(c.includes('<thead><tr><th>종목</th><th>수량</th><th>금액</th></tr></thead>'));
  assert.equal((c.match(/<th>/g) || []).length, 3, '기본 경로는 매수 전용 3열');
  assert.ok(!/>매도</.test(c), '기본 경로에 매도 없음');
  assert.ok(app.includes("var PRESET_DEFAULT = 'allstatic-def10-k75';"));
});

test('SP-16 전략 선택기 배치·연동 — #strategy-bar 버튼 2개, 드리프트 안내, 전략 비교 카드가 L0 카드보다 먼저', () => {
  const sb = html.indexOf('id="strategy-bar"');
  const q = html.indexOf('id="quick30"');
  assert.ok(sb > -1 && sb < q, '#strategy-bar 가 30초 판단 카드 위');
  const bar = app.slice(app.indexOf('function strategyBarHtml() {'), app.indexOf('function presetQuick30Html('));
  assert.ok(bar.includes('data-preset=') && bar.includes('aria-pressed='));
  assert.ok(bar.includes('sp-badge') && bar.includes('기본값으로 설정') && bar.includes('기본값으로 돌아가기'));
  assert.ok(bar.includes('data-set-default='), '기본값으로 설정 버튼');
  assert.ok(bar.includes('presetStatusText') && bar.includes('defaultStrategyPreset'), '저장된 기본 전략 기준 배지·버튼');
  assert.ok(bar.includes('sp-summary') && bar.includes('sp-acc'), '계좌별 요약·적용 규칙');
  assert.ok(bar.includes('전략 선택 · 운영 2개'), '운영 2개 표기');
  assert.ok(bar.includes('allstatic-def10-k75') && bar.includes('presetDriftBrief()'), 'AllStatic 선택 시 드리프트 안내');
  assert.ok(!bar.includes('l0') && !bar.includes('def10k75') && !bar.includes('allstatic-k75'), '선택기에 아카이브·섀도우·옛 버튼 없음');
  assert.ok(app.includes("strategyBarEl.addEventListener('click'") && app.includes('[data-set-default]') && app.includes('function setDefaultStrategyPreset(id)') && app.includes('function setStrategyPreset(id)'));
  assert.match(app, /function setStrategyPreset\(id\) \{[\s\S]{0,400}saveStrategyPreset\(id\);[\s\S]{0,120}render\(\);/);
  assert.match(app, /function setDefaultStrategyPreset\(id\) \{[\s\S]{0,400}saveDefaultStrategyPreset\(id\);[\s\S]{0,200}saveStrategyPreset\(id\);[\s\S]{0,120}render\(\);/);
  assert.ok(app.includes('defaultStrategyPreset: function () { return defaultStrategyPreset; }') && app.includes('setDefaultStrategyPreset: setDefaultStrategyPreset'), '검증 API 노출');
  assert.ok(app.includes('data-bt-preset='));
  const rb = app.slice(app.indexOf('function renderBacktest() {'), app.indexOf('function btAmountProblem('));
  assert.ok(rb.indexOf('btPresetCompareCard()') < rb.indexOf('btCompareCard()') && rb.indexOf('btCompareCard()') < rb.indexOf('card bt-controls'), '전략 비교 카드가 먼저, L0 참고 카드가 다음');
  assert.ok(app.includes('function renderToday() {') && app.includes('sb.innerHTML = strategyBarHtml();'));
  const hide = app.slice(app.indexOf('function hideExecUx() {'), app.indexOf('function renderToday() {'));
  assert.ok(hide.includes("getElementById('strategy-bar')"), '다른 탭에서는 전략 선택기도 숨김');
});

test('SP-17 30초 판단·주문표 — 완전 고정형은 계절 신호 미적용 제목, K75 방어 상태, A_B5_K75 드리프트 안내, 매수/매도 수량·금액·이유', () => {
  const q = app.slice(app.indexOf('function presetQuick30Html(pv) {'), app.indexOf('function presetSideTag('));
  assert.ok(q.includes('30초 판단') && q.includes('전략 목표 비중'));
  assert.ok(q.includes('주식 비중'));
  assert.ok(q.includes('리밸런싱 필요') && q.includes('리밸런싱 불필요'));
  assert.ok(q.includes('완전 고정형 · 계절 신호 미적용') && q.includes('고정 비중 · 계절 신호 미적용'), '고정형 제목');
  assert.ok(q.includes('계절 신호 미적용') && q.includes('계절 신호 적용'), '계절 신호 적용/미적용 분기');
  assert.ok(q.includes('K75_Core45 — 코어 45% 사수 · 주식 75% 상한 적용'));
  assert.ok(q.includes('코어 하한') && q.includes('주식 75% 상한'));
  assert.ok(q.includes('A_B5_K75 — 완전 고정형 · 계절 신호 미적용 · 코어 51.25% 고정 · 주식 75% 상한·비주식 25%'));
  assert.ok(q.includes('krDriftText()'), 'A_B5_K75 드리프트 경고 — 지금 규칙의 실측에서');
  assert.ok(q.includes('전략 실측') && q.includes('ISA 만기세 9.9% 반영') && q.includes('ISA 만기세 일반형(계좌별 200만원 공제) 반영'));
  assert.ok(q.includes('presetDriftNoteHtml()'), '드리프트 안내 호출');
  const p = app.slice(app.indexOf('function presetSideTag(side) {'), app.indexOf('/* ① 30초 판단 카드'));
  assert.ok(p.includes('po-row') && p.includes('presetOrderRowHtml'));
  const row = app.slice(app.indexOf('function presetSideTag(side) {'), app.indexOf('function presetContributionHtml() {'));
  assert.ok(row.includes('po-side') && row.includes('주') && row.includes('money(r.amount)') && row.includes('r.reason'));
  assert.ok(app.includes('매수 <b>') && app.includes('매도 <b>'));
  assert.ok(app.includes('밴드를 넘은 종목은 목표까지 매수/매도, 밴드 안이면 신규 현금만 목표 비율대로 매수'));
  const pc = app.slice(app.indexOf('function presetContributionHtml() {'), app.indexOf('/* ① 30초 판단 카드'));
  assert.ok(pc.includes("pv.strategy === 'A_B5_K75' ? presetDriftNoteHtml() : ''"), '1분 주문표에도 드리프트 경고');
});

test('SP-18 스타일 — 전략 선택기·드리프트/참고 표기·전략 비교 카드 클래스와 모바일 보정', () => {
  for (const s of ['.strategy-bar {', '.sp-tabs {', '.sp-btn {', '.sp-btn.on {', '.sp-btn.is-default {', '.sp-badge {', '.sp-summary {', '.sp-reset {', '.sp-set-default {', '.sp-pin {', '.sp-drift {', '.ref-tag {', '.ref-note {', '.po-row {', '.po-side.buy {', '.po-side.sell {', '.po-why {', '.bt-preset > h2 {', '.bt-preset-tbl {', '.bt-preset-foot {']) {
    assert.ok(css.includes(s), s);
  }
  assert.match(css, /@media \(max-width: 430px\) \{[\s\S]{0,400}\.sp-btn \{ font-size: 12px/);
  assert.match(css, /\.sp-tabs \{[^}]*display: flex/);
  assert.ok(css.includes('.strategy-bar[hidden] { display: none !important; }'));
});

test('SP-18b 앱 전체 일관성 — 히어로·이번 달 조정·1분 주문표·용어 풀이·참고 표기가 활성 전략 기준이고 옛 버튼/문구 없음', () => {
  /* 히어로: 고정형 오늘의 판단 + L0 참고 표기 */
  const hero = app.slice(app.indexOf('function renderHero() {'), app.indexOf('/* ---------------- 렌더: 섹션 ---------------- */'));
  assert.ok(hero.includes('한국 ISA 완전 고정 — 계절 신호 미적용') && hero.includes('미국 직투 완충형 고정 — 계절 신호 미적용') && hero.includes('고정 비중 — 계절 신호 미적용'));
  assert.ok(hero.includes('이 계좌는 <b>완전 고정형(계절 신호 미적용 · 밴드 ±') && hero.includes('참고용 오리지널 4계절(L0)'));
  assert.ok(hero.includes('<span class="ref-tag">L0 참고</span>') && hero.includes('계절 신호 미적용'));
  assert.ok(!hero.includes("오리지널 4계절\\'을 고르면 이 안내가 꺼집니다"), '옛 안내 문구 제거');
  /* 이번 달 조정: 활성 전략의 plan 사용(±5%p / ±1%p 구분) */
  assert.ok(app.includes('function sectionOrdersPresetHtml(pv)'));
  const so = app.slice(app.indexOf('function sectionOrdersPresetHtml(pv) {'), app.indexOf('function sectionOrders() {'));
  assert.ok(so.includes('pv.plan') && so.includes('pv.bandPp') && so.includes('계절 신호 ') && so.includes("pv.meta.fixed ? '미적용(완전 고정형)' : '적용'"));
  assert.ok(so.includes("pv.strategy === 'A_B5_K75' ? presetDriftNoteHtml() : ''"));
  assert.ok(app.includes('if (presetPreviewActive()) {\n      var pv = presetView();\n      if (pv) return sectionOrdersPresetHtml(pv);\n      /* 2026-12-27(D2)'), '프리셋 경로가 비면 L0 주문 대신 차단(D2)');
  /* 1분 주문표: 프리셋일 때 매수·매도 안내·계좌별 밴드(±5%p / ±1%p) */
  const bs = app.slice(app.indexOf('function buySheetHtml() {'), app.indexOf('function sectionChecks() {'));
  assert.ok(bs.includes("presetOn ?") && bs.includes('매수·매도') && bs.includes('accMeta.bandPp') && bs.includes('계절 신호 '));
  assert.ok(bs.includes('미적용(완전 고정형)'));
  /* 섹션 상단 L0 참고 안내 + 용어 풀이 동적 */
  assert.ok(app.includes('function sectionsHtml()') && app.includes('참고 — 오리지널 4계절(L0) 분석') && app.includes('아래 4축·국면·안전 규칙 상세는 L0 분석(참고)'));
  const gl = app.slice(app.indexOf('function sectionGlossary() {'), app.indexOf('/* ---------------- 한·미 경기 사이클'));
  assert.ok(gl.includes('밴드(전략별 ±%p)') && gl.includes('pv.bandPp') && gl.includes('C6 4계층 위험 필터') && gl.includes('완전 고정형'));
  /* 활성 전략 문구에 옛 3전략·오리지널 기본값 잔재 없음 */
  assert.ok(!app.includes('3전략 비교') && !app.includes('3전략 한눈에') && !app.includes('3개 전략'), '옛 3전략 문구 제거');
  assert.ok(!app.includes('오리지널 기본값'), '오리지널 기본값 잔재 없음');
  /* 백테스트 상세·L0 벤치마크 카드는 참고 표기 */
  const btvs = app.slice(app.indexOf('function btCompareCard() {'), app.indexOf('function renderHero() {'));
  assert.ok(btvs.includes('참고 — 오리지널 4계절(L0) 기준') && btvs.includes('이 카드는 L0(국면 규칙 + C6) 참고 계산입니다'));
  /* footer 안내 */
  assert.ok(html.includes('AllStatic-Def10-K75') && html.includes('① Dual-K75') && html.includes('L0 오리지널 4계절'));
});

/* ---------------- 6. 간이 전략 시뮬레이션 탭 전략 비교 ---------------- */

test('SP-19 전략 비교 카드 — ISA 만기세 9.9% 반영·2버튼·L0 참고·드리프트/아카이브/섀도우 각주', () => {
  const card = app.slice(app.indexOf('function btPresetCompareCard() {'), app.indexOf('function renderBacktest() {'));
  assert.ok(card.includes('전략 비교 — ISA 만기세 9.9% 반영 실측'));
  assert.ok(card.includes('data-bt-preset=') && card.includes('STRATEGY_PRESETS.map'));
  assert.ok(card.includes('ISA 만기세 9.9% 반영(일반형 계좌별 200만원 공제)') && card.includes('세후 XIRR'));
  assert.ok(card.includes('기존 세금 기준(ISA세 전 · 실현차익만)·오리지널 4계절(L0) 참고 계산'));
  assert.ok(card.includes('한눈에 — 3계좌 통합 (원화) · 운영 2개 + L0 참고'));
  assert.ok(card.includes("concat(['l0'])") && card.includes('FAIL · 참고') && card.includes('참고·미통과'));
  assert.ok(card.includes('K75_Core45(① Dual-K75 한국 ISA) 목표 검증'));
  assert.ok(card.includes('A_B5_K75(AllStatic-Def10-K75 한국 ISA) 목표 —'));
  assert.ok(card.includes('38.98') && card.includes('79.43') && card.includes('20.52') && card.includes('51.25') && card.includes('총주식 75.00%') && card.includes('비주식 25.00%'));
  assert.ok(card.includes('주식 75% 상한·코어 45% 하한은 목표 비중 기준이며 실제 보유는 드리프트가 납니다(무관리형 아님)'));
  assert.ok(card.includes('아카이브(운영 버튼 아님)') && card.includes('STRATEGY_COMPARE.archived') && card.includes('arch.label'));
  assert.ok(card.includes('섀도우 보존(운영 버튼 금지)') && card.includes('STRATEGY_COMPARE.shadow') && card.includes('sh.reason') && (card.includes('−22.90%') || card.includes('-22.90%')));
  assert.ok(card.includes('STRATEGY_COMPARE.meta.caveat') && card.includes('STRATEGY_COMPARE.meta.gateNote'));
  assert.ok(card.includes('STRATEGY_COMPARE.meta.taxNote') && card.includes('STRATEGY_COMPARE.meta.legacyTaxNote'));
  assert.ok(card.includes('bt-preset-tabs') && card.includes('bt-preset-tiles'));
  assert.ok(!card.includes('3전략'), '옛 3전략 문구 없음');
});

test('SP-20 STRATEGY_COMPARE 내장 요약 = audit/core45/strategy-compare-summary.json (bt_3acct_allstatic_k75_out.json 실측)', () => {
  const s = app.indexOf('var STRATEGY_COMPARE = ');
  const e = app.indexOf(';\n  /* ---- STRATEGY-COMPARE-DATA-END ---- */');
  assert.ok(s > -1 && e > s, 'STRATEGY_COMPARE 데이터 마커');
  const embedded = JSON.parse(app.slice(s + 'var STRATEGY_COMPARE = '.length, e));
  const file = readJSON('audit/core45/strategy-compare-summary.json');
  assert.deepEqual(embedded, file, '내장 요약이 감사 파일과 같은 값');
  assert.equal(file.schema, 'strategy-compare-summary/v2');
  assert.equal(file.meta.source, 'tmp/bt631/bt_3acct_allstatic_k75_out.json');
  assert.ok(file.meta.taxNote.includes('ISA 만기세 9.9% 반영') && file.meta.taxNote.includes('일반형 계좌별 200만원 공제'));
  assert.ok(file.meta.legacyTaxNote.includes('bt_core45_out.json') && file.meta.legacyTaxNote.includes('ISA 만기세 전'));
  assert.ok(file.meta.caveat.includes('1인 1계좌') && file.meta.caveat.includes('1억원') && file.meta.caveat.includes('상대 비교'));
  assert.equal(file.meta.dataEndDate, '2026-12-18');
  assert.equal(file.meta.windows.full.start, '2004-11-18');
  assert.equal(file.meta.windows.y2017.start, '2017-10-17');
  /* presets: 운영 2개 + 참고 L0 */
  assert.deepEqual(Object.keys(file.presets), ['allstatic-def10-k75', 'dual-k75', 'l0']);
  assert.equal(file.presets['allstatic-def10-k75'].label, 'AllStatic-Def10-K75');
  assert.equal(file.presets['allstatic-def10-k75'].combo, 'AllStatic-Def10-K75');
  assert.deepEqual(file.presets['allstatic-def10-k75'].accounts, { 'us-direct': 'A_B5_Def10', 'us-isa': 'A_B5', 'kospi-isa': 'A_B5_K75' });
  assert.equal(file.presets['dual-k75'].label, '① Dual-K75');
  assert.equal(file.presets['dual-k75'].combo, 'Dual-K75_Core45');
  assert.deepEqual(file.presets['dual-k75'].accounts, { 'us-direct': 'A_B5', 'us-isa': 'A_B5', 'kospi-isa': 'K75_Core45' });
  assert.equal(file.presets.l0.legacy, true);
  assert.equal(file.presets.l0.gate, 'FAIL');
  assert.equal(file.presets['allstatic-def10-k75'].gate, 'PASS');
  assert.equal(file.presets['dual-k75'].gate, 'PASS');
  assert.ok(!JSON.stringify(file.presets).includes('ISA-L0'));
  assert.ok(!Object.keys(file.presets).includes('allstatic-k75'), 'AllStatic-K75 는 운영 preset 아님');
  assert.ok(!Object.keys(file.presets).includes('def10k75'), '옛 def10k75 는 운영 preset 아님');
  /* 아카이브·섀도우 */
  assert.equal(file.archived.def10k75.label, '③ Def10-K75 (Core45)');
  assert.equal(file.archived.def10k75.combo, 'Def10-K75_Core45');
  assert.equal(file.shadow['allstatic-k75'].label, 'AllStatic-K75');
  assert.equal(file.shadow['allstatic-k75'].gate, 'FAIL');
  assert.ok(file.shadow['allstatic-k75'].reason.includes('−22.94%') && file.shadow['allstatic-k75'].reason.includes('−22.90%'));
});

test('SP-20b 실측 수치 대조 — ISA 만기세 반영·전 기간/공통기간·게이트·드리프트·계좌별', () => {
  const f = readJSON('audit/core45/strategy-compare-summary.json');
  const a = f.integrated['AllStatic-Def10-K75'];
  assert.equal(a.full.cagr, 10.79);
  assert.equal(a.full.xirrPostIsaTaxGeneral, 11.47);
  assert.equal(a.full.postIsaTaxTakeHomeGeneral, 2533080084);
  assert.equal(a.full.postIsaTaxGeneralMultiple, 3.693);
  assert.equal(a.full.xirrAfterTax, 11.82, 'ISA 만기세 전 XIRR(기존 엔진 기준)도 함께 보존');
  assert.equal(a.full.afterTax, 2647997957, 'ISA 만기세 전 수령액');
  assert.equal(a.full.isaMaturityTaxGeneral, 114917873);
  assert.equal(a.full.mdd.pct, -21.3);
  assert.equal(a.full.mdd.precise, -21.3);
  assert.equal(a.full.turnover, 7.2);
  assert.equal(a.y2017.cagr, 12.48);
  assert.equal(a.y2017.xirrPostIsaTaxGeneral, 12.65);
  assert.equal(a.y2017.postIsaTaxTakeHomeGeneral, 653294408);
  assert.equal(a.y2017.mdd.precise, -22.82);
  const d = f.integrated['Dual-K75_Core45'];
  assert.equal(d.full.xirrPostIsaTaxGeneral, 11.75);
  assert.equal(d.full.postIsaTaxTakeHomeGeneral, 2627074337);
  assert.equal(d.full.cagr, 11.03);
  assert.equal(d.full.mdd.precise, -22.86);
  assert.equal(d.full.turnover, 12.2);
  assert.equal(d.y2017.mdd.precise, -23.2);
  const l0 = f.integrated.L0;
  assert.equal(l0.full.xirrPostIsaTaxGeneral, 11.09);
  assert.equal(l0.full.postIsaTaxTakeHomeGeneral, 2413838593);
  assert.equal(l0.full.mdd.precise, -21.35);
  assert.equal(l0.full.turnover, 228.5);
  assert.equal(l0.y2017.mdd.precise, -25.96);
  const def10 = f.integrated['Def10-K75_Core45'];
  assert.equal(def10.full.xirrPostIsaTaxGeneral, 11.46);
  assert.equal(def10.full.postIsaTaxTakeHomeGeneral, 2531552524);
  assert.equal(def10.full.mdd.precise, -21.22);
  const sh = f.integrated['AllStatic-K75'];
  assert.equal(sh.full.xirrPostIsaTaxGeneral, 11.76);
  assert.equal(sh.full.postIsaTaxTakeHomeGeneral, 2628601898);
  assert.equal(sh.full.mdd.precise, -22.94);
  assert.equal(sh.full.turnover, 6.3);
  /* 게이트 */
  assert.equal(f.gates['AllStatic-Def10-K75'].allPass, true);
  assert.equal(f.gates['AllStatic-Def10-K75'].commonPass229, true);
  assert.equal(f.gates['AllStatic-Def10-K75'].kospiIsaPass35, true);
  assert.equal(f.gates['Dual-K75_Core45'].allPass, true);
  assert.equal(f.gates['Dual-K75_Core45'].commonPass229, false);
  assert.equal(f.gates['AllStatic-K75'].allPass, false);
  assert.equal(f.gates['AllStatic-K75'].fullPass229, false);
  assert.equal(f.gates.L0.allPass, false);
  /* 규칙 검증 — A_B5_K75 실보유 드리프트 */
  const rc = f.ruleChecks;
  assert.deepEqual(rc.k75TargetLog, { months: 111, minCore: 45, maxStock: 75, minNonStock: 25, allPass: true });
  assert.equal(rc.A_B5_K75.target['069500'], 51.25);
  assert.equal(rc.A_B5_K75.target['423160'], 12.5);
  assert.equal(rc.A_B5_K75.target['114260'], 12.5);
  assert.equal(rc.A_B5_K75.dailyActual.minCore, 38.98);
  assert.equal(rc.A_B5_K75.dailyActual.minCoreDate, '2026-11-25');
  assert.equal(rc.A_B5_K75.dailyActual.maxStock, 79.43);
  assert.equal(rc.A_B5_K75.dailyActual.maxStockDate, '2026-02-26');
  assert.equal(rc.A_B5_K75.dailyActual.minNonStock, 20.52);
  assert.equal(rc.A_B5_K75.dailyActual.daysCoreBelow45, 59);
  assert.equal(rc.A_B5_K75.dailyActual.daysStockAbove75, 1000);
  assert.equal(rc.A_B5_K75.dailyActual.daysNonBelow25, 1052);
  assert.equal(rc.A_B5_K75.stockCapTriggered, 57);
  assert.equal(rc.A_B5_K75.trades, 1497);
  assert.equal(rc.K75_Core45.dailyActual.minCore, 40.02);
  assert.equal(rc.K75_Core45.dailyActual.maxStock, 78.53);
  assert.equal(rc.K75_Core45.dailyActual.minNonStock, 21.42);
  assert.equal(rc.K75_Core45.stockCapTriggered, 44);
  assert.equal(rc.K75_Core45.trades, 2605);
  /* 계좌별 — kospi A_B5_K75 목표 51.25/75/25 · ISA 만기세 반영 후 수령 215,291,164 */
  const kA = f.perAccount['kospi-isa']['A_B5_K75'];
  assert.equal(kA.cagr, 9.76);
  assert.equal(kA.xirrAfterTax, 14.96);
  assert.equal(kA.mddPrecise, -32.55);
  assert.equal(kA.turnover, 37.3);
  assert.equal(kA.isaTaxGeneral, 11239540);
  assert.equal(kA.postIsaTaxTakeHomeGeneral, 215291164);
  const kK = f.perAccount['kospi-isa']['K75_Core45'];
  assert.equal(kK.cagr, 9.44);
  assert.equal(kK.mddPrecise, -33.81);
  assert.equal(kK.isaTaxGeneral, 11071695);
  assert.equal(kK.postIsaTaxTakeHomeGeneral, 213763603);
  const uA = f.perAccount['us-isa']['A_B5'];
  assert.equal(uA.cagr, 11.05);
  assert.equal(uA.xirrAfterTax, 12.67);
  assert.equal(uA.mddPrecise, -23.16);
  assert.equal(uA.isaTaxGeneral, 103678333);
  assert.equal(uA.postIsaTaxTakeHomeGeneral, 1211577560);
  const uD = f.perAccount['us-direct']['A_B5_Def10'];
  assert.equal(uD.cagr, 9.34);
  assert.equal(uD.xirrAfterTax, 9.23);
  assert.equal(uD.mddPrecise, -36.17);
  assert.equal(uD.postIsaTaxTakeHomeGeneral, uD.afterTax);
  /* 핵심 비교 — AllStatic-Def10 vs Dual-K75: 수익은 ① 우위, MDD는 AllStatic 우위 */
  const cmp = f.comparisons['AllStatic-Def10-K75_vs_Dual-K75_Core45'].full;
  assert.equal(cmp.cagrDiffPp, -0.24);
  assert.equal(cmp.xirrPostIsaTaxGeneralDiffPp, -0.28);
  assert.equal(cmp.mddFullDiffPp, 1.56);
  assert.equal(cmp.turnoverDiffPp, -5);
  assert.equal(cmp.postIsaTaxGeneralDiffPct, -3.58);
});

test('SP-21 서비스워커 캐시 v44 · 2버튼·AllStatic-Def10-K75 기본·ISA 만기세·드리프트 설명', () => {
  assert.match(sw, /const CACHE = 'macro-cycle-v\d+';/);
  assert.ok(sw.includes('AllStatic-Def10-K75') && sw.includes('① Dual-K75') && sw.includes('운영 버튼을 2개'));
  assert.ok(sw.includes('l0(오리지널 4계절)') && sw.includes('아카이브(비버튼)'));
  assert.ok(sw.includes('A_B5_K75') && sw.includes('51.25%') && sw.includes('38.98%') && sw.includes('79.43%') && sw.includes('20.52%'));
  assert.ok(sw.includes('ISA 만기세 9.9%') && sw.includes('일반형 계좌별 200만원 공제'));
  assert.ok(sw.includes('mcpwa.strategyPreset.v1') && sw.includes('mcpwa.strategyDefault.v1'));
  assert.ok(sw.includes('45R K-④') && sw.includes('30초 판단') && sw.includes('1분 매수 주문표') && sw.includes('내 전략 vs 정적 벤치마크'));
});

test('SP-22 보호 경계 — 1번 탭 실전 엔진·계좌 배분·data/ 파일은 손대지 않는다', () => {
  assert.equal(sha('engine/portfolio.js'), '754ac52d8f6497c0e451ab6c75bf3ceceda37af78dceae572136e2d1c99c8d5e');
  assert.equal(sha('fixtures/accounts.json'), 'a7c934801750679b655c73413d233d50bf28598d8224582fc6f59b5f37a73e33');
  assert.ok(app.includes("var engine = state.allocationEngine === 'unified-v26' ? 'unified-v26' : 'legacy-excel';"));
  const appFiles = fs.readdirSync(path.join(ROOT, 'app')).filter((n) => fs.statSync(path.join(ROOT, 'app', n)).isFile());
  assert.ok(appFiles.includes('app.js') && appFiles.includes('strategy-presets.js') === false);
  assert.ok(sw.includes("const ASSETS = ['./', './index.html', './styles.css', './app.js', './engine.bundle.js', './fixtures.js', './backtest-data.js', './cycle-data.js', './quotes-data.js', './ref-data.js', './sla-data.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];"));
});

/* ---------------- 7. 사용자 기본 전략 저장 · 저장값 이전 (2026-12-24 v43) ---------------- */

const STORE_START = '/* ---- STRATEGY-PRESET-STORE-START ---- */';
const STORE_END = '/* ---- STRATEGY-PRESET-STORE-END ---- */';

function memStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; },
  };
}

function loadPresetHarness(storage, hooks = {}) {
  const i = app.indexOf(STORE_START);
  const j = app.indexOf(STORE_END);
  assert.ok(i > -1 && j > i, 'STRATEGY-PRESET-STORE 마커가 app.js 에 있다');
  const storeCode = app.slice(i + STORE_START.length, j);
  const fnStart = app.indexOf('  function setDefaultStrategyPreset(id) {');
  const fnEnd = app.indexOf("  var strategyBarEl = document.getElementById('strategy-bar');");
  assert.ok(fnStart > -1 && fnEnd > fnStart, 'setDefaultStrategyPreset/setStrategyPreset 소스 위치');
  const fnCode = app.slice(fnStart, fnEnd);
  const factory = new Function(
    'localStorage', 'render', 'toast',
    storeCode + '\n' + fnCode + `
    return {
      PRESET_STORE: PRESET_STORE, PRESET_DEFAULT_STORE: PRESET_DEFAULT_STORE, PRESET_DEFAULT: PRESET_DEFAULT,
      STRATEGY_PRESETS: STRATEGY_PRESETS, ARCHIVED_STRATEGY_PRESETS: ARCHIVED_STRATEGY_PRESETS, PRESET_ID_MIGRATION: PRESET_ID_MIGRATION,
      presetById: presetById, normalizePresetId: normalizePresetId,
      loadDefaultStrategyPreset: loadDefaultStrategyPreset, saveDefaultStrategyPreset: saveDefaultStrategyPreset,
      loadStrategyPreset: loadStrategyPreset, saveStrategyPreset: saveStrategyPreset,
      setDefaultStrategyPreset: setDefaultStrategyPreset, setStrategyPreset: setStrategyPreset,
      defaultStrategyPreset: function () { return defaultStrategyPreset; },
      strategyPreset: function () { return strategyPreset; },
    };`,
  );
  return factory(storage, hooks.render || function () {}, hooks.toast || function () {});
}

function renderStrategyBarFor(viewId, defaultId) {
  const helpers = app.slice(
    app.indexOf('  /* ---------------- 사용자가 정하는 갈래'),
    app.indexOf('  function presetRowsFor(account) {'),
  );
  const src = app.slice(app.indexOf('  function strategyBarHtml() {'), app.indexOf('  function presetQuick30Html(pv) {'));
  assert.ok(src.includes('function strategyBarHtml()') && helpers.includes('function presetStatusText('), 'strategyBarHtml·상태 문구 소스');
  assert.ok(helpers.includes('function presetDriftBrief()') && helpers.includes('function krDriftText()'), '드리프트 안내 포함');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const account = { id: 'us-direct', label: '미국 직투' };
  const h = loadPresetHarness(memStorage({ 'mcpwa.strategyDefault.v1': defaultId, 'mcpwa.strategyPreset.v1': viewId }));
  const fn = new Function(
    'currentPresetDef', 'esc', 'accountDef', 'accountLabel', 'presetAccountStrategy', 'PRESET_STRATEGY_META', 'presetRuleText',
    'STRATEGY_PRESETS', 'presetById', 'defaultStrategyPreset', 'PRESET_DEFAULT', 'tab', 'F', 'HYBRID_SELL_MEASURED', 'SELL_RULES',
    helpers + '\n' + src + '\nreturn strategyBarHtml();',
  );
  return fn(
    () => h.presetById(viewId), esc, () => account, () => account.label, CORE.presetAccountStrategy, CORE.PRESET_STRATEGY_META, CORE.presetRuleText,
    h.STRATEGY_PRESETS, h.presetById, defaultId, h.PRESET_DEFAULT, 'us-direct', { decisions: pinDecisions(readJSON('fixtures/decisions.json')) }, HYBRID, { hybrid: { measured: 'hybrid' }, 'two-way': { measured: 'full' }, 'no-sell': { measured: 'none' } },
  );
}
const HYBRID = readJSON('audit/core45/hybrid-sell-measured.json');

test('SP-23 기본 전략 폴백 — 저장값이 없거나 잘못되면 allstatic-def10-k75, 저장 키는 분리돼 있다', () => {
  const h0 = loadPresetHarness(memStorage());
  assert.equal(h0.PRESET_STORE, 'mcpwa.strategyPreset.v1');
  assert.equal(h0.PRESET_DEFAULT_STORE, 'mcpwa.strategyDefault.v1');
  assert.equal(h0.PRESET_DEFAULT, 'allstatic-def10-k75');
  assert.equal(h0.defaultStrategyPreset(), 'allstatic-def10-k75');
  assert.equal(h0.strategyPreset(), 'allstatic-def10-k75');
  assert.equal(h0.STRATEGY_PRESETS.length, 2);
  assert.equal(h0.ARCHIVED_STRATEGY_PRESETS.length, 2);
  const hBad = loadPresetHarness(memStorage({ 'mcpwa.strategyDefault.v1': 'bogus', 'mcpwa.strategyPreset.v1': 'ISA-L0-K75' }));
  assert.equal(hBad.defaultStrategyPreset(), 'allstatic-def10-k75');
  assert.equal(hBad.strategyPreset(), 'allstatic-def10-k75');
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  const hThrow = loadPresetHarness(blocked);
  assert.equal(hThrow.defaultStrategyPreset(), 'allstatic-def10-k75');
  assert.equal(hThrow.strategyPreset(), 'allstatic-def10-k75');
});

test('SP-23b 예전 저장값 안전 이전 — l0·def10k75·def10-k75-c45 → allstatic-def10-k75, dual-k75-c45 → dual-k75 (크래시 없음)', () => {
  /* 예전 기본값 l0 (v41 기본) — AllStatic-Def10-K75 로 이전 */
  for (const oldId of ['l0', 'def10k75', 'def10-k75-c45', 'allstatic-k75']) {
    const storage = memStorage({ 'mcpwa.strategyDefault.v1': oldId, 'mcpwa.strategyPreset.v1': oldId });
    const h = loadPresetHarness(storage);
    assert.equal(h.defaultStrategyPreset(), 'allstatic-def10-k75', `${oldId} 기본 이전`);
    assert.equal(h.strategyPreset(), 'allstatic-def10-k75', `${oldId} 보기 이전`);
    assert.equal(storage.data['mcpwa.strategyDefault.v1'], 'allstatic-def10-k75', `${oldId} 저장값 갱신`);
    assert.equal(storage.data['mcpwa.strategyPreset.v1'], 'allstatic-def10-k75', `${oldId} 보기 갱신`);
  }
  /* 예전 ① ID (v42) — ① Dual-K75 로 이전 */
  const s2 = memStorage({ 'mcpwa.strategyDefault.v1': 'dual-k75-c45', 'mcpwa.strategyPreset.v1': 'dual-k75-c45' });
  const h2 = loadPresetHarness(s2);
  assert.equal(h2.defaultStrategyPreset(), 'dual-k75');
  assert.equal(h2.strategyPreset(), 'dual-k75');
  assert.equal(s2.data['mcpwa.strategyDefault.v1'], 'dual-k75');
  assert.equal(s2.data['mcpwa.strategyPreset.v1'], 'dual-k75');
  /* 한쪽만 옛값이어도 안전 — 기본 dual-k75, 보기 l0 → 보기는 AllStatic 로 이전 */
  const s3 = memStorage({ 'mcpwa.strategyDefault.v1': 'dual-k75', 'mcpwa.strategyPreset.v1': 'l0' });
  const h3 = loadPresetHarness(s3);
  assert.equal(h3.defaultStrategyPreset(), 'dual-k75');
  assert.equal(h3.strategyPreset(), 'allstatic-def10-k75');
  /* 옛 ID 로 setStrategyPreset 호출은 무시(운영 2개만 허용) */
  const s4 = memStorage();
  const h4 = loadPresetHarness(s4);
  h4.setStrategyPreset('l0');
  assert.equal(h4.strategyPreset(), 'allstatic-def10-k75');
  h4.setStrategyPreset('def10k75');
  assert.equal(h4.strategyPreset(), 'allstatic-def10-k75');
  h4.setStrategyPreset('dual-k75');
  assert.equal(h4.strategyPreset(), 'dual-k75');
});

test("SP-24 setDefaultStrategyPreset('dual-k75') — 기본 전략 저장 + 현재 보기 저장 + 다시 그리기·토스트", () => {
  const storage = memStorage();
  let renders = 0;
  const toasts = [];
  const h = loadPresetHarness(storage, { render() { renders += 1; }, toast(m) { toasts.push(m); } });
  h.setDefaultStrategyPreset('dual-k75');
  assert.equal(storage.data['mcpwa.strategyDefault.v1'], 'dual-k75');
  assert.equal(storage.data['mcpwa.strategyPreset.v1'], 'dual-k75');
  assert.equal(h.defaultStrategyPreset(), 'dual-k75');
  assert.equal(h.strategyPreset(), 'dual-k75');
  assert.equal(renders, 1);
  assert.deepEqual(toasts, ['기본 전략이 ① Dual-K75(으)로 저장됐습니다.']);
  /* 잘못된 id(아카이브 포함)는 무시한다 */
  h.setDefaultStrategyPreset('nope');
  h.setDefaultStrategyPreset('l0');
  h.setDefaultStrategyPreset('def10k75');
  assert.equal(h.defaultStrategyPreset(), 'dual-k75');
  assert.equal(renders, 1);
  /* 기본 전략은 그대로 두고 다른 프리셋으로 미리보기 전환 */
  h.setStrategyPreset('allstatic-def10-k75');
  assert.equal(h.strategyPreset(), 'allstatic-def10-k75');
  assert.equal(h.defaultStrategyPreset(), 'dual-k75');
  assert.equal(storage.data['mcpwa.strategyDefault.v1'], 'dual-k75');
  assert.equal(toasts[1], 'AllStatic-Def10-K75 미리보기로 전환했습니다.');
  /* 기본 전략으로 돌아가기 */
  h.setStrategyPreset('dual-k75');
  assert.equal(toasts[2], '기본값 — ① Dual-K75(으)로 돌아왔습니다.');
});

test('SP-25 새로고침 — 저장된 기본 전략을 다시 읽고, 보기 선택이 비었거나 잘못돼도 기본 전략으로 뜬다', () => {
  const storage = memStorage();
  const h = loadPresetHarness(storage);
  h.setDefaultStrategyPreset('dual-k75');
  let re = loadPresetHarness(storage);
  assert.equal(re.defaultStrategyPreset(), 'dual-k75');
  assert.equal(re.strategyPreset(), 'dual-k75');
  re.setStrategyPreset('allstatic-def10-k75');
  let re2 = loadPresetHarness(storage);
  assert.equal(re2.defaultStrategyPreset(), 'dual-k75');
  assert.equal(re2.strategyPreset(), 'allstatic-def10-k75');
  storage.removeItem('mcpwa.strategyPreset.v1');
  assert.equal(loadPresetHarness(storage).strategyPreset(), 'dual-k75');
  storage.setItem('mcpwa.strategyPreset.v1', 'bogus');
  assert.equal(loadPresetHarness(storage).strategyPreset(), 'dual-k75');
  assert.equal(loadPresetHarness(memStorage()).strategyPreset(), 'allstatic-def10-k75');
});

test('SP-26 전략 선택기 렌더 — 2버튼·기본값/미리보기·드리프트 안내·★ 표시', () => {
  /* State A — 기본 AllStatic-Def10-K75, 지금 ① Dual-K75 미리보기 */
  const a = renderStrategyBarFor('dual-k75', 'allstatic-def10-k75');
  assert.ok(a.includes('sp-badge on">미리보기 중'), '미리보기 배지(on)');
  assert.ok(a.includes('data-set-default="dual-k75"') && a.includes('>기본값으로 설정</button>'));
  assert.ok(a.includes('class="sp-reset" data-preset="allstatic-def10-k75"') && a.includes('>기본값으로 돌아가기</button>'));
  assert.ok(!a.includes('class="sp-reset" data-preset="l0"'), '하드코딩 l0 로 돌아가지 않는다');
  assert.ok(a.includes('sp-acc'), '계좌 적용 규칙 표시');
  assert.ok(a.includes('sp-btn is-default') && a.includes('sp-pin'), '저장된 기본 전략 탭 표시');
  assert.ok(!a.includes('sp-drift'), 'Dual 선택 시 AllStatic 드리프트 안내는 숨김');
  assert.equal((a.match(/class="sp-btn/g) || []).length, 2, '운영 버튼 2개 + 돌아가기 버튼 1개');
  assert.equal((a.match(/data-preset="/g) || []).length, 3, '운영 2버튼 + 돌아가기');
  assert.ok(!a.includes('data-preset="l0"') && !a.includes('data-preset="def10k75"') && !a.includes('data-preset="allstatic-k75"'));

  /* State B — 기본 AllStatic, 지금도 AllStatic: 기본값 적용 중 + 드리프트 안내 표시 */
  const b = renderStrategyBarFor('allstatic-def10-k75', 'allstatic-def10-k75');
  assert.ok(b.includes('class="sp-badge">기본값 적용 중'), '기본값 배지');
  assert.ok(!b.includes('sp-badge on'), '기본값일 때는 경고색 배지 아님');
  assert.ok(!b.includes('sp-set-default') && !b.includes('sp-reset'), '기본값일 때는 설정·돌아가기 버튼 없음');
  assert.ok(b.includes('sp-acc') && b.includes('sp-drift'), '기본값에서도 계좌 규칙·드리프트 안내 표시');
  const drift = HYBRID.plan.accounts.hybrid['kospi-isa'].drift;
  assert.ok(b.includes(`코어 최저 ${drift.coreMin.toFixed(2)}%`) && b.includes(`총주식 최대 ${drift.stockMax.toFixed(2)}%`), '지금 규칙의 실측 숫자');
  assert.ok(b.includes('data-preset="allstatic-def10-k75" aria-pressed="true"'), '현재 탭 선택');
  assert.ok(b.includes('sp-btn on is-default'));
  assert.equal((b.match(/class="sp-btn/g) || []).length, 2, '버튼은 딱 2개');
  assert.equal((b.match(/data-preset="/g) || []).length, 2, '버튼은 딱 2개');

  /* State C — 기본 ① Dual-K75, 지금 AllStatic 미리보기: 돌아가기는 dual */
  const c = renderStrategyBarFor('allstatic-def10-k75', 'dual-k75');
  assert.ok(c.includes('class="sp-reset" data-preset="dual-k75"'), '돌아가기는 저장된 기본 전략(dual)');
  assert.ok(c.includes('data-set-default="allstatic-def10-k75"'));
  assert.ok(c.includes('sp-drift'), 'AllStatic 미리보기에서도 드리프트 안내');
  assert.equal((c.match(/data-preset="/g) || []).length, 3, '2버튼 + 돌아가기 1개');
});

/* ---------------- 8. 전략 비교 카드 렌더 하네스 ---------------- */

function renderCompareCardFor(viewId, defaultId) {
  const src = app.slice(app.indexOf('  function btPresetCompareCard() {'), app.indexOf('  function renderBacktest() {'));
  const h = loadPresetHarness(memStorage({ 'mcpwa.strategyDefault.v1': defaultId, 'mcpwa.strategyPreset.v1': viewId }));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct1 = (v) => (v == null || !isFinite(v) ? '—' : Number(v).toFixed(1) + '%');
  const wonShort = (v) => (v >= 1e8 ? (v / 1e8).toFixed(1) + '억' : v >= 1e4 ? Math.round(v / 1e4).toLocaleString('ko-KR') + '만' : String(v));
  const btMoneyCompact = (v, cur) => (cur === 'USD' ? '$' + Math.round(v).toLocaleString('en-US') : wonShort(v));
  const fn = new Function(
    'STRATEGY_COMPARE', 'STRATEGY_PRESETS', 'strategyPreset', 'defaultStrategyPreset', 'PRESET_DEFAULT', 'esc', 'pct1', 'wonShort', 'btMoneyCompact', 'tab', 'V44_COMPARE_SERIES', 'measuredNowNoteHtml',
    src + '\nreturn btPresetCompareCard();',
  );
  return fn(STRATEGY_COMPARE, h.STRATEGY_PRESETS, viewId, defaultId, h.PRESET_DEFAULT, esc, pct1, wonShort, btMoneyCompact, 'us-direct', V44_COMPARE_SERIES, () => '<p class="hm-now"></p>');
}
const STRATEGY_COMPARE = readJSON('audit/core45/strategy-compare-summary.json');
const V44_COMPARE_SERIES = readJSON('audit/core45/v44-compare-series.json');

test('SP-27 전략 비교 카드 렌더 — AllStatic 기본 선택 시 수치·드리프트·L0 참고 행·아카이브/섀도우 각주, ① 선택 시 Dual 수치', () => {
  const a = renderCompareCardFor('allstatic-def10-k75', 'allstatic-def10-k75');
  assert.ok(a.indexOf('class="hm-now"') > 0 && a.indexOf('class="hm-now"') < a.indexOf('<table'), '옛 엔진 표보다 먼저 지금 주문표 규칙의 값을 적는다');
  assert.ok(a.includes('AllStatic-Def10-K75') && a.includes('① Dual-K75') && a.includes('L0 (오리지널 4계절)'));
  assert.ok(a.includes('ISA 만기세 9.9% 반영(일반형 계좌별 200만원 공제)'));
  /* 선택 AllStatic — 통합 TWR 10.8% · 세후 XIRR 11.5% · MDD −21.30% · 세후 최종 25.3억 ×3.69 */
  assert.ok(a.includes('10.8%') && a.includes('11.5%') && a.includes('−21.30%'.replace('−', '-')) || a.includes('-21.30%'));
  assert.ok(a.includes('25.3억') && a.includes('×3.69'));
  assert.ok(a.includes('공통기간') && a.includes('-22.82%') && a.includes('12.5%') && a.includes('12.7%'));
  assert.ok(a.includes('38.98%') && a.includes('79.43%') && a.includes('20.52%') && a.includes('51.25%') && a.includes('총주식 75.00%') && a.includes('비주식 25.00%'));
  assert.ok(a.includes('아카이브(운영 버튼 아님)') && a.includes('③ Def10-K75 (Core45)') && a.includes('섀도우 보존(운영 버튼 금지)') && a.includes('AllStatic-K75'));
  assert.ok(a.includes('-22.94%') && (a.includes('−22.90%') || a.includes('-22.90%')));
  assert.ok(a.includes('FAIL · 참고') && a.includes('참고·미통과'));
  assert.ok(a.includes('A_B5_K75(AllStatic-Def10-K75 한국 ISA) 목표'));
  assert.ok(a.includes('K75_Core45(① Dual-K75 한국 ISA) 목표 검증'));
  assert.ok(a.includes('1인 1계좌·총납입 1억원 한도 미반영'));
  /* 계좌별: 미국 직투 A_B5_Def10 9.3% · 미국 ISA A_B5 11.1% · 한국 ISA A_B5_K75 9.8% */
  assert.ok(a.includes('A_B5_Def10') && a.includes('A_B5_K75') && a.includes('9.3%') && a.includes('11.0%') && a.includes('9.8%'));
  assert.ok(a.includes('12.1억') && a.includes('2.2억')); /* us-isa 12.1억 · kospi 2.2억 */

  const d = renderCompareCardFor('dual-k75', 'allstatic-def10-k75');
  assert.ok(d.includes('① Dual-K75') && d.includes('26.3억') && d.includes('×3.83') && d.includes('-22.86%'));
  assert.ok(d.includes('K75_Core45(① Dual-K75 한국 ISA) 목표 검증') && d.includes('A_B5_K75(AllStatic-Def10-K75 한국 ISA) 목표'));
  assert.ok(d.includes('2017~ 공통 MDD -23.20%') || d.includes('-23.20%'));
  assert.ok(d.includes('미국 ISA(가정)') && d.includes('한국 ISA(가정)') && d.includes('K75_Core45') && d.includes('A_B5'));
  assert.ok(!d.includes('3전략'));
});
