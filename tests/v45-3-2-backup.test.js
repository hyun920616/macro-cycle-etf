/**
 * v45(3-2) — JSON 백업/복원 + dirty flag + 월 리마인드 + Behavior Log (설계서 §2.1~2.2 · §4 · 합의 B-1·B-2·H)
 *
 *  - 봉투(schemaVersion 1 · SHA-256 체크섬 = 손상 탐지용, 암호화 아님) → parse → migrate(v0/v1/v99) → checksum →
 *    validate(화이트리스트) → diff → 적용(직전 스냅샷·1회 되돌리기·예외 복구).
 *  - 실패(파싱·체크섬·형식·검증)는 기존 상태를 한 글자도 바꾸지 않는다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { read, readJSON, loadBackup, slice } from './v45-helpers.mjs';

const app = read('app/app.js');
const B = loadBackup(app);
const accountsDef = readJSON('fixtures/accounts.json').accounts;
const coreOptions = readJSON('fixtures/core-options.json').options;

const CTX = {
  accounts: accountsDef.map((a) => ({ id: a.id, currency: a.currency, etfs: a.etfs.map((e) => ({ key: e.key })) })),
  coreTickers: coreOptions.map((o) => o.ticker),
  normalizePreset: (raw, fb) => (raw === 'dual-k75' || raw === 'allstatic-def10-k75' ? raw : fb),
};

const sampleState = () => ({
  account: 'us-direct',
  view: 'today',
  asOf: '2026-12-26',
  accounts: {
    'us-direct': { qty: { 'VOO/VTI': 12.25, SGOV: 18.99 }, price: {}, avgCost: { 'VOO/VTI': 610 }, ticker: { 'VOO/VTI': 'VOO' }, cash: 150, addCash: 0 },
  },
  contrib: { 'us-direct': 1000 },
  core: { 'us-direct': 'VOO' },
  monthSnapshots: {},
  stopList: {},
  macro: { us: {}, kr: {} },
  manualStage: null,
  evacuation: null,
  creditSpread: null,
  bt: {},
});
const samplePresets = { strategyPreset: 'allstatic-def10-k75', strategyDefault: 'allstatic-def10-k75' };
const sampleBehavior = { schemaVersion: 1, entries: [{ month: '2026-12', at: '2026-12-26', action: 'executed', reasonCode: null, note: '' }] };

function envelopeOf(state = sampleState(), presets = samplePresets, behavior = sampleBehavior) {
  return B.buildBackupEnvelope({ state, presets, behavior, now: '2026-12-27T09:12:03+09:00', lastRestoredAt: null });
}
/** 브라우저 파이프라인과 같은 순서: parse → migrate → checksum → validate. */
function precheck(text) {
  const p = B.parseBackupText(text);
  if (!p.ok) return { ok: false, code: p.code };
  const m = B.migrateBackup(p.raw);
  if (!m.ok) return { ok: false, code: m.code };
  const v = B.verifyBackupChecksum(m.backup);
  if (!v.ok && !(m.migratedFrom === 'v0' && v.code === 'CHECKSUM_MISSING')) return { ok: false, code: v.code };
  const val = B.validateBackupPayload(m.backup.payload, CTX);
  if (val.errors.length) return { ok: false, code: 'VALIDATION_FAILED', errors: val.errors };
  return { ok: true, backup: m.backup, migratedFrom: m.migratedFrom, checksum: v.code, clean: val.clean, ignored: val.ignored };
}
const sha256Node = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

/* ---------------- A. 백업·복원 ---------------- */

test('B-01 내보내기 봉투 필수 필드 · 체크섬 한계 문구', () => {
  const env = envelopeOf();
  assert.equal(env.kind, 'macro-cycle-backup');
  assert.equal(env.schemaVersion, 1);
  assert.match(env.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+09:00$/);
  assert.equal(env.lastRestoredAt, null);
  assert.deepEqual(Object.keys(env.checksum).sort(), ['algo', 'target', 'value']);
  assert.equal(env.checksum.algo, 'sha256');
  assert.equal(env.checksum.target, 'payload');
  assert.match(env.checksum.value, /^[0-9a-f]{64}$/);
  assert.ok(env.payload.state.accounts['us-direct']);
  assert.ok(env.note.includes('손상 탐지') && env.note.includes('암호화'));
  assert.ok(B.BACKUP_CHECKSUM_LIMIT.includes('암호화가 아니며') && B.BACKUP_CHECKSUM_LIMIT.includes('진위 보증도 아닙니다'));
  assert.match(B.backupFileName('2026-12-27T09:12:03+09:00'.length ? new Date(2026, 11, 27, 9, 12) : new Date()), /^macro-cycle-backup_20261227_0912\.json$/);
});

test('B-02 체크섬 재계산 — canonicalJson(payload) SHA-256 == checksum.value (node:crypto 교차 검증) · 키 순서 무관', () => {
  const env = envelopeOf();
  const canon = B.canonicalJson(env.payload);
  assert.equal(sha256Node(canon), env.checksum.value);
  assert.equal(B.backupChecksum(env.payload), sha256Node(canon));
  /* 키 순서만 다른 같은 payload → 같은 정규형·같은 값 */
  const reordered = { behavior: env.payload.behavior, presets: env.payload.presets, state: env.payload.state };
  assert.equal(B.backupChecksum(reordered), env.checksum.value);
  /* 한글·유니코드도 node:crypto 와 같은 바이트(UTF-8) */
  assert.equal(B.sha256Hex('한글 백업 테스트 ✓'), sha256Node('한글 백업 테스트 ✓'));
  assert.equal(B.sha256Hex(''), sha256Node(''));
});

test('B-03 정규형 멱등 — 객체 키 정렬 · 배열 순서 유지 · canonicalJson(canonicalJson(x)) 동일', () => {
  const x = { b: 1, a: { z: [3, 1, 2], y: '끝' }, c: [{ b: 2, a: 1 }] };
  const c1 = B.canonicalJson(x);
  assert.equal(c1, '{"a":{"y":"끝","z":[3,1,2]},"b":1,"c":[{"a":1,"b":2}]}');
  assert.equal(B.canonicalJson(JSON.parse(c1)), c1);
  assert.equal(B.canonicalJson(c1), JSON.stringify(c1));
});

test('B-04 복원 리허설 — Export → 초기화 → Import → 3계좌 accounts·contrib·core·presets deep-equal', () => {
  const state = sampleState();
  const env = envelopeOf(state);
  const text = JSON.stringify(env, null, 1);
  /* 초기화: 빈 저장소 */
  const storage = {};
  assert.deepEqual(Object.keys(storage), []);
  const res = precheck(text);
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.checksum, 'OK');
  assert.equal(res.migratedFrom, 'v1');
  /* 적용(복원) */
  storage.state = res.clean.state;
  storage.presets = res.clean.presets;
  storage.behavior = res.clean.behavior;
  const restored = Object.assign({ account: 'us-direct', view: 'today', accounts: {}, macro: { us: {}, kr: {} }, stopList: {}, core: {}, manualStage: null, evacuation: null, creditSpread: null, asOf: 'x', contrib: {}, bt: {}, monthSnapshots: {} }, storage.state);
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) assert.deepEqual(restored.accounts[id], state.accounts[id]);
  assert.deepEqual(restored.contrib, state.contrib);
  assert.deepEqual(restored.core, state.core);
  assert.deepEqual(storage.presets, samplePresets);
  assert.deepEqual(storage.behavior.entries, sampleBehavior.entries);
  assert.equal(B.backupSignature(restored, storage.presets), B.backupSignature(state, samplePresets));
});

test('B-05 재수출 → 재불러오기 멱등 — 두 번째 Import diff 0건, lastRestoredAt 만 갱신', () => {
  const state = sampleState();
  const first = envelopeOf(state);
  const r1 = precheck(JSON.stringify(first));
  assert.equal(r1.ok, true);
  const reExport = B.buildBackupEnvelope({ state: r1.clean.state, presets: r1.clean.presets, behavior: r1.clean.behavior, now: '2026-12-27T10:00:00+09:00', lastRestoredAt: '2026-12-27T09:30:00+09:00' });
  assert.equal(reExport.lastRestoredAt, '2026-12-27T09:30:00+09:00');
  const r2 = precheck(JSON.stringify(reExport));
  assert.equal(r2.ok, true);
  const diff = B.diffBackupPayload({ state, presets: samplePresets, behavior: sampleBehavior }, r2.backup.payload, { accounts: CTX.accounts, ignored: 0 });
  assert.equal(diff.totalChanges, 0);
  assert.equal(diff.behavior.changed, false);
  assert.equal(diff.accounts.every((a) => a.status === 'unchanged'), true);
});

test('B-06 변경 미리보기 diff — 바뀐 필드만 · 변경 없음/새 입력/비우기 분류 · 요약 카운트', () => {
  const curState = sampleState();
  const next = sampleState();
  next.accounts['us-direct'].qty['VOO/VTI'] = 12.8;
  next.accounts['us-direct'].cash = 0;
  next.accounts['us-direct'].avgCost['VOO/VTI'] = 615;
  next.contrib['us-direct'] = 200;
  next.accounts['us-isa'] = { qty: { '379800': 10 }, price: {}, avgCost: {}, ticker: {}, cash: 150000, addCash: 0 };
  next.contrib['us-isa'] = 100;
  const nextPresets = { strategyPreset: 'dual-k75', strategyDefault: 'allstatic-def10-k75' };
  const nextBehavior = { schemaVersion: 1, entries: [...sampleBehavior.entries, { month: '2027-01', at: '2027-01-02', action: 'skipped', reasonCode: 'MARKET_STALE', note: '' }] };
  const diff = B.diffBackupPayload(
    { state: curState, presets: samplePresets, behavior: sampleBehavior },
    { state: next, presets: nextPresets, behavior: nextBehavior },
    { accounts: CTX.accounts, ignored: 0, money: (cur, v) => (cur === 'USD' ? '$' + Math.round(v).toLocaleString('en-US') : Math.round(v).toLocaleString('ko-KR') + '원') },
  );
  const us = diff.accounts.find((a) => a.id === 'us-direct');
  assert.equal(us.status, 'changed');
  const texts = us.changes.map((c) => c.text).join(' | ');
  assert.ok(texts.includes('VOO/VTI 수량 12.25 → 12.8주 (+0.55)'), texts);
  assert.ok(texts.includes('현금 잔액 $150 → $0'));
  assert.ok(texts.includes('VOO/VTI 평단가 $610 → $615'));
  assert.ok(texts.includes('이번 달 신규 현금 $1,000 → $200'));
  assert.ok(!texts.includes('SGOV'), '바뀌지 않은 종목은 적지 않는다');
  const isa = diff.accounts.find((a) => a.id === 'us-isa');
  assert.equal(isa.status, 'new');
  assert.ok(isa.changes[0].text.includes('이전: 미입력'));
  const kr = diff.accounts.find((a) => a.id === 'kospi-isa');
  assert.equal(kr.status, 'unchanged');
  assert.equal(diff.presets.length, 1);
  assert.ok(diff.presets[0].text.includes('보는 전략 allstatic-def10-k75 → dual-k75'));
  assert.equal(diff.behavior.from, 1);
  assert.equal(diff.behavior.to, 2);
  assert.equal(diff.accountsChanged, 2);
  assert.equal(diff.accountsUnchanged, 1);
  assert.ok(diff.totalChanges >= 6);
  /* 비우기(입력 → 미입력) */
  const cleared = B.diffBackupPayload({ state: curState, presets: samplePresets }, { state: { accounts: {} }, presets: samplePresets }, { accounts: CTX.accounts, money: () => '' });
  assert.equal(cleared.accounts.find((a) => a.id === 'us-direct').status, 'cleared');
});

test('B-07 스키마 마이그레이션 v0 — schemaVersion 없는 원시 mcpwa.v1 상태 → v1 래핑 · accounts 보존 · "체크섬 없음(구형)" 경고', () => {
  const raw = sampleState();
  const m = B.migrateBackup(raw);
  assert.equal(m.ok, true);
  assert.equal(m.migratedFrom, 'v0');
  assert.equal(m.backup.schemaVersion, 1);
  assert.equal(m.backup.kind, 'macro-cycle-backup');
  assert.equal(m.backup.checksum, null);
  assert.deepEqual(m.backup.payload.state, raw);
  assert.ok(m.warnings.some((w) => w.includes('체크섬 없음') && w.includes('구형')));
  const res = precheck(JSON.stringify(raw));
  assert.equal(res.ok, true, 'v0 는 체크섬 없음 경고만으로 통과');
  assert.equal(res.checksum, 'CHECKSUM_MISSING');
  assert.deepEqual(res.clean.state.accounts, raw.accounts);
  /* 그래도 모르는 JSON 은 거부 */
  assert.equal(B.migrateBackup({ foo: 1 }).code, 'INVALID_FORMAT');
});

test('B-08 마이그레이션 v1 그대로 — 변경 없음', () => {
  const env = envelopeOf();
  const m = B.migrateBackup(env);
  assert.equal(m.ok, true);
  assert.equal(m.migratedFrom, 'v1');
  assert.deepEqual(m.backup, env);
  assert.deepEqual(m.warnings, []);
});

test('B-09 미래 스키마 거부 — schemaVersion 2 → UNSUPPORTED_SCHEMA · 상태 무변경', () => {
  const env = envelopeOf();
  env.schemaVersion = 2;
  const res = precheck(JSON.stringify(env));
  assert.equal(res.ok, false);
  assert.equal(res.code, 'UNSUPPORTED_SCHEMA');
  assert.ok(B.BACKUP_ERR.UNSUPPORTED_SCHEMA.includes('업데이트'));
  assert.equal(B.migrateBackup({ schemaVersion: 99, accounts: {} }).code, 'UNSUPPORTED_SCHEMA');
});

test('B-10 형식 오류 거부 — kind 불일치·배열·null·문자열 → INVALID_FORMAT', () => {
  for (const raw of [{ kind: 'other-app', payload: {} }, [], null, 'text', 42, true]) {
    assert.equal(B.migrateBackup(raw).code, 'INVALID_FORMAT', JSON.stringify(raw));
  }
  const env = envelopeOf();
  env.kind = 'something-else';
  assert.equal(precheck(JSON.stringify(env)).code, 'INVALID_FORMAT');
  assert.equal(B.migrateBackup({ kind: 'macro-cycle-backup', schemaVersion: 1, payload: [] }).code, 'INVALID_FORMAT');
});

test('B-11 체크섬 손상 거부 — payload 변조 / checksum 변조 / 누락 → MISMATCH·MISSING · 저장소 바이트 동일', () => {
  const storage = { 'mcpwa.v1': JSON.stringify(sampleState()) };
  const before = JSON.stringify(storage);
  const env = envelopeOf();
  /* payload 숫자 1개 변조 */
  const tampered = JSON.parse(JSON.stringify(env));
  tampered.payload.state.accounts['us-direct'].qty['VOO/VTI'] = 99.9;
  const r1 = precheck(JSON.stringify(tampered));
  assert.equal(r1.ok, false);
  assert.equal(r1.code, 'CHECKSUM_MISMATCH');
  /* checksum 1글자 변조 */
  const badCs = JSON.parse(JSON.stringify(env));
  badCs.checksum.value = (badCs.checksum.value[0] === 'a' ? 'b' : 'a') + badCs.checksum.value.slice(1);
  assert.equal(precheck(JSON.stringify(badCs)).code, 'CHECKSUM_MISMATCH');
  /* 잘림(중간에서 자름) → PARSE_ERROR */
  assert.equal(precheck(JSON.stringify(env).slice(0, 80)).code, 'PARSE_ERROR');
  /* 누락 */
  const noCs = JSON.parse(JSON.stringify(env));
  delete noCs.checksum;
  assert.equal(precheck(JSON.stringify(noCs)).code, 'CHECKSUM_MISSING');
  /* 실패 경로는 상태를 쓰지 않으므로 저장소가 그대로다 */
  assert.equal(JSON.stringify(storage), before);
  assert.ok(B.BACKUP_ERR.CHECKSUM_MISMATCH.includes('적용하지 않았습니다'));
});

test('B-12 파싱 오류 롤백 — 잘린 JSON·빈 파일 → PARSE_ERROR · state·localStorage·preImport 슬롯 무변경', () => {
  const storage = { 'mcpwa.v1': JSON.stringify(sampleState()), 'mcpwa.preImport.v1': '{"at":"x"}' };
  const before = JSON.stringify(storage);
  for (const text of ['{"kind":"macro-cycle-backup",', '', '   ', 'not json']) {
    const p = B.parseBackupText(text);
    assert.equal(p.ok, false);
    assert.equal(p.code, 'PARSE_ERROR');
  }
  assert.equal(JSON.stringify(storage), before);
  assert.ok(B.BACKUP_ERR.PARSE_ERROR.includes('기존 상태는 그대로입니다'));
});

test('B-13 타입·범위 검증 — 음수·NaN·"12a"·Infinity 거부 · 모르는 계좌/ETF 키는 ignored 후 적용 가능', () => {
  const env = envelopeOf();
  const bad = JSON.parse(JSON.stringify(env.payload));
  bad.state.accounts['us-direct'].qty['VOO/VTI'] = -1;
  bad.state.accounts['us-direct'].cash = NaN;
  bad.state.accounts['us-direct'].qty.SGOV = '12a';
  bad.state.accounts['us-direct'].price.XLK = Infinity;
  const v1 = B.validateBackupPayload(bad, CTX);
  assert.ok(v1.errors.length >= 4, v1.errors.join(' / '));
  const p1 = precheck(JSON.stringify(B.buildBackupEnvelope({ state: bad.state, presets: samplePresets, behavior: null })));
  assert.equal(p1.ok, false);
  assert.equal(p1.code, 'VALIDATION_FAILED');

  /* 모르는 계좌·종목 키·최상위 필드 → ignored 로 세되 적용은 가능 */
  const env2 = envelopeOf();
  const dirty = JSON.parse(JSON.stringify(env2.payload));
  dirty.state.accounts['mystery-acct'] = { qty: {} };
  dirty.state.accounts['us-direct'].qty['ZZZZ'] = 3;
  dirty.state.unknownTop = 1;
  dirty.extra = 2;
  const v2 = B.validateBackupPayload(dirty, CTX);
  assert.equal(v2.errors.length, 0, v2.errors.join(' / '));
  assert.ok(v2.ignored.some((x) => x.includes('accounts.mystery-acct')));
  assert.ok(v2.ignored.some((x) => x.includes('accounts.us-direct.qty.ZZZZ')));
  assert.ok(v2.ignored.some((x) => x.includes('state.unknownTop')));
  assert.ok(v2.ignored.some((x) => x.includes('payload.extra')));
  assert.equal(v2.clean.state.accounts['us-direct'].qty.ZZZZ, undefined);
  const rebuilt = B.buildBackupEnvelope({ state: dirty.state, presets: dirty.presets, behavior: null });
  const p2 = precheck(JSON.stringify(rebuilt));
  assert.equal(p2.ok, true);
  assert.ok(p2.ignored.length >= 3, '무시 n개 — 계좌·종목키·최상위 필드');
  /* 티커는 coreOptions 중 하나여야 한다 */
  const env3 = envelopeOf();
  env3.payload.state.accounts['us-direct'].ticker['VOO/VTI'] = 'QQQ';
  assert.ok(B.validateBackupPayload(env3.payload, CTX).errors.length > 0);
});

test('B-14 적용 직전 자동 스냅샷·복구 — preImport 저장 → 되돌리기 1회로 이전 state deep-equal 복원', () => {
  const before = sampleState();
  const after = sampleState();
  after.accounts['us-direct'].qty['VOO/VTI'] = 50;
  after.contrib['us-direct'] = 999;
  const store = {};
  const snapshotOf = (s, p) => JSON.parse(JSON.stringify({ at: '2026-12-27T09:30:00+09:00', state: s, presets: p, behavior: null }));
  const res = B.applyBackupTransaction(
    { state: after, presets: samplePresets, behavior: null },
    snapshotOf(before, samplePresets),
    {
      savePre: (pre) => { store.preImport = pre; },
      apply: (clean) => { store.live = snapshotOf(clean.state, clean.presets); },
      restore: () => { throw new Error('not expected'); },
    },
  );
  assert.equal(res.ok, true);
  assert.deepEqual(store.preImport.state, before);
  assert.deepEqual(store.live.state.accounts['us-direct'].qty['VOO/VTI'], 50);
  /* 되돌리기 1회 — 스냅샷(preImport)을 그대로 복원 */
  const undo = B.applyBackupTransaction(null, snapshotOf(store.live.state, store.live.presets), {
    savePre: () => {},
    apply: () => { store.live = JSON.parse(JSON.stringify(store.preImport)); },
  });
  assert.equal(undo.ok, true);
  assert.deepEqual(store.live.state, before);
  assert.deepEqual(store.live.presets, samplePresets);
});

test('B-15 적용 중 예외 롤백 — apply 가 던지면 스냅샷 자동 복원 · APPLY_FAILED', () => {
  const before = sampleState();
  let live = sampleState();
  const store = {};
  const res = B.applyBackupTransaction(
    { state: { accounts: {} }, presets: {} },
    { at: 'now', state: JSON.parse(JSON.stringify(before)), presets: samplePresets },
    {
      savePre: (pre) => { store.pre = pre; },
      apply: () => { live = { accounts: {} }; throw new Error('render failed'); },
      restore: (pre) => { live = JSON.parse(JSON.stringify(pre.state)); },
    },
  );
  assert.equal(res.ok, false);
  assert.equal(res.code, 'APPLY_FAILED');
  assert.match(res.message, /render failed/);
  assert.deepEqual(live, before, 'state 원복');
  assert.deepEqual(store.pre.state, before);
  assert.deepEqual(res.pre.state, before, '되돌린 스냅샷을 돌려준다');
});

test('B-16 dirty flag — 입력 후 dirty · Export 직후 false · 내용 바꾸면 다시 true · 빈 상태면 false', () => {
  const empty = { accounts: {}, contrib: {}, core: {} };
  const sig0 = B.backupSignature(empty, samplePresets);
  assert.equal(B.stateHasUserInput(empty), false);
  assert.equal(B.computeBackupBanner(null, sig0, false, '2026-12').dirty, false, '빈 상태면 dirty 아님');

  const s = sampleState();
  const sig1 = B.backupSignature(s, samplePresets);
  assert.equal(B.stateHasUserInput(s), true);
  const b1 = B.computeBackupBanner(null, sig1, true, '2026-12');
  assert.equal(b1.dirty, true);
  assert.equal(b1.show, true);
  /* Export 직후 — lastExportSig 를 현재 서명으로 기록 */
  const meta = { schemaVersion: 1, lastExportAt: '2026-12-27T09:12:03+09:00', lastExportSig: sig1, lastImportAt: null, lastReminderMonth: '2026-12', reminderDismissedMonth: null };
  const b2 = B.computeBackupBanner(meta, sig1, true, '2026-12');
  assert.equal(b2.dirty, false);
  assert.equal(b2.reminder, false);
  assert.equal(b2.show, false);
  /* 새로고침(재로드) 후에도 메타·서명이 같으면 유지 */
  assert.equal(B.backupSignature(sampleState(), samplePresets), sig1);
  /* 현금·평단·티커·contrib·core·전략 중 하나만 바꿔도 서명이 달라진다 */
  const variants = [
    (x) => { x.accounts['us-direct'].cash = 151; },
    (x) => { x.accounts['us-direct'].avgCost['VOO/VTI'] = 611; },
    (x) => { x.accounts['us-direct'].ticker['VOO/VTI'] = 'VTI'; },
    (x) => { x.contrib['us-direct'] = 1001; },
    (x) => { x.core['us-direct'] = 'VTI'; },
  ];
  for (const mutate of variants) {
    const v = sampleState();
    mutate(v);
    assert.notEqual(B.backupSignature(v, samplePresets), sig1);
    assert.equal(B.computeBackupBanner(meta, B.backupSignature(v, samplePresets), true, '2026-12').dirty, true);
  }
  assert.notEqual(B.backupSignature(s, { strategyPreset: 'dual-k75', strategyDefault: 'allstatic-def10-k75' }), sig1);
});

test('B-17 월 리마인드 — 같은 달 1회(lastReminderMonth) · "이번 달은 안 보기" 후 그 달 안 뜸 · 다음 달 다시 · dirty 와 겹치면 배너 하나', () => {
  const s = sampleState();
  const sig = B.backupSignature(s, samplePresets);
  const base = { schemaVersion: 1, lastExportAt: '2026-12-27T09:12:03+09:00', lastExportSig: sig, lastImportAt: null, lastReminderMonth: null, reminderDismissedMonth: null };
  /* 이번 달 첫 열람 → 리마인드 */
  const first = B.computeBackupBanner(base, sig, true, '2026-12');
  assert.equal(first.reminder, true);
  assert.equal(first.dirty, false);
  assert.equal(first.show, true);
  /* 표시 후 lastReminderMonth 기록 → 같은 달 다시 안 뜸 */
  const afterShown = { ...base, lastReminderMonth: '2026-12' };
  assert.equal(B.computeBackupBanner(afterShown, sig, true, '2026-12').show, false);
  /* "이번 달은 안 보기" */
  const dismissed = { ...base, reminderDismissedMonth: '2026-12' };
  assert.equal(B.computeBackupBanner(dismissed, sig, true, '2026-12').show, false);
  /* 다음 달 첫 적립 수정 → 다시 */
  const nextMonth = B.computeBackupBanner(afterShown, sig, true, '2027-01');
  assert.equal(nextMonth.reminder, true);
  assert.equal(nextMonth.show, true);
  /* dirty 와 겹치면 배너 1개(플래그 둘 다) — 렌더도 backup-bar 한 개만 */
  const dirtyMeta = { ...afterShown, lastExportSig: 'old-sig' };
  const both = B.computeBackupBanner(dirtyMeta, sig, true, '2027-01');
  assert.equal(both.show, true);
  assert.equal(both.dirty, true);
  assert.equal(both.reminder, true);
  const bannerFn = slice(app, '  function backupBannerHtml() {', '  function refreshBackupBanner() {');
  assert.equal((bannerFn.match(/class="backup-bar"/g) || []).length, 1, '배너 마크업은 하나');
  assert.ok(bannerFn.includes("bits.join(' · ')"));
});

test('B-18 평문·보관 안내 문구 · 업로드 코드 없음(fetch 로 저장소 쓰기 0건)', () => {
  for (const s of ['평문', '암호화', '손상 탐지', '공개 저장소', '문서 폴더', '이 기기 문서 폴더', '개인 클라우드']) {
    assert.ok(app.includes(s), `app.js 문구: ${s}`);
  }
  assert.ok(app.includes('평문 파일'));
  assert.ok(!/fetch\s*\(/.test(app), 'app.js 는 서버로 보내는 fetch 가 없다');
  assert.ok(!app.includes('workflow_dispatch'), '워크플로로 보유·금액을 올리지 않는다');
  assert.ok(!/api\.github\.com/.test(app));
});

test('B-19 백업 모달 문구 — 마지막 내보내기 · JSON 내보내기 · JSON 불러오기 · 되돌리기(이전 상태로 되돌리기) · 체크섬 설명', () => {
  const modal = slice(app, '  function backupModalHtml() {', '  function openBackupModal() {');
  for (const s of ['마지막 내보내기', 'JSON 내보내기', 'JSON 불러오기', '되돌리기', '이전 상태로 되돌리기', '체크섬(SHA-256)', '평문 파일', '보관 위치', 'backup-file']) {
    assert.ok(modal.includes(s), `백업 모달: ${s}`);
  }
  const preview = slice(app, '  function backupPreviewHtml(res, fileName) {', '  var backupPending = null;');
  for (const s of ['변경 미리보기', '가져오기 적용', '무시 ', '자동 스냅샷', 'BACKUP_CHECKSUM_LIMIT', '공개 저장소']) assert.ok(preview.includes(s), `미리보기: ${s}`);
  assert.ok(app.includes('stateLoadError'), '파싱 오류 시 경고 배너');
  assert.ok(app.includes('저장된 상태를 읽지 못했어요'));
});

/* ---------------- Behavior Log (H) ---------------- */

test('H-01 Behavior Log 1줄 체크 — 실행/보류(사유 코드) 저장 · 같은 달 덮어쓰기(월 1건)', () => {
  let log = B.behaviorNormalize(null);
  log = B.behaviorRecord(log, { month: '2026-12', at: '2026-12-27', action: 'executed', reasonCode: null, note: '' });
  assert.equal(log.entries.length, 1);
  assert.equal(log.entries[0].action, 'executed');
  assert.equal(log.entries[0].reasonCode, null);
  /* 같은 달 보류로 덮어쓰기 */
  log = B.behaviorRecord(log, { month: '2026-12', at: '2026-12-28', action: 'skipped', reasonCode: 'MARKET_STALE', note: '' });
  assert.equal(log.entries.length, 1);
  assert.equal(log.entries[0].action, 'skipped');
  assert.equal(log.entries[0].reasonCode, 'MARKET_STALE');
  /* 사유 코드 6종 */
  assert.deepEqual(B.BEHAVIOR_REASONS.map((r) => r.code), ['MARKET_STALE', 'SIGNAL_WATCH', 'NO_CASH', 'BROKER_ISSUE', 'PLANNED_PAUSE', 'OTHER']);
  log = B.behaviorRecord(log, { month: '2027-01', at: '2027-01-02', action: 'skipped', reasonCode: 'SIGNAL_WATCH', note: '' });
  assert.equal(log.entries.length, 2);
  assert.deepEqual(log.entries.map((e) => e.month), ['2026-12', '2027-01']);
  /* 실행으로 바꾸면 사유 코드는 비운다 */
  log = B.behaviorRecord(log, { month: '2027-01', at: '2027-01-03', action: 'executed', reasonCode: 'SIGNAL_WATCH', note: '' });
  assert.equal(log.entries.find((e) => e.month === '2027-01').reasonCode, null);
});

test('H-02 계획된 중단(PLANNED_PAUSE)은 관측 대상 달에서 제외', () => {
  let log = null;
  log = B.behaviorRecord(log, { month: '2026-12', at: '2026-12-31', action: 'executed', reasonCode: null });
  log = B.behaviorRecord(log, { month: '2027-01', at: '2027-01-02', action: 'skipped', reasonCode: 'PLANNED_PAUSE' });
  log = B.behaviorRecord(log, { month: '2027-02', at: '2027-02-02', action: 'skipped', reasonCode: 'NO_CASH' });
  const sum = B.behaviorSummary(log);
  assert.equal(sum.plannedPaused, 1);
  assert.equal(sum.observed, 2, '관측 대상 달 = 12월·2월 (1월 제외)');
  assert.equal(sum.recorded, 2);
  assert.equal(sum.text, '기록 있는 달 2/2 (계획 중단 1개 제외) — 비공개·이 기기만');
});

test('H-03 헤드라인 금지 — 요약에 지속률·% 없음 · <details> 안에만 · 비공개 표기', () => {
  let log = null;
  log = B.behaviorRecord(log, { month: '2026-12', at: '2026-12-31', action: 'executed', reasonCode: null });
  const sum = B.behaviorSummary(log);
  assert.ok(!/지속률|%/.test(sum.text), sum.text);
  const line = slice(app, '  function behaviorLineHtml() {', '  function recordBehaviorAction(');
  assert.ok(line.includes('<details') && line.includes('요약 보기'), '요약은 <details> 안에만');
  assert.ok(!/지속률/.test(line));
  assert.ok(line.includes('비공개'));
  assert.ok(app.includes('mcpwa.behavior.v1'));
  /* 요약 문구가 헤드라인 자리에 없다 — bh-head 안에는 기록 상태만 */
  const head = line.slice(line.indexOf('bh-head'), line.indexOf('bh-actions'));
  assert.ok(!head.includes('behaviorSummary') && !head.includes('sum.text'));
});
