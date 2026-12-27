#!/usr/bin/env node
/**
 * tools/roadmap90_step2.mjs — 로드맵 90 2단계 실행기: 3블록 적격성 검증 + 후보 비교
 *
 * 사용
 *   node tools/roadmap90_step2.mjs                     # 검증·비교 실행, 요약 표 출력 + 데이터 파일 기록
 *   node tools/roadmap90_step2.mjs --print             # 파일 쓰지 않고 표만
 *   node tools/roadmap90_step2.mjs --json              # 기계 판독 JSON 출력(파일 기록 없음)
 *   node tools/roadmap90_step2.mjs --strict-carry      # 직전 값 한도 초과 시 실행 중단(기본: 결측 처리·기록)
 *   node tools/roadmap90_step2.mjs --snapshot=2026-12  # 다른 스냅숏 사용
 *
 * 쓰는 파일(신규)
 *   data/roadmap-90-step2-blocks.json      상관 행렬·중복 쌍·블록 기여도·적격성
 *   data/roadmap-90-step2-comparison.json  후보별 월별 신호·국면·일치도
 *
 * 읽기만 하는 파일
 *   data/roadmap-90-step2-candidates.json · data/data-contract-1b.json · data/macro-snapshots/<월>.json(+raw)
 *   data/macro-vintage-coverage.json · data/market-calendars.json
 * 쓰지 않는 파일(보호 대상)
 *   data/backtest.json · data/cycle.json · data/r36-shadow-log.json · data/r39-kr-c1-shadow-log.json · app/*
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadCandidates, correlationMatrix, evaluateEligibility, designBlockWeights, loadMonthlySeries, monthKeyOf, monthIndex, align } from './lib/step2-blocks.mjs';
import {
  buildCutoffs,
  loadReleaseDates,
  contractGate,
  modelSeriesIds,
  runModel,
  agreement,
  stableStringify,
  sha256,
  loadSnapshot,
  loadContract,
} from './lib/step2-harness.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n, d = null) => {
  const hit = argv.find((a) => a.startsWith(`${n}=`));
  return hit ? hit.slice(n.length + 1) : d;
};

const OUT_BLOCKS = 'data/roadmap-90-step2-blocks.json';
const OUT_COMPARE = 'data/roadmap-90-step2-comparison.json';

const round = (x, d = 3) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const pct = (x) => (x == null ? '—' : `${x.toFixed(1)}%`);

export function runStep2({ root = ROOT, snapshotMonth = '2026-12', strictCarry = false, repoHead = gitHead(root) } = {}) {
  const spec = loadCandidates(root);
  const contract = loadContract(root);
  const snapshot = loadSnapshot(root, snapshotMonth);
  const calendar = JSON.parse(fs.readFileSync(path.join(root, 'data/market-calendars.json'), 'utf8'));
  const releases = loadReleaseDates(root);

  const evalMonths = [];
  for (let i = monthIndex(spec.window.start); i <= monthIndex(spec.window.end); i += 1) evalMonths.push(monthKeyOf(i));
  const evalSet = new Set(evalMonths);
  /* 계산 구간: 창 시작 132개월 전부터(변환 12개월 + 롤링 Z 최소 60개월 확보) */
  const allMonths = [];
  for (let i = monthIndex(spec.window.start) - 132; i <= monthIndex(spec.window.end); i += 1) allMonths.push(monthKeyOf(i));

  const cutoffs = buildCutoffs(evalMonths, calendar);
  const models = Object.values(spec.models);
  const executable = models.filter((m) => m.executed !== false);

  /* 계약 게이트 — 실행 가능한 모형이 쓰는 시리즈 전체를 한 번에 검증한다. */
  const allSeries = [...new Set(executable.flatMap((m) => modelSeriesIds(m)))];
  const gate = contractGate({
    root,
    snapshot,
    contract,
    months: evalMonths,
    cutoffs,
    releases,
    seriesIds: allSeries,
    fetchedAt: snapshot.manifest.capturedAt,
    onCarryExceeded: strictCarry ? 'abort' : 'drop',
  });

  /* 컷오프 민감도 — ±3일 밀었을 때 as-of 선택이 바뀌는 (시리즈·결정월) 수 */
  const sensitivity = {};
  for (const shift of [-3, 3]) {
    const g2 = contractGate({
      root,
      snapshot,
      contract,
      months: evalMonths,
      cutoffs,
      releases,
      seriesIds: allSeries,
      fetchedAt: snapshot.manifest.capturedAt,
      cutoffShiftDays: shift,
      onCarryExceeded: 'drop',
    });
    let changed = 0;
    let cells = 0;
    for (const id of allSeries) {
      for (const m of evalMonths) {
        cells += 1;
        const a = gate.used.get(id)?.get(m)?.obsMonth ?? null;
        const b = g2.used.get(id)?.get(m)?.obsMonth ?? null;
        if (a !== b) changed += 1;
      }
    }
    sensitivity[`shift${shift}`] = { changedCells: changed, cells, changedPct: round((changed / cells) * 100, 2) };
  }

  /* 모형 실행 + 적격성
   *  1) 집중 게이트 없이 한 번 돌려 '그 달 실제로 쓸 수 있는 블록'을 얻는다.
   *  2) 구조 적격성(블록≥3 · 설계 가중≤50% · 물가)을 판정한다.
   *  3) 적격 후보에만 집중 게이트(월별 신규 확정 보류)를 적용해 다시 돌린다. v31·기준모형·부적격 후보에는
   *     소급하지 않는다(§3.3 4항). */
  const results = [];
  const eligibility = [];
  for (const model of executable) {
    const pre = runModel({ model, months: allMonths, evalSet, monthly: gate.monthly, used: gate.used, applyConcentration: false });
    const shape = pre.rows.map((r) => ({ m: r.m, blocks: Object.fromEntries(Object.keys(r.effectiveWeights || {}).map((k) => [k, 1])) }));
    const elig = evaluateEligibility(model, shape, spec);
    const judged = model.eligibility?.evaluate !== false;
    const applyGate = judged && elig.pass.eligible;
    const res = applyGate ? runModel({ model, months: allMonths, evalSet, monthly: gate.monthly, used: gate.used, applyConcentration: true }) : pre;
    res.concentrationRuleApplied = applyGate;
    results.push(res);
    eligibility.push({
      ...elig,
      expected: model.eligibility?.expected ?? null,
      evaluated: judged,
      concentrationRuleApplied: applyGate,
      executed: model.executed !== false,
      notExecutedReason: model.notExecutedReason ?? null,
      blocksDetail: model.growth?.blocks?.map((b) => ({ block: b.block, series: b.series, weight: b.weight, transform: b.transform })) ?? [],
    });
  }

  /* 상관 행렬 — 블록 정의에 등장하는 시리즈(미국 물가·금융 포함) + 한국 */
  const corrIds = [...new Set([
    ...Object.values(spec.blockDefinitions).flatMap((b) => b.series || []),
    'CFNAIMA3',
    'CPIAUCSL',
    'DGS2',
    'DFF',
    'ECOS 901Y067/I16E',
    'ECOS 901Y118/T002',
  ])].filter((id) => gate.monthly.has(id) || isLoadable(root, snapshot, id));
  const seriesForCorr = [];
  for (const id of corrIds) {
    let map = gate.monthly.get(id);
    if (!map) {
      try {
        map = loadMonthlySeries(root, { snapshot, seriesId: id });
      } catch {
        continue;
      }
    }
    seriesForCorr.push({ id, values: align(evalMonths, map), block: blockOf(spec, id) });
  }
  const corr = correlationMatrix(seriesForCorr, { threshold: spec.rules.corrThreshold });

  /* 중복 판정: 구성 포함(§3.3 1항) + 상관 보조(2항) */
  const duplicates = spec.compositionOverlaps.map((o) => {
    const hit = corr.pairs.find((p) => (p.a === o.a && p.b === o.b) || (p.a === o.b && p.b === o.a));
    return {
      a: o.a,
      b: o.b,
      kind: o.kind,
      sameBlock: o.sameBlock,
      reason: o.reason,
      measuredAbs: Math.abs(o.measuredCorrAbs ?? hit?.abs ?? 0),
      corrPair: hit ? { r: hit.r, n: hit.n } : null,
      ruleApplied: o.kind === 'composition' ? 'composition(상관 무관)' : o.kind === 'same-block-series' ? 'same-block(설계)' : 'measured(|ρ|<0.85 → 다른 블록)',
    };
  });

  /* v31 대비 일치도 */
  const byId = Object.fromEntries(results.map((r) => [r.id, r]));
  const agreements = [];
  for (const m of results) {
    for (const other of ['US-V31', 'US-BASE', 'US-C1', 'US-C2']) {
      if (m.id === other || !byId[other]) continue;
      if (m.country !== 'US') continue;
      if (m.id === 'US-BASE' && other !== 'US-V31') continue;
      agreements.push(agreement(m, byId[other]));
    }
  }

  const payload = {
    schema: 'macro-step2-run/v1',
    generatedFrom: {
      candidates: 'data/roadmap-90-step2-candidates.json',
      candidatesVersion: spec.version,
      contract: 'data/data-contract-1b.json',
      contractVersion: contract.version,
      snapshot: `data/macro-snapshots/${snapshotMonth}.json`,
      snapshotDigest: snapshot.manifest.integrity?.digest ?? null,
      snapshotCapturedAt: snapshot.manifest.capturedAt,
      releaseDates: 'data/macro-vintage-coverage.json (firstReleaseByMonth)',
      cutoffs: 'data/market-calendars.json XNYS',
      fetchedAtBasis: snapshot.manifest.capturedAt,
      repoHead,
    },
    window: { ...spec.window, computedFrom: allMonths[0] },
    dataBasis: {
      valueSource: 'current-revision',
      valueSourceNote: '빈티지 "값"은 확보하지 못했다(1A O-1, FRED_API_KEY 없음). 값은 현재 개정치이고 공표일만 실측(firstReleaseByMonth)이다. 그래서 이 결과를 G1 인증 근거로 쓸 수 없다',
      vintageValuesAvailable: false,
      labelsApplied: false,
      labelsNote: 'NBER·한국 기준순환일 라벨을 붙이지 않았다(§6.1 사후 라벨 · 3단계)',
      scoring: '채점·인증 없음(§7 잠정, 3단계)',
    },
    contractCheck: {
      seriesChecked: allSeries.length,
      records: gate.records.length,
      errors: gate.summary.errors,
      warnings: gate.summary.warnings,
      findings: gate.findings.slice(0, 20).map((f) => ({ code: f.code, severity: f.severity, message: f.message })),
      enforcementEvents: {
        total: gate.events.length,
        byCode: gate.events.reduce((acc, e) => {
          acc[e.code] = (acc[e.code] || 0) + 1;
          return acc;
        }, {}),
        carryDropped: gate.events.filter((e) => e.code === 'CONTRACT_CARRY_EXCEEDED').length,
        samples: gate.events.filter((e) => e.code === 'CONTRACT_CARRY_EXCEEDED').slice(0, 10),
        mode: strictCarry ? 'strict(중단)' : 'drop(결측 처리·기록)',
      },
      cutoffSensitivity: sensitivity,
      cutoffBasis: [...new Set([...cutoffs.values()].map((c) => c.basis))],
      cutoffApproxMonths: [...cutoffs.entries()].filter(([, c]) => c.basis === 'last_weekday_approx').length,
    },
    blocks: {
      definitions: spec.blockDefinitions,
      rules: spec.rules,
      correlations: {
        pairs: corr.pairs,
        cells: corr.cells,
        transform: corr.transform,
        threshold: corr.threshold,
      },
      duplicates,
      eligibility,
      contributions: results
        .filter((r) => r.country === 'US')
        .map((r) => ({ model: r.id, leaveOneOut: r.leaveOneOut, designWeights: designBlockWeights(executable.find((m) => m.id === r.id).growth), concentrationBlockedMonths: r.concentrationBlockedMonths })),
    },
    models: results.map((r) => ({
      id: r.id,
      label: r.label,
      kind: r.kind,
      country: r.country,
      track: r.track,
      scorable: r.scorable,
      months: r.months,
      signalMonths: r.signalMonths,
      seasonCounts: r.seasonCounts,
      transitions: r.transitions,
      confirmedSeasonLast: r.confirmedSeasonLast,
      g: r.g,
      concentrationBlockedMonths: r.concentrationBlockedMonths,
      limitedReferenceMonths: r.limitedReferenceMonths,
      leaveOneOut: r.leaveOneOut,
      last: r.rows[r.rows.length - 1] ?? null,
    })),
    agreements,
    notExecuted: models.filter((m) => m.executed === false).map((m) => ({ id: m.id, reason: m.notExecutedReason, eligibility: m.eligibility?.expected ?? null })),
  };

  const digest = sha256(stableStringify(payload));
  payload.digest = digest;
  const outBlocks = {
    schema: 'macro-step2-blocks/v1',
    digest,
    generatedFrom: payload.generatedFrom,
    window: payload.window,
    rules: spec.rules,
    definitions: spec.blockDefinitions,
    correlations: payload.blocks.correlations,
    duplicates: payload.blocks.duplicates,
    eligibility: payload.blocks.eligibility,
    contributions: payload.blocks.contributions,
    contractCheck: payload.contractCheck,
  };
  const outCompare = {
    schema: 'macro-step2-comparison/v1',
    digest,
    generatedFrom: payload.generatedFrom,
    window: payload.window,
    dataBasis: payload.dataBasis,
    models: payload.models,
    agreements: payload.agreements,
    notExecuted: payload.notExecuted,
    rows: Object.fromEntries(results.map((r) => [r.id, r.rows])),
  };
  return { payload, outBlocks, outCompare, results, eligibility, corr };
}

function isLoadable(root, snapshot, id) {
  try {
    loadMonthlySeries(root, { snapshot, seriesId: id });
    return true;
  } catch {
    return false;
  }
}

function blockOf(spec, id) {
  for (const [k, b] of Object.entries(spec.blockDefinitions)) if ((b.series || []).includes(id)) return k;
  if (id === 'CFNAIMA3') return 'B2';
  return null;
}

function gitHead(root) {
  try {
    return fs.readFileSync(path.join(root, '.git', 'HEAD'), 'utf8').trim();
  } catch {
    return null;
  }
}

function printTable(payload) {
  const L = [];
  L.push(`스냅숏 ${payload.generatedFrom.snapshot} · 창 ${payload.window.start}~${payload.window.end} (${payload.window.months}개월, 계산 ${payload.window.computedFrom}~)`);
  L.push(`1B 계약: 레코드 ${payload.contractCheck.records} · 오류 ${payload.contractCheck.errors} · 경고 ${payload.contractCheck.warnings} · 강제 이벤트 ${JSON.stringify(payload.contractCheck.enforcementEvents.byCode)}`);
  L.push(`컷오프: 공식 달력 ${payload.window.months - payload.contractCheck.cutoffApproxMonths}개월 / 마지막 평일 근사 ${payload.contractCheck.cutoffApproxMonths}개월 · ±3일 민감도 ${JSON.stringify(payload.contractCheck.cutoffSensitivity)}`);
  L.push('');
  L.push('블록 적격성');
  L.push('  모형        블록  설계최대  실효최대  초과월  물가  판정');
  for (const e of payload.blocks.eligibility) {
    const verdict = e.executed === false
      ? '미실행(데이터 없음)'
      : e.evaluated === false
        ? `규칙 소급 없음(사실: ${e.blockCount}블록)`
        : e.pass.eligible
          ? '적격'
          : `부적격(${e.pass.blocks ? '' : '블록<3 '}${e.pass.weightDesign ? '' : '설계가중>50% '}${e.pass.inflation ? '' : '물가없음'})`.trim();
    L.push(
      `  ${e.model.padEnd(10)} ${String(e.blockCount).padStart(2)}   ${String(e.maxDesignWeight).padStart(6)}   ${String(e.maxEffectiveWeight ?? '—').padStart(6)}   ${String(e.monthsOverLimit).padStart(4)}   ${e.requiredInflation ? 'O' : 'X'}    ${verdict}`,
    );
  }
  L.push('');
  L.push('중복 판정 (|ρ| ≥ 0.85 는 보조, 구성 포함이 우선)');
  for (const d of payload.blocks.duplicates) {
    L.push(`  ${d.a} ↔ ${d.b}: ${d.sameBlock ? '같은 블록' : '다른 블록'} · |ρ| ${d.measuredAbs} · ${d.ruleApplied}`);
  }
  L.push(`  상관 |ρ|≥${payload.blocks.rules.corrThreshold} 쌍: ${payload.blocks.correlations.pairs.length ? payload.blocks.correlations.pairs.map((p) => `${p.a}↔${p.b}(${p.r})`).join(', ') : '없음'}`);
  L.push('');
  L.push('블록 기여도(빼보기: 그 블록을 빼면 G 방향이 뒤집힌 달)');
  for (const c of payload.blocks.contributions) {
    const parts = Object.entries(c.leaveOneOut).map(([k, v]) => (v.tested ? `${k} ${v.flips}/${v.tested} (${v.flipPct}%)` : `${k} —(1블록)`));
    L.push(`  ${c.model.padEnd(8)} ${parts.join(' · ')}`);
  }
  L.push('');
  L.push('후보 비교(방향·국면만 — 점수 없음)');
  L.push('  모형        신호월  확정국면(마지막)  국면바뀜  g평균   재가중초과월');
  for (const m of payload.models) {
    L.push(`  ${m.id.padEnd(10)} ${String(m.signalMonths).padStart(4)}/${m.months}   ${String(m.confirmedSeasonLast ?? '—').padEnd(8)}      ${String(m.transitions.length).padStart(3)}    ${String(m.g.mean ?? '—').padStart(6)}   ${m.concentrationBlockedMonths}`);
  }
  L.push('');
  L.push('일치도');
  for (const a of payload.agreements) L.push(`  ${a.a} ↔ ${a.b}: 국면 ${a.seasonSame}/${a.seasonBoth} (${pct(a.seasonAgreePct)}) · G방향 ${a.directionSame}/${a.directionBoth} (${pct(a.directionAgreePct)})`);
  if (payload.notExecuted.length) {
    L.push('');
    for (const n of payload.notExecuted) L.push(`  미실행 ${n.id}: ${n.reason}`);
  }
  return L.join('\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isMain) {
  try {
    const snapshotMonth = opt('--snapshot', '2026-12');
    const { payload, outBlocks, outCompare } = runStep2({ snapshotMonth, strictCarry: flag('--strict-carry') });
    if (flag('--json')) {
      console.log(JSON.stringify(payload, null, 2));
    } else {
      console.log(printTable(payload));
      if (!flag('--print')) {
        fs.writeFileSync(path.join(ROOT, OUT_BLOCKS), `${JSON.stringify(outBlocks, null, 2)}\n`);
        fs.writeFileSync(path.join(ROOT, OUT_COMPARE), `${JSON.stringify(outCompare, null, 2)}\n`);
        console.log(`\n기록: ${OUT_BLOCKS} · ${OUT_COMPARE}`);
      }
      console.log(`digest ${payload.digest ?? ''}`);
    }
  } catch (e) {
    console.error(`❌ ${e.message}`);
    if (e.findings) for (const f of e.findings) console.error(`   [${f.code}] ${f.message}`);
    process.exit(2);
  }
}
