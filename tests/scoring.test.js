/**
 * 1) 엑셀 Scoring_Model 패리티 + 4축 연속점수 단위 테스트
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { legacyRegimeTable, axisScores, interp, indicatorSignal, axisDirections } from '../engine/scoring.js';
import { MACRO_KEYS, AXIS_CLUSTERS } from '../engine/model.js';
import { macroUS, macroKR, macroUSExcel, macroKRExcel, golden, near } from './helpers.mjs';

test('미국 Scoring_Model: 가중점수·적합도·국면 비중이 엑셀과 같다', () => {
  /* 엑셀을 받은 2026-11 스냅숏(동결 사본)으로 대조한다 — live 픽스처는 매달 발표분으로 움직인다(26R). */
  const t = legacyRegimeTable('us', macroUSExcel.indicators);
  const g = golden['us-direct'].scoring;
  assert.equal(t.weightTotal, 100);
  assert.equal(t.weighted.current.winter, g.weighted.C);
  assert.equal(t.weighted.current.spring, g.weighted.D);
  assert.equal(t.weighted.current.summer, g.weighted.E);
  assert.equal(t.weighted.current.autumn, g.weighted.F);
  assert.equal(t.weighted.prior.winter, g.weighted.G);
  assert.equal(t.weighted.prior.spring, g.weighted.H);
  assert.equal(t.weighted.prior.summer, g.weighted.I);
  assert.equal(t.weighted.prior.autumn, g.weighted.J);
  assert.ok(near(t.fitness.current.winter, 0));
  assert.ok(near(t.fitness.current.summer, 88));
  assert.ok(near(t.fitness.current.spring, 30));
  assert.ok(near(t.fitness.current.autumn, 36));
  assert.equal(t.top.key, 'summer');
  assert.equal(t.second.key, 'autumn');
  assert.ok(near(t.gapPoints, 52));
  assert.equal(t.transition, '현재 국면 우세');
  assert.ok(near(t.share.current.summer, 88 / 154));
});

test('미국 전월 점수(G:J열)도 엑셀과 같다', () => {
  const t = legacyRegimeTable('us', macroUSExcel.indicators);
  assert.ok(near(t.fitness.prior.winter, 22 / 3));
  assert.ok(near(t.fitness.prior.summer, 238 / 3));
  assert.ok(near(t.fitness.prior.autumn, 212 / 3));
  assert.equal(t.priorTop.key, 'summer');
});

test('한국 Scoring_Model: 가중점수·적합도가 엑셀과 같다', () => {
  /* 미국과 같이 엑셀 2026-11 스냅숏(동결 사본)으로 대조한다 — live KR 픽스처는 매달 발표분으로 움직인다. */
  const t = legacyRegimeTable('kr', macroKRExcel.indicators);
  const g = golden['kospi-isa'].scoring;
  assert.equal(t.weighted.current.winter, g.weighted.C);
  assert.equal(t.weighted.current.spring, g.weighted.D);
  assert.equal(t.weighted.current.summer, g.weighted.E);
  assert.equal(t.weighted.current.autumn, g.weighted.F);
  assert.equal(t.weighted.prior.summer, g.weighted.I);
  assert.equal(t.weighted.prior.autumn, g.weighted.J);
  assert.ok(near(t.fitness.current.summer, 218 / 3));
  assert.equal(t.top.key, 'summer');
  assert.equal(t.second.key, 'autumn');
  assert.equal(t.transition, '전환 감시'); // 2위/1위 = 50/72.67 ≥ 0.65
});

test('지표가 빠지면 가중점수가 0으로 채워지되 complete=false 로 표시된다', () => {
  const trimmed = macroUS.indicators.map((ind, i) => (i === 0 ? { ...ind, current: null } : ind));
  const t = legacyRegimeTable('us', trimmed);
  assert.equal(t.complete, false);
  assert.ok(t.weighted.current.summer < golden['us-direct'].scoring.weighted.E);
});

test('interp: 앵커 사이 직선보간·양끝 클램프', () => {
  const anchors = [
    [45, -1],
    [50, 0],
    [55, 1],
  ];
  assert.equal(interp(anchors, 40), -1);
  assert.equal(interp(anchors, 60), 1);
  assert.equal(interp(anchors, 50), 0);
  assert.equal(interp(anchors, 52.5), 0.5);
});

test('연속신호: 레벨 60% + 모멘텀 40%', () => {
  const ind = { current: 53, prior: 51 };
  const s = indicatorSignal('us', 'ism_mfg', ind);
  // level(53) = 0.6, momentum(+2) = 1 → 0.6*0.6 + 0.4*1 = 0.76
  assert.ok(near(s.signal, 0.76, 1e-9));
  assert.equal(s.available, true);
});

test('축 점수: 클러스터 상대비중(ISM 0.35 / 서비스 0.25 / GDP 0.4)으로 합성된다', () => {
  const { axes } = axisScores('us', macroUS.indicators, { profit: { available: false } });
  const growth = axes.growth;
  assert.equal(growth.available, true);
  assert.equal(growth.availability, 1);
  const ism = growth.clusters.find((c) => c.cluster === 'ism');
  assert.equal(ism.shareWeight, AXIS_CLUSTERS.us.growth.ism);
  // ISM 헤드라인·신규주문은 한 클러스터로 묶여 표가 두 번 세지지 않는다
  assert.equal(ism.available, true);
  const expected =
    (ism.signal * 0.35 +
      growth.clusters.find((c) => c.cluster === 'services').signal * 0.25 +
      growth.clusters.find((c) => c.cluster === 'output').signal * 0.4) /
    1;
  assert.ok(near(growth.score, expected * 100, 1e-6));
});

test('축 점수: 지표가 절반 미만인 클러스터는 버리고, 축 가용률이 60% 미만이면 축을 비운다', () => {
  const broken = macroUS.indicators.map((ind, i) =>
    ['ism_mfg', 'ism_orders', 'ism_services'].includes(MACRO_KEYS.us[i]) ? { ...ind, current: null } : ind,
  );
  const { axes } = axisScores('us', broken, { profit: { available: false } });
  assert.equal(axes.growth.available, false);
  assert.ok(axes.growth.availability < 0.6);
  assert.equal(axes.growth.score, null);
  // 결측을 다른 축으로 재분배하지 않는다: 성장축이 비어도 고용·신용은 그대로 계산된다
  assert.equal(axes.employment.available, true);
});

test('한국 LEI 격리: 선행·동행(25%)이 구성항목(수출·소매)보다 큰 비중을 갖는다', () => {
  const spec = AXIS_CLUSTERS.kr.growth;
  assert.ok(spec.cycleIndex > spec.external);
  assert.ok(spec.cycleIndex > spec.consumption);
  const { axes } = axisScores('kr', macroKR.indicators, { profit: { available: false } });
  const cycle = axes.growth.clusters.find((c) => c.cluster === 'cycleIndex');
  assert.equal(cycle.available, true);
});

test('한국 신용축은 수동 입력이 없으면 비고, 넣으면 계산된다', () => {
  const none = axisScores('kr', macroKR.indicators, { profit: { available: false } });
  assert.equal(none.axes.credit.available, false);
  assert.ok(none.axes.credit.note.includes('수동 입력'));
  const given = axisScores('kr', macroKR.indicators, { profit: { available: false }, creditSpread: 1.2 });
  assert.equal(given.axes.credit.available, true);
  assert.ok(near(given.axes.credit.score, 0, 1e-9)); // 1.2%p = 중립 기준점
});

test('축 방향 표: |20| 이상만 up/down 으로 센다', () => {
  const axes = {
    growth: { available: true, score: 40 },
    employment: { available: true, score: -30 },
    credit: { available: true, score: 5 },
    profit: { available: false, score: null },
  };
  const dirs = axisDirections(axes);
  assert.equal(dirs.growth, 'up');
  assert.equal(dirs.employment, 'down');
  assert.equal(dirs.credit, 'flat');
  assert.equal(dirs.profit, 'none');
});
