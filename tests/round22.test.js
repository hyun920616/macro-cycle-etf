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
  /* 데이터의 최근 12개월이 곧 라벨 12개 — 날짜를 박아 두지 않고 실제 데이터로 연속성·연도 줄 규칙을 확인
     (미국 최신월이 2026-10 → 2026-11 로 넘어가며 창이 한 달씩 밀려도 깨지지 않는다.) */
  const rows = data.us.rows;
  const last = rows.slice(-12).map((r) => r.m);
  assert.equal(last.length, 12, '최근 12개월 창');
  assert.equal(last[11], rows[rows.length - 1].m, '창 끝 = 데이터 최신월');
  const toIndex = (m) => {
    const [y, mo] = m.split('-').map(Number);
    return y * 12 + (mo - 1);
  };
  for (let i = 0; i < last.length; i += 1) {
    assert.match(last[i], /^\d{4}-(0[1-9]|1[0-2])$/, `월 표기 ${last[i]}`);
    if (i > 0) assert.equal(toIndex(last[i]), toIndex(last[i - 1]) + 1, `${last[i - 1]} → ${last[i]} 연속`);
  }
  /* 연도 줄 = 첫 칸 + 창 안의 모든 1월. 실데이터의 시작·끝 해로 기대값을 계산해 대조한다. */
  const yearCells = last.filter((m, i) => i === 0 || m.slice(5) === '01');
  const years = [...new Set(last.map((m) => m.slice(0, 4)))];
  assert.ok(years.length === 1 || years.length === 2, '12개월 창은 해가 최대 한 번 바뀐다');
  if (years.length === 2) {
    assert.deepEqual(yearCells, [last[0], `${years[1]}-01`], '해가 바뀌는 1월에 두 번째 연도 줄');
  } else {
    assert.equal(last[0].slice(5), '01', '한 해 안에 12개월이 다 들면 1월이 시작');
    assert.deepEqual(yearCells, [last[0]], '첫 칸(1월)만 연도 줄');
  }
});

test('22-⑤ 배포 캐시는 v31(40R에서 올림)', () => {
  assert.ok(sw.includes("const CACHE = 'macro-cycle-v43';"));
  assert.ok(!sw.includes('macro-cycle-v18'), '이전 캐시 이름이 남지 않는다');
  assert.ok(!sw.includes('macro-cycle-v19'), 'v20 으로 올렸다');
});
