#!/usr/bin/env node
/**
 * tools/verify_r24_hold_candidates.mjs — 24라운드 준비 자료(간단 수치).
 *
 * 23라운드 합의 A-⑥: '신규 위험자산 확대 보류' 연동은 켜지 않고, 두 후보
 *   ① NFCI > +1 ② R(DFII5 Z120) > +1.5
 * 를 24라운드에서 백테스트로 평가한다. 이 스크립트는 그 평가의 **입력 숫자**만 뽑는다.
 *  - 후보가 발동한 개월 수·연속 구간
 *  - 발동 달 '다음 달' 위험자산(S&P500·KOSPI) 평균 수익률 vs 전체 평균 → 확대를 미뤘을 때의 기회비용
 *  - 발동 달 다음 3개월 누적 수익률 평균
 *
 * 하지 않는 것(숨기지 않음)
 *  - 실제 주문 규칙(비중 동결·적립 중단)을 백테스트하지 않는다. 그건 24라운드 과제다.
 *  - '신규 확대 보류'는 '정기 적립 중단'과 다르다(합의 A-⑥).
 *
 * 사용: node tools/verify_r24_hold_candidates.mjs [--out <file>]
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseFredRows } from './lib/indicators.mjs';
import { rollingZ } from '../engine/cycle.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const outIdx = process.argv.indexOf('--out');
const OUT = outIdx > 0 ? path.resolve(process.argv[outIdx + 1]) : path.join(ROOT, 'tools', '.cache', 'verify', 'r24-hold-candidates.json');
fs.mkdirSync(path.dirname(OUT), { recursive: true });

const MCB = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'backtest.json'), 'utf8'));
const cycleCache = (id) => parseFredRows(fs.readFileSync(path.join(ROOT, 'tools', '.cache', 'cycle', `fred_${id}.csv`), 'utf8'));

const monthKey = (d) => String(d).slice(0, 7);
const monthlyAvg = (rows) => {
  const agg = new Map();
  for (const r of rows) {
    const mk = monthKey(r.d);
    if (!agg.has(mk)) agg.set(mk, []);
    agg.get(mk).push(r.v);
  }
  return new Map([...agg].map(([k, xs]) => [k, xs.reduce((a, b) => a + b, 0) / xs.length]));
};

const months = (MCB.macro.months || []).filter((m) => m >= '2004-11' && m <= '2026-10');

/* R = Z₁₂₀(DFII5 월평균) · NFCI = 월평균 (engine/cycle.js 와 같은 방식) */
const dfii5 = monthlyAvg(cycleCache('DFII5'));
const nfci = monthlyAvg(cycleCache('NFCI'));
const dfii5Series = months.map((m) => (dfii5.has(m) ? dfii5.get(m) : null));
const rZ = rollingZ(dfii5Series);
const rMap = new Map(months.map((m, i) => [m, rZ[i]]));

/* 위험자산 월수익률 — S&P500(SPY) · KOSPI(지수) */
function monthlyReturns(dates, prices) {
  const lastOfMonth = new Map();
  for (let i = 0; i < dates.length; i += 1) {
    if (prices[i] == null) continue;
    lastOfMonth.set(monthKey(dates[i]), prices[i]);
  }
  const keys = [...lastOfMonth.keys()].sort();
  const out = new Map();
  for (let i = 1; i < keys.length; i += 1) {
    const a = lastOfMonth.get(keys[i - 1]);
    const b = lastOfMonth.get(keys[i]);
    if (a > 0 && b != null) out.set(keys[i], (b / a - 1) * 100);
  }
  return out;
}
const usAcct = MCB.accounts['us-direct'];
const krAcct = MCB.accounts['kospi-isa'];
const spx = monthlyReturns(usAcct.dates, usAcct.prices.SPY);
const kospi = monthlyReturns(krAcct.dates, krAcct.indexPrices.__KOSPI);

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round = (x, d = 2) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);
const next3 = (retMap, mk) => {
  const keys = [...retMap.keys()].sort();
  const i = keys.indexOf(mk);
  if (i < 0 || i + 3 >= keys.length) return null;
  let acc = 1;
  for (let k = 1; k <= 3; k += 1) acc *= 1 + retMap.get(keys[i + k]) / 100;
  return (acc - 1) * 100;
};

function evaluate(code, hitOf, label) {
  const hits = months.filter((m) => hitOf(m));
  const runs = [];
  let run = null;
  for (const m of months) {
    if (hitOf(m)) {
      if (!run) run = { from: m, to: m, months: 0 };
      run.to = m;
      run.months += 1;
    } else if (run) {
      runs.push(run);
      run = null;
    }
  }
  if (run) runs.push(run);
  const nextSpx = hits.map((m) => spx.get(nextMonth(m))).filter((v) => v != null);
  const nextKospi = hits.map((m) => kospi.get(nextMonth(m))).filter((v) => v != null);
  const fwd3Spx = hits.map((m) => next3(spx, m)).filter((v) => v != null);
  const allSpx = months.map((m) => spx.get(nextMonth(m))).filter((v) => v != null);
  const allKospi = months.map((m) => kospi.get(nextMonth(m))).filter((v) => v != null);
  return {
    code,
    label,
    months: months.length,
    hitMonths: hits.length,
    hitSharePct: round((hits.length / months.length) * 100, 1),
    hitList: hits,
    longestRun: runs.reduce((a, b) => (b.months > (a ? a.months : 0) ? b : a), null),
    runs: runs.filter((r) => r.months >= 3),
    nextMonthSpxAvg: round(mean(nextSpx)),
    nextMonthKospiAvg: round(mean(nextKospi)),
    baselineSpxAvg: round(mean(allSpx)),
    baselineKospiAvg: round(mean(allKospi)),
    next3mSpxAvg: round(mean(fwd3Spx)),
    note: '수익률은 월말 종가 기준(배당 재투자 조정종가). 발동 달 다음 달/다음 3개월 수익률로 확대 지연의 기회비용을 본다. KOSPI 는 이 계좌 데이터가 2017-10 부터라 그 이전 발동 달은 null 이다.',
  };
}

function nextMonth(mk) {
  const [y, m] = mk.split('-').map(Number);
  const d = new Date(Date.UTC(y, m, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

const result = {
  meta: {
    generatedAt: new Date().toISOString(),
    window: `${months[0]} ~ ${months[months.length - 1]}`,
    months: months.length,
    scope: '24라운드 준비 — 후보 발동 빈도와 기회비용만. 주문 규칙 백테스트는 24라운드 과제.',
  },
  candidates: [
    evaluate('NFCI_STRESS', (m) => nfci.has(m) && nfci.get(m) > 1, 'NFCI > +1 신규 확대 보류'),
    evaluate('REAL_RATE_TIGHT', (m) => rMap.get(m) != null && rMap.get(m) > 1.5, 'R(DFII5 Z120) > +1.5 신규 확대 보류'),
  ],
  today: {
    nfci: round(nfci.get('2026-10'), 3),
    r: round(rMap.get('2026-10'), 3),
    note: '오늘(2026-10) NFCI 는 경보 미발동, R 은 발동 — R 후보를 켰다면 지금 신규 확대가 보류된다.',
  },
};

fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
for (const c of result.candidates) {
  console.log(`\n${c.label}`);
  console.log(`  발동 ${c.hitMonths}/${c.months}개월 (${c.hitSharePct}%) · 최장 연속 ${c.longestRun ? `${c.longestRun.months}개월 (${c.longestRun.from}~${c.longestRun.to})` : '—'}`);
  console.log(`  3개월+ 연속 구간: ${c.runs.map((r) => `${r.from}~${r.to}(${r.months})`).join(', ') || '없음'}`);
  console.log(`  다음 달 S&P500 평균 ${c.nextMonthSpxAvg}% (전체 ${c.baselineSpxAvg}%) · KOSPI ${c.nextMonthKospiAvg}% (전체 ${c.baselineKospiAvg}%)`);
  console.log(`  다음 3개월 S&P500 누적 평균 ${c.next3mSpxAvg}%`);
}
console.log(`\n오늘: NFCI ${result.today.nfci} · R ${result.today.r}`);
console.log(`wrote ${path.relative(ROOT, OUT)}`);
