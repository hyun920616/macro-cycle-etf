/**
 * 로드맵 90 v36 — 42R P0-2(워밍업 앞단 복구 · 정의 격자 · 독립 기준선 · 미탐 원인분해/ablation · 2001/2008 보조표) 고정 테스트
 *
 * 산출물(audit/v36/*)과 사전 등록 규칙의 정합을 검증한다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { REFRESHABLE_FILES, checkRefreshable, gitBlobSha256, gitCommitDate, isRefreshable } from './data-refresh-guard.mjs';
import { LEDGER_FILES, assertLedgerAppendOnly } from './ledger-append-only.mjs';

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

const bundle = await import('../tools/v36_bundle.mjs');
const GRADE_RE = /^\[(실측-당시값|참고-개정치|잠정치|합성-스트레스|확인불가)\]$/;

test('V36P02-1 워밍업 앞단 연결: 6계열(CFNAIMA3 포함) · 겹침 불일치 0 · CFNAIMA3 2011-01~04 결손 [확인불가] · 120개월 준비 119/119/116/116', () => {
  const a = readJson('audit/v36/p0-2-as-published.json');
  assert.equal(a.schema, 'audit-v36-p0-2-as-published/v1');
  assert.equal(a.deterministic, true);
  assert.deepEqual(a.window, { start: '2016-12', end: '2026-11', months: 120 });
  assert.equal(a.warmupStart, '2011-01');
  assert.deepEqual(Object.keys(a.merge).sort(), ['CFNAIMA3', 'CPILFESL', 'IC4WSA', 'INDPRO', 'PCEPILFE', 'RRSFS']);
  for (const [id, m] of Object.entries(a.merge)) {
    assert.equal(m.overlapMismatches, 0, `${id} 겹침 불일치`);
    assert.ok(m.overlapRows >= 23, `${id} 겹침`);
    assert.ok(m.mergedRows > m.fullRows, `${id} 병합`);
    /* 앞단 ZIP 자체 이상은 0 — 기존 ZIP 의 알려진 공란(2025-10) 1건씩은 v35 실측 그대로 이상(anomalies)으로 계수된다. */
    assert.equal(m.anomalies, ['RRSFS', 'CPILFESL'].includes(id) ? 1 : 0, `${id} 이상`);
    if (id === 'CFNAIMA3') {
      assert.equal(m.warmupMonthsAdded, 44);
      assert.deepEqual(m.missingWarmupMonths, ['2011-01', '2011-02', '2011-03', '2011-04']);
      assert.equal(m.firstMonth, '2011-05');
    } else {
      assert.equal(m.warmupMonthsAdded, 48, `${id} 추가 워밍업`);
      assert.deepEqual(m.missingWarmupMonths, []);
      assert.equal(m.firstMonth, '2011-01');
    }
  }
  assert.equal(a.modelDirectionReady['US-V31'].numerator, 119);
  assert.equal(a.modelDirectionReady['US-BASE'].numerator, 119);
  assert.equal(a.modelDirectionReady['US-C1'].numerator, 116);
  assert.equal(a.modelDirectionReady['US-C2'].numerator, 116);
  for (const id of ['US-V31', 'US-BASE', 'US-C1', 'US-C2']) {
    const d = a.modelDirectionReady[id];
    assert.equal(d.denominator, 120);
    assert.ok(d.ci95 && d.ci95.lowPct <= d.pct && d.pct <= d.ci95.highPct);
    assert.ok(d.notReady.every((x) => x.missing.every((s) => s.includes('CARRY_EXCEEDED'))));
  }
  /* CFNAIMA3 앞단 원자료 해시가 probe rawFiles 와 일치 */
  const probe = readJson('audit/v36/alfred-probe.json');
  assert.equal(probe.rawFiles['CFNAIMA3_4_2011_2016.zip'], sha('audit/v36/alfred-raw/CFNAIMA3_4_2011_2016.zip'));
  assert.equal(probe.part3_cfnai2011_2016.firstPeriod, '2011-05-01');
});

test('V36P02-2 as-published 확장 120개월 행·공식 전환점 채점(2020-02·2020-04) · 3단계 개정치 패리티 일치', () => {
  const a = readJson('audit/v36/p0-2-as-published.json');
  assert.deepEqual(a.officialTurningPoints.US.map((x) => `${x.month}:${x.type}:${x.dir}`), ['2020-02:peak:down', '2020-04:trough:up']);
  const seen = new Set();
  for (const mid of ['US-V31', 'US-BASE', 'US-C1', 'US-C2']) {
    const m = a.models[mid];
    assert.equal(m.rows.length, 120, `${mid} 120행`);
    assert.equal(m.rows[0].m, '2016-12');
    assert.equal(m.rows[119].m, '2026-11');
    for (const r of m.rows) {
      assert.ok(r.g === null || Number.isFinite(r.g));
      assert.ok(r.i === null || Number.isFinite(r.i));
      seen.add(r.m);
      if (r.season) { assert.ok(['spring', 'summer', 'autumn', 'winter'].includes(r.season)); assert.ok(['confirmed', 'pending', 'weak', 'hold', 'none'].includes(r.status)); }
    }
    const s = m.summary;
    assert.equal(s.a2Denominator, 2);
    assert.equal(s.a2Matched + s.a2Missed, 2);
    assert.equal(s.a2FalseAlarms, s.a2FalseAlarmRate.numerator);
    assert.equal(s.a2FalseAlarmRate.denominator, 120);
    assert.equal(s.a2FalseAlarmRate.method, 'Clopper-Pearson 95%');
    assert.ok(s.a2FalseAlarmRate.lowPct <= s.a2FalseAlarmRate.pointPct && s.a2FalseAlarmRate.pointPct <= s.a2FalseAlarmRate.highPct);
    assert.equal(s.unconfirmed.months, 120);
    assert.equal(s.unconfirmed.ci95.numerator, s.unconfirmed.notConfirmedMonths);
    assert.equal(s.unconfirmed.ci95.denominator, 120);
    assert.equal(s.a2MatchedRate.denominator, 2);
    assert.equal(s.a2MatchedRate.method, 'Clopper-Pearson 95%');
  }
  assert.equal(seen.size, 120);
  /* 이번 실측 고정값 */
  assert.equal(a.models['US-V31'].summary.a2Matched, 0);
  assert.equal(a.models['US-V31'].summary.a2Missed, 2);
  assert.equal(a.models['US-V31'].summary.a2FalseAlarms, 10);
  assert.equal(a.models['US-BASE'].summary.a2FalseAlarms, 19);
  assert.equal(a.models['US-C1'].summary.a2FalseAlarms, 14);
  assert.equal(a.models['US-C2'].summary.a2FalseAlarms, 14);
  assert.equal(a.models['US-V31'].summary.unconfirmed.notConfirmedMonths, 100);
  assert.equal(a.models['US-V31'].summary.unconfirmed.notConfirmedRate, 83.33);
  /* 3단계 개정치 재생 패리티(US 4 + KR 2 이벤트 완전 일치) */
  for (const c of ['US', 'KR']) {
    for (const [mid, p] of Object.entries(a.parityWithStep3Revised[c])) {
      assert.equal(p.same, true, `${c}/${mid} 3단계 A2 이벤트 일치`);
    }
  }
  /* 결정적: 시각 없음 */
  assert.equal(/generatedAt|Date\.now|Math\.random/.test(readText('audit/v36/p0-2-as-published.json')), false);
});

test('V36P02-3 정의 격자 48칸: CSV ↔ 상세 JSON 일치 · 모형별 값 · CI 포함관계 · 대표 모형 고정(US-V31/KR-BASE)', () => {
  const detail = readJson('audit/v36/p0-2-definition-grid-detail.json');
  assert.equal(detail.deterministic, true);
  assert.equal(Object.keys(detail.cells).length, 48);
  assert.equal(detail.gridRows.length, 48);
  const dg = parseCsv(readText('audit/v36/definition-grid.csv'));
  assert.deepEqual(dg.header, bundle.DEFGRID_COLUMNS);
  assert.equal(dg.rows.length, 48);
  const byId = new Map(dg.rows.map((r) => { const o = Object.fromEntries(dg.header.map((h, i) => [h, r[i]])); return [o.cell_id, o]; }));
  for (const [cellId, c] of Object.entries(detail.cells)) {
    const row = byId.get(cellId);
    assert.ok(row, `CSV 칸 ${cellId}`);
    const models = cellId.startsWith('DG-US-') ? ['US-V31', 'US-BASE', 'US-C1', 'US-C2'] : ['KR-BASE', 'KR-C1'];
    assert.deepEqual(Object.keys(c.models).sort(), models.slice().sort());
    assert.equal(c.model, cellId.startsWith('DG-US-') ? 'US-V31' : 'KR-BASE');
    const p = c.models[c.model];
    assert.equal(row.value_numerator, String(p.matched));
    assert.equal(row.value_denominator, String(p.denominator));
    assert.equal(row.denominator_official_turning_points, String(p.denominator));
    assert.equal(row.denominator_months, '120');
    assert.equal(row.value_status, cellId.startsWith('DG-US-') ? '[실측-당시값]' : '[참고-개정치]');
    assert.equal(row.ci95_low_pct, String(p.ci95.lowPct));
    assert.equal(row.ci95_high_pct, String(p.ci95.highPct));
    assert.ok(row.notes.includes(`${c.model} ${p.matched}/${p.denominator}`));
  }
  /* 이번 실측 고정값 */
  assert.equal(detail.cells['DG-US-W3-direction_g_A2-DM'].models['US-V31'].matched, 0);
  assert.equal(detail.cells['DG-US-W3-direction_g_A2-DM'].models['US-V31'].falseAlarms, 10);
  assert.equal(detail.cells['DG-US-W6-direction_g_A2-DM'].models['US-V31'].matched, 1);
  assert.equal(detail.cells['DG-US-W6-direction_g_A2-DM'].models['US-C2'].matched, 2);
  /* 개정치 참고 비교값(3단계 sensitivity6 A2 와 일치): ±6 US-C1 2/2, US-V31 1/2 */
  assert.equal(detail.cells['DG-US-W6-direction_g_A2-DM'].revisedReference['US-C1'].matched, 2);
  assert.equal(detail.cells['DG-US-W6-direction_g_A2-DM'].revisedReference['US-V31'].matched, 1);
  assert.equal(detail.cells['DG-US-W3-direction_g_A2-DM'].revisedReference['US-C1'].matched, 1);
  assert.equal(detail.cells['DG-KR-W3-direction_g_A2-DM'].models['KR-BASE'].matched, 0);
  assert.equal(detail.cells['DG-KR-W3-direction_g_A2-DM'].models['KR-BASE'].falseAlarms, 5);
  assert.equal(detail.cells['DG-KR-W6-direction_g_A2-DM'].models['KR-BASE'].matched, 0);
  /* 매칭창 3종·정의 4종·기준일 2종 모두 값이 채워졌고 PENDING 없음 */
  assert.equal(/PENDING/.test(readText('audit/v36/definition-grid.csv')), false);
});

test('V36P02-4 독립 경쟁모형 8행 + 우리 모형 6행: 같은 분모·기간·지표·CI · 무작위 200회 고정 시드', () => {
  const bm = readJson('audit/v36/p0-2-benchmarks.json');
  assert.equal(bm.deterministic, true);
  assert.equal(Object.keys(bm.rows).length, 14);
  for (const country of ['US', 'KR']) {
    for (const b of ['prev_month_hold', 'single_indicator', 'random_direction', 'always_alert']) {
      const r = bm.rows[`BM-${country}-${b}`];
      assert.ok(r, `${country}/${b}`);
      assert.equal(r.denominator_turning_points, 2);
      assert.equal(r.denominator_false_alarm_months, 120);
      assert.ok(r.ci95 && r.ci95.lowPct <= r.value_pct + 1e-9 && r.value_pct <= r.ci95.highPct + 1e-9);
      assert.ok(r.falseAlarmRate && r.falseAlarmRate.denominator === 120);
    }
    assert.equal(bm.rows[`BM-${country}-prev_month_hold`].numerator_matched, 0);
    assert.equal(bm.rows[`BM-${country}-prev_month_hold`].numerator_false_alarms, 0);
    assert.equal(bm.rows[`BM-${country}-always_alert`].numerator_matched, 2);
    assert.equal(bm.rows[`BM-${country}-always_alert`].numerator_false_alarms, 118);
  }
  assert.equal(bm.rows['BM-US-single_indicator'].numerator_false_alarms, 19);
  assert.equal(bm.rows['BM-KR-single_indicator'].numerator_false_alarms, 5);
  assert.match(bm.rows['BM-US-random_direction'].notes, /v36-p0-2-random-direction-2026-12-18/);
  assert.equal(bm.rows['BM-US-random_direction'].randomDetail.repetitions, 200);
  assert.equal(bm.rows['BM-US-random_direction'].randomDetail.matchedDistribution.mean, bm.rows['BM-US-random_direction'].numerator_matched);
  assert.match(bm.rows['BM-US-random_direction'].ci95.method, /Monte-Carlo 95% 백분위수\(200회\)/);
  /* 우리 모형 6행 */
  assert.equal(bm.rows['MODEL-US-US-V31'].numerator_matched, 0);
  assert.equal(bm.rows['MODEL-US-US-V31'].numerator_false_alarms, 10);
  assert.equal(bm.rows['MODEL-US-US-V31'].denominator_turning_points, 2);
  assert.equal(bm.rows['MODEL-KR-KR-BASE'].numerator_false_alarms, 5);
  assert.equal(bm.rows['MODEL-KR-KR-C1'].numerator_false_alarms, 5);
  /* CSV 도 같은 값 */
  const csv = parseCsv(readText('audit/v36/independent-benchmark.csv'));
  assert.equal(csv.rows.length, 14);
  const rows = csv.rows.map((r) => Object.fromEntries(csv.header.map((h, i) => [h, r[i]])));
  for (const r of rows) {
    assert.equal(r.status, 'FILLED_P0-2');
    assert.equal(r.window_start, '2016-12');
    assert.equal(r.window_end, '2026-11');
    assert.equal(r.denominator_months, '120');
    assert.ok(String(r.notes).includes('[') || r.benchmark_id.startsWith('BM-'));
  }
  assert.equal(rows.find((r) => r.benchmark_id === 'BM-US-always_alert').ci95_high_pct, '100');
  assert.equal(rows.find((r) => r.benchmark_id === 'BM-US-always_alert').ci95_low_pct, '15.811');
});

test('V36P02-5 원인분해 같은 표 + 3요소 제거 실험(중립 판정) + 경제 보조표 분리', () => {
  const at = readJson('audit/v36/p0-2-attribution.json');
  assert.equal(at.deterministic, true);
  assert.equal(at.rows.length, 10); // as-published 4 + 개정치 참고 4 + KR K-Rev 2
  for (const r of at.rows) {
    assert.ok(GRADE_RE.test(r.grade_label), r.grade_label);
    assert.equal(r.denominator_turning_points, 2);
    assert.equal(r.false_alarm_rate.denominator, 120);
    assert.equal(r.unconfirmed.ci95.denominator, 120);
    assert.equal(r.unconfirmed.months, 120);
    assert.ok(r.false_alarm_rate.lowPct <= r.false_alarm_rate.pointPct && r.false_alarm_rate.pointPct <= r.false_alarm_rate.highPct);
  }
  /* 같은 표에 오경보·미확정률 나란히 */
  assert.equal(at.rows.find((r) => r.track.startsWith('US as-published') && r.model === 'US-V31').false_alarms, 10);
  assert.equal(at.rows.find((r) => r.track.startsWith('US 개정치') && r.model === 'US-V31').false_alarms, 5);
  assert.equal(at.rows.find((r) => r.track.startsWith('US 개정치') && r.model === 'US-BASE').false_alarms, 18);
  assert.equal(at.rows.find((r) => r.track.startsWith('KR') && r.model === 'KR-BASE').false_alarms, 5);
  /* ablation */
  const ab = at.ablation;
  assert.equal(ab.model, 'US-V31');
  assert.deepEqual(ab.variants.map((v) => v.variant), ['BASE', 'NO_A2', 'NO_THRESH', 'NO_LAG', 'NO_ALL']);
  const by = Object.fromEntries(ab.variants.map((v) => [v.variant, v]));
  assert.equal(by.BASE.grade_label, '[실측-당시값]');
  for (const id of ['NO_A2', 'NO_THRESH', 'NO_LAG', 'NO_ALL']) assert.equal(by[id].grade_label, '[합성-스트레스]');
  /* 이번 실측 고정값 */
  assert.equal(by.BASE.economic.cagrPct, 6.349);
  assert.equal(by.BASE.economic.mddPct, 24.495);
  assert.equal(by.BASE.economic.turnoverAnnualPct, 77.24);
  assert.equal(by.BASE.economic.costDragAnnualPct, 0.077);
  assert.equal(by.BASE.economic.trades, 5);
  assert.equal(by.BASE.unconfirmed.notConfirmedRate, 83.33);
  assert.equal(by.NO_A2.unconfirmed.notConfirmedRate, 65.83);
  assert.equal(by.NO_THRESH.unconfirmed.notConfirmedRate, 55);
  assert.equal(by.NO_LAG.unconfirmed.notConfirmedRate, 80);
  assert.equal(by.NO_ALL.unconfirmed.notConfirmedRate, 20);
  /* 사전 등록 중립 판정 규칙 결과 */
  assert.match(by.NO_A2.judgment_vs_base, /^NEUTRAL/);
  assert.match(by.NO_THRESH.judgment_vs_base, /^KEEP_FACTOR/);
  assert.match(by.NO_LAG.judgment_vs_base, /^KEEP_FACTOR/);
  assert.match(by.NO_ALL.judgment_vs_base, /^NEUTRAL/);
  assert.equal(ab.variants.filter((v) => v.judgment_vs_base.startsWith('ECONOMIC_LOSS_LARGE')).length, 0);
  /* 맥락 매수후보유 2행 */
  assert.ok(ab.context.buyHoldSPY.cagrPct > 0 && ab.context.buyHoldSGOV.cagrPct > 0);
  assert.ok(ab.context.buyHoldSPY.mddPct > ab.context.buyHoldSGOV.mddPct);
  /* 경제 보조표 CSV */
  const csv = parseCsv(readText('audit/v36/p0-2-ablation.csv'));
  assert.equal(csv.rows.length, 5);
  for (const c of ['cagr_pct', 'mdd_pct', 'turnover_annual_pct', 'cost_drag_annual_pct', 'judgment_vs_base', 'a2_false_alarm_pct', 'a2_false_alarm_ci95_low_pct', 'a2_false_alarm_ci95_high_pct']) {
    assert.ok(csv.header.includes(c), c);
  }
  const baseRow = Object.fromEntries(csv.header.map((h, i) => [h, csv.rows.find((r) => r[0] === 'BASE')[i]]));
  assert.equal(baseRow.cagr_pct, '6.349');
  assert.equal(baseRow.mdd_pct, '24.495');
  assert.ok(readText('audit/v36/p0-2-attribution.json').includes('2번 탭 진단 점수 대체 근거가 아니다'));
});

test('V36P02-6 2001·2008 보조표는 주 분모와 물리 분리([참고-개정치/in-sample])', () => {
  const a = readJson('audit/v36/p0-2-as-published.json');
  const aux = a.auxiliary2001_2008;
  assert.equal(aux.file, 'audit/v36/p0-2-us-revised-insample-aux.csv');
  assert.deepEqual(aux.window, { start: '2000-01', end: '2010-12', months: 132 });
  assert.deepEqual(aux.labels.map((l) => l.month), ['2001-03', '2001-11', '2007-12', '2009-06']);
  assert.deepEqual(aux.labels.map((l) => l.type), ['peak', 'trough', 'peak', 'trough']);
  assert.deepEqual(Object.keys(aux.detail).sort(), ['US-BASE', 'US-C1', 'US-C2', 'US-V31']);
  for (const [mid, d] of Object.entries(aux.detail)) {
    assert.equal(d.denominator, 4, mid);
    assert.equal(d.matched + d.missed, 4, mid);
  }
  assert.equal(aux.detail['US-V31'].matched, 2);
  assert.equal(aux.detail['US-BASE'].matched, 1);
  assert.equal(aux.detail['US-C1'].matched, 1);
  assert.equal(aux.detail['US-C2'].matched, 1);
  const csv = parseCsv(readText('audit/v36/p0-2-us-revised-insample-aux.csv'));
  assert.equal(csv.rows.length, 4);
  const rows = csv.rows.map((r) => Object.fromEntries(csv.header.map((h, i) => [h, r[i]])));
  for (const r of rows) {
    assert.equal(r.grade_label, '[참고-개정치]');
    assert.equal(r.denominator_turning_points, '4');
    assert.equal(r.denominator_months, '132');
    assert.equal(r.window_start, '2000-01');
    assert.match(r.note, /주 분모\(120개월\)와 물리 분리/);
  }
  /* 주 분모는 120개월·2전환점 그대로 */
  assert.deepEqual(a.window, { start: '2016-12', end: '2026-11', months: 120 });
  assert.equal(a.officialTurningPoints.US.length, 2);
  /* coverage-matrix 에 물리 분리 행이 존재하고 라벨이 [참고-개정치] */
  const cov = parseCsv(readText('audit/v36/coverage-matrix.csv'));
  const covRows = cov.rows.map((r) => Object.fromEntries(cov.header.map((h, i) => [h, r[i]])));
  const auxRows = covRows.filter((r) => r.item_id.startsWith('P02-AUX-US-REV-'));
  assert.equal(auxRows.length, 8);
  assert.ok(auxRows.every((r) => r.track.includes('물리 분리') && r.grade_label === '[참고-개정치]'));
});

test('V36P02-7 보호 파일 무변경(diff 0) · P0-2 coverage 행 · 결정성(시각 없음)', () => {
  /* 동결 보호 파일(원장·계약·달력·app 코드)은 사전 등록 커밋(bd600f8) 대비 diff 0 그대로.
   * 매일 자동 수집(update-data.yml)으로 정상 갱신되는 파일(data/backtest.json·cycle.json·app/backtest-data.js·
   * cycle-data.js·fixtures.js)은 기준선 커밋과 달라졌더라도 최신 생성(builtAt >= 기준 커밋 시각) + 구조 무결성이면 통과한다. */
  const BASE = 'bd600f8';
  /* 2026-12-27(P0-A2) — 36R·39R 원장은 봉인·관측 추가로 diff 가 생긴다. 목록에서 빼고 아래 append-only 검사로 잠근다. */
  const protectedPaths = [
    'data/data-contract-1b.json', 'data/market-calendars.json',
  ];
  for (const f of fs.readdirSync(path.join(ROOT, 'app'))) {
    if (!fs.statSync(path.join(ROOT, 'app', f)).isFile()) continue;
    if (!isRefreshable(`app/${f}`)) protectedPaths.push(`app/${f}`);
  }
  /* 2026-12-18 앱 아이콘(PNG) 교체·4계절 색 통일로 의도적으로 바뀐 앱 파일만 diff 를 허용한다(나머지 보호 파일은 diff 0). */
  /* v45 3-2 — 새 데이터 번들(app/quotes-data.js: 비수정 종가 · app/ref-data.js: 거래소 달력+39R 결정)만 추가 허용. */
  /* v46 3-3 — SLA 읽기 전용 요약 번들(app/sla-data.js) 추가 허용. */
  const LOGO_UPDATE = new Set(['app/index.html', 'app/manifest.webmanifest', 'app/sw.js', 'app/app.js', 'app/styles.css', 'app/engine.bundle.js', 'app/quotes-data.js', 'app/ref-data.js', 'app/sla-data.js']);
  /* v45 3-2 — data/market-calendars.json 에 XKRX 2027년 휴장일 16일을 공식 자료로 추가(설계서 §2.2 · 사용자 지시). 달력만 예외. */
  const CALENDAR_UPDATE = new Set(['data/market-calendars.json']);
  const out = execFileSync('git', ['diff', BASE, '--name-only', '--', ...protectedPaths], { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .filter((l) => l && !LOGO_UPDATE.has(l) && !CALENDAR_UPDATE.has(l))
    .join('\n')
    .trim();
  assert.equal(out, '', `보호 대상 diff: ${out}`);
  for (const rel of LEDGER_FILES) assertLedgerAppendOnly(assert, rel);
  const baselineAt = gitCommitDate(ROOT, BASE);
  for (const rel of REFRESHABLE_FILES) {
    const r = checkRefreshable(ROOT, rel, { baselineHash: gitBlobSha256(ROOT, BASE, rel), baselineAt });
    assert.ok(r.ok, `${rel}: ${r.reason}`);
  }
  /* P0-2 coverage 행 */
  const cov = parseCsv(readText('audit/v36/coverage-matrix.csv'));
  const rows = cov.rows.map((r) => Object.fromEntries(cov.header.map((h, i) => [h, r[i]])));
  const p02 = rows.filter((r) => r.item_id.startsWith('P02-'));
  assert.ok(p02.length >= 40, `P02 coverage rows ${p02.length}`);
  for (const r of rows) {
    if (r.point_pct !== '') {
      assert.ok(Number(r.ci95_low_pct) <= Number(r.point_pct) + 1e-9 && Number(r.point_pct) <= Number(r.ci95_high_pct) + 1e-9, r.item_id);
      assert.notEqual(r.numerator, '', r.item_id);
      assert.notEqual(r.denominator, '', r.item_id);
    } else {
      /* P0-3 비율이 아닌 관측값 행(CP 단측 상한 · 관측 최대 괴리 · 전환점 차이)은 note 에 값과 근거를 갖는다. */
      const nonRateMetrics = new Set(['flip_rate_cp_upper95_one_sided', 'official_vs_coincident_local_extremum_diff_months']);
      const isNonRate = nonRateMetrics.has(r.metric) || r.metric.startsWith('observed_max_abs_discrepancy');
      if (isNonRate) {
        assert.notEqual(r.note, '', r.item_id);
      } else {
        assert.equal(r.grade_label, '[확인불가]', r.item_id);
        assert.notEqual(r.excluded_or_unverified_reason, '', r.item_id);
      }
    }
  }
  const cfMissing = rows.find((r) => r.item_id === 'P02-WARMUP-CFNAIMA3-MISSING');
  assert.ok(cfMissing && cfMissing.grade_label === '[확인불가]' && cfMissing.excluded_or_unverified_n === '4');
  assert.equal(rows.find((r) => r.item_id === 'P02-US-ASP-US-V31-matched').numerator, '0');
  assert.equal(rows.find((r) => r.item_id === 'P02-US-ASP-US-V31-matched').ci95_high_pct, '84.189');
  assert.equal(rows.find((r) => r.item_id === 'P02-US-ASP-US-V31-direction-ready').numerator, '119');
  assert.equal(rows.find((r) => r.item_id === 'P02-DEFGRID-FILLED').numerator, '48');
  assert.equal(rows.find((r) => r.item_id === 'P02-BENCH-FILLED').numerator, '14');
  /* 결정성: P0-2 JSON/CSV/리포트에 실행 시각·난수 없음 */
  for (const rel of ['audit/v36/p0-2-as-published.json', 'audit/v36/p0-2-definition-grid-detail.json', 'audit/v36/p0-2-benchmarks.json', 'audit/v36/p0-2-attribution.json']) {
    const t = readText(rel);
    assert.equal(/generatedAt|Date\.now|Math\.random/.test(t), false, rel);
  }
  for (const rel of ['audit/v36/p0-2-ablation.csv', 'audit/v36/p0-2-us-revised-insample-aux.csv', 'audit/v36/p0-2-report.md']) {
    assert.equal(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(readText(rel)), false, rel);
  }
});
