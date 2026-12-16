#!/usr/bin/env node
/**
 * tools/r39_fx_backtest.mjs — 39R 통화·환헤지 트랙: 동일 기초자산(S&P500) 환노출 vs 환헤지 vs 50/50
 *
 * `docs/r39-fx-preregistration.md`(선커밋 597afaa · 보완 d0b3d35)을 **그대로** 실행한다.
 *  - 후보 3개 고정: U0(100% 환노출) · H0(100% 환헤지) · M5(50/50)
 *  - 구간 3개 엄격 분리: R(실측 2022-11-25~2026-12-16, 주 판정) · S(합성 2006-01~2022-11-24, 확인)
 *    · R2(선물형 실측 2015-05-29~, 병기 진단)
 *  - 계좌: ISA 성격(DCA 100만원/월 · 10bp · ±5%p 밴드 · lotSize 1 · 세율 0 · 연한도 2,000만원)
 *  - 지표: CAGR·MDD(납입 제거 일별 단위가치)·Calmar·최악 3년·최장 수중·변동성·XIRR·회전율
 *  - 게이트 A1·A3·A4, 선택 규칙 Q1~Q5, 헤지 비용 시나리오 C0·C±50·C±100·C_inv
 *
 * 원칙
 *  - data/backtest.json · 36R/39R C1 원장 · 37R/38R 원본은 **읽지도 쓰지도 않는다**(이 트랙은 자기 원천만 쓴다).
 *  - 실전 엔진·앱·서비스워커 무수정. 수치를 맞추려고 규칙을 바꾸지 않는다.
 *  - 결과가 좋아 보이는 구간·비율을 사후에 고르지 않는다(사전 등록 §8).
 *
 * 실행
 *   node tools/r39_fx_backtest.mjs          # → data/r39-fx.json (+ 원천 스냅숏 data/r39-fx-baseline.json)
 *   node tools/r39_fx_backtest.mjs --md     # 요약 표 stdout
 *   node tools/r39_fx_backtest.mjs --check  # 원천·무결성 진단만 (파일 쓰지 않음)
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { simulate, riskStats } from '../engine/backtest.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, 'tools', '.cache', 'r39fx');
const CYCLE_CACHE = path.join(ROOT, 'tools', '.cache', 'cycle');
const OUT = path.join(ROOT, 'data', 'r39-fx.json');
const SNAP = path.join(ROOT, 'data', 'r39-fx-baseline.json');

const MD = process.argv.includes('--md');
const CHECK = process.argv.includes('--check');

/* =================================================================== *
 * 0. 사전 등록 고정값 (문서와 1:1 — 테스트가 대조한다)
 * =================================================================== */
export const PREREG = { doc: 'docs/r39-fx-preregistration.md', commit: '597afaa', amend: 'd0b3d35' };

export const WINDOWS = {
  R: { start: '2022-11-25', end: '2026-12-16', kind: 'real', role: 'primary', label: 'R 실제 상장 ETF(2022-11-25~2026-12-16)' },
  S: { start: '2006-01-02', end: '2022-11-24', kind: 'synthetic', role: 'confirm', label: 'S 합성 프록시(2006-01-03~2022-11-24)' },
  R2: { start: '2015-05-29', end: '2026-12-16', kind: 'real', role: 'diagnostic', label: 'R2 선물형 실측(2015-05-29~2026-12-16)' },
};

export const TICKERS = {
  UH_R: '360750.KS', H_R: '448290.KS',
  UH_R2: '143850.KS', H_R2: '219480.KS',
  SPX: '^SP500TR',
};

export const FEES = { UH: 0.000068, H: 0.0007 }; // 0.0068% · 0.07%
export const FEE_GAP_R2 = 0.0025; // R2 보수 차이 0.30% − 0.05% = 25bp (병기 진단용)

export const CANDIDATES = {
  U0: { UH: 100, H: 0 },
  H0: { UH: 0, H: 100 },
  M5: { UH: 50, H: 50 },
};

export const ACCOUNT_RULES = { dcaKrw: 1_000_000, costBps: 10, bandPp: 5, lotSize: 1, taxRate: 0, annualCap: 20_000_000 };
export const LIMITS = { A1: 40.0, A3: -20.0, A4: 60.0 };
export const COSTS = [10, 20, 50];
export const BASE_COST = 10;

/** 헤지 비용 시나리오 — `adjAnnual` 은 **캐리에 더하는 연율 조정**(음수 = 헤지가 더 비쌈). */
export const SCENARIOS = [
  { code: 'C0', adjAnnual: 0, invertOnly: false, note: '기준(정책금리 차) — Q2 판정용' },
  { code: 'C+50', adjAnnual: -0.005, invertOnly: false, note: '헤지 연 50bp 추가 비용 — Q5 판정용' },
  { code: 'C+100', adjAnnual: -0.01, invertOnly: false, note: '헤지 연 100bp 추가 비용 — 병기' },
  { code: 'C-50', adjAnnual: 0.005, invertOnly: false, note: '헤지 연 50bp 저렴 — 병기' },
  { code: 'C-100', adjAnnual: 0.01, invertOnly: false, note: '헤지 연 100bp 저렴 — 병기' },
  { code: 'C_inv', adjAnnual: -0.01, invertOnly: true, note: '한미 금리 역전월에만 연 100bp 추가 비용 — 병기' },
];

const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const p2 = (x) => (x == null ? '—' : `${x >= 0 ? '+' : ''}${round(x, 2)}`);
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/* =================================================================== *
 * 1. 원천 수집 (캐시 우선 — 재현성)
 * =================================================================== */
const UA = 'Mozilla/5.0';

export function yahooDaily(symbol, { cacheDir = CACHE, fetchIfMissing = true } = {}) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const file = path.join(cacheDir, `yahoo_${symbol.replace(/[^A-Za-z0-9._^-]/g, '_')}.json`);
  if (fs.existsSync(file)) {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (j.rows?.length) return j;
  }
  if (!fetchIfMissing) throw new Error(`캐시 없음: ${symbol}`);
  const url =
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}` +
    '?period1=1000000000&period2=1900000000&interval=1d&includeAdjustedClose=true';
  let last = null;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      const text = execFileSync('curl', ['-sS', '--http1.1', '-m', '90', '-A', UA, url], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      const json = JSON.parse(text);
      const res = json?.chart?.result?.[0];
      if (!res) throw new Error(`Yahoo: no result ${symbol}`);
      const adj = res.indicators?.adjclose?.[0]?.adjclose || [];
      const raw = res.indicators?.quote?.[0]?.close || [];
      const dates = res.timestamp.map((t) => new Date(t * 1000).toISOString().slice(0, 10));
      const rows = [];
      for (let i = 0; i < dates.length; i += 1) if (Number(adj[i]) > 0) rows.push({ d: dates[i], c: Number(adj[i]), raw: Number(raw[i]) > 0 ? Number(raw[i]) : null });
      last = { symbol, name: res.meta?.longName || res.meta?.shortName || symbol, currency: res.meta?.currency || null, fetchedAt: new Date().toISOString(), first: rows[0]?.d ?? null, last: rows.at(-1)?.d ?? null, rows };
      if (rows.length) break;
    } catch (e) {
      last = null;
      if (attempt === 5) throw e;
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1200 * (attempt + 1));
  }
  fs.writeFileSync(file, JSON.stringify(last));
  return last;
}

function fredDaily(seriesId) {
  const src = path.join(CYCLE_CACHE, `fred_${seriesId}.csv`);
  if (!fs.existsSync(src)) throw new Error(`FRED 캐시 없음: ${seriesId}`);
  const lines = fs.readFileSync(src, 'utf8').trim().split('\n');
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const [d, v] = lines[i].split(',');
    if (!d || v == null || v === '' || v === '.') continue;
    const num = Number(v);
    if (Number.isFinite(num)) rows.push({ d: d.trim(), v: num });
  }
  return { seriesId, source: `FRED ${seriesId} (tools/.cache/cycle/fred_${seriesId}.csv)`, rows };
}

function ecosBaseRate() {
  const p = path.join(CYCLE_CACHE, 'ecos_722Y001_0101000_199001_202612.json');
  if (!fs.existsSync(p)) throw new Error('ECOS 기준금리 캐시 없음');
  const j = JSON.parse(fs.readFileSync(p, 'utf8'));
  const rows = j.StatisticSearch.row
    .map((r) => ({ month: `${r.TIME.slice(0, 4)}-${r.TIME.slice(4, 6)}`, v: Number(r.DATA_VALUE) }))
    .filter((r) => Number.isFinite(r.v));
  rows.sort((a, b) => (a.month < b.month ? -1 : 1));
  return { seriesId: 'ECOS 722Y001/0101000', source: '한국은행 ECOS 기준금리(월)', rows };
}

/** 날짜 정렬 배열에서 그 날 이하 마지막 값(전진 채움). */
function fillForward(sorted, keyField = 'd', valField = 'v') {
  const map = new Map(sorted.map((r) => [r[keyField], r[valField]]));
  return { map, sorted };
}
function lookupFilled(mapSorted, date) {
  const keys = mapSorted.keysArr;
  let lo = 0;
  let hi = keys.length - 1;
  let ans = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (keys[mid] <= date) {
      ans = keys[mid];
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans == null ? null : mapSorted.map.get(ans);
}
function makeLookup(rows, keyField = 'd', valField = 'v') {
  const map = new Map(rows.map((r) => [r[keyField], r[valField]]));
  return { map, keysArr: [...map.keys()].sort() };
}

/* =================================================================== *
 * 2. 합성 프록시 (사전 등록 §3-2) — 순수 함수
 *    UH_t = SPX_t × FX_t × (1−fee_UH)^(n/252)
 *    H_t  = SPX_t × Π(1 + c_k) × (1−fee_H)^(n/252),  c_k = (r_KR − r_US)/100/252
 * =================================================================== */
export function buildSynthetic({ spx, fx, krMonthly, dff, scenario = SCENARIOS[0], start, end, normalizeLevel = 10000 }) {
  const fxL = makeLookup(fx.rows);
  const usL = makeLookup(dff.rows);
  const krL = makeLookup(krMonthly.rows.map((r) => ({ d: r.month, v: r.v })));
  const dates = spx.rows.map((r) => r.d).filter((d) => d >= start && d <= end);
  const spxMap = new Map(spx.rows.map((r) => [r.d, r.c]));
  const fxFee = (1 - FEES.UH) ** (1 / 252);
  const hFee = (1 - FEES.H) ** (1 / 252);
  const UH = [];
  const H = [];
  let lvlUH = null;
  let lvlH = null;
  let prevS = null;
  let prevF = null;
  let n = 0;
  const infl = [];
  for (const d of dates) {
    const s = spxMap.get(d);
    const f = lookupFilled(fxL, d);
    const us = lookupFilled(usL, d);
    const kr = lookupFilled(krL, d.slice(0, 7));
    if (!(s > 0) || !(f > 0) || us == null || kr == null) {
      UH.push(null);
      H.push(null);
      continue;
    }
    const inversion = us > kr;
    const adj = scenario.invertOnly ? (inversion ? scenario.adjAnnual : 0) : scenario.adjAnnual;
    const c = (kr - us) / 100 / 252 + adj / 252;
    if (lvlUH == null) {
      lvlUH = s * f;
      lvlH = s;
    } else {
      lvlUH *= (s * f) / (prevS * prevF);
      lvlH *= (s / prevS) * (1 + c);
    }
    prevS = s;
    prevF = f;
    n += 1;
    UH.push(lvlUH * fxFee ** n);
    H.push(lvlH * hFee ** n);
    if (inversion) infl.push(d);
  }
  /* 결측 제거(공통 유효 날짜만) */
  const keep = [];
  const u = [];
  const h = [];
  for (let i = 0; i < dates.length; i += 1) {
    if (UH[i] > 0 && H[i] > 0) {
      keep.push(dates[i]);
      u.push(UH[i]);
      h.push(H[i]);
    }
  }
  const s0u = u[0];
  const s0h = h[0];
  return {
    dates: keep,
    UH: u.map((v) => round((v / s0u) * normalizeLevel, 4)),
    H: h.map((v) => round((v / s0h) * normalizeLevel, 4)),
    inversionMonths: [...new Set(infl.map((d) => d.slice(0, 7)))],
    inversionDays: infl.length,
  };
}

/** R2 보수 차이 제거(병기): H 다리에 연 25bp를 더한다(수익률 근사). */
export function equalizeFee(dates, series, annualPct) {
  const out = [series[0]];
  for (let i = 1; i < series.length; i += 1) {
    const r = series[i] / series[i - 1];
    out.push(out[i - 1] * r * (1 + annualPct / 252));
  }
  return out;
}

/* =================================================================== *
 * 3. 계좌·시뮬레이션 (사전 등록 §4)
 * =================================================================== */
export function makeAccount(keys, costBps = BASE_COST) {
  const targets = Object.fromEntries(keys.map((k) => [k, 100 / keys.length]));
  return {
    id: 'isa-fx',
    keys,
    roles: Object.fromEntries(keys.map((k) => [k, 'CORE'])),
    targetsBySeason: Object.fromEntries(['winter', 'spring', 'summer', 'autumn'].map((s) => [s, { ...targets }])),
    costBps,
    taxRate: ACCOUNT_RULES.taxRate,
    lotSize: ACCOUNT_RULES.lotSize,
    annualCap: ACCOUNT_RULES.annualCap,
    currency: 'KRW',
    limits: { cycleCap: null },
  };
}

export function runCandidate({ name, dates, prices, start, end, costBps = BASE_COST, bandPp = ACCOUNT_RULES.bandPp }) {
  const targets = CANDIDATES[name];
  const keys = Object.keys(targets).filter((k) => targets[k] > 0);
  const acc = makeAccount(keys, costBps);
  const sim = simulate({
    dates,
    prices: Object.fromEntries(keys.map((k) => [k, prices[k]])),
    account: acc,
    seasons: {},
    config: {
      mode: 'dca',
      amount: ACCOUNT_RULES.dcaKrw,
      start,
      end,
      bandPp,
      pause: { enabled: false, triggerDrawdownPct: 15, durationMonths: 12 },
      fixedTargets: Object.fromEntries(keys.map((k) => [k, targets[k]])),
      withStarts: false,
      cycleCapPct: null,
    },
  });
  return sim;
}

/* =================================================================== *
 * 4. 지표 (사전 등록 §5)
 * =================================================================== */
export function rollingWorst(monthly, n) {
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

export function longestUnderwater(monthly) {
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

export function summarize(sim) {
  const m = sim.monthly || [];
  const days = m.length > 1 ? (new Date(`${m.at(-1).date}T00:00:00Z`) - new Date(`${m[0].date}T00:00:00Z`)) / 86400000 : 0;
  const cagrRaw = m.length > 1 && m[0].unitValue > 0 ? ((m.at(-1).unitValue / m[0].unitValue) ** (365.25 / Math.max(days, 1)) - 1) * 100 : null;
  const st = riskStats(m);
  const meanValue = m.length ? m.reduce((s, x) => s + (x.value || 0), 0) / m.length : 0;
  const mdd = sim.mdd?.pct ?? null;
  const calmar = cagrRaw != null && mdd ? round(round(cagrRaw, 2) / Math.abs(round(mdd, 1)), 3) : null;
  return {
    start: sim.start ?? null,
    end: sim.end ?? null,
    months: m.length,
    cagr: round(cagrRaw, 2),
    cagrRaw: round(cagrRaw, 4),
    mdd,
    mddPeak: sim.mdd?.peakDate ?? null,
    mddTrough: sim.mdd?.troughDate ?? null,
    recoveryMonths: sim.mdd?.recoveryMonths ?? null,
    calmar,
    calmarRaw: cagrRaw != null && mdd ? round(cagrRaw / Math.abs(mdd), 4) : null,
    volatility: st.volatility,
    sharpe: st.sharpe,
    xirr: sim.irr == null ? null : round(sim.irr, 2),
    value: sim.value,
    contributed: sim.contributed,
    worst3y: rollingWorst(m, 36),
    underwater: longestUnderwater(m),
    lossVsContrib: sim.lossVsContrib ? { pct: sim.lossVsContrib.pct, date: sim.lossVsContrib.date } : null,
    turnover: meanValue > 0 ? round((sim.turnover / Math.max(1, meanValue) / Math.max(0.5, sim.years)) * 100, 1) : null,
    trades: sim.trades,
  };
}

export function yearlyOf(sim) {
  const m = sim.monthly || [];
  const out = {};
  for (let i = 1; i < m.length; i += 1) {
    const y = m[i].date.slice(0, 4);
    const first = out[y]?.first ?? m[i - 1].unitValue;
    out[y] = { first, last: m[i].unitValue };
  }
  return Object.entries(out).map(([y, v]) => ({ year: Number(y), pct: round((v.last / v.first - 1) * 100, 2) }));
}

/* =================================================================== *
 * 5. 게이트 (사전 등록 §6-1)
 * =================================================================== */
export function gatesOf(row, windowKey) {
  const m = row?.months ?? 0;
  const a1 = row?.mdd == null ? { pass: false, measurable: false } : { pass: Math.abs(row.mdd) <= LIMITS.A1, measurable: true, value: row.mdd };
  const a3 = row?.worst3y?.pct == null ? { pass: false, measurable: false } : { pass: row.worst3y.pct >= LIMITS.A3, measurable: true, value: row.worst3y.pct };
  const a4measurable = windowKey !== 'R' && m >= 60;
  const a4 = a4measurable ? { pass: (row?.underwater?.months ?? 999) <= LIMITS.A4, measurable: true, value: row.underwater?.months ?? null } : { pass: null, measurable: false, value: row?.underwater?.months ?? null };
  return { A1: a1, A3: a3, A4: a4 };
}

/* =================================================================== *
 * 6. 선택 규칙 (사전 등록 §6-2·§6-3)
 * =================================================================== */
export function qConditions({ R, S, Sstress, cand }) {
  const q1 = R[cand].calmar != null && R.U0.calmar != null && R[cand].calmar >= R.U0.calmar;
  const q2 = S[cand].calmar != null && S.U0.calmar != null && S[cand].calmar >= S.U0.calmar;
  const gR = R[cand].gates;
  const gS = S[cand].gates;
  const q3 = gR.A1.pass === true && gR.A3.pass === true;
  const q4 = gS.A1.pass === true && gS.A3.pass === true && gS.A4.pass === true;
  const q5 = Sstress[cand].calmar != null && S.U0.calmar != null && Sstress[cand].calmar >= S.U0.calmar;
  return { q1, q2, q3, q4, q5, eligible: q1 && q2 && q3 && q4 && q5 };
}

export function decide({ R, S }) {
  const qH = R.q.H0;
  const qM = R.q.M5;
  const betterInBoth = (cand) => R.bestOf(['U0', cand]) === cand && S.bestOf(['U0', cand]) === cand;
  const bestOfBoth = R.bestAmongAll === 'U0' && S.bestAmongAll === 'U0';
  if (qH.eligible && qM.eligible) {
    const winR = R.bestOf(['H0', 'M5']);
    const winS = S.bestOf(['H0', 'M5']);
    if (winR !== winS) return { verdict: '보류(구간 의존)', pick: 'U0', reason: `두 후보 모두 자격을 갖췄으나 우열이 구간에서 갈린다(R: ${winR} 우세, S: ${winS} 우세)` };
    return { verdict: '전환 후보(채택)', pick: winR, reason: `H0·M5 모두 Q1~Q5 충족, ${winR}가 R·S 모두에서 우세` };
  }
  if (qH.eligible && !qM.eligible) return { verdict: '전환 후보(채택)', pick: 'H0', reason: 'H0만 Q1~Q5 충족' };
  if (!qH.eligible && qM.eligible) return { verdict: '전환 후보(채택)', pick: 'M5', reason: 'M5만 Q1~Q5 충족' };
  const u0Pass = R.U0.gates.A1.pass && R.U0.gates.A3.pass && S.U0.gates.A1.pass && S.U0.gates.A3.pass && S.U0.gates.A4.pass;
  const contradictions = (R.bestAmongAll === 'U0') !== (S.bestAmongAll === 'U0');
  return {
    verdict: contradictions ? '보류(구간 의존)' : '현행 유지',
    pick: 'U0',
    reason: contradictions
      ? `H0·M5 모두 Q1~Q5 미충족. 다만 Calmar 1위가 구간에서 갈린다(R: ${R.bestAmongAll}, S: ${S.bestAmongAll})`
      : `H0·M5 모두 Q1~Q5 미충족, U0가 R·S 모두 Calmar 1위${bestOfBoth ? '' : ' (아님)'}`,
    u0GateNote: u0Pass ? null : '현행 유지 — 단 U0도 위험 한도 미충족',
  };
}

/* =================================================================== *
 * 7. 본체 (직접 실행할 때만)
 * =================================================================== */
function main() {
  fs.mkdirSync(CACHE, { recursive: true });
  const src = {
    UH_R: yahooDaily(TICKERS.UH_R),
    H_R: yahooDaily(TICKERS.H_R),
    UH_R2: yahooDaily(TICKERS.UH_R2),
    H_R2: yahooDaily(TICKERS.H_R2),
    SPX: yahooDaily(TICKERS.SPX),
    fx: fredDaily('DEXKOUS'),
    dff: fredDaily('DFF'),
    kr: ecosBaseRate(),
  };

  /* ---- 공통 거래일 교집합 ---- */
  const commonDates = (a, b, start, end) => {
    const mb = new Map(b.rows.map((r) => [r.d, r.c]));
    return a.rows.map((r) => r.d).filter((d) => d >= start && d <= end && mb.has(d)).sort();
  };
  const pair = (sA, sB, start, end) => {
    const dates = commonDates(sA, sB, start, end);
    const ma = new Map(sA.rows.map((r) => [r.d, r.c]));
    const mb = new Map(sB.rows.map((r) => [r.d, r.c]));
    return { dates, prices: { UH: dates.map((d) => ma.get(d)), H: dates.map((d) => mb.get(d)) } };
  };

  const R = pair(src.UH_R, src.H_R, WINDOWS.R.start, WINDOWS.R.end);
  const R2 = pair(src.UH_R2, src.H_R2, WINDOWS.R2.start, WINDOWS.R2.end);

  /* ---- S 합성 (시나리오 6종) ---- */
  const synth = {};
  for (const sc of SCENARIOS) synth[sc.code] = buildSynthetic({ spx: src.SPX, fx: src.fx, krMonthly: src.kr, dff: src.dff, scenario: sc, start: WINDOWS.S.start, end: WINDOWS.S.end });

  /* ---- 시뮬레이션 ---- */
  const metrics = { R: {}, S: {}, R2: {}, R2fee: {} };
  const sims = {};
  for (const [wk, data] of [['R', R], ['R2', R2]]) {
    sims[wk] = {};
    for (const name of Object.keys(CANDIDATES)) {
      const sim = runCandidate({ name, dates: data.dates, prices: data.prices, start: WINDOWS[wk].start, end: WINDOWS[wk].end });
      sims[wk][name] = sim;
      const s = summarize(sim);
      s.yearly = yearlyOf(sim);
      metrics[wk][name] = s;
    }
  }
  /* R2 보수 차이 제거(병기) */
  {
    const prices = { UH: R2.prices.UH, H: equalizeFee(R2.dates, R2.prices.H, FEE_GAP_R2) };
    for (const name of Object.keys(CANDIDATES)) {
      const sim = runCandidate({ name, dates: R2.dates, prices, start: WINDOWS.R2.start, end: WINDOWS.R2.end });
      metrics.R2fee[name] = summarize(sim);
    }
  }
  /* R2 원천 잡음 공개(사전 등록 §3-1 '±25% 초과는 제거하지 않고 병기') —
     219480 의 2016-05-31 하루 +30%(다음 날 원값 복귀)는 원천 오류로 보이지만 **제거하지 않는다**.
     잡음의 영향을 숨기지 않기 위해 '잡음 중립화' 값만 진단으로 함께 적는다(판정 미사용). */
  const R2artifact = (() => {
    const out = [];
    for (const k of ['UH', 'H']) {
      for (let i = 1; i < R2.dates.length; i += 1) {
        const r = R2.prices[k][i] / R2.prices[k][i - 1] - 1;
        if (Math.abs(r) > 0.25) out.push({ key: k, date: R2.dates[i], pct: round(r * 100, 1), prev: R2.prices[k][i - 1], value: R2.prices[k][i], next: R2.prices[k][i + 1] ?? null });
      }
    }
    return out;
  })();
  metrics.R2clean = {};
  {
    const prices = { UH: [...R2.prices.UH], H: [...R2.prices.H] };
    for (const a of R2artifact) {
      /* 그 하루만 직전 값으로 중립화한다(시리즈 전체를 스케일하면 원천을 왜곡한다). */
      const i = R2.dates.indexOf(a.date);
      prices[a.key][i] = a.prev;
    }
    for (const name of Object.keys(CANDIDATES)) {
      const sim = runCandidate({ name, dates: R2.dates, prices, start: WINDOWS.R2.start, end: WINDOWS.R2.end });
      metrics.R2clean[name] = summarize(sim);
    }
    /* 잡음 중립화 + 보수 차이 제거 — R2의 가장 깨끗한 비교(진단 전용) */
    metrics.R2cleanFee = {};
    const pricesEq = { UH: prices.UH, H: equalizeFee(R2.dates, prices.H, FEE_GAP_R2) };
    for (const name of Object.keys(CANDIDATES)) {
      const sim = runCandidate({ name, dates: R2.dates, prices: pricesEq, start: WINDOWS.R2.start, end: WINDOWS.R2.end });
      metrics.R2cleanFee[name] = summarize(sim);
    }
  }
  /* S: 시나리오별 */
  const sSims = {};
  for (const sc of SCENARIOS) {
    sSims[sc.code] = {};
    const d = synth[sc.code];
    for (const name of Object.keys(CANDIDATES)) {
      const sim = runCandidate({ name, dates: d.dates, prices: { UH: d.UH, H: d.H }, start: WINDOWS.S.start, end: WINDOWS.S.end });
      sSims[sc.code][name] = sim;
      const s = summarize(sim);
      if (sc.code === 'C0') s.yearly = yearlyOf(sim);
      metrics.S[name] = metrics.S[name] || {};
      metrics.S[name][sc.code] = s;
    }
  }
  /* 거래비용 민감도(10·20·50bp) — 판정은 10bp만 */
  const costSens = {};
  for (const c of COSTS) {
    costSens[c] = {};
    for (const name of Object.keys(CANDIDATES)) {
      const rRow = summarize(runCandidate({ name, dates: R.dates, prices: R.prices, start: WINDOWS.R.start, end: WINDOWS.R.end, costBps: c }));
      const sRow = summarize(runCandidate({ name, dates: synth.C0.dates, prices: { UH: synth.C0.UH, H: synth.C0.H }, start: WINDOWS.S.start, end: WINDOWS.S.end, costBps: c }));
      costSens[c][name] = { R: { cagr: rRow.cagr, mdd: rRow.mdd, calmar: rRow.calmar }, S: { cagr: sRow.cagr, mdd: sRow.mdd, calmar: sRow.calmar } };
    }
  }

  /* ---- 게이트·판정 ---- */
  const attach = (rows, wk) => {
    const out = {};
    for (const [name, row] of Object.entries(rows)) out[name] = { ...row, gates: gatesOf(row, wk) };
    return out;
  };
  const Rg = attach(metrics.R, 'R');
  const Sg = attach(metrics.S.U0 ? { U0: metrics.S.U0.C0, H0: metrics.S.H0.C0, M5: metrics.S.M5.C0 } : {}, 'S');
  const Sst = { U0: metrics.S.U0.C+50, H0: metrics.S.H0['C+50'], M5: metrics.S.M5['C+50'] };
  const bestOfAll = (rows) => Object.entries(rows).sort((a, b) => (b[1].calmar ?? -9) - (a[1].calmar ?? -9))[0][0];
  const bestOf = (rows, list) => list.sort((a, b) => (rows[b].calmar ?? -9) - (rows[a].calmar ?? -9))[0];
  const qH = qConditions({ R: Rg, S: Sg, Sstress: Sst, cand: 'H0' });
  const qM = qConditions({ R: Rg, S: Sg, Sstress: Sst, cand: 'M5' });
  const Rview = { ...Rg, q: { H0: qH, M5: qM }, bestAmongAll: bestOfAll(Rg), bestOf: (l) => bestOf(Rg, [...l]) };
  const Sview = { ...Sg, q: { H0: qH, M5: qM }, bestAmongAll: bestOfAll(Sg), bestOf: (l) => bestOf(Sg, [...l]) };
  const decision = decide({ R: Rview, S: Sview });

  /* ---- 모형 검증(진단, §7-4) ---- */
  const modelCheck = (() => {
    const d = R.dates;
    const mU = new Map();
    const mH = new Map();
    for (let i = 0; i < d.length; i += 1) {
      mU.set(d[i].slice(0, 7), R.prices.UH[i]);
      mH.set(d[i].slice(0, 7), R.prices.H[i]);
    }
    const months = [...mU.keys()].sort();
    const gaps = [];
    for (let i = 1; i < months.length; i += 1) {
      const a = months[i - 1];
      const b = months[i];
      gaps.push(Math.log(mH.get(b) / mH.get(a)) - Math.log(mU.get(b) / mU.get(a)));
    }
    const fxL = makeLookup(src.fx.rows);
    const usL = makeLookup(src.dff.rows);
    const krL = makeLookup(src.kr.rows.map((r) => ({ d: r.month, v: r.v })));
    let carrySum = 0;
    let cnt = 0;
    for (let i = 1; i < months.length; i += 1) {
      const b = months[i];
      const us = lookupFilled(usL, `${b}-15`);
      const kr = lookupFilled(krL, b);
      if (us == null || kr == null) continue;
      carrySum += (kr - us) / 100;
      cnt += 1;
    }
    const meanGap = gaps.reduce((s, g) => s + g, 0) / gaps.length;
    return {
      rule: 'R 구간 월별 (H/UH) 로그격차 평균×12 vs (모형 캐리 − 보수차) 평균×12 — 진단 전용, 사후 보정 금지',
      months: gaps.length,
      measuredGapPctPerYear: round(meanGap * 12 * 100, 2),
      modeledCarryPctPerYear: cnt ? round((carrySum / cnt) * 100, 2) : null,
      feeGapPctPerYear: round((FEES.H - FEES.UH) * 100, 3),
      residualPctPerYear: cnt ? round(meanGap * 12 * 100 - ((carrySum / cnt) * 100 - (FEES.H - FEES.UH) * 100), 2) : null,
      note: 'residual 이 음수면 실측 헤지가 모형보다 **더 비쌌다**는 뜻(스왑 베이시스·환전 스프레드 등). R2·S 판정에는 쓰지 않는다.',
    };
  })();

  /* ---- 모형 검증 참고: R2(선물형 장기)에 같은 방식을 적용(진단 전용) ---- */
  const modelCheckR2 = (() => {
    const d = R2.dates;
    /* 원천 오류 하루를 중립화한 계열로 격차를 잰다(월말에 걸친 오류라 월 격차가 두 달에 걸쳐 왜곡된다). */
    const hAdj = [...R2.prices.H];
    for (const a of R2artifact) hAdj[d.indexOf(a.date)] = a.prev;
    const mU = new Map();
    const mH = new Map();
    for (let i = 0; i < d.length; i += 1) {
      mU.set(d[i].slice(0, 7), R2.prices.UH[i]);
      mH.set(d[i].slice(0, 7), hAdj[i]);
    }
    const months = [...mU.keys()].sort();
    const gaps = [];
    for (let i = 1; i < months.length; i += 1) gaps.push(Math.log(mH.get(months[i]) / mH.get(months[i - 1])) - Math.log(mU.get(months[i]) / mU.get(months[i - 1])));
    const usL = makeLookup(src.dff.rows);
    const krL = makeLookup(src.kr.rows.map((r) => ({ d: r.month, v: r.v })));
    let carrySum = 0;
    let cnt = 0;
    for (let i = 1; i < months.length; i += 1) {
      const us = lookupFilled(usL, `${months[i]}-15`);
      const kr = lookupFilled(krL, months[i]);
      if (us == null || kr == null) continue;
      carrySum += (kr - us) / 100;
      cnt += 1;
    }
    const meanGap = gaps.reduce((s, x) => s + x, 0) / gaps.length;
    const gapsClean = gaps.filter((x) => Number.isFinite(x));
    const meanClean = gapsClean.reduce((s, x) => s + x, 0) / gapsClean.length;
    return {
      rule: 'R2 구간에 사전 등록 §7-4의 방식을 참고 적용(진단 전용, 판정·보정 금지)',
      months: gaps.length,
      measuredGapPctPerYear: round(meanGap * 12 * 100, 2),
      measuredGapArtifactNeutralizedPctPerYear: round(meanClean * 12 * 100, 2),
      residualArtifactNeutralizedPctPerYear: cnt ? round(meanClean * 12 * 100 - ((carrySum / cnt) * 100 + FEE_GAP_R2 * 100), 2) : null,
      modeledCarryPctPerYear: cnt ? round((carrySum / cnt) * 100, 2) : null,
      feeGapPctPerYear: round(FEE_GAP_R2 * 100, 3),
      residualPctPerYear: cnt ? round(meanGap * 12 * 100 - ((carrySum / cnt) * 100 + FEE_GAP_R2 * 100), 2) : null,
      note: 'H(219480) − UH(143850) 실측 격차에는 보수차(＋25bp, H에 유리)와 2016-05-31 원천 오류가 섞여 있다. 잡음 중립화·보수 정렬 값은 results.R2.artifactNeutralizedFeeEqualized 에 있다.',
    };
  })();

  /* ---- 금리차 국면 요약 ---- */
  const rateRegime = (() => {
    const usL = makeLookup(src.dff.rows);
    const krL = makeLookup(src.kr.rows.map((r) => ({ d: r.month, v: r.v })));
    const months = src.kr.rows.filter((r) => r.month >= '2006-01' && r.month <= '2026-12').map((r) => r.month);
    const rows = months.map((m) => {
      const us = lookupFilled(usL, `${m}-28`);
      const kr = krL.map.get(m) ?? null;
      return { month: m, kr, us, diffPp: kr != null && us != null ? round(kr - us, 2) : null };
    }).filter((r) => r.diffPp != null);
    const inS = rows.filter((r) => r.month <= '2022-11');
    const inR = rows.filter((r) => r.month >= '2022-11');
    const inv = (list) => list.filter((r) => r.diffPp < 0);
    return {
      definition: '금리차 = 한국 기준금리 − 미국 DFF(월말). 음수 = 미국이 더 높은 역전(헤지 비용) 구간.',
      S: { months: inS.length, inversionMonths: inv(inS).length, avgDiffPp: round(inS.reduce((s, r) => s + r.diffPp, 0) / inS.length, 2) },
      R: { months: inR.length, inversionMonths: inv(inR).length, avgDiffPp: round(inR.reduce((s, r) => s + r.diffPp, 0) / inR.length, 2) },
      byYear: Object.entries(rows.reduce((acc, r) => {
        const y = r.month.slice(0, 4);
        acc[y] = acc[y] || [];
        acc[y].push(r.diffPp);
        return acc;
      }, {})).map(([y, v]) => ({ year: Number(y), avgDiffPp: round(v.reduce((s, x) => s + x, 0) / v.length, 2) })),
    };
  })();

  /* ---- 무결성·진단 ---- */
  const integrity = (wk, data) => {
    const jumps = [];
    for (const k of ['UH', 'H']) {
      for (let i = 1; i < data.dates.length; i += 1) {
        const r = data.prices[k][i] / data.prices[k][i - 1] - 1;
        if (Math.abs(r) > 0.25) jumps.push({ key: k, date: data.dates[i], pct: round(r * 100, 1) });
      }
    }
    let maxGap = 0;
    let gapAt = null;
    for (let i = 1; i < data.dates.length; i += 1) {
      const g = (new Date(`${data.dates[i]}T00:00:00Z`) - new Date(`${data.dates[i - 1]}T00:00:00Z`)) / 86400000;
      if (g > maxGap) {
        maxGap = g;
        gapAt = data.dates[i];
      }
    }
    return { window: wk, days: data.dates.length, first: data.dates[0], last: data.dates.at(-1), maxGapDays: maxGap, maxGapAt: gapAt, jumpsOver25Pct: jumps, nulls: data.prices.UH.filter((v) => !(v > 0)).length + data.prices.H.filter((v) => !(v > 0)).length };
  };
  const integrityRows = [integrity('R', R), integrity('R2', R2), integrity('S', { dates: synth.C0.dates, prices: { UH: synth.C0.UH, H: synth.C0.H } })];

  /* ---- 원천 스냅숏 ---- */
  const snapSeries = (label, obj) => {
    const dates = obj.rows.map((r) => r.d ?? r.month);
    const values = obj.rows.map((r) => r.v ?? r.c);
    const body = JSON.stringify({ dates, values });
    return { label, source: obj.source ?? obj.symbol ?? null, name: obj.name ?? null, currency: obj.currency ?? null, first: dates[0], last: dates.at(-1), n: dates.length, sha256: sha256(body), dates, values: values.map((v) => round(v, 6)) };
  };
  const snapshot = {
    kind: 'r39-fx-baseline',
    builtAt: new Date().toISOString(),
    preregistration: PREREG,
    note: '39R 통화·환헤지 트랙 원천 스냅숏. ETF 4종(Yahoo 수정종가) · ^SP500TR · DEXKOUS · DFF · 한국 기준금리(ECOS). data/backtest.json·36R·39R C1 원장과 무관한 이 트랙 전용 원천.',
    series: {
      '360750.KS': snapSeries('UH_R', src.UH_R),
      '448290.KS': snapSeries('H_R', src.H_R),
      '143850.KS': snapSeries('UH_R2', src.UH_R2),
      '219480.KS': snapSeries('H_R2', src.H_R2),
      '^SP500TR': snapSeries('SPX', src.SPX),
      DEXKOUS: snapSeries('fx', src.fx),
      DFF: snapSeries('dff', src.dff),
      'ECOS:722Y001/0101000': snapSeries('krBudgetRate', src.kr),
    },
  };

  const out = {
    round: '39R',
    track: 'fx',
    title: 'ISA 통화·환헤지 — 동일 기초자산(S&P500) 환노출(U0) vs 환헤지(H0) vs 50/50(M5)',
    builtAt: new Date().toISOString(),
    preregistration: PREREG,
    conditions: {
      windows: WINDOWS,
      tickers: TICKERS,
      fees: FEES,
      feeGapR2: FEE_GAP_R2,
      candidates: CANDIDATES,
      account: ACCOUNT_RULES,
      limits: LIMITS,
      baseCostBps: BASE_COST,
      scenarios: SCENARIOS,
      syntheticFormula: 'UH_t = SPX_t × FX_t × (1−fee_UH)^(n/252) ; H_t = SPX_t × Π(1+c_k) × (1−fee_H)^(n/252), c_k=(r_KR−r_US)/100/252',
      normalization: 'S 계열은 첫 거래일 값을 다리별 10,000원으로 정규화(수익률 불변, 1주 체결 재현)',
    },
    results: {
      R: { metrics: Rg, series: { dates: R.dates, UH: R.prices.UH, H: R.prices.H } },
      S: { metrics: metrics.S, series: { dates: synth.C0.dates, UH: synth.C0.UH, H: synth.C0.H }, inversionMonths: synth.C0.inversionMonths.length },
      R2: { metrics: metrics.R2, feeEqualized: metrics.R2fee, artifactNeutralized: metrics.R2clean, artifactNeutralizedFeeEqualized: metrics.R2cleanFee, artifact: R2artifact, series: { dates: R2.dates, UH: R2.prices.UH, H: R2.prices.H } },
    },
    costSensitivity: costSens,
    modelCheck,
    modelCheckR2,
    rateRegime,
    integrity: integrityRows,
    judgment: {
      q: { H0: qH, M5: qM },
      bestCalmar: { R: bestOfAll(Rg), S: bestOfAll(Sg) },
      decision,
      u0Gates: { R: Rg.U0.gates, S: Sg.U0.gates },
      basis: '사전 등록 §6 — Q1~Q5 전부 충족해야 자격. Calmar는 표시 3자리 비교, 동률은 미충족 처리.',
    },
  };

  if (CHECK) {
    console.log(JSON.stringify({ integrity: integrityRows, rateRegime, modelCheck }, null, 1));
    return;
  }
  fs.writeFileSync(SNAP, JSON.stringify(snapshot));
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  console.log(`저장: ${OUT}`);
  console.log(`스냅숏: ${SNAP}`);
  for (const wk of ['R', 'S', 'R2']) {
    const rows = wk === 'R' ? Rg : wk === 'S' ? Sg : attach(metrics.R2, 'R2');
    console.log(`\n[${wk}] ${WINDOWS[wk].label}`);
    for (const name of Object.keys(CANDIDATES)) {
      const r = rows[name];
      console.log(`  ${name}: CAGR ${p2(r.cagr)}% MDD ${r.mdd}% Calmar ${r.calmar} 최악3년 ${p2(r.worst3y?.pct)}% 수중 ${r.underwater?.months}개월 변동성 ${r.volatility}% | A1 ${r.gates.A1.pass ? '✓' : r.gates.A1.measurable ? '✗' : '—'} A3 ${r.gates.A3.pass ? '✓' : r.gates.A3.measurable ? '✗' : '—'} A4 ${r.gates.A4.measurable ? (r.gates.A4.pass ? '✓' : '✗') : '미검증'}`);
    }
  }
  console.log(`\nQ(H0) ${JSON.stringify(qH)}`);
  console.log(`Q(M5) ${JSON.stringify(qM)}`);
  console.log(`판정: ${decision.verdict} → ${decision.pick} (${decision.reason})`);
  console.log(`모형 검증: 실측 ${modelCheck.measuredGapPctPerYear}%/년 vs 모형 ${modelCheck.modeledCarryPctPerYear}%/년, 잔차 ${modelCheck.residualPctPerYear}%p/년`);
  if (MD) {
    const line = (label, r) => `| ${label} | ${p2(r.cagr)} | ${r.mdd} | ${r.calmar} | ${p2(r.worst3y?.pct)} | ${r.underwater?.months} | ${r.volatility} |`;
    for (const wk of ['R', 'S', 'R2']) {
      const rows = wk === 'R' ? Rg : wk === 'S' ? Sg : attach(metrics.R2, 'R2');
      console.log(`\n| ${wk} | CAGR % | MDD % | Calmar | 최악3년 % | 수중(개월) | 변동성 % |`);
      console.log('|---|---|---|---|---|---|---|');
      for (const name of ['U0', 'H0', 'M5']) console.log(line(name, rows[name]));
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) main();
