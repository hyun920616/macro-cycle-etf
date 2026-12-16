/**
 * 28) P2 백테스트·연구 5자 만장일치 A~F — 구현·회귀 잠금 (2026-12-15)
 *
 *  ②(A) 계절 비중 상한 ±0.6 → ±1.0. 포화(상한에 붙어 비중이 반응하지 않는 달) 17.2% → 6.2%.
 *        판정·목표비중·주문 산식은 그대로 — 이 상한은 표시용 계절 비중과 시계 핀에만 쓰인다.
 *  ④(C) 수출 ±40% 제외 유지 + 표기 보강 — 실제 적용 가중치(선행 100% / 수출 0%)·연속 기간·'판정 불변'.
 *  ③(B) R > +1.5 게이트 배선 폐기(자동 상한 캡 없음) · NFCI −10%p 는 꼬리보험 플래그(설계만, 기본 OFF).
 *  ⑤(E) 빈티지 종결(2011-05~, 2004~2011 재현 불가 명시) · BIS 는 그림자 표시까지 · 모델 편입 P3.
 *  F(D) 감사 지적 6건(명목·세전 청산·비용 민감도·표본 편중·미완결 12월·발표 시차)을 한계 문서/모달에 명시.
 *
 * 데이터 의존 주의: 값 회귀는 2026-12-15 스냅숏(KR G 2.653 · I 0.953 / US G 0.067 · I 0.85)이다.
 * 자동 수집이 값을 바꿔도 깨지지 않도록, live 파일은 구조(필드·문구)만 잠그고 값은 '그 달일 때만' 확인한다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CYCLE_PARAMS, seasonWeights, phasePoint, summarize } from '../engine/cycle.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const app = read('app/app.js');
const sw = read('app/sw.js');
const bundle = read('app/engine.bundle.js');
const cycleData = json('data/cycle.json');
const btData = json('data/backtest.json');

/* ---------------- ② clip ±1.0 ---------------- */

test('28-② CYCLE_PARAMS.weightClip = 1.0 — 계절 비중·시계 핀이 이 상수를 쓴다', () => {
  assert.equal(CYCLE_PARAMS.weightClip, 1.0);
  const src = read('engine/cycle.js');
  assert.ok(!/summary\.(i|g)\s*\/\s*0\.6/.test(src), '0.6 하드코딩이 남아 있지 않다');
  assert.match(src, /summary\.i \/ CYCLE_PARAMS\.weightClip/);
  assert.match(src, /summary\.g \/ CYCLE_PARAMS\.weightClip/);
  /* 번들도 같은 값을 갖는다(화면은 번들을 쓴다). */
  assert.ok(bundle.includes('weightClip') && bundle.includes('tailInsurance'));
});

test('28-② 포화는 |G| 또는 |I| ≥ 1.0 에서만 — 스냅숏 값 회귀(한국 68.4 → 67.5 · 미국 45.0 → 41.6)', () => {
  /* 상한 ±1.0 에서 1등 계절의 최대값은 두 축이 모두 포화된 68.4%(±0.6 때와 같은 상한값). */
  const both = seasonWeights({ g: 3, i: 3 });
  assert.equal(both.summer, 68.4, '두 축이 모두 상한이면 여름 68.4%');
  /* 한 축만 상한이면 그 축은 살아 있어(0.953) 값이 달라진다 — 예전엔 0.6 에서 잘려 68.4% 였다. */
  const kr = seasonWeights({ g: 2.653, i: 0.953 });
  assert.equal(kr.summer, 67.5, '한국 2026-10 — 경기만 상한(물가 0.953 < 1.0)');
  const us = seasonWeights({ g: 0.067, i: 0.85 });
  assert.equal(us.summer, 41.6, '미국 2026-10 — 상한에 붙은 축 없음');
  assert.equal(us.autumn, 37.5);
  /* 상한 반경이 넓을수록 같은 방향으로 더 멀리 간 값이 서로 다른 비중을 낸다(포화 해제 확인).
     예전 ±0.6 이면 0.7·0.8·0.9 가 모두 1.0 으로 잘려 같은 값이었지만, 지금은 반응한다. */
  const w7 = seasonWeights({ g: 0.7, i: 0.7 }).summer;
  const w8 = seasonWeights({ g: 0.8, i: 0.8 }).summer;
  const w9 = seasonWeights({ g: 0.9, i: 0.9 }).summer;
  assert.ok(w7 !== w8 && w8 !== w9, '0.6~1.0 사이에서도 비중이 반응한다(예전엔 셋 다 68.4% 로 같았다)');
  /* 1.0 을 넘어가면 다시 포화된다. */
  assert.equal(seasonWeights({ g: 1.2, i: 1.2 }).summer, seasonWeights({ g: 9, i: 9 }).summer);
  /* 시계 핀도 같은 상한을 쓴다 — |I| 0.85 는 상한에 붙지 않는다. */
  const p = phasePoint({ g: 0.067, i: 0.85 });
  assert.equal(p.ix, 0.85);
  assert.equal(p.gy, 0.067);
  assert.equal(phasePoint({ g: 2.5, i: 0.5 }).gy, 1, '경기만 상한에 붙는다');
});

test('28-② 화면 포화 표기의 상한값이 엔진 상수와 같다', () => {
  const m = app.match(/CY_WEIGHT_CLIP = ([0-9.]+)/);
  assert.ok(m, 'app 상수 CY_WEIGHT_CLIP');
  assert.equal(Number(m[1]), CYCLE_PARAMS.weightClip, 'app 과 engine 상한이 같은 값');
  assert.ok(app.includes("' 가 상한(±' + clipTxt + ')에 붙은 포화값"), '포화 표기 문구');
  assert.ok(app.includes('Math.abs(Number(c.i)) / CY_WEIGHT_CLIP'), '물가 축 상한 판정');
  assert.ok(app.includes('Math.abs(Number(c.g)) / CY_WEIGHT_CLIP'), '경기 축 상한 판정');
  /* 계절 비중 상한이 바뀐 이유와 범위를 화면이 직접 적는다(판정·비중 불변). */
  assert.ok(app.includes('계절 비중 상한 ±1.0 (28라운드)'));
  assert.ok(app.includes('국면 판정·목표비중·주문은 바뀌지 않았습니다'));
  assert.ok(app.includes('17.2%'), '포화 비율 근거');
});

test('28-① 가중치 A(60:40) 유지 확정 — B·C 무차별, D 기각을 화면이 적는다', () => {
  assert.equal(CYCLE_PARAMS.growthWeights.cfnai, 0.6);
  assert.equal(CYCLE_PARAMS.growthWeights.claims, 0.4);
  assert.ok(app.includes('<b>가중치 A(60:40) 유지 확정</b>'));
  assert.ok(app.includes('통계적 무차별 구간'));
  assert.ok(app.includes('D(잔차)'), 'D 기각 사유 표기');
  assert.ok(read('docs/r28-p2-decisions.md').includes('D(ICSA 에서 CFNAI 설명분을 120개월 회귀로 제거한 잔차)는 **11개 창 전부에서 A 보다 나빴다**'));
});

/* ---------------- ③ 게이트 폐기·꼬리보험 ---------------- */

test('28-③ R > +1.5 게이트 배선 폐기 — 자동 위험자산 상한 캡 상수가 없다', () => {
  assert.equal('nfciGate' in CYCLE_PARAMS, false, '23라운드에 지운 상수가 되살아나지 않았다');
  assert.equal('riskBudgetCutPp' in CYCLE_PARAMS, false);
  /* 요약에도 캡을 적용하는 필드가 없다 — 경보(alerts)만 남는다. */
  const s = summarize(cycleData.us.rows, { market: '미국' });
  assert.ok(Array.isArray(s.alerts));
  assert.equal(s.riskBudgetCut, undefined);
  assert.equal(s.riskCutPp, undefined);
  /* 화면·문서에 '공식 폐기'와 근거(27개월·CAGR −0.38%p)를 적는다. */
  assert.ok(app.includes('공식 폐기'));
  assert.ok(app.includes('2022-10~2025-02 27개월'));
  assert.ok(app.includes('CAGR −0.38%p'));
  const doc = read('docs/r28-p2-decisions.md');
  assert.ok(doc.includes('R 게이트 폐기(공식)'));
  assert.ok(doc.includes('자동 위험자산 상한 캡 배선은 어디에도 넣지 않는다'));
});

test('28-③ NFCI 꼬리보험 플래그는 설계만 — 기본 OFF, 판정·비중에 미적용', () => {
  assert.equal(CYCLE_PARAMS.tailInsurance.enabled, false, '기본 OFF');
  assert.equal(CYCLE_PARAMS.tailInsurance.nfciAbove, 1.0);
  assert.equal(CYCLE_PARAMS.tailInsurance.riskCutPp, 10);
  /* 요약에 상태가 남는다(다음 데이터 빌드부터 data/cycle.json 에 기록 · 앱은 없어도 동작). */
  const s = summarize(cycleData.us.rows, { market: '미국' });
  assert.equal(s.tailInsurance.enabled, false);
  assert.equal(s.weightClip, 1.0);
  /* 앱이 이 플래그로 비중을 깎는 배선을 하지 않는다 — 문구는 '기본 OFF'만. */
  assert.ok(app.includes('꼬리보험 플랙') || app.includes('꼬리보험 플래그'));
  assert.ok(app.includes('기본 OFF'));
  assert.ok(!/tailInsurance\.enabled\s*\)\s*\{/.test(app), '앱이 플래그를 켜는 분기를 갖지 않는다');
  /* live 데이터에 값이 있으면 그것도 OFF 여야 한다(다음 빌드 이후). */
  if (cycleData.us.current.tailInsurance) assert.equal(cycleData.us.current.tailInsurance.enabled, false);
});

/* ---------------- ④ 수출 ±40% 표기 보강 ---------------- */

test('28-④ 수출 제외 — 실제 적용 가중치·연속 기간·판정 불변을 히어로와 상세에 함께 적는다', () => {
  assert.ok(app.includes('function cyKrExportLine('), '히어로 줄');
  assert.ok(app.includes('cyKrExportLine(kc)'), '히어로에 붙는다');
  assert.ok(app.includes('적용 가중치 <b>선행 100% / 수출 0%</b>'));
  assert.ok(app.includes('(정상 달은 선행 60% / 수출 40%)'));
  assert.ok(app.includes('<b>이 처리는 판정을 바꾸지 않습니다</b>'));
  assert.ok(app.includes('±25%·±40% 윈저 캡'));
  assert.ok(app.includes('0~1개월'), '248개월 중 0~1개월 근거');
  /* 상세 카드에도 같은 사실이 붙는다(27라운드 경고문 확장). */
  assert.ok(app.includes('처리 방식(현행 0% 제외 · ±25%·±40% 윈저 캡 · 원값)을 바꿔도 확정 국면은 같은 달이었습니다'));
  /* 데이터는 실제 적용 가중치를 그대로 들고 있다(한국 2026-10 은 선행 100% / 수출 0%). */
  const kr = cycleData.kr.current;
  if (kr.asOf === '2026-10') {
    assert.equal(kr.exportAxisExcluded, true);
    assert.equal(kr.exportExcludedMonths, 7);
    assert.deepEqual(kr.exportAppliedWeights, { lead: 1, exports: 0 });
    assert.equal(kr.exportStreakWarn, true);
  }
});

/* ---------------- ⑤ 빈티지 종결 · BIS P3 ---------------- */

test('28-⑤ 빈티지 검증 종결(2011-05~) · 2004~2011 재현 불가 · BIS P3 등록을 화면·문서에 남긴다', () => {
  assert.ok(app.includes('2011-05 이후 구간을 검증하고 종결'));
  assert.ok(app.includes('2004~2011 구간은 실시간 재현이 불가'), '재현 불가 명시');
  assert.ok(app.includes('2.8%'), '국면이 바뀐 달 비율');
  assert.ok(app.includes('중기 금융사이클(BIS) — P3 과제'));
  assert.ok(app.includes('수집·그림자 표시까지만 허용'));
  const doc = read('docs/r28-p2-decisions.md');
  assert.ok(doc.includes('검증 종결(아카이브)'));
  assert.ok(doc.includes('184개 빈티지'));
  assert.ok(doc.includes('모델 편입은 **P3**'));
  /* 연구 원문 아카이브가 프로젝트 안에 남아 있다. */
  const arc = read('docs/p2-research-archive.md');
  assert.ok(arc.includes('P2 실측 백테스트·연구 결과'));
  assert.ok(arc.includes('CFNAIMA3 **184개 빈티지'));
});

test('28-② ±1.5 승격 조건(사전 고정)이 문서에 있다', () => {
  const doc = read('docs/r28-p2-decisions.md');
  for (const t of ['±1.5 승격 조건', '−0.05%p', '+0.3%p', '35% 이상', '거래비용 반영 재확인', '사용자 승인']) {
    assert.ok(doc.includes(t), t);
  }
  assert.ok(read('docs/cycle-model.md').includes('±1.5 승격은 하위기간 CAGR −0.05%p'));
});

/* ---------------- F 감사 지적 ---------------- */

test('28-F 백테스트 한계 6건 — 모달(data/backtest.json)과 생성기(build_backtest.mjs)에 같이 있다', () => {
  const lim = btData.meta.limitations;
  const build = read('tools/build_backtest.mjs');
  const need = [
    ['세전', '최종 평가액은 청산 전 · 세전 금액이다'],
    ['원화 실질', '원화 실질수익률이 아니라 명목 수익률이다'],
    ['거래비용 민감도', '2배로 올리면 미국 직투 $830,585 → $806,220'],
    ['표본 편중', '2008 금융위기와 2020 코로나 두 사건이 만든 값'],
    ['미완결 12월', '14일까지만 반영된 미완결 달'],
    ['발표 시차', '발표 시차는 1개월로 단순화했다'],
  ];
  for (const [name, text] of need) {
    assert.ok(lim.some((l) => l.includes(text)), `data/backtest.json — ${name}`);
    assert.ok(build.includes(text), `build_backtest.mjs — ${name}`);
  }
  assert.equal(lim.length, 14, '기존 8 + 28R 6');
  /* 세후 청산 상한·비용 민감도 수치는 실측값 그대로. */
  assert.ok(lim.some((l) => l.includes('$124,209')));
  assert.ok(lim.some((l) => l.includes('12.40억 → 11.69억')));
  assert.ok(lim.some((l) => l.includes('2.38억 → 2.34억')));
});

test('28-F 0.26% 차이는 "데이터 기준일 차이로 추정"까지만 — 로직 차이 단정 없음', () => {
  const doc = read('docs/step2-backtest.md');
  assert.ok(doc.includes('$828,398'));
  assert.ok(doc.includes('$830,585'));
  assert.ok(doc.includes('데이터 기준일 차이로 추정'));
  assert.ok(doc.includes('로직 차이라고 단정하지 않는다'));
  assert.ok(!doc.includes('로직 차이는 없다'));
});

/* ---------------- 배포 규칙 ---------------- */

test('28R 캐시 버전 v24 → v25 · 문서 3종 갱신', () => {
  assert.ok(sw.includes("const CACHE = 'macro-cycle-v26'"));
  assert.ok(sw.includes('28R(P2 백테스트·연구 5자 만장일치 A~F)'));
  assert.ok(read('README.md').includes('28라운드는 P2 백테스트·연구 5자 만장일치 A~F'));
  assert.ok(read('docs/cycle-model.md').includes('## 28라운드 — P2 백테스트·연구 5자 만장일치(A~F) 반영'));
});
