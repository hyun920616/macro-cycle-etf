#!/usr/bin/env node
/**
 * 19라운드 핫픽스 회귀 기준값(baseline) 생성 — 수정 **전** 코드로 한 번만 돌려 만든다.
 *
 * tests/round19.test.js 는 이 JSON 과 현재 엔진 결과를 대조해
 * "국면·축 점수·목표 비중·주문 수량"이 핫픽스 전후로 완전히 같음을 고정한다.
 *
 * 사용: node tools/capture_round19_baseline.mjs  (결과: tests/fixtures/round19-baseline.json)
 */
import fs from 'node:fs';
import path from 'node:path';
import { runModel } from '../engine/index.js';
import { planContribution } from '../engine/portfolio.js';
import { baseInput, accounts, macroKR } from '../tests/helpers.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'tests', 'fixtures', 'round19-baseline.json');

const round = (v, d = 6) => (v == null || Number.isNaN(v) ? v : Math.round(v * 10 ** d) / 10 ** d);

function snapshot(m) {
  return {
    regimeKey: m.regime.key,
    regimeLabel: m.regime.label,
    stage: m.decision.stage,
    buyLocked: m.decision.buyLocked,
    axes: m.macro.axisTable.map((a) => [a.axis, a.available, round(a.score, 4)]),
    gatesTotals: Object.fromEntries(Object.entries(m.gates.totals).map(([k, v]) => [k, typeof v === 'number' ? round(v, 4) : v])),
    gatesRows: m.gates.rows.map((r) => [r.etf, round(r.currentPct, 4), round(r.execPct, 4), round(r.finalPct, 4)]),
    orders: m.orders.orders.map((o) => [o.etf, o.qty, round(o.estimated, 4)]),
    riskPass: m.risk.pass,
    actionLine: m.actionLine,
  };
}

const scenarios = {};
for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
  scenarios[id] = {
    base: snapshot(runModel(baseInput(id))),
    'stop-list-no': snapshot(
      runModel(
        baseInput(id, {
          stopListAnswers: Object.fromEntries(['q1', 'q2', 'q3', 'q4', 'q5'].map((q) => [q, { value: 'no' }])),
        }),
      ),
    ),
  };
}

/* 한국 계좌 — 신용 스프레드 입력 경로까지 함께 고정 */
scenarios['kospi-isa']['credit-spread'] = snapshot(runModel(baseInput('kospi-isa', { creditSpread: 1.2 })));

/* 적립금 배분(화면 '이번 달 배분') — 소수점(USD)과 정수주(KRW) 두 경로 */
const contributions = {};
for (const [id, lot] of [['us-direct', 0], ['kospi-isa', 1]]) {
  const account = accounts.accounts.find((a) => a.id === id);
  const rows = account.etfs.map((e) => ({
    etf: e.key,
    name: e.name,
    role: e.role,
    price: 100,
    currentValue: 1000,
    targetPct: 100 / account.etfs.length,
  }));
  const plan = planContribution({ rows, amount: id === 'us-direct' ? 1000 : 1_000_000, lotSize: lot });
  contributions[id] = {
    lotSize: lot,
    invested: round(plan.invested, 4),
    remainingCash: round(plan.remainingCash, 4),
    buys: plan.buys.map((b) => [b.etf, round(b.qty, 6), round(b.amount, 4)]),
  };
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(
  OUT,
  JSON.stringify({ note: '19라운드 핫픽스 전 코드 기준값 — 실전 비중·판정 변화 없음 검증용', scenarios, contributions }, null, 2) + '\n',
);
console.log(`wrote ${path.relative(ROOT, OUT)}`);
console.log(JSON.stringify({ krFirst: scenarios['kospi-isa'].base.regimeLabel, macroKRUnits: macroKR.indicators.map((i) => [i.id, i.unit]) }));
