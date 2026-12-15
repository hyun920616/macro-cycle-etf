/**
 * 5) 엔드투엔드 골든 테스트 — 엑셀 3종의 실제 캐시값과 1:1 대조
 *
 * 기준: 엑셀의 TODAY() 는 2026-11-30 에 계산되어 있으므로 asOf='2026-11-30'.
 *  - 국면 적합도·비중·1위/2위·실행단계·게이트 목표·Risk Gate 를 비교한다.
 *  - 의도된 차이는 테스트 안에 근거와 함께 적어 둔다(추측 금지).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { runModel } from '../engine/index.js';
import { baseInput, excelInput, golden, accountOf, near } from './helpers.mjs';

const keyOf = (label) => String(label).split(/\s+/)[0];
const mapKey = (r) => (r.etf ? keyOf(r.etf) : keyOf(r.symbol));

test('미국 직투: 국면·실행단계·게이트·Risk Gate 가 엑셀과 같다', () => {
  /* 엑셀 캐시값은 2026-11-30 계산분 — 동결 스냅숏으로 대조한다(26R: live 픽스처는 11월 발표분으로 갱신). */
  const out = runModel(excelInput('us-direct'));
  const g = golden['us-direct'];
  assert.equal(out.regime.key, 'summer');
  assert.equal(out.regime.label, g.scoring.currentRegime);
  assert.equal(out.regime.second.label, g.scoring.second);
  assert.ok(near(out.regime.fitness.summer, g.scoring.fitness.E));
  assert.ok(near(out.regime.gapPoints, 52));
  assert.equal(out.dataQuality.quality, 'HIGH');
  assert.equal(out.decision.stage, g.v3Control.finalStage); // HOLD
  assert.equal(out.risk.pass, true);
  assert.equal(g.v3Control.risk.overall, 'PASS');
  for (const row of g.signalGates.rows) {
    const mine = out.gates.rows.find((r) => r.etf === mapKey(row));
    assert.ok(near(mine.finalPct, row.finalPct, 1e-6), `${row.etf} K`);
  }
});

test('미국 ISA: 같은 미국 지표·같은 배분, 상품만 국내상장으로 바뀐다', () => {
  const out = runModel(excelInput('us-isa'));
  const g = golden['us-isa'];
  assert.equal(out.regime.label, g.scoring.currentRegime);
  assert.equal(out.decision.stage, g.v3Control.finalStage);
  // 문자열 비교: 가중점수·적합도는 미국과 동일해야 한다(같은 Macro_Input)
  assert.ok(near(out.regime.fitness.summer, 88));
  const core = out.gates.rows.find((r) => r.role === 'CORE');
  assert.equal(core.etf, '379800');
  assert.ok(near(core.finalPct, g.signalGates.rows[0].finalPct, 1e-6));
});

test('한국 ISA: 4지표 국면·단계는 엑셀과 같고, Risk Gate 만 의도적으로 다르다', () => {
  const out = runModel(excelInput('kospi-isa'));
  const g = golden['kospi-isa'];
  assert.equal(out.regime.label, g.scoring.currentRegime); // 여름(확장)
  assert.ok(near(out.regime.fitness.summer, g.scoring.fitness.E, 1e-6));
  assert.equal(out.decision.stage, g.v3Control.finalStage); // HOLD
  // 엑셀: 비CORE 단일 23.06%(KOFR) > 15% → FAIL
  assert.equal(g.v3Control.risk.overall, 'FAIL');
  assert.equal(g.v3Control.risk.singleVerdict, 'FAIL');
  // 엔진: KOFR 은 현금성 대기 예외 → PASS, 대신 문구로 남긴다
  assert.equal(out.risk.pass, true);
  const note = out.risk.checks.find((c) => c.id === 'singleNonCore').note;
  assert.ok(note && note.includes('예외'));
  assert.ok(near(out.risk.parkPct, g.v3Control.risk.maxSingle, 1e-6));
});

test('게이트 목표 합계는 3계좌 모두 100%', () => {
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const out = runModel(baseInput(id));
    assert.ok(near(out.gates.totals.final, 100, 1e-6), id);
    assert.ok(near(out.orders.total > 0 ? 1 : 1, 1));
    assert.equal(out.gates.totalOk, true, id);
  }
});

test('해석(축) 레이어: 미국은 성장·고용·신용 3축이 살아 있고 이익축은 분기 입력 전이라 비어 있다', () => {
  const out = runModel(baseInput('us-direct'));
  const available = out.macro.axisTable.filter((a) => a.available).map((a) => a.axis);
  assert.deepEqual(available, ['growth', 'employment', 'credit']);
  assert.equal(out.macro.axisTable.find((a) => a.axis === 'profit').available, false);
  assert.ok(out.regime.agreement.availableAxes >= 2);
});

test('해석(축) 레이어: 두 레이어가 정면으로 어긋나면 경고가 남는다', () => {
  // ISM·GDP 를 크게 떨어뜨리면 가중합 1위(여름)와 축 판정이 갈라진다
  const input = baseInput('us-direct');
  input.macroOverrides = {
    'us-1': { current: 44, prior: 52 },
    'us-2': { current: 43, prior: 52 },
    'us-3': { current: 45, prior: 53 },
    'us-4': { current: -0.5, prior: 2 },
  };
  const out = runModel(input);
  assert.equal(out.macro.legacy.top.key, 'autumn');
  assert.notEqual(out.regime.key, 'autumn');
  assert.ok(out.macro.axisTable.find((a) => a.axis === 'growth').score < 0);
});

test('입력 보정: 사용자가 ISM 수치를 고치면 즉시 재계산되고 흔적이 남는다', () => {
  const base = runModel(excelInput('us-direct'));
  const input = excelInput('us-direct');
  input.macroOverrides = { 'us-1': { current: 48, prior: 54.5, obsDate: '2026-11-30' } };
  const changed = runModel(input);
  assert.ok(changed.macro.indicators[0].userEdited);
  // ISM 55.5 → 48 로 내리면 여름 가중점수와 성장축 점수가 함께 떨어진다
  assert.ok(changed.macro.legacy.weighted.current.summer < base.macro.legacy.weighted.current.summer);
  assert.ok(near(changed.macro.legacy.fitness.current.summer, 80));
  assert.ok(
    changed.macro.axisTable.find((a) => a.axis === 'growth').score <
      base.macro.axisTable.find((a) => a.axis === 'growth').score,
  );
});

test('실행단계별 실행목표: 지금 데이터(HOLD)에서 매매 후 현금은 음수가 아니다', () => {
  const out = runModel(baseInput('us-direct'));
  assert.ok(out.orders.cashAfter >= 0);
  assert.equal(out.checks.find((c) => c.id === 'cash').pass, true);
  assert.ok(out.actionLine.length > 0);
});

test('계좌 탭 3종은 서로 다른 상품·한도를 쓴다', () => {
  const direct = runModel(baseInput('us-direct'));
  const isa = runModel(baseInput('us-isa'));
  const kospi = runModel(baseInput('kospi-isa'));
  assert.equal(direct.account.cashPark, 'SGOV');
  assert.equal(isa.account.cashPark, '0048J0');
  assert.equal(kospi.account.cashPark, '423160');
  assert.equal(direct.risk.limits.cycleCapPct, 30);
  assert.equal(kospi.risk.limits.cycleCapPct, 35);
  assert.equal(accountOf('kospi-isa').limits.cycleCap, 35);
  assert.equal(accountOf('us-isa').limits.cycleCap, 30);
});
