/**
 * 26라운드 — 수동 데이터 갱신(사용자 지시: "수동데이터 모두 위임").
 *
 *  - 미국 ISM 3종: 2026년 11월 발표분(제조업 55.4 · 신규주문 56.9 · 서비스 55.8)으로 3개월치를 밀고,
 *    기준월 2026-11 · 발표일 · 다음 발표일을 채운다.
 *  - 한국 수동 10종: 2026-12-15 시점에 공식 발표가 나온 11월 수출 · 3분기 GDP 잠정(1.1%) ·
 *    11월 CPI(2.7%)를 갱신하고, 2026-12-17에는 11월 수출 확정치(100.3%)와 11월 고용동향
 *    (실업률 2.0% · 취업자 +94천명)을 반영했다. 나머지는 다음 발표일을 채운다.
 *  - 갱신 뒤 2026-12-15 기준으로 ISM 3종의 D+45 경계가 사라지고(FRESH),
 *    엑셀 점수 행(excelScoreRows)이 엔진 계산과 어긋나지 않는지 잠근다.
 *
 * 값의 출처는 fixtures/macro-us.json · macro-kr.json 의 source 필드(공식 발표 URL)다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { macroUS, macroKR } from './helpers.mjs';
import { legacyRegimeTable } from '../engine/scoring.js';
import { dataQuality } from '../engine/gates.js';
import { softHardDivergence } from '../engine/cycle.js';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const by = (f, id) => f.indicators.find((i) => i.id === id);
const REG = ['winter', 'spring', 'summer', 'autumn'];

test('26-① 미국 ISM 3종 — 2026년 11월 발표분으로 3개월치가 어긋나지 않는다', () => {
  const want = [
    ['us-1', 55.4, 55.5, 54.5, '2026-12-01'],
    ['us-2', 56.9, 55.5, 55.3, '2026-12-01'],
    ['us-3', 55.8, 54.5, 54.9, '2026-12-03'],
  ];
  for (const [id, cur, prior, prior2, released] of want) {
    const ind = by(macroUS, id);
    assert.equal(ind.current, cur, `${id} current`);
    assert.equal(ind.prior, prior, `${id} prior(10월)`);
    assert.equal(ind.prior2, prior2, `${id} prior2(9월)`);
    assert.equal(ind.obsDate, '2026-11-30', `${id} 기준월`);
    assert.equal(ind.releaseDate, released, `${id} 발표일`);
    assert.match(ind.source, /ismworld\.org/, `${id} 공식 출처`);
    assert.equal(ind.stale, 'FRESH', `${id} 상태`);
  }
  // 직전월(10월) 값이 ISM 10월 보도자료와 같다 — 갱신 전 앱 값과 대조되는지 잠근다
  assert.equal(by(macroUS, 'us-1').prior, 55.5);
  assert.equal(by(macroUS, 'us-2').prior, 55.5);
  assert.equal(by(macroUS, 'us-3').prior, 54.5);
  // 다음 발표일(ISM 공식 캘린더 2027) — 제조업 1/5 · 서비스 1/7
  assert.equal(by(macroUS, 'us-1').nextRelease, '2027-01-05');
  assert.equal(by(macroUS, 'us-2').nextRelease, '2027-01-05');
  assert.equal(by(macroUS, 'us-3').nextRelease, '2027-01-07');
});

test('26-② ISM 3종 D+45 경계 — 2026-12-15 에는 사라지고 D+15 로 돌아온다', () => {
  const dq = dataQuality('us', macroUS.indicators, '2026-12-15', macroUS.snapshot);
  for (const id of ['us-1', 'us-2', 'us-3']) {
    const row = dq.rows.find((r) => r.id === id);
    assert.equal(row.status, 'FRESH', `${id} 상태`);
    assert.equal(row.elapsed, 15, `${id} 경과일`);
    assert.equal(row.boundary, false, `${id} 경계 배지`);
  }
  assert.equal(
    dq.boundary.filter((b) => ['us-1', 'us-2', 'us-3'].includes(b.id)).length,
    0,
    '경계 경고 없음(ISM 3종)',
  );
  /* 픽스처의 us-5~7 은 10월 값이라 D+45 경계로 남는다 — 앱에서는 자동 수집(11월)이 덮어써 경계가 없다.
     (이 테스트는 픽스처만 보므로 그 사실을 여기에 적어 둔다.) */
  assert.deepEqual(
    [...new Set(dq.boundary.map((b) => b.id))].sort(),
    ['us-5', 'us-6', 'us-7'],
    '자동 7개는 앱에서 FRED 최신값으로 덮인다',
  );
  // 갱신 전(10월 기준)이면 12/15 가 정확히 D+45 였다 — 그 사실도 함께 잠근다
  const old = dataQuality('us', macroUS.indicators.map((i) => (i.id.startsWith('us-') && i.id <= 'us-3' ? { ...i, obsDate: '2026-10-31' } : i)), '2026-12-15', null);
  assert.equal(old.boundary.filter((b) => b.id === 'us-1' || b.id === 'us-2' || b.id === 'us-3').length, 3);
});

test('26-③ 한국 10지표 — 11월 공식 발표분이 들어 있고, 수출(kr-4)만 수동으로 남는다', () => {
  /* 41라운드 — kr-1·2·3·5~10 은 ECOS 자동 수집으로 바뀌었다. 값은 ECOS 실측(2026-12-17)과 같고,
   *  kr-8 만 ECOS 수준값이 천명 정수 반올림이라 ±1천명 차이(94 → 93, 113 → 112)가 난다(보고서 §3). */
  const kr4 = by(macroKR, 'kr-4');
  assert.equal(kr4.auto, false, '수출은 수동 유지');
  assert.equal(kr4.current, 100.3, '11월 수출 YoY 확정치');
  assert.equal(kr4.prior, 93.9);
  assert.equal(kr4.prior2, 83.5);
  assert.equal(kr4.change, 6.4);
  assert.equal(kr4.obsDate, '2026-11-30');
  assert.equal(kr4.releaseDate, '2026-12-15');
  assert.equal(kr4.nextRelease, '2027-01-01');
  assert.match(kr4.source, /korea\.kr/);

  const kr5 = by(macroKR, 'kr-5');
  assert.equal(kr5.auto, true);
  assert.equal(kr5.current, 1.1, '3분기 GDP 잠정 QoQ');
  assert.equal(kr5.releaseDate, '2026-12-09');
  assert.equal(kr5.obsDate, '2026-09-30');
  assert.match(kr5.autoSource, /ECOS 200Y102\/10111/);

  const kr9 = by(macroKR, 'kr-9');
  assert.equal(kr9.current, 2.7, '11월 CPI YoY');
  assert.equal(kr9.prior, 2.8);
  assert.equal(kr9.prior2, 2.9);
  assert.equal(kr9.releaseDate, '2026-12-02');
  assert.equal(kr9.nextRelease, '2026-12-31');
  assert.match(kr9.autoSource, /ECOS 901Y009\/0/);

  const kr7 = by(macroKR, 'kr-7');
  assert.equal(kr7.current, 2.0, '11월 실업률(원계열)');
  assert.equal(kr7.prior, 2.0);
  assert.equal(kr7.prior2, 2.0);
  assert.equal(kr7.change, 0);
  assert.equal(kr7.obsDate, '2026-11-30');
  assert.equal(kr7.releaseDate, '2026-12-16');
  assert.match(kr7.autoSource, /I28A/, '원계열(I28A)을 쓴다 — 계절조정(I28B) 아님');

  const kr8 = by(macroKR, 'kr-8');
  assert.equal(kr8.current, 93.0, '11월 취업자 증감(천명) — ECOS 수준값 차이(발표치 94, ±1천명)');
  assert.equal(kr8.prior, 139.0);
  assert.equal(kr8.prior2, 112.0);
  assert.equal(kr8.change, -46);
  assert.equal(kr8.obsDate, '2026-11-30');
  assert.equal(kr8.releaseDate, '2026-12-16');

  // 아직 발표 전인 항목의 다음 발표일(국가데이터처·한은 공표일정)
  assert.equal(by(macroKR, 'kr-1').nextRelease, '2026-12-30', '11월 산업활동동향');
  assert.equal(by(macroKR, 'kr-2').nextRelease, '2026-12-30');
  assert.equal(by(macroKR, 'kr-6').nextRelease, '2026-12-30');
  assert.equal(by(macroKR, 'kr-3').nextRelease, '2026-12-29', '12월 기업경기조사');
  assert.equal(by(macroKR, 'kr-10').nextRelease, '2027-01-14', '2027년 1월 금통위');
});

test('26-④ excelScoreRows — 손으로 고친 값이 엑셀 점수 행과 어긋나지 않는다', () => {
  for (const [market, fixture] of [['us', macroUS], ['kr', macroKR]]) {
    const table = legacyRegimeTable(market, fixture.indicators);
    fixture.indicators.forEach((ind, i) => {
      if (!ind.excelScoreRows) return;
      const row = table.rows[i];
      for (const r of REG) {
        assert.equal(ind.excelScoreRows[r][0], row.current[r], `${ind.id} ${r}`);
        const p = 'prior' + r[0].toUpperCase() + r.slice(1);
        assert.equal(ind.excelScoreRows[p][0], row.prior[r], `${ind.id} ${p}`);
      }
    });
  }
});

test("26-⑤ 소프트(ISM)-하드(CFNAI·고용) 괴리 — 11월로 밀자 2개월이 차 '경보'로 올라간다", () => {
  const cyc = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cycle.json'), 'utf8'));
  const bt = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/backtest.json'), 'utf8'));
  const pay = bt.indicatorsAuto.indicators.find((i) => i.id === 'us-6');
  const cfnai = cyc.us.rows
    .map((r) => ({ m: r.m, v: r.parts && r.parts.cfnai != null ? r.parts.cfnai : null }))
    .filter((r) => r.v != null);
  const ism = ['us-1', 'us-2', 'us-3'].map((id) => by(macroUS, id));

  const after = softHardDivergence({
    ismMonths: [
      { m: '2026-10', values: ism.map((i) => i.prior) },
      { m: '2026-11', values: ism.map((i) => i.current) },
    ],
    cfnai,
    payrolls: [
      { m: '2026-10', v: pay.prior },
      { m: '2026-11', v: pay.current },
    ],
  });
  assert.equal(after.state, 'active', 'ISM 3종 모두 52 위 + 실물(CFNAI·고용) 약세 2개월');

  const before = softHardDivergence({
    ismMonths: [
      { m: '2026-09', values: [54.5, 55.3, 54.9] },
      { m: '2026-10', values: [55.5, 55.5, 54.5] },
    ],
    cfnai,
    payrolls: [
      { m: '2026-09', v: 144 },
      { m: '2026-10', v: pay.prior },
    ],
  });
  assert.equal(before.state, 'forming', '갱신 전에는 1개월만 조건 충족');
});
