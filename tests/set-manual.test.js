/**
 * 손으로 넣는 지표(미국 ISM 3종 · 한국 수출) 갱신 도구 — tools/set_manual.mjs (2026-12-28)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MANUAL, applyManual } from '../tools/set_manual.mjs';
import { toJsonText } from '../tools/build_manual_kr.mjs';
import { legacyRegimeTable } from '../engine/scoring.js';
import { macroKR2612, macroUS2612 } from './helpers.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = { us: macroUS2612, kr: macroKR2612 };
const JAN = { month: '2026-12', released: '2027-01-05', next: '2027-02-01', source: 'https://www.ismworld.org/x', today: '2027-01-06' };
const get = (d, id) => d[id.slice(0, 2)].indicators.find((i) => i.id === id);

test('SM-01 새 달 — 세 값을 밀고, 날짜·증감·출처를 적고, 다른 지표와 원본은 건드리지 않는다', () => {
  const before = JSON.stringify(DATA);
  const { data, touched, lines } = applyManual(DATA, { 'us-1': 48.9, 'us-2': 47 }, JAN);
  const i = get(data, 'us-1');
  assert.deepEqual([i.prior2, i.prior, i.current, i.change], [55.5, 55.4, 48.9, -6.5]);
  assert.deepEqual([i.obsDate, i.releaseDate, i.nextRelease, i.source], ['2026-12-31', '2027-01-05', '2027-02-01', JAN.source]);
  assert.deepEqual(touched, ['us']);
  assert.equal(lines.length, 2);
  assert.deepEqual(get(data, 'us-3'), get(DATA, 'us-3'));
  assert.deepEqual(data.kr, DATA.kr);
  assert.equal(JSON.stringify(DATA), before);
  assert.match(data.us.snapshot.note, /ISM 3종 마지막 갱신 2027-01-06: ISM 제조업 PMI 48\.9\(2026-12\)/);
  assert.equal(data.us.snapshot.note.match(/ISM 3종/g).length, 1, '옛 문장은 지운다');
});

test('SM-02 엑셀 점수행이 엔진 계산과 같다 — 빠뜨리면 시험이 실패해 자료 수집까지 멈추던 자리', () => {
  for (const [values, mk] of [[{ 'us-1': 41, 'us-2': 62, 'us-3': 50 }, 'us'], [{ 'kr-4': -14.2 }, 'kr']]) {
    const { data } = applyManual(DATA, values, JAN);
    const t = legacyRegimeTable(mk, data[mk].indicators);
    data[mk].indicators.forEach((ind, n) => {
      for (const r of ['winter', 'spring', 'summer', 'autumn']) {
        assert.equal(ind.excelScoreRows[r][0], t.rows[n].current[r], `${ind.id} ${r}`);
        assert.equal(ind.excelScoreRows[`prior${r[0].toUpperCase()}${r.slice(1)}`][0], t.rows[n].prior[r], `${ind.id} 전월 ${r}`);
      }
    });
  }
});

test('SM-03 같은 달을 다시 넣으면 정정 — 현재 값만 바뀌고 지난 값은 그대로다', () => {
  const once = applyManual(DATA, { 'kr-4': 38.5 }, { ...JAN, released: '2027-01-01' }).data;
  const twice = applyManual(once, { 'kr-4': 37.9 }, { month: '2026-12', released: '2027-01-15', today: '2027-01-15' }).data;
  const i = get(twice, 'kr-4');
  assert.deepEqual([i.prior2, i.prior, i.current, i.releaseDate, i.nextRelease], [93.9, 100.3, 37.9, '2027-01-15', '2027-02-01']);
});

test('SM-04 잘못된 입력은 아무것도 바꾸지 않고 이유를 말한다', () => {
  const bad = (values, over, why) => assert.throws(() => applyManual(DATA, values, { ...JAN, ...over }), why);
  bad({ 'us-5': 4.1 }, {}, /손으로 넣는 지표가 아니다/);
  bad({ 'us-1': 489 }, {}, /범위/);
  bad({ 'us-1': NaN }, {}, /숫자가 아니다/);
  bad({ 'us-1': 50 }, { month: '2027-01', released: '2027-02-01', next: null, today: '2027-02-02' }, /2026-12 부터 차례로/);
  bad({ 'us-1': 50 }, { month: '2026-10', released: '2027-01-05' }, /차례로/);
  bad({ 'us-1': 50 }, { released: '2026-12-31' }, /끝나기 전/);
  bad({ 'us-1': 50 }, { today: '2027-01-04' }, /아직 오지 않았다/);
  bad({ 'us-1': 50 }, { next: '2027-01-05' }, /발표일보다 뒤/);
  bad({ 'us-1': 50 }, { source: null }, /--source/);
  bad({ 'us-1': 50 }, { month: '2026-13' }, /--month/);
  bad({}, {}, /바꿀 지표가 없다/);
});

test('SM-05 다루는 지표는 자동 수집하지 않는 네 개이고, 읽어서 다시 써도 저장 형식이 그대로다', () => {
  assert.deepEqual(Object.keys(MANUAL), ['us-1', 'us-2', 'us-3', ...macroKR2612.indicators.filter((i) => !i.auto).map((i) => i.id)]);
  /* 지금 파일의 형식은 시험하지 않는다. 다른 방법으로 고쳐 15.0 이 15 가 되어도 값은 같다. */
  for (const f of ['macro-us.json', 'macro-kr.json']) {
    const text = fs.readFileSync(path.join(ROOT, 'tests/fixtures/2026-12', f), 'utf8');
    assert.equal(toJsonText(JSON.parse(text)), text, f);
  }
});
