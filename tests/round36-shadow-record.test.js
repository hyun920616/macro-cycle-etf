/**
 * 36R 섀도우 기록 체계·문서 보완 가드 (36R 5자 만장일치 합의 A~E·G항, 2026-12-16)
 *
 * 고정하는 것
 *  ① 스냅숏 SHA-256(.json.gz 파일·압축 해제 JSON)·builtAt·자동 수집 시각(UTC 선후관계)·코드 커밋·실행 설정
 *  ② 36/48/60개월 계속·종료 조건 사전 고정(24개월은 중간 점검만) + 다중검정 자동 해결 보장 아님 명시
 *  ③ 조기 중단 시 양 계좌 상태·사유 동시 기록(한 계좌라도 해당 시 36R 섀도우 전체 즉시 중단), 노이즈 중단 가능성 병기
 *  ④ 보조 진단 지표 4종(절대 회전율·1%p 대비 상대 감축률·적립금 제외 편도 회전율·회전율 요인 분해) 산출·엔진 합계 일치
 *  ⑤ 월별 원장(신호·체결(부분월 미체결 포함)·현금흐름·거래비용·세금·회전율·게이트 충족 여부)과 변경 이력 구조
 *  ⑥ 부록 A 정정 이력·불변성 로그, 리포트 표현·진단 정합성, 문턱·규칙 불변, 실전 코드 불변
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import {
  shadowMetrics,
  simulateTurnoverAudit,
  checkEarlyStop,
  assessEarlyStop,
  decisionFor,
  buildObservation,
  buildLedgerEntry,
  newTemplate,
  DECISION_SCHEDULE,
  RECORD_SCHEMA,
  SNAPSHOT_META,
} from '../tools/r36_shadow_log.mjs';
import { assertLedgerAppendOnly } from './ledger-append-only.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const BT = JSON.parse(read('data/backtest.json'));
/* 36R 원장·관측 검증은 라이브 data/backtest.json 이 아니라 사전 등록 시점 동결 스냅숏(2026-12-15)을 입력으로 쓴다.
   update-data 워크플로가 라이브 데이터를 갱신해도(예: 2026-12-16 종가 추가) 기대값이 흔들리지 않게 한다. */
const SNAP = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'data/r36-snapshot-backtest-2026-12-15.json.gz'))).toString('utf8'));
/* 2026-12-27(A3) — 동결 스냅숏은 마지막 두 달(2026-11·12) 국면이 없다(당시에는 엔진이 '여름'으로 대체했다).
 *  엔진이 빈 국면을 거부하므로, 당시 계산과 같은 값을 테스트 입력에만 명시적으로 채운다. */
const SNAP_TEST = JSON.parse(JSON.stringify(SNAP));
for (const d of SNAP_TEST.accounts['us-direct'].dates) {
  const mk = d.slice(0, 7);
  if (!(mk in SNAP_TEST.macro.seasons)) SNAP_TEST.macro.seasons[mk] = 'summer';
}
const O = JSON.parse(read('data/r36-l0-band.json'));
const LOG = JSON.parse(read('data/r36-shadow-log.json'));
const PREREG = read('docs/r36-preregistration.md');
const REPORT = read('docs/r36-l0-band-report.md');
const APP = read('app/app.js');
const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

test('36R-보완① 스냅숏 해시·메타데이터·UTC 선후관계·실행 설정 고정', () => {
  const gz = fs.readFileSync(path.join(ROOT, 'data/r36-snapshot-backtest-2026-12-15.json.gz'));
  const json = zlib.gunzipSync(gz);
  const fileSha = crypto.createHash('sha256').update(gz).digest('hex');
  const jsonSha = crypto.createHash('sha256').update(json).digest('hex');
  assert.equal(fileSha, '6566cf79f72c984364d0cbfcd2a8d82ca2f10ed9ff8bc72772a4c70853c67644');
  assert.equal(jsonSha, '5d3de7aad433184171a6287f81a28c5b092756337cf0210c73a03a0764899349');
  const snap = JSON.parse(json.toString('utf8'));
  assert.equal(snap.meta.builtAt, '2026-12-15T23:13:30.045Z');

  /* 사전 등록 시점 데이터 = 스냅숏 builtAt은 자동 수집(builtAt 2026-12-16T10:36:50.484Z)보다 이전(UTC) */
  assert.ok(new Date('2026-12-15T23:13:30.045Z') < new Date('2026-12-16T10:36:50.484Z'));
  assert.ok(new Date('2026-12-16T10:36:50.484Z') < new Date('2026-12-16T10:40:02Z'));

  /* 섀도우 기록부 dataProvenance */
  const prov = LOG.dataProvenance;
  assert.equal(prov.snapshot.file, 'data/r36-snapshot-backtest-2026-12-15.json.gz');
  assert.equal(prov.snapshot.fileSha256, fileSha);
  assert.equal(prov.snapshot.jsonSha256, jsonSha);
  assert.equal(prov.snapshot.builtAt, '2026-12-15T23:13:30.045Z');
  assert.equal(prov.snapshot.sourceCommit, 'e36a693');
  assert.equal(prov.autoCollection.commit, 'a454486');
  assert.equal(prov.autoCollection.builtAt, '2026-12-16T10:36:50.484Z');
  assert.equal(prov.autoCollection.commitAt, '2026-12-16T10:40:02Z');
  assert.equal(prov.codeCommits.preregistration, '8e5842b');
  assert.equal(prov.codeCommits.errata, 'a9f67b9');
  assert.equal(prov.codeCommits.historicalReport, '6eb053b');
  assert.ok(Array.isArray(prov.utcOrder) && prov.utcOrder.length >= 6);
  for (let i = 1; i < prov.utcOrder.length; i += 1) {
    assert.ok(new Date(prov.utcOrder[i - 1].at) <= new Date(prov.utcOrder[i].at), `utcOrder ${i} 순서`);
  }
  assert.equal(prov.utcOrder[0].at, '2026-12-15T23:13:30.045Z');
  assert.ok(prov.utcOrderNote.includes('UTC'));
  assert.equal(SNAPSHOT_META.fileSha256, fileSha);
  assert.equal(SNAPSHOT_META.jsonSha256, jsonSha);

  /* 실행 설정 */
  const ex = LOG.execution;
  assert.equal(ex.script, 'tools/r36_shadow_log.mjs');
  assert.deepEqual(ex.config.accounts, ['us-direct', 'us-isa']);
  assert.deepEqual(ex.config.costBps, [10, 25, 50]);
  assert.equal(ex.config.baseCostBps, 10);
  assert.equal(ex.config.bandCurrentPp, 1);
  assert.equal(ex.config.bandChallengerPp, 5);
  assert.equal(ex.config.bandSensitivityNotRecordedPp, 7);
  assert.deepEqual(ex.config.dcaAmount, { 'us-direct': 1000, 'us-isa': 1000000 });
  assert.deepEqual(ex.config.cycleCapPct, { 'us-direct': 30, 'us-isa': 30 });
  assert.equal(ex.config.mode, 'dca');
  assert.ok(ex.config.strategy.includes('legacy-excel'));

  /* 역사 재확인 산출물에도 같은 스냅숏 메타데이터 */
  const ds = O.conditions.dataSource;
  assert.equal(ds.fileSha256, fileSha);
  assert.equal(ds.sha256, jsonSha);
  assert.equal(ds.sourceCommit, 'e36a693');
  assert.equal(ds.autoCollection.commit, 'a454486');
  assert.equal(ds.autoCollection.builtAt, '2026-12-16T10:36:50.484Z');
  assert.ok(O.conditions.runtime.script.includes('r36_l0_band_backtest.mjs'));

  /* 리포트 본문에도 고정값 명시 */
  for (const kw of [
    fileSha, jsonSha, '2026-12-15T23:13:30.045Z', '2026-12-16T10:36:50.484Z',
    '2026-12-16T10:40:02Z', '2026-12-16T10:41:52Z', '2026-12-16T10:43:27Z',
    'a454486', 'a9f67b9', '8e5842b', '6eb053b', 'e36a693',
  ]) {
    assert.ok(REPORT.includes(kw), `리포트에 '${kw}' 누락`);
  }
});

test('36R-보완② 36/48/60개월 계속·종료 조건 사전 고정', () => {
  const ds = LOG.thresholds.decisionSchedule;
  assert.deepEqual(ds, DECISION_SCHEDULE);
  assert.deepEqual(ds.checkpoints.map((c) => c.month), [24, 36, 48, 60]);
  const cp = Object.fromEntries(ds.checkpoints.map((c) => [c.month, c]));
  assert.equal(cp[24].promotionJudgment, false);
  assert.equal(cp[36].promotionJudgment, true);
  assert.equal(cp[48].promotionJudgment, true);
  assert.equal(cp[60].promotionJudgment, true);
  assert.ok(cp[24].onReach.includes('승격 판정 없음'));
  for (const m of [36, 48, 60]) {
    assert.ok(cp[m].continueCondition.length > 0);
    assert.ok(cp[m].terminateCondition.length > 0);
  }
  assert.ok(cp[36].continueCondition.includes('48개월'));
  assert.ok(cp[48].continueCondition.includes('60개월'));
  assert.ok(cp[60].continueCondition.includes('없음'));
  assert.ok(cp[60].terminateCondition.includes('종결(실패)'));
  /* 선택 편향 장치이되 다중검정 자동 해결 보장 아님 명시 */
  assert.ok(ds.caveat.includes('선택 편향을 줄이는 장치'));
  assert.ok(ds.caveat.includes('다중검정 문제까지 자동으로 해결한다는 보장은 하지 않는다'));

  /* 조건부 판정 함수 */
  assert.equal(decisionFor(24, false).promotionJudgment, false);
  assert.equal(decisionFor(24, false).decision, 'continue');
  assert.equal(decisionFor(36, false).decision, 'continue');
  assert.equal(decisionFor(36, false).nextCheckpoint, 48);
  assert.equal(decisionFor(48, false).decision, 'continue');
  assert.equal(decisionFor(48, false).nextCheckpoint, 60);
  assert.equal(decisionFor(36, true).decision, 'terminate_promotion_candidate');
  assert.equal(decisionFor(48, true).decision, 'terminate_promotion_candidate');
  assert.equal(decisionFor(60, true).decision, 'terminate_promotion_candidate');
  assert.equal(decisionFor(60, false).decision, 'terminate_failed_max_months');
  assert.equal(decisionFor(12, false).decision, 'none');

  /* 템플릿에도 같게 고정 */
  const t = newTemplate('x');
  assert.deepEqual(t.thresholds.decisionSchedule.checkpoints.map((c) => c.month), [24, 36, 48, 60]);
  assert.ok(REPORT.includes('다중검정 문제까지 자동으로 해결한다는 보장은 하지 않는다'));
  assert.ok(REPORT.includes('계속 조건'));
  assert.ok(REPORT.includes('종료 조건'));
});

test('36R-보완③ 조기 중단 — 한 계좌라도 해당 시 36R 전체 중단·양 계좌 상태·노이즈 가능성 기록', () => {
  const es = LOG.thresholds.earlyStop;
  assert.equal(es.drawdownMinObs, 6);
  assert.equal(es.drawdownAbsolutePct, 30);
  assert.equal(es.drawdownGapPp, 3);
  assert.equal(es.cumulativeMinObs, 12);
  assert.equal(es.cumulativeGapPp, 2);
  assert.ok(es.wholeShadowStop.includes('36R 섀도우 전체를 즉시 중단'));
  assert.ok(es.wholeShadowStop.includes('양 계좌 상태·사유를 함께 기록'));
  assert.ok(es.perAccountPromotion.includes('37R'));
  assert.ok(es.noiseCaveat.includes('노이즈'));

  const mk = (mdd, twr) => ({ mdd, cumulativeTwrPct: twr, cagr: 10, xirr: 10, calmar: 0.45, turnover: 30, worst3y: 15, trades: 1, contributed: 1000, realizedTax: 0, auxiliaryTurnover: null });
  const rowOk = { accounts: { 'us-direct': { band1: mk(-20, 30), band5: mk(-21, 30) }, 'us-isa': { band1: mk(-18, 25), band5: mk(-18.5, 25) } } };
  const ok = assessEarlyStop(rowOk, 6, '2028-06-30');
  assert.equal(ok.triggered, false);
  assert.equal(ok.wholeShadowStopped, false);
  assert.equal(ok.accountStatus['us-direct'].status, '조기 중단 사유 없음');
  assert.equal(ok.accountStatus['us-isa'].triggered, false);
  assert.equal(ok.noiseCaveat, null);
  assert.deepEqual(checkEarlyStop(rowOk, 6), []);

  /* (a) 한 계좌 절대 낙폭 위반 → 36R 전체 중단·양 계좌 상태 동시 기록 */
  const rowA = JSON.parse(JSON.stringify(rowOk));
  rowA.accounts['us-direct'].band5.mdd = -35;
  const a = assessEarlyStop(rowA, 6, '2028-06-30');
  assert.equal(a.triggered, true);
  assert.equal(a.wholeShadowStopped, true);
  assert.deepEqual(a.triggerAccounts, ['us-direct']);
  assert.equal(a.accountStatus['us-direct'].triggered, true);
  assert.equal(a.accountStatus['us-direct'].status, '조기 중단 사유 해당');
  assert.equal(a.accountStatus['us-isa'].triggered, false);
  assert.ok(a.accountStatus['us-isa'].wholeShadowImpact.includes('36R 섀도우 전체 즉시 중단'));
  assert.ok(a.rule.includes('36R 섀도우 전체를 즉시 중단'));
  assert.ok(a.rule.includes('37R'));
  assert.equal(a.noiseCaveat, null);
  /* 5개월째에는 (a)/(b) 미점검 */
  assert.equal(assessEarlyStop(rowA, 5, '2028-05-29').triggered, false);

  /* (c) 12개월~ 누적 TWR ≤ −2.0%p → 노이즈 중단 가능성 함께 기록 */
  const rowC = JSON.parse(JSON.stringify(rowOk));
  rowC.accounts['us-isa'].band5.cumulativeTwrPct = 10;
  rowC.accounts['us-isa'].band1.cumulativeTwrPct = 13;
  const c = assessEarlyStop(rowC, 12, '2029-12-31');
  assert.equal(c.triggered, true);
  assert.ok(c.triggers.some((t) => t.code === 'c'));
  assert.ok(c.noiseCaveat.includes('노이즈'));
  assert.ok(c.accountStatus['us-direct'].wholeShadowImpact.includes('전체 즉시 중단'));
  assert.equal(c.accountStatus['us-isa'].triggered, true);
  assert.equal(assessEarlyStop(rowC, 11, '2029-11-30').triggered, false);
  /* checkEarlyStop 배열 반환 하위 호환 */
  assert.ok(checkEarlyStop(rowC, 12).some((x) => x.code === 'c'));
});

test('36R-보완④ 보조 진단 지표 4종 — 산출·엔진 합계 일치·G4 원기준과 별개', () => {
  const meta = LOG.thresholds.auxiliaryTurnoverDiagnostics;
  assert.ok(meta.note.includes('G4 50.0% 원기준'));
  for (const k of ['absoluteTurnoverPct', 'relativeReductionVsBand1Pct', 'contributionExcludedOneWayTurnoverPct', 'decomposition']) {
    assert.ok(meta.metrics[k], `보조 진단 정의 '${k}' 누락`);
  }
  for (const k of ['regimeTransitionPct', 'bandDriftPct', 'contributionPct']) assert.ok(meta.metrics.decomposition[k]);

  /* 과거 임시 구간으로 산출·검증(기록 파일은 건드리지 않음) */
  const m1 = shadowMetrics('us-direct', 1, 10, '2022-12-30', '2016-01-04');
  const m5 = shadowMetrics('us-direct', 5, 10, '2022-12-30', '2016-01-04');
  for (const m of [m1, m5]) {
    const a = m.auxiliaryTurnover;
    assert.ok(a);
    assert.equal(a.absoluteTurnoverPct, m.turnover);
    assert.equal(typeof a.contributionExcludedOneWayTurnoverPct, 'number');
    assert.equal(typeof a.decomposition.regimeTransitionPct, 'number');
    assert.equal(typeof a.decomposition.bandDriftPct, 'number');
    assert.equal(typeof a.decomposition.contributionPct, 'number');
    const sum = a.decomposition.regimeTransitionPct + a.decomposition.bandDriftPct + a.decomposition.contributionPct;
    assert.ok(Math.abs(sum - a.decomposition.totalPct) < 0.5, `요인 합 ${sum} vs total ${a.decomposition.totalPct}`);
    assert.ok(Math.abs(a.decomposition.totalPct - m.turnover) < 0.35, '요인 분해 합계 = 연 회전율');
    /* 엔진 반환 turnover·trades와 재시뮬레이션 합계 일치 */
    assert.equal(a.reconciledWithEngine.engineTurnover, a.reconciledWithEngine.auditTotal);
    assert.equal(a.reconciledWithEngine.engineTrades, a.reconciledWithEngine.auditTrades);
  }
  /* 요인 분해 합 = 총 거래금액 */
  const amt = m5.auxiliaryTurnover.amounts;
  assert.ok(Math.abs(amt.regimeTransition + amt.bandDrift + amt.contribution - amt.total) < 0.05);

  /* 관측 행 배선 — 1%p 대비 상대 감축률 */
  const audit = simulateTurnoverAudit('us-direct', 5, 10, '2016-01-04', '2022-12-30');
  assert.equal(audit.totalRounded, m5.auxiliaryTurnover.amounts.total);
  const row = buildObservation(null, BT, '2022-12-30', 1, '2016-01-04', false);
  const aux = row.accounts['us-direct'].auxTurnover;
  assert.equal(aux.absoluteTurnoverPct, m5.turnover);
  assert.equal(aux.relativeReductionVsBand1Pct, round(((m1.raw.turnover - m5.raw.turnover) / m1.raw.turnover) * 100, 1));
  assert.ok(aux.relativeReductionVsBand1Pct > 0);
  assert.equal(aux.contributionExcludedOneWayTurnoverPct, m5.auxiliaryTurnover.contributionExcludedOneWayTurnoverPct);
  assert.equal(aux.decomposition.totalPct, m5.auxiliaryTurnover.decomposition.totalPct);
  /* G4 원기준 판정은 여전히 turnover(양방향) ≤ 50.0% 만 사용 */
  assert.equal(row.accounts['us-direct'].band5.turnover, m5.turnover);
});

test('36R-보완⑤ 월별 원장·변경 이력 구조(기준선 과거 행 불변 · 봉인 뒤 행 추가 허용)', () => {
  assert.ok(LOG.schemaRevision.includes(RECORD_SCHEMA));
  assert.ok(Array.isArray(LOG.ledger));
  assert.ok(Array.isArray(LOG.changeLog));
  /* 2026-12-27(P0-A2) — 봉인 뒤에는 관측·원장 행이 늘어난다. "0건 고정" 대신 기준선 과거 행 불변(append-only)으로 잠근다. */
  assert.ok(Number(LOG.observationCount) >= 0);
  assert.ok(LOG.anchor === null || String(LOG.anchor.date).startsWith('2026-12'), 'anchor 가 있으면 2026-12 말 마감');
  assertLedgerAppendOnly(assert, 'data/r36-shadow-log.json');
  assert.ok(LOG.changeLog.length >= 1);
  const first = LOG.changeLog[0];
  assert.equal(first.action, 'recording_system_supplemented');
  assert.equal(first.snapshot.fileSha256, LOG.dataProvenance.snapshot.fileSha256);
  assert.equal(first.snapshot.jsonSha256, LOG.dataProvenance.snapshot.jsonSha256);
  assert.ok(first.codeCommit && first.codeCommit.length === 40);
  assert.ok(first.runtime.node);
  assert.ok(first.runtime.platform);
  assert.ok(first.detail.changes.length >= 5);

  /* 템플릿 구조 */
  const t = newTemplate('x');
  assert.ok(t.schemaRevision.includes('r36-shadow-record-v2'));
  assert.deepEqual(t.ledger, []);
  assert.deepEqual(t.changeLog, []);
  assert.ok(t.dataProvenance.snapshot.fileSha256);
  assert.ok(t.execution.config);
  assert.equal(t.observationCount, 0);

  /* 원장 1행 — 신호·체결·현금흐름·거래비용·세금·회전율·게이트 */
  const row = buildObservation(null, SNAP_TEST, '2022-12-30', 1, '2016-01-04', false);
  const entry = buildLedgerEntry({ row, obsDate: '2022-12-30', observationNo: 1, k: 1, isEvaluation: false, data: SNAP_TEST });
  assert.equal(entry.ledgerId, 'O1');
  assert.equal(entry.month, '2022-12');
  assert.ok(entry.signal.season);
  assert.ok(entry.signal.targetsByAccount['us-direct']);
  assert.ok(entry.signal.targetsByAccount['us-isa']);
  assert.ok(entry.execution['us-direct'].band5.trades >= 0);
  assert.equal(entry.execution['us-direct'].band5.signalExecutable, true);
  assert.equal(entry.cashFlow['us-direct'].dcaAmount, 1000);
  assert.equal(entry.cashFlow['us-isa'].dcaAmount, 1000000);
  assert.equal(typeof entry.tradingCosts['us-direct'].band5.fee, 'number');
  assert.equal(typeof entry.taxes['us-direct'].band5.realizedTax, 'number');
  assert.equal(entry.turnover['us-direct'].band5.twoWayPct, row.accounts['us-direct'].band5.turnover);
  assert.ok(entry.turnover['us-direct'].band5.aux);
  assert.equal(entry.turnover['us-direct'].relativeReductionVsBand1Pct, row.accounts['us-direct'].auxTurnover.relativeReductionVsBand1Pct);
  assert.equal(entry.gates.evaluated, false);
  assert.equal(entry.gates.verdict.includes('판정 시점'), true);
  assert.equal(entry.revisions.length, 1);
  assert.equal(entry.partialMonth.unfilledSignal, false);

  /* 부분월 미체결 표시 — 동결 스냅숏의 마지막 관측 2026-12-15(부분월) */
  const rowPartial = buildObservation(null, SNAP_TEST, '2026-12-15', 1, '2016-01-04', false);
  const entryPartial = buildLedgerEntry({ row: rowPartial, obsDate: '2026-12-15', observationNo: 1, k: 1, isEvaluation: false, data: SNAP_TEST });
  assert.equal(entryPartial.partialMonth.isPartialMonth, true);
  assert.equal(entryPartial.partialMonth.unfilledSignal, true);
  assert.equal(entryPartial.partialMonth.nextTradingDay, null);
  assert.ok(entryPartial.execution['us-direct'].band5.status.includes('미체결'));
  assert.ok(entryPartial.partialMonth.note.includes('미체결'));

  /* 리포트에 원장·변경 이력·보조 진단 서술 */
  for (const kw of ['ledger', 'changeLog', '신호', '부분월 미체결', '현금흐름', '거래비용', '세금', '회전율', '게이트 충족 여부', '절대 회전율', '1%p 대비 상대 감축률', '적립금 제외 편도 회전율', '국면 전환 필수', '밴드 이탈 조정', '신규 적립금 우선 배분']) {
    assert.ok(REPORT.includes(kw), `리포트에 '${kw}' 누락`);
  }
});

test('36R-보완⑥ 부록 A 정정 이력·불변성 로그 + 리포트 표현·진단 정합성', () => {
  /* 부록 A-1 정정 이력·불변성 로그 */
  for (const kw of [
    '부록 A-1', 'a9f67b9fc67d6545ee29bc217fc15065ee4204bf',
    '2026-12-16T10:38:10Z', '2026-12-16T19:38:10+09:00',
    '2026-12-16T10:41:52Z', '2026-12-16T19:41:52+09:00',
    'git show a9f67b9', '1 file changed, 8 insertions(+), 2 deletions(-)',
    '승인자', '피클 1', 'ChatGPT', '제미나이', '마누스(Cue)', '뮤즈 1',
    '33R `us-isa` L0 패리티를 20bp로 정정', '불변성 확인',
    '주비교', '민감도 진단', '게이트', '문턱', '계좌 규칙', '전환비용·손익분기', '전진 섀도우', '조기 중단',
    '정정 전후 모두 미열람', '미열람',
  ]) {
    assert.ok(PREREG.includes(kw), `사전 등록 부록 A-1에 '${kw}' 누락`);
  }
  /* 리포트 본문 정합성 */
  for (const kw of [
    '사후 편향을 통제하기 위한 적절한 절차',
    '편향의 완전한 제거를 보장하지는 않으며',
    '기록 보완',
    '(역사 참고) G7 — 다중 시작연도(2016~2022, `us-direct`)',
    '전진 섀도우 게이트가 아니다',
    '해당 없음',
    '2026-12-15 부분월',
    '미체결',
    '사전 등록 §3-2',
    '고비용 환경에서 상대적 강점을 보인 거래효율 개선 후보',
    '경제적 우위 입증이 아니다',
    '−22.6→−25.1%',
    '현금흐름 구조에 따른 위험 특성 차이',
    '필수 병기 진단지표 전용',
    '선택 불가 민감도 진단 전용',
    '미분해 가설(working hypothesis)',
    'G4가 유일한 미충족',
    'F-1 조건부 0%p',
    '38.4년', '38.387년',
    '0.91년', '미회수',
    '−0.472%p', '−4.978%p',
    '단순 손익분기 모형에서는 회수 불가',
    '최초 도달과 최종 회수 여부를 구분',
  ]) {
    assert.ok(REPORT.includes(kw), `리포트에 '${kw}' 누락`);
  }
  /* 정정의 핵심 — 바뀐 것은 33R 패리티 참조 비용 기준뿐, 문턱·규칙 불변 */
  assert.equal(LOG.thresholds.turnoverCapPct, 50);
  assert.equal(LOG.thresholds.promotionMarginPp, 0.25);
  assert.equal(LOG.thresholds.allowedMddPct, 30);
  assert.equal(LOG.thresholds.tailMarginPp, 1);
  assert.equal(LOG.thresholds.minObservationMonths, 36);
  assert.deepEqual(LOG.thresholds.evaluationMonths, [36, 48, 60]);
  assert.equal(LOG.thresholds.maxMonths, 60);
  assert.equal(LOG.thresholds.gates.G4, '연 회전율(양방향) ≤ 50.0%');
  assert.equal(O.preregistration.turnoverCapPct, 50);
  assert.equal(O.preregistration.allowedMddPct, 30);
  assert.equal(O.preregistration.promotionMarginPp, 0.25);
  assert.deepEqual(O.preregistration.shadow.evaluationMonths, [36, 48, 60]);
  assert.equal(O.preregistration.errataCommit, 'a9f67b9');
  assert.equal(O.preregistration.commit, '8e5842b');
  /* 부록 A 원문(정정 사유) 유지 */
  assert.ok(PREREG.includes('33R `conditions.accounts`는 `us-isa`·`kospi-isa`를 **20bp(계좌 기본 `costBps` 20)** 로 계산했다'));
  assert.ok(PREREG.includes('정정 전후 모두 36R 비교 결과(1%p vs ±5%p)는 보지 않았다'));
});

test('36R-보완⑦ 실전 전략·비중·앱 UI·서비스워커·엔진 불변', () => {
  /* 36R 산출물은 앱·엔진이 참조하지 않는다 */
  assert.equal(APP.includes('r36'), false);
  assert.equal(read('engine/backtest.js').includes('r36'), false);
  assert.ok(APP.includes('legacy-excel') || read('engine/model.js').includes('legacy-excel'));
  /* 실전 1%p 기본값·L0 전략 그대로 (engine/model.js EXEC_RULES.bandPp) */
  assert.ok(read('engine/model.js').includes('bandPp'));
  /* 바뀌지 않아야 할 경로: 40R 직전 main(94856f6)과 비교(가능한 경우에만)
     — 40R은 2번 탭 UI/엔진(cycle.js·app.js·번들)을 고치는 라운드라 기준 커밋을 94856f6으로 옮겼다.
     1번 탭 실전 엔진·비중·주문 불변은 tests/round40-p0.test.js ⑧(골든 해시)이 따로 잠근다.
     app/backtest-data.js·app/cycle-data.js 는 update-data 워크플로가 라이브 데이터로 재생성하는 데이터 번들이라
     자동 수집 때 정당하게 바뀌므로 불변 검사에서 제외한다(전략·UI·엔진 코드는 그대로 검사).
     app/fixtures.js·app/sw.js 도 수동 지표 월간 갱신이 번들을 재생성하고 캐시 버전을 올리므로
     번들은 제외하고, sw.js 는 주석·CACHE 버전 외 로직이 그대로인지 따로 확인한다. */
  /* v45 3-2 — 비수정 종가·거래소 달력 번들(quotes-data.js·ref-data.js) · v46 3-3 — 판정 이력·SLA 읽기 전용 요약 번들(sla-data.js)도 자동 수집이 다시 만드는 데이터 번들이다. */
  const LIVE_DATA_BUNDLES = ['app/backtest-data.js', 'app/cycle-data.js', 'app/fixtures.js', 'app/quotes-data.js', 'app/ref-data.js', 'app/sla-data.js'];
  /* 40R(경기 P0-1) — '한·미 경기 사이클' 탭의 표기·엔진만 고쳤다. 1번 탭 실전 엔진·비중·주문은 그대로다.
     (1번 탭 불변은 tests/round40-p0.test.js ⑧ 골든 해시 + golden-excel 테스트가 잠근다.)
     로드맵90 4단계 — 2번 탭 맨 위 '검증 등급' 카드(.cy-grade) 스타일만 styles.css 에 더했다(1번 탭 규칙 무변경). */
  const R40_CYCLE_TAB = ['app/app.js', 'app/engine.bundle.js', 'engine/cycle.js', 'app/styles.css'];
  /* 2026-12-18 앱 아이콘(PNG) 교체로 의도적으로 바뀐 파일(로고·매니페스트·서비스워커 캐시 목록)만 추가 허용. */
  const LOGO_UPDATE = ['app/index.html', 'app/manifest.webmanifest', 'app/icons/icon-192.png', 'app/icons/icon-512.png'];
  /* 2026-12-27 P0-A3 — 예외 하나: engine/backtest.js targetsForMonth 가 빈 국면을 '여름'으로 대신하지 않고 거부한다. */
  const P0_A3_ENGINE = ['engine/backtest.js'];
  let changed = null;
  try {
    changed = execSync('git diff --name-only 6eb053b -- app sw.js engine', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString().split('\n').filter(Boolean)
      .filter((f) => !LIVE_DATA_BUNDLES.includes(f) && f !== 'app/sw.js' && !R40_CYCLE_TAB.includes(f) && !LOGO_UPDATE.includes(f) && !P0_A3_ENGINE.includes(f));
  } catch { changed = null; }
  if (changed) assert.deepEqual(changed, [], `실전 경로가 바뀌었다: ${changed.join(', ')}`);
  /* 1번 탭 실전 엔진 파일은 36R 기준(6eb053b) 이후 한 번도 바뀌지 않았다(P0-A3 engine/backtest.js 만 예외). */
  try {
    const tab1 = execSync('git diff --name-only 6eb053b -- engine/model.js engine/scoring.js engine/gates.js engine/portfolio.js engine/index.js engine/backtest.js engine/state-machine.js engine/filters.js', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString().split('\n').filter(Boolean).filter((f) => !P0_A3_ENGINE.includes(f));
    assert.deepEqual(tab1, [], `1번 탭 실전 엔진이 바뀌었다: ${tab1.join(', ')}`);
  } catch (e) {
    if (e && e.code === 'ERR_ASSERTION') throw e;
  }
  try {
    /* 2026-12-18 앱 아이콘(PNG) 교체로 ASSETS 에 추가된 ./icons/*.png 항목만 빼고 비교한다. */
    /* v45 3-2 — 새 데이터 번들(quotes-data.js·ref-data.js)을 ASSETS·DATA_ASSETS 에 추가한 것만 허용한다. */
    /* v46 3-3 — SLA 읽기 전용 요약 번들(sla-data.js)을 ASSETS·DATA_ASSETS 에 추가한 것만 추가 허용한다. */
    /* 2026-12-27 v47(D2) — ① 응답이 성공(ok)일 때만 캐시에 덮어쓴다(res.ok 검사) ② engine.bundle.js 를 DATA_ASSETS
     *  (네트워크 우선)에 넣는다. 이 두 가지를 기준선(6eb053b) 형태로 되돌려 놓고 나머지 로직만 대조한다. */
    const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/const CACHE = 'macro-cycle-v\d+';/, "const CACHE = 'macro-cycle-vN';").replace(/, '\.\/icons\/icon-\d+\.png'/g, '').replace(/, '\.\/quotes-data\.js', '\.\/ref-data\.js'/g, '').replace(/, '\.\/sla-data\.js'/g, '').replace(/, '\.\/engine\.bundle\.js'/g, '').replace(/\s+/g, ' ').replace(/if \(res && res\.ok\) \{ const copy = res\.clone\(\); caches\.open\(CACHE\)\.then\(\(c\) => c\.put\(event\.request, copy\)\)\.catch\(\(\) => \{\}\); \}/g, 'const copy = res.clone(); caches.open(CACHE).then((c) => c.put(event.request, copy)).catch(() => {});').trim();
    const swNow = strip(read('app/sw.js'));
    const swBase = strip(execSync('git show 6eb053b:app/sw.js', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString());
    assert.equal(swNow, swBase, 'sw.js 는 주석·캐시 버전만 바뀌고 로직은 36R 기준 그대로');
  } catch (e) {
    if (e && e.code === 'ERR_ASSERTION') throw e;
    /* git show 를 못 쓰는 환경이면 생략 */
  }
  /* 이번 보완에서도 — 봉인·관측 추가는 허용(P0-A2), 과거 행 불변·평가 0건·승격 판정 없음은 유지 */
  assertLedgerAppendOnly(assert, 'data/r36-shadow-log.json');
  assert.equal(LOG.final, null);
  assert.equal(LOG.evaluations.length, 0);
  assert.ok(LOG.anchor === null || String(LOG.anchor.date).startsWith('2026-12'));
});
