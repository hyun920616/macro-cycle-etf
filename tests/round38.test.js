/**
 * 38) 한국 ISA — 계좌별 절대위험 기준 · TR 정비 · 2축 · 저위험 α 트랙 결과 잠금.
 *
 * 사전 등록 `docs/r38-kr-preregistration.md`(선커밋 31e6c4e)을 실행한 `data/r38-kr.json` 이
 * 아래 성질을 잃지 않게 고정한다.
 *
 *  ① 38R 데이터 버전 — 2007-01-29~2009-04-16 네이버(수정주가) 통일, 2007-02-08 인위적 점프 없음.
 *  ② TR 검증 — 네이버 일별 종가가 수정주가(TR)임을 2010-01-04 수준 비교로 확인(사전 등록 §2-1).
 *  ③ 합성/실제 경계 2017-10-17 · 실제 구간은 `data/backtest.json` 원본과 완전 일치 · 31R 패리티.
 *  ④ α 는 사전 등록 규칙(|MDD| ≤ 40% 만족 최대 α)으로만 선택됐다.
 *  ⑤ 게이트 A1~A5·R1~R4·V1~V4·W1 과 판정 등급이 사전 등록 문턱 그대로 기록돼 있다.
 *  ⑥ 37R 원본(`data/r37-kr-p1.json`)·`data/backtest.json` 이 한 바이트도 바뀌지 않았다.
 *  ⑦ 36R 전진 섀도우와 섞이지 않았다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(import.meta.dirname, '..');
const R38 = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'r38-kr.json'), 'utf8'));
const BT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'backtest.json'), 'utf8'));
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

test('38R ① 데이터 버전 — 네이버 구간·경계·인위적 점프 없음', () => {
  const v = R38.conditions.dataVersion;
  assert.equal(v.naverFrom, '2007-01-29');
  assert.equal(v.naverTo, '2009-04-16');
  assert.equal(v.seam, '2009-04-17');
  assert.equal(R38.diagnostics.axis.boundary, '2017-10-17');
  assert.equal(R38.diagnostics.axis.boundaryPrev, '2017-10-16');
  /* 37R 이 −5% 를 만들던 2007-02-08 이 정상 범위(±2%)로 돌아왔다 */
  for (const [k, row] of Object.entries(R38.diagnostics.jumpCheck)) {
    for (const [d, pct] of Object.entries(row)) {
      if (pct == null) continue;
      assert.ok(Math.abs(pct) < 2, `${k} ${d} ${pct}% — 인위적 점프`);
    }
  }
  assert.ok(Math.abs(R38.diagnostics.jumpCheck['069500']['2007-02-08']) < 1);
});

test('38R ② TR 검증 — 네이버 일별 종가는 수정주가(배당 반영)', () => {
  const tv = R38.trVerify;
  assert.match(tv.verdict, /수정주가/);
  const lc = tv.probes['069500.levelChecks'].find((x) => x.date === '2010-01-04');
  assert.ok(Math.abs(lc.diffAdjPct) < 1, `수정종가와 ${lc.diffAdjPct}% 차`);
  assert.ok(Math.abs(lc.diffRawPct) > 5, `원주가와 ${lc.diffRawPct}% 차`);
  /* 37R 부록 A 의 PR 전제 정정이 기록돼 있다 */
  assert.match(tv.correctionVsR37, /정정/);
  const ym = tv.probes['fchart.vs.yahooAdj'];
  assert.ok(ym.months >= 100);
  for (const v of Object.values(ym.annualLogDiffPct)) assert.ok(Math.abs(v) < 1, `차트-수정종가 연 차 ${v}%p`);
});

test('38R ③ 실제 구간 무변경 · 31R 패리티 · 목표비중 100', () => {
  assert.equal(R38.parity.realSegmentIdentical, true);
  assert.equal(R38.parity.targetSums100, true);
  assert.equal(R38.parity.r31.pass, true);
  assert.ok(Math.abs(R38.parity.r31.got.cagr - 9.97) <= 0.1);
  assert.ok(Math.abs(R38.parity.r31.got.mdd - -41.9) <= 0.2);
  for (const [k, n] of Object.entries(R38.diagnostics.nulls)) assert.equal(n, 0, `${k} 결측`);
});

test('38R ④ α 는 사전 등록 규칙(|MDD| ≤ 40% 만족 최대 α)으로만 선택됐다', () => {
  assert.equal(R38.alpha.learn.start, '2006-01-02');
  assert.equal(R38.alpha.learn.end, '2015-12-31');
  const limit = R38.conditions.limits.A1;
  assert.equal(limit, 40.0);
  const ok = R38.alpha.curve.filter((r) => Math.abs(r.mdd) <= limit);
  assert.ok(ok.length > 0, 'A1 을 만족하는 α 가 있어야 한다');
  const best = ok.reduce((a, b) => (b.alpha > a.alpha ? b : a), ok[0]);
  assert.equal(R38.alpha.picked.alpha, best.alpha);
  assert.equal(R38.conditions.alphaPicked, best.alpha);
  /* 바로 위 α 는 한도를 넘는다(규칙이 경계에서 멈췄다는 증거) */
  const above = R38.alpha.curve.find((r) => r.alpha > best.alpha + 1e-9);
  if (above) assert.ok(Math.abs(above.mdd) > limit);
});

test('38R ⑤ 게이트 문턱·판정 등급이 사전 등록 그대로다', () => {
  const L = R38.gates.limits;
  assert.deepEqual(L, { A1: 40, A2: 35, A3: -20, A4: 60, A5: 60 });
  /* 현행 L0: A1 실패·A4 실패·A3 성립 — 40% 로도 통과하지 않는다 */
  assert.equal(R38.gates.l0.A1, false);
  assert.equal(R38.gates.l0.A4, false);
  assert.equal(R38.gates.l0.A3, true);
  assert.equal(R38.gates.l0.values.mdd, -42.8);
  /* A1 문턱 민감도: 45% 에서는 L0 가 통과한다(숨기지 않고 병기) */
  const s45 = R38.gates.a1Sensitivity.find((x) => x.thresholdPct === 45);
  assert.equal(s45.L0, true);
  const s40 = R38.gates.a1Sensitivity.find((x) => x.thresholdPct === 40);
  assert.equal(s40.L0, false);
  const verdicts = ['승격 후보(위험 한도 충족)', '위험 한도 충족 · 위험조정 열위', '위험 한도 미충족', '검증 신뢰성 미확보'];
  for (const name of ['C1', 'C2']) {
    const g = R38.gates.perStrategy[name];
    assert.ok(verdicts.includes(g.verdict), `${name}: ${g.verdict}`);
    for (const k of ['A1', 'A2', 'A3', 'A4', 'A5']) assert.equal(typeof g.abs[k], 'boolean', `${name}.abs.${k}`);
    for (const k of ['R1', 'R2', 'R3', 'R4']) assert.equal(typeof g.rel[k], 'boolean', `${name}.rel.${k}`);
    for (const k of ['v1', 'v2', 'v3', 'v4', 'w1', 'centerPass', 'verificationPass']) assert.ok(g[k] !== undefined, `${name}.${k}`);
    /* 판정은 통과 여부와 모순되지 않는다 */
    if (g.verdict === '승격 후보(위험 한도 충족)') {
      assert.equal(g.abs.A1 && g.abs.A3 && g.abs.A4, true);
      assert.equal(g.w1.pass, true);
      assert.equal(g.verificationPass, true);
    }
    if (g.verdict === '검증 신뢰성 미확보') assert.equal(g.verificationPass, false);
  }
  /* 이 라운드의 결론 그대로 */
  assert.equal(R38.gates.perStrategy.C1.verdict, '승격 후보(위험 한도 충족)');
  assert.equal(R38.gates.perStrategy.C2.verdict, '검증 신뢰성 미확보');
  assert.equal(R38.gates.perStrategy.C1.abs.A1, true);
  assert.equal(R38.gates.perStrategy.C2.abs.A4, false);
});

test('38R ⑥ 37R 원본·앱 데이터가 한 바이트도 바뀌지 않았다', () => {
  const src = R38.conditions.dataSource;
  assert.equal(sha256(path.join(ROOT, 'data', 'backtest.json')), src.sha256);
  assert.equal(sha256(path.join(ROOT, 'data', 'r37-kr-p1.json')), src.r37JsonSha256);
  assert.equal(src.preregistrationCommit ?? R38.preregistration.commit, '31e6c4e');
});

test('38R ⑦ 36R 전진 섀도우와 섞이지 않았다', () => {
  const shadow = fs.readFileSync(path.join(ROOT, 'data', 'r36-shadow-log.json'), 'utf8');
  assert.ok(!shadow.includes('kospi-isa'));
  assert.ok(!shadow.includes('r38'));
});

test('38R ⑧ B항 — 경계월 2017-10 중복 계상 없음 · 원천 잡음 보존', () => {
  const b4 = R38.bItems.b4;
  assert.equal(b4.S.count, 142);
  assert.equal(b4.R.count, 111);
  assert.equal(b4.T.count, 252);
  assert.deepEqual(b4.intersection, ['2017-10']);
  assert.equal(b4.pass, true);
  assert.ok(R38.bItems.b7.count > 0, '원천 잡음 목록이 비어 있으면 안 된다(제거 금지)');
  /* 배당 가산 민감도는 서열을 바꾸지 않는다 */
  const ab = R38.bItems.b2.sensitivityAddBack2006;
  for (const s of ['L0', 'S0', 'SR', 'AXIS']) assert.ok(Math.abs(ab[s].delta.cagr) < 0.2, `${s} +1.5%p 편향이 0.2%p 를 넘음`);
});
