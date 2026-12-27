/**
 * 로드맵 90 v36 — 42R P0-3(한국 고용 15개월 최초공표값 복원 · K-Rev 괴리/Flip Rate · 대표성 매트릭스 · 동행지수 교차표) 고정 테스트
 *
 * 산출물(audit/v36/p0-3-*)·원천 데이터(data/r36-p0-3-*)과 사전 등록 규칙(docs/r36-p0-3-preregistration.md)의 정합을 검증한다.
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
  let row = []; let cell = ''; let inQ = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i += 1; } else inQ = false; } else cell += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (ch !== '\r') cell += ch;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  const header = rows[0];
  return { header, rows: rows.slice(1).filter((r) => r.some((c) => c !== '')).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? '']))) };
};

const tool = await import('../tools/v36_p0_3.mjs');
const GRADE_RE = /^\[(실측-당시값|참고-개정치|잠정치|합성-스트레스|확인불가)\]$/;
const SURVEY = [
  '2017-03', '2017-04', '2017-05', '2017-06', '2017-07', '2017-08', '2017-09', '2017-10', '2017-11', '2017-12',
  '2019-11', '2019-12', '2020-01', '2020-02', '2020-03', '2020-04', '2020-05', '2020-06', '2020-07', '2020-08',
];
const P03_TARGETS = SURVEY.filter((m) => !['2017-08', '2017-09', '2017-10', '2017-11', '2020-05'].includes(m));

test('V36P03-1 사전 등록 문서: 실측 전 커밋 · Flip Rate 상한 분리 · B-3′ 전제 조건부 목표 규칙', () => {
  const md = readText('docs/r36-p0-3-preregistration.md');
  for (const kw of ['B-3′', '관측 최대 괴리', 'Clopper-Pearson', '단측 95%', 'F1', 'F2', 'F3', 'KR-D1', '동행지수', '이중 전사', '[확인불가]']) {
    assert.ok(md.includes(kw), `사전 등록 문구 누락: ${kw}`);
  }
  /* 사전 등록 커밋이 구현 파일보다 먼저다(로컬 커밋 순서) */
  const log = execFileSync('git', ['log', '--format=%H %s'], { cwd: ROOT, encoding: 'utf8' }).split('\n');
  const pre = log.findIndex((l) => l.includes('docs(v36): 42R P0-3 사전 등록'));
  const impl = log.findIndex((l) => l.includes('feat(v36): 42R P0-3'));
  assert.ok(pre >= 0, '사전 등록 커밋이 로그에 있어야 한다');
  assert.ok(impl >= 0 && impl < pre, '구현 커밋이 사전 등록 커밋보다 뒤(로그상 위)에 있어야 한다');
});

test('V36P03-2 고용동향 원천: 신규 15개월 최초공표값 · 공표일·URL·SHA-256 · 이중 전사 일치 · v35 5개월 일치', () => {
  const src = readJson('data/r36-p0-3-kr-employment-sources.json');
  assert.equal(src.schema, 'r36-p0-3-kr-employment-sources/v1');
  assert.deepEqual(src.surveyMonths, SURVEY);
  assert.equal(Object.keys(src.employment).length, 20);
  assert.equal(P03_TARGETS.length, 15);
  for (const m of SURVEY) {
    const r = src.employment[m];
    const s = src.sources[r.sourceId];
    assert.ok(s, `${m} 원천 ${r.sourceId}`);
    assert.match(s.url, /^https:\/\/mods\.go\.kr\/boardDownload\.es\?bid=210&list_no=\d+&seq=\d+$/);
    assert.match(s.sha256, /^[0-9a-f]{64}$/, `${m} sha256`);
    assert.match(r.published, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(s.bytes > 100000 && s.pages > 30, `${m} 파일 크기·쪽수`);
    assert.equal(r.restored, true, `${m} 복원`);
    assert.ok(Number.isInteger(r.saThousand) && r.saThousand > 20000, `${m} saThousand`);
    assert.ok(Number.isInteger(r.rawThousand) && r.rawThousand > 20000, `${m} rawThousand`);
    assert.equal(r.doubleTranscription.agree, true, `${m} 이중 전사 일치`);
    assert.equal(r.doubleTranscription.pymupdf.sa, r.saThousand);
    assert.equal(r.doubleTranscription.pymupdf.raw, r.rawThousand);
    assert.equal(r.doubleTranscription.pypdf.sa, r.saThousand);
    assert.equal(r.doubleTranscription.pypdf.raw, r.rawThousand);
    assert.notEqual(r.saThousand, r.rawThousand, `${m} 계절조정·원계열 분리`);
    if (P03_TARGETS.includes(m)) {
      assert.equal(r.provenance, 'p0-3', `${m} 신규`);
    } else {
      assert.equal(r.provenance, 'v35');
      assert.equal(r.v35Consistency.sha256Match, true);
      assert.equal(r.v35Consistency.saThousandMatch, true);
      assert.equal(r.v35Consistency.rawThousandMatch, true);
      assert.equal(r.v35Consistency.publishedMatch, true);
    }
    if (r.summaryCrossCheck.readable) assert.equal(r.summaryCrossCheck.agree, true, `${m} 요약 대조`);
  }
  /* 신규 15개월 모두 v35 가 못 구했던 달이며, v35 원천 파일은 수정되지 않았다(고용 5개월만) */
  const v35 = readJson('data/roadmap-90-kr-vintage-sources.json');
  assert.equal(Object.keys(v35.employment).length, 5);
  for (const m of P03_TARGETS) assert.equal(v35.employment[m], undefined, `${m} 는 v35 미복원이어야 한다`);
  /* 다음 달 판 유지 확인: 18 유지 · 2 변경(2017-12, 2019-12) */
  const changed = Object.values(src.employment).filter((r) => r.nextReleaseCheck.available && r.nextReleaseCheck.status === 'CHANGED').map((r) => r.observationMonth).sort();
  assert.deepEqual(changed, ['2017-12', '2019-12']);
  assert.equal(Object.values(src.employment).filter((r) => r.nextReleaseCheck.available).length, 20);
  /* 그림 도표 원계열 눈 대조 6건 */
  const visual = Object.values(src.employment).filter((r) => r.summaryCrossCheck.visualRawCheck);
  assert.equal(visual.length, 6);
  assert.ok(visual.every((r) => r.summaryCrossCheck.visualRawCheck.agreeWithRawThousand === true));
});

test('V36P03-3 복원 산출 JSON: 15/15 신규 · 20/20 합계 · 이중 전사 20/20 · 미복원 0', () => {
  const r = readJson('audit/v36/p0-3-kr-employment-restoration.json');
  assert.equal(r.schema, 'audit-v36-p0-3-kr-employment-restoration/v1');
  assert.equal(r.deterministic, true);
  assert.equal(r.preregistration, 'docs/r36-p0-3-preregistration.md');
  assert.equal(r.sourceFileSha256, sha(r.sourceFile));
  assert.equal(r.coverage.p03NewTargets.numerator, 15);
  assert.equal(r.coverage.p03NewTargets.denominator, 15);
  assert.equal(r.coverage.allSurveyMonths.numerator, 20);
  assert.equal(r.coverage.allSurveyMonths.denominator, 20);
  assert.equal(r.coverage.unverifiedNew.numerator, 0);
  assert.equal(r.dualTranscription.agreement.numerator, 20);
  assert.equal(r.dualTranscription.agreement.denominator, 20);
  assert.equal(r.summaryCrossCheck.readable, 14);
  assert.equal(r.summaryCrossCheck.agree, 14);
  assert.equal(r.summaryCrossCheck.visualRawChecked, 6);
  assert.equal(r.summaryCrossCheck.visualRawAgree, 6);
  assert.equal(r.nextReleaseCheck.available, 20);
  assert.equal(r.nextReleaseCheck.noChange, 18);
  assert.equal(r.nextReleaseCheck.changed, 2);
  assert.equal(r.v35Consistency.ok, true);
  assert.equal(r.months.length, 20);
  /* 복원값이 K-Rev 값 복사가 아님 — KR-B2 최초공표값이 현행 K-Rev 와 같은 달 0개 */
  const krRev = readJson('data/macro-kr3-series/901Y027_I61BA_I28B_201301_202612.json').values;
  for (const m of SURVEY) assert.notEqual(r.months.find((x) => x.observationMonth === m).saThousand, krRev[m], `${m} K-Rev 복사 아님`);
});

test('V36P03-4 Flip Rate: 정의 고정(F1/F2/F3·합동) · ① 관측치와 ② CP 단측 95% 상한 분리 · 최대 괴리', () => {
  const f = readJson('audit/v36/p0-3-kr-discrepancy-fliprate.json');
  assert.equal(f.schema, 'audit-v36-p0-3-kr-discrepancy-fliprate/v1');
  assert.equal(f.pairs.length, 18);
  assert.equal(f.level3mMonths.length, 14);
  assert.equal(f.grade_label, '[참고-개정치]');
  for (const sid of ['KR-B2', 'KR-B1p', 'KR-B1b']) {
    const s = f.series[sid];
    for (const key of ['F1', 'F2']) {
      const b = s.flip[key];
      assert.equal(b.denominator, key === 'F1' ? 18 : 14, `${sid} ${key}`);
      assert.ok(Number.isInteger(b.numerator));
      assert.ok(Math.abs(b.observedPct - (b.numerator / b.denominator) * 100) < 1e-3);
      assert.ok(b.ci95.lowPct <= b.observedPct + 1e-9 && b.observedPct <= b.ci95.highPct + 1e-9, `${sid} ${key} CI`);
      /* 단측 95% 상한(α=0.05) = 양측 90% 상한 → 양측 95% CI 상한보다 작거나 같다 */
      assert.ok(b.cpUpper95OneSided.valuePct >= b.observedPct - 1e-6 && b.cpUpper95OneSided.valuePct <= b.ci95.highPct + 1e-6, `${sid} ${key} 단측 95% 상한 범위`);
      assert.ok(b.observedMaxAbsDelta.valuePp != null && b.observedMaxAbsDelta.month, `${sid} ${key} 관측 최대 괴리`);
      /* 하나의 합쳐진 '상한' 필드를 만들지 않는다 */
      assert.equal(Object.keys(b).some((k) => /upperBound|flipUpper|rateUpper/i.test(k)), false, `${sid} ${key} 합쳐진 상한 필드 없음`);
    }
  }
  /* 관측치 고정 (prereg 정의대로) */
  assert.equal(f.series['KR-B2'].flip.F1.numerator, 5);
  assert.equal(f.series['KR-B2'].flip.F2.numerator, 1);
  assert.equal(f.series['KR-B1p'].flip.F1.numerator, 6);
  assert.equal(f.series['KR-B1p'].flip.F2.numerator, 6);
  assert.equal(f.series['KR-B1b'].flip.F1.numerator, 2);
  assert.equal(f.series['KR-B1b'].flip.F2.numerator, 5);
  assert.equal(f.pooled.F1.numerator, 13);
  assert.equal(f.pooled.F1.denominator, 54);
  assert.equal(f.pooled.F2.numerator, 12);
  assert.equal(f.pooled.F2.denominator, 42);
  assert.equal(f.krD1.F3.numerator, 3);
  assert.equal(f.krD1.F3.denominator, 14);
  /* KR-B2 수준 괴리 */
  const lvl = f.series['KR-B2'].discrepancy.level;
  assert.equal(lvl.n, 20);
  assert.equal(lvl.observedMaxAbsDelta.value, 253);
  assert.equal(lvl.observedMaxAbsDelta.month, '2017-05');
  assert.ok(lvl.meanAbsDelta > 0 && lvl.medianAbsDelta > 0);
  /* KR-B1p·KR-B1b 는 기준연도 상이 → 수준 비교 불가 */
  assert.equal(f.series['KR-B1p'].discrepancy.level.status, 'NOT_COMPARABLE_BASE_YEAR');
  assert.equal(f.series['KR-B1b'].discrepancy.level.status, 'NOT_COMPARABLE_BASE_YEAR');
  /* 신규 개월이 Flip·괴리에 실제로 들어갔다 — K-Rev vs PV 비교 20개월 */
  assert.equal(lvl.rows.length, 20);
  assert.equal(lvl.rows.filter((r) => r.partialVintage != null).length, 20);
});

test('V36P03-5 한국 대표성 매트릭스 CSV: 열 고정 · 14행 · 생산·내수·고용·수출 커버리지 · 라벨', () => {
  const { header, rows } = parseCsv(readText('audit/v36/p0-3-kr-representativeness-matrix.csv'));
  assert.deepEqual(header, tool.MATRIX_COLUMNS);
  assert.equal(rows.length, 14);
  for (const area of ['생산', '내수', '고용', '수출']) assert.ok(rows.some((r) => r.area === area), `영역 ${area}`);
  for (const r of rows) {
    assert.match(r.grade_label, GRADE_RE, r.indicator_id);
    if (r.coverage_pct !== '') {
      assert.notEqual(r.coverage_numerator, '', r.indicator_id);
      assert.equal(r.coverage_denominator, '120', r.indicator_id);
      assert.ok(Number(r.ci95_low_pct) <= Number(r.coverage_pct) + 1e-9 && Number(r.coverage_pct) <= Number(r.ci95_high_pct) + 1e-9, r.indicator_id);
      assert.equal(Number(r.missing_n), 120 - Number(r.coverage_numerator), r.indicator_id);
    } else {
      assert.equal(r.grade_label, '[확인불가]', r.indicator_id);
      assert.equal(r.missing_n, '120');
    }
    assert.ok(r.official_classification && r.publication_lag && r.revision_vintage_availability, r.indicator_id);
  }
  const b2 = rows.find((r) => r.indicator_id === 'KR-B2');
  assert.equal(b2.first_print_restored_numerator, '20');
  assert.equal(b2.first_print_restored_denominator, '20');
  assert.equal(b2.coverage_numerator, '120');
  assert.ok(b2.official_classification.includes('후행'));
  const b1p = rows.find((r) => r.indicator_id === 'KR-B1p');
  assert.ok(b1p.official_classification.includes('동행'));
  assert.ok(rows.some((r) => r.indicator_id === 'KR-COINCIDENT' && r.area === '동행기준'));
  assert.ok(rows.filter((r) => r.grade_label === '[확인불가]').map((r) => r.indicator_id).sort().join(',') === 'KR-CBSI,KR-GDP');
});

test('V36P03-6 경기동행지수(순환변동치) 교차표: 13행 · 동방향 일치율 CI · r·k* · 전환점 대조', () => {
  const { header, rows } = parseCsv(readText('audit/v36/p0-3-kr-coincident-crosswalk.csv'));
  assert.deepEqual(header, tool.CROSSWALK_COLUMNS);
  assert.equal(rows.length, 13);
  for (const r of rows) {
    assert.equal(r.n_months, '119', r.indicator_id);
    assert.equal(r.direction_agree_denominator, '119', r.indicator_id);
    assert.ok(Number(r.ci95_low_pct) <= Number(r.direction_agree_pct) + 1e-9 && Number(r.direction_agree_pct) <= Number(r.ci95_high_pct) + 1e-9, r.indicator_id);
    assert.match(r.grade_label, GRADE_RE);
    assert.ok(r.pearson_r !== '' && r.lead_lag_best_k_months !== '', r.indicator_id);
  }
  const base = rows.find((r) => r.indicator_id === 'KR-COINCIDENT');
  assert.equal(base.pearson_r, '1');
  assert.equal(base.direction_agree_numerator, '119');
  assert.ok(rows.some((r) => r.indicator_id === 'KR-D1'));
  /* KR-B2 level3m 상관·일치 */
  const b2 = rows.find((r) => r.indicator_id === 'KR-B2');
  assert.equal(b2.pearson_r, '0.6457');
  assert.equal(b2.lead_lag_best_k_months, '0');
  /* JSON 상세: 기준축 442개월 · 전환점 대조 2건 */
  const cj = readJson('audit/v36/p0-3-kr-coincident-crosswalk.json');
  assert.equal(cj.referenceAxis.seriesId, 'ECOS 901Y067/I16D');
  assert.equal(cj.referenceAxis.first, '1990-01');
  assert.equal(cj.referenceAxis.last, '2026-10');
  const coinc = readJson('data/r36-p0-3-kr-coincident-index.json');
  assert.equal(coinc.rowCount, 442);
  assert.equal(cj.turningPointCompare.officialVsNearest.length, 2);
  const tp = cj.turningPointCompare.officialVsNearest;
  assert.equal(tp[0].officialMonth, '2017-09');
  assert.equal(tp[0].coincidentNearest.diffMonths, 2);
  assert.equal(tp[1].officialMonth, '2020-05');
  assert.equal(tp[1].coincidentNearest.diffMonths, 0);
  assert.equal(cj.details.length, 13);
  for (const d of cj.details) assert.equal(d.lagCurve.length, 13);
});

test('V36P03-7 감사 번들 통합: coverage P0-3 행 · rubric P0-3 절 · manifest 입력/출력 · reproduce.sh', () => {
  const cov = parseCsv(readText('audit/v36/coverage-matrix.csv')).rows;
  const p03 = cov.filter((r) => r.item_id.startsWith('P03-'));
  assert.ok(p03.length >= 50, `P03 coverage rows ${p03.length}`);
  assert.equal(cov.find((r) => r.item_id === 'P03-KR-EMP-RESTORED-NEW').numerator, '15');
  assert.equal(cov.find((r) => r.item_id === 'P03-KR-EMP-RESTORED-ALL').numerator, '20');
  assert.equal(cov.find((r) => r.item_id === 'P03-KR-EMP-DUAL-TRANSCRIPTION').numerator, '20');
  assert.equal(cov.find((r) => r.item_id === 'P03-KR-FLIP-KR-B2-F2-OBSERVED').numerator, '1');
  assert.equal(cov.find((r) => r.item_id === 'P03-KR-FLIP-KR-B2-F2-OBSERVED').denominator, '14');
  const up = cov.find((r) => r.item_id === 'P03-KR-FLIP-KR-B2-F2-CP-UPPER95');
  assert.ok(up && up.metric === 'flip_rate_cp_upper95_one_sided' && up.point_pct === '');
  assert.ok(up.note.includes('29.673'));
  for (const r of p03) {
    if (r.point_pct !== '') {
      assert.ok(Number(r.ci95_low_pct) <= Number(r.point_pct) + 1e-9 && Number(r.point_pct) <= Number(r.ci95_high_pct) + 1e-9, r.item_id);
    }
  }
  const md = readText('audit/v36/rubric-evidence.md');
  assert.ok(md.includes('## 4. P0-3 증거'));
  assert.ok(md.includes('고용동향 15개월 최초공표값 복원'));
  assert.ok(md.includes('관측 Flip Rate'));
  assert.ok(md.includes('경기동행지수(순환변동치) 교차표'));
  const m = readJson('audit/v36/manifest.json');
  const outs = m.files.filter((f) => f.role === 'output').map((f) => f.path);
  for (const rel of [
    'audit/v36/p0-3-kr-employment-restoration.json', 'audit/v36/p0-3-kr-discrepancy-fliprate.json',
    'audit/v36/p0-3-kr-representativeness-matrix.csv', 'audit/v36/p0-3-kr-coincident-crosswalk.csv',
    'audit/v36/p0-3-kr-coincident-crosswalk.json', 'audit/v36/p0-3-report.md',
  ]) assert.ok(outs.includes(rel), `manifest output 누락 ${rel}`);
  const ins = m.files.map((f) => f.path);
  for (const rel of [
    'data/r36-p0-3-kr-employment-sources.json', 'data/r36-p0-3-kr-coincident-index.json',
    'tools/v36_p0_3.mjs', 'tests/roadmap90-v36-p0-3.test.js', 'docs/r36-p0-3-preregistration.md',
  ]) assert.ok(ins.includes(rel), `manifest input 누락 ${rel}`);
  assert.match(readText('audit/v36/reproduce.sh'), /tools\/v36_p0_3\.mjs/);
  assert.ok(fs.statSync(path.join(AUDIT, 'reproduce.sh')).mode & 0o111);
});

test('V36P03-8 결정성: 두 번 실행해도 같은 바이트 · 시각·난수 없음', () => {
  const rels = [
    'audit/v36/p0-3-kr-employment-restoration.json', 'audit/v36/p0-3-kr-discrepancy-fliprate.json',
    'audit/v36/p0-3-kr-representativeness-matrix.csv', 'audit/v36/p0-3-kr-coincident-crosswalk.csv',
    'audit/v36/p0-3-kr-coincident-crosswalk.json', 'audit/v36/p0-3-report.md',
  ];
  const before = rels.map(sha);
  execFileSync(process.execPath, ['tools/v36_p0_3.mjs'], { cwd: ROOT, stdio: 'pipe' });
  assert.deepEqual(rels.map(sha), before, '재실행 후 체크섬 동일');
  const a = tool.run({ write: false });
  const b = tool.run({ write: false });
  assert.deepEqual(a.flip, b.flip);
  assert.deepEqual(a.rest, b.rest);
  for (const rel of rels) {
    const t = readText(rel);
    assert.equal(/generatedAt|Date\.now|Math\.random/.test(t), false, `${rel} 결정적`);
    assert.equal(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(t), false, `${rel} 실행 시각 없음`);
  }
});

test('V36P03-9 보호 파일 무변경(diff 0) — 사전 등록 커밋 기준', () => {
  /* 동결 보호 파일(원장·계약·달력·app 코드)은 사전 등록 커밋(63c7305) 대비 diff 0 그대로.
   * 매일 자동 수집(update-data.yml)으로 정상 갱신되는 파일(data/backtest.json·cycle.json·app/backtest-data.js·
   * cycle-data.js·fixtures.js)은 기준선 커밋과 달라졌더라도 최신 생성(builtAt >= 기준 커밋 시각) + 구조 무결성이면 통과한다. */
  const BASE = '63c7305';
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
  /* P0-3 가 기존 v35 원천·산출을 수정하지 않았다 */
  const out2 = execFileSync('git', ['diff', '63c7305', '--name-only', '--',
    'data/roadmap-90-kr-vintage-sources.json', 'data/roadmap-90-kr-vintage-probe.json'], { cwd: ROOT, encoding: 'utf8' }).trim();
  assert.equal(out2, '', `v35 한국 원천 diff: ${out2}`);
});
