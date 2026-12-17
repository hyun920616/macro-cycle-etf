#!/usr/bin/env node
/**
 * tools/vintage_coverage.mjs — 로드맵 90 · 1단계(1A) 빈티지 커버리지 실측
 *
 * 목적
 *  - build_cycle.mjs / fixtures/macro-{us,kr}.json 이 쓰는 미국·한국 거시지표를 목록화하고,
 *    미국은 ALFRED 빈티지(발표 시점 값) 제공 범위와 "최근 10년(120개월) 최초 공표일 복원 가능 여부"를,
 *    한국은 ECOS·KOSIS·관세청의 개정(revision)·최초 공표일 제공 한계와 실제 분모 기준 가용률을 잰다.
 *
 * 원칙
 *  - 없는 것을 있는 것처럼 적지 않는다. 확인하지 못한 항목은 unverified 로 남기고 이유를 적는다.
 *  - 수치를 하드코딩하지 않는다. 빈티지 날짜는 ALFRED 공개 다운로드 페이지(또는 FRED API)에서 실제로 받아 센다.
 *  - 이 스크립트는 data/cycle.json·backtest.json·원장 파일을 읽지도 쓰지도 않는다(측정 전용, 새 파일 하나만 쓴다).
 *
 * 빈티지 원천
 *  1) FRED_API_KEY 가 있으면 FRED API `series/vintagedates` (권위 있는 전체 빈티지 목록).
 *  2) 키가 없으면 ALFRED 공개 다운로드 페이지 `https://alfred.stlouisfed.org/series/downloaddata?seid=SID`
 *     의 빈티지 선택 목록(HTML <option value="YYYY-MM-DD">)을 파싱한다. 2026-12-17 실측으로 이 페이지는
 *     키 없이 200 으로 응답하고 시리즈별 빈티지 날짜 전체를 담고 있다(예: DFF 5,187개).
 *     다만 이 경로는 "날짜 목록"만 준다 — 빈티지별 **값**은 API 키가 있어야 받는다(1A 보고서에 명시).
 *
 * 사용
 *   node tools/vintage_coverage.mjs                 # 캐시(tools/.cache/alfred) 있으면 재사용
 *   node tools/vintage_coverage.mjs --refresh       # ALFRED 페이지 새로 받기
 *   FRED_API_KEY=... node tools/vintage_coverage.mjs --refresh   # FRED API 로 빈티지 목록
 *   node tools/vintage_coverage.mjs --print         # 결과를 표준출력으로만(파일 안 씀)
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, 'tools', '.cache', 'alfred');
const CYCLE_CACHE = path.join(ROOT, 'tools', '.cache', 'cycle');
const OUT = path.join(ROOT, 'data', 'macro-vintage-coverage.json');
const REFRESH = process.argv.includes('--refresh');
const PRINT_ONLY = process.argv.includes('--print');
const FRED_KEY = (process.env.FRED_API_KEY || '').trim();

/** 미국 시리즈 목록 — build_cycle.mjs 가 실제로 받는 것 + fixtures/macro-us.json 이 FRED 를 인용하는 것. */
export const US_SERIES = [
  { id: 'CFNAIMA3', freq: 'M', desc: '시카고연은 전미활동지수 3개월 평균', used: '경기 G(0.60)' },
  { id: 'IC4WSA', freq: 'W', desc: '신규 실업수당 청구 4주 평균(주간→월평균)', used: '경기 G(0.40)' },
  { id: 'CPILFESL', freq: 'M', desc: '근원 소비자물가지수(식품·에너지 제외)', used: '물가 I(0.50)' },
  { id: 'PCEPILFE', freq: 'M', desc: '근원 개인소비지출 물가지수', used: '물가 I(0.50)' },
  { id: 'CPIAUCSL', freq: 'M', desc: '소비자물가지수 총지수(헤드라인)', used: '현재 미사용 — 로드맵 원문에 함께 거론된 대조군' },
  { id: 'PCEPI', freq: 'M', desc: '개인소비지출 물가지수 총지수(헤드라인)', used: '현재 미사용 — 로드맵 원문에 함께 거론된 대조군' },
  { id: 'DFII5', freq: 'D', desc: '5년 물가연동국채(TIPS) 실질금리', used: '게이트 R' },
  { id: 'DFF', freq: 'D', desc: '연방기금 실효금리', used: '게이트 R' },
  { id: 'NFCI', freq: 'W', desc: '시카고연은 전미금융여건지수', used: '게이트 R·경보' },
  { id: 'T10Y3M', freq: 'D', desc: '10년-3개월 금리차', used: '게이트 R' },
  { id: 'T5YIFR', freq: 'D', desc: '5년 후 5년 기대인플레이션', used: '참고(경보)' },
  { id: 'DGS2', freq: 'D', desc: '미 국채 2년물 금리', used: '참고(금리 기대경로)' },
  { id: 'INDPRO', freq: 'M', desc: '산업생산 지수', used: '확인 카드(판정 미반영)' },
  { id: 'RRSFS', freq: 'M', desc: '실질 소매판매', used: '확인 카드(판정 미반영)' },
  { id: 'DEXKOUS', freq: 'D', desc: '원/달러 환율', used: 'v26 한국 G_kr 환율 축' },
  { id: 'IRLTLT01KRM156N', freq: 'M', desc: '한국 장기금리(국고채 10년, OECD)', used: '한국 G 장기금리' },
  { id: 'T10Y2Y', freq: 'D', desc: '10년-2년 금리차', used: '10지표 us-9(fixtures)' },
  { id: 'BAMLH0A0HYM2', freq: 'D', desc: '미국 하이일드 OAS', used: '10지표 us-10(fixtures)' },
];

/** 한국 시리즈 — ECOS·KOSIS·FRED. vintageAvailable=false 근거는 report 의 kr.evidence. */
export const KR_SERIES = [
  { id: 'ECOS 901Y067/I16E', org: '한국은행 ECOS', desc: '선행종합지수 순환변동치', used: '한국 G(0.60)', cache: 'ecos_901Y067_I16E_199001_209912.json', reader: 'ecos' },
  { id: 'ECOS 901Y118/T002', org: '한국은행 ECOS', desc: '수출금액(천불)', used: '한국 G(0.40)', cache: 'ecos_901Y118_T002_199001_209912.json', reader: 'ecos' },
  { id: 'ECOS 901Y009/0', org: '한국은행 ECOS', desc: '소비자물가지수 총지수(헤드라인)', used: '참고 표시 전용', cache: 'ecos_901Y009_0_199001_209912.json', reader: 'ecos' },
  { id: 'KOSIS DT_1J22007/QA', org: '국가데이터처 KOSIS', desc: '농산물·석유류제외 소비자물가지수(근원)', used: '한국 I', cache: 'kosis_core_cpi_200501_209912.json', reader: 'kosis' },
  { id: 'ECOS 722Y001/0101000', org: '한국은행 ECOS', desc: '기준금리', used: '한국 금리', cache: 'ecos_722Y001_0101000_199001_209912.json', reader: 'ecos' },
  { id: 'ECOS 817Y002/010200000', org: '한국은행 ECOS', desc: '국고채 3년(일별→월별)', used: 'v26 krCreditSpread·참고', pattern: 'ecos_817Y002_010200000_monthly_*.json', reader: 'ratemonthly' },
  { id: 'ECOS 817Y002/010300000', org: '한국은행 ECOS', desc: '회사채 3년 AA-(일별→월별)', used: 'v26 krCreditSpread', pattern: 'ecos_817Y002_010300000_monthly_*.json', reader: 'ratemonthly' },
  { id: 'FRED IRLTLT01KRM156N', org: 'FRED(OECD)', desc: '한국 장기금리(국고채 10년)', used: '한국 G 장기금리', cache: 'fred_IRLTLT01KRM156N.csv', reader: 'fredcsv' },
];

/* ---------------- 순수 함수(테스트 대상) ---------------- */

/** YYYY-MM 목록(포함). */
export function monthsInWindow(startMk, endMk) {
  const out = [];
  let [y, m] = String(startMk).split('-').map(Number);
  const [ey, em] = String(endMk).split('-').map(Number);
  for (;;) {
    const mk = `${y}-${String(m).padStart(2, '0')}`;
    if (mk > `${ey}-${String(em).padStart(2, '0')}`) break;
    out.push(mk);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/** YYYY-MM 의 마지막 날(UTC). */
export function monthEndISO(mk) {
  const [y, m] = String(mk).split('-').map(Number);
  const d = new Date(Date.UTC(y, m, 0));
  return d.toISOString().slice(0, 10);
}

const dayMs = 86400000;
export function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / dayMs);
}

/** ALFRED 공개 다운로드 페이지 HTML → 빈티지 날짜 배열(오름차순·중복 제거). */
export function parseAlfredVintageHtml(html) {
  const block = /id="form_selected_vintage_dates"[\s\S]*?<\/select>/i.exec(html);
  if (!block) return [];
  const seen = new Set();
  const re = /value="(\d{4}-\d{2}-\d{2})"/g;
  let m;
  while ((m = re.exec(block[0]))) seen.add(m[1]);
  return [...seen].sort();
}

/** FRED API series/vintagedates 응답(JSON) → 빈티지 날짜 배열. */
export function parseFredVintageJson(text) {
  const json = JSON.parse(text);
  const list = Array.isArray(json.vintage_dates) ? json.vintage_dates : [];
  return [...new Set(list.map(String))].sort();
}

/**
 * 시리즈별 공표 지연 상한을 데이터에서 유도한다.
 *  월 M 말일 → 그 달 첫 빈티지까지의 지연을 모아 중앙값 + pad(기본 10일).
 *  시리즈마다 공표 주기가 달라(CPI 약 2주, PCE 약 4주) 고정 45일을 쓰면
 *  '한 달 건너뛴 공표'를 정상으로 오인한다. clamp [1, 45] 로 감싼다.
 */
export function deriveLagCap(vintages, startMk, endMk, { padDays = 10, clampMin = 1, clampMax = 45 } = {}) {
  const vs = [...new Set(vintages)].sort();
  const lags = [];
  for (const mk of monthsInWindow(startMk, endMk)) {
    const end = monthEndISO(mk);
    const v = vs.find((x) => x > end);
    if (v) lags.push(daysBetween(end, v));
  }
  if (!lags.length) return clampMax;
  const sorted = [...lags].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  return Math.min(clampMax, Math.max(clampMin, median + padDays));
}

/**
 * 월별 "최초 공표일 복원 가능" 계산.
 *  창 안의 각 월 M 에 대해, M 말일 이후 maxLagDays 안에 빈티지가 하나라도 있으면
 *  그 달의 최초 공표값을 그 빈티지에서 읽을 수 있다고 본다(=복원 가능).
 *  빈티지 날짜는 그 시리즈가 **새 값을 내놓은 날**이므로, 첫 발표를 담은 빈티지가 곧 최초 공표본이다.
 *  maxLagDays 기본 45일 — 월별 지표의 공표 지연(2~4주)보다 넉넉하되, 한 달을 건너뛴 공표는
 *  다른 달로 새지 않게 잡은 값이다. 지연에 민감한지 보려면 sensitivity 로 30/45/60/75 를 함께 본다.
 */
export function coverageForWindow({ vintages, startMk, endMk, maxLagDays = 45, deriveCap = false }) {
  const months = monthsInWindow(startMk, endMk);
  const vs = [...new Set(vintages)].sort();
  const cap = deriveCap ? deriveLagCap(vs, startMk, endMk, { clampMax: maxLagDays }) : maxLagDays;
  const missing = [];
  const firstReleaseBy = {};
  for (const mk of months) {
    const end = monthEndISO(mk);
    const hit = vs.find((v) => v > end && daysBetween(end, v) <= cap);
    if (hit) firstReleaseBy[mk] = hit;
    else missing.push(mk);
  }
  const reconstructed = months.length - missing.length;
  const coveragePct = months.length ? Math.round((reconstructed / months.length) * 1000) / 10 : 0;
  const inWindow = vs.filter((v) => {
    const mk = v.slice(0, 7);
    return mk >= startMk && mk <= endMk;
  });
  let maxGapDays = null;
  for (let i = 1; i < inWindow.length; i += 1) {
    const gap = daysBetween(inWindow[i - 1], inWindow[i]);
    if (maxGapDays == null || gap > maxGapDays) maxGapDays = gap;
  }
  return {
    window: { start: startMk, end: endMk, months: months.length },
    maxLagDays: cap,
    reconstructedMonths: reconstructed,
    coveragePct,
    qualified95: coveragePct >= 95,
    missingMonths: missing,
    vintagesInWindow: inWindow.length,
    maxGapDaysInWindow: maxGapDays,
    firstReleaseByMonth: firstReleaseBy,
  };
}

/** FRED CSV 텍스트 → {rows, first, last, count}. */
export function summarizeFredCsv(text) {
  const lines = String(text).trim().split('\n');
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const [d, v] = lines[i].split(',');
    if (!d || v == null) continue;
    const num = Number(v);
    if (v !== '' && v !== '.' && Number.isFinite(num)) rows.push({ d: d.trim(), v: num });
  }
  return {
    count: rows.length,
    first: rows.length ? rows[0].d.slice(0, 7) : null,
    last: rows.length ? rows[rows.length - 1].d.slice(0, 7) : null,
    months: new Set(rows.map((r) => r.d.slice(0, 7))),
  };
}

/** ECOS StatisticSearch JSON → {rows, first, last, months}. */
export function summarizeEcos(text) {
  const json = JSON.parse(text);
  const body = json.StatisticSearch || json;
  const raw = Array.isArray(body) ? body : Array.isArray(body.row) ? body.row : [];
  const months = new Set();
  for (const r of raw) {
    const t = String(r.TIME || '');
    if (/^\d{4,6}$/.test(t) && Number.isFinite(Number(r.DATA_VALUE))) {
      months.add(`${t.slice(0, 4)}-${t.slice(4, 6)}`);
    } else if (/^\d{8}$/.test(t) && Number.isFinite(Number(r.DATA_VALUE))) {
      months.add(`${t.slice(0, 4)}-${t.slice(4, 6)}`);
    }
  }
  const sorted = [...months].sort();
  return { count: sorted.length, first: sorted[0] || null, last: sorted[sorted.length - 1] || null, months };
}

/** KOSIS DT_1J22007 JSON → 근원 CPI 월 집합. */
export function summarizeKosis(text) {
  const json = JSON.parse(text);
  const rows = Array.isArray(json) ? json : [];
  const months = new Set();
  for (const r of rows) {
    if (r.C1 !== 'QA' || r.ITM_ID !== 'T') continue;
    const p = String(r.PRD_DE || '');
    if (/^\d{6}$/.test(p) && Number.isFinite(Number(r.DT))) months.add(`${p.slice(0, 4)}-${p.slice(4, 6)}`);
  }
  const sorted = [...months].sort();
  return { count: sorted.length, first: sorted[0] || null, last: sorted[sorted.length - 1] || null, months };
}

/** ECOS 817Y002 월별 캐시({rows:{'YYYY-MM':값}}) → 월 집합. 여러 해 파일을 합친다. */
export function summarizeRateMonthly(texts) {
  const months = new Set();
  for (const text of texts) {
    const json = JSON.parse(text);
    for (const k of Object.keys(json.rows || {})) {
      if (/^\d{4}-\d{2}$/.test(k) && Number.isFinite(Number(json.rows[k]))) months.add(k);
    }
  }
  const sorted = [...months].sort();
  return { count: sorted.length, first: sorted[0] || null, last: sorted[sorted.length - 1] || null, months };
}

/** 창 안에서 값이 있는 개월 수. */
export function coveredInWindow(monthSet, startMk, endMk) {
  const months = monthsInWindow(startMk, endMk);
  const have = months.filter((m) => monthSet.has(m));
  return { months: months.length, have: have.length, pct: months.length ? Math.round((have.length / months.length) * 1000) / 10 : 0 };
}

/* ---------------- 수집 ---------------- */

async function getText(url, { cacheFile, tries = 3 } = {}) {
  if (cacheFile && !REFRESH && fs.existsSync(cacheFile)) return fs.readFileSync(cacheFile, 'utf8');
  let lastErr;
  for (let i = 0; i < tries; i += 1) {
    try {
      // 2026-12-17 실측: User-Agent 를 붙이면 ALFRED(Akamai)가 응답을 붙잡아 시간 초과했다.
      //  기본 curl UA 로는 200. UA 를 임의로 바꾸지 않는다.
      const args = ['-sS', '--http1.1', '-m', '60', '-w', '%{http_code}', '-o', cacheFile || '/dev/stdout', url];
      const code = String(execFileSync('curl', args, { encoding: 'utf8' })).trim();
      if (code !== '200') throw new Error(`HTTP ${code}`);
      return fs.readFileSync(cacheFile, 'utf8');
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 800 * (i + 1)));
    }
  }
  throw lastErr;
}

/** 한국 시리즈 캐시 읽기(패턴이면 여러 해 파일을 합친다). */
export function readKrSeries(s, dir = CYCLE_CACHE) {
  const files = s.pattern
    ? fs.readdirSync(dir).filter((f) => matchPattern(s.pattern, f)).sort().map((f) => path.join(dir, f))
    : [path.join(dir, s.cache)];
  if (!files.length) throw new Error(`캐시 파일 없음: ${s.pattern || s.cache}`);
  const texts = files.map((f) => fs.readFileSync(f, 'utf8'));
  if (s.reader === 'ratemonthly') return summarizeRateMonthly(texts);
  if (s.reader === 'fredcsv') return summarizeFredCsv(texts[0]);
  if (s.reader === 'kosis') return summarizeKosis(texts[0]);
  return summarizeEcos(texts[0]);
}

function matchPattern(pattern, name) {
  const re = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
  return re.test(name);
}

async function vintagesFor(series) {
  if (FRED_KEY) {
    const cacheFile = path.join(CACHE, `api_vintagedates_${series.id}.json`);
    const url = `https://api.stlouisfed.org/fred/series/vintagedates?series_id=${series.id}&api_key=${FRED_KEY}&file_type=json&limit=10000`;
    const text = await getText(url, { cacheFile });
    return { vintages: parseFredVintageJson(text), source: 'fred-api:series/vintagedates' };
  }
  const cacheFile = path.join(CACHE, `${series.id}.html`);
  const url = `https://alfred.stlouisfed.org/series/downloaddata?seid=${series.id}`;
  const text = await getText(url, { cacheFile });
  return { vintages: parseAlfredVintageHtml(text), source: 'alfred-public:downloaddata' };
}

/* ---------------- 본체 ---------------- */

export async function main() {
  fs.mkdirSync(CACHE, { recursive: true });
  const now = new Date();
  const endMk = `${now.getUTCFullYear()}-${String(now.getUTCMonth()).padStart(2, '0')}`; // 마지막 '완결' 월
  const endMkAdj = now.getUTCMonth() === 0 ? `${now.getUTCFullYear() - 1}-12` : endMk;
  const windows = [
    { label: '최근 10년(120개월)', months: 120 },
    { label: '144개월', months: 144 },
  ].map((w) => {
    const [ey, em] = endMkAdj.split('-').map(Number);
    const d = new Date(Date.UTC(ey, em - 1 - (w.months - 1), 1));
    return { ...w, start: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`, end: endMkAdj };
  });

  console.log(`1A 빈티지 커버리지 실측 — 빈티지 원천: ${FRED_KEY ? 'FRED API(키 있음)' : 'ALFRED 공개 다운로드 페이지(키 없음)'}`);
  console.log(`   창: ${windows.map((w) => `${w.label} ${w.start}~${w.end}`).join(' · ')}`);

  const us = [];
  for (const s of US_SERIES) {
    let rec;
    try {
      const { vintages, source } = await vintagesFor(s);
      rec = {
        series: s.id,
        desc: s.desc,
        freq: s.freq,
        used: s.used,
        vintageSource: source,
        vintageCount: vintages.length,
        firstVintage: vintages[0] || null,
        lastVintage: vintages[vintages.length - 1] || null,
        windows: windows.map((w) => coverageForWindow({ vintages, startMk: w.start, endMk: w.end, deriveCap: true })),
        sensitivity120: Object.fromEntries(
          [30, 45, 60, 75].map((lag) => [lag, coverageForWindow({ vintages, startMk: windows[0].start, endMk: windows[0].end, maxLagDays: lag }).coveragePct]),
        ),
        status: vintages.length ? 'measured' : 'unverified',
        note: vintages.length ? null : '빈티지 목록을 받지 못했다(응답 형식 확인 필요)',
      };
      console.log(
        `  ${s.id.padEnd(17)} 빈티지 ${String(vintages.length).padStart(5)}개 ${rec.firstVintage || '-'}~${rec.lastVintage || '-'} · 120M ${rec.windows[0].coveragePct}% · 144M ${rec.windows[1].coveragePct}%`,
      );
    } catch (e) {
      rec = { series: s.id, desc: s.desc, freq: s.freq, used: s.used, status: 'unverified', note: `수집 실패: ${e.message}` };
      console.log(`  ${s.id.padEnd(17)} 미확인 (${e.message})`);
    }
    us.push(rec);
    await new Promise((r) => setTimeout(r, 250));
  }

  /* 한국 — 빈티지는 공개 API 로 복원 불가(아래 evidence). 가용률은 캐시 원자료의 실제 개월 수로 잰다. */
  const kr = [];
  for (const s of KR_SERIES) {
    let rec = { id: s.id, org: s.org, desc: s.desc, used: s.used, vintageAvailable: false, status: 'unverified' };
    try {
      const sum = readKrSeries(s);
      rec = {
        ...rec,
        status: 'measured',
        sourceCache: `tools/.cache/cycle/${s.pattern || s.cache}`,
        firstMonth: sum.first,
        lastMonth: sum.last,
        monthCount: sum.count,
        windows: windows.map((w) => ({ window: { start: w.start, end: w.end }, ...coveredInWindow(sum.months, w.start, w.end) })),
      };
      console.log(`  ${s.id.padEnd(24)} ${sum.first}~${sum.last} (${sum.count}개월) · 120M ${rec.windows[0].pct}% · 144M ${rec.windows[1].pct}%`);
    } catch (e) {
      rec.note = `캐시 원자료 없음: ${e.message}`;
      console.log(`  ${s.id.padEnd(24)} 미확인 (${e.message})`);
    }
    kr.push(rec);
  }

  /* 한국 판정 적격 개월 — 선행지수·수출·근원CPI·기준금리·장기금리 다 있는 달 */
  const needed = ['ECOS 901Y067/I16E', 'ECOS 901Y118/T002', 'KOSIS DT_1J22007/QA', 'ECOS 722Y001/0101000', 'FRED IRLTLT01KRM156N'];
  const sets = {};
  for (const id of needed) {
    const s = KR_SERIES.find((x) => x.id === id);
    try {
      sets[id] = readKrSeries(s).months;
    } catch {
      sets[id] = new Set();
    }
  }
  const eligibility = windows.map((w) => {
    const months = monthsInWindow(w.start, w.end);
    const ok = months.filter((m) => needed.every((id) => sets[id].has(m)));
    const bySeries = needed.map((id) => ({ id, have: months.filter((m) => sets[id].has(m)).length }));
    return {
      window: { start: w.start, end: w.end, months: months.length },
      eligibleMonths: ok.length,
      eligibilityPct: months.length ? Math.round((ok.length / months.length) * 1000) / 10 : 0,
      qualified95: months.length ? ok.length / months.length >= 0.95 : false,
      perSeries: bySeries,
      missingMonths: months.filter((m) => !ok.includes(m)),
    };
  });

  const report = {
    schema: 'macro-vintage-coverage/v1',
    measuredAt: new Date().toISOString(),
    measuredAtLocal: '2026-12-17 (Asia/Seoul)',
    scope: 'build_cycle.mjs + fixtures/macro-us.json·macro-kr.json 이 쓰는 미국·한국 거시지표(수동 입력 10지표 포함)',
    method: {
      us: FRED_KEY
        ? 'FRED API series/vintagedates (api_key 사용)'
        : 'ALFRED 공개 다운로드 페이지의 빈티지 선택 목록 파싱(키 없이 200 응답 확인). 빈티지 날짜 목록만 제공하며 빈티지별 값은 FRED_API_KEY 필요.',
      reconstructionRule:
        '월 M 의 최초 공표본 복원 가능 = M 말일 이후 (그 시리즈의 정상 공표 지연 중앙값+10일, 최대 45일) 안에 빈티지가 존재. 빈티지는 그 시리즈가 새 값을 낸 날이므로 첫 해당 빈티지가 최초 공표본이다. 고정 45일 상한만 쓰면 한 달 건너뛴 공표를 정상으로 오인하므로 시리즈별 지연을 데이터에서 유도한다. 지연 민감도는 sensitivity120(30/45/60/75일)에 함께 남긴다.',
      maxLagDays: 'derived per series (median lag + 10 days, clamped to 45)',
      valueAccess:
        '빈티지 날짜 목록은 키 없이 공개 페이지로 얻었다. 빈티지별 **값**은 ALFRED 다운로드 폼(브라우저)으로 2025-06-11 CPILFESL 1건을 실제로 받아 검증했다(docs/r41-1a-vintage-probe/). 전체 시리즈·전체 달을 자동 수집하려면 FRED_API_KEY 가 필요하다.',
      kr: 'ECOS·KOSIS 공개 API 응답에는 발표일·빈티지 필드가 없다(아래 krEvidence). 가용률은 tools/.cache/cycle 의 실제 응답 개월 수로 계산했다.',
    },
    windows: windows.map((w) => ({ label: w.label, start: w.start, end: w.end, months: w.months })),
    us,
    kr,
    krEligibility: eligibility,
    krEvidence: {
      ecosResponseFields: ['STAT_CODE', 'STAT_NAME', 'ITEM_CODE1', 'ITEM_NAME1', 'UNIT_NAME', 'TIME', 'DATA_VALUE'],
      kosisResponseFields: ['TBL_ID', 'C1', 'C1_NM', 'ITM_ID', 'PRD_SE', 'PRD_DE', 'DT', 'LST_CHN_DE', 'UNIT_NM'],
      finding:
        'ECOS StatisticSearch 는 TIME·DATA_VALUE 만 주고 발표일·빈티지·개정 전 값을 주지 않는다. KOSIS 는 행마다 LST_CHN_DE(마지막 변경일)만 있어 "언제 처음 공표됐고 그때 값이 얼마였는지"를 복원할 수 없다. 관세청 수출입통계도 확정치만 공개하고 잠정→확정 개정 이력 API 를 제공하지 않는다(공개 문서 기준, 1B 에서 재확인).',
      consequence: 'Track K-Rev(개정치 기반 참고 등급)는 최초 공표값 재현이 불가능하므로 90점 인증에 쓰지 않는다. Track K-Live 는 2027-01 발표분부터 스냅숏 수집기로 전진 축적한다.',
    },
  };

  if (PRINT_ONLY) {
    console.log(JSON.stringify(report, null, 2));
    return report;
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const tmp = `${OUT}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(report, null, 2)}\n`);
  fs.renameSync(tmp, OUT);
  console.log(`\nwrote ${path.relative(ROOT, OUT)}`);
  return report;
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main().catch((e) => {
    console.error('FAILED:', e);
    process.exit(1);
  });
}
