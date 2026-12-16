/**
 * 33라운드 G항 — 엔지니어링 P0 (백테스트-실전 패리티)
 *
 * 32라운드 합의 G항이 요구한 것
 *  ① 앱 실전 경로에서 C6 가 roles 를 전달받지 못해 no-op 이 되던 부분의 정합화
 *  ② C6 토글 시 목표비중이 실제로 변하는지 확인하는 **백테스트-실전 패리티 테스트**
 *  ③ 1번 탭 기존 화면 수치 보존 확인(실전 엔진·비중은 이 라운드에서 바꾸지 않음)
 *  ④ cycleCap 계좌별 상한 표기 정합(미국 30 · 한국 ISA 35 · v26 한국 후보표 최대 30)
 *
 * 31R 실측 결과: 앱 경로는 이미 data/backtest.json 의 roles 를 받아 C6 가 작동하고 있었다
 * (앱 경로 8.42%/−35.0 → 8.15%/−31.6). 다만 역할 해석이 'roles 객체' 하나뿐이라
 * roles 배열·etfs[].role·필드 없음 세 경우에 **조용히** no-op 이 되는 구조였다.
 * 이 테스트는 그 침묵이 되돌아오지 않게 고정한다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { resolveRoles, makeFilterTransform, summarizeFilterRun, applyRiskyCap } from '../engine/filters.js';
import { runBacktest } from '../engine/backtest.js';
import { DEFAULT_CYCLE_CAP } from '../engine/portfolio.js';
import { EXEC_RULES } from '../engine/model.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const BT = JSON.parse(read('data/backtest.json'));
const APP = read('app/app.js');
const V26 = JSON.parse(read('fixtures/accounts-v26.json'));

const REG = ['winter', 'spring', 'summer', 'autumn'];
const WINDOW = { start: '2016-01-01', end: '2021-12-31' }; // 2018·2020 위험구간 포함

/** data/backtest.json 계좌를 앱·도구가 각각 어떻게 넘기는지 그대로 재현한다. */
function appAccount(id) {
  const A = BT.accounts[id];
  const resolved = resolveRoles(A);
  return {
    keys: A.keys,
    roles: resolved.roles,
    targetsBySeason: A.targetsBySeason,
    costBps: A.costBps,
    taxRate: A.taxRate,
    lotSize: A.lotSize,
    annualCap: A.annualCap,
    currency: A.currency,
  };
}
function toolAccount(id, capPct) {
  const A = BT.accounts[id];
  return {
    ...appAccount(id),
    id,
    limits: capPct == null ? undefined : { cycleCap: capPct },
  };
}

function run(id, account, { c6, capPct = null, start = WINDOW.start, end = WINDOW.end }) {
  const A = BT.accounts[id];
  const signals = BT.filters?.accounts?.[id]?.months || null;
  let ft = null;
  const config = {
    mode: 'dca',
    amount: A.currency === 'USD' ? 1000 : 1000000,
    start,
    end,
    bandPp: 1,
    withStarts: false,
  };
  if (capPct != null) config.cycleCapPct = capPct;
  if (signals) {
    ft = makeFilterTransform({ account, signals, seasons: BT.macro.seasons, c6, c7: false, c8: false });
    config.targetsTransform = ft.transform;
  }
  const res = runBacktest({ series: { dates: A.dates, prices: A.prices, seasons: BT.macro.seasons }, account, indexKey: A.indexKey, config });
  return { res, ft };
}

/* ---------------- ① 역할 해석 ---------------- */

test('33-① resolveRoles — roles 객체/배열/etfs[].role/없음을 구분한다(침묵 금지)', () => {
  const keys = ['A', 'B', 'C'];
  const map = resolveRoles({ keys, roles: { A: 'CORE', B: 'CYCLE', C: 'DEFENSE' } });
  assert.equal(map.source, 'roles');
  assert.equal(map.missing, false);
  assert.deepEqual(map.roles, { A: 'CORE', B: 'CYCLE', C: 'DEFENSE' });

  const arr = resolveRoles({ keys, roles: ['CORE', 'CYCLE', 'DEFENSE'] });
  assert.equal(arr.source, 'roles-array');
  assert.deepEqual(arr.roles, { A: 'CORE', B: 'CYCLE', C: 'DEFENSE' });

  const fixtures = resolveRoles({
    keys,
    etfs: [{ key: 'A', role: 'CORE' }, { key: 'B', role: 'CYCLE' }, { key: 'C', role: 'DEFENSE' }],
  });
  assert.equal(fixtures.source, 'etfs');
  assert.deepEqual(fixtures.roles, { A: 'CORE', B: 'CYCLE', C: 'DEFENSE' });

  const none = resolveRoles({ keys });
  assert.equal(none.source, 'missing');
  assert.equal(none.missing, true);
  assert.deepEqual(none.missingKeys, keys);
});

test('33-① 데이터 3계좌와 픽스처 계좌 모두 역할이 확정된다(앱 경로에 roles 전달 확인)', () => {
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const a = resolveRoles(BT.accounts[id]);
    assert.equal(a.missing, false, `${id}: data/backtest.json 역할 없음`);
    assert.equal(a.missingKeys.length, 0, `${id}: 역할 없는 키 ${a.missingKeys.join(',')}`);
    const B = BT.accounts[id];
    assert.ok(B.keys.some((k) => a.roles[k] === 'CORE'), `${id}: CORE 역할`);
    assert.ok(B.keys.some((k) => a.roles[k] === 'CYCLE'), `${id}: CYCLE 역할`);
  }
  for (const acc of V26.accounts) {
    const a = resolveRoles(acc); // keys 없이 etfs 만 있는 픽스처 계좌
    assert.equal(a.source, 'etfs');
    assert.equal(a.missing, false);
  }
});

test('33-① 역할이 없으면 상한은 no-op 이지만 그 사실이 요약에 남는다', () => {
  const signals = BT.filters.accounts['us-direct'].months;
  const account = { keys: BT.accounts['us-direct'].keys, targetsBySeason: BT.accounts['us-direct'].targetsBySeason };
  const ft = makeFilterTransform({ account, signals, seasons: BT.macro.seasons, c6: true });
  const targets = { 'VOO/VTI': 50, XLK: 20, SGOV: 30 };
  const out = ft.transform({ month: '2020-03', date: '2020-03-31', targets, unitValue: 1, peakUnit: 1, monthEnd: true });
  assert.deepEqual(out, targets, '역할이 없으면 목표비중은 그대로다');
  assert.equal(ft.diagnostics.rolesMissing, true);
  assert.ok(ft.diagnostics.inactiveMonths > 0, '상한을 걸었지만 아무것도 잘리지 않은 달이 기록돼야 한다');
  const sum = summarizeFilterRun(ft.decisions, ft.diagnostics);
  assert.equal(sum.rolesMissing, true);
  assert.equal(sum.rolesSource, 'missing');
});

/* ---------------- ② 백테스트-실전 패리티 ---------------- */

test('33-② C6 토글은 앱 경로에서 목표비중을 실제로 바꾼다(no-op 아님)', () => {
  const on = run('us-direct', appAccount('us-direct'), { c6: true });
  const off = run('us-direct', appAccount('us-direct'), { c6: false });
  const activeMonths = on.ft.decisions.filter((d) => d.cap < 100).length;
  assert.ok(activeMonths > 0, 'C6가 한 달도 발동하지 않았다 — 필터가 꺼진 상태');
  assert.equal(off.ft.decisions.filter((d) => d.cap < 100).length, 0, 'C6 OFF 는 상한을 걸지 않는다');
  assert.notEqual(on.res.headline.value, off.res.headline.value, 'C6 ON/OFF 결과가 같다 — 목표비중이 바뀌지 않았다');
  assert.equal(on.ft.diagnostics.rolesMissing, false, '앱 경로에서 역할을 못 찾았다(예전 no-op 재발)');

  /* 발동한 달마다 실제 목표비중이 상한 이내로 잘렸는지 월별로 확인한다. */
  const account = appAccount('us-direct');
  const risky = account.keys.filter((k) => account.roles[k] === 'CORE' || account.roles[k] === 'CYCLE');
  const riskySumBase = (season) => risky.reduce((s, k) => s + (account.targetsBySeason[season][k] || 0), 0);
  let cutMonths = 0;
  for (const d of on.ft.decisions.filter((x) => x.cap < 100)) {
    const season = BT.macro.seasons[d.month];
    if (!account.targetsBySeason[season]) continue;
    if (riskySumBase(season) > d.cap) cutMonths += 1;
  }
  assert.ok(cutMonths > 0, '상한이 실제 위험자산 비중을 자른 달이 있어야 한다');
});

test('33-② 같은 입력이면 앱 경로와 백테스트(도구) 경로의 판정·목표비중이 같다', () => {
  const app = run('us-direct', appAccount('us-direct'), { c6: true });
  const tool = run('us-direct', toolAccount('us-direct', DEFAULT_CYCLE_CAP['us-direct']), { c6: true, capPct: DEFAULT_CYCLE_CAP['us-direct'] });
  assert.equal(app.res.headline.twrAnnual, tool.res.headline.twrAnnual);
  assert.equal(app.res.headline.mdd.pct, tool.res.headline.mdd.pct);
  assert.equal(app.res.headline.value, tool.res.headline.value);
  assert.deepEqual(
    app.ft.decisions.map((d) => [d.month, d.cap, d.signals]),
    tool.ft.decisions.map((d) => [d.month, d.cap, d.signals]),
    '월별 C6 판정이 갈라졌다',
  );
});

test('33-② C6 상한이 걸린 달의 목표비중은 위험자산 합계 = 상한이다', () => {
  const account = appAccount('us-direct');
  const signals = BT.filters.accounts['us-direct'].months;
  const ft = makeFilterTransform({ account, signals, seasons: BT.macro.seasons, c6: true });
  const signal = signals.find((s) => s.cap <= 30);
  assert.ok(signal, '상한 30% 이하 신호가 있어야 한다');
  const season = BT.macro.seasons[signal.m];
  const base = account.targetsBySeason[season];
  const out = ft.transform({ month: signal.m, date: `${signal.m}-28`, targets: base, unitValue: 1, peakUnit: 1, monthEnd: true });
  const risky = account.keys.filter((k) => account.roles[k] === 'CORE' || account.roles[k] === 'CYCLE');
  const riskySum = risky.reduce((s, k) => s + (out[k] || 0), 0);
  assert.ok(riskySum <= signal.cap + 1e-9, `위험자산 ${riskySum} > 상한 ${signal.cap}`);
  const total = Object.values(out).reduce((s, v) => s + v, 0);
  assert.ok(Math.abs(total - 100) < 1e-9, `합계 ${total}`);
  /* 같은 달을 규칙 하나로 직접 계산한 값과 같다(경로가 달라도 같은 규칙) */
  const direct = applyRiskyCap(account, base, signal.cap);
  for (const k of account.keys) assert.ok(Math.abs((out[k] || 0) - (direct[k] || 0)) < 1e-9, `${k} 불일치`);
});

test('33-② 1번 탭 실전 경로는 바뀌지 않았다(실전 엔진 legacy-excel · C6는 시뮬레이션 전용)', () => {
  assert.match(APP, /allocationEngine === 'unified-v26'/, '실전 엔진 지정 경로가 있어야 한다');
  assert.match(APP, /18라운드 ①C6 — 기본 ON 규칙\(실전 비중 적용은 사용자 승인 전\)/);
  /* 실전 경로(runModel)에는 C6 상한을 끼우지 않는다 — 백테스트 경로에만 targetsTransform 을 준다 */
  const runModelCalls = APP.split('\n').filter((l) => l.includes('MCE.runModel('));
  assert.ok(runModelCalls.length >= 2);
  assert.ok(runModelCalls.every((l) => !l.includes('makeFilterTransform')), '실전 runModel 경로에 C6가 섞이면 안 된다');
  assert.ok(APP.includes('btFilterAccount('), '앱 백테스트는 역할을 확정한 계좌를 넘겨야 한다');
});

/* ---------------- ③ cycleCap 표기 정합 ---------------- */

test('33-③ cycleCap 계좌별 상한 표기가 한 곳에서 일치한다(미국 30 · 한국 ISA 35)', () => {
  assert.equal(DEFAULT_CYCLE_CAP['us-direct'], 30);
  assert.equal(DEFAULT_CYCLE_CAP['us-isa'], 30);
  assert.equal(DEFAULT_CYCLE_CAP['kospi-isa'], 35);
  assert.deepEqual(DEFAULT_CYCLE_CAP, EXEC_RULES.cycleCapPct);
});

test('33-③ v26 한국 후보표의 CYCLE 최대는 30%다(35% 상한이 걸리지 않는 이유)', () => {
  const acc = V26.accounts.find((a) => a.id === 'kospi-isa');
  const cycleKeys = acc.etfs.filter((e) => e.role === 'CYCLE').map((e) => e.key);
  const maxAlloc = Math.max(
    ...REG.map((s) => cycleKeys.reduce((sum, k) => sum + (acc.etfs.find((e) => e.key === k).alloc[s] || 0), 0)),
  );
  assert.equal(Math.round(maxAlloc * 10) / 10, 30);
  /* v25(엑셀 원본) 한국 표는 37%까지 — 31R 에서 35%로 절단된 그 표다 */
  const A = BT.accounts['kospi-isa'];
  const v25Cycle = A.keys.filter((k) => A.roles[k] === 'CYCLE');
  const maxV25 = Math.max(...REG.map((s) => v25Cycle.reduce((sum, k) => sum + (A.targetsBySeason[s][k] || 0), 0)));
  assert.equal(Math.round(maxV25 * 10) / 10, 37);
});
