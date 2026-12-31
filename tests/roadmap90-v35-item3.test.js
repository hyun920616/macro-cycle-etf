/**
 * 로드맵 90 v35 — 3항목(정확도: 재생 결과를 공식 전환점에 붙여 검증) 테스트
 *
 *  - A2: '마지막으로 확인된 방향'과 '새 후보의 연속 횟수'를 분리.
 *    상승 → 하락 → 결측 → 하락 → 하락 이면 결측 전에는 확정하지 않고,
 *    복구 뒤 두 번째 유효한 하락에서만 1건을 기록.
 *  - 첫 신호월(signalMonth)과 실제 판단 가능 시점(decisionMonth)을 따로 저장하고
 *    매칭·시차는 decisionMonth 로 계산.
 *  - 미국 as-published 공통 비교 창은 2020-05 시작이라 2020-02 정점·2020-04 저점이 밖 →
 *    '평가된 공식 전환점 0건'·'미검증'(0% 탐지율로 바꿔 말하지 않음). 기존 사건은 회귀 사례로만.
 *  - 한·미 분리, 경기·물가 방향 분리. 기준모형 일치율은 정확도가 아님.
 *  - ±3개월 매칭창·절대 합격선·후보·가중치 불변.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { monthIndexOf } from '../engine/cycle.js';
import { eventsFromDirection, matchOneToOne, scoreModel, VARIANTS } from '../tools/lib/step3-score.mjs';
import { assertPin } from './pins.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const sha = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');

const mkRows = (gValues, { i = 1.2, start = '2017-01' } = {}) => {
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
      season: g == null ? null : 'summer',
      status: g == null ? 'hold' : 'confirmed',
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

test('v35-3① A2: 상승→하락→결측→하락→하락 — 결측 전 미확정, 복구 뒤 두 번째 유효 하락에서 1건', () => {
  const rows = mkRows([0.4, -0.25, null, -0.3, -0.4]);
  const a2 = eventsFromDirection(rows, { minRunMonths: 2 });
  assert.equal(a2.length, 1, '결측 전 하락은 확정하지 않고, 재개 후 두 번째 유효 하락에서만 1건');
  assert.equal(a2[0].dir, 'down');
  assert.equal(a2[0].decisionMonth, '2017-05', '실제 판단 가능 시점 = 복구 뒤 두 번째 유효 하락');
  assert.equal(a2[0].month, '2017-05');
  assert.equal(a2[0].signalMonth, '2017-04', '복구 뒤 후보의 첫 유효 하락');
  assert.equal(a2[0].runMonths, 2);
});

test('v35-3② A2: 결측 중 1일차 반전은 결측월을 세지 않는다 — 재개 후 두 유효월', () => {
  const rows = mkRows([0.4, null, -0.3, -0.4, -0.45]);
  const a2 = eventsFromDirection(rows, { minRunMonths: 2 });
  assert.equal(a2.length, 1);
  assert.equal(a2[0].decisionMonth, '2017-04');
  assert.equal(a2[0].signalMonth, '2017-03');
  assert.equal(a2[0].index, 3, '매칭 위치는 decisionMonth');
});

test('v35-3③ A2: 2개월 연속 결측 후 재개해도 후보가 끊기지 않고 이어 세지 않는다', () => {
  const rows = mkRows([0.4, -0.3, null, null, -0.3, -0.4]);
  const a2 = eventsFromDirection(rows, { minRunMonths: 2 });
  assert.equal(a2.length, 1);
  assert.equal(a2[0].decisionMonth, '2017-06');
  assert.equal(a2[0].signalMonth, '2017-05');
  /* 결측 전 1개월 하락은 버려진다 */
  assert.equal(a2.filter((e) => e.decisionMonth === '2017-02').length, 0);
});

test('v35-3④ 매칭·시차는 signalMonth 가 아니라 decisionMonth 로 계산한다', () => {
  const rows = mkRows([0.4, -0.25, null, -0.3, -0.4]);
  const a2 = eventsFromDirection(rows, { minRunMonths: 2 });
  assert.equal(a2.length, 1);
  /* 라벨 2017-05 와 decisionMonth 2017-05 가 정확히 맞는다(차이 0).
   * 만약 signalMonth(2017-04)로 매칭하면 +1 이 된다. */
  const label = { month: '2017-05', dir: 'down', type: 'peak', status: 'confirmed' };
  const m = matchOneToOne(a2, [label], { windowMonths: 3, startIndex: monthIndexOf(rows[0].m) });
  assert.equal(m.matches.length, 1);
  assert.equal(m.matches[0].diffMonths, 0);
  /* scoreModel 이벤트·시차 행에 decisionMonth 와 signalMonth 가 함께 남는다 */
  const sc = scoreModel({
    rows, variant: VARIANTS.find((v) => v.id === 'A2'), labels: [label], cutoffs: new Map(),
    window: { start: '2017-01', end: '2017-05', months: 5 }, windowMonths: 3,
  });
  assert.equal(sc.events[0].decisionMonth, '2017-05');
  assert.equal(sc.events[0].signalMonth, '2017-04');
  assert.equal(sc.latency.matches[0].event, '2017-05');
  assert.equal(sc.latency.matches[0].signalMonth, '2017-04');
});

test('v35-3⑤ 미국 as-published 검증: 공통 창 2020-05 시작 → 평가된 공식 전환점 0건·미검증', () => {
  const p = path.join(ROOT, 'data', 'roadmap-90-turningpoint-validation.json');
  assert.ok(fs.existsSync(p), '전환점 검증 산출물 data/roadmap-90-turningpoint-validation.json 이 있어야 한다');
  const v = readJson('data/roadmap-90-turningpoint-validation.json');
  assert.equal(v.schema, 'roadmap-90-turningpoint-validation/v1');
  const us = v.businessCycle.us.asPublished;
  assert.deepEqual(us.window, { start: '2020-05', end: '2026-11', months: 79 });
  assert.equal(us.officialTurningPointsInWindow.count, 0);
  assert.equal(us.evaluatedOfficialTurningPoints, 0);
  assert.match(us.status, /미검증/);
  assert.match(us.status, /0건/);
  assert.equal(us.excludedBeforeWindow.length, 2);
  assert.deepEqual(us.excludedBeforeWindow.map((e) => `${e.month}:${e.type}`), ['2020-02:peak', '2020-04:trough']);
  for (const id of ['US-V31', 'US-BASE', 'US-C1', 'US-C2']) {
    const m = us.perModel[id];
    assert.ok(m, `${id} per-model`);
    assert.equal(m.turningPointDenominator.evaluated, 0);
    assert.equal(m.turningPointDenominator.official, 0);
    assert.equal(m.missed, null);
    assert.equal(m.missedStatus, '미검증');
    assert.equal(m.falseAlarms, null);
    assert.equal(m.falseAlarmsStatus, '미검증');
    assert.equal(m.detectionLatency, null);
    assert.equal(m.detectionLatencyStatus, '미검증');
    assert.ok('unconfirmedRate' in m);
    assert.ok(Array.isArray(m.regressionCaseEvents));
  }
  assert.match(us.note, /회귀 사례/);
});

test('v35-3⑥ 고정 분모 한·미 표: 미국 개정치 참고 2/2, 한국 as-published 미검증(공식 2·평가 0), K-Rev 참고', () => {
  const v = readJson('data/roadmap-90-turningpoint-validation.json');
  const usRef = v.businessCycle.us.revisedTrackReference;
  assert.equal(usRef.track.includes('개정치'), true);
  assert.equal(usRef.officialTurningPointsInWindow, 2);
  for (const id of ['US-V31', 'US-BASE', 'US-C1', 'US-C2']) {
    const m = usRef.perModel[id];
    assert.equal(m.turningPointDenominator.official, 2);
    assert.equal(m.turningPointDenominator.evaluated, 2);
    assert.equal(typeof m.missed, 'number');
    assert.equal(typeof m.falseAlarms.count, 'number');
    assert.ok('detectionLatency' in m);
    assert.equal(typeof m.unconfirmedRate, 'number');
    assert.equal(m.regressionCaseOnly, true);
  }
  const kr = v.businessCycle.kr;
  assert.equal(kr.asPublishedPartialVintage.officialTurningPointsInWindow.count, 3, '2026-12-30 발표 반영: 2017-11 정점·2020-05 저점·2022-09 정점');
  assert.equal(kr.asPublishedPartialVintage.evaluatedOfficialTurningPoints, 0);
  assert.match(kr.asPublishedPartialVintage.status, /미검증/);
  assert.deepEqual(kr.asPublishedPartialVintage.labels.map((l) => `${l.month}:${l.type}:${l.status}`), ['2017-11:peak:confirmed', '2020-05:trough:confirmed', '2022-09:peak:provisional']);
  for (const id of ['KR-BASE', 'KR-C1', 'KR-C2', 'KR-D1']) {
    const m = kr.asPublishedPartialVintage.perModel[id];
    assert.equal(m.turningPointDenominator.official, 3);
    assert.equal(m.turningPointDenominator.evaluated, 0);
    assert.equal(m.missed, null);
    assert.equal(m.missedStatus, '미검증');
    assert.equal(m.falseAlarms, null);
    assert.equal(m.detectionLatency, null);
    assert.equal(m.unconfirmedRate, null);
  }
  /* K-Rev 참고(3단계 실행분)는 분모 3(확정 2·잠정 1)로 숫자를 내되 참고 등급임을 밝힌다 */
  const krRef = kr.kRevReference;
  assert.match(krRef.track, /K-Rev/);
  assert.match(krRef.track, /참고/);
  assert.equal(krRef.officialTurningPointsInWindow, 3);
  const krBase = krRef.perModel['KR-BASE'];
  assert.equal(krBase.turningPointDenominator.official, 3);
  assert.equal(krBase.turningPointDenominator.evaluated, 3);
  assert.equal(krBase.turningPointDenominator.provisional, 1);
  assert.equal(krBase.missed, 3);
  assert.deepEqual(krBase.provisionalLabelsIncluded, ['2022-09']);
  assert.equal(krBase.detectionLatency.primaryStatus.includes('미검증'), true);
  assert.equal(krRef.notScoredModels['KR-D1'] !== undefined, true);
});

test('v35-3⑦ 경기·물가 방향 분리, 기준모형 일치율은 정확도 아님, ±3개월·문턱 불변', () => {
  const v = readJson('data/roadmap-90-turningpoint-validation.json');
  assert.equal(v.businessCycle.inflationDirection.us.status, '미검증');
  assert.equal(v.businessCycle.inflationDirection.kr.status, '미검증');
  assert.match(v.businessCycle.inflationDirection.us.reason, /공식 물가 전환점 라벨|라벨/);
  assert.equal(v.policy.cycleAndInflationSeparated, true);
  assert.match(v.policy.baselineAgreementIsNotAccuracy, /정확도가 아니다/);
  assert.equal(v.policy.matchWindowMonths, 3);
  assert.equal(v.policy.thresholdsUnchanged, true);
  /* 기존 3단계 산출물도 ±3 유지·A2에 decisionMonth 기록 */
  const sc = readJson('data/roadmap-90-step3-scoring.json');
  for (const r of [...sc.primary.us, ...sc.primary.kr]) {
    assert.equal(r.variants.A2.matchWindowMonths, 3);
    for (const e of r.variants.A2.events) {
      assert.ok('decisionMonth' in e && 'signalMonth' in e, `${r.model} A2 이벤트에 decisionMonth/signalMonth`);
    }
  }
  /* 후보·계약·문턱 파일 불변 */
  assert.equal(sha('data/roadmap-90-step2-candidates.json'), 'a1e1c36e227aee8047391c9cfed3c21b16c4445db9e05c6b5213a00fdc8376ad');
  assertPin('data/data-contract-1b.json');
  const prereg = fs.readFileSync(path.join(ROOT, 'docs', 'cycle-validation-prereg.md'), 'utf8');
  assert.match(prereg, /±3|3개월/);
  assert.match(prereg, /0\.75/);
});
