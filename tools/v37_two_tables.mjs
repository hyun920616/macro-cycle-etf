#!/usr/bin/env node
/**
 * tools/v37_two_tables.mjs — v37 두 장의 표
 *   ① 미국: 2020년 정점·저점 주변 월별 타임라인 + 미탐 3원인 분리 + 실물 경기 조기경보 후보 US-EWS1 평가
 *   ② 한국: 복원 20개월 동일 발표 컷오프 KR-D1 vs 동행지수 단독 (롤링 Z 표준화·분모 투명·공식 기준순환일 분리)
 *
 * 사전 등록: docs/r37-research-preregistration.md (커밋 2263ed3 — 실측 계산 전 커밋)
 *  - 이 스크립트는 그 문서의 규칙을 그대로 실행한다. 결과를 보고 기간·문턱·정의·후보·매칭창·판정 기준을 바꾸지 않는다.
 *  - 오프라인·결정적(시각·Math.random 없음). 네트워크 없음.
 *  - 보호 대상(data/backtest.json·data/cycle.json·data/data-contract-1b.json·data/market-calendars.json·
 *    data/r36-shadow-log.json·data/r39-kr-c1-shadow-log.json·app/*)는 읽지도 쓰지도 않는다.
 *
 * 산출 (audit/v37/)
 *  - us-2020-timeline.json / .csv        : 2019-11~2020-10 월별 타임라인(4모형 + US-EWS1 참고)
 *  - us-2020-cause-split.json / .csv     : 2020-02·2020-04 × 모형별 3원인 분리
 *  - us-ews1-evaluation.json / .csv      : 창 A(as-published 108개월 미사용) · 창 B(2000-01~2010-12 별도 검증 4전환점)
 *  - kr-d1-vs-coincident.json / .csv     : 20 결정월 KR-D1 vs 동행지수 단독 + 계산 가능/분모 + 공식 기준순환일
 *
 * 사용
 *   node tools/v37_two_tables.mjs           # 산출 쓰기
 *   node tools/v37_two_tables.mjs --print   # 쓰지 않고 요약만
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { clopperPearson, round } from './lib/audit-v36.mjs';
import { monthIndex, monthKeyOf, monthList } from './lib/step2-blocks.mjs';
import { CYCLE_PARAMS, monthIndexOf, rollingZ } from '../engine/cycle.js';
import { directionSeries, eventsFromDirection, matchOneToOne } from './lib/step3-score.mjs';
import { loadLabels, labelEvents, labelsInWindow } from './lib/step3-labels.mjs';
import {
  buildExtendedData, runAsPublishedExtended, runModelParam,
} from './v36_p0_2.mjs';
import { loadSnapshot, loadContract, modelSeriesIds } from './lib/step2-harness.mjs';
import { loadMonthlySeries, evaluateEligibility, transformRaw } from './lib/step2-blocks.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const AUDIT = path.join(ROOT, 'audit/v37');
const PREREG = 'docs/r37-research-preregistration.md';
const LABELS_5 = ['[실측-당시값]', '[참고-개정치]', '[잠정치]', '[합성-스트레스]', '[확인불가]'];
const US_MODELS = ['US-V31', 'US-BASE', 'US-C1', 'US-C2'];
const EWS1 = 'US-EWS1';
const WINDOW_US = { start: '2016-12', end: '2026-11', months: 120 };
const TIMELINE = { start: '2019-11', end: '2020-10', months: 12 };
const EXCLUDED_2020 = { start: '2019-11', end: '2020-10', months: 12 };
const OOS_B = { start: '2000-01', end: '2010-12', months: 132, allMonthsStart: '1992-01' };
const SURVEY_KR = [
  '2017-03', '2017-04', '2017-05', '2017-06', '2017-07', '2017-08', '2017-09', '2017-10', '2017-11', '2017-12',
  '2019-11', '2019-12', '2020-01', '2020-02', '2020-03', '2020-04', '2020-05', '2020-06', '2020-07', '2020-08',
];
const KR3_FILES = {
  'KR-B1p': 'data/macro-kr3-series/901Y033_AB00_2_201301_202612.json',
  'KR-B1b': 'data/macro-kr3-series/901Y100_G0_T3_201301_202612.json',
  'KR-B2': 'data/macro-kr3-series/901Y027_I61BA_I28B_201301_202612.json',
};
const KR3_LABEL = { 'KR-B1p': '광공업생산지수(계절조정)', 'KR-B1b': '소매판매액지수(계절조정)', 'KR-B2': '취업자 수(계절조정)' };
const KR_HISTORY_START = '2013-01';
const KR_HISTORY_END = '2020-08';

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const sha256Buf = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const sha256File = (rel) => sha256Buf(fs.readFileSync(path.join(ROOT, rel)));
const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /["\n\r,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csvLine = (cells) => cells.map(csvCell).join(',');
const roundN = (x, d = 3) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

function cpBlock(x, n) {
  if (n == null || n <= 0 || x == null || !Number.isInteger(n) || !Number.isInteger(x)) return null;
  const cp = clopperPearson(x, n);
  return {
    numerator: x,
    denominator: n,
    pointPct: round((x / n) * 100, 3),
    method: cp.approx ? 'Wilson 95% (Clopper-Pearson 대표본 대체)' : 'Clopper-Pearson 95%',
    lowPct: round(cp.low * 100, 3),
    highPct: round(cp.high * 100, 3),
  };
}

/* ================================================================== *
 * US-EWS1 모형 정의 (사전 등록 §2-1)
 * ================================================================== */

/** 실물 3블록 · 물가축 없음 · 금융 게이트 없음. 가중은 US-C1 과 같다(0.40/0.30/0.30). */
export function ews1Model() {
  return {
    id: EWS1,
    country: 'US',
    kind: 'v37 실물 조기경보 후보(연구용)',
    label: '실물 경기 3블록(생산 0.40·내수 0.30·고용 0.30) · 물가축 없음 · A2 없음 조기경보',
    growth: {
      combine: 'weighted-sum',
      minWeightCoverage: 0.5,
      blocks: [
        { block: 'B1a', series: 'INDPRO', weight: 0.4, transform: 'level3m' },
        { block: 'B1b', series: 'RRSFS', weight: 0.3, transform: 'level3m' },
        { block: 'B2', series: 'IC4WSA', weight: 0.3, transform: 'claims3m' },
      ],
    },
    inflation: { combine: 'weighted-sum', blocks: [] },
    gate: { block: null, series: [], rules: [], note: 'v37: 금융 게이트 미사용' },
    seasonRule: 'none(A2 미적용)',
  };
}

/* ================================================================== *
 * 미국 과제 1 — 2020 월별 타임라인 · 3원인 분리 · US-EWS1 평가
 * ================================================================== */

/** as-published 확장 재생에 US-EWS1 행을 추가한다(4모형과 같은 p.monthly·p.usedAligned 사용). */
export function runEws1AsPublished(payload) {
  const model = ews1Model();
  const evalSet = new Set(payload.cutoffMonths);
  const res = runModelParam({
    model, months: payload.months, evalSet, monthly: payload.monthly, used: payload.usedAligned, applyConcentration: false,
  });
  return res.rows;
}

function closestFlipMonth(events, labelDir, labelMonth) {
  const li = monthIndexOf(labelMonth);
  const cands = events.filter((e) => e.dir === labelDir);
  if (!cands.length) return null;
  let best = null;
  for (const e of cands) {
    const d = monthIndexOf(e.decisionMonth ?? e.month) - li;
    if (!best || Math.abs(d) < Math.abs(best.d) || (Math.abs(d) === Math.abs(best.d) && d < best.d)) best = { e, d };
  }
  return { month: best.e.decisionMonth ?? best.e.month, signalMonth: best.e.signalMonth ?? best.e.month, diffMonths: best.d };
}

/** 발표 시차 반사실(used=null)로 모형을 돌려 rows 를 낸다. */
function runNoLagRows({ model, payload, evalSet }) {
  return runModelParam({
    model, months: payload.months, evalSet, monthly: payload.monthly, used: null, applyConcentration: false,
  }).rows;
}

export function buildUs2020({ payload, ews1Rows }) {
  /* --- 1) 월별 타임라인 (2019-11~2020-10) --- */
  const timelineMonths = monthList(TIMELINE.start, TIMELINE.end);
  const seriesIds = ['INDPRO', 'RRSFS', 'IC4WSA', 'CPILFESL', 'PCEPILFE', 'CFNAIMA3'];
  const ledgerBy = {};
  for (const sid of seriesIds) ledgerBy[sid] = new Map(payload.selectionLedger[sid].map((r) => [r.m, r]));

  const rowByModel = {};
  for (const mid of US_MODELS) rowByModel[mid] = new Map(payload.results[mid].rows.map((r) => [r.m, r]));
  rowByModel[EWS1] = new Map(ews1Rows.map((r) => [r.m, r]));

  const ews1Dir = directionSeries(ews1Rows);
  const ews1DirByM = new Map(ews1Rows.map((r, i) => [r.m, ews1Dir[i]]));
  const ews1A1 = eventsFromDirection(ews1Rows, { minRunMonths: 1 });

  const timelineRows = timelineMonths.map((m) => {
    const cut = payload.cutoffs.get(m);
    const obsMonths = {};
    const releaseDates = {};
    for (const sid of seriesIds) {
      const rec = ledgerBy[sid].get(m);
      obsMonths[sid] = rec?.observationMonth ?? null;
      releaseDates[sid] = rec?.releaseDate ?? null;
    }
    const models = {};
    for (const mid of US_MODELS) {
      const r = rowByModel[mid].get(m);
      const rowsAll = payload.results[mid].rows;
      const idx = rowsAll.findIndex((x) => x.m === m);
      const side = directionSeries(rowsAll)[idx];
      const a1ev = eventsFromDirection(rowsAll, { minRunMonths: 1 }).find((e) => e.decisionMonth === m) ?? null;
      const a2ev = eventsFromDirection(rowsAll, { minRunMonths: 2 }).find((e) => e.decisionMonth === m) ?? null;
      models[mid] = {
        g: r?.g ?? null,
        i: r?.i ?? null,
        direction: side ?? null,
        a1Event: a1ev ? { dir: a1ev.dir, signalMonth: a1ev.signalMonth } : null,
        a2Event: a2ev ? { dir: a2ev.dir, signalMonth: a2ev.signalMonth } : null,
        a2ConfirmedThisMonth: a2ev ? a2ev.dir : null,
        rawSeason: r?.rawSeason ?? null,
        season: r?.season ?? null,
        status: r?.status ?? null,
        strength: r?.strength ?? null,
        candidate: r?.candidate ?? null,
        streak: r?.streak ?? 0,
        confirmedSince: r?.confirmedSince ?? null,
      };
    }
    {
      const r = rowByModel[EWS1].get(m);
      const a1ev = ews1A1.find((e) => e.decisionMonth === m) ?? null;
      models[EWS1] = {
        g: r?.g ?? null,
        direction: ews1DirByM.get(m) ?? null,
        a1Event: a1ev ? { dir: a1ev.dir, signalMonth: a1ev.signalMonth } : null,
        a2Event: null,
        a2ConfirmedThisMonth: null,
        rawSeason: null, season: null, status: null, strength: null, candidate: null, streak: 0, confirmedSince: null,
        role: '원인 분석 참고(합격 판정 미사용)',
      };
    }
    return {
      decisionMonth: m,
      cutoffDate: cut.isoDate,
      cutoffBasis: cut.basis,
      obsMonths,
      releaseDates,
      obsMonthLatest: [...new Set(seriesIds.map((s) => obsMonths[s]).filter(Boolean))].sort().at(-1) ?? null,
      releaseLatest: Object.values(releaseDates).filter(Boolean).sort().at(-1) ?? null,
      releaseEarliest: Object.values(releaseDates).filter(Boolean).sort()[0] ?? null,
      models,
    };
  });

  /* --- 2) 3원인 분리 (2020-02 정점 down · 2020-04 저점 up) --- */
  const spec = readJson('data/roadmap-90-step2-candidates.json');
  const evalSet = new Set(payload.cutoffMonths);
  const modelDefs = [...US_MODELS.map((id) => spec.models[id]), ews1Model()];

  const noLagRows = {};
  for (const def of modelDefs) noLagRows[def.id] = runNoLagRows({ model: def, payload, evalSet });

  const turningPoints = [
    { labelMonth: '2020-02', labelType: 'peak', dir: 'down' },
    { labelMonth: '2020-04', labelType: 'trough', dir: 'up' },
  ];
  const cases = [];
  for (const def of modelDefs) {
    const id = def.id;
    const asRows = id === EWS1 ? ews1Rows : payload.results[id].rows;
    const nlRows = noLagRows[id];
    const asA1 = eventsFromDirection(asRows, { minRunMonths: 1 });
    const asA2 = eventsFromDirection(asRows, { minRunMonths: 2 });
    const nlA1 = eventsFromDirection(nlRows, { minRunMonths: 1 });
    /* 확정 국면 전환(보조 — 3원인에 합산하지 않음) */
    const seasonTrans = [];
    const sides = asRows.map((r) => r.season);
    for (let i = 1; i < asRows.length; i += 1) {
      if (sides[i] && sides[i - 1] && sides[i] !== sides[i - 1]) seasonTrans.push({ m: asRows[i].m, from: sides[i - 1], to: sides[i] });
    }
    const seasonNear = (tp) => {
      const li = monthIndexOf(tp.labelMonth);
      const in2020 = seasonTrans.filter((x) => x.m >= '2019-11' && x.m <= '2020-12');
      return in2020.map((x) => ({ ...x, diffMonths: monthIndexOf(x.m) - li }));
    };
    for (const tp of turningPoints) {
      const raw = closestFlipMonth(nlA1, tp.dir, tp.labelMonth);
      const a1 = closestFlipMonth(asA1, tp.dir, tp.labelMonth);
      const a2 = id === EWS1 ? null : closestFlipMonth(asA2, tp.dir, tp.labelMonth);
      const dRaw = raw ? raw.diffMonths : null;
      const dA1 = a1 ? a1.diffMonths : null;
      const dA2 = a2 ? a2.diffMonths : null;
      const inW = (d) => d != null && Math.abs(d) <= 3;

      let primaryCause = null;
      let contributing = [];
      let matched = false;
      const a2AfterA1 = Boolean(a1 && a2 && monthIndexOf(a2.month) > monthIndexOf(a1.month));
      if (id === EWS1) {
        /* A2 규칙이 없으므로 ①/② 만 본다. US-EWS1 비교는 원인 분석 참고용. */
        if (!inW(dRaw)) { primaryCause = '①_signal_absent_or_late'; contributing.push('①'); }
        else if (!inW(dA1)) { primaryCause = '②_publication_lag'; contributing.push('②'); }
        else { matched = true; primaryCause = 'matched(EWS1 A1)'; }
      } else {
        const causes = [];
        if (!inW(dRaw)) causes.push('①');
        if (inW(dRaw) && !inW(dA1)) causes.push('②');
        if (inW(dA1) && !inW(dA2)) causes.push('③');
        /* A1 이 이미 창 밖이어도 A2 가 그 달을 더 밀었다면 ③ 을 기여 원인으로 남긴다 */
        if (inW(dRaw) && !inW(dA1) && a2AfterA1 && Math.abs(dA2) > Math.abs(dA1)) causes.push('③');
        if (inW(dRaw) && inW(dA1) && inW(dA2)) { matched = true; primaryCause = 'matched(A2)'; }
        contributing = [...new Set(causes)].sort();
        if (!matched) {
          if (contributing.includes('①')) primaryCause = '①_signal_absent_or_late';
          else if (contributing.includes('②')) primaryCause = '②_publication_lag';
          else if (contributing.includes('③')) primaryCause = '③_A2_confirmation';
        }
      }

      const lagMonths = raw && a1 ? monthIndexOf(a1.month) - monthIndexOf(raw.month) : null;
      const a2DelayMonths = a2AfterA1 ? monthIndexOf(a2.month) - monthIndexOf(a1.month) : null;
      const a2Note = id === EWS1
        ? 'US-EWS1 은 A2 규칙 없음(원인 분석 참고).'
        : (a2 && !a2AfterA1 ? 'A2 확정 사건이 이 A1 전환 뒤에 없다 — 직전 A2 확정이 계속 유효(a2Delay 미계산).' : null);
      /* 창 초과 개월 — 처음 창을 벗어난 단계 기준(①이면 raw, ②이면 A1, ③이면 A2) + 단계별 값 */
      const wMiss = (d) => (d == null ? null : Math.max(0, Math.abs(d) - 3));
      const windowMissByStage = { raw: wMiss(dRaw), a1: wMiss(dA1), a2: id === EWS1 ? null : wMiss(dA2) };
      const missBeyondMonths = matched ? 0 : (
        !inW(dRaw) ? wMiss(dRaw)
          : (inW(dRaw) && !inW(dA1)) ? wMiss(dA1)
            : (inW(dA1) && !inW(dA2)) ? wMiss(dA2)
              : 0
      );

      /* 라벨 시점의 as-published 방향 상태 */
      const li = monthIndexOf(tp.labelMonth);
      const rowAtLabel = asRows.find((r) => r.m === tp.labelMonth) ?? null;
      const sideAtLabel = (() => {
        const ds = directionSeries(asRows);
        const k = asRows.findIndex((r) => r.m === tp.labelMonth);
        return k >= 0 ? ds[k] : null;
      })();

      cases.push({
        model: id,
        role: id === EWS1 ? 'EWS1_reference(원인 분석 참고 — 합격 판정 미사용)' : 'existing_4models',
        labelMonth: tp.labelMonth,
        labelType: tp.labelType,
        labelDir: tp.dir,
        rawFlipMonth: raw?.month ?? null,
        rawFlipSignalMonth: raw?.signalMonth ?? null,
        d_raw: dRaw,
        a1Month: a1?.month ?? null,
        d_a1: dA1,
        a2Month: a2?.month ?? null,
        d_a2: dA2,
        rawInWindow: inW(dRaw),
        a1InWindow: inW(dA1),
        a2InWindow: id === EWS1 ? null : inW(dA2),
        matched,
        primaryCause,
        contributingCauses: contributing,
        lagMonths,
        a2DelayMonths,
        a2AfterA1,
        a2Note,
        windowMissByStage,
        missBeyondMonths,
        asPublishedDirectionAtLabel: sideAtLabel,
        asPublishedGAtLabel: rowAtLabel?.g ?? null,
        confirmedSeasonNearby: seasonNear(tp),
        note: id === EWS1
          ? 'A2 규칙이 없는 후보라 ①/② 만 분리. 이 값은 원인 분석 참고이며 US-EWS1 합격 판정에 쓰지 않는다.'
          : '3원인 분리는 g 방향 A1/A2 기준. 확정 국면(confirmedSeason)은 strong 조건을 추가로 요구하므로 보조 각주로만 적는다.',
      });
    }
  }

  return { timeline: { window: TIMELINE, rows: timelineRows }, causeSplit: { window: TIMELINE, turningPoints, cases } };
}

export function csvTimeline(timeline) {
  const header = [
    'decision_month', 'cutoff_date', 'cutoff_basis',
    'obs_month_INDPRO', 'obs_month_RRSFS', 'obs_month_IC4WSA', 'obs_month_CPILFESL', 'obs_month_PCEPILFE', 'obs_month_CFNAIMA3',
    'release_date_INDPRO', 'release_date_RRSFS', 'release_date_IC4WSA', 'release_date_CPILFESL', 'release_date_PCEPILFE', 'release_date_CFNAIMA3',
  ];
  const models = [...US_MODELS, EWS1];
  for (const m of models) {
    header.push(`${m}_g`, `${m}_direction`, `${m}_a1_event`, `${m}_a2_event`, `${m}_rawSeason`, `${m}_season`, `${m}_status`, `${m}_streak`, `${m}_confirmedSince`);
  }
  const lines = [header.join(',')];
  for (const r of timeline.rows) {
    const cells = [r.decisionMonth, r.cutoffDate, r.cutoffBasis];
    for (const sid of ['INDPRO', 'RRSFS', 'IC4WSA', 'CPILFESL', 'PCEPILFE', 'CFNAIMA3']) cells.push(r.obsMonths[sid]);
    for (const sid of ['INDPRO', 'RRSFS', 'IC4WSA', 'CPILFESL', 'PCEPILFE', 'CFNAIMA3']) cells.push(r.releaseDates[sid]);
    for (const m of models) {
      const x = r.models[m];
      cells.push(
        x.g, x.direction,
        x.a1Event ? `${x.a1Event.dir}(${x.a1Event.signalMonth})` : '',
        x.a2Event ? `${x.a2Event.dir}(${x.a2Event.signalMonth})` : '',
        x.rawSeason ?? '', x.season ?? '', x.status ?? '', x.streak ?? '', x.confirmedSince ?? '',
      );
    }
    lines.push(csvLine(cells));
  }
  return `${lines.join('\n')}\n`;
}

export function csvCauseSplit(causeSplit) {
  const header = [
    'model', 'role', 'label_month', 'label_type', 'label_dir',
    'rawFlipMonth', 'd_raw', 'rawInWindow', 'a1Month', 'd_a1', 'a1InWindow', 'a2Month', 'd_a2', 'a2InWindow',
    'matched', 'primaryCause', 'contributingCauses', 'lagMonths', 'a2DelayMonths', 'a2AfterA1',
    'windowMiss_raw', 'windowMiss_a1', 'windowMiss_a2', 'missBeyondMonths',
    'asPublishedDirectionAtLabel', 'asPublishedGAtLabel', 'note', 'a2Note',
  ];
  const lines = [header.join(',')];
  for (const c of causeSplit.cases) {
    lines.push(csvLine([
      c.model, c.role, c.labelMonth, c.labelType, c.labelDir,
      c.rawFlipMonth ?? '', c.d_raw ?? '', c.rawInWindow, c.a1Month ?? '', c.d_a1 ?? '', c.a1InWindow,
      c.a2Month ?? '', c.d_a2 ?? '', c.a2InWindow ?? '', c.matched, c.primaryCause, c.contributingCauses.join('+'),
      c.lagMonths ?? '', c.a2DelayMonths ?? '', c.a2AfterA1,
      c.windowMissByStage.raw ?? '', c.windowMissByStage.a1 ?? '', c.windowMissByStage.a2 ?? '', c.missBeyondMonths ?? '',
      c.asPublishedDirectionAtLabel ?? '', c.asPublishedGAtLabel ?? '', c.note, c.a2Note ?? '',
    ]));
  }
  return `${lines.join('\n')}\n`;
}

/* ================================================================== *
 * US-EWS1 평가 — 창 A(as-published 108개월) · 창 B(별도 검증 2000-2010)
 * ================================================================== */

/** 창 B: 개정치 스냅숏 · as-of 게이트 없음 · 1992-01 워밍업. */
export function runRevisedModelsWindowB(models) {
  const snapshot = loadSnapshot(ROOT, '2026-12');
  const seriesIds = [...new Set(models.flatMap((m) => modelSeriesIds(m)))];
  const monthly = new Map();
  for (const id of seriesIds) monthly.set(id, loadMonthlySeries(ROOT, { snapshot, seriesId: id }));
  const months = monthList(OOS_B.allMonthsStart, OOS_B.end);
  const evalMonths = monthList(OOS_B.start, OOS_B.end);
  const evalSet = new Set(evalMonths);
  const spec = readJson('data/roadmap-90-step2-candidates.json');
  const results = {};
  for (const m of models) {
    const pre = runModelParam({ model: m, months, evalSet, monthly, used: null, applyConcentration: false });
    if (m.id === EWS1) {
      results[m.id] = pre;
      continue;
    }
    const shape = pre.allRows.map((r) => ({ m: r.m, blocks: Object.fromEntries(Object.keys(r.effectiveWeights || {}).map((k) => [k, 1])) }));
    const elig = evaluateEligibility(m, shape, spec);
    const judged = m.eligibility?.evaluate !== false;
    const applyGate = judged && elig.pass.eligible;
    results[m.id] = applyGate ? runModelParam({ model: m, months, evalSet, monthly, used: null, applyConcentration: true }) : pre;
  }
  return { results, months, evalMonthList: evalMonths, evalSet, snapshotCapturedAt: snapshot.manifest.capturedAt };
}

function evaluateWindowB({ resultsB }) {
  const labels = loadLabels(ROOT);
  const labs = labelsInWindow(labelEvents(labels, { country: 'US' }), {
    start: OOS_B.start, end: OOS_B.end, matchWindowMonths: 3,
  }).eligible;
  const startIndex = monthIndexOf(OOS_B.start);
  const out = {};
  for (const id of [...US_MODELS, EWS1]) {
    const rows = resultsB[id].rows;
    for (const [tag, minRun] of id === EWS1 ? [['standard', 1]] : [['standard', 2], ['a1_reference', 1]]) {
      const evKind = id === EWS1 ? 'EWS1_A1(2개월 확인 없음)' : (tag === 'standard' ? '표준_A2(등록 정의)' : 'A1 참고(2개월 확인 제거)');
      const evs = eventsFromDirection(rows, { minRunMonths: minRun }).map((e) => ({ 
        ...e,
        index: monthIndexOf(e.decisionMonth ?? e.month) - startIndex,
      }));
      const { matches, unmatchedEvents, unmatchedLabels } = matchOneToOne(evs, labs, { windowMonths: 3, startIndex });
      const labelInfo = (l) => ({ month: l.month, type: l.type, dir: l.dir, status: l.status });
      const matchedDetails = matches.map((m) => ({
        label: m.label.month, type: m.label.type, dir: m.label.dir,
        eventMonth: m.event.decisionMonth ?? m.event.month,
        signalMonth: m.event.signalMonth ?? m.event.month,
        diffMonths: monthIndexOf(m.event.decisionMonth ?? m.event.month) - monthIndexOf(m.label.month),
      }));
      const entry = {
        model: id, eventDefinition: evKind, minRunMonths: minRun,
        window: OOS_B, grade_label: '[참고-개정치/in-sample]',
        denominator_turning_points: labs.length, matched: matches.length, missed: unmatchedLabels.length,
        matchedRate: cpBlock(matches.length, labs.length),
        matchedDetails,
        missedLabels: unmatchedLabels.map(labelInfo),
        eventsTotal: evs.length,
        falseAlarms: unmatchedEvents.length,
        denominator_false_alarm_months: OOS_B.months,
        falseAlarmRate: cpBlock(unmatchedEvents.length, OOS_B.months),
        eventList: evs.map((e) => ({ month: e.decisionMonth ?? e.month, dir: e.dir, signalMonth: e.signalMonth ?? e.month })),
      };
      if (tag === 'standard') out[id] = entry;
      else out[`${id}__A1`] = entry;
    }
  }
  /* 사전 규칙 판정(창 B 만 — 창 A 는 공식 전환점 0건) */
  const ews = out[EWS1];
  const stdModels = US_MODELS.map((id) => out[id]);
  const maxMatchedExisting = Math.max(...stdModels.map((x) => x.matched));
  const minFaExisting = Math.min(...stdModels.map((x) => x.falseAlarms));
  const missImproved = ews.matched > maxMatchedExisting;
  const faImproved = ews.falseAlarms < minFaExisting;
  const pass = missImproved && faImproved;
  return {
    labels: labs.map((l) => ({ month: l.month, type: l.type, dir: l.dir, status: l.status })),
    results: out,
    passRule: {
      rule: '창 B(4 공식 전환점)에서 matched(EWS1) > max(matched 기존4표준) AND falseAlarms(EWS1) < min(falseAlarms 기존4표준) 동시 성립 → PASS',
      ews1Matched: ews.matched,
      maxExistingMatched: maxMatchedExisting,
      ews1FalseAlarms: ews.falseAlarms,
      minExistingFalseAlarms: minFaExisting,
      missImproved,
      falseAlarmImproved: faImproved,
      pass,
    },
  };
}

export function evaluateEws1({ payload, ews1Rows, windowB }) {
  const oosAMonths = payload.cutoffMonths.filter((m) => m < EXCLUDED_2020.start || m > EXCLUDED_2020.end);
  const evalSetA = new Set(oosAMonths);
  const startIndex = monthIndexOf(WINDOW_US.start);
  const wA = {};
  for (const id of [...US_MODELS, EWS1]) {
    const rows = id === EWS1 ? ews1Rows : payload.results[id].rows;
    const defs = id === EWS1 ? [['standard', 1]] : [['standard', 2], ['a1_reference', 1]];
    for (const [tag, minRun] of defs) {
      const allEvents = eventsFromDirection(rows, { minRunMonths: minRun }).map((e) => ({ ...e, index: monthIndexOf(e.decisionMonth ?? e.month) - startIndex }));
      const inWindowA = allEvents.filter((e) => evalSetA.has(e.decisionMonth ?? e.month));
      const entry = {
        model: id, eventDefinition: id === EWS1 ? 'EWS1_A1(2개월 확인 없음)' : (tag === 'standard' ? '표준_A2(등록 정의)' : 'A1 참고(2개월 확인 제거)'),
        minRunMonths: minRun, grade_label: '[실측-당시값]',
        windowMonths: oosAMonths.length,
        officialTurningPointsInUnusedWindow: 0,
        missEvaluation: '평가 불가 — 미사용 구간 공식 NBER 전환점 0건(사건 수 부족). 분모 0.',
        matched: null, denominator_turning_points: 0,
        eventsInWindowA: inWindowA.length,
        falseAlarms: inWindowA.length,
        denominator_false_alarm_months: oosAMonths.length,
        falseAlarmRate: cpBlock(inWindowA.length, oosAMonths.length),
        eventList: inWindowA.map((e) => ({ month: e.decisionMonth, dir: e.dir, signalMonth: e.signalMonth })),
      };
      if (tag === 'standard') wA[id] = entry;
      else wA[`${id}__A1`] = entry;
    }
  }
  const b = evaluateWindowB({ resultsB: windowB.results });
  const passB = b.passRule.pass;
  const zeroPointsA = true;
  const conclusion = (!passB || zeroPointsA)
    ? '조기경보는 연구용, 사계절은 경기 요약용으로 남긴다 — 미사용 as-published 구간 공식 전환점 0건(사건 수 부족)이고, 별도 검증 창 B 에서 US-EWS1 이 미탐·오경보를 동시에 개선하지 못했다.' + (passB ? '' : ' (창 B 판정 FAIL)')
    : '창 B 에서 US-EWS1 이 미탐·오경보를 동시에 개선(PASS) — 다만 개정치 in-sample·소표본이므로 연구용으로만 남긴다.';
  return {
    schema: 'audit-v37-us-ews1-evaluation/v1',
    deterministic: true,
    preregistration: PREREG,
    grade_labels: LABELS_5,
    ews1_definition: ews1Model(),
    windowA: {
      start: WINDOW_US.start, end: WINDOW_US.end, months: 120,
      excluded: EXCLUDED_2020, evaluatedMonths: oosAMonths.length,
      officialTurningPoints: 0,
      note: '2019-11~2020-10(원인 분석 창, 2020-02·2020-04 공식 전환점 포함)을 제외한 108개월. 공식 전환점 0건 → 미탐 평가 불가(사건 수 부족), 오경보만 측정. 2020년 값은 합격 판정에 재사용하지 않는다.',
      models: wA,
    },
    windowB: {
      start: OOS_B.start, end: OOS_B.end, months: OOS_B.months, allMonthsStart: OOS_B.allMonthsStart,
      grade_label: '[참고-개정치/in-sample]',
      note: '개정치 스냅숏(2026-12) · as-of 공표일 게이트 없음 · 주 분모(120개월·2020)와 물리 분리 · 90점/인증 근거 아님.',
      labels: b.labels,
      models: b.results,
      passRule: b.passRule,
    },
    conclusion,
  };
}

export function csvEws1Evaluation(ev) {
  const header = [
    'window', 'model', 'event_definition', 'grade_label', 'denominator_turning_points', 'matched', 'matched_pct',
    'ci95_low_pct', 'ci95_high_pct', 'missed', 'miss_evaluation', 'events_total', 'false_alarms',
    'denominator_false_alarm_months', 'false_alarm_pct', 'fa_ci95_low_pct', 'fa_ci95_high_pct', 'note',
  ];
  const lines = [header.join(',')];
  for (const [id, x] of Object.entries(ev.windowA.models)) {
    lines.push(csvLine([
      'A(미사용 as-published 108개월)', id, x.eventDefinition, x.grade_label,
      x.denominator_turning_points, x.matched ?? '', x.matchedRate?.pointPct ?? '', x.matchedRate?.lowPct ?? '', x.matchedRate?.highPct ?? '',
      '', x.missEvaluation, x.eventsInWindowA, x.falseAlarms, x.denominator_false_alarm_months,
      x.falseAlarmRate?.pointPct ?? '', x.falseAlarmRate?.lowPct ?? '', x.falseAlarmRate?.highPct ?? '',
      '2020년 제외 · 공식 전환점 0건',
    ]));
  }
  for (const [id, x] of Object.entries(ev.windowB.models)) {
    lines.push(csvLine([
      'B(별도 검증 2000-2010 개정치)', id, x.eventDefinition, x.grade_label,
      x.denominator_turning_points, x.matched, x.matchedRate?.pointPct ?? '', x.matchedRate?.lowPct ?? '', x.matchedRate?.highPct ?? '',
      x.missed, '', x.eventsTotal, x.falseAlarms, x.denominator_false_alarm_months,
      x.falseAlarmRate?.pointPct ?? '', x.falseAlarmRate?.lowPct ?? '', x.falseAlarmRate?.highPct ?? '',
      x.missedLabels.map((l) => `${l.month}(${l.type})`).join('; '),
    ]));
  }
  return `${lines.join('\n')}\n`;
}

/* ================================================================== *
 * 한국 과제 2 — 복원 20개월 동일 발표 컷오프 KR-D1 vs 동행지수 단독
 * ================================================================== */

const level3mPct = (a, b) => (a > 0 && b > 0 ? 100 * Math.log(b / a) : null);

export function buildKrComparison() {
  const emp = readJson('data/r36-p0-3-kr-employment-sources.json');
  const probe = readJson('data/roadmap-90-kr-vintage-probe.json');
  const coinc = readJson('data/r36-p0-3-kr-coincident-index.json');
  if (JSON.stringify(emp.surveyMonths) !== JSON.stringify(SURVEY_KR)) throw new Error('조사월 목록이 사전 등록과 다르다');

  /* 1) 최초 발표값·발표일 */
  const pv = {};
  for (const sid of ['KR-B1p', 'KR-B1b']) {
    pv[sid] = {};
    for (const m of SURVEY_KR) {
      const cell = probe.cells[sid][m]['Partial Vintage'];
      if (!cell || cell.value == null) throw new Error(`${sid} ${m} Partial Vintage 없음`);
      pv[sid][m] = { value: cell.value, published: cell.firstRelease?.published, baseYear: probe.cells[sid][m].baseYear };
    }
  }
  pv['KR-B2'] = {};
  for (const m of SURVEY_KR) {
    const e = emp.employment[m];
    if (!e || !e.restored || e.saThousand == null) throw new Error(`KR-B2 ${m} 복원값 없음`);
    pv['KR-B2'][m] = { value: e.saThousand, published: e.published, baseYear: null };
  }
  const surveyIdx = new Map(SURVEY_KR.map((m, i) => [m, i]));

  /* 공통 컷오프 C_M = 세 최초 발표일의 최댓값. 결정월 D = M+1 */
  const cutoffs = SURVEY_KR.map((m) => {
    const dates = { 'KR-B1p': pv['KR-B1p'][m].published, 'KR-B1b': pv['KR-B1b'][m].published, 'KR-B2': pv['KR-B2'][m].published };
    const c = Object.values(dates).sort().at(-1);
    const d = monthKeyOf(monthIndex(m) + 1);
    return { surveyMonth: m, decisionMonth: d, cutoffDate: c, releaseDates: dates };
  });

  /* 2) KR-D1 세 블록: 혼합 이력(2013-01~2020-08)에 롤링 Z */
  const histMonths = monthList(KR_HISTORY_START, KR_HISTORY_END);
  const krRev = {};
  for (const sid of ['KR-B1p', 'KR-B1b', 'KR-B2']) {
    const d = readJson(KR3_FILES[sid]);
    krRev[sid] = { values: new Map(Object.entries(d.values).map(([k, v]) => [k, Number(v)])), unit: d.unit, sourceFile: KR3_FILES[sid], sourceHash: sha256File(KR3_FILES[sid]) };
  }
  /* 최초 발표값으로 level3m 이 계산되는 14개월: M 과 M−3 이 같은 복원 블록(0..9 / 10..19) 안 */
  const pvComputed = new Set();
  for (const m of SURVEY_KR) {
    const i = surveyIdx.get(m);
    const m3 = monthKeyOf(monthIndex(m) - 3);
    const i3 = surveyIdx.get(m3);
    if (i3 != null && Math.floor(i / 10) === Math.floor(i3 / 10)) pvComputed.add(m);
  }

  const blockRaw = {};
  const blockZ = {};
  for (const sid of ['KR-B1p', 'KR-B1b', 'KR-B2']) {
    const raw = histMonths.map((t) => {
      const m3 = monthKeyOf(monthIndex(t) - 3);
      if (pvComputed.has(t) && pv[sid][t] && pv[sid][m3]) {
        return level3mPct(pv[sid][m3].value, pv[sid][t].value);
      }
      const a = krRev[sid].values.get(m3);
      const b = krRev[sid].values.get(t);
      return a != null && b != null ? level3mPct(a, b) : null;
    });
    blockRaw[sid] = raw;
    blockZ[sid] = rollingZ(raw); // 엔진 기본 window=120, min=60, clip=3
  }

  /* 3) 동행지수 단독: z-level = rollingZ(수준) */
  const coincMap = new Map(coinc.rows.map((r) => [r.month, Number(r.value)]));
  const coincHist = histMonths.map((t) => (coincMap.has(t) && Number.isFinite(coincMap.get(t)) ? coincMap.get(t) : null));
  const coincZHist = rollingZ(coincHist);
  const histIdx = new Map(histMonths.map((m, i) => [m, i]));

  /* 4) 20 결정월 평가값 (조사월 M 의 값 -> 결정월 D) */
  const rows = cutoffs.map((c) => {
    const M = c.surveyMonth;
    const hi = histIdx.get(M);
    const kr = { z: {}, g: null, status: 'uncomputed', uncomputedReason: null };
    for (const sid of ['KR-B1p', 'KR-B1b', 'KR-B2']) kr.z[sid] = blockZ[sid][hi] ?? null;
    if (!pvComputed.has(M)) {
      kr.uncomputedReason = 'PV_M3_NOT_RESTORED';
    } else if (Object.values(kr.z).some((z) => z == null)) {
      kr.uncomputedReason = 'ROLLING_Z_WARMUP';
    } else {
      kr.g = roundN(0.4 * kr.z['KR-B1p'] + 0.3 * kr.z['KR-B1b'] + 0.3 * kr.z['KR-B2'], 3);
      kr.status = 'computed';
    }
    const cz = coincZHist[hi] ?? null;
    const co = { z: cz, g: cz == null ? null : roundN(cz, 3), status: cz == null ? 'uncomputed' : 'computed', uncomputedReason: cz == null ? 'ROLLING_Z_WARMUP' : null };
    return {
      decisionMonth: c.decisionMonth,
      surveyMonth: M,
      cutoffDate: c.cutoffDate,
      releaseDates: c.releaseDates,
      pvValues: { 'KR-B1p': pv['KR-B1p'][M].value, 'KR-B1b': pv['KR-B1b'][M].value, 'KR-B2': pv['KR-B2'][M].value },
      krD1: kr,
      coincident: co,
    };
  });

  /* 5) 방향·사건 — 20행 시계열(비연속 간격은 eventsFromDirection 이 끊는다) */
  function signals(gKey) {
    const simple = rows.map((r) => ({ m: r.decisionMonth, g: r[gKey].g }));
    const sides = directionSeries(simple);
    const evA1 = eventsFromDirection(simple, { minRunMonths: 1 });
    const evA2 = eventsFromDirection(simple, { minRunMonths: 2 });
    return { sides, evA1, evA2 };
  }
  const sigKr = signals('krD1');
  const sigCo = signals('coincident');
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    for (const [key, sig] of [['krD1', sigKr], ['coincident', sigCo]]) {
      r[key].direction = sig.sides[i] ?? null;
      r[key].a1Event = sig.evA1.find((e) => e.decisionMonth === r.decisionMonth) ?? null;
      r[key].a2Event = sig.evA2.find((e) => e.decisionMonth === r.decisionMonth) ?? null;
    }
  }

  /* 6) 계산 가능/분모 */
  const count = (key) => {
    const computed = rows.filter((r) => r[key].status === 'computed').length;
    const reasons = {};
    for (const r of rows) if (r[key].status !== 'computed') reasons[r[key].uncomputedReason] = (reasons[r[key].uncomputedReason] || 0) + 1;
    return { numerator: computed, denominator: 20, pct: roundN((computed / 20) * 100, 3), ci95: cpBlock(computed, 20), uncomputed: 20 - computed, uncomputedReasons: reasons };
  };
  const computability = {
    denominator: 20,
    krD1: { ...count('krD1'), computedMonths: rows.filter((r) => r.krD1.status === 'computed').map((r) => r.surveyMonth), label: '[실측-당시값](14개월 최초 발표값 변환)+[참고-개정치](롤링 Z 워밍업 이력 K-Rev)' },
    coincident: { ...count('coincident'), computedMonths: rows.filter((r) => r.coincident.status === 'computed').map((r) => r.surveyMonth), label: '[참고-개정치]' },
  };
  const common = rows.filter((r) => r.krD1.status === 'computed' && r.coincident.status === 'computed');
  computability.commonComputed = { numerator: common.length, denominator: 20, pct: roundN((common.length / 20) * 100, 3), ci95: cpBlock(common.length, 20), months: common.map((r) => r.surveyMonth) };

  /* 7) 방향 일치율(공통 계산 가능 달) */
  const sameDir = common.filter((r) => r.krD1.direction && r.coincident.direction && r.krD1.direction === r.coincident.direction).length;
  const sameSign = common.filter((r) => r.krD1.g != null && r.coincident.g != null && Math.sign(r.krD1.g) === Math.sign(r.coincident.g)).length;
  const directionAgreement = {
    definition: '공통 계산 가능 달에서 directionSeries 방향이 같은 달 / 공통 계산 가능 달',
    numerator: sameDir, denominator: common.length, pct: common.length ? roundN((sameDir / common.length) * 100, 3) : null,
    ci95: cpBlock(sameDir, common.length),
    signAgreement: { numerator: sameSign, denominator: common.length, pct: common.length ? roundN((sameSign / common.length) * 100, 3) : null, ci95: cpBlock(sameSign, common.length) },
    months: common.map((r) => r.surveyMonth),
  };

  /* 8) 공식 기준순환일 평가 — 정답 분리 */
  const officialLabels = [
    { month: '2017-09', type: 'peak', dir: 'down', status: 'provisional', grade_label: '[잠정치]' },
    { month: '2020-05', type: 'trough', dir: 'up', status: 'provisional', grade_label: '[잠정치]' },
  ];
  const startIndex = monthIndexOf(rows[0].decisionMonth);
  function officialEvaluate(sigKey) {
    const evA2 = sigKey === 'krD1' ? sigKr.evA2 : sigCo.evA2;
    const evA1 = sigKey === 'krD1' ? sigKr.evA1 : sigCo.evA1;
    const detail = [];
    for (const lab of officialLabels) {
      const li = monthIndexOf(lab.month);
      const nearbyComputed = rows.filter((r) => r[sigKey].status === 'computed' && Math.abs(monthIndexOf(r.decisionMonth) - li) <= 3).length;
      const evs2 = evA2.map((e) => ({ ...e, index: monthIndexOf(e.decisionMonth) - startIndex }));
      const evs1 = evA1.map((e) => ({ ...e, index: monthIndexOf(e.decisionMonth) - startIndex }));
      const used = new Set();
      let best = null;
      for (const e of evs2) {
        if (e.dir !== lab.dir) continue;
        const d = monthIndexOf(e.decisionMonth) - li;
        if (Math.abs(d) > 3) continue;
        if (!best || Math.abs(d) < Math.abs(best.d)) best = { e, d };
      }
      let bestA1 = null;
      for (const e of evs1) {
        if (e.dir !== lab.dir) continue;
        const d = monthIndexOf(e.decisionMonth) - li;
        if (Math.abs(d) > 3) continue;
        if (!bestA1 || Math.abs(d) < Math.abs(bestA1.d)) bestA1 = { e, d };
      }
      const status = nearbyComputed === 0 ? '미계산(평가 불가)' : (best ? '적중' : '미탐');
      detail.push({
        label: lab,
        nearbyComputedDecisionMonths: nearbyComputed,
        status,
        matchedA2: Boolean(best),
        matchedA2Month: best?.e.decisionMonth ?? null,
        matchedA2DiffMonths: best?.d ?? null,
        matchedA1: Boolean(bestA1),
        matchedA1Month: bestA1?.e.decisionMonth ?? null,
        matchedA1DiffMonths: bestA1?.d ?? null,
      });
    }
    const matched = detail.filter((d) => d.matchedA2).length;
    const uncomputed = detail.filter((d) => d.status === '미계산(평가 불가)').length;
    return {
      denominator_labels: 2, matched, missed: detail.filter((d) => d.status === '미탐').length, uncomputed,
      matchedRate: cpBlock(matched, 2), detail,
    };
  }
  const officialEvaluation = {
    truthSource: '국가데이터처 공식 기준순환일(2017-09 정점 · 2020-05 저점, 둘 다 [잠정치])',
    coincidentIsNotTruth: '동행지수는 비교군일 뿐 정답이 아니다. 적중 판정은 공식 기준순환일로만 한다.',
    matchWindowMonths: 3,
    basis: 'decision_month (결정월 D=M+1) · A2 사건(방향 전환+2개월 확인) · ±3개월',
    denominator_labels: 2,
    krD1: officialEvaluate('krD1'),
    coincident: officialEvaluate('coincident'),
    coincidentOwnTurningReference: readJson('audit/v36/p0-3-kr-coincident-crosswalk.json').turningPointCompare.officialVsNearest,
  };

  /* 8-보조) 사후 참고(판정·주 표 미사용): 동행지수를 KR-D1 블록과 같은 level3m 변환으로 표준화한 민감도
   *  — 20행 조각이 아니라 같은 2013-01~2020-08 월 이력 전체에서 방향·사건을 뽑아 조각 부분만 읽는다. */
  const coincL3mRaw = transformRaw('level3m', coincHist);
  const coincL3mZ = rollingZ(coincL3mRaw);
  const sensFull = histMonths.map((m, i) => ({ m, g: coincL3mZ[i] == null ? null : roundN(coincL3mZ[i], 3) }));
  const sensFullIdx = new Map(sensFull.map((x, i) => [x.m, i]));
  const sensSidesFull = directionSeries(sensFull);
  const sensA2Full = eventsFromDirection(sensFull, { minRunMonths: 2 });
  const sensA1Full = eventsFromDirection(sensFull, { minRunMonths: 1 });
  /* 평가 행(결정월 D=M+1)에서 조사월 M 의 값을 읽는다 — 사건 월도 같은 규칙으로 2013-01..2020-09 전체에서 찾는다 */
  const sensEvA2 = sensA2Full.map((e) => ({ month: monthKeyOf(monthIndex(e.decisionMonth) + 1), surveyMonth: e.decisionMonth, dir: e.dir, signalSurveyMonth: e.signalMonth }));
  const sensEvA1 = sensA1Full.map((e) => ({ month: monthKeyOf(monthIndex(e.decisionMonth) + 1), surveyMonth: e.decisionMonth, dir: e.dir, signalSurveyMonth: e.signalMonth }));
  const sensRows = rows.map((r) => {
    const hi2 = sensFullIdx.get(r.surveyMonth);
    return {
      decisionMonth: r.decisionMonth, surveyMonth: r.surveyMonth,
      g: hi2 != null ? sensFull[hi2].g : null,
      direction: hi2 != null ? sensSidesFull[hi2] ?? null : null,
    };
  });
  const sensEval = officialLabels.map((lab) => {
    const li = monthIndexOf(lab.month);
    const computedNear = sensRows.filter((x) => x.g != null && Math.abs(monthIndexOf(x.decisionMonth) - li) <= 3).length;
    const pick = (evs) => evs.filter((e) => e.dir === lab.dir && Math.abs(monthIndexOf(e.month) - li) <= 3)
      .map((e) => ({ month: e.month, signalSurveyMonth: e.signalSurveyMonth ?? e.signalMonth, diffMonths: monthIndexOf(e.month) - li }))
      .sort((a, b) => Math.abs(a.diffMonths) - Math.abs(b.diffMonths))[0] ?? null;
    return { label: lab.month, type: lab.type, status: computedNear === 0 ? '미계산(평가 불가)' : (pick(sensEvA2) ? '적중' : '미탐'), nearbyComputedDecisionMonths: computedNear, matchedA2: pick(sensEvA2), matchedA1: pick(sensEvA1) };
  });
  const supplementarySensitivity = {
    status: '사후 참고 — 사전 등록 비교군 정의(z-level)는 그대로이며 이 민감도는 주 표·판정에 쓰지 않는다.',
    definition: '동행지수순환변동치를 KR-D1 블록과 같은 level3m 변환으로 표준화(rollingZ window=120, min=60, clip=3)한 단독 기준 · 2013-01~2020-08 전체 월 이력에서 방향·사건 산출 후 조각 부분만 읽음',
    rows: sensRows,
    eventsA1: sensEvA1.filter((e) => e.month >= '2019-12' && e.month <= '2020-09'),
    eventsA2: sensEvA2.filter((e) => e.month >= '2019-12' && e.month <= '2020-09'),
    officialEvaluation: sensEval,
    matchedA2Count: sensEval.filter((x) => x.status === '적중').length,
    matchedA1Count: sensEval.filter((x) => x.matchedA1).length,
  };

  /* 9) 소표본 해석 금지 + 라벨 */
  return {
    schema: 'audit-v37-kr-d1-vs-coincident/v1',
    deterministic: true,
    preregistration: PREREG,
    grade_labels: LABELS_5,
    window: {
      surveyMonths: SURVEY_KR, fromSurvey: SURVEY_KR[0], toSurvey: SURVEY_KR[SURVEY_KR.length - 1],
      decisionMonths: rows.map((r) => r.decisionMonth),
      fromDecision: rows[0].decisionMonth, toDecision: rows[rows.length - 1].decisionMonth,
      rows: 20,
    },
    definitions: {
      commonCutoff: 'C_M = 조사월 M 의 KR-B1p·KR-B1b·KR-B2 최초 발표일 중 가장 늦은 날(산업활동동향 게시일). 이 날 세 최초 발표값이 모두 공개.',
      decisionMonth: 'D = M+1 (M 데이터가 모두 공표된 달력 월). 기존 3단계 decision_month 관례.',
      krD1: 'G = 0.40·Z_B1p + 0.30·Z_B1b + 0.30·Z_B2, Z = rollingZ(level3m raw; window=120, min=60, clip=3). 최초 발표값으로 level3m 이 계산되는 14개월은 PV, 그 밖의 이력(워밍업)은 K-Rev 로 채운 혼합 이력. 평가할 조사월 중 M−3 미복원 6개월은 미계산(PV_M3_NOT_RESTORED).',
      coincident: '동행지수순환변동치(ECOS 901Y067/I16D, [참고-개정치]) 단독 · z-level = rollingZ(수준; 같은 window=120, min=60, clip=3). 발표일 원천이 없어 같은 공통 컷오프 C_M 에서 조사월 M 값이 읽힌다고 둠(동일 관측월 정렬 가정).',
      signal: 'directionSeries(문턱 ±0.15 히스테리시스) · 주 사건 A2 = eventsFromDirection(minRunMonths=2) · A1 참고 병기. 1개월 간격이 아닌 구간(2018-01→2019-12)은 연속으로 세지 않음.',
      denominator: '분모는 20 결정월 고정. 계산하지 못한 달도 분모에서 빼지 않고 미계산 사유와 함께 표기.',
    },
    rows,
    computability,
    directionAgreement,
    officialEvaluation,
    supplementarySensitivity,
    caveats: [
      '20개월 조각 중 KR-D1 은 7개월만 계산 가능(워밍업 60개월 미달 7 + M−3 미복원 6) — 소표본이라 우열·점수 결론 없음.',
      '동행지수는 최신 개정치([참고-개정치])이며 발표 시점 값이 아니다. 발표일 원천이 없어 같은 컷오프 가정으로 정렬했다.',
      '공식 기준순환일 2건은 모두 [잠정치]이며, 2017-09 정점은 양 모형 모두 계산 가능한 달이 없어 미계산(평가 불가)으로 남긴다.',
      '90점·인증·승격·실전 비중·O0 변경 없음.',
    ],
  };
}

export function csvKr(krOut) {
  const header = [
    'decision_month', 'survey_month', 'cutoff_date',
    'release_B1p', 'release_B1b', 'release_B2',
    'pv_B1p', 'pv_B1b', 'pv_B2',
    'krD1_status', 'krD1_uncomputed_reason', 'krD1_z_B1p', 'krD1_z_B1b', 'krD1_z_B2', 'krD1_g', 'krD1_direction',
    'krD1_a1_event', 'krD1_a2_event', 'krD1_a2_signal',
    'coincident_status', 'coincident_z', 'coincident_g', 'coincident_direction',
    'coincident_a1_event', 'coincident_a2_event', 'coincident_a2_signal',
  ];
  const lines = [header.join(',')];
  for (const r of krOut.rows) {
    lines.push(csvLine([
      r.decisionMonth, r.surveyMonth, r.cutoffDate,
      r.releaseDates['KR-B1p'], r.releaseDates['KR-B1b'], r.releaseDates['KR-B2'],
      r.pvValues['KR-B1p'], r.pvValues['KR-B1b'], r.pvValues['KR-B2'],
      r.krD1.status, r.krD1.uncomputedReason ?? '',
      r.krD1.z['KR-B1p'] ?? '', r.krD1.z['KR-B1b'] ?? '', r.krD1.z['KR-B2'] ?? '', r.krD1.g ?? '', r.krD1.direction ?? '',
      r.krD1.a1Event ? `${r.krD1.a1Event.dir}(${r.krD1.a1Event.signalMonth})` : '',
      r.krD1.a2Event ? `${r.krD1.a2Event.dir}(${r.krD1.a2Event.signalMonth})` : '',
      r.krD1.a2Event?.signalMonth ?? '',
      r.coincident.status, r.coincident.z ?? '', r.coincident.g ?? '', r.coincident.direction ?? '',
      r.coincident.a1Event ? `${r.coincident.a1Event.dir}(${r.coincident.a1Event.signalMonth})` : '',
      r.coincident.a2Event ? `${r.coincident.a2Event.dir}(${r.coincident.a2Event.signalMonth})` : '',
      r.coincident.a2Event?.signalMonth ?? '',
    ]));
  }
  return `${lines.join('\n')}\n`;
}

/* ================================================================== *
 * 실행·쓰기
 * ================================================================== */

export function runAll({ write = true } = {}) {
  /* 미국 */
  const ext = buildExtendedData();
  const payload = runAsPublishedExtended(ext);
  const ews1Rows = runEws1AsPublished(payload);
  const us = buildUs2020({ payload, ews1Rows });
  const windowB = runRevisedModelsWindowB([...US_MODELS.map((id) => readJson('data/roadmap-90-step2-candidates.json').models[id]), ews1Model()]);
  const ews1Eval = evaluateEws1({ payload, ews1Rows, windowB });
  const krOut = buildKrComparison();

  const timelineOut = {
    schema: 'audit-v37-us-2020-timeline/v1',
    deterministic: true,
    preregistration: PREREG,
    grade_labels: LABELS_5,
    window: TIMELINE,
    models: [...US_MODELS, EWS1],
    note: '경기 원신호(raw) = 모형의 경기 성장 합성 Z g 와 directionSeries 방향(A2 확인 전). A2 확인일 = eventsFromDirection(minRunMonths=2) decisionMonth. US-EWS1 열은 원인 분석 참고(합격 판정 미사용).',
    officialTurningPoints: [
      { month: '2020-02', type: 'peak', dir: 'down', status: 'confirmed' },
      { month: '2020-04', type: 'trough', dir: 'up', status: 'confirmed' },
    ],
    rows: us.timeline.rows,
  };
  const causeOut = {
    schema: 'audit-v37-us-2020-cause-split/v1',
    deterministic: true,
    preregistration: PREREG,
    grade_labels: LABELS_5,
    window: TIMELINE,
    definitions: {
      rawFlipMonth: '발표 시차 반사실(used=null) A1 방향 전환 중 라벨에 가장 가까운 같은 방향 전환 달 — 신호 자체',
      a1Month: 'as-published A1 방향 전환(as-published, A2 미적용) — 발표 시차까지 반영',
      a2Month: 'as-published A2 확인일(방향+2개월)',
      cause1: '① 신호 자체 없음/때늦음 — rawFlipMonth null 또는 |d_raw| > 3',
      cause2: '② 발표 시차 — |d_raw| ≤ 3 인데 |d_a1| > 3. lag = a1Month − rawFlipMonth',
      cause3: '③ A2 2개월 확인 — |d_a1| ≤ 3 인데 |d_a2| > 3. a2Delay = a2Month − a1Month',
      primaryCause: '1→2→3 순서에서 처음 창(±3)을 벗어나게 한 원인. 뒤 단계도 기여하면 contributingCauses 에 적는다.',
    },
    turningPoints: us.causeSplit.turningPoints,
    cases: us.causeSplit.cases,
    supplementary: {
      note: '엔진 confirmedSeason(확정 국면)은 strong 조건(경기·물가 문턱 동시 초과 등)까지 요구하므로 3원인에 합산하지 않고 각 case.confirmedSeasonNearby 에 보조로 남긴다.',
    },
  };

  const files = {};
  if (write) {
    fs.mkdirSync(AUDIT, { recursive: true });
    const writeText = (rel, text) => {
      const abs = path.join(ROOT, rel);
      fs.writeFileSync(abs, text);
      files[rel] = { bytes: Buffer.byteLength(text), sha256: sha256Buf(Buffer.from(text)) };
    };
    const j = (o) => `${JSON.stringify(o, null, 1)}\n`;
    writeText('audit/v37/us-2020-timeline.json', j(timelineOut));
    writeText('audit/v37/us-2020-timeline.csv', csvTimeline(us.timeline));
    writeText('audit/v37/us-2020-cause-split.json', j(causeOut));
    writeText('audit/v37/us-2020-cause-split.csv', csvCauseSplit(us.causeSplit));
    writeText('audit/v37/us-ews1-evaluation.json', j(ews1Eval));
    writeText('audit/v37/us-ews1-evaluation.csv', csvEws1Evaluation(ews1Eval));
    writeText('audit/v37/kr-d1-vs-coincident.json', j(krOut));
    writeText('audit/v37/kr-d1-vs-coincident.csv', csvKr(krOut));
  }
  return { timelineOut, causeOut, ews1Eval, krOut, files };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const printOnly = process.argv.includes('--print');
  const r = runAll({ write: !printOnly });
  console.log('v37 두 장의 표 산출 완료' + (printOnly ? ' (--print: 파일 쓰기 없음)' : ''));
  console.log('  US 타임라인 행:', r.timelineOut.rows.length, '· 3원인 case:', r.causeOut.cases.length);
  console.log('  US-EWS1 창A:', Object.entries(r.ews1Eval.windowA.models).map(([k, v]) => `${k} FA ${v.falseAlarms}/${v.denominator_false_alarm_months}`).join(' | '));
  console.log('  US-EWS1 창B:', Object.entries(r.ews1Eval.windowB.models).map(([k, v]) => `${k} ${v.matched}/${v.denominator_turning_points} FA${v.falseAlarms}`).join(' | '));
  console.log('  US-EWS1 판정:', JSON.stringify(r.ews1Eval.windowB.passRule));
  console.log('  KR 계산 가능:', JSON.stringify({ krD1: r.krOut.computability.krD1.numerator, coincident: r.krOut.computability.coincident.numerator, common: r.krOut.computability.commonComputed.numerator }));
  console.log('  KR 공식 평가:', JSON.stringify({ krD1: r.krOut.officialEvaluation.krD1.matched, coincident: r.krOut.officialEvaluation.coincident.matched }));
  if (r.files && Object.keys(r.files).length) console.log('  files:', Object.keys(r.files).join(', '));
}
