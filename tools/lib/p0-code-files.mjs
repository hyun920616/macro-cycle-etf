/**
 * tools/lib/p0-code-files.mjs — P0 증빙이 묶는 코드 목록(한 곳에서만 고친다)
 *
 * 규칙: tools/record_shadow_month.mjs 에서 import 로 닿는 저장소 파일은 **모두** 여기에 있어야 한다.
 *  예전 목록은 단위가치를 실제로 계산하는 engine/portfolio.js · engine/filters.js · engine/backtest.js 가 빠져 있어서
 *  증빙을 만든 뒤 계산식이 바뀌어도 게이트가 열렸다. tests/ledger-append-only.test.js 가 누락을 잡는다.
 */
export const CODE_FILES = [
  /* 필수 시험과 그 시험이 쓰는 고정본 */
  'tests/roadmap90-step0.test.js',
  'tests/ledger-append-only.test.js',
  'tests/ledger-append-only.mjs',
  'tests/frozen-base.mjs',
  'tests/shadow-repo.mjs',
  'tests/market-calendar-fixture.mjs',
  'tests/fixtures/ledger-baseline.json',
  /* 기록기 — import 로 닿는 전부 */
  'tools/record_shadow_month.mjs',
  'tools/r36_shadow_log.mjs',
  'tools/r39_kr_c1_shadow_log.mjs',
  'tools/lib/ledger-gate.mjs',
  'tools/lib/ledger-input-freeze.mjs',
  'tools/lib/live-update-guard.mjs',
  'tools/lib/market-calendar.mjs',
  'tools/lib/month-end.mjs',
  'tools/lib/p0-code-files.mjs',
  'tools/lib/season-table.mjs',
  'tools/lib/shadow-simulate.mjs',
  'engine/backtest.js',
  'engine/filters.js',
  'engine/model.js',
  'engine/portfolio.js',
  /* 기록에 들어가는 입력을 만드는 쪽 */
  'tools/build_backtest.mjs',
  'tools/build_cycle.mjs',
  'engine/cycle.js',
  'fixtures/accounts.json',
  'data/market-calendars.json',
  'data/r39-kr-c1-shadow-baseline.json',
];

/** 기본으로 돌리는 필수 시험 파일. */
export const DEFAULT_TEST_FILES = ['tests/roadmap90-step0.test.js', 'tests/ledger-append-only.test.js'];
