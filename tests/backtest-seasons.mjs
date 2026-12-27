/**
 * tests/backtest-seasons.mjs — 라이브 data/backtest.json 의 국면(seasons) 입력 보조.
 *
 * 2026-12-27(A3): engine/backtest.js · shadow-simulate 는 빈 국면을 '여름'으로 대신하지 않고 거부한다
 * (simulate targetsForMonth 가 국면 누락 시 에러).
 * 그런데 data/backtest.json 은 tools/build_backtest.mjs 수정(마지막 달 국면을 한 달 더 생성)이
 * 다음 자동 수집에 반영되기 전까지 마지막 달(2026-12)의 국면이 없다.
 * 그 전까지 테스트 입력에만, 예전 동작(빠진 달 = 여름 대체)과 같은 값을 **명시적으로** 채운다.
 * 다음 수집부터는 빠진 달이 없어 이 함수는 값을 바꾸지 않는다.
 */
export function seasonsForLiveTest(seasons, dates) {
  const out = { ...(seasons || {}) };
  for (const d of dates || []) {
    const mk = String(d).slice(0, 7);
    if (!(mk in out)) out[mk] = 'summer';
  }
  return out;
}
