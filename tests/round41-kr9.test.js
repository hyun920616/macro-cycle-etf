/**
 * 41라운드 — 한국 9지표 ECOS 자동 수집(`tools/build_manual_kr.mjs`).
 *
 * 잠그는 것
 *  ① 계열 선택·계산이 발표치와 같은가 (전월비·전년동월비·전년동월차이·레벨·분기)
 *  ② 급변 가드가 그 지표만 멈추고 나머지는 정상 반영하는가
 *  ③ kr-4(수출)는 값·발표일·점수행이 그대로인가
 *  ④ 1번 탭 실전 점수행(excelScoreRows)과 국면 적합도(겨울 19.0 · 봄 17.33 · 여름 70.0 · 가을 55.33)가 그대로인가
 *  ⑤ 픽스처 메타(자동 9 / 수동 1)와 저장 표기(15.0·60.0)가 저장소 관례를 지키는가
 *
 * ECOS 호출은 하지 않는다 — 순수 함수에 모의 계열을 넣어 검증한다(네트워크·키 없이 돈다).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { legacyRegimeTable } from '../engine/scoring.js';
import { live, macroKR2612 } from './helpers.mjs';
import {
  KR_AUTO,
  KR_MANUAL_IDS,
  normalizeTime,
  parseEcos,
  ecosUrl,
  deriveSeries,
  candidateOf,
  checkGuard,
  ruleReleaseDate,
  ruleNextRelease,
  releaseInfo,
  obsDateOf,
  prevObsKeyOf,
  buildFixture,
  toJsonText,
} from '../tools/build_manual_kr.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const { macroKR } = live;
const def = (id) => KR_AUTO.find((d) => d.id === id);
const mk = (pairs) => pairs.map(([m, v]) => ({ m, v }));

/* ---------------- ① 계산 ---------------- */

test('41-① 계열 선택·계산 — 발표치와 같은 값이 나온다(2026-12-17 ECOS 실측)', () => {
  /* kr-6 소매판매 MoM: T3(계절조정) 지수의 전월비. -4.2 / 3.5 / -1.8 */
  const retail = mk([
    ['2026-06', 105.9],
    ['2026-07', 103.2],
    ['2026-08', 101.3],
    ['2026-09', 104.8],
    ['2026-10', 100.4],
  ]);
  const c6 = candidateOf(def('kr-6'), retail);
  assert.equal(c6.current, -4.2, '10월 MoM');
  assert.equal(c6.prior, 3.5, '9월 MoM');
  assert.equal(c6.prior2, -1.8, '8월 MoM');
  assert.equal(c6.obsDate, '2026-10-31');

  /* kr-9 CPI YoY: 총지수의 전년동월비 2.7 / 2.8 / 2.9 */
  const cpi = mk([
    ['2025-08', 117.06],
    ['2025-09', 117.06],
    ['2025-10', 117.42],
    ['2025-11', 117.2],
    ['2026-08', 120.05],
    ['2026-09', 120.43],
    ['2026-10', 120.73],
    ['2026-11', 120.4],
  ]);
  const c9 = candidateOf(def('kr-9'), cpi);
  assert.equal(c9.current, 2.7);
  assert.equal(c9.prior, 2.8);
  assert.equal(c9.prior2, 2.9);

  /* kr-8 취업자 증감: 수준값(천명)의 전년동월 차이 — 93 / 139 / 112 (±1천명 오차) */
  const emp = mk([
    ['2025-08', 29152],
    ['2025-09', 29154],
    ['2025-10', 29040],
    ['2025-11', 29046],
    ['2026-08', 29151],
    ['2026-09', 29266],
    ['2026-10', 29179],
    ['2026-11', 29139],
  ]);
  const c8 = candidateOf(def('kr-8'), emp);
  assert.equal(c8.current, 93);
  assert.equal(c8.prior, 139);
  assert.equal(c8.prior2, 112);
  assert.equal(c8.change, -46);

  /* kr-5 실질 GDP QoQ: 분기 키 그대로 */
  const gdp = mk([
    ['2025Q4', -0.1],
    ['2026Q1', 1.8],
    ['2026Q2', 0.6],
    ['2026Q3', 1.1],
  ]);
  const c5 = candidateOf(def('kr-5'), gdp);
  assert.equal(c5.current, 1.1);
  assert.equal(c5.prior, 0.6);
  assert.equal(c5.prior2, 1.8);
  assert.equal(c5.obsDate, '2026-09-30');

  /* 레벨 지표 — 선행·동행·CBSI·실업률·기준금리 */
  const lead = mk([
    ['2026-08', 104.2],
    ['2026-09', 104.1],
    ['2026-10', 103.7],
  ]);
  const c1 = candidateOf(def('kr-1'), lead);
  assert.deepEqual([c1.current, c1.prior, c1.prior2, c1.change], [103.7, 104.1, 104.2, -0.4]);

  const rate = mk([
    ['2026-09', 3.0],
    ['2026-10', 3.0],
    ['2026-11', 3.25],
  ]);
  const c10 = candidateOf(def('kr-10'), rate);
  assert.deepEqual([c10.current, c10.prior, c10.prior2, c10.change], [3.25, 3.0, 3.0, 0.25]);
});

test('41-①-b 전월비·전년동월비는 이전 시점이 없으면 만들지 않는다(이웃 달 대체 없음)', () => {
  const { derived } = deriveSeries(mk([['2026-10', 100.4]]), 'mom');
  assert.equal(derived.size, 0, '이전 달이 없으면 MoM 을 만들지 않는다');
  const yoy = deriveSeries(mk([['2026-10', 120.73]]), 'yoy');
  assert.equal(yoy.derived.size, 0, '1년 전이 없으면 YoY 을 만들지 않는다');
});

/* ---------------- ② 가드 ---------------- */

test('41-② 급변 가드 — 레벨은 ±40%, 증감률은 절대 폭. 같은 관측월(개정)은 막지 않는다', () => {
  const prevLevel = { id: 'kr-1', current: 103.7, obsDate: '2026-10-31' };
  const okLevel = checkGuard(def('kr-1'), prevLevel, { current: 105.0, prior: 103.7, prior2: 104.1, obsKey: '2026-11', obsDate: '2026-11-30' });
  assert.equal(okLevel.ok, true);

  /* 상대 ±40% 가드 — 실업률 2.0 → 3.2 는 +60% 라 막는다(상식 범위 0~15 안이므로 가드가 잡는다). */
  const trip = checkGuard(def('kr-7'), { id: 'kr-7', current: 2.0, obsDate: '2026-10-31' }, { current: 3.2, prior: 2.0, prior2: 2.0, obsKey: '2026-11', obsDate: '2026-11-30' });
  assert.equal(trip.ok, false, '±40% 넘으면 반영 중단');
  assert.match(trip.reason, /급변 가드/);
  const pass = checkGuard(def('kr-7'), { id: 'kr-7', current: 2.0, obsDate: '2026-10-31' }, { current: 2.4, prior: 2.0, prior2: 2.0, obsKey: '2026-11', obsDate: '2026-11-30' });
  assert.equal(pass.ok, true, '+20% 는 통과');

  /* 같은 관측월이면 개정치 — 급변 가드를 걸지 않는다(새 발표분이 아니라 같은 발표분의 수정). */
  const revision = checkGuard(def('kr-7'), { id: 'kr-7', current: 2.0, obsDate: '2026-10-31' }, { current: 3.2, prior: 2.0, prior2: 2.0, obsKey: '2026-10', obsDate: '2026-10-31' });
  assert.equal(revision.ok, true);

  /* 증감률 지표는 상대 ±40% 대신 절대 폭 — 소매판매 -4.2 → 3.5 는 정상(상대 183%) */
  const prevRetail = { id: 'kr-6', current: -4.2, obsDate: '2026-10-31' };
  const flip = checkGuard(def('kr-6'), prevRetail, { current: 3.5, prior: -4.2, prior2: 3.5, obsKey: '2026-11', obsDate: '2026-11-30' });
  assert.equal(flip.ok, true, '부호가 뒤집혀도 절대 폭 안이면 통과');
  const big = checkGuard(def('kr-6'), prevRetail, { current: 20.0, prior: -4.2, prior2: 3.5, obsKey: '2026-11', obsDate: '2026-11-30' });
  assert.equal(big.ok, false, '절대 15%p 를 넘으면 중단');

  /* 상식 범위 밖(지수 150 등)도 막는다 */
  const weird = checkGuard(def('kr-2'), { current: 101.8, obsDate: '2026-10-31' }, { current: 30, prior: 101.8, prior2: 102.2, obsKey: '2026-11', obsDate: '2026-11-30' });
  assert.equal(weird.ok, false);
  assert.match(weird.reason, /상식 범위/);
});

test('41-②-b 가드가 걸린 지표만 이전 값을 유지하고, 나머지는 새 값으로 바뀐다', () => {
  const prev = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures/macro-kr.json'), 'utf8'));
  const oldById = new Map(prev.indicators.map((i) => [i.id, i]));
  const candidates = new Map();
  for (const d of KR_AUTO) {
    const o = oldById.get(d.id);
    candidates.set(d.id, { id: d.id, obsKey: '2026-11', months: ['2026-11', '2026-10', '2026-09'], obsDate: '2026-11-30', current: o.current, prior: o.prior, prior2: o.prior2, change: o.change });
  }
  const guardResults = new Map(KR_AUTO.map((d) => [d.id, { ok: true, reason: null }]));
  guardResults.set('kr-3', { ok: false, reason: '급변 가드(상대 ±40%)' });
  const releaseMap = new Map(KR_AUTO.map((d) => [d.id, { releaseDate: null, releaseDateBasis: 'observed-in-build', nextRelease: null, nextReleaseEstimated: false }]));

  const { fixture, blocked } = buildFixture({ prev, candidates, guardResults, releaseMap, runDateISO: '2026-12-18', dailyObs: new Map() });
  assert.deepEqual(blocked.map((b) => b.id), ['kr-3']);
  const cbsi = fixture.indicators.find((i) => i.id === 'kr-3');
  assert.equal(cbsi.current, oldById.get('kr-3').current, '가드 걸린 지표는 이전 값 유지');
  assert.match(cbsi.autoBlocked.reason, /급변 가드/);
  const lei = fixture.indicators.find((i) => i.id === 'kr-1');
  assert.equal(lei.obsDate, '2026-11-30', '정상 지표는 새 관측월로 갱신');
  assert.equal(fixture.autoCollection.blocked.length, 1);
});

/* ---------------- ③ kr-4 수동 유지 ---------------- */

test('41-③ 수출 증감률(kr-4)은 값·발표일·점수행이 그대로 수동으로 남는다', () => {
  const prev = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures/macro-kr.json'), 'utf8'));
  const old = prev.indicators.find((i) => i.id === 'kr-4');
  const candidates = new Map();
  const guardResults = new Map();
  for (const d of KR_AUTO) guardResults.set(d.id, { ok: false, reason: '테스트' });
  const { fixture } = buildFixture({ prev, candidates, guardResults, releaseMap: new Map(), runDateISO: '2026-12-18', dailyObs: new Map() });
  const kr4 = fixture.indicators.find((i) => i.id === 'kr-4');
  for (const k of ['current', 'prior', 'prior2', 'change', 'obsDate', 'releaseDate', 'nextRelease', 'source', 'note']) {
    assert.deepEqual(kr4[k], old[k], `kr-4 ${k} 보존`);
  }
  assert.equal(kr4.auto, false);
  assert.deepEqual(KR_MANUAL_IDS, ['kr-4']);
  assert.equal(KR_AUTO.length, 9, '자동 9개');
  assert.ok(!KR_AUTO.some((d) => d.id === 'kr-4'));
});

/* ---------------- ④ 점수 불변 ---------------- */

test('41-④ 1번 탭 실전 점수행과 국면 적합도가 그대로다(겨울 19.0 · 봄 17.33 · 여름 70.0 · 가을 55.33)', () => {
  /* 숫자는 그날(2026-12-27) 자료로만 맞춘다. 새 발표가 들어오면 적합도는 바뀌는 것이 정상이다. */
  const fit = legacyRegimeTable('kr', macroKR2612.indicators).fitness.current;
  assert.equal(Number(fit.winter.toFixed(2)), 19.0);
  assert.equal(Number(fit.spring.toFixed(2)), 17.33);
  assert.equal(Number(fit.summer.toFixed(2)), 70.0);
  assert.equal(Number(fit.autumn.toFixed(2)), 55.33);

  const table = legacyRegimeTable('kr', macroKR.indicators);
  /* 픽스처의 excelScoreRows 는 엔진 계산과 1:1 이어야 한다(손으로 맞추지 않는다). */
  macroKR.indicators.forEach((ind, i) => {
    const row = table.rows[i];
    for (const r of ['winter', 'spring', 'summer', 'autumn']) {
      assert.equal(ind.excelScoreRows[r][0], row.current[r], `${ind.id} ${r}`);
      const p = 'prior' + r[0].toUpperCase() + r.slice(1);
      assert.equal(ind.excelScoreRows[p][0], row.prior[r], `${ind.id} ${p}`);
    }
  });
  /* kr-8 이 94 → 93 으로 바뀌어도 점수는 그대로(임계 안쪽) */
  const emp = macroKR2612.indicators.find((i) => i.id === 'kr-8');
  assert.equal(emp.excelScoreRows.winter[0], 1);
  assert.equal(emp.excelScoreRows.autumn[0], 2);
});

/* ---------------- ⑤ 메타·표기 ---------------- */

test('41-⑤ 픽스처 메타 — 자동 9 / 수동 1 이 화면 라벨과 지표 플래그에 함께 적힌다', () => {
  assert.equal(macroKR.snapshot.kind, 'auto-9-manual-1');
  assert.match(macroKR.snapshot.label, /자동 9 \+ 수동 1/);
  assert.match(macroKR.snapshot.label, /kr-4/);
  const auto = macroKR.indicators.filter((i) => i.auto);
  assert.equal(auto.length, 9);
  assert.equal(macroKR.indicators.length - auto.length, 1);
  assert.equal(macroKR.autoCollection.enabled, true);
  assert.equal(macroKR.autoCollection.script, 'tools/build_manual_kr.mjs');
  assert.deepEqual(macroKR.autoCollection.autoIds, ['kr-1', 'kr-2', 'kr-3', 'kr-5', 'kr-6', 'kr-7', 'kr-8', 'kr-9', 'kr-10']);
  assert.deepEqual(macroKR.autoCollection.manualIds, ['kr-4']);
});

test('41-⑤-b 저장 표기 — 무게·허용일수·값은 저장소 관례(15.0·60.0)대로 쓴다', () => {
  const text = toJsonText({ weightTotal: 100, indicators: [{ weight: 15, allowDays: 60, current: 2, prior: 3.25, prior2: -4.2 }] });
  assert.match(text, /"weightTotal": 100\.0/);
  assert.match(text, /"weight": 15\.0/);
  assert.match(text, /"allowDays": 60\.0/);
  assert.match(text, /"current": 2\.0/);
  assert.match(text, /"prior": 3\.25/);
  assert.match(text, /"prior2": -4\.2/);
});

test('41-⑤-c ECOS 응답 파싱 — 시점 표기를 YYYY-MM · YYYYQn 으로 정규화한다', () => {
  assert.equal(normalizeTime('202610'), '2026-10');
  assert.equal(normalizeTime('2026Q3'), '2026Q3');
  assert.equal(normalizeTime('20261126'), '2026-11-26');
  const rows = parseEcos(
    JSON.stringify({ StatisticSearch: { list_total_count: 2, row: [{ TIME: '202610', DATA_VALUE: '103.7' }, { TIME: '202609', DATA_VALUE: '104.1' }] } }),
  );
  assert.deepEqual(rows, [
    { m: '2026-10', v: 103.7 },
    { m: '2026-09', v: 104.1 },
  ]);
  assert.throws(() => parseEcos(JSON.stringify({ RESULT: { CODE: 'ERROR-301', MESSAGE: '조회건수 값의 타입이 유효하지 않습니다' } })), /ERROR-301/);
  const url = ecosUrl({ stat: '901Y067', freq: 'M', start: '202607', end: '202611', items: ['I16E'] }, 'KEY', 1, 10);
  assert.equal(url, 'https://ecos.bok.or.kr/api/StatisticSearch/KEY/json/kr/1/10/901Y067/M/202607/202611/I16E/');
});

test('41-⑤-d 발표일 — 규칙으로 다음 발표일을 만들고, 확인된 발표일이 있으면 그대로 둔다', () => {
  const industry = def('kr-1');
  assert.equal(ruleReleaseDate(industry, '2026-10'), '2026-11-30', '산업활동동향은 익월 말일');
  assert.equal(ruleNextRelease(industry, '2026-10'), '2026-12-31', '다음 발표는 그 다음 달 말일(추정)');
  assert.equal(ruleReleaseDate(def('kr-9'), '2026-11'), '2026-12-02', '물가는 익월 초');
  assert.equal(ruleReleaseDate(def('kr-3'), '2026-11'), '2026-11-25', '기업경기조사는 같은 달 하순');
  assert.equal(ruleNextRelease(def('kr-5'), '2026Q3'), null, '분기 속보 일정은 미공표 → null');

  /* 같은 관측월 + 확인된 발표일 → 그대로 유지(verified) */
  const verified = releaseInfo(industry, { obsKey: '2026-10' }, { obsDate: '2026-10-31', releaseDate: '2026-11-30', nextRelease: '2026-12-30' }, '2026-12-17');
  assert.equal(verified.releaseDate, '2026-11-30');
  assert.equal(verified.releaseDateBasis, 'verified');
  assert.equal(verified.nextRelease, '2026-12-30');

  /* 관측월이 새로 바뀌면 이번 실행에서 처음 본 발표분 → 실행일 */
  const fresh = releaseInfo(industry, { obsKey: '2026-11' }, { obsDate: '2026-10-31', releaseDate: '2026-11-30', nextRelease: '2026-12-30' }, '2026-12-30');
  assert.equal(fresh.releaseDate, '2026-12-30');
  assert.equal(fresh.releaseDateBasis, 'observed-in-build');

  /* 분기 지표의 이전 obsDate(2026-09-30)는 2026Q3 로 읽는다 — 같은 분기를 새 발표로 오해하지 않는다 */
  assert.equal(prevObsKeyOf(def('kr-5'), { obsDate: '2026-09-30' }), '2026Q3');
  assert.equal(obsDateOf('2026Q3'), '2026-09-30');
});
