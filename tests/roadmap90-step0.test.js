/**
 * 로드맵 90 0단계(P0) 필수 테스트 (a)~(h) — 잘못된 O0·데이터·판정 차단.
 *
 * 지시서: `attachments/2026-12-17/macro-cycle-etf-roadmap-90.md-*.txt` 0단계 '필수 테스트'
 *  (a) 12/31 정상 거래일인데 1월 3일 이상 먼저 들어와도 O0 0행
 *  (b) 실제 휴장과 다른 시장의 마감 시차에 따라 정상 O0 1행/경과 0개월/평가 0건
 *  (c) 1월 전체 누락·부분 누락 후 복구 → 1행, 재시도 → 추가 0행
 *  (d) 충돌·동시 접근·중단 복구
 *  (e) MDD 결측, 판정 시 미회복, 위기 없는 최종 심사 각각 합격 불가
 *  (f) 36개월 점검·37개월 기록·60개월 최종
 *  (g) KOSIS 장애/복구 — 근원 CPI 없이 헤드라인 CPI 로 대체하지 않는다
 *  (h) 기존 실전 비중·주문 기준 결과 및 동결 원장 해시 diff 0
 *
 * 이 파일은 **수정 전(v31 14b5498) 실패 → 수정 후 통과**를 함께 남기기 위해 새 API 를
 * 동적 import 로 감싼다(없으면 null 로 두고 단언에서 실패한다).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { runModel } from '../engine/index.js';
import { excelInput } from './helpers.mjs';
import { buildKrRows, buildKrRowsV26, confirmSeasons, classifySides, summarize, CYCLE_PARAMS_V26 } from '../engine/cycle.js';
import * as monthEnd from '../tools/lib/month-end.mjs';
import * as recorder from '../tools/record_shadow_month.mjs';
import { recordLiveUpdate, sha256File } from '../tools/lib/live-update-guard.mjs';
import {
  CRISIS_MDD_PCT,
  CHECKPOINTS,
  r39GateSummary,
  r39DecidePromotion,
  r39TerminalOutcome,
  r39LongestUnderwater,
} from '../tools/r39_kr_c1_shadow_log.mjs';
import { testCalendar } from './market-calendar-fixture.mjs';
import { LEDGER_FILES, LEDGER_BASELINE, BASELINE_HASHES, assertLedgerAppendOnly } from './ledger-append-only.mjs';
import { installFrozenBase } from './frozen-base.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

/* 구버전(v31)에는 없는 API — 있으면 쓰고, 없으면 null(단언에서 실패시킨다). */
const loadCalendar = monthEnd.loadCalendar ?? null;
/* 구버전에는 없는 API — null 로 두고 단언에서 실패시킨다(수정 전/후를 같은 파일로 검증). */
const validateLedgerTransition = recorder.validateLedgerTransition;
const processLedger = recorder.processLedger;
const portfolioStateDigest = recorder.portfolioStateDigest ?? null;
const recordKey = recorder.recordKey;
const tableHash = monthEnd.tableHash ?? null;
const sessionsOfMonth = monthEnd.sessionsOfMonth ?? null;
const resolveAccountsMonthEnds = monthEnd.resolveAccountsMonthEnds ?? null;

const CAL = loadCalendar ? loadCalendar({ root: ROOT }).calendar : null;
const CAL_VERSION = CAL?.version ?? null;

/* ------------------------------------------------------------------ *
 * 합성 데이터 · 임시 저장소 (실제 원장·데이터는 절대 건드리지 않는다)
 * ------------------------------------------------------------------ */

function sessionsBetween(calendar, market, startIso, endIso) {
  const out = [];
  const [sy, sm] = startIso.split('-').map(Number);
  const [ey, em] = endIso.split('-').map(Number);
  let y = sy;
  let m = sm;
  while (y < ey || (y === ey && m <= em)) {
    const mk = `${y}-${String(m).padStart(2, '0')}`;
    let list = sessionsOfMonth ? sessionsOfMonth({ market, monthKey: mk, calendar }) : null;
    if (!list) {
      const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
      list = [];
      for (let d = 1; d <= days; d += 1) {
        const iso = `${mk}-${String(d).padStart(2, '0')}`;
        const wd = new Date(`${iso}T00:00:00Z`).getUTCDay();
        if (wd !== 0 && wd !== 6) list.push(iso);
      }
    }
    for (const d of list) if (d >= startIso && d <= endIso) out.push(d);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

const ACCOUNT_MARKET = { 'us-direct': 'XNYS', 'us-isa': 'XNYS', 'kospi-isa': 'XKRX' };

/** 2026-12-27(A1) — 합성 입력의 고정 기반. 예전에는 라이브 data/backtest.json 을 복제해 쓰다 보니,
 *  라이브에 12/31 종가가 실제로 들어오면 '(a) 12/31 이 아직 없다' 전제가 깨졌다.
 *  이제 사전 등록 시점 동결 스냅숏(2026-12-15, r36-snapshot-backtest-2026-12-15.json.gz)을
 *  고정 기반으로 쓰고 그 뒤 날짜만 합성으로 이어 붙인다(라이브 데이터 변화와 무관). */
const SNAP_FROZEN = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'data', 'r36-snapshot-backtest-2026-12-15.json.gz'))).toString('utf8'));

/** 고정 스냅숏(2026-12-15)을 기준으로 날짜·가격만 endIso 까지 이어 붙인 합성 데이터. */
let btSeq = 0;
function makeBT({ endIso, calendar, base = null, skipDates = [], builtAt = null }) {
  const BT = JSON.parse(JSON.stringify(base ?? SNAP_FROZEN));
  for (const [id, acc] of Object.entries(BT.accounts)) {
    const market = ACCOUNT_MARKET[id];
    /* 라이브 데이터가 이미 endIso 를 지났다면 그 시점으로 자른 뒤 다시 이어 붙인다(테스트가 날짜에 눌러앉지 않게). */
    if (acc.dates.at(-1) > endIso) {
      const keep = acc.dates.filter((d) => d <= endIso).length;
      acc.dates = acc.dates.slice(0, keep);
      for (const k of acc.keys) acc.prices[k] = acc.prices[k].slice(0, keep);
      if (Array.isArray(acc.fx)) acc.fx = acc.fx.slice(0, keep);
    }
    const lastDate = acc.dates.at(-1);
    const add = sessionsBetween(calendar, market, '2026-12-16', endIso).filter((d) => d > lastDate && !skipDates.includes(d));
    let n = 0;
    for (const iso of add) {
      acc.dates.push(iso);
      n += 1;
      for (const k of acc.keys) {
        const arr = acc.prices[k];
        const prev = arr.at(-1);
        const vol = k === '069500' ? 0.006 : k === '114260' ? 0.0008 : 0.0004;
        const drift = k === '069500' ? 0.0004 : 0.0001;
        arr.push(Math.round(prev * (1 + drift + Math.sin(n / 7 + k.length) * vol) * 100) / 100);
      }
      if (Array.isArray(acc.fx)) acc.fx.push(acc.fx.at(-1));
    }
    acc.end = acc.dates.at(-1);
    for (const iso of acc.dates) {
      const mk = iso.slice(0, 7);
      if (!(mk in BT.macro.seasons)) BT.macro.seasons[mk] = 'summer';
    }
  }
  btSeq += 1;
  BT.meta.builtAt = builtAt ?? new Date(Date.UTC(2027, 3, 1, 0, btSeq)).toISOString();
  return BT;
}

function makeTempRepo({ calendar = testCalendar() } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roadmap90-'));
  fs.mkdirSync(path.join(tmp, 'tools', 'lib'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'engine'), path.join(tmp, 'engine'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(tmp, 'package.json'));
  for (const f of ['r36_shadow_log.mjs', 'r39_kr_c1_shadow_log.mjs', 'record_shadow_month.mjs', 'p0_preflight.mjs']) {
    fs.copyFileSync(path.join(ROOT, 'tools', f), path.join(tmp, 'tools', f));
  }
  fs.cpSync(path.join(ROOT, 'tools', 'lib'), path.join(tmp, 'tools', 'lib'), { recursive: true });
  for (const f of ['r39-kr-c1-shadow-baseline.json', 'r36-snapshot-backtest-2026-12-15.json.gz']) {
    fs.copyFileSync(path.join(ROOT, 'data', f), path.join(tmp, 'data', f));
  }
  /* 시장 자료·기록 로그·두 원장은 고정본(2026-12-15 스냅숏 · 봉인 전 원장)으로 시작한다. 실제 파일을 복사하면
   * 새해 자료가 들어오거나 원장이 봉인·연장되는 순간 이 시험의 전제가 깨져 자동 수집까지 멈춘다. */
  installFrozenBase(tmp);
  fs.writeFileSync(path.join(tmp, 'data', 'market-calendars.json'), JSON.stringify(calendar, null, 1));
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

function runRecorder(tmp, args = [], env = {}) {
  const r = spawnSync(process.execPath, [path.join(tmp, 'tools', 'record_shadow_month.mjs'), ...args], {
    cwd: tmp,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: 240000,
  });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

function mockLedger(tmp, name) {
  return path.join(tmp, 'data', 'mock', name);
}

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

/* ------------------------------------------------------------------ *
 * (a) 12/31 정상 거래일 · 1월이 먼저 들어와도 O0 0행
 * ------------------------------------------------------------------ */
test('(a) 12/31 정상 거래일인데 1월이 먼저 들어와도 O0 0행', () => {
  assert.ok(loadCalendar, '거래소 달력 API(loadCalendar) 필요');
  const cal = CAL;
  /* XNYS 2026-12-31 은 정상 거래일, XKRX 는 12/30 이 마지막 세션(12/31 연말 휴장). */
  const usDates = sessionsBetween(cal, 'XNYS', '2026-12-17', '2026-12-30').concat(['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07']);
  const resolved = monthEnd.resolveMonthEnds({ dates: usDates, after: usDates, anchorMonth: '2026-12', market: 'XNYS', calendar: cal, calendarVersion: CAL_VERSION });
  assert.deepEqual(resolved.observations, [], '12/31 종가가 없으면 O0 는 0행');
  assert.equal(resolved.pending.month, '2026-12');
  assert.equal(resolved.pending.verification, 'session_missing');
  assert.ok(resolved.pending.expectedLastSession === '2026-12-31', `달력 마지막 세션 ${resolved.pending.expectedLastSession}`);

  /* 여러 계좌(36R 두 계좌)도 같은 결론 — 계좌별 자료가 각각 12/31 을 기다린다. */
  if (resolveAccountsMonthEnds) {
    const acc = resolveAccountsMonthEnds({
      accountDates: { 'us-direct': usDates, 'us-isa': usDates },
      accounts: ['us-direct', 'us-isa'],
      calendar: cal,
      calendarVersion: CAL_VERSION,
      anchorMonth: '2026-12',
    });
    assert.deepEqual(acc.observations, [], '36R 두 계좌 모두 O0 0행');
    assert.equal(acc.pending.month, '2026-12');
  }

  /* 실행기 수준에서도 0행 — 원장을 건드리지 않고 exit 3(데이터 미완료) */
  const tmp = makeTempRepo();
  try {
    /* 12/31 만 빠지고 1월 4~7일이 먼저 들어온 상황 */
    writeData(tmp, makeBT({ endIso: '2027-01-07', calendar: cal, skipDates: ['2026-12-31'] }));
    writeEvidence(tmp);
    const before = sha256File(path.join(tmp, 'data', 'r36-shadow-log.json'));
    const beforeObs = readJson(path.join(tmp, 'data', 'r36-shadow-log.json')).observations.length;
    const r = runRecorder(tmp, ['--now=2027-01-08T00:00:00Z', '--due=2026-12', '--only=36r', '--p0-evidence=data/roadmap-90-p0-evidence.json'], AUTH_ENV);
    assert.equal(r.status, 3, `${r.stdout}\n${r.stderr}`);
    assert.equal(sha256File(path.join(tmp, 'data', 'r36-shadow-log.json')), before, '원장 무변경');
    assert.equal(readJson(path.join(tmp, 'data', 'r36-shadow-log.json')).observations.length, beforeObs, '관측 추가 0행');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

/* ------------------------------------------------------------------ *
 * (b) 실제 휴장과 시장별 마감 시차 — O0 1행 · 경과 0개월 · 평가 0건
 * ------------------------------------------------------------------ */
/* 저장소에 고정한 '연도별 공식 휴장일 정적 테이블'의 버전 해시(출처·버전 해시 포함 요구).
 *  표를 고치면 이 상수도 함께 갱신해야 한다 — 조용한 수정을 테스트가 잡는다. */
const CALENDAR_TABLE_HASH = '08f325067b974c0ed6c20a98da2745794a67e17946ce8fd45ef98d1ebb18178b';

test('(b-0) 연도별 공식 휴장일 정적 테이블 — 출처·버전·버전 해시 고정', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'data', 'market-calendars.json'), 'utf8');
  const table = JSON.parse(raw);
  assert.ok(table.version, '달력 버전');
  assert.ok(tableHash, '달력 테이블 해시 API 필요');
  assert.equal(tableHash(table), CALENDAR_TABLE_HASH, '휴장일 표 버전 해시 불일치(표를 임의로 고쳤는지 확인)');
  assert.equal(table.versionHash, CALENDAR_TABLE_HASH, 'versionHash 필드');
  assert.ok(Array.isArray(table.sources) && table.sources.length >= 2, '출처 목록');
  for (const s of table.sources) {
    assert.match(s.url, /^https?:\/\//, `출처 URL: ${s.name}`);
    assert.ok(s.retrievedAt, `출처 확인일: ${s.name}`);
    assert.ok(table.exchanges[s.market], `출처 시장이 표에 있다: ${s.market}`);
  }
  for (const [market, ex] of Object.entries(table.exchanges)) {
    assert.ok(ex.years && Object.keys(ex.years).length, `${market} 연도별 표`);
    for (const [year, y] of Object.entries(ex.years)) {
      assert.equal(typeof y.complete, 'boolean', `${market} ${year} complete 플래그`);
      assert.ok(Array.isArray(y.holidays), `${market} ${year} 휴장일 배열`);
      for (const h of y.holidays) assert.match(typeof h === 'string' ? h : h.date, /^\d{4}-\d{2}-\d{2}$/, `${market} ${year} 휴장일 형식`);
    }
  }
  /* 올해 공식 일정(2026) — 12/31 의 시장별 차이를 표가 그대로 담고 있다. */
  const xnys = table.exchanges.XNYS.years['2026'];
  const xkrx = table.exchanges.XKRX.years['2026'];
  assert.equal(xnys.complete, true);
  assert.equal(xnys.holidays.some((h) => (h.date ?? h) === '2026-12-31'), false, 'XNYS 12/31 은 거래일');
  assert.equal(xkrx.complete, true);
  assert.equal(xkrx.holidays.some((h) => (h.date ?? h) === '2026-12-31'), true, 'XKRX 12/31 은 연말 휴장');
  const cal = table;
  const xnys12 = monthEnd.expectedLastSession({ market: 'XNYS', monthKey: '2026-12', calendar: cal });
  const xkrx12 = monthEnd.expectedLastSession({ market: 'XKRX', monthKey: '2026-12', calendar: cal });
  assert.equal(xnys12.date, '2026-12-31');
  assert.equal(xkrx12.date, '2026-12-30');
});

test('(b) XKRX 12/31 휴장·XNYS 거래 → 두 원장 각각 O0 1행, 경과 0개월, 평가 0건', () => {
  assert.ok(loadCalendar, '거래소 달력 API 필요');
  const cal = testCalendar();
  const tmp = makeTempRepo({ calendar: cal });
  try {
    /* 미국은 12/31 종가까지, 한국은 12/30 종가까지만 있다(같은 날 미국은 거래). */
    writeData(tmp, makeBT({ endIso: '2027-01-05', calendar: cal }));
    writeEvidence(tmp);
    const r = runRecorder(tmp, ['--now=2027-01-06T00:00:00Z', '--due=2026-12', '--only=all', '--p0-evidence=data/roadmap-90-p0-evidence.json'], AUTH_ENV);
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    const log36 = readJson(path.join(tmp, 'data', 'r36-shadow-log.json'));
    const log39 = readJson(path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json'));
    assert.deepEqual(log36.observations.map((o) => o.date), ['2026-12-31'], '36R 은 미국 시장 기준 12/31');
    assert.deepEqual(log39.observations.map((o) => o.date), ['2026-12-30'], 'C1 은 국내 시장 기준 12/30');
    for (const [log, id] of [[log36, 'r36'], [log39, '39r']]) {
      assert.equal(log.observations.length, 1, `${id} O0 1행`);
      assert.equal(log.observations[0].observation, 0, 'O0');
      assert.equal(log.anchor.date.slice(0, 7), '2026-12');
      assert.equal(log.observations[0].c1 ? log.observations[0].c1.observationMonths : 0, 0, '경과 0개월');
      assert.deepEqual(log.evaluations ?? [], [], '평가 0건');
      assert.equal(log.observations[0].isEvaluation ?? false, false, '평가 아님');
      assert.equal(log.final ?? null, null);
    }
    /* 원장별 상태 파일에 달력 버전과 시장별 마지막 세션이 남는다. */
    const st36 = readJson(path.join(tmp, 'data', 'shadow-month-status-36r.json'));
    const st39 = readJson(path.join(tmp, 'data', 'shadow-month-status-39r.json'));
    assert.equal(st36.calendar.version, cal.version);
    assert.equal(st39.calendar.version, cal.version);
    assert.ok(st36.records.some((x) => x.key === 'r36-shadow-log/2026-12'));
    assert.ok(st39.records.some((x) => x.key === '38R-kr-c1-shadow/2026-12'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

/* ------------------------------------------------------------------ *
 * (c) 1월 누락·부분 누락 → 복구 1행, 재시도 추가 0행
 * ------------------------------------------------------------------ */
test('(c) 1월 전체 누락·부분 누락 후 복구 → 1행, 재시도 → 추가 0행', () => {
  assert.ok(loadCalendar, '거래소 달력 API 필요');
  const cal = testCalendar();
  const tmp = makeTempRepo({ calendar: cal });
  try {
    /* 1) 2026-12 까지만 → due 2027-01 은 아직 완료 월이 아니다(원장 무변경) */
    writeData(tmp, makeBT({ endIso: '2026-12-31', calendar: cal }));
    writeEvidence(tmp);
    const before = sha256File(path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json'));
    const r1 = runRecorder(tmp, ['--now=2027-02-01T00:00:00Z', '--due=2027-01', '--only=39r', '--p0-evidence=data/roadmap-90-p0-evidence.json'], AUTH_ENV);
    assert.equal(r1.status, 3, `${r1.stdout}\n${r1.stderr}`);
    assert.equal(sha256File(path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json')), before, '누락 상태에서는 원장 무변경');

    /* 2) 1월 부분 누락(1/29 없음) → 여전히 기록하지 않는다 */
    const partial = makeBT({ endIso: '2027-01-28', calendar: cal });
    writeData(tmp, partial);
    writeEvidence(tmp);
    const r2 = runRecorder(tmp, ['--now=2027-02-02T00:00:00Z', '--due=2027-01', '--only=39r', '--p0-evidence=data/roadmap-90-p0-evidence.json'], AUTH_ENV);
    assert.equal(r2.status, 3, `${r2.stdout}\n${r2.stderr}`);
    assert.equal(sha256File(path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json')), before, '부분 누락도 기록 금지');

    /* 3) 복구(1/29 도착) → 그 달 1행 */
    writeData(tmp, makeBT({ endIso: '2027-01-29', calendar: cal }));
    writeEvidence(tmp);
    const r3 = runRecorder(tmp, ['--now=2027-02-03T00:00:00Z', '--due=2027-01', '--only=39r', '--p0-evidence=data/roadmap-90-p0-evidence.json'], AUTH_ENV);
    assert.equal(r3.status, 0, `${r3.stdout}\n${r3.stderr}`);
    const log = readJson(path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json'));
    assert.equal(log.observations.filter((o) => o.month === '2027-01').length, 1, '복구 후 1행');
    const afterFirst = sha256File(path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json'));

    /* 4) 재시도 → 추가 0행(멱등) */
    const r4 = runRecorder(tmp, ['--now=2027-02-04T00:00:00Z', '--due=2027-01', '--only=39r', '--p0-evidence=data/roadmap-90-p0-evidence.json'], AUTH_ENV);
    assert.equal(r4.status, 0, `${r4.stdout}\n${r4.stderr}`);
    assert.equal(sha256File(path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json')), afterFirst, '재시도는 원장을 바꾸지 않는다');
    assert.equal(readJson(path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json')).observations.filter((o) => o.month === '2027-01').length, 1, '추가 0행');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

/* ------------------------------------------------------------------ *
 * (d) 충돌 · 동시 접근 · 중단 복구
 * ------------------------------------------------------------------ */
test('(d) 충돌(달력·중복·O번호)·동시 접근·중단 복구', () => {
  assert.ok(loadCalendar, '거래소 달력 API 필요');
  const cal = CAL;

  /* 1) 원장에 12/30 으로 기록됐는데 달력상 마지막 세션은 12/31(XNYS) — 새 행 없이 충돌 */
  const dates = sessionsBetween(cal, 'XNYS', '2026-12-17', '2026-12-31');
  const resolved = monthEnd.resolveMonthEnds({ dates, after: dates, anchorMonth: '2026-12', market: 'XNYS', calendar: cal });
  const conflicts = monthEnd.diagnoseRecordedMonths({
    ledgerId: 'r36-shadow-log',
    observations: [{ observation: 0, month: '2026-12', date: '2026-12-30' }],
    resolved,
  });
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].key, 'r36-shadow-log/2026-12');
  assert.equal(conflicts[0].code, 'month_last_day_changed');

  /* 2) 같은 월 중복 기록·O번호 건너뛰기는 전이 검증에서 막는다 */
  const base = { observations: [], heldAttempts: [] };
  const dup = validateLedgerTransition({
    ledgerId: '38R-kr-c1-shadow',
    before: base,
    after: {
      anchor: { date: '2026-12-30' },
      observations: [
        { observation: 0, month: '2026-12', date: '2026-12-30', c1: { unitValueLast: 1 } },
        { observation: 1, month: '2026-12', date: '2026-12-31', c1: { unitValueLast: 1.01 } },
      ],
    },
    dueMonth: '2027-01',
  });
  assert.equal(dup.ok, false);
  assert.ok(dup.errors.some((e) => e.includes('중복 관측 월')), dup.errors.join(' / '));
  const skip = validateLedgerTransition({
    ledgerId: '38R-kr-c1-shadow',
    before: { anchor: { date: '2026-12-30' }, observations: [{ observation: 0, month: '2026-12', date: '2026-12-30', c1: { unitValueLast: 1 } }] },
    after: {
      anchor: { date: '2026-12-30' },
      observations: [
        { observation: 0, month: '2026-12', date: '2026-12-30', c1: { unitValueLast: 1 } },
        { observation: 2, month: '2027-02', date: '2027-02-26', c1: { unitValueLast: 1.02 } },
      ],
    },
    dueMonth: '2027-02',
  });
  assert.equal(skip.ok, false, '빠진 달(2027-01)을 건너뛴 O2 기록은 인정하지 않는다');
  assert.ok(skip.errors.some((e) => e.includes('월 연속성 위반') || e.includes('O번호 불일치')), skip.errors.join(' / '));

  /* 3) 동시 실행 잠금 — 잠금 파일이 있으면 아무것도 쓰지 않는다 */
  const tmp = makeTempRepo({ calendar: testCalendar() });
  try {
    writeData(tmp, makeBT({ endIso: '2027-01-05', calendar: testCalendar() }));
    writeEvidence(tmp);
    const lock = path.join(tmp, 'data', '.shadow-month.lock');
    fs.writeFileSync(lock, JSON.stringify({ pid: 999 }));
    const before = sha256File(path.join(tmp, 'data', 'r36-shadow-log.json'));
    const r = runRecorder(tmp, ['--now=2027-01-06T00:00:00Z', '--due=2026-12', '--only=36r', '--p0-evidence=data/roadmap-90-p0-evidence.json'], AUTH_ENV);
    assert.equal(r.status, 4, `${r.stdout}\n${r.stderr}`);
    assert.equal(sha256File(path.join(tmp, 'data', 'r36-shadow-log.json')), before);
    fs.unlinkSync(lock);

    /* 4) 중단 복구 — 원장에는 기록됐는데 상태 파일만 사라진 경우(크래시) 다시 돌리면 복구로 표시하고 중복 0 */
    const r1 = runRecorder(tmp, ['--now=2027-01-06T01:00:00Z', '--due=2026-12', '--only=36r', '--p0-evidence=data/roadmap-90-p0-evidence.json'], AUTH_ENV);
    assert.equal(r1.status, 0, `${r1.stdout}\n${r1.stderr}`);
    const obsCount = readJson(path.join(tmp, 'data', 'r36-shadow-log.json')).observations.length;
    fs.rmSync(path.join(tmp, 'data', 'shadow-month-status-36r.json'));
    const r2 = runRecorder(tmp, ['--now=2027-01-06T02:00:00Z', '--due=2026-12', '--only=36r', '--p0-evidence=data/roadmap-90-p0-evidence.json'], AUTH_ENV);
    assert.equal(r2.status, 0, `${r2.stdout}\n${r2.stderr}`);
    const log = readJson(path.join(tmp, 'data', 'r36-shadow-log.json'));
    assert.equal(log.observations.length, obsCount, '중복 관측 0건');
    const st = readJson(path.join(tmp, 'data', 'shadow-month-status-36r.json'));
    assert.ok(st.records.some((x) => x.key === 'r36-shadow-log/2026-12' && x.source === 'recovered'), '원장에서 상태를 복구한다');
    assert.equal(fs.existsSync(`${path.join(tmp, 'data', 'r36-shadow-log.json')}.next`), false, '임시 파일이 남지 않는다(원자적 확정)');

    /* 5) 원자성 — 갱신 결과가 검증을 못 넘으면 원장 원본은 바이트 그대로, 임시 파일도 안 남는다
     *   (앞 단계가 원장에 12월을 이미 기록했으므로 새 임시 저장소에서 본다.) */
    const tmpAtomic = makeTempRepo({ calendar: testCalendar() });
    writeData(tmpAtomic, makeBT({ endIso: '2027-01-05', calendar: testCalendar() }));
    const ledgerPath = path.join(tmpAtomic, 'data', 'r36-shadow-log.json');
    /* 2026-12-27(P0-A2) — 복사된 라이브 원장이 이미 봉인(2026-12 O0 기록)됐을 수 있다.
     *  이 임시 저장소는 '아직 기록 전' 권리 원장(tests/fixtures/ledger-baseline.json 사본)으로 시작해
     *  '잘못된 12-29 앵커는 마지막 세션 검사에서 막힌다'는 원래 시나리오를 봉인 뒤에도 그대로 검사한다. */
    fs.writeFileSync(ledgerPath, JSON.stringify(LEDGER_BASELINE.ledgers['data/r36-shadow-log.json']));
    const beforeAtomic = sha256File(ledgerPath);
    let current = ledgerPath;
    const baseArgs = {
      ledgerId: 'r36-shadow-log',
      ledgerPath,
      statusPath: path.join(tmpAtomic, 'data', 'status-atomic.json'),
      runLogPath: path.join(tmpAtomic, 'data', 'runs-atomic.json'),
      setPath: (p2) => { current = p2; },
      dueMonth: '2026-12',
      now: new Date('2027-01-08T00:00:00Z'),
      runMeta: {},
      root: tmpAtomic,
      mode: 'mock',
      anchorMonth: '2026-12',
      anchorMarket: 'XNYS',
      calendar: testCalendar(),
      calendarVersion: testCalendar().version,
    };
    const badRes = processLedger({
      ...baseArgs,
      updater: () => {
        const cur = JSON.parse(fs.readFileSync(current, 'utf8'));
        cur.anchor = { date: '2026-12-29' };
        cur.observations = [{ observation: 0, month: '2026-12', date: '2026-12-29', accounts: { 'us-direct': { band1: { unitValueLast: 1 }, band5: { unitValueLast: 1 } }, 'us-isa': { band1: { unitValueLast: 1 }, band5: { unitValueLast: 1 } } } }];
        fs.writeFileSync(current, JSON.stringify(cur));
        return {};
      },
    });
    assert.equal(badRes.exitCode, 2, badRes.errors.join(' / '));
    assert.ok(badRes.errors.some((e) => e.includes('마지막 세션')), badRes.errors.join(' / '));
    assert.equal(sha256File(ledgerPath), beforeAtomic, '검증 실패 시 원장 원본 무변경');
    assert.equal(fs.existsSync(`${ledgerPath}.next`), false, '검증 실패 시 임시 파일 정리');

    /* 6) 성공 경로는 임시 파일 검증 → rename 으로 확정된다 */
    const okRes = processLedger({
      ...baseArgs,
      updater: () => {
        const cur = JSON.parse(fs.readFileSync(current, 'utf8'));
        cur.anchor = { date: '2026-12-31' };
        cur.observations = [{ observation: 0, month: '2026-12', date: '2026-12-31', accounts: { 'us-direct': { band1: { unitValueLast: 1 }, band5: { unitValueLast: 1 } }, 'us-isa': { band1: { unitValueLast: 1 }, band5: { unitValueLast: 1 } } } }];
        fs.writeFileSync(current, JSON.stringify(cur));
        return {};
      },
    });
    assert.equal(okRes.exitCode, 0, okRes.errors.join(' / '));
    assert.notEqual(sha256File(ledgerPath), beforeAtomic, '검증 통과분만 원장에 확정');
    assert.equal(readJson(ledgerPath).anchor.date, '2026-12-31');
    assert.equal(fs.existsSync(`${ledgerPath}.next`), false);
    fs.rmSync(tmpAtomic, { recursive: true, force: true });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

/* ------------------------------------------------------------------ *
 * (e) MDD 결측 · 수중 미회복 · 위기 없는 최종 심사 — 각각 합격 불가
 * ------------------------------------------------------------------ */
function makeRow({ c1 = {}, l0 = {}, w1 = {}, crisis = true } = {}) {
  const row = {
    date: '2029-12-31',
    c1: { cagr: 6.0, mdd: -18.0, calmar: 0.33, worst36: { pct: -8.0 }, underwater: { months: 20 }, ...c1 },
    l0: { cagr: 6.1, mdd: -30.0, calmar: 0.2, worst36: { pct: -9.0 }, ...l0 },
    w1: { cagr: 5.0, mdd: -20.0, calmar: 0.25, ...w1 },
    dataIntegrity: { clean: true, missingDays: 0, consecutiveMissingMax: 0 },
    crisis: { exists: crisis, mdd: -18.0, thresholdPct: CRISIS_MDD_PCT },
  };
  row.gates = r39GateSummary(row);
  return row;
}

test('(e) MDD 결측·수중 미회복·위기 없음은 각각 합격 불가', () => {
  const missingMdd = makeRow({ c1: { mdd: null } });
  const a1 = missingMdd.gates.gates.find((g) => g.id === 'A1');
  assert.equal(a1.pass, null, 'MDD 결측은 통과가 아니라 미검증');
  const dMdd = r39DecidePromotion(60, missingMdd);
  assert.notEqual(dMdd.decision, 'promotion_candidate');
  assert.equal(dMdd.decision, 'closed_unverified');
  assert.match(dMdd.verdict, /미검증|승격 불가/);

  const monthly = [{ date: '2026-12-30', unitValue: 1.4 }];
  for (let i = 1; i <= 40; i += 1) {
    const d = new Date(Date.UTC(2027, 0, 28));
    d.setUTCMonth(d.getUTCMonth() + i - 1);
    monthly.push({ date: d.toISOString().slice(0, 10), unitValue: 1.4 - (0.2 * i) / 40 });
  }
  const uw = r39LongestUnderwater(monthly);
  assert.equal(uw.ongoing, true);
  const notRecovered = makeRow({ c1: { underwater: uw } });
  assert.equal(notRecovered.gates.gates.find((g) => g.id === 'A4').pass, null, '판정 시점 미회복은 미검증');
  const dUw = r39DecidePromotion(60, notRecovered);
  assert.notEqual(dUw.decision, 'promotion_candidate');
  assert.match(dUw.verdict + dUw.note, /미검증|우측 검열|승격 불가/);

  const noCrisis = makeRow({ crisis: false });
  const d60 = r39DecidePromotion(60, noCrisis);
  assert.equal(d60.decision, 'closed_no_crisis');
  assert.notEqual(d60.decision, 'promotion_candidate');
  assert.equal(r39TerminalOutcome(d60), 'closed_no_crisis');
});

/* ------------------------------------------------------------------ *
 * (f) 36개월 점검 · 37개월 기록 · 60개월 최종
 * ------------------------------------------------------------------ */
test('(f) 36개월은 안전성 점검, 37개월은 기록 계속, 60개월에만 최종', () => {
  const pass = makeRow();
  const d36 = r39DecidePromotion(36, pass);
  assert.equal(d36.decision, 'interim_safety_only');
  assert.equal(d36.promotionJudgment, false);
  assert.equal(r39TerminalOutcome(d36), null, '36개월에 원장을 종결하지 않는다');
  assert.equal(r39TerminalOutcome(r39DecidePromotion(37, pass)), null, '37개월도 계속 기록');
  const d60 = r39DecidePromotion(60, pass);
  assert.equal(d60.decision, 'promotion_candidate');
  assert.equal(r39TerminalOutcome(d60), 'promotion_candidate');
  assert.equal(CHECKPOINTS.final, 60);
  assert.equal(CHECKPOINTS.maxObservationMonths, 60);
});

/* ------------------------------------------------------------------ *
 * (g) KOSIS 장애/복구 — 헤드라인 CPI 대체 금지
 * ------------------------------------------------------------------ */
test('(g) KOSIS 근원 CPI 장애 → 물가축 결측(헤드라인 CPI 대체 없음) · 복구되면 계산·확정', () => {
  /* 1) 정적 확인 — 빌드 코드에 'krCore || cpiTotal' 대체가 남아 있지 않다. */
  const src = fs.readFileSync(path.join(ROOT, 'tools', 'build_cycle.mjs'), 'utf8');
  assert.ok(!/krCore\s*\|\|\s*cpiTotal/.test(src), '헤드라인 CPI 를 근원 CPI 로 대체하는 식이 남아 있다');
  assert.ok(!/cpiTotal\s*\)\s*\)\s*,\s*\/\/\s*근원/.test(src));
  assert.match(src, /coreCpi: coreMap/, '근원 CPI 입력은 coreMap(KOSIS)만 쓴다');

  /* 2) 엔진 — 근원 입력이 없으면 I 가 없고 새 국면이 확정되지 않는다. */
  const months = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
  const leading = new Map(months.map((m, i) => [m, 100 + i * 0.4]));
  const exportsV = new Map(months.map((m, i) => [m, 50000 + i * 120]));
  const baseRate = new Map(months.map((m) => [m, 3.0]));
  const broken = buildKrRows({ months, leading, exports: exportsV, coreCpi: new Map(), baseRate });
  const last = broken.at(-1);
  assert.equal(last.i, null, '근원 CPI 가 없으면 물가축 I 는 null');
  assert.equal(last.parts.inflationSource, 'none');
  assert.equal(last.coreInputMissing !== undefined ? last.coreInputMissing : true, true);
  const sBroken = summarize(broken, { label: '한국' });
  assert.equal(sBroken.season, null, '물가축이 없으면 새 국면 확정 없음');
  assert.equal(sBroken.status === 'confirmed', false);
  assert.equal(sBroken.inflation.blockedReason, 'core_input_missing');
  assert.equal(sBroken.inflation.confirmable, false);

  /* 3) 복구 — 근원 CPI 가 들어오면 I 가 계산되고, 유효·강한 2개월 연속에서 국면이 확정된다. */
  const core = new Map(months.map((m, i) => [m, 100 + i * 0.75]));
  const ok = buildKrRows({ months, leading, exports: exportsV, coreCpi: core, baseRate });
  assert.ok(ok.at(-1).i != null, '복구 후 물가축 계산');
  const sOk = summarize(ok, { label: '한국' });
  assert.equal(sOk.inflation.availableAxes.length > 0 || sOk.inflation.source === 'kr-core-cpi', true, '가용 축·출처 표시');

  /* 4) 연속월 판정 — 월 키가 비거나 중복·누락이면 연속 기록을 초기화한다. */
  const R = (m, rawSeason, strength) => ({ m, rawSeason, strength, inflationConflict: false });
  const out = confirmSeasons([R('2026-01', 'summer', 'strong'), R('2026-01', 'summer', 'strong'), R('2026-03', 'summer', 'strong')]);
  assert.equal(out.at(-1).season, null, '같은 달 중복은 연속이 아니다');
  assert.equal(out.at(-1).streak, 1, '중복·누락 뒤 streak 초기화');
  const badKey = confirmSeasons([R('2026.1', 'summer', 'strong'), R('2026-02', 'summer', 'strong')]);
  assert.equal(badKey.at(-1).season, null, '월 키 형식 오류는 확정에 쓰지 않는다');
  const okSeq = confirmSeasons([R('2026-01', 'summer', 'strong'), R('2026-02', 'summer', 'strong')]);
  assert.equal(okSeq.at(-1).season, 'summer');
});

/* ------------------------------------------------------------------ *
 * (h) 1번 탭 실전 결과 · 동결 원장 해시 diff 0
 * ------------------------------------------------------------------ */
/* 2026-12-27(P0-A2) — 봉인 뒤에는 원장 파일 전체 해시를 고정하지 않는다.
 *  - data/r39-kr-c1-shadow-baseline.json · r36-l0-band.json 은 봉인과 무관한 동결 산출물이라 해시를 그대로 고정한다.
 *  - 36R · 39R 원장은 사본 기준선(tests/fixtures/ledger-baseline.json)과 비교해 "과거 행 불변 + 새 행 추가뿐"을 검사한다. */
const FROZEN = {
  'data/r39-kr-c1-shadow-baseline.json': BASELINE_HASHES['data/r39-kr-c1-shadow-baseline.json'],
  'data/r36-l0-band.json': BASELINE_HASHES['data/r36-l0-band.json'],
};
const TAB1_GOLDEN_SHA = 'fce4dadfbe41692ba30b4c930a2bae74a5f001b6089260be0352c3a8383164ec';

test('(h) 1번 탭 입력별 결과 diff 0 · 동결 원장 과거 행 불변(append-only)', () => {
  const out = {};
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const m = runModel(excelInput(id));
    out[id] = {
      regime: { key: m.regime.key, label: m.regime.label, second: m.regime.second?.key ?? m.regime.second?.label ?? null, fitness: m.regime.fitness, gapPoints: m.regime.gapPoints },
      gates: (m.gates.rows || []).map((r) => ({ etf: r.etf ?? r.symbol, role: r.role, basePct: r.basePct, adjPct: r.adjPct, finalPct: r.finalPct })),
      risk: { pass: m.risk.pass, checks: (m.risk.checks || []).map((c) => ({ id: c.id, pass: c.pass, value: c.value })) },
      decision: m.decision,
    };
  }
  const h = crypto.createHash('sha256').update(JSON.stringify(out)).digest('hex');
  assert.equal(h, TAB1_GOLDEN_SHA, '1번 탭 실전 엔진·비중·주문이 바뀌었다');
  for (const [rel, want] of Object.entries(FROZEN)) {
    assert.equal(sha256(path.join(ROOT, rel)), want, `${rel} 해시 변경(동결 위반)`);
  }
  for (const rel of LEDGER_FILES) assertLedgerAppendOnly(assert, rel);
});

/* ------------------------------------------------------------------ *
 * 부가 — 드라이런은 저장소에 아무것도 쓰지 않는다
 * ------------------------------------------------------------------ */
test('(부가) --dry-run 은 저장소에 쓰기 0건(임시 디렉터리에서만 계산)', () => {
  const tmp = makeTempRepo({ calendar: testCalendar() });
  try {
    writeData(tmp, makeBT({ endIso: '2027-01-05', calendar: testCalendar() }));
    writeEvidence(tmp);
    const snapshot = () => Object.fromEntries(
      fs.readdirSync(path.join(tmp, 'data')).filter((f) => !f.startsWith('.')).map((f) => [f, sha256File(path.join(tmp, 'data', f))]),
    );
    const before = snapshot();
    const r = runRecorder(tmp, ['--dry-run', '--now=2027-01-06T00:00:00Z', '--due=2026-12', '--only=all'], AUTH_ENV);
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    const after = snapshot();
    assert.deepEqual(after, before, '드라이런은 원장·상태·로그를 하나도 바꾸지 않는다');
    assert.equal(fs.existsSync(path.join(tmp, 'data', '.shadow-month.lock')), false, '드라이런은 잠금 파일도 만들지 않는다');
    assert.match(r.stdout, /dry-run|드라이런/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

/* ------------------------------------------------------------------ *
 * (d-2) 직전 월말 포트폴리오 상태 불변(B‑⑥′)
 * ------------------------------------------------------------------ */
test('(d-2) 직전 월말 포트폴리오 상태·사전등록 설정은 변하지 않는다', () => {
  const before = {
    observations: [{ observation: 0, month: '2026-12', date: '2026-12-30', c1: { unitValueLast: 1, holdings: { '069500': 10 } } }],
    c1: { keys: ['069500'], targetsPct: { '069500': 60 } },
    thresholds: { limits: { A1: 40 } },
    baseline: { shadowStart: '2026-12-17', dataBuiltAt: '2026-12-16T00:00:00.000Z' },
  };
  const digestBefore = portfolioStateDigest(before);
  /* (1) 새 관측을 덧붙여도 직전 상태 지문은 그대로(새 행만 추가) */
  const appended = {
    ...before,
    baseline: { ...before.baseline, dataBuiltAt: '2027-01-05T00:00:00.000Z' },
    observations: [...before.observations, { observation: 1, month: '2027-01', date: '2027-01-29', c1: { unitValueLast: 1.01 } }],
  };
  const ok = validateLedgerTransition({ ledgerId: '38R-kr-c1-shadow', before, after: appended, dueMonth: '2027-01', anchorMonth: '2026-12' });
  assert.equal(ok.ok, true, ok.errors.join(' / '));
  assert.equal(ok.info.baselineUnchanged, true, '실행마다 갱신되는 dataBuiltAt 은 예외');
  /* 직전 월말 상태(마지막 관측)는 그대로다 — 과거 개정자료가 섞여도 이전 성과가 변하지 않는다. */
  assert.equal(portfolioStateDigest({ ...appended, observations: before.observations }), digestBefore);

  /* (2) 직전 월말 상태를 고치면 차단 */
  const tampered = { ...appended, observations: [{ ...before.observations[0], c1: { unitValueLast: 1.03, holdings: { '069500': 11 } } }, appended.observations[1]] };
  const bad = validateLedgerTransition({ ledgerId: '38R-kr-c1-shadow', before, after: tampered, dueMonth: '2027-01', anchorMonth: '2026-12' });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => e.includes('기존 관측 변조')), bad.errors.join(' / '));

  /* (3) 사전등록·문턱 같은 설정 블록을 고치면 차단 */
  const cfg = { ...appended, thresholds: { limits: { A1: 50 } } };
  const badCfg = validateLedgerTransition({ ledgerId: '38R-kr-c1-shadow', before, after: cfg, dueMonth: '2027-01', anchorMonth: '2026-12' });
  assert.equal(badCfg.ok, false);
  assert.ok(badCfg.errors.some((e) => e.includes('원장 설정 변조: thresholds')), badCfg.errors.join(' / '));
});

/* ------------------------------------------------------------------ *
 * (d-3) 공통 승인 가드 — 증빙 없음·실패·낡은 코드는 기록하지 않는다
 * ------------------------------------------------------------------ */
test('(d-3) 승인 가드 — 증빙 없음/실패/데이터 불일치는 실제 원장에 쓰지 않는다', () => {
  const tmp = makeTempRepo({ calendar: testCalendar() });
  try {
    writeData(tmp, makeBT({ endIso: '2027-01-05', calendar: testCalendar() }));
    const before = sha256File(path.join(tmp, 'data', 'r36-shadow-log.json'));
    /* 증빙 없음 */
    const r1 = runRecorder(tmp, ['--now=2027-01-06T00:00:00Z', '--due=2026-12', '--only=36r'], AUTH_ENV);
    assert.equal(r1.status, 2, `${r1.stdout}\n${r1.stderr}`);
    assert.match(r1.stderr, /P0 증빙|게이트/);
    assert.equal(sha256File(path.join(tmp, 'data', 'r36-shadow-log.json')), before);
    assert.equal(fs.existsSync(path.join(tmp, 'data', 'shadow-month-status-36r.json')), false, '가드 실패는 상태 파일도 만들지 않는다');

    /* 증빙이 실패로 기록됨 */
    writeEvidence(tmp, { passed: false });
    const r2 = runRecorder(tmp, ['--now=2027-01-06T00:00:00Z', '--due=2026-12', '--only=36r'], AUTH_ENV);
    assert.equal(r2.status, 2, `${r2.stdout}\n${r2.stderr}`);
    assert.equal(sha256File(path.join(tmp, 'data', 'r36-shadow-log.json')), before);

    /* 데이터 스냅숏 불일치(증빙 만든 뒤 데이터가 바뀜) */
    writeEvidence(tmp);
    const newer = makeBT({ endIso: '2027-01-06', calendar: testCalendar() });
    writeData(tmp, newer);
    const r3 = runRecorder(tmp, ['--now=2027-01-07T00:00:00Z', '--due=2026-12', '--only=36r'], AUTH_ENV);
    assert.equal(r3.status, 2, `${r3.stdout}\n${r3.stderr}`);
    assert.match(r3.stderr, /데이터 스냅숏 불일치|P0 코드/);
    assert.equal(sha256File(path.join(tmp, 'data', 'r36-shadow-log.json')), before);

    /* 증빙을 새 데이터로 다시 만들고 O0 승인까지 있으면 통과 */
    writeEvidence(tmp, { o0Approved: true });
    const r4 = runRecorder(tmp, ['--now=2027-01-07T01:00:00Z', '--due=2026-12', '--only=36r'], AUTH_ENV);
    assert.equal(r4.status, 0, `${r4.stdout}\n${r4.stderr}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

/* ------------------------------------------------------------------ *
 * (h-2) v26 섀도우 경로 무간섭
 * ------------------------------------------------------------------ */
test('(h-2) v26 섀도우 무간섭 — G_kr 배선 불변 · cycle.json 계약 불변', () => {
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'roadmap-90-baseline.json'), 'utf8'));
  const cycPath = path.join(ROOT, 'data', 'cycle.json');
  const cyc = readJson(cycPath);
  const baseHash = base.fileSha256AtBase['data/cycle.json'];
  const nowHash = sha256(cycPath);
  if (nowHash === baseHash) {
    assert.equal(nowHash, baseHash, 'v26 섀도우 산출물(cycle.json)이 바뀌었다');
  } else {
    /* 일일 라이브 수집으로 cycle.json 이 갱신된 경우 — 이번 P0 변경이 v26 경로를 건드리지 않았는지는
     *  계약(섀도우 전용·실전 미적용·파라미터 고정)으로 확인한다. */
    assert.equal(cyc.v26?.mode, 'shadow-only');
    assert.equal(cyc.v26?.appliedToTrading, false);
    assert.deepEqual(cyc.v26?.params, CYCLE_PARAMS_V26, 'v26 파라미터가 바뀌었다');
  }
  const src = fs.readFileSync(path.join(ROOT, 'tools', 'build_cycle.mjs'), 'utf8');
  assert.match(src, /buildKrRowsV26\(\{[\s\S]{0,400}?coreCpi: coreMap/, 'v26 도 근원 CPI(KOSIS)만 쓴다');
  /* v26 G_kr 은 근원 CPI 와이어링과 무관(같은 입력 → 같은 G) */
  const months = [];
  for (let i = 0; i < 30; i += 1) months.push(`${2024 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`);
  const mk = (f) => new Map(months.map((m, i) => [m, f(i)]));
  const common = {
    months,
    leading: mk((i) => 100 + Math.sin(i / 3)),
    exports: mk((i) => 50000 * 1.004 ** i),
    baseRate: mk(() => 3),
    usG: mk((i) => Math.sin(i / 5) * 0.5),
    usdkrw: mk((i) => 1300 + Math.cos(i / 4) * 20),
    krCreditSpread: mk((i) => 1.0 + Math.sin(i / 6) * 0.2),
  };
  const withCore = buildKrRowsV26({ ...common, coreCpi: mk((i) => 100 * 1.005 ** i * (1 + 0.001 * Math.sin(i))) });
  const withoutCore = buildKrRowsV26({ ...common, coreCpi: new Map() });
  assert.deepEqual(withCore.map((r) => r.g), withoutCore.map((r) => r.g), 'G_kr 은 근원 CPI 유무에 변하지 않는다(v26 무간섭)');
  assert.ok(withoutCore.every((r) => r.i == null), '근원 CPI 가 없으면 v26 물가축도 결측(헤드라인 대체 없음)');
});
