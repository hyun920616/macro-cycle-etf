#!/usr/bin/env node
/**
 * tools/v39_kr_appendix_recheck.mjs — v39 한국 부록(소매판매 ②-1) 복원 및 2017·2020 재검증
 *
 * 사전 등록: docs/r39-kr-appendix-preregistration.md (커밋 9a434ff — 평가 전 커밋)
 *  - 이 스크립트는 그 문서의 규칙을 그대로 실행한다. 결과를 보고 창·정의·판정 규칙을 바꾸지 않는다.
 *  - 오프라인·결정적(시각·Math.random 없음). 네트워크 없음.
 *  - v38 원본(audit/v38/*, tools/v38_kr_vintage_recheck.mjs, data/r38-kr-vintage-inputs.json, docs/r38-*, tests/roadmap90-v38.test.js)과
 *    보호 대상(data/backtest.json·data/cycle.json·data/data-contract-1b.json·data/market-calendars.json·
 *    data/r36-shadow-log.json·data/r39-kr-c1-shadow-log.json·app/*·audit/v36/*·audit/v37/*·tools/v37_two_tables.mjs)를 쓰지 않는다.
 *
 * 입력: data/r39-kr-appendix-vintage-inputs.json — v38 이중 전사 본문 표 + v39 부록(소매판매 ②-1 계절조정 총지수,
 *       광공업 ② 계절조정지수) 이중 전사(PyMuPDF·pypdf 일치분만). 최신 ECOS 개정치(K-Rev) 없음.
 *
 * 산출 (audit/v39/)
 *  - kr-appendix-inputs.csv          : 자료표 — obs_month·scheduled_decision_month·release_date/available_decision_date·
 *                                      release_month·delayed·cutoff_date·시리즈·대상 월(M·M−3, 동행지수 M−1)·값·기준연도·판·쪽·SHA·URL
 *  - kr-appendix-computability.csv   : 20개 슬롯 × 모형별 계산 가능/미계산 사유·유효 이력 개수
 *  - kr-appendix-results.csv / .json : 결과표 — 주 비교(KR-D1·동행지수 z-level A2), 보조(동행지수 단순 전월 변화
 *                                      보합=직전 방향 유지 vs 엄격 <0 두 규칙 분리, 두 모형 A1), 지연 공개·보합 확인
 *  - kr-appendix-manifest.json       : 산출 파일 SHA-256·행 수·핵심 확인 사실·보호 대상 기준 SHA-256
 *
 * 사용
 *   node tools/v39_kr_appendix_recheck.mjs           # 산출 쓰기
 *   node tools/v39_kr_appendix_recheck.mjs --print   # 쓰지 않고 요약만
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { clopperPearson, round } from './lib/audit-v36.mjs';
import { CYCLE_PARAMS, monthIndexOf, rollingZ } from '../engine/cycle.js';
import { directionSeries, eventsFromDirection } from './lib/step3-score.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const AUDIT = path.join(ROOT, 'audit/v39');
const PREREG = 'docs/r39-kr-appendix-preregistration.md';
const DATA = 'data/r39-kr-appendix-vintage-inputs.json';
const LABELS = ['[실측-당시값]', '[참고-개정치]', '[잠정치]', '[합성-스트레스]', '[확인불가]'];

const mIdx = (mk) => { const [y, m] = mk.split('-').map(Number); return y * 12 + (m - 1); };
const mKey = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
const rangeMonths = (a, b) => { const o = []; for (let i = mIdx(a); i <= mIdx(b); i += 1) o.push(mKey(i)); return o; };
const addMonths = (mk, n) => mKey(mIdx(mk) + n);
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const sha256Buf = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const sha256File = (rel) => sha256Buf(fs.readFileSync(path.join(ROOT, rel)));
const csvCell = (v) => { const s = v == null ? '' : String(v); return /["\n\r,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csvLine = (cells) => cells.map(csvCell).join(',');
const roundN = (x, d = 4) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const lastDayOfMonth = (mk) => { const [y, m] = mk.split('-').map(Number); return `${mk}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };
const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86400000);

export const WINDOW_DEFS = [
  {
    id: 'peak-2017', label: '2017-09', labelType: 'peak', labelDir: 'down', labelStatus: 'provisional',
    anchor: '2017-05', evalMonths: ['2017-06', '2017-07', '2017-08', '2017-09', '2017-10', '2017-11', '2017-12'],
    postChecks: ['2018-01', '2018-02'],
  },
  {
    id: 'trough-2020', label: '2020-05', labelType: 'trough', labelDir: 'up', labelStatus: 'provisional',
    anchor: '2020-01', evalMonths: ['2020-02', '2020-03', '2020-04', '2020-05', '2020-06', '2020-07', '2020-08'],
    postChecks: ['2020-09', '2020-10'],
  },
];

/* 시리즈 정의 — v39 는 소매판매·광공업을 부록 장기 월별표에서 읽는다. */
export const TABLE_SPECS = {
  cycle: {
    series: '동행지수 순환변동치(수준)',
    source: '경기종합지수 부록(동행지수 순환변동치, 수준)',
    kind: 'sa', getMonths: (e) => e.tables?.cycle?.months, getPage: (e) => e.tables?.cycle?.fitzPage,
    getBase: (e) => e.baseYearCycle, dual: (e) => e.tables?.cycle?.dualAgree === true,
  },
  gong: {
    series: '광공업생산지수(계절조정) — 부록 ②',
    source: '산업활동동향 부록 ② 계절조정지수·증감률(광공업 지수 열)',
    kind: 'sa', getMonths: (e) => e.appendix?.gong?.months, getPage: (e) => e.appendix?.gong?.fitzPage,
    getBase: (e) => e.appendix?.gong?.baseYear ?? e.baseYearGong, dual: (e) => e.appendix?.gong?.dualAgree === true,
  },
  retail: {
    series: '소매판매액지수(계절조정, 총지수) — 부록 ②-1',
    source: '산업활동동향 부록 ②-1 지수(계절조정) 총지수 열',
    kind: 'sa', getMonths: (e) => e.appendix?.retail?.months, getPage: (e) => e.appendix?.retail?.fitzPage,
    getBase: (e) => e.appendix?.retail?.baseYear ?? e.baseYearRetail, dual: (e) => e.appendix?.retail?.dualAgree === true,
  },
  emp: {
    series: '취업자(계절조정, 천명)',
    source: '고용동향 표 11 전체 경제활동인구(계절조정) 총괄',
    kind: 'emp', getMonths: (e) => e.tables?.emp?.months, getPage: (e) => e.tables?.emp?.fitzPage,
    getBase: () => null, dual: (e) => e.tables?.emp?.dualAgree === true,
  },
};

export function buildData(input) {
  const byPub = (a, b) => (a.published === b.published ? a.surveyMonth.localeCompare(b.surveyMonth) : a.published.localeCompare(b.published));
  const sa = input.editions.filter((e) => e.kind === 'sa').slice().sort(byPub);
  const emp = input.editions.filter((e) => e.kind === 'emp').slice().sort(byPub);
  return {
    input, sa, emp,
    saBySurvey: new Map(sa.map((e) => [e.surveyMonth, e])),
    empBySurvey: new Map(emp.map((e) => [e.surveyMonth, e])),
    bySurvey: new Map(input.editions.map((e) => [`${e.kind}:${e.surveyMonth}`, e])),
  };
}

/** 슬롯(예정 평가월 D = obsMonth+1)의 시점 열과 실제 공개 컷오프. */
export function cutoffFor(slot, data) {
  const M = addMonths(slot, -1);
  const s = data.saBySurvey.get(M);
  const e = data.empBySurvey.get(M);
  if (!s || !e) return null;
  const releaseDate = s.published >= e.published ? s.published : e.published;
  const scheduledMonthEnd = lastDayOfMonth(slot);
  const delayed = releaseDate > scheduledMonthEnd;
  return {
    decisionSlot: slot,
    observationMonth: M,
    scheduledDecisionMonth: slot,
    scheduledMonthEnd,
    releaseDate,
    availableDecisionDate: releaseDate,
    releaseMonth: releaseDate.slice(0, 7),
    delayed,
    delayDays: delayed ? daysBetween(scheduledMonthEnd, releaseDate) : 0,
    cutoffDate: releaseDate,
    saEdition: { surveyMonth: s.surveyMonth, published: s.published, pressTime: s.pressTime, pressTimeBasis: s.pressTimeBasis, sha256: s.sha256, url: s.url, listNo: s.listNo },
    empEdition: { surveyMonth: e.surveyMonth, published: e.published, pressTime: e.pressTime, pressTimeBasis: e.pressTimeBasis, sha256: e.sha256, url: e.url, listNo: e.listNo },
    basis: (s.pressTimeBasis === 'cover' && e.pressTimeBasis === 'cover') ? 'both cover press-time confirmed' : 'board published date (cover press-time not text-readable for at least one)',
  };
}

const listOfKind = (kind, data) => (kind === 'sa' ? data.sa : data.emp);

/** C 까지 발표된 판 중 targetMonth 를 인쇄한 가장 최근 판의 값(기준연도 일치 요구). */
export function selectValue({ kind, table, targetMonth, cutoffDate, requiredBase, data }) {
  const sp = TABLE_SPECS[table];
  let best = null;
  for (const e of listOfKind(kind, data)) {
    if (e.published > cutoffDate) continue;
    if (requiredBase != null && sp.getBase(e) !== requiredBase) continue;
    const months = sp.getMonths(e);
    if (!months || months[targetMonth] == null) continue;
    if (!sp.dual(e)) continue;
    if (!best || e.published > best.published || (e.published === best.published && e.surveyMonth > best.surveyMonth)) best = e;
  }
  if (!best) return null;
  const months = sp.getMonths(best);
  return {
    value: months[targetMonth],
    editionSurveyMonth: best.surveyMonth, published: best.published, pressTime: best.pressTime, pressTimeBasis: best.pressTimeBasis,
    page: sp.getPage(best) ?? null, baseYear: sp.getBase(best), sha256: best.sha256, url: best.url, listNo: best.listNo,
    dualAgree: true, source: sp.source,
  };
}

function earliestMonthAvailable({ kind, table, cutoffDate, requiredBase, data }) {
  const sp = TABLE_SPECS[table];
  let min = null;
  for (const e of listOfKind(kind, data)) {
    if (e.published > cutoffDate) continue;
    if (requiredBase != null && sp.getBase(e) !== requiredBase) continue;
    if (!sp.dual(e)) continue;
    const months = sp.getMonths(e) ?? {};
    for (const m of Object.keys(months)) if (min == null || m < min) min = m;
  }
  return min;
}

/**
 * 슬롯 D 에서 한 블록의 as-of 시계열을 만들어 Z(M)을 계산한다.
 *  - transform 'level'   : 수준을 그대로 rollingZ (동행지수 순환변동치 수준 표준화 = z-level)
 *  - transform 'level3m' : 100×ln(v_t/v_{t−3}) → rollingZ (KR-D1 블록)
 *  - cutoffOverride     : 예정 평가월 말일 as-of 검증용(그 날짜까지 발표된 판만).
 */
export function computeBlockAt({ slot, kind, table, transform, data, cutoffOverride = null }) {
  const cut = cutoffFor(slot, data);
  if (!cut) return { status: 'uncomputed', g: null, reason: 'CUTOFF_EDITION_MISSING', detail: {} };
  const sp = TABLE_SPECS[table];
  const M = cut.observationMonth;
  const cutoffDate = cutoffOverride ?? cut.cutoffDate;
  const curEdition = kind === 'sa' ? data.saBySurvey.get(M) : data.empBySurvey.get(M);
  const requiredBase = kind === 'sa' ? sp.getBase(curEdition) : null;
  const earliest = earliestMonthAvailable({ kind, table, cutoffDate, requiredBase, data });
  if (!earliest) {
    return { status: 'uncomputed', g: null, reason: 'INPUT_MISSING', detail: { M, baseYear: requiredBase, cutoffDate, missing: { month: M } } };
  }
  const months = rangeMonths(earliest > addMonths(M, -125) ? earliest : addMonths(M, -125), M);
  const raw = months.map((t) => selectValue({ kind, table, targetMonth: t, cutoffDate, requiredBase, data }));
  const rawVals = raw.map((r) => (r ? r.value : null));
  const atM = rawVals[rawVals.length - 1];
  let vals;
  if (transform === 'level') {
    vals = rawVals.slice();
  } else if (transform === 'level3m') {
    vals = months.map((t, i) => {
      const a = rawVals[i];
      const j = i - 3;
      const b = j >= 0 ? rawVals[j] : null;
      return (a != null && b != null && a > 0 && b > 0) ? 100 * Math.log(a / b) : null;
    });
  } else {
    return { status: 'uncomputed', g: null, reason: `UNKNOWN_TRANSFORM:${transform}`, detail: {} };
  }
  const idxM = months.length - 1;
  const priorValid = vals.slice(0, idxM).filter((v) => v != null && Number.isFinite(v)).length;
  const totalValid = vals.filter((v) => v != null && Number.isFinite(v)).length;
  const firstValidTransformMonth = months.find((t, i) => vals[i] != null) ?? null;
  const earliestRawRecorded = raw.find((r) => r != null) ?? null;
  const baseDetail = {
    M, cutoffDate, baseYear: requiredBase, cutoffSaEdition: cut.saEdition.surveyMonth, cutoffEmpEdition: cut.empEdition.surveyMonth,
    earliestRawMonth: earliest, earliestRecordedEdition: earliestRawRecorded?.editionSurveyMonth ?? null,
    earliestRecordedPage: earliestRawRecorded?.page ?? null,
    firstValidTransformMonth, priorValid, totalValid, spanMonths: months.length, source: sp.source,
  };
  if (atM == null) {
    return { status: 'uncomputed', g: null, reason: 'INPUT_MISSING_M', detail: { ...baseDetail, missing: { month: M } } };
  }
  if (transform === 'level3m') {
    const m3 = addMonths(M, -3);
    const i3 = months.indexOf(m3);
    const v3 = i3 >= 0 ? rawVals[i3] : null;
    if (v3 == null) {
      return { status: 'uncomputed', g: null, reason: 'INPUT_MISSING_M3', detail: { ...baseDetail, missing: { month: m3 } } };
    }
  }
  if (priorValid < CYCLE_PARAMS.zMin) {
    return { status: 'uncomputed', g: null, reason: 'HISTORY_LT_60', detail: { ...baseDetail, requiredPrior: CYCLE_PARAMS.zMin } };
  }
  const zArr = rollingZ(vals);
  const z = zArr[idxM];
  if (z == null) return { status: 'uncomputed', g: null, reason: 'HISTORY_LT_60', detail: { ...baseDetail, requiredPrior: CYCLE_PARAMS.zMin } };
  return {
    status: 'computed', g: roundN(z, 4), reason: null,
    detail: { ...baseDetail, windowMonthsUsed: Math.min(120, totalValid) },
  };
}

/** 동행지수 단순 전월 변화(보조): 슬롯 D 에서 v(M) − v(M−1), 같은 기준연도. */
export function computeCoincidentDiffAt({ slot, data, cutoffOverride = null }) {
  const cut = cutoffFor(slot, data);
  if (!cut) return { status: 'uncomputed', value: null, reason: 'CUTOFF_EDITION_MISSING' };
  const M = cut.observationMonth;
  const cutoffDate = cutoffOverride ?? cut.cutoffDate;
  const cur = data.saBySurvey.get(M);
  const base = TABLE_SPECS.cycle.getBase(cur);
  const a = selectValue({ kind: 'sa', table: 'cycle', targetMonth: M, cutoffDate, requiredBase: base, data });
  const b = selectValue({ kind: 'sa', table: 'cycle', targetMonth: addMonths(M, -1), cutoffDate, requiredBase: base, data });
  if (!a) return { status: 'uncomputed', value: null, reason: 'INPUT_MISSING_M', detail: { M, baseYear: base, cutoffDate } };
  if (!b) return { status: 'uncomputed', value: null, reason: 'INPUT_MISSING_M1', detail: { M, baseYear: base, cutoffDate } };
  return {
    status: 'computed', value: roundN(a.value - b.value, 4), reason: null,
    detail: { M, baseYear: base, vM: a.value, vM1: b.value, editionM: a.editionSurveyMonth, editionM1: b.editionSurveyMonth, pageM: a.page, pageM1: b.page, cutoffDate },
  };
}

/** 부호 기반 보조(동행지수 단순 전월 변화) → g=±1 rows (보합 0 은 직전 부호 유지 = hold/carry-over). */
export function diffRowsToSignRowsHold(rows) {
  let side = null;
  return rows.map((r) => {
    if (r.g != null && Number.isFinite(r.g)) {
      if (r.g > 0) side = 'up'; else if (r.g < 0) side = 'down';
    }
    return { m: r.m, g: side == null ? null : (side === 'up' ? 1 : -1) };
  });
}

/** 엄격 규칙: 실제 <0 만 하락, >0 만 상승. 보합(0)은 신호 없음(null) → 연속 확인을 끊는다. */
export function diffRowsToSignRowsStrict(rows) {
  return rows.map((r) => {
    if (r.g == null || !Number.isFinite(r.g)) return { m: r.m, g: null };
    if (r.g > 0) return { m: r.m, g: 1 };
    if (r.g < 0) return { m: r.m, g: -1 };
    return { m: r.m, g: null };
  });
}

/** 사전 등록 §3-5 판정 규칙(순수 함수 — 회귀 테스트에서 직접 검증). */
export function classifyLabelStatus({ computableCount, sameDirEvalCount, nearOutside, definition }) {
  if (computableCount === 0) return '미계산(평가 불가)';
  if (sameDirEvalCount > 0) return '적중';
  if (nearOutside) return definition === 'A2' ? '확인은 됐으나 미탐' : '미탐';
  return '미탐';
}

/** 예정 평가월 말일(as-of) 계산 — 지연 공개 판(2018-01 판 → 2018-03-02)을 예정 평가월 판정에 넣지 않는다. */
export function evaluateScheduledAsOf({ slot, cutoffDate, data }) {
  const cut = cutoffFor(slot, data);
  if (!cut) return { slot, cutoffDate, missing: true };
  const b1p = computeBlockAt({ slot, kind: 'sa', table: 'gong', transform: 'level3m', data, cutoffOverride: cutoffDate });
  const b1b = computeBlockAt({ slot, kind: 'sa', table: 'retail', transform: 'level3m', data, cutoffOverride: cutoffDate });
  const b2 = computeBlockAt({ slot, kind: 'emp', table: 'emp', transform: 'level3m', data, cutoffOverride: cutoffDate });
  const cz = computeBlockAt({ slot, kind: 'sa', table: 'cycle', transform: 'level', data, cutoffOverride: cutoffDate });
  const cd = computeCoincidentDiffAt({ slot, data, cutoffOverride: cutoffDate });
  const M = cut.observationMonth;
  const cur = data.saBySurvey.get(M);
  const retailM3 = selectValue({ kind: 'sa', table: 'retail', targetMonth: addMonths(M, -3), cutoffDate, requiredBase: TABLE_SPECS.retail.getBase(cur), data });
  const retailM = selectValue({ kind: 'sa', table: 'retail', targetMonth: M, cutoffDate, requiredBase: TABLE_SPECS.retail.getBase(cur), data });
  const krReasons = [];
  if (b1p.status !== 'computed') krReasons.push(`B1p:${b1p.reason}`);
  if (b1b.status !== 'computed') krReasons.push(`B1b:${b1b.reason}`);
  if (b2.status !== 'computed') krReasons.push(`B2:${b2.reason}`);
  const krComputed = krReasons.length === 0;
  return {
    slot, observationMonth: M, scheduledDecisionMonth: slot, scheduledMonthEnd: cut.scheduledMonthEnd,
    releaseDate: cut.releaseDate, releaseMonth: cut.releaseMonth, cutoffDate, delayed: cut.delayed,
    blocks: { b1p: { status: b1p.status, g: b1p.g, reason: b1p.reason, priorValid: b1p.detail?.priorValid ?? null }, b1b: { status: b1b.status, g: b1b.g, reason: b1b.reason, priorValid: b1b.detail?.priorValid ?? null }, b2: { status: b2.status, g: b2.g, reason: b2.reason } },
    krD1: { status: krComputed ? 'computed' : 'uncomputed', g: krComputed ? roundN(0.40 * b1p.g + 0.30 * b1b.g + 0.30 * b2.g, 4) : null, reasons: krComputed ? [] : krReasons },
    coincidentZ: { status: cz.status, g: cz.g, reason: cz.reason },
    coincidentDiff: { status: cd.status, value: cd.value, reason: cd.reason },
    selectedRetailM: retailM ? { value: retailM.value, edition: retailM.editionSurveyMonth, page: retailM.page, listNo: retailM.listNo, baseYear: retailM.baseYear, published: retailM.published } : null,
    selectedRetailM3: retailM3 ? { value: retailM3.value, edition: retailM3.editionSurveyMonth, page: retailM3.page, listNo: retailM3.listNo, baseYear: retailM3.baseYear, published: retailM3.published } : null,
  };
}

const evaluateAll = (data) => {
  const perDecision = {};
  for (const w of WINDOW_DEFS) {
    const seriesSlots = [w.anchor, ...w.evalMonths, ...w.postChecks];
    for (const slot of seriesSlots) {
      const cut = cutoffFor(slot, data);
      if (!cut) { perDecision[slot] = { slot, missingCutoff: true }; continue; }
      const M = cut.observationMonth;
      const saM = data.saBySurvey.get(M);
      const b1p = computeBlockAt({ slot, kind: 'sa', table: 'gong', transform: 'level3m', data });
      const b1b = computeBlockAt({ slot, kind: 'sa', table: 'retail', transform: 'level3m', data });
      const b2 = computeBlockAt({ slot, kind: 'emp', table: 'emp', transform: 'level3m', data });
      const cz = computeBlockAt({ slot, kind: 'sa', table: 'cycle', transform: 'level', data });
      const cd = computeCoincidentDiffAt({ slot, data });
      const krReasons = [];
      if (b1p.status !== 'computed') krReasons.push(`B1p:${b1p.reason}`);
      if (b1b.status !== 'computed') krReasons.push(`B1b:${b1b.reason}`);
      if (b2.status !== 'computed') krReasons.push(`B2:${b2.reason}`);
      const krComputed = krReasons.length === 0;
      const krG = krComputed ? roundN(0.40 * b1p.g + 0.30 * b1b.g + 0.30 * b2.g, 4) : null;
      perDecision[slot] = {
        slot, M, cutoff: cut,
        obsMonth: M, scheduledDecisionMonth: slot, scheduledMonthEnd: cut.scheduledMonthEnd,
        releaseDate: cut.releaseDate, availableDecisionDate: cut.availableDecisionDate, releaseMonth: cut.releaseMonth,
        delayed: cut.delayed, delayDays: cut.delayDays,
        saEditionBase: { cycle: TABLE_SPECS.cycle.getBase(saM), gong: TABLE_SPECS.gong.getBase(saM), retail: TABLE_SPECS.retail.getBase(saM) },
        blocks: { b1p, b1b, b2 },
        krD1: { status: krComputed ? 'computed' : 'uncomputed', g: krG, reasons: krComputed ? [] : krReasons, reason: krComputed ? null : krReasons.join('; ') },
        coincidentZ: { status: cz.status, g: cz.g, reason: cz.reason, detail: cz.detail },
        coincidentDiff: cd,
      };
    }
  }

  // 방향·사건 시계열은 실제 공개월(release_month) 축으로 만든다.
  const modelSeries = { 'KR-D1': {}, 'COINCIDENT-Z': {}, 'COINCIDENT-DIFF': {} };
  for (const w of WINDOW_DEFS) {
    const slots = [w.anchor, ...w.evalMonths, ...w.postChecks];
    modelSeries['KR-D1'][w.id] = slots.map((D) => ({ m: perDecision[D].releaseMonth, g: perDecision[D]?.krD1?.g ?? null, slot: D }));
    modelSeries['COINCIDENT-Z'][w.id] = slots.map((D) => ({ m: perDecision[D].releaseMonth, g: perDecision[D]?.coincidentZ?.g ?? null, slot: D }));
    modelSeries['COINCIDENT-DIFF'][w.id] = slots.map((D) => ({ m: perDecision[D].releaseMonth, g: perDecision[D]?.coincidentDiff?.status === 'computed' ? perDecision[D].coincidentDiff.value : null, slot: D }));
  }

  const evalDefs = [
    { key: 'KR-D1', model: 'KR-D1', definition: 'A2', minRun: 2, role: 'main', zeroRule: null, label: 'KR-D1 (B1p 0.40·B1b 0.30·B2 0.30, rollingZ level3m; B1p·B1b 부록)' },
    { key: 'COINCIDENT-Z', model: '동행지수 z-level', definition: 'A2', minRun: 2, role: 'main', zeroRule: null, label: '동행지수 순환변동치 수준 rollingZ 단독(비교군)' },
    { key: 'COINCIDENT-DIFF', model: '동행지수 단순 전월 변화(보합=직전 방향 유지)', definition: 'A2', minRun: 2, role: 'secondary', zeroRule: 'hold_0.0_carry_over', label: '동행지수 순환변동치 수준 전월 차이 부호 — 보합 0.0p 는 직전 방향 유지(hold/carry-over)' },
    { key: 'COINCIDENT-DIFF', model: '동행지수 단순 전월 변화(엄격: 두 달 연속 실제 하락만)', definition: 'A2', minRun: 2, role: 'secondary', zeroRule: 'strict_lt0', label: '동행지수 순환변동치 수준 전월 차이 부호 — 보합 0.0p 는 신호 없음, 실제 <0 두 달 연속만 A2' },
    { key: 'COINCIDENT-DIFF', model: '동행지수 단순 전월 변화(보합=직전 방향 유지)', definition: 'A1', minRun: 1, role: 'secondary', zeroRule: 'hold_0.0_carry_over', label: '동행지수 순환변동치 수준 전월 차이 부호 최초 신호(A1) — 보합 유지' },
    { key: 'COINCIDENT-DIFF', model: '동행지수 단순 전월 변화(엄격: 두 달 연속 실제 하락만)', definition: 'A1', minRun: 1, role: 'secondary', zeroRule: 'strict_lt0', label: '동행지수 순환변동치 수준 전월 차이 부호 최초 신호(A1) — 보합 무효' },
    { key: 'KR-D1', model: 'KR-D1', definition: 'A1', minRun: 1, role: 'secondary', zeroRule: null, label: 'KR-D1 최초 신호(A1)' },
    { key: 'COINCIDENT-Z', model: '동행지수 z-level', definition: 'A1', minRun: 1, role: 'secondary', zeroRule: null, label: '동행지수 z-level 최초 신호(A1)' },
  ];

  const results = [];
  for (const w of WINDOW_DEFS) {
    const slots = [w.anchor, ...w.evalMonths, ...w.postChecks];
    const labelIdx = mIdx(w.label);
    const evalReleaseMonths = w.evalMonths.map((D) => perDecision[D].releaseMonth);
    const evalSet = new Set(evalReleaseMonths);
    const anchorReleaseMonth = perDecision[w.anchor].releaseMonth;
    for (const def of evalDefs) {
      const baseRows = modelSeries[def.key][w.id];
      let rows = baseRows;
      if (def.key === 'COINCIDENT-DIFF') rows = def.zeroRule === 'strict_lt0' ? diffRowsToSignRowsStrict(baseRows) : diffRowsToSignRowsHold(baseRows);
      const evs = eventsFromDirection(rows, { minRunMonths: def.minRun }).map((e) => ({
        ...e, m: e.decisionMonth, slot: rows[e.index]?.slot ?? null, signalSlot: rows[e.signalIndex]?.slot ?? null,
      }));
      const isDiff = def.key === 'COINCIDENT-DIFF';
      // 평가 가능 결정월: 해당 모형이 그 달에 실제로 값을 냈는가
      const computableSlots = w.evalMonths.filter((D) => {
        if (isDiff) return perDecision[D].coincidentDiff?.status === 'computed';
        const r = rows.find((x) => x.m === perDecision[D].releaseMonth);
        return r && r.g != null && Number.isFinite(r.g);
      });
      const computableMonths = computableSlots.map((D) => perDecision[D].releaseMonth);
      const uncomputedReasons = {};
      for (const D of w.evalMonths) {
        if (computableSlots.includes(D)) continue;
        let reason = 'UNCOMPUTED';
        if (def.key === 'KR-D1') reason = perDecision[D].krD1?.reason ?? 'UNCOMPUTED';
        else if (def.key === 'COINCIDENT-Z') reason = perDecision[D].coincidentZ?.reason ?? 'UNCOMPUTED';
        else if (def.key === 'COINCIDENT-DIFF') reason = perDecision[D].coincidentDiff?.reason ?? 'UNCOMPUTED';
        uncomputedReasons[reason] = (uncomputedReasons[reason] || 0) + 1;
      }
      const evalEvents = evs.filter((e) => evalSet.has(e.m));
      const outsideEvents = evs.filter((e) => !evalSet.has(e.m) && e.m !== anchorReleaseMonth);
      const anchorEvents = evs.filter((e) => e.m === anchorReleaseMonth);
      const sameDirEval = evalEvents.filter((e) => e.dir === w.labelDir).slice().sort((a, b) => Math.abs(mIdx(a.m) - labelIdx) - Math.abs(mIdx(b.m) - labelIdx) || mIdx(a.m) - mIdx(b.m));
      const sameDirOutside = [...outsideEvents, ...anchorEvents].filter((e) => e.dir === w.labelDir);
      const nearOutside = sameDirOutside.map((e) => ({ ...e, diff: mIdx(e.m) - labelIdx })).filter((e) => Math.abs(e.diff) >= 4 && Math.abs(e.diff) <= 6)
        .sort((a, b) => Math.abs(a.diff) - Math.abs(b.diff))[0] ?? null;

      let status = classifyLabelStatus({ computableCount: computableMonths.length, sameDirEvalCount: sameDirEval.length, nearOutside, definition: def.definition });
      const matched = status === '적중' ? sameDirEval[0] : null;
      const outside = (nearOutside && sameDirEval.length === 0 && computableMonths.length > 0) ? nearOutside : null;
      const firstSignalEval = evalEvents.find((e) => e.dir === w.labelDir && e.signalMonth != null);
      const firstSignal = matched ?? firstSignalEval ?? null;
      const falseAlarms = evalEvents.filter((e) => !(matched && e.m === matched.m)).length;

      // 보합(0.0p) 월 목록 — 평가 창 안
      const flatMonths = [];
      const flatDetails = [];
      if (isDiff) {
        for (const D of w.evalMonths) {
          const cd = perDecision[D].coincidentDiff;
          if (cd.status === 'computed' && cd.value === 0) {
            flatMonths.push(perDecision[D].releaseMonth);
            flatDetails.push({ slot: D, obsMonth: perDecision[D].M, releaseMonth: perDecision[D].releaseMonth, diff: cd.value, vM: cd.detail.vM, vM1: cd.detail.vM1, edition: cd.detail.editionM, baseYear: cd.detail.baseYear });
          }
        }
      }
      // 엄격 규칙에서 보합이 A2 확인을 막았는지: 같은 창의 hold A2 와 비교
      let strictBlockedByFlat = null;
      if (isDiff && def.definition === 'A2' && def.zeroRule === 'strict_lt0') {
        const sameWinHold = results.find((r) => r.window_id === w.id && r.model === '동행지수 단순 전월 변화(보합=직전 방향 유지)' && r.definition === 'A2');
        strictBlockedByFlat = Boolean(sameWinHold && sameWinHold.status === '적중' && status !== '적중');
      }

      const matchedSlot = matched ? slots.find((D) => perDecision[D].releaseMonth === matched.m) ?? matched.slot ?? null : null;
      const note = status === '확인은 됐으나 미탐'
        ? `같은 방향 ${def.definition} 확인이 창 밖 ${outside.diff > 0 ? '+' : ''}${outside.diff}개월(release_month ${outside.m}, 최초 신호 ${outside.signalMonth})에 있다 — '확인 없음'이 아니라 '확인은 됐으나 미탐'.`
        : (outside && status === '미탐' ? `평가 창 안에는 같은 방향 ${def.definition} 신호가 없고, 창 밖 ${outside.diff > 0 ? '+' : ''}${outside.diff}개월(release_month ${outside.m}, 최초 신호 ${outside.signalMonth})에만 있다 — 미탐.`
          : (status === '미탐'
            ? (isDiff && def.zeroRule === 'strict_lt0' && flatMonths.length > 0
              ? `평가 가능 결정월 있음 · 엄격 규칙(실제 <0 두 달 연속)에서는 보합 월(${flatMonths.join(', ')})이 연속을 끊어 같은 방향 A2 확인 없음 — 미탐.`
              : '평가 가능 결정월 있음 · 같은 방향 A2 확인 없음(창 밖 ±4~±6개월 포함).')
            : (status === '미계산(평가 불가)' ? `평가 창 7개 결정월 중 계산 가능 0개 — 사유: ${Object.keys(uncomputedReasons).join(', ')}` : '')));

      results.push({
        window_id: w.id, label_month: w.label, label_type: w.labelType, label_dir: w.labelDir, label_status: w.labelStatus, label_grade: '[잠정치]',
        model: def.model, definition: def.definition, min_run_months: def.minRun, role: def.role, zero_rule: def.zeroRule, model_definition: def.label,
        status, eval_event: computableMonths.length > 0,
        matched_month: matched?.m ?? null,
        matched_slot: matchedSlot,
        first_signal_month: firstSignal?.signalMonth ?? null,
        confirmation_month: matched?.m ?? null,
        diff_months: matched ? mIdx(matched.m) - labelIdx : null,
        a1_first_signal_month: firstSignalEval?.signalMonth ?? null,
        a1_diff_months: firstSignalEval ? mIdx(firstSignalEval.m) - labelIdx : null,
        outside_window_confirmed: Boolean(outside),
        outside_window: outside ? { releaseMonth: outside.m, diffMonths: outside.diff, signalMonth: outside.signalMonth, slot: outside.slot ?? null } : null,
        false_alarms: falseAlarms,
        events_total_in_window: evalEvents.length,
        event_list: evalEvents.map((e) => ({ releaseMonth: e.m, signalMonth: e.signalMonth, dir: e.dir, slot: e.slot ?? null, signalSlot: e.signalSlot ?? null })),
        flat_months_in_window: flatMonths,
        flat_details: flatDetails,
        strict_blocked_by_flat: strictBlockedByFlat,
        evaluable_decision_months: computableMonths.length,
        evaluable_decision_months_list: computableMonths,
        denominator_decision_months: w.evalMonths.length,
        uncomputed_reasons: uncomputedReasons,
        denominator_events: 2,
        note,
      });
    }
  }

  const mainResults = results.filter((r) => r.role === 'main');
  const summarize = (model) => {
    const rows = mainResults.filter((r) => r.model === model);
    const total = rows.length;
    const hit = rows.filter((r) => r.status === '적중').length;
    const miss = rows.filter((r) => r.status === '미탐' || r.status === '확인은 됐으나 미탐').length;
    const uncomputed = rows.filter((r) => r.status === '미계산(평가 불가)').length;
    const evaluable = rows.filter((r) => r.eval_event).length;
    const evaluableHit = rows.filter((r) => r.eval_event && r.status === '적중').length;
    const falseAlarms = rows.reduce((s, r) => s + r.false_alarms, 0);
    return {
      model, events_total: total, hit, miss, uncomputed, evaluable_events: evaluable, evaluable_hit: evaluableHit,
      hitRateAll: { numerator: hit, denominator: total, ...(total ? { method: 'Clopper-Pearson 95%', ...(function () { const cp = clopperPearson(hit, total); return { pointPct: round((hit / total) * 100, 3), lowPct: round(cp.low * 100, 3), highPct: round(cp.high * 100, 3) }; })() } : {}) },
      evaluableHitRate: evaluable ? (() => { const cp = clopperPearson(evaluableHit, evaluable); return { numerator: evaluableHit, denominator: evaluable, pointPct: round((evaluableHit / evaluable) * 100, 3), method: 'Clopper-Pearson 95%', lowPct: round(cp.low * 100, 3), highPct: round(cp.high * 100, 3) }; })() : null,
      false_alarms: falseAlarms,
    };
  };
  const summarizeSecondary = (model, zeroRule, definition) => {
    const rows = results.filter((r) => r.role === 'secondary' && r.model === model && r.zero_rule === zeroRule && r.definition === definition);
    return { model, zero_rule: zeroRule, definition, rows: rows.map((r) => ({ window_id: r.window_id, status: r.status, matched_month: r.matched_month, first_signal_month: r.first_signal_month, diff_months: r.diff_months, false_alarms: r.false_alarms, eval_months: r.evaluable_decision_months })) };
  };
  const HOLD = '동행지수 단순 전월 변화(보합=직전 방향 유지)';
  const STRICT = '동행지수 단순 전월 변화(엄격: 두 달 연속 실제 하락만)';

  // 보합 사실 기록(2017-11 관측 → 2017-12-28 발표, list_no 365457)
  const flatRec = data.input.verification?.flat2017_12;
  const peakDiffD2017_12 = perDecision['2017-12']?.coincidentDiff;
  const flatObservation2017_12 = {
    observationMonth: '2017-11', scheduledDecisionMonth: '2017-12', releaseDate: perDecision['2017-12']?.releaseDate, releaseMonth: perDecision['2017-12']?.releaseMonth,
    listNo: flatRec?.edition?.listNo, url: flatRec?.edition?.url, officialViewUrl: flatRec?.edition?.officialViewUrl,
    published: flatRec?.edition?.published, pressTime: flatRec?.edition?.pressTime, sha256: flatRec?.edition?.sha256,
    statementFitz: flatRec?.fitzStatement, statementPypdf: flatRec?.pypdfStatement,
    bodyPdfPage: flatRec?.pdfPage, bodyPrintedPage: flatRec?.printedPage,
    cycleRow2017_04_to_11: flatRec?.fitzCycleRow, prevDiffRow2017_04_to_11: flatRec?.fitzPrevDiffRow,
    cycle2017_10: flatRec?.appendixCycle?.['2017-10'], cycle2017_11: flatRec?.appendixCycle?.['2017-11'],
    diffValue: flatRec?.diffValue,
    computedDiffAtSlot2017_12: peakDiffD2017_12?.status === 'computed' ? { value: peakDiffD2017_12.value, vM: peakDiffD2017_12.detail.vM, vM1: peakDiffD2017_12.detail.vM1, edition: peakDiffD2017_12.detail.editionM, baseYear: peakDiffD2017_12.detail.baseYear } : null,
    isFlatZero: flatRec?.diffValue === 0 && peakDiffD2017_12?.value === 0,
    dualAgree: Boolean(flatRec?.dualAgree) && flatRec?.fitzStatement === flatRec?.pypdfStatement,
    note: '동행지수 순환변동치가 전월과 보합(0.0p, 100.4 → 100.4)이었다. 이 달을 직전 하락 방향 유지(hold)로 세면 A2 확인이 2017-12 에 성립하고, 엄격 규칙(실제 <0 두 달 연속)에서는 보합이 연속을 끊어 A2 확인이 성립하지 않는다.',
  };

  // 지연 공개 확인(2018-01 판 → 2018-03-02 공개, 2017-10 = 104.6)
  const asOf20180228 = evaluateScheduledAsOf({ slot: '2018-02', cutoffDate: '2018-02-28', data });
  const asOf20180301 = evaluateScheduledAsOf({ slot: '2018-02', cutoffDate: '2018-03-01', data });
  const asOf20180302 = evaluateScheduledAsOf({ slot: '2018-02', cutoffDate: '2018-03-02', data });
  const sel1046 = selectValue({ kind: 'sa', table: 'retail', targetMonth: '2017-10', cutoffDate: '2018-03-02', requiredBase: 2015, data });
  const sel1046Before = selectValue({ kind: 'sa', table: 'retail', targetMonth: '2017-10', cutoffDate: '2018-03-01', requiredBase: 2015, data });
  const delayedReleaseCheck = {
    edition: { surveyMonth: '2018-01', listNo: 366455, url: data.input.verification?.edition2018_01?.url, sha256: data.input.verification?.edition2018_01?.sha256, pdfPage: data.input.verification?.edition2018_01?.pdfPage, printedPage: data.input.verification?.edition2018_01?.printedPage, baseYear: 2015, published: '2018-03-02', pressTime: '2018-03-02 08:00', targetMonth: '2017-10', targetValue: 104.6 },
    scheduledDecisionMonth: '2018-02', scheduledMonthEnd: '2018-02-28', releaseDate: '2018-03-02', availableDecisionDate: '2018-03-02', releaseMonth: '2018-03', delayed: true,
    lagVsLabel2017_09UsingReleaseMonth: mIdx('2018-03') - mIdx('2017-09'),
    lagUsingScheduledMonth: mIdx('2018-02') - mIdx('2017-09'),
    asOfScheduled20180228: { cutoffDate: '2018-02-28', selected2017_10_retail_2015: asOf20180228.selectedRetailM3, selected2018_01_retail_2015: asOf20180228.selectedRetailM, krD1Status: asOf20180228.krD1.status, krD1Reasons: asOf20180228.krD1.reasons, coincidentZ: asOf20180228.coincidentZ.status, coincidentDiff: asOf20180228.coincidentDiff.status, used104_6: Boolean(asOf20180228.selectedRetailM3 && asOf20180228.selectedRetailM3.value === 104.6) },
    asOfBefore20180302: { cutoffDate: '2018-03-01', selected2017_10: sel1046Before, krD1Status: asOf20180301.krD1.status, used104_6: false },
    asOfRelease20180302: { cutoffDate: '2018-03-02', selected2017_10: sel1046 ? { value: sel1046.value, edition: sel1046.editionSurveyMonth, page: sel1046.page, listNo: sel1046.listNo, baseYear: sel1046.baseYear, published: sel1046.published } : null, used104_6: sel1046?.value === 104.6, krD1Status: asOf20180302.krD1.status, krD1Reasons: asOf20180302.krD1.reasons, coincidentDiff: asOf20180302.coincidentDiff.status },
    note: '2018-01 판은 표지 보도일시 2018-03-02 08:00 · 게시일 2018-03-02 이다. 예정 평가월 2018-02(말일 2018-02-28) as-of 판정에는 이 판을 넣지 않는다(104.6 미반영). 실제 판정 가능일은 2018-03-02, 공개월은 2018-03 이므로 시차는 +6개월이다.',
  };

  const summary = {
    'KR-D1': summarize('KR-D1'),
    '동행지수 z-level': summarize('동행지수 z-level'),
    secondary: {
      hold_A2: summarizeSecondary(HOLD, 'hold_0.0_carry_over', 'A2'),
      strict_A2: summarizeSecondary(STRICT, 'strict_lt0', 'A2'),
      hold_A1: summarizeSecondary(HOLD, 'hold_0.0_carry_over', 'A1'),
      strict_A1: summarizeSecondary(STRICT, 'strict_lt0', 'A1'),
    },
  };

  // 우열 판정 — 사전 등록 §4: 한쪽이라도 주 비교에서 미계산이면 검증 불가.
  const k = summary['KR-D1']; const c = summary['동행지수 z-level'];
  const factual = [];
  for (const w of WINDOW_DEFS) {
    const kr = mainResults.find((r) => r.window_id === w.id && r.model === 'KR-D1');
    const cz = mainResults.find((r) => r.window_id === w.id && r.model === '동행지수 z-level');
    if (kr && cz && kr.eval_event && cz.eval_event) {
      factual.push({ window_id: w.id, krD1_status: kr.status, krD1_diff_months: kr.diff_months, krD1_false_alarms: kr.false_alarms, coincidentZ_status: cz.status, coincidentZ_diff_months: cz.diff_months, coincidentZ_false_alarms: cz.false_alarms });
    }
  }
  let superiority;
  if (k.uncomputed > 0 || c.uncomputed > 0) superiority = '검증 불가 — 한쪽이라도 주 비교에서 미계산(사전 등록 §4)';
  else if (k.evaluable_events === 0 && c.evaluable_events === 0) superiority = '검증 불가(두 모형 모두 평가 가능 사건 0건)';
  else if (k.evaluable_hit === c.evaluable_hit && k.false_alarms === c.false_alarms) superiority = '차이 없음';
  else superiority = `사실 차이만 기록: KR-D1 평가가능 적중 ${k.evaluable_hit}/${k.evaluable_events}·오경보 ${k.false_alarms} vs 동행지수 z-level ${c.evaluable_hit}/${c.evaluable_events}·오경보 ${c.false_alarms} (2건 소표본 — 통계적 우열 주장 아님)`;

  return { perDecision, results, summary, superiority, factualDifferences: factual, flatObservation2017_12, delayedReleaseCheck };
};

/* ------------------------------------------------------------------ *
 * CSV writers
 * ------------------------------------------------------------------ */

export function buildInputRows(data) {
  const rows = [];
  for (const w of WINDOW_DEFS) {
    const slots = [{ D: w.anchor, role: 'anchor' }, ...w.evalMonths.map((D) => ({ D, role: 'window' })), ...w.postChecks.map((D) => ({ D, role: 'post_check' }))];
    for (const { D, role } of slots) {
      const cut = cutoffFor(D, data);
      if (!cut) continue;
      const M = cut.observationMonth;
      const saM = data.saBySurvey.get(M);
      const specs = [
        { table: 'cycle', targets: [['M', M], ['M-1', addMonths(M, -1)], ['M-3', addMonths(M, -3)]], base: TABLE_SPECS.cycle.getBase(saM) },
        { table: 'gong', targets: [['M', M], ['M-3', addMonths(M, -3)]], base: TABLE_SPECS.gong.getBase(saM) },
        { table: 'retail', targets: [['M', M], ['M-3', addMonths(M, -3)]], base: TABLE_SPECS.retail.getBase(saM) },
        { table: 'emp', targets: [['M', M], ['M-3', addMonths(M, -3)]], base: null },
      ];
      for (const sp of specs) {
        const tspec = TABLE_SPECS[sp.table];
        for (const [tag, t] of sp.targets) {
          const sel = selectValue({ kind: tspec.kind, table: sp.table, targetMonth: t, cutoffDate: cut.cutoffDate, requiredBase: sp.base, data });
          rows.push({
            window_id: w.id, role, obs_month: M, scheduled_decision_month: D, scheduled_month_end: cut.scheduledMonthEnd,
            release_date: cut.releaseDate, available_decision_date: cut.availableDecisionDate, release_month: cut.releaseMonth,
            delayed: cut.delayed, delay_days: cut.delayDays, cutoff_date: cut.cutoffDate,
            series: tspec.series, table_source: tspec.source, target_slot: tag, target_month: t, value: sel?.value ?? '',
            base_year: sel?.baseYear ?? sp.base ?? '', edition_survey_month: sel?.editionSurveyMonth ?? '', edition_published: sel?.published ?? '',
            edition_press_time: sel?.pressTime ?? '', edition_press_time_basis: sel ? sel.pressTimeBasis : '', page: sel?.page ?? '',
            dual_engine_agree: sel ? 'TRUE' : '', file_sha256: sel?.sha256 ?? '', source_url: sel?.url ?? '',
            status: sel ? 'restored_as_published' : 'MISSING',
            note: sel ? '' : 'C 까지 발표된 같은 기준연도 판 중 이 월을 인쇄한 판 없음 — 최신 개정치 대체 안 함',
          });
        }
      }
    }
  }
  return rows;
}

export function buildComputabilityRows(perDecision) {
  const rows = [];
  for (const w of WINDOW_DEFS) {
    const slots = [{ D: w.anchor, role: 'anchor' }, ...w.evalMonths.map((D) => ({ D, role: 'window' })), ...w.postChecks.map((D) => ({ D, role: 'post_check' }))];
    for (const { D, role } of slots) {
      const r = perDecision[D];
      if (!r || r.missingCutoff) { rows.push({ window_id: w.id, role, scheduled_decision_month: D, obs_month: addMonths(D, -1), note: 'CUTOFF_EDITION_MISSING' }); continue; }
      const b = r.blocks;
      rows.push({
        window_id: w.id, role, obs_month: r.M, scheduled_decision_month: D, scheduled_month_end: r.scheduledMonthEnd,
        release_date: r.releaseDate, available_decision_date: r.availableDecisionDate, release_month: r.releaseMonth,
        delayed: r.delayed, delay_days: r.delayDays, cutoff_date: r.cutoff.cutoffDate,
        cutoff_sa_edition: r.cutoff.saEdition.surveyMonth, cutoff_emp_edition: r.cutoff.empEdition.surveyMonth,
        base_cycle: r.saEditionBase.cycle, base_gong: r.saEditionBase.gong, base_retail: r.saEditionBase.retail,
        kr_d1_status: r.krD1.status, kr_d1_g: r.krD1.g ?? '', kr_d1_reason: r.krD1.reason ?? '',
        b1p_status: b.b1p.status, b1p_z: b.b1p.g ?? '', b1p_reason: b.b1p.reason ?? '', b1p_prior_valid: b.b1p.detail?.priorValid ?? '', b1p_earliest_valid: b.b1p.detail?.firstValidTransformMonth ?? '', b1p_earliest_raw: b.b1p.detail?.earliestRawMonth ?? '',
        b1b_status: b.b1b.status, b1b_z: b.b1b.g ?? '', b1b_reason: b.b1b.reason ?? '', b1b_prior_valid: b.b1b.detail?.priorValid ?? '', b1b_earliest_valid: b.b1b.detail?.firstValidTransformMonth ?? '', b1b_earliest_raw: b.b1b.detail?.earliestRawMonth ?? '',
        b2_status: b.b2.status, b2_z: b.b2.g ?? '', b2_reason: b.b2.reason ?? '', b2_prior_valid: b.b2.detail?.priorValid ?? '', b2_earliest_valid: b.b2.detail?.firstValidTransformMonth ?? '',
        coincident_z_status: r.coincidentZ.status, coincident_z_g: r.coincidentZ.g ?? '', coincident_z_reason: r.coincidentZ.reason ?? '',
        coincident_z_prior_valid: r.coincidentZ.detail?.priorValid ?? '', coincident_z_earliest: r.coincidentZ.detail?.earliestRawMonth ?? '',
        coincident_diff_status: r.coincidentDiff.status, coincident_diff: r.coincidentDiff.value ?? '', coincident_diff_reason: r.coincidentDiff.reason ?? '',
        coincident_diff_vM: r.coincidentDiff.detail?.vM ?? '', coincident_diff_vM1: r.coincidentDiff.detail?.vM1 ?? '', coincident_diff_base: r.coincidentDiff.detail?.baseYear ?? '', coincident_diff_edition: r.coincidentDiff.detail?.editionM ?? '',
        coincident_diff_is_flat: r.coincidentDiff.status === 'computed' && r.coincidentDiff.value === 0 ? 'TRUE' : '',
      });
    }
  }
  return rows;
}

const INPUT_COLS = [
  'window_id', 'role', 'obs_month', 'scheduled_decision_month', 'scheduled_month_end', 'release_date', 'available_decision_date',
  'release_month', 'delayed', 'delay_days', 'cutoff_date', 'series', 'table_source', 'target_slot', 'target_month', 'value', 'base_year',
  'edition_survey_month', 'edition_published', 'edition_press_time', 'edition_press_time_basis', 'page', 'dual_engine_agree',
  'file_sha256', 'source_url', 'status', 'note',
];
const COMP_COLS = [
  'window_id', 'role', 'obs_month', 'scheduled_decision_month', 'scheduled_month_end', 'release_date', 'available_decision_date',
  'release_month', 'delayed', 'delay_days', 'cutoff_date', 'cutoff_sa_edition', 'cutoff_emp_edition',
  'base_cycle', 'base_gong', 'base_retail',
  'kr_d1_status', 'kr_d1_g', 'kr_d1_reason',
  'b1p_status', 'b1p_z', 'b1p_reason', 'b1p_prior_valid', 'b1p_earliest_valid', 'b1p_earliest_raw',
  'b1b_status', 'b1b_z', 'b1b_reason', 'b1b_prior_valid', 'b1b_earliest_valid', 'b1b_earliest_raw',
  'b2_status', 'b2_z', 'b2_reason', 'b2_prior_valid', 'b2_earliest_valid',
  'coincident_z_status', 'coincident_z_g', 'coincident_z_reason', 'coincident_z_prior_valid', 'coincident_z_earliest',
  'coincident_diff_status', 'coincident_diff', 'coincident_diff_reason', 'coincident_diff_vM', 'coincident_diff_vM1', 'coincident_diff_base', 'coincident_diff_edition', 'coincident_diff_is_flat',
];
const RESULT_COLS = [
  'window_id', 'label_month', 'label_type', 'label_dir', 'label_status', 'model', 'definition', 'role', 'zero_rule',
  'status', 'eval_event', 'evaluable_decision_months', 'denominator_decision_months', 'evaluable_decision_months_list',
  'matched_month', 'matched_slot', 'first_signal_month', 'confirmation_month', 'diff_months', 'a1_first_signal_month', 'a1_diff_months',
  'outside_window_confirmed', 'outside_window_release_month', 'outside_window_diff', 'outside_window_signal',
  'false_alarms', 'events_total_in_window', 'flat_months_in_window', 'strict_blocked_by_flat', 'uncomputed_reasons', 'note',
];

function toCsv(cols, rows) {
  const lines = [cols.join(',')];
  for (const r of rows) {
    lines.push(csvLine(cols.map((c) => {
      const v = r[c];
      if (v == null) return '';
      if (typeof v === 'object') return JSON.stringify(v);
      return v;
    })));
  }
  return `${lines.join('\n')}\n`;
}

function flattenResultForCsv(r) {
  return {
    ...r,
    evaluable_decision_months_list: r.evaluable_decision_months_list.join(';'),
    outside_window_release_month: r.outside_window?.releaseMonth ?? '',
    outside_window_diff: r.outside_window?.diffMonths ?? '',
    outside_window_signal: r.outside_window?.signalMonth ?? '',
    flat_months_in_window: (r.flat_months_in_window ?? []).join(';'),
    uncomputed_reasons: Object.entries(r.uncomputed_reasons).map(([k, v]) => `${k}×${v}`).join(';'),
  };
}

const PROTECTED = [
  'audit/v38/kr-vintage-inputs.csv', 'audit/v38/kr-vintage-computability.csv', 'audit/v38/kr-vintage-results.csv',
  'audit/v38/kr-vintage-results.json', 'audit/v38/kr-vintage-manifest.json',
  'tools/v38_kr_vintage_recheck.mjs', 'tests/roadmap90-v38.test.js',
  'docs/r38-kr-vintage-report.md', 'docs/r38-kr-vintage-preregistration.md', 'docs/r38-kr-investigation.json',
  'data/r38-kr-vintage-inputs.json',
  'data/backtest.json', 'data/cycle.json', 'data/data-contract-1b.json', 'data/market-calendars.json',
  'data/r36-shadow-log.json', 'data/r39-kr-c1-shadow-log.json',
  'app/index.html', 'app/app.js', 'app/sw.js', 'app/styles.css', 'app/manifest.webmanifest',
  'tools/v37_two_tables.mjs', 'audit/v37/kr-d1-vs-coincident.json', 'audit/v37/kr-d1-vs-coincident.csv',
  'audit/v36/p0-3-kr-representativeness-matrix.csv', 'audit/v36/manifest.json',
].filter((rel) => fs.existsSync(path.join(ROOT, rel)));

export function runAll({ write = true, inputObj = null } = {}) {
  const input = inputObj ?? readJson(DATA);
  const data = buildData(input);
  const ev = evaluateAll(data);
  const { perDecision, results, summary, superiority } = ev;
  const inputRows = buildInputRows(data);
  const compRows = buildComputabilityRows(perDecision);

  const resultsOut = {
    schema: 'audit-v39-kr-appendix-recheck/v1',
    deterministic: true,
    preregistration: PREREG,
    grade_labels: LABELS,
    historical_diagnosis: '이미 본 2017-09 정점·2020-05 저점 사례를 당시 발표자료로 다시 보는 과거 진단(hindsight diagnosis)이다 — 독립 검증이 아니다.',
    data: {
      file: DATA, sha256: sha256File(DATA), editions: { sa: data.sa.length, emp: data.emp.length },
      as_published_only: true, revised_ecos_used: false,
      appendix: input.appendixSummary,
      lineage: input.lineage,
    },
    windows: WINDOW_DEFS.map((w) => ({
      ...w, decisionSlots: w.evalMonths, anchorSlot: w.anchor, postWindowCheckSlots: w.postChecks,
      observationMonths: w.evalMonths.map((D) => addMonths(D, -1)),
      releaseMonthsBySlot: Object.fromEntries([w.anchor, ...w.evalMonths, ...w.postChecks].map((D) => [D, perDecision[D]?.releaseMonth ?? null])),
    })),
    definitions: {
      observationMonth: '관측월 M (자료가 다루는 달)',
      scheduledDecisionMonth: '예정 평가월 D = M + 1개월 (v38 decision_month 슬롯과 동일)',
      availableDecisionDate: '실제 판정 가능일 = 관측월 M 을 다룬 산업활동동향·고용동향 판의 발표일 중 늦은 날(release_date)',
      releaseMonth: 'release_date 의 월(YYYY-MM) — 시차 계산의 기준 월',
      scheduledMonthEnd: '예정 평가월의 말일. delayed=true(2018-02 슬롯: release 2018-03-02)이면 예정 평가월 판정(as-of 말일)에 그 판을 넣지 않는다.',
      cutoff: 'C = release_date(실제 판정 가능일). 발표일 ≤ C 인 판의 값만 쓴다.',
      asOfSelection: '관측월 t 입력 = C 까지 발표된 같은 기준연도 판 중 t 를 인쇄한 가장 최근 판의 값. 소매판매는 부록 ②-1 총지수, 광공업은 부록 ② 지수. 없으면 null + 미계산 사유(최신 개정치 대체 없음).',
      krD1: 'G = 0.40·Z_B1p + 0.30·Z_B1b + 0.30·Z_B2; Z = rollingZ(level3m; window=120, min=60, clip=3); level3m(t)=100·ln(v_t/v_{t−3}) — M·M−3 모두 as-published(부록).',
      coincidentZ: 'G = rollingZ(동행지수 순환변동치 수준; window=120, min=60, clip=3) — 같은 기준연도 판의 수준만.',
      coincidentDiff: '보조: 동행지수 순환변동치 수준의 전월 차이 v(M)−v(M−1). 보합(0.0p)은 두 규칙으로 분리: hold_0.0_carry_over(직전 방향 유지) vs strict_lt0(보합은 신호 없음, 실제 <0 두 달 연속만 A2).',
      direction: 'directionSeries (±0.15 히스테리시스, engine/cycle.js 그대로)',
      events: '주 사건 A2 = eventsFromDirection(minRunMonths=2) / 보조 A1 = minRunMonths=1 — 시간 축은 release_month',
      matching: '공식 라벨(2017-09 정점 down · 2020-05 저점 up, [잠정치]) 결정월(=release_month) 기준 ±3개월, 같은 방향, 일대일.',
      lag: 'lag = monthIndexOf(release_month) − monthIndexOf(label_month). 2018-02 슬롯(obs 2018-01)은 release 2018-03-02 → release_month 2018-03 → +6개월(2018-02 공개 없음).',
      windowSeries: '각 창의 방향·사건 시계열 = anchor + 평가 슬롯 7개(±3) + 창 밖 확인 슬롯 2개. release_month 축(peak-2017: 2018-01=+4, 2018-03=+6; trough-2020: 2020-09=+4, 2020-10=+5). anchor·post 는 매칭 분모 밖.',
      falseAlarm: '평가 슬롯 7개 안의 같은 정의 사건 중 매칭에 쓰이지 않은 수.',
    },
    summary,
    superiority_conclusion: superiority,
    factualDifferences: ev.factualDifferences,
    flatObservation2017_12: ev.flatObservation2017_12,
    delayedReleaseCheck: ev.delayedReleaseCheck,
    results,
    perDecisionSummary: Object.fromEntries(Object.entries(perDecision).map(([D, r]) => [D, {
      obsMonth: r.M, scheduledDecisionMonth: D, scheduledMonthEnd: r.scheduledMonthEnd, releaseDate: r.releaseDate, releaseMonth: r.releaseMonth,
      delayed: r.delayed, delayDays: r.delayDays, cutoff: r.cutoff?.cutoffDate,
      krD1: r.krD1 ? { status: r.krD1.status, g: r.krD1.g, reason: r.krD1.reason } : null,
      coincidentZ: r.coincidentZ ? { status: r.coincidentZ.status, g: r.coincidentZ.g, reason: r.coincidentZ.reason } : null,
      coincidentDiff: r.coincidentDiff ?? null,
      blocks: r.blocks ? Object.fromEntries(Object.entries(r.blocks).map(([k, v]) => [k, { status: v.status, g: v.g, reason: v.reason, priorValid: v.detail?.priorValid ?? null, earliest: v.detail?.firstValidTransformMonth ?? null, earliestRaw: v.detail?.earliestRawMonth ?? null }])) : null,
    }])),
  };

  const files = {};
  let manifest = null;
  if (write) {
    fs.mkdirSync(AUDIT, { recursive: true });
    const writeText = (rel, text) => {
      const abs = path.join(ROOT, rel); fs.writeFileSync(abs, text);
      files[rel] = { bytes: Buffer.byteLength(text), sha256: sha256Buf(Buffer.from(text)) };
    };
    const j = (o) => `${JSON.stringify(o, null, 1)}\n`;
    writeText('audit/v39/kr-appendix-inputs.csv', toCsv(INPUT_COLS, inputRows));
    writeText('audit/v39/kr-appendix-computability.csv', toCsv(COMP_COLS, compRows));
    writeText('audit/v39/kr-appendix-results.csv', toCsv(RESULT_COLS, results.map(flattenResultForCsv)));
    writeText('audit/v39/kr-appendix-results.json', j(resultsOut));

    const protectedBaseline = Object.fromEntries(PROTECTED.map((rel) => [rel, sha256File(rel)]));
    manifest = {
      schema: 'audit-v39-kr-appendix-manifest/v1',
      generatedBy: 'tools/v39_kr_appendix_recheck.mjs',
      preregistration: PREREG,
      data: { file: DATA, sha256: sha256File(DATA), editions: { sa: data.sa.length, emp: data.emp.length }, appendix: input.appendixSummary, lineage: input.lineage },
      files: {
        ...files,
        'audit/v39/kr-appendix-inputs.csv': { ...files['audit/v39/kr-appendix-inputs.csv'], rows: inputRows.length },
        'audit/v39/kr-appendix-computability.csv': { ...files['audit/v39/kr-appendix-computability.csv'], rows: compRows.length },
        'audit/v39/kr-appendix-results.csv': { ...files['audit/v39/kr-appendix-results.csv'], rows: results.length },
      },
      keyFacts: {
        edition2013_01: input.verification.edition2013_01,
        edition2013_11: input.verification.edition2013_11,
        edition2018_01: input.verification.edition2018_01,
        flat2017_12: {
          edition: input.verification.flat2017_12.edition, pdfPage: input.verification.flat2017_12.pdfPage, printedPage: input.verification.flat2017_12.printedPage,
          fitzStatement: input.verification.flat2017_12.fitzStatement, pypdfStatement: input.verification.flat2017_12.pypdfStatement,
          fitzCycleRow: input.verification.flat2017_12.fitzCycleRow, pypdfCycleRow: input.verification.flat2017_12.pypdfCycleRow,
          fitzPrevDiffRow: input.verification.flat2017_12.fitzPrevDiffRow, pypdfPrevDiffRow: input.verification.flat2017_12.pypdfPrevDiffRow,
          appendixCycle: input.verification.flat2017_12.appendixCycle, diffValue: input.verification.flat2017_12.diffValue,
          dualAgree: input.verification.flat2017_12.dualAgree,
        },
      },
      protectedBaseline,
      summary: {
        superiority_conclusion: superiority,
        KR_D1: summary['KR-D1'], coincident_z_level: summary['동행지수 z-level'],
        diff_hold_A2: summary.secondary.hold_A2, diff_strict_A2: summary.secondary.strict_A2,
      },
    };
    writeText('audit/v39/kr-appendix-manifest.json', j(manifest));
  }
  return { resultsOut, inputRows, compRows, files, perDecision, manifest };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const printOnly = process.argv.includes('--print');
  const r = runAll({ write: !printOnly });
  const s = r.resultsOut.summary;
  console.log('v39 한국 부록(소매판매 ②-1) 복원 및 2017·2020 재검증' + (printOnly ? ' (--print: 파일 쓰기 없음)' : ''));
  console.log('  자료표 행:', r.inputRows.length, '· 계산가능표 행:', r.compRows.length, '· 결과표 행:', r.resultsOut.results.length);
  console.log('  KR-D1:', JSON.stringify({ 전체: `${s['KR-D1'].hit}/${s['KR-D1'].events_total}`, 평가가능: `${s['KR-D1'].evaluable_hit}/${s['KR-D1'].evaluable_events}`, 미계산: s['KR-D1'].uncomputed, 오경보: s['KR-D1'].false_alarms }));
  console.log('  동행지수 z-level:', JSON.stringify({ 전체: `${s['동행지수 z-level'].hit}/${s['동행지수 z-level'].events_total}`, 평가가능: `${s['동행지수 z-level'].evaluable_hit}/${s['동행지수 z-level'].evaluable_events}`, 미계산: s['동행지수 z-level'].uncomputed, 오경보: s['동행지수 z-level'].false_alarms }));
  for (const row of r.resultsOut.results) {
    console.log(`  [${row.window_id}] ${row.model} ${row.definition}${row.zero_rule ? ` (${row.zero_rule})` : ''}: ${row.status} / 확인 ${row.confirmation_month ?? '—'} / 신호 ${row.first_signal_month ?? '—'} / lag ${row.diff_months ?? '—'} / 오경보 ${row.false_alarms} / 평가가능 ${row.evaluable_decision_months}`);
  }
  console.log('  우열 결론:', r.resultsOut.superiority_conclusion);
  console.log('  보합(2017-12):', JSON.stringify({ diff: r.resultsOut.flatObservation2017_12.diffValue, v10: r.resultsOut.flatObservation2017_12.cycle2017_10, v11: r.resultsOut.flatObservation2017_12.cycle2017_11, listNo: r.resultsOut.flatObservation2017_12.listNo }));
  if (!printOnly) for (const [rel, f] of Object.entries(r.files)) console.log(`  ${rel} (${f.bytes}B, ${f.sha256.slice(0, 12)})`);
}
