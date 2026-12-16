/**
 * 36라운드 — L0 리밸런싱 밴드 A/B(1%p vs ±5%p) 사전 등록·역사 재확인·전진 섀도우 기반 가드
 *
 * 고정하는 것
 *  ① 사전 등록 문서·고정값(주비교 1%p vs ±5%p, ±7%p 민감도 전용, 비용 10/25/50bp, 전환비용 0%p 한정,
 *     Sortino·UPI 병기, P3 Calmar 게이트 유지, 계좌별 독립 판정, 전진 섀도우 36/48/60개월·조기 중단)
 *  ② 패리티(33R L0 1%p·35R L0 ±5%p·±7%p 재현) 통과
 *  ③ 36R 역사 재확인 산출물(data/r36-l0-band.json)의 구조·원시값 공개·비용 스트레스·거치식
 *  ④ Sortino·UPI 산식 일관성(표시값 = 반올림(raw), UPI = CAGR_raw / Ulcer Index)
 *  ⑤ 역사 참고 게이트 G1~G6 가 저장 수치와 일관되며 승격 판정이 아님(재확인용)
 *  ⑥ 손익분기 보유기간·C항 정정 문구·F-1 전환비용 0%p 명문화
 *  ⑦ 전진 섀도우 템플릿(data/r36-shadow-log.json) 스키마·문턱·섀도우 함수 동작
 *  ⑧ 1번 탭 실전 코드(legacy-excel)·앱·엔진 불변(36R 산출물 미참조)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { shadowMetrics, checkEarlyStop, evaluateGates, newTemplate } from '../tools/r36_shadow_log.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const BT = JSON.parse(read('data/backtest.json'));
const O = JSON.parse(read('data/r36-l0-band.json'));
const LOG = JSON.parse(read('data/r36-shadow-log.json'));
const PREREG = read('docs/r36-preregistration.md');
const APP = read('app/app.js');
const EPS = 1e-9;
const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

test('36-① 사전 등록 문서·고정값', () => {
  for (const kw of [
    '1%p', '±5%p', '±7%p', '선택 불가', '실행규칙 단일 변수',
    'Sortino', 'UPI', 'Ulcer', 'Calmar', '게이트 교체 금지',
    '10bp / 25bp / 50bp', '반올림 전 원시값', '2026-12', '부분월', '양방향', '다음 거래일 종가',
    '전환비용 0%p', 'F-1', 'F-2', '전진 섀도우', '36개월', '48개월', '60개월', '조기 중단',
    '한 계좌 열위', '동시에', 'us-direct', 'us-isa', 'USD', 'KRW', '22%', '과세이연',
    '보유기간별 세후 누적자산', '손익분기 보유기간', '회수 가능성이 미확정',
    '재확인용', '표본외', '부록 A', '20bp', '커밋',
  ]) {
    assert.ok(PREREG.includes(kw), `사전 등록 문서에 '${kw}' 누락`);
  }
  assert.ok(PREREG.includes('현재 관측기간·가정에서는 1회 전환비용이 성과 여유를 초과할 수 있어'), '35R C항 정정 문구 원문 누락');
  const p = O.preregistration;
  assert.equal(p.doc, 'docs/r36-preregistration.md');
  assert.equal(p.commit, '8e5842b');
  assert.equal(p.errataCommit, 'a9f67b9');
  assert.equal(p.allowedMddPct, 30);
  assert.equal(p.promotionMarginPp, 0.25);
  assert.equal(p.tailMarginPp, 1.0);
  assert.equal(p.turnoverCapPct, 50);
  assert.deepEqual(p.mainCompare, { current: 'band1 (1%p)', challenger: 'band5 (±5%p)' });
  assert.deepEqual(p.shadow.evaluationMonths, [36, 48, 60]);
  assert.equal(p.shadow.minObservationMonths, 36);
  assert.equal(p.shadow.maxMonths, 60);
  assert.equal(p.shadow.earlyStopDrawdownMinObs, 6);
  assert.equal(p.shadow.earlyStopDrawdownGapPp, 3.0);
  assert.equal(p.shadow.earlyStopCumMinObs, 12);
  assert.equal(p.shadow.earlyStopCumGapPp, 2.0);
  assert.deepEqual(O.conditions.costsBps, [10, 25, 50]);
  assert.deepEqual(O.conditions.rules.map((r) => r.bandPp), [1, 5, 7]);
  assert.ok(O.conditions.rules[2].role.includes('민감도'));
  assert.ok(O.conditions.rounding.includes('반올림 전 원시값'));
});

test('36-② 패리티 — 33R·35R 재현 통과', () => {
  /* 사전 등록 시점 데이터 스냅숏 고정(e36a693 data/backtest.json, builtAt 2026-12-15T23:13:30.045Z) */
  const snapPath = path.join(ROOT, 'data', 'r36-snapshot-backtest-2026-12-15.json.gz');
  assert.ok(fs.existsSync(snapPath), '36R 데이터 스냅숏 누락');
  const snapBytes = zlib.gunzipSync(fs.readFileSync(snapPath));
  const snap = JSON.parse(snapBytes.toString('utf8'));
  assert.equal(snap.meta.builtAt, '2026-12-15T23:13:30.045Z');
  assert.equal(snap.accounts['us-direct'].dates[snap.accounts['us-direct'].dates.length - 1], '2026-12-15');
  assert.equal(snap.accounts['us-direct'].dates.length, 5553);
  assert.equal(O.conditions.dataSource.builtAt, '2026-12-15T23:13:30.045Z');
  assert.equal(O.conditions.dataSource.sha256, crypto.createHash('sha256').update(snapBytes).digest('hex'));
  assert.equal(O.conditions.dataSource.source, 'data/r36-snapshot-backtest-2026-12-15.json.gz');
  assert.equal(O.parity.pass, true);
  assert.equal(O.parity.checks.length, 5);
  for (const c of O.parity.checks) assert.equal(c.ok, true, `${c.check} 불일치`);
  assert.ok(O.parity.checks.some((c) => c.check.includes('33R') && c.check.includes('us-direct')));
  assert.ok(O.parity.checks.some((c) => c.check.includes('33R') && c.check.includes('us-isa') && c.check.includes('20bp')));
  assert.ok(O.parity.checks.some((c) => c.check.includes('35R') && c.check.includes('±5%p') && c.check.includes('us-direct')));
  assert.ok(O.parity.checks.some((c) => c.check.includes('35R') && c.check.includes('±5%p') && c.check.includes('us-isa')));
  assert.ok(O.parity.checks.some((c) => c.check.includes('±7%p')));
  for (const w of O.parity.targetWeights) {
    assert.equal(w.ok, true);
    for (const s of ['winter', 'spring', 'summer', 'autumn']) assert.ok(Math.abs(w.sums[s] - 100) < 0.01, `${w.account} ${s}`);
  }
  /* 33R/35R과 같은 앵커 수치 */
  const d = O.results['us-direct'].main;
  assert.equal(d.band1.cagr, 10.28);
  assert.equal(d.band1.mdd, -22.4);
  assert.equal(d.band1.calmar, 0.459);
  assert.equal(d.band1.turnover, 245);
  assert.equal(d.band5.cagr, 10.31);
  assert.equal(d.band5.mdd, -22);
  assert.equal(d.band5.calmar, 0.469);
  assert.equal(d.band5.turnover, 87.1);
  const i = O.results['us-isa'].main;
  assert.equal(i.band5.cagr, 12.14);
  assert.equal(i.band5.mdd, -19.1);
  assert.equal(i.band5.calmar, 0.636);
});

test('36-③ 주비교·민감도 구조 — 두 계좌만, 전략 변형 없음', () => {
  assert.deepEqual(Object.keys(O.results).sort(), ['us-direct', 'us-isa']);
  assert.equal(O.results['kospi-isa'], undefined, 'kospi-isa 는 이번 라운드 제외');
  for (const id of ['us-direct', 'us-isa']) {
    const r = O.results[id];
    assert.deepEqual(r.rules, ['band1', 'band5', 'band7']);
    for (const rule of r.rules) {
      assert.equal(r.main[rule].account, id);
      assert.equal(r.main[rule].mode, 'dca');
      assert.equal(r.main[rule].costBps, 10);
      assert.equal(r.main[rule].observations, 132);
      assert.equal(r.main[rule].returnIntervals, 131);
      assert.equal(r.main[rule].window.start, '2016-01-29');
      assert.equal(r.main[rule].window.end, '2026-12-15');
      assert.equal(typeof r.main[rule].sortino, 'number');
      assert.equal(typeof r.main[rule].upi, 'number');
    }
    assert.ok(r.main.band1.bandPp === 1 && r.main.band5.bandPp === 5 && r.main.band7.bandPp === 7);
    /* diffMain 은 band5 − band1 */
    assert.equal(r.diffMain.cagrPp, round(r.main.band5.cagr - r.main.band1.cagr, 2));
    assert.ok(Math.abs(r.diffMain.raw.cagrPp - (r.main.band5.raw.cagr - r.main.band1.raw.cagr)) < 1e-12);
    /* 전략은 L0 하나뿐 — S0·SR·O1 흔적 없음 */
    const s = JSON.stringify(r);
    assert.equal(s.includes('"S0"'), false);
    assert.equal(s.includes('"SR"'), false);
    assert.equal(s.includes('"O1"'), false);
  }
});

test('36-④ 비용 10/25/50bp·거치식·반올림 전 원시값 공개', () => {
  for (const id of ['us-direct', 'us-isa']) {
    const r = O.results[id];
    for (const c of ['10', '25', '50']) {
      for (const rule of ['band1', 'band5', 'band7']) {
        const s = r.costStress[c][rule];
        const l = r.lump[c][rule];
        assert.equal(s.costBps, Number(c));
        assert.equal(s.mode, 'dca');
        assert.equal(l.costBps, Number(c));
        assert.equal(l.mode, 'lump');
        for (const key of ['cagr', 'xirr', 'mdd', 'calmar', 'sortino', 'upi', 'turnover', 'worst3y', 'value', 'afterTax']) {
          assert.equal(typeof s[key], 'number', `${id}/${rule}/${c}bp ${key}`);
          assert.equal(typeof l[key], 'number', `${id}/${rule}/lump${c}bp ${key}`);
        }
        /* 원시값 공개 — 25bp·50bp 포함 */
        for (const rk of ['cagr', 'xirr', 'mdd', 'calmar', 'sortino', 'upi', 'turnover', 'worst3y', 'worst5y', 'value', 'afterTax', 'vol', 'sharpe', 'downsideDeviation', 'ulcerIndex']) {
          assert.equal(typeof s.raw[rk], 'number', `${id}/${rule}/${c}bp raw.${rk}`);
        }
        assert.equal(s.cagr, round(s.raw.cagr, 2));
        assert.equal(s.xirr, round(s.raw.xirr, 2));
        assert.equal(s.calmar, round(s.cagr / Math.abs(round(s.raw.mdd, 1)), 3));
        assert.equal(s.turnover, round(s.raw.turnover, 1));
        /* Sortino·UPI 산식 일관성 */
        assert.equal(s.sortino, round(s.raw.sortino, 3));
        assert.equal(s.upi, round(s.raw.upi, 3));
        assert.ok(Math.abs(s.raw.upi - s.raw.cagr / s.raw.ulcerIndex) < 1e-9, 'UPI = CAGR_raw / Ulcer Index');
        assert.ok(Math.abs(s.raw.calmar - s.raw.cagr / Math.abs(s.raw.mdd)) < 1e-9, 'raw Calmar = CAGR_raw / |MDD_raw|');
      }
    }
    /* 주조건 10bp 는 costStress['10'] 과 동일 */
    for (const rule of ['band1', 'band5', 'band7']) assert.deepEqual(r.main[rule], r.costStress['10'][rule]);
    /* 비용이 오를수록 CAGR 이 내려간다(고회전 band1 에서 뚜렷) */
    assert.ok(r.costStress['50'].band1.cagr < r.costStress['10'].band1.cagr);
  }
});

test('36-⑤ 역사 참고 게이트 G1~G6 일관성 — 승격 판정 아님', () => {
  const gatesByAccount = {};
  for (const id of ['us-direct', 'us-isa']) {
    const r = O.results[id];
    const b1 = r.main.band1;
    const b5 = r.main.band5;
    const gates = r.gateReference.gates;
    const byId = Object.fromEntries(gates.map((g) => [g.id, g]));
    assert.equal(byId.G1.pass, b5.cagr >= b1.cagr - 0.25 - EPS && b5.xirr >= b1.xirr - 0.25 - EPS);
    assert.equal(byId.G2.pass, Math.abs(b5.mdd) <= 30 + EPS);
    assert.equal(byId.G3.pass, b5.calmar >= b1.calmar - EPS);
    assert.equal(byId.G4.pass, b5.turnover <= 50 + EPS);
    const c25 = r.costStress['25'];
    const c50 = r.costStress['50'];
    assert.equal(byId.G5.pass, c25.band5.cagr >= c25.band1.cagr - EPS && c25.band5.xirr >= c25.band1.xirr - EPS && c50.band5.cagr >= c50.band1.cagr - EPS && c50.band5.xirr >= c50.band1.xirr - EPS);
    assert.equal(byId.G6.pass, b5.worst3y >= b1.worst3y - 1.0 - EPS);
    const failed = gates.filter((g) => !g.pass).map((g) => g.id);
    assert.deepEqual(r.gateReference.failed, failed);
    assert.equal(r.gateReference.passAll, failed.length === 0);
    gatesByAccount[id] = failed;
  }
  /* 저장된 역사 결과의 미달 게이트 */
  assert.deepEqual(gatesByAccount['us-direct'], ['G4']);
  assert.deepEqual(gatesByAccount['us-isa'], ['G1', 'G4', 'G5']);
  assert.equal(O.historicalReference.allAccountsPassPrimaryGates, false);
  assert.ok(O.historicalReference.only.includes('재확인용'));
  assert.ok(O.historicalReference.only.includes('표본외'));
  assert.ok(O.historicalReference.only.includes('전진 섀도우'));
  assert.ok(O.historicalReference.conclusion.includes('승격 표현 금지') || O.historicalReference.conclusion.includes('승격 아님'));
  /* us-direct 다중 시작연도 G7 존재 */
  const g7 = O.results['us-direct'].gateReference.gates.find((g) => g.id === 'G7');
  assert.ok(g7);
  assert.equal(O.results['us-direct'].multiStart.band1.length, 7);
  assert.deepEqual(O.results['us-direct'].multiStart.band1.map((x) => x.startYear), [2016, 2017, 2018, 2019, 2020, 2021, 2022]);
});

test('36-⑥ 손익분기 보유기간·전환비용 0%p(F-1)·C항 정정 문구', () => {
  const d = O.results['us-direct'];
  const i = O.results['us-isa'];
  /* F-1: 실제 전환비용 0%p 한정 → 단순 손익분기 해당 없음 */
  for (const r of [d, i]) {
    assert.equal(r.breakEven.simple.actualSwitchCostPct, 0);
    assert.ok(r.breakEven.simple.actualStatus.includes('해당 없음'));
    assert.ok(r.breakEven.simple.actualStatus.includes('F-1'));
    for (const c of ['0.25', '0.5', '1']) {
      assert.ok(r.breakEven.simple.hypothetical[c], `가상 C=${c}%p 누락`);
      const h = r.breakEven.simple.hypothetical[c];
      const dRaw = r.breakEven.simple.cagrAdvantageRawPpPerYear;
      if (dRaw > 0) {
        assert.ok(Math.abs(h.breakEvenYears - c / dRaw) < 1e-9);
      } else {
        assert.equal(h.breakEvenYears, null);
        assert.ok(h.note.includes('회수 불가'));
      }
    }
    assert.ok(r.breakEven.pathBased);
    assert.ok(Array.isArray(r.breakEven.pathBased.path));
    assert.equal(r.breakEven.pathBased.path.length, 132);
  }
  /* us-direct: 미세한 양의 CAGR 우위(반올림 전) → 가상 비용별 장기 손익분기 */
  assert.ok(d.breakEven.simple.cagrAdvantageRawPpPerYear > 0);
  assert.ok(Math.abs(d.breakEven.simple.cagrAdvantageRawPpPerYear - (d.main.band5.raw.cagr - d.main.band1.raw.cagr)) < 1e-12);
  /* us-isa: CAGR 우위 음수 → 회수 불가 */
  assert.ok(i.breakEven.simple.cagrAdvantageRawPpPerYear < 0);
  assert.equal(i.breakEven.simple.hypothetical['0.25'].breakEvenYears, null);
});

test('36-⑦ 전진 섀도우 템플릿·함수', () => {
  assert.equal(LOG.kind, 'r36-shadow-log');
  assert.equal(LOG.version, 1);
  assert.equal(LOG.preregistration.doc, 'docs/r36-preregistration.md');
  assert.equal(LOG.preregistration.commit, '8e5842b');
  assert.equal(LOG.preregistration.errataCommit, 'a9f67b9');
  assert.equal(LOG.baseline.date, '2026-12-15');
  assert.equal(LOG.comparison.current.includes('1%p'), true);
  assert.equal(LOG.comparison.challenger.includes('5%p'), true);
  assert.ok(LOG.comparison.sensitivityNotRecorded.includes('±7%p'));
  assert.deepEqual(LOG.parameters.accounts, ['us-direct', 'us-isa']);
  assert.deepEqual(LOG.parameters.costBps, [10, 25, 50]);
  assert.equal(LOG.parameters.baseCostBps, 10);
  assert.deepEqual(LOG.parameters.cycleCapPct, { 'us-direct': 30, 'us-isa': 30 });
  assert.equal(LOG.params, undefined);
  assert.equal(LOG.thresholds.minObservationMonths, 36);
  assert.deepEqual(LOG.thresholds.evaluationMonths, [36, 48, 60]);
  assert.equal(LOG.thresholds.maxMonths, 60);
  assert.equal(LOG.thresholds.earlyStop.drawdownMinObs, 6);
  assert.equal(LOG.thresholds.earlyStop.drawdownAbsolutePct, 30);
  assert.equal(LOG.thresholds.earlyStop.drawdownGapPp, 3.0);
  assert.equal(LOG.thresholds.earlyStop.cumulativeMinObs, 12);
  assert.equal(LOG.thresholds.earlyStop.cumulativeGapPp, 2.0);
  /* 현재는 기준점(2026-12-15) 이후 데이터가 없어 관측 0개월 */
  const lastDataDate = BT.accounts['us-direct'].dates[BT.accounts['us-direct'].dates.length - 1];
  if (lastDataDate <= '2026-12-16') {
    assert.equal(LOG.observationCount, 0);
    assert.deepEqual(LOG.observations, []);
    assert.equal(LOG.anchor, null);
    assert.ok(LOG.status.startsWith('관측 대기'));
  }
  assert.equal(LOG.final, null);

  /* 새 템플릿 구조 */
  const t = newTemplate('x');
  assert.equal(t.kind, 'r36-shadow-log');
  assert.equal(t.status.startsWith('관측 대기'), true);
  assert.deepEqual(t.observations, []);
  assert.equal(t.thresholds.minObservationMonths, 36);

  /* 섀도우 지표 함수 — 과거 임시 구간으로 동작 확인(기록 파일은 건드리지 않음) */
  const m1 = shadowMetrics('us-direct', 1, 10, '2022-12-30', '2016-01-04');
  const m5 = shadowMetrics('us-direct', 5, 10, '2022-12-30', '2016-01-04');
  assert.ok(m1.intervals > 0);
  assert.equal(m1.intervals, m5.intervals);
  for (const m of [m1, m5]) {
    for (const k of ['cagr', 'xirr', 'mdd', 'calmar', 'sortino', 'upi', 'turnover', 'worst3y', 'cumulativeTwrPct']) assert.equal(typeof m[k], 'number', `shadowMetric ${k}`);
    assert.ok(m.mdd < 0);
  }
  /* 조기 중단 점검 함수 — 정상 구간에서 트리거 없음 / 가상 악화에서 트리거 */
  const rowOk = { accounts: { 'us-direct': { band1: m1, band5: m5 }, 'us-isa': { band1: m1, band5: m5 } } };
  assert.deepEqual(checkEarlyStop(rowOk, 6), []);
  const rowBad = JSON.parse(JSON.stringify(rowOk));
  rowBad.accounts['us-direct'].band5.mdd = -35;
  const tr = checkEarlyStop(rowBad, 6);
  assert.ok(tr.some((x) => x.code === 'a'));
  rowBad.accounts['us-direct'].band5.mdd = -25;
  rowBad.accounts['us-direct'].band1.mdd = -21;
  assert.ok(checkEarlyStop(rowBad, 6).some((x) => x.code === 'b'));
  const rowCum = JSON.parse(JSON.stringify(rowOk));
  rowCum.accounts['us-isa'].band5.cumulativeTwrPct = 10;
  rowCum.accounts['us-isa'].band1.cumulativeTwrPct = 13;
  assert.ok(checkEarlyStop(rowCum, 12).some((x) => x.code === 'c'));
  assert.deepEqual(checkEarlyStop(rowCum, 11), []);
  /* 게이트 평가 함수 — 두 계좌 모두 통과해야 승격 후보, 한 계좌 미달 시 불통과 */
  const mk = (cagr, mdd) => ({ cagr, xirr: cagr, mdd, calmar: round(cagr / Math.abs(mdd), 3), turnover: 40, worst3y: 15, cumulativeTwrPct: 30 });
  const base = mk(10, -22);
  const goodRow = {
    accounts: {
      'us-direct': { band1: base, band5: mk(10.1, -21), costStress: { '25bp': { band1: mk(9.8, -22), band5: mk(9.9, -21) }, '50bp': { band1: mk(9.5, -22), band5: mk(9.6, -21) } } },
      'us-isa': { band1: base, band5: mk(10.05, -20), costStress: { '25bp': { band1: mk(9.8, -22), band5: mk(9.9, -21) }, '50bp': { band1: mk(9.5, -22), band5: mk(9.6, -21) } } },
    },
  };
  assert.equal(evaluateGates(goodRow).allAccountsPass, true);
  const badRow = JSON.parse(JSON.stringify(goodRow));
  badRow.accounts['us-isa'].band5.cagr = 9.0; // G1 미달(10−0.25=9.75 미만)
  const ev = evaluateGates(badRow);
  assert.equal(ev.allAccountsPass, false);
  assert.ok(ev.accounts['us-isa'].failed.includes('G1'));
  assert.deepEqual(ev.accounts['us-direct'].failed, []);
});

test('36-⑧ 실전 불변 — 앱·엔진은 36R 산출물을 참조하지 않는다', () => {
  assert.equal(APP.includes('r36'), false);
  assert.equal(APP.includes('r36-l0-band'), false);
  assert.equal(APP.includes('r36-shadow-log'), false);
  assert.ok(APP.includes('legacy-excel') || read('engine/model.js').includes('legacy-excel'));
  assert.equal(read('engine/backtest.js').includes('r36'), false);
  assert.equal(O.round.includes('역사 구간 재확인'), true);
  assert.equal(O.historicalReference.noRetroactive.includes('소급'), true);
});
