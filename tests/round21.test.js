/**
 * 21) 21라운드 — '초/늦' 접두어로 경계를 보여 주기(1번·2번 공통 개념) + 히어로 좌·우 독립 컬럼.
 *  ① 엔진 displayVerdict: 4계절 비중 1등 + 2등이 시계방향 다음이면 '늦', 이전이면 '초'.
 *  ② 2번 히어로: 비중 카드 → '지금 국면' 제목(늦여름) → 경계 배지, 불일치 해명 문구 없음.
 *  ③ 최근 12개월 막대: G·I 부호로 본 '가장 가까운 계절' 색 + 4계절 색 범례.
 *  ④ 1번 히어로: 같은 개념(regimeSeasonWord) — 판정 점수·비중은 그대로, 글자만.
 *  ⑤ 레이아웃: .cy-hero 는 768px 이상에서 좌·우 독립 세로 컬럼(grid-row 공유 없음).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { displayVerdict, nearestSeason, seasonWeights, SEASON_CYCLE } from '../engine/cycle.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const app = read('app/app.js');
const css = read('app/styles.css');
const sw = read('app/sw.js');
const data = JSON.parse(read('data/cycle.json'));

/* ---------------- ① 엔진 표시 규칙 ---------------- */

test('21-① 사계절 시계방향 순서는 봄 → 여름 → 가을 → 겨울', () => {
  assert.deepEqual(SEASON_CYCLE, ['spring', 'summer', 'autumn', 'winter']);
});

test('21-① 지금 미국(여름 1등·가을 2등, G 중립)은 "늦여름" + 여름↔가을 경계 배지', () => {
  const d = displayVerdict({ g: 0.07, i: 1.06, r: 1.65, nfci: -0.47 });
  assert.equal(d.mode, 'pair');
  assert.equal(d.season, 'summer');
  assert.equal(d.label, '늦여름');
  assert.equal(d.icon, '☀️');
  assert.equal(d.second, 'autumn');
  assert.equal(d.badge, '여름↔가을 경계 · 신호 약함');
  assert.ok(d.topPct > d.secondPct, `${d.topPct} > ${d.secondPct}`);
  assert.ok(d.topPct - d.secondPct < 15, '경계 — 1·2등 격차 15%p 미만');
  assert.ok(d.why.includes('경기 중립'), d.why);
});

test('21-① 1등이 가을이고 2등이 여름(이전 계절)이면 "초가을"', () => {
  const d = displayVerdict({ g: -0.05, i: 0.35, r: 0.8 });
  assert.equal(d.mode, 'pair');
  assert.equal(d.season, 'autumn');
  assert.equal(d.label, '초가을');
  assert.equal(d.badge, '여름↔가을 경계 · 신호 약함', '배지는 시계방향 순서로 적는다');
});

test('21-① 격차가 크거나 신호가 강하면 접두어 없이 계절명만', () => {
  const strong = displayVerdict({ g: 1.2, i: 1.2, r: 0.2 });
  assert.equal(strong.mode, 'single');
  assert.equal(strong.label, '여름');
  assert.equal(strong.badge, null);
  assert.equal(displayVerdict({ g: null, i: 1 }), null);
});

test('21-① 막대 색은 G·I 부호만 보는 가장 가까운 계절', () => {
  assert.equal(nearestSeason(0.067, 1.059), 'summer');
  assert.equal(nearestSeason(0.1, 0.1), 'spring');
  assert.equal(nearestSeason(-0.1, 0.5), 'autumn');
  assert.equal(nearestSeason(-0.01, -0.1), 'winter');
  assert.equal(nearestSeason(null, 0.4), null);
});

test('21-① 실제 데이터: 표시 계절 = 4계절 비중 1등(경계면 늦/초)', () => {
  const c = data.us.current;
  const w = seasonWeights(c);
  const top = Object.entries(w).sort((a, b) => b[1] - a[1])[0][0];
  const d = displayVerdict(c, w);
  assert.equal(d.season, top, '1등 비중 계절과 제목이 같다');
  if (d.mode === 'pair') assert.match(d.label, /^(초|늦)/);
  else assert.equal(d.label, { spring: '봄', summer: '여름', autumn: '가을', winter: '겨울' }[top]);
});

/* ---------------- ② 2번 히어로 ---------------- */

test('21-② 히어로는 비중 카드 → 지금 국면(늦여름) → 경계 배지 순서', () => {
  assert.ok(app.includes('function cyVerdict(c, d)'));
  assert.ok(app.includes('<span class="cy-verdict-tag">지금 국면</span> '));
  assert.ok(app.includes("'<span class=\"cy-edge\">' + esc(d.badge)"));
  assert.ok(app.includes("d.topLabel + ' ' + d.topPct.toFixed(1) + '% · ' + d.secondLabel + ' ' + d.secondPct.toFixed(1) + '%'"));
  assert.ok(app.includes('cy-hero-left') && app.includes('cy-hero-right'));
  const hero = /'<div class="card cy-hero">' \+([\s\S]*?)'<div class="card cy-card cy-wheel-card">'/.exec(app)[1];
  assert.ok(hero.indexOf('cySeasonGrid(wUs)') < hero.indexOf('cyVerdict(c, dUs)'), '비중 카드가 먼저');
  assert.ok(!app.includes('달라도 정상'), '불일치 해명 문구 제거');
  assert.ok(!app.includes('cy-why-pcts'), '해명 박스 마크업 제거');
  assert.ok(!css.includes('.cy-why-pcts'), '해명 박스 CSS 제거');
});

test('21-② 원인 줄은 화면 제목과 같은 규칙(G·I 부호)으로 쓴다', () => {
  assert.ok(app.includes("esc((dUs && dUs.why) || c.why)"), '표시 규칙의 why 를 쓴다');
  const d = displayVerdict({ g: 0.067, i: 1.059, r: 1.65 });
  assert.ok(d.why.includes('물가 재가속'), d.why);
  assert.ok(!d.why.includes('경기 둔화'), '히스테리시스 문구(경기 둔화)가 제목과 어긋나지 않는다');
});

test('21-② 두 화면 브릿지는 표시 계절로 비교한다', () => {
  assert.ok(app.includes('var d = cyDisplay(us.current, cySeasonWeights(us.current));'));
  assert.ok(app.includes('var cycBase = d ? d.topLabel : us.current.label;'));
});

/* ---------------- ③ 12개월 막대 ---------------- */

test('21-③ 막대 색은 가장 가까운 계절 + 4계절 색 범례가 붙는다', () => {
  assert.ok(app.includes('function cyNearSeason(r)'));
  assert.ok(app.includes('cy-hist-cell') && app.includes('var near = cyNearSeason(r);'));
  assert.ok(app.includes('data-season="'));
  assert.ok(app.includes('cy-hist-legend'));
  for (const emoji of ['🟢', '🟡', '🟠', '🔵']) assert.ok(!app.includes(emoji), `옛 색 이모지 제거 ${emoji}`);
  assert.ok(app.includes('class="cy-hist-dot" data-season="\' + k + \'"></span>'), '범례 점은 계절 토큰으로 그린다');
  for (const k of ['spring', 'summer', 'autumn', 'winter']) {
    assert.ok(css.includes('.cy-hist-dot[data-season="' + k + '"] { background: var(--s-' + k + '); }'), `범례 색 var(--s-${k})`);
  }
  assert.match(css, /\.cy-hist-legend\s*\{[^}]*flex: 0 0 100%/s);
});

/* ---------------- ④ 1번 오늘의 판단 ---------------- */

test('21-④ 1번 히어로도 같은 초/늦 규칙(글자만, 판정 불변)', () => {
  assert.ok(app.includes('function regimeSeasonWord(regime)'));
  assert.ok(app.includes("return '늦' + base;") && app.includes("return '초' + base;"));
  assert.ok(app.includes('esc(regimeSeasonWord(m.regime))'), '1번 히어로가 이 단어를 쓴다');
  assert.ok(app.includes('regime.second.value'), '앱의 기존 전환 감시 기준(2등/1등)을 그대로 쓴다');
  assert.ok(!/regime\.fitness\.current\[[^\]]+\]\s*=/.test(app), '점수를 다시 쓰지 않는다');
});

test('21-④ 초/늦 접두어가 붙어도 계절 색을 찾는다', () => {
  assert.match(app, /function seasonWord\(label\)[\s\S]{0,120}\/\^\(\?:초\|늦\)\?\(겨울\|봄\|여름\|가을\)\//);
  assert.match(app, /function seasonKey\(word\)[\s\S]{0,200}\/\^\(\?:초\|늦\)\?\(겨울\|봄\|여름\|가을\)\//);
});

/* ---------------- ⑥ 지표 3개월치(현재·전월·2개월 전) ---------------- */

test('21-⑥ 지표 표·수정 모달은 3개월치(현재·전월·2개월 전)를 보여 준다', () => {
  assert.ok(app.includes('<th>현재값</th><th>전월</th><th>2개월 전</th>'), '표 헤더 3개월');
  assert.ok(app.includes("'<td>' + (ind.prior == null ? '—' : esc(String(ind.prior))) + '</td>'"), '전월 열');
  assert.ok(app.includes("'<td>' + (ind.prior2 == null ? '—' : esc(String(ind.prior2))) + '</td>'"), '2개월 전 열');
  assert.ok(app.includes('<div class="row3">'), '모달 3열');
  assert.ok(app.includes('data-f="prior2"'), '2개월 전 입력칸');
  assert.ok(app.includes('o.prior2 != null ? o.prior2 : ind.prior2'), '저장값이 있으면 입력칸에 보여 준다');
  /* 저장은 [data-m]/[data-f] 를 그대로 상태에 쓴다 — prior2 도 같이 저장된다 */
  assert.ok(app.includes('state.macro[market][id][f] = v;'));
  assert.match(css, /@media \(max-width: 767px\)[\s\S]{0,200}\.sec-data \.tbl \{ min-width: 500px/);
  /* D11 참고 표도 카드 안에서만 넘긴다 — 390px(dpr 1)에서 표 7px 넘침이 있었다 */
  assert.ok(app.includes('<div class="tbl-wrap"><table class="tbl cy-ref-tbl">'), 'D11 참고 표도 tbl-wrap');
});

/* ---------------- ⑤ 레이아웃·캐시 ---------------- */

test('21-⑤ 768px 이상 히어로는 좌·우 독립 세로 컬럼(grid-row 공유 없음)', () => {
  const block = /@media \(min-width: 768px\) \{[\s\S]*?\.cy-hero-left, \.cy-hero-right \{[^}]*flex-direction: column;[^}]*\}/.exec(css);
  assert.ok(block, '좌·우 컬럼은 각자 flex column 스택');
  assert.ok(!/\.cy-hero > \.cy-verdict \{[^}]*grid-row/.test(css), '예전 grid-row 겹침 규칙 제거');
  assert.ok(!/\.cy-hero > \.cy-hist \{[^}]*grid-row/.test(css), '예전 grid-row 겹침 규칙 제거');
  /* 24라운드 — 4계절 % 아래 '거리 지표' 캡션(.cy-note-mini)도 전체 폭 행으로 둔다(좌·우 컬럼 밀림 방지). */
  assert.ok(
    css.includes('.cy-hero > .cy-eyebrow, .cy-hero > .cy-seasons, .cy-hero > .cy-note-mini { grid-column: 1 / -1; }'),
    '눈썹·4계절·캡션은 전체 폭',
  );
});

test('21-⑤ 배포 캐시는 v31(40R에서 올림)', () => {
  assert.ok(sw.includes("const CACHE = 'macro-cycle-v40';"));
});
