/**
 * 24) 22라운드 4자 만장일치 '실전 보강 ①~⑤' — 표기 정직화 · 물가 다각화 · 실물 확인 ·
 *     소프트-하드 괴리 경보 · 금리 기대경로(DGS2−DFF).
 *
 * 원칙(지시문 그대로)
 *  - 실전 비중·주문 수량·Gate 계산식은 건드리지 않는다. 여기서 더한 것은 화면 표시와
 *    '2번 탭'의 물가 축 계산(근원 CPI + 근원 PCE 동일 비중)뿐이다.
 *  - FOMC 점도표·중립금리(r*)·의사록 같은 수동·정성 카드는 넣지 않는다(사용자 지시).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { inflationGap, realSideCheck, softHardDivergence, CYCLE_PARAMS, seasonWeights, displayVerdict } from '../engine/cycle.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const data = JSON.parse(read('data/cycle.json'));
const app = read('app/app.js');
const css = read('app/styles.css');
const sw = read('app/sw.js');

/* ---------------- ② 물가 다각화 — 근원 CPI + 근원 PCE ---------------- */

test('24-② 물가 I = 근원 CPI·PCE 3M−6M SAAR 의 동일 비중 평균', () => {
  const g = inflationGap(3.75, 2.69, 3.63, 2.98);
  assert.equal(g.iCpi, 1.06);
  assert.equal(g.iPce, 0.65);
  assert.equal(g.i, 0.855, '두 값의 산술 평균');
  assert.equal(g.conflict, false);
  assert.equal(g.source, 'cpi+pce');
  assert.equal(CYCLE_PARAMS.inflationWeights.coreCpi, 0.5);
  assert.equal(CYCLE_PARAMS.inflationWeights.corePce, 0.5);
});

test('24-② 한 지표만 있으면 그 지표만 쓴다(결측을 다른 지표로 채우지 않는다)', () => {
  const onlyPce = inflationGap(null, null, 3.63, 2.98);
  assert.equal(onlyPce.i, 0.65);
  assert.equal(onlyPce.iCpi, null);
  assert.equal(onlyPce.source, 'pce');
  const onlyCpi = inflationGap(3.75, 2.69, null, null);
  assert.equal(onlyCpi.i, 1.06);
  assert.equal(onlyCpi.source, 'cpi');
  const none = inflationGap(null, null, null, null);
  assert.equal(none.i, null);
  assert.equal(none.conflict, false);
});

test('24-② 두 지표의 3M−6M 방향이 다르면 확정 유보(conflict)', () => {
  const up = inflationGap(3.9, 2.9, 2.0, 2.4); // CPI +1.0, PCE −0.4
  assert.equal(up.conflict, true);
  assert.equal(up.dCpi, 1);
  assert.equal(up.dPce, -1);
  const flat = inflationGap(3.0, 3.0, 2.0, 2.0); // 둘 다 0 근처 → 방향 없음
  assert.equal(flat.conflict, false);
  const bothUp = inflationGap(3.9, 2.9, 3.9, 2.9);
  assert.equal(bothUp.conflict, false);
});

test('24-② data/cycle.json — 근원 PCE·기대인플레가 실려 있고 현재 물가가 두 지표로 계산됐다', () => {
  const cur = data.us.current;
  assert.ok(cur.inflation, 'inflation 블록');
  /* PCEPILFE 는 CPILFESL 보다 발표가 한 달 늦게 올 수 있다(2026-12 확인: CPI 는 2026-11, PCE 는 2026-10).
     그래서 3M·6M SAAR 은 '현재월'이 아니라 가장 최근 corePce 관측월 행에서 확인한다. */
  assert.ok(data.us.latest.corePce && data.us.latest.corePce.m, '최신 근원 PCE 관측월');
  const pceMonth = data.us.latest.corePce.m;
  const pceRow = data.us.rows.find((r) => r.m === pceMonth);
  assert.ok(pceRow, `근원 PCE 관측월 행(${pceMonth})`);
  assert.ok(pceRow.parts && pceRow.parts.pi3Pce != null && pceRow.parts.pi6Pce != null, `근원 PCE 3M·6M SAAR (${pceMonth})`);
  const pceRows = data.us.rows.filter((r) => r.parts && r.parts.pi3Pce != null && r.parts.pi6Pce != null);
  assert.ok(pceRows.length > 0, '근원 PCE 3M·6M 이 채워진 행이 있다');
  assert.equal(pceRows[pceRows.length - 1].m, pceMonth, '가장 최근 근원 PCE 3M·6M 행 = 최신 관측월');
  assert.ok(cur.parts.iCpi != null || cur.parts.iPce != null, '최소 한 지표의 I');
  /* 현재월 근원 PCE 가 아직 안 나왔으면(발표 시차) 남아 있는 지표만으로 I 를 계산한다 */
  if (cur.parts.pi3Pce == null || cur.parts.pi6Pce == null) {
    assert.equal(cur.parts.iPce, null, 'PCE 결측 월의 PCE I 는 null');
    assert.equal(cur.inflation.source, 'cpi', 'PCE 결측 월은 근원 CPI 단독');
  }
  assert.equal(cur.inflation.weights.coreCpi, 0.5);
  assert.equal(cur.inflation.weights.corePce, 0.5);
  assert.equal(typeof cur.inflationConflict, 'boolean', '방향 불일치 여부를 값으로 남긴다');
  const src = (data.meta.sources.us || []).map((s) => s.name).join(' ');
  assert.ok(src.includes('PCEPILFE'), '출처에 근원 PCE');
  assert.ok(src.includes('T5YIFR'), '출처에 5Y5Y 기대인플레');
});

test('24-② T5YIFR 2.5% 상향 이탈은 경보 — 판정 투표권은 없다', () => {
  assert.equal(CYCLE_PARAMS.expectationAlertPp, 2.5);
  const e = data.us.current.expectation;
  assert.ok(e && typeof e.alert === 'boolean', 'expectation 블록');
  assert.equal(e.threshold, 2.5);
  assert.ok(['ok', 'watch', 'high'].includes(e.level));
  assert.equal(e.alert, e.v >= 2.5, '경보 여부 = 값 ≥ 2.5');
  assert.ok(app.includes('기대인플레 5Y5Y') && app.includes('경보 아님(기준'), '화면 배지');
  // 물가 축 I 계산에는 T5YIFR 이 들어가지 않는다(투표권 없음)
  assert.ok(!/inflationGap\([^)]*t5yifr/.test(read('engine/cycle.js')), 'I 계산에 T5YIFR 미사용');
});

/* ---------------- ③ 산업생산·실질 소매판매(무투표 확인 카드) ---------------- */

test('24-③ realSideCheck — 3개월 연율·전년동월비·최근 6개월', () => {
  const levels = new Map();
  for (let i = 0; i < 30; i += 1) {
    const m = new Date(Date.UTC(2024, i, 1));
    levels.set(`${m.getUTCFullYear()}-${String(m.getUTCMonth() + 1).padStart(2, '0')}`, 100 + i);
  }
  const r = realSideCheck(levels, { asOf: '2026-05' });
  assert.ok(r, '결과');
  assert.equal(r.asOf, '2026-05');
  assert.equal(r.level, 128);
  assert.ok(r.mom3 > 0, '3개월 연율 양수');
  assert.ok(r.yoy > 0, '전년동월비 양수');
  assert.equal(r.dir, 'up');
  assert.equal(r.rows.length, 6, '최근 6개월');
  assert.ok(r.rows.every((x) => x.m && x.v != null));
  assert.ok(r.scope.includes('미반영'));
  assert.equal(realSideCheck(new Map()), null);
});

test('24-③ data/cycle.json — 확인 카드 값이 있고 판정(G)에는 섞이지 않는다', () => {
  const cf = data.us.confirm;
  assert.ok(cf && cf.indpro && cf.rrsfs, '확인 카드 두 지표');
  assert.ok(cf.indpro.name === '산업생산' && cf.rrsfs.name === '실질 소매판매');
  assert.ok(cf.indpro.asOf && cf.indpro.rows.length >= 2);
  assert.ok(cf.scope.includes('투표에는 넣지 않고'), cf.scope);
  // 판정 입력(buildUsRows)은 산업생산·실소매를 받지 않는다 — 무투표 원칙
  const engine = read('engine/cycle.js');
  const buildUs = /export function buildUsRows\(inputs\) \{([\s\S]*?)\n\}/.exec(engine)[1];
  assert.ok(!/indpro|rrsfs/i.test(buildUs), 'G 계산에 산업생산·실소매 없음');
  assert.ok(app.includes('무투표 · 판정 미반영') && app.includes('확인용 실물 지표'), '화면 카드');
});

/* ---------------- ④ 소프트-하드 괴리 2단 경보 ---------------- */

const ismMonth = (m, values) => ({ m, values });

test('24-④ 두 달 연속 조건이면 경보(level 2) — 매매 차단 아님', () => {
  const div = softHardDivergence({
    ismMonths: [ismMonth('2026-09', [54.5, 55.3, 54.9]), ismMonth('2026-10', [55.5, 55.5, 54.5])],
    cfnai: [{ m: '2026-09', v: -0.02 }, { m: '2026-10', v: -0.05 }],
    payrolls: [{ m: '2026-09', v: 40 }, { m: '2026-10', v: -6 }],
  });
  assert.equal(div.active, true);
  assert.equal(div.level, 2);
  assert.equal(div.slow, false);
  assert.ok(div.note.includes('매매 차단은 아닙니다'));
  assert.equal(div.checks.length, 2);
  assert.ok(div.checks.every((c) => c.soft && c.hard));
  assert.equal(div.threshold.ism, 52);
  assert.equal(div.threshold.months, 2);
});

test('24-④ CFNAI < −0.15 이면 2단(감속 안내) — 차단은 아니다', () => {
  const div = softHardDivergence({
    ismMonths: [ismMonth('2026-09', [55, 55, 54]), ismMonth('2026-10', [55.5, 55.5, 54.5])],
    cfnai: [{ m: '2026-09', v: -0.18 }, { m: '2026-10', v: -0.2 }],
    payrolls: [],
  });
  assert.equal(div.active, true);
  assert.equal(div.level, 3);
  assert.equal(div.slow, true);
  assert.ok(div.note.includes('1개월 유보·감속'));
  assert.ok(div.note.includes('차단'));
});

test('24-④ 한 달만 맞으면 형성 1개월째(경보 아님) — 2개월 규칙을 깎지 않는다', () => {
  const div = softHardDivergence({
    ismMonths: [ismMonth('2026-09', [54.5, 55.3, 54.9]), ismMonth('2026-10', [55.5, 55.5, 54.5])],
    cfnai: [{ m: '2026-09', v: 0.01 }, { m: '2026-10', v: -0.05 }],
    payrolls: [{ m: '2026-09', v: 144 }, { m: '2026-10', v: -6 }],
  });
  assert.equal(div.active, false);
  assert.equal(div.forming, true);
  assert.equal(div.level, 1);
  assert.equal(div.state, 'forming');
  assert.ok(div.note.includes('2개월째'));
});

test('24-④ ISM 이 3종 중 2개 미만 ≥52 이면 소프트 조건 불충족', () => {
  const div = softHardDivergence({
    ismMonths: [ismMonth('2026-09', [49, 51, 54.9]), ismMonth('2026-10', [48, 50.5, 54.5])],
    cfnai: [{ m: '2026-09', v: -0.02 }, { m: '2026-10', v: -0.05 }],
    payrolls: [],
  });
  assert.equal(div.active, false);
  assert.equal(div.level, 0);
  assert.equal(div.state, 'none');
});

test('24-④ CFNAI +0.15 이상 2개월이면 해소 추적', () => {
  const div = softHardDivergence({
    ismMonths: [ismMonth('2026-09', [49, 55, 54.9]), ismMonth('2026-10', [48, 55.5, 54.5])],
    cfnai: [{ m: '2026-09', v: 0.2 }, { m: '2026-10', v: 0.16 }],
    payrolls: [],
  });
  assert.equal(div.state, 'resolved');
  assert.ok(div.note.includes('해소'));
});

test('24-④ 화면 — 형성·경보 배지와 근거 줄이 있고 차단 아님을 적는다', () => {
  assert.ok(app.includes('function cyDivergenceBlock'));
  assert.ok(app.includes('심리-실물 괴리 형성 1개월째') || app.includes("'심리-실물 괴리 형성 1개월째'"));
  assert.ok(app.includes('심리-실물 괴리'));
  assert.ok(app.includes('매매 차단은 없습니다'));
  assert.ok(app.includes('softHardDivergence'), '엔진 함수를 화면이 쓴다');
  assert.ok(css.includes('.cy-divergence'), 'CSS');
});

/* ---------------- ⑤ 금리 기대경로 DGS2 − DFF ---------------- */

test('24-⑤ DGS2−DFF 를 자동 수집·표시하고, 판정 R 은 건드리지 않는다', () => {
  const build = read('tools/build_cycle.mjs');
  assert.ok(build.includes("await fred('DGS2')"), 'FRED DGS2 수집');
  const rp = data.us.current.ratePath;
  assert.ok(rp && rp.dgs2 != null && rp.dff != null, 'ratePath 블록');
  assert.ok(Math.abs(rp.diff - (rp.dgs2 - rp.dff)) < 0.011, `DGS2−DFF ${rp.diff} = ${rp.dgs2} − ${rp.dff}`);
  assert.ok(app.includes('DGS2−DFF') && app.includes('금리 기대경로'));
  assert.ok(app.includes('참고(판정 미반영)'), '참고 등급 표기');
  // R 은 DFII5 Z 그대로(기대경로는 투표권 없음)
  assert.equal(data.us.current.r != null, true);
  assert.ok(read('engine/cycle.js').includes('r: dfii5Z[i] == null ? null : round(dfii5Z[i], 3)'));
});

test('24-⑤ FOMC 점도표·r*·의사록 같은 수동 카드는 넣지 않았다(사용자 지시)', () => {
  for (const word of ['점도표', '중립금리', 'r*', '의사록']) {
    assert.ok(!app.includes(word), `화면에 '${word}' 없음`);
    assert.ok(!css.includes(word), `CSS 에 '${word}' 없음`);
  }
});

/* ---------------- ① 표기 정직화 ---------------- */

test('24-① 1번 히어로 — 84점 옆에 "보정된 확률이 아니라"를 직접 적는다', () => {
  assert.ok(app.includes('보정된 확률이 아니라'), '확률 아님 캡션');
  assert.ok(app.includes('hero-note'), '캡션 클래스');
  assert.ok(css.includes('.hero .hero-note'), 'CSS');
  const hero = /function renderHero\(\) \{([\s\S]*?)\n  \}\n/.exec(app)[1];
  assert.ok(hero.includes('scoreNote +'), '히어로 HTML 에 캡션');
  assert.ok(hero.indexOf('scoreNote +') > hero.indexOf('regime regime-row'), '점수 줄(regime-row) 아래에 붙는다');
});

test('24-① 1번 미국 판정 — 이익 축 공백·3축 합의 미충족을 숨기지 않는다', () => {
  const hero = /function renderHero\(\) \{([\s\S]*?)\n  \}\n/.exec(app)[1];
  assert.ok(hero.includes('이익 축 공백'), '이익 축 공백 배지');
  assert.ok(hero.includes('3축 동방향 합의 미충족'), '합의 미충족 배지');
  assert.ok(hero.includes('state-pill warn'), '경고 배지 스타일');
  assert.ok(css.includes('.state-pill'));
});

test('24-① 두 화면 불일치 → 1번 화면에 WATCH 결합 안내(새 주문 없음)', () => {
  const fn = /function cycleCombineBanner\(\) \{([\s\S]*?)\n  \}\n/.exec(app);
  assert.ok(fn, 'cycleCombineBanner 본문');
  assert.ok(fn[1].includes('WATCH — 기존 비중 유지 · 신규 위험자산 확대 보류(정기 적립 유지)'), 'WATCH 문구');
  assert.ok(fn[1].includes("model.macro.market !== 'us'"), '한국 탭에는 깔지 않는다');
  assert.ok(fn[1].includes('같은 방향으로 확정되지 않았'), '왜 깔리는지 적는다');
  assert.ok(fn[1].includes('새 주문을 만들지 않고') && fn[1].includes('실전 비중·주문 수량은 계속 1번'), '권한 분리 문구');
  assert.ok(app.includes('banner = cycleCombineBanner()') && app.includes('banner +'), '오늘 화면에 붙는다');
  assert.ok(css.includes('.watch-banner'));
});

test('24-① 2번 히어로 — 45.0% 아래 "거리 지표" 캡션(미국·한국 모두)', () => {
  assert.ok(app.includes('4계절 중심까지의 거리를 정규화한 지표'), '거리 지표 캡션');
  const us = /function renderCycle\(\) \{([\s\S]*?)\n  \}\n/.exec(app)[1];
  const kr = /function cyKrHero\(kr\) \{([\s\S]*?)\n  \}\n/.exec(app)[1];
  /* 27라운드 E — 캠션은 그대로 두고, 그 아래에 '포화값·NFCI 미반영'을 붙이기 위해 계좌 값을 받는다. */
  assert.ok(us.includes('cyPctNote(c)'), '미국 히어로');
  assert.ok(kr.includes('cyPctNote(kc)'), '한국 히어로');
});

/* ---------------- 데이터·배포 ---------------- */

test('24-데이터 새 지표는 모두 FRED 자동 수집이고 캐시에도 남는다', () => {
  const build = read('tools/build_cycle.mjs');
  for (const id of ['PCEPILFE', 'T5YIFR', 'DGS2', 'INDPRO', 'RRSFS']) {
    assert.ok(build.includes(`await fred('${id}')`), `${id} 수집`);
  }
  assert.ok(build.includes('realSideCheck'), '확인 카드 계산 연결');
  assert.ok(data.meta.limitations.join(' ').includes('참고 등급'), '한계 고지에 참고 등급');
});

test('24-배포 캐시는 v31(40R에서 올림)', () => {
  assert.ok(sw.includes("const CACHE = 'macro-cycle-v43';"));
  assert.ok(!sw.includes('macro-cycle-v20'), '이전 캐시 이름이 남지 않는다');
});

test('24-기존 판정 표시는 그대로 — 히어로 제목 규칙(초/늦)은 바뀌지 않았다', () => {
  const d = displayVerdict(data.us.current, seasonWeights(data.us.current));
  assert.ok(d, '표시 규칙');
  assert.ok(Object.keys(seasonWeights(data.us.current)).length === 4);
  const sum = Object.values(seasonWeights(data.us.current)).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 100) < 0.3, `비중 합계 ${sum}`);
});
