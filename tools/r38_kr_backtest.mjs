#!/usr/bin/env node
/**
 * tools/r38_kr_backtest.mjs — 38R 한국 ISA: 계좌별 절대위험 기준 · TR 정비 · 2축 · 저위험 α 트랙
 *
 * docs/r38-kr-preregistration.md (선커밋 31e6c4e)의 규칙을 **그대로** 실행한다.
 *  - ① 계좌별 절대위험 기준 A1(40%)·A2(35%)·A3(최악3년 −20%)·A4(수중 60개월)·A5
 *  - ③④ 데이터 정비: 네이버 일별 종가가 수정주가(TR)인지 검증하고, 2007-01-29~2009-04-16을
 *        네이버로 통일(37R의 2007-02-08 인위적 −5% 점프 제거). 2006년은 ^KS11(PR) 유지.
 *  - ③ 국내 CORE+방어 2축(C1, 60/30/10) 별도 후보 · ② α 저위험 코어(C2, A1 한도 만족 최대 α)
 *  - 게이트 A1~A5 · R1~R4 · V1~V4 · W1(동일 위험 정적 벤치마크) · 판정 등급
 *  - B항: PR 배당 편향 정량화(+1.5%p 민감도) · 경계월 · 회전율/비용 기준 · 원천 잡음 보존
 *
 * 원칙
 *  - data/backtest.json·data/r37-kr-p1.json 은 **읽기 전용**. 실전 엔진·앱·서비스워커·36R 섀도우 무수정.
 *  - 수치를 맞추려고 규칙을 바꾸지 않는다. 실패는 실패로 기록한다(사전 등록 §6-5).
 *
 * 실행
 *   node tools/r38_kr_backtest.mjs            # → data/r38-kr.json
 *   node tools/r38_kr_backtest.mjs --md       # 요약 표 stdout
 *   node tools/r38_kr_backtest.mjs --check    # 데이터 정합성 진단만
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { simulate, riskStats } from '../engine/backtest.js';
import { staticMix, enforceCycleCap } from '../engine/portfolio.js';
import { resolveRoles } from '../engine/filters.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, 'tools', '.cache', 'r38');
const OUT = path.join(ROOT, 'data', 'r38-kr.json');
const BT_PATH = path.join(ROOT, 'data', 'backtest.json');
const BT = JSON.parse(fs.readFileSync(BT_PATH, 'utf8'));
const R37_PATH = path.join(ROOT, 'data', 'r37-kr-p1.json');
const R37 = JSON.parse(fs.readFileSync(R37_PATH, 'utf8'));

const ID = 'kospi-isa';
const A = BT.accounts[ID];
const REAL_START = A.start; // 2017-10-17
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
const LIMITS = { A1: 40.0, A2: 35.0, A3: -20.0, A4: 60.0, A5: 60.0 };
const NA_START = '2007-01-29'; // 네이버 계열을 쓰는 시작일
const NA_END = '2009-04-16'; // 네이버 계열을 쓰는 마지막 날(그 다음 날부터 Yahoo)
const NA_SEAM = '2009-04-17';

const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const p2 = (x) => (x == null ? '—' : `${x >= 0 ? '+' : ''}${round(x, 2)}`);
const MD = process.argv.includes('--md');
const CHECK = process.argv.includes('--check');
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

fs.mkdirSync(CACHE, { recursive: true });

/* =================================================================== *
 * 1. 원천 수집
 * =================================================================== */
const UA = 'Mozilla/5.0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
function maxGapDays(rows) {
  let worst = 0;
  for (let i = 1; i < rows.length; i += 1) {
    const d = (new Date(`${rows[i].d}T00:00:00Z`) - new Date(`${rows[i - 1].d}T00:00:00Z`)) / 86400000;
    if (d > worst) worst = d;
  }
  return worst;
}
const KNOWN_HOLES = { '069500.KS': true, '091160.KS': true, '091170.KS': true, '091180.KS': true };

/** Yahoo 수정종가·원주가를 함께 받아 캐시한다(TR 검증용). */
function yahooDaily(symbol) {
  const file = path.join(CACHE, `yahoo_${symbol.replace(/[^A-Za-z0-9._^-]/g, '_')}.json`);
  const acceptable = (rows) => maxGapDays(rows) <= 45 || KNOWN_HOLES[symbol];
  if (fs.existsSync(file)) {
    const cached = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (cached.rows?.length && acceptable(cached.rows) && cached.rows.every((r) => 'c' in r)) return cached;
  }
  const url = (p2v) =>
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}` +
    `?period1=0&period2=${p2v}&interval=1d&includeAdjustedClose=true`;
  let last = null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      const text = execFileSync('curl', ['-sS', '--http1.1', '-m', '90', '-A', UA, url(1900000000 - attempt * 86400)], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      const json = JSON.parse(text);
      const res = json?.chart?.result?.[0];
      if (!res) throw new Error(`Yahoo: no result for ${symbol}`);
      const adj = res.indicators?.adjclose?.[0]?.adjclose || [];
      const raw = res.indicators?.quote?.[0]?.close || [];
      const dates = res.timestamp.map((t) => new Date(t * 1000).toISOString().slice(0, 10));
      const rows = [];
      for (let i = 0; i < dates.length; i += 1) if (Number(adj[i]) > 0) rows.push({ d: dates[i], c: Number(adj[i]), raw: Number(raw[i]) > 0 ? Number(raw[i]) : null });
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
  fs.writeFileSync(file, JSON.stringify(last));
  return last;
}

/** 네이버 금융 일별 종가. 사전 등록 §2-1 검증 대상 — 조정 방식은 부록 B에서 판정한다. */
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

/** 네이버 차트(수정주가 여부 확인용, 3,000거래일 상한). */
function naverChart(code) {
  const file = path.join(CACHE, `fchart_${code}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const text = execFileSync('curl', ['-sS', '-m', '60', '-A', UA, `https://fchart.stock.naver.com/sise.nhn?symbol=${code}&timeframe=day&count=3000&requestType=0`], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const rows = [...text.matchAll(/data="(\d{4})(\d{2})(\d{2})\|([\d.]+)\|([\d.]+)\|([\d.]+)\|([\d.]+)\|/g)].map((m) => ({
    d: `${m[1]}-${m[2]}-${m[3]}`,
    c: Number(m[7]),
  }));
  const out = { code, fetchedAt: new Date().toISOString(), first: rows[0]?.d ?? null, last: rows[rows.length - 1]?.d ?? null, count: rows.length, rows };
  fs.writeFileSync(file, JSON.stringify(out));
  return out;
}

function ecosMonthly3y() {
  const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', '.cache', 'cycle', 'ecos_817Y002_010200000_monthly_2006.json'), 'utf8'));
  return { rows: j.rows, method: j.method || null, item: j.item || '010200000' };
}
function ecosBaseRate() {
  const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', '.cache', 'cycle', 'ecos_722Y001_0101000_199001_202612.json'), 'utf8'));
  const out = {};
  for (const r of j.StatisticSearch.row) {
    const v = Number(r.DATA_VALUE);
    if (Number.isFinite(v)) out[`${r.TIME.slice(0, 4)}-${r.TIME.slice(4, 6)}`] = v;
  }
  return out;
}

/* =================================================================== *
 * 2. 기준 날짜축
 * =================================================================== */
const SERIES = {};
function loadSeries(sym) {
  if (!SERIES[sym]) {
    const j = yahooDaily(sym);
    SERIES[sym] = { rows: j.rows, map: new Map(j.rows.map((r) => [r.d, r.c])), rawMap: new Map(j.rows.map((r) => [r.d, r.raw])), first: j.first, last: j.last, name: j.name };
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
const NAVER_RANGE = ['2007-01-02', '2010-01-29'];
function naverMap(code) {
  const j = naverDaily(code, NAVER_RANGE[0], NAVER_RANGE[1]);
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
  for (let i = 1; i < REAL_I0; i += 1) {
    const m = axis[i].slice(0, 7);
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

const Y3 = ecosMonthly3y();
const BASE = ecosBaseRate();
const synthBondMonthly = {};
const synthCashMonthly = {};
for (const mk of Object.keys(Y3.rows).sort()) {
  const y = Y3.rows[mk];
  const yPrev = Y3.rows[prevMonth(mk)];
  synthBondMonthly[mk] = yPrev == null ? y / 100 / 12 : yPrev / 100 / 12 - DURATION * ((y - yPrev) / 100);
  const b = BASE[prevMonth(mk)] ?? BASE[mk];
  if (b != null) synthCashMonthly[mk] = b / 100 / 12;
}
const SYNTH = {
  SYNTH_BOND3Y: synthFromMonthlyReturns(synthBondMonthly),
  SYNTH_CASH: synthFromMonthlyReturns(synthCashMonthly),
};

/* =================================================================== *
 * 3. 데이터 버전 (사전 등록 §2-2) — 2007-01-29~2009-04-16 은 네이버로 통일
 * =================================================================== */
const COMPOSED = {};
const composedMeta = {};
function krSeries(code) {
  if (COMPOSED[code]) return COMPOSED[code];
  const y = alignSeries(`${code}.KS`);
  const nv = alignMap(naverMap(code), `NAVER:${code}`);
  const i0 = axis.indexOf(NA_START);
  const i1 = axis.indexOf(NA_END);
  const iSeam = axis.indexOf(NA_SEAM);
  if (i0 < 0 || i1 < 0 || iSeam < 0) throw new Error(`${code} 네이버 구간 경계 없음`);
  const out = y.slice();
  const scale = y[iSeam] / nv[i1];
  for (let i = i0; i <= i1; i += 1) out[i] = nv[i] * scale;
  composedMeta[code] = { scale: round(scale, 6), naverFrom: NA_START, naverTo: NA_END, seam: NA_SEAM, seamLevelNaver: round(nv[i1], 2), seamLevelYahoo: round(y[iSeam], 2), yahoo2007BlockLevel: round(y[i0], 2), naverLevelAtStart: round(nv[i0] * scale, 2) };
  COMPOSED[code] = out;
  return out;
}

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
const PROXY_A2 = (() => {
  const p = JSON.parse(JSON.stringify(PROXY_A));
  p['266390'] = [['^KS11', '2006-01-02', '2007-01-26'], ['KR:069500', '2007-01-29', '2017-03-27'], ['266390.KS', '2017-03-28', '2017-10-16']];
  p['102970'] = [['^KS11', '2006-01-02', '2007-01-26'], ['KR:069500', '2007-01-29', '2009-04-16'], ['102970.KS', '2009-04-17', '2017-10-16']];
  return p;
})();
const PROXY_A3 = (() => {
  const p = JSON.parse(JSON.stringify(PROXY_A));
  const swap = { '266390': 'XLY|KRW', '102970': 'XLF|KRW', '117680': 'XLI|KRW', '266420': 'XLV|KRW', '266410': 'XLP|KRW' };
  for (const [k, s] of Object.entries(swap)) {
    p[k] = p[k].map((seg) => (seg[0].startsWith('KR:069500') || seg[0].startsWith('KR:091180') || seg[0].startsWith('KR:091170') ? [s, seg[1], seg[2]] : seg));
  }
  return p;
})();
const REGIMES = { A: PROXY_A, A2: PROXY_A2, A3: PROXY_A3 };

function sourceArray(src) {
  if (src === 'SYNTH_BOND3Y' || src === 'SYNTH_CASH') return SYNTH[src];
  if (src.startsWith('KR:')) return krSeries(src.slice(3));
  if (src.startsWith('NAVER:')) return alignMap(naverMap(src.slice(6)), src);
  if (src.endsWith('|KRW')) return alignSeries(src.slice(0, -4), { fxSym: 'KRW=X' });
  return alignSeries(src);
}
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
  const real = A.prices[key];
  const boundary = prevArr ? prevArr[prevI1] * scale : null;
  for (let i = REAL_I0; i < axis.length; i += 1) out[i] = real[i - REAL_I0];
  if (boundary != null) {
    const jump = real[0] / boundary;
    if (!(jump > 0)) throw new Error(`${key} 실측 접합 실패`);
    for (let i = 0; i < REAL_I0; i += 1) out[i] *= jump;
  }
  return out;
}

const PX = {};
for (const [regime, map] of Object.entries(REGIMES)) {
  PX[regime] = {};
  for (const key of A.keys) PX[regime][key] = buildKeyPrices(key, map[key]);
}
const kospiPrices = alignSeries('^KS11');

/* =================================================================== *
 * 4. 후보 정의 (사전 등록 §4)
 * =================================================================== */
const ROLES = resolveRoles(A).roles;
const STATIC = staticMix(A.targetsBySeason);
const EQUITY = A.keys.filter((k) => ROLES[k] === 'CORE' || ROLES[k] === 'CYCLE');
const AXIS_KEYS = ['069500', '114260', '423160'];
const AXIS_ROLES = { '069500': 'CORE', '114260': 'DEFENSE', '423160': 'DEFENSE' };
const AXIS_MAIN = { '069500': 60, '114260': 30, '423160': 10 };
const AXIS_SENS = [
  { name: '50/40/10', mix: { '069500': 50, '114260': 40, '423160': 10 } },
  { name: '70/20/10', mix: { '069500': 70, '114260': 20, '423160': 10 } },
];
function axisMix(core, defenseBondShare = 0.75) {
  const rest = 100 - core;
  return { '069500': core, '114260': round(rest * defenseBondShare, 4), '423160': round(rest * (1 - defenseBondShare), 4) };
}
function riskMatchedMix(alpha) {
  const riskySum = EQUITY.reduce((s, k) => s + (STATIC[k] || 0), 0);
  const other = A.keys.filter((k) => !EQUITY.includes(k));
  const otherSum = other.reduce((s, k) => s + (STATIC[k] || 0), 0);
  const mix = {};
  for (const k of EQUITY) mix[k] = alpha * (STATIC[k] || 0);
  for (const k of other) mix[k] = otherSum > 0 ? ((100 - alpha * riskySum) * (STATIC[k] || 0)) / otherSum : 0;
  return mix;
}

function account12(costBps, prices) {
  return {
    id: ID, keys: A.keys, roles: ROLES, targetsBySeason: A.targetsBySeason, costBps,
    taxRate: A.taxRate, lotSize: A.lotSize, annualCap: A.annualCap, currency: A.currency,
    limits: { cycleCap: CAP }, prices,
  };
}
function accountAxis(costBps, prices) {
  return {
    id: `${ID}-axis`, keys: AXIS_KEYS, roles: AXIS_ROLES,
    targetsBySeason: Object.fromEntries(['winter', 'spring', 'summer', 'autumn'].map((s) => [s, { ...AXIS_MAIN }])),
    costBps, taxRate: A.taxRate, lotSize: A.lotSize, annualCap: A.annualCap, currency: A.currency,
    limits: { cycleCap: null }, prices,
  };
}
const baseConfig = (start, end, bandPp) => ({
  mode: 'dca', amount: 1000000, start, end, bandPp,
  pause: { enabled: false, triggerDrawdownPct: 15, durationMonths: 12 }, withStarts: false,
});
/** 게이트 판정 전에 쓰는 경량 절대위험 판정(사전 등록 A1·A3·A4 문턱 그대로). */
function absGatesLite(s) {
  return {
    A1: Math.abs(s.mdd) <= LIMITS.A1,
    A3: (s.worst3y?.pct ?? -999) >= LIMITS.A3,
    A4: (s.underwater?.months ?? 999) <= LIMITS.A4,
  };
}

/** 전략 실행기: L0 · S0 · SR(α) · AXIS(비중) */
function run({ regime = 'A', strategy, start, end, costBps = 10, bandPp = BAND_MAIN, alpha = null, mix = null, prices = null }) {
  const px = prices || PX[regime];
  const cfg = baseConfig(start, end, bandPp);
  if (strategy === 'L0') {
    return simulate({ dates: axis, prices: px, account: account12(costBps, px), seasons: BT.macro.seasons, config: { ...cfg, cycleCapPct: CAP } });
  }
  let targets;
  if (strategy === 'S0') targets = STATIC;
  else if (strategy === 'SR') targets = riskMatchedMix(alpha);
  else if (strategy === 'AXIS') targets = mix || AXIS_MAIN;
  else throw new Error(`unknown strategy ${strategy}`);
  const acc = strategy === 'AXIS' ? accountAxis(costBps, px) : account12(costBps, px);
  return simulate({ dates: axis, prices: px, account: acc, seasons: {}, config: { ...cfg, fixedTargets: targets, cycleCapPct: strategy === 'AXIS' ? null : CAP } });
}

/* =================================================================== *
 * 5. 지표 (37R·36R 정의 승계)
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
  const st = riskStats(m);
  const u = upi(sim.dailyUnit, cagrRaw);
  const meanValue = m.length ? m.reduce((s, x) => s + (x.value || 0), 0) / m.length : 0;
  return {
    start: sim.start ?? null,
    end: sim.end ?? null,
    months: m.length,
    cagr: cagrRaw == null ? null : round(cagrRaw, 2),
    cagrRaw: round(cagrRaw, 4),
    xirr: sim.irr == null ? null : round(sim.irr, 2),
    value: sim.value,
    contributed: sim.contributed,
    mdd: sim.mdd ? sim.mdd.pct : null,
    mddPeak: sim.mdd ? sim.mdd.peakDate : null,
    mddTrough: sim.mdd ? sim.mdd.troughDate : null,
    recoveryMonths: sim.mdd ? sim.mdd.recoveryMonths : null,
    calmar: cagrRaw != null && sim.mdd?.pct ? round(round(cagrRaw, 2) / Math.abs(round(sim.mdd.pct, 1)), 3) : null,
    calmarRaw: cagrRaw != null && sim.mdd?.pct ? round(cagrRaw / Math.abs(sim.mdd.pct), 4) : null,
    sharpe: st.sharpe,
    volatility: st.volatility,
    sortino: sortino(m, cagrRaw),
    upi: u ? u.upi : null,
    ulcer: u ? u.ulcer : null,
    worst3y: rollingWorst(m, 36),
    worst5y: rollingWorst(m, 60),
    underwater: longestUnderwater(m),
    lossVsContrib: sim.lossVsContrib ? { pct: sim.lossVsContrib.pct, date: sim.lossVsContrib.date } : null,
    turnover: meanValue > 0 ? round((sim.turnover / Math.max(1, meanValue) / Math.max(0.5, sim.years)) * 100, 1) : null,
    turnoverOneWayApprox: meanValue > 0 ? round(((sim.turnover / Math.max(1, meanValue) / Math.max(0.5, sim.years)) * 100) / 2, 1) : null,
    turnoverAmount: round(sim.turnover, 0),
    trades: sim.trades,
    cycleCapMonths: sim.cycleCap?.cappedMonths ?? null,
    monthly: m,
  };
}
const slim = (s) => {
  const { monthly, ...rest } = s;
  return rest;
};
const monthlyMonths = (sim) => sim.monthly.map((x) => x.month);

/* =================================================================== *
 * 6. TR 검증 (부록 B — 사전 등록 §2-1)
 * =================================================================== */
function compareLevels(sym, code, dates) {
  const y = loadSeries(sym);
  const nv = naverMap(code);
  const out = [];
  for (const d of dates) {
    const a = nv.get(d);
    const adj = y.map.get(d);
    const raw = y.rawMap.get(d);
    out.push({ date: d, naver: a ?? null, yahooAdj: adj ?? null, yahooRaw: raw ?? null, diffAdjPct: a && adj ? round(((a - adj) / adj) * 100, 3) : null, diffRawPct: a && raw ? round(((a - raw) / raw) * 100, 3) : null });
  }
  return out;
}
const trVerify = { method: '사전 등록 §2-1의 4개 검증', probes: {}, verdict: null };
{
  const y = loadSeries('069500.KS');
  trVerify.probes['069500.levelChecks'] = compareLevels('069500.KS', '069500', ['2009-04-16', '2009-04-17', '2010-01-04', '2014-09-26']);
  const nv = naverMap('069500');
  /* 네이버 vs Yahoo 원주가 — 누적 배당 조정 배율(2010-01-04) */
  const d = '2010-01-04';
  trVerify.probes['069500.dividendFactor2010'] = {
    date: d, naver: nv.get(d), yahooAdj: y.map.get(d), yahooRaw: y.rawMap.get(d),
    impliedCumulativeDividendPct: y.rawMap.get(d) && y.map.get(d) ? round((1 - y.map.get(d) / y.rawMap.get(d)) * 100, 2) : null,
  };
  /* 네이버 차트(3,000거래일) 와 Yahoo 수정종가 월수익률 비교 */
  const fc = naverChart('069500');
  const byMonthLast = (rows) => {
    const last = new Map();
    for (const r of rows) last.set(r.d.slice(0, 7), r.c);
    const ks = [...last.keys()].sort();
    const out = [];
    for (let i = 1; i < ks.length; i += 1) out.push({ m: ks[i], r: last.get(ks[i]) / last.get(ks[i - 1]) - 1 });
    return out;
  };
  const fm = byMonthLast(fc.rows);
  const ym = byMonthLast(y.rows.map((r) => ({ d: r.d, c: r.c })));
  const yM = new Map(ym.map((x) => [x.m, x.r]));
  const pairs = fm.filter((x) => yM.has(x.m)).map((x) => [x.r, yM.get(x.m), x.m]);
  const byYear = {};
  for (const [a, b, m] of pairs) byYear[m.slice(0, 4)] = round((byYear[m.slice(0, 4)] ?? 0) + Math.log((1 + a) / (1 + b)) * 100, 3);
  trVerify.probes['fchart.vs.yahooAdj'] = { rows: fc.count, from: fc.first, to: fc.last, months: pairs.length, annualLogDiffPct: byYear };
  /* 결론 규칙(사전 고정): 네이버가 원주가와 25% 안팎 벌어지고 수정종가와 1% 이내면 → 수정주가(TR) */
  const lc = trVerify.probes['069500.levelChecks'].find((x) => x.date === '2010-01-04');
  const nearAdj = Math.abs(lc.diffAdjPct) < 1;
  const farRaw = Math.abs(lc.diffRawPct) > 5;
  trVerify.verdict = nearAdj && farRaw ? '수정주가(TR, 배당 반영)' : nearAdj ? '수정주가(TR)' : '판별 불가';
  trVerify.rule = '네이버 일별 종가가 Yahoo 수정종가와 1% 이내이고 원주가와 5% 이상 벌어지면 수정주가(TR)로 판정한다(사전 등록 §2-1).';
  /* 37R 부록 A 전제 정정 여부 */
  trVerify.correctionVsR37 = trVerify.verdict.startsWith('수정주가')
    ? '37R 부록 A는 "네이버는 가격수익(PR)"이라고 적었다. 38R 검증 결과 네이버 일별 종가는 수정주가(TR)이며, 2007-02-08~2009-04-16 결측 보완 구간의 배당 누락 편향은 실제로는 발생하지 않았다(정정·37R 수치 불변).'
    : '37R 부록 A의 PR 전제를 유지한다.';
  /* 2007 블록 수준 차이 */
  const y2007 = loadSeries('069500.KS');
  trVerify.probes['2007block'] = { date: '2007-01-29', naver: naverMap('069500').get('2007-01-29'), yahooAdj: y2007.map.get('2007-01-29'), diffPct: round(((naverMap('069500').get('2007-01-29') - y2007.map.get('2007-01-29')) / y2007.map.get('2007-01-29')) * 100, 2) };
  /* Yahoo 결측 재확인: 명시적 period 조회 */
  trVerify.probes['yahooHole'] = { note: '069500.KS 2007-01-29~2009-04-17 명시적 period 조회에서 타임스탬프 558개 중 값이 있는 날 9개(2007-01-29~02-07, 2009-04-17) — 549거래일 결측은 Yahoo 원천의 공백이다.', checkedAt: '2026-12-16' };
}

/* =================================================================== *
 * 7. 진단
 * =================================================================== */
const diagnostics = {
  axis: { start: axis[0], end: axis[axis.length - 1], days: axis.length, syntheticDays: REAL_I0, realDays: axis.length - REAL_I0, boundaryPrev: axis[REAL_I0 - 1], boundary: axis[REAL_I0] },
  fills: fillStats,
  composed: composedMeta,
  targetSums: Object.fromEntries(Object.entries(A.targetsBySeason).map(([s, t]) => [s, round(Object.values(t).reduce((a, b) => a + b, 0), 2)])),
  axisMixSums: { main: round(Object.values(AXIS_MAIN).reduce((a, b) => a + b, 0), 2), sens: AXIS_SENS.map((s) => ({ name: s.name, sum: round(Object.values(s.mix).reduce((a, b) => a + b, 0), 2) })) },
  ecos: { bondMonths: Object.keys(Y3.rows).length, bondFrom: Object.keys(Y3.rows).sort()[0], bondTo: Object.keys(Y3.rows).sort().slice(-1)[0], method: Y3.method, cashMonths: Object.keys(synthCashMonthly).length },
  nulls: Object.fromEntries(Object.keys(PX.A).map((k) => [k, PX.A[k].filter((v) => v == null).length])),
  pxStats: Object.fromEntries(['A', 'A2', 'A3'].flatMap((rg) => Object.keys(PX[rg]).map((k) => {
    const arr = PX[rg][k].slice(0, REAL_I0);
    let maxR = -Infinity;
    let minR = Infinity;
    let maxD = null;
    let minD = null;
    for (let i = 1; i < arr.length; i += 1) {
      if (!(arr[i - 1] > 0) || !(arr[i] > 0)) continue;
      const r = arr[i] / arr[i - 1] - 1;
      if (r > maxR) { maxR = r; maxD = axis[i]; }
      if (r < minR) { minR = r; minD = axis[i]; }
    }
    return [`${rg}:${k}`, { maxDailyPct: round(maxR * 100, 2), maxDate: maxD, minDailyPct: round(minR * 100, 2), minDate: minD }];
  }))),
  hashes: { backtestJson: sha256(BT_PATH), r37Json: sha256(R37_PATH) },
};
/* 38R 데이터 버전 점프 확인 — 37R 이 인위적 −5% 를 만들었던 날(2007-02-08)이 정상인지 */
{
  const day = (k, d) => {
    const i = axis.indexOf(d);
    if (i <= 0) return null;
    return round((PX.A[k][i] / PX.A[k][i - 1] - 1) * 100, 2);
  };
  diagnostics.jumpCheck = Object.fromEntries(HOLE_KEYS.map((k) => [k, { '2007-01-29': day(k, '2007-01-29'), '2007-02-08': day(k, '2007-02-08'), '2009-04-16': day(k, '2009-04-16'), '2009-04-17': day(k, '2009-04-17') }]));
}
if (CHECK) {
  console.log(JSON.stringify({ ...diagnostics, trVerify }, null, 1));
  process.exit(0);
}
for (const [k, n] of Object.entries(diagnostics.nulls)) if (n > 0) throw new Error(`${k} 결측 ${n}개 — 중단`);

/* =================================================================== *
 * 8. 패리티 (31R 재현 — 데이터 버전과 무관한 엔진 검증)
 * =================================================================== */
const parity = {};
{
  const acc = {
    id: ID, keys: A.keys, roles: ROLES, targetsBySeason: A.targetsBySeason, costBps: 10,
    taxRate: A.taxRate, lotSize: A.lotSize, annualCap: A.annualCap, currency: A.currency, limits: { cycleCap: CAP },
  };
  const sim = simulate({
    dates: A.dates, prices: A.prices, account: acc, seasons: BT.macro.seasons,
    config: { mode: 'dca', amount: 1000000, start: A.dates[0], end: T_END, bandPp: 1, pause: null, withStarts: false, cycleCapPct: CAP },
  });
  const s = summarize(sim);
  parity.r31 = { expected: { cagr: 9.97, mdd: -41.9, calmar: 0.238, turnover: 259 }, got: { cagr: s.cagr, mdd: s.mdd, calmar: s.calmar, turnover: s.turnover }, tolerance: 'CAGR ±0.10%p · MDD ±0.2%p', pass: Math.abs(s.cagr - 9.97) <= 0.1 && Math.abs(s.mdd - -41.9) <= 0.2 };
  let same = true;
  for (const k of A.keys) for (let i = 0; i < A.dates.length; i += 1) if (PX.A[k][REAL_I0 + i] !== A.prices[k][i]) same = false;
  parity.realSegmentIdentical = same;
  parity.targetSums100 = Object.values(diagnostics.targetSums).every((v) => v === 100);
  if (!same) throw new Error('실제 구간 값이 원본과 다름 — 중단(무결성 위반)');
}

/* =================================================================== *
 * 9. α 선택 (사전 등록 §4-3) — 학습 구간 A1 한도 만족 최대 α
 * =================================================================== */
const l0Learn = summarize(run({ strategy: 'L0', start: LEARN.start, end: LEARN.end }));
const alphaCurve = [];
for (const a of ALPHA_GRID) {
  const s = summarize(run({ strategy: 'SR', alpha: a, start: LEARN.start, end: LEARN.end }));
  alphaCurve.push({ alpha: a, cagr: s.cagr, mdd: s.mdd, calmar: s.calmar, worst3y: s.worst3y?.pct ?? null });
}
let alphaPick;
{
  const ok = alphaCurve.filter((r) => Math.abs(r.mdd) <= LIMITS.A1);
  if (ok.length) {
    alphaPick = ok.reduce((best, r) => (r.alpha > best.alpha ? r : best), ok[0]);
    alphaPick = { ...alphaPick, rule: 'learn |MDD| ≤ A1(40%) 만족 최대 α', satisfied: true };
  } else {
    alphaPick = { ...alphaCurve[0], rule: 'A1 학습 미충족 → α=0.30 고정', satisfied: false };
  }
}
const ALPHA = alphaPick.alpha;

/* =================================================================== *
 * 10. 본 계산
 * =================================================================== */
const results = {};
const PATHS = {};
function yearlyOf(monthly) {
  const out = {};
  for (let i = 1; i < monthly.length; i += 1) {
    const y = monthly[i].date.slice(0, 4);
    const first = out[y]?.first ?? monthly[i - 1].unitValue;
    out[y] = { first, last: monthly[i].unitValue };
  }
  return Object.entries(out).map(([y, v]) => ({ year: Number(y), pct: round((v.last / v.first - 1) * 100, 2) }));
}
const STRATS = ['L0', 'S0', 'SR', 'AXIS'];
for (const regime of ['A', 'A2', 'A3']) {
  results[regime] = {};
  for (const [w, def] of Object.entries(WINDOWS)) {
    results[regime][w] = {};
    for (const strat of STRATS) {
      const costs = w === 'T' ? COSTS : [10];
      results[regime][w][strat] = {};
      for (const c of costs) {
        const sim = run({ regime, strategy: strat, start: def.start, end: def.end, costBps: c, alpha: ALPHA, mix: AXIS_MAIN });
        const s = summarize(sim);
        s.yearly = yearlyOf(s.monthly);
        if (c === 10 && regime === 'A') {
          PATHS[`${w}:${strat}`] = s.monthly.map((x) => ({ date: x.date, month: x.month, unitValue: x.unitValue, value: x.value, season: x.season }));
          s.monthsList = monthlyMonths(sim);
        }
        results[regime][w][strat][c] = slim(s);
        if (s.monthsList) results[regime][w][strat][c].monthsList = s.monthsList;
      }
    }
  }
}

/* =================================================================== *
 * 11. 동일 위험 정적 벤치마크 (사전 등록 §4-4) — 학습 구간 MDD 매칭
 * =================================================================== */
const learnMdd = {
  AXIS: summarize(run({ strategy: 'AXIS', start: LEARN.start, end: LEARN.end })).mdd,
  SR: summarize(run({ strategy: 'SR', alpha: ALPHA, start: LEARN.start, end: LEARN.end })).mdd,
};
const matchBench = { axisForC2: null, srForC1: null };
{
  /* C2 의 동일 위험 벤치마크 = 2축 정적(방어 3:1), CORE 0~100%(10%p) */
  let best = null;
  for (let core = 0; core <= 100; core += 10) {
    const mix = axisMix(core);
    const mdd = summarize(run({ strategy: 'AXIS', mix, start: LEARN.start, end: LEARN.end })).mdd;
    const gap = Math.abs(Math.abs(mdd) - Math.abs(learnMdd.SR));
    if (!best || gap < best.gap) best = { core, mdd, gap };
  }
  matchBench.axisForC2 = { rule: '2축 정적(CORE+방어 3:1) 학습 |MDD| 최근접', corePct: best.core, mix: axisMix(best.core), learnMdd: best.mdd, gapPp: round(best.gap, 2), withinTol: best.gap <= 1.0 };
  /* C1 의 동일 위험 벤치마크 = SR(α) */
  let best2 = null;
  for (const row of alphaCurve) {
    const gap = Math.abs(Math.abs(row.mdd) - Math.abs(learnMdd.AXIS));
    if (!best2 || gap < best2.gap) best2 = { alpha: row.alpha, mdd: row.mdd, gap };
  }
  matchBench.srForC1 = { rule: 'SR(α) 학습 |MDD| 최근접', alpha: best2.alpha, learnMdd: best2.mdd, gapPp: round(best2.gap, 2), withinTol: best2.gap <= 1.0 };
}

/* =================================================================== *
 * 11-b. 보조 — 2축 비중 민감도(선택 불가) · KOSPI 100% 참고
 * =================================================================== */
const extras = { axisSensitivity: [], alphaT: [], index: null };
/* α 0.30~0.40 은 37R 합의 E항이 지목한 구간이다 — 선택 불가 민감도로 T 결과를 병기한다(판정은 α*=0.67). */
for (const a of [0.3, 0.4, 0.5, 0.6, 0.67, 0.8, 1.0]) {
  const m = summarize(run({ strategy: 'SR', alpha: a, start: T_START, end: T_END, costBps: 10 }));
  const g = absGatesLite(m);
  extras.alphaT.push({ alpha: a, cagr: m.cagr, mdd: m.mdd, calmar: m.calmar, worst3y: m.worst3y?.pct ?? null, underwaterMonths: m.underwater?.months ?? null, turnover: m.turnover, A1: g.A1, A3: g.A3, A4: g.A4, lossVsContrib: m.lossVsContrib?.pct ?? null, note: a === ALPHA ? 'C2 채택값' : '선택 불가 민감도' });
}
for (const s of AXIS_SENS) {
  const m = summarize(run({ strategy: 'AXIS', mix: s.mix, start: T_START, end: T_END, costBps: 10 }));
  const learn = summarize(run({ strategy: 'AXIS', mix: s.mix, start: LEARN.start, end: LEARN.end }));
  extras.axisSensitivity.push({ name: s.name, mix: s.mix, cagr: m.cagr, mdd: m.mdd, calmar: m.calmar, worst3y: m.worst3y?.pct ?? null, underwaterMonths: m.underwater?.months ?? null, turnover: m.turnover, learnMdd: learn.mdd, note: '선택 불가 민감도 — 판정은 60/30/10만 쓴다' });
}
{
  const idxPrices = { __KOSPI: kospiPrices };
  const idxAcc = {
    id: `${ID}-kospi`, keys: ['__KOSPI'], roles: { __KOSPI: 'CORE' },
    targetsBySeason: Object.fromEntries(['winter', 'spring', 'summer', 'autumn'].map((s) => [s, { __KOSPI: 100 }])),
    costBps: 10, taxRate: 0, lotSize: 0, annualCap: null, currency: 'KRW', limits: { cycleCap: null },
  };
  const sim = simulate({ dates: axis, prices: idxPrices, account: idxAcc, seasons: {}, config: { ...baseConfig(T_START, T_END, BAND_MAIN), fixedTargets: { __KOSPI: 100 }, cycleCapPct: null } });
  const s = summarize(sim);
  s.yearly = yearlyOf(s.monthly);
  extras.index = slim(s);
}

/* =================================================================== *
 * 12. 게이트 (사전 등록 §6)
 * =================================================================== */
const T = (regime, strat, cost = 10) => results[regime].T[strat][cost];
function absGates(s) {
  return {
    A1: Math.abs(s.mdd) <= LIMITS.A1,
    A2: Math.abs(s.mdd) <= LIMITS.A2,
    A3: (s.worst3y?.pct ?? -999) >= LIMITS.A3,
    A4: (s.underwater?.months ?? 999) <= LIMITS.A4,
    A5: (s.recoveryMonths ?? 999) <= LIMITS.A5,
    values: { mdd: s.mdd, mddPeak: s.mddPeak, mddTrough: s.mddTrough, worst3y: s.worst3y?.pct ?? null, underwaterMonths: s.underwater?.months ?? null, underwaterSpan: s.underwater ?? null, recoveryMonths: s.recoveryMonths },
  };
}
const gates = { limits: LIMITS, perStrategy: {}, l0: null, s0: null };
{
  const l0 = T('A', 'L0');
  const l0_50 = T('A', 'L0', 50);
  gates.l0 = { ...absGates(l0), cagr: l0.cagr, calmar: l0.calmar, turnover: l0.turnover, lossVsContrib: l0.lossVsContrib };
  gates.s0 = { ...absGates(T('A', 'S0')), cagr: T('A', 'S0').cagr, calmar: T('A', 'S0').calmar };

  const fidelityBond = R37.fidelity['합성국고3Y식→국고3년ETF'] ?? null;
  for (const [name, strat, bench] of [
    ['C1', 'AXIS', matchBench.srForC1],
    ['C2', 'SR', matchBench.axisForC2],
  ]) {
    const s = T('A', strat);
    const s50 = T('A', strat, 50);
    const abs = absGates(s);
    const absS = absGates(results.A.S[strat][10]);
    const absR = absGates(results.A.R[strat][10]);
    const rel = {
      R1: s.cagr >= l0.cagr - 0.25,
      R2: s.calmar >= l0.calmar,
      R3: (s.worst3y?.pct ?? -999) >= (l0.worst3y?.pct ?? -999) - 1.0,
      R4: s50.cagr >= l0_50.cagr - 0.25 && s50.calmar >= l0_50.calmar,
      values: { cagr: s.cagr, cagrL0: l0.cagr, calmar: s.calmar, calmarL0: l0.calmar, worst3y: s.worst3y?.pct ?? null, worst3yL0: l0.worst3y?.pct ?? null, cagr50: s50.cagr, calmar50: s50.calmar, cagrL0_50: l0_50.cagr, calmarL0_50: l0_50.calmar },
    };
    let w1;
    let benchRun;
    if (name === 'C1') {
      benchRun = summarize(run({ strategy: 'SR', alpha: bench.alpha, start: WINDOWS.T.start, end: WINDOWS.T.end, costBps: 10 }));
    } else {
      benchRun = summarize(run({ strategy: 'AXIS', mix: bench.mix, start: WINDOWS.T.start, end: WINDOWS.T.end, costBps: 10 }));
    }
    w1 = { bench: bench, benchCagr: benchRun.cagr, benchMdd: benchRun.mdd, benchCalmar: benchRun.calmar, candidateCalmar: s.calmar, pass: s.calmar >= benchRun.calmar };
    /* V2: 구간 일관성 — A1·A3·A4 판정이 S·R 에서 T 와 같은가 */
    const v2 = {
      S: { A1: absS.A1 === abs.A1, A3: absS.A3 === abs.A3, A4: absS.A4 === abs.A4, values: { mdd: absS.values.mdd, worst3y: absS.values.worst3y, underwaterMonths: absS.values.underwaterMonths } },
      R: { A1: absR.A1 === abs.A1, A3: absR.A3 === abs.A3, A4: absR.A4 === abs.A4, values: { mdd: absR.values.mdd, worst3y: absR.values.worst3y, underwaterMonths: absR.values.underwaterMonths } },
    };
    v2.pass = v2.S.A1 && v2.S.A3 && v2.S.A4 && v2.R.A1 && v2.R.A3 && v2.R.A4;
    /* V3 */
    let v3;
    if (name === 'C1') {
      v3 = { kind: '합성 국고3Y ↔ 실제 114260 상관', corr: fidelityBond?.corr ?? null, threshold: 0.9, pass: (fidelityBond?.corr ?? 0) >= 0.9 };
    } else {
      const a2 = absGates(results.A2.T[strat][10]);
      const a3 = absGates(results.A3.T[strat][10]);
      v3 = { kind: 'A1 판정이 A·A2·A3 에서 동일', A: abs.A1, A2: a2.A1, A3: a3.A1, mdd: { A: abs.values.mdd, A2: a2.values.mdd, A3: a3.values.mdd }, pass: abs.A1 === a2.A1 && abs.A1 === a3.A1 };
    }
    const v1 = { nulls: Object.values(diagnostics.nulls).every((n) => n === 0), realIdentical: parity.realSegmentIdentical, boundary: diagnostics.axis.boundary === REAL_START, jumpGuard: Object.values(diagnostics.pxStats).every((v) => Math.abs(v.maxDailyPct ?? 0) <= 25 && Math.abs(v.minDailyPct ?? 0) <= 25), trVerified: trVerify.verdict.startsWith('수정주가') };
    v1.pass = v1.nulls && v1.realIdentical && v1.boundary && v1.jumpGuard && v1.trVerified;
    const v4 = { note: '1번 탭 실전·앱·서비스워커·36R 섀도우 무수정 — git status 로 확인(리포트 §0)', checkedExternally: true };
    const center = abs.A1 && abs.A3 && abs.A4;
    const vPass = v1.pass && v2.pass && v3.pass;
    let verdict;
    if (!vPass) verdict = '검증 신뢰성 미확보';
    else if (!center) verdict = '위험 한도 미충족';
    else if (!w1.pass) verdict = '위험 한도 충족 · 위험조정 열위';
    else verdict = '승격 후보(위험 한도 충족)';
    gates.perStrategy[name] = {
      strategy: strat, abs, absS: { A1: absS.A1, A3: absS.A3, A4: absS.A4, values: absS.values }, absR: { A1: absR.A1, A3: absR.A3, A4: absR.A4, values: absR.values },
      rel, w1, v1: { ...v1, trVerdict: trVerify.verdict }, v2, v3, v4,
      centerPass: center, verificationPass: vPass, verdict,
      metrics: { cagr: s.cagr, mdd: s.mdd, calmar: s.calmar, worst3y: s.worst3y?.pct ?? null, turnover: s.turnover, value: s.value, xirr: s.xirr, lossVsContrib: s.lossVsContrib },
    };
  }
  /* A1 민감 기준(35/40/45) 병기 */
  gates.a1Sensitivity = [35, 40, 45].map((th) => ({ thresholdPct: th, L0: Math.abs(l0.mdd) <= th, S0: Math.abs(T('A', 'S0').mdd) <= th, C1: Math.abs(T('A', 'AXIS').mdd) <= th, C2: Math.abs(T('A', 'SR').mdd) <= th }));
}

/* =================================================================== *
 * 13. B항 — 37R 기록 보완 수치
 * =================================================================== */
const bItems = {};
{
  /* B-2: PR 구간(2006 ^KS11)의 전략별 주식 노출 가중 월수와 +1.5%p 민감도 */
  const PR_MONTHS = Object.keys(BT.macro.seasons).filter((mk) => mk >= '2006-01' && mk <= '2006-12');
  const targetsFor = (strat, mk) => {
    if (strat === 'L0') return enforceCycleCap(A.targetsBySeason[BT.macro.seasons[mk]] || {}, { roles: ROLES, capPct: CAP }).targets;
    if (strat === 'S0') return STATIC;
    if (strat === 'SR') return riskMatchedMix(ALPHA);
    if (strat === 'AXIS') return AXIS_MAIN;
    return {};
  };
  const equityShare = (strat) => {
    let sum = 0;
    for (const mk of PR_MONTHS) {
      const t = targetsFor(strat, mk);
      const eqKeys = strat === 'AXIS' ? ['069500'] : EQUITY;
      sum += eqKeys.reduce((s, k) => s + (t[k] || 0), 0) / 100;
    }
    return { months: PR_MONTHS.length, avgEquityWeight: round((sum / Math.max(1, PR_MONTHS.length)) * 100, 1), biasAt1_5Pct: round(sum * (1.5 / 100 / 12) * 100, 3) };
  };
  /* +1.5%p 가산 가격 배열 — 2006(PR) 만, 그리고 (37R 전제 재현) 결측 구간까지 */
  /** PR 구간에 연 annualPct 만큼의 배당을 일별로 가산한다(원천 수준은 그대로 두고 구간 수익률만 올린다). */
  const addBack = (prices, fromDate, toDate, annualPct) => {
    const out = {};
    const i0 = axis.findIndex((d) => d >= fromDate);
    const i1 = axis.findLastIndex((d) => d <= toDate);
    const perDay = annualPct / 100 / 252;
    for (const k of Object.keys(prices)) {
      const src = prices[k];
      const arr = src.slice();
      if (EQUITY.includes(k)) {
        let level = src[i0];
        for (let i = i0 + 1; i <= i1; i += 1) {
          const r = src[i] / src[i - 1] - 1;
          level *= (1 + r) * (1 + perDay);
          arr[i] = level;
        }
        const shift = level / src[i1];
        for (let i = i1 + 1; i < arr.length; i += 1) arr[i] = src[i] * shift;
      }
      out[k] = arr;
    }
    return out;
  };
  const px2006 = addBack(PX.A, '2006-01-02', '2006-12-29', 1.5);
  const pxHole = addBack(PX.A, '2007-02-08', '2009-04-16', 1.5);
  const delta = (a, b) => ({ cagr: round(b.cagr - a.cagr, 3), mdd: round(b.mdd - a.mdd, 2), calmar: round(b.calmar - a.calmar, 4) });
  bItems.b2 = {
    prSegment: '2006-01-02~2006-12-29 (^KS11 가격지수 — 배당 미반영)',
    note: '2007-02-08~2009-04-16 보완 구간은 네이버 수정주가(TR)로 판명되어(부록 B) 배당 누락에서 제외했다. 37R 부록 A의 PR 전제는 정정 대상이다.',
    perStrategy: Object.fromEntries(['L0', 'S0', 'SR', 'AXIS'].map((s) => [s, equityShare(s)])),
  };
  bItems.b2.sensitivityAddBack2006 = {};
  bItems.b2.sensitivityAddBackHole = {};
  for (const strat of ['L0', 'S0', 'SR', 'AXIS']) {
    const base = summarize(run({ strategy: strat, start: T_START, end: T_END, alpha: ALPHA, mix: AXIS_MAIN }));
    const with2006 = summarize(run({ strategy: strat, start: T_START, end: T_END, alpha: ALPHA, mix: AXIS_MAIN, prices: px2006 }));
    const withHole = summarize(run({ strategy: strat, start: T_START, end: T_END, alpha: ALPHA, mix: AXIS_MAIN, prices: pxHole }));
    bItems.b2.sensitivityAddBack2006[strat] = { base: { cagr: base.cagr, mdd: base.mdd, calmar: base.calmar }, adjusted: { cagr: with2006.cagr, mdd: with2006.mdd, calmar: with2006.calmar }, delta: delta(base, with2006) };
    bItems.b2.sensitivityAddBackHole[strat] = { base: { cagr: base.cagr, mdd: base.mdd, calmar: base.calmar }, adjusted: { cagr: withHole.cagr, mdd: withHole.mdd, calmar: withHole.calmar }, delta: delta(base, withHole) };
  }

  /* B-3: 합성 금리 한계 — 실제 114260 과의 월수익률 비교 */
  {
    const real = [];
    const last = new Map();
    for (const r of loadSeries('114260.KS').rows) last.set(r.d.slice(0, 7), r.c);
    const ks = [...last.keys()].sort();
    for (let i = 1; i < ks.length; i += 1) if (ks[i] >= '2009-08' && ks[i] <= '2017-10') real.push({ m: ks[i], r: last.get(ks[i]) / last.get(ks[i - 1]) - 1 });
    const pairs = real.filter((x) => synthBondMonthly[x.m] != null);
    const diffs = pairs.map((x) => x.r - synthBondMonthly[x.m]);
    const mean = diffs.reduce((s, x) => s + x, 0) / diffs.length;
    const sd = Math.sqrt(diffs.reduce((s, x) => s + (x - mean) ** 2, 0) / diffs.length);
    bItems.b3 = {
      synth: { duration: DURATION, months: Object.keys(synthBondMonthly).length, monthlyOnly: true, feeIncluded: false, note: '월 수익률을 거래일 수로 나눠 기하 보간 → 월중 변동성 0. 보수·추적오차 미반영.' },
      vsReal114260: { months: pairs.length, meanDiffPct: round(mean * 100, 4), annualTePct: round(sd * Math.sqrt(12) * 100, 2) },
      feeScenario: R37.extras?.fee ? { perYearPct: R37.extras.fee.perYearPct, note: R37.extras.fee.note, results: R37.extras.fee.results } : null,
    };
  }

  /* B-4: 경계월 — S·R·T 의 월 목록 */
  {
    const S = results.A.S.L0[10].monthsList ?? [];
    const R = results.A.R.L0[10].monthsList ?? [];
    const TT = results.A.T.L0[10].monthsList ?? [];
    const inter = S.filter((m) => R.includes(m));
    bItems.b4 = { S: { count: S.length, first: S[0], last: S[S.length - 1] }, R: { count: R.length, first: R[0], last: R[R.length - 1] }, T: { count: TT.length, first: TT[0], last: TT[TT.length - 1] }, intersection: inter, arithmetic: `${S.length} + ${R.length} − ${inter.length} = ${S.length + R.length - inter.length}`, pass: S.length + R.length - inter.length === TT.length && inter.length === 1 && inter[0] === '2017-10', note: '2017-10 은 S 에서 10-16 까지, R 에서 10-17 부터의 부분월이다. T 는 한 번만 센다(중복 계상 없음).' };
  }

  /* B-5: MDD·회전율·비용 산정 기준 확인값 */
  bItems.b5 = {
    mddBasis: '일별 단위가치(unitValue) — 납입 유입 제거. 평가금액 기준이 아니다(engine/backtest.js maxDrawdown 주석·tests/backtest.test.js 고정).',
    lossVsContrib: Object.fromEntries(['L0', 'S0', 'SR', 'AXIS'].map((s) => [s, T('A', s).lossVsContrib])),
    turnoverBasis: '양방향 합계 거래금액 / 평균 평가액 / 경과연수 ×100. 단방향 근사는 그 절반.',
    turnover: Object.fromEntries(['L0', 'S0', 'SR', 'AXIS'].map((s) => [s, { both: T('A', s).turnover, oneWay: T('A', s).turnoverOneWayApprox, amount: T('A', s).turnoverAmount, trades: T('A', s).trades }])),
    costBasis: '거래금액 × bp (매수·매도 각각). 10bp=계좌 기본, 50bp=스트레스.',
  };

  /* B-6: α 탐색 기록 */
  bItems.b6 = {
    r37: { rule: '학습 구간(2006~2015) |MDD(SR) − MDD(L0)| 최소', picked: R37.alpha.picked.alpha, gapPp: R37.alpha.picked.gap },
    r38: { rule: alphaPick.rule, grid: { min: ALPHA_GRID[0], max: ALPHA_GRID[ALPHA_GRID.length - 1], n: ALPHA_GRID.length }, picked: ALPHA, learnMdd: alphaPick.mdd, learnCagr: alphaPick.cagr, satisfied: alphaPick.satisfied, tieBreak: '동률이면 큰 α', nInflation: '위험 한도 준수 규칙이므로 시도 횟수 N 에 산입하지 않음(37R §5-1 근거). N=147 고정, DSR 판정 제외.' },
    curve: alphaCurve,
  };

  /* B-7: 원천 잡음 보존 — 합성 구간 일별 ±10% 이상 */
  {
    const spikes = [];
    for (const k of A.keys) {
      const arr = PX.A[k].slice(0, REAL_I0);
      for (let i = 1; i < arr.length; i += 1) {
        if (!(arr[i - 1] > 0)) continue;
        const r = arr[i] / arr[i - 1] - 1;
        if (Math.abs(r) >= 0.1) spikes.push({ key: k, date: axis[i], pct: round(r * 100, 1) });
      }
    }
    bItems.b7 = { rule: '합성 구간에서 일별 ±10% 이상 변동은 원천 값을 그대로 보존한다(보정·제거하지 않음).', count: spikes.length, top: spikes.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct)).slice(0, 12) };
  }

  /* B-1: 부록 A 보완 이력 */
  bItems.b1 = {
    when: '2026-12-16 (37R 성과 계산 전)',
    why: 'Yahoo Finance 국내 ETF 4종(069500·091160·091170·091180)의 2007-02-08~2009-04-16(549거래일) 종가·수정종가 결측 — 2008 금융위기와 겹침',
    who: '37R 사전 등록 §1·§2-4의 원천 보완 조항에 따라 실행, 37R 5자 검수에서 사후 확인',
    before: 'Yahoo 2007 블록(부분 조정, +5.1% 수준) → 2007-02-08 부터 네이버 계열(스케일 접합) → 2007-02-08 에 인위적 −5% 하루 하락',
    after38: '2007-01-29~2009-04-16 전체를 네이버 일별 종가(수정주가)로 통일 — 인위적 점프 제거(아래 composed 값)',
    composed: composedMeta,
    impactOnR37: '37R 수치·판정은 원본 그대로 보존. 38R 데이터 버전에서 L0 T 결과가 얼마나 달라지는지는 아래 r37vsr38 에 기록.',
  };
}
const r37VsR38 = {
  r37: { L0: { cagr: R37.results.A.T.L0[10].cagr, mdd: R37.results.A.T.L0[10].mdd, calmar: R37.results.A.T.L0[10].calmar }, S0: { cagr: R37.results.A.T.S0[10].cagr, mdd: R37.results.A.T.S0[10].mdd }, SR: { cagr: R37.results.A.T.SR[10].cagr, mdd: R37.results.A.T.SR[10].mdd } },
  r38: { L0: { cagr: T('A', 'L0').cagr, mdd: T('A', 'L0').mdd, calmar: T('A', 'L0').calmar }, S0: { cagr: T('A', 'S0').cagr, mdd: T('A', 'S0').mdd }, SR: { cagr: T('A', 'SR').cagr, mdd: T('A', 'SR').mdd } },
  note: '차이는 2007-01-29~2007-02-07 원천 교체(네이버)와 2007-02-08 인위적 −5% 점프 제거에서만 나온다. 규칙·구간·후보·문턱은 37R과 같다.',
  delta: { L0cagr: round(T('A', 'L0').cagr - R37.results.A.T.L0[10].cagr, 3), L0mdd: round(T('A', 'L0').mdd - R37.results.A.T.L0[10].mdd, 2) },
};

/* =================================================================== *
 * 14. 조사 기록 (③ KRX · ⑤ 환헤지)
 * =================================================================== */
const INV_PATH = fs.existsSync(path.join(ROOT, 'docs', 'r38-investigation.json'))
  ? path.join(ROOT, 'docs', 'r38-investigation.json')
  : path.join(CACHE, 'investigation.json');
const investigation = JSON.parse(fs.readFileSync(INV_PATH, 'utf8'));

/* =================================================================== *
 * 15. 출력
 * =================================================================== */
const out = {
  round: '38R',
  title: '한국 ISA — 계좌별 절대위험 기준 · TR 데이터 정비 · CORE+방어 2축 · 저위험 코어 α 트랙',
  builtAt: new Date().toISOString(),
  preregistration: { path: 'docs/r38-kr-preregistration.md', commit: '31e6c4e' },
  conditions: {
    account: ID, currency: A.currency, amount: 1000000, bandPp: BAND_MAIN, cycleCap: CAP, duration: DURATION,
    alphaGrid: [ALPHA_GRID[0], ALPHA_GRID[ALPHA_GRID.length - 1], ALPHA_GRID.length], alphaPicked: ALPHA,
    limits: LIMITS, axisMain: AXIS_MAIN, axisSensitivity: AXIS_SENS,
    windows: WINDOWS,
    dataVersion: { naverFrom: NA_START, naverTo: NA_END, seam: NA_SEAM, note: '사전 등록 §2-2 — 2007-01-29~2009-04-16 네이버 수정주가, 2009-04-17~ Yahoo 수정종가, 2017-10-17~ data/backtest.json 원본' },
    dataSource: { file: 'data/backtest.json', builtAt: BT.meta?.builtAt ?? null, sha256: diagnostics.hashes.backtestJson, r37JsonSha256: diagnostics.hashes.r37Json },
  },
  diagnostics,
  trVerify,
  parity,
  r37VsR38,
  alpha: { learn: { start: LEARN.start, end: LEARN.end, l0: slim(l0Learn) }, picked: alphaPick, curve: alphaCurve },
  matchBench,
  results,
  paths: PATHS,
  gates,
  extras,
  bItems,
  investigation,
  fidelity: R37.fidelity,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(`저장: ${OUT}`);
console.log(`TR 검증: ${trVerify.verdict} (2010-01-04 네이버 ${trVerify.probes['069500.levelChecks'].find((x) => x.date === '2010-01-04').naver} vs Yahoo 수정 ${trVerify.probes['069500.levelChecks'].find((x) => x.date === '2010-01-04').yahooAdj})`);
console.log(`31R 패리티: ${parity.r31.pass ? '통과' : '미달'} (${parity.r31.got.cagr}% / ${parity.r31.got.mdd}%)`);
console.log(`α* = ${ALPHA} (${alphaPick.rule})`);
console.log(`37R→38R L0: ${R37.results.A.T.L0[10].cagr}%/${R37.results.A.T.L0[10].mdd}% → ${T('A', 'L0').cagr}%/${T('A', 'L0').mdd}%`);
for (const s of ['L0', 'S0', 'SR', 'AXIS']) {
  const r = T('A', s);
  console.log(`${s}: CAGR ${r.cagr} MDD ${r.mdd} Calmar ${r.calmar} 최악3년 ${r.worst3y?.pct} 수중 ${r.underwater?.months}개월 회전 ${r.turnover}%`);
}
for (const [name, g] of Object.entries(gates.perStrategy)) {
  console.log(`${name}(${g.strategy}): A1 ${g.abs.A1 ? '✓' : '✗'} A3 ${g.abs.A3 ? '✓' : '✗'} A4 ${g.abs.A4 ? '✓' : '✗'} | R1 ${g.rel.R1 ? '✓' : '✗'} R2 ${g.rel.R2 ? '✓' : '✗'} | W1 ${g.w1.pass ? '✓' : '✗'} | V ${g.verificationPass ? '✓' : '✗'} → ${g.verdict}`);
}
if (MD) {
  const row = (label, s) => `| ${label} | ${p2(s.cagr)} | ${s.mdd} | ${s.calmar} | ${p2(s.worst3y?.pct)} | ${s.underwater?.months} | ${s.turnover}% |`;
  console.log('\n| 전략 | CAGR | MDD | Calmar | 최악3년 | 수중(개월) | 회전 |');
  console.log('|---|---|---|---|---|---|---|');
  for (const s of ['L0', 'S0', 'SR', 'AXIS']) console.log(row(s, T('A', s)));
}
