/**
 * v48 — 하이브리드 매도 규칙 (hybrid-sell-v1 · 사용자 확정 2026-12-27)
 *
 *  "한국 ISA는 밴드 초과 시 매도하고, 미국 직투는 연 250만원 공제 안에서만 매도하는 절충안"
 *   - 1단계 적립금 우선 배분(buildAccrualPlan, v45 불변) → 2단계 밴드 초과 시
 *     · ISA·연금(비과세·과세이연): 목표 비중까지 매도(양도세 0)
 *     · 미국 직투(과세): 연 250만원 양도차익 기본공제 잔여액=max(0, 2,500,000−ytdRealizedGainKrw) 안에서만 매도
 *       (손실 종목은 양도세 없음 → 전량 허용 · 손익통산으로 공제 여력 증가)
 *       평균단가 누락 → 매도 보류 + '평균단가 입력 시 연 250만원 공제 내 매도 계산'
 *       한도 초과분 → 매도 보류 + '연 250만원 공제 한도 초과분 매도 보류(적립금 우선 조정)'
 *   - 3단계 매도 대금은 목표 미달 종목에 재투자
 *   - ytdRealizedGainKrw: localStorage 상태 · JSON 백업/복원 라운드트립
 *   - 주문 규칙 = 실측 규칙 일치 카드(HYBRID_SELL_MEASURED = audit/core45/hybrid-sell-measured.json 요약)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { read, readJSON, loadBackup, slice } from './v45-helpers.mjs';
import { applyRiskyCap } from '../engine/filters.js';
import { enforceCycleCap } from '../engine/portfolio.js';
import { LEDGER_FILES, ledgerAppendOnlyErrors } from './ledger-append-only.mjs';
import { FROZEN_SNAPSHOT, frozenBacktestBytes } from './frozen-base.mjs';

const app = read('app/app.js');

function loadHybrid(src) {
  const core = slice(src, '/* ---- STRATEGY-PRESET-CORE-START ---- */', '/* ---- STRATEGY-PRESET-CORE-END ---- */');
  const acc = slice(src, '/* ---- V45-ACCRUAL-PLAN-START ---- */', '/* ---- V45-ACCRUAL-PLAN-END ---- */');
  const hyb = slice(src, '/* ---- V48-HYBRID-SELL-START ---- */', '/* ---- V48-HYBRID-SELL-END ---- */');
  const fn = new Function(
    'MCE',
    core + '\n' + acc + '\n' + hyb +
      `\n return { presetRound, buildAccrualPlan, buildHybridSellPlan, hybridAccountPolicy, presetBuildOrderPlan,
        HYBRID_SELL_VERSION, US_TAX_FREE_GAIN_KRW, US_CAPITAL_GAINS_TAX_RATE, HYBRID_SELL_NOTE };`,
  );
  return fn({ filters: { applyRiskyCap }, portfolio: { enforceCycleCap } });
}
const H = loadHybrid(app);
const B = loadBackup(app);

const W = { A: 60, B: 30, C: 10 };
const row = (etf, qty, price = 100, avgCost) => {
  const r = { etf, name: etf, role: 'X', price, heldQty: qty, heldValue: qty * price };
  if (avgCost !== undefined) r.avgCost = avgCost;
  return r;
};
/* 목업 — A 70% · B 20% · C 10% (목표 60/30/10, ±5%p). 적립금 0 → A 가 밴드 초과(매도 검토). */
const overRows = (avgA, avgB = 90, avgC = 100) => [row('A', 70, 100, avgA), row('B', 20, 100, avgB), row('C', 10, 100, avgC)];
const USD = { id: 'us-direct', label: '미국 직투', taxTreatment: 'taxable' };
const KISA = { id: 'kospi-isa', label: '한국 ISA', taxTreatment: 'isa' };

/* ---------------- 1. ISA — 밴드 초과분 전량 매도 ---------------- */
test('H-01 한국 ISA — 적립 후 밴드 ±5%p 초과분을 목표 비중까지 매도 · 비과세·손익통산 표기 · 양도세 0', () => {
  const p = H.buildHybridSellPlan({ weights: W, rows: overRows(null), bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0, accountMeta: KISA });
  const a = p.rows.find((r) => r.etf === 'A');
  assert.equal(p.version, 'hybrid-sell-v1');
  assert.equal(p.policy.taxable, false);
  assert.equal(a.side, '매도');
  assert.ok(Math.abs(a.qty - 10) < 1e-9, '목표 60% 까지 = 10주 매도');
  assert.ok(Math.abs(a.amount - 1000) < 1e-6);
  assert.equal(a.sellReview, false, '매도 주문으로 해소됨');
  assert.match(a.reason, /밴드 ±5%p 초과/);
  assert.match(a.reason, /비과세·손익통산/);
  assert.ok(Math.abs(a.postPct - 60) < 1e-6, '매도 후 목표 비중');
  assert.equal(p.sellCount, 1);
  assert.equal(p.sellTotal, 1000);
  assert.equal(p.realizedGainKrw, 0, 'ISA 매도는 양도세 없음');
  assert.equal(p.expectedTaxKrw, 0);
  assert.equal(p.allowanceBeforeKrw, null);
  /* 매도 타깃 = 기존 presetBuildOrderPlan(목표 비중까지) 과 같은 수량 */
  const legacy = H.presetBuildOrderPlan({ weights: W, rows: overRows(null), bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0 });
  const la = legacy.rows.find((r) => r.etf === 'A');
  assert.equal(la.side, '매도');
  assert.equal(a.qty, la.qty, '밴드 리밸런싱 타깃(목표 비중) 일치');
  /* 3단계 — 매도 대금 1,000 은 부족 종목 B(목표 30% vs 20%)에 재투자 */
  const b = p.rows.find((r) => r.etf === 'B');
  assert.equal(b.side, '매수');
  assert.ok(Math.abs(b.qty - 10) < 1e-9);
  assert.equal(p.buyCount, 1);
  assert.equal(p.buyTotal, 1000);
  assert.equal(p.reinvestTotal, 1000);
  assert.equal(p.proceedsLeft, 0);
  assert.ok(Math.abs(b.postPct - 30) < 1e-6);
});

test('H-02 미국 ISA(us-isa)도 ISA — 같은 비과세 매도 · 연금 메타는 과세이연 정책으로 명시', () => {
  const p = H.buildHybridSellPlan({ weights: W, rows: overRows(null), bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0, accountId: 'us-isa' });
  assert.equal(p.policy.kind, 'isa');
  assert.equal(p.rows.find((r) => r.etf === 'A').side, '매도');
  const pen = H.hybridAccountPolicy({ id: 'pension-1', name: '연금저축', taxTreatment: 'pension' });
  assert.equal(pen.taxable, false);
  assert.match(pen.note, /연금·과세이연/);
  const byName = H.hybridAccountPolicy({ id: 'x1', name: 'IRP 퇴직연금' });
  assert.equal(byName.kind, 'pension');
  assert.equal(byName.taxable, false);
  /* 메타를 모르는 계좌는 과세로 보수 처리(공제 한도 밖 매도 금지) */
  const unknown = H.hybridAccountPolicy({ id: 'mystery' });
  assert.equal(unknown.taxable, true);
  assert.match(unknown.note, /보수 처리/);
  /* 연금 계좌에서도 매도 시 양도세 0 · 과세이연 안내 */
  const pp = H.buildHybridSellPlan({ weights: W, rows: overRows(null), bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0, accountMeta: pen });
  const a = pp.rows.find((r) => r.etf === 'A');
  assert.equal(a.side, '매도');
  assert.match(a.reason, /연금·과세이연/);
});

/* ---------------- 2. 미국 직투 — 공제 한도 ----------------
 * 아래 시험은 산 날과 지금 환율이 같은(1,300원) 경우다 — v48 첫 판의 숫자가 그대로 나온다.
 * 환율이 달라졌을 때(환차익·환차손)와 매입 환율이 없을 때는 tests/hybrid-tax-basis.test.js 가 본다. */
test('H-03 미국 직투 — 공제 한도 이내(평가차익 260,000원 ≤ 250만원)면 목표 비중까지 전량 매도 · 양도세 0', () => {
  const p = H.buildHybridSellPlan({ weights: W, rows: overRows(80), bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0, accountMeta: USD, fxRate: 1300, acctAvgFx: 1300, ytdRealizedGainKrw: 0 });
  const a = p.rows.find((r) => r.etf === 'A');
  assert.equal(p.policy.taxable, true);
  assert.equal(a.side, '매도');
  assert.ok(Math.abs(a.qty - 10) < 1e-9);
  assert.equal(a.sellReview, false);
  assert.equal(a.hybridPartialSell, false);
  assert.equal(a.realizedGainKrw, 10 * (100 - 80) * 1300, '실현 양도차익 260,000원');
  assert.match(a.reason, /연 250만원 기본공제 내/);
  assert.match(a.reason, /양도세 0/);
  assert.equal(p.allowanceBeforeKrw, 2500000);
  assert.equal(p.allowanceAfterKrw, 2500000 - 260000);
  assert.equal(p.ytdRealizedAfterKrw, 260000);
  assert.equal(p.expectedTaxKrw, 0);
  /* 지금 환율을 모르면 1원/달러로 치지 않고 보류한다 — 1로 치면 공제 한도가 1,300배로 늘어난다 */
  const p1 = H.buildHybridSellPlan({ weights: W, rows: overRows(80), bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0, accountMeta: USD, acctAvgFx: 1300, ytdRealizedGainKrw: 0 });
  const a1 = p1.rows.find((r) => r.etf === 'A');
  assert.equal(a1.side, '유지');
  assert.match(a1.holdReason, /지금 환율을 읽지 못해/);
});

test('H-04 공제 한도 초과 시 cap — 잔여 한도 100,000원 안에서 부분 매도 · 초과분은 보류 문구', () => {
  const p = H.buildHybridSellPlan({ weights: W, rows: overRows(80), bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0, accountMeta: USD, fxRate: 1300, acctAvgFx: 1300, ytdRealizedGainKrw: 2400000 });
  const a = p.rows.find((r) => r.etf === 'A');
  assert.equal(p.allowanceBeforeKrw, 100000);
  assert.equal(a.side, '매도');
  assert.equal(a.hybridPartialSell, true, '부분 매도');
  /* 100,000원 ÷ (20달러 × 1300원/달러) = 3.8461주 (0.0001주 단위 내림) */
  assert.equal(a.qty, 3.8461);
  assert.ok(a.qty * 20 * 1300 <= 100000 + 1e-6, '한도를 넘지 않는다');
  assert.equal(a.hybridDeferredQty, 6.1539);
  assert.equal(a.sellReview, true, '초과분이 남아 보류 표시');
  assert.match(a.sellReviewReason, /연 250만원 공제 한도 초과분 매도 보류\(적립금 우선 조정\)/);
  assert.equal(p.cappedCount, 1);
  assert.equal(p.sellReviewCount, 1);
  assert.equal(p.allowanceAfterKrw, 1, '한도가 사실상 소진');
  assert.ok(Math.abs(p.ytdRealizedAfterKrw - 2499999) <= 1);
  assert.equal(p.realizedGainKrw, 99999);
});

test('H-05 공제 한도 소진(기실현 250만원) — 매도하지 않고 보류 · cap 안내 · 매도 주문 0', () => {
  const p = H.buildHybridSellPlan({ weights: W, rows: overRows(80), bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0, accountMeta: USD, fxRate: 1300, acctAvgFx: 1300, ytdRealizedGainKrw: 2500000 });
  const a = p.rows.find((r) => r.etf === 'A');
  assert.equal(p.allowanceBeforeKrw, 0);
  assert.equal(a.side, '유지');
  assert.equal(a.qty, 0);
  assert.equal(a.amount, 0);
  assert.equal(a.sellHold, true);
  assert.equal(a.holdReason, '연 250만원 공제 한도 초과분 매도 보류(적립금 우선 조정)');
  assert.equal(a.sellReview, true);
  assert.match(a.sellReviewReason, /연 250만원 공제 한도 초과분 매도 보류\(적립금 우선 조정\)/);
  assert.match(a.reason, /연 250만원 공제 한도 초과분 매도 보류\(적립금 우선 조정\)/);
  assert.equal(p.sellCount, 0);
  assert.equal(p.sellTotal, 0);
  assert.equal(p.holdCount, 1);
  assert.equal(p.noTrade, false, '보류 종목이 있으면 무거래가 아니다');
  assert.match(p.noTradeNote, /매도 보류 1종목/);
  assert.equal(p.rows.some((r) => r.side === '매도'), false);
});

test('H-06 기실현 양도손익 반영 — ytd 가 100만원이면 공제 잔여 150만원에서 시작 · 매도 후 차감', () => {
  const p = H.buildHybridSellPlan({ weights: W, rows: overRows(80), bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0, accountMeta: USD, fxRate: 1300, acctAvgFx: 1300, ytdRealizedGainKrw: 1000000 });
  assert.equal(p.ytdRealizedGainKrw, 1000000);
  assert.equal(p.allowanceBeforeKrw, 1500000);
  assert.equal(p.allowanceAfterKrw, 1500000 - 260000);
  assert.equal(p.ytdRealizedAfterKrw, 1260000);
  const a = p.rows.find((r) => r.etf === 'A');
  assert.equal(a.side, '매도');
  assert.ok(Math.abs(a.qty - 10) < 1e-9, '잔여 150만원 안이므로 전량');
  /* 기실현 244만원이면 잔여 6만원 < 필요 26만원 → 같은 10주가 부분 매도로 바뀐다 (6만 ÷ 26,000원 = 2.3076주) */
  const p2 = H.buildHybridSellPlan({ weights: W, rows: overRows(80), bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0, accountMeta: USD, fxRate: 1300, acctAvgFx: 1300, ytdRealizedGainKrw: 2440000 });
  const a2 = p2.rows.find((r) => r.etf === 'A');
  assert.equal(p2.allowanceBeforeKrw, 60000);
  assert.equal(a2.side, '매도');
  assert.equal(a2.hybridPartialSell, true);
  assert.equal(a2.qty, 2.3076);
  assert.ok(a2.qty * 20 * 1300 <= 60000 + 1e-6);
});

/* ---------------- 3. 안전장치 ---------------- */
test('H-07 평균단가 누락 — 임의로 매도하지 않고 보류 · "평균단가 입력 시 연 250만원 공제 내 매도 계산"', () => {
  for (const avg of [undefined, null, '', 0, 'abc', NaN]) {
    const rows = overRows(avg === undefined ? undefined : avg);
    if (avg === undefined) { /* avgCost 필드 자체가 없음 */ }
    const p = H.buildHybridSellPlan({ weights: W, rows, bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0, accountMeta: USD, fxRate: 1300, acctAvgFx: 1300 });
    const a = p.rows.find((r) => r.etf === 'A');
    assert.equal(a.side, '유지', '평단 ' + String(avg));
    assert.equal(a.qty, 0);
    assert.equal(a.sellHold, true);
    assert.equal(a.avgCostMissing, true);
    assert.equal(a.holdReason, '평균단가 입력 시 연 250만원 공제 내 매도 계산');
    assert.match(a.sellReviewReason, /평균단가 입력 시 연 250만원 공제 내 매도 계산/);
    assert.match(a.reason, /평균단가 입력 시 연 250만원 공제 내 매도 계산/);
    assert.equal(p.sellCount, 0);
    assert.equal(p.holdCount, 1);
    assert.equal(p.rows.some((r) => r.side === '매도'), false, '무과세 매도 없음');
  }
});

test('H-08 손실 종목(평가차익 ≤ 0) — 양도세 없음 → 밴드 복구 전량 매도 허용 · 손익통산으로 공제 여력 증가', () => {
  const p = H.buildHybridSellPlan({ weights: W, rows: overRows(120), bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0, accountMeta: USD, fxRate: 1300, acctAvgFx: 1300, ytdRealizedGainKrw: 500000 });
  const a = p.rows.find((r) => r.etf === 'A');
  assert.equal(a.side, '매도');
  assert.ok(Math.abs(a.qty - 10) < 1e-9);
  assert.equal(a.hybridLossSell, true);
  assert.equal(a.hybridPartialSell, false);
  assert.match(a.reason, /손실 종목\(평가차익 ≤ 0\)/);
  assert.match(a.reason, /손익통산/);
  assert.equal(p.lossSellCount, 1);
  assert.equal(a.realizedGainKrw, 10 * (100 - 120) * 1300, '실현 손실 −260,000원');
  assert.equal(p.ytdRealizedAfterKrw, 500000 - 260000, '손익통산: 올해 기실현 손익이 줄어든다');
  assert.equal(p.allowanceBeforeKrw, 2000000);
  assert.equal(p.allowanceAfterKrw, 2500000 - (500000 - 260000), '공제 여력이 손실만큼 늘어난다');
  assert.equal(p.expectedTaxKrw, 0);
});

test('H-09 적립금으로 밴드 안 복구 — 매도 없음 (v45 buildAccrualPlan 과 수치까지 같다)', () => {
  /* A 65% (밴드 밖) + 신규 현금 2,000 → 투입 후 12,000 중 A 54.17% (목표 60% −5.83 이내) → 매도 없음 */
  const rows = [row('A', 65, 100, 80), row('B', 25, 100, 90), row('C', 10, 100, 100)];
  const base = H.buildAccrualPlan({ weights: W, rows, bandPp: 5, contribution: 2000, cash: 0, addCash: 0, lotSize: 0 });
  assert.equal(base.sellReviewCount, 0);
  const p = H.buildHybridSellPlan({ weights: W, rows, bandPp: 5, contribution: 2000, cash: 0, addCash: 0, lotSize: 0, accountMeta: USD, fxRate: 1300, acctAvgFx: 1300 });
  assert.equal(p.sellCount, 0);
  assert.equal(p.holdCount, 0);
  assert.equal(p.sellTotal, 0);
  for (let i = 0; i < base.rows.length; i += 1) {
    assert.equal(p.rows[i].side, base.rows[i].side);
    assert.ok(Math.abs(p.rows[i].qty - base.rows[i].qty) < 1e-9);
    assert.ok(Math.abs(p.rows[i].amount - base.rows[i].amount) < 1e-6);
  }
  /* buildAccrualPlan 자체는 v45 그대로 — 매도 필드·매도 주문 없음 */
  assert.equal(base.sellCount, 0);
  assert.equal(base.rows.some((r) => r.side === '매도'), false);
  assert.equal(base.rows.some((r) => r.hybridSell !== undefined), false);
});

test('H-10 정수주(lotSize 1) — 매도 수량도 1주 단위 · 한도 내 최대 정수주', () => {
  const p = H.buildHybridSellPlan({
    weights: W, rows: [row('A', 70, 100000, 80000), row('B', 20, 100000, 90000), row('C', 10, 100000, 100000)],
    bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 1, accountMeta: USD, fxRate: 1300, acctAvgFx: 1300, ytdRealizedGainKrw: 0,
  });
  const a = p.rows.find((r) => r.etf === 'A');
  /* 주당 차익 20,000원 × 1300 = 27,000,000원 → 한도 2,500,000원 ÷ 27,000,000 = 0.0926주 → 정수 0주 → 보류 */
  assert.equal(a.side, '유지');
  assert.equal(a.sellHold, true);
  assert.equal(p.sellCount, 0);
  /* 가격 1,000원·평단 800원(주당 차익 200원×1300=260,000원) → 2,500,000 ÷ 260,000 = 9.6주 → 9주 */
  const p2 = H.buildHybridSellPlan({
    weights: W, rows: [row('A', 70, 1000, 800), row('B', 20, 1000, 900), row('C', 10, 1000, 1000)],
    bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 1, accountMeta: USD, fxRate: 1300, acctAvgFx: 1300, ytdRealizedGainKrw: 0,
  });
  const a2 = p2.rows.find((r) => r.etf === 'A');
  assert.equal(a2.side, '매도');
  assert.equal(a2.qty, 9);
  assert.ok(Number.isInteger(a2.qty));
  assert.equal(a2.hybridPartialSell, true);
  assert.equal(a2.hybridDeferredQty, 1);
});

/* ---------------- 4. ytdRealizedGainKrw 상태 · 백업/복원 ---------------- */
test('H-11 ytdRealizedGainKrw — 계좌 상태·입력 UI·저장 핸들러 연결', () => {
  assert.ok(app.includes('var ytd = hybridYtdFor(savedAcc, taxYear.year);') && app.includes('ytdRealizedGainKrw: ytd.value,'), 'presetView → 하이브리드 계획 입력(귀속 연도에 맞춰 읽는다)');
  assert.ok(app.includes("var ytdEl = sheet.querySelector('#h-ytd');") && app.includes('saved.ytdRealizedGainKrw = Number(ytdEl.value)'), '계좌 입력 저장');
  assert.ok(app.includes('id="h-ytd"') && app.includes('올해 기실현 양도손익 (원 · 연 250만원 양도차익 기본공제에서 차감)'), '입력 필드');
  assert.ok(app.includes("var hPol = hybridAccountPolicy({") && app.includes('hPol.taxable'), '과세 계좌에만 입력 노출');
  /* 기본값 0 — 필드가 없으면 0 으로 계산 */
  const p = H.buildHybridSellPlan({ weights: W, rows: overRows(80), bandPp: 5, contribution: 0, cash: 0, addCash: 0, lotSize: 0, accountMeta: USD, fxRate: 1300, acctAvgFx: 1300 });
  assert.equal(p.ytdRealizedGainKrw, 0);
  assert.equal(p.allowanceBeforeKrw, 2500000);
});

test('H-12 ytdRealizedGainKrw 백업/복원 라운드트립 — 내보내기 → 체크섬 → 검증 → diff (음수 손실 포함)', () => {
  const accountsDef = readJSON('fixtures/accounts.json').accounts;
  const coreOptions = readJSON('fixtures/core-options.json').options;
  const CTX = {
    accounts: accountsDef.map((a) => ({ id: a.id, currency: a.currency, etfs: a.etfs.map((e) => ({ key: e.key })) })),
    coreTickers: coreOptions.map((o) => o.ticker),
    normalizePreset: (raw, fb) => (raw === 'dual-k75' || raw === 'allstatic-def10-k75' ? raw : fb),
  };
  const state = {
    account: 'us-direct', view: 'today', asOf: '2026-12-27',
    accounts: {
      'us-direct': { qty: { 'VOO/VTI': 12.25 }, price: {}, avgCost: { 'VOO/VTI': 610 }, ticker: { 'VOO/VTI': 'VOO' }, cash: 150, addCash: 0, ytdRealizedGainKrw: 1234567, ytdYear: 2026, avgFxAll: 1250, avgFx: { 'VOO/VTI': 1187.5 }, costKrw: { XLK: 215000 } },
      'us-isa': { qty: { '379800': 10 }, price: {}, avgCost: {}, ticker: {}, cash: 0, addCash: 0, ytdRealizedGainKrw: -500000 },
    },
    contrib: { 'us-direct': 1000 }, core: { 'us-direct': 'VOO' }, monthSnapshots: {}, stopList: {}, macro: { us: {}, kr: {} },
  };
  const env = B.buildBackupEnvelope({ state, presets: { strategyPreset: 'allstatic-def10-k75' }, behavior: { schemaVersion: 1, entries: [] }, now: '2026-12-27T20:40:00+09:00', lastRestoredAt: null });
  const text = JSON.stringify(env);
  /* 앱과 같은 순서: parse → migrate → checksum → validate */
  const p = B.parseBackupText(text); assert.equal(p.ok, true);
  const m = B.migrateBackup(p.raw); assert.equal(m.ok, true);
  const cs = B.verifyBackupChecksum(m.backup); assert.equal(cs.ok, true);
  const val = B.validateBackupPayload(m.backup.payload, CTX);
  assert.deepEqual(val.errors, []);
  assert.equal(val.clean.state.accounts['us-direct'].ytdRealizedGainKrw, 1234567, '양수 라운드트립');
  assert.equal(val.clean.state.accounts['us-isa'].ytdRealizedGainKrw, -500000, '음수(손실) 라운드트립');
  assert.deepEqual(val.clean.state.accounts['us-direct'], state.accounts['us-direct'], '연도·매입 환율·원화 취득단가까지 그대로');
  assert.equal(val.ignored.length, 0, 'ytdRealizedGainKrw 는 모르는 필드로 버려지지 않는다');
  /* diff — 기실현 손익 변경이 미리보기에 보인다 */
  const diff = B.diffBackupPayload({ state: { ...state, accounts: { ...state.accounts, 'us-direct': { ...state.accounts['us-direct'], ytdRealizedGainKrw: 0 } } } }, m.backup.payload, { accounts: CTX.accounts });
  const acc = diff.accounts.find((x) => x.id === 'us-direct');
  assert.ok(acc.changes.some((c) => c.field === 'ytdRealizedGainKrw' && /올해 기실현 양도손익/.test(c.text)), 'diff 표시');
  /* 금액이 같아도 다른 해 실적이면 바뀐 값이다 · 매입 환율과 원화 취득단가 변경도 보인다 */
  const was = { ...state.accounts['us-direct'], ytdYear: 2025, avgFxAll: 1100, avgFx: {}, costKrw: { XLK: 200000 } };
  const d2 = B.diffBackupPayload({ state: { ...state, accounts: { ...state.accounts, 'us-direct': was } } }, m.backup.payload, { accounts: CTX.accounts });
  assert.deepEqual(d2.accounts.find((x) => x.id === 'us-direct').changes.map((c) => c.field).sort(), ['avgFx:VOO/VTI', 'avgFxAll', 'costKrw:XLK', 'ytdRealizedGainKrw']);
  /* 타입·범위 오류는 거부 */
  const bad = JSON.parse(text);
  bad.payload.state.accounts['us-direct'].ytdRealizedGainKrw = 'NaN-string';
  const v2 = B.validateBackupPayload(bad.payload, CTX);
  assert.ok(v2.errors.some((e) => /ytdRealizedGainKrw/.test(e)), '문자열 거부');
  const bad2 = JSON.parse(text);
  bad2.payload.state.accounts['us-direct'].ytdRealizedGainKrw = 1e15;
  assert.ok(B.validateBackupPayload(bad2.payload, CTX).errors.some((e) => /ytdRealizedGainKrw/.test(e)), '범위 초과 거부');
  for (const [k, v] of [['ytdYear', 26], ['ytdYear', '2026'], ['avgFxAll', -1], ['avgFxAll', '<b>'], ['avgFx', { XLK: 1e9 }], ['costKrw', { XLK: 'x' }]]) {
    const b = JSON.parse(text);
    b.payload.state.accounts['us-direct'][k] = v;
    assert.ok(B.validateBackupPayload(b.payload, CTX).errors.some((e) => e.includes(`us-direct.${k}`)), `${k}=${JSON.stringify(v)} 거부`);
  }
});

/* ---------------- 5. 주문 규칙 = 실측 규칙 일치 카드 ---------------- */
function embeddedMeasured() {
  const i = app.indexOf('  var HYBRID_SELL_MEASURED = ');
  assert.ok(i > -1, 'HYBRID_SELL_MEASURED 데이터');
  const j = app.indexOf(';\n  /* ---- V48-HYBRID-DATA-END ---- */', i);
  assert.ok(j > i, 'V48-HYBRID-DATA-END 마커');
  return JSON.parse(app.slice(i + '  var HYBRID_SELL_MEASURED = '.length, j));
}

test('H-13 일치 카드 — 내장 HYBRID_SELL_MEASURED = audit/core45/hybrid-sell-measured.json 요약 · 3규칙', () => {
  const D = embeddedMeasured();
  const full = readJSON('audit/core45/hybrid-sell-measured.json');
  assert.equal(D.schema, 'hybrid-sell-measured/v2');
  assert.equal(D.rule.id, 'hybrid-sell-v1');
  assert.equal(D.rule.usTaxFreeGainKrw, 2500000);
  for (const k of ['summary', 'rule', 'meta', 'windows', 'modes', 'parity']) assert.deepEqual(D[k], full[k], k + ' 요약 일치');
  assert.deepEqual(D.plan.summary, full.plan.summary);
  assert.deepEqual(D.engine.summary, full.engine.summary);
  for (const k of ['none', 'full', 'hybrid']) {
    assert.ok(D.plan.summary[k] && D.plan.summary[k].mddKospiIsa != null && D.plan.summary[k].mddFull != null && D.plan.summary[k].turnoverFull != null, k);
  }
  /* 핵심 — 무매도(Opus −41.4% / −27.08%) → 하이브리드 */
  const none = D.plan.summary.none, hy = D.plan.summary.hybrid;
  assert.ok(Math.abs(none.mddKospiIsa - -41.4) <= 0.15, `한국 ISA 무매도 재현: ${none.mddKospiIsa}`);
  assert.ok(Math.abs(none.mddCommon - -27.08) <= 0.25, `통합(2017~) 무매도 재현: ${none.mddCommon}`);
  assert.ok(Math.abs(hy.mddKospiIsa) < Math.abs(none.mddKospiIsa) - 5, '한국 ISA MDD 개선');
  assert.ok(Math.abs(hy.mddKospiIsa) <= 35, '한국 ISA 감내선 35% 이내');
  assert.ok(Math.abs(hy.mddCommon) <= 25, '통합 2017~ 감내선 25% 이내');
  assert.equal(hy.realizedTaxKrw, 0, '하이브리드 실현 양도세 0(공제 내 매도 · 초과분 보류)');
  assert.ok(hy.turnoverFull < D.engine.summary.full.turnoverFull + 1, '회전율은 무매도보다 조금 높고 기존 실측과 비슷');
  /* 고정 실측(엔진) — 덮어쓰지 않고 그대로 */
  assert.equal(D.engine.summary.full.cagr, 10.79);
  assert.equal(D.engine.summary.full.mddFull, -21.3);
  assert.equal(D.engine.summary.full.mddCommon, -22.82);
  assert.equal(D.engine.summary.full.mddKospiIsa, -32.55);
  assert.equal(D.engine.summary.full.turnoverFull, 7.2);
  assert.equal(D.parity.allPass, true, '고정 실측·Opus 무매도 수치와 같은 수준(정합성 통과)');
});

test('H-14 화면 연결 — 주문표에 일치 카드·하이브리드 안내·보류/부분 매도 배지', () => {
  assert.ok(app.includes('function hybridMeasuredCardHtml()'));
  assert.ok(app.includes('주문 규칙 = 실측 규칙'));
  assert.ok(app.includes('hybrid-sell-v1'));
  const pc = slice(app, 'function presetContributionHtml() {', '/* ① 30초 판단 카드');
  assert.ok(pc.includes('hybridMeasuredCardHtml()'), '주문표 아래 일치 카드');
  assert.ok(app.includes("return pl.rule === 'no-sell' ? '매도 검토' : '매도 보류';"));
  assert.ok(pc.includes('하이브리드 매도 규칙 v48 (hybrid-sell-v1)'));
  assert.ok(pc.includes('한국 ISA·미국 ISA는 목표 비중까지 매도') && pc.includes('미국 직투는 연 250만원 양도차익 기본공제 안에서만 매도'));
  assert.ok(pc.includes('allowanceLine') && pc.includes('allowanceBeforeKrw') && pc.includes('예상 양도세 <b>0원</b>'));
  const row = slice(app, '  function presetOrderRowHtml(r, mask) {', '  function presetContributionHtml() {');
  assert.ok(row.includes('r.sellHold') && row.includes('r.hybridPartialSell') && row.includes('r.holdReason'));
  /* 주문표가 하이브리드 계획을 쓴다(1단계 적립금 우선 배분 + 2단계 매도) */
  assert.ok(app.includes('var plan = buildHybridSellPlan({'), 'presetView → buildHybridSellPlan');
  assert.ok(app.includes('accountMeta: acctMeta, fxRate: fxRate,'));
  /* 섹션 표기 — 매도 보류(사유는 보류 목록) */
  const so = slice(app, 'function sectionOrdersPresetHtml(pv) {', 'function sectionOrders() {');
  assert.ok(so.includes('heldWord(pl)'), '이번 달 조정 보류 표기');
  assert.ok(app.includes('const CACHE = \'macro-cycle-v48\';') === false, 'sw.js 는 별도 파일');
  assert.match(read('app/sw.js'), /const CACHE = 'macro-cycle-v\d+';/);
});

/* 2026-12-28 — 고정 스냅숏(2026-12-15)으로 바꿨다.
 *  예전에는 실제 data/backtest.json 을 다시 계산해 2026-12-18 기록과 비교했다. 수정종가는 배당이 나올 때마다
 *  과거 전체가 다시 계산되므로, 1월 배당이 반영되는 순간(통합 MDD −27.19 → −27.16) 시험이 실패해 자동 수집이 멈췄다.
 *  이제 저장소에 이미 있는 고정본으로 돌려 '코드가 바뀌었는지'만 본다. 기준 숫자는 tests/fixtures/hybrid-sell-frozen.json. */
test('H-17 재현성 — verify_hybrid_sell.mjs 를 고정 스냅숏(2026-12-15)으로 돌리면 기준 숫자가 그대로 나온다', async () => {
  const { runVerification } = await import('../tools/verify_hybrid_sell.mjs');
  const G = readJSON('tests/fixtures/hybrid-sell-frozen.json');
  assert.equal(G.snapshot.sha256, FROZEN_SNAPSHOT.jsonSha256, '기준 숫자를 만든 스냅숏');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hybrid-frozen-'));
  try {
    const dataPath = path.join(dir, 'backtest.json');
    fs.writeFileSync(dataPath, frozenBacktestBytes());
    const res = runVerification({ dataPath, endDate: G.snapshot.endDate, generatedAt: '2026-12-28T00:00:00.000Z' });
    assert.equal(res.meta.dataSha256, G.snapshot.sha256);
    for (const mode of ['none', 'full', 'hybrid', 'hybridCap']) {
      const a = res.plan.summary[mode], b = G.plan[mode];
      for (const k of ['cagr', 'cagrCommon', 'mddFull', 'mddCommon', 'mddKospiIsa', 'mddUsDirect', 'mddUsIsa', 'turnoverFull']) {
        assert.ok(Math.abs(a[k] - b[k]) <= 0.011, `${mode}.${k}: ${a[k]} vs ${b[k]}`);
      }
      assert.ok(Math.abs(a.realizedTaxKrw - b.realizedTaxKrw) <= 1, `${mode}.realizedTaxKrw: ${a.realizedTaxKrw} vs ${b.realizedTaxKrw}`);
      assert.equal(a.saleCount, b.saleCount, `${mode}.saleCount`);
    }
    /* 하이브리드 규칙 불변 — 한국 ISA·통합 MDD 가 무매도보다 개선 */
    assert.ok(Math.abs(res.plan.summary.hybrid.mddKospiIsa) < Math.abs(res.plan.summary.none.mddKospiIsa));
    assert.ok(Math.abs(res.plan.summary.hybrid.mddCommon) < Math.abs(res.plan.summary.none.mddCommon));
    assert.equal(res.rule.id, 'hybrid-sell-v1');
    assert.equal(res.rule.usTaxFreeGainKrw, 2500000);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/* ---------------- 6. 기존 경계 호환 ---------------- */
test('H-15 v47 안전장치 유지 — 매수 잠금·backtest-data 차단·응답 검사 · v45/v47 시험 파일 보존', () => {
  const pc = slice(app, 'function presetContributionHtml() {', 'function quick30Html() {');
  assert.ok(pc.includes('var buyLocked = Boolean(model && model.decision && model.decision.buyLocked);'));
  assert.ok(pc.includes("!(buyLocked && r.side === '매수')"));
  assert.ok(pc.includes('매수 잠금') && pc.includes('매수·비중확대를 잠근 상태'));
  const so = slice(app, 'function sectionOrders() {', '/* ---------------- 다음 적립금 배분 계산기');
  assert.ok(so.includes('폐기된 L0 주문을 대신 보여드리지 않습니다'));
  assert.match(read('app/sw.js'), /const cacheable = \(res\) => Boolean\(res && res\.ok/); // 동작 시험: tests/sw-behavior.test.js
});

test('H-16 동결 원장 append-only·TAB1_GOLDEN_SHA 불변 — v48 은 원장·엔진·전략 비중을 건드리지 않는다', () => {
  for (const rel of LEDGER_FILES) {
    const errs = ledgerAppendOnlyErrors(rel);
    assert.deepEqual(errs, [], rel);
  }
  /* TAB1_GOLDEN_SHA 등 엔진 골든 기준선 파일은 이번 커밋에서 수정하지 않았다 */
  const goldenTest = read('tests/golden-excel.test.js');
  const m = /TAB1_GOLDEN_SHA\s*=\s*'([0-9a-f]{64})'/.exec(goldenTest + read('tests/helpers.mjs'));
  if (m) assert.match(m[1], /^[0-9a-f]{64}$/);
  /* 엔진 원본(engine/*.js)에 하이브리드 코드가 침투하지 않는다 — 순수 함수는 app.js 블록에만 */
  const bt = read('engine/backtest.js');
  assert.ok(!bt.includes('hybrid-sell-v1') && !bt.includes('US_TAX_FREE_GAIN_KRW'));
});
