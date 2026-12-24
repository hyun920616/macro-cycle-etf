#!/usr/bin/env node
/**
 * tools/build_strategy_compare.mjs
 *
 * tmp/bt631/bt_3acct_allstatic_k75_out.json (2026-12-24 3계좌 통합 AllStatic-K75 vs ①·③ 실측,
 * ISA 만기세 9.9% 반영)에서 '간이 전략 시뮬레이션' 탭의 전략 비교 카드
 * (app/app.js 안 STRATEGY_COMPARE)에 넣을 요약만 추려
 * audit/core45/strategy-compare-summary.json 으로 저장한다.
 *
 * 2026-12-24 v43 — 2버튼(① Dual-K75 · AllStatic-Def10-K75) + L0 참고 행 + 아카이브(③ Def10-K75) ·
 * 섀도우(AllStatic-K75) 각주용 요약. ISA 만기세는 일반형(계좌별 200만원 공제) 기준.
 *
 * 실행:
 *   node tools/build_strategy_compare.mjs [입력경로] [출력경로]
 *   기본 입력: <repo>/../../tmp/bt631/bt_3acct_allstatic_k75_out.json
 *   기본 출력: <repo>/audit/core45/strategy-compare-summary.json
 *
 * 읽기 전용 도구다 — projects/macro-cycle-pwa-research 와 data/ 파일은 건드리지 않는다.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const IN = process.argv[2] || path.resolve(ROOT, '../../tmp/bt631/bt_3acct_allstatic_k75_out.json');
const OUT = process.argv[3] || path.join(ROOT, 'audit/core45/strategy-compare-summary.json');

const src = JSON.parse(fs.readFileSync(IN, 'utf8'));
const round = (x, d = 3) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : x);

const pickIntegrated = (r) => {
  const g = r.isaMaturityTax?.general || {};
  const s = r.isaMaturityTax?.seomin || {};
  return {
    label: r.label,
    window: r.window,
    years: r.years,
    observations: r.observations,
    contributed: r.contributed,
    value: r.value,
    afterTax: r.afterTax,
    afterTaxMultiple: r.afterTaxMultiple,
    preIsaTaxTakeHome: r.preIsaTaxTakeHome,
    oldAfterTax: r.oldAfterTax,
    liquidationTax: r.liquidationTax,
    realizedTax: r.realizedTax,
    cagr: r.cagr,
    xirr: r.xirr,
    xirrAfterTax: r.xirrAfterTax,
    xirrPreIsaTax: r.xirrPreIsaTax,
    postIsaTaxTakeHomeGeneral: r.postIsaTaxTakeHomeGeneral,
    postIsaTaxTakeHomeSeomin: r.postIsaTaxTakeHomeSeomin,
    xirrPostIsaTaxGeneral: r.xirrPostIsaTaxGeneral,
    xirrPostIsaTaxSeomin: r.xirrPostIsaTaxSeomin,
    postIsaTaxGeneralMultiple: round(r.postIsaTaxTakeHomeGeneral / r.contributed, 3),
    isaMaturityTaxGeneral: g.tax != null ? g.tax : null,
    isaMaturityTaxSeomin: s.tax != null ? s.tax : null,
    isaMaturityTaxSeominSaving: r.isaMaturityTax?.seominSavingVsGeneral != null ? r.isaMaturityTax.seominSavingVsGeneral : null,
    mdd: r.mdd,
    calmar: r.calmar,
    calmarAfterTax: r.calmarAfterTax,
    avgEquityPct: r.avgEquityPct,
    vol: r.vol,
    sharpe: r.sharpe,
    turnover: r.turnover,
    turnoverAmount: r.turnoverAmount,
    worst3y: r.worst3y,
    worst5y: r.worst5y,
    endDrawdownPct: r.endDrawdownPct,
    ongoingUnderwater: r.ongoingUnderwater || null,
    subperiods: r.subperiods || null,
  };
};

/* 계좌별 전략 → 그 전략이 쓰인 통합 전략(콤보)에서 ISA 만기세(일반형) 계좌 몫을 찾는다.
 * perAccount itself does not carry ISA maturity tax fields, so we attach the verified per-account
 * general-type tax from integrated[*].full.isaMaturityTax.perAccount. */
const COMBOS = ['L0', 'Dual-K75_Core45', 'Def10-K75_Core45', 'AllStatic-K75', 'AllStatic-Def10-K75'];
const ACCOUNT_STRATS = {
  'us-direct': ['L0', 'A_B5', 'A_B5_Def10'],
  'us-isa': ['L0', 'A_B5'],
  'kospi-isa': ['L0', 'K75_Core45', 'A_B5_K75'],
};
const COMBO_ACCOUNTS = {
  L0: { 'us-direct': 'L0', 'us-isa': 'L0', 'kospi-isa': 'L0' },
  'Dual-K75_Core45': { 'us-direct': 'A_B5', 'us-isa': 'A_B5', 'kospi-isa': 'K75_Core45' },
  'Def10-K75_Core45': { 'us-direct': 'A_B5_Def10', 'us-isa': 'A_B5', 'kospi-isa': 'K75_Core45' },
  'AllStatic-K75': { 'us-direct': 'A_B5', 'us-isa': 'A_B5', 'kospi-isa': 'A_B5_K75' },
  'AllStatic-Def10-K75': { 'us-direct': 'A_B5_Def10', 'us-isa': 'A_B5', 'kospi-isa': 'A_B5_K75' },
};
function isaTaxGeneralFor(accountId, strategy) {
  if (accountId === 'us-direct') return 0;
  for (const combo of COMBOS) {
    if (COMBO_ACCOUNTS[combo][accountId] !== strategy) continue;
    const per = src.integrated[combo]?.full?.isaMaturityTax?.perAccount?.[accountId];
    if (per && per.taxGeneral != null) return per.taxGeneral;
  }
  return null;
}

const pickAccount = (r) => {
  const isaTax = isaTaxGeneralFor(r.account, r.strategy);
  const postIsaTaxTakeHomeGeneral = isaTax == null ? null : r.account === 'us-direct' ? r.afterTax : r.value - isaTax;
  return {
    account: r.account,
    window: r.window,
    years: r.years,
    observations: r.observations,
    contributed: r.contributed,
    value: r.value,
    afterTax: r.afterTax,
    afterTaxMultiple: r.afterTaxMultiple,
    oldAfterTax: r.oldAfterTax,
    liquidationTax: r.liquidationTax,
    unrealizedGain: r.unrealizedGain,
    realizedTax: r.realizedTax,
    cagr: r.cagr,
    xirr: r.xirr,
    xirrAfterTax: r.xirrAfterTax,
    isaTaxGeneral: isaTax,
    postIsaTaxTakeHomeGeneral,
    mdd: r.mdd,
    mddPrecise: r.mddPrecise,
    mddPeak: r.mddPeak,
    mddTrough: r.mddTrough,
    recoveryMonths: r.recoveryMonths,
    recovered: r.recovered,
    calmar: r.calmar,
    calmarAfterTax: r.calmarAfterTax,
    avgEquityPct: r.avgEquityPct,
    turnover: r.turnover,
    worst3y: r.worst3y,
    worst5y: r.worst5y,
    endDrawdownPct: r.endDrawdownPct,
    ongoingUnderwater: r.ongoingUnderwater || null,
    stockCapLog: r.stockCapLog
      ? { capPct: r.stockCapLog.capPct, checks: r.stockCapLog.checks, triggered: r.stockCapLog.triggered, maxStockBeforePct: r.stockCapLog.maxStockBeforePct }
      : null,
  };
};

const out = {
  schema: 'strategy-compare-summary/v2',
  meta: {
    generatedAt: src.meta.generatedAt,
    dataBuiltAt: src.meta.dataBuiltAt,
    dataEndDate: src.meta.endDate,
    source: 'tmp/bt631/bt_3acct_allstatic_k75_out.json',
    taxNote: 'ISA 만기세 9.9% 반영(일반형 계좌별 200만원 공제) + 미국 직투 22% 수정 세금(실현차익 + 잔여 미실현손익 청산세) · 세후 XIRR',
    legacyTaxNote: '기존 엔진(bt_core45_out.json)은 ISA 만기세 전 기준이라 이 카드 수치와 다릅니다.',
    caveat: 'ISA 1인 1계좌·총납입 1억원 한도 미반영 — 절대 금액보다 전략 간 상대 비교로만 해석하세요. ISA 만기세는 보수적 상한(배당·자본차익 구분 없이 순이익 전액 9.9%; 일반형 계좌당 200만원·서민형 400만원 공제, 서민형은 2계좌 합 39.6만원 절감). 표본은 22년 1개 경로입니다.',
    gateNote: '게이트: 전 기간 통합 |MDD| ≤ 22.90% · 한국 ISA |MDD| ≤ 35% · 연 회전율 ≤ 15.0%',
    amounts: src.meta.amounts,
    windows: {
      full: { start: '2004-11-18', end: '2026-12-18', note: '3계좌 통합 · 한국 ISA는 2017-10-17 합류' },
      y2017: { start: '2017-10-17', end: '2026-12-18', note: '3계좌 공통기간' },
    },
  },
  presets: {
    'allstatic-def10-k75': {
      label: 'AllStatic-Def10-K75',
      short: 'AllStatic-Def10-K75',
      badge: '완전고정 방어형',
      combo: 'AllStatic-Def10-K75',
      accounts: { 'us-direct': 'A_B5_Def10', 'us-isa': 'A_B5', 'kospi-isa': 'A_B5_K75' },
      rule: '미국 직투 Def10(코어 45.00% · 섹터 7종 24.75% · SGOV 8.50% · IEF 10.00% · TLT 3.00% · GLD 8.75% · ±5%p · C6 OFF) · 미국 ISA A_B5(4계절 평균 고정 · ±5%p · C6 OFF) · 한국 ISA A_B5_K75(4계절 평균 고정 · 계절 신호 미적용 · 코어 069500 51.25% 고정 · 주식 75% 상한·비주식 25% · ±5%p · C6 OFF)',
      gate: 'PASS',
      gateText: '통과 — 전 기간 MDD −21.30% · 2017~ 공통 −22.82% 통과 · 연 회전율 7.2%',
      verified: true,
    },
    'dual-k75': {
      label: '① Dual-K75',
      short: '① Dual-K75',
      badge: '수익 우선형',
      combo: 'Dual-K75_Core45',
      accounts: { 'us-direct': 'A_B5', 'us-isa': 'A_B5', 'kospi-isa': 'K75_Core45' },
      rule: '미국 직투·미국 ISA A_B5(4계절 평균 고정 · ±5%p · C6 OFF) · 한국 ISA K75_Core45(L0 + C6 ON · CYCLE 35% 상한 · 주식 75% 상한·비주식 25% · 코어 45% 하한 사수 · ±1%p · 계절 신호 적용)',
      gate: 'PASS',
      gateText: '통과 — 전 기간 MDD −22.86% · 연 회전율 12.2% (2017~ 공통 −23.20%는 참고)',
      verified: true,
    },
    l0: {
      label: 'L0 (오리지널 4계절)',
      short: 'L0 (참고·미통과)',
      badge: '게이트 미통과 · 비교용',
      combo: 'L0',
      accounts: { 'us-direct': 'L0', 'us-isa': 'L0', 'kospi-isa': 'L0' },
      rule: '3계좌 모두 L0(국면 혼합 4계절) · 밴드 ±1%p · C6 ON · 역사적 벤치마크 참고용(실전 폐기)',
      gate: 'FAIL',
      gateText: 'FAIL — 한국 ISA MDD −36.73% · 연 회전율 228.5%',
      legacy: true,
      archived: true,
    },
  },
  archived: {
    def10k75: {
      label: '③ Def10-K75 (Core45)',
      combo: 'Def10-K75_Core45',
      accounts: { 'us-direct': 'A_B5_Def10', 'us-isa': 'A_B5', 'kospi-isa': 'K75_Core45' },
      legacyIds: ['def10-k75-c45', 'def10k75'],
      note: '2026-12-24 합의로 아카이브 — 실전 폐기·재현용 보존(운영 버튼 아님)',
    },
  },
  shadow: {
    'allstatic-k75': {
      label: 'AllStatic-K75',
      combo: 'AllStatic-K75',
      accounts: { 'us-direct': 'A_B5', 'us-isa': 'A_B5', 'kospi-isa': 'A_B5_K75' },
      gate: 'FAIL',
      reason: '전 기간 MDD −22.94%로 감내선 −22.90%를 0.04%p 초과 — 운영 버튼 금지·섀도우 보존(차기 연구·재심사 후보)',
    },
  },
  integrated: {},
  perAccount: {},
  gates: src.gates,
  ruleChecks: {
    K75_Core45: src.ruleChecks.K75_Core45,
    A_B5_K75: src.ruleChecks.A_B5_K75,
    /* 2026-12-24 보고서 §5-1 / bt_core45 core45Check.targetLog — K75_Core45 월말 목표 111/111 통과 */
    k75TargetLog: { months: 111, minCore: 45, maxStock: 75, minNonStock: 25, allPass: true },
  },
  comparisons: src.comparisons,
};

for (const combo of COMBOS) {
  out.integrated[combo] = {
    full: pickIntegrated(src.integrated[combo].full),
    y2017: pickIntegrated(src.integrated[combo].y2017),
  };
}
for (const [id, strats] of Object.entries(ACCOUNT_STRATS)) {
  out.perAccount[id] = {};
  for (const st of strats) {
    const raw = src.perAccount[id][st];
    if (!raw) continue;
    out.perAccount[id][st] = pickAccount({ ...raw, strategy: st });
  }
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
console.log('written', path.relative(ROOT, OUT), fs.statSync(OUT).size, 'bytes');
