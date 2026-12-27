/**
 * tests/shadow-repo.mjs — 원장 기록을 임시 저장소에서 끝까지 돌려 보는 시험 도구
 *  실제 저장소의 원장·자료는 읽지도 쓰지도 않는다(고정본만 쓴다).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { recordLiveUpdate } from '../tools/lib/live-update-guard.mjs';
import { sessionsOfMonth, nextMonthKey } from '../tools/lib/month-end.mjs';
import { testCalendar } from './market-calendar-fixture.mjs';
import { frozenBacktest, installFrozenBase } from './frozen-base.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
export const sha256File = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
export const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
export const LEDGER_36 = 'data/r36-shadow-log.json';
export const LEDGER_39 = 'data/r39-kr-c1-shadow-log.json';

const MARKET = { 'us-direct': 'XNYS', 'us-isa': 'XNYS', 'kospi-isa': 'XKRX' };
export const AUTH_ENV = {
  GITHUB_WORKFLOW: 'update-data', GITHUB_EVENT_NAME: 'schedule', GITHUB_SHA: 'abcdef1234567',
  GITHUB_ACTOR: 'github-actions[bot]', GITHUB_RUN_ID: '100',
};

export function makeShadowRepo() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-repo-'));
  fs.mkdirSync(path.join(tmp, 'tools'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'engine'), path.join(tmp, 'engine'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'tools', 'lib'), path.join(tmp, 'tools', 'lib'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(tmp, 'package.json'));
  for (const f of ['r36_shadow_log.mjs', 'r39_kr_c1_shadow_log.mjs', 'record_shadow_month.mjs', 'p0_preflight.mjs']) {
    fs.copyFileSync(path.join(ROOT, 'tools', f), path.join(tmp, 'tools', f));
  }
  for (const f of ['r39-kr-c1-shadow-baseline.json', 'r36-snapshot-backtest-2026-12-15.json.gz']) {
    fs.copyFileSync(path.join(ROOT, 'data', f), path.join(tmp, 'data', f));
  }
  installFrozenBase(tmp);
  fs.writeFileSync(path.join(tmp, 'data', 'market-calendars.json'), JSON.stringify(testCalendar(), null, 1));
  return tmp;
}
export const dropRepo = (tmp) => fs.rmSync(tmp, { recursive: true, force: true });

/** 한 번만 만드는 '참 시세' — 소수 6자리. 여기서 잘라 쓰면 달마다 같은 길을 이어 간다. */
let path0 = null;
function truePath() {
  if (path0) return path0;
  const bt = frozenBacktest();
  const cal = testCalendar();
  let seed = 20261215;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 - 0.5; };
  for (const [id, acc] of Object.entries(bt.accounts)) {
    const last = acc.dates.at(-1);
    for (let mk = '2026-12'; mk <= '2027-04'; mk = nextMonthKey(mk)) {
      for (const d of sessionsOfMonth({ market: MARKET[id], monthKey: mk, calendar: cal }) ?? []) {
        if (d <= last) continue;
        acc.dates.push(d);
        for (const k of acc.keys) acc.prices[k].push(acc.prices[k].at(-1) * (1.0004 + rnd() * 0.012));
        if (Array.isArray(acc.fx)) acc.fx.push(acc.fx.at(-1));
      }
    }
  }
  for (const mk of ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04']) bt.macro.seasons[mk] = 'summer';
  path0 = bt;
  return bt;
}

/**
 * us/kr 날짜까지 들어온 파일을 만든다.
 * @param {object} o
 * @param {{account:string,key:string,ex:string,yield:number}[]} [o.dividends] 배당락 — 기본은 야후 수정종가 방식(락일 이전 전체 축소)
 * @param {'yahoo'|'truth'} [o.basis] 'truth' 는 과거를 바꾸지 않는 총수익 지수(정답 비교용)
 * @param {(bt:object)=>void} [o.mutate]
 */
let seq = 0;
export function marketFile({ us, kr, dividends = [], basis = 'yahoo', seasonsThrough = null, mutate = null }) {
  const bt = JSON.parse(JSON.stringify(truePath()));
  for (const [id, acc] of Object.entries(bt.accounts)) {
    const cut = id === 'kospi-isa' ? kr : us;
    const n = acc.dates.filter((d) => d <= cut).length;
    acc.dates = acc.dates.slice(0, n);
    if (Array.isArray(acc.fx)) acc.fx = acc.fx.slice(0, n);
    for (const k of acc.keys) {
      let p = acc.prices[k].slice(0, n);
      for (const dv of dividends) {
        if (dv.account !== id || dv.key !== k || dv.ex > cut) continue;
        p = basis === 'yahoo'
          ? p.map((v, i) => (acc.dates[i] < dv.ex ? v * (1 - dv.yield) : v))
          : p.map((v, i) => (acc.dates[i] >= dv.ex ? v / (1 - dv.yield) : v));
      }
      acc.prices[k] = p.map((v) => Math.round(v * 100) / 100);
    }
    acc.end = acc.dates.at(-1);
  }
  if (seasonsThrough) for (const mk of Object.keys(bt.macro.seasons)) if (mk > seasonsThrough) delete bt.macro.seasons[mk];
  if (mutate) mutate(bt);
  seq += 1;
  bt.meta.builtAt = new Date(Date.UTC(2027, 5, 1, 0, 0, seq)).toISOString();
  return bt;
}

export function writeMarket(tmp, bt) {
  const p = path.join(tmp, 'data', 'backtest.json');
  const before = fs.readFileSync(p);
  fs.writeFileSync(p, JSON.stringify(bt));
  assert.equal(recordLiveUpdate({ root: tmp, env: AUTH_ENV, beforeFiles: { 'data/backtest.json': before } }).changed, true);
  fs.writeFileSync(path.join(tmp, 'data', 'roadmap-90-p0-evidence.json'), JSON.stringify({
    kind: 'roadmap-90-p0-evidence', version: 1, generatedAt: '2026-12-17T00:00:00.000Z', passed: true, codeCommit: null,
    data: { file: 'data/backtest.json', sha256: sha256File(p), builtAt: null },
    tests: [{ file: 'tests/roadmap90-step0.test.js', total: 8, pass: 8, fail: 0 }], o0Approved: true, o0ApprovedBy: 'test',
  }, null, 1));
}

export function record(tmp, args = []) {
  const r = spawnSync(process.execPath, [path.join(tmp, 'tools', 'record_shadow_month.mjs'), ...args], {
    cwd: tmp, env: { ...process.env, ...AUTH_ENV }, encoding: 'utf8', timeout: 240000,
  });
  return { status: r.status, out: `${r.stdout ?? ''}\n${r.stderr ?? ''}` };
}
export const ledgers = (tmp) => ({ l36: readJson(path.join(tmp, LEDGER_36)), l39: readJson(path.join(tmp, LEDGER_39)) });
export const ledgerShas = (tmp) => [sha256File(path.join(tmp, LEDGER_36)), sha256File(path.join(tmp, LEDGER_39))];
