#!/usr/bin/env node
/**
 * tools/build_backtest.mjs — 실제 과거 데이터를 받아 data/backtest.json 을 만든다.
 *
 * 원칙
 *  - 가짜·하드코딩 수치 금지. Yahoo Finance 차트 API(수정종가)와 FRED 공개 CSV만 쓴다.
 *  - ETF 상장 이전 구간은 소급하지 않는다. 대신 '같은 역할의 실제 상장 상품'으로 잇고
 *    어디서 무엇으로 이었는지 meta.splices 에 남긴다.
 *  - 국면 신호는 최소 1개월 시차: M월 판정에는 M-1월까지의 지표만 쓴다.
 *  - 원자료는 tools/.cache/backtest/ 에 캐시한다(네트워크가 막히면 캐시로 재생성).
 *
 * 사용
 *   node tools/build_backtest.mjs            # 캐시가 없으면 받아서 빌드
 *   node tools/build_backtest.mjs --refresh  # 원자료 새로 받기
 *
 * 수집 안전장치(A·B)는 tools/lib/backtest-guard.mjs 에 있고 테스트로 고정했다.
 *   A) 장 마감 전에 받은 당일 미완성 봉은 버리고 직전 확정 종가까지만 쓴다.
 *   B) 임시 파일에 먼저 쓰고 구조 검증을 통과할 때만 data/backtest.json 을 교체한다.
 *      실패하면 기존 파일과 meta.builtAt 을 그대로 두고 종료코드 1로 끝난다(워크플로가 커밋하지 않는다).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  confirmedRows,
  marketOfSymbol,
  localMarketClock,
  validateBacktest,
  regressionErrors,
  writeBacktestAtomic,
} from './lib/backtest-guard.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, 'tools', '.cache', 'backtest');
const OUT = path.join(ROOT, 'data', 'backtest.json');
const REFRESH = process.argv.includes('--refresh');
const UA = 'Mozilla/5.0';
/** 이번 실행의 기준 시각 — 한 번만 찍어 모든 종목의 확정 판정에 같이 쓴다. */
const NOW = new Date();
/** A) 버린 미완성 봉 기록(meta.freshness 에 남긴다). */
const droppedBars = [];

fs.mkdirSync(CACHE, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getText(url, tries = 4, { withUA = true } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i += 1) {
    try {
      // Node fetch 는 Yahoo 에서 429 를 자주 받는다. curl 로 받아 파일로 저장한다.
      // FRED 는 브라우저 UA 를 주면 응답하지 않아 UA 없이 호출한다.
      const tmp = path.join(CACHE, `.tmp_${process.pid}_${i}`);
      const args = ['-sS', '--http1.1', '-m', '90'];
      if (withUA) args.push('-A', UA);
      args.push('-o', tmp, '-w', '%{http_code}', url);
      const code = execFileSync('curl', args, { encoding: 'utf8' });
      if (String(code).trim() !== '200') throw new Error(`HTTP ${code}`);
      const text = fs.readFileSync(tmp, 'utf8');
      fs.unlinkSync(tmp);
      return text;
    } catch (e) {
      lastErr = e;
      await sleep(1200 * (i + 1));
    }
  }
  throw lastErr;
}

async function yahoo(symbol) {
  const file = path.join(CACHE, `yahoo_${symbol.replace(/[^A-Za-z0-9._^-]/g, '_')}.json`);
  const market = marketOfSymbol(symbol);
  let raw;
  if (!REFRESH && fs.existsSync(file)) {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } else {
    const url =
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}` +
      `?period1=0&period2=${Math.floor(Date.now() / 1000) + 86400}&interval=1d&includeAdjustedClose=true&events=div%2Csplits`;
    const text = await getText(url);
    const json = JSON.parse(text);
    const res = json?.chart?.result?.[0];
    if (!res) throw new Error(`Yahoo: no result for ${symbol}`);
    const adj = res.indicators?.adjclose?.[0]?.adjclose || res.indicators?.quote?.[0]?.close || [];
    const dates = res.timestamp.map((t) => new Date(t * 1000).toISOString().slice(0, 10));
    const rows = [];
    for (let i = 0; i < dates.length; i += 1) if (Number(adj[i]) > 0) rows.push({ d: dates[i], c: Number(adj[i]) });
    raw = {
      symbol,
      name: res.meta?.longName || res.meta?.shortName || symbol,
      currency: res.meta?.currency || null,
      fetchedAt: new Date().toISOString(),
      first: rows[0]?.d || null,
      last: rows[rows.length - 1]?.d || null,
      rows,
    };
    // 원자료 캐시에는 받은 그대로(미완성 봉 포함)를 남긴다 — 필터는 매 빌드에서 다시 건다.
    fs.writeFileSync(file, JSON.stringify(raw));
    await sleep(250);
  }

  // A) 장 마감 전 당일 봉은 확정 종가가 아니다 → 버린다.
  const { rows, dropped } = confirmedRows(raw.rows, { market, now: NOW });
  for (const d of dropped) droppedBars.push({ symbol, market, date: d.date, reason: d.reason });
  if (!rows.length) throw new Error(`Yahoo: 확정된 봉이 없다 ${symbol}`);
  const out = {
    symbol,
    name: raw.name || symbol,
    currency: raw.currency || null,
    market,
    fetchedAt: raw.fetchedAt || null,
    first: rows[0].d,
    last: rows[rows.length - 1].d,
    rows,
  };
  console.log(
    `  yahoo ${symbol} [${market}]: ${rows.length} rows (${out.first} ~ ${out.last})` +
      (dropped.length ? ` · 미확정 봉 ${dropped.length}개 버림(${dropped.map((d) => d.date).join(', ')})` : ''),
  );
  return out;
}

async function fred(seriesId) {
  const file = path.join(CACHE, `fred_${seriesId}.csv`);
  if (!REFRESH && fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  const text = await getText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${seriesId}`, 4, { withUA: false });
  if (!text.startsWith('observation_date')) throw new Error(`FRED: unexpected payload for ${seriesId}`);
  fs.writeFileSync(file, text);
  console.log(`  fred ${seriesId}: ${text.split('\n').length - 2} rows`);
  await sleep(250);
  return text;
}

function parseFred(csv) {
  const lines = csv.trim().split('\n');
  const out = [];
  for (let i = 1; i < lines.length; i += 1) {
    const [d, v] = lines[i].split(',');
    if (!d || v == null || v === '' || v === '.') continue;
    const num = Number(v);
    if (!Number.isFinite(num)) continue;
    out.push({ d: d.trim(), v: num });
  }
  return out;
}

const monthKey = (d) => String(d).slice(0, 7);
const addMonths = (mk, n) => {
  const [y, m] = mk.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** 월별 마지막 관측값. */
function monthlyLast(rows) {
  const map = new Map();
  for (const r of rows) map.set(monthKey(r.d), r.v);
  return map;
}

/** 일별 시계열을 기준 날짜 배열에 맞춰 정렬(직전값 유지). */
function align(dates, rows, { scale } = {}) {
  const map = new Map(rows.map((r) => [r.d, r.c]));
  const out = [];
  let last = null;
  for (const d of dates) {
    if (map.has(d)) last = map.get(d);
    out.push(round(last != null ? last * (scale || 1) : null, 2));
  }
  // 시작 전 결측은 첫 값으로 채운다(이미 상장일 이후만 자르므로 발생하면 안 됨).
  const firstIdx = out.findIndex((v) => v != null);
  if (firstIdx > 0) for (let i = 0; i < firstIdx; i += 1) out[i] = out[firstIdx];
  return out;
}

const round = (x, d = 2) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);

/** 두 실제 상품을 잇는다: 전환일 이전 A, 이후 B. 가격 수준은 전환일에 맞춘다. */
function splice(dates, aRows, bRows, switchDate, scaleA = 1, scaleB = 1) {
  const base = align(dates, aRows, { scale: scaleA });
  const next = align(dates, bRows, { scale: scaleB });
  const switchIdx = dates.findIndex((d) => d >= switchDate);
  if (switchIdx <= 0) return next.every((v) => v != null) ? next : base;
  const aAt = base[switchIdx - 1];
  const bAt = next[switchIdx];
  const out = base.slice();
  if (aAt > 0 && bAt > 0) {
    const factor = aAt / bAt;
    for (let i = switchIdx; i < dates.length; i += 1) out[i] = round(next[i] * factor, 2);
  } else {
    for (let i = switchIdx; i < dates.length; i += 1) out[i] = next[i];
  }
  return out;
}

async function main() {
  const accountsFixture = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures', 'accounts.json'), 'utf8'));
  const acct = (id) => accountsFixture.accounts.find((a) => a.id === id);

  console.log('1) 시장 데이터');
  const US_SYMBOLS = ['SPY', 'VOO', 'XLK', 'XLY', 'XLI', 'XLF', 'XLV', 'XLP', 'XLU', 'SGOV', 'SHY', 'IEF', 'TLT', 'GLD'];
  const KR_SYMBOLS = [
    '069500.KS',
    '091160.KS',
    '266390.KS',
    '091180.KS',
    '091170.KS',
    '102970.KS',
    '117680.KS',
    '266420.KS',
    '266410.KS',
    '279530.KS',
    '423160.KS',
    '153130.KS',
    '114260.KS',
    '^KS11',
  ];
  const market = {};
  for (const s of [...US_SYMBOLS, ...KR_SYMBOLS, 'KRW=X']) market[s] = await yahoo(s);

  console.log('2) 거시지표 (FRED)');
  const fredIds = ['INDPRO', 'UNRATE', 'BAMLH0A0HYM2', 'T10Y2Y', 'FEDFUNDS', 'NFCI'];
  const macroRaw = {};
  for (const id of fredIds) macroRaw[id] = parseFred(await fred(id));

  /* ---------------- 국면 신호: M월은 M-1월까지의 값만 ---------------- */
  const indpro = monthlyLast(macroRaw.INDPRO);
  const unrate = monthlyLast(macroRaw.UNRATE);
  const oas = monthlyLast(macroRaw.BAMLH0A0HYM2);

  /*
   * 하이일드 OAS 결측 보완 (2026-12 수정)
   *  - FRED 의 BAMLH0A0HYM2 공개 CSV 가 2023-12 이후만 제공되어 2004~2023년 oas 가 통째로 null 이었다.
   *  - 1971년부터 개정 없이 이어지는 시카고연은 NFCI(전미금융여건지수)와 겹치는 달로 회귀해
   *    'OAS 추정치'를 만들어 결측만 메운다. 실제 OAS 가 있는 달은 절대 덮어쓰지 않는다.
   *  - 추정치는 meta.proxy 에 계수·R²·겹친 개월 수를 남기고, trace 행마다 oasSource 로 구분한다.
   */
  const monthlyAvg = (rows) => {
    const agg = new Map();
    for (const r of rows) {
      const mk = monthKey(r.d);
      if (!agg.has(mk)) agg.set(mk, []);
      agg.get(mk).push(r.v);
    }
    return new Map([...agg].map(([mk, xs]) => [mk, xs.reduce((a, b) => a + b, 0) / xs.length]));
  };
  const nfciMonthly = monthlyAvg(macroRaw.NFCI || []);
  const overlap = [...oas.keys()].filter((mk) => nfciMonthly.has(mk)).sort();

  /*
   * 16라운드 D4′ — 계수는 고정한다.
   *   OAS = 4.887 + 3.859 × NFCI  (R² 0.469, 2023-12~2026-12 겹진 37개월로 2026-12-14에 한 번 추정)
   *   매 빌드 재추정하면 과거 겨울 판정이 빌드마다 미세하게 달라져 비교가 안 되므로 확정값을 쓴다.
   *   참고로 '지금 겹진 창'의 재추정치는 meta.oasProxy.refit 에 남기되 적용하지 않는다.
   */
  const OAS_PROXY_FIXED = { intercept: 4.887, slope: 3.859, r2: 0.469, months: 37, from: '2023-12', to: '2026-12', fixedAt: '2026-12-14' };
  let refit = null;
  if (overlap.length >= 12) {
    const xs = overlap.map((mk) => nfciMonthly.get(mk));
    const ys = overlap.map((mk) => oas.get(mk));
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    const sxx = xs.reduce((a, b) => a + (b - mx) ** 2, 0);
    const sxy = xs.reduce((a, b, i) => a + (b - mx) * (ys[i] - my), 0);
    const slope = sxx > 0 ? sxy / sxx : 0;
    const intercept = my - slope * mx;
    const pred = xs.map((x) => intercept + slope * x);
    const ssRes = ys.reduce((a, y, i) => a + (y - pred[i]) ** 2, 0);
    const ssTot = ys.reduce((a, y) => a + (y - my) ** 2, 0);
    refit = {
      intercept: round(intercept, 3),
      slope: round(slope, 3),
      r2: ssTot > 0 ? round(1 - ssRes / ssTot, 3) : null,
      months: overlap.length,
      from: overlap[0],
      to: overlap[overlap.length - 1],
      applied: false,
      note: '이번 빌드에서 겹진 창으로 다시 추정한 값 — 적용하지 않음(계수 고정)',
    };
  }
  const oasProxy = OAS_PROXY_FIXED;
  const OAS_PROXY_MIN = 1.5;
  const OAS_PROXY_MAX = 25;
  const oasAt = (mk) => {
    if (oas.has(mk)) return { v: oas.get(mk), src: 'fred' };
    if (nfciMonthly.has(mk)) {
      const raw = oasProxy.intercept + oasProxy.slope * nfciMonthly.get(mk);
      return { v: round(Math.min(OAS_PROXY_MAX, Math.max(OAS_PROXY_MIN, raw)), 2), src: 'nfci-proxy' };
    }
    return { v: null, src: null };
  };

  const allMonths = [...indpro.keys()].sort();
  const seasons = {};
  const macroTrace = [];
  const seasonRule = (await import('../engine/backtest.js')).regimeFromMacro;
  const SEASON_KO = { spring: '봄', summer: '여름', autumn: '가을', winter: '겨울' };
  let lastSeason = null;
  for (const mk of allMonths) {
    const m1 = addMonths(mk, -1);
    const m4 = addMonths(mk, -4);
    const m13 = addMonths(mk, -13);
    const g = indpro.get(m1);
    const g3 = indpro.get(m4);
    const g13 = indpro.get(m13);
    const u = unrate.get(m1);
    const u3 = unrate.get(m4);
    const o1 = oasAt(m1);
    const o3 = oasAt(m4);
    const o = o1.v;
    const o3v = o3.v;
    /* 성장 축(산업생산)이 없으면 국면 자체를 만들 수 없다 — 그 달만 건너뛴다. */
    if (g == null || g3 == null || g13 == null) continue;
    /*
     * 2026-12 수정 — 예전에는 실업률 한 달이 비면 그 달째를 통째로 버렸다.
     *   실업률 2025-10 미발표(미국 가구조사 중단) 때문에 2025-11(m1)과 2026-02(m4) 두 달이
     *   trace 에서 사라졌다(실제 OAS 가 있는 달까지 빠짐). 이제는 그 달을 남기고
     *   국면만 '직전 국면 유지(보류)'로 적는다 — 결측을 다른 달 값으로 대신 채우지 않는다.
     */
    const growthYoY = (g / g13 - 1) * 100;
    const growthMomentum = ((g3 > 0 ? g / g3 : 1) ** 4 - 1) * 100;
    let sig = null;
    let gapNote = null;
    if (u == null || u3 == null) {
      gapNote = `실업률 ${u == null ? m1 : m4} 미발표`;
    } else {
      sig = seasonRule({
        growthYoY,
        growthMomentum,
        unemploymentChange: u - u3,
        oasLevel: o ?? null,
        oasChange: o != null && o3v != null ? o - o3v : null,
      });
    }
    const season = sig ? sig.season : lastSeason;
    const seasonSource = sig ? 'rule' : 'carry';
    const why = sig ? sig.why : `${gapNote} — 국면 판정 보류(직전 국면 ${lastSeason ? SEASON_KO[lastSeason] : '없음'} 유지)`;
    if (season) {
      seasons[mk] = season;
      lastSeason = season;
    }
    if (mk >= '2004-01') {
      macroTrace.push({
        month: mk,
        season: season || null,
        seasonSource,
        dataGap: gapNote,
        growthYoY: round(growthYoY, 2),
        growthMomentum: round(growthMomentum, 2),
        unemployment: u == null ? null : round(u, 2),
        oas: o == null ? null : round(o, 2),
        oasSource: o1.src,
        why,
      });
    }
  }

  /* ---------------- 계좌별 시계열 ---------------- */
  const common = (account) => ({
    id: account.id,
    name: account.name,
    currency: account.currency,
    keys: account.etfs.map((e) => e.key),
    roles: Object.fromEntries(account.etfs.map((e) => [e.key, e.role])),
    targetsBySeason: Object.fromEntries(
      ['winter', 'spring', 'summer', 'autumn'].map((s) => [s, Object.fromEntries(account.etfs.map((e) => [e.key, e.alloc[s] || 0]))]),
    ),
  });

  const fxRows = market['KRW=X'].rows;

  /* 미국 직투 — USD, S&P500 ETF(SPY)를 CORE 대용, SGOV 이전은 SHY */
  const usDirect = acct('us-direct');
  const usEnd = market.SPY.last;
  const usStart = market.GLD.first; // GLD(2004-11-18)가 이 계좌에서 가장 늦게 상장
  const usDates = market.SPY.rows.map((r) => r.d).filter((d) => d >= usStart && d <= usEnd);
  const usSymbolOf = { 'VOO/VTI': 'SPY', XLK: 'XLK', XLY: 'XLY', XLI: 'XLI', XLF: 'XLF', XLV: 'XLV', XLP: 'XLP', XLU: 'XLU', SGOV: 'SGOV', IEF: 'IEF', TLT: 'TLT', GLD: 'GLD' };
  const usPrices = {};
  for (const e of usDirect.etfs) {
    const sym = usSymbolOf[e.key];
    if (e.key === 'SGOV') {
      usPrices[e.key] = splice(usDates, market.SHY.rows, market.SGOV.rows, market.SGOV.first);
    } else {
      usPrices[e.key] = align(usDates, market[sym].rows);
    }
  }

  /* 미국 ISA — 같은 미국 자산을 원화 환산. IEF·TLT 는 환헤지 상품이라 환효과 0으로 근사 */
  const usIsa = acct('us-isa');
  const usIsaPrices = {};
  for (const e of usIsa.etfs) {
    const underlying = e.underlying || e.key;
    const sym = usSymbolOf[underlying] || underlying;
    const baseRows = sym === 'SGOV' ? null : market[sym].rows;
    const hedged = (e.fx || '').includes('환헤지');
    let usd;
    if (sym === 'SGOV') {
      usd = splice(usDates, market.SHY.rows, market.SGOV.rows, market.SGOV.first);
    } else {
      usd = align(usDates, baseRows);
    }
    if (hedged) {
      // 환헤지: 달러 수익률 그대로(원화 환산 없음). 표시용으로 시작 환율을 곱해 원화 스케일만 맞춘다.
      const fx0 = align(usDates, fxRows)[0] || 1300;
      usIsaPrices[e.key] = usd.map((v) => round(v * fx0, 0));
    } else {
      const fx = align(usDates, fxRows);
      usIsaPrices[e.key] = usd.map((v, i) => (v == null || fx[i] == null ? null : round(v * fx[i], 0)));
    }
  }
  usIsaPrices.__SPX_KRW = align(usDates, market.SPY.rows).map((v, i) => {
    const fx = align(usDates, fxRows)[i];
    return v == null || fx == null ? null : round(v * fx, 0);
  });

  /* 한국 ISA — KRW, KOFR(423160) 이전은 단기채권(153130)으로 잇는다 */
  const krIsa = acct('kospi-isa');
  const krStart = market['279530.KS'].first; // 2017-10-17 (이 계좌에서 가장 늦게 상장한 축)
  const krEnd = market['069500.KS'].last;
  const krDates = market['069500.KS'].rows.map((r) => r.d).filter((d) => d >= krStart && d <= krEnd);
  const krSymbolOf = {
    '069500': '069500.KS',
    '091160': '091160.KS',
    '266390': '266390.KS',
    '091180': '091180.KS',
    '091170': '091170.KS',
    '102970': '102970.KS',
    '117680': '117680.KS',
    '266420': '266420.KS',
    '266410': '266410.KS',
    '279530': '279530.KS',
    '423160': '423160.KS',
    '114260': '114260.KS',
  };
  const krPrices = {};
  for (const e of krIsa.etfs) {
    const sym = krSymbolOf[e.key];
    if (e.key === '423160') {
      krPrices[e.key] = splice(krDates, market['153130.KS'].rows, market['423160.KS'].rows, market['423160.KS'].first);
    } else {
      krPrices[e.key] = align(krDates, market[sym].rows, { scale: 1 });
      krPrices[e.key] = krPrices[e.key].map((v) => (v == null ? null : Math.round(v)));
    }
  }
  const kospi = align(krDates, market['^KS11'].rows).map((v) => (v == null ? null : round(v, 2)));

  const builtAt = new Date().toISOString();
  const clockText = (market) => {
    const c = localMarketClock(NOW, market);
    return { date: c.date, time: `${c.date} ${String(Math.floor(c.minutes / 60)).padStart(2, '0')}:${String(c.minutes % 60).padStart(2, '0')}` };
  };
  const krClock = clockText('KR');
  const usClock = clockText('US');

  /* D4′ — 실측/추정 구간을 세어 두고 화면·문서가 같은 숫자를 쓰게 한다. */
  const measured = macroTrace.filter((r) => r.oasSource === 'fred');
  const oasProxyMeta = {
    ...oasProxy,
    label: '참고 시나리오(역추정·look-ahead 포함)',
    measuredLabel: '실측',
    measuredMonths: measured.length,
    measuredFrom: measured.length ? measured[0].month : null,
    measuredTo: measured.length ? measured[measured.length - 1].month : null,
    estimatedMonths: macroTrace.filter((r) => r.oasSource === 'nfci-proxy').length,
    estimatedFrom: '2004-01',
    estimatedTo: '2023-12',
    lookAhead: true,
    note:
      '2004-01~2023-12 OAS 는 NFCI 역추정치입니다(추정 계수를 2023년 이후 실제값과 겹치는 창으로 구해 look-ahead 가 포함됩니다). 실제 OAS 가 있는 달은 덮어쓰지 않습니다 — 그 달은 실측입니다.',
    refit,
  };

  const data = {
    meta: {
      builtAt,
      disclaimer: '실제 운용 실적이 아니라, 지금 규칙을 과거에 돌려본 모의실험입니다.',
      sources: [
        {
          name: 'Yahoo Finance chart API (수정종가, 배당 재투자)',
          symbols: [...US_SYMBOLS, ...KR_SYMBOLS, 'KRW=X'],
          note: '일별 종가, adjusted close. 조회 ' + builtAt.slice(0, 10),
        },
        {
          name: 'FRED (St. Louis Fed) 공개 CSV',
          series: {
            INDPRO: '미국 산업생산지수',
            UNRATE: '미국 실업률',
            BAMLH0A0HYM2: '미국 하이일드 채권 스프레드(OAS)',
            T10Y2Y: '미국 10년-2년 금리차',
            FEDFUNDS: '미국 정책금리',
            NFCI: '미국 전미금융여건지수(시카고연은)',
          },
          note:
            '최신 개정치를 내려받는다(ALFRED 빈티지 미적용). 발표 시차는 1개월로 강제했다. ' +
            'OAS 공개 CSV 가 2023-12 이후만 제공되어 그 이전은 NFCI 회귀 추정치로 메웠다(meta.oasProxy).',
        },
      ],
      oasProxy: oasProxyMeta,
      rules: {
        regime:
          'M월 국면 = M-1월까지의 값만 사용. 산업생산 전년동월비 ≥1%면 성장수준 높음, 3개월 변화 연율 >0이고 실업률 3개월 변화 <0.3%p면 개선. ' +
          '높음+개선=여름, 높음+둔화=가을, 낮음+개선=봄, 낮음+악화=겨울. 하이일드 OAS ≥7% 또는 (≥5.5%이고 3개월 +0.75%p 이상)=겨울(신용 스트레스). ' +
          '입력 지표가 빠진 달은 국면을 바꾸지 않고 직전 국면을 유지하며 trace 에 seasonSource="carry" 로 남긴다.',
        execution: '월말 종가에 다음 달 목표를 정하고, 다음 거래일 종가에 체결. 1%포인트 밴드를 넘는 종목만 거래.',
        benchmark:
          '혼합 벤치마크 = 이 계좌의 4국면 배분을 단순 평균해 고정한 비중(시장 타이밍 없음). 같은 날짜·같은 금액으로 적립.',
        index: 'S&P 500(SPY 수정종가) 100% / KOSPI(^KS11 지수, 배당 제외) 100% 적립 — 참고용.',
        costs: '거래금액의 10bp(수수료+스프레드). 미국 직투는 매도 실현차익 22% 과세(기본공제·손익통산 미적용), ISA는 과세이연.',
        contributions: '월초 첫 거래일에 납입. ISA 연 납입한도 2,000만원 적용. 납입중단 시나리오는 고점 대비 -15%에서 12개월 중단.',
      },
      limitations: [
        'FRED 최신 개정치 사용 — 발표 시차(1개월)는 강제했지만 이후 개정치는 과거 시점에 알 수 없던 값이 섞인다(빈티지 미적용).',
        '하이일드 OAS(BAMLH0A0HYM2) 공개 CSV 가 2023-12 이후만 제공되어, 2004-01~2023-12 OAS 는 NFCI 역추정치(참고 시나리오)로 판정했다. 실제 OAS 가 있는 달(실측)은 그 값을 그대로 쓴다. 추정 구간의 겨울 판정은 실제 OAS 기준과 다를 수 있고, 추정 계수에 look-ahead 가 포함된다(계수는 2026-12-14 확정값으로 고정).',
        '국면 trace 는 실업률 같은 입력 지표가 발표되지 않은 달도 빠지지 않고 남긴다(그 달은 직전 국면 유지·seasonSource="carry").',
        '앱의 10지표 4축 엔진을 그대로 돌린 것이 아니라, 같은 2×2 발상을 산업생산·실업률·하이일드 스프레드로 축약한 규칙이다.',
        'ETF 상장 이전 구간은 소급하지 않았다. CORE 는 VOO 대신 같은 S&P500 의 실제 상장 상품 SPY 를 쓰고, SGOV 는 상장 전 SHY, KOFR(423160)은 상장 전 단기채권(153130)으로 이었다(meta.splices).',
        '미국 ISA 는 국내상장 ETF 대신 기초자산의 달러 수익률을 원화로 환산해 근사했다(상품 보수·추적오차 제외, 환헤지 상품은 환효과 0).',
        '배당은 수정종가에 재투자된 것으로 본다. 배당 원천징수·ISA 분리과세·양도세 기본공제는 반영하지 않았다.',
        '과거 성과는 미래를 보장하지 않는다. 시작 시점을 바꾸면 결과가 크게 달라진다(시작연도별 범위 참고).',
      ],
      freshness: {
        rule:
          '장 마감 전에 받은 당일 봉(미완성 봉)은 버리고 직전 확정 종가까지만 쓴다 — 한국 15:30(KST)·미국 16:00(현지) 마감 + 15분 정산 여유 기준.',
        builtAtLocal: { KR: krClock.time, US: usClock.time },
        droppedBars,
        note: '수집·검증이 실패하면 이전 파일과 builtAt 을 유지한다(임시 파일에 쓰고 검증을 통과할 때만 교체).',
      },
      splices: {
        'us-direct': {
          'VOO/VTI': 'S&P500 — VOO 상장(2010-09) 이전은 SPY 수정종가',
          SGOV: `SHY(단기국채) → SGOV ${market.SGOV.first} 전환`,
        },
        'kospi-isa': { '423160': `153130(단기채권) → 423160 ${market['423160.KS'].first} 전환` },
      },
    },
    macro: {
      months: Object.keys(seasons).sort(),
      seasons,
      trace: macroTrace,
      gaps: macroTrace.filter((r) => r.dataGap).map((r) => ({ month: r.month, gap: r.dataGap, season: r.season, seasonSource: r.seasonSource })),
    },
    accounts: {
      'us-direct': {
        ...common(usDirect),
        market: 'US',
        dates: usDates,
        prices: usPrices,
        indexKey: 'SPY',
        indexLabel: 'S&P 500',
        indexPrices: { SPY: align(usDates, market.SPY.rows) },
        start: usDates[0],
        end: usDates[usDates.length - 1],
        lotSize: 0,
        costBps: 10,
        taxRate: 0.22,
        annualCap: null,
      },
      'us-isa': {
        ...common(usIsa),
        market: 'US',
        dates: usDates,
        prices: usIsaPrices,
        indexKey: '__SPX_KRW',
        indexLabel: 'S&P 500 (원화 환산)',
        indexPrices: { __SPX_KRW: usIsaPrices.__SPX_KRW },
        start: usDates[0],
        end: usDates[usDates.length - 1],
        lotSize: 0,
        costBps: 20,
        taxRate: 0,
        annualCap: 20000000,
      },
      'kospi-isa': {
        ...common(krIsa),
        market: 'KR',
        dates: krDates,
        prices: krPrices,
        indexKey: '__KOSPI',
        indexLabel: 'KOSPI',
        indexPrices: { __KOSPI: kospi },
        start: krDates[0],
        end: krDates[krDates.length - 1],
        lotSize: 1,
        costBps: 10,
        taxRate: 0,
        annualCap: 20000000,
      },
    },
  };

  // indexPrices 를 prices 에 합쳐 엔진이 같은 방식으로 적립할 수 있게 한다.
  for (const a of Object.values(data.accounts)) {
    Object.assign(a.prices, a.indexPrices);
  }

  // B) 검증 → 임시 파일 → 교체. 실패하면 기존 data/backtest.json 과 meta.builtAt 을 그대로 둔다.
  let prev = null;
  try {
    prev = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  } catch (e) {
    prev = null; /* 이전 파일이 없거나 깨졌으면 새로 쓰는 수밖에 없다 */
  }

  /* 같은 데이터면 meta.builtAt 을 유지한다 — 자동 수집 워크플로가 매일 빈 커밋을 만들지 않게. */
  if (prev) {
    const stable = (obj) => {
      const c = JSON.parse(JSON.stringify(obj));
      delete c.meta.builtAt;
      for (const s of c.meta.sources || []) s.note = String(s.note || '').replace(/조회 \d{4}-\d{2}-\d{2}/, '조회');
      return JSON.stringify(c);
    };
    if (stable(prev) === stable(data)) {
      data.meta.builtAt = prev.meta.builtAt;
      data.meta.sources = prev.meta.sources;
      console.log('데이터 변동 없음 — meta.builtAt 유지(커밋 없음)');
    }
  }

  const problems = [...validateBacktest(data, { now: NOW }), ...regressionErrors(data, prev, { now: NOW })];
  if (problems.length) {
    console.error('\n검증 실패 — 기존 파일을 그대로 둔다:');
    for (const p of problems.slice(0, 12)) console.error(`  · ${p}`);
    if (problems.length > 12) console.error(`  · … ${problems.length - 12}개 더`);
    process.exit(1);
  }

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const wrote = writeBacktestAtomic(OUT, data, { now: NOW });
  if (!wrote.ok) {
    console.error(`\n교체 실패 — 기존 파일 유지: ${wrote.error}`);
    process.exit(1);
  }
  console.log(`\nwrote ${path.relative(ROOT, OUT)} (${(wrote.bytes / 1024).toFixed(0)} KB)`);
  if (droppedBars.length) {
    console.log(`  미확정 봉 ${droppedBars.length}개 버림: ${droppedBars.map((d) => `${d.symbol} ${d.date}(${d.reason})`).join(', ')}`);
  }
  for (const [id, a] of Object.entries(data.accounts)) {
    console.log(`  ${id}: ${a.dates.length}일 ${a.start} ~ ${a.end} · ${a.keys.length}종목`);
  }

  // 시즌 분포 확인(투명성)
  const dist = {};
  for (const s of Object.values(seasons)) dist[s] = (dist[s] || 0) + 1;
  console.log('  국면 월 수:', dist);

  // 브라우저용 번들도 함께 갱신(있으면)
  try {
    execFileSync(process.execPath, [path.join(ROOT, 'tools', 'build-bundle.mjs')], { stdio: 'inherit' });
  } catch (e) {
    console.warn('build-bundle 실패:', e.message);
  }
}

main().catch((e) => {
  console.error('FAILED:', e);
  process.exit(1);
});
