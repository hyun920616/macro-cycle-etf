/**
 * 로드맵 90 v36 — 42R P0-1(룩어헤드 공격 · 플라시보 음성대조 · audit/v36 감사 번들 뼈대 · ALFRED/T10Y3M 점검) 고정 테스트
 *
 * 여기서는 산출물(audit/v36/*)과 순수 도구(tools/lib/audit-v36.mjs, v36_leakage_audit.mjs)를 검증한다.
 * 전체 룩어헤드 감사 재실행(약 26초)은 테스트가 아니라 `bash audit/v36/reproduce.sh` 가 한다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { checkRefreshable, isRefreshable } from './data-refresh-guard.mjs';
import { LEDGER_FILES, assertLedgerAppendOnly } from './ledger-append-only.mjs';
import { assertPin, isPinned } from './pins.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const AUDIT = path.join(ROOT, 'audit/v36');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const sha = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');
const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let cell = '';
  let inQ = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 1; } else inQ = false;
      } else cell += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (ch !== '\r') cell += ch;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return { header: rows[0], rows: rows.slice(1).filter((r) => r.some((c) => c !== '')) };
};

const auditLib = await import('../tools/lib/audit-v36.mjs');
const bundle = await import('../tools/v36_bundle.mjs');
const leakMod = await import('../tools/v36_leakage_audit.mjs');

/* ------------------------------------------------------------------ *
 * 1. 룩어헤드 감사 — 산출물
 * ------------------------------------------------------------------ */

test('V36-1 룩어헤드 감사 산출물: PASS · 시나리오 8 × 컷오프 120 · 불일치 0 · 1비트 불변', () => {
  const out = readJson('audit/v36/leakage-audit.json');
  assert.equal(out.schema, 'audit-v36-leakage/v1');
  assert.equal(out.status, 'PASS');
  assert.equal(out.generatedAt, undefined, '결정적 산출물에는 시각이 없다');
  assert.equal(out.summary.bitIdentical, true);
  assert.equal(out.summary.totalMismatches, 0);
  assert.ok(out.summary.totalCompared > 1000000);
  assert.equal(out.results.macro.length, leakMod.SCENARIOS.length);
  assert.equal(out.results.macro.length, 8);
  assert.equal(out.cutoffs.macroCutoffCount, 120);
  assert.equal(out.cutoffs.first, '2016-12');
  assert.equal(out.cutoffs.last, '2026-11');
  assert.equal(out.results.price.length, 4);
  assert.equal(out.summary.price.cutoffs, 12);

  let asPub = 0;
  let gate = 0;
  let price = 0;
  for (const r of out.results.macro) {
    assert.equal(r.asPublished.mismatches, 0, `${r.id} asPublished 불일치`);
    assert.equal(r.contractGate.mismatches, 0, `${r.id} contractGate 불일치`);
    assert.ok(r.asPublished.mutatedEntries > 0, `${r.id} 공격이 실제로 값을 바꿔야 한다`);
    assert.ok(r.contractGate.mutatedEntries > 0, `${r.id} 공격이 실제로 값을 바꿔야 한다`);
    assert.equal(r.asPublished.perCutoff.length, 120);
    assert.equal(r.contractGate.perCutoff.length, 120);
    for (const pc of [...r.asPublished.perCutoff, ...r.contractGate.perCutoff]) assert.equal(pc.mismatches, 0);
    asPub += r.asPublished.compared;
    gate += r.contractGate.compared;
  }
  for (const r of out.results.price) {
    assert.equal(r.mismatches, 0, `${r.id} 주가 불일치`);
    assert.equal(r.perCutoff.length, 12);
    price += r.compared;
  }
  assert.equal(asPub, out.summary.asPublished.compared);
  assert.equal(gate, out.summary.contractGate.compared);
  assert.equal(price, out.summary.price.compared);
  assert.equal(asPub + gate + price, out.summary.totalCompared);
  assert.equal(out.results.macro[0].asPublished.runLabel, '[실측-당시값]');
  assert.equal(out.results.macro[0].contractGate.runLabel, '[참고-개정치]');
});

test('V36-2 룩어헤드 감사 기준선 충실성·양성 대조: v35 원장 0차이 · 누설 검출 능력 확인', () => {
  const out = readJson('audit/v36/leakage-audit.json');
  assert.deepEqual(out.baselineFidelity.asPublishedLedgerVsV35Replay, { comparedRecords: 720, differences: 0 });
  assert.equal(out.baselineFidelity.gateUsedVsContractGate.differences, 0);
  assert.equal(out.baselineFidelity.gateUsedVsContractGate.compared, 11 * 120);
  assert.equal(out.summary.trimEquivalence.mismatches, 0);
  assert.equal(out.summary.harnessSelfTest.pastMutation.detected, true, '과거 값 변조를 검출해야 한다(비공허성)');
  assert.ok(out.summary.harnessSelfTest.pastMutation.mismatches > 0);
  assert.equal(out.summary.harnessSelfTest.leakySelector.detected, true, '누설 선택기(+45일)를 검출해야 한다');
  assert.equal(out.summary.harnessSelfTest.leakySelector.differences, 6);
  /* 근접 경계(참고): 같은 달 미공표 값 변조는 선택 결과 불변 */
  assert.equal(out.nearBoundary.valueTamper.outcomeMismatches, 0);
  assert.ok(out.nearBoundary.checked > 0);
  /* 컷오프별 기준선 지문 120개 */
  assert.equal(Object.keys(out.inputs.baselineStateHashes).length, 120);
});

test('V36-3 공격은 t 이후(t+1~미래) 관측월만 바꾼다 — 경계 단위 검증', () => {
  const monthly = new Map([
    ['S', new Map([['2020-01', 10], ['2020-02', 11], ['2020-03', 12], ['2020-04', 13], ['2020-05', 14]])],
  ]);
  const releases = new Map([
    ['S', new Map([['2020-01', '2020-02-28'], ['2020-02', '2020-03-28'], ['2020-03', '2020-04-28'], ['2020-04', '2020-05-28'], ['2020-05', '2020-06-28']])],
  ]);
  /* 기준 시점 t=2020-03 컷오프 2020-03-31: 2020-03 관측은 2020-04-28 공표(아직 미공표)지만 't 이전 관측월'이라
   * 공격 대상은 strictly future(t+1=2020-04 이후)뿐이다. */
  for (const sc of leakMod.SCENARIOS) {
    const att = leakMod.attackMonthlyMaps({ monthly, releases, tMonth: '2020-03', cutoffIso: '2020-03-31', scenario: sc.id });
    const vm = att.monthly.get('S');
    const rm = att.releases.get('S');
    for (const keep of ['2020-01', '2020-02', '2020-03']) {
      assert.equal(vm.get(keep), monthly.get('S').get(keep), `${sc.id}: ${keep} 값 불변`);
      assert.equal(rm.get(keep), releases.get('S').get(keep), `${sc.id}: ${keep} 공표일 불변`);
    }
    assert.ok(att.mutatedEntries > 0, `${sc.id}: 실제 변조가 있어야 한다`);
    if (sc.id === 'future_delete') {
      assert.equal(vm.has('2020-04'), false);
      assert.equal(rm.has('2020-05'), false);
    }
    if (sc.id === 'future_release_rewind') assert.equal(rm.get('2020-04'), '1900-01-01');
    if (sc.id === 'future_insert_extreme') assert.equal(vm.has('2020-04'), true);
    if (sc.id === 'future_extreme') assert.ok(vm.get('2020-04') === 0 || Math.abs(vm.get('2020-04')) === 1e12, sc.id);
  }
  /* 원본 Map 은 변형되지 않는다 */
  assert.equal(monthly.get('S').get('2020-04'), 13);
});

/* ------------------------------------------------------------------ *
 * 2. 플라시보 음성대조
 * ------------------------------------------------------------------ */

test('V36-4 플라시보 음성대조: 시드 고정 30회 × 블록 12개월 · 원자료 180행(월별 120행)', () => {
  const out = readJson('audit/v36/negative-controls.json');
  assert.equal(out.schema, 'audit-v36-negative-controls/v1');
  assert.equal(out.generatedAt, undefined);
  assert.equal(out.design.permutations, 30);
  assert.equal(out.design.blockLength, 12);
  assert.equal(out.design.seedBase, 'audit-v36-negctl-2026-12-18');
  assert.equal(out.design.sensitivity.length, 2);
  assert.equal(out.raw.asPublished.length, 30 * 4);
  assert.equal(out.raw.kRev.length, 30 * 2);
  assert.equal(out.raw.asPublished.length + out.raw.kRev.length, 180);
  for (const r of out.raw.asPublished) {
    assert.equal(r.rows.m.length, 120);
    assert.equal(r.rows.g.length, 120);
    assert.equal(r.rows.season.length, 120);
    assert.ok(r.seed && Object.keys(r.seed).length === 6);
    assert.ok(r.transitions.every((m) => r.rows.m.includes(m)));
  }
  /* 원자료에서 다시 센 신호 수가 집계와 일치한다(집계 전 원자료 검증) */
  for (const model of ['US-V31', 'US-BASE', 'US-C1', 'US-C2']) {
    const counted = out.raw.asPublished.filter((r) => r.model === model).map((r) => r.transitions.length);
    assert.deepEqual(counted, out.placebo.asPublished.models[model].distribution.signals);
  }
});

test('V36-5 플라시보: 자기상관 보존·다중집합 보존·비율 CI 동반·실제 대비 차이 집계', () => {
  const out = readJson('audit/v36/negative-controls.json');
  for (const s of out.autocorrelationCheck.asPublished.series) {
    assert.equal(s.multisetPreservedPermutations, 30, `${s.id} 다중집합 보존`);
    assert.equal(s.permutations, 30);
    /* 단기 자기상관이 0 으로 붕괴하지 않는다(블록 안 순서 보존) */
    assert.ok(Math.abs(s.placeboLag1Mean) > 0.5, `${s.id} placebo lag1 ${s.placeboLag1Mean}`);
    assert.ok(Math.abs(s.placeboLag1Mean - s.originalLag1) < 0.25, `${s.id} 원본 대비 lag1 차이`);
  }
  assert.equal(Object.keys(out.comparison.asPublished).length, 4);
  assert.equal(Object.keys(out.comparison.kRev).length, 2);
  for (const group of ['asPublished', 'kRev']) {
    for (const [id, c] of Object.entries(out.comparison[group])) {
      assert.ok(c.real.signalRate.numerator >= 0 && c.real.signalRate.denominator === 120, `${id} 분자/분모`);
      assert.equal(c.real.signalRate.ci95.method, 'Clopper-Pearson');
      assert.ok(c.real.signalRate.ci95.low >= 0 && c.real.signalRate.ci95.high <= 1);
      assert.equal(c.real.falseAlarms + c.real.hitsWithin3m, c.real.regimeSignals, `${id} 위양성+적중=신호`);
      assert.equal(c.placebo.permutations, 30);
      const dist = out.placebo[group].models[id].distribution.signals;
      assert.equal(dist.length, 30);
      const mean = dist.reduce((s, x) => s + x, 0) / dist.length;
      assert.ok(Math.abs(mean - c.placebo.signalsMean) < 1e-3, `${id} 평균 일치`);
      assert.ok(c.difference.empiricalP_placebo_ge_real > 0 && c.difference.empiricalP_placebo_ge_real <= 1);
      assert.equal(c.placebo.pooled.months, 3600);
      assert.equal(c.placebo.pooled.rate.numerator, dist.reduce((s, x) => s + x, 0));
      assert.ok(c.placebo.pooled.rate.ci95.low >= 0 && c.placebo.pooled.rate.ci95.high <= 1);
    }
  }
  /* 이번 실측 고정: US-V31 실제 7/120 · 플라시보 평균 5.1333 */
  assert.equal(out.comparison.asPublished['US-V31'].real.regimeSignals, 7);
  assert.equal(out.comparison.asPublished['US-V31'].placebo.signalsMean, 5.1333);
  /* KR 라벨은 잠정치 표기 */
  assert.ok(JSON.stringify(out.design.labelGrades).includes('[잠정치]'));
});

/* ------------------------------------------------------------------ *
 * 3. 도구 단위 — 블록 치환·Clopper-Pearson
 * ------------------------------------------------------------------ */

test('V36-6 blockPermute: 값 다중집합 보존 · 블록 내부 순서 보존 · 시드 고정 재현', () => {
  const arr = Array.from({ length: 20 }, (_, i) => i + 1);
  const rng1 = auditLib.mulberry32(auditLib.seedOf('seed-a'));
  const rng2 = auditLib.mulberry32(auditLib.seedOf('seed-a'));
  const a = auditLib.blockPermute(arr, 6, rng1);
  const b = auditLib.blockPermute(arr, 6, rng2);
  assert.deepEqual(a.permuted, b.permuted, '같은 시드 → 같은 치환');
  assert.deepEqual([...a.permuted].sort((x, y) => x - y), arr, '다중집합 보존');
  /* 각 블록 안의 값이 원본에서 연속 구간이어야 한다 */
  let pos = 0;
  for (const blk of a.blocks) {
    const want = arr.slice(blk.fromIndex, blk.fromIndex + blk.length);
    assert.deepEqual(a.permuted.slice(pos, pos + blk.length), want);
    pos += blk.length;
  }
  assert.ok(a.order.some((x, i) => x !== i), '적어도 한 블록은 자리가 바뀐다');
});

test('V36-7 Clopper-Pearson 95% CI: 꼬리 닫힌식·대표본 Wilson 대체·rateBlock 형식', () => {
  const zero = auditLib.clopperPearson(0, 3221);
  assert.equal(zero.low, 0);
  assert.ok(Math.abs(zero.high - (1 - Math.pow(0.025, 1 / 3221))) < 1e-12);
  const full = auditLib.clopperPearson(3221, 3221);
  assert.equal(full.high, 1);
  assert.ok(Math.abs(full.low - Math.pow(0.025, 1 / 3221)) < 1e-12);
  const mid = auditLib.clopperPearson(5, 10);
  assert.ok(Math.abs(mid.low - 0.187086) < 1e-4, `low ${mid.low}`);
  assert.ok(Math.abs(mid.high - 0.812914) < 1e-4, `high ${mid.high}`);
  const tail = auditLib.clopperPearson(154, 3600); // 꼬리에 가까워 n 커도 CP 정확 계산
  assert.equal(tail.approx, undefined);
  const big = auditLib.clopperPearson(1800, 3600); // 양꼬리 대표본 → Wilson 대체
  assert.equal(big.approx, true);
  const rb = auditLib.rateBlock(2, 3221);
  assert.equal(rb.ci95.method, 'Clopper-Pearson');
  assert.equal(rb.numerator, 2);
  assert.equal(rb.denominator, 3221);
  const rbBig = auditLib.rateBlock(1800, 3600);
  assert.match(rbBig.ci95.method, /Wilson/);
  assert.equal(auditLib.rateBlock(0, 0).ci95, null);
});

/* ------------------------------------------------------------------ *
 * 4. ALFRED 2011~2016 · T10Y3M 실측
 * ------------------------------------------------------------------ */

test('V36-8 ALFRED 2011~2016 5계열 수령 · T10Y3M 개정 실측(2건, max|Δ|=0.01, 0선교차 0) · 무개정 단정 불가', () => {
  const out = readJson('audit/v36/alfred-probe.json');
  assert.equal(out.schema, 'audit-v36-alfred-probe/v1');
  assert.equal(out.generatedAt, undefined);
  assert.equal(out.summary.series2011_2016Fetched, 5);
  for (const id of ['INDPRO', 'RRSFS', 'IC4WSA', 'CPILFESL', 'PCEPILFE']) {
    const s = out.part1_initialRelease2011_2016.series[id];
    assert.ok(s && !s.missing, `${id} 수령`);
    assert.equal(s.sha256, sha(`audit/v36/alfred-raw/${s.file}`), `${id} ZIP 해시`);
    assert.equal(s.firstPeriod.slice(0, 7), '2011-01');
    assert.equal(s.warmupMonths2011_2014, 48, `${id} 2011~2014 워밍업 48개월`);
    assert.equal(s.anomalies.length, 0);
    assert.equal(s.valueRuleOk, true);
  }
  const t = out.part2_t10y3m;
  assert.equal(t.initialRelease.availableFirst, '2014-01-27');
  assert.equal(t.initialRelease.missingRange, '2011-01-01~2014-01-26');
  assert.match(t.initialRelease.label, /확인불가/);
  assert.equal(t.initialRelease.chunks.length, 2);
  assert.equal(t.initialRelease.chunks[0].rows, 409);
  assert.equal(t.initialRelease.chunks[0].blankHolidayRows, 15);
  assert.equal(t.initialRelease.chunks[1].rows, 325);
  const rev = t.revisionScan;
  assert.equal(rev.fileCount, 13);
  assert.equal(rev.vintagesTotal, 3183);
  assert.equal(rev.vintageColumns, 3182);
  assert.equal(rev.observationDates, 3221);
  assert.deepEqual(rev.observationRange, { first: '2014-01-27', last: '2026-12-17' });
  assert.equal(rev.revisionCount, 2);
  assert.equal(rev.maxAbsDelta, 0.01);
  assert.equal(rev.zeroCrossCount, 0);
  assert.deepEqual(rev.revisions.map((r) => r.observationDate), ['2022-04-01', '2022-05-18']);
  assert.deepEqual(rev.revisions[0].sequence.map((x) => x.value), [1.85, 1.86]);
  assert.equal(rev.revisions.every((r) => r.zeroCrossed === false), true);
  assert.equal(rev.revisionRate.numerator, 2);
  assert.equal(rev.revisionRate.denominator, 3221);
  assert.equal(rev.zeroCrossRateAmongObservations.numerator, 0);
  assert.equal(t.verdict.noRevisionClaimAllowed, false);
  assert.match(t.verdict.statement, /무개정/);
  assert.match(t.verdict.statement, /확인불가/);
  /* 원자료 파일 해시 전부 기록 (P0-2 에서 CFNAIMA3_4_2011_2016.zip 1개 추가 → 21개) */
  const rawFiles = fs.readdirSync(path.join(AUDIT, 'alfred-raw')).sort();
  assert.equal(Object.keys(out.rawFiles).length, 21);
  assert.ok(rawFiles.includes('CFNAIMA3_4_2011_2016.zip'));
  for (const f of rawFiles) assert.equal(out.rawFiles[f], sha(`audit/v36/alfred-raw/${f}`), f);
  /* P0-2 추가 CFNAIMA3 앞단 */
  assert.equal(out.part3_cfnai2011_2016.rows, 67);
  assert.equal(out.part3_cfnai2011_2016.firstPeriod, '2011-05-01');
  assert.deepEqual(out.part3_cfnai2011_2016.missingBeforeFirstVintage, ['2011-01', '2011-02', '2011-03', '2011-04']);
});

test('V36-9 ALFRED 수령 로그: 스크립트 POST 경로·오류·450 한도·2026-12-17 상한 기록', () => {
  const log = readJson('audit/v36/alfred-fetch-log.json');
  assert.equal(log.schema, 'audit-v36-alfred-fetch-log/v1');
  assert.equal(log.vintagePages.T10Y3M.first, '2014-01-27');
  assert.equal(log.vintagePages.T10Y3M.vintages, 3183);
  const errs = log.errorsObserved.map((e) => e.body).join('\n');
  assert.match(errs, /No vintages dates have been specified/);
  assert.match(errs, /450 vintages at one time/);
  assert.match(errs, /Data is not available after 2026-12-17/);
  assert.match(log.conclusion.autoBulkWithoutApiKey, /selected_vintage_dates/);
});

/* ------------------------------------------------------------------ *
 * 5. 감사 번들 — coverage-matrix · definition-grid · independent-benchmark · rubric
 * ------------------------------------------------------------------ */

const ALLOWED_GRADES = new Set(['[실측-당시값]', '[참고-개정치]', '[잠정치]', '[합성-스트레스]', '[확인불가]']);
const GRADE_RE = /\[(실측-당시값|참고-개정치|잠정치|합성-스트레스|확인불가)\]/;

test('V36-10 coverage-matrix.csv: 헤더 잠금 · 퍼센트 단독 금지(분자/분모/CI 동반) · 5단계 라벨', () => {
  const text = readText('audit/v36/coverage-matrix.csv');
  const { header, rows } = parseCsv(text);
  assert.deepEqual(header, bundle.COVERAGE_COLUMNS);
  assert.ok(rows.length >= 70, `행 수 ${rows.length}`);
  const byId = new Map();
  for (const r of rows) {
    const o = Object.fromEntries(header.map((h, i) => [h, r[i]]));
    assert.ok(o.item_id && !byId.has(o.item_id), `item_id 중복/누락 ${o.item_id}`);
    byId.set(o.item_id, o);
    assert.ok(ALLOWED_GRADES.has(o.grade_label), `${o.item_id} 라벨 ${o.grade_label}`);
    if (o.point_pct !== '') {
      assert.notEqual(o.numerator, '', `${o.item_id}: 퍼센트 단독 표기 금지 — 분자 필요`);
      assert.notEqual(o.denominator, '', `${o.item_id}: 분모 필요`);
      assert.notEqual(o.ci95_low_pct, '', `${o.item_id}: CI 하한 필요`);
      assert.notEqual(o.ci95_high_pct, '', `${o.item_id}: CI 상한 필요`);
      assert.ok(Number(o.ci95_low_pct) <= Number(o.point_pct) + 1e-9 && Number(o.point_pct) <= Number(o.ci95_high_pct) + 1e-9, `${o.item_id}: CI 포함관계`);
    } else {
      /* P0-3 비율이 아닌 관측값 행(CP 단측 상한 · 관측 최대 괴리 · 전환점 차이)은 note 에 값과 근거를 갖는다. 그 밖의 비율 없음 행은 [확인불가] + 사유. */
      const nonRateMetrics = new Set(['flip_rate_cp_upper95_one_sided', 'official_vs_coincident_local_extremum_diff_months']);
      const isNonRate = nonRateMetrics.has(o.metric) || o.metric.startsWith('observed_max_abs_discrepancy');
      if (isNonRate) {
        assert.notEqual(o.note, '', `${o.item_id}: 비율 아님 — note 에 값 필요`);
      } else {
        assert.equal(o.grade_label, '[확인불가]', `${o.item_id}: 비율 없음이면 [확인불가] 라벨이어야 한다`);
        assert.notEqual(o.excluded_or_unverified_reason, '', `${o.item_id}: 미검증 사유 필요`);
      }
    }
    assert.ok(o.period_start && o.period_end, `${o.item_id}: 기간 필요`);
    assert.ok(o.source_file, `${o.item_id}: 출처 파일`);
  }
  assert.equal(byId.get('US-ASP-INDPRO-initial').numerator, '120');
  assert.equal(byId.get('US-ASP-INDPRO-initial').denominator, '120');
  assert.equal(byId.get('US-ASP-RRSFS-usable').numerator, '118');
  assert.equal(byId.get('US-ASP-US-V31-direction-ready').numerator, '79');
  assert.equal(byId.get('US-ASP-US-V31-with-alerts').grade_label, '[확인불가]');
  assert.equal(byId.get('US-REV-US-V31-false-alarms').numerator, '5');
  assert.equal(byId.get('US-REV-US-V31-false-alarms').excluded_or_unverified_n, '0');
  assert.equal(byId.get('KR-REV-KR-BASE-unconfirmed').numerator, '71'); // 2027-01-01 근원 CPI 항목 수정(50 → 71)
  assert.equal(byId.get('P01-T10Y3M-REVISION-RATE').numerator, '2');
  assert.equal(byId.get('P01-T10Y3M-REVISION-RATE').denominator, '3221');
  assert.equal(byId.get('P01-T10Y3M-ZERO-CROSS').numerator, '0');
  assert.equal(byId.get('P01-LEAK-US-ASP').mismatches, undefined);
  assert.equal(byId.get('P01-LEAK-US-ASP').numerator, byId.get('P01-LEAK-US-ASP').denominator);
  assert.equal(byId.get('P01-NEG-US-REAL-US-V31').numerator, '7');
  assert.equal(byId.get('P01-NEG-US-REAL-US-V31').denominator, '120');
});

test('V36-11 definition-grid.csv · independent-benchmark.csv: P0-2에서 48칸·8+6행 실측으로 채움(스키마 동일)', () => {
  const dg = parseCsv(readText('audit/v36/definition-grid.csv'));
  assert.deepEqual(dg.header, bundle.DEFGRID_COLUMNS);
  assert.equal(dg.rows.length, 3 * 4 * 2 * 2); // 매칭창 3 × 정의 4 × 기준일 2 × 국가 2 = 48
  const dgRows = dg.rows.map((r) => Object.fromEntries(dg.header.map((h, i) => [h, r[i]])));
  assert.equal(new Set(dgRows.map((r) => r.match_window_months)).size, 3);
  assert.equal(new Set(dgRows.map((r) => r.transition_definition)).size, 4);
  assert.deepEqual([...new Set(dgRows.map((r) => r.reference_basis))].sort(), ['decision_month', 'signal_month']);
  assert.equal(new Set(dgRows.map((r) => r.cell_id)).size, 48);
  for (const r of dgRows) {
    assert.equal(r.status, 'FILLED_P0-2');
    assert.equal(r.lock_state, 'VALUES_LOCKED_P0-2');
    assert.ok(['[실측-당시값]', '[참고-개정치]'].includes(r.value_status), r.cell_id);
    assert.notEqual(r.value_numerator, '', r.cell_id);
    assert.notEqual(r.value_denominator, '', r.cell_id);
    assert.notEqual(r.value_pct, '', r.cell_id);
    assert.notEqual(r.ci95_low_pct, '', r.cell_id);
    assert.notEqual(r.ci95_high_pct, '', r.cell_id);
    assert.ok(Number(r.ci95_low_pct) <= Number(r.value_pct) + 1e-9 && Number(r.value_pct) <= Number(r.ci95_high_pct) + 1e-9, r.cell_id);
    assert.equal(r.denominator_official_turning_points, '2');
    assert.equal(r.window_start, '2016-12');
    assert.equal(r.window_end, '2026-11');
  }
  const bm = parseCsv(readText('audit/v36/independent-benchmark.csv'));
  assert.deepEqual(bm.header, bundle.BENCH_COLUMNS);
  assert.equal(bm.rows.length, 4 * 2 + 6); // 기준선 8행 + 우리 모형 6행
  const bmRows = bm.rows.map((r) => Object.fromEntries(bm.header.map((h, i) => [h, r[i]])));
  assert.deepEqual([...new Set(bmRows.filter((r) => r.benchmark_id.startsWith('BM-')).map((r) => r.benchmark_id.replace(/^BM-(US|KR)-/, '')))].sort(), ['always_alert', 'prev_month_hold', 'random_direction', 'single_indicator']);
  assert.deepEqual(bmRows.filter((r) => r.benchmark_id.startsWith('MODEL-')).map((r) => r.benchmark_id), ['MODEL-US-US-V31', 'MODEL-US-US-BASE', 'MODEL-US-US-C1', 'MODEL-US-US-C2', 'MODEL-KR-KR-BASE', 'MODEL-KR-KR-C1']);
  for (const r of bmRows) {
    assert.equal(r.status, 'FILLED_P0-2');
    assert.equal(r.lock_state, 'VALUES_LOCKED_P0-2');
    assert.notEqual(r.numerator_matched, '', r.benchmark_id);
    assert.notEqual(r.denominator_turning_points, '', r.benchmark_id);
    assert.notEqual(r.value_pct, '', r.benchmark_id);
    assert.notEqual(r.ci95_low_pct, '', r.benchmark_id);
    assert.notEqual(r.ci95_high_pct, '', r.benchmark_id);
    assert.ok(r.definition.length > 10);
  }
});

test('V36-12 rubric-evidence.md: 채점표 4행 존재 · 참조 파일:라인 실재', () => {
  const md = readText('audit/v36/rubric-evidence.md');
  for (const row of ['현지 경제 대표성 (30)', '발표시차·개정·결측 (25)', '판정·화면 해석 (25)', '독립 검증·교차 확인 (20)']) {
    assert.ok(md.includes(row), `채점표 행 누락: ${row}`);
  }
  for (const label of ['[실측-당시값]', '[참고-개정치]', '[합성-스트레스]', '[확인불가]']) assert.ok(md.includes(label), label);
  /* `경로:줄` 참조를 모아 파일 존재·라인 범위를 확인 */
  const refs = [...md.matchAll(/`([A-Za-z0-9_./-]+\.(?:mjs|js)):(\d+)`/g)].map((m) => ({ file: m[1], line: Number(m[2]) }));
  assert.ok(refs.length >= 8, `참조 ${refs.length}`);
  for (const r of refs) {
    const abs = path.join(ROOT, r.file);
    assert.ok(fs.existsSync(abs), `참조 파일 없음 ${r.file}`);
    const n = fs.readFileSync(abs, 'utf8').split('\n').length;
    assert.ok(r.line >= 1 && r.line <= n, `${r.file}:${r.line} 범위 초과(총 ${n}줄)`);
  }
  /* 라인 참조가 가리키는 함수가 실제로 그 근처에 있다 */
  const vint = readText('tools/lib/vintage-select.mjs').split('\n');
  assert.match(vint[96], /export function selectAsOf/);
  const cyc = readText('engine/cycle.js').split('\n');
  assert.match(cyc[232], /export function classifySides/);
  assert.match(cyc[378], /export function confirmSeasons/);
  assert.match(cyc[157], /export function rollingZ/);
});

/* ------------------------------------------------------------------ *
 * 6. manifest·보호 파일·reproduce.sh
 * ------------------------------------------------------------------ */

test('V36-13 manifest.json: 모든 입력/출력 파일 SHA-256 이 디스크와 일치 · 보호 파일 무변경', () => {
  const m = readJson('audit/v36/manifest.json');
  assert.equal(m.schema, 'audit-v36-manifest/v1');
  assert.ok(m.commitHash && /^[0-9a-f]{40}$/.test(m.commitHash));
  assert.ok(m.generatedAt && !Number.isNaN(Date.parse(m.generatedAt)));
  const roles = new Set(m.files.map((f) => f.role));
  for (const r of ['input', 'output', 'script', 'test', 'raw-evidence', 'input+protected', 'protected']) assert.ok(roles.has(r), `역할 없음: ${r}`);
  /* manifest 의 해시는 v36 감사 시점 스냅숏이다.
   *  - 감사 산출물·입력·스크립트·보호 파일(동결 원장·계약·달력·app 코드): 기존처럼 엄격한 SHA-256·bytes 일치.
   *  - 매일 자동 수집(update-data.yml)으로 정상 갱신되는 파일(data/backtest.json·cycle.json·app/backtest-data.js·
   *    cycle-data.js·fixtures.js): 기준선 해시 그대로이거나, manifest 생성 시각 이후 새로 만든 파일이면서
   *    구조 무결성 검사를 통과하면 된다(2026-12-18 run 50255870432 실패 대응).
   *  - tests/roadmap90-v36-p0-*.test.js: 유지보수로 수정될 수 있는 테스트 코드라 manifest 해시는 스냅숏으로만
   *    남기고 존재만 확인한다(감사 산출물·보호 파일은 그대로 해시 일치). */
  for (const f of m.files) {
    if (f.role === 'test') {
      assert.ok(fs.existsSync(path.join(ROOT, f.path)), `테스트 파일 누락: ${f.path}`);
      continue;
    }
    /* 2026-12-27(P0-A2) — 36R·39R 원장은 봉인·관측 추가로 파일 해시가 바뀔 수 있다.
     *  manifest 해시 고정 대신 기준선 사본과 비교한 과거 행 불변(append-only) 검사로 잠근다. */
    if (LEDGER_FILES.includes(f.path)) continue;
    /* 유지보수로 바뀌는 앱 코드·계약은 tests/pins.json 으로 본다(앱을 고칠 때마다 감사 기록을 다시 쓰지 않는다). */
    if (isPinned(f.path)) { assertPin(f.path); continue; }
    if (isRefreshable(f.path)) {
      const r = checkRefreshable(ROOT, f.path, { baselineHash: f.sha256, baselineAt: m.generatedAt });
      assert.ok(r.ok, `${f.path}: ${r.reason}`);
      continue;
    }
    assert.equal(f.sha256, sha(f.path), `${f.path} SHA-256`);
    assert.equal(f.bytes, fs.statSync(path.join(ROOT, f.path)).size, `${f.path} bytes`);
  }
  assert.equal(m.files.some((f) => f.path === 'audit/v36/manifest.json'), false, 'manifest 자기 해시는 넣지 않는다');
  for (const rel of LEDGER_FILES) assertLedgerAppendOnly(assert, rel);
  const outs = m.files.filter((f) => f.role === 'output').map((f) => f.path).sort();
  assert.deepEqual(outs, [
    'audit/v36/alfred-probe.json', 'audit/v36/coverage-matrix.csv', 'audit/v36/definition-grid.csv',
    'audit/v36/independent-benchmark.csv', 'audit/v36/leakage-audit.json', 'audit/v36/negative-controls.json',
    'audit/v36/p0-2-ablation.csv', 'audit/v36/p0-2-as-published.json', 'audit/v36/p0-2-attribution.json',
    'audit/v36/p0-2-benchmarks.json', 'audit/v36/p0-2-definition-grid-detail.json', 'audit/v36/p0-2-report.md',
    'audit/v36/p0-2-us-revised-insample-aux.csv',
    'audit/v36/p0-3-kr-coincident-crosswalk.csv', 'audit/v36/p0-3-kr-coincident-crosswalk.json',
    'audit/v36/p0-3-kr-discrepancy-fliprate.json', 'audit/v36/p0-3-kr-employment-restoration.json',
    'audit/v36/p0-3-kr-representativeness-matrix.csv', 'audit/v36/p0-3-report.md',
    'audit/v36/reproduce.sh', 'audit/v36/rubric-evidence.md',
  ]);
  /* 보호 파일 */
  const protectedPaths = m.files.filter((f) => f.role.includes('protected')).map((f) => f.path);
  for (const p of ['data/backtest.json', 'data/cycle.json', 'data/r36-shadow-log.json', 'data/r39-kr-c1-shadow-log.json', 'data/data-contract-1b.json', 'data/market-calendars.json', 'app/app.js', 'app/engine.bundle.js', 'app/index.html']) assert.ok(protectedPaths.includes(p), `보호 대상 누락: ${p}`);
  assert.equal(protectedPaths.filter((p) => p.startsWith('app/')).length, fs.readdirSync(path.join(ROOT, 'app')).filter((n) => fs.statSync(path.join(ROOT, 'app', n)).isFile()).length);
  assert.deepEqual(m.protectedBriefMapping.absentInRepo.sort(), ['data/shadow-ledger-36r.json', 'data/shadow-ledger-39r.json']);
  assertPin('data/data-contract-1b.json');
});

test('V36-14 reproduce.sh: bash 문법 통과 · 실행 권한 · 오프라인 4단계 포함', () => {
  const p = path.join(AUDIT, 'reproduce.sh');
  const text = fs.readFileSync(p, 'utf8');
  assert.match(text, /^#!\/usr\/bin\/env bash/);
  assert.match(text, /v36_bundle\.mjs --verify-inputs/);
  assert.match(text, /v36_alfred_probe\.mjs/);
  assert.match(text, /v36_leakage_audit\.mjs --quiet/);
  assert.match(text, /v36_negative_controls\.mjs/);
  assert.match(text, /v36_p0_2\.mjs/);
  assert.match(text, /v36_bundle\.mjs --tables/);
  assert.match(text, /v36_bundle\.mjs --verify-outputs/);
  assert.equal(/curl|wget|fetch\(/.test(text), false, '네트워크 호출이 없어야 한다');
  const mode = fs.statSync(p).mode;
  assert.ok((mode & 0o111) !== 0, '실행 권한');
  execFileSync('bash', ['-n', p], { stdio: 'pipe' });
});

test('V36-15 결정성: 감사 JSON 에 시각·난수가 없다(manifest 만 generatedAt)', () => {
  const leak = readText('audit/v36/leakage-audit.json');
  const neg = readText('audit/v36/negative-controls.json');
  const alf = readText('audit/v36/alfred-probe.json');
  for (const [name, text] of [['leakage', leak], ['negative', neg], ['alfred', alf]]) {
    assert.equal(/generatedAt|Date\.now|Math\.random/.test(text), false, `${name} 결정적`);
  }
  const cov = readText('audit/v36/coverage-matrix.csv');
  assert.equal(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(cov), false);
  assert.equal(readJson('audit/v36/leakage-audit.json').deterministic, true);
  assert.equal(readJson('audit/v36/negative-controls.json').deterministic, true);
  assert.equal(readJson('audit/v36/alfred-probe.json').deterministic, true);
});
