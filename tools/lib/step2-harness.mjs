/**
 * tools/lib/step2-harness.mjs — 로드맵 90 2단계: 비교 실행기(평가 하네스)
 *
 * 하는 일
 *  1) **1B 계약을 호출해** 검증한다. 결정월 M 마다 '그 달 컷오프에 이미 공개된 최신 값'을 골라
 *     레코드 15필드를 만들고 `validateRecord`(tools/lib/data-contract-1b.mjs)로 검사한다.
 *     - 누설(발표 전 값) 0건: `first_available_at` ≤ 그 달 컷오프. 컷오프 이후 값은 후보에서 뺀다.
 *     - **U-7 강제**: `carriedMonths` = (M − 관측월) − ⌈SLA÷30⌉ 이고 `carryMaxMonths` 를 넘으면
 *       그 시리즈·그 달을 **결측으로 내린다**(조용히 낡은 값으로 판정하지 않는다). `--strict-carry` 면 실행 중단.
 *  2) 후보 모형(US-BASE·US-C1·US-C2·US-V31·KR-BASE·KR-C1)을 **같은 국면 규칙**(engine/cycle.js 의
 *     classifySides + confirmSeasons)으로 돌린다. 규칙을 바꾸지 않고 입력만 바꿔 비교한다.
 *  3) 방향·국면·v31 대비 일치도만 낸다. **점수·인증은 내지 않는다**(§7 잠정, 3단계).
 *
 * 신호 시점 규칙(D6 · §6.3)
 *  - 변환(3개월 로그 변화·3M−6M 등)은 **관측월 L 에서** 계산한다. 이웃 달로 대신 채우지 않는다.
 *  - 결정월 M 의 판단은 'M 시점에 알 수 있던 최신 신호'(관측월 L*의 변환값)를 쓴다. 이때 M−L* 가
 *    계약의 직전 값 한도를 넘으면 그 신호는 쓰지 않는다.
 *  - 빈티지 '값'은 확보하지 못했다(1A O-1). 값은 **현재 개정치**이고, 그 사실을 결과에 표기한다.
 *
 * 하지 않는 것
 *  - 100점 채점, NBER·한국 기준순환일 라벨 대조(3단계).
 *  - 파일 쓰기(CLI 가 한다), 네트워크, 보호 대상(data/cycle.json·backtest.json·원장·app/*) 읽기/쓰기.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { classifySides, confirmSeasons, rollingZ } from '../../engine/cycle.js';
import { selectAsOf } from './vintage-select.mjs';
import { validateRecord, validateRecords, summarize as summarizeFindings, indexSeries, loadContract } from './data-contract-1b.mjs';
import {
  loadSnapshot,
  loadMonthlySeries,
  monthIndex,
  monthKeyOf,
  align,
  transformRaw,
  transformZ,
  combineGrowth,
  combineGrowthWithout,
  evaluateEligibility,
  COVERAGE_REL_PATH,
} from './step2-blocks.mjs';

const round = (x, d = 3) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const mean = (xs) => {
  const v = xs.filter((x) => x != null && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

export function stableStringify(value) {
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const out = {};
      for (const k of Object.keys(v).sort()) out[k] = walk(v[k]);
      return out;
    }
    return v;
  };
  return JSON.stringify(walk(value));
}

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/* ------------------------------------------------------------------ *
 * 컷오프 — 그 달 의사결정 가능 시점(마지막 세션)
 * ------------------------------------------------------------------ */

const isWeekend = (d) => d.getUTCDay() === 0 || d.getUTCDay() === 6;

/** 월별 컷오프. 달력에 그 해 목록이 있으면 공식 마지막 세션, 없으면 '그 달 마지막 평일'(근사). */
export function buildCutoffs(months, calendar) {
  const out = new Map();
  for (const mk of months) {
    const year = mk.slice(0, 4);
    const y = calendar?.exchanges?.XNYS?.years?.[year];
    let isoDate = null;
    let basis = 'last_weekday_approx';
    if (y && y.complete === true) {
      const hol = new Set((y.holidays || []).map((h) => (typeof h === 'string' ? h : h.date)));
      const [yy, mm] = mk.split('-').map(Number);
      const days = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
      for (let d = days; d >= 1; d -= 1) {
        const iso = `${mk}-${String(d).padStart(2, '0')}`;
        if (isWeekend(new Date(`${iso}T00:00:00Z`)) || hol.has(iso)) continue;
        isoDate = iso;
        break;
      }
      if (isoDate) basis = 'calendar';
    }
    if (!isoDate) {
      const [yy, mm] = mk.split('-').map(Number);
      let dt = new Date(Date.UTC(yy, mm, 0));
      while (isWeekend(dt)) dt = new Date(dt.getTime() - 86400000);
      isoDate = dt.toISOString().slice(0, 10);
    }
    out.set(mk, { isoDate, basis });
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 최초 공표일(1A 실측)
 * ------------------------------------------------------------------ */

export function loadReleaseDates(root) {
  const cov = JSON.parse(fs.readFileSync(path.join(root, COVERAGE_REL_PATH), 'utf8'));
  const out = new Map();
  for (const s of cov.us || []) {
    const w = s.windows?.[0];
    const map = new Map();
    for (const [m, d] of Object.entries(w?.firstReleaseByMonth || {})) map.set(m, d);
    out.set(s.series, { series: s.series, firstReleaseByMonth: map, source: '1A ALFRED 실측(첫 공표일)' });
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 1B 레코드 + 계약 게이트(U-7)
 * ------------------------------------------------------------------ */

const ceilSlaMonths = (days) => (days == null ? null : Math.max(0, Math.ceil(Number(days) / 30)));

/**
 * 결정월 M 에서 그때 알 수 있던 최신 관측월 L* 을 고른다.
 *  - US: firstReleaseByMonth[L] ≤ 컷오프 (공표일 실측)
 *  - KR: 공표일 실측이 없으므로 lagMonths(계약 SLA 최대 개월수)를 보수적으로 적용 → L ≤ M − lag
 */
export function pickAsOf({ monthlyMap, releaseMap, decisionMonth, cutoffDate, lagMonths = 0, maxBackMonths = 12, carryMaxMonths = null, publishLagSlaDays = 0, transform = null, releaseTimeVerified = true, releaseTimeEt = '08:30', valueRule = 'any' }) {
  /* v35 — 선택 로직은 tools/lib/vintage-select.mjs 의 selectAsOf 하나로 통일했다.
   * 여기서는 기존 호출부(2단계) 호환을 위해 반환 형태만 old pickAsOf 로 되돌린다.
   * 계약 carryMaxMonths 를 넘기면(v35 부터는 contractGate 도 selectAsOf 를 직접 부른다) 한도도 적용된다. */
  const rec = selectAsOf(
    { id: null, values: monthlyMap, releases: releaseMap?.size ? releaseMap : null, verified: true, sourceHash: null },
    cutoffDate,
    {
      decisionMonth,
      carryMaxMonths: carryMaxMonths == null ? Number.POSITIVE_INFINITY : carryMaxMonths,
      publishLagSlaDays,
      minBackMonths: lagMonths,
      transform,
      maxBackMonths,
      releaseTimeVerified,
      releaseTimeEt,
      valueRule,
    },
  );
  if (rec.status !== 'ok') return null;
  return { obsMonth: rec.observationMonth, gapMonths: rec.gapMonths, value: rec.value, firstAvailableAt: rec.releaseDate };
}

export function buildRecord({ spec, rec, fetchedAt, quality = 'revised' }) {
  const slaMonths = ceilSlaMonths(spec.publishLagSlaDays);
  const carriedMonths = slaMonths == null ? 0 : Math.max(0, rec.gapMonths - slaMonths);
  const isKr = spec.country === 'KR';
  return {
    country: spec.country,
    series_id: spec.id,
    source: { provider: spec.provider, seriesId: spec.seriesId ?? spec.id, url: spec.url ?? '' },
    observation_period: rec.obsMonth,
    first_available_at: isKr ? null : rec.firstAvailableAt,
    vintage_at: isKr ? null : rec.firstAvailableAt,
    fetched_at: fetchedAt,
    timezone: isKr ? 'Asia/Seoul' : 'America/New_York',
    value: rec.value,
    unit: spec.unit,
    adjustment: spec.adjustment,
    quality: isKr ? 'revised' : quality,
    snapshot_hash: null,
    track: spec.vintageTrack,
    publish_stage: isKr ? 'revised' : 'initial',
    carriedMonths,
    /* 값의 성격을 숨기지 않는다 — 빈티지 '값'은 없다(1A O-1). */
    valueSource: 'current-revision',
    gapMonths: rec.gapMonths,
    decidedFor: rec.decisionMonth,
  };
}

/**
 * 결정월별 as-of 표를 만들고 1B 계약으로 검증한다.
 *  - 반환 used: Map<seriesId, Map<결정월, {obsMonth, value, gapMonths, carriedMonths} | null>>
 *    null 은 '그 달에 쓸 수 있는 값이 없음(미공표 또는 직전 값 한도 초과)'
 *  - onCarryExceeded: 'drop'(기본, 결측 처리·기록) | 'abort'(즉시 중단)
 */
export function contractGate({ root, snapshot, contract, months, cutoffs, releases, seriesIds, fetchedAt, cutoffShiftDays = 0, onCarryExceeded = 'drop' }) {
  const map = indexSeries(contract);
  const monthly = new Map();
  for (const id of seriesIds) monthly.set(id, loadMonthlySeries(root, { snapshot, seriesId: id }));

  const used = new Map();
  const accepted = [];
  const events = [];
  const shiftedChoices = [];

  for (const id of seriesIds) {
    const spec = map.get(id);
    if (!spec) throw new Error(`계약에 없는 시리즈를 쓰려 했다: ${id}`);
    const rel = releases.get(id)?.firstReleaseByMonth ?? null;
    const lagMonths = spec.country === 'KR' ? Number(spec.publishLagSlaMaxMonths ?? ceilSlaMonths(spec.publishLagSlaDays) ?? 0) : 0;
    const perMonth = new Map();
    for (const mk of months) {
      const cut = cutoffs.get(mk);
      let cutoffDate = cut.isoDate;
      if (cutoffShiftDays) cutoffDate = new Date(new Date(`${cutoffDate}T00:00:00Z`).getTime() + cutoffShiftDays * 86400000).toISOString().slice(0, 10);
      /* v35 — pickAsOf 대신 selectAsOf(series, cutoff, policy)로 계약 이월 한도까지 한 번에 검사한다. */
      const sel = selectAsOf(
        { id, values: monthly.get(id), releases: rel?.size ? rel : null, verified: true, sourceHash: null },
        cutoffDate,
        {
          decisionMonth: mk,
          carryMaxMonths: spec.carryMaxMonths ?? 0,
          publishLagSlaDays: spec.publishLagSlaDays ?? 0,
          minBackMonths: lagMonths,
          transform: null,
          maxBackMonths: 12,
          releaseTimeVerified: true,
          releaseTimeEt: '08:30',
          valueRule: 'any',
        },
      );
      if (sel.status === 'carry_exceeded') {
        const rej = [...sel.rejectedObservations].reverse().find((r) => r.reason === 'CARRY_EXCEEDED') ?? {};
        const carryHit = {
          code: 'CONTRACT_CARRY_EXCEEDED',
          severity: 'error',
          message: `${id}: 직전 값 ${sel.carryMonths}개월 사용 > 한도 ${spec.carryMaxMonths}개월`,
        };
        events.push({ code: 'CONTRACT_CARRY_EXCEEDED', seriesId: id, m: mk, obsMonth: rej.observationMonth ?? null, carriedMonths: sel.carryMonths, limit: spec.carryMaxMonths, action: onCarryExceeded === 'abort' ? 'abort' : 'drop_to_missing' });
        if (onCarryExceeded === 'abort') {
          const err = new Error(`직전 값 한도 초과로 실행을 멈춘다(U-7): ${carryHit.message}`);
          err.findings = [carryHit];
          throw err;
        }
        perMonth.set(mk, null);
        continue;
      }
      if (sel.status !== 'ok') {
        perMonth.set(mk, null);
        events.push({ code: 'NO_PUBLISHED_VALUE', seriesId: id, m: mk, note: `그 달 컷오프에 공개된 값이 없다(${sel.missingReason ?? sel.status})` });
        continue;
      }
      const rec = { obsMonth: sel.observationMonth, gapMonths: sel.gapMonths, value: sel.value, firstAvailableAt: sel.releaseDate, carriedMonths: sel.carryMonths };
      if (cutoffShiftDays) shiftedChoices.push({ id, m: mk, obsMonth: rec.obsMonth });
      const record = buildRecord({ spec, rec: { ...rec, decisionMonth: mk }, fetchedAt });
      const findings = validateRecord(contract, record, { now: fetchedAt });
      const hardErrors = findings.filter((f) => f.severity === 'error' && f.code !== 'CONTRACT_CARRY_EXCEEDED');
      if (hardErrors.length) {
        const err = new Error(`1B 계약 위반으로 실행을 멈춘다: ${hardErrors.map((f) => f.message).join(' / ')}`);
        err.findings = hardErrors;
        throw err;
      }
      perMonth.set(mk, {
        obsMonth: rec.obsMonth,
        value: rec.value,
        gapMonths: rec.gapMonths,
        carriedMonths: sel.carryMonths,
        firstAvailableAt: rec.firstAvailableAt,
      });
      accepted.push(record);
    }
    used.set(id, perMonth);
  }

  const findings = validateRecords(contract, accepted, { now: fetchedAt });
  return { monthly, used, records: accepted, findings, summary: summarizeFindings(findings), events, shiftedChoices };
}

/* ------------------------------------------------------------------ *
 * 모형 실행
 * ------------------------------------------------------------------ */

/** 모형이 쓰는 계약 시리즈 목록(데이터 없는 후보의 null 계열은 제외). */
export function modelSeriesIds(model) {
  const ids = new Set();
  for (const b of model.growth?.blocks || []) if (b.series) ids.add(b.series);
  for (const b of model.inflation?.blocks || []) if (b.series) ids.add(b.series);
  for (const s of model.gate?.series || []) ids.add(s);
  for (const s of model.rateAxis?.series || []) ids.add(s);
  for (const s of [model.rateAxis?.baseRate, model.rateAxis?.coreCpi].filter(Boolean)) ids.add(s);
  return [...ids];
}

/**
 * 시리즈 값 배열 만들기.
 *  - 결정월(계약 게이트가 돈 달): 그 달에 쓸 수 있는 최신 관측값(없으면 null)
 *  - 그 밖의 과거 달: 원값(그 달 관측치)
 * 반환 { raw: number[], signalMonth: (string|null)[] }
 */
export function seriesArray({ months, evalSet, monthlyMap, usedMap }) {
  const raw = [];
  const signalMonth = [];
  for (const m of months) {
    if (evalSet.has(m)) {
      const u = usedMap?.get(m);
      raw.push(u ? u.value : null);
      signalMonth.push(u ? u.obsMonth : null);
    } else {
      const v = monthlyMap.get(m);
      raw.push(v == null || !Number.isFinite(v) ? null : v);
      signalMonth.push(v == null ? null : m);
    }
  }
  return { raw, signalMonth };
}

/** 월별 블록 z. 변환은 관측월 기준이므로, 결정월에는 '그때 알 수 있던 최신 신호'를 그대로 쓴다. */
export function blockZTable({ model, months, monthly, used }) {
  const byBlock = new Map();
  const anomalies = new Set();
  for (const b of model.growth?.blocks || []) {
    if (!b.series) continue;
    const map = monthly.get(b.series);
    if (!map) throw new Error(`시리즈 데이터 없음: ${b.series}`);
    const values = align(months, map);
    const raw = transformRaw(b.transform, values);
    const z = transformZ(b.transform, values);
    if (b.transform === 'exports3m') {
      /* 한국 수출 이상치(v31·40R): |YoY| > 40% 인 달은 수출 축 제외 → 선행 단독(제한적 참고). */
      for (let i = 0; i < raw.length; i += 1) {
        if (raw[i] != null && Math.abs(raw[i]) > 40) {
          z[i] = null;
          anomalies.add(months[i]);
        }
      }
    }
    /* 결정월 위치 i 에는 그때 알 수 있던 최신 신호(관측월 j 의 z)를 놓는다. 없으면 null. */
    const usedMap = used?.get(b.series);
    const applied = months.map((m, i) => {
      /* 계약 게이트가 판단한 달이면 그 판단을 따른다(null = 미공표·직전 값 한도 초과 → 결측). */
      if (usedMap && usedMap.has(m)) {
        const u = usedMap.get(m);
        if (!u) return null;
        const j = monthIndex(u.obsMonth) - monthIndex(months[0]);
        return j >= 0 && j < z.length ? z[j] : null;
      }
      return z[i];
    });
    if (!byBlock.has(b.block)) byBlock.set(b.block, { z: new Array(months.length).fill(null), series: [] });
    const entry = byBlock.get(b.block);
    entry.series.push(b.series);
    for (let i = 0; i < months.length; i += 1) {
      if (applied[i] == null) continue;
      entry.z[i] = entry.z[i] == null ? applied[i] : (entry.z[i] + applied[i]) / 2;
    }
  }
  const rows = months.map((m, i) => {
    const blocks = {};
    for (const [k, v] of byBlock) blocks[k] = v.z[i];
    return { m, blocks };
  });
  return { rows, anomalies, blocks: Object.fromEntries([...byBlock].map(([k, v]) => [k, v.series])) };
}

/** 물가축 I — B4 계열의 pi3m6m 평균(결측 계열 재가중, 방향 충돌 시 확정 유보 — v31 규칙). */
export function inflationSeries({ model, months, monthly, used }) {
  const parts = [];
  for (const b of model.inflation?.blocks || []) {
    const map = monthly.get(b.series);
    const values = align(months, map);
    const raw = transformRaw(b.transform, values);
    const usedMap = used?.get(b.series);
    const applied = months.map((m, i) => {
      if (usedMap && usedMap.has(m)) {
        const u = usedMap.get(m);
        if (!u) return null;
        const j = monthIndex(u.obsMonth) - monthIndex(months[0]);
        return j >= 0 && j < raw.length ? raw[j] : null;
      }
      return raw[i];
    });
    parts.push({ series: b.series, weight: Number(b.weight) || 1, values: applied });
  }
  return months.map((m, i) => {
    const avail = parts.filter((p) => p.values[i] != null);
    if (!avail.length) return { m, i: null, conflict: false, parts: {} };
    const wsum = avail.reduce((s, p) => s + p.weight, 0);
    const val = avail.reduce((s, p) => s + p.values[i] * (p.weight / wsum), 0);
    const dir = (v) => (v == null ? 0 : v > 0.05 ? 1 : v < -0.05 ? -1 : 0);
    const dirs = avail.map((p) => dir(p.values[i]));
    return {
      m,
      i: round(val, 3),
      conflict: dirs.includes(1) && dirs.includes(-1),
      singleSource: avail.length === 1,
      parts: Object.fromEntries(parts.map((p) => [p.series, round(p.values[i], 3)])),
    };
  });
}

/** 모형 하나 실행. 국면 규칙은 엔진 그대로(classifySides → 집중 게이트 반영 → confirmSeasons). */
export function runModel({ model, months, evalSet, monthly, used, initialSeason = null, applyConcentration = true }) {
  const bz = blockZTable({ model, months, monthly, used });
  const infl = inflationSeries({ model, months, monthly, used });

  /* 금리 R — v31 미국은 DFII5 Z, 한국은 실질 기준금리(baseRate − 근원CPI YoY) Z. 경보·표시용. */
  let rateZ = null;
  if (model.rateAxis?.kind === 'realPolicy') {
    const base = align(months, monthly.get(model.rateAxis.baseRate) ?? new Map());
    const core = align(months, monthly.get(model.rateAxis.coreCpi) ?? new Map());
    const real = months.map((m, i) => {
      const a = i >= 12 ? core[i - 12] : null;
      if (core[i] == null || a == null || a <= 0 || base[i] == null) return null;
      return base[i] - (core[i] / a - 1) * 100;
    });
    rateZ = rollingZ(real);
  } else if (model.rateAxis?.series?.length) {
    rateZ = rollingZ(align(months, monthly.get(model.rateAxis.series[0]) ?? new Map()));
  }

  const gateVals = {};
  for (const id of model.gate?.series || []) gateVals[id] = align(months, monthly.get(id) ?? new Map());

  const rowsBase = months.map((m, idx) => {
    const combo = combineGrowth(model, bz.rows[idx].blocks);
    const inf = infl[idx];
    const t10 = gateVals.T10Y3M ? gateVals.T10Y3M[idx] : null;
    const prev = idx > 0 && gateVals.T10Y3M ? gateVals.T10Y3M[idx - 1] : null;
    const pivot = t10 != null && t10 >= 0 && prev != null && prev < 0;
    const nfci = gateVals.NFCI ? gateVals.NFCI[idx] : null;
    return {
      m,
      g: combo.g,
      i: inf.i,
      r: rateZ ? round(rateZ[idx], 3) : null,
      nfci: nfci == null ? null : round(nfci, 3),
      pivot: Boolean(pivot) && (model.gate?.rules || []).includes('pivot'),
      inflationConflict: Boolean(inf.conflict),
      exportAxisExcluded: bz.anomalies.has(m),
      concentrationBlocked: applyConcentration && combo.concentrationBlocked,
      concentrationMaxWeight: combo.maxEffectiveWeight,
      concentrationRuleApplied: applyConcentration,
      parts: { inflation: inf.parts, effectiveWeights: combo.effectiveWeights, blockCoverage: combo.coverage },
    };
  });

  let rows = classifySides(rowsBase);
  rows = rows.map((r) =>
    r.concentrationBlocked
      ? {
          ...r,
          strength: 'weak',
          confirmable: false,
          why: `${r.why || ''} · 결측 재가중으로 단일 블록 실효 가중 ${r.concentrationMaxWeight} > 0.50 — 신규 확정 보류`.trim(),
        }
      : r,
  );
  rows = confirmSeasons(rows, { initialSeason });

  /* 빼보기: 블록 하나를 뺐을 때 G 방향이 뒤집힌 달(기여도 실측). */
  const leaveOneOut = {};
  for (const blk of Object.keys(bz.blocks)) {
    let flips = 0;
    let tested = 0;
    for (let i = 0; i < months.length; i += 1) {
      if (evalSet && !evalSet.has(months[i])) continue;
      const full = rows[i].g;
      const without = combineGrowthWithout(model, bz.rows[i].blocks, blk);
      if (full == null || without == null) continue;
      tested += 1;
      if (Math.sign(full) !== Math.sign(without)) flips += 1;
    }
    leaveOneOut[blk] = { flips, tested, flipPct: tested ? round((flips / tested) * 100, 1) : null };
  }

  const evalRows = rows.filter((r) => evalSet.has(r.m));
  const seasonCounts = {};
  const transitions = [];
  let prevSeason = null;
  for (const r of evalRows) {
    if (r.season) seasonCounts[r.season] = (seasonCounts[r.season] || 0) + 1;
    if (r.season && prevSeason && r.season !== prevSeason) transitions.push({ m: r.m, from: prevSeason, to: r.season });
    if (r.season) prevSeason = r.season;
  }
  const gVals = evalRows.map((r) => r.g);
  return {
    id: model.id,
    label: model.label,
    kind: model.kind,
    country: model.country,
    track: model.track ?? 'US-ALFRED',
    scorable: model.scorable !== false,
    months: evalRows.length,
    signalMonths: evalRows.filter((r) => r.g != null && r.i != null).length,
    seasonCounts,
    transitions,
    confirmedSeasonLast: [...evalRows].reverse().find((r) => r.season)?.season ?? null,
    g: {
      mean: round(mean(gVals), 3),
      min: round(Math.min(...gVals.filter((v) => v != null)), 3),
      max: round(Math.max(...gVals.filter((v) => v != null)), 3),
    },
    concentrationBlockedMonths: evalRows.filter((r) => r.concentrationBlocked).length,
    limitedReferenceMonths: evalRows.filter((r) => r.limitedReference).length,
    leaveOneOut,
    rows: evalRows.map((r) => ({
      m: r.m,
      g: r.g,
      i: r.i,
      rawSeason: r.rawSeason,
      season: r.season,
      status: r.status,
      strength: r.strength,
      effectiveWeights: r.parts.effectiveWeights,
      blockCoverage: r.parts.blockCoverage,
    })),
  };
}

/** 모형 A ↔ B 국면·방향 일치도. */
export function agreement(a, b) {
  let same = 0;
  let both = 0;
  let dirSame = 0;
  let dirBoth = 0;
  for (let i = 0; i < Math.min(a.rows.length, b.rows.length); i += 1) {
    const ra = a.rows[i];
    const rb = b.rows[i];
    if (ra.season && rb.season) {
      both += 1;
      if (ra.season === rb.season) same += 1;
    }
    if (ra.g != null && rb.g != null) {
      dirBoth += 1;
      if (Math.sign(ra.g) === Math.sign(rb.g)) dirSame += 1;
    }
  }
  return {
    a: a.id,
    b: b.id,
    seasonSame: same,
    seasonBoth: both,
    seasonAgreePct: both ? round((same / both) * 100, 1) : null,
    directionSame: dirSame,
    directionBoth: dirBoth,
    directionAgreePct: dirBoth ? round((dirSame / dirBoth) * 100, 1) : null,
  };
}

export { loadContract, loadSnapshot, monthIndex, monthKeyOf };
