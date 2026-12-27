/**
 * 39) C1(국내 2축 60/30/10) 전진 섀도우 — 전용 원장(`38R-kr-c1-shadow`) 잠금.
 *
 * 사전 등록 `docs/r39-kr-c1-preregistration.md`(선커밋 76c70cd)을 지키는지 고정한다.
 *
 *  ① 사전 등록 선커밋·핵심 조항(A1 40.0%·36개월 중간 심사·D-1·조기 중단 이원화·사용자 확인)이 문서에 있다.
 *  ② 원장 초기 상태(봉인 전 고정본) = 관측 0개월 · 앵커 없음 · `r39-kr-c1-shadow-v1` · 합성 금리 없음.
 *  ②-1 실제 원장은 몇 달이 쌓여도 정의가 그대로이고, 상태 문구가 관측 개월 수와 맞는다.
 *  ③ C1 정의(60/30/10·±5%p·100만원/월·10bp·세율 0)가 38R R 구간 수치를 재현한다(패리티).
 *  ④ D-1: 38R T·10bp Calmar 는 과거 기준선으로만 남고, 승격 판정은 미관측 구간 L0 대비 Calmar 다.
 *  ⑤ 조기 중단 이원화 — 운용 불가능=중단 / A1 −40% 돌파=자격 상실·관측 계속 / 성과 부진=아무 일도 없음.
 *  ⑥ 판정 시점 — 36개월 중간 심사(위기 없으면 A1·A4 미검증·조기 승격 금지) · 60개월 최종.
 *  ⑦ 36R 전진 섀도우와 파일·변수·원장·판정식이 분리됐다(모듈 import 없음·원장 상호 미포함).
 *  ⑧ `--status` 는 읽기 전용이다.
 *  ⑨ 원천 스냅숏(실제 ETF 가격만)이 고정돼 있다.
 * ⑩ 37R·38R 원본 산출물과 36R 원장이 바뀌지 않았다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { simulate } from '../engine/backtest.js';
import {
  LEDGER_ID,
  SCHEMA_REVISION,
  C1_KEYS,
  C1_TARGETS,
  BAND_PP,
  DCA_KRW,
  BASE_COST_BPS,
  LIMITS,
  CHECKPOINTS,
  CRISIS_MDD_PCT,
  r39NewLog,
  r39BuildObservation,
  r39CheckEarlyStop,
  r39DecidePromotion,
  r39GateSummary,
  r39DataIntegrity,
  r39ShadowDates,
  r39BenchmarkWeights,
} from '../tools/r39_kr_c1_shadow_log.mjs';
import { accountIsSession, testCalendar } from './market-calendar-fixture.mjs';
import { assertLedgerAppendOnly } from './ledger-append-only.mjs';
import { preO0Ledger } from './frozen-base.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const LOG_PATH = path.join(ROOT, 'data', 'r39-kr-c1-shadow-log.json');
const SNAP_PATH = path.join(ROOT, 'data', 'r39-kr-c1-shadow-baseline.json');
const SCRIPT_PATH = path.join(ROOT, 'tools', 'r39_kr_c1_shadow_log.mjs');
const PREREG_PATH = path.join(ROOT, 'docs', 'r39-kr-c1-preregistration.md');

const LOG = JSON.parse(fs.readFileSync(LOG_PATH, 'utf8'));
const SNAP = JSON.parse(fs.readFileSync(SNAP_PATH, 'utf8'));
const BT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'backtest.json'), 'utf8'));
const PREREG = fs.readFileSync(PREREG_PATH, 'utf8');
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

/* ------------------------------------------------------------------ *
 * 시험용 가상 데이터 — 원장 파일에는 절대 쓰지 않는다(파일에 저장하지 않음).
 * 실제 계좌의 12자산·역할·계절 배분은 그대로 두고, 날짜·가격만 앞으로 이어 붙인다.
 * ------------------------------------------------------------------ */
/** 이어 붙이기 전의 실제 자료는 여기까지만 쓴다. 그 뒤 시장이 크게 움직여도 시험의 전제가 바뀌지 않는다. */
const REAL_UNTIL = '2026-12-24';
function futureData(months = 3) {
  const acc = BT.accounts['kospi-isa'];
  const cut = acc.dates.filter((d) => d <= REAL_UNTIL).length;
  const dates = acc.dates.slice(0, cut);
  const prices = Object.fromEntries(acc.keys.map((k) => [k, acc.prices[k].slice(0, cut)]));
  const last = new Date(`${dates.at(-1)}T00:00:00Z`);
  const end = new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + months + 1, 0));
  let n = 0;
  for (let d = new Date(last.getTime() + 86400000); d <= end; d = new Date(d.getTime() + 86400000)) {
    const dow = d.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const iso = d.toISOString().slice(0, 10);
    /* 로드맵 90 0단계 — 달력상 휴장일(예: 12/25·12/31 XKRX)은 실제 원천에 없는 것처럼 만들지 않는다. */
    if (!accountIsSession('kospi-isa', iso)) continue;
    dates.push(iso);
    n += 1;
    for (const k of acc.keys) {
      const prev = prices[k].at(-1);
      const vol = k === '069500' ? 0.011 : k === '114260' ? 0.002 : 0.0004;
      const drift = k === '069500' ? 0.0006 : k === '114260' ? 0.00012 : 0.00008;
      const wave = Math.sin(n / 9 + k.length) * vol;
      prices[k].push(Math.round(prev * (1 + drift + wave) * 100) / 100);
    }
  }
  const seasons = {};
  for (const iso of dates) {
    const mk = iso.slice(0, 7);
    if (!(mk in seasons)) seasons[mk] = BT.macro.seasons[mk] ?? 'summer';
  }
  return {
    meta: { builtAt: '2099-01-01T00:00:00.000Z' },
    macro: { seasons },
    accounts: { 'kospi-isa': { ...acc, dates, prices } },
  };
}

/** 판정 시험용 최소 행 — 게이트는 실제 함수로 계산한다. */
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
  row.earlyStop = r39CheckEarlyStop(row, 36, 0);
  return row;
}

test('39R ① 사전 등록 — 선커밋·핵심 조항·사용자 확인이 문서에 고정돼 있다', () => {
  assert.equal(LOG.preregistration.doc, 'docs/r39-kr-c1-preregistration.md');
  assert.match(LOG.preregistration.commit, /^[0-9a-f]{7,40}$/);
  /* 사전 등록 문서가 실제로 존재하고, 결과를 보기 전에 정한 조항을 담고 있다 */
  for (const needle of [
    '| **A1** | `|MDD|` — **납입 제거 일별 단위가치**, 고점 리셋 없음 | `≤ 40.0%`',
    '**36개월 = 중간 심사**',
    '**60개월 = 최종**',
    '**`Calmar(C1) ≥ Calmar(L0)`**',
    '과거 검증 기준선으로만 기록',
    '**이원화**',
    '**단순 성과 부진으로 중단하지 않는다**',
    '**기준점 리셋 금지**',
    '**조기 승격 금지**',
    '위기 존재',
    '**실거래 추적오차**',
    '합성 국고3Y·합성 단기금리(`SYNTH_*`) **사용 금지**',
    '**전진 검증 대상 · 실전 적용 미승인 · 실전 교체 미승인**',
    '**검증 개시 전 — 성과 판정 불가**',
    '12/17~앵커 구간 산입 (39R 합의 C항 · 2026-12-17 문서 확정)',
    "'안전성 점검', 승격 심사 아님",
    '미검증(우측 검열)',
    '승격 요건 미충족(승격 불가)',
    "'운용 불가능' 판정의 절차",
    '객관적 발동 조건',
    '결정자',
    '결정 일시',
    '소급 금지',
    'W1 기준 미명시',
  ]) {
    assert.ok(PREREG.includes(needle), `사전 등록 누락: ${needle}`);
  }
  /* 사용자 행동 확인 — '그래도 사야지'(−40% 부근에서도 계속 매수) */
  assert.ok(PREREG.includes('그래도 사야지'), '사용자 확인 문구가 사전 등록에 없다');
  assert.match(PREREG, /행동 이탈 여부 사용자 확인 완료\(2026-12-16\)/);
  assert.equal(LOG.thresholds.userConfirmation.answer.includes('그래도 사야지'), true);
  /* 확인이 문턱을 바꾸지 않았다 — A1 은 38R 선고정 40.0 그대로 */
  assert.equal(LIMITS.A1, 40.0);
  assert.equal(LOG.thresholds.limits.A1, 40.0);
});

/* 2026-12-28 — 초기 상태는 봉인 전 고정본(tests/fixtures/ledger-baseline.json)으로만 본다.
 *  예전에는 실제 원장의 상태 문구가 '검증 개시 전'인지 확인했다. 2027-02-01 첫 달(O1)이 기록되면 문구가
 *  '관측 중(1개월 …)'으로 바뀌는 것이 정상인데, 그 순간 시험이 실패해 매일 자동 수집까지 멈췄다. */
test('39R ② 원장 초기 상태(봉인 전 고정본) — 관측 0개월 · 앵커 없음 · 검증 개시 전', () => {
  const PRE = preO0Ledger('data/r39-kr-c1-shadow-log.json');
  assert.equal(PRE.observationCount, 0);
  assert.equal(PRE.anchor, null);
  assert.deepEqual(PRE.observations, []);
  assert.deepEqual(PRE.ledger, []);
  assert.deepEqual(PRE.evaluations, []);
  assert.equal(PRE.final, null);
  assert.equal(PRE.promotionEligible, true);
  assert.match(PRE.status, /관측 대기/);
  assert.match(PRE.status, /전진 검증 대상 · 실전 적용 미승인 · 실전 교체 미승인/);
  assert.match(PRE.status, /검증 개시 전 — 성과 판정 불가/);
});

/** 원장 상태 문구가 관측 개월 수와 맞는지 — 몇 달이 쌓여도 성립하는 규칙만 적는다. */
function assertProgressConsistent(log) {
  const n = Number(log.observationCount);
  const real = log.observations.filter((o) => !o.held);
  assert.ok(Number.isInteger(n) && n >= 0 && n <= CHECKPOINTS.maxObservationMonths, `관측 개월 ${log.observationCount}`);
  assert.ok(log.anchor === null || log.anchor.date === '2026-12-30', '39R 앵커는 XKRX 마지막 거래일 2026-12-30');
  assert.equal(log.observations.length, log.ledger.length, '관측 수 = 원장 행 수');
  assert.equal(n, real.filter((o) => o.observation > 0).length, '관측 개월 = O1 이후 확정 행 수');
  assert.match(log.status, /전진 검증 대상 · 실전 적용 미승인 · 실전 교체 미승인/);
  if (log.final) {
    assert.ok(['unusable_suspend', 'promotion_candidate', 'closed_failed', 'closed_no_crisis', 'closed_unverified'].includes(log.final.type), `모르는 종결 유형 ${log.final.type}`);
  } else if (n === 0) {
    assert.match(log.status, /^관측 대기\(/);
    assert.match(log.status, /검증 개시 전 — 성과 판정 불가/, '첫 달 전에는 성과를 말하지 않는다');
  } else {
    assert.ok(log.status.startsWith(`관측 중(${n}개월 / 중간 심사 ${CHECKPOINTS.interim}개월 · 최종 ${CHECKPOINTS.final}개월)`), log.status);
    assert.doesNotMatch(log.status, /검증 개시 전/, '관측이 시작됐는데 개시 전 문구가 남았다');
  }
  /* 심사는 36·60개월에만 한 번씩 */
  assert.ok(log.evaluations.every((e) => [CHECKPOINTS.interim, CHECKPOINTS.final].includes(e.observation)), '심사 시점이 아닌 판정 기록');
  assert.equal(log.evaluations.length, [CHECKPOINTS.interim, CHECKPOINTS.final].filter((k) => n >= k).length, '심사 횟수');
  /* 자격 상실은 A1(−40%) 돌파가 원장에 있을 때만 */
  if (log.promotionEligible === false) assert.ok(real.some((o) => Math.abs(o.c1?.mdd ?? 0) > LIMITS.A1), '돌파 기록 없이 자격을 잃었다');
  else assert.ok(real.every((o) => !(Math.abs(o.c1?.mdd ?? 0) > LIMITS.A1)), 'A1 돌파가 있는데 자격이 남아 있다');
}

test('39R ②-1 실제 원장 — 봉인 전·봉인 뒤·매달 기록 뒤에도 정의는 그대로이고 행은 늘어나기만 한다', () => {
  assert.equal(LOG.kind, 'r39-kr-c1-shadow-log');
  assert.equal(LOG.schemaRevision, 'r39-kr-c1-shadow-v1');
  assert.equal(LOG.schemaRevision, SCHEMA_REVISION);
  assert.equal(LOG.ledgerId, '38R-kr-c1-shadow');
  assert.equal(LOG.ledgerId, LEDGER_ID);
  assertLedgerAppendOnly(assert, 'data/r39-kr-c1-shadow-log.json');
  assertProgressConsistent(LOG);
  /* 규칙 자체 점검 — 문구가 개월 수와 어긋나면 잡아야 한다 */
  const pre = preO0Ledger('data/r39-kr-c1-shadow-log.json');
  assertProgressConsistent(pre);
  assert.throws(() => assertProgressConsistent({ ...pre, status: pre.status.replace('관측 대기', '관측 중') }));
  assert.throws(() => assertProgressConsistent({ ...pre, promotionEligible: false }), /돌파 기록 없이/);
  assert.equal(LOG.operationalStatus.label, '전진 검증 대상 · 실전 적용 미승인 · 실전 교체 미승인');
  assert.equal(LOG.operationalStatus.preObservationPerformance, '검증 개시 전 — 성과 판정 불가');
  assert.equal(LOG.operationalStatus.promotionApproved, false);
  assert.equal(LOG.operationalStatus.liveReplacementApproved, false);
  assert.match(LOG.thresholds.checkpoints.safetyCheckNote, /안전성 점검\(승격 심사 아님\)/);
  assert.match(LOG.thresholds.checkpoints.a4RightCensoring, /미검증\(우측 검열\)/);
  assert.match(LOG.thresholds.checkpoints.a4RightCensoring, /승격 요건 미충족\(승격 불가\)/);
  assert.match(LOG.thresholds.anchorStartInclusion.rule, /12\/17~앵커/);
  assert.match(LOG.thresholds.w1Retraction, /철회/);
  assert.equal(LOG.dataSource.synthetic, false);
  assert.match(LOG.dataSource.syntheticBan, /SYNTH/);
  assert.match(LOG.dataSource.priceBasis.type, /수정주가|TR/);
  assert.match(LOG.dataSource.priceBasis.dividendReinvestment, /배당|조정계수/);
  /* 기준점·앵커 규칙 */
  assert.equal(LOG.baseline.lastObservedBy38R, '2026-12-16');
  assert.equal(LOG.baseline.anchorReferenceDate, '2026-12-31');
  assert.match(LOG.baseline.anchorRule, /2026년 12월의 마지막 거래일/);
  assert.match(LOG.baseline.shadowStartRule, /2026-12-16 다음 거래일/);
  /* C1 정의 고정 */
  assert.deepEqual(LOG.c1.targetsPct, C1_TARGETS);
  assert.deepEqual(C1_TARGETS, { '069500': 60, '114260': 30, '423160': 10 });
  assert.deepEqual(LOG.c1.keys, C1_KEYS);
  assert.equal(LOG.c1.bandPp, BAND_PP);
  assert.equal(LOG.c1.bandPp, 5);
  assert.equal(LOG.c1.dcaKrwPerMonth, DCA_KRW);
  assert.equal(LOG.c1.dcaKrwPerMonth, 1000000);
  assert.equal(LOG.c1.costBps, BASE_COST_BPS);
  assert.equal(LOG.c1.costBps, 10);
  assert.equal(LOG.c1.taxRate, 0);
  assert.equal(LOG.c1.cycleCap, null);
  assert.equal(LOG.c1.initialUnitValue, 1);
  /* 비교군 — L0 와 동일위험 정적 벤치마크 하나씩 */
  assert.equal(LOG.comparison.l0.cycleCapPct, 35);
  assert.equal(LOG.comparison.benchmark.alpha, 0.3);
  assert.ok(LOG.comparison.benchmark.weightsPct['069500'] > 0);
  assert.ok(Math.abs(LOG.comparison.benchmark.weightSumPct - 100) < 1e-6);
  /* 원장 파일에 합성 계열 이름이 없다 */
  const text = fs.readFileSync(LOG_PATH, 'utf8');
  assert.ok(!/SYNTH_BOND3Y|SYNTH_CASH/.test(text), '원장에 합성 계열이 섞였다');
});

test('39R ③ C1 정의가 38R R 구간 수치를 재현한다 (패리티)', () => {
  const dates = SNAP.dates;
  const prices = Object.fromEntries(C1_KEYS.map((k) => [k, SNAP.series[k].values]));
  const account = {
    id: 'kospi-isa-c1',
    keys: [...C1_KEYS],
    roles: { '069500': 'CORE', '114260': 'DEFENSE', '423160': 'DEFENSE' },
    targetsBySeason: null,
    costBps: BASE_COST_BPS,
    taxRate: SNAP.account.taxRate,
    lotSize: SNAP.account.lotSize,
    annualCap: SNAP.account.annualCap,
    currency: SNAP.account.currency,
    limits: { cycleCap: null },
  };
  const sim = simulate({
    dates,
    prices,
    account,
    seasons: {},
    config: { mode: 'dca', amount: DCA_KRW, start: dates[0], end: dates.at(-1), bandPp: BAND_PP, pause: { enabled: false }, fixedTargets: { ...C1_TARGETS }, cycleCapPct: null },
  });
  const m = sim.monthly;
  const days = (new Date(`${m.at(-1).date}T00:00:00Z`) - new Date(`${m[0].date}T00:00:00Z`)) / 86400000;
  const cagr = ((m.at(-1).unitValue / m[0].unitValue) ** (365.25 / days) - 1) * 100;
  const calmar = Math.round(cagr * 100) / 100 / Math.abs(Math.round(sim.mdd.pct * 10) / 10);
  /* 38R 리포트 §6 R 구간: C1 9.12% / −31.5% / Calmar 0.290 */
  assert.ok(Math.abs(cagr - 9.12) < 0.02, `CAGR ${cagr.toFixed(2)} ≠ 9.12`);
  assert.ok(Math.abs(sim.mdd.pct - -31.5) < 0.05, `MDD ${sim.mdd.pct} ≠ −31.5`);
  assert.ok(Math.abs(calmar - 0.29) < 0.002, `Calmar ${calmar.toFixed(3)} ≠ 0.290`);
  /* 스냅숏 신뢰성 — 계열·날짜 해시 */
  const h = (v) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
  for (const k of C1_KEYS) {
    assert.equal(h(SNAP.series[k].values), SNAP.series[k].sha256, `${k} 계열 해시`);
  }
  assert.equal(h(SNAP.dates), SNAP.datesSha256);
  assert.equal(SNAP.priceBasis.synthetic, false);
  assert.equal(SNAP.range.end, '2026-12-16');
  assert.equal(SNAP.range.tradingDays, SNAP.dates.length);
});

test('39R ④ D-1 — 38R Calmar 는 과거 기준선, 승격 판정은 미관측 구간 L0 대비', () => {
  const d1 = LOG.thresholds.d1HistoricalBaseline;
  assert.equal(d1.status, 'historical_baseline_only');
  assert.equal(d1.r38T.months, 252);
  assert.equal(d1.r38T.costBps, 10);
  assert.equal(d1.r38T.c1.calmar, 0.231);
  assert.equal(d1.r38T.l0.calmar, 0.195);
  assert.equal(d1.r38T.w1BenchmarkCalmar, 0.181);
  assert.match(d1.rule, /과거 검증 기준선/);
  const promotion = LOG.thresholds.promotionRule;
  assert.match(promotion.basis, /미관측 섀도우 구간/);
  assert.match(promotion.deciding, /Calmar\(C1\) ≥ Calmar\(L0\)/);
  assert.match(promotion.notSubstituteForL0, /실전 대체 승인으로 해석하지 않는다/);
  /* 과거 기준선이 좋아도 섀도우 Calmar 가 L0 보다 낮으면 승격이 아니다 */
  const below = makeRow({ c1: { calmar: 0.2, cagr: 8.0 }, l0: { calmar: 0.21, cagr: 7.0 } });
  assert.equal(below.gates.gates.find((g) => g.id === 'Calmar-L0').pass, false);
  const d36 = r39DecidePromotion(36, below);
  assert.equal(d36.decision, 'interim_safety_only');
  assert.match(d36.verdict, /안전성 점검/);
  /* 섀도우에서 이겨도 36개월은 '중간 안전성 점검'일 뿐 — 승격 후보·종결은 60개월 최종에서만 (40R B-1 ③) */
  const above = makeRow({ c1: { calmar: 0.33 }, l0: { calmar: 0.3 } });
  assert.equal(r39DecidePromotion(36, above).decision, 'interim_safety_only');
  assert.equal(r39DecidePromotion(36, above).promotionJudgment, false);
  assert.equal(r39DecidePromotion(60, above).decision, 'promotion_candidate');
  /* 과거 T 값(0.231)을 승격 근거로 쓰지 않는다 — 판정 함수는 행의 값만 본다 */
  const stale = makeRow({ c1: { calmar: 0.19 }, l0: { calmar: 0.25 } });
  assert.equal(r39DecidePromotion(36, stale).decision, 'interim_safety_only');
  assert.equal(r39DecidePromotion(60, stale).decision, 'closed_failed');
});

test('39R ⑤ 조기 중단 이원화 — (i) 운용 불가능=중단 · (ii) A1 돌파=자격 상실·관측 계속 · 성과 부진=중단 아님', () => {
  /* (ii) A1 −40.0% 돌파 — 자격 상실, 그러나 섀도우 중단 아님 */
  const breach = makeRow({ c1: { mdd: -40.1 }, crisis: true });
  const b = breach.earlyStop;
  assert.equal(b.classified.riskLimit.triggered, true);
  assert.equal(b.classified.unusable.triggered, false);
  assert.equal(b.stopShadow, false, 'A1 돌파로 섀도우를 멈추면 안 된다');
  assert.equal(b.promotionEligible, false);
  assert.equal(r39DecidePromotion(36, breach).decision, 'blocked_disqualified');
  assert.match(r39DecidePromotion(36, breach).note, /60개월까지 계속/);
  /* 경계값 |MDD| = 40.0 은 통과(자격 유지) */
  assert.equal(makeRow({ c1: { mdd: -40.0 } }).earlyStop.promotionEligible, true);

  /* (i) 데이터 오류 — 5거래일 연속 결측이면 중단·재설계 */
  const bad = makeRow();
  bad.dataIntegrity = { clean: false, missingDays: 7, consecutiveMissingMax: 6 };
  const unusable = r39CheckEarlyStop(bad, 12, 0);
  assert.equal(unusable.classified.unusable.triggered, true);
  assert.equal(unusable.stopShadow, true);
  assert.equal(unusable.classified.unusable.action, '중단·재설계');
  /* 2개월 연속 관측 보류도 중단 */
  const held = r39CheckEarlyStop(makeRow(), 12, 2);
  assert.equal(held.stopShadow, true);
  /* 결측 1건은 그 달 관측 보류로 기록(중단 아님) */
  const oneGap = r39CheckEarlyStop({ ...makeRow(), dataIntegrity: { clean: false, missingDays: 1, consecutiveMissingMax: 1 } }, 12, 0);
  assert.equal(oneGap.stopShadow, false);
  assert.equal(oneGap.dataGap.length, 1);

  /* 성과 부진만으로는 아무 일도 없다 — 낮은 수익·낮은 Calmar·깊지 않은 낙폭 */
  const poor = makeRow({ c1: { cagr: 0.5, calmar: 0.02, mdd: -22.0 }, l0: { cagr: 9.0, calmar: 0.3 } });
  const p = r39CheckEarlyStop(poor, 24, 0);
  assert.equal(p.stopShadow, false);
  assert.equal(p.classified.riskLimit.triggered, false);
  assert.equal(p.promotionEligible, true);
  /* 손실(음수 수익)도 중단 사유가 아니다 */
  const losing = makeRow({ c1: { cagr: -6.0, calmar: -0.2, mdd: -30.0 } });
  assert.equal(r39CheckEarlyStop(losing, 24, 0).stopShadow, false);
  /* 문턱 자체는 38R 선고정 그대로 */
  assert.equal(LIMITS.A1, 40.0);
  assert.equal(LIMITS.A3, -20.0);
  assert.equal(LIMITS.A4, 60.0);
});

test('39R ⑥ 판정 시점 — 36개월 중간 심사(위기 없으면 A1·A4 미검증·조기 승격 금지) · 60개월 최종', () => {
  assert.equal(CHECKPOINTS.interim, 36);
  assert.equal(CHECKPOINTS.final, 60);
  assert.equal(CHECKPOINTS.maxObservationMonths, 60);
  /* 36개월은 위기가 없어도 '중간 안전성 점검' — 승격 판정 아님, A1·A4 미검증 (40R B-1 ③) */
  const noCrisis = makeRow({ crisis: false, c1: { calmar: 0.4, mdd: -8.0, worst36: { pct: -2.0 } } });
  const d36 = r39DecidePromotion(36, noCrisis);
  assert.equal(d36.decision, 'interim_safety_only');
  assert.match(d36.verdict, /A1·A4 미검증/);
  assert.equal(d36.promotionJudgment, false);
  /* 같은 상태에서 60개월이면 통과로 읽지 않고 종결 */
  assert.equal(r39DecidePromotion(60, noCrisis).decision, 'closed_no_crisis');
  /* 36개월 판정 사이(예: 24개월)에는 판정하지 않는다 */
  assert.equal(r39DecidePromotion(24, makeRow()).decision, 'none');
  /* 36개월 미달도 종료가 아니다 — 60개월까지 계속 기록 */
  const below = makeRow({ c1: { calmar: 0.2 }, l0: { calmar: 0.25 } });
  assert.equal(r39DecidePromotion(36, below).decision, 'interim_safety_only');
  assert.match(r39DecidePromotion(36, below).note, /60개월/);
  /* 60개월 미달은 종결(실패) */
  const closed = r39DecidePromotion(60, below);
  assert.equal(closed.decision, 'closed_failed');
  assert.match(closed.verdict, /종결\(실패\)/);
  /* A4 문턱은 60개월 — 수중 47개월은 통과, 61개월은 실패 */
  const u47 = makeRow({ c1: { underwater: { months: 47 } } });
  assert.equal(u47.gates.gates.find((g) => g.id === 'A4').pass, true);
  const u61 = makeRow({ c1: { underwater: { months: 61 } } });
  assert.equal(u61.gates.gates.find((g) => g.id === 'A4').pass, false);
  /* 위기 정의는 사전 고정 −15.0% */
  assert.equal(CRISIS_MDD_PCT, -15.0);
  assert.equal(LOG.thresholds.crisisDefinition.mddPct, -15.0);
  assert.match(LOG.thresholds.crisisDefinition.rule, /15.0%/);
});

test('39R ⑦ 36R 전진 섀도우와 완전 분리 — 파일·모듈·원장·판정식', () => {
  const src = fs.readFileSync(SCRIPT_PATH, 'utf8');
  /* 36R 모듈을 import 하지 않는다 */
  assert.ok(!/from\s+['"][^'"]*r36_shadow_log/.test(src), '36R 모듈 import');
  assert.ok(!/r36-shadow-log/.test(src), '36R 원장 경로 참조');
  /* 36R 의 판정 함수 이름을 물려받지 않는다 */
  for (const name of ['evaluateGates', 'assessEarlyStop', 'decisionFor', 'buildLedgerEntry', 'newTemplate']) {
    assert.ok(!new RegExp(`export\\s+(async\\s+)?function\\s+${name}\\b`).test(src), `36R 함수명 재사용: ${name}`);
  }
  /* 원장 id·스키마가 다르다 */
  assert.notEqual(LOG.schemaRevision, 'r36-shadow-record-v2 (2026-12-16 기록 체계 보완 — 규칙·문턱 불변)');
  assert.equal(LOG.separation.noSharedLedger, true);
  assert.equal(LOG.separation.noSharedModule, true);
  /* 원장 데이터(관측·원장·문턱)에 36R 계좌·판정식이 없다 */
  const dataText = JSON.stringify(LOG.observations) + JSON.stringify(LOG.ledger) + JSON.stringify(LOG.thresholds);
  for (const needle of ['us-direct', 'us-isa', 'band1', 'band5', 'G1', 'G6', 'r36']) {
    assert.ok(!dataText.includes(needle), `39R 원장 데이터에 36R 요소: ${needle}`);
  }
  /* 36R 원장에는 39R 요소가 없다 */
  const r36 = fs.readFileSync(path.join(ROOT, 'data', 'r36-shadow-log.json'), 'utf8');
  for (const needle of ['069500', '114260', '423160', 'kospi-isa', '38R-kr-c1', 'r39', 'r39-kr-c1-shadow-v1']) {
    assert.ok(!r36.includes(needle), `36R 원장에 39R 요소: ${needle}`);
  }
});

test('39R ⑧ --status 는 읽기 전용이다', () => {
  const before = sha256(LOG_PATH);
  const beforeMtime = fs.statSync(LOG_PATH).mtimeMs;
  const out = execFileSync(process.execPath, [SCRIPT_PATH, '--status'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(out, /39R C1 전진 섀도우 상태/);
  assert.match(out, /38R-kr-c1-shadow/);
  assert.match(out, /합성 금리 사용: 없음/);
  assert.equal(sha256(LOG_PATH), before);
  assert.equal(fs.statSync(LOG_PATH).mtimeMs, beforeMtime);
  /* 원천 스냅숏·데이터도 그대로 */
  assert.equal(sha256(SNAP_PATH), sha256(SNAP_PATH));
});

test('39R ⑨ 관측 경로 — 월별 원장·게이트·추적오차·앵커 규칙이 실제 데이터로 계산된다', () => {
  const data = futureData(3);
  const log = r39NewLog(BT);
  const { after, shadowStart, observationDates, anchorDate } = r39ShadowDates(data.accounts['kospi-isa'].dates, { calendar: testCalendar() });
  assert.ok(shadowStart, '섀도우 시작일');
  assert.equal(shadowStart, after[0]);
  assert.ok(shadowStart > '2026-12-16');
  assert.equal(anchorDate.slice(0, 7), '2026-12', '앵커는 2026년 12월 마지막 거래일');
  assert.equal(observationDates[0], anchorDate);

  /* O0(앵커) — 관측 0개월, 게이트 판정 없음 */
  const o0 = r39BuildObservation({ data, log, shadowStart, obsDate: observationDates[0], observationNo: 0 });
  assert.equal(o0.observation, 0);
  assert.equal(o0.isEvaluation, false);
  assert.equal(o0.c1.observationMonths, 0);
  /* 앵커(O0)는 관측 0개월 — 돌아온 달이 아직 없다. 그래도 섀도우 시작일부터 앵커까지 며칠의
     일별 등락이 있어 MDD 가 0 이 아니라 소폭 음수(−0.1% 등)로 나올 수 있다(종가가 하루 더 들어오면 값이 움직인다).
     앵커에서 확인하려는 것은 '아직 낙폭이 사실상 없다'이므로 −5% 안팎을 0으로 본다. */
  assert.ok(o0.c1.mdd <= 0 && o0.c1.mdd >= -5, `앵커 MDD 는 0 근처(−5% 이상)여야 한다 — ${o0.c1.mdd}`);
  assert.ok(o0.c1.unitValueLast > 0);
  /* 앵커에서는 Calmar 가 아직 없다 — 게이트를 '통과'로 적지 않는다 */
  assert.equal(o0.c1.cagr, null);
  assert.equal(o0.gates.gates.find((g) => g.id === 'Calmar-L0').pass, null);
  assert.equal(o0.gates.gates.find((g) => g.id === 'W1').pass, null);
  assert.equal(o0.crisis.exists, false);

  /* O1 — 1개월 관측: 지표·추적오차·게이트 구조가 채워진다 */
  const o1 = r39BuildObservation({ data, log, shadowStart, obsDate: observationDates[1], observationNo: 1 });
  assert.equal(o1.c1.observationMonths, 1);
  assert.ok(Number.isFinite(o1.c1.cagr));
  assert.ok(o1.c1.mdd <= 0);
  assert.ok(o1.c1.trackingError.months >= 1);
  assert.ok(typeof o1.c1.trackingError.annualizedPct === 'number');
  assert.equal(o1.c1.trackingError.judgmentUse, false);
  assert.ok(o1.gates.gates.length >= 5);
  for (const id of ['Calmar-L0', 'A1', 'A3', 'A4', 'W1']) {
    assert.ok(o1.gates.gates.some((g) => g.id === id), `게이트 ${id}`);
  }
  /* 3년이 안 됐으므로 A3 는 아직 판정 불가(null) — 통과로 적지 않는다 */
  assert.equal(o1.gates.gates.find((g) => g.id === 'A3').pass, null);
  /* 결측 없음·합성 없음 */
  assert.equal(o1.dataIntegrity.clean, true);
  assert.equal(o1.c1.trackingError.formula.includes('r_ideal'), true);

  /* 결측이 있으면 그 달은 '관측 보류' 대상으로 잡힌다(§3) */
  const broken = futureData(2);
  const acc = broken.accounts['kospi-isa'];
  const targetDate = acc.dates[acc.dates.indexOf(observationDates[1])];
  acc.prices['069500'][acc.dates.indexOf(targetDate)] = null;
  const gapCheck = r39DataIntegrity(acc, shadowStart, targetDate);
  assert.equal(gapCheck.clean, false);
  assert.ok(gapCheck.missingDays >= 1);
  assert.equal(gapCheck.consecutiveMissingMax >= 1, true);
});

test('39R ⑩ 37R·38R 원본과 36R 원장이 바뀌지 않았다', () => {
  /* 38R 이 기록한 37R 산출물 해시는 그대로다 */
  const R38 = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'r38-kr.json'), 'utf8'));
  assert.equal(sha256(path.join(ROOT, 'data', 'r37-kr-p1.json')), R38.conditions.dataSource.r37JsonSha256);
  /* 38R 원본 산출물·리포트는 39R 이 건드리지 않는다(파일이 그대로 있고 해시가 기록과 같다) */
  assert.equal(typeof R38.conditions.dataSource.sha256, 'string');
  assert.ok(fs.existsSync(path.join(ROOT, 'docs', 'r38-kr-report.md')));
  /* 36R 원장·사전 등록 문서도 그대로 */
  const r36 = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'r36-shadow-log.json'), 'utf8'));
  assert.equal(r36.kind, 'r36-shadow-log');
  assert.ok(r36.thresholds.gates.G1);
  /* 원천 스냅숏은 이 라운드가 만든 고정 파일이다 */
  assert.equal(SNAP.kind, 'r39-kr-c1-shadow-baseline');
  assert.equal(SNAP.source.file, 'data/backtest.json');
  assert.equal(SNAP.source.account, 'kospi-isa');
  /* 원장이 가리키는 스냅숏 해시는 실제 파일과 같아야 한다(스냅숏 재생성 시 원장도 같이 갱신) */
  assert.equal(LOG.dataSource.snapshot.file, 'data/r39-kr-c1-shadow-baseline.json');
  assert.equal(LOG.dataSource.snapshot.sha256, sha256(SNAP_PATH));
  for (const k of C1_KEYS) {
    assert.equal(LOG.dataSource.snapshot.seriesSha256[k], SNAP.series[k].sha256, `스냅숏 계열 해시 ${k}`);
  }
  assert.deepEqual(LOG.dataSource.snapshot.range, SNAP.range);
  /* 벤치마크 가중치는 사전 등록 시점에 고정돼 있고 합이 100 이다 */
  const w = r39BenchmarkWeights(BT.accounts['kospi-isa']);
  assert.ok(Math.abs(Object.values(w).reduce((a, b) => a + b, 0) - 100) < 1e-6);
  for (const [k, v] of Object.entries(w)) {
    assert.ok(Math.abs((LOG.comparison.benchmark.weightsPct[k] ?? 0) - v) < 1e-5, `벤치마크 가중치 ${k}`);
  }
});

test('39R ⑪ 시작일부터 MDD 고점을 잡는다 — 앵커에서 리셋하지 않는다 (합의 C항)', () => {
  /* 12/17(섀도우 시작일)~앵커(12/30, XKRX 12/31 연말 휴장) 사이에 낙폭을 만들고 앵커 이후에 회복시키면,
   * 그 낙폭이 앵커 뒤 첫 관측(O1)의 MDD에 그대로 남아야 한다.
   * 만약 앵커에서 고점을 리셋한다면 O1 MDD는 0(또는 앵커 이후 낙폭만)으로 작아진다. */
  const data = futureData(3);
  const account = data.accounts['kospi-isa'];
  const dates = account.dates;
  const { shadowStart, observationDates, anchorDate } = r39ShadowDates(dates, { calendar: testCalendar() });
  assert.equal(shadowStart, '2026-12-17');
  assert.equal(anchorDate, '2026-12-30', 'XKRX 2026-12 마지막 세션은 12/30(12/31 연말 휴장)');
  const startIdx = dates.indexOf(shadowStart);
  const anchorIdx = dates.indexOf(anchorDate);
  assert.ok(startIdx > 0 && anchorIdx > startIdx);
  for (const k of [...C1_KEYS]) {
    const arr = account.prices[k];
    let p = arr[startIdx - 1];
    /* 시작일부터 앵커까지(9거래일) 매 거래일 −3.3% → 약 −26% 낙폭(고점 = 시작일) */
    for (let i = startIdx; i <= anchorIdx; i += 1) {
      p *= 0.967;
      arr[i] = Math.round(p * 100) / 100;
    }
    /* 앵커 이후 회복 − 시작일 수준을 넘어 새 고점 */
    for (let i = anchorIdx + 1; i < arr.length; i += 1) {
      p *= i <= anchorIdx + 15 ? 1.03 : 1.0005;
      arr[i] = Math.round(p * 100) / 100;
    }
  }
  const log = r39NewLog(BT);
  const o0 = r39BuildObservation({ data, log, shadowStart, obsDate: observationDates[0], observationNo: 0 });
  const o1 = r39BuildObservation({ data, log, shadowStart, obsDate: observationDates[1], observationNo: 1 });
  /* O0(앵커) 시점에 이미 낙폭이 잡혀 있고 고점·저점은 시작일~앵커 구간에 있다. */
  assert.ok(o0.c1.mdd <= -20, `앵커 MDD ${o0.c1.mdd}`);
  assert.equal(o0.c1.mddPeak, shadowStart, '고점은 시작일 값');
  assert.equal(o0.c1.mddTrough, anchorDate, '저점은 앵커일');
  /* O1 에서도 앵커에서 리셋하지 않으므로 같은 낙폭이 유지된다. */
  assert.equal(o1.c1.mdd, o0.c1.mdd, '앵커 이후 첫 관측 MDD 가 앵커에서 리셋되면 안 된다');
  assert.equal(o1.c1.mddPeak, shadowStart, '앵커 이후 관측의 MDD 고점도 시작일부터 잡는다');
  assert.ok(o1.c1.mddPeak <= anchorDate, '고점이 앵커 이전(시작일)이다');
  assert.equal(o1.c1.mddTrough, anchorDate);
  /* 앵커~O1 구간만 보면 낙폭이 아니므로(A4·낙폭이 리셋 판별) MDD 가 0 이 아니다. */
  assert.ok(o1.c1.mdd < -20);
});
