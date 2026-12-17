/**
 * 20) 20라운드 — ① 사계절 색 통일 ② 최근 12개월 막대 가독성
 *     ③ 경기 사이클 히어로의 4계절 비중 카드(+한국 보조 줄, 중복 표 제거).
 *     ④ 회전은 기기를 돌리면 저절로 되도록 두고(버튼 없음) 매니페스트·가로 미디어쿼리로만 처리한다.
 *     화면 동작은 tools/check_cycle.py 가 보고, 여기서는 소스로 고정한다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SEASONS } from '../engine/cycle.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const html = read('app/index.html');
const app = read('app/app.js');
const css = read('app/styles.css');
const sw = read('app/sw.js');
const bundle = read('app/engine.bundle.js');

/* ---------------- ④ 자동 회전(버튼 없음) ---------------- */

test('20-④ 헤더에는 회전 버튼이 없다 — 기기를 돌리면 저절로 바뀐다', () => {
  assert.ok(!html.includes('rotate-btn') && !html.includes('rotate-label'), '헤더는 제목·기준일만');
  assert.match(html, /<header class="app-head">\s*<h1>투자사이클<\/h1>\s*<span class="meta" id="asof">—<\/span>\s*<\/header>/);
  assert.ok(!app.includes('screen.orientation') && !app.includes('cssrot'), '수동 회전 코드 없음');
  assert.ok(!css.includes('cssrot') && !css.includes('.rotate-btn'), '수동 회전 CSS 없음');
  const manifest = JSON.parse(read('app/manifest.webmanifest'));
  assert.equal(manifest.orientation, 'any', '설치형 앱도 기기 방향을 따른다');
  assert.match(css, /@media \(orientation: landscape\) and \(max-height: 540px\)/, '가로 감지 반응형 CSS');
  assert.ok(app.includes("window.addEventListener('orientationchange'"), '회전 이벤트에 다시 배치');
});

test('20-④ 배포 캐시는 v30(12/17 수동지표에서 올림)', () => {
  assert.ok(sw.includes("const CACHE = 'macro-cycle-v30';"));
});

/* ---------------- ① 사계절 색 ---------------- */

const WANT = { spring: '#4a9d6b', summer: '#d99b1e', autumn: '#c8552e', winter: '#3b6e9c' };

function appPalette() {
  const m = /var SEASON_HEX = \{([\s\S]*?)\n  \};/.exec(app);
  assert.ok(m, 'app.js SEASON_HEX');
  const out = {};
  for (const line of m[1].split('\n')) {
    const k = /(\w+): \{ fill: '(#[0-9a-f]{6})', ink: '(#[0-9a-f]{6})'/.exec(line);
    if (k) out[k[1]] = { fill: k[2], ink: k[3] };
  }
  return out;
}

test('20-① 봄·여름·가을·겨울 색이 엔진과 화면에서 같은 팔레트', () => {
  for (const [k, hex] of Object.entries(WANT)) {
    assert.equal(SEASONS[k].color, hex, `engine SEASONS.${k}`);
    assert.equal(appPalette()[k].fill, hex, `app SEASON_HEX.${k}`);
    assert.ok(bundle.includes(hex), `번들에도 ${k} 색(${hex}) 반영`);
  }
});

test('20-① 옛 칙칙한 계절 색이 남지 않는다', () => {
  for (const old of ['#4f8f63', '#c08a2e', '#a8563b', '#3c5a7a']) {
    assert.ok(!app.includes(old), `app.js 에 ${old} 잔재`);
    assert.ok(!bundle.includes(old), `engine.bundle.js 에 ${old} 잔재`);
  }
  /* 스프링·여름 옛 색은 계절 색으로만 쓰였으니 CSS 에도 남으면 안 된다 */
  assert.ok(!css.includes('#4f8f63') && !css.includes('#c08a2e'));
  /* #a8563b·#3c5a7a 는 경고/정보 토큰(--warn·--info)과 차트 선으로만 남는다 */
  assert.ok(css.includes('--warn: #a8563b') && css.includes('--info: #3c5a7a'));
});

test('20-① 글자색은 흰 배경에서 읽힌다(대비 3:1 이상)', () => {
  const lum = (hex) => {
    const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const f = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const [r, g, b] = v.map(f);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (hex) => (1 + 0.05) / (lum(hex) + 0.05);
  for (const [k, v] of Object.entries(appPalette())) {
    assert.ok(contrast(v.ink) >= 3, `${k} 글자색 ${v.ink} 대비 ${contrast(v.ink).toFixed(2)}`);
  }
});

test('20-① 1·2·3번 화면이 같은 색 표를 본다', () => {
  assert.ok(app.includes('function seasonFill(word)') && app.includes('function seasonInk(word)'));
  assert.ok(app.includes("'<span class=\"season\" style=\"color:' + seasonInk(m.regime.label)"), '1번 오늘의 판단 히어로');
  assert.ok(!/#[0-9a-f]{6}/.test(/var bands = \[([\s\S]*?)\];/.exec(app)[1]), '2번 4분면은 하드코딩 색을 쓰지 않는다');
  assert.match(app, /season-dot" style="background:' \+ seasonFill\(r\.season\)/, '3번 국면별 성과 표 점');
  assert.match(css, /\.season-dot\s*\{/);
});

/* ---------------- ② 최근 12개월 막대 ---------------- */

test('20-② 12개월 막대에 라벨이 붙고 확정 전 달은 0.72 로만 흐리다', () => {
  assert.ok(app.includes('<b>최근 12개월 흐름</b>'), '안내 라벨');
  assert.ok(app.includes('색 = 그 달의 국면'), '색의 뜻');
  assert.ok(app.includes('흐린 달 = 확정 전'), '흐린 막대의 뜻');
  assert.ok(!app.includes('opacity:.55'), '0.55 는 너무 흐리다');
  assert.match(css, /\.cy-hist-cell\.faded\s*\{\s*opacity:\s*0\.72/);
  assert.match(css, /\.cy-hist-label\s*\{[^}]*flex: 0 0 100%/s, '라벨은 막대 줄 위에 따로');
});

/* ---------------- ③ 히어로 4계절 비중 ---------------- */

test('20-③ 히어로는 4계절 비중을 먼저, 그 아래 \'지금 국면\' 한 줄', () => {
  assert.ok(app.includes('function cySeasonGrid(w)'), '4계절 카드');
  assert.ok(app.includes('class="cy-seasons"') && app.includes('cy-season-pct'), '비중 카드/숫자');
  assert.ok(app.includes('가장 가까움'), '가장 큰 계절 강조');
  const hero = /'<div class="card cy-hero">' \+([\s\S]*?)'\<div class="card cy-card cy-wheel-card">'/.exec(app)[1];
  assert.ok(hero.indexOf('cySeasonGrid(wUs)') < hero.indexOf('cyVerdict(c, dUs)'), '비중이 국면 제목보다 먼저');
  assert.ok(hero.includes('<span class="cy-verdict-tag">지금 국면</span>') || app.includes('<span class="cy-verdict-tag">지금 국면</span>'), '지금 국면은 보조 한 줄');
  assert.ok(hero.includes('cySeasonGrid(wUs)'), '4계절 카드');
  assert.ok(!hero.includes('cySeasonChips') && !hero.includes('cy-season-kr'), '한국 비중은 별도 한국 히어로로 분리(23R)');
  assert.ok(app.includes('cyKrHero(kr)'), '미국 히어로 아래 한국 히어로');
  assert.ok(!hero.includes('달라도 정상'), '불일치 해명 문구 없음(21라운드 통일)');
  assert.ok(!app.includes('class="cy-verdict "'), '큰 제목으로 쓰던 옛 마크업 제거');
  assert.match(css, /\.cy-verdict\s*\{[^}]*font-size: 13px/s);
});

test('20-③ 4단계 카드의 중복 계절별 비중 표는 없다', () => {
  assert.ok(!app.includes('cyWeightsBlock'), '함수 제거');
  assert.ok(!app.includes('cy-weight-tbl'), '표 마크업 제거');
  assert.ok(!css.includes('.cy-weight'), '표 CSS 제거');
  assert.ok(!app.includes('계절별 비중 <span>'), '중복 제목 제거');
  assert.ok(app.includes('function cyKrHero(kr)'), '한국 히어로로 이동(23R)');
  assert.ok(!app.includes('cy-season-kr'), '한국(참고) 보조 줄 제거');
});
