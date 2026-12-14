/**
 * 테스트 공용 도우미 — 픽스처 로딩과 '엑셀과 같은 현재비중' 계좌 만들기.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

export const accounts = read('fixtures/accounts.json');
export const macroUS = read('fixtures/macro-us.json');
export const macroKR = read('fixtures/macro-kr.json');
export const momentum = read('fixtures/momentum.json');
export const fundamental = read('fixtures/fundamental.json');
export const golden = read('fixtures/golden-excel.json');
export const coreOptions = read('fixtures/core-options.json');

export const AS_OF = '2026-11-30';

export const accountOf = (id) => accounts.accounts.find((a) => a.id === id);

/**
 * 비중(%)을 그대로 재현하는 보유 상태를 만든다. (엑셀 C열의 현재비중과 1:1 대조용)
 *  - 비중 0 종목은 수량 0
 *  - 정수주 제약은 주문계획 테스트에서 따로 다룬다.
 */
export function holdingsFromWeights(accountId, weightsPct, totalValue = 1_000_000, cash = 0) {
  const account = accountOf(accountId);
  const priceRows = momentum[accountId] || [];
  const holdings = { cash, addCash: 0 };
  for (const etf of account.etfs) {
    const row = priceRows.find((r) => String(r.symbol).split(/\s+/)[0] === etf.key);
    const price = row?.price || 1;
    const w = weightsPct[etf.key] ?? 0;
    holdings[etf.key] = { qty: (totalValue * w) / 100 / price, price, avgCost: price };
  }
  return holdings;
}

/** 엑셀 Signal_Gates C열(현재비중)을 그대로 가져온다. */
export function excelCurrentWeights(accountId) {
  const rows = golden[accountId].signalGates.rows;
  return Object.fromEntries(rows.map((r) => [r.etf, r.currentPct ?? 0]));
}

export function baseInput(accountId, extra = {}) {
  return {
    accounts,
    accountId,
    asOf: AS_OF,
    macroUS,
    macroKR,
    momentum,
    fundamental,
    holdings: holdingsFromWeights(accountId, excelCurrentWeights(accountId)),
    priorState: {
      asOf: golden[accountId].stateLog.asOf,
      stage: golden[accountId].stateLog.stage,
      regime: golden[accountId].stateLog.regime,
      second: golden[accountId].stateLog.second,
    },
    ...extra,
  };
}

export const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

/** 부동소수 오차를 감안한 비중 비교(소수 4자리). */
export const pctNear = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;
