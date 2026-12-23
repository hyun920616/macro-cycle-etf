#!/usr/bin/env node
/**
 * tools/build_strategy_compare.mjs
 *
 * tmp/bt631/bt_core45_out.json (2026-12-22 K75 vs K75_Core45 실측)에서
 * '간이 전략 시뮬레이션' 탭의 3전략 비교 카드(app/app.js 안 STRATEGY_COMPARE)에 넣을
 * 요약만 추려 audit/core45/strategy-compare-summary.json 으로 저장한다.
 *
 * 실행:
 *   node tools/build_strategy_compare.mjs [입력경로] [출력경로]
 *   기본 입력: <repo>/../../tmp/bt631/bt_core45_out.json
 *   기본 출력: <repo>/audit/core45/strategy-compare-summary.json
 *
 * 읽기 전용 도구다 — projects/macro-cycle-pwa-research 와 data/ 파일은 건드리지 않는다.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const IN = process.argv[2] || path.resolve(ROOT, '../../tmp/bt631/bt_core45_out.json');
const OUT = process.argv[3] || path.join(ROOT, 'audit/core45/strategy-compare-summary.json');

const src = JSON.parse(fs.readFileSync(IN, 'utf8'));

const pickIntegrated = (r) => ({
  label: r.label,
  window: r.window,
  years: r.years,
  observations: r.observations,
  contributed: r.contributed,
  value: r.value,
  afterTax: r.afterTax,
  afterTaxMultiple: r.afterTaxMultiple,
  liquidationTax: r.liquidationTax,
  realizedTax: r.realizedTax,
  cagr: r.cagr,
  xirr: r.xirr,
  xirrAfterTax: r.xirrAfterTax,
  mdd: r.mdd,
  calmar: r.calmar,
  calmarAfterTax: r.calmarAfterTax,
  avgEquityPct: r.avgEquityPct,
  vol: r.vol,
  sharpe: r.sharpe,
  turnover: r.turnover,
  worst3y: r.worst3y,
  worst5y: r.worst5y,
  endDrawdownPct: r.endDrawdownPct,
  ongoingUnderwater: r.ongoingUnderwater || null,
  subperiods: r.subperiods || null,
});

const pickAccount = (r) => ({
  account: r.account,
  window: r.window,
  years: r.years,
  observations: r.observations,
  contributed: r.contributed,
  value: r.value,
  afterTax: r.afterTax,
  afterTaxMultiple: r.afterTaxMultiple,
  liquidationTax: r.liquidationTax,
  unrealizedGain: r.unrealizedGain,
  realizedTax: r.realizedTax,
  cagr: r.cagr,
  xirr: r.xirr,
  xirrAfterTax: r.xirrAfterTax,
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
});

const COMBOS = ['L0', 'Dual-K75_Core45', 'Def10-K75_Core45'];
const ACCOUNT_STRATS = {
  'us-direct': ['L0', 'A_B5', 'A_B5_Def10'],
  'us-isa': ['L0', 'A_B5'],
  'kospi-isa': ['L0', 'K75_Core45'],
};

const out = {
  schema: 'strategy-compare-summary/v1',
  meta: {
    generatedAt: src.meta.generatedAt,
    dataBuiltAt: src.meta.dataBuiltAt,
    dataEndDate: src.meta.endDate,
    source: 'tmp/bt631/bt_core45_out.json',
    taxNote: '수정 세금 기준 — 잔여 미실현손익 22% 청산세 + 세후 XIRR',
    amounts: src.meta.amounts,
    windows: {
      full: { start: '2004-11-18', end: '2026-12-18', note: '3계좌 통합 · 한국 ISA는 2017-10-17 합류' },
      y2017: { start: '2017-10-17', end: '2026-12-18', note: '3계좌 공통기간' },
    },
  },
  presets: {
    l0: {
      label: '오리지널 4계절',
      short: '오리지널 4계절',
      combo: 'L0',
      accounts: { 'us-direct': 'L0', 'us-isa': 'L0', 'kospi-isa': 'L0' },
      rule: '3계좌 모두 L0(국면 혼합 4계절) · 밴드 ±1%p · C6 ON · 기존 앱 그대로(초기 기본값)',
    },
    'dual-k75-c45': {
      label: '① Dual-K75 (Core45)',
      short: '① Dual-K75',
      combo: 'Dual-K75_Core45',
      accounts: { 'us-direct': 'A_B5', 'us-isa': 'A_B5', 'kospi-isa': 'K75_Core45' },
      rule: '미국 직투·미국 ISA A_B5(4계절 평균 고정 · ±5%p · C6 OFF) · 한국 ISA K75_Core45(L0 + C6 ON · CYCLE 35% 상한 · 주식 75% 상한·비주식 25% · 코어 45% 하한 사수 · ±1%p)',
    },
    'def10-k75-c45': {
      label: '③ Def10-K75 (Core45)',
      short: '③ Def10-K75',
      combo: 'Def10-K75_Core45',
      accounts: { 'us-direct': 'A_B5_Def10', 'us-isa': 'A_B5', 'kospi-isa': 'K75_Core45' },
      rule: '미국 직투 Def10(코어 45.00% · 섹터 7종 24.75% · SGOV 8.50% · IEF 10.00% · TLT 3.00% · GLD 8.75% · ±5%p · C6 OFF) · 미국 ISA A_B5 · 한국 ISA K75_Core45(①과 동일)',
    },
  },
  integrated: {},
  perAccount: {},
  core45Check: {
    targetLog: {
      months: src.core45Check.targetLog.months,
      minCore: src.core45Check.targetLog.minCore,
      maxStock: src.core45Check.targetLog.maxStock,
      minNonStock: src.core45Check.targetLog.minNonStock,
      allPass: src.core45Check.targetLog.allPass,
      violationCounts: src.core45Check.targetLog.violationCounts,
      floorAppliedMonths: src.core45Check.targetLog.floorAppliedMonths.map((m) => ({
        month: m.month, season: m.season, c6cap: m.c6cap, coreBefore: m.coreBefore, shortfall: m.shortfall,
        coreAfter: m.coreAfter, stockAfter: m.stockAfter, nonStockAfter: m.nonStockAfter, kofr: m.kofr, bond: m.bond,
      })),
    },
  },
};

for (const combo of COMBOS) {
  out.integrated[combo] = {
    full: pickIntegrated(src.integrated[combo].full),
    y2017: pickIntegrated(src.integrated[combo].y2017),
  };
}
for (const [id, strats] of Object.entries(ACCOUNT_STRATS)) {
  out.perAccount[id] = {};
  for (const st of strats) out.perAccount[id][st] = pickAccount(src.perAccount[id][st]);
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
console.log('written', path.relative(ROOT, OUT), fs.statSync(OUT).size, 'bytes');
