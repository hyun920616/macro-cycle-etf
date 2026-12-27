/**
 * 39R 후속 정비 — 잠금 보완(A·B) · 문서 확정(C·D·E) · 동결 문서(G) · 월간 자동 기록기(F) 테스트.
 *
 *  ① 동결 문서·보고서·사전 등록 문구(운용 상태·잔차 각주·C6 종결·재개 조건)
 *  ② 라이브 갱신 가드 — 지정 워크플로만 허용 · diff 로그 · builtAt 단조 증가 · 기록 외 변경 거부
 *  ③ 월간 기록기 순수 검증 — 앵커 불변·중복 월·이상치·미래 월·기준월 계산·신선도 구분
 *  ④ 월간 기록기 통합(임시 저장소 사본) — pending/validated/final·멱등·잠금·결측 보류·이상치 차단·
 *     스케줄 장애와 원천 결측 구분·최초 1회 사람 확인 로그
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { frozenBacktest, installFrozenBase } from './frozen-base.mjs';
import { spawnSync } from 'node:child_process';
import {
  validateLiveLog,
  checkLiveSnapshot,
  recordLiveUpdate,
  UnauthorizedLiveUpdateError,
  LIVE_LOG_REL,
  sha256File,
} from '../tools/lib/live-update-guard.mjs';
import {
  validateLedgerTransition,
  dueMonthFromNow,
  ledgerMonthStatus,
  LEDGERS,
  recordKey,
  newStatus,
  confirmFirstRun,
  OUTLIER_MONTHLY_PCT,
} from '../tools/record_shadow_month.mjs';
import { loadCalendar } from '../tools/lib/month-end.mjs';
import { accountIsSession, testCalendar } from './market-calendar-fixture.mjs';

const REPO = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

/* ------------------------------------------------------------------ *
 * 임시 저장소 사본 — 실제 원장·데이터는 절대 건드리지 않는다.
 * ------------------------------------------------------------------ */
function copyRepoForRecorder() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-rec-'));
  fs.mkdirSync(path.join(tmp, 'tools', 'lib'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
  fs.cpSync(path.join(REPO, 'engine'), path.join(tmp, 'engine'), { recursive: true });
  fs.copyFileSync(path.join(REPO, 'package.json'), path.join(tmp, 'package.json'));
  for (const f of ['r36_shadow_log.mjs', 'r39_kr_c1_shadow_log.mjs', 'record_shadow_month.mjs']) {
    fs.copyFileSync(path.join(REPO, 'tools', f), path.join(tmp, 'tools', f));
  }
  /* tools/lib 전체를 복사한다 — 40R에서 월말 판정(month-end.mjs)이 lib 로 들어왔다. */
  fs.cpSync(path.join(REPO, 'tools', 'lib'), path.join(tmp, 'tools', 'lib'), { recursive: true });
  for (const f of ['r39-kr-c1-shadow-baseline.json', 'r36-snapshot-backtest-2026-12-15.json.gz']) {
    fs.copyFileSync(path.join(REPO, 'data', f), path.join(tmp, 'data', f));
  }
  /* 시장 자료·기록 로그·두 원장은 고정본(2026-12-15 스냅숏 · 봉인 전 원장)으로 시작한다. 실제 파일을 복사하면
   * 새해 자료가 들어오거나 원장이 봉인·연장되는 순간 이 시험의 전제가 깨져 자동 수집까지 멈춘다. */
  installFrozenBase(tmp);
  /* 로드맵 90 0단계 — 거래소 달력. 실제 파일을 그대로 쓰고, 테스트가 2027년까지 진행하므로
   * **테스트 전용**으로 XKRX 2027 달력 커버리지만 켜 둔다(휴장일 목록은 비어 있음 — 합성 데이터가
   * 주말만 빼고 만들기 때문에 서로 맞춘다. 실제 달력이 아니다). */
  const cal = testCalendar();
  fs.writeFileSync(path.join(tmp, 'data', 'market-calendars.json'), JSON.stringify(cal, null, 1));
  return tmp;
}

/** P0 증빙 — 임시 저장소의 데이터 해시에 맞춰 만든다(기록기 게이트 통과용, O0 승인 포함). */
function writeP0Evidence(tmp, { o0Approved = true, passed = true } = {}) {
  const dataPath = path.join(tmp, 'data', 'backtest.json');
  const ev = {
    kind: 'roadmap-90-p0-evidence',
    version: 1,
    generatedAt: '2026-12-17T00:00:00.000Z',
    passed,
    codeCommit: null,
    data: { file: 'data/backtest.json', sha256: sha256File(dataPath), builtAt: null },
    tests: [{ file: 'tests/roadmap90-step0.test.js', total: 1, pass: passed ? 1 : 0, fail: passed ? 0 : 1 }],
    o0Approved,
    o0ApprovedBy: 'test',
  };
  fs.writeFileSync(path.join(tmp, 'data', 'roadmap-90-p0-evidence.json'), JSON.stringify(ev, null, 1));
  return ev;
}

const AUTH_ENV = {
  GITHUB_WORKFLOW: 'update-data',
  GITHUB_EVENT_NAME: 'schedule',
  GITHUB_SHA: 'abcdef1234567',
  GITHUB_ACTOR: 'github-actions[bot]',
  GITHUB_RUN_ID: '100',
  GITHUB_RUN_ATTEMPT: '1',
  GITHUB_REPOSITORY: 'hyun920616/macro-cycle-etf',
  GITHUB_SERVER_URL: 'https://github.com',
};

function makeFutureBT(months = 1, mutate = null, builtAt = '2027-03-01T22:30:00.000Z') {
  const BT = frozenBacktest();
  const end = new Date(Date.UTC(2026, 11 + months + 1, 0)); // Dec 2026 + months 의 말일
  for (const [id, acc] of Object.entries(BT.accounts)) {
    const last = new Date(`${acc.dates.at(-1)}T00:00:00Z`);
    let n = 0;
    for (let d = new Date(last.getTime() + 86400000); d <= end; d = new Date(d.getTime() + 86400000)) {
      const dow = d.getUTCDay();
      if (dow === 0 || dow === 6) continue;
      const iso = d.toISOString().slice(0, 10);
      /* 로드맵 90 0단계 — 계좌별 필수 시장의 달력상 휴장일은 만들지 않는다. */
      if (!accountIsSession(id, iso)) continue;
      acc.dates.push(iso);
      n += 1;
      for (const k of acc.keys) {
        const arr = acc.prices[k];
        const prev = arr.at(-1);
        const vol = k === '069500' ? 0.006 : k === '114260' ? 0.0008 : 0.0004;
        const drift = k === '069500' ? 0.0004 : 0.0001;
        const wave = Math.sin(n / 7 + k.length) * vol;
        arr.push(Math.round(prev * (1 + drift + wave) * 100) / 100);
      }
      if (Array.isArray(acc.fx)) acc.fx.push(acc.fx.at(-1));
    }
    acc.end = acc.dates.at(-1);
    for (const iso of acc.dates) {
      const mk = iso.slice(0, 7);
      if (!(mk in BT.macro.seasons)) BT.macro.seasons[mk] = 'summer';
    }
  }
  if (typeof mutate === 'function') mutate(BT);
  BT.meta.builtAt = builtAt;
  return BT;
}

function writeAndAuthorize(tmp, futureBT, env = AUTH_ENV) {
  const origRaw = fs.readFileSync(path.join(tmp, 'data', 'backtest.json'));
  fs.writeFileSync(path.join(tmp, 'data', 'backtest.json'), JSON.stringify(futureBT));
  const res = recordLiveUpdate({ root: tmp, env, beforeFiles: { 'data/backtest.json': origRaw } });
  assert.equal(res.changed, true, '임시 저장소 라이브 갱신 기록');
  return res;
}

function runRecorder(tmp, args = [], env = {}) {
  const r = spawnSync(process.execPath, [path.join(tmp, 'tools', 'record_shadow_month.mjs'), ...args], {
    cwd: tmp,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: 240000,
  });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

/* ------------------------------------------------------------------ *
 * ① 문서 — 동결 문서·운용 상태·잔차 각주·C항 확정
 * ------------------------------------------------------------------ */
test('39R 후속 ① 동결 문서 — 동결 상태·해시·게이트·판정일·사용자 대기·재개 조건·C6 종결 기록', () => {
  const doc = read('docs/r39-freeze.md');
  for (const needle of [
    '전진 검증 대상 · 실전 적용 미승인 · 실전 교체 미승인',
    '검증 개시 전 — 성과 판정 불가',
    '변경 근거 미충족 — 기존 설정 유지',
    '백테스트 탐색 동결 + 승격 판단 유보 + 36R·39R C1 전진 섀도우 실측 축적',
    'ISA에 담긴 S&P 500 유지 vs 50/50 일부 환헤지',
    '사용자 결정 대기',
    '소급 문턱 변경 금지',
    '새 라운드 사전 등록',
    '최소 36개월 관측 경과 후에만',
    '미국 C6 종결 확인 기록 (1회 — 재실행 없음)',
    'r34-consensus.md',
    'docs/r33-p0-report.md',
    '9c414cd',
    '94af0c7',
    '4ab495b',
    '재실행·재검증하지 않고',
    '25869d6',
    '2ba3aa97b6a1c930b2e3d73d2fabe8aea8278632f4a39231251b6e8265582093',
    '190c2a34cd544578cfcc654880e53bfa1dc25ec4752b6dbdbba92d331f97ed21',
  ]) assert.ok(doc.includes(needle), `동결 문서 누락: ${needle}`);
});

test('39R 후속 ② 문서 — 잔차 보수차 부호 병기·산식 각주·ChatGPT 철회 기록(D항)', () => {
  const fx = read('docs/r39-fx-report.md');
  for (const needle of [
    '보수차 −0.063%p',
    'H 상품 보수가 더 높음',
    'measured − (modeledCarry − 보수차)',
    '−2.70 − (−1.45 − 0.063)',
    '−1.187',
    '−1.18%p/년',
    'ChatGPT',
    '−1.25%p',
    '철회',
    '변경 근거 미충족 — 기존 설정 유지',
  ]) assert.ok(fx.includes(needle), `FX 리포트 누락: ${needle}`);
  /* 숫자가 실제 데이터와 맞는다(−1.187 반올림 = −1.18). */
  const data = JSON.parse(read('data/r39-fx.json'));
  assert.ok(Math.abs(data.modelCheck.residualPctPerYear - -1.18) < 1e-9);
  assert.ok(Math.abs(data.modelCheck.measuredGapPctPerYear - -2.7) < 1e-9);
  assert.ok(Math.abs(data.modelCheck.modeledCarryPctPerYear - -1.45) < 1e-9);
  assert.ok(Math.abs(data.modelCheck.feeGapPctPerYear - 0.063) < 1e-9);
  const calc = data.modelCheck.measuredGapPctPerYear - (data.modelCheck.modeledCarryPctPerYear - data.modelCheck.feeGapPctPerYear);
  assert.ok(Math.abs(calc - -1.187) < 1e-9);
  assert.ok(Math.abs(data.modelCheck.residualPctPerYear - -1.18) < 0.011);
});

test('39R 후속 ③ 문서 — 38R 리포트·사전 등록의 운용 상태 병기와 E항 절차', () => {
  const r38 = read('docs/r38-kr-report.md');
  const pre = read('docs/r39-kr-c1-preregistration.md');
  assert.ok(r38.includes('전진 검증 대상 · 실전 적용 미승인 · 실전 교체 미승인'));
  assert.ok(r38.includes('검증 개시 전 — 성과 판정 불가'));
  /* 사전 등록 등급표 문구는 그대로 보존 */
  assert.ok(r38.includes('승격 후보(위험 한도 충족)'));
  for (const needle of [
    '안전성 점검', '미검증(우측 검열)', '승격 요건 미충족', '소급 표기하지 않고',
    '관측 기간 연장으로 문턱을 우회하지 않으며', '진단 부록',
    '객관적 발동 조건', '결정자', '결정 일시', '근거', '소급 금지', '오판 금지',
  ]) assert.ok(pre.includes(needle), `사전 등록 E항 누락: ${needle}`);
  /* 뮤즈 1 W1 철회 기록 */
  assert.ok(pre.includes("뮤즈 1의 'W1 기준 미명시' 지적"));
});

/* ------------------------------------------------------------------ *
 * ② 라이브 갱신 가드 (순수)
 * ------------------------------------------------------------------ */
function miniRepoSkeleton(tmp) {
  fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
  const orig = JSON.stringify({ meta: { builtAt: '2026-12-16T10:36:50.484Z' }, v: 1 });
  fs.writeFileSync(path.join(tmp, 'data', 'backtest.json'), orig);
  const fx = JSON.parse(read('data/r38-kr-locked-fixture.json'));
  const recorded = { sha256: sha256(orig), builtAt: '2026-12-16T10:36:50.484Z' };
  const log = { ...JSON.parse(read('data/live-update-log.json')), baseline: { file: 'data/backtest.json', sha256: recorded.sha256, builtAt: recorded.builtAt, note: '테스트용 기준선' }, entries: [] };
  fs.writeFileSync(path.join(tmp, 'data', 'live-update-log.json'), JSON.stringify(log, null, 1));
  return { orig, recorded, realRecorded: fx.sourceSnapshot };
}

test('39R 후속 ④ 라이브 가드 — 지정 워크플로(schedule·workflow_dispatch)만 갱신 허용, diff 로그 기록', () => {
  for (const event of ['schedule', 'workflow_dispatch']) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'live-guard-'));
    const { orig, recorded } = miniRepoSkeleton(tmp);
    const next = JSON.stringify({ meta: { builtAt: '2026-12-17T10:40:00.000Z' }, v: 2 });
    fs.writeFileSync(path.join(tmp, 'data', 'backtest.json'), next);
    const res = recordLiveUpdate({
      root: tmp,
      env: { ...AUTH_ENV, GITHUB_EVENT_NAME: event, GITHUB_ACTOR: 'hyun920616', GITHUB_SHA: 'a1b2c3d4e5f6', GITHUB_RUN_ID: '55' },
      beforeFiles: { 'data/backtest.json': orig },
    });
    assert.equal(res.changed, true);
    const e = res.entry;
    assert.equal(e.seq, 0);
    assert.equal(e.workflow, 'update-data');
    assert.equal(e.event, event);
    assert.equal(e.actor, 'hyun920616');
    assert.equal(e.commit, 'a1b2c3d4e5f6');
    assert.equal(e.builtAtBefore, '2026-12-16T10:36:50.484Z');
    assert.equal(e.builtAtAfter, '2026-12-17T10:40:00.000Z');
    assert.ok(e.executor.includes('update-data'));
    assert.ok(e.executor.includes('github-actions[bot]'));
    assert.deepEqual(e.changed, ['data/backtest.json']);
    const f = e.files.find((x) => x.file === 'data/backtest.json');
    assert.equal(f.sha256Before, recorded.sha256);
    assert.equal(f.sha256After, sha256(next));
    const log = JSON.parse(fs.readFileSync(path.join(tmp, LIVE_LOG_REL), 'utf8'));
    assert.equal(validateLiveLog(log).ok, true);
    /* 기록된 갱신이면 라이브 스냅숏 검증 통과 */
    const live = checkLiveSnapshot(tmp, recorded);
    assert.equal(live.ok, true, live.errors.join(' / '));
    assert.equal(live.mode, 'authorized_live_update');
  }
});

test('39R 후속 ⑤ 라이브 가드 — 지정 밖 워크플로·이벤트 거부, 기록 없는 라이브 변경 거부', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'live-guard-'));
  const { orig, recorded } = miniRepoSkeleton(tmp);
  const next = JSON.stringify({ meta: { builtAt: '2026-12-17T10:40:00.000Z' }, v: 2 });
  fs.writeFileSync(path.join(tmp, 'data', 'backtest.json'), next);
  for (const env of [
    { ...AUTH_ENV, GITHUB_WORKFLOW: 'some-other-workflow' },
    { ...AUTH_ENV, GITHUB_WORKFLOW: undefined },
    { ...AUTH_ENV, GITHUB_EVENT_NAME: 'pull_request' },
    { ...AUTH_ENV, GITHUB_EVENT_NAME: undefined },
    { ...AUTH_ENV, GITHUB_SHA: undefined },
  ]) {
    assert.throws(
      () => recordLiveUpdate({ root: tmp, env, beforeFiles: { 'data/backtest.json': orig } }),
      UnauthorizedLiveUpdateError,
    );
  }
  /* 로그는 비어 있고, 기록 없는 라이브 변경은 거부된다. */
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, LIVE_LOG_REL), 'utf8')).entries.length, 0);
  const live = checkLiveSnapshot(tmp, recorded);
  assert.equal(live.ok, false);
  assert.equal(live.mode, 'unauthorized');
  assert.ok(live.errors.some((x) => /지정 워크플로|승인된 라이브 갱신 기록이 없다/.test(x)));
});

test('39R 후속 ⑥ 라이브 가드 — builtAt 단조 증가 위반 거부 · 변경 없음 멱등 · 변조 로그 거부', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'live-guard-'));
  const { orig, recorded } = miniRepoSkeleton(tmp);
  const good = JSON.stringify({ meta: { builtAt: '2026-12-17T10:40:00.000Z' }, v: 2 });
  fs.writeFileSync(path.join(tmp, 'data', 'backtest.json'), good);
  const r1 = recordLiveUpdate({ root: tmp, env: AUTH_ENV, beforeFiles: { 'data/backtest.json': orig } });
  assert.equal(r1.entry.seq, 0);
  /* 변경 없음 — 같은 내용이면 아무것도 쓰지 않는다(멱등). */
  const logBefore = fs.readFileSync(path.join(tmp, LIVE_LOG_REL), 'utf8');
  const noop = recordLiveUpdate({ root: tmp, env: AUTH_ENV, beforeFiles: { 'data/backtest.json': good } });
  assert.equal(noop.changed, false);
  assert.equal(fs.readFileSync(path.join(tmp, LIVE_LOG_REL), 'utf8'), logBefore);
  /* builtAt 이 같거나 이전이면 거부 — 앞 항목을 건드리지 않는다. */
  for (const badBuiltAt of ['2026-12-17T10:40:00.000Z', '2026-12-17T10:39:59.000Z']) {
    const bad = JSON.stringify({ meta: { builtAt: badBuiltAt }, v: 3 });
    fs.writeFileSync(path.join(tmp, 'data', 'backtest.json'), bad);
    assert.throws(() => recordLiveUpdate({ root: tmp, env: AUTH_ENV, beforeFiles: { 'data/backtest.json': good } }), /builtAt 단조 증가 위반/);
  }
  /* 정상 증가는 이어서 통과 */
  const next = JSON.stringify({ meta: { builtAt: '2026-12-18T10:40:00.000Z' }, v: 4 });
  fs.writeFileSync(path.join(tmp, 'data', 'backtest.json'), next);
  const r2 = recordLiveUpdate({ root: tmp, env: AUTH_ENV, beforeFiles: { 'data/backtest.json': good } });
  assert.equal(r2.entry.seq, 1);
  assert.equal(r2.entry.builtAtBefore, '2026-12-17T10:40:00.000Z');
  /* 로그 변조(워크플로 이름을 바꿈) → 검증 실패로 라이브 스냅숏 거부 */
  const log = JSON.parse(fs.readFileSync(path.join(tmp, LIVE_LOG_REL), 'utf8'));
  log.entries[0].workflow = 'local-manual';
  fs.writeFileSync(path.join(tmp, LIVE_LOG_REL), JSON.stringify(log));
  assert.equal(validateLiveLog(log).ok, false);
  const live = checkLiveSnapshot(tmp, recorded);
  assert.equal(live.ok, false);
  assert.equal(live.mode, 'unauthorized');
  /* 실제 저장소의 라이브 상태도 가드를 통과한다. */
  const realLive = checkLiveSnapshot(REPO, JSON.parse(read('data/r38-kr-locked-fixture.json')).sourceSnapshot);
  assert.equal(realLive.ok, true, realLive.errors.join(' / '));
});

/* ------------------------------------------------------------------ *
 * ③ 월간 기록기 순수 검증
 * ------------------------------------------------------------------ */
const baseLog = () => ({
  observations: [],
  anchor: null,
  observationCount: 0,
});
const obs39 = (date, uv = 1.02, observation = 0) => ({ observation, date, month: date.slice(0, 7), c1: { unitValueLast: uv, mdd: -5.0 } });

test('39R 후속 ⑦ 기록기 순수 검증 — 앵커 불변·중복 월·기존 관측 불변·이상치·미래 월', () => {
  /* 정상: 첫 관측 = 앵커 생성(2026-12) */
  const ok = validateLedgerTransition({
    ledgerId: '38R-kr-c1-shadow',
    before: baseLog(),
    after: { observations: [obs39('2026-12-31', 1.01, 0)], anchor: { date: '2026-12-31' }, observationCount: 0 },
    dueMonth: '2026-12',
  });
  assert.equal(ok.ok, true, ok.errors.join(' / '));
  assert.equal(ok.info.anchorCreated, '2026-12-31');
  assert.equal(ok.info.newRecords.length, 1);

  /* 앵커 변경·삭제·잘못된 월 앵커 */
  const beforeA = { observations: [obs39('2026-12-31', 1.01, 0)], anchor: { date: '2026-12-31' }, observationCount: 0 };
  const anchorChange = validateLedgerTransition({
    ledgerId: '38R-kr-c1-shadow', before: beforeA,
    after: { ...beforeA, observations: [...beforeA.observations, obs39('2027-01-29', 1.02, 1)], anchor: { date: '2027-01-29' } },
    dueMonth: '2027-01',
  });
  assert.equal(anchorChange.ok, false);
  assert.ok(anchorChange.errors.some((e) => e.includes('앵커 변경 감지')));
  const anchorDeleted = validateLedgerTransition({ ledgerId: '38R-kr-c1-shadow', before: beforeA, after: { ...beforeA, anchor: null } });
  assert.equal(anchorDeleted.ok, false);
  const badAnchor = validateLedgerTransition({ ledgerId: '38R-kr-c1-shadow', before: baseLog(), after: { observations: [obs39('2027-01-29', 1.01, 0)], anchor: { date: '2027-01-29' } } });
  assert.equal(badAnchor.ok, false);
  assert.ok(badAnchor.errors.some((e) => e.includes('2026-12')), badAnchor.errors.join(' / '));

  /* 중복 월 */
  const dup = validateLedgerTransition({
    ledgerId: '38R-kr-c1-shadow', before: baseLog(),
    after: { observations: [obs39('2027-01-29', 1.01, 0), obs39('2027-01-30', 1.02, 1)], anchor: null },
    dueMonth: '2027-01',
  });
  assert.equal(dup.ok, false);
  assert.ok(dup.errors.some((e) => e.includes('중복 관측 월')));
  /* 기존 관측 변조·삭제 */
  const mutated = validateLedgerTransition({
    ledgerId: '38R-kr-c1-shadow', before: beforeA,
    after: { ...beforeA, observations: [{ ...beforeA.observations[0], c1: { unitValueLast: 9.99, mdd: -1 } }] },
  });
  assert.equal(mutated.ok, false);
  assert.ok(mutated.errors.some((e) => e.includes('기존 관측 변조')));
  const deleted = validateLedgerTransition({ ledgerId: '38R-kr-c1-shadow', before: beforeA, after: { ...beforeA, observations: [] } });
  assert.equal(deleted.ok, false);
  assert.ok(deleted.errors.some((e) => e.includes('기존 관측 삭제')));

  /* 이상치(월 +60% 초과) · 미래 월 */
  const outlier = validateLedgerTransition({
    ledgerId: '38R-kr-c1-shadow', before: beforeA,
    after: { ...beforeA, observations: [...beforeA.observations, obs39('2027-01-29', 1.01 * 1.8, 1)] },
    dueMonth: '2027-02',
  });
  assert.equal(outlier.ok, false);
  assert.ok(outlier.errors.some((e) => e.includes('이상치 차단')));
  assert.equal(OUTLIER_MONTHLY_PCT, 60);
  const future = validateLedgerTransition({
    ledgerId: '38R-kr-c1-shadow', before: beforeA,
    after: { ...beforeA, observations: [...beforeA.observations, obs39('2027-03-31', 1.02, 1)] },
    dueMonth: '2027-01',
  });
  assert.equal(future.ok, false);
  assert.ok(future.errors.some((e) => e.includes('미래 월 관측 차단')));

  /* 결측 보류(held)는 관측 기록으로 세지 않는다 */
  const held = validateLedgerTransition({
    ledgerId: '38R-kr-c1-shadow', before: beforeA,
    after: { ...beforeA, observations: [...beforeA.observations, { observation: 1, date: '2027-01-29', month: '2027-01', held: true, reason: '결측 — 관측 보류' }] },
    dueMonth: '2027-01',
  });
  assert.equal(held.ok, true);
  assert.equal(held.info.newRecords.length, 0);
  assert.equal(held.info.held.length, 1);

  /* 36R — 두 계좌 두 밴드 단위가치 이상치 차단 */
  const row36 = (date, uv = 1.0) => ({
    observation: 0, date, month: date.slice(0, 7),
    accounts: {
      'us-direct': { band1: { unitValueLast: uv }, band5: { unitValueLast: uv } },
      'us-isa': { band1: { unitValueLast: uv }, band5: { unitValueLast: uv } },
    },
  });
  const ok36 = validateLedgerTransition({ ledgerId: 'r36-shadow-log', before: baseLog(), after: { observations: [row36('2026-12-31', 1.02)], anchor: { date: '2026-12-31' } }, dueMonth: '2026-12' });
  assert.equal(ok36.ok, true, ok36.errors.join(' / '));
  const bad36row = row36('2026-12-31', 1.02);
  bad36row.accounts['us-isa'].band5.unitValueLast = 2.0;
  const bad36 = validateLedgerTransition({ ledgerId: 'r36-shadow-log', before: baseLog(), after: { observations: [bad36row], anchor: null }, dueMonth: '2026-12' });
  assert.equal(bad36.ok, false);
  assert.ok(bad36.errors.some((e) => e.includes('us-isa:band5')));
});

test('39R 후속 ⑧ 기록기 — 기준월(KST)·데이터 신선도 구분(스케줄 장애 vs 정상)', () => {
  assert.equal(dueMonthFromNow(new Date('2027-01-01T00:00:00Z')), '2026-12'); // KST 2027-01-01 09:00
  assert.equal(dueMonthFromNow(new Date('2026-12-31T16:00:00Z')), '2026-12'); // KST 2027-01-01 01:00
  assert.equal(dueMonthFromNow(new Date('2027-03-02T03:00:00Z')), '2027-02');
  /* 2026-12-27(A1) — 라이브 data/backtest.json 대신 고정 사본(사전 등록 스냅숏 2026-12-15)으로 '데이터가 낡은' 상태를 만든다.
   *  라이브 데이터가 실제로 2027-01 을 넘어가면 "2026-12-16 까지" 전제가 깨지므로 고정본을 쓴다. */
  const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(REPO, 'data', 'r36-snapshot-backtest-2026-12-15.json.gz'))).toString('utf8'));
  /* 로드맵 90 0단계 — 공통 신선도 함수(`dataFreshnessForDue`, kospi-isa ?? us-direct)를 없앴다.
   *  원장별·계좌별 필수 시장으로만 판정한다. */
  const cal = testCalendar();
  const stale = ledgerMonthStatus({ data, ledger: LEDGERS['36r'], dueMonth: '2027-01', calendar: cal });
  assert.equal(stale.fresh, false, '데이터가 2026-12-16 까지면 2027-01 은 완료가 아니다');
  assert.match(stale.reason, /달력|대기|관측/);
  /* 계좌별 분리 — 36R 최신성 판단에 국내 계좌 날짜가 쓰이지 않는다(F5 회귀). */
  const mixed = makeFutureBT(1);
  /* 미국 두 계좌만 12/30 에서 끊는다(12/31 종가 미도착). 국내는 12/30 이 달력의 마지막 세션. */
  for (const a of ['us-direct', 'us-isa']) {
    const acc = mixed.accounts[a];
    const keep = acc.dates.filter((d) => d <= '2026-12-30');
    const cut = acc.dates.length - keep.length;
    acc.dates = keep;
    if (cut > 0) for (const k of acc.keys) acc.prices[k] = acc.prices[k].slice(0, keep.length);
    acc.end = keep.at(-1);
  }
  const usStale = ledgerMonthStatus({ data: mixed, ledger: LEDGERS['36r'], dueMonth: '2026-12', calendar: cal });
  assert.equal(usStale.fresh, false, '국내 계좌가 1월까지 있어도 36R(미국) 12월은 12/31 종가가 필요하다');
  const krReady = ledgerMonthStatus({ data: mixed, ledger: LEDGERS['39r'], dueMonth: '2026-12', calendar: cal });
  assert.equal(krReady.fresh, true, '국내 C1 은 국내 달력(12/30)으로 따로 판정한다');
  assert.deepEqual(krReady.observation.date, '2026-12-30');
  /* 미래 데이터(2027-02까지)로 due 2027-01 → 신선(1월 완료 확인 가능) */
  const future = makeFutureBT(2);
  assert.equal(ledgerMonthStatus({ data: future, ledger: LEDGERS['36r'], dueMonth: '2027-01', calendar: cal }).fresh, true);
  assert.equal(ledgerMonthStatus({ data: future, ledger: LEDGERS['36r'], dueMonth: '2027-03', calendar: cal }).fresh, false);
  assert.equal(recordKey('r36-shadow-log', '2027-01'), 'r36-shadow-log/2027-01');
  /* 새 상태 기본값 — 최초 1회 사람 확인 전 */
  const s = newStatus('r36-shadow-log');
  assert.equal(s.firstRunReview.required, true);
  assert.equal(s.firstRunReview.confirmed, false);
});

/* ------------------------------------------------------------------ *
 * ④ 월간 기록기 통합 (임시 저장소 사본)
 * ------------------------------------------------------------------ */
test('39R 후속 ⑨ 기록기 통합 — 36R·39R 분리 원장에 관측 기록 · pending→validated→final · 최초 1회 확인 로그', () => {
  const tmp = copyRepoForRecorder();
  try {
    const future = makeFutureBT(1); // 2027-01 데이터까지 → 2026-12 완료
    writeAndAuthorize(tmp, future);
    writeP0Evidence(tmp);
    const env = { GITHUB_WORKFLOW: 'update-data', GITHUB_EVENT_NAME: 'schedule', GITHUB_ACTOR: 'github-actions[bot]', GITHUB_SHA: 'abcdef1234567', GITHUB_RUN_ID: '100' };
    const r = runRecorder(tmp, ['--now=2027-01-29T08:00:00Z', '--due=2026-12', '--only=all'], env);
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    for (const [f, ledgerId] of [['shadow-month-status-36r.json', 'r36-shadow-log'], ['shadow-month-status-39r.json', '38R-kr-c1-shadow']]) {
      const st = JSON.parse(fs.readFileSync(path.join(tmp, 'data', f), 'utf8'));
      assert.equal(st.ledgerId, ledgerId);
      assert.equal(st.status, 'final');
      /* 로드맵 90 0단계 — 계좌별 필수 시장 달력 기준: 36R(XNYS) 12/31, 39R C1(XKRX) 12/30. */
      assert.equal(st.anchor, ledgerId === 'r36-shadow-log' ? '2026-12-31' : '2026-12-30');
      assert.ok(st.records.some((rec) => rec.key === `${ledgerId}/2026-12` && rec.status === 'final'));
      const states = st.stateHistory.map((h) => h.state);
      assert.ok(states.includes('pending'), 'pending 상태 기록');
      assert.ok(states.includes('validated'), 'validated 상태 기록');
      assert.ok(states.indexOf('validated') < states.lastIndexOf('final'), 'validated → final 순서');
      assert.equal(st.firstRunReview.required, true);
      assert.equal(st.firstRunReview.confirmed, false);
    }
    const log36 = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'r36-shadow-log.json'), 'utf8'));
    const log39 = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json'), 'utf8'));
    assert.deepEqual(log36.observations.map((o) => o.date), ['2026-12-31']);
    assert.deepEqual(log39.observations.map((o) => o.date), ['2026-12-30']);
    assert.equal(log36.anchor.date, '2026-12-31');
    assert.equal(log39.anchor.date, '2026-12-30');
    assert.match(log36.calendar.version, /^2027\.1/, '원장에 달력 버전을 남긴다');
    assert.match(log39.calendar.version, /^2027\.1/);
    assert.ok(log39.status.includes('전진 검증 대상 · 실전 적용 미승인 · 실전 교체 미승인'));
    /* 원장별 실행 로그 — 첫 실행(firstRun)은 사람 확인 대기로 남는다 */
    const runs36 = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'shadow-month-runs-36r.json'), 'utf8'));
    const runs39 = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'shadow-month-runs-39r.json'), 'utf8'));
    assert.equal(runs36.runs.at(-1).firstRun, true);
    assert.equal(runs39.runs.at(-1).firstRun, true);
    assert.equal(runs36.runs.at(-1).scheduleStatus, 'ok');
    /* 최초 1회 사람 확인 로그(강제 승인 아님 — 기록만) */
    const c = runRecorder(tmp, ['--confirm-first-run', '--by=tester', '--now=2027-01-29T09:00:00Z'], env);
    assert.equal(c.status, 0, `${c.stdout}\n${c.stderr}`);
    const st39 = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'shadow-month-status-39r.json'), 'utf8'));
    assert.equal(st39.firstRunReview.confirmed, true);
    assert.equal(st39.firstRunReview.confirmedBy, 'tester');
    /* 잠금 파일은 남지 않는다 */
    assert.equal(fs.existsSync(path.join(tmp, 'data', '.shadow-month.lock')), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('39R 후속 ⑩ 기록기 통합 — 멱등 재실행(원장 해시 불변·중복 없음) · 동시 실행 잠금', () => {
  const tmp = copyRepoForRecorder();
  try {
    writeAndAuthorize(tmp, makeFutureBT(1));
    writeP0Evidence(tmp);
    const env = { GITHUB_WORKFLOW: 'update-data', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_ACTOR: 'hyun920616', GITHUB_SHA: 'abcdef1234567', GITHUB_RUN_ID: '101' };
    const args = ['--now=2027-01-29T08:00:00Z', '--due=2026-12', '--only=39r'];
    const r1 = runRecorder(tmp, args, env);
    assert.equal(r1.status, 0, `${r1.stdout}\n${r1.stderr}`);
    const h1 = sha256File(path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json'));
    const s1 = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'shadow-month-status-39r.json'), 'utf8'));
    /* 두 번째 실행 — 멱등: 원장 해시·기록 수 변하지 않음 */
    const r2 = runRecorder(tmp, args, env);
    assert.equal(r2.status, 0, `${r2.stdout}\n${r2.stderr}`);
    assert.match(r2.stdout, /noop/);
    const h2 = sha256File(path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json'));
    const s2 = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'shadow-month-status-39r.json'), 'utf8'));
    assert.equal(h2, h1, '멱등 재실행이 원장을 바꾸면 안 된다');
    assert.equal(s2.records.length, s1.records.length);
    assert.equal(s2.records.filter((x) => x.key === '38R-kr-c1-shadow/2026-12').length, 1);
    /* 동시 실행 잠금 — 잠금 파일이 있으면 아무것도 쓰지 않고 exit 4 */
    fs.writeFileSync(path.join(tmp, 'data', '.shadow-month.lock'), JSON.stringify({ pid: 999, at: 'now' }));
    const r3 = runRecorder(tmp, ['--now=2027-02-28T08:00:00Z', '--due=2027-01', '--only=39r'], env);
    assert.equal(r3.status, 4, `${r3.stdout}\n${r3.stderr}`);
    assert.equal(sha256File(path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json')), h1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('39R 후속 ⑪ 기록기 통합 — 스케줄 장애(데이터 미갱신)는 source_not_refreshed(exit 3), 원장 불변·운용 불가능 아님', () => {
  const tmp = copyRepoForRecorder();
  try {
    /* 2026-12-27(A1) — 라이브 데이터에 기대지 않고, 동결 스냅숏(2026-12-15까지)을 합법적 라이브 갱신으로 넣어
     *  '2026-12 데이터가 아직 완료되지 않은' 상황을 고정적으로 만든다(예전에는 라이브 data/backtest.json 이
     *  2026-12-16 까지인 것에 의존했다 — 라이브가 자라면 깨지는 시험). */
    const snapBT = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(tmp, 'data', 'r36-snapshot-backtest-2026-12-15.json.gz'))).toString('utf8'));
    snapBT.meta.builtAt = '2027-03-01T22:30:00.000Z';
    writeAndAuthorize(tmp, snapBT);
    const before36 = sha256File(path.join(tmp, 'data', 'r36-shadow-log.json'));
    const before39 = sha256File(path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json'));
    writeP0Evidence(tmp);
    const r = runRecorder(tmp, ['--now=2027-03-02T00:00:00Z', '--due=2026-12', '--only=all'], { GITHUB_WORKFLOW: 'update-data', GITHUB_EVENT_NAME: 'schedule', GITHUB_SHA: 'abcdef1234567' });
    assert.equal(r.status, 3, `${r.stdout}\n${r.stderr}`);
    assert.equal(sha256File(path.join(tmp, 'data', 'r36-shadow-log.json')), before36);
    assert.equal(sha256File(path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json')), before39);
    const st = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'shadow-month-status-39r.json'), 'utf8'));
    assert.ok(st.stateHistory.some((h) => h.event === 'source_not_refreshed'));
    /* 운용 불가능으로 판정하지 않는다 — 원장의 earlyStop·final 은 비어 있다 */
    const log39 = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json'), 'utf8'));
    assert.equal(log39.earlyStop, null);
    assert.equal(log39.final, null);
    const runLog = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'shadow-month-runs-39r.json'), 'utf8'));
    assert.equal(runLog.runs.at(-1).scheduleStatus, 'source_not_refreshed');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('39R 후속 ⑫ 기록기 통합 — 이상치 차단(원장 원복·exit 2) · 결측 보류(held, 보간 없음)', () => {
  /* 이상치 — 다음 미기록 월(2027-01)의 069500 가격을 2.8배로 띄운다(월 단위가치 변동 +60% 초과).
   *  2026-12-27(P0-A2) — 봉인 뒤에는 2026-12 이 이미 기록돼 있어(복사된 라이브 원장) 2026-12 에 넣으면
   *  '새 관측 0건' 으로 조용히 끝난다. 그래서 다음 미기록 월(2027-01)로 대상을 옮긴다. */
  const tmp = copyRepoForRecorder();
  try {
    const future = makeFutureBT(2, (bt) => {
      const acc = bt.accounts['kospi-isa'];
      /* 2027-01 첫 거래일부터 가격을 2.8배로 계단식 상승 → 2027-01 월 단위가치 변동 +60% 초과 */
      const idx = acc.dates.findIndex((d) => d >= '2027-01-04');
      assert.ok(idx > 0);
      for (let i = idx; i < acc.dates.length; i += 1) acc.prices['069500'][i] = Math.round(acc.prices['069500'][i] * 2.8 * 100) / 100;
    });
    writeAndAuthorize(tmp, future);
    writeP0Evidence(tmp);
    const before = sha256File(path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json'));
    const r = runRecorder(tmp, ['--now=2027-02-05T08:00:00Z', '--due=2027-01', '--only=39r'], { GITHUB_WORKFLOW: 'update-data', GITHUB_EVENT_NAME: 'schedule', GITHUB_SHA: 'abcdef1234567' });
    assert.equal(r.status, 2, `${r.stdout}\n${r.stderr}`);
    assert.equal(sha256File(path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json')), before, '차단 시 원장은 원복돼야 한다');
    const st = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'shadow-month-status-39r.json'), 'utf8'));
    assert.equal(st.status, 'blocked');
    assert.ok(st.stateHistory.some((h) => (h.errors || []).some((e) => e.includes('이상치 차단'))));
    const runLog = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'shadow-month-runs-39r.json'), 'utf8'));
    assert.equal(runLog.runs.at(-1).status, 'blocked');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  /* 결측 보류 — 2027-01 중 069500 하루 null → 그 달은 held 이력(확정 아님), O0만 기록
     40R B-1 ④: 보류는 확정(observations)과 분리한 heldAttempts 에 남기고,
     같은 값이 복구되면 그 달을 **한 번** 확정하며 다시 돌려도 추가 확정이 없다. */
  const tmp2 = copyRepoForRecorder();
  try {
    const future = makeFutureBT(2, (bt) => {
      const acc = bt.accounts['kospi-isa'];
      const i = acc.dates.indexOf('2027-01-15');
      assert.ok(i > 0);
      acc.prices['069500'][i] = null;
    });
    writeAndAuthorize(tmp2, future);
    writeP0Evidence(tmp2);
    const r = runRecorder(tmp2, ['--now=2027-02-18T08:00:00Z', '--due=2027-01', '--only=39r'], { GITHUB_WORKFLOW: 'update-data', GITHUB_EVENT_NAME: 'schedule', GITHUB_SHA: 'abcdef1234567' });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    let log39 = JSON.parse(fs.readFileSync(path.join(tmp2, 'data', 'r39-kr-c1-shadow-log.json'), 'utf8'));
    assert.ok(!log39.observations.some((o) => o.month === '2027-01'), '결측 월은 확정 관측으로 세지 않는다');
    assert.ok((log39.heldAttempts || []).some((h) => h.month === '2027-01' && h.observation === 1), '보류는 별도 이력(heldAttempts)에 남는다');
    assert.ok(!log39.ledger.some((e) => e.month === '2027-01'), '결측 월은 원장 관측으로 기록하지 않는다(보간·대체 없음)');
    assert.ok(log39.observations.some((o) => o.month === '2026-12' && !o.held), '완료된 2026-12 는 기록');
    const st = JSON.parse(fs.readFileSync(path.join(tmp2, 'data', 'shadow-month-status-39r.json'), 'utf8'));
    assert.equal(st.status, 'final');
    assert.ok(!st.records.some((rec) => rec.key === '38R-kr-c1-shadow/2027-01'), 'held 월은 관측 기록 키를 만들지 않는다');
    const runLog = JSON.parse(fs.readFileSync(path.join(tmp2, 'data', 'shadow-month-runs-39r.json'), 'utf8'));
    assert.equal(runLog.runs.at(-1).scheduleStatus, 'source_missing_held');

    /* 복구 — 같은 날짜 값을 채워 다시 돌리면 그 달이 한 번 확정된다 */
    const fixed = makeFutureBT(2, null, '2027-03-02T22:30:00.000Z');
    const beforeRaw = fs.readFileSync(path.join(tmp2, 'data', 'backtest.json'));
    fs.writeFileSync(path.join(tmp2, 'data', 'backtest.json'), JSON.stringify(fixed));
    const rec = recordLiveUpdate({ root: tmp2, env: AUTH_ENV, beforeFiles: { 'data/backtest.json': beforeRaw } });
    assert.ok(rec, '복구 데이터 라이브 갱신 기록');
    writeP0Evidence(tmp2);
    const r2 = runRecorder(tmp2, ['--now=2027-02-19T08:00:00Z', '--due=2027-01', '--only=39r'], { GITHUB_WORKFLOW: 'update-data', GITHUB_EVENT_NAME: 'schedule', GITHUB_SHA: 'abcdef1234567' });
    assert.equal(r2.status, 0, `${r2.stdout}\n${r2.stderr}`);
    log39 = JSON.parse(fs.readFileSync(path.join(tmp2, 'data', 'r39-kr-c1-shadow-log.json'), 'utf8'));
    const janRows = log39.observations.filter((o) => o.month === '2027-01');
    assert.equal(janRows.length, 1, '복구 후 그 달 확정 1건');
    assert.ok(!janRows[0].held);
    assert.equal(log39.ledger.filter((e) => e.month === '2027-01').length, 1);
    assert.ok(log39.changeLog.some((c) => c.action === 'observation_held'), '보류 이력은 지우지 않는다(변경 이력 보존)');
    /* 세 번째 실행 — 추가 확정 0건 */
    const r3 = runRecorder(tmp2, ['--now=2027-02-20T08:00:00Z', '--due=2027-01', '--only=39r'], { GITHUB_WORKFLOW: 'update-data', GITHUB_EVENT_NAME: 'schedule', GITHUB_SHA: 'abcdef1234567' });
    assert.equal(r3.status, 0, `${r3.stdout}\n${r3.stderr}`);
    const log39b = JSON.parse(fs.readFileSync(path.join(tmp2, 'data', 'r39-kr-c1-shadow-log.json'), 'utf8'));
    assert.equal(log39b.observations.filter((o) => o.month === '2027-01').length, 1, '추가 확정 0건(멱등)');
    assert.equal(log39b.ledger.filter((e) => e.month === '2027-01').length, 1);
  } finally {
    fs.rmSync(tmp2, { recursive: true, force: true });
  }
});

test('39R 후속 ⑬ 기록기 통합 — 라이브 데이터 미승인(기록 없는 변경)이면 exit 2 · 원장 불변', () => {
  const tmp = copyRepoForRecorder();
  try {
    const future = makeFutureBT(1);
    fs.writeFileSync(path.join(tmp, 'data', 'backtest.json'), JSON.stringify(future)); // 로그 기록 없이 변경
    const before = sha256File(path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json'));
    const r = runRecorder(tmp, ['--now=2027-01-29T08:00:00Z', '--due=2026-12', '--only=39r'], {});
    assert.equal(r.status, 2, `${r.stdout}\n${r.stderr}`);
    assert.equal(sha256File(path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json')), before);
    assert.equal(fs.existsSync(path.join(tmp, 'data', 'shadow-month-status-39r.json')), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('39R 후속 ⑭ 라이브 가드 — git 이력 자동 수집 커밋을 diff 로그로 검증 · 사람 커밋·builtAt 위반 거부 · 워크플로 실행 중 허용', () => {
  const git = (cwd, args) => spawnSync('git', args, { cwd, encoding: 'utf8' });
  const setup = () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-git-'));
    fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
    assert.equal(git(tmp, ['init', '-q']).status, 0);
    const orig = JSON.stringify({ meta: { builtAt: '2026-12-16T10:36:50.484Z' }, v: 1 });
    fs.writeFileSync(path.join(tmp, 'data', 'backtest.json'), orig);
    git(tmp, ['config', 'user.name', 'hyun920616']);
    git(tmp, ['config', 'user.email', 'hyun920616@users.noreply.github.com']);
    assert.equal(git(tmp, ['add', 'data/backtest.json']).status, 0);
    assert.equal(git(tmp, ['commit', '-q', '-m', 'docs: baseline']).status, 0);
    const recorded = { sha256: sha256(orig), builtAt: '2026-12-16T10:36:50.484Z' };
    const botCommit = (content, message) => {
      fs.writeFileSync(path.join(tmp, 'data', 'backtest.json'), content);
      git(tmp, ['config', 'user.name', 'github-actions[bot]']);
      git(tmp, ['config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com']);
      git(tmp, ['add', 'data/backtest.json']);
      assert.equal(git(tmp, ['commit', '-q', '-m', message]).status, 0);
      return git(tmp, ['rev-parse', 'HEAD']).stdout.trim();
    };
    return { tmp, orig, recorded, botCommit };
  };

  /* 1) 지정 봇(schedule/workflow_dispatch 공통) 자동 수집 커밋 → git 이력이 diff 로그 */
  const a = setup();
  try {
    const next = JSON.stringify({ meta: { builtAt: '2026-12-17T10:40:00.000Z' }, v: 2 });
    const sha = a.botCommit(next, 'chore(data): 시장 데이터 자동 수집 2026-12-17T10:40Z');
    const live = checkLiveSnapshot(a.tmp, a.recorded);
    assert.equal(live.ok, true, live.errors.join(' / '));
    assert.equal(live.mode, 'authorized_git_history');
    assert.equal(live.entries.length, 1);
    const e = live.entries[0];
    assert.equal(e.workflow, 'update-data');
    assert.equal(e.event, 'schedule');
    assert.equal(e.commit, sha);
    assert.ok(e.executor.includes('github-actions[bot]'));
    assert.deepEqual(e.changed, ['data/backtest.json']);
    assert.equal(e.files[0].sha256Before, a.recorded.sha256);
    assert.equal(e.files[0].sha256After, sha256(next));
    assert.equal(e.builtAtBefore, '2026-12-16T10:36:50.484Z');
    assert.equal(e.builtAtAfter, '2026-12-17T10:40:00.000Z');

    /* 2) 커밋 전 워크플로 실행 중 — 지정 워크플로 환경에서만 허용 */
    const pending = JSON.stringify({ meta: { builtAt: '2026-12-18T10:40:00.000Z' }, v: 3 });
    fs.writeFileSync(path.join(a.tmp, 'data', 'backtest.json'), pending);
    const envOk = { ...AUTH_ENV, GITHUB_ACTIONS: 'true' };
    const inProg = checkLiveSnapshot(a.tmp, a.recorded, { env: envOk });
    assert.equal(inProg.ok, true, inProg.errors.join(' / '));
    assert.equal(inProg.mode, 'designated_workflow_in_progress');
    for (const badEnv of [
      { ...AUTH_ENV }, // GITHUB_ACTIONS 없음
      { ...envOk, GITHUB_WORKFLOW: 'other-workflow' },
      { ...envOk, GITHUB_EVENT_NAME: 'pull_request' },
    ]) {
      const denied = checkLiveSnapshot(a.tmp, a.recorded, { env: badEnv });
      assert.equal(denied.ok, false);
      assert.equal(denied.mode, 'unauthorized');
    }
    /* 3) 사람 커밋으로 바뀐 라이브 파일은 거부 */
    git(a.tmp, ['config', 'user.name', 'hyun920616']);
    git(a.tmp, ['config', 'user.email', 'hyun920616@users.noreply.github.com']);
    git(a.tmp, ['add', 'data/backtest.json']);
    assert.equal(git(a.tmp, ['commit', '-q', '-m', 'chore(data): 시장 데이터 자동 수집 2026-12-18T10:40Z']).status, 0);
    const human = checkLiveSnapshot(a.tmp, a.recorded);
    assert.equal(human.ok, false);
    assert.equal(human.mode, 'unauthorized');
    assert.ok(human.errors.some((x) => x.includes('지정 워크플로 봇')), human.errors.join(' / '));
  } finally {
    fs.rmSync(a.tmp, { recursive: true, force: true });
  }

  /* 4) 봇 커밋이라도 builtAt 이 단조 증가하지 않으면 거부 */
  const b = setup();
  try {
    const same = JSON.stringify({ meta: { builtAt: '2026-12-16T10:36:50.484Z' }, v: 2 });
    b.botCommit(same, 'chore(data): 시장 데이터 자동 수집 2026-12-17T10:40Z');
    const live = checkLiveSnapshot(b.tmp, b.recorded);
    assert.equal(live.ok, false);
    assert.ok(live.errors.some((x) => x.includes('builtAt 단조 증가 위반')), live.errors.join(' / '));
  } finally {
    fs.rmSync(b.tmp, { recursive: true, force: true });
  }
});
