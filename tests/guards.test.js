/**
 * 6) 6라운드 합의 '코드 가드' 체크리스트
 *    스펙 항목 하나당 테스트 하나씩 — 어느 가드가 실제로 도는지 증거를 남긴다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { valuationGate, earningsGate, dataQuality, signalGates, momentumTable, evaluateStopList } from '../engine/gates.js';
import { axisScores } from '../engine/scoring.js';
import { decideStage, executionTargets } from '../engine/state-machine.js';
import { riskGates, normalizeTo100 } from '../engine/portfolio.js';
import { macroUS, macroUS2612, momentum, fundamental, accountOf, golden, near, AS_OF, baseInput } from './helpers.mjs';
import { runModel } from '../engine/index.js';

test('가드① 음수·0 P/E 차단 — 적자 ETF 가 "저평가 +1" 이 되지 않는다', () => {
  assert.equal(valuationGate({ gateType: 'EQUITY', fwdPE: -10, medianPE5y: 20 }).value, 0);
  assert.equal(valuationGate({ gateType: 'EQUITY', fwdPE: 0, medianPE5y: 20 }).value, 0);
  assert.equal(valuationGate({ gateType: 'EQUITY', fwdPE: 20, medianPE5y: -5 }).value, 0);
});

test('가드② 경계 등호 확정 — EPS 0%·성장 0% 는 +1 이 아니다(성장>0 조건)', () => {
  const g = earningsGate({ gateType: 'EQUITY', epsRevision3m: 0, fwdEpsGrowth: 0 });
  assert.equal(g.value, 0);
  assert.equal(earningsGate({ gateType: 'EQUITY', epsRevision3m: 0, fwdEpsGrowth: 0.1 }).value, 1);
  assert.equal(earningsGate({ gateType: 'EQUITY', epsRevision3m: -2, fwdEpsGrowth: 9 }).value, -1);
});

test('가드③ point-in-time — 판정은 asOf 와 관측기준일로만 계산한다(오늘 날짜 의존 없음)', () => {
  const atNov = dataQuality('us', macroUS2612.indicators, AS_OF);
  const atJan = dataQuality('us', macroUS2612.indicators, '2027-02-28');
  assert.equal(atNov.quality, 'HIGH');
  assert.notEqual(atJan.quality, 'HIGH');
  assert.ok(atJan.counts.STALE > 0);
});

test('가드④ 결측 시 가중치 재분배 금지 — 축·게이트 양쪽에서 확인', () => {
  // 축: 성장 클러스터가 비면 다른 축으로 몰아주지 않고 축을 비운다
  const broken = macroUS.indicators.map((ind, i) => (i < 3 ? { ...ind, current: null } : ind));
  const { axes } = axisScores('us', broken, { profit: { available: false } });
  assert.equal(axes.growth.available, false);
  assert.equal(axes.employment.available, true);
  // 게이트: 막힌 증가분은 현금성 대기로만 간다
  const etfs = [
    { key: 'A', name: 'A', role: 'CYCLE' },
    { key: 'P', name: 'P', role: 'DEFENSE' },
  ];
  const out = signalGates({
    etfs,
    currentWeights: { A: 0, P: 40 },
    strategyWeights: { A: 30, P: 70 },
    fundamentals: [{ symbol: 'A', gateType: 'EQUITY', earnings: -1, valuation: 0, earningsAuto: {}, valuationAuto: {} }],
    momentum: [{ symbol: 'A', score: -1, verdict: '약세' }],
    cashParkKey: 'P',
  });
  assert.equal(out.rows.find((r) => r.etf === 'A').finalPct, 0);
  assert.ok(near(out.rows.find((r) => r.etf === 'P').finalPct, 100));
});

test('가드⑤ SGOV·KOFR 단일 15% 예외 + 환위험·상품 문구', () => {
  const rows = golden['kospi-isa'].signalGates.rows.map((r) => ({
    etf: String(r.etf).split(/\s+/)[0],
    role: r.role,
    currentPct: r.currentPct,
    execPct: r.finalPct,
  }));
  const risk = riskGates({ account: accountOf('kospi-isa'), rows, cashParkKey: '423160' });
  assert.equal(risk.pass, true);
  const check = risk.checks.find((c) => c.id === 'singleNonCore');
  assert.ok(check.note.includes('예외'));
  const isaRows = golden['us-isa'].signalGates.rows.map((r) => ({
    etf: String(r.etf).split(/\s+/)[0],
    role: r.role,
    currentPct: r.currentPct,
    execPct: r.finalPct,
  }));
  const isaRisk = riskGates({ account: accountOf('us-isa'), rows: isaRows, cashParkKey: '0048J0' });
  const isaCheck = isaRisk.checks.find((c) => c.id === 'singleNonCore');
  if (isaRisk.parkPct > 15) assert.ok(isaCheck.note.includes('환노출') || isaCheck.note.includes('환율'));
});

test('가드⑥ 합계 100%·최소단위 반올림 검증', () => {
  const out = normalizeTo100({ a: 10.111111, b: 20.222222, c: 69.666667 });
  assert.ok(near(out.total, 100, 1e-9));
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const model = runModel(baseInput(id));
    assert.ok(near(model.gates.totals.final, 100, 1e-6));
    assert.equal(model.checks.find((c) => c.id === 'execTotal').pass, true);
  }
});

test('가드⑦ 매수 Hard Lock — Stop List 에 걸리면 증가 주문이 사라진다', () => {
  const input = baseInput('us-direct');
  input.stopListAnswers = { q3: { checked: true, reason: 'VOO 중복노출 확인 전' } };
  const out = runModel(input);
  assert.equal(out.decision.buyLocked, true);
  for (const row of out.gates.rows) {
    assert.ok(row.execPct <= row.currentPct + 1e-9, `${row.etf} 증가 금지`);
  }
  assert.ok(out.decision.flags.some((f) => f.code === 'STOPLIST_LOCK'));
});

test('가드⑦-2 매도 대피 플레이북 — 매도는 허용, 매수는 잠금, 하루 한도 표시', () => {
  const d = decideStage({
    now: { regime: { key: 'winter', label: '겨울(침체)' }, second: { key: 'autumn' }, gapPoints: 30, legacyTransition: '현재 국면 우세' },
    prior: { stage: 'HOLD', regime: '여름(확장)', second: '가을(둔화)' },
    dataQuality: { quality: 'HIGH', locked: false },
    agreement: { ok: false, count: 2, availableAxes: 3 },
    stopList: evaluateStopList({}),
    evacuation: { active: true, reason: '신용경색', expiresAt: '2026-12-31', dailyFraction: 0.2 },
  });
  assert.equal(d.buyLocked, true);
  assert.equal(d.sellAllowed, true);
  assert.ok(d.flags.find((f) => f.code === 'EVACUATION').text.includes('20%'));
});

test('가드⑧ 결측(LOW)이면 CONFIRM·IMPLEMENT·자동매매 차단', () => {
  const rows = [{ etf: 'A', currentPct: 10, finalPct: 20, role: 'CYCLE', parkKey: 'P' }];
  const d = decideStage({
    now: { regime: { key: 'summer', label: '여름(확장)' }, second: { key: 'autumn' }, gapPoints: 40, legacyTransition: '현재 국면 우세' },
    prior: { stage: 'IMPLEMENT', regime: '여름(확장)', second: '가을(둔화)' },
    dataQuality: { quality: 'LOW', locked: true },
    agreement: { ok: true, count: 3, availableAxes: 3 },
    stopList: evaluateStopList({}),
  });
  assert.equal(d.stage, 'WATCH');
  const exec = executionTargets({ stage: d.stage, rows, cashParkKey: 'P' });
  assert.equal(exec[0].execPct, 10); // 실행목표가 현재비중으로 잠긴다
});

test('가드⑨ 무주식(채권·금·현금)은 모멘텀만으로 목표가 깎이지 않는다', () => {
  const mom = momentumTable(momentum['us-direct']);
  const tlt = mom.find((m) => m.symbol === 'TLT');
  assert.equal(tlt.verdict, '약세'); // 모멘텀은 약세지만
  const out = runModel(baseInput('us-direct'));
  const row = out.gates.rows.find((r) => r.etf === 'TLT');
  assert.equal(row.gateType, 'NON-EQUITY');
  assert.ok(near(row.finalPct, row.strategyPct, 1e-9)); // 전략목표 그대로
});

test('가드⑩ 자동판정과 매매 권한 분리 — Gate 점수는 낮아도 반드시 파는 것은 아니다', () => {
  const out = runModel(baseInput('us-direct'));
  const xli = out.gates.rows.find((r) => r.etf === 'XLI');
  assert.equal(xli.verdict, 'CAUTION');
  assert.ok(xli.strategyPct < xli.currentPct); // 전략목표가 이미 낮아 감축은 허용
  assert.ok(near(xli.execPct, xli.strategyPct, 1e-9));
});

test('픽스처: 미국 ISA 는 환헤지 상품(중기·장기 국채)을 구분해 둔다', () => {
  const isa = accountOf('us-isa');
  const hedged = isa.etfs.filter((e) => e.fx === '환헤지').map((e) => e.underlying);
  assert.deepEqual(hedged.sort(), ['IEF', 'TLT']);
});
