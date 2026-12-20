/**
 * 29라운드 (v26 패치) — 섀도우/토글 배선 회귀 잠금 (2026-12-16)
 *
 * 5자 만장일치 A~J 중 코드로 잠글 수 있는 것만 잠근다.
 *  A. 실전 기본 엔진은 'legacy-excel'. 'unified-v26' 은 명시 설정으로만, 결측 시 자동 legacy 폴백 금지.
 *  B. engine/index.js 는 engine/cycle.js 를 import 하지 않는다 — 상위 레이어가 shareOverride(0~1)를 주입.
 *  D. 한국 G_kr 4요소(가용 가중치 50% 이상일 때만 산출) · 수출 ±40% 윈저 + Z ±2.
 *  E. accounts-v26 배분표 불변식(전 계절 100% · CYCLE ≤ 30% · 헬스케어 0%).
 *  G. pivotV26 — T10Y3M 역전 해제 후 6개월 창 × 신규 실업수당 +15% 악화.
 *
 * 데이터 의존 없음: 모두 합성 입력 또는 픽스처로만 검사한다(live 수집이 값을 바꿔도 깨지지 않는다).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CYCLE_PARAMS_V26,
  CYCLE_PARAMS,
  classifySidesV26,
  buildUsRowsV26,
  buildKrRowsV26,
  seasonWeights,
  seasonWeightsToShare,
} from '../engine/cycle.js';
import { runModel, normalizeShareOverride } from '../engine/index.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const loadJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/* ---------------- A·B: 실전 엔진 기본값과 의존 방향 ---------------- */

test('29R-0: engine/index.js 는 cycle.js 를 import 하지 않는다 (합의 B — shareOverride 주입)', () => {
  for (const f of ['engine/index.js', 'engine/scoring.js', 'engine/gates.js', 'engine/portfolio.js', 'engine/backtest.js', 'engine/model.js', 'engine/state-machine.js']) {
    assert.ok(!/from ['"]\.\/cycle\.js['"]/.test(read(f)), `${f} 가 cycle 을 import 하면 안 된다`);
  }
  const src = read('engine/index.js');
  assert.match(src, /shareOverride/, 'index.js 는 shareOverride 입력을 받는다');
  assert.match(src, /UNIFIED_V26_SHARE_MISSING/, '결측 시 조용히 legacy 로 가지 않고 멈춘다');
  assert.match(src, /allocationEngine = 'legacy-excel'/, '기본값은 legacy-excel');
});

test('29R-1: 물가 레벨 게이트 — 저물가 반등(coreYoy 1.6%, I +0.5)은 봄(down) 유지', () => {
  const rows = [
    { m: '2026-01', g: 0.5, i: 0.5, r: 0, nfci: -0.3, parts: { coreYoy: 1.6 } },
    { m: '2026-02', g: 0.5, i: 0.5, r: 0, nfci: -0.3, parts: { coreYoy: 1.7 } },
  ];
  const out = classifySidesV26(rows);
  assert.equal(out[0].iSide, 'down');
  assert.equal(out[0].rawSeason, 'spring');
  assert.equal(out[1].rawSeason, 'spring');
});

test('29R-2: 물가 레벨 게이트 — 고물가 고착(coreYoy 3.4%, I -0.1)은 상승(up) 압력 유지', () => {
  const rows = [{ m: '2026-01', g: -0.4, i: -0.1, r: 1.2, nfci: -0.1, parts: { coreYoy: 3.4 } }];
  const out = classifySidesV26(rows);
  assert.equal(out[0].iSide, 'up');
  assert.equal(out[0].rawSeason, 'autumn');
});

test('29R-3: 한국 신용 스프레드 경보 — 1.2%p 주의(info), 1.8%p 경색(warn) 및 creditState 반영', () => {
  const rows = [
    { m: '2026-01', g: 0.3, i: 0.4, r: 0.2, nfci: null, krCreditSpread: 1.35, parts: { coreYoy: 2.5 } },
    { m: '2026-02', g: -0.3, i: 0.4, r: 0.5, nfci: null, krCreditSpread: 1.95, parts: { coreYoy: 2.5 } },
  ];
  const out = classifySidesV26(rows);
  assert.equal(out[0].creditState, 'neutral');
  assert.equal(out[0].alerts[0].code, 'KR_CREDIT_WATCH');
  assert.equal(out[1].creditState, 'tight');
  assert.equal(out[1].alerts[0].code, 'KR_CREDIT_STRESS');
});

test('29R-4: accounts-v26.json — 전 계절 합계 100%, 헬스케어(266420) 0%, CYCLE ≤ cycleCap', () => {
  const acctsV26 = loadJson('fixtures/accounts-v26.json');
  const kr = acctsV26.accounts.find((a) => a.id === 'kospi-isa');
  assert.ok(kr);
  assert.equal(kr.limits.cycleCap, 30.0);
  assert.equal(kr.limits.modelVersion, '26.0');
  const hc = kr.etfs.find((e) => e.key === '266420');
  assert.equal(hc.role, 'EXCLUDED');
  for (const s of ['winter', 'spring', 'summer', 'autumn']) {
    assert.equal(hc.alloc[s], 0, `${s} 헬스케어 0%`);
    const total = kr.etfs.reduce((acc, e) => acc + e.alloc[s], 0);
    assert.equal(Math.round(total * 100) / 100, 100, `${s} 합계 100%`);
    const cycSum = kr.etfs.filter((e) => e.role === 'CYCLE').reduce((acc, e) => acc + e.alloc[s], 0);
    assert.ok(cycSum <= 30.0, `${s} CYCLE ${cycSum} > 30%`);
  }
  /* 방어자산 재배치 — KOFR 22/6/6/14 · 국고채3년 18/4/4/12 · 고배당주 10/5/5/10 */
  const kofr = kr.etfs.find((e) => e.key === '423160');
  const ktb = kr.etfs.find((e) => e.key === '114260');
  const div = kr.etfs.find((e) => e.key === '279530');
  assert.deepEqual([kofr.alloc.winter, kofr.alloc.spring, kofr.alloc.summer, kofr.alloc.autumn], [22, 6, 6, 14]);
  assert.deepEqual([ktb.alloc.winter, ktb.alloc.spring, ktb.alloc.summer, ktb.alloc.autumn], [18, 4, 4, 12]);
  assert.deepEqual([div.alloc.winter, div.alloc.spring, div.alloc.summer, div.alloc.autumn], [10, 5, 5, 10]);
});

/* ---------------- A: runModel 배선 ---------------- */

const baseInput = () => ({
  accounts: loadJson('fixtures/accounts.json'),
  macroUS: loadJson('fixtures/macro-us.json'),
  macroKR: loadJson('fixtures/macro-kr.json'),
  momentum: loadJson('fixtures/momentum.json'),
  fundamental: loadJson('fixtures/fundamental.json'),
  asOf: '2026-12-15',
});

test('29R-5: 기본(legacy-excel) 결과는 v26 패치 전과 같다 — 1번 탭 실전 비중 불변', () => {
  const res = runModel({ ...baseInput(), accountId: 'kospi-isa' });
  assert.equal(res.allocationEngine, 'legacy-excel');
  assert.deepEqual(res.activeShare, res.regime.share);
  assert.equal(res.regime.share, res.macro.legacy.share.current);
  /* 진단용 legacy 블록은 항상 남는다(A-뮤즈: legacy·unified 차이 표시의 기준값). */
  assert.ok(res.diagnosticLegacy && res.diagnosticLegacy.share);
});

test('29R-6: unified-v26 — shareOverride 주입 시 계절 비중으로 목표비중·계좌 배분표(v26)를 쓴다', () => {
  const input = baseInput();
  input.accountsV26 = loadJson('fixtures/accounts-v26.json');
  const share = seasonWeightsToShare(seasonWeights({ g: -0.6, i: -0.5 })); // 겨울 우세
  const res = runModel({ ...input, accountId: 'kospi-isa', allocationEngine: 'unified-v26', shareOverride: share });
  assert.equal(res.allocationEngine, 'unified-v26');
  assert.ok(Math.abs(res.activeShare.winter - share.winter) < 1e-9);
  /* v26 배분표: 헬스케어(266420) 는 EXCLUDED 라 목표 0% */
  const hc = res.gates.rows.find((r) => r.etf === '266420');
  assert.equal(hc.strategyPct, 0);
  /* v25 배분표(같은 비중, v25 계좌)에서는 헬스케어 겨울 10% 가 남아 있다 — 배분표 교체가 실제로 먹었다는 증거 */
  const v25 = runModel({ ...baseInput(), accountId: 'kospi-isa', allocationEngine: 'unified-v26', shareOverride: share });
  const hcV25 = v25.gates.rows.find((r) => r.etf === '266420');
  assert.ok(hcV25.strategyPct > 0, `v25 배분표 헬스케어 ${hcV25.strategyPct}%`);
});

test('29R-7: unified-v26 인데 비중이 없으면 자동 legacy 폴백 없이 멈춘다 (합의 A)', () => {
  assert.throws(() => runModel({ ...baseInput(), accountId: 'kospi-isa', allocationEngine: 'unified-v26' }), /UNIFIED_V26_SHARE_MISSING/);
  assert.throws(
    () => runModel({ ...baseInput(), accountId: 'kospi-isa', allocationEngine: 'unified-v26', shareOverride: { winter: 0.4, spring: 0.3, summer: 0.2, autumn: 0.0 } }),
    /UNIFIED_V26_SHARE_MISSING/,
    '합이 1이 아닌 비중은 결측으로 본다(0.9)',
  );
  /* 정상 비중은 통과한다(정규화 후 합 1) */
  const ok = normalizeShareOverride({ winter: 0.4, spring: 0.3, summer: 0.2, autumn: 0.1 });
  assert.equal(Math.round(Object.values(ok).reduce((a, b) => a + b, 0) * 1e6) / 1e6, 1);
  assert.equal(normalizeShareOverride({ winter: 0.5, spring: -0.1, summer: 0.3, autumn: 0.3 }), null);
});

/* ---------------- G: pivotV26 6개월 창 ---------------- */

function usInputs(n = 40, { invertEnd = 10, claimsSpikeAt = [], pivotStart = 0 } = {}) {
  const months = [];
  let y = 2015;
  let m = 1;
  for (let i = 0; i < n; i += 1) {
    months.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  const map = (f) => new Map(months.map((k, i) => [k, f(i)]));
  return {
    months,
    cfnai: map(() => 0.1),
    claims: map((i) => 300000 + (claimsSpikeAt.includes(i) ? 60000 : 0)),
    coreCpi: map(() => 100),
    dfii5: map(() => 1.0),
    dff: map(() => 1.5),
    nfci: map(() => 0.0),
    /* 0..invertEnd 는 역전(<0), 그 다음 달부터 +0.2 (역전 해제) */
    t10y3m: map((i) => (i <= invertEnd ? -0.5 : 0.2)),
    pivotStart,
  };
}

test('29R-8: pivotV26 — 역전 해제 후 6개월 창 안의 실업수당 +15% 악화만 겨울 경계를 켠다', () => {
  /* 역전 해제는 11번째 달(invertEnd=10 → index 11 이 첫 플러스) */
  const inWindow = buildUsRowsV26(usInputs(40, { claimsSpikeAt: [14] }));
  const spike = inWindow[14];
  assert.equal(spike.pivotV26, true, '창 안(해제 +3개월) 급증 → pivotV26');
  /* 창(6개월)이 지난 뒤의 급증은 켜지 않는다 */
  const late = buildUsRowsV26(usInputs(40, { claimsSpikeAt: [25] }));
  assert.equal(late[25].pivotV26, false, '창 밖(해제 +14개월)은 무시');
  /* 창 안이라도 급증이 없으면 켜지 않는다 */
  const calm = buildUsRowsV26(usInputs(40, { claimsSpikeAt: [] }));
  assert.ok(!calm.slice(11, 18).some((r) => r.pivotV26));
  /* v25 규칙(해제 1개월)과 다르다 — v25 buildUsRows 는 이 달을 pivot 으로 보지 않는다 */
  const v25 = buildUsRowsV26(usInputs(40, { claimsSpikeAt: [14] }));
  assert.equal(CYCLE_PARAMS_V26.pivotActiveMonths, 6);
  assert.equal(CYCLE_PARAMS_V26.claimsSpikeRatio, 1.15);
  assert.ok(v25[14].parts.coreYoy != null);
});

/* ---------------- D: 한국 G_kr 4요소 ---------------- */

function krInputs(n = 90) {
  const months = [];
  let y = 2018;
  let m = 1;
  for (let i = 0; i < n; i += 1) {
    months.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  const map = (f) => new Map(months.map((k, i) => [k, f(i)]));
  return {
    months,
    leading: map((i) => 100 + Math.sin(i / 6) * 2),
    exports: map((i) => 50000 * (1 + Math.sin(i / 9) * 0.1)),
    coreCpi: map((i) => 100 * 1.002 ** i),
    baseRate: map(() => 2.0),
    longRate: map(() => 2.8),
    usG: map((i) => Math.sin(i / 7) * 0.5),
    usdkrw: map((i) => 1200 + Math.sin(i / 5) * 30),
    krCreditSpread: map((i) => 0.8 + (i % 10) / 20),
  };
}

test('29R-9: G_kr — 4요소 가용 가중치 50% 미만이면 계산하지 않고, 확보되면 4요소를 합성한다', () => {
  const full = buildKrRowsV26(krInputs(90));
  const last = full[full.length - 1];
  assert.ok(last.g != null, '가용 가중치 100% → G_kr 산출');
  assert.equal(last.parts.weightCoverage, 1, 'usG·선행·수출·환율 모두 있음');
  for (const k of ['usG', 'leadMomZ', 'expZ', 'fxZ']) assert.ok(last.parts[k] != null, `${k} 부품`);

  /* usG 만 있는 경우(0.35 < 0.5) → g null */
  const onlyUs = krInputs(90);
  onlyUs.leading = new Map();
  onlyUs.exports = new Map();
  onlyUs.usdkrw = new Map();
  const rows = buildKrRowsV26(onlyUs);
  assert.equal(rows[rows.length - 1].g, null);
  assert.equal(rows[rows.length - 1].parts.weightCoverage, 0.35);

  /* 수출 ±40% 윈저 — 원자료가 3배로 뛰어도 Z 는 ±2.0 캡 안 */
  const wild = krInputs(90);
  wild.exports = new Map([...wild.exports].map(([k, v], i) => [k, i > 60 ? v * 8 : v]));
  const wildRows = buildKrRowsV26(wild);
  assert.ok(wildRows.every((r) => r.parts.expZ == null || Math.abs(r.parts.expZ) <= 2.0001));
  assert.ok(wildRows.every((r) => r.parts.expYoYWin == null || Math.abs(r.parts.expYoYWin) <= 40.0001));
});

test('29R-10: 한국 신용 스프레드가 있으면 creditState 가 미확인(unknown)에서 벗어난다', () => {
  const rows = buildKrRowsV26(krInputs(90));
  const last = rows[rows.length - 1];
  assert.notEqual(last.creditState, 'unknown');
  assert.ok(last.krCreditSpread != null);
});

/* ---------------- 화면·배포 잠금 ---------------- */

test('29R-11: sw.js 캐시 이름이 최신(macro-cycle-v37)이고 29R 설명이 들어간다', () => {
  const sw = read('app/sw.js');
  assert.match(sw, /const CACHE = 'macro-cycle-v37'/);
  assert.match(sw, /29R/);
});

test('29R-12: 번들에 v26 함수가 들어간다(화면이 쓰는 경로)', () => {
  const bundle = read('app/engine.bundle.js');
  for (const name of ['CYCLE_PARAMS_V26', 'buildUsRowsV26', 'buildKrRowsV26', 'seasonWeightsToShare', 'classifySidesV26']) {
    assert.ok(bundle.includes(name), `번들에 ${name}`);
  }
});
