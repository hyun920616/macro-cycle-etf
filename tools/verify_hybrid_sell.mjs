#!/usr/bin/env node
/**
 * tools/verify_hybrid_sell.mjs — v48 하이브리드 매도 규칙(hybrid-sell-v1) 실측 재계산
 *
 * 왜 있나 (2026-12-27 Opus 5.6 평가 B1 · 사용자 확정)
 *  - 화면의 '전략 실측'(밴드 초과 시 매도)과 v45 주문표(buildAccrualPlan, 매도 없음)가 달랐다.
 *  - 사용자가 "한국 ISA는 밴드 초과 시 매도하고, 미국 직투는 연 250만원 공제 안에서만 매도하는
 *    절충안"으로 확정 → 그 규칙을 실제 과거 데이터로 다시 돌려 세 가지를 나란히 잰다.
 *      ① none   — 무매도(적립금 우선 배분만 · 밴드 매도·K75 상한 매도 없음)
 *      ② full   — 전 계좌 매도(기존 실측 AllStatic-Def10-K75 그대로 · 밴드 매도 + K75 주식 75% 상한)
 *      ③ hybrid — v48 주문 규칙: 적립금 우선 배분(1단계) 뒤 밴드 초과 시
 *                   · ISA(us-isa·kospi-isa): 목표 비중까지 매도(비과세·손익통산 계좌)
 *                   · 미국 직투(us-direct): 연 250만원 양도차익 기본공제 잔여액 안에서만 매도
 *                     (올해 기실현 양도손익 차감 · 손실 종목은 양도세 없음 → 손익통산으로 공제 여력 증가)
 *                   · 공제 한도를 넘는 매도분은 보류(적립금 우선 조정)
 *
 * 읽기 전용 도구다 — 어떤 원본 데이터·앱 파일도 여기서 바꾸지 않는다(--embed 는 예외: app.js 데이터 블록만).
 *
 * 실행:
 *   node tools/verify_hybrid_sell.mjs [--data=<path>] [--out=<json>] [--embed] [--quiet]
 *   기본 입력: /workspace/tmp/bt631/backtest-2026-12-19.json (2026-12-24 실측과 같은 동결 사본)
 *              없으면 data/backtest.json (종료일 2026-12-18 로 잘라 비교)
 *   기본 출력: audit/core45/hybrid-sell-measured.json
 *
 * 재현성 기준선(2026-12-24 bt_3acct_allstatic_k75_report.txt):
 *   full — TWR 10.79% · MDD −21.30%(전 기간) · −22.82%(2017~) · 한국 ISA −32.55% · 미국 직투 −36.17% · 회전율 7.2%
 *   none — TWR 10.80% · MDD −23.85%(전 기간) · −27.08%(2017~) · 한국 ISA −41.4% (Opus 리뷰 B1)
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { staticMix, planContribution, enforceCycleCap } from '../engine/portfolio.js';
import { applyRiskyCap } from '../engine/filters.js';
import { maxDrawdown, irrFromFlows, riskStats } from '../engine/backtest.js';

const ROOT = path.resolve(import.meta.dirname, '..');
/** 기록된 실측(audit/core45/hybrid-sell-measured.json)의 입력. 2026-12-19 자동 수집본이고 저장소 이력에 그대로 있다.
 *  예전에는 다른 컴퓨터의 임시 폴더를 가리켜, 여기서는 오늘 자료로 조용히 바뀌어 같은 숫자를 다시 만들 수 없었다. */
export const MEASURED_INPUT = { commit: 'c20bec6', file: 'data/backtest.json', sha256: 'f04c0728bd78cdd057ddd043ba0ae08ce5ce00d621d1e75eed52a80d11ee902c' };

export const HYBRID_SELL_VERSION = 'hybrid-sell-v1';
export const US_TAX_FREE_GAIN_KRW = 2500000;
export const US_CAPITAL_GAINS_TAX_RATE = 0.22;
export const END_DATE = '2026-12-18';
export const START_COMMON = '2017-10-17';
export const AMOUNT = { 'us-direct': 1000, 'us-isa': 1000000, 'kospi-isa': 1000000 };
export const ACCOUNTS = ['us-direct', 'us-isa', 'kospi-isa'];
export const ISA_EXEMPT_GENERAL = 2000000;
export const ISA_EXEMPT_SEOMIN = 4000000;
export const ISA_RATE = 0.099;

const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const r4 = (x, d = 4) => Math.round(x * 10 ** d) / 10 ** d;
const monthOf = (iso) => String(iso).slice(0, 7);
const yearOf = (iso) => Number(String(iso).slice(0, 4));
const daysBetween = (a, b) => (new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000;

const EQUITY_KEYS = {
  'us-direct': ['VOO/VTI', 'XLK', 'XLY', 'XLI', 'XLF', 'XLV', 'XLP', 'XLU'],
  'us-isa': ['379800', '463680', '453660', '200030', '453650', '453640', '453630', '463640'],
  'kospi-isa': ['069500', '091160', '266390', '091180', '091170', '102970', '117680', '266420', '266410', '279530'],
};
const KOSPI_STOCK_KEYS = EQUITY_KEYS['kospi-isa'];
const KOSPI_NONSTOCK_KEYS = ['423160', '114260'];

/** kospi-isa A_B5_K75 — 4계절 평균 고정(A)에 주식 75% 상한 · 코어 45% 하한을 적용(bt_3acct 와 동일 규칙). */
export function kospiK75Transform(account, { cycleCapPct = 35, stockCapPct = 75, coreFloorPct = 45 } = {}) {
  const roles = account.roles;
  return (ctx) => {
    let t = { ...ctx.targets };
    const cyc = enforceCycleCap(t, { roles, capPct: cycleCapPct });
    t = { ...cyc.targets };
    const preStock = KOSPI_STOCK_KEYS.reduce((s, k) => s + (t[k] || 0), 0);
    if (preStock > stockCapPct + 1e-9) {
      const core = t['069500'] || 0;
      const others = KOSPI_STOCK_KEYS.filter((k) => k !== '069500');
      const otherSum = others.reduce((s, k) => s + (t[k] || 0), 0);
      const targetOther = Math.max(0, stockCapPct - core);
      const scale = otherSum > 1e-9 ? Math.min(1, targetOther / otherSum) : 0;
      for (const k of others) t[k] = (t[k] || 0) * scale;
      t[KOSPI_NONSTOCK_KEYS[0]] = 12.5;
      t[KOSPI_NONSTOCK_KEYS[1]] = 12.5;
    }
    const floorPreCore = t['069500'] || 0;
    if (coreFloorPct != null && floorPreCore < coreFloorPct - 1e-9) {
      const need = coreFloorPct - floorPreCore;
      const others = KOSPI_STOCK_KEYS.filter((k) => k !== '069500');
      const otherSum = others.reduce((s, k) => s + (t[k] || 0), 0);
      if (otherSum >= need - 1e-9) {
        const fs = (otherSum - need) / otherSum;
        for (const k of others) t[k] = (t[k] || 0) * fs;
      } else {
        for (const k of others) t[k] = 0;
        const fromNs = need - otherSum;
        const nsSum = KOSPI_NONSTOCK_KEYS.reduce((s, k) => s + (t[k] || 0), 0);
        if (nsSum > 1e-9) for (const k of KOSPI_NONSTOCK_KEYS) t[k] = (t[k] || 0) * Math.max(0, (nsSum - fromNs) / nsSum);
      }
      t['069500'] = coreFloorPct;
    }
    return t;
  };
}

/** AllStatic-Def10-K75 계좌별 고정 목표(mix) — bt_3acct 와 같은 산식. */
export function buildMixes(BT) {
  const MIX = {};
  for (const id of ACCOUNTS) MIX[id] = { A: staticMix(BT.accounts[id].targetsBySeason) };
  {
    const A = MIX['us-direct'].A;
    const sectors = ['XLK', 'XLY', 'XLI', 'XLF', 'XLV', 'XLP', 'XLU'];
    const secSum = sectors.reduce((s, k) => s + A[k], 0);
    const targetSec = 24.75;
    const d = { 'VOO/VTI': 45.0, SGOV: 8.5, IEF: 10.0, TLT: 3.0, GLD: 8.75 };
    for (const k of sectors) d[k] = A[k] * (targetSec / secSum);
    const rest = Object.keys(d).reduce((s, k) => s + d[k], 0);
    d.XLK += 100 - rest;
    for (const k of Object.keys(d)) d[k] = round(d[k], 6);
    MIX['us-direct'].Def10 = d;
  }
  MIX['kospi-isa'].A_K75 = kospiK75Transform(BT.accounts['kospi-isa'], { cycleCapPct: 35, stockCapPct: 75, coreFloorPct: 45 })({
    targets: MIX['kospi-isa'].A, month: '2026-12', date: END_DATE, monthEnd: false,
  });
  return MIX;
}

/* =================================================================== *
 * 시뮬레이터 — 2026-12-24 bt_3acct_allstatic_k75.mjs simulateX 복사 + 매도 정책(sellPolicy)
 *   sellPolicy: 'full' | 'none' | 'hybrid'
 * =================================================================== */
export function simulateHybrid({ dates, prices, account, seasons = {}, config = {} }) {
  const {
    mode = 'dca', amount = 0, start = dates[0], end = dates[dates.length - 1],
    bandPp = 1, fixedTargets = null, collectStart = true,
    stockCap = null, sellPolicy = 'full',
    hybrid = null, /* { taxFreeGainKrw, taxRate, fx, taxable(accountId) } */
  } = config;
  const costRate = (account.costBps ?? 0) / 10000;
  const taxRate = account.taxRate ?? 0;
  const lotSize = account.lotSize > 0 ? account.lotSize : 0;
  const annualCap = account.annualCap ?? null;
  const keys = account.keys;
  const isHybrid = sellPolicy === 'hybrid';
  const isNoSell = sellPolicy === 'none';
  const hybridOn = isHybrid && hybrid;
  const taxable = Boolean(hybridOn && hybrid.taxable);
  const taxFreeGainKrw = hybridOn ? Number(hybrid.taxFreeGainKrw ?? US_TAX_FREE_GAIN_KRW) : null;
  const fxSeries = hybridOn && hybrid.fx ? hybrid.fx : null;
  const fxFirst = fxSeries && fxSeries.length ? fxSeries[0] : 1;

  let i0 = dates.findIndex((d) => d >= start);
  if (i0 < 0) i0 = dates.length - 1;
  let i1 = dates.length - 1;
  while (i1 > i0 && dates[i1] > end) i1 -= 1;

  const shares = Object.fromEntries(keys.map((k) => [k, 0]));
  const avgCost = Object.fromEntries(keys.map((k) => [k, 0]));
  let cash = 0, contributed = 0, units = 0, unitValue = 1, peakUnit = 1;
  let pendingTarget = null;
  let trades = 0, turnover = 0, realizedTax = 0, realizedGainSum = 0, realizedLossSum = 0;
  let saleCount = 0, saleValue = 0;
  const contributedByYear = {};
  const monthly = [], dailyUnit = [], dailyValue = [], dailyContributed = [], dailyEquityPct = [], cashFlows = [];
  let ytdRealizedGainKrw = 0;
  const hybridLog = {
    version: HYBRID_SELL_VERSION, taxableAccount: taxable,
    years: {}, /* { year: { realizedGainKrw, sells, blockedSells, blockedValueKrw, soldValueKrw, allowanceStartKrw } } */
    totals: {
      sellCount: 0, sellValueKrw: 0, blockedCount: 0, blockedValueKrw: 0,
      cappedCount: 0, cappedSoldValueKrw: 0, cappedDeferredValueKrw: 0,
      realizedGainKrw: 0, realizedLossKrw: 0, realizedTaxKrw: 0,
      lossSellCount: 0, lossSellValueKrw: 0,
    },
    log: [],
  };

  const priceAt = (k, i) => Number(prices[k]?.[i]) || 0;
  const fxAt = (i) => (fxSeries ? Number(fxSeries[i]) || fxFirst : 1);
  const portfolioValue = (i) => { let v = cash; for (const k of keys) v += shares[k] * priceAt(k, i); return v; };
  const yearLog = (y) => {
    if (!hybridLog.years[y]) hybridLog.years[y] = { year: y, realizedGainKrw: 0, sells: 0, blockedSells: 0, blockedValueKrw: 0, soldValueKrw: 0, allowanceStartKrw: taxFreeGainKrw, cappedCount: 0 };
    return hybridLog.years[y];
  };
  const resolveTargets = (mk, i, monthEnd = false) => {
    const base = fixedTargets || {};
    if (typeof config.targetsTransform !== 'function') return base;
    const next = config.targetsTransform({ month: mk, date: dates[i], targets: base, unitValue, peakUnit, index: i, monthEnd });
    return next && typeof next === 'object' ? next : base;
  };

  /** 밴드 리밸런싱(매도 먼저 → 매수 → 남은 현금 소진). sellPolicy 로 매도 범위를 바꾼다. */
  const rebalance = (i, targets) => {
    if (isNoSell) return;
    const tv0 = portfolioValue(i);
    if (tv0 <= 0) return;
    const targetValue = {};
    for (const k of keys) targetValue[k] = (tv0 * (targets[k] || 0)) / 100;
    const sells = [], buys = [];
    for (const k of keys) {
      const cur = shares[k] * priceAt(k, i);
      const diff = targetValue[k] - cur;
      if (Math.abs(diff) < (bandPp / 100) * tv0) continue;
      if (diff < 0) sells.push({ k, diff }); else buys.push({ k, diff });
    }
    const year = yearOf(dates[i]);
    for (const s of sells) {
      const price = priceAt(s.k, i); if (!(price > 0)) continue;
      const unit = lotSize > 0 ? lotSize : 1e-4;
      let wantQty = lotSize > 0 ? Math.floor(Math.abs(s.diff) / price / unit) * unit : Math.abs(s.diff) / price;
      wantQty = Math.min(shares[s.k], r4(wantQty, 4));
      if (wantQty <= 1e-9) continue;
      let qty = wantQty;
      let capped = false;
      if (taxable) {
        const gainPerUnit = price - avgCost[s.k];
        const fx = fxAt(i);
        if (gainPerUnit > 1e-12) {
          /* 연 250만원 양도차익 기본공제 잔여액 = max(0, 2,500,000 − 올해 기실현 양도손익).
           * 손실 매도는 ytdRealizedGainKrw 를 줄여 공제 여력을 키운다(손익통산). */
          const allowanceKrw = Math.max(0, taxFreeGainKrw - ytdRealizedGainKrw);
          const needPerUnitKrw = gainPerUnit * fx;
          let capRaw = allowanceKrw / needPerUnitKrw;
          let capQty = lotSize > 0 ? Math.floor(capRaw / unit) * unit : Math.floor(capRaw * 10000) / 10000;
          capQty = Math.min(wantQty, capQty);
          const yl = yearLog(year);
          if (!(capQty > 1e-9)) {
            hybridLog.totals.blockedCount += 1;
            hybridLog.totals.blockedValueKrw += wantQty * price * fx;
            yl.blockedSells += 1;
            yl.blockedValueKrw += wantQty * price * fx;
            if (hybridLog.log.length < 400) hybridLog.log.push({ date: dates[i], key: s.k, action: 'blocked', wantValueKrw: round(wantQty * price * fx, 0), allowanceKrw: round(allowanceKrw, 0) });
            continue; /* 매도 보류 */
          }
          if (capQty < wantQty - 1e-9) {
            qty = r4(capQty, 4);
            capped = true;
            hybridLog.totals.cappedCount += 1;
            hybridLog.totals.cappedDeferredValueKrw += (wantQty - qty) * price * fx;
            yl.cappedCount += 1;
          }
        }
      }
      if (qty <= 1e-9) continue;
      const proceeds = qty * price;
      const gain = proceeds - qty * avgCost[s.k];
      const tax = taxable ? 0 : (gain > 0 ? gain * taxRate : 0);
      shares[s.k] = r4(shares[s.k] - qty, 4);
      cash += proceeds - proceeds * costRate - tax;
      realizedTax += tax;
      if (gain > 0) realizedGainSum += gain; else realizedLossSum += -gain;
      turnover += proceeds; trades += 1; saleCount += 1; saleValue += proceeds;
      if (taxable) {
        const fx = fxAt(i);
        const gainKrw = gain * fx;
        ytdRealizedGainKrw += gainKrw;
        const tl = hybridLog.totals; const yl = yearLog(year);
        tl.sellCount += 1; tl.sellValueKrw += proceeds * fx; tl.realizedGainKrw += gainKrw;
        yl.sells += 1; yl.soldValueKrw += proceeds * fx; yl.realizedGainKrw += gainKrw;
        if (gain <= 0) { tl.lossSellCount += 1; tl.lossSellValueKrw += proceeds * fx; }
        if (capped) tl.cappedSoldValueKrw += proceeds * fx;
        if (hybridLog.log.length < 400) hybridLog.log.push({ date: dates[i], key: s.k, action: capped ? 'capped' : 'sell', qty: r4(qty, 4), gainKrw: round(gainKrw, 0), ytdRealizedGainKrw: round(ytdRealizedGainKrw, 0), allowanceAfterKrw: round(Math.max(0, taxFreeGainKrw - ytdRealizedGainKrw), 0) });
      } else if (isHybrid) {
        const tl = hybridLog.totals;
        tl.sellCount += 1; tl.sellValueKrw += proceeds;
      }
    }
    for (const b of buys) {
      const price = priceAt(b.k, i); if (!(price > 0)) continue;
      const unit = lotSize > 0 ? lotSize : 1e-4;
      const affordableCash = cash / (1 + costRate);
      const want = Math.min(b.diff, affordableCash);
      if (want <= 0) continue;
      let qty = lotSize > 0 ? Math.floor(want / price / unit) * unit : want / price;
      qty = r4(qty, 4);
      if (qty <= 1e-9) continue;
      const cost = qty * price; const fee = cost * costRate;
      if (cost + fee > cash + 1e-9) continue;
      const prevCost = shares[b.k] * avgCost[b.k];
      shares[b.k] = r4(shares[b.k] + qty, 4);
      avgCost[b.k] = (prevCost + cost) / shares[b.k];
      cash -= cost + fee; turnover += cost; trades += 1;
    }
    for (let n = 0; n < 50; n += 1) {
      let bestK = null, bestGap = 0;
      const tv = portfolioValue(i);
      for (const k of keys) { const gap = (tv * (targets[k] || 0)) / 100 - shares[k] * priceAt(k, i); if (gap > bestGap) { bestGap = gap; bestK = k; } }
      if (!bestK) break;
      const price = priceAt(bestK, i); const unit = lotSize > 0 ? lotSize : 1e-4; const cost = price * unit;
      if (!(price > 0) || cost <= 0 || cost * (1 + costRate) > cash) break;
      const prevCost = shares[bestK] * avgCost[bestK];
      shares[bestK] = r4(shares[bestK] + unit, 4);
      avgCost[bestK] = (prevCost + cost) / shares[bestK];
      cash -= cost * (1 + costRate); turnover += cost; trades += 1;
    }
  };

  const deployCash = (i, targets) => {
    if (cash <= 0) return false;
    const rows = keys.map((k) => ({ etf: k, price: priceAt(k, i), currentValue: shares[k] * priceAt(k, i), targetPct: targets[k] || 0 }));
    const plan = planContribution({ rows, amount: cash / (1 + costRate), lotSize });
    let did = false;
    for (const b of plan.buys) {
      const cost = b.qty * b.price; const fee = cost * costRate;
      if (cost + fee > cash + 1e-9) continue;
      const prevCost = shares[b.etf] * avgCost[b.etf];
      shares[b.etf] = r4(shares[b.etf] + b.qty, 4);
      avgCost[b.etf] = (prevCost + cost) / shares[b.etf];
      cash -= cost + fee; turnover += cost; trades += 1; did = true;
    }
    return did;
  };

  /* K75 상한 우선 — 정기 매매 후 실제 주식 비중이 75% 를 넘으면 개별 밴드보다 우선해 초과분 조정(전량 매도 모드와 동일). */
  const applyStockCap = (i) => {
    if (!stockCap || isNoSell) return;
    const tv = portfolioValue(i);
    if (!(tv > 0)) return;
    let sv = 0; for (const k of stockCap.stockKeys) sv += shares[k] * priceAt(k, i);
    if (sv <= (tv * stockCap.capPct) / 100 + 1e-9) return;
    const excess = sv - (tv * stockCap.capPct) / 100;
    const sellers = stockCap.stockKeys.filter((k) => k !== stockCap.coreKey).map((k) => ({ k, val: shares[k] * priceAt(k, i) })).filter((x) => x.val > 0);
    const sellTotal = sellers.reduce((s, x) => s + x.val, 0);
    if (sellTotal <= 1e-9) return;
    const ratio = Math.min(1, excess / sellTotal);
    for (const s of sellers) {
      const price = priceAt(s.k, i); if (!(price > 0)) continue;
      const wantVal = s.val * ratio;
      let qty = lotSize > 0 ? Math.floor(wantVal / price / lotSize) * lotSize : wantVal / price;
      qty = Math.min(shares[s.k], r4(qty, 4));
      if (qty <= 1e-9) continue;
      const proceeds = qty * price;
      shares[s.k] = r4(shares[s.k] - qty, 4);
      cash += proceeds - proceeds * costRate;
      turnover += proceeds; trades += 1;
    }
    const budget = cash / (1 + costRate);
    if (budget > 0) {
      const half = budget / 2;
      for (const k of stockCap.nonStockKeys) {
        const price = priceAt(k, i); if (!(price > 0)) continue;
        let qty = lotSize > 0 ? Math.floor(half / price / lotSize) * lotSize : half / price;
        qty = r4(qty, 4);
        if (qty <= 1e-9) continue;
        const cost = qty * price; const fee = cost * costRate;
        if (cost + fee > cash + 1e-9) continue;
        const prevCost = shares[k] * avgCost[k];
        shares[k] = r4(shares[k] + qty, 4);
        avgCost[k] = (prevCost + cost) / shares[k];
        cash -= cost + fee; turnover += cost; trades += 1;
      }
    }
  };

  const contributeUnits = (add) => { if (!(add > 0)) return; if (!(unitValue > 0)) unitValue = 1; units += add / unitValue; };

  for (let i = i0; i <= i1; i += 1) {
    const date = dates[i];
    const mk = monthOf(date);
    const prevMk = i > i0 ? monthOf(dates[i - 1]) : null;
    const nextMk = i < i1 ? monthOf(dates[i + 1]) : null;
    const firstOfMonth = prevMk !== mk;
    const lastOfMonth = nextMk !== mk;
    const newYear = i > i0 && yearOf(date) !== yearOf(dates[i - 1]);
    /* 새해 첫 거래일 — 올해 기실현 양도손익 0 에서 시작(연 250만원 공제 리셋). */
    if (newYear) ytdRealizedGainKrw = 0;
    let didRegular = false;

    /* 1) 전월 판정을 오늘 종가에 체결 — 매도 정책(전 계좌 / 무매도 / 하이브리드)이 여기서 갈린다. */
    if (pendingTarget) { rebalance(i, pendingTarget); pendingTarget = null; didRegular = true; }
    /* 2) 납입(월초) — 적립금 우선 배분(전 모드 공통 · 매도 없음). */
    if (i === i0 && mode === 'lump') {
      contributed += amount; cash += amount;
      contributedByYear[yearOf(date)] = (contributedByYear[yearOf(date)] || 0) + amount;
      contributeUnits(amount); cashFlows.push({ date, amount });
      deployCash(i, resolveTargets(mk, i)); didRegular = true;
    } else if (mode === 'dca' && firstOfMonth) {
      let add = amount;
      if (annualCap) { const y = yearOf(date); const used = contributedByYear[y] || 0; add = Math.max(0, Math.min(amount, annualCap - used)); }
      if (add > 0) {
        contributed += add; cash += add;
        contributedByYear[yearOf(date)] = (contributedByYear[yearOf(date)] || 0) + add;
        contributeUnits(add); cashFlows.push({ date, amount: add });
        deployCash(i, resolveTargets(mk, i)); didRegular = true;
      }
    }
    if (stockCap && didRegular) applyStockCap(i);

    const value = portfolioValue(i);
    if (units <= 0) { units = 1; unitValue = 1; } else { unitValue = value / units; }
    peakUnit = Math.max(peakUnit, unitValue);
    dailyValue.push(round(value, 2));
    dailyContributed.push(round(contributed, 2));
    dailyUnit.push(round(unitValue, 6));
    let eqVal = 0; for (const k of EQUITY_KEYS[account.id] || []) eqVal += shares[k] * priceAt(k, i);
    dailyEquityPct.push(value > 0 ? r4((eqVal / value) * 100, 2) : 0);

    if (lastOfMonth) {
      pendingTarget = resolveTargets(mk, i, true);
      monthly.push({ date, month: mk, contributed: round(contributed, 2), value: round(value, 2), cash: round(cash, 2), unitValue: round(unitValue, 6), season: seasons[mk] || null });
    }
  }
  const lastValue = dailyValue.length ? dailyValue[dailyValue.length - 1] : 0;
  const finalUnit = dailyUnit.length ? dailyUnit[dailyUnit.length - 1] : 1;
  const years = Math.max(daysBetween(dates[i0], dates[i1]) / 365.25, 1 / 365.25);
  const mdd = maxDrawdown(dailyUnit, dates.slice(i0, i1 + 1));
  let unrealizedGain = 0, holdingsValue = 0;
  const lastPrices = {};
  for (const k of keys) {
    const p = priceAt(k, i1); lastPrices[k] = p;
    const mv = shares[k] * p; holdingsValue += mv;
    unrealizedGain += shares[k] * (p - (avgCost[k] || 0));
  }
  /* 종료 시점 청산세 — 전 모드 공통(기존 실측과 같은 산식): 잔여 미실현손익 × 세율. */
  const liquidationTax = taxRate * Math.max(0, unrealizedGain);
  const afterTaxValue = lastValue - liquidationTax;
  return {
    accountId: account.id ?? null,
    start: dates[i0], end: dates[i1], years: round(years, 3), contributed: round(contributed, 2), value: round(lastValue, 2),
    cash: round(cash, 2), pnl: round(lastValue - contributed, 2),
    unitValue: round(finalUnit, 6), twrTotal: round((finalUnit - 1) * 100, 2),
    irr: contributed > 0 ? irrFromFlows(cashFlows, lastValue, dates[i1]) : null,
    irrAfterTax: contributed > 0 ? irrFromFlows(cashFlows, afterTaxValue, dates[i1]) : null,
    afterTaxValue: round(afterTaxValue, 2), liquidationTax: round(liquidationTax, 2), unrealizedGain: round(unrealizedGain, 2),
    mdd, monthly, dailyUnit, dailyValue, dailyContributed, dailyEquityPct,
    datesUsed: { start: dates[i0], end: dates[i1] },
    contributionsByYear: contributedByYear, trades,
    turnover: round(turnover, 2), realizedTax: round(realizedTax, 2),
    saleCount, saleValue: round(saleValue, 2),
    realizedGainSum: round(realizedGainSum, 2), realizedLossSum: round(realizedLossSum, 2),
    cashFlows, hybridLog,
    _dates: dates.slice(i0, i1 + 1), _i0: i0, _i1: i1,
    holdings: { shares: { ...shares }, avgCost: { ...avgCost }, lastPrice: lastPrices, holdingsValue: round(holdingsValue, 2) },
  };
}

/* =================================================================== *
 * 전략 실행 — AllStatic-Def10-K75 (us-direct A_B5_Def10 · us-isa A_B5 · kospi-isa A_B5_K75)
 * =================================================================== */
function accountDef(BT, id) {
  const A = BT.accounts[id];
  return {
    id, keys: A.keys, roles: A.roles, targetsBySeason: A.targetsBySeason,
    costBps: A.costBps, taxRate: A.taxRate, lotSize: A.lotSize, annualCap: A.annualCap, currency: A.currency,
    start: A.start, end: A.end, dates: A.dates, prices: A.prices, fx: A.fx,
  };
}

export function runSim(BT, MIX, id, { sellPolicy, start, end = END_DATE } = {}) {
  const A = BT.accounts[id];
  const acc = accountDef(BT, id);
  const cfg = {
    mode: 'dca', amount: AMOUNT[id], start: start || A.start, end, bandPp: 5,
    fixedTargets: id === 'us-direct' ? MIX['us-direct'].Def10 : MIX[id].A,
    sellPolicy,
    hybrid: { taxFreeGainKrw: US_TAX_FREE_GAIN_KRW, taxRate: US_CAPITAL_GAINS_TAX_RATE, fx: id === 'us-direct' ? A.fx : null, taxable: id === 'us-direct' },
  };
  if (id === 'kospi-isa') {
    cfg.targetsTransform = kospiK75Transform(A, { cycleCapPct: 35, stockCapPct: 75, coreFloorPct: 45 });
    cfg.stockCap = { capPct: 75, coreKey: '069500', stockKeys: KOSPI_STOCK_KEYS, nonStockKeys: KOSPI_NONSTOCK_KEYS };
  }
  const sim = simulateHybrid({ dates: A.dates, prices: A.prices, account: acc, seasons: {}, config: cfg });
  sim._config = cfg;
  return sim;
}

export function preciseMdd(series) {
  let peak = series[0], best = 0;
  for (let i = 1; i < series.length; i += 1) {
    if (series[i] > peak) peak = series[i];
    const dd = peak > 0 ? series[i] / peak - 1 : 0;
    if (dd < best) best = dd;
  }
  return round(best * 100, 2);
}

export function summarizeAccount(sim, id) {
  const monthly = sim.monthly;
  const m0 = monthly[0], m1 = monthly[monthly.length - 1];
  const yearsMonthly = Math.max(daysBetween(m0.date, m1.date) / 365.25, 1 / 365.25);
  const cagr = round(((m1.unitValue / m0.unitValue) ** (1 / yearsMonthly) - 1) * 100, 2);
  const rs = riskStats(monthly);
  const meanValue = monthly.reduce((s, m) => s + (m.value || 0), 0) / Math.max(1, monthly.length);
  return {
    account: id, window: { start: sim.start, end: sim.end }, years: sim.years, observations: monthly.length,
    contributed: round(sim.contributed, 0), value: round(sim.value, 0),
    afterTax: round(sim.afterTaxValue, 0),
    liquidationTax: round(sim.liquidationTax, 0), unrealizedGain: round(sim.unrealizedGain, 0),
    realizedTax: round(sim.realizedTax, 0), realizedGainSum: round(sim.realizedGainSum, 0), realizedLossSum: round(sim.realizedLossSum, 0),
    cagr, xirr: round(sim.irr, 2), xirrAfterTax: round(sim.irrAfterTax, 2),
    mdd: round(sim.mdd?.pct ?? null, 2), mddPrecise: preciseMdd(sim.dailyUnit),
    mddPeak: sim.mdd?.peakDate ?? null, mddTrough: sim.mdd?.troughDate ?? null,
    recoveryMonths: sim.mdd?.recoveryMonths ?? null, recovered: sim.mdd?.recovered ?? null,
    vol: rs.volatility, sharpe: rs.sharpe,
    turnover: round((sim.turnover / Math.max(1, meanValue) / Math.max(0.5, sim.years)) * 100, 1),
    turnoverAmount: round(sim.turnover, 0), trades: sim.trades, saleCount: sim.saleCount, saleValue: round(sim.saleValue, 0),
  };
}

function fxStats(BT, start, end) {
  const A = BT.accounts['us-direct']; let s = 0, n = 0, last = 1;
  for (let i = 0; i < A.dates.length; i++) { const d = A.dates[i]; if (d >= start && d <= end) { s += A.fx[i]; n += 1; last = A.fx[i]; } }
  return { avg: n ? s / n : 1, end: last };
}

/** 3계좌 통합(원화) — 2026-12-24 bt_3acct integrate 와 같은 산식(수정 세금 기준). */
export function integrate(BT, simsById) {
  const ids = ACCOUNTS.filter((id) => simsById[id]);
  const fxDirect = new Map(BT.accounts['us-direct'].dates.map((d, i) => [d, BT.accounts['us-direct'].fx[i]]));
  const allDates = new Set();
  for (const id of ids) simsById[id]._dates.forEach((d) => allDates.add(d));
  const dates = [...allDates].sort();
  const flows = {}; for (const d of dates) flows[d] = 0;
  const vals = {};
  for (const id of ids) {
    const s = simsById[id];
    const valueMap = new Map(); s._dates.forEach((d, i) => valueMap.set(d, s.dailyValue[i]));
    vals[id] = { valueMap, last: 0 };
    for (const f of s.cashFlows) {
      const fx = id === 'us-direct' ? (fxDirect.get(f.date) || fxStats(BT, s.start, s.end).avg) : 1;
      flows[f.date] = (flows[f.date] || 0) + f.amount * fx;
    }
  }
  let units = 0, uv = 1, totalContributed = 0, accFxLast = 1;
  const dailyUV = [], dailyVal = [], dailyContr = [], monthly = [], cf = [];
  for (let i = 0; i < dates.length; i += 1) {
    const d = dates[i];
    let total = 0;
    for (const id of ids) {
      const v = vals[id].valueMap.has(d) ? vals[id].valueMap.get(d) : vals[id].last;
      if (vals[id].valueMap.has(d)) vals[id].last = v;
      if (id === 'us-direct') { if (fxDirect.has(d)) accFxLast = fxDirect.get(d); total += v * accFxLast; } else total += v;
    }
    const flow = flows[d] || 0;
    if (flow > 0) {
      if (units <= 0) { units = flow; uv = 1; } else { units += flow / uv; }
      totalContributed += flow; cf.push({ date: d, amount: flow });
    }
    uv = units > 0 ? total / units : 1;
    dailyUV.push(round(uv, 6)); dailyVal.push(round(total, 2)); dailyContr.push(round(totalContributed, 2));
    const next = dates[i + 1];
    if (!next || monthOf(next) !== monthOf(d)) monthly.push({ date: d, month: monthOf(d), unitValue: round(uv, 6), value: round(total, 2), contributed: round(totalContributed, 2) });
  }
  const m0 = monthly[0], m1 = monthly[monthly.length - 1];
  const yearsMonthly = Math.max(daysBetween(m0.date, m1.date) / 365.25, 1 / 365.25);
  const cagr = round(((m1.unitValue / m0.unitValue) ** (1 / yearsMonthly) - 1) * 100, 2);
  const mdd = maxDrawdown(dailyUV, dates);
  const mddPrecise = preciseMdd(dailyUV);
  const finalVal = dailyVal[dailyVal.length - 1];
  const rs = riskStats(monthly);
  const years = Math.max(daysBetween(dates[0], dates[dates.length - 1]) / 365.25, 1 / 365.25);
  const meanValue = monthly.reduce((s, m) => s + m.value, 0) / Math.max(1, monthly.length);
  const fxs = fxStats(BT, dates[0], dates[dates.length - 1]);
  let turnoverSum = 0, taxSum = 0, trades = 0, liqTotal = 0, feesSum = 0, salesCount = 0;
  for (const id of ids) {
    const s = simsById[id]; if (!s) continue;
    const fxAvg = id === 'us-direct' ? fxs.avg : 1;
    const fxEnd = id === 'us-direct' ? fxs.end : 1;
    turnoverSum += s.turnover * fxAvg; taxSum += s.realizedTax * fxAvg; trades += s.trades; salesCount += s.saleCount;
    feesSum += s.turnover * (BT.accounts[id].costBps / 10000) * fxAvg;
    liqTotal += s.liquidationTax * fxEnd;
  }
  const afterTax = finalVal - liqTotal;
  const endedAt = dates[dates.length - 1];
  return {
    accounts: ids, window: { start: dates[0], end: endedAt }, years: round(years, 2), observations: monthly.length,
    contributed: round(totalContributed, 0), value: round(finalVal, 0),
    afterTax: round(afterTax, 0), liquidationTax: round(liqTotal, 0),
    cagr, xirr: irrFromFlows(cf, finalVal, endedAt), xirrAfterTax: irrFromFlows(cf, afterTax, endedAt),
    mdd: { ...mdd, precise: mddPrecise },
    vol: rs.volatility, sharpe: rs.sharpe,
    turnover: round((turnoverSum / Math.max(1, meanValue) / Math.max(0.5, years)) * 100, 1),
    turnoverAmount: round(turnoverSum, 0), feesKRW: round(feesSum, 0), trades, saleCount: salesCount, realizedTax: round(taxSum, 0),
    endDate: endedAt, cashFlows: cf, monthly, dates, dailyUV,
  };
}

/** ISA 만기 분리과세(일반형 200만원·서민형 400만원 공제 · 9.9%) — bt_3acct 와 같은 산식. */
export function applyIsaMaturityTax(r, sims) {
  let taxGen = 0, taxSeo = 0;
  const detail = {};
  for (const id of ['us-isa', 'kospi-isa']) {
    const s = sims[id];
    if (!s) continue;
    const netProfit = s.value - s.contributed;
    const g = Math.max(0, netProfit - ISA_EXEMPT_GENERAL) * ISA_RATE;
    const se = Math.max(0, netProfit - ISA_EXEMPT_SEOMIN) * ISA_RATE;
    detail[id] = { value: round(s.value, 0), contributed: round(s.contributed, 0), netProfit: round(netProfit, 0), taxGeneral: round(g, 0), taxSeomin: round(se, 0) };
    taxGen += g; taxSeo += se;
  }
  const preIsa = r.afterTax;
  const postGen = preIsa - taxGen;
  const postSeo = preIsa - taxSeo;
  const xirrPreIsa = irrFromFlows(r.cashFlows, preIsa, r.endDate);
  const xirrPostGen = irrFromFlows(r.cashFlows, postGen, r.endDate);
  const out = {
    ...r,
    preIsaTaxTakeHome: round(preIsa, 0),
    xirrPreIsaTax: xirrPreIsa,
    postIsaTaxTakeHomeGeneral: round(postGen, 0),
    postIsaTaxTakeHomeSeomin: round(postSeo, 0),
    xirrPostIsaTaxGeneral: xirrPostGen,
    isaMaturityTax: {
      perAccount: detail,
      general: { exempt: ISA_EXEMPT_GENERAL, tax: round(taxGen, 0), takeHome: round(postGen, 0) },
      seomin: { exempt: ISA_EXEMPT_SEOMIN, tax: round(taxSeo, 0), takeHome: round(postSeo, 0) },
    },
  };
  delete out.cashFlows; delete out.monthly; delete out.dates; delete out.dailyUV;
  return out;
}

/** 주문표 순수 함수 로더 — app/app.js 의 V45 적립 배분·V48 하이브리드 블록을 그대로 떼어 실행한다(테스트와 같은 방식). */
export function loadAppPlanFns(appPath = path.join(ROOT, 'app/app.js')) {
  const app = fs.readFileSync(appPath, 'utf8');
  const slice = (src, a, b) => {
    const i0 = src.indexOf(a); const j0 = src.indexOf(b, i0);
    if (i0 < 0 || j0 < 0) throw new Error('app.js marker 없음: ' + a);
    return src.slice(i0 + a.length, j0);
  };
  const core = slice(app, '/* ---- STRATEGY-PRESET-CORE-START ---- */', '/* ---- STRATEGY-PRESET-CORE-END ---- */');
  const acc = slice(app, '/* ---- V45-ACCRUAL-PLAN-START ---- */', '/* ---- V45-ACCRUAL-PLAN-END ---- */');
  const hyb = slice(app, '/* ---- V48-HYBRID-SELL-START ---- */', '/* ---- V48-HYBRID-SELL-END ---- */');
  const fn = new Function(
    'MCE',
    core + '\n' + acc + '\n' + hyb +
      '\n return { presetRound, buildAccrualPlan, buildHybridSellPlan, hybridAccountPolicy, HYBRID_SELL_VERSION, US_TAX_FREE_GAIN_KRW, HYBRID_SELL_NOTE };',
  );
  return fn({ filters: { applyRiskyCap }, portfolio: { enforceCycleCap } });
}

/**
 * 주문표 함수 실행 시뮬레이터 — 매월 첫 거래일 종가에 앱 주문표(buildAccrualPlan / buildHybridSellPlan)를 그대로 계산해 집행한다.
 *  - mode 'none'  : v45 주문표(buildAccrualPlan) — 적립금 우선 배분만, 매도 없음.
 *  - mode 'full'  : 하이브리드 주문표에서 공제 한도만 없앤 것(ytd=−1e12) = 밴드 초과 시 전량 매도(전 계좌) + 그해 순이익에서 250만원을 뺀 나머지에 22% 과세.
 *  - mode 'hybrid': v48 주문표(buildHybridSellPlan) — ISA 전량 매도 · 미국 직투 연 250만원 공제 내 매도(초과분 보류).
 *  수수료(costBps)는 현금에서 차감 · 평가단가(avgCost)는 매수 원가로 갱신 · 연도가 바뀌면 올해 기실현 양도손익 0 으로 리셋.
 *  2026-12-28 — 미국 직투의 양도차익은 원화로 센다. 산 금액은 산 날, 판 금액은 판 날의 환율(소득세법 시행령 제178조의5).
 *  예전에는 달러 차익 × 매도일 환율이라 환차익이 빠져, 공제 안이라던 매도가 실제로는 과세 대상일 수 있었다.
 */
export function simulatePlanMonthly(BT, MIX, FNS, id, mode, { start, end = END_DATE } = {}) {
  const A = BT.accounts[id];
  const weights = id === 'us-direct' ? MIX['us-direct'].Def10 : id === 'us-isa' ? MIX['us-isa'].A : MIX['kospi-isa'].A_K75;
  const lotSize = A.lotSize > 0 ? A.lotSize : 0;
  const costRate = A.costBps / 10000;
  const taxRate = US_CAPITAL_GAINS_TAX_RATE;
  const dates = A.dates, prices = A.prices, keys = A.keys, fx = A.fx;
  const isTaxable = id === 'us-direct';
  let i0 = dates.findIndex((d) => d >= start); if (i0 < 0) i0 = dates.length - 1;
  let i1 = dates.length - 1; while (i1 > i0 && dates[i1] > end) i1 -= 1;
  const shares = Object.fromEntries(keys.map((k) => [k, 0]));
  const avgCost = Object.fromEntries(keys.map((k) => [k, 0]));
  const costKrw = Object.fromEntries(keys.map((k) => [k, 0])); /* 1주당 원화 취득단가 — 산 날 환율로 */
  const fxAt = (i) => (isTaxable ? Number(fx[i]) : 1);
  /* 그해 순이익에 매기는 세금 — 250만원을 넘은 만큼의 22%. 손실이 뒤에 나면 그만큼 돌려받는다. */
  const yearTaxKrw = (gainKrw) => taxRate * Math.max(0, gainKrw - US_TAX_FREE_GAIN_KRW);
  let realizedTaxKrwSum = 0, realizedGainKrwSum = 0, fxOnlyGainKrw = 0;
  let cash = 0, contributed = 0, units = 0, uv = 1, ytdKrw = 0, realizedTax = 0, realizedGainSum = 0, realizedLossSum = 0;
  let trades = 0, turnover = 0, saleCount = 0, saleValue = 0;
  let blockedCount = 0, blockedValueKrw = 0, cappedCount = 0, cappedDeferredKrw = 0, lossSellCount = 0;
  const monthly = [], dailyUnit = [], dailyValue = [], dailyContr = [], dailyEquityPct = [], cf = [];
  const priceAt = (k, i) => Number(prices[k]?.[i]) || 0;
  const portfolioValue = (i) => { let v = cash; for (const k of keys) v += shares[k] * priceAt(k, i); return v; };
  const eqKeys = EQUITY_KEYS[id];
  for (let i = i0; i <= i1; i += 1) {
    const d = dates[i], mk = monthOf(d), prevMk = i > i0 ? monthOf(dates[i - 1]) : null, nextMk = i < i1 ? monthOf(dates[i + 1]) : null;
    const firstOfMonth = prevMk !== mk, lastOfMonth = nextMk !== mk;
    if (i > i0 && yearOf(d) !== yearOf(dates[i - 1])) ytdKrw = 0;
    if (firstOfMonth) {
      const amount = AMOUNT[id];
      contributed += amount; cash += amount;
      units += amount / uv; cf.push({ date: d, amount });
      const rows = keys.map((k) => {
        const price = priceAt(k, i);
        return { etf: k, name: k, role: '', price, heldQty: shares[k], heldValue: shares[k] * price, targetPct: weights[k] || 0, avgCost: isTaxable ? avgCost[k] : null, costKrw: isTaxable ? costKrw[k] : null };
      });
      const opts = { weights, rows, bandPp: 5, contribution: amount, cash: cash - amount, addCash: 0, lotSize, accountId: id, accountMeta: { id, taxTreatment: isTaxable ? 'taxable' : 'isa' }, ytdRealizedGainKrw: ytdKrw, fxRate: fxAt(i) };
      let plan;
      if (mode === 'none') plan = FNS.buildAccrualPlan(opts);
      else if (mode === 'hybrid') plan = FNS.buildHybridSellPlan(opts);
      else if (mode === 'full') plan = FNS.buildHybridSellPlan({ ...opts, ytdRealizedGainKrw: -1e12 });
      else throw new Error('unknown plan mode ' + mode);
      /* 보류 집계 — 보류된 행은 매도가 아니므로 아래 집행 고리 밖에서 센다(예전에는 안에서 세어 늘 0회였다). */
      if (isTaxable && mode === 'hybrid') {
        for (const r of plan.rows) {
          if (r.sellHold && r.hybridPotentialQty > 0) { blockedCount += 1; blockedValueKrw += r.hybridPotentialQty * r.price * fxAt(i); }
        }
      }
      /* 매도 집행 */
      for (const r of plan.rows) {
        if (r.side !== '매도') continue;
        const qty = Math.min(shares[r.etf], r.qty); if (!(qty > 1e-9)) continue;
        const price = priceAt(r.etf, i); const proceeds = qty * price;
        const gain = proceeds - qty * avgCost[r.etf];
        const fxNow = fxAt(i);
        let tax = 0;
        if (isTaxable) {
          const gainKrw = qty * (price * fxNow - costKrw[r.etf]);
          const taxKrw = yearTaxKrw(ytdKrw + gainKrw) - yearTaxKrw(ytdKrw); /* 두 규칙 모두 같은 세법으로. 하이브리드는 0 이어야 한다 */
          ytdKrw += gainKrw; realizedGainKrwSum += gainKrw; realizedTaxKrwSum += taxKrw;
          fxOnlyGainKrw += gainKrw - gain * fxNow; /* 예전 계산이 빠뜨린 몫 */
          tax = taxKrw / fxNow;
          if (mode === 'hybrid') {
            if (r.hybridPartialSell) { cappedCount += 1; cappedDeferredKrw += Math.max(0, r.hybridDeferredQty) * price * fxNow; }
            if (r.hybridLossSell) lossSellCount += 1;
          }
        }
        cash += proceeds - proceeds * costRate - tax;
        realizedTax += tax;
        if (gain > 0) realizedGainSum += gain; else realizedLossSum += -gain;
        shares[r.etf] = r4(shares[r.etf] - qty);
        turnover += proceeds; trades += 1; saleCount += 1; saleValue += proceeds;
      }
      /* 매수 집행(주문표 금액 = 주식 수량 × 기준가). 현금 부족 시(수수료·반올림) 1단위씩 줄인다. */
      for (const r of plan.rows) {
        if (r.side !== '매수') continue;
        let qty = r.qty; const price = priceAt(r.etf, i);
        if (!(qty > 1e-9) || !(price > 0)) continue;
        let cost = qty * price; let fee = cost * costRate;
        while (cost + fee > cash + 1e-9 && qty > 0) {
          qty = lotSize > 0 ? qty - lotSize : r4(qty - 0.0001);
          cost = qty * price; fee = cost * costRate;
        }
        if (!(qty > 1e-9)) continue;
        const prev = shares[r.etf] * avgCost[r.etf], prevKrw = shares[r.etf] * costKrw[r.etf];
        shares[r.etf] = r4(shares[r.etf] + qty);
        avgCost[r.etf] = shares[r.etf] > 0 ? (prev + cost) / shares[r.etf] : 0;
        costKrw[r.etf] = shares[r.etf] > 0 ? (prevKrw + cost * fxAt(i)) / shares[r.etf] : 0;
        cash -= cost + fee; turnover += cost; trades += 1;
      }
    }
    const value = portfolioValue(i);
    if (units <= 0) { units = 1; uv = 1; } else uv = value / units;
    dailyValue.push(round(value, 2)); dailyContr.push(round(contributed, 2)); dailyUnit.push(Math.round(uv * 1e6) / 1e6);
    let eqVal = 0; for (const k of eqKeys) eqVal += shares[k] * priceAt(k, i);
    dailyEquityPct.push(value > 0 ? r4((eqVal / value) * 100, 2) : 0);
    if (lastOfMonth) monthly.push({ date: d, month: mk, contributed: round(contributed, 2), value: round(value, 2), cash: round(cash, 2), unitValue: Math.round(uv * 1e6) / 1e6 });
  }
  const lastValue = dailyValue.length ? dailyValue[dailyValue.length - 1] : 0;
  let unrealizedGain = 0, unrealizedGainKrw = 0;
  for (const k of keys) { const p = priceAt(k, i1); unrealizedGain += shares[k] * (p - avgCost[k]); unrealizedGainKrw += shares[k] * (p * fxAt(i1) - costKrw[k]); }
  /* 지금 모두 팔면 — 올해 이미 실현한 몫과 합쳐 250만원을 넘는 만큼 */
  const liquidationTax = isTaxable ? (yearTaxKrw(ytdKrw + unrealizedGainKrw) - yearTaxKrw(ytdKrw)) / fxAt(i1) : 0;
  const afterTaxValue = lastValue - liquidationTax;
  return {
    accountId: id, start: dates[i0], end: dates[i1],
    years: round(Math.max(daysBetween(dates[i0], dates[i1]) / 365.25, 1 / 365.25), 3),
    contributed: round(contributed, 2), value: round(lastValue, 2), cash: round(cash, 2),
    afterTaxValue: round(afterTaxValue, 2), liquidationTax: round(liquidationTax, 2), unrealizedGain: round(unrealizedGain, 2),
    realizedTax: round(realizedTax, 2), realizedGainSum: round(realizedGainSum, 2), realizedLossSum: round(realizedLossSum, 2),
    irr: contributed > 0 ? irrFromFlows(cf, lastValue, dates[i1]) : null,
    irrAfterTax: contributed > 0 ? irrFromFlows(cf, afterTaxValue, dates[i1]) : null,
    mdd: maxDrawdown(dailyUnit, dates.slice(i0, i1 + 1)),
    monthly, dailyUnit, dailyValue, dailyContr, dailyEquityPct, cashFlows: cf, _dates: dates.slice(i0, i1 + 1),
    turnover: round(turnover, 2), trades, saleCount, saleValue: round(saleValue, 2),
    usControl: isTaxable ? { blockedCount, blockedValueKrw: round(blockedValueKrw, 0), cappedCount, cappedDeferredKrw: round(cappedDeferredKrw, 0), lossSellCount, realizedGainKrw: round(realizedGainKrwSum, 0), fxOnlyGainKrw: round(fxOnlyGainKrw, 0), realizedTaxKrw: round(realizedTaxKrwSum, 0) } : null,
    _endI: i1,
  };
}

export const MODES = {
  none: { key: 'none', label: '무매도 (적립금 우선 배분만)', short: '무매도' },
  full: { key: 'full', label: '전 계좌 매도 (밴드 초과 시 전량)', short: '전 계좌 매도' },
  hybrid: { key: 'hybrid', label: '하이브리드 v48 (ISA 밴드 매도 · 미국 직투 연 250만원 공제 내 매도)', short: '하이브리드 v48' },
};

/* 2026-12-24 동결 실측(bt_3acct_allstatic_k75_report.txt · 엔진 simulateX 기준, K75 주식 75% 상한 포함) */
export const FROZEN_FULL = {
  cagr: 10.79, mddFull: -21.3, mddCommon: -22.82, mddKospiIsa: -32.55, mddUsDirect: -36.17, mddUsIsa: -23.16,
  turnoverFull: 7.2, turnoverCommon: 20.2, postIsaTaxTakeHomeGeneral: 2533080084, realizedTaxKrw: 18686917, isaMaturityTaxGeneralKrw: 114917873,
};
/* 2026-12-27 Opus 5.6 리뷰 B1 표 — 앱 주문표 함수(buildAccrualPlan)로 다시 계산한 무매도 수치 */
export const OPUS_NONE = { cagr: 10.8, mddFull: -23.85, mddCommon: -27.08, mddKospiIsa: -41.4 };

function summarizeMode(integrated, perAccount, mode) {
  const f = integrated[mode].full, c = integrated[mode].y2017;
  const acc = perAccount[mode].full;
  return {
    label: MODES[mode].label, short: MODES[mode].short,
    cagr: f.cagr, cagrCommon: c.cagr,
    xirrPreIsaTax: round(f.xirrPreIsaTax, 2), xirrPostIsaTaxGeneral: round(f.xirrPostIsaTaxGeneral, 2),
    mddFull: f.mdd.precise, mddCommon: c.mdd.precise,
    mddKospiIsa: acc['kospi-isa'].mddPrecise, mddUsDirect: acc['us-direct'].mddPrecise, mddUsIsa: acc['us-isa'].mddPrecise,
    turnoverFull: f.turnover, turnoverCommon: c.turnover,
    turnoverAmountKrw: f.turnoverAmount,
    postIsaTaxTakeHomeGeneral: f.postIsaTaxTakeHomeGeneral, postIsaTaxTakeHomeGeneralCommon: c.postIsaTaxTakeHomeGeneral,
    contributionsKrw: f.contributed,
    realizedTaxKrw: f.realizedTax, isaMaturityTaxGeneralKrw: f.isaMaturityTax.general.tax, liquidationTaxKrw: f.liquidationTax,
    totalTaxKrw: round(f.realizedTax + f.isaMaturityTax.general.tax + f.liquidationTax, 0),
    saleCount: f.saleCount, trades: f.trades,
    accountCagr: { 'us-direct': acc['us-direct'].cagr, 'us-isa': acc['us-isa'].cagr, 'kospi-isa': acc['kospi-isa'].cagr },
  };
}

function runBlock(BT, MIX, simFn) {
  const SIMS = {}, perAccount = {};
  for (const mode of Object.keys(MODES)) {
    SIMS[mode] = { full: {}, y2017: {} };
    perAccount[mode] = { full: {}, y2017: {} };
    for (const id of ACCOUNTS) {
      for (const [w, start] of [['full', BT.accounts[id].start], ['y2017', START_COMMON]]) {
        const s = simFn(id, mode, start);
        SIMS[mode][w][id] = s;
        perAccount[mode][w][id] = summarizeAccount(s, id);
      }
    }
  }
  const integrated = {};
  for (const mode of Object.keys(MODES)) {
    integrated[mode] = {};
    for (const [w, label] of [['full', '전 기간 2004-11-18~2026-12-18 (한국 ISA 2017-10-17 합류)'], ['y2017', '3계좌 공통 2017-10-17~2026-12-18']]) {
      const r = integrate(BT, SIMS[mode][w]);
      r.label = label;
      integrated[mode][w] = applyIsaMaturityTax(r, SIMS[mode][w]);
      /* integrate 는 먼저 전달된 객체의 monthly/dates 를 출력에 담는다 — 요약에는 필요 없다. */
      delete integrated[mode][w].monthly; delete integrated[mode][w].dates; delete integrated[mode][w].dailyUV;
    }
  }
  const summary = {};
  for (const mode of Object.keys(MODES)) summary[mode] = summarizeMode(integrated, perAccount, mode);
  return { summary, perAccount, integrated, SIMS };
}

/** 전체 재계산 — 같은 데이터로 (A) 주문표 함수 실행 시뮬레이션(plan) 과 (B) 기존 엔진 실측 방식(engine) 을 각각 3모드로 잰다. */
export function runVerification({ dataPath, endDate = END_DATE, generatedAt = null, appPath = path.join(ROOT, 'app/app.js') } = {}) {
  const raw = dataPath
    ? fs.readFileSync(dataPath)
    : execFileSync('git', ['-C', ROOT, 'show', `${MEASURED_INPUT.commit}:${MEASURED_INPUT.file}`], { maxBuffer: 1 << 28 });
  const sha = crypto.createHash('sha256').update(raw).digest('hex');
  if (!dataPath && sha !== MEASURED_INPUT.sha256) throw new Error(`실측 입력이 기록과 다르다: ${sha}`);
  const dp = dataPath ? path.resolve(dataPath) : null;
  const BT = JSON.parse(raw.toString('utf8'));
  const MIX = buildMixes(BT);
  const FNS = loadAppPlanFns(appPath);

  /* (A) 주문표 함수 실행 시뮬레이션 — v48 규칙(하이브리드)·v45 규칙(무매도)·공제 없는 전량 매도를 같은 기계로. */
  const planBlock = runBlock(BT, MIX, (id, mode, start) => simulatePlanMonthly(BT, MIX, FNS, id, mode, { start, end: endDate }));
  /* (B) 기존 엔진 실측 방식(simulateHybrid — deployCash + 밴드 rebalance + K75 상한) — 고정 실측의 기준선. */
  const engineBlock = runBlock(BT, MIX, (id, mode, start) => runSim(BT, MIX, id, { sellPolicy: mode, start, end: endDate }));

  /* 미국 직투 하이브리드 매도 제어 로그(엔진 기준 · 전 기간). */
  const usLog = engineBlock.SIMS.hybrid.full['us-direct'].hybridLog;
  engineBlock.summary.hybrid.usDirectControl = { years: usLog.years, totals: usLog.totals, log: usLog.log };
  const usPlanControl = {};
  for (const w of ['full', 'y2017']) usPlanControl[w] = planBlock.SIMS.hybrid[w]['us-direct'].usControl;
  planBlock.summary.hybrid.usDirectControl = usPlanControl;

  /* 정합성 대조 — 고정 실측·Opus 수치를 "덮어쓰지" 않고 같은 수준인지만 기록한다. */
  const tol = (a, b, t) => a != null && b != null && Math.abs(a - b) <= t;
  const parity = {
    engineFull: {
      cagr: tol(engineBlock.summary.full.cagr, FROZEN_FULL.cagr, 0.011),
      mddFull: tol(engineBlock.summary.full.mddFull, FROZEN_FULL.mddFull, 0.011),
      mddCommon: tol(engineBlock.summary.full.mddCommon, FROZEN_FULL.mddCommon, 0.011),
      mddKospiIsa: tol(engineBlock.summary.full.mddKospiIsa, FROZEN_FULL.mddKospiIsa, 0.011),
      mddUsDirect: tol(engineBlock.summary.full.mddUsDirect, FROZEN_FULL.mddUsDirect, 0.011),
      mddUsIsa: tol(engineBlock.summary.full.mddUsIsa, FROZEN_FULL.mddUsIsa, 0.011),
      turnoverFull: tol(engineBlock.summary.full.turnoverFull, FROZEN_FULL.turnoverFull, 0.06),
      postIsaTaxTakeHomeGeneral: tol(engineBlock.summary.full.postIsaTaxTakeHomeGeneral, FROZEN_FULL.postIsaTaxTakeHomeGeneral, 1),
      realizedTaxKrw: tol(engineBlock.summary.full.realizedTaxKrw, FROZEN_FULL.realizedTaxKrw, 1),
    },
    planNoneVsOpus: {
      mddFull: tol(planBlock.summary.none.mddFull, OPUS_NONE.mddFull, 0.1),
      mddCommon: tol(planBlock.summary.none.mddCommon, OPUS_NONE.mddCommon, 0.25),
      mddKospiIsa: tol(planBlock.summary.none.mddKospiIsa, OPUS_NONE.mddKospiIsa, 0.15),
    },
  };
  parity.allPass = [...Object.values(parity.engineFull), ...Object.values(parity.planNoneVsOpus)].every(Boolean);

  const clean = (blk) => {
    const out = { summary: blk.summary, perAccount: blk.perAccount, integrated: blk.integrated };
    return out;
  };
  return {
    schema: 'hybrid-sell-measured/v2',
    version: 'v48',
    rule: {
      id: HYBRID_SELL_VERSION,
      usTaxFreeGainKrw: US_TAX_FREE_GAIN_KRW,
      usCapitalGainsTaxRate: US_CAPITAL_GAINS_TAX_RATE,
      taxBasis: 'krw-at-each-settlement',
      text: '1단계 적립금 우선 배분(전 계좌) → 2단계 밴드 ±5%p 초과 시: 한국 ISA·미국 ISA는 목표 비중까지 매도(비과세·손익통산) · 미국 직투는 연 250만원 양도차익 기본공제 잔여액 안에서만 매도(초과분 보류 · 손실 종목은 전액 허용) → 3단계 매도 대금은 목표 미달 종목에 재투자',
    },
    meta: {
      generatedAt: generatedAt || new Date().toISOString(),
      dataFile: !dp ? `git ${MEASURED_INPUT.commit}:${MEASURED_INPUT.file}` : path.relative(ROOT, dp).startsWith('..') ? path.basename(dp) : path.relative(ROOT, dp),
      dataBuiltAt: BT.meta?.builtAt || null,
      dataSha256: sha,
      endDate,
      planSimNote: 'plan = 앱 주문표 함수(buildAccrualPlan / buildHybridSellPlan)를 매월 첫 거래일 종가에 그대로 집행 · 수수료 차감 · 미국 직투 양도차익은 산 날·판 날 환율로 각각 환산한 원화 기준(2026-12-28 수정), 전 계좌 매도는 그해 순이익에서 250만원을 뺀 나머지에 22% 과세',
      engineSimNote: 'engine = 2026-12-24 실측 방식(deployCash + 밴드 rebalance + K75 주식 75% 상한) · full 은 동결 실측과 같은 입력',
      frozenBaseline: '2026-12-24 3계좌 실측(bt_3acct_allstatic_k75_report.txt) · Opus 5.6 리뷰(2026-12-27) B1 무매도 표',
    },
    windows: {
      full: { start: '2004-11-18', end: endDate },
      y2017: { start: START_COMMON, end: endDate },
    },
    modes: MODES,
    plan: clean(planBlock),
    engine: clean(engineBlock),
    parity,
  };
}

/* ---------------- CLI ---------------- */
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const arg = (name) => {
    const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : null;
  };
  const quiet = process.argv.includes('--quiet');
  const outPath = arg('out') || path.join(ROOT, 'audit/core45/hybrid-sell-measured.json');
  const res = runVerification({ dataPath: arg('data') || undefined, endDate: arg('end') || undefined });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(res, null, 1) + '\n');
  if (process.argv.includes('--embed')) {
    const appPath = path.join(ROOT, 'app/app.js');
    const app = fs.readFileSync(appPath, 'utf8');
    const START = '/* ---- V48-HYBRID-DATA-START ---- */';
    const END = '/* ---- V48-HYBRID-DATA-END ---- */';
    const i = app.indexOf(START); const j = app.indexOf(END);
    if (i < 0 || j < 0) throw new Error('app/app.js 에 V48-HYBRID-DATA 마커가 없습니다');
    /* 앱에는 요약(summary)만 심는다 — 전체 perAccount·integrated 는 audit/core45/hybrid-sell-measured.json 에 있다. */
    const embed = {
      schema: res.schema, version: res.version, rule: res.rule, meta: res.meta, windows: res.windows, modes: res.modes,
      parity: res.parity,
      plan: { summary: res.plan.summary },
      engine: { summary: res.engine.summary },
    };
    const val = JSON.stringify(embed);
    const next = app.slice(0, i + START.length) + '\n  var HYBRID_SELL_MEASURED = ' + val + ';\n  ' + app.slice(j);
    fs.writeFileSync(appPath, next);
  }
  if (!quiet) {
    const p = (s) => console.log(s);
    const pc = (x) => (x == null ? '—' : Number(x).toFixed(2) + '%');
    const bil = (x) => (x == null ? '—' : (x / 1e8).toFixed(2) + '억');
    const won = (x) => (x == null ? '—' : Math.round(x).toLocaleString('ko-KR') + '원');
    p(`# v48 하이브리드 매도 실측 — ${res.meta.dataFile} (builtAt ${res.meta.dataBuiltAt}) · 종료 ${res.meta.endDate}`);
    p(`# 정합성: engineFull ${Object.entries(res.parity.engineFull).map(([k, v]) => k + ':' + (v ? 'O' : 'X')).join(' ')}`);
    p(`#          planNone≈Opus ${Object.entries(res.parity.planNoneVsOpus).map(([k, v]) => k + ':' + (v ? 'O' : 'X')).join(' ')} | allPass ${res.parity.allPass}`);
    const table = (title, blk) => {
      p('');
      p(`== ${title} ==`);
      for (const m of Object.keys(MODES)) {
        const s = blk[m];
        p(`${s.short.padEnd(11)} TWR ${pc(s.cagr)} | MDD 전기간 ${pc(s.mddFull)} | MDD 2017~ ${pc(s.mddCommon)} | 한ISA ${pc(s.mddKospiIsa)} | 미직투 ${pc(s.mddUsDirect)} | 미ISA ${pc(s.mddUsIsa)} | 회전 ${s.turnoverFull}% (공통 ${s.turnoverCommon}%) | 세후(일반) ${bil(s.postIsaTaxTakeHomeGeneral)} | 실현세 ${won(s.realizedTaxKrw)} | ISA만기세 ${won(s.isaMaturityTaxGeneralKrw)} | 청산세 ${won(s.liquidationTaxKrw)}`);
      }
    };
    table('A. 주문표 함수 실행 시뮬레이션 (plan — 앱 주문표를 매월 그대로 집행)', res.plan.summary);
    table('B. 기존 엔진 실측 방식 (engine — 2026-12-24 실측과 같은 기계)', res.engine.summary);
    p('');
    p('== 미국 직투 하이브리드 매도 제어 (plan · 전 기간) ==');
    const c = res.plan.summary.hybrid.usDirectControl.full;
    p(`한도초과/평단누락 보류 ${c.blockedCount}회 ${won(c.blockedValueKrw)} · 부분매도 cap ${c.cappedCount}회(보류 ${won(c.cappedDeferredKrw)}) · 손실매도 ${c.lossSellCount}회`);
    const ce = res.engine.summary.hybrid.usDirectControl.totals;
    p('== 미국 직투 하이브리드 매도 제어 (engine · 전 기간) ==');
    p(`매도 ${ce.sellCount}회 ${won(ce.sellValueKrw)} · 보류 ${ce.blockedCount}회 ${won(ce.blockedValueKrw)} · 부분매도 ${ce.cappedCount}회(보류 ${won(ce.cappedDeferredValueKrw)}) · 실현손익 ${won(ce.realizedGainKrw)} · 손실매도 ${ce.lossSellCount}회`);
    p('');
    p(`저장: ${outPath}`);
  }
}
