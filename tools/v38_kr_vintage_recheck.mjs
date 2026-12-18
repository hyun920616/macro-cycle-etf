#!/usr/bin/env node
/**
 * tools/v38_kr_vintage_recheck.mjs — v38 한국 경기 전환점 as-published(당시 발표자료) 재검증
 *
 * 사전 등록: docs/r38-kr-vintage-preregistration.md (커밋 f1a82c9 — 평가 전 커밋)
 *  - 이 스크립트는 그 문서의 규칙을 그대로 실행한다. 결과를 보고 창·정의·판정 규칙을 바꾸지 않는다.
 *  - 오프라인·결정적(시각·Math.random 없음). 네트워크 없음.
 *  - tools/v37_two_tables.mjs 는 보존한다(수정하지 않음).
 *  - 보호 대상(data/backtest.json·data/cycle.json·data/data-contract-1b.json·data/market-calendars.json·
 *    data/r36-shadow-log.json·data/r39-kr-c1-shadow-log.json·app/*·audit/v36/*·audit/v37/*)를 쓰지 않는다.
 *
 * 입력: data/r38-kr-vintage-inputs.json — 국가데이터처 월별 산업활동동향·고용동향 보도자료 PDF 에서
 *       PyMuPDF·pypdf 두 엔진으로 이중 전사해 같은 값만 남긴 as-published 입력(최신 ECOS 개정치 없음).
 *
 * 산출 (audit/v38/)
 *  - kr-vintage-inputs.csv          : 자료표 — 결정월·관측월 별도 열, 판정일 D 에 알 수 있었던 M·M−3 입력
 *                                     (관측월·발표일시·당시 값·기준연도·쪽·파일 SHA-256·출처 URL)
 *  - kr-vintage-computability.csv   : 공통 평가 월 고정(14 결정월 + anchor 2 + 창 밖 확인 2) × 모형별 계산 가능/미계산 사유
 *  - kr-vintage-results.csv / .json : 결과표 — 공식 사건별 적중·미탐·미계산, A1 최초 신호월·A2 확인월·시차·오경보
 *                                     + 보조 비교(동행지수 단순 전월 변화·A1) + v37 20개월 조각 정정 행
 *
 * 사용
 *   node tools/v38_kr_vintage_recheck.mjs           # 산출 쓰기
 *   node tools/v38_kr_vintage_recheck.mjs --print   # 쓰지 않고 요약만
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { clopperPearson, round } from './lib/audit-v36.mjs';
import { CYCLE_PARAMS, monthIndexOf, rollingZ } from '../engine/cycle.js';
import { directionSeries, eventsFromDirection } from './lib/step3-score.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const AUDIT = path.join(ROOT, 'audit/v38');
const PREREG = 'docs/r38-kr-vintage-preregistration.md';
const DATA = 'data/r38-kr-vintage-inputs.json';
const V37KR = 'audit/v37/kr-d1-vs-coincident.json';
const LABELS = ['[실측-당시값]', '[참고-개정치]', '[잠정치]', '[합성-스트레스]', '[확인불가]'];

const mIdx = (mk) => { const [y, m] = mk.split('-').map(Number); return y * 12 + (m - 1); };
const mKey = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
const rangeMonths = (a, b) => { const o = []; for (let i = mIdx(a); i <= mIdx(b); i += 1) o.push(mKey(i)); return o; };
const addMonths = (mk, n) => mKey(mIdx(mk) + n);
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const sha256Buf = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const csvCell = (v) => { const s = v == null ? '' : String(v); return /["\n\r,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csvLine = (cells) => cells.map(csvCell).join(',');
const roundN = (x, d = 4) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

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

export function buildData(input) {
  const sa = input.editions.filter((e) => e.kind === 'sa').slice().sort((a, b) => (a.published === b.published ? a.surveyMonth.localeCompare(b.surveyMonth) : a.published.localeCompare(b.published)));
  const emp = input.editions.filter((e) => e.kind === 'emp').slice().sort((a, b) => (a.published === b.published ? a.surveyMonth.localeCompare(b.surveyMonth) : a.published.localeCompare(b.published)));
  const saBySurvey = new Map(sa.map((e) => [e.surveyMonth, e]));
  const empBySurvey = new Map(emp.map((e) => [e.surveyMonth, e]));
  return { input, sa, emp, saBySurvey, empBySurvey };
}

/** 판정일 D 의 컷오프: 관측월 M = D−1 을 다룬 산업활동동향·고용동향 보도자료 중 늦은 발표일. */
export function cutoffFor(D, data) {
  const M = addMonths(D, -1);
  const s = data.saBySurvey.get(M);
  const e = data.empBySurvey.get(M);
  if (!s || !e) return null;
  const date = s.published >= e.published ? s.published : e.published;
  return {
    decisionMonth: D, observationMonth: M, cutoffDate: date,
    saEdition: { surveyMonth: s.surveyMonth, published: s.published, pressTime: s.pressTime, pressTimeBasis: s.pressTimeBasis, sha256: s.sha256, url: s.url },
    empEdition: { surveyMonth: e.surveyMonth, published: e.published, pressTime: e.pressTime, pressTimeBasis: e.pressTimeBasis, sha256: e.sha256, url: e.url },
    basis: (s.pressTimeBasis === 'cover' && e.pressTimeBasis === 'cover') ? 'both cover press-time confirmed' : 'board published date (cover press-time not text-readable for at least one)',
  };
}

function baseOf(e, table) {
  if (table === 'cycle') return e.baseYearCycle;
  if (table === 'gong') return e.baseYearGong;
  if (table === 'retail') return e.baseYearRetail;
  return null;
}

/** C_M 까지 발표된 판 중 targetMonth 를 인쇄한 가장 최근 판의 값(기준연도 일치 요구). */
export function selectValue({ kind, table, targetMonth, cutoffDate, requiredBase, data }) {
  const list = kind === 'sa' ? data.sa : data.emp;
  let best = null;
  for (const e of list) {
    if (e.published > cutoffDate) continue;
    if (requiredBase != null && baseOf(e, table) !== requiredBase) continue;
    const t = e.tables?.[table];
    if (!t || t.months[targetMonth] == null) continue;
    if (!best || e.published > best.published || (e.published === best.published && e.surveyMonth > best.surveyMonth)) best = e;
  }
  if (!best) return null;
  const t = best.tables[table];
  return {
    value: t.months[targetMonth],
    editionSurveyMonth: best.surveyMonth, published: best.published, pressTime: best.pressTime, pressTimeBasis: best.pressTimeBasis,
    page: t.fitzPage ?? null, baseYear: baseOf(best, table), sha256: best.sha256, url: best.url, listNo: best.listNo,
    dualAgree: true,
  };
}

function earliestMonthAvailable({ kind, table, cutoffDate, requiredBase, data }) {
  const list = kind === 'sa' ? data.sa : data.emp;
  let min = null;
  for (const e of list) {
    if (e.published > cutoffDate) continue;
    if (requiredBase != null && baseOf(e, table) !== requiredBase) continue;
    const ms = Object.keys(e.tables?.[table]?.months ?? {});
    for (const m of ms) if (min == null || m < min) min = m;
  }
  return min;
}

/**
 * 판정일 D에서 한 블록의 as-of-D 시계열을 만들어 Z(M)을 계산한다.
 *  - transform 'level'   : 수준을 그대로 rollingZ (동행지수 순환변동치 수준 표준화 = z-level)
 *  - transform 'level3m' : 100×ln(v_t/v_{t−3}) → rollingZ (KR-D1 블록)
 */
export function computeBlockAt({ D, kind, table, transform, data }) {
  const cut = cutoffFor(D, data);
  if (!cut) return { status: 'uncomputed', g: null, reason: 'CUTOFF_EDITION_MISSING', detail: {} };
  const M = cut.observationMonth;
  const cutoffDate = cut.cutoffDate;
  const curEdition = kind === 'sa' ? data.saBySurvey.get(M) : data.empBySurvey.get(M);
  const requiredBase = kind === 'sa' ? baseOf(curEdition, table) : null;
  const earliest = earliestMonthAvailable({ kind, table, cutoffDate, requiredBase, data });
  if (!earliest) {
    return { status: 'uncomputed', g: null, reason: 'INPUT_MISSING', detail: { M, baseYear: requiredBase, cutoffDate } };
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
    firstValidTransformMonth, priorValid, totalValid, spanMonths: months.length,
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

/** 동행지수 단순 전월 변화(보조): 판정일 D 에서 v(M) − v(M−1), 같은 기준연도. */
export function computeCoincidentDiffAt({ D, data }) {
  const cut = cutoffFor(D, data);
  if (!cut) return { status: 'uncomputed', value: null, reason: 'CUTOFF_EDITION_MISSING' };
  const M = cut.observationMonth;
  const cur = data.saBySurvey.get(M);
  const base = baseOf(cur, 'cycle');
  const a = selectValue({ kind: 'sa', table: 'cycle', targetMonth: M, cutoffDate: cut.cutoffDate, requiredBase: base, data });
  const b = selectValue({ kind: 'sa', table: 'cycle', targetMonth: addMonths(M, -1), cutoffDate: cut.cutoffDate, requiredBase: base, data });
  if (!a) return { status: 'uncomputed', value: null, reason: 'INPUT_MISSING_M', detail: { M, baseYear: base } };
  if (!b) return { status: 'uncomputed', value: null, reason: 'INPUT_MISSING_M1', detail: { M, baseYear: base } };
  return { status: 'computed', value: roundN(a.value - b.value, 4), reason: null, detail: { M, baseYear: base, vM: a.value, vM1: b.value, editionM: a.editionSurveyMonth, editionM1: b.editionSurveyMonth } };
}

/** 방향 전환 사건 (step3 eventsFromDirection 그대로). rows: [{m, g}] */
function computeEvents(rows, minRunMonths) {
  return eventsFromDirection(rows, { minRunMonths });
}

/** 부호 기반 보조(단순 전월 변화) → g=±1 로 변환한 rows (0 은 직전 부호 유지). */
function diffRowsToSignRows(rows) {
  let side = null;
  return rows.map((r) => {
    if (r.g != null && Number.isFinite(r.g)) {
      if (r.g > 0) side = 'up'; else if (r.g < 0) side = 'down';
    }
    return { m: r.m, g: side == null ? null : (side === 'up' ? 1 : -1) };
  });
}

/** 사전 등록 §3-4 판정 규칙(순수 함수 — 회귀 테스트에서 직접 검증). */
export function classifyLabelStatus({ computableCount, sameDirEvalCount, nearOutside, definition }) {
  if (computableCount === 0) return '미계산(평가 불가)';
  if (sameDirEvalCount > 0) return '적중';
  if (nearOutside) return definition === 'A2' ? '확인은 됐으나 미탐' : '미탐';
  return '미탐';
}

const evaluateAll = (data) => {
  const perDecision = {};
  for (const w of WINDOW_DEFS) {
    const seriesMonths = [w.anchor, ...w.evalMonths, ...w.postChecks];
    for (const D of seriesMonths) {
      const cut = cutoffFor(D, data);
      if (!cut) { perDecision[D] = { D, missingCutoff: true }; continue; }
      const M = cut.observationMonth;
      const saM = data.saBySurvey.get(M);
      const b1p = computeBlockAt({ D, kind: 'sa', table: 'gong', transform: 'level3m', data });
      const b1b = computeBlockAt({ D, kind: 'sa', table: 'retail', transform: 'level3m', data });
      const b2 = computeBlockAt({ D, kind: 'emp', table: 'emp', transform: 'level3m', data });
      const cz = computeBlockAt({ D, kind: 'sa', table: 'cycle', transform: 'level', data });
      const cd = computeCoincidentDiffAt({ D, data });
      const krReasons = [];
      if (b1p.status !== 'computed') krReasons.push(`B1p:${b1p.reason}`);
      if (b1b.status !== 'computed') krReasons.push(`B1b:${b1b.reason}`);
      if (b2.status !== 'computed') krReasons.push(`B2:${b2.reason}`);
      const krComputed = krReasons.length === 0;
      const krG = krComputed ? roundN(0.40 * b1p.g + 0.30 * b1b.g + 0.30 * b2.g, 4) : null;
      perDecision[D] = {
        D, M, cutoff: cut,
        saEditionBase: { cycle: saM.baseYearCycle, gong: saM.baseYearGong, retail: saM.baseYearRetail },
        blocks: { b1p, b1b, b2 },
        krD1: { status: krComputed ? 'computed' : 'uncomputed', g: krG, reasons: krComputed ? [] : krReasons, reason: krComputed ? null : krReasons.join('; ') },
        coincidentZ: { status: cz.status, g: cz.g, reason: cz.reason, detail: cz.detail },
        coincidentDiff: cd,
      };
    }
  }

  const modelSeries = {
    'KR-D1': {}, 'COINCIDENT-Z': {}, 'COINCIDENT-DIFF': {},
  };
  for (const w of WINDOW_DEFS) {
    const seriesMonths = [w.anchor, ...w.evalMonths, ...w.postChecks];
    modelSeries['KR-D1'][w.id] = seriesMonths.map((D) => ({ m: D, g: perDecision[D]?.krD1?.g ?? null }));
    modelSeries['COINCIDENT-Z'][w.id] = seriesMonths.map((D) => ({ m: D, g: perDecision[D]?.coincidentZ?.g ?? null }));
    modelSeries['COINCIDENT-DIFF'][w.id] = seriesMonths.map((D) => ({ m: D, g: perDecision[D]?.coincidentDiff?.status === 'computed' ? perDecision[D].coincidentDiff.value : null }));
  }

  const evalDefs = [
    { key: 'KR-D1', model: 'KR-D1', definition: 'A2', minRun: 2, role: 'main', label: 'KR-D1 (B1p 0.40·B1b 0.30·B2 0.30, rollingZ level3m)' },
    { key: 'COINCIDENT-Z', model: '동행지수 z-level', definition: 'A2', minRun: 2, role: 'main', label: '동행지수 순환변동치 수준 rollingZ 단독(비교군)' },
    { key: 'COINCIDENT-DIFF', model: '동행지수 단순 전월 변화', definition: 'A2', minRun: 2, role: 'secondary', label: '동행지수 순환변동치 수준 전월 차이 부호(보조 비교)' },
    { key: 'KR-D1', model: 'KR-D1', definition: 'A1', minRun: 1, role: 'secondary', label: 'KR-D1 최초 신호(A1)' },
    { key: 'COINCIDENT-Z', model: '동행지수 z-level', definition: 'A1', minRun: 1, role: 'secondary', label: '동행지수 z-level 최초 신호(A1)' },
    { key: 'COINCIDENT-DIFF', model: '동행지수 단순 전월 변화', definition: 'A1', minRun: 1, role: 'secondary', label: '동행지수 단순 전월 변화 최초 신호(A1)' },
  ];

  const results = [];
  for (const w of WINDOW_DEFS) {
    const seriesMonths = [w.anchor, ...w.evalMonths, ...w.postChecks];
    const labelIdx = mIdx(w.label);
    for (const def of evalDefs) {
      const baseRows = modelSeries[def.key][w.id];
      const rows = def.key === 'COINCIDENT-DIFF' ? diffRowsToSignRows(baseRows) : baseRows;
      const evs = computeEvents(rows, def.minRun);
      const sides = directionSeries(rows);
      const evalSet = new Set(w.evalMonths);
      const computableMonths = w.evalMonths.filter((D) => rows.find((r) => r.m === D)?.g != null);
      const uncomputedReasons = {};
      for (const D of w.evalMonths) {
        const r = rows.find((x) => x.m === D);
        if (r?.g != null) continue;
        let reason = 'UNCOMPUTED';
        if (def.key === 'KR-D1') reason = perDecision[D]?.krD1?.reason ?? 'UNCOMPUTED';
        else if (def.key === 'COINCIDENT-Z') reason = perDecision[D]?.coincidentZ?.reason ?? 'UNCOMPUTED';
        else if (def.key === 'COINCIDENT-DIFF') reason = perDecision[D]?.coincidentDiff?.reason ?? 'UNCOMPUTED';
        uncomputedReasons[reason] = (uncomputedReasons[reason] || 0) + 1;
      }
      const evalEvents = evs.filter((e) => evalSet.has(e.decisionMonth));
      const outsideEvents = evs.filter((e) => !evalSet.has(e.decisionMonth) && e.decisionMonth !== w.anchor);
      const anchorEvents = evs.filter((e) => e.decisionMonth === w.anchor);

      const sameDirEval = evalEvents.filter((e) => e.dir === w.labelDir);
      const sameDirOutside = [...outsideEvents, ...anchorEvents].filter((e) => e.dir === w.labelDir);
      const nearOutside = sameDirOutside.map((e) => ({ ...e, diff: mIdx(e.decisionMonth) - labelIdx })).filter((e) => Math.abs(e.diff) >= 4 && Math.abs(e.diff) <= 6)
        .sort((a, b) => Math.abs(a.diff) - Math.abs(b.diff))[0] ?? null;

      let status;
      let matched = null;
      let outside = null;
      status = classifyLabelStatus({ computableCount: computableMonths.length, sameDirEvalCount: sameDirEval.length, nearOutside, definition: def.definition });
      if (status === '적중') matched = sameDirEval[0];
      if (nearOutside && sameDirEval.length === 0 && computableMonths.length > 0) outside = nearOutside;
      const firstSignalEval = evalEvents.find((e) => e.dir === w.labelDir && e.signalMonth != null);
      const firstSignal = matched ?? firstSignalEval ?? null;
      const falseAlarms = evalEvents.filter((e) => !(matched && e.decisionMonth === matched.decisionMonth)).length;
      const evalEvent = { status, computable: computableMonths.length > 0 };
      results.push({
        window_id: w.id, label_month: w.label, label_type: w.labelType, label_dir: w.labelDir, label_status: w.labelStatus, label_grade: '[잠정치]',
        model: def.model, definition: def.definition, min_run_months: def.minRun, role: def.role, model_definition: def.label,
        status, eval_event: evalEvent.computable,
        matched_month: matched?.decisionMonth ?? null,
        first_signal_month: firstSignal?.signalMonth ?? null,
        confirmation_month: matched?.decisionMonth ?? null,
        diff_months: matched ? mIdx(matched.decisionMonth) - labelIdx : null,
        a1_first_signal_month: firstSignalEval?.signalMonth ?? null,
        a1_diff_months: firstSignalEval ? mIdx(firstSignalEval.decisionMonth) - labelIdx : null,
        outside_window_confirmed: Boolean(outside),
        outside_window: outside ? { decisionMonth: outside.decisionMonth, signalMonth: outside.signalMonth, diffMonths: outside.diff } : null,
        false_alarms: falseAlarms,
        events_total_in_window: evalEvents.length,
        event_list: evalEvents.map((e) => ({ decisionMonth: e.decisionMonth, signalMonth: e.signalMonth, dir: e.dir })),
        evaluable_decision_months: computableMonths.length,
        evaluable_decision_months_list: computableMonths,
        denominator_decision_months: w.evalMonths.length,
        uncomputed_reasons: uncomputedReasons,
        denominator_events: 2,
        note: status === '확인은 됐으나 미탐'
          ? `같은 방향 ${def.definition} 확인이 창 밖 ${outside.diff > 0 ? '+' : ''}${outside.diff}개월(${outside.decisionMonth}, 최초 신호 ${outside.signalMonth})에 있다 — '확인 없음'이 아니라 '확인은 됐으나 미탐'.`
          : (outside && status === '미탐' ? `평가 창 안에는 같은 방향 ${def.definition} 신호가 없고, 창 밖 ${outside.diff > 0 ? '+' : ''}${outside.diff}개월(${outside.decisionMonth}, 최초 신호 ${outside.signalMonth})에만 있다 — 미탐.`
            : (status === '미탐' ? '평가 가능 결정월 있음 · 같은 방향 A2 확인 없음(창 밖 ±4~±6개월 포함).' : (status === '미계산(평가 불가)' ? `평가 창 7개 결정월 중 계산 가능 0개 — 사유: ${Object.keys(uncomputedReasons).join(', ')}` : ''))),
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
  const summary = {
    'KR-D1': summarize('KR-D1'),
    '동행지수 z-level': summarize('동행지수 z-level'),
    v37_correction: buildV37Correction(readJson(V37KR)),
  };
  // 우열 판정 — 사전 등록 §5
  const k = summary['KR-D1']; const c = summary['동행지수 z-level'];
  let superiority;
  if (k.evaluable_events === 0 && c.evaluable_events === 0) superiority = '검증 불가(두 모형 모두 평가 가능 사건 0건)';
  else if (k.evaluable_events < c.events_total && (k.evaluable_events === 0 || c.evaluable_events === 0)) superiority = '검증 불가(한쪽이라도 주 비교에서 미계산)';
  else if (k.evaluable_hit === c.evaluable_hit && k.false_alarms === c.false_alarms) superiority = '차이 없음';
  else superiority = `사실 차이만 기록: KR-D1 평가가능 적중 ${k.evaluable_hit}/${k.evaluable_events}·오경보 ${k.false_alarms} vs 동행지수 z-level ${c.evaluable_hit}/${c.evaluable_events}·오경보 ${c.false_alarms} (2건 소표본 — 통계적 우열 주장 아님)`;
  if (k.evaluable_events === 0 || c.evaluable_events === 0) superiority = '검증 불가 — 한쪽이라도 주 비교에서 미계산(사전 등록 §5)';
  return { perDecision, results, summary, superiority };
};

export function buildV37Correction(v37) {
  const d = v37.officialEvaluation;
  const rows = v37.rows || [];
  const common = rows.filter((r) => r.krD1?.status === 'computed' && r.coincident?.status === 'computed');
  const mismatch = common.filter((r) => r.krD1.direction !== r.coincident.direction).map((r) => r.decisionMonth).sort();
  return {
    source: V37KR,
    note: 'v37 20개월 조각(혼합 이력: 최초공표값 14개월 + K-Rev 워밍업 7개월) 결과 — v38 은 이를 대체하지 않고 정정 행으로만 병기한다.',
    events_total: 2,
    events_hit: d.krD1.matched,
    evaluable_events: 2 - d.krD1.uncomputed,
    evaluable_events_hit: d.krD1.matched,
    uncomputed: d.krD1.uncomputed,
    evaluable_event_labels: d.krD1.detail.filter((x) => x.status !== '미계산(평가 불가)').map((x) => x.label.month),
    uncomputed_labels: d.krD1.detail.filter((x) => x.status === '미계산(평가 불가)').map((x) => x.label.month),
    direction_mismatch_decision_months: mismatch,
    correction: 'v37 방향 불일치 결정월 = 2020-08·2020-09 (KR-D1 up vs 동행지수 down). 전체 사건 적중 0/2, 평가 가능 사건 적중 0/1, 미계산 1건(2017-09).',
  };
}

/* ------------------------------------------------------------------ *\n * CSV writers\n * ------------------------------------------------------------------ */

export function buildInputRows(data) {
  const rows = [];
  for (const w of WINDOW_DEFS) {
    const seriesMonths = [{ D: w.anchor, role: 'anchor' }, ...w.evalMonths.map((D) => ({ D, role: 'window' })), ...w.postChecks.map((D) => ({ D, role: 'post_check' }))];
    for (const { D, role } of seriesMonths) {
      const cut = cutoffFor(D, data);
      if (!cut) continue;
      const M = cut.observationMonth;
      const saM = data.saBySurvey.get(M);
      const specs = [
        { series: '동행지수 순환변동치(수준)', kind: 'sa', table: 'cycle', base: saM.baseYearCycle },
        { series: '광공업생산지수(계절조정)', kind: 'sa', table: 'gong', base: saM.baseYearGong },
        { series: '소매판매액지수(계절조정)', kind: 'sa', table: 'retail', base: saM.baseYearRetail },
        { series: '취업자(계절조정, 천명)', kind: 'emp', table: 'emp', base: null },
      ];
      for (const sp of specs) {
        for (const [tag, t] of [['M', M], ['M-3', addMonths(M, -3)]]) {
          const sel = selectValue({ kind: sp.kind, table: sp.table, targetMonth: t, cutoffDate: cut.cutoffDate, requiredBase: sp.base, data });
          rows.push({
            window_id: w.id, role, decision_month: D, observation_month: M, target_slot: tag, target_month: t, series: sp.series,
            value: sel?.value ?? '', base_year: sel?.baseYear ?? sp.base ?? '',
            edition_survey_month: sel?.editionSurveyMonth ?? '', edition_published: sel?.published ?? '', edition_press_time: sel?.pressTime ?? '',
            edition_press_time_basis: sel ? sel.pressTimeBasis : '', page: sel?.page ?? '', dual_engine_agree: sel ? 'TRUE' : '',
            file_sha256: sel?.sha256 ?? '', source_url: sel?.url ?? '', cutoff_date: cut.cutoffDate,
            status: sel ? 'restored_as_published' : 'MISSING',
            note: sel ? '' : 'C_M까지 발표된 같은 기준연도 판 중 이 월을 인쇄한 판 없음 — 최신 개정치 대체 안 함',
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
    const seriesMonths = [{ D: w.anchor, role: 'anchor' }, ...w.evalMonths.map((D) => ({ D, role: 'window' })), ...w.postChecks.map((D) => ({ D, role: 'post_check' }))];
    for (const { D, role } of seriesMonths) {
      const r = perDecision[D];
      if (!r || r.missingCutoff) { rows.push({ window_id: w.id, role, decision_month: D, observation_month: addMonths(D, -1), note: 'CUTOFF_EDITION_MISSING' }); continue; }
      const b = r.blocks;
      rows.push({
        window_id: w.id, role, decision_month: D, observation_month: r.M, cutoff_date: r.cutoff.cutoffDate,
        cutoff_sa_edition: r.cutoff.saEdition.surveyMonth, cutoff_emp_edition: r.cutoff.empEdition.surveyMonth,
        base_cycle: r.saEditionBase.cycle, base_gong: r.saEditionBase.gong, base_retail: r.saEditionBase.retail,
        kr_d1_status: r.krD1.status, kr_d1_g: r.krD1.g ?? '', kr_d1_reason: r.krD1.reason ?? '',
        b1p_status: b.b1p.status, b1p_z: b.b1p.g ?? '', b1p_reason: b.b1p.reason ?? '', b1p_prior_valid: b.b1p.detail?.priorValid ?? '', b1p_earliest_valid: b.b1p.detail?.firstValidTransformMonth ?? '',
        b1b_status: b.b1b.status, b1b_z: b.b1b.g ?? '', b1b_reason: b.b1b.reason ?? '', b1b_prior_valid: b.b1b.detail?.priorValid ?? '', b1b_earliest_valid: b.b1b.detail?.firstValidTransformMonth ?? '',
        b2_status: b.b2.status, b2_z: b.b2.g ?? '', b2_reason: b.b2.reason ?? '', b2_prior_valid: b.b2.detail?.priorValid ?? '', b2_earliest_valid: b.b2.detail?.firstValidTransformMonth ?? '',
        coincident_z_status: r.coincidentZ.status, coincident_z_g: r.coincidentZ.g ?? '', coincident_z_reason: r.coincidentZ.reason ?? '',
        coincident_z_prior_valid: r.coincidentZ.detail?.priorValid ?? '', coincident_z_earliest: r.coincidentZ.detail?.earliestRawMonth ?? '',
        coincident_diff_status: r.coincidentDiff.status, coincident_diff: r.coincidentDiff.value ?? '', coincident_diff_reason: r.coincidentDiff.reason ?? '',
      });
    }
  }
  return rows;
}

const INPUT_COLS = [
  'window_id', 'role', 'decision_month', 'observation_month', 'target_slot', 'target_month', 'series', 'value', 'base_year',
  'edition_survey_month', 'edition_published', 'edition_press_time', 'edition_press_time_basis', 'page', 'dual_engine_agree',
  'file_sha256', 'source_url', 'cutoff_date', 'status', 'note',
];
const COMP_COLS = [
  'window_id', 'role', 'decision_month', 'observation_month', 'cutoff_date', 'cutoff_sa_edition', 'cutoff_emp_edition',
  'base_cycle', 'base_gong', 'base_retail',
  'kr_d1_status', 'kr_d1_g', 'kr_d1_reason',
  'b1p_status', 'b1p_z', 'b1p_reason', 'b1p_prior_valid', 'b1p_earliest_valid',
  'b1b_status', 'b1b_z', 'b1b_reason', 'b1b_prior_valid', 'b1b_earliest_valid',
  'b2_status', 'b2_z', 'b2_reason', 'b2_prior_valid', 'b2_earliest_valid',
  'coincident_z_status', 'coincident_z_g', 'coincident_z_reason', 'coincident_z_prior_valid', 'coincident_z_earliest',
  'coincident_diff_status', 'coincident_diff', 'coincident_diff_reason',
];
const RESULT_COLS = [
  'window_id', 'label_month', 'label_type', 'label_dir', 'label_status', 'model', 'definition', 'role',
  'status', 'eval_event', 'evaluable_decision_months', 'denominator_decision_months', 'evaluable_decision_months_list',
  'matched_month', 'first_signal_month', 'confirmation_month', 'diff_months', 'a1_first_signal_month', 'a1_diff_months',
  'outside_window_confirmed', 'outside_window_month', 'outside_window_diff', 'outside_window_signal',
  'false_alarms', 'events_total_in_window', 'uncomputed_reasons', 'note',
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
    outside_window_month: r.outside_window?.decisionMonth ?? '',
    outside_window_diff: r.outside_window?.diffMonths ?? '',
    outside_window_signal: r.outside_window?.signalMonth ?? '',
    uncomputed_reasons: Object.entries(r.uncomputed_reasons).map(([k, v]) => `${k}×${v}`).join(';'),
  };
}

export function runAll({ write = true, inputObj = null } = {}) {
  const input = inputObj ?? readJson(DATA);
  const data = buildData(input);
  const { perDecision, results, summary, superiority } = evaluateAll(data);
  const inputRows = buildInputRows(data);
  const compRows = buildComputabilityRows(perDecision);

  const resultsOut = {
    schema: 'audit-v38-kr-vintage-recheck/v1',
    deterministic: true,
    preregistration: PREREG,
    grade_labels: LABELS,
    historical_diagnosis: '이미 본 2017-09 정점·2020-05 저점 사례를 당시 발표자료로 다시 보는 과거 진단(hindsight diagnosis)이다 — 독립 검증이 아니다.',
    data: { file: DATA, sha256: sha256Buf(fs.readFileSync(path.join(ROOT, DATA))), editions: { sa: data.sa.length, emp: data.emp.length }, as_published_only: true, revised_ecos_used: false },
    windows: WINDOW_DEFS.map((w) => ({
      ...w, decisionMonths: w.evalMonths, anchorDecisionMonth: w.anchor, postWindowCheckDecisionMonths: w.postChecks,
      observationMonths: w.evalMonths.map((D) => addMonths(D, -1)),
    })),
    definitions: {
      decisionMonth: 'D = 관측월 M + 1개월 (v37 관례)',
      cutoff: 'C_M = 관측월 M 을 다룬 산업활동동향·고용동향 보도자료 발표일시 중 늦은 것. C_M까지 발표된 판의 값만 쓴다.',
      asOfSelection: '관측월 t 입력 = C_M까지 발표된 판 중 t를 인쇄한 가장 최근 판의 값(기준연도 일치 요구). 없으면 null + 미계산 사유(최신 개정치 대체 없음).',
      krD1: 'G = 0.40·Z_B1p + 0.30·Z_B1b + 0.30·Z_B2; Z = rollingZ(level3m; window=120, min=60, clip=3); level3m(t)=100·ln(v_t/v_{t−3}) — M·M−3 모두 as-published.',
      coincidentZ: 'G = rollingZ(동행지수 순환변동치 수준; window=120, min=60, clip=3) — 같은 기준연도 판의 수준만.',
      coincidentDiff: '보조: 동행지수 순환변동치 수준의 전월 차이 v(M)−v(M−1) 부호. 0 은 직전 부호 유지.',
      direction: 'directionSeries (±0.15 히스테리시스, engine/cycle.js 그대로)',
      events: '주 사건 A2 = eventsFromDirection(minRunMonths=2) / 보조 A1 = minRunMonths=1',
      matching: '공식 라벨(2017-09 정점 down · 2020-05 저점 up, [잠정치]) 결정월 기준 ±3개월, 같은 방향, 일대일.',
      windowSeries: '각 창의 방향·사건 시계열 = anchor(라벨−4) + 평가 결정월 7개(라벨±3) + 창 밖 확인 결정월 2개(라벨+4·+5). anchor·post 는 매칭 분모 밖, 창 밖 확인은 "확인은 됐으나 미탐" 표시용.',
      falseAlarm: '평가 결정월 7개 안의 A2 사건 중 매칭에 쓰이지 않은 수.',
    },
    summary,
    superiority_conclusion: superiority,
    results,
    perDecisionSummary: Object.fromEntries(Object.entries(perDecision).map(([D, r]) => [D, {
      M: r.M, cutoff: r.cutoff?.cutoffDate, krD1: r.krD1 ? { status: r.krD1.status, g: r.krD1.g, reason: r.krD1.reason } : null,
      coincidentZ: r.coincidentZ ? { status: r.coincidentZ.status, g: r.coincidentZ.g, reason: r.coincidentZ.reason } : null,
      coincidentDiff: r.coincidentDiff ?? null,
      blocks: r.blocks ? Object.fromEntries(Object.entries(r.blocks).map(([k, v]) => [k, { status: v.status, g: v.g, reason: v.reason, priorValid: v.detail?.priorValid ?? null, earliest: v.detail?.firstValidTransformMonth ?? null }])) : null,
    }])),
  };

  const files = {};
  if (write) {
    fs.mkdirSync(AUDIT, { recursive: true });
    const writeText = (rel, text) => {
      const abs = path.join(ROOT, rel); fs.writeFileSync(abs, text);
      files[rel] = { bytes: Buffer.byteLength(text), sha256: sha256Buf(Buffer.from(text)) };
    };
    const j = (o) => `${JSON.stringify(o, null, 1)}\n`;
    writeText('audit/v38/kr-vintage-inputs.csv', toCsv(INPUT_COLS, inputRows));
    writeText('audit/v38/kr-vintage-computability.csv', toCsv(COMP_COLS, compRows));
    writeText('audit/v38/kr-vintage-results.csv', toCsv(RESULT_COLS, results.map(flattenResultForCsv)));
    writeText('audit/v38/kr-vintage-results.json', j(resultsOut));
  }
  return { resultsOut, inputRows, compRows, files, perDecision };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const printOnly = process.argv.includes('--print');
  const r = runAll({ write: !printOnly });
  const s = r.resultsOut.summary;
  console.log('v38 한국 전환점 as-published 재검증' + (printOnly ? ' (--print: 파일 쓰기 없음)' : ''));
  console.log('  자료표 행:', r.inputRows.length, '· 계산가능표 행:', r.compRows.length, '· 결과표 행:', r.resultsOut.results.length);
  console.log('  KR-D1:', JSON.stringify({ 전체: `${s['KR-D1'].hit}/${s['KR-D1'].events_total}`, 평가가능: `${s['KR-D1'].evaluable_hit}/${s['KR-D1'].evaluable_events}`, 미계산: s['KR-D1'].uncomputed, 오경보: s['KR-D1'].false_alarms }));
  console.log('  동행지수 z-level:', JSON.stringify({ 전체: `${s['동행지수 z-level'].hit}/${s['동행지수 z-level'].events_total}`, 평가가능: `${s['동행지수 z-level'].evaluable_hit}/${s['동행지수 z-level'].evaluable_events}`, 미계산: s['동행지수 z-level'].uncomputed, 오경보: s['동행지수 z-level'].false_alarms }));
  console.log('  우열 결론:', r.resultsOut.superiority_conclusion);
  console.log('  v37 정정:', s.v37_correction.correction);
  if (!printOnly) for (const [rel, f] of Object.entries(r.files)) console.log(`  ${rel} (${f.bytes}B, ${f.sha256.slice(0, 12)})`);
}
