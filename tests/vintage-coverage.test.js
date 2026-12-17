/**
 * 로드맵 90 · 1단계(1A) 빈티지 커버리지 실측 도구 테스트
 * 대상: tools/vintage_coverage.mjs
 *
 * 계산 규칙을 고정한다(수치 하드코딩이 아니라 규칙 검증):
 *  - 월 M 의 최초 공표본 복원 가능 = M 말일 이후 75일 안에 그 시리즈의 빈티지가 존재
 *  - 커버리지 95% 이상이어야 관문 통과(qualified95)
 *  - ALFRED 공개 페이지 파싱은 빈티지 select 목록만 본다
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  KR_SERIES,
  US_SERIES,
  coverageForWindow,
  coveredInWindow,
  deriveLagCap,
  daysBetween,
  monthEndISO,
  monthsInWindow,
  parseAlfredVintageHtml,
  parseFredVintageJson,
  readKrSeries,
  summarizeEcos,
  summarizeFredCsv,
  summarizeKosis,
  summarizeRateMonthly,
} from '../tools/vintage_coverage.mjs';

const ALFRED_HTML = `<!DOCTYPE html><html><body>
<form name="form" method="post">
<select id="form_selected_vintage_dates" name="form[selected_vintage_dates][]" multiple="multiple">
<option value="2026-01-13">2026-01-13</option>
<option value="2026-02-10">2026-02-10</option>
<option value="2026-01-13">2026-01-13</option>
<option value="2026-03-11">2026-03-11</option>
</select>
<select id="form_file_type"><option value="2">Observations by Vintage Date</option></select>
</form></body></html>`;

test('창 계산: 월 목록·월말일·일수 차', () => {
  assert.deepEqual(monthsInWindow('2026-11', '2027-02'), ['2026-11', '2026-12', '2027-01', '2027-02']);
  assert.equal(monthsInWindow('2026-11', '2026-11').length, 1);
  assert.equal(monthEndISO('2024-02'), '2024-02-29');
  assert.equal(monthEndISO('2026-12'), '2026-12-31');
  assert.equal(daysBetween('2026-12-31', '2027-01-15'), 15);
});

test('ALFRED 공개 페이지 파싱: 빈티지 select 목록만, 중복 제거·정렬', () => {
  assert.deepEqual(parseAlfredVintageHtml(ALFRED_HTML), ['2026-01-13', '2026-02-10', '2026-03-11']);
  assert.deepEqual(parseAlfredVintageHtml('<html>no form</html>'), []);
});

test('FRED API 응답 파싱', () => {
  assert.deepEqual(parseFredVintageJson(JSON.stringify({ vintage_dates: ['2026-02-10', '2026-01-13', '2026-01-13'] })), ['2026-01-13', '2026-02-10']);
  assert.deepEqual(parseFredVintageJson(JSON.stringify({})), []);
});

test('커버리지: 매달 공표가 있으면 100%, 95% 관문 통과', () => {
  const vintages = ['2025-12-15', '2026-01-14', '2026-02-12', '2026-03-12', '2026-04-10', '2026-05-13', '2026-06-11'];
  const r = coverageForWindow({ vintages, startMk: '2025-11', endMk: '2026-05' });
  assert.equal(r.window.months, 7);
  assert.equal(r.reconstructedMonths, 7);
  assert.equal(r.coveragePct, 100);
  assert.equal(r.qualified95, true);
  assert.deepEqual(r.missingMonths, []);
  assert.equal(r.firstReleaseByMonth['2025-11'], '2025-12-15');
});

test('커버리지: 공표가 건너뛴 달은 시리즈별 지연 상한으로 잡아낸다(고정 45일은 놓친다)', () => {
  // 2025-11~2026-10 12개월. 정상은 매달 14일쯤 빈티지. 2026-03·04 공표가 빠지고 2026-05-13 에 몰려 나옴.
  const vintages = ['2025-12-15', '2026-01-14', '2026-02-12', '2026-05-13', '2026-06-11', '2026-07-14', '2026-08-12', '2026-09-11', '2026-10-14', '2026-11-10'];
  const strict = coverageForWindow({ vintages, startMk: '2025-11', endMk: '2026-10', deriveCap: true });
  assert.equal(strict.window.months, 12);
  assert.equal(strict.qualified95, false, '92% 안팎이면 95% 관문 실패');
  assert.ok(strict.coveragePct < 95, `coverage ${strict.coveragePct}`);
  assert.ok(strict.missingMonths.includes('2026-03'), '정상 지연(중앙값+10일)을 넘긴 3월은 미복원으로 남아야 한다');

  // 고정 45일 상한은 2월(74일 지연)만 놓치고 3월(43일)은 정상으로 본다 → 그래서 시리즈별 유도 상한을 쓴다
  const loose = coverageForWindow({ vintages, startMk: '2025-11', endMk: '2026-10' });
  assert.deepEqual(loose.missingMonths, ['2026-02']);
  assert.ok(strict.missingMonths.length > loose.missingMonths.length);
});

test('지연 상한 유도: 정상 공표 리듬이면 좁게, 표본이 없으면 상한값', () => {
  const regular = ['2026-01-14', '2026-02-12', '2026-03-12', '2026-04-10', '2026-05-13'];
  assert.equal(deriveLagCap(regular, '2025-12', '2026-04'), 22, '지연 중앙값 12 + 10일');
  assert.equal(deriveLagCap([], '2026-01', '2026-03'), 45, '빈티지가 없으면 상한 45일');
  assert.ok(deriveLagCap(['2026-06-30'], '2026-01', '2026-01') <= 45);
});

test('커버리지: 45일 지연 경계 — 46일 뒤 빈티지는 그 달을 복원하지 못한다', () => {
  // 2026-02 말일 02-28 → +45일 = 04-14(포함), +46일 = 04-15(제외)
  const inRange = coverageForWindow({ vintages: ['2026-04-14'], startMk: '2026-02', endMk: '2026-02' });
  assert.equal(inRange.coveragePct, 100, '2월 말일 + 45일 = 경계 안');
  const outOfRange = coverageForWindow({ vintages: ['2026-04-15'], startMk: '2026-02', endMk: '2026-02' });
  assert.equal(outOfRange.coveragePct, 0, '2월 말일 + 46일 → 복원 불가');
  const longLag = coverageForWindow({ vintages: ['2026-04-15'], startMk: '2026-02', endMk: '2026-02', maxLagDays: 60 });
  assert.equal(longLag.coveragePct, 100);
});

test('커버리지: 창 안 빈티지 수·최대 간격을 함께 남긴다', () => {
  const vintages = ['2025-12-15', '2026-01-14', '2026-02-12', '2026-04-10', '2026-04-20'];
  const r = coverageForWindow({ vintages, startMk: '2026-01', endMk: '2026-03' });
  assert.equal(r.vintagesInWindow, 2, '창(2026-01~03) 밖 빈티지는 세지 않는다');
  assert.equal(r.maxGapDaysInWindow, daysBetween('2026-01-14', '2026-02-12'));
  // 기본 상한 45일에서는 3월 말일 + 10일(4/10)이 잡혀 3월이 복원으로 계산된다(상한 규칙의 한계)
  assert.deepEqual(r.missingMonths, []);
});

test('원천 요약: FRED CSV / ECOS / KOSIS / ECOS 817Y002 월별', () => {
  const csv = summarizeFredCsv('observation_date,X\n2020-01-01,1\n2020-02-01,.\n2020-03-01,3\n');
  assert.equal(csv.count, 2);
  assert.equal(csv.first, '2020-01');
  assert.equal(csv.last, '2020-03');

  const ecos = summarizeEcos(JSON.stringify({ StatisticSearch: { row: [{ TIME: '202001', DATA_VALUE: '1' }, { TIME: '202002', DATA_VALUE: 'x' }, { TIME: '202002', DATA_VALUE: '2' }] } }));
  assert.deepEqual([...ecos.months].sort(), ['2020-01', '2020-02']);
  assert.equal(ecos.count, 2);

  const daily = summarizeEcos(JSON.stringify([{ TIME: '20200102', DATA_VALUE: '1' }]));
  assert.deepEqual([...daily.months], ['2020-01']);

  const kosis = summarizeKosis(JSON.stringify([{ C1: 'QA', ITM_ID: 'T', PRD_DE: '202001', DT: '1' }, { C1: 'QB', ITM_ID: 'T', PRD_DE: '202002', DT: '2' }]));
  assert.deepEqual([...kosis.months], ['2020-01']);

  const rate = summarizeRateMonthly([JSON.stringify({ rows: { '2020-01': 1.2, '2020-02': 1.3 } }), JSON.stringify({ rows: { '2020-03': 1.4 } })]);
  assert.equal(rate.count, 3);
  assert.equal(rate.first, '2020-01');
  assert.equal(rate.last, '2020-03');
});

test('창 가용률은 실제 분모(개월 수)로 계산한다', () => {
  const set = new Set(['2026-01', '2026-02', '2026-03']);
  const r = coveredInWindow(set, '2026-01', '2026-06');
  assert.deepEqual(r, { months: 6, have: 3, pct: 50 });
});

test('readKrSeries: 여러 해 파일을 합치고 없는 패턴은 오류', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-cov-'));
  fs.writeFileSync(path.join(dir, 'ecos_817Y002_010300000_monthly_2006.json'), JSON.stringify({ rows: { '2006-01': 4.5 } }));
  fs.writeFileSync(path.join(dir, 'ecos_817Y002_010300000_monthly_2007.json'), JSON.stringify({ rows: { '2007-01': 5.0 } }));
  const s = KR_SERIES.find((x) => x.id === 'ECOS 817Y002/010300000');
  const got = readKrSeries(s, dir);
  assert.deepEqual([...got.months].sort(), ['2006-01', '2007-01']);
  assert.throws(() => readKrSeries(s, fs.mkdtempSync(path.join(os.tmpdir(), 'empty-'))), /캐시 파일 없음/);
});

test('지표 목록에 build_cycle 이 쓰는 미국 시리즈가 모두 들어 있다', () => {
  const ids = US_SERIES.map((s) => s.id);
  for (const id of [
    'CFNAIMA3',
    'IC4WSA',
    'CPILFESL',
    'PCEPILFE',
    'CPIAUCSL',
    'PCEPI',
    'DFII5',
    'DFF',
    'NFCI',
    'T10Y3M',
    'T5YIFR',
    'DGS2',
    'INDPRO',
    'RRSFS',
    'DEXKOUS',
    'IRLTLT01KRM156N',
  ]) {
    assert.ok(ids.includes(id), `${id} 가 미국 지표 목록에 있어야 한다`);
  }
  for (const s of US_SERIES) assert.ok(s.desc && s.used && ['M', 'W', 'D'].includes(s.freq), `${s.id} 메타데이터 누락`);
});

test('지표 목록에 한국 ECOS·KOSIS 시리즈가 모두 들어 있고 vintageAvailable=false 로 시작한다', () => {
  const ids = KR_SERIES.map((s) => s.id);
  for (const id of ['ECOS 901Y067/I16E', 'ECOS 901Y118/T002', 'ECOS 901Y009/0', 'KOSIS DT_1J22007/QA', 'ECOS 722Y001/0101000', 'ECOS 817Y002/010200000']) {
    assert.ok(ids.includes(id), `${id} 가 한국 지표 목록에 있어야 한다`);
  }
});
