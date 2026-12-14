/**
 * 18라운드 — simulate 의 targetsTransform 훅이 기본 동작을 바꾸지 않는지 고정한다.
 *  - 훅이 없을 때와, 훅이 원래 목표비중을 그대로 돌려줄 때 결과가 완전히 같아야 한다.
 *  - 훅이 위험자산 상한을 낮추면 결과가 달라져야 한다(훅이 실제로 먹는다는 증거).
 *  라이브 앱은 이 훅을 넘기지 않으므로, 기본 전략 동작은 예전과 같다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { simulate } from '../engine/backtest.js';

function datesBetween(start, end) {
  const out = [];
  const d = new Date(`${start}T00:00:00Z`);
  const e = new Date(`${end}T00:00:00Z`);
  while (d <= e) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

const DATES = datesBetween('2020-01-01', '2020-12-31');
const wave = DATES.map((d, i) => 100 * (1 + 0.15 * Math.sin(i / 9)));
const prices = { A: wave, B: DATES.map(() => 50) };
const seasons = Object.fromEntries(
  datesBetween('2019-12-01', '2020-12-31')
    .filter((d) => d.endsWith('-01'))
    .map((d) => [d.slice(0, 7), 'summer']),
);
const account = {
  keys: ['A', 'B'],
  roles: { A: 'CORE', B: 'DEFENSE' },
  targetsBySeason: {
    winter: { A: 40, B: 60 },
    spring: { A: 60, B: 40 },
    summer: { A: 60, B: 40 },
    autumn: { A: 50, B: 50 },
  },
  costBps: 10,
  taxRate: 0,
  lotSize: 0,
};
const config = { mode: 'dca', amount: 100 };

test('targetsTransform 이 없으면 예전과 같은 결과다', () => {
  const plain = simulate({ dates: DATES, prices, account, seasons, config });
  const identity = simulate({
    dates: DATES,
    prices,
    account,
    seasons,
    config: { ...config, targetsTransform: ({ targets }) => ({ ...targets }) },
  });
  assert.equal(identity.value, plain.value);
  assert.equal(identity.mdd.pct, plain.mdd.pct);
  assert.equal(identity.irr, plain.irr);
  assert.equal(identity.trades, plain.trades);
});

test('targetsTransform 이 위험자산을 줄이면 결과가 달라진다', () => {
  const plain = simulate({ dates: DATES, prices, account, seasons, config });
  const capped = simulate({
    dates: DATES,
    prices,
    account,
    seasons,
    config: {
      ...config,
      targetsTransform: ({ targets }) => ({ ...targets, A: 20, B: 80 }),
    },
  });
  assert.notEqual(capped.value, plain.value);
  assert.ok(capped.dailyUnit.some((u, i) => Math.abs(u - plain.dailyUnit[i]) > 1e-9));
});
