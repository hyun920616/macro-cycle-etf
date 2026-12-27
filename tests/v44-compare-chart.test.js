/**
 * 2026-12-24 v44 — 3번 탭 '전략 비교' 카드에 6전술 비교 차트(올웨더 · 60/40 · S&P 500 100% 벤치마크 추가) + 요약 비교표
 *
 * 검증 항목
 *  - 내장 데이터(app.js V44_COMPARE_SERIES) = audit/core45/v44-compare-series.json
 *  - 6전술 구성: AllStatic-Def10-K75 · ① Dual-K75 · L0 · 올웨더 · 60/40 · S&P 500 100%,
 *    기본 표시 4개(AllStatic-Def10-K75 · ① Dual-K75 · 올웨더 · S&P 500 100%) · 나머지(L0·60/40)는 꺼진 채 시작
 *  - 시계열: 월별(전 기간 266개월 2004-11-30~2026-12-18 · 공통기간 111개월 2017-10-31~2026-12-18),
 *    6전술 같은 날짜·같은 납입원금, 평가액(억 원) 끝값 = summary.value/1e8, 낙폭 최저 = 일별 MDD(반올림) 일치
 *  - 재현성: 기존 3전술(AllStatic-Def10-K75 · ① Dual-K75 · L0) 수치가 v43 실측(strategy-compare-summary.json)과 같다
 *  - 벤치마크 가정 주석: 올웨더 '원자재 미포함 프록시'(금 15%) · ISA 두 계좌 국내 상장 프록시 · 세금 기준
 *  - UI: SVG(외부 CDN 없음) · 기간/지표 토글 · 6개 전술 칩 ON/OFF · 요약표 6행 7열(.tbl-wrap 가로 스크롤) ·
 *    토글 상태별 렌더(공통기간 · MDD · L0 켜기 · 전부 끄기 안내문)
 *  - sw.js 캐시 v44
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const readJSON = (rel) => JSON.parse(read(rel));
const app = read('app/app.js');
const sw = read('app/sw.js');
const D = readJSON('audit/core45/v44-compare-series.json');
const V43 = readJSON('audit/core45/strategy-compare-summary.json');

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct1 = (v) => (v == null || !isFinite(v) ? '—' : Number(v).toFixed(1).replace('-', '−') + '%');
const wonShort = (v) => (v >= 1e8 ? (v / 1e8).toFixed(1) + '억원' : v >= 1e4 ? Math.round(v / 1e4).toLocaleString('ko-KR') + '만원' : String(v));
const btMoneyCompact = (v, cur) => (cur === 'USD' ? '$' + Math.round(v).toLocaleString('en-US') : wonShort(v));

/* 카드 렌더 하네스 — app.js 의 btPresetCompareCard ~ renderBacktest 사이(v44 차트 함수 포함)를 그대로 평가한다. */
function loadCard() {
  const src = app.slice(app.indexOf('  function btPresetCompareCard() {'), app.indexOf('  function renderBacktest() {'));
  return new Function(
    'STRATEGY_COMPARE', 'STRATEGY_PRESETS', 'strategyPreset', 'defaultStrategyPreset', 'PRESET_DEFAULT', 'esc', 'pct1', 'wonShort', 'btMoneyCompact', 'tab', 'V44_COMPARE_SERIES', 'measuredNowNoteHtml',
    src + '\nreturn { card: btPresetCompareCard, box: v44ChartBoxHtml, table: v44SummaryTableHtml, state: function () { return { win: v44Win, metric: v44Metric, on: v44On }; }, setWin: function (w) { v44Win = w; }, setMetric: function (m) { v44Metric = m; }, toggle: function (k) { v44On[k] = !v44On[k]; } };',
  );
}
const PRESETS = [{ id: 'allstatic-def10-k75', short: 'AllStatic-Def10-K75' }, { id: 'dual-k75', short: '① Dual-K75' }];
function newHarness(embedded) {
  const fn = loadCard();
  return fn(V43, PRESETS, 'allstatic-def10-k75', 'allstatic-def10-k75', 'allstatic-def10-k75', esc, pct1, wonShort, btMoneyCompact, 'us-direct', embedded, () => '');
}

test('V44-1 내장 V44_COMPARE_SERIES = audit/core45/v44-compare-series.json · 6전술·기본 표시 4개·색 구분', () => {
  const s = app.indexOf('  var V44_COMPARE_SERIES = ');
  const e = app.indexOf(';\n', s);
  assert.ok(s > -1 && e > s, 'V44_COMPARE_SERIES 데이터 마커');
  const embedded = JSON.parse(app.slice(s + '  var V44_COMPARE_SERIES = '.length, e));
  assert.deepEqual(embedded, D);
  assert.equal(D.schema, 'v44-compare-series/v1');
  assert.deepEqual(D.strategies.map((x) => x.key), ['allstatic-def10-k75', 'dual-k75', 'l0', 'all-weather', 'sixty-forty', 'sp500']);
  assert.deepEqual(D.strategies.map((x) => x.short), ['AllStatic-Def10-K75', '① Dual-K75', 'L0', '올웨더', '60/40', 'S&P 500 100%']);
  assert.deepEqual(D.strategies.filter((x) => x.defaultOn).map((x) => x.key), ['allstatic-def10-k75', 'dual-k75', 'all-weather', 'sp500'], '기본 표시 = AllStatic-Def10-K75 · ① Dual-K75 · 올웨더 · S&P 500 100%');
  assert.equal(new Set(D.strategies.map((x) => x.color)).size, 6, '전술마다 다른 색');
  assert.ok(D.strategies.slice(0, 2).every((x) => x.kind === 'operating'));
  assert.equal(D.strategies[2].kind, 'reference');
  assert.ok(D.strategies.slice(3).every((x) => x.kind === 'benchmark'));
  assert.ok(D.meta.windows.full.start === '2004-11-18' && D.meta.windows.full.end === '2026-12-18');
  assert.ok(D.meta.windows.y2017.start === '2017-10-17' && D.meta.windows.y2017.end === '2026-12-18');
});

test('V44-2 월별 시계열 — 266/111개월 · 6전술 같은 날짜·같은 납입원금 · 끝값·최저 낙폭이 요약과 맞는다', () => {
  assert.equal(D.series.dates.full.length, 266);
  assert.equal(D.series.dates.full[0], '2004-11-30');
  assert.equal(D.series.dates.full[265], '2026-12-18');
  assert.equal(D.series.dates.y2017.length, 111);
  assert.equal(D.series.dates.y2017[0], '2017-10-31');
  assert.equal(D.series.dates.y2017[110], '2026-12-18');
  for (const w of ['full', 'y2017']) {
    assert.deepEqual(D.series.contributed[w], D.series.contributed.full && w === 'full' ? D.series.contributed.full : D.series.contributed.y2017);
    for (const s of D.strategies) {
      const se = D.series.strategies[s.key][w];
      assert.equal(se.value.length, D.series.dates[w].length, `${s.key} ${w} value`);
      assert.equal(se.uv.length, D.series.dates[w].length, `${s.key} ${w} uv`);
      assert.equal(se.mdd.length, D.series.dates[w].length, `${s.key} ${w} mdd`);
      assert.ok(se.value.every((v) => Number.isFinite(v) && v >= 0));
      assert.ok(se.uv.every((v) => Number.isFinite(v) && v > 0));
      assert.ok(se.mdd.every((v) => v <= 0));
      /* 평가액 끝값 = summary.value / 1e8 (0.01억 반올림) */
      assert.ok(Math.abs(se.value[se.value.length - 1] - s.summary[w].value / 1e8) <= 0.011, `${s.key} ${w} 끝값`);
      /* 낙폭 최저 = 일별 정밀 MDD (0.1% 반올림) */
      assert.ok(Math.abs(Math.min(...se.mdd) - s.summary[w].mddPrecise) <= 0.11, `${s.key} ${w} 최저 낙폭`);
      /* 납입원금 끝값 = contributed / 1e8 */
      assert.ok(Math.abs(D.series.contributed[w][D.series.contributed[w].length - 1] - s.summary[w].contributed / 1e8) <= 0.011);
    }
  }
  /* 6전술 같은 스케줄: 납입원금은 전 기간 6.86억(685,904,800원) · 공통 3.62억 */
  assert.equal(D.series.contributed.full[265], 6.86);
  assert.equal(D.series.contributed.y2017[110], 3.62);
});

test('V44-3 재현성 — 기존 3전술 수치가 v43 실측(strategy-compare-summary.json)과 같다', () => {
  const map = { 'allstatic-def10-k75': 'AllStatic-Def10-K75', 'dual-k75': 'Dual-K75_Core45', l0: 'L0' };
  for (const [key, combo] of Object.entries(map)) {
    const st = D.strategies.find((x) => x.key === key);
    for (const w of ['full', 'y2017']) {
      const a = st.summary[w], b = V43.integrated[combo][w];
      assert.equal(a.twr, b.cagr, `${key} ${w} TWR`);
      assert.equal(a.xirrAfterTax, b.xirrPostIsaTaxGeneral, `${key} ${w} 세후 XIRR`);
      assert.equal(a.mddPrecise, b.mdd.precise, `${key} ${w} MDD`);
      assert.equal(a.postIsaTaxTakeHomeGeneral, b.postIsaTaxTakeHomeGeneral, `${key} ${w} 세후 최종자산`);
      assert.equal(a.turnover, b.turnover, `${key} ${w} 회전율`);
    }
  }
  assert.equal(D.meta.parity.allMatch, true);
  assert.equal(D.meta.parity.integratedRows, 10);
  assert.equal(D.meta.parity.perAccountRows, 18);
  assert.ok(D.meta.parityNote.includes('100% 일치'));
});

test('V44-4 벤치마크 구성·프록시·세금 주석 — 올웨더 원자재 미포함 프록시(금 15%) · 60/40 · S&P 500 100%', () => {
  const aw = D.strategies.find((x) => x.key === 'all-weather');
  const sf = D.strategies.find((x) => x.key === 'sixty-forty');
  const sp = D.strategies.find((x) => x.key === 'sp500');
  assert.ok(aw.rule.includes('30%') && aw.rule.includes('40%') && aw.rule.includes('15%'), '올웨더 30/40/15/15');
  assert.ok(aw.rule.includes('원자재 7.5%') && aw.rule.includes('금'), '원자재→금 합산 프록시 명시');
  assert.ok(aw.proxy.includes('원자재 미포함 프록시'));
  assert.ok(sf.rule.includes('60%') && sf.rule.includes('40%'));
  assert.ok(sp.rule.includes('100%') && sp.rule.includes('379800'));
  assert.ok(D.meta.proxyNote.includes('원자재 미포함 프록시') && D.meta.proxyNote.includes('금(GLD·0064K0)'));
  assert.ok(D.meta.proxyNote.includes('379800') && D.meta.proxyNote.includes('484790') && D.meta.proxyNote.includes('0091C0') && D.meta.proxyNote.includes('0064K0'));
  assert.ok(D.meta.proxyNote.includes('한국 ISA') && D.meta.proxyNote.includes('ISA 두 계좌'));
  assert.ok(D.meta.benchNote.includes('같은 3계좌 납입 스케줄') && D.meta.benchNote.includes('같은 세금'));
  assert.ok(D.meta.taxNote.includes('ISA') && D.meta.taxNote.includes('9.9%') && D.meta.taxNote.includes('22%'));
  assert.ok(D.meta.seriesNote.includes('낙폭') && D.meta.seriesNote.includes('일별 고점'));
  /* 수치 방향 점검 — 올웨더는 주식 30%대 · S&P 500 100%는 평균 주식 100% · S&P 500 MDD가 올웨더보다 깊다 */
  assert.ok(aw.summary.full.avgEquityPct < 35 && sp.summary.full.avgEquityPct >= 99 && sp.summary.full.mddPrecise < aw.summary.full.mddPrecise);
  assert.ok(sf.summary.full.avgEquityPct > 58 && sf.summary.full.avgEquityPct < 64);
});

test('V44-5 앱 코드 — 카드 안 차트·요약표 · 외부 CDN 없음 · SVG · 토글 위임 · sw.js 캐시 v44', () => {
  const card = app.slice(app.indexOf('  function btPresetCompareCard() {'), app.indexOf('  function renderBacktest() {'));
  assert.ok(card.includes('6전술 비교 차트') && card.includes('6전술 요약 비교표'));
  assert.ok(card.includes('v44ChartBoxHtml()') && card.includes('v44SummaryTableHtml()'));
  assert.ok(card.includes('id="v44-chart-box"'));
  assert.ok(card.includes('<svg class="v44-chart"') && card.includes('viewBox="0 0 '));
  assert.ok(card.includes('data-v44-win="') && card.includes('data-v44-metric="') && card.includes('data-v44-chip="'));
  assert.ok(!/https?:\/\//.test(card), '외부 CDN·URL 없음');
  assert.ok(!card.includes('3전략'), '옛 3전략 문구 없음');
  assert.ok(card.includes("'y2017', '공통기간 2017~2026'") && card.includes("'full', '전 기간 2004~2026'"));
  assert.ok(card.includes('평가액(억 원)') && card.includes('수익률(TWR %)') && card.includes('낙폭(MDD %)'));
  assert.ok(card.includes('var v44On = {') && card.includes("'allstatic-def10-k75': true") && card.includes("'l0': false") && card.includes("'sixty-forty': false"));
  const click = app.slice(app.indexOf("document.getElementById('backtest').addEventListener('click'"), app.indexOf("document.getElementById('backtest').addEventListener('input'"));
  assert.ok(click.includes('data-v44-win') && click.includes('data-v44-metric') && click.includes('data-v44-chip'));
  assert.ok(click.includes("getElementById('v44-chart-box')") && click.includes('v44ChartBoxHtml()'));
  assert.match(sw, /const CACHE = 'macro-cycle-v\d+';/);
  assert.ok(sw.includes('v44') && sw.includes('6전술 비교 차트') && sw.includes('올웨더') && sw.includes('60/40') && sw.includes('S&P 500 100%'));
  assert.ok(sw.includes('원자재 미포함 프록시') && sw.includes('v44-compare-series.json'));
});

test('V44-6 카드 렌더 — 기본 4선(AllStatic·①·올웨더·S&P 500) + 납입원금 점선 · 칩 6개 중 4개 ON · 요약표 6행 7열', () => {
  const h = newHarness(D);
  const html = h.card();
  assert.ok(html.includes('<svg class="v44-chart"'));
  assert.equal((html.match(/class="v44-line"/g) || []).length, 4, '기본 표시 4전술 선');
  assert.equal((html.match(/class="v44-contrib"/g) || []).length, 1, '납입원금 점선');
  assert.equal((html.match(/data-v44-chip="/g) || []).length, 6, '칩 6개');
  assert.equal((html.match(/class="v44-chip on"/g) || []).length, 4, '기본 ON 칩 4개');
  assert.ok(html.includes('aria-label="6전술 비교 차트 — 누적 평가액(억 원) · 전 기간 2004-11~2026-12"'));
  /* 기본 상태 */
  assert.deepEqual(h.state().on, { 'allstatic-def10-k75': true, 'dual-k75': true, l0: false, 'all-weather': true, 'sixty-forty': false, sp500: true });
  /* 요약표 헤더 7열 · 6행 */
  const tbl = h.table();
  for (const th of ['TWR', '세후 XIRR', 'MDD 전 기간', 'MDD 공통 2017~', '세후 최종자산', '연 회전율']) assert.ok(tbl.includes('>' + th + '<'), th);
  assert.equal((tbl.match(/<tr class="v44-/g) || []).length, 6, '요약표 6행');
  assert.ok(tbl.includes('<table class="tbl bt-preset-tbl v44-tbl">'));
  /* 실측 수치(전 기간 TWR · 세후 XIRR · MDD 전 기간 · MDD 공통 · 세후 최종자산 · 연 회전율) */
  assert.ok(tbl.includes('10.8%') && tbl.includes('11.5%') && tbl.includes('−21.3%') && tbl.includes('−22.8%') && tbl.includes('25.3억원') && tbl.includes('×3.69') && tbl.includes('7.2%'));
  assert.ok(tbl.includes('11.0%') && tbl.includes('11.8%') && tbl.includes('−22.9%') && tbl.includes('26.3억원'));
  assert.ok(tbl.includes('7.7%') && tbl.includes('6.8%') && tbl.includes('−17.3%') && tbl.includes('14.3억원') && tbl.includes('×2.09'));
  assert.ok(tbl.includes('8.7%') && tbl.includes('−16.1%') && tbl.includes('18.5억원'));
  assert.ok(tbl.includes('11.7%') && tbl.includes('13.0%') && tbl.includes('−30.2%') && tbl.includes('30.8억원') && tbl.includes('×4.50') && tbl.includes('3.3%'));
  assert.ok(tbl.includes('원자재 미포함 프록시') && tbl.includes('프록시 주석') && tbl.includes('벤치마크 3전술 가정'));
  /* 카드 안에 차트 → 요약표 순서 */
  assert.ok(html.indexOf('6전술 비교 차트') < html.indexOf('6전술 요약 비교표'));
});

test('V44-7 토글 동작 — 공통기간·MDD·L0 켜기·전부 끄기 안내문', () => {
  const h = newHarness(D);
  /* 기간 토글: 공통기간 y2017 */
  h.setWin('y2017');
  let box = h.box();
  assert.ok(box.includes('data-v44-win="y2017" class="on"') && box.includes('aria-pressed="true"'));
  assert.ok(box.includes('공통기간 2017-10~2026-12'));
  assert.equal((box.match(/class="v44-line"/g) || []).length, 4);
  /* 지표 토글: 낙폭 MDD — 축이 % 로 바뀌고 납입원금 점선은 사라진다 */
  h.setMetric('mdd');
  box = h.box();
  assert.ok(box.includes('data-v44-metric="mdd" class="on"'));
  assert.ok(box.includes('낙폭(MDD %)') && box.includes('aria-label="6전술 비교 차트 — 낙폭(MDD %) · 공통기간 2017-10~2026-12"'));
  assert.equal((box.match(/class="v44-contrib"/g) || []).length, 0);
  assert.ok(box.includes('−30%') && box.includes('0%'), 'MDD 축 눈금');
  assert.ok(!box.includes('>2026</text>'), '마지막 해 1월 눈금은 마지막 눈금(2026-12)과 겹치지 않게 뺀다');
  /* 전술 칩: L0 켜기 → 5선, 60/40 켜기 → 6선 */
  h.toggle('l0');
  assert.equal((h.box().match(/class="v44-line"/g) || []).length, 5);
  h.toggle('sixty-forty');
  assert.equal((h.box().match(/class="v44-line"/g) || []).length, 6);
  /* 수익률 TWR 토글 */
  h.setMetric('twr');
  box = h.box();
  assert.ok(box.includes('누적 수익률(TWR)') && box.includes('%'));
  assert.equal((box.match(/class="v44-contrib"/g) || []).length, 0);
  /* 전부 끄면 안내문 */
  for (const s of D.strategies) h.toggle(s.key);
  box = h.box();
  assert.equal((box.match(/class="v44-line"/g) || []).length, 0);
  assert.ok(box.includes('켜진 전술이 없습니다'));
});

test('V44-8 운영 경계 보존 — 1번 탭 운영 2버튼·저장 키·다른 카드 구조는 그대로', () => {
  const presetsBlock = app.slice(app.indexOf('var STRATEGY_PRESETS = ['), app.indexOf('/* 운영 버튼 아님'));
  assert.equal((presetsBlock.match(/id: '/g) || []).length, 2, '운영 버튼은 딱 2개');
  assert.ok(app.includes("var PRESET_STORE = 'mcpwa.strategyPreset.v1';"));
  assert.ok(app.includes("var PRESET_DEFAULT_STORE = 'mcpwa.strategyDefault.v1';"));
  assert.ok(app.includes("var PRESET_DEFAULT = 'allstatic-def10-k75';"));
  assert.ok(app.includes("function btPresetCompareCard()") && app.includes('한눈에 — 3계좌 통합 (원화) · 운영 2개 + L0 참고'));
  /* 차트 데이터는 운영 계산·저장 경로를 건드리지 않는다 — V44 데이터는 읽기 전용 상수 하나뿐 */
  assert.equal((app.match(/var V44_COMPARE_SERIES = /g) || []).length, 1);
  assert.equal((app.match(/V44_COMPARE_SERIES/g) || []).length >= 4, true);
});
