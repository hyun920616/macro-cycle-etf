#!/usr/bin/env node
/**
 * tools/r31_prereg_thresholds.mjs — 31라운드 P0-① 사전 고정용 '학습 구간 분포' 계산
 *
 * 이 스크립트는 **표본외(2016~2026) 성과를 계산하지 않는다.** 학습 구간(2004-01~2015-12)의
 * 물가 레벨 분포만 계산해 사전 고정 문서(docs/r31-preregistration.md)에 적을 임계값을 뽑는다.
 *
 * 원자료
 *  - 수정(현재) 빈티지: tools/.cache/cycle/fred_CPILFESL.csv · fred_PCEPILFE.csv (build_cycle 이 받은 FRED CSV)
 *  - 실시간 빈티지: ALFRED 그래프 CSV (vintage_date=2016-01-31) → tools/.cache/vintage/
 *
 * 규칙(사전 고정)
 *  - coreYoy = (근원 CPI YoY + 근원 PCE YoY) / 2  ← v26 classifySidesV26 이 쓰는 series 와 같은 정의
 *  - 분위수 선택 규칙: 학습 구간 **70백분위수**를 채택(75백분위수는 기록만, 재선정 금지)
 *  - T1(floor) = max(Q70, 2.0) · T2(warn) = max(Q85, 2.2) · T3(sticky) = max(Q95, 3.0)
 *    (경제적 절대수준 앵커: 연준 목표 2.0% · 2.2% · 3.0%)
 *
 * 실행: node tools/r31_prereg_thresholds.mjs
 * 출력: data/r31-prereg-thresholds.json
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, 'tools', '.cache', 'cycle');
const VINTAGE = path.join(ROOT, 'tools', '.cache', 'vintage');
const OUT = path.join(ROOT, 'data', 'r31-prereg-thresholds.json');
const VINTAGE_DATE = '2016-01-31';

const round = (x, d = 3) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

function readCsv(file, valueCol = 1) {
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(',');
    const d = (cols[0] || '').trim();
    const v = cols[valueCol];
    if (!d || v == null || v === '' || v === '.') continue;
    const num = Number(v);
    if (Number.isFinite(num)) rows.push({ d, v: num });
  }
  return rows;
}

/** 월별 마지막 값 → Map('YYYY-MM' → 값) */
function monthlyMap(rows) {
  const m = new Map();
  for (const r of rows) m.set(r.d.slice(0, 7), r.v);
  return m;
}

function monthsRange(from, to) {
  const out = [];
  let [y, m] = from.split('-').map(Number);
  for (;;) {
    const k = `${y}-${String(m).padStart(2, '0')}`;
    if (k > to) break;
    out.push(k);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

function yoyMap(levelMap) {
  const out = new Map();
  for (const [k, v] of levelMap) {
    const [y, m] = k.split('-').map(Number);
    const prev = `${y - 1}-${String(m).padStart(2, '0')}`;
    const base = levelMap.get(prev);
    if (base && base > 0 && v != null) out.set(k, (v / base - 1) * 100);
  }
  return out;
}

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function coreYoySeries(cpiMap, pceMap, months) {
  const cpiYoy = yoyMap(cpiMap);
  const pceYoy = yoyMap(pceMap);
  const out = new Map();
  for (const mk of months) {
    const a = cpiYoy.get(mk);
    const b = pceYoy.get(mk);
    if (a == null && b == null) continue;
    const xs = [a, b].filter((v) => v != null);
    out.set(mk, xs.reduce((s, v) => s + v, 0) / xs.length);
  }
  return out;
}

function thresholdsFrom(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const q = { q50: quantile(sorted, 0.5), q70: quantile(sorted, 0.7), q75: quantile(sorted, 0.75), q85: quantile(sorted, 0.85), q95: quantile(sorted, 0.95) };
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const sd = Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / (values.length - 1));
  const t1 = Math.max(q.q70, 2.0);
  const t2 = Math.max(q.q85, 2.2);
  const t3 = Math.max(q.q95, 3.0);
  return {
    n: values.length,
    quantiles: Object.fromEntries(Object.entries(q).map(([k, v]) => [k, round(v, 2)])),
    mean: round(mean, 2),
    sd: round(sd, 2),
    medianPlusSd: round(q.q50 + sd, 2),
    /* 사전 고정 규칙(70백분위수 채택)으로 정한 임계값 */
    thresholds: { inflationLevelFloor: round(t1, 2), inflationLevelWarn: round(t2, 2), inflationLevelSticky: round(t3, 2) },
    /* 분위수를 쓰지 않는 대안 규칙(기록만) */
    altMedianSd: { inflationLevelFloor: round(Math.max(q.q50 + sd, 2.0), 2) },
  };
}

const TRAIN = monthsRange('2004-01', '2015-12');
const series = {};

/* 1) 수정(현재) 빈티지 */
{
  const cpi = monthlyMap(readCsv(path.join(CACHE, 'fred_CPILFESL.csv')));
  const pce = monthlyMap(readCsv(path.join(CACHE, 'fred_PCEPILFE.csv')));
  const yoy = coreYoySeries(cpi, pce, monthsRange('2003-01', '2015-12'));
  const values = TRAIN.map((m) => yoy.get(m)).filter((v) => v != null);
  series.revised = { ...thresholdsFrom(values), firstMonth: TRAIN[0], lastMonth: TRAIN.filter((m) => yoy.has(m)).at(-1) };
}

/* 2) 실시간 빈티지(ALFRED 2016-01-31) */
{
  const files = {
    cpi: path.join(VINTAGE, `fred_CPILFESL_v${VINTAGE_DATE.replaceAll('-', '')}.csv`),
    pce: path.join(VINTAGE, `fred_PCEPILFE_v${VINTAGE_DATE.replaceAll('-', '')}.csv`),
  };
  for (const [k, f] of Object.entries(files)) {
    if (!fs.existsSync(f)) throw new Error(`빈티지 CSV 없음: ${f} — ALFRED 에서 먼저 받으세요`);
  }
  const cpi = monthlyMap(readCsv(files.cpi));
  const pce = monthlyMap(readCsv(files.pce));
  const yoy = coreYoySeries(cpi, pce, monthsRange('2003-01', '2015-12'));
  const values = TRAIN.map((m) => yoy.get(m)).filter((v) => v != null);
  series.vintage = {
    vintageDate: VINTAGE_DATE,
    ...thresholdsFrom(values),
    firstMonth: TRAIN[0],
    lastMonth: TRAIN.filter((m) => yoy.has(m)).at(-1),
    /* 개정 폭 확인: 수정 빈티지와 같은 달의 값 비교 */
    maxAbsRevisionPp: (() => {
      const revCpi = monthlyMap(readCsv(path.join(CACHE, 'fred_CPILFESL.csv')));
      const revPce = monthlyMap(readCsv(path.join(CACHE, 'fred_PCEPILFE.csv')));
      const rev = coreYoySeries(revCpi, revPce, TRAIN);
      let worst = 0;
      for (const [m, v] of yoy) {
        if (m < TRAIN[0]) continue;
        const r = rev.get(m);
        if (r != null) worst = Math.max(worst, Math.abs(r - v));
      }
      return round(worst, 2);
    })(),
  };
}

const result = {
  generatedAt: new Date().toISOString(),
  note: '31라운드 P0-① 사전 고정용 학습 구간(2004-01~2015-12) 물가 레벨 분포. 표본외(2016~) 성과는 이 스크립트에서 계산하지 않는다.',
  series: 'coreYoy = (근원 CPI YoY + 근원 PCE YoY)/2 (v26 classifySidesV26 의 parts.coreYoy 와 같은 정의)',
  quantileRule: '학습 구간 70백분위수 채택(75백분위수는 기록만) · T1=max(Q70,2.0) · T2=max(Q85,2.2) · T3=max(Q95,3.0)',
  trainWindow: { from: TRAIN[0], to: TRAIN.at(-1) },
  ...series,
  chosen: series.vintage.thresholds,
  chosenSource: '실시간 빈티지(ALFRED 2016-01-31) — 학습 구간 임계는 그 시점에 알 수 있던 값으로 정한다',
};

fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
console.log(JSON.stringify(result, null, 1));
