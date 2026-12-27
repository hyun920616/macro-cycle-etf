/**
 * tools/lib/shadow-simulate.mjs — 섀도우 기록 전용 시뮬레이터 (v34 재검수 P0-2)
 *
 * 왜 별도 파일인가
 *  - 기록기(36R·39R)는 **직전 확정 월 상태에서 다음 달만** 진행해야 한다(보유·현금·세무 원가·
 *    누적 성과·현금흐름 이월). 그러려면 시뮬레이터가 초기 상태를 받고 마지막 상태를 돌려줘야 한다.
 *  - 그런데 `engine/backtest.js` 는 **1번 탭 실전 엔진**이라 36R 사전 등록 이후 바뀌면 안 된다
 *    (tests/round36-shadow-record.test.js ⑦ 이 `git diff 6eb053b -- engine/*` 로 잠근다).
 *    그래서 실전 엔진은 한 줄도 건드리지 않고, 같은 계산을 하는 **섀도우 전용 사본**을 둔다.
 *
 * 원본과의 관계
 *  - 본문은 `engine/backtest.js` 의 simulate() 를 그대로 복사한 것이고, 차이는 세 가지뿐이다.
 *    ① `config.initialState` — 직전 확정 상태(보유·현금·평단·단위·현금흐름)에서 시작
 *    ② 반환값 `finalState` — 다음 달로 넘길 상태(원장에 불변 보존)
 *    ③ `config.segment` — 세그먼트 끝을 월말로 오인하지 않음(초기 상태 실행에서만 의미)
 *  - `initialState` 없이 부르면 원본과 **완전히 같은 결과**여야 하고, `tests/roadmap90-v34-p0.test.js` ⑦ 이
 *    실제 계좌 데이터로 원본 simulate() 와 월별 단위가치·평가금액·납입·회전율을 대조한다.
 *  - 원본이 바뀌면 이 사본도 맞춰야 한다(테스트가 어긋남을 잡는다).
 */
import { planContribution, enforceCycleCap } from '../../engine/portfolio.js';
import { maxDrawdown, irrFromFlows, maxLossVsContributed } from '../../engine/backtest.js';

const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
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

export function shadowSimulate({ dates, prices, account, seasons, config }) {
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

  /* 직전 확정 월 상태에서 시작(없으면 원본과 동일하게 0 에서 시작). */
  const st = config.initialState ?? null;
  const shares = Object.fromEntries(keys.map((k) => [k, st ? Number(st.shares?.[k] ?? 0) : 0]));
  const avgCost = Object.fromEntries(keys.map((k) => [k, st ? Number(st.avgCost?.[k] ?? 0) : 0]));
  let cash = st ? Number(st.cash ?? 0) : 0;
  let contributed = st ? Number(st.contributed ?? 0) : 0;
  let units = st ? Number(st.units ?? 0) : 0;
  let unitValue = st ? Number(st.unitValueRaw ?? st.unitValue ?? 1) : 1;
  let peakUnit = st ? Number(st.peakUnit ?? 1) : 1;
  let pausedUntilMonth = null;
  let pauseArmed = true;
  const pausePeriods = [];
  let pendingTarget = st?.pendingTarget ?? null;
  let trades = st ? Number(st.trades ?? 0) : 0;
  let turnover = st ? Number(st.turnover ?? 0) : 0;
  let realizedTax = st ? Number(st.realizedTax ?? 0) : 0;

  const values = Object.fromEntries(keys.map((k) => [k, 0]));
  const contributedByYear = st?.contributedByYear ? { ...st.contributedByYear } : {};
  const monthly = [];
  const dailyUnit = [];
  const dailyValue = [];
  const dailyContributed = [];
  /* C2 — IRR 은 '실제로 돈이 들어온 날'의 현금흐름으로 푼다.
   *  예전에는 월별 contributed 증분을 월말(monthly[i].date)에 넣어서,
   *  일시불이 시작일이 아니라 그 달 마지막 거래일에 납입된 것으로 계산됐다(IRR 과대·부호 역전). */
  const cashFlows = st?.cashFlows ? st.cashFlows.map((f) => ({ ...f })) : [];

  const priceAt = (k, i) => Number(prices[k]?.[i]) || 0;

  const portfolioValue = (i) => {
    let v = cash;
    for (const k of keys) v += shares[k] * priceAt(k, i);
    return v;
  };

  const targetsForMonth = (mk) => {
    if (fixedTargets) return fixedTargets;
    /* 2026-12-27(A3) — engine/backtest.js 와 같은 규칙: 빈 국면을 '여름'으로 대신하지 않는다. */
    const season = seasons[mk];
    if (!season) throw new Error(`shadowSimulate: ${mk} 국면(seasons)이 없다 — 빈 국면을 '여름'으로 대신하지 않는다(입력 누락)`);
    const targets = account.targetsBySeason?.[season];
    if (!targets) throw new Error(`shadowSimulate: ${mk} 국면 '${season}' 의 목표비중(targetsBySeason)이 없다`);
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
    /* initialState 로 중간에서 시작하면 '직전 달'은 이어받은 상태의 날짜에서 가져온다(월초 납입 중복 방지). */
    const prevMk = i > i0 ? monthOf(dates[i - 1]) : st?.asOf ? monthOf(st.asOf) : null;
    /* 세그먼트(초기 상태 실행)는 '세그먼트 끝'을 월말로 오인하지 않는다 — 실제 다음 거래일로 판정. */
    const nextMk = st || config.segment ? (i + 1 < dates.length ? monthOf(dates[i + 1]) : null) : i < i1 ? monthOf(dates[i + 1]) : null;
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
    /* 다음 달 계산에 넘길 직전 상태(보유·현금·세무 원가·누적 성과·현금흐름). monthly 배열은 넣지 않는다. */
    finalState: {
      asOf: dates[i1],
      shares: { ...shares },
      avgCost: { ...avgCost },
      cash,
      units,
      unitValue: finalUnit,
      unitValueRaw: unitValue,
      peakUnit,
      contributed,
      contributedByYear: { ...contributedByYear },
      pendingTarget: pendingTarget ?? null,
      turnover,
      trades,
      realizedTax,
      cashFlows: cashFlows.map((f) => ({ ...f })),
      firstMonth: monthly[0] ? { date: monthly[0].date, unitValue: monthly[0].unitValue } : null,
    },
  };
}
