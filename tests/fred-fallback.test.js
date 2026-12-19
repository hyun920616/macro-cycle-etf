/**
 * tests/fred-fallback.test.js — FRED 장애(HTTP 403·타임아웃·네트워크 차단) 안전장치 (2026-12-19)
 *
 * 2026-12-19 07:27 KST update-data(run 50401633695)가 Yahoo Finance 주식·ETF 종가 29종을 다 받은 뒤
 * FRED fredgraph.csv 첫 호출(INDPRO)에서 HTTP 403 으로 exit 1 → 그날 미국 종가까지 커밋되지 않았다.
 * 안전장치는 "값을 지어내지 않고, 직전 data/backtest.json·data/cycle.json 에 있던 값만 유지하고,
 * 새로 받은 Yahoo 시장 종가는 정상 반영"이어야 한다. 직전 값이 없으면 기존처럼 중단한다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FRED_CONSUMERS,
  FRED_FALLBACK_NOTE,
  CYCLE_US_FALLBACK_NOTE,
  isHostWideFredFailure,
  canFallbackSeries,
  collectFredSeries,
  mergeIndicatorsWithFallback,
  validateMergedIndicators,
  buildFredSourceMeta,
  buildFreshnessFred,
  fredFallbackUs,
} from '../tools/lib/fred-fallback.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const json = (rel) => JSON.parse(read(rel));

const BACKTEST_IDS = [
  'INDPRO',
  'UNRATE',
  'BAMLH0A0HYM2',
  'T10Y2Y',
  'FEDFUNDS',
  'NFCI',
  'IC4WSA',
  'DGS10',
  'CFNAIMA3',
  'GDPC1',
  'PAYEMS',
  'CPILFESL',
  'DFEDTARU',
  'DFEDTARL',
  'CPATAX',
];

/** build_backtest 가 쓰는 15개 시리즈를 모두 덮는 직전 backtest.json 모양(작게 만든 것). */
function prevBacktest() {
  const months = Array.from({ length: 201 }, (_, i) => `${2008 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`);
  const ind = (id) => ({ id, auto: true, current: 1, prior: 2, obsDate: '2026-11-30', collectedAt: '2026-12-18' });
  return {
    meta: { builtAt: '2026-12-18T10:00:00.000Z', oasProxy: { intercept: 4.887, slope: 3.859 } },
    macro: { months, seasons: Object.fromEntries(months.map((m) => [m, 'summer'])), trace: [{ month: '2026-10' }], gaps: [] },
    filters: {
      accounts: Object.fromEntries(['us-direct', 'us-isa', 'kospi-isa'].map((id) => [id, { months: [{ m: '2026-11', cap: 100 }] }])),
    },
    indicatorsAuto: {
      indicators: ['us-4', 'us-5', 'us-6', 'us-7', 'us-8', 'us-9', 'us-10'].map(ind),
    },
    profitFallback: { series: 'CPATAX', score: 61.4, m: '2026Q3' },
  };
}

/* ---------------- 소비처 정의 ---------------- */

test('FRED 안전장치 — build_backtest 가 쓰는 15개 시리즈 모두 소비처가 정의돼 있다', () => {
  const src = read('tools/build_backtest.mjs');
  const m = /const fredIds = \[([\s\S]*?)\];/.exec(src);
  assert.ok(m, 'fredIds 목록');
  const ids = [...m[1].matchAll(/'([A-Z0-9]+)'/g)].map((x) => x[1]);
  assert.deepEqual(ids, BACKTEST_IDS, 'build_backtest fredIds');
  for (const id of ids) assert.ok(Array.isArray(FRED_CONSUMERS[id]), `${id} 소비처 정의`);
  /* 쓰이는 시리즈의 블록이 빠지지 않았다 */
  assert.deepEqual(FRED_CONSUMERS.INDPRO, ['macro']);
  assert.ok(FRED_CONSUMERS.NFCI.includes('filters') && FRED_CONSUMERS.NFCI.includes('macro'));
  assert.deepEqual(FRED_CONSUMERS.DGS10, ['filters']);
  assert.deepEqual(FRED_CONSUMERS.CPATAX, ['profit']);
  assert.deepEqual(FRED_CONSUMERS['UNRATE'], ['macro', 'indicator:us-5']);
  assert.deepEqual(FRED_CONSUMERS.CPILFESL, ['indicator:us-7']);
  assert.deepEqual(FRED_CONSUMERS.FEDFUNDS, [], 'FEDFUNDS 는 저장 소비처가 없다');
});

/* ---------------- 실패 분류 ---------------- */

test('FRED 실패 분류 — 403·429·5xx·curl 타임아웃은 호스트 전체 실패, 형식 오류는 시리즈 단위', () => {
  for (const s of ['HTTP 403', 'HTTP 429', 'HTTP 500', 'HTTP 503', 'Command failed: curl -sS --http1.1 -m 90', 'curl: (28) Operation timed out', 'ETIMEDOUT']) {
    assert.equal(isHostWideFredFailure(s), true, s);
  }
  for (const s of ['FRED: unexpected payload for INDPRO', 'FRED: no rows for NFCI', 'HTTP 404', 'boom']) {
    assert.equal(isHostWideFredFailure(s), false, s);
  }
});

/* ---------------- 직전 파일 폴백 가능 판정 ---------------- */

test('직전 backtest.json 이 있으면 실패 시 모든 시리즈를 폴백할 수 있다 — 실제 저장소 파일로 확인', () => {
  const prev = json('data/backtest.json');
  for (const id of BACKTEST_IDS) {
    const cov = canFallbackSeries(id, prev);
    assert.equal(cov.ok, true, `${id} 폴백 가능: ${JSON.stringify(cov.missing || [])}`);
    assert.deepEqual(cov.blocks, FRED_CONSUMERS[id]);
  }
});

test('폴백 불가 — 직전 파일이 없거나 필요한 블록이 비면 기존처럼 중단한다', () => {
  assert.equal(canFallbackSeries('INDPRO', null).ok, false);
  assert.equal(canFallbackSeries('INDPRO', {}).ok, false);
  assert.equal(canFallbackSeries('INDPRO', { macro: { months: [] } }).ok, false);

  const prev = prevBacktest();
  delete prev.filters;
  assert.equal(canFallbackSeries('DGS10', prev).ok, false, 'filters 없으면 DGS10 폴백 불가');
  assert.equal(canFallbackSeries('INDPRO', prev).ok, true, 'macro 는 그대로 폴백 가능');

  const prev2 = prevBacktest();
  prev2.indicatorsAuto.indicators = prev2.indicatorsAuto.indicators.filter((i) => i.id !== 'us-7');
  assert.equal(canFallbackSeries('CPILFESL', prev2).ok, false, 'indicatorsAuto us-7 없으면 폴백 불가');
  assert.equal(canFallbackSeries('UNRATE', prev2).ok, true);

  const prev3 = prevBacktest();
  delete prev3.profitFallback;
  assert.equal(canFallbackSeries('CPATAX', prev3).ok, false, 'profitFallback 없으면 폴백 불가');

  const prev4 = prevBacktest();
  prev4.indicatorsAuto.indicators.find((i) => i.id === 'us-9').failed = 'FRED T10Y2Y 응답 없음';
  assert.equal(canFallbackSeries('T10Y2Y', prev4).ok, false, '실패 상태로 저장된 지표는 폴백 값이 아니다');
});

/* ---------------- 수집 루프 ---------------- */

test('collectFredSeries — HTTP 403 이면 첫 실패 뒤 남은 시리즈는 재시도 없이 직전 값으로 폴백한다', async () => {
  const prev = prevBacktest();
  const seen = [];
  const warns = [];
  const res = await collectFredSeries({
    ids: BACKTEST_IDS,
    fetchSeries: async (id) => {
      seen.push(id);
      throw new Error('HTTP 403');
    },
    prev,
    onFail: (f) => warns.push(f),
  });
  assert.deepEqual(seen, ['INDPRO'], '호스트 전체 실패가 확인되면 나머지 시리즈는 다시 시도하지 않는다');
  assert.equal(res.failed.length, BACKTEST_IDS.length, '모든 시리즈가 폴백 실패로 기록');
  assert.equal(res.failed[0].series, 'INDPRO');
  assert.equal(res.failed[0].reason, 'HTTP 403');
  assert.equal(res.failed[0].skipped, false);
  assert.ok(res.failed.slice(1).every((f) => f.skipped === true && f.reason === 'HTTP 403'), '나머지는 같은 사유로 생략');
  assert.deepEqual(res.failed.find((f) => f.series === 'FEDFUNDS').blocks, [], '소비처 없는 FEDFUNDS');
  assert.equal(res.macroFallback, true);
  assert.equal(res.filtersFallback, true);
  assert.equal(res.profitFallback, true);
  assert.deepEqual(res.failedIndicatorIds.sort(), ['us-10', 'us-4', 'us-5', 'us-6', 'us-7', 'us-8', 'us-9']);
  assert.deepEqual(res.series, {}, '실패한 시리즈는 새 값을 만들지 않는다');
  assert.equal(warns.length, BACKTEST_IDS.length);
});

test('collectFredSeries — 정상 수집이면 폴백 없음(live)', async () => {
  const res = await collectFredSeries({
    ids: BACKTEST_IDS,
    fetchSeries: async (id) => [{ d: '2026-11-01', v: 1, id }],
    prev: null,
  });
  assert.deepEqual(res.failed, []);
  assert.equal(res.macroFallback, false);
  assert.equal(res.filtersFallback, false);
  assert.equal(res.profitFallback, false);
  assert.deepEqual(res.failedIndicatorIds, []);
  assert.equal(Object.keys(res.series).length, BACKTEST_IDS.length);
});

test('collectFredSeries — 직전 파일에 폴백할 값이 없으면 예외(기존처럼 중단)', async () => {
  await assert.rejects(
    () =>
      collectFredSeries({
        ids: ['INDPRO', 'UNRATE'],
        fetchSeries: async () => {
          throw new Error('HTTP 403');
        },
        prev: null,
      }),
    /INDPRO 수집 실패\(HTTP 403\) \+ 직전 data\/backtest\.json 폴백 불가/,
  );
});

test('collectFredSeries — 단일 시리즈 형식 오류는 다른 시리즈를 계속 받고 그 시리즈만 폴백한다', async () => {
  const prev = prevBacktest();
  const seen = [];
  const res = await collectFredSeries({
    ids: ['INDPRO', 'CPATAX', 'UNRATE'],
    fetchSeries: async (id) => {
      seen.push(id);
      if (id === 'CPATAX') throw new Error('FRED: unexpected payload for CPATAX');
      return [{ d: '2026-11-01', v: 1 }];
    },
    prev,
  });
  assert.deepEqual(seen, ['INDPRO', 'CPATAX', 'UNRATE'], '형식 오류는 호스트 전체 실패가 아니다');
  assert.deepEqual(Object.keys(res.series).sort(), ['INDPRO', 'UNRATE']);
  assert.equal(res.failed.length, 1);
  assert.equal(res.failed[0].series, 'CPATAX');
  assert.equal(res.profitFallback, true);
  assert.equal(res.macroFallback, false);
});

/* ---------------- 지표 병합·검증 ---------------- */

test('mergeIndicatorsWithFallback — 실패한 지표만 직전 값으로 바꿔 끼우고 새 값은 건드리지 않는다', () => {
  const prevBlock = prevBacktest().indicatorsAuto;
  const prevUs5 = prevBlock.indicators.find((i) => i.id === 'us-5');
  const fresh = [
    { id: 'us-4', auto: true, current: 4.28, prior: 2.22, obsDate: '2026-09-30' },
    { id: 'us-5', failed: 'FRED UNRATE 응답 없음' },
    { id: 'us-7', auto: true, current: 2.9, prior: 2.5, obsDate: '2026-11-30' },
  ];
  const merged = mergeIndicatorsWithFallback(fresh, prevBlock, new Set(['us-5']));
  assert.deepEqual(merged[0], fresh[0], '새로 받은 지표는 그대로');
  assert.equal(merged[1].id, 'us-5');
  assert.equal(merged[1].current, prevUs5.current, '직전 값 그대로');
  assert.equal(merged[1].obsDate, prevUs5.obsDate);
  assert.equal(merged[1].fallback, true);
  assert.match(merged[1].fallbackReason, /직전 data\/backtest\.json/);
  assert.equal(prevUs5.fallback, undefined, '직전 객체를 변형하지 않는다');
  assert.deepEqual(merged[2], fresh[2]);

  /* 직전 블록에 그 지표가 없으면 실패 상태 그대로 둔다(값을 지어내지 않는다) */
  const noPrev = mergeIndicatorsWithFallback(fresh, { indicators: [] }, ['us-5']);
  assert.equal(noPrev[1].failed, 'FRED UNRATE 응답 없음');
});

test('validateMergedIndicators — 폴백 항목은 경과일 검사를 면제하되 값·관측일은 확인한다', () => {
  const mk = (id, over = {}) => ({ id, auto: true, current: 1, prior: 2, obsDate: '2026-12-01', ...over });
  const fresh = [mk('us-4'), mk('us-5'), mk('us-6'), mk('us-7'), mk('us-8'), mk('us-9')];
  const oldFallback = mk('us-10', { obsDate: '2025-01-31', fallback: true });
  assert.deepEqual(validateMergedIndicators([...fresh, oldFallback], '2026-12-19'), [], '폴백 항목의 오래된 관측일은 문제로 잡지 않는다');

  const staleFresh = [mk('us-4'), mk('us-5'), mk('us-6'), mk('us-7'), mk('us-8'), mk('us-9', { obsDate: '2026-01-31' }), oldFallback];
  assert.ok(validateMergedIndicators(staleFresh, '2026-12-19').some((p) => p.includes('us-9')), '새로 받은 값이 오래되면 기존 가드가 잡는다');

  const brokenFallback = mk('us-10', { current: null, fallback: true });
  assert.ok(validateMergedIndicators([...fresh, brokenFallback], '2026-12-19').some((p) => p.includes('us-10')), '폴백 값이 비면 잡는다');

  assert.ok(validateMergedIndicators([mk('us-4')], '2026-12-19').some((p) => p.includes('성공')), '전체 성공 5개 미만은 잡는다');
});

/* ---------------- meta 기록 ---------------- */

test('buildFredSourceMeta·buildFreshnessFred — live 여부·사유·직전에서 가져온 블록을 남긴다', () => {
  const live = buildFredSourceMeta({ failed: [] });
  assert.equal(live.live, true);
  assert.equal(live.failed, undefined);
  assert.deepEqual(buildFreshnessFred([]), { used: false, series: [] });

  const failed = [
    { series: 'INDPRO', reason: 'HTTP 403', blocks: ['macro'] },
    { series: 'DGS10', reason: 'HTTP 403', blocks: ['filters'] },
  ];
  const meta = buildFredSourceMeta({ failed });
  assert.equal(meta.live, false);
  assert.equal(meta.reason, 'HTTP 403');
  assert.equal(meta.failed.length, 2);
  assert.deepEqual(meta.failed[0], { series: 'INDPRO', reason: 'HTTP 403', keptFrom: ['macro'] });
  assert.equal(meta.note, FRED_FALLBACK_NOTE);
  assert.match(meta.note, /값을 새로 만들지 않았/);
  assert.match(meta.note, /Yahoo Finance 주식·ETF 종가는 정상 반영/);

  const fresh = buildFreshnessFred(failed);
  assert.equal(fresh.used, true);
  assert.deepEqual(fresh.series, ['INDPRO', 'DGS10']);
});

/* ---------------- build_cycle 미국 축 폴백 ---------------- */

test('fredFallbackUs — 직전 cycle.json 미국 축이 있으면 그대로 유지하고 live:false·사유를 남긴다', () => {
  const prev = json('data/cycle.json');
  const fb = fredFallbackUs(prev, new Error('HTTP 403'));
  assert.ok(fb && fb.us, '실제 cycle.json 으로 폴백 가능');
  assert.equal(fb.us, prev.us, '미국 블록은 직전 객체 그대로(재계산 없음)');
  assert.equal(fb.v26, prev.v26, 'v26(미국 의존)도 직전 블록 그대로');
  assert.equal(fb.source.live, false);
  assert.equal(fb.source.reason, 'HTTP 403');
  assert.equal(fb.source.note, CYCLE_US_FALLBACK_NOTE);
  assert.match(fb.source.note, /직전 data\/cycle\.json 의 미국 축을 그대로 유지/);
  assert.match(fb.source.note, /한국 축·시세는 정상 갱신/);

  assert.equal(fredFallbackUs(null, 'HTTP 403'), null);
  assert.equal(fredFallbackUs({}, 'HTTP 403'), null);
  assert.equal(fredFallbackUs({ us: null }, 'HTTP 403'), null);
  assert.equal(fredFallbackUs({ us: { current: {}, rows: [] } }, 'HTTP 403'), null);
});

/* ---------------- 배선 ---------------- */

test('배선 — build_backtest·build_cycle 이 FRED 폴백 모듈을 쓰고 폴백 사실을 meta 에 남긴다', () => {
  const bt = read('tools/build_backtest.mjs');
  assert.ok(bt.includes("from './lib/fred-fallback.mjs'"), 'fallback 모듈 import');
  assert.ok(bt.includes('collectFredSeries({'), 'FRED 수집은 폴백 래퍼를 통한다');
  assert.ok(bt.includes('fredSource: buildFredSourceMeta('), 'meta.fredSource');
  assert.ok(bt.includes('fredFallback: buildFreshnessFred('), 'meta.freshness.fredFallback');
  assert.ok(bt.includes('mergeIndicatorsWithFallback('), '지표 병합');
  assert.ok(bt.includes('if (macroFallbackUsed)'), 'macro 블록 폴백');
  assert.ok(bt.includes('if (filtersFallbackUsed)'), 'filters 블록 폴백');
  assert.ok(bt.includes('if (profitFallbackUsed'), 'profitFallback 블록 폴백');
  /* Yahoo 시장 자료는 폴백하지 않는다 — 실패하면 기존처럼 중단(throw) */
  assert.match(bt, /for \(const s of \[\.\.\.US_SYMBOLS, \.\.\.KR_SYMBOLS, 'KRW=X'\]\) market\[s\] = await yahoo\(s\);/);

  const cy = read('tools/build_cycle.mjs');
  assert.ok(cy.includes("from './lib/fred-fallback.mjs'"), 'cycle fallback import');
  assert.ok(cy.includes('fredFallbackUs(prev, e)'), 'FRED 실패 시 미국 축 폴백');
  assert.ok(cy.includes('usSource,'), 'meta.usSource 기록');
  assert.ok(cy.includes("us: usBlock,"), '미국 블록은 라이브/폴백 공통 변수');
  /* 기존 라이브 수집 호출은 그대로 남아 있다(회귀 방지) */
  for (const id of ['CFNAIMA3', 'NFCI', 'DGS10', 'INDPRO', 'CPATAX']) {
    if (id === 'CPATAX') continue; /* CPATAX 는 build_backtest 에서 받는다 */
    assert.ok(cy.includes(`await fred('${id}')`) || bt.includes(`'${id}'`), `${id} 수집`);
  }
});
