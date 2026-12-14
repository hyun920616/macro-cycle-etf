#!/usr/bin/env node
/**
 * tools/analyze_d11.mjs — 16라운드 D11(한국 경기 모멘텀 + 국고3Y−기준금리 스프레드) 실측 검증.
 *
 *  - 현행 한국 판정(G = 0.6·Z(선행지수 레벨) + 0.4·Z(수출 YoY))과
 *    D11 안(G = 0.6·(0.5·Z(레벨) + 0.5·Z(3개월 변화)) + 0.4·Z(수출 YoY), 수출 이상치 달은 선행지수 단독)을
 *    같은 원자료로 나란히 계산해 2026-10~12 판정과 과거 판정 차이를 본다.
 *  - 스프레드는 2026년은 ECOS 817Y002/010200000(국고채 3년 일별→월평균) − 기준금리,
 *    장기 과거는 FRED IRLTLT01KRM156N(국고 10년 월별) − 기준금리로 대신한다(3년 월별은 ECOS 샘플키 10건 제한).
 *  - 읽기 전용. data/cycle.json 은 건드리지 않는다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { CYCLE_PARAMS, rollingZ, piSaar, classifySides, confirmSeasons } from '../engine/cycle.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, 'tools', '.cache');
const OUT_DIR = path.resolve(ROOT, '..', '..', 'handoffs', '🔬-18라운드-c6-c8-백테스트-10지표-자동화-단톡방-토론');
const round = (x, d = 3) => (x == null || Number.isNaN(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

/* ECOS 월별 응답 → Map(YYYY-MM → 값) */
function ecosMonthly(file) {
  const j = JSON.parse(fs.readFileSync(path.join(CACHE, 'cycle', file), 'utf8'));
  const map = new Map();
  for (const r of j.StatisticSearch.row) {
    const t = r.TIME;
    const mk = `${t.slice(0, 4)}-${t.slice(4, 6)}`;
    map.set(mk, Number(r.DATA_VALUE));
  }
  return map;
}
const leading = ecosMonthly('ecos_901Y067_I16E_199001_202612.json');
const exportsM = ecosMonthly('ecos_901Y118_T002_199001_202612.json');
const cpi = ecosMonthly('ecos_901Y009_0_199001_202612.json');
const baseRate = ecosMonthly('ecos_722Y001_0101000_199001_202612.json');

/* FRED 국고 10년 월별 */
function fredMonthly(file) {
  const map = new Map();
  for (const line of fs.readFileSync(path.join(CACHE, 'cycle', file), 'utf8').trim().split('\n').slice(1)) {
    const [d, v] = line.split(',');
    if (!v || v === '.') continue;
    map.set(d.slice(0, 7), Number(v));
  }
  return map;
}
const long10 = fredMonthly('fred_IRLTLT01KRM156N.csv');

/* ECOS 국고 3년 2026 일별 → 월평균 */
const y3daily = JSON.parse(fs.readFileSync(path.join(CACHE, 'bt18', 'ecos_817Y002_010200000_daily_2026.json'), 'utf8'));
const y3month = new Map();
for (const r of y3daily) {
  const mk = `${r.TIME.slice(0, 4)}-${r.TIME.slice(4, 6)}`;
  if (!y3month.has(mk)) y3month.set(mk, []);
  y3month.get(mk).push(Number(r.DATA_VALUE));
}
const y3avg = new Map([...y3month].map(([mk, xs]) => [mk, xs.reduce((a, b) => a + b, 0) / xs.length]));

const months = [];
for (let y = 1999; y <= 2026; y += 1) for (let m = 1; m <= 12; m += 1) months.push(`${y}-${String(m).padStart(2, '0')}`);

const leadV = months.map((m) => (leading.has(m) ? leading.get(m) : null));
const expV = months.map((m) => (exportsM.has(m) ? exportsM.get(m) : null));
const cpiV = months.map((m) => (cpi.has(m) ? cpi.get(m) : null));
const baseV = months.map((m) => (baseRate.has(m) ? baseRate.get(m) : null));
const l10V = months.map((m) => (long10.has(m) ? long10.get(m) : null));

const levelZ = rollingZ(leadV);
/* 3개월 변화율(레벨 차) — 선행지수 순환변동치는 지수라 %보다 %p 차이가 읽기 쉽다. */
const mom3 = months.map((m, i) => (i >= 3 && leadV[i] != null && leadV[i - 3] != null ? leadV[i] - leadV[i - 3] : null));
const momZ = rollingZ(mom3);

const expYoY = months.map((m, i) => {
  const win3 = (end) => {
    const s = expV.slice(end - 2, end + 1);
    return s.length === 3 && s.every((v) => v != null) ? s.reduce((a, b) => a + b, 0) / 3 : null;
  };
  const now = win3(i);
  const prev = win3(i - 12);
  return now == null || prev == null || prev <= 0 ? null : (now / prev - 1) * 100;
});
const expZ = rollingZ(expYoY);

const rows = [];
for (let i = 0; i < months.length; i += 1) {
  const m = months[i];
  const exportAnomaly = expYoY[i] != null && Math.abs(expYoY[i]) > CYCLE_PARAMS.exportAnomalyPct;
  const leadNow = levelZ[i];
  const blend = leadNow == null || momZ[i] == null ? null : 0.5 * leadNow + 0.5 * momZ[i];
  const gNow = exportAnomaly ? leadNow : leadNow == null || expZ[i] == null ? null : 0.6 * leadNow + 0.4 * expZ[i];
  const gD11 = exportAnomaly ? blend : blend == null || expZ[i] == null ? null : 0.6 * blend + 0.4 * expZ[i];
  const pi3 = piSaar(cpiV, i, 3);
  const pi6 = piSaar(cpiV, i, 6);
  const infl = pi3 == null || pi6 == null ? null : pi3 - pi6;
  const base = baseV[i];
  const coreYoy = cpiV[i] != null && cpiV[i - 12] != null ? (cpiV[i] / cpiV[i - 12] - 1) * 100 : null;
  const realPolicy = base != null && coreYoy != null ? base - coreYoy : null;
  rows.push({ m, i, gNow, gD11, i_: infl, realPolicy, leadNow, mom3: mom3[i], leadZ: leadNow, momZ: momZ[i], exportAnomaly, base, y10: l10V[i], y3: y3avg.get(m) ?? null });
}
const realZ = rollingZ(rows.map((r) => r.realPolicy));

function seasonize(rowsIn, key) {
  const base = rowsIn.map((r, i) => ({
    m: r.m,
    g: r[key] == null ? null : round(r[key], 3),
    i: r.i_ == null ? null : round(r.i_, 3),
    r: realZ[i] == null ? null : round(realZ[i], 3),
    nfci: null,
    pivot: false,
    dG: null,
  }));
  return confirmSeasons(classifySides(base));
}
const cur = seasonize(rows, 'gNow');
const d11 = seasonize(rows, 'gD11');

/* 2005-01 이후만 유효 비교(선행지수 Z 최소 60개월) */
const valid = (r) => r.m >= '2006-01' && r.m <= '2026-10';
const diffs = [];
for (let i = 0; i < cur.length; i += 1) {
  if (!valid(cur[i])) continue;
  if ((cur[i].season || null) !== (d11[i].season || null)) {
    diffs.push({ m: cur[i].m, cur: cur[i].season, d11: d11[i].season, gNow: round(rows[i].gNow, 2), gD11: round(rows[i].gD11, 2), mom3: round(rows[i].mom3, 2) });
  }
}

/* 2026-10~12 */
const tail = [];
for (let i = 0; i < rows.length; i += 1) {
  if (rows[i].m < '2026-07') continue;
  const spread3 = rows[i].y3 != null && rows[i].base != null ? rows[i].y3 - rows[i].base : null;
  const spread10 = rows[i].y10 != null && rows[i].base != null ? rows[i].y10 - rows[i].base : null;
  tail.push({
    m: rows[i].m,
    gNow: round(rows[i].gNow, 2),
    gD11: round(rows[i].gD11, 2),
    lead: round(rows[i].leadNow, 2),
    mom3: round(rows[i].mom3, 2),
    momZ: round(rows[i].momZ, 2),
    i: round(rows[i].i_, 2),
    seasonNow: cur[i].season,
    seasonD11: d11[i].season,
    statusNow: cur[i].status,
    statusD11: d11[i].status,
    y3: round(rows[i].y3, 2),
    base: round(rows[i].base, 2),
    spread3: round(spread3, 2),
    spread10: round(spread10, 2),
  });
}

/* 과거 위기 구간에서 모멘텀이 더 빨랐는지 — 겨울/가을로 바뀐 첫 달 비교 */
function firstSeason(series, from, to, targets) {
  const hit = series.find((r) => r.m >= from && r.m <= to && targets.includes(r.season));
  return hit ? hit.m : null;
}
const episodes = [
  { name: '2008 금융위기', from: '2007-06', to: '2009-06', targets: ['winter'] },
  { name: '2011-12 유럽위기', from: '2011-01', to: '2012-06', targets: ['winter', 'autumn'] },
  { name: '2020 코로나', from: '2019-09', to: '2020-06', targets: ['winter', 'autumn'] },
  { name: '2022 긴축', from: '2021-09', to: '2022-12', targets: ['winter', 'autumn'] },
];
const lead = episodes.map((e) => ({
  name: e.name,
  current: firstSeason(cur, e.from, e.to, e.targets),
  d11: firstSeason(d11, e.from, e.to, e.targets),
}));

/* 스프레드 역전 → 플러스 전환 게이트가 과거에 언제 울렸는지(10Y 기준) */
const pivotSpreads = [];
for (let i = 1; i < rows.length; i += 1) {
  const a = rows[i - 1];
  const b = rows[i];
  if (a.y10 == null || b.y10 == null || a.base == null || b.base == null) continue;
  const s0 = a.y10 - a.base;
  const s1 = b.y10 - b.base;
  if (s0 < 0 && s1 >= 0) pivotSpreads.push(b.m);
}

const out = {
  builtAt: new Date().toISOString(),
  params: CYCLE_PARAMS,
  note: '3Y 스프레드는 2026년 ECOS 817Y002/010200000 일별→월평균, 장기 과거는 FRED 국고10년−기준금리로 대체',
  tail,
  diffs: { count: diffs.length, months: diffs },
  lead,
  spreadPivots: pivotSpreads,
  current: cur.filter((r) => r.m >= '2026-07').map((r) => ({ m: r.m, season: r.season, status: r.status, g: r.g, i: r.i })),
  d11seasons: d11.filter((r) => r.m >= '2026-07').map((r) => ({ m: r.m, season: r.season, status: r.status, g: r.g, i: r.i })),
};
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(path.join(OUT_DIR, 'd11-results.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ tail, diffs: out.diffs.count, lead, spreadPivots: out.spreadPivots }, null, 1));
