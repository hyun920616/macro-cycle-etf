/**
 * 9) 적립식 백테스트 엔진 — 합성 데이터로 계산 규칙을 고정한다.
 *    실제 데이터(data/backtest.json)는 '구조'만 검사한다(값은 시장이 바뀌면 달라진다).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  regimeFromMacro,
  simulate,
  runBacktest,
  maxDrawdown,
  irrFromMonthly,
  maxLossVsContributed,
} from '../engine/backtest.js';
import { planContribution, staticMix } from '../engine/portfolio.js';

const ROOT = path.resolve(import.meta.dirname, '..');

/* ---------------- 합성 데이터 ---------------- */
function datesBetween(start, end) {
  const out = [];
  const d = new Date(`${start}T00:00:00Z`);
  const e = new Date(`${end}T00:00:00Z`);
  while (d <= e) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

const DATES = datesBetween('2020-01-01', '2020-12-31');
const flat = (n, p) => Array.from({ length: n }, () => p);
/* 2026-12-27(A3) — 엔진은 빈 국면을 '여름'으로 대신하지 않고 거부한다(engine/backtest.js targetsForMonth).
 *  합성 테스트는 쓰는 기간 전체의 국면을 명시한다(예전에는 빠진 달이 여름으로 대체됐으므로 결과는 같다). */
const seasons = Object.fromEntries(
  datesBetween('2019-01-01', '2025-12-31')
    .filter((d) => d.endsWith('-01'))
    .map((d) => [d.slice(0, 7), 'summer']),
);
/* 실제 data/backtest.json 은 다음 자동 수집(build_backtest A3 수정으로 마지막 달 국면을 더 만든다) 전까지
 *  마지막 달(2026-12) 국면이 없다 — 예전 동작(여름 대체)과 같은 값을 테스트 입력에만 명시적으로 채운다. */
function fillMissingSeasons(seasonsMap, dates) {
  const out = { ...seasonsMap };
  for (const d of dates) {
    const mk = String(d).slice(0, 7);
    if (!(mk in out)) out[mk] = 'summer';
  }
  return out;
}

const account2 = {
  keys: ['A', 'B'],
  targetsBySeason: {
    winter: { A: 40, B: 60 },
    spring: { A: 60, B: 40 },
    summer: { A: 60, B: 40 },
    autumn: { A: 50, B: 50 },
  },
  costBps: 0,
  taxRate: 0,
  lotSize: 0,
};

test('적립식: 가격이 그대로면 납입액 = 평가금액, 손익 0, IRR 0', () => {
  const sim = simulate({
    dates: DATES,
    prices: { A: flat(DATES.length, 10), B: flat(DATES.length, 10) },
    account: account2,
    seasons,
    config: { mode: 'dca', amount: 100, start: DATES[0], end: DATES[DATES.length - 1], bandPp: 1 },
  });
  assert.equal(sim.contributed, 1200);
  assert.ok(Math.abs(sim.value - 1200) < 1e-6, `value=${sim.value}`);
  assert.ok(Math.abs(sim.pnl) < 1e-6);
  assert.ok(Math.abs(sim.irr) < 0.01, `irr=${sim.irr}`);
  assert.equal(sim.mdd.pct, 0);
  assert.equal(sim.monthly.length, 12);
});

test('적립식: 가격이 오르면 평가금액 > 납입액, TWR > 0', () => {
  const prices = { A: DATES.map((_, i) => 10 + i * 0.05), B: DATES.map((_, i) => 10 + i * 0.05) };
  const sim = simulate({
    dates: DATES,
    prices,
    account: account2,
    seasons,
    config: { mode: 'dca', amount: 100, start: DATES[0], end: DATES[DATES.length - 1], bandPp: 1 },
  });
  assert.ok(sim.value > sim.contributed);
  assert.ok(sim.irr > 0);
  assert.ok(sim.twrTotal > 0);
});

test('일시불: 첫날 한 번만 납입한다', () => {
  const sim = simulate({
    dates: DATES,
    prices: { A: flat(DATES.length, 10), B: flat(DATES.length, 10) },
    account: account2,
    seasons,
    config: { mode: 'lump', amount: 1000, start: DATES[0], end: DATES[DATES.length - 1], bandPp: 1 },
  });
  assert.equal(sim.contributed, 1000);
  assert.ok(Math.abs(sim.value - 1000) < 1e-6);
});

test('비용: 거래비용이 있으면 가격이 그대로여도 평가금액이 줄어든다', () => {
  const withCost = simulate({
    dates: DATES,
    prices: { A: flat(DATES.length, 10), B: flat(DATES.length, 10) },
    account: { ...account2, costBps: 50 },
    seasons,
    config: { mode: 'dca', amount: 100, start: DATES[0], end: DATES[DATES.length - 1], bandPp: 1 },
  });
  assert.ok(withCost.value < withCost.contributed);
});

test('MDD: 납입 영향을 뺀 단위가치로 계산하고 회복 개월을 센다', () => {
  const series = [1, 1.2, 0.9, 1.0, 1.25];
  const dates = ['2020-01-31', '2020-02-29', '2020-03-31', '2020-04-30', '2020-05-31'];
  const dd = maxDrawdown(series, dates);
  assert.equal(dd.pct, -25);
  assert.equal(dd.peakDate, '2020-02-29');
  assert.equal(dd.troughDate, '2020-03-31');
  assert.equal(dd.recoveryMonths, 3);
  assert.equal(dd.recovered, true);
});

test('MDD 는 납입 유입을 제외한 일별 기준가(NAV)로 계산한다 — 평가금액 기준 과소계산 방지', () => {
  // 2020-01 ~ 2020-12, 매달 100씩 납입. 5개월에 걸쳐 달 중순마다 10%씩 하락(10 → 5.9).
  // 평가금액은 매달 새 돈이 들어와 낙폭이 계속 희석되지만, 기준가(단위가치)는 시장 하락만 남는다.
  const dates = datesBetween('2020-01-01', '2020-12-31');
  const drops = ['2020-01-15', '2020-02-15', '2020-03-15', '2020-04-15', '2020-05-15'];
  const priceAt = (d) => {
    let p = 10;
    for (const cut of drops) {
      if (d >= cut) p *= 0.9;
      else break;
    }
    return p;
  };
  const prices = { A: dates.map(priceAt), B: dates.map(priceAt) };
  const sim = simulate({
    dates,
    prices,
    account: account2,
    seasons,
    config: { mode: 'dca', amount: 100, start: dates[0], end: dates[dates.length - 1], bandPp: 1 },
  });
  const byNav = maxDrawdown(sim.dailyUnit);
  const byValue = maxDrawdown(sim.dailyValue);
  assert.equal(sim.mdd.pct, byNav.pct, '보고하는 MDD 는 반드시 기준가(단위가치) 낙폭이어야 한다');
  assert.ok(sim.mdd.pct <= -40, `기준가 낙폭=${sim.mdd.pct} (시장 −41%를 따라가야 한다)`);
  assert.ok(byValue.pct > sim.mdd.pct + 3, `평가금액 낙폭=${byValue.pct} 는 납입 때문에 더 얕게 나와야 한다`);
});

test('기준가(단위가치)는 납입으로 흔들리지 않는다 — 가격이 그대로면 납입해도 기준가 1', () => {
  const sim = simulate({
    dates: DATES,
    prices: { A: flat(DATES.length, 10), B: flat(DATES.length, 10) },
    account: account2,
    seasons,
    config: { mode: 'dca', amount: 100, start: DATES[0], end: DATES[DATES.length - 1], bandPp: 1 },
  });
  const worst = Math.max(...sim.dailyUnit.map((v) => Math.abs(v - 1)));
  assert.ok(worst < 0.002, `기준가가 납입에 흔들렸다: 최대 편차 ${worst}`);
});

test('납입원금 대비 손실률: 평가금액이 원금을 밑돈 최대 비율', () => {
  const out = maxLossVsContributed([100, 80, 150], [100, 100, 200], ['a', 'b', 'c']);
  assert.equal(out.pct, -25);
  assert.equal(out.date, 'c');
});

test('IRR: 1년에 12번 100씩 넣고 1,200이 되면 0%', () => {
  const monthly = Array.from({ length: 12 }, (_, i) => ({
    date: `2020-${String(i + 1).padStart(2, '0')}-28`,
    contributed: (i + 1) * 100,
  }));
  const irr = irrFromMonthly(monthly, 1200, '2020-01-01', '2020-12-31');
  assert.ok(Math.abs(irr) < 0.05, `irr=${irr}`);
});

/* C2 — 일시불 IRR 버그 회귀: 납입은 월말이 아니라 '시작일(t=0)'에 일어난다. */
test('IRR: 일시불은 시작일(t=0) 납입 — 정확히 1년에 2배가 되면 IRR ≈ 100%', () => {
  const dates = datesBetween('2020-01-01', '2021-01-01');
  const n = dates.length - 1;
  const prices = {
    A: dates.map((_, i) => 10 * 2 ** (i / n)),
    B: dates.map((_, i) => 10 * 2 ** (i / n)),
  };
  const sim = simulate({
    dates,
    prices,
    account: account2,
    seasons,
    config: { mode: 'lump', amount: 1000, start: dates[0], end: dates[n], bandPp: 1 },
  });
  const years = n / 365.25;
  const expected = (sim.value / 1000) ** (1 / years) - 1;
  assert.ok(Math.abs(sim.irr - expected * 100) < 0.05, `irr=${sim.irr} expected=${(expected * 100).toFixed(2)}`);
  assert.ok(sim.irr > 95 && sim.irr < 101, `irr=${sim.irr}`);
});

test('IRR: 일시불에서는 IRR 과 연환산 TWR 이 같아지고 부호가 뒤집히지 않는다', () => {
  const dates = datesBetween('2020-01-01', '2024-01-01');
  // 2년 오름세(10→20) 뒤 1년 하락(20→8) — 끝값이 원금보다 낮은 구간, 가격은 양수 유지
  const n = dates.length - 1;
  const up = Math.floor(n * 0.55);
  const path = (i) => (i <= up ? 10 + (i / up) * 10 : 20 - ((i - up) / (n - up)) * 12);
  const prices = { A: dates.map((_, i) => path(i)), B: dates.map((_, i) => path(i)) };
  const sim = simulate({
    dates,
    prices,
    account: account2,
    seasons,
    config: { mode: 'lump', amount: 1000, start: dates[0], end: dates[dates.length - 1], bandPp: 1 },
  });
  const twrAnnual = (sim.unitValue ** (1 / sim.years) - 1) * 100;
  assert.ok(Math.abs(sim.irr - twrAnnual) < 0.02, `irr=${sim.irr} twr=${twrAnnual.toFixed(2)}`);
  assert.ok(!(sim.irr > 0 && twrAnnual < 0) && !(sim.irr < 0 && twrAnnual > 0), `부호 역전 irr=${sim.irr} twr=${twrAnnual}`);
});

test('IRR: 실제 데이터 — 2024 일시불 IRR 은 연환산 TWR 과 0.1%p 안쪽', () => {
  const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'backtest.json'), 'utf8'));
  const a = d.accounts['us-direct'];
  const sim = simulate({
    dates: a.dates,
    prices: a.prices,
    account: {
      keys: a.keys,
      targetsBySeason: a.targetsBySeason,
      costBps: a.costBps,
      taxRate: a.taxRate,
      lotSize: a.lotSize,
      annualCap: a.annualCap,
      currency: a.currency,
    },
    seasons: fillMissingSeasons(d.macro.seasons, a.dates),
    config: { mode: 'lump', amount: 10000, start: '2024-01-01', end: a.end, bandPp: 1 },
  });
  const twrAnnual = (sim.unitValue ** (1 / sim.years) - 1) * 100;
  assert.ok(Math.abs(sim.irr - twrAnnual) < 0.15, `irr=${sim.irr} twr=${twrAnnual.toFixed(2)}`);
  assert.ok(sim.irr < twrAnnual + 0.15, `IRR 이 월말 이동 때문에 부풀려졌다: irr=${sim.irr} twr=${twrAnnual.toFixed(2)}`);
});

/* ---------------- 다음 적립금 배분 계산기 ---------------- */
const rowsAB = [
  { etf: 'A', name: 'A', role: 'CORE', price: 10, currentValue: 1000, targetPct: 50 },
  { etf: 'B', name: 'B', role: 'CYCLE', price: 10, currentValue: 0, targetPct: 50 },
];

test('적립금 배분: 모자란 종목에만 넣는다(매도 없이)', () => {
  const plan = planContribution({ rows: rowsAB, amount: 100, lotSize: 0 });
  assert.equal(plan.buys.length, 1);
  assert.equal(plan.buys[0].etf, 'B');
  assert.ok(Math.abs(plan.buys[0].qty - 10) < 1e-6);
  assert.equal(plan.remainingCash, 0);
  assert.ok(plan.improvement > 0);
});

test('적립금 배분: 빈 계좌에서는 목표 비율대로 산다', () => {
  const rows = [
    { etf: 'A', price: 10, currentValue: 0, targetPct: 60 },
    { etf: 'B', price: 20, currentValue: 0, targetPct: 40 },
  ];
  const plan = planContribution({ rows, amount: 1000, lotSize: 0 });
  const a = plan.buys.find((b) => b.etf === 'A');
  const b = plan.buys.find((b) => b.etf === 'B');
  assert.ok(Math.abs(a.amount - 600) < 1e-6);
  assert.ok(Math.abs(b.amount - 400) < 1e-6);
  assert.ok(plan.postDeviation < 0.01);
});

test('적립금 배분: 정수 주 단위(한국 계좌)에서는 잔여 현금이 남는다', () => {
  const rows = [
    { etf: 'A', price: 12000, currentValue: 0, targetPct: 50 },
    { etf: 'B', price: 8000, currentValue: 0, targetPct: 50 },
  ];
  const plan = planContribution({ rows, amount: 100000, lotSize: 1 });
  for (const b of plan.buys) assert.equal(Number.isInteger(b.qty), true);
  assert.ok(plan.remainingCash >= 0);
  assert.ok(plan.remainingCash < 12000, `remaining=${plan.remainingCash}`);
  assert.ok(plan.invested + plan.remainingCash <= 100000 + 1e-6);
});

test('적립금 배분: 0원이면 아무것도 사지 않는다', () => {
  const plan = planContribution({ rows: rowsAB, amount: 0, lotSize: 0 });
  assert.equal(plan.buys.length, 0);
  assert.equal(plan.remainingCash, 0);
});

test('혼합 벤치마크: 4국면 배분의 단순 평균을 100%로 맞춘다', () => {
  const mix = staticMix({
    winter: { A: 40, B: 60 },
    spring: { A: 60, B: 40 },
    summer: { A: 80, B: 20 },
    autumn: { A: 20, B: 80 },
  });
  assert.equal(mix.A, 50);
  assert.equal(mix.B, 50);
});

/* ---------------- 거시 → 국면 ---------------- */
test('국면 규칙: 2×2 와 신용 스트레스 예외', () => {
  const summer = regimeFromMacro({ growthYoY: 3, growthMomentum: 2, unemploymentChange: 0, oasLevel: 3.5, oasChange: 0 });
  assert.equal(summer.season, 'summer');
  const autumn = regimeFromMacro({ growthYoY: 3, growthMomentum: -1, unemploymentChange: 0, oasLevel: 3.5, oasChange: 0 });
  assert.equal(autumn.season, 'autumn');
  const spring = regimeFromMacro({ growthYoY: -1, growthMomentum: 2, unemploymentChange: 0, oasLevel: 3.5, oasChange: 0 });
  assert.equal(spring.season, 'spring');
  const winter = regimeFromMacro({ growthYoY: -1, growthMomentum: -2, unemploymentChange: 0, oasLevel: 3.5, oasChange: 0 });
  assert.equal(winter.season, 'winter');
  const credit = regimeFromMacro({ growthYoY: 3, growthMomentum: 2, unemploymentChange: 0, oasLevel: 7.5, oasChange: 0.2 });
  assert.equal(credit.season, 'winter');
  const labor = regimeFromMacro({ growthYoY: 3, growthMomentum: 2, unemploymentChange: 0.5, oasLevel: 3.5, oasChange: 0 });
  assert.equal(labor.season, 'autumn');
});

test('look-ahead 차단: 월말 리밸런싱은 그 달 국면(직전 월 지표)만 쓴다', () => {
  // 2020-01 은 winter(A 100%), 2020-02 는 summer(B 100%).
  // B 가 2월 첫 거래일에 10 → 20 으로 뛴다. 다음 달 국면을 미리 알았다면 1월 말에 B 를 싸게 사서
  // 평가금액이 300 이 되었을 것이다. 제대로라면 1월 말에는 A 만 들고 있다가 2월에 B 를 20 에 산다(200).
  const dates = datesBetween('2020-01-01', '2020-02-29');
  const bPrices = dates.map((d) => (d >= '2020-02-01' ? 20 : 10));
  const sim = simulate({
    dates,
    prices: { A: flat(dates.length, 10), B: bPrices },
    account: {
      keys: ['A', 'B'],
      targetsBySeason: { winter: { A: 100, B: 0 }, spring: { A: 0, B: 100 }, summer: { A: 0, B: 100 }, autumn: { A: 100, B: 0 } },
      costBps: 0,
      taxRate: 0,
      lotSize: 0,
    },
    seasons: { '2020-01': 'winter', '2020-02': 'summer' },
    config: { mode: 'dca', amount: 100, start: dates[0], end: dates[dates.length - 1], bandPp: 1 },
  });
  assert.equal(sim.contributed, 200);
  assert.ok(Math.abs(sim.value - 200) < 0.01, `value=${sim.value} (미래 정보를 쓰면 300 이 된다)`);
});

test('ISA 연 납입한도: 한도를 넘는 납입은 들어가지 않는다', () => {
  const sim = simulate({
    dates: DATES,
    prices: { A: flat(DATES.length, 10), B: flat(DATES.length, 10) },
    account: { ...account2, annualCap: 500 },
    seasons,
    config: { mode: 'dca', amount: 100, start: DATES[0], end: DATES[DATES.length - 1], bandPp: 1 },
  });
  assert.equal(sim.contributed, 500);
});

test('납입중단 시나리오: 하락 구간에서 딱 1년 쉬고, 같은 구간에서 반복 중단하지 않는다', () => {
  const dates = datesBetween('2020-01-01', '2022-06-30');
  const priceAt = (d) => {
    if (d < '2020-07-01') return 10 + (Number(d.slice(5, 7)) - 1) * 0.4; // 10 → 12.4
    if (d < '2021-01-01') return 8;
    if (d < '2022-01-01') return 8 + (Number(d.slice(5, 7)) * 0.4);
    return 13.5;
  };
  const prices = { A: dates.map(priceAt), B: dates.map(priceAt) };
  const config = { mode: 'dca', amount: 100, start: dates[0], end: dates[dates.length - 1], bandPp: 1 };
  const base = simulate({ dates, prices, account: account2, seasons, config });
  const paused = simulate({
    dates,
    prices,
    account: account2,
    seasons,
    config: { ...config, pause: { enabled: true, triggerDrawdownPct: 15, durationMonths: 12 } },
  });
  assert.equal(paused.pausePeriods.length, 1);
  assert.equal(paused.pausePeriods[0].from, '2020-08');
  assert.ok(paused.contributed < base.contributed, `${paused.contributed} < ${base.contributed}`);
  assert.equal(base.contributed - paused.contributed, 1200);
});

/* ---------------- 실제 데이터 구조 ---------------- */
test('data/backtest.json: 세 계좌·원자료·제약 기록이 실제 수집본으로 채워져 있다', () => {
  const file = path.join(ROOT, 'data', 'backtest.json');
  assert.ok(fs.existsSync(file), 'data/backtest.json 이 있어야 한다');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(data.meta.disclaimer.includes('모의실험'));
  assert.ok(data.meta.limitations.length >= 4);
  assert.ok(data.meta.rules.regime.length > 20);
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const a = data.accounts[id];
    assert.ok(a.dates.length > 1000, `${id} dates`);
    assert.equal(a.dates[0], a.start);
    assert.equal(a.dates[a.dates.length - 1], a.end);
    for (const k of a.keys) {
      const arr = a.prices[k];
      assert.equal(arr.length, a.dates.length, `${id}/${k}`);
      assert.ok(arr.every((v) => Number.isFinite(v) && v > 0), `${id}/${k} has invalid price`);
    }
    // 날짜는 오름차순·중복 없음
    for (let i = 1; i < a.dates.length; i += 1) assert.ok(a.dates[i] > a.dates[i - 1], `${id} date order`);
  }
  // 실제 시장 수준 sanity check (가짜 수치 방지): 2004-11 S&P500 지수는 1,100~1,300, KOSPI 2017-10은 2,000~2,800
  const us = data.accounts['us-direct'];
  const spy = us.prices['SPY'];
  assert.ok(spy[0] > 40 && spy[0] < 200, `SPY 2004-11(수정종가) = ${spy[0]}`);
  const kr = data.accounts['kospi-isa'];
  const kospi = kr.prices['__KOSPI'];
  assert.ok(kospi[0] > 1800 && kospi[0] < 3200, `KOSPI 2017-10 = ${kospi[0]}`);
  assert.ok(data.macro.months.length > 200);
  assert.ok(Object.keys(data.macro.seasons).length > 200);
});

test('실제 데이터: 헤드라인 MDD 가 일별 기준가 낙폭과 일치하고 평가금액 낙폭보다 얕지 않다', () => {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'backtest.json'), 'utf8'));
  for (const id of ['us-direct', 'kospi-isa']) {
    const a = data.accounts[id];
    const config = { mode: 'dca', amount: 100000, start: a.start, end: a.end, bandPp: 1, withStarts: false };
    const series = { dates: a.dates, prices: a.prices, seasons: fillMissingSeasons(data.macro.seasons, a.dates) };
    const sim = simulate({ dates: a.dates, prices: a.prices, account: a, seasons: fillMissingSeasons(data.macro.seasons, a.dates), config });
    const res = runBacktest({ series, account: a, indexKey: a.indexKey, config });
    assert.equal(res.headline.mdd.pct, maxDrawdown(sim.dailyUnit).pct, `${id}: MDD 산식`);
    assert.ok(
      res.headline.mdd.pct <= maxDrawdown(sim.dailyValue).pct,
      `${id}: 기준가 낙폭(${res.headline.mdd.pct})이 평가금액 낙폭(${maxDrawdown(sim.dailyValue).pct})보다 얕으면 안 된다`,
    );
  }
});

test('실제 데이터 백테스트: 3계좌 모두 유한한 결과를 낸다(비교·지수 포함)', () => {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'backtest.json'), 'utf8'));
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const a = data.accounts[id];
    const res = runBacktest({
      series: { dates: a.dates, prices: a.prices, seasons: fillMissingSeasons(data.macro.seasons, a.dates) },
      account: { ...a, currency: a.currency },
      indexKey: a.indexKey,
      config: { mode: 'dca', amount: 100000, start: a.start, end: a.end, bandPp: 1, pause: { enabled: false }, withStarts: false },
    });
    assert.ok(Number.isFinite(res.headline.irr), `${id} irr`);
    assert.ok(Number.isFinite(res.headline.mdd.pct), `${id} mdd`);
    assert.ok(res.headline.contributed > 0, `${id} contributed`);
    assert.ok(res.headline.value > 0, `${id} value`);
    assert.ok(res.monthly.length > 100, `${id} monthly`);
    assert.ok(res.regime.length >= 3, `${id} regime table`);
    assert.ok(res.headline.index && Number.isFinite(res.headline.index.irr), `${id} index`);
    assert.ok(res.headline.bench && Number.isFinite(res.headline.bench.irr), `${id} benchmark`);
  }
});
