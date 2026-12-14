/**
 * 8) 번들 패리티 — app/engine.bundle.js (classic script) 가 ESM 원본과 같은 결과를 내는지
 *    (index.html 을 file:// 로 열어도 동작하게 만든 번들이 원본과 어긋나지 않게 지킨다)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { runModel } from '../engine/index.js';
import { planContribution } from '../engine/portfolio.js';
import { baseInput } from './helpers.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

function loadBundle() {
  const code = fs.readFileSync(path.join(ROOT, 'app/engine.bundle.js'), 'utf8');
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return sandbox.window.MCE;
}

test('번들: window.MCE 에 엔진 API 가 노출된다', () => {
  const MCE = loadBundle();
  assert.equal(typeof MCE.runModel, 'function');
  assert.equal(MCE.model.STOP_LIST.length, 5);
  assert.ok(MCE.scoring.legacyRegimeTable);
  assert.equal(typeof MCE.backtest.runBacktest, 'function');
  assert.equal(typeof MCE.backtest.planContribution, 'undefined');
  assert.equal(typeof MCE.portfolio.planContribution, 'function');
});

test('번들: 적립금 배분 계산 결과가 ESM 원본과 같다', () => {
  const MCE = loadBundle();
  const rows = [
    { etf: 'A', price: 10, currentValue: 1000, targetPct: 50 },
    { etf: 'B', price: 20, currentValue: 0, targetPct: 50 },
  ];
  const esm = planContribution({ rows: structuredClone(rows), amount: 500, lotSize: 0 });
  const bundled = MCE.portfolio.planContribution({ rows: structuredClone(rows), amount: 500, lotSize: 0 });
  assert.equal(bundled.invested.toFixed(6), esm.invested.toFixed(6));
  assert.equal(bundled.remainingCash.toFixed(6), esm.remainingCash.toFixed(6));
  assert.deepEqual(
    bundled.buys.map((b) => [b.etf, b.qty]),
    esm.buys.map((b) => [b.etf, b.qty]),
  );
});

test('번들: 3계좌 결과가 ESM 원본과 완전히 같다', () => {
  const MCE = loadBundle();
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const input = baseInput(id);
    const esm = runModel(structuredClone(input));
    const bundled = MCE.runModel(structuredClone(input));
    assert.equal(bundled.regime.label, esm.regime.label, id);
    assert.equal(bundled.decision.stage, esm.decision.stage, id);
    assert.equal(bundled.risk.pass, esm.risk.pass, id);
    assert.equal(bundled.gates.totals.final.toFixed(6), esm.gates.totals.final.toFixed(6), id);
    assert.equal(bundled.gates.rows.length, esm.gates.rows.length);
    assert.deepEqual(
      bundled.gates.rows.map((r) => r.etf),
      esm.gates.rows.map((r) => r.etf),
    );
  }
});
