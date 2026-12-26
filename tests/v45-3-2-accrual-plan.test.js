/**
 * v45(3-2) — 신규 적립금 우선 배분 buildAccrualPlan (설계서 §2.3 · 합의 B-3·B-4·G-2)
 *
 *  - 기존 presetBuildOrderPlan(매도 포함)의 산술을 그대로 쓰되 3단계 '매도' 분기만 없다.
 *    밴드 안·매도 없는 입력에서는 기존 결과와 수치까지 같아야 한다(A-01).
 *  - 밴드 밖 초과보유는 매도 주문을 만들지 않고 비강제 '매도 검토 필요' 배지만(A-02·A-04).
 *  - 정수 주(KRW)·소수점(USD)·잔여 현금/잔차 사유·최소 주문금액(기본 null)·무거래 밴드 '조정 없음'.
 *  - presetBuildOrderPlan 자체는 한 글자도 바꾸지 않는다(A-13).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { read, readJSON, loadGlobal, loadAccrual, slice, sha } from './v45-helpers.mjs';

const app = read('app/app.js');
const MCB = loadGlobal('app/backtest-data.js', 'MCB');
const CORE = loadAccrual(app);
const mce = { filters: { applyRiskyCap: (await import('../engine/filters.js')).applyRiskyCap }, portfolio: { enforceCycleCap: (await import('../engine/portfolio.js')).enforceCycleCap } };

const WA = CORE.presetComputeTargets({ presetId: 'allstatic-def10-k75', accountId: 'us-direct', mcb: MCB, verdictMonth: '2026-11', l0Weights: {}, mce }).weights;

/** 고정 단가(원·달러 구분 없이 100) 행 만들기 — 시세 데이터에 의존하지 않는 결정적 입력. */
function mkAt(weights, total, price = 100) {
  return Object.keys(weights).map((k) => {
    const val = (total * weights[k]) / 100;
    const qty = Math.floor(val / price / 0.0001) * 0.0001;
    return { etf: k, name: k, role: 'X', price, heldQty: qty, heldValue: qty * price };
  });
}
function rowAt(etf, heldValue, price = 100) {
  const qty = Math.floor(heldValue / price / 0.0001) * 0.0001;
  return { etf, name: etf, role: 'X', price, heldQty: qty, heldValue: qty * price };
}
/* 목업 ② — SGOV 14.3% 초과보유(총 10,000 중 1,430), 나머지는 목표 비율대로 8,570. */
const restKeys = Object.keys(WA).filter((k) => k !== 'SGOV');
const restW = restKeys.reduce((s, k) => s + WA[k], 0);
const rowsOver = [rowAt('SGOV', 1430), ...restKeys.map((k) => rowAt(k, (8570 * WA[k]) / restW))];

test('A-01 밴드 안 + 신규 현금 — 기존 presetBuildOrderPlan 과 수치까지 같다(매도 분기 없음)', () => {
  const rows = mkAt(WA, 19953);
  const a = CORE.buildAccrualPlan({ weights: WA, rows, bandPp: 5, contribution: 1000, cash: 150, addCash: 0, lotSize: 0 });
  const legacy = CORE.presetBuildOrderPlan({ weights: WA, rows, bandPp: 5, contribution: 1000, cash: 150, addCash: 0, lotSize: 0 });
  assert.equal(a.buyCount, 12);
  assert.equal(a.sellCount, 0);
  assert.equal(a.sellReviewCount, 0);
  assert.equal(a.buyTotal, 1149.94);
  assert.equal(a.residual, 0.06);
  assert.equal(a.residualNote, '1단위(0.0001주) 미만 잔차');
  assert.equal(a.noTrade, false);
  assert.ok(Math.abs(a.maxAbs - 0.3356) < 1e-6);
  assert.equal(a.totalAfter, legacy.totalAfter);
  for (let i = 0; i < rows.length; i += 1) {
    assert.equal(a.rows[i].etf, legacy.rows[i].etf);
    assert.equal(a.rows[i].side, legacy.rows[i].side, a.rows[i].etf);
    assert.ok(Math.abs(a.rows[i].qty - legacy.rows[i].qty) < 1e-9, a.rows[i].etf);
    assert.ok(Math.abs(a.rows[i].amount - legacy.rows[i].amount) < 1e-6, a.rows[i].etf);
  }
  assert.equal(a.cashLimited, legacy.cashLimited);
});

test('A-02 초과보유 + 적립금으로 미복구 — 비강제 매도 검토 배지 · 매도 주문 0', () => {
  const a = CORE.buildAccrualPlan({ weights: WA, rows: rowsOver, bandPp: 5, contribution: 200, cash: 0, addCash: 0, lotSize: 0 });
  const sgov = a.rows.find((r) => r.etf === 'SGOV');
  assert.equal(a.sellReviewCount, 1);
  assert.equal(a.sellCount, 0);
  assert.equal(a.rows.some((r) => r.side === '매도'), false, '매도 주문 행 자체가 없다');
  assert.equal(sgov.side, '유지');
  assert.equal(sgov.qty, 0);
  assert.equal(sgov.amount, 0);
  assert.ok(Math.abs(sgov.postPct - 14.0197) < 1e-4);
  assert.ok(Math.abs(sgov.postDiff - -5.5197) < 1e-4);
  assert.equal(sgov.sellReview, true);
  assert.match(sgov.reason, /매도 검토 필요/);
  assert.match(sgov.reason, /자동 매도 주문은 만들지 않습니다/);
  assert.match(sgov.reason, /신규 현금 배분 대상 아님/);
  assert.equal(a.noTrade, false);
  assert.match(a.noTradeNote, /매도 검토 필요 1종목/);
  /* 매도 수량·매도 금액은 계산·노출하지 않는다 */
  assert.equal(sgov.sellQty, undefined);
  assert.equal(a.sellTotal, 0);
});

test('A-03 초과보유 + 적립금으로 밴드 안 복구 — 배지 없음', () => {
  const a = CORE.buildAccrualPlan({ weights: WA, rows: rowsOver, bandPp: 5, contribution: 20000, cash: 0, addCash: 0, lotSize: 0 });
  const sgov = a.rows.find((r) => r.etf === 'SGOV');
  assert.equal(a.sellReviewCount, 0);
  assert.equal(sgov.sellReview, false);
  assert.ok(sgov.postDiff > -5);
  assert.equal(sgov.side, '유지');
});

test('A-04 밴드 초과 초과보유 + 예산 0 — 배지 유지 · 매수 0 · "조정 없음" 아님', () => {
  const a = CORE.buildAccrualPlan({ weights: WA, rows: rowsOver, bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0 });
  assert.equal(a.sellReviewCount, 1);
  assert.equal(a.buyCount, 0);
  assert.equal(a.noTrade, false);
  assert.ok(!/조정 없음/.test(a.noTradeNote));
  assert.match(a.noTradeNote, /매도 검토 필요 1종목/);
});

test('A-05 무거래 밴드 — 모든 |diff|<bandPp · 예산 0 → 조정 없음', () => {
  const rows = mkAt(WA, 20000);
  const a = CORE.buildAccrualPlan({ weights: WA, rows, bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0 });
  assert.equal(a.noTrade, true);
  assert.equal(a.buyCount, 0);
  assert.equal(a.sellReviewCount, 0);
  assert.match(a.noTradeNote, /무거래 밴드 ±5%p 안/);
  assert.match(a.noTradeNote, /조정 없음/);
  assert.ok(a.maxAbs < 5);
});

test('A-06 밴드 정의 단일 출처 — Dual-K75 한국 ISA 는 ±1%p, AllStatic 3계좌는 ±5%p (하드코딩 없음)', () => {
  const l0 = { '069500': 40, '091160': 20 };
  assert.equal(CORE.presetComputeTargets({ presetId: 'dual-k75', accountId: 'kospi-isa', mcb: MCB, verdictMonth: '2026-11', l0Weights: l0, mce }).bandPp, 1);
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    assert.equal(CORE.presetComputeTargets({ presetId: 'allstatic-def10-k75', accountId: id, mcb: MCB, verdictMonth: '2026-11', l0Weights: {}, mce }).bandPp, 5);
  }
  const W1 = { A: 60, B: 30, C: 10 };
  const dev = [rowAt('A', 5900), rowAt('B', 1000), rowAt('C', 1000)];
  const p1 = CORE.buildAccrualPlan({ weights: W1, rows: dev, bandPp: 1, contribution: 0, cash: 0, addCash: 0, lotSize: 0 });
  const p5 = CORE.buildAccrualPlan({ weights: W1, rows: dev, bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0 });
  assert.equal(p1.rebal.count, 3, '±1%p 에서는 3종목 밴드 초과');
  assert.equal(p5.rebal.count, 2, '±5%p 에서는 2종목(60%-59% 는 밴드 안)');
  /* 밴드 안(무거래) 문구에는 넘겨받은 bandPp 가 그대로 찍힌다 */
  const tame = [rowAt('A', 5950), rowAt('B', 3005), rowAt('C', 1000)];
  const t1 = CORE.buildAccrualPlan({ weights: W1, rows: tame, bandPp: 1, contribution: 0, cash: 0, addCash: 0, lotSize: 0 });
  const t5 = CORE.buildAccrualPlan({ weights: W1, rows: tame, bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0 });
  assert.match(t1.noTradeNote, /±1%p/);
  assert.match(t5.noTradeNote, /±5%p/);
  /* 출처 코드에 %p 상수를 박지 않는다 */
  const accBlock = slice(app, '/* ---- V45-ACCRUAL-PLAN-START ---- */', '/* ---- V45-ACCRUAL-PLAN-END ---- */');
  assert.ok(!/bandPp\s*\|\|\s*5/.test(accBlock));
  assert.ok(!/±5%p 안/.test(accBlock.replace(/밴드 ±' \+ bandPp \+ '%p/g, '')));
});

test('A-07 정수 주 환산(KRW lotSize 1) — 모든 수량 정수 · 잔차 < 최소 단가 · budget ≥ buyTotal', () => {
  const WK = { '069500': 51.25, '091160': 4.4531, '423160': 12.5, '114260': 12.5, '279530': 3.2986, '266420': 3.4635, '266390': 2.1441, '091180': 2.309, '091170': 2.6389, '102970': 1.4844, '117680': 1.4844, '266410': 2.474 };
  const P = { '069500': 81495, '091160': 89085, '423160': 110930, '114260': 61580, '279530': 16025, '266420': 15575, '266390': 14235, '091180': 26360, '091170': 13925, '102970': 15870, '117680': 11280, '266410': 8745 };
  const rows = Object.keys(WK).map((k) => {
    const val = (10100000 * WK[k]) / 100;
    const q = Math.floor(val / P[k]);
    return { etf: k, name: k, role: 'X', price: P[k], heldQty: q, heldValue: q * P[k] };
  });
  const a = CORE.buildAccrualPlan({ weights: WK, rows, bandPp: 5, contribution: 1000000, cash: 0, addCash: 0, lotSize: 1 });
  assert.equal(a.buyCount, 12);
  assert.ok(a.rows.every((r) => Number.isInteger(r.qty)), '모든 수량 정수');
  assert.ok(a.budget >= a.buyTotal);
  assert.ok(a.residual >= 0);
  assert.ok(a.residual < Math.min(...Object.values(P)), '잔차 < 최소 단가');
  assert.equal(a.buyTotal, 997175);
  assert.equal(a.residual, 2825);
  assert.match(a.residualNote, /1주\(거래단위\) 미만/);
});

test('A-08 소수점(USD lotSize 0) — 수량 0.0001 단위 · 잔차가 1단위 가격 미만', () => {
  const W = { A: 60, B: 30, C: 10 };
  const rows = [
    { etf: 'A', name: 'A', role: 'CORE', price: 333.33, heldQty: 10, heldValue: 3333.3 },
    { etf: 'B', name: 'B', role: 'CYCLE', price: 77.77, heldQty: 10, heldValue: 777.7 },
    { etf: 'C', name: 'C', role: 'DEFENSE', price: 55.55, heldQty: 10, heldValue: 555.5 },
  ];
  const a = CORE.buildAccrualPlan({ weights: W, rows, bandPp: 5, contribution: 301, cash: 0, addCash: 0, lotSize: 0 });
  for (const r of a.rows) {
    assert.ok(Math.abs(r.qty * 10000 - Math.round(r.qty * 10000)) < 1e-6, `${r.etf} qty 0.0001 배수`);
  }
  assert.ok(a.residual >= 0);
  assert.ok(a.residual < 333.33 * 0.0001 + 0.02, `residual ${a.residual}`);
});

test('A-09 최소 주문금액 설정 — 미만 배분 행은 유지 + "최소 주문금액 미만 — 잔차" · 잔차 합계 표시', () => {
  const WK = { '069500': 51.25, '091160': 4.4531, '423160': 12.5, '114260': 12.5, '279530': 3.2986, '266420': 3.4635, '266390': 2.1441, '091180': 2.309, '091170': 2.6389, '102970': 1.4844, '117680': 1.4844, '266410': 2.474 };
  const P = { '069500': 81495, '091160': 89085, '423160': 110930, '114260': 61580, '279530': 16025, '266420': 15575, '266390': 14235, '091180': 26360, '091170': 13925, '102970': 15870, '117680': 11280, '266410': 8745 };
  const rows = Object.keys(WK).map((k) => {
    const val = (10100000 * WK[k]) / 100;
    const q = Math.floor(val / P[k]);
    return { etf: k, name: k, role: 'X', price: P[k], heldQty: q, heldValue: q * P[k] };
  });
  const a = CORE.buildAccrualPlan({ weights: WK, rows, bandPp: 5, contribution: 1000000, cash: 0, addCash: 0, lotSize: 1, minOrderAmount: 50000 });
  assert.equal(a.minOrderAmount, 50000);
  assert.ok(a.rows.some((r) => r.side === '유지' && r.reason === '최소 주문금액 미만 — 잔차'), '최소 주문금액 미만 — 잔차');
  for (const r of a.rows) if (r.side === '매수') assert.ok(r.amount >= 50000, `${r.etf} ${r.amount}`);
  assert.equal(a.buyCount, 4);
  assert.match(a.residualNote, /최소 주문금액 미만 \d+종목 잔차/);
  assert.match(a.residualNote, /최소 주문금액 미만 8종목/);
  assert.equal(a.residual, 15345);
});

test('A-10 최소 주문금액 미설정(기본 null) — 규칙 미적용, 거래단위 미만만 잔차', () => {
  const a = CORE.buildAccrualPlan({ weights: WA, rows: mkAt(WA, 19953), bandPp: 5, contribution: 1000, cash: 150, addCash: 0, lotSize: 0 });
  assert.equal(a.minOrderAmount, null);
  assert.equal(a.rows.some((r) => /최소 주문금액/.test(r.reason)), false);
  assert.equal(a.residualNote, '1단위(0.0001주) 미만 잔차');
  assert.equal(a.minResidualCount, 0);
});

test('A-11 잔여 현금 표시 — residual = budget − buyTotal, 사유 문구 사용', () => {
  const a = CORE.buildAccrualPlan({ weights: WA, rows: mkAt(WA, 19953), bandPp: 5, contribution: 1000, cash: 150, addCash: 0, lotSize: 0 });
  assert.equal(a.budget, 1150);
  assert.ok(Math.abs(a.residual - (a.budget - a.buyTotal)) < 0.011);
  const pc = slice(app, 'function presetContributionHtml() {', '/* ① 30초 판단 카드');
  assert.ok(pc.includes('잔여 현금') && pc.includes('pl.residualNote'));
  assert.ok(pc.includes('금액 미확정(신선도 확인 후)') && pc.includes('masked'), '마스킹 합계 문구');
});

test('A-12 미입력(보유·현금·추가 투자금 0) — HOLD 단정 없음 · "보유 없음"·"목표 비중만"', () => {
  const rows = Object.keys(WA).map((k) => ({ etf: k, name: k, role: 'X', price: 100, heldQty: 0, heldValue: 0 }));
  const a = CORE.buildAccrualPlan({ weights: WA, rows, bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0 });
  assert.equal(a.empty, true);
  assert.match(a.noTradeNote, /보유 없음/);
  assert.match(a.noTradeNote, /목표 비중만/);
  const a2 = CORE.buildAccrualPlan({ weights: WA, rows, bandPp: 5, contribution: 1000, cash: 0, addCash: 0, lotSize: 0 });
  assert.equal(a2.empty, true);
  assert.ok(a2.buyCount > 0, '신규 현금이 있으면 첫 매수');
  assert.match(a2.noTradeNote, /보유 없음/);
  /* 화면 소스: 두 렌더 함수 모두 미입력에서 HOLD 를 결론내지 않는다 */
  const q30 = slice(app, 'function presetQuick30Html(pv) {', 'function presetSideTag(');
  const pc = slice(app, 'function presetContributionHtml() {', '/* ① 30초 판단 카드');
  for (const s of [q30, pc]) {
    assert.ok(s.includes('보유 없음'));
    assert.ok(!s.includes('HOLD'), '미입력에 HOLD 단정 문구 없음');
  }
  assert.ok(pc.includes('목표 비중만'));
});

test('A-13 기존 함수·출력 불변 — presetBuildOrderPlan(매도 포함) 결과 해시 그대로 · 매도 분기 보존', () => {
  /* 고정 입력(시세·MCB 무관) — v44 와 같은 해시 */
  const W = { A: 60, B: 30, C: 10 };
  const rows = [
    { etf: 'A', name: 'A', role: 'CORE', price: 100, heldQty: 40, heldValue: 4000 },
    { etf: 'B', name: 'B', role: 'CYCLE', price: 50, heldQty: 20, heldValue: 1000 },
    { etf: 'C', name: 'C', role: 'DEFENSE', price: 1000, heldQty: 1, heldValue: 1000 },
  ];
  const legacy = CORE.presetBuildOrderPlan({ weights: W, rows, bandPp: 5, contribution: 500, cash: 100, addCash: 0, lotSize: 0 });
  assert.equal(sha(JSON.stringify(legacy)), 'f9d44cb14a912f18ad47e780e5db7ff67e48cf0871e0868407e819b96f09cd30');
  assert.equal(legacy.sellCount, 2);
  /* SGOV 초과보유(목업 ② 행) → 기존 함수는 여전히 매도 주문을 만든다 */
  const legacyOver = CORE.presetBuildOrderPlan({ weights: WA, rows: rowsOver, bandPp: 5, contribution: 200, cash: 0, addCash: 0, lotSize: 0 });
  assert.equal(legacyOver.rows.find((r) => r.etf === 'SGOV').side, '매도');
  assert.equal(legacyOver.sellCount, 1);
  /* 원문: STRATEGY-PRESET-CORE 블록은 v44(4c2f2dc)와 같은 해시 */
  const core = slice(app, '/* ---- STRATEGY-PRESET-CORE-START ---- */', '/* ---- STRATEGY-PRESET-CORE-END ---- */');
  /* 마커 사이 내용 해시 — v44(4c2f2dc) app.js 의 같은 구간과 동일함을 확인한 값이다. */
  assert.equal(sha(core), 'd74e328884b12df52f6fdd952fe3633f67b78a315c098768da158f3ac25f0d11');
  const planSrc = slice(app, '  function presetBuildOrderPlan(opts) {', '  /** 전략 규칙 문구');
  assert.equal(sha(planSrc), '4c21e08f2ef85966ff342d6c340a9cce0481804fde2a0d5b7e2a227990089e51');
});

test('A-14 행 순서 결정성 — 같은 입력 → 같은 순서·같은 출력(계좌 etfs 순서)', () => {
  const rows = mkAt(WA, 19953);
  const a = CORE.buildAccrualPlan({ weights: WA, rows, bandPp: 5, contribution: 1000, cash: 150, addCash: 0, lotSize: 0 });
  const b = CORE.buildAccrualPlan({ weights: WA, rows, bandPp: 5, contribution: 1000, cash: 150, addCash: 0, lotSize: 0 });
  assert.deepEqual(a.rows.map((r) => r.etf), Object.keys(WA));
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});
