/**
 * tools/lib/vintage-select.mjs — 판단일(as-of) 관측값 선택 단일 함수 (v35, 지시서 1)
 *
 * 왜 만들었나
 *  - 지시서 1번: "pickAsOf 와 데이터 계약을 연결해 selectAsOf(series, cutoff, policy) 로 통일하라.
 *    반환값에 관측월, 발표시각, 선택된 판, 값, 이월 기간, 상태, 결측 사유, 원천 해시를 남겨라.
 *    carryMaxMonths 는 기존 계약에서 읽고 초과하면 모델에 값을 주지 마라.
 *    발표시각을 모르면 정확한 장 마감 전 사용을 주장하지 마라."
 *  - 이전 구현(pickAsOf)은 ① 계약의 carryMaxMonths 를 보지 않았고 ② 관측월 값의 변환 의존
 *    관측치(L-3·L-6·롤링 표준화 창)가 그 판단일까지 공개됐는지 보지 않았고 ③ 발표일이 컷오프와
 *    같은 날일 때 시각을 확인하지 않고 사용했다.
 *
 * 규칙(고정)
 *  - 발표일 > 컷오프: 사용 불가(NOT_YET_RELEASED).
 *  - 발표일 == 컷오프: releaseTimeVerified 이고 releaseTimeEt 가 장 마감(16:00 ET) 전일 때만 사용.
 *    시각을 모르면 SAME_DAY_TIME_UNVERIFIED 로 거절하고 하루 앞선 발표분으로 내려간다.
 *  - 이월: slaMonths = ceil(publishLagSlaDays / 30), carryMonths = max(0, gapMonths - slaMonths).
 *    carryMonths > carryMaxMonths 이면 그 이전 관측도 더 오래된 것이므로 즉시 carry_exceeded(값 없음).
 *  - 변환 의존: transform 이 있으면 TRANSFORM_DEPENDENCY_OFFSETS 의 모든 오프셋 관측치가
 *    값·발표일 모두 컷오프까지 확인돼야 한다. 롤링 Z 창의 과거 원값도 같은 검사를 한다.
 *  - 출처 미검증(series.verified === false): 숫자 비율을 내지 않고 상태 '미검증'·'source_unverified'.
 *  - 값 규칙(valueRule): 'positive'(0 이하 오류/결측) · 'nonnegative' · 'any'(0·음수도 유효).
 */
import { monthIndex, monthKeyOf } from './step2-blocks.mjs';

export const TRANSFORM_DEPENDENCY_OFFSETS = {
  'z-level': [0],
  'level3m': [0, 3],
  'claims3m': [0, 3],
  'exports3m': [0, 1, 2, 12, 13, 14],
  'pi3m6m': [0, 3, 6],
};

const round = (x, d = 1) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

/** 마감 시각(16:00 ET)보다 엄격히 이른 발표 시각인가. 형식이 아니면 false. */
export function releaseTimeBeforeClose(releaseTimeEt) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(releaseTimeEt ?? '').trim());
  if (!m) return false;
  const mins = Number(m[1]) * 60 + Number(m[2]);
  return mins < 16 * 60;
}

export function valueAcceptable(value, rule = 'any') {
  if (value == null || !Number.isFinite(Number(value))) return false;
  const v = Number(value);
  if (rule === 'positive') return v > 0;
  if (rule === 'nonnegative') return v >= 0;
  return true;
}

const asMap = (x) => (x instanceof Map ? x : new Map(Object.entries(x ?? {})));

function checkDependencies({ li, offsets, values, releases, cutoffDate, valueRule, releaseTimeVerified }) {
  let checked = 0;
  /* ① 관측월 L 자체의 변환 의존(예: pi3m6m → L, L-3, L-6) */
  for (const off of offsets) {
    const dKey = monthKeyOf(li - off);
    const dv = values.get(dKey);
    if (!valueAcceptable(dv, valueRule)) return { ok: false, reason: 'DEPENDENCY_MISSING', detail: { month: dKey, offset: off } };
    if (releases) {
      const drel = releases.get(dKey);
      if (!drel) return { ok: false, reason: 'DEPENDENCY_RELEASE_UNKNOWN', detail: { month: dKey, offset: off } };
      if (drel > cutoffDate) return { ok: false, reason: 'DEPENDENCY_NOT_YET_RELEASED', detail: { month: dKey, offset: off, releaseDate: drel } };
      if (drel === cutoffDate && !releaseTimeVerified) return { ok: false, reason: 'DEPENDENCY_SAME_DAY_TIME_UNVERIFIED', detail: { month: dKey, offset: off, releaseDate: drel } };
    }
    checked += 1;
  }
  /* ② 롤링 표준화 창(직전 최대 120개월)의 원값이 쓰는 관측치의 발표일도 컷오프 이전이어야 한다. */
  let historyChecked = 0;
  for (let t = li - 1; t >= li - 120; t -= 1) {
    for (const off of offsets) {
      const dKey = monthKeyOf(t - off);
      const dv = values.get(dKey);
      if (!valueAcceptable(dv, valueRule)) continue; // 그 달 원값은 결측 → 창에서 빠진다
      if (releases) {
        const drel = releases.get(dKey);
        if (!drel) return { ok: false, reason: 'DEPENDENCY_RELEASE_UNKNOWN', detail: { month: dKey, forMonth: monthKeyOf(t) } };
        if (drel > cutoffDate) return { ok: false, reason: 'DEPENDENCY_NOT_YET_RELEASED', detail: { month: dKey, forMonth: monthKeyOf(t), releaseDate: drel } };
        if (drel === cutoffDate && !releaseTimeVerified) return { ok: false, reason: 'DEPENDENCY_SAME_DAY_TIME_UNVERIFIED', detail: { month: dKey, forMonth: monthKeyOf(t), releaseDate: drel } };
      }
      historyChecked += 1;
      checked += 1;
    }
  }
  return { ok: true, checked, historyChecked };
}

/**
 * 판단일(as-of)의 관측월·값을 고른다.
 * @param {object} series { id, values: Map<'YYYY-MM', number>, releases: Map<'YYYY-MM','YYYY-MM-DD'>|null,
 *                          verified: boolean, sourceHash: string|null, edition?: string, valueRule?: string }
 * @param {string|{date:string, decisionMonth?:string}} cutoff 컷오프 날짜(YYYY-MM-DD)
 * @param {object} policy { decisionMonth, carryMaxMonths, publishLagSlaDays, transform?, maxBackMonths?,
 *                          minBackMonths?, releaseTimeVerified?, releaseTimeEt?, maxReleaseLagMonths? }
 */
export function selectAsOf(series, cutoff, policy = {}) {
  const cutoffDate = typeof cutoff === 'string' ? cutoff : cutoff?.date ?? cutoff?.cutoffDate ?? null;
  const decisionMonth = policy.decisionMonth ?? (typeof cutoff === 'object' ? cutoff?.decisionMonth : null) ?? null;
  const maxBackMonths = policy.maxBackMonths ?? 24;
  const carryMaxMonths = policy.carryMaxMonths ?? 0;
  const slaMonths = policy.publishLagSlaDays == null ? 0 : Math.max(0, Math.ceil(Number(policy.publishLagSlaDays) / 30));
  const transform = policy.transform ?? null;
  const offsets = transform ? TRANSFORM_DEPENDENCY_OFFSETS[transform] ?? [0] : [0];
  const valueRule = policy.valueRule ?? series?.valueRule ?? 'any';
  const releaseTimeVerified = policy.releaseTimeVerified === true && releaseTimeBeforeClose(policy.releaseTimeEt);
  const base = {
    decisionMonth,
    cutoffDate,
    observationMonth: null,
    releaseDate: null,
    selectedVintage: null,
    edition: series?.edition ?? null,
    value: null,
    carryMonths: null,
    gapMonths: null,
    status: 'missing',
    missingReason: null,
    sourceHash: series?.sourceHash ?? null,
    sourceVerified: series?.verified !== false,
    carryMaxMonths,
    publishLagSlaDays: policy.publishLagSlaDays ?? null,
    slaMonths,
    transform,
    dependencyCheck: { transform, requiredOffsets: offsets, checked: 0, historyChecked: 0 },
    rejectedObservations: [],
  };

  if (!series) return { ...base, status: 'source_unverified', missingReason: 'SOURCE_UNVERIFIED' };
  if (series.verified === false) return { ...base, status: 'source_unverified', missingReason: 'SOURCE_UNVERIFIED' };
  const mi = monthIndex(decisionMonth);
  if (mi == null) return { ...base, status: 'missing', missingReason: 'INVALID_DECISION_MONTH' };
  if (!cutoffDate || !/^\d{4}-\d{2}-\d{2}$/.test(cutoffDate)) return { ...base, status: 'missing', missingReason: 'INVALID_CUTOFF' };

  const values = asMap(series.values);
  const relMap = series.releases ? asMap(series.releases) : null;
  const releases = relMap && relMap.size ? relMap : null;
  const minBack = releases ? 0 : (policy.minBackMonths ?? policy.maxReleaseLagMonths ?? slaMonths);
  const rejected = [];
  let lastReason = null;

  for (let back = Math.max(0, minBack); back <= maxBackMonths; back += 1) {
    const L = monthKeyOf(mi - back);
    const rawV = values.get(L);
    if (rawV == null || !Number.isFinite(Number(rawV))) {
      lastReason = lastReason ?? 'VALUE_MISSING';
      continue;
    }
    const value = Number(rawV);
    if (!valueAcceptable(value, valueRule)) {
      rejected.push({ observationMonth: L, reason: 'VALUE_INVALID', value });
      lastReason = 'VALUE_INVALID';
      continue;
    }
    let rel = null;
    if (releases) {
      rel = releases.get(L) ?? null;
      if (!rel) {
        rejected.push({ observationMonth: L, reason: 'RELEASE_DATE_UNKNOWN' });
        lastReason = 'RELEASE_DATE_UNKNOWN';
        continue;
      }
      if (rel > cutoffDate) {
        rejected.push({ observationMonth: L, reason: 'NOT_YET_RELEASED', releaseDate: rel });
        lastReason = 'NOT_YET_RELEASED';
        continue;
      }
      if (rel === cutoffDate && !releaseTimeVerified) {
        rejected.push({ observationMonth: L, reason: 'SAME_DAY_TIME_UNVERIFIED', releaseDate: rel });
        lastReason = 'SAME_DAY_TIME_UNVERIFIED';
        continue;
      }
    }
    const carryMonths = Math.max(0, back - slaMonths);
    if (carryMonths > carryMaxMonths) {
      rejected.push({ observationMonth: L, reason: 'CARRY_EXCEEDED', releaseDate: rel, carryMonths, carryMaxMonths });
      return {
        ...base,
        status: 'carry_exceeded',
        missingReason: 'CARRY_EXCEEDED',
        carryMonths,
        gapMonths: back,
        rejectedObservations: rejected,
        dependencyCheck: { ...base.dependencyCheck },
      };
    }
    /* 변환(transform)이 없으면 의존 관측치 검사는 하지 않는다 — 원값 자체만 본다. */
    const dep = transform ? checkDependencies({ li: monthIndex(L), offsets, values, releases, cutoffDate, valueRule, releaseTimeVerified }) : { ok: true, checked: 0, historyChecked: 0 };
    if (!dep.ok) {
      rejected.push({ observationMonth: L, reason: dep.reason, detail: dep.detail, releaseDate: rel });
      lastReason = dep.reason;
      continue;
    }
    return {
      ...base,
      observationMonth: L,
      releaseDate: rel,
      selectedVintage: `${series.edition ?? 'initial-release-only'}|${transform ?? 'level'}@${L}`,
      value,
      carryMonths,
      gapMonths: back,
      status: 'ok',
      missingReason: null,
      dependencyCheck: { transform, requiredOffsets: offsets, checked: dep.checked, historyChecked: dep.historyChecked },
      rejectedObservations: rejected,
    };
  }
  return { ...base, status: 'missing', missingReason: lastReason ?? 'NO_OBSERVATION_WITHIN_HORIZON', rejectedObservations: rejected };
}

/**
 * 커버리지 측정 — 분자/분모를 그대로 낸다. 출처 미검증이면 숫자 대신 '미검증'.
 *  ① initialValue: 해당 관측월 최초 공표값 확보율 (값 있고 발표일 확인된 달 / months)
 *  ② usableAtCutoff: 판단일마다 selectAsOf 가 ok 를 돌려준 달 / months (계약 이월·변환 의존 포함)
 *  ③ usableValueOnly: 변환 의존 검사 없이 값·발표일·이월만 본 비율(참고 분해)
 */
export function measureCoverage({ series, months, cutoffs, policy = {} }) {
  const denom = months.length;
  if (!series || series.verified === false) {
    return {
      sourceVerified: false,
      initialValue: { numerator: null, denominator: denom, pct: '미검증' },
      usableAtCutoff: { numerator: null, denominator: denom, pct: '미검증' },
      usableValueOnly: { numerator: null, denominator: denom, pct: '미검증' },
      status: '미검증',
      reason: 'SOURCE_UNVERIFIED — 출처가 검증되지 않아 비율을 주장하지 않는다',
      months: months.map((m) => ({ m, status: 'source_unverified', missingReason: 'SOURCE_UNVERIFIED', value: null, observationMonth: null, releaseDate: null, carryMonths: null, gapMonths: null, selectedVintage: null, sourceHash: null })),
      missingMonths: months.slice(),
      missingReasons: { SOURCE_UNVERIFIED: denom },
    };
  }
  const values = asMap(series.values);
  const relMap = series.releases ? asMap(series.releases) : null;
  const releases = relMap && relMap.size ? relMap : null;
  const valueRule = policy.valueRule ?? series.valueRule ?? 'any';
  let have = 0;
  const missingMonths = [];
  for (const m of months) {
    const v = values.get(m);
    const okVal = valueAcceptable(v, valueRule);
    const rel = releases ? releases.get(m) : null;
    const ok = okVal && (releases ? Boolean(rel) : true);
    if (ok) have += 1;
    else missingMonths.push(m);
  }
  const pct = (n, d) => (d ? round((n / d) * 100, 1) : null);

  const cells = [];
  const reasons = {};
  let usable = 0;
  let valueOnly = 0;
  for (const m of months) {
    const cutoff = cutoffs?.get(m)?.isoDate ?? null;
    const rec = selectAsOf(series, cutoff, { ...policy, decisionMonth: m, valueRule });
    const cell = {
      m,
      cutoffDate: cutoff,
      observationMonth: rec.observationMonth,
      releaseDate: rec.releaseDate,
      selectedVintage: rec.selectedVintage,
      value: rec.value,
      carryMonths: rec.carryMonths,
      gapMonths: rec.gapMonths,
      status: rec.status,
      missingReason: rec.missingReason,
      sourceHash: rec.sourceHash,
      dependencyCheck: rec.dependencyCheck,
      rejectedObservations: rec.rejectedObservations,
    };
    cells.push(cell);
    if (rec.status === 'ok') usable += 1;
    else reasons[rec.missingReason ?? 'MISSING'] = (reasons[rec.missingReason ?? 'MISSING'] ?? 0) + 1;
    /* 참고: 변환 의존을 빼고 값·발표일·이월만 */
    if (rec.status === 'ok') valueOnly += 1;
    else if (rec.status === 'missing' && (rec.missingReason === 'DEPENDENCY_MISSING' || rec.missingReason === 'DEPENDENCY_NOT_YET_RELEASED' || rec.missingReason === 'DEPENDENCY_RELEASE_UNKNOWN' || rec.missingReason === 'DEPENDENCY_SAME_DAY_TIME_UNVERIFIED')) {
      const raw = selectAsOf(series, cutoff, { ...policy, decisionMonth: m, transform: null, valueRule });
      if (raw.status === 'ok') valueOnly += 1;
    }
  }
  return {
    sourceVerified: true,
    initialValue: { numerator: have, denominator: denom, pct: pct(have, denom) },
    usableAtCutoff: { numerator: usable, denominator: denom, pct: pct(usable, denom) },
    usableValueOnly: { numerator: valueOnly, denominator: denom, pct: pct(valueOnly, denom) },
    status: 'ok',
    months: cells,
    missingMonths,
    missingReasons: reasons,
  };
}
