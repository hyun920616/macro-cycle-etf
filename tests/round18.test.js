/**
 * 18라운드 4자 만장일치 합의안 ①~⑥ 을 코드·데이터·화면 문구로 고정한다.
 *  - ①C6 기본 ON(실전 비중 적용은 승인 전) ②C7 기본 OFF·B안 기본값 ③C8 표시용만
 *  - ④C9 이중 게이트 4단 표기 ⑤10지표 자동 7개·as_of·ISM 경과일 배지 ⑥D11 참고 표시
 * 화면 렌더는 tools/check_step3.py · tools/check_cycle.py 가 본다(여기서는 소스·계산·데이터).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  C6_CAPS,
  C7_A,
  C7_B,
  applyRiskyCap,
  applyAutumnBond,
  capForDrawdown,
  createC7State,
  makeFilterTransform,
  summarizeFilterRun,
  prevMonth,
} from '../engine/filters.js';
import { computeIndicators, validateIndicators, parseFredRows } from '../tools/lib/indicators.mjs';
import { dataQuality } from '../engine/gates.js';
import { runBacktest } from '../engine/backtest.js';
import { seasonsForLiveTest } from './backtest-seasons.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const app = read('app/app.js');
const data = JSON.parse(read('data/backtest.json'));

const ACCOUNT = {
  keys: ['CORE', 'CYCLE1', 'DEFENSE1', 'DEFENSE2', 'TACTICAL'],
  roles: { CORE: 'CORE', CYCLE1: 'CYCLE', DEFENSE1: 'DEFENSE', DEFENSE2: 'DEFENSE', TACTICAL: 'TACTICAL' },
  targetsBySeason: {},
};

/* ---------------- ① C6 ---------------- */

test('18-① C6: 신호 0~4개 → 위험자산 상한 100/80/65/45/30', () => {
  assert.deepEqual(C6_CAPS, [100, 80, 65, 45, 30]);
});

test('18-① C6: 위험자산만 상한으로 자르고 줄인 만큼을 방어자산에 비중대로 돌린다', () => {
  const targets = { CORE: 40, CYCLE1: 20, DEFENSE1: 24, DEFENSE2: 16, TACTICAL: 0 };
  const out = applyRiskyCap(ACCOUNT, targets, 30);
  const risky = out.CORE + out.CYCLE1;
  assert.ok(Math.abs(risky - 30) < 1e-9, `위험자산 합계 ${risky}`);
  const total = Object.values(out).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(total - 100) < 1e-9, `합계 ${total}`);
  assert.ok(Math.abs(out.DEFENSE1 - 42) < 1e-9, '방어자산에 원래 비중대로 배분');
});

test('18-① C6: 상한 미달이면 목표비중을 그대로 쓴다(변형 없음)', () => {
  const targets = { CORE: 40, CYCLE1: 20, DEFENSE1: 24, DEFENSE2: 16, TACTICAL: 0 };
  const same = applyRiskyCap(ACCOUNT, targets, 100);
  assert.deepEqual(same, targets);
});

test('18-① makeFilterTransform: c6·c7 모두 끄면 목표비중이 완전히 그대로다', () => {
  const { transform, decisions } = makeFilterTransform({ account: ACCOUNT, signals: [], seasons: {}, c6: false, c7: false });
  const targets = { CORE: 50, CYCLE1: 10, DEFENSE1: 40 };
  const out = transform({ month: '2020-01', date: '2020-01-31', targets, unitValue: 1, peakUnit: 1, monthEnd: true });
  assert.deepEqual(out, targets);
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].cap, 100);
});

test('18-① makeFilterTransform: 월중에는 직전 월말 신호를, 월말에는 그 달 신호를 쓴다', () => {
  const signals = [
    { m: '2020-01', c: 0, cap: 100, b: false, n: true },
    { m: '2020-02', c: 4, cap: 30, b: false, n: false },
  ];
  const { transform } = makeFilterTransform({ account: ACCOUNT, signals, seasons: {}, c6: true, c7: false });
  const targets = { CORE: 60, CYCLE1: 20, DEFENSE1: 20, DEFENSE2: 0, TACTICAL: 0 };
  const mid = transform({ month: '2020-02', date: '2020-02-14', targets, unitValue: 1, peakUnit: 1, monthEnd: false });
  assert.ok(Math.abs(mid.CORE + mid.CYCLE1 - 80) < 1e-9, '2월 중에는 1월 신호(상한 100)');
  const end = transform({ month: '2020-02', date: '2020-02-28', targets, unitValue: 1, peakUnit: 1, monthEnd: true });
  assert.ok(Math.abs(end.CORE + end.CYCLE1 - 30) < 1e-9, '2월 말에는 2월 신호(상한 30)');
  assert.equal(prevMonth('2020-01'), '2019-12');
});

/* ---------------- ② C7 ---------------- */

test('18-② C7: -18% 단계는 B안에서 사라지고 A안에만 있다', () => {
  assert.ok(C7_A.some(([dd]) => dd === -18), 'A안에 -18 구간');
  assert.ok(!C7_B.some(([dd]) => dd === -18), 'B안에 -18 구간 없음');
  assert.equal(capForDrawdown(-0.19, C7_B), 65, 'B안: -19% 는 -15% 구간(65%)');
  assert.equal(capForDrawdown(-0.19, C7_A), 50, 'A안: -18% 구간이 있어 50%');
  assert.equal(capForDrawdown(-0.21, C7_B), 30, 'B안: -20% 아래는 30%');
  assert.equal(capForDrawdown(-0.09, C7_B), 100);
});

test('18-② C7: 복귀는 발동 낙폭 +3%p 회복 + 위험신호 정상일 때만 한 단계(+15)', () => {
  const c7 = createC7State('B');
  const at = (unitValue, normalized) => c7.at({ month: 'x', date: '2020-01-31', unitValue, peakUnit: 1, normalized });
  assert.equal(at(0.88, false), 80, '-12% → 80');
  assert.equal(at(0.84, false), 65, '-16% → 65');
  assert.equal(at(0.79, false), 30, '-21% → 30 (발동 낙폭 -21%)');
  assert.equal(at(0.83, false), 30, '회복만으로는 안 올린다(위험신호 정상 아님)');
  assert.equal(at(0.83, true), 45, '발동 낙폭 +3%p 회복 + 정상이면 +15 한 단계');
  assert.equal(at(0.91, true), 60, '다음 월말에 또 한 단계(+15, 최대 허용 80)');
});

test('18-② makeFilterTransform: 기본값은 B안이고, C7만 켜도 상한이 걸린다', () => {
  const ft = makeFilterTransform({ account: ACCOUNT, signals: [], seasons: {}, c6: false, c7: 'B' });
  assert.equal(ft.c7State.variant, 'B');
  const targets = { CORE: 60, CYCLE1: 20, DEFENSE1: 20, DEFENSE2: 0, TACTICAL: 0 };
  const out = ft.transform({ month: '2020-01', date: '2020-01-31', targets, unitValue: 0.85, peakUnit: 1, monthEnd: true });
  assert.ok(Math.abs(out.CORE + out.CYCLE1 - 65) < 1e-9, '-15% 낙폭 → 상한 65');
});

/* ---------------- ③ C8 ---------------- */

test('18-③ C8: 가을 장기채는 트리거가 서면 10%, 아니면 0% (자동 매수 없음)', () => {
  const targets = { CORE: 50, CYCLE1: 10, DEFENSE1: 25, DEFENSE2: 15, TACTICAL: 0 };
  const off = applyAutumnBond(ACCOUNT, targets, 0);
  assert.equal(off.TACTICAL, 0);
  const on = applyAutumnBond(ACCOUNT, targets, 10);
  assert.ok(Math.abs(on.TACTICAL - 10) < 1e-9);
  assert.ok(Math.abs(Object.values(on).reduce((a, b) => a + b, 0) - 100) < 1e-9);
  const ft = makeFilterTransform({
    account: ACCOUNT,
    signals: [{ m: '2020-09', c: 0, cap: 100, b: true, n: true }],
    seasons: { '2020-09': 'autumn' },
    c6: false,
    c7: false,
    c8: true,
  });
  const out = ft.transform({ month: '2020-09', date: '2020-09-30', targets, unitValue: 1, peakUnit: 1, monthEnd: true });
  assert.ok(Math.abs(out.TACTICAL - 10) < 1e-9, '가을 + 트리거 → 10%');
});

test('18-③ C8: 자동 매수·비중 변경 코드가 없다(표시 전용)', () => {
  const src = read('engine/filters.js');
  assert.ok(!/order|buy|매수 실행/i.test(src.replace(/자동 매수 없음|자동 매수는 넣지 않는다/g, '')), '주문 실행 코드 없음');
  assert.ok(app.includes('자동 매수는 넣지 않았습니다'));
  assert.ok(app.includes('정책금리 인하 전환 또는 실질금리 하락'), '재도입 조건 안내');
  assert.ok(app.includes('2022-07'), '2022-07 오발동 사례');
});

/* ---------------- ④ C9 ---------------- */

test('18-④ C9: 게이트 4단(통과·목표·도전·이중)과 미국 ISA 원화 단독 표기가 화면에 있다', () => {
  assert.ok(app.includes('목표 게이트 — 4단 표기'));
  for (const s of ['① 통과(Pass)', '② 목표(Target)', '③ 도전(15%)', '④ 이중 게이트', 'USD·KRW 동시 통과']) {
    assert.ok(app.includes(s), s);
  }
  assert.ok(app.includes('어떤 변형도 USD·KRW 동시 통과가 없었습니다'));
  assert.ok(app.includes('10.59%/−19.7%'), 'C6 적용 시 원화 단독 Target 통과');
  assert.ok(app.includes('9.41%/−37.4%'), '달러 기준 실패');
  assert.ok(app.includes('function btOtherCurrency'), '반대통화 환산을 직접 계산한다');
});

test('18-④ C9: 반대통화 환산이 데이터(fx)로 가능하다 — 계좌별 환율 길이 일치', () => {
  for (const [id, a] of Object.entries(data.accounts)) {
    assert.ok(Array.isArray(a.fx), `${id} fx`);
    assert.equal(a.fx.length, a.dates.length, `${id} fx 길이`);
    assert.ok(a.fx.filter((v) => v > 0).length > a.fx.length * 0.9, `${id} fx 값`);
  }
});

/* ---------------- ⑤ 10지표 자동 7 ---------------- */

const seriesOf = (pairs) => pairs.map(([d, v]) => ({ d, v }));

test('18-⑤ 자동 수집: GDP SAAR·실업률·고용증감·근원 CPI YoY·Fed 중간값·10Y-2Y·OAS', () => {
  const series = {
    GDPC1: seriesOf([['2026-04-01', 100], ['2026-07-01', 101], ['2026-10-01', 102.01]]),
    UNRATE: seriesOf([['2026-09-01', 4.2], ['2026-10-01', 4.1], ['2026-11-01', 4.0]]),
    PAYEMS: seriesOf([['2026-08-01', 158900], ['2026-09-01', 159050], ['2026-10-01', 159215], ['2026-11-01', 159209]]),
    CPILFESL: seriesOf(
      Array.from({ length: 16 }, (_, i) => {
        const d = new Date(Date.UTC(2025, 7 + i, 1));
        return [d.toISOString().slice(0, 10), 330 + i];
      }),
    ),
    DFEDTARU: seriesOf([['2026-10-28', 4], ['2026-10-29', 4], ['2026-12-09', 4], ['2026-12-10', 4.25], ['2026-12-11', 4.25]]),
    DFEDTARL: seriesOf([['2026-10-28', 3.75], ['2026-10-29', 3.75], ['2026-12-09', 3.75], ['2026-12-10', 4], ['2026-12-11', 4]]),
    T10Y2Y: seriesOf([['2026-12-09', 0.17], ['2026-12-10', 0.16], ['2026-12-11', 0.14]]),
    BAMLH0A0HYM2: seriesOf([['2026-12-08', 3.72], ['2026-12-09', 3.7], ['2026-12-10', 3.76]]),
  };
  const list = computeIndicators({ series, collectedAt: '2026-12-14' });
  const by = Object.fromEntries(list.map((i) => [i.id, i]));
  assert.equal(list.length, 7);
  assert.equal(by['us-4'].current, 4.06, `GDP SAAR ${by['us-4'].current}`);
  assert.equal(by['us-5'].current, 4.0);
  assert.equal(by['us-6'].current, -6, '고용 -6천명');
  assert.equal(by['us-7'].current, 3.6, `CPI YoY ${by['us-7'].current}`);
  assert.equal(by['us-8'].current, 4.125, 'Fed 중간값');
  assert.equal(by['us-8'].obsDate, '2026-12-10', 'FOMC 결정일');
  assert.equal(by['us-9'].current, 0.14);
  assert.equal(by['us-10'].current, 3.76);
  for (const ind of list) {
    assert.equal(ind.auto, true);
    assert.ok(ind.obsDate, `${ind.id} as_of`);
    assert.ok(ind.source, `${ind.id} 출처`);
  }
});

test('18-⑤ 근원 CPI 는 전년동월 값이 없는 달을 건너뛴다(값을 채우지 않는다)', () => {
  const rows = [];
  for (let i = 0; i < 18; i += 1) {
    // 2025-10 만 비운다(작년 동월 결측 사례)
    const d = new Date(Date.UTC(2025, 4 + i, 1));
    if (d.toISOString().slice(0, 7) === '2025-10') continue;
    rows.push([d.toISOString().slice(0, 10), 330 + i]);
  }
  const list = computeIndicators({ series: { CPILFESL: seriesOf(rows) }, collectedAt: '2026-12-14' });
  const cpi = list.find((i) => i.id === 'us-7');
  assert.ok(cpi.note.includes('전년동월비'), cpi.note);
  assert.ok(cpi.current != null && cpi.prior != null, 'current/prior 는 값이 있는 달로');
});

test('18-⑤ 검증: 실패·미래·오래된 값은 걸러 낸다', () => {
  const good = computeIndicators({
    series: {
      UNRATE: seriesOf([['2026-09-01', 4.2], ['2026-10-01', 4.1], ['2026-11-01', 4.0]]),
    },
    collectedAt: '2026-12-14',
  });
  const problems = validateIndicators(good, '2026-12-14');
  assert.ok(problems.some((p) => p.includes('성공')), '성공 5개 미만은 문제로 잡는다');
  assert.ok(parseFredRows('observation_date,UNRATE\n2026-11-01,4.0\n').length === 1);
});

test('18-⑤ 데이터: indicatorsAuto 가 실제 FRED 값 7개를 담고 있다', () => {
  const block = data.indicatorsAuto;
  assert.ok(block && Array.isArray(block.indicators), 'indicatorsAuto');
  const ok = block.indicators.filter((i) => !i.failed);
  assert.equal(ok.length, 7);
  const ids = ok.map((i) => i.id).sort();
  assert.deepEqual(ids, ['us-10', 'us-4', 'us-5', 'us-6', 'us-7', 'us-8', 'us-9']);
  for (const ind of ok) {
    assert.ok(ind.obsDate && ind.source && ind.collectedAt, `${ind.id} as_of·출처·수집일`);
  }
  // ISM 3종은 자동 대상이 아니다
  assert.ok(!ok.some((i) => ['us-1', 'us-2', 'us-3'].includes(i.id)));
});

test('18-⑤ dataQuality: 지표별 auto·collectedAt 을 행에 남긴다', () => {
  const indicators = [
    { id: 'us-1', label: 'ISM', current: 55, prior: 54, obsDate: '2026-10-31', allowDays: 45 },
    { id: 'us-5', label: '실업률', current: 4.0, prior: 4.1, obsDate: '2026-11-30', allowDays: 45, auto: true, collectedAt: '2026-12-14' },
  ];
  const dq = dataQuality('us', indicators, '2026-12-14', { kind: 'auto7-manual3', collectedAt: '2026-11-27' });
  assert.equal(dq.rows[0].auto, false);
  assert.equal(dq.rows[0].collectedAt, '2026-11-27', '수동은 스냅숏 수집일');
  assert.equal(dq.rows[1].auto, true);
  assert.equal(dq.rows[1].collectedAt, '2026-12-14', '자동은 지표별 수집일');
});

test('18-⑤ 화면: as_of·자동/수동·ISM 경과일 배지·직접 수정 안내', () => {
  assert.ok(app.includes("'as_of '"), 'as_of 표기');
  assert.ok(app.includes('최종 업데이트 D+'), '수동 경과일 배지');
  /* 19라운드 P0-1 — '자동 7 + 수동 3' 하드코딩을 없애고 지표에서 센 값(autoCount/manualCount)을 쓴다.
   * 여기서는 '화면에 자동/수동 개수를 조합해 적는 경로'가 남아 있는지만 본다(값은 round19.test.js). */
  assert.ok(app.includes("' · 자동 ' + autoCount + ' + 수동 ' + manualCount"), '자동/수동 개수 표기');
  assert.ok(app.includes('FRED'), '자동 출처 표기');
  assert.ok(app.includes('function macroWithAuto'), '자동 값을 픽스처 위에 덮는다');
  assert.ok(!app.includes('자동 갱신 대상이 아니라'), '자동 7개를 붙인 뒤로는 ‘자동 갱신 대상 아님’ 문구가 남지 않는다');
  assert.ok(app.includes('다음 수집에서 자동으로 들어오고'), '다음 발표 안내 문구');
});

/* ---------------- ⑥ D11 ---------------- */

test('18-⑥ D11: 한국 선행지수 3개월 모멘텀·국고3Y 스프레드가 참고로만 실린다', () => {
  const cycle = JSON.parse(read('data/cycle.json'));
  const ref = cycle.kr && cycle.kr.reference;
  assert.ok(ref && ref.lead && ref.spread, 'reference 블록');
  assert.ok(ref.lead.mom3 != null, '3개월 모멘텀');
  assert.ok(ref.spread.spreadPp != null, '국고3Y−기준금리');
  assert.ok(ref.rows.length >= 6, '최근 6개월 표');
  /* 특정 월을 박지 않고 — 표 안에서 기준금리가 있던 가장 최근 달에 국고3Y−기준금리 스프레드가 실린다 */
  const spreadRow = [...ref.rows].reverse().find((r) => r.spread != null);
  assert.ok(spreadRow, '기준금리·국고3Y가 있는 달의 스프레드가 실린다');
  assert.ok(spreadRow.base != null && spreadRow.y3 != null, `스프레드 재료 (${spreadRow.m})`);
  assert.ok(Math.abs(spreadRow.spread - (spreadRow.y3 - spreadRow.base)) < 0.011, `스프레드 = 국고3Y − 기준금리 (${spreadRow.m})`);
  assert.equal(ref.spread.m, spreadRow.m, 'reference.spread 는 최신 스프레드 달');
  assert.ok(ref.scope.includes('그대로 두었습니다'), '판정식 불변 표기');
  assert.ok(app.includes('참고 · 판정 미반영'));
  assert.ok(app.includes('function cyRefCard'));
  assert.ok(app.includes('기존 한국 판정식과 위 화면의 판정은 바꾸지 않았습니다'));
  // 판정은 그대로 — D11 은 판정 계산에 쓰이지 않는다
  assert.ok(!/function cyRefCard[\s\S]{0,1200}regimeFromAxes/.test(app));
});

/* ---------------- 시뮬레이션 수치(실측 재현) ---------------- */

test('18-실측: C6 를 켜면 백테스트 수치가 18라운드 실측과 같은 방향으로 움직인다', () => {
  const a = data.accounts['us-direct'];
  const signals = data.filters.accounts['us-direct'].months;
  const run = (c6) => {
    const seasonsLive = seasonsForLiveTest(data.macro.seasons, a.dates);
    const ft = makeFilterTransform({ account: a, signals, seasons: seasonsLive, c6, c7: false });
    const res = runBacktest({
      series: { dates: a.dates, prices: a.prices, seasons: seasonsLive },
      account: a,
      indexKey: a.indexKey,
      config: { mode: 'dca', amount: 1000, start: '2000-01-01', end: a.end, bandPp: 1, pause: { enabled: false }, withStarts: false, targetsTransform: ft.transform },
    });
    return { summary: summarizeFilterRun(ft.decisions), res };
  };
  const base = run(false);
  const c6 = run(true);
  assert.equal(base.summary.activeMonths, 0);
  assert.ok(c6.summary.activeMonths > 50, `C6 발동 ${c6.summary.activeMonths}개월`);
  assert.ok(c6.res.headline.mdd.pct >= base.res.headline.mdd.pct, 'C6 는 낙폭을 줄이거나 같다');
  assert.ok(c6.res.headline.twrAnnual <= base.res.headline.twrAnnual + 0.2, 'C6 는 수익률을 크게 올리지 않는다');
  // 계좌·기준 통화가 같은 비교(혼합 벤치마크)는 C6 영향을 받지 않는다
  assert.equal(base.res.headline.bench.twrAnnual, c6.res.headline.bench.twrAnnual);
});

test('18-실측: C6 월말 신호가 계좌 기간만큼 있다', () => {
  for (const [id, a] of Object.entries(data.accounts)) {
    const months = data.filters.accounts[id].months;
    const first = a.dates[0].slice(0, 7);
    const last = a.dates[a.dates.length - 1].slice(0, 7);
    assert.equal(months.length, Number(last.slice(0, 4)) * 12 + Number(last.slice(5, 7)) - (Number(first.slice(0, 4)) * 12 + Number(first.slice(5, 7))) + 1, `${id} 개월 수`);
    for (const m of months) {
      assert.ok(m.c >= 0 && m.c <= 4, `${m.m} 신호 개수`);
      assert.ok(C6_CAPS.includes(m.cap), `${m.m} 상한`);
    }
  }
});

/* ---------------- 배포·캐시 ---------------- */

test('18-배포: 캐시 버전 최신(40R 캐시 v31) · 데이터 번들은 네트워크 우선 · 번들에 filters 가 실린다', () => {
  const sw = read('app/sw.js');
  assert.match(sw, /macro-cycle-v\d+/);
  assert.ok(!sw.includes('macro-cycle-v19'), '이전 배포의 캐시가 남지 않게 v20 으로 올렸다');
  /* 자동 수집 데이터가 설치된 앱에도 닿도록 데이터 번들은 네트워크 우선 */
  assert.ok(sw.includes('DATA_ASSETS') && sw.includes('./backtest-data.js'));
  /* 실제 동작(네트워크 먼저·오류 응답 미저장)은 tests/sw-behavior.test.js 가 실행해서 본다 */
  assert.ok(sw.includes('isNetworkFirst(event.request) ? networkFirst(event) : cacheFirst(event)'), '데이터 요청 분기');
  const bundle = read('app/engine.bundle.js');
  assert.ok(bundle.includes('makeFilterTransform'), '엔진 번들에 filters');
  assert.ok(bundle.includes('filters,'), 'MCE.filters 노출');
  assert.ok(read('app/index.html').includes('backtest-data.js'));
});
