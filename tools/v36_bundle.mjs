#!/usr/bin/env node
/**
 * tools/v36_bundle.mjs — 42R P0-1 ③ 단일 감사 번들 audit/v36/ 뼈대 잠금·manifest
 *
 * 만드는 것(결정적 — 표·문서에는 시각이 없다)
 *  - audit/v36/coverage-matrix.csv : v35 실측 + P0-1 기준. 모든 비율에 분자/분모/기간/제외·미검증 N + Clopper-Pearson 95% CI.
 *                                   (퍼센트 단독 표기 금지 — point_pct 는 분자·분모·CI 와 항상 함께만 나온다)
 *  - audit/v36/definition-grid.csv : P0-2 에서 채울 정의 격자 스키마 뼈대 잠금(매칭창 ±1·3·6 × 전환 정의 4 × 기준일 2 × 국가 2)
 *  - audit/v36/independent-benchmark.csv : P0-2 에서 채울 독립 경쟁모형 스키마 뼈대 잠금
 *  - audit/v36/rubric-evidence.md : 평가관 채점표 4행 ↔ 주장 ↔ 실제 파일/코드 라인 1:1 매핑
 *  - audit/v36/manifest.json (--manifest) : 커밋 해시·실행 시각·모든 입력/출력/보호 파일 SHA-256
 *  - 검증 (--verify-inputs / --verify-outputs / --verify)
 *
 * 사용
 *   node tools/v36_bundle.mjs --tables
 *   node tools/v36_bundle.mjs --manifest [--commit=<hash>]
 *   node tools/v36_bundle.mjs --verify-inputs
 *   node tools/v36_bundle.mjs --verify-outputs
 *   node tools/v36_bundle.mjs --verify
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { clopperPearson, round } from './lib/audit-v36.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const AUDIT = path.join(ROOT, 'audit/v36');
const OUT_COVERAGE = path.join(AUDIT, 'coverage-matrix.csv');
const OUT_DEFGRID = path.join(AUDIT, 'definition-grid.csv');
const OUT_BENCH = path.join(AUDIT, 'independent-benchmark.csv');
const OUT_RUBRIC = path.join(AUDIT, 'rubric-evidence.md');
const OUT_MANIFEST = path.join(AUDIT, 'manifest.json');

export const COVERAGE_COLUMNS = [
  'item_id', 'track', 'metric', 'grade_label', 'numerator', 'denominator', 'denominator_unit',
  'period_start', 'period_end', 'excluded_or_unverified_n', 'excluded_or_unverified_reason',
  'point_pct', 'ci95_method', 'ci95_low_pct', 'ci95_high_pct', 'source_file', 'source_ref', 'note',
];
export const DEFGRID_COLUMNS = [
  'cell_id', 'country', 'track', 'match_window_months', 'transition_definition', 'definition_text',
  'reference_basis', 'window_start', 'window_end', 'denominator_official_turning_points', 'denominator_months',
  'value_status', 'value_numerator', 'value_denominator', 'value_pct', 'ci95_method', 'ci95_low_pct', 'ci95_high_pct',
  'status', 'lock_state', 'owner_round', 'source_file', 'notes',
];
export const BENCH_COLUMNS = [
  'benchmark_id', 'benchmark_name', 'definition', 'country', 'model_compared', 'window_start', 'window_end',
  'denominator_months', 'numerator_matched', 'denominator_turning_points', 'numerator_false_alarms',
  'denominator_false_alarm_months', 'value_pct', 'ci95_method', 'ci95_low_pct', 'ci95_high_pct',
  'status', 'lock_state', 'owner_round', 'source_file', 'notes',
];

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const sha256File = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csvLine = (cells) => cells.map(csvCell).join(',');
const pct3 = (x) => (x == null ? '' : String(round(x * 100, 3)));

function rateRow(base, x, n) {
  if (x == null || n == null || n <= 0) return { ...base, numerator: x ?? '', denominator: n ?? '', point_pct: '', ci95_method: '', ci95_low_pct: '', ci95_high_pct: '' };
  const cp = clopperPearson(x, n);
  const method = cp.approx ? 'Wilson 95% (Clopper-Pearson 대표본 대체)' : 'Clopper-Pearson 95%';
  return { ...base, numerator: x, denominator: n, point_pct: pct3(x / n), ci95_method: method, ci95_low_pct: pct3(cp.low), ci95_high_pct: pct3(cp.high) };
}

/* ------------------------------------------------------------------ *
 * coverage-matrix.csv
 * ------------------------------------------------------------------ */

export function buildCoverageRows() {
  const rows = [];
  const push = (obj) => {
    const full = { excluded_or_unverified_n: '', excluded_or_unverified_reason: '', point_pct: '', ci95_method: '', ci95_low_pct: '', ci95_high_pct: '', source_file: '', source_ref: '', note: '' };
    for (const k of Object.keys(obj)) full[k] = obj[k];
    rows.push(full);
  };
  const replay = readJson('data/roadmap-90-vintage-replay.json');
  const val = readJson('data/roadmap-90-turningpoint-validation.json');
  const leak = readJson('audit/v36/leakage-audit.json');
  const neg = readJson('audit/v36/negative-controls.json');
  const alf = readJson('audit/v36/alfred-probe.json');

  /* 1. 미국 as-published 최초 발표값·판단일 사용 가능 (v35 실측) */
  for (const [id, c] of Object.entries(replay.coverage.us)) {
    const r1 = rateRow({ item_id: `US-ASP-${id}-initial`, track: 'US as-published (ALFRED 최초 발표값)', metric: 'initial_release_value_collected', grade_label: '[실측-당시값]', denominator_unit: 'months', period_start: '2016-12', period_end: '2026-11', source_file: 'data/roadmap-90-vintage-replay.json', source_ref: `coverage.us.${id}.initialValue`, note: '해당 관측월 최초 공표값(값+발표일) 확보율. blank/`.`/비수치는 결측.' }, c.initialValue.numerator, c.initialValue.denominator);
    push(r1);
    const unverified = c.usableAtCutoff.denominator - c.usableAtCutoff.numerator;
    const reason = Object.entries(c.missingReasons || {}).map(([k, v]) => `${k}:${v}`).join('; ') || '';
    push(rateRow({ item_id: `US-ASP-${id}-usable`, track: 'US as-published (ALFRED 최초 발표값)', metric: 'usable_at_cutoff', grade_label: '[실측-당시값]', denominator_unit: 'months', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: unverified, excluded_or_unverified_reason: reason, source_file: 'data/roadmap-90-vintage-replay.json', source_ref: `coverage.us.${id}.usableAtCutoff`, note: 'selectAsOf 가 계약 carryMaxMonths·발표시각(<16:00 ET)·변환 의존 입력을 통과한 비율.' }, c.usableAtCutoff.numerator, c.usableAtCutoff.denominator));
  }

  /* 2. 미국 모형 방향 입력+워밍업 (경보 제외) */
  for (const [id, mc] of Object.entries(replay.coverageModels)) {
    const d = mc.directionReady;
    push(rateRow({ item_id: `US-ASP-${id}-direction-ready`, track: 'US as-published (경보 끈 진단)', metric: 'direction_inputs_plus_warmup_ready', grade_label: '[실측-당시값]', denominator_unit: 'months', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: d.denominator - d.numerator, excluded_or_unverified_reason: '경보(T10Y3M·NFCI) 제외 · 워밍업 60개월 전 구간 결측', source_file: 'data/roadmap-90-vintage-replay.json', source_ref: `coverageModels.${id}.directionReady`, note: d.label }, d.numerator, d.denominator));
    push({ item_id: `US-ASP-${id}-with-alerts`, track: 'US as-published (경보 포함 전체)', metric: 'full_with_alerts_ready', grade_label: '[확인불가]', numerator: '', denominator: mc.fullWithAlerts.denominator, denominator_unit: 'months', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: mc.fullWithAlerts.denominator, excluded_or_unverified_reason: '게이트 계열 T10Y3M·NFCI 최초 발표값 빈티지 없음 → 미검증(숫자 비율 주장 금지)', source_file: 'data/roadmap-90-vintage-replay.json', source_ref: `coverageModels.${id}.fullWithAlerts`, note: '경보 포함 전체 비율은 미검증 — 숫자로 주장하지 않는다.' });
  }

  /* 3. 미국 as-published 미확정률·공식 전환점 평가 */
  for (const [id, m] of Object.entries(replay.models)) {
    const u = m.unconfirmed;
    push(rateRow({ item_id: `US-ASP-${id}-unconfirmed`, track: 'US as-published (공통 창 2020-05~)', metric: 'unconfirmed_rate_effective_window', grade_label: '[실측-당시값]', denominator_unit: 'months', period_start: '2020-05', period_end: '2026-11', excluded_or_unverified_n: 41, excluded_or_unverified_reason: '2016-12~2020-04 (41개월)는 워밍업으로 신호 없음 — effective 창 밖', source_file: 'data/roadmap-90-vintage-replay.json', source_ref: `models.${id}.unconfirmed`, note: `notConfirmedMonths=${u.notConfirmedMonths}/${u.months}, 최장 연속 ${u.notConfirmedLongestRun}개월` }, u.notConfirmedMonths, u.months));
  }
  {
    const asp = val.businessCycle.us.asPublished;
    for (const [id, pm] of Object.entries(asp.perModel)) {
      push({ item_id: `US-ASP-${id}-official-turning-points`, track: 'US as-published (공식 전환점 대조)', metric: 'evaluated_official_turning_points', grade_label: '[확인불가]', numerator: '', denominator: asp.turningPointDenominator ?? 2, denominator_unit: 'official_turning_points', period_start: asp.window.start, period_end: asp.window.end, excluded_or_unverified_n: 2, excluded_or_unverified_reason: 'BEFORE_EFFECTIVE_START — 2020-02 정점·2020-04 저점이 공통 비교 창(2020-05) 앞', source_file: 'data/roadmap-90-turningpoint-validation.json', source_ref: `businessCycle.us.asPublished.perModel.${id}`, note: `평가 전환점 ${asp.evaluatedOfficialTurningPoints}건 → 미탐·오경보·지연 미검증. 미확정률 ${pm.unconfirmedRate}% (최장 ${pm.unconfirmedLongestRun}개월). 방향사건 A2 ${pm.directionEventCountA2}건은 회귀 사례.` });
      void id;
    }
    void asp;
  }

  /* 4. 미국 개정치 참고(참고 채점) */
  {
    const rev = val.businessCycle.us.revisedTrackReference;
    for (const [id, pm] of Object.entries(rev.perModel)) {
      push(rateRow({ item_id: `US-REV-${id}-matched`, track: 'US-ALFRED 개정치 참고 (참고 채점)', metric: 'matched_official_turning_points', grade_label: '[참고-개정치]', denominator_unit: 'official_turning_points', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'data/roadmap-90-turningpoint-validation.json', source_ref: `businessCycle.us.revisedTrackReference.perModel.${id}.matched`, note: `회귀 사례(개발 중 이미 본 2020-02·2020-04) · G1 인증 근거 아님 · variant A2` }, pm.matched, pm.turningPointDenominator.evaluated));
      push(rateRow({ item_id: `US-REV-${id}-false-alarms`, track: 'US-ALFRED 개정치 참고 (참고 채점)', metric: 'false_alarms', grade_label: '[참고-개정치]', denominator_unit: 'months', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'data/roadmap-90-turningpoint-validation.json', source_ref: `businessCycle.us.revisedTrackReference.perModel.${id}.falseAlarms`, note: `연 환산 ${pm.falseAlarms.perYear}회/년 (120개월=10년). 위양성 ${pm.falseAlarms.count}건.` }, pm.falseAlarms.count, rev.window.months));
      const unfN = Math.round((pm.unconfirmedRate / 100) * rev.window.months);
      push(rateRow({ item_id: `US-REV-${id}-unconfirmed`, track: 'US-ALFRED 개정치 참고 (참고 채점)', metric: 'unconfirmed_rate', grade_label: '[참고-개정치]', denominator_unit: 'months', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'data/roadmap-90-turningpoint-validation.json', source_ref: `businessCycle.us.revisedTrackReference.perModel.${id}.unconfirmedRate`, note: `원천 표기 ${pm.unconfirmedRate}% · 최장 ${pm.unconfirmedLongestRun}개월 · 분자=${unfN} 는 비율×120 에서 역산(원천은 비율만 제공, 반올림 ${round((unfN / rev.window.months) * 100, 2)}%)` }, unfN, rev.window.months));
    }
  }

  /* 5. 한국 Partial Vintage (v35 실측) */
  {
    const kr = val.businessCycle.kr.asPublishedPartialVintage;
    const pc = kr.probeCoverage;
    const ps = pc.perSeries;
    for (const [sid, s] of Object.entries(ps)) {
      push(rateRow({ item_id: `KR-PV-${sid}-restored`, track: 'KR Partial Vintage (조사월 20개)', metric: 'first_print_restored', grade_label: '[실측-당시값]', denominator_unit: 'survey_months', period_start: '2017-03', period_end: '2020-08', excluded_or_unverified_n: s.partialVintageRestored.denominator - s.partialVintageRestored.numerator, excluded_or_unverified_reason: '미복원 조사월(최신값 대체·보간 없음)', source_file: 'data/roadmap-90-turningpoint-validation.json', source_ref: `businessCycle.kr.asPublishedPartialVintage.probeCoverage.perSeries.${sid}.partialVintageRestored`, note: '조사월 20개(2017-03~2017-12, 2019-11~2020-08) 비연속.' }, s.partialVintageRestored.numerator, s.partialVintageRestored.denominator));
      push(rateRow({ item_id: `KR-PV-${sid}-transform-ready`, track: 'KR Partial Vintage (조사월 20개)', metric: 'level3m_transform_ready', grade_label: '[실측-당시값]', denominator_unit: 'survey_months', period_start: '2017-03', period_end: '2020-08', excluded_or_unverified_n: s.transformReady.denominator - s.transformReady.count, excluded_or_unverified_reason: '변환 의존 관측치 미복원', source_file: 'data/roadmap-90-turningpoint-validation.json', source_ref: `businessCycle.kr.asPublishedPartialVintage.probeCoverage.perSeries.${sid}.transformReady`, note: '' }, s.transformReady.count, s.transformReady.denominator));
    }
    push(rateRow({ item_id: 'KR-PV-KR-D1-transform-ready', track: 'KR Partial Vintage (조사월 20개)', metric: 'KR_D1_level3m_transform_ready', grade_label: '[실측-당시값]', denominator_unit: 'survey_months', period_start: '2017-03', period_end: '2020-08', excluded_or_unverified_n: 19, excluded_or_unverified_reason: '단일 판단시점 재생 불가 — 최초 공표값 조합 1개월뿐', source_file: 'data/roadmap-90-turningpoint-validation.json', source_ref: 'businessCycle.kr.asPublishedPartialVintage.probeCoverage.krD1.partialVintageTransformReady', note: '미검증 — KR-D1 당시 값 검증 불가.' }, pc.krD1.partialVintageTransformReady.count, pc.krD1.partialVintageTransformReady.denominator));
    for (const [id, pm] of Object.entries(kr.perModel)) {
      push({ item_id: `KR-ASP-${id}-official-turning-points`, track: 'KR as-published (Partial Vintage)', metric: 'evaluated_official_turning_points', grade_label: '[확인불가]', numerator: '', denominator: pm.turningPointDenominator.official, denominator_unit: 'official_turning_points', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 2, excluded_or_unverified_reason: '공식 전환점 2017-09 정점·2020-05 저점 모두 당시 판 재생 불가 (Partial Vintage 원천 부족)', source_file: 'data/roadmap-90-turningpoint-validation.json', source_ref: `businessCycle.kr.asPublishedPartialVintage.perModel.${id}`, note: '라벨 2건 모두 잠정 [잠정치]. 공식 전환점 evaluated=0 → 미검증.' });
    }
  }

  /* 6. 한국 K-Rev 참고 등급 */
  {
    const kr = val.businessCycle.kr.kRevReference;
    for (const [id, pm] of Object.entries(kr.perModel)) {
      push(rateRow({ item_id: `KR-REV-${id}-matched`, track: 'K-Rev 참고 등급 (개정치 재생)', metric: 'matched_official_turning_points', grade_label: '[참고-개정치]', denominator_unit: 'official_turning_points', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'data/roadmap-90-turningpoint-validation.json', source_ref: `businessCycle.kr.kRevReference.perModel.${id}.matched`, note: '공식 라벨 2건 모두 잠정치 [잠정치](2017-09 정점·2020-05 저점). K-Rev 참고 등급 — 90점 부여 금지.' }, pm.matched, pm.turningPointDenominator.evaluated));
      push(rateRow({ item_id: `KR-REV-${id}-false-alarms`, track: 'K-Rev 참고 등급 (개정치 재생)', metric: 'false_alarms', grade_label: '[참고-개정치]', denominator_unit: 'months', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'data/roadmap-90-turningpoint-validation.json', source_ref: `businessCycle.kr.kRevReference.perModel.${id}.falseAlarms`, note: `연 환산 ${pm.falseAlarms.perYear}회/년. 라벨 [잠정치].` }, pm.falseAlarms.count, kr.window.months));
      const unfN = Math.round((pm.unconfirmedRate / 100) * kr.window.months);
      push(rateRow({ item_id: `KR-REV-${id}-unconfirmed`, track: 'K-Rev 참고 등급 (개정치 재생)', metric: 'unconfirmed_rate', grade_label: '[참고-개정치]', denominator_unit: 'months', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'data/roadmap-90-turningpoint-validation.json', source_ref: `businessCycle.kr.kRevReference.perModel.${id}.unconfirmedRate`, note: `원천 표기 ${pm.unconfirmedRate}% · 최장 ${pm.unconfirmedLongestRun}개월 · 분자=${unfN} 는 비율×120 역산` }, unfN, kr.window.months));
    }
  }

  /* 7. 물가 방향·NFCI 미검증 */
  for (const country of ['us', 'kr']) {
    push({ item_id: `INFL-${country.toUpperCase()}-direction`, track: '물가 방향 대조', metric: 'inflation_turning_point_accuracy', grade_label: '[확인불가]', numerator: '', denominator: 120, denominator_unit: 'months', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 120, excluded_or_unverified_reason: '공식 물가 전환점 라벨 원천 없음(cycle-labels.json 에는 경기 정점·저점만)', source_file: 'data/roadmap-90-turningpoint-validation.json', source_ref: `businessCycle.inflationDirection.${country}`, note: '경기 방향과 합산하지 않음 — 미검증.' });
  }
  push({ item_id: 'US-ALERT-NFCI', track: 'US as-published 경보', metric: 'nfci_revision_verified', grade_label: '[확인불가]', numerator: '', denominator: 120, denominator_unit: 'months', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 120, excluded_or_unverified_reason: 'NFCI 는 주마다 이력이 바뀐다(시카고 연은) · 최초 발표값 빈티지 없음 → 계속 [미검증]', source_file: 'data/roadmap-90-vintage-replay.json', source_ref: 'gateAsPublished.NFCI', note: 'NFCI 미검증은 42R 합의 C에서 유지.' });

  /* 8. P0-1 룩어헤드 공격 감사 (이번 실측) */
  const s = leak.summary;
  const leakRow = (id, track, block, grade, period, note) => rateRow({ item_id: id, track, metric: 'leakage_attack_invariant_comparisons', grade_label: grade, denominator_unit: 'canonical_record_comparisons', period_start: period[0], period_end: period[1], excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'audit/v36/leakage-audit.json', source_ref: `summary.${block}`, note }, block.compared - block.mismatches, block.compared);
  push(leakRow('P01-LEAK-US-ASP', 'US as-published (룩어헤드 공격)', s.asPublished, '[실측-당시값]', ['2016-12', '2026-11'], `시나리오 8종 × 컷오프 120개 × 계열 6·모형 4. 불일치 ${s.asPublished.mismatches}건. t 이후=t+1~미래 관측월/공표일만 공격.`));
  push(leakRow('P01-LEAK-GATE', '계약 게이트 K-Rev (룩어헤드 공격)', s.contractGate, '[참고-개정치]', ['2016-12', '2026-11'], `시나리오 8종 × 컷오프 120개 × 계열 11(미국 8+한국 3)·모형 6. 불일치 ${s.contractGate.mismatches}건.`));
  push(leakRow('P01-LEAK-PRICE', '주가 백테스트 us-direct (룩어헤드 공격)', s.price, '[실측-당시값]', ['2006-06', '2026-06'], `시나리오 4종 × 컷오프 12개 × 종목 12. dailyValue·dailyUnit·dailyContributed·monthly 비교. 불일치 ${s.price.mismatches}건.`));

  /* 9. P0-1 플라시보 음성대조 (이번 실측) */
  for (const [modelId, c] of Object.entries(neg.comparison.asPublished)) {
    const rGrade = '[실측-당시값]';
    push(rateRow({ item_id: `P01-NEG-US-REAL-${modelId}`, track: 'US as-published 실제 신호', metric: 'regime_transition_signals', grade_label: rGrade, denominator_unit: 'months', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'audit/v36/negative-controls.json', source_ref: `comparison.asPublished.${modelId}.real.signalRate`, note: `확정 국면 전환 신호. 위양성 ${c.real.falseAlarms}건/신호 ${c.real.regimeSignals}건(±3개월 공식 전환점 밖).` }, c.real.signalRate.numerator, c.real.signalRate.denominator));
    if (c.real.regimeSignals > 0) push(rateRow({ item_id: `P01-NEG-US-FAR-${modelId}`, track: 'US as-published 실제 신호', metric: 'false_alarm_share_of_signals', grade_label: rGrade, denominator_unit: 'signals', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'audit/v36/negative-controls.json', source_ref: `comparison.asPublished.${modelId}.real.falseAlarmShare`, note: '위양성 = 공식 전환점 ±3개월 밖 확정 신호.' }, c.real.falseAlarmShare.numerator, c.real.falseAlarmShare.denominator));
    push(rateRow({ item_id: `P01-NEG-US-PLACEBO-${modelId}`, track: '플라시보 블록 치환(12개월·30회)', metric: 'regime_transition_signals_pooled', grade_label: '[합성-스트레스]', denominator_unit: 'months×permutations', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'audit/v36/negative-controls.json', source_ref: `comparison.asPublished.${modelId}.placebo.pooled.rate`, note: `치환 평균 신호 ${c.placebo.signalsMean}건/120개월 · 실측 대비 차이 ${c.difference.realMinusPlaceboMeanSignals} · 경험적 p(플라시보≥실제)=${c.difference.empiricalP_placebo_ge_real}. 합동 CI 는 참고용(월 비독립).` }, c.placebo.pooled.rate.numerator, c.placebo.pooled.rate.denominator));
  }
  for (const [modelId, c] of Object.entries(neg.comparison.kRev)) {
    push(rateRow({ item_id: `P01-NEG-KR-REAL-${modelId}`, track: 'KR K-Rev 실제 신호', metric: 'regime_transition_signals', grade_label: '[참고-개정치]', denominator_unit: 'months', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'audit/v36/negative-controls.json', source_ref: `comparison.kRev.${modelId}.real.signalRate`, note: `공식 라벨 2건 모두 잠정치 [잠정치]. 위양성 ${c.real.falseAlarms}건/신호 ${c.real.regimeSignals}건.` }, c.real.signalRate.numerator, c.real.signalRate.denominator));
    push(rateRow({ item_id: `P01-NEG-KR-PLACEBO-${modelId}`, track: '플라시보 블록 치환(12개월·30회)', metric: 'regime_transition_signals_pooled', grade_label: '[합성-스트레스]', denominator_unit: 'months×permutations', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'audit/v36/negative-controls.json', source_ref: `comparison.kRev.${modelId}.placebo.pooled.rate`, note: `치환 평균 신호 ${c.placebo.signalsMean}건/120개월 · 차이 ${c.difference.realMinusPlaceboMeanSignals} · p(≥실제)=${c.difference.empiricalP_placebo_ge_real}.` }, c.placebo.pooled.rate.numerator, c.placebo.pooled.rate.denominator));
  }

  /* 10. ALFRED 2011~2016 앞단·T10Y3M 개정 실측 (이번 실측) */
  push({ item_id: 'P01-ALFRED-2011-2016-5SERIES', track: 'ALFRED 최초 발표값 2011~2016', metric: 'series_initial_release_fetched', grade_label: '[실측-당시값]', ...rateRow({}, alf.summary.series2011_2016Fetched, alf.summary.series2011_2016Requested), denominator_unit: 'series', period_start: '2011-01', period_end: '2016-12', source_file: 'audit/v36/alfred-probe.json', source_ref: 'summary.series2011_2016Fetched', note: 'INDPRO·RRSFS·IC4WSA·CPILFESL·PCEPILFE — API 키 없이 스크립트 POST 로 수령.' });
  {
    const s5 = alf.part1_initialRelease2011_2016.series;
    for (const [id, v] of Object.entries(s5)) {
      if (v.missing) continue;
      push(rateRow({ item_id: `P01-ALFRED-${id}-WARMUP`, track: 'ALFRED 최초 발표값 2011~2016', metric: 'warmup_months_2011_2014_added', grade_label: '[실측-당시값]', denominator_unit: 'months', period_start: '2011-01', period_end: '2014-12', excluded_or_unverified_n: 48 - v.warmupMonths2011_2014, excluded_or_unverified_reason: '', source_file: 'audit/v36/alfred-probe.json', source_ref: `part1_initialRelease2011_2016.series.${id}`, note: `ZIP ${v.file} · 행 ${v.rows} · ${v.firstPeriod}~${v.lastPeriod} · 발표 지연 중앙 ${v.releaseLagDays.median}일 · 이상 ${v.anomalies.length}건.` }, v.warmupMonths2011_2014, 48));
    }
  }
  {
    const init = alf.part2_t10y3m.initialRelease;
    push(rateRow({ item_id: 'P01-T10Y3M-2011-2016-INITIAL-COVERAGE', track: 'T10Y3M 최초 발표값 (2011~2016 요청)', metric: 'months_with_initial_release', grade_label: '[실측-당시값]', denominator_unit: 'months', period_start: '2011-01', period_end: '2016-12', excluded_or_unverified_n: 36, excluded_or_unverified_reason: '2011-01~2013-12 (36개월) ALFRED 첫 빈티지 2014-01-27 이전 → [확인불가]', source_file: 'audit/v36/alfred-probe.json', source_ref: 'part2_t10y3m.initialRelease', note: `요청 721빈티지·수령 ${init.rows}값행 (${init.availableFirst}~${init.availableLast}) · 분할 400+321(일별 450한도).` }, 36, 72));
    push({ item_id: 'P01-T10Y3M-WARMUP-2011-2013', track: 'T10Y3M 최초 발표값 (2011~2016 요청)', metric: 'warmup_months_2011_2013_available', grade_label: '[확인불가]', numerator: '', denominator: 36, denominator_unit: 'months', period_start: '2011-01', period_end: '2013-12', excluded_or_unverified_n: 36, excluded_or_unverified_reason: 'T10Y3M 첫 빈티지 2014-01-27 — 2011~2013 최초 발표값 원천 없음', source_file: 'audit/v36/alfred-probe.json', source_ref: 'part2_t10y3m.initialRelease.missingNote', note: '2014-01~2016-12(36개월)는 수령 가능.' });
    const rev = alf.part2_t10y3m.revisionScan;
    push(rateRow({ item_id: 'P01-T10Y3M-REVISION-RATE', track: 'T10Y3M 빈티지 간 같은 관측일 값 변경', metric: 'revision_observations', grade_label: '[실측-당시값]', denominator_unit: 'observation_dates', period_start: rev.observationRange.first, period_end: rev.observationRange.last, excluded_or_unverified_n: rev.weekdaysWithoutRow, excluded_or_unverified_reason: '평일 중 관측행 없음(미국 채권시장 휴장일 등) — 관측일 아님', source_file: 'audit/v36/alfred-probe.json', source_ref: 'part2_t10y3m.revisionScan.revisionRate', note: `개정 ${rev.revisionCount}건(2022-04-01 1.85→1.86, 2022-05-18 1.85→1.86) · max|Δ|=${rev.maxAbsDelta} · 빈티지 ${rev.vintagesTotal}개(열 ${rev.vintageColumns}) · file_type=3 13개 ZIP.` }, rev.revisionCount, rev.observationDates));
    push(rateRow({ item_id: 'P01-T10Y3M-ZERO-CROSS', track: 'T10Y3M 빈티지 간 같은 관측일 값 변경', metric: 'zero_cross_flips', grade_label: '[실측-당시값]', denominator_unit: 'observation_dates', period_start: rev.observationRange.first, period_end: rev.observationRange.last, excluded_or_unverified_n: rev.weekdaysWithoutRow, excluded_or_unverified_reason: '평일 중 관측행 없음(휴장일 등)', source_file: 'audit/v36/alfred-probe.json', source_ref: 'part2_t10y3m.revisionScan.zeroCrossRateAmongObservations', note: '판정 뒤집힘(부호 교차) 0건. 2014-01-27 이전 관측의 개정 이력은 file_type=3 기준선 밖 → [확인불가].' }, rev.zeroCrossCount, rev.observationDates));
  }

  /* 11. P0-2 — 워밍업 앞단 복구 · 정의 격자 · 독립 기준선 · 원인분해/ablation · 2001/2008 보조표 */
  const p02 = readJson('audit/v36/p0-2-as-published.json');
  const p02attr = readJson('audit/v36/p0-2-attribution.json');
  const US4 = ['US-V31', 'US-BASE', 'US-C1', 'US-C2'];
  /* 11-1 워밍업 앞단 연결 */
  for (const [id, m] of Object.entries(p02.merge)) {
    const missReason = m.missingWarmupCount
      ? `${m.missingWarmupMonths.join(', ')} — ALFRED CFNAIMA3 첫 빈티지 2011-05-23 이전 최초 발표값 결손(개정치 미대체) [확인불가]`
      : '';
    push(rateRow({ item_id: `P02-WARMUP-${id}-ADDED`, track: 'ALFRED 2011~2016 앞단 연결 (P0-2)', metric: 'warmup_months_added_2011_2014', grade_label: '[실측-당시값]', denominator_unit: 'months', period_start: '2011-01', period_end: '2014-12', excluded_or_unverified_n: m.missingWarmupCount, excluded_or_unverified_reason: missReason, source_file: 'audit/v36/p0-2-as-published.json', source_ref: `merge.${id}`, note: `앞단 ${m.frontFile} ${m.frontRows}행 + 기존 ${m.fullFile} ${m.fullRows}행 → 병합 ${m.mergedRows}행 · 겹침 ${m.overlapRows}행 불일치 ${m.overlapMismatches} · 이상 ${m.anomalies}건.` }, m.warmupMonthsAdded, 48));
    if (m.missingWarmupCount) {
      push({ item_id: `P02-WARMUP-${id}-MISSING`, track: 'ALFRED 2011~2016 앞단 연결 (P0-2)', metric: 'warmup_months_missing', grade_label: '[확인불가]', numerator: '', denominator: m.missingWarmupCount, denominator_unit: 'months', period_start: m.missingWarmupMonths[0], period_end: m.missingWarmupMonths[m.missingWarmupMonths.length - 1], excluded_or_unverified_n: m.missingWarmupCount, excluded_or_unverified_reason: 'ALFRED CFNAIMA3 첫 빈티지 2011-05-23 이전 — 최초 발표값 원천 없음(개정치·보간 미대체)', source_file: 'audit/v36/p0-2-as-published.json', source_ref: `merge.${id}.missingWarmupMonths`, note: 'B-2′에 따라 미달·결손 사실을 그대로 남긴다.' });
    }
  }
  push({ item_id: 'P02-CFNAIMA3-2011-2016-FETCHED', track: 'ALFRED 2011~2016 앞단 연결 (P0-2)', metric: 'cfnaima3_front_rows_fetched', grade_label: '[실측-당시값]', ...rateRow({}, alf.part3_cfnai2011_2016.rows ? 1 : 0, 1), denominator_unit: 'series', period_start: '2011-05', period_end: '2016-11', source_file: 'audit/v36/alfred-probe.json', source_ref: 'part3_cfnai2011_2016', note: `CFNAIMA3_4_2011_2016.zip · ${alf.part3_cfnai2011_2016.rows}행(${alf.part3_cfnai2011_2016.firstPeriod}~${alf.part3_cfnai2011_2016.lastPeriod}) · 첫 빈티지 2011-05-23 이전 2011-01~2011-04 결손.` });
  /* 11-2 확장 재생 준비개월·전환점 채점 */
  for (const mid of US4) {
    const d = p02.modelDirectionReady[mid];
    push(rateRow({ item_id: `P02-US-ASP-${mid}-direction-ready`, track: 'US as-published 확장 120개월 (2011~2016 앞단)', metric: 'direction_inputs_plus_warmup_ready_extended', grade_label: '[실측-당시값]', denominator_unit: 'months', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: d.denominator - d.numerator, excluded_or_unverified_reason: d.notReady.map((x) => `${x.m}:${x.missing.join('+')}`).join('; ') || '', source_file: 'audit/v36/p0-2-as-published.json', source_ref: `modelDirectionReady.${mid}`, note: `v35 공통 창(2020-05~) 수치와 비교: 앞단 복구 후 120개월 기준. ${d.notReady.map((x) => `${x.m}:${x.missing.join('+')}`).join('; ') || ''}` }, d.numerator, d.denominator));
    const s = p02.models[mid].summary;
    push(rateRow({ item_id: `P02-US-ASP-${mid}-matched`, track: 'US as-published 확장 120개월 (공식 전환점)', metric: 'matched_official_turning_points', grade_label: '[실측-당시값]', denominator_unit: 'official_turning_points', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'audit/v36/p0-2-as-published.json', source_ref: `models.${mid}.summary.a2Matched`, note: `A2 · decision_month · ±3개월. 미탐 ${s.a2Missed}(2020-02 정점·2020-04 저점). 오경보 ${s.a2FalseAlarms}/120개월 · 미확정률 ${s.unconfirmed.notConfirmedRate}%(최장 ${s.unconfirmed.notConfirmedLongestRun}개월).` }, s.a2Matched, s.a2Denominator));
    push(rateRow({ item_id: `P02-US-ASP-${mid}-false-alarms`, track: 'US as-published 확장 120개월 (공식 전환점)', metric: 'a2_false_alarms', grade_label: '[실측-당시값]', denominator_unit: 'months', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'audit/v36/p0-2-as-published.json', source_ref: `models.${mid}.summary.a2FalseAlarms`, note: `A2 · decision_month · ±3개월 미매칭 사건. 연 환산 ${round(s.a2FalseAlarms / 10, 2)}회/년(120개월=10년).` }, s.a2FalseAlarms, 120));
    push(rateRow({ item_id: `P02-US-ASP-${mid}-unconfirmed`, track: 'US as-published 확장 120개월 (공식 전환점)', metric: 'unconfirmed_rate', grade_label: '[실측-당시값]', denominator_unit: 'months', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'audit/v36/p0-2-as-published.json', source_ref: `models.${mid}.summary.unconfirmed`, note: `엄격 정의(notConfirmed) · 최장 연속 ${s.unconfirmed.notConfirmedLongestRun}개월(from ${s.unconfirmed.notConfirmedLongestFrom ?? '—'}).` }, s.unconfirmed.notConfirmedMonths, 120));
  }
  /* 11-3 정의 격자·기준선 채움 확인 */
  push(rateRow({ item_id: 'P02-DEFGRID-FILLED', track: '정의 격자 48칸 (P0-2)', metric: 'cells_filled', grade_label: '[실측-당시값]', denominator_unit: 'cells', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'audit/v36/definition-grid.csv', source_ref: '48 cells', note: '3창 × 4정의 × 2기준일 × 2국가 = 48칸 전부 실측 채움(PENDING_P0-2 해제). US=US-V31, KR=KR-BASE 대표 모형 + 모형별 값은 detail JSON.' }, 48, 48));
  push(rateRow({ item_id: 'P02-BENCH-FILLED', track: '독립 경쟁모형 대조표 (P0-2)', metric: 'rows_filled', grade_label: '[실측-당시값]', denominator_unit: 'rows', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'audit/v36/independent-benchmark.csv', source_ref: '14 rows', note: '기준선 8행(전월유지·단일지표·무작위방향·상시경보 × US/KR) + 우리 모형 6행. 공통 A2/decision_month/±3개월.' }, 14, 14));
  /* 11-4 ablation */
  for (const v of p02attr.ablation.variants) {
    push(rateRow({ item_id: `P02-ABL-${v.variant}-matched`, track: `ablation ${v.variant} (US-V31)`, metric: 'a2_matched_official_turning_points', grade_label: v.grade_label, denominator_unit: 'official_turning_points', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'audit/v36/p0-2-ablation.csv', source_ref: `variant=${v.variant}`, note: v.description }, v.a2_matched, v.a2_denominator_turning_points));
    push(rateRow({ item_id: `P02-ABL-${v.variant}-false-alarms`, track: `ablation ${v.variant} (US-V31)`, metric: 'a2_false_alarms', grade_label: v.grade_label, denominator_unit: 'months', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'audit/v36/p0-2-ablation.csv', source_ref: `variant=${v.variant}`, note: `경제 보조표(대체 근거 아님): CAGR ${v.economic.cagrPct}% · MDD ${v.economic.mddPct}% · 연 회전율 ${v.economic.turnoverAnnualPct}% · 비용부담 ${v.economic.costDragAnnualPct}%p/년 · 판정 ${v.judgment_vs_base}` }, v.a2_false_alarms, 120));
    push(rateRow({ item_id: `P02-ABL-${v.variant}-unconfirmed`, track: `ablation ${v.variant} (US-V31)`, metric: 'unconfirmed_rate', grade_label: v.grade_label, denominator_unit: 'months', period_start: '2016-12', period_end: '2026-11', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'audit/v36/p0-2-ablation.csv', source_ref: `variant=${v.variant}`, note: `최장 연속 ${v.unconfirmed.notConfirmedLongestRun}개월.` }, v.unconfirmed.notConfirmedMonths, 120));
  }
  /* 11-5 2001·2008 보조표(물리 분리) */
  for (const [mid, d] of Object.entries(p02.auxiliary2001_2008.detail)) {
    push(rateRow({ item_id: `P02-AUX-US-REV-${mid}-matched`, track: '2001·2008 전환점 [참고-개정치/in-sample] 보조표 (주 분모와 물리 분리)', metric: 'matched_official_turning_points', grade_label: '[참고-개정치]', denominator_unit: 'official_turning_points', period_start: '2000-01', period_end: '2010-12', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'audit/v36/p0-2-us-revised-insample-aux.csv', source_ref: mid, note: '개정치 스냅숏 in-sample · as-of 공표일 게이트 없음 · 주 분모(120개월·2020-02/2020-04)와 합산 금지 · 90점/인증 근거 아님.' }, d.matched, d.denominator));
    push(rateRow({ item_id: `P02-AUX-US-REV-${mid}-false-alarms`, track: '2001·2008 전환점 [참고-개정치/in-sample] 보조표 (주 분모와 물리 분리)', metric: 'a2_false_alarms', grade_label: '[참고-개정치]', denominator_unit: 'months', period_start: '2000-01', period_end: '2010-12', excluded_or_unverified_n: 0, excluded_or_unverified_reason: '', source_file: 'audit/v36/p0-2-us-revised-insample-aux.csv', source_ref: mid, note: 'in-sample 보조표 — 주 분모와 분리.' }, d.falseAlarms, 132));
  }
  return rows;
}

export function writeCoverageMatrix() {
  const rows = buildCoverageRows();
  const lines = [COVERAGE_COLUMNS.join(',')];
  const seen = new Set();
  for (const r of rows) {
    if (seen.has(r.item_id)) throw new Error(`coverage item_id 중복: ${r.item_id}`);
    seen.add(r.item_id);
    lines.push(csvLine(COVERAGE_COLUMNS.map((c) => r[c])));
  }
  fs.mkdirSync(AUDIT, { recursive: true });
  fs.writeFileSync(OUT_COVERAGE, `${lines.join('\n')}\n`);
  return rows.length;
}

/* ------------------------------------------------------------------ *
 * definition-grid.csv — P0-2 스키마 뼈대 잠금
 * ------------------------------------------------------------------ */

export const DEFINITION_IDS = [
  { id: 'confirmed_season_change', text: '확정 국면(confirmSeasons 의 season)이 직전 달과 달라진 달' },
  { id: 'direction_g_A2', text: '경기 방향 2개월 지속 확인(A2, decisionMonth 기준)' },
  { id: 'direction_g_A1', text: '경기 방향 1개월 전환(A1, decisionMonth 기준)' },
  { id: 'raw_season_change', text: '원국면(rawSeason)이 직전 달과 달라진 달(확정 전 후보 포함)' },
];
export const MATCH_WINDOWS = [1, 3, 6];
export const REFERENCE_BASES = ['decision_month', 'signal_month'];

export function writeDefinitionGrid() {
  /* P0-2: 48칸 실제 수치 채움 (p0-2-definition-grid-detail.json 의 gridRows — 스키마는 P0-1 헤더 그대로) */
  const detail = readJson('audit/v36/p0-2-definition-grid-detail.json');
  const byId = new Map(detail.gridRows.map((r) => [r.cell_id, r]));
  const lines = [DEFGRID_COLUMNS.join(',')];
  let n = 0;
  for (const country of ['US', 'KR']) {
    for (const w of MATCH_WINDOWS) {
      for (const def of DEFINITION_IDS) {
        for (const basis of REFERENCE_BASES) {
          n += 1;
          const cellId = `DG-${country}-W${w}-${def.id}-${basis === 'decision_month' ? 'DM' : 'SM'}`;
          const cells = byId.get(cellId);
          if (!cells) throw new Error(`정의 격자 칸 누락: ${cellId}`);
          lines.push(csvLine(DEFGRID_COLUMNS.map((c) => cells[c])));
        }
      }
    }
  }
  if (n !== 48) throw new Error(`정의 격자 칸 수 ${n} ≠ 48`);
  fs.writeFileSync(OUT_DEFGRID, `${lines.join('\n')}\n`);
  return n;
}

/* ------------------------------------------------------------------ *
 * independent-benchmark.csv — P0-2 스키마 뼈대 잠금
 * ------------------------------------------------------------------ */

export const BENCHMARKS = [
  { id: 'prev_month_hold', name: '전월 유지', definition: '직전 달의 국면·방향을 그대로 유지(전환 신호 없음). 전환점을 하나도 맞히지 못하지만 오경보도 0인 하한 기준선.' },
  { id: 'single_indicator', name: '단일지표 기준선', definition: '미국 INDPRO 3개월 연율 Z 단독 · 한국 선행지수 Z 단독으로 경기 방향만 판정(물가축 없음).' },
  { id: 'random_direction', name: '무작위 방향', definition: '고정 시드로 매월 경기 방향을 무작위(상승/하락)로 뽑아 전환을 만든다. 시드·반복 수 고정.' },
  { id: 'always_alert', name: '상시 경보', definition: '매월 전환 신호를 낸다(재현율 상한·오경보 상한 기준선).' },
];

export function writeIndependentBenchmark() {
  /* P0-2: 8 기준선 행 + 6 우리 모형 행 (같은 분모·기간·지표·CI) — 헤더는 P0-1 그대로 */
  const bm = readJson('audit/v36/p0-2-benchmarks.json');
  const lines = [BENCH_COLUMNS.join(',')];
  const order = [];
  for (const country of ['US', 'KR']) for (const b of BENCHMARKS) order.push(`BM-${country}-${b.id}`);
  for (const mid of ['US-V31', 'US-BASE', 'US-C1', 'US-C2']) order.push(`MODEL-US-${mid}`);
  for (const mid of ['KR-BASE', 'KR-C1']) order.push(`MODEL-KR-${mid}`);
  let n = 0;
  for (const id of order) {
    const r = bm.rows[id];
    if (!r) throw new Error(`기준선 행 누락: ${id}`);
    n += 1;
    const isModel = id.startsWith('MODEL-');
    const labelPrefix = isModel ? (r.country === 'US' ? '[실측-당시값] ' : '[참고-개정치]·[잠정치] ') : '';
    const modelCompared = isModel
      ? r.benchmark_name.replace('우리 모형 ', '')
      : (r.country === 'US' ? 'US-V31 · US-BASE · US-C1 · US-C2 (같은 분모·기간 비교)' : 'KR-BASE · KR-C1 (같은 분모·기간 비교)');
    const cells = {
      benchmark_id: r.benchmark_id,
      benchmark_name: r.benchmark_name,
      definition: r.definition,
      country: r.country,
      model_compared: modelCompared,
      window_start: '2016-12',
      window_end: '2026-11',
      denominator_months: '120',
      numerator_matched: r.numerator_matched,
      denominator_turning_points: r.denominator_turning_points,
      numerator_false_alarms: r.numerator_false_alarms,
      denominator_false_alarm_months: r.denominator_false_alarm_months,
      value_pct: r.value_pct,
      ci95_method: r.ci95?.method ?? '',
      ci95_low_pct: r.ci95?.lowPct ?? '',
      ci95_high_pct: r.ci95?.highPct ?? '',
      status: 'FILLED_P0-2',
      lock_state: 'VALUES_LOCKED_P0-2',
      owner_round: 'P0-2',
      source_file: 'audit/v36/p0-2-benchmarks.json',
      notes: `${labelPrefix}${r.notes}`,
    };
    lines.push(csvLine(BENCH_COLUMNS.map((c) => cells[c])));
  }
  fs.writeFileSync(OUT_BENCH, `${lines.join('\n')}\n`);
  return n;
}

/* ------------------------------------------------------------------ *
 * rubric-evidence.md — 채점표 4행 ↔ 주장 ↔ 파일/코드 라인 1:1
 * ------------------------------------------------------------------ */

export function writeRubricEvidence() {
  const leak = readJson('audit/v36/leakage-audit.json');
  const neg = readJson('audit/v36/negative-controls.json');
  const alf = readJson('audit/v36/alfred-probe.json');
  const p02 = readJson('audit/v36/p0-2-as-published.json');
  const p02b = readJson('audit/v36/p0-2-benchmarks.json');
  const p02a = readJson('audit/v36/p0-2-attribution.json');
  const p02g = readJson('audit/v36/p0-2-definition-grid-detail.json');
  const s = leak.summary;
  const rev = alf.part2_t10y3m.revisionScan;
  const lineOf = (rel, needle) => {
    const arr = fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\n');
    const i = arr.findIndex((l) => l.includes(needle));
    return i >= 0 ? i + 1 : 1;
  };
  const L = [];
  L.push('# audit/v36 — 평가관 채점표 4행 ↔ 주장 ↔ 근거 파일·코드 라인 (42R P0-1 + P0-2)');
  L.push('');
  L.push('- 기준 코드: `projects/macro-cycle-pwa` — P0-1(기준 `391c64e` 위 로컬 커밋) + P0-2(사전 등록 `docs/r36-p0-2-preregistration.md`, 실측 전 커밋). 원격 push·배포 없음.');
  L.push('- 라벨 5단계: `[실측-당시값]` · `[참고-개정치]` · `[잠정치]` · `[합성-스트레스]` · `[확인불가]`. 모든 비율은 분자/분모 + Clopper-Pearson 95% CI 를 `coverage-matrix.csv` 에 함께 낸다(퍼센트 단독 표기 금지).');
  L.push('- 이 문서의 라인 번호는 생성 시점 실제 파일 라인에서 찾아 적는다. 파일이 바뀌면 `manifest.json` SHA-256 검증이 먼저 실패한다.');
  L.push('');
  L.push('## 1. 채점표 4행 요약');
  L.push('');
  L.push('| 행(배점) | 이번 P0-1+P0-2 가 만든 주장 | 라벨 | 근거(파일:라인 · 산출물 필드) |');
  L.push('|---|---|---|---|');
  L.push(`| 현지 경제 대표성 (30) | P0-1: 미국 as-published 최초 발표값 6계열 확보 · 한국 Partial Vintage · ALFRED 2011~2016 5계열. P0-2: **2011~2016 앞단 6계열(CFNAIMA3 포함)을 연결**해 \`2016-12~2026-11\` 120개월 as-published 재생(방향 준비 ${p02.modelDirectionReady['US-V31'].numerator}/120~${p02.modelDirectionReady['US-C1'].numerator}/120) · 2020-02 정점·2020-04 저점 실제 채점 · 정의 격자 48칸 · 독립 기준선 8행+우리 모형 6행 | \`[실측-당시값]\` · \`[참고-개정치]\` · \`[확인불가]\` | \`audit/v36/p0-2-as-published.json\` \`merge\`·\`modelDirectionReady\`·\`models\` · \`audit/v36/definition-grid.csv\` · \`audit/v36/independent-benchmark.csv\` · \`tools/v36_p0_2.mjs:${lineOf('tools/v36_p0_2.mjs', 'export function buildExtendedData')}\`(앞단 연결)·\`:${lineOf('tools/v36_p0_2.mjs', 'export function runAsPublishedExtended')}\`(확장 재생) |`);
  L.push(`| 발표시차·개정·결측 (25) | P0-1: selectAsOf 단일 함수·발표시각·carryMaxMonths·T10Y3M 개정 실측(개정 ${rev.revisionCount}/${rev.observationDates}, max\\\\|Δ\\\\|=${rev.maxAbsDelta}, 0선 교차 ${rev.zeroCrossCount}/${rev.observationDates}). P0-2: 120개월 as-published 선택(미준비 달: V31 ${120 - p02.modelDirectionReady['US-V31'].numerator}·BASE ${120 - p02.modelDirectionReady['US-BASE'].numerator}·C1/C2 ${120 - p02.modelDirectionReady['US-C1'].numerator} — CARRY_EXCEEDED) · CFNAIMA3 2011-01~04 결손 [확인불가] · 발표시차 제거 반사실 \`NO_LAG\` | \`[실측-당시값]\` · \`[확인불가]\` · \`[합성-스트레스]\` | \`tools/lib/vintage-select.mjs:${lineOf('tools/lib/vintage-select.mjs', 'export function selectAsOf')}\` · \`tools/roadmap90_vintage_replay.mjs:${lineOf('tools/roadmap90_vintage_replay.mjs', 'export function parseInitialReleaseCsv')}\` · \`audit/v36/alfred-probe.json\` \`part2_t10y3m.revisionScan\`·\`part3_cfnai2011_2016\` · \`audit/v36/p0-2-ablation.csv\` |`);
  L.push(`| 판정·화면 해석 (25) | P0-1: 국면 판정 엔진 인과성(미래 값 공격에도 과거 불변) · 플라시보 음성대조 · 1번 탭·동결 원장·계약·app/* 무수정. P0-2: 미탐·오경보·미확정률 \`같은 표\` 공개 · A2/임계치/발표시차 3요소 제거 실험(중립 판정, 경제 보조표 분리) · 정의 의존성 48칸 실측 | \`[실측-당시값]\` · \`[참고-개정치]\` · \`[합성-스트레스]\` | \`engine/cycle.js:${lineOf('engine/cycle.js', 'export function rollingZ')}\`·\`:${lineOf('engine/cycle.js', 'export function classifySides')}\`·\`:${lineOf('engine/cycle.js', 'export function confirmSeasons')}\` · \`tools/v36_p0_2.mjs:${lineOf('tools/v36_p0_2.mjs', 'export function eventsForDefinition')}\`·\`:${lineOf('tools/v36_p0_2.mjs', 'export function computeAttributionAndAblation')}\` · \`audit/v36/p0-2-attribution.json\` · \`audit/v36/p0-2-ablation.csv\` · \`audit/v36/leakage-audit.json\`(\`${s.totalCompared}\` 비교 / 불일치 \`${s.totalMismatches}\`) |`);
  L.push(`| 독립 검증·교차 확인 (20) | P0-1: 단일 감사 번들·기준선 0차이·양성 대조·오프라인 재현. P0-2: **정의 격자 48/48 실측** · **독립 기준선 8행 + 우리 모형 6행** · **2001·2008 물리 분리 \`[참고-개정치/in-sample]\` 보조표** · 3단계 개정치 재생 패리티(US 4/4·KR 2/2 이벤트 일치) · 오프라인 재현 2회 동일 체크섬 | \`[실측-당시값]\` · \`[참고-개정치]\` | \`audit/v36/manifest.json\` · \`audit/v36/definition-grid.csv\` · \`audit/v36/independent-benchmark.csv\` · \`audit/v36/p0-2-benchmarks.json\` · \`audit/v36/p0-2-us-revised-insample-aux.csv\` · \`audit/v36/p0-2-report.md\` · \`audit/v36/reproduce.sh\` · \`tools/v36_p0_2.mjs:${lineOf('tools/v36_p0_2.mjs', 'export function computeDefinitionGrid')}\`·\`:${lineOf('tools/v36_p0_2.mjs', 'export function computeBenchmarks')}\`·\`:${lineOf('tools/v36_p0_2.mjs', 'export function buildAux2001_2008')}\` |`);
  L.push('');
  L.push('## 2. P0-1 핵심 증거(유지)');
  L.push('');
  L.push('### 2-1. 룩어헤드 공격 감사 (`audit/v36/leakage-audit.json`)');
  L.push('');
  L.push(`- 총 비교 ${s.totalCompared.toLocaleString('en-US')}건, 불일치 ${s.totalMismatches}건 — as-published ${s.asPublished.compared.toLocaleString('en-US')}(${s.asPublished.mismatches}) · 계약 게이트 ${s.contractGate.compared.toLocaleString('en-US')}(${s.contractGate.mismatches}) · 주가 ${s.price.compared.toLocaleString('en-US')}(${s.price.mismatches}).`);
  L.push(`- 기준선 충실성: as-published 원장 vs v35 재생 ${leak.baselineFidelity.asPublishedLedgerVsV35Replay.comparedRecords}레코드 차이 ${leak.baselineFidelity.asPublishedLedgerVsV35Replay.differences} · 잘라내기(≤t) 동등성 ${s.trimEquivalence.compared}건 불일치 ${s.trimEquivalence.mismatches}. 양성 대조: 과거 값 변조 검출=${s.harnessSelfTest.pastMutation.detected} · 누설 선택기(+45일) 검출=${s.harnessSelfTest.leakySelector.detected}.`);
  L.push('');
  L.push('### 2-2. 플라시보 음성대조 (`audit/v36/negative-controls.json`)');
  L.push('');
  L.push(`- 설계: 비겹침 블록 치환 ${neg.design.blockLength}개월 · 시드 고정 ${neg.design.permutations}회 · \`${neg.design.seedBase}\`. 구현 \`tools/lib/audit-v36.mjs:${lineOf('tools/lib/audit-v36.mjs', 'export function blockPermute')}\`(blockPermute)·\`:${lineOf('tools/lib/audit-v36.mjs', 'export function clopperPearson')}\`(clopperPearson).`);
  L.push('');
  L.push('### 2-3. ALFRED 2011~2016 · T10Y3M (`audit/v36/alfred-probe.json` · `alfred-raw/`)');
  L.push('');
  L.push(`- 2011~2016 최초 발표값 5계열 P0-1 수령(${alf.summary.series2011_2016Fetched}/${alf.summary.series2011_2016Requested}) + P0-2 CFNAIMA3 ${alf.part3_cfnai2011_2016.rows ?? 0}행(${alf.part3_cfnai2011_2016.firstPeriod}~${alf.part3_cfnai2011_2016.lastPeriod}; 2011-01~04 결손 [확인불가]).`);
  L.push(`- T10Y3M: 빈티지 ${rev.vintagesTotal}개 · 관측일 ${rev.observationDates}개(${rev.observationRange.first}~${rev.observationRange.last}) · 개정 ${rev.revisionCount}건 · max|Δ|=${rev.maxAbsDelta} · 0선 교차 ${rev.zeroCrossCount}건. **무개정 단정 불가**.`);
  L.push('');
  L.push('## 3. P0-2 증거');
  L.push('');
  L.push('### 3-1. 워밍업 앞단 복구·as-published 120개월 (`audit/v36/p0-2-as-published.json`)');
  L.push('');
  for (const [id, m] of Object.entries(p02.merge)) {
    L.push(`- ${id}: 앞단 ${m.frontFile} ${m.frontRows}행 + 기존 ${m.fullFile} ${m.fullRows}행 → 병합 ${m.mergedRows}행 · 겹침 ${m.overlapRows}행 불일치 ${m.overlapMismatches} · 2011~2014 추가 ${m.warmupMonthsAdded}/48${m.missingWarmupCount ? ` · 결손 ${m.missingWarmupMonths.join(', ')} [확인불가]` : ''}.`);
  }
  L.push('');
  L.push('| 모형 | 방향 준비(CI 95%) | A2 매칭/2 (CI 95%) | 미탐 | 오경보/120개월 (CI 95%) | 미확정률(CI 95%) · 최장 |');
  L.push('|---|---:|---|---:|---|---|');
  for (const mid of ['US-V31', 'US-BASE', 'US-C1', 'US-C2']) {
    const d = p02.modelDirectionReady[mid];
    const x = p02.models[mid].summary;
    L.push(`| ${mid} | ${d.numerator}/${d.denominator} (${d.ci95.lowPct}~${d.ci95.highPct}) | ${x.a2Matched}/${x.a2Denominator} (${x.a2MatchedRate.lowPct}~${x.a2MatchedRate.highPct}) | ${x.a2Missed} | ${x.a2FalseAlarms} (${x.a2FalseAlarmRate.lowPct}~${x.a2FalseAlarmRate.highPct}) | ${x.unconfirmed.notConfirmedRate}% (${x.unconfirmed.ci95.lowPct}~${x.unconfirmed.ci95.highPct}) · ${x.unconfirmed.notConfirmedLongestRun}개월 |`);
  }
  L.push('');
  L.push('- 롤링 Z 이력이 2011~2016 을 포함하므로 v35 의 2020-05~ 공통 창 수치와 섞지 않는다. 2020-02 정점·2020-04 저점은 이제 평가 창 안에서 실제 채점됐다(전 모형 A2 ±3 매칭 0/2 — 미탐 사유는 같은 표·원인분해에 기록).');
  L.push('');
  L.push('### 3-2. 정의 격자 48칸 (`audit/v36/definition-grid.csv` · `p0-2-definition-grid-detail.json`)');
  L.push('');
  L.push('- 48칸 전부 실측 채움(PENDING_P0-2 해제). 대표 모형 US-V31·KR-BASE, 모형별 값은 detail JSON `cells[cell_id].models` 와 각 칸 `notes`.');
  const gridSample = ['DG-US-W3-direction_g_A2-DM', 'DG-US-W6-direction_g_A2-DM', 'DG-US-W6-direction_g_A1-DM', 'DG-US-W3-confirmed_season_change-DM', 'DG-KR-W3-direction_g_A2-DM', 'DG-KR-W6-direction_g_A2-DM'];
  for (const cid of gridSample) {
    const c = p02g.cells[cid];
    const p = c.models[c.model];
    const vec = Object.entries(c.models).map(([m, v]) => `${m} ${v.matched}/${v.denominator}(FA ${v.falseAlarms})`).join(' · ');
    L.push(`- ${cid}: 대표 ${c.model} ${p.matched}/${p.denominator} (${p.valuePct}%, CI ${p.ci95.lowPct}~${p.ci95.highPct}) · 모형별: ${vec}.`);
  }
  L.push('');
  L.push('### 3-3. 독립 경쟁모형 대조 (`audit/v36/independent-benchmark.csv` · `p0-2-benchmarks.json`)');
  L.push('');
  L.push('공통 지표 A2 · decision_month · ±3개월 · 공식 전환점 2건. 오경보=미매칭 사건/120개월.');
  L.push('');
  for (const [id, r] of Object.entries(p02b.rows)) {
    L.push(`- ${id}: 매칭 ${r.numerator_matched}/${r.denominator_turning_points} (${r.value_pct}%, CI ${r.ci95?.lowPct ?? ''}~${r.ci95?.highPct ?? ''}) · 오경보 ${r.numerator_false_alarms}/${r.denominator_false_alarm_months}개월 (${r.falseAlarmRate?.pointPct ?? ''}%).`);
  }
  L.push('');
  L.push('### 3-4. 미탐·오경보 원인분해 + ablation (`audit/v36/p0-2-attribution.json` · `p0-2-ablation.csv`)');
  L.push('');
  L.push('| 트랙 | 라벨 | 모형 | 매칭/2 | 미탐 | 오경보/120 (CI 95%) | 미확정률 (CI 95%) |');
  L.push('|---|---|---|---:|---:|---|---|');
  for (const r of p02a.rows) {
    L.push(`| ${r.track} | ${r.grade_label} | ${r.model} | ${r.matched}/${r.denominator_turning_points} | ${r.missed} | ${r.false_alarms} (${r.false_alarm_rate.lowPct}~${r.false_alarm_rate.highPct}) | ${r.unconfirmed.notConfirmedRate}% (${r.unconfirmed.ci95.lowPct}~${r.unconfirmed.ci95.highPct}) |`);
  }
  L.push('');
  L.push('| 변형 | A2 매칭 | A2 FA | CSC 매칭 | 미확정률 | CAGR | MDD | 회전율 | 비용부담 | 판정 |');
  L.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---|');
  for (const v of p02a.ablation.variants) {
    L.push(`| ${v.variant} | ${v.a2_matched}/2 | ${v.a2_false_alarms} | ${v.csc_matched}/2 | ${v.unconfirmed.notConfirmedRate}% | ${v.economic.cagrPct}% | ${v.economic.mddPct}% | ${v.economic.turnoverAnnualPct}% | ${v.economic.costDragAnnualPct}%p/년 | ${v.judgment_vs_base} |`);
  }
  L.push('');
  L.push('- 경제 보조표는 2번 탭 진단 점수 대체 근거가 아니다. 사전 판정 규칙은 `docs/r36-p0-2-preregistration.md` §4-4.');
  L.push(`- 구현: \`tools/v36_p0_2.mjs:${lineOf('tools/v36_p0_2.mjs', 'export function classifyRowsParam')}\`(문턱 주입)·\`:${lineOf('tools/v36_p0_2.mjs', 'export function confirmRowsParam')}\`(confirmMonths 주입)·\`:${lineOf('tools/v36_p0_2.mjs', 'export function runModelParam')}\`·\`:${lineOf('tools/v36_p0_2.mjs', 'export function buildReportMarkdown')}\`.`);
  L.push('');
  L.push('### 3-5. 2001·2008 전환점 — 물리 분리 보조표 (`audit/v36/p0-2-us-revised-insample-aux.csv`)');
  L.push('');
  for (const [mid, d] of Object.entries(p02.auxiliary2001_2008.detail)) {
    L.push(`- ${mid}: [참고-개정치/in-sample] 매칭 ${d.matched}/${d.denominator} · 미탐 ${d.missed} · 오경보 ${d.falseAlarms}/132개월. 주 분모(120개월·2020-02/2020-04)와 합산하지 않음.`);
  }
  L.push('');
  L.push('## 4. 재현·체크섬');
  L.push('');
  L.push('- `bash audit/v36/reproduce.sh` — API 키·네트워크 없이 ① 입력 SHA-256 검증 → ② `v36_alfred_probe`·`v36_leakage_audit`·`v36_negative_controls`·`v36_p0_2`·`v36_bundle --tables` 재생성 → ③ 출력 SHA-256 이 `manifest.json` 과 일치하는지 검증.');
  L.push('- 전 출력은 결정적(시각·난수 없음; 무작위 방향 기준선은 고정 시드). manifest.json 만 실행 시각(generatedAt)을 갖는다.');
  L.push('');
  L.push('## 5. 주장하지 않는 것');
  L.push('');
  L.push('- 채점표 4행 점수 환산·90점 달성 주장 없음(값·근거만).');
  L.push('- 2001·2008 전환점은 [참고-개정치/in-sample] 보조표로만; 주 분모·인증·90점 근거로 쓰지 않는다.');
  L.push('- NFCI·T10Y3M 2011~2013·물가 방향 공식 라벨·CFNAIMA3 2011-01~04 는 [확인불가]·미검증.');
  L.push('- 1번 탭 실전 비중(`legacy-excel`)·36R/39R 동결 원장·계약 1b.1.0·`app/*`·`data/backtest.json`·`data/cycle.json`·`data/market-calendars.json` 은 무수정(manifest protected SHA-256).');
  L.push('');
  fs.writeFileSync(OUT_RUBRIC, `${L.join('\n')}\n`);
  return L.length;
}

export function writeTables() {
  const c = writeCoverageMatrix();
  const d = writeDefinitionGrid();
  const b = writeIndependentBenchmark();
  const r = writeRubricEvidence();
  return { coverageRows: c, definitionGridRows: d, benchmarkRows: b, rubricLines: r };
}

/* ------------------------------------------------------------------ *
 * manifest.json — 입력/출력/보호 파일 SHA-256
 * ------------------------------------------------------------------ */

function listFilesRel(dir, filter = () => true) {
  const out = [];
  for (const name of fs.readdirSync(path.join(ROOT, dir)).sort()) {
    const rel = `${dir}/${name}`;
    const st = fs.statSync(path.join(ROOT, rel));
    if (st.isFile() && filter(rel)) out.push(rel);
  }
  return out;
}

export const PROTECTED_BRIEF = ['data/backtest.json', 'data/cycle.json', 'data/shadow-ledger-36r.json', 'data/shadow-ledger-39r.json', 'data/data-contract-1b.json', 'data/market-calendars.json'];

export function protectedFiles() {
  const list = [
    'data/backtest.json', 'data/cycle.json', 'data/r36-shadow-log.json', 'data/r39-kr-c1-shadow-log.json',
    'data/data-contract-1b.json', 'data/market-calendars.json',
  ];
  for (const rel of listFilesRel('app')) list.push(rel);
  return list;
}

function inputFiles() {
  const list = [];
  /* 데이터 입력 */
  for (const f of listFilesRel('data/macro-initial-release')) list.push(f);
  for (const f of [
    'data/roadmap-90-vintage-replay.json', 'data/roadmap-90-step2-candidates.json', 'data/roadmap-90-step3-scoring.json',
    'data/roadmap-90-turningpoint-validation.json', 'data/roadmap-90-kr-vintage-probe.json', 'data/macro-vintage-coverage.json',
    'data/backtest.json', 'data/cycle-labels.json', 'data/data-contract-1b.json', 'data/market-calendars.json',
    'data/macro-snapshots/2026-12.json',
  ]) if (fs.existsSync(path.join(ROOT, f))) list.push(f);
  /* 스냅숏 원천(manifest 가 참조하는 raw 파일) */
  for (const f of listFilesRel('data/macro-snapshots/raw')) list.push(f);
  /* ALFRED 원자료·수령 로그 */
  for (const f of listFilesRel('audit/v36/alfred-raw')) list.push(f);
  list.push('audit/v36/alfred-fetch-log.json');
  /* 코드·테스트 */
  for (const f of [
    'tools/v36_leakage_audit.mjs', 'tools/v36_negative_controls.mjs', 'tools/v36_alfred_probe.mjs', 'tools/v36_bundle.mjs',
    'tools/v36_p0_2.mjs',
    'tools/lib/audit-v36.mjs', 'tools/lib/vintage-select.mjs', 'tools/lib/step2-harness.mjs', 'tools/lib/step2-blocks.mjs',
    'tools/lib/step3-score.mjs', 'tools/lib/step3-labels.mjs',
    'tools/roadmap90_vintage_replay.mjs', 'tools/roadmap90_turningpoint_validation.mjs',
    'engine/cycle.js', 'engine/backtest.js', 'engine/portfolio.js',
    'tests/roadmap90-v36-p0-1.test.js', 'tests/roadmap90-v36-p0-2.test.js',
    'docs/r36-p0-2-preregistration.md',
  ]) if (fs.existsSync(path.join(ROOT, f))) list.push(f);
  return [...new Set(list)];
}

function outputFiles() {
  return [
    'audit/v36/leakage-audit.json', 'audit/v36/negative-controls.json', 'audit/v36/alfred-probe.json',
    'audit/v36/coverage-matrix.csv', 'audit/v36/definition-grid.csv', 'audit/v36/independent-benchmark.csv',
    'audit/v36/rubric-evidence.md', 'audit/v36/reproduce.sh',
    'audit/v36/p0-2-as-published.json', 'audit/v36/p0-2-definition-grid-detail.json', 'audit/v36/p0-2-benchmarks.json',
    'audit/v36/p0-2-attribution.json', 'audit/v36/p0-2-ablation.csv', 'audit/v36/p0-2-us-revised-insample-aux.csv',
    'audit/v36/p0-2-report.md',
  ];
}

function gitHead() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch { return null; }
}

export function buildManifest({ commit = null, builtAt = null } = {}) {
  const head = commit ?? gitHead();
  const inputSet = new Set(inputFiles());
  const prot = new Set(protectedFiles());
  const files = [];
  const seen = new Set();
  const add = (rel, role) => {
    if (seen.has(rel)) return;
    seen.add(rel);
    const abs = path.join(ROOT, rel);
    const buf = fs.readFileSync(abs);
    files.push({ path: rel, role, sha256: crypto.createHash('sha256').update(buf).digest('hex'), bytes: buf.length });
  };
  for (const f of [...inputSet].sort()) add(f, prot.has(f) ? 'input+protected' : (f.startsWith('tools/') || f.startsWith('engine/') ? 'script' : f.startsWith('tests/') ? 'test' : f.startsWith('audit/v36/alfred-raw/') || f === 'audit/v36/alfred-fetch-log.json' ? 'raw-evidence' : 'input'));
  for (const f of protectedFiles().sort()) if (!seen.has(f)) add(f, 'protected');
  for (const f of outputFiles().sort()) add(f, 'output');
  const briefAbsent = PROTECTED_BRIEF.filter((p) => !fs.existsSync(path.join(ROOT, p)));
  const manifest = {
    schema: 'audit-v36-manifest/v1',
    version: '1.0.0',
    bundle: 'audit/v36',
    commitHash: head,
    commitNote: 'commitHash = 이 감사 번들을 만든 코드의 커밋(구현 커밋). manifest.json 자신은 그 다음 커밋에서 추가된다 — 자기 해시는 manifest 에 넣지 않는다.',
    generatedAt: builtAt ?? new Date().toISOString(),
    gitWorkingTreeNote: 'manifest 생성 시점 작업트리의 감사 산출물 외 변경 없음(보호 파일은 protected 역할 SHA-256 으로 고정).',
    files,
    protectedBriefMapping: {
      briefNames: PROTECTED_BRIEF,
      absentInRepo: briefAbsent,
      actualFiles: ['data/r36-shadow-log.json', 'data/r39-kr-c1-shadow-log.json'],
      note: '브리프의 data/shadow-ledger-36r.json·shadow-ledger-39r.json 은 저장소에 그 이름으로 없다. 실제 36R·39R 동결 원장 파일(data/r36-shadow-log.json·data/r39-kr-c1-shadow-log.json)을 보호 대상으로 해시 고정했다.',
    },
    verify: {
      inputsCommand: 'node tools/v36_bundle.mjs --verify-inputs',
      outputsCommand: 'node tools/v36_bundle.mjs --verify-outputs',
      fullCommand: 'bash audit/v36/reproduce.sh',
    },
  };
  return manifest;
}

function verifyRoles(manifest, roles) {
  let checked = 0;
  let failed = 0;
  const problems = [];
  for (const f of manifest.files) {
    if (!roles.some((r) => f.role === r || f.role.split('+').includes(r))) continue;
    const abs = path.join(ROOT, f.path);
    if (!fs.existsSync(abs)) { failed += 1; problems.push({ path: f.path, error: 'missing' }); continue; }
    const sha = sha256File(abs);
    checked += 1;
    if (sha !== f.sha256) { failed += 1; problems.push({ path: f.path, expected: f.sha256, actual: sha }); }
  }
  return { checked, failed, problems };
}

export function verifyInputs() {
  const m = JSON.parse(fs.readFileSync(OUT_MANIFEST, 'utf8'));
  return { kind: 'inputs', ...verifyRoles(m, ['input', 'script', 'test', 'raw-evidence', 'protected']) };
}
export function verifyOutputs() {
  const m = JSON.parse(fs.readFileSync(OUT_MANIFEST, 'utf8'));
  return { kind: 'outputs', ...verifyRoles(m, ['output']) };
}

/* ------------------------------------------------------------------ *
 * CLI
 * ------------------------------------------------------------------ */

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const opt = (n) => { const h = argv.find((a) => a.startsWith(`${n}=`)); return h ? h.slice(n.length + 1) : null; };
  if (argv.includes('--tables')) {
    const t = writeTables();
    console.log(`v36 bundle tables: coverage ${t.coverageRows}행 · definition-grid ${t.definitionGridRows}행 · independent-benchmark ${t.benchmarkRows}행 · rubric ${t.rubricLines}줄`);
  }
  if (argv.includes('--manifest')) {
    const existing = fs.existsSync(OUT_MANIFEST) ? JSON.parse(fs.readFileSync(OUT_MANIFEST, 'utf8')) : null;
    const commit = opt('--commit') ?? existing?.commitHash ?? null;
    const builtAt = opt('--built-at') ?? null;
    const m = buildManifest({ commit, builtAt });
    fs.writeFileSync(OUT_MANIFEST, `${JSON.stringify(m, null, 1)}\n`);
    console.log(`manifest.json: commit ${m.commitHash?.slice(0, 12)} · files ${m.files.length} (output ${m.files.filter((f) => f.role === 'output').length}) · generatedAt ${m.generatedAt}`);
  }
  if (argv.includes('--verify-inputs') || argv.includes('--verify')) {
    const r = verifyInputs();
    console.log(`verify-inputs: ${r.failed === 0 ? 'PASS' : 'FAIL'} (${r.checked} files checked, ${r.failed} failed)`);
    if (r.failed) { console.error(JSON.stringify(r.problems.slice(0, 10), null, 1)); process.exitCode = 1; }
  }
  if (argv.includes('--verify-outputs') || argv.includes('--verify')) {
    const r = verifyOutputs();
    console.log(`verify-outputs: ${r.failed === 0 ? 'PASS' : 'FAIL'} (${r.checked} files checked, ${r.failed} failed)`);
    if (r.failed) { console.error(JSON.stringify(r.problems.slice(0, 10), null, 1)); process.exitCode = 1; }
  }
}
