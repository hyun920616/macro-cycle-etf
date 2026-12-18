/**
 * v37 고정 테스트 — ④ 미국 2020 미탐 원인표·US-EWS1 조기경보 후보 ⑤ 한국 KR-D1 동일 발표 컷오프 비교
 *
 * 사전 등록(docs/r37-research-preregistration.md)·산출물(audit/v37/*.json·csv)의 정합을 검증한다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const sha = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');
const GRADE_RE = '\\[(실측-당시값|참고-개정치|잠정치|합성-스트레스|확인불가)\\]';

const tool = await import('../tools/v37_two_tables.mjs');
const SURVEY = [
  '2017-03', '2017-04', '2017-05', '2017-06', '2017-07', '2017-08', '2017-09', '2017-10', '2017-11', '2017-12',
  '2019-11', '2019-12', '2020-01', '2020-02', '2020-03', '2020-04', '2020-05', '2020-06', '2020-07', '2020-08',
];

test('V37-1 사전 등록 문서: 실측 전 커밋 · 2020 재사용 금지 · US-EWS1 정의 · 한국 동일 컷오프·분모 투명', () => {
  const md = readText('docs/r37-research-preregistration.md');
  for (const kw of [
    'US-EWS1', '실물 경기', '물가축 없음', 'A2 없음', '2019-11~2020-10', '108개월',
    '재사용하지 않는다', '2000-01~2010-12', '4건', 'PASS', '조기경보는 연구용, 사계절은 경기 요약용으로 남긴다',
    'KR-D1', '동행지수 단독', '공통 발표 컷오프', 'rollingZ', 'PV_M3_NOT_RESTORED', 'ROLLING_Z_WARMUP',
    '분모에서 빼지 않는다', '2017-09', '2020-05', '공식 기준순환일', '±3개월',
  ]) {
    assert.ok(md.includes(kw), `사전 등록 문구 누락: ${kw}`);
  }
  const log = execFileSync('git', ['log', '--format=%H %s', '-30'], { cwd: ROOT, encoding: 'utf8' }).split('\n');
  const pre = log.findIndex((l) => l.includes('docs(v37): 43R 사전 등록'));
  const impl = log.findIndex((l) => l.includes('feat(v37): 43R'));
  assert.ok(pre >= 0, '사전 등록 커밋(v37)이 로그에 있어야 한다');
  assert.ok(impl >= 0 && impl < pre, '구현 커밋이 사전 등록 커밋보다 뒤(로그상 위)에 있어야 한다');
});

test('V37-2 US-EWS1 정의: 실물 3블록(0.40/0.30/0.30) · 물가 블록 0 · 금융 게이트 0 · A2 없음', () => {
  const m = tool.ews1Model();
  assert.equal(m.id, 'US-EWS1');
  assert.equal(m.growth.blocks.length, 3);
  assert.deepEqual(m.growth.blocks.map((b) => [b.block, b.series, b.weight, b.transform]), [
    ['B1a', 'INDPRO', 0.4, 'level3m'],
    ['B1b', 'RRSFS', 0.3, 'level3m'],
    ['B2', 'IC4WSA', 0.3, 'claims3m'],
  ]);
  assert.equal(m.inflation.blocks.length, 0);
  assert.equal(m.gate.series.length, 0);
  const ev = readJson('audit/v37/us-ews1-evaluation.json');
  assert.equal(ev.schema, 'audit-v37-us-ews1-evaluation/v1');
  assert.equal(ev.deterministic, true);
  assert.equal(ev.preregistration, 'docs/r37-research-preregistration.md');
  assert.equal(ev.ews1_definition.inflation.blocks.length, 0);
  for (const k of ['US-V31', 'US-V31__A1', 'US-BASE', 'US-C1', 'US-C2', 'US-EWS1']) assert.ok(ev.windowA.models[k], `창 A ${k}`);
  for (const k of ['US-V31', 'US-V31__A1', 'US-BASE', 'US-C1', 'US-C2', 'US-EWS1']) assert.ok(ev.windowB.models[k], `창 B ${k}`);
  assert.equal(ev.windowA.models['US-EWS1'].eventDefinition, 'EWS1_A1(2개월 확인 없음)');
  assert.equal(ev.windowA.models['US-EWS1'].minRunMonths, 1);
  assert.equal(ev.windowB.models['US-V31__A1'].eventDefinition, 'A1 참고(2개월 확인 제거)');
});

test('V37-3 미국 2020 월별 타임라인: 2019-11~2020-10 12행 · 조사월→발표일(cutoff)→원신호 g→A2 확인일', () => {
  const t = readJson('audit/v37/us-2020-timeline.json');
  assert.equal(t.schema, 'audit-v37-us-2020-timeline/v1');
  assert.deepEqual(t.window, { start: '2019-11', end: '2020-10', months: 12 });
  assert.equal(t.rows.length, 12);
  assert.deepEqual(t.rows.map((r) => r.decisionMonth), [
    '2019-11', '2019-12', '2020-01', '2020-02', '2020-03', '2020-04', '2020-05', '2020-06', '2020-07', '2020-08', '2020-09', '2020-10',
  ]);
  assert.deepEqual(t.models, ['US-V31', 'US-BASE', 'US-C1', 'US-C2', 'US-EWS1']);
  const r02 = t.rows.find((r) => r.decisionMonth === '2020-02');
  assert.equal(r02.cutoffDate, '2020-02-28');
  assert.equal(r02.obsMonths.INDPRO, '2020-01');
  assert.equal(r02.obsMonths.RRSFS, '2020-01');
  assert.equal(r02.obsMonths.CFNAIMA3, '2020-01');
  assert.equal(r02.releaseDates.INDPRO, '2020-02-14');
  assert.equal(r02.releaseDates.CFNAIMA3, '2020-02-24');
  assert.equal(r02.models['US-V31'].g, -0.445);
  assert.equal(r02.models['US-C1'].g, -0.322);
  assert.equal(r02.models['US-V31'].direction, 'down');
  const r08 = t.rows.find((r) => r.decisionMonth === '2020-08');
  assert.equal(r08.cutoffDate, '2020-08-31');
  assert.equal(r08.models['US-C1'].a2Event.dir, 'up');
  assert.equal(r08.models['US-C1'].a2Event.signalMonth, '2020-07');
  assert.equal(r08.models['US-V31'].a2Event, null);
  const r09 = t.rows.find((r) => r.decisionMonth === '2020-09');
  assert.equal(r09.models['US-V31'].a2Event.dir, 'up');
  assert.equal(r09.models['US-V31'].a2Event.signalMonth, '2020-08');
  assert.equal(r09.models['US-EWS1'].a2Event, null);
  /* CSV 행 수 = 헤더 + 12행, 라벨 5단계 */
  const csv = readText('audit/v37/us-2020-timeline.csv').trim().split('\n');
  assert.equal(csv.length, 13);
  for (const l of t.grade_labels) assert.match(l, new RegExp(`^${GRADE_RE}$`));
});

test('V37-4 2020 미탐 3원인 분리: 정점 4/4 ① · 저점 V31/BASE ②+③ · C1/C2 ③ 단독 (수치)', () => {
  const c = readJson('audit/v37/us-2020-cause-split.json');
  assert.equal(c.schema, 'audit-v37-us-2020-cause-split/v1');
  assert.equal(c.cases.length, 10);
  const get = (model, lm) => c.cases.find((x) => x.model === model && x.labelMonth === lm);
  /* 정점 2020-02: 4모형 모두 ①, d_raw = −15/−12/−4/−4 */
  const peakRaw = { 'US-V31': -15, 'US-BASE': -12, 'US-C1': -4, 'US-C2': -4 };
  for (const [m, d] of Object.entries(peakRaw)) {
    const x = get(m, '2020-02');
    assert.equal(x.primaryCause, '①_signal_absent_or_late', `${m} 정점 ①`);
    assert.equal(x.d_raw, d, `${m} d_raw`);
    assert.equal(x.rawInWindow, false);
    assert.equal(x.matched, false);
    assert.equal(x.asPublishedDirectionAtLabel, 'down');
  }
  /* 저점 2020-04: raw +3 전부 창 안, V31·BASE 는 lag +1(A1 +4) → ②, A2 +5 → ③ 도 기여 */
  for (const m of ['US-V31', 'US-BASE']) {
    const x = get(m, '2020-04');
    assert.equal(x.d_raw, 3);
    assert.equal(x.d_a1, 4);
    assert.equal(x.d_a2, 5);
    assert.equal(x.rawInWindow, true);
    assert.equal(x.a1InWindow, false);
    assert.equal(x.primaryCause, '②_publication_lag');
    assert.deepEqual(x.contributingCauses, ['②', '③']);
    assert.equal(x.lagMonths, 1);
    assert.equal(x.a2DelayMonths, 1);
    assert.equal(x.missBeyondMonths, 1);
    assert.deepEqual(x.windowMissByStage, { raw: 0, a1: 1, a2: 2 });
  }
  /* C1·C2: lag 0(A1 +3 창 안) → ③ A2 +1개월 단독 */
  for (const m of ['US-C1', 'US-C2']) {
    const x = get(m, '2020-04');
    assert.equal(x.d_raw, 3);
    assert.equal(x.d_a1, 3);
    assert.equal(x.d_a2, 4);
    assert.equal(x.a1InWindow, true);
    assert.equal(x.a2InWindow, false);
    assert.equal(x.primaryCause, '③_A2_confirmation');
    assert.deepEqual(x.contributingCauses, ['③']);
    assert.equal(x.lagMonths, 0);
    assert.equal(x.a2DelayMonths, 1);
    assert.equal(x.missBeyondMonths, 1);
  }
  /* EWS1 참고: 저점 A1 +3 적중, 정점 −4 */
  assert.equal(get('US-EWS1', '2020-04').matched, true);
  assert.equal(get('US-EWS1', '2020-04').d_a1, 3);
  assert.equal(get('US-EWS1', '2020-02').primaryCause, '①_signal_absent_or_late');
  const csv = readText('audit/v37/us-2020-cause-split.csv').trim().split('\n');
  assert.equal(csv.length, 11);
});

test('V37-5 US-EWS1 평가: 창 A 108개월·전환점 0(미탐 평가 불가) · 창 B 4전환점 · 사전 규칙 FAIL · 결론 문구', () => {
  const e = readJson('audit/v37/us-ews1-evaluation.json');
  const A = e.windowA;
  assert.equal(A.evaluatedMonths, 108);
  assert.deepEqual(A.excluded, { start: '2019-11', end: '2020-10', months: 12 });
  assert.equal(A.officialTurningPoints, 0);
  for (const k of ['US-V31', 'US-BASE', 'US-C1', 'US-C2', 'US-EWS1']) {
    const x = A.models[k];
    assert.equal(x.matched, null);
    assert.equal(x.denominator_turning_points, 0);
    assert.equal(x.denominator_false_alarm_months, 108);
    /* 제외 창(2019-11~2020-10)의 사건이 창 A 에 섞이지 않는다 */
    for (const ev of x.eventList) assert.ok(ev.month < '2019-11' || ev.month > '2020-10', `${k} ${ev.month}`);
  }
  assert.equal(A.models['US-V31'].falseAlarms, 9);
  assert.equal(A.models['US-BASE'].falseAlarms, 18);
  assert.equal(A.models['US-C1'].falseAlarms, 13);
  assert.equal(A.models['US-C2'].falseAlarms, 13);
  assert.equal(A.models['US-EWS1'].falseAlarms, 20);
  assert.equal(A.models['US-EWS1'].falseAlarmRate.pointPct, 18.519);

  const B = e.windowB;
  assert.equal(B.months, 132);
  assert.equal(B.labels.length, 4);
  assert.deepEqual(B.labels.map((l) => l.month), ['2001-03', '2001-11', '2007-12', '2009-06']);
  /* v36 P0-2 2001/2008 보조표와 패리티(표준 A2) */
  assert.deepEqual(['US-V31', 'US-BASE', 'US-C1', 'US-C2'].map((k) => B.models[k].matched), [2, 1, 1, 1]);
  assert.deepEqual(['US-V31', 'US-BASE', 'US-C1', 'US-C2'].map((k) => B.models[k].falseAlarms), [12, 12, 11, 13]);
  assert.equal(B.models['US-EWS1'].matched, 1);
  assert.equal(B.models['US-EWS1'].falseAlarms, 17);
  assert.equal(B.models['US-EWS1'].denominator_turning_points, 4);
  assert.equal(B.models['US-EWS1'].grade_label, '[참고-개정치/in-sample]');
  assert.equal(B.passRule.pass, false);
  assert.equal(B.passRule.missImproved, false);
  assert.equal(B.passRule.falseAlarmImproved, false);
  assert.equal(B.passRule.ews1Matched, 1);
  assert.equal(B.passRule.maxExistingMatched, 2);
  assert.equal(B.passRule.ews1FalseAlarms, 17);
  assert.equal(B.passRule.minExistingFalseAlarms, 11);
  assert.ok(e.conclusion.includes('조기경보는 연구용, 사계절은 경기 요약용으로 남긴다'));
  /* 사전 규칙은 창 B 만 사용(창 A 에 2020 재사용 없음) */
  assert.equal(e.windowA.models['US-EWS1'].eventList.some((ev) => ev.month.startsWith('2020-')), false);
  const csv = readText('audit/v37/us-ews1-evaluation.csv').trim().split('\n');
  assert.equal(csv.length, 1 + 9 + 9);
});

test('V37-6 한국 KR-D1 vs 동행지수: 20행·공통 컷오프·분모 20 고정·미계산 사유·롤링 Z 표준화', () => {
  const k = readJson('audit/v37/kr-d1-vs-coincident.json');
  assert.equal(k.schema, 'audit-v37-kr-d1-vs-coincident/v1');
  assert.equal(k.deterministic, true);
  assert.equal(k.window.rows, 20);
  assert.deepEqual(k.window.surveyMonths, SURVEY);
  assert.equal(k.rows.length, 20);
  /* 컷오프 = 세 최초 발표일의 최댓값, 결정월 = 조사월 + 1 */
  for (const r of k.rows) {
    const maxRel = Object.values(r.releaseDates).sort().at(-1);
    assert.equal(r.cutoffDate, maxRel, `${r.surveyMonth} 공통 컷오프`);
    const [y, m] = r.surveyMonth.split('-').map(Number);
    const d = new Date(Date.UTC(y, m, 1));
    assert.equal(r.decisionMonth, `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  assert.equal(k.computability.denominator, 20);
  assert.equal(k.computability.krD1.numerator, 7);
  assert.equal(k.computability.krD1.denominator, 20);
  assert.equal(k.computability.krD1.uncomputed, 13);
  assert.deepEqual(k.computability.krD1.uncomputedReasons, { PV_M3_NOT_RESTORED: 6, ROLLING_Z_WARMUP: 7 });
  assert.deepEqual(k.computability.krD1.computedMonths, ['2020-02', '2020-03', '2020-04', '2020-05', '2020-06', '2020-07', '2020-08']);
  assert.equal(k.computability.coincident.numerator, 10);
  assert.deepEqual(k.computability.coincident.uncomputedReasons, { ROLLING_Z_WARMUP: 10 });
  assert.equal(k.computability.commonComputed.numerator, 7);
  assert.equal(k.computability.commonComputed.denominator, 20);
  /* 표준화 결과가 엔진 rollingZ(level3m) 와 같은지 — 2020-02 KR-D1 g */
  const r0202 = k.rows.find((r) => r.surveyMonth === '2020-02');
  assert.equal(r0202.krD1.status, 'computed');
  assert.equal(r0202.krD1.g, -0.411);
  assert.equal(r0202.krD1.direction, 'down');
  /* z 값은 clip ±3 안 */
  for (const r of k.rows) for (const z of Object.values(r.krD1.z)) if (z != null) assert.ok(Math.abs(z) <= 3 + 1e-9);
  /* 동행지수 단독은 z-level 롤링 Z — 2019-11 부터 계산(10개) */
  const r1911 = k.rows.find((r) => r.surveyMonth === '2019-11');
  assert.equal(r1911.coincident.status, 'computed');
  assert.equal(r1911.coincident.g, -0.789);
  /* 방향 일치 5/7 */
  assert.equal(k.directionAgreement.numerator, 5);
  assert.equal(k.directionAgreement.denominator, 7);
  assert.equal(k.directionAgreement.pct, 71.429);
  /* 20행 전체가 분모에 남아 있다 — 미계산 행도 삭제되지 않음 */
  assert.equal(k.rows.filter((r) => r.krD1.status === 'uncomputed').length, 13);
  assert.equal(k.rows.filter((r) => r.coincident.status === 'uncomputed').length, 10);
  const csv = readText('audit/v37/kr-d1-vs-coincident.csv').trim().split('\n');
  assert.equal(csv.length, 21);
});

test('V37-7 한국 공식 기준순환일 분리: 2017-09 미계산(평가 불가) · 2020-05 A2 미탐 · 적중 0/2 (분모 2 고정)', () => {
  const k = readJson('audit/v37/kr-d1-vs-coincident.json');
  const oe = k.officialEvaluation;
  assert.equal(oe.denominator_labels, 2);
  assert.equal(oe.krD1.denominator_labels, 2);
  assert.equal(oe.coincident.denominator_labels, 2);
  for (const key of ['krD1', 'coincident']) {
    const o = oe[key];
    assert.equal(o.matched, 0);
    assert.equal(o.uncomputed, 1);
    assert.equal(o.missed, 1);
    const d1709 = o.detail.find((d) => d.label.month === '2017-09');
    assert.equal(d1709.status, '미계산(평가 불가)');
    assert.equal(d1709.nearbyComputedDecisionMonths, 0);
    const d2005 = o.detail.find((d) => d.label.month === '2020-05');
    assert.equal(d2005.status, '미탐');
    assert.equal(d2005.matchedA2, false);
    assert.equal(d2005.label.grade_label, '[잠정치]');
  }
  /* KR-D1 A1 참고: 2020-08 (+3 창 안) 상승, A2 는 2020-09 (+4) */
  const kd = oe.krD1.detail.find((d) => d.label.month === '2020-05');
  assert.equal(kd.matchedA1, true);
  assert.equal(kd.matchedA1Month, '2020-08');
  assert.equal(kd.matchedA1DiffMonths, 3);
  /* 동행지수는 정답이 아니다 — 공식 라벨로만 평가, 동행 자체 전환은 참고 */
  assert.ok(oe.coincidentIsNotTruth.includes('비교군'));
  assert.equal(oe.coincidentOwnTurningReference.length, 2);
  /* KR-D1 A2 사건은 2020-09 1건 */
  const krEvents = k.rows.filter((r) => r.krD1.a2Event);
  assert.equal(krEvents.length, 1);
  assert.equal(krEvents[0].decisionMonth, '2020-09');
  assert.equal(krEvents[0].krD1.a2Event.dir, 'up');
  assert.equal(krEvents[0].krD1.a2Event.signalMonth, '2020-08');
});

test('V37-8 산출물 해시·파일 존재 + 보고서 두 표 핵심 문구', () => {
  for (const f of [
    'audit/v37/us-2020-timeline.json', 'audit/v37/us-2020-timeline.csv',
    'audit/v37/us-2020-cause-split.json', 'audit/v37/us-2020-cause-split.csv',
    'audit/v37/us-ews1-evaluation.json', 'audit/v37/us-ews1-evaluation.csv',
    'audit/v37/kr-d1-vs-coincident.json', 'audit/v37/kr-d1-vs-coincident.csv',
  ]) {
    assert.equal(sha(f).length, 64);
  }
  const md = readText('docs/r37-two-tables-report.md');
  for (const kw of [
    '핵심 표 1', '핵심 표 2', 'US-EWS1', '① 신호 자체', '② 발표 시차', '③ A2 2개월 확인',
    '미사용 as-published 108개월', '1/4', '17/132', '20/108', 'FAIL',
    '조기경보는 연구용, 사계절은 경기 요약용으로 남긴다',
    '7/20', '10/20', '13/20', '미계산(평가 불가)', '적중 0/2', '2017-09', '2020-05',
  ]) {
    assert.ok(md.includes(kw), `보고서 문구 누락: ${kw}`);
  }
});
