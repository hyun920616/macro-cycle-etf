/**
 * 27) 26라운드 5자 만장일치 P0·P1 ①~⑥ — 구현·회귀 잠금.
 *
 *  ①(A P0) 신용 결측을 '완화'로 쓰지 않는다 — '신용 미확인(데이터 미연동)', NFCI 0 은 '중립'.
 *           일치도(count/가용 축)와 데이터 충족률(핵심 3축)을 분리 표기.
 *  ②(B P0) HY OAS·T10Y2Y 비교 기준을 직전 거래일 → 전월 말(월간 기준)로 정렬.
 *           기본 화면은 '월간 판정(전월 말)'만, 당월 잠정(MTD)·전일 변동은 참고(판정 입력 제외).
 *  ③(C P0·P1) 수출 축 3개월 이상 연속 제외 강조 + 실제 적용 가중치 동적 표시 + 수출 원지수/내수 병기.
 *  ④(D P0) '4개 축 0~3점 루브릭' 오표기 → '10개 지표 0~3점 가중합 = 국면 적합도'.
 *           대표 국면 / 계절 혼합 비중 / ETF 기본배분 혼합비 구분 표기(계산식 불변).
 *  ⑤(E P1) 2번 탭 계절 비중 = 2축 상대 가중치 · 확률 아님 · 포화값 · NFCI 미반영 명시,
 *           1번 탭(HY OAS)과 2번 탭(NFCI) 역할 분리(23라운드 NFCI 권한 0 유지).
 *  ⑥(F P1) CFNAI 중복 가중 · ALFRED 빈티지 미재현 · 22년 백테스트 3지표(INDPRO·UNRATE·HY OAS) 대체 규칙 명시.
 *
 * 데이터 의존 주의: 회귀 숫자(83.3 / 38.0 / 20.0)는 **2026-12-15 스냅숏**(AUTO_27R)으로 고정해 검증한다.
 * 자동 수집이 매일 바뀌므로 live 파일(data/backtest.json)에 숫자를 박으면 정기 워크플로가 테스트에서 막힌다.
 * live 파일은 구조(월말 정렬·필드·표기)만 잠그고, 값은 그 달일 때만 확인한다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { classifySides, summarize, buildKrRows, seasonWeights, displayVerdict, CYCLE_PARAMS } from '../engine/cycle.js';
import { runModel } from '../engine/index.js';
import { agreement } from '../engine/state-machine.js';
import { legacyRegimeTable } from '../engine/scoring.js';
import { computeIndicators } from '../tools/lib/indicators.mjs';
import { accounts, macroUS, macroKR, momentum, fundamental } from './helpers.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const app = read('app/app.js');
const css = read('app/styles.css');
const sw = read('app/sw.js');
const cycleData = json('data/cycle.json');
const btData = json('data/backtest.json');

/* 2026-12-15 자동 수집 7지표 스냅숏 — 회귀 숫자를 결정적으로 만들기 위한 동결 사본. */
const AUTO_27R = {
  'us-4': { current: 4.28, prior: 2.22, prior2: 2.49, obsDate: '2026-09-30' },
  'us-5': { current: 4, prior: 4.1, prior2: 4.2, obsDate: '2026-11-30' },
  'us-6': { current: -6, prior: 144, prior2: 3, obsDate: '2026-11-30' },
  'us-7': { current: 2.93, prior: 2.57, prior2: 2.45, obsDate: '2026-11-30' },
  'us-8': { current: 4.125, prior: 3.875, prior2: 3.625, obsDate: '2026-12-10' },
  /* 27라운드 B 적용 후(월간 기준) — 전월 말 2026-11-30 · 재전월 말 10-30 · 3개월 전 09-30 */
  'us-9': { current: 0.19, prior: 0.38, prior2: 0.41, obsDate: '2026-11-30', basis: 'month-end' },
  'us-10': { current: 3.6, prior: 3.44, prior2: 3.12, obsDate: '2026-11-30', basis: 'month-end' },
};
/* 같은 날의 정렬 전(직전 거래일) 값 — ②의 before 대조용. */
const AUTO_27R_BEFORE = {
  ...AUTO_27R,
  'us-9': { current: 0.14, prior: 0.14, prior2: 0.15, obsDate: '2026-12-14' },
  'us-10': { current: 3.8, prior: 3.76, prior2: 3.65, obsDate: '2026-12-11' },
};

function overlay(base, values) {
  return {
    ...base,
    indicators: base.indicators.map((ind) => {
      const a = values[ind.id];
      return a ? { ...ind, ...a, auto: true } : { ...ind, auto: false };
    }),
  };
}

const run = (market = 'us', values = AUTO_27R) =>
  runModel({
    accounts,
    accountId: market === 'kr' ? 'kospi-isa' : 'us-direct',
    asOf: '2026-12-15',
    macroUS: overlay(macroUS, values),
    macroKR,
    momentum,
    fundamental,
    holdings: { cash: 0, addCash: 0 },
    priorState: { asOf: '2026-11-30', stage: 'HOLD', regime: 'Slowdown', second: 'Spring' },
    stopListAnswers: {},
    profitFallback: btData.profitFallback || null,
  });

/* ================= ① 신용 결측 표기 ================= */

test('27-① classifySides — NFCI 결측은 완화가 아니라 "신용 미확인(데이터 미연동)"', () => {
  const row = (nfci) => ({ m: '2026-10', g: 1.2, i: 0.5, r: 0.1, nfci, pivot: false });
  const [missing] = classifySides([row(null)]);
  assert.equal(missing.rawSeason, 'summer');
  assert.match(missing.why, /신용 미확인\(데이터 미연동\)/);
  assert.equal(missing.creditState, 'unknown');
  assert.equal(missing.why.includes('신용 여건 완화'), false, '결측을 완화로 쓰지 않는다');

  const [zero] = classifySides([row(0)]);
  assert.match(zero.why, /신용 여건 중립/);
  assert.equal(zero.creditState, 'neutral');
  assert.equal(zero.why.includes('완화'), false, 'NFCI 0 은 중립(완화 아님)');

  const [easy] = classifySides([row(-0.6)]);
  assert.match(easy.why, /신용 여건 완화/);
  assert.equal(easy.creditState, 'easy');

  const [tight] = classifySides([row(1.2)]);
  assert.match(tight.why, /조여 있습니다/);
  assert.equal(tight.creditState, 'tight');
});

test('27-① 데이터 — 한국 cycle.json 은 이제 "신용 미확인"으로 적고, 미국 결측 행도 같은 규칙', () => {
  /* 신용 문구는 여름일 때만 붙는다. 문장은 여름이던 2026-12-27 사본으로 보고, 지금 자료는 '완화'라고 적지 않는지만 본다. */
  const kr = json('tests/fixtures/2026-12/cycle-current.json').kr;
  assert.match(kr.why, /신용 미확인\(데이터 미연동\)/, kr.why);
  assert.equal(cycleData.kr.current.why.includes('신용 여건 완화'), false);
  assert.equal(cycleData.kr.current.creditState, 'unknown');
  /* 히어로 원인 줄(displayVerdict.why)에도 같은 사실이 실린다 — 화면에서 보는 문장. */
  const d = displayVerdict(kr, seasonWeights(kr));
  assert.match(d.why, /신용 미확인\(데이터 미연동\)/, d.why);
  const dUs = displayVerdict(cycleData.us.current, seasonWeights(cycleData.us.current));
  assert.match(dUs.why, /신용 (조임|완화|중립)/, dUs.why);
  /* 미국 행에도 nfci 결측이 있는 달은 완화로 끝나지 않는다. */
  const usMissing = (cycleData.us.rows || []).filter((r) => r.nfci == null && r.rawSeason === 'summer');
  assert.equal(usMissing.some((r) => /신용 여건 완화$/.test(r.why)), false);
  /* 한국 행 자체도 구조적으로 nfci=null 이다(ECOS·KOSIS 에 NFCI 없음). */
  assert.equal((cycleData.kr.rows || []).every((r) => r.nfci == null), true);
});

test('27-① 일치도(2/2축)와 데이터 충족률(2/3축)을 분리 — 한국 계좌', () => {
  const m = run('kr');
  const agr = m.regime.agreement;
  assert.equal(agr.availableAxes, 2, '성장·고용만 가용');
  assert.equal(agr.count, 2);
  assert.equal(agr.coreAxes, 3, '핵심 3축(성장·고용·신용)');
  assert.equal(agr.coreAvailable, 2, '신용 미연동 → 2/3');
  assert.equal(agr.ok, true, '가용 2축 일치는 그대로 판정에 쓴다(산식 불변)');
  const a = agreement({ growth: { available: true, score: 60 }, employment: { available: true, score: 40 }, credit: { available: false }, profit: { available: false } });
  assert.deepEqual(
    { count: a.count, availableAxes: a.availableAxes, coreAvailable: a.coreAvailable, coreAxes: a.coreAxes },
    { count: 2, availableAxes: 2, coreAvailable: 2, coreAxes: 3 },
  );
});

test('27-① 화면 — 일치도·데이터 충족·신용 축 미연동 문구가 히어로와 지표 카드에 있다', () => {
  assert.ok(app.includes("'일치도 ' + agr0.count + '/' + agr0.availableAxes + '축'"), '일치도 표기');
  assert.ok(app.includes("' · 데이터 충족 ' + agr0.coreAvailable"), '데이터 충족률 표기');
  assert.ok(app.includes('신용 축 미연동(수동 스프레드 없음)'), '신용 축 미연동 배지');
  assert.ok(app.includes('결측을 중립·완화로 쓰지 않음'), '결측≠중립 문구');
});

/* ================= ② 전월 말 정렬 ================= */

const dailySeries = (rows) => rows.map(([d, v]) => ({ d, v }));

test('27-② monthlyBasis — 일별 시리즈를 전월 말·재전월 말·3개월 전 말로 정렬한다', () => {
  const rows = dailySeries([
    ['2026-08-28', 0.8], ['2026-08-31', 0.9],
    ['2026-09-29', 1.0], ['2026-09-30', 1.1],
    ['2026-10-29', 1.5], ['2026-10-30', 1.6],
    ['2026-11-27', 2.0], ['2026-11-30', 2.2],
    ['2026-12-09', 2.4], ['2026-12-10', 2.5], ['2026-12-11', 2.9],
  ]);
  const list = computeIndicators({
    series: { T10Y2Y: rows, BAMLH0A0HYM2: rows },
    collectedAt: '2026-12-15',
  });
  for (const id of ['us-9', 'us-10']) {
    const ind = list.find((i) => i.id === id);
    assert.equal(ind.basis, 'month-end', `${id} 기준`);
    assert.equal(ind.current, 2.2, `${id} 전월 말(11-30)`);
    assert.equal(ind.prior, 1.6, `${id} 재전월 말(10-30)`);
    assert.equal(ind.prior2, 1.1, `${id} 3개월 전 말(09-30)`);
    assert.equal(ind.obsDate, '2026-11-30', `${id} as_of`);
    assert.equal(ind.basisMonth, '2026-11');
    assert.equal(ind.mtd.v, 2.9, '당월 잠정(MTD)은 참고로만');
    assert.equal(ind.mtd.d, '2026-12-11');
    assert.equal(ind.prevDay.v, 2.5, '전일 변동도 참고로만');
    assert.equal(ind.allowDays, 40, '월말 기준이므로 신선도 허용일을 늘린다');
    assert.match(ind.note, /월말 기준/);
    assert.match(ind.note, /판정 입력이 아닙니다/);
  }
  /* 달이 아직 안 끝났으면(오늘이 그 달의 마지막 날) 그 달은 잠정으로 남긴다. */
  const sameDay = computeIndicators({ series: { T10Y2Y: rows }, collectedAt: '2026-11-30' }).find((i) => i.id === 'us-9');
  assert.equal(sameDay.current, 1.6, '11-30 당일에는 10월 말이 마지막 완결월');
});

test('27-② 데이터 — live indicatorsAuto 의 us-9·us-10 은 월말 기준으로 정렬돼 있다', () => {
  const by = Object.fromEntries(btData.indicatorsAuto.indicators.filter((i) => !i.failed).map((i) => [i.id, i]));
  for (const id of ['us-9', 'us-10']) {
    assert.equal(by[id].basis, 'month-end', `${id} basis`);
    assert.match(by[id].obsDate, /-(28|29|30|31)$/, `${id} 월말 as_of`);
    assert.equal(by[id].basisMonth, by[id].obsDate.slice(0, 7), `${id} 기준월`);
    assert.ok(by[id].mtd && by[id].mtd.v != null, `${id} 당월 잠정은 참고로 남는다`);
    assert.ok(by[id].prevDay && by[id].prevDay.v != null, `${id} 전일 변동도 남는다`);
    assert.equal(by[id].allowDays, 40);
  }
  /* 2026-12-15 빌드에서 확인한 값 — 그 달에만 값까지 잠근다(자동 수집이 바뀌면 구조만 본다). */
  if (String(btData.indicatorsAuto.collectedAt || '').startsWith('2026-12')) {
    assert.equal(by['us-10'].obsDate, '2026-11-30');
    assert.equal(by['us-10'].current, 3.6, '11월 말 HY OAS');
    assert.equal(by['us-10'].prior, 3.44, '10월 말 HY OAS');
    assert.equal(by['us-9'].current, 0.19, '11월 말 10Y-2Y');
    assert.equal(by['us-9'].prior, 0.38, '10월 말 10Y-2Y');
  }
});

test('27-② 회귀(동결 데이터) — 전월 말 정렬 후 가을 적합도 상승·2위 봄→가을·1위 여름 83.3 유지', () => {
  const after = run('us', AUTO_27R);
  const fit = after.regime.fitness;
  const r1 = (x) => Math.round(x * 10) / 10;
  assert.equal(r1(fit.summer), 83.3, '1위 여름 불변');
  assert.equal(r1(fit.spring), 22.7, '봄 불변');
  assert.equal(r1(fit.winter), 10, '겨울 불변');
  /* 26R 합의안이 예상한 값은 '가을 20.0→30.0' 이었다. 그 값은 us-10(HY OAS) 만 전월 말로 바꾼 경우이고,
     이번 구현은 합의문 ③ 이 지적한 us-9(T10Y2Y)까지 같이 정렬했으므로 가을이 38.0 이 된다(차이 8.0 = 10Y-2Y 몫).
     어느 쪽이든 '가을 상승 · 2위 봄→가을 · 1위 여름 불변'은 그대로다. */
  assert.equal(r1(fit.autumn), 38, '가을 20.0 → 38.0 (us-10 단독이면 30.0)');
  assert.equal(after.regime.second.key, 'autumn', '2위 후보 봄 → 가을');
  assert.equal(r1(after.regime.second.value), 38);

  /* 정렬 전(직전 거래일)에는 가을 20.0 · 2위 봄이었다는 사실을 같은 테스트에서 대조한다. */
  const old = run('us', AUTO_27R_BEFORE);
  assert.equal(r1(old.regime.fitness.autumn), 20, '이전(전일 정렬) 가을 20.0');
  assert.equal(old.regime.second.key, 'spring', '이전 2위 봄');
  assert.equal(r1(old.regime.fitness.summer), 83.3, '1위 여름은 그대로');
  /* us-10 만 바꾸면 가을 30.0 — 26R 예상값과 같은지도 함께 잠근다. */
  const only10 = run('us', { ...AUTO_27R_BEFORE, 'us-10': AUTO_27R['us-10'] });
  assert.equal(r1(only10.regime.fitness.autumn), 30, 'us-10 단독이면 30.0(26R 예상값)');
  /* 단계·전환 판정은 바뀌지 않는다(격차 45.3 > 기준 15). */
  assert.equal(after.decision.stage, old.decision.stage, '실행단계 불변');
  assert.equal(after.regime.legacyTransition, '현재 국면 우세');
});

test('27-② 화면 — "월간 판정(전월 말)"만 기본 노출, MTD·전일은 접이식 참고', () => {
  assert.ok(app.includes('월간 판정(전월 말)'), '월간 판정 표기');
  assert.ok(app.includes('당월 잠정(MTD) · 전일 변동 보기 — 참고용, 판정 미반영'), '접이식 참고 표기');
  assert.ok(app.includes("i.basis === 'month-end'"), 'basis 로 골라 적는다');
  assert.ok(app.includes('판정 입력: 전월 말('), '판정 입력과 참고를 나눠 적는다');
  assert.ok(css.includes('.monthly-basis'), '접이식 스타일');
});

/* ================= ③ 수출 축 연속 제외 ================= */

function krInput(exportAt) {
  /* 36개월(2024-01 ~ 2026-12). exportAt(i) 로 수출금액을 직접 지정한다.
     수출 YoY 는 3개월 평균 비교라 계단을 올려도 두 달 뒤에야 반영된다 — 그 지연까지 그대로 검증한다. */
  const months = [];
  for (let i = 0; i < 36; i += 1) {
    const y = 2024 + Math.floor(i / 12);
    months.push(`${y}-${String((i % 12) + 1).padStart(2, '0')}`);
  }
  const exportsMap = new Map();
  const leading = new Map();
  const core = new Map();
  const base = new Map();
  months.forEach((m, i) => {
    exportsMap.set(m, exportAt(i));
    leading.set(m, 100 + Math.sin(i / 3) * 2);
    core.set(m, 100 + i * 0.05);
    base.set(m, 3.5);
  });
  return { months, leading, exports: exportsMap, coreCpi: core, baseRate: base, longRate: new Map() };
}

test('27-③ buildKrRows — 연속 제외 개월수와 실제 적용 가중치(선행 100% / 수출 0%)', () => {
  /* 24개월까지 100 → 그 뒤 200 으로 계단 상승. 3개월 평균이라 25번째 달부터 ±40%를 넘는다. */
  const input = krInput((i) => (i < 24 ? 100 : 200));
  const rows = buildKrRows(input);
  const at = (i) => rows.find((r) => r.m === input.months[i]);
  assert.equal(at(23).exportAxisExcluded, false, '계단 직전 달은 정상');
  assert.deepEqual(at(23).exportAppliedWeights, { lead: 0.6, exports: 0.4 }, '정상 달은 60:40');
  assert.equal(at(24).exportAxisExcluded, false, '계단 첫 달은 3개월 평균에 묻혀 아직 정상(33%)');
  for (let i = 25; i < 36; i += 1) {
    const r = at(i);
    assert.equal(r.exportAxisExcluded, true, `${r.m} 제외`);
    assert.equal(r.exportExcludedMonths, i - 24, `${r.m} 연속 개월수`);
    assert.deepEqual(r.exportAppliedWeights, { lead: 1, exports: 0 }, `${r.m} 선행 100%`);
  }
  const s = summarize(rows, { label: '한국' });
  assert.equal(s.exportExcludedMonths, 11);
  assert.equal(s.exportStreakWarn, true, '3개월 이상이면 강조');
  assert.deepEqual(s.exportAppliedWeights, { lead: 1, exports: 0 });

  /* 계단이 끝나면 3개월 평균이 내려오는 달에 연속 카운트가 0으로 초기화된다. */
  const reset = buildKrRows(krInput((i) => (i >= 24 && i <= 30 ? 200 : 100)));
  const at2 = (i) => reset.find((r) => r.m === input.months[i]);
  assert.equal(at2(31).exportExcludedMonths, 7, '25~31 = 7개월 연속');
  assert.equal(at2(32).exportAxisExcluded, false, '계단이 끝나면 빠짐');
  assert.equal(at2(32).exportExcludedMonths, 0, '연속 카운트 초기화');
});

test('27-③ 데이터 — live 한국 행이 연속 개월수·적용 가중치·원지수/내수 값을 함께 갖는다', () => {
  const kc = cycleData.kr.current;
  assert.equal(typeof kc.exportExcludedMonths, 'number', '연속 개월수 필드');
  assert.ok(kc.exportAppliedWeights && typeof kc.exportAppliedWeights.lead === 'number', '적용 가중치 필드');
  if (kc.exportAxisExcluded) {
    assert.ok(kc.exportExcludedMonths >= 1, `연속 ${kc.exportExcludedMonths}개월`);
    assert.deepEqual(kc.exportAppliedWeights, { lead: 1, exports: 0 }, '제외 달은 선행 100%');
    assert.equal(kc.exportStreakWarn, kc.exportExcludedMonths >= 3, '3개월 이상이면 강조');
  } else {
    assert.equal(kc.exportStreakWarn, false);
    assert.deepEqual(kc.exportAppliedWeights, { lead: 0.6, exports: 0.4 });
  }
  assert.ok(kc.parts.exports3m > 0, '수출금액 3개월 평균(원지수)');
  assert.ok(kc.parts.leading != null && kc.parts.leadingMom3 != null, '내수(선행지수)와 3개월 변화');
  assert.equal((cycleData.kr.rows || []).some((r) => r.exportExcludedMonths > 0), true, '행에도 남는다');
});

test('27-③ 화면 — "3개월 이상 연속 제외" 강조 + 적용 가중치 동적 + 외수/내수 병기', () => {
  assert.ok(app.includes('3개월 이상 연속 제외'), '연속 제외 강조');
  assert.ok(app.includes('function cyExportWeights(c)'), '동적 가중치 함수');
  assert.ok(app.includes("'적용 가중치 — 선행 ' + lead + '% / 수출 ' + exp + '%'"), '실제 가중치 문구');
  assert.ok(app.includes('function cyKrSplitParts(c)'), '외수/내수 병기');
  assert.ok(app.includes('외수 · 수출(원지수)') && app.includes('내수 · 경기선행지수'), '두 칸 병기');
  assert.ok(css.includes('.cy-split-parts'), '병기 스타일');
});

/* ================= ④ 문구 정정 ================= */

test("27-④ 히어로 문구 — '4개 축 0~3점 루브릭' 오표기를 '10개 지표 0~3점 가중합'으로 정정", () => {
  assert.equal(app.includes('4개 축을 0~3점 루브릭으로 채점'), false, '옛 문구 삭제');
  assert.ok(app.includes('10개 지표를 0~3점으로 채점해 가중합한 국면 적합도'), '새 문구');
  assert.ok(app.includes('엑셀 Scoring_Model 의 10지표 0~3점 가중합'), '출처 설명');
});

test('27-④ 대표 국면 / 계절 혼합 비중 / ETF 기본배분 혼합비를 구분 표기(계산식 불변)', () => {
  assert.ok(app.includes('function sectionRegimeMix()'), '구분 카드');
  for (const t of ['대표 국면', '계절 혼합 비중', 'ETF 기본배분 혼합비']) assert.ok(app.includes(t), t);
  assert.ok(app.includes('sectionAxes() + sectionRegimeMix()'), '오늘 탭에 붙는다');
  assert.ok(css.includes('.regime-mix'), '구분표 스타일');
  /* 값은 여전히 legacy 10지표 가중합에서 나온다 — 계산식 불변 확인. */
  const m = run('us', AUTO_27R);
  const table = legacyRegimeTable('us', overlay(macroUS, AUTO_27R).indicators);
  for (const k of ['winter', 'spring', 'summer', 'autumn']) {
    assert.equal(Math.round(m.regime.fitness[k] * 100) / 100, Math.round(table.fitness.current[k] * 100) / 100, `${k} 적합도 출처`);
  }
  const shareSum = Object.values(m.regime.sharePct).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(shareSum - 100) < 0.5, `혼합 비중 합 100 (${shareSum})`);
  /* 이번 라운드가 바꾼 것은 표기뿐 — 여름 혼합 비중은 61.3% → 54.1%(위 적합도 변화의 결과). */
  assert.equal(Math.round(m.regime.sharePct.summer * 10) / 10, 54.1);
});

/* ================= ⑤ 포화값·NFCI 역할 분리 ================= */

test('27-⑤ 2번 탭 계절 비중은 2축 상대 가중치 — 포화값·NFCI 미반영을 숫자와 함께 적는다', () => {
  /* clip 상한(28라운드 ±1.0)에 두 축이 모두 붙은 경우의 최대값 = 여름 68.4%.
     (27라운드 당시 상한은 ±0.6 이라 한국 G 2.653·I 0.953 이 둘 다 상한이었고, 지금은 물가 0.953 < 1.0 이라 67.5% 다.) */
  const w = seasonWeights({ g: 3, i: 3 });
  assert.equal(w.summer, 68.4, '두 축이 상한이면 여름 68.4%');
  /* 상한에 붙지 않으면 더 움직인다고 비율이 고정되지 않는다(포화 아님). */
  const loose = seasonWeights({ g: 0.2, i: 0.2 });
  assert.notEqual(loose.summer, 68.4);
  assert.ok(app.includes('포화값'), '포화값 표기');
  assert.ok(app.includes('2축 상대 가중치'), '2축 상대 가중치 표기');
  assert.ok(app.includes('NFCI·금리·신용이 들어 있지 않습니다'), 'NFCI 미반영 표기');
  assert.ok(app.includes("상한(±' + clipTxt + ')"), 'clip 상한 설명(28라운드 ±1.0)');
});

test('27-⑤ 1번 탭(HY OAS)과 2번 탭(NFCI) 역할 분리 — NFCI 권한 0 유지', () => {
  assert.ok(app.includes('이 탭의 <b>신용 축은 HY OAS</b>'), '1번 탭 신용 = HY OAS');
  assert.ok(app.includes('<b>NFCI 는 경보 전용(권한 0)</b>'), '2번 탭 NFCI = 경보');
  assert.ok(app.includes('신용은 1번 탭의 HY OAS 가 맡고, 이 탭 NFCI 는 경보(권한 0)입니다'), '2번 탭 안내');
  /* 권한 0 — NFCI 가 비중·판정에 쓰이지 않는다는 규칙은 그대로다. */
  assert.match(read('engine/cycle.js'), /경보용[\s\S]*국면 판정·목표비중·주문에 쓰지 않는다/);
  assert.equal('nfciGate' in CYCLE_PARAMS, false);
});

/* ================= ⑥ CFNAI 중복·빈티지·3지표 ================= */

test('27-⑥ CFNAI 중복 가중 · ALFRED 빈티지 미재현 · 22년 백테스트 3지표 대체 규칙을 화면·문서에 적는다', () => {
  assert.ok(app.includes('CFNAI 중복 가중'), '화면: CFNAI 중복');
  assert.ok(app.includes('85개 지표'), '화면: 85개 지표');
  assert.ok(app.includes('중복 가중'), '화면: 중복 가중');
  assert.ok(app.includes('ALFRED 실시간 빈티지도 재현하지 않아'), '화면: 빈티지');
  assert.ok(app.includes('<b>INDPRO · UNRATE · HY OAS</b> 3지표'), '화면: 3지표 대체');
  assert.ok(app.includes('현행 엔진의 검증 성과로 홍보하지 않습니다'), '화면: 과장 금지');

  for (const p of ['README.md', 'docs/cycle-model.md']) {
    const t = read(p);
    assert.ok(t.includes('INDPRO'), `${p}: 3지표`);
    assert.ok(/UNRATE/.test(t), `${p}: UNRATE`);
    assert.ok(/HY OAS/.test(t), `${p}: HY OAS`);
  }
  const readme = read('README.md');
  assert.match(readme, /CFNAI[\s\S]{0,120}(중복|85개)/, 'README: CFNAI 중복');
  assert.match(readme, /ALFRED/, 'README: 빈티지');
});

/* ================= 배포 ================= */

test('27-배포 — 캐시 v31 · 27R 이력이 sw.js 에 남는다', () => {
  assert.match(sw, /const CACHE = 'macro-cycle-v\d+';/);
  assert.ok(sw.includes('27R'), 'sw.js 27R 이력');
  assert.ok(sw.includes('전월 말'), 'sw.js 캐시 사유');
});
