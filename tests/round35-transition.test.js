/**
 * 35라운드 P0 — 1번 탭 정적 코어 개편 사전 등록·동일 조건 전환 검증 가드
 *
 * 고정하는 것
 *  ① 사전 등록 문서·고정값(허용 낙폭 30%·주 규칙 ±5%p·비용 10/25/50bp·P1~P8·α 33R 고정·용어 정의)
 *  ② 전환 검증 산출물(data/r35-transition.json)의 패리티(33R 재현·자체 시뮬레이터) 통과
 *  ③ 후보 비중 사전 고정(S0·SR 2개뿐, 합계 100%, SR 위험자산 = α×S0, α 재선택 없음)
 *  ④ 동일 조건 구조(계좌 3종·전략 S0/SR/L0·비용 3수준·거치식/적립식·131개월/132개월·롤링 창 수)
 *  ⑤ 승격 판정 P1~P8 이 저장 수치와 일관되며 결론이 그로부터 유도됨(수익률 최대화 선택 아님)
 *  ⑥ 1번 탭 실전 코드(legacy-excel)가 이번 라운드 산출물을 참조·변경하지 않음
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const BT = JSON.parse(read('data/backtest.json'));
const O = JSON.parse(read('data/r35-transition.json'));
const PREREG = read('docs/r35-preregistration.md');
const APP = read('app/app.js');
const EPS = 1e-9;

test('35-① 사전 등록 문서·고정값', () => {
  for (const kw of ['132개월', '131개월', '환율효과', '최악 3년', '세후 22%', '양방향', '하방 포착률 33.8%', '하방 포착(downside capture) 94.1%', '허용 낙폭', '±5%p', 'S1', 'S2', '전환비용', '비열등성', '10bp / 25bp / 50bp', '소급 적용하지 않는다', '미국 대형주 강세', '원화 약세', '블록 부트스트랩', 'DSR']) {
    assert.ok(PREREG.includes(kw), `사전 등록 문서에 '${kw}' 누락`);
  }
  const p = O.preregistration;
  assert.equal(p.doc, 'docs/r35-preregistration.md');
  assert.equal(p.commit, 'ee7b1eb');
  assert.equal(p.mainBandPp, 5);
  assert.equal(p.allowedMddPct, 30);
  assert.equal(p.promotionMarginPp, 0.25);
  assert.equal(p.tailMarginPp, 1.0);
  assert.equal(p.turnoverCapPct, 50);
  assert.deepEqual(p.alpha, { 'us-direct': 0.69, 'us-isa': 0.72 });
  assert.deepEqual(O.conditions.costsBps, [10, 25, 50]);
});

test('35-② 패리티 — 33R 재현·자체 분기 시뮬레이터', () => {
  assert.equal(O.parity.reproduce33R.pass, true);
  assert.equal(O.parity.reproduce33R.checks.length, 3);
  for (const c of O.parity.reproduce33R.checks) {
    assert.equal(c.ok, true, `${c.strategy} 33R 재현 불일치`);
    assert.deepEqual(c.ours, {
      cagr: c.r33.cagr,
      xirr: c.r33.irr,
      mdd: c.r33.mdd,
      calmar: c.r33.calmar,
      turnover: c.r33.turnover,
      value: c.r33.value,
      afterTax: c.r33.afterTax,
      worst3y: c.r33.worst3y,
    });
  }
  assert.equal(O.parity.customSimulator.pass, true);
  assert.equal(O.parity.customSimulator.checks.length, 2);
  for (const c of O.parity.customSimulator.checks) assert.equal(c.ok, true);
});

test('35-③ 후보 비중 사전 고정(S0·SR만, α 재선택 없음)', () => {
  const reg = ['winter', 'spring', 'summer', 'autumn'];
  for (const id of ['us-direct', 'us-isa']) {
    const A = BT.accounts[id];
    const c = O.candidates[id];
    assert.deepEqual(Object.keys(c).filter((k) => k === 'S0' || k === 'SR').sort(), ['S0', 'SR']);
    const s0sum = Object.values(c.S0).reduce((s, v) => s + v, 0);
    assert.ok(Math.abs(s0sum - 100) < 0.01, `${id} S0 합계 ${s0sum}`);
    const srSum = Object.values(c.SR).reduce((s, v) => s + v, 0);
    assert.ok(Math.abs(srSum - 100) < 0.05, `${id} SR 합계 ${srSum}`);
    /* S0 = 4계절 단순평균 */
    for (const k of A.keys) {
      const avg = reg.reduce((s, season) => s + (A.targetsBySeason[season][k] || 0), 0) / 4;
      assert.ok(Math.abs(avg - c.S0[k]) < 0.01, `${id} S0 ${k} ≠ 4계절 평균`);
    }
    /* SR 위험자산 = α × S0 위험자산 */
    const risky = A.keys.filter((k) => A.roles[k] === 'CORE' || A.roles[k] === 'CYCLE');
    const rS0 = risky.reduce((s, k) => s + c.S0[k], 0);
    const rSR = risky.reduce((s, k) => s + c.SR[k], 0);
    assert.ok(Math.abs(rSR - c.alpha * rS0) < 0.01, `${id} SR 위험자산 ${rSR} ≠ α×${rS0}`);
    assert.equal(c.alpha, O.preregistration.alpha[id]);
  }
  assert.equal(O.candidates['kospi-isa'].SR, undefined, 'kospi-isa 에 SR 이 정의되면 안 된다(학습 구간 없음)');
  assert.equal(O.results['kospi-isa'].strategies.includes('SR'), false);
  /* 승격 후보는 S0·SR 두 개뿐이고 타이밍·오버레이 변형이 섞이지 않았다 */
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    for (const s of O.results[id].strategies) assert.ok(['S0', 'SR', 'L0'].includes(s), `예상 밖 전략 ${s}`);
  }
});

test('35-④ 동일 조건 구조 — 비용 3수준·현금흐름 2종·131/132개월·롤링 창', () => {
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const r = O.results[id];
    for (const c of [10, 25, 50]) {
      assert.ok(r.costStress[String(c)], `${id} DCA 비용 ${c}bp 누락`);
      assert.ok(r.lump[c], `${id} 거치식 비용 ${c}bp 누락`);
      for (const s of r.strategies) {
        for (const key of ['cagr', 'xirr', 'mdd', 'calmar', 'turnover', 'worst3y', 'value', 'afterTax']) {
          assert.equal(typeof r.costStress[String(c)][s][key], 'number', `${id}/${s}/${c}bp ${key}`);
          assert.equal(typeof r.lump[c][s][key], 'number', `${id}/${s}/lump${c}bp ${key}`);
        }
        assert.equal(r.costStress[String(c)][s].costBps, c);
      }
    }
    for (const s of r.strategies) {
      for (const key of ['cagr', 'xirr', 'mdd', 'calmar', 'turnover', 'worst3y', 'worst5y', 'value', 'afterTax', 'sharpe']) {
        assert.equal(typeof r.main[s][key], 'number', `${id}/${s} main.${key}`);
      }
      assert.equal(r.main[s].rule, 'band5');
      assert.equal(r.main[s].mode, 'dca');
      assert.equal(r.main[s].costBps, 10);
    }
    const expectObs = id === 'kospi-isa' ? 111 : 132;
    assert.equal(r.main.L0.observations, expectObs);
    assert.equal(r.main.L0.returnIntervals, expectObs - 1);
    assert.equal(r.rolling.w36.count, expectObs - 36);
    assert.equal(r.rolling.w60.count, expectObs - 60);
    assert.equal(r.rolling.w36.windowsPct.L0.length, expectObs - 36);
    assert.equal(r.rolling.w60.windowsPct.L0.length, expectObs - 60);
  }
  /* 미국 직투 판정 계좌: 다중 시작연도 7개(2016~2022), 전부 보고 */
  const ms = O.results['us-direct'].multiStart;
  assert.deepEqual(ms.L0.map((x) => x.startYear), [2016, 2017, 2018, 2019, 2020, 2021, 2022]);
  assert.equal(ms.S0.length, 7);
  assert.equal(ms.SR.length, 7);
  /* 국면별 4종 정의 존재 */
  for (const k of ['rate_up', 'rate_down', 'inflation_high', 'inflation_low', 'crash', 'sideways']) {
    assert.ok(O.results['us-direct'].regimes[k].months > 0, `국면 ${k} 월 수 0`);
  }
  /* 블록 부트스트랩 사전 등록값 */
  for (const s of ['S0', 'SR']) {
    const b = O.results['us-direct'].bootstrap[s];
    assert.equal(b.blockMonths, 12);
    assert.equal(b.reps, 2000);
    assert.equal(b.seed, 3501);
    assert.equal(b.ci95.length, 2);
    assert.ok(b.ci95[0] <= b.medianPp && b.medianPp <= b.ci95[1]);
  }
  /* 전환비용: 미국 직투만 22% 세금 반영, ISA 는 0 */
  const swD = O.results['us-direct'].switchingCost.S0;
  assert.ok(swD.sellPct > 0 && Math.abs(swD.sellPct - swD.buyPct) < 0.02);
  assert.ok(swD.taxPctByGainAssumption['30%'] > 0);
  assert.equal(O.results['us-isa'].switchingCost.S0.taxPctByGainAssumption['30%'], 0);
  assert.ok(swD.totalOneTimePct['50bp_gain30'] > swD.totalOneTimePct['10bp_gain30']);
});

test('35-⑤ 승격 판정 P1~P8 일관성', () => {
  const v = O.verdict;
  const direct = O.results['us-direct'];
  const isa = O.results['us-isa'];
  const median = (xs) => {
    const a = [...xs].sort((x, y) => x - y);
    const n = a.length;
    return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
  };
  for (const s of ['S0', 'SR']) {
    const cand = direct.main[s];
    const l0 = direct.main.L0;
    const checks = v.candidates[s].checks;
    assert.deepEqual(checks.map((c) => c.id), ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8']);
    const byId = Object.fromEntries(checks.map((c) => [c.id, c]));
    assert.equal(byId.P1.pass, cand.cagr >= l0.cagr - 0.25 - EPS && cand.xirr >= l0.xirr - 0.25 - EPS);
    assert.equal(byId.P2.pass, Math.abs(cand.mdd) <= 30 + EPS);
    assert.equal(byId.P3.pass, cand.calmar >= l0.calmar - EPS);
    assert.equal(byId.P4.pass, cand.turnover <= 50 + EPS);
    const c25 = direct.costStress['25'][s];
    const l25 = direct.costStress['25'].L0;
    const c50 = direct.costStress['50'][s];
    const l50 = direct.costStress['50'].L0;
    assert.equal(byId.P5.pass, c25.cagr >= l25.cagr - EPS && c25.xirr >= l25.xirr - EPS && c50.cagr >= l50.cagr - EPS && c50.xirr >= l50.xirr - EPS);
    assert.equal(byId.P6.pass, cand.worst3y >= l0.worst3y - 1.0 - EPS);
    const diffs = direct.multiStart[s].map((x, i) => x.cagr - direct.multiStart.L0[i].cagr);
    const medC = median(direct.multiStart[s].map((x) => x.cagr));
    const medL = median(direct.multiStart.L0.map((x) => x.cagr));
    assert.equal(byId.P7.pass, medC >= medL - 0.25 - EPS && Math.min(...diffs) >= -1.0 - EPS);
    assert.equal(byId.P8.pass, isa.main[s].cagr >= isa.main.L0.cagr - 0.25 - EPS && Math.abs(isa.main[s].mdd) <= 30 + EPS);
    const failed = checks.filter((c) => !c.pass).map((c) => c.id);
    assert.deepEqual(v.candidates[s].failed, failed);
    assert.equal(v.candidates[s].status, failed.length === 0 ? '승격 후보 충족' : '불합격');
  }
  const passed = ['S0', 'SR'].filter((s) => v.candidates[s].status === '승격 후보 충족');
  assert.deepEqual(v.passed, passed);
  if (passed.length === 0) {
    assert.equal(v.selectedCandidate, null);
    assert.equal(v.conclusion, '승격 후보 없음 — 현행 L0 유지');
  } else {
    assert.ok(passed.includes(v.selectedCandidate));
  }
  /* 이번 라운드 결론: 둘 다 하드 기준 미달 → 승격 후보 없음(수익률 최대화로 후보를 고르지 않는다) */
  assert.deepEqual(v.candidates.S0.failed, ['P3']);
  assert.deepEqual(v.candidates.SR.failed, ['P8']);
  assert.equal(v.selectedCandidate, null);
});

test('35-⑥ 실전 코드·비중 불변 — 앱은 35R 산출물을 참조하지 않는다', () => {
  assert.equal(APP.includes('r35'), false);
  assert.equal(APP.includes('r35-transition'), false);
  /* 1번 탭 현행 legacy-excel 경로 표식은 그대로 */
  assert.ok(APP.includes('legacy-excel') || read('engine/model.js').includes('legacy-excel'));
  /* 산출물은 읽기 전용 계산 결과이며 타이밍·오버레이 후보가 없다 */
  assert.equal(O.round, '35R P0 동일 조건 전환 검증');
  assert.equal(JSON.stringify(O.results).includes('"O1"'), false);
  assert.equal(O.verdict.noRetroactive.includes('소급'), true);
});
