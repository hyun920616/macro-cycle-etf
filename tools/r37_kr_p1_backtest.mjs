#!/usr/bin/env node
/**
 * tools/r37_kr_p1_backtest.mjs — 37R 한국 ISA P1: 2006~2017 프록시 확장 검증
 *
 * docs/r37-kr-p1-preregistration.md (커밋 a0a03d9, 성과 계산 전 커밋)의 규칙을 **그대로** 실행한다.
 *  - 프록시 매핑 A(근접 국내 대체)·A2(광범위 KODEX200 대체)·A3(미국 원형 섹터 원화환산)
 *  - 합성 구간 S1/S2 · 실제 구간 R · 통합 T · T′(2006 제외)
 *  - L0(현행 legacy) · S0(정적 100%) · SR(위험대응 정적, α는 학습 구간 위험 일치로 1회 선택)
 *  - 게이트 G1~G8, 등급 판정, 프록시 충실도, α 곡선, 원시값 공개
 *
 * 원칙
 *  - data/backtest.json 은 **읽기 전용**. 실전 엔진·앱·서비스워커·36R 섀도우를 건드리지 않는다.
 *  - 수치를 맞추려고 규칙을 바꾸지 않는다. 실패는 실패로 기록한다.
 *
 * 실행
 *   node tools/r37_kr_p1_backtest.mjs            # → data/r37-kr-p1.json
 *   node tools/r37_kr_p1_backtest.mjs --md       # 요약 표를 stdout 에도 출력
 *   node tools/r37_kr_p1_backtest.mjs --check    # 데이터 정합성 진단만
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { simulate, riskStats } from '../engine/backtest.js';
import { staticMix } from '../engine/portfolio.js';
import { resolveRoles } from '../engine/filters.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, 'tools', '.cache', 'r37');
const OUT = path.join(ROOT, 'data', 'r37-kr-p1.json');
const BT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'backtest.json'), 'utf8'));

const ID = 'kospi-isa';
const A = BT.accounts[ID];
const REAL_START = A.start; // 2017-10-17 — 이 날 이전은 정의상 전부 합성
const T_START = '2006-01-02';
const T_END = A.dates[A.dates.length - 1];
const TP_START = '2007-01-29';
const LEARN = { start: T_START, end: '2015-12-31' };

const WINDOWS = {
  S1: { start: T_START, end: '2015-12-31', label: '합성 전기(2006-01~2015-12)' },
  S2: { start: '2016-01-04', end: '2017-10-16', label: '합성 후기(2016-01~2017-10-16)' },
  S: { start: T_START, end: '2017-10-16', label: '합성 전체(2006-01~2017-10-16)' },
  R: { start: REAL_START, end: T_END, label: '실제 ETF(2017-10-17~2026-12-16)' },
  T: { start: T_START, end: T_END, label: '통합 판정(2006-01~2026-12-16)' },
  TP: { start: TP_START, end: T_END, label: "T′(2007-01-29~, 2006 제외)" },
};
const COSTS = [10, 20, 50];
const BAND_MAIN = 5;
const CAP = 35;
const ALPHA_GRID = Array.from({ length: 71 }, (_, i) => Math.round((0.3 + i * 0.01) * 100) / 100);
const DURATION = 2.8;

const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const p2 = (x) => (x == null ? '—' : `${x >= 0 ? '+' : ''}${round(x, 2)}`);
const MD = process.argv.includes('--md');
const CHECK = process.argv.includes('--check');

fs.mkdirSync(CACHE, { recursive: true });

/* =================================================================== *
 * 1. 원천 수집 (Yahoo 캐시 · ECOS 기존 캐시)
 * =================================================================== */
const UA = 'Mozilla/5.0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 응답이 중간에 잘려 2008년 구간이 비는 사례가 관측돼(2026-12-16) 결측 간격을 검증한다. */
function maxGapDays(rows) {
  let worst = 0;
  for (let i = 1; i < rows.length; i += 1) {
    const d = (new Date(`${rows[i].d}T00:00:00Z`) - new Date(`${rows[i - 1].d}T00:00:00Z`)) / 86400000;
    if (d > worst) worst = d;
  }
  return worst;
}

const KNOWN_HOLES = { '069500.KS': ['2007-02-08', '2009-04-16'], '091160.KS': ['2007-02-08', '2009-04-16'], '091170.KS': ['2007-02-08', '2009-04-16'], '091180.KS': ['2007-02-08', '2009-04-16'] };

function yahooDaily(symbol) {
  const file = path.join(CACHE, `yahoo_${symbol.replace(/[^A-Za-z0-9._^-]/g, '_')}.json`);
  const acceptable = (rows) => maxGapDays(rows) <= 45 || KNOWN_HOLES[symbol];
  if (fs.existsSync(file)) {
    const cached = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (acceptable(cached.rows)) return cached;
    fs.unlinkSync(file);
  }
  const url = (p2) =>
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}` +
    `?period1=0&period2=${p2}&interval=1d&includeAdjustedClose=true`;
  let last = null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      /* period2 를 조금씩 바꿔 재시도한다 — 같은 URL 의 잘린 응답이 캐시되는 사례가 있어(2026-12-16) URL 을 회전시킨다. */
      const text = execFileSync('curl', ['-sS', '--http1.1', '-m', '90', '-A', UA, url(1900000000 - attempt * 86400)], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      const json = JSON.parse(text);
      const res = json?.chart?.result?.[0];
      if (!res) throw new Error(`Yahoo: no result for ${symbol}`);
      const adj = res.indicators?.adjclose?.[0]?.adjclose || res.indicators?.quote?.[0]?.close || [];
      const dates = res.timestamp.map((t) => new Date(t * 1000).toISOString().slice(0, 10));
      const rows = [];
      for (let i = 0; i < dates.length; i += 1) if (Number(adj[i]) > 0) rows.push({ d: dates[i], c: Number(adj[i]) });
      last = {
        symbol,
        name: res.meta?.longName || res.meta?.shortName || symbol,
        currency: res.meta?.currency || null,
        fetchedAt: new Date().toISOString(),
        first: rows[0]?.d || null,
        last: rows[rows.length - 1]?.d || null,
        maxGapDays: maxGapDays(rows),
        rows,
      };
      if (acceptable(rows)) break;
    } catch (e) {
      last = null;
      if (attempt === 7) throw e;
    }
    sleepSync(1200 * (attempt + 1));
  }
  if (!last) throw new Error(`Yahoo 수집 실패 ${symbol}`);
  if (!acceptable(last.rows)) throw new Error(`Yahoo ${symbol} 예상밖 결측 간격 ${last.maxGapDays}일 — 중단`);
  fs.writeFileSync(file, JSON.stringify(last));
  return last;
}
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/* 네이버 금융 일별 종가 — Yahoo 결측 구간(부록 A) 보완용. 가격수익(PR)이다. */
function naverDaily(code, from, to) {
  const file = path.join(CACHE, `naver_${code}_${from}_${to}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const url = `https://api.finance.naver.com/siseJson.naver?symbol=${code}&requestType=1&startTime=${from.replaceAll('-', '')}&endTime=${to.replaceAll('-', '')}&timeframe=day`;
  const text = execFileSync('curl', ['-sS', '-m', '60', '-A', UA, url], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const rows = [...text.matchAll(/\["(\d{8})",\s*[\d.]+,\s*[\d.]+,\s*[\d.]+,\s*([\d.]+)/g)].map((m) => ({
    d: `${m[1].slice(0, 4)}-${m[1].slice(4, 6)}-${m[1].slice(6, 8)}`,
    c: Number(m[2]),
  }));
  if (!rows.length) throw new Error(`네이버 응답 파싱 실패 ${code}`);
  const out = { code, from, to, fetchedAt: new Date().toISOString(), first: rows[0].d, last: rows[rows.length - 1].d, rows };
  fs.writeFileSync(file, JSON.stringify(out));
  return out;
}

function ecosMonthly3y() {
  const file = path.join(ROOT, 'tools', '.cache', 'cycle', 'ecos_817Y002_010200000_monthly_2006.json');
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { rows: j.rows, builtAt: j.builtAt || null, method: j.method || null, item: j.item || '010200000' };
}
function ecosBaseRate() {
  const file = path.join(ROOT, 'tools', '.cache', 'cycle', 'ecos_722Y001_0101000_199001_202612.json');
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  const rows = j.StatisticSearch.row;
  const out = {};
  for (const r of rows) {
    const y = r.TIME.slice(0, 4);
    const m = r.TIME.slice(4, 6);
    const v = Number(r.DATA_VALUE);
    if (Number.isFinite(v)) out[`${y}-${m}`] = v;
  }
  return out;
}

/* =================================================================== *
 * 2. 기준 날짜축 (합성 구간 = KOSPI 달력, 실제 구간 = 계좌 달력)
 * =================================================================== */
const SERIES = {};
function loadSeries(sym) {
  if (!SERIES[sym]) {
    const j = yahooDaily(sym);
    SERIES[sym] = { rows: j.rows, map: new Map(j.rows.map((r) => [r.d, r.c])), first: j.first, last: j.last, name: j.name };
  }
  return SERIES[sym];
}

const ks11 = loadSeries('^KS11');
const preDates = ks11.rows.map((r) => r.d).filter((d) => d >= T_START && d < REAL_START);
const axis = [...preDates, ...A.dates.filter((d) => d >= REAL_START)];
const REAL_I0 = axis.indexOf(REAL_START);

if (axis[0] !== T_START) throw new Error(`기준축 시작 불일치: ${axis[0]}`);
if (REAL_I0 < 0) throw new Error('실제 구간 시작일이 기준축에 없음');
if (axis[REAL_I0 - 1] >= REAL_START) throw new Error('합성/실제 경계 중복');

const fillStats = {};
const NAVER_HOLE = ['2007-01-02', '2010-01-29'];
function naverMap(code) {
  const j = naverDaily(code, NAVER_HOLE[0], NAVER_HOLE[1]);
  return new Map(j.rows.map((r) => [r.d, r.c]));
}
function alignMap(map, label, { fxSym = null } = {}) {
  const fx = fxSym ? loadSeries(fxSym).map : null;
  const out = new Array(axis.length).fill(null);
  const keys = [...map.keys()].sort();
  const mFirst = keys[0];
  const mLast = keys[keys.length - 1];
  let last = null;
  let lastFx = null;
  let fills = 0;
  let lead = 0;
  for (let i = 0; i < axis.length; i += 1) {
    const d = axis[i];
    let v = map.get(d);
    if (v != null && fx) {
      const f = fx.get(d) ?? lastFx;
      if (f != null) v *= f;
    }
    if (fx) {
      const f = fx.get(d);
      if (f != null) lastFx = f;
    }
    if (v != null) last = v;
    else if (last != null && d >= mFirst && d <= mLast) fills += 1;
    else if (last == null && i < REAL_I0) lead += 1;
    out[i] = last;
  }
  fillStats[label] = { fills, lead, coverage: [mFirst, mLast] };
  return out;
}
function alignSeries(sym, opts = {}) {
  return alignMap(loadSeries(sym).map, sym, opts);
}

/* 월별 수익률 → 일별(기하 보간) 합성 계열 */
function synthFromMonthlyReturns(monthlyReturns, { startLevel = 100 } = {}) {
  const byMonth = new Map();
  for (let i = 0; i < REAL_I0; i += 1) {
    const m = axis[i].slice(0, 7);
    if (!byMonth.has(m)) byMonth.set(m, []);
    byMonth.get(m).push(i);
  }
  const out = new Array(axis.length).fill(null);
  let level = startLevel;
  out[0] = level;
  let prevMonth = axis[0].slice(0, 7);
  for (let i = 1; i < REAL_I0; i += 1) {
    const m = axis[i].slice(0, 7);
    if (m !== prevMonth) prevMonth = m;
    const idxs = byMonth.get(m);
    const r = monthlyReturns[m];
    const f = r == null ? 0 : (1 + r) ** (1 / idxs.length) - 1;
    level *= 1 + f;
    out[i] = level;
  }
  return out;
}

function prevMonth(mk) {
  const [y, m] = mk.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/* 합성 국고3년 TR · 단기금리 적립 */
const Y3 = ecosMonthly3y();
const BASE = ecosBaseRate();
const synthBondMonthly = {};
const synthCashMonthly = {};
{
  const months = Object.keys(Y3.rows).sort();
  for (const mk of months) {
    const y = Y3.rows[mk];
    const pmk = prevMonth(mk);
    const yPrev = Y3.rows[pmk];
    /* 2006-01 은 직전월(2005-12) 금리가 자료에 없어 적립항만 쓴다(리포트에 한계로 기록). */
    synthBondMonthly[mk] = yPrev == null ? y / 100 / 12 : yPrev / 100 / 12 - DURATION * ((y - yPrev) / 100);
    const b = BASE[pmk] ?? BASE[mk];
    if (b != null) synthCashMonthly[mk] = b / 100 / 12;
  }
}
const SYNTH = {
  SYNTH_BOND3Y: synthFromMonthlyReturns(synthBondMonthly),
  SYNTH_CASH: synthFromMonthlyReturns(synthCashMonthly),
};

function sourceArray(src) {
  if (src === 'SYNTH_BOND3Y' || src === 'SYNTH_CASH') return SYNTH[src];
  if (src.startsWith('KR:')) return krComposed(src.slice(3));
  if (src.startsWith('NAVER:')) return alignMap(naverMap(src.slice(6)), src);
  if (src.endsWith('|KRW')) return alignSeries(src.slice(0, -4), { fxSym: 'KRW=X' });
  return alignSeries(src);
}
/** Yahoo 결측(부록 A)을 네이버로 메운 합성 계열 — 결측 구간은 네이버(PR), 이후는 Yahoo 수정종가.
 *  경계(2009-04-17)의 수준 차이는 네이버 구간 스케일로 흡수해 인위적 점프를 만들지 않는다. */
const COMPOSED = {};
function krComposed(code) {
  if (COMPOSED[code]) return COMPOSED[code];
  const y = alignSeries(`${code}.KS`);
  const nv = alignMap(naverMap(code), `NAVER:${code}`);
  const iSeam = axis.indexOf('2009-04-17');
  const i0 = axis.indexOf('2007-01-29');
  const out = y.slice();
  const scale = y[iSeam] / nv[iSeam - 1];
  for (let i = i0; i < iSeam; i += 1) out[i] = nv[i] * scale;
  COMPOSED[code] = out;
  return out;
}

/* =================================================================== *
 * 3. 프록시 매핑 (사전 등록 §2 고정)
 * =================================================================== */
const HOLE_KEYS = ['069500', '091160', '091170', '091180'];
const PROXY_A = {
  '069500': [['^KS11', '2006-01-02', '2007-01-26'], ['KR:069500', '2007-01-29', '2017-10-16']],
  '091160': [['^KS11', '2006-01-02', '2007-01-26'], ['KR:091160', '2007-01-29', '2017-10-16']],
  '091170': [['^KS11', '2006-01-02', '2007-01-26'], ['KR:091170', '2007-01-29', '2017-10-16']],
  '091180': [['^KS11', '2006-01-02', '2007-01-26'], ['KR:091180', '2007-01-29', '2017-10-16']],
  '266390': [['^KS11', '2006-01-02', '2007-01-26'], ['KR:091180', '2007-01-29', '2017-03-27'], ['266390.KS', '2017-03-28', '2017-10-16']],
  '102970': [['^KS11', '2006-01-02', '2007-01-26'], ['KR:091170', '2007-01-29', '2009-04-16'], ['102970.KS', '2009-04-17', '2017-10-16']],
  '117680': [['^KS11', '2006-01-02', '2007-01-26'], ['KR:069500', '2007-01-29', '2009-10-29'], ['117680.KS', '2009-10-30', '2017-10-16']],
  '266420': [['^KS11', '2006-01-02', '2007-01-26'], ['KR:069500', '2007-01-29', '2017-03-27'], ['266420.KS', '2017-03-28', '2017-10-16']],
  '266410': [['^KS11', '2006-01-02', '2007-01-26'], ['KR:069500', '2007-01-29', '2017-03-27'], ['266410.KS', '2017-03-28', '2017-10-16']],
  '279530': [['^KS11', '2006-01-02', '2007-01-26'], ['KR:069500', '2007-01-29', '2017-10-16']],
  '114260': [['SYNTH_BOND3Y', '2006-01-02', '2009-07-28'], ['114260.KS', '2009-07-29', '2017-10-16']],
  '423160': [['SYNTH_CASH', '2006-01-02', '2012-02-21'], ['153130.KS', '2012-02-22', '2017-10-16']],
};
/** A2 — 근접 국내 대체(자동차·은행)를 전부 KODEX200 으로. 각 자산이 자기 자신을 가리키는 구간은 건드리지 않는다. */
const PROXY_A2 = (() => {
  const p = JSON.parse(JSON.stringify(PROXY_A));
  p['266390'] = [['^KS11', '2006-01-02', '2007-01-26'], ['KR:069500', '2007-01-29', '2017-03-27'], ['266390.KS', '2017-03-28', '2017-10-16']];
  p['102970'] = [['^KS11', '2006-01-02', '2007-01-26'], ['KR:069500', '2007-01-29', '2009-04-16'], ['102970.KS', '2009-04-17', '2017-10-16']];
  return p;
})();
/** A3 — 미상장 섹터를 미국 원형 섹터 ETF 원화환산으로(고배당은 한국 개념이라 KODEX200 유지). */
const PROXY_A3 = (() => {
  const p = JSON.parse(JSON.stringify(PROXY_A));
  const swap = { '266390': 'XLY|KRW', '102970': 'XLF|KRW', '117680': 'XLI|KRW', '266420': 'XLV|KRW', '266410': 'XLP|KRW' };
  for (const [k, s] of Object.entries(swap)) {
    p[k] = p[k].map((seg) => (seg[0].startsWith('KR:069500') || seg[0].startsWith('KR:091180') || seg[0].startsWith('KR:091170') ? [s, seg[1], seg[2]] : seg));
  }
  return p;
})();
const REGIMES = { A: PROXY_A, A2: PROXY_A2, A3: PROXY_A3 };

function buildKeyPrices(key, segments) {
  const out = new Array(axis.length).fill(null);
  let scale = 1;
  let prevArr = null;
  let prevI1 = -1;
  for (const [src, from, to] of segments) {
    const arr = sourceArray(src);
    const i0 = axis.indexOf(from);
    const i1 = axis.indexOf(to);
    if (i0 < 0 || i1 < 0) throw new Error(`${key}/${src} 구간 경계 없음 ${from}~${to}`);
    if (prevArr != null) {
      /* 경계 연속화: 직전 구간의 '스케일 적용 후 마지막 값'과 새 계열 첫 값의 비율 */
      const a = prevArr[prevI1] * scale;
      const b = arr[i0];
      if (!(a > 0) || !(b > 0)) throw new Error(`${key} 경계값 결측 ${from}`);
      scale = a / b;
    }
    for (let i = i0; i <= i1; i += 1) {
      const v = arr[i];
      if (v == null) throw new Error(`${key}/${src} 결측 ${axis[i]}`);
      out[i] = v * scale;
    }
    prevArr = arr;
    prevI1 = i1;
  }
  /* 실제 구간 — data/backtest.json 원본 그대로 */
  const real = A.prices[key];
  const boundary = prevArr ? prevArr[prevI1] * scale : null;
  for (let i = REAL_I0; i < axis.length; i += 1) {
    out[i] = real[i - REAL_I0];
  }
  if (boundary != null) {
    const jump = real[0] / boundary;
    if (!(jump > 0)) throw new Error(`${key} 실측 접합 실패`);
    /* 실측 시작점에 맞춰 합성 구간 전체를 한 번 더 스케일(연속성) */
    for (let i = 0; i < REAL_I0; i += 1) out[i] *= jump;
  }
  return out;
}

const PX = {};
for (const [regime, map] of Object.entries(REGIMES)) {
  PX[regime] = {};
  for (const key of A.keys) {
    PX[regime][key] = buildKeyPrices(key, map[key]);
  }
}
const kospiPrices = alignSeries('^KS11');

/* =================================================================== *
 * 4. 계좌·후보
 * =================================================================== */
const ROLES = resolveRoles(A).roles;
const STATIC = staticMix(A.targetsBySeason);
function riskMatchedMix(alpha) {
  const risky = A.keys.filter((k) => ROLES[k] === 'CORE' || ROLES[k] === 'CYCLE');
  const other = A.keys.filter((k) => ROLES[k] !== 'CORE' && ROLES[k] !== 'CYCLE');
  const riskySum = risky.reduce((s, k) => s + (STATIC[k] || 0), 0);
  const otherSum = other.reduce((s, k) => s + (STATIC[k] || 0), 0);
  const mix = {};
  for (const k of risky) mix[k] = alpha * (STATIC[k] || 0);
  for (const k of other) mix[k] = otherSum > 0 ? ((100 - alpha * riskySum) * (STATIC[k] || 0)) / otherSum : 0;
  return mix;
}
function accountFor(regime, costBps, prices = PX[regime]) {
  return {
    id: ID,
    keys: A.keys,
    roles: ROLES,
    targetsBySeason: A.targetsBySeason,
    costBps,
    taxRate: A.taxRate,
    lotSize: A.lotSize,
    annualCap: A.annualCap,
    currency: A.currency,
    limits: { cycleCap: CAP },
    prices,
  };
}
function runSim({ regime = 'A', strategy, start, end, costBps = 10, bandPp = BAND_MAIN, alpha = null, prices = null }) {
  const px = prices || PX[regime];
  const acc = accountFor(regime, costBps, px);
  const config = {
    mode: 'dca',
    amount: 1000000,
    start,
    end,
    bandPp,
    pause: { enabled: false, triggerDrawdownPct: 15, durationMonths: 12 },
    withStarts: false,
    cycleCapPct: CAP,
  };
  if (strategy === 'L0') return simulate({ dates: axis, prices: px, account: acc, seasons: BT.macro.seasons, config });
  const mix = strategy === 'S0' ? STATIC : riskMatchedMix(alpha);
  config.fixedTargets = mix;
  return simulate({ dates: axis, prices: px, account: acc, seasons: {}, config });
}

/* =================================================================== *
 * 5. 지표 (36R 정의)
 * =================================================================== */
function monthReturns(monthly) {
  const out = [];
  for (let i = 1; i < monthly.length; i += 1) {
    const a = monthly[i - 1].unitValue;
    const b = monthly[i].unitValue;
    if (a > 0) out.push(b / a - 1);
  }
  return out;
}
function rollingWorst(monthly, n) {
  let worst = null;
  for (let i = n; i < monthly.length; i += 1) {
    const a = monthly[i - n].unitValue;
    const b = monthly[i].unitValue;
    if (!(a > 0)) continue;
    const r = (b / a - 1) * 100;
    if (!worst || r < worst.pct) worst = { pct: round(r, 1), from: monthly[i - n].date, to: monthly[i].date };
  }
  return worst;
}
function longestUnderwater(monthly) {
  let peak = -Infinity;
  let peakI = 0;
  let best = { months: 0, from: null, to: null };
  for (let i = 0; i < monthly.length; i += 1) {
    const v = monthly[i].unitValue;
    if (v >= peak) {
      peak = v;
      peakI = i;
    } else {
      const months = (new Date(`${monthly[i].date}T00:00:00Z`) - new Date(`${monthly[peakI].date}T00:00:00Z`)) / (30.44 * 86400000);
      if (months > best.months) best = { months: round(months, 1), from: monthly[peakI].date, to: monthly[i].date };
    }
  }
  return best;
}
function sortino(monthly, cagrRaw) {
  const r = monthReturns(monthly);
  if (!r.length) return null;
  const dd = Math.sqrt(r.reduce((s, x) => s + Math.min(0, x) ** 2, 0) / r.length) * Math.sqrt(12) * 100;
  return dd > 0 ? round(cagrRaw / dd, 3) : null;
}
function upi(dailyUnit, cagrRaw) {
  if (!dailyUnit || !dailyUnit.length) return null;
  let peak = dailyUnit[0];
  let s = 0;
  for (const v of dailyUnit) {
    if (v > peak) peak = v;
    const dd = peak > 0 ? (v / peak - 1) * 100 : 0;
    s += dd * dd;
  }
  const ui = Math.sqrt(s / dailyUnit.length);
  return ui > 0 ? { upi: round(cagrRaw / ui, 3), ulcer: round(ui, 2) } : { upi: null, ulcer: round(ui, 2) };
}
function summarize(sim) {
  const m = sim.monthly || [];
  const days = m.length > 1 ? (new Date(`${m[m.length - 1].date}T00:00:00Z`) - new Date(`${m[0].date}T00:00:00Z`)) / 86400000 : 0;
  const cagrRaw = m.length > 1 && m[0].unitValue > 0 ? ((m[m.length - 1].unitValue / m[0].unitValue) ** (365.25 / Math.max(days, 1)) - 1) * 100 : null;
  const cagr = cagrRaw == null ? null : round(cagrRaw, 2);
  const mdd = sim.mdd ? sim.mdd.pct : null;
  const st = riskStats(m);
  const u = upi(sim.dailyUnit, cagrRaw);
  const meanValue = m.length ? m.reduce((s, x) => s + (x.value || 0), 0) / m.length : 0;
  return {
    start: sim.start ?? null,
    end: sim.end ?? null,
    months: m.length,
    cagr,
    cagrRaw: round(cagrRaw, 4),
    xirr: sim.irr,
    value: sim.value,
    contributed: sim.contributed,
    mdd,
    mddPeak: sim.mdd ? sim.mdd.peakDate : null,
    mddTrough: sim.mdd ? sim.mdd.troughDate : null,
    recoveryMonths: sim.mdd ? sim.mdd.recoveryMonths : null,
    calmar: cagr != null && mdd ? round(round(cagr, 2) / Math.abs(round(mdd, 1)), 3) : null,
    calmarRaw: cagrRaw != null && mdd ? round(cagrRaw / Math.abs(mdd), 4) : null,
    sharpe: st.sharpe,
    volatility: st.volatility,
    sortino: sortino(m, cagrRaw),
    upi: u ? u.upi : null,
    ulcer: u ? u.ulcer : null,
    worst3y: rollingWorst(m, 36),
    worst5y: rollingWorst(m, 60),
    underwater: longestUnderwater(m),
    turnover: meanValue > 0 ? round((sim.turnover / Math.max(1, meanValue) / Math.max(0.5, sim.years)) * 100, 1) : null,
    turnoverOneWayApprox: meanValue > 0 ? round(((sim.turnover / Math.max(1, meanValue) / Math.max(0.5, sim.years)) * 100) / 2, 1) : null,
    turnoverAmount: round(sim.turnover, 0),
    trades: sim.trades,
    cycleCapMonths: sim.cycleCap?.months ?? null,
    monthly: m,
  };
}
const slim = (s) => {
  const { monthly, ...rest } = s;
  return rest;
};

/* =================================================================== *
 * 6. 데이터 정합성 진단
 * =================================================================== */
const diagnostics = {
  axis: { start: axis[0], end: axis[axis.length - 1], days: axis.length, syntheticDays: REAL_I0, realDays: axis.length - REAL_I0, boundaryPrev: axis[REAL_I0 - 1], boundary: axis[REAL_I0] },
  fills: fillStats,
  proxyFirst: Object.fromEntries(Object.keys(REGIMES.A).map((k) => [k, { realStart: A.dates[REAL_I0], seriesFirst: axis.findIndex((d, i) => PX.A[k][i] != null) }])),
  targetSums: Object.fromEntries(Object.entries(A.targetsBySeason).map(([s, t]) => [s, round(Object.values(t).reduce((a, b) => a + b, 0), 2)])),
  ecos: { bond: { rows: Object.keys(Y3.rows).length, from: Object.keys(Y3.rows).sort()[0], to: Object.keys(Y3.rows).sort().slice(-1)[0], method: Y3.method }, cash: { rows: Object.keys(synthCashMonthly).length } },
  nulls: Object.fromEntries(Object.keys(REGIMES.A).map((k) => [k, PX.A[k].filter((v) => v == null).length])),
  pxStats: Object.fromEntries(['A', 'A2', 'A3'].flatMap((rg) => Object.keys(REGIMES.A).map((k) => {
    const arr = PX[rg][k].slice(0, REAL_I0);
    let maxR = -Infinity;
    let minR = Infinity;
    let maxD = null;
    let minD = null;
    for (let i = 1; i < arr.length; i += 1) {
      if (!(arr[i - 1] > 0) || !(arr[i] > 0)) continue;
      const r = arr[i] / arr[i - 1] - 1;
      if (r > maxR) {
        maxR = r;
        maxD = axis[i];
      }
      if (r < minR) {
        minR = r;
        minD = axis[i];
      }
    }
    return [`${rg}:${k}`, { first: round(arr[0], 2), last: round(arr[arr.length - 1], 2), maxDailyPct: round(maxR * 100, 2), maxDate: maxD, minDailyPct: round(minR * 100, 2), minDate: minD }];
  }))),
};
if (CHECK) {
  console.log(JSON.stringify(diagnostics, null, 1));
  process.exit(0);
}
for (const [k, n] of Object.entries(diagnostics.nulls)) if (n > 0) throw new Error(`${k} 결측 ${n}개 — 중단`);

/* =================================================================== *
 * 7. 패리티 (사전 등록 §5-2)
 * =================================================================== */
const parity = {};
{
  /* 31R 재현은 원본 계좌 날짜축 그대로 돌린다(원자료와 길이 일치). */
  const acc = {
    id: ID,
    keys: A.keys,
    roles: ROLES,
    targetsBySeason: A.targetsBySeason,
    costBps: 10,
    taxRate: A.taxRate,
    lotSize: A.lotSize,
    annualCap: A.annualCap,
    currency: A.currency,
    limits: { cycleCap: CAP },
  };
  const sim = simulate({
    dates: A.dates,
    prices: A.prices,
    account: acc,
    seasons: BT.macro.seasons,
    config: { mode: 'dca', amount: 1000000, start: A.dates[0], end: T_END, bandPp: 1, pause: null, withStarts: false, cycleCapPct: CAP },
  });
  const s = summarize(sim);
  parity.r31 = {
    expected: { cagr: 9.97, mdd: -41.9, calmar: 0.238, turnover: 259 },
    got: { cagr: s.cagr, mdd: s.mdd, calmar: s.calmar, turnover: s.turnover },
    tolerance: 'CAGR ±0.10%p · MDD ±0.2%p',
    pass: Math.abs(s.cagr - 9.97) <= 0.1 && Math.abs(s.mdd - -41.9) <= 0.2,
  };
  /* 실제 구간 무변경 */
  let same = true;
  for (const k of A.keys) for (let i = 0; i < A.dates.length; i += 1) if (PX.A[k][REAL_I0 + i] !== A.prices[k][i]) same = false;
  parity.realSegmentIdentical = same;
  parity.targetSums100 = Object.values(diagnostics.targetSums).every((v) => v === 100);
  if (!parity.r31.pass) console.warn('⚠ 31R 패리티 허용오차 초과 — 리포트에 그대로 기록한다', parity.r31);
  if (!same) throw new Error('실제 구간 값이 원본과 다름 — 중단(무결성 위반)');
}

/* =================================================================== *
 * 8. α 선택 (학습 구간 위험 일치, 1회)
 * =================================================================== */
const l0Learn = summarize(runSim({ strategy: 'L0', start: LEARN.start, end: LEARN.end }));
const alphaCurve = [];
for (const a of ALPHA_GRID) {
  const s = summarize(runSim({ strategy: 'SR', alpha: a, start: LEARN.start, end: LEARN.end }));
  alphaCurve.push({ alpha: a, cagr: s.cagr, mdd: s.mdd, calmar: s.calmar });
}
let alphaPick = null;
{
  let best = Infinity;
  for (const row of alphaCurve) {
    const gap = Math.abs(Math.abs(row.mdd) - Math.abs(l0Learn.mdd));
    if (gap < best - 1e-9 || (Math.abs(gap - best) <= 1e-9 && row.alpha > (alphaPick?.alpha ?? 0))) {
      best = gap;
      alphaPick = { ...row, gap: round(gap, 2) };
    }
  }
}
const ALPHA = alphaPick.alpha;

/* =================================================================== *
 * 9. 본 계산 (구간 × 안 × 전략 × 비용)
 * =================================================================== */
const STRATS = ['L0', 'S0', 'SR'];
const results = {};
const PATHS = {};
function yearlyOf(monthly) {
  const out = {};
  for (let i = 1; i < monthly.length; i += 1) {
    const y = monthly[i].date.slice(0, 4);
    const first = (out[y]?.first ?? monthly[i - 1].unitValue);
    out[y] = { first, last: monthly[i].unitValue };
  }
  return Object.entries(out).map(([y, v]) => ({ year: Number(y), pct: round((v.last / v.first - 1) * 100, 2) }));
}
for (const regime of ['A', 'A2', 'A3']) {
  results[regime] = {};
  for (const [w, def] of Object.entries(WINDOWS)) {
    results[regime][w] = {};
    for (const strat of STRATS) {
      const costs = w === 'T' ? COSTS : [10];
      results[regime][w][strat] = {};
      for (const c of costs) {
        const sim = runSim({ regime, strategy: strat, start: def.start, end: def.end, costBps: c, alpha: ALPHA });
        const s = summarize(sim);
        s.yearly = yearlyOf(s.monthly);
        if (c === 10 && regime === 'A') {
          PATHS[`${w}:${strat}`] = s.monthly.map((x) => ({ date: x.date, month: x.month, season: x.season, unitValue: x.unitValue, value: x.value }));
        }
        results[regime][w][strat][c] = slim(s);
      }
    }
  }
}
/* 보조: L0 밴드 민감도 · C6 ON · KOSPI 지수 · 보수 차감 */
const extras = { l0Band: {}, c6: {}, index: {}, fee: {}, syntheticShare: null };
{
  /* α 주변값 진단 (34R H항: 강건성 확인용 · 최적값 재선택 금지 · 판정 미사용) */
  extras.alphaSensitivity = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0].map((a) => {
    const x = slim(summarize(runSim({ strategy: 'SR', start: T_START, end: T_END, costBps: 10, alpha: a })));
    return { alpha: a, cagr: x.cagr, mdd: x.mdd, calmar: x.calmar, worst3y: x.worst3y?.pct ?? null, turnover: x.turnover };
  });
  /* KOSPI 100% 적립 — 같은 엔진·같은 납입 */
  const idxPrices = { __KOSPI: kospiPrices };
  const idxAcc = {
    id: `${ID}-kospi`,
    keys: ['__KOSPI'],
    roles: { __KOSPI: 'CORE' },
    targetsBySeason: Object.fromEntries(['winter', 'spring', 'summer', 'autumn'].map((s) => [s, { __KOSPI: 100 }])),
    costBps: 10,
    taxRate: 0,
    lotSize: 0,
    annualCap: null,
    currency: 'KRW',
    limits: { cycleCap: null },
  };
  for (const [w, def] of Object.entries(WINDOWS)) {
    const sim = simulate({
      dates: axis,
      prices: idxPrices,
      account: idxAcc,
      seasons: {},
      config: { mode: 'dca', amount: 1000000, start: def.start, end: def.end, bandPp: BAND_MAIN, pause: null, withStarts: false, fixedTargets: { __KOSPI: 100 }, cycleCapPct: null },
    });
    const s = summarize(sim);
    s.yearly = yearlyOf(s.monthly);
    extras.index[w] = slim(s);
  }
  /* L0 밴드 1%p(현행 실전)·3%p·7%p — T 구간 */
  for (const band of [1, 3, 7]) {
    extras.l0Band[band] = slim(summarize(runSim({ strategy: 'L0', start: T_START, end: T_END, costBps: 10, bandPp: band })));
  }
  /* C6 ON/OFF — 18R 필터. 계좌 월별 신호가 2017-10 이후만 있어 합성 구간에서는 차이가 날 수 없다. */
  const F = BT.filters?.accounts?.[ID];
  extras.c6 = {
    available: Boolean(F && Array.isArray(F.months)),
    signalMonths: F?.months?.length ?? 0,
    note: 'C6(18R 시장 리스크 필터)의 계좌 월별 신호가 2017-10 이후만 있어 합성 구간에는 적용되지 않는다 → C6 ON/OFF는 합성 구간에서 판별력이 없다. 사전 등록 §6-2 주 조건은 C6 OFF(현행)다.',
  };
  /* 보수 0.30%/년 차감 — 합성 구간(지수·금리 합성)에만 적용. 실측 ETF 구간은 NAV 기준이라 이미 보수 반영. */
  {
    const FEE = 0.003;
    const feePrices = {};
    for (const k of A.keys) {
      feePrices[k] = PX.A[k].map((v, i) => {
        if (i >= REAL_I0 || v == null) return v;
        const days = (new Date(`${axis[i]}T00:00:00Z`) - new Date(`${axis[0]}T00:00:00Z`)) / 86400000;
        return v * (1 - FEE) ** (days / 365.25);
      });
    }
    const feeResults = {};
    for (const strat of ['L0', 'S0', 'SR']) {
      feeResults[strat] = slim(summarize(runSim({ strategy: strat, start: T_START, end: T_END, costBps: 10, alpha: ALPHA, prices: feePrices })));
    }
    extras.fee = { perYearPct: 0.3, note: '합성 구간에만 연 0.30% 차감(실측 구간은 ETF NAV에 이미 반영)', results: feeResults };
  }
}

/* =================================================================== *
 * 10. 프록시 충실도 (겹침 구간 실측 — 보고용, 게이트 아님)
 * =================================================================== */
function monthlyFromMap(sym) {
  const s = loadSeries(sym);
  const last = new Map();
  for (const r of s.rows) last.set(r.d.slice(0, 7), r.c);
  return [...last.entries()].sort().map(([m, c]) => ({ m, c }));
}
function monthlyRets(arr) {
  const out = [];
  for (let i = 1; i < arr.length; i += 1) out.push({ m: arr[i].m, r: arr[i].c / arr[i - 1].c - 1 });
  return out;
}
function compare(a, b) {
  const A2 = monthlyRets(monthlyFromMap(a));
  const B2 = monthlyRets(monthlyFromMap(b));
  const bm = new Map(B2.map((x) => [x.m, x.r]));
  const xs = A2.filter((x) => bm.has(x.m)).map((x) => [x.r, bm.get(x.m), x.m]);
  if (xs.length < 12) return null;
  const n = xs.length;
  const mx = xs.reduce((s, v) => s + v[0], 0) / n;
  const my = xs.reduce((s, v) => s + v[1], 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  let se = 0;
  for (const [x, y] of xs) {
    sxy += (x - mx) * (y - my);
    sxx += (x - mx) ** 2;
    syy += (y - my) ** 2;
    se += (x - y) ** 2;
  }
  return {
    n,
    from: xs[0][2],
    to: xs[xs.length - 1][2],
    corr: round(sxy / Math.sqrt(sxx * syy), 3),
    meanDiffPct: round((xs.reduce((s, v) => s + (v[0] - v[1]), 0) / n) * 100, 3),
    tePct: round(Math.sqrt(se / n) * Math.sqrt(12) * 100, 2),
  };
}
const fidelity = {
  '자동차→경기소비재': compare('091180.KS', '266390.KS'),
  '은행→증권': compare('091170.KS', '102970.KS'),
  'KODEX200→철강': compare('069500.KS', '117680.KS'),
  'KODEX200→헬스케어': compare('069500.KS', '266420.KS'),
  'KODEX200→필수소비재': compare('069500.KS', '266410.KS'),
  'KODEX200→고배당': compare('069500.KS', '279530.KS'),
  '국고3년ETF→단기채': compare('114260.KS', '153130.KS'),
  'KOSPI지수(PR)→KODEX200(TR)': compare('^KS11', '069500.KS'),
};
/* 합성 국고3Y 식 vs 실제 114260 (월수익률) */
{
  const real = monthlyRets(monthlyFromMap('114260.KS')).filter((x) => x.m >= '2009-08' && x.m <= '2017-10');
  const pairs = real.filter((x) => synthBondMonthly[x.m] != null).map((x) => [synthBondMonthly[x.m], x.r, x.m]);
  const n = pairs.length;
  const mx = pairs.reduce((s, v) => s + v[0], 0) / n;
  const my = pairs.reduce((s, v) => s + v[1], 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  let se = 0;
  for (const [x, y] of pairs) {
    sxy += (x - mx) * (y - my);
    sxx += (x - mx) ** 2;
    syy += (y - my) ** 2;
    se += (x - y) ** 2;
  }
  fidelity['합성국고3Y식→국고3년ETF'] = {
    n,
    from: pairs[0][2],
    to: pairs[n - 1][2],
    corr: round(sxy / Math.sqrt(sxx * syy), 3),
    meanDiffPct: round((pairs.reduce((s, v) => s + (v[0] - v[1]), 0) / n) * 100, 3),
    tePct: round(Math.sqrt(se / n) * Math.sqrt(12) * 100, 2),
  };
}
/* 합성 의존도: 그 달 목표비중 중 '해당 ETF 실측 데이터가 없어 대체 계열을 쓴' 비중의 합 */
{
  const REAL_AVAILABLE_FROM = {
    '069500': '2009-04-17', '091160': '2009-04-17', '091170': '2009-04-17', '091180': '2009-04-17',
    '102970': '2009-04-17', '117680': '2009-10-30', '114260': '2009-07-29', '423160': '2012-02-22',
    '266390': '2017-03-28', '266410': '2017-03-28', '266420': '2017-03-28', '279530': '2017-10-17',
  };
  const months = axis.filter((d, i) => i > 0 && d.slice(0, 7) !== axis[i - 1].slice(0, 7)).map((d) => d.slice(0, 7));
  let worst = null;
  const byMonth = {};
  for (const mk of months) {
    if (`${mk}-01` >= REAL_START) continue;
    const season = BT.macro.seasons[mk] || 'summer';
    const t = A.targetsBySeason[season] || {};
    let share = 0;
    for (const [k, w] of Object.entries(t)) {
      const avail = REAL_AVAILABLE_FROM[k];
      if (!avail || `${mk}-01` < avail) share += w;
    }
    byMonth[mk] = round(share, 1);
    if (!worst || share > worst.share) worst = { month: mk, share: round(share, 1) };
  }
  extras.syntheticShare = { worst, avg: round(Object.values(byMonth).reduce((a, b) => a + b, 0) / Math.max(1, Object.keys(byMonth).length), 1), months: Object.keys(byMonth).length, byMonth };
}

/* =================================================================== *
 * 11. 게이트 판정
 * =================================================================== */
const T = (regime, strat, cost = 10) => results[regime].T[strat][cost];
const gates = {};
{
  const l0 = T('A', 'L0');
  const g1 = Math.abs(l0.mdd) <= 35.0;
  const per = {};
  for (const strat of ['S0', 'SR']) {
    const s = T('A', strat);
    const s50 = T('A', strat, 50);
    const a2 = T('A2', strat);
    const a3 = T('A3', strat);
    const sSyn = results.A.S[strat][10];
    const sReal = results.A.R[strat][10];
    per[strat] = {
      G2: Math.abs(s.mdd) <= 35.0,
      G3: s.cagr >= l0.cagr - 0.25,
      G4: s.calmar >= l0.calmar,
      G5: (s.worst3y?.pct ?? -999) >= (l0.worst3y?.pct ?? -999) - 1.0,
      G6: s50.cagr >= T('A', 'L0', 50).cagr - 0.25 && s50.calmar >= T('A', 'L0', 50).calmar,
      G7: { A2: a2.cagr >= l0.cagr - 0.25 && a2.calmar >= l0.calmar, A3: a3.cagr >= l0.cagr - 0.25 && a3.calmar >= l0.calmar },
      G8: { S: sSyn.cagr >= results.A.S.L0[10].cagr - 0.25 && sSyn.calmar >= results.A.S.L0[10].calmar, R: sReal.cagr >= results.A.R.L0[10].cagr - 0.25 && sReal.calmar >= results.A.R.L0[10].calmar },
      values: {
        cagr: s.cagr, mdd: s.mdd, calmar: s.calmar, worst3y: s.worst3y?.pct ?? null, cagr50: s50.cagr, calmar50: s50.calmar,
        cagrA2: a2.cagr, calmarA2: a2.calmar, cagrA3: a3.cagr, calmarA3: a3.calmar,
        cagrSyn: sSyn.cagr, calmarSyn: sSyn.calmar, cagrReal: sReal.cagr, calmarReal: sReal.calmar,
      },
    };
    per[strat].G7pass = per[strat].G7.A2 && per[strat].G7.A3;
    per[strat].G8pass = per[strat].G8.S && per[strat].G8.R;
    per[strat].core = per[strat].G2 && per[strat].G3 && per[strat].G4 && per[strat].G5 && per[strat].G6;
  }
  const both = ['S0', 'SR'].every((s) => per[s].core);
  const any = ['S0', 'SR'].some((s) => per[s].core);
  const bothProxy = ['S0', 'SR'].every((s) => per[s].G7pass && per[s].G8pass);
  const anyProxyFlip = ['S0', 'SR'].some((s) => per[s].core && (!per[s].G7pass || !per[s].G8pass));
  let verdict;
  if (both && bothProxy) verdict = '정적 코어 우위(한국)';
  else if (both && !bothProxy) verdict = '판정보류(프록시·구간 민감)';
  else if (any) verdict = '정적 코어 부분 우위';
  else verdict = '현행 L0 유지';
  gates.g1 = { threshold: '|MDD(L0,T)| ≤ 35.0%', value: l0.mdd, pass: g1 };
  gates.perStrategy = per;
  gates.verdict = verdict;
  gates.l0 = { cagr: l0.cagr, mdd: l0.mdd, calmar: l0.calmar, worst3y: l0.worst3y?.pct ?? null, turnover: l0.turnover };
}

/* =================================================================== *
 * 12. 출력
 * =================================================================== */
const out = {
  round: '37R',
  title: '한국 ISA P1 — 2006~2017 프록시 확장 검증',
  builtAt: new Date().toISOString(),
  preregistration: { path: 'docs/r37-kr-p1-preregistration.md', commit: 'a0a03d9' },
  conditions: {
    account: ID,
    currency: A.currency,
    amount: 1000000,
    bandPp: BAND_MAIN,
    cycleCap: CAP,
    duration: DURATION,
    alphaGrid: [ALPHA_GRID[0], ALPHA_GRID[ALPHA_GRID.length - 1], ALPHA_GRID.length],
    alphaPicked: ALPHA,
    windows: WINDOWS,
    dataSource: { file: 'data/backtest.json', builtAt: BT.meta?.builtAt ?? null, sha256: '497ee7509ffe0a1f1ec414d429f537d84354423f2a865705bb7d150436e7caee' },
  },
  diagnostics,
  parity,
  alpha: { learn: { start: LEARN.start, end: LEARN.end, l0: slim(l0Learn) }, picked: alphaPick, curve: alphaCurve },
  results,
  paths: PATHS,
  extras,
  fidelity,
  gates,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(`저장: ${OUT}`);
console.log(`패리티 31R: ${parity.r31.pass ? '통과' : '미달'} (${parity.r31.got.cagr}% / ${parity.r31.got.mdd}%)`);
console.log(`α = ${ALPHA} (학습 L0 MDD ${l0Learn.mdd}% vs SR MDD ${alphaPick.mdd}%)`);
console.log(`G1(L0 생존) ${gates.g1.pass ? '통과' : '실패'} — L0 MDD ${gates.l0.mdd}% (한도 35%)`);
for (const s of ['S0', 'SR']) {
  const g = gates.perStrategy[s];
  console.log(`${s}: G2 ${g.G2 ? '✓' : '✗'} G3 ${g.G3 ? '✓' : '✗'} G4 ${g.G4 ? '✓' : '✗'} G5 ${g.G5 ? '✓' : '✗'} G6 ${g.G6 ? '✓' : '✗'} G7 ${g.G7pass ? '✓' : '✗'} G8 ${g.G8pass ? '✓' : '✗'}`);
}
console.log(`판정: ${gates.verdict}`);

if (MD) {
  const row = (label, s) => `| ${label} | ${p2(s.cagr)} | ${s.mdd} | ${s.calmar} | ${s.sharpe} | ${p2(s.worst3y?.pct)} | ${s.turnover}% | ${Math.round(s.value).toLocaleString('en-US')} |`;
  console.log('\n### 채택안 A · 통합 T (2006-01-02~2026-12-16) · 10bp\n');
  console.log('| 전략 | CAGR | MDD | Calmar | Sharpe | 최악3년 | 회전 | 최종 |');
  console.log('|---|---|---|---|---|---|---|---|');
  for (const strat of ['L0', 'S0', 'SR']) console.log(row(strat, T('A', strat)));
  console.log(row('KOSPI100', extras.index.T));
  console.log('\n### 구간별 CAGR / MDD (A, 10bp)\n');
  console.log('| 구간 | L0 | S0 | SR | KOSPI |');
  console.log('|---|---|---|---|---|');
  for (const w of Object.keys(WINDOWS)) {
    const f = (x) => `${p2(x.cagr)} / ${x.mdd}`;
    console.log(`| ${w} | ${f(T('A', 'L0') ? results.A[w].L0[10] : {})} | ${f(results.A[w].S0[10])} | ${f(results.A[w].SR[10])} | ${f(extras.index[w])} |`);
  }
}
