#!/usr/bin/env node
/**
 * tools/r35_transition_backtest.mjs — 35R P0 동일 조건 전환 검증 (사전 등록 1회 평가)
 *
 * docs/r35-preregistration.md (커밋 ee7b1eb, 전환 검증 실행 전 커밋)의 규칙을 그대로 실행한다.
 *  - 후보: S0(기본 정적 코어), SR(위험대응 정적 코어, α 33R 고정값), 비교: L0(현행 legacy-excel)
 *  - 주 규칙: ±5%p 허용편차 밴드 + 신규 적립금 우선 배분 (S0·SR·L0 동일)
 *  - 보조(판정 미사용): S1 분기 정기, ±3%p·±7%p 밴드, α 주변값, 밴드 1%p(33R 재현)
 *  - 비용 10/25/50bp 균일 스트레스, DCA·거치식 XIRR, 전환비용, 롤링·다중 시작연도·국면별·블록 부트스트랩
 *  - 원칙: 읽기 전용 계산. 앱 코드·번들·서비스워커·실전 비중·주문은 바꾸지 않는다.
 *
 * 실행: node tools/r35_transition_backtest.mjs → data/r35-transition.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { simulate, riskStats, irrFromFlows } from '../engine/backtest.js';
import { staticMix, planContribution, enforceCycleCap } from '../engine/portfolio.js';
import { resolveRoles } from '../engine/filters.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const BT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'backtest.json'), 'utf8'));
const R33 = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'r33-p0.json'), 'utf8'));
const OUT = path.join(ROOT, 'data', 'r35-transition.json');

const ACCOUNTS = ['us-direct', 'us-isa', 'kospi-isa'];
const OOS = { start: '2016-01-01', end: '2026-12-15' };
const COSTS = [10, 25, 50];
const CAP = { 'us-direct': 30, 'us-isa': 30, 'kospi-isa': 35 };
const ALPHA = { 'us-direct': 0.69, 'us-isa': 0.72 }; // 33R 학습 구간 MDD 일치 선택값 — 재선택 금지
const DCA_AMOUNT = { 'us-direct': 1000, 'us-isa': 1000000, 'kospi-isa': 1000000 };
const LUMP_AMOUNT = { 'us-direct': 1000000, 'us-isa': 10000000, 'kospi-isa': 10000000 };
const MAIN_BAND = 5;
const ALLOWED_MDD = 30.0;
const MARGIN_PP = 0.25;
const TAIL_MARGIN_PP = 1.0;
const TURNOVER_CAP = 50.0;
const BOOT = { block: 12, reps: 2000, seed: 3501 };
const LEGACY = BT.macro.seasons;

/* 33R α 출처 가드 — 다르면 실행 중단 */
for (const [id, a] of Object.entries(ALPHA)) {
  const got = R33.results?.[id]?.alpha?.alpha;
  if (got !== a) throw new Error(`33R α 불일치: ${id} 기대 ${a} 실제 ${got}`);
}

const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const p2 = (x) => (x == null ? '—' : (x >= 0 ? '+' : '') + round(x, 2));

function monthAdd(mk, n) {
  const [y, m] = String(mk).split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
function daysBetween(a, b) {
  return (new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000;
}

/* =================================================================== *
 * 1. 계좌·후보 비중(사전 고정)
 * =================================================================== */
function accountFor(id, costBps) {
  const A = BT.accounts[id];
  return {
    id,
    keys: A.keys,
    roles: resolveRoles(A).roles,
    targetsBySeason: A.targetsBySeason,
    costBps,
    taxRate: A.taxRate,
    lotSize: A.lotSize,
    annualCap: A.annualCap,
    currency: A.currency,
    limits: { cycleCap: CAP[id] },
  };
}
function staticFor(id) {
  return staticMix(BT.accounts[id].targetsBySeason);
}
function riskMatchedMix(id, alpha) {
  const A = BT.accounts[id];
  const roles = resolveRoles(A).roles;
  const sw = staticFor(id);
  const risky = A.keys.filter((k) => roles[k] === 'CORE' || roles[k] === 'CYCLE');
  const other = A.keys.filter((k) => roles[k] !== 'CORE' && roles[k] !== 'CYCLE');
  const riskySum = risky.reduce((s, k) => s + (sw[k] || 0), 0);
  const otherSum = other.reduce((s, k) => s + (sw[k] || 0), 0);
  const otherTarget = 100 - alpha * riskySum;
  const mix = {};
  for (const k of risky) mix[k] = alpha * (sw[k] || 0);
  for (const k of other) mix[k] = otherSum > 0 ? (otherTarget * (sw[k] || 0)) / otherSum : 0;
  return mix;
}
const MIX = {};
for (const id of ACCOUNTS) {
  MIX[id] = { S0: staticFor(id) };
  if (ALPHA[id] != null) MIX[id].SR = riskMatchedMix(id, ALPHA[id]);
}
const STRATEGIES = (id) => ['S0', ...(ALPHA[id] != null ? ['SR'] : []), 'L0'];

/* =================================================================== *
 * 2. 실행 (엔진 simulate 그대로)
 * =================================================================== */
function runSim(id, strategy, { mode = 'dca', costBps = 10, bandPp = MAIN_BAND, start = OOS.start, end = OOS.end, amount = null, alphaOverride = null } = {}) {
  const A = BT.accounts[id];
  const acc = accountFor(id, costBps);
  const amt = amount ?? (mode === 'lump' ? LUMP_AMOUNT[id] : DCA_AMOUNT[id]);
  const config = {
    mode,
    amount: amt,
    start,
    end,
    bandPp,
    pause: { enabled: false, triggerDrawdownPct: 15, durationMonths: 12 },
    withStarts: false,
    cycleCapPct: CAP[id],
  };
  if (strategy === 'L0') {
    return simulate({ dates: A.dates, prices: A.prices, account: acc, seasons: LEGACY, config });
  }
  const mix = strategy === 'SR' && alphaOverride != null ? riskMatchedMix(id, alphaOverride) : MIX[id][strategy];
  if (!mix) throw new Error(`정의되지 않은 전략 ${strategy} @ ${id}`);
  config.fixedTargets = mix;
  return simulate({ dates: A.dates, prices: A.prices, account: acc, seasons: {}, config });
}

/* =================================================================== *
 * 3. 지표
 * =================================================================== */
function rollingWorst(monthly, n) {
  let worst = null;
  for (let i = n; i < monthly.length; i += 1) {
    const a = monthly[i - n].unitValue;
    const b = monthly[i].unitValue;
    if (!(a > 0)) continue;
    const r = (b / a - 1) * 100;
    if (!worst || r < worst.pct) worst = { pct: round(r, 1), from: monthly[i - n].date, to: monthly[i].date };
  }
  return worst;
}
function underwater(monthly) {
  let peak = -Infinity;
  let peakAt = null;
  let inUnder = false;
  let longest = { months: 0, from: null, to: null };
  let current = { months: 0, from: null, to: null };
  for (const m of monthly) {
    if (m.unitValue >= peak) {
      peak = m.unitValue;
      peakAt = m.date;
      if (inUnder && current.months > longest.months) longest = { ...current };
      inUnder = false;
      current = { months: 0, from: null, to: null };
    } else {
      if (!inUnder) {
        inUnder = true;
        current = { months: 0, from: m.date, to: m.date };
      }
      current.months += 1;
      current.to = m.date;
      if (current.months > longest.months) longest = { ...current };
    }
  }
  return { longestUnderwaterMonths: longest.months, from: longest.from, to: longest.to, lastPeak: peakAt };
}
function summarize(id, sim, meta) {
  const monthly = sim.monthly;
  const m0 = monthly[0];
  const m1 = monthly[monthly.length - 1];
  const yearsMonthly = Math.max(daysBetween(m0.date, m1.date) / 365.25, 1 / 365.25);
  const cagrRaw = ((m1.unitValue / m0.unitValue) ** (1 / yearsMonthly) - 1) * 100;
  const cagr = round(cagrRaw, 2);
  const rs = riskStats(monthly);
  const meanValue = monthly.reduce((s, m) => s + (m.value || 0), 0) / Math.max(1, monthly.length);
  const afterTax = id === 'us-direct' ? sim.value - 0.22 * Math.max(0, sim.value - sim.contributed) : sim.value;
  const mdd = round(sim.mdd?.pct ?? null, 2);
  const w3 = rollingWorst(monthly, 36);
  const w5 = rollingWorst(monthly, 60);
  const uw = underwater(monthly);
  return {
    account: id,
    strategy: meta.strategy,
    rule: meta.rule || `band${meta.bandPp ?? MAIN_BAND}`,
    mode: meta.mode,
    costBps: meta.costBps,
    bandPp: meta.bandPp ?? null,
    years: round(sim.years, 2),
    window: { start: m0.date, end: m1.date },
    observations: monthly.length,
    returnIntervals: monthly.length - 1,
    contributed: round(sim.contributed, 0),
    value: round(sim.value, 0),
    afterTax: round(afterTax, 0),
    cagr,
    xirr: round(sim.irr, 2),
    mdd,
    mddPeak: sim.mdd?.peakDate ?? null,
    mddTrough: sim.mdd?.troughDate ?? null,
    recoveryMonths: sim.mdd?.recoveryMonths ?? null,
    vol: rs.volatility,
    sharpe: rs.sharpe,
    calmar: mdd ? round(cagr / Math.abs(mdd), 3) : null,
    worst3y: w3 ? w3.pct : null,
    worst3yWindow: w3 ? { from: w3.from, to: w3.to } : null,
    worst5y: w5 ? w5.pct : null,
    longestUnderwaterMonths: uw.longestUnderwaterMonths,
    turnover: round((sim.turnover / Math.max(1, meanValue) / Math.max(0.5, sim.years)) * 100, 1),
    turnoverAmount: round(sim.turnover, 0),
    turnoverOneWayApprox: round((sim.turnover / Math.max(1, meanValue) / Math.max(0.5, sim.years)) * 100 / 2, 1),
    trades: sim.trades,
    realizedTax: round(sim.realizedTax, 0),
    cycleCap: sim.cycleCap,
  };
}
function runSummary(id, strategy, opts) {
  const sim = runSim(id, strategy, opts);
  return { sim, summary: summarize(id, sim, { strategy, mode: opts.mode || 'dca', costBps: opts.costBps ?? 10, bandPp: opts.bandPp ?? MAIN_BAND, rule: opts.rule }) };
}
function monthlyReturns(monthly) {
  const out = [];
  for (let i = 1; i < monthly.length; i += 1) {
    out.push({ m: monthly[i].date.slice(0, 7), date: monthly[i].date, r: monthly[i].unitValue / monthly[i - 1].unitValue - 1 });
  }
  return out;
}

/* =================================================================== *
 * 4. 자체 시뮬레이터 — S1 분기 정기 리밸런싱용 (엔진과 동일 회계, 패리티 검증 통과 시만 사용)
 *    engine/backtest.js simulate 를 그대로 옮기고 '리밸런싱 예약 월(rebalanceMonths)' 조건만 추가.
 * =================================================================== */
function simulateCustom({ dates, prices, account, seasons = {}, config = {} }) {
  const round4 = (x, d = 4) => Math.round(x * 10 ** d) / 10 ** d;
  const {
    mode = 'dca',
    amount = 0,
    start = dates[0],
    end = dates[dates.length - 1],
    bandPp = 0,
    pause = null,
    fixedTargets = null,
    rebalanceMonths = null, // null = 매월, [3,6,9,12] = 분기
    collectStart = true,
  } = config;
  const costRate = (account.costBps ?? 0) / 10000;
  const taxRate = account.taxRate ?? 0;
  const lotSize = account.lotSize > 0 ? account.lotSize : 0;
  const annualCap = account.annualCap ?? null;
  const keys = account.keys;
  const cycleCapPct = config.cycleCapPct !== undefined ? config.cycleCapPct : account.limits?.cycleCap ?? null;
  const hasRoles = Boolean(account.roles && Object.keys(account.roles).length);
  const cycleCapLog = { capPct: cycleCapPct == null ? null : Number(cycleCapPct), months: 0, cappedMonths: 0, maxBefore: 0, maxAfter: 0, rolesMissing: cycleCapPct != null && !hasRoles };
  const applyCycleCap = (targets) => {
    if (cycleCapPct == null) return targets;
    const res = enforceCycleCap(targets, { roles: account.roles || {}, capPct: Number(cycleCapPct) });
    cycleCapLog.months += 1;
    cycleCapLog.maxBefore = Math.max(cycleCapLog.maxBefore, res.cycleBefore);
    cycleCapLog.maxAfter = Math.max(cycleCapLog.maxAfter, res.cycleAfter);
    if (res.capped) cycleCapLog.cappedMonths += 1;
    return res.targets;
  };
  let i0 = dates.findIndex((d) => d >= start);
  if (i0 < 0) i0 = dates.length - 1;
  let i1 = dates.length - 1;
  while (i1 > i0 && dates[i1] > end) i1 -= 1;

  const shares = Object.fromEntries(keys.map((k) => [k, 0]));
  const avgCost = Object.fromEntries(keys.map((k) => [k, 0]));
  let cash = 0;
  let contributed = 0;
  let units = 0;
  let unitValue = 1;
  let peakUnit = 1;
  let pausedUntilMonth = null;
  let pauseArmed = true;
  const pausePeriods = [];
  let pendingTarget = null;
  let trades = 0;
  let turnover = 0;
  let realizedTax = 0;
  const contributedByYear = {};
  const monthly = [];
  const dailyUnit = [];
  const dailyValue = [];
  const dailyContributed = [];
  const cashFlows = [];

  const monthOf = (iso) => String(iso).slice(0, 7);
  const yearOf = (iso) => Number(String(iso).slice(0, 4));
  const addMonths = (mk, n) => {
    const [y, m] = mk.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  };
  const priceAt = (k, i) => Number(prices[k]?.[i]) || 0;
  const portfolioValue = (i) => {
    let v = cash;
    for (const k of keys) v += shares[k] * priceAt(k, i);
    return v;
  };
  const targetsForMonth = (mk) => {
    if (fixedTargets) return fixedTargets;
    const season = seasons[mk];
    return account.targetsBySeason?.[season] || account.targetsBySeason?.summer || {};
  };
  const resolveTargets = (mk, i, monthEnd = false) => {
    const base = targetsForMonth(mk);
    if (typeof config.targetsTransform !== 'function') return applyCycleCap(base);
    const next = config.targetsTransform({ month: mk, date: dates[i], targets: base, unitValue, peakUnit, index: i, monthEnd });
    return applyCycleCap(next && typeof next === 'object' ? next : base);
  };
  const rebalance = (i, targets) => {
    const totalValue = portfolioValue(i);
    if (totalValue <= 0) return;
    const targetValue = {};
    for (const k of keys) targetValue[k] = (totalValue * (targets[k] || 0)) / 100;
    const sells = [];
    const buys = [];
    for (const k of keys) {
      const cur = shares[k] * priceAt(k, i);
      const diff = targetValue[k] - cur;
      if (Math.abs(diff) < (bandPp / 100) * totalValue) continue;
      if (diff < 0) sells.push({ k, diff });
      else buys.push({ k, diff });
    }
    for (const s of sells) {
      const price = priceAt(s.k, i);
      if (!(price > 0)) continue;
      const unit = lotSize > 0 ? lotSize : 1e-4;
      let qty = lotSize > 0 ? Math.floor(Math.abs(s.diff) / price / unit) * unit : Math.abs(s.diff) / price;
      qty = Math.min(shares[s.k], round4(qty, 4));
      if (qty <= 1e-9) continue;
      const proceeds = qty * price;
      const gain = proceeds - qty * avgCost[s.k];
      const tax = gain > 0 ? gain * taxRate : 0;
      shares[s.k] = round4(shares[s.k] - qty, 4);
      cash += proceeds - proceeds * costRate - tax;
      realizedTax += tax;
      turnover += proceeds;
      trades += 1;
    }
    for (const b of buys) {
      const price = priceAt(b.k, i);
      if (!(price > 0)) continue;
      const unit = lotSize > 0 ? lotSize : 1e-4;
      const affordableCash = cash / (1 + costRate);
      const want = Math.min(b.diff, affordableCash);
      if (want <= 0) continue;
      let qty = lotSize > 0 ? Math.floor(want / price / unit) * unit : want / price;
      qty = round4(qty, 4);
      if (qty <= 1e-9) continue;
      const cost = qty * price;
      const fee = cost * costRate;
      if (cost + fee > cash + 1e-9) continue;
      const prevCost = shares[b.k] * avgCost[b.k];
      shares[b.k] = round4(shares[b.k] + qty, 4);
      avgCost[b.k] = (prevCost + cost) / shares[b.k];
      cash -= cost + fee;
      turnover += cost;
      trades += 1;
    }
    for (let n = 0; n < 50; n += 1) {
      let bestK = null;
      let bestGap = 0;
      const tv = portfolioValue(i);
      for (const k of keys) {
        const gap = (tv * (targets[k] || 0)) / 100 - shares[k] * priceAt(k, i);
        if (gap > bestGap) {
          bestGap = gap;
          bestK = k;
        }
      }
      if (!bestK) break;
      const price = priceAt(bestK, i);
      const unit = lotSize > 0 ? lotSize : 1e-4;
      const cost = price * unit;
      if (!(price > 0) || cost <= 0 || cost * (1 + costRate) > cash) break;
      const prevCost = shares[bestK] * avgCost[bestK];
      shares[bestK] = round4(shares[bestK] + unit, 4);
      avgCost[bestK] = (prevCost + cost) / shares[bestK];
      cash -= cost * (1 + costRate);
      turnover += cost;
      trades += 1;
    }
  };
  const deployCash = (i, targets) => {
    if (cash <= 0) return;
    const rows = keys.map((k) => ({
      etf: k,
      price: priceAt(k, i),
      currentValue: shares[k] * priceAt(k, i),
      targetPct: targets[k] || 0,
    }));
    const plan = planContribution({ rows, amount: cash / (1 + costRate), lotSize });
    for (const b of plan.buys) {
      const cost = b.qty * b.price;
      const fee = cost * costRate;
      if (cost + fee > cash + 1e-9) continue;
      const prevCost = shares[b.etf] * avgCost[b.etf];
      shares[b.etf] = round4(shares[b.etf] + b.qty, 4);
      avgCost[b.etf] = (prevCost + cost) / shares[b.etf];
      cash -= cost + fee;
      turnover += cost;
      trades += 1;
    }
  };
  const contributeUnits = (add) => {
    if (!(add > 0)) return;
    if (!(unitValue > 0)) unitValue = 1;
    units += add / unitValue;
  };
  const checkPause = (mk) => {
    if (!pause || !pause.enabled) return;
    if (pausedUntilMonth && mk >= pausedUntilMonth) pausedUntilMonth = null;
    if (pausedUntilMonth) return;
    if (!pauseArmed) {
      if (unitValue >= peakUnit - 1e-12) pauseArmed = true;
      return;
    }
    const dd = peakUnit > 0 ? unitValue / peakUnit - 1 : 0;
    if (dd <= -(pause.triggerDrawdownPct ?? 15) / 100) {
      pausedUntilMonth = addMonths(mk, 1 + (pause.durationMonths ?? 12));
      pauseArmed = false;
      pausePeriods.push({ from: addMonths(mk, 1), to: pausedUntilMonth, drawdownPct: round4(dd * 100, 1) });
    }
  };
  const isRebMonth = (mk) => !rebalanceMonths || rebalanceMonths.includes(Number(String(mk).slice(5, 7)));

  for (let i = i0; i <= i1; i += 1) {
    const date = dates[i];
    const mk = monthOf(date);
    const prevMk = i > i0 ? monthOf(dates[i - 1]) : null;
    const nextMk = i < i1 ? monthOf(dates[i + 1]) : null;
    const firstOfMonth = prevMk !== mk;
    const lastOfMonth = nextMk !== mk;

    if (pendingTarget) {
      rebalance(i, pendingTarget);
      pendingTarget = null;
    }
    const paused = pausedUntilMonth && mk < pausedUntilMonth;
    if (i === i0 && mode === 'lump') {
      contributed += amount;
      cash += amount;
      contributedByYear[yearOf(date)] = (contributedByYear[yearOf(date)] || 0) + amount;
      contributeUnits(amount);
      cashFlows.push({ date, amount });
      deployCash(i, resolveTargets(mk, i));
    } else if (mode === 'dca' && firstOfMonth && !paused) {
      let add = amount;
      if (annualCap) {
        const y = yearOf(date);
        const used = contributedByYear[y] || 0;
        add = Math.max(0, Math.min(amount, annualCap - used));
      }
      if (add > 0) {
        contributed += add;
        cash += add;
        contributedByYear[yearOf(date)] = (contributedByYear[yearOf(date)] || 0) + add;
        contributeUnits(add);
        cashFlows.push({ date, amount: add });
        deployCash(i, resolveTargets(mk, i));
      }
    }
    const value = portfolioValue(i);
    if (units <= 0) {
      units = 1;
      unitValue = 1;
    } else {
      unitValue = value / units;
    }
    peakUnit = Math.max(peakUnit, unitValue);
    dailyValue.push(round4(value, 2));
    dailyContributed.push(round4(contributed, 2));
    dailyUnit.push(round4(unitValue, 6));

    if (lastOfMonth) {
      if (isRebMonth(mk)) pendingTarget = resolveTargets(mk, i, true);
      monthly.push({
        date,
        month: mk,
        contributed: round4(contributed, 2),
        value: round4(value, 2),
        cash: round4(cash, 2),
        unitValue: round4(unitValue, 6),
        season: seasons[mk] || null,
      });
      checkPause(mk);
    }
  }
  const lastValue = dailyValue.length ? dailyValue[dailyValue.length - 1] : 0;
  const finalUnit = dailyUnit.length ? dailyUnit[dailyUnit.length - 1] : 1;
  const years = Math.max(daysBetween(dates[i0], dates[i1]) / 365.25, 1 / 365.25);
  /* MDD: 엔진과 같은 maxDrawdown 함수를 쓰기 위해 여기서는 dailyUnit 그대로 반환하고 요약에서 계산 */
  return {
    start: dates[i0],
    end: dates[i1],
    years: round4(years, 3),
    contributed: round4(contributed, 2),
    value: round4(lastValue, 2),
    finance: round4(lastValue - contributed, 2),
    pnl: round4(lastValue - contributed, 2),
    pnlPct: contributed > 0 ? round4((lastValue / contributed - 1) * 100, 2) : null,
    unitValue: round4(finalUnit, 6),
    twrTotal: round4((finalUnit - 1) * 100, 2),
    irr: contributed > 0 ? irrFromFlows(cashFlows, lastValue, dates[i1]) : null,
    monthly,
    dailyUnit,
    dailyValue,
    dailyContributed,
    datesUsed: { start: dates[i0], end: dates[i1] },
    contributionsByYear: contributedByYear,
    trades,
    turnover: round4(turnover, 2),
    realizedTax: round4(realizedTax, 2),
    pausePeriods,
    collectStart,
    cashFlows,
    cycleCap: cycleCapLog,
  };
}

/* =================================================================== *
 * 5. 33R 재현 패리티 + 자체 시뮬레이터 패리티
 * =================================================================== */
function mddOf(dailyUnit, dates) {
  /* engine maxDrawdown 과 같은 산식 (backtest.js 와 동일) */
  let peak = dailyUnit[0];
  let peakIdx = 0;
  let best = { dd: 0, peakIdx: 0, troughIdx: 0 };
  for (let i = 1; i < dailyUnit.length; i += 1) {
    if (dailyUnit[i] > peak) {
      peak = dailyUnit[i];
      peakIdx = i;
    }
    const dd = peak > 0 ? dailyUnit[i] / peak - 1 : 0;
    if (dd < best.dd) best = { dd, peakIdx, troughIdx: i };
  }
  return { pct: round(best.dd * 100, 1), peakDate: dates[best.peakIdx] || null, troughDate: dates[best.troughIdx] || null };
}

const parity = { note: '사전 등록 §9 자체 정합성 검사' };
{
  const checks = [];
  for (const s of ['S0', 'SR', 'L0']) {
    const { summary } = runSummary('us-direct', s, { mode: 'dca', costBps: 10, bandPp: 1, rule: 'band1_ref' });
    const ref = R33.results['us-direct'].runs[s];
    const ok =
      summary.cagr === ref.cagr &&
      summary.mdd === ref.mdd &&
      summary.calmar === ref.calmar &&
      summary.turnover === ref.turnover &&
      summary.value === Math.round(ref.value) &&
      summary.afterTax === Math.round(ref.afterTax) &&
      summary.xirr === ref.irr &&
      summary.worst3y === ref.worst3y;
    checks.push({ strategy: s, ok, ours: { cagr: summary.cagr, xirr: summary.xirr, mdd: summary.mdd, calmar: summary.calmar, turnover: summary.turnover, value: summary.value, afterTax: summary.afterTax, worst3y: summary.worst3y }, r33: { cagr: ref.cagr, irr: ref.irr, mdd: ref.mdd, calmar: ref.calmar, turnover: ref.turnover, value: ref.value, afterTax: ref.afterTax, worst3y: ref.worst3y } });
  }
  parity.reproduce33R = { pass: checks.every((c) => c.ok), checks };
  if (!parity.reproduce33R.pass) throw new Error(`33R 재현 패리티 실패: ${JSON.stringify(checks)}`);

  /* 자체 시뮬레이터가 월별 밴드 모드에서 엔진과 완전히 같은지 */
  const A = BT.accounts['us-direct'];
  const acc = accountFor('us-direct', 10);
  const customChecks = [];
  for (const band of [1, 5]) {
    const engineSim = runSim('us-direct', 'S0', { mode: 'dca', costBps: 10, bandPp: band });
    const customSim = simulateCustom({
      dates: A.dates,
      prices: A.prices,
      account: acc,
      seasons: {},
      config: { mode: 'dca', amount: 1000, start: OOS.start, end: OOS.end, bandPp: band, pause: { enabled: false }, fixedTargets: MIX['us-direct'].S0, cycleCapPct: 30, rebalanceMonths: null },
    });
    const cMdd = mddOf(customSim.dailyUnit, A.dates.slice(A.dates.indexOf(customSim.start), A.dates.indexOf(customSim.end) + 1));
    const eMonth = engineSim.monthly.map((m) => m.unitValue);
    const cMonth = customSim.monthly.map((m) => m.unitValue);
    const maxDiff = Math.max(...eMonth.map((v, i) => Math.abs(v - cMonth[i])));
    const ok = customSim.value === engineSim.value && customSim.trades === engineSim.trades && cMdd.pct === engineSim.mdd.pct && maxDiff < 1e-9 && Math.abs(customSim.turnover - engineSim.turnover) < 0.02;
    customChecks.push({ band, ok, engine: { value: engineSim.value, trades: engineSim.trades, mdd: engineSim.mdd.pct, turnover: engineSim.turnover }, custom: { value: customSim.value, trades: customSim.trades, mdd: cMdd.pct, turnover: customSim.turnover, maxMonthlyUnitDiff: maxDiff } });
  }
  parity.customSimulator = { pass: customChecks.every((c) => c.ok), checks: customChecks };
  if (!parity.customSimulator.pass) throw new Error(`자체 시뮬레이터 패리티 실패: ${JSON.stringify(customChecks)}`);
}

/* =================================================================== *
 * 6. 국면 라벨 (사전 등록 §7-4)
 * =================================================================== */
function readFredMonthlyCsv(file) {
  if (!fs.existsSync(file)) throw new Error(`FRED 캐시 없음: ${file}`);
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  const m = new Map();
  for (let i = 1; i < lines.length; i += 1) {
    const [d, v] = lines[i].split(',');
    if (!d || v == null || v === '' || v === '.') continue;
    const num = Number(v);
    if (Number.isFinite(num)) m.set(d.trim().slice(0, 7), num);
  }
  return m;
}
const CPI_MONTHLY = readFredMonthlyCsv(path.join(ROOT, 'tools', '.cache', 'cycle', 'fred_CPILFESL.csv'));
const CPI_YOY = new Map();
for (const [m, v] of CPI_MONTHLY) {
  const prev = CPI_MONTHLY.get(monthAdd(m, -12));
  if (prev > 0) CPI_YOY.set(m, (v / prev - 1) * 100);
}
function buildRegimeLabels() {
  const label = {};
  const filterM = new Map(BT.filters.accounts['us-direct'].months.map((x) => [x.m, x]));
  const A = BT.accounts['us-direct'];
  const spy = A.prices['SPY'];
  const me = new Map();
  A.dates.forEach((d, i) => me.set(d.slice(0, 7), i)); // 그 달 마지막 거래일 인덱스
  const months = [...me.keys()].sort();
  const spyM = {};
  for (const m of months) spyM[m] = spy[me.get(m)];
  const cpiKeys = [...CPI_YOY.keys()].sort();
  const cpiYoYAt = (mk) => {
    if (CPI_YOY.has(mk)) return CPI_YOY.get(mk);
    /* 공백은 직전 값 유지 */
    const prev = cpiKeys.filter((k) => k <= mk).pop();
    return prev ? CPI_YOY.get(prev) : null;
  };
  for (let i = 12; i < months.length; i += 1) {
    const m = months[i];
    if (m < '2016-02') continue;
    const fm = filterM.get(m);
    const fmPrev = filterM.get(monthAdd(m, -12));
    let rate = null;
    if (fm && fmPrev && Number.isFinite(fm.t) && Number.isFinite(fmPrev.t)) rate = fm.t - fmPrev.t > 0 ? 'up' : 'down';
    const yoy = cpiYoYAt(m);
    const inflation = yoy == null ? null : yoy >= 2.5 ? 'high' : 'low';
    const prevSpy = spyM[monthAdd(m, -1)];
    const curSpy = spyM[m];
    let spyRet = null;
    if (prevSpy > 0 && curSpy > 0) spyRet = curSpy / prevSpy - 1;
    const crash = spyRet != null ? spyRet <= -0.05 : null;
    const spy12b = spyM[monthAdd(m, -12)];
    let sideways = null;
    if (spy12b > 0 && curSpy > 0) {
      const r12 = curSpy / spy12b - 1;
      sideways = r12 >= -0.05 && r12 <= 0.05;
    }
    label[m] = { rate, rateChange: fm && fmPrev ? round(fm.t - fmPrev.t, 2) : null, inflation, cpiYoY: yoy == null ? null : round(yoy, 2), spyRet: spyRet == null ? null : round(spyRet * 100, 2), crash, sideways };
  }
  return label;
}
const REGIME_LABELS = buildRegimeLabels();

function regimeStats(id, retsByStrategy) {
  const buckets = {
    rate_up: (L) => L.rate === 'up',
    rate_down: (L) => L.rate === 'down',
    inflation_high: (L) => L.inflation === 'high',
    inflation_low: (L) => L.inflation === 'low',
    crash: (L) => L.crash === true,
    crash_other: (L) => L.crash === false,
    sideways: (L) => L.sideways === true,
    sideways_other: (L) => L.sideways === false,
  };
  const out = {};
  const strats = Object.keys(retsByStrategy);
  const base = retsByStrategy.L0;
  for (const [key, pred] of Object.entries(buckets)) {
    const idx = [];
    for (let i = 0; i < base.length; i += 1) {
      const L = REGIME_LABELS[base[i].m];
      if (L && pred(L)) idx.push(i);
    }
    const mean = (arr) => (idx.length ? idx.reduce((s, i) => s + arr[i].r, 0) / idx.length * 100 : null);
    const means = {};
    for (const s of strats) means[s] = round(mean(retsByStrategy[s]), 3);
    const diff = {};
    for (const s of strats) if (s !== 'L0' && means[s] != null && means.L0 != null) diff[s] = round(means[s] - means.L0, 3);
    out[key] = { months: idx.length, meanMonthlyPct: means, diffVsL0PpPerMonth: diff };
  }
  out.note = '월평균 수익률(단위가치 월간 수익률 평균 ×100) · 차이는 후보−L0(%p/월) · 진단용(판정 미사용)';
  out.definitions = {
    rate_up: '미국 10년 금리(filters.accounts.us-direct.months[].t) 12개월 변화 > 0',
    inflation_high: '근원 CPI YoY(CPILFESL, 월별 전년동월비, 공백 직전 값 유지) ≥ 2.5%',
    crash: 'S&P 500(SPY) 월간 수익률 ≤ −5.0%',
    sideways: 'S&P 500 직전 12개월 누적수익률 −5.0%~+5.0%',
  };
  return out;
}

/* =================================================================== *
 * 7. 블록 부트스트랩 (12개월 이동 블록, 2,000회, 시드 3501)
 * =================================================================== */
function mulberry32(a) {
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function blockBootstrap(candRets, l0Rets) {
  const n = candRets.length;
  const rand = mulberry32(BOOT.seed);
  const diffs = [];
  for (let b = 0; b < BOOT.reps; b += 1) {
    let pa = 1;
    let pb = 1;
    let len = 0;
    while (len < n) {
      const st = Math.floor(rand() * (n - BOOT.block + 1));
      for (let j = 0; j < BOOT.block && len < n; j += 1) {
        pa *= 1 + candRets[st + j];
        pb *= 1 + l0Rets[st + j];
        len += 1;
      }
    }
    const annA = pa ** (12 / n) - 1;
    const annB = pb ** (12 / n) - 1;
    diffs.push((annA - annB) * 100);
  }
  diffs.sort((x, y) => x - y);
  const q = (p) => diffs[Math.min(diffs.length - 1, Math.max(0, Math.floor(p * (diffs.length - 1))))];
  return { blockMonths: BOOT.block, reps: BOOT.reps, seed: BOOT.seed, ci95: [round(q(0.025), 2), round(q(0.975), 2)], medianPp: round(q(0.5), 2), note: '월간 수익률 쌍의 12개월 이동 블록 복원추출 — 131개월 연환산 성장률 차이(후보−L0, %p)의 2.5·50·97.5백분위. 통계적 유의성 주장 아님.' };
}

/* =================================================================== *
 * 8. 전환비용 (사전 등록 §8)
 * =================================================================== */
function switchingCostFor(id, strategy) {
  const A = BT.accounts[id];
  const keysLE = Object.keys(LEGACY).filter((k) => k <= '2026-12').sort();
  const season = LEGACY[keysLE[keysLE.length - 1]] || 'summer';
  const wL0 = A.targetsBySeason[season];
  const wNew = strategy === 'SR' ? riskMatchedMix(id, ALPHA[id]) : staticFor(id);
  let sellPct = 0;
  let buyPct = 0;
  for (const k of A.keys) {
    const d = (wL0[k] || 0) - (wNew[k] || 0);
    if (d > 0) sellPct += d;
    else buyPct += -d;
  }
  const tradeCost = {};
  for (const c of COSTS) tradeCost[c] = round(((sellPct + buyPct) * c) / 10000, 3); // %p (평가액 대비)
  const taxPct = {};
  for (const g of [0, 0.3, 0.5]) {
    taxPct[`${Math.round(g * 100)}%`] = round(id === 'us-direct' ? 0.22 * g * sellPct : 0, 3);
  }
  const total = {};
  for (const c of COSTS) total[`${c}bp_gain30`] = round(tradeCost[c] + taxPct['30%'], 3);
  const unit = id === 'us-direct' ? 100000 : 10000000;
  const amountExample = {};
  for (const c of COSTS) amountExample[`${c}bp_gain30`] = round((total[`${c}bp_gain30`] / 100) * unit, 0);
  return {
    l0Season: season,
    sellPct: round(sellPct, 2),
    buyPct: round(buyPct, 2),
    tradingCostPct: Object.fromEntries(Object.entries(tradeCost).map(([k, v]) => [k, v])),
    taxPctByGainAssumption: taxPct,
    totalOneTimePct: total,
    exampleAmount: { unitCurrency: id === 'us-direct' ? 'USD' : 'KRW', unit, amountByCost: amountExample },
    note: '2026-12-15 기준 L0 최신 국면 목표비중 → 후보 고정비중 1회 리밸런싱 가정. 거래비용=(매도+매수)×bp. 세금=미국 직투만 22%×매도분 미실현차익률(기본 30%, 민감도 0/50%). 1회성 비용은 CAGR·XIRR에 넣지 않음.',
  };
}

/* =================================================================== *
 * 9. 본 평가
 * =================================================================== */
const out = {
  round: '35R P0 동일 조건 전환 검증',
  generatedAt: new Date().toISOString(),
  preregistration: {
    doc: 'docs/r35-preregistration.md',
    commit: 'ee7b1eb',
    note: '규칙(허용 낙폭·후보·주 규칙·평가 조건·목적함수·P1~P8·실패 처리·검증 항목)은 이 커밋 이후 바꾸지 않았다.',
    mainBandPp: MAIN_BAND,
    allowedMddPct: ALLOWED_MDD,
    promotionMarginPp: MARGIN_PP,
    tailMarginPp: TAIL_MARGIN_PP,
    turnoverCapPct: TURNOVER_CAP,
    alpha: ALPHA,
  },
  conditions: {
    data: `data/backtest.json (builtAt ${BT.meta?.builtAt || '?'}) · 월말 판정 → 다음 거래일 종가 체결 · 신규 적립금 우선 배분`,
    period: { evaluation: OOS, observations: 132, returnIntervals: 131, label: '2016~2026 은 역사적 탐색·재검증(표본외 아님) · 2026-12 는 12/15 부분월 · 미국 강세·원화 약세 레짐 상한' },
    costsBps: COSTS,
    dcaAmount: DCA_AMOUNT,
    lumpAmount: LUMP_AMOUNT,
    cycleCap: CAP,
    tax: '미국 직투 매도 실현차익 22% 즉시 과세 + 표의 세후는 평가액−22%×max(0,평가액−납입액) 청산 가정(보수적) · ISA 과세이연',
    candidates: 'S0=Static Mix 100%(4계절 단순평균) · SR=위험대응 Static(α 33R 학습 MDD 일치 고정: us-direct 0.69, us-isa 0.72) · L0=legacy-excel(macro.seasons)',
    mainRule: 'R-main = S2 허용편차 밴드 ±5%p (월 점검, 밴드 초과 자산만 목표 복귀, 신규 적립금은 매도 없이 목표 부족분에 우선 배분) — S0·SR·L0 동일',
    auxiliary: 'S1 분기 정기(3·6·9·12월 말, 밴드 없음), S2′ ±3%p, S2″ ±7%p, 참고 밴드 1%p(33R 재현) — 판정 미사용',
    dsr: '34R B항에 따라 35R 승격 판정에서 DSR 제외. 새 파라미터 탐색 없음(N=147 유지)',
  },
  parity,
  candidates: Object.fromEntries(ACCOUNTS.map((id) => [id, {
    currency: BT.accounts[id].currency,
    S0: Object.fromEntries(Object.entries(MIX[id].S0).map(([k, v]) => [k, round(v, 3)])),
    ...(MIX[id].SR ? { SR: Object.fromEntries(Object.entries(MIX[id].SR).map(([k, v]) => [k, round(v, 3)])), alpha: ALPHA[id] } : {}),
    L0: { seasonLatest: LEGACY[Object.keys(LEGACY).filter((k) => k <= '2026-12').sort().pop()], weightsBySeason: BT.accounts[id].targetsBySeason },
  }])),
  results: {},
};

const seriesStore = {}; // 보조: 월수익 배열(부트스트랩·국면) — out.seriesByAccount에 저장

for (const id of ACCOUNTS) {
  const strats = STRATEGIES(id);
  const rec = { id, currency: BT.accounts[id].currency, strategies: strats };
  const mainSims = {};
  rec.main = {};
  for (const s of strats) {
    const { sim, summary } = runSummary(id, s, { mode: 'dca', costBps: 10, bandPp: MAIN_BAND });
    mainSims[s] = sim;
    rec.main[s] = summary;
  }

  /* 월간 수익률 시계열(길이·날짜 일치 확인) */
  const rets = {};
  for (const s of strats) rets[s] = monthlyReturns(mainSims[s].monthly);
  const baseLen = rets.L0.length;
  for (const s of strats) {
    if (rets[s].length !== baseLen) throw new Error(`월간 수익률 길이 불일치 ${id}/${s}`);
    for (let i = 0; i < baseLen; i += 1) if (rets[s][i].m !== rets.L0[i].m) throw new Error(`월 라벨 불일치 ${id}/${s} ${rets[s][i].m} vs ${rets.L0[i].m}`);
  }
  seriesStore[id] = {
    months: rets.L0.map((x) => x.m),
    returns: Object.fromEntries(strats.map((s) => [s, rets[s].map((x) => round(x.r * 100, 4))])),
    unitValues: Object.fromEntries(strats.map((s) => [s, mainSims[s].monthly.map((m) => m.unitValue)])),
  };

  /* 거치식(10/25/50bp) */
  rec.lump = {};
  for (const c of COSTS) {
    rec.lump[c] = {};
    for (const s of strats) rec.lump[c][s] = runSummary(id, s, { mode: 'lump', costBps: c, bandPp: MAIN_BAND }).summary;
  }

  /* 비용 스트레스 DCA(10/25/50bp) — 10bp 는 main 재사용 */
  rec.costStress = {};
  for (const c of COSTS) {
    rec.costStress[c] = {};
    for (const s of strats) {
      rec.costStress[c][s] = c === 10 ? rec.main[s] : runSummary(id, s, { mode: 'dca', costBps: c, bandPp: MAIN_BAND }).summary;
    }
  }

  /* 롤링 3년·5년 창(전부 산출) */
  function rollingWindows(n) {
    const arr = {};
    for (const s of strats) {
      const uv = mainSims[s].monthly.map((m) => m.unitValue);
      const w = [];
      for (let i = n; i < uv.length; i += 1) w.push(round((uv[i] / uv[i - n] - 1) * 100, 2));
      arr[s] = w;
    }
    const sum = (a) => a.reduce((x, y) => x + y, 0);
    const stats = {};
    for (const s of strats) {
      const w = arr[s];
      const sorted = [...w].sort((a, b) => a - b);
      stats[s] = {
        count: w.length,
        min: sorted[0],
        p25: sorted[Math.floor(sorted.length * 0.25)],
        median: sorted[Math.floor(sorted.length * 0.5)],
        p75: sorted[Math.floor(sorted.length * 0.75)],
        max: sorted[sorted.length - 1],
        mean: round(sum(w) / w.length, 2),
      };
      if (s !== 'L0') {
        const beat = w.filter((v, i) => v > arr.L0[i]).length;
        stats[s].beatL0Pct = round((beat / w.length) * 100, 1);
      }
    }
    return { windowMonths: n, count: arr.L0.length, stats, windowsPct: arr };
  }
  rec.rolling = { w36: rollingWindows(36), w60: rollingWindows(60) };

  if (id === 'us-direct') {
    /* 보조 리밸런싱 규칙 — 판정 미사용 */
    rec.auxRules = {};
    for (const band of [3, 7]) {
      rec.auxRules[`band${band}`] = {};
      for (const s of strats) rec.auxRules[`band${band}`][s] = runSummary(id, s, { mode: 'dca', costBps: 10, bandPp: band, rule: `band${band}` }).summary;
    }
    /* S1 분기 정기 — 자체 시뮬레이터 */
    const A = BT.accounts[id];
    const acc10 = accountFor(id, 10);
    rec.auxRules.quarterlyS1 = {};
    for (const s of strats) {
      const cfg = { mode: 'dca', amount: DCA_AMOUNT[id], start: OOS.start, end: OOS.end, bandPp: 0, pause: { enabled: false }, cycleCapPct: CAP[id], rebalanceMonths: [3, 6, 9, 12] };
      let sim;
      if (s === 'L0') sim = simulateCustom({ dates: A.dates, prices: A.prices, account: acc10, seasons: LEGACY, config: cfg });
      else sim = simulateCustom({ dates: A.dates, prices: A.prices, account: acc10, seasons: {}, config: { ...cfg, fixedTargets: MIX[id][s] } });
      const datesUsed = A.dates.slice(A.dates.indexOf(sim.start), A.dates.indexOf(sim.end) + 1);
      sim.mdd = mddOf(sim.dailyUnit, datesUsed);
      rec.auxRules.quarterlyS1[s] = summarize(id, sim, { strategy: s, mode: 'dca', costBps: 10, bandPp: 0, rule: 'quarterly_s1' });
    }
    /* α 주변값(0.64·0.74) — 강건성 확인용, 재선택 금지 */
    rec.auxRules.alphaNeighbors = {};
    for (const a of [0.64, 0.74]) {
      const sim = runSim(id, 'SR', { mode: 'dca', costBps: 10, bandPp: MAIN_BAND, alphaOverride: a });
      rec.auxRules.alphaNeighbors[String(a)] = summarize(id, sim, { strategy: 'SR', mode: 'dca', costBps: 10, bandPp: MAIN_BAND, rule: `alpha${a}` });
    }
    /* 다중 시작연도 2016~2022 — 판정 계좌 */
    rec.multiStart = {};
    for (const s of strats) rec.multiStart[s] = [];
    for (let y = 2016; y <= 2022; y += 1) {
      for (const s of strats) {
        const { summary } = runSummary(id, s, { mode: 'dca', costBps: 10, bandPp: MAIN_BAND, start: `${y}-01-01`, end: OOS.end });
        rec.multiStart[s].push({ startYear: y, cagr: summary.cagr, xirr: summary.xirr, mdd: summary.mdd, calmar: summary.calmar, worst3y: summary.worst3y });
      }
    }
  }

  /* 국면별(us-direct, us-isa) */
  if (id !== 'kospi-isa') rec.regimes = regimeStats(id, rets);

  /* 블록 부트스트랩(후보 vs L0) */
  rec.bootstrap = {};
  for (const s of strats) {
    if (s === 'L0') continue;
    rec.bootstrap[s] = blockBootstrap(rets[s].map((x) => x.r), rets.L0.map((x) => x.r));
  }

  /* 전환비용 */
  rec.switchingCost = {};
  for (const s of strats) {
    if (s === 'L0') continue;
    rec.switchingCost[s] = switchingCostFor(id, s);
  }

  out.results[id] = rec;
}

/* ---------- 승격 판정 P1~P8 (us-direct 기준, P8은 us-isa) ---------- */
function median(xs) {
  const a = [...xs].sort((x, y) => x - y);
  const n = a.length;
  return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
}
function evalChecks(id, s) {
  const rec = out.results[id];
  const cand = rec.main[s];
  const l0 = rec.main.L0;
  const eps = 1e-9;
  const checks = [];
  checks.push({ id: 'P1', label: 'CAGR ≥ L0 − 0.25%p & XIRR ≥ L0 − 0.25%p', cagrDiff: round(cand.cagr - l0.cagr, 2), xirrDiff: round(cand.xirr - l0.xirr, 2), pass: cand.cagr >= l0.cagr - MARGIN_PP - eps && cand.xirr >= l0.xirr - MARGIN_PP - eps });
  checks.push({ id: 'P2', label: '|MDD| ≤ 30.0%', mdd: cand.mdd, pass: Math.abs(cand.mdd) <= ALLOWED_MDD + eps });
  checks.push({ id: 'P3', label: 'Calmar ≥ L0 Calmar', cand: cand.calmar, l0: l0.calmar, pass: cand.calmar >= l0.calmar - eps });
  checks.push({ id: 'P4', label: '연 회전율(양방향) ≤ 50.0%', turnover: cand.turnover, pass: cand.turnover <= TURNOVER_CAP + eps });
  const c25 = rec.costStress['25'][s];
  const l25 = rec.costStress['25'].L0;
  const c50 = rec.costStress['50'][s];
  const l50 = rec.costStress['50'].L0;
  checks.push({ id: 'P5', label: '25bp·50bp 각각 CAGR ≥ L0 & XIRR ≥ L0', at25: { cagrDiff: round(c25.cagr - l25.cagr, 2), xirrDiff: round(c25.xirr - l25.xirr, 2) }, at50: { cagrDiff: round(c50.cagr - l50.cagr, 2), xirrDiff: round(c50.xirr - l50.xirr, 2) }, pass: c25.cagr >= l25.cagr - eps && c25.xirr >= l25.xirr - eps && c50.cagr >= l50.cagr - eps && c50.xirr >= l50.xirr - eps });
  checks.push({ id: 'P6', label: '최악 롤링 3년(누적) ≥ L0 − 1.0%p', cand: cand.worst3y, l0: l0.worst3y, diff: round(cand.worst3y - l0.worst3y, 1), pass: cand.worst3y >= l0.worst3y - TAIL_MARGIN_PP - eps });
  if (id === 'us-direct') {
    const ms = rec.multiStart;
    const cagrSeries = (k) => ms[k].map((x) => x.cagr);
    const medC = median(cagrSeries(s));
    const medL = median(cagrSeries('L0'));
    const diffs = ms[s].map((x, i) => round(x.cagr - ms.L0[i].cagr, 2));
    const worstDiff = Math.min(...diffs);
    checks.push({ id: 'P7', label: '다중 시작연도(2016~2022): 중위수 ≥ L0−0.25%p & 최악 연도 ≥ L0−1.0%p', medianCand: round(medC, 2), medianL0: round(medL, 2), perYearDiff: diffs, worstYearDiff: worstDiff, pass: medC >= medL - MARGIN_PP - eps && worstDiff >= -TAIL_MARGIN_PP - eps });
  }
  return checks;
}

const verdict = {};
for (const s of ['S0', 'SR']) {
  const directChecks = evalChecks('us-direct', s);
  /* P8: us-isa 보조 확인 */
  const isa = out.results['us-isa'];
  const isaCand = isa.main[s];
  const isaL0 = isa.main.L0;
  const p8 = { id: 'P8', label: 'us-isa: CAGR ≥ L0 − 0.25%p & |MDD| ≤ 30.0%', cagrDiff: round(isaCand.cagr - isaL0.cagr, 2), mdd: isaCand.mdd, pass: isaCand.cagr >= isaL0.cagr - MARGIN_PP - 1e-9 && Math.abs(isaCand.mdd) <= ALLOWED_MDD + 1e-9 };
  const all = [...directChecks, p8];
  const failed = all.filter((c) => !c.pass).map((c) => c.id);
  verdict[s] = {
    candidate: s,
    checks: all,
    directFailed: directChecks.filter((c) => !c.pass).map((c) => c.id),
    p8Pass: p8.pass,
    status: failed.length === 0 ? '승격 후보 충족' : '불합격',
    failed,
  };
}
const passed = ['S0', 'SR'].filter((s) => verdict[s].status === '승격 후보 충족');
let selected = null;
if (passed.length === 1) selected = passed[0];
else if (passed.length > 1) {
  /* 복수 통과 시: ① |MDD| 얕은 순 ② Calmar 높은 순 ③ 회전율 낮은 순 ④ XIRR 높은 순 */
  const rank = (s) => {
    const r = out.results['us-direct'].main[s];
    return { s, absMdd: Math.abs(r.mdd), calmar: r.calmar, turnover: r.turnover, xirr: r.xirr };
  };
  const order = passed.map(rank).sort((a, b) => a.absMdd - b.absMdd || b.calmar - a.calmar || a.turnover - b.turnover || b.xirr - a.xirr);
  selected = order[0].s;
}
out.verdict = {
  criterion: 'P1~P8 전부 충족 → 승격 후보. 복수 통과 시 ①|MDD| 얕은 순 ②Calmar 높은 순 ③회전율 낮은 순 ④XIRR 높은 순',
  candidates: verdict,
  passed,
  selectedCandidate: selected,
  conclusion: selected ? `승격 후보: ${selected}` : '승격 후보 없음 — 현행 L0 유지',
  nextStep: selected
    ? '35R 단톡방 5자 검수·사용자 확인 후 별도 라운드에서 실전 반영 여부 결정(이번 라운드 실전 비중·코드 불변, L0는 승격 후 섀도우 벤치마크)'
    : '현행 L0 유지 · 실전 변경 없음 · 새 가설은 새 라운드 사전 등록으로 분리',
  noRetroactive: '이 기준을 33R의 O1·O0 탈락 판정에 소급 적용하지 않는다(34R D항).',
};

out.seriesByAccount = seriesStore;
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));

/* ---------- 콘솔 요약 ---------- */
const fmt = (r) => `CAGR ${p2(r.cagr)}% · XIRR ${p2(r.xirr)}% · MDD ${p2(r.mdd)}% · Calmar ${r.calmar} · 회전 ${r.turnover}% · 최악3y ${p2(r.worst3y)}% · 최종 ${r.value} (세후 ${r.afterTax})`;
console.log('[패리티] 33R 재현:', parity.reproduce33R.pass, '· 자체 시뮬레이터:', parity.customSimulator.pass);
for (const id of ACCOUNTS) {
  const rec = out.results[id];
  console.log(`\n■ ${id} (${rec.main.L0.window.start} ~ ${rec.main.L0.window.end}) · 주 규칙 ±5%p 밴드 · DCA · 10bp`);
  for (const s of rec.strategies) console.log(`  ${s.padEnd(3)} ${fmt(rec.main[s])}`);
  console.log('  비용 25bp:', Object.fromEntries(rec.strategies.map((s) => [s, `${rec.costStress['25'][s].cagr}%/${rec.costStress['25'][s].xirr}%`])), '50bp:', Object.fromEntries(rec.strategies.map((s) => [s, `${rec.costStress['50'][s].cagr}%/${rec.costStress['50'][s].xirr}%`])));
  console.log('  거치식 10bp:', Object.fromEntries(rec.strategies.map((s) => [s, `XIRR ${rec.lump[10][s].xirr}% · MDD ${rec.lump[10][s].mdd}% · 최종 ${rec.lump[10][s].value}`])));
  if (rec.regimes) console.log('  국면별 차이(S0−L0 / SR−L0, %p/월):', JSON.stringify(Object.fromEntries(Object.entries(rec.regimes).filter(([, v]) => v && v.diffVsL0PpPerMonth).map(([k, v]) => [k, `${v.months}개월 ${JSON.stringify(v.diffVsL0PpPerMonth)}`]))));
  if (rec.bootstrap) console.log('  부트스트랩 95% 구간(CAGR 차이):', JSON.stringify(Object.fromEntries(Object.entries(rec.bootstrap).map(([s, b]) => [s, b.ci95]))));
  if (rec.switchingCost) console.log('  전환비용(1회, 10bp·차익30%):', JSON.stringify(Object.fromEntries(Object.entries(rec.switchingCost).map(([s, v]) => [s, `${v.totalOneTimePct['10bp_gain30']}%p (매도 ${v.sellPct}%/매수 ${v.buyPct}%)`]))));
}
if (out.results['us-direct'].auxRules) {
  const ar = out.results['us-direct'].auxRules;
  console.log('\n[us-direct 보조 규칙]');
  for (const s of ['S0', 'SR', 'L0']) {
    if (!ar.band3[s]) continue;
    console.log(`  ${s}: ±3% ${ar.band3[s].cagr}% / 회전 ${ar.band3[s].turnover}% · ±7% ${ar.band7[s].cagr}% / 회전 ${ar.band7[s].turnover}% · 분기S1 ${ar.quarterlyS1[s].cagr}% / MDD ${ar.quarterlyS1[s].mdd}% / 회전 ${ar.quarterlyS1[s].turnover}%`);
  }
  console.log('  α 주변값 SR:', JSON.stringify(Object.fromEntries(Object.entries(ar.alphaNeighbors).map(([a, v]) => [a, `${v.cagr}% / ${v.mdd}% / ${v.calmar}`]))));
  console.log('  다중 시작연도 CAGR:', JSON.stringify(Object.fromEntries(['S0', 'SR', 'L0'].map((s) => [s, out.results['us-direct'].multiStart[s].map((x) => x.cagr)]))));
}
console.log('\n[판정]');
for (const s of ['S0', 'SR']) {
  const v = verdict[s];
  console.log(`  ${s}: ${v.status} (실패: ${v.failed.join(',') || '없음'}) · P1~P7 세부: ${v.checks.filter((c) => c.id !== 'P8').map((c) => `${c.id}:${c.pass ? '✓' : '✗'}`).join(' ')} · P8:${v.p8Pass ? '✓' : '✗'}`);
}
console.log(`  결론: ${out.verdict.conclusion} (선택: ${out.verdict.selectedCandidate || '없음'})`);
console.log(`\n→ ${path.relative(ROOT, OUT)}`);
