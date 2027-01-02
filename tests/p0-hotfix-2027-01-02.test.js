/**
 * 2027-01-02 신년 총점검 합의안 A — P0 핫픽스 회귀 시험 (CI 불변식 3개)
 *
 *  ① 출처·시점(Provenance) — as_of(입력 날짜) 없는 수동가는 자동 기준가를 이기지 못한다 (P0-2)
 *  ② 단위·동차성(Homogeneity) — 미국 직투 과세 매도 수량은 환율에 따라 원화 공제 한도 안에서만 조정된다 (P0-1)
 *  ③ 완전성 증명(Fail-Closed) — 한국 자동지표 수집 실패(9/9 포함)는 success 가 아니라 비정상 종료다 (P0-3)
 *
 *  픽스처 숫자는 감사 원문과 같다.
 *   · 미국 ISA 379800: 날짜 없는 20,000원 vs 자동 종가 22,220원 · 배정 예산 100만원 → 50주 vs 45주
 *   · 미국 직투: 현재가 $100 · 원화 취득가 130,000원 · 잔여 공제 100,000원 → 환율 1,350원 20주 vs 1,400원 10주
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { read, slice } from './v45-helpers.mjs';
import { bootApp, STORE } from './app-dom.mjs';
import { applyRiskyCap } from '../engine/filters.js';
import { enforceCycleCap } from '../engine/portfolio.js';
import { KR_AUTO, collectionVerdict } from '../tools/build_manual_kr.mjs';
import { firstFailedStep } from '../tools/record_update_run.mjs';
import { validateBacktest } from '../tools/lib/backtest-guard.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const app = read('app/app.js');

/* 앱의 순수 계획 함수를 그대로 떼어 낸다(화면과 같은 코드). */
const P = new Function(
  'MCE',
  [['STRATEGY-PRESET-CORE'], ['V45-ACCRUAL-PLAN'], ['V48-HYBRID-SELL']]
    .map(([m]) => slice(app, `/* ---- ${m}-START ---- */`, `/* ---- ${m}-END ---- */`))
    .join('\n') + '\nreturn { buildAccrualPlan, buildHybridSellPlan };',
)({ filters: { applyRiskyCap }, portfolio: { enforceCycleCap } });

const USD = { id: 'us-direct', label: '미국 직투', taxTreatment: 'taxable' };

/* ---------------- ① Provenance — P0-2 ---------------- */

test('P0-2① Provenance — 날짜 없는 수동가 20,000원은 자동 종가 22,220원을 이기지 못한다(50주 → 45주)', () => {
  const st = (acct = {}) => ({
    account: 'us-isa', view: 'today',
    accounts: { 'us-isa': { qty: {}, price: {}, avgCost: {}, ticker: {}, cash: 0, addCash: 0, ...acct } },
    contrib: { 'us-isa': 1000000 },
  });
  const rowOf = (acct) => {
    const a = bootApp({ store: { [STORE]: st(acct) } });
    const pv = a.win.MCPWA.presetView();
    return { a, row: pv.plan.rows.find((r) => r.etf === '379800') };
  };
  const budget = (price) => P.buildAccrualPlan({
    weights: { '379800': 100 },
    rows: [{ etf: '379800', name: '379800', role: 'CORE', price, heldQty: 0, heldValue: 0 }],
    bandPp: 5, contribution: 1000000, cash: 0, addCash: 0, lotSize: 1,
  }).rows[0].qty;

  /* 황금 픽스처: 자동 종가 22,220원 → 45주, 날짜 없는 20,000원(옛 동작) → 50주 */
  const auto = rowOf({});
  assert.equal(auto.row.price, 22220, '자동 비수정 종가');
  assert.equal(budget(auto.row.price), 45, '100만원 ÷ 22,220원 = 45주');

  const undated = rowOf({ price: { '379800': 20000 } });
  assert.equal(undated.row.price, 22220, '날짜 없는 수동가는 무시하고 자동가를 쓴다');
  assert.equal(budget(undated.row.price), 45, '주문 수량도 50주가 아니라 45주다');
  assert.notEqual(undated.row.qty, 50);
  assert.equal(budget(20000), 50, '옛 동작이었다면 50주');
  const ignored = undated.a.win.MCPWA.freshGate().items.find((it) => it.key === 'priceIgnored');
  assert.ok(ignored, '무시한 사실을 경고로 보여 준다');
  assert.equal(ignored.level, 'warn');
  assert.match(ignored.text, /20,000원.*입력 날짜 없음.*자동 기준가/);
  assert.equal(undated.a.win.MCPWA.freshGate().mask, false, '유효한 자동가로 계산하므로 수량은 가리지 않는다');
  assert.match(undated.a.text('buy-sheet'), /입력 날짜 없음|날짜 없는 입력가 무시/);

  /* 유효한 날짜가 자동 기준가보다 새로울 때만 수동가를 쓴다 */
  const newer = rowOf({ price: { '379800': 20000 }, priceAt: { '379800': '2026-12-26' } });
  assert.equal(newer.row.price, 20000, '유효한 입력일(12/26)이 자동 기준일(12/24)보다 새로우면 수동가');
  assert.equal(budget(newer.row.price), 50);
  assert.equal(newer.a.win.MCPWA.freshGate().mask, false);

  /* 같은 날이면 자동 종가 우선 · 미래 날짜는 거부 */
  const sameDay = rowOf({ price: { '379800': 20000 }, priceAt: { '379800': '2026-12-24' } });
  assert.equal(sameDay.row.price, 22220, '자동가 기준일과 같은 날이면 자동가');
  const future = rowOf({ price: { '379800': 20000 }, priceAt: { '379800': '2027-01-05' } });
  assert.equal(future.row.price, 22220, '미래 날짜 입력은 쓰지 않는다');
  assert.match(future.a.win.MCPWA.freshGate().items.find((it) => it.key === 'priceIgnored').text, /미래 날짜/);
});

/* ---------------- ② Homogeneity — P0-1 ---------------- */

const W = { A: 60, B: 30, C: 10 };
/** A 가 90% — 목표 60% 까지 30주가 넘친다(wantQty 30 ≥ 황금 픽스처의 20주). */
const overRows = () => [
  { etf: 'A', name: 'A', price: 100, heldQty: 90, heldValue: 9000, costKrw: 130000 },
  { etf: 'B', name: 'B', price: 100, heldQty: 5, heldValue: 500 },
  { etf: 'C', name: 'C', price: 100, heldQty: 5, heldValue: 500 },
];
const sellPlan = (fxRate) => P.buildHybridSellPlan({
  weights: W, rows: overRows(), bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0,
  accountMeta: USD, currency: 'USD', fxRate, ytdRealizedGainKrw: 2400000, /* 잔여 공제 100,000원 */
});
const rowA = (p) => p.rows.find((r) => r.etf === 'A');

test('P0-1② Homogeneity — 환율 1,350원→20주 · 1,400원→10주, 원화 차익은 두 경우 모두 공제 한도 100,000원', () => {
  const p1350 = sellPlan(1350);
  const p1400 = sellPlan(1400);
  const a1 = rowA(p1350);
  const a2 = rowA(p1400);

  /* 황금 픽스처 */
  assert.equal(a1.gainPerUnitKrw, 5000, '100달러×1,350원 − 130,000원');
  assert.equal(a2.gainPerUnitKrw, 10000, '100달러×1,400원 − 130,000원');
  assert.equal(a1.qty, 20, '100,000 ÷ 5,000 = 20주');
  assert.equal(a2.qty, 10, '100,000 ÷ 10,000 = 10주');
  assert.equal(a1.side, '매도');
  assert.equal(a2.side, '매도');

  /* 동차성: 환율이 달라져도 원화 목표(공제 한도)와 그 금액은 같다 — qty × (가격×환율 − 원화취득가) = 100,000 */
  for (const [fx, a] of [[1350, a1], [1400, a2]]) {
    const krwGain = a.qty * (a.price * fx - 130000);
    assert.equal(krwGain, 100000, `환율 ${fx}원: 원화 차익 = 잔여 공제 한도`);
    assert.ok(krwGain <= 100000 + 1e-6, '한도를 넘지 않는다');
    assert.equal(a.realizedGainKrw, 100000);
    assert.equal(p1350.expectedTaxKrw, 0);
    assert.equal(sellPlan(fx).expectedTaxKrw, 0);
  }
  /* 비중형 목표 수량(wantQty)은 환율과 무관하다 — 원화 한도 때문에 줄어드는 것은 실제 매도 수량뿐 */
  assert.equal(a1.hybridPotentialQty, 30);
  assert.equal(a2.hybridPotentialQty, 30);
  assert.equal(a1.hybridPotentialQty, a2.hybridPotentialQty);
  assert.equal(a1.hybridPartialSell, true, '20주만 팔고 10주 보류');
  assert.equal(a2.hybridPartialSell, true, '10주만 팔고 20주 보류');
  assert.equal(a1.hybridDeferredQty, 10);
  assert.equal(a2.hybridDeferredQty, 20);
});

test('P0-1②-b 환율 관측일이 낡았거나 없으면 미국 직투 매도를 계산하지 않고 보류한다(날짜 오기 수정)', () => {
  const HOLD = { qty: { 'VOO/VTI': 100, SGOV: 20 }, price: {}, avgCost: { 'VOO/VTI': 400 }, ticker: {}, cash: 0, addCash: 0 };
  const state = {
    account: 'us-direct', view: 'today',
    accounts: { 'us-direct': { ...HOLD, avgFx: { 'VOO/VTI': 1100 }, avgFxAll: 1100, ytdRealizedGainKrw: -300000, ytdYear: 2026 } },
    contrib: { 'us-direct': 0 },
  };
  const boot = (patch) => bootApp({ store: { [STORE]: state }, ...(patch ? { patch } : {}) });
  const voo = (a) => a.win.MCPWA.presetView().plan.rows.find((r) => r.etf === 'VOO/VTI');

  /* 정상: 환율 관측일 = 주문 기준가 날짜(시험 하네스가 12/24 로 고정) → 매도 계산 */
  const ok = boot();
  assert.equal(voo(ok).side, '매도');
  assert.equal(ok.win.MCPWA.presetView().fxAsOf, '2026-12-24', '환율 기준일은 주가 날짜 배열 끝이 아니라 실제 관측일(fxDates)');

  /* 환율이 하루 낡음(12/23) → 매도 보류 + 사유 + 신선도 게이트 가림 */
  const stale = boot((w) => {
    const fx = w.MCB.accounts['us-direct'].fxDates;
    fx[fx.length - 1] = '2026-12-23';
  });
  const sv = voo(stale);
  assert.equal(sv.side, '유지', '낡은 환율로 매도 수량을 계산하지 않는다');
  assert.equal(sv.qty, 0);
  assert.match(sv.holdReason, /환율 기준일 2026-12-23.*낡아.*매도를 보류/);
  assert.match(stale.win.MCPWA.presetView().fxBlock, /2026-12-23/);
  /* 2027-01-02 P1 — 낡은 환율은 미국 직투 과세 매도만 보류한다(계획의 sellBlock·fxBlock). 신규 매수 등 나머지 수량은
   * 가리지 않으므로 화면 전체 가림(g.mask)은 false 이고, 환율 항목만 sell 범위로 표시된다. */
  const g = stale.win.MCPWA.freshGate();
  assert.equal(g.mask, false, '낡은 환율만으로 신규 매수 수량까지 가리지 않는다');
  assert.equal(g.sellHold, true);
  assert.equal(g.items.find((it) => it.key === 'fx').scope, 'sell');
  assert.match(g.reasons.join(' '), /환율 2026-12-23.*미국 직투/);

  /* 관측일 자체가 없으면(구 자료 포함) 역시 보류한다 — 주가 날짜로 대신 채우지 않는다 */
  const noDate = boot((w) => { delete w.MCB.accounts['us-direct'].fxDates; });
  const nv = voo(noDate);
  assert.equal(nv.side, '유지');
  assert.match(nv.holdReason, /환율 관측일을 확인할 수 없어/);
  assert.equal(noDate.win.MCPWA.freshGate().mask, false, '관측일 없음도 매도만 보류(매수 수량은 표시)');
  assert.equal(noDate.win.MCPWA.freshGate().sellHold, true);

  /* 구조 검증 — fxDates 가 주가 날짜보다 뒤이면 검증이 거부한다(날짜 오기 재발 방지) */
  const bad = {
    meta: { builtAt: '2027-01-02T00:00:00Z' },
    accounts: {
      'us-direct': {
        market: 'US', dates: ['2026-12-30', '2026-12-31'], start: '2026-12-30', end: '2026-12-31',
        prices: { A: [1, 1] }, fx: [1330, 1333], fxDates: ['2026-12-30', '2027-01-05'],
      },
    },
  };
  assert.match(validateBacktest(bad, { now: new Date('2027-01-02T00:00:00Z') }).join(' '), /fxDates\[1\].*주가 날짜/);
});

/* ---------------- ③ Fail-Closed — P0-3 ---------------- */

test('P0-3③ Fail-Closed — 한국 자동지표 9/9 실패는 success 가 아니라 exit 2 이고 파일을 바꾸지 않는다', () => {
  const ids = KR_AUTO.map((d) => d.id);
  assert.equal(ids.length, 9);
  const all = collectionVerdict({ failedIds: ids });
  assert.equal(all.ok, false);
  assert.equal(all.allFailed, true);
  assert.match(all.reason, /9\/9/);
  const one = collectionVerdict({ failedIds: ['kr-9'] });
  assert.equal(one.ok, false, '필수 지표 하나가 실패해도 fail-closed');
  assert.equal(one.allFailed, false);
  assert.equal(collectionVerdict({ failedIds: [] }).ok, true);

  assert.equal(firstFailedStep({ manual_kr: { outcome: 'failure' } }), '한국 지표 수집');
  assert.equal(firstFailedStep({ manual_kr: { outcome: 'success' }, tests: { outcome: 'failure' } }), '시험');

  /* 실제 스크립트: 키 없이 --refresh → 9개 모두 수집 실패 → exit 2 · 픽스처 바이트 그대로 */
  const fixture = path.join(ROOT, 'fixtures/macro-kr.json');
  const before = fs.readFileSync(fixture);
  const r = spawnSync(process.execPath, ['tools/build_manual_kr.mjs', '--refresh'], {
    cwd: ROOT,
    env: { ...process.env, ECOS_API_KEY: '' },
    encoding: 'utf8',
    timeout: 60000,
  });
  const log = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  assert.equal(r.status, 2, `exit=${r.status} — success(0) 로 끝나면 안 된다\n${log.slice(-500)}`);
  assert.match(log, /필수 자동지표 수집 실패 9\/9/);
  assert.match(log, /전량 실패.*fail-closed/);
  assert.match(log, /::error::kr-1/);
  assert.deepEqual(fs.readFileSync(fixture), before, '실패한 실행은 기존 파일을 건드리지 않는다');
  assert.equal(fs.existsSync(`${fixture}.tmp`), false, '반쪽 임시 파일도 남기지 않는다');
});
