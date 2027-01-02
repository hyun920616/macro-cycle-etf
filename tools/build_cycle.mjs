#!/usr/bin/env node
/**
 * tools/build_cycle.mjs — '한·미 경기 사이클'(15라운드 3축 모델) 데이터를 만들어 data/cycle.json 에 쓴다.
 *
 * 원칙
 *  - 가짜·하드코딩 수치 금지. FRED 공개 CSV(미국), 한국은행 ECOS·통계청 KOSIS OpenAPI(한국)만 쓴다.
 *  - 기존 '오늘의 판단'·'간이 전략 시뮬레이션' 데이터(data/backtest.json)는 건드리지 않는다.
 *  - 인증키는 코드에 넣지 않는다. ECOS_API_KEY · KOSIS_API_KEY 환경변수로만 받는다(없으면 한국 축은 이전 값 유지/생략).
 *  - 계산은 engine/cycle.js 가 한다. 이 스크립트는 수집·정렬·저장만.
 *  - 2026-12-19 FRED 안전장치: FRED 가 HTTP 403·타임아웃으로 막히면 직전 data/cycle.json 의
 *    미국(us) 블록과 미국 의존 v26 블록을 그대로 유지하고 meta.usSource={live:false, reason} 을 남긴다.
 *    (한국 축은 ECOS·KOSIS 로 계속 갱신 · tools/lib/fred-fallback.mjs · kosis-fallback.mjs 와 같은 원칙)
 *
 * 사용
 *   ECOS_API_KEY=... KOSIS_API_KEY=... node tools/build_cycle.mjs            # 캐시 있으면 재사용
 *   ECOS_API_KEY=... KOSIS_API_KEY=... node tools/build_cycle.mjs --refresh  # 원자료 새로 받기
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { buildUsRows, buildKrRows, summarize, phasePoint, DEFENSIVE_GUIDE, CYCLE_PARAMS, rollingZ, realSideCheck } from '../engine/cycle.js';
import { CYCLE_PARAMS_V26, buildUsRowsV26, buildKrRowsV26, seasonWeights } from '../engine/cycle.js';
import { krRateMonthly, spreadMap } from './lib/kr-rates.mjs';
import { kosisFallbackKr } from './lib/kosis-fallback.mjs';
import { collectKrCoreCpi, describeAttempts, redact } from './lib/kr-core-cpi.mjs';
import { decision } from './lib/decisions.mjs';
import { fredFallbackUs } from './lib/fred-fallback.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, 'tools', '.cache', 'cycle');
const OUT = path.join(ROOT, 'data', 'cycle.json');
const REFRESH = process.argv.includes('--refresh');
const NOW = new Date();
const ECOS_KEY = (process.env.ECOS_API_KEY || '').trim();
const KOSIS_KEY = (process.env.KOSIS_API_KEY || '').trim();

fs.mkdirSync(CACHE, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getText(url, { tries = 4, withUA = false, cacheFile = null } = {}) {
  if (cacheFile && !REFRESH && fs.existsSync(cacheFile)) return fs.readFileSync(cacheFile, 'utf8');
  let lastErr;
  for (let i = 0; i < tries; i += 1) {
    try {
      const tmp = path.join(CACHE, `.tmp_${process.pid}_${i}`);
      const args = ['-sS', '--http1.1', '-m', '90'];
      if (withUA) args.push('-A', 'Mozilla/5.0');
      args.push('-o', tmp, '-w', '%{http_code}', url);
      const code = String(execFileSync('curl', args, { encoding: 'utf8' })).trim();
      if (code !== '200') throw new Error(`HTTP ${code}`);
      const text = fs.readFileSync(tmp, 'utf8');
      fs.unlinkSync(tmp);
      if (cacheFile) fs.writeFileSync(cacheFile, text);
      await sleep(200);
      return text;
    } catch (e) {
      lastErr = e;
      await sleep(1000 * (i + 1));
    }
  }
  /* curl 오류 문구에는 인증키가 든 주소가 통째로 들어온다 — 로그·data/cycle.json 으로 새지 않게 지운다. */
  throw new Error(redact(lastErr?.message ?? lastErr));
}

/* ---------------- FRED ---------------- */

async function fred(seriesId) {
  const file = path.join(CACHE, `fred_${seriesId}.csv`);
  const text = await getText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${seriesId}`, { cacheFile: file });
  if (!text.startsWith('observation_date')) throw new Error(`FRED: unexpected payload for ${seriesId}`);
  const rows = [];
  const lines = text.trim().split('\n');
  for (let i = 1; i < lines.length; i += 1) {
    const [d, v] = lines[i].split(',');
    if (!d || v == null || v === '' || v === '.') continue;
    const num = Number(v);
    if (Number.isFinite(num)) rows.push({ d: d.trim(), v: num });
  }
  if (!rows.length) throw new Error(`FRED: no rows for ${seriesId}`);
  console.log(`  FRED ${seriesId}: ${rows.length}건 (${rows[0].d} ~ ${rows[rows.length - 1].d})`);
  return rows;
}

/* ---------------- ECOS / KOSIS ---------------- */

const thisMonth = () => `${NOW.getFullYear()}${String(NOW.getMonth() + 1).padStart(2, '0')}`;

async function ecosJson(statCode, item1, start = '199001', end = null, { freq = 'M' } = {}) {
  const endMonth = end || thisMonth();
  const url = `https://ecos.bok.or.kr/api/StatisticSearch/${ECOS_KEY}/json/kr/1/1000/${statCode}/${freq}/${start}/${endMonth}/${item1}/`;
  const file = path.join(CACHE, `ecos_${statCode}_${item1}_${start}_${endMonth}.json`);
  /* 캐시가 있으면 키 없이도 같은 원자료로 재생성할 수 있다(네트워크·키가 없을 때의 재현성). */
  if (!ECOS_KEY && (REFRESH || !fs.existsSync(file))) throw new Error('ECOS_API_KEY 없음');
  return JSON.parse(await getText(url, { cacheFile: file }));
}

async function ecos(statCode, item1, start = '199001', end = null, opts = {}) {
  const json = await ecosJson(statCode, item1, start, end, opts);
  const body = json.StatisticSearch;
  if (!body || !Array.isArray(body.row)) {
    const msg = json.RESULT ? `${json.RESULT.CODE} ${json.RESULT.MESSAGE}` : '응답 형식 오류';
    throw new Error(`ECOS ${statCode}/${item1}: ${msg.replace(/\s+/g, ' ').slice(0, 120)}`);
  }
  const rows = body.row
    .map((r) => ({ m: `${String(r.TIME).slice(0, 4)}-${String(r.TIME).slice(4, 6)}`, v: Number(r.DATA_VALUE) }))
    .filter((r) => /^\d{4}-\d{2}$/.test(r.m) && Number.isFinite(r.v));
  console.log(`  ECOS ${statCode}/${item1}: ${rows.length}건 (${rows[0]?.m} ~ ${rows[rows.length - 1]?.m})`);
  return rows;
}

/** KOSIS 통계표 하나를 통째로 받는다. 어느 항목이 근원인지는 tools/lib/kr-core-cpi.mjs 가 이름으로 고른다. */
async function kosisJson(table, start = '200501') {
  const endMonth = thisMonth();
  const url =
    'https://kosis.kr/openapi/Param/statisticsParameterData.do?method=getList' +
    `&apiKey=${KOSIS_KEY}&itmId=ALL&objL1=ALL&format=json&jsonVD=Y&prdSe=M&startPrdDe=${start}&endPrdDe=${endMonth}` +
    `&orgId=101&tblId=${table}`;
  /* 옛 표의 캐시 이름은 그대로 둔다(월별 원천 스냅숏이 이 이름으로 이어진다). */
  const file = path.join(CACHE, `kosis_core_cpi_${table === 'DT_1J22007' ? '' : `${table}_`}${start}_${endMonth}.json`);
  if (!KOSIS_KEY && (REFRESH || !fs.existsSync(file))) throw new Error('KOSIS_API_KEY 없음');
  const text = await getText(url, { cacheFile: file });
  const json = JSON.parse(text);
  /* KOSIS 는 오류도 HTTP 200 으로 준다. 오류 응답을 캐시·원천 스냅숏에 남기지 않는다. */
  if (!Array.isArray(json)) fs.rmSync(file, { force: true });
  return json;
}

/**
 * D11 — 한국 국고3년(ECOS 817Y002/010200000) 일별 → 월평균.
 *  ECOS 샘플키는 10건 제한이 있어 월별(freq M) 시계열은 받을 수 없고, 일별로 받아 월평균을 낸다.
 *  캐시(tools/.cache/cycle/ecos_817Y002_...json)가 있으면 키 없이도 재사용한다.
 */
async function ecosY3Daily(year = NOW.getFullYear()) {
  const start = `${year}0101`;
  const end = `${year}12`;
  const file = path.join(CACHE, `ecos_817Y002_010200000_daily_${year}.json`);
  if (!ECOS_KEY && (REFRESH || !fs.existsSync(file))) throw new Error('ECOS_API_KEY 없음');
  const text = await getText(
    `https://ecos.bok.or.kr/api/StatisticSearch/${ECOS_KEY}/json/kr/1/1000/817Y002/D/${start}/${end}/010200000/`,
    { cacheFile: file },
  );
  const json = JSON.parse(text);
  const body = Array.isArray(json) ? json : json.StatisticSearch && json.StatisticSearch.row;
  if (!Array.isArray(body)) throw new Error('ECOS 817Y002: 응답 형식 오류(국고3년)');
  const rows = body
    .map((r) => ({ d: `${String(r.TIME).slice(0, 4)}-${String(r.TIME).slice(4, 6)}-${String(r.TIME).slice(6, 8)}`, v: Number(r.DATA_VALUE) }))
    .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.d) && Number.isFinite(r.v));
  if (!rows.length) throw new Error('ECOS 817Y002: 국고3년 값이 비었다');
  console.log(`  ECOS 817Y002(국고3년): ${rows.length}건 (${rows[0].d} ~ ${rows[rows.length - 1].d})`);
  return rows;
}

/* ---------------- 월 정리 ---------------- */

const monthOf = (d) => String(d).slice(0, 7);

function monthlyLast(rows) {
  const map = new Map();
  for (const r of rows) map.set(monthOf(r.d ?? r.m), r.v);
  return map;
}
function monthlyAvg(rows) {
  const agg = new Map();
  for (const r of rows) {
    const m = monthOf(r.d ?? r.m);
    if (!agg.has(m)) agg.set(m, []);
    agg.get(m).push(r.v);
  }
  return new Map([...agg].map(([m, xs]) => [m, xs.reduce((a, b) => a + b, 0) / xs.length]));
}
function monthsRange(from, to) {
  const out = [];
  let [y, m] = from.split('-').map(Number);
  for (;;) {
    const mk = `${y}-${String(m).padStart(2, '0')}`;
    if (mk > to) break;
    out.push(mk);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

/** 앱에 넘길 최근 구간만 남긴다(파일 크기·전송량). */
const trim = (rows) => (rows ? rows.slice(-60).map(stripRow) : null);

/** Map 에서 관측된 마지막 달과 값. */
function lastOf(map) {
  if (!map || !map.size) return null;
  const ks = [...map.keys()].sort();
  const m = ks[ks.length - 1];
  return { m, v: round(map.get(m), 3) };
}

const monthAdd = (mk, n) => {
  const [y, m] = String(mk).split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** 지정한 달의 값. 그 달이 비어 있으면 '그 달 이전의 마지막 관측'을 그 달과 함께 돌려준다(시차 대체 없음). */
function latestAt(map, mk) {
  const ks = [...map.keys()].filter((k) => k <= mk).sort();
  if (!ks.length) return null;
  const k = ks[ks.length - 1];
  return { m: k, v: map.get(k) };
}

/** 물가축(근원 CPI 3M·6M SAAR)을 지정 달 기준으로. 기준월이 비면 null(이웃 달로 대신 채우지 않는다). */
function inflationAt(map, mk) {
  const now = latestAt(map, mk);
  if (!now) return null;
  const exact = (k) => (map.has(k) ? { m: k, v: map.get(k) } : null);
  const a3 = exact(monthAdd(now.m, -3));
  const a6 = exact(monthAdd(now.m, -6));
  const a12 = exact(monthAdd(now.m, -12));
  const saar = (a, span) => (a && a.v > 0 ? (now.v / a.v) ** (12 / span) * 100 - 100 : null);
  const pi3 = saar(a3, 3);
  const pi6 = saar(a6, 6);
  return {
    m: now.m,
    v: round(now.v, 3),
    pi3: round(pi3, 2),
    pi6: round(pi6, 2),
    i: pi3 == null || pi6 == null ? null : round(pi3 - pi6, 2),
    yoy: a12 ? round((now.v / a12.v - 1) * 100, 2) : null,
  };
}

/* ---------------- 본체 ---------------- */

/** 한국 축 전체 수집 실패(2027-01-02 P1) — 직전 data/cycle.json 의 한국 값을 그대로 이어 쓴다.
 *  current·rows·reference·inflation 뿐 아니라 latest(원자료 6값: leading·exports·coreCpi·headlineCpi·baseRate·longRate)도
 *  함께 보존한다. 직전 한국 값이 없으면 빈 결과와 실패 사유만 돌려준다. */
export function krFailureFallback(prev, message) {
  const msg = redact(String(message ?? '')).slice(0, 160);
  if (!prev || !prev.kr || !prev.kr.current) {
    return {
      krRows: null, krSummary: null, krReference: null, krLatest: null, krInflation: null,
      krSource: { live: false, note: `한국 축 수집 실패: ${msg}` },
    };
  }
  const prevInflation = prev.kr.inflation ?? {
    core: { available: false, source: null, series: null, last: null, reason: '이번 빌드에서 한국 수집 실패 — 이전 값 유지(폴백 아님)' },
    headlineReference: { source: '한국은행 ECOS 901Y009/0', last: null, role: '참고 표시 전용' },
    usableForConfirm: false,
    blockedReason: 'kr_collection_failed',
    fallbackBlocked: false,
    computedThisBuild: false,
    rule: '한국 헤드라인 CPI 를 근원 CPI 변수에 넣지 않는다(로드맵 90 0단계 P0).',
  };
  return {
    krRows: prev.kr.rows,
    krSummary: prev.kr.current,
    krReference: prev.kr.reference || null,
    krLatest: prev.kr.latest ?? null,
    krInflation: { ...prevInflation, computedThisBuild: false },
    krSource: { ...(prev.meta?.krSource || {}), live: false, note: `한국 자료 수집 실패(${msg}) — 이전 값 유지` },
  };
}

async function main() {
  let prev = null;
  try {
    prev = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  } catch {
    prev = null;
  }

  console.log('1) 미국 3축 원자료 (FRED)');
  let usBlock = null;
  let usCtx = null;
  let usSource = { live: true, note: 'FRED 공개 CSV 실시간 수집 정상' };
  try {
  const [cfnai, claims, coreCpiUs, dfii5, dff, nfci, t10y3m, corePceUs, t5yifr, dgs2, indpro, rrsfs, dexkous] = [
    await fred('CFNAIMA3'),
    await fred('IC4WSA'),
    await fred('CPILFESL'),
    await fred('DFII5'),
    await fred('DFF'),
    await fred('NFCI'),
    await fred('T10Y3M'),
    /* 22라운드 — 물가 다각화(근원 PCE·5Y5Y 기대인플레) · 금리 기대경로(2년물) · 실물 폭(산업생산·실소매) */
    await fred('PCEPILFE'),
    await fred('T5YIFR'),
    await fred('DGS2'),
    await fred('INDPRO'),
    await fred('RRSFS'),
    /* 29라운드 D② — 원/달러 환율(무키 FRED DEXKOUS, 1981~현재 일별 → 월말 종가) */
    await fred('DEXKOUS'),
  ];

  const usCore = monthlyLast(coreCpiUs);
  const usCfnai = monthlyLast(cfnai);
  const usDff = monthlyAvg(dff);
  const usDfii5 = monthlyAvg(dfii5);
  const usNfci = monthlyAvg(nfci);
  const usT10y3m = monthlyAvg(t10y3m);
  const usClaims = monthlyAvg(claims);
  const usCorePce = monthlyLast(corePceUs);
  const usT5yifr = monthlyAvg(t5yifr);
  const usDgs2 = monthlyAvg(dgs2);
  const usIndpro = monthlyLast(indpro);
  const usRrsfs = monthlyLast(rrsfs);
  const usUsdkrw = monthlyLast(dexkous);

  const lastUsMonth = [usCore, usCfnai, usDfii5, usNfci].map((m) => [...m.keys()].sort().pop()).sort()[0];
  const usMonths = monthsRange('1980-01', lastUsMonth);
  const usRows = buildUsRows({
    months: usMonths,
    cfnai: usCfnai,
    claims: usClaims,
    coreCpi: usCore,
    dfii5: usDfii5,
    dff: usDff,
    nfci: usNfci,
    t10y3m: usT10y3m,
    corePce: usCorePce,
    t5yifr: usT5yifr,
    dgs2: usDgs2,
  });
  const usSummary = summarize(usRows, { label: '미국' });
  if (!usSummary) throw new Error('미국 요약을 만들 수 없다(신호 없음)');
  console.log(`  미국 현재: ${usSummary.asOf} · ${usSummary.label}(${usSummary.statusLabel}) · G ${usSummary.g} · I ${usSummary.i} · R ${usSummary.r}`);

  /* 29라운드 — 같은 원자료로 v26 통합 엔진 시계열을 병렬 산출(섀도우). 실전 비중은 건드리지 않는다. */
  const usRowsV26 = buildUsRowsV26({
    months: usMonths,
    cfnai: usCfnai,
    claims: usClaims,
    coreCpi: usCore,
    dfii5: usDfii5,
    dff: usDff,
    nfci: usNfci,
    t10y3m: usT10y3m,
    corePce: usCorePce,
    t5yifr: usT5yifr,
    dgs2: usDgs2,
  });
  const usSummaryV26 = summarize(usRowsV26, { label: '미국' });
  const usSeasonV26 = usSummaryV26 ? seasonWeights(usSummaryV26) : null;
  console.log(
    `  미국 v26(섀도우): ${usSummaryV26?.asOf} · ${usSummaryV26?.label} · G ${usSummaryV26?.g} · I ${usSummaryV26?.i} · 계절 ${usSeasonV26 ? Object.entries(usSeasonV26).map(([k, v]) => `${k} ${v}`).join(' ') : '—'}`,
  );
  usBlock = {
    months: usMonths,
    current: usSummary,
    phase: phasePoint(usSummary),
    rows: trim(usRows),
    latest: {
      cfnai: lastOf(usCfnai),
      claims: lastOf(usClaims),
      nfci: lastOf(usNfci),
      dfii5: lastOf(usDfii5),
      dff: lastOf(usDff),
      t10y3m: lastOf(usT10y3m),
      coreCpi: inflationAt(usCore, usSummary.asOf),
      corePce: inflationAt(usCorePce, usSummary.asOf),
      t5yifr: lastOf(usT5yifr),
      dgs2: lastOf(usDgs2),
    },
    /* 22라운드 ③ — 무투표 확인 카드(산업생산·실질 소매판매). 국면 점수·투표 미반영. */
    confirm: {
      indpro: { ...realSideCheck(usIndpro, { asOf: usSummary.asOf }), name: '산업생산', unit: '지수(2017=100)', source: 'FRED INDPRO' },
      rrsfs: { ...realSideCheck(usRrsfs, { asOf: usSummary.asOf }), name: '실질 소매판매', unit: '백만 달러(연율)', source: 'FRED RRSFS' },
      scope: '22라운드 합의 E — 국면 점수·투표에는 넣지 않고 실물 폭만 보여 주는 확인용입니다.',
    },
    /* 로드맵 90 0단계 — 미국 CPI/PCE 한쪽 결측도 가용 축·출처·확정 가능 여부를 값으로 남긴다. */
    inflationCoverage: {
      axes: usSummary?.inflation?.availableAxes ?? [],
      source: usSummary?.inflation?.source ?? null,
      singleSource: Boolean(usSummary?.inflation?.singleSource),
      confirmable: Boolean(usSummary?.inflation?.confirmable),
      blockedReason: usSummary?.inflation?.blockedReason ?? null,
      note: '22R D — 근원 CPI·근원 PCE 동일 비중. 한쪽이 결측이면 그 지표만 쓰고(기준 완화 없음·단일 축 표시), 둘 다 없으면 I 결측으로 새 국면 확정 불가.',
    },
    recent: usRows.slice(-13).map((r) => ({ m: r.m, season: r.season, raw: r.rawSeason, status: r.status })),
  };
  usCtx = { usRows, usRowsV26, usSummaryV26, usSeasonV26, usUsdkrw };
  } catch (e) {
    /* 2026-12-19 FRED 안전장치 — FRED 가 막히면 직전 data/cycle.json 의 미국 축을 그대로 유지한다.
     *  값을 만들지 않고 새 국면을 확정하지도 않는다. 한국 축·시세는 정상 갱신. */
    const fb = fredFallbackUs(prev, e);
    if (!fb) {
      console.error('\nFRED 수집 실패 + 직전 data/cycle.json 에 미국 축이 없다 — 기존 파일을 그대로 둔다');
      process.exit(1);
    }
    usBlock = fb.us;
    usSource = fb.source;
    usCtx = null;
    console.warn(`  FRED 실패(${usSource.reason}) — 미국 축은 직전 data/cycle.json 값 유지(새 확정 없음), v26 도 직전 블록 유지. 한국 축·시세는 정상 갱신`);
    console.warn(`  → 미국 현재: ${usBlock.current?.asOf} · ${usBlock.current?.label}(${usBlock.current?.statusLabel}) · G ${usBlock.current?.g} · I ${usBlock.current?.i}`);
  }

  console.log('2) 한국 3축 원자료 (ECOS·KOSIS)');
  let krSummary = null;
  let krRows = null;
  let krSource = null;
  let krLatest = null;
  let krReference = null;
  let krV26 = null;
  let krRatesMeta = null;
  let krInflation = null;
  let coreFailed = null;
  /** 한국 축 전체 수집 실패 — 이때는 새로 계산하지 못했으므로 v26 한국 블록도 직전 값을 유지한다(2027-01-02 P0). */
  let krCollectionFailed = false;
  try {
    const [leading, baseRate, cpiTotal, exportsV] = [
      await ecos('901Y067', 'I16E'),
      await ecos('722Y001', '0101000'),
      await ecos('901Y009', '0'),
      await ecos('901Y118', 'T002'),
    ];
    /* 근원 CPI — 원천 순서·이름 검사·실패 사유는 tools/lib/kr-core-cpi.mjs. 정의는 fixtures/decisions.json 의 krCoreCpi. */
    const coreMode = decision('krCoreCpi', { root: ROOT });
    const krCore = await collectKrCoreCpi({
      mode: coreMode,
      headlineRows: cpiTotal,
      fetchJson: { ecos: (s) => ecosJson(s.stat, s.item), kosis: (s) => kosisJson(s.table) },
    }).catch((e) => {
      /* 로드맵 90 0단계 — 근원 CPI 가 없을 때 헤드라인 CPI 로 대체하지 않는다.
       *  대체하면 물가축(I)이 '근원'이 아니게 되어 판정 근거가 바뀐다(기준 완화). I 결측 → 새 국면 확정 금지. */
      console.warn(`  한국 근원 CPI 실패 — 헤드라인 CPI 로 대체하지 않는다: ${describeAttempts(e.attempts) || redact(e.message)}`);
      coreFailed = { attempts: e.attempts ?? [], message: redact(e.message) };
      return null;
    });
    if (krCore) console.log(`  한국 근원 CPI: ${krCore.label} '${krCore.itemName}' ${krCore.rows.length}건 (${krCore.first} ~ ${krCore.last}${krCore.base ? `, ${krCore.base}=100` : ''})`);
    let longRateRows = [];
    try {
      longRateRows = await fred('IRLTLT01KRM156N');
    } catch (e) {
      console.warn(`  FRED 한국 장기금리 실패: ${e.message}`);
    }
    const norm = (rows) => new Map(rows.map((r) => [String(r.m || r.d).slice(0, 7), r.v]));
    /* 로드맵 90 0단계 — 근원 CPI(코어) 입력은 이름을 확인한 근원 계열에서만 온다. 헤드라인 총지수는
     *  **월 범위와 참고 표시에만** 쓰고 근원 변수(coreCpi)에는 넣지 않는다. */
    const coreMap = krCore ? norm(krCore.rows) : new Map();
    const cpiTotalMap = norm(cpiTotal);
    const krMonthsAll = [norm(leading), norm(baseRate), cpiTotalMap, norm(exportsV)].flatMap((m) => [...m.keys()]).sort();
    const lastKrMonth = [norm(leading), norm(baseRate), cpiTotalMap, norm(exportsV)]
      .map((m) => [...m.keys()].sort().pop())
      .sort()[0];
    const krMonths = monthsRange(krMonthsAll[0], lastKrMonth);
    krRows = buildKrRows({
      months: krMonths,
      leading: norm(leading),
      exports: norm(exportsV),
      coreCpi: coreMap,
      baseRate: norm(baseRate),
      longRate: norm(longRateRows),
    });
    krSummary = summarize(krRows, { label: '한국' });
    if (krSummary) krSummary.exportAnomaly = Boolean(krSummary.exportAxisExcluded);
    krLatest = {
      leading: lastOf(norm(leading)),
      exports: lastOf(norm(exportsV)),
      coreCpi: inflationAt(coreMap, krSummary?.asOf || lastKrMonth),
      /* 참고 전용 — 근원 변수에 넣지 않는다. */
      headlineCpi: inflationAt(cpiTotalMap, krSummary?.asOf || lastKrMonth),
      baseRate: lastOf(norm(baseRate)),
      longRate: lastOf(norm(longRateRows)),
    };
    krInflation = {
      computedThisBuild: true,
      core: krCore
        ? { available: true, source: `${krCore.provider} ${krCore.series} (${krCore.itemName})`, series: krCore.series, itemName: krCore.itemName, definition: coreMode, base: krCore.base, last: lastOf(coreMap) }
        : { available: false, source: null, series: null, itemName: null, definition: coreMode, last: null, reason: `수집 실패 — 헤드라인 CPI 로 대체하지 않는다: ${describeAttempts(coreFailed?.attempts)}` },
      attempts: krCore ? krCore.attempts : coreFailed?.attempts ?? [],
      headlineReference: {
        source: '한국은행 ECOS 901Y009/0 (소비자물가지수 총지수)',
        last: lastOf(cpiTotalMap),
        role: '참고 표시 전용 — 근원 CPI 변수에 넣지 않는다',
      },
      usableForConfirm: Boolean(krCore && krSummary?.i != null),
      blockedReason: krCore ? null : 'core_input_missing',
      fallbackBlocked: !krCore,
      rule: '한국 헤드라인 CPI 를 근원 CPI 변수에 넣지 않는다. 근원 입력이 없으면 I 를 계산하지 않고 새 국면을 확정하지 않는다(로드맵 90 0단계 P0).',
    };
    krSource = {
      stats: [
        { name: '한국은행 ECOS 901Y067/I16E', desc: '경기선행지수 순환변동치(2020=100)' },
        { name: '한국은행 ECOS 901Y118/T002', desc: '수출금액(천불) — 3개월 평균 전년동월비' },
        {
          name: krCore ? `${krCore.provider} ${krCore.series}` : '근원 CPI 없음(대체 없음)',
          desc: krCore
            ? `${krCore.itemName}(${coreMode === 'core' ? '근원' : '헤드라인 — 예전 계산 재현'}${krCore.base ? `, ${krCore.base}=100` : ''})`
            : '근원 CPI 수집 실패 — 헤드라인 CPI(ECOS 901Y009)로 대체하지 않는다. 물가축 I 는 결측이다',
        },
        { name: '한국은행 ECOS 901Y009/0', desc: '소비자물가지수 총지수(헤드라인) — 참고 표시 전용, 근원 CPI 변수에 넣지 않는다' },
        { name: '한국은행 ECOS 722Y001/0101000', desc: '기준금리(연%)' },
        { name: '한국은행 ECOS 817Y002/010200000', desc: '국고채 3년(일별) — 29R D11 참고 스프레드 · v26 krCreditSpread 기준금리' },
        { name: '한국은행 ECOS 817Y002/010300000', desc: '회사채 3년 AA-(일별) — 29R v26 krCreditSpread(2006~ 백필)' },
      ],
      longRate: longRateRows.length ? 'FRED IRLTLT01KRM156N (국고채 10년)' : null,
      live: true,
    };
    console.log(`  한국 현재: ${krSummary?.asOf} · ${krSummary?.label}(${krSummary?.statusLabel}) · G ${krSummary?.g} · I ${krSummary?.i}`);

    /* 29라운드 — v26 G_kr 4요소용: 회사채3년 AA-·국고채3년(2006~) 백필 + 원/달러.
     *  백필은 tools/lib/kr-rates.mjs(연도 캐시). 키가 있으면 월평균, 없으면 sample 키 월말값이다. */
    if (!usCtx) {
      console.warn('  v26 한국 섀도우: FRED 미국 축 폴백 중 — 직전 data/cycle.json 의 v26 블록 유지(새 계산 생략)');
    } else try {
      const corp3 = await krRateMonthly({ item: '010300000', key: ECOS_KEY, refresh: REFRESH });
      const gov3 = await krRateMonthly({ item: '010200000', key: ECOS_KEY, refresh: REFRESH });
      const krSpread = spreadMap(corp3, gov3);
      krRatesMeta = {
        corp3: { months: Object.keys(corp3.rows).length, method: corp3.method, from: corp3.from, to: corp3.to },
        gov3: { months: Object.keys(gov3.rows).length, method: gov3.method, from: gov3.from, to: gov3.to },
        spread: { months: krSpread.size },
        source: '한국은행 ECOS 817Y002/010300000(회사채 3년 AA-) − 010200000(국고채 3년)',
        note: '스프레드는 표시·경보용입니다. 29라운드 합의 D③ — 임계 1.2/1.8%p 와 비중 반영은 30라운드 검증 전까지 보류.',
      };
      const usGMap = new Map(usCtx.usRowsV26.filter((r) => r.g != null).map((r) => [r.m, r.g]));
      const lastKr = krSummary?.asOf || lastKrMonth;
      const v26Months = monthsRange('2006-01', lastKr);
      const v26Rows = buildKrRowsV26({
        months: v26Months,
        leading: norm(leading),
        exports: norm(exportsV),
        coreCpi: coreMap,
        baseRate: norm(baseRate),
        longRate: norm(longRateRows),
        usG: usGMap,
        usdkrw: usCtx.usUsdkrw,
        krCreditSpread: krSpread,
      });
      const v26Summary = summarize(v26Rows, { label: '한국' });
      krV26 = { rows: v26Rows, summary: v26Summary, season: v26Summary ? seasonWeights(v26Summary) : null };
      console.log(
        `  한국 v26(섀도우): ${v26Summary?.asOf} · ${v26Summary?.label} · G_kr ${v26Summary?.g} (v25 ${krSummary?.g}) · ` +
          `가용 ${v26Summary ? '' : ''}${v26Rows[v26Rows.length - 1]?.parts?.weightCoverage ?? '—'} · 스프레드 ${krSpread.get(lastKr) ?? '결측'}%p`,
      );
    } catch (e) {
      console.warn(`  v26 한국 신용·환율 배선 실패: ${e.message} — v26 블록은 결측으로 기록`);
    }

    /* D11 — 한국 경기 모멘텀·국고3Y 스프레드. 참고 표시 전용이고 판정식은 건드리지 않는다. */
    try {
      const y3Rows = await ecosY3Daily();
      const leadMap = norm(leading);
      const baseMap = norm(baseRate);
      const y3Map = monthlyAvg(y3Rows);
      const leadKeys = [...leadMap.keys()].sort();
      const mom = new Map();
      for (const m of leadKeys) {
        const before = monthAdd(m, -3);
        if (leadMap.has(before)) mom.set(m, leadMap.get(m) - leadMap.get(before));
      }
      const momKeys = [...mom.keys()].sort();
      const zs = rollingZ(momKeys.map((k) => mom.get(k)));
      const zBy = new Map(momKeys.map((k, i) => [k, zs[i]]));
      const lastLead = leadKeys[leadKeys.length - 1];
      const lastY3 = [...y3Map.keys()].sort().pop();
      const lastMonth = lastY3 && lastY3 > lastLead ? lastY3 : lastLead;
      const rows = monthsRange(monthAdd(lastMonth, -5), lastMonth).map((m) => {
        const y3v = y3Map.has(m) ? y3Map.get(m) : null;
        const basev = baseMap.has(m) ? baseMap.get(m) : null;
        return {
          m,
          lead: leadMap.has(m) ? round(leadMap.get(m), 3) : null,
          mom3: mom.has(m) ? round(mom.get(m), 2) : null,
          momZ: zBy.get(m) == null ? null : round(zBy.get(m), 2),
          y3: round(y3v, 2),
          base: round(basev, 2),
          spread: y3v != null && basev != null ? round(y3v - basev, 2) : null,
        };
      });
      const last = [...rows].reverse().find((r) => r.mom3 != null) || rows[rows.length - 1];
      const lastSpread = [...rows].reverse().find((r) => r.spread != null) || null;
      krReference = {
        asOf: lastLead,
        leadAsOf: last.m,
        spreadAsOf: lastSpread ? lastSpread.m : null,
        lead: { m: last.m, level: last.lead, mom3: last.mom3, momZ: last.momZ },
        spread: lastSpread
          ? { m: lastSpread.m, y3: lastSpread.y3, base: lastSpread.base, spreadPp: lastSpread.spread }
          : null,
        rows,
        scope: '참고 표시 전용 — 기존 한국 판정식(G = 0.6·Z(선행지수) + 0.4·Z(수출 YoY))은 그대로 두었습니다.',
        finding:
          '18라운드 실측: 선행지수 3개월 모멘텀을 넣어 다시 계산해도 2026-10~12 판정은 그대로였습니다(확장 강도만 약해짐). 과거 2006-01~2026-10 249개월 중 40개월(16%)에서 판정이 달랐고, 2008-04·2022-10은 위기를 더 빨리 알렸지만 2007-03~07은 위기 직전 방어를 늦췄습니다.',
        source: 'ECOS 817Y002/010200000(국고3년 일별→월평균) − ECOS 722Y001/0101000(기준금리)',
        live: true,
      };
      console.log(
        `  D11 참고: ${krReference.lead.m} 선행지수 ${krReference.lead.level} (3M ${krReference.lead.mom3}) · 국고3Y−기준금리 ${krReference.spread ? `${krReference.spread.m} ${krReference.spread.spreadPp}%p` : '결측'}`,
      );
    } catch (e) {
      console.warn(`  D11 참고 지표 실패: ${e.message}${prev?.kr?.reference ? ' — 이전 값 유지' : ''}`);
      krReference = (prev && prev.kr && prev.kr.reference) || null;
    }
  } catch (e) {
    console.warn(`  한국 축 수집 실패: ${e.message}`);
    krCollectionFailed = true;
    /* 2027-01-02 P1 — 이전 한국 값과 함께 원자료 요약(prev.kr.latest, 6개 값)도 보존한다.
     * 예전에는 latest 가 빠져 성공하던 6개 값이 한국 축 실패 때마다 사라졌다. */
    const fb = krFailureFallback(prev, e.message);
    krRows = fb.krRows;
    krSummary = fb.krSummary;
    krReference = fb.krReference;
    krLatest = fb.krLatest;
    krInflation = fb.krInflation;
    krSource = fb.krSource;
    if (krSummary) console.warn('  → 이전 data/cycle.json 의 한국 값을 그대로 쓴다');
  }

  /* 근원 CPI 를 어느 원천에서도 받지 못하면(사용자 승인 2026-12-18 B안) **새 국면을 확정하지 않고** 직전 커밋된
   *  data/cycle.json 의 한국 축(값·시리즈·확정 상태)을 그대로 유지한다(헤드라인 CPI 대체·값 생성 없음).
   *  미국 축·시세는 이 실패와 무관하게 정상 갱신된다. 실패 사유는 원천별로 남긴다(추정해서 적지 않는다). */
  if (coreFailed) {
    const fb = kosisFallbackKr(prev, coreFailed);
    if (!fb) {
      console.error('\n한국 근원 CPI 수집 실패 + 직전 data/cycle.json 에 한국 축이 없다 — 기존 파일을 그대로 둔다');
      process.exit(1);
    }
    krRows = fb.rows ?? krRows;
    krSummary = fb.current;
    krLatest = fb.latest ?? krLatest;
    krReference = fb.reference ?? krReference;
    krInflation = fb.inflation;
    krSource = fb.source;
    console.warn(`  → 한국 축은 직전 값 유지(새 확정 없음), 미국 축·시세는 갱신. 사유: ${fb.source.note}`);
    if (process.env.GITHUB_ACTIONS) console.log(`::warning::한국 근원 CPI 수집 실패 — ${describeAttempts(coreFailed.attempts)}`);
  }

  /* 앱에 넘길 최근 구간만 남긴다(파일 크기·전송량). — trim 은 모듈 상단에 있다. */
  const data = {
    meta: {
      builtAt: new Date().toISOString(),
      model:
        '15라운드 합의 — [경기흐름] × [물가] × [금리] 3축 (경기·물가로 국면, 금리·신용은 게이트) · 16~22라운드 수정 반영(물가 = 근원 CPI+PCE 동일 비중 · 기대인플레·금리 기대경로·실물 확인·소프트-하드 괴리 경보)',
      params: CYCLE_PARAMS,
      independent: '기존 오늘의 판단(10지표 4축)·간이 전략 시뮬레이션과 계산을 섞지 않는 독립 카테고리입니다.',
      vintage:
        '현재 개정된 FRED 자료로 관측월별 재계산했습니다 — 그때 발표됐던 빈티지(ALFRED)는 재현하지 않았습니다.',
      sources: {
        us: [
          { name: 'FRED CFNAIMA3', desc: '시카고연은 전미활동지수 3개월 평균' },
          { name: 'FRED IC4WSA', desc: '신규 실업수당 청구 4주 평균(주간→월평균)' },
          { name: 'FRED CPILFESL', desc: '근원 소비자물가지수(식품·에너지 제외)' },
          { name: 'FRED PCEPILFE', desc: '근원 개인소비지출 물가지수(식품·에너지 제외) — 근원 CPI와 동일 비중(22라운드 D)' },
          { name: 'FRED T5YIFR', desc: '5년 후 5년 기대인플레이션(일별→월평균) — 2.5% 상향 이탈 경보(참고)' },
          { name: 'FRED DGS2', desc: '미 국채 2년물 금리(일별→월평균) — DGS2−DFF 금리 기대경로(참고)' },
          { name: 'FRED INDPRO', desc: '산업생산 지수 — 무투표 확인 카드(판정 미반영)' },
          { name: 'FRED RRSFS', desc: '실질 소매판매 — 무투표 확인 카드(판정 미반영)' },
          { name: 'FRED DFII5', desc: '5년 물가연동국채(TIPS) 실질금리' },
          { name: 'FRED DFF', desc: '연방기금 실효금리' },
          { name: 'FRED NFCI', desc: '시카고연은 전미금융여건지수(주간→월평균)' },
          { name: 'FRED T10Y3M', desc: '10년-3개월 금리차(역전 후 재상승 게이트)' },
          { name: 'FRED DEXKOUS', desc: '원/달러 환율(일별→월말 종가) — 29R v26 한국 G_kr 환율 축(무키)' },
        ],
        kr: krSource?.stats || [],
      },
      krSource,
      usSource,
      lagNote:
        '월별 지표는 발표 시차가 있습니다(CFNAI 3~4주, 근원 CPI 약 2주, 근원 PCE 약 4주, ECOS·KOSIS 2~4주). 화면에는 국면을 정하는 G·I 와 게이트용 R·NFCI·T10Y3M 의 기준월을 각각 따로 표시합니다.',
      limitations: [
        '앱의 10지표 4축 엔진과 별개인 축약 모델입니다. 확률이 아니라 규칙 기반 판정입니다.',
        '22라운드에서 더한 근원 PCE·기대인플레이션(T5YIFR)·2년물(DGS2)·산업생산·실소매는 검증을 통과하기 전까지 화면에서 참고 등급입니다. 판정 투표권은 근원 PCE(물가 축 절반)에만 있고, 나머지는 경보·확인용입니다.',
        '현재 개정된 FRED 자료로 관측월별 재계산했습니다 — 당시 발표 빈티지(ALFRED)는 재현하지 않았습니다.',
        'Z 점수는 현재값을 뺀 직전 120개월 창(최소 60개월) 기준이라 시계열 초반부는 판정하지 않습니다.',
        '발표 공백이 있는 달은 정확한 시차 값이 없으면 그 달 판정을 보류합니다(이웃 달 값으로 대신 채우지 않습니다).',
        '한국 3축은 참고 표시입니다. 한국 ISA 비중 조정(틸트)은 백테스트 검증 전까지 0%p 로 둡니다.',
        '한국 수출금액(ECOS 901Y118)은 2026년 들어 전년 대비 크게 뛰었습니다(계열 개편 가능성). 수출 YoY 가 ±40%를 넘는 달은 수출 가중을 0으로 두고 선행지수 단독으로 계산하며, 화면에 수출 축 제외(이상치)를 표시합니다.',
        'NFCI·실질금리(R)는 경보입니다(권한 0) — 국면 판정·목표비중·주문에 쓰지 않고, 신규 확대 보류 연동은 백테스트 후 24라운드 합의 전까지 켜지 않습니다. 경보는 요약(alerts·alertHistory)과 행(row.alerts)에 남습니다.',
        '27라운드 — 한국 수출 원자료(ECOS 901Y118)는 금액(천불)만 있기에 물량·단가를 나눈 원지수는 아직 붙이지 않았습니다. 화면에는 수출금액 3개월 평균(원지수)과 내수 쪽 선행지수를 나란히 적고, 소매판매·서비스업 지수는 미연동으로 적습니다.',
        '27라운드 — NFCI 가 없는 달(한국은 구조적으로 없음)은 신용을 "완화"로 쓰지 않고 "신용 미확인(데이터 미연동)"으로 적습니다. NFCI 가 0 이면 "중립"입니다.',
        '투자 조언이 아닙니다. 실제 주문 전 호가·세금·환율을 확인하세요.',
        '29라운드 — v26 블록은 섀도우(병렬 기록)입니다. 1번 탭 실전 비중·주문은 legacy-excel 그대로이고, v26 승격은 30라운드 심사입니다.',
        '29라운드 — 회사채 3년 AA-·국고채 3년 백필은 ECOS 817Y002 일별입니다. 수집 방식(월평균/월말)은 v26.inputs.krRates 에 적습니다(sample 키는 호출당 10건 제한으로 월말값).',
      ],
    },
    us: usBlock,
    kr: krSummary
      ? {
          current: krSummary,
          phase: phasePoint(krSummary),
          rows: krRows === null ? [] : trim(krRows),
          latest: krLatest,
          inflation: krInflation,
          reference: krReference,
          live: Boolean(krSource?.live),
        }
      : null,
    /* 29라운드 — v26 통합 엔진 섀도우(실전 미적용). 30라운드 승격 심사 자료.
     *  2026-12-19 — FRED 미국 축 폴백 중에는 직전 v26 블록을 그대로 유지한다(미국 의존).
     *  2026-12-27 — 근원 CPI 를 못 받은 빌드도 같다. 빈 물가축으로 다시 계산해 60개월을 모두 결측으로 덮었던 일을 막는다. */
    v26: usCtx && !((coreFailed || krCollectionFailed) && prev?.v26)
      ? buildV26Block({ usRows: usCtx.usRows, usRowsV26: usCtx.usRowsV26, usSummaryV26: usCtx.usSummaryV26, usSeasonV26: usCtx.usSeasonV26, krRows, krV26, krRatesMeta, usdkrw: usCtx.usUsdkrw })
      : (prev && prev.v26) || null,
    guide: {
      band: 'clamp(0.25 × 목표비중, 2%p, 5%p)',
      autumn: DEFENSIVE_GUIDE.autumn,
      winter: DEFENSIVE_GUIDE.winter,
    },
  };

  /* ---- 검증: 결측·날짜 이상이면 기존 파일 유지 ---- */
  const problems = [];
  if (!data.us.current) problems.push('미국 요약 없음');
  if (!data.us.rows || data.us.rows.length < 24) problems.push('미국 월별 행이 24개 미만');
  const lastM = data.us.current?.asOf;
  if (!lastM) problems.push('미국 기준월 없음');
  else {
    const [y, m] = lastM.split('-').map(Number);
    const age = (NOW.getUTCFullYear() - y) * 12 + (NOW.getUTCMonth() + 1 - m);
    if (age > 4) problems.push(`미국 기준월이 너무 낡음(${lastM})`);
  }
  for (const r of data.us.rows || []) {
    for (const k of ['g', 'i']) if (r[k] != null && !Number.isFinite(r[k])) problems.push(`미국 ${r.m} ${k} 비정상`);
  }
  /* 로드맵 90 0단계 안전장치 — 근원 CPI 없이 한국 물가축이 계산됐다면 폴백 위반이다(빌드 중단). */
  if (data.kr && data.kr.inflation && data.kr.inflation.fallbackBlocked && data.kr.inflation.computedThisBuild !== false && data.kr.current?.i != null) {
    problems.push('한국: 근원 CPI 입력이 없는데 물가축 I 가 계산됐다(헤드라인 CPI 폴백 차단 위반)');
  }
  if (data.kr && !data.kr.inflation) problems.push('한국: inflation 가용성 블록이 없다(가용 축·확정 가능 여부 명시 필요)');
  if (problems.length) {
    console.error('\n검증 실패 — 기존 data/cycle.json 을 그대로 둔다:');
    for (const p of problems) console.error(`  · ${p}`);
    process.exit(1);
  }

  /* 값이 그대로면 생성 시각도 그대로 둔다 — 새 자료가 없는 날 200KB 파일 두 개를 다시 커밋하지 않는다.
   *  (실행 기록을 남기는 워크플로에서만. 그 밖에서는 예전처럼 매번 새 시각을 쓴다.) */
  if (process.env.MCS_RUN_LOG === '1' && prev) {
    const sameTimes = JSON.parse(JSON.stringify(data));
    sameTimes.meta.builtAt = prev.meta?.builtAt;
    if (sameTimes.v26 && prev.v26) sameTimes.v26.builtAt = prev.v26.builtAt;
    if (JSON.stringify(sameTimes) === JSON.stringify(prev)) {
      data.meta.builtAt = sameTimes.meta.builtAt;
      if (data.v26) data.v26.builtAt = sameTimes.v26.builtAt;
      console.log('값 변동 없음 — 생성 시각 유지');
    }
  }

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const tmp = `${OUT}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, OUT);
  console.log(`\nwrote ${path.relative(ROOT, OUT)} (${(fs.statSync(OUT).size / 1024).toFixed(1)} KB)`);

  /* 브라우저용 번들도 갱신 */
  try {
    execFileSync(process.execPath, [path.join(ROOT, 'tools', 'build-bundle.mjs')], { stdio: 'inherit' });
  } catch (e) {
    console.warn('build-bundle 실패:', e.message);
  }
}

/**
 * 29라운드 — v26 섀도우 블록.
 *  "legacy(15~28R 3축) vs v26 통합 엔진" 의 월별 계절 비중 차이와 결측을 남긴다.
 *  실전 비중·주문은 건드리지 않는다(appliedToTrading: false).
 */
function buildV26Block({ usRows, usRowsV26, usSummaryV26, usSeasonV26, krRows, krV26, krRatesMeta, usdkrw }) {
  const seasonKeys = ['winter', 'spring', 'summer', 'autumn'];
  const missingOf = (row, market = 'kr') => {
    const out = [];
    if (row.g == null) out.push('G');
    if (row.i == null) out.push('I');
    if (row.parts?.coreYoy == null) out.push('coreYoy');
    if (market === 'kr') {
      if (row.parts?.usG == null) out.push('usG');
      if (row.parts?.expZ == null) out.push('exports');
      if (row.parts?.fxZ == null) out.push('usdkrw');
      if (row.krCreditSpread == null && row.parts?.krCreditSpread == null) out.push('krCreditSpread');
    } else if (row.parts?.claimsSpiked == null) {
      out.push('claims');
    }
    return out;
  };

  const compare = (legacyRows, v26Rows, market = 'kr', months = 36) => {
    const legacyBy = new Map((legacyRows || []).map((r) => [r.m, r]));
    const rows = (v26Rows || [])
      .slice(-months)
      .map((r) => {
        const L = legacyBy.get(r.m) || null;
        const lw = L && L.g != null && L.i != null ? seasonWeights({ g: L.g, i: L.i }) : null;
        const vw = r.g != null && r.i != null ? seasonWeights({ g: r.g, i: r.i }) : null;
        const diffs = lw && vw ? seasonKeys.map((k) => Math.abs(lw[k] - vw[k])) : null;
        return {
          m: r.m,
          legacy: L ? { g: L.g, i: L.i, season: L.season, weights: lw } : null,
          v26: {
            g: r.g,
            i: r.i,
            season: r.season,
            weights: vw,
            pivotV26: Boolean(r.pivotV26),
            creditState: r.creditState || null,
            krCreditSpread: r.krCreditSpread ?? r.parts?.krCreditSpread ?? null,
            weightCoverage: r.parts?.weightCoverage ?? null,
          },
          maxDiffPp: diffs ? Math.round(Math.max(...diffs) * 10) / 10 : null,
          seasonChanged: Boolean(L && L.season && r.season && L.season !== r.season),
          missing: missingOf(r, market),
        };
      });
    const withDiff = rows.filter((r) => r.maxDiffPp != null);
    const changed = rows.filter((r) => r.seasonChanged);
    const last = rows[rows.length - 1] || null;
    return {
      rows,
      summary: {
        monthsCompared: rows.length,
        avgMaxDiffPp: withDiff.length ? Math.round((withDiff.reduce((s, r) => s + r.maxDiffPp, 0) / withDiff.length) * 10) / 10 : null,
        maxDiffPp: withDiff.length ? Math.max(...withDiff.map((r) => r.maxDiffPp)) : null,
        seasonChangedMonths: changed.length,
        seasonChangedPct: rows.length ? Math.round((changed.length / rows.length) * 1000) / 10 : null,
        lastSeason: last ? { legacy: last.legacy?.season || null, v26: last.v26.season || null } : null,
      },
    };
  };

  const usCmp = compare(usRows, usRowsV26, 'us');
  const krCmp = krV26 ? compare(krRows, krV26.rows, 'kr') : null;
  const lastUs = usRowsV26[usRowsV26.length - 1] || null;
  const lastKr = krV26 ? krV26.rows[krV26.rows.length - 1] || null : null;

  return {
    mode: 'shadow-only',
    appliedToTrading: false,
    engine: 'unified-v26',
    params: CYCLE_PARAMS_V26,
    builtAt: new Date().toISOString(),
    summary:
      '29라운드 5자 만장일치 A~J에 따라 v26 통합 엔진을 **병렬 기록만** 합니다. 1번 탭 실전 비중·주문 엔진은 legacy-excel 그대로이고, 승격은 30라운드 심사입니다.',
    us: {
      current: usSummaryV26,
      season: usSeasonV26,
      rows: usRowsV26.slice(-60).map((r) => ({
        m: r.m,
        g: r.g,
        i: r.i,
        season: r.season,
        status: r.status || null,
        pivotV26: Boolean(r.pivotV26),
        creditState: r.creditState || null,
        missing: missingOf(r, 'us'),
      })),
      compare: usCmp,
    },
    kr: krV26
      ? {
          current: krV26.summary,
          season: krV26.season,
          rows: krV26.rows.slice(-60).map((r) => ({
            m: r.m,
            g: r.g,
            i: r.i,
            season: r.season,
            status: r.status || null,
            creditState: r.creditState || null,
            krCreditSpread: r.krCreditSpread ?? null,
            weightCoverage: r.parts?.weightCoverage ?? null,
            parts: {
              usG: r.parts?.usG ?? null,
              leadMomZ: r.parts?.leadMomZ ?? null,
              expZ: r.parts?.expZ ?? null,
              fxZ: r.parts?.fxZ ?? null,
            },
            missing: missingOf(r),
          })),
          compare: krCmp,
        }
      : null,
    inputs: {
      usdkrw: lastOf(usdkrw),
      krRates: krRatesMeta,
      note: 'USD/KRW 는 FRED DEXKOUS(무키) 일별 → 월말 종가. 국고·회사채는 ECOS 817Y002 일별 → 월별.',
    },
    missing: {
      us: lastUs ? missingOf(lastUs, 'us') : ['no-rows'],
      kr: lastKr ? missingOf(lastKr, 'kr') : ['no-rows'],
      note: '비어 있는 축은 0(중립)으로 대신 채우지 않습니다 — G_kr 은 가용 가중치 50% 이상일 때만 산출됩니다.',
    },
  };
}

function stripRow(r) {
  const pick = (v) => (v == null ? null : v);
  return {
    m: r.m,
    g: pick(r.g),
    dG: pick(r.dG),
    i: pick(r.i),
    r: pick(r.r),
    nfci: pick(r.nfci),
    pivot: Boolean(r.pivot),
    /* 23라운드 ① — 경보(권한 0). 판정은 바꾸지 않고 데이터에 이력만 남긴다. */
    alerts: Array.isArray(r.alerts) ? r.alerts : [],
    exportAxisExcluded: Boolean(r.exportAxisExcluded),
    /* 27라운드 C — 연속 제외 개월수·실제 적용 가중치 · 27라운드 A — 신용축 상태 */
    exportExcludedMonths: Number(r.exportExcludedMonths) || 0,
    exportAppliedWeights: r.exportAppliedWeights || null,
    creditState: r.creditState || null,
    ref: r.ref || null,
    sideSince: r.sideSince || null,
    gSide: r.gSide || null,
    iSide: r.iSide || null,
    rawSeason: r.rawSeason || null,
    season: r.season || null,
    status: r.status || null,
    candidate: r.candidate || null,
    streak: r.streak || 0,
    inflationConflict: Boolean(r.inflationConflict),
    parts: r.parts || {},
  };
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main().catch((e) => {
    console.error('FAILED:', e);
    process.exit(1);
  });
}

export { main as buildCycleMain };
