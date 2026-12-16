#!/usr/bin/env node
/**
 * tools/lib/kr-rates.mjs — 한국은행 ECOS 817Y002(시장금리, 일별)에서
 *  국고채 3년(010200000) · 회사채 3년 AA-(010300000) 월별 값을 만든다.
 *
 * 29라운드 합의 C — 회사채 스프레드(krCreditSpread = 회사채3Y − 국고3Y) 2006~2026 백필용.
 *
 * 두 경로
 *  1) ECOS_API_KEY 가 있으면: 연도 단위로 일별 원자료(최대 1,000건/호출)를 받아 **월평균**.
 *     (운영 경로 — GitHub Actions Secrets 의 키)
 *  2) 키가 없으면 sample 키로 **월말값**만 받는다. sample 키는 호출당 10건 제한이라
 *     연도 단위 수집이 불가능하고, 월말 10일 창을 한 달에 한 번씩 받아 마지막 관측을 쓴다.
 *     → 두 경로의 산출 방식이 다르므로 결과 파일에 method 를 남기고 화면·문서에 그대로 적는다.
 *
 * 캐시: tools/.cache/cycle/ecos_817Y002_<item>_monthly_<fromYear>.json
 *  { item, from, to, method, builtAt, rows: { 'YYYY-MM': 3.42 } }
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const CACHE = path.join(ROOT, 'tools', '.cache', 'cycle');
const SAMPLE_KEY = 'sample';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function curlJson(url, { tries = 4 } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i += 1) {
    try {
      const out = execFileSync('curl', ['-sS', '--http1.1', '-m', '45', url], { encoding: 'utf8' });
      const json = JSON.parse(out);
      return json;
    } catch (e) {
      lastErr = e;
      sleep(600 * (i + 1));
    }
  }
  throw lastErr;
}

const pad = (n) => String(n).padStart(2, '0');
const lastDayOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/**
 * ECOS 817Y002 한 구간 조회. rows: [{d:'YYYY-MM-DD', v:Number}]
 * sample 키의 10건 제한(ERROR-301)이면 err.code = 'SAMPLE_LIMIT' 로 던진다.
 */
function ecosDaily(key, item, start, end, count = 1000) {
  const url = `https://ecos.bok.or.kr/api/StatisticSearch/${key}/json/kr/1/${count}/817Y002/D/${start}/${end}/${item}/`;
  const json = curlJson(url);
  const body = json.StatisticSearch;
  if (!body || !Array.isArray(body.row)) {
    const msg = json.RESULT ? `${json.RESULT.CODE} ${json.RESULT.MESSAGE}` : '응답 형식 오류';
    const err = new Error(`ECOS ${item} ${start}~${end}: ${String(msg).replace(/\s+/g, ' ').slice(0, 120)}`);
    if (/ERROR-301/.test(String(msg))) err.code = 'SAMPLE_LIMIT';
    throw err;
  }
  return body.row
    .map((r) => ({ d: `${String(r.TIME).slice(0, 4)}-${String(r.TIME).slice(4, 6)}-${String(r.TIME).slice(6, 8)}`, v: Number(r.DATA_VALUE) }))
    .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.d) && Number.isFinite(r.v));
}

/** (2) sample 키 경로 — 한 달에 한 번, 월말 10일 창에서 마지막 관측. */
async function monthEndFromSample(item, year) {
  const out = {};
  for (let m = 1; m <= 12; m += 1) {
    const endDay = lastDayOf(year, m);
    let got = null;
    for (let widen = 0; widen <= 2 && !got; widen += 1) {
      const end = `${year}${pad(m)}${pad(endDay)}`;
      const startObj = new Date(Date.UTC(year, m - 1, endDay - widen * 7 - 9));
      const start = `${startObj.getUTCFullYear()}${pad(startObj.getUTCMonth() + 1)}${pad(startObj.getUTCDate())}`;
      try {
        const rows = await ecosDaily(SAMPLE_KEY, item, start, end, 10);
        if (rows.length) got = rows[rows.length - 1];
      } catch (e) {
        if (e.code === 'SAMPLE_LIMIT') throw e;
      }
      await sleep(90);
    }
    if (got) out[`${year}-${pad(m)}`] = got.v;
  }
  return out;
}

/** (1) 실제 키 경로 — 연도 단위 일별 수집 후 월평균. */
async function monthlyAvgFromKey(key, item, year) {
  const agg = new Map();
  const rows = ecosDaily(key, item, `${year}0101`, `${year}1231`, 1000);
  for (const r of rows) {
    const mk = r.d.slice(0, 7);
    if (!agg.has(mk)) agg.set(mk, []);
    agg.get(mk).push(r.v);
  }
  const out = {};
  for (const [mk, xs] of [...agg].sort()) out[mk] = Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 1000) / 1000;
  return out;
}

/**
 * @param {object} o
 * @param {string} o.item    '010200000'(국고3년) | '010300000'(회사채3년 AA-)
 * @param {number} o.fromYear 기본 2006
 * @param {number} o.toYear   기본 올해
 * @param {string} o.key      ECOS_API_KEY (없으면 sample)
 * @param {boolean} o.refresh 캐시 무시
 * @returns {Promise<{item:string, from:number, to:number, method:string, builtAt:string, rows:Record<string,number>}>}
 */
export async function krRateMonthly({ item, fromYear = 2006, toYear = new Date().getFullYear(), key = '', refresh = false }) {
  fs.mkdirSync(CACHE, { recursive: true });
  const file = path.join(CACHE, `ecos_817Y002_${item}_monthly_${fromYear}.json`);
  if (!refresh && fs.existsSync(file)) {
    try {
      const cached = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (cached && cached.rows && Object.keys(cached.rows).length) return cached;
    } catch {
      /* 깨진 캐시는 무시하고 새로 받는다 */
    }
  }

  const useKey = Boolean(key && key !== SAMPLE_KEY);
  const method = useKey
    ? '월평균 (ECOS 817Y002/D 연도별 수집, 키 사용)'
    : '월말값 (ECOS sample 키 — 호출당 10건 제한이라 월말 10일 창의 마지막 관측)';
  const rows = {};
  const yearFile = (y) => path.join(CACHE, `ecos_817Y002_${item}_monthly_${y}.json`);

  for (let y = fromYear; y <= toYear; y += 1) {
    /* 연도 단위 캐시 — 중간에 중단돼도 이어서 받는다(월 250회 × 2계열 재수집 방지). */
    if (!refresh && fs.existsSync(yearFile(y))) {
      const part = JSON.parse(fs.readFileSync(yearFile(y), 'utf8'));
      if (part && part.rows) {
        Object.assign(rows, part.rows);
        continue;
      }
    }
    const part = useKey ? await monthlyAvgFromKey(key, item, y) : await monthEndFromSample(item, y);
    Object.assign(rows, part);
    fs.writeFileSync(yearFile(y), JSON.stringify({ item, year: y, method, rows: part }));
    console.log(`  ECOS ${item} ${y}: ${Object.keys(part).length}개월 (${useKey ? '월평균' : '월말'})`);
    await sleep(120);
  }

  const out = { item, from: fromYear, to: toYear, method, builtAt: new Date().toISOString(), rows };
  fs.writeFileSync(file, JSON.stringify(out));
  return out;
}

/** 두 금리 시계열의 스프레드(%p) — 겹치는 달만. */
export function spreadMap(corp, gov) {
  const m = new Map();
  for (const [k, v] of Object.entries(corp?.rows || {})) {
    const g = gov?.rows?.[k];
    if (typeof v === 'number' && typeof g === 'number') m.set(k, Math.round((v - g) * 1000) / 1000);
  }
  return m;
}
