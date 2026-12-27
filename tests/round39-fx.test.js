/**
 * 39) 통화·환헤지 트랙 — 동일 기초자산(S&P500) 환노출 vs 환헤지 vs 50/50 잠금.
 *
 * 사전 등록 `docs/r39-fx-preregistration.md`(선커밋 597afaa, 보완 d0b3d35)을 지키는지 고정한다.
 *
 *  ① 사전 등록 선커밋·핵심 조항(후보 3개·구간 3개·A1 40.0%·Q1~Q5·C0/C+50/C_inv·금지 사항)이 문서에 있다.
 *  ② 산출물의 조건이 사전 등록 상수와 같다(후보·보수·계좌·문턱·시나리오).
 *  ③ R과 S가 겹치지 않는다(경계 2022-11-24 / 2022-11-25) · 합산 수치가 없다.
 *  ④ S 합성식을 원천 스냅숏에서 다시 계산하면 저장된 계열과 같다(수식 잠금).
 *  ⑤ R·S·R2 지표를 저장된 계열에서 다시 계산하면 저장된 값과 같다(엔진·계좌 규칙 잠금).
 *  ⑥ 게이트·Q1~Q5·판정을 저장된 수치에서 다시 계산하면 저장된 판정과 같다.
 *  ⑦ 헤지 비용이 비싸질수록 H0의 Calmar가 나빠진다(시나리오 방향 고정).
 *  ⑧ R2 원천 오류 1건이 제거되지 않고 병기됐다.
 *  ⑨ 36R 섀도우·39R C1 섀도우 모듈을 import하지 않고, 보호 파일 SHA-256이 불변이다.
 *  ⑩ 37R/38R 원본 산출물이 바뀌지 않았다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { checkLiveSnapshot } from '../tools/lib/live-update-guard.mjs';
import { LEDGER_FILES, assertLedgerAppendOnly } from './ledger-append-only.mjs';
import {
  PREREG,
  WINDOWS,
  TICKERS,
  FEES,
  CANDIDATES,
  ACCOUNT_RULES,
  LIMITS,
  SCENARIOS,
  BASE_COST,
  buildSynthetic,
  runCandidate,
  summarize,
  gatesOf,
  qConditions,
  decide,
} from '../tools/r39_fx_backtest.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA_PATH = path.join(ROOT, 'data', 'r39-fx.json');
const SNAP_PATH = path.join(ROOT, 'data', 'r39-fx-baseline.json');
const SCRIPT_PATH = path.join(ROOT, 'tools', 'r39_fx_backtest.mjs');
const PREREG_PATH = path.join(ROOT, 'docs', 'r39-fx-preregistration.md');
const REPORT_PATH = path.join(ROOT, 'docs', 'r39-fx-report.md');

const DATA = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
const SNAP = JSON.parse(fs.readFileSync(SNAP_PATH, 'utf8'));
const PREREG_DOC = fs.readFileSync(PREREG_PATH, 'utf8');
const REPORT = fs.readFileSync(REPORT_PATH, 'utf8');
const SCRIPT = fs.readFileSync(SCRIPT_PATH, 'utf8');
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

/* 보호 파일 — 사전 등록 §9: 이 라운드가 한 글자도 바꾸지 않는다.
 * data/backtest.json 은 update-data 가 매일 갱신하는 라이브 파일이라 고정 해시 대신
 * 39R 합의 A·B항 후속(2026-12-17)의 라이브 갱신 가드로 검증한다(기록 스냅숏과 같거나,
 * 지정 워크플로의 기록된 갱신이어야 한다). data/r39-kr-c1-shadow-log.json 은
 * 39R 합의 A·C·E항 운용 상태 표기만 병기해 해시가 갱신됐다(판정 수치·관측 0개월 불변). */
const PROTECTED = {
  'data/r39-kr-c1-shadow-baseline.json': 'b0590156767acedc2ac7805d831dd6d267c381215c8f0601ab25134457fe2a07',
  'data/r37-kr-p1.json': '7031efd3ad0ba16fedc7cbcdd3b6346613ac56aa926d9939e8dafd532ae891bf',
  'data/r38-kr.json': '6d7d885bc09df1c62d2019300f1f421cbb0785b112e3884daab921a1f3064a88',
  'docs/r38-investigation.json': '7db1b78cb746fd1c64db2da7ee0f47803f0bf4a41326b1c9ca4d4973a70037cd',
};
const R38_FIXTURE = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'r38-kr-locked-fixture.json'), 'utf8'));

test('39R FX ① 사전 등록 — 선커밋·핵심 조항이 문서에 고정돼 있다', () => {
  assert.equal(DATA.preregistration.doc, 'docs/r39-fx-preregistration.md');
  assert.match(DATA.preregistration.commit, /^[0-9a-f]{7,40}$/);
  assert.equal(DATA.preregistration.commit, PREREG.commit);
  for (const needle of [
    '| **U0** | **100% 환노출**',
    '| **H0** | **100% 환헤지**',
    '| **M5** | **50 : 50 고정 혼합**',
    '**R** | **2022-11-25**',
    '**S** | **2006-01-02**',
    '**2022-11-24**',
    '**R2** | **2015-05-29**',
    '`≤ 40.0%`',
    '`≥ −20.0%`',
    '`≤ 60.0개월`',
    '**Q1**',
    '**Q2**',
    '**Q3**',
    '**Q4**',
    '**Q5**',
    '**C+50**',
    '**C_inv**',
    '**결과를 본 뒤 유리한 쪽을 고르는 것 금지**',
    '합성 국고3Y·합성 단기금리(`SYNTH_*`)**: 쓰지 않는다',
    '**구간을 합치지 않는다.**',
    '**판정은 C0·C+50만**',
    '**첫 거래일 값을 각 다리 10,000원으로 정규화**',
    '**게이트의 성격(사전 명시)**',
  ]) {
    assert.ok(PREREG_DOC.includes(needle), `사전 등록 누락: ${needle}`);
  }
  /* 리포트가 선커밋 해시와 판정을 담고 있다 */
  assert.ok(REPORT.includes('597afaa'), '리포트에 선커밋 해시가 없다');
  assert.ok(REPORT.includes('현행 유지'), '리포트에 판정이 없다');
});

test('39R FX ② 조건 — 후보·보수·계좌·문턱·시나리오가 사전 등록 상수와 같다', () => {
  const c = DATA.conditions;
  assert.deepEqual(Object.keys(c.candidates).sort(), ['H0', 'M5', 'U0']);
  assert.deepEqual(c.candidates.U0, { UH: 100, H: 0 });
  assert.deepEqual(c.candidates.H0, { UH: 0, H: 100 });
  assert.deepEqual(c.candidates.M5, { UH: 50, H: 50 });
  assert.equal(c.fees.UH, 0.000068); // 0.0068%
  assert.equal(c.fees.H, 0.0007); // 0.07%
  assert.equal(c.account.dcaKrw, 1_000_000);
  assert.equal(c.account.costBps, 10);
  assert.equal(c.account.bandPp, 5);
  assert.equal(c.account.lotSize, 1);
  assert.equal(c.account.taxRate, 0);
  assert.equal(c.limits.A1, 40.0);
  assert.equal(c.limits.A3, -20.0);
  assert.equal(c.limits.A4, 60.0);
  assert.deepEqual(c.scenarios.map((s) => s.code), ['C0', 'C+50', 'C+100', 'C-50', 'C-100', 'C_inv']);
  assert.equal(c.baseCostBps, 10);
  /* 도구 상수와 파일이 어긋나지 않는다 */
  assert.equal(LIMITS.A1, 40.0);
  assert.equal(FEES.H, 0.0007);
  assert.equal(ACCOUNT_RULES.bandPp, 5);
  assert.equal(BASE_COST, 10);
});

test('39R FX ③ 구간 — R과 S가 겹치지 않고, 합산 수치가 없다', () => {
  const { R, S, R2 } = DATA.conditions.windows;
  assert.equal(R.start, '2022-11-25');
  assert.equal(R.end, '2026-12-16');
  assert.equal(S.start, '2006-01-02');
  assert.equal(S.end, '2022-11-24');
  assert.equal(R2.start, '2015-05-29');
  /* 경계: S의 마지막 거래일 < R의 첫 거래일 */
  assert.ok(DATA.results.S.series.dates.at(-1) < DATA.results.R.series.dates[0], 'S와 R이 겹친다');
  assert.ok(DATA.results.S.series.dates.at(-1) <= '2022-11-24');
  assert.equal(DATA.results.R.series.dates[0], '2022-11-25');
  assert.equal(DATA.results.R.series.dates.at(-1), '2026-12-16');
  /* 통합(T) 수치를 만들지 않았다 */
  assert.equal(DATA.results.T, undefined);
  assert.ok(!Object.keys(DATA.results).some((k) => /combined|total|T$/.test(k)), '합산 구간이 생겼다');
});

test('39R FX ④ 합성식 — 원천 스냅숏에서 다시 계산하면 저장된 S 계열과 같다', () => {
  const series = (name) => {
    const s = SNAP.series[name];
    return { dates: s.dates, values: s.values };
  };
  const spx = series('^SP500TR');
  const fx = series('DEXKOUS');
  const dff = series('DFF');
  const kr = series('ECOS:722Y001/0101000');
  const rebuilt = buildSynthetic({
    spx: { rows: spx.dates.map((d, i) => ({ d, c: spx.values[i] })) },
    fx: { rows: fx.dates.map((d, i) => ({ d, v: fx.values[i] })) },
    dff: { rows: dff.dates.map((d, i) => ({ d, v: dff.values[i] })) },
    krMonthly: { rows: kr.dates.map((d, i) => ({ month: d, v: kr.values[i] })) },
    scenario: SCENARIOS[0],
    start: WINDOWS.S.start,
    end: WINDOWS.S.end,
  });
  const stored = DATA.results.S.series;
  assert.equal(rebuilt.dates.length, stored.dates.length, 'S 거래일 수가 다르다');
  assert.equal(rebuilt.dates[0], stored.dates[0]);
  assert.equal(rebuilt.dates.at(-1), stored.dates.at(-1));
  let maxDiff = 0;
  for (let i = 0; i < stored.dates.length; i += 1) {
    assert.equal(rebuilt.dates[i], stored.dates[i]);
    maxDiff = Math.max(maxDiff, Math.abs(rebuilt.UH[i] / stored.UH[i] - 1), Math.abs(rebuilt.H[i] / stored.H[i] - 1));
  }
  assert.ok(maxDiff < 1e-4, `합성식 재현 실패: 최대 상대오차 ${maxDiff}`);
  /* 정규화: 첫 값이 10,000 */
  assert.equal(stored.UH[0], 10000);
  assert.equal(stored.H[0], 10000);
});

test('39R FX ⑤ 지표 — 저장된 계열에서 다시 계산해도 같은 값이다', () => {
  const check = (win, name, series) => {
    const sim = runCandidate({ name, dates: series.dates, prices: { UH: series.UH, H: series.H }, start: WINDOWS[win].start, end: WINDOWS[win].end });
    const s = summarize(sim);
    const stored = win === 'S' ? DATA.results.S.metrics[name].C0 : DATA.results[win].metrics[name];
    assert.equal(s.cagr, stored.cagr, `${win}/${name} CAGR`);
    assert.equal(s.mdd, stored.mdd, `${win}/${name} MDD`);
    assert.equal(s.calmar, stored.calmar, `${win}/${name} Calmar`);
    assert.equal(s.worst3y?.pct ?? null, stored.worst3y?.pct ?? null, `${win}/${name} 최악3년`);
    assert.equal(s.underwater?.months ?? null, stored.underwater?.months ?? null, `${win}/${name} 수중`);
    return s;
  };
  check('R', 'U0', DATA.results.R.series);
  check('R', 'H0', DATA.results.R.series);
  check('R', 'M5', DATA.results.R.series);
  check('S', 'U0', DATA.results.S.series);
  check('S', 'H0', DATA.results.S.series);
  check('S', 'M5', DATA.results.S.series);
  check('R2', 'U0', DATA.results.R2.series);
  /* MDD 기준은 일별 단위가치(납입 제거) — 평가액 기준이 아니다 */
  assert.ok(Math.abs(DATA.results.S.metrics.H0.C0.mdd) > 50, 'S H0 MDD(2008)가 −50%를 넘지 않는다');
});

test('39R FX ⑥ 게이트·Q1~Q5·판정 — 저장된 수치에서 다시 계산해도 같은 결론이다', () => {
  const attach = (rows, wk) => Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, { ...v, gates: gatesOf(v, wk) }]));
  const R = attach(DATA.results.R.metrics, 'R');
  const S = attach({ U0: DATA.results.S.metrics.U0.C0, H0: DATA.results.S.metrics.H0.C0, M5: DATA.results.S.metrics.M5.C0 }, 'S');
  const Sstress = { U0: DATA.results.S.metrics.U0['C+50'], H0: DATA.results.S.metrics.H0['C+50'], M5: DATA.results.S.metrics.M5['C+50'] };
  const qH = qConditions({ R, S, Sstress, cand: 'H0' });
  const qM = qConditions({ R, S, Sstress, cand: 'M5' });
  assert.deepEqual(qH, DATA.judgment.q.H0);
  assert.deepEqual(qM, DATA.judgment.q.M5);
  /* 사전 등록 규칙: Q1~Q5 전부 충족해야 자격 */
  assert.equal(qH.eligible, false);
  assert.equal(qM.eligible, false);
  /* R에서 A4는 측정 불가(48.8개월) */
  assert.equal(R.U0.gates.A4.measurable, false);
  assert.equal(S.U0.gates.A4.measurable, true);
  /* 결정 함수도 같은 답을 낸다 */
  const bestOf = (rows) => Object.entries(rows).sort((a, b) => (b[1].calmar ?? -9) - (a[1].calmar ?? -9))[0][0];
  const view = (rows) => ({ ...rows, q: { H0: qH, M5: qM }, bestAmongAll: bestOf(rows), bestOf: (l) => [...l].sort((a, b) => (rows[b].calmar ?? -9) - (rows[a].calmar ?? -9))[0] });
  const decision = decide({ R: view(R), S: view(S) });
  assert.equal(decision.verdict, DATA.judgment.decision.verdict);
  assert.equal(decision.pick, DATA.judgment.decision.pick);
  assert.equal(decision.verdict, '현행 유지');
  assert.equal(decision.pick, 'U0');
  /* U0가 두 구간 Calmar 1위 */
  assert.equal(DATA.judgment.bestCalmar.R, 'U0');
  assert.equal(DATA.judgment.bestCalmar.S, 'U0');
});

test('39R FX ⑦ 시나리오 — 헤지 비용이 비싸질수록 H0 Calmar가 나빠진다', () => {
  const m = (code) => DATA.results.S.metrics.H0[code];
  assert.ok(m('C-100').calmar > m('C-50').calmar);
  assert.ok(m('C-50').calmar > m('C0').calmar);
  assert.ok(m('C0').calmar > m('C+50').calmar);
  assert.ok(m('C+50').calmar > m('C+100').calmar);
  /* U0는 시나리오에 영향받지 않는다(헤지 다리에만 적용) */
  const u = (code) => DATA.results.S.metrics.U0[code];
  for (const code of ['C+50', 'C+100', 'C-50', 'C-100', 'C_inv']) assert.equal(u(code).cagr, u('C0').cagr);
  /* 역전월 시나리오는 C0와 C+100 사이에 있다 */
  assert.ok(m('C_inv').calmar < m('C0').calmar);
  /* 비용 가정을 바꿔도 순위는 그대로 */
  for (const code of ['C0', 'C+50', 'C+100', 'C-50', 'C-100', 'C_inv']) {
    assert.ok(DATA.results.S.metrics.U0[code].calmar > DATA.results.S.metrics.H0[code].calmar, `${code}에서 순위가 뒤집혔다`);
  }
  /* 거래비용 민감도에서도 순위 불변 */
  for (const cost of Object.keys(DATA.costSensitivity)) {
    const row = DATA.costSensitivity[cost];
    assert.ok(row.U0.R.calmar > row.H0.R.calmar, `${cost}bp R 순위 역전`);
    assert.ok(row.U0.S.calmar > row.H0.S.calmar, `${cost}bp S 순위 역전`);
  }
});

test('39R FX ⑧ R2 원천 오류 — 제거하지 않고 병기했고, 중립화 값도 남겼다', () => {
  const art = DATA.results.R2.artifact;
  assert.equal(art.length, 1);
  assert.equal(art[0].date, '2016-05-31');
  assert.equal(art[0].key, 'H');
  assert.ok(art[0].pct >= 25);
  /* 원 시리즈에는 그 날 값이 그대로 남아 있다 */
  const i = DATA.results.R2.series.dates.indexOf('2016-05-31');
  assert.equal(DATA.results.R2.series.H[i], art[0].value);
  /* 중립화·보수정렬 변형이 함께 기록됐다 */
  for (const name of ['U0', 'H0', 'M5']) {
    assert.ok(DATA.results.R2.artifactNeutralized[name].calmar != null);
    assert.ok(DATA.results.R2.artifactNeutralizedFeeEqualized[name].calmar != null);
  }
  /* R2는 판정에 쓰지 않는다 — 판정 근거는 R·S만 */
  assert.ok(DATA.judgment.basis.includes('Q1~Q5'));
  assert.ok(!JSON.stringify(DATA.judgment.q).includes('R2'));
});

test('39R FX ⑨ 분리 — C1 섀도우·36R 모듈 미사용 · 보호 파일 SHA-256 불변', () => {
  /* 스크립트가 다른 라운드 원장·모듈을 건드리지 않는다 */
  assert.ok(!SCRIPT.includes('r39_kr_c1_shadow_log'), 'C1 모듈을 import 한다');
  assert.ok(!SCRIPT.includes('r36_shadow_log'), '36R 모듈을 import 한다');
  assert.ok(!/readFileSync\([^)]*backtest\.json/.test(SCRIPT), 'backtest.json 을 읽는다');
  assert.ok(!/from '[^']*r3[0-9]_[^']*'/.test(SCRIPT), '다른 라운드 모듈을 import 한다');
  /* 도구가 쓰는 파일은 자기 것뿐 */
  assert.match(SCRIPT, /r39-fx\.json/);
  assert.match(SCRIPT, /r39-fx-baseline\.json/);
  for (const [rel, hash] of Object.entries(PROTECTED)) {
    assert.equal(sha256(path.join(ROOT, rel)), hash, `${rel} 가 바뀌었다`);
  }
  /* 2026-12-27(P0-A2) — 36R·39R 원장은 전체 해시 대신 과거 행 불변(append-only)로 잠근다. */
  for (const rel of LEDGER_FILES) assertLedgerAppendOnly(assert, rel);
  /* 라이브 data/backtest.json — 기록 스냅숏 그대로이거나 지정 워크플로의 기록된 갱신만 허용 */
  const live = checkLiveSnapshot(ROOT, R38_FIXTURE.sourceSnapshot);
  assert.equal(live.ok, true, `라이브 스냅숏 검증 실패: ${live.errors.join(' / ')}`);
  /* 원천 스냅숏은 이 트랙 전용 계열 8개만 담는다 */
  assert.equal(SNAP.kind, 'r39-fx-baseline');
  assert.deepEqual(Object.keys(SNAP.series).sort(), ['143850.KS', '219480.KS', '360750.KS', '448290.KS', '^SP500TR', 'DEXKOUS', 'DFF', 'ECOS:722Y001/0101000'].sort());
  for (const s of Object.values(SNAP.series)) {
    assert.match(s.sha256, /^[0-9a-f]{64}$/);
    assert.equal(s.n, s.dates.length);
    assert.equal(s.n, s.values.length);
  }
  assert.equal(SNAP.series['360750.KS'].first, '2020-08-07');
  assert.equal(SNAP.series['448290.KS'].first, '2022-11-25');
  assert.equal(SNAP.series['143850.KS'].first, '2011-07-18');
  assert.equal(SNAP.series['219480.KS'].first, '2015-05-29');
});

test('39R FX ⑩ 37R/38R·39R C1 산출물 불변 · 앱/엔진 무수정', () => {
  /* 37R·38R 리포트·사전 등록이 그대로 있다 */
  for (const rel of ['docs/r37-kr-p1-preregistration.md', 'docs/r37-kr-p1-report.md', 'docs/r38-kr-preregistration.md', 'docs/r38-kr-report.md', 'docs/r39-kr-c1-preregistration.md', 'data/r39-kr-c1-shadow-log.json']) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `${rel} 없음`);
  }
  /* 이 라운드는 앱 번들·서비스워커를 만들지 않는다 */
  assert.ok(!SCRIPT.includes('app/'), '앱 번들을 건드린다');
  assert.ok(!SCRIPT.includes('sw.js'), '서비스워커를 건드린다');
  /* 무결성 기록 */
  const R = DATA.integrity.find((x) => x.window === 'R');
  assert.equal(R.first, '2022-11-25');
  assert.equal(R.last, '2026-12-16');
  assert.equal(R.jumpsOver25Pct.length, 0);
  assert.equal(R.nulls, 0);
  const S = DATA.integrity.find((x) => x.window === 'S');
  assert.equal(S.jumpsOver25Pct.length, 0);
  assert.equal(S.nulls, 0);
});
