/**
 * 로드맵 90 v35 — 지시서 1번(미국 '100%' 표·selectAsOf·의존 입력·경보 미검증) 재현 → 수정 고정 테스트 (2026-12-18)
 *
 * 수정 전 코드(HEAD 060f9d1)에서 실패하는 것을 먼저 확인한다(docs/roadmap-90-testlogs/v35-before-item1.txt):
 *  ① CSV 공란('')을 Number('')=0 으로 파싱해 2025-10 근원 CPI 가 값 0 으로 들어오고 120/120 이 된다.
 *  ② asPublishedUsablePct 가 숫자에 Object.values() 를 써서 항상 100 이 된다.
 *  ③ pickAsOf 가 계약의 carryMaxMonths·변환 의존 입력·발표시각을 보지 않는다.
 *  ④ 게이트 계열(NFCI·T10Y3M)을 동결 2026-12 현재값으로 '당시 값'처럼 쓴다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { monthList, monthIndex, monthKeyOf } from '../tools/lib/step2-blocks.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const sha = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');

const replay = await import('../tools/roadmap90_vintage_replay.mjs');
let vintageSelect = null;
try { vintageSelect = await import('../tools/lib/vintage-select.mjs'); } catch { vintageSelect = null; }
const contract = readJson('data/data-contract-1b.json');
const specOf = (id) => [...contract.series.us, ...contract.series.kr].find((s) => s.id === id);

const WINDOW = { start: '2016-12', end: '2026-11' };
const MONTHS = monthList(WINDOW.start, WINDOW.end); // 120개월

const ZIP_SHA = {
  CFNAIMA3: '387026c0852595e641a316d135a31956f1012ac9e463b82e00de690a4fb4fa3d',
  CPILFESL: '5cf1f76853137e68a09791d59c25cb7dcd98b71d34342ac7733ca4929b5db1a7',
  IC4WSA: 'ae8ac885e5e8d44c82b7c369d090052bacea20fc2c93c31454fb8a34511f0ff3',
  INDPRO: '92e8e0646c541141c5e9f7377df44bb35bfc71e4c34a5da0042bd44e8fda4f49',
  PCEPILFE: '968544bab28ee39bcd8543cd4f4141d4625e916df0be8b1dd7fe403bfabd110f',
  RRSFS: '3cf6725134f48808c015932b93b3e0b33054bb69ff0e80f99c0053af1037550d',
};

/* ------------------------------------------------------------------ *
 * 1. ZIP 전수 검사 — 원인·행·해시 증명
 * ------------------------------------------------------------------ */
test('I1-1 ZIP 원본 해시가 고정값과 같고, CPILFESL 2025-10 공란 행이 실제로 있다', () => {
  for (const [id, want] of Object.entries(ZIP_SHA)) {
    assert.equal(sha(`data/macro-initial-release/${replay.SERIES_FILES[id]}`), want, `${id} ZIP SHA-256`);
  }
  const buf = fs.readFileSync(path.join(ROOT, 'data/macro-initial-release', replay.SERIES_FILES.CPILFESL));
  const entries = replay.readZipEntries(buf);
  const csv = entries[Object.keys(entries).find((n) => n.endsWith('.csv'))].toString('utf8');
  const lines = csv.split(/\r?\n/);
  assert.equal(lines[130], '2025-10-01,,2025-12-18', 'CPILFESL 131번째 줄(0-기준 130) — 값이 빈칸');
  assert.equal(lines[129], '2025-09-01,330.542,2025-10-24', '9월 값은 10월 24일 공표');
});

test('I1-2 공란은 0 으로 파싱하지 않고 결측·이상으로 분리한다(원인: Number("")=0)', () => {
  const rows = replay.loadInitialRelease();
  const cp = rows.CPILFESL.rows;
  const oct = cp.find((r) => r.month === '2025-10');
  assert.equal(oct, undefined, '2025-10 근원 CPI 는 행 자체가 값으로 세워지지 않는다(결측 유지)');
  assert.equal(cp.some((r) => r.value === 0), false, '근원 CPI 에 0 값이 들어오지 않는다');
  assert.ok(rows.CPILFESL.anomalies.some((a) => a.line === 131 && a.kind === 'blank_value' && a.raw === '2025-10-01,,2025-12-18'));
  assert.ok(rows.RRSFS.anomalies.some((a) => a.line === 131 && a.kind === 'blank_value'));
  assert.equal(rows.RRSFS.rows.some((r) => r.month === '2025-10'), false, '실질 소매판매 2025-10 공란도 결측');
  /* CFNAIMA3 의 0·음수는 유효한 지표값이다 */
  assert.ok(rows.CFNAIMA3.rows.some((r) => r.value < 0), 'CFNAI 음수는 남는다');
  assert.ok(rows.CFNAIMA3.rows.some((r) => r.value === 0), 'CFNAI 0 은 유효값으로 남는다');
});

test('I1-3 보유 ZIP 전체 전수 검사: 공란/./음수/날짜 오류/중복 관측월/발표일 역전 수치', () => {
  const out = readJson('data/roadmap-90-vintage-replay.json');
  assert.ok(out.zipScan, 'zipScan 전수 검사 결과가 산출물에 있다');
  const total = { blank: 0, dot: 0, neg: 0, badDate: 0, badRel: 0, dupPeriod: 0, relBeforePeriod: 0, relNotMonotonic: 0 };
  for (const [id, s] of Object.entries(out.zipScan.series)) {
    assert.equal(s.sha256, ZIP_SHA[id], `${id} 스캔 해시`);
    for (const k of Object.keys(total)) total[k] += Number(s[k] ?? 0);
    if (id !== 'CFNAIMA3') assert.equal(s.neg, 0, `${id} 음수 없음`);
    assert.equal(s.dot, 0);
    assert.equal(s.badDate, 0);
    assert.equal(s.dupPeriod, 0);
    assert.equal(s.relBeforePeriod, 0);
    assert.equal(s.relNotMonotonic, 0);
  }
  assert.equal(total.blank, 2, '공란은 정확히 2건 — CPILFESL 2025-10, RRSFS 2025-10');
  assert.equal(out.zipScan.series.CFNAIMA3.neg, 84, 'CFNAI 음수 84건은 정의상 유효(허용)');
  assert.equal(out.zipScan.series.CFNAIMA3.zero, 3, 'CFNAI 0 값 3건도 유효(허용)');
  assert.equal(out.zipScan.series.CPILFESL.blankLines[0].line, 131);
  assert.equal(out.zipScan.series.CPILFESL.blankLines[0].raw, '2025-10-01,,2025-12-18');
});

test('I1-4 최초 공표값 확보율 — CPILFESL 119/120(99.2%), 120/120 이 아니다', () => {
  const out = readJson('data/roadmap-90-vintage-replay.json');
  const cp = out.coverage.us.CPILFESL;
  assert.equal(cp.initialValue?.numerator, 119);
  assert.equal(cp.initialValue?.denominator, 120);
  assert.equal(cp.initialValue?.pct, 99.2);
  assert.equal(cp.asPublishedPct, 99.2);
  assert.equal(out.coverage.us.RRSFS.initialValue?.numerator, 119);
  assert.equal(out.coverage.us.RRSFS.initialValue?.pct, 99.2);
  assert.equal(out.coverage.us.CFNAIMA3.initialValue?.numerator, 119);
  assert.equal(out.coverage.us.PCEPILFE.initialValue?.numerator, 119);
  assert.equal(out.coverage.us.INDPRO.initialValue?.numerator, 120);
  assert.equal(out.coverage.us.IC4WSA.initialValue?.numerator, 120);
});

test('I1-5 asPublishedUsablePct 는 Object.values(숫자) 버그 없이 실제 분자/분모를 낸다', () => {
  const out = readJson('data/roadmap-90-vintage-replay.json');
  for (const [id, c] of Object.entries(out.coverage.us)) {
    assert.ok(c.usableAtCutoff && Number.isInteger(c.usableAtCutoff.numerator) && c.usableAtCutoff.denominator === 120, `${id} usable 분자/분모`);
    assert.equal(typeof c.usableAtCutoff.pct === 'number' || c.usableAtCutoff.pct === '미검증', true, `${id} usable pct 형식`);
    assert.equal(c.asPublishedUsablePct, c.usableAtCutoff.pct, `${id} 기존 필드와 같은 값`);
    assert.ok(c.missingMonths, `${id} 결측 월 목록`);
  }
});

/* ------------------------------------------------------------------ *
 * 2. 커버리지 헬퍼 — 9/120 결측 → 92.5%, 전부 결측 → 0%, 출처 미검증 → 미검증
 * ------------------------------------------------------------------ */
test('I1-6 120개월 중 9개월 결측 → 92.5%, 전부 결측 → 0%, 출처 미검증 → 미검증', () => {
  assert.ok(vintageSelect, 'tools/lib/vintage-select.mjs 가 있어야 한다(selectAsOf·measureCoverage)');
  const months = MONTHS;
  const values = new Map();
  for (let i = 0; i < months.length; i += 1) values.set(months[i], 100 + i);
  /* 정확히 9개월을 뺀다 */
  for (let k = 0; k < 9; k += 1) values.delete(months[k * 13 + 5]);
  const nine = vintageSelect.measureCoverage({
    series: { id: 'SYN', values, releases: new Map([...values.keys()].map((m) => [m, `${m}-28`])), verified: true, sourceHash: 'h' },
    months,
    cutoffs: new Map(months.map((m) => [m, { isoDate: `${m}-28` }])),
    policy: { transform: 'z-level', carryMaxMonths: 12, publishLagSlaDays: 0, maxBackMonths: 24, releaseTimeVerified: false },
  });
  assert.equal(nine.initialValue.numerator, 111);
  assert.equal(nine.initialValue.denominator, 120);
  assert.equal(nine.initialValue.pct, 92.5);

  const empty = vintageSelect.measureCoverage({
    series: { id: 'SYN', values: new Map(), releases: new Map(), verified: true, sourceHash: 'h' },
    months,
    cutoffs: new Map(months.map((m) => [m, { isoDate: `${m}-28` }])),
    policy: { transform: 'z-level', carryMaxMonths: 12, publishLagSlaDays: 0, maxBackMonths: 24, releaseTimeVerified: false },
  });
  assert.equal(empty.initialValue.numerator, 0);
  assert.equal(empty.initialValue.denominator, 120);
  assert.equal(empty.initialValue.pct, 0);

  const unverified = vintageSelect.measureCoverage({
    series: { id: 'SYN', values, releases: new Map([...values.keys()].map((m) => [m, `${m}-28`])), verified: false, sourceHash: null },
    months,
    cutoffs: new Map(months.map((m) => [m, { isoDate: `${m}-28` }])),
    policy: { transform: 'z-level', carryMaxMonths: 12, publishLagSlaDays: 0, maxBackMonths: 24, releaseTimeVerified: false },
  });
  assert.equal(unverified.initialValue.pct, '미검증', '출처 미검증이면 숫자 100% 가 아니라 미검증');
  assert.equal(unverified.usableAtCutoff.pct, '미검증');
});

/* ------------------------------------------------------------------ *
 * 3. selectAsOf — 경계값·의존 입력·이월 한도
 * ------------------------------------------------------------------ */
function realCpiSeries() {
  const init = replay.loadInitialRelease();
  const cp = init.CPILFESL;
  const m = replay.toMonthly({ rows: cp.rows });
  return {
    id: 'CPILFESL',
    values: m.values,
    releases: m.releases,
    verified: true,
    sourceHash: cp.sha256,
    edition: 'alfred-initial-release-only',
  };
}

test('I1-7 2025년 9월 CPI 는 10월 24일 이전에 선택 불가, 10월 근원 CPI 는 실제 결측', () => {
  assert.ok(vintageSelect, 'vintage-select 모듈');
  const cp = realCpiSeries();
  const spec = specOf('CPILFESL');
  const policy = {
    decisionMonth: '2025-10',
    carryMaxMonths: spec.carryMaxMonths,
    publishLagSlaDays: spec.publishLagSlaDays,
    transform: 'pi3m6m',
    releaseTimeVerified: true,
    releaseTimeEt: '08:30',
    maxBackMonths: 24,
  };
  const before = vintageSelect.selectAsOf(cp, '2025-10-23', policy);
  assert.notEqual(before.observationMonth, '2025-09', '10월 23일에는 9월 CPI 를 고를 수 없다');
  assert.equal(before.observationMonth, '2025-08');
  assert.equal(before.releaseDate, '2025-09-11');
  const onDay = vintageSelect.selectAsOf(cp, '2025-10-24', policy);
  assert.equal(onDay.observationMonth, '2025-09', '10월 24일 08:30 ET 공표 → 같은 날 장 마감 전 사용 가능');
  assert.equal(onDay.releaseDate, '2025-10-24');
  assert.equal(onDay.value, 330.542);
  assert.equal(onDay.status, 'ok');
  assert.equal(onDay.sourceHash, ZIP_SHA.CPILFESL);
  assert.equal(cp.values.has('2025-10'), false, '2025-10 근원 CPI 는 값이 없다(결측 유지)');
  /* 11월 판단: 10월 값이 없으므로 9월 값을 이월(1개월)로 쓴다 — 관측월은 반드시 2025-09 로 남는다 */
  const nov = vintageSelect.selectAsOf(cp, '2025-11-28', { ...policy, decisionMonth: '2025-11' });
  assert.equal(nov.observationMonth, '2025-09');
  assert.equal(nov.releaseDate, '2025-10-24');
  assert.equal(nov.carryMonths, 1, '9월 관측을 1개월 이월해 쓴다');
  assert.equal(nov.gapMonths, 2);
  assert.equal(nov.status, 'ok');
  /* 12월 판단: 11월 값(12-18 공표)을 쓴다 */
  const dec = vintageSelect.selectAsOf(cp, '2025-12-31', { ...policy, decisionMonth: '2025-12' });
  assert.equal(dec.observationMonth, '2025-11');
  assert.equal(dec.carryMonths, 0);
});

test('I1-8 selectAsOf 반환 필드: 관측월·발표시각·선택된 판·값·이월·상태·결측 사유·원천 해시', () => {
  assert.ok(vintageSelect, 'vintage-select 모듈');
  const cp = realCpiSeries();
  const spec = specOf('CPILFESL');
  const rec = vintageSelect.selectAsOf(cp, '2025-11-28', {
    decisionMonth: '2025-11',
    carryMaxMonths: spec.carryMaxMonths,
    publishLagSlaDays: spec.publishLagSlaDays,
    transform: 'pi3m6m',
    releaseTimeVerified: true,
    releaseTimeEt: '08:30',
  });
  for (const k of ['observationMonth', 'releaseDate', 'selectedVintage', 'value', 'carryMonths', 'gapMonths', 'status', 'missingReason', 'sourceHash', 'carryMaxMonths', 'dependencyCheck']) {
    assert.ok(k in rec, `selectAsOf 반환에 ${k}`);
  }
  assert.equal(rec.selectedVintage.includes('initial-release'), true);
  assert.equal(rec.carryMaxMonths, spec.carryMaxMonths, '이월 한도는 계약(1b.1.0)에서 읽는다');
  /* 결측이면 사유가 있다 */
  const missing = vintageSelect.selectAsOf({ ...cp, values: new Map(), releases: new Map() }, '2025-11-28', { decisionMonth: '2025-11', carryMaxMonths: 1, publishLagSlaDays: 22, transform: 'pi3m6m' });
  assert.equal(missing.status, 'missing');
  assert.ok(missing.missingReason);
  assert.equal(missing.value, null);
});

test('I1-9 경계값: 발표일 당일(시각 모름)은 쓰지 않고 전일은 쓴다 — 시각 확인 시 당일 허용', () => {
  assert.ok(vintageSelect, 'vintage-select 모듈');
  const series = {
    id: 'SYN',
    values: new Map([['2025-08', 100], ['2025-09', 101]]),
    releases: new Map([['2025-08', '2025-09-10'], ['2025-09', '2025-09-30']]),
    verified: true,
    sourceHash: 'abc',
  };
  const base = { decisionMonth: '2025-09', carryMaxMonths: 1, publishLagSlaDays: 0, transform: 'z-level', maxBackMonths: 12 };
  /* 시각 미확인: 당일(9-30) 공표는 장 마감 전 사용을 주장하지 않는다 → 전일 공표(8월 값) */
  const unknownTime = vintageSelect.selectAsOf(series, '2025-09-30', { ...base, releaseTimeVerified: false });
  assert.equal(unknownTime.observationMonth, '2025-08');
  assert.equal(unknownTime.releaseDate, '2025-09-10');
  assert.ok(unknownTime.rejectedObservations.some((r) => r.observationMonth === '2025-09' && r.reason === 'SAME_DAY_TIME_UNVERIFIED'));
  /* 시각 확인(08:30 < 16:00 마감): 당일 공표 사용 가능 */
  const knownTime = vintageSelect.selectAsOf(series, '2025-09-30', { ...base, releaseTimeVerified: true, releaseTimeEt: '08:30' });
  assert.equal(knownTime.observationMonth, '2025-09');
  assert.equal(knownTime.releaseDate, '2025-09-30');
  /* 하루 전(9-29)에는 당연히 당일 공표 전 */
  const dayBefore = vintageSelect.selectAsOf(series, '2025-09-29', { ...base, releaseTimeVerified: true, releaseTimeEt: '08:30' });
  assert.equal(dayBefore.observationMonth, '2025-08');
});

test('I1-10 이월 한도 경계: 딱 맞는 달은 허용, 1개월 초과는 모형·가용률 양쪽에서 제외', () => {
  assert.ok(vintageSelect, 'vintage-select 모듈');
  /* SLA 22일 → ceil(22/30)=1 개월. carryMaxMonths=1 → back 2 까지 허용, back 3 부터 초과 */
  const values = new Map([['2025-06', 100], ['2025-07', 101], ['2025-08', 102], ['2025-09', 103]]);
  const releases = new Map([['2025-06', '2025-07-10'], ['2025-07', '2025-08-10'], ['2025-08', '2025-09-10'], ['2025-09', '2025-10-10']]);
  const series = { id: 'SYN', values, releases, verified: true, sourceHash: 'h' };
  const policy = { decisionMonth: '2025-11', carryMaxMonths: 1, publishLagSlaDays: 22, transform: 'z-level', releaseTimeVerified: false, maxBackMonths: 12 };
  /* 결정월 2025-11 컷오프: 11-28 → 최신 공표 9월(10-10), gap 2, carry 1 = 한도 딱 맞음 */
  const atLimit = vintageSelect.selectAsOf(series, '2025-11-28', policy);
  assert.equal(atLimit.status, 'ok');
  assert.equal(atLimit.observationMonth, '2025-09');
  assert.equal(atLimit.carryMonths, 1);
  /* 컷오프 2025-12-31: 9월 gap 3 → carry 2 > 1 → 쓰지 않는다 */
  const over = vintageSelect.selectAsOf(series, '2025-12-31', { ...policy, decisionMonth: '2025-12' });
  assert.equal(over.status, 'carry_exceeded');
  assert.equal(over.value, null, '한도 초과 값은 모형에 주지 않는다');
  assert.equal(over.observationMonth, null);
  assert.equal(over.missingReason, 'CARRY_EXCEEDED');
  /* 가용률 계산에서도 그 달이 제외된다 */
  const months = monthList('2025-07', '2025-12');
  const cov = vintageSelect.measureCoverage({
    series,
    months,
    cutoffs: new Map(months.map((m) => [m, { isoDate: `${m}-28` }])),
    policy: { ...policy, transform: null, maxBackMonths: 12 },
  });
  const decCell = cov.months.find((x) => x.m === '2025-12');
  assert.equal(decCell.status, 'carry_exceeded');
  assert.equal(decCell.value, null);
  assert.equal(cov.usableAtCutoff.numerator < 6, true);
});

test('I1-11 변환 의존 입력: 관측월 값이 있어도 L-3·L-6 이 없거나 미공표면 그 관측월을 쓰지 않는다', () => {
  assert.ok(vintageSelect, 'vintage-select 모듈');
  /* 2025-10 이 결측인 CPILFESL: 결정월 2026-02 의 최신 공표값 2026-01(2-13) 은 pi3m6m 이 2025-10(L-3)에 의존 → 거절 */
  const cp = realCpiSeries();
  const spec = specOf('CPILFESL');
  const policy = {
    decisionMonth: '2026-02',
    carryMaxMonths: spec.carryMaxMonths,
    publishLagSlaDays: spec.publishLagSlaDays,
    transform: 'pi3m6m',
    releaseTimeVerified: true,
    releaseTimeEt: '08:30',
    maxBackMonths: 24,
  };
  const rec = vintageSelect.selectAsOf(cp, '2026-02-27', policy);
  assert.equal(rec.observationMonth, '2025-12', '2026-01 은 3M−6M 계산에 2025-10 이 없어 거절 → 2025-12 로 내려온다');
  assert.equal(rec.carryMonths, 1, '내려온 대가는 이월 1개월로 정직하게 기록');
  assert.ok(rec.rejectedObservations.some((r) => r.observationMonth === '2026-01' && r.reason === 'DEPENDENCY_MISSING'));
  assert.ok(rec.dependencyCheck.requiredOffsets.includes(3) && rec.dependencyCheck.requiredOffsets.includes(6));
  /* 의존 관측치가 발표 전인 합성 사례: L-3 값은 있으나 발표일이 컷오프 이후 */
  const syn = {
    id: 'SYN',
    values: new Map([['2025-08', 100], ['2025-09', 101], ['2025-10', 102], ['2025-11', 103]]),
    releases: new Map([['2025-08', '2025-09-10'], ['2025-09', '2025-10-10'], ['2025-10', '2025-11-10'], ['2025-11', '2025-12-10']]),
    verified: true,
    sourceHash: 'h',
  };
  /* 결정월 2025-11, 컷오프 11-15: 11월 값(12-10 공표) 제외, 10월(11-10) 값은 있으나 L-3=2025-07 이 없다 */
  const r2 = vintageSelect.selectAsOf(syn, '2025-11-15', { decisionMonth: '2025-11', carryMaxMonths: 2, publishLagSlaDays: 0, transform: 'level3m', maxBackMonths: 12 });
  assert.notEqual(r2.observationMonth, '2025-10');
  assert.ok(r2.rejectedObservations.some((r) => r.observationMonth === '2025-10' && r.reason === 'DEPENDENCY_MISSING'));
});

/* ------------------------------------------------------------------ *
 * 4. NFCI·금리 경보 미검증 · 최초 발표값/개정판 혼합 금지
 * ------------------------------------------------------------------ */
test('I1-12 NFCI·T10Y3M 당시 값은 미검증으로 표시하고, 경보 끈 별도 진단을 낸다', () => {
  const out = readJson('data/roadmap-90-vintage-replay.json');
  assert.ok(out.gateAsPublished, 'gateAsPublished 블록');
  assert.equal(out.gateAsPublished.T10Y3M.status, '미검증');
  assert.equal(out.gateAsPublished.NFCI.status, '미검증');
  assert.match(out.gateAsPublished.NFCI.reason, /개정|revision|최초 발표값/);
  assert.match(out.gateAsPublished.NFCI.revisionNoteSource, /chicagofed\.org\/research\/data\/nfci\/current-data/);
  assert.equal(out.rules.values.includes('최초 발표값만 사용'), true);
  assert.equal(out.rules.mixingPolicy.includes('섞지 않는다'), true);
  assert.ok(out.modelsAlertsDisabled, '경보를 끈 별도 진단 결과');
  for (const id of ['US-BASE', 'US-C1', 'US-C2', 'US-V31']) {
    assert.ok(out.modelsAlertsDisabled[id], `${id} 경보 끈 진단`);
    assert.equal(out.models[id].gateSource, 'unverified-gate-disabled');
    assert.equal(out.models[id].alertsEnabled, false);
  }
  /* 모형 결과에 '당시 경보 사용' 같은 자기모순 표기가 없어야 한다 */
  assert.equal(JSON.stringify(out).includes('nfciStress:true'), false);
});

test('I1-13 ③ 후보별 전체 필수 입력·워밍업·경보 충족 판단월 비율 — 분모 120, 경보는 미검증', () => {
  const out = readJson('data/roadmap-90-vintage-replay.json');
  for (const id of ['US-BASE', 'US-C1', 'US-C2', 'US-V31']) {
    const c = out.coverage.models[id];
    assert.ok(c, `${id} 커버리지`);
    assert.equal(c.directionReady.denominator, 120, '분모는 사전등록 평가월 120');
    assert.ok(Number.isInteger(c.directionReady.numerator));
    assert.ok(c.alerts.required.length > 0);
    assert.equal(c.alerts.status, '미검증', `${id} 경보는 당시 값 미검증`);
    assert.equal(c.fullWithAlerts.status, '미검증', `경보 포함 전체 비율은 모르는 값 → 미검증(100% 금지)`);
    assert.equal(c.fullWithAlerts.numerator, null);
  }
});

test('I1-14 "100% 정상" 같은 과장 표기가 산출물에 없다', () => {
  const text = fs.readFileSync(path.join(ROOT, 'data/roadmap-90-vintage-replay.json'), 'utf8');
  assert.equal(/(100%\s*정상|전부\s*검증|완전히\s*검증)/.test(text), false);
  const out = JSON.parse(text);
  /* 100% 는 실제로 120/120 인 계열에만 숫자로 나오고, 미검증 필드는 문자열이다 */
  for (const [id, c] of Object.entries(out.coverage.us)) {
    if (c.initialValue.pct === 100) assert.equal(c.initialValue.numerator, c.initialValue.denominator, `${id} 100% 는 분자=분모일 때만`);
  }
});
