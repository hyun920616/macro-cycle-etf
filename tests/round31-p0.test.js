/**
 * tests/round31-p0.test.js — 31라운드 P0-③ cycleCap 30% 강제 적용 단위·통합 테스트
 *
 *  F항: "cycleCap 30%는 시뮬레이터가 강제하지 않아 분리 불가 → 강제 적용·단위 테스트 및
 *        전체 백테스트 상한 위반 통합 테스트 전까지 승격 보류"
 *
 * 계약
 *  1) enforceCycleCap: CYCLE 합계가 cap 을 넘으면 CYCLE 을 비례 축소하고 줄인 만큼을 방어자산에
 *     비례 배분한다(합계 100% 유지). cap 이 없거나 넘지 않으면 목표비중을 건드리지 않는다.
 *  2) simulate: 계좌가 limits.cycleCap 을 선언했거나 config.cycleCapPct 가 주어지면 **모든 달**의
 *     목표비중 단계에서 상한이 강제된다(cycleCap.maxAfter ≤ cap).
 *  3) 기존 경로 호환: limits 를 선언하지 않은 기존 데이터 계좌(앱 백테스트 경로)는 결과가 완전히 같다.
 *  4) 전체 백테스트 통합: 3계좌 × 현행/사전고정 엔진 × C6 ON/OFF 에서 상한 위반(사전 상한 초과)이
 *     실제로 발생하는 계좌(한국 ISA, 표 최대 37%)에서 강제가 작동한다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { enforceCycleCap, DEFAULT_CYCLE_CAP } from '../engine/portfolio.js';
import { simulate, runBacktest } from '../engine/backtest.js';
import { makeFilterTransform } from '../engine/filters.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'backtest.json'), 'utf8'));

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const sum = (o) => Object.values(o).reduce((s, v) => s + v, 0);

const ROLES = { A: 'CORE', B: 'CYCLE', C: 'CYCLE', D: 'DEFENSE', E: 'TACTICAL', F: 'OVERLAY' };

test('enforceCycleCap — CYCLE 합계를 상한으로 자르고 방어자산에 비례 배분한다', () => {
  const targets = { A: 50, B: 20, C: 15, D: 10, E: 3, F: 2 };
  const res = enforceCycleCap(targets, { roles: ROLES, capPct: 30 });
  assert.equal(res.capped, true);
  assert.equal(res.cycleBefore, 35);
  assert.ok(res.cycleAfter <= 30 + 1e-9, `cycleAfter=${res.cycleAfter}`);
  /* CYCLE 은 비례 축소(20:15 → 30/35 배) */
  assert.ok(near(res.targets.B, (20 * 30) / 35, 1e-9));
  assert.ok(near(res.targets.C, (15 * 30) / 35, 1e-9));
  /* 줄인 5%p 는 방어자산(D)으로만 간다 — TACTICAL·OVERLAY 불변 */
  assert.ok(near(res.targets.D, 15, 1e-9));
  assert.ok(near(res.targets.E, 3, 1e-9));
  assert.ok(near(res.targets.F, 2, 1e-9));
  assert.ok(near(sum(res.targets), 100, 1e-9));
  /* 입력 객체는 변형하지 않는다 */
  assert.equal(targets.B, 20);
});

test('enforceCycleCap — 상한 이하이거나 cap 이 없으면 목표비중을 그대로 둔다', () => {
  const targets = { A: 55, B: 12, C: 8, D: 20, E: 3, F: 2 };
  const under = enforceCycleCap(targets, { roles: ROLES, capPct: 30 });
  assert.equal(under.capped, false);
  assert.deepEqual(under.targets, targets);
  const none = enforceCycleCap(targets, { roles: ROLES, capPct: null });
  assert.equal(none.capped, false);
  assert.deepEqual(none.targets, targets);
  /* 역할 정보가 없으면 CYCLE 을 알 수 없으므로 손대지 않는다 */
  const noRoles = enforceCycleCap(targets, { capPct: 5 });
  assert.equal(noRoles.capped, false);
});

test('enforceCycleCap — 방어자산이 없으면 현금성 대체자산으로 넘긴다', () => {
  const targets = { A: 50, B: 25, C: 20, X: 5 };
  const roles = { A: 'CORE', B: 'CYCLE', C: 'CYCLE', X: 'OVERLAY' };
  const res = enforceCycleCap(targets, { roles, capPct: 20 });
  assert.equal(res.capped, true);
  /* DEFENSE 가 없으므로 비CYCLE(A·X) 에 원래 비중대로 배분한다 */
  assert.ok(near(res.targets.A, 50 + 25 * (50 / 55), 1e-9));
  assert.ok(near(res.targets.X, 5 + 25 * (5 / 55), 1e-9));
  assert.ok(near(res.targets.B + res.targets.C, 20, 1e-9));
  assert.ok(near(sum(res.targets), 100, 1e-9));
});

function tinyFixture() {
  /* 상한이 실제로 걸리는 최소 시계열(24개월, 3종목) */
  const dates = [];
  for (let y = 2020; y < 2022; y += 1) {
    for (let m = 1; m <= 12; m += 1) {
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      dates.push(`${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`);
    }
  }
  const prices = {
    CORE: dates.map((_, i) => 100 * (1 + 0.006 * i)),
    CYC: dates.map((_, i) => 100 * (1 + 0.012 * i - 0.02 * Math.sin(i / 4))),
    DEF: dates.map((_, i) => 100 * (1 + 0.002 * i)),
  };
  return { dates, prices };
}

test('simulate — 계좌가 limits.cycleCap 을 선언하면 목표비중 단계에서 상한을 강제한다', () => {
  const { dates, prices } = tinyFixture();
  const targetsBySeason = {
    winter: { CORE: 50, CYC: 40, DEF: 10 },
    spring: { CORE: 50, CYC: 40, DEF: 10 },
    summer: { CORE: 50, CYC: 40, DEF: 10 },
    autumn: { CORE: 50, CYC: 40, DEF: 10 },
  };
  const base = {
    keys: ['CORE', 'CYC', 'DEF'],
    roles: { CORE: 'CORE', CYC: 'CYCLE', DEF: 'DEFENSE' },
    targetsBySeason,
    costBps: 10,
    taxRate: 0,
    lotSize: 0,
    annualCap: null,
    currency: 'USD',
    id: 't',
  };
  const seasons = Object.fromEntries(dates.map((d) => [d.slice(0, 7), 'summer']));
  const withCap = simulate({ dates, prices, account: { ...base, limits: { cycleCap: 30 } }, seasons, config: { mode: 'dca', amount: 1000, start: dates[0], end: dates.at(-1), bandPp: 1 } });
  assert.equal(withCap.cycleCap.capPct, 30);
  assert.equal(withCap.cycleCap.cappedMonths, withCap.cycleCap.months, '모든 달에서 상한이 걸려야 한다');
  assert.ok(withCap.cycleCap.maxBefore > 30);
  assert.ok(withCap.cycleCap.maxAfter <= 30 + 1e-9, `maxAfter=${withCap.cycleCap.maxAfter}`);

  const withoutCap = simulate({ dates, prices, account: base, seasons, config: { mode: 'dca', amount: 1000, start: dates[0], end: dates.at(-1), bandPp: 1 } });
  assert.equal(withoutCap.cycleCap.capPct, null);
  assert.equal(withoutCap.cycleCap.cappedMonths, 0);
  assert.notEqual(withCap.value, withoutCap.value, '상한 적용은 실제 경로를 바꿔야 한다');

  /* config.cycleCapPct 가 계좌 선언보다 우선한다 */
  const forced = simulate({ dates, prices, account: base, seasons, config: { mode: 'dca', amount: 1000, start: dates[0], end: dates.at(-1), bandPp: 1, cycleCapPct: 20 } });
  assert.equal(forced.cycleCap.capPct, 20);
  assert.ok(forced.cycleCap.maxAfter <= 20 + 1e-9);
});

test('simulate — limits 를 선언하지 않은 기존 계좌 경로는 결과가 완전히 같다(호환)', () => {
  const A = BT.accounts['us-direct'];
  const account = {
    keys: A.keys,
    targetsBySeason: A.targetsBySeason,
    costBps: A.costBps,
    taxRate: A.taxRate,
    lotSize: A.lotSize,
    annualCap: A.annualCap,
    currency: A.currency,
    id: 'us-direct',
  };
  const cfg = { mode: 'dca', amount: 1000, start: '2016-01-01', end: '2018-12-31', bandPp: 1 };
  const a = simulate({ dates: A.dates, prices: A.prices, account, seasons: BT.macro.seasons, config: cfg });
  const b = simulate({ dates: A.dates, prices: A.prices, account, seasons: BT.macro.seasons, config: { ...cfg, cycleCapPct: null } });
  assert.equal(a.value, b.value);
  assert.equal(a.cycleCap.capPct, null);
});

test('통합 — 3계좌 × 엔진 × C6 전 조합에서 상한 적용 후 CYCLE 비중이 상한을 넘지 않는다', () => {
  const seasonsByAccount = {
    'us-direct': BT.macro.seasons,
    'us-isa': BT.macro.seasons,
    'kospi-isa': BT.macro.seasons,
  };
  const results = [];
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const A = BT.accounts[id];
    const cap = DEFAULT_CYCLE_CAP[id];
    assert.ok(cap != null && cap > 0, `${id} 기본 상한이 있어야 한다`);
    for (const c6 of [false, true]) {
      const account = {
        keys: A.keys,
        roles: Array.isArray(A.roles) ? Object.fromEntries(A.keys.map((k, i) => [k, A.roles[i]])) : A.roles,
        targetsBySeason: A.targetsBySeason,
        costBps: A.costBps,
        taxRate: A.taxRate,
        lotSize: A.lotSize,
        annualCap: A.annualCap,
        currency: A.currency,
        id,
        limits: { cycleCap: cap },
      };
      const config = { mode: 'dca', amount: A.currency === 'USD' ? 1000 : 1000000, start: '2018-01-01', end: '2020-12-31', bandPp: 1, withStarts: false };
      if (c6 && BT.filters?.accounts?.[id]?.months) {
        config.targetsTransform = makeFilterTransform({ account, signals: BT.filters.accounts[id].months, seasons: seasonsByAccount[id], c6: true }).transform;
      }
      const res = runBacktest({ series: { dates: A.dates, prices: A.prices, seasons: seasonsByAccount[id] }, account, indexKey: A.indexKey, config });
      const log = res.meta.cycleCap;
      results.push({ id, c6, log });
      assert.ok(log.capPct === cap, `${id} cap 선언`);
      assert.ok(log.maxAfter <= cap + 1e-9, `${id} C6=${c6}: 상한 초과 ${log.maxAfter} > ${cap}`);
    }
  }
  /* 사전 상한 초과가 실제로 존재하는 계좌(한국 ISA 표: CYCLE 최대 37%)에서는 강제가 발동해야 한다 */
  const kospi = results.filter((r) => r.id === 'kospi-isa');
  assert.ok(kospi.some((r) => r.log.maxBefore > 35), '한국 ISA 표는 CYCLE 35% 초과 구간이 있어야 한다');
  assert.ok(kospi.every((r) => r.log.cappedMonths > 0), '상한 초과가 있는 계좌는 강제가 발동해야 한다');
  /* 미국 표는 CYCLE 최대 30% — 초과는 없지만 상한 기록은 남는다 */
  const us = results.filter((r) => r.id === 'us-direct');
  assert.ok(us.every((r) => r.log.maxBefore <= 30 + 1e-9));
});

test('simulate — 상한을 선언했지만 roles 가 없으면 강제할 수 없음을 표시한다(침묵 금지)', () => {
  const { dates, prices } = tinyFixture();
  const targetsBySeason = { summer: { CORE: 50, CYC: 40, DEF: 10 } };
  const seasons = Object.fromEntries(dates.map((d) => [d.slice(0, 7), 'summer']));
  const account = {
    keys: ['CORE', 'CYC', 'DEF'],
    targetsBySeason,
    costBps: 10,
    taxRate: 0,
    lotSize: 0,
    annualCap: null,
    currency: 'USD',
    id: 'no-roles',
    limits: { cycleCap: 30 },
  };
  const res = simulate({ dates, prices, account, seasons, config: { mode: 'dca', amount: 1000, start: dates[0], end: dates.at(-1), bandPp: 1 } });
  assert.equal(res.cycleCap.capPct, 30);
  assert.equal(res.cycleCap.rolesMissing, true);
  assert.equal(res.cycleCap.cappedMonths, 0);
});
