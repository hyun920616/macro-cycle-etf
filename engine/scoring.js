/**
 * macro-cycle-pwa / engine/scoring.js
 *
 * 두 층을 모두 제공한다.
 *  1) legacyRegimeTable : 엑셀 Scoring_Model 을 1:1 로 재현(패리티·신뢰도 표시용)
 *  2) axisScores        : 6라운드 합의의 4축 연속점수(클러스터 상한·LEI 격리)
 *
 * 순수 함수만 둔다(입력 → 출력, 전역 상태 없음).
 */
import {
  REGIMES,
  REGIME_KEYS,
  MACRO_KEYS,
  INDICATOR_MODEL,
  AXIS_CLUSTERS,
  DECISION_AXES,
  OVERLAY_AXES,
  MOMENTUM_WEIGHT,
  AXIS_RULES,
} from './model.js';

const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/* ------------------------------------------------------------------ *
 * 1. 엑셀 Scoring_Model 재현
 *    각 지표는 국면별로 0~3점. 같은 국면 함수를 (현재, 직전)에는 물론
 *    (직전, 직전직전)에도 적용해 '전월' 점수를 만든다(엑셀 G:J열).
 *    아래 함수들은 Scoring_Model C~F열 수식의 그대로 옮긴 것이다.
 * ------------------------------------------------------------------ */

const ismFamily = {
  winter: (v) => (v < 45 ? 3 : v < 50 ? 2 : v < 52 ? 1 : 0),
  spring: (v, p) =>
    v < 50 && v - p > 0 ? 3 : v >= 50 && v < 53 && v - p > 0 ? 2 : v - p > 0 ? 1 : 0,
  summer: (v, p) => (v >= 53 && v - p >= 0 ? 3 : v >= 50 ? 2 : v >= 47.5 ? 1 : 0),
  autumn: (v, p) => (v >= 50 && v - p < 0 ? 3 : v < 50 && v - p < 0 ? 2 : v - p < 0 ? 1 : 0),
};

const US_LEGACY = {
  ism_mfg: ismFamily,
  ism_orders: ismFamily,
  ism_services: ismFamily,
  gdp_saar: {
    winter: (v) => (v <= 0 ? 3 : v < 1 ? 2 : v < 1.5 ? 1 : 0),
    spring: (v, p) => (v > 0 && v < 2 && v - p > 0 ? 3 : v - p > 0 ? 2 : 0),
    summer: (v, p) => (v >= 2 && v - p >= -0.3 ? 3 : v >= 1.5 ? 2 : v > 0 ? 1 : 0),
    autumn: (v, p) => (v > 0 && v - p < -0.3 ? 3 : v < 1.5 && v - p < 0 ? 2 : v - p < 0 ? 1 : 0),
  },
  unemployment: {
    winter: (v, p) => (v - p >= 0.3 ? 3 : v >= 5.5 ? 2 : v - p >= 0.1 ? 1 : 0),
    spring: (v, p) => (v >= 4.5 && v - p < 0 ? 3 : v - p < 0 ? 2 : 0),
    summer: (v, p) => (v <= 4.5 && v - p <= 0.1 ? 3 : v <= 5 ? 2 : 0),
    autumn: (v, p) => (v <= 5 && v - p > 0 ? 3 : v - p >= 0.1 ? 2 : 0),
  },
  payrolls: {
    winter: (v, p) => (v < 0 ? 3 : v < 50 && v - p < 0 ? 2 : v < 100 ? 1 : 0),
    spring: (v, p) => (v >= 0 && v < 150 && v - p > 0 ? 3 : v >= 0 && v - p > 0 ? 2 : 0),
    summer: (v) => (v >= 150 ? 3 : v >= 100 ? 2 : v >= 0 ? 1 : 0),
    autumn: (v, p) => (v >= 0 && v < 150 && v - p < 0 ? 3 : v >= 0 && v - p < 0 ? 2 : 0),
  },
  core_cpi: {
    winter: (v, p) => (v < 2 && v - p <= 0 ? 3 : v < 2.5 && v - p < 0 ? 2 : 0),
    spring: (v, p) => (v <= 2.5 && v - p <= 0 ? 3 : v <= 3 && v - p < 0 ? 2 : 0),
    summer: (v, p) =>
      v >= 2.5 && v <= 3.5 && v - p >= 0 ? 3 : v > 2.5 ? 2 : v >= 2 && v < 2.5 ? 1 : 0,
    autumn: (v, p) => (v >= 3 && v - p <= 0 ? 3 : v >= 3.5 ? 2 : v - p < 0 ? 1 : 0),
  },
  fed_funds: {
    winter: (v, p) => (v - p < 0 ? 3 : v >= 5 ? 1 : 0),
    spring: (v, p) => (v < 3 && v - p <= 0 ? 3 : v - p < 0 ? 2 : 0),
    summer: (v, p) => (v - p > 0 && v < 5 ? 3 : v >= 3 && v < 4 && v - p === 0 ? 2 : v < 4 ? 1 : 0),
    autumn: (v, p) => (v >= 3.5 && v - p >= 0 ? 3 : v >= 3.5 ? 2 : v - p > 0 ? 1 : 0),
  },
  curve_10y2y: {
    winter: (v, p) => (v < 0 && v - p <= 0 ? 3 : v < 0 ? 2 : 0),
    spring: (v, p) => (v >= 0 && v - p > 0.1 ? 3 : v - p > 0 ? 2 : 0),
    summer: (v, p) => (v >= 0.3 && v <= 1.5 && v - p >= -0.1 ? 3 : v > 0 ? 2 : 0),
    autumn: (v, p) => (v <= 0.5 && v - p < 0 ? 3 : v < 0 ? 2 : v - p < 0 ? 1 : 0),
  },
  hy_oas: {
    winter: (v, p) => (v >= 5 || v - p >= 0.5 ? 3 : v >= 4.5 ? 2 : 0),
    spring: (v, p) => (v >= 4 && v - p < 0 ? 3 : v >= 3.5 && v - p < 0 ? 2 : 0),
    summer: (v, p) => (v < 4 && v - p <= 0.2 ? 3 : v < 4.5 ? 2 : 0),
    autumn: (v, p) => (v < 4.5 && v - p > 0.15 ? 3 : v - p > 0.05 ? 2 : 0),
  },
};

const KR_LEGACY = {
  lei: {
    winter: (v, p) => (v < 99 && v - p < 0 ? 3 : v < 100 && v - p < 0 ? 2 : v - p < 0 ? 1 : 0),
    spring: (v, p) => (v < 100.5 && v - p > 0 ? 3 : v < 102 && v - p > 0 ? 2 : v - p > 0 ? 1 : 0),
    summer: (v, p) => (v >= 102 && v - p >= 0 ? 3 : v >= 100.5 ? 2 : v >= 100 ? 1 : 0),
    autumn: (v, p) => (v >= 102 && v - p < 0 ? 3 : v >= 100 && v - p < 0 ? 2 : v - p < 0 ? 1 : 0),
  },
  coincident: {
    winter: (v, p) => (v < 99.5 && v - p < 0 ? 3 : v < 100 && v - p < 0 ? 2 : v - p < 0 ? 1 : 0),
    spring: (v, p) => (v < 100 && v - p > 0 ? 3 : v < 100.5 && v - p > 0 ? 2 : v - p > 0 ? 1 : 0),
    summer: (v, p) => (v >= 100.5 && v - p >= 0 ? 3 : v >= 100 ? 2 : v >= 99.5 ? 1 : 0),
    autumn: (v, p) => (v >= 100 && v - p < 0 ? 3 : v >= 99.5 && v - p < 0 ? 2 : v - p < 0 ? 1 : 0),
  },
  cbsi: {
    winter: (v) => (v < 95 ? 3 : v < 98 ? 2 : v < 100 ? 1 : 0),
    spring: (v, p) => (v < 100 && v - p > 0 ? 3 : v <= 102 && v - p > 0 ? 2 : v - p > 0 ? 1 : 0),
    summer: (v, p) => (v >= 102 && v - p >= 0 ? 3 : v >= 100 ? 2 : v >= 98 ? 1 : 0),
    autumn: (v, p) => (v >= 100 && v - p < 0 ? 3 : v - p < 0 ? 2 : 0),
  },
  exports: {
    winter: (v, p) => (v < 0 ? 3 : v < 5 && v - p < 0 ? 2 : v < 10 && v - p < 0 ? 1 : 0),
    spring: (v, p) => (v >= 0 && v < 20 && v - p > 0 ? 3 : v >= 0 && v - p > 0 ? 2 : v - p > 0 ? 1 : 0),
    summer: (v, p) => (v >= 20 && v - p >= 0 ? 3 : v >= 10 ? 2 : v >= 0 ? 1 : 0),
    autumn: (v, p) => (v >= 0 && v - p <= -5 ? 3 : v - p < 0 ? 2 : 0),
  },
  gdp_qoq: {
    winter: (v) => (v <= 0 ? 3 : v < 0.3 ? 2 : v < 0.5 ? 1 : 0),
    spring: (v, p) => (v > 0 && v < 0.8 && v - p > 0 ? 3 : v - p > 0 ? 2 : 0),
    summer: (v, p) => (v >= 0.8 && v - p >= -0.3 ? 3 : v >= 0.5 ? 2 : v > 0 ? 1 : 0),
    autumn: (v, p) =>
      v > 0 && v - p <= -0.5 ? 3 : v > 0 && v - p < 0 ? 2 : v <= 0.5 && v - p < 0 ? 1 : 0,
  },
  retail: {
    winter: (v, p) => (v <= -1.5 ? 3 : v < 0 ? 2 : v < 0.5 && v - p < 0 ? 1 : 0),
    spring: (v, p) => (v >= 0 && v < 1.5 && v - p > 0 ? 3 : v >= 0 && v - p > 0 ? 2 : v - p > 0 ? 1 : 0),
    summer: (v) => (v >= 1.5 ? 3 : v >= 0.5 ? 2 : v >= 0 ? 1 : 0),
    autumn: (v, p) => (v < 0 && p >= 0 ? 3 : v < 0 && v - p < 0 ? 2 : v - p < -1 ? 1 : 0),
  },
  unemployment: {
    winter: (v, p) => (v - p >= 0.3 ? 3 : v - p >= 0.1 ? 2 : v >= 4 ? 1 : 0),
    spring: (v, p) => (v >= 3 && v - p < 0 ? 3 : v - p <= -0.3 ? 2 : v - p < 0 ? 1 : 0),
    summer: (v, p) => (v <= 2.7 && v - p <= 0.1 ? 3 : v <= 3.2 ? 2 : v <= 3.7 ? 1 : 0),
    autumn: (v, p) => (v <= 3.5 && v - p >= 0.2 ? 3 : v - p > 0 ? 2 : v > 3.5 ? 1 : 0),
  },
  employed: {
    winter: (v, p) => (v < 0 ? 3 : v < 50 && v - p < 0 ? 2 : v < 100 && v - p < 0 ? 1 : 0),
    spring: (v, p) => (v >= 0 && v < 150 && v - p > 0 ? 3 : v >= 0 && v - p > 0 ? 2 : v - p > 0 ? 1 : 0),
    summer: (v) => (v >= 150 ? 3 : v >= 100 ? 2 : v >= 50 ? 1 : 0),
    autumn: (v, p) => (v >= 0 && v - p <= -50 ? 3 : v - p < 0 ? 2 : 0),
  },
  cpi: {
    winter: (v, p) => (v < 1.5 && v - p < 0 ? 3 : v < 2 && v - p < 0 ? 2 : v - p <= -0.3 ? 1 : 0),
    spring: (v, p) => (v >= 1 && v <= 2.5 && v - p > 0 ? 3 : v <= 2.5 && v - p > 0 ? 2 : v < 2.5 ? 1 : 0),
    summer: (v, p) => (v >= 1.5 && v <= 2.5 && Math.abs(v - p) <= 0.2 ? 3 : v <= 3 ? 2 : v < 3.5 ? 1 : 0),
    autumn: (v, p) => (v >= 3 && v - p > 0 ? 3 : v >= 2.5 && v - p > 0 ? 2 : v >= 3 ? 1 : 0),
  },
  bok_rate: {
    winter: (v, p) => (v - p < 0 && v <= 2.5 ? 3 : v - p < 0 ? 2 : v <= 1.5 ? 1 : 0),
    spring: (v, p) => (v - p < 0 ? 3 : v <= 2.5 && Math.abs(v - p) < 0.001 ? 2 : 0),
    summer: (v, p) => (Math.abs(v - p) < 0.001 && v >= 2 && v <= 3.5 ? 3 : v >= 2 && v <= 3.5 ? 2 : 0),
    autumn: (v, p) => (v - p > 0 ? 3 : v >= 3 && Math.abs(v - p) < 0.001 ? 2 : v >= 3 ? 1 : 0),
  },
};

const LEGACY = { us: US_LEGACY, kr: KR_LEGACY };

/**
 * 엑셀 Scoring_Model 재현.
 * @param {'us'|'kr'} market
 * @param {Array} indicators fixtures/macro-*.json 의 indicators 배열
 */
export function legacyRegimeTable(market, indicators) {
  const keys = MACRO_KEYS[market];
  const scorers = LEGACY[market];
  const rows = indicators.map((ind, i) => ({
    id: keys[i],
    weight: ind.weight,
    current: { winter: null, spring: null, summer: null, autumn: null },
    prior: { winter: null, spring: null, summer: null, autumn: null },
    complete: true,
  }));

  indicators.forEach((ind, i) => {
    const scorer = scorers[keys[i]];
    const v = num(ind.current);
    const p = num(ind.prior);
    const pp = num(ind.prior2);
    const row = rows[i];
    if (v === null || p === null) {
      row.complete = false;
      return;
    }
    for (const regime of REGIME_KEYS) {
      row.current[regime] = scorer[regime](v, p);
      if (pp !== null) row.prior[regime] = scorer[regime](p, pp);
    }
  });

  const weightTotal = rows.reduce((s, r) => s + (r.weight || 0), 0);
  const weighted = { current: {}, prior: {} };
  for (const regime of REGIME_KEYS) {
    weighted.current[regime] = rows.reduce((s, r) => s + (r.weight || 0) * (r.current[regime] ?? 0), 0);
    weighted.prior[regime] = rows.reduce((s, r) => s + (r.weight || 0) * (r.prior[regime] ?? 0), 0);
  }
  const toFitness = (w) => (weightTotal > 0 ? (w / (weightTotal * 3)) * 100 : 0);
  const fitness = { current: {}, prior: {} };
  for (const regime of REGIME_KEYS) {
    fitness.current[regime] = toFitness(weighted.current[regime]);
    fitness.prior[regime] = toFitness(weighted.prior[regime]);
  }
  const sumOf = (obj) => REGIME_KEYS.reduce((s, k) => s + obj[k], 0);
  const currentSum = sumOf(fitness.current);
  const priorSum = sumOf(fitness.prior);
  const share = { current: {}, prior: {} };
  for (const regime of REGIME_KEYS) {
    share.current[regime] = currentSum > 0 ? fitness.current[regime] / currentSum : 1 / REGIME_KEYS.length;
    share.prior[regime] = priorSum > 0 ? fitness.prior[regime] / priorSum : 1 / REGIME_KEYS.length;
  }

  // 엑셀: INDEX(...,MATCH(MAX(...))) → 동점이면 앞 국면(겨울→봄→여름→가을)이 이긴다.
  const argmax = (obj) => {
    let best = REGIME_KEYS[0];
    for (const k of REGIME_KEYS) if (obj[k] > obj[best]) best = k;
    return best;
  };
  const second = (obj) => {
    const sorted = [...REGIME_KEYS].sort((a, b) => obj[b] - obj[a]);
    const tie = sorted.length > 1 && obj[sorted[0]] === obj[sorted[1]];
    return { key: sorted[1], tie };
  };

  const topKey = argmax(fitness.current);
  const priorTopKey = argmax(fitness.prior);
  const secondInfo = second(fitness.current);
  const maxFitness = fitness.current[topKey];
  const secondFitness = fitness.current[secondInfo.key];

  return {
    weightTotal,
    rows,
    weighted,
    fitness,
    share,
    top: { key: topKey, label: labelOf(topKey), value: maxFitness },
    priorTop: { key: priorTopKey, label: labelOf(priorTopKey), value: fitness.prior[priorTopKey] },
    second: { key: secondInfo.key, label: labelOf(secondInfo.key), value: secondFitness, tie: secondInfo.tie },
    gapPoints: maxFitness - secondFitness,
    // 엑셀 B23: 2위/1위 ≥ 0.65 → '전환 감시'
    transition:
      maxFitness > 0 && secondFitness / maxFitness >= 0.65 ? '전환 감시' : '현재 국면 우세',
    transitionRatio: maxFitness > 0 ? secondFitness / maxFitness : 0,
    complete: rows.every((r) => r.complete),
  };
}

export function labelOf(key) {
  const found = REGIMES.find((r) => r.key === key);
  return found ? found.label : key;
}

/* ------------------------------------------------------------------ *
 * 2. 4축 연속점수(6라운드 합의)
 * ------------------------------------------------------------------ */

/** 앵커 사이를 직선 보간하고 양 끝은 잘라낸다. */
export function interp(anchors, x) {
  if (x === null || !Number.isFinite(x)) return null;
  const pts = [...anchors].sort((a, b) => a[0] - b[0]);
  if (x <= pts[0][0]) return pts[0][1];
  if (x >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
  for (let i = 1; i < pts.length; i += 1) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    if (x <= x1) {
      if (x1 === x0) return y1;
      const t = (x - x0) / (x1 - x0);
      return y0 + t * (y1 - y0);
    }
  }
  return pts[pts.length - 1][1];
}

/** 지표 1개의 연속신호(-1..+1). 값이 없으면 available=false. */
export function indicatorSignal(market, key, ind, model = INDICATOR_MODEL[market][key]) {
  const v = num(ind.current);
  const p = num(ind.prior);
  if (v === null || !model) {
    return { key, available: false, level: null, momentum: null, signal: null, delta: null };
  }
  const level = interp(model.levelAnchors, v);
  const delta = p === null ? null : v - p;
  const momentum = delta === null ? 0 : interp(model.momentumAnchors, delta);
  const signal = clamp((1 - MOMENTUM_WEIGHT) * level + MOMENTUM_WEIGHT * momentum, -1, 1);
  return { key, available: true, level, momentum, signal, delta, axis: model.axis, cluster: model.cluster };
}

/**
 * 축 점수. 클러스터 상대비중(모델)으로 평균내고 -100..+100 으로 편다.
 * 가용 가중치가 minAvailability 미만이면 축 자체를 unavailable 로 돌려
 * '없는 데이터를 다른 지표로 부풀리는' 일을 막는다.
 */
export function axisScores(market, indicators, extras = {}) {
  const keys = MACRO_KEYS[market];
  const signals = indicators.map((ind, i) => indicatorSignal(market, keys[i], ind));
  const clusters = AXIS_CLUSTERS[market];
  const axes = {};
  const overlays = {};

  const buildAxis = (axisName) => {
    const spec = clusters[axisName];
    if (!spec) return null;
    const clusterResults = [];
    for (const [clusterName, shareWeight] of Object.entries(spec)) {
      const members = signals.filter(
        (s) => s.available && s.cluster === clusterName && (INDICATOR_MODEL[market][s.key]?.axis === axisName),
      );
      const allMemberWeight = indicators
        .map((ind, i) => ({ ind, s: signals[i] }))
        .filter(({ s }) => INDICATOR_MODEL[market][s.key]?.axis === axisName && s.cluster === clusterName)
        .reduce((sum, { ind }) => sum + (ind.weight || 0), 0);
      const availableWeight = members.reduce((sum, m) => {
        const idx = keys.indexOf(m.key);
        return sum + (indicators[idx]?.weight || 0);
      }, 0);
      // 클러스터 구성지표 과반이 있어야 클러스터를 '있다'고 본다.
      const usable = allMemberWeight > 0 && availableWeight / allMemberWeight >= 0.5;
      let mean = null;
      let level = null;
      let momentum = null;
      if (usable) {
        const wsum = members.reduce((sum, m) => sum + (indicators[keys.indexOf(m.key)]?.weight || 0), 0);
        mean = members.reduce(
          (sum, m) => sum + m.signal * (indicators[keys.indexOf(m.key)]?.weight || 0),
          0,
        ) / wsum;
        level = members.reduce(
          (sum, m) => sum + m.level * (indicators[keys.indexOf(m.key)]?.weight || 0),
          0,
        ) / wsum;
        momentum = members.reduce(
          (sum, m) => sum + m.momentum * (indicators[keys.indexOf(m.key)]?.weight || 0),
          0,
        ) / wsum;
      }
      clusterResults.push({
        cluster: clusterName,
        shareWeight,
        available: usable,
        signal: mean,
        level,
        momentum,
        coverage: allMemberWeight > 0 ? availableWeight / allMemberWeight : 0,
      });
    }
    const totalShare = clusterResults.reduce((s, c) => s + c.shareWeight, 0);
    const availShare = clusterResults.filter((c) => c.available).reduce((s, c) => s + c.shareWeight, 0);
    const availability = totalShare > 0 ? availShare / totalShare : 0;
    const usable = availability >= AXIS_RULES.minAvailability;
    if (!usable) {
      return { available: false, score: null, level: null, momentum: null, availability, clusters: clusterResults };
    }
    const used = clusterResults.filter((c) => c.available);
    const score = used.reduce((s, c) => s + c.signal * c.shareWeight, 0) / availShare;
    const level = used.reduce((s, c) => s + c.level * c.shareWeight, 0) / availShare;
    const momentum = used.reduce((s, c) => s + c.momentum * c.shareWeight, 0) / availShare;
    return {
      available: true,
      score: clamp(score * 100, -100, 100),
      level: clamp(level * 100, -100, 100),
      momentum: clamp(momentum * 100, -100, 100),
      availability,
      partial: availability < 0.999,
      clusters: clusterResults,
    };
  };

  for (const axis of DECISION_AXES) {
    if (axis === 'credit' && market === 'kr') {
      // 한국 신용축 보강: 엑셀에 없던 축. 수동 입력(회사채 스프레드)이 있을 때만 산다.
      const spread = num(extras.creditSpread);
      if (spread === null) {
        axes.credit = {
          available: false,
          score: null,
          availability: 0,
          manual: true,
          note: '한국 신용 스프레드(회사채 3년 AA− − 국고3년) 수동 입력이 없어 축을 비웁니다.',
          clusters: [],
        };
      } else {
        const s = clamp(interp(
          [
            [0.5, 0.8],
            [0.8, 0.4],
            [1.2, 0],
            [1.8, -0.5],
            [2.5, -1],
          ],
          spread,
        ), -1, 1);
        axes.credit = {
          available: true,
          score: s * 100,
          level: s * 100,
          momentum: 0,
          availability: 1,
          manual: true,
          partial: false,
          clusters: [{ cluster: 'manualSpread', shareWeight: 1, available: true, signal: s }],
        };
      }
      continue;
    }
    if (axis === 'profit') {
      // 이익축: Fundamental_Gates 의 Earnings 신호를 모아 쓴다(분기 입력).
      const f = extras.profit;
      if (!f || !f.available) {
        axes.profit = {
          available: false,
          score: null,
          availability: f ? f.availability : 0,
          note: f?.note ?? 'EPS Revision·Forward EPS Growth 입력이 없어 이익축을 비웁니다.',
          clusters: [],
        };
      } else {
        axes.profit = {
          available: true,
          score: clamp(f.score * 100, -100, 100),
          level: clamp(f.score * 100, -100, 100),
          momentum: 0,
          availability: f.availability,
          partial: f.availability < 0.999,
          clusters: [{ cluster: 'fundamentals', shareWeight: 1, available: true, signal: f.score }],
        };
      }
      continue;
    }
    axes[axis] = buildAxis(axis);
  }

  for (const axis of OVERLAY_AXES) {
    overlays[axis] = buildAxis(axis);
  }

  return { signals, axes, overlays };
}

/** 축 방향 요약: 전환 판정에 쓰는 최소한의 표. */
export function axisDirections(axes, threshold = AXIS_RULES.minAbsSignal) {
  const out = {};
  for (const axis of DECISION_AXES) {
    const a = axes[axis];
    if (!a || !a.available) {
      out[axis] = 'none';
      continue;
    }
    if (a.score > threshold) out[axis] = 'up';
    else if (a.score < -threshold) out[axis] = 'down';
    else out[axis] = 'flat';
  }
  return out;
}
