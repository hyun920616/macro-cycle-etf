/**
 * 2027-01-02 클로드(Code)·Codex 합의 수정 P0·P1 회귀 시험 — macro-cycle-etf
 *
 *  P0-1 주문 수량 표시 반올림(6.2658→6.266 · 0.6766→0.677) 수정
 *  P0-2 신선도 가림(mask) 중 수량·손익 설명 문구 노출 차단
 *  P0-3 장중 수동가를 그 입력이 속한 미국 거래 세션에 귀속(같은 세션 확정 종가가 우선)
 *  P0-4 달러 계좌 무시 안내의 '50원' → '$50'
 *  P1-5 환율 봉 날짜(Europe/London) · 환율 값 검증 · 가림 범위 분리 · 기준일 통일
 *  P1-6 한국 지표 1개 실패 격리(상태 별도 기록·ki.latest 보존·실행 기록 시각 분리·워크플로 사본)
 *  P1-7 이중 게이트 반대통화 null → 판정 불가
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { read, slice } from './v45-helpers.mjs';
import { bootApp, STORE } from './app-dom.mjs';
import { validateBacktest, barDateOfTimestamp, marketTimezone } from '../tools/lib/backtest-guard.mjs';
import { krFailureFallback } from '../tools/build_cycle.mjs';
import { buildKrStatus, collectionVerdict, KR_STATUS_REL } from '../tools/build_manual_kr.mjs';
import { collectionTimes, sourceNotes } from '../tools/record_update_run.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const app = read('app/app.js');
const DOC = read('docs/update-data.workflow.yml');

const HOLD = { qty: { 'VOO/VTI': 100, SGOV: 20 }, price: {}, avgCost: { 'VOO/VTI': 400 }, ticker: {}, cash: 0, addCash: 0 };
const usDirectState = (extra = {}) => ({
  account: 'us-direct', view: 'today',
  accounts: { 'us-direct': { ...HOLD, avgFx: { 'VOO/VTI': 1100 }, avgFxAll: 1100, ytdRealizedGainKrw: -300000, ytdYear: 2026, ...extra } },
  contrib: { 'us-direct': 0 },
});
/** 주문 수량 표시 기대값 — 0.0001주 아래는 버림(내부 수량을 넘지 않는다). */
const q4 = (n) => Math.floor(Math.abs(Number(n)) * 10000 + 1e-7) / 10000;
const qTxt = (n) => q4(n).toLocaleString('ko-KR', { maximumFractionDigits: 4 }) + '주';
const usDir = (w) => w.MCB.accounts['us-direct'];
/** 기기 로컬 시간대의 YYYY-MM-DD — 앱의 todayISO() 와 같은 기준(UTC 러너에선 UTC, KST 기기에선 KST). */
const localISODate = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/* ---------------- P0-1 수량 표시 ---------------- */

test('P0-1 주문표 수량은 0.0001주까지 그대로 보인다 — 0.6766주가 0.677주로 반올림되지 않는다', () => {
  const a = bootApp({ store: { [STORE]: { account: 'us-direct', view: 'today', accounts: {}, contrib: { 'us-direct': 1000 } } } });
  const pv = a.win.MCPWA.presetView();
  const buys = pv.plan.rows.filter((r) => r.side === '매수');
  assert.equal(buys.length, 12);
  const voo = buys.find((r) => r.etf === 'VOO/VTI');
  assert.equal(voo.qty, 0.6766, 'VOO 내부 수량 0.6766주');
  const sheet = a.text('buy-sheet');
  const sec = a.text('sections');
  assert.ok(sheet.includes('0.6766주'), '주문표에 4자리 수량 그대로');
  assert.ok(!sheet.includes('0.677주'), '기본 3자리 반올림 수량이 없다');
  assert.ok(sec.includes('0.6766주'), '이번 달 조정에도 같은 수량');
  for (const r of buys) assert.ok(sheet.includes(qTxt(r.qty)), `${r.etf} ${qTxt(r.qty)}`);
  /* 화면에 보이는 수량 × 가격의 합이 예산 $1,000 을 넘지 않는다(예전 표시는 $1,000.42) */
  const shown = buys.reduce((s, r) => s + q4(r.qty) * r.price, 0);
  assert.ok(shown <= 1000 + 1e-6, `표시 수량 합 ${shown.toFixed(4)} ≤ 1000`);
  assert.ok(shown > 999, '예산을 거의 다 쓴다');
  assert.ok(app.includes('function fmtQty(q)'), '공통 수량 포맷 함수');
  assert.ok(!app.includes("(Math.round(r.qty * 10000) / 10000).toLocaleString('ko-KR')"), '반올림 3자리 포맷 제거');
});

test('P0-1 미국 직투 부분 매도 — 6.2658주가 6.266주로 보이지 않고, 표시 수량의 원화 차익이 공제 한도를 넘지 않는다', () => {
  const a = bootApp({ store: { [STORE]: usDirectState() } });
  const r = a.win.MCPWA.presetView().plan.rows.find((x) => x.etf === 'VOO/VTI');
  assert.equal(r.side, '매도');
  assert.equal(r.qty, 6.2658);
  assert.equal(r.hybridPartialSell, true);
  assert.equal(r.hybridDeferredQty, 47.3746);
  assert.ok(a.text('buy-sheet').includes('6.2658주'));
  assert.ok(!a.text('buy-sheet').includes('6.266주'), '공제 한도를 넘기던 반올림 수량이 없다');
  assert.ok(a.text('sections').includes('6.2658주'));
  const shownGain = q4(r.qty) * r.gainPerUnitKrw;
  assert.ok(shownGain <= 2800000 + 1e-6, `표시 수량 차익 ${shownGain} ≤ 잔여 공제 2,800,000`);
});

/* ---------------- P0-2 가림 중 노출 차단 ---------------- */

test('P0-2 신선도 가림(mask) 중에는 매도·보류 수량과 종속 손익이 설명·배지·조정 상세에 없다', () => {
  /* 최근 수집 성공을 26시간 전으로 → 게이트 stale · mask true */
  const a = bootApp({
    store: { [STORE]: usDirectState() },
    patch: (w) => { w.MCB.meta.builtAt = '2026-12-26T09:00:00Z'; },
  });
  const g = a.win.MCPWA.freshGate();
  assert.equal(g.mask, true, g.reasons.join(' / '));
  const r = a.win.MCPWA.presetView().plan.rows.find((x) => x.etf === 'VOO/VTI');
  assert.equal(r.hybridPartialSell, true, '계획 자체는 부분 매도(6.2658주 / 보류 47.3746주)');
  assert.equal(r.qty, 6.2658);
  assert.equal(r.hybridDeferredQty, 47.3746);
  const sheet = a.text('buy-sheet');
  const sec = a.text('sections');
  for (const [id, text] of [['buy-sheet', sheet], ['sections', sec]]) {
    assert.ok(!text.includes('6.2658'), `${id}: 매도 수량 노출 없음`);
    assert.ok(!text.includes('47.3746'), `${id}: 보류 수량 노출 없음`);
    assert.ok(!text.includes('6.266'), `${id}: 반올림 수량 노출 없음`);
    assert.ok(!text.includes('2,799,960'), `${id}: 계산된 실현손익 노출 없음`);
    assert.ok(!text.includes('고쳐 두세요'), `${id}: 주문 후 기실현손익 안내 숨김`);
  }
  assert.ok(sheet.includes('신선도 확인 후 표시'), '수량·손익은 확인 후 표시라고 알린다');
  /* 기실현 양도손익·공제 잔여는 사용자 입력값이라 그대로 보인다 */
  assert.match(sheet, /기실현 양도손익 −30만원 · 연 250만원 양도차익 기본공제 잔여 280만원/);
  /* 대조: 최신이면 같은 수량이 보인다 */
  const fresh = bootApp({ store: { [STORE]: usDirectState() } });
  assert.ok(fresh.text('buy-sheet').includes('6.2658주'));
  assert.ok(fresh.text('buy-sheet').includes('47.3746주'));
  assert.ok(fresh.text('buy-sheet').includes('고쳐 두세요'));
});

/* ---------------- P0-3 장중 수동가 세션 ---------------- */

const patchQuoteDay = (w, day, builtAt) => {
  for (const a of Object.values(w.MCQ.accounts)) a.date = day;
  const a = usDir(w);
  a.end = day;
  a.dates[a.dates.length - 1] = day;
  a.fxDates[a.fxDates.length - 1] = day;
  w.MCB.meta.builtAt = builtAt;
};

test('P0-3 장중(토 01:00 KST = 미국 금 11:00 ET)에 넣은 SGOV $90 은 같은 세션의 12-18 확정 종가에 진다', () => {
  /* 토요일 01:00 KST = 2026-12-18 16:00 UTC, 미국 금요일 장중. 자동 종가는 아직 목요일(12-17) */
  const a = bootApp({
    now: '2026-12-18T16:00:00Z',
    store: { [STORE]: { account: 'us-direct', view: 'today', accounts: {}, contrib: { 'us-direct': 1000 } } },
    patch: (w) => patchQuoteDay(w, '2026-12-17', '2026-12-18T15:00:00Z'),
  });
  a.fire('sections', 'click', a.el('sections').querySelector('[data-act="holdings"]'));
  a.input('[data-h="price"][data-k="SGOV"]', '90');
  a.press('[data-x="holdings-save"]');
  const saved = a.state().accounts['us-direct'];
  assert.equal(saved.price.SGOV, 90);
  assert.equal(saved.priceAt.SGOV, localISODate('2026-12-18T16:00:00Z'), '기기 로컬 날짜(KST 기기면 2026-12-19)');
  assert.equal(saved.priceAtUtc.SGOV, '2026-12-18T16:00:00.000Z', '입력 시각(UTC)을 함께 저장');
  assert.equal(a.win.MCPWA.presetView().plan.rows.find((r) => r.etf === 'SGOV').price, 90, '같은 세션 확정 종가 전에는 수동가 사용');

  /* 일요일 12:00 KST — 12-18 금요일 확정 종가가 들어오면 자동 기준가로 돌아간다 */
  const b = bootApp({
    now: '2026-12-20T03:00:00Z',
    store: { [STORE]: a.state() },
    patch: (w) => patchQuoteDay(w, '2026-12-18', '2026-12-19T22:00:00Z'),
  });
  const pv = b.win.MCPWA.presetView();
  const sgov = pv.plan.rows.find((r) => r.etf === 'SGOV');
  const control = bootApp({
    now: '2026-12-20T03:00:00Z',
    store: { [STORE]: { account: 'us-direct', view: 'today', accounts: {}, contrib: { 'us-direct': 1000 } } },
    patch: (w) => patchQuoteDay(w, '2026-12-18', '2026-12-19T22:00:00Z'),
  });
  const ctrl = control.win.MCPWA.presetView().plan.rows.find((r) => r.etf === 'SGOV');
  assert.notEqual(sgov.price, 90, '장중 입력 $90 이 확정 종가를 이기지 않는다');
  assert.equal(sgov.price, ctrl.price, '수동가가 없는 대조군과 같은 자동 종가');
  assert.equal(b.win.MCPWA.freshGate().mask, false);
});

test('P0-3 장 마감 뒤(금 22:00 ET)·주말 입력은 다음 거래 세션(월)에 귀속돼 다음 확정 종가까지 남는다', () => {
  const a = bootApp({
    now: '2026-12-19T03:00:00Z', /* 토요일 12:00 KST = 금요일 22:00 ET(마감 뒤) */
    store: { [STORE]: { account: 'us-direct', view: 'today', accounts: {}, contrib: { 'us-direct': 1000 } } },
    patch: (w) => patchQuoteDay(w, '2026-12-18', '2026-12-19T00:00:00Z'),
  });
  a.fire('sections', 'click', a.el('sections').querySelector('[data-act="holdings"]'));
  a.input('[data-h="price"][data-k="SGOV"]', '90');
  a.press('[data-x="holdings-save"]');
  const st = a.state();
  assert.equal(a.win.MCPWA.presetView().plan.rows.find((r) => r.etf === 'SGOV').price, 90, '종가 나온 뒤 넣은 값은 최신');
  /* 월요일 12:00 KST: 아직 월요일 종가 전 — 금요일 확정 종가(12-18)는 이 입력을 이기지 못한다 */
  const mon = bootApp({
    now: '2026-12-21T03:00:00Z',
    store: { [STORE]: st },
    patch: (w) => patchQuoteDay(w, '2026-12-18', '2026-12-20T22:00:00Z'),
  });
  assert.equal(mon.win.MCPWA.presetView().plan.rows.find((r) => r.etf === 'SGOV').price, 90);
  /* 화요일 12:00 KST = 월요일 종가 확정 후 → 자동 종가 */
  const tue = bootApp({
    now: '2026-12-22T03:00:00Z',
    store: { [STORE]: st },
    patch: (w) => patchQuoteDay(w, '2026-12-21', '2026-12-21T22:00:00Z'),
  });
  assert.notEqual(tue.win.MCPWA.presetView().plan.rows.find((r) => r.etf === 'SGOV').price, 90);
});

/* ---------------- P0-4 통화 단위 ---------------- */

test('P0-4 달러 계좌의 무시 안내는 50원이 아니라 $50 로 적는다(원화 계좌는 원)', () => {
  const us = bootApp({
    store: { [STORE]: { account: 'us-direct', view: 'today', accounts: { 'us-direct': { ...HOLD, price: { SGOV: 50 } } }, contrib: { 'us-direct': 0 } } },
  });
  const item = us.win.MCPWA.freshGate().items.find((it) => it.key === 'priceIgnored');
  assert.ok(item);
  assert.match(item.text, /\$50/);
  assert.doesNotMatch(item.text, /50원/);
  const kr = bootApp({
    store: { [STORE]: { account: 'us-isa', view: 'today', accounts: { 'us-isa': { qty: {}, price: { '379800': 20000 }, avgCost: {}, ticker: {}, cash: 0, addCash: 0 } }, contrib: { 'us-isa': 0 } } },
  });
  const kit = kr.win.MCPWA.freshGate().items.find((it) => it.key === 'priceIgnored');
  assert.match(kit.text, /20,000원/);
});

/* ---------------- P1-5 환율 ---------------- */

test('P1-5 환율 봉 날짜는 거래소 시간대(런던)로 계산한다 — 서머타임 금요일 23:00 UTC 가 토요일이 아니라 금요일', () => {
  const ts = Date.UTC(2026, 9, 22, 23, 0, 0) / 1000; /* 2026-10-22 23:00 UTC = 런던(DST) 10-23 00:00 */
  assert.equal(barDateOfTimestamp(ts, 'Europe/London'), '2026-10-23');
  assert.equal(barDateOfTimestamp(ts, 'UTC'), '2026-10-22', 'UTC 로 자르면 하루 앞(예전 버그)');
  assert.equal(barDateOfTimestamp(Date.UTC(2026, 11, 20, 0, 0, 0) / 1000, 'Europe/London'), '2026-12-20', '겨울은 UTC 와 같다');
  assert.equal(marketTimezone('KRW=X'), 'Europe/London');
  assert.equal(marketTimezone('VOO'), 'America/New_York');
  assert.equal(marketTimezone('069500.KS'), 'Asia/Seoul');
  /* build_backtest 는 응답 meta.exchangeTimezoneName 을 쓰고 원본 시각(t)을 캐시에 남긴다 */
  const src = read('tools/build_backtest.mjs');
  assert.ok(src.includes('exchangeTimezoneName'), '원본 시간대 메타 활용');
  assert.ok(src.includes('barDateOfTimestamp'), '시간대 기준 날짜 계산');
  assert.ok(src.includes('t: res.timestamp[i]'), '원본 timestamp 보존');
  assert.ok(!src.includes("new Date(t * 1000).toISOString().slice(0, 10)"), 'UTC 절단 제거');
});

test('P1-5 validateBacktest 는 환율 0·음수·문자열·NaN·null 을 거부한다', () => {
  const data = () => ({
    meta: { builtAt: '2027-01-02T00:00:00Z' },
    accounts: {
      'us-direct': {
        market: 'US', dates: ['2026-12-30', '2026-12-31'], start: '2026-12-30', end: '2026-12-31',
        prices: { A: [1, 1] }, fx: [1330, 1333], fxDates: ['2026-12-30', '2026-12-31'],
      },
    },
  });
  const now = new Date('2027-01-02T00:00:00Z');
  assert.deepEqual(validateBacktest(data(), { now }), []);
  for (const bad of [0, -1, 'err', NaN, Infinity, null]) {
    const d = data();
    d.accounts['us-direct'].fx[1] = bad;
    const errs = validateBacktest(d, { now });
    assert.ok(errs.some((e) => /fx\[1\].*양수가 아니다/.test(e)), String(bad));
  }
});

test('P1-5 낡은 환율은 미국 직투 과세 매도만 보류한다 — 신규 매수 수량은 가리지 않는다', () => {
  /* 보유 없이 $1,000 신규 매수만: 환율이 하루 낡아도 12개 매수 행 수량이 그대로 보인다 */
  const a = bootApp({
    store: { [STORE]: { account: 'us-direct', view: 'today', accounts: {}, contrib: { 'us-direct': 1000 } } },
    patch: (w) => { const fx = usDir(w).fxDates; fx[fx.length - 1] = '2026-12-23'; },
  });
  const g = a.win.MCPWA.freshGate();
  assert.equal(g.mask, false, '전체 가림 아님');
  assert.equal(g.sellHold, true, '매도만 보류');
  assert.equal(g.items.find((it) => it.key === 'fx').scope, 'sell');
  const sheet = a.text('buy-sheet');
  assert.ok(sheet.includes('0.6766주'), '신규 매수 수량 표시');
  assert.ok(!sheet.includes('금액 미확정'), '가림 문구 없음');
  assert.match(sheet, /환율.*낡음|환율 자료 낡음/, '환율 안내는 남는다');

  /* 보유가 밴드를 넘으면: 매도는 계획에서 보류(수량 0), 매수는 표시 */
  const b = bootApp({
    store: { [STORE]: { ...usDirectState(), contrib: { 'us-direct': 1000 } } },
    patch: (w) => { const fx = usDir(w).fxDates; fx[fx.length - 1] = '2026-12-23'; },
  });
  const pv = b.win.MCPWA.presetView();
  const voo = pv.plan.rows.find((r) => r.etf === 'VOO/VTI');
  assert.equal(voo.side, '유지');
  assert.equal(voo.qty, 0, '낡은 환율로 미국 직투 매도 수량을 만들지 않는다');
  assert.match(voo.holdReason, /환율 기준일 2026-12-23.*낡아.*매도를 보류/);
  assert.equal(b.win.MCPWA.freshGate().mask, false);
  const buy = pv.plan.rows.find((r) => r.side === '매수' && r.qty > 0);
  assert.ok(buy, '매수 주문은 남는다');
  assert.ok(b.text('buy-sheet').includes(qTxt(buy.qty)), '보여 주는 매수 수량');
  assert.ok(!b.text('buy-sheet').includes('금액 미확정'));

  /* 환율 값 자체가 잘못(0·문자열)이면 게이트가 정상으로 표시하지 않는다 */
  const bad = bootApp({ store: { [STORE]: usDirectState() }, patch: (w) => { const fx = usDir(w).fx; fx[fx.length - 1] = 0; } });
  const bg = bad.win.MCPWA.freshGate();
  const bit = bg.items.find((it) => it.key === 'fx');
  assert.equal(bit.level, 'stale');
  assert.match(bit.text, /환율 값이 올바르지 않습니다/);
  assert.equal(bg.mask, false);
  assert.equal(bad.win.MCPWA.presetView().plan.rows.find((r) => r.etf === 'VOO/VTI').side, '유지');
});

test('P1-5 게이트와 매도 기준일 통일 — 월요일 장중 수동가(12-21)가 넣어도 금요일 환율(12-18)로 VOO 매도가 계산된다', () => {
  const st = usDirectState({ price: { SGOV: 100 }, priceAt: { SGOV: '2026-12-21' }, priceAtUtc: { SGOV: '2026-12-21T03:00:00.000Z' } });
  const patch = (w) => patchQuoteDay(w, '2026-12-18', '2026-12-20T22:00:00Z');
  const a = bootApp({ now: '2026-12-21T03:00:00Z', store: { [STORE]: st }, patch });
  const base = bootApp({ now: '2026-12-21T03:00:00Z', store: { [STORE]: usDirectState() }, patch });
  const g = a.win.MCPWA.freshGate();
  assert.equal(g.mask, false);
  assert.equal(g.state, 'ok', g.reasons.join(' / '));
  assert.equal(g.items.find((it) => it.key === 'fx').level, 'ok');
  const pv = a.win.MCPWA.presetView();
  assert.equal(pv.fxBlock, null, '수동가 날짜 때문에 환율이 낡았다고 보지 않는다');
  const voo = pv.plan.rows.find((r) => r.etf === 'VOO/VTI');
  const ctrl = base.win.MCPWA.presetView().plan.rows.find((r) => r.etf === 'VOO/VTI');
  assert.equal(voo.side, '매도');
  assert.ok(voo.qty > 0);
  assert.equal(voo.qty, ctrl.qty, '수동가가 없을 때와 같은 매도 수량');
  assert.equal(pv.plan.rows.find((r) => r.etf === 'SGOV').price, 100, '수동 입력가 자체는 그 세션의 값으로 쓴다');
});

/* ---------------- P1-6 한국 지표 실패 격리 ---------------- */

test('P1-6 한국 지표 실패 상태는 기존 값과 분리해 기록하고, 실패해도 마지막 성공 시각을 지우지 않는다', () => {
  const v = collectionVerdict({ failedIds: ['kr-9'] });
  const failed = buildKrStatus({ nowIso: '2027-01-02T00:30:00Z', verdict: v, prevStatus: { ok: true, lastSuccessAt: '2027-01-01T23:00:00Z' } });
  assert.deepEqual([failed.ok, failed.status, failed.keptPrevious], [false, 'failed', true]);
  assert.deepEqual(failed.failedIds, ['kr-9']);
  assert.equal(failed.lastSuccessAt, '2027-01-01T23:00:00Z', '이전 성공 시각 보존');
  assert.equal(failed.lastAttemptAt, '2027-01-02T00:30:00Z');
  const okRec = buildKrStatus({ nowIso: '2027-01-03T00:30:00Z', verdict: collectionVerdict({ failedIds: [] }), prevStatus: failed });
  assert.deepEqual([okRec.ok, okRec.status, okRec.keptPrevious, okRec.lastSuccessAt], [true, 'ok', false, '2027-01-03T00:30:00Z']);
  assert.equal(KR_STATUS_REL, 'data/kr-auto-status.json');
});

test('P1-6 실제 스크립트 — 필수 지표 실패는 여전히 exit 2(fail-closed)지만 상태 파일을 따로 남기고 픽스처는 그대로 둔다', () => {
  const fixture = path.join(ROOT, 'fixtures/macro-kr.json');
  const before = fs.readFileSync(fixture);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-status-'));
  try {
    const statusPath = path.join(dir, 'kr-auto-status.json');
    fs.writeFileSync(statusPath, JSON.stringify({ ok: true, lastSuccessAt: '2027-01-01T12:00:00.000Z' }));
    const r = spawnSync(process.execPath, ['tools/build_manual_kr.mjs', '--refresh'], {
      cwd: ROOT,
      env: { ...process.env, ECOS_API_KEY: '', KR_STATUS_WRITE: '1', KR_STATUS_PATH: statusPath },
      encoding: 'utf8',
      timeout: 60000,
    });
    const log = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
    assert.equal(r.status, 2, `exit=${r.status}\n${log.slice(-400)}`);
    assert.match(log, /필수 자동지표 수집 실패 9\/9/);
    assert.match(log, /기존 값 유지/);
    assert.deepEqual(fs.readFileSync(fixture), before, '기존 fixtures/macro-kr.json 은 그대로');
    assert.equal(fs.existsSync(`${fixture}.tmp`), false);
    const st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    assert.equal(st.ok, false);
    assert.equal(st.status, 'failed');
    assert.equal(st.keptPrevious, true);
    assert.equal(st.failedIds.length, 9);
    assert.equal(st.lastSuccessAt, '2027-01-01T12:00:00.000Z', '실패가 마지막 성공 시각을 덮지 않는다');
    assert.match(st.note, /기존 값 유지/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  /* 시험(환경 없음)은 저장소의 상태 파일을 건드리지 않는다 — 상태 기록은 워크플로 단계(KR_STATUS_WRITE=1)나 --write-status 일 때만 */
  const src = read('tools/build_manual_kr.mjs');
  assert.ok(src.includes('KR_STATUS_WRITE') && src.includes('KR_STATUS_PATH'));
});

test('P1-6 build_cycle — 한국 축 전체 실패 때 prev.kr.latest 6개 값까지 보존한다', () => {
  const latest = {
    leading: { m: '2026-10', v: 103.7 },
    exports: { m: '2026-10', v: 12.3 },
    coreCpi: { m: '2026-10', v: 2.1 },
    headlineCpi: { m: '2026-10', v: 2.4 },
    baseRate: { m: '2026-10', v: 2.5 },
    longRate: { m: '2026-10', v: 3.0 },
  };
  const prev = {
    meta: { krSource: { live: true, stats: [{ name: '한국은행 ECOS 901Y067/I16E' }] } },
    kr: { current: { asOf: '2026-10', g: 1.2, i: 0.4, label: '확장', statusLabel: '확장' }, rows: [{ m: '2026-10' }], latest, reference: { asOf: '2026-10' }, inflation: { core: { available: true }, usableForConfirm: true, computedThisBuild: true } },
    v26: { ok: true },
  };
  const fb = krFailureFallback(prev, 'ECOS timeout https://ecos.bok.or.kr/api/StatisticSearch/SECRET');
  assert.equal(Object.keys(fb.krLatest).length, 6);
  assert.deepEqual(fb.krLatest, latest, '6개 원자료 요약 보존');
  assert.deepEqual(fb.krSummary, prev.kr.current);
  assert.deepEqual(fb.krRows, prev.kr.rows);
  assert.deepEqual(fb.krReference, prev.kr.reference);
  assert.equal(fb.krSource.live, false);
  assert.match(fb.krSource.note, /이전 값 유지/);
  assert.doesNotMatch(fb.krSource.note, /SECRET/, '인증키·주소는 지운다');
  assert.equal(fb.krInflation.computedThisBuild, false);
  assert.equal(fb.krInflation.usableForConfirm, true, '이전 가용성 유지');
  const none = krFailureFallback(null, 'x');
  assert.equal(none.krLatest, null);
  assert.equal(none.krSummary, null);
  const src = read('tools/build_cycle.mjs');
  assert.ok(src.includes('krFailureFallback(prev, e.message)'));
  assert.ok(src.includes('krLatest = fb.krLatest'));
});

test('P1-6 update-run 기록은 가격 성공 시각과 한국 지표 성공 시각을 따로 적는다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-times-'));
  try {
    fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'fixtures'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'data/backtest.json'), JSON.stringify({ meta: { builtAt: '2027-01-02T00:30:00.000Z' } }));
    fs.writeFileSync(path.join(dir, 'data/kr-auto-status.json'), JSON.stringify({ ok: false, status: 'failed', failedIds: ['kr-9'], lastSuccessAt: '2027-01-01T12:00:00.000Z', lastAttemptAt: '2027-01-02T00:20:00.000Z' }));
    fs.writeFileSync(path.join(dir, 'fixtures/macro-kr.json'), JSON.stringify({ snapshot: { collectedAt: '2026-12-31' } }));
    const t = collectionTimes(dir);
    assert.equal(t.priceOkAt, '2027-01-02T00:30:00.000Z', '가격 성공 시각');
    assert.equal(t.krOkAt, '2027-01-01T12:00:00.000Z', '한국 지표 마지막 성공 시각');
    assert.notEqual(t.priceOkAt, t.krOkAt, '두 시각을 섞지 않는다');
    assert.equal(t.krFailed, true);
    assert.deepEqual(t.krFailedIds, ['kr-9']);
    const notes = sourceNotes(dir, new Date('2027-01-02T01:00:00Z'));
    const n = notes.find((x) => x.startsWith('한국 지표 수집 실패'));
    assert.ok(n, notes.join('\n'));
    assert.match(n, /2027-01-01T12:00:00\.000Z/);
    assert.match(n, /2027-01-02T00:30:00\.000Z/);
    /* 성공 상태면 실패 안내가 없고 두 시각이 각각 기록된다 */
    fs.writeFileSync(path.join(dir, 'data/kr-auto-status.json'), JSON.stringify({ ok: true, status: 'ok', failedIds: [], lastSuccessAt: '2027-01-02T00:25:00.000Z' }));
    const t2 = collectionTimes(dir);
    assert.equal(t2.krFailed, false);
    assert.equal(t2.krOkAt, '2027-01-02T00:25:00.000Z');
    assert.ok(!sourceNotes(dir, new Date('2027-01-02T01:00:00Z')).some((x) => x.startsWith('한국 지표 수집 실패')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.ok(Array.isArray(sourceNotes(ROOT)));
});

test('P1-6 워크플로 사본 — 한국 지표 단계는 실패해도 계속(continue-on-error)하고, 커밋 뒤 마지막에 실패로 표시한다', () => {
  assert.match(DOC, /^# 워크플로 판: 2027-01-02-v2$/m);
  const step = (name) => {
    const i = DOC.indexOf(`- name: ${name}`);
    assert.ok(i > 0, name);
    const j = DOC.indexOf('\n      - name:', i + 1);
    return DOC.slice(i, j < 0 ? undefined : j);
  };
  const kr = step('한국 9지표 ECOS 자동 수집');
  assert.match(kr, /id: manual_kr\n\s+continue-on-error: true\n/, '한국 지표 단계만 격리');
  assert.match(kr, /KR_STATUS_WRITE: '1'/, '상태 기록은 이 단계에서만 켠다(CI 시험 자식 프로세스로 상속되지 않게)');
  assert.match(kr, /node tools\/build_manual_kr\.mjs --refresh/);
  const failStep = step('한국 지표 수집 실패 표시');
  assert.match(failStep, /steps\.manual_kr\.outcome == 'failure'/);
  assert.match(failStep, /exit 1/, '실패 사실을 숨기지 않는다');
  assert.ok(DOC.indexOf('- name: 한국 지표 수집 실패 표시') > DOC.indexOf('- name: 자동 커밋·푸시'), '커밋 뒤에 실패 표시');
  const add = /git add (data\/backtest\.json[\s\S]*?)\n\s+if git diff/.exec(DOC)[1];
  assert.ok(add.includes('data/kr-auto-status.json'), '상태 파일도 함께 커밋');
  assert.match(DOC, /한국 지표 수집 실패 표시/);
  assert.match(DOC, /가격 성공 시각과 한국 지표 성공 시각을 따로 적는다/);
});

/* ---------------- P1-7 이중 게이트 ---------------- */

test('P1-7 반대통화 성과가 없으면 이중 게이트는 통과가 아니라 판정 불가다', () => {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const pct1 = (x) => (x == null ? '—' : x.toFixed(1) + '%');
  const BG = new Function(
    'esc', 'pct1',
    slice(app, '/** ④ C9 — 반대통화(USD↔KRW) 성과. 일별 기준가(NAV)에 환율을 곱해 다시 잰다. */', '  /** ④ 무엇을 어떻게 계산했는지') +
      '\nreturn { btOtherCurrency, btGate };',
  )(esc, pct1);
  const N = 40;
  const dates = Array.from({ length: N }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
  const nav = dates.map((_, i) => 1 + i * 0.01);
  const res = { headline: { twrAnnual: 12, mdd: { pct: -12 } }, meta: { start: dates[0], end: dates[N - 1], nav } };
  const dualRow = (html) => {
    const i = html.indexOf('<tr class="gate-dual">');
    assert.ok(i >= 0);
    return html.slice(i, html.indexOf('</tr>', i));
  };
  /* ① 환율 배열 없음 */
  const noFx = { id: 'us-direct', currency: 'USD', dates, fx: [] };
  assert.equal(BG.btOtherCurrency(res, noFx), null);
  const h1 = BG.btGate(res, noFx);
  assert.match(dualRow(h1), /판정 불가/);
  assert.doesNotMatch(dualRow(h1), /통과/);
  assert.match(h1, /반대통화 판정 불가/);
  /* ② 관측 29일(계산 가능한 날 30개 미만) → 여전히 판정 불가 */
  const fx29 = dates.map((_, i) => (i < 29 ? 1300 : null));
  assert.equal(BG.btOtherCurrency(res, { ...noFx, fx: fx29 }), null);
  assert.match(dualRow(BG.btGate(res, { ...noFx, fx: fx29 })), /판정 불가/);
  /* ③ 30일 이상 정상이면 두 통화로 판정한다 */
  const fx30 = dates.map((_, i) => (i < 30 ? 1300 : null));
  const other = BG.btOtherCurrency(res, { ...noFx, fx: fx30 });
  assert.ok(other, '30일부터 반대통화 성과 계산');
  const h3 = BG.btGate(res, { ...noFx, fx: fx30 });
  assert.match(dualRow(h3), /· 통과/);
  assert.match(dualRow(h3), /② 목표\(Target\)/);
});
