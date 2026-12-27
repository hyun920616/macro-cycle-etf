#!/usr/bin/env node
/**
 * tools/validate_overfitting.mjs — 기본 전략이 '많이 시도해서 우연히 고른 것'인지 따져 본다. 네트워크가 필요 없고 파일도 만들지 않는다.
 *
 *  1) PBO  — 밴드·주식 비중·코어 비중·매도 규칙을 조금씩 바꾼 이웃 후보로 CSCV
 *  2) DSR  — 시도 횟수(기본 147 · README 33라운드 집계)만큼 샤프를 깎는다. 수익은 단기국채를 뺀 초과수익으로 잰다
 *  3) 재표본 — 25년 경로 분포에서 목표 수익·감내 낙폭 확률
 *
 *  실측은 앱 주문표 함수를 그대로 집행한 것이다(tools/verify_hybrid_sell.mjs · engine/execution.js).
 *  사용: node tools/validate_overfitting.mjs [--trials=147] [--paths=2000] [--years=25] [--json]
 *  한계: 후보가 서로 많이 닮아 PBO 는 '이웃 중 무엇을 고르든 비슷한가'에 가깝다. 전략 계열 자체가 틀렸을 위험은 재지 못한다.
 */
import { pathToFileURL } from 'node:url';
import { readDecisions } from './lib/decisions.mjs';
import { blockBootstrap, deflatedSharpe, moments, pboCscv } from './lib/overfit-stats.mjs';
import { ACCOUNTS, CORE_KEY, EQUITY_KEYS, PLAN_MODES, STOCK_CAP, buildMixes, integrate, loadAppPlanFns, planWeights, readMeasuredInput, simulatePlanMonthly } from './verify_hybrid_sell.mjs';

export const GRID = { bandPp: [3, 5, 8], stock: [0.85, 1, 1.1], core: [-10, 0, 10], mode: Object.keys(PLAN_MODES) };
export const BASE = { bandPp: 5, stock: 1, core: 0, mode: 'hybrid' };
/** 재표본 덩어리 길이(거래일) — 한 달·석 달·반년·1년. 답이 여기에 크게 흔들리므로 하나만 골라 적지 않는다. */
export const BLOCKS = [21, 63, 126, 252];

/** 주식 합계를 stock 배로, 그 안에서 코어를 core %p 옮긴 비중. 합은 100% 그대로다. */
export function tilt(weights, id, { stock, core }) {
  const w = { ...weights };
  const stockKeys = EQUITY_KEYS[id].filter((k) => k in w);
  const sum = (ks) => ks.reduce((a, k) => a + w[k], 0);
  const before = sum(stockKeys);
  const after = Math.min(95, before * stock);
  const rest = Object.keys(w).filter((k) => !stockKeys.includes(k));
  const restBefore = sum(rest);
  for (const k of stockKeys) w[k] *= after / before;
  for (const k of rest) w[k] *= (100 - after) / restBefore;
  const others = stockKeys.filter((k) => k !== CORE_KEY[id]);
  const otherSum = sum(others);
  const move = Math.max(-w[CORE_KEY[id]], Math.min(core, otherSum));
  w[CORE_KEY[id]] += move;
  for (const k of others) w[k] *= (otherSum - move) / otherSum;
  return { weights: w, stockPct: after };
}

const returns = (xs) => xs.slice(1).map((u, i) => u / xs[i] - 1);
/** 달마다 마지막 값끼리의 수익률. */
export function monthlyReturns(dates, unit) {
  const ends = [];
  dates.forEach((d, i) => { if (i === dates.length - 1 || dates[i + 1].slice(0, 7) !== d.slice(0, 7)) ends.push(unit[i]); });
  return returns([unit[0], ...ends]);
}

export function validate({ trials = 147, paths = 2000, years = 25, BT = JSON.parse(readMeasuredInput().toString('utf8')), grid = GRID } = {}) {
  const MIX = buildMixes(BT);
  const FNS = loadAppPlanFns();
  const run = (c) => {
    const sims = Object.fromEntries(ACCOUNTS.map((id) => {
      const t = tilt(planWeights(MIX, id), id, c);
      return [id, simulatePlanMonthly(BT, MIX, FNS, id, c.mode, { start: BT.accounts[id].start, bandPp: c.bandPp, weights: t.weights, stockCap: { ...STOCK_CAP, pct: t.stockPct } })];
    }));
    const r = integrate(BT, sims);
    return { c, twr: r.cagr, mdd: r.mdd.precise, dates: r.dates, unit: r.dailyUV, monthly: monthlyReturns(r.dates, r.dailyUV) };
  };
  const candidates = grid.mode.flatMap((mode) => grid.bandPp.flatMap((bandPp) => grid.stock.flatMap((stock) => grid.core.map((core) => ({ mode, bandPp, stock, core })))));
  const results = candidates.map(run);
  const pick = (over) => results.find((r) => Object.entries({ ...BASE, ...over }).every(([k, v]) => r.c[k] === v)) ?? run({ ...BASE, ...over });
  const base = pick({});
  /* 무위험 수익 — 달러 단기국채(SGOV 계열)의 달마다 수익률. 원화 단기금리 장기 자료가 저장소에 없어 대신 쓴다 */
  const us = BT.accounts['us-direct'];
  const cash = new Map(us.dates.map((d, i) => [d, us.prices.SGOV[i]]));
  let last = us.prices.SGOV[0];
  const rf = monthlyReturns(base.dates, base.dates.map((d) => (last = cash.get(d) ?? last)));
  const excess = (r) => r.monthly.map((x, i) => x - rf[i]);
  const srs = results.map((r) => { const m = moments(excess(r)); return m.mean / m.sd; });
  const T = base.monthly.length;
  const limit = readDecisions().mddLimitPct.integrated;
  const boot = (r, haircut) => {
    const daily = returns(r.unit);
    const each = BLOCKS.map((block) => {
      const b = blockBootstrap(daily, { years, paths, haircut, block });
      return { block, cagr50: b.cagr.p50, mdd50: b.mdd.p50, p10: b.probCagrAtLeast(10), p15: b.probCagrAtLeast(15), pLimit: b.probMddWorseThan(limit) };
    });
    const range = (k) => [Math.min(...each.map((x) => x[k])), Math.max(...each.map((x) => x[k]))];
    return { haircut, p10: range('p10'), p15: range('p15'), pLimit: range('pLimit'), cagr50: range('cagr50'), mdd50: range('mdd50'), each };
  };
  const span = (k) => [Math.min(...results.map((r) => r[k])), Math.max(...results.map((r) => r[k]))];
  return {
    end: base.dates.at(-1), months: T, trials, limit, rfAnnualPct: moments(rf).mean * 1200,
    base: { twr: base.twr, mdd: base.mdd },
    pbo: pboCscv(results.map(excess)),
    dsr: {
      /* 후보가 서로 닮아 분산이 작게 나온다 → 낙관. 서로 무관한 시도로 보면 분산이 1/(T−1) → 보수. 둘 다 적는다. */
      optimistic: deflatedSharpe(excess(base), { trials, srVariance: moments(srs).sd ** 2 }),
      conservative: deflatedSharpe(excess(base), { trials, srVariance: 1 / (T - 1) }),
    },
    neighbors: { twr: span('twr'), mdd: span('mdd') },
    byMode: Object.fromEntries(grid.mode.map((mode) => { const r = pick({ mode }); return [mode, { twr: r.twr, mdd: r.mdd }]; })),
    bootstrap: Object.fromEntries(['hybrid', 'hybridCap', 'none'].filter((m) => grid.mode.includes(m)).map((mode) => [mode, [boot(pick({ mode }), 0), boot(pick({ mode }), 2)]])),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `=${d}`).split('=')[1];
  const r = validate({ trials: Number(arg('trials', 147)), paths: Number(arg('paths', 2000)), years: Number(arg('years', 25)) });
  if (process.argv.includes('--json')) { console.log(JSON.stringify(r, null, 1)); process.exit(0); }
  const f = (v, d = 1) => v.toFixed(d);
  const pc = (v) => `${(v * 100).toFixed(1)}%`;
  console.log(`표본 ${r.months}개월(~${r.end}) · 이웃 후보 ${r.pbo.candidates}개 · 기본 전략 TWR ${f(r.base.twr, 2)}% · MDD ${f(r.base.mdd, 2)}%`);
  console.log(`\n1) PBO ${pc(r.pbo.pbo)} — 안에서 1등이 밖에서 중간 아래로 떨어진 비율(조합 ${r.pbo.combos.toLocaleString('ko-KR')}개, 50% 면 동전 던지기) · 밖에서 손실 ${pc(r.pbo.lossProb)}`);
  console.log(`   이웃 후보 범위 — TWR ${f(r.neighbors.twr[0], 2)}~${f(r.neighbors.twr[1], 2)}% · MDD ${f(r.neighbors.mdd[0], 2)}~${f(r.neighbors.mdd[1], 2)}%`);
  console.log(`\n2) DSR(시도 ${r.trials}회) — 낙관 ${f(r.dsr.optimistic.dsr, 3)} · 보수 ${f(r.dsr.conservative.dsr, 3)}  (0.95 이상이면 우연으로 보기 어렵다)`);
  console.log(`   월 샤프 ${f(r.dsr.optimistic.sharpe, 3)}(단기국채 연 ${f(r.rfAnnualPct)}% 를 뺌) · 왜도 ${f(r.dsr.optimistic.skew, 2)} · 첨도 ${f(r.dsr.optimistic.kurt, 1)}`);
  const rg = ([a, b]) => `${(a * 100).toFixed(0)}~${(b * 100).toFixed(0)}%`;
  console.log(`\n3) 25년 재표본(덩어리 ${BLOCKS.join('·')}일의 최소~최대) — 연 10% 이상 / 연 15% 이상 / 낙폭이 ${r.limit}% 를 넘을 확률`);
  for (const [mode, rows] of Object.entries(r.bootstrap)) for (const b of rows) {
    console.log(`   ${PLAN_MODES[mode].short.padEnd(9)} ${b.haircut ? `과거보다 연 ${b.haircut}%p 낮으면` : '과거와 같다면      '}  ${rg(b.p10).padStart(7)} / ${rg(b.p15).padStart(5)} / ${rg(b.pLimit).padStart(7)}   (수익 중앙값 ${f(b.cagr50[0])}~${f(b.cagr50[1])}% · 낙폭 중앙값 ${f(b.mdd50[1])}~${f(b.mdd50[0])}%)`);
  }
  console.log('\n표본은 한 경로뿐이고 앞날의 확률이 아니다. 과거와 비슷한 세상이 되풀이된다는 가정 아래의 상대 비교로만 읽는다.');
}
