/**
 * 주문표와 실측이 같은 규칙을 쓰는가 — 하이브리드(기본) · 전 계좌 매도(안 A) · 무매도(안 B) · 75% 상한 (2026-12-28)
 *  규칙은 app/app.js 의 buildHybridSellPlan 한 곳에 있고, engine/execution.js 가 그것을 매달 집행한다.
 *  시험은 고정 자료로만 한다. 수정종가는 배당 때마다 과거가 다시 계산돼, 실제 자료로 숫자를 맞추면 몇 달 뒤 자료 갱신까지 멈춘다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { combineRuns, simulateOrders, yearTax } from '../engine/execution.js';
import { STORE, bootApp, pinDecisions } from './app-dom.mjs';
import { frozenBacktest } from './frozen-base.mjs';
import { ACCOUNTS, PLAN_MODES, STOCK_CAP, buildMixes, loadAppPlanFns, planWeights, simulatePlanMonthly } from '../tools/verify_hybrid_sell.mjs';
import { deflatedSharpe, normCdf, normInv, pboCscv, rng } from '../tools/lib/overfit-stats.mjs';
import { BASE, tilt, validate } from '../tools/validate_overfitting.mjs';
import { decision, readDecisions } from '../tools/lib/decisions.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const BT = frozenBacktest();
const MIX = buildMixes(BT);
const FNS = loadAppPlanFns();
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (허용 ${tol})`);
const months = (n, f) => Array.from({ length: n }, (_, i) => f(i));
/** 하루에 한 달씩 가는 달력 — 매일이 첫 거래일이다. */
const monthly = (n) => months(n, (i) => `${2020 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-01`);
const isa = { rule: 'hybrid', currency: 'KRW', accountMeta: { taxTreatment: 'isa' } };

/* ================= 실측기 ================= */
test('E-01 현금이 수수료만큼 모자라면 주문을 건너뛰지 않고 살 수 있는 만큼 산다', () => {
  /* 넣은 돈을 모두 쓰는 주문표 + 수수료 0.25% — 마지막 종목의 돈이 늘 모자란다 */
  const dates = monthly(24);
  const run = simulateOrders({ dates, prices: { A: dates.map(() => 100), B: dates.map(() => 100) }, account: { keys: ['A', 'B'], costBps: 25, lotSize: 0 }, plan: FNS.buildHybridSellPlan, planOpts: isa, weights: { A: 50, B: 50 }, amount: 1000 });
  assert.ok(run.totals.shrunkOrders >= 20, `줄인 주문 ${run.totals.shrunkOrders}건 — 실제로 모자란 달을 시험했다`);
  assert.ok(Math.max(...run.cash) < 0.05, `남은 현금 ${Math.max(...run.cash)}`);
  near(run.holdings.qty.A, run.holdings.qty.B, 1.5, '한 종목만 굶지 않는다');
});

test('E-02 실제 자료 22년 — 어느 규칙이든 돈이 놀지 않는다(첫 백업은 32,032달러가 남았다)', () => {
  for (const mode of Object.keys(PLAN_MODES)) {
    const s = simulatePlanMonthly(BT, MIX, FNS, 'us-direct', mode, { start: BT.accounts['us-direct'].start });
    assert.ok(s.cash < 5, `${mode} 남은 현금 ${s.cash}달러`);
  }
});

test('E-03 납입이 수익률을 바꾸지 않는다 — 한 종목만 사면 단위가치는 그 종목의 가격과 똑같이 움직인다', () => {
  const r = rng(3);
  const dates = monthly(120);
  let p = 100;
  const A = dates.map(() => (p *= 1 + (r() - 0.45) * 0.2));
  const run = simulateOrders({ dates, prices: { A }, account: { keys: ['A'], costBps: 0, lotSize: 0 }, plan: FNS.buildHybridSellPlan, planOpts: isa, weights: { A: 100 }, amount: 1000 });
  run.unit.forEach((u, i) => near(u / run.unit[0], A[i] / A[0], 1e-3, `${i}번째 달`));
  /* 어제 단위가치로 지분을 발행하면 오른 달마다 원래 있던 돈의 수익이 깎인다 — 그 계산과는 뚜렷이 다르다 */
  let units = 0; let uv = 1; let qty = 0;
  for (const price of A) { units += 1000 / uv; qty += 1000 / price; uv = (qty * price) / units; }
  assert.ok(Math.abs(uv - A.at(-1) / A[0]) > 0.02, '옛 계산이면 어긋난다');
});

test('E-04 여러 계좌를 원화로 합쳐도 납입이 수익률을 바꾸지 않는다 — 늦게 합류한 계좌와 환율까지', () => {
  const dates = monthly(36);
  const flat = (n, from) => simulateOrders({ dates: dates.slice(from), prices: { A: dates.slice(from).map(() => 100) }, account: { keys: ['A'], costBps: 0, lotSize: 0 }, plan: FNS.buildHybridSellPlan, planOpts: isa, weights: { A: 100 }, amount: n });
  /* 원화 계좌는 값이 그대로, 달러 계좌는 환율만 움직인다 → 합친 단위가치는 두 계좌 비중으로 가중한 환율 변화 */
  const fx = new Map(dates.map((d, i) => [d, 1000 * (1 + i / 100)]));
  const c = combineRuns([{ run: flat(1000000, 0), fxByDate: null }, { run: flat(1000, 12), fxByDate: fx }]);
  near(c.unit[11], 1, 1e-9, '달러 계좌가 들어오기 전');
  near(c.unit[12], 1, 1e-9, '들어온 날 — 새 돈은 수익이 아니다');
  let krw = 12e6; let usd = 0; let u = 1;
  for (let i = 12; i < 36; i += 1) {
    const rate = fx.get(dates[i]);
    if (i > 12) u *= (krw + usd * rate) / (krw + usd * fx.get(dates[i - 1]));
    krw += 1e6; usd += 1000;
    near(c.unit[i], u, 1e-6, dates[i]);
  }
  assert.equal(c.contributed.at(-1), 36e6 + dates.slice(12).reduce((s, d) => s + 1000 * fx.get(d), 0));
});

test('E-05 양도세 — 산 날·판 날 환율로 각각 바꾼 원화 차익에서 250만원을 빼고 22%, 해가 바뀌면 다시 센다', () => {
  const tax = { exemptKrw: 2500000, rate: 0.22 };
  assert.equal(yearTax(2500000, tax), 0);
  assert.equal(yearTax(5000000, tax), 550000);
  assert.equal(yearTax(-1, tax), 0);
  /* 1월에 100주(100달러 · 1,000원)를 사고, 2월·이듬해 1월에 절반씩 판다(그대로 100달러 · 1,600원) */
  const dates = ['2020-01-01', '2020-02-03', '2021-01-04'];
  const plan = ({ rows }) => ({ rows: rows.map((r) => ({ ...r, ...(r.heldQty === 0 ? { side: '매수', qty: 100 } : { side: '매도', qty: 50 }) })) });
  const run = simulateOrders({ dates, prices: { A: [100, 100, 100] }, fx: [1000, 1600, 1600], account: { keys: ['A'], costBps: 0, lotSize: 0 }, plan, weights: { A: 100 }, amount: 10000, tax });
  /* 달러 차익은 0 이지만 원화 차익은 50주 × 100달러 × 600원 = 300만원 → 해마다 (300만 − 250만) × 22% = 11만원 */
  assert.equal(run.totals.realizedGainKrw, 6000000);
  near(run.totals.realizedTaxKrw, 220000, 1e-6, '두 해 세금');
  near(run.totals.fxOnlyGainKrw, 6000000, 1e-6, '모두 환차익이다');
});

/* ================= 주문표 = 실측의 그달 주문 ================= */
/** 화면을 그날의 자료로 띄운다. */
function shownPlan(id, mode, day, i, before) {
  const A = BT.accounts[id];
  const taxed = id === 'us-direct';
  const h = before.holdings;
  const a = bootApp({
    now: `${day}T15:00:00Z`,
    store: { [STORE]: { account: id, view: 'today', contrib: { [id]: taxed ? 1000 : 100 }, accounts: { [id]: {
      qty: h.qty, price: {}, ticker: {}, cash: h.cash, addCash: 0,
      avgCost: taxed ? h.avgCost : {}, ...(taxed ? { costKrw: h.costKrw, ytdRealizedGainKrw: h.ytdRealizedGainKrw, ytdYear: Number(before.end.slice(0, 4)) } : {}),
    } } } },
    patch: (w) => {
      w.MCB = structuredClone(BT);
      for (const x of Object.values(w.MCB.accounts)) x.end = '2026-12-15';
      const fxAcc = w.MCB.accounts['us-direct'];
      const fxEnd = BT.accounts['us-direct'].dates.indexOf(day) + 1 || undefined;
      fxAcc.fx = BT.accounts['us-direct'].fx.slice(0, fxEnd);
      /* 2027-01-02 P0-1 — 화면은 fxDates 로 환율 관측일을 확인한다. 고정 스냅숏에는 없으므로 같은 자리로 잘라 준다. */
      fxAcc.fxDates = (BT.accounts['us-direct'].fxDates || BT.accounts['us-direct'].dates).slice(0, fxEnd);
      w.MCF.decisions.executionRule.value = PLAN_MODES[mode].rule;
      w.MCF.decisions.stockCapRule.value = PLAN_MODES[mode].cap ? 'enforce' : 'target-only';
      const q = w.MCQ.accounts[id];
      q.date = day;
      for (const k of A.keys) if (q.prices && k in q.prices) q.prices[k] = A.prices[k][i];
      if (q.coreTickers) for (const t of Object.keys(q.coreTickers)) q.coreTickers[t] = A.prices['VOO/VTI'][i];
    },
  });
  return a.win.MCPWA.presetView().plan;
}
for (const mode of Object.keys(PLAN_MODES)) {
  test(`E-06 주문표 = 실측의 그달 주문 (${mode})`, () => {
    let compared = 0;
    let sells = 0;
    let reviews = 0;
    for (const id of ACCOUNTS) {
      const sim = (end, m = mode) => simulatePlanMonthly(BT, MIX, FNS, id, m, { start: BT.accounts[id].start, end, asScreen: true });
      const dates = BT.accounts[id].dates;
      const all = sim('2026-12-15', mode === 'none' ? 'hybrid' : mode).sellDates; /* 무매도는 '다른 규칙이면 팔았을 달'을 본다 */
      const pickDays = [...new Set([all[0], all[Math.floor(all.length / 2)], all.at(-1), dates.find((d) => d >= '2021-02-01')])].filter(Boolean);
      for (const day of pickDays) {
        const i = dates.indexOf(day);
        const before = sim(dates[i - 1]);
        const after = sim(day);
        const plan = shownPlan(id, mode, day, i, before);
        for (const r of plan.rows) {
          const moved = after.holdings.qty[r.etf] - before.holdings.qty[r.etf];
          near(r.side === '매수' ? r.qty : r.side === '매도' ? -r.qty : 0, moved, 5e-4, `${id} ${day} ${r.etf}`);
          compared += 1;
          if (r.side === '매도') sells += 1;
          if (r.sellReview) reviews += 1;
        }
      }
    }
    assert.ok(compared >= 30, `비교한 줄 ${compared}`);
    if (mode === 'none') { assert.equal(sells, 0); assert.ok(reviews >= 3, `검토로 남긴 줄 ${reviews}`); }
    else assert.ok(sells >= 5, `매도 줄 ${sells} — 매도가 있는 달을 실제로 비교했다`);
  });
}

/* ================= 규칙의 성질 ================= */
test('E-07 어느 규칙이든 보유보다 많이 팔지 않고, 현금을 넘겨 사지 않고, 규칙이 말한 것을 지킨다', () => {
  const r = rng(7);
  const keys = ['C', 'S1', 'S2', 'B1', 'B2'];
  const weights = { C: 50, S1: 15, S2: 10, B1: 15, B2: 10 };
  const cap = { pct: 75, keys: ['C', 'S1', 'S2'] };
  let capped = 0;
  for (let n = 0; n < 1200; n += 1) {
    const lotSize = n % 2;
    const taxable = n % 3 === 0;
    const rows = keys.map((k) => { const price = Math.round(500 + r() * 90000); const heldQty = r() < 0.15 ? 0 : Math.floor(r() * 400); return { etf: k, name: k, role: '', price, heldQty, heldValue: heldQty * price, avgCost: price * (0.4 + r()) }; });
    const base = { weights, rows, bandPp: 5, contribution: r() < 0.2 ? 0 : r() * 3e6, cash: r() * 1e6, addCash: 0, lotSize, currency: 'KRW', accountMeta: { taxTreatment: taxable ? 'taxable' : 'isa' }, ytdRealizedGainKrw: (r() - 0.3) * 4e6 };
    const maxLot = Math.max(...rows.map((x) => x.price)) * (lotSize || 2e-4);
    for (const [rule, stockCap] of [['hybrid', null], ['hybrid', cap], ['two-way', null], ['no-sell', null]]) {
      const p = FNS.buildHybridSellPlan({ ...base, rule, stockCap });
      const tag = `${n} ${rule}${stockCap ? '+상한' : ''}`;
      const post = (x) => x.heldValue + (x.side === '매수' ? x.amount : x.side === '매도' ? -x.amount : 0);
      for (const x of p.rows) {
        assert.ok(x.qty >= 0 && (x.side !== '매도' || x.qty <= x.heldQty + 1e-9), `${tag} ${x.etf} 보유 초과 매도`);
        if (lotSize) assert.ok(Math.abs(x.qty - Math.round(x.qty)) < 1e-9, `${tag} 정수 주`);
        near(x.amount, x.qty * x.price, 0.05, `${tag} ${x.etf} 금액`);
      }
      const sold = p.rows.filter((x) => x.side === '매도');
      near(p.sellTotal, sold.reduce((s, x) => s + x.amount, 0), 0.02, `${tag} 매도 합계`);
      assert.equal(p.sellCount, sold.length, tag);
      assert.ok(p.buyTotal <= base.cash + base.contribution + p.sellTotal + 1, `${tag} 현금 초과`);
      if (p.empty) continue;
      if (rule === 'no-sell') { assert.equal(sold.length, 0); assert.equal(p.expectedTaxKrw, 0); }
      if (rule === 'two-way') for (const x of p.rows) if (x.overBand) assert.ok(post(x) <= x.desiredValue + maxLot + 1 || x.postDiff > -5, `${tag} ${x.etf} 목표까지`);
      if (rule === 'hybrid' && taxable) assert.equal(p.expectedTaxKrw, 0, `${tag} 공제 안`);
      if (stockCap && !taxable) {
        const s = p.rows.filter((x) => cap.keys.includes(x.etf)).reduce((a, x) => a + post(x), 0);
        assert.ok(s <= p.totalAfter * 0.75 + 3 * maxLot + 3, `${tag} 주식 ${((s / p.totalAfter) * 100).toFixed(2)}%`);
        if (p.stockCapCut > 0) capped += 1;
      }
      if (stockCap && taxable) assert.equal(p.stockCapCut, 0, '세금이 붙는 계좌에서는 상한 때문에 팔지 않는다');
    }
  }
  assert.ok(capped > 50, `상한이 실제로 걸린 경우 ${capped}`);
  assert.throws(() => FNS.buildHybridSellPlan({ weights, rows: [], rule: 'twoway' }), /알 수 없는 매도 규칙/);
});

test('E-08 취득가를 몰라도 전 계좌 매도는 팔되, 세금을 0 이라고 하지 않는다', () => {
  const rows = [{ etf: 'A', price: 110, heldQty: 700, heldValue: 77000 }, { etf: 'B', price: 110, heldQty: 300, heldValue: 33000 }];
  const p = FNS.buildHybridSellPlan({ rule: 'two-way', weights: { A: 60, B: 40 }, rows, bandPp: 5, contribution: 0, cash: 0, lotSize: 1, currency: 'USD', fxRate: 1400, accountMeta: { taxTreatment: 'taxable' } });
  assert.equal(p.rows[0].side, '매도');
  assert.equal(p.taxUnknown, true);
  const known = FNS.buildHybridSellPlan({ rule: 'two-way', weights: { A: 60, B: 40 }, rows: rows.map((r) => ({ ...r, avgCost: 100, avgFx: 1100 })), bandPp: 5, contribution: 0, cash: 0, lotSize: 1, currency: 'USD', fxRate: 1400, accountMeta: { taxTreatment: 'taxable' } });
  assert.equal(known.taxUnknown, false);
  assert.equal(known.expectedTaxKrw, (100 * 44000 - 2500000) * 0.22, '100주 × 44,000원 − 250만원의 22%');
});

test('E-09 감내선 — 고정 자료에서 하이브리드·전 계좌 매도는 안, 무매도는 둘 다 넘는다', () => {
  const G = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/hybrid-sell-frozen.json'), 'utf8')).plan;
  const lim = pinDecisions(readDecisions()).mddLimitPct;
  const worst = (m) => Math.max(-G[m].mddFull, -G[m].mddCommon);
  for (const m of ['hybrid', 'hybridCap', 'full']) assert.ok(worst(m) < lim.integrated && -G[m].mddKospiIsa < lim['kospi-isa'], m);
  assert.ok(worst('none') > lim.integrated && -G.none.mddKospiIsa > lim['kospi-isa']);
  assert.ok(-G.hybridCap.mddKospiIsa < -G.hybrid.mddKospiIsa - 1, '상한까지 지키면 한국 ISA 낙폭이 1%p 넘게 준다');
});

/* ================= 화면 ================= */
const kospi = (over = {}) => ({ account: 'kospi-isa', view: 'today', contrib: { 'kospi-isa': 100 }, accounts: { 'kospi-isa': { qty: { '069500': 100, '091160': 60, 423160: 10 }, price: {}, avgCost: {}, ticker: {}, cash: 0, addCash: 0 } }, ...over });
const screen = (rule, cap = 'target-only', over = {}) => bootApp({ store: { [STORE]: kospi(over) }, patch: (w) => { w.MCF.decisions.executionRule.value = rule; w.MCF.decisions.stockCapRule.value = cap; } });
const MEASURED = JSON.parse(fs.readFileSync(path.join(ROOT, 'audit/core45/hybrid-sell-measured.json'), 'utf8')).plan;
const pct1 = (v) => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`;

for (const [rule, cap, mode, text] of [
  ['hybrid', 'target-only', 'hybrid', /하이브리드 매도 규칙 v48 \(hybrid-sell-v1\)/],
  ['hybrid', 'enforce', 'hybridCap', /주식 합계가 75%를 넘으면 넘은 만큼 더 팝니다/],
  ['two-way', 'target-only', 'full', /매도 규칙 — 전 계좌 매도\(안 A\)/],
  ['no-sell', 'target-only', 'none', /매도 규칙 — 무매도\(안 B\)/],
]) {
  test(`E-10 화면 — 결정값을 바꾸면 주문표·안내·실측 숫자가 함께 바뀐다 (${rule} · ${cap})`, () => {
    const a = screen(rule, cap);
    const sheet = a.text('buy-sheet');
    assert.match(sheet, text);
    const m = MEASURED.accounts[mode]['kospi-isa'];
    assert.ok(a.text('quick30').includes(`지금 주문표 규칙 — ${MEASURED.summary[mode].short}`), '30초 판단의 실측 줄');
    assert.ok(a.text('quick30').includes(`MDD ${pct1(m.mdd)}`), `MDD ${pct1(m.mdd)}`);
    assert.ok(sheet.includes(`총주식 최대 ${m.drift.stockMax.toFixed(2)}%`), '드리프트도 같은 규칙의 실측');
    assert.match(a.html('buy-sheet'), new RegExp(`<tr class="hm-row on"><th>${MEASURED.summary[mode].short.replace('+', '\\+')} ✓`));
    const sold = a.win.MCPWA.presetView().plan.rows.filter((r) => r.side === '매도');
    if (rule === 'no-sell') {
      assert.equal(sold.length, 0);
      assert.match(sheet, /매도 검토 필요/);
      assert.match(a.text('quick30'), /감내선 35%를 넘습니다/);
      assert.match(sheet, /지금 고른 규칙은 과거 실측에서 한국 ISA 감내선 35%와 통합 감내선 25%를 넘었습니다/);
    } else {
      assert.ok(sold.length > 0 && a.html('buy-sheet').includes(`${sold[0].qty.toLocaleString('ko-KR')}주`));
      assert.doesNotMatch(a.text('quick30'), /감내선 35%를 넘습니다/);
    }
  });
}

test('E-11 화면 — 3번 탭은 옛 엔진 값임을 밝히고, 1번 탭 주문표 규칙의 값을 먼저 적는다', () => {
  const t = bootApp({ store: { [STORE]: { account: 'us-direct', view: 'backtest' } } }).text('backtest');
  assert.ok(t.includes(`통합 TWR ${pct1(MEASURED.summary.hybrid.cagr)}`));
  assert.ok(t.indexOf('1번 탭 주문표대로 샀다면') < t.indexOf('통합 TWR (전 기간)'));
  assert.match(t, /옛 엔진.*으로 잰 값이라 숫자가 다릅니다/);
});

test('E-12 화면 — 매수 잠금이어도 매도는 그대로 보인다(줄이는 것은 허용)', () => {
  const id = bootApp().win.MCE.model.stopListFor('kr')[0].id;
  const a = screen('hybrid', 'target-only', { stopList: { [id]: { value: 'yes', checked: true } } });
  const sell = a.win.MCPWA.presetView().plan.rows.find((r) => r.side === '매도');
  assert.ok(a.html('buy-sheet').includes(`${sell.qty.toLocaleString('ko-KR')}주`));
  assert.match(a.text('buy-sheet'), /매수 잠금/);
});

/* ================= 결정값 · 통계 ================= */
test('E-13 결정값 — 허용값은 규칙 함수가 아는 이름뿐이고, 번들에 같은 값이 실리고, 오타는 멈춘다', () => {
  const d = readDecisions();
  assert.deepEqual(Object.keys(d.executionRule.options).sort(), Object.keys(FNS.SELL_RULES).sort());
  assert.deepEqual(JSON.parse(JSON.stringify(bootApp({ liveDecisions: true }).win.MCF.decisions)), d);
  for (const name of ['executionRule', 'stockCapRule']) {
    assert.ok(decision(name) in d[name].options);
    assert.throws(() => decision(name, { data: { ...d, [name]: { ...d[name], value: 'hybird' } } }), /허용되지 않는다/);
  }
  assert.match(fs.readFileSync(path.join(ROOT, 'tools/build-bundle.mjs'), 'utf8'), /\['executionRule', 'stockCapRule', 'krCoreCpi'\]\) decision\(name\)/);
});

test('E-18 지금 파일에 적힌 결정값 그대로 띄워도 세 계좌의 주문표가 그 규칙으로 나온다', () => {
  const d = readDecisions();
  const rule = d.executionRule.value;
  const mode = rule === 'hybrid' && d.stockCapRule.value === 'enforce' ? 'hybridCap' : FNS.SELL_RULES[rule].measured;
  for (const id of ACCOUNTS) {
    const a = bootApp({ liveDecisions: true, store: { [STORE]: { account: id, view: 'today' } } });
    assert.ok(a.text('quick30').includes(`지금 주문표 규칙 — ${MEASURED.summary[mode].short}`), `${id} ${mode}`);
    assert.ok(a.win.MCPWA.presetView().plan.rows.length > 0, id);
    assert.doesNotMatch(a.text('quick30') + a.text('buy-sheet'), /undefined|NaN/);
  }
});

test('E-14 결정 근거에 적은 숫자가 실측 파일과 같다', () => {
  const d = readDecisions();
  const S = MEASURED.summary;
  const minus = (v) => `−${Math.abs(v).toFixed(2)}%`;
  for (const m of ['hybrid', 'full', 'none']) assert.ok(d.executionRule.why.includes(minus(S[m].mddKospiIsa)), m);
  const [a, b] = [MEASURED.accounts.hybrid['kospi-isa'], MEASURED.accounts.hybridCap['kospi-isa']];
  for (const s of [`${Math.round((a.drift.daysStockAbove75 / a.drift.days) * 100)}% 의 날`, `최대 ${a.drift.stockMax.toFixed(2)}%`, `최대 ${b.drift.stockMax.toFixed(2)}%`, `${minus(a.mdd)} → ${minus(b.mdd)}`, `${a.cagr.toFixed(2)}% → ${b.cagr.toFixed(2)}%`, `${S.hybrid.saleCount} → ${S.hybridCap.saleCount}`]) assert.ok(d.stockCapRule.why.includes(s), s);
});

test('E-17 문서의 표가 실측 파일과 같다 — 숫자를 다시 재고 문서를 잊으면 여기서 멈춘다', () => {
  const doc = fs.readFileSync(path.join(ROOT, 'docs/r47-default-strategy.md'), 'utf8');
  const v48 = fs.readFileSync(path.join(ROOT, 'docs/v48-hybrid-sell.md'), 'utf8');
  const minus = (v) => `−${Math.abs(v).toFixed(2)}%`;
  const won = (v) => `${Math.round(v).toLocaleString('en-US')}원`;
  for (const [m, s] of Object.entries(MEASURED.summary)) {
    const { cagr, drift } = MEASURED.accounts[m]['kospi-isa'];
    const cells = [`${s.cagr.toFixed(2)}%`, minus(s.mddFull), minus(s.mddCommon), minus(s.mddKospiIsa), `${cagr.toFixed(2)}%`, `${drift.stockMax.toFixed(2)}% · ${Math.round((drift.daysStockAbove75 / drift.days) * 100)}%`, s.saleCount, won(s.realizedTaxKrw), `${(s.postIsaTaxTakeHomeGeneral / 1e8).toFixed(2)}억`];
    assert.ok(doc.includes(`| ${cells.join(' | ')} |`), `r47 문서 ${m}`);
    const row = [`${s.cagr.toFixed(2)}%`, minus(s.mddFull), minus(s.mddCommon), minus(s.mddKospiIsa), minus(s.mddUsDirect), minus(s.mddUsIsa), `${s.turnoverFull.toFixed(1)}% / ${s.turnoverCommon.toFixed(1)}%`, won(s.realizedTaxKrw)];
    assert.ok(v48.includes(`| ${row.join(' | ')} |`), `v48 문서 ${m}`);
  }
  /* 목표비중 표 */
  for (const id of ACCOUNTS) for (const [k, w] of Object.entries(planWeights(MIX, id))) assert.ok(doc.includes(`${k} ${w.toFixed(2)}`), `${id} ${k} ${w.toFixed(2)}`);
});

test('E-15 검증 통계 — 알려진 값·무작위 자료·시도 횟수에 대한 성질', () => {
  near(normCdf(1.6448536), 0.95, 1e-5, 'normCdf');
  near(normInv(0.975), 1.959964, 1e-4, 'normInv');
  const r = rng(11);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const noise = months(40, () => months(240, () => 0.04 * gauss()));
  const p = pboCscv(noise, { blocks: 10 }).pbo;
  assert.ok(p > 0.25 && p < 0.8, `실력이 없는 후보끼리는 절반 근처여야 한다: ${p}`);
  const good = noise.map((x, i) => (i === 0 ? x.map((v) => v + 0.03) : x));
  assert.ok(pboCscv(good, { blocks: 10 }).pbo < 0.05, '정말 나은 후보가 있으면 낮다');
  const strong = noise[0].map((v) => v + 0.012);
  const d = (trials) => deflatedSharpe(strong, { trials, srVariance: 1 / 239 }).dsr;
  assert.ok(d(1) > d(10) && d(10) > d(1000), '많이 시도할수록 깎인다');
});

test('E-16 과최적화 검증 — 작은 격자로 끝까지 돌고, 이웃 비중은 합 100% 를 지킨다', () => {
  for (const id of ACCOUNTS) for (const stock of [0.85, 1, 1.1]) for (const core of [-10, 0, 10]) {
    const t = tilt(planWeights(MIX, id), id, { stock, core });
    near(Object.values(t.weights).reduce((a, b) => a + b, 0), 100, 1e-4, '합계');
    assert.ok(Object.values(t.weights).every((v) => v >= -1e-9));
  }
  near(tilt(planWeights(MIX, 'kospi-isa'), 'kospi-isa', BASE).stockPct, STOCK_CAP.pct, 1e-6, '상한 = 목표 주식 합계');
  const v = validate({ BT, paths: 40, years: 5, grid: { bandPp: [3, 5], stock: [1], core: [0], mode: ['none', 'hybrid'] } });
  assert.equal(v.pbo.candidates, 4);
  assert.ok(v.dsr.optimistic.dsr >= v.dsr.conservative.dsr);
  assert.ok(v.rfAnnualPct > 0 && v.rfAnnualPct < 6, `단기국채 ${v.rfAnnualPct}%`);
});
