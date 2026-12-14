/**
 * macro-cycle-pwa / engine/gates.js
 *
 * 데이터 품질 → 모멘텀 → 이익·밸류에이션 → Signal Gate → Stop List.
 * 엑셀 V3.1 의 판정 규칙을 그대로 옮기되, 6라운드에서 합의한 코드 가드를 끼워 넣었다.
 *  - 음수·0 P/E 차단(적자 ETF를 '저평가 +1'로 만들지 않는다)
 *  - 결측을 다른 ETF로 재분배하지 않는다(차단분은 현금성 대기로)
 *  - 경계 등호를 문서화하고 >= 로 확정
 */
import { FRESHNESS, GATE_RULES, STOP_LIST, stopListFor, CASH_PARK_NOTE } from './model.js';

const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);

/* ------------------------------------------------------------------ *
 * 1) 데이터 품질 — 엑셀 Macro_Input L/M열, V3_Control B6
 * ------------------------------------------------------------------ */

export function daysBetween(asOf, dateStr) {
  if (!dateStr) return null;
  const a = new Date(`${asOf}T00:00:00Z`);
  const b = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  return Math.round((a.getTime() - b.getTime()) / 86400000);
}

export function freshnessOf(obsDate, allowDays, asOf) {
  if (!obsDate) return { status: 'DATE INPUT', elapsed: null, obsMonth: null };
  const elapsed = daysBetween(asOf, obsDate);
  if (elapsed === null) return { status: 'DATE INPUT', elapsed: null, obsMonth: null };
  const obsMonth = String(obsDate).slice(0, 7);
  if (elapsed <= allowDays) return { status: 'FRESH', elapsed, obsMonth };
  if (elapsed <= allowDays * FRESHNESS.watchFactor) return { status: 'WATCH', elapsed, obsMonth };
  return { status: 'STALE', elapsed, obsMonth };
}

/**
 * 판정 기준월 — 지표들의 관측월 중 가장 많이 겹치는 달(동률이면 최근 달).
 *  C1: 엑셀 스냅숏은 10월 지표가 다수이고, GDP(9월)·일별 신용지표(11월)처럼
 *  관측월이 다른 지표가 섞여 있다. '오늘'이 아니라 이 달을 기준월로 표기한다.
 */
export function verdictMonthOf(rows) {
  const counts = {};
  for (const r of rows) {
    if (!r.obsMonth) continue;
    counts[r.obsMonth] = (counts[r.obsMonth] || 0) + 1;
  }
  let best = null;
  for (const [m, n] of Object.entries(counts)) {
    if (!best || n > best.n || (n === best.n && m > best.m)) best = { m, n };
  }
  return best ? best.m : null;
}

export function dataQuality(market, indicators, asOf, snapshot = null) {
  // 판정 기준월을 먼저 정하고, 모든 행에 같은 값으로 적는다(행마다 다른 관측월은 obsMonth 로 따로 보인다).
  const obsMonths = indicators.map((ind) => (ind.obsDate ? String(ind.obsDate).slice(0, 7) : null));
  const verdictMonth = verdictMonthOf(obsMonths.map((m) => ({ obsMonth: m }))) || String(asOf || '').slice(0, 7) || null;
  const rows = indicators.map((ind) => {
    const f = freshnessOf(ind.obsDate, ind.allowDays ?? 45, asOf);
    return {
      id: ind.id,
      label: ind.label,
      obsDate: ind.obsDate,
      allowDays: ind.allowDays,
      refMonth: verdictMonth,
      /* 18라운드 ⑤ — 자동 수집 7개와 수동 3개를 행마다 구분한다(수집일도 지표별로 다르다). */
      auto: Boolean(ind.auto),
      autoSource: ind.autoSource || ind.source || null,
      collectedAt: ind.collectedAt || (snapshot && snapshot.collectedAt) || null,
      collectedKind: (snapshot && snapshot.kind) || null,
      releaseDate: ind.releaseDate || null,
      nextRelease: ind.nextRelease || null,
      ...f,
    };
  });
  const count = (s) => rows.filter((r) => r.status === s).length;
  const stale = count('STALE');
  const watch = count('WATCH');
  const dateInput = count('DATE INPUT');
  let quality = 'HIGH';
  if (dateInput > 0 || stale >= FRESHNESS.lowStaleCount) quality = 'LOW';
  else if (stale === 1 || watch >= FRESHNESS.mediumWatchCount) quality = 'MEDIUM';
  return {
    market,
    asOf,
    quality,
    verdictMonth,
    snapshot: snapshot || null,
    counts: { FRESH: count('FRESH'), WATCH: watch, STALE: stale, 'DATE INPUT': dateInput },
    freshRatio: rows.length ? count('FRESH') / rows.length : 0,
    rows,
    locked: quality === 'LOW',
    note:
      quality === 'LOW'
        ? '관측일 누락 또는 STALE 누적 → 최종 실행단계를 WATCH로 잠급니다. 매수부터 하지 말고 J열 날짜·최신값을 점검하세요.'
        : null,
  };
}

/* ------------------------------------------------------------------ *
 * 2) 모멘텀 — 엑셀 Momentum J열
 * ------------------------------------------------------------------ */

export function momentumVerdict(price, ma50, ma200) {
  const c = num(price);
  const m50 = num(ma50);
  const m200 = num(ma200);
  if (!c || !m50 || !m200) return { verdict: '입력 필요', score: 0 };
  if (c > m50 && m50 > m200) return { verdict: '강세', score: 1 };
  if (c < m200 && m50 < m200) return { verdict: '약세', score: -1 };
  return { verdict: '중립', score: 0 };
}

export function momentumTable(rows) {
  return rows.map((r) => {
    const v = momentumVerdict(r.price, r.ma50, r.ma200);
    const rangePos =
      num(r.high52) && num(r.low52) && r.high52 !== r.low52 && num(r.price)
        ? (r.price - r.low52) / (r.high52 - r.low52)
        : null;
    return { ...r, verdict: v.verdict, score: v.score, rangePosition: rangePos };
  });
}

/* ------------------------------------------------------------------ *
 * 3) Fundamental Gates — 엑셀 Fundamental_Gates F/H/L/N열
 * ------------------------------------------------------------------ */

export function earningsGate(row) {
  const gateType = (row.gateType || 'NON-EQUITY').toUpperCase();
  if (gateType !== 'EQUITY') return { value: 0, raw: null, reason: 'NON-EQUITY(주식형 아님) → 중립 0' };
  const rev = num(row.epsRevision3m);
  const growth = num(row.fwdEpsGrowth);
  if (rev === null || growth === null) {
    return { value: 0, raw: null, missing: true, reason: 'EPS Revision·Forward EPS Growth 결측 → 중립 0' };
  }
  const { epsRevisionMin, fwdGrowthMin } = GATE_RULES.earningsPositive;
  const { epsRevisionMax, fwdGrowthMax } = GATE_RULES.earningsNegative;
  if (rev >= epsRevisionMin && growth > fwdGrowthMin) return { value: 1, raw: 1, reason: 'EPS Revision ≥ 0 & 성장 > 0' };
  if (rev <= epsRevisionMax || growth < fwdGrowthMax) return { value: -1, raw: -1, reason: 'EPS Revision ≤ −2 또는 성장 < 0' };
  return { value: 0, raw: 0, reason: '그 외 → 중립 0' };
}

/**
 * 밸류에이션. 6라운드 코드 가드:
 *  - Forward P/E ≤ 0 (적자) → 판정 불가·중립. (음수를 나누면 비율이 음수가 되어 '저평가'로 뒤집히는 버그 차단)
 *  - 5Y 중앙값 ≤ 0 또는 결측 → 중립.
 */
export function valuationGate(row) {
  const gateType = (row.gateType || 'NON-EQUITY').toUpperCase();
  if (gateType !== 'EQUITY') return { value: 0, ratio: null, reason: 'NON-EQUITY → 중립 0' };
  const pe = num(row.fwdPE);
  const median = num(row.medianPE5y);
  if (pe === null || median === null) {
    return { value: 0, ratio: null, missing: true, reason: 'Forward P/E 또는 5Y 중앙값 결측 → 중립 0' };
  }
  if (pe <= 0) {
    return { value: 0, ratio: null, guarded: true, reason: 'Forward P/E ≤ 0(적자) → 판정 불가·중립 0 (저평가 판정 금지)' };
  }
  if (median <= 0) {
    return { value: 0, ratio: null, guarded: true, reason: '5Y Median P/E ≤ 0 → 판정 불가·중립 0' };
  }
  const ratio = pe / median;
  if (ratio <= GATE_RULES.valuationCheap) return { value: 1, ratio, reason: 'P/E ÷ 5Y 중앙 ≤ 0.90' };
  if (ratio >= GATE_RULES.valuationExpensive) return { value: -1, ratio, reason: 'P/E ÷ 5Y 중앙 ≥ 1.15' };
  return { value: 0, ratio, reason: '0.90 초과 1.15 미만 → 중립 0' };
}

export function fundamentalTable(rows, overrides = {}) {
  return rows.map((row) => {
    const o = overrides[row.symbol] || {};
    const e = earningsGate(row);
    const v = valuationGate(row);
    const earningsFinal = num(o.earningsOverride) ?? e.value;
    const valuationFinal = num(o.valuationOverride) ?? v.value;
    return {
      symbol: row.symbol,
      role: row.role,
      gateType: row.gateType,
      earnings: earningsFinal,
      valuation: valuationFinal,
      earningsAuto: e,
      valuationAuto: v,
      overridden: num(o.earningsOverride) !== null || num(o.valuationOverride) !== null,
      fwdPE: num(row.fwdPE),
      medianPE5y: num(row.medianPE5y),
    };
  });
}

/** 이익축 재료: 주식형 ETF 의 Earnings 신호 평균(가용 비율 함께). */
export function profitAxisInput(fundamentals) {
  const equity = fundamentals.filter((f) => (f.gateType || '').toUpperCase() === 'EQUITY');
  if (!equity.length) {
    return { available: false, availability: 0, score: 0, note: '주식형 ETF 가 없습니다.' };
  }
  const withData = equity.filter((f) => f.earningsAuto.raw !== null && f.earningsAuto.raw !== undefined);
  const availability = withData.length / equity.length;
  if (availability < 0.5) {
    return {
      available: false,
      availability,
      score: 0,
      note: `EPS Revision·Forward EPS Growth 입력이 ${Math.round(availability * 100)}%뿐이라 이익축을 비웁니다(분기 입력).`,
    };
  }
  const mean = withData.reduce((s, f) => s + f.earningsAuto.raw, 0) / withData.length;
  return { available: true, availability, score: mean, note: null, sample: withData.length };
}

/* ------------------------------------------------------------------ *
 * 4) Signal Gate — 엑셀 Signal_Gates H/I/J/K열
 * ------------------------------------------------------------------ */

export function gateScore(earnings, momentum, valuation) {
  const e = num(earnings) ?? 0;
  const m = num(momentum) ?? 0;
  const v = num(valuation) ?? 0;
  const raw =
    GATE_RULES.base +
    GATE_RULES.earningsWeight * e +
    GATE_RULES.momentumWeight * m +
    GATE_RULES.valuationWeight * v;
  return Math.max(0, Math.min(100, raw));
}

export function gateVerdict(role, earnings, momentum, score) {
  if (role === 'CORE') return 'CORE'; // CORE는 Gate로 신규 확대를 막지 않는다(엑셀 I4 텍스트 고정)
  const e = num(earnings) ?? 0;
  const m = num(momentum) ?? 0;
  if (e === -1 && m === -1) return 'BLOCK';
  if (score >= GATE_RULES.passScore) return 'PASS';
  if (score < GATE_RULES.cautionScore) return 'CAUTION';
  return 'NEUTRAL';
}

/**
 * 한 ETF 의 Gate 목표비중.
 *  - 전략목표 ≤ 현재비중(감축)이면 Gate 가 막지 않는다.
 *  - BLOCK 은 현재비중까지만, CAUTION 은 증가분의 절반만.
 */
export function gateTargetFor({ role, currentPct, strategyPct, earnings, momentum, valuation, verdict }) {
  const c = currentPct || 0;
  const d = strategyPct || 0;
  const score = gateScore(earnings, momentum, valuation);
  const v = verdict || gateVerdict(role, earnings, momentum, score);
  if (d <= c) return { target: d, verdict: v, score, constrained: false };
  if (v === 'BLOCK') return { target: c, verdict: v, score, constrained: true };
  if (v === 'CAUTION') {
    return { target: c + (d - c) * GATE_RULES.cautionScale, verdict: v, score, constrained: true };
  }
  return { target: d, verdict: v, score, constrained: false };
}

/**
 * Signal Gate 표 전체 + 현금성 대기로 밀린 비중 처리.
 * 엑셀: SGOV(또는 KOFR) K = J + MAX(0, 100 − SUM(J))
 * 6라운드 가드: 밀린 비중은 '다른 ETF'로 재분배하지 않고 현금성 대기로만 간다.
 */
export function signalGates({ etfs, currentWeights, strategyWeights, fundamentals, momentum, cashParkKey }) {
  const fmap = new Map(fundamentals.map((f) => [f.symbol, f]));
  const mmap = new Map(momentum.map((m) => [m.symbol, m]));
  const rows = etfs.map((etf) => {
    const f = fmap.get(etf.key);
    const m = mmap.get(etf.key);
    const earnings = f ? f.earnings : 0;
    const valuation = f ? f.valuation : 0;
    const momentumScore = m ? m.score : 0;
    const currentPct = currentWeights[etf.key] ?? 0;
    const strategyPct = strategyWeights[etf.key] ?? 0;
    const gateType = (f?.gateType || 'NON-EQUITY').toUpperCase();
    const gt = gateTargetFor({
      role: etf.role,
      currentPct,
      strategyPct,
      earnings,
      momentum: momentumScore,
      valuation,
    });
    // 무주식(채권·금·현금)은 Earnings·Valuation 입력 대상이 아니다.
    //  → 모멘텀만으로 목표를 절반 깎지 않도록 NEUTRAL 로 고정한다(직투·한국 시트의 처리와 일치).
    const isEquity = gateType === 'EQUITY';
    const verdict = isEquity ? gt.verdict : etf.role === 'CORE' ? 'CORE' : 'NEUTRAL';
    const target = isEquity ? gt.target : strategyPct;
    return {
      etf: etf.key,
      name: etf.name,
      role: etf.role,
      gateType,
      currentPct,
      strategyPct,
      earnings,
      momentum: momentumScore,
      momentumVerdict: m ? m.verdict : '입력 필요',
      valuation,
      gateScore: gt.score,
      verdict,
      primaryPct: target,
      finalPct: target,
      constrained: isEquity && gt.constrained,
      missing: {
        earnings: Boolean(f && f.earningsAuto.missing),
        valuation: Boolean(f && f.valuationAuto.missing),
        momentum: !m || m.verdict === '입력 필요',
      },
    };
  });

  const primarySum = rows.reduce((s, r) => s + r.primaryPct, 0);
  const deficit = Math.max(0, 100 - primarySum);
  const park = rows.find((r) => r.etf === cashParkKey);
  if (park && deficit > 1e-9) park.finalPct = park.primaryPct + deficit;
  const finalSum = rows.reduce((s, r) => s + r.finalPct, 0);

  return {
    rows,
    totals: { current: sum(rows, 'currentPct'), strategy: sum(rows, 'strategyPct'), primary: primarySum, final: finalSum },
    parkedPct: park ? deficit : 0,
    parkKey: cashParkKey,
    parkNote: CASH_PARK_NOTE[cashParkKey] || null,
    totalOk: Math.abs(finalSum - 100) < 1e-6,
    // Gate 로 막혀 목표에 못 미친 정도(현금성 대기로 간 비중)
    blockedPct: rows.reduce((s, r) => s + Math.max(0, r.strategyPct - r.primaryPct), 0),
  };
}

function sum(rows, field) {
  return rows.reduce((s, r) => s + (r[field] || 0), 0);
}

/* ------------------------------------------------------------------ *
 * 5) Stop List — 매수 Hard Lock / 매도 대피 플레이북
 * ------------------------------------------------------------------ */

/** @param {object} answers 5문항 답
 *  @param {'us'|'kr'} market  계좌 시장 — 3번 문항 문구가 시장별로 다르다(19라운드 P0-2). */
export function evaluateStopList(answers = {}, market = 'us') {
  const answerOf = (id) => {
    const a = answers[id];
    if (!a) return 'unchecked';
    if (a.value === 'yes' || a.value === 'no' || a.value === 'unchecked') return a.value;
    if (a.checked === true) return 'yes';
    if (a.checked === false) return 'no';
    return 'unchecked';
  };
  const items = stopListFor(market).map((q) => {
    const answer = answerOf(q.id);
    return {
      ...q,
      answer,
      checked: answer === 'yes',
      unanswered: answer === 'unchecked',
      reason: answers[q.id]?.reason || '',
    };
  });
  const yes = items.filter((i) => i.checked);
  const unchecked = items.filter((i) => i.unanswered);
  const complete = unchecked.length === 0;
  return {
    items,
    yesCount: yes.length,
    uncheckedCount: unchecked.length,
    complete,
    buyLocked: yes.length > 0,
    sellAllowed: true,
    headline:
      yes.length > 0
        ? `Stop List ${yes.length}개 해당 → 오늘 매수·비중확대는 잠깁니다(매도·축소만 가능).`
        : !complete
          ? `Stop List ${unchecked.length}개 미점검 — 점검을 마치기 전에는 매매를 확정하지 않습니다.`
          : 'Stop List 5개 모두 점검 완료·해당 없음 → 계획된 리밸런싱을 진행할 수 있습니다.',
  };
}
