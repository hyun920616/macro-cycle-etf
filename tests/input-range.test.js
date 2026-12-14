/**
 * 12라운드 G) 입력 허용 범위 — 막는 것은 '납입액 0원·음수' 뿐이고,
 *   보유수량 0·잔여현금 0 같은 '비어 있는 계좌'는 정상 상태로 계산돼야 한다.
 *   (빈 계좌에서 NaN·0으로 나누기가 새어 나오면 화면에 '—'가 아니라 깨진 숫자가 뜬다)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { runModel } from '../engine/index.js';
import { planContribution } from '../engine/portfolio.js';
import { accountOf, momentum, baseInput } from './helpers.mjs';

function zeroHoldings(accountId, price) {
  const priceOf = price || {};
  const h = { cash: 0, addCash: 0 };
  for (const e of accountOf(accountId).etfs) {
    const row = (momentum[accountId] || []).find((r) => String(r.symbol).split(/\s+/)[0] === e.key);
    h[e.key] = { qty: 0, price: priceOf[e.key] != null ? priceOf[e.key] : row ? row.price : 1, avgCost: 0 };
  }
  return h;
}

test('G: 보유수량 0·잔여현금 0 인 빈 계좌도 정상 계산된다(합계 100%, NaN 없음)', () => {
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const m = runModel(baseInput(id, { holdings: zeroHoldings(id) }));
    assert.ok(Number.isFinite(m.gates.totals.final), `${id} 합계`);
    assert.ok(Math.abs(m.gates.totals.final - 100) < 1e-6, `${id} 합계 100%`);
    for (const r of m.gates.rows) {
      assert.ok(Number.isFinite(r.execPct), `${id}/${r.etf} execPct`);
      assert.ok(Number.isFinite(r.currentPct), `${id}/${r.etf} currentPct`);
    }
    assert.ok(Number.isFinite(m.orders.cashAfter), `${id} 매매 후 현금`);
    // 빈 계좌에서는 살 돈이 없으니 주문도 0이다
    assert.equal(m.orders.orders.filter((o) => o.qty !== 0).length, 0, `${id} 주문 없음`);
  }
});

test('G: 납입액 0원은 차단이 아니라 "넣을 돈 없음"으로 계산된다(음수는 0으로 본다)', () => {
  const rows = [
    { etf: 'A', price: 10, currentValue: 0, targetPct: 60 },
    { etf: 'B', price: 20, currentValue: 0, targetPct: 40 },
  ];
  for (const amount of [0, -100]) {
    const plan = planContribution({ rows: rows.map((r) => ({ ...r })), amount, lotSize: 1 });
    assert.equal(plan.amount, 0);
    assert.equal(plan.invested, 0);
    assert.equal(plan.remainingCash, 0);
    assert.deepEqual(plan.buys, []);
    assert.ok(!Number.isNaN(plan.postDeviation));
  }
});

test('G: 잔여현금 0 · 보유 0 에서 납입액만 있으면 목표대로 산다(0으로 나누지 않는다)', () => {
  const rows = [
    { etf: 'A', price: 10, currentValue: 0, targetPct: 60 },
    { etf: 'B', price: 20, currentValue: 0, targetPct: 40 },
  ];
  const plan = planContribution({ rows, amount: 1000, lotSize: 1 });
  assert.ok(plan.invested > 0);
  assert.ok(plan.remainingCash >= 0 && plan.remainingCash < 20);
  assert.ok(plan.buys.every((b) => b.qty > 0 && Number.isFinite(b.amount)));
  const value = plan.buys.reduce((s, b) => s + b.amount, 0) + 0;
  assert.ok(Math.abs(value - plan.invested) < 0.01);
});

test('G: 잔여현금 0원 표기 — 현금을 넣지 않아도 주문계획과 현금 계산이 유한하다', () => {
  const id = 'us-direct';
  const m = runModel(baseInput(id, { holdings: zeroHoldings(id) }));
  assert.equal(m.orders.cashAfter, 0);
  assert.ok(!Number.isNaN(m.orders.total));
});
