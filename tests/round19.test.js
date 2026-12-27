/**
 * 19라운드 4자 만장일치 합의안 A — P0/P1 핫픽스 3건 + 회귀 테스트.
 *
 *  P0-1 한국 ISA 탭에 미국 문구(자동 7 + 수동 3 · FRED · ISM 3종) 하드코딩 제거
 *  P0-2 5문항 3번 VOO/QQQ 하드코딩 제거 — 계좌 시장별 문구
 *  P1-1 한국 지표 수정 모달 빈 괄호 () 제거(macroKR 단위 채움 + 렌더 가드)
 *  P1-2 KRW 정수 주 계산 vs '소수점 매수 가정' 문구 불일치 수정
 *
 * 완료 조건(합의안 A): 수정 전후 같은 입력에서 국면·축 점수·목표 비중·주문 수량이
 * 완전히 같아야 한다 → 수정 전 코드로 만든 기준값(tests/fixtures/round19-baseline.json)과
 * 현재 엔진 결과를 그대로 대조한다. 계산·판정 로직은 바꾸지 않았음을 이 테스트가 지킨다.
 *
 * 화면 렌더는 tools/check_round19.py 가 실제 브라우저(한국 ISA 탭)로 본다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runModel } from '../engine/index.js';
import { planContribution } from '../engine/portfolio.js';
import { evaluateStopList } from '../engine/gates.js';
import { STOP_LIST, stopListFor } from '../engine/model.js';
import { baseInput, excelInput, accounts, live } from './helpers.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const app = read('app/app.js');
const bundle = read('app/engine.bundle.js');
const fixturesJs = read('app/fixtures.js');
const baseline = JSON.parse(read('tests/fixtures/round19-baseline.json'));

const round = (v, d = 6) => (v == null || Number.isNaN(v) ? v : Math.round(v * 10 ** d) / 10 ** d);

function snapshot(m) {
  return {
    regimeKey: m.regime.key,
    regimeLabel: m.regime.label,
    stage: m.decision.stage,
    buyLocked: m.decision.buyLocked,
    axes: m.macro.axisTable.map((a) => [a.axis, a.available, round(a.score, 4)]),
    gatesTotals: Object.fromEntries(Object.entries(m.gates.totals).map(([k, v]) => [k, typeof v === 'number' ? round(v, 4) : v])),
    gatesRows: m.gates.rows.map((r) => [r.etf, round(r.currentPct, 4), round(r.execPct, 4), round(r.finalPct, 4)]),
    orders: m.orders.orders.map((o) => [o.etf, o.qty, round(o.estimated, 4)]),
    riskPass: m.risk.pass,
    actionLine: m.actionLine,
  };
}

/* ---------------- 회귀: 실전 판정·비중·주문이 하나도 달라지지 않았다 ---------------- */

test('19-회귀: 3계좌 × 시나리오에서 국면·축 점수·목표 비중·주문 수량이 핫픽스 전과 완전히 같다', () => {
  /* 기준값은 19라운드 당시 픽스처(엑셀 2026-11 스냅숏)로 만든 것이다.
   * 26R에서 live 픽스처가 11월 발표분으로 움직였으므로, 회귀 대조는 동결 스냅숏으로 돌린다 —
   * 판정·비중·주문 계산 로직이 그대로인지는 이 방식으로 계속 지킨다. */
  const scenarios = {
    base: () => excelInput,
    'stop-list-no': (id) => (x) =>
      excelInput(id, { stopListAnswers: Object.fromEntries(['q1', 'q2', 'q3', 'q4', 'q5'].map((q) => [q, { value: 'no' }])) }),
  };
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    for (const key of Object.keys(baseline.scenarios[id])) {
      const input =
        key === 'credit-spread' ? excelInput(id, { creditSpread: 1.2 }) : key === 'stop-list-no' ? scenarios['stop-list-no'](id)(id) : excelInput(id);
      const now = snapshot(runModel(input));
      const before = baseline.scenarios[id][key];
      assert.deepEqual(now, before, `${id} / ${key}`);
    }
  }
});

test('19-회귀: 적립금 배분(소수점·정수주) 계산이 핫픽스 전과 같다', () => {
  for (const [id, lot] of [
    ['us-direct', 0],
    ['kospi-isa', 1],
  ]) {
    const account = accounts.accounts.find((a) => a.id === id);
    const rows = account.etfs.map((e) => ({
      etf: e.key,
      name: e.name,
      role: e.role,
      price: 100,
      currentValue: 1000,
      targetPct: 100 / account.etfs.length,
    }));
    const plan = planContribution({ rows, amount: id === 'us-direct' ? 1000 : 1_000_000, lotSize: lot });
    const now = {
      lotSize: lot,
      invested: round(plan.invested, 4),
      remainingCash: round(plan.remainingCash, 4),
      buys: plan.buys.map((b) => [b.etf, round(b.qty, 6), round(b.amount, 4)]),
    };
    assert.deepEqual(now, baseline.contributions[id], id);
  }
});

test('19-회귀: 픽스처 한국 지표에 단위를 채워도 판정은 그대로다(단위는 표시 전용)', () => {
  // macroKR 은 10개 모두 unit 문자열을 갖는다(빈 문자열 없음)
  const { macroKR } = live;
  assert.equal(macroKR.indicators.length, 10);
  for (const ind of macroKR.indicators) {
    assert.equal(typeof ind.unit, 'string', `${ind.id} unit`);
    assert.ok(ind.unit.trim().length > 0, `${ind.id} 빈 단위`);
  }
  assert.equal(macroKR.indicators.find((i) => i.id === 'kr-8').unit, '천명');
  // 단위가 판정 계산에 쓰이지 않는다 — 값만 같으면 결과도 같다
  assert.ok(!/indicators\[[^\]]*\]\.unit|ind\.unit/.test(read('engine/scoring.js')), 'scoring 이 unit 을 읽지 않는다');
});

/* ---------------- P0-2: 5문항 3번은 계좌 시장별 ---------------- */

test('19-P0-2: 5문항 3번 — 한국은 VOO/QQQ 대신 국내 대표지수 ETF 중복 점검 문구', () => {
  assert.equal(STOP_LIST.length, 5, '문항 수는 그대로 5개');
  const us = stopListFor('us');
  const kr = stopListFor('kr');
  assert.deepEqual(
    us.map((q) => q.id),
    ['q1', 'q2', 'q3', 'q4', 'q5'],
  );
  assert.deepEqual(
    kr.map((q) => q.id),
    ['q1', 'q2', 'q3', 'q4', 'q5'],
  );
  assert.match(us[2].text, /VOO\/QQQ/, '미국 문항은 원문 유지');
  assert.ok(!/VOO|QQQ/.test(kr[2].text), `한국 문항에 미국 티커: ${kr[2].text}`);
  assert.ok(!/VOO|QQQ/.test(kr[2].action), `한국 문항 action: ${kr[2].action}`);
  assert.match(kr[2].text, /KODEX 200/, '한국 대표지수 ETF 예시');
  assert.match(kr[2].text, /반도체/);
  // 3번 외 문항은 두 시장이 같다(오탈자 방지)
  for (const i of [0, 1, 3, 4]) {
    assert.equal(us[i].text, kr[i].text);
    assert.equal(us[i].action, kr[i].action);
  }
  // 모르는 시장은 미국으로 본다(기존 호출부 호환)
  assert.equal(stopListFor(undefined)[2].text, us[2].text);
  assert.equal(stopListFor('krx')[2].text, us[2].text);
});

test('19-P0-2: 한국 계좌 판정의 5문항에도 미국 티커가 없다', () => {
  const kr = runModel(baseInput('kospi-isa'));
  assert.equal(kr.stopList.items.length, 5);
  assert.ok(!JSON.stringify(kr.stopList.items).match(/VOO|QQQ/), '한국 계좌 stopList 에 VOO/QQQ');
  const us = runModel(baseInput('us-direct'));
  assert.match(us.stopList.items[2].text, /VOO\/QQQ/);
  // 답이 같으면 잠금 판정도 시장과 무관하게 같다
  const ans = { q3: { value: 'yes' } };
  assert.equal(evaluateStopList(ans, 'kr').buyLocked, evaluateStopList(ans, 'us').buyLocked);
  assert.equal(evaluateStopList(ans, 'kr').yesCount, 1);
});

test('19-P0-2: 화면·번들이 계좌 시장별 5문항을 쓴다', () => {
  assert.ok(app.includes('MCE.model.stopListFor(model.macro.market)'), '점검 모달이 시장별 목록을 쓴다');
  assert.ok(app.includes('model.stopList.items.forEach'), '저장도 판정에 쓰인 목록 기준');
  assert.ok(!app.includes('MCE.model.STOP_LIST'), '시장 구분 없는 목록을 직접 쓰지 않는다');
  assert.ok(bundle.includes('stopListFor'), '번들에 stopListFor 가 실린다');
  assert.ok(bundle.includes('KODEX 200 같은 국내 대표지수 ETF'), '번들에 한국 문구가 실린다');
});

/* ---------------- P0-1: 자동/수동 개수 하드코딩 제거 ---------------- */

test('19-P0-1: hero 요약줄은 계좌 지표에서 센 자동/수동 개수를 쓴다', () => {
  assert.ok(!app.includes("' · 자동 7 + 수동 3'"), '하드코딩이 남아 있다');
  assert.ok(app.includes('m.macro.indicators.filter(function (i) { return i.auto; }).length'), 'autoCount 계산');
  assert.ok(app.includes("' · 자동 ' + autoCount + ' + 수동 ' + manualCount"), 'autoCount/manualCount 출력');
});

test('19-P0-1: 자동 수집 안내(각주·모달·지표 툴팁·다음 발표)가 미국 계좌에서만 나온다', () => {
  // ① 지표 각주
  assert.ok(app.includes("m.macro.market === 'us'\n        ? '<p class=\"hint\">자동 '"), '각주가 미국 분기 안');
  assert.ok(!app.includes("'<p class=\"hint\">자동 7 — FRED"), '각주에 고정 숫자');
  // ② 지표 수정 모달
  assert.ok(app.includes("market === 'us'\n        ? '<p class=\"sub\">자동 '"), '모달 안내가 미국 분기 안');
  /* 41라운드 — 한국도 9개가 자동 수집된다. 모달 안내는 '몇 개만 직접, 나머지는 자동'으로 바뀌었다. */
  assert.ok(app.includes("한국 ' + model.macro.indicators.length + '지표 중 ' + manualCount + '개(수출 증감률 kr-4)만"), '한국 모달 안내');
  // ③ 지표 툴팁(데이터 신선도) — 계좌 시장별
  assert.ok(app.includes('function dataTip()'), 'dataTip 함수');
  assert.ok(app.includes("? '지표 10개의 관측일을 오늘과 비교해 경과일만 봅니다"), '한국 툴팁 분기');
  assert.ok(!app.includes('tip(TIPS.data)'), '툴팁이 시장 분기를 건너뛰지 않는다');
  // ④ 다음 발표 안내
  assert.ok(app.includes("m.macro.market === 'kr'\n            ? ' 발표분은 아직 반영 전입니다 — 한국 9개 지표는 다음 자동 수집"), '다음 발표 안내 분기');
  // ⑤ 자동 블록이 하나도 안 붙는 계좌는 원래 스냅숏 문구를 유지
  assert.ok(app.includes('if (autoCount === 0) return base;'), '한국 계좌 스냅숏 문구 덮어쓰기 금지');
});

/* ---------------- P1-1: 빈 괄호 () ---------------- */

test('19-P1-1: 지표 수정 모달은 단위가 없으면 괄호 자체를 그리지 않는다', () => {
  assert.ok(!app.includes("String(ind.unit || '')"), '빈 단위를 괄호로 감싸는 코드가 남아 있다');
  assert.ok(app.includes("var unit = ind.unit ? ' <span class=\"dim\">(' + esc(String(ind.unit)) + ')</span>' : '';"), '단위 가드');
  assert.ok(app.includes("esc(ind.label) + badge + unit + '</label>'"), '가드한 unit 을 라벨에 붙인다');
});

test('19-P1-1: app/fixtures.js(macroKR) 10개 지표에 단위가 실려 있다', () => {
  const json = fixturesJs.slice(fixturesJs.indexOf('window.MCF = ') + 'window.MCF = '.length).trim().replace(/;$/, '');
  const mcf = JSON.parse(json);
  assert.equal(mcf.macroKR.indicators.length, 10);
  for (const ind of mcf.macroKR.indicators) {
    assert.ok(ind.unit && String(ind.unit).trim(), `${ind.id} 단위 없음`);
  }
  const units = Object.fromEntries(mcf.macroKR.indicators.map((i) => [i.id, i.unit]));
  assert.deepEqual(units, {
    'kr-1': '지수',
    'kr-2': '지수',
    'kr-3': '지수',
    'kr-4': '%',
    'kr-5': '%',
    'kr-6': '%',
    'kr-7': '%',
    'kr-8': '천명',
    'kr-9': '%',
    'kr-10': '%',
  });
});

/* ---------------- P1-2: 정수 주 vs 소수점 ---------------- */

test('19-P1-2: 배분 예시 문구가 lotSize(정수 주/소수점)에 맞춰 갈린다', () => {
  assert.ok(app.includes('var lot = account.currency === \'USD\' ? 0 : 1;'), 'lot 판정은 그대로');
  /* 45R K-④: 배분 계산기가 '1분 매수 주문표'로 올라가며 문구에 수수료·세금 제외 안내를 덧붙였다(분기 자체는 그대로). */
  assert.ok(app.includes("'수량은 1주 단위 정수 매수 기준이라 잔여 현금이 남을 수 있고, 수수료·세금·환율은 빼고 계산했으니 실제 주문 수량·금액과 다를 수 있습니다.'"), 'KRW 정수 주 문구');
  assert.ok(app.includes("'수량은 소수점 매수 가정이라 실제 주문 수량과 다를 수 있고, 수수료·세금은 빼고 계산했습니다.'"), 'USD 소수점 문구');
  assert.ok(!app.includes("'. 수량은 소수점 매수 가정이라"), '계좌 구분 없는 공통 문구가 남아 있다');
});
