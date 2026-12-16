/**
 * macro-cycle-pwa / engine/portfolio.js
 *
 * 배분·한도·리밸런싱 계산. 엑셀 Allocation_Model / V3_Control / 운용계산 시트를 옮기고
 * 6라운드 코드 가드를 넣었다.
 *  - 합계 100% 검증 (반올림·잔차 처리 포함)
 *  - SGOV/KOFR(현금성 대기)는 비CORE 단일 15% 상한의 예외 + 환위험 표기
 *  - 결측·차단 비중은 다른 ETF로 재분배하지 않는다
 *  - 정수주 반올림 후 현금이 음수가 되면 매수를 줄여 보고한다
 */
import { REGIMES, REGIME_KEYS, EXEC_RULES, CASH_PARK_NOTE } from './model.js';

const round = (x, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

/** 국면 비중 × 국면별 기본배분 = 전략목표 (엑셀 SUMPRODUCT). */
export function blendAllocation(account, regimeShares) {
  const out = {};
  for (const etf of account.etfs) {
    out[etf.key] = REGIMES.reduce((s, r) => s + (regimeShares[r.key] || 0) * (etf.alloc[r.key] || 0), 0);
  }
  return out;
}

/** 가중치 합이 100이 되도록 보정(잔차는 가장 큰 항목에 붙인다). */
export function normalizeTo100(weights, tolerance = EXEC_RULES.totalTolerance) {
  const keys = Object.keys(weights);
  const total = keys.reduce((s, k) => s + weights[k], 0);
  if (Math.abs(total) < 1e-12) return { weights: { ...weights }, total: 0, ok: false, adjusted: 0 };
  const scaled = {};
  for (const k of keys) scaled[k] = (weights[k] / total) * 100;
  const residual = 100 - keys.reduce((s, k) => s + scaled[k], 0);
  const biggest = Object.entries(weights).sort((a, b) => b[1] - a[1])[0];
  if (biggest) scaled[biggest[0]] += residual;
  const finalTotal = keys.reduce((s, k) => s + scaled[k], 0);
  return { weights: scaled, total: finalTotal, ok: Math.abs(finalTotal - 100) <= tolerance, adjusted: residual };
}

/** 현재 비중(%) — 보유 평가액 기준. 계좌가 비어 있으면 전부 0. */
export function currentWeights(account, holdings) {
  const values = {};
  let equity = 0;
  for (const etf of account.etfs) {
    const h = holdings?.[etf.key] || {};
    const qty = Number(h.qty) || 0;
    const price = Number(h.price) || 0;
    const v = qty * price;
    values[etf.key] = v;
    equity += v;
  }
  const cash = Number(holdings?.cash) || 0;
  const addCash = Number(holdings?.addCash) || 0;
  const total = equity + cash + addCash;
  const pct = {};
  for (const etf of account.etfs) pct[etf.key] = total > 0 ? (values[etf.key] / total) * 100 : 0;
  return { pct, values, equity, cash, addCash, total };
}

/**
 * Risk Gate. 엑셀 V3_Control B36:B41 + 6라운드 예외.
 */
export function riskGates({ account, rows, cashParkKey }) {
  const limits = {
    coreFloorPct: account.limits.coreFloor ?? EXEC_RULES.coreFloorPct,
    cycleCapPct:
      account.limits.cycleCap ?? EXEC_RULES.cycleCapPct[account.id] ?? EXEC_RULES.cycleCapPct['us-direct'],
    singleNonCoreCapPct: account.limits.singleNonCoreCap ?? EXEC_RULES.singleNonCoreCapPct,
    bandPp: account.limits.bandPp ?? EXEC_RULES.bandPp,
  };
  const total = rows.reduce((s, r) => s + r.execPct, 0);
  const currentTotal = rows.reduce((s, r) => s + (r.currentPct || 0), 0);
  // 계좌에 현금이 있으면 ETF 비중 합은 100%보다 작다. '합계 100%' 검증은
  //  ETF 실행목표 + 남는 현금 = 100% 로 본다(현금이 음수가 되면 그때가 위반).
  const cashPct = Math.max(0, 100 - currentTotal);
  const cashAfterPct = cashPct - (total - currentTotal);
  const core = rows.filter((r) => r.role === 'CORE').reduce((s, r) => s + r.execPct, 0);
  const cycle = rows.filter((r) => r.role === 'CYCLE').reduce((s, r) => s + r.execPct, 0);
  const nonCore = rows.filter((r) => r.role !== 'CORE');
  const park = rows.find((r) => r.etf === cashParkKey);
  const capped = nonCore.filter((r) => r.etf !== cashParkKey);
  const maxSingle = capped.reduce((m, r) => Math.max(m, r.execPct), 0);
  const parkPct = park ? park.execPct : 0;

  // 실행할 것이 하나도 없는 계좌(빈 계좌·전면 보류)는 CORE 하한을 위반으로 보지 않는다.
  const idle = Math.abs(total) <= 1e-9;
  const checks = [
    {
      id: 'coreFloor',
      label: 'CORE 실행비중',
      value: core,
      limit: limits.coreFloorPct,
      op: '>=',
      pass: idle ? true : core >= limits.coreFloorPct - 1e-9,
      unit: '%',
      note: idle
        ? '계좌가 비어 있거나 실행이 전면 보류되어 CORE 하한은 판정하지 않습니다.'
        : cashPct > 1
          ? `아직 투입하지 않은 현금 ${round(cashPct, 1)}%가 있어 CORE 비중을 총자산 대비로 계산했습니다.`
          : null,
    },
    {
      id: 'cycleCap',
      label: 'CYCLE 실행비중',
      value: cycle,
      limit: limits.cycleCapPct,
      op: '<=',
      pass: cycle <= limits.cycleCapPct + 1e-9,
      unit: '%',
    },
    {
      id: 'singleNonCore',
      label: '최대 비CORE 단일 ETF',
      value: maxSingle,
      limit: limits.singleNonCoreCapPct,
      op: '<=',
      pass: maxSingle <= limits.singleNonCoreCapPct + 1e-9,
      unit: '%',
      note:
        park && parkPct > limits.singleNonCoreCapPct
          ? `현금성 대기 ${park.etf} ${round(parkPct, 2)}%는 6라운드 합의로 단일 상한 예외. ${CASH_PARK_NOTE[park.etf] || ''}`
          : null,
    },
    {
      id: 'total',
      label: '실행목표 + 현금 = 100%',
      value: total + Math.max(0, cashAfterPct),
      limit: 100,
      op: '=',
      pass: total <= 100 + 1e-6 && cashAfterPct >= -1e-6,
      unit: '%',
      note: cashPct > 1e-6 ? `투자 전 현금 ${round(cashPct, 2)}% 중 실행 후 ${round(Math.max(0, cashAfterPct), 2)}%가 남습니다.` : null,
    },
  ];

  const turnover = rows
    .filter((r) => r.execPct - r.currentPct > 0)
    .reduce((s, r) => s + (r.execPct - r.currentPct), 0);

  return {
    limits,
    checks,
    coreExec: core,
    cycleExec: cycle,
    maxSingleNonCore: maxSingle,
    parkPct,
    parkKey: cashParkKey,
    turnover,
    cashPct,
    cashAfterPct,
    pass: checks.every((c) => c.pass),
    failures: checks.filter((c) => !c.pass).map((c) => c.label),
  };
}

/** 밴드 판정(1pp): 차이가 밴드 안이면 유지. */
export function bandAction(execPct, currentPct, bandPp) {
  const diff = execPct - currentPct;
  if (Math.abs(diff) < bandPp) return { action: '유지', diffPp: diff };
  return { action: diff > 0 ? `증가 +${diff.toFixed(1)}pp` : `감소 ${Math.abs(diff).toFixed(1)}pp`, diffPp: diff };
}

/**
 * 보유수량 → 권장 매매수량. 엑셀 운용계산 P/Q열.
 *  |차이금액| < 현재가 → 0주, 아니면 정수주 내림.
 */
export function planOrders({ account, rows, holdings, cashParkKey }) {
  const state = currentWeights(account, holdings);
  const prices = {};
  const qtys = {};
  const costs = {};
  for (const etf of account.etfs) {
    const h = holdings?.[etf.key] || {};
    prices[etf.key] = Number(h.price) || 0;
    qtys[etf.key] = Number(h.qty) || 0;
    costs[etf.key] = Number(h.avgCost) || 0;
  }
  const total = state.total;
  const orders = rows.map((r) => {
    const price = prices[r.etf];
    const held = state.values[r.etf] || 0;
    const targetAmount = (total * r.execPct) / 100;
    const diffAmount = targetAmount - held;
    let qty = 0;
    if (price > 0 && total > 0 && Math.abs(diffAmount) >= price) {
      qty = Math.sign(diffAmount) * Math.floor(Math.abs(diffAmount) / price);
    }
    return {
      etf: r.etf,
      name: r.name,
      role: r.role,
      price,
      heldQty: qtys[r.etf],
      avgCost: costs[r.etf],
      costValue: qtys[r.etf] * costs[r.etf],
      pnl: held - qtys[r.etf] * costs[r.etf],
      heldValue: held,
      currentPct: r.currentPct,
      execPct: r.execPct,
      targetAmount,
      diffAmount,
      qty,
      side: qty > 0 ? '매수' : qty < 0 ? '매도' : '유지',
      estimated: qty * price,
    };
  });

  const buyCost = orders.filter((o) => o.qty > 0).reduce((s, o) => s + o.qty * o.price, 0);
  const sellProceeds = orders.filter((o) => o.qty < 0).reduce((s, o) => s - o.qty * o.price, 0);
  const postCash = state.cash + state.addCash - buyCost + sellProceeds;

  // 현금이 모자라면 매수 주문을 큰 순서로 줄여 현금을 지킨다(엑셀 안내문의 '매매 후 현금 음수' 경고를 코드로).
  let adjusted = false;
  if (postCash < 0) {
    adjusted = true;
    let shortfall = -postCash;
    for (const o of orders.filter((x) => x.qty > 0).sort((a, b) => b.estimated - a.estimated)) {
      const canCut = Math.min(o.qty, Math.ceil(shortfall / o.price));
      o.qty -= canCut;
      shortfall -= canCut * o.price;
      o.side = o.qty > 0 ? '매수' : '유지';
      o.estimated = o.qty * o.price;
      if (shortfall <= 0) break;
    }
  }
  const finalBuy = orders.filter((o) => o.qty > 0).reduce((s, o) => s + o.estimated, 0);
  const finalSell = orders.filter((o) => o.qty < 0).reduce((s, o) => s - o.estimated, 0);

  const totalCost = orders.reduce((s2, o) => s2 + (o.costValue || 0), 0);
  const totalValue = orders.reduce((s2, o) => s2 + (o.heldValue || 0), 0);
  return {
    orders,
    pnl: {
      totalCost,
      totalValue,
      amount: totalValue - totalCost,
      pct: totalCost > 0 ? (totalValue / totalCost - 1) * 100 : null,
    },
    total,
    cashBefore: state.cash,
    addCash: state.addCash,
    buyCost: finalBuy,
    sellProceeds: finalSell,
    cashAfter: state.cash + state.addCash - finalBuy + finalSell,
    cashAdjusted: adjusted,
    postWeights: Object.fromEntries(
      orders.map((o) => {
        const post = o.heldValue + o.qty * o.price;
        return [o.etf, total > 0 ? (post / total) * 100 : 0];
      }),
    ),
  };
}

/** 환노출 비중(미국 ISA 상단 B13 로직). 직투는 전액 USD, 한국 ISA 는 국내자산. */
export function fxExposure(account, weightsPct) {
  if (account.id === 'kospi-isa') {
    return { exposurePct: 0, label: '국내자산(원화)', detail: '환율 노출 없음' };
  }
  if (account.id === 'us-direct') {
    return {
      exposurePct: 100,
      label: 'USD 100%',
      detail: '전액 달러 자산입니다. SGOV 대기자금도 원화 환위험이 그대로 남습니다.',
    };
  }
  const unhedged = account.etfs.filter((e) => (e.fx || '').includes('환노출'));
  const total = unhedged.reduce((s, e) => s + (weightsPct[e.key] || 0), 0);
  return {
    exposurePct: total,
    label: `환노출 ${total.toFixed(1)}%`,
    detail: unhedged.map((e) => `${e.key}(${e.underlying || e.name})`).join(', '),
  };
}

/** 6라운드 '합계 100%·최소단위 반올림 검증'. */
export function verifyTotal(rows) {
  const total = rows.reduce((s, r) => s + r.execPct, 0);
  return { total, ok: Math.abs(total - 100) <= 1e-6, diff: 100 - total };
}

/* ------------------------------------------------------------------ *
 * 다음 적립금 배분 계산기 (매도 없이) — 9라운드 1순위 기능
 * ------------------------------------------------------------------ */

/**
 * 월 추가 적립금을 '매도 없이' 목표 비중에 가장 가깝게 배분한다.
 *
 * rows: [{ etf, name, role, price, currentValue, targetPct }]
 *  - lotSize > 0 이면 그 단위(주)로만 산다. 0 이면 소수점 매수.
 *  - 목표에 못 미치는 종목의 부족액(deficit) 비율대로 나누고,
 *    남은 돈은 가장 부족한 종목을 한 단위씩 채우는 데 쓴다.
 */
export function planContribution({ rows, amount, lotSize = 0 }) {
  const budget = Math.max(0, Number(amount) || 0);
  const totalBefore = rows.reduce((s, r) => s + (Number(r.currentValue) || 0), 0);
  const totalAfter = totalBefore + budget;
  const preDeviation = rows.reduce((s, r) => {
    const cur = totalBefore > 0 ? ((Number(r.currentValue) || 0) / totalBefore) * 100 : 0;
    return s + Math.abs((Number(r.targetPct) || 0) - cur);
  }, 0);

  const deficits = rows.map((r) => {
    const desired = (totalAfter * (Number(r.targetPct) || 0)) / 100;
    const value = Number(r.currentValue) || 0;
    return { key: r.etf, deficit: Math.max(0, desired - value) };
  });
  const deficitSum = deficits.reduce((s, d) => s + d.deficit, 0);
  const deficitByKey = Object.fromEntries(deficits.map((d) => [d.key, d.deficit]));

  const buyQty = {};
  const buyValue = {};
  let spent = 0;
  const unitOf = (price) => {
    if (!(price > 0)) return Infinity;
    return lotSize > 0 ? lotSize : 1e-4; // 소수점 매수는 0.0001주 단위
  };

  if (budget > 0 && deficitSum > 1e-9) {
    const scale = Math.min(1, budget / deficitSum);
    for (const r of rows) {
      const price = Number(r.price) || 0;
      const want = (deficitByKey[r.etf] || 0) * scale;
      if (!(price > 0) || want <= 0) continue;
      const unit = unitOf(price);
      const qty = Math.floor(want / price / unit) * unit;
      const q = round(qty, 4);
      if (q > 0) {
        buyQty[r.etf] = (buyQty[r.etf] || 0) + q;
        buyValue[r.etf] = (buyValue[r.etf] || 0) + q * price;
        spent += q * price;
      }
    }
    // 남은 돈으로 가장 부족한 종목을 한 단위씩 더 산다(최대 200회).
    let leftover = budget - spent;
    for (let n = 0; n < 200; n += 1) {
      const post = rows.map((r) => {
        const value = (Number(r.currentValue) || 0) + (buyQty[r.etf] || 0) * (Number(r.price) || 0);
        return { r, gap: (Number(r.targetPct) || 0) - (value / totalAfter) * 100 };
      });
      post.sort((a, b) => b.gap - a.gap);
      let bought = false;
      for (const { r, gap } of post) {
        if (gap <= 0.01) continue;
        const price = Number(r.price) || 0;
        if (!(price > 0)) continue;
        const unit = unitOf(price);
        const cost = price * unit;
        if (cost <= leftover + 1e-9) {
          buyQty[r.etf] = round((buyQty[r.etf] || 0) + unit, 4);
          buyValue[r.etf] = (buyValue[r.etf] || 0) + cost;
          leftover -= cost;
          spent += cost;
          bought = true;
          break;
        }
      }
      if (!bought) break;
    }
  }

  const buys = rows
    .map((r) => {
      const qty = round(buyQty[r.etf] || 0, 4);
      return {
        etf: r.etf,
        name: r.name,
        role: r.role,
        price: Number(r.price) || 0,
        qty,
        amount: round((buyValue[r.etf] || 0), 2),
        targetPct: Number(r.targetPct) || 0,
      };
    })
    .filter((b) => b.qty > 0)
    .sort((a, b) => b.amount - a.amount);

  const postValues = rows.map((r) => (Number(r.currentValue) || 0) + (buyValue[r.etf] || 0));
  const postTotal = postValues.reduce((s, v) => s + v, 0);
  const postDeviation = rows.reduce((s, r, i) => {
    const postPct = postTotal > 0 ? (postValues[i] / postTotal) * 100 : 0;
    return s + Math.abs((Number(r.targetPct) || 0) - postPct);
  }, 0);

  return {
    amount: budget,
    totalBefore: round(totalBefore, 2),
    totalAfter: round(totalAfter, 2),
    buys,
    invested: round(spent, 2),
    remainingCash: round(budget - spent, 2),
    postTotal: round(postTotal, 2),
    preDeviation: round(preDeviation, 2),
    postDeviation: round(postDeviation, 2),
    improvement: round(preDeviation - postDeviation, 2),
  };
}

/* ------------------------------------------------------------------ *
 * 31라운드 P0-③ — CYCLE 합계 상한(cycleCap) 강제
 * ------------------------------------------------------------------ */

/** 계좌별 CYCLE 상한 기본값(엑셀 V3_Control · v26 한국 후보표 30%). */
export const DEFAULT_CYCLE_CAP = { 'us-direct': 30, 'us-isa': 30, 'kospi-isa': 35 };

/**
 * 목표비중에서 CYCLE 합계가 capPct 를 넘으면 CYCLE 을 비례 축소하고
 * 줄인 만큼을 방어자산(DEFENSE) 비중에 비례 배분한다.
 *  - TACTICAL·OVERLAY·EXCLUDED 는 건드리지 않는다(C8 장기채·금은 별도 규칙).
 *  - 방어자산이 없으면 현금성 대체자산 → 나머지 비CYCLE 순으로 돌린다.
 *  - capPct 가 null/undefined 이거나 역할 정보가 없으면 그대로 돌려준다(기존 동작 불변).
 *
 * @param {object} targets { ETF키: 비중% }
 * @param {{roles?:object, capPct?:number|null}} input
 * @returns {{targets:object, cycleBefore:number, cycleAfter:number, capped:boolean}}
 */
export function enforceCycleCap(targets, { roles = {}, capPct = null } = {}) {
  const out = { ...(targets || {}) };
  const keys = Object.keys(out);
  const roleOf = (k) => roles[k] || null;
  const cycle = keys.filter((k) => roleOf(k) === 'CYCLE');
  const cycleSum = cycle.reduce((s, k) => s + (Number(out[k]) || 0), 0);
  const cap = capPct == null ? null : Number(capPct);
  if (cap == null || !Number.isFinite(cap) || cap < 0 || !cycle.length) {
    return { targets: out, cycleBefore: cycleSum, cycleAfter: cycleSum, capped: false };
  }
  if (cycleSum <= cap + 1e-9) {
    return { targets: out, cycleBefore: cycleSum, cycleAfter: cycleSum, capped: false };
  }
  const scale = cap / cycleSum;
  let freed = 0;
  for (const k of cycle) {
    const w = (Number(out[k]) || 0) * scale;
    freed += (Number(out[k]) || 0) - w;
    out[k] = w;
  }
  const def = keys.filter((k) => roleOf(k) === 'DEFENSE');
  const defSum = def.reduce((s, k) => s + (Number(out[k]) || 0), 0);
  if (defSum > 1e-9) {
    for (const k of def) out[k] = (Number(out[k]) || 0) + (freed * (Number(out[k]) || 0)) / defSum;
  } else {
    /* 방어자산이 없으면 현금성 대체자산, 그다음 나머지 비CYCLE 로 넘긴다. */
    const park = keys.find((k) => /SGOV|423160|453640|0048J0/.test(k) && roleOf(k) !== 'CYCLE');
    const fallback = park ? [park] : keys.filter((k) => roleOf(k) !== 'CYCLE');
    const sum = fallback.reduce((s, k) => s + (Number(out[k]) || 0), 0);
    if (sum > 1e-9) for (const k of fallback) out[k] = (Number(out[k]) || 0) + (freed * (Number(out[k]) || 0)) / sum;
    else if (fallback.length) out[fallback[0]] = (Number(out[fallback[0]]) || 0) + freed;
  }
  const cycleAfter = cycle.reduce((s, k) => s + (Number(out[k]) || 0), 0);
  return { targets: out, cycleBefore: cycleSum, cycleAfter, capped: true };
}

/** 국면 4개 비중의 평균 = '타이밍 없이 같은 자산구성을 고정한' 혼합 벤치마크. */
export function staticMix(allocBySeason) {
  const keys = Object.keys(allocBySeason[REGIME_KEYS[0]] || {});
  const mix = {};
  for (const k of keys) mix[k] = REGIME_KEYS.reduce((s, season) => s + (allocBySeason[season]?.[k] || 0), 0) / REGIME_KEYS.length;
  const total = Object.values(mix).reduce((s, v) => s + v, 0);
  for (const k of keys) mix[k] = total > 0 ? (mix[k] / total) * 100 : 0;
  return mix;
}
