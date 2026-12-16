/**
 * 37) 한국 ISA P1 — 2006~2017 프록시 확장 검증 결과 잠금.
 *
 * 사전 등록 `docs/r37-kr-p1-preregistration.md`(커밋 a0a03d9) + 부록 A(b3e7c20)를 실행한 결과물
 * `data/r37-kr-p1.json` 이 아래 성질을 잃지 않게 고정한다.
 *
 *  ① 합성/실제 경계(2017-10-17)가 정확하고 실제 구간은 `data/backtest.json` 원본과 완전히 같다.
 *  ② 프록시 접합에 인위적 점프가 없다 — 모든 자산·모든 프록시 안의 일별 변동이 ±25% 이내.
 *  ③ 결측 없음 · 목표비중 합계 100 · 31R 패리티 통과.
 *  ④ α 는 사전 등록 규칙(학습 구간 MDD 일치)으로만 선택됐다.
 *  ⑤ 게이트 G1~G8 과 판정 등급이 사전 등록 문턱 그대로 기록돼 있다.
 *  ⑥ 36R 전진 섀도우와 섞이지 않았다(섀도우 원장에 kospi-isa 항목 없음).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const R37 = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'r37-kr-p1.json'), 'utf8'));
const BT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'backtest.json'), 'utf8'));

test('37R ① 합성/실제 경계가 2017-10-17 이고 실제 구간은 원본과 동일하다', () => {
  assert.equal(R37.diagnostics.axis.boundary, '2017-10-17');
  assert.equal(R37.diagnostics.axis.boundaryPrev, '2017-10-16');
  assert.equal(R37.diagnostics.axis.start, '2006-01-02');
  assert.equal(R37.parity.realSegmentIdentical, true);
  assert.equal(BT.accounts['kospi-isa'].start, '2017-10-17');
});

test('37R ② 프록시 접합에 인위적 점프가 없다(모든 안·모든 자산 일별 ±25% 이내)', () => {
  const bad = [];
  for (const [key, v] of Object.entries(R37.diagnostics.pxStats)) {
    if (v.maxDailyPct != null && v.maxDailyPct > 25) bad.push(`${key} +${v.maxDailyPct}% (${v.maxDate})`);
    if (v.minDailyPct != null && v.minDailyPct < -25) bad.push(`${key} ${v.minDailyPct}% (${v.minDate})`);
  }
  assert.deepEqual(bad, []);
});

test('37R ③ 결측 0 · 목표비중 100 · 31R 패리티 통과', () => {
  for (const [k, n] of Object.entries(R37.diagnostics.nulls)) assert.equal(n, 0, `${k} 결측`);
  for (const [s, v] of Object.entries(R37.diagnostics.targetSums)) assert.equal(v, 100, `${s} 합계`);
  assert.equal(R37.parity.targetSums100, true);
  assert.equal(R37.parity.r31.pass, true);
  assert.ok(Math.abs(R37.parity.r31.got.cagr - 9.97) <= 0.1);
  assert.ok(Math.abs(R37.parity.r31.got.mdd - -41.9) <= 0.2);
});

test('37R ④ α 는 학습 구간(2006-01~2015-12) MDD 일치 규칙으로만 선택됐다', () => {
  assert.equal(R37.alpha.learn.start, '2006-01-02');
  assert.equal(R37.alpha.learn.end, '2015-12-31');
  const l0Mdd = R37.alpha.learn.l0.mdd;
  const curve = R37.alpha.curve;
  assert.ok(curve.length >= 50, 'α 격자가 기록돼 있어야 한다');
  const best = curve.reduce((acc, row) => {
    const gap = Math.abs(Math.abs(row.mdd) - Math.abs(l0Mdd));
    if (gap < acc.gap - 1e-9 || (Math.abs(gap - acc.gap) <= 1e-9 && row.alpha > acc.alpha)) return { gap, alpha: row.alpha };
    return acc;
  }, { gap: Infinity, alpha: -1 });
  assert.equal(R37.alpha.picked.alpha, best.alpha);
  assert.equal(R37.conditions.alphaPicked, best.alpha);
});

test('37R ⑤ 게이트 문턱·판정 등급이 사전 등록 그대로다', () => {
  assert.match(R37.gates.g1.threshold, /35\.0%/);
  const verdicts = ['정적 코어 우위(한국)', '정적 코어 부분 우위', '현행 L0 유지', '판정보류(프록시·구간 민감)'];
  assert.ok(verdicts.includes(R37.gates.verdict), R37.gates.verdict);
  for (const s of ['S0', 'SR']) {
    const g = R37.gates.perStrategy[s];
    for (const k of ['G2', 'G3', 'G4', 'G5', 'G6']) assert.equal(typeof g[k], 'boolean', `${s}.${k}`);
    for (const k of ['A2', 'A3']) assert.equal(typeof g.G7[k], 'boolean');
    for (const k of ['S', 'R']) assert.equal(typeof g.G8[k], 'boolean');
  }
  /* G1 은 L0 전 구간 |MDD| ≤ 35% — 이번 결과는 실패로 기록됐다(결과를 보고 문턱을 바꾸지 않는다). */
  assert.equal(R37.gates.g1.pass, R37.gates.g1.value >= -35.0);
});

test('37R ⑥ 36R 전진 섀도우와 섞이지 않았다', () => {
  const shadow = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'r36-shadow-log.json'), 'utf8'));
  const text = JSON.stringify(shadow);
  assert.ok(!text.includes('kospi-isa'), '36R 섀도우 원장에 kospi-isa 가 들어가면 안 된다');
  assert.ok(!text.includes('r37'), '36R 섀도우 원장에 37R 산출물이 섞이면 안 된다');
});
