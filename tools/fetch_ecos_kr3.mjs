#!/usr/bin/env node
/**
 * tools/fetch_ecos_kr3.mjs — 한국 국내 실물 3블록(생산·내수·고용) ECOS 수집기 (v34 재검수 5)
 *
 * 로드맵 90 2단계에서 KR-C2(국내 생산·고용)는 "계약에 시리즈가 없다"는 이유로 미실행이었다.
 * 이 도구는 **실제 ECOS 통계**에서 세 계열을 받아 캐시에 남긴다. 값을 지어내지 않는다.
 *
 *  - 생산: 901Y033(전산업생산지수) / AB00(광공업) / 2(계절조정)
 *  - 내수: 901Y100(재별 및 상품군별 소매판매액지수) / G0(총지수) / T3(계절조정지수)
 *  - 고용: 901Y027(경제활동인구) / I61BA(취업자) / I28B(계절조정)
 *
 * 인증키
 *  - `ECOS_API_KEY` 환경변수가 있으면 그 키를 쓴다(운영·워크플로와 같은 경로).
 *  - 없으면 ECOS 공개 표본키 `sample` 을 쓴다. 표본키는 **호출당 10건** 제한이라
 *    10건씩 나눠 받아 합친다(값 자체는 동일한 통계청·한은 공표 계열이다).
 *
 * 사용
 *   node tools/fetch_ecos_kr3.mjs            # 캐시가 있으면 읽기만
 *   node tools/fetch_ecos_kr3.mjs --refresh  # ECOS 에서 다시 받기
 *   node tools/fetch_ecos_kr3.mjs --print    # 받은 계열 요약만
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE_DIR = path.join(ROOT, 'tools', '.cache', 'ecos-kr3');
const COMMITTED_DIR = path.join(ROOT, 'data', 'macro-kr3-series');
const KEY = (process.env.ECOS_API_KEY || 'sample').trim();
const START = '201301';
const END = '202612';

export const KR3_SERIES = [
  { id: 'KR-B1p', stat: '901Y033', item1: 'AB00', item2: '2', name: '광공업생산지수(계절조정)', unit: '2020=100', block: '생산' },
  { id: 'KR-B1b', stat: '901Y100', item1: 'G0', item2: 'T3', name: '소매판매액지수(계절조정)', unit: '2020=100', block: '내수' },
  { id: 'KR-B2', stat: '901Y027', item1: 'I61BA', item2: 'I28B', name: '취업자 수(계절조정)', unit: '천명', block: '고용' },
];

const cachePath = (s) => path.join(CACHE_DIR, `${s.stat}_${s.item1}_${s.item2}_${START}_${END}.json`);

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'macro-cycle-pwa/2.0 (kr3 collector)' } });
  if (!res.ok) throw new Error(`ECOS HTTP ${res.status}`);
  return res.json();
}

/** 표본키 10건 제한을 피해 10건씩 나눠 받는다. */
export async function fetchSeries(series, { start = START, end = END, log = () => {} } = {}) {
  const rows = [];
  let total = null;
  for (let page = 1; ; page += 1) {
    const first = (page - 1) * 10 + 1;
    const last = page * 10;
    const url = `https://ecos.bok.or.kr/api/StatisticSearch/${encodeURIComponent(KEY)}/json/kr/${first}/${last}/${series.stat}/M/${start}/${end}/${series.item1}/${series.item2}/`;
    const json = await fetchJson(url);
    if (json.RESULT) throw new Error(`ECOS 오류: ${json.RESULT.CODE} ${json.RESULT.MESSAGE}`);
    const body = json.StatisticSearch;
    total = Number(body.list_total_count);
    const got = body.row ?? [];
    for (const r of got) {
      const v = Number(String(r.DATA_VALUE).replace(/,/g, ''));
      const mk = `${r.TIME.slice(0, 4)}-${r.TIME.slice(4, 6)}`;
      rows.push({ month: mk, value: Number.isFinite(v) ? v : null, unit: r.UNIT_NAME, item: `${r.ITEM_NAME1}/${r.ITEM_NAME2}` });
    }
    log(`${series.id} ${rows.length}/${total}`);
    if (rows.length >= total || got.length === 0) break;
    await new Promise((r) => setTimeout(r, 120));
  }
  const map = Object.fromEntries(rows.map((r) => [r.month, r.value]));
  return { id: series.id, stat: series.stat, item1: series.item1, item2: series.item2, name: series.name, unit: series.unit, block: series.block, months: Object.keys(map).sort(), values: map, fetchedAt: new Date().toISOString(), keyType: KEY === 'sample' ? 'sample' : 'secret' };
}

export function loadCached(series) {
  const p = cachePath(series);
  if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  /* 저장소에 보존한 원자료(수집 시점 고정) — 캐시가 없으면 이걸 읽는다. */
  const committed = path.join(COMMITTED_DIR, path.basename(p));
  if (fs.existsSync(committed)) return JSON.parse(fs.readFileSync(committed, 'utf8'));
  return null;
}

export async function loadOrFetch({ refresh = false, print = false } = {}) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const out = [];
  for (const s of KR3_SERIES) {
    let data = loadCached(s);
    if (!data || refresh) {
      data = await fetchSeries(s, { log: print ? (m) => console.log(`  ${m}`) : () => {} });
      fs.writeFileSync(cachePath(s), `${JSON.stringify(data, null, 1)}\n`);
      if (print) console.log(`저장 ${path.relative(ROOT, cachePath(s))} · ${data.months.length}개월 (${data.months[0]}~${data.months.at(-1)})`);
    } else if (print) {
      console.log(`캐시 사용 ${path.relative(ROOT, cachePath(s))} · ${data.months.length}개월 (${data.months[0]}~${data.months.at(-1)})`);
    }
    out.push(data);
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const refresh = process.argv.includes('--refresh');
  loadOrFetch({ refresh, print: true }).then((list) => {
    for (const d of list) {
      const vals = Object.values(d.values).filter((v) => v != null);
      console.log(`${d.id} ${d.name} [${d.block}] ${d.months.length}개월 · 최근 ${d.months.at(-1)} = ${d.values[d.months.at(-1)]} ${d.unit} · 범위 ${Math.min(...vals)}~${Math.max(...vals)}`);
    }
  }).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
