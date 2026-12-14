/**
 * 12) 12라운드 최종 합의 A~G 가 코드·워크플로·화면에 남아 있는지 소스로 고정한다.
 *     (계산·수집 동작 자체는 backtest-guard.test.js, input-range.test.js, check_step3.py 가 본다)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const wf = read('.github/workflows/update-data.yml');
const app = read('app/app.js');
const deploy = read('docs/deploy.md');

test('C) 워크플로는 git add -A 대신 생성물 경로만 스테이징한다', () => {
  assert.ok(!/git add -A/.test(wf), 'git add -A 가 남아 있다');
  for (const p of ['data/backtest.json', 'app/backtest-data.js', 'app/engine.bundle.js', 'app/fixtures.js']) {
    assert.ok(wf.includes(p), p);
  }
  assert.match(wf, /git add data\/backtest\.json app\/backtest-data\.js app\/engine\.bundle\.js app\/fixtures\.js/);
});

test('D) rebase 뒤에 테스트를 다시 돌리고 통과할 때만 push 한다', () => {
  const pull = wf.indexOf('git pull --rebase');
  const retest = wf.indexOf('node --test tests/*.test.js', pull);
  const push = wf.indexOf('git push', pull);
  assert.ok(pull > 0 && retest > pull, 'rebase 뒤 테스트 재실행이 없다');
  assert.ok(push > retest, '테스트보다 push 가 먼저다');
  assert.ok(wf.includes('push하지 않았습니다'));
});

test('E) 운영 안전장치 — 45분 타임아웃 · 롤백 한 줄 · 화면 "최신 확정 종가 확인 중"', () => {
  assert.match(wf, /timeout-minutes:\s*45/);
  assert.match(deploy, /git revert/);
  assert.ok(app.includes('최신 확정 종가 확인 중'));
  assert.ok(app.includes('function freshNotice'));
});

test('F) 기준 박스에 "매월 첫 거래일 종가 매수·납입금 단위 발행도 동일 종가 가정"', () => {
  assert.ok(app.includes('매월 첫 거래일 종가 매수'));
  assert.ok(app.includes('납입금 단위 발행도 동일 종가 가정'));
  assert.ok(app.includes('이 숫자가 계산된 기준'), '기준 박스 안에 있어야 한다');
});

test('G) 납입액 0·음수만 막고, 보유수량 0·잔여현금 0 은 막지 않는다', () => {
  const problem = app.slice(app.indexOf('function btAmountProblem'), app.indexOf('function updateBacktestResults'));
  assert.ok(problem.includes('amount <= 0'), '납입액 0·음수 차단');
  assert.ok(!/qty\s*<=\s*0/.test(app), '보유수량 0 을 막는 코드가 있다');
  assert.ok(!/remainingCash\s*<=\s*0/.test(app), '잔여현금 0 을 막는 코드가 있다');
});
