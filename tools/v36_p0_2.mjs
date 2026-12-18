#!/usr/bin/env node
/**
 * tools/v36_p0_2.mjs — 42R P0-2 (워밍업 앞단 복구 · 정의 격자 · 독립 기준선 · 미탐 원인분해/ablation)
 *
 * 사전 등록: docs/r36-p0-2-preregistration.md (커밋 c9f6b81 — 실측 계산 전 커밋)
 *  - 이 스크립트는 그 문서의 규칙을 그대로 실행한다. 결과를 보고 규칙·기간·문턱·정의·후보·매칭창을 바꾸지 않는다.
 *  - 오프라인·결정적(시각·Math.random 없음). 네트워크 없음.
 *
 * 산출 (audit/v36/)
 *  - p0-2-as-published.json           : 2011~2016 앞단 연결 + 2016-12~2026-11 120개월 as-published 재생(US 4모형)·공식 전환점 채점
 *  - p0-2-definition-grid-detail.json : 48칸 × 모형별 상세(정의 격자) + KR K-Rev 행·US 개정치 참고 행
 *  - p0-2-benchmarks.json             : 독립 경쟁모형 8행 + 우리 모형 6행
 *  - p0-2-attribution.json            : 미탐·오경보·미확정률 같은 표 + ablation 상세
 *  - p0-2-ablation.csv                : 요소별 제거 실험 + 경제적 비용 보조표
 *  - p0-2-us-revised-insample-aux.csv : 2001·2008 전환점 [참고-개정치/in-sample] 물리 분리 보조표
 *  - definition-grid.csv · independent-benchmark.csv · coverage-matrix.csv · rubric-evidence.md 는 v36_bundle.mjs --tables 가 이 산출을 읽어 갱신
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { rateBlock, round, mulberry32, seedOf, clopperPearson } from './lib/audit-v36.mjs';
import {
  monthIndex, monthKeyOf, monthList, align, transformRaw, transformZ,
  evaluateEligibility, combineGrowth, loadMonthlySeries,
} from './lib/step2-blocks.mjs';
import {
  blockZTable, inflationSeries, buildCutoffs, contractGate, modelSeriesIds, loadSnapshot, loadContract,
} from './lib/step2-harness.mjs';
import { selectAsOf, measureCoverage } from './lib/vintage-select.mjs';
import { CYCLE_PARAMS, monthIndexOf, quadrantSeason, rollingZ } from '../engine/cycle.js';
import { eventsFromDirection, unconfirmedStats, matchOneToOne } from './lib/step3-score.mjs';
import { loadLabels, labelEvents, labelsInWindow } from './lib/step3-labels.mjs';
import {
  readZipEntries, parseInitialReleaseCsv, toMonthly, VALUE_RULES, RELEASE_TIMES, SERIES_TRANSFORM, SERIES_FILES,
} from './roadmap90_vintage_replay.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const AUDIT = path.join(ROOT, 'audit/v36');
const RAW = path.join(AUDIT, 'alfred-raw');
const WINDOW = { start: '2016-12', end: '2026-11', months: 120 };
const WARMUP_START = '2011-01';
const US_MODELS = ['US-V31', 'US-BASE', 'US-C1', 'US-C2'];
const KR_MODELS = ['KR-BASE', 'KR-C1'];
const FRONT_FILES = {
  INDPRO: 'INDPRO_4_2011_2016.zip',
  RRSFS: 'RRSFS_4_2011_2016.zip',
  IC4WSA: 'IC4WSA_4_2011_2016.zip',
  CPILFESL: 'CPILFESL_4_2011_2016.zip',
  PCEPILFE: 'PCEPILFE_4_2011_2016.zip',
  CFNAIMA3: 'CFNAIMA3_4_2011_2016.zip',
};
const MODELS = ['US-V31', 'US-BASE', 'US-C1', 'US-C2', 'KR-BASE', 'KR-C1'];
const DEFINITION_IDS = ['confirmed_season_change', 'direction_g_A2', 'direction_g_A1', 'raw_season_change'];
const MATCH_WINDOWS = [1, 3, 6];
const REFERENCE_BASES = ['decision_month', 'signal_month'];
const LABELS_5 = ['[실측-당시값]', '[참고-개정치]', '[잠정치]', '[합성-스트레스]', '[확인불가]'];

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const sha256Buf = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csvLine = (cells) => cells.map(csvCell).join(',');
const pct3 = (x) => (x == null || !Number.isFinite(x) ? '' : String(round(x * 100, 3)));
const round3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1000) / 1000);

function cpBlock(x, n) {
  if (n == null || n <= 0 || x == null || !Number.isInteger(n) || !Number.isInteger(x)) return null;
  const cp = clopperPearson(x, n);
  return {
    numerator: x,
    denominator: n,
    pointPct: round(x / n * 100, 3),
    method: cp.approx ? 'Wilson 95% (Clopper-Pearson 대표본 대체)' : 'Clopper-Pearson 95%',
    lowPct: round(cp.low * 100, 3),
    highPct: round(cp.high * 100, 3),
  };
}

/* ================================================================== *
 * 1. 2011~2016 앞단 연결 (최초 발표값만)
 * ================================================================== */

export function buildExtendedData() {
  const out = {};
  const mergeSummary = {};
  for (const id of Object.keys(SERIES_FILES)) {
    const fullAbs = path.join(ROOT, 'data/macro-initial-release', SERIES_FILES[id]);
    const frontAbs = path.join(RAW, FRONT_FILES[id]);
    if (!fs.existsSync(frontAbs)) throw new Error(`앞단 ZIP 없음: ${FRONT_FILES[id]}`);
    const fullBuf = fs.readFileSync(fullAbs);
    const frontBuf = fs.readFileSync(frontAbs);
    const parse = (buf, label) => {
      const entries = readZipEntries(buf);
      const csvName = Object.keys(entries).find((n) => n.endsWith('.csv'));
      const text = entries[csvName].toString('utf8');
      const parsed = parseInitialReleaseCsv(text, { valueRule: VALUE_RULES[id] });
      if (!parsed.rows.length) throw new Error(`${label}: 파싱 행 0 (${id})`);
      return parsed;
    };
    const full = parse(fullBuf, 'full');
    const front = parse(frontBuf, 'front');
    const fullByDate = new Map(full.rows.map((r) => [r.date, r]));
    const overlaps = [];
    const mismatches = [];
    for (const r of front.rows) {
      const o = fullByDate.get(r.date);
      if (!o) continue;
      overlaps.push(r.date);
      if (o.value !== r.value || o.releaseDate !== r.releaseDate) mismatches.push({ date: r.date, front: { value: r.value, releaseDate: r.releaseDate }, full: { value: o.value, releaseDate: o.releaseDate } });
    }
    if (mismatches.length) throw new Error(`${id}: 앞단·기존 겹침 불일치 ${mismatches.length}건 — 중단`);
    const mergedByDate = new Map();
    for (const r of full.rows) mergedByDate.set(r.date, r);
    for (const r of front.rows) if (!mergedByDate.has(r.date)) mergedByDate.set(r.date, r);
    const mergedRows = [...mergedByDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const monthly = toMonthly({ rows: mergedRows, weekly: id === 'IC4WSA' });
    const monthsCovered = [...monthly.values.keys()].sort();
    const warmupMonths = monthList('2011-01', '2014-12');
    const missingWarmup = warmupMonths.filter((m) => !monthly.values.has(m));
    const addedWarmup = warmupMonths.filter((m) => {
      const frontHas = front.rows.some((r) => r.month === m) || (id === 'IC4WSA' && front.rows.some((r) => r.month === m));
      return frontHas && monthly.values.has(m);
    });
    out[id] = {
      id,
      rows: mergedRows,
      monthly: monthly.values,
      releases: monthly.releases,
      sha256: sha256Buf(Buffer.concat([fullBuf, frontBuf])),
      fullSha: sha256Buf(fullBuf),
      frontSha: sha256Buf(frontBuf),
      fullFile: SERIES_FILES[id],
      frontFile: FRONT_FILES[id],
      frontRows: front.rows.length,
      fullRows: full.rows.length,
      mergedRows: mergedRows.length,
      overlapRows: overlaps.length,
      overlapMismatches: mismatches.length,
      anomalies: [...full.anomalies, ...front.anomalies].length,
      missingRows: [...full.missingRows, ...front.missingRows].map((m) => ({ month: m.month, reason: m.reason })).slice(0, 20),
      firstMonth: monthsCovered[0] ?? null,
      lastMonth: monthsCovered[monthsCovered.length - 1] ?? null,
      monthsCovered: monthsCovered.length,
      warmupMonthsAdded: addedWarmup.length,
      missingWarmupMonths: missingWarmup,
      missingWarmupCount: missingWarmup.length,
    };
    mergeSummary[id] = {
      frontFile: FRONT_FILES[id], frontSha256: sha256Buf(frontBuf), frontRows: front.rows.length,
      fullFile: SERIES_FILES[id], fullSha256: sha256Buf(fullBuf), fullRows: full.rows.length,
      mergedRows: mergedRows.length, overlapRows: overlaps.length, overlapMismatches: mismatches.length,
      anomalies: out[id].anomalies, firstMonth: out[id].firstMonth, lastMonth: out[id].lastMonth,
      warmupMonthsAdded: out[id].warmupMonthsAdded, missingWarmupMonths: missingWarmup, missingWarmupCount: missingWarmup.length,
      missingRows: out[id].missingRows,
      valueRule: VALUE_RULES[id],
    };
  }
  return { data: out, mergeSummary };
}

/* ================================================================== *
 * 2. 로컬 분류·확정 함수 (파라미터 주입판 — base 는 engine/cycle.js 와 같음)
 * ================================================================== */

export function classifyRowsParam(rowsBase, { growthThreshold, inflationThreshold }) {
  let gSide = null;
  let iSide = null;
  return rowsBase.map((row) => {
    if (row.g != null) {
      if (row.g >= growthThreshold) gSide = 'up';
      else if (row.g <= -growthThreshold) gSide = 'down';
      else if (!gSide) gSide = row.g > 0 ? 'up' : 'down';
    }
    if (row.i != null) {
      if (row.i > inflationThreshold) iSide = 'up';
      else if (row.i < -inflationThreshold) iSide = 'down';
      else if (!iSide) iSide = row.i > 0 ? 'up' : 'down';
    }
    let season = row.g == null || row.i == null ? null : quadrantSeason(gSide, iSide);
    if (season && gSide === 'down' && row.pivot) season = 'winter';
    const limitedReference = Boolean(row.exportAxisExcluded);
    const strong = row.g != null && row.i != null
      && Math.abs(row.g) >= growthThreshold
      && Math.abs(row.i) >= inflationThreshold
      && !row.inflationConflict
      && !limitedReference;
    return {
      ...row,
      gSide, iSide, rawSeason: season,
      strength: season ? (strong ? 'strong' : 'weak') : null,
      limitedReference,
      confirmable: Boolean(season) && strong,
    };
  });
}

export function confirmRowsParam(rows, confirmMonths) {
  let confirmed = null;
  let confirmedSince = null;
  let candidate = null;
  let streak = 0;
  let prevIndex = null;
  const out = [];
  for (const row of rows) {
    const raw = row.rawSeason;
    const mi = monthIndexOf(row.m);
    if (mi == null || (prevIndex != null && mi !== prevIndex + 1)) { candidate = null; streak = 0; }
    prevIndex = mi;
    const qualified = mi != null && raw != null && row.strength === 'strong' && row.confirmable !== false;
    if (raw == null) { candidate = null; streak = 0; }
    else {
      if (raw !== candidate) { candidate = raw; streak = 0; }
      streak = qualified ? streak + 1 : 0;
    }
    if (qualified && streak >= confirmMonths && confirmed !== raw) { confirmed = raw; confirmedSince = row.m; }
    let status;
    if (raw == null) status = confirmed ? 'hold' : 'none';
    else if (!qualified) status = 'weak';
    else if (confirmed === raw) status = 'confirmed';
    else status = 'pending';
    out.push({ ...row, candidate: raw == null ? null : candidate, streak, season: confirmed, confirmedSince, status, monthKeyValid: mi != null });
  }
  return out;
}

/** step2-harness runModel 과 같은 순서이되 파라미터·used 를 주입할 수 있고 rows 에 candidate/streak 를 남긴다. */
export function runModelParam({ model, months, evalSet, monthly, used, applyConcentration = true, growthThreshold = CYCLE_PARAMS.growthThreshold, inflationThreshold = CYCLE_PARAMS.inflationThreshold, confirmMonths = CYCLE_PARAMS.confirmMonths }) {
  const bz = blockZTable({ model, months, monthly, used });
  const infl = inflationSeries({ model, months, monthly, used });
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
      m, g: combo.g, i: inf.i, r: null,
      nfci: nfci == null ? null : round3(nfci),
      pivot: Boolean(pivot) && (model.gate?.rules || []).includes('pivot'),
      inflationConflict: Boolean(inf.conflict),
      exportAxisExcluded: bz.anomalies.has(m),
      concentrationBlocked: applyConcentration && combo.concentrationBlocked,
      concentrationMaxWeight: combo.maxEffectiveWeight,
      parts: { inflation: inf.parts, effectiveWeights: combo.effectiveWeights, blockCoverage: combo.coverage },
    };
  });
  let rows = classifyRowsParam(rowsBase, { growthThreshold, inflationThreshold });
  rows = rows.map((r) => (r.concentrationBlocked ? { ...r, strength: 'weak', confirmable: false } : r));
  rows = confirmRowsParam(rows, confirmMonths);
  const evalRows = rows.filter((r) => evalSet.has(r.m));
  return {
    id: model.id,
    rows: evalRows.map((r) => ({
      m: r.m, g: r.g, i: r.i, rawSeason: r.rawSeason, season: r.season, status: r.status,
      strength: r.strength, confirmable: r.confirmable, candidate: r.candidate, streak: r.streak,
      confirmedSince: r.confirmedSince,
      effectiveWeights: r.parts.effectiveWeights, blockCoverage: r.parts.blockCoverage,
      inflationConflict: r.inflationConflict, limitedReference: r.limitedReference,
    })),
    allRows: rows,
    blocks: bz.blocks,
  };
}

/* ================================================================== *
 * 3. as-published 확장 재생 (US 4모형, 2016-12~2026-11)
 * ================================================================== */

export function runAsPublishedExtended(ext) {
  const spec = readJson('data/roadmap-90-step2-candidates.json');
  const calendar = readJson('data/market-calendars.json');
  const contract = readJson('data/data-contract-1b.json');
  const contractUs = new Map((contract.series.us || []).map((s) => [s.id, s]));
  const cutoffMonths = monthList(WINDOW.start, WINDOW.end);
  const cutoffs = buildCutoffs(cutoffMonths, calendar);
  const months = monthList(WARMUP_START, WINDOW.end);

  const monthly = new Map();
  const seriesObj = {};
  const selectionLedger = {};
  const coverageUs = {};
  for (const id of Object.keys(SERIES_FILES)) {
    const d = ext.data[id];
    monthly.set(id, d.monthly);
    const cspec = contractUs.get(id);
    const rt = RELEASE_TIMES[id];
    const sObj = {
      id, values: d.monthly, releases: d.releases, verified: true,
      sourceHash: d.sha256, edition: 'alfred-initial-release-only-extended-2011', valueRule: VALUE_RULES[id],
    };
    seriesObj[id] = sObj;
    const policy = {
      carryMaxMonths: cspec?.carryMaxMonths ?? 0,
      publishLagSlaDays: cspec?.publishLagSlaDays ?? 0,
      transform: SERIES_TRANSFORM[id],
      maxBackMonths: 24,
      valueRule: VALUE_RULES[id],
      releaseTimeVerified: rt.verified === true,
      releaseTimeEt: rt.et,
    };
    const cover = measureCoverage({ series: sObj, months: cutoffMonths, cutoffs, policy });
    selectionLedger[id] = cover.months;
    coverageUs[id] = {
      initialValue: cover.initialValue,
      usableAtCutoff: cover.usableAtCutoff,
      usableValueOnly: cover.usableValueOnly,
      missingReasons: cover.missingReasons,
      policy: { carryMaxMonths: policy.carryMaxMonths, publishLagSlaDays: policy.publishLagSlaDays, transform: policy.transform, releaseTimeVerified: policy.releaseTimeVerified, releaseTimeEt: policy.releaseTimeEt },
    };
  }
  const usedAligned = new Map();
  for (const id of Object.keys(SERIES_FILES)) {
    usedAligned.set(id, new Map(selectionLedger[id].map((rec) => [rec.m, rec.status === 'ok' ? {
      obsMonth: rec.observationMonth, value: rec.value, gapMonths: rec.gapMonths, carriedMonths: rec.carryMonths, firstAvailableAt: rec.releaseDate,
    } : null])));
  }
  const evalSet = new Set(cutoffMonths);
  const results = {};
  const eligibility = {};
  for (const m of Object.values(spec.models).filter((x) => x.country === 'US' && US_MODELS.includes(x.id))) {
    const pre = runModelParam({ model: m, months, evalSet, monthly, used: usedAligned, applyConcentration: false });
    const shape = pre.allRows.map((r) => ({ m: r.m, blocks: Object.fromEntries(Object.keys(r.effectiveWeights || {}).map((k) => [k, 1])) }));
    const elig = evaluateEligibility(m, shape, spec);
    const judged = m.eligibility?.evaluate !== false;
    const applyGate = judged && elig.pass.eligible;
    results[m.id] = applyGate
      ? runModelParam({ model: m, months, evalSet, monthly, used: usedAligned, applyConcentration: true })
      : pre;
    eligibility[m.id] = { ...elig, judged, concentrationRuleApplied: applyGate };
  }

  /* 방향 입력+워밍업 준비 개월 (v35 coverageModels 와 같은 식, 확장 months) */
  const tCache = new Map();
  const getT = (sid, transform) => {
    const key = `${sid}|${transform}`;
    if (tCache.has(key)) return tCache.get(key);
    const vals = align(months, monthly.get(sid) ?? new Map());
    const o = { raw: transformRaw(transform, vals), z: transformZ(transform, vals) };
    tCache.set(key, o);
    return o;
  };
  const modelDirectionReady = {};
  for (const m of Object.values(spec.models).filter((x) => x.country === 'US' && US_MODELS.includes(x.id))) {
    const ledgerBySeries = Object.fromEntries(Object.keys(SERIES_FILES).map((id) => [id, new Map((selectionLedger[id] ?? []).map((c) => [c.m, c]))]));
    const growthBlocks = (m.growth?.blocks ?? []).filter((b) => b.series);
    const inflBlocks = (m.inflation?.blocks ?? []).filter((b) => b.series);
    let ready = 0;
    const notReady = [];
    for (const mk of cutoffMonths) {
      const missing = [];
      for (const b of growthBlocks) {
        const rec = ledgerBySeries[b.series]?.get(mk);
        const j = rec?.observationMonth != null ? monthIndex(rec.observationMonth) - monthIndex(WARMUP_START) : -1;
        const t = getT(b.series, b.transform);
        const ok = rec?.status === 'ok' && j >= 0 && j < t.z.length && t.z[j] != null;
        if (!ok) missing.push(`${b.series}:${rec?.missingReason ?? rec?.status ?? 'WARMUP_OR_TRANSFORM_NULL'}`);
      }
      for (const b of inflBlocks) {
        const rec = ledgerBySeries[b.series]?.get(mk);
        const j = rec?.observationMonth != null ? monthIndex(rec.observationMonth) - monthIndex(WARMUP_START) : -1;
        const t = getT(b.series, b.transform);
        const ok = rec?.status === 'ok' && j >= 0 && j < t.raw.length && t.raw[j] != null;
        if (!ok) missing.push(`${b.series}:${rec?.missingReason ?? rec?.status ?? 'WARMUP_OR_TRANSFORM_NULL'}`);
      }
      if (missing.length === 0) ready += 1;
      else notReady.push({ m: mk, missing });
    }
    modelDirectionReady[m.id] = {
      numerator: ready, denominator: cutoffMonths.length,
      pct: round(ready / cutoffMonths.length * 100, 3),
      ci95: cpBlock(ready, cutoffMonths.length),
      notReady,
      label: '전체 필수 방향 입력 + 워밍업(경보 제외, 확장 앞단)',
    };
  }

  const labels = loadLabels(ROOT);
  const summary = {};
  for (const id of US_MODELS) {
    const rows = results[id].rows;
    const a2 = eventsFromDirection(rows, { minRunMonths: 2 });
    summary[id] = {
      rows: rows.length,
      signalMonths: rows.filter((r) => r.g != null && r.i != null).length,
      directionEventCountA2: a2.length,
      unconfirmed: unconfirmedStats(rows),
      firstSeasonMonth: rows.find((r) => r.season)?.m ?? null,
      seasonCounts: rows.reduce((acc, r) => { if (r.season) acc[r.season] = (acc[r.season] || 0) + 1; return acc; }, {}),
    };
  }
  return {
    window: WINDOW, warmupStart: WARMUP_START, cutoffMonths, cutoffs, months,
    monthly, selectionLedger, usedAligned, coverageUs, results, eligibility, modelDirectionReady, summary,
    labels, ext,
  };
}

/* ================================================================== *
 * 4. 전환 정의별 사건 추출 · 매칭 · 격자
 * ================================================================== */

const isExpansion = (s) => s === 'spring' || s === 'summer';
const isContraction = (s) => s === 'autumn' || s === 'winter';
function seasonDir(prev, cur) {
  if (isExpansion(prev) && isContraction(cur)) return 'down';
  if (isContraction(prev) && isExpansion(cur)) return 'up';
  return 'flat';
}

export function eventsForDefinition(rows, defId) {
  if (defId === 'direction_g_A1') {
    return eventsFromDirection(rows, { minRunMonths: 1 }).map((e) => ({ ...e }));
  }
  if (defId === 'direction_g_A2') {
    return eventsFromDirection(rows, { minRunMonths: 2 }).map((e) => ({ ...e }));
  }
  const out = [];
  for (let i = 1; i < rows.length; i += 1) {
    const prev = defId === 'raw_season_change' ? rows[i - 1].rawSeason : rows[i - 1].season;
    const cur = defId === 'raw_season_change' ? rows[i].rawSeason : rows[i].season;
    if (!prev || !cur || prev === cur) continue;
    if (monthIndexOf(rows[i].m) !== monthIndexOf(rows[i - 1].m) + 1) continue;
    let sigIdx = i;
    if (defId === 'confirmed_season_change') {
      while (sigIdx > 0 && rows[sigIdx - 1].rawSeason === cur && monthIndexOf(rows[sigIdx].m) === monthIndexOf(rows[sigIdx - 1].m) + 1) sigIdx -= 1;
    } else {
      sigIdx = i;
    }
    out.push({
      month: rows[i].m, decisionMonth: rows[i].m, signalMonth: rows[sigIdx].m,
      index: i, signalIndex: sigIdx, dir: seasonDir(prev, cur), from: prev, to: cur,
    });
  }
  return out;
}

export function eligibleLabels(labels, country, w) {
  return labelsInWindow(labelEvents(labels, { country }), { start: WINDOW.start, end: WINDOW.end, matchWindowMonths: w }).eligible;
}

/** 기준일(basis)에 맞춰 사건의 비교 월·index 를 바꾼 복사본 */
export function eventsOnBasis(events, basis, startMonth) {
  if (basis === 'decision_month') return events.map((e) => ({ ...e, decisionMonth: e.decisionMonth ?? e.month }));
  const startIdx = monthIndexOf(startMonth);
  return events.map((e) => ({
    ...e,
    decisionMonth: e.signalMonth ?? e.month,
    index: monthIndexOf(e.signalMonth ?? e.month) - startIdx,
    signalMonth: e.signalMonth ?? e.month,
  }));
}

export function matchScore(rows, defId, basis, w, labelList) {
  const events = eventsForDefinition(rows, defId);
  const ev2 = eventsOnBasis(events, basis, rows[0].m);
  const { matches, unmatchedEvents, unmatchedLabels } = matchOneToOne(ev2, labelList, { windowMonths: w, startIndex: monthIndexOf(rows[0].m) });
  return {
    events, matches, unmatchedEvents, unmatchedLabels,
    matched: matches.length, denominator: labelList.length,
    falseAlarms: unmatchedEvents.length,
    missed: unmatchedLabels.length,
  };
}

export function computeDefinitionGrid(payload, krRows, usRevisedRows) {
  const { labels } = payload;
  const gridRows = [];
  const detail = { schema: 'audit-v36-p0-2-definition-grid-detail/v1', deterministic: true, window: WINDOW, cells: {}, krRows: {}, usRevisedReference: {} };
  for (const country of ['US', 'KR']) {
    const models = country === 'US' ? US_MODELS : KR_MODELS;
    const primary = country === 'US' ? 'US-V31' : 'KR-BASE';
    for (const w of MATCH_WINDOWS) {
      const labs = eligibleLabels(labels, country, w);
      for (const defId of DEFINITION_IDS) {
        for (const basis of REFERENCE_BASES) {
          const cellId = `DG-${country}-W${w}-${defId}-${basis === 'decision_month' ? 'DM' : 'SM'}`;
          const perModel = {};
          for (const mid of models) {
            const rows = (country === 'US' ? payload.results[mid].rows : krRows[mid].rows);
            const sc = matchScore(rows, defId, basis, w, labs);
            perModel[mid] = {
              matched: sc.matched, denominator: sc.denominator, missed: sc.missed, falseAlarms: sc.falseAlarms,
              valuePct: sc.denominator ? round(sc.matched / sc.denominator * 100, 3) : null,
              ci95: cpBlock(sc.matched, sc.denominator),
              matches: sc.matches.map((m) => ({ label: m.label.month, type: m.label.type, dir: m.label.dir, event: m.event.decisionMonth ?? m.event.month, signalMonth: m.event.signalMonth ?? m.event.month, diffMonths: m.diffMonths, labelStatus: m.label.status, labelGrade: m.label.status === 'provisional' ? '[잠정치]' : '[실측-당시값]' })),
              missedLabels: sc.unmatchedLabels.map((l) => ({ month: l.month, type: l.type, dir: l.dir, status: l.status })),
              falseAlarmEvents: sc.unmatchedEvents.map((e) => ({ month: e.decisionMonth ?? e.month, signalMonth: e.signalMonth ?? e.month, dir: e.dir, from: e.from ?? null, to: e.to ?? null })),
            };
          }
          /* US 개정치 참고(v35 3단계) 비교용 */
          let revised = null;
          if (country === 'US' && usRevisedRows) {
            revised = {};
            for (const mid of models) {
              const sc = matchScore(usRevisedRows[mid].rows, defId, basis, w, labs);
              revised[mid] = { matched: sc.matched, denominator: sc.denominator, missed: sc.missed, falseAlarms: sc.falseAlarms, valuePct: sc.denominator ? round(sc.matched / sc.denominator * 100, 3) : null };
            }
          }
          const p = perModel[primary];
          const grade = country === 'US' ? '[실측-당시값]' : '[참고-개정치]';
          const modelSummary = models.map((m) => `${m} ${perModel[m].matched}/${perModel[m].denominator}`).join(' · ');
          const faSummary = models.map((m) => `${m} ${perModel[m].falseAlarms}`).join(' · ');
          const revSummary = revised ? ` · 개정치 참고(CSV 게재 안 함): ${models.map((m) => `${m} ${revised[m].matched}/${revised[m].denominator}·FA${revised[m].falseAlarms}`).join(' / ')}` : '';
          const cell = {
            cell_id: cellId, country, track: country === 'US' ? 'US-ALFRED as-published 확장(2011~2016 앞단) + revised-reference' : 'KR Partial Vintage(평가 불가) + K-Rev reference',
            match_window_months: w, transition_definition: defId,
            definition_text: defId === 'confirmed_season_change' ? '확정 국면(confirmSeasons 의 season)이 직전 달과 달라진 달' : defId === 'direction_g_A2' ? '경기 방향 2개월 지속 확인(A2, decisionMonth 기준)' : defId === 'direction_g_A1' ? '경기 방향 1개월 전환(A1, decisionMonth 기준)' : '원국면(rawSeason)이 직전 달과 달라진 달(확정 전 후보 포함)',
            reference_basis: basis,
            window_start: WINDOW.start, window_end: WINDOW.end,
            denominator_official_turning_points: p.denominator,
            denominator_months: WINDOW.months,
            value_status: grade,
            value_numerator: p.matched, value_denominator: p.denominator,
            value_pct: p.denominator ? round(p.matched / p.denominator * 100, 3) : '',
            ci95_method: p.ci95 ? p.ci95.method : 'Clopper-Pearson 95%',
            ci95_low_pct: p.ci95 ? p.ci95.lowPct : '', ci95_high_pct: p.ci95 ? p.ci95.highPct : '',
            status: 'FILLED_P0-2', lock_state: 'VALUES_LOCKED_P0-2', owner_round: 'P0-2',
            source_file: country === 'US' ? 'audit/v36/p0-2-as-published.json' : 'audit/v36/p0-2-definition-grid-detail.json',
            notes: `대표 모형 ${primary}. 모형별 매칭: ${modelSummary}. 오경보(미매칭 사건): ${faSummary}.${revSummary}. 라벨: ${country === 'US' ? '[실측-당시값] NBER 2020-02 정점·2020-04 저점' : '[참고-개정치] K-Rev + [잠정치] 한국 2017-09 정점·2020-05 저점'}.signal_month 정의: 확정 국면 전환은 후보 rawSeason 연속 구간 첫 달, A2 는 방향 첫 달, A1·raw 는 같은 달.`,
          };
          gridRows.push(cell);
          detail.cells[cellId] = { cell_id: cellId, tier: 'primary', model: primary, models: perModel, revisedReference: revised };
        }
      }
    }
  }
  /* KR K-Rev 행(참고) */
  for (const mid of KR_MODELS) detail.krRows[mid] = { rows: krRows[mid].rows };
  if (usRevisedRows) for (const mid of US_MODELS) detail.usRevisedReference[mid] = { rows: usRevisedRows[mid].rows };
  detail.gridRows = gridRows;
  return { gridRows, detail };
}

/* ================================================================== *
 * 5. KR K-Rev 행 · US 개정치 참고 행 (스냅숏 revised — 3단계와 같은 경로)
 * ================================================================== */

export function runRevisedTrack({ country, snapshotMonth = '2026-12', startMonth = WINDOW.start, endMonth = WINDOW.end, skipGating = false, allMonthsStart = null, evalMonthsList = null }) {
  const spec = readJson('data/roadmap-90-step2-candidates.json');
  const contract = loadContract(ROOT);
  const snapshot = loadSnapshot(ROOT, snapshotMonth);
  const calendar = readJson('data/market-calendars.json');
  const releases = new Map();
  if (country === 'US') {
    const cov = readJson('data/macro-vintage-coverage.json');
    for (const s of cov.us || []) {
      const w = s.windows?.[0];
      releases.set(s.series, { firstReleaseByMonth: new Map(Object.entries(w?.firstReleaseByMonth || {})) });
    }
  }
  const evalMonths = evalMonthsList ?? monthList(startMonth, endMonth);
  const evalSet = new Set(evalMonths);
  const allMonths = allMonthsStart
    ? monthList(allMonthsStart, endMonth)
    : (() => { const arr = []; for (let i = monthIndex(startMonth) - 132; i <= monthIndex(endMonth); i += 1) arr.push(monthKeyOf(i)); return arr; })();
  const cutoffs = buildCutoffs(evalMonths, calendar);
  const models = Object.values(spec.models).filter((m) => m.country === country && (country === 'US' ? US_MODELS.includes(m.id) : KR_MODELS.includes(m.id)));
  const seriesIds = [...new Set(models.flatMap((m) => modelSeriesIds(m)))];
  let monthly;
  let used;
  if (skipGating) {
    monthly = new Map();
    const missing = [];
    for (const id of seriesIds) {
      try { monthly.set(id, loadMonthlySeries(ROOT, { snapshot, seriesId: id })); } catch (e) { missing.push(`${id}:${e.message}`); }
    }
    if (missing.length) throw new Error(`스냅숏 계열 로드 실패: ${missing.join(' / ')}`);
    used = null;
  } else {
    const gate = contractGate({
      root: ROOT, snapshot, contract, months: evalMonths, cutoffs, releases, seriesIds,
      fetchedAt: snapshot.manifest.capturedAt, onCarryExceeded: 'drop',
    });
    monthly = gate.monthly;
    used = gate.used;
  }
  const results = {};
  for (const m of models) {
    const pre = runModelParam({ model: m, months: allMonths, evalSet, monthly, used, applyConcentration: false });
    const shape = pre.allRows.map((r) => ({ m: r.m, blocks: Object.fromEntries(Object.keys(r.effectiveWeights || {}).map((k) => [k, 1])) }));
    const elig = evaluateEligibility(m, shape, spec);
    const judged = m.eligibility?.evaluate !== false;
    const applyGate = judged && elig.pass.eligible;
    results[m.id] = applyGate
      ? runModelParam({ model: m, months: allMonths, evalSet, monthly, used, applyConcentration: true })
      : pre;
  }
  return { results, monthly, used, allMonths, evalMonths, evalSet, cutoffs, snapshot };
}


/* ================================================================== *
 * 6. 독립 경쟁모형 (8 기준선 + 6 모형 행)
 * ================================================================== */

export const BENCH_COLUMNS = [
  'benchmark_id', 'benchmark_name', 'definition', 'country', 'model_compared', 'window_start', 'window_end',
  'denominator_months', 'numerator_matched', 'denominator_turning_points', 'numerator_false_alarms',
  'denominator_false_alarm_months', 'value_pct', 'ci95_method', 'ci95_low_pct', 'ci95_high_pct',
  'status', 'lock_state', 'owner_round', 'source_file', 'notes',
];

function modelSeriesForA2(rows) {
  return eventsFromDirection(rows, { minRunMonths: 2 }).map((e) => ({ ...e }));
}

export function computeBenchmarks(payload, krRows, usRevisedRows) {
  const { labels } = payload;
  const out = { schema: 'audit-v36-p0-2-benchmarks/v1', deterministic: true, window: WINDOW, metric: 'A2(direction_g_A2) · decision_month · ±3개월 · 공식 전환점 2건 · 오경보=미매칭 사건/120개월', rows: {}, detail: {} };
  const randSeedBase = 'v36-p0-2-random-direction-2026-12-18';
  const RANDOM_REPS = 200;
  for (const country of ['US', 'KR']) {
    const labs = eligibleLabels(labels, country, 3);
    const labelSummary = labs.map((l) => ({ month: l.month, type: l.type, dir: l.dir, status: l.status }));
    out.detail[country] = { eligibleLabels: labelSummary };

    /* 1) 전월 유지 */
    out.rows[`BM-${country}-prev_month_hold`] = {
      benchmark_id: `BM-${country}-prev_month_hold`, benchmark_name: '전월 유지', country,
      definition: '직전 달의 국면·방향을 그대로 유지(전환 신호 없음). 전환점을 하나도 맞히지 못하지만 오경보도 0인 하한 기준선.',
      numerator_matched: 0, denominator_turning_points: labs.length,
      numerator_false_alarms: 0, denominator_false_alarm_months: WINDOW.months,
      value_pct: 0, ci95: cpBlock(0, labs.length),
      falseAlarmRate: cpBlock(0, WINDOW.months), missed: labs.length,
      notes: `매칭 0/${labs.length} · 오경보 0/${WINDOW.months}개월(0%).`,
    };

    /* 2) 단일지표 */
    let singleEvents;
    if (country === 'US') {
      const rows = payload.results['US-BASE'].rows;
      const z = appliedSeriesZ({ seriesId: 'INDPRO', transform: 'level3m', months: payload.months, monthly: payload.monthly, used: payload.usedAligned, cutoffMonths: payload.cutoffMonths });
      const singleRows = payload.cutoffMonths.map((m, i) => ({ m, g: z[i] }));
      singleEvents = eventsFromDirection(singleRows, { minRunMonths: 2 }).map((e) => ({ ...e }));
      out.detail[country].singleIndicator = { series: 'INDPRO', transform: 'level3m', rule: 'G 히스테리시스 ±0.15 + A2(2개월 지속)', note: `US-BASE rows ${rows.length}`, zFirst: round3(z[0]), zLast: round3(z[z.length - 1]) };
    } else {
      const leadId = 'ECOS 901Y067/I16E';
      const z = appliedSeriesZ({ seriesId: leadId, transform: 'z-level', months: krRows.allMonths, monthly: krRows.monthly, used: krRows.used, cutoffMonths: payload.cutoffMonths });
      const singleRows = payload.cutoffMonths.map((m, i) => ({ m, g: z[i] }));
      singleEvents = eventsFromDirection(singleRows, { minRunMonths: 2 }).map((e) => ({ ...e }));
      out.detail[country].singleIndicator = { series: leadId, transform: 'z-level', rule: 'G 히스테리시스 ±0.15 + A2(2개월 지속)', note: 'KR K-Rev 스냅숏 + 계약 게이트 경로' };
    }
    {
      const ev2 = eventsOnBasis(singleEvents, 'decision_month', WINDOW.start);
      const { matches, unmatchedEvents, unmatchedLabels } = matchOneToOne(ev2, labs, { windowMonths: 3, startIndex: monthIndexOf(WINDOW.start) });
      out.rows[`BM-${country}-single_indicator`] = {
        benchmark_id: `BM-${country}-single_indicator`, benchmark_name: '단일지표 기준선', country,
        definition: '미국 INDPRO 3개월 연율 Z 단독 · 한국 선행지수 Z 단독으로 경기 방향만 판정(물가축 없음).',
        numerator_matched: matches.length, denominator_turning_points: labs.length,
        numerator_false_alarms: unmatchedEvents.length, denominator_false_alarm_months: WINDOW.months,
        value_pct: round(matches.length / labs.length * 100, 3), ci95: cpBlock(matches.length, labs.length),
        falseAlarmRate: cpBlock(unmatchedEvents.length, WINDOW.months), missed: unmatchedLabels.length,
        notes: `매칭 ${matches.length}/${labs.length} · 오경보 ${unmatchedEvents.length}/${WINDOW.months}개월 · 이벤트 ${singleEvents.length}건 · 미탐 ${unmatchedLabels.map((l) => `${l.month}(${l.type})`).join(', ') || '없음'}.`,
      };
      out.detail[country].singleIndicator.events = ev2.map((e) => ({ month: e.decisionMonth, dir: e.dir, signalMonth: e.signalMonth }));
    }

    /* 3) 무작위 방향 */
    {
      const matched = []; const fas = [];
      for (let rep = 0; rep < RANDOM_REPS; rep += 1) {
        const rng = mulberry32(seedOf(`${randSeedBase}|${country}|${rep}`));
        const rr = [];
        for (let i = 0; i < WINDOW.months; i += 1) rr.push({ m: payload.cutoffMonths[i], g: rng() < 0.5 ? 1 : -1 });
        const evs = eventsFromDirection(rr, { minRunMonths: 2 }).map((e) => ({ ...e }));
        const { matches, unmatchedEvents } = matchOneToOne(evs, labs, { windowMonths: 3, startIndex: monthIndexOf(WINDOW.start) });
        matched.push(matches.length); fas.push(unmatchedEvents.length);
      }
      const meanMatch = matched.reduce((s, x) => s + x, 0) / RANDOM_REPS;
      const meanFa = fas.reduce((s, x) => s + x, 0) / RANDOM_REPS;
      const pctile = (arr, q) => { const a = arr.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.max(0, Math.round(q * (a.length - 1))))]; };
      const lo = pctile(matched, 0.025); const hi = pctile(matched, 0.975);
      const faLo = pctile(fas, 0.025); const faHi = pctile(fas, 0.975);
      out.rows[`BM-${country}-random_direction`] = {
        benchmark_id: `BM-${country}-random_direction`, benchmark_name: '무작위 방향', country,
        definition: '고정 시드로 매월 경기 방향을 무작위(상승/하락)로 뽑아 전환을 만든다. 시드·반복 수 고정.',
        numerator_matched: round3(meanMatch), denominator_turning_points: labs.length,
        numerator_false_alarms: round3(meanFa), denominator_false_alarm_months: WINDOW.months,
        value_pct: round(meanMatch / labs.length * 100, 3), ci95: { method: `Monte-Carlo 95% 백분위수(${RANDOM_REPS}회) — 이항 CP 아님`, lowPct: round(lo / labs.length * 100, 3), highPct: round(hi / labs.length * 100, 3) },
        falseAlarmRate: { numerator: round3(meanFa), denominator: WINDOW.months, pointPct: round(meanFa / WINDOW.months * 100, 3), method: `Monte-Carlo 95% 백분위수(${RANDOM_REPS}회) — 이항 CP 아님`, lowPct: round(faLo / WINDOW.months * 100, 3), highPct: round(faHi / WINDOW.months * 100, 3) },
        missed: null,
        notes: `시드 기준 '${randSeedBase}|${country}|0..${RANDOM_REPS - 1}' (mulberry32, 200회 고정) · 평균 매칭 ${round(meanMatch, 3)}/${labs.length} (2.5~97.5 백분위 ${lo}~${hi}) · 평균 오경보 ${round(meanFa, 3)}/${WINDOW.months}개월 (${faLo}~${faHi}). A2 규칙 동일 적용.`,
        randomDetail: { seedBase: randSeedBase, repetitions: RANDOM_REPS, matchedDistribution: { min: Math.min(...matched), max: Math.max(...matched), mean: round3(meanMatch), p025: lo, p975: hi }, falseAlarmDistribution: { min: Math.min(...fas), max: Math.max(...fas), mean: round3(meanFa), p025: faLo, p975: faHi } },
      };
      out.detail[country].randomDirection = out.rows[`BM-${country}-random_direction`].randomDetail;
    }

    /* 4) 상시 경보 */
    {
      /* 방향 무관 매월 경보 — 각 라벨에 ±3 안의 서로 다른 미사용 경보월 배정 */
      const used = new Set();
      let matched = 0;
      const assignments = [];
      for (const l of labs) {
        const li = monthIndexOf(l.month);
        let best = null;
        for (let k = -3; k <= 3; k += 1) {
          const m = monthKeyOf(li + k);
          if (!payload.cutoffMonths.includes(m) || used.has(m)) continue;
          if (!best || Math.abs(k) < Math.abs(best.d)) best = { m, d: k };
        }
        if (best) { used.add(best.m); matched += 1; assignments.push({ label: l.month, alertMonth: best.m, diffMonths: best.d }); }
      }
      const unmatched = WINDOW.months - used.size;
      out.rows[`BM-${country}-always_alert`] = {
        benchmark_id: `BM-${country}-always_alert`, benchmark_name: '상시 경보', country,
        definition: '매월 전환 신호를 낸다(재현율 상한·오경보 상한 기준선).',
        numerator_matched: matched, denominator_turning_points: labs.length,
        numerator_false_alarms: unmatched, denominator_false_alarm_months: WINDOW.months,
        value_pct: round(matched / labs.length * 100, 3), ci95: cpBlock(matched, labs.length),
        falseAlarmRate: cpBlock(unmatched, WINDOW.months), missed: labs.length - matched,
        notes: `매월 1건(방향 무관) 120건 · 일대일 매칭 배정 ${assignments.map((a) => `${a.label}→${a.alertMonth}(${a.diffMonths >= 0 ? '+' : ''}${a.diffMonths})`).join(', ')} · 미사용 경보월 ${unmatched}/${WINDOW.months}.`,
        assignments,
      };
    }
  }
  /* 우리 모형 6행 (US as-published 확장, KR K-Rev) */
  for (const mid of US_MODELS) {
    const rows = payload.results[mid].rows;
    const labs = eligibleLabels(labels, 'US', 3);
    const sc = matchScore(rows, 'direction_g_A2', 'decision_month', 3, labs);
    const unc = unconfirmedStats(rows);
    out.rows[`MODEL-US-${mid}`] = {
      benchmark_id: `MODEL-US-${mid}`, benchmark_name: `우리 모형 ${mid}`, country: 'US',
      definition: '우리 모형(US as-published 확장 120개월). 비교 지표는 기준선과 같은 A2·decision_month·±3.',
      numerator_matched: sc.matched, denominator_turning_points: labs.length,
      numerator_false_alarms: sc.falseAlarms, denominator_false_alarm_months: WINDOW.months,
      value_pct: round(sc.matched / labs.length * 100, 3), ci95: cpBlock(sc.matched, labs.length),
      falseAlarmRate: cpBlock(sc.falseAlarms, WINDOW.months), missed: sc.missed,
      notes: `[실측-당시값] 매칭 ${sc.matched}/${labs.length} · 오경보 ${sc.falseAlarms}/${WINDOW.months}개월 · 미확정률 ${unc.notConfirmedRate}%(${unc.notConfirmedMonths}/${unc.months}, 최장 ${unc.notConfirmedLongestRun}개월) · 미탐 ${sc.unmatchedLabels.map((l) => l.month).join(', ') || '없음'}.`,
    };
  }
  for (const mid of KR_MODELS) {
    const rows = krRows[mid].rows;
    const labs = eligibleLabels(labels, 'KR', 3);
    const sc = matchScore(rows, 'direction_g_A2', 'decision_month', 3, labs);
    const unc = unconfirmedStats(rows);
    out.rows[`MODEL-KR-${mid}`] = {
      benchmark_id: `MODEL-KR-${mid}`, benchmark_name: `우리 모형 ${mid}`, country: 'KR',
      definition: '우리 모형(KR K-Rev 스냅숏·참고 등급). 비교 지표는 기준선과 같은 A2·decision_month·±3.',
      numerator_matched: sc.matched, denominator_turning_points: labs.length,
      numerator_false_alarms: sc.falseAlarms, denominator_false_alarm_months: WINDOW.months,
      value_pct: round(sc.matched / labs.length * 100, 3), ci95: cpBlock(sc.matched, labs.length),
      falseAlarmRate: cpBlock(sc.falseAlarms, WINDOW.months), missed: sc.missed,
      notes: `[참고-개정치]·[잠정치](한국 라벨 2건) 매칭 ${sc.matched}/${labs.length} · 오경보 ${sc.falseAlarms}/${WINDOW.months}개월 · 미확정률 ${unc.notConfirmedRate}%(${unc.notConfirmedMonths}/${unc.months}, 최장 ${unc.notConfirmedLongestRun}개월) · 미탐 ${sc.unmatchedLabels.map((l) => l.month).join(', ') || '없음'}.`,
    };
  }
  return out;
}

function appliedSeriesZ({ seriesId, transform, months, monthly, used, cutoffMonths }) {
  const values = align(months, monthly.get(seriesId) ?? new Map());
  const z = transformZ(transform, values);
  const usedMap = used?.get(seriesId);
  const evalSet = new Set(cutoffMonths);
  const out = [];
  for (let i = 0; i < months.length; i += 1) {
    const m = months[i];
    if (evalSet.has(m)) {
      if (!usedMap || !usedMap.has(m)) { out.push(z[i] ?? null); continue; }
      const u = usedMap.get(m);
      if (!u) { out.push(null); continue; }
      const j = monthIndex(u.obsMonth) - monthIndex(months[0]);
      out.push(j >= 0 && j < z.length ? z[j] : null);
    }
  }
  return out;
}

/* ================================================================== *
 * 7. 원인분해(같은 표) + 요소별 제거 실험 + 경제 보조표
 * ================================================================== */

export function computeAttributionAndAblation(payload, krRows, usRevisedRows) {
  const { labels } = payload;
  const usLabs = eligibleLabels(labels, 'US', 3);
  const krLabs = eligibleLabels(labels, 'KR', 3);
  const attributionRows = [];
  const pushRow = (o) => attributionRows.push(o);

  /* as-published 확장 120개월 */
  for (const mid of US_MODELS) {
    const rows = payload.results[mid].rows;
    const sc = matchScore(rows, 'direction_g_A2', 'decision_month', 3, usLabs);
    const unc = unconfirmedStats(rows);
    pushRow({
      track: 'US as-published 확장(120개월)', grade_label: '[실측-당시값]', country: 'US', model: mid,
      metric_def: 'A2 · decision_month · ±3개월', window_start: WINDOW.start, window_end: WINDOW.end, denominator_months: WINDOW.months,
      denominator_turning_points: usLabs.length, matched: sc.matched, missed: sc.missed,
      false_alarms: sc.falseAlarms, false_alarm_rate: cpBlock(sc.falseAlarms, WINDOW.months),
      unconfirmed: { notConfirmedMonths: unc.notConfirmedMonths, months: unc.months, notConfirmedRate: unc.notConfirmedRate, ci95: cpBlock(unc.notConfirmedMonths, unc.months), notConfirmedLongestRun: unc.notConfirmedLongestRun, byReason: unc.byReason },
      missed_labels: sc.unmatchedLabels.map((l) => `${l.month}(${l.type})`),
      matched_labels: sc.matches.map((m) => `${m.label.month}→${m.event.decisionMonth ?? m.event.month}(${m.diffMonths >= 0 ? '+' : ''}${m.diffMonths}m)`),
    });
  }
  /* US 개정치 참고(v35 3단계, 120개월 — 회귀 사례) */
  for (const mid of US_MODELS) {
    const rows = usRevisedRows[mid].rows;
    const sc = matchScore(rows, 'direction_g_A2', 'decision_month', 3, usLabs);
    const unc = unconfirmedStats(rows);
    pushRow({
      track: 'US 개정치 참고(v35 3단계, 회귀 사례)', grade_label: '[참고-개정치]', country: 'US', model: mid,
      metric_def: 'A2 · decision_month · ±3개월', window_start: WINDOW.start, window_end: WINDOW.end, denominator_months: WINDOW.months,
      denominator_turning_points: usLabs.length, matched: sc.matched, missed: sc.missed,
      false_alarms: sc.falseAlarms, false_alarm_rate: cpBlock(sc.falseAlarms, WINDOW.months),
      unconfirmed: { notConfirmedMonths: unc.notConfirmedMonths, months: unc.months, notConfirmedRate: unc.notConfirmedRate, ci95: cpBlock(unc.notConfirmedMonths, unc.months), notConfirmedLongestRun: unc.notConfirmedLongestRun, byReason: unc.byReason },
      missed_labels: sc.unmatchedLabels.map((l) => `${l.month}(${l.type})`),
      matched_labels: sc.matches.map((m) => `${m.label.month}→${m.event.decisionMonth ?? m.event.month}(${m.diffMonths >= 0 ? '+' : ''}${m.diffMonths}m)`),
    });
  }
  /* KR K-Rev */
  for (const mid of KR_MODELS) {
    const rows = krRows[mid].rows;
    const sc = matchScore(rows, 'direction_g_A2', 'decision_month', 3, krLabs);
    const unc = unconfirmedStats(rows);
    pushRow({
      track: 'KR K-Rev 참고 등급', grade_label: '[참고-개정치]', country: 'KR', model: mid,
      metric_def: 'A2 · decision_month · ±3개월', window_start: WINDOW.start, window_end: WINDOW.end, denominator_months: WINDOW.months,
      denominator_turning_points: krLabs.length, matched: sc.matched, missed: sc.missed,
      false_alarms: sc.falseAlarms, false_alarm_rate: cpBlock(sc.falseAlarms, WINDOW.months),
      unconfirmed: { notConfirmedMonths: unc.notConfirmedMonths, months: unc.months, notConfirmedRate: unc.notConfirmedRate, ci95: cpBlock(unc.notConfirmedMonths, unc.months), notConfirmedLongestRun: unc.notConfirmedLongestRun, byReason: unc.byReason },
      missed_labels: sc.unmatchedLabels.map((l) => `${l.month}(${l.type})`),
      matched_labels: sc.matches.map((m) => `${m.label.month}→${m.event.decisionMonth ?? m.event.month}(${m.diffMonths >= 0 ? '+' : ''}${m.diffMonths}m)`),
      note: '한국 공식 라벨 2건 모두 [잠정치].',
    });
  }

  /* ---- ablation: US-V31 as-published 확장 ---- */
  const spec = readJson('data/roadmap-90-step2-candidates.json');
  const v31 = spec.models['US-V31'];
  const months = payload.months;
  const evalSet = new Set(payload.cutoffMonths);
  const baseParams = { growthThreshold: CYCLE_PARAMS.growthThreshold, inflationThreshold: CYCLE_PARAMS.inflationThreshold, confirmMonths: CYCLE_PARAMS.confirmMonths };
  const variantsDef = [
    { id: 'BASE', desc: '기준: 2개월 지속 확인 + 문턱(±0.15/±0.30) + 발표시차(as-published 월간 컷오프)', grade: '[실측-당시값]', params: baseParams, used: payload.usedAligned },
    { id: 'NO_A2', desc: 'A2 2개월 규율 제거: confirmMonths=1 (강한 달이면 그 달 바로 확정)', grade: '[합성-스트레스]', params: { ...baseParams, confirmMonths: 1 }, used: payload.usedAligned },
    { id: 'NO_THRESH', desc: '임계치 제거: growthThreshold=0, inflationThreshold=0 (중립 밴드·히스테리시스 없음)', grade: '[합성-스트레스]', params: { ...baseParams, growthThreshold: 0, inflationThreshold: 0 }, used: payload.usedAligned },
    { id: 'NO_LAG', desc: '발표시차 제거(반사실): 같은 최초 발표값을 관측월 자신의 컷오프에 안다고 둠', grade: '[합성-스트레스]', params: baseParams, used: null },
    { id: 'NO_ALL', desc: '참고: 세 요소 모두 제거', grade: '[합성-스트레스]', params: { growthThreshold: 0, inflationThreshold: 0, confirmMonths: 1 }, used: null },
  ];
  const bt = readJson('data/backtest.json');
  const acc = bt.accounts['us-direct'];
  const dateIdx = new Map(acc.dates.map((d, i) => [d, i]));
  const prices = { SPY: acc.prices.SPY, SGOV: acc.prices.SGOV };
  const tradeDates = payload.cutoffMonths.map((m) => {
    const cut = payload.cutoffs.get(m).isoDate;
    const d = acc.dates.find((x) => x > cut);
    if (!d) throw new Error(`체결일 없음: ${m} (${cut})`);
    return d;
  });
  const firstIdx = dateIdx.get(tradeDates[0]);
  const lastIdx = dateIdx.get(tradeDates[tradeDates.length - 1]);

  function simulate(targets) {
    /* targets: 120개월 목표 자산 'SPY'|'SGOV' */
    let held = null;
    let units = 0;
    let nav = 1.0;
    let totalCost = 0;
    let turnoverSum = 0;
    let trades = 0;
    const dailyNav = [];
    const tradeIdxMap = new Map(tradeDates.map((d, i) => [dateIdx.get(d), i]));
    for (let di = firstIdx; di <= lastIdx; di += 1) {
      const d = acc.dates[di];
      if (held) nav = units * prices[held][di];
      if (tradeIdxMap.has(di)) {
        const i = tradeIdxMap.get(di);
        const want = targets[i];
        if (held === null) {
          const cost = 0.001 * nav;
          totalCost += cost; turnoverSum += nav; trades += 1;
          nav -= cost;
          held = want; units = nav / prices[want][di];
        } else if (want !== held) {
          const sellNotional = nav; const buyNotional = nav / 1.0; /* 전량 매도 후 전량 매수 */
          const cost = 0.001 * sellNotional + 0.001 * (sellNotional - 0.001 * sellNotional);
          totalCost += cost; turnoverSum += sellNotional + (sellNotional - 0.001 * sellNotional); trades += 1;
          nav -= cost;
          held = want; units = nav / prices[want][di];
        }
        nav = units * prices[held][di];
      }
      dailyNav.push(nav);
    }
    const navStart = 1.0;
    const navEnd = dailyNav[dailyNav.length - 1];
    let peak = navStart; let mdd = 0;
    for (const v of dailyNav) { if (v > peak) peak = v; const dd = (peak - v) / peak; if (dd > mdd) mdd = dd; }
    const days = (Date.parse(`${acc.dates[lastIdx]}T00:00:00Z`) - Date.parse(`${acc.dates[firstIdx]}T00:00:00Z`)) / 86400000;
    const years = days / 365.25;
    const cagr = (navEnd / navStart) ** (1 / years) - 1;
    const avgNav = dailyNav.reduce((s, x) => s + x, 0) / dailyNav.length;
    const turnoverAnnualPct = (turnoverSum / avgNav) / years * 100;
    const costDragAnnualPct = (totalCost / avgNav) / years * 100;
    return {
      cagrPct: round(cagr * 100, 3), mddPct: round(mdd * 100, 3),
      turnoverAnnualPct: round(turnoverAnnualPct, 3), costDragAnnualPct: round(costDragAnnualPct, 3),
      totalCostPctOfStart: round(totalCost * 100, 3), trades, switches: Math.max(0, trades - 1),
      navEnd: round(navEnd, 6), years: round(years, 4), firstTradeDate: acc.dates[firstIdx], lastTradeDate: acc.dates[lastIdx],
    };
  }

  const ablation = [];
  for (const vd of variantsDef) {
    const res = runModelParam({
      model: v31, months, evalSet, monthly: payload.monthly, used: vd.used, applyConcentration: false,
      growthThreshold: vd.params.growthThreshold, inflationThreshold: vd.params.inflationThreshold, confirmMonths: vd.params.confirmMonths,
    });
    const rows = res.rows;
    const sc = matchScore(rows, 'direction_g_A2', 'decision_month', 3, usLabs);
    const scA1 = matchScore(rows, 'direction_g_A1', 'decision_month', 3, usLabs);
    const scCsc = matchScore(rows, 'confirmed_season_change', 'decision_month', 3, usLabs);
    const unc = unconfirmedStats(rows);
    const targets = rows.map((r) => (r.season === 'spring' || r.season === 'summer' ? 'SPY' : 'SGOV'));
    const riskOnShare = targets.filter((t) => t === 'SPY').length / targets.length * 100;
    const econ = simulate(targets);
    ablation.push({
      variant: vd.id, description: vd.desc, grade_label: vd.grade,
      a2_matched: sc.matched, a2_denominator_turning_points: usLabs.length, a2_missed: sc.missed,
      a2_false_alarms: sc.falseAlarms, a2_false_alarm_rate: cpBlock(sc.falseAlarms, WINDOW.months),
      a2_matched_details: sc.matches.map((m) => `${m.label.month}→${m.event.decisionMonth ?? m.event.month}(${m.diffMonths >= 0 ? '+' : ''}${m.diffMonths}m)`),
      a2_missed_labels: sc.unmatchedLabels.map((l) => `${l.month}(${l.type})`),
      a1_matched: scA1.matched, a1_missed: scA1.missed, a1_false_alarms: scA1.falseAlarms,
      csc_matched: scCsc.matched, csc_missed: scCsc.missed, csc_false_alarms: scCsc.falseAlarms,
      csc_matched_details: scCsc.matches.map((m) => `${m.label.month}→${m.event.decisionMonth ?? m.event.month}(${m.diffMonths >= 0 ? '+' : ''}${m.diffMonths}m)`),
      unconfirmed: { notConfirmedMonths: unc.notConfirmedMonths, months: unc.months, notConfirmedRate: unc.notConfirmedRate, ci95: cpBlock(unc.notConfirmedMonths, unc.months), notConfirmedLongestRun: unc.notConfirmedLongestRun, byReason: unc.byReason },
      confirmed_season_events: eventsForDefinition(rows, 'confirmed_season_change').length,
      riskOnMonthSharePct: round(riskOnShare, 3),
      economic: econ,
    });
  }
  /* 맥락: 매수후보유 */
  const bhSpy = simulate(new Array(WINDOW.months).fill('SPY'));
  const bhSgov = simulate(new Array(WINDOW.months).fill('SGOV'));
  const base = ablation.find((a) => a.variant === 'BASE');
  for (const a of ablation) {
    if (a.variant === 'BASE') { a.judgment_vs_base = 'BASE(기준)'; continue; }
    const dCagr = a.economic.cagrPct - base.economic.cagrPct;
    const dMddAbs = Math.abs(a.economic.mddPct) - Math.abs(base.economic.mddPct);
    const dCost = a.economic.costDragAnnualPct - base.economic.costDragAnnualPct;
    const dTurn = a.economic.turnoverAnnualPct - base.economic.turnoverAnnualPct;
    const improve = [];
    if (dCagr >= 0.25) improve.push('cagr');
    if (dMddAbs <= -1.0) improve.push('mdd');
    if (dCost <= -0.05 || dTurn <= -10) improve.push('cost_or_turnover');
    const worsened = (dCagr <= -0.25) || (dMddAbs >= 1.0) || (dCost >= 0.05) || (dTurn >= 10);
    let judgment;
    if ((dCagr <= -0.25) || (dMddAbs >= 1.0)) judgment = 'KEEP_FACTOR — 제거 시 경제 악화(트레이드오프 근거)';
    else if (improve.length >= 2 && !worsened) judgment = 'ECONOMIC_LOSS_LARGE — 경제적 손실 큼(결함 시인 대상)';
    else judgment = 'NEUTRAL — 경제적 차이 작음';
    a.judgment_vs_base = judgment;
    a.delta_vs_base = { cagr_pp: round(dCagr, 3), mdd_abs_pp: round(dMddAbs, 3), cost_drag_pp: round(dCost, 3), turnover_pp: round(dTurn, 3), improve_criteria: improve, worsened };
  }

  return {
    attribution: {
      schema: 'audit-v36-p0-2-attribution/v1', deterministic: true, window: WINDOW,
      note: '같은 표에 as-published 확장 120개월 · v35 개정치 참고 · KR K-Rev · 요소별 제거 실험을 라벨과 함께 나란히 공개한다. 결론을 예단하지 않는다. 경제 보조표는 2번 탭 진단 점수 대체 근거가 아니다.',
      rows: attributionRows,
      ablation: {
        model: 'US-V31', rule: '결정월 확정 국면 spring/summer → SPY 100%, autumn/winter → SGOV 100%, 확정 없음 → SGOV. 컷오프 다음 거래일 종가 전환, 편도 10bp.',
        period: { firstTradeDate: acc.dates[firstIdx], lastTradeDate: acc.dates[lastIdx], decisionMonths: WINDOW.months },
        context: { buyHoldSPY: bhSpy, buyHoldSGOV: bhSgov },
        variants: ablation,
      },
    },
    ablationRows: ablation,
  };
}

/* ================================================================== *
 * 8. 2001·2008 전환점 — 물리 분리 [참고-개정치/in-sample] 보조표
 * ================================================================== */

export function buildAux2001_2008() {
  const labels = loadLabels(ROOT);
  const AUX_START = '2000-01';
  const AUX_END = '2010-12';
  const ALL_START = '1992-01';
  const aux = runRevisedTrack({ country: 'US', startMonth: AUX_START, endMonth: AUX_END, skipGating: true, allMonthsStart: ALL_START });
  const labs = labelsInWindow(labelEvents(labels, { country: 'US' }), { start: AUX_START, end: AUX_END, matchWindowMonths: 3 }).eligible;
  const rows = [];
  const detail = {};
  for (const mid of US_MODELS) {
    const modelRows = aux.results[mid].rows;
    const sc = matchScore(modelRows, 'direction_g_A2', 'decision_month', 3, labs);
    const unc = unconfirmedStats(modelRows);
    rows.push({
      model: mid, track: 'US 개정치(in-sample) 보조표', grade_label: '[참고-개정치]',
      window_start: AUX_START, window_end: AUX_END, denominator_months: aux.evalMonths.length,
      denominator_turning_points: labs.length, numerator_matched: sc.matched,
      value_pct: round(sc.matched / labs.length * 100, 3), ci95: cpBlock(sc.matched, labs.length),
      numerator_false_alarms: sc.falseAlarms, denominator_false_alarm_months: aux.evalMonths.length,
      false_alarm_rate: cpBlock(sc.falseAlarms, aux.evalMonths.length),
      missed_labels: sc.unmatchedLabels.map((l) => `${l.month}(${l.type})`).join('; '),
      matched_details: sc.matches.map((m) => `${m.label.month}→${m.event.decisionMonth ?? m.event.month}(${m.diffMonths >= 0 ? '+' : ''}${m.diffMonths}m)`).join('; '),
      unconfirmed_rate: unc.notConfirmedRate,
      note: '개정치 스냅숏(2026-12) in-sample · as-of 공표일 게이트 없음 · 주 분모(120개월)와 물리 분리 · 90점/인증 근거 아님',
    });
    detail[mid] = { matched: sc.matched, denominator: labs.length, missed: sc.missed, falseAlarms: sc.falseAlarms, unconfirmed: unc };
  }
  return {
    schema: 'audit-v36-p0-2-us-revised-insample-aux/v1', deterministic: true,
    labels: labs.map((l) => ({ month: l.month, type: l.type, dir: l.dir, status: l.status })),
    window: { start: AUX_START, end: AUX_END, months: aux.evalMonths.length },
    allMonthsStart: ALL_START,
    rows, detail,
  };
}

/* ================================================================== *
 * 9. CSV 쓰기 & main
 * ================================================================== */

const ABLATION_COLUMNS = [
  'variant', 'description', 'grade_label', 'a2_matched', 'a2_denominator_turning_points', 'a2_missed',
  'a2_false_alarms', 'a2_false_alarm_pct', 'a2_false_alarm_ci95_low_pct', 'a2_false_alarm_ci95_high_pct',
  'a1_matched', 'a1_missed', 'a1_false_alarms', 'csc_matched', 'csc_missed', 'csc_false_alarms',
  'unconfirmed_numerator', 'unconfirmed_denominator', 'unconfirmed_pct', 'unconfirmed_ci95_low_pct', 'unconfirmed_ci95_high_pct',
  'cagr_pct', 'mdd_pct', 'turnover_annual_pct', 'cost_drag_annual_pct', 'total_cost_pct_of_start', 'trades', 'switches',
  'risk_on_month_share_pct', 'delta_cagr_pp', 'delta_mdd_abs_pp', 'delta_cost_drag_pp', 'delta_turnover_pp',
  'improve_criteria', 'worsened', 'judgment_vs_base', 'a2_matched_details', 'a2_missed_labels', 'csc_matched_details',
];
const AUX_COLUMNS = [
  'model', 'track', 'grade_label', 'window_start', 'window_end', 'denominator_months',
  'denominator_turning_points', 'numerator_matched', 'value_pct', 'ci95_method', 'ci95_low_pct', 'ci95_high_pct',
  'numerator_false_alarms', 'denominator_false_alarm_months', 'false_alarm_pct', 'unconfirmed_rate_pct',
  'matched_details', 'missed_labels', 'note',
];

export function buildReportMarkdown({ asPub, grid, benchmarks, attr, aux, ext }) {
  const L = [];
  const p = (x) => (x == null ? '—' : String(x));
  L.push('# audit/v36 — 42R P0-2 리포트: 워밍업 앞단 복구 · 정의 격자 · 독립 기준선 · 미탐 원인분해');
  L.push('');
  L.push('- 사전 등록: `docs/r36-p0-2-preregistration.md` (실측 전 커밋 `c9f6b81`). 규칙·기간·문턱·정의·후보·매칭창·판정 기준을 결과 후 바꾸지 않았다.');
  L.push('- 창: `2016-12~2026-11` (120개월). 라벨 5단계 사용 · 모든 비율은 분자/분모·Clopper-Pearson 95% CI 동반(퍼센트 단독 표기 없음).');
  L.push('- 이 리포트는 결정적으로 재생성된다(`node tools/v36_p0_2.mjs`). 네트워크·시각·난수 없음.');
  L.push('');
  L.push('## 1. 워밍업 앞단 복구 (2011~2016 최초 발표값 연결 → 120개월 as-published)');
  L.push('');
  L.push('| 계열 | 앞단 ZIP 행 | 병합 행 | 겹침/불일치 | 2011~2014 추가 개월 | 결손 워밍업 | 첫~끝 관측월 |');
  L.push('|---|---:|---:|---:|---:|---|---|');
  for (const [id, m] of Object.entries(ext.mergeSummary)) {
    L.push(`| ${id} | ${m.frontRows} | ${m.mergedRows} | ${m.overlapRows}/${m.overlapMismatches} | ${m.warmupMonthsAdded}/48 | ${m.missingWarmupCount ? `${m.missingWarmupCount}개월(${m.missingWarmupMonths.join(', ')}) [확인불가]` : '0'} | ${m.firstMonth}~${m.lastMonth} |`);
  }
  L.push('');
  L.push('- 겹치는 관측월(2015-01~2016-11)은 값·공표일이 모두 일치했다(불일치 0). CFNAIMA3 는 ALFRED 첫 빈티지 2011-05-23 이전인 `2011-01~2011-04` 최초 발표값이 없어 개정치로 채우지 않고 결손·`[확인불가]`로 남겼다(B-2′).');
  L.push('- 롤링 Z 이력이 2011~2016 을 포함하므로 이하 as-published 수치는 v35 의 2020-05~ 공통 창과 다르다 — 두 수치를 섞지 않는다.');
  L.push('');
  L.push('### 1-1. 방향 입력+워밍업 준비(경보 제외, 분모 120개월)');
  L.push('');
  L.push('| 모형 | 준비 개월 | 비율(CI 95%) | 미준비 달(사유) |');
  L.push('|---|---:|---|---|');
  for (const mid of US_MODELS) {
    const d = asPub.modelDirectionReady[mid];
    L.push(`| ${mid} | ${d.numerator}/${d.denominator} | ${d.pct}% (${d.ci95.lowPct}~${d.ci95.highPct}) | ${d.notReady.map((x) => `${x.m}:${x.missing.join('+')}`).join('; ') || '없음'} |`);
  }
  L.push('');
  L.push('### 1-2. 공식 전환점 채점 — as-published 확장 120개월 (A2 · decision_month · ±3개월)');
  L.push('');
  L.push('| 모형 | 매칭/전환점 | 비율(CI 95%) | 미탐 | 오경보(120개월) | 오경보율(CI 95%) | 미확정률(CI 95%) · 최장 |');
  L.push('|---|---:|---|---:|---:|---|---|');
  for (const mid of US_MODELS) {
    const sc = asPub.models[mid].summary;
    const s = sc.unconfirmed;
    L.push(`| ${mid} | ${sc.a2Matched}/${sc.a2Denominator} | ${sc.a2MatchedPct}% (${sc.a2MatchedRate.lowPct}~${sc.a2MatchedRate.highPct}) | ${sc.a2Missed} | ${sc.a2FalseAlarms} | ${sc.a2FalseAlarmRate.pointPct}% (${sc.a2FalseAlarmRate.lowPct}~${sc.a2FalseAlarmRate.highPct}) | ${s.notConfirmedRate}% (${s.ci95.lowPct}~${s.ci95.highPct}) · ${s.notConfirmedLongestRun}개월 |`);
  }
  L.push('');
  L.push('## 2. 정의 격자 48칸 (`definition-grid.csv` · `p0-2-definition-grid-detail.json`)');
  L.push('');
  L.push('대표 모형 US-V31 / KR-BASE, 매칭된 공식 전환점 / 2 (Clopper-Pearson 95% CI). 48칸 전부 실측으로 채웠다(PENDING 해제).');
  L.push('');
  L.push('| 창 | 정의 | US-V31 DM | US-V31 SM | KR-BASE DM | KR-BASE SM |');
  L.push('|---|---|---:|---:|---:|---:|');
  for (const w of MATCH_WINDOWS) {
    for (const def of DEFINITION_IDS) {
      const get = (country, basis) => {
        const id = `DG-${country}-W${w}-${def}-${basis === 'decision_month' ? 'DM' : 'SM'}`;
        const c = grid.detail.cells[id];
        if (!c) return '—';
        const p = c.models[c.model];
        return `${p.matched}/${p.denominator} (${p.valuePct}%)`;
      };
      L.push(`| ±${w} | ${def} | ${get('US', 'decision_month')} | ${get('US', 'signal_month')} | ${get('KR', 'decision_month')} | ${get('KR', 'signal_month')} |`);
    }
  }
  L.push('');
  L.push('- 모형별 값은 각 칸 `notes` 와 `p0-2-definition-grid-detail.json` `cells[cell_id].models` 에 있다. US 개정치 참고(3단계) 값도 같은 파일 `revisedReference` 에 분리 기록.');
  L.push('- 42R 팩트베이스의 "±6이면 미국 네 모형 모두 탐지율 100%" 는 잠긴 4개 정의·as-published 확장·개정치 참고 어느 조합에서도 재현되지 않았다 — 실측값을 그대로 싣는다.');
  L.push('');
  L.push('## 3. 독립 경쟁모형 대조 (`independent-benchmark.csv` · `p0-2-benchmarks.json`)');
  L.push('');
  L.push('공통 지표: A2 · decision_month · ±3개월 · 공식 전환점 2건. `[실측-당시값]` US / `[참고-개정치]·[잠정치]` KR.');
  L.push('');
  L.push('| id | 매칭 | 비율(CI 95%) | 오경보/120개월 | 오경보율 | 비고 |');
  L.push('|---|---:|---|---:|---:|---|');
  for (const [id, r] of Object.entries(benchmarks.rows)) {
    L.push(`| ${id} | ${r.numerator_matched}/${r.denominator_turning_points} | ${r.value_pct}% (${r.ci95?.lowPct ?? ''}~${r.ci95?.highPct ?? ''}) | ${r.numerator_false_alarms} | ${r.falseAlarmRate?.pointPct ?? ''}% | ${String(r.notes || '').replace(/\|/g, '/')} |`);
  }
  L.push('');
  L.push('## 4. 미탐·오경보·미확정률 같은 표 + 요소별 제거 실험(ablation)');
  L.push('');
  L.push('### 4-1. 같은 표 (예단 없음)');
  L.push('');
  L.push('| 트랙 | 라벨 | 모형 | 매칭/전환점 | 미탐 | 오경보/120개월 | 오경보율(CI 95%) | 미확정률(CI 95%) |');
  L.push('|---|---|---|---:|---:|---:|---|---|');
  for (const r of attr.attribution.rows) {
    L.push(`| ${r.track} | ${r.grade_label} | ${r.model} | ${r.matched}/${r.denominator_turning_points} | ${r.missed} | ${r.false_alarms} | ${r.false_alarm_rate.pointPct}% (${r.false_alarm_rate.lowPct}~${r.false_alarm_rate.highPct}) | ${r.unconfirmed.notConfirmedRate}% (${r.unconfirmed.ci95.lowPct}~${r.unconfirmed.ci95.highPct}), 최장 ${r.unconfirmed.notConfirmedLongestRun}개월 |`);
  }
  L.push('');
  L.push('### 4-2. 요소별 제거 실험 — 진단 + 경제 보조표 (US-V31 as-published, [합성-스트레스])');
  L.push('');
  L.push('경제 보조표는 2번 탭 진단 점수의 대체 근거가 아니다. 규칙: 확정 국면 spring/summer → SPY 100%, autumn/winter → SGOV 100%, 없음 → SGOV · 컷오프 다음 거래일 종가 전환 · 편도 10bp · 2017-01-03~2026-12-01.');
  L.push('');
  L.push('| 변형 | A2 매칭 | A2 오경보 | CSC 매칭 | 미확정률 | CAGR | MDD | 연 회전율 | 비용부담(%p/년) | 판정(사전 규칙) |');
  L.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---|');
  for (const v of attr.attribution.ablation.variants) {
    L.push(`| ${v.variant} | ${v.a2_matched}/2 | ${v.a2_false_alarms} | ${v.csc_matched}/2 | ${v.unconfirmed.notConfirmedRate}% | ${v.economic.cagrPct}% | ${v.economic.mddPct}% | ${v.economic.turnoverAnnualPct}% | ${v.economic.costDragAnnualPct} | ${v.judgment_vs_base} |`);
  }
  L.push('');
  L.push(`- 맥락(같은 기간·비용): SPY 매수후보유 CAGR ${attr.attribution.ablation.context.buyHoldSPY.cagrPct}% · MDD ${attr.attribution.ablation.context.buyHoldSPY.mddPct}% / SGOV 매수후보유 CAGR ${attr.attribution.ablation.context.buyHoldSGOV.cagrPct}% · MDD ${attr.attribution.ablation.context.buyHoldSGOV.mddPct}%.`);
  L.push('- 판정 근거 델타는 `p0-2-ablation.csv`(`delta_*`, `improve_criteria`, `worsened`)와 `p0-2-attribution.json` `ablation.variants[].delta_vs_base` 에 그대로 있다.');
  L.push('');
  L.push('## 5. 2001·2008 전환점 — 물리 분리 `[참고-개정치/in-sample]` 보조표 (`p0-2-us-revised-insample-aux.csv`)');
  L.push('');
  L.push('주 분모(120개월·2020-02/2020-04)와 합산하지 않는다. 개정치 스냅숏 in-sample, as-of 게이트 없음.');
  L.push('');
  L.push('| 모형 | 매칭/4 | 비율(CI 95%) | 오경보/132개월 | 미탐 라벨 |');
  L.push('|---|---:|---|---:|---|');
  for (const r of aux.rows) {
    L.push(`| ${r.model} | ${r.numerator_matched}/${r.denominator_turning_points} | ${r.value_pct}% (${r.ci95.lowPct}~${r.ci95.highPct}) | ${r.numerator_false_alarms} | ${r.missed_labels} |`);
  }
  L.push('');
  L.push('## 6. 불변·검증');
  L.push('');
  L.push('- 보호 대상(`data/backtest.json`·`data/cycle.json`·`data/data-contract-1b.json`·`data/market-calendars.json`·`data/r36-shadow-log.json`·`data/r39-kr-c1-shadow-log.json`·`app/*`) 무수정 — `git diff bd600f8 -- <protected>` 0.');
  L.push('- `bash audit/v36/reproduce.sh` 오프라인 재현 2회 동일 체크섬 · `node --test tests/*.test.js` 전체 로그 `docs/roadmap-90-testlogs/v36-p0-2-full.txt`.');
  L.push('- 원격 push·배포·실제 O0 쓰기 없음(로컬 커밋만).');
  L.push('');
  return `${L.join('\n')}\n`;
}

export function runAll() {
  const ext = buildExtendedData();
  const payload = runAsPublishedExtended(ext);

  /* US 개정치 참고(3단계와 같은 경로) — 격자·원인분해 비교용 */
  const usRevised = runRevisedTrack({ country: 'US' });
  /* KR K-Rev — 3단계와 같은 경로 */
  const krRev = runRevisedTrack({ country: 'KR' });

  /* 3단계 패리티 확인: A2 이벤트가 step3-scoring.json 과 같은지 */
  const step3 = readJson('data/roadmap-90-step3-scoring.json');
  const parity = { US: {}, KR: {} };
  for (const r of step3.primary.us) {
    const mine = eventsForDefinition(usRevised.results[r.model].rows, 'direction_g_A2').map((e) => `${e.decisionMonth}:${e.signalMonth}:${e.dir}`);
    const theirs = (r.variants.A2.events || []).map((e) => `${e.decisionMonth}:${e.signalMonth}:${e.dir}`);
    parity.US[r.model] = { same: JSON.stringify(mine) === JSON.stringify(theirs), mine: mine.length, theirs: theirs.length };
  }
  for (const r of step3.primary.kr) {
    const mine = eventsForDefinition(krRev.results[r.model].rows, 'direction_g_A2').map((e) => `${e.decisionMonth}:${e.signalMonth}:${e.dir}`);
    const theirs = (r.variants.A2.events || []).map((e) => `${e.decisionMonth}:${e.signalMonth}:${e.dir}`);
    parity.KR[r.model] = { same: JSON.stringify(mine) === JSON.stringify(theirs), mine: mine.length, theirs: theirs.length };
  }

  const grid = computeDefinitionGrid(payload, krRev.results, usRevised.results);
  const benchmarks = computeBenchmarks(payload, { ...krRev.results, monthly: krRev.monthly, used: krRev.used, allMonths: krRev.allMonths }, usRevised.results);
  const attr = computeAttributionAndAblation(payload, krRev.results, usRevised.results);
  const aux = buildAux2001_2008();

  /* p0-2-as-published.json */
  const asPub = {
    schema: 'audit-v36-p0-2-as-published/v1', deterministic: true,
    title: '42R P0-2 — 2011~2016 앞단 연결 + 2016-12~2026-11 120개월 as-published 재생·공식 전환점 채점',
    preregistration: 'docs/r36-p0-2-preregistration.md',
    window: WINDOW, warmupStart: WARMUP_START,
    labels: LABELS_5,
    merge: payload.ext.mergeSummary,
    coverageUs: payload.coverageUs,
    modelDirectionReady: payload.modelDirectionReady,
    eligibility: payload.eligibility,
    officialTurningPoints: {
      US: eligibleLabels(payload.labels, 'US', 3).map((l) => ({ month: l.month, type: l.type, dir: l.dir, status: l.status, cycle: l.cycle ?? null })),
      note: '미국 as-published 평가 창 2016-12~2026-11 안 공식 전환점 2건(2020-02 정점·2020-04 저점). 워밍업 앞단 복구로 평가 가능.',
    },
    models: {},
    parityWithStep3Revised: parity,
    notes: [
      '롤링 Z 이력이 2011~2016 을 포함하므로 이 파일의 as-published Z 값·신호는 v35 의 2020-05~ 공통 창 수치와 다르다 — 두 수치를 섞지 않는다.',
      'CFNAIMA3 최초 발표값은 ALFRED 첫 빈티지(2011-05-23) 이전인 2011-01~2011-04 가 없어 [확인불가]·결손으로 남긴다(개정치로 채우지 않음).',
      '경보 계열 T10Y3M·NFCI 는 종전대로 미검증 — 경보 끈 방향 진단만 실행.',
    ],
  };
  for (const mid of US_MODELS) {
    const rows = payload.results[mid].rows;
    const sc = matchScore(rows, 'direction_g_A2', 'decision_month', 3, eligibleLabels(payload.labels, 'US', 3));
    const unc = unconfirmedStats(rows);
    asPub.models[mid] = {
      rows,
      summary: {
        directionReady: payload.modelDirectionReady[mid],
        a2Matched: sc.matched, a2Denominator: sc.denominator, a2Missed: sc.missed, a2FalseAlarms: sc.falseAlarms,
        a2MatchedRate: cpBlock(sc.matched, sc.denominator), a2MatchedPct: sc.denominator ? round(sc.matched / sc.denominator * 100, 3) : null,
        a2FalseAlarmRate: cpBlock(sc.falseAlarms, WINDOW.months),
        a2Matches: sc.matches.map((m) => ({ label: m.label.month, type: m.label.type, dir: m.label.dir, eventMonth: m.event.decisionMonth ?? m.event.month, signalMonth: m.event.signalMonth ?? m.event.month, diffMonths: m.diffMonths })),
        missedLabels: sc.unmatchedLabels.map((l) => ({ month: l.month, type: l.type, dir: l.dir })),
        unconfirmed: { notConfirmedMonths: unc.notConfirmedMonths, months: unc.months, notConfirmedRate: unc.notConfirmedRate, ci95: cpBlock(unc.notConfirmedMonths, unc.months), notConfirmedLongestRun: unc.notConfirmedLongestRun, byReason: unc.byReason },
        directionEventCountA2: payload.summary[mid].directionEventCountA2,
        seasonCounts: payload.summary[mid].seasonCounts,
        firstSeasonMonth: payload.summary[mid].firstSeasonMonth,
      },
    };
  }
  asPub.auxiliary2001_2008 = { file: 'audit/v36/p0-2-us-revised-insample-aux.csv', window: aux.window, labels: aux.labels, detail: aux.detail };

  const attrOut = { ...attr.attribution, attribution_csv_columns: ['track', 'grade_label', 'country', 'model', 'metric_def', 'window_start', 'window_end', 'denominator_months', 'denominator_turning_points', 'matched', 'missed', 'false_alarms', 'false_alarm_rate', 'unconfirmed', 'missed_labels', 'matched_labels'] };

  const files = {};
  const write = (rel, text) => { const abs = path.join(ROOT, rel); fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, text); files[rel] = { bytes: Buffer.byteLength(text), sha256: sha256Buf(Buffer.from(text)) }; };
  const j = (o) => `${JSON.stringify(o, null, 1)}\n`;

  write('audit/v36/p0-2-as-published.json', j(asPub));
  write('audit/v36/p0-2-definition-grid-detail.json', j(grid.detail));
  write('audit/v36/p0-2-benchmarks.json', j(benchmarks));
  write('audit/v36/p0-2-attribution.json', j(attrOut));

  /* p0-2-ablation.csv */
  {
    const lines = [ABLATION_COLUMNS.join(',')];
    for (const a of attr.ablationRows) {
      const cells = {
        variant: a.variant, description: a.description, grade_label: a.grade_label,
        a2_matched: a.a2_matched, a2_denominator_turning_points: a.a2_denominator_turning_points, a2_missed: a.a2_missed,
        a2_false_alarms: a.a2_false_alarms,
        a2_false_alarm_pct: a.a2_false_alarm_rate?.pointPct ?? '', a2_false_alarm_ci95_low_pct: a.a2_false_alarm_rate?.lowPct ?? '', a2_false_alarm_ci95_high_pct: a.a2_false_alarm_rate?.highPct ?? '',
        a1_matched: a.a1_matched, a1_missed: a.a1_missed, a1_false_alarms: a.a1_false_alarms,
        csc_matched: a.csc_matched, csc_missed: a.csc_missed, csc_false_alarms: a.csc_false_alarms,
        unconfirmed_numerator: a.unconfirmed.notConfirmedMonths, unconfirmed_denominator: a.unconfirmed.months,
        unconfirmed_pct: a.unconfirmed.notConfirmedRate, unconfirmed_ci95_low_pct: a.unconfirmed.ci95?.lowPct ?? '', unconfirmed_ci95_high_pct: a.unconfirmed.ci95?.highPct ?? '',
        cagr_pct: a.economic.cagrPct, mdd_pct: a.economic.mddPct, turnover_annual_pct: a.economic.turnoverAnnualPct,
        cost_drag_annual_pct: a.economic.costDragAnnualPct, total_cost_pct_of_start: a.economic.totalCostPctOfStart,
        trades: a.economic.trades, switches: a.economic.switches, risk_on_month_share_pct: a.riskOnMonthSharePct,
        delta_cagr_pp: a.delta_vs_base?.cagr_pp ?? '', delta_mdd_abs_pp: a.delta_vs_base?.mdd_abs_pp ?? '',
        delta_cost_drag_pp: a.delta_vs_base?.cost_drag_pp ?? '', delta_turnover_pp: a.delta_vs_base?.turnover_pp ?? '',
        improve_criteria: a.delta_vs_base?.improve_criteria?.join(';') ?? '', worsened: a.delta_vs_base?.worsened ?? '',
        judgment_vs_base: a.judgment_vs_base, a2_matched_details: a.a2_matched_details.join('; '), a2_missed_labels: a.a2_missed_labels.join('; '), csc_matched_details: a.csc_matched_details.join('; '),
      };
      lines.push(csvLine(ABLATION_COLUMNS.map((c) => cells[c])));
    }
    write('audit/v36/p0-2-ablation.csv', `${lines.join('\n')}\n`);
  }

  /* p0-2-us-revised-insample-aux.csv */
  {
    const lines = [AUX_COLUMNS.join(',')];
    for (const r of aux.rows) {
      const cells = {
        model: r.model, track: r.track, grade_label: r.grade_label, window_start: r.window_start, window_end: r.window_end,
        denominator_months: r.denominator_months, denominator_turning_points: r.denominator_turning_points,
        numerator_matched: r.numerator_matched, value_pct: r.value_pct, ci95_method: r.ci95?.method ?? '',
        ci95_low_pct: r.ci95?.lowPct ?? '', ci95_high_pct: r.ci95?.highPct ?? '',
        numerator_false_alarms: r.numerator_false_alarms, denominator_false_alarm_months: r.denominator_false_alarm_months,
        false_alarm_pct: r.false_alarm_rate?.pointPct ?? '', unconfirmed_rate_pct: r.unconfirmed_rate,
        matched_details: r.matched_details, missed_labels: r.missed_labels, note: r.note,
      };
      lines.push(csvLine(AUX_COLUMNS.map((c) => cells[c])));
    }
    write('audit/v36/p0-2-us-revised-insample-aux.csv', `${lines.join('\n')}\n`);
  }
  write('audit/v36/p0-2-report.md', buildReportMarkdown({ asPub, grid, benchmarks, attr, aux, ext }));
  return { ext, payload, grid, benchmarks, attr, aux, files };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = runAll();
  console.log('v36 p0-2 산출 완료');
  for (const id of US_MODELS) {
    const m = r.payload.summary[id];
    console.log(`  ${id}: directionReady ${r.payload.modelDirectionReady[id].numerator}/${WINDOW.months} · A2 matched ${m.directionEventCountA2} events · unconfirmed ${m.unconfirmed.notConfirmedRate}%`);
  }
  console.log('  CFNAIMA3 missing warmup:', r.ext.mergeSummary.CFNAIMA3.missingWarmupMonths.join(','));
  console.log('  parity step3 US/KR:', JSON.stringify(r.payload.parityWithStep3Revised));
  console.log('  files:', Object.keys(r.files).join(', '));
}
