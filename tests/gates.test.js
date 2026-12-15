/**
 * 2) 게이트 테스트 — 데이터 품질 / 모멘텀 / Fundamental / Signal Gate / Stop List
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  freshnessOf,
  dataQuality,
  momentumVerdict,
  momentumTable,
  earningsGate,
  valuationGate,
  fundamentalTable,
  gateScore,
  gateVerdict,
  gateTargetFor,
  signalGates,
  evaluateStopList,
  profitAxisInput,
} from '../engine/gates.js';
import { macroUS, macroKR, macroUSExcel, momentum, fundamental, golden, AS_OF, near } from './helpers.mjs';

const excelRow = (collection, accountId, symbol) => collection[accountId].find((r) => String(r.symbol).split(/\s+/)[0] === symbol);

test('신선도: FRESH / WATCH(1.5배 이내) / STALE / DATE INPUT', () => {
  assert.equal(freshnessOf('2026-10-31', 45, '2026-11-30').status, 'FRESH');
  assert.equal(freshnessOf('2026-09-30', 45, '2026-11-30').status, 'WATCH'); // 61일(>45, ≤67.5)
  assert.equal(freshnessOf('2026-09-25', 45, '2026-11-30').status, 'WATCH'); // 66일
  assert.equal(freshnessOf('2026-06-30', 45, '2026-11-30').status, 'STALE');
  assert.equal(freshnessOf('', 45, '2026-11-30').status, 'DATE INPUT');
});

test('데이터 품질: 2026-11-30 기준 미국 10지표는 FRESH 10 / HIGH (엑셀 10/0/0)', () => {
  const dq = dataQuality('us', macroUS.indicators, AS_OF);
  assert.equal(dq.counts.FRESH, 10);
  assert.equal(dq.counts.STALE, 0);
  assert.equal(dq.quality, 'HIGH');
  assert.equal(golden['us-direct'].dashboard.freshness, '10/0/0');
  assert.equal(golden['us-direct'].v3Control.dataQuality, 'HIGH');
});

test('데이터 품질: 날짜 누락 1개 → LOW (실행단계 WATCH 잠금 사유)', () => {
  const broken = macroUS.indicators.map((ind, i) => (i === 2 ? { ...ind, obsDate: '' } : ind));
  const dq = dataQuality('us', broken, AS_OF);
  assert.equal(dq.quality, 'LOW');
  assert.equal(dq.locked, true);
  assert.equal(dq.counts['DATE INPUT'], 1);
});

test('데이터 품질: STALE 2개 → LOW, STALE 1개 → MEDIUM', () => {
  const two = macroUS.indicators.map((ind, i) => (i < 2 ? { ...ind, obsDate: '2026-05-31' } : ind));
  assert.equal(dataQuality('us', two, AS_OF).quality, 'LOW');
  const one = macroUS.indicators.map((ind, i) => (i === 0 ? { ...ind, obsDate: '2026-05-31' } : ind));
  assert.equal(dataQuality('us', one, AS_OF).quality, 'MEDIUM');
});

test('모멘텀 판정: 24종 전부 엑셀 J열과 일치', () => {
  for (const accountId of ['us-direct', 'us-isa', 'kospi-isa']) {
    for (const row of momentum[accountId]) {
      const excel = excelRow(momentum, accountId, String(row.symbol).split(/\s+/)[0]);
      const v = momentumVerdict(excel.price, excel.ma50, excel.ma200);
      assert.equal(v.verdict, excel.verdict, `${accountId} ${row.symbol}`);
    }
  }
});

test('모멘텀 판정: 입력이 비면 "입력 필요"', () => {
  assert.equal(momentumVerdict(0, 0, 0).verdict, '입력 필요');
  assert.equal(momentumTable([{ symbol: 'X', price: null, ma50: 1, ma200: 1 }])[0].verdict, '입력 필요');
});

test('Earnings Gate: 엑셀 규칙 + 결측 중립', () => {
  assert.equal(earningsGate({ gateType: 'EQUITY', epsRevision3m: 3, fwdEpsGrowth: 5 }).value, 1);
  assert.equal(earningsGate({ gateType: 'EQUITY', epsRevision3m: -2, fwdEpsGrowth: 5 }).value, -1);
  assert.equal(earningsGate({ gateType: 'EQUITY', epsRevision3m: 1, fwdEpsGrowth: -1 }).value, -1);
  assert.equal(earningsGate({ gateType: 'EQUITY', epsRevision3m: -1, fwdEpsGrowth: 0 }).value, 0);
  const missing = earningsGate({ gateType: 'EQUITY', epsRevision3m: null, fwdEpsGrowth: null });
  assert.equal(missing.value, 0);
  assert.equal(missing.missing, true);
  assert.equal(earningsGate({ gateType: 'NON-EQUITY' }).value, 0);
});

test('Valuation Gate: 0.90/1.15 경계와 음수·0 P/E 가드', () => {
  assert.equal(valuationGate({ gateType: 'EQUITY', fwdPE: 18, medianPE5y: 20 }).value, 1); // 0.90
  assert.equal(valuationGate({ gateType: 'EQUITY', fwdPE: 23, medianPE5y: 20 }).value, -1); // 1.15
  assert.equal(valuationGate({ gateType: 'EQUITY', fwdPE: 19, medianPE5y: 20 }).value, 0);
  // 적자(음수) P/E: 나누면 -0.9 가 되어 '저평가 +1' 로 뒤집히던 버그 차단
  const negative = valuationGate({ gateType: 'EQUITY', fwdPE: -18, medianPE5y: 20 });
  assert.equal(negative.value, 0);
  assert.equal(negative.guarded, true);
  assert.equal(valuationGate({ gateType: 'EQUITY', fwdPE: 0, medianPE5y: 20 }).value, 0);
  assert.equal(valuationGate({ gateType: 'EQUITY', fwdPE: 20, medianPE5y: 0 }).value, 0);
  const missing = valuationGate({ gateType: 'EQUITY', fwdPE: 20, medianPE5y: null });
  assert.equal(missing.value, 0);
  assert.equal(missing.missing, true);
});

test('Gate Score: 50 ± 25/15/10, PASS≥70 / CAUTION<45 / BLOCK(E·M 동시 -1)', () => {
  assert.equal(gateScore(0, 0, 0), 50);
  assert.equal(gateScore(1, 1, 1), 100);
  assert.equal(gateScore(-1, -1, -1), 0);
  assert.equal(gateScore(0, 1, 0), 65);
  assert.equal(gateVerdict('CYCLE', 0, 1, 65), 'NEUTRAL');
  assert.equal(gateVerdict('CYCLE', 1, 1, 100), 'PASS');
  assert.equal(gateVerdict('CYCLE', 0, -1, 35), 'CAUTION');
  assert.equal(gateVerdict('CYCLE', -1, -1, 10), 'BLOCK');
  assert.equal(gateVerdict('CORE', -1, -1, 10), 'CORE');
});

test('Gate 목표: 감축은 막지 않고, BLOCK은 현재비중까지, CAUTION은 증가분 절반', () => {
  assert.equal(gateTargetFor({ role: 'CYCLE', currentPct: 10, strategyPct: 5, earnings: -1, momentum: -1 }).target, 5);
  assert.equal(gateTargetFor({ role: 'CYCLE', currentPct: 2, strategyPct: 8, earnings: -1, momentum: -1 }).target, 2);
  assert.equal(gateTargetFor({ role: 'CYCLE', currentPct: 2, strategyPct: 6, earnings: 0, momentum: -1 }).target, 4);
  assert.equal(gateTargetFor({ role: 'CORE', currentPct: 55, strategyPct: 60, earnings: -1, momentum: -1 }).target, 60);
});

test('Signal Gate 표: 미국 직투 J·K열이 엑셀과 같다(막힌 비중은 SGOV로)', () => {
  const account = { id: 'us-direct', etfs: golden['us-direct'].signalGates.rows.map((r) => ({ key: r.etf, name: r.etf, role: r.role })) };
  const funds = fundamentalTable(fundamental['us-direct']);
  const mom = momentumTable(momentum['us-direct']);
  const currentWeights = Object.fromEntries(golden['us-direct'].signalGates.rows.map((r) => [r.etf, r.currentPct]));
  const strategyWeights = Object.fromEntries(golden['us-direct'].signalGates.rows.map((r) => [r.etf, r.strategyPct]));
  const out = signalGates({ etfs: account.etfs, currentWeights, strategyWeights, fundamentals: funds, momentum: mom, cashParkKey: 'SGOV' });
  for (const row of golden['us-direct'].signalGates.rows) {
    const mine = out.rows.find((r) => r.etf === row.etf);
    assert.ok(near(mine.gateScore, row.gateScore), `${row.etf} score`);
    assert.ok(near(mine.primaryPct, row.primaryPct, 1e-6), `${row.etf} J`);
    assert.ok(near(mine.finalPct, row.finalPct, 1e-6), `${row.etf} K`);
  }
  assert.ok(near(out.totals.final, 100, 1e-6));
  assert.ok(near(out.parkedPct, 100 - golden['us-direct'].signalGates.totals.primary, 1e-6));
});

test('Signal Gate: 비중이 100%가 아니면 현금성 대기로만 채우고 다른 ETF로 재분배하지 않는다', () => {
  const etfs = [
    { key: 'A', name: 'A', role: 'CYCLE' },
    { key: 'B', name: 'B', role: 'CYCLE' },
    { key: 'P', name: 'P', role: 'DEFENSE' },
  ];
  const funds = [
    { symbol: 'A', gateType: 'EQUITY', earnings: -1, valuation: 0, earningsAuto: {}, valuationAuto: {} },
    { symbol: 'B', gateType: 'EQUITY', earnings: 0, valuation: 0, earningsAuto: {}, valuationAuto: {} },
  ];
  const mom = [
    { symbol: 'A', score: -1, verdict: '약세' },
    { symbol: 'B', score: 0, verdict: '중립' },
  ];
  const out = signalGates({
    etfs,
    currentWeights: { A: 0, B: 0, P: 0 },
    strategyWeights: { A: 20, B: 20, P: 60 },
    fundamentals: funds,
    momentum: mom,
    cashParkKey: 'P',
  });
  const a = out.rows.find((r) => r.etf === 'A');
  const b = out.rows.find((r) => r.etf === 'B');
  const p = out.rows.find((r) => r.etf === 'P');
  assert.equal(a.finalPct, 0); // BLOCK
  assert.equal(b.finalPct, 20); // 그대로
  assert.equal(p.finalPct, 80); // 60 + 밀린 20
  assert.ok(near(out.totals.final, 100));
});

test('이익축: 분기 입력이 없으면 축을 비우고, 절반 이상 들어오면 평균을 쓴다', () => {
  const empty = profitAxisInput(fundamentalTable(fundamental['us-direct']));
  assert.equal(empty.available, false);
  const filled = fundamentalTable(
    fundamental['us-direct'].map((r) => (r.gateType === 'EQUITY' ? { ...r, epsRevision3m: 3, fwdEpsGrowth: 4 } : r)),
  );
  const ok = profitAxisInput(filled);
  assert.equal(ok.available, true);
  assert.equal(ok.score, 1);
});

test('C1: 판정 기준월은 다수 관측월(2026-10) — 지표별 관측·발표·수집일을 따로 남긴다', () => {
  /* 엑셀 받은 시점(2026-11-27) 스냅숏으로 검증한다 — live 픽스처는 26R에서 11월 발표분으로 갱신됨. */
  const dq = dataQuality('us', macroUSExcel.indicators, AS_OF, macroUSExcel.snapshot);
  assert.equal(dq.verdictMonth, '2026-10');
  assert.equal(dq.snapshot.kind, 'manual');
  assert.equal(dq.snapshot.collectedAt, '2026-11-27');
  const gdp = dq.rows.find((r) => r.id === 'us-4');
  assert.equal(gdp.obsMonth, '2026-09', 'GDP 는 9월 관측');
  assert.equal(gdp.refMonth, '2026-10', '모든 행에 같은 판정 기준월');
  assert.equal(gdp.releaseDate, '2026-11-25');
  assert.equal(gdp.nextRelease, '2026-12-23');
  const hy = dq.rows.find((r) => r.id === 'us-10');
  assert.equal(hy.obsMonth, '2026-11', '일별 신용지표는 11월 관측');
  assert.equal(hy.collectedAt, '2026-11-27');
  // 스냅숏을 넘기지 않으면 수집일은 비고, 판정 기준월은 그대로 계산된다
  const bare = dataQuality('us', macroUSExcel.indicators, AS_OF);
  assert.equal(bare.rows[0].collectedAt, null);
  assert.equal(bare.verdictMonth, '2026-10');
});

test('C3: Stop List 는 미점검 상태에서 "진행할 수 있습니다"라고 판정하지 않는다', () => {
  const none = evaluateStopList({});
  assert.equal(none.complete, false);
  assert.equal(none.uncheckedCount, 5);
  assert.equal(none.buyLocked, false);
  assert.ok(!none.headline.includes('진행할 수 있습니다'), none.headline);
  assert.ok(none.headline.includes('미점검'), none.headline);
  assert.equal(none.items[0].answer, 'unchecked');
  // 모두 아니오로 점검을 마치면 그때 진행 판정
  const answered = Object.fromEntries(none.items.map((i) => [i.id, { value: 'no' }]));
  const done = evaluateStopList(answered);
  assert.equal(done.complete, true);
  assert.ok(done.headline.includes('진행할 수 있습니다'), done.headline);
  // 하나만 점검하고 나머지가 미점검이면 여전히 판정하지 않는다
  const partial = evaluateStopList({ q1: { value: 'no' } });
  assert.equal(partial.complete, false);
  assert.ok(!partial.headline.includes('진행할 수 있습니다'), partial.headline);
  // 예전 저장값(checked 불리언)도 읽는다
  assert.equal(evaluateStopList({ q2: { checked: true } }).items[1].answer, 'yes');
  assert.equal(evaluateStopList({ q2: { checked: false } }).items[1].answer, 'no');
});

test('Stop List: 하나라도 YES면 매수 잠금, 매도는 계속 허용', () => {
  const none = evaluateStopList({});
  assert.equal(none.buyLocked, false);
  assert.equal(none.sellAllowed, true);
  const one = evaluateStopList({ q2: { checked: true } });
  assert.equal(one.buyLocked, true);
  assert.equal(one.sellAllowed, true);
  assert.ok(one.headline.includes('매도·축소만'));
});
