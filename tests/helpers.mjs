/**
 * 테스트 공용 도우미 — 픽스처 로딩과 '엑셀과 같은 현재비중' 계좌 만들기.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

export const accounts = read('fixtures/accounts.json');
export const golden = read('fixtures/golden-excel.json');
export const coreOptions = read('fixtures/core-options.json');

/* 엑셀 워크북을 받은 시점(2026-11-27 / 2026-11-30)의 10지표 동결 사본.
 *  - fixtures/macro-*.json 은 매달 공식 발표분으로 갱신된다(26R부터).
 *  - 엑셀 Scoring_Model 캐시값과 1:1 대조하는 패리티 테스트는 이 동결 사본으로 돌린다 —
 *    그래야 '엔진이 엑셀을 그대로 재현하는가'를 데이터 갱신과 분리해 계속 지킬 수 있다.
 *  - 모멘텀·종목 평가(PER 등)도 같은 워크북에서 뽑은 값이라 함께 동결한다. */
export const macroUSExcel = read('tests/fixtures/excel-2026-11/macro-us.json');
export const macroKRExcel = read('tests/fixtures/excel-2026-11/macro-kr.json');
export const momentum = read('tests/fixtures/excel-2026-11/momentum.json');
export const fundamental = read('tests/fixtures/excel-2026-11/fundamental.json');

/* 2026-12-27 시점의 10지표 동결 사본 — 그날 확인한 발표값을 적어 둔 시험(26R·41R)이 쓴다.
 *  fixtures/macro-kr.json 은 자동 수집이 매일 고치고 macro-us.json 은 매달 손으로 고친다. 그 파일에 값을 맞춰 두면
 *  새 발표가 나오는 날(예: 2026-12-29 기업경기, 12-30 산업활동, 12-31 소비자물가) 시험이 실패해 자동 수집이 멈춘다.
 *  지금 파일의 형식은 tests/live-macro.test.js 가 본다. */
export const macroUS2612 = read('tests/fixtures/2026-12/macro-us.json');
export const macroKR2612 = read('tests/fixtures/2026-12/macro-kr.json');
/** 이름을 따로 고르지 않은 시험은 동결 사본을 쓴다. 살아 있는 파일을 기본으로 두면 숫자 하나가 시험과 자료 수집을 함께 멈춘다. */
export const macroUS = macroUS2612;
export const macroKR = macroKR2612;

/** 지금 쓰는 파일 — 형식·출처·점수행이 맞는지만 본다. 값을 적어 두지 않는다. */
export const live = {
  macroUS: read('fixtures/macro-us.json'),
  macroKR: read('fixtures/macro-kr.json'),
  momentum: read('fixtures/momentum.json'),
  fundamental: read('fixtures/fundamental.json'),
};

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

/** 엑셀 스냅숏(2026-11) 기준 입력 — 패리티·회귀 기준값 대조용. */
export function excelInput(accountId, extra = {}) {
  return baseInput(accountId, { macroUS: macroUSExcel, macroKR: macroKRExcel, ...extra });
}

/** 부동소수 오차를 감안한 비중 비교(소수 4자리). */
export const pctNear = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;
