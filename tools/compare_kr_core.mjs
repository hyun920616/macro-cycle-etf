#!/usr/bin/env node
/**
 * tools/compare_kr_core.mjs — 한국 물가 축을 총지수(예전)와 근원(지금)으로 각각 계산해 비교한다. 네트워크·인증키가 필요 없다.
 *  저장소에 보관된 2026-12 원자료(data/macro-snapshots/raw)만 읽고 파일은 만들지 않는다.
 *  사용: node tools/compare_kr_core.mjs [--months=12]
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { SEASONS, buildKrRows } from '../engine/cycle.js';
import { pickKosis } from './lib/kr-core-cpi.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const RAW_DIR = 'data/macro-snapshots/raw/2026-12';
const text = (name) => zlib.gunzipSync(fs.readFileSync(path.join(ROOT, RAW_DIR, name))).toString('utf8');
const monthKey = (t) => `${String(t).slice(0, 4)}-${String(t).slice(4, 6)}`;
const ecos = (name) => new Map(JSON.parse(text(name)).StatisticSearch.row.map((r) => [monthKey(r.TIME), Number(r.DATA_VALUE)]));
const fred = (name) => new Map(text(name).trim().split('\n').slice(1).map((l) => l.split(',')).filter(([, v]) => v && v !== '.').map(([d, v]) => [d.slice(0, 7), Number(v)]));

export function compare({ until = '2026-10' } = {}) {
  const kosis = JSON.parse(text('kosis_core_cpi_200501_202612.gz'));
  const headline = pickKosis(kosis, { mode: 'legacy-headline' });
  const core = pickKosis(kosis);
  const leading = ecos('ecos_901Y067_I16E_199001_202612.gz');
  const exports = ecos('ecos_901Y118_T002_199001_202612.gz');
  const baseRate = ecos('ecos_722Y001_0101000_199001_202612.gz');
  const longRate = fred('fred_IRLTLT01KRM156N.gz');
  const months = [];
  let [y, m] = [...leading.keys(), ...baseRate.keys(), ...exports.keys()].sort()[0].split('-').map(Number);
  for (;;) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    if (key > until) break;
    months.push(key);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  const run = (r) => buildKrRows({ months, leading, exports, coreCpi: new Map(r.rows.map((x) => [x.m, x.v])), baseRate, longRate });
  const old = new Map(run(headline).map((r) => [r.m, r]));
  const rows = run(core).filter((r) => r.i != null && old.get(r.m)?.i != null).map((r) => ({ month: r.m, headline: old.get(r.m), core: r }));
  const count = (f) => rows.filter(f).length;
  return {
    names: { headline: `${headline.series} ${headline.itemName}`, core: `${core.series} ${core.itemName}` },
    rows,
    sideDiffers: count((x) => x.headline.iSide !== x.core.iSide),
    seasonDiffers: count((x) => x.headline.rawSeason !== x.core.rawSeason),
    confirmedDiffers: count((x) => x.headline.season !== x.core.season),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const n = Number((process.argv.find((x) => x.startsWith('--months=')) ?? '--months=12').slice(9));
  const r = compare();
  const ko = (s) => SEASONS[s]?.label ?? s ?? '-';
  const f = (v) => v.toFixed(3).padStart(7);
  console.log(`예전: ${r.names.headline}\n지금: ${r.names.core}`);
  console.log(`${r.rows.length}개월 중 — 물가 방향이 다른 달 ${r.sideDiffers} · 그달 국면이 다른 달 ${r.seasonDiffers} · 확정 국면이 다른 달 ${r.confirmedDiffers}\n`);
  console.log('월      | 예전 I   그달/확정 | 지금 I   그달/확정');
  for (const x of r.rows.slice(-n)) console.log(`${x.month} | ${f(x.headline.i)}  ${ko(x.headline.rawSeason)}/${ko(x.headline.season)} | ${f(x.core.i)}  ${ko(x.core.rawSeason)}/${ko(x.core.season)}`);
}
