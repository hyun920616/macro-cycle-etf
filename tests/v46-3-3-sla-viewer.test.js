/**
 * v46(3-3) — 판정 이력 · 운영 무결성(SLA) 읽기 전용 뷰어 + 백업 모달 '되돌리기' 버튼 정렬
 *
 * 합의 C(2026-12-26):
 *  - 신규 로그 체계 구축 금지 — 기존 로그 파일만 읽는 읽기 전용 뷰어.
 *  - 12개월 미만은 수익률·성과 숫자 완전 마스킹(`표본 축적 중 n/12`), 12개월 이후에도 승/패 판정어 영구 금지.
 *  - 승격 게이트 36/60개월 · O0 앵커 · 해시 무결성(일치/대기/없음) · 수집 지연 · 엔진/전략 스냅숏 메타.
 *  - 판정 엔진·전략 비중·목표치·TAB1_GOLDEN_SHA·동결 원장은 1바이트도 바뀌지 않는다(O0 출력 불변).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runModel } from '../engine/index.js';
import { applyRiskyCap } from '../engine/filters.js';
import { enforceCycleCap } from '../engine/portfolio.js';
import { excelInput } from './helpers.mjs';
import { read, readJSON, loadGlobal, loadAccrual, slice } from './v45-helpers.mjs';
import {
  KIND,
  SCHEMA_VERSION,
  SLA_OUT_REL,
  buildSlaData,
  renderSlaScript,
  buildAnchors,
  lastSessionOfMonth,
  cronSlotBefore,
  missingMonths,
} from '../tools/build_sla.mjs';
import { LEDGER_FILES, assertLedgerAppendOnly, BASELINE_HASHES } from './ledger-append-only.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const shaBuf = (b) => crypto.createHash('sha256').update(b).digest('hex');
const app = read('app/app.js');
const css = read('app/styles.css');
const html = read('app/index.html');
const sw = read('app/sw.js');
const MCS = loadGlobal(SLA_OUT_REL, 'MCS');

function loadSla(src) {
  const code = slice(src, '/* ---- V46-SLA-VIEW-START ---- */', '/* ---- V46-SLA-VIEW-END ---- */');
  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return new Function(
    'esc',
    code +
      `
    return { SLA_MASK_MONTHS, SLA_ACCT_LABEL, slaKst, slaFullDate, slaDurMin, slaShortSha, slaNum,
      slaSampleMonths, slaSampleMasked, slaSampleLabel, slaHashLabel, slaStrategyText,
      slaSealLabel, slaRunLabel, slaSampleHtml, slaBandHtml, slaLiveHtml, slaEngineHtml, slaViewHtml };`,
  )(esc);
}

const SLA = loadSla(app);

/* 판정어 금지 목록(합의 C-3) — 승/패·이겼다/졌다 같은 단정 판정어. */
const VERDICT_WORDS = /(승률|승리|패배|이겼다|졌다|승\/패|패\/승|이김|패함|연승|연패|이겼|졌음)/;

const fakeSla = (over = {}) => ({
  kind: KIND,
  schemaVersion: SCHEMA_VERSION,
  generatedAt: '2026-12-27T00:00:00.000Z',
  sample: {
    maskMonths: 12,
    n: 0,
    gate: { interimMonths: 36, evaluationMonths: [36, 48, 60], maxMonths: 60, r39InterimMonths: 36, r39FinalMonths: 60 },
    ledgers: [],
  },
  live: { present: true, entryCount: 0, recent: [], updatedAt: null },
  hash: { status: 'none' },
  anchors: { XNYS: { lastSession: '2026-12-31' }, XKRX: { lastSession: '2026-12-30', monthEndHoliday: true, holidayName: '연말 휴장일' } },
  o0: { scheduledSeal: '2027-01-01 08:30 KST', sealed: false, anchorPending: true, observationCount: 0 },
  engine: {},
  ...over,
});

/* ---------------- 1. 번들 구조 ---------------- */

test('V46-01 app/sla-data.js 번들 — kind·schema·읽기 전용 요약·마스킹 12·게이트 36/60·원장 2개', () => {
  assert.ok(MCS && typeof MCS === 'object', 'window.MCS 번들 존재');
  assert.equal(MCS.kind, KIND);
  assert.equal(MCS.kind, 'sla-view/v1');
  assert.equal(MCS.schemaVersion, SCHEMA_VERSION);
  assert.ok(Number.isFinite(Date.parse(MCS.generatedAt)), 'generatedAt ISO');
  assert.match(MCS.note, /읽기 전용/);
  assert.equal(MCS.sample.maskMonths, 12);
  assert.equal(MCS.sample.gate.interimMonths, 36);
  assert.equal(MCS.sample.gate.maxMonths, 60);
  assert.deepEqual(Array.from(MCS.sample.gate.evaluationMonths), [36, 48, 60]);
  assert.equal(MCS.sample.ledgers.length, 2);
  assert.deepEqual(Array.from(MCS.sample.ledgers, (l) => l.id), ['36r', '39r']);
  const n = Math.min(...MCS.sample.ledgers.map((l) => Number(l.observationCount) || 0));
  assert.equal(MCS.sample.n, n, 'sample.n = 두 원장이 모두 채운 개월');
  assert.ok(['match', 'mismatch', 'pending', 'none'].includes(MCS.hash.status));
  assert.equal(MCS.anchors.XNYS.lastSession, '2026-12-31', 'XNYS 12/31 정상 거래일 앵커');
  assert.equal(MCS.anchors.XKRX.lastSession, '2026-12-30', 'XKRX 12/30 마지막 거래일 앵커(12/31 연말 휴장)');
  assert.equal(MCS.anchors.XKRX.monthEndHoliday, true);
  /* 2026-12-27(A4) — 미국 12/31 종가 수집(2027-01-01 07:00 KST) 뒤 08:30 KST 에 두 원장을 함께 봉인한다. */
  assert.equal(MCS.o0.scheduledSeal, '2027-01-01 08:30 KST');
  /* 수익률·성과 숫자 키는 번들에 담지 않는다(12개월 미만 완전 마스킹을 구조로 보장). */
  const text = JSON.stringify(MCS);
  for (const k of ['"cagr"', '"xirr"', '"mdd"']) assert.equal(text.includes(k), false, `성과 숫자 키 ${k} 미포함`);
  /* 원본 무결성 — 동결 산출물은 그대로, 원장 2개는 과거 행 불변(append-only, 2026-12-27 P0-A2). */
  assert.equal(sha(read('data/r36-l0-band.json')), BASELINE_HASHES['data/r36-l0-band.json']);
  assert.equal(sha(read('data/r39-kr-c1-shadow-baseline.json')), BASELINE_HASHES['data/r39-kr-c1-shadow-baseline.json']);
  for (const rel of LEDGER_FILES) assertLedgerAppendOnly(assert, rel);
});

/* ---------------- 2. 12개월 미만 마스킹 ---------------- */

test('V46-02 12개월 미만 수익률·성과 숫자 완전 마스킹 — 표본 축적 중 n/12', () => {
  const stats = [
    { label: '표본 기간 수익률', value: '+13.37%' },
    { label: '최대 낙폭', value: '-12.34%' },
  ];
  for (const n of [0, 3, 11]) {
    const out = SLA.slaViewHtml(fakeSla({ sample: { ...fakeSla().sample, n, neutralStats: stats, observedBand: ['관측 밴드 이탈 사실 9.99%p'] } }));
    assert.ok(out.includes(`표본 축적 중 ${n}/12`), `n=${n}: 표본 축적 중 ${n}/12`);
    assert.equal(out.includes('13.37'), false, `n=${n}: 수익률 숫자 마스킹`);
    assert.equal(out.includes('12.34'), false, `n=${n}: 낙폭 숫자 마스킹`);
    assert.equal(out.includes('9.99'), false, `n=${n}: 관측 밴드 사실도 마스킹`);
    assert.ok(out.includes('완전 마스킹'));
    assert.equal(out.includes('>관측 ' + n + '개월<'), false, `n=${n}: 관측 n개월 칩 없음`);
  }
  /* 12개월 이상 — 중립 기술통계·관측 밴드 사실을 병기하되 판정어는 없다. */
  const ok = SLA.slaViewHtml(fakeSla({ sample: { ...fakeSla().sample, n: 12, neutralStats: stats, observedBand: ['관측 밴드 이탈 사실 — 2027-01 관측값이 사전 밴드 밖'] } }));
  assert.ok(ok.includes('관측 12개월'));
  assert.equal(ok.includes('표본 축적 중'), false);
  assert.ok(ok.includes('중립 기술통계'));
  assert.ok(ok.includes('+13.37%'));
  assert.ok(ok.includes('관측 밴드 이탈 사실'));
  assert.equal(SLA.slaSampleMasked({ sample: { n: 11 } }), true);
  assert.equal(SLA.slaSampleMasked({ sample: { n: 12 } }), false);
  assert.equal(SLA.slaSampleLabel({ sample: { n: 5 } }), '표본 축적 중 5/12');
  assert.equal(SLA.slaSampleLabel({ sample: { n: 12 } }), '관측 12개월');
});

test('V46-03 판정어 영구 금지 — 승/패·이겼다/졌다·승률 등 단정 판정어가 렌더 HTML·SLA 블록에 없다', () => {
  const cases = [
    SLA.slaViewHtml(MCS),
    SLA.slaViewHtml(fakeSla()),
    SLA.slaViewHtml(fakeSla({ sample: { ...fakeSla().sample, n: 3 } })),
    SLA.slaViewHtml(fakeSla({ sample: { ...fakeSla().sample, n: 24, neutralStats: [{ label: '표본 기간 수익률', value: '+4.56%' }], observedBand: ['관측 밴드 이탈 사실'] } })),
    SLA.slaViewHtml(null),
  ];
  for (const out of cases) {
    const m = VERDICT_WORDS.exec(out);
    assert.equal(m, null, `판정어 금지 위반: ${m && m[0]}`);
  }
  const block = slice(app, '/* ---- V46-SLA-VIEW-START ---- */', '/* ---- V46-SLA-VIEW-END ---- */');
  assert.equal(VERDICT_WORDS.test(block), false, 'SLA 블록 소스에도 판정어 없음');
  /* 36/60개월 게이트 문구 — 36개월은 안전성 점검(승격 심사 아님). */
  const out = SLA.slaViewHtml(MCS);
  assert.ok(out.includes('승격 게이트'));
  assert.ok(out.includes('36개월'));
  assert.ok(out.includes('60개월'));
  assert.ok(out.includes('48'));
  assert.ok(out.includes('안전성 점검'));
});

/* ---------------- 3. 빈 상태 안전 렌더 ---------------- */

test('V46-04 로그 0건·빈 상태·자료 없음 안전 렌더 — undefined/NaN 없음', () => {
  const empty = SLA.slaViewHtml(null);
  assert.ok(empty.includes('읽기 전용'));
  assert.ok(empty.includes('자료가 없습니다'));
  assert.equal(empty.includes('undefined') || empty.includes('NaN'), false);
  for (const bad of [undefined, {}, { kind: KIND }]) {
    const out = SLA.slaViewHtml(bad);
    assert.ok(out.includes('sla-viewer'));
    assert.ok(out.includes('읽기 전용'));
    assert.equal(out.includes('undefined'), false, 'undefined 문자열 없음');
    assert.equal(out.includes('NaN'), false, 'NaN 문자열 없음');
    assert.ok(out.includes('기록 0건') || out.includes('자료가 없습니다'));
  }
  const noLogs = fakeSla({ live: { present: false, entryCount: 0, recent: [] }, hash: { status: 'pending' }, engine: null, evidence: null, macroSnapshots: [] });
  const out = SLA.slaViewHtml(noLogs);
  assert.ok(out.includes('기록 0건'));
  assert.ok(out.includes('>대기</b>'));
  assert.ok(out.includes('기준선만 있고 수집 기록 0건'));
  assert.ok(out.includes('스냅숏 없음'));
  assert.equal(out.includes('undefined') || out.includes('NaN'), false);
});

/* ---------------- 4. 해시·지연·O0 앵커·엔진 메타 ---------------- */

test('V46-05 해시 무결성 상태 표기 — 일치 / 불일치 / 대기 / 없음', () => {
  const base = fakeSla({ live: { entryCount: 24, recent: [], updatedAt: null } });
  const match = SLA.slaViewHtml({ ...base, hash: { status: 'match', checkedEntries: 24, currentSha256: 'a'.repeat(64), lastLoggedSha256: 'a'.repeat(64) } });
  assert.ok(match.includes('>일치<'));
  assert.ok(match.includes('== 최신 기록 sha256After'));
  assert.ok(match.includes('체인 24/24건'));
  assert.ok(match.includes('aaaaaaaa…aaaaaa'));

  const mismatch = SLA.slaViewHtml({ ...base, hash: { status: 'mismatch', checkedEntries: 23, brokenAt: 'current', currentSha256: 'b'.repeat(64), lastLoggedSha256: 'a'.repeat(64) } });
  assert.ok(mismatch.includes('>불일치<'));
  assert.ok(mismatch.includes('현재 data/backtest.json 해시가 최신 기록과 다름'));

  const brokeSeq = SLA.slaViewHtml({ ...base, hash: { status: 'mismatch', brokenAt: 17 } });
  assert.ok(brokeSeq.includes('seq 17 연결 불일치'));

  const pending = SLA.slaViewHtml({ ...base, hash: { status: 'pending' } });
  assert.ok(pending.includes('>대기<'));
  const none = SLA.slaViewHtml({ ...base, hash: { status: 'none' } });
  assert.ok(none.includes('>없음<'));
  assert.equal(SLA.slaHashLabel('match'), '일치');
  assert.equal(SLA.slaHashLabel('mismatch'), '불일치');
  assert.equal(SLA.slaHashLabel('pending'), '대기');
  assert.equal(SLA.slaHashLabel('none'), '없음');
});

test('V46-06 수집 지연·O0 앵커·최근 실행 요약 렌더 (합성 데이터)', () => {
  const sla = fakeSla({
    live: {
      present: true,
      entryCount: 24,
      updatedAt: '2026-12-26T22:36:41.660Z',
      recent24h: true,
      maxGapMin: 1285,
      gapsOver24h: 0,
      recent: [
        { seq: 23, at: '2026-12-26T22:36:41.660Z', event: 'schedule', workflow: 'update-data', commit: '5d85dc9', runId: '52018061488', buildLagMin: 8, cronLagMin: 37, changedCount: 4, result: '기록됨(성공)' },
        { seq: 17, at: '2026-12-24T02:10:59.939Z', event: 'workflow_dispatch', workflow: 'update-data', commit: '01cb6b9', runId: '51487830025', buildLagMin: 7, cronLagMin: null, changedCount: 5, result: '기록됨(성공)' },
      ],
    },
    o0: { scheduledSeal: '2027-01-01 08:30 KST', sealed: false, anchorPending: true, observationCount: 0 },
    evidence: { passed: true, codeCommit: 'e68257e', o0Approved: false, generatedAt: '2026-12-26T23:46:27.338Z', tests: [{ pass: 13, total: 13 }] },
    macroSnapshots: [{ month: '2026-12', attempt: 1, capturedAtLocal: '2026-12-17 14:43 KST', counts: { sources: 50, warnings: 0, missing: 0 } }],
  });
  const out = SLA.slaViewHtml(sla);
  assert.ok(out.includes('2026-12-27 07:36 KST'), 'UTC → KST 변환');
  assert.ok(out.includes('seq 23'));
  assert.ok(out.includes('update-data(schedule)'));
  assert.ok(out.includes('커밋 5d85dc9'));
  assert.ok(out.includes('기록됨(성공)'));
  assert.ok(out.includes('8분 (기록 − 빌드)'));
  assert.ok(out.includes('cron 예정 대비 +37분'));
  assert.ok(out.includes('수동</span>'), '수동 실행은 표에 수동 표시');
  assert.ok(out.includes('기록 간격 최대 21시간 25분'));
  assert.ok(out.includes('24시간 초과 공백 0회'));
  assert.ok(out.includes('XNYS 2026-12-31 정상 거래일'));
  assert.ok(out.includes('XKRX 2026-12-30 (연말 휴장일 → 직전 거래일)'));
  assert.ok(out.includes('2027-01-01 08:30 KST'));
  assert.ok(out.includes('현재 관측 0건 / anchor 대기'));
  assert.ok(out.includes('P0 증빙 passed true · o0Approved false'));
  assert.ok(out.includes('sources 50 · warnings 0 · missing 0'));
  assert.ok(out.includes('최근 수집 기록 2건 보기'));
  /* 최신 기록이 수동 실행이면 지연 줄에 수동 실행 안내 */
  const manual = SLA.slaViewHtml({ ...sla, live: { ...sla.live, recent: [sla.live.recent[1]] } });
  assert.ok(manual.includes('수동 실행'));
  assert.equal(app.includes('workflow_dispatch'), false, 'app.js 에 workflow_dispatch 문자열 없음(보유·금액 업로드 금지 문구)');
  /* 24시간 판정은 '지금 보는 때' 기준 — 번들에 적힌 recent24h 값에 매이지 않는다. */
  const at = Date.parse('2026-12-26T22:36:41.660Z');
  assert.ok(SLA.slaLiveHtml(sla, at + 23 * 3600e3).includes('최근 24시간 내 성공 있음'));
  assert.ok(SLA.slaLiveHtml(sla, at + 25 * 3600e3).includes('최근 24시간 초과 — 갱신 지연 가능'));
  /* 실패한 실행은 실패로 보인다. */
  const failed = SLA.slaLiveHtml({ ...sla, live: { ...sla.live, runs: { present: true, last: { at: '2026-12-27T22:05:00.000Z', outcome: 'failure', failedStep: '시험' }, lastOkAt: '2026-12-26T22:36:41.660Z', failuresLast14: 1 } } }, at + 24.5 * 3600e3);
  assert.ok(failed.includes('실패 — 시험'));
  assert.ok(failed.includes('최근 14회 중 실패 1회'));
  assert.ok(failed.includes('최근 24시간 초과'));
});

test('V46-06b O0 봉인 표시 — 두 원장이 모두 봉인돼야 봉인됨 · 하나면 부분 봉인 · 결측 월 계산', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sla-seal-'));
  try {
    fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'data/market-calendars.json'), path.join(tmp, 'data/market-calendars.json'));
    const put = (rel, o) => fs.writeFileSync(path.join(tmp, rel), JSON.stringify(o));
    const obs = (n, date) => Array.from({ length: n }, (_, i) => ({ observation: i, date, month: '2026-12' }));
    const r36 = (date, n = 1) => put('data/r36-shadow-log.json', { anchor: date ? { date } : null, observations: date ? obs(n, date) : [], observationCount: date ? n - 1 : 0 });
    const r39 = (date, n = 1) => put('data/r39-kr-c1-shadow-log.json', { baseline: { anchorMonth: '2026-12' }, anchor: date ? { date } : null, observations: date ? obs(n, date) : [], observationCount: date ? n - 1 : 0 });
    const at = new Date('2027-01-01T02:00:00Z');
    const state = () => { const d = buildSlaData({ root: tmp, now: at }); return { d, label: SLA.slaSealLabel(d.o0) }; };
    r36(null); r39(null);
    assert.equal(state().label, '대기');
    r39('2026-12-30');
    assert.equal(state().d.o0.sealed, false, '한 원장만으로 봉인됨이 되면 안 된다');
    assert.equal(state().label, '부분 봉인 1/2');
    r36('2026-12-31');
    assert.equal(state().label, '봉인됨');
    assert.deepEqual(state().d.sample.ledgers.map((l) => l.missingMonths), [0, 0], '방금 봉인했는데 결측 1개월로 표시되면 안 된다');
    r36('2026-12-29');
    assert.equal(state().label, '앵커 불일치');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  const led = (n) => ({ observations: Array.from({ length: n }, () => ({})) });
  const miss = (n, iso) => missingMonths({ ledger: led(n), now: new Date(iso) });
  assert.equal(miss(0, '2026-12-31T09:00:00Z'), 0, '12월이 끝나기 전');
  assert.equal(miss(0, '2027-01-02T00:00:00Z'), 0, '3일까지는 여유');
  assert.equal(miss(0, '2027-01-05T00:00:00Z'), 1, 'O0 를 놓쳤다');
  assert.equal(miss(1, '2027-01-31T00:00:00Z'), 0);
  assert.equal(miss(1, '2027-02-05T00:00:00Z'), 1, '1월 관측을 놓쳤다');
  assert.equal(miss(3, '2027-03-05T00:00:00Z'), 0);
});

test('V46-07 현재 번들(app/sla-data.js) 렌더 — 표본·앵커·해시·원장·엔진 메타가 실제 데이터와 맞다', () => {
  /* app/sla-data.js 는 update-data 워크플로가 다시 만들지 않으므로 live-update-log.json 보다 1건 이상 뒤처질 수 있다
   * (update-data 가 build_sla.mjs 를 아직 안 돌려도 깨지지 않게) — 번들 자신의 값(MCS)으로만 대조하고,
   * 원본 로그와의 개수·최신 seq 일치는 V46-08 에서 실제 data/live-update-log.json 으로 검증한다. */
  const out = SLA.slaViewHtml(MCS);
  assert.ok(out.includes('판정 이력 · 운영 무결성(SLA)'));
  assert.ok(out.includes('읽기 전용'));
  assert.ok(out.includes(`표본 축적 중 ${MCS.sample.n}/12`) || out.includes(`관측 ${MCS.sample.n}개월`));
  assert.ok(out.includes('XNYS ' + MCS.anchors.XNYS.lastSession));
  assert.ok(out.includes('XKRX ' + MCS.anchors.XKRX.lastSession));
  assert.ok(out.includes('2027-01-01 08:30 KST'));
  /* 2026-12-27(P0-A2) — 봉인 뒤에 번들이 다시 만들어지면(o0.sealed=true) 표시가 'anchor 기록됨'이 된다. */
  assert.ok(out.includes(MCS.o0 && MCS.o0.sealed ? 'anchor 기록됨' : 'anchor 대기'));
  assert.ok(out.includes('해시 무결성'));
  assert.ok(out.includes(SLA.slaHashLabel(MCS.hash.status)));
  assert.ok(out.includes(`앱 캐시 ${MCS.engine.cache}`));
  assert.ok(out.includes('36R 전진 섀도우'));
  assert.ok(out.includes('39R 한국 C1 섀도우'));
  assert.ok(out.includes('사전 합의 관측 밴드'));
  assert.ok(out.includes('중립 기술통계') === false || MCS.sample.n >= 12);
  assert.equal(out.includes('undefined') || out.includes('NaN'), false);
  assert.equal(VERDICT_WORDS.test(out), false);
  if (MCS.live.recent.length) {
    const latest = MCS.live.recent[0];
    assert.ok(out.includes(SLA.slaKst(latest.at)), '실제 최신 수집 시각(KST)');
    assert.ok(out.includes('seq ' + latest.seq));
  }
});

/* ---------------- 5. 생성기(build_sla.mjs) 파생 계산·읽기 전용 ---------------- */

test('V46-08 생성기 파생 계산 — cron 지연·월 마지막 거래일·앵커·해시 체인·읽기 전용(원본 무수정)', () => {
  const cal = readJSON('data/market-calendars.json');
  assert.equal(lastSessionOfMonth(cal, 'XKRX', 2026, 12).date, '2026-12-30');
  assert.equal(lastSessionOfMonth(cal, 'XKRX', 2026, 12).monthEndHoliday, true);
  assert.equal(lastSessionOfMonth(cal, 'XNYS', 2026, 12).date, '2026-12-31');
  assert.equal(lastSessionOfMonth(cal, 'XNYS', 2026, 12).monthEndHoliday, false);
  const anchors = buildAnchors(cal, '2026-12');
  assert.equal(anchors.XNYS.lastSession, '2026-12-31');
  assert.equal(anchors.XKRX.lastSession, '2026-12-30');
  assert.ok(anchors.XNYS.note.includes('정상 거래일'));
  assert.ok(anchors.XKRX.note.includes('연말 휴장'));
  /* 2026-12-26T22:36:41Z → cron 슬롯 22:00Z → +37분 */
  const slot = cronSlotBefore('2026-12-26T22:36:41.660Z');
  assert.equal(new Date(slot).toISOString(), '2026-12-26T22:00:00.000Z');
  assert.equal(Math.round((Date.parse('2026-12-26T22:36:41.660Z') - slot) / 60000), 37);
  assert.equal(cronSlotBefore('2026-12-26T08:12:29.132Z').valueOf(), Date.UTC(2026, 11, 26, 7, 30));

  /* 임시 루트 사본으로 생성기 동작 확인 — 원본 파일은 바이트 단위로 그대로다. */
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sla-v46-'));
  try {
    const files = [
      'data/live-update-log.json',
      'data/r36-shadow-log.json',
      'data/r39-kr-c1-shadow-log.json',
      'data/r36-l0-band.json',
      'data/market-calendars.json',
      'data/roadmap-90-p0-evidence.json',
      'data/backtest.json',
      'data/cycle.json',
      'app/sw.js',
      'app/engine.bundle.js',
    ];
    for (const rel of files) {
      fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
      fs.copyFileSync(path.join(ROOT, rel), path.join(tmp, rel));
    }
    fs.mkdirSync(path.join(tmp, 'data/macro-snapshots'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'data/macro-snapshots/2026-12.json'), path.join(tmp, 'data/macro-snapshots/2026-12.json'));
    const before = Object.fromEntries(files.map((rel) => [rel, shaBuf(fs.readFileSync(path.join(tmp, rel)))]));
    const d = buildSlaData({ root: tmp, now: new Date('2026-12-27T00:00:00.000Z') });
    const after = Object.fromEntries(files.map((rel) => [rel, shaBuf(fs.readFileSync(path.join(tmp, rel)))]));
    assert.deepEqual(after, before, 'buildSlaData 는 원본 파일을 쓰지 않는다(읽기 전용)');
    assert.equal(d.kind, KIND);
    /* update-data 가 로그를 한 건 더 쌓아도 깨지지 않게 — 개수·최신 seq·체크 건수는 실제 live-update-log.json 에서 파생한다. */
    const liveLog = readJSON('data/live-update-log.json');
    const logEntries = liveLog.entries;
    assert.ok(logEntries.length >= 1, 'live-update-log 에 항목이 1건 이상 있다');
    const lastEntry = logEntries[logEntries.length - 1];
    const lastAtMs = Date.parse(lastEntry.at);
    const expectedBuildLagMin = Math.round((lastAtMs - Date.parse(lastEntry.builtAtAfter)) / 60000);
    const expectedCronLagMin = lastEntry.event === 'schedule' ? Math.round((lastAtMs - cronSlotBefore(lastEntry.at)) / 60000) : null;
    assert.equal(d.live.entryCount, logEntries.length);
    assert.equal(d.live.latestSeq, lastEntry.seq ?? logEntries.length - 1);
    assert.equal(d.live.recent[0].buildLagMin, expectedBuildLagMin);
    assert.equal(d.live.recent[0].cronLagMin, expectedCronLagMin);
    assert.equal(d.live.recent[0].result, '기록됨(성공)');
    assert.equal(d.hash.status, 'match');
    assert.equal(d.hash.checkedEntries, logEntries.length);
    /* 지연 계산식은 실제 로그 값과 무관한 고정 시나리오로도 확인한다(2026-12-26T22:36:41Z → 빌드 8분·cron +37분). */
    const fixedRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sla-v46-fixed-'));
    try {
      fs.mkdirSync(path.join(fixedRoot, 'data'), { recursive: true });
      fs.writeFileSync(
        path.join(fixedRoot, 'data/live-update-log.json'),
        JSON.stringify({
          kind: 'live-update-log',
          baseline: { file: 'data/backtest.json', sha256: '0'.repeat(64), builtAt: '2026-12-26T00:00:00.000Z' },
          entries: [
            {
              seq: 23,
              at: '2026-12-26T22:36:41.660Z',
              event: 'schedule',
              workflow: 'update-data',
              commit: '5d85dc9',
              runId: '52018061488',
              builtAtAfter: '2026-12-26T22:28:33.603Z',
              changed: ['data/backtest.json'],
              files: [{ file: 'data/backtest.json', sha256Before: '0'.repeat(64), sha256After: '1'.repeat(64) }],
            },
          ],
        }),
      );
      const fixed = buildSlaData({ root: fixedRoot, now: new Date('2026-12-27T00:00:00.000Z') });
      assert.equal(fixed.live.entryCount, 1);
      assert.equal(fixed.live.latestSeq, 23);
      assert.equal(fixed.live.recent[0].buildLagMin, 8);
      assert.equal(fixed.live.recent[0].cronLagMin, 37);
      assert.equal(fixed.live.recent[0].result, '기록됨(성공)');
    } finally {
      fs.rmSync(fixedRoot, { recursive: true, force: true });
    }
    assert.equal(d.anchors.XKRX.lastSession, '2026-12-30');
    assert.equal(d.sample.gate.interimMonths, 36);
    assert.equal(d.sample.gate.maxMonths, 60);
    assert.equal(d.engine.cache, /const CACHE = '([^']+)'/.exec(read('app/sw.js'))[1]);
    assert.ok(d.macroSnapshots.length >= 1);
    assert.ok(renderSlaScript(d).startsWith('/* 자동 생성 파일'));

    /* 현재 data/backtest.json 이 마지막 기록과 다르면 불일치(mismatch). */
    fs.appendFileSync(path.join(tmp, 'data/backtest.json'), '\n');
    assert.equal(buildSlaData({ root: tmp }).hash.status, 'mismatch');
    assert.equal(buildSlaData({ root: tmp }).hash.brokenAt, 'current');

    /* 수집 기록 0건 → 대기(pending) */
    const log = JSON.parse(fs.readFileSync(path.join(tmp, 'data/live-update-log.json'), 'utf8'));
    fs.writeFileSync(path.join(tmp, 'data/live-update-log.json'), JSON.stringify({ ...log, entries: [] }));
    assert.equal(buildSlaData({ root: tmp }).hash.status, 'pending');

    /* 로그 없음 → 없음(none) */
    fs.rmSync(path.join(tmp, 'data/live-update-log.json'));
    const none = buildSlaData({ root: tmp });
    assert.equal(none.hash.status, 'none');
    assert.equal(none.live.entryCount, 0);
    assert.equal(none.live.recent.length, 0);
    assert.equal(SLA.slaViewHtml(none).includes('undefined'), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

/* ---------------- 6. O0 출력 불변 ---------------- */

test('V46-09 O0 출력 불변 — TAB1_GOLDEN_SHA · 엔진/전략 코어 해시 그대로', () => {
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
  assert.equal(sha(JSON.stringify(out)), 'fce4dadfbe41692ba30b4c930a2bae74a5f001b6089260be0352c3a8383164ec', '1번 탭 실전 엔진·비중·주문 불변');

  const ENGINE_SHA = {
    'engine/model.js': '8b081d4a03cb19a021a2f7e44ae6235e90fdc68d08915aa999840f4fb42cf259',
    'engine/scoring.js': '01ece21b020a200133c1656d1a09f53e7529c89c636e3d446567a526b6b61c2b',
    'engine/gates.js': '87729c7c61811a4c222d8f7f2c1c3c01cb50515d91c6b51b6449a4495dd7402d',
    'engine/portfolio.js': '754ac52d8f6497c0e451ab6c75bf3ceceda37af78dceae572136e2d1c99c8d5e',
    'engine/index.js': 'b21432818a45f5733567ddbc12cc605e71c14524bfd2a1e68d8515408499043a',
    'engine/cycle.js': 'fdf65b81ed1873b3480d0b37e857a18e0f0c208c625816311a7c6e27dc029246',
    'engine/filters.js': 'f1834d881a35a3e9be4ef0b72e15e9c8301ec00b953dd4fdc7522127bd41b882',
    'engine/state-machine.js': '1035d2cbc6a7f1a1cdf5ec5ea8b91536d0bb79bd94f28e3710761eccc6c60ef8',
    'engine/backtest.js': '17ecf3af3a80bc9c50c75011ec08138bb1103caf88d704d9f58a52d9d0496082',
  };
  for (const [rel, want] of Object.entries(ENGINE_SHA)) assert.equal(sha(read(rel)), want, `${rel} 해시 변경`);

  /* 전략 코어·목표 비중 불변 */
  const core = slice(app, '/* ---- STRATEGY-PRESET-CORE-START ---- */', '/* ---- STRATEGY-PRESET-CORE-END ---- */');
  assert.equal(sha(core), 'd74e328884b12df52f6fdd952fe3633f67b78a315c098768da158f3ac25f0d11', 'STRATEGY-PRESET-CORE 불변');
  const planSrc = slice(app, '  function presetBuildOrderPlan(opts) {', '  /** 전략 규칙 문구');
  assert.equal(sha(planSrc), '4c21e08f2ef85966ff342d6c340a9cce0481804fde2a0d5b7e2a227990089e51', 'presetBuildOrderPlan 불변');
  const MCB = loadGlobal('app/backtest-data.js', 'MCB');
  const CORE = loadAccrual(app);
  const mce = {
    filters: { applyRiskyCap },
    portfolio: { enforceCycleCap },
  };
  const round = (w) => Object.fromEntries(Object.keys(w).sort().map((k) => [k, Math.round(w[k] * 10000) / 10000]));
  const got = {};
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const t = CORE.presetComputeTargets({ presetId: 'allstatic-def10-k75', accountId: id, mcb: MCB, verdictMonth: '2026-11', l0Weights: {}, mce });
    got['allstatic/' + id] = { strategy: t.strategy, bandPp: t.bandPp, weights: round(t.weights) };
  }
  const dk = CORE.presetComputeTargets({ presetId: 'dual-k75', accountId: 'kospi-isa', mcb: MCB, verdictMonth: '2026-11', l0Weights: { '069500': 40, '091160': 20 }, mce });
  got['dual/kospi-isa'] = { strategy: dk.strategy, bandPp: dk.bandPp, weights: round(dk.weights) };
  assert.equal(sha(JSON.stringify(got)), 'dd2a61bf71425536a1e624a633249a9d7e09dc745066f864fb64bf1258930d75', '목표 비중 골든 불변');

  /* SLA 뷰어는 읽기 전용 — 저장·주문·엔진 호출이 없다(마커 블록 안에 쓰기·fetch 없음). */
  const block = slice(app, '/* ---- V46-SLA-VIEW-START ---- */', '/* ---- V46-SLA-VIEW-END ---- */');
  assert.equal(/localStorage|saveState|fetch\s*\(|XMLHttpRequest|document\./.test(block), false, 'SLA 블록은 상태·저장소·DOM 을 건드리지 않는다');
  assert.equal(block.includes('MCE.'), false, 'SLA 블록은 엔진을 호출하지 않는다');
  assert.equal(block.includes('QUOTES'), false, 'SLA 블록은 주문 기준가 경로를 건드리지 않는다');
  assert.equal(block.includes('holdingsFor'), false);
  assert.ok(app.includes('var SLA = window.MCS || null;'));
});

/* ---------------- 7. 백업 모달 버튼 3개 정렬 ---------------- */

test('V46-10 백업 모달 버튼 3개 — 390px 한 줄·글자 잘림 방지(라벨·CSS)', () => {
  const modal = slice(app, '  function backupModalHtml() {', '  function openBackupModal() {');
  /* 눈에 보이는 버튼 라벨 3개 — 세 번째는 '되돌리기'로 짧게(전체 문구는 title·aria-label 로 보존). */
  assert.ok(modal.includes('data-x="backup-export">JSON 내보내기</button>'));
  assert.ok(modal.includes('for="backup-file">JSON 불러오기</label>'));
  assert.ok(modal.includes('data-x="backup-undo" title="이전 상태로 되돌리기'));
  assert.ok(modal.includes('>되돌리기</button>'));
  assert.equal(modal.includes('>이전 상태로 되돌리기</button>'), false, '긴 라벨은 더 이상 버튼 본문에 없다');
  assert.ok(modal.includes('aria-label="이전 상태로 되돌리기"'));

  const actionsRule = /\.backup-actions\s*\{([^}]*)\}/.exec(css);
  const btnRule = /\.backup-actions\s+\.btn\s*\{([^}]*)\}/.exec(css);
  assert.ok(actionsRule && btnRule, 'CSS 규칙 존재');
  assert.match(actionsRule[1], /flex-wrap:\s*nowrap/);
  assert.match(actionsRule[1], /gap:\s*6px/);
  assert.match(btnRule[1], /min-width:\s*0/);
  assert.match(btnRule[1], /white-space:\s*nowrap/);
  assert.match(btnRule[1], /flex:\s*1\s+1\s+auto/);
  assert.match(btnRule[1], /overflow:\s*hidden/);
  assert.match(btnRule[1], /text-overflow:\s*ellipsis/);
  const fsMatch = /font-size:\s*([\d.]+)px/.exec(btnRule[1]);
  assert.ok(fsMatch && Number(fsMatch[1]) <= 12.5, '작은 화면에서 버튼 글자는 12.5px 이하');

  /* 390px 뷰포트: .sheet 좌우 패딩 20px×2 → 내용 폭 350px. 세 버튼 최소 폭 합 + 간격 2×6px ≤ 350px 여유. */
  const sheetPad = 40;
  const contentW = 390 - sheetPad;
  const fontPx = Number(fsMatch[1]);
  const padX = 8 * 2;
  const labels = ['JSON 내보내기', 'JSON 불러오기', '되돌리기'];
  const widthOf = (s) => [...s].reduce((w, ch) => w + (/[\u3131-\uD79D]/.test(ch) ? fontPx : fontPx * 0.62), 0);
  const minTotal = labels.reduce((sum, l) => sum + widthOf(l) + padX, 0) + 6 * (labels.length - 1);
  assert.ok(minTotal <= contentW, `390px 모달 내용 폭 ${contentW}px 안에 세 버튼 최소 폭 합 ${minTotal.toFixed(1)}px`);
  assert.ok(contentW - minTotal >= 30, '오른쪽 여유 30px 이상');
});

/* ---------------- 8. 정적 배선 ---------------- */

test('V46-11 정적 배선 — index.html·sw.js(v46·sla-data.js)·app.js·CSS', () => {
  assert.ok(html.includes('<script src="sla-data.js"></script>'));
  assert.ok(html.indexOf('sla-data.js') < html.indexOf('app.js'));
  assert.match(sw, /const CACHE = 'macro-cycle-v\d+';/);
  assert.ok(sw.includes("'./sla-data.js'"));
  const assets = /const ASSETS = \[([^\]]*)\];/.exec(sw)?.[1] || '';
  const dataAssets = /const DATA_ASSETS = \[([^\]]*)\];/.exec(sw)?.[1] || '';
  assert.ok(assets.includes("'./sla-data.js'"), 'ASSETS 에 sla-data.js');
  assert.ok(dataAssets.includes("'./sla-data.js'"), 'DATA_ASSETS 에 sla-data.js');
  assert.ok(sw.includes('v46 3-3'));
  assert.ok(sw.includes('되돌리기'));

  assert.ok(app.includes('var SLA = window.MCS || null;'));
  const sections = slice(app, '  function sectionsHtml() {', '  function hideExecUx() {');
  assert.equal((sections.match(/slaViewHtml\(SLA\)/g) || []).length >= 1, true, 'sectionsHtml 에 SLA 카드');
  assert.ok(sections.includes('slaCard'));
  const narrow = /if \(!wide\) \{[\s\S]*?return ([^;]*);/.exec(sections)?.[1] || '';
  assert.ok(narrow.includes('slaCard'), '모바일 1열 맨 아래에도 SLA 카드');
  const wideRet = sections.slice(sections.indexOf("'<div class=\"sec-cols\">'"));
  assert.ok(wideRet.includes('slaCard'), '와이드 2열 아래에도 SLA 카드');
  assert.ok(app.includes('<details class="sla-details">'));
  assert.ok(app.includes('id="sla-viewer"'));
  assert.ok(app.includes('읽기 전용'));

  for (const cls of ['.sec-sla {', '.sla-details > summary', '.sla-ro {', '.sla-body {', '.sla-block {', '.sla-h {', '.sla-chip {', '.sla-chip.mask {', '.sla-note {', '.sla-list {', '.sla-kv {', '.sla-tbl-wrap {', '.sla-tbl {', '.sla-foot {']) {
    assert.ok(css.includes(cls), `CSS ${cls}`);
  }
  /* 표(table)를 펼쳐도 페이지가 가로로 넘치지 않게: 그리드 열 minmax(0,1fr) + 블록 min-width:0 + 랩 overflow-x:auto. */
  assert.match(css, /\.sla-body\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(css, /\.sla-block\s*\{[^}]*min-width:\s*0/);
  assert.match(css, /\.sla-tbl-wrap\s*\{[^}]*overflow-x:\s*auto/);
});
