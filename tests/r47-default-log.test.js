/**
 * 기본 전략 전진 기록 — 달이 끝난 뒤에만 더하고, 배당 재조정에 흔들리지 않고, 고치면 들킨다 (2026-12-28)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { LOG_REL, appendDue, currentDefinition, newLog, nextEntry, runMode, verifyLog } from '../tools/record_default_strategy.mjs';
import { ACCOUNTS, PLAN_MODES, loadAppPlanFns } from '../tools/verify_hybrid_sell.mjs';
import { frozenBacktest } from './frozen-base.mjs';
import { readJSON } from './v45-helpers.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const calendar = readJSON('data/market-calendars.json');
const FROZEN = frozenBacktest(); /* 2026-12-15 고정 자료 */
const fns = loadAppPlanFns();
/** 2026-08 을 앵커로 되감은 사본 — 9·10·11월이 '앞으로의 달'이 된다. */
const cut = (end, change = (b) => b) => {
  const bt = JSON.parse(JSON.stringify(FROZEN));
  for (const a of Object.values(bt.accounts)) {
    const n = a.dates.filter((d) => d <= end).length;
    a.dates = a.dates.slice(0, n);
    if (a.fx) a.fx = a.fx.slice(0, n);
    for (const k of a.keys) a.prices[k] = a.prices[k].slice(0, n);
  }
  return change(bt);
};
const ctx = (bt) => ({ bt, calendar, fns, now: new Date('2026-12-27T00:00:00Z') });
const start = () => newLog(currentDefinition(FROZEN), { anchorMonth: '2026-08' });
const near = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m}: ${a} vs ${b}`);
const MODES = Object.keys(PLAN_MODES);

test('저장소의 기록 — 정의가 얼려져 있고 사슬이 온전하며, 정의는 지금 기본 전략과 같다', () => {
  const log = readJSON(LOG_REL);
  assert.deepEqual(verifyLog(log), []);
  assert.equal(log.anchorMonth, '2026-12');
  const now = JSON.parse(JSON.stringify(currentDefinition(FROZEN)));
  for (const k of ['accounts', 'stockCap']) assert.deepEqual(log.definition[k], now[k], '기본 전략을 바꿨다면 이 기록은 끝내고 새 파일로 시작한다');
  assert.deepEqual(Object.keys(log.definition.modes), MODES);
});

test('달이 끝나기 전에는 적지 않는다', () => {
  const log = start();
  const mid = appendDue(log, ctx(cut('2026-09-29')));
  assert.equal(mid.added.length, 0);
  assert.match(mid.waiting.pending, /종가 미도착/);
  assert.equal(nextEntry(log, ctx(cut('2026-08-31'))).month, '2026-09');
});

test('한 달씩 이어 적은 결과 = 한 번에 잰 결과, 놓친 달은 차례로 채운다', () => {
  const step = start();
  for (const end of ['2026-09-30', '2026-10-30', '2026-11-30']) assert.equal(appendDue(step, ctx(cut(end))).added.length, 1, end);
  const once = start();
  assert.deepEqual(appendDue(once, ctx(cut('2026-11-30'))).added.map((e) => e.month), ['2026-09', '2026-10', '2026-11']);
  assert.deepEqual(verifyLog(step), []);
  for (const mode of MODES) {
    const whole = runMode(step.definition, mode, { bt: cut('2026-11-30'), fns, start: '2026-09-01', end: '2026-11-30' });
    for (const id of ['integrated', ...ACCOUNTS]) near(step.entries.at(-1).modes[mode][id].unit, whole[id].unit.at(-1), 2e-5, `${mode} ${id}`);
    near(once.entries.at(-1).modes[mode].integrated.unit, step.entries.at(-1).modes[mode].integrated.unit, 2e-5, '놓친 달');
  }
});

test('배당 재조정(과거 전체에 같은 배율)이 생겨도 이어진다 — 이음매 오류가 없다', () => {
  const rescale = (bt) => {
    const a = bt.accounts['us-direct'];
    for (const [k, f] of [['VOO/VTI', 0.985], ['IEF', 0.99], ['XLK', 0.995]]) a.prices[k] = a.prices[k].map((p) => p * f);
    return bt;
  };
  const plain = start();
  appendDue(plain, ctx(cut('2026-10-30')));
  const mixed = start();
  appendDue(mixed, ctx(cut('2026-09-30')));
  appendDue(mixed, ctx(cut('2026-10-30', rescale)));
  for (const mode of MODES) near(mixed.entries[1].modes[mode]['us-direct'].unit, plain.entries[1].modes[mode]['us-direct'].unit, 3e-5, `${mode} 단위가치`);
  assert.deepEqual(mixed.entries[1].revisions, []);
});

test('과거가 정말 바뀌면 적힌 줄은 두고 새 줄에 알린다 · 손대면 들킨다', () => {
  const log = start();
  appendDue(log, ctx(cut('2026-09-30')));
  const before = JSON.stringify(log.entries[0]);
  appendDue(log, ctx(cut('2026-10-30', (bt) => {
    const a = bt.accounts['us-isa'];
    const i = a.dates.findIndex((d) => d >= '2026-09-15');
    for (const k of a.keys) a.prices[k] = a.prices[k].map((p, j) => (j < i ? p * 0.97 : p));
    return bt;
  })));
  assert.equal(JSON.stringify(log.entries[0]), before);
  assert.ok(log.entries[1].revisions.some((r) => r.month === '2026-09'));
  log.entries[0].modes.hybrid.integrated.ret += 1;
  assert.match(verifyLog(log).join(' '), /내용이 바뀌었다/);
  const moved = start();
  moved.definition.accounts['us-direct'].bandPp = 7;
  assert.match(verifyLog(moved).join(' '), /정의가 얼린 값과 다르다/);
});

test('주문표 함수가 바뀌면 그 달부터 지문이 달라진다 — 어느 규칙으로 잰 줄인지 남는다', () => {
  const log = start();
  appendDue(log, ctx(cut('2026-09-30')));
  appendDue(log, { ...ctx(cut('2026-10-30')), planSha256: 'f'.repeat(64) });
  assert.match(log.entries[0].planSha256, /^[0-9a-f]{64}$/);
  assert.notEqual(log.entries[0].planSha256, log.entries[1].planSha256);
  assert.deepEqual(verifyLog(log), []);
});

test('커밋 이력 — 이미 적은 줄은 그 뒤 모든 판에 그대로 있다', () => {
  const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 32 * 1024 * 1024 });
  const now = readJSON(LOG_REL);
  for (const c of git('log', '--format=%H', '--', LOG_REL).split('\n').filter(Boolean)) {
    const old = JSON.parse(git('show', `${c}:${LOG_REL}`));
    assert.equal(old.definitionSha256, now.definitionSha256, c.slice(0, 8));
    assert.deepEqual(now.entries.slice(0, old.entries.length), old.entries, c.slice(0, 8));
  }
});
