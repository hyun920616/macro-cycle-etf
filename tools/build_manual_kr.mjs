#!/usr/bin/env node
/**
 * tools/build_manual_kr.mjs — 한국 10지표 중 9개를 한국은행 ECOS OpenAPI 에서 자동 수집해
 * fixtures/macro-kr.json 을 갱신한다. 수출 증감률(kr-4) 1개만 수동으로 남긴다.
 *
 * 왜 만들었나
 *  - 2026-12-17 실측 대조(`한국10지표-ECOS-대조-보고.md`)에서 10개 중 9개가 ECOS 만으로 재현됨을 확인했다.
 *    (즉시 6개 + 계산 1단계 3개) 남은 1개(kr-4 수출)는 ECOS 가 한 달 늦고 개정치 때문에 어긋나 수동 유지.
 *  - 값은 자동으로 받되 **엑셀 점수행(1번 탭 실전 점수)과 국면 적합도는 바뀌지 않아야 한다**.
 *    그래서 값·점수행을 같은 실행에서 계산하고, tests/round41-kr9.test.js 가 결과를 잠근다.
 *
 * 원칙
 *  - 인증키는 코드에 넣지 않는다. ECOS_API_KEY 환경변수로만 받는다(없으면 캐시로 재생성).
 *  - 계열 선택을 코드에 못 박는다: CBSI 는 AX(원계열) — AY(계절조정) 아님 · 실업률은 I28A(원계열) 아님 I28B ·
 *    소매판매는 T3(=계절조정지수)만 발표치와 맞는다(T1 명목·T2 불변 원계열).
 *  - 발표를 기다리지 않고 미리 값을 만들지 않는다: ECOS 가 준 마지막 관측월만 쓴다(이웃 달 대체 없음).
 *  - 급변 가드: 지표 성격에 맞는 폭을 넘으면 그 지표만 반영을 멈추고 이전 값을 유지한다(화면·로그에 사유 기록).
 *  - fail-closed: 필수 자동지표 9개 중 하나라도 수집에 실패하거나 값을 계산할 수 없으면 파일을 쓰지 않고
 *    비정상 종료코드(2)로 끝난다(9/9 전량 실패 포함). 워크플로가 success 로 남아 낡은 값이 새 값처럼 보이는 일을 막는다.
 *  - kr-4 는 손대지 않는다(값·발표일·점수행 그대로).
 *
 * 사용
 *   ECOS_API_KEY=... node tools/build_manual_kr.mjs              # 캐시가 있으면 재사용
 *   ECOS_API_KEY=... node tools/build_manual_kr.mjs --refresh    # 원자료 새로 받기
 *   node tools/build_manual_kr.mjs --dry-run                     # 파일을 쓰지 않고 결과만 출력
 *   node tools/build_manual_kr.mjs --key=sample                  # 공개 sample 키(호출당 10행)로 점검
 *   node tools/build_manual_kr.mjs --strict-guard                # 가드가 걸리면 exit 1(수동 실행 점검용)
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { legacyRegimeTable } from '../engine/scoring.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'fixtures', 'macro-kr.json');
const CACHE = path.join(ROOT, 'tools', '.cache', 'ecos-kr');

const ARGV = process.argv.slice(2);
const REFRESH = ARGV.includes('--refresh');
const DRY = ARGV.includes('--dry-run');
const STRICT = ARGV.includes('--strict-guard');
const KEY_ARG = (ARGV.find((a) => a.startsWith('--key=')) || '').slice('--key='.length).trim();
const KEY = (KEY_ARG || process.env.ECOS_API_KEY || '').trim();
const SAMPLE = KEY === 'sample';
const PAGE = SAMPLE ? 10 : 500;

fs.mkdirSync(CACHE, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const signed = (x, d = 2) => (x == null ? '—' : (x > 0 ? '+' : '') + x.toFixed(d));

/* ------------------------------------------------------------------ *
 * 0. 지표 정의 — 통계표·항목 코드는 실측 대조 보고서(2026-12-17)의 값이다.
 *    lookback: 몇 달 전까지 받을지(계산에 필요한 만큼만).
 * ------------------------------------------------------------------ */

/**
 * transform
 *  'level'   : 계열값을 그대로 3개월치 사용 (지수·% 레벨)
 *  'mom'     : 지수 계열의 전월비 ×100 (소매판매 MoM)
 *  'yoy'     : 지수 계열의 전년동월비 ×100 (CPI YoY)
 *  'yoyDiff' : 레벨 계열의 전년동월 차이 (취업자 증감, 천명)
 *
 * guard
 *  'rel' : |새 값 / 이전 값 − 1| ≥ max 이면 반영 중단 (레벨 계열 — 0에서 멀다)
 *  'abs' : |새 값 − 이전 값| ≥ max 이면 반영 중단 (증감률 계열 — 0 근처에서 상대변화가 무의미)
 */
export const KR_AUTO = [
  {
    id: 'kr-1',
    stat: '901Y067',
    freq: 'M',
    items: ['I16E'],
    transform: 'level',
    dp: 1,
    lookback: 5,
    derive: '선행지수 순환변동치',
    autoSource: '한국은행 ECOS 901Y067/I16E (선행지수 순환변동치, 2020=100)',
    autoItem: { stat: '901Y067', freq: 'M', item1: 'I16E', item2: null, series: '선행종합지수 순환변동치' },
    ecosPage: 'https://ecos.bok.or.kr/#/searchStat/detail/?statCode=901Y067',
    releaseType: 'industry',
    guard: { mode: 'rel', max: 0.4 },
    sane: { min: 80, max: 120 },
  },
  {
    id: 'kr-2',
    stat: '901Y067',
    freq: 'M',
    items: ['I16D'],
    transform: 'level',
    dp: 1,
    lookback: 5,
    derive: '동행지수 순환변동치',
    autoSource: '한국은행 ECOS 901Y067/I16D (동행지수 순환변동치, 2020=100)',
    autoItem: { stat: '901Y067', freq: 'M', item1: 'I16D', item2: null, series: '동행종합지수 순환변동치' },
    ecosPage: 'https://ecos.bok.or.kr/#/searchStat/detail/?statCode=901Y067',
    releaseType: 'industry',
    guard: { mode: 'rel', max: 0.4 },
    sane: { min: 80, max: 120 },
  },
  {
    id: 'kr-3',
    stat: '512Y013',
    freq: 'M',
    items: ['C0000', 'AX'],
    transform: 'level',
    dp: 1,
    lookback: 5,
    derive: '제조업 CBSI',
    autoSource: '한국은행 ECOS 512Y013/C0000·AX (제조업 기업심리지수실적 — 원계열)',
    autoItem: { stat: '512Y013', freq: 'M', item1: 'C0000', item2: 'AX', series: '제조업 기업심리지수실적' },
    ecosPage: 'https://ecos.bok.or.kr/#/searchStat/detail/?statCode=512Y013',
    releaseType: 'cbsi',
    guard: { mode: 'rel', max: 0.4 },
    sane: { min: 50, max: 150 },
  },
  {
    id: 'kr-5',
    stat: '200Y102',
    freq: 'Q',
    items: ['10111'],
    transform: 'level',
    dp: 1,
    lookback: 5,
    derive: '실질 GDP QoQ',
    autoSource: '한국은행 ECOS 200Y102/10111 (실질 GDP 계절조정 전기비, %)',
    autoItem: { stat: '200Y102', freq: 'Q', item1: '10111', item2: null, series: '실질 국내총생산 전기비' },
    ecosPage: 'https://ecos.bok.or.kr/#/searchStat/detail/?statCode=200Y102',
    releaseType: 'gdp',
    guard: { mode: 'abs', max: 3.0 },
    sane: { min: -15, max: 15 },
  },
  {
    id: 'kr-6',
    stat: '901Y100',
    freq: 'M',
    items: ['G0', 'T3'],
    transform: 'mom',
    dp: 1,
    lookback: 9,
    derive: '소매판매 MoM',
    autoSource: '한국은행 ECOS 901Y100/G0·T3 (소매판매액지수 총지수 계절조정, 2020=100) 전월비 계산',
    autoItem: { stat: '901Y100', freq: 'M', item1: 'G0', item2: 'T3', series: '소매판매액지수 총지수(계절조정)' },
    ecosPage: 'https://ecos.bok.or.kr/#/searchStat/detail/?statCode=901Y100',
    releaseType: 'industry',
    /* 계절조정 계열의 전월비 — 월별 변동이 커서 상대 ±40% 는 늘 걸린다. 절대 %p 로 막는다. */
    guard: { mode: 'abs', max: 15.0 },
    sane: { min: -40, max: 40 },
  },
  {
    id: 'kr-7',
    stat: '901Y027',
    freq: 'M',
    items: ['I61BC', 'I28A'],
    transform: 'level',
    dp: 1,
    lookback: 5,
    derive: '실업률(원계열)',
    autoSource: '한국은행 ECOS 901Y027/I61BC·I28A (실업률 — 원계열, %)',
    autoItem: { stat: '901Y027', freq: 'M', item1: 'I61BC', item2: 'I28A', series: '실업률(원계열)' },
    ecosPage: 'https://ecos.bok.or.kr/#/searchStat/detail/?statCode=901Y027',
    releaseType: 'employment',
    guard: { mode: 'rel', max: 0.4 },
    sane: { min: 0, max: 15 },
  },
  {
    id: 'kr-8',
    stat: '901Y027',
    freq: 'M',
    items: ['I61BA', 'I28A'],
    transform: 'yoyDiff',
    dp: 0,
    lookback: 17,
    derive: '취업자 증감(전년동월)',
    autoSource: '한국은행 ECOS 901Y027/I61BA·I28A (취업자 — 원계열, 천명)의 전년동월 차이',
    autoItem: { stat: '901Y027', freq: 'M', item1: 'I61BA', item2: 'I28A', series: '취업자(원계열, 천명)' },
    ecosPage: 'https://ecos.bok.or.kr/#/searchStat/detail/?statCode=901Y027',
    releaseType: 'employment',
    /* ECOS 취업자 수준값이 천명 정수로 반올림돼 있어 차이는 ±1천명 오차가 날 수 있다(보고서 §3). */
    guard: { mode: 'abs', max: 500 },
    sane: { min: -2000, max: 2000 },
  },
  {
    id: 'kr-9',
    stat: '901Y009',
    freq: 'M',
    items: ['0'],
    transform: 'yoy',
    dp: 1,
    lookback: 17,
    derive: 'CPI YoY',
    autoSource: '한국은행 ECOS 901Y009/0 (소비자물가지수 총지수, 2020=100) 전년동월비 계산',
    autoItem: { stat: '901Y009', freq: 'M', item1: '0', item2: null, series: '소비자물가지수 총지수' },
    ecosPage: 'https://ecos.bok.or.kr/#/searchStat/detail/?statCode=901Y009',
    releaseType: 'cpi',
    guard: { mode: 'abs', max: 3.0 },
    sane: { min: -10, max: 30 },
  },
  {
    id: 'kr-10',
    stat: '722Y001',
    freq: 'M',
    items: ['0101000'],
    transform: 'level',
    dp: 2,
    lookback: 5,
    derive: '기준금리',
    autoSource: '한국은행 ECOS 722Y001/0101000 (한국은행 기준금리, 월말값)',
    autoItem: { stat: '722Y001', freq: 'M', item1: '0101000', item2: null, series: '한국은행 기준금리' },
    ecosPage: 'https://ecos.bok.or.kr/#/searchStat/detail/?statCode=722Y001',
    releaseType: 'bok',
    guard: { mode: 'abs', max: 2.0 },
    sane: { min: 0, max: 15 },
    /* 기준월을 '결정일'로 적기 위해 일별 계열에서 마지막 변경일을 찾는다(실패하면 월말). */
    dailyStat: { stat: '722Y001', freq: 'D', items: ['0101000'] },
  },
];

/** 수동 유지 — 수출 증감률(kr-4). ECOS 는 한 달 늦고 개정치 때문에 관세청 확정치와 어긋난다(보고서 §4). */
export const KR_MANUAL_IDS = ['kr-4'];

/**
 * 수집 결과 판정 — 필수 자동지표 중 하나라도 실패하면 fail-closed.
 *  2027-01-01 16:12Z 실행에서 9개가 모두 'fetch failed' 로 실패했는데도 파일이 바뀌었다는 이유로 워크플로가 success 였다.
 *  수집 실패는 '새 값 없음'이 아니라 '실패'다. 하나라도 실패하면 이번 실행은 값을 쓰지 않고 실패로 끝낸다.
 */
export function collectionVerdict({ failedIds = [], total = KR_AUTO.length } = {}) {
  const failed = [...new Set(failedIds)].filter(Boolean);
  return {
    ok: failed.length === 0,
    failed,
    total,
    allFailed: total > 0 && failed.length === total,
    reason: failed.length ? `필수 자동지표 수집 실패 ${failed.length}/${total} (${failed.join(', ')})` : null,
  };
}

/* ------------------------------------------------------------------ *
 * 0-b. 수집 상태 별도 기록 (2027-01-02 P1)
 *   한국 지표 하나가 실패해도 미국 시세·번들·K-Live 는 계속 갱신한다. 이 스크립트는 여전히 fail-closed(exit 2)로
 *   끝나지만, 실패 사실과 마지막 성공 시각을 data/kr-auto-status.json 에 따로 남겨 워크플로가 마지막에 실행을
 *   실패로 표시하고 화면·요약이 '가격 성공 시각'과 '한국 지표 성공 시각'을 구분할 수 있게 한다.
 *   기존 fixtures/macro-kr.json 은 실패한 실행에서 한 바이트도 바꾸지 않는다.
 * ------------------------------------------------------------------ */

export const KR_STATUS_REL = 'data/kr-auto-status.json';

/** 수집 상태 레코드 — 실패해도 직전 성공 시각(lastSuccessAt)을 지운 채 덮지 않는다. */
export function buildKrStatus({ nowIso, verdict, prevStatus = null } = {}) {
  const ok = Boolean(verdict && verdict.ok);
  const prevOk = prevStatus && prevStatus.ok === true ? prevStatus.lastSuccessAt ?? null : prevStatus?.lastSuccessAt ?? null;
  return {
    kind: 'kr-auto-status',
    version: 1,
    status: ok ? 'ok' : 'failed',
    ok,
    at: nowIso,
    lastAttemptAt: nowIso,
    lastSuccessAt: ok ? nowIso : prevOk,
    failedIds: ok ? [] : verdict.failed,
    total: verdict ? verdict.total : KR_AUTO.length,
    reason: ok ? null : verdict.reason,
    keptPrevious: !ok,
    note: ok ? '한국 9지표 자동 수집 성공' : '한국 9지표 자동 수집 실패 — fixtures/macro-kr.json 기존 값 유지(마지막 성공 시각 보존)',
  };
}

function krStatusPath() {
  return process.env.KR_STATUS_PATH ? path.resolve(process.env.KR_STATUS_PATH) : path.join(ROOT, KR_STATUS_REL);
}
export function readKrStatus(file) {
  try {
    return JSON.parse(fs.readFileSync(file || krStatusPath(), 'utf8'));
  } catch {
    return null;
  }
}
function writeKrStatus(record) {
  if (DRY) return null;
  /* 시험·일반 실행이 저장소의 상태 파일을 건드리지 않게, 워크플로 단계가 켜는 KR_STATUS_WRITE=1 이나 --write-status 일 때만 쓴다.
   * (작업 전체 env 인 MCS_RUN_LOG 를 쓰면 CI 시험이 자식 프로세스로 상속해 실패 상태를 덮어쓴다.) */
  if (!(process.env.KR_STATUS_WRITE === '1' || ARGV.includes('--write-status'))) return null;
  const file = krStatusPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(record, null, 1)}\n`);
  fs.renameSync(tmp, file);
  return file;
}

/* ------------------------------------------------------------------ *
 * 1. ECOS 호출 — sample 키는 호출당 10행이라 행 번호로 나눠 받는다.
 * ------------------------------------------------------------------ */

export function ecosUrl({ stat, freq, start, end, items }, key, from, to) {
  const extra = items.filter((x) => x != null && x !== '').join('/');
  return `https://ecos.bok.or.kr/api/StatisticSearch/${key}/json/kr/${from}/${to}/${stat}/${freq}/${start}/${end}/${extra}/`;
}

export function parseEcos(text) {
  const json = JSON.parse(text);
  const body = json && json.StatisticSearch;
  if (!body || !Array.isArray(body.row)) {
    const msg = json && json.RESULT ? `${json.RESULT.CODE} ${json.RESULT.MESSAGE}` : '응답 형식 오류';
    const e = new Error(String(msg).replace(/\s+/g, ' ').slice(0, 160));
    e.ecosEmpty = true;
    throw e;
  }
  return body.row
    .map((r) => ({ m: normalizeTime(r.TIME), v: Number(r.DATA_VALUE) }))
    .filter((r) => Number.isFinite(r.v));
}

/** ECOS TIME → 'YYYY-MM'(월) · 'YYYYQn'(분기) · 'YYYY-MM-DD'(일) */
export function normalizeTime(t) {
  const s = String(t);
  if (/^\d{4}Q[1-4]$/.test(s)) return s;
  if (/^\d{6}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}`;
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  return s;
}

async function httpText(url, { tries = 4 } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'macro-cycle-etf/1.0 (build_manual_kr)' } });
      if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      lastErr = e;
      await sleep(700 * (i + 1));
    }
  }
  throw lastErr;
}

/** 한 통계표·항목 조합의 원자료. 파일 캐시(tools/.cache/ecos-kr)가 있으면 키 없이도 재생성된다. */
export async function fetchSeries(def, { start, end, key = KEY, refresh = REFRESH, cacheDir = CACHE, stat = def.stat, freq = def.freq, items = def.items } = {}) {
  const tag = `${stat}_${freq}_${items.filter(Boolean).join('-')}_${start}_${end}`;
  const file = path.join(cacheDir, `${tag}.json`);
  if (!refresh && fs.existsSync(file)) {
    const cached = JSON.parse(fs.readFileSync(file, 'utf8'));
    return cached.map((r) => ({ m: normalizeTime(r.m), v: Number(r.v) }));
  }
  if (!key) throw new Error('ECOS_API_KEY 없음(캐시도 없음)');
  const rows = [];
  let from = 1;
  for (let guard = 0; guard < 200; guard += 1) {
    const to = from + PAGE - 1;
    const text = await httpText(ecosUrl({ stat, freq, start, end, items }, key, from, to));
    const page = parseEcos(text);
    rows.push(...page);
    if (page.length < PAGE) break;
    from = to + 1;
    await sleep(SAMPLE ? 80 : 60);
  }
  if (!rows.length) throw new Error(`ECOS ${stat}/${items.join('/')}: 값이 비었다`);
  /* 같은 시점이 두 번 오는 경우(표 구조) 마지막 값을 쓴다. */
  const uniq = new Map();
  for (const r of rows) uniq.set(normalizeTime(r.m), r.v);
  const out = [...uniq].map(([m, v]) => ({ m, v })).sort((a, b) => (a.m < b.m ? -1 : a.m > b.m ? 1 : 0));
  fs.writeFileSync(file, JSON.stringify(out));
  return out;
}

/* ------------------------------------------------------------------ *
 * 2. 달력 도우미
 * ------------------------------------------------------------------ */

const pad = (n) => String(n).padStart(2, '0');
const isQuarterKey = (m) => /^\d{4}Q[1-4]$/.test(String(m));

/** 'YYYY-MM' 또는 'YYYYQn' → {y, m} (분기는 마지막 달) */
export function keyParts(k) {
  if (isQuarterKey(k)) {
    const y = Number(k.slice(0, 4));
    const q = Number(k.slice(5));
    return { y, m: q * 3 };
  }
  const [y, m] = String(k).split('-').map(Number);
  return { y, m };
}

export function lastDayOf(y, m) {
  return `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
}

/** 관측 시점 키 → 기준일(월별=월말, 분기=분기말) */
export function obsDateOf(k) {
  const { y, m } = keyParts(k);
  return lastDayOf(y, m);
}

export function monthKey(d) {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}
export function monthAddKey(k, n) {
  const { y, m } = keyParts(k);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}
/** 분기 키에 n분기 더하기 */
export function quarterAddKey(k, n) {
  const y = Number(k.slice(0, 4));
  const q = Number(k.slice(5));
  const total = y * 4 + (q - 1) + n;
  return `${Math.floor(total / 4)}Q${(total % 4) + 1}`;
}
function monthDiff(a, b) {
  const A = keyParts(a);
  const B = keyParts(b);
  return (A.y - B.y) * 12 + (A.m - B.m);
}

/* ------------------------------------------------------------------ *
 * 3. 값 계산
 * ------------------------------------------------------------------ */

/** 원자료 → 시점별 파생값(전월비·전년동월비·전년동월차이). */
export function deriveSeries(rows, transform) {
  const map = new Map(rows.map((r) => [String(r.m), r.v]));
  const keys = [...map.keys()].sort();
  const out = new Map();
  const step = (k, n) => (isQuarterKey(k) ? quarterAddKey(k, n) : monthAddKey(k, n));
  const yearStep = (k) => (isQuarterKey(k) ? quarterAddKey(k, -4) : monthAddKey(k, -12));
  for (const k of keys) {
    const v = map.get(k);
    if (transform === 'level') {
      out.set(k, v);
    } else if (transform === 'mom') {
      const prev = map.get(step(k, -1));
      if (prev) out.set(k, round((v / prev - 1) * 100, 4));
    } else if (transform === 'yoy') {
      const base = map.get(yearStep(k));
      if (base) out.set(k, round((v / base - 1) * 100, 4));
    } else if (transform === 'yoyDiff') {
      const base = map.get(yearStep(k));
      if (base != null) out.set(k, round(v - base, 4));
    } else {
      throw new Error(`알 수 없는 transform: ${transform}`);
    }
  }
  return { derived: out, raw: map, keys };
}

/** 마지막 3개 시점의 값 → { current, prior, prior2, obsKey, months } */
export function lastThree(derived) {
  const keys = [...derived.keys()].sort();
  if (keys.length < 1) return null;
  const obsKey = keys[keys.length - 1];
  return {
    obsKey,
    months: keys.slice(-3).reverse(),
    current: derived.get(keys[keys.length - 1]),
    prior: keys.length >= 2 ? derived.get(keys[keys.length - 2]) : null,
    prior2: keys.length >= 3 ? derived.get(keys[keys.length - 3]) : null,
  };
}

/** 한 지표의 후보 값(반영 전). everything is null-safe. */
export function candidateOf(def, rows) {
  const { derived } = deriveSeries(rows, def.transform);
  const t = lastThree(derived);
  if (!t) return null;
  const current = round(t.current, def.dp);
  const prior = round(t.prior, def.dp);
  const prior2 = round(t.prior2, def.dp);
  return {
    id: def.id,
    obsKey: t.obsKey,
    months: t.months,
    obsDate: obsDateOf(t.obsKey),
    current,
    prior,
    prior2,
    change: current != null && prior != null ? round(current - prior, def.dp === 0 ? 0 : 2) : null,
  };
}

/* ------------------------------------------------------------------ *
 * 4. 가드 — 성격에 맞는 폭을 넘으면 그 지표만 반영 중단
 * ------------------------------------------------------------------ */

export function checkGuard(def, prevInd, cand) {
  if (!cand) return { ok: false, reason: '값을 계산할 수 없다(관측치 없음)' };
  if (cand.current == null) return { ok: false, reason: '기준월 값이 비었다' };
  if (def.sane && (cand.current < def.sane.min || cand.current > def.sane.max)) {
    return { ok: false, reason: `상식 범위 밖(${cand.current} ∉ ${def.sane.min}~${def.sane.max})` };
  }
  const old = prevInd ? prevInd.current : null;
  if (old == null || !Number.isFinite(old)) return { ok: true, reason: null };
  /* 같은 관측월이면 새 값이 아니라 같은 발표분(개정) — 가드 대상이 아니다. */
  const prevObsKey = prevObsKeyOf(def, prevInd);
  if (prevObsKey && prevObsKey === cand.obsKey) return { ok: true, reason: null };
  const g = def.guard || { mode: 'rel', max: 0.4 };
  if (g.mode === 'rel') {
    if (old === 0) return { ok: true, reason: null };
    const rel = Math.abs(cand.current / old - 1);
    if (rel >= g.max) {
      return { ok: false, reason: `급변 가드(상대 ±${Math.round(g.max * 100)}%) — 이전 ${old} → 후보 ${cand.current}` };
    }
  } else {
    const delta = Math.abs(cand.current - old);
    if (delta >= g.max) {
      return { ok: false, reason: `급변 가드(절대 ${g.max}) — 이전 ${old} → 후보 ${cand.current}` };
    }
  }
  return { ok: true, reason: null };
}

export function obsKeyOfDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso));
  if (!m) return null;
  return `${Number(m[1])}-${pad(Number(m[2]))}`;
}

/** 이전 픽스처의 obsDate → 그 지표 주기의 관측 키(분기 지표는 분기 키로). */
export function prevObsKeyOf(def, prevInd) {
  const k = prevInd && prevInd.obsDate ? obsKeyOfDate(prevInd.obsDate) : null;
  if (!k) return null;
  if (def.freq !== 'Q') return k;
  const q = Math.ceil(Number(k.slice(5, 7)) / 3);
  return `${k.slice(0, 4)}Q${q}`;
}

/* ------------------------------------------------------------------ *
 * 5. 발표일 달력 — 공표 일정은 API 로 못 받는다(StatisticSchedule 503).
 *    · 이전 파일에 이미 사람이 확인한 발표일이 있고 관측월이 같으면 그 값을 그대로 둔다.
 *    · 관측월이 새로 바뀌면 새 발표분을 이번 실행에서 처음 본 것이므로 releaseDate = 실행일.
 *    · nextRelease 는 규칙 추정값이고 nextReleaseEstimated=true 로 표시한다.
 * ------------------------------------------------------------------ */

/** 관측월 → 그 발표분의 발표일(규칙 추정). 실제 날짜는 매달 달라질 수 있다. */
export function ruleReleaseDate(def, obsKey) {
  const { y, m } = keyParts(obsKey);
  const nextMonth = (n) => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 };
  };
  switch (def.releaseType) {
    case 'industry': {
      const a = nextMonth(1); /* 산업활동동향 — 익월 말일 08:00 */
      return lastDayOf(a.y, a.m);
    }
    case 'cbsi': {
      /* 기업경기조사 — 같은 달 20일대 후반(그 달을 조사해 그 달에 발표) */
      return `${y}-${pad(m)}-25`;
    }
    case 'employment': {
      const a = nextMonth(1); /* 고용동향 — 익월 중순 */
      return `${a.y}-${pad(a.m)}-15`;
    }
    case 'cpi': {
      const a = nextMonth(1); /* 소비자물가 — 익월 초 */
      return `${a.y}-${pad(a.m)}-02`;
    }
    case 'gdp':
      return null; /* 분기 속보·잠정 일정은 미공표 */
    case 'bok':
      return null;
    default:
      return null;
  }
}

/** 다음 관측월의 발표일 = 이번 발표분 다음 발표. */
export function ruleNextRelease(def, obsKey) {
  if (def.releaseType === 'gdp') return null;
  if (def.releaseType === 'bok') return nextBokMeeting(null);
  const next = isQuarterKey(obsKey) ? quarterAddKey(obsKey, 1) : monthAddKey(obsKey, 1);
  return ruleReleaseDate(def, next);
}

/** 금통위 연 8회 — 확인된 날짜만 표에 둔다(모르면 null). */
export const BOK_MEETINGS = ['2027-01-14'];

export function nextBokMeeting(after) {
  const list = BOK_MEETINGS.filter((d) => !after || d > after).sort();
  return list.length ? list[0] : null;
}

/** 이전 파일의 발표일을 살릴지 결정한다. */
export function releaseInfo(def, cand, prevInd, runDateISO) {
  const prevObsKey = prevObsKeyOf(def, prevInd);
  const sameMonth = Boolean(prevObsKey && prevObsKey === cand.obsKey);
  if (sameMonth && prevInd && prevInd.releaseDate) {
    /* 사람이 확인해 둔 발표일 — 그대로 둔다. 다음 발표일도 미래면 유지. */
    const keepNext = prevInd.nextRelease && prevInd.nextRelease > runDateISO;
    return {
      releaseDate: prevInd.releaseDate,
      releaseDateBasis: 'verified',
      nextRelease: keepNext ? prevInd.nextRelease : ruleNextRelease(def, cand.obsKey),
      nextReleaseEstimated: Boolean(!keepNext && (prevInd.nextRelease || ruleNextRelease(def, cand.obsKey))),
    };
  }
  if (sameMonth && prevInd && !prevInd.releaseDate) {
    /* 같은 관측월인데 발표일이 비어 있던 구멍(예: kr-6) — 규칙 추정으로 채운다. */
    const keepNext = prevInd.nextRelease && prevInd.nextRelease > runDateISO;
    return {
      releaseDate: ruleReleaseDate(def, cand.obsKey),
      releaseDateBasis: 'estimated',
      nextRelease: keepNext ? prevInd.nextRelease : ruleNextRelease(def, cand.obsKey),
      nextReleaseEstimated: Boolean(!keepNext && (prevInd.nextRelease || ruleNextRelease(def, cand.obsKey))),
    };
  }
  return {
    releaseDate: runDateISO,
    releaseDateBasis: 'observed-in-build',
    nextRelease: ruleNextRelease(def, cand.obsKey),
    nextReleaseEstimated: true,
  };
}

/* ------------------------------------------------------------------ *
 * 6. 픽스처 조립
 * ------------------------------------------------------------------ */

const NOTE_UNIT = { '%': '%', 지수: '', 천명: '천명' };

export function noteOf(def, cand, unit) {
  const monthText = cand.months.filter(Boolean).join(' / ');
  const u = NOTE_UNIT[unit] ?? '';
  const d = def.dp === 0 ? 0 : def.dp;
  const chg = cand.change == null ? '' : `(${signed(cand.change, d)}${u === '천명' ? '천명' : ''})`;
  return `${monthText} · ${def.autoSource} 자동 수집 — ${def.derive} ${cand.current}${u}${chg}.`;
}

function excelRowsFor(table, index) {
  const row = table.rows[index];
  const pick = (k) => [row.current[k]];
  const priorKey = (r) => 'prior' + r[0].toUpperCase() + r.slice(1);
  const out = {};
  for (const r of ['winter', 'spring', 'summer', 'autumn']) {
    out[r] = pick(r);
    out[priorKey(r)] = [row.prior[r]];
  }
  return out;
}

/**
 * 이전 픽스처 + 후보값 → 새 픽스처.
 * kr-4 는 이전 값을 그대로 옮기고, 나머지는 후보값으로 바꾼다(가드에 걸린 지표는 이전 값 유지).
 */
export function buildFixture({ prev, candidates, guardResults, releaseMap, runDateISO, dailyObs }) {
  const prevById = new Map(prev.indicators.map((i) => [i.id, i]));
  const indicatorOrder = prev.indicators.map((i) => i.id);
  const merged = [];
  const blocked = [];

  for (const id of indicatorOrder) {
    const old = prevById.get(id);
    if (KR_MANUAL_IDS.includes(id)) {
      merged.push({ ...old, auto: false });
      continue;
    }
    const def = KR_AUTO.find((d) => d.id === id);
    if (!def) throw new Error(`정의 없는 지표: ${id}`);
    const cand = candidates.get(id);
    const g = guardResults.get(id) || { ok: false, reason: '후보 없음' };
    if (!g.ok) {
      blocked.push({ id, label: old.label, at: runDateISO, reason: g.reason, candidate: cand || null });
      merged.push({
        ...old,
        auto: true,
        autoSource: def.autoSource,
        autoItem: def.autoItem,
        pressUrl: old.pressUrl || old.source || null,
        source: def.ecosPage,
        autoBlocked: { at: runDateISO, reason: g.reason, candidate: cand ? { current: cand.current, prior: cand.prior, prior2: cand.prior2, obsDate: cand.obsDate } : null },
      });
      continue;
    }
    const rel = releaseMap.get(id) || { releaseDate: null, releaseDateBasis: 'none', nextRelease: null, nextReleaseEstimated: true };
    const obsDate = id === 'kr-10' && dailyObs && dailyObs.get(id) ? dailyObs.get(id) : cand.obsDate;
    merged.push({
      id,
      label: old.label,
      category: old.category,
      weight: old.weight,
      unit: old.unit,
      current: cand.current,
      prior: cand.prior,
      prior2: cand.prior2,
      change: cand.change,
      source: def.ecosPage,
      pressUrl: old.pressUrl || old.source || null,
      note: noteOf(def, cand, old.unit),
      obsDate,
      releaseDate: rel.releaseDate,
      nextRelease: rel.nextRelease,
      releaseDateBasis: rel.releaseDateBasis,
      nextReleaseEstimated: Boolean(rel.nextReleaseEstimated),
      allowDays: old.allowDays,
      stale: prevObsKeyOf(def, old) === cand.obsKey ? old.stale || 'FRESH' : 'FRESH',
      auto: true,
      autoSource: def.autoSource,
      autoItem: def.autoItem,
      excelScoreRows: null,
    });
  }

  /* 엑셀 점수행 — 엔진(legacyRegimeTable)으로 다시 계산해 넣는다(손으로 맞추지 않는다). */
  const table = legacyRegimeTable('kr', merged);
  merged.forEach((ind, i) => {
    ind.excelScoreRows = excelRowsFor(table, i);
  });

  const autoCount = merged.filter((i) => i.auto).length;
  const manualCount = merged.length - autoCount;

  const out = {
    market: prev.market,
    source: prev.source,
    sheet: prev.sheet,
    weightTotal: prev.weightTotal,
    snapshot: {
      kind: `auto-${autoCount}-manual-${manualCount}`,
      collectedAt: runDateISO,
      label: `자동 ${autoCount} + 수동 ${manualCount} — 수출 증감률(kr-4)만 직접 입력`,
      note:
        `한국은행 ECOS OpenAPI 에서 ${autoCount}개 지표를 매일 자동 수집합니다(선행·동행 순환변동치, 제조업 CBSI, 실질 GDP, ` +
        `소매판매·실업률·취업자·CPI·기준금리). 수출 증감률(kr-4)은 ECOS 가 한 달 늦고 개정치 때문에 관세청 확정 발표일에 직접 넣습니다. ` +
        `발표일(releaseDate)은 확인된 값이면 그대로, 새 발표분을 이번 실행에서 처음 본 경우 실행일로 적습니다. ` +
        `다음 발표일(nextRelease)은 공표 규칙으로 계산한 추정값일 수 있고 지표별 nextReleaseEstimated 로 표시합니다.`,
    },
    indicators: merged,
    autoCollection: {
      enabled: true,
      script: 'tools/build_manual_kr.mjs',
      api: '한국은행 ECOS OpenAPI (StatisticSearch)',
      autoIds: KR_AUTO.map((d) => d.id),
      manualIds: [...KR_MANUAL_IDS],
      lastRun: runDateISO,
      blocked,
      guardRule:
        '레벨·지수 계열(kr-1·2·3·7·10)은 이전 값 대비 ±40% 이상이면, 증감률 계열(kr-5·6·8·9)은 절대 폭(3.0%p·15%p·500천명·3.0%p)을 넘으면 그 지표만 반영을 멈추고 이전 값을 유지한다(다른 지표는 정상 반영).',
      seriesSelection:
        'CBSI=AX(원계열, AY 아님) · 실업률=I28A(원계열, I28B 계절조정 아님) · 소매판매=T3(계절조정지수) · CPI=901Y009/0 총지수 · 기준금리=722Y001/0101000 월말값.',
    },
  };
  return { fixture: out, blocked, autoCount, manualCount, table };
}

/* ------------------------------------------------------------------ *
 * 7. JSON 쓰기 — 저장소 관례(2칸 들여쓰기·비ASCII 그대로·15.0 같은 표기 유지)
 * ------------------------------------------------------------------ */

export function toJsonText(obj) {
  return (
    JSON.stringify(obj, null, 2)
      .replace(/"(prior2|prior|current)": (-?\d+)(,?\n)/g, '"$1": $2.0$3')
      .replace(/"weight": (\d+)(,)/g, '"weight": $1.0$2')
      .replace(/"weightTotal": (\d+)(,)/g, '"weightTotal": $1.0$2')
      .replace(/"allowDays": (\d+)(,?\n)/g, '"allowDays": $1.0$2') + '\n'
  );
}

/* ------------------------------------------------------------------ *
 * 8. 본체
 * ------------------------------------------------------------------ */

async function collect() {
  const now = new Date();
  const todayISO = now.toISOString().slice(0, 10);
  const todayMonth = monthKey(now);
  const rowsById = new Map();
  const candidates = new Map();
  const guardResults = new Map();
  const releaseMap = new Map();
  const dailyObs = new Map();
  const prev = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  const prevById = new Map(prev.indicators.map((i) => [i.id, i]));
  /** 필수 자동지표별 수집 실패 사유 — 하나라도 있으면 main 이 fail-closed 로 끝난다. */
  const fetchErrors = new Map();

  for (const def of KR_AUTO) {
    const startKey = def.freq === 'Q' ? quarterAddKey(quarterOf(todayMonth), -def.lookback) : monthAddKey(todayMonth, -def.lookback);
    const start = def.freq === 'Q' ? startKey : startKey.replace('-', '');
    const end = def.freq === 'Q' ? quarterOf(todayMonth) : todayMonth.replace('-', '');
    let rows = [];
    try {
      rows = await fetchSeries(def, { start, end });
      console.log(`  ECOS ${def.stat}/${def.items.join('·')}: ${rows.length}건 (${rows[0]?.m} ~ ${rows[rows.length - 1]?.m})`);
    } catch (e) {
      const err = `수집 실패: ${e.message}`;
      console.warn(`  ${def.id} ${err} — 이전 값 유지`);
      fetchErrors.set(def.id, err);
      guardResults.set(def.id, { ok: false, reason: err });
      continue;
    }
    rowsById.set(def.id, rows);
    const cand = candidateOf(def, rows);
    if (!cand) {
      const err = '수집 실패: 값을 계산할 수 없다(관측치 없음)';
      console.warn(`  ${def.id} ${err} — 이전 값 유지`);
      fetchErrors.set(def.id, err);
      guardResults.set(def.id, { ok: false, reason: err });
      continue;
    }
    candidates.set(def.id, cand);
    const g = checkGuard(def, prevById.get(def.id), cand);
    guardResults.set(def.id, g);
    if (!g.ok) console.warn(`  ${def.id} 반영 중단 — ${g.reason}`);
    if (g.ok && cand) releaseMap.set(def.id, releaseInfo(def, cand, prevById.get(def.id), todayISO));

    /* 기준금리 — 결정일을 obsDate 로 적는다(일별 계열에서 마지막 변경일). */
    if (def.dailyStat && g.ok && cand) {
      try {
        const mStart = `${cand.obsKey.replace('-', '')}01`;
        const mEnd = `${cand.obsKey.replace('-', '')}${pad(new Date(Date.UTC(Number(cand.obsKey.slice(0, 4)), Number(cand.obsKey.slice(5, 7)), 0)).getUTCDate())}`;
        const daily = await fetchSeries(def, { start: mStart, end: mEnd, ...def.dailyStat });
        const priorVal = cand.prior;
        const changed = daily.filter((r) => priorVal == null || r.v !== priorVal).sort((a, b) => (a.m < b.m ? -1 : 1));
        if (changed.length) {
          dailyObs.set(def.id, changed[0].m);
        }
      } catch (e) {
        console.warn(`  kr-10 결정일 조회 실패(${e.message}) — 월말로 적는다`);
      }
    }
  }

  return { now, todayISO, candidates, guardResults, releaseMap, dailyObs, prev, rowsById, fetchErrors };
}

function quarterOf(monthK) {
  const [y, m] = monthK.split('-').map(Number);
  return `${y}Q${Math.ceil(m / 3)}`;
}

async function main() {
  if (!KEY) console.warn('ECOS_API_KEY 없음 — tools/.cache/ecos-kr 캐시로만 재생성합니다(만료된 캐시면 실패).');
  const ctx = await collect();
  /* 완전성 증명(fail-closed) — 9/9 전량 실패도, 필수 하나 실패도 '성공'으로 남기지 않는다. 파일도 쓰지 않는다. */
  const verdict = collectionVerdict({ failedIds: [...ctx.fetchErrors.keys()], total: KR_AUTO.length });
  const prevStatus = readKrStatus();
  if (!verdict.ok) {
    console.error(`\n${verdict.reason}${verdict.allFailed ? ' — 전량 실패' : ''} · 이전 fixtures/macro-kr.json 을 그대로 두고 실패로 끝냅니다(fail-closed).`);
    for (const [id, msg] of ctx.fetchErrors) {
      console.error(`  · ${id} ${msg}`);
      console.error(`::error::${id} ${msg}`);
    }
    const status = buildKrStatus({ nowIso: new Date().toISOString(), verdict, prevStatus });
    writeKrStatus(status);
    console.error(`::error::한국 지표 수집 실패 — 기존 값 유지(fixtures/macro-kr.json 그대로). 시세·번들·K-Live 는 계속 진행하고, 워크플로가 마지막에 실행 결과를 실패로 표시합니다.`);
    process.exit(2);
  }
  const built = buildFixture({
    prev: ctx.prev,
    candidates: ctx.candidates,
    guardResults: ctx.guardResults,
    releaseMap: ctx.releaseMap,
    runDateISO: ctx.todayISO,
    dailyObs: ctx.dailyObs,
  });

  /* 점수 불변 확인 — 1번 탭 실전 점수행이 엔진 계산과 어긋나면 쓰지 않는다. */
  const problems = [];
  for (const [i, ind] of built.fixture.indicators.entries()) {
    const row = built.table.rows[i];
    for (const r of ['winter', 'spring', 'summer', 'autumn']) {
      if (ind.excelScoreRows[r][0] !== row.current[r]) problems.push(`${ind.id} ${r} 점수행 불일치`);
      const p = 'prior' + r[0].toUpperCase() + r.slice(1);
      if (ind.excelScoreRows[p][0] !== row.prior[r]) problems.push(`${ind.id} ${p} 점수행 불일치`);
    }
    if (ind.current == null || ind.prior == null) problems.push(`${ind.id} 값 결측(current/prior)`);
  }
  const fit = built.table.fitness.current;
  console.log(
    `\n국면 적합도: 겨울 ${fit.winter.toFixed(2)} · 봄 ${fit.spring.toFixed(2)} · 여름 ${fit.summer.toFixed(2)} · 가을 ${fit.autumn.toFixed(2)}`,
  );
  if (built.blocked.length) {
    console.warn(`\n가드·수집 실패로 이전 값을 유지한 지표 ${built.blocked.length}개:`);
    for (const b of built.blocked) console.warn(`  · ${b.id} ${b.label} — ${b.reason}`);
    for (const b of built.blocked) console.log(`::warning::${b.id} ${b.label} — ${b.reason}`);
  }
  if (problems.length) {
    console.error('\n검증 실패 — fixtures/macro-kr.json 을 쓰지 않는다:');
    for (const p of problems.slice(0, 20)) console.error(`  · ${p}`);
    process.exit(1);
  }

  const text = toJsonText(built.fixture);
  if (DRY) {
    console.log(`\n--dry-run — 파일을 쓰지 않았습니다(${Buffer.byteLength(text)} bytes).`);
    for (const ind of built.fixture.indicators) {
      console.log(`  ${ind.id} ${ind.label}: ${ind.current} (${ind.prior}/${ind.prior2}) · obs ${ind.obsDate} · auto=${ind.auto}`);
    }
    return;
  }
  const before = fs.readFileSync(OUT, 'utf8');
  if (before === text) {
    console.log('\n변경 없음 — fixtures/macro-kr.json 그대로 둡니다.');
  } else {
    const tmp = `${OUT}.tmp`;
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, OUT);
    console.log(`\nwrote ${path.relative(ROOT, OUT)} (${(fs.statSync(OUT).size / 1024).toFixed(1)} KB) — 자동 ${built.autoCount} / 수동 ${built.manualCount}`);
  }
  /* 성공 상태 기록 — 가격 성공 시각과 따로 '한국 지표 마지막 성공 시각'을 남긴다. */
  writeKrStatus(buildKrStatus({ nowIso: new Date().toISOString(), verdict, prevStatus }));
  if (STRICT && built.blocked.length) process.exit(1);
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main().catch((e) => {
    console.error('FAILED:', e);
    process.exit(1);
  });
}

export { main as buildManualKrMain, collect as collectKrAuto };
