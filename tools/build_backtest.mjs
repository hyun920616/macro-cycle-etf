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
 *   C) FRED 안전장치(2026-12-19, tools/lib/fred-fallback.mjs): FRED 가 HTTP 403·타임아웃으로 막히면
 *      직전 data/backtest.json 의 거시지표(macro·filters·indicatorsAuto·profitFallback)를 그대로 유지하고
 *      새로 받은 Yahoo Finance 주식·ETF 종가는 정상 반영한다(meta.fredSource·meta.freshness.fredFallback 기록).
 *      직전 파일에 폴백할 값이 없는 시리즈가 실패하거나 Yahoo 시장 자료가 실패하면 기존처럼 중단한다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  confirmedRows,
  marketOfSymbol,
  localMarketClock,
  repairTrailingBar,
  validateBacktest,
  regressionErrors,
  writeBacktestAtomic,
} from './lib/backtest-guard.mjs';
import { buildMonthlySignals, FILTER_THRESHOLDS } from '../engine/filters.js';
import { computeIndicators } from './lib/indicators.mjs';
import {
  collectFredSeries,
  mergeIndicatorsWithFallback,
  validateMergedIndicators,
  buildFredSourceMeta,
  buildFreshnessFred,
} from './lib/fred-fallback.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, 'tools', '.cache', 'backtest');
const OUT = path.join(ROOT, 'data', 'backtest.json');
const REFRESH = process.argv.includes('--refresh');
const UA = 'Mozilla/5.0';
/** 이번 실행의 기준 시각 — 한 번만 찍어 모든 종목의 확정 판정에 같이 쓴다. */
const NOW = new Date();
/** A) 버린 미완성 봉 기록(meta.freshness 에 남긴다). */
const droppedBars = [];
/** C) 종가 누락을 보정한 봉 기록(meta.freshness 에 남긴다 — 추측이 아님을 밝힌다). */
const repairedBars = [];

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
    const quote = res.indicators?.quote?.[0] || {};
    const dates = res.timestamp.map((t) => new Date(t * 1000).toISOString().slice(0, 10));
    const rows = [];
    let lastBar = null;
    for (let i = 0; i < dates.length; i += 1) {
      if (Number(adj[i]) > 0) {
        rows.push({ d: dates[i], c: Number(adj[i]) });
      } else if (i === dates.length - 1) {
        /* C) 마지막 봉이 비어 있으면 보정 후보로 남긴다(캐시에도 같이 저장). */
        lastBar = {
          date: dates[i],
          adj: res.indicators?.adjclose?.[0]?.adjclose?.[i] ?? null,
          quoteClose: quote.close?.[i] ?? null,
          low: quote.low?.[i] ?? null,
          high: quote.high?.[i] ?? null,
          volume: quote.volume?.[i] ?? null,
          regularMarketPrice: res.meta?.regularMarketPrice ?? null,
          regularMarketTime: res.meta?.regularMarketTime ?? null,
        };
      }
    }
    raw = {
      symbol,
      name: res.meta?.longName || res.meta?.shortName || symbol,
      currency: res.meta?.currency || null,
      fetchedAt: new Date().toISOString(),
      first: rows[0]?.d || null,
      last: rows[rows.length - 1]?.d || null,
      rows,
      lastBar,
    };
    // 원자료 캐시에는 받은 그대로(미완성 봉 포함)를 남긴다 — 필터는 매 빌드에서 다시 건다.
    fs.writeFileSync(file, JSON.stringify(raw));
    await sleep(250);
  }

  /*
   * C) 마지막 봉 종가 누락 보정 — Yahoo 가 마지막 거래일 봉의 close/adjclose 만 null 로 주는 경우
   *    (2026-12-16 SPY 등). 조건이 맞을 때만 meta.regularMarketPrice 로 채우고, 아니면 예전처럼 버린다.
   */
  const repaired = repairTrailingBar(raw.lastBar, { market, now: NOW });
  let rawRows = raw.rows;
  if (repaired && (!raw.rows.length || String(repaired.date) > String(raw.rows[raw.rows.length - 1].d))) {
    rawRows = [...raw.rows, { d: repaired.date, c: repaired.price }];
    repairedBars.push({ symbol, market, date: repaired.date, price: repaired.price, source: repaired.source });
  } else if (raw.lastBar && !repaired) {
    console.warn(`  yahoo ${symbol}: 마지막 봉 ${raw.lastBar.date} 종가가 비었고 보정 조건도 맞지 않아 버린다`);
  }

  // A) 장 마감 전 당일 봉은 확정 종가가 아니다 → 버린다.
  const { rows, dropped } = confirmedRows(rawRows, { market, now: NOW });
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
      (repaired && repaired.date === out.last ? ` · 마지막 봉 ${repaired.date} 종가 누락 → ${repaired.source} ${repaired.price} 로 보정` : '') +
      (dropped.length ? ` · 미확정 봉 ${dropped.length}개 버림(${dropped.map((d) => d.date).join(', ')})` : ''),
  );
  return out;
}

async function fred(seriesId, { fresh = false } = {}) {
  const file = path.join(CACHE, `fred_${seriesId}.csv`);
  if (!REFRESH && !fresh && fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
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

/**
 * 23라운드 ② (합의 C — CPATAX A안) — 미국 전체 세후 기업이익(FRED CPATAX, 분기)으로 이익축을 보완한다.
 *
 *  - 권장식: level = clamp(YoY/10, ±1) · momentum = clamp(가속/5, ±1) · score = 100×(0.6·level + 0.4·momentum)
 *  - 가속 = 이번 분기 YoY − 직전 분기 YoY(%p)
 *  - **발표 시차 준수**: 분기 종료 후 약 2개월이 지나야 쓸 수 있다(delayMonths=2).
 *    아직 발표되지 않은 분기는 쓰지 않고 그 이전 분기로 내려간다(미래 정보를 끌어오지 않는다).
 *  - 이 값은 표시·이익축 폴백 전용이다. 실행단계(decideStage)·목표비중·주문에는 쓰지 않는다.
 */
function buildProfitFallback(rows, { now = new Date(), delayMonths = 2 } = {}) {
  if (!Array.isArray(rows) || rows.length < 8) return null;
  /* 분기(관측일) → 값. FRED CPATAX 는 분기 첫날 날짜로 내려온다(2026-07-01 = 2026Q3). */
  const byQuarter = new Map();
  for (const r of rows) if (Number.isFinite(r.v)) byQuarter.set(monthKey(r.d), r.v);
  const quarters = [...byQuarter.keys()].sort();
  const quarterEnd = (mk) => {
    const [y, m] = mk.split('-').map(Number);
    const startMonth = Math.floor((m - 1) / 3) * 3 + 1;
    return new Date(Date.UTC(y, startMonth - 1 + 3, 0)); // 분기 마지막 날
  };
  const quarterLabel = (mk) => {
    const [y, m] = mk.split('-').map(Number);
    return `${y}Q${Math.floor((m - 1) / 3) + 1}`;
  };
  const publishedAt = (mk) => {
    const d = quarterEnd(mk);
    d.setUTCMonth(d.getUTCMonth() + delayMonths);
    return d;
  };
  /* 발표 시차를 지킨 마지막 분기 — 오늘 기준으로 실제 볼 수 있는 분기. */
  let idx = -1;
  for (let i = quarters.length - 1; i >= 0; i -= 1) {
    if (publishedAt(quarters[i]).getTime() <= now.getTime()) {
      idx = i;
      break;
    }
  }
  if (idx < 4) return null;
  const yoyOf = (i) => {
    if (i < 4) return null;
    const a = byQuarter.get(quarters[i]);
    const b = byQuarter.get(quarters[i - 4]);
    if (!(a > 0) || !(b > 0)) return null;
    return round((a / b - 1) * 100, 2);
  };
  const yoy = yoyOf(idx);
  const prevYoy = yoyOf(idx - 1);
  if (yoy == null) return null;
  const accel = prevYoy == null ? 0 : round(yoy - prevYoy, 2);
  const clamp = (x) => Math.max(-1, Math.min(1, x));
  const level = clamp(yoy / 10);
  const momentum = clamp(accel / 5);
  const score = round(100 * (0.6 * level + 0.4 * momentum), 1);
  const mk = quarters[idx];
  return {
    series: 'CPATAX',
    m: quarterLabel(mk),
    mKey: mk,
    level: round(byQuarter.get(mk), 1),
    prevLevel: idx >= 4 ? round(byQuarter.get(quarters[idx - 4]), 1) : null,
    yoy,
    prevYoy,
    accel,
    levelScore: round(level, 3),
    momentumScore: round(momentum, 3),
    score,
    delayMonths,
    publishedAt: publishedAt(mk).toISOString().slice(0, 10),
    scope: '미국 전체 세후이익',
    source: 'FRED CPATAX',
    usedFor: '1번 탭 이익축 폴백(표시 전용) — 단계 판정·목표비중·주문 미반영, 한국 계좌 미적용',
  };
}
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

/**
 * 18라운드 ⑤ — 10지표 중 자동 7개(FRED) 블록.
 *  27라운드: 본 빌드(main)와 --indicators-only 가 **같은 코드**로 만들도록 떼어 냈다.
 *  us-9·us-10 은 tools/lib/indicators.mjs 의 monthlyBasis() 로 전월 말 정렬된다.
 */
function makeIndicatorsBlock({ series, todayISO, builtAt, prevBlock = null, failedIndicatorIds = [] }) {
  const pick = {};
  for (const id of ['GDPC1', 'UNRATE', 'PAYEMS', 'CPILFESL', 'DFEDTARU', 'DFEDTARL', 'T10Y2Y', 'BAMLH0A0HYM2']) {
    pick[id] = series[id] || [];
  }
  const fresh = computeIndicators({ series: pick, collectedAt: todayISO });
  /* FRED 가 막힌 지표만 직전 data/backtest.json 의 같은 항목으로 바꿔 끼운다(새 값 계산·대체 없음). */
  const list = mergeIndicatorsWithFallback(fresh, prevBlock, failedIndicatorIds);
  const probs = validateMergedIndicators(list, todayISO);
  if (probs.length) throw new Error(probs.slice(0, 3).join(' / '));
  const fallbackIndicators = list.filter((i) => i.fallback).map((i) => i.id);
  return {
    builtAt,
    collectedAt: todayISO,
    method: 'FRED 공개 CSV(무료·무키)의 마지막 관측치. ISM 3종은 공식 API 가 없어 수동 입력을 유지한다.',
    ...(fallbackIndicators.length ? { fallbackIndicators } : {}),
    indicators: list,
    sources: [
      { name: 'FRED GDPC1', desc: '실질 GDP(분기) → 전기 대비 연율' },
      { name: 'FRED UNRATE', desc: '실업률(월)' },
      { name: 'FRED PAYEMS', desc: '비농업고용(월) → 전월 차분' },
      { name: 'FRED CPILFESL', desc: '근원 CPI(월) → 전년동월비' },
      { name: 'FRED DFEDTARU·DFEDTARL', desc: 'Fed 목표범위 상·하한 → 중간값' },
      { name: 'FRED T10Y2Y', desc: '10년-2년 금리차(일별→전월 말 월간 기준, 27라운드)' },
      { name: 'FRED BAMLH0A0HYM2', desc: '미국 하이일드 OAS(일별→전월 말 월간 기준, 2023-12-12 이후)' },
    ],
    note:
      '자동 7개만 갱신한다. ISM 3종(us-1~3)은 보도자료 수동 입력이고, 화면에 최종 업데이트 경과일을 표시한다. ' +
      '27라운드부터 T10Y2Y·HY OAS 의 판정 입력은 월간 기준(전월 말)이고, 당월 잠정(MTD)·전일 변동은 참고로만 적는다.',
  };
}

/** 시장 자료(Yahoo)는 건드리지 않고 indicatorsAuto 만 다시 만든다. */
async function indicatorsOnly() {
  const prev = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  const todayISO = NOW.toISOString().slice(0, 10);
  const series = {};
  for (const id of ['GDPC1', 'UNRATE', 'PAYEMS', 'CPILFESL', 'DFEDTARU', 'DFEDTARL', 'T10Y2Y', 'BAMLH0A0HYM2']) {
    try {
      series[id] = parseFred(await fred(id, { fresh: true }));
    } catch (e) {
      const file = path.join(CACHE, `fred_${id}.csv`);
      if (!fs.existsSync(file)) throw e;
      console.warn(`  ${id} 새로 받기 실패(${e.message}) — 캐시 사용`);
      series[id] = parseFred(fs.readFileSync(file, 'utf8'));
    }
  }
  const block = makeIndicatorsBlock({ series, todayISO, builtAt: prev.meta?.builtAt || new Date().toISOString() });
  console.log(
    `  indicators: ${block.indicators.filter((i) => !i.failed).length}/7 — ${block.indicators.filter((i) => !i.failed).map((i) => `${i.id} ${i.current}(${i.obsDate})`).join(' · ')}`,
  );
  const data = { ...prev, indicatorsAuto: block };
  const wrote = writeBacktestAtomic(OUT, data, { now: NOW });
  if (!wrote.ok) {
    console.error(`\n교체 실패 — 기존 파일 유지: ${wrote.error}`);
    process.exit(1);
  }
  console.log(`wrote ${path.relative(ROOT, OUT)} (${(wrote.bytes / 1024).toFixed(0)} KB) — 시장 자료는 그대로`);
  execFileSync(process.execPath, [path.join(ROOT, 'tools', 'build-bundle.mjs')], { stdio: 'inherit' });
}

async function main() {
  /* 운영용 단일 단계 모드 — 시장(Yahoo) 자료는 그대로 두고 10지표 자동 7개만 다시 모은다.
   * Yahoo 가 429 를 돌려주는 환경에서 지표만 갱신할 때 쓴다.
   * 사용: node tools/build_backtest.mjs --indicators-only */
  if (process.argv.includes('--indicators-only')) {
    await indicatorsOnly();
    return;
  }
  const accountsFixture = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures', 'accounts.json'), 'utf8'));
  const acct = (id) => accountsFixture.accounts.find((a) => a.id === id);

  /* B·C) 검증과 FRED 폴백에 쓸 직전 data/backtest.json — 시장(Yahoo) 자료를 받기 전에 먼저 읽어 둔다. */
  let prevBefore = null;
  try {
    prevBefore = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  } catch (e) {
    prevBefore = null;
  }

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
  // 18라운드 ⑤ — 앞 6개는 국면 판정용, 뒤 8개는 ①C6·③C8 신호와 10지표 자동 수집용이다.
  const fredIds = [
    'INDPRO',
    'UNRATE',
    'BAMLH0A0HYM2',
    'T10Y2Y',
    'FEDFUNDS',
    'NFCI',
    'IC4WSA',
    'DGS10',
    'CFNAIMA3',
    'GDPC1',
    'PAYEMS',
    'CPILFESL',
    'DFEDTARU',
    'DFEDTARL',
    /* 23라운드 ② (합의 C — CPATAX A안) — 미국 전체 세후 기업이익(분기). 1번 탭 이익축 폴백. */
    'CPATAX',
  ];
  /*
   * 2026-12-19 FRED 안전장치 — fredgraph.csv 가 HTTP 403·타임아웃으로 막히면 즉시 죽지 않고,
   *  직전 data/backtest.json 에 저장돼 있던 거시지표 블록(macro·filters·indicatorsAuto·profitFallback)을 그대로 유지한다.
   *  새로 받은 Yahoo Finance 주식·ETF 종가(data.accounts)는 정상 반영된다.
   *  직전 파일에 폴백할 값이 없는 시리즈가 실패하면 기존처럼 중단한다(tools/lib/fred-fallback.mjs).
   */
  const fredFetch = await collectFredSeries({
    ids: fredIds,
    fetchSeries: async (id) => parseFred(await fred(id)),
    prev: prevBefore,
    onFail: (f) =>
      console.warn(
        `  FRED ${f.series} 실패(${f.reason})${f.skipped ? ' [같은 실패로 재시도 생략]' : ''} — 직전 data/backtest.json 값 유지(${f.blocks.join(', ') || '사용처 없음'})`,
      ),
  });
  const macroRaw = fredFetch.series;
  const macroFallbackUsed = fredFetch.macroFallback;
  const filtersFallbackUsed = fredFetch.filtersFallback;
  const profitFallbackUsed = fredFetch.profitFallback;
  const failedIndicatorIds = fredFetch.failedIndicatorIds;
  if (fredFetch.failed.length) {
    console.warn(`  FRED 폴백 사용: ${fredFetch.failed.map((f) => f.series).join(', ')} — 실패 사유 ${fredFetch.failed[0].reason}`);
  }

  /* ---------------- 국면 신호: M월은 M-1월까지의 값만 ---------------- */
  let macroBlock;
  let oasProxyMeta;
  if (macroFallbackUsed) {
    macroBlock = prevBefore && prevBefore.macro;
    oasProxyMeta = (prevBefore && prevBefore.meta && prevBefore.meta.oasProxy) || null;
    if (!macroBlock) throw new Error('FRED 국면 지표 실패 + 직전 data/backtest.json 에 macro 블록이 없다');
    console.warn('  국면·거시(macro·oasProxy)는 직전 data/backtest.json 값 유지 — 새로 받은 시장 종가는 정상 반영');
  } else {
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

  const indproMonths = [...indpro.keys()].sort();
  /* 2026-12-27(A3) — M월 국면은 M-1월 값으로 계산하므로 산업생산이 관측된 마지막 달의 **다음 달**까지
   *  국면을 만들 수 있다. 예전에는 산업생산 마지막 달에서 멈춰, 마지막 달의 국면이 비었고 그 빈 값이
   *  엔진·기록기에서 '여름'으로 바뀌어 원장에 굳었다. 한 달을 더 만든다(그 달도 m1=마지막 산업생산 월). */
  const allMonths = indproMonths.length ? [...indproMonths, addMonths(indproMonths.at(-1), 1)] : indproMonths;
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

  /* D4′ — 실측/추정 구간을 세어 두고 화면·문서가 같은 숫자를 쓰게 한다. */
  const measured = macroTrace.filter((r) => r.oasSource === 'fred');
  oasProxyMeta = {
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
  macroBlock = {
    months: Object.keys(seasons).sort(),
    seasons,
    trace: macroTrace,
    gaps: macroTrace.filter((r) => r.dataGap).map((r) => ({ month: r.month, gap: r.dataGap, season: r.season, seasonSource: r.seasonSource })),
  };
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

  const data = {
    meta: {
      builtAt,
      fredSource: buildFredSourceMeta({ failed: fredFetch.failed }),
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
            IC4WSA: '신규 실업수당 청구 4주 평균(C6·​C8 신호)',
            DGS10: '미 국채 10년 금리(C8 신호)',
            CFNAIMA3: '전미활동지수 3개월 평균(C8 선행지수 대체)',
            GDPC1: '미국 실질 GDP(자동 수집 지표)',
            PAYEMS: '미국 비농업고용(자동 수집 지표)',
            CPILFESL: '미국 근원 CPI(자동 수집 지표)',
            DFEDTARU: 'Fed 목표범위 상한(자동 수집 지표)',
            DFEDTARL: 'Fed 목표범위 하한(자동 수집 지표)',
            CPATAX: '미국 전체 세후 기업이익(분기) — 1번 탭 이익축 폴백(23라운드, 표시 전용)',
          },
          note:
            '최신 개정치를 내려받는다(ALFRED 빈티지 미적용). 발표 시차는 1개월로 강제했다. ' +
            'OAS 공개 CSV 가 2023-12 이후만 제공되어 그 이전은 NFCI 회귀 추정치로 메웠다(meta.oasProxy). ' +
            '18라운드부터 이 호출에서 10지표 중 자동 7개(meta.indicatorsAuto)와 C6·​C8 월말 신호(filters)도 같이 만든다.',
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
        /* 28라운드 F — 감사 지적(원화 실질수익률·세후 청산가치·거래비용 민감도·표본 편중·미완결 12월·실제 발표시차). */
        '최종 평가액은 청산 전 · 세전 금액이다. 미국 직투는 매도 실현차익에 22%를 이미 반영했지만, 마지막 보유분을 전액 매도하면 미실현 차익에도 22%가 붙는다(단순 상한 22% × 차익 $564,585 ≈ $124,209 · 최종액의 약 15%). ISA 인출 시 분리과세는 반영하지 않았다.',
        '원화 실질수익률이 아니라 명목 수익률이다. 미국 직투는 달러, ISA는 원화 명목 기준이며 물가상승률을 빼지 않았다(연 2~3% 물가라면 실질 CAGR은 그만큼 낮다).',
        '거래비용은 거래금액의 10bp(미국 ISA는 환전 포함 20bp) 가정이다. 2배로 올리면 미국 직투 $830,585 → $806,220(−2.9%, IRR 9.28 → 9.05%), 미국 ISA 12.40억 → 11.69억(−5.7%), 한국 ISA 2.38억 → 2.34억(−1.4%)이다.',
        '표본이 22년 1개 경로이고, 최대낙폭·생존성은 2008 금융위기와 2020 코로나 두 사건이 만든 값이다. 그 두 구간을 빼면 이 표본에 같은 크기의 하락이 없어 “하락장에서 버티는가”를 충분히 검증하지 못한다.',
        '기준일 2026-12-14의 12월은 14일까지만 반영된 미완결 달이다. 월 단위 통계(국면별 월평균·2026년 연도 수익률)에 완결 달과 같은 무게 1개월로 들어간다(전체 265개월 중 1).',
        '발표 시차는 1개월로 단순화했다. 실제로는 CFNAI 3~4주·근원 CPI 약 2주·근원 PCE 약 4주가 걸려, 발표 직후 며칠은 실제로는 알 수 없던 값을 쓰는 셈이다.',
        '과거 성과는 미래를 보장하지 않는다. 시작 시점을 바꾸면 결과가 크게 달라진다(시작연도별 범위 참고).',
      ],
      freshness: {
        rule:
          '장 마감 전에 받은 당일 봉(미완성 봉)은 버리고 직전 확정 종가까지만 쓴다 — 한국 15:30(KST)·미국 16:00(현지) 마감 + 15분 정산 여유 기준.',
        builtAtLocal: { KR: krClock.time, US: usClock.time },
        droppedBars,
        repairedBars,
        fredFallback: buildFreshnessFred(fredFetch.failed),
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
    macro: macroBlock,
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

  /* B) 검증에 실패해도 '이전 값'을 유지할 수 있도록 기존 파일(prevBefore)을 위에서 이미 읽어 두었다. */

  /* ---------------- 18라운드 ①C6 ③C8 — 월말 신호(미리 계산해 두고 앱은 상한만 적용) ---------------- */
  /* 환율(KRW=X)도 계좌별로 붙인다 — 시뮬레이션의 이중 게이트(USD·KRW)에 쓴다. */
  for (const a of Object.values(data.accounts)) {
    a.fx = align(a.dates, fxRows).map((v) => (v == null ? null : Math.round(v * 100) / 100));
  }

  let filtersBlock = null;
  if (filtersFallbackUsed) {
    /* FRED 신호 시리즈 일부 실패 — 월별 신호는 직전 data/backtest.json 값을 그대로 유지한다(새로 계산하지 않음). */
    filtersBlock = (prevBefore && prevBefore.filters) || null;
    if (!filtersBlock) throw new Error('FRED 필터 신호 실패 + 직전 data/backtest.json 에 filters 블록이 없다');
    console.warn('  18라운드 필터 신호: FRED 일부 실패 — 직전 data/backtest.json filters 값 유지');
  } else try {
    const fredSignal = {
      dgs10: macroRaw.DGS10 || [],
      ic4wsa: macroRaw.IC4WSA || [],
      nfci: macroRaw.NFCI || [],
      cfnai: macroRaw.CFNAIMA3 || [],
    };
    if (!fredSignal.dgs10.length || !fredSignal.ic4wsa.length || !fredSignal.nfci.length || !fredSignal.cfnai.length) {
      throw new Error('FRED 신호 시리즈 일부가 비었다');
    }
    const accounts = {};
    for (const [id, a] of Object.entries(data.accounts)) {
      const months = buildMonthlySignals({ dates: a.dates, index: a.indexPrices[a.indexKey], fred: fredSignal });
      accounts[id] = { months };
      const active = months.filter((m) => m.cap < 100).length;
      console.log(`  filters ${id}: 월말 신호 ${months.length}개월 · C6 발동 ${active}개월 · C8 트리거 ${months.filter((m) => m.b).length}개월`);
    }
    filtersBlock = {
      thresholds: FILTER_THRESHOLDS,
      sources: [
        { name: 'FRED DGS10', desc: '미 국채 10년 금리(일별) — C8 3개월 이동평균 비교' },
        { name: 'FRED IC4WSA', desc: '신규 실업수당 청구 4주 평균(주간) — C6 ④·C8 조건' },
        { name: 'FRED NFCI', desc: '시카고연은 전미금융여건지수(주간) — C6 ③' },
        { name: 'FRED CFNAIMA3', desc: '전미활동지수 3개월 평균 — C8 선행지수 음전환 대체' },
        { name: 'Yahoo Finance KRW=X', desc: '원/달러 환율 — 이중 게이트(USD·KRW) 환산' },
      ],
      accountMonths: '각 계좌의 월말 신호 — c=위험신호 개수(0~4), cap=C6 위험자산 상한(%), b=C8 가을 장기채 트리거, n=위험신호 10거래일 연속 정상',
      limitations: [
        'C6의 NFCI·신규 실업수당은 미국 지표라 한국 ISA에도 그대로 걸었다(글로벌 위험 신호로 해석).',
        '신호는 그 달 마지막 거래일 종가까지만 쓴다. NFCI·실업수당은 1주, 10Y 금리는 1일, 선행지수는 2개월 발표 지연을 강제했다.',
        '월별 신호는 현재 개정된 FRED 값으로 다시 계산한 것이다(빈티지 미적용).',
        'C6는 기본 ON 규칙이지만 실전 비중(오늘의 판단)에는 적용하지 않는다 — 사용자 승인 전이다.',
      ],
      accounts,
    };
  } catch (e) {
    console.warn(`  18라운드 필터 신호 실패(${e.message}) — 이전 값 유지`);
    filtersBlock = (prevBefore && prevBefore.filters) || null;
  }
  if (filtersBlock) data.filters = filtersBlock;

  /* ---------------- 18라운드 ⑤ — 10지표 중 자동 7개(FRED) ---------------- */
  const todayISO = NOW.toISOString().slice(0, 10);
  let indicatorsBlock = null;
  try {
    indicatorsBlock = makeIndicatorsBlock({
      series: macroRaw,
      todayISO,
      builtAt,
      prevBlock: prevBefore && prevBefore.indicatorsAuto,
      failedIndicatorIds,
    });
    console.log(
      `  indicators: ${indicatorsBlock.indicators.filter((i) => !i.failed).length}/7 ` +
        (failedIndicatorIds.length ? `(폴백 ${failedIndicatorIds.join(', ')}) ` : '') +
        `자동 수집 — ${indicatorsBlock.indicators.filter((i) => !i.failed).map((i) => `${i.id} ${i.current}(${i.obsDate})${i.fallback ? ' [직전 값]' : ''}`).join(' · ')}`,
    );
  } catch (e) {
    console.warn(`  10지표 자동 수집 실패(${e.message}) — 이전 값 유지`);
    indicatorsBlock = (prevBefore && prevBefore.indicatorsAuto) || null;
  }
  if (indicatorsBlock) data.indicatorsAuto = indicatorsBlock;

  /* 23라운드 ② — 이익축 폴백(FRED CPATAX). 수집에 실패하면 이전 파일의 값을 그대로 둔다. */
  if (profitFallbackUsed && prevBefore && prevBefore.profitFallback) {
    data.profitFallback = prevBefore.profitFallback;
    console.warn(`  profitFallback(CPATAX): FRED 일부 실패 — 직전 data/backtest.json 값 유지(${data.profitFallback.m} · score ${data.profitFallback.score})`);
  } else try {
    const fb = buildProfitFallback(macroRaw.CPATAX || [], { now: NOW, delayMonths: 2 });
    if (!fb) throw new Error('CPATAX 에서 쓸 수 있는 분기가 없다');
    data.profitFallback = fb;
    console.log(`  profitFallback CPATAX: ${fb.m} YoY ${fb.yoy}% · 가속 ${fb.accel}%p → score ${fb.score} (발표 ${fb.publishedAt} 이후 사용)`);
  } catch (e) {
    console.warn(`  이익축 폴백(CPATAX) 실패(${e.message}) — 이전 값 유지`);
    data.profitFallback = (prevBefore && prevBefore.profitFallback) || null;
  }

  // B) 검증 → 임시 파일 → 교체. 실패하면 기존 data/backtest.json 과 meta.builtAt 을 그대로 둔다.
  const prev = prevBefore;

  /* 같은 데이터면 meta.builtAt 을 유지한다 — 자동 수집 워크플로가 매일 빈 커밋을 만들지 않게. */
  if (prev) {
    const stable = (obj) => {
      const c = JSON.parse(JSON.stringify(obj));
      delete c.meta.builtAt;
      if (c.indicatorsAuto) {
        delete c.indicatorsAuto.builtAt;
        delete c.indicatorsAuto.collectedAt;
        for (const ind of c.indicatorsAuto.indicators || []) delete ind.collectedAt;
      }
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
  if (repairedBars.length) {
    console.log(`  종가 누락 보정 ${repairedBars.length}개: ${repairedBars.map((d) => `${d.symbol} ${d.date}=${d.price}(${d.source})`).join(', ')}`);
  }
  for (const [id, a] of Object.entries(data.accounts)) {
    console.log(`  ${id}: ${a.dates.length}일 ${a.start} ~ ${a.end} · ${a.keys.length}종목`);
  }

  // 시즌 분포 확인(투명성)
  const dist = {};
  for (const s of Object.values(macroBlock.seasons || {})) dist[s] = (dist[s] || 0) + 1;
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
