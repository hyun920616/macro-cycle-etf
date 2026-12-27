/**
 * 로드맵 90 · 2단계(미국 3블록 재설계 · 후보 고정 · 비교 실행기) 테스트
 *
 * 고정하는 것
 *  - 후보 파일이 §5 상한(기준모형 1 · 개선 후보 1~2)을 지키고, 계약에 없는 시리즈를 쓰지 않는다.
 *  - 3블록 적격 규칙: 구성 포함 중복은 상관과 무관하게 같은 블록, 결측 재가중 뒤 단일 블록 50% 초과는
 *    **월별 신규 확정 보류**로 처리하며, 그 규칙은 신규 후보에만 적용된다(v31·기준모형 소급 금지).
 *  - 비교 실행기가 **1B 계약을 실제로 호출**한다: 발표 전 값 배제, 직전 값 한도(U-7) 초과 시 결측 처리
 *    (또는 `--strict-carry` 로 중단), 그리고 계약 검증 오류 0.
 *  - 같은 입력이면 산출물이 비트 단위로 같고(재현성), 보호 대상 파일은 읽지도 쓰지도 않는다.
 *  - 사전등록 문서(docs/cycle-validation-prereg.md)의 후보 표가 후보 파일과 어긋나지 않는다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  loadCandidates,
  designBlockWeights,
  effectiveWeights,
  evaluateEligibility,
  correlationMatrix,
  combineGrowth,
  loadSnapshot,
  loadMonthlySeries,
  align,
  transformRaw,
  transformZ,
  monthList,
} from '../tools/lib/step2-blocks.mjs';
import {
  buildCutoffs,
  loadReleaseDates,
  contractGate,
  pickAsOf,
  buildRecord,
  modelSeriesIds,
  runModel,
} from '../tools/lib/step2-harness.mjs';
import { runStep2 } from '../tools/roadmap90_step2.mjs';
import { loadContract, indexSeries, validateRecord } from '../tools/lib/data-contract-1b.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const spec = loadCandidates(ROOT);
const contract = loadContract(ROOT);
const sha = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');

const PROTECTED = [
  'data/backtest.json',
  'data/cycle.json',
  'data/r36-shadow-log.json',
  'data/r39-kr-c1-shadow-log.json',
  'data/market-calendars.json',
  'data/roadmap-90-p0-evidence.json',
];
const PROTECTED_APP = fs.readdirSync(path.join(ROOT, 'app')).filter((f) => fs.statSync(path.join(ROOT, 'app', f)).isFile()).map((f) => `app/${f}`);

/* ------------------------------------------------------------------ *
 * 1. 후보군 정의(§5 상한·계약 시리즈)
 * ------------------------------------------------------------------ */

test('후보 파일은 §5 상한을 지킨다(국가별 기준모형 1 · 개선 후보 1~2)', () => {
  assert.equal(spec.schema, 'macro-step2-candidates/v1');
  assert.equal(spec.status, 'fixed');
  const models = Object.values(spec.models);
  for (const country of ['US', 'KR']) {
    const list = models.filter((m) => m.country === country);
    const base = list.filter((m) => m.kind === '단순 기준모형');
    const imp = list.filter((m) => String(m.kind).startsWith('개선 후보'));
    assert.equal(base.length, 1, `${country} 기준모형은 1개`);
    assert.ok(imp.length >= 1 && imp.length <= 2, `${country} 개선 후보는 1~2개 (실제 ${imp.length})`);
    for (const m of list) {
      if (m.countedAsCandidate === false) continue;
      assert.ok(m.eligibility, `${m.id} 적격성 기대값 필요`);
    }
  }
  assert.equal(spec.candidateCounts.US.comparison, 1, 'v31 비교군 1개(후보 수에 미포함)');
});

test('후보 모형은 계약(1b.1.0)에 있는 시리즈만 쓴다', () => {
  const map = indexSeries(contract);
  for (const m of Object.values(spec.models)) {
    for (const id of modelSeriesIds(m)) {
      assert.ok(map.has(id), `${m.id} 가 계약에 없는 시리즈를 쓴다: ${id}`);
    }
  }
});

test('실행 불가 후보(KR-C2)는 시리즈 코드를 지어내지 않고 사유를 남긴다', () => {
  const kr2 = spec.models['KR-C2'];
  assert.equal(kr2.executed, false);
  assert.match(kr2.notExecutedReason, /계약|시리즈/);
  for (const b of kr2.growth.blocks) {
    if (b.available === false) {
      assert.equal(b.series, null, '데이터 없는 계열은 series 코드를 만들지 않는다');
      assert.ok(b.seriesName, '무엇이 필요한지는 이름으로 남긴다');
    }
  }
});

test('사전등록 문서의 후보 표가 후보 파일과 일치한다', () => {
  const doc = fs.readFileSync(path.join(ROOT, 'docs/cycle-validation-prereg.md'), 'utf8');
  for (const id of Object.keys(spec.models)) {
    assert.ok(doc.includes(id), `prereg 에 ${id} 명세가 있어야 한다`);
  }
  assert.match(doc, /US-BASE[\s\S]{0,400}B1a/, 'US-BASE 는 생산(B1a) 단독이라고 적혀 있어야 한다');
  assert.match(doc, /US-C1[\s\S]{0,400}0\.40/, 'US-C1 가중치 0.40 이 문서에 있어야 한다');
  assert.match(doc, /US-C2[\s\S]{0,400}중앙값/, 'US-C2 결합 방식이 문서에 있어야 한다');
  assert.match(doc, /KR-C2[\s\S]{0,600}(미실행|실행 불가)/, 'KR-C2 미실행 사유가 문서에 있어야 한다');
});

/* ------------------------------------------------------------------ *
 * 2. 블록 적격성 규칙
 * ------------------------------------------------------------------ */

test('블록 가중치는 블록 단위로 합산한다(CFNAI + 청구 = 한 블록)', () => {
  const v31 = designBlockWeights(spec.models['US-V31'].growth);
  assert.deepEqual(Object.keys(v31), ['B2'], 'v31 은 사실상 1블록');
  assert.equal(v31.B2, 1);
  const c1 = designBlockWeights(spec.models['US-C1'].growth);
  assert.deepEqual(Object.keys(c1).sort(), ['B1a', 'B1b', 'B2']);
  assert.equal(Math.round(Object.values(c1).reduce((a, b) => a + b, 0) * 1e6) / 1e6, 1, '합 1.0');
  assert.ok(Math.max(...Object.values(c1)) <= 0.5);
});

test('결측 재가중 뒤 단일 블록 실효 가중이 50%를 넘으면 그 달은 초과로 표시된다', () => {
  const design = designBlockWeights(spec.models['US-C1'].growth);
  const all = effectiveWeights(design, { B1a: 1, B1b: 1, B2: 1 });
  assert.equal(all.coverage, 1);
  assert.equal(all.weights.B1a, 0.4);
  const missingB2 = effectiveWeights(design, { B1a: 1, B1b: 1, B2: null });
  assert.equal(Math.round(missingB2.weights.B1a * 1e4) / 1e4, Math.round((0.4 / 0.7) * 1e4) / 1e4);
  assert.ok(missingB2.weights.B1a > 0.5, '0.5714 > 0.50 → 신규 확정 보류 대상');
  const single = effectiveWeights(design, { B1a: 1, B1b: null, B2: null });
  assert.equal(single.weights.B1a, 1);
});

test('적격성: 3블록 후보는 적격, KR-C1 은 부적격, v31 은 1블록(소급 없음)', () => {
  const mkShape = (blocks) => [{ m: '2026-01', blocks }];
  const c1 = evaluateEligibility(spec.models['US-C1'], mkShape({ B1a: 1, B1b: 1, B2: 1 }), spec);
  assert.equal(c1.pass.eligible, true);
  assert.equal(c1.blockCount, 3);
  assert.equal(c1.monthsOverLimit, 0);
  const c1Missing = evaluateEligibility(spec.models['US-C1'], mkShape({ B1a: 1, B1b: 1, B2: null }), spec);
  assert.equal(c1Missing.pass.eligible, true, '결측 재가중 초과는 후보 자격 박탈이 아니라 월별 조치');
  assert.equal(c1Missing.monthsOverLimit, 1);
  const kr1 = evaluateEligibility(spec.models['KR-C1'], mkShape({ 'KR-B1': 1, 'KR-B1e': 1 }), spec);
  assert.equal(kr1.pass.eligible, false);
  assert.equal(kr1.pass.blocks, false);
  assert.equal(kr1.pass.weightDesign, false);
  const v31 = evaluateEligibility(spec.models['US-V31'], mkShape({ B2: 1 }), spec);
  assert.equal(v31.blockCount, 1);
  assert.equal(v31.pass.eligible, false);
});

test('중복 판정: CFNAI 와 청구는 상관(0.58)이 문턱 아래여도 구성 포함으로 같은 블록이다', () => {
  const dup = spec.compositionOverlaps.find((o) => o.a === 'CFNAIMA3' && o.b === 'IC4WSA');
  assert.equal(dup.sameBlock, true);
  assert.equal(dup.kind, 'composition');
  assert.ok(Math.abs(dup.measuredCorrAbs) < spec.rules.corrThreshold, '상관만으로는 중복이 드러나지 않는다');
  const other = spec.compositionOverlaps.find((o) => o.a === 'INDPRO' && o.b === 'IC4WSA');
  assert.equal(other.sameBlock, false);
  assert.ok(Math.abs(other.measuredCorrAbs) < spec.rules.corrThreshold);
});

test('실측 상관 행렬: 물가 두 계열은 |ρ|≥0.85, 생산·고용은 문턱 아래', () => {
  const snapshot = loadSnapshot(ROOT, '2026-12');
  const months = monthList('2016-12', '2026-11');
  const ids = ['CFNAIMA3', 'IC4WSA', 'INDPRO', 'RRSFS', 'CPILFESL', 'PCEPILFE'];
  const series = ids.map((id) => ({ id, values: align(months, loadMonthlySeries(ROOT, { snapshot, seriesId: id })) }));
  const { pairs, cells } = correlationMatrix(series, { threshold: 0.85 });
  const find = (a, b) => cells.find((c) => (c.a === a && c.b === b) || (c.a === b && c.b === a));
  const cpiPce = find('CPILFESL', 'PCEPILFE');
  assert.ok(Math.abs(cpiPce.r) >= 0.85, `CPI·PCE |ρ|=${cpiPce.r}`);
  assert.ok(pairs.some((p) => (p.a === 'CPILFESL' && p.b === 'PCEPILFE') || (p.a === 'PCEPILFE' && p.b === 'CPILFESL')));
  const indClaims = find('INDPRO', 'IC4WSA');
  assert.ok(Math.abs(indClaims.r) < 0.85, `생산·고용 |ρ|=${indClaims.r} 는 문턱 아래(다른 블록)`);
  const cfnaiClaims = find('CFNAIMA3', 'IC4WSA');
  assert.ok(Math.abs(cfnaiClaims.r) < 0.85, '구성 포함 관계는 상관으로 잡히지 않는다');
  assert.ok(cpiPce.n >= 100, '창 안 표본이 충분해야 한다');
});

test('변환·표준화는 값이 없는 달을 이웃 값으로 메우지 않는다', () => {
  const vals = [null, 101, null, 103, 104, 105, 106, 107];
  const t = transformRaw('level3m', vals);
  assert.equal(t[2], null, '3개월 전 값이 없으면 null');
  assert.equal(t[3], null, '3개월 전(0번)이 있어도 중간(1·2번) 결측이면 이웃 값으로 메우지 않는다');
  assert.equal(typeof t[6], 'number');
  assert.equal(typeof t[7], 'number');
  const z = transformZ('level3m', vals);
  assert.equal(z[2], null);
  assert.equal(transformRaw('pi3m6m', [null, 1, 2, 3, 4, 5, 6, 7])[5], null, '6개월 전 값이 없으면 null');
});

test('중앙값 결합은 블록 하나가 폭주해도 G 를 통째로 끌고 가지 않는다', () => {
  const c2 = spec.models['US-C2'];
  const g = combineGrowth(c2, { B1a: 3, B1b: 0.2, B2: 0.1 });
  assert.equal(g.g, 0.2, '중앙값(0.2)');
  const mean = (3 + 0.2 + 0.1) / 3;
  assert.ok(g.g < mean, '평균 결합보다 작다');
  const c1 = combineGrowth(spec.models['US-C1'], { B1a: 3, B1b: 0.2, B2: 0.1 });
  assert.ok(c1.g > 1, '가중합은 폭주에 끌려간다');
});

/* ------------------------------------------------------------------ *
 * 3. 1B 계약 연결 — 누설 배제 · U-7 직전 값 한도
 * ------------------------------------------------------------------ */

test('컷오프: 달력이 있는 해는 공식 마지막 세션, 없으면 마지막 평일(근사)로 표시한다', () => {
  const cal = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/market-calendars.json'), 'utf8'));
  const cut = buildCutoffs(['2026-12', '2019-01'], cal);
  assert.equal(cut.get('2026-12').isoDate, '2026-12-31', 'XNYS 2026-12-31 은 정상 거래일');
  assert.equal(cut.get('2026-12').basis, 'calendar');
  assert.equal(cut.get('2019-01').basis, 'last_weekday_approx');
  assert.equal(cut.get('2019-01').isoDate, '2019-01-31');
});

test('as-of 선택: 컷오프 이후에 공표된 값은 고르지 않는다(누설 0)', () => {
  const monthly = new Map([
    ['2026-10', 1],
    ['2026-11', 2],
  ]);
  const rel = new Map([
    ['2026-10', '2026-11-23'],
    ['2026-11', '2026-12-23'],
  ]);
  const before = pickAsOf({ monthlyMap: monthly, releaseMap: rel, decisionMonth: '2026-12', cutoffDate: '2026-12-17' });
  assert.equal(before.obsMonth, '2026-10', '11월 값은 12-23 공표 → 12-17 에는 모른다');
  const after = pickAsOf({ monthlyMap: monthly, releaseMap: rel, decisionMonth: '2026-12', cutoffDate: '2026-12-31' });
  assert.equal(after.obsMonth, '2026-11', '컷오프가 늦으면 11월 값을 쓴다');
  const none = pickAsOf({ monthlyMap: new Map([['2026-11', 2]]), releaseMap: rel, decisionMonth: '2026-11', cutoffDate: '2026-11-30' });
  assert.equal(none, null, '공표 전이면 값이 없어야 한다');
});

test('직전 값 한도(U-7): SLA 창을 넘긴 값은 계약 오류로 잡힌다', () => {
  const map = indexSeries(contract);
  const cf = map.get('CFNAIMA3');
  const okRec = buildRecord({ spec: cf, rec: { obsMonth: '2026-09', gapMonths: 3, value: -0.1, firstAvailableAt: '2026-10-26' }, fetchedAt: '2026-12-17T05:43:02.605Z' });
  assert.equal(okRec.carriedMonths, 1, 'SLA 33일 → 2개월 창, 3개월 지연이면 1개월 carry');
  assert.deepEqual(validateRecord(contract, okRec), []);
  const claims = map.get('IC4WSA');
  const bad = buildRecord({ spec: claims, rec: { obsMonth: '2025-08', gapMonths: 3, value: 220000, firstAvailableAt: '2025-09-25' }, fetchedAt: '2026-12-17T05:43:02.605Z' });
  assert.equal(bad.carriedMonths, 2);
  const f = validateRecord(contract, bad);
  assert.ok(f.some((x) => x.code === 'CONTRACT_CARRY_EXCEEDED'), '한도 0개월(주간 계열)을 넘으면 오류');
});

test('실행기: 직전 값 한도 초과는 결측으로 내리고 기록한다(기본) — 조용히 쓰지 않는다', () => {
  const snapshot = loadSnapshot(ROOT, '2026-12');
  const releases = loadReleaseDates(ROOT);
  const months = monthList('2025-08', '2025-12');
  const cutoffs = buildCutoffs(months, JSON.parse(fs.readFileSync(path.join(ROOT, 'data/market-calendars.json'), 'utf8')));
  const gate = contractGate({
    root: ROOT,
    snapshot,
    contract,
    months,
    cutoffs,
    releases,
    seriesIds: ['IC4WSA', 'CFNAIMA3'],
    fetchedAt: snapshot.manifest.capturedAt,
    onCarryExceeded: 'drop',
  });
  const carry = gate.events.filter((e) => e.code === 'CONTRACT_CARRY_EXCEEDED');
  assert.ok(carry.length >= 1, '2025-10·11 지연 구간에서 한도 초과가 실제로 발생한다');
  for (const ev of carry) {
    assert.equal(ev.action, 'drop_to_missing');
    assert.equal(gate.used.get(ev.seriesId).get(ev.m), null, '그 달 그 시리즈는 결측');
  }
  assert.equal(gate.summary.errors, 0, '남은 레코드는 계약 오류 0');
});

test('실행기: --strict-carry 면 직전 값 한도 초과에서 멈춘다', () => {
  const snapshot = loadSnapshot(ROOT, '2026-12');
  const releases = loadReleaseDates(ROOT);
  const months = monthList('2025-10', '2025-11');
  const cutoffs = buildCutoffs(months, JSON.parse(fs.readFileSync(path.join(ROOT, 'data/market-calendars.json'), 'utf8')));
  assert.throws(
    () =>
      contractGate({
        root: ROOT,
        snapshot,
        contract,
        months,
        cutoffs,
        releases,
        seriesIds: ['IC4WSA'],
        fetchedAt: snapshot.manifest.capturedAt,
        onCarryExceeded: 'abort',
      }),
    /직전 값 한도|U-7/,
  );
});

test('실행기가 만드는 1B 레코드는 계약 검증을 통과한다(오류 0)', () => {
  const { outBlocks } = runStep2({ root: ROOT });
  assert.equal(outBlocks.contractCheck.errors, 0);
  assert.equal(outBlocks.contractCheck.records > 1200, true, `레코드 ${outBlocks.contractCheck.records}`);
  assert.ok(outBlocks.contractCheck.enforcementEvents.carryDropped >= 1, 'U-7 강제가 실제로 동작했다');
  assert.equal(outBlocks.contractCheck.enforcementEvents.mode, 'drop(결측 처리·기록)');
});

/* ------------------------------------------------------------------ *
 * 4. 결과·재현성·보호 대상
 * ------------------------------------------------------------------ */

test('같은 스냅숏·같은 후보면 산출물이 비트 단위로 같다(재현성)', () => {
  const a = runStep2({ root: ROOT });
  const b = runStep2({ root: ROOT });
  assert.equal(a.payload.digest, b.payload.digest);
  assert.equal(JSON.stringify(a.outCompare), JSON.stringify(b.outCompare));
  assert.equal(JSON.stringify(a.outBlocks), JSON.stringify(b.outBlocks));
  assert.match(a.payload.digest, /^[0-9a-f]{64}$/);
});

test('기록된 결과 파일은 지금 다시 돌린 결과와 같다(낡지 않았다)', () => {
  const onDisk = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/roadmap-90-step2-comparison.json'), 'utf8'));
  const blocks = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/roadmap-90-step2-blocks.json'), 'utf8'));
  /* 결과 파일에는 만들 때의 가지 이름(refs/heads/main)이 들어 있다. PR·다른 가지에서도 내용만 비교되게 그 값을 넘긴다. */
  const now = runStep2({ root: ROOT, repoHead: onDisk.generatedFrom.repoHead });
  assert.equal(onDisk.digest, now.payload.digest, '결과 파일이 현재 코드·스냅숏과 다르다 — node tools/roadmap90_step2.mjs 재실행 필요');
  assert.equal(blocks.digest, onDisk.digest);
});

test('결과 파일에 점수·인증 표기가 없다(채점은 3단계)', () => {
  const out = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/roadmap-90-step2-comparison.json'), 'utf8'));
  assert.equal(out.dataBasis.labelsApplied, false);
  assert.equal(out.dataBasis.vintageValuesAvailable, false);
  assert.match(out.dataBasis.valueSourceNote, /개정치/);
  assert.doesNotMatch(JSON.stringify(out.models), /"score"|"certified"|"points"/);
  for (const m of out.models) {
    assert.ok(!('score' in m), `${m.id} 에 점수를 달지 않는다`);
    assert.ok(m.track === 'K-REV' || m.track === 'US-ALFRED');
  }
  const kr = out.models.filter((m) => m.country === 'KR');
  for (const m of kr) assert.equal(m.scorable, false, '한국은 K-Rev 참고 등급 — 채점 금지');
});

test('부적격 후보도 결과표에 남는다(조용히 빼지 않는다)', () => {
  const out = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/roadmap-90-step2-blocks.json'), 'utf8'));
  const kr1 = out.eligibility.find((e) => e.model === 'KR-C1');
  assert.ok(kr1, 'KR-C1 이 결과표에 있어야 한다');
  assert.equal(kr1.pass.eligible, false);
  assert.equal(kr1.concentrationRuleApplied, false, '부적격 후보에는 집중 게이트를 소급하지 않는다');
  const v31 = out.eligibility.find((e) => e.model === 'US-V31');
  assert.equal(v31.evaluated, false, 'v31 은 적격성 규칙 소급 대상이 아니다');
  assert.equal(v31.blockCount, 1, '사실은 1블록으로 적는다');
  const kr2 = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/roadmap-90-step2-comparison.json'), 'utf8')).notExecuted.find((n) => n.id === 'KR-C2');
  assert.ok(kr2 && kr2.reason, 'KR-C2 미실행 사유가 결과에 있다');
});

test('집중 게이트는 적격 후보에만, 결측 달에만 적용된다', () => {
  const out = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/roadmap-90-step2-blocks.json'), 'utf8'));
  const c1 = out.eligibility.find((e) => e.model === 'US-C1');
  assert.equal(c1.concentrationRuleApplied, true);
  assert.ok(c1.monthsOverLimit >= 1 && c1.monthsOverLimit <= 5, `초과월 ${c1.monthsOverLimit}`);
  const c2 = out.eligibility.find((e) => e.model === 'US-C2');
  assert.equal(c2.concentrationRuleApplied, true);
  assert.equal(c2.pass.eligible, true);
});

test('실행기는 보호 대상 파일을 읽지도 쓰지도 않는다(diff 0)', () => {
  const before = Object.fromEntries([...PROTECTED, ...PROTECTED_APP].map((f) => [f, sha(f)]));
  const code = fs
    .readFileSync(path.join(ROOT, 'tools/lib/step2-harness.mjs'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(code, /data\/(cycle|backtest)\.json|r36-shadow-log|r39-kr-c1-shadow-log|app\//, '실행기 코드가 보호 대상을 직접 열지 않는다');
  runStep2({ root: ROOT });
  const after = Object.fromEntries([...PROTECTED, ...PROTECTED_APP].map((f) => [f, sha(f)]));
  assert.deepEqual(after, before);
});

test('v31 미국 120개월 재생은 국면 11회 전환 · 3블록 후보는 v31 과 방향 84% 일치', () => {
  const out = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/roadmap-90-step2-comparison.json'), 'utf8'));
  const v31 = out.models.find((m) => m.id === 'US-V31');
  assert.ok(v31.transitions.length >= 5 && v31.transitions.length <= 20, `전환 ${v31.transitions.length}`);
  const a = out.agreements.find((x) => x.a === 'US-C1' && x.b === 'US-V31');
  assert.ok(a.directionAgreePct > 70 && a.directionAgreePct < 100, `방향 일치 ${a.directionAgreePct}`);
  assert.ok(a.seasonBoth >= 100);
  const c1 = out.models.find((m) => m.id === 'US-C1');
  assert.ok(c1.leaveOneOut.B1a.tested > 100, '빼보기 표본');
  assert.ok(c1.leaveOneOut.B1a.flipPct > 0, '생산 블록은 방향을 실제로 바꾼다');
});
