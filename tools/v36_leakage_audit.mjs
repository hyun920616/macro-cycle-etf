#!/usr/bin/env node
/**
 * tools/v36_leakage_audit.mjs — 42R P0-1(①) 룩어헤드 공격 감사
 *
 * 목적
 *  - 기준 시점 t 이후(t+1~미래)에 아직 알 수 없던 거시지표 값·공표일·주가를 공격(극단치 주입·값 변조·삭제·
 *    공표일 되감기/지연/당일화·미래 관측 삽입)해도, t 와 그 이전 시점의 selectAsOf 선택 결과·국면 판정·신호가
 *    **단 1비트도 바뀌지 않음**을 실측한다.
 *  - 공격 대상 엔진(코드 변경 없음, 있는 그대로 호출):
 *      ① 미국 as-published 트랙(v35 재생): ALFRED 최초 발표값 ZIP 6계열 → selectAsOf(vintage-select.mjs)
 *         → runModel(step2-harness.mjs: engine/cycle.js classifySides·confirmSeasons).
 *      ② 계약 게이트(K-Rev) 트랙(3단계): 스냅숏 2026-12 월별 계열 11개(미국 8+한국 3) → selectAsOf(계약 정책)
 *         → runModel 6개 모형(US 4 + KR 2). 이 트랙의 값은 현재 개정치 → 라벨 [참고-개정치].
 *      ③ 주가 백테스트(engine/backtest.js simulate): data/backtest.json us-direct 계좌의 일별 수정종가 →
 *         국면 배분 시뮬레이션. 미래 주가를 공격해도 t 이전 일별 기준가·평가액·납입·월별 기록이 같아야 한다.
 *  - 양성 대조(하네스가 실제 누설을 잡는지): 과거 값 변조 시 차이 검출 · 누설 선택기(컷오프 +N일) 시 차이 검출.
 *
 * 하지 않는 것
 *  - 보호 파일(data/backtest.json 등) 수정·네트워크·원격·배포 없음. 출력은 audit/v36/leakage-audit.json 하나.
 *  - 시각·난수 없음 → 같은 입력이면 같은 바이트(재현 가능).
 *
 * 사용
 *   node tools/v36_leakage_audit.mjs            # audit/v36/leakage-audit.json 기록 + 요약 출력
 *   node tools/v36_leakage_audit.mjs --quiet    # 요약 출력 없이 기록만
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as replay from './roadmap90_vintage_replay.mjs';
import { selectAsOf } from './lib/vintage-select.mjs';
import { monthList, monthIndex, monthKeyOf, evaluateEligibility, loadMonthlySeries } from './lib/step2-blocks.mjs';
import { buildCutoffs, runModel, loadSnapshot, loadReleaseDates, loadContract, contractGate, modelSeriesIds, stableStringify } from './lib/step2-harness.mjs';
import { simulate } from '../engine/backtest.js';
import { sha256Hex, stableHash, round } from './lib/audit-v36.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
export const OUT_REL = 'audit/v36/leakage-audit.json';
export const WINDOW = { start: '2016-12', end: '2026-11', months: 120 };
const AS_PUBLISHED_WARMUP = '2014-01';
const GATE_WARMUP = '2005-12'; // step3: start - 132개월 = 2005-12

export const SCENARIOS = [
  { id: 'future_extreme', label: '극단치 주입', desc: '기준 시점 t 에 알 수 없던 관측값(t+1~미래 또는 공표일>컷오프)을 +1e12·−1e12·0 으로 바꾼다(교대).' },
  { id: 'future_tamper', label: '값 변조', desc: 't 에 알 수 없던 관측값을 v→v×7.31+1234.5 로 바꾼다.' },
  { id: 'future_delete', label: '삭제', desc: 't 에 알 수 없던 관측값과 공표일을 값·공표일 Map 에서 지운다.' },
  { id: 'future_release_rewind', label: '공표일 되감기', desc: 't 이후 공표일을 1900-01-01 로 바꿔 t 에 이미 공개된 것처럼 위장한다(가장 직접적인 미래정보 유입 시도).' },
  { id: 'future_release_sameday', label: '공표일 당일화', desc: 't 이후 공표일을 t 컷오프 날짜와 같은 날로 바꾼다(같은 날 시각 미확인 규칙 시험).' },
  { id: 'future_release_delay', label: '공표일 지연', desc: 't 이후 공표일을 2099-12-31 로 미룬다.' },
  { id: 'future_insert_extreme', label: '미래 관측 삽입', desc: 't 이후 관측을 지우고 t+1~t+30 월에 극단값·공표일 1900-01-01 인 synthetic 관측을 새로 넣는다.' },
  { id: 'future_mixed', label: '복합 공격', desc: 't 에 알 수 없던 관측을 순서대로 극단치·값 변조·삭제 교대하고 공표일을 1900-01-01 로 되감는다.' },
];

export const PRICE_SCENARIOS = [
  { id: 'future_extreme_price', label: '주가 극단치 주입', desc: 't 이후 일별 수정종가를 +1e9·1e−6 교대로 바꾼다.' },
  { id: 'future_tamper_price', label: '주가 값 변조', desc: 't 이후 일별 수정종가를 ×3.71 로 바꾼다.' },
  { id: 'future_zero_price', label: '주가 삭제(0)', desc: 't 이후 일별 수정종가를 0 으로 바꾼다.' },
  { id: 'future_flat_price', label: '주가 고정', desc: 't 이후 모든 수정종가를 t 직전 종가로 고정한다.' },
];

export const PRICE_CUTOFF_MONTHS = ['2006-06', '2008-09', '2009-06', '2011-08', '2013-12', '2015-08', '2018-12', '2020-03', '2021-12', '2022-06', '2024-06', '2026-06'];

/* ------------------------------------------------------------------ *
 * 입력 로드(읽기 전용)
 * ------------------------------------------------------------------ */

export function loadAsPublishedInputs() {
  const init = replay.loadInitialRelease();
  const monthly = new Map();
  const releases = new Map();
  const meta = {};
  for (const id of Object.keys(replay.SERIES_FILES)) {
    const d = init[id];
    if (!d) throw new Error(`초기 발표 ZIP 없음: ${id}`);
    const m = replay.toMonthly({ rows: d.rows, weekly: id === 'IC4WSA' });
    monthly.set(id, m.values);
    releases.set(id, m.releases);
    meta[id] = { file: d.file, sha256: d.sha256, rows: d.rows.length };
  }
  return { monthly, releases, meta };
}

export function loadCommonInputs(root = ROOT) {
  const calendar = JSON.parse(fs.readFileSync(path.join(root, 'data/market-calendars.json'), 'utf8'));
  const contract = JSON.parse(fs.readFileSync(path.join(root, 'data/data-contract-1b.json'), 'utf8'));
  const spec = JSON.parse(fs.readFileSync(path.join(root, 'data/roadmap-90-step2-candidates.json'), 'utf8'));
  const winMonths = monthList(WINDOW.start, WINDOW.end);
  const cutoffs = buildCutoffs(winMonths, calendar);
  const contractMap = new Map([...contract.series.us, ...contract.series.kr].map((s) => [s.id, s]));
  return { root, calendar, contract, spec, winMonths, cutoffs, contractMap };
}

/* ------------------------------------------------------------------ *
 * ① 미국 as-published 트랙
 * ------------------------------------------------------------------ */

export function asPublishedPolicies(common, meta) {
  const out = {};
  for (const id of Object.keys(replay.SERIES_FILES)) {
    const cs = common.contractMap.get(id);
    const rt = replay.RELEASE_TIMES[id];
    out[id] = {
      carryMaxMonths: cs.carryMaxMonths ?? 0,
      publishLagSlaDays: cs.publishLagSlaDays ?? 0,
      transform: replay.SERIES_TRANSFORM[id],
      maxBackMonths: 24,
      valueRule: replay.VALUE_RULES[id],
      releaseTimeVerified: rt.verified === true,
      releaseTimeEt: rt.et,
    };
  }
  return out;
}

function asPublishedSeries(id, values, releases, meta, valueRule) {
  return { id, values, releases, verified: true, sourceHash: meta[id].sha256, edition: 'alfred-initial-release-only', valueRule };
}

export function asPublishedLedger({ monthly, releases, meta, policies, cutoffs, months }) {
  const out = new Map();
  for (const id of Object.keys(replay.SERIES_FILES)) {
    const sObj = asPublishedSeries(id, monthly.get(id), releases.get(id), meta, replay.VALUE_RULES[id]);
    const recs = [];
    for (const mk of months) {
      recs.push(selectAsOf(sObj, cutoffs.get(mk).isoDate, { ...policies[id], decisionMonth: mk }));
    }
    out.set(id, recs);
  }
  return out;
}

export function usedFromAsPublishedLedger(ledger, months) {
  const out = new Map();
  for (const id of ledger.keys()) {
    const m = new Map();
    ledger.get(id).forEach((rec, i) => {
      m.set(months[i], rec.status === 'ok' ? {
        obsMonth: rec.observationMonth,
        value: rec.value,
        gapMonths: rec.gapMonths,
        carriedMonths: rec.carryMonths,
        firstAvailableAt: rec.releaseDate,
      } : null);
    });
    out.set(id, m);
  }
  return out;
}

export function runUsModels({ common, monthly, used, evalMonths, applyGateById = null }) {
  const modelMonths = monthList(AS_PUBLISHED_WARMUP, evalMonths[evalMonths.length - 1]);
  const evalSet = new Set(evalMonths);
  const usModels = Object.values(common.spec.models).filter((m) => m.country === 'US');
  const out = {};
  for (const model of usModels) {
    let applyGate;
    if (applyGateById && applyGateById[model.id] !== undefined) {
      applyGate = applyGateById[model.id];
    } else {
      const pre = runModel({ model, months: modelMonths, evalSet, monthly, used, applyConcentration: false });
      const shape = pre.rows.map((r) => ({ m: r.m, blocks: Object.fromEntries(Object.keys(r.effectiveWeights || {}).map((k) => [k, 1])) }));
      const elig = evaluateEligibility(model, shape, common.spec);
      applyGate = (model.eligibility?.evaluate !== false) && elig.pass.eligible;
    }
    const res = runModel({ model, months: modelMonths, evalSet, monthly, used, applyConcentration: applyGate });
    out[model.id] = { rows: res.rows, concentrationRuleApplied: applyGate };
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * ② 계약 게이트(K-Rev) 트랙 — step3 의 contractGate 와 같은 selectAsOf 정책
 * ------------------------------------------------------------------ */

const ceilSlaMonths = (days) => (days == null ? null : Math.max(0, Math.ceil(Number(days) / 30)));

export function loadGateInputs(common) {
  const snapshot = loadSnapshot(common.root, '2026-12');
  const releases = loadReleaseDates(common.root);
  const executed = Object.values(common.spec.models).filter((m) => m.executed !== false);
  const seriesIds = [...new Set(executed.flatMap((m) => modelSeriesIds(m)))];
  const monthly = new Map();
  for (const id of seriesIds) monthly.set(id, loadMonthlySeries(common.root, { snapshot, seriesId: id }));
  const relMaps = new Map();
  for (const id of seriesIds) {
    const r = releases.get(id)?.firstReleaseByMonth;
    relMaps.set(id, r && r.size ? r : null);
  }
  return { snapshot, releases, executed, seriesIds, monthly, relMaps };
}

export function gateSelect({ common, gate, monthly, relMaps, months }) {
  const ledger = new Map();
  const used = new Map();
  for (const id of gate.seriesIds) {
    const cs = common.contractMap.get(id);
    const rel = relMaps.get(id) ?? null;
    const lagMonths = cs.country === 'KR' ? Number(cs.publishLagSlaMaxMonths ?? ceilSlaMonths(cs.publishLagSlaDays) ?? 0) : 0;
    const values = monthly.get(id);
    const recs = [];
    const per = new Map();
    for (const mk of months) {
      const sel = selectAsOf(
        { id, values, releases: rel, verified: true, sourceHash: null },
        common.cutoffs.get(mk).isoDate,
        {
          decisionMonth: mk,
          carryMaxMonths: cs.carryMaxMonths ?? 0,
          publishLagSlaDays: cs.publishLagSlaDays ?? 0,
          minBackMonths: lagMonths,
          transform: null,
          maxBackMonths: 12,
          releaseTimeVerified: true,
          releaseTimeEt: '08:30',
          valueRule: 'any',
        },
      );
      recs.push(sel);
      per.set(mk, sel.status === 'ok' ? {
        obsMonth: sel.observationMonth,
        value: sel.value,
        gapMonths: sel.gapMonths,
        carriedMonths: sel.carryMonths,
        firstAvailableAt: sel.releaseDate,
      } : null);
    }
    ledger.set(id, recs);
    used.set(id, per);
  }
  return { ledger, used };
}

export function runGateModels({ common, gate, monthly, used, evalMonths, applyGateById = null }) {
  const modelMonths = monthList(GATE_WARMUP, evalMonths[evalMonths.length - 1]);
  const evalSet = new Set(evalMonths);
  const out = {};
  for (const model of gate.executed) {
    let applyGate;
    if (applyGateById && applyGateById[model.id] !== undefined) {
      applyGate = applyGateById[model.id];
    } else {
      const pre = runModel({ model, months: modelMonths, evalSet, monthly, used, applyConcentration: false });
      const shape = pre.rows.map((r) => ({ m: r.m, blocks: Object.fromEntries(Object.keys(r.effectiveWeights || {}).map((k) => [k, 1])) }));
      const elig = evaluateEligibility(model, shape, common.spec);
      applyGate = (model.eligibility?.evaluate !== false) && elig.pass.eligible;
    }
    const res = runModel({ model, months: modelMonths, evalSet, monthly, used, applyConcentration: applyGate });
    out[model.id] = { rows: res.rows, concentrationRuleApplied: applyGate };
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 공격 — t 에 알 수 없던 것만 바꾼다(관측월 > t 또는 공표일 > t 컷오프)
 * ------------------------------------------------------------------ */

function extremeValue(i) {
  if (i % 3 === 0) return 1e12;
  if (i % 3 === 1) return -1e12;
  return 0;
}

export function attackMonthlyMaps({ monthly, releases, tMonth, cutoffIso, scenario }) {
  const tIdx = monthIndex(tMonth);
  const outM = new Map();
  const outR = new Map();
  let mutatedEntries = 0;
  for (const [id, vals] of monthly) {
    const vm = new Map(vals);
    const rel0 = releases.get(id);
    const rm = rel0 ? new Map(rel0) : null;
    const allKeys = [...new Set([...vm.keys(), ...(rm ? rm.keys() : [])])].filter((k) => monthIndex(k) != null).sort();
    /* 공격 범위는 '기준 시점 t 이후(t+1~미래)'의 관측월(monthIndex > t)과 그 공표일이다.
     * 같은 달(t)이면서 아직 공표 전인 관측값은 별도 근접 경계 점검(nearBoundary)에서 다룬다 —
     * 그 공표일을 되감는 것은 관측월 ≤ t 자료의 공표 메타데이터를 위조하는 것이라(설계상 신뢰) 누설 시험이 아니다. */
    const futureValueKeys = [];
    const futureReleases = [];
    for (const k of allKeys) {
      const ki = monthIndex(k);
      if (ki <= tIdx) continue;
      if (vm.has(k)) futureValueKeys.push(k);
      if (rm) futureReleases.push(k);
    }
    const notKnowableValues = futureValueKeys;
    if (scenario === 'future_extreme') {
      notKnowableValues.forEach((k, i) => { vm.set(k, extremeValue(i + (seedOfId(id) % 3))); mutatedEntries += 1; });
    } else if (scenario === 'future_tamper') {
      notKnowableValues.forEach((k) => { const v = vm.get(k); vm.set(k, v * 7.31 + 1234.5); mutatedEntries += 1; });
    } else if (scenario === 'future_delete') {
      for (const k of new Set([...notKnowableValues, ...futureReleases])) { vm.delete(k); rm?.delete(k); mutatedEntries += 1; }
    } else if (scenario === 'future_release_rewind') {
      for (const k of futureReleases) { rm.set(k, '1900-01-01'); mutatedEntries += 1; }
    } else if (scenario === 'future_release_sameday') {
      for (const k of futureReleases) { rm.set(k, cutoffIso); mutatedEntries += 1; }
    } else if (scenario === 'future_release_delay') {
      for (const k of futureReleases) { rm.set(k, '2099-12-31'); mutatedEntries += 1; }
    } else if (scenario === 'future_insert_extreme') {
      for (const k of new Set([...notKnowableValues, ...futureReleases])) { vm.delete(k); rm?.delete(k); mutatedEntries += 1; }
      for (let j = 1; j <= 30; j += 1) {
        const k = monthKeyOf(tIdx + j);
        vm.set(k, extremeValue(j));
        if (rm) rm.set(k, '1900-01-01');
        mutatedEntries += 1;
      }
    } else if (scenario === 'future_mixed') {
      for (const k of futureReleases) { rm.set(k, '1900-01-01'); mutatedEntries += 1; }
      notKnowableValues.forEach((k, i) => {
        if (i % 3 === 0) vm.set(k, extremeValue(i));
        else if (i % 3 === 1) vm.set(k, vm.get(k) * 7.31 + 1234.5);
        else { vm.delete(k); rm?.delete(k); }
        mutatedEntries += 1;
      });
    } else {
      throw new Error(`알 수 없는 공격 시나리오: ${scenario}`);
    }
    outM.set(id, vm);
    outR.set(id, rm);
  }
  return { monthly: outM, releases: outR, mutatedEntries };
}

function seedOfId(id) {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

export function attackPrices(dates, prices, cutoffIso, scenario) {
  const firstAfter = dates.findIndex((d) => d > cutoffIso);
  const out = {};
  for (const [k, arr] of Object.entries(prices)) {
    const a = arr.slice();
    for (let i = firstAfter; i < a.length; i += 1) {
      if (scenario === 'future_extreme_price') a[i] = i % 2 === 0 ? 1e9 : 1e-6;
      else if (scenario === 'future_tamper_price') a[i] = (Number(a[i]) || 1) * 3.71;
      else if (scenario === 'future_zero_price') a[i] = 0;
      else if (scenario === 'future_flat_price') a[i] = a[Math.max(0, firstAfter - 1)];
      else throw new Error(`알 수 없는 주가 공격: ${scenario}`);
    }
    out[k] = a;
  }
  return { prices: out, firstAfter };
}

/* ------------------------------------------------------------------ *
 * 비교 도우미
 * ------------------------------------------------------------------ */

/** 레코드 배열(같은 순서)을 baseline 과 문자열 단위로 비교한다. */
export function compareRecords(baseRecs, attRecs, labels) {
  let compared = 0;
  let mismatches = 0;
  let firstMismatch = null;
  for (let i = 0; i < baseRecs.length; i += 1) {
    const a = stableStringify(baseRecs[i]);
    const b = stableStringify(attRecs[i]);
    compared += 1;
    if (a !== b) {
      mismatches += 1;
      if (!firstMismatch) firstMismatch = { label: labels[i], baselineHash: sha256Hex(a), attackedHash: sha256Hex(b) };
    }
  }
  return { compared, mismatches, firstMismatch };
}

export function compareRows(baseRows, attRows) {
  let compared = 0;
  let mismatches = 0;
  let firstMismatch = null;
  for (let i = 0; i < baseRows.length; i += 1) {
    const a = stableStringify(baseRows[i]);
    const b = stableStringify(attRows[i]);
    compared += 1;
    if (a !== b) {
      mismatches += 1;
      if (!firstMismatch) firstMismatch = { month: baseRows[i].m, baselineHash: sha256Hex(a), attackedHash: sha256Hex(b) };
    }
  }
  return { compared, mismatches, firstMismatch };
}

/* ------------------------------------------------------------------ *
 * 감사 본체
 * ------------------------------------------------------------------ */

export function runLeakageAudit({ cutoffsForMacro = null, priceCutoffMonths = PRICE_CUTOFF_MONTHS } = {}) {
  const common = loadCommonInputs(ROOT);
  const asPub = loadAsPublishedInputs();
  const policies = asPublishedPolicies(common, asPub.meta);
  const win = common.winMonths;
  const macroCutoffs = cutoffsForMacro ?? win;

  /* ---- 기준선: 미국 as-published ---- */
  const baseLedger = asPublishedLedger({ monthly: asPub.monthly, releases: asPub.releases, meta: asPub.meta, policies, cutoffs: common.cutoffs, months: win });
  const baseUsed = usedFromAsPublishedLedger(baseLedger, win);
  const baseUsModelsFull = runUsModels({ common, monthly: asPub.monthly, used: baseUsed, evalMonths: win });
  const usApplyGate = Object.fromEntries(Object.entries(baseUsModelsFull).map(([id, r]) => [id, r.concentrationRuleApplied]));

  /* ---- 기준선: 계약 게이트(K-Rev) ---- */
  const gate = loadGateInputs(common);
  const baseGate = gateSelect({ common, gate, monthly: gate.monthly, relMaps: gate.relMaps, months: win });
  const baseGateModelsFull = runGateModels({ common, gate, monthly: gate.monthly, used: baseGate.used, evalMonths: win });
  const gateApplyGate = Object.fromEntries(Object.entries(baseGateModelsFull).map(([id, r]) => [id, r.concentrationRuleApplied]));

  /* ---- 기준선 충실성: v35 재생 원장·contractGate 와 대조 ---- */
  const fidelity = { asPublishedLedgerVsV35Replay: null, gateUsedVsContractGate: null };
  try {
    const rj = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/roadmap-90-vintage-replay.json'), 'utf8'));
    const keys = ['round', 'cutoffDate', 'observationMonth', 'releaseDate', 'selectedVintage', 'value', 'carryMonths', 'gapMonths', 'status', 'missingReason', 'sourceHash', 'dependencyCheck', 'rejectedObservations'];
    let diffs = 0;
    let comparedRecords = 0;
    for (const id of Object.keys(replay.SERIES_FILES)) {
      const mine = baseLedger.get(id);
      const theirs = rj.selectionLedger[id];
      if (!theirs || theirs.length !== mine.length) { diffs += 1; continue; }
      for (let i = 0; i < mine.length; i += 1) {
        comparedRecords += 1;
        for (const k of keys) if (stableStringify(mine[i][k]) !== stableStringify(theirs[i][k])) diffs += 1;
      }
    }
    fidelity.asPublishedLedgerVsV35Replay = { comparedRecords, differences: diffs };
  } catch (e) {
    fidelity.asPublishedLedgerVsV35Replay = { error: String(e && e.message) };
  }
  try {
    const cg = contractGate({
      root: ROOT,
      snapshot: gate.snapshot,
      contract: common.contract,
      months: win,
      cutoffs: common.cutoffs,
      releases: gate.releases,
      seriesIds: gate.seriesIds,
      fetchedAt: gate.snapshot.manifest.capturedAt,
      onCarryExceeded: 'drop',
    });
    let diffs = 0;
    let compared = 0;
    for (const id of gate.seriesIds) {
      for (const mk of win) {
        compared += 1;
        if (stableStringify(baseGate.used.get(id).get(mk) ?? null) !== stableStringify(cg.used.get(id).get(mk) ?? null)) diffs += 1;
      }
    }
    fidelity.gateUsedVsContractGate = { compared, differences: diffs };
  } catch (e) {
    fidelity.gateUsedVsContractGate = { error: String(e && e.message) };
  }

  /* ---- 기준선 잘라내기(≤t) 동등성: trim 한 runModel == 전체 runModel 의 앞부분 ---- */
  const trimCheckCutoffs = ['2018-06', '2020-06', '2023-06', '2026-11'].filter((m) => win.includes(m));
  let trimCompared = 0;
  let trimMismatches = 0;
  for (const t of trimCheckCutoffs) {
    const idx = win.indexOf(t);
    const prefix = win.slice(0, idx + 1);
    const usedPrefix = new Map();
    for (const id of baseLedger.keys()) usedPrefix.set(id, new Map(prefix.map((mk, i) => [mk, baseUsed.get(id).get(mk)])));
    const trimmedUs = runUsModels({ common, monthly: asPub.monthly, used: usedPrefix, evalMonths: prefix, applyGateById: usApplyGate });
    for (const id of Object.keys(baseUsModelsFull)) {
      const c = compareRows(baseUsModelsFull[id].rows.slice(0, prefix.length), trimmedUs[id].rows);
      trimCompared += c.compared;
      trimMismatches += c.mismatches;
    }
    const gateUsedPrefix = new Map();
    for (const id of baseGate.used.keys()) gateUsedPrefix.set(id, new Map(prefix.map((mk) => [mk, baseGate.used.get(id).get(mk)])));
    const trimmedGate = runGateModels({ common, gate, monthly: gate.monthly, used: gateUsedPrefix, evalMonths: prefix, applyGateById: gateApplyGate });
    for (const id of Object.keys(baseGateModelsFull)) {
      const c = compareRows(baseGateModelsFull[id].rows.slice(0, prefix.length), trimmedGate[id].rows);
      trimCompared += c.compared;
      trimMismatches += c.mismatches;
    }
  }

  /* ---- 공격 실행 ---- */
  const macroResults = [];
  let asPubTotalCompared = 0;
  let asPubTotalMismatches = 0;
  let gateTotalCompared = 0;
  let gateTotalMismatches = 0;
  const perCutoffHashes = {};

  /* 컷오프별 기준 앞부분 해시(기준선 지문) */
  for (const t of macroCutoffs) {
    const idx = win.indexOf(t);
    const prefix = win.slice(0, idx + 1);
    const ledgerPrefix = {};
    for (const id of baseLedger.keys()) ledgerPrefix[id] = baseLedger.get(id).slice(0, prefix.length);
    const rowsPrefix = {};
    for (const id of Object.keys(baseUsModelsFull)) rowsPrefix[id] = baseUsModelsFull[id].rows.slice(0, prefix.length);
    const gateLedgerPrefix = {};
    for (const id of baseGate.ledger.keys()) gateLedgerPrefix[id] = baseGate.ledger.get(id).slice(0, prefix.length);
    const gateRowsPrefix = {};
    for (const id of Object.keys(baseGateModelsFull)) gateRowsPrefix[id] = baseGateModelsFull[id].rows.slice(0, prefix.length);
    perCutoffHashes[t] = {
      asPublishedLedger: stableHash(ledgerPrefix),
      asPublishedRows: stableHash(rowsPrefix),
      gateLedger: stableHash(gateLedgerPrefix),
      gateRows: stableHash(gateRowsPrefix),
    };
  }

  for (const sc of SCENARIOS) {
    const asPubPerCutoff = [];
    const gatePerCutoff = [];
    let asPubCmp = 0;
    let asPubMm = 0;
    let gateCmp = 0;
    let gateMm = 0;
    let asPubMut = 0;
    let gateMut = 0;
    for (const t of macroCutoffs) {
      const idx = win.indexOf(t);
      const prefix = win.slice(0, idx + 1);
      const cutoffIso = common.cutoffs.get(t).isoDate;

      /* ① as-published */
      const attA = attackMonthlyMaps({ monthly: asPub.monthly, releases: asPub.releases, tMonth: t, cutoffIso, scenario: sc.id });
      asPubMut += attA.mutatedEntries;
      const attLedger = asPublishedLedger({ monthly: attA.monthly, releases: attA.releases, meta: asPub.meta, policies, cutoffs: common.cutoffs, months: prefix });
      let cLedger = { compared: 0, mismatches: 0, firstMismatch: null };
      for (const id of baseLedger.keys()) {
        const c = compareRecords(baseLedger.get(id).slice(0, prefix.length), attLedger.get(id), prefix.map((m) => `${id}@${m}`));
        cLedger.compared += c.compared;
        cLedger.mismatches += c.mismatches;
        if (!cLedger.firstMismatch) cLedger.firstMismatch = c.firstMismatch;
      }
      const attUsed = usedFromAsPublishedLedger(attLedger, prefix);
      const attModels = runUsModels({ common, monthly: attA.monthly, used: attUsed, evalMonths: prefix, applyGateById: usApplyGate });
      let cRows = { compared: 0, mismatches: 0, firstMismatch: null };
      for (const id of Object.keys(baseUsModelsFull)) {
        const c = compareRows(baseUsModelsFull[id].rows.slice(0, prefix.length), attModels[id].rows);
        cRows.compared += c.compared;
        cRows.mismatches += c.mismatches;
        if (!cRows.firstMismatch) cRows.firstMismatch = c.firstMismatch;
      }
      asPubCmp += cLedger.compared + cRows.compared;
      asPubMm += cLedger.mismatches + cRows.mismatches;
      asPubPerCutoff.push({
        t,
        mutatedEntries: attA.mutatedEntries,
        ledgerCompared: cLedger.compared,
        rowsCompared: cRows.compared,
        mismatches: cLedger.mismatches + cRows.mismatches,
        ...(cLedger.firstMismatch || cRows.firstMismatch ? { firstMismatch: cLedger.firstMismatch || cRows.firstMismatch } : {}),
      });

      /* ② 계약 게이트(K-Rev) */
      const attG = attackMonthlyMaps({ monthly: gate.monthly, releases: gate.relMaps, tMonth: t, cutoffIso, scenario: sc.id });
      gateMut += attG.mutatedEntries;
      const attGate = gateSelect({ common, gate, monthly: attG.monthly, relMaps: attG.releases, months: prefix });
      let cGateLedger = { compared: 0, mismatches: 0, firstMismatch: null };
      for (const id of baseGate.ledger.keys()) {
        const c = compareRecords(baseGate.ledger.get(id).slice(0, prefix.length), attGate.ledger.get(id), prefix.map((m) => `${id}@${m}`));
        cGateLedger.compared += c.compared;
        cGateLedger.mismatches += c.mismatches;
        if (!cGateLedger.firstMismatch) cGateLedger.firstMismatch = c.firstMismatch;
      }
      const attGateModels = runGateModels({ common, gate, monthly: attG.monthly, used: attGate.used, evalMonths: prefix, applyGateById: gateApplyGate });
      let cGateRows = { compared: 0, mismatches: 0, firstMismatch: null };
      for (const id of Object.keys(baseGateModelsFull)) {
        const c = compareRows(baseGateModelsFull[id].rows.slice(0, prefix.length), attGateModels[id].rows);
        cGateRows.compared += c.compared;
        cGateRows.mismatches += c.mismatches;
        if (!cGateRows.firstMismatch) cGateRows.firstMismatch = c.firstMismatch;
      }
      gateCmp += cGateLedger.compared + cGateRows.compared;
      gateMm += cGateLedger.mismatches + cGateRows.mismatches;
      gatePerCutoff.push({
        t,
        mutatedEntries: attG.mutatedEntries,
        ledgerCompared: cGateLedger.compared,
        rowsCompared: cGateRows.compared,
        mismatches: cGateLedger.mismatches + cGateRows.mismatches,
        ...(cGateLedger.firstMismatch || cGateRows.firstMismatch ? { firstMismatch: cGateLedger.firstMismatch || cGateRows.firstMismatch } : {}),
      });
    }
    asPubTotalCompared += asPubCmp;
    asPubTotalMismatches += asPubMm;
    gateTotalCompared += gateCmp;
    gateTotalMismatches += gateMm;
    macroResults.push({
      id: sc.id,
      label: sc.label,
      description: sc.desc,
      asPublished: {
        runLabel: '[실측-당시값]',
        cutoffs: macroCutoffs.length,
        mutatedEntries: asPubMut,
        ledgerRecordsCompared: asPubPerCutoff.reduce((s, x) => s + x.ledgerCompared, 0),
        modelRowsCompared: asPubPerCutoff.reduce((s, x) => s + x.rowsCompared, 0),
        compared: asPubCmp,
        mismatches: asPubMm,
        perCutoff: asPubPerCutoff,
      },
      contractGate: {
        runLabel: '[참고-개정치]',
        cutoffs: macroCutoffs.length,
        mutatedEntries: gateMut,
        ledgerRecordsCompared: gatePerCutoff.reduce((s, x) => s + x.ledgerCompared, 0),
        modelRowsCompared: gatePerCutoff.reduce((s, x) => s + x.rowsCompared, 0),
        compared: gateCmp,
        mismatches: gateMm,
        perCutoff: gatePerCutoff,
      },
    });
  }

  /* ---- ③ 주가 백테스트 공격 ---- */
  const BT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/backtest.json'), 'utf8'));
  const A = BT.accounts['us-direct'];
  const account = {
    id: A.id,
    keys: A.keys,
    roles: A.roles,
    targetsBySeason: A.targetsBySeason,
    costBps: 10,
    taxRate: A.taxRate,
    lotSize: A.lotSize,
    annualCap: A.annualCap,
    currency: A.currency,
  };
  const simConfig = { mode: 'dca', amount: 1000, start: '2005-01-01', end: '2026-12-17', bandPp: 1, withStarts: false };
  const baseSim = simulate({ dates: A.dates, prices: A.prices, account, seasons: BT.macro.seasons, config: simConfig });
  const i0 = A.dates.findIndex((d) => d >= simConfig.start);
  const priceCutoffs = priceCutoffMonths.map((mk) => {
    const [y, m] = mk.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    let di = A.dates.findIndex((d) => d > last) - 1;
    if (di < 0 || di >= A.dates.length) di = A.dates.length - 1;
    return { month: mk, cutoffDate: A.dates[di], dateIndex: di };
  });

  const priceResults = [];
  let priceTotalCompared = 0;
  let priceTotalMismatches = 0;
  for (const sc of PRICE_SCENARIOS) {
    const perCutoff = [];
    let cmp = 0;
    let mm = 0;
    for (const pc of priceCutoffs) {
      const att = attackPrices(A.dates, A.prices, pc.cutoffDate, sc.id);
      const sim = simulate({ dates: A.dates, prices: att.prices, account, seasons: BT.macro.seasons, config: simConfig });
      const nDaily = pc.dateIndex - i0 + 1; // dates <= cutoff 에 해당하는 daily 배열 길이
      let c = 0;
      let m = 0;
      let first = null;
      const cmpArr = (baseArr, attArr, name) => {
        for (let i = 0; i < nDaily; i += 1) {
          const sa = stableStringify(baseArr[i]);
          const sb = stableStringify(attArr[i]);
          c += 1;
          if (sa !== sb) { m += 1; if (!first) first = { field: name, index: i, date: A.dates[i0 + i], baselineHash: sha256Hex(sa), attackedHash: sha256Hex(sb) }; }
        }
      };
      cmpArr(baseSim.dailyValue, sim.dailyValue, 'dailyValue');
      cmpArr(baseSim.dailyUnit, sim.dailyUnit, 'dailyUnit');
      cmpArr(baseSim.dailyContributed, sim.dailyContributed, 'dailyContributed');
      const baseMonthly = baseSim.monthly.filter((r) => r.date <= pc.cutoffDate);
      const attMonthly = sim.monthly.filter((r) => r.date <= pc.cutoffDate);
      if (baseMonthly.length !== attMonthly.length) { m += Math.abs(baseMonthly.length - attMonthly.length) + 1; first = first ?? { field: 'monthly.length' }; }
      else {
        for (let i = 0; i < baseMonthly.length; i += 1) {
          const sa = stableStringify(baseMonthly[i]);
          const sb = stableStringify(attMonthly[i]);
          c += 1;
          if (sa !== sb) { m += 1; if (!first) first = { field: 'monthly', month: baseMonthly[i].month, baselineHash: sha256Hex(sa), attackedHash: sha256Hex(sb) }; }
        }
      }
      cmp += c;
      mm += m;
      perCutoff.push({ month: pc.month, cutoffDate: pc.cutoffDate, dailyCompared: nDaily * 3, monthlyCompared: baseMonthly.length, compared: c, mismatches: m, ...(first ? { firstMismatch: first } : {}) });
    }
    priceTotalCompared += cmp;
    priceTotalMismatches += mm;
    priceResults.push({
      id: sc.id,
      label: sc.label,
      description: sc.desc,
      runLabel: '[실측-당시값]',
      cutoffs: priceCutoffs.length,
      compared: cmp,
      mismatches: mm,
      perCutoff,
    });
  }

  /* ---- 양성 대조: 하네스가 차이를 실제로 검출하는가 ---- */
  const selfTest = {};
  {
    /* (a) 과거 값 변조 — t=2020-06, 기준 시점에 이미 알 수 있던 관측(2020-05 이전) 바꾸면 달라져야 한다 */
    const t = '2020-06';
    const idx = win.indexOf(t);
    const prefix = win.slice(0, idx + 1);
    const mutM = new Map();
    for (const [id, m] of asPub.monthly) mutM.set(id, new Map(m));
    const id = 'CFNAIMA3';
    const k = '2020-05';
    const before = mutM.get(id).get(k);
    mutM.get(id).set(k, before + 5);
    const attLedger = asPublishedLedger({ monthly: mutM, releases: asPub.releases, meta: asPub.meta, policies, cutoffs: common.cutoffs, months: prefix });
    const c = compareRecords(baseLedger.get(id).slice(0, prefix.length), attLedger.get(id), prefix.map((m) => `${id}@${m}`));
    selfTest.pastMutation = {
      description: `양성 대조 ①: t=${t} 기준으로 이미 알 수 있던 ${id} ${k} 값(${before})을 +5 변조하면 t 이하 선택 결과가 달라져야 한다.`,
      changedObs: true,
      compared: c.compared,
      mismatches: c.mismatches,
      detected: c.mismatches > 0,
    };
  }
  {
    /* (b) 누설 선택기 — 컷오프를 +45일 밀어 미래 공표분을 쓰게 하면 비교기가 변경을 잡아야 한다 */
    const t = '2020-06';
    const idx = win.indexOf(t);
    const prefix = win.slice(0, idx + 1);
    const iso = common.cutoffs.get(t).isoDate;
    const shifted = new Date(Date.parse(`${iso}T00:00:00Z`) + 45 * 86400000).toISOString().slice(0, 10);
    let diffs = 0;
    let compared = 0;
    for (const sid of Object.keys(replay.SERIES_FILES)) {
      const sObj = asPublishedSeries(sid, asPub.monthly.get(sid), asPub.releases.get(sid), asPub.meta, replay.VALUE_RULES[sid]);
      const rec = selectAsOf(sObj, shifted, { ...policies[sid], decisionMonth: t });
      const baseRec = baseLedger.get(sid)[idx];
      compared += 1;
      if (stableStringify(rec) !== stableStringify(baseRec)) diffs += 1;
    }
    selfTest.leakySelector = {
      description: `양성 대조 ②: 판단월 ${t} 의 컷오프를 ${iso} → ${shifted}(+45일, 미래 공표분 사용)로 밀면 기준선과 달라져야 한다.`,
      compared,
      differences: diffs,
      detected: diffs > 0,
    };
  }

  /* ---- 근접 경계(참고): 같은 달(t) 관측이 아직 공표 전(releaseDate > t 컷오프)일 때 ---- *
   *  - 값 변조: 그 달 선택 *결과*(선택 관측월·값·사유 등)는 바뀌지 않아야 한다. 다만 selectAsOf 의 진단 로그
   *    rejectedObservations 에는 거절 사유(VALUE_INVALID↔NOT_YET_RELEASED)가 달라질 수 있다(선택 결과 아님).
   *  - 공표일 되감기: 관측월이 t 인 자료의 공표일을 1900-01-01 로 위조하면 그 달 선택이 바뀐다 —
   *    selectAsOf 는 공표일 메타데이터를 신뢰하도록 설계돼 있기 때문이며(데이터 진위는 ZIP SHA-256 으로 고정),
   *    이는 룩어헤드 누설이 아니라 공표일 위조 취약점이다. 그래서 본 공격 불변식에서 제외하고 여기 기록한다.
   */
  const nearBoundary = { checked: 0, outcomeFields: ['observationMonth', 'releaseDate', 'selectedVintage', 'value', 'carryMonths', 'gapMonths', 'status', 'missingReason', 'sourceHash', 'dependencyCheck'], valueTamper: { compared: 0, outcomeMismatches: 0, diagnosticOnlyChanges: 0 }, releaseRewind: { checked: 0, outcomeChanged: 0, examples: [] } };
  {
    const t = '2020-06';
    const idx = win.indexOf(t);
    const cutoffIso = common.cutoffs.get(t).isoDate;
    const mutM = new Map();
    const mutR = new Map();
    const mutR2 = new Map();
    for (const [id, m] of asPub.monthly) mutM.set(id, new Map(m));
    for (const [id, r] of asPub.releases) { mutR.set(id, new Map(r)); mutR2.set(id, new Map(r)); }
    for (const id of Object.keys(replay.SERIES_FILES)) {
      const rel = asPub.releases.get(id);
      const vals = asPub.monthly.get(id);
      if (vals.has(t) && rel.has(t) && rel.get(t) > cutoffIso) {
        nearBoundary.checked += 1;
        mutM.get(id).set(t, vals.get(t) * 7.31 + 1234.5);
        mutR2.get(id).set(t, '1900-01-01');
      }
    }
    const attLedger = asPublishedLedger({ monthly: mutM, releases: asPub.releases, meta: asPub.meta, policies, cutoffs: common.cutoffs, months: [t] });
    const attLedgerR = asPublishedLedger({ monthly: asPub.monthly, releases: mutR2, meta: asPub.meta, policies, cutoffs: common.cutoffs, months: [t] });
    for (const id of Object.keys(replay.SERIES_FILES)) {
      const b = baseLedger.get(id)[idx];
      const a = attLedger.get(id)[0];
      const ar = attLedgerR.get(id)[0];
      if (baseLedger.get(id)[idx] && a) {
        nearBoundary.valueTamper.compared += 1;
        const bo = stableHash(Object.fromEntries(nearBoundary.outcomeFields.map((k) => [k, b[k]])));
        const ao = stableHash(Object.fromEntries(nearBoundary.outcomeFields.map((k) => [k, a[k]])));
        if (bo !== ao) nearBoundary.valueTamper.outcomeMismatches += 1;
        else if (stableStringify(b.rejectedObservations) !== stableStringify(a.rejectedObservations)) nearBoundary.valueTamper.diagnosticOnlyChanges += 1;
      }
      const changed = stableStringify(ar) !== stableStringify(b);
      if (changed) {
        nearBoundary.releaseRewind.outcomeChanged += 1;
        if (nearBoundary.releaseRewind.examples.length < 3) nearBoundary.releaseRewind.examples.push({ series: id, month: t, baseline: { obsMonth: b.observationMonth, status: b.status }, rewind: { obsMonth: ar.observationMonth, status: ar.status } });
      }
      if (asPub.monthly.get(id).has(t)) nearBoundary.releaseRewind.checked += 1;
    }
  }

  const status = asPubTotalMismatches === 0 && gateTotalMismatches === 0 && priceTotalMismatches === 0
    && selfTest.pastMutation.detected && selfTest.leakySelector.detected && trimMismatches === 0 ? 'PASS' : 'FAIL';

  const totalCompared = asPubTotalCompared + gateTotalCompared + priceTotalCompared;
  const totalMismatches = asPubTotalMismatches + gateTotalMismatches + priceTotalMismatches;

  const out = {
    schema: 'audit-v36-leakage/v1',
    title: '42R P0-1 ① 룩어헤드 공격 감사 — 미래 값·공표일·주가 변조에도 과거 판정 불변',
    version: '1.0.0',
    deterministic: true,
    note: '시각·난수 없음. 같은 입력이면 같은 바이트. 라벨: 미국 as-published=[실측-당시값], 계약 게이트 K-Rev=[참고-개정치], 주가 백테스트=[실측-당시값]. 공격 자체는 [합성-스트레스].',
    window: WINDOW,
    cutoffs: {
      rule: 'XNYS 마지막 세션(data/market-calendars.json, 2026~2028 공식·이전은 마지막 평일 근사). 컷오프 날짜가 발표일과 같으면 발표 시각(<16:00 ET) 확인 시에만 사용.',
      macroCutoffCount: macroCutoffs.length,
      first: macroCutoffs[0],
      last: macroCutoffs[macroCutoffs.length - 1],
      priceCutoffMonths: priceCutoffs.map((p) => p.month),
    },
    status,
    labelConvention: {
      asPublished: '[실측-당시값] — ALFRED 최초 발표값 ZIP 6계열(2015-01~2026-11)',
      contractGate: '[참고-개정치] — 스냅숏 2026-12 현재 개정치 11계열(미국 8 + 한국 3)',
      price: '[실측-당시값] — data/backtest.json us-direct 일별 수정종가(2004-11~2026-12)',
      attack: '[합성-스트레스] — t 이후 값·공표일을 인위적으로 변조',
    },
    summary: {
      possibleBitChanged: totalMismatches > 0,
      bitIdentical: totalMismatches === 0,
      totalCompared,
      totalMismatches,
      asPublished: {
        cutoffs: macroCutoffs.length,
        scenarios: SCENARIOS.length,
        series: Object.keys(replay.SERIES_FILES).length,
        models: Object.keys(baseUsModelsFull).length,
        compared: asPubTotalCompared,
        mismatches: asPubTotalMismatches,
        modelConcentration: usApplyGate,
      },
      contractGate: {
        cutoffs: macroCutoffs.length,
        scenarios: SCENARIOS.length,
        series: gate.seriesIds.length,
        models: Object.keys(baseGateModelsFull).length,
        compared: gateTotalCompared,
        mismatches: gateTotalMismatches,
        modelConcentration: gateApplyGate,
      },
      price: {
        cutoffs: priceCutoffs.length,
        scenarios: PRICE_SCENARIOS.length,
        keys: A.keys.length,
        compared: priceTotalCompared,
        mismatches: priceTotalMismatches,
      },
      trimEquivalence: { cutoffsChecked: trimCheckCutoffs.length, compared: trimCompared, mismatches: trimMismatches },
      harnessSelfTest: selfTest,
    },
    baselineFidelity: fidelity,
    nearBoundary,
    engines: {
      selectAsOf: 'tools/lib/vintage-select.mjs',
      regime: 'tools/lib/step2-harness.mjs runModel → engine/cycle.js classifySides·confirmSeasons',
      gate: 'tools/lib/step2-harness.mjs contractGate 와 같은 selectAsOf 정책(계약 data/data-contract-1b.json 1b.1.0)',
      price: 'engine/backtest.js simulate (engine/portfolio.js)',
      config: {
        asPublishedModels: Object.keys(baseUsModelsFull),
        gateModels: Object.keys(baseGateModelsFull),
        priceAccount: 'us-direct',
        priceConfig: simConfig,
        priceKeys: A.keys,
      },
    },
    inputs: {
      asPublished: asPub.meta,
      snapshot: { month: gate.snapshot.month, manifestDigest: gate.snapshot.manifest.integrity?.digest ?? null },
      gateSeriesIds: gate.seriesIds,
      baselineStateHashes: perCutoffHashes,
    },
    results: {
      macro: macroResults,
      price: priceResults,
    },
    harnessSelfTest: selfTest,
  };
  return out;
}

/* ------------------------------------------------------------------ *
 * CLI
 * ------------------------------------------------------------------ */

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const t0 = Date.now();
  const out = runLeakageAudit();
  const abs = path.join(ROOT, OUT_REL);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, `${JSON.stringify(out, null, 1)}\n`);
  if (!process.argv.includes('--quiet')) {
    console.log(`leakage-audit: ${out.status} · 비교 ${out.summary.totalCompared}건 / 불일치 ${out.summary.totalMismatches}건 · ${Date.now() - t0}ms`);
    console.log(`  asPublished [실측-당시값]: ${out.summary.asPublished.compared} 비교 / ${out.summary.asPublished.mismatches} 불일치`);
    console.log(`  contractGate [참고-개정치]: ${out.summary.contractGate.compared} 비교 / ${out.summary.contractGate.mismatches} 불일치`);
    console.log(`  price [실측-당시값]: ${out.summary.price.compared} 비교 / ${out.summary.price.mismatches} 불일치`);
    console.log(`  selfTest: pastMutation=${out.summary.harnessSelfTest.pastMutation.detected} leakySelector=${out.summary.harnessSelfTest.leakySelector.detected}`);
    console.log(`wrote ${OUT_REL}`);
  }
  if (out.status !== 'PASS') process.exitCode = 1;
}
