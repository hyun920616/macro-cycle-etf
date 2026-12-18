/**
 * tools/lib/step3-score.mjs — 로드맵 90 3단계: 공식 사후 라벨 대조 채점 (순수 계산, 쓰기 없음)
 *
 * 무엇을 재는가 (docs/cycle-validation-prereg.md §6.2·§6.3·§7.5·§7.7)
 *  1) 전환 사건 만들기 — 모델 출력에서 '전환'을 기계적으로 뽑는다. 세 가지 변형을 모두 낸다.
 *     A(주): 경기 방향 전환  — 엔진의 G 문턱(±0.15)·히스테리시스 규칙으로 정해진 방향(gSide)이 바뀐 달.
 *     B    : 확정 국면 전환  — 화면에 표시되는 '확정 국면'(classifySides→confirmSeasons)이 확장(봄·여름)↔
 *            비확장(가을·겨울)으로 바뀐 달. 엔진의 2개월 확인을 이미 거친 값이다.
 *     A2   : A + 2개월 지속 필터 — 그 방향이 2개월 이상 유지된 전환만 인정(엔진 confirmMonths 와 같은 취지).
 *  2) 라벨과 일대일 매칭 — 기본 창 ±3개월(§6.2), ±6개월은 민감도 보고용.
 *     같은 전환에 같은 방향 신호는 1건만 인정하고, 한 사건이 두 전환에 쓰이지 않는다(일대일).
 *  3) 지표 — 탐지율(recall)·정밀도·이벤트 F1·오경보(연)·탐지 시차(의사결정 가능 시점 기준, 보조로 기준월 기준)·
 *     미확정률·최대 연속 미확정.
 *  4) §7.7 최소 검증량 — 검증 가능 정점·저점 각 2회 이상, 서로 다른 순환기 2개 이상, 전환점 하나를 빼도 결론 유지.
 *
 * 시차 정의(§6.3)
 *  - 주: 인식일(사건 월의 컷오프 = 그 달 마지막 세션) − **라벨 월 값을 알 수 있게 된 날**(미국: ALFRED 최초 공표일 실측).
 *    한국은 공표일이 제공되지 않아 주 지표를 계산하지 않는다(추정 공표일 금지).
 *  - 보조: 사건 월 − 라벨 월(개월). 음수 = 라벨보다 먼저 말했다.
 *
 * 하지 않는 것: 100점 배점 산정(§7.1 은 잠정 — 사용자 승인 전), 인증 판정, 파일 쓰기, 네트워크.
 */
import { CYCLE_PARAMS, monthIndexOf } from '../../engine/cycle.js';

const round = (x, d = 3) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const median = (xs) => {
  const v = xs.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
};
const mean = (xs) => {
  const v = xs.filter((x) => x != null && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
const days = (a, b) => Math.round((new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86400000);

/* ------------------------------------------------------------------ *
 * 1. 사건 만들기
 * ------------------------------------------------------------------ */

/**
 * 경기 방향(gSide) — engine/cycle.js classifySides 의 규칙 그대로.
 *  |G| ≥ 0.15 이면 그 방향으로 확정, 중립 밴드에서는 직전 방향 유지, G 가 없으면 방향을 바꾸지 않는다.
 *  (테스트가 classifySides 결과와 같음을 확인한다.)
 */
export function directionSeries(rows) {
  const th = CYCLE_PARAMS.growthThreshold;
  let side = null;
  return rows.map((r) => {
    if (r.g != null && Number.isFinite(r.g)) {
      if (r.g >= th) side = 'up';
      else if (r.g <= -th) side = 'down';
      else if (!side) side = r.g > 0 ? 'up' : 'down';
    }
    return side;
  });
}

/**
 * 방향 전환 사건.
 *  - minRunMonths=1  : 방향이 바뀐 그 달이 사건(신호월 = 판단월).
 *  - minRunMonths>1  : 그 방향이 minRunMonths개월 **자기 달 자료로** 이어져야 사건으로 인정한다.
 *    (로드맵 90 v34 재검수 3 — 채점 시차 오류 수정)
 *     ① 둘째 달이 결측이면 연속 확인으로 세지 않는다. 과거 구현은 `directionSeries` 가 결측월에
 *        직전 방향을 그대로 이어(히스테리시스) 결측월도 '지속'으로 셌다 → 데이터가 없는데 확인한 것으로 기록됐다.
 *        여기서는 각 달이 **자기 g 값을 가진 달**일 때만 연속으로 센다.
 *     ② 두 달이 유효해도 탐지일을 첫 달로 소급하지 않는다. 그 방향이 minRunMonths개월 채워진 달
 *        (= 실제로 판단할 수 있었던 시점)을 사건월(`month`)로 쓰고, 첫 달은 `signalMonth` 로 남긴다.
 *        매칭·시차 계산은 `month`(판단 가능 시점)로 한다 — 첫 달로 소급하면 실제보다 먼저 맞힌 것처럼 보인다.
 *     ③ 월 키가 1개월 간격이 아니면(빠진 달) 연속 확인을 끊는다(engine confirmSeasons 와 같은 규칙).
 */
export function eventsFromDirection(rows, { minRunMonths = 1 } = {}) {
  const sides = directionSeries(rows);
  if (minRunMonths <= 1) {
    const raw = [];
    for (let i = 1; i < rows.length; i += 1) {
      if (!sides[i] || !sides[i - 1] || sides[i] === sides[i - 1]) continue;
      raw.push({
        month: rows[i].m, decisionMonth: rows[i].m, signalMonth: rows[i].m,
        confirmedMonth: rows[i].m, dir: sides[i], prevDir: sides[i - 1], index: i,
        signalIndex: i, runMonths: 1,
      });
    }
    return raw;
  }
  /* A2 (v35 3항목) — '마지막으로 확인된 방향(confirmedDir)'과 '새 후보의 연속 횟수(candidateCount)'를 분리한다.
   *  - 방향이 바뀐 첫 유효 달은 후보(candidateCount=1)일 뿐 확정이 아니다.
   *  - 결측(g 없음)·월 건너뜀은 후보를 끊는다(결측 전 신호를 확정으로 세지 않는다).
   *  - 복구 뒤에도 dir 이 confirmedDir 과 다르면 후보를 다시 1부터 세고,
   *    minRunMonths 개의 유효 달이 연속으로 이어질 때만 decisionMonth 에 1건을 기록한다.
   *  - 확정 전까지 confirmedDir 은 바뀌지 않으므로, 결측 전 1개월 하락(상승→하락→결측)이
   *    이후 하락(하락→하락)을 '이미 하락으로 바뀐 방향'으로 오인해 미검출하지 않는다.
   */
  const th = CYCLE_PARAMS.growthThreshold;
  const eligible = (k) => rows[k] != null && rows[k].g != null && Number.isFinite(rows[k].g);
  const consecutive = (a, b) => {
    const ia = monthIndexOf(rows[a].m);
    const ib = monthIndexOf(rows[b].m);
    return ia != null && ib != null && ib === ia + 1;
  };
  let confirmedDir = null;
  let lastValidDir = null;
  let candidateDir = null;
  let candidateStart = null;
  let candidateLast = null;
  let candidateCount = 0;
  const out = [];
  for (let i = 0; i < rows.length; i += 1) {
    if (!eligible(i)) {
      candidateDir = null; candidateStart = null; candidateLast = null; candidateCount = 0;
      continue;
    }
    const consecutivePrev = i > 0 && eligible(i - 1) && consecutive(i - 1, i);
    if (!consecutivePrev) {
      candidateDir = null; candidateStart = null; candidateLast = null; candidateCount = 0;
    }
    const g = rows[i].g;
    /* 유효한 달의 방향은 엔진 히스테리시스(directionSeries)와 같다 — 중립 밴드는 직전 유효 방향 유지.
     * 이 '방향'과 별개로, 확정 여부는 confirmedDir(마지막으로 확인된 방향) 대비 새 후보의 연속 유효 횟수로 센다. */
    let dir;
    if (g >= th) dir = 'up';
    else if (g <= -th) dir = 'down';
    else if (lastValidDir) dir = lastValidDir;
    else dir = g > 0 ? 'up' : 'down';
    lastValidDir = dir;
    if (confirmedDir == null) {
      confirmedDir = dir;
      candidateDir = null; candidateStart = null; candidateLast = null; candidateCount = 0;
      continue;
    }
    if (dir === confirmedDir) {
      candidateDir = null; candidateStart = null; candidateLast = null; candidateCount = 0;
      continue;
    }
    if (candidateDir === dir && candidateLast === i - 1 && consecutivePrev) {
      candidateCount += 1;
    } else {
      candidateDir = dir; candidateStart = i; candidateCount = 1;
    }
    candidateLast = i;
    if (candidateCount >= minRunMonths) {
      out.push({
        month: rows[i].m,
        decisionMonth: rows[i].m,
        signalMonth: rows[candidateStart].m,
        confirmedMonth: rows[i].m,
        dir,
        prevDir: confirmedDir,
        index: i,
        signalIndex: candidateStart,
        runMonths: candidateCount,
        confirmation: `방향이 ${minRunMonths}개월(자기 달 값) 이어져 ${rows[i].m} 에 판단 가능`,
      });
      confirmedDir = dir;
      candidateDir = null; candidateStart = null; candidateLast = null; candidateCount = 0;
    }
  }
  return out;
}

const isExpansion = (s) => s === 'spring' || s === 'summer';
const isContraction = (s) => s === 'autumn' || s === 'winter';

/** 확정 국면(화면 표시값) 전환 사건 — 확장 ↔ 비확장. */
export function eventsFromSeason(rows) {
  const out = [];
  for (let i = 1; i < rows.length; i += 1) {
    const prev = rows[i - 1].season;
    const cur = rows[i].season;
    if (!prev || !cur || prev === cur) continue;
    if (isContraction(cur) && isExpansion(prev)) out.push({ month: rows[i].m, dir: 'down', prevDir: 'expansion', index: i, from: prev, to: cur });
    else if (isExpansion(cur) && isContraction(prev)) out.push({ month: rows[i].m, dir: 'up', prevDir: 'contraction', index: i, from: prev, to: cur });
  }
  return out;
}

/**
 * '겨울' 전환 사건 — 엔진이 경기 둔화·수축에 붙이는 가장 강한 이름.
 *  겨울 진입(어느 국면에서든) = 하강 전환, 겨울 → 확장(봄·여름) = 상승 전환.
 *  (겨울 → 가을은 여전히 비확장이라 상승 전환으로 세지 않는다.)
 */
export function eventsFromWinter(rows) {
  const out = [];
  for (let i = 1; i < rows.length; i += 1) {
    const prev = rows[i - 1].season;
    const cur = rows[i].season;
    if (!prev || !cur || prev === cur) continue;
    if (cur === 'winter' && prev !== 'winter') out.push({ month: rows[i].m, dir: 'down', prevDir: prev, index: i, from: prev, to: cur });
    else if (prev === 'winter' && isExpansion(cur)) out.push({ month: rows[i].m, dir: 'up', prevDir: prev, index: i, from: prev, to: cur });
  }
  return out;
}

export const VARIANTS = [
  { id: 'A', label: '경기 방향 전환(주)', extract: (rows) => eventsFromDirection(rows), note: 'G 문턱 ±0.15·히스테리시스로 정해진 방향이 바뀐 달(엔진 규칙 그대로)' },
  { id: 'B', label: '확정 국면 전환(확장↔비확장)', extract: (rows) => eventsFromSeason(rows), note: '화면에 표시되는 확정 국면이 확장(봄·여름)↔비확장(가을·겨울)으로 바뀐 달(2개월 확인 후)' },
  { id: 'A2', label: '경기 방향 + 2개월 지속', extract: (rows) => eventsFromDirection(rows, { minRunMonths: CYCLE_PARAMS.confirmMonths }), note: '방향이 2개월 이상 유지된 전환만 인정 — 둘째 달 자료가 없으면(결측) 확인으로 세지 않고, 탐지일은 실제로 판단할 수 있었던 둘째 달(신호월은 첫 달로 별도 기록)' },
  { id: 'C', label: '겨울 진입/이탈', extract: (rows) => eventsFromWinter(rows), note: '겨울(경기 둔화·수축)로 들어간 달 = 하강, 겨울에서 확장으로 나온 달 = 상승' },
];

/* ------------------------------------------------------------------ *
 * 2. 일대일 매칭
 * ------------------------------------------------------------------ */

/**
 * 라벨 ↔ 사건 일대일 매칭.
 *  - 라벨을 시간 순으로 돌며, 같은 방향의 미사용 사건 중 |차이| ≤ windowMonths 인 가장 가까운 것을 고른다.
 *  - 거리가 같으면 더 이른 사건(먼저 경고한 쪽)을 쓴다.
 *  - 매칭되지 않은 사건 = 오경보, 매칭되지 않은 라벨 = 미탐지.
 */
export function matchOneToOne(events, labels, { windowMonths = 3, startIndex }) {
  const evMonth = (ev) => ev.decisionMonth ?? ev.month;
  const used = new Set();
  const matches = [];
  const unmatchedLabels = [];
  const sortedLabels = [...labels].sort((a, b) => monthIndexOf(a.month) - monthIndexOf(b.month));
  for (const label of sortedLabels) {
    const li = monthIndexOf(label.month);
    let best = null;
    for (const ev of events) {
      if (used.has(evMonth(ev))) continue;
      if (ev.dir !== label.dir) continue;
      const d = (ev.index + startIndex) - li;
      if (Math.abs(d) > windowMonths) continue;
      if (!best || Math.abs(d) < Math.abs(best.d) || (Math.abs(d) === Math.abs(best.d) && d < best.d)) best = { ev, d };
    }
    if (!best) {
      unmatchedLabels.push(label);
      continue;
    }
    used.add(evMonth(best.ev));
    matches.push({ label, event: best.ev, diffMonths: best.d });
  }
  const unmatchedEvents = events.filter((ev) => !used.has(evMonth(ev)));
  return { matches, unmatchedEvents, unmatchedLabels };
}

/* ------------------------------------------------------------------ *
 * 3. 미확정 월
 * ------------------------------------------------------------------ */

/**
 * 이번 달 판정이 '확정'되지 않은 달의 사유 분해.
 *  - 엔진은 확정 국면을 유지하므로(히스테리시스) '국면 자체가 없는 달'은 사실상 시작 직후뿐이다.
 *    그래서 두 가지를 따로 낸다.
 *    (1) noJudgment = 확정 국면이 없는 달 (판정 자체 없음)
 *    (2) notConfirmedThisMonth = 이번 달 상태가 confirmed 가 아닌 달 — 사유별로 나눈다
 *        g_neutral(경기 중립 밴드) · i_neutral(물가 중립 밴드) · blocked_or_conflict(재가중 초과·물가 충돌·제한적 참고)
 *        · confirming_2months(2개월 확인 대기) · no_data(지표 결측)
 *  §7.5 의 '미확정률 ≤ 15%'는 (1)에 적용하고, (2)는 사유 분해로 함께 보고한다 —
 *  (2)에는 엔진 설계상 정상인 중립 밴드·확인 대기가 포함되므로 그대로 문턱과 비교하지 않는다.
 */
export function unconfirmedStats(rows) {
  const notConfirmed = [];
  const byReason = { g_neutral: 0, i_neutral: 0, blocked_or_conflict: 0, confirming_2months: 0, no_data: 0 };
  let longest = 0;
  let run = 0;
  const runs = [];
  let runStart = null;
  for (const r of rows) {
    const gNeutral = r.g == null ? false : Math.abs(r.g) < CYCLE_PARAMS.growthThreshold;
    const iNeutral = r.i == null ? false : Math.abs(r.i) <= CYCLE_PARAMS.inflationThreshold;
    let reason = null;
    if (r.status === 'confirmed') reason = null;
    else if (r.status === 'none' || r.status === 'hold' || r.rawSeason == null) reason = 'no_data';
    else if (r.status === 'pending') reason = 'confirming_2months';
    else if (r.status === 'weak') reason = gNeutral ? 'g_neutral' : iNeutral ? 'i_neutral' : 'blocked_or_conflict';
    if (reason) {
      byReason[reason] += 1;
      notConfirmed.push({ m: r.m, reason });
      run += 1;
      if (runStart == null) runStart = r.m;
      if (run > longest) longest = run;
    } else if (run) {
      runs.push({ from: runStart, months: run });
      run = 0;
      runStart = null;
    }
  }
  if (run) runs.push({ from: runStart, months: run });
  const noJudgment = rows.filter((r) => !r.season);
  return {
    months: rows.length,
    noJudgmentMonths: noJudgment.length,
    noJudgmentRate: rows.length ? round((noJudgment.length / rows.length) * 100, 2) : null,
    noJudgmentLongestRun: longestRunOf(rows.map((r) => !r.season)),
    notConfirmedMonths: notConfirmed.length,
    notConfirmedRate: rows.length ? round((notConfirmed.length / rows.length) * 100, 2) : null,
    notConfirmedLongestRun: longest,
    notConfirmedLongestFrom: runs.sort((a, b) => b.months - a.months)[0]?.from ?? null,
    byReason,
  };
}

function longestRunOf(flags) {
  let longest = 0;
  let run = 0;
  for (const f of flags) {
    run = f ? run + 1 : 0;
    if (run > longest) longest = run;
  }
  return longest;
}

/* ------------------------------------------------------------------ *
 * 4. 채점
 * ------------------------------------------------------------------ */

/**
 * 모형 하나 × 변형 하나 채점.
 *  rows     : runModel 의 rows(평가 창 월만, 시간 순)
 *  cutoffs  : Map<월, {isoDate, basis}> — 그 달 의사결정 가능 시점
 *  labels   : 창 안에서 검증 가능한 라벨(labelEvents + labelsInWindow)
 *  releases : Map<seriesId, {firstReleaseByMonth: Map<월, 날짜>}> — 미국만. 없으면(null) 주 시차 미계산
 *  series   : 그 모형이 쓰는 계열 id 목록(라벨 월 값을 언제 다 알 수 있었는지 계산용)
 */
export function scoreModel({ rows, variant, labels, cutoffs, releases = null, series = [], window, windowMonths = 3 }) {
  const events = variant.extract(rows);
  const startIndex = monthIndexOf(rows[0].m);
  const { matches, unmatchedEvents, unmatchedLabels } = matchOneToOne(events, labels, { windowMonths, startIndex });

  const totalEvents = events.length;
  const eligible = labels.length;
  const matched = matches.length;
  const precision = totalEvents ? matched / totalEvents : null;
  const recall = eligible ? matched / eligible : null;
  const f1 = precision != null && recall != null && precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : eligible && totalEvents ? 0 : null;

  const countsBy = (dir) => {
    const el = labels.filter((l) => l.dir === dir).length;
    const ma = matches.filter((m) => m.label.dir === dir).length;
    return { eligible: el, matched: ma, recall: el ? round(ma / el, 3) : null };
  };

  const latency = matches.map((m) => {
    const eventMonth = m.event.decisionMonth ?? m.event.month;
    const cut = cutoffs?.get(eventMonth) ?? null;
    const recognitionDate = cut?.isoDate ?? null;
    let availableDate = null;
    let availabilityBasis = null;
    if (releases && series.length) {
      const ds = [];
      for (const id of series) {
        const rel = releases.get(id)?.firstReleaseByMonth?.get(m.label.month);
        if (rel) ds.push(rel);
      }
      if (ds.length) {
        availableDate = ds.sort().at(-1);
        availabilityBasis = 'alfred-first-release(라벨 월 값 중 가장 늦은 공표일)';
      }
    }
    return {
      label: m.label.month,
      labelStatus: m.label.status,
      dir: m.label.dir,
      event: eventMonth,
      decisionMonth: eventMonth,
      signalMonth: m.event.signalMonth ?? m.event.month,
      diffMonths: m.diffMonths,
      recognitionDate,
      recognitionBasis: cut?.basis ?? null,
      availableDate,
      availabilityBasis,
      latencyDays: recognitionDate && availableDate ? days(availableDate, recognitionDate) : null,
      latencyMonths: recognitionDate && availableDate ? round(days(availableDate, recognitionDate) / 30.44, 2) : null,
      vsOfficialAnnouncementDays: recognitionDate && m.label.announced ? days(recognitionDate, m.label.announced) : null,
    };
  });

  const withPrimary = latency.filter((l) => l.latencyMonths != null);
  const absDays = latency.map((l) => (l.latencyDays == null ? null : Math.abs(l.latencyDays)));
  const absMonths = latency.map((l) => (l.diffMonths == null ? null : Math.abs(l.diffMonths)));
  /* §7.5 '절대 시차 중앙값'은 **의사결정 가능 시점** 기준이다 → 주 시차(개월)의 절대값 중앙값을 쓴다.
   *  공표일이 없어 주 시차를 계산할 수 없으면(한국) 이 항목은 판정하지 않는다(null).
   *  기준월 기준(보조) 절대값은 secondaryMonthsMedianAbs 로 함께 낸다. */
  const absPrimaryMonths = latency.map((l) => (l.latencyMonths == null ? null : Math.abs(l.latencyMonths)));
  const latencyFloorValue = absPrimaryMonths.length ? round(median(absPrimaryMonths), 2) : null;

  const years = window.months ? window.months / 12 : null;
  const falseAlarmPerYear = years ? unmatchedEvents.length / years : null;
  const unc = unconfirmedStats(rows);

  const floors = {
    recall: floor('≥ 0.75', recall, recall != null && recall >= 0.75),
    f1: floor('≥ 0.70', f1, f1 != null && f1 >= 0.7),
    falseAlarmPerYear: floor('≤ 0.5', round(falseAlarmPerYear, 3), falseAlarmPerYear != null && falseAlarmPerYear <= 0.5),
    /* 절대 시차 — 의사결정 가능 시점 기준(주 시차). 계산 불가(한국)면 null 로 두고 판정하지 않는다. */
    latencyMonthsMedianAbs: floor('≤ 2 (|중앙값|, 의사결정 가능 시점)', latencyFloorValue, latencyFloorValue != null ? latencyFloorValue <= 2 : null),
    /* 미확정 — 엄격 정의(이번 달 판정이 확정되지 않은 달)를 문턱에 적용한다.
     *  엔진이 확정 국면을 항상 유지하므로 '국면 자체가 없는 달'은 사실상 0 이고, 그것을 문턱에 쓰면
     *  문턱이 저절로 통과한다(무의미). 그래서 보수적으로 엄격 정의를 쓴다. */
    unconfirmedRate: floor('≤ 15% (엄격 정의)', unc.notConfirmedRate, unc.notConfirmedRate != null && unc.notConfirmedRate <= 15),
    unconfirmedLongestRun: floor('≤ 6개월 (엄격 정의)', unc.notConfirmedLongestRun, unc.notConfirmedLongestRun <= 6),
  };
  const floorsNoJudgment = {
    unconfirmedRate: floor('≤ 15% (판정 자체가 없는 달)', unc.noJudgmentRate, unc.noJudgmentRate != null && unc.noJudgmentRate <= 15),
    unconfirmedLongestRun: floor('≤ 6개월', unc.noJudgmentLongestRun, unc.noJudgmentLongestRun <= 6),
  };
  const judged = Object.values(floors).filter((f) => f.pass != null);
  const allPass = judged.length > 0 && judged.every((f) => f.pass === true);

  return {
    variant: variant.id,
    variantLabel: variant.label,
    window: { start: window.start, end: window.end, months: window.months },
    matchWindowMonths: windowMonths,
    events: events.map((e) => ({
      month: e.decisionMonth ?? e.month,
      decisionMonth: e.decisionMonth ?? e.month,
      signalMonth: e.signalMonth ?? e.month,
      dir: e.dir, from: e.from ?? null, to: e.to ?? null,
    })),
    eventCount: totalEvents,
    eligibleLabels: eligible,
    matched,
    precision: round(precision, 3),
    recall: round(recall, 3),
    f1: round(f1, 3),
    byDirection: { downturn: countsBy('down'), upturn: countsBy('up') },
    falseAlarms: {
      count: unmatchedEvents.length,
      perYear: round(falseAlarmPerYear, 3),
      list: unmatchedEvents.map((e) => ({ month: e.month, dir: e.dir, nearestLabel: nearestLabel(e, labels, startIndex) })),
    },
    missedLabels: unmatchedLabels.map((l) => ({ month: l.month, type: l.type, dir: l.dir, status: l.status })),
    latency: {
      definition: '주 = 인식일 − 라벨 월 값 공표일(미국만). 보조 = 사건 월 − 라벨 월.',
      matches: latency,
      primaryCount: withPrimary.length,
      primaryDaysMedian: round(median(latency.map((l) => l.latencyDays)), 1),
      primaryDaysMean: round(mean(latency.map((l) => l.latencyDays)), 1),
      primaryDaysRange: latency.length ? [Math.min(...absDays.filter((v) => v != null)), Math.max(...absDays.filter((v) => v != null))] : null,
      primaryMonthsMedianAbs: absPrimaryMonths.length ? round(median(absPrimaryMonths), 2) : null,
      secondaryMonthsMedianAbs: absMonths.length ? round(median(absMonths), 2) : null,
      secondaryMonths: latency.map((l) => l.diffMonths),
      secondaryMonthsMedian: latency.length ? round(median(latency.map((l) => l.diffMonths)), 2) : null,
      earlyCount: latency.filter((l) => l.diffMonths < 0).length,
      lateCount: latency.filter((l) => l.diffMonths > 0).length,
      onTimeCount: latency.filter((l) => l.diffMonths === 0).length,
      vsOfficialAnnouncementDays: latency.map((l) => l.vsOfficialAnnouncementDays),
    },
    unconfirmed: unc,
    floors,
    floorsNoJudgment,
    floorsJudged: judged.length,
    floorsPassed: Object.entries(floors).filter(([, f]) => f.pass === true).map(([k]) => k),
    floorsFailed: Object.entries(floors).filter(([, f]) => f.pass === false).map(([k]) => k),
    floorsAllPass: allPass,
  };
}

const floor = (threshold, value, pass) => ({ threshold, value, pass: pass == null ? null : Boolean(pass) });

function nearestLabel(ev, labels, startIndex) {
  let best = null;
  for (const l of labels) {
    const d = ev.index + startIndex - monthIndexOf(l.month);
    if (!best || Math.abs(d) < Math.abs(best.d)) best = { label: l.month, dir: l.dir, d };
  }
  return best ? { month: best.label, dir: best.dir, diffMonths: best.d } : null;
}

/* ------------------------------------------------------------------ *
 * 5. §7.7 최소 검증량
 * ------------------------------------------------------------------ */

/**
 * §7.7 — 검증 가능 정점·저점 각 2회 이상, 서로 다른 순환기 2개 이상, 전환점 하나를 빼도 결론 유지.
 *  결론 유지 판정: 전환점 하나를 빼고 **매칭을 다시 계산**했을 때 §7.5 하한(탐지율·F1·오경보) 통과 여부가
 *  그대로인지 본다(값이 아니라 '통과/미달' 판정이 뒤집히면 결론이 유지되지 않는다).
 */
export function minVerificationCheck({ rows, variant, labels, cutoffs, releases, series, window, windowMonths, cycleIds }) {
  const base = scoreModel({ rows, variant, labels, cutoffs, releases, series, window, windowMonths });
  const peaks = labels.filter((l) => l.type === 'peak').length;
  const troughs = labels.filter((l) => l.type === 'trough').length;
  const loo = [];
  for (const remove of labels) {
    const rest = labels.filter((l) => l.month !== remove.month || l.type !== remove.type);
    const s = scoreModel({ rows, variant, labels: rest, cutoffs, releases, series, window, windowMonths });
    const keys = ['recall', 'f1', 'falseAlarmPerYear'];
    const holds = keys.every((k) => (base.floors[k].pass ?? null) === (s.floors[k].pass ?? null));
    loo.push({
      removed: { month: remove.month, type: remove.type },
      recall: s.recall,
      f1: s.f1,
      falseAlarmPerYear: s.falseAlarms.perYear,
      verdictHolds: holds,
    });
  }
  const meets = peaks >= 2 && troughs >= 2 && (cycleIds?.length ?? 0) >= 2;
  const looHolds = loo.length ? loo.every((x) => x.verdictHolds) : null;
  return {
    peaks,
    troughs,
    cycles: cycleIds ?? [],
    meetsQuantity: meets,
    leaveOneOut: loo,
    leaveOneOutHolds: looHolds,
    sufficient: meets && looHolds === true,
    missing: [
      peaks < 2 ? `정점 ${peaks}/2` : null,
      troughs < 2 ? `저점 ${troughs}/2` : null,
      (cycleIds?.length ?? 0) < 2 ? `순환기 ${cycleIds?.length ?? 0}/2` : null,
    ].filter(Boolean),
  };
}
