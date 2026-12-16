/**
 * macro-cycle-pwa / engine/index.js
 *
 * 한 계좌의 한 달치 판정을 한 번에 계산하는 진입점.
 * 입력(픽스처·사용자 입력) → 출력(히어로 카드·게이트·주문 계획) 전부 순수 계산이며,
 * 같은 입력이면 항상 같은 출력이 나온다. (asOf 를 인자로 받는다 — 오늘 날짜에 의존하지 않음)
 */
import { REGIMES, REGIME_KEYS, AXIS_LABELS, DECISION_AXES, OVERLAY_AXES, OVERLAY_ADVICE, REGIME_MATRIX_TEXT, EXEC_RULES } from './model.js';
import { legacyRegimeTable, axisScores, axisDirections, labelOf } from './scoring.js';
/* 29라운드 합의 B — 이 파일은 engine/cycle.js 를 import 하지 않는다(2번 탭 독립성 유지).
 *  통합 엔진(v26)의 계절 비중은 상위 레이어(app/tools)가 cycle.js 로 계산해
 *  `shareOverride`(0~1 비율)로 주입한다. 엔진은 검증·적용만 한다. */
import {
  dataQuality,
  momentumTable,
  fundamentalTable,
  profitAxisInput,
  signalGates,
  evaluateStopList,
} from './gates.js';
import { regimeFromAxes, agreement, decideStage, executionTargets } from './state-machine.js';
import {
  currentWeights,
  blendAllocation,
  riskGates,
  bandAction,
  planOrders,
  fxExposure,
  verifyTotal,
} from './portfolio.js';

const pct = (x, d = 1) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(d) : '—');

/** 사용자가 직접 고친 지표값을 반영한다(모달에서 ISM 수치 등). */
export function applyMacroOverrides(indicators, overrides = {}) {
  return indicators.map((ind) => {
    const o = overrides[ind.id];
    if (!o) return ind;
    return {
      ...ind,
      current: o.current ?? ind.current,
      prior: o.prior ?? ind.prior,
      prior2: o.prior2 ?? ind.prior2,
      obsDate: o.obsDate ?? ind.obsDate,
      userEdited: true,
    };
  });
}

export function runModel(input) {
  const {
    accounts,
    accountId,
    asOf,
    macroUS,
    macroKR,
    momentum,
    fundamental,
    holdings = {},
    priorState = null,
    stopListAnswers = {},
    manualStage = null,
    evacuation = null,
    macroOverrides = {},
    fundamentalOverrides = {},
    creditSpread = null,
    profitFallback = null,
    /* 29라운드 — 실전 기본은 'legacy-excel'. 'unified-v26' 은 명시적으로 줄 때만 쓴다. */
    allocationEngine = 'legacy-excel',
    shareOverride = null,
    accountsV26 = null,
  } = input;

  const v26Requested = allocationEngine === 'unified-v26';
  const v26Share = v26Requested ? normalizeShareOverride(shareOverride) : null;
  /* 29라운드 합의 A — 결측 시 자동 legacy 폴백 금지: 명시 요청인데 비중이 없으면 계산을 멈춘다
   *  (조용히 legacy 로 주문을 내지 않는다). 화면은 이 오류를 잡아 사유를 그대로 보여 준다. */
  if (v26Requested && !v26Share) {
    throw new Error('UNIFIED_V26_SHARE_MISSING: allocationEngine=unified-v26 인데 유효한 shareOverride 가 없습니다');
  }

  const activeAccounts = v26Requested && accountsV26 ? accountsV26 : accounts;
  const account = activeAccounts.accounts.find((a) => a.id === accountId);
  if (!account) throw new Error(`unknown account: ${accountId}`);
  const market = account.market;
  const macroSource = market === 'kr' ? macroKR : macroUS;

  const indicators = applyMacroOverrides(macroSource.indicators, macroOverrides);
  const dq = dataQuality(market, indicators, asOf, macroSource.snapshot || null);
  const legacy = legacyRegimeTable(market, indicators);

  // 모멘텀·펀더멘털은 계좌의 ETF 키 기준으로 정렬한다.
  //  (엑셀 ISA 시트는 '379800 미국S&P500' 처럼 코드+이름을 함께 적으므로 선두 코드로 맞춘다)
  const resolveEtf = (symbol) => {
    const s = String(symbol || '').trim();
    const head = s.split(/\s+/)[0];
    return account.etfs.find((e) => e.key === s || e.underlying === s || e.key === head || e.underlying === head);
  };
  const momRows = (momentum[accountId] || []).map((m) => {
    const etf = resolveEtf(m.symbol);
    return { ...m, symbol: etf ? etf.key : m.symbol };
  });
  const mom = momentumTable(momRows);

  const fundRows = (fundamental[accountId] || []).map((f) => {
    const etf = resolveEtf(f.symbol);
    return { ...f, symbol: etf ? etf.key : f.symbol };
  });
  const funds = fundamentalTable(fundRows, fundamentalOverrides);
  /* 23라운드 ② (합의 C — CPATAX A안)
   *  - 폴백은 **미국 계좌에만** 전달한다(한국 계좌는 종목 EPS 경로 그대로).
   *  - `profitBase` = 폴백 제외(기존 방식) · `profit` = 폴백 포함(표시용).
   *  - 국면·agreement·단계 판정은 **profitBase** 로만 계산한다 → CPATAX 보완만으로 WATCH 가 풀리거나
   *    과거 주문이 바뀌지 않는다(합의 C-③). 폴백 포함 agreement 는 화면 표기용으로만 넘긴다. */
  const fallbackForMarket = market === 'kr' ? null : profitFallback;
  const profitBase = profitAxisInput(funds);
  const profit = profitAxisInput(funds, fallbackForMarket);

  const scoredBase = axisScores(market, indicators, { profit: profitBase, creditSpread });
  const scored = axisScores(market, indicators, { profit, creditSpread });
  const regime = regimeFromAxes({ axes: scoredBase.axes, legacyTop: legacy.top });
  const agr = agreement(scoredBase.axes);
  const agrWithFallback = agreement(scored.axes);
  const stopList = evaluateStopList(stopListAnswers, market);

  const held = currentWeights(account, holdings);
  const activeShare = v26Share || legacy.share.current;
  const strategy = blendAllocation(account, activeShare);

  const gates = signalGates({
    etfs: account.etfs,
    currentWeights: held.pct,
    strategyWeights: strategy,
    fundamentals: funds,
    momentum: mom,
    cashParkKey: account.cashPark,
  });

  const decision = decideStage({
    now: {
      regime,
      second: legacy.second,
      gapPoints: legacy.gapPoints,
      legacyTransition: legacy.transition,
    },
    prior: priorState,
    dataQuality: dq,
    agreement: agr,
    stopList,
    manualStage,
    evacuation,
  });

  const exec = executionTargets({
    stage: decision.stage,
    rows: gates.rows,
    buyLocked: decision.buyLocked,
    evacuation,
    cashParkKey: account.cashPark,
  });

  const withBand = exec.map((r) => {
    const band = bandAction(r.execPct, r.currentPct, account.limits.bandPp ?? EXEC_RULES.bandPp);
    return { ...r, ...band, finalPct: r.finalPct };
  });

  const risk = riskGates({ account, rows: withBand, cashParkKey: account.cashPark });
  const orderPlan = planOrders({ account, rows: withBand, holdings, cashParkKey: account.cashPark });
  const fx = fxExposure(account, gates.totals.final ? Object.fromEntries(gates.rows.map((r) => [r.etf, r.finalPct])) : {});
  const total = verifyTotal(withBand);

  const overlays = OVERLAY_AXES.map((axis) => {
    const a = scored.overlays[axis];
    if (!a || !a.available) {
      return { axis, label: AXIS_LABELS[axis], available: false, score: null, text: '지표 데이터 없음' };
    }
    const high = a.score >= 30;
    const low = a.score <= -30;
    const text = high ? OVERLAY_ADVICE[axis].high : low ? OVERLAY_ADVICE[axis].low : '중립 구간 — 배분을 바꿀 근거가 약합니다.';
    return { axis, label: AXIS_LABELS[axis], available: true, score: a.score, state: high ? 'high' : low ? 'low' : 'mid', text };
  });

  const actionLine = buildActionLine({ decision, risk, orderPlan, total, account });
  const axisTable = DECISION_AXES.map((axis) => {
    const a = scored.axes[axis];
    return {
      axis,
      label: AXIS_LABELS[axis],
      available: Boolean(a && a.available),
      score: a && a.available ? a.score : null,
      level: a && a.available ? a.level : null,
      momentum: a && a.available ? a.momentum : null,
      availability: a ? a.availability : 0,
      partial: Boolean(a && a.partial),
      note: a && a.note ? a.note : null,
      fallback: Boolean(axis === 'profit' && profit.fallback),
      fallbackInfo: axis === 'profit' && profit.fallback ? profit.fallbackInfo || null : null,
    };
  });

  const checks = [
    { id: 'dq', label: '데이터 품질', value: dq.quality, pass: dq.quality !== 'LOW', detail: `${dq.counts.FRESH}신선 / ${dq.counts.WATCH}주의 / ${dq.counts.STALE}오래됨 / ${dq.counts['DATE INPUT']}날짜없음` },
    { id: 'gateTotal', label: 'Gate 목표 합계 100%', value: `${pct(gates.totals.final, 3)}%`, pass: gates.totalOk },
    { id: 'execTotal', label: '실행목표 합계 99–100%', value: `${pct(total.total, 2)}% + 현금 ${pct(Math.max(0, risk.cashAfterPct), 2)}`, pass: risk.checks.find((c) => c.id === 'total').pass },
    { id: 'risk', label: 'Risk Gate', value: risk.pass ? 'PASS' : `FAIL (${risk.failures.join(', ')})`, pass: risk.pass },
    {
      id: 'axis',
      label: '축 동방향 (참고)',
      value: `${agr.count}개 일치 / 가용 ${agr.availableAxes}축`,
      pass: agr.ok,
      soft: true,
      detail:
        '3축 미만이면 확정이 아니라 조건부 WATCH로 봅니다(차단 사유는 아닙니다).' +
        (profit.fallback && agrWithFallback.count !== agr.count
          ? ` 이익축 보완(CPATAX) 시 ${agrWithFallback.count}/${agrWithFallback.availableAxes}축 — 단계 판정에는 반영하지 않습니다.`
          : ''),
    },
    {
      id: 'cash',
      label: '매매 후 현금',
      value: `${Math.round(orderPlan.cashAfter).toLocaleString('ko-KR')}`,
      pass: orderPlan.cashAfter >= 0,
      detail: orderPlan.cashAdjusted ? '현금 부족으로 매수 주문을 자동으로 줄였습니다.' : '음수 아님',
    },
  ];

  return {
    account: {
      id: account.id,
      name: account.name,
      subtitle: account.subtitle,
      currency: account.currency,
      cashPark: account.cashPark,
      market,
    },
    asOf,
    macro: {
      market,
      indicators,
      freshness: dq,
      legacy,
      axes: scored.axes,
      overlays: scored.overlays,
      axisTable,
      signals: scored.signals,
    },
    regime: {
      ...regime,
      label: regime.label || labelOf(regime.key),
      share: legacy.share.current,
      sharePct: Object.fromEntries(REGIME_KEYS.map((k) => [k, legacy.share.current[k] * 100])),
      fitness: legacy.fitness.current,
      second: legacy.second,
      gapPoints: legacy.gapPoints,
      legacyTransition: legacy.transition,
      matrix: REGIME_MATRIX_TEXT[regime.key] || null,
      agreement: agr,
      /* 23라운드 ③ — 이익축 보완(CPATAX)까지 포함한 참고 agreement. 단계 판정에는 쓰지 않는다. */
      agreementWithFallback: agrWithFallback,
    },
    profitFallback: profit.fallback
      ? { applied: true, ...(profit.fallbackInfo || {}), note: profit.note }
      : { applied: false, note: profitBase.note || null },
    dataQuality: dq,
    stopList,
    decision,
    gates: { ...gates, rows: withBand },
    risk,
    orders: orderPlan,
    fx,
    overlays,
    actionLine,
    checks,
    /* 29라운드 — 어느 엔진이 실전 비중을 정했는지 화면·로그에 그대로 남긴다. */
    allocationEngine: v26Share ? 'unified-v26' : 'legacy-excel',
    activeShare,
    diagnosticLegacy: {
      top: legacy.top,
      share: legacy.share.current,
      fitness: legacy.fitness.current,
    },
    legend: {
      regimes: REGIMES,
      note: v26Share
        ? '29R 실험 모드 — 실전 목표비중이 2번 탭(cycle.js) 계절 가중치를 씁니다. 30라운드 승격 심사 전에는 기본값이 아닙니다.'
        : '국면 점수는 확률이 아니라 모델 내부 상대강도입니다. 임계값은 검증 전 설정값입니다.',
    },
  };
}

/**
 * 29라운드 — 상위 레이어가 넣어 준 계절 비중(0~1)을 검증한다.
 *  - 네 계절 키가 모두 유한한 0 이상 수이고 합이 1(±2%)일 때만 정규화해 돌려준다.
 *  - 하나라도 빠지거나 0 합이면 null → 호출부가 '결측'으로 처리한다(자동 대체 없음).
 */
export function normalizeShareOverride(share) {
  if (!share || typeof share !== 'object') return null;
  const keys = ['winter', 'spring', 'summer', 'autumn'];
  const vals = keys.map((k) => Number(share[k]));
  if (vals.some((v) => !Number.isFinite(v) || v < 0)) return null;
  const total = vals.reduce((a, b) => a + b, 0);
  if (total <= 0 || Math.abs(total - 1) > 0.02) return null;
  return Object.fromEntries(keys.map((k, i) => [k, vals[i] / total]));
}

function buildActionLine({ decision, risk, orderPlan, total, account }) {
  if (decision.buyLocked && decision.stage !== 'WATCH') {
    return '오늘은 매수·비중확대를 잠그고, 축소·정리만 검토하세요.';
  }
  switch (decision.stage) {
    case 'WATCH':
      return risk.pass
        ? '이번 달은 리밸런싱을 멈추고 데이터·신호를 확인합니다.'
        : '매매 보류. Risk Gate 한도 위반 항목부터 정리하세요.';
    case 'CONFIRM':
      return `목표 차이의 ${Math.round((account.limits.confirmRate ?? EXEC_RULES.confirmRate) * 100)}%만 나눠서 실행하세요.`;
    case 'IMPLEMENT':
      return '실행목표까지 분할 매매(2~3회)로 이동합니다.';
    case 'HOLD':
    default: {
      const moves = orderPlan.orders.filter((o) => o.qty !== 0).length;
      if (!moves) return '밴드(1pp) 안이면 아무것도 하지 않아도 됩니다.';
      return `밴드를 넘는 ${moves}개 종목만 목표 쪽으로 조정하세요.`;
    }
  }
}
