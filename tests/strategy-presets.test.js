/**
 * 2026-12-22 — 전략 프리셋 선택기(오리지널 4계절 · ① Dual-K75 (Core45) · ③ Def10-K75 (Core45))
 *
 * 검증 항목
 *  - 3개 프리셋매핑(② ISA-L0-K75 제외 · 사용자 결정) · 라벨/기본값 보호(l0 = 오리지널 4계절)
 *  - A_B5 = 4계절 평균 고정 · A_B5_Def10 = bt_core45 의 Def10 공식(합 100·섹터 24.75·코어 45 …)
 *  - K75_Core45 = C6 상한 → CYCLE 35% → 주식 75% 상한(비주식 25%, KOFR 12.5+국고채 12.5) → 코어 45% 하한 사수(±1%p 밴드)
 *  - 주문표: 밴드 ±5%p/±1%p 초과 시 매수·매도, 밴드 안이면 신규 현금만 목표 비율대로 매수, 현금 한도 축소
 *  - 화면 연동: 기본값 l0 은 기존 quick30Html/contributionResultHtml 경로 그대로, 프리셋 선택 시 미리보기 전환
 *  - 간이 전략 시뮬레이션 탭 3전략 비교 카드(bt_core45_out.json 실측 요약과 일치)
 *  - 2026-12-23 사용자 기본 전략 저장(mcpwa.strategyDefault.v1): '기본값으로 설정'·'기본값으로 돌아가기'·
 *    기본값 적용 중/미리보기 중 배지·미저장/잘못된 값이면 l0 폴백·새로고침 뒤 기본 전략 복원
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { applyRiskyCap } from '../engine/filters.js';
import { enforceCycleCap, staticMix } from '../engine/portfolio.js';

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
      '\nreturn { PRESET_STRATEGY_META, PRESET_ACCOUNT_STRATEGY, PRESET_EQUITY_KEYS, presetAccountStrategy, presetAccountBand, presetStaticMix, presetDef10Mix, presetLatestFilterCap, presetK75Core45Transform, presetComputeTargets, presetBuildOrderPlan, presetRuleText };',
  );
  return factory({ filters: { applyRiskyCap }, portfolio: { enforceCycleCap } });
}
const CORE = loadCore();

const near = (a, b, eps = 1e-5) => Math.abs(a - b) <= eps;
const sum = (o) => Object.values(o).reduce((s, v) => s + Number(v), 0);

/* ---------------- 1. 프리셋 정의·라벨·기본값 ---------------- */

test('SP-1 프리셋은 3개뿐 — 오리지널 4계절(기본값) · ① Dual-K75 (Core45) · ③ Def10-K75 (Core45), ② ISA-L0 제외', () => {
  const presetsBlock = app.slice(app.indexOf('var STRATEGY_PRESETS = ['), app.indexOf('function presetById(id)'));
  assert.ok(presetsBlock.includes("id: 'l0'") && presetsBlock.includes("label: '오리지널 4계절'"));
  assert.ok(presetsBlock.includes("id: 'dual-k75-c45'") && presetsBlock.includes("label: '① Dual-K75 (Core45)'"));
  assert.ok(presetsBlock.includes("id: 'def10-k75-c45'") && presetsBlock.includes("label: '③ Def10-K75 (Core45)'"));
  assert.ok(presetsBlock.includes("short: '오리지널 4계절'") && presetsBlock.includes("short: '① Dual-K75'") && presetsBlock.includes("short: '③ Def10-K75'"));
  assert.equal((presetsBlock.match(/id: '/g) || []).length, 3, '버튼은 딱 3개');
  assert.ok(!app.includes('ISA-L0-K75'), '② ISA-L0-K75 는 제외');
  assert.ok(!app.includes('② ISA-L0'), '② ISA-L0 라벨 없음');
  assert.ok(!app.includes('현행 L0'), '표시 이름은 오리지널 4계절로 통일');
  assert.ok(presetsBlock.includes("badge: '오리지널'"), '오리지널 설명 배지');
  const coreBadges = (presetsBlock.match(/badge: 'Core45 적용'/g) || []).length;
  assert.equal(coreBadges, 2, 'Core45 적용 배지 2개');
  assert.ok(app.includes("var PRESET_STORE = 'mcpwa.strategyPreset.v1';"), '분리된 localStorage 키');
  assert.ok(app.includes("var PRESET_DEFAULT_STORE = 'mcpwa.strategyDefault.v1';"), '저장된 기본 전략 localStorage 키');
  assert.ok(app.includes("var PRESET_DEFAULT = 'l0';"), '초기 기본값 l0');
  assert.ok(app.includes('var defaultStrategyPreset = loadDefaultStrategyPreset();'), '저장된 기본 전략 불러오기');
  assert.ok(app.includes('function loadDefaultStrategyPreset()') && app.includes('function saveDefaultStrategyPreset(id)'), '기본 전략 불러오기·저장');
  assert.ok(app.includes('var strategyPreset = loadStrategyPreset();'), '저장된 선택 불러오기');
  assert.ok(app.includes('function saveStrategyPreset(id)'), '선택 저장');
  const storeBlock = app.slice(app.indexOf('/* ---- STRATEGY-PRESET-STORE-START ---- */'), app.indexOf('/* ---- STRATEGY-PRESET-STORE-END ---- */'));
  assert.equal((storeBlock.match(/return STRATEGY_PRESETS\.some\(function \(p\) \{ return p\.id === raw; \}\) \? raw : defaultStrategyPreset;/g) || []).length, 1, '보기 선택이 비면 하드코딩 l0 대신 저장된 기본 전략');
  assert.equal((storeBlock.match(/return STRATEGY_PRESETS\.some\(function \(p\) \{ return p\.id === raw; \}\) \? raw : PRESET_DEFAULT;/g) || []).length, 1, '기본 전략 저장값이 없으면 PRESET_DEFAULT(l0)');
  assert.ok(app.includes('aria-pressed='), '버튼 상태 표시');
});

test('SP-2 계좌별 전략 매핑 — l0 3계좌 L0 / ① A_B5·A_B5·K75_Core45 / ③ A_B5_Def10·A_B5·K75_Core45', () => {
  assert.deepEqual(CORE.PRESET_ACCOUNT_STRATEGY['l0'], { 'us-direct': 'L0', 'us-isa': 'L0', 'kospi-isa': 'L0' });
  assert.deepEqual(CORE.PRESET_ACCOUNT_STRATEGY['dual-k75-c45'], { 'us-direct': 'A_B5', 'us-isa': 'A_B5', 'kospi-isa': 'K75_Core45' });
  assert.deepEqual(CORE.PRESET_ACCOUNT_STRATEGY['def10-k75-c45'], { 'us-direct': 'A_B5_Def10', 'us-isa': 'A_B5', 'kospi-isa': 'K75_Core45' });
  assert.equal(CORE.presetAccountStrategy('dual-k75-c45', 'us-direct'), 'A_B5');
  assert.equal(CORE.presetAccountStrategy('def10-k75-c45', 'us-direct'), 'A_B5_Def10');
  assert.equal(CORE.presetAccountStrategy('dual-k75-c45', 'kospi-isa'), 'K75_Core45');
  assert.equal(CORE.presetAccountBand('dual-k75-c45', 'us-direct'), 5);
  assert.equal(CORE.presetAccountBand('dual-k75-c45', 'kospi-isa'), 1);
  assert.equal(CORE.presetAccountBand('l0', 'kospi-isa'), 1);
});

/* ---------------- 2. A_B5 · Def10 비중 ---------------- */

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
  /* bt_core45 의 잔차 흡수 규칙 — XLK 가 가장 큰 섹터(5.644737) */
  assert.ok(near(d.XLK, 5.644737, 1e-5));
  const targets = CORE.presetComputeTargets({ presetId: 'def10-k75-c45', accountId: 'us-direct', mcb: MCB, verdictMonth: '2026-12', l0Weights: {}, mce: { filters: { applyRiskyCap }, portfolio: { enforceCycleCap } } });
  assert.equal(targets.strategy, 'A_B5_Def10');
  assert.equal(targets.bandPp, 5);
  assert.equal(targets.c6, false);
  assert.ok(near(sum(targets.weights), 100, 1e-5));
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
  /* 코어 50 + CYCLE 30 + 방어주식 10 + KOFR 5 + 국고채 5 = 100 → 주식 90 > 75 */
  const base = { '069500': 50, '091160': 10, '266390': 5, '091180': 5, '091170': 5, '102970': 5, '266420': 3, '266410': 2, '279530': 5, '423160': 5, '114260': 5 };
  const { weights: w, info } = k75orcu(base, 100);
  assert.equal(info.stockCapApplied, true);
  assert.ok(near(stockTotal(w), 75, 1e-6), '총 주식 75%');
  assert.ok(near(w['423160'], 12.5) && near(w['114260'], 12.5), 'KOFR 12.5 · 국고채 12.5');
  assert.ok(near(w['069500'], 50), '코어는 유지');
  assert.equal(info.coreFloorApplied, false, '코어 50 ≥ 45 라 하한 미발동');
  assert.ok(near(sum(w), 100, 1e-6), '합계 100%');
  /* 코어 외 주식 비례 축소 — CYCLE 30 → 25 (스케일 25/40), 방어주식 10 → 6.25 */
  assert.ok(near(w['091160'], 6.25) && near(w['266420'], 1.875), '코어 외 주식 비례 축소');
});

test('SP-6 K75_Core45 코어 45% 하한 사수 — C6 상한(65%) 후 코어가 45% 미만이면 부족분만큼 코어 외 주식 비례 축소', () => {
  /* L0 여름 혼합과 유사: 코어 52.1, CYCLE 25.0, 방어주식 14.0, KOFR 6.5, 국고채 4.0 (합 101.6 → 정규화) */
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

test('SP-8 K75_Core45 라이브 데이터(L0 4계절 평균 기반·2026-12 C6 65%)에서도 규칙 통과', () => {
  const acc = MCB.accounts['kospi-isa'];
  const base = CORE.presetStaticMix(acc.targetsBySeason, acc.keys);
  const cap = CORE.presetLatestFilterCap(MCB.filters.accounts['kospi-isa'].months, '2026-12');
  assert.equal(cap.cap, 65);
  assert.equal(cap.month, '2026-12');
  /* 미래 월 필터 신호는 무시한다 */
  const capped = CORE.presetLatestFilterCap([{ m: '2026-11', cap: 80 }, { m: '2026-12', cap: 65 }, { m: '2027-01', cap: 100 }], '2026-12');
  assert.equal(capped.cap, 65);
  const { weights: w, info } = k75orcu(base, cap.cap);
  assert.ok(w['069500'] >= 45 - 1e-9, '코어 ≥ 45%');
  assert.ok(near(w['069500'], 45.4778, 1e-3), '이 기준에서는 코어 하한 없이 C6 후 코어 45.48%');
  assert.equal(info.coreFloorApplied, false);
  assert.ok(near(stockTotal(w), 75, 1e-6), '주식 75% 상한 발동');
  assert.ok(near(w['423160'], 12.5) && near(w['114260'], 12.5));
  assert.ok(info.stockCapApplied);
  assert.ok(near(sum(w), 100, 1e-6));
  const t = CORE.presetComputeTargets({ presetId: 'dual-k75-c45', accountId: 'kospi-isa', mcb: MCB, verdictMonth: '2026-12', l0Weights: base, mce: { filters: { applyRiskyCap }, portfolio: { enforceCycleCap } } });
  assert.equal(t.strategy, 'K75_Core45');
  assert.equal(t.bandPp, 1);
  assert.equal(t.c6, true);
  assert.ok(t.k75 && t.k75.coreAfter >= 45 && t.k75.stockAfter <= 75 && t.k75.nonStockAfter >= 25);
});

test('SP-9 규칙 문구 — K75_Core45 는 코어 45% 사수·주식 75% 상한, A_B5 ±5%p C6 OFF, Def10 비중 명시', () => {
  const k = CORE.presetRuleText('K75_Core45');
  assert.ok(k.includes('코어 45%') && k.includes('사수') && k.includes('주식 75% 상한') && k.includes('비주식 25%') && k.includes('KOFR 12.5%') && k.includes('국고채3년 12.5%') && k.includes('±1%p'));
  const a = CORE.presetRuleText('A_B5');
  assert.ok(a.includes('4계절 평균 고정') && a.includes('±5%p') && a.includes('C6 OFF'));
  const d = CORE.presetRuleText('A_B5_Def10');
  assert.ok(d.includes('45%') && d.includes('24.75%') && d.includes('8.5%') && d.includes('10%') && d.includes('3%') && d.includes('8.75%'));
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
  assert.ok(plan5.buyTotal <= plan5.sellTotal + 1e-6, '매도 대금 안에서 매수');
  assert.ok(plan5.buyTotal > 94000, '남은 현금을 부족 종목에까지 배분(현금 방치 없음)');
  /* 5%p 밴드에서 3%p 어긋난 경우 — 매매 없이 밴드 안으로 본다 */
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

/* ---------------- 5. 화면 연동 (소스 검증) ---------------- */

test('SP-15 기본값 보호 — l0 이면 기존 quick30Html·contributionResultHtml(planContribution·3열 매수 전용) 경로 그대로', () => {
  const q = app.slice(app.indexOf('function quick30Html() {'), app.indexOf('function btMixList('));
  assert.ok(q.indexOf('presetPreviewActive()') > -1 && q.indexOf('presetPreviewActive()') < q.indexOf('var m = model;'), '프리셋일 때만 미리보기로 분기');
  const c = app.slice(app.indexOf('function contributionResultHtml() {'), app.indexOf('function buySheetHtml() {'));
  assert.ok(c.includes('if (presetPreviewActive()) return presetContributionHtml();'));
  assert.ok(c.includes('MCE.portfolio.planContribution({ rows: contribRows(), amount: c.amount, lotSize: lot })'));
  assert.ok(c.includes('<thead><tr><th>종목</th><th>수량</th><th>금액</th></tr></thead>'));
  assert.equal((c.match(/<th>/g) || []).length, 3, '기본 경로는 매수 전용 3열');
  assert.ok(!/>매도</.test(c), '기본 경로에 매도 없음');
  assert.ok(app.includes("var PRESET_DEFAULT = 'l0';"));
});

test('SP-16 전략 선택기 배치·연동 — #strategy-bar 가 #quick30 위, 3버튼 data-preset, 백테스트 카드 data-bt-preset, 즉시 재렌더', () => {
  const sb = html.indexOf('id="strategy-bar"');
  const q = html.indexOf('id="quick30"');
  assert.ok(sb > -1 && sb < q, '#strategy-bar 가 30초 판단 카드 위');
  const bar = app.slice(app.indexOf('function strategyBarHtml() {'), app.indexOf('function presetQuick30Html('));
  assert.ok(bar.includes('data-preset=') && bar.includes('aria-pressed='));
  assert.ok(bar.includes('sp-badge') && bar.includes('기본값으로 설정') && bar.includes('기본값으로 돌아가기'));
  assert.ok(bar.includes('data-set-default='), '기본값으로 설정 버튼');
  assert.ok(bar.includes('presetStatusText') && bar.includes('defaultStrategyPreset'), '저장된 기본 전략 기준 배지·버튼');
  assert.ok(bar.includes('sp-summary'), '계좌별 요약 한 줄');
  assert.ok(app.includes("strategyBarEl.addEventListener('click'") && app.includes('[data-set-default]') && app.includes('function setDefaultStrategyPreset(id)') && app.includes('function setStrategyPreset(id)'));
  assert.match(app, /function setStrategyPreset\(id\) \{[\s\S]{0,400}saveStrategyPreset\(id\);[\s\S]{0,120}render\(\);/);
  assert.match(app, /function setDefaultStrategyPreset\(id\) \{[\s\S]{0,400}saveDefaultStrategyPreset\(id\);[\s\S]{0,200}saveStrategyPreset\(id\);[\s\S]{0,120}render\(\);/);
  assert.ok(app.includes('defaultStrategyPreset: function () { return defaultStrategyPreset; }') && app.includes('setDefaultStrategyPreset: setDefaultStrategyPreset'), '검증 API 노출');
  assert.ok(app.includes("[data-bt-preset]") && app.includes('data-bt-preset='));
  const rb = app.slice(app.indexOf('function renderBacktest() {'), app.indexOf('function btAmountProblem('));
  assert.ok(rb.indexOf('btCompareCard()') < rb.indexOf('btPresetCompareCard()') && rb.indexOf('btPresetCompareCard()') < rb.indexOf('card bt-controls'));
  assert.ok(app.includes('function renderToday() {') && app.includes("sb.innerHTML = strategyBarHtml();"));
  const hide = app.slice(app.indexOf('function hideExecUx() {'), app.indexOf('function renderToday() {'));
  assert.ok(hide.includes("getElementById('strategy-bar')"), '다른 탭에서는 전략 선택기도 숨김');
});

test('SP-17 30초 판단·주문표 미리보기 문구 — 목표 비중·주식 비중·리밸런싱 여부·K75 방어 상태·매수/매도 수량·금액·이유', () => {
  const q = app.slice(app.indexOf('function presetQuick30Html(pv) {'), app.indexOf('function presetSideTag('));
  assert.ok(q.includes('30초 판단') && q.includes('전략 목표 비중'));
  assert.ok(q.includes('주식 비중'));
  assert.ok(q.includes('리밸런싱 필요') && q.includes('리밸런싱 불필요'));
  assert.ok(q.includes('K75_Core45 — 코어 45% 사수 · 주식 75% 상한 적용'));
  assert.ok(q.includes('코어 하한') && q.includes('주식 75% 상한'));
  assert.ok(q.includes('전략 실측 (수정 세금)'));
  const p = app.slice(app.indexOf('function presetSideTag(side) {'), app.indexOf('/* ① 30초 판단 카드'));
  assert.ok(p.includes('po-row') && p.includes('presetOrderRowHtml'));
  const row = app.slice(app.indexOf('function presetSideTag(side) {'), app.indexOf('function presetContributionHtml() {'));
  assert.ok(row.includes('po-side') && row.includes('주') && row.includes('money(r.amount)') && row.includes('r.reason'));
  assert.ok(app.includes('매수 <b>') && app.includes('매도 <b>'));
  assert.ok(app.includes('밴드를 넘은 종목은 목표까지 매수/매도, 밴드 안이면 신규 현금만 목표 비율대로 매수'));
});

test('SP-18 스타일 — 전략 선택기·미리보기 주문표·3전략 비교 카드 클래스와 모바일 보정', () => {
  for (const s of ['.strategy-bar {', '.sp-tabs {', '.sp-btn {', '.sp-btn.on {', '.sp-btn.is-default {', '.sp-badge {', '.sp-summary {', '.sp-reset {', '.sp-set-default {', '.sp-pin {', '.po-row {', '.po-side.buy {', '.po-side.sell {', '.po-why {', '.bt-preset > h2 {', '.bt-preset-tbl {']) {
    assert.ok(css.includes(s), s);
  }
  assert.match(css, /@media \(max-width: 430px\) \{[\s\S]{0,400}\.sp-btn \{ font-size: 10\.5px/);
  assert.match(css, /\.sp-tabs \{[^}]*display: flex/);
  assert.ok(css.includes('.strategy-bar[hidden] { display: none !important; }'));
});

/* ---------------- 6. 간이 전략 시뮬레이션 탭 3전략 비교 ---------------- */

test('SP-19 3전략 비교 카드 — 라벨 3개·수정 세금 기준 실측·3계좌 통합·계좌별·코어45 검증 문구', () => {
  const card = app.slice(app.indexOf('function btPresetCompareCard() {'), app.indexOf('function renderBacktest() {'));
  assert.ok(card.includes('3전략 비교 — 수정 세금 기준 실측'));
  assert.ok(card.includes('data-bt-preset='));
  assert.ok(card.includes('잔여 미실현손익 22% 청산세') && card.includes('세후 XIRR'));
  assert.ok(card.includes('공통기간 2017-10-17~2026-12-18'));
  assert.ok(card.includes('3전략 한눈에 — 3계좌 통합 (원화)'));
  assert.ok(card.includes('K75_Core45 목표 검증'));
  assert.ok(card.includes('bt-preset-tabs') && card.includes('bt-preset-tiles'));
  assert.ok(card.includes('아래 계좌별 상세 시뮬레이터·차트는 현재 데이터·기존 세금 기준(실현차익만)의 오리지널 4계절 계산입니다'));
});

test('SP-20 STRATEGY_COMPARE 내장 요약 = audit/core45/strategy-compare-summary.json (bt_core45_out.json 실측과 일치)', () => {
  const s = app.indexOf('var STRATEGY_COMPARE = ');
  const e = app.indexOf(';\n  /* ---- STRATEGY-COMPARE-DATA-END ---- */');
  assert.ok(s > -1 && e > s, 'STRATEGY_COMPARE 데이터 마커');
  const embedded = JSON.parse(app.slice(s + 'var STRATEGY_COMPARE = '.length, e));
  const file = readJSON('audit/core45/strategy-compare-summary.json');
  assert.deepEqual(embedded, file, '내장 요약이 감사 파일과 같은 값');
  assert.equal(Object.keys(embedded.presets).length, 3);
  assert.deepEqual(Object.keys(embedded.presets).sort(), ['def10-k75-c45', 'dual-k75-c45', 'l0']);
  assert.equal(embedded.presets.l0.label, '오리지널 4계절');
  assert.equal(embedded.presets['dual-k75-c45'].label, '① Dual-K75 (Core45)');
  assert.equal(embedded.presets['def10-k75-c45'].label, '③ Def10-K75 (Core45)');
  assert.equal(embedded.presets['dual-k75-c45'].combo, 'Dual-K75_Core45');
  assert.equal(embedded.presets['def10-k75-c45'].combo, 'Def10-K75_Core45');
  assert.equal(embedded.presets.l0.combo, 'L0');
  assert.ok(!JSON.stringify(embedded.presets).includes('ISA-L0'));
  /* 실측 수치 대조 */
  assert.equal(embedded.integrated.L0.full.xirrAfterTax, 11.43);
  assert.equal(embedded.integrated['Dual-K75_Core45'].full.xirrAfterTax, 12.09);
  assert.equal(embedded.integrated['Def10-K75_Core45'].full.xirrAfterTax, 11.81);
  assert.equal(embedded.integrated['Dual-K75_Core45'].full.mdd.pct, -22.9);
  assert.equal(embedded.integrated['Def10-K75_Core45'].full.mdd.pct, -21.2);
  assert.equal(embedded.integrated.L0.y2017.mdd.pct, -26);
  assert.equal(embedded.core45Check.targetLog.allPass, true);
  assert.equal(embedded.core45Check.targetLog.minCore, 45);
  assert.equal(embedded.core45Check.targetLog.maxStock, 75);
  assert.equal(embedded.core45Check.targetLog.minNonStock, 25);
  assert.equal(embedded.core45Check.targetLog.floorAppliedMonths.length, 7);
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    for (const [st, d] of Object.entries(embedded.perAccount[id])) {
      assert.ok(Number.isFinite(d.xirrAfterTax), `${id} ${st} 세후 XIRR`);
      assert.ok(Number.isFinite(d.cagr) && Number.isFinite(d.mdd), `${id} ${st} TWR·MDD`);
    }
  }
});

test('SP-21 서비스워커 캐시 v42 · 2026-12-22 전략 프리셋·2026-12-23 기본값 저장 설명', () => {
  assert.ok(sw.includes("const CACHE = 'macro-cycle-v42';"));
  assert.ok(sw.includes('전략 프리셋 선택기') && sw.includes('오리지널 4계절') && sw.includes('① Dual-K75 (Core45)') && sw.includes('③ Def10-K75 (Core45)'));
  assert.ok(sw.includes('mcpwa.strategyPreset.v1'));
  assert.ok(sw.includes('mcpwa.strategyDefault.v1') && sw.includes('기본값으로 설정') && sw.includes('기본값으로 돌아가기'));
  assert.ok(sw.includes('bt_core45_out.json'));
  /* 기존 45R K-④ 설명 유지 */
  assert.ok(sw.includes('45R K-④') && sw.includes('30초 판단') && sw.includes('1분 매수 주문표'));
});

test('SP-22 보호 경계 — 1번 탭 실전 엔진·계좌 배분·data/ 파일은 손대지 않는다', () => {
  assert.equal(sha('engine/portfolio.js'), '754ac52d8f6497c0e451ab6c75bf3ceceda37af78dceae572136e2d1c99c8d5e');
  assert.equal(sha('fixtures/accounts.json'), 'a7c934801750679b655c73413d233d50bf28598d8224582fc6f59b5f37a73e33');
  assert.ok(app.includes("var engine = state.allocationEngine === 'unified-v26' ? 'unified-v26' : 'legacy-excel';"));
  /* 새 파일을 app/ 에 만들지 않는다(서비스워커 ASSETS 유지) */
  const appFiles = fs.readdirSync(path.join(ROOT, 'app')).filter((n) => fs.statSync(path.join(ROOT, 'app', n)).isFile());
  assert.ok(appFiles.includes('app.js') && appFiles.includes('strategy-presets.js') === false);
  assert.ok(sw.includes("const ASSETS = ['./', './index.html', './styles.css', './app.js', './engine.bundle.js', './fixtures.js', './backtest-data.js', './cycle-data.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];"));
});

/* ---------------- 7. 사용자 기본 전략 저장 (2026-12-23) ---------------- */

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

/* app.js 의 저장 블록 + setDefaultStrategyPreset/setStrategyPreset 소스를 그대로 떼어 내
 * localStorage·render·toast 만 바꿔 끼워 실행한다. */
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
      STRATEGY_PRESETS: STRATEGY_PRESETS, presetById: presetById,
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
    app.indexOf('  /* 저장된 기본 전략(사용자가'),
    app.indexOf('  function presetRowsFor(account) {'),
  );
  const src = app.slice(app.indexOf('  function strategyBarHtml() {'), app.indexOf('  function presetQuick30Html(pv) {'));
  assert.ok(src.includes('function strategyBarHtml()') && helpers.includes('function presetStatusText('), 'strategyBarHtml·상태 문구 소스');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const account = { id: 'us-direct', label: '미국 직투' };
  const h = loadPresetHarness(memStorage({ 'mcpwa.strategyDefault.v1': defaultId, 'mcpwa.strategyPreset.v1': viewId }));
  const fn = new Function(
    'currentPresetDef', 'esc', 'accountDef', 'accountLabel', 'presetAccountStrategy', 'PRESET_STRATEGY_META', 'presetRuleText',
    'STRATEGY_PRESETS', 'presetById', 'defaultStrategyPreset', 'PRESET_DEFAULT', 'tab',
    helpers + '\n' + src + '\nreturn strategyBarHtml();',
  );
  return fn(
    () => h.presetById(viewId), esc, () => account, () => account.label, CORE.presetAccountStrategy, CORE.PRESET_STRATEGY_META, CORE.presetRuleText,
    h.STRATEGY_PRESETS, h.presetById, defaultId, h.PRESET_DEFAULT, 'us-direct',
  );
}

test('SP-23 기본 전략 폴백 — 저장값이 없거나 잘못되면 l0(오리지널 4계절), 저장 키는 분리돼 있다', () => {
  const h0 = loadPresetHarness(memStorage());
  assert.equal(h0.PRESET_STORE, 'mcpwa.strategyPreset.v1');
  assert.equal(h0.PRESET_DEFAULT_STORE, 'mcpwa.strategyDefault.v1');
  assert.equal(h0.PRESET_DEFAULT, 'l0');
  assert.equal(h0.defaultStrategyPreset(), 'l0');
  assert.equal(h0.strategyPreset(), 'l0');
  const hBad = loadPresetHarness(memStorage({ 'mcpwa.strategyDefault.v1': 'bogus', 'mcpwa.strategyPreset.v1': 'ISA-L0-K75' }));
  assert.equal(hBad.defaultStrategyPreset(), 'l0');
  assert.equal(hBad.strategyPreset(), 'l0');
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  const hThrow = loadPresetHarness(blocked);
  assert.equal(hThrow.defaultStrategyPreset(), 'l0');
  assert.equal(hThrow.strategyPreset(), 'l0');
});

test("SP-24 setDefaultStrategyPreset('dual-k75-c45') — 기본 전략 저장 + 현재 보기 저장 + 다시 그리기·토스트", () => {
  const storage = memStorage();
  let renders = 0;
  const toasts = [];
  const h = loadPresetHarness(storage, { render() { renders += 1; }, toast(m) { toasts.push(m); } });
  h.setDefaultStrategyPreset('dual-k75-c45');
  assert.equal(storage.data['mcpwa.strategyDefault.v1'], 'dual-k75-c45');
  assert.equal(storage.data['mcpwa.strategyPreset.v1'], 'dual-k75-c45');
  assert.equal(h.defaultStrategyPreset(), 'dual-k75-c45');
  assert.equal(h.strategyPreset(), 'dual-k75-c45');
  assert.equal(renders, 1);
  assert.deepEqual(toasts, ['기본 전략이 ① Dual-K75 (Core45)(으)로 저장됐습니다.']);
  /* 잘못된 id 는 무시한다 */
  h.setDefaultStrategyPreset('nope');
  assert.equal(h.defaultStrategyPreset(), 'dual-k75-c45');
  assert.equal(renders, 1);
  /* 기본 전략은 그대로 두고 다른 프리셋으로 미리보기 전환 */
  h.setStrategyPreset('def10-k75-c45');
  assert.equal(h.strategyPreset(), 'def10-k75-c45');
  assert.equal(h.defaultStrategyPreset(), 'dual-k75-c45');
  assert.equal(storage.data['mcpwa.strategyDefault.v1'], 'dual-k75-c45');
  assert.equal(toasts[1], '③ Def10-K75 (Core45) 미리보기로 전환했습니다.');
  /* 기본 전략으로 돌아가기 */
  h.setStrategyPreset('dual-k75-c45');
  assert.equal(toasts[2], '기본값 — ① Dual-K75 (Core45)(으)로 돌아왔습니다.');
});

test('SP-25 새로고침 — 저장된 기본 전략을 다시 읽고, 보기 선택이 비었거나 잘못돼도 기본 전략으로 뜬다', () => {
  const storage = memStorage();
  const h = loadPresetHarness(storage);
  h.setDefaultStrategyPreset('dual-k75-c45');
  let re = loadPresetHarness(storage);
  assert.equal(re.defaultStrategyPreset(), 'dual-k75-c45');
  assert.equal(re.strategyPreset(), 'dual-k75-c45');
  /* 다른 전략을 미리보기만 하고 새로고침 — 미리보기 선택은 남고 기본 전략은 바뀌지 않는다 */
  re.setStrategyPreset('def10-k75-c45');
  let re2 = loadPresetHarness(storage);
  assert.equal(re2.defaultStrategyPreset(), 'dual-k75-c45');
  assert.equal(re2.strategyPreset(), 'def10-k75-c45');
  /* 보기 선택(PRESET_STORE)을 지우거나 잘못된 값으로 바꾸면 하드코딩 l0 이 아니라 저장된 기본 전략 */
  storage.removeItem('mcpwa.strategyPreset.v1');
  assert.equal(loadPresetHarness(storage).strategyPreset(), 'dual-k75-c45');
  storage.setItem('mcpwa.strategyPreset.v1', 'bogus');
  assert.equal(loadPresetHarness(storage).strategyPreset(), 'dual-k75-c45');
  assert.equal(loadPresetHarness(memStorage()).strategyPreset(), 'l0');
});

test('SP-26 전략 선택기 렌더 — 미리보기일 때 설정·돌아가기, 기본값일 때 기본값 적용 중', () => {
  /* State A — 기본 전략 ① Dual-K75, 지금 ③ Def10-K75 미리보기 */
  const a = renderStrategyBarFor('def10-k75-c45', 'dual-k75-c45');
  assert.ok(a.includes('sp-badge on">미리보기 중'), '미리보기 배지(on)');
  assert.ok(a.includes('data-set-default="def10-k75-c45"') && a.includes('>기본값으로 설정</button>'));
  assert.ok(a.includes('class="sp-reset" data-preset="dual-k75-c45"') && a.includes('>기본값으로 돌아가기</button>'), '돌아가기는 저장된 기본 전략(dual), l0 이 아니다');
  assert.ok(!a.includes('class="sp-reset" data-preset="l0"'), '하드코딩 l0 로 돌아가지 않는다');
  assert.ok(!a.includes('기본값 적용 중'), '미리보기 중에는 기본값 적용 중 배지 없음');
  assert.ok(a.includes('sp-acc'), '미리보기 계좌 규칙 표시');
  assert.ok(a.includes('sp-btn is-default') && a.includes('sp-pin'), '저장된 기본 전략 탭 표시');

  /* State B — 기본 전략 ① Dual-K75, 지금도 ① Dual-K75 */
  const b = renderStrategyBarFor('dual-k75-c45', 'dual-k75-c45');
  assert.ok(b.includes('class="sp-badge">기본값 적용 중'), '기본값 배지');
  assert.ok(!b.includes('sp-badge on'), '기본값일 때는 경고색 배지 아님');
  assert.ok(!b.includes('sp-set-default') && !b.includes('sp-reset'), '기본값일 때는 설정·돌아가기 버튼 없음');
  assert.ok(b.includes('sp-acc'), '기본 전략이 l0 이 아니면 계좌별 적용 규칙을 보여 준다');
  assert.ok(b.includes('data-preset="dual-k75-c45" aria-pressed="true"'), '현재 탭 선택');
  assert.ok(b.includes('sp-btn on is-default'), '선택 + 기본 표시');

  /* State C — l0 가 기본 전략이고 l0 를 볼 때: 기존 화면 그대로 sp-acc 없음 */
  const c = renderStrategyBarFor('l0', 'l0');
  assert.ok(c.includes('class="sp-badge">기본값 적용 중'));
  assert.ok(!c.includes('sp-set-default') && !c.includes('sp-reset'));
  assert.ok(!c.includes('sp-acc'), 'l0 기본 화면은 예전과 같이 sp-acc 없음');

  /* State D — l0 가 기본 전략인데 ① Dual-K75 미리보기: 돌아가기는 l0 */
  const d = renderStrategyBarFor('dual-k75-c45', 'l0');
  assert.ok(d.includes('class="sp-reset" data-preset="l0"'));
  assert.ok(d.includes('data-set-default="dual-k75-c45"'));
});
