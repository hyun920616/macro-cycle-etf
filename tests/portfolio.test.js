/**
 * 4) 배분·한도·주문 테스트 — 엑셀 Allocation/V3_Control/운용계산 패리티 + 코드 가드
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  blendAllocation,
  normalizeTo100,
  riskGates,
  bandAction,
  planOrders,
  fxExposure,
  currentWeights,
  verifyTotal,
} from '../engine/portfolio.js';
import { accounts, golden, accountOf, holdingsFromWeights, excelCurrentWeights, momentum, near } from './helpers.mjs';

const sharesFromExcel = (accountId) => {
  const s = golden[accountId].scoring;
  const fit = { winter: s.fitness.C, spring: s.fitness.D, summer: s.fitness.E, autumn: s.fitness.F };
  const total = fit.winter + fit.spring + fit.summer + fit.autumn;
  return Object.fromEntries(Object.entries(fit).map(([k, v]) => [k, v / total]));
};

test('전략목표: 국면 비중 × 국면별 배분 = 엑셀 Allocation_Model C열', () => {
  for (const accountId of ['us-direct', 'us-isa', 'kospi-isa']) {
    const account = accountOf(accountId);
    const blend = blendAllocation(account, sharesFromExcel(accountId));
    for (const row of golden[accountId].signalGates.rows) {
      const key = String(row.etf).split(/\s+/)[0];
      const mine = blend[key];
      assert.ok(near(mine, row.strategyPct, 1e-6), `${accountId} ${key}: ${mine} vs ${row.strategyPct}`);
    }
    const total = Object.values(blend).reduce((s, v) => s + v, 0);
    assert.ok(near(total, 100, 1e-6));
  }
});

test('국면별 기본배분은 4국면 모두 합계 100', () => {
  for (const account of accounts.accounts) {
    for (const regime of ['winter', 'spring', 'summer', 'autumn']) {
      const sum = account.etfs.reduce((s, e) => s + e.alloc[regime], 0);
      assert.ok(near(sum, 100, 1e-9), `${account.id} ${regime}`);
    }
  }
});

test('normalizeTo100: 잔차를 가장 큰 항목에 붙여 정확히 100 으로', () => {
  const out = normalizeTo100({ a: 33.333333, b: 33.333333, c: 33.333334 });
  assert.ok(near(out.total, 100, 1e-9));
  assert.equal(out.ok, true);
});

test('Risk Gate: 미국 직투는 엑셀과 같이 PASS', () => {
  const rows = golden['us-direct'].signalGates.rows.map((r) => ({
    etf: r.etf,
    role: r.role,
    currentPct: r.currentPct,
    execPct: r.finalPct,
  }));
  const risk = riskGates({ account: accountOf('us-direct'), rows, cashParkKey: 'SGOV' });
  const g = golden['us-direct'].v3Control.risk;
  assert.ok(near(risk.coreExec, g.coreExec, 1e-6));
  assert.ok(near(risk.cycleExec, g.cycleExec, 1e-6));
  assert.ok(near(risk.maxSingleNonCore, g.maxSingle, 1e-6));
  assert.equal(risk.pass, true);
});

/**
 * 한국 ISA 는 엑셀에서 '최대 비CORE 단일 ETF 23.06% > 15%' 로 FAIL 이 났다.
 * 그 23.06% 는 Gate 에 막힌 비중이 몰린 KOFR(현금성 대기)이다.
 * 6라운드 합의로 SGOV/KOFR 은 단일 상한 예외 → 우리 엔진은 PASS 로 판정하고
 *  예외 사실과 환위험을 함께 남긴다. (의도된 차이 — docs/excel-spec.md 참조)
 */
test('Risk Gate: 한국 ISA 는 KOFR(현금성 대기) 예외로 PASS, 예외 문구 남김', () => {
  const rows = golden['kospi-isa'].signalGates.rows.map((r) => ({
    etf: String(r.etf).split(/\s+/)[0],
    role: r.role,
    currentPct: r.currentPct,
    execPct: r.finalPct,
  }));
  const risk = riskGates({ account: accountOf('kospi-isa'), rows, cashParkKey: '423160' });
  const g = golden['kospi-isa'].v3Control.risk;
  assert.ok(near(risk.parkPct, g.maxSingle, 1e-6)); // 엑셀의 '최대 단일' = KOFR
  assert.equal(g.singleVerdict, 'FAIL'); // 엑셀 원본은 FAIL
  assert.equal(risk.pass, true); // 우리 엔진은 예외 적용 후 PASS
  const single = risk.checks.find((c) => c.id === 'singleNonCore');
  assert.ok(single.note.includes('예외'));
  assert.equal(risk.maxSingleNonCore < 15, true);
});

test('Risk Gate: CORE 하한·CYCLE 상한·합계 위반을 각각 잡아낸다', () => {
  const account = accountOf('us-direct');
  const bad = [
    { etf: 'VOO/VTI', role: 'CORE', currentPct: 0, execPct: 40 }, // CORE 하한 미달
    { etf: 'XLK', role: 'CYCLE', currentPct: 0, execPct: 30 },
    { etf: 'XLY', role: 'CYCLE', currentPct: 0, execPct: 30 }, // CYCLE 60% > 30%
    { etf: 'SGOV', role: 'DEFENSE', currentPct: 0, execPct: 40 }, // 합계 110% → 현금 음수
  ];
  const risk = riskGates({ account, rows: bad, cashParkKey: 'SGOV' });
  assert.equal(risk.pass, false);
  assert.ok(risk.failures.includes('CORE 실행비중'));
  assert.ok(risk.failures.includes('CYCLE 실행비중'));
  assert.ok(risk.failures.includes('실행목표 + 현금 = 100%'));
});

test('Risk Gate: 비현금 ETF 가 15%를 넘으면 예외 없이 FAIL', () => {
  const account = accountOf('us-direct');
  const rows = [
    { etf: 'VOO/VTI', role: 'CORE', currentPct: 0, execPct: 70 },
    { etf: 'XLK', role: 'CYCLE', currentPct: 0, execPct: 16 },
    { etf: 'SGOV', role: 'DEFENSE', currentPct: 0, execPct: 14 },
  ];
  const risk = riskGates({ account, rows, cashParkKey: 'SGOV' });
  assert.equal(risk.pass, false);
  assert.ok(risk.failures.includes('최대 비CORE 단일 ETF'));
});

test('밴드: 1pp 미만은 유지, 넘으면 증가/감소 문구', () => {
  assert.equal(bandAction(55.5, 55, 1).action, '유지');
  assert.equal(bandAction(56.2, 55, 1).action, '증가 +1.2pp');
  assert.equal(bandAction(53.8, 55, 1).action, '감소 1.2pp');
});

test('주문계획: 정수주 내림 + 목표금액·차이금액·매매후 현금', () => {
  const account = accountOf('us-direct');
  const holdings = holdingsFromWeights('us-direct', excelCurrentWeights('us-direct'), 1_000_000, 0);
  const rows = golden['us-direct'].signalGates.rows.map((r) => ({
    etf: r.etf,
    name: r.etf,
    role: r.role,
    currentPct: r.currentPct,
    execPct: r.finalPct,
  }));
  const plan = planOrders({ account, rows, holdings });
  for (const o of plan.orders) {
    if (o.qty !== 0) {
      assert.equal(Number.isInteger(o.qty), true);
      assert.ok(Math.abs(o.qty * o.price) <= Math.abs(o.diffAmount));
    }
  }
  assert.ok(plan.cashAfter >= 0);
  assert.ok(near(plan.total, 1_000_000, 1));
});

test('주문계획: 현금이 없는데 매수만 필요하면 매수를 줄이고 표시한다', () => {
  const account = accountOf('us-direct');
  const prices = Object.fromEntries(momentum['us-direct'].map((r) => [r.symbol, r.price]));
  const holdings = { cash: 0, addCash: 0 };
  for (const etf of account.etfs) {
    holdings[etf.key] = { qty: etf.key === 'VOO/VTI' ? 1_000_000 / prices['VOO/VTI'] : 0, price: prices[etf.key] || 1 };
  }
  // 전액 VOO 보유 · 현금 0. XLK 를 10%로 늘리라는 지시만 내리면 살 돈이 없다.
  const rows = [
    { etf: 'VOO/VTI', name: 'VOO', role: 'CORE', currentPct: 100, execPct: 90 },
    { etf: 'XLK', name: 'XLK', role: 'CYCLE', currentPct: 0, execPct: 10 },
  ];
  const plan = planOrders({ account, rows, holdings });
  // 매도(VOO) 대금으로 매수(XLK)를 충당하지만, 정수주 내림 때문에 몇백 원 차이가 날 수 있다
  assert.ok(plan.cashAfter >= 0);
  assert.ok(plan.orders.find((o) => o.etf === 'XLK').qty > 0);
  // 매도 없이 매수만 있으면 현금이 모자라 매수가 줄어든다
  const buyOnly = planOrders({
    account,
    rows: [
      { etf: 'VOO/VTI', name: 'VOO', role: 'CORE', currentPct: 100, execPct: 100 },
      { etf: 'XLK', name: 'XLK', role: 'CYCLE', currentPct: 0, execPct: 10 },
    ],
    holdings,
  });
  assert.equal(buyOnly.cashAdjusted, true);
  assert.ok(buyOnly.cashAfter >= -1e-9);
});

test('주문계획: 매수·매도가 섞이면 매도대금으로 매수를 충당한다', () => {
  const account = accountOf('us-direct');
  const holdings = holdingsFromWeights('us-direct', excelCurrentWeights('us-direct'), 1_000_000, 0);
  const rows = golden['us-direct'].signalGates.rows.map((r) => ({
    etf: r.etf,
    name: r.etf,
    role: r.role,
    currentPct: r.currentPct,
    execPct: r.finalPct,
  }));
  const plan = planOrders({ account, rows, holdings });
  assert.ok(plan.orders.some((o) => o.qty < 0));
  assert.ok(plan.orders.some((o) => o.qty > 0));
  assert.ok(near(plan.cashAfter, plan.sellProceeds - plan.buyCost, 1e-6));
});

test('현재비중: 계좌가 비면 0, 채우면 평가액 비율', () => {
  const account = accountOf('us-direct');
  const empty = currentWeights(account, {});
  assert.equal(Object.values(empty.pct).reduce((s, v) => s + v, 0), 0);
  const held = currentWeights(account, { cash: 250, 'VOO/VTI': { qty: 1, price: 500 } });
  assert.ok(near(held.total, 750));
  assert.ok(near(held.pct['VOO/VTI'], (500 / 750) * 100));
});

test('환노출: 미국 ISA 는 환노출 자산 합계, 직투는 USD 100%, 한국은 국내', () => {
  const isa = accountOf('us-isa');
  const weights = Object.fromEntries(isa.etfs.map((e) => [e.key, 100 / isa.etfs.length]));
  const fx = fxExposure(isa, weights);
  // 환헤지 2종(IEF·TLT 대체)을 뺀 10종만 환노출
  assert.ok(fx.exposurePct > 60 && fx.exposurePct < 90);
  assert.equal(fxExposure(accountOf('us-direct'), {}).label, 'USD 100%');
  assert.equal(fxExposure(accountOf('kospi-isa'), {}).label, '국내자산(원화)');
});

test('주문계획: 평단을 넣으면 평가손익을 계산한다', () => {
  const account = accountOf('us-direct');
  const holdings = { cash: 0, addCash: 0 };
  for (const etf of account.etfs) holdings[etf.key] = { qty: 0, price: 1, avgCost: 0 };
  holdings['VOO/VTI'] = { qty: 10, price: 700, avgCost: 600 };
  const rows = [{ etf: 'VOO/VTI', name: 'VOO', role: 'CORE', currentPct: 100, execPct: 100 }];
  const plan = planOrders({ account, rows, holdings });
  assert.ok(near(plan.pnl.totalCost, 6000));
  assert.ok(near(plan.pnl.totalValue, 7000));
  assert.ok(near(plan.pnl.amount, 1000));
  assert.ok(near(plan.pnl.pct, (7000 / 6000 - 1) * 100));
});

test('verifyTotal: 100% 검증', () => {
  assert.equal(verifyTotal([{ execPct: 60 }, { execPct: 40 }]).ok, true);
  assert.equal(verifyTotal([{ execPct: 60 }, { execPct: 39.9 }]).ok, false);
});
