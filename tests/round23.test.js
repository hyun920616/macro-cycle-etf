/**
 * 23) 23라운드 — 2번 탭에서 미국 히어로 바로 아래에 '한국 버전 히어로'를 같은 구성으로 하나 더.
 *  ① 위치: 미국 `cy-hero` 다음, 4단계 카드 앞에 `cy-hero-kr` 가 온다.
 *  ② 구성: 4계절 비중 카드 → 지금 국면 → 상태 배지(참고 · ECOS·KOSIS 실시간 / 수출 축 제외) →
 *     원인 줄 → 3축 칩(경기 G·물가 I·금리 R) → 다음 트리거 → 최근 12개월 막대(년월 라벨·색 범례).
 *  ③ 중복 제거: 미국 히어로 안의 작은 '한국(참고)' 칩 줄(.cy-season-kr)과 그 CSS·함수는 남기지 않는다.
 *  ④ 데이터: 한국 값은 cycle.kr.current / cycle.kr.rows 그대로 — 판정·실전 비중은 손대지 않는다.
 *  ⑤ 배포 캐시 v20.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { displayVerdict, seasonWeights } from '../engine/cycle.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const app = read('app/app.js');
const css = read('app/styles.css');
const sw = read('app/sw.js');
const data = JSON.parse(read('data/cycle.json'));

const krHero = (/function cyKrHero\(kr\) \{([\s\S]*?)\n  \}\n/.exec(app) || [])[1] || '';
const render = (/function renderCycle\(\) \{([\s\S]*?)\n  \}\n/.exec(app) || [])[1] || '';

/* ---------------- ① 위치 ---------------- */

test('23-① 미국 히어로 → 한국 히어로 → 4단계 카드 순서', () => {
  assert.ok(render.includes("'<div class=\"card cy-hero\">'"), '미국 히어로');
  const usHero = render.indexOf("'<div class=\"card cy-hero\">'");
  const krCall = render.indexOf('cyKrHero(kr)');
  const wheel = render.indexOf('cy-wheel-card');
  assert.ok(usHero > -1 && krCall > usHero && wheel > krCall, `us=${usHero} kr=${krCall} wheel=${wheel}`);
  assert.ok(!render.includes('cySeasonChips'), '옛 한국 보조 줄 호출 없음');
});

/* ---------------- ② 한국 히어로 구성 ---------------- */

test('23-② 한국 히어로도 4계절 비중 → 지금 국면 → 상태 → 원인 → 3축 칩을 같은 순서로', () => {
  assert.ok(krHero, 'cyKrHero 본문');
  const order = ['cySeasonGrid(wKr)', 'cyVerdict(kc, dKr)', 'cy-statusline', 'cy-cause', 'cy-chips'];
  let at = -1;
  for (const part of order) {
    const i = krHero.indexOf(part);
    assert.ok(i > at, `${part} 순서`);
    at = i;
  }
  assert.ok(krHero.includes('한국 기준'), '눈썹줄이 한국 기준이라고 적는다');
  assert.ok(krHero.includes('esc(kc.asOf)'), '한국 기준월');
  assert.ok(krHero.includes('cySeasonWeights(kc)') && krHero.includes('cyDisplay(kc, wKr)'), '한국 값으로 계산');
});

test('23-② 상태 배지는 참고·출처와 수출 축 제외를 정직하게 적는다', () => {
  assert.ok(krHero.includes("esc(kc.statusLabel)"), '한국 상태 문구(유예·확정)');
  assert.ok(krHero.includes('참고 · ECOS·KOSIS '), '참고 · ECOS·KOSIS 출처');
  assert.ok(krHero.includes("(kr.live ? '실시간' : '이전 값')"), '실시간/이전 값 구분');
  assert.ok(krHero.includes('수출 축 제외(이상치)') && krHero.includes('kc.exportAxisExcluded'), '수출 축 제외 배지');
});

test('23-② 원인 줄과 3축 칩은 화면 제목과 같은 규칙·같은 숫자를 쓴다', () => {
  assert.ok(krHero.includes("esc((dKr && dKr.why) || kc.why)"), '표시 규칙의 why');
  assert.ok(krHero.includes("'<span class=\"pill\">경기 G ' + cySigned(kc.g)"), '경기 G');
  assert.ok(krHero.includes("'<span class=\"pill\">물가 I ' + cySigned(kc.i) + '%p</span>'"), '물가 I');
  assert.ok(krHero.includes("'<span class=\"pill\">금리 R ' + cySigned(kc.r)"), '금리 R');
});

test('23-② 한국도 다음 트리거·최근 12개월 막대·색 범례를 같은 함수로 그린다', () => {
  assert.ok(krHero.includes('<b>다음 트리거</b>') && krHero.includes('esc(kc.trigger)'), '한국 트리거');
  assert.ok(krHero.includes('cyHistory(kr.rows)'), '한국 12개월 막대');
  assert.ok(app.includes('cy-hist-y') && app.includes('cy-hist-legend'), '년월 라벨·색 범례(공용 함수)');
  /* 한국도 최신월 기준 연속 12개월 — 날짜를 박지 않고 실제 데이터로 확인 */
  const krAll = data.kr.rows.map((r) => r.m);
  const krRows = krAll.slice(-12);
  assert.equal(krRows.length, 12);
  assert.equal(krRows[11], krAll[krAll.length - 1], '창 끝 = 한국 최신월');
  const toIndex = (m) => {
    const [y, mo] = m.split('-').map(Number);
    return y * 12 + (mo - 1);
  };
  for (let i = 1; i < krRows.length; i += 1) {
    assert.equal(toIndex(krRows[i]), toIndex(krRows[i - 1]) + 1, `${krRows[i - 1]} → ${krRows[i]} 연속`);
  }
});

/* ---------------- ③ 중복 정리 ---------------- */

test('23-③ 미국 히어로의 한국(참고) 칩 줄은 함수·마크업·CSS 모두 제거', () => {
  assert.ok(!app.includes('cy-season-kr'), 'app.js 잔재 없음');
  assert.ok(!css.includes('cy-season-kr'), 'styles.css 잔재 없음');
  assert.ok(!app.includes('function cySeasonChips'), '옛 함수 제거');
  const usHero = /'<div class="card cy-hero">' \+([\s\S]*?)\n      cyKrHero\(kr\)/.exec(app);
  assert.ok(usHero, '미국 히어로 블록');
  assert.ok(!usHero[1].includes('cy-season-kr'), '미국 히어로 안에 한국 칩 줄 없음');
});

/* ---------------- ④ 데이터·판정 불변 ---------------- */

test('23-④ 한국 히어로 제목·비중은 엔진 표시 규칙 그대로(판정식 변경 없음)', () => {
  /* 2026-12-27 수집분 사본. 지금 자료의 국면은 발표마다 바뀌므로 값을 맞추지 않는다. */
  const c = JSON.parse(read('tests/fixtures/2026-12/cycle-current.json')).kr;
  const w = seasonWeights(c);
  const d = displayVerdict(c, w);
  assert.equal(d.label, '여름');
  assert.equal(d.badge, null, '그날 한국은 경계가 아니라 배지가 없다');
  const live = displayVerdict(data.kr.current, seasonWeights(data.kr.current));
  assert.ok(/^(초|늦)?(봄|여름|가을|겨울)$/.test(live.label), live.label);
  assert.ok(Math.abs(Object.values(w).reduce((a, b) => a + b, 0) - 100) < 0.3, '비중 합계 100%');
  assert.ok(app.includes('MCE.cycle.displayVerdict'), '표시는 엔진 함수만 쓴다');
});

/* ---------------- ⑤ 레이아웃·캐시 ---------------- */

test('23-⑤ 두 히어로는 같은 카드 규칙을 쓰고 한국은 눈썹줄로만 구분', () => {
  assert.ok(krHero.includes('class="card cy-hero cy-hero-kr"'), '한국 히어로 클래스');
  assert.ok(css.includes('.cy-hero-kr {'));
  assert.ok(css.includes('.cy-hero-kr .cy-eyebrow'));
  assert.match(css, /@media \(min-width: 768px\)[\s\S]*\.cy-hero-left, \.cy-hero-right \{[^}]*flex-direction: column;/);
});

test('23-⑤ 배포 캐시는 v31(40R에서 올림)', () => {
  assert.match(sw, /const CACHE = 'macro-cycle-v\d+';/);
  assert.ok(!sw.includes('macro-cycle-v19'), '이전 캐시 이름이 남지 않는다');
});
