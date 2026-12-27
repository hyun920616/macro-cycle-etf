/**
 * 미국 직투 양도차익의 기준 — 환차익 · 귀속 연도 · 연말 경계 · 빈 국면에 사라지던 비교 카드 (2026-12-28)
 *  v48 첫 판에서 찾은 결함 셋을 손으로 검산한 숫자로 확인한다.
 *   (a) (현재가 − 평단) × 지금 환율 → 산 금액과 판 금액을 각각 그때 환율로 바꾼 뒤 뺀다(소득세법 시행령 제178조의5)
 *   (b) '올해 기실현 양도손익'에 연도가 없다 → 국내 결제일 기준 연도를 함께 저장하고, 해가 바뀌면 0부터 센다
 *   (c) 마지막 달 국면이 비면 3번 탭의 비교 카드와 시뮬레이션이 통째로 사라진다 → 앞 달까지 계산하고 이유를 적는다
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { read, readJSON, slice } from './v45-helpers.mjs';
import { STORE, bootApp } from './app-dom.mjs';
import { applyRiskyCap } from '../engine/filters.js';
import { enforceCycleCap } from '../engine/portfolio.js';

const app = read('app/app.js');
const H = new Function(
  'MCE',
  [['STRATEGY-PRESET-CORE'], ['V45-ACCRUAL-PLAN'], ['V48-HYBRID-SELL']].map(([m]) => slice(app, `/* ---- ${m}-START ---- */`, `/* ---- ${m}-END ---- */`)).join('\n') +
    '\nreturn { buildHybridSellPlan, hybridCostKrw, hybridYtdFor, HYBRID_SELL_NOTE };',
)({ filters: { applyRiskyCap }, portfolio: { enforceCycleCap } });
const { fgUsTaxYear } = new Function(slice(app, '/* ---- V45-FRESH-GATE-START ---- */', '/* ---- V45-FRESH-GATE-END ---- */') + '\nreturn { fgUsTaxYear };')();
const CAL = readJSON('data/market-calendars.json');

const USD = { id: 'us-direct', label: '미국 직투', taxTreatment: 'taxable' };
const W = { A: 60, B: 30, C: 10 };
/** A 가 70% — 목표 60% 까지 100주(11,000달러)가 넘친다. */
const rows = (a = {}, b = {}, c = {}) => [
  { etf: 'A', name: 'A', price: 110, heldQty: 700, heldValue: 77000, ...a },
  { etf: 'B', name: 'B', price: 110, heldQty: 200, heldValue: 22000, ...b },
  { etf: 'C', name: 'C', price: 110, heldQty: 100, heldValue: 11000, ...c },
];
const plan = (o) => H.buildHybridSellPlan({ weights: W, bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 1, accountMeta: USD, currency: 'USD', fxRate: 1400, ytdRealizedGainKrw: 0, ...o });
const get = (p, k = 'A') => p.rows.find((r) => r.etf === k);

/* ================= (a) 환차익 ================= */
test('T-01 환차익이 과세 차익에 들어간다 — 옛 계산이면 양도세 41만원이 나올 매도를 공제 안으로 줄인다', () => {
  /* 100달러에 1,100원일 때 사서, 지금 110달러 · 1,400원. 1주당 154,000 − 110,000 = 44,000원 */
  const p = plan({ rows: rows({ avgCost: 100, avgFx: 1100 }) });
  const a = get(p);
  assert.equal(a.costKrw, 110000);
  assert.equal(a.gainPerUnitKrw, 44000);
  assert.equal(a.qty, 56, '2,500,000 ÷ 44,000 = 56.8 → 56주');
  assert.equal(a.realizedGainKrw, 56 * 44000);
  assert.equal(a.hybridDeferredQty, 44);
  assert.equal(p.expectedTaxKrw, 0);
  /* 옛 계산: (110 − 100) × 1,400 = 14,000원/주 → 100주 모두 '공제 안'. 실제 차익은 440만원이라 세금 418,000원이 나온다 */
  assert.ok(100 * 14000 <= 2500000);
  assert.equal((100 * 44000 - 2500000) * 0.22, 418000);
  assert.match(a.reason, /1주당 취득 110,000원\(매입 환율 1,100\) → 지금 154,000원/);
});

test('T-02 달러로는 손실이지만 원화로는 이익이면 손실 매도로 보지 않는다', () => {
  const p = plan({ rows: rows({ price: 110, avgCost: 115, avgFx: 1100 }) }); /* 154,000 − 126,500 = +27,500원 */
  const a = get(p);
  assert.equal(a.hybridLossSell, false);
  assert.equal(a.gainPerUnitKrw, 27500);
  assert.equal(a.qty, 90, '2,500,000 ÷ 27,500 = 90.9 → 90주');
  assert.equal(p.lossSellCount, 0);
});

test('T-03 달러로는 이익이지만 원화로는 손실이면 전량 매도하고 공제 여력을 늘린다', () => {
  const p = plan({ fxRate: 1300, rows: rows({ avgCost: 105, avgFx: 1500 }) }); /* 143,000 − 157,500 = −14,500원 */
  const a = get(p);
  assert.equal(a.hybridLossSell, true);
  assert.equal(a.qty, 100);
  assert.equal(a.realizedGainKrw, -1450000);
  assert.equal(p.allowanceAfterKrw, 2500000 + 1450000);
});

test('T-04 원화 취득단가 → 종목 매입 환율 → 계좌 평균 매입 환율 순서로 읽고, 없으면 무엇이 없는지 말한다', () => {
  const c = (row, acctAvgFx, currency = 'USD') => { const r = H.hybridCostKrw(row, { currency, acctAvgFx }); return [r.krw, r.source]; };
  assert.deepEqual(c({ avgCost: 100, avgFx: 1200, costKrw: 119000 }, 1250), [119000, 'krw']);
  assert.deepEqual(c({ costKrw: 119000 }), [119000, 'krw'], '평단 없이 원화 취득단가만 있어도 된다');
  assert.deepEqual(c({ avgCost: 100, avgFx: 1200 }, 1250), [120000, 'row-fx']);
  assert.deepEqual(c({ avgCost: 100 }, 1250), [125000, 'account-fx']);
  assert.deepEqual(c({ avgCost: 100 }), [null, 'no-fx']);
  assert.deepEqual(c({ avgFx: 1200 }, 1250), [null, 'no-avg']);
  assert.deepEqual(c({ avgCost: 10000 }, undefined, 'KRW'), [10000, 'krw-account']);
  for (const bad of [0, -1, '', 'x', NaN, null]) assert.deepEqual(c({ avgCost: 100, avgFx: bad }), [null, 'no-fx'], String(bad));

  const hold = (o, re) => { const a = get(plan(o)); assert.equal(a.side, '유지'); assert.equal(a.sellHold, true); assert.match(a.holdReason, re); assert.match(a.sellReviewReason, /매도 보류/); };
  hold({ rows: rows({ avgCost: 100 }) }, /매입 환율\(또는 원화 취득단가\) 입력/);
  hold({ rows: rows() }, /평균단가 입력/);
  hold({ fxRate: null, rows: rows({ avgCost: 100, avgFx: 1100 }) }, /지금 환율을 읽지 못해/);
  hold({ sellBlock: '연말 결제일 경계', rows: rows({ avgCost: 100, avgFx: 1100 }) }, /연말 결제일 경계/);
});

test('T-05 손실 종목을 먼저 팔아 공제를 늘리고, 표의 줄 순서가 결과를 바꾸지 않는다', () => {
  /* A 이익 44,000원/주 · B 손실 −14,000원/주. 둘 다 밴드를 넘긴다 */
  const w = { A: 40, B: 20, C: 40 };
  const r = [
    { etf: 'A', name: 'A', price: 110, heldQty: 500, heldValue: 55000, avgCost: 100, avgFx: 1100 },
    { etf: 'B', name: 'B', price: 110, heldQty: 300, heldValue: 33000, avgCost: 120, avgFx: 1400 },
    { etf: 'C', name: 'C', price: 110, heldQty: 200, heldValue: 22000 },
  ];
  const out = [r, [r[1], r[0], r[2]], [r[2], r[0], r[1]]].map((x) => {
    const p = plan({ weights: w, rows: x });
    return { A: get(p, 'A').qty, B: get(p, 'B').qty, C: get(p, 'C').qty, after: p.ytdRealizedAfterKrw };
  });
  assert.deepEqual(out[1], out[0]);
  assert.deepEqual(out[2], out[0]);
  /* B 100주 손실 −1,400,000원 → 공제 3,900,000원 → A 는 88주(3,872,000원) */
  assert.deepEqual([out[0].A, out[0].B, out[0].after], [88, 100, 88 * 44000 - 1400000]);
});

test('T-06 규칙대로면 늘어나는 세금은 0원 — 적어 둔 0 이 아니라 계산한 값이다', () => {
  for (const ytdRealizedGainKrw of [-3000000, 0, 1234567, 2499999, 2500000, 9000000]) {
    const p = plan({ ytdRealizedGainKrw, rows: rows({ avgCost: 100, avgFx: 1100 }) });
    assert.equal(p.expectedTaxKrw, 0, String(ytdRealizedGainKrw));
    assert.ok(p.ytdRealizedAfterKrw <= Math.max(2500000, ytdRealizedGainKrw), '이 계획이 한도를 넘기지 않는다');
  }
});

/* ================= (b) 귀속 연도 ================= */
test('T-07 귀속 연도는 국내 결제일로 정한다 — 연말 며칠과 휴장일까지', () => {
  const at = (iso) => { const t = fgUsTaxYear(Date.parse(iso), CAL); return [t.year, t.tradeDate, t.settleDate, t.boundary]; };
  assert.deepEqual(at('2026-12-28T15:00:00Z'), [2026, '2026-12-28', '2026-12-30', false]);
  assert.deepEqual(at('2026-12-29T15:00:00Z'), [2026, '2026-12-29', '2026-12-31', false], '올해로 잡히는 마지막 정규장');
  assert.deepEqual(at('2026-12-29T22:00:00Z').slice(1), ['2026-12-30', '2027-01-04', true], '장이 끝난 뒤 주문은 다음 날 체결');
  assert.deepEqual(at('2026-12-30T15:00:00Z'), [2027, '2026-12-30', '2027-01-04', true], '미국 결제는 올해, 국내 결제는 내년 → 경계');
  assert.deepEqual(at('2026-12-31T15:00:00Z'), [2027, '2026-12-31', '2027-01-05', false]);
  assert.deepEqual(at('2026-12-27T12:00:00Z'), [2026, '2026-12-28', '2026-12-30', false], '일요일');
  assert.deepEqual(at('2026-11-26T15:00:00Z').slice(0, 2), [2026, '2026-11-27'], '추수감사절 휴장');
  assert.deepEqual(at('2025-12-29T15:00:00Z').slice(0, 3), [2025, '2025-12-29', '2025-12-31']);
});

test('T-08 다른 해 실적은 세지 않고, 연도를 모르는 옛 값은 공제를 줄이는 이익만 센다', () => {
  const y = (saved) => { const r = H.hybridYtdFor(saved, 2026); return [r.value, r.status]; };
  assert.deepEqual(y(undefined), [0, 'none']);
  assert.deepEqual(y({}), [0, 'none']);
  assert.deepEqual(y({ ytdRealizedGainKrw: 1000000, ytdYear: 2026 }), [1000000, 'ok']);
  assert.deepEqual(y({ ytdRealizedGainKrw: -700000, ytdYear: 2026 }), [-700000, 'ok']);
  assert.deepEqual(y({ ytdRealizedGainKrw: -700000, ytdYear: 2025 }), [0, 'past-year'], '손실은 다음 해로 넘어가지 않는다');
  assert.deepEqual(y({ ytdRealizedGainKrw: 2500000, ytdYear: 2025 }), [0, 'past-year']);
  assert.deepEqual(y({ ytdRealizedGainKrw: 1, ytdYear: 2027 }), [0, 'future-year']);
  assert.deepEqual(y({ ytdRealizedGainKrw: 900000 }), [900000, 'unknown-year']);
  assert.deepEqual(y({ ytdRealizedGainKrw: -900000 }), [0, 'unknown-year'], '연도를 모르는 손실로 공제를 늘리지 않는다');
});

/* ================= 화면 — 입력 · 저장 · 새해 · 백업 ================= */
const HOLD = { qty: { 'VOO/VTI': 100, SGOV: 20 }, price: {}, avgCost: { 'VOO/VTI': 400 }, ticker: {}, cash: 0, addCash: 0 };
const state = (over = {}, top = {}) => ({ account: 'us-direct', view: 'today', accounts: { 'us-direct': { ...HOLD, ...over } }, contrib: { 'us-direct': 0 }, ...top });
const boot = (st, o = {}) => bootApp({ ...o, store: { [STORE]: st } });
const openHoldings = (a) => a.fire('sections', 'click', a.el('sections').querySelector('[data-act="holdings"]'));
const voo = (a) => a.win.MCPWA.presetView().plan.rows.find((r) => r.etf === 'VOO/VTI');

test('T-09 계좌 입력에서 매입 환율과 양도손익을 적으면 연도와 함께 저장되고 주문표가 그 값으로 계산한다', () => {
  const a = boot(state());
  assert.match(voo(a).holdReason, /매입 환율\(또는 원화 취득단가\) 입력/, '적기 전에는 보류');
  openHoldings(a);
  assert.match(a.text('sheet'), /2026년 결제분/);
  a.input('[data-h="avgFxAll"]', '1250');
  a.input('[data-h="avgFx"][data-k="VOO/VTI"]', '1100');
  a.input('#h-ytd', '-300000');
  a.press('[data-x="holdings-save"]');
  const saved = a.state().accounts['us-direct'];
  assert.deepEqual([saved.avgFxAll, saved.avgFx, saved.ytdRealizedGainKrw, saved.ytdYear, saved.costKrw], [1250, { 'VOO/VTI': 1100 }, -300000, 2026, undefined]);
  const pv = a.win.MCPWA.presetView();
  const r = voo(a);
  assert.equal(r.side, '매도');
  assert.equal(r.costKrw, 400 * 1100);
  assert.equal(pv.plan.allowanceBeforeKrw, 2800000);
  assert.ok(Math.abs(r.qty - Math.floor((2800000 / (r.price * pv.fxRate - 440000)) * 1e4) / 1e4) < 1e-9, '공제 280만원 안에서 살 수 있는 만큼');
  assert.match(a.text('buy-sheet'), /2026년 \(국내 결제일 기준\) 기실현 양도손익/);
  assert.match(a.text('buy-sheet'), /환차익 포함/);
  assert.match(a.text('buy-sheet'), /고쳐 두세요/);
  /* 다시 열면 적은 값이 그대로 보인다 */
  openHoldings(a);
  const v = (sel) => a.el('sheet').querySelector(sel).value;
  assert.deepEqual([v('[data-h="avgFxAll"]'), v('[data-h="avgFx"][data-k="VOO/VTI"]'), v('#h-ytd')], ['1250', '1100', '-300000']);
});

test('T-10 해가 바뀌면 지난해 양도손익은 빠지고 칸도 비며, 저장하면 새해 값만 남는다', () => {
  const st = state({ avgFxAll: 1100, ytdRealizedGainKrw: 2500000, ytdYear: 2026 });
  const dec = boot(st);
  assert.equal(voo(dec).side, '유지', '2026년에는 공제를 다 써서 보류');
  const jan = boot(st, { now: '2027-01-05T12:00:00Z' });
  const pv = jan.win.MCPWA.presetView();
  assert.deepEqual([pv.taxYear.year, pv.ytd.status, pv.plan.allowanceBeforeKrw], [2027, 'past-year', 2500000]);
  assert.equal(voo(jan).side, '매도', '새해에는 공제 250만원이 다시 생긴다');
  openHoldings(jan);
  assert.equal(jan.el('sheet').querySelector('#h-ytd').value, '');
  assert.match(jan.text('sheet'), /2026년 값 2,500,000원은 지난해 실적이라 비웠습니다/);
  jan.press('[data-x="holdings-save"]');
  const saved = jan.state().accounts['us-direct'];
  assert.ok(!('ytdRealizedGainKrw' in saved) && !('ytdYear' in saved));
  assert.equal(saved.avgFxAll, 1100, '매입 환율은 해가 바뀌어도 남는다');
});

test('T-11 연도 없이 저장된 옛 값은 화면에 알리고, 확인해 저장하면 연도가 붙는다', () => {
  const a = boot(state({ avgFxAll: 1100, ytdRealizedGainKrw: 500000 }));
  assert.equal(a.win.MCPWA.presetView().plan.allowanceBeforeKrw, 2000000);
  assert.match(a.text('buy-sheet'), /500,000원에 연도가 없습니다/);
  openHoldings(a);
  assert.equal(a.el('sheet').querySelector('#h-ytd').value, '500000');
  a.press('[data-x="holdings-save"]');
  assert.equal(a.state().accounts['us-direct'].ytdYear, 2026);
});

test('T-12 연말 결제일 경계에는 직투 매도를 모두 보류하고, 하루 전과 다음 날에는 계산한다', () => {
  const st = state({ avgFxAll: 1100 });
  const side = (now) => { const r = voo(boot(st, { now })); return [r.side, /연말 결제일 경계/.test(r.holdReason ?? '')]; };
  assert.deepEqual(side('2026-12-29T15:00:00Z'), ['매도', false]);
  assert.deepEqual(side('2026-12-30T15:00:00Z'), ['유지', true]);
  assert.deepEqual(side('2026-12-31T15:00:00Z'), ['매도', false]);
});

test('T-13 ISA 계좌에는 매입 환율·양도손익 칸이 없고, 달러 환율이 없으면 직투 매도를 보류한다', () => {
  const kr = boot({ account: 'kospi-isa', view: 'today', accounts: {}, contrib: { 'kospi-isa': 0 } });
  openHoldings(kr);
  assert.doesNotMatch(kr.html('sheet'), /avgFx|costKrw|h-ytd/);
  const noFx = boot(state({ avgFxAll: 1100 }), { patch: (w) => { delete w.MCB.accounts['us-direct'].fx; } });
  assert.equal(noFx.win.MCPWA.presetView().fxRate, null, '환율이 없는데 1원/달러로 치지 않는다');
  assert.match(voo(noFx).holdReason, /지금 환율을 읽지 못해/);
});

test('T-14 백업 — 화면에서 내보낸 파일을 빈 기기에 되돌려도 매입 환율·원화 취득단가·연도가 그대로다', () => {
  const st = state({ avgFxAll: 1250, avgFx: { 'VOO/VTI': 1100.5 }, costKrw: { XLK: 215000 }, ytdRealizedGainKrw: -120000, ytdYear: 2026 });
  const a = boot(st);
  a.fire('sections', 'click', a.el('sections').querySelector('[data-act="backup"]'));
  a.press('[data-x="backup-export"]');
  const b = boot({ account: 'us-direct', view: 'today' });
  b.fire('sections', 'click', b.el('sections').querySelector('[data-act="backup"]'));
  b.win.FileReader = class { readAsText(f) { this.result = f.text; this.onload(); } };
  b.fire('sheet', 'change', Object.assign(b.el('sheet'), { id: 'backup-file', files: [{ name: 'b.json', text: a.downloads.at(-1) }] }));
  b.el('sheet').id = 'sheet';
  assert.match(b.text('sheet'), /매입 환율 1개 · 원화 취득단가 1개.*계좌 평균 매입 환율 1250.*기실현 양도손익 -120,000원\(2026년\)/, '미리보기에 함께 들어오는 값이 보인다');
  b.press('[data-x="backup-apply"]');
  const got = b.state().accounts['us-direct'];
  for (const k of ['qty', 'avgCost', 'avgFx', 'costKrw', 'avgFxAll', 'ytdRealizedGainKrw', 'ytdYear']) assert.deepEqual(got[k], st.accounts['us-direct'][k], k);
});

/* ================= (c) 3번 탭 비교 카드 ================= */
const bt = (patch) => { const a = boot(state({}, { view: 'backtest' }), { patch }); a.flush(); return a; };
const lastMonth = (w) => w.MCB.accounts['us-direct'].end.slice(0, 7);

test('T-15 마지막 달 국면이 아직 없어도 비교 카드와 시뮬레이션이 남고, 어디까지 계산했는지 적는다', () => {
  const a = bt((w) => { for (const mk of Object.keys(w.MCB.macro.seasons)) if (mk >= lastMonth(w)) delete w.MCB.macro.seasons[mk]; });
  const html = a.html('backtest');
  assert.match(html, /내 전략 vs 정적 벤치마크/);
  assert.equal([...html.matchAll(/class="vs-acct" data-account="/g)].length, 3, '세 계좌 모두');
  assert.doesNotMatch(html, /vs-failed/);
  assert.equal([...html.matchAll(/2026-12 국면이 아직 정해지지 않아 2026-11-30까지만/g)].length, 1, '같은 이유는 한 번만');
  assert.doesNotMatch(a.text('bt-results'), /계산하지 못했어요/);
  assert.match(a.text('bt-results'), /2026-12 국면이 아직 정해지지 않아.*총 납입/);
});

test('T-16 국면이 다 있으면 안내 없이 마지막 거래일까지 계산한다', () => {
  const a = bt((w) => { w.MCB.macro.seasons[lastMonth(w)] = w.MCB.macro.seasons[lastMonth(w)] ?? w.MCB.macro.seasons['2026-11']; });
  assert.doesNotMatch(a.html('backtest'), /class="note bt-end"/);
  assert.match(a.html('backtest'), /~ 2026-12-\d\d/);
  assert.doesNotMatch(a.html('bt-results'), /class="note bt-end"/);
});

test('T-17 중간 달이 비면 자료 오류다 — 채우지 않고, 카드를 지우지도 않고, 이유를 보여 준다', () => {
  const a = bt((w) => { delete w.MCB.macro.seasons['2020-05']; });
  assert.equal([...a.html('backtest').matchAll(/class="vs-acct vs-failed"/g)].length, 3);
  assert.match(a.text('backtest'), /비교를 계산하지 못했습니다.*2020-05 국면\(seasons\)이 없다/);
  assert.match(a.text('bt-results'), /계산하지 못했어요.*2020-05/);
});
