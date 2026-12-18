/**
 * 로드맵 90 · 1단계(1B) 국가별 데이터 계약 검증 테스트
 * 대상: data/data-contract-1b.json · tools/lib/data-contract-1b.mjs · tools/check_data_contract_1b.mjs
 *
 * 고정하는 것
 *  - 계약이 1A 실측(미국 18·한국 8)과 어긋나지 않는다(시리즈 목록·95% 관문·SLA).
 *  - 미국 13개 필수 시리즈는 US-ALFRED 트랙이고, 95% 미달 2건은 필수에서 빠져 있다.
 *  - 한국은 K-REV(채점 금지)·K-LIVE(스냅숏)로 나뉘고, 없는 최초 공표일을 지어내면 오류다.
 *  - 관세청 수출은 개정 이력이 없다는 실측을 계약이 들고 있고, 그 사실을 뒤집는 레코드는 오류다.
 *  - 결측을 0·이웃 달·다른 나라로 메우거나, 발표 전 값을 쓰거나, 헤드라인 CPI 를 근원 자리에
 *    넣으면 명확한 코드로 막는다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  EVIDENCE_REL_PATH,
  indexSeries,
  loadContract,
  readJson,
  reconcileCoverage,
  summarize,
  validateContractSelf,
  validateCoverage,
  validateRecord,
  validateSnapshot,
  verifyEvidenceHashes,
} from '../tools/lib/data-contract-1b.mjs';
import { runContractCheck } from '../tools/check_data_contract_1b.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const contract = loadContract(ROOT);
const coverage = readJson(ROOT, 'data/macro-vintage-coverage.json');
const evidence = readJson(ROOT, EVIDENCE_REL_PATH);
const SNAP = readJson(ROOT, 'data/macro-snapshots/2026-12.json');

const codes = (findings) => findings.map((f) => f.code);
const has = (findings, code) => codes(findings).includes(code);
const sha = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');

/** 계약이 요구하는 필수 필드를 모두 채운 정상 레코드. */
function record(overrides = {}) {
  return {
    country: 'US',
    series_id: 'CFNAIMA3',
    source: { provider: 'FRED', seriesId: 'CFNAIMA3', url: 'https://fred.stlouisfed.org/series/CFNAIMA3' },
    observation_period: '2026-10',
    first_available_at: '2026-11-23',
    vintage_at: '2026-11-23',
    fetched_at: '2026-12-17T05:43:02.605Z',
    timezone: 'America/New_York',
    value: -0.12,
    unit: 'index',
    adjustment: 'sa',
    quality: 'final',
    snapshot_hash: null,
    track: 'US-ALFRED',
    publish_stage: 'initial',
    ...overrides,
  };
}

function krRecord(overrides = {}) {
  return record({
    country: 'KR',
    series_id: 'ECOS 901Y118/T002',
    source: { provider: 'ECOS', seriesId: '901Y118', url: 'https://ecos.bok.or.kr/' },
    observation_period: '2026-10',
    first_available_at: null,
    vintage_at: null,
    timezone: 'Asia/Seoul',
    value: 115409957,
    unit: '천불',
    adjustment: '원계열(명목, 통관기준)',
    quality: 'revised',
    track: 'K-REV',
    publish_stage: 'revised',
    ...overrides,
  });
}

/* ------------------------------------------------------------------ *
 * 1. 계약 자체·실측 대조
 * ------------------------------------------------------------------ */

test('계약은 자기 정합성 검사를 통과한다', () => {
  const f = validateContractSelf(contract);
  assert.deepEqual(f, [], f.map((x) => x.message).join('\n'));
  assert.equal(contract.schema, 'macro-data-contract/v1');
  assert.equal(contract.status, 'locked');
  assert.ok(contract.rules.length >= 20, '규칙 코드가 20개 이상이어야 한다');
});

test('계약은 1A 실측과 어긋나지 않는다(시리즈 목록·95%·SLA)', () => {
  assert.deepEqual(reconcileCoverage(contract, coverage), []);
  assert.deepEqual(validateCoverage(contract, coverage), []);
});

test('미국은 18시리즈, G-1 필수는 13개(1A 의 "CFNAI~DEXKOUS")', () => {
  assert.equal(contract.series.us.length, 18);
  const required = contract.series.us.filter((s) => s.requiredForG1);
  assert.equal(required.length, 13);
  const covUs = new Map(coverage.us.map((s) => [s.series, s]));
  for (const s of required) {
    assert.equal(s.vintageTrack, 'US-ALFRED', `${s.id} 트랙`);
    assert.ok(covUs.get(s.id).windows[0].coveragePct >= 95, `${s.id} 95%`);
    assert.equal(s.vintageEligible, true, `${s.id} 채점 가능`);
  }
  const ids = required.map((s) => s.id);
  assert.ok(ids.includes('CFNAIMA3') && ids.includes('DEXKOUS'));
  assert.ok(!ids.includes('CPIAUCSL') && !ids.includes('PCEPI'), '헤드라인 총지수는 판정 입력이 아니다(필수 제외)');
});

test('95% 미달 2건은 필수에서 빠지고 이유가 적혀 있다', () => {
  const byId = new Map(contract.series.us.map((s) => [s.id, s]));
  for (const id of ['IRLTLT01KRM156N', 'BAMLH0A0HYM2']) {
    const s = byId.get(id);
    assert.equal(s.requiredForG1, false, `${id} 는 G-1 필수가 아니다`);
    assert.equal(s.vintageEligible, false, `${id} 는 채점 불가`);
    assert.ok(s.observed.coverage120.pct < 95);
    assert.ok(s.note && s.note.length > 10, `${id} 이유가 계약에 적혀 있어야 한다`);
  }
  assert.equal(byId.get('BAMLH0A0HYM2').observed.firstVintage, '2023-12-18');
});

test('한국은 K-REV(채점 금지)·K-LIVE·수동 참고로 나뉜다', () => {
  assert.equal(contract.series.kr.length, 8);
  const krev = contract.series.kr.filter((s) => s.vintageTrack === 'K-REV');
  assert.equal(krev.length, 7, 'ECOS·KOSIS 7계열은 K-REV(FRED OECD 계열만 빈티지가 있다)');
  for (const s of krev) {
    assert.equal(s.vintageAvailable, false);
    assert.equal(s.vintageEligible, false);
    assert.equal(s.firstAvailableMustBeNull, undefined); // 트랙 수준 규칙이 담당
  }
  const fred = contract.series.kr.find((s) => s.id === 'FRED IRLTLT01KRM156N');
  assert.equal(fred.vintageTrack, 'US-ALFRED', 'OECD 경유 계열만 빈티지가 있다');
  assert.equal(fred.vintageEligible, false, '89.2% 라 G-2 에 쓰지 않는다');
  assert.equal(contract.tracks['K-REV'].scoringEligible, false);
  assert.equal(contract.scoringPolicy.krScoringAllowed, false);
  const manual = [...contract.series.manual.us, ...contract.series.manual.kr];
  assert.equal(manual.length, 20);
  assert.ok(manual.every((m) => m.track === 'MANUAL-REF' && m.scorable === false));
});

test('한국 필수 입력 5계열이 계약에 있고 스냅숏 원천과 연결돼 있다', () => {
  const required = contract.series.kr.filter((s) => s.requiredInput).map((s) => s.id).sort();
  assert.deepEqual(required, [
    'ECOS 722Y001/0101000',
    'ECOS 901Y067/I16E',
    'ECOS 901Y118/T002',
    'FRED IRLTLT01KRM156N',
    'KOSIS DT_1J22007/QA',
  ]);
  for (const s of contract.series.kr.filter((x) => x.requiredInput)) {
    assert.ok(SNAP.sources.some((src) => String(src.id).startsWith(s.snapshotPrefix)), `${s.id} 스냅숏 원천`);
  }
});

test('관세청 수출 계약은 개정 이력 없음·현행화·공표 판 기록을 담고 있다', () => {
  const exp = contract.series.kr.find((s) => s.id === 'ECOS 901Y118/T002');
  assert.equal(exp.revisionPolicy.historyAvailable, false);
  assert.equal(exp.revisionPolicy.overwrite, true);
  assert.equal(exp.revisionPolicy.publishStageRequired, true);
  assert.deepEqual(exp.revisionPolicy.stages, ['preliminary', 'final', 'revised', 'annual_final']);
  assert.equal(exp.revisionPolicy.evidenceRef, EVIDENCE_REL_PATH);
  // 실측 증거 파일과 계약의 수치가 맞물린다
  assert.equal(evidence.conclusion.historyAvailable, false);
  assert.ok(evidence.measuredChain.observations.length >= 2);
  const oct = evidence.measuredChain.observations.find((o) => o.month === '2026-10');
  const stages = oct.stages.map((s) => [s.stage, s.exports]);
  assert.deepEqual(stages, [
    ['preliminary', 115276],
    ['final', 115410],
    ['revised', 115375],
  ]);
  const pct = Math.abs((115410 - 115276) / 115276) * 100;
  const [lo, hi] = exp.revisionPolicy.measuredRevisionPctRange;
  assert.ok(pct >= lo && pct <= hi, `실측 개정률 ${pct.toFixed(3)}% 가 계약 범위 ${lo}~${hi}% 안`);
});

test('증거 해시가 계약과 일치한다(계약이 낡지 않았다)', () => {
  assert.deepEqual(verifyEvidenceHashes(contract, ROOT).filter((f) => f.severity === 'error'), []);
  assert.equal(contract.evidenceRefs.customsRevisionProbe.sha256, sha(EVIDENCE_REL_PATH));
  assert.equal(contract.evidenceRefs.vintageCoverage.sha256, sha('data/macro-vintage-coverage.json'));
});

test('증거 파일이 바뀌면 해시 불일치로 잡는다', () => {
  const tmp = fs.mkdtempSync(path.join(ROOT, '.tmp-contract-'));
  try {
    for (const rel of ['data/data-contract-1b.json', 'data/macro-vintage-coverage.json', EVIDENCE_REL_PATH]) {
      fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
      fs.copyFileSync(path.join(ROOT, rel), path.join(tmp, rel));
    }
    fs.appendFileSync(path.join(tmp, EVIDENCE_REL_PATH), '\n');
    const f = verifyEvidenceHashes(contract, tmp);
    assert.ok(has(f, 'CONTRACT_EVIDENCE_HASH_MISMATCH'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

/* ------------------------------------------------------------------ *
 * 2. 레코드 검증 — 정상은 통과, 위반은 코드로 막힌다
 * ------------------------------------------------------------------ */

test('정상 미국 레코드는 통과한다', () => {
  assert.deepEqual(validateRecord(contract, record()), []);
});

test('정상 한국 레코드도 통과한다(공표 판 기록 포함)', () => {
  assert.deepEqual(validateRecord(contract, krRecord()), []);
});

test('계약에 없는 시리즈는 거부한다', () => {
  const f = validateRecord(contract, record({ series_id: 'UNRATE' }));
  assert.ok(has(f, 'CONTRACT_UNKNOWN_SERIES'));
});

test('필수 필드가 비면 거부한다', () => {
  const f = validateRecord(contract, record({ timezone: '', source: null }));
  assert.ok(has(f, 'CONTRACT_RECORD_FIELD_MISSING'));
  assert.equal(f.filter((x) => x.code === 'CONTRACT_RECORD_FIELD_MISSING').length, 2);
});

test('나라·트랙·단위가 계약과 다르면 거부한다', () => {
  assert.ok(has(validateRecord(contract, record({ country: 'KR' })), 'CONTRACT_COUNTRY_MISMATCH'));
  assert.ok(has(validateRecord(contract, record({ track: 'K-REV' })), 'CONTRACT_TRACK_MISMATCH'));
  const unit = validateRecord(contract, krRecord({ unit: '백만 달러' }));
  assert.ok(has(unit, 'CONTRACT_UNIT_MISMATCH'));
});

test('결측을 0·이웃 달로 메우면 거부한다(R4)', () => {
  const f = validateRecord(contract, record({ value: null, quality: 'final', fill: 0 }));
  assert.ok(has(f, 'CONTRACT_FILL_FORBIDDEN'));
  const g = validateRecord(contract, record({ value: null, quality: 'missing', fill_value: -0.1 }));
  assert.ok(has(g, 'CONTRACT_FILL_FORBIDDEN'));
  const ok = validateRecord(contract, record({ value: null, quality: 'missing' }));
  assert.deepEqual(ok, [], '결측은 null + quality=missing 이면 통과');
});

test('대체(proxy) 입력은 판정에 쓰지 못한다', () => {
  const f = validateRecord(contract, record({ proxy: 'NFCI' }));
  assert.ok(has(f, 'CONTRACT_FILL_FORBIDDEN'));
});

test('헤드라인 CPI 를 근원 자리에 넣으면 거부한다(R5)', () => {
  const f = validateRecord(
    contract,
    record({ series_id: 'CPIAUCSL', role: 'core_inflation', unit: 'index' }),
  );
  assert.ok(has(f, 'CONTRACT_HEADLINE_AS_CORE'));
  const g = validateRecord(contract, krRecord({ series_id: 'ECOS 901Y009/0', role: 'core_inflation', unit: '지수(2020=100)', adjustment: '원계열', publish_stage: 'not_applicable' }));
  assert.ok(has(g, 'CONTRACT_HEADLINE_AS_CORE'));
});

test('한국 값을 미국 지표로 대체하면 거부한다(R10)', () => {
  const f = validateRecord(contract, krRecord({ series_id: 'IC4WSA', role: 'kr_input' }));
  assert.ok(has(f, 'CONTRACT_CROSS_COUNTRY_SUBSTITUTE'));
  const g = validateRecord(contract, record({ series_id: 'INDPRO', substituteFor: 'ECOS 901Y118/T002' }));
  assert.ok(has(g, 'CONTRACT_CROSS_COUNTRY_SUBSTITUTE'));
});

test('발표 전 값을 쓰면 누설로 거부한다(R6, 컷오프 기준)', () => {
  const f = validateRecord(contract, record(), { cutoffAt: '2026-11-15T21:00:00Z' });
  assert.ok(has(f, 'CONTRACT_PRE_RELEASE_USE'));
  assert.deepEqual(validateRecord(contract, record(), { cutoffAt: '2026-12-31T21:00:00Z' }), []);
});

test('미국 레코드에 최초 공표일·빈티지가 없으면 거부한다(R7)', () => {
  const f = validateRecord(contract, record({ first_available_at: null, vintage_at: null }));
  assert.ok(has(f, 'CONTRACT_FIRST_AVAILABLE_MISSING'));
});

test('한국 K-REV 에 없는 최초 공표일을 지어내면 거부한다(R8)', () => {
  const f = validateRecord(contract, krRecord({ first_available_at: '2026-11-15' }));
  assert.ok(has(f, 'CONTRACT_FIRST_AVAILABLE_FABRICATED'));
});

test('K-REV 레코드로 점수를 내면 거부한다(R9)', () => {
  assert.ok(has(validateRecord(contract, krRecord({ scored: true })), 'CONTRACT_KREV_SCORED'));
  const manual = validateRecord(
    contract,
    record({
      series_id: 'us-1',
      country: 'US',
      track: 'MANUAL-REF',
      unit: 'Index',
      adjustment: 'nsa',
      first_available_at: null,
      vintage_at: null,
      scored: true,
    }),
  );
  assert.ok(has(manual, 'CONTRACT_KREV_SCORED'), '수동 입력으로도 점수를 내지 못한다');
});

test('개정 이력이 없는 시리즈에 "이력 있음"을 붙이면 거부한다(R11)', () => {
  const f = validateRecord(contract, krRecord({ vintageHistory: true }));
  assert.ok(has(f, 'CONTRACT_VINTAGE_CLAIM_UNSUPPORTED'));
});

test('한국 수출은 공표 판(잠정/확정)을 남겨야 한다(R12)', () => {
  const f = validateRecord(contract, krRecord({ publish_stage: 'not_applicable' }));
  assert.ok(has(f, 'CONTRACT_PUBLISH_STAGE_MISSING'));
  const g = validateRecord(contract, krRecord({ publish_stage: 'guess' }));
  assert.ok(has(g, 'CONTRACT_PUBLISH_STAGE_MISSING'), '계약에 없는 판 이름은 경고');
});

test('K-LIVE 는 스냅숏 해시가 필요하다(R13)', () => {
  const base = krRecord({
    track: 'K-LIVE',
    first_available_at: '2026-12-17',
    vintage_at: '2026-12-17',
    snapshot_hash: null,
    publish_stage: 'final',
  });
  assert.ok(has(validateRecord(contract, base), 'CONTRACT_SNAPSHOT_HASH_MISSING'));
  assert.deepEqual(validateRecord(contract, { ...base, snapshot_hash: SNAP.integrity.digest }), []);
});

test('직전 값 사용 한도를 넘으면 거부한다(R16)', () => {
  const f = validateRecord(contract, record({ carriedMonths: 2 }));
  assert.ok(has(f, 'CONTRACT_CARRY_EXCEEDED'));
  assert.deepEqual(validateRecord(contract, record({ carriedMonths: 1 })), []);
  const daily = validateRecord(contract, record({ series_id: 'DFF', unit: '%', adjustment: 'nsa', carriedMonths: 1 }));
  assert.ok(has(daily, 'CONTRACT_CARRY_EXCEEDED'), '일별 계열은 직전 값 사용 금지(0개월)');
});

test('공표 시차 SLA 를 넘긴 결측은 경고로 남긴다(R17)', () => {
  const f = validateRecord(contract, record({ value: null, quality: 'missing' }), { now: '2027-06-01T00:00:00Z' });
  assert.ok(has(f, 'CONTRACT_SLA_BREACH'));
  assert.equal(f.find((x) => x.code === 'CONTRACT_SLA_BREACH').severity, 'warn');
});

test('조정 방식 차이는 경고, 값은 통과시킨다(R15)', () => {
  const f = validateRecord(contract, record({ adjustment: 'nsa' }));
  assert.equal(f.length, 1);
  assert.equal(f[0].code, 'CONTRACT_ADJUSTMENT_MISMATCH');
  assert.equal(f[0].severity, 'warn');
});

/* ------------------------------------------------------------------ *
 * 3. 스냅숏·실저장소 검사
 * ------------------------------------------------------------------ */

test('2026-12 스냅숏은 K-Live 필수 원천을 모두 갖고 지연도 SLA 안이다', () => {
  const f = validateSnapshot(contract, SNAP);
  assert.deepEqual(f, [], f.map((x) => x.message).join('\n'));
});

test('스냅숏에서 필수 원천이 빠지면 오류다(R20)', () => {
  const cut = { ...SNAP, sources: SNAP.sources.filter((s) => !String(s.id).startsWith('ecos:901Y118_T002')) };
  assert.ok(has(validateSnapshot(contract, cut), 'CONTRACT_SNAPSHOT_MISSING_SERIES'));
});

test('스냅숏 관측 지연이 SLA 를 넘으면 경고다(R21)', () => {
  const lag = {
    ...SNAP,
    sources: SNAP.sources.map((s) => (String(s.id).startsWith('kosis:core_cpi') ? { ...s, lagMonths: 5 } : s)),
  };
  const f = validateSnapshot(contract, lag);
  assert.ok(has(f, 'CONTRACT_SNAPSHOT_LAG_BREACH'));
  assert.equal(f.find((x) => x.code === 'CONTRACT_SNAPSHOT_LAG_BREACH').severity, 'warn');
});

test('실저장소 검사기가 오류 0으로 통과한다(CLI 종료코드 0)', () => {
  const res = runContractCheck({ root: ROOT });
  assert.equal(res.summary.errors, 0, res.findings.map((x) => x.message).join('\n'));
  assert.equal(res.summary.ok, true);
  const out = execFileSync(process.execPath, ['tools/check_data_contract_1b.mjs', '--json'], { cwd: ROOT, encoding: 'utf8' });
  const parsed = JSON.parse(out);
  assert.equal(parsed.summary.ok, true);
  assert.equal(parsed.contract.version, contract.version);
});

test('검사기는 보호 대상 파일을 읽거나 쓰지 않는다(diff 0)', () => {
  const protectedFiles = ['data/cycle.json', 'data/backtest.json', 'data/r36-shadow-log.json', 'data/r39-kr-c1-shadow-log.json', 'data/market-calendars.json', 'data/roadmap-90-p0-evidence.json'];
  const before = protectedFiles.map((p) => [p, fs.statSync(path.join(ROOT, p)).mtimeMs, sha(p)]);
  const appBefore = fs.readdirSync(path.join(ROOT, 'app')).filter((f) => fs.statSync(path.join(ROOT, 'app', f)).isFile()).sort().map((f) => [f, sha(`app/${f}`)]);
  runContractCheck({ root: ROOT });
  execFileSync(process.execPath, ['tools/check_data_contract_1b.mjs'], { cwd: ROOT, encoding: 'utf8' });
  const after = protectedFiles.map((p) => [p, fs.statSync(path.join(ROOT, p)).mtimeMs, sha(p)]);
  assert.deepEqual(after, before, '보호 대상 파일의 해시·mtime 이 바뀌면 안 된다');
  const appAfter = fs.readdirSync(path.join(ROOT, 'app')).filter((f) => fs.statSync(path.join(ROOT, 'app', f)).isFile()).sort().map((f) => [f, sha(`app/${f}`)]);
  assert.deepEqual(appAfter, appBefore, 'app/ 이 바뀌면 안 된다');
});

test('요약 함수는 오류/경고를 구분한다', () => {
  const s = summarize([
    { severity: 'error' },
    { severity: 'warn' },
    { severity: 'warn' },
  ]);
  assert.deepEqual(s, { errors: 1, warnings: 2, ok: false, total: 3 });
  assert.equal(summarize([]).ok, true);
});

test('계약 인덱스는 시리즈 id 중복을 허용하지 않는다', () => {
  const broken = JSON.parse(JSON.stringify(contract));
  broken.series.us.push({ ...broken.series.us[0] });
  assert.throws(() => indexSeries(broken), /중복/);
});
