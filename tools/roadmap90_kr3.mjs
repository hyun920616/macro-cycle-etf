#!/usr/bin/env node
/**
 * tools/roadmap90_kr3.mjs — 한국 국내 생산·내수·고용 3블록 실제 실행기 (v34 재검수 5)
 *
 * 2단계에서 "데이터가 없다"로 미실행이던 한국 국내 실물 후보를 **실제 ECOS 데이터**로 돌린다.
 *  - 입력: ECOS 901Y033(광공업생산·계절조정) · 901Y100(소매판매·계절조정) · 901Y027(취업자·계절조정)
 *          + 기존에 검증된 선행지수(901Y067/I16E)·수출(901Y118/T002)·KOSIS 근원 CPI
 *  - 규칙: 2단계 하네스와 **같은 엔진 규칙**(classifySides → confirmSeasons, 결측 재가중·집중 차단)
 *  - 등급: Track K-Rev **참고 등급**. 개정치 재생이므로 점수·인증·승격 판정을 내지 않는다.
 *  - 최초 발표값 검증 가능 구간: ECOS·KOSIS 는 빈티지를 제공하지 않는다 → 이 창(2016-12~2026-11)은 0%.
 *    K-Live(2027-01~) 전진 스냅숏이 쌓이기 전에는 '당시 값' 검증이 불가능하다(숨기지 않고 보고).
 *
 * 비교하는 모형(후보 파일 2a.1.0 은 바꾸지 않는다 — 새 후보는 이 실행 파일 안에서만 정의하고 결과에 명시)
 *   KR-BASE  선행 단독(기준모형)
 *   KR-C1    선행 0.60 + 수출 0.40 (2단계 고정 후보 · 부적격 기록)
 *   KR-C2    선행 0.34 + 광공업생산 0.33 + 취업자 0.33 (2단계 고정 후보 · 이번에 실행)
 *   KR-D1    광공업생산 0.40 + 소매판매 0.30 + 취업자 0.30 (v34 신규 — '국내 생산·내수·고용 3블록')
 *
 * 사용
 *   node tools/roadmap90_kr3.mjs            # 표 + data/roadmap-90-kr3-comparison.json
 *   node tools/roadmap90_kr3.mjs --print    # 파일 쓰지 않고 표만
 *   node tools/roadmap90_kr3.mjs --json
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { monthIndex, monthKeyOf, monthList, evaluateEligibility } from './lib/step2-blocks.mjs';
import { runModel, agreement } from './lib/step2-harness.mjs';
import { loadOrFetch, KR3_SERIES } from './fetch_ecos_kr3.mjs';
import { kosisCoreRows } from './lib/kr-core-cpi.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'data', 'roadmap-90-kr3-comparison.json');
const WINDOW = { start: '2016-12', end: '2026-11', months: 120 };
const WARMUP_START = '2013-01';

const round = (x, d = 3) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

/* ---------------- 기존 검증 계열(캐시 · 불변 스냅숏) ---------------- */
function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }

/**
 * 원자료 JSON 읽기 — ① tools/.cache/cycle(수집 캐시) → ② data/macro-snapshots/raw/<월>/*.gz(저장소 보존 불변 스냅숏).
 *  캐시는 .gitignore 대상이라 GitHub Actions·새 체크아웃에는 없다. 그때도 같은 원천 응답으로 실행되도록
 *  스냅숏(manifest 의 sha256 으로 검증)을 쓴다. 둘 다 없으면 값을 지어내지 않고 오류로 멈춘다.
 */
function readRawJson(file) {
  const cachePath = path.join(ROOT, 'tools', '.cache', 'cycle', file);
  if (fs.existsSync(cachePath)) return readJson(cachePath);
  const snapDir = path.join(ROOT, 'data', 'macro-snapshots');
  const months = fs.existsSync(snapDir)
    ? fs.readdirSync(snapDir).filter((n) => /^\d{4}-\d{2}\.json$/.test(n)).sort().reverse()
    : [];
  for (const m of months) {
    const manifest = readJson(path.join(snapDir, m));
    /* storedPath 는 원자료 이름에서 '.json' 을 뺀 `<이름>.gz` 다(예: ecos_901Y067_I16E_199001_209912.gz) */
    const src = (manifest.sources || []).find(
      (s) => path.basename(s.storedPath || '', '.gz') === path.basename(file, '.json'),
    );
    if (!src) continue;
    const bytes = zlib.gunzipSync(fs.readFileSync(path.join(ROOT, src.storedPath)));
    if (src.sha256) {
      const sha = crypto.createHash('sha256').update(bytes).digest('hex');
      if (sha !== src.sha256) throw new Error(`스냅숏 원자료 해시 불일치: ${src.storedPath}`);
    }
    return JSON.parse(bytes.toString('utf8'));
  }
  throw new Error(`원자료가 없다: ${file} (tools/.cache/cycle · data/macro-snapshots/raw 모두 없음)`);
}

function ecosCacheMap(file) {
  const obj = readRawJson(file);
  const rows = obj?.StatisticSearch?.row || [];
  const out = new Map();
  for (const r of rows) {
    const t = String(r.TIME ?? '');
    if (!/^\d{6}$/.test(t)) continue;
    const v = Number(r.DATA_VALUE);
    if (Number.isFinite(v)) out.set(`${t.slice(0, 4)}-${t.slice(4, 6)}`, v);
  }
  return out;
}

export function kosisCoreCpi() {
  const out = new Map();
  for (const r of kosisCoreRows(readRawJson('kosis_core_cpi_200501_209912.json'))) {
    const t = String(r.PRD_DE ?? '');
    if (!/^\d{6}$/.test(t)) continue;
    const v = Number(r.DT);
    if (Number.isFinite(v)) out.set(`${t.slice(0, 4)}-${t.slice(4, 6)}`, v);
  }
  return out;
}

/* ---------------- 모형 정의(2단계 하네스 형식) ---------------- */
function model(id, label, kind, growthBlocks, note) {
  return {
    id,
    country: 'KR',
    kind,
    label,
    track: 'K-REV',
    scorable: false,
    note,
    growth: { combine: 'weighted-sum', minWeightCoverage: 0.5, blocks: growthBlocks },
    inflation: { combine: 'weighted-sum', blocks: [{ block: 'KR-B4', series: 'KOSIS-CORE-CPI', weight: 1.0, transform: 'pi3m6m' }] },
    gate: { block: null, series: [], rules: [], note: '한국은 NFCI·T10Y3M 연동이 없다(v31 사실).' },
    seasonRule: 'engine',
  };
}

export const KR3_MODELS = [
  model('KR-BASE', '단순 기준 — 선행지수 순환변동치 Z 단독 / 근원 CPI 3M−6M', '단순 기준모형', [
    { block: 'KR-B1', series: 'ECOS-LI', weight: 1.0, transform: 'z-level' },
  ]),
  model('KR-C1', '선행 0.60 + 수출 0.40 (2단계 고정 후보)', '개선 후보 1', [
    { block: 'KR-B1', series: 'ECOS-LI', weight: 0.6, transform: 'z-level' },
    { block: 'KR-B1e', series: 'ECOS-EXP', weight: 0.4, transform: 'exports3m' },
  ]),
  model('KR-C2', '선행 0.34 + 광공업생산 0.33 + 취업자 0.33 (2단계 고정 후보 · 이번 실행)', '개선 후보 2', [
    { block: 'KR-B1', series: 'ECOS-LI', weight: 0.34, transform: 'z-level' },
    { block: 'KR-B1p', series: 'KR-B1p', weight: 0.33, transform: 'level3m' },
    { block: 'KR-B2', series: 'KR-B2', weight: 0.33, transform: 'level3m' },
  ]),
  model('KR-D1', '광공업생산 0.40 + 소매판매 0.30 + 취업자 0.30 (v34 신규 — 국내 생산·내수·고용 3블록)', 'v34 신규 후보', [
    { block: 'KR-B1p', series: 'KR-B1p', weight: 0.4, transform: 'level3m' },
    { block: 'KR-B1b', series: 'KR-B1b', weight: 0.3, transform: 'level3m' },
    { block: 'KR-B2', series: 'KR-B2', weight: 0.3, transform: 'level3m' },
  ]),
];

/** 공표 시차 1개월 — 결정월 M 의 판단에는 M−1 관측값까지만 쓴다(개정치 재생, 참고 등급). */
function usedMap(months, monthly) {
  const used = new Map();
  for (const m of months) {
    const prev = monthKeyOf(monthIndex(m) - 1);
    const v = monthly.get(prev);
    used.set(m, v == null ? null : { obsMonth: prev, value: v, gapMonths: 1 });
  }
  return used;
}

export function runKr3({ kr3 = null, print = false } = {}) {
  const months = monthList(WARMUP_START, WINDOW.end);
  const evalSet = new Set(monthList(WINDOW.start, WINDOW.end));
  const series = kr3 ?? null;
  const monthly = new Map();
  monthly.set('ECOS-LI', ecosCacheMap('ecos_901Y067_I16E_199001_209912.json'));
  monthly.set('ECOS-EXP', ecosCacheMap('ecos_901Y118_T002_199001_209912.json'));
  monthly.set('KOSIS-CORE-CPI', kosisCoreCpi());
  for (const s of series ?? []) monthly.set(s.id, new Map(Object.entries(s.values).map(([k, v]) => [k, v])));

  const used = new Map();
  for (const [id, map] of monthly) used.set(id, usedMap(months, map));

  /* 2단계와 같은 순서: ① 집중 게이트 없이 실행 → ② 구조 적격성 → ③ 적격 후보에만 집중 게이트.
   *  단순 기준모형은 적격성 판정 대상이 아니므로(§3.3 4항) 게이트를 소급하지 않는다. */
  const eligibilityRules = { minBlocks: 3, maxBlockWeight: 0.5 };
  const results = {};
  const eligibility = {};
  for (const m of KR3_MODELS) {
    const pre = runModel({ model: m, months, evalSet, monthly, used, applyConcentration: false });
    const shape = pre.rows.map((r) => ({ m: r.m, blocks: Object.fromEntries(Object.keys(r.effectiveWeights || {}).map((k) => [k, 1])) }));
    const elig = evaluateEligibility(m, shape, { rules: eligibilityRules });
    const judged = m.kind !== '단순 기준모형';
    const applyGate = judged && elig.pass.eligible;
    results[m.id] = applyGate ? runModel({ model: m, months, evalSet, monthly, used, applyConcentration: true }) : pre;
    results[m.id].concentrationRuleApplied = applyGate;
    eligibility[m.id] = { ...elig, judged, concentrationRuleApplied: applyGate };
  }
  const base = results['KR-BASE'];
  const comparisons = Object.fromEntries(Object.entries(results).map(([id, r]) => [id, id === 'KR-BASE' ? null : agreement(base, r)]));

  /* 결측(생산·내수·고용) 월 수 — 재가중·집중 차단에 걸린 달 */
  const coverage = {};
  for (const s of ['KR-B1p', 'KR-B1b', 'KR-B2', 'ECOS-LI', 'ECOS-EXP']) {
    const map = monthly.get(s);
    if (!map) { coverage[s] = { months: 0, inWindow: 0, pct: 0 }; continue; }
    let have = 0;
    for (const mk of evalSet) if (map.get(mk) != null) have += 1;
    coverage[s] = { months: map.size, inWindow: have, pct: round((have / WINDOW.months) * 100, 1) };
  }

  const out = {
    schema: 'macro-kr3-comparison/v1',
    generatedAt: new Date().toISOString(),
    window: WINDOW,
    warmupStart: WARMUP_START,
    track: 'K-REV',
    grade: '참고 등급 — 개정치 재생, 점수·인증·승격 판정 없음',
    rules: {
      engine: '2단계와 같은 engine/cycle.js classifySides + confirmSeasons, 결측 재가중(가중치 합 0.5 이상), 단일 블록 실효 50% 초과 시 신규 확정 보류',
      publicationLagMonths: 1,
      scores: '없음(§7 잠정 문턱·게이트 c 미승인)',
      candidateFile: 'data/roadmap-90-step2-candidates.json 2a.1.0 은 변경하지 않았다. KR-D1 은 이 실행 파일 안의 신규 후보로만 정의했다.',
    },
    initialReleaseVerification: {
      availablePct: 0,
      note: 'ECOS·KOSIS 는 빈티지(발표 당시 값)를 제공하지 않는다 → 이 창에서 최초 발표값으로 검증 가능한 구간은 0%. K-Live(2027-01~) 전진 스냅숏 축적 전에는 당시 값 검증 불가.',
    },
    coverage,
    eligibility,
    models: Object.fromEntries(Object.entries(results).map(([id, r]) => [id, {
      id,
      label: r.label,
      kind: r.kind,
      months: r.months,
      signalMonths: r.signalMonths,
      seasonCounts: r.seasonCounts,
      transitions: r.transitions,
      confirmedSeasonLast: r.confirmedSeasonLast,
      concentrationBlockedMonths: r.concentrationBlockedMonths,
      concentrationRuleApplied: r.concentrationRuleApplied,
      leaveOneOut: r.leaveOneOut,
    }])),
    comparisons,
    interpretation: {
      note: '기준모형(KR-BASE)과의 국면·방향 일치도이며 우열 점수가 아니다. 어느 후보가 낫다고 말하려면 최초 발표값·전진 관측이 필요하다(로드맵 §7.5·§7.7).',
    },
  };

  if (print) {
    console.log(`한국 국내 3블록 실행 (${WINDOW.start}~${WINDOW.end}, Track K-Rev 참고 등급)`);
    for (const [id, r] of Object.entries(results)) {
      const cmp = comparisons[id];
      console.log(`${id.padEnd(8)} ${String(r.months).padStart(3)}개월 · 신호 ${String(r.signalMonths).padStart(3)} · 집중차단 ${String(r.concentrationBlockedMonths).padStart(2)} · 마지막 확정 ${r.confirmedSeasonLast ?? '-'}`
        + (cmp ? ` · 기준 대비 국면 ${cmp.seasonAgreePct}% 방향 ${cmp.directionAgreePct}%` : ' · 기준'));
    }
    console.log('최초 발표값 검증 가능 구간: 0% (ECOS·KOSIS 빈티지 없음)');
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const write = !process.argv.includes('--print');
  const json = process.argv.includes('--json');
  loadOrFetch({ refresh: false, print: false })
    .then((kr3) => {
      const out = runKr3({ kr3 });
      if (write) {
        fs.writeFileSync(OUT, `${JSON.stringify(out, null, 1)}\n`);
        console.log(`wrote ${path.relative(ROOT, OUT)} · digest ${crypto.createHash('sha256').update(fs.readFileSync(OUT)).digest('hex').slice(0, 8)}…`);
      }
      if (json) console.log(JSON.stringify(out, null, 1));
      else runKr3({ kr3, print: true });
    })
    .catch((e) => {
      console.error(e.stack ?? e.message);
      process.exit(1);
    });
}
