#!/usr/bin/env node
/**
 * tools/build_v44_compare.mjs
 *
 * tmp/bt631/bt_v44_bench_out.json (2026-12-24 3계좌 통합 6전술 실측 — 운영·비교 3전술 +
 * 벤치마크 3전술(올웨더·60/40·S&P 500 100%), ISA 만기세 9.9% 반영)에서
 * 3번 탭 '전략 비교' 카드의 v44 비교 차트·요약표에 넣을 데이터만 추려
 * audit/core45/v44-compare-series.json 으로 저장한다.
 *
 *  - 차트 시계열: 월별(월말) 평가액(억 원 · 청산세 전) · 단위가치(TWR 지수) · 낙폭(그 달 최저 · 일별 고점 기준)
 *  - 요약: 전 기간(2004-11-18~2026-12-18) / 공통기간(2017-10-17~2026-12-18)
 *    TWR · 세후 XIRR · MDD · 세후 최종자산(일반형) · 연 회전율 등
 *  - 재현성: 기존 3전술(AllStatic-Def10-K75 · ① Dual-K75 · L0)은 v43 실측과 100% 일치(parity.allMatch)일 때만 내보낸다.
 *
 * 실행:
 *   node tools/build_v44_compare.mjs [입력경로] [출력경로] [--embed]
 *   기본 입력: <repo>/../../tmp/bt631/bt_v44_bench_out.json
 *   기본 출력: <repo>/audit/core45/v44-compare-series.json
 *   --embed: app/app.js 의 /* ---- V44-COMPARE-DATA-START ---- *\/ ~ END 사이에 같은 JSON 을 심는다.
 *
 * 읽기 전용 도구다 — projects/macro-cycle-pwa-research 와 data/ 파일은 건드리지 않는다.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2).filter((a) => a !== '--embed');
const EMBED = process.argv.includes('--embed');
const IN = args[0] || path.resolve(ROOT, '../../tmp/bt631/bt_v44_bench_out.json');
const OUT = args[1] || path.join(ROOT, 'audit/core45/v44-compare-series.json');

const src = JSON.parse(fs.readFileSync(IN, 'utf8'));
const round = (x, d = 3) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : x);

/* 6전술 — 키·표시명·색·기본 표시 여부 (기본 표시: AllStatic-Def10-K75 · ① Dual-K75 · 올웨더 · S&P 500 100%) */
const STRATS = [
  {
    key: 'allstatic-def10-k75', combo: 'AllStatic-Def10-K75', label: 'AllStatic-Def10-K75', short: 'AllStatic-Def10-K75',
    kind: 'operating', badge: '운영 · 기본', defaultOn: true, color: '#2f6d4f',
    rule: '운영 기본 전략 — 미국 직투 Def10(±5%p·C6 OFF) · 미국 ISA A_B5 · 한국 ISA A_B5_K75(±5%p·C6 OFF·계절 신호 미적용)',
  },
  {
    key: 'dual-k75', combo: 'Dual-K75_Core45', label: '① Dual-K75', short: '① Dual-K75',
    kind: 'operating', badge: '운영', defaultOn: true, color: '#2563eb',
    rule: '운영 수익 우선형 — 미국 직투·미국 ISA A_B5 · 한국 ISA K75_Core45(C6 ON · 주식 75% 상한 · 코어 45% 사수 · ±1%p)',
  },
  {
    key: 'l0', combo: 'L0', label: 'L0 (오리지널 4계절)', short: 'L0',
    kind: 'reference', badge: '참고 · 미통과', defaultOn: false, color: '#8a8f86',
    rule: '3계좌 모두 L0(오리지널 4계절 · C6 ON · ±1%p) — 역사적 벤치마크 참고용(실전 폐기)',
  },
  {
    key: 'all-weather', combo: 'Bench-AllWeather', label: '올웨더 (원자재 미포함 프록시)', short: '올웨더',
    kind: 'benchmark', badge: '벤치마크 · 프록시', defaultOn: true, color: '#d97706',
    rule: '주식 30% · 장기국채(TLT) 40% · 중기국채(IEF) 15% · 금(GLD) 15% — 원자재 7.5%는 데이터에 없어 금에 합산한 프록시 · ±5%p 밴드',
    proxy: '원자재(DBC·GSG 등) 가격 시계열이 데이터에 없어 원자재 7.5%를 금(GLD·0064K0)에 합산(금 15%) — 원자재 미포함 프록시',
  },
  {
    key: 'sixty-forty', combo: 'Bench-60-40', label: '60/40', short: '60/40',
    kind: 'benchmark', badge: '벤치마크', defaultOn: false, color: '#7c3aed',
    rule: '주식(S&P 500) 60% · 중기 미국국채(IEF) 40% · ±5%p 밴드',
    proxy: 'S&P 500 = VOO/VTI·379800, 중기 미국국채 = IEF·0091C0',
  },
  {
    key: 'sp500', combo: 'Bench-SP500', label: 'S&P 500 100%', short: 'S&P 500 100%',
    kind: 'benchmark', badge: '벤치마크', defaultOn: true, color: '#c0392b',
    rule: '원화 환산 S&P 500 100% (미국 직투 VOO/VTI · ISA 두 계좌 379800 KODEX 미국S&P500) · 매월 신규 적립만',
    proxy: 'S&P 500 = VOO/VTI·379800(KODEX 미국S&P500, 원화 환산)',
  },
];
const COMBO_OF = Object.fromEntries(STRATS.map((s) => [s.key, s.combo]));

const pickSummary = (r) => ({
  years: r.years, observations: r.observations,
  contributed: r.contributed, value: r.value,
  twr: r.cagr,
  xirrPreIsaTax: r.xirrPreIsaTax, xirrAfterTax: r.xirrPostIsaTaxGeneral,
  mddPrecise: r.mdd.precise, mddPct: r.mdd.pct, mddPeak: r.mdd.peakDate, mddTrough: r.mdd.troughDate,
  mddRecovered: r.mdd.recovered, mddRecoveryMonths: r.mdd.recoveryMonths == null ? null : r.mdd.recoveryMonths,
  preIsaTaxTakeHome: r.preIsaTaxTakeHome,
  postIsaTaxTakeHomeGeneral: r.postIsaTaxTakeHomeGeneral,
  postIsaTaxGeneralMultiple: round(r.postIsaTaxTakeHomeGeneral / r.contributed, 3),
  turnover: r.turnover, feesKRW: r.feesKRW, avgEquityPct: r.avgEquityPct, vol: r.vol, sharpe: r.sharpe,
  worst3y: r.worst3y, worst5y: r.worst5y, endDrawdownPct: r.endDrawdownPct,
  liquidationTax: r.liquidationTax, realizedTax: r.realizedTax,
  isaMaturityTaxGeneral: r.isaMaturityTax?.general?.tax ?? null,
});

/* 차트 시계열은 전 기간·공통기간의 날짜·납입원금이 모든 전술에서 같은지 먼저 확인한다. */
const firstCombo = COMBO_OF[STRATS[0].key];
const dates = { full: src.series[firstCombo].full.dates, y2017: src.series[firstCombo].y2017.dates };
const contributed = { full: src.series[firstCombo].full.contributed, y2017: src.series[firstCombo].y2017.contributed };
for (const s of STRATS) {
  const se = src.series[COMBO_OF[s.key]];
  for (const w of ['full', 'y2017']) {
    if (se[w].dates.join(',') !== dates[w].join(',')) throw new Error(`series dates mismatch: ${s.key} ${w}`);
    if (se[w].contributed.join(',') !== contributed[w].join(',')) throw new Error(`series contributed mismatch: ${s.key} ${w}`);
    if (se[w].value.length !== dates[w].length || se[w].uv.length !== dates[w].length || se[w].mddMin.length !== dates[w].length) {
      throw new Error(`series length mismatch: ${s.key} ${w}`);
    }
  }
}
if (src.parity?.allMatch !== true) throw new Error('v43 재현성 대조 실패 — parity.allMatch 가 true 여야 내보낸다');
if (src.parity?.integratedAllMatch !== true || src.parity?.perAccountAllMatch !== true) throw new Error('v43 재현성 세부 대조 실패');

const out = {
  schema: 'v44-compare-series/v1',
  meta: {
    version: 'v44',
    generatedAt: src.meta.generatedAt,
    dataBuiltAt: src.meta.dataBuiltAt,
    dataEndDate: src.meta.endDate,
    source: 'tmp/bt631/bt_v44_bench_out.json',
    amounts: src.meta.amounts,
    windows: {
      full: { start: '2004-11-18', end: '2026-12-18', label: '전 기간 2004-11~2026-12', note: '3계좌 통합 · 한국 ISA는 2017-10-17 합류' },
      y2017: { start: '2017-10-17', end: '2026-12-18', label: '공통기간 2017-10~2026-12', note: '3계좌 공통기간(전 계좌 재시작)' },
    },
    taxNote:
      'ISA 만기세 9.9%(일반형 계좌별 200만원 공제) · 미국 직투 22% 수정 세금 — ' + src.meta.isaMaturityTax.method + ' ' + src.meta.isaMaturityTax.usDirectTax,
    benchNote:
      '벤치마크 3전술은 운영 전략과 같은 3계좌 납입 스케줄(미국 직투 월 $1,000 · ISA 각 월 100만원 · 연 2,000만원 한도)·같은 종료일(' +
      src.meta.endDate + ')·같은 거래비용·같은 세금(미국 직투 22% 수정 세금 · ISA 만기세 9.9% 일반형 계좌별 200만원 공제)으로 계산하고, ' +
      '운용 규칙만 고정 비중 + ±5%p 밴드 리밸런싱으로 단순화했습니다.',
    proxyNote:
      '올웨더는 원자재(DBC·GSG 등) 가격 시계열이 데이터에 없어 원자재 7.5%를 금(GLD·0064K0)에 합산한 "원자재 미포함 프록시"입니다. ' +
      'ISA 두 계좌(미국 ISA·한국 ISA)는 국내 상장 동일 상품(379800 미국S&P500 · 484790 미국30년국채 · 0091C0 미국10년국채 · 0064K0 금 · 0048J0 미국머니마켓)으로 구현했습니다. ' +
      '한국 ISA 가격은 us-isa 가격 시계열을 한국 거래일 달력으로 직전 종가 승계해 사상했습니다. 세금은 운영 전략과 같은 기준(미국 직투 22% 수정 세금 · ISA 만기세 9.9% 일반형 계좌별 200만원 공제)입니다.',
    seriesNote:
      '차트는 월별(월말) 값입니다. 평가액은 청산세 전 원화 평가액(억 원), 수익률은 TWR 누적(단위가치 지수−1), ' +
      '낙폭은 각 달의 최저 낙폭(일별 고점 대비)입니다 — 요약표 MDD(일별 최저)와 같은 기준입니다. ' +
      '납입원금은 6전술이 같은 스케줄(미국 직투 월 $1,000 · ISA 각 월 100만원 · 연 2,000만원 한도)입니다.',
    parityNote: `기존 3전술(AllStatic-Def10-K75 · ① Dual-K75 · L0)은 v43 실측(bt_3acct_allstatic_k75_out.json)과 100% 일치 확인(통합 ${src.parity.integratedRows}건 · 계좌별 ${src.parity.perAccountRows}건).`,
    parity: {
      allMatch: src.parity.allMatch, integratedRows: src.parity.integratedRows, integratedAllMatch: src.parity.integratedAllMatch,
      perAccountRows: src.parity.perAccountRows, perAccountAllMatch: src.parity.perAccountAllMatch,
    },
    caveat: src.meta.isaMaturityTax.caveat,
  },
  strategies: STRATS.map((s) => {
    const g = src.integrated[COMBO_OF[s.key]];
    return {
      key: s.key, label: s.label, short: s.short, kind: s.kind, badge: s.badge, defaultOn: s.defaultOn, color: s.color,
      rule: s.rule, ...(s.proxy ? { proxy: s.proxy } : {}),
      summary: { full: pickSummary(g.full), y2017: pickSummary(g.y2017) },
    };
  }),
  series: {
    dates,
    contributed,
    strategies: Object.fromEntries(
      STRATS.map((s) => {
        const se = src.series[COMBO_OF[s.key]];
        return [s.key, {
          full: { value: se.full.value, uv: se.full.uv, mdd: se.full.mddMin },
          y2017: { value: se.y2017.value, uv: se.y2017.uv, mdd: se.y2017.mddMin },
        }];
      }),
    ),
  },
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out) + '\n');
console.log('written', path.relative(ROOT, OUT), fs.statSync(OUT).size, 'bytes');

if (EMBED) {
  const appPath = path.join(ROOT, 'app/app.js');
  const app = fs.readFileSync(appPath, 'utf8');
  const START = '/* ---- V44-COMPARE-DATA-START ---- */';
  const END = '/* ---- V44-COMPARE-DATA-END ---- */';
  const s = app.indexOf(START);
  const e = app.indexOf(END);
  if (s < 0 || e < 0 || e < s) throw new Error('app/app.js 에 V44-COMPARE-DATA 마커가 없습니다');
  const block = START + '\n  var V44_COMPARE_SERIES = ' + JSON.stringify(out) + ';\n  ' + END;
  const next = app.slice(0, s) + block + app.slice(e + END.length);
  fs.writeFileSync(appPath, next);
  console.log('embedded into app/app.js', next.length - app.length, 'bytes added');
}
