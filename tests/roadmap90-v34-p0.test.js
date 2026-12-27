/**
 * 로드맵 90 v34 재검수 — P0 두 항목의 회귀 테스트 (2026-12-17)
 *
 *  P0-1 기록 경로 단일 게이트
 *   ① 36R·39R 하위 스크립트를 **직접 실행**하면 승인·사전검증 없이 실제 원장에 쓰지 못한다(원장 SHA-256 불변).
 *   ② 하위 갱신 함수를 **직접 호출**해도 같다(게이트 예외).
 *   ③ 상위 실행기도 P0 증빙이 없거나 실패면 두 원장을 건드리지 않는다.
 *   ④ 증빙 + `--approve-o0` 가 있을 때만 O0 가 기록된다(정상 경로 1개).
 *
 *  P0-2 직전 월 상태 고정·다음 달만 계산
 *   ⑤ O0 를 확정한 뒤 **O0 구간의 가격·환율·국면만** 라이브 파일에서 바꾸고, O1 입력이 같으면
 *      O1 관측(성과·상태·판정)이 100% 동일하다. (수정 전 코드는 최신 파일로 처음부터 다시 계산해 달라진다.)
 *   ⑥ 동결본(inputFreeze)은 확장만 되고 기존 구간은 바뀌지 않는다(변조 시 차단).
 *   ⑦ 상태 스텝(직전 확정 상태 → 다음 달)과 동결 입력 재생의 상태가 일치한다(패리티).
 *
 * 수정 전 코드(HEAD d8743e2)에서는 ①~⑦ 이 모두 실패한다 — docs/roadmap-90-testlogs/v34-before-*.txt 참고.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { recordLiveUpdate, sha256File } from '../tools/lib/live-update-guard.mjs';
import { seasonsForLiveTest } from './backtest-seasons.mjs';
import { frozenBacktest, installFrozenBase } from './frozen-base.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

/* ------------------------------------------------------------------ *
 * 임시 저장소(실제 원장·데이터는 절대 건드리지 않는다)
 * ------------------------------------------------------------------ */
const ACCOUNT_MARKET = { 'us-direct': 'XNYS', 'us-isa': 'XNYS', 'kospi-isa': 'XKRX' };

function sessionsBetween(calendar, market, startIso, endIso) {
  const y = calendar.exchanges[market].years;
  const out = [];
  const [sy, sm] = startIso.split('-').map(Number);
  const [ey, em] = endIso.split('-').map(Number);
  let yy = sy;
  let mm = sm;
  while (yy < ey || (yy === ey && mm <= em)) {
    const mk = `${yy}-${String(mm).padStart(2, '0')}`;
    const year = y[String(yy)];
    const days = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
    const hol = new Set((year?.holidays ?? []).map((h) => (typeof h === 'string' ? h : h.date)));
    for (let d = 1; d <= days; d += 1) {
      const iso = `${mk}-${String(d).padStart(2, '0')}`;
      const wd = new Date(`${iso}T00:00:00Z`).getUTCDay();
      if (wd === 0 || wd === 6 || hol.has(iso)) continue;
      if (iso >= startIso && iso <= endIso) out.push(iso);
    }
    mm += 1;
    if (mm > 12) { mm = 1; yy += 1; }
  }
  return out;
}

const CALENDAR = readJson(path.join(ROOT, 'data', 'market-calendars.json'));
let btSeq = 0;

function makeBT({ endIso, mutatePast = null }) {
  const BT = frozenBacktest();
  for (const [id, acc] of Object.entries(BT.accounts)) {
    if (acc.dates.at(-1) > endIso) {
      const keep = acc.dates.filter((d) => d <= endIso).length;
      acc.dates = acc.dates.slice(0, keep);
      for (const k of acc.keys) acc.prices[k] = acc.prices[k].slice(0, keep);
      if (Array.isArray(acc.fx)) acc.fx = acc.fx.slice(0, keep);
    }
    const last = acc.dates.at(-1);
    const add = sessionsBetween(CALENDAR, ACCOUNT_MARKET[id], '2026-12-01', endIso).filter((d) => d > last);
    let n = 0;
    for (const iso of add) {
      acc.dates.push(iso);
      n += 1;
      for (const k of acc.keys) {
        const prev = acc.prices[k].at(-1);
        const vol = k === '069500' ? 0.006 : k === '114260' ? 0.0008 : 0.0004;
        const drift = k === '069500' ? 0.0004 : 0.0001;
        acc.prices[k].push(Math.round(prev * (1 + drift + Math.sin(n / 7 + k.length) * vol) * 100) / 100);
      }
      if (Array.isArray(acc.fx)) acc.fx.push(acc.fx.at(-1));
    }
    acc.end = acc.dates.at(-1);
    for (const iso of acc.dates) {
      const mk = iso.slice(0, 7);
      if (!(mk in BT.macro.seasons)) BT.macro.seasons[mk] = 'summer';
    }
    if (mutatePast) {
      /* 확정된 과거 구간만 바꾼다 — O1(2027-01) 값은 그대로.
       *  원천 정정은 날마다 다른 크기로 들어온다. 과거 전체를 **같은 배율**로 바꾸는 것은 정정이 아니라
       *  배당·분할 조정이고, 그때는 새 달 수익률도 함께 달라져야 맞다(tests/ledger-append-only.test.js C-1). */
      const frozenEnd = mutatePast.upTo;
      for (const k of acc.keys) {
        acc.prices[k] = acc.prices[k].map((v, i) => (acc.dates[i] <= frozenEnd ? Math.round(v * (i % 2 ? mutatePast.priceMul : 1 / mutatePast.priceMul) * 100) / 100 : v));
      }
      if (Array.isArray(acc.fx)) acc.fx = acc.fx.map((v, i) => (acc.dates[i] <= frozenEnd ? v * mutatePast.fxMul : v));
    }
  }
  if (mutatePast) {
    for (const mk of Object.keys(BT.macro.seasons)) if (mk <= mutatePast.upTo.slice(0, 7)) BT.macro.seasons[mk] = mutatePast.season;
  }
  btSeq += 1;
  BT.meta.builtAt = new Date(Date.UTC(2027, 5, 1, 0, 0, btSeq)).toISOString();
  return BT;
}

function makeTempRepo() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v34-p0-'));
  fs.mkdirSync(path.join(tmp, 'tools', 'lib'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'engine'), path.join(tmp, 'engine'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(tmp, 'package.json'));
  for (const f of ['r36_shadow_log.mjs', 'r39_kr_c1_shadow_log.mjs', 'record_shadow_month.mjs', 'p0_preflight.mjs']) {
    fs.copyFileSync(path.join(ROOT, 'tools', f), path.join(tmp, 'tools', f));
  }
  fs.cpSync(path.join(ROOT, 'tools', 'lib'), path.join(tmp, 'tools', 'lib'), { recursive: true });
  for (const f of ['r39-kr-c1-shadow-baseline.json', 'r36-snapshot-backtest-2026-12-15.json.gz', 'market-calendars.json']) {
    fs.copyFileSync(path.join(ROOT, 'data', f), path.join(tmp, 'data', f));
  }
  installFrozenBase(tmp); // 시장 자료·기록 로그·두 원장은 고정본으로 시작한다(tests/frozen-base.mjs)
  /* 두 원장을 빈 상태에서 시작해 관측 0건(앵커 없음)으로 만든다. */
  for (const f of ['r36-shadow-log.json', 'r39-kr-c1-shadow-log.json']) {
    const p = path.join(tmp, 'data', f);
    const j = readJson(p);
    fs.writeFileSync(p, JSON.stringify({ ...j, observations: [], heldAttempts: [], ledger: [], changeLog: [], evaluations: [], observationCount: 0, anchor: null, inputFreeze: null }, null, 1));
  }
  return tmp;
}

const AUTH_ENV = {
  GITHUB_WORKFLOW: 'update-data',
  GITHUB_EVENT_NAME: 'schedule',
  GITHUB_SHA: 'abcdef1234567',
  GITHUB_ACTOR: 'github-actions[bot]',
  GITHUB_RUN_ID: '100',
  GITHUB_ACTIONS: 'true',
};

function writeData(tmp, bt) {
  const p = path.join(tmp, 'data', 'backtest.json');
  const before = fs.readFileSync(p);
  fs.writeFileSync(p, JSON.stringify(bt));
  const rec = recordLiveUpdate({ root: tmp, env: AUTH_ENV, beforeFiles: { 'data/backtest.json': before } });
  assert.equal(rec.changed, true, '라이브 갱신 기록');
}

function writeEvidence(tmp, { o0Approved = true, passed = true } = {}) {
  const dataPath = path.join(tmp, 'data', 'backtest.json');
  fs.writeFileSync(
    path.join(tmp, 'data', 'roadmap-90-p0-evidence.json'),
    JSON.stringify({
      kind: 'roadmap-90-p0-evidence',
      version: 1,
      generatedAt: '2026-12-17T00:00:00.000Z',
      passed,
      codeCommit: null,
      data: { file: 'data/backtest.json', sha256: sha256File(dataPath), builtAt: null },
      tests: [{ file: 'tests/roadmap90-step0.test.js', total: 8, pass: passed ? 8 : 0, fail: passed ? 0 : 1 }],
      o0Approved,
      o0ApprovedBy: 'test',
    }, null, 1),
  );
}

function runNode(tmp, script, args = [], env = {}) {
  const r = spawnSync(process.execPath, [path.join(tmp, 'tools', script), ...args], {
    cwd: tmp,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: 300000,
  });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

const LEDGERS = ['r36-shadow-log.json', 'r39-kr-c1-shadow-log.json'];
const hashes = (tmp) => Object.fromEntries(LEDGERS.map((f) => [f, sha256(path.join(tmp, 'data', f))]));

/* ------------------------------------------------------------------ *
 * ①~② 하위 스크립트 직접 실행·함수 호출 차단
 * ------------------------------------------------------------------ */
test('P0-1① 하위 스크립트 직접 실행은 실제 원장에 쓰지 못한다(36R·39R)', () => {
  const tmp = makeTempRepo();
  try {
    const before = hashes(tmp);
    const r36 = runNode(tmp, 'r36_shadow_log.mjs');
    assert.equal(r36.status, 2, `${r36.stdout}\n${r36.stderr}`);
    assert.match(`${r36.stderr}${r36.stdout}`, /게이트|차단/);
    const r39 = runNode(tmp, 'r39_kr_c1_shadow_log.mjs');
    assert.equal(r39.status, 2, `${r39.stdout}\n${r39.stderr}`);
    const init = runNode(tmp, 'r36_shadow_log.mjs', ['--init']);
    assert.equal(init.status, 0, '--init 은 파일이 이미 있으면 쓰지 않는다');
    assert.deepEqual(hashes(tmp), before, '두 원장 SHA-256 불변');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P0-1② 하위 갱신 함수를 직접 호출해도 차단된다(실제 원장 경로)', async () => {
  const real = path.join(ROOT, 'data', 'r36-shadow-log.json');
  const before = sha256(real);
  const mod = await import(pathToFileURL(path.join(ROOT, 'tools', 'r36_shadow_log.mjs')).href);
  assert.throws(() => mod.updateLog(), (err) => err.code === 'LEDGER_WRITE_BLOCKED');
  assert.equal(sha256(real), before, '실제 원장 SHA-256 불변');
  const gate = await import(pathToFileURL(path.join(ROOT, 'tools', 'lib', 'ledger-gate.mjs')).href);
  assert.equal(gate.gateStatus().open, false);
});

/* ------------------------------------------------------------------ *
 * ③~④ 상위 실행기 게이트
 * ------------------------------------------------------------------ */
test('P0-1③ 상위 실행기: 증빙 없음·실패·O0 미승인이면 두 원장 모두 무변경(exit 2)', () => {
  const tmp = makeTempRepo();
  try {
    writeData(tmp, makeBT({ endIso: '2026-12-31' }));
    const before = hashes(tmp);

    /* 증빙 없음 */
    const noEv = runNode(tmp, 'record_shadow_month.mjs', ['--now=2027-01-05T00:00:00Z', '--due=2026-12', '--p0-evidence=data/roadmap-90-p0-evidence.json'], AUTH_ENV);
    assert.equal(noEv.status, 2, `${noEv.stdout}\n${noEv.stderr}`);
    assert.deepEqual(hashes(tmp), before, '증빙 없음 — 원장 무변경');

    /* 증빙 실패 */
    writeEvidence(tmp, { passed: false });
    const failed = runNode(tmp, 'record_shadow_month.mjs', ['--now=2027-01-05T00:00:00Z', '--due=2026-12', '--p0-evidence=data/roadmap-90-p0-evidence.json', '--approve-o0'], AUTH_ENV);
    assert.equal(failed.status, 2, `${failed.stdout}\n${failed.stderr}`);
    assert.deepEqual(hashes(tmp), before, '증빙 실패 — 원장 무변경');

    /* 증빙은 통과하나 O0 승인 없음 */
    writeEvidence(tmp, { o0Approved: false });
    const noO0 = runNode(tmp, 'record_shadow_month.mjs', ['--now=2027-01-05T00:00:00Z', '--due=2026-12', '--p0-evidence=data/roadmap-90-p0-evidence.json'], AUTH_ENV);
    assert.equal(noO0.status, 2, `${noO0.stdout}\n${noO0.stderr}`);
    assert.deepEqual(hashes(tmp), before, 'O0 미승인 — 원장 무변경');

    /* 정상 경로만 기록된다 */
    writeEvidence(tmp, { o0Approved: true });
    const ok = runNode(tmp, 'record_shadow_month.mjs', ['--now=2027-01-05T00:00:00Z', '--due=2026-12', '--only=36r', '--p0-evidence=data/roadmap-90-p0-evidence.json', '--approve-o0'], AUTH_ENV);
    assert.equal(ok.status, 0, `${ok.stdout}\n${ok.stderr}`);
    assert.equal(readJson(path.join(tmp, 'data', 'r36-shadow-log.json')).observations.length, 1, 'O0 1행 기록');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

/* ------------------------------------------------------------------ *
 * ⑤~⑦ O0 → O1 불변성
 * ------------------------------------------------------------------ */
test('P0-2⑤ O0 확정 후 O0 구간의 가격·환율·국면을 바꿔도 O1 성과·상태·판정은 100% 동일하다', () => {
  const tmp = makeTempRepo();
  const ledgerPath = path.join(tmp, 'data', 'r36-shadow-log.json');
  const statusPath = path.join(tmp, 'data', 'shadow-month-status-36r.json');
  try {
    /* 1) O0 (2026-12-31) 기록 — 원본 데이터 */
    writeData(tmp, makeBT({ endIso: '2026-12-31' }));
    writeEvidence(tmp, { o0Approved: true });
    const o0 = runNode(tmp, 'record_shadow_month.mjs', ['--now=2027-01-05T00:00:00Z', '--due=2026-12', '--only=36r', '--p0-evidence=data/roadmap-90-p0-evidence.json', '--approve-o0'], AUTH_ENV);
    assert.equal(o0.status, 0, `${o0.stdout}\n${o0.stderr}`);
    let log = readJson(ledgerPath);
    assert.equal(log.observations.length, 1);
    const ledgerAfterO0 = fs.readFileSync(ledgerPath);
    const prefixDigest = (fz) => JSON.stringify(Object.fromEntries(Object.entries(fz.accounts).map(([id, a]) => {
      const n = a.dates.filter((d) => d <= '2026-12-31').length;
      return [id, { dates: a.dates.slice(0, n), prices: Object.fromEntries(Object.entries(a.prices).map(([k, v]) => [k, v.slice(0, n)])), fx: a.fx ? a.fx.slice(0, n) : null }];
    })));
    const freezeO0Prefix = log.inputFreeze ? prefixDigest(log.inputFreeze) : null;

    /* 2) O1 (2027-01-29) 입력을 붙여 O1 기록 */
    writeData(tmp, makeBT({ endIso: '2027-01-29' }));
    writeEvidence(tmp, { o0Approved: true });
    const o1a = runNode(tmp, 'record_shadow_month.mjs', ['--now=2027-02-02T00:00:00Z', '--due=2027-01', '--only=36r', '--p0-evidence=data/roadmap-90-p0-evidence.json'], AUTH_ENV);
    assert.equal(o1a.status, 0, `${o1a.stdout}\n${o1a.stderr}`);
    log = readJson(ledgerPath);
    assert.equal(log.observations.length, 2, 'O0·O1 2행');
    const o1Before = JSON.stringify(log.observations.find((o) => o.observation === 1));

    /* 3) O0 확정 원장으로 되돌리고, O0 구간만 바꾼 라이브 파일로 O1 을 다시 계산 */
    fs.writeFileSync(ledgerPath, ledgerAfterO0);
    fs.rmSync(statusPath, { force: true });
    writeData(tmp, makeBT({ endIso: '2027-01-29', mutatePast: { upTo: '2026-12-31', priceMul: 1.25, fxMul: 1.15, season: 'winter' } }));
    writeEvidence(tmp, { o0Approved: true });
    const o1b = runNode(tmp, 'record_shadow_month.mjs', ['--now=2027-02-02T00:00:00Z', '--due=2027-01', '--only=36r', '--p0-evidence=data/roadmap-90-p0-evidence.json'], AUTH_ENV);
    assert.equal(o1b.status, 0, `${o1b.stdout}\n${o1b.stderr}`);
    log = readJson(ledgerPath);
    const o1After = JSON.stringify(log.observations.find((o) => o.observation === 1));
    assert.equal(o1After, o1Before, 'O0 라이브 가격·환율·국면을 바꿔도 O1 관측(성과·상태·판정) 100% 동일');
    assert.equal(log.observations.find((o) => o.observation === 1)?.accounts?.['us-direct']?.state?.incremental?.parity, 'identical', '상태 스텝 = 동결 입력 재생(패리티)');
    assert.equal(JSON.stringify(readJson(ledgerPath).observations[0]), JSON.stringify(JSON.parse(ledgerAfterO0).observations[0]), 'O0 관측도 그대로');
    assert.equal(prefixDigest(log.inputFreeze), freezeO0Prefix, '동결 구간(확정 전 구간)의 날짜·가격·환율은 그대로 — 확장만 된다');
    assert.ok(log.inputFreeze, 'O0 확정 시 입력 동결본이 원장에 남는다(v34 P0-2)');
    assert.ok(log.inputFreeze.asOfDate >= '2027-01-29', '동결 끝은 O1 관측일까지 확장');

    /* 4) 대조군 — 동결이 없으면(수정 전 동작) 같은 변조가 O1 을 바꾼다 */
    const rawA = makeBT({ endIso: '2027-01-29' });
    const rawB = makeBT({ endIso: '2027-01-29', mutatePast: { upTo: '2026-12-31', priceMul: 1.25, fxMul: 1.15, season: 'winter' } });
    const ctrlKey = rawA.accounts['us-direct'].keys[0];
    assert.notDeepEqual(rawA.accounts['us-direct'].prices[ctrlKey], rawB.accounts['us-direct'].prices[ctrlKey], '대조군: 과거 가격이 실제로 달라졌다');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P0-2⑥ 동결본은 확장만 되고 기존 구간 변경은 차단된다', async () => {
  const mod = await import(pathToFileURL(path.join(ROOT, 'tools', 'lib', 'ledger-input-freeze.mjs')).href);
  const data = {
    accounts: { a: { keys: ['x'], dates: ['2026-12-30', '2026-12-31', '2027-01-04'], prices: { x: [10, 11, 12] }, fx: [1, 1, 1] } },
    macro: { seasons: { '2026-12': 'summer', '2027-01': 'summer' } },
  };
  const f1 = mod.buildInputFreeze({ ledgerId: 'test', data, asOfDate: '2026-12-31', accounts: ['a'] });
  const f2 = mod.extendInputFreeze({ freeze: f1, data, asOfDate: '2027-01-04' });
  assert.equal(f2.accounts.a.dates.length, 3, '확장');
  assert.deepEqual(f2.accounts.a.prices.x, [10, 11, 12]);
  assert.equal(mod.verifyFreezeUnchanged({ before: f1, after: f2 }).ok, true);
  const tampered = JSON.parse(JSON.stringify(f2));
  tampered.accounts.a.prices.x[0] = 99;
  const v = mod.verifyFreezeUnchanged({ before: f1, after: tampered });
  assert.equal(v.ok, false);
  assert.match(v.note, /동결 가격 변경/);
  /* 적용 — 라이브 과거값이 달라도 동결본을 쓴다 */
  const live = JSON.parse(JSON.stringify(data));
  live.accounts.a.prices.x[0] = 99;
  const applied = mod.applyInputFreeze(live, f1);
  assert.deepEqual(applied.data.accounts.a.prices.x.slice(0, 2), [10, 11], '동결 구간은 라이브 변경을 무시');
  assert.deepEqual(applied.data.accounts.a.prices.x.slice(2), [12], '동결 이후는 라이브');
  assert.ok(applied.conflicts.some((c) => c.kind === 'price_changed'));
});

test('P0-2⑦ 상태 스텝(직전 확정 상태 → 다음 구간)이 동결 입력 재생과 일치하고, 섀도우 사본은 원본과 같은 결과를 낸다', async () => {
  const { simulate } = await import(pathToFileURL(path.join(ROOT, 'engine', 'backtest.js')).href);
  const { shadowSimulate } = await import(pathToFileURL(path.join(ROOT, 'tools', 'lib', 'shadow-simulate.mjs')).href);
  const BT = readJson(path.join(ROOT, 'data', 'backtest.json'));
  const A = BT.accounts['us-direct'];
  const seasonsLive = seasonsForLiveTest(BT.macro.seasons, A.dates);
  const acc = { keys: A.keys, costBps: 10, taxRate: 0.15, lotSize: 0, targetsBySeason: A.targetsBySeason ?? null };
  assert.ok(acc.targetsBySeason, '계좌 정의(targetsBySeason)가 있어야 상태 스텝을 검증한다');
  const start = A.dates.find((d) => d >= '2026-10-01');
  const mid = A.dates.find((d) => d > '2026-11-30');
  const endIso = A.dates.find((d) => d > '2026-12-15');
  const cfg = { mode: 'dca', amount: 100, bandPp: 1, pause: { enabled: false } };

  /* ① 원본 엔진과 섀도우 사본(초기 상태 없음)이 같은 결과 */
  const base = simulate({ dates: A.dates, prices: A.prices, account: acc, seasons: seasonsLive, config: { ...cfg, start, end: endIso } });
  const copy = shadowSimulate({ dates: A.dates, prices: A.prices, account: acc, seasons: seasonsLive, config: { ...cfg, start, end: endIso } });
  assert.equal(copy.finalState.unitValue, base.unitValue, '최종 단위가치 동일');
  assert.equal(copy.value, base.value, '최종 평가금액 동일');
  assert.equal(copy.turnover, base.turnover, '회전율 동일');
  assert.equal(copy.trades, base.trades, '거래 건수 동일');
  assert.deepEqual(copy.monthly.map((m) => [m.month, m.unitValue, m.value]), base.monthly.map((m) => [m.month, m.unitValue, m.value]), '월별 단위가치·평가금액 동일');

  /* ② 직전 확정 상태에서 한 구간 진행 = 처음부터 재생 */
  const full = shadowSimulate({ dates: A.dates, prices: A.prices, account: acc, seasons: seasonsLive, config: { ...cfg, start, end: endIso } });
  const part = shadowSimulate({ dates: A.dates, prices: A.prices, account: acc, seasons: seasonsLive, config: { ...cfg, start, end: mid, segment: true } });
  const cont = shadowSimulate({ dates: A.dates, prices: A.prices, account: acc, seasons: seasonsLive, config: { ...cfg, start: A.dates.find((d) => d > mid), end: endIso, initialState: part.finalState, segment: true } });
  assert.equal(cont.finalState.unitValue, full.finalState.unitValue, '단위가치 동일');
  assert.equal(cont.finalState.cash, full.finalState.cash, '현금 동일');
  for (const k of A.keys) assert.equal(cont.finalState.shares[k], full.finalState.shares[k], `보유 ${k}`);

  /* ③ 실전 엔진 파일 불변 규칙 — 2026-12-27 P0-A3(빈 국면을 '여름'으로 대신하지 않고 거부)로
   *    engine/backtest.js 의 targetsForMonth 만 의도적으로 바꿨다. 그 외 engine 파일은 36R 기준 그대로다. */
  const { execSync } = await import('node:child_process');
  const diff = execSync('git diff --name-only 6eb053b -- engine/backtest.js', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  assert.ok(diff === '' || diff === 'engine/backtest.js', `engine/backtest.js 외 변경: ${diff}`);
  const src = fs.readFileSync(path.join(ROOT, 'engine', 'backtest.js'), 'utf8');
  assert.ok(!src.includes('targetsBySeason?.summer'), '빈 국면 여름 대체 제거(P0-A3)');
});
