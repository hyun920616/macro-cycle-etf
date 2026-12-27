/**
 * 지금 쓰는 10지표 파일(fixtures/macro-us.json · macro-kr.json)의 형식 — 값은 맞추지 않는다
 *  값을 적어 두면 새 발표가 나올 때마다 시험이 깨지고 자동 수집까지 멈춘다. 여기서는 '말이 되는 값인가'만 본다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { live } from './helpers.mjs';
import { legacyRegimeTable } from '../engine/scoring.js';

const { macroKR, macroUS } = live;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
for (const [market, macro] of [['us', macroUS], ['kr', macroKR]]) {
  test(`${market} 10지표 — 번호·3개월치·날짜 순서·증감 계산`, () => {
    assert.deepEqual(macro.indicators.map((i) => i.id), Array.from({ length: 10 }, (_, n) => `${market}-${n + 1}`));
    for (const i of macro.indicators) {
      for (const k of ['current', 'prior', 'prior2']) assert.ok(typeof i[k] === 'number' && Number.isFinite(i[k]), `${i.id} ${k} = ${i[k]}`);
      assert.match(String(i.obsDate), ISO, `${i.id} 관측일`);
      if (i.releaseDate) assert.ok(i.releaseDate >= i.obsDate || i.releaseDate.slice(0, 7) === i.obsDate.slice(0, 7), `${i.id} 발표일이 관측월보다 앞선다`);
      if (i.change != null && i.auto != null) assert.ok(Math.abs(i.change - (i.current - i.prior)) <= (Number.isInteger(i.change) ? 0.51 : 0.011), `${i.id} 증감 ${i.change} ≠ ${i.current} − ${i.prior}`);
      assert.ok(String(i.source ?? i.autoSource ?? '').length > 5, `${i.id} 출처`);
      assert.ok(i.unit && String(i.unit).trim(), `${i.id} 단위`);
    }
  });

  test(`${market} 엑셀 점수 행 — 지금 값으로 엔진이 계산한 것과 같다`, () => {
    const table = legacyRegimeTable(market, macro.indicators);
    macro.indicators.forEach((ind, n) => {
      if (!ind.excelScoreRows) return;
      for (const r of ['winter', 'spring', 'summer', 'autumn']) {
        assert.equal(ind.excelScoreRows[r][0], table.rows[n].current[r], `${ind.id} ${r}`);
        assert.equal(ind.excelScoreRows[`prior${r[0].toUpperCase()}${r.slice(1)}`][0], table.rows[n].prior[r], `${ind.id} 전월 ${r}`);
      }
    });
  });
}

test('한국 — 자동 9개·수동 1개(수출)와 출처 표기', () => {
  assert.deepEqual(macroKR.indicators.filter((i) => !i.auto).map((i) => i.id), ['kr-4']);
  for (const i of macroKR.indicators.filter((x) => x.auto)) assert.match(i.autoSource, /ECOS /, i.id);
});
