/**
 * 40R — 합의 전략-P0 4건 + 경기 P0-1·2·3 구현 잠금 (2026-12-17).
 *
 * 이 파일은 **수정 전 실패**를 먼저 확인한 뒤, 수정 후 같은 테스트가 통과하는지로 검증한다.
 *  ① 전략 O0 — 원천 마지막 거래일 검증 전 pending · `원장ID + YYYY-MM` 중복 차단
 *  ② 전략 — MDD 결측 0% 통과 차단(A1 미검증) · 수중 미회복(우측 검열) A4 통과 차단
 *  ③ 전략 — 36개월 판정 계약 = 중간 안전성 점검(승격 판정 아님) · 60개월까지 기록
 *  ④ 전략 — 결측 보류(held)를 확정과 분리 · 복구 후 확정 1건·추가 확정 0건 · 보간 금지
 *  ⑤ 경기 P0-2 — 약함·CPI/PCE 충돌·결측은 확정을 바꾸지 않는다(유효+강한 2개월 연속만 확정)
 *  ⑥ 경기 P0-3 — 선행 단독(수출 결측)은 '제한적 참고'로 강등, 신규 확정 차단
 *  ⑦ 경기 P0-1 — 확정/후보/기준월/유사도 별도 필드 · 비경계일 'Recession/침체' 노출 금지
 *  ⑧ 불변성 — 1번 탭 실전 엔진·비중·주문 diff 0 (golden 해시) · 36R·39R 원장 SHA-256 불변
 *
 * 토론·팩트체크 문서: `handoffs/💬-40라운드-astra-ultra-통합-지시서-v2-팩트체크-5자-토론/r40-consensus.md`
 * 추적표: `docs/r40-traceability.md` · 기준선: `docs/r40-baseline-441.md`
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { runModel } from '../engine/index.js';
import { excelInput } from './helpers.mjs';
import {
  classifySides,
  confirmSeasons,
  summarize,
  SEASONS,
} from '../engine/cycle.js';
import {
  resolveMonthEnds,
  diagnoseRecordedMonths,
  lastWeekdayOfMonth,
  loadCalendar,
} from '../tools/lib/month-end.mjs';
import {
  LIMITS,
  CHECKPOINTS,
  CRISIS_MDD_PCT,
  r39GateSummary,
  r39DecidePromotion,
  r39TerminalOutcome,
  r39MonthsToRecord,
  r39ShadowDates,
  r39LongestUnderwater,
} from '../tools/r39_kr_c1_shadow_log.mjs';
import { LEDGER_FILES, BASELINE_HASHES, assertLedgerAppendOnly } from './ledger-append-only.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

/* 38R·39R 동결 원장 — 2026-12-27(P0-A2)부터는 과거 행 불변(append-only)로 잠근다.
 *  봉인·관측 추가는 허용하고, 기준선 사본(tests/fixtures/ledger-baseline.json)의 행을 바꾸거나 지우면 실패한다. */
const FROZEN = {
  'data/r39-kr-c1-shadow-baseline.json': BASELINE_HASHES['data/r39-kr-c1-shadow-baseline.json'],
};

/* 1번 탭 실전 엔진(legacy-excel) 출력 — 수정 전 값으로 고정한다. */
const TAB1_GOLDEN_SHA = 'fce4dadfbe41692ba30b4c930a2bae74a5f001b6089260be0352c3a8383164ec';

/** 판정 시험용 최소 행 — 게이트는 실제 함수로 계산한다(39R 테스트와 같은 구성). */
function makeRow({ c1 = {}, l0 = {}, w1 = {}, crisis = true } = {}) {
  const row = {
    date: '2029-12-31',
    c1: { cagr: 6.0, mdd: -18.0, calmar: 0.33, worst36: { pct: -8.0 }, underwater: { months: 20 }, ...c1 },
    l0: { cagr: 6.1, mdd: -30.0, calmar: 0.2, worst36: { pct: -9.0 }, ...l0 },
    w1: { cagr: 5.0, mdd: -20.0, calmar: 0.25, ...w1 },
    dataIntegrity: { clean: true, missingDays: 0, consecutiveMissingMax: 0 },
    crisis: { exists: crisis, mdd: -18.0, thresholdPct: CRISIS_MDD_PCT },
  };
  row.gates = r39GateSummary(row);
  return row;
}

/* ------------------------------------------------------------------ *
 * ① O0 중복·월말 지연 — 원천 마지막 거래일 검증 전 pending
 * ------------------------------------------------------------------ */

test('40R ① O0 — 거래소 달력의 마지막 세션이 확인되기 전에는 관측을 기록하지 않는다(pending)', () => {
  /* 로드맵 90 0단계 — 판정 근거를 '원천이 보여 준 마지막 거래일'에서 **거래소 공식 달력(버전)** 으로 바꿨다.
   *  XNYS 2026-12 의 마지막 세션은 12/31(목, 정상 거래일)이다. */
  const cal = loadCalendar({}).calendar;
  const late = ['2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28', '2026-12-29', '2026-12-30', '2027-01-04', '2027-01-05'];
  assert.equal(lastWeekdayOfMonth('2026-12'), '2026-12-31', '달력상 마지막 평일');
  const resolved = resolveMonthEnds({ dates: late, after: late, anchorMonth: '2026-12', market: 'XNYS', calendar: cal, calendarVersion: '2026.1' });
  assert.deepEqual(resolved.observations, [], '달력의 마지막 세션 종가가 확인되기 전 관측 기록 금지');
  assert.ok(resolved.pending, 'pending 대기 상태를 남긴다');
  assert.equal(resolved.pending.month, '2026-12');
  assert.equal(resolved.pending.verification, 'session_missing');
  assert.match(resolved.pending.reason, /달력상 마지막 세션|미도착/);

  /* 섀도우 원장(39R C1)은 국내 시장(XKRX)으로 따로 검증한다 — 그 달력의 마지막 세션은 12/30 이다.
   *  12/29 까지만 있으면 아직 앵커가 아니다. */
  const krLate = ['2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28', '2026-12-29', '2027-01-04', '2027-01-05'];
  const shadow = r39ShadowDates(krLate);
  assert.deepEqual(shadow.observationDates, [], '12/29 까지만으로 12월을 확정하지 않는다');
  assert.equal(shadow.anchorDate, null);
  assert.equal(shadow.pendingMonths[0].month, '2026-12');
  assert.equal(r39ShadowDates(krLate.slice(0, 8).concat('2026-12-30')).anchorDate, '2026-12-30', '국내 달력의 마지막 세션 12/30 이 오면 확정');

  /* 12/31 이 늦게 도착하면 그때 앵커가 확정된다. */
  const fixed = [...late.slice(0, 9), '2026-12-31', '2027-01-04', '2027-01-05'];
  const after = resolveMonthEnds({ dates: fixed, after: fixed, anchorMonth: '2026-12', market: 'XNYS', calendar: cal, calendarVersion: '2026.1' });
  assert.deepEqual(after.observations.map((o) => o.date), ['2026-12-31']);
  assert.equal(after.observations[0].verification, 'calendar_exact');
  /* 대기 목록은 '아직 끝나지 않은 다음 달'(2027-01)만 가리킨다 — 2026-12 는 확정됐다. */
  assert.ok(!after.pending || after.pending.month !== '2026-12');

  /* '다음 달 자료가 3거래일 쌓였다'는 이유로 휴장을 추정하지 않는다(삭제된 규칙).
   *  XKRX 2026-12 의 마지막 세션은 달력상 12/30 이다 — 다음 달과 무관하게 12/30 이 오면 확정된다. */
  const krDates = ['2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28', '2026-12-29', '2026-12-30'];
  const kr = resolveMonthEnds({ dates: krDates, after: krDates, anchorMonth: '2026-12', market: 'XKRX', calendar: cal, calendarVersion: '2026.1' });
  assert.equal(kr.observations.length, 1);
  assert.equal(kr.observations[0].date, '2026-12-30');
  assert.equal(kr.observations[0].verification, 'calendar_exact', '달력의 마지막 세션과 일치 = 확정');
  /* 달력에 12/25(성탄절)가 있는데 원천에 그 날짜가 있으면 충돌 — 추정으로 확정하지 않는다. */
  const conflict = resolveMonthEnds({
    dates: [...krDates.slice(0, 6), '2026-12-25', ...krDates.slice(6)],
    after: [...krDates.slice(0, 6), '2026-12-25', ...krDates.slice(6)],
    anchorMonth: '2026-12', market: 'XKRX', calendar: cal, calendarVersion: '2026.1',
  });
  assert.deepEqual(conflict.observations, []);
  assert.equal(conflict.pending.verification, 'calendar_conflict');
  assert.equal(conflict.pending.blocked, true, '달력·원천 불일치는 사람 검토로 넘긴다');
  /* 달력이 없는 연도는 모호 → 대기. (v45에서 실제 달력에 2027 XKRX 휴장일 16일이 추가돼, 여기서는 그 해를 미확인으로 되돌린 사본으로 검사한다.) */
  const calNo2027 = JSON.parse(JSON.stringify(cal));
  calNo2027.exchanges.XKRX.years['2027'] = { complete: false, holidays: [] };
  const uncovered = resolveMonthEnds({ dates: ['2027-01-28', '2027-01-29'], after: ['2027-01-28', '2027-01-29'], anchorMonth: '2027-01', market: 'XKRX', calendar: calNo2027 });
  assert.deepEqual(uncovered.observations, []);
  assert.match(uncovered.pending.reason, /휴장일이 달력에 없다|대기/);
});

test('40R ①-b 중복 — 같은 원장·같은 YYYY-MM 이 두 번 기록되지 않는다', () => {
  const dates = ['2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-04'];
  const resolved = resolveMonthEnds({ dates, after: dates, anchorMonth: '2026-12', market: 'XNYS', calendar: loadCalendar({}).calendar });
  assert.equal(resolved.observations[0].date, '2026-12-31');
  /* 이미 12/30 으로 기록된 원장에 12/31 이 확인되면 — 새 행을 만들지 않고 충돌로 잡는다. */
  const conflicts = diagnoseRecordedMonths({
    ledgerId: '38R-kr-c1-shadow',
    observations: [{ observation: 0, month: '2026-12', date: '2026-12-30' }],
    resolved,
  });
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].key, '38R-kr-c1-shadow/2026-12');
  assert.equal(conflicts[0].recordedDate, '2026-12-30');
  assert.equal(conflicts[0].verifiedDate, '2026-12-31');
  assert.match(conflicts[0].message, /중복|불일치/);
  /* 같은 날짜로 이미 기록된 경우는 충돌이 아니다(멱등). */
  assert.equal(diagnoseRecordedMonths({
    ledgerId: '38R-kr-c1-shadow',
    observations: [{ observation: 0, month: '2026-12', date: '2026-12-31' }],
    resolved,
  }).length, 0);
});

/* ------------------------------------------------------------------ *
 * ② MDD 결측 통과 · 수중 미회복 A4 통과 차단
 * ------------------------------------------------------------------ */

test('40R ② MDD 결측은 0% 로 통과시키지 않는다 — A1 미검증', () => {
  const row = makeRow({ c1: { mdd: null } });
  const a1 = row.gates.gates.find((g) => g.id === 'A1');
  assert.equal(a1.pass, null, 'MDD 결측은 통과도 실패도 아니다(미검증)');
  assert.equal(a1.reason || a1.unverified, 'mdd_missing');
  assert.equal(row.gates.decidingPass, false, '미검증이 있으면 승격 후보가 아니다');
  assert.notEqual(r39DecidePromotion(60, row).decision, 'promotion_candidate');
  /* MDD 가 실제로 0 이면 통과다(값이 있는 0 과 결측은 다르다) */
  const zero = makeRow({ c1: { mdd: 0 } });
  assert.equal(zero.gates.gates.find((g) => g.id === 'A1').pass, true);
});

test('40R ② 수중 미회복(진행 중)은 완료 구간처럼 계산하지 않는다 — A4 미검증(우측 검열)', () => {
  /* 고점 1.40 → 판정일 1.20, 아직 회복 전(진행 중 40개월) */
  const monthly = [{ date: '2026-12-31', unitValue: 1.4 }];
  for (let i = 1; i <= 40; i += 1) {
    const d = new Date(Date.UTC(2027, 0, 31));
    d.setUTCMonth(d.getUTCMonth() + i - 1);
    monthly.push({ date: d.toISOString().slice(0, 10), unitValue: 1.4 - (0.2 * i) / 40 });
  }
  const uw = r39LongestUnderwater(monthly);
  assert.equal(uw.ongoing, true, '마지막 달이 아직 고점 미회복이면 진행 중(우측 검열)');
  assert.ok(uw.months > 30);

  const row = makeRow({ c1: { underwater: uw } });
  const a4 = row.gates.gates.find((g) => g.id === 'A4');
  assert.equal(a4.pass, null, '진행 중 수중은 A4 통과로 계산하지 않는다');
  assert.equal(row.gates.decidingPass, false);
  assert.notEqual(r39DecidePromotion(60, row).decision, 'promotion_candidate');
  assert.match(r39DecidePromotion(60, row).verdict + r39DecidePromotion(60, row).note, /미검증|우측 검열/);

  /* 회복해서 완료된 구간이면 종전대로 판정한다 */
  const done = [{ date: '2026-12-31', unitValue: 1.4 }];
  for (let i = 1; i <= 40; i += 1) {
    const d = new Date(Date.UTC(2027, 0, 31));
    d.setUTCMonth(d.getUTCMonth() + i - 1);
    done.push({ date: d.toISOString().slice(0, 10), unitValue: 1.2 });
  }
  done.push({ date: '2030-06-30', unitValue: 1.45 });
  const uwDone = r39LongestUnderwater(done);
  assert.equal(uwDone.ongoing, false);
  assert.equal(makeRow({ c1: { underwater: uwDone } }).gates.gates.find((g) => g.id === 'A4').pass, true);
  /* 기간 연장으로 우회하지 않는다 — 60개월 판정 창은 그대로 */
  assert.equal(CHECKPOINTS.final, 60);
  assert.equal(CHECKPOINTS.maxObservationMonths, 60);
});

/* ------------------------------------------------------------------ *
 * ③ 36개월 판정 계약 — 중간 안전성 점검(승격 판정 아님)
 * ------------------------------------------------------------------ */

test('40R ③ 36개월은 안전성 점검 — 승격 후보·종결 없음, 60개월까지 기록', () => {
  const pass36 = makeRow({ crisis: true }); /* 게이트 전부 통과 + 위기 존재 */
  assert.equal(pass36.gates.decidingPass, true, '전제: 36개월에 게이트는 전부 통과한다');
  const d36 = r39DecidePromotion(36, pass36);
  assert.equal(d36.decision, 'interim_safety_only');
  assert.equal(d36.promotionJudgment, false, '36개월에 승격 판정을 하지 않는다');
  assert.match(d36.verdict, /안전성 점검/);
  assert.match(d36.note, /승격 판정 아님|승격 아님/);
  assert.equal(r39TerminalOutcome(d36), null, '36개월에는 원장을 종결하지 않는다(37개월 기록 계속)');
  assert.equal(r39TerminalOutcome(r39DecidePromotion(37, pass36)), null);
  /* 60개월 최종에서만 승격 후보·종결이 나온다 */
  const d60 = r39DecidePromotion(60, pass36);
  assert.equal(d60.decision, 'promotion_candidate');
  assert.equal(d60.promotionJudgment, true);
  assert.equal(r39TerminalOutcome(d60), 'promotion_candidate');
  assert.equal(r39TerminalOutcome(r39DecidePromotion(60, makeRow({ c1: { calmar: 0.2 }, l0: { calmar: 0.25 } }))), 'closed_failed');
  assert.equal(r39TerminalOutcome(r39DecidePromotion(60, makeRow({ crisis: false }))), 'closed_no_crisis');
});

/* ------------------------------------------------------------------ *
 * ④ 결측 보류 → 복구 멱등성
 * ------------------------------------------------------------------ */

test('40R ④ 보류(held)는 확정과 분리하고, 복구 후 그 달 확정 1건·추가 확정 0건', () => {
  const resolved = { observations: [{ month: '2027-01', date: '2027-01-29', verification: 'exact' }], pending: null };
  /* 1) 보류만 있는 원장 → 그 달을 한 번 확정한다 */
  const heldLog = { observations: [], heldAttempts: [{ month: '2027-01', date: '2027-01-29', reason: '결측 — 관측 보류' }] };
  const first = r39MonthsToRecord(resolved, heldLog);
  assert.deepEqual(first.map((o) => o.month), ['2027-01']);
  /* 2) 이미 확정된 달은 다시 확정하지 않는다(추가 확정 0건) */
  const confirmedLog = { observations: [{ observation: 1, month: '2027-01', date: '2027-01-29' }], heldAttempts: heldLog.heldAttempts };
  assert.deepEqual(r39MonthsToRecord(resolved, confirmedLog), []);
  /* 3) 보류는 확정 관측으로 세지 않는다 — 관측 수 계산에서 빠진다 */
  const obs = r39MonthsToRecord({ observations: [{ month: '2027-02', date: '2027-02-26', verification: 'exact' }] }, { observations: first, heldAttempts: heldLog.heldAttempts });
  assert.deepEqual(obs.map((o) => o.month), ['2027-02']);
});

/* ------------------------------------------------------------------ *
 * ⑤ 경기 P0-2 — 약함·물가충돌·결측은 확정을 막는다
 * ------------------------------------------------------------------ */

const R = (m, rawSeason, strength, extra = {}) => ({ m, rawSeason, strength, inflationConflict: false, ...extra });

test('40R ⑤ P0-2 봄 확정 → CPI/PCE 충돌 겨울 후보 2개월 → 봄 유지', () => {
  const rows = [R('2026-01', 'spring', 'strong'), R('2026-02', 'spring', 'strong'),
    R('2026-03', 'winter', 'weak', { inflationConflict: true }), R('2026-04', 'winter', 'weak', { inflationConflict: true })];
  const out = confirmSeasons(rows);
  assert.equal(out[1].season, 'spring');
  assert.equal(out[3].season, 'spring', '약함·충돌 2개월은 국면을 확정하지 않는다');
  assert.equal(out[3].candidate, 'winter', '후보는 보여 준다');
  assert.equal(out[3].status, 'weak');
});

test('40R ⑤ P0-2 유효 겨울 → 결측 → 유효 겨울 은 연속이 아니다', () => {
  const rows = [R('2026-01', 'spring', 'strong'), R('2026-02', 'spring', 'strong'),
    R('2026-03', 'winter', 'strong'), R('2026-04', null, null), R('2026-05', 'winter', 'strong')];
  const out = confirmSeasons(rows);
  assert.equal(out[2].streak, 1);
  assert.equal(out[3].streak, 0, '결측은 확정에 필요한 연속 기록을 끊는다');
  assert.equal(out[4].streak, 1);
  assert.equal(out[4].season, 'spring', '결측 뒤 1개월만으로는 확정하지 않는다');
  /* 다음 달까지 유효 겨울이 이어질 때만 겨울 확정 */
  const more = confirmSeasons([...rows, R('2026-06', 'winter', 'strong')]);
  assert.equal(more.at(-1).season, 'winter');
  assert.equal(more.at(-1).status, 'confirmed');
});

test('40R ⑤ P0-2 확정이 없으면 미확정으로 둔다', () => {
  const out = confirmSeasons([R('2026-01', 'summer', 'weak'), R('2026-02', 'summer', 'weak'), R('2026-03', 'summer', 'weak')]);
  assert.equal(out.at(-1).season, null);
  assert.equal(out.at(-1).status, 'weak');
  assert.equal(confirmSeasons([R('2026-01', 'summer', 'strong'), R('2026-02', 'summer', 'strong')]).at(-1).season, 'summer');
});

/* ------------------------------------------------------------------ *
 * ⑥ 경기 P0-3 — 선행 단독은 제한적 참고
 * ------------------------------------------------------------------ */

test('40R ⑥ P0-3 수출 결측(선행 단독)은 제한적 참고로 강등하고 신규 확정을 막는다', () => {
  const kr = classifySides([
    { m: '2026-09', g: 2.0, i: 0.9, r: 0.2, nfci: null, pivot: false, exportAxisExcluded: true },
    { m: '2026-10', g: 2.653, i: 0.953, r: 0.343, nfci: null, pivot: false, exportAxisExcluded: true },
  ]);
  assert.equal(kr[1].limitedReference, true, '선행 단독 = 제한적 참고');
  assert.equal(kr[1].confirmable, false);
  assert.equal(kr[1].strength, 'weak', '강한 값처럼 보여도 확정 강도로 쓰지 않는다');
  const out = confirmSeasons(kr);
  assert.equal(out.at(-1).season, null, '선행 단독만으로 새 확장 국면을 확정하지 않는다');
  /* 수출이 정상으로 돌아오면 다시 확정 대상이 된다 */
  const ok = classifySides([
    { m: '2026-11', g: 2.0, i: 0.9, r: 0.2, nfci: null, pivot: false, exportAxisExcluded: false },
  ]);
  assert.equal(ok[0].limitedReference, false);
  assert.equal(ok[0].confirmable, true);
});

/* ------------------------------------------------------------------ *
 * ⑦ 경기 P0-1 — 별도 필드 강제 · 비경계일 침체 표기 금지
 * ------------------------------------------------------------------ */

test('40R ⑦ P0-1 확정·후보·기준월·유사도를 별도 필드로 넘긴다', () => {
  const rows = confirmSeasons(classifySides([
    { m: '2026-09', g: 0.5, i: 0.9, r: 1.6, nfci: -0.4, pivot: false },
    { m: '2026-10', g: 0.5, i: 0.9, r: 1.6, nfci: -0.4, pivot: false },
    { m: '2026-11', g: -0.4, i: -0.5, r: 1.6, nfci: -0.4, pivot: false },
  ]));
  const s = summarize(rows, { label: '미국' });
  const d = s.display;
  assert.ok(d, 'summarize.display 필수');
  assert.equal(d.confirmedSeason, 'summer', '확정 국면');
  assert.equal(d.candidateSeason, 'winter', '이번 달 후보');
  assert.equal(d.baseMonth, '2026-11', '기준월');
  assert.deepEqual(Object.keys(d.similarity).sort(), ['autumn', 'spring', 'summer', 'winter'], '유사도 4계절');
  assert.ok(Math.abs(Object.values(d.similarity).reduce((a, b) => a + b, 0) - 100) < 0.2);
  assert.equal(d.similarityLabel, '유사도');
  assert.equal(d.similarityIsProbability, false);
  assert.equal(d.officialRecessionJudgment, false, '4계절은 공식 경기침체 판정이 아니다');
  assert.notEqual(d.confirmedSeason, d.candidateSeason, '확정과 후보를 하나의 현재 국면으로 합치지 않는다');
});

test('40R ⑦ P0-1 비경계일에는 Recession/침체를 노출하지 않는다', () => {
  assert.notEqual(SEASONS.winter.en, 'Recession');
  assert.notEqual(SEASONS.winter.grade, '침체');
  assert.ok(!/Recession/.test(SEASONS.winter.phase), SEASONS.winter.phase);
  const rows = confirmSeasons(classifySides([
    { m: '2026-09', g: -0.6, i: -0.5, r: 1.6, nfci: -0.4, pivot: false },
    { m: '2026-10', g: -0.6, i: -0.5, r: 1.6, nfci: -0.4, pivot: false },
  ]));
  const s = summarize(rows, { label: '미국' });
  assert.equal(s.season, 'winter');
  /* 표시값 자체에 'Recession·침체'가 없어야 한다(필드 이름 confirmedIsOfficialRecession 은 판정 플래그다). */
  for (const v of [s.label, s.en, s.grade, s.phase, s.display.confirmedLabel, s.display.candidateLabel]) {
    assert.ok(!/Recession/.test(String(v)), `표시값에 Recession: ${v}`);
    assert.ok(!/침체/.test(String(v)), `표시값에 침체: ${v}`);
  }
  assert.equal(s.display.officialRecessionJudgment, false);
  assert.match(s.display.scopeNote, /공식 경기침체\(NBER\) 판정이 아닙니다/);
  /* 화면 코드도 비경계일 영문명으로 Recession 을 쓰지 않는다 */
  const app = fs.readFileSync(path.join(ROOT, 'app', 'app.js'), 'utf8');
  assert.ok(!/en: 'Recession'/.test(app), 'app.js 겨울 영문명');
});

/* ------------------------------------------------------------------ *
 * ⑧ 불변성 — 1번 탭 diff 0 · 동결 원장 SHA-256
 * ------------------------------------------------------------------ */

test('40R ⑧ 불변성 — 1번 탭 실전 엔진·비중·주문 diff 0', () => {
  const out = {};
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const m = runModel(excelInput(id));
    out[id] = {
      regime: { key: m.regime.key, label: m.regime.label, second: m.regime.second?.key ?? m.regime.second?.label ?? null, fitness: m.regime.fitness, gapPoints: m.regime.gapPoints },
      gates: (m.gates.rows || []).map((r) => ({ etf: r.etf ?? r.symbol, role: r.role, basePct: r.basePct, adjPct: r.adjPct, finalPct: r.finalPct })),
      risk: { pass: m.risk.pass, checks: (m.risk.checks || []).map((c) => ({ id: c.id, pass: c.pass, value: c.value })) },
      decision: m.decision,
    };
  }
  const h = crypto.createHash('sha256').update(JSON.stringify(out)).digest('hex');
  assert.equal(h, TAB1_GOLDEN_SHA, '1번 탭 실전 엔진·비중·주문이 바뀌었다(불변 원칙 위반)');
});

test('40R ⑧ 불변성 — 36R·39R 원장 과거 행 불변(append-only) · 38R 잠금 기준선 SHA-256', () => {
  for (const [rel, want] of Object.entries(FROZEN)) {
    assert.equal(sha256(path.join(ROOT, rel)), want, `${rel} 해시가 바뀌었다(동결 위반)`);
  }
  for (const rel of LEDGER_FILES) assertLedgerAppendOnly(assert, rel);
  const log39 = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'r39-kr-c1-shadow-log.json'), 'utf8'));
  /* 봉인·관측 추가는 허용하고, 아직 종결·평가·실전 교체는 없어야 한다. */
  assert.ok(Number(log39.observationCount) >= 0);
  assert.deepEqual(log39.evaluations, [], '평가 0건(36개월 전)');
  assert.equal(log39.final, null);
  assert.equal(log39.operationalStatus.liveReplacementApproved, false);
  /* 36개월 계약 문구는 원장에 이미 '안전성 점검'으로 고정돼 있다(코드·테스트를 여기에 맞춘다) */
  assert.match(log39.thresholds.checkpoints.safetyCheckNote, /안전성 점검\(승격 심사 아님\)/);
  assert.match(log39.thresholds.checkpoints.a4RightCensoring, /승격 요건 미충족\(승격 불가\)/);
  assert.equal(LIMITS.A1, 40);
});
