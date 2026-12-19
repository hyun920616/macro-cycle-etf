/**
 * tools/lib/fred-fallback.mjs — FRED 장애(HTTP 403·타임아웃·네트워크 차단) 폴백 (2026-12-19)
 *
 * 왜 필요한가
 *  - 2026-12-19 07:27 KST update-data(run 50401633695)가 Yahoo Finance 주식·ETF 종가 29종을 다 받은 뒤
 *    FRED fredgraph.csv 첫 호출에서 HTTP 403 으로 exit 1 → 그날 시장 종가까지 커밋되지 않았다.
 *  - 원인은 우리 수집 코드가 아니라 외부 네트워크다. 그때 필요한 동작은
 *    "값을 지어내지 않되, 직전 data/backtest.json 에 있던 거시지표는 그대로 유지하고,
 *     새로 받은 Yahoo Finance 주식·ETF 종가는 정상 반영"이다.
 *
 * 규칙
 *  - 값을 만들지 않는다: 직전 파일(data/backtest.json·data/cycle.json)에 있는 값만 재사용한다(보간·추정·대체 없음).
 *  - 직전 파일에 해당 시리즈가 채우는 블록이 없으면 폴백하지 않는다 → 호출자가 기존처럼 중단한다.
 *  - 폴백 사용 사실(live:false, 실패 사유, 어느 블록을 직전 값에서 가져왔는지)을
 *    meta.fredSource · meta.freshness.fredFallback (backtest) / meta.usSource (cycle) 에 남긴다.
 *  - 시장(Yahoo) 데이터 실패는 이 모듈과 무관하다 — 폴백하지 않고 기존처럼 중단한다.
 */
import { validateIndicators } from './indicators.mjs';

/**
 * FRED 시리즈 → 이 빌드에서 그 시리즈가 채우는 블록.
 *  - 'macro'          : data/backtest.json 의 macro(국면 seasons·trace) + meta.oasProxy
 *  - 'filters'        : data/backtest.json 의 filters(C6·C8 월말 신호)
 *  - 'indicator:us-N' : data/backtest.json 의 indicatorsAuto(자동 7지표) 중 해당 항목
 *  - 'profit'         : data/backtest.json 의 profitFallback(CPATAX, 1번 탭 이익축 폴백)
 *  - []               : 산출물에 쓰지 않는 시리즈(FEDFUNDS — 수집만 하고 저장 소비처 없음)
 */
export const FRED_CONSUMERS = Object.freeze({
  INDPRO: ['macro'],
  UNRATE: ['macro', 'indicator:us-5'],
  BAMLH0A0HYM2: ['macro', 'indicator:us-10'],
  T10Y2Y: ['indicator:us-9'],
  FEDFUNDS: [],
  NFCI: ['macro', 'filters'],
  IC4WSA: ['filters'],
  DGS10: ['filters'],
  CFNAIMA3: ['filters'],
  GDPC1: ['indicator:us-4'],
  PAYEMS: ['indicator:us-6'],
  CPILFESL: ['indicator:us-7'],
  DFEDTARU: ['indicator:us-8'],
  DFEDTARL: ['indicator:us-8'],
  CPATAX: ['profit'],
});

export const FRED_FALLBACK_NOTE =
  'FRED 연결 실패(HTTP 403·타임아웃·네트워크 차단) — 직전 data/backtest.json 에 있던 거시지표를 그대로 유지했다. ' +
  '값을 새로 만들지 않았고, 새로 받은 Yahoo Finance 주식·ETF 종가는 정상 반영했다.';

export const CYCLE_US_FALLBACK_NOTE =
  'FRED 연결 실패(HTTP 403·타임아웃·네트워크 차단) — 직전 data/cycle.json 의 미국 축을 그대로 유지했다. ' +
  '이번 빌드에서는 미국 국면을 새로 확정하지 않았다. 한국 축·시세는 정상 갱신.';

/** 이 실패가 FRED 호스트 전체가 막힌 것으로 보이는가(403·429·5xx·curl 타임아웃/연결 실패). */
export function isHostWideFredFailure(reason) {
  const s = String(reason || '');
  if (/^HTTP (403|429|5\d\d)\b/.test(s)) return true;
  if (/Command failed: curl|curl: \(\d+\)|timed out|ETIMEDOUT|ECONNREFUSED|ECONNRESET|EAI_AGAIN|ENOTFOUND/i.test(s)) return true;
  return false;
}

const hasMacro = (prev) =>
  Boolean(
    prev &&
      prev.macro &&
      Array.isArray(prev.macro.months) &&
      prev.macro.months.length > 200 &&
      prev.macro.seasons &&
      typeof prev.macro.seasons === 'object' &&
      Array.isArray(prev.macro.trace) &&
      prev.macro.trace.length,
  );

const hasFilters = (prev) => {
  const accts = prev && prev.filters && prev.filters.accounts;
  if (!accts) return false;
  return ['us-direct', 'us-isa', 'kospi-isa'].every((id) => Array.isArray(accts[id] && accts[id].months) && accts[id].months.length > 0);
};

const hasIndicator = (prev, id) => {
  const list = prev && prev.indicatorsAuto && prev.indicatorsAuto.indicators;
  if (!Array.isArray(list)) return false;
  const ind = list.find((x) => x && x.id === id && !x.failed);
  return Boolean(ind && Number.isFinite(ind.current) && Number.isFinite(ind.prior) && ind.obsDate);
};

const hasProfit = (prev) =>
  Boolean(prev && prev.profitFallback && prev.profitFallback.series === 'CPATAX' && Number.isFinite(prev.profitFallback.score));

/**
 * 직전 data/backtest.json 이 이 FRED 시리즈의 실패를 폴백으로 덮을 수 있는지 판정한다.
 * @returns {{ok: true, blocks: string[]} | {ok: false, blocks: string[], missing: string[]}}
 */
export function canFallbackSeries(seriesId, prev) {
  const blocks = FRED_CONSUMERS[seriesId] || [];
  const missing = [];
  for (const b of blocks) {
    if (b === 'macro' && !hasMacro(prev)) missing.push('macro(미국 국면 trace·seasons)');
    else if (b === 'filters' && !hasFilters(prev)) missing.push('filters(월말 신호)');
    else if (b === 'profit' && !hasProfit(prev)) missing.push('profitFallback(FRED CPATAX)');
    else if (b.startsWith('indicator:')) {
      const id = b.slice('indicator:'.length);
      if (!hasIndicator(prev, id)) missing.push(`indicatorsAuto(${id})`);
    }
  }
  if (missing.length) return { ok: false, blocks, missing };
  return { ok: true, blocks };
}

/**
 * FRED 시리즈를 하나씩 받되, 실패하면 직전 data/backtest.json 으로 덮을 수 있는지 확인한다.
 *  - 호스트 전체가 막힌 실패(403·타임아웃 등) 뒤에는 남은 시리즈를 다시 시도하지 않고 같은 사유로 폴백한다.
 *    (시리즈마다 4회 재시도×90초를 반복해 워크플로 45분 제한을 먹지 않게.)
 *  - 직전 파일에 폴백할 값이 없는 시리즈가 하나라도 실패하면 예외를 던진다(기존처럼 중단).
 * @param {{ids: string[], fetchSeries: (id: string) => Promise<any>, prev: any, onFail?: (f: any) => void}} args
 */
export async function collectFredSeries({ ids, fetchSeries, prev, onFail = null }) {
  const series = {};
  const failed = [];
  let hostDownReason = null;
  for (const id of ids) {
    if (hostDownReason) {
      const cov = canFallbackSeries(id, prev);
      if (!cov.ok) {
        throw new Error(`FRED ${id} 폴백 불가 — 직전 data/backtest.json 에 값이 없다: ${cov.missing.join(', ')}`);
      }
      const f = { series: id, reason: hostDownReason, blocks: cov.blocks, skipped: true };
      failed.push(f);
      if (onFail) onFail(f);
      continue;
    }
    try {
      series[id] = await fetchSeries(id);
    } catch (e) {
      const reason = String((e && e.message) || e);
      const cov = canFallbackSeries(id, prev);
      if (!cov.ok) {
        const err = new Error(`FRED ${id} 수집 실패(${reason}) + 직전 data/backtest.json 폴백 불가: ${cov.missing.join(', ')}`);
        err.cause = e;
        throw err;
      }
      const f = { series: id, reason, blocks: cov.blocks, skipped: false };
      failed.push(f);
      if (onFail) onFail(f);
      if (isHostWideFredFailure(reason)) hostDownReason = reason;
    }
  }
  const blockSet = new Set(failed.flatMap((f) => f.blocks));
  const blocks = [...blockSet];
  return {
    series,
    failed,
    blocks,
    macroFallback: blockSet.has('macro'),
    filtersFallback: blockSet.has('filters'),
    profitFallback: blockSet.has('profit'),
    failedIndicatorIds: blocks.filter((b) => b.startsWith('indicator:')).map((b) => b.slice('indicator:'.length)),
  };
}

/** 실패한 지표(us-5 등)만 직전 indicatorsAuto 의 같은 항목으로 바꿔 끼운다. 새 값 계산·대체는 하지 않는다. */
export function mergeIndicatorsWithFallback(freshList, prevBlock, failedIndicatorIds) {
  const ids = failedIndicatorIds instanceof Set ? failedIndicatorIds : new Set(failedIndicatorIds || []);
  const prevList = (prevBlock && prevBlock.indicators) || [];
  return (freshList || []).map((ind) => {
    if (!ind.failed || !ids.has(ind.id)) return ind;
    const prevInd = prevList.find((x) => x && x.id === ind.id && !x.failed);
    if (!prevInd) return ind;
    return {
      ...prevInd,
      fallback: true,
      /* 원래 수집일(prevInd.collectedAt)은 그대로 둔다 — 화면이 '언제 받은 값인지'를 정직하게 보여 주게. */
      fallbackReason: 'FRED 수집 실패 — 직전 data/backtest.json 값 유지',
    };
  });
}

/**
 * 병합된 7지표 검증.
 *  - 새로 받은 지표: 기존 validateIndicators 와 같은 기준(값·관측일·경과일).
 *  - 폴백 항목: 관측일 경과 검사는 면제하되(직전 빌드 값임을 fallback:true 로 표시) 값·관측일 존재는 확인한다.
 */
export function validateMergedIndicators(list, todayISO) {
  const problems = [];
  const ok = (list || []).filter((i) => !i.failed);
  if (ok.length < 5) problems.push(`자동 7개 중 성공 ${ok.length}개뿐`);
  const fresh = ok.filter((i) => !i.fallback);
  for (const p of validateIndicators(fresh, todayISO)) {
    if (/자동 7개 중 성공/.test(p)) continue; /* 전체 개수는 위에서 센다 */
    problems.push(p);
  }
  for (const ind of ok.filter((i) => i.fallback)) {
    for (const f of ['current', 'prior']) if (!Number.isFinite(ind[f])) problems.push(`${ind.id} ${f} 값 없음(직전 값)`);
    if (!ind.obsDate) problems.push(`${ind.id} 관측일 없음(직전 값)`);
  }
  return problems;
}

/** meta.fredSource — 폴백 여부·실패 사유·직전 파일에서 가져온 블록. 시각은 넣지 않는다(같은 데이터면 builtAt 유지). */
export function buildFredSourceMeta({ failed = [] } = {}) {
  if (!failed.length) {
    return { live: true, note: 'FRED 공개 CSV 실시간 수집 정상' };
  }
  return {
    live: false,
    reason: String(failed[0].reason || 'unknown'),
    failed: failed.map((f) => ({ series: f.series, reason: String(f.reason || 'unknown'), keptFrom: [...(f.blocks || [])] })),
    note: FRED_FALLBACK_NOTE,
  };
}

/** meta.freshness.fredFallback — 한 줄 요약. */
export function buildFreshnessFred(failed = []) {
  return failed.length
    ? {
        used: true,
        series: failed.map((f) => f.series),
        note: 'FRED 일부 실패 — 직전 data/backtest.json 거시지표 유지(새로 받은 시장 종가는 정상 반영)',
      }
    : { used: false, series: [] };
}

/**
 * build_cycle 용 — FRED 가 막히면 직전 data/cycle.json 의 미국(us) 블록과 v26(미국 의존)을 그대로 유지한다.
 *  kosis-fallback.mjs 와 같은 원칙: 값을 만들지 않고, 새 국면을 확정하지 않고, 사유를 남긴다.
 *  직전 미국 축이 없으면 null → 호출자가 기존처럼 중단한다.
 */
export function fredFallbackUs(prev, reason) {
  const us = prev && prev.us;
  if (!us || !us.current || !Array.isArray(us.rows) || us.rows.length < 24) return null;
  const why = String((reason && reason.message) || reason || 'unknown');
  return {
    us,
    v26: (prev && prev.v26) || null,
    source: {
      live: false,
      reason: why,
      keptFrom: '직전 data/cycle.json us 블록',
      note: CYCLE_US_FALLBACK_NOTE,
    },
  };
}
