/**
 * 로드맵 90 · 3단계(공식 사후 라벨 기반 정량 채점) 테스트
 *
 * 고정하는 것
 *  - 라벨 등록부(data/cycle-labels.json)가 **실제 공식 출처**만 담고, 잠정/미설정을 숨기지 않는다.
 *    미국 NBER 2020-02 정점·2020-04 저점, 한국 2026-12-30 국가데이터처 발표(제11순환기 정점
 *    2017-11 수정·확정·제12순환기 저점 2020-05 확정·제12순환기 정점 2022-09 잠정),
 *    제12순환기 다음 저점(제13순환기 시작)은 **미설정** — 추측 날짜를 넣지 않는다.
 *  - 전환 사건 정의가 엔진 규칙과 어긋나지 않는다(경기 방향 = classifySides 의 gSide).
 *  - 일대일 매칭(±3개월, 같은 방향, 최근접)과 지표 산식(탐지율·F1·오경보/연·시차·미확정).
 *  - §7.7 최소 검증량(정점·저점 각 2회·순환기 2개·하나 빼기) 판정.
 *  - 실행기가 **점수를 내지 않고**, 미국은 'G1 인증 근거 아님', 한국은 'K-Rev 참고 등급'으로 표기한다.
 *  - 보호 대상 파일(data/backtest.json·data/cycle.json·원장·달력·P0 증빙·app/*)은 읽지도 쓰지도 않는다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { classifySides, monthIndexOf } from '../engine/cycle.js';
import { loadLabels, validateLabels, labelEvents, labelsInWindow, cyclesInWindow, LABELS_REL_PATH } from '../tools/lib/step3-labels.mjs';
import {
  directionSeries,
  eventsFromDirection,
  eventsFromSeason,
  eventsFromWinter,
  matchOneToOne,
  unconfirmedStats,
  scoreModel,
  minVerificationCheck,
  VARIANTS,
} from '../tools/lib/step3-score.mjs';
import { runStep3 } from '../tools/roadmap90_step3.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const labels = loadLabels(ROOT);
const sha = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');

const PROTECTED = [
  'data/backtest.json',
  'data/cycle.json',
  'data/r36-shadow-log.json',
  'data/r39-kr-c1-shadow-log.json',
  'data/market-calendars.json',
  'data/roadmap-90-p0-evidence.json',
];
const PROTECTED_APP = fs.readdirSync(path.join(ROOT, 'app')).filter((f) => fs.statSync(path.join(ROOT, 'app', f)).isFile()).map((f) => `app/${f}`);

/* ---------- 합성 시계열 도구 ---------- */
const mkRows = (gValues, { i = 1.2, start = '2016-12', season = null, status = 'confirmed' } = {}) => {
  const a = monthIndexOf(start);
  return gValues.map((g, k) => {
    const mi = a + k;
    return {
      m: `${Math.floor(mi / 12)}-${String((mi % 12) + 1).padStart(2, '0')}`,
      g,
      i: g == null ? null : i,
      nfci: -0.2,
      r: 0,
      pivot: false,
      rawSeason: g == null ? null : 'summer',
      season: season ?? (g == null ? null : 'summer'),
      status: g == null ? 'hold' : status,
      strength: g == null ? null : 'strong',
      confirmable: g != null,
      exportAxisExcluded: false,
      concentrationBlocked: false,
      parts: {},
      effectiveWeights: {},
      blockCoverage: {},
    };
  });
};
const label = (month, type) => ({ month, type, dir: type === 'peak' ? 'down' : 'up', status: 'confirmed', announced: null });

/* ------------------------------------------------------------------ *
 * 1. 라벨 등록부 — 실제 출처·잠정·미설정
 * ------------------------------------------------------------------ */

test('라벨 등록부: 스키마·출처·무결성 오류 0', () => {
  assert.equal(labels.schema, 'macro-cycle-labels/v1');
  const findings = validateLabels(labels);
  assert.deepEqual(findings.filter((f) => f.severity === 'error'), []);
  assert.ok(fs.existsSync(path.join(ROOT, LABELS_REL_PATH)));
  for (const src of [...labels.us.sources, ...labels.kr.sources]) {
    assert.match(src.url, /^https:\/\//, `${src.id} 공식 출처 URL`);
    assert.match(src.quote, /\S/, `${src.id} 원문 인용`);
    assert.match(src.accessed, /^\d{4}-\d{2}-\d{2}$/, `${src.id} 접근일`);
  }
  /* 2026-12-30 보도자료(S4)가 등록되어 있다 — 이전 3건은 2026-12-17 조회 그대로 */
  for (const id of ['S1', 'S2', 'S3']) assert.equal(labels.kr.sources.find((s) => s.id === id).accessed, '2026-12-17');
  const s4 = labels.kr.sources.find((s) => s.id === 'S4');
  assert.ok(s4, 'S4(2026-12-30 발표) 출처');
  assert.equal(s4.accessed, '2026-12-31');
  assert.equal(s4.announcementDate, '2026-12-30');
  assert.match(s4.url, /list_no=448737/);
  assert.match(s4.quote, /2022년 9월/);
  assert.match(s4.quote, /2017년 11월/);
  assert.equal(labels.version, '1.1.0');
});

test('미국 라벨: NBER 표의 정점·저점 쌍과 발표일이 그대로 있다', () => {
  const us = labels.us;
  assert.match(us.authority, /NBER/);
  const tp = Object.fromEntries(us.turningPoints.map((x) => [x.peak, x.trough]));
  assert.equal(tp['2007-12'], '2009-06');
  assert.equal(tp['2020-02'], '2020-04');
  assert.equal(tp['2001-03'], '2001-11');
  const last = us.turningPoints.at(-1);
  assert.equal(last.peakAnnounced, '2020-06-08');
  assert.equal(last.troughAnnounced, '2021-07-19');
  assert.deepEqual(us.status.provisional, [], 'NBER 은 잠정 제도를 쓰지 않는다');
  assert.equal(us.latest.month, '2020-04');
});

test('한국 라벨: 잠정·확정·미설정을 구분하고 순환기 사슬이 이어진다', () => {
  const kr = labels.kr;
  assert.match(kr.authority, /국가데이터처/);
  const c11 = kr.cycles.find((c) => c.cycle === 11);
  assert.equal(c11.trough, '2013-03');
  assert.equal(c11.peak, '2017-11', '2026-12-30 발표로 2017-09(잠정) → 2017-11 수정·확정');
  assert.equal(c11.troughEnd, '2020-05');
  assert.equal(c11.status.peak, 'confirmed', '2017-11 정점은 확정');
  assert.equal(c11.status.troughEnd, 'confirmed', '2020-05 저점은 확정');
  const c12 = kr.cycles.find((c) => c.cycle === 12);
  assert.equal(c12.trough, '2020-05');
  assert.equal(c12.status.trough, 'confirmed', '제12순환기 시작 저점 2020-05 확정');
  assert.equal(c12.peak, '2022-09', '제12순환기 정점 2022-09 잠정');
  assert.equal(c12.status.peak, 'provisional');
  assert.equal(c12.troughEnd, null, '다음 저점은 아직 미설정 — 날짜를 지어내지 않는다');
  assert.equal(c12.status.troughEnd, 'not_set');
  const c10 = kr.cycles.find((c) => c.cycle === 10);
  assert.equal(c10.status.peak, 'confirmed', '2011-08 은 2019-09-20 에 확정');
  assert.equal(c10.status.troughEnd, 'confirmed', '2013-03 은 2019-09-20 에 확정');
  for (let i = 1; i < kr.cycles.length; i += 1) assert.equal(kr.cycles[i].trough, kr.cycles[i - 1].troughEnd, '저점 → 정점 → 다음 저점 사슬');
});

test('한국 제12순환기 정점은 2022-09 잠정 설정 · 다음 저점은 미설정 — 날짜를 지어내지 않는다', () => {
  const open = labels.kr.openCycle;
  assert.equal(open.peak, '2022-09', '2026-12-30 발표로 설정된 잠정 정점');
  assert.equal(open.peakStatus, 'provisional');
  assert.equal(open.peakAnnounced, '2026-12-30');
  assert.equal(open.troughEnd, null, '미설정 다음 저점에 날짜를 넣지 않는다');
  assert.equal(open.troughEndStatus, 'not_set');
  assert.equal(open.expansionMonths, 28);
  assert.match(open.currentPhaseNote, /판단.*유보|유보/);
  assert.ok(labels.kr.sources.some((s) => s.id === 'S4' && /2022년 9월/.test(s.quote)));
});

test('labelEvents: 미국 12건 · 한국 22건, 겹치는 월은 한 건으로 센다', () => {
  const us = labelEvents(labels, { country: 'US' });
  const kr = labelEvents(labels, { country: 'KR' });
  assert.equal(us.length, labels.us.turningPoints.length * 2);
  assert.equal(kr.length, labels.kr.cycles.reduce((n, c) => n + (c.peak ? 1 : 0) + (c.troughEnd ? 1 : 0), 0));
  assert.equal(kr.length, 23, '제11순환기 2건 + 제12순환기 정점 1건 추가');
  const may2020 = kr.filter((e) => e.month === '2020-05');
  assert.equal(may2020.length, 1, '2020-05 는 제11순환기 끝이자 제12순환기 시작 — 한 건');
  assert.equal(may2020[0].status, 'confirmed', '2026-12-30 확정');
  assert.equal(kr.find((e) => e.month === '2017-11')?.status, 'confirmed');
  assert.equal(kr.find((e) => e.month === '2017-11')?.type, 'peak');
  assert.equal(kr.find((e) => e.month === '2022-09')?.status, 'provisional');
  assert.equal(kr.find((e) => e.month === '2017-09'), undefined, '2017-09 은 공식 라벨이 아니다');
});

test('labelsInWindow: 창 경계에서 ±매칭창이 잘리는 라벨은 검증 대상에서 뺀다', () => {
  const evs = labelEvents(labels, { country: 'US' });
  const w = { start: '2016-12', end: '2026-11', matchWindowMonths: 3 };
  const got = labelsInWindow(evs, w);
  assert.deepEqual(got.eligible.map((e) => e.month), ['2020-02', '2020-04']);
  assert.ok(got.excluded.every((e) => e.reason === 'window_start_margin' || e.reason === 'window_end_margin'));
  const narrow = labelsInWindow(evs, { start: '2001-01', end: '2010-12', matchWindowMonths: 3 });
  assert.deepEqual(narrow.eligible.map((e) => e.month), ['2001-11', '2007-12', '2009-06'], '2001-03 은 시작 경계에서 3개월 여유가 없어 제외');
  assert.equal(narrow.excluded.find((e) => e.month === '2001-03')?.reason, 'window_start_margin');
});

/* ------------------------------------------------------------------ *
 * 2. 사건 정의 — 엔진 규칙과의 등가성
 * ------------------------------------------------------------------ */

test('directionSeries 는 엔진 classifySides 의 gSide 와 같다', () => {
  const gs = [0.4, 0.2, 0.1, -0.05, -0.2, -0.4, -0.1, 0.16, 0.3, null, 0.02, -0.05, -0.2, null, -0.5];
  const rows = gs.map((g, k) => ({ m: `20${20 + Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`, g, i: 1.2, nfci: 0, r: 0, pivot: false }));
  const engine = classifySides(rows).map((r) => r.gSide);
  assert.deepEqual(directionSeries(rows), engine);
});

test('eventsFromDirection: 방향이 바뀐 달만 세고, 결측월에는 방향을 바꾸지 않는다', () => {
  const rows = mkRows([0.4, 0.3, -0.2, -0.4, null, -0.3, 0.2, 0.5, 0.1]);
  const ev = eventsFromDirection(rows);
  assert.deepEqual(ev.map((e) => `${e.month}:${e.dir}`), ['2017-02:down', '2017-06:up']);
  assert.equal(ev[0].prevDir, 'up');
});

test('eventsFromDirection minRunMonths=2 는 한 달짜리 뒤집힘을 버리고, 탐지일을 둘째 달로 기록한다', () => {
  const rows = mkRows([0.4, -0.2, 0.3, -0.2, -0.3, -0.4]);
  const all = eventsFromDirection(rows);
  const kept = eventsFromDirection(rows, { minRunMonths: 2 });
  assert.deepEqual(all.map((e) => `${e.month}:${e.dir}`), ['2017-01:down', '2017-02:up', '2017-03:down']);
  /* 2017-03 하강은 2017-04(-0.3)까지 이어져 확인됐다 → 사건월은 판단 가능 시점인 2017-04.
   * 첫 달(2017-03)로 소급하지 않는다(v34 재검수 3-②). */
  assert.deepEqual(kept.map((e) => `${e.month}:${e.dir}`), ['2017-04:down'], '1개월짜리 하강·상승은 버리고, 2개월 지속된 하강은 둘째 달에 기록');
  assert.equal(kept[0].signalMonth, '2017-03', '신호가 처음 나타난 달은 별도로 남긴다(탐지일 아님)');
  assert.equal(kept[0].runMonths, 2);
});

/* ------------------------------------------------------------------ *
 * v34 재검수 3 — A2 채점 시차 오류 회귀 테스트
 *  ① 둘째 달이 결측이면 연속 확인으로 세지 않는다.
 *  ② 두 달이 유효해도 탐지일은 첫 달로 소급하지 않고 둘째 달(판단 가능 시점)로 기록한다.
 * 수정 전 코드(eventsFromDirection 이 히스테리시스로 결측월을 이어 세고 첫 달을 사건월로 쓰던 구현)에서는
 * 이 두 테스트가 실패한다 — docs/roadmap-90-testlogs/before-v34-a2.txt 참고.
 * ------------------------------------------------------------------ */
test('A2 회귀① 둘째 달이 결측이면 2개월 연속 확인으로 세지 않는다', () => {
  /* 2017-01 상승 → 2017-02 하강 신호, 2017-03 은 g 결측(직전 방향 유지) → 확인 불가 */
  const rows = mkRows([0.4, -0.2, null, -0.1]);
  const a2 = eventsFromDirection(rows, { minRunMonths: 2 });
  assert.deepEqual(a2.map((e) => e.month), [], '둘째 달(2017-03) 자료가 없으므로 2017-02 하강은 확인된 전환 아님');
  /* 결측월이 없는 같은 입력은 확인된다 — 결측만 원인임을 보인다 */
  const rows2 = mkRows([0.4, -0.2, -0.1, -0.1]);
  assert.deepEqual(eventsFromDirection(rows2, { minRunMonths: 2 }).map((e) => e.month), ['2017-02']);
});

test('A2 회귀② 두 달 유효 시 탐지일은 둘째 달(판단 가능 시점)이고 첫 달로 소급하지 않는다', () => {
  const rows = mkRows([0.4, 0.3, -0.25, -0.35, -0.4]);
  const a2 = eventsFromDirection(rows, { minRunMonths: 2 });
  assert.equal(a2.length, 1);
  assert.equal(a2[0].signalMonth, '2017-02', '하강 신호가 처음 나온 달');
  assert.equal(a2[0].month, '2017-03', '2개월째 값까지 본 뒤에야 판단 가능');
  assert.equal(a2[0].index, 3, '매칭·시차는 둘째 달 위치로 계산');
  /* 매칭도 둘째 달 기준 — 2017-02 라벨과 ±3 안에서 2017-03 사건이 잡히고 시차는 +1개월 */
  const matched = matchOneToOne(a2, [{ month: '2017-02', dir: 'down', type: 'peak' }], { windowMonths: 3, startIndex: monthIndexOf(rows[0].m) });
  assert.equal(matched.matches.length, 1);
  assert.equal(matched.matches[0].diffMonths, 1);
});

test('eventsFromSeason 은 확장↔비확장 전환만 센다(여름→봄 같은 같은 편 전환은 제외)', () => {
  const rows = [
    { m: '2020-01', season: 'summer' },
    { m: '2020-02', season: 'spring' },
    { m: '2020-03', season: 'autumn' },
    { m: '2020-04', season: 'winter' },
    { m: '2020-05', season: 'summer' },
  ];
  const ev = eventsFromSeason(rows);
  assert.deepEqual(ev.map((e) => `${e.month}:${e.dir}`), ['2020-03:down', '2020-05:up']);
});

test('eventsFromWinter: 겨울 진입은 하강, 겨울에서 확장으로 나온 달은 상승(가을 복귀는 상승 아님)', () => {
  const rows = [
    { m: '2020-01', season: 'autumn' },
    { m: '2020-02', season: 'winter' },
    { m: '2020-03', season: 'autumn' },
    { m: '2020-04', season: 'winter' },
    { m: '2020-05', season: 'spring' },
  ];
  const ev = eventsFromWinter(rows);
  assert.deepEqual(ev.map((e) => `${e.month}:${e.dir}`), ['2020-02:down', '2020-04:down', '2020-05:up']);
});

/* ------------------------------------------------------------------ *
 * 3. 매칭·지표
 * ------------------------------------------------------------------ */

test('matchOneToOne: 같은 방향·최근접·일대일(한 사건이 두 라벨에 쓰이지 않는다)', () => {
  const rows = mkRows([0.4, -0.2, 0.3, -0.3, 0.4]); // 2017-01 down, 2017-02 up, 2017-03 down, 2017-04 up
  const ev = eventsFromDirection(rows);
  assert.equal(ev.length, 4);
  const labelsIn = [label('2017-01', 'peak'), label('2017-06', 'trough')];
  const m = matchOneToOne(ev, labelsIn, { windowMonths: 3, startIndex: monthIndexOf('2016-12') });
  assert.equal(m.matches.length, 2);
  assert.equal(new Set(m.matches.map((x) => x.event.month)).size, 2, '한 사건을 두 번 쓰지 않는다');
  assert.deepEqual(m.matches.map((x) => `${x.label.month}→${x.event.month}(${x.diffMonths})`), ['2017-01→2017-01(0)', '2017-06→2017-04(-2)'], '각 라벨에서 가장 가까운 같은 방향 사건');
  assert.deepEqual(m.unmatchedEvents.map((e) => e.month), ['2017-02', '2017-03'], '남은 사건은 오경보다');
});

test('matchOneToOne: 방향이 다르거나 창을 벗어난 사건은 매칭하지 않는다(오경보로 남는다)', () => {
  const rows = mkRows([0.4, -0.3]); // 2017-01 down
  const ev = eventsFromDirection(rows);
  const wrongDir = matchOneToOne(ev, [label('2017-01', 'trough')], { windowMonths: 3, startIndex: monthIndexOf('2016-12') });
  assert.equal(wrongDir.matches.length, 0);
  assert.equal(wrongDir.unmatchedEvents.length, 1);
  const far = matchOneToOne(ev, [label('2016-12', 'peak')], { windowMonths: 3, startIndex: monthIndexOf('2016-12') });
  assert.equal(far.matches.length, 1, '한 달 차이는 창 안');
  const far2 = matchOneToOne(mkRows([0.4, 0.4, 0.4, 0.4, -0.3]), [label('2016-12', 'peak')], { windowMonths: 3, startIndex: monthIndexOf('2016-12') });
  assert.equal(far2.matches.length, 0, '4개월 차이는 ±3 밖');
});

test('scoreModel: 탐지율·정밀도·F1·오경보/연·시차를 정의대로 계산한다', () => {
  /* 12개월 창, 2개 라벨(정점 1·저점 1), 사건 3건(하강 2·상승 1) → 2건 매칭, 1건 오경보 */
  const g = [0.4, 0.4, -0.3, -0.4, -0.4, 0.3, 0.4, 0.4, -0.3, -0.4, -0.4, -0.4];
  const rows = mkRows(g, { start: '2020-01' });
  const ev = eventsFromDirection(rows);
  assert.equal(ev.filter((e) => e.dir === 'down').length, 2);
  const labelsIn = [label('2020-03', 'peak'), label('2020-06', 'trough')];
  const res = scoreModel({ rows, variant: VARIANTS[0], labels: labelsIn, cutoffs: null, releases: null, series: [], window: { start: '2020-01', end: '2020-12', months: 12 } });
  assert.equal(res.eventCount, 3);
  assert.equal(res.matched, 2);
  assert.equal(res.recall, 1);
  assert.equal(res.precision, 0.667);
  assert.equal(res.f1, 0.8);
  assert.equal(res.falseAlarms.count, 1);
  assert.equal(res.falseAlarms.perYear, 1);
  assert.deepEqual(res.latency.secondaryMonths, [0, 0]);
  assert.equal(res.latency.primaryDaysMedian, null, '공표일이 없으면 주 시차는 계산하지 않는다');
});

test('시차 — 주(공표일 기준)는 음수(조기)로도 나오고, 보조(기준월)와 함께 남는다', () => {
  const rows = mkRows([0.4, 0.4, -0.3, 0.4, 0.4]);
  const ev = eventsFromDirection(rows); // 2017-02 down
  const labelsIn = [label('2017-05', 'peak')];
  const cutoffs = new Map(rows.map((r) => [r.m, { isoDate: `${r.m}-28`, basis: 'test' }]));
  const rel = new Map([['TEST', { firstReleaseByMonth: new Map([['2017-05', '2017-06-15']]) }]]);
  const res = scoreModel({
    rows,
    variant: VARIANTS[0],
    labels: labelsIn,
    cutoffs,
    releases: rel,
    series: ['TEST'],
    window: { start: '2016-12', end: '2017-04', months: 5 },
  });
  const m = res.latency.matches[0];
  assert.equal(m.diffMonths, -3, '라벨 3개월 전에 말했다');
  assert.equal(m.availableDate, '2017-06-15');
  assert.equal(m.recognitionDate, '2017-02-28');
  assert.ok(m.latencyDays < 0, '인식일이 공표일보다 이르면 음수');
});

test('미확정 — 판정 자체가 없는 달과 이번 달 판정이 확정되지 않은 달을 나눠 센다', () => {
  const rows = mkRows([0.4, 0.1, -0.2, null, 0.3], { i: 0.1 });
  rows[0].status = 'confirmed';
  rows[1].status = 'weak'; // |g| < 0.15 → g_neutral
  rows[2].status = 'pending';
  rows[3].status = 'hold';
  rows[3].season = 'summer';
  rows[4].status = 'confirmed';
  const u = unconfirmedStats(rows);
  assert.equal(u.notConfirmedMonths, 3);
  assert.equal(u.notConfirmedLongestRun, 3);
  assert.equal(u.byReason.g_neutral, 1);
  assert.equal(u.byReason.confirming_2months, 1);
  assert.equal(u.byReason.no_data, 1);
  assert.equal(u.noJudgmentMonths, 0, '확정 국면은 유지되므로 판정 없음 달은 0');
});

/* ------------------------------------------------------------------ *
 * 4. §7.7 최소 검증량
 * ------------------------------------------------------------------ */

test('minVerificationCheck: 정점·저점이 각 2회 미만이면 부족으로 남긴다', () => {
  const rows = mkRows([0.4, -0.3, 0.4], { start: '2020-01' });
  const mv = minVerificationCheck({
    rows,
    variant: VARIANTS[0],
    labels: [label('2020-01', 'peak'), label('2020-03', 'trough')],
    cutoffs: null,
    releases: null,
    series: [],
    window: { start: '2020-01', end: '2020-03', months: 3 },
    windowMonths: 1,
    cycleIds: ['1', '2'],
  });
  assert.equal(mv.peaks, 1);
  assert.equal(mv.troughs, 1);
  assert.equal(mv.meetsQuantity, false);
  assert.equal(mv.sufficient, false);
  assert.deepEqual(mv.missing, ['정점 1/2', '저점 1/2']);
});

test('minVerificationCheck: 전환점 하나를 뺴면 판정이 뒤집히는 경우를 잡는다', () => {
  /* 라벨 2개(정점 2020-02 매칭·저점 2020-06 미탐지) → 기본 탐지율 0.5(미달).
   * 미탐지 저점을 빼면 1/1 = 1.0(통과) → 미탐지 라벨을 뺴면 결론이 흔들린다. */
  const rows = mkRows([0.4, 0.4, -0.3, -0.4, -0.4], { start: '2020-01' });
  const two = [label('2020-03', 'peak'), label('2020-08', 'trough')];
  const mv = minVerificationCheck({
    rows,
    variant: VARIANTS[0],
    labels: two,
    cutoffs: null,
    releases: null,
    series: [],
    window: { start: '2020-01', end: '2020-12', months: 12 },
    windowMonths: 3,
    cycleIds: ['1', '2'],
  });
  assert.equal(mv.meetsQuantity, false, '정점 1 · 저점 1 — 수량은 모자란다(이 테스트는 leave-one-out 만 본다)');
  assert.equal(mv.leaveOneOut.length, 2);
  const dropUnmatched = mv.leaveOneOut.find((x) => x.removed.month === '2020-08');
  assert.equal(dropUnmatched.recall, 1);
  assert.equal(dropUnmatched.verdictHolds, false, '미탐지 라벨을 빼면 탐지율 판정이 미달→통과로 뒤집힌다');
  const dropMatched = mv.leaveOneOut.find((x) => x.removed.month === '2020-03');
  assert.equal(dropMatched.verdictHolds, false, '매칭된 라벨을 빼면 그 사건이 오경보로 돌아가 오경보율 판정이 뒤집힌다');
  assert.equal(mv.leaveOneOutHolds, false);
  assert.equal(mv.sufficient, false, '수량(정점·저점 각 2회)이 모자라므로 충분하지 않다');
});

test('cyclesInWindow 은 창에 걸친 서로 다른 순환기를 센다', () => {
  assert.deepEqual(cyclesInWindow(labels, { country: 'US', start: '2016-12', end: '2026-11' }), [6]);
  const kr = cyclesInWindow(labels, { country: 'KR', start: '2006-01', end: '2026-11' });
  assert.deepEqual(kr, [9, 10, 11, 12]);
});

/* ------------------------------------------------------------------ *
 * 5. 실행기 — 지위·재현성·보호 대상
 * ------------------------------------------------------------------ */

const before = Object.fromEntries([...PROTECTED, ...PROTECTED_APP].map((rel) => [rel, sha(rel)]));
const run1 = runStep3({ root: ROOT });
const after = Object.fromEntries([...PROTECTED, ...PROTECTED_APP].map((rel) => [rel, sha(rel)]));

test('실행기: 보호 대상·app 파일이 바이트 단위로 그대로다', () => {
  assert.deepEqual(after, before);
});

test('실행기: 미국·한국 후보를 모두 채점하고, 미국 4모형·한국 4모형(확장 포함)이다', () => {
  const p = run1.payload;
  assert.equal(p.schema, 'macro-step3-scoring/v1');
  assert.deepEqual(p.primary.us.map((r) => r.model).sort(), ['US-BASE', 'US-C1', 'US-C2', 'US-V31']);
  assert.deepEqual(p.primary.kr.map((r) => r.model).sort(), ['KR-BASE', 'KR-C1']);
  assert.deepEqual(p.expanded.map((r) => r.model).sort(), ['KR-BASE', 'KR-C1']);
  for (const r of [...p.primary.us, ...p.primary.kr, ...p.expanded]) {
    for (const v of ['A', 'B', 'A2', 'C']) assert.ok(r.variants[v], `${r.model}/${r.window}/${v} 결과`);
  }
});

test('실행기: 미실행 후보를 조용히 빼지 않고 사유와 함께 남긴다(KR-C2)', () => {
  const nx = run1.payload.notExecuted;
  const c2 = nx.find((x) => x.id === 'KR-C2');
  assert.ok(c2, 'KR-C2 가 notExecuted 에 있어야 한다');
  assert.match(c2.reason, /계약/);
  assert.match(c2.reason, /v1c|재잠금/);
});

test('실행기: 점수를 내지 않고, 미국은 G1 인증 근거 아님·한국은 K-Rev 참고 등급으로 표기한다', () => {
  const p = run1.payload;
  assert.equal(p.policy.provisional, true);
  assert.match(p.policy.usVerdict, /G1 인증 근거 아님/);
  assert.match(p.policy.krVerdict, /K-Rev 참고/);
  assert.match(p.policy.krVerdict, /90점 부여 금지/);
  assert.match(p.policy.scoreNotComputed, /100점 배점 산정 없음/);
  assert.ok(JSON.stringify(p).includes('잠정'), '잠정 문턱 표기 유지');
  assert.equal(p.primary.kr.every((r) => r.scorable === false), true, '한국은 채점 대상 아님(참고 등급)');
});

test('실행기: 기본 창은 §7.7 최소 검증량 미충족, 한국 확장 창은 충족 — 두 사실을 모두 남긴다', () => {
  const p = run1.payload;
  for (const r of p.primary.us) assert.equal(r.minVerification.sufficient, false);
  for (const r of p.primary.kr) assert.equal(r.minVerification.sufficient, false);
  const krBase = p.expanded.find((r) => r.model === 'KR-BASE');
  assert.equal(krBase.minVerification.meetsQuantity, true, '한국 확장 창은 정점 4·저점 3');
  assert.equal(krBase.minVerification.peaks, 4);
  assert.equal(krBase.minVerification.troughs, 3);
  assert.ok(p.primary.kr.every((r) => r.minVerification.peaks === 2 && r.minVerification.troughs === 1 && r.minVerification.sufficient === false), '기본 창은 정점 2·저점 1 — 저점이 모자라 여전히 미충족');
  const survey = p.labels.windowSurvey;
  assert.ok(survey.some((s) => s.window === 'primary' && s.country === 'US' && s.peaks === 1 && s.troughs === 1));
  assert.ok(survey.some((s) => s.window === 'primary' && s.country === 'KR' && s.peaks === 2 && s.troughs === 1 && s.peakMonths.includes('2017-11') && s.peakMonths.includes('2022-09') && s.troughMonths.includes('2020-05')));
  assert.ok(survey.some((s) => s.window === 'us-two-cycles' && s.scorable === false && typeof s.blockedReason === 'string' && s.blockedReason.length > 0));
});

test('기록된 채점 결과는 지금 다시 돌린 결과와 같다(낡지 않았다)', () => {
  /* 입력을 고치고 이 파일을 다시 만들지 않아도 잡는 시험이 없었다. 만들 때의 가지 이름(repoHead)과 그것이 섞인 digest 는 뺀다. */
  const same = (p) => JSON.parse(JSON.stringify({ ...p, digest: null, generatedFrom: { ...p.generatedFrom, repoHead: null } }));
  const onDisk = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/roadmap-90-step3-scoring.json'), 'utf8'));
  assert.deepEqual(same(onDisk), same(run1.payload), 'node tools/roadmap90_step3.mjs 를 다시 돌린다');
});

test('실행기: 같은 입력이면 digest 가 같다(비트 단위 재현)', () => {
  const again = runStep3({ root: ROOT });
  assert.equal(again.payload.digest, run1.payload.digest);
});

test('실행기: 커밋된 산출물과 같은 구조·같은 라벨 등록부를 쓴다', () => {
  const file = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/roadmap-90-step3-scoring.json'), 'utf8'));
  assert.equal(file.schema, 'macro-step3-scoring/v1');
  assert.equal(file.generatedFrom.labelsVersion, labels.version);
  assert.deepEqual(Object.keys(file.primary).sort(), ['kr', 'us', 'window']);
  assert.equal(file.labels.us.events, 12);
  assert.equal(file.labels.kr.events, 23);
  assert.equal(file.labels.kr.pending.peak, '2022-09');
  assert.equal(file.labels.kr.pending.peakStatus, 'provisional');
  assert.equal(file.labels.kr.pending.troughEnd, null);
  assert.deepEqual(file.labels.kr.provisional, ['2022-09']);
});

test('실행기: 라벨은 판정 입력으로 쓰이지 않는다(후보 파일·2단계 산출물의 창·모형 정의가 그대로)', () => {
  const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/roadmap-90-step2-candidates.json'), 'utf8'));
  assert.equal(spec.version, '2a.1.0');
  assert.equal(spec.window.start, '2016-12');
  assert.equal(spec.notDoing.labels.includes('라벨을 붙이지 않는다'), true);
  assert.equal(run1.payload.definitions.labelsUsedAs.includes('판정 입력 아님'), true);
});

test('실행기: 한국 미확정 라벨(잠정)이 결과에 그대로 드러난다', () => {
  const kr = run1.payload.primary.kr;
  const statuses = new Set(kr.flatMap((r) => r.variants.A.latency.matches.map((m) => m.labelStatus)));
  assert.deepEqual(run1.payload.labels.kr.provisional, ['2022-09']);
  assert.ok(!run1.payload.labels.kr.provisional.includes('2017-11'));
  assert.ok(!run1.payload.labels.kr.provisional.includes('2020-05'));
  void statuses;
});
