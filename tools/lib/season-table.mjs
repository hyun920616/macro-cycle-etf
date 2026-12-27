/**
 * tools/lib/season-table.mjs — 월별 국면 표(data/backtest.json 의 macro.seasons · macro.trace)를 만드는 순수 함수
 *
 * 왜 따로 뺐나 (2026-12-27 O0 봉인 점검)
 *  - 규칙은 "M월 국면 = M-1월까지의 값"이다. 그런데 build_backtest.mjs 의 루프는 **산업생산이 이미 발표된 달**만 돌아서
 *    11월 값으로 12월 국면을 만들 수 있는데도 표가 11월에서 끝났다.
 *  - 섀도우 기록기는 표에 없는 달을 조용히 'summer' 로 대신했다. 12월 O0 가 실제 신호가 아닌 대체값으로 봉인될 뻔했다.
 *  - 그래서 ① 마지막 발표월 **다음 달까지** 만들고 ② 기록기는 표에 없는 달을 거부한다(assertSeasonsReady).
 *
 * 하지 않는 것
 *  - 두 달 뒤까지 앞질러 만들지 않는다(M-1월 값이 실제로 있어야 한다).
 *  - 결측 지표를 다른 달 값으로 채우지 않는다. 직전 국면을 유지하고 seasonSource='carry' 로 남긴다(기존 규칙 그대로).
 */
export const VALID_SEASONS = ['winter', 'spring', 'summer', 'autumn'];
const SEASON_KO = { spring: '봄', summer: '여름', autumn: '가을', winter: '겨울' };

const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

export function addMonths(monthKey, n) {
  const [y, m] = String(monthKey).split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** 국면을 만들 달 목록 — 산업생산이 있는 달 + 마지막 발표월의 다음 달. */
export function seasonMonths(indproMonths) {
  const known = [...indproMonths].sort();
  if (!known.length) return [];
  return [...known, addMonths(known[known.length - 1], 1)];
}

/**
 * @param {object} o
 * @param {Map<string, number>} o.indpro  산업생산 월별 값
 * @param {Map<string, number>} o.unrate  실업률 월별 값
 * @param {(mk:string)=>{v:number|null, src:string|null}} o.oasAt 하이일드 OAS(실측 또는 역추정)
 * @param {Function} o.rule engine/backtest.js 의 regimeFromMacro
 * @param {string} [o.traceFrom]
 */
export function buildSeasonTable({ indpro, unrate, oasAt, rule, traceFrom = '2004-01' }) {
  const seasons = {};
  const trace = [];
  let lastSeason = null;
  for (const mk of seasonMonths(indpro.keys())) {
    const m1 = addMonths(mk, -1);
    const m4 = addMonths(mk, -4);
    const m13 = addMonths(mk, -13);
    const g = indpro.get(m1);
    const g3 = indpro.get(m4);
    const g13 = indpro.get(m13);
    const u = unrate.get(m1);
    const u3 = unrate.get(m4);
    const o1 = oasAt(m1);
    const o = o1.v;
    const o3v = oasAt(m4).v;
    /* 성장 축(산업생산)이 없으면 국면 자체를 만들 수 없다 — 그 달만 건너뛴다. */
    if (g == null || g3 == null || g13 == null) continue;
    const growthYoY = (g / g13 - 1) * 100;
    const growthMomentum = ((g3 > 0 ? g / g3 : 1) ** 4 - 1) * 100;
    let sig = null;
    let gapNote = null;
    /* 실업률 한 달이 비면(2025-10 미국 가구조사 중단) 그 달을 버리지 않고 직전 국면을 유지한다. */
    if (u == null || u3 == null) {
      gapNote = `실업률 ${u == null ? m1 : m4} 미발표`;
    } else {
      sig = rule({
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
    if (mk >= traceFrom) {
      trace.push({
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
  return { seasons, trace };
}

/** 원장 기록 전 점검 — 섀도우 시작 월부터 대상 월까지 국면이 모두 있어야 한다. */
export function missingSeasonMonths(seasons, fromMonth, toMonth) {
  const out = [];
  if (!fromMonth || !toMonth || fromMonth > toMonth) return out;
  for (let mk = fromMonth; mk <= toMonth; mk = addMonths(mk, 1)) {
    if (!VALID_SEASONS.includes(seasons?.[mk])) out.push(mk);
  }
  return out;
}

export function assertSeasonsReady(seasons, fromMonth, toMonth, label = '원장') {
  const missing = missingSeasonMonths(seasons, fromMonth, toMonth);
  if (missing.length) {
    throw new Error(`${label}: 국면 표(macro.seasons)에 ${missing.join(', ')} 이 없다 — 대체 국면(summer)으로 기록하지 않고 보류한다. update-data 를 다시 실행해 국면 표를 채운 뒤 기록한다`);
  }
  return true;
}
