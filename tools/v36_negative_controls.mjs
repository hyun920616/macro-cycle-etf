#!/usr/bin/env node
/**
 * 라벨 주의(2026-12-31): 이 감사는 2026-12-30 발표 전 사전등록 당시의 잠정 라벨(2017-09 정점·2020-05 저점) 기준으로 동결했다. 최신 라벨은 data/cycle-labels.json v1.1.0 / docs/kr-reference-date-2026-12-30-recalc.md.
 * tools/v36_negative_controls.mjs — 42R P0-1(②) 플라시보 음성대조(자기상관 보존 블록 치환)
 *
 * 무엇을 하나
 *  - 거시 시계열 값 배열을 **비겹침 블록 치환**(기본 블록 12개월)으로 섞어 시드 고정 플라시보 시계열 N회(기본 30회)를
 *    만든다. 블록 안 순서를 그대로 두므로 짧은 시차의 자기상관이 보존되고, 값의 다중집합도 원본과 정확히 같다.
 *    관측월 키·공표일·선택 원장(어느 관측월이 그 판단일에 보였는지)은 원본 그대로 둔다 — 바뀌는 것은 값뿐이다.
 *  - 같은 엔진(runModel → engine/cycle.js classifySides·confirmSeasons)에 넣어 '확정 국면 전환 신호'(season 이
 *    직전 달과 달라진 달)와 공식 전환점 ±3개월 밖의 '위양성'을 센다.
 *  - 실제 신호와 플라시보 분포를 비교: 평균·중앙값·분위·실측 대비 차이·경험적 p 값.
 *  - 집계 전 원자료(치환별·모형별 월별 신호 행)를 그대로 파일에 넣는다.
 *
 * 트랙
 *  - asPublished: ALFRED 최초 발표값 6계열 · 모형 US-V31·US-BASE·US-C1·US-C2 · 라벨 [실측-당시값] 대 [합성-스트레스]
 *  - kRev: 스냅숏 2026-12 현재 개정치(계약 게이트) · 모형 KR-BASE·KR-C1 · 라벨 [참고-개정치] 대 [합성-스트레스]
 *
 * 금지·한계(정직하게 기록)
 *  - 퍼센트 단독 표기 금지: 모든 비율은 분자/분모 + Clopper-Pearson 95% CI 를 함께 낸다.
 *  - 한 플라시보 안의 월들은 독립이 아니다 → 합동(pooled) CI 는 참고용(설명에 명시).
 *  - 시각·Math.random 없음 → 같은 입력이면 같은 바이트.
 *
 * 사용
 *   node tools/v36_negative_controls.mjs            # audit/v36/negative-controls.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as replay from './roadmap90_vintage_replay.mjs';
import { monthList, monthIndex } from './lib/step2-blocks.mjs';
import { buildCutoffs } from './lib/step2-harness.mjs';
import {
  loadCommonInputs, loadAsPublishedInputs, asPublishedPolicies, asPublishedLedger, usedFromAsPublishedLedger,
  runUsModels, loadGateInputs, gateSelect, runGateModels,
} from './v36_leakage_audit.mjs';
import { seedOf, mulberry32, blockPermute, lag1Autocorr, rateBlock, round, stableHash, sha256Hex, stableStringify } from './lib/audit-v36.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
export const OUT_REL = 'audit/v36/negative-controls.json';
export const WINDOW = { start: '2016-12', end: '2026-11', months: 120 };
export const DEFAULT_DESIGN = { blockLength: 12, permutations: 30, seedBase: 'audit-v36-negctl-2026-12-18', sensitivity: [{ blockLength: 6, permutations: 10 }, { blockLength: 24, permutations: 10 }] };

/* ------------------------------------------------------------------ *
 * 공식 전환점 라벨
 * ------------------------------------------------------------------ */

export function officialTurningPoints(labels) {
  const out = { US: [], KR: [] };
  for (const tp of labels.us?.turningPoints ?? []) {
    if (tp.peak) out.US.push({ month: tp.peak, type: 'peak', status: 'confirmed' });
    if (tp.trough) out.US.push({ month: tp.trough, type: 'trough', status: 'confirmed' });
  }
  for (const c of labels.kr?.cycles ?? []) {
    for (const key of ['peak', 'trough', 'troughEnd']) {
      if (c[key]) out.KR.push({ month: c[key], type: key === 'troughEnd' ? 'trough' : key, status: c.status?.[key] ?? 'unknown' });
    }
  }
  const inWindow = (evs) => evs.filter((e) => monthIndex(e.month) >= monthIndex(WINDOW.start) && monthIndex(e.month) <= monthIndex(WINDOW.end));
  return { US: inWindow(out.US), KR: inWindow(out.KR) };
}

/* ------------------------------------------------------------------ *
 * 신호 지표 — 확정 국면 전환 신호 + 위양성
 * ------------------------------------------------------------------ */

export function computeSignalMetrics(rows, turningPoints, { matchWindowMonths = 3 } = {}) {
  const months = rows.length;
  let prevSeason = rows.length ? rows[0].season ?? null : null;
  let directionSignalMonths = 0;
  const signals = [];
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    if (r.g != null && r.i != null) directionSignalMonths += 1;
    if (i > 0 && r.season != null && r.season !== prevSeason) {
      signals.push({ month: r.m, season: r.season, from: prevSeason });
    }
    if (r.season != null) prevSeason = r.season;
  }
  const hits = [];
  const falseAlarms = [];
  for (const s of signals) {
    const si = monthIndex(s.month);
    const near = turningPoints.find((tp) => Math.abs(monthIndex(tp.month) - si) <= matchWindowMonths);
    if (near) hits.push({ ...s, matchedTurningPoint: near.month, type: near.type });
    else falseAlarms.push(s);
  }
  return {
    months,
    directionSignalMonths,
    directionSignalRate: rateBlock(directionSignalMonths, months),
    regimeSignals: signals.length,
    signalMonths: signals.map((s) => s.month),
    signalRate: rateBlock(signals.length, months),
    hitsWithinMatchWindow: hits.length,
    falseAlarms: falseAlarms.length,
    falseAlarmShare: rateBlock(falseAlarms.length, signals.length),
    falseAlarmsPerYear: round((falseAlarms.length / months) * 12, 4),
    matchedTurningPoints: [...new Set(hits.map((h) => h.matchedTurningPoint))],
    falseAlarmMonths: falseAlarms.map((s) => s.month),
  };
}

/* ------------------------------------------------------------------ *
 * 플라시보 시계열 생성 — 관측월 키·공표일은 그대로, 값만 블록 치환
 * ------------------------------------------------------------------ */

export function permuteSeriesValues(valuesMap, blockLength, rng) {
  const keys = [...valuesMap.keys()].sort();
  const vals = keys.map((k) => valuesMap.get(k));
  const { permuted, order } = blockPermute(vals, blockLength, rng);
  const out = new Map();
  keys.forEach((k, i) => out.set(k, permuted[i]));
  return { values: out, blockOrder: order, original: vals, permuted };
}

function summarizeNumeric(xs) {
  const v = xs.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return { n: 0, mean: null, median: null, sd: null, min: null, max: null, p05: null, p95: null };
  const mean = v.reduce((s, x) => s + x, 0) / v.length;
  const sd = Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, v.length - 1));
  const q = (p) => v[Math.min(v.length - 1, Math.max(0, Math.floor((v.length - 1) * p)))];
  return { n: v.length, mean: round(mean, 6), median: round(q(0.5), 6), sd: round(sd, 6), min: round(v[0], 6), max: round(v[v.length - 1], 6), p05: round(q(0.05), 6), p95: round(q(0.95), 6) };
}

function compactRows(rows) {
  return {
    m: rows.map((r) => r.m),
    g: rows.map((r) => (r.g == null ? null : r.g)),
    i: rows.map((r) => (r.i == null ? null : r.i)),
    rawSeason: rows.map((r) => r.rawSeason ?? null),
    season: rows.map((r) => r.season ?? null),
    status: rows.map((r) => r.status ?? null),
  };
}

/* ------------------------------------------------------------------ *
 * 한 트랙 실행
 * ------------------------------------------------------------------ */

function runPlaceboTrack({ trackId, runLabel, seriesIds, monthly, releases, baseValuesForUsed, usedBuilder, runFn, turningPoints, design, seedsLog }) {
  const labelsList = [];
  const raw = [];
  for (let p = 1; p <= design.permutations; p += 1) {
    const permMonthly = new Map();
    const seeds = {};
    for (const id of seriesIds) {
      const seedStr = `${design.seedBase}|${trackId}|B${design.blockLength}|P${p}|${id}`;
      seeds[id] = seedStr;
      const rng = mulberry32(seedOf(seedStr));
      permMonthly.set(id, permuteSeriesValues(monthly.get(id), design.blockLength, rng).values);
    }
    seedsLog.push({ track: trackId, permutation: p, blockLength: design.blockLength, seeds });
    const used = usedBuilder(permMonthly);
    const res = runFn(permMonthly, used);
    for (const [modelId, r] of Object.entries(res)) {
      const metrics = computeSignalMetrics(r.rows, turningPoints);
      labelsList.push({ permutation: p, model: modelId, metrics });
      raw.push({ permutation: p, seed: seeds, model: modelId, rows: compactRows(r.rows), transitions: metrics.signalMonths });
    }
  }
  const modelIds = [...new Set(labelsList.map((x) => x.model))];
  const models = {};
  for (const modelId of modelIds) {
    const perms = labelsList.filter((x) => x.model === modelId);
    const signalsArr = perms.map((x) => x.metrics.regimeSignals);
    const ratePts = perms.map((x) => x.metrics.signalRate.point);
    const falseArr = perms.map((x) => x.metrics.falseAlarms);
    const falseSharePts = perms.map((x) => x.metrics.falseAlarmShare.point);
    const pooledSignals = signalsArr.reduce((s, x) => s + x, 0);
    const pooledMonths = perms.length * perms[0].metrics.months;
    models[modelId] = {
      permutations: perms.length,
      signalsPerPermutation: summarizeNumeric(signalsArr),
      signalRatePerPermutation: summarizeNumeric(ratePts),
      falseAlarmsPerPermutation: summarizeNumeric(falseArr),
      falseAlarmSharePerPermutation: summarizeNumeric(falseSharePts),
      pooled: {
        signals: pooledSignals,
        months: pooledMonths,
        rate: rateBlock(pooledSignals, pooledMonths),
        falseAlarms: falseArr.reduce((s, x) => s + x, 0),
        note: '한 플라시보 안의 월들은 독립이 아니다 — 합동 CI 는 참고용(설명 통계)이며 독립표본 CI 로 주장하지 않는다.',
      },
      distribution: { signals: signalsArr, falseAlarms: falseArr },
    };
  }
  return { trackId, runLabel, models, raw };
}

/* ------------------------------------------------------------------ *
 * 감사 본체
 * ------------------------------------------------------------------ */

export function runNegativeControls({ design = DEFAULT_DESIGN } = {}) {
  const common = loadCommonInputs(ROOT);
  const labels = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cycle-labels.json'), 'utf8'));
  const turningPoints = officialTurningPoints(labels);
  const win = common.winMonths;

  /* ---- as-published 트랙 ---- */
  const asPub = loadAsPublishedInputs();
  const policies = asPublishedPolicies(common, asPub.meta);
  const baseLedger = asPublishedLedger({ monthly: asPub.monthly, releases: asPub.releases, meta: asPub.meta, policies, cutoffs: common.cutoffs, months: win });
  const baseUsed = usedFromAsPublishedLedger(baseLedger, win);
  const baseUs = runUsModels({ common, monthly: asPub.monthly, used: baseUsed, evalMonths: win });
  const usApplyGate = Object.fromEntries(Object.entries(baseUs).map(([id, r]) => [id, r.concentrationRuleApplied]));
  const seriesIdsUs = Object.keys(replay.SERIES_FILES);

  const realUs = {};
  for (const [modelId, r] of Object.entries(baseUs)) realUs[modelId] = computeSignalMetrics(r.rows, turningPoints.US);

  const seedsLog = [];
  const usedBuilderUs = (permMonthly) => {
    const used = new Map();
    for (const id of seriesIdsUs) {
      const m = new Map();
      baseLedger.get(id).forEach((rec, i) => {
        m.set(win[i], rec.status === 'ok' ? { obsMonth: rec.observationMonth, value: permMonthly.get(id).get(rec.observationMonth), gapMonths: rec.gapMonths, carriedMonths: rec.carryMonths, firstAvailableAt: rec.releaseDate } : null);
      });
      used.set(id, m);
    }
    return used;
  };
  const usPlacebo = runPlaceboTrack({
    trackId: 'asPublished',
    runLabel: '[실측-당시값] 대 [합성-스트레스]',
    seriesIds: seriesIdsUs,
    monthly: asPub.monthly,
    releases: asPub.releases,
    baseValuesForUsed: null,
    usedBuilder: usedBuilderUs,
    runFn: (permMonthly, used) => runUsModels({ common, monthly: permMonthly, used, evalMonths: win, applyGateById: usApplyGate }),
    turningPoints: turningPoints.US,
    design,
    seedsLog,
  });

  /* ---- K-Rev 트랙 ---- */
  const gate = loadGateInputs(common);
  const baseGate = gateSelect({ common, gate, monthly: gate.monthly, relMaps: gate.relMaps, months: win });
  const baseGateModels = runGateModels({ common, gate, monthly: gate.monthly, used: baseGate.used, evalMonths: win });
  const gateApplyGate = Object.fromEntries(Object.entries(baseGateModels).map(([id, r]) => [id, r.concentrationRuleApplied]));
  const krModelsIds = gate.executed.filter((m) => m.country === 'KR').map((m) => m.id);
  const seriesIdsKr = [...new Set(gate.executed.filter((m) => m.country === 'KR').flatMap((m) => [
    ...(m.growth?.blocks ?? []).filter((b) => b.series).map((b) => b.series),
    ...(m.inflation?.blocks ?? []).filter((b) => b.series).map((b) => b.series),
  ]))];
  const realKr = {};
  for (const id of krModelsIds) realKr[id] = computeSignalMetrics(baseGateModels[id].rows, turningPoints.KR);
  const gateUsedMap = baseGate.used;
  const krPlacebo = (() => {
    const trackId = 'kRev';
    const labelsList = [];
    const raw = [];
    for (let p = 1; p <= design.permutations; p += 1) {
      const permMonthly = new Map(gate.monthly);
      const seeds = {};
      for (const id of seriesIdsKr) {
        const seedStr = `${design.seedBase}|${trackId}|B${design.blockLength}|P${p}|${id}`;
        seeds[id] = seedStr;
        const rng = mulberry32(seedOf(seedStr));
        permMonthly.set(id, permuteSeriesValues(gate.monthly.get(id), design.blockLength, rng).values);
      }
      seedsLog.push({ track: trackId, permutation: p, blockLength: design.blockLength, seeds });
      const used = new Map();
      for (const id of gate.seriesIds) {
        const per = new Map();
        for (const mk of win) {
          const u = gateUsedMap.get(id).get(mk);
          per.set(mk, u ? { ...u, value: id in seeds ? permMonthly.get(id).get(u.obsMonth) : u.value } : null);
        }
        used.set(id, per);
      }
      const res = runGateModels({ common, gate, monthly: permMonthly, used, evalMonths: win, applyGateById: gateApplyGate });
      for (const modelId of krModelsIds) {
        const metrics = computeSignalMetrics(res[modelId].rows, turningPoints.KR);
        labelsList.push({ permutation: p, model: modelId, metrics });
        raw.push({ permutation: p, seed: seeds, model: modelId, rows: compactRows(res[modelId].rows), transitions: metrics.signalMonths });
      }
    }
    const models = {};
    for (const modelId of krModelsIds) {
      const perms = labelsList.filter((x) => x.model === modelId);
      const signalsArr = perms.map((x) => x.metrics.regimeSignals);
      models[modelId] = {
        permutations: perms.length,
        signalsPerPermutation: summarizeNumeric(signalsArr),
        signalRatePerPermutation: summarizeNumeric(perms.map((x) => x.metrics.signalRate.point)),
        falseAlarmsPerPermutation: summarizeNumeric(perms.map((x) => x.metrics.falseAlarms)),
        falseAlarmSharePerPermutation: summarizeNumeric(perms.map((x) => x.metrics.falseAlarmShare.point)),
        pooled: {
          signals: signalsArr.reduce((s, x) => s + x, 0),
          months: perms.length * perms[0].metrics.months,
          rate: rateBlock(signalsArr.reduce((s, x) => s + x, 0), perms.length * perms[0].metrics.months),
          note: '합동 CI 참고용(월 비독립).',
        },
        distribution: { signals: signalsArr, falseAlarms: perms.map((x) => x.metrics.falseAlarms) },
      };
    }
    return { trackId, runLabel: '[참고-개정치] 대 [합성-스트레스]', models, raw };
  })();

  /* ---- 실제 vs 플라시보 비교 ---- */
  const compare = (real, placeboModels, nPerm) => {
    const out = {};
    for (const [modelId, realM] of Object.entries(real)) {
      const pm = placeboModels[modelId];
      const dist = pm.distribution.signals;
      const ge = dist.filter((x) => x >= realM.regimeSignals).length;
      const le = dist.filter((x) => x <= realM.regimeSignals).length;
      const meanP = dist.reduce((s, x) => s + x, 0) / dist.length;
      out[modelId] = {
        real: {
          regimeSignals: realM.regimeSignals,
          signalRate: realM.signalRate,
          falseAlarms: realM.falseAlarms,
          falseAlarmShare: realM.falseAlarmShare,
          hitsWithin3m: realM.hitsWithinMatchWindow,
          signalMonths: realM.signalMonths,
        },
        placebo: {
          permutations: nPerm,
          signalsMean: round(meanP, 4),
          signalsSummary: pm.signalsPerPermutation,
          signalRateMean: round(pm.signalRatePerPermutation.mean, 6),
          falseAlarmShareMean: round(pm.falseAlarmSharePerPermutation.mean, 6),
          pooled: pm.pooled,
        },
        difference: {
          realMinusPlaceboMeanSignals: round(realM.regimeSignals - meanP, 4),
          ratioRealToPlaceboMean: meanP > 0 ? round(realM.regimeSignals / meanP, 4) : null,
          empiricalP_placebo_ge_real: round((1 + ge) / (dist.length + 1), 4),
          empiricalP_placebo_le_real: round((1 + le) / (dist.length + 1), 4),
          note: '경험적 p = (1 + 해당 횟수)/(N+1). 양측 검정이 아니라 방향별(플라시보가 실제 이상/이하) 확률이다.',
        },
      };
    }
    return out;
  };

  /* ---- 자기상관 보존 점검 ---- */
  const autocorr = { asPublished: {}, kRev: {} };
  {
    const series = [];
    for (const id of seriesIdsUs) {
      const keys = [...asPub.monthly.get(id).keys()].sort();
      const orig = keys.map((k) => asPub.monthly.get(id).get(k));
      const origAc = lag1Autocorr(orig);
      const acs = [];
      let multisetOk = 0;
      for (let p = 1; p <= design.permutations; p += 1) {
        const rng = mulberry32(seedOf(`${design.seedBase}|asPublished|B${design.blockLength}|P${p}|${id}`));
        const perm = permuteSeriesValues(asPub.monthly.get(id), design.blockLength, rng);
        acs.push(lag1Autocorr(keys.map((k) => perm.values.get(k))));
        const a = stableStringify([...orig].sort((x, y) => x - y));
        const b = stableStringify([...keys.map((k) => perm.values.get(k))].sort((x, y) => x - y));
        if (a === b) multisetOk += 1;
      }
      series.push({ id, originalLag1: round(origAc, 6), placeboLag1Mean: round(acs.reduce((s, x) => s + (x ?? 0), 0) / acs.length, 6), placeboLag1Min: round(Math.min(...acs.filter((x) => x != null)), 6), placeboLag1Max: round(Math.max(...acs.filter((x) => x != null)), 6), multisetPreservedPermutations: multisetOk, permutations: design.permutations });
    }
    autocorr.asPublished = { blockLength: design.blockLength, series, note: '값 수준의 lag-1 자기상관(원본 vs 플라시보 평균). 블록 안 순서를 보존하므로 블록 길이 안의 단기 자기상관이 남는다.' };
  }

  /* ---- 블록 길이 민감도 ---- */
  const sensitivity = [];
  for (const s of design.sensitivity) {
    const d2 = { ...design, blockLength: s.blockLength, permutations: s.permutations };
    const seedsTmp = [];
    const usP = runPlaceboTrack({
      trackId: 'asPublished',
      runLabel: '[실측-당시값] 대 [합성-스트레스]',
      seriesIds: seriesIdsUs,
      monthly: asPub.monthly,
      releases: asPub.releases,
      baseValuesForUsed: null,
      usedBuilder: usedBuilderUs,
      runFn: (permMonthly, used) => runUsModels({ common, monthly: permMonthly, used, evalMonths: win, applyGateById: usApplyGate }),
      turningPoints: turningPoints.US,
      design: d2,
      seedsLog: seedsTmp,
    });
    const models = {};
    for (const [id, pm] of Object.entries(usP.models)) models[id] = { permutations: pm.permutations, signalsMean: pm.signalsPerPermutation.mean, signalsMedian: pm.signalsPerPermutation.median, falseAlarmShareMean: pm.falseAlarmSharePerPermutation.mean };
    sensitivity.push({ blockLength: s.blockLength, permutations: s.permutations, track: 'asPublished', models });
  }

  const designOut = {
    ...design,
    why: '블록 치환(비겹침·값 순서 보존): 값의 다중집합과 블록 안 자기상관을 유지하면서 실제 경기 사이클과의 시간 정렬·계열 간 동시성을 깬다. 관측월 키·공표일·선택 원장은 그대로라 엔진의 as-of 가용 구조는 실제와 동일하다.',
    signalDefinition: '확정 국면 전환 신호 = eval 창 안에서 confirmSeasons 의 season(마지막 확정 국면)이 직전 달과 달라진 달(창 첫 달은 직전 확정 국면이 없으므로 세지 않음).',
    falseAlarmDefinition: '위양성 = 확정 국면 전환 신호 중 공식 전환점(미국 NBER·한국 기준순환일) ±3개월 안에 없는 달. 위양성률 = 위양성 수 / 신호 수.',
    labelGrades: { realAsPublished: '[실측-당시값]', realKRev: '[참고-개정치]', placebo: '[합성-스트레스]', krOfficialLabels: '[잠정치] (2017-09 정점·2020-05 저점 잠정)' },
    window: WINDOW,
    officialTurningPoints: turningPoints,
  };

  const out = {
    schema: 'audit-v36-negative-controls/v1',
    title: '42R P0-1 ② 플라시보 음성대조 — 자기상관 보존 블록 치환에서의 가짜 신호율·위양성률',
    version: '1.0.0',
    deterministic: true,
    design: designOut,
    inputs: {
      asPublishedSeries: asPub.meta,
      usModels: Object.keys(realUs),
      krModels: krModelsIds,
      cycleLabelsVersion: labels.version ?? null,
    },
    real: { asPublished: realUs, kRev: realKr },
    placebo: { asPublished: { ...usPlacebo, raw: undefined }, kRev: { ...krPlacebo, raw: undefined } },
    comparison: {
      asPublished: compare(realUs, usPlacebo.models, design.permutations),
      kRev: compare(realKr, krPlacebo.models, design.permutations),
    },
    autocorrelationCheck: autocorr,
    sensitivity,
    raw: { asPublished: usPlacebo.raw, kRev: krPlacebo.raw },
    seeds: seedsLog,
    summary: {
      permutations: design.permutations,
      blockLength: design.blockLength,
      signalsRealVsPlaceboMean: Object.fromEntries(Object.entries(compare(realUs, usPlacebo.models, design.permutations)).map(([id, v]) => [id, { real: v.real.regimeSignals, placeboMean: v.placebo.signalsMean, diff: v.difference.realMinusPlaceboMeanSignals, empiricalP_ge: v.difference.empiricalP_placebo_ge_real }])),
      rawRows: usPlacebo.raw.length + krPlacebo.raw.length,
    },
  };
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const t0 = Date.now();
  const out = runNegativeControls();
  const abs = path.join(ROOT, OUT_REL);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, `${JSON.stringify(out)}\n`);
  console.log(`negative-controls: ${out.design.permutations}회 × 블록 ${out.design.blockLength}개월 · 원자료 ${out.summary.rawRows}행 · ${Date.now() - t0}ms`);
  for (const [id, v] of Object.entries(out.comparison.asPublished)) {
    console.log(`  ${id}: 실제 ${v.real.regimeSignals}신호(${v.real.signalRate.numerator}/${v.real.signalRate.denominator}) vs 플라시보 평균 ${v.placebo.signalsMean} · 차이 ${v.difference.realMinusPlaceboMeanSignals} · p(≥실제) ${v.difference.empiricalP_placebo_ge_real}`);
  }
  for (const [id, v] of Object.entries(out.comparison.kRev)) {
    console.log(`  ${id}: 실제 ${v.real.regimeSignals}신호(${v.real.signalRate.numerator}/${v.real.signalRate.denominator}) vs 플라시보 평균 ${v.placebo.signalsMean} · 차이 ${v.difference.realMinusPlaceboMeanSignals} · p(≥실제) ${v.difference.empiricalP_placebo_ge_real}`);
  }
  console.log(`wrote ${OUT_REL} (${(fs.statSync(abs).size / 1024).toFixed(0)} KB)`);
}
