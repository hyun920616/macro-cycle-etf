#!/usr/bin/env node
/**
 * tools/backfill_kr_rates.mjs — 29라운드 백필 1회성 실행 스크립트.
 *
 *   node tools/backfill_kr_rates.mjs                 # sample 키(월말값) — 키 없이 실행
 *   ECOS_API_KEY=... node tools/backfill_kr_rates.mjs --refresh   # 운영 키(월평균)
 *
 * 만든 캐시는 build_cycle.mjs 가 그대로 읽는다.
 *  tools/.cache/cycle/ecos_817Y002_010200000_monthly_2006.json (국고3년)
 *  tools/.cache/cycle/ecos_817Y002_010300000_monthly_2006.json (회사채3년 AA-)
 */
import { krRateMonthly, spreadMap } from './lib/kr-rates.mjs';

const refresh = process.argv.includes('--refresh');
const key = (process.env.ECOS_API_KEY || '').trim();

const FROM = 2006;
const TO = new Date().getFullYear();

const gov = await krRateMonthly({ item: '010200000', fromYear: FROM, toYear: TO, key, refresh });
const corp = await krRateMonthly({ item: '010300000', fromYear: FROM, toYear: TO, key, refresh });
const spread = spreadMap(corp, gov);

const keys = [...spread.keys()].sort();
const vals = keys.map((k) => spread.get(k));
const q = (p) => {
  const s = [...vals].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
};
console.log('\n=== 결과 ===');
console.log(`국고3년: ${Object.keys(gov.rows).length}개월 (${gov.method})`);
console.log(`회사채3년: ${Object.keys(corp.rows).length}개월 (${corp.method})`);
console.log(`스프레드: ${keys.length}개월 (${keys[0]} ~ ${keys[keys.length - 1]})`);
if (keys.length) {
  console.log(
    `  현재 ${keys[keys.length - 1]}: ${spread.get(keys[keys.length - 1])}%p · 중앙값 ${q(0.5)}%p · ` +
      `p10 ${q(0.1)} · p90 ${q(0.9)} · 최대 ${Math.max(...vals)} · 최소 ${Math.min(...vals)}`,
  );
}
