/**
 * v39 고정 테스트 — 한국 부록(소매판매 ②-1 계절조정 총지수) 복원 및 2017·2020 재검증
 *
 * 사전 등록: docs/r39-kr-appendix-preregistration.md (커밋 9a434ff — 평가 전)
 * 산출물: data/r39-kr-appendix-vintage-inputs.json · audit/v39/kr-appendix-*.csv/.json · docs/r39-kr-appendix-report.md
 * 재생 스크립트: tools/v39_kr_appendix_recheck.mjs (v38 원본·보호 파일은 무수정)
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

const tool = await import('../tools/v39_kr_appendix_recheck.mjs');
const { eventsFromDirection } = await import('../tools/lib/step3-score.mjs');

const PROTECTED_BASELINE = {
  // v38 원본 (무수정)
  'audit/v38/kr-vintage-inputs.csv': 'e2875a5f628135d8717264645e65149cc36ab63880f6690549e71d1d06707fd6',
  'audit/v38/kr-vintage-computability.csv': 'bed7690961b0e9a3d5267655fbd5103e16024967f7d02c2cdce15e86be9ac544',
  'audit/v38/kr-vintage-results.csv': '17c5d8a0aed8eccbbb672666b1d98b002970f726f80c8017d36cc82a837f3a48',
  'audit/v38/kr-vintage-results.json': 'e0b92f0ddc6e4e4d009aedf64b025eab86f1516863dd45e938b00780c2104765',
  'audit/v38/kr-vintage-manifest.json': 'a917985edd528cc2c8a41fb89e826556c0635d458137642b2b80ad2bf6938367',
  'tools/v38_kr_vintage_recheck.mjs': '2a836bf13bcfc56b4870a414228d37df471c7a5e826f57b7a10311ffd923ec3c',
  // v38 테스트 코드 — 2026-12-18 자동 수집 대응(V38-9 라이브 데이터 완화) · 2026-12-23 git log 개수 제한(-50) 제거로 갱신된 판의 해시(재고정).
  'tests/roadmap90-v38.test.js': '1ab3ee063a32751267c67e89b9b154c9ef9d99b04f327bfe55280506195ed249',
  'docs/r38-kr-vintage-report.md': '617973a290a842ce6ea0166e1f6b97a240d7d82be9d80a666ce24333494d9922',
  'docs/r38-kr-vintage-preregistration.md': '9df39b3a2327c19a1c93a82b491b6094e32b59e8b640c217f800cace731120fc',
  'data/r38-kr-vintage-inputs.json': 'd026335a3713e6398ffe028bddfb0cb3aa91b46315b0f9a4028543a76faad677',
  // 보호 대상(동결 원장·계약·달력·앱 코드·감사물)
  'data/data-contract-1b.json': '864fd40441306755ec681eebc337e42112dd7fcf932605704a17d87d3eb7bc50',
  'data/market-calendars.json': 'dbc74c46053ce1de97803110657d6bd953d94ba839b60891e99ae7a411f6c97e',
  /* 2026-12-27 v48 — 앱 코드 변경(하이브리드 매도 규칙 hybrid-sell-v1 · 캐시 v48 · 일치 카드 CSS) 반영. 원장 2개는 아래 append-only 검사(P0-A2). */
  'app/index.html': '89dfad3a120eb77ea411ea208d351fd4c916b8d8a2ba1266f4841798502648ca',
  'app/app.js': '57bac8164763615a64e267b1db92f4d9cf25cd401df314374a898705bf0b29c0',
  'app/sw.js': '1baa5f7145114d54088c46f03c235cf23a14dcf07575dc25289b11b95fb1f443',
  'app/styles.css': '28f807bdc6909d8f7c09ee9d33daa08a8bd145e5d7fefe9696603963cfb5c6b0',
  'app/manifest.webmanifest': 'dbd826d2e5af5f3ba48122852cecee8d6dfc900fe831c95b95618bdb5cf1d2ee',
  'tools/v37_two_tables.mjs': '64c81565d4636b1badc2c4033a231cd3a762cf0b9cb1ef25dba039ffb428ce0b',
  'audit/v37/kr-d1-vs-coincident.json': 'db7e20c897c13e4fc333d6c600b017668bec836107d5cd9f847f2f7d4b758540',
  'audit/v36/p0-3-kr-representativeness-matrix.csv': '7b02301a4553844a2f08812d4e8e62e6592754466722e4777a729f4faab47039',
  /* 2026-12-27 v48 — manifest 재생성(앱 코드·캐시 v48 해시 반영) 판. */
  'audit/v36/manifest.json': 'ad144854b998736c130065260a400fd71251a648110bcbcfae84a70789d120b4',
};

/* 매일 자동 수집(update-data.yml)으로 정상 갱신되는 라이브 파일 — 기준선 스냅숏 해시 그대로이거나,
 * 기준선 시각 이후 새로 만든 파일(meta.builtAt >= baseline) + 구조 무결성이면 통과한다(2026-12-18 run 50255870432 대응).
 * 기준선 시각 = v36 감사 manifest 생성 시각(두 파일의 고정 해시가 기록된 시점). */
const REFRESHABLE_BASELINE = {
  'data/backtest.json': '74b38c107ea96221bc9e9ebcd59bf710601fe91a3198777e038f1d131bbb5643',
  'data/cycle.json': 'b6c5d2cb0468ce0cad0dbaf6f87724e5e9e74c6206259597511497f1cbc61667',
};
const REFRESHABLE_BASELINE_AT = '2026-12-18T06:54:25.436Z';

test('V39-1 사전 등록 문서가 평가 전 커밋으로 존재한다 (부록 ②-1·지연 공개·보합 두 규칙·보호 대상 명시)', () => {
  const md = readText('docs/r39-kr-appendix-preregistration.md');
  for (const kw of [
    '소매판매액지수 ②-1', '2011-11', '104.6', '2018-03-02', '2018-02-28', 'scheduledDecisionMonth', 'obsMonth',
    'available_decision_date', 'release_date', 'release_month', 'lag', 'hold_0.0_carry_over', 'strict_lt0', '보합', '0.0p',
    '과거 진단', '독립 검증', '아니다', '최신 개정치 금지', 'HISTORY_LT_60', 'window=120, min=60, clip=3',
    '확인은 됐으나 미탐', '[잠정치]', 'SHA-256', 'tools/v39_kr_appendix_recheck.mjs', 'tests/roadmap90-v39.test.js',
    'audit/v38/*', 'tools/v38_kr_vintage_recheck.mjs', 'data/r38-kr-vintage-inputs.json',
  ]) assert.ok(md.includes(kw), `사전 등록 문구 누락: ${kw}`);
  const log = execFileSync('git', ['log', '--format=%H %s'], { cwd: ROOT, encoding: 'utf8' }).split('\n');
  const pre = log.findIndex((l) => l.includes('docs(v39): 한국 부록(소매판매 ②-1) 복원 및 2017·2020 재검증 사전 등록'));
  assert.ok(pre >= 0, 'v39 사전 등록 커밋이 git 로그에 있어야 한다');
  const impl = log.findIndex((l) => l.includes('feat(v39):'));
  if (impl >= 0) assert.ok(impl < pre, '구현 커밋(feat(v39))은 사전 등록 커밋보다 뒤(로그상 위)여야 한다');
});

test('V39-2 부록 이중 전사 입력 무결성: 54판 소매 ②-1·광공업 ② 25개월·불일치 0, 필수 두 판·보합 원문 확인', () => {
  const data = readJson('data/r39-kr-appendix-vintage-inputs.json');
  assert.equal(data.schema, 'r39-kr-appendix-vintage-inputs/v1');
  assert.equal(data.preregistration, 'docs/r39-kr-appendix-preregistration.md');
  const sa = data.editions.filter((e) => e.kind === 'sa');
  const emp = data.editions.filter((e) => e.kind === 'emp');
  assert.equal(sa.length, 54);
  assert.equal(emp.length, 29);
  assert.equal(new Set(sa.map((e) => e.surveyMonth)).size, sa.length);
  for (const e of sa) {
    assert.ok(e.appendix && e.appendix.retail && e.appendix.gong, `${e.surveyMonth} appendix`);
    for (const kind of ['retail', 'gong']) {
      const a = e.appendix[kind];
      assert.equal(a.dualAgree, true, `${e.surveyMonth} ${kind} dualAgree`);
      assert.deepEqual(a.disagree, [], `${e.surveyMonth} ${kind} disagree`);
      assert.equal(a.n, 25, `${e.surveyMonth} ${kind} n=25`);
      assert.ok(a.fitzPage > 0 && a.printedPage);
      assert.ok(Number.isInteger(a.baseYear));
      const ms = Object.keys(a.months).sort();
      assert.equal(ms.length, 25);
      assert.equal(ms[0], a.first);
      assert.equal(ms[ms.length - 1], a.last);
      for (const v of Object.values(a.months)) assert.ok(Number.isFinite(v));
    }
    assert.equal(e.appendix.retail.baseYear, e.baseYearRetail);
    assert.equal(e.appendix.gong.baseYear, e.baseYearGong);
    assert.match(e.sha256, /^[0-9a-f]{64}$/);
    assert.ok(/^https:\/\/mods\.go\.kr\/boardDownload\.es\?bid=216&/.test(e.url));
  }
  for (const e of data.editions) {
    assert.match(e.published, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(e.pressTimeBasis === 'cover' || e.pressTimeBasis === 'board_date_only');
  }
  // 최신 ECOS 개정치 없음
  assert.ok(!JSON.stringify(data).toLowerCase().includes('"ecos'));
  assert.equal(data.appendixSummary.retailEditionsExtracted, 54);
  assert.equal(data.appendixSummary.gongEditionsExtracted, 54);
  assert.equal(data.appendixSummary.retailDisagreeTotal, 0);
  assert.equal(data.appendixSummary.gongDisagreeTotal, 0);

  // 핵심 판 ① 2013년 11월 산업활동동향 PDF 62쪽 — 2010=100, 2011-11 부터
  const v1311 = data.verification.edition2013_11;
  assert.equal(String(v1311.listNo), '310893');
  assert.equal(v1311.pdfPage, 62);
  assert.equal(v1311.printedPage, '- 58 -');
  assert.equal(v1311.baseYear, 2010);
  assert.equal(v1311.firstMonth, '2011-11');
  assert.equal(v1311.firstValue, 104.2);
  assert.equal(v1311.lastMonth, '2013-11');
  assert.equal(v1311.n, 25);
  assert.equal(v1311.dualAgree, true);
  assert.equal(v1311.verified, true);
  const ed1311 = sa.find((e) => e.surveyMonth === '2013-11');
  assert.equal(ed1311.appendix.retail.fitzPage, 62);
  assert.equal(ed1311.appendix.retail.months['2011-11'], 104.2);

  // 핵심 판 ② 2018년 1월 산업활동동향 PDF 64쪽 — 2015=100, 2017-10 = 104.6, 공개일 2018-03-02
  const v1801 = data.verification.edition2018_01;
  assert.equal(String(v1801.listNo), '366455');
  assert.equal(v1801.pdfPage, 64);
  assert.equal(v1801.printedPage, '- 60 -');
  assert.equal(v1801.baseYear, 2015);
  assert.equal(v1801.targetMonth, '2017-10');
  assert.equal(v1801.targetValue, 104.6);
  assert.equal(v1801.published, '2018-03-02');
  assert.equal(v1801.pressTime, '2018-03-02 08:00');
  assert.equal(v1801.verified, true);
  const ed1801 = sa.find((e) => e.surveyMonth === '2018-01');
  assert.equal(ed1801.appendix.retail.months['2017-10'], 104.6);
  assert.equal(ed1801.published, '2018-03-02');

  // 보합 원문 확인 — list_no 365457 (2017-12-28 발표), 전월대비 보합, 100.4 → 100.4, 전월차 0.0
  const flat = data.verification.flat2017_12;
  assert.equal(String(flat.edition.listNo), '365457');
  assert.equal(flat.edition.published, '2017-12-28');
  assert.ok(flat.edition.officialViewUrl.includes('list_no=365457'));
  assert.equal(flat.pdfPage, 42);
  assert.equal(flat.printedPage, '- 38 -');
  assert.ok(flat.fitzStatement.includes('전월대비 보합'));
  assert.equal(flat.fitzStatement, flat.pypdfStatement);
  assert.equal(flat.fitzCycleRow[6], 100.4);
  assert.equal(flat.fitzCycleRow[7], 100.4);
  assert.equal(flat.fitzPrevDiffRow[7], 0);
  assert.deepEqual(flat.fitzCycleRow, flat.pypdfCycleRow);
  assert.deepEqual(flat.fitzPrevDiffRow, flat.pypdfPrevDiffRow);
  assert.equal(flat.appendixCycle['2017-10'], 100.4);
  assert.equal(flat.appendixCycle['2017-11'], 100.4);
  assert.equal(flat.appendixCycle.diff, 0);
  assert.equal(flat.diffValue, 0);
  assert.equal(flat.dualAgree, true);
  assert.equal(flat.summaryPage.fitzHasFlatStatement, true);
  assert.equal(flat.summaryPage.pypdfHasFlatStatement, true);
});

test('V39-3 시점 열 분리·지연 공개·시차(release_month) 규칙', () => {
  const data = tool.buildData(readJson('data/r39-kr-appendix-vintage-inputs.json'));
  const c1 = tool.cutoffFor('2017-06', data);
  assert.equal(c1.observationMonth, '2017-05');
  assert.equal(c1.scheduledDecisionMonth, '2017-06');
  assert.equal(c1.scheduledMonthEnd, '2017-06-30');
  assert.equal(c1.releaseDate, '2017-06-30');
  assert.equal(c1.availableDecisionDate, '2017-06-30');
  assert.equal(c1.releaseMonth, '2017-06');
  assert.equal(c1.delayed, false);
  // 정상 슬롯은 release_month = scheduledDecisionMonth
  for (const slot of ['2017-06', '2017-07', '2017-08', '2017-09', '2017-10', '2017-11', '2017-12', '2020-02', '2020-03', '2020-04', '2020-05', '2020-06', '2020-07', '2020-08']) {
    const c = tool.cutoffFor(slot, data);
    assert.equal(c.releaseMonth, slot, `${slot} releaseMonth`);
    assert.equal(c.delayed, false);
  }
  assert.equal(tool.cutoffFor('2020-02', data).cutoffDate, '2020-02-28');
  // 지연 슬롯: 2018-02 슬롯(obs 2018-01) → 2018-03-02 공개, release_month 2018-03, 지연 2일
  const c = tool.cutoffFor('2018-02', data);
  assert.equal(c.observationMonth, '2018-01');
  assert.equal(c.scheduledDecisionMonth, '2018-02');
  assert.equal(c.scheduledMonthEnd, '2018-02-28');
  assert.equal(c.releaseDate, '2018-03-02');
  assert.equal(c.availableDecisionDate, '2018-03-02');
  assert.equal(c.releaseMonth, '2018-03');
  assert.equal(c.delayed, true);
  assert.equal(c.delayDays, 2);
  // 시차는 실제 공개월 기준: 2018-02 슬롯은 라벨 2017-09 대비 +6개월(+5 아님)
  const out = tool.runAll({ write: false });
  const peak = out.resultsOut.windows.find((w) => w.id === 'peak-2017');
  assert.equal(peak.releaseMonthsBySlot['2018-01'], '2018-01');
  assert.equal(peak.releaseMonthsBySlot['2018-02'], '2018-03');
  assert.equal(out.resultsOut.delayedReleaseCheck.lagVsLabel2017_09UsingReleaseMonth, 6);
  assert.equal(out.resultsOut.delayedReleaseCheck.lagUsingScheduledMonth, 5);
  // 동행지수 z-level A1 창 밖 확인은 release_month 기준 +4개월(2018-01)로 바뀌지 않는다
  const peakZA1 = out.resultsOut.results.find((r) => r.window_id === 'peak-2017' && r.model === '동행지수 z-level' && r.definition === 'A1');
  assert.equal(peakZA1.outside_window.releaseMonth, '2018-01');
  assert.equal(peakZA1.outside_window.diffMonths, 4);
  // 2018-03 슬롯(z-level)은 2015=100 이력 부족으로 미계산
  assert.equal(out.perDecision['2018-02'].coincidentZ.status, 'uncomputed');
  assert.equal(out.perDecision['2018-02'].coincidentZ.reason, 'HISTORY_LT_60');
});

test('V39-4 회귀① 컷오프 불변: 2018-03-02 공개 104.6 은 2018-02(as-of 2018-02-28) 판정에 절대 미반영', () => {
  const input = readJson('data/r39-kr-appendix-vintage-inputs.json');
  const data = tool.buildData(input);

  // ① 104.6 선택 경계: 2018-02-28·2018-03-01 컷오프에서는 없음, 2018-03-02 에서만 선택
  const at28 = tool.selectValue({ kind: 'sa', table: 'retail', targetMonth: '2017-10', cutoffDate: '2018-02-28', requiredBase: 2015, data });
  const at0301 = tool.selectValue({ kind: 'sa', table: 'retail', targetMonth: '2017-10', cutoffDate: '2018-03-01', requiredBase: 2015, data });
  const at0302 = tool.selectValue({ kind: 'sa', table: 'retail', targetMonth: '2017-10', cutoffDate: '2018-03-02', requiredBase: 2015, data });
  assert.equal(at28, null);
  assert.equal(at0301, null);
  assert.ok(at0302, '2018-03-02 컷오프에서는 2018-01 판이 선택되어야 한다');
  assert.equal(at0302.value, 104.6);
  assert.equal(at0302.editionSurveyMonth, '2018-01');
  assert.equal(at0302.page, 64);
  assert.equal(String(at0302.listNo), '366455');
  assert.equal(at0302.published, '2018-03-02');

  // ② 2018-02 예정 평가월 as-of(2018-02-28) 계산은 104.6을 쓰지 않는다(INPUT_MISSING)
  const sched = tool.evaluateScheduledAsOf({ slot: '2018-02', cutoffDate: '2018-02-28', data });
  assert.equal(sched.selectedRetailM3, null);
  assert.equal(sched.selectedRetailM, null);
  assert.equal(sched.krD1.status, 'uncomputed');
  assert.ok(sched.krD1.reasons.includes('B1b:INPUT_MISSING'));
  assert.equal(sched.coincidentZ.status, 'uncomputed');
  assert.equal(sched.coincidentDiff.status, 'uncomputed');
  const before = tool.evaluateScheduledAsOf({ slot: '2018-02', cutoffDate: '2018-03-01', data });
  assert.equal(before.selectedRetailM3, null);
  const atRelease = tool.evaluateScheduledAsOf({ slot: '2018-02', cutoffDate: '2018-03-02', data });
  assert.equal(atRelease.selectedRetailM3.value, 104.6);
  assert.equal(atRelease.selectedRetailM3.edition, '2018-01');

  // ③ 2018-01 판(2018-03-02 공개)의 부록 값을 크게 바꿔치기해도 2018-02 as-of·그 이전 판정은 완전히 불변
  const mutated = clone(input);
  const ed1801 = mutated.editions.find((e) => e.kind === 'sa' && e.surveyMonth === '2018-01');
  ed1801.appendix.retail.months['2017-10'] = 999.9;
  ed1801.appendix.retail.months['2018-01'] = 888.8;
  ed1801.appendix.gong.months['2018-01'] = 777.7;
  const dMut = tool.buildData(mutated);
  assert.deepEqual(tool.evaluateScheduledAsOf({ slot: '2018-02', cutoffDate: '2018-02-28', data: dMut }), sched, '2018-02 as-of 판정은 2018-01 판 변조에 불변');
  assert.equal(tool.selectValue({ kind: 'sa', table: 'retail', targetMonth: '2017-10', cutoffDate: '2018-02-28', requiredBase: 2015, data: dMut }), null);
  // 그 이전 슬롯들(14개 평가 + anchor 2017-05 + 2018-01)의 계산이 불변
  const checkSlots = ['2017-05', ...tool.WINDOW_DEFS[0].evalMonths, '2018-01', ...tool.WINDOW_DEFS[1].evalMonths];
  for (const slot of checkSlots) {
    for (const [kind, table, transform] of [['sa', 'gong', 'level3m'], ['sa', 'retail', 'level3m'], ['sa', 'cycle', 'level'], ['emp', 'emp', 'level3m']]) {
      const a = tool.computeBlockAt({ slot, kind, table, transform, data });
      const b = tool.computeBlockAt({ slot, kind, table, transform, data: dMut });
      assert.deepEqual(b, a, `컷오프 이전 판정 불변 ${slot} ${table}`);
    }
    assert.deepEqual(tool.computeCoincidentDiffAt({ slot, data: dMut }), tool.computeCoincidentDiffAt({ slot, data }), `diff 불변 ${slot}`);
  }
  // 전체 결과표(결과·요약·슬롯별 계산·지연 공개 as-of)도 불변 — 2018-01 판 부록은 2018-03-02 공개 슬롯에서도 HISTORY_LT_60 로만 닿는다
  const baseOut = tool.runAll({ write: false, inputObj: input }).resultsOut;
  const mutOut = tool.runAll({ write: false, inputObj: mutated }).resultsOut;
  assert.deepEqual(mutOut.results, baseOut.results, '2018-01 판 부록 변조가 결과표를 바꾸지 않는다');
  assert.deepEqual(mutOut.summary, baseOut.summary);
  assert.deepEqual(mutOut.perDecisionSummary, baseOut.perDecisionSummary);
  assert.deepEqual(mutOut.factualDifferences, baseOut.factualDifferences);
  assert.deepEqual(mutOut.delayedReleaseCheck.asOfScheduled20180228, baseOut.delayedReleaseCheck.asOfScheduled20180228);
  assert.equal(mutOut.delayedReleaseCheck.asOfRelease20180302.selected2017_10.value, 999.9, '2018-03-02 에서만 변조값이 선택된다');
  // 대조: 2018-03-02 컷오프에서는 변조된 값이 선택된다(그 날부터 비로소 쓰인다는 증거)
  const atReleaseMut = tool.evaluateScheduledAsOf({ slot: '2018-02', cutoffDate: '2018-03-02', data: dMut });
  assert.equal(atReleaseMut.selectedRetailM3.value, 999.9);
  // 2018-02-28 as-of 는 동행지수 cycle 변조에도 불변
  const mutCycle = clone(input);
  mutCycle.editions.find((e) => e.kind === 'sa' && e.surveyMonth === '2018-01').tables.cycle.months['2018-01'] = 666.6;
  assert.deepEqual(tool.evaluateScheduledAsOf({ slot: '2018-02', cutoffDate: '2018-02-28', data: tool.buildData(mutCycle) }), sched, '2018-02 as-of 판정은 2018-01 판 cycle 변조에도 불변');

  // ④ 일반 컷오프 불변: 2017-06 컷오프 이후 발표 판·값 변조 + 가짜 미래 판 추가 → 불변
  const D = '2017-06';
  const cut = tool.cutoffFor(D, data);
  const pick = (d) => ({
    b1p: tool.computeBlockAt({ slot: D, kind: 'sa', table: 'gong', transform: 'level3m', data: d }),
    b1b: tool.computeBlockAt({ slot: D, kind: 'sa', table: 'retail', transform: 'level3m', data: d }),
    cz: tool.computeBlockAt({ slot: D, kind: 'sa', table: 'cycle', transform: 'level', data: d }),
    sel: tool.selectValue({ kind: 'sa', table: 'retail', targetMonth: '2017-05', cutoffDate: cut.cutoffDate, requiredBase: 2010, data: d }),
  });
  const beforePick = JSON.parse(JSON.stringify(pick(data)));
  const mut2 = clone(input);
  for (const e of mut2.editions) {
    if (e.published > cut.cutoffDate && e.kind === 'sa') {
      for (const m of Object.keys(e.appendix.retail.months)) e.appendix.retail.months[m] = 9999.9;
      for (const m of Object.keys(e.appendix.gong.months)) e.appendix.gong.months[m] = 9999.9;
      for (const m of Object.keys(e.tables.cycle.months)) e.tables.cycle.months[m] = 9999.9;
    }
  }
  mut2.editions.push({
    kind: 'sa', surveyMonth: '2017-06', published: '2017-06-30', pressTime: '2017-06-30 08:00', pressTimeBasis: 'cover', cutoffDate: '2017-06-30',
    url: 'https://mods.go.kr/fake', listNo: '0', sha256: '0'.repeat(64), pages: 1, source: 'fake',
    baseYearCycle: 2010, baseYearGong: 2010, baseYearRetail: 2010,
    tables: {
      cycle: { fitzPage: 1, dualAgree: true, n: 1, months: { '2017-05': 111.1 }, disagree: [] },
      gong: { fitzPage: 1, dualAgree: true, n: 1, months: { '2017-05': 111.1 }, disagree: [] },
      retail: { fitzPage: 1, dualAgree: true, n: 3, months: { '2017-05': 111.1 }, disagree: [] },
      emp: { fitzPage: 1, dualAgree: true, n: 1, months: { '2017-05': 111111 }, disagree: [] },
    },
    appendix: {
      retail: { table: 'x', fitzPage: 1, pypdfPage: 1, printedPage: '1', baseYear: 2010, dualAgree: true, n: 1, months: { '2017-05': 111.1 }, disagree: [] },
      gong: { table: 'x', fitzPage: 1, pypdfPage: 1, printedPage: '1', baseYear: 2010, dualAgree: true, n: 1, months: { '2017-05': 111.1 }, disagree: [] },
    },
  });
  // 같은 날(2017-06-30) 이전에 발표된 가짜 판만 영향(컷오프 규칙상 허용) — published=cutoff·surveyMonth 더 늦은 판이 선택을 바꾼다(대조).
  const afterMut = pick(tool.buildData(mut2));
  assert.notEqual(afterMut.sel.value, beforePick.sel.value, '컷오프 전 판·값을 바꾸면 바뀐다(필터 동작 대조)');
  // 대조 2: published > cutoff 인 변조만 있으면 불변
  const mut3 = clone(input);
  for (const e of mut3.editions) {
    if (e.published > cut.cutoffDate && e.kind === 'sa') {
      for (const m of Object.keys(e.appendix.retail.months)) e.appendix.retail.months[m] = 9999.9;
      for (const m of Object.keys(e.appendix.gong.months)) e.appendix.gong.months[m] = 9999.9;
    }
  }
  assert.deepEqual(JSON.parse(JSON.stringify(pick(tool.buildData(mut3)))), beforePick, '컷오프 이후 판 변조는 불변');
});

test('V39-5 회귀② 부록으로 2017 창 이력 60개월 회복, 2020 창(2015=100)은 여전히 이력 부족 → 최신 개정치 대체 없이 미계산', () => {
  const input = readJson('data/r39-kr-appendix-vintage-inputs.json');
  const data = tool.buildData(input);

  // 2017-06 슬롯: 소매 부록으로 2011-01(보강 2013-01 판) 부터 → priorValid 73 → 계산 가능
  const b1b = tool.computeBlockAt({ slot: '2017-06', kind: 'sa', table: 'retail', transform: 'level3m', data });
  assert.equal(b1b.status, 'computed');
  assert.ok(Number.isFinite(b1b.g));
  assert.equal(b1b.detail.earliestRawMonth, '2011-01');
  assert.equal(b1b.detail.earliestRecordedEdition, '2013-01');
  assert.equal(b1b.detail.earliestRecordedPage, 62);
  assert.equal(b1b.detail.firstValidTransformMonth, '2011-04');
  assert.equal(b1b.detail.priorValid, 73);
  assert.ok(b1b.detail.priorValid >= 60);
  const b1bBeat = tool.computeBlockAt({ slot: '2017-06', kind: 'sa', table: 'retail', transform: 'level3m', data });
  assert.equal(b1bBeat.detail.earliestRecordedEdition, '2013-01');

  // 2020-02 슬롯: 2015=100 은 2016-01 부록 시작 → level3m 2016-04 → priorValid 45 < 60 → HISTORY_LT_60, g null
  const b1b2020 = tool.computeBlockAt({ slot: '2020-02', kind: 'sa', table: 'retail', transform: 'level3m', data });
  assert.equal(b1b2020.status, 'uncomputed');
  assert.equal(b1b2020.g, null);
  assert.equal(b1b2020.reason, 'HISTORY_LT_60');
  assert.ok(b1b2020.detail.priorValid < 60);
  assert.equal(b1b2020.detail.earliestRawMonth, '2016-01');
  const b1p2020 = tool.computeBlockAt({ slot: '2020-02', kind: 'sa', table: 'gong', transform: 'level3m', data });
  assert.equal(b1p2020.reason, 'HISTORY_LT_60');
  // 2020 저점창 KR-D1 은 미계산(평가 불가) — 최신 개정치로 메우지 않음
  const out = tool.runAll({ write: false });
  const kr2020 = out.resultsOut.results.find((r) => r.window_id === 'trough-2020' && r.model === 'KR-D1' && r.definition === 'A2');
  assert.equal(kr2020.status, '미계산(평가 불가)');
  assert.equal(kr2020.evaluable_decision_months, 0);
  assert.ok(Object.keys(kr2020.uncomputed_reasons).some((k) => k.includes('B1p:HISTORY_LT_60')));
  assert.ok(Object.keys(kr2020.uncomputed_reasons).some((k) => k.includes('B1b:HISTORY_LT_60')));

  // 이력 부족 시나리오: 2014-03 이전 판을 지우면 2017-06 소매 이력이 60개월 미만이 되어 HISTORY_LT_60 (대체 없음)
  const truncated = clone(input);
  truncated.editions = truncated.editions.filter((e) => !(e.kind === 'sa' && e.surveyMonth <= '2014-03'));
  const b1bTrunc = tool.computeBlockAt({ slot: '2017-06', kind: 'sa', table: 'retail', transform: 'level3m', data: tool.buildData(truncated) });
  assert.equal(b1bTrunc.status, 'uncomputed');
  assert.equal(b1bTrunc.g, null);
  assert.equal(b1bTrunc.reason, 'HISTORY_LT_60');
  assert.ok(b1bTrunc.detail.priorValid < 60);

  // M 값 자체가 없으면 INPUT_MISSING_M
  const noM = clone(input);
  for (const e of noM.editions) {
    if (e.kind === 'sa' && e.surveyMonth === '2017-05') delete e.appendix.retail.months['2017-05'];
  }
  const mMissing = tool.computeBlockAt({ slot: '2017-06', kind: 'sa', table: 'retail', transform: 'level3m', data: tool.buildData(noM) });
  assert.equal(mMissing.status, 'uncomputed');
  assert.equal(mMissing.reason, 'INPUT_MISSING_M');
  // M−3 값이 없으면 INPUT_MISSING_M3
  const noM3 = clone(input);
  for (const e of noM3.editions) {
    if (e.kind === 'sa' && ['2017-03', '2017-04', '2017-05'].includes(e.surveyMonth)) delete e.appendix.retail.months['2017-02'];
  }
  const m3Missing = tool.computeBlockAt({ slot: '2017-06', kind: 'sa', table: 'retail', transform: 'level3m', data: tool.buildData(noM3) });
  assert.equal(m3Missing.status, 'uncomputed');
  assert.equal(m3Missing.reason, 'INPUT_MISSING_M3');
});

test('V39-6 회귀③ 창 밖 +4개월 확인은 "확인 없음"이 아니라 "확인은 됐으나 미탐"으로 표시', () => {
  assert.equal(tool.classifyLabelStatus({ computableCount: 7, sameDirEvalCount: 0, nearOutside: { diff: 4 }, definition: 'A2' }), '확인은 됐으나 미탐');
  assert.equal(tool.classifyLabelStatus({ computableCount: 7, sameDirEvalCount: 0, nearOutside: null, definition: 'A2' }), '미탐');
  assert.equal(tool.classifyLabelStatus({ computableCount: 0, sameDirEvalCount: 0, nearOutside: { diff: 4 }, definition: 'A2' }), '미계산(평가 불가)');
  assert.equal(tool.classifyLabelStatus({ computableCount: 7, sameDirEvalCount: 1, nearOutside: null, definition: 'A2' }), '적중');
  assert.equal(tool.classifyLabelStatus({ computableCount: 7, sameDirEvalCount: 0, nearOutside: { diff: 4 }, definition: 'A1' }), '미탐');

  // 실제 데이터: 2017 정점창 동행지수 z-level A1 첫 하락 신호는 창 밖 +4개월(2018-01, G=−0.2249)
  const out = tool.runAll({ write: false });
  const peakZA1 = out.resultsOut.results.find((r) => r.window_id === 'peak-2017' && r.model === '동행지수 z-level' && r.definition === 'A1');
  assert.equal(peakZA1.status, '미탐');
  assert.equal(peakZA1.outside_window_confirmed, true);
  assert.equal(peakZA1.outside_window.diffMonths, 4);
  assert.equal(peakZA1.outside_window.releaseMonth, '2018-01');
  assert.equal(out.perDecision['2018-01'].coincidentZ.g, -0.2249);
  assert.ok(peakZA1.note.includes('+4개월'));
  const md = readText('tools/v39_kr_appendix_recheck.mjs');
  assert.ok(md.includes("'확인 없음'이 아니라 '확인은 됐으나 미탐'"));
});

test('V39-7 결과표: 주 비교(KR-D1 2017 계산 가능·미탐 / 2020 미계산 vs z-level)·보조 두 규칙·지연 공개·보합 기록', () => {
  const j = readJson('audit/v39/kr-appendix-results.json');
  assert.equal(j.schema, 'audit-v39-kr-appendix-recheck/v1');
  assert.equal(j.deterministic, true);
  assert.equal(j.data.as_published_only, true);
  assert.equal(j.data.revised_ecos_used, false);
  assert.ok(j.historical_diagnosis.includes('과거 진단'));
  assert.ok(j.historical_diagnosis.includes('독립 검증이 아니다'));

  const main = j.results.filter((r) => r.role === 'main');
  assert.equal(main.length, 4);
  const kr2017 = main.find((r) => r.window_id === 'peak-2017' && r.model === 'KR-D1');
  assert.equal(kr2017.status, '미탐');
  assert.equal(kr2017.evaluable_decision_months, 7);
  assert.equal(kr2017.false_alarms, 1);
  assert.equal(kr2017.events_total_in_window, 1);
  assert.equal(kr2017.event_list[0].dir, 'up');
  assert.equal(kr2017.event_list[0].releaseMonth, '2017-10');
  const kr2017A1 = j.results.find((r) => r.window_id === 'peak-2017' && r.model === 'KR-D1' && r.definition === 'A1');
  assert.equal(kr2017A1.status, '적중');
  assert.equal(kr2017A1.matched_month, '2017-11');
  assert.equal(kr2017A1.diff_months, 2);
  assert.equal(kr2017A1.false_alarms, 2);

  const kr2020 = main.find((r) => r.window_id === 'trough-2020' && r.model === 'KR-D1');
  assert.equal(kr2020.status, '미계산(평가 불가)');
  assert.equal(kr2020.evaluable_decision_months, 0);
  assert.equal(kr2020.denominator_decision_months, 7);

  for (const r of main.filter((x) => x.model === '동행지수 z-level')) {
    assert.equal(r.status, '미탐');
    assert.equal(r.evaluable_decision_months, 7);
    assert.equal(r.false_alarms, 0);
  }

  // 보조(동행지수 단순 전월 변화) — 두 규칙 분리: 8행(4정의 × 2창)
  const diffRows = j.results.filter((r) => r.model.startsWith('동행지수 단순 전월 변화'));
  assert.equal(diffRows.length, 8);
  const HOLD = '동행지수 단순 전월 변화(보합=직전 방향 유지)';
  const STRICT = '동행지수 단순 전월 변화(엄격: 두 달 연속 실제 하락만)';
  const p = (model, zeroRule, def, win) => j.results.find((r) => r.model === model && r.zero_rule === zeroRule && r.definition === def && r.window_id === win);

  // 2017 정점: hold 규칙은 A2 적중(2017-12, lag +3), 엄격 규칙은 보합 0.0p 때문에 A2 확인 없음(미탐)
  const holdA2 = p(HOLD, 'hold_0.0_carry_over', 'A2', 'peak-2017');
  const strictA2 = p(STRICT, 'strict_lt0', 'A2', 'peak-2017');
  assert.equal(holdA2.status, '적중');
  assert.equal(holdA2.matched_month, '2017-12');
  assert.equal(holdA2.first_signal_month, '2017-11');
  assert.equal(holdA2.diff_months, 3);
  assert.equal(holdA2.false_alarms, 1);
  assert.ok(holdA2.flat_months_in_window.includes('2017-12'));
  assert.equal(strictA2.status, '미탐');
  assert.equal(strictA2.matched_month, null);
  assert.equal(strictA2.confirmation_month, null);
  assert.equal(strictA2.diff_months, null);
  assert.equal(strictA2.false_alarms, 1);
  assert.ok(strictA2.flat_months_in_window.includes('2017-12'));
  assert.equal(strictA2.strict_blocked_by_flat, true);
  assert.ok(strictA2.note.includes('보합'));
  // 두 규칙의 결과가 실제로 갈린다
  assert.notEqual(holdA2.status, strictA2.status);
  // A1 은 두 규칙 모두 2017-11 적중(lag +2) — 보합은 A1 첫 신호를 바꾸지 않는다
  for (const [m, zr] of [[HOLD, 'hold_0.0_carry_over'], [STRICT, 'strict_lt0']]) {
    const a1 = p(m, zr, 'A1', 'peak-2017');
    assert.equal(a1.status, '적중');
    assert.equal(a1.matched_month, '2017-11');
    assert.equal(a1.diff_months, 2);
  }
  // 2020 저점: 보합 없음(flat []) → 두 규칙 모두 A2 적중(2020-08, lag +3, 오경보 1)
  for (const [m, zr] of [[HOLD, 'hold_0.0_carry_over'], [STRICT, 'strict_lt0']]) {
    const a2 = p(m, zr, 'A2', 'trough-2020');
    assert.equal(a2.status, '적중');
    assert.equal(a2.matched_month, '2020-08');
    assert.equal(a2.first_signal_month, '2020-07');
    assert.equal(a2.diff_months, 3);
    assert.equal(a2.false_alarms, 1);
    assert.deepEqual(a2.flat_months_in_window, []);
    const a1 = p(m, zr, 'A1', 'trough-2020');
    assert.equal(a1.status, '적중');
    assert.equal(a1.matched_month, '2020-07');
    assert.equal(a1.diff_months, 2);
  }

  // 요약 정합
  assert.equal(j.summary['KR-D1'].events_total, 2);
  assert.equal(j.summary['KR-D1'].hit, 0);
  assert.equal(j.summary['KR-D1'].miss, 1);
  assert.equal(j.summary['KR-D1'].uncomputed, 1);
  assert.equal(j.summary['KR-D1'].evaluable_events, 1);
  assert.equal(j.summary['KR-D1'].evaluable_hit, 0);
  assert.equal(j.summary['KR-D1'].false_alarms, 1);
  assert.equal(j.summary['동행지수 z-level'].evaluable_events, 2);
  assert.equal(j.summary['동행지수 z-level'].evaluable_hit, 0);
  assert.equal(j.summary['동행지수 z-level'].false_alarms, 0);
  assert.deepEqual(j.summary.secondary.hold_A2.rows.map((r) => r.status), ['적중', '적중']);
  assert.deepEqual(j.summary.secondary.strict_A2.rows.map((r) => r.status), ['미탐', '적중']);
  assert.ok(j.superiority_conclusion.includes('검증 불가'));
  assert.equal(j.factualDifferences.length, 1);
  assert.equal(j.factualDifferences[0].window_id, 'peak-2017');
  assert.equal(j.factualDifferences[0].krD1_status, '미탐');
  assert.equal(j.factualDifferences[0].coincidentZ_status, '미탐');
  assert.equal(j.factualDifferences[0].krD1_false_alarms, 1);
  assert.equal(j.factualDifferences[0].coincidentZ_false_alarms, 0);

  // 보합 사실 기록(원문 이중 확인)
  const f = j.flatObservation2017_12;
  assert.equal(String(f.listNo), '365457');
  assert.equal(f.published, '2017-12-28');
  assert.equal(f.pressTime, '2017-12-28 08:00');
  assert.equal(f.cycle2017_10, 100.4);
  assert.equal(f.cycle2017_11, 100.4);
  assert.equal(f.diffValue, 0);
  assert.equal(f.computedDiffAtSlot2017_12.value, 0);
  assert.equal(f.computedDiffAtSlot2017_12.edition, '2017-11');
  assert.equal(f.isFlatZero, true);
  assert.equal(f.dualAgree, true);
  assert.equal(f.statementFitz, '동행지수 순환변동치는 전월대비 보합');
  assert.equal(f.statementPypdf, '동행지수 순환변동치는 전월대비 보합');
  assert.ok(f.officialViewUrl.includes('list_no=365457'));

  // 지연 공개 확인(104.6 → 2018-02 판정 미반영)
  const d = j.delayedReleaseCheck;
  assert.equal(d.edition.listNo, 366455);
  assert.equal(d.edition.pdfPage, 64);
  assert.equal(d.edition.targetValue, 104.6);
  assert.equal(d.scheduledDecisionMonth, '2018-02');
  assert.equal(d.scheduledMonthEnd, '2018-02-28');
  assert.equal(d.releaseDate, '2018-03-02');
  assert.equal(d.releaseMonth, '2018-03');
  assert.equal(d.delayed, true);
  assert.equal(d.lagVsLabel2017_09UsingReleaseMonth, 6);
  assert.equal(d.asOfScheduled20180228.selected2017_10_retail_2015, null);
  assert.equal(d.asOfScheduled20180228.used104_6, false);
  assert.equal(d.asOfScheduled20180228.krD1Status, 'uncomputed');
  assert.equal(d.asOfBefore20180302.selected2017_10, null);
  assert.equal(d.asOfRelease20180302.selected2017_10.value, 104.6);
  assert.equal(d.asOfRelease20180302.selected2017_10.edition, '2018-01');
  assert.equal(d.asOfRelease20180302.used104_6, true);
});

test('V39-8 보합(0.0p) 구분 회귀 테스트 — hold 규칙만 A2 확인, strict 규칙은 보합이 연속을 끊는다', () => {
  // 순수 함수 단위: 상승 → 실제 하락(−0.6) → 보합(0.0) → 실제 하락(−0.3)
  const rows = [
    { m: '2017-08', g: 0.1 }, { m: '2017-09', g: 0.1 }, { m: '2017-10', g: -0.6 }, { m: '2017-11', g: 0 }, { m: '2017-12', g: -0.3 },
  ];
  const holdSign = tool.diffRowsToSignRowsHold(rows);
  const strictSign = tool.diffRowsToSignRowsStrict(rows);
  // hold: 보합 월이 직전 하락(−1)을 유지
  assert.deepEqual(holdSign.map((r) => r.g), [1, 1, -1, -1, -1]);
  // strict: 보합 월은 신호 없음(null)
  assert.deepEqual(strictSign.map((r) => r.g), [1, 1, -1, null, -1]);

  const holdEv = eventsFromDirection(holdSign, { minRunMonths: 2 });
  const strictEv = eventsFromDirection(strictSign, { minRunMonths: 2 });
  // hold: 2017-10 첫 하락 + 2017-11 보합(유지) → 2017-11 에 A2 확인
  assert.ok(holdEv.some((e) => e.decisionMonth === '2017-11' && e.signalMonth === '2017-10' && e.dir === 'down'));
  // strict: 보합이 후보 연속을 끊어 실제 <0 두 달 연속이 없다 → A2 확인 없음
  assert.equal(strictEv.some((e) => e.dir === 'down'), false);
  // strict 규칙에서 실제 하락이 두 달 연속이면(보합 없이) A2 확인
  const strictRows2 = [{ m: '2017-08', g: 0.1 }, { m: '2017-09', g: 0.1 }, { m: '2017-10', g: -0.6 }, { m: '2017-11', g: -0.2 }];
  const strictEv2 = eventsFromDirection(tool.diffRowsToSignRowsStrict(strictRows2), { minRunMonths: 2 });
  assert.ok(strictEv2.some((e) => e.decisionMonth === '2017-11' && e.dir === 'down'));
  // hold 규칙도 보합이 없으면 같은 결과
  const holdEv2 = eventsFromDirection(tool.diffRowsToSignRowsHold(strictRows2), { minRunMonths: 2 });
  assert.deepEqual(holdEv2.map((e) => [e.decisionMonth, e.dir]), strictEv2.map((e) => [e.decisionMonth, e.dir]));

  // 실제 결과표: 2017 정점창 보조 비교 두 규칙이 분리되어 저장돼 있다
  const j = readJson('audit/v39/kr-appendix-results.json');
  const hold = j.results.find((r) => r.window_id === 'peak-2017' && r.zero_rule === 'hold_0.0_carry_over' && r.definition === 'A2');
  const strict = j.results.find((r) => r.window_id === 'peak-2017' && r.zero_rule === 'strict_lt0' && r.definition === 'A2');
  assert.equal(hold.status, '적중');
  assert.equal(strict.status, '미탐');
  assert.ok(hold.flat_details.some((x) => x.releaseMonth === '2017-12' && x.diff === 0 && x.vM === 100.4 && x.vM1 === 100.4));
  assert.deepEqual(hold.flat_details.map((x) => x.releaseMonth), ['2017-08', '2017-12']);
  // CSV 에도 두 규칙 열(zero_rule)과 보합 월(strict_blocked_by_flat)이 남는다
  const csvHead = readText('audit/v39/kr-appendix-results.csv').split('\n')[0];
  for (const col of ['zero_rule', 'flat_months_in_window', 'strict_blocked_by_flat', 'status', 'diff_months', 'false_alarms', 'release_month']) assert.ok(csvHead.includes(col), `결과표 열 ${col}`);
  const csvBody = readText('audit/v39/kr-appendix-results.csv');
  assert.ok(csvBody.includes('hold_0.0_carry_over'));
  assert.ok(csvBody.includes('strict_lt0'));
});

test('V39-9 산출물 재현성·행 수·보고서 존재', () => {
  const fresh = tool.runAll({ write: false }).resultsOut;
  const committed = readJson('audit/v39/kr-appendix-results.json');
  assert.deepEqual(fresh, committed, '재실행 결과가 커밋된 audit/v39/kr-appendix-results.json 과 같아야 한다');
  assert.equal(readText('audit/v39/kr-appendix-inputs.csv').trim().split('\n').length, 181);
  assert.equal(readText('audit/v39/kr-appendix-computability.csv').trim().split('\n').length, 21);
  assert.equal(readText('audit/v39/kr-appendix-results.csv').trim().split('\n').length, 17);
  const headIn = readText('audit/v39/kr-appendix-inputs.csv').split('\n')[0];
  for (const col of ['obs_month', 'scheduled_decision_month', 'scheduled_month_end', 'release_date', 'available_decision_date', 'release_month', 'delayed', 'cutoff_date', 'value', 'base_year', 'edition_published', 'page', 'file_sha256', 'source_url']) assert.ok(headIn.includes(col), `자료표 열 ${col}`);
  const headComp = readText('audit/v39/kr-appendix-computability.csv').split('\n')[0];
  for (const col of ['obs_month', 'scheduled_decision_month', 'release_month', 'delayed', 'kr_d1_status', 'kr_d1_reason', 'b1p_prior_valid', 'b1b_prior_valid', 'coincident_diff_is_flat']) assert.ok(headComp.includes(col), `계산가능표 열 ${col}`);
  // manifest 해시 검증
  const manifest = readJson('audit/v39/kr-appendix-manifest.json');
  assert.equal(manifest.schema, 'audit-v39-kr-appendix-manifest/v1');
  assert.equal(manifest.data.sha256, sha('data/r39-kr-appendix-vintage-inputs.json'));
  for (const [rel, info] of Object.entries(manifest.files)) assert.equal(sha(rel), info.sha256, `manifest 해시 ${rel}`);
  assert.equal(manifest.keyFacts.edition2013_01.listNo, '272021');
  assert.equal(manifest.keyFacts.edition2013_01.firstMonth, '2011-01');
  assert.equal(manifest.keyFacts.edition2013_01.firstValue, 106.9);
  assert.equal(manifest.keyFacts.edition2013_11.firstMonth, '2011-11');
  assert.equal(manifest.keyFacts.edition2018_01.targetValue, 104.6);
  assert.equal(manifest.keyFacts.flat2017_12.diffValue, 0);
  // 보고서
  const md = readText('docs/r39-kr-appendix-report.md');
  for (const kw of ['node tools/v39_kr_appendix_recheck.mjs', '2011-01', '106.9', '272021', '2011-11', '104.6', '2018-03-02', '보합', '0.0p', 'hold_0.0_carry_over', 'strict_lt0', '검증 불가', '과거 진단', '83개 판', '수집한 발표본']) assert.ok(md.includes(kw), `보고서 문구 ${kw}`);
});

test('V39-11 2013-01 판 보강 무결성: list_no=272021 PDF 62쪽 ②-1 2011-01=106.9 이중 전사·83개 판 재계산', () => {
  const data = readJson('data/r39-kr-appendix-vintage-inputs.json');
  const e = data.editions.find((x) => x.kind === 'sa' && x.surveyMonth === '2013-01');
  assert.ok(e, '2013-01 판이 포함되어야 한다');
  // 판 메타데이터
  assert.equal(e.listNo, '272021');
  assert.equal(e.url, 'https://mods.go.kr/boardDownload.es?bid=216&list_no=272021&seq=1');
  assert.equal(e.published, '2013-02-28');
  assert.equal(e.pressTime, '2013-02-28 08:00');
  assert.equal(e.pressTimeBasis, 'cover');
  assert.equal(e.pages, 85);
  assert.equal(e.sha256, 'c1ab373959ad49f59e9a479f62994fb5af4f75d33bb17605f92a19367ae55b2b');
  assert.equal(e.baseYearRetail, 2010);
  assert.equal(e.baseYearGong, 2010);
  assert.equal(e.baseYearCycle, 2010);
  // 부록 ②-1 소매판매 (2010=100, 계절조정) 총지수 — PDF 62쪽(−58−), 2011-01=106.9
  const r = e.appendix.retail;
  assert.equal(r.fitzPage, 62);
  assert.equal(r.pypdfPage, 62);
  assert.equal(r.printedPage, '- 58 -');
  assert.equal(r.baseYear, 2010);
  assert.equal(r.n, 25);
  assert.equal(r.first, '2011-01');
  assert.equal(r.last, '2013-01');
  assert.equal(r.months['2011-01'], 106.9);
  assert.equal(r.months['2011-11'], 104.2);
  assert.equal(r.months['2012-01'], 106.1);
  assert.equal(r.months['2013-01'], 106.4);
  assert.equal(r.dualAgree, true);
  assert.deepEqual(r.disagree, []);
  assert.deepEqual(r.fitzOnly, []);
  assert.deepEqual(r.pypdfOnly, []);
  assert.deepEqual(r.provisionalMonths, ['2012-12', '2013-01']);
  assert.deepEqual(r.bodyOverlapMismatch, {});
  assert.equal(r.bodyOverlapN, 3);
  // 부록 ② 광공업 지수 — PDF 43쪽(−39−), 2011-01=106.0 .. 2013-01=108.1
  const g = e.appendix.gong;
  assert.equal(g.fitzPage, 43);
  assert.equal(g.printedPage, '- 39 -');
  assert.equal(g.baseYear, 2010);
  assert.equal(g.n, 25);
  assert.equal(g.first, '2011-01');
  assert.equal(g.months['2011-01'], 106.0);
  assert.equal(g.last, '2013-01');
  assert.equal(g.months['2013-01'], 108.1);
  assert.equal(g.dualAgree, true);
  assert.deepEqual(g.disagree, []);
  // 본문 경기종합지수 표(동행지수 순환변동치) — PDF 74쪽(−70−), 2009-08..2012-12 41개월
  const c = e.tables.cycle;
  assert.equal(c.fitzPage, 74);
  assert.equal(c.dualAgree, true);
  assert.equal(c.n, 41);
  assert.equal(Object.keys(c.months).sort()[0], '2009-08');
  assert.equal(Object.keys(c.months).sort().at(-1), '2012-12');
  assert.equal(c.months['2010-05'], 101.1);
  assert.equal(c.months['2009-08'], 98.3); // 동행지수 순환변동치 2009-08 = 98.3 (지수 93.7 아님)
  assert.equal(c.months['2012-12'], 99.2);
  assert.deepEqual(c.disagree, []);
  // 2010=100 기존 최초 판 2013-11 의 cycle 표(2010-06~)와 겹치는 월 값 일치
  const cyc1311 = data.editions.find((x) => x.kind === 'sa' && x.surveyMonth === '2013-11').tables.cycle.months;
  for (const m of ['2010-06', '2011-01', '2012-12']) assert.equal(c.months[m], cyc1311[m], `cycle 겹침 일치 ${m}`);
  // 검증 블록
  const v = data.verification.edition2013_01;
  assert.equal(v.listNo, '272021');
  assert.equal(v.sha256, e.sha256);
  assert.equal(v.pages, 85);
  assert.equal(v.published, '2013-02-28');
  assert.equal(v.pressTime, '2013-02-28 08:00');
  assert.equal(v.officialBoardTitle, '2013년 1월 산업활동동향');
  assert.equal(v.officialBoardDate, '2013-02-28');
  assert.ok(v.officialViewUrl.includes('list_no=272021'));
  assert.equal(v.pdfPage, 62);
  assert.equal(v.printedPage, '- 58 -');
  assert.equal(v.baseYear, 2010);
  assert.equal(v.firstMonth, '2011-01');
  assert.equal(v.firstValue, 106.9);
  assert.equal(v.lastMonth, '2013-01');
  assert.equal(v.lastValue, 106.4);
  assert.equal(v.n, 25);
  assert.equal(v.dualAgree, true);
  assert.deepEqual(v.disagree, []);
  assert.equal(v.verified, true);
  assert.equal(v.gong.firstMonth, '2011-01');
  assert.equal(v.gong.firstValue, 106.0);
  assert.equal(v.cycle.firstMonth, '2009-08');
  assert.equal(v.cycle.lastMonth, '2012-12');
  assert.equal(v.cycle.n, 41);
  // 판 수·요약(82 + 보강 1 = 83개 판)
  assert.deepEqual(data.counts, { sa: 54, emp: 29 });
  assert.equal(data.editions.length, 83);
  assert.equal(data.appendixSummary.saEditions, 54);
  assert.equal(data.appendixSummary.retailEditionsExtracted, 54);
  assert.equal(data.appendixSummary.gongEditionsExtracted, 54);
  assert.equal(data.appendixSummary.retailFirstMonthByBase['2010'], '2011-01');
  assert.equal(data.appendixSummary.retailFirstMonthByBase['2015'], '2016-01');
  assert.equal(data.appendixSummary.retailDisagreeTotal, 0);
  assert.equal(data.appendixSummary.gongDisagreeTotal, 0);
  assert.equal(data.appendixSummary.supplement2013_01.editionsBefore, 82);
  assert.equal(data.appendixSummary.supplement2013_01.editionsAfter, 83);
  // 보강 전 2010=100 최초 판 2013-11 과 겹치는 15개월(2011-11~2013-01)은 2013-01 외 14개월 일치, 2013-01 만 잠정치 개정(106.4→106.5)
  const e1311 = data.editions.find((x) => x.kind === 'sa' && x.surveyMonth === '2013-11');
  const overlap = Object.keys(r.months).filter((m) => e1311.appendix.retail.months[m] != null);
  assert.equal(overlap.length, 15);
  for (const m of overlap) {
    if (m === '2013-01') assert.notEqual(r.months[m], e1311.appendix.retail.months[m]);
    else assert.equal(r.months[m], e1311.appendix.retail.months[m], `겹침 일치 ${m}`);
  }
  // 보강으로 2017 정점창 이력이 10개월 길어짐 (2011-01 원자료 → level3m 2011-04 → priorValid 72~80)
  const toolOut = tool.runAll({ write: false });
  assert.equal(toolOut.perDecision['2017-05'].blocks.b1b.detail.earliestRawMonth, '2011-01');
  assert.equal(toolOut.perDecision['2017-05'].blocks.b1b.detail.priorValid, 72);
  assert.equal(toolOut.perDecision['2018-01'].blocks.b1b.detail.priorValid, 80);
  assert.equal(toolOut.perDecision['2017-05'].coincidentZ.detail.earliestRawMonth, '2009-08');
  assert.equal(toolOut.perDecision['2017-05'].coincidentZ.detail.priorValid, 92);
  assert.equal(toolOut.perDecision['2017-12'].coincidentZ.g, 0.2143);
  // 결과 상태(판정)는 보강 전후로 같다
  const j = readJson('audit/v39/kr-appendix-results.json');
  const kr2017 = j.results.find((x) => x.window_id === 'peak-2017' && x.model === 'KR-D1' && x.definition === 'A2');
  assert.equal(kr2017.status, '미탐');
  assert.equal(kr2017.false_alarms, 1);
  assert.equal(kr2017.evaluable_decision_months, 7);
  const cz2017 = j.results.find((x) => x.window_id === 'peak-2017' && x.model === '동행지수 z-level' && x.definition === 'A2');
  assert.equal(cz2017.status, '미탐');
  assert.equal(cz2017.false_alarms, 0);
  assert.equal(j.superiority_conclusion.includes('검증 불가'), true);
  // manifest
  const manifest = readJson('audit/v39/kr-appendix-manifest.json');
  assert.equal(manifest.data.sha256, sha('data/r39-kr-appendix-vintage-inputs.json'));
  assert.equal(manifest.data.editions.sa, 54);
  assert.equal(manifest.data.editions.emp, 29);
  assert.equal(manifest.keyFacts.edition2013_01.listNo, '272021');
  assert.equal(manifest.keyFacts.edition2013_01.sha256, 'c1ab373959ad49f59e9a479f62994fb5af4f75d33bb17605f92a19367ae55b2b');
  assert.equal(manifest.keyFacts.edition2013_01.pdfPage, 62);
  assert.equal(manifest.keyFacts.edition2013_01.firstValue, 106.9);
});

test('V39-10 보호 대상 diff 0: v38 원본·실전 자산·동결 원장·계약·앱·v37 스크립트·v36/v37 감사물 불변', () => {
  for (const [rel, base] of Object.entries(PROTECTED_BASELINE)) {
    assert.equal(sha(rel), base, `보호 대상 변경됨: ${rel}`);
  }
  for (const rel of LEDGER_FILES) assertLedgerAppendOnly(assert, rel);
  for (const [rel, base] of Object.entries(REFRESHABLE_BASELINE)) {
    const r = checkRefreshable(ROOT, rel, { baselineHash: base, baselineAt: REFRESHABLE_BASELINE_AT });
    assert.ok(r.ok, `${rel}: ${r.reason}`);
  }
  assert.ok(fs.existsSync(path.join(ROOT, 'tools/v38_kr_vintage_recheck.mjs')));
  assert.ok(fs.existsSync(path.join(ROOT, 'tools/v37_two_tables.mjs')));
  for (const rel of ['audit/v39/kr-appendix-inputs.csv', 'audit/v39/kr-appendix-computability.csv', 'audit/v39/kr-appendix-results.csv', 'audit/v39/kr-appendix-results.json', 'audit/v39/kr-appendix-manifest.json', 'data/r39-kr-appendix-vintage-inputs.json', 'docs/r39-kr-appendix-report.md', 'tools/v39_kr_appendix_recheck.mjs']) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `산출물 누락: ${rel}`);
  }
});
