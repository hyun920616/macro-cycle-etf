/**
 * 로드맵 90 v35 — 2항목(한국: KR-D1 당시 데이터 복원 조사) 테스트
 *
 *  - 2020-05 광공업생산 전월비: 6/29 컷오프 없음 → 6/30 최초 -6.7% → 7/30 그대로 -6.7%
 *    → 7/31 개정 -7.0% (광공업생산이며 전산업생산 아님. 증감률을 지수 원값 자리에 넣지 않음)
 *  - 소매판매·취업자도 각각 개정 여부를 확인(4.6→4.5→4.6 / 26,657→K-Rev 26,634)
 *  - 2017-09 전환점: 최초 0.1% → 0.2% → 0.4%, 기준연도 개편판(2015=100)은 섞지 않음
 *  - Partial Vintage / K-Rev / K-Live 분리, 빈칸은 값 null·'미확정'(최신값 대체·외삽 없음)
 *  - 공식 선행지수 구성 대조로 보고서의 '광공업생산·소매·고용이 선행지수에 직접 포함' 오기 정정
 *    (실제 신호 중복은 별개 진단)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(import.meta.dirname, '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const sha = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');

const probe = await import('../tools/roadmap90_kr_vintage.mjs');
const sources = probe.loadSources();
const kr3Series = probe.loadKr3Series();
const cells = probe.buildCells(sources, kr3Series);
const out = readJson('data/roadmap-90-kr-vintage-probe.json');

test('v35-2① 2020-05 광공업생산 전월비: 6/29 미공표 → 6/30·7/30 -6.7% → 7/31 이후 -7.0%', () => {
  const a = probe.resolveAsOf(cells, 'KR-B1p', '2020-05', '2020-06-29');
  assert.equal(a.status, 'NOT_YET_RELEASED');
  assert.equal(a.value, null);
  assert.equal(a.missingReason, 'NOT_YET_RELEASED');

  const b = probe.resolveAsOf(cells, 'KR-B1p', '2020-05', '2020-06-30');
  assert.equal(b.status, 'AVAILABLE');
  assert.equal(b.momPct, -6.7);
  assert.equal(b.index, 96.4);
  assert.equal(b.published, '2020-06-30');
  assert.equal(b.edition, 'FIRST_RELEASE');
  assert.equal(b.baseYear, 2015);
  assert.equal(b.observationMonth, '2020-05');

  const c = probe.resolveAsOf(cells, 'KR-B1p', '2020-05', '2020-07-30');
  assert.equal(c.status, 'AVAILABLE');
  assert.equal(c.momPct, -6.7);
  assert.equal(c.published, '2020-06-30');
  assert.equal(c.edition, 'FIRST_RELEASE');

  const d = probe.resolveAsOf(cells, 'KR-B1p', '2020-05', '2020-07-31');
  assert.equal(d.status, 'AVAILABLE');
  assert.equal(d.momPct, -7.0);
  assert.equal(d.index, 96.2);
  assert.equal(d.published, '2020-07-31');
  assert.equal(d.edition, 'REVISED');
  assert.equal(d.observationMonth, '2020-05');
  assert.equal(d.pages.summary, 11);
  assert.equal(d.pages.index, 51);

  /* 광공업생산이며 전산업생산이 아니다: 전산업생산 2020-05 전월비(-1.2)를 쓰지 않는다 */
  assert.equal(cells['KR-B1p']['2020-05'].seriesLabel, '광공업생산지수(계절조정)');
  assert.ok(!String(cells['KR-B1p']['2020-05'].seriesLabel).includes('전산업'));
  assert.notEqual(d.momPct, -1.2);
  /* 증감률(momPct)을 모델 지수 원값(value) 자리에 넣지 않는다 */
  assert.equal(cells['KR-B1p']['2020-05']['Partial Vintage'].value, 96.4);
  assert.notEqual(cells['KR-B1p']['2020-05']['Partial Vintage'].value, cells['KR-B1p']['2020-05']['Partial Vintage'].momPct);
  assert.equal(cells['KR-B1p']['2020-05']['K-Rev'].value, 90.8, 'K-Rev 현행 개정치(2020=100)는 따로 유지');
});

test('v35-2② 소매판매도 개별 확인: 2020-05 4.6%/115.5 → 7/31 4.5%/115.4 → 8/31 4.6%/115.5', () => {
  const a = probe.resolveAsOf(cells, 'KR-B1b', '2020-05', '2020-06-29');
  assert.equal(a.status, 'NOT_YET_RELEASED');
  const b = probe.resolveAsOf(cells, 'KR-B1b', '2020-05', '2020-06-30');
  assert.equal(b.momPct, 4.6);
  assert.equal(b.index, 115.5);
  const c = probe.resolveAsOf(cells, 'KR-B1b', '2020-05', '2020-07-30');
  assert.equal(c.momPct, 4.6);
  const d = probe.resolveAsOf(cells, 'KR-B1b', '2020-05', '2020-07-31');
  assert.equal(d.momPct, 4.5);
  assert.equal(d.index, 115.4);
  assert.equal(d.edition, 'REVISED');
  const e = probe.resolveAsOf(cells, 'KR-B1b', '2020-05', '2020-08-31');
  assert.equal(e.momPct, 4.6);
  assert.equal(e.index, 115.5);
  /* 개정 이력이 first release + revisions 에 남는다 */
  const revs = cells['KR-B1b']['2020-05']['Partial Vintage'].revisions;
  assert.ok(revs.length >= 2);
  assert.equal(revs[0].published, '2020-07-31');
  assert.equal(revs[0].momPct, 4.5);
  assert.ok(revs.every((r) => r.sourceId && r.pages.summary));
});

test('v35-2③ 취업자도 개별 확인: 2020-05 최초 26,657천명(sa)·26,930(원계열), K-Rev 26,634(-23)', () => {
  const a = probe.resolveAsOf(cells, 'KR-B2', '2020-05', '2020-06-09');
  assert.equal(a.status, 'NOT_YET_RELEASED');
  const b = probe.resolveAsOf(cells, 'KR-B2', '2020-05', '2020-06-10');
  assert.equal(b.status, 'AVAILABLE');
  assert.equal(b.value, 26657);
  assert.equal(b.rawValue, 26930);
  assert.equal(b.unit, '천명');
  assert.equal(b.seasonalAdjustment, '계절조정');
  assert.equal(b.edition, 'FIRST_RELEASE');
  assert.equal(cells['KR-B2']['2020-05']['K-Rev'].value, 26634);
  const cell = cells['KR-B2']['2020-05']['Partial Vintage'];
  assert.ok(cell.revisions.some((r) => r.status === 'K_REV_NET_DIFFERENCE_ONLY' && /-23/.test(r.note)));
  /* 2017-09 취업자: 최초 26,599(10/18), 다음 달 판본(11/15)에서도 26,599 유지, K-Rev 26,780 */
  const c = probe.resolveAsOf(cells, 'KR-B2', '2017-09', '2017-10-17');
  assert.equal(c.status, 'NOT_YET_RELEASED');
  const d = probe.resolveAsOf(cells, 'KR-B2', '2017-09', '2017-10-18');
  assert.equal(d.value, 26599);
  assert.equal(d.rawValue, 26844);
  const e = probe.resolveAsOf(cells, 'KR-B2', '2017-09', '2017-11-15');
  assert.equal(e.value, 26599, '다음 달 판본(2017-10월분)에서도 9월 값은 그대로');
  assert.equal(cells['KR-B2']['2017-09']['Partial Vintage'].revisions[0].status, 'NO_CHANGE');
  assert.equal(cells['KR-B2']['2017-09']['K-Rev'].value, 26780);
});

test('v35-2④ 2017-09 전환점: 광공업 0.1%→0.2%→0.4% 개정, 개편 기준연도(2015=100)는 분리', () => {
  const a = probe.resolveAsOf(cells, 'KR-B1p', '2017-09', '2017-10-30');
  assert.equal(a.status, 'NOT_YET_RELEASED');
  const first = probe.resolveAsOf(cells, 'KR-B1p', '2017-09', '2017-10-31');
  assert.equal(first.momPct, 0.1);
  assert.equal(first.index, 110.8);
  assert.equal(first.baseYear, 2010);
  const r1 = probe.resolveAsOf(cells, 'KR-B1p', '2017-09', '2017-11-30');
  assert.equal(r1.momPct, 0.2);
  assert.equal(r1.index, 110.9);
  const r2 = probe.resolveAsOf(cells, 'KR-B1p', '2017-09', '2017-12-28');
  assert.equal(r2.momPct, 0.4);
  assert.equal(r2.index, 111.1);
  /* 관측월은 9월 그대로 — 10월 값으로 대체되지 않는다 */
  assert.equal(r2.observationMonth, '2017-09');
  const cell = cells['KR-B1p']['2017-09']['Partial Vintage'];
  assert.equal(cell.revisions.length, 2);
  assert.deepEqual(cell.revisions.map((r) => r.momPct), [0.2, 0.4]);
  /* 2018-03-02 의 2015=100 개편판은 같은 기준연도 개정 이력에 섞지 않는다 */
  assert.ok(cell.crossBaseEditions.length >= 1);
  assert.ok(cell.crossBaseEditions.every((r) => r.baseYear === 2015));
  assert.ok(cell.reports.every((r) => r.baseYear === 2010));
  /* 소매판매 2017-09: 전월비 3.1% 유지, 지수 125.5→125.6 */
  const rf = probe.resolveAsOf(cells, 'KR-B1b', '2017-09', '2017-10-31');
  assert.equal(rf.momPct, 3.1);
  assert.equal(rf.index, 125.5);
  const rl = probe.resolveAsOf(cells, 'KR-B1b', '2017-09', '2017-12-28');
  assert.equal(rl.momPct, 3.1);
  assert.equal(rl.index, 125.6);
});

test('v35-2⑤ 트랙 분리·빈칸 미확정·외삽 없음·커버리지 분모', () => {
  for (const sid of ['KR-B1p', 'KR-B1b', 'KR-B2']) {
    for (const month of sources.surveyMonths) {
      const c = cells[sid][month];
      assert.ok(c['K-Rev'] && c['Partial Vintage'] && c['K-Live'], `${sid} ${month} 트랙 누락`);
      assert.equal(c['K-Live'].status, '미확정');
      assert.equal(c['K-Live'].value, null);
      const pv = c['Partial Vintage'];
      if (pv.status === '미확정') {
        assert.equal(pv.value, null, `${sid} ${month} 미확정 칸은 null`);
        assert.notEqual(pv.value, c['K-Rev'].value, '미확정 칸을 K-Rev 값으로 메우지 않는다');
      } else {
        assert.ok(pv.firstRelease?.sourceId && pv.firstRelease?.pages?.summary);
        assert.ok(pv.unit);
        if (sid === 'KR-B2') assert.equal(pv.baseYear, null, '취업자 수는 지수 기준연도 없음');
        else assert.ok(pv.baseYear, `${sid} 기준연도`);
        assert.ok('value' in pv && 'momPct' in pv);
      }
    }
  }
  const cov = out.coverage.perSeries;
  assert.deepEqual(cov['KR-B1p'].partialVintageRestored, { numerator: 20, denominator: 20, pct: 100 });
  assert.deepEqual(cov['KR-B1b'].partialVintageRestored, { numerator: 20, denominator: 20, pct: 100 });
  assert.deepEqual(cov['KR-B2'].partialVintageRestored, { numerator: 5, denominator: 20, pct: 25 });
  assert.equal(cov['KR-B2'].missingMonths.count, 15);
  assert.equal(cov['KR-B1p'].transformReadyMonths.count, 14);
  assert.equal(cov['KR-B1b'].transformReadyMonths.count, 14);
  assert.equal(cov['KR-B2'].transformReadyMonths.count, 1);
  assert.equal(out.coverage.krD1.partialVintageTransformReady.count, 1);
  assert.match(out.coverage.krD1.status, /미검증|PARTIAL/);
  assert.deepEqual(cov['KR-B1p'].kLiveAvailable, { numerator: 0, denominator: 20, pct: 0 });
  assert.deepEqual(cov['KR-B1p'].evaluationWindowPartialVintage, { numerator: 20, denominator: 120, pct: 16.7 });
  assert.deepEqual(cov['KR-B2'].evaluationWindowPartialVintage, { numerator: 5, denominator: 120, pct: 4.2 });
  assert.equal(out.integrity.noEstimatedFill, true);
});

test('v35-2⑥ 선행지수 구성 오기 정정 — 구성 대조와 신호 중복은 별개 진단', () => {
  const comp = out.compositionCheck;
  assert.equal(comp.verdict.startsWith('오기(WRONG)'), true);
  assert.equal(comp.leadingContains.industrialProduction, false);
  assert.equal(comp.leadingContains.retailSales, false);
  assert.equal(comp.leadingContains.employedPersons, false);
  assert.equal(comp.coincidentContains.industrialProduction, true);
  assert.equal(comp.coincidentContains.retailSales, true);
  assert.equal(comp.coincidentContains.nonAgriculturalEmployment, true);
  assert.equal(comp.laggingContains.employedPersons, true);
  assert.equal(comp.classification['광공업생산'].group, '동행(Coincident)');
  assert.equal(comp.classification['소매판매'].group, '동행(Coincident)');
  assert.equal(comp.classification['취업자'].group, '후행(Lagging)');
  assert.equal(comp.official.leading.length, 7);
  assert.equal(comp.official.coincident.length, 7);
  assert.equal(comp.official.lagging.length, 5);
  /* 신호 중복 진단은 별도 객체로 존재하고 K-Rev 참고 전용임을 밝힌다 */
  const so = out.signalOverlapDiagnostic;
  assert.equal(so.status, 'K-REV_DIAGNOSTIC_ONLY');
  assert.ok(so.window.months >= 100);
  for (const sid of ['KR-B1p', 'KR-B1b', 'KR-B2']) {
    assert.equal(typeof so.perSeries[sid].pearsonWithLeading3m, 'number');
    assert.ok(so.perSeries[sid].directionAgree.denominator >= 100);
  }
  /* 후보·계약 파일은 바꾸지 않았다 */
  assert.equal(sha('data/roadmap-90-step2-candidates.json'), 'a1e1c36e227aee8047391c9cfed3c21b16c4445db9e05c6b5213a00fdc8376ad');
  assert.equal(sha('data/data-contract-1b.json'), '864fd40441306755ec681eebc337e42112dd7fcf932605704a17d87d3eb7bc50');
  assert.equal(comp.lockedObjects.candidatesSha256, sha('data/roadmap-90-step2-candidates.json'));
});

test('v35-2⑦ 근거 해시·페이지 완비, 원문 없이 값을 지어내지 않음, 재생 생성 결정적', () => {
  assert.equal(out.schema, 'roadmap-90-kr-vintage-probe/v1');
  assert.equal(out.integrity.sourceHashLengthsOk, true);
  assert.equal(out.integrity.everyCellReportHasKnownSource, true);
  for (const [id, s] of Object.entries(out.sourceRegister)) {
    assert.match(s.sha256, /^[0-9a-f]{64}$/, `${id} 해시`);
    assert.ok(s.url && s.publisher && s.kind, `${id} 메타데이터`);
  }
  /* 핵심 원문 해시가 자료의 출처 기록과 같다 */
  assert.equal(out.sourceRegister['sa-2020-06-30-383475'].published, '2020-06-30');
  assert.equal(out.sourceRegister['sa-2020-07-31-384204'].published, '2020-07-31');
  assert.equal(out.sourceRegister['sa-2017-10-31-364128'].published, '2017-10-31');
  assert.equal(out.sourceRegister['emp-2020-06-10-382910'].published, '2020-06-10');
  assert.equal(out.sourceRegister['emp-2017-10-18-363732'].published, '2017-10-18');
  /* 결정적 생성: 같은 입력이면 바이트가 같은 객체를 낸다 */
  const again = probe.buildProbe({ sources, kr3Series });
  assert.deepEqual(JSON.parse(JSON.stringify(again)), out);
});
