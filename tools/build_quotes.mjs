#!/usr/bin/env node
/**
 * tools/build_quotes.mjs — D-1 (v45 3-2) 주문표 기준가용 **비수정 종가(unadjusted close)** 수집.
 *
 * 왜 따로 만드나
 *  - data/backtest.json 의 종가는 배당 재투자 **수정종가(adjclose)** 라 주문 호가로 쓰면 값이 어긋난다
 *    (예: SGOV 수정종가 89.5 vs 실제 호가 100.x). 엔진 입력(수정종가)은 그대로 두고,
 *    주문표(presetRowsFor)의 기준가로만 쓸 비수정 종가를 data/quotes.json 에 따로 모은다.
 *  - Yahoo Finance chart API 의 indicators.quote[0].close 가 분할·배당 조정 전 종가다.
 *
 * 안전장치
 *  - 확정 봉만 쓴다: tools/lib/backtest-guard.mjs 의 confirmedRows (한국 15:30·미국 16:00 현지 마감 + 15분).
 *  - 계좌 안 모든 종목의 마지막 확정일이 같아야 한다(섞인 날짜로 주문표를 만들지 않는다).
 *  - **시장이 다르면 기준일이 달라도 된다.** 예전에는 미국·한국 기준일이 하루라도 다르면 파일 전체를 버렸다.
 *    한국 장 마감 뒤 실행(16:30 KST)에서는 미국이 늘 하루 전이고, 12/31 처럼 한쪽만 쉬는 날에도 다르다.
 *    그래서 하루 두 번 중 한 번은 갱신이 원천적으로 불가능했다. 이제 계좌마다 date·market 을 따로 적는다.
 *  - 한 계좌가 실패하면 그 계좌만 이전 값을 유지하고(carried) 나머지는 갱신한다. 기준일이 뒤로 가는 갱신은 계좌별로 거부한다.
 *  - 값이 이전 파일과 같으면 다시 쓰지 않는다(builtAt 도 유지 — 불필요한 커밋 방지).
 *  - 실패해도 워크플로를 깨지 않는다: 기존 data/quotes.json 을 그대로 두고 ::warning:: + exit 0.
 *    (D-1 수집은 주문표 기준가 보강 단계라, 실패해도 backtest.json·나머지 자동 수집은 계속 간다.)
 *
 * 사용
 *   node tools/build_quotes.mjs            # 받아서 data/quotes.json 생성
 *   node tools/build_quotes.mjs --refresh  # (같은 동작 — 별도 캐시 없음)
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { confirmedRows, marketOfSymbol } from './lib/backtest-guard.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'data', 'quotes.json');
const UA = 'Mozilla/5.0';
const NOW = new Date();
/** 시장별 기준일(한국·미국 마감 시차)으로 허용하는 최대 차이(일). 휴장이 겹쳐도 7일을 넘지 않아야 한다. */
export const MAX_ACCOUNT_DATE_SPREAD_DAYS = 7;

/** 계좌별 비수정 종가가 필요한 티커(종목키 → Yahoo 심볼). us-direct CORE 는 티커 선택(VOO/VTI)이라 coreTickers 로. */
export const QUOTE_SYMBOLS = {
  'us-direct': {
    market: 'XNYS',
    currency: 'USD',
    keys: {
      XLK: 'XLK',
      XLY: 'XLY',
      XLI: 'XLI',
      XLF: 'XLF',
      XLV: 'XLV',
      XLP: 'XLP',
      XLU: 'XLU',
      SGOV: 'SGOV',
      IEF: 'IEF',
      TLT: 'TLT',
      GLD: 'GLD',
    },
    coreTickers: { VOO: 'VOO', VTI: 'VTI' },
  },
  'us-isa': {
    market: 'XKRX',
    currency: 'KRW',
    keys: {
      379800: '379800.KS',
      463680: '463680.KS',
      453660: '453660.KS',
      200030: '200030.KS',
      453650: '453650.KS',
      453640: '453640.KS',
      453630: '453630.KS',
      463640: '463640.KS',
      '0048J0': '0048J0.KS',
      '0091C0': '0091C0.KS',
      484790: '484790.KS',
      '0064K0': '0064K0.KS',
    },
  },
  'kospi-isa': {
    market: 'XKRX',
    currency: 'KRW',
    keys: {
      '069500': '069500.KS',
      '091160': '091160.KS',
      266390: '266390.KS',
      '091180': '091180.KS',
      '091170': '091170.KS',
      102970: '102970.KS',
      117680: '117680.KS',
      266420: '266420.KS',
      266410: '266410.KS',
      279530: '279530.KS',
      423160: '423160.KS',
      114260: '114260.KS',
    },
  },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function curlText(url, tries = 3) {
  let lastErr;
  for (let i = 0; i < tries; i += 1) {
    try {
      const out = execFileSync('curl', ['-sS', '--http1.1', '-m', '60', '-A', UA, url], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      });
      return out;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

/** Yahoo chart API → 비수정 종가 확정 봉 [{d, c}]. */
export async function fetchUnadjustedClose(symbol, { now = NOW, fetcher = curlText } = {}) {
  const period2 = Math.floor(now.getTime() / 1000) + 86400;
  const url =
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}` +
    `?period1=${Math.floor(now.getTime() / 1000) - 40 * 86400}&period2=${period2}&interval=1d&events=div%2Csplits`;
  const text = fetcher(url);
  const json = JSON.parse(text);
  const res = json?.chart?.result?.[0];
  if (!res || !Array.isArray(res.timestamp)) throw new Error(`Yahoo: no result for ${symbol}`);
  const quote = res.indicators?.quote?.[0] || {};
  const closes = quote.close || [];
  const tz = res.meta?.exchangeTimezoneName || 'UTC';
  const dateOf = (t) => {
    const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
    return fmt.format(new Date(t * 1000));
  };
  const rows = [];
  for (let i = 0; i < res.timestamp.length; i += 1) {
    const c = Number(closes[i]);
    if (Number.isFinite(c) && c > 0) rows.push({ d: dateOf(res.timestamp[i]), c });
  }
  const market = marketOfSymbol(symbol);
  const { rows: confirmed } = confirmedRows(rows, { market, now });
  if (!confirmed.length) throw new Error(`Yahoo: 확정된 비수정 종가 봉이 없다 ${symbol}`);
  const last = confirmed[confirmed.length - 1];
  return { symbol, date: last.d, close: Math.round(last.c * 100) / 100, currency: res.meta?.currency || null };
}

/** 한 계좌의 기준가를 모아 검증한다. 하나라도 없거나 날짜가 섞이면 throw. */
export function assembleAccount(id, spec, bySymbol) {
  const prices = {};
  const dates = new Map();
  const take = (label, sym) => {
    const q = bySymbol.get(sym);
    if (!q || q.error) throw new Error(`${label}: ${sym} 수집 실패${q?.error ? ` — ${q.error}` : ''}`);
    if (!dates.has(q.date)) dates.set(q.date, sym);
    return q.close;
  };
  for (const [key, sym] of Object.entries(spec.keys)) prices[key] = take(`${id}/${key}`, sym);
  const out = { market: spec.market, currency: spec.currency, date: null, prices };
  if (spec.coreTickers) {
    out.coreTickers = {};
    for (const [ticker, sym] of Object.entries(spec.coreTickers)) out.coreTickers[ticker] = take(`${id}/CORE ${ticker}`, sym);
  }
  if (dates.size !== 1) throw new Error(`${id}: 종목별 마지막 확정일이 다르다 (${[...dates].map(([d, s]) => `${s} ${d}`).join(', ')})`);
  out.date = [...dates.keys()][0];
  return out;
}

/**
 * 모든 계좌를 모은다. 계좌별로 독립이라 한쪽 실패가 다른 쪽을 막지 않는다.
 * @param {object|null} [o.prev] 이전 data/quotes.json — 실패한 계좌와 기준일이 뒤로 간 계좌는 이 값을 유지한다
 */
export async function buildQuotes({ now = NOW, fetcher = curlText, prev = null, pauseMs = 120 } = {}) {
  const bySymbol = new Map();
  const syms = [];
  for (const spec of Object.values(QUOTE_SYMBOLS)) syms.push(...Object.values(spec.keys), ...Object.values(spec.coreTickers || {}));
  for (const s of [...new Set(syms)]) {
    try {
      bySymbol.set(s, await fetchUnadjustedClose(s, { now, fetcher }));
    } catch (e) {
      bySymbol.set(s, { error: String(e?.message ?? e).split('\n')[0].slice(0, 160) });
    }
    if (pauseMs) await sleep(pauseMs);
  }
  const accounts = {};
  const failed = [];
  for (const [id, spec] of Object.entries(QUOTE_SYMBOLS)) {
    const before = prev?.accounts?.[id] ?? null;
    try {
      const next = assembleAccount(id, spec, bySymbol);
      if (before?.date && next.date < before.date) throw new Error(`${id}: 기준일이 뒤로 갔다 (${next.date} < ${before.date})`);
      accounts[id] = next;
    } catch (e) {
      failed.push({ account: id, reason: e.message, keptDate: before?.date ?? null });
      if (before) accounts[id] = before;
    }
  }
  if (!Object.keys(accounts).length || failed.length === Object.keys(QUOTE_SYMBOLS).length) {
    throw new Error(failed.map((f) => f.reason).join(' / '));
  }
  /* 2026-12-27 — 시장별 기준일을 개별로 허용한다.
   *  한국(15:30 KST 마감)과 미국(16:00 ET 마감)은 마감 시각이 달라 같은 실행에서 기준일이 다를 수 있다
   *  (예: 16:30 KST 수집 → 한국은 오늘, 미국은 어제). 대신 이번에 새로 받은 계좌끼리 7일 넘게 벌어지면 거부한다.
   *  수집에 실패해 이전 값을 유지한 계좌는 failedAccounts 에 사유와 함께 남기고, 화면 신선도 판정이 그 계좌만 막는다. */
  const accountDates = Object.fromEntries(Object.entries(accounts).map(([id, a]) => [id, a.date]));
  const fresh = Object.keys(accounts).filter((id) => !failed.some((f) => f.account === id)).map((id) => accountDates[id]).sort();
  const spreadDays = Math.round((Date.parse(`${fresh.at(-1)}T00:00:00Z`) - Date.parse(`${fresh[0]}T00:00:00Z`)) / 86400000);
  if (!(spreadDays >= 0) || spreadDays > MAX_ACCOUNT_DATE_SPREAD_DAYS) {
    throw new Error(`시장별 기준일 차이가 너무 크다 (${spreadDays}일: ${JSON.stringify(accountDates)}) — 오래된 자료가 섞였다`);
  }
  return {
    kind: 'unadjusted-close-quotes',
    schemaVersion: 1,
    asOf: Object.values(accountDates).sort().at(-1),
    asOfByAccount: accountDates,
    ...(failed.length ? { failedAccounts: failed } : {}),
    builtAt: now.toISOString(),
    source: {
      name: 'Yahoo Finance chart API v8 — 비수정 종가 (indicators.quote.close, 분할·배당 조정 전)',
      rule: '확정 봉만: 한국 15:30·미국 16:00 현지 마감 + 15분 (tools/lib/backtest-guard.mjs confirmedRows)',
      note: '주문표(presetRowsFor)의 기준가 전용. 엔진 입력 data/backtest.json(수정종가)과 분리한다.',
    },
    accounts,
  };
}

/** 이전 파일과 비교 — 같으면 다시 쓰지 않는다(builtAt 유지). */
function sameAsPrevious(next, prevText) {
  try {
    const prev = JSON.parse(prevText);
    const strip = (o) => JSON.stringify({ asOf: o.asOf, asOfByAccount: o.asOfByAccount ?? null, failed: o.failedAccounts ?? null, accounts: o.accounts });
    return prev && prev.kind === next.kind && strip(prev) === strip(next);
  } catch {
    return false;
  }
}

async function main() {
  let prevText = null;
  let prev = null;
  try {
    prevText = fs.readFileSync(OUT, 'utf8');
    prev = JSON.parse(prevText);
  } catch {
    prev = null;
  }
  try {
    const next = await buildQuotes({ now: NOW, prev });
    for (const f of next.failedAccounts ?? []) console.warn(`::warning::기준가 수집 일부 실패 — ${f.reason} · ${f.keptDate ? `이전 값(${f.keptDate}) 유지` : '이전 값 없음'}`);
    const label = Object.entries(next.asOfByAccount).map(([id, d]) => `${id} ${d}`).join(' · ');
    if (prevText && sameAsPrevious(next, prevText)) {
      console.log(`data/quotes.json 변경 없음 (${label}) — 기존 파일 유지`);
      return;
    }
    const tmp = `${OUT}.tmp_${process.pid}`;
    fs.writeFileSync(tmp, `${JSON.stringify(next, null, 1)}\n`);
    JSON.parse(fs.readFileSync(tmp, 'utf8')); // 파싱 확인 후 교체
    fs.renameSync(tmp, OUT);
    console.log(`wrote data/quotes.json (${label}, ${Object.keys(next.accounts).length}계좌)`);
  } catch (e) {
    console.warn(`::warning::data/quotes.json 수집 실패 — 기존 파일 유지: ${e && e.message ? e.message : e}`);
    /* 실패해도 워크플로를 멈추지 않는다 — 기존 data/quotes.json 이 그대로 쓰이고, 화면의 신선도 게이트가 낡은 기준가를 막는다. */
  }
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (invokedDirectly) main();
