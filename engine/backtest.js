/**
 * macro-cycle-pwa / engine/backtest.js
 *
 * 실제 과거 데이터로 '지금 규칙'을 돌려보는 적립식 백테스트 엔진.
 *  - 입력: 일별 수정종가(배당 재투자) 배열 + 월별 국면 신호 + 계좌별 국면 배분
 *  - 출력: 납입액·평가금액·손익, IRR(내 적립 수익률), TWR(전략 자체 수익률),
 *          일별 단위가치 기준 MDD·회복 기간, 국면별 성과, 시작연도별 결과 범위
 *
 * 설계 원칙 (8라운드 합의)
 *  - look-ahead 차단: 국면 신호는 '직전 월까지 발표된' 거시지표로만 정한다(1개월 시차).
 *  - 체결: 월말 종가에 판정하고 다음 거래일 종가에 체결한다.
 *  - 비용·세금을 뺀다: 거래비용(bp), 미국 직투 매도 실현차익 세율, ISA 연 납입한도.
 *  - 배당은 수정종가에 이미 재투자되어 있다고 본다.
 *
 * 이 파일은 전부 순수 함수다(전역 상태·네트워크·Date.now 없음).
 */

import { planContribution, staticMix, enforceCycleCap } from './portfolio.js';

const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

export const SEASONS = ['winter', 'spring', 'summer', 'autumn'];
export const SEASON_LABELS = { winter: '겨울(침체)', spring: '봄(회복)', summer: '여름(확장)', autumn: '가을(둔화)' };

/* ------------------------------------------------------------------ *
 * 1. 거시 → 국면 (축약 규칙, 1개월 시차)
 * ------------------------------------------------------------------ */

/**
 * 실측 거시지표로 국면을 정하는 축약 규칙.
 *
 * 앱의 본 엔진은 10개 지표를 4축 연속점수로 합성한다. 백테스트는 그 10개 지표의
 * 과거 전체 시계열을 무료로 구할 수 없어, 같은 2×2(성장 수준 높음/낮음 × 개선/악화)
 * 발상만 실제 FRED 시계열로 재현한다. 규칙은 아래처럼 고정되어 있고 data/backtest.json
 * 의 meta.rules.regime 에 같은 문장이 기록된다.
 *
 *  growthYoY      : 산업생산(INDPRO) 전년동월비 %
 *  growthMomentum : 산업생산 3개월 변화 연율 %
 *  unemploymentChange : 실업률 3개월 변화(%p)
 *  oasLevel / oasChange : 미국 하이일드 스프레드(%)와 3개월 변화(%p)
 */
export function regimeFromMacro({ growthYoY, growthMomentum, unemploymentChange, oasLevel, oasChange }) {
  const levelHigh = Number.isFinite(growthYoY) ? growthYoY >= 1.0 : false;
  const improving = Number.isFinite(growthMomentum) ? growthMomentum > 0 : false;
  const laborWeak = Number.isFinite(unemploymentChange) ? unemploymentChange >= 0.3 : false;
  const creditStress =
    (Number.isFinite(oasLevel) && oasLevel >= 7.0) || (Number.isFinite(oasLevel) && oasLevel >= 5.5 && Number.isFinite(oasChange) && oasChange >= 0.75);

  let season;
  let why;
  if (creditStress) {
    season = 'winter';
    why = `신용 스트레스(하이일드 ${round(oasLevel, 1)}%, 3개월 ${oasChange >= 0 ? '+' : ''}${round(oasChange, 2)}%p)`;
  } else if (levelHigh) {
    if (improving && !laborWeak) {
      season = 'summer';
      why = '성장 수준 높음 + 개선';
    } else {
      season = 'autumn';
      why = laborWeak ? '성장 수준 높지만 고용 악화' : '성장 수준 높음 + 둔화';
    }
  } else {
    season = improving && !laborWeak ? 'spring' : 'winter';
    why = season === 'spring' ? '성장 수준 낮음 + 개선' : '성장 수준 낮음 + 악화';
  }
  return { season, levelHigh, improving, laborWeak, creditStress, why };
}

/* ------------------------------------------------------------------ *
 * 3. 시뮬레이션
 * ------------------------------------------------------------------ */

const monthOf = (iso) => String(iso).slice(0, 7);
const yearOf = (iso) => Number(String(iso).slice(0, 4));

function addMonths(monthKey, n) {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function daysBetween(a, b) {
  return (new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000;
}

/**
 * 적립식/일시불 시뮬레이션.
 *
 * dates   : 오름차순 ISO 날짜
 * prices  : { KEY: [가격...] } (dates 와 같은 길이, 수정종가)
 * account : { keys, targetsBySeason, costBps, taxRate, lotSize, annualCap }
 * seasons : { 'YYYY-MM': 'winter' ... } — 그 달에 적용할 국면(직전 월까지의 지표로 결정)
 * config  : { mode:'dca'|'lump', amount, start, end, bandPp, pause, fixedTargets }
 */
export function simulate({ dates, prices, account, seasons, config }) {
  const {
    mode = 'dca',
    amount = 0,
    start = dates[0],
    end = dates[dates.length - 1],
    bandPp = 1,
    pause = null,
    fixedTargets = null,
    collectStart = true,
  } = config;
  const costRate = (account.costBps ?? 0) / 10000;
  const taxRate = account.taxRate ?? 0;
  const lotSize = account.lotSize > 0 ? account.lotSize : 0;
  const annualCap = account.annualCap ?? null;
  const keys = account.keys;

  /* 31라운드 P0-③ — CYCLE 합계 상한(cycleCap) 강제.
   *  config.cycleCapPct 를 명시하면 그 값을, 없으면 계좌가 선언한 limits.cycleCap 을 쓴다.
   *  계좌가 limits 를 선언하지 않은 기존 데이터 경로(앱 백테스트·기존 테스트)는 cap=null 로 예전과 완전히 같다. */
  const cycleCapPct =
    config.cycleCapPct !== undefined ? config.cycleCapPct : account.limits?.cycleCap ?? null;
  const hasRoles = Boolean(account.roles && Object.keys(account.roles).length);
  const cycleCapLog = {
    capPct: cycleCapPct == null ? null : Number(cycleCapPct),
    months: 0,
    cappedMonths: 0,
    maxBefore: 0,
    maxAfter: 0,
    /* 상한은 선언했는데 역할(roles) 정보가 없으면 CYCLE 을 찾을 수 없어 강제할 수 없다 — 침묵하지 않고 표시한다. */
    rolesMissing: cycleCapPct != null && !hasRoles,
  };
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

  const values = Object.fromEntries(keys.map((k) => [k, 0]));
  const contributedByYear = {};
  const monthly = [];
  const dailyUnit = [];
  const dailyValue = [];
  const dailyContributed = [];
  /* C2 — IRR 은 '실제로 돈이 들어온 날'의 현금흐름으로 푼다.
   *  예전에는 월별 contributed 증분을 월말(monthly[i].date)에 넣어서,
   *  일시불이 시작일이 아니라 그 달 마지막 거래일에 납입된 것으로 계산됐다(IRR 과대·부호 역전). */
  const cashFlows = [];

  const priceAt = (k, i) => Number(prices[k]?.[i]) || 0;

  const portfolioValue = (i) => {
    let v = cash;
    for (const k of keys) v += shares[k] * priceAt(k, i);
    return v;
  };

  const targetsForMonth = (mk) => {
    if (fixedTargets) return fixedTargets;
    /* 2026-12-27(A3) — 빈 국면을 조용히 '여름'으로 바꾸어 계산하지 않는다.
     *  seasons 에 그 달 국면이 없으면 계산을 거부한다(국면 누락은 호출하는 쪽 입력 오류 — 원장 기록 전에 멈춘다). */
    const season = seasons[mk];
    if (!season) {
      throw new Error(`simulate: ${mk} 국면(seasons)이 없다 — 빈 국면을 '여름'으로 대신하지 않는다(입력 누락)`);
    }
    const targets = account.targetsBySeason?.[season];
    if (!targets) {
      throw new Error(`simulate: ${mk} 국면 '${season}' 의 목표비중(targetsBySeason)이 없다 — 다른 국면으로 대신하지 않는다`);
    }
    return targets;
  };

  /**
   * 18라운드 실험 훅 — 기본 동작은 건드리지 않는다.
   *  config.targetsTransform 이 없으면 지금까지와 완전히 같은 목표비중을 쓴다.
   *  있으면 월말 판정과 납입 배분 때 그 달의 상태(단위가치·고점)를 넘겨 목표비중을 바꿀 수 있다.
   *  C6(시장 리스크 상한)·C7(낙폭 상한)·C8(가을 장기채)을 백테스트에서만 켜기 위한 통로다.
   */
  const resolveTargets = (mk, i, monthEnd = false) => {
    const base = targetsForMonth(mk);
    if (typeof config.targetsTransform !== 'function') return applyCycleCap(base);
    const next = config.targetsTransform({ month: mk, date: dates[i], targets: base, unitValue, peakUnit, index: i, monthEnd });
    return applyCycleCap(next && typeof next === 'object' ? next : base);
  };

  /** 목표 비중으로 리밸런싱(밴드 넘는 것만, 매도 먼저). 체결가는 그날 종가. */
  const rebalance = (i, targets) => {
    const totalValue = portfolioValue(i);
    if (totalValue <= 0) return;
    const targetValue = {};
    for (const k of keys) targetValue[k] = (totalValue * (targets[k] || 0)) / 100;
    // 매도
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
      qty = Math.min(shares[s.k], round(qty, 4));
      if (qty <= 1e-9) continue;
      const proceeds = qty * price;
      const gain = proceeds - qty * avgCost[s.k];
      const tax = gain > 0 ? gain * taxRate : 0;
      shares[s.k] = round(shares[s.k] - qty, 4);
      cash += proceeds - proceeds * costRate - tax;
      realizedTax += tax;
      turnover += proceeds;
      trades += 1;
    }
    // 매수 (현금 한도)
    for (const b of buys) {
      const price = priceAt(b.k, i);
      if (!(price > 0)) continue;
      const unit = lotSize > 0 ? lotSize : 1e-4;
      const affordableCash = cash / (1 + costRate);
      const want = Math.min(b.diff, affordableCash);
      if (want <= 0) continue;
      let qty = lotSize > 0 ? Math.floor(want / price / unit) * unit : want / price;
      qty = round(qty, 4);
      if (qty <= 1e-9) continue;
      const cost = qty * price;
      const fee = cost * costRate;
      if (cost + fee > cash + 1e-9) continue;
      const prevCost = shares[b.k] * avgCost[b.k];
      shares[b.k] = round(shares[b.k] + qty, 4);
      avgCost[b.k] = (prevCost + cost) / shares[b.k];
      cash -= cost + fee;
      turnover += cost;
      trades += 1;
    }
    // 남은 현금으로 아직 목표에 못 미친 종목을 한 단위씩(밴드 무시, 현금 소진까지)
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
      shares[bestK] = round(shares[bestK] + unit, 4);
      avgCost[bestK] = (prevCost + cost) / shares[bestK];
      cash -= cost * (1 + costRate);
      turnover += cost;
      trades += 1;
    }
  };

  /** 추가 납입금을 매도 없이 배분(부족액 비율 → 한 단위씩). */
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
      shares[b.etf] = round(shares[b.etf] + b.qty, 4);
      avgCost[b.etf] = (prevCost + cost) / shares[b.etf];
      cash -= cost + fee;
      turnover += cost;
      trades += 1;
    }
  };

  /** 납입분만큼 단위를 발행한다(단위가치 = 평가금액/단위 → 납입이 수익률을 흔들지 않는다). */
  const contributeUnits = (add) => {
    if (!(add > 0)) return;
    if (!(unitValue > 0)) unitValue = 1;
    units += add / unitValue;
  };

  const checkPause = (mk, i) => {
    if (!pause || !pause.enabled) return;
    if (pausedUntilMonth && mk >= pausedUntilMonth) pausedUntilMonth = null;
    if (pausedUntilMonth) return;
    // 같은 하락 구간에서 1년을 쉬고 나면, 새 고점을 다시 만들기 전에는 또 멈추지 않는다(시나리오는 '1년 중단').
    if (!pauseArmed) {
      if (unitValue >= peakUnit - 1e-12) pauseArmed = true;
      return;
    }
    const dd = peakUnit > 0 ? unitValue / peakUnit - 1 : 0;
    if (dd <= -(pause.triggerDrawdownPct ?? 15) / 100) {
      pausedUntilMonth = addMonths(mk, 1 + (pause.durationMonths ?? 12));
      pauseArmed = false;
      pausePeriods.push({ from: addMonths(mk, 1), to: pausedUntilMonth, drawdownPct: round(dd * 100, 1) });
    }
  };

  for (let i = i0; i <= i1; i += 1) {
    const date = dates[i];
    const mk = monthOf(date);
    const prevMk = i > i0 ? monthOf(dates[i - 1]) : null;
    const nextMk = i < i1 ? monthOf(dates[i + 1]) : null;
    const firstOfMonth = prevMk !== mk;
    const lastOfMonth = nextMk !== mk;

    // 1) 전월 판정을 오늘 종가에 체결
    if (pendingTarget) {
      rebalance(i, pendingTarget);
      pendingTarget = null;
    }

    // 2) 납입(월초) — 일시불은 첫날 한 번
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

    // 3) 평가금액 → 단위가치
    const value = portfolioValue(i);
    if (units <= 0) {
      units = 1;
      unitValue = 1;
    } else {
      unitValue = value / units;
    }
    peakUnit = Math.max(peakUnit, unitValue);

    dailyValue.push(round(value, 2));
    dailyContributed.push(round(contributed, 2));
    dailyUnit.push(round(unitValue, 6));

    // 4) 월말: 이번 달 국면(직전 월까지의 지표로 결정됨)에 맞춰 다음 거래일 종가에 리밸런싱을 예약하고,
    //    납입중단 시나리오를 판정한다. 다음 달 국면은 아직 발표되지 않은 지표가 필요하므로 여기서 쓰지 않는다.
    if (lastOfMonth) {
      pendingTarget = resolveTargets(mk, i, true);
      monthly.push({
        date,
        month: mk,
        contributed: round(contributed, 2),
        value: round(value, 2),
        cash: round(cash, 2),
        unitValue: round(unitValue, 6),
        season: seasons[mk] || null,
      });
      checkPause(mk, i);
    }
  }

  const lastValue = dailyValue.length ? dailyValue[dailyValue.length - 1] : 0;
  const finalUnit = dailyUnit.length ? dailyUnit[dailyUnit.length - 1] : 1;
  const years = Math.max(daysBetween(dates[i0], dates[i1]) / 365.25, 1 / 365.25);

  /* MDD 산식 (3단계 7개안 ⑦ 검수 결과)
   *   MDD 는 평가금액(dailyValue) 이 아니라 **납입을 뺀 일별 기준가(dailyUnit = 단위가치/NAV)** 로 잰다.
   *   납입이 매달 들어오면 평가금액은 계속 커져서, 고점 대비 하락이 실제보다 얕게(과소) 계산된다.
   *   기준가는 납입액만큼 단위를 발행해 납입 시점 효과를 지운 값이라, 시장 하락만 남는다.
   *   이 계약은 tests/backtest.test.js 의 'MDD 는 납입 유입을 제외한 일별 기준가로 계산한다' 가 고정한다.
   */
  const mdd = maxDrawdown(dailyUnit, dates.slice(i0, i1 + 1));

  return {
    start: dates[i0],
    end: dates[i1],
    years: round(years, 3),
    contributed: round(contributed, 2),
    value: round(lastValue, 2),
    cash: round(cash, 2),
    pnl: round(lastValue - contributed, 2),
    pnlPct: contributed > 0 ? round((lastValue / contributed - 1) * 100, 2) : null,
    unitValue: round(finalUnit, 6),
    twrTotal: round((finalUnit - 1) * 100, 2),
    irr: contributed > 0 ? irrFromFlows(cashFlows, lastValue, dates[i1]) : null,
    mdd,
    lossVsContrib: maxLossVsContributed(dailyValue, dailyContributed, dates.slice(i0, i1 + 1)),
    monthly,
    dailyUnit,
    dailyValue,
    dailyContributed,
    datesUsed: { start: dates[i0], end: dates[i1] },
    contributionsByYear: contributedByYear,
    trades,
    turnover: round(turnover, 2),
    realizedTax: round(realizedTax, 2),
    pausePeriods,
    collectStart,
    cashFlows,
    cycleCap: cycleCapLog,
  };
}

/* ------------------------------------------------------------------ *
 * 4. 지표
 * ------------------------------------------------------------------ */

/**
 * 일별 기준가(= 단위가치/NAV, 납입 영향 제거) 기준 최대낙폭·회복 개월.
 * 평가금액 배열을 넣으면 납입 유입 때문에 낙폭이 과소계산되므로 절대 넘기지 않는다.
 */
export function maxDrawdown(series, dates = []) {
  if (!series || series.length === 0) return { pct: 0, peakDate: null, troughDate: null, recoveryMonths: null, recovered: true };
  let peak = series[0];
  let peakIdx = 0;
  let best = { dd: 0, peakIdx: 0, troughIdx: 0 };
  for (let i = 1; i < series.length; i += 1) {
    if (series[i] > peak) {
      peak = series[i];
      peakIdx = i;
    }
    const dd = peak > 0 ? series[i] / peak - 1 : 0;
    if (dd < best.dd) best = { dd, peakIdx, troughIdx: i };
  }
  let recoveryIdx = null;
  if (best.dd < 0) {
    const target = series[best.peakIdx];
    for (let i = best.troughIdx + 1; i < series.length; i += 1) {
      if (series[i] >= target) {
        recoveryIdx = i;
        break;
      }
    }
  }
  const recoveryMonths =
    best.dd < 0 && recoveryIdx != null && dates.length > recoveryIdx
      ? Math.round((daysBetween(dates[best.peakIdx], dates[recoveryIdx]) / 30.44) * 10) / 10
      : null;
  return {
    pct: round(best.dd * 100, 1),
    peakDate: dates[best.peakIdx] || null,
    troughDate: dates[best.troughIdx] || null,
    recoveryMonths,
    recovered: best.dd === 0 ? true : recoveryIdx != null,
  };
}

/** 평가금액이 누적 납입원금을 밑돈 최대 비율(내가 버틸 선). */
export function maxLossVsContributed(values, contributed, dates = []) {
  let worst = 0;
  let idx = -1;
  for (let i = 0; i < values.length; i += 1) {
    if (!(contributed[i] > 0)) continue;
    const r = values[i] / contributed[i] - 1;
    if (r < worst) {
      worst = r;
      idx = i;
    }
  }
  return { pct: round(worst * 100, 1), date: idx >= 0 ? dates[idx] || null : null };
}

/**
 * 실제 납입일 현금흐름 + 최종 평가액으로 IRR(연율)을 이분법으로 푼다.
 *  t=0 은 첫 납입일(일시불이면 매수일)이다. 납입은 음수, 최종 평가액은 양수.
 */
export function irrFromFlows(flows, finalValue, endDate) {
  if (!flows || flows.length === 0) return null;
  const t0 = flows[0].date;
  const series = flows
    .filter((f) => f.amount > 1e-9)
    .map((f) => ({ t: daysBetween(t0, f.date) / 365.25, amount: -f.amount }));
  if (!series.length) return null;
  const endT = daysBetween(t0, endDate) / 365.25;
  series.push({ t: Math.max(endT, 1 / 365.25), amount: finalValue });
  return solveIrr(series);
}

/** 월별 납입흐름 + 최종 평가액으로 IRR(연율)을 이분법으로 푼다(월 스냅숏만 있을 때 쓰는 보조 함수). */
export function irrFromMonthly(monthly, finalValue, startDate, endDate) {
  if (!monthly || monthly.length === 0) return null;
  const flows = [];
  let prev = 0;
  for (const m of monthly) {
    const add = m.contributed - prev;
    prev = m.contributed;
    if (add > 1e-9) flows.push({ t: daysBetween(startDate, m.date) / 365.25, amount: -add });
  }
  const endT = daysBetween(startDate, endDate) / 365.25;
  flows.push({ t: Math.max(endT, 1 / 365.25), amount: finalValue });
  return solveIrr(flows);
}

function solveIrr(flows) {
  const npv = (r) => flows.reduce((s, f) => s + f.amount / (1 + r) ** f.t, 0);
  let lo = -0.9999;
  let hi = 2.0;
  if (npv(lo) * npv(hi) > 0) {
    // 해가 구간 밖(예: 원금 전액 손실 직전) — 경계값을 돌려준다.
    return round((npv(lo) > 0 ? lo : hi) * 100, 2);
  }
  for (let n = 0; n < 200; n += 1) {
    const mid = (lo + hi) / 2;
    if (npv(lo) * npv(mid) <= 0) hi = mid;
    else lo = mid;
  }
  return round(((lo + hi) / 2) * 100, 2);
}

/** 월 단위가치 → 연율 변동성·샤프(무위험 0 가정). */
export function riskStats(monthly) {
  const rets = [];
  for (let i = 1; i < monthly.length; i += 1) {
    const a = monthly[i - 1].unitValue;
    const b = monthly[i].unitValue;
    if (a > 0) rets.push(b / a - 1);
  }
  if (rets.length < 2) return { volatility: null, sharpe: null };
  const mean = rets.reduce((s, r) => s + r, 0) / rets.length;
  const varr = rets.reduce((s, r) => s + (r - mean) ** 2, 0) / (rets.length - 1);
  const vol = Math.sqrt(varr) * Math.sqrt(12) * 100;
  const years = monthly.length / 12;
  const cagr = monthly.length > 1 && monthly[0].unitValue > 0 ? (monthly[monthly.length - 1].unitValue / monthly[0].unitValue) ** (1 / years) - 1 : null;
  return {
    volatility: round(vol, 1),
    sharpe: cagr != null && vol > 0 ? round((cagr * 100) / vol, 2) : null,
  };
}

/** 시작연도별 결과 — 같은 금액·같은 규칙으로 시작 시점만 바꾼다. */
export function startYearRanges({ dates, prices, account, seasons, config, horizons = [3, 5, 10] }) {
  const firstYear = yearOf(dates[0]);
  const lastYear = yearOf(dates[dates.length - 1]);
  const rows = [];
  const byHorizon = Object.fromEntries(horizons.map((h) => [h, []]));
  for (let y = firstYear; y <= lastYear; y += 1) {
    const start = `${y}-01-01`;
    if (start > config.end) break;
    const row = { year: y };
    for (const h of horizons) {
      const end = `${y + h}-01-01` <= config.end ? `${y + h}-01-01` : config.end;
      const years = daysBetween(start, end) / 365.25;
      if (years < h * 0.9) {
        row[`y${h}`] = null;
        continue;
      }
      const sim = simulate({ dates, prices, account, seasons, config: { ...config, start, end } });
      row[`y${h}`] = sim.irr;
      if (sim.irr != null) byHorizon[h].push(sim.irr);
    }
    rows.push(row);
  }
  const ranges = {};
  for (const h of horizons) {
    const arr = byHorizon[h].slice().sort((a, b) => a - b);
    ranges[`y${h}`] = arr.length
      ? { min: round(arr[0], 1), median: round(arr[Math.floor(arr.length / 2)], 1), max: round(arr[arr.length - 1], 1), n: arr.length }
      : null;
  }
  return { rows, ranges };
}

/* ------------------------------------------------------------------ *
 * 5. 전체 실행: 전략 + 혼합 벤치마크 + 지수
 * ------------------------------------------------------------------ */

/**
 * runBacktest — 화면이 한 번에 쓰는 진입점.
 *
 * series : { dates, prices, seasons }
 * account: { keys, targetsBySeason, costBps, taxRate, lotSize, annualCap }
 * indexKey: 100% 적립 비교용 지수 키(예: SPY, 069500)
 * config : { mode, amount, start, end, bandPp, pause, withStarts }
 */
export function runBacktest({ series, account, indexKey, config }) {
  const { dates, prices, seasons } = series;
  const base = { dates, prices, account, seasons, config };
  const strategy = simulate(base);

  /* 18라운드 — targetsTransform(C6·C7 상한)은 '전략'에만 건다.
   * 혼합 벤치마크와 지수는 같은 자산구성을 '필터 없이' 적립한 비교 대상이므로 상한을 걸면 비교가 왜곡된다. */
  const { targetsTransform, ...plainConfig } = config;
  const mix = staticMix(account.targetsBySeason);
  const benchmark = simulate({ ...base, config: { ...plainConfig, fixedTargets: mix, withStarts: false } });

  let index = null;
  if (indexKey && prices[indexKey]) {
    // 지수 적립은 계좌 종목이 아니라 지수 하나만 산다 → keys 에 지수를 넣은 별도 계좌로 돌린다.
    const indexAccount = {
      ...account,
      keys: [indexKey],
      targetsBySeason: Object.fromEntries(SEASONS.map((s) => [s, { [indexKey]: 100 }])),
      lotSize: 0,
      taxRate: 0,
      annualCap: null,
    };
    /* 지수 적립은 '전략'이 아니라 비교 지표다 — cycleCap 을 걸면 비교가 왜곡되므로 명시적으로 끈다. */
    index = simulate({ dates, prices, account: indexAccount, seasons, config: { ...plainConfig, cycleCapPct: null, fixedTargets: { [indexKey]: 100 }, withStarts: false } });
  }

  const monthly = strategy.monthly.map((m, i) => {
    const b = benchmark.monthly[i];
    const x = index ? index.monthly[i] : null;
    return {
      date: m.date,
      contributed: m.contributed,
      value: m.value,
      benchmark: b ? b.value : null,
      index: x ? x.value : null,
      season: m.season,
      unitValue: m.unitValue,
    };
  });

  const regime = regimeBreakdown(strategy, benchmark, index);
  const yearly = yearlyBreakdown(strategy, benchmark, index);
  const stats = riskStats(strategy.monthly);
  const benchStats = riskStats(benchmark.monthly);
  const idxStats = index ? riskStats(index.monthly) : null;
  const worst3y = rollingWorst(strategy.monthly, 36);
  const worst12m = rollingWorst(strategy.monthly, 12);
  const benchWorst3y = rollingWorst(benchmark.monthly, 36);
  const benchWorst12m = rollingWorst(benchmark.monthly, 12);
  const idxWorst3y = index ? rollingWorst(index.monthly, 36) : null;
  const idxWorst12m = index ? rollingWorst(index.monthly, 12) : null;

  let starts = null;
  if (config.withStarts !== false) {
    starts = startYearRanges({ dates, prices, account, seasons, config: { ...plainConfig, pause: plainConfig.pause } });
  }

  return {
    meta: {
      accountId: account.id || null,
      start: strategy.start,
      end: strategy.end,
      years: strategy.years,
      mode: config.mode,
      amount: config.amount,
      currency: account.currency || null,
      benchmarkMix: Object.fromEntries(Object.entries(mix).map(([k, v]) => [k, round(v, 2)])),
      pause: config.pause || null,
      annualCap: account.annualCap ?? null,
      costBps: account.costBps ?? 0,
      taxRate: account.taxRate ?? 0,
      /* 31라운드 P0-③ — CYCLE 상한이 실제로 얼마나 걸렸는지(백테스트 전용 기록). */
      cycleCap: strategy.cycleCap,
      cycleCapBench: benchmark.cycleCap,
      /* 18라운드 ④C9 — 이중 게이트(USD·KRW)는 일별 기준가(NAV)를 환율로 바꿔 다시 잰다. */
      nav: strategy.dailyUnit,
    },
    headline: {
      contributed: strategy.contributed,
      value: strategy.value,
      pnl: strategy.pnl,
      pnlPct: strategy.pnlPct,
      irr: strategy.irr,
      twrAnnual: strategy.irr != null && strategy.monthly.length ? twrAnnual(strategy) : null,
      twrTotal: strategy.twrTotal,
      mdd: strategy.mdd,
      lossVsContrib: strategy.lossVsContrib,
      volatility: stats.volatility,
      sharpe: stats.sharpe,
      worst3y,
      worst12m,
      bench: {
        contributed: benchmark.contributed,
        value: benchmark.value,
        pnl: benchmark.pnl,
        pnlPct: benchmark.pnlPct,
        irr: benchmark.irr,
        twrAnnual: twrAnnual(benchmark),
        mdd: benchmark.mdd,
        volatility: benchStats.volatility,
        worst3y: benchWorst3y,
        worst12m: benchWorst12m,
      },
      index: index
        ? {
            key: indexKey,
            contributed: index.contributed,
            value: index.value,
            pnl: index.pnl,
            pnlPct: index.pnlPct,
            irr: index.irr,
            twrAnnual: twrAnnual(index),
            mdd: index.mdd,
            volatility: idxStats.volatility,
            worst3y: idxWorst3y,
            worst12m: idxWorst12m,
          }
        : null,
      trades: strategy.trades,
      turnover: strategy.turnover,
      realizedTax: strategy.realizedTax,
      pausePeriods: strategy.pausePeriods,
    },
    monthly,
    yearly,
    regime,
    starts,
  };
}

function twrAnnual(strategy) {
  const m = strategy.monthly;
  if (m.length < 2) return null;
  const years = Math.max(daysBetween(m[0].date, m[m.length - 1].date) / 365.25, 1 / 365.25);
  const first = m[0].unitValue;
  const last = m[m.length - 1].unitValue;
  if (!(first > 0)) return null;
  return round(((last / first) ** (1 / years) - 1) * 100, 2);
}

function rollingWorst(monthly, months) {
  let worst = null;
  for (let i = months; i < monthly.length; i += 1) {
    const a = monthly[i - months].unitValue;
    const b = monthly[i].unitValue;
    if (!(a > 0)) continue;
    const r = (b / a - 1) * 100;
    if (!worst || r < worst.pct) worst = { pct: round(r, 1), from: monthly[i - months].date, to: monthly[i].date };
  }
  return worst;
}

function monthlyReturns(monthly) {
  const out = [];
  for (let i = 1; i < monthly.length; i += 1) {
    const a = monthly[i - 1].unitValue;
    if (!(a > 0)) continue;
    out.push({ month: monthly[i].date.slice(0, 7), season: monthly[i].season, r: monthly[i].unitValue / a - 1 });
  }
  return out;
}

function regimeBreakdown(strategy, benchmark, index) {
  const s = monthlyReturns(strategy.monthly);
  const bMap = Object.fromEntries(monthlyReturns(benchmark.monthly).map((x) => [x.month, x.r]));
  const iMap = index ? Object.fromEntries(monthlyReturns(index.monthly).map((x) => [x.month, x.r])) : {};
  const groups = {};
  for (const x of s) {
    if (!x.season) continue;
    const g = (groups[x.season] = groups[x.season] || { season: x.season, months: 0, sum: 0, benchSum: 0, indexSum: 0, worst: null, wins: 0, compared: 0 });
    g.months += 1;
    g.sum += x.r;
    g.benchSum += bMap[x.month] ?? 0;
    g.indexSum += iMap[x.month] ?? 0;
    if (x.r < (g.worst ?? 0)) g.worst = x.r;
    if (iMap[x.month] != null) {
      g.compared += 1;
      if (x.r > iMap[x.month]) g.wins += 1;
    }
  }
  return SEASONS.filter((k) => groups[k]).map((k) => {
    const g = groups[k];
    return {
      season: k,
      label: SEASON_LABELS[k],
      months: g.months,
      avg: round((g.sum / g.months) * 100, 2),
      benchAvg: round((g.benchSum / g.months) * 100, 2),
      indexAvg: g.compared ? round((g.indexSum / g.months) * 100, 2) : null,
      worst: round(g.worst * 100, 2),
      winRate: g.compared ? round((g.wins / g.compared) * 100, 0) : null,
    };
  });
}

function yearlyBreakdown(strategy, benchmark, index) {
  const byYear = {};
  const add = (sim, field) => {
    for (let i = 0; i < sim.monthly.length; i += 1) {
      const m = sim.monthly[i];
      const y = yearOf(m.date);
      const prev = i > 0 ? sim.monthly[i - 1] : null;
      const g = (byYear[y] = byYear[y] || { year: y });
      if (!prev || yearOf(prev.date) !== y) {
        g[`${field}Start`] = prev ? prev.unitValue : m.unitValue;
        g[`${field}ContribStart`] = prev ? prev.contributed : 0;
      }
      g[`${field}End`] = m.unitValue;
      g[`${field}Contrib`] = m.contributed;
      g[`${field}Value`] = m.value;
    }
  };
  add(strategy, 's');
  add(benchmark, 'b');
  if (index) add(index, 'i');
  return Object.values(byYear)
    .sort((a, b) => a.year - b.year)
    .map((g) => ({
      year: g.year,
      contributed: round((g.sContrib || 0) - (g.sContribStart || 0), 2),
      value: g.sValue,
      returnPct: g.sStart > 0 ? round((g.sEnd / g.sStart - 1) * 100, 1) : null,
      benchReturnPct: g.bStart > 0 ? round((g.bEnd / g.bStart - 1) * 100, 1) : null,
      indexReturnPct: g.iStart > 0 ? round((g.iEnd / g.iStart - 1) * 100, 1) : null,
    }));
}
