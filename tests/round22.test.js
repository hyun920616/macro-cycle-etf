/**
 * 22) 22라운드 — '최근 12개월 흐름' 막대 아래에 칸별 년월 라벨(1:1 정렬).
 *  ① 막대 12칸은 그리드 한 줄 — 칸마다 막대 + 그 달 라벨을 세로로 쌓는다.
 *  ② 연도는 첫 달과 해가 바뀌는 1월에만 윗줄, 나머지는 두 자리 월(11·12·01…10).
 *  ③ 390px 에서도 겹침·줄바꿈 없이 읽히게 폭 고정·tabular-nums·작은 폰트.
 *  ④ 중복이던 오른쪽 끝 '25-11 → 26-10' 요약 제거, 판정 로직·다른 표는 그대로.
 *  ⑤ 배포 캐시 v19.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const app = read('app/app.js');
const css = read('app/styles.css');
const sw = read('app/sw.js');
const data = JSON.parse(read('data/cycle.json'));

const hist = /function cyHistory\(rows\) \{([\s\S]*?)\n  \}\n/.exec(app);
const histBody = hist ? hist[1] : '';

test('22-① 막대는 12칸 그리드 한 줄, 칸마다 막대 + 월 라벨', () => {
  assert.ok(histBody, 'cyHistory 본문');
  assert.ok(histBody.includes('cy-hist-bars'), '12칸을 담는 그리드');
  assert.ok(histBody.includes('cy-hist-col'), '칸(세로 flex)');
  assert.ok(histBody.includes("'<span class=\"cy-hist-m\">'"), '막대 아래 라벨');
  assert.ok(histBody.includes('cy-hist-d'), '두 자리 월');
  /* 칸 = 막대 + 라벨 순서(막대가 위) */
  assert.ok(histBody.indexOf('cy-hist-cell') < histBody.indexOf('cy-hist-m'), '막대 → 라벨 순서');
  assert.match(css, /\.cy-hist-bars\s*\{[^}]*grid-template-columns:\s*repeat\(12, minmax\(0, 1fr\)\)/s, '12열 그리드');
  assert.match(css, /\.cy-hist-col\s*\{[^}]*flex-direction:\s*column/s, '칸은 세로 스택');
});

test('22-② 연도는 첫 달과 1월에만, 나머지는 두 자리 월', () => {
  assert.ok(histBody.includes("var ym = String(r.m || '').split('-');"), 'm(YYYY-MM) 분해');
  assert.ok(histBody.includes("var yearLine = i === 0 || mon === '01'"), '첫 달·1월에만 연도');
  assert.ok(histBody.includes("'<span class=\"cy-hist-y\">'"), '연도 윗줄');
  assert.match(css, /\.cy-hist-y\s*\{[^}]*font-size:\s*(8\.5|9)px/s);
  assert.match(css, /\.cy-hist-d\s*\{[^}]*font-size:\s*(9\.5|10)px/s);
});

test('22-③ 390px 에서도 겹치지 않게 폭 고정·tabular-nums·줄바꿈 금지', () => {
  assert.match(css, /\.cy-hist-m\s*\{[^}]*font-variant-numeric:\s*tabular-nums/s);
  assert.match(css, /\.cy-hist-m\s*\{[^}]*white-space:\s*nowrap/s);
  assert.match(css, /\.cy-hist-m\s*\{[^}]*height:\s*21px/s, '연도 있는 칸·없는 칸 높이를 같게');
  assert.match(css, /\.cy-hist-col\s*\{[^}]*min-width:\s*0/s);
  assert.match(css, /@media \(max-width: 400px\)[\s\S]*?\.cy-hist-d\s*\{[^}]*font-size:\s*9\.5px/, '좁은 폰 전용 축소');
});

test('22-④ 중복 요약(25-11 → 26-10) 제거 · 판정·다른 표는 손대지 않음', () => {
  assert.ok(!histBody.includes("'<em>'"), '오른쪽 끝 요약 제거');
  assert.ok(!/\.cy-hist em\s*\{/.test(css), '요약 CSS 제거');
  assert.ok(app.includes('var near = cyNearSeason(r);'), '막대 색 규칙은 그대로');
  assert.ok(app.includes('data-season="'), '색 데이터 속성 유지');
  assert.ok(app.includes('cy-hist-legend'), '색 범례 유지');
  /* 데이터의 최근 12개월이 곧 라벨 12개 — 첫 달·1월에 연도 줄이 붙는 모양인지 값으로 확인 */
  const last = data.us.rows.slice(-12).map((r) => r.m);
  assert.equal(last[0], '2025-11');
  assert.equal(last[11], '2026-10');
  const yearCells = last.filter((m, i) => i === 0 || m.slice(5) === '01');
  assert.deepEqual(yearCells, ['2025-11', '2026-01'], '연도가 붙는 칸은 두 개');
});

test('22-⑤ 배포 캐시는 v30(12/17 수동지표에서 올림)', () => {
  assert.ok(sw.includes("const CACHE = 'macro-cycle-v30';"));
  assert.ok(!sw.includes('macro-cycle-v18'), '이전 캐시 이름이 남지 않는다');
  assert.ok(!sw.includes('macro-cycle-v19'), 'v20 으로 올렸다');
});
