/**
 * engine/execution.js — 주문표를 매달 그대로 집행하는 실측기. 규칙은 여기에 없다.
 *
 * 무엇을 얼마나 사고팔지는 app/app.js 의 주문표 함수(buildHybridSellPlan) 한 곳에만 있다. 이 파일은 그 함수를 plan 으로 받아
 *  매달 첫 거래일 종가에 실행한다. 화면의 실측(tools/verify_hybrid_sell.mjs), 과최적화 검증(tools/validate_overfitting.mjs),
 *  전진 기록이 모두 이 고리를 쓰므로 주문표와 실측의 규칙이 다시 갈라질 수 없다.
 *
 * 바로잡은 계산 둘 (2026-12-28)
 *  - 현금이 수수료만큼 모자라면 그 주문을 통째로 건너뛰지 않는다. 살 수 있는 수량까지 줄인다.
 *    건너뛰던 판에서는 매도 없는 규칙의 직투 계좌에 32,032달러가 투자되지 않고 남았다.
 *  - 납입금의 지분은 그날 종가로 잰 (납입 전) 단위가치로 발행한다. 돈은 오늘 종가로 사는데 어제 단위가치로 발행하면,
 *    오른 날 넣은 돈이 그날 오름폭을 나눠 가져 원래 있던 돈의 수익률이 낮아진다. 매달 첫 거래일은 평균적으로 오르는 날이라
 *    시간가중 수익률이 연 0.05~0.08%p 낮게 나왔다. 평가금액과 세금은 그대로다.
 */
import { irrFromFlows, maxDrawdown } from './backtest.js';

const r4 = (x) => Math.round(x * 1e4) / 1e4;
const daysBetween = (a, b) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000;

/** 그해 순이익에 매기는 양도세(원). 공제를 넘은 만큼에만 붙는다. */
export const yearTax = (gainKrw, { exemptKrw, rate }) => rate * Math.max(0, gainKrw - exemptKrw);

/**
 * @param {object}   o
 * @param {string[]} o.dates
 * @param {object}   o.prices    { 종목: 종가[] }
 * @param {object}   o.account   { keys, costBps, lotSize }
 * @param {Function} o.plan      주문표 함수 — ({weights, rows, bandPp, contribution, cash, lotSize, fxRate, ytdRealizedGainKrw, …}) → { rows:[{etf, side, qty, …}] }
 * @param {object}   [o.planOpts] 주문표 함수에 그대로 넘기는 값(매도 규칙 · 계좌 정보 · 주식 상한)
 * @param {object}   o.weights   { 종목: 목표% }
 * @param {number}   o.amount    매달 넣는 돈(계좌 통화)
 * @param {object}   [o.tax]     과세 계좌만 { exemptKrw, rate }. 차익은 산 날·판 날 환율로 각각 바꾼 원화로 센다
 * @param {number[]} [o.fx]      원/달러(과세 달러 계좌)
 * @param {string[]} [o.stockKeys] 주식 합계를 잴 종목 · [o.coreKey] 코어 종목
 */
export function simulateOrders({ dates, prices, account, plan, planOpts = {}, weights, amount, bandPp = 5, tax = null, fx = null, stockKeys = [], coreKey = null, start = null, end = null }) {
  const { keys } = account;
  const cost = (account.costBps ?? 0) / 10000;
  const lotSize = account.lotSize > 0 ? account.lotSize : 0;
  const unit = lotSize || 1e-4;
  let i0 = start ? dates.findIndex((d) => d >= start) : 0;
  if (i0 < 0) i0 = dates.length - 1;
  let i1 = dates.length - 1;
  while (end && i1 > i0 && dates[i1] > end) i1 -= 1;

  const zero = () => Object.fromEntries(keys.map((k) => [k, 0]));
  const qty = zero();
  const avgCost = zero(); /* 1주당 취득가(계좌 통화) */
  const costKrw = zero(); /* 1주당 취득가(원) — 산 날 환율로 */
  let cash = 0;
  let units = 0;
  let ytdKrw = 0;
  const out = {
    dates: dates.slice(i0, i1 + 1), value: [], unit: [], contributed: [], stockPct: [], corePct: [], cash: [], flows: [], sellDates: [],
    totals: { contributed: 0, trades: 0, turnover: 0, sales: 0, soldValue: 0, realizedTax: 0, realizedTaxKrw: 0, realizedGain: 0, realizedLoss: 0, realizedGainKrw: 0, fxOnlyGainKrw: 0, shrunkOrders: 0 },
    /* 주문표가 팔지 못한 몫 — 공제 한도에 막힌 횟수 */
    held: { blockedCount: 0, blockedValueKrw: 0, cappedCount: 0, cappedDeferredKrw: 0, lossSellCount: 0 },
  };
  const t = out.totals;
  const px = (k, i) => Number(prices[k]?.[i]) || 0;
  const fxAt = (i) => (fx ? Number(fx[i]) : 1);
  const worth = (i) => cash + keys.reduce((s, k) => s + qty[k] * px(k, i), 0);

  for (let i = i0; i <= i1; i += 1) {
    const day = dates[i];
    const prev = i > i0 ? dates[i - 1] : null;
    if (prev && prev.slice(0, 4) !== day.slice(0, 4)) ytdKrw = 0;
    if (!prev || prev.slice(0, 7) !== day.slice(0, 7)) {
      const rate = fxAt(i);
      const before = worth(i);
      const p = plan({
        ...planOpts, weights, bandPp, lotSize, contribution: amount, cash, addCash: 0, fxRate: rate, ytdRealizedGainKrw: ytdKrw,
        rows: keys.map((k) => ({ etf: k, name: k, role: '', price: px(k, i), heldQty: qty[k], heldValue: qty[k] * px(k, i), avgCost: tax ? avgCost[k] : null, costKrw: tax ? costKrw[k] : null })),
      });
      units += amount / (units > 0 ? before / units : 1);
      cash += amount;
      t.contributed += amount;
      out.flows.push({ date: day, amount, before });

      for (const r of p.rows) {
        if (tax && r.sellHold && r.hybridPotentialQty > 0) { out.held.blockedCount += 1; out.held.blockedValueKrw += r.hybridPotentialQty * r.price * rate; }
        if (r.side !== '매도') continue;
        const q = Math.min(qty[r.etf], r.qty);
        if (!(q > 1e-9)) continue;
        const got = q * px(r.etf, i);
        const gain = got - q * avgCost[r.etf];
        let due = 0;
        if (tax) {
          const gainKrw = q * (px(r.etf, i) * rate - costKrw[r.etf]);
          const dueKrw = yearTax(ytdKrw + gainKrw, tax) - yearTax(ytdKrw, tax);
          ytdKrw += gainKrw;
          t.realizedGainKrw += gainKrw;
          t.realizedTaxKrw += dueKrw;
          t.fxOnlyGainKrw += gainKrw - gain * rate;
          due = dueKrw / rate;
          if (r.hybridPartialSell) { out.held.cappedCount += 1; out.held.cappedDeferredKrw += Math.max(0, r.hybridDeferredQty) * px(r.etf, i) * rate; }
          if (gainKrw <= 0) out.held.lossSellCount += 1;
        }
        qty[r.etf] = r4(qty[r.etf] - q);
        cash += got * (1 - cost) - due;
        t.realizedTax += due;
        if (gain > 0) t.realizedGain += gain; else t.realizedLoss -= gain;
        t.turnover += got; t.soldValue += got; t.trades += 1; t.sales += 1;
        if (out.sellDates.at(-1) !== day) out.sellDates.push(day);
      }

      for (const r of p.rows) {
        if (r.side !== '매수') continue;
        const price = px(r.etf, i);
        if (!(price > 0) || !(r.qty > 1e-9)) continue;
        /* 주문표는 수수료를 빼고 보여 준다. 현금이 그만큼 모자라면 살 수 있는 수량까지만 산다. */
        const q = Math.min(r.qty, r4(Math.floor((cash + 1e-9) / (price * (1 + cost)) / unit + 1e-9) * unit));
        if (q < r.qty - 1e-9) t.shrunkOrders += 1;
        if (!(q > 1e-9)) continue;
        const paid = q * price;
        const after = r4(qty[r.etf] + q);
        avgCost[r.etf] = (qty[r.etf] * avgCost[r.etf] + paid) / after;
        costKrw[r.etf] = (qty[r.etf] * costKrw[r.etf] + paid * rate) / after;
        qty[r.etf] = after;
        cash -= paid * (1 + cost);
        t.turnover += paid; t.trades += 1;
      }
    }
    const v = worth(i);
    out.value.push(v);
    out.unit.push(v / units);
    out.contributed.push(t.contributed);
    out.cash.push(cash);
    out.stockPct.push(v > 0 ? (stockKeys.reduce((s, k) => s + (qty[k] ?? 0) * px(k, i), 0) / v) * 100 : 0);
    out.corePct.push(coreKey && v > 0 ? ((qty[coreKey] * px(coreKey, i)) / v) * 100 : null);
  }

  /* 지금 모두 팔면 내는 양도세 — 올해 이미 실현한 몫과 합쳐 공제를 넘는 만큼 */
  const openGain = keys.reduce((s, k) => s + qty[k] * (px(k, i1) - avgCost[k]), 0);
  const openGainKrw = keys.reduce((s, k) => s + qty[k] * (px(k, i1) * fxAt(i1) - costKrw[k]), 0);
  const exitTax = tax ? (yearTax(ytdKrw + openGainKrw, tax) - yearTax(ytdKrw, tax)) / fxAt(i1) : 0;
  const last = out.value.at(-1);
  return {
    ...out,
    years: Math.max(daysBetween(dates[i0], dates[i1]), 1) / 365.25,
    holdings: { qty, avgCost, costKrw, cash, ytdRealizedGainKrw: ytdKrw },
    openGain, exitTax, afterTax: last - exitTax,
    irr: irrFromFlows(out.flows, last, dates[i1]),
    irrAfterTax: irrFromFlows(out.flows, last - exitTax, dates[i1]),
    mdd: maxDrawdown(out.unit, out.dates),
  };
}

/** 여러 계좌를 원화로 합친 단위가치 경로. runs = [{ run, fxByDate|null }] — 지분은 그날의 납입 전 평가액으로 발행한다. */
export function combineRuns(runs) {
  const days = [...new Set(runs.flatMap(({ run }) => run.dates))].sort();
  const acc = runs.map(({ run, fxByDate }) => ({
    fxByDate, fx: fxByDate ? null : 1, value: 0,
    at: new Map(run.dates.map((d, i) => [d, run.value[i]])),
    flow: new Map(run.flows.map((f) => [f.date, f])),
  }));
  let units = 0;
  let contributed = 0;
  const out = { dates: days, unit: [], value: [], contributed: [], flows: [] };
  for (const d of days) {
    let before = 0;
    let after = 0;
    let add = 0;
    for (const a of acc) {
      if (a.fxByDate?.has(d)) a.fx = a.fxByDate.get(d);
      if (a.at.has(d)) a.value = a.at.get(d);
      const f = a.flow.get(d);
      before += (f ? f.before : a.value) * (a.fx ?? 0);
      after += a.value * (a.fx ?? 0);
      add += (f ? f.amount : 0) * (a.fx ?? 0);
    }
    if (add > 0) {
      units += add / (units > 0 ? before / units : 1);
      contributed += add;
      out.flows.push({ date: d, amount: add });
    }
    out.unit.push(after / units);
    out.value.push(after);
    out.contributed.push(contributed);
  }
  return out;
}
