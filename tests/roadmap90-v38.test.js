/**
 * v38 고정 테스트 — 한국 경기 전환점 as-published(당시 발표자료) 재검증
 *
 * 사전 등록: docs/r38-kr-vintage-preregistration.md (커밋 f1a82c9 — 평가 전)
 * 산출물: data/r38-kr-vintage-inputs.json · audit/v38/kr-vintage-*.csv/.json · docs/r38-kr-vintage-report.md
 * 재생 스크립트: tools/v38_kr_vintage_recheck.mjs (tools/v37_two_tables.mjs 는 보존)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { checkRefreshable } from './data-refresh-guard.mjs';
import { LEDGER_FILES, assertLedgerAppendOnly } from './ledger-append-only.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const sha = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');
const clone = (o) => JSON.parse(JSON.stringify(o));

const tool = await import('../tools/v38_kr_vintage_recheck.mjs');

/* 매일 자동 수집(update-data.yml)으로 정상 갱신되는 라이브 파일 — 기준선 스냅숏 해시 그대로이거나,
 * 기준선 시각 이후 새로 만든 파일(meta.builtAt >= baseline) + 구조 무결성이면 통과한다(2026-12-18 run 50255870432 대응).
 * 기준선 시각 = v36 감사 manifest 생성 시각(두 파일의 고정 해시가 기록된 시점). */
const REFRESHABLE_BASELINE = {
  'data/backtest.json': '74b38c107ea96221bc9e9ebcd59bf710601fe91a3198777e038f1d131bbb5643',
  'data/cycle.json': 'b6c5d2cb0468ce0cad0dbaf6f87724e5e9e74c6206259597511497f1cbc61667',
};
const REFRESHABLE_BASELINE_AT = '2026-12-18T06:54:25.436Z';

const PROTECTED_BASELINE = {
  'data/data-contract-1b.json': '864fd40441306755ec681eebc337e42112dd7fcf932605704a17d87d3eb7bc50',
  'data/market-calendars.json': 'dbc74c46053ce1de97803110657d6bd953d94ba839b60891e99ae7a411f6c97e',
  /* 2026-12-27 v48 — 앱 코드 변경(하이브리드 매도 규칙 hybrid-sell-v1) 반영. 원장 2개는 아래 append-only 검사로 잠근다(P0-A2). */
  'app/index.html': '89dfad3a120eb77ea411ea208d351fd4c916b8d8a2ba1266f4841798502648ca',
  'app/app.js': '57bac8164763615a64e267b1db92f4d9cf25cd401df314374a898705bf0b29c0',
  'tools/v37_two_tables.mjs': '64c81565d4636b1badc2c4033a231cd3a762cf0b9cb1ef25dba039ffb428ce0b',
  'audit/v37/kr-d1-vs-coincident.json': 'db7e20c897c13e4fc333d6c600b017668bec836107d5cd9f847f2f7d4b758540',
  'audit/v36/p0-3-kr-representativeness-matrix.csv': '7b02301a4553844a2f08812d4e8e62e6592754466722e4777a729f4faab47039',
};

test('V38-1 사전 등록 문서가 평가 전 커밋으로 존재한다 (KR-D2 중단·과거 진단·보호 대상 명시)', () => {
  const md = readText('docs/r38-kr-vintage-preregistration.md');
  for (const kw of [
    'KR-D2', '중단', '과거 진단', '독립 검증', '아니다', '최신 개정치 금지', 'as-published',
    '2017-09', '2020-05', '±3개월', 'rollingZ', 'window=120, min=60, clip=3', 'HISTORY_LT_60', 'INPUT_MISSING_M3',
    '확인은 됐으나 미탐', 'BASE_YEAR_MIXED', '[잠정치]', 'SHA-256', '발표 시각',
    'tools/v37_two_tables.mjs', 'tools/v38_kr_vintage_recheck.mjs', 'tests/roadmap90-v38.test.js',
  ]) assert.ok(md.includes(kw), `사전 등록 문구 누락: ${kw}`);
  const log = execFileSync('git', ['log', '--format=%H %s'], { cwd: ROOT, encoding: 'utf8' }).split('\n');
  const pre = log.findIndex((l) => l.includes('docs(v38): 한국 경기 전환점 당시 발표자료 재검증 사전 등록'));
  assert.ok(pre >= 0, '사전 등록 커밋이 git 로그에 있어야 한다');
  const impl = log.findIndex((l) => l.includes('feat(v38):'));
  if (impl >= 0) assert.ok(impl < pre, '구현 커밋(feat(v38))은 사전 등록 커밋보다 뒤(로그상 위)여야 한다');
});

test('V38-2 as-published 입력 데이터: 이중 전사 일치·출처/해시/발표시각/기준연도 완비, 최신 개정치 없음', () => {
  const data = readJson('data/r38-kr-vintage-inputs.json');
  assert.equal(data.schema, 'r38-kr-vintage-inputs/v1');
  assert.equal(data.preregistration, 'docs/r38-kr-vintage-preregistration.md');
  const sa = data.editions.filter((e) => e.kind === 'sa');
  const emp = data.editions.filter((e) => e.kind === 'emp');
  assert.equal(sa.length, 53);
  assert.equal(emp.length, 29);
  assert.equal(new Set(sa.map((e) => e.surveyMonth)).size, sa.length, 'sa 조사월 중복 없음');
  assert.equal(new Set(emp.map((e) => e.surveyMonth)).size, emp.length, 'emp 조사월 중복 없음');
  for (const e of data.editions) {
    assert.match(e.sha256, /^[0-9a-f]{64}$/, `${e.kind} ${e.surveyMonth} sha256`);
    assert.ok(e.url && /^https:\/\/mods\.go\.kr\/boardDownload\.es\?bid=(216|210)&/.test(e.url), `${e.kind} ${e.surveyMonth} url`);
    assert.match(e.published, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(e.pressTimeBasis === 'cover' || e.pressTimeBasis === 'board_date_only');
    if (e.pressTimeBasis === 'cover') assert.match(e.pressTime, /^\d{4}-\d{2}-\d{2} 08:00$/);
    assert.ok(e.pages > 0);
    for (const [k, t] of Object.entries(e.tables)) {
      assert.equal(t.dualAgree, true, `${e.kind} ${e.surveyMonth} ${k} dualAgree`);
      assert.deepEqual(t.disagree ?? [], [], `${e.kind} ${e.surveyMonth} ${k} disagree`);
      assert.ok(t.n > 0 && t.fitzPage > 0);
      const vals = Object.values(t.months);
      assert.ok(vals.length === t.n, `${e.kind} ${e.surveyMonth} ${k} n`);
      for (const v of vals) assert.ok(Number.isFinite(v), `${e.kind} ${e.surveyMonth} ${k} value finite`);
    }
    if (e.kind === 'sa') {
      assert.ok([2005, 2010, 2015].includes(e.baseYearCycle));
      assert.ok([2005, 2010, 2015].includes(e.baseYearGong));
      assert.ok([2005, 2010, 2015].includes(e.baseYearRetail));
      if (e.surveyMonth >= '2017-03') {
        assert.ok(e.tables.cycle.months[e.surveyMonth] != null, `cycle last month ${e.surveyMonth}`);
        assert.ok(e.tables.gong.months[e.surveyMonth] != null, `gong last month ${e.surveyMonth}`);
        assert.ok(e.tables.retail.months[e.surveyMonth] != null, `retail last month ${e.surveyMonth}`);
      }
    } else if (e.surveyMonth >= '2017-03') {
      assert.ok(e.tables.emp.months[e.surveyMonth] != null, `emp last month ${e.surveyMonth}`);
    }
  }
  // 최신 ECOS 개정치(K-Rev)를 input 자리에 섞지 않는다 — K-Rev 표기/출처 없음
  for (const e of data.editions) assert.match(e.url, /^https:\/\/mods\.go\.kr\//, '모든 입력은 보도자료 PDF 원문(mods.go.kr)에서만');
  assert.ok(!JSON.stringify(data).toLowerCase().includes('"ecos'));
  assert.equal(data.counts.sa + data.counts.emp, data.editions.length);
});

test('V38-3 고정 창·컷오프: D=M+1, 2017-06..12 / 2020-02..08, 컷오프는 두 발표일 중 늦은 날', () => {
  assert.deepEqual(tool.WINDOW_DEFS.map((w) => [w.id, w.label, w.labelType, w.labelDir, w.anchor, w.evalMonths.length, w.postChecks.join('|')]), [
    ['peak-2017', '2017-09', 'peak', 'down', '2017-05', 7, '2018-01|2018-02'],
    ['trough-2020', '2020-05', 'trough', 'up', '2020-01', 7, '2020-09|2020-10'],
  ]);
  const data = tool.buildData(readJson('data/r38-kr-vintage-inputs.json'));
  const c1 = tool.cutoffFor('2017-06', data);
  assert.equal(c1.observationMonth, '2017-05');
  assert.equal(c1.cutoffDate, '2017-06-30');
  const c2 = tool.cutoffFor('2020-02', data);
  assert.equal(c2.observationMonth, '2020-01');
  assert.equal(c2.cutoffDate, '2020-02-28');
  const c3 = tool.cutoffFor('2017-05', data);
  assert.equal(c3.cutoffDate, '2017-05-31');
  const c4 = tool.cutoffFor('2020-01', data);
  assert.equal(c4.observationMonth, '2019-12');
  assert.equal(c4.cutoffDate, '2020-01-31');
});

test('V38-4 회귀① 컷오프 이후 발표·개정 판/값을 추가해도 당시 선택 값·판정은 불변', () => {
  const input = readJson('data/r38-kr-vintage-inputs.json');
  const data = tool.buildData(input);
  const D = '2017-06';
  const cut = tool.cutoffFor(D, data);
  assert.equal(cut.cutoffDate, '2017-06-30');
  const pick = (d) => {
    const out = {};
    for (const sp of [
      ['sa', 'cycle', cut.saEdition.surveyMonth, null],
      ['sa', 'gong', null, null],
      ['sa', 'retail', null, null],
      ['emp', 'emp', null, null],
    ]) {
      for (const t of ['2017-05', '2017-02']) {
        const base = sp[0] === 'sa' ? data.saBySurvey.get(cut.observationMonth)[`baseYear${sp[1][0].toUpperCase()}${sp[1].slice(1)}`] : null;
        out[`${sp[1]}:${t}`] = tool.selectValue({ kind: sp[0], table: sp[1], targetMonth: t, cutoffDate: cut.cutoffDate, requiredBase: base ?? null, data: d });
      }
    }
    out.b1p = tool.computeBlockAt({ D, kind: 'sa', table: 'gong', transform: 'level3m', data: d });
    out.cz = tool.computeBlockAt({ D, kind: 'sa', table: 'cycle', transform: 'level', data: d });
    out.kr = tool.computeBlockAt({ D, kind: 'emp', table: 'emp', transform: 'level3m', data: d });
    return JSON.parse(JSON.stringify(out));
  };
  const before = pick(data);

  // ①-a 컷오프 이후 발표된 기존 판의 인쇄값을 크게 바꿔치기 (2017-07 발표 2017-06 판 등) + ①-b 가짜 미래 판 추가
  const mutated = clone(input);
  for (const e of mutated.editions) {
    if (e.published > '2017-06-30') {
      if (e.kind === 'sa') {
        for (const tab of ['cycle', 'gong', 'retail']) {
          for (const m of Object.keys(e.tables[tab].months)) e.tables[tab].months[m] = 9999.9;
        }
      } else {
        for (const m of Object.keys(e.tables.emp.months)) e.tables.emp.months[m] = 999999;
      }
    }
  }
  mutated.editions.push({
    kind: 'sa', surveyMonth: '2017-06', published: '2017-07-28', pressTime: '2017-07-28 08:00', pressTimeBasis: 'cover', cutoffDate: '2017-07-28',
    url: 'https://mods.go.kr/fake', listNo: '0', sha256: '0'.repeat(64), pages: 1, source: 'fake_future',
    baseYearCycle: 2010, baseYearGong: 2010, baseYearRetail: 2010,
    tables: {
      cycle: { fitzPage: 1, dualAgree: true, n: 1, months: { '2017-05': 1234.5 }, disagree: [] },
      gong: { fitzPage: 1, dualAgree: true, n: 1, months: { '2017-05': 1234.5 }, disagree: [] },
      retail: { fitzPage: 1, dualAgree: true, n: 1, months: { '2017-05': 1234.5 }, disagree: [] },
    },
  });
  const after = pick(tool.buildData(mutated));
  assert.deepEqual(after, before, '컷오프 뒤 발표·개정 판은 그 판정일의 선택 값·계산을 바꾸지 않는다');

  // 컷오프 전 판을 바꾸면 바뀐다(대조 — 필터가 실제로 동작함을 확인)
  const mutatedPre = clone(input);
  const preEd = mutatedPre.editions.find((e) => e.kind === 'sa' && e.surveyMonth === '2017-05');
  preEd.tables.cycle.months['2017-05'] = 88.8;
  const afterPre = pick(tool.buildData(mutatedPre));
  assert.notEqual(afterPre['cycle:2017-05'].value, before['cycle:2017-05'].value);
});

test('V38-5 회귀② 필수 이력 부족·M−3 결측이면 최신 개정치 대체 없이 미계산 + 사유', () => {
  const input = readJson('data/r38-kr-vintage-inputs.json');
  const data = tool.buildData(input);

  // 실제 데이터: 2017 창 KR-D1 은 소매판매 2010=100 기반 이력이 60개월 미만
  const b1b = tool.computeBlockAt({ D: '2017-06', kind: 'sa', table: 'retail', transform: 'level3m', data });
  assert.equal(b1b.status, 'uncomputed');
  assert.equal(b1b.g, null);
  assert.equal(b1b.reason, 'HISTORY_LT_60');
  assert.ok(b1b.detail.priorValid < 60);

  // 2018-02: 소매판매 2015=100 판이 2017-10(M−3)을 인쇄하지 않았다 → INPUT_MISSING_M3
  const b1bM3 = tool.computeBlockAt({ D: '2018-02', kind: 'sa', table: 'retail', transform: 'level3m', data });
  assert.equal(b1bM3.status, 'uncomputed');
  assert.equal(b1bM3.g, null);
  assert.equal(b1bM3.reason, 'INPUT_MISSING_M3');

  // 이력 통째로 제거: 2017-06 컷오프에 동행지수 과거 판이 없으면 HISTORY_LT_60
  const truncated = clone(input);
  truncated.editions = truncated.editions.filter((e) => !(e.published <= '2017-06-30' && e.surveyMonth < '2017-01'));
  const cz = tool.computeBlockAt({ D: '2017-06', kind: 'sa', table: 'cycle', transform: 'level', data: tool.buildData(truncated) });
  assert.equal(cz.status, 'uncomputed');
  assert.equal(cz.g, null);
  assert.equal(cz.reason, 'HISTORY_LT_60');
  assert.ok(cz.detail.priorValid < 60);

  // M 값 자체가 없으면 INPUT_MISSING_M
  const noM = clone(input);
  noM.editions = noM.editions.map((e) => {
    if (e.kind === 'emp' && e.surveyMonth === '2017-05') delete e.tables.emp.months['2017-05'];
    return e;
  });
  const emp = tool.computeBlockAt({ D: '2017-06', kind: 'emp', table: 'emp', transform: 'level3m', data: tool.buildData(noM) });
  assert.equal(emp.status, 'uncomputed');
  assert.equal(emp.reason, 'INPUT_MISSING_M');
});

test('V38-6 회귀③ 창 밖 +4개월 확인은 "확인 없음"이 아니라 "확인은 됐으나 미탐"으로 표시', () => {
  // 순수 판정 규칙
  assert.equal(tool.classifyLabelStatus({ computableCount: 7, sameDirEvalCount: 0, nearOutside: { diff: 4 }, definition: 'A2' }), '확인은 됐으나 미탐');
  assert.equal(tool.classifyLabelStatus({ computableCount: 7, sameDirEvalCount: 0, nearOutside: null, definition: 'A2' }), '미탐');
  assert.equal(tool.classifyLabelStatus({ computableCount: 0, sameDirEvalCount: 0, nearOutside: { diff: 4 }, definition: 'A2' }), '미계산(평가 불가)');
  assert.equal(tool.classifyLabelStatus({ computableCount: 7, sameDirEvalCount: 1, nearOutside: null, definition: 'A2' }), '적중');
  // A1(보조)은 '확인' 개념이 없으므로 미탐으로만 둔다
  assert.equal(tool.classifyLabelStatus({ computableCount: 7, sameDirEvalCount: 0, nearOutside: { diff: 4 }, definition: 'A1' }), '미탐');

  // 통합: 실제 데이터에서 2017 정점창 동행지수 A1 은 +4개월(2018-01)에 첫 하락 신호가 있어 outside_window_confirmed=true 로 기록된다
  const out = tool.runAll({ write: false });
  const peakZ = out.resultsOut.results.find((r) => r.window_id === 'peak-2017' && r.model === '동행지수 z-level' && r.definition === 'A1');
  assert.equal(peakZ.status, '미탐');
  assert.equal(peakZ.outside_window_confirmed, true);
  assert.equal(peakZ.outside_window.diffMonths, 4);
  assert.equal(peakZ.outside_window.decisionMonth, '2018-01');

  // 규칙 문구가 결과표 note 에도 반영된다 — '확인은 됐으나 미탐'이면 '확인 없음'으로 쓰지 않는다
  const md = readText('tools/v38_kr_vintage_recheck.mjs');
  assert.ok(md.includes("'확인 없음'이 아니라 '확인은 됐으나 미탐'"));
});

test('V38-7 결과표: 주 비교(KR-D1 vs 동행지수 z-level) 상태·보조 비교·v37 정정 행', () => {
  const j = readJson('audit/v38/kr-vintage-results.json');
  assert.equal(j.schema, 'audit-v38-kr-vintage-recheck/v1');
  assert.equal(j.deterministic, true);
  assert.equal(j.data.as_published_only, true);
  assert.equal(j.data.revised_ecos_used, false);
  assert.ok(j.historical_diagnosis.includes('과거 진단'));
  assert.ok(j.historical_diagnosis.includes('독립 검증이 아니다'));

  const main = j.results.filter((r) => r.role === 'main');
  assert.equal(main.length, 4);
  for (const r of main.filter((x) => x.model === 'KR-D1')) {
    assert.equal(r.status, '미계산(평가 불가)');
    assert.equal(r.evaluable_decision_months, 0);
    assert.equal(r.denominator_decision_months, 7);
  }
  const krd1Reasons2017 = main.find((r) => r.model === 'KR-D1' && r.window_id === 'peak-2017').uncomputed_reasons;
  assert.ok(Object.keys(krd1Reasons2017).some((k) => k.includes('B1b:HISTORY_LT_60')));
  const krd1Reasons2020 = main.find((r) => r.model === 'KR-D1' && r.window_id === 'trough-2020').uncomputed_reasons;
  assert.ok(Object.keys(krd1Reasons2020).some((k) => k.includes('B1p:HISTORY_LT_60')));
  assert.ok(Object.keys(krd1Reasons2020).some((k) => k.includes('B1b:HISTORY_LT_60')));

  for (const r of main.filter((x) => x.model === '동행지수 z-level')) {
    assert.equal(r.status, '미탐');
    assert.equal(r.evaluable_decision_months, 7);
    assert.equal(r.false_alarms, 0);
  }
  // 보조: 동행지수 단순 전월 변화 A2 는 두 사건 모두 적중(lag +3), A1 도 적중(lag +2)
  const diffA2 = j.results.filter((r) => r.model === '동행지수 단순 전월 변화' && r.definition === 'A2');
  assert.equal(diffA2.length, 2);
  assert.deepEqual(diffA2.map((r) => r.status), ['적중', '적중']);
  assert.deepEqual(diffA2.map((r) => r.diff_months), [3, 3]);
  const a1K = j.results.filter((r) => r.model === 'KR-D1' && r.definition === 'A1');
  assert.equal(a1K.length, 2);
  for (const r of a1K) assert.equal(r.status, '미계산(평가 불가)');

  // 요약 정합
  assert.equal(j.summary['KR-D1'].events_total, 2);
  assert.equal(j.summary['KR-D1'].hit, 0);
  assert.equal(j.summary['KR-D1'].uncomputed, 2);
  assert.equal(j.summary['KR-D1'].evaluable_events, 0);
  assert.equal(j.summary['동행지수 z-level'].evaluable_events, 2);
  assert.equal(j.summary['동행지수 z-level'].evaluable_hit, 0);
  assert.ok(j.superiority_conclusion.includes('검증 불가'));

  // v37 정정 행
  const v37 = j.summary.v37_correction;
  assert.equal(v37.events_total, 2);
  assert.equal(v37.events_hit, 0);
  assert.equal(v37.evaluable_events, 1);
  assert.equal(v37.evaluable_events_hit, 0);
  assert.equal(v37.uncomputed, 1);
  assert.deepEqual(v37.evaluable_event_labels, ['2020-05']);
  assert.deepEqual(v37.uncomputed_labels, ['2017-09']);
  assert.deepEqual(v37.direction_mismatch_decision_months, ['2020-08', '2020-09']);
  assert.ok(v37.correction.includes('0/2') && v37.correction.includes('0/1') && v37.correction.includes('2020-08·2020-09'));
});

test('V38-8 산출 파일 재현성: --print 와 커밋 JSON 이 일치하고 표 행 수가 고정되어 있다', () => {
  const fresh = tool.runAll({ write: false }).resultsOut;
  const committed = readJson('audit/v38/kr-vintage-results.json');
  assert.deepEqual(fresh, committed, '재실행 결과가 커밋된 audit/v38/kr-vintage-results.json 과 같아야 한다');
  assert.equal(readText('audit/v38/kr-vintage-inputs.csv').trim().split('\n').length, 161);
  assert.equal(readText('audit/v38/kr-vintage-computability.csv').trim().split('\n').length, 21);
  assert.equal(readText('audit/v38/kr-vintage-results.csv').trim().split('\n').length, 13);
  const headIn = readText('audit/v38/kr-vintage-inputs.csv').split('\n')[0];
  for (const col of ['decision_month', 'observation_month', 'value', 'base_year', 'edition_published', 'edition_press_time', 'page', 'file_sha256', 'source_url']) assert.ok(headIn.includes(col), `자료표 열 ${col}`);
  const headRes = readText('audit/v38/kr-vintage-results.csv').split('\n')[0];
  for (const col of ['status', 'first_signal_month', 'confirmation_month', 'diff_months', 'false_alarms', 'evaluable_decision_months', 'denominator_decision_months']) assert.ok(headRes.includes(col), `결과표 열 ${col}`);
  assert.ok(readText('docs/r38-kr-vintage-report.md').includes('node tools/v38_kr_vintage_recheck.mjs'));
});

test('V38-9 보호 대상 diff 0: 실전 자산·동결 원장·계약·앱·기존 v36/v37 감사물·v37 스크립트 불변', () => {
  for (const [rel, base] of Object.entries(PROTECTED_BASELINE)) {
    assert.equal(sha(rel), base, `보호 대상 변경됨: ${rel}`);
  }
  for (const rel of LEDGER_FILES) assertLedgerAppendOnly(assert, rel);
  for (const [rel, base] of Object.entries(REFRESHABLE_BASELINE)) {
    const r = checkRefreshable(ROOT, rel, { baselineHash: base, baselineAt: REFRESHABLE_BASELINE_AT });
    assert.ok(r.ok, `${rel}: ${r.reason}`);
  }
  assert.ok(fs.existsSync(path.join(ROOT, 'tools/v37_two_tables.mjs')));
  // v38 은 audit/v38/ 와 data/r38-kr-vintage-inputs.json 만 새로 만든다
  for (const rel of ['audit/v38/kr-vintage-inputs.csv', 'audit/v38/kr-vintage-computability.csv', 'audit/v38/kr-vintage-results.csv', 'audit/v38/kr-vintage-results.json', 'data/r38-kr-vintage-inputs.json']) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `산출물 누락: ${rel}`);
  }
});
