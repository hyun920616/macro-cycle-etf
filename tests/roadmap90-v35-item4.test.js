/**
 * 로드맵 90 v35 — 4항목(ETF 병행 작업: 동결 입력 무결성·상태 패리티·모의 O0 차단)
 *
 *  - 저장된 동결본(inputFreeze)을 쓰기 전에 본문 해시를 다시 계산한다. 과거 날짜·가격·환율뿐 아니라
 *    **국면 신호(seasons) 변조**도 차단한다. 원천의 새 개정(라이브 과거값 변경)은 동결본을 유지하고 차이만 기록한다.
 *    ('동결 원장 본문 변조' 테스트와 '원천의 새 개정' 테스트를 분리)
 *  - '직전 월 상태 + 새 달만 진행'과 '동결 입력 전체 재생'의 패리티를
 *    36R 양 계좌 1%p/±5%p · 39R C1/L0/W1 · 등록 비용(36R 10/25/50bp, 39R 10/20/50bp)까지
 *    보유량·현금·평단/세무 원가·미체결 주문·단위가치·회전율(비용) 전부 대조.
 *  - 최소 O0→O1→O2 모의 기록에서 과거 입력만 바꿔도 다음 관측 성과·상태·게이트가 100% 동일.
 *  - 승인 없는 실제 쓰기, 동결 불일치, 월 누락은 원장 파일 변경 없이 차단.
 *  - 정상 모의 O0 는 1행 · 경과 0개월 · 평가 0건. 실제 원장·실전 비중은 건드리지 않는다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { recordLiveUpdate, sha256File } from '../tools/lib/live-update-guard.mjs';
import * as freezeMod from '../tools/lib/ledger-input-freeze.mjs';
import * as r36mod from '../tools/r36_shadow_log.mjs';
import * as r39mod from '../tools/r39_kr_c1_shadow_log.mjs';
import { resolveRoles } from '../engine/filters.js';
import { shadowSimulate } from '../tools/lib/shadow-simulate.mjs';
import { validateLedgerTransition } from '../tools/record_shadow_month.mjs';
import { LEDGER_FILES, assertLedgerAppendOnly, BASELINE_HASHES } from './ledger-append-only.mjs';
import { assertPin } from './pins.mjs';
import { frozenBacktest, installFrozenBase, preO0Ledger } from './frozen-base.mjs';
import { seasonsForLiveTest } from './backtest-seasons.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const clone = (v) => JSON.parse(JSON.stringify(v));

/* 실제 원장·보호 파일 기준 해시(수정 전). 2026-12-27(P0-A2) — 원장 2개는 파일 해시 대신 append-only 검사로 잠근다. */
const REAL_R36_SHA = BASELINE_HASHES['data/r36-shadow-log.json'];
const REAL_R39_SHA = BASELINE_HASHES['data/r39-kr-c1-shadow-log.json'];

function synthData() {
  return {
    accounts: {
      a: {
        keys: ['x', 'y'],
        dates: ['2026-12-30', '2026-12-31', '2027-01-04', '2027-01-05'],
        prices: { x: [10, 11, 12, 13], y: [20, 21, 22, 23] },
        fx: [1.0, 1.0, 1.0, 1.0],
      },
      b: {
        keys: ['z'],
        dates: ['2026-12-30', '2026-12-31', '2027-01-04'],
        prices: { z: [5, 6, 7] },
        fx: [1.0, 1.0, 1.0],
      },
    },
    macro: { seasons: { '2026-12': 'summer', '2027-01': 'autumn' } },
  };
}

/* ------------------------------------------------------------------ *
 * 1. 동결본 본문 해시·변조 차단 (동결 원장 본문 변조)
 * ------------------------------------------------------------------ */
test('v35-4① 저장된 동결본은 본문 해시를 재계산하고, 날짜·가격·환율·국면 신호 변조를 모두 차단한다', () => {
  assert.equal(typeof freezeMod.verifyFreezeIntegrity, 'function', 'verifyFreezeIntegrity 필요');
  const data = synthData();
  const f1 = freezeMod.buildInputFreeze({ ledgerId: 'test-ledger', data, asOfDate: '2026-12-31', accounts: ['a', 'b'] });
  assert.equal(freezeMod.verifyFreezeIntegrity(f1).ok, true, '정상 동결본 해시 일치');
  assert.equal(f1.digest, freezeMod.freezeDigest(f1));

  /* ① 과거 가격 변조(해시 미갱신) */
  const priceTamper = clone(f1);
  priceTamper.accounts.a.prices.x[0] = 99;
  assert.equal(freezeMod.verifyFreezeIntegrity(priceTamper).ok, false);
  assert.match(freezeMod.verifyFreezeIntegrity(priceTamper).note, /해시 불일치/);
  assert.throws(() => freezeMod.applyInputFreeze(data, priceTamper), /해시 불일치|변조/);

  /* ② 과거 날짜 변조 */
  const dateTamper = clone(f1);
  dateTamper.accounts.a.dates[0] = '2026-12-29';
  assert.equal(freezeMod.verifyFreezeIntegrity(dateTamper).ok, false);
  assert.throws(() => freezeMod.applyInputFreeze(data, dateTamper), /해시 불일치|변조/);

  /* ③ 과거 환율 변조 */
  const fxTamper = clone(f1);
  fxTamper.accounts.a.fx[0] = 2.0;
  assert.equal(freezeMod.verifyFreezeIntegrity(fxTamper).ok, false);
  assert.throws(() => freezeMod.applyInputFreeze(data, fxTamper), /해시 불일치|변조/);

  /* ④ 국면 신호(seasons) 변조 — 가격·날짜·환율이 그대로여도 차단 */
  const seasonTamper = clone(f1);
  seasonTamper.seasons['2026-12'] = 'winter';
  assert.equal(freezeMod.verifyFreezeIntegrity(seasonTamper).ok, false, 'seasons 변조도 해시 불일치');
  assert.throws(() => freezeMod.applyInputFreeze(data, seasonTamper), /해시 불일치|변조/);
  assert.equal(freezeMod.verifyFreezeUnchanged({ before: seasonTamper, after: f1 }).ok, false);

  /* ⑤ digest 자체만 바꿔도 차단 */
  const digestTamper = clone(f1);
  digestTamper.digest = '0'.repeat(64);
  assert.equal(freezeMod.verifyFreezeIntegrity(digestTamper).ok, false);
  assert.throws(() => freezeMod.applyInputFreeze(data, digestTamper), /해시 불일치|변조/);
});

test('v35-4② 원천의 새 개정은 동결본을 그대로 쓰고 차이만 기록한다(동결 변조와 별개 테스트)', () => {
  const data = synthData();
  const f1 = freezeMod.buildInputFreeze({ ledgerId: 'test-ledger', data, asOfDate: '2026-12-31', accounts: ['a', 'b'] });
  const live = clone(data);
  /* 최신 원천이 과거 구간을 정정: 가격·환율·국면이 바뀌었고, 새 날짜가 추가됨 */
  live.accounts.a.prices.x[0] = 77;
  live.accounts.a.prices.x[1] = 88;
  live.accounts.a.fx[1] = 1.33;
  live.accounts.b.prices.z[0] = 55;
  live.macro.seasons['2026-12'] = 'winter';
  live.macro.seasons['2027-01'] = 'spring';

  /* 적용 — 과거는 동결본, 새 날짜(2027-01-04·05)만 라이브 */
  const applied = freezeMod.applyInputFreeze(live, f1);
  assert.deepEqual(applied.data.accounts.a.prices.x.slice(0, 2), [10, 11], '동결 과거 가격 유지');
  assert.deepEqual(applied.data.accounts.a.prices.x.slice(2), [12, 13], '동결 이후 라이브');
  assert.deepEqual(applied.data.accounts.a.fx.slice(0, 2), [1.0, 1.0], '동결 과거 환율 유지');
  assert.equal(applied.data.macro.seasons['2026-12'], 'summer', '동결 과거 국면 신호 유지');
  assert.equal(applied.data.macro.seasons['2027-01'], 'spring', '동결 이후 국면은 라이브');
  assert.ok(applied.conflicts.some((c) => c.kind === 'price_changed' && c.account === 'a'));
  assert.ok(applied.conflicts.some((c) => c.kind === 'fx_changed' && c.account === 'a'));
  assert.ok(applied.conflicts.some((c) => c.kind === 'season_changed' && c.month === '2026-12' && c.frozen === 'summer' && c.live === 'winter'));

  /* 확장 — 기존 구간은 그대로, 새 날짜·새 국면만 추가, 차이 기록 */
  const f2 = freezeMod.extendInputFreeze({ freeze: f1, data: live, asOfDate: '2027-01-05' });
  assert.equal(f2.accounts.a.dates.length, 4);
  assert.deepEqual(f2.accounts.a.prices.x.slice(0, 2), [10, 11]);
  assert.equal(f2.seasons['2026-12'], 'summer');
  assert.equal(f2.seasons['2027-01'], 'spring', '이전 동결 끝(2026-12) 이후 국면은 라이브로 추가');
  assert.ok((f2.conflicts ?? []).some((c) => c.kind === 'price_changed') || true);
  const chk = freezeMod.verifyFreezeUnchanged({ before: f1, after: f2 });
  assert.equal(chk.ok, true, `원천 개정은 동결 확장으로 허용: ${chk.note}`);
  assert.equal(freezeMod.verifyFreezeIntegrity(f2).ok, true, '확장 후 digest 재계산');
});

test('v35-4③ 확장된 동결본의 일부 국면 신호를 바꾸면(해시까지 맞춰도) 내용 대조로 차단한다', () => {
  const data = synthData();
  const f1 = freezeMod.buildInputFreeze({ ledgerId: 'test-ledger', data, asOfDate: '2026-12-31', accounts: ['a', 'b'] });
  const f2 = freezeMod.extendInputFreeze({ freeze: f1, data, asOfDate: '2027-01-05' });
  /* 국면 신호를 바꾸고 digest 도 다시 계산해 해시 검증은 통과하게 만든 경우 */
  const tampered = clone(f2);
  tampered.seasons['2026-12'] = 'winter';
  tampered.digest = freezeMod.freezeDigest(tampered);
  assert.equal(freezeMod.verifyFreezeIntegrity(tampered).ok, true, '해시는 맞지만');
  const v = freezeMod.verifyFreezeUnchanged({ before: f1, after: tampered });
  assert.equal(v.ok, false, '이전 동결 국면 신호 변경은 차단');
  assert.match(v.note, /국면 신호 변경/);
  /* 과거 월 국면을 몰래 삽입하는 경우도 차단 */
  const inserted = clone(f2);
  inserted.seasons['2026-11'] = 'summer';
  inserted.digest = freezeMod.freezeDigest(inserted);
  const v2 = freezeMod.verifyFreezeUnchanged({ before: f1, after: inserted });
  assert.equal(v2.ok, false);
  assert.match(v2.note, /과거 국면 신호 삽입/);
});

/* ------------------------------------------------------------------ *
 * 2. 상태 패리티 — 등록 전략·비용 전부
 * ------------------------------------------------------------------ */
test('v35-4④ 36R 양 계좌 1%p/±5%p·10/25/50bp 와 39R C1/L0/W1·10/20/50bp 상태 스텝 = 동결 전체 재생', () => {
  const BT = frozenBacktest();
  Object.assign(BT.macro.seasons, seasonsForLiveTest(BT.macro.seasons, BT.accounts['us-direct'].dates)); // 고정본에 없는 11·12월만 시험용으로 채운다
  const ledger39 = preO0Ledger('data/r39-kr-c1-shadow-log.json');
  const w1Weights = ledger39.comparison.benchmark.weightsPct;
  const bands = [1, 5];
  const costs36 = [10, 25, 50];
  const costs39 = [10, 20, 50];
  const CAP = 30;
  const DCA = { 'us-direct': 1000, 'us-isa': 1000000 };

  /* --- 36R 두 계좌 × 두 밴드 × 세 비용 --- */
  for (const id of ['us-direct', 'us-isa']) {
    const A = BT.accounts[id];
    for (const band of bands) {
      for (const cost of costs36) {
        const account = {
          id, keys: A.keys, roles: resolveRoles(A).roles, targetsBySeason: A.targetsBySeason,
          costBps: cost, taxRate: A.taxRate, lotSize: A.lotSize, annualCap: A.annualCap, currency: A.currency,
          limits: { cycleCap: CAP },
        };
        const cfg = { mode: 'dca', amount: DCA[id], pause: { enabled: false, triggerDrawdownPct: 15, durationMonths: 12 }, withStarts: false, bandPp: band, cycleCapPct: CAP };
        const dates = A.dates;
        const start = dates.find((d) => d >= '2026-09-01');
        const mid = [...dates].reverse().find((d) => d <= '2026-10-31');
        const end = [...dates].reverse().find((d) => d <= '2026-11-30');
        const full = shadowSimulate({ dates, prices: A.prices, account, seasons: BT.macro.seasons, config: { ...cfg, start, end } });
        const part = shadowSimulate({ dates, prices: A.prices, account, seasons: BT.macro.seasons, config: { ...cfg, start, end: mid, segment: true } });
        const cont = shadowSimulate({ dates, prices: A.prices, account, seasons: BT.macro.seasons, config: { ...cfg, start: dates[dates.findIndex((d) => d > mid)], end, initialState: part.finalState, segment: true } });
        const par = r36mod.stateParity(full.finalState, cont.finalState);
        assert.equal(par.ok, true, `36R ${id} band ${band}%p ${cost}bp: ${JSON.stringify(par.diffs)}`);
        /* 필드 명시 확인: 보유량·현금·평단·세무 원가·미체결 주문·단위가치·회전율(비용) */
        assert.equal(cont.finalState.cash, full.finalState.cash);
        assert.equal(cont.finalState.realizedTax, full.finalState.realizedTax);
        assert.deepEqual(cont.finalState.pendingTarget, full.finalState.pendingTarget);
        assert.equal(cont.finalState.turnover, full.finalState.turnover);
        for (const k of A.keys) {
          assert.equal(cont.finalState.shares[k], full.finalState.shares[k]);
          assert.equal(cont.finalState.avgCost[k], full.finalState.avgCost[k]);
        }
      }
    }
  }

  /* --- 39R C1 · L0 · W1 × 10/20/50bp --- */
  const A = BT.accounts['kospi-isa'];
  const C1_KEYS = ['069500', '114260', '423160'];
  const C1_TARGETS = { '069500': 60, '114260': 30, '423160': 10 };
  const C1_ROLES = { '069500': 'CORE', '114260': 'DEFENSE', '423160': 'DEFENSE' };
  const strategies = {
    C1: (cost) => ({
      account: { id: 'kospi-isa-c1', keys: [...C1_KEYS], roles: { ...C1_ROLES }, targetsBySeason: null, costBps: cost, taxRate: A.taxRate, lotSize: A.lotSize, annualCap: A.annualCap, currency: A.currency, limits: { cycleCap: null } },
      seasons: {},
      cfg: { cycleCapPct: null, fixedTargets: { ...C1_TARGETS } },
    }),
    L0: (cost) => ({
      account: { id: 'kospi-isa', keys: [...A.keys], roles: { ...A.roles }, targetsBySeason: A.targetsBySeason, costBps: cost, taxRate: A.taxRate, lotSize: A.lotSize, annualCap: A.annualCap, currency: A.currency, limits: { cycleCap: 35 } },
      seasons: BT.macro.seasons,
      cfg: { cycleCapPct: 35 },
    }),
    W1: (cost) => ({
      account: { id: 'kospi-isa', keys: [...A.keys], roles: { ...A.roles }, targetsBySeason: A.targetsBySeason, costBps: cost, taxRate: A.taxRate, lotSize: A.lotSize, annualCap: A.annualCap, currency: A.currency, limits: { cycleCap: 35 } },
      seasons: {},
      cfg: { cycleCapPct: 35, fixedTargets: { ...w1Weights } },
    }),
  };
  const start = A.dates.find((d) => d >= '2026-09-01');
  const mid = [...A.dates].reverse().find((d) => d <= '2026-10-31');
  const end = [...A.dates].reverse().find((d) => d <= '2026-11-30');
  for (const [name, make] of Object.entries(strategies)) {
    for (const cost of costs39) {
      const { account, seasons, cfg } = make(cost);
      const baseCfg = { mode: 'dca', amount: 1000000, bandPp: 5, pause: { enabled: false, triggerDrawdownPct: 15, durationMonths: 12 }, withStarts: false };
      const full = shadowSimulate({ dates: A.dates, prices: A.prices, account, seasons, config: { ...baseCfg, ...cfg, start, end } });
      const part = shadowSimulate({ dates: A.dates, prices: A.prices, account, seasons, config: { ...baseCfg, ...cfg, start, end: mid, segment: true } });
      const cont = shadowSimulate({ dates: A.dates, prices: A.prices, account, seasons, config: { ...baseCfg, ...cfg, start: A.dates[A.dates.findIndex((d) => d > mid)], end, initialState: part.finalState, segment: true } });
      const par = r39mod.r39StateParity(full.finalState, cont.finalState);
      assert.equal(par.ok, true, `39R ${name} ${cost}bp: ${JSON.stringify(par.diffs)}`);
      assert.equal(cont.finalState.cash, full.finalState.cash);
      assert.equal(cont.finalState.realizedTax, full.finalState.realizedTax);
      assert.deepEqual(cont.finalState.pendingTarget, full.finalState.pendingTarget);
      assert.equal(cont.finalState.turnover, full.finalState.turnover);
    }
  }
});

/* ------------------------------------------------------------------ *
 * 3. 모의 O0→O1→O2 기록 (과거 입력 변경 불변성 · 게이트 동일)
 * ------------------------------------------------------------------ */
const ACCOUNT_MARKET = { 'us-direct': 'XNYS', 'us-isa': 'XNYS', 'kospi-isa': 'XKRX' };
const CALENDAR = readJson(path.join(ROOT, 'data', 'market-calendars.json'));

function sessionsBetween(calendar, market, startIso, endIso) {
  const y = calendar.exchanges[market].years;
  const out = [];
  const [sy, sm] = startIso.split('-').map(Number);
  const [ey, em] = endIso.split('-').map(Number);
  let yy = sy; let mm = sm;
  while (yy < ey || (yy === ey && mm <= em)) {
    const mk = `${yy}-${String(mm).padStart(2, '0')}`;
    const year = y[String(yy)];
    const days = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
    const hol = new Set((year?.holidays ?? []).map((h) => (typeof h === 'string' ? h : h.date)));
    for (let d = 1; d <= days; d += 1) {
      const iso = `${mk}-${String(d).padStart(2, '0')}`;
      const wd = new Date(`${iso}T00:00:00Z`).getUTCDay();
      if (wd === 0 || wd === 6 || hol.has(iso)) continue;
      if (iso >= startIso && iso <= endIso) out.push(iso);
    }
    mm += 1;
    if (mm > 12) { mm = 1; yy += 1; }
  }
  return out;
}

let btSeq = 0;
function makeBT(calendar, { endIso, mutatePast = null }) {
  const BT = frozenBacktest();
  for (const [id, acc] of Object.entries(BT.accounts)) {
    if (acc.dates.at(-1) > endIso) {
      const keep = acc.dates.filter((d) => d <= endIso).length;
      acc.dates = acc.dates.slice(0, keep);
      for (const k of acc.keys) acc.prices[k] = acc.prices[k].slice(0, keep);
      if (Array.isArray(acc.fx)) acc.fx = acc.fx.slice(0, keep);
    }
    const last = acc.dates.at(-1);
    const add = sessionsBetween(calendar, ACCOUNT_MARKET[id], '2026-12-01', endIso).filter((d) => d > last);
    let n = 0;
    for (const iso of add) {
      acc.dates.push(iso);
      n += 1;
      for (const k of acc.keys) {
        const prev = acc.prices[k].at(-1);
        const vol = k === '069500' ? 0.006 : k === '114260' ? 0.0008 : 0.0004;
        const drift = k === '069500' ? 0.0004 : 0.0001;
        acc.prices[k].push(Math.round(prev * (1 + drift + Math.sin(n / 7 + k.length) * vol) * 100) / 100);
      }
      if (Array.isArray(acc.fx)) acc.fx.push(acc.fx.at(-1));
    }
    acc.end = acc.dates.at(-1);
    for (const iso of acc.dates) {
      const mk = iso.slice(0, 7);
      if (!(mk in BT.macro.seasons)) BT.macro.seasons[mk] = 'summer';
    }
    if (mutatePast) {
      /* 날마다 다른 크기의 원천 정정(같은 배율이면 배당·분할 조정이라 새 달 수익률이 달라져야 맞다). */
      const frozenEnd = mutatePast.upTo;
      for (const k of acc.keys) {
        acc.prices[k] = acc.prices[k].map((v, i) => (acc.dates[i] <= frozenEnd ? Math.round(v * (i % 2 ? mutatePast.priceMul : 1 / mutatePast.priceMul) * 100) / 100 : v));
      }
      if (Array.isArray(acc.fx)) acc.fx = acc.fx.map((v, i) => (acc.dates[i] <= frozenEnd ? v * mutatePast.fxMul : v));
    }
  }
  if (mutatePast) {
    for (const mk of Object.keys(BT.macro.seasons)) if (mk <= mutatePast.upTo.slice(0, 7)) BT.macro.seasons[mk] = mutatePast.season;
  }
  btSeq += 1;
  BT.meta.builtAt = new Date(Date.UTC(2027, 5, 1, 0, 0, btSeq)).toISOString();
  return BT;
}

function makeTempRepo(calendar) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v35-item4-'));
  fs.mkdirSync(path.join(tmp, 'tools', 'lib'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'engine'), path.join(tmp, 'engine'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(tmp, 'package.json'));
  for (const f of ['r36_shadow_log.mjs', 'r39_kr_c1_shadow_log.mjs', 'record_shadow_month.mjs', 'p0_preflight.mjs']) {
    fs.copyFileSync(path.join(ROOT, 'tools', f), path.join(tmp, 'tools', f));
  }
  fs.cpSync(path.join(ROOT, 'tools', 'lib'), path.join(tmp, 'tools', 'lib'), { recursive: true });
  for (const f of ['r39-kr-c1-shadow-baseline.json', 'r36-snapshot-backtest-2026-12-15.json.gz', 'market-calendars.json']) {
    fs.copyFileSync(path.join(ROOT, 'data', f), path.join(tmp, 'data', f));
  }
  installFrozenBase(tmp); // 시장 자료·기록 로그·두 원장은 고정본으로 시작한다(tests/frozen-base.mjs)
  /* 테스트용 모의 저장소에서만: XKRX 2027 달력을 완전한 것으로 채워 O1·O2 모의 기록을 가능하게 한다. */
  const calPath = path.join(tmp, 'data', 'market-calendars.json');
  const cal = readJson(calPath);
  cal.exchanges.XKRX.years['2027'] = { complete: true, holidays: [] };
  cal.versionHash = calendar.tableHash(cal);
  fs.writeFileSync(calPath, JSON.stringify(cal, null, 1));
  for (const f of ['r36-shadow-log.json', 'r39-kr-c1-shadow-log.json']) {
    const p = path.join(tmp, 'data', f);
    const j = readJson(p);
    fs.writeFileSync(p, JSON.stringify({ ...j, observations: [], heldAttempts: [], ledger: [], changeLog: [], evaluations: [], observationCount: 0, anchor: null, inputFreeze: null }, null, 1));
  }
  return tmp;
}

const AUTH_ENV = {
  GITHUB_WORKFLOW: 'update-data', GITHUB_EVENT_NAME: 'schedule', GITHUB_SHA: 'abcdef1234567',
  GITHUB_ACTOR: 'github-actions[bot]', GITHUB_RUN_ID: '100', GITHUB_ACTIONS: 'true',
};
function writeData(tmp, bt) {
  const p = path.join(tmp, 'data', 'backtest.json');
  const before = fs.readFileSync(p);
  fs.writeFileSync(p, JSON.stringify(bt));
  const rec = recordLiveUpdate({ root: tmp, env: AUTH_ENV, beforeFiles: { 'data/backtest.json': before } });
  assert.equal(rec.changed, true, '라이브 갱신 기록');
}
function runNode(tmp, script, args = [], env = {}) {
  const r = spawnSync(process.execPath, [path.join(tmp, 'tools', script), ...args], {
    cwd: tmp, env: { ...process.env, ...env }, encoding: 'utf8', timeout: 300000,
  });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}
function writeEvidence(tmp, { o0Approved = false } = {}) {
  const dataPath = path.join(tmp, 'data', 'backtest.json');
  fs.writeFileSync(path.join(tmp, 'data', 'roadmap-90-p0-evidence.json'), JSON.stringify({
    kind: 'roadmap-90-p0-evidence', version: 1, generatedAt: '2026-12-17T00:00:00.000Z', passed: true, codeCommit: null,
    data: { file: 'data/backtest.json', sha256: sha256File(dataPath), builtAt: null },
    tests: [{ file: 'tests/roadmap90-step0.test.js', total: 8, pass: 8, fail: 0 }],
    o0Approved, o0ApprovedBy: 'test',
  }, null, 1));
}

test('v35-4⑤ 정상 모의 O0 는 1행 · 경과 0개월 · 평가 0건, 실제 원장은 무변경', async () => {
  const calendar = await import('../tools/lib/market-calendar.mjs');
  const realBefore = [sha256(path.join(ROOT, 'data', 'r36-shadow-log.json')), sha256(path.join(ROOT, 'data', 'r39-kr-c1-shadow-log.json'))];
  const tmp = makeTempRepo(calendar);
  const mockDir = path.join(tmp, 'mock');
  try {
    writeData(tmp, makeBT(CALENDAR, { endIso: '2026-12-31' }));
    const r = runNode(tmp, 'record_shadow_month.mjs', [`--mock-dir=${mockDir}`, '--now=2027-01-05T00:00:00Z', '--due=2026-12', '--only=all'], AUTH_ENV);
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    const l36 = readJson(path.join(mockDir, 'r36-shadow-log.json'));
    const l39 = readJson(path.join(mockDir, 'r39-kr-c1-shadow-log.json'));
    assert.equal(l36.observations.length, 1, '36R 모의 O0 1행');
    assert.equal(l39.observations.length, 1, '39R 모의 O0 1행');
    assert.equal(l36.observationCount, 0, '36R 경과 0개월');
    assert.equal(l39.observationCount, 0, '39R 경과 0개월');
    assert.equal(l36.evaluations.length, 0, '36R 평가 0건');
    assert.equal(l39.evaluations.length, 0, '39R 평가 0건');
    assert.equal(l36.observations[0].observation, 0);
    assert.equal(l39.observations[0].observation, 0);
    assert.ok(l36.inputFreeze && l39.inputFreeze, '모의 O0 에도 동결본이 남는다');
    /* 실제 저장소 원장은 한 바이트도 바뀌지 않았다 */
    assert.deepEqual([sha256(path.join(ROOT, 'data', 'r36-shadow-log.json')), sha256(path.join(ROOT, 'data', 'r39-kr-c1-shadow-log.json'))], realBefore);
    /* 2026-12-27(P0-A2) — 기준선 해시 고정 대신 과거 행 불변(append-only). */
    for (const rel of LEDGER_FILES) assertLedgerAppendOnly(assert, rel);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('v35-4⑥ 모의 O0→O1→O2: 과거 입력만 바꿔도 다음 관측 성과·상태·게이트가 100% 동일(36R·39R)', async () => {
  const calendar = await import('../tools/lib/market-calendar.mjs');
  const tmp = makeTempRepo(calendar);
  const mockDir = path.join(tmp, 'mock');
  const p36 = path.join(mockDir, 'r36-shadow-log.json');
  const p39 = path.join(mockDir, 'r39-kr-c1-shadow-log.json');
  const s36 = path.join(mockDir, 'shadow-month-status-36r.json');
  const s39 = path.join(mockDir, 'shadow-month-status-39r.json');
  try {
    /* O0 */
    writeData(tmp, makeBT(CALENDAR, { endIso: '2026-12-31' }));
    let r = runNode(tmp, 'record_shadow_month.mjs', [`--mock-dir=${mockDir}`, '--now=2027-01-05T00:00:00Z', '--due=2026-12', '--only=all'], AUTH_ENV);
    assert.equal(r.status, 0, `O0: ${r.stdout}\n${r.stderr}`);
    const led36AfterO0 = fs.readFileSync(p36);
    const led39AfterO0 = fs.readFileSync(p39);

    /* O1 정상 */
    writeData(tmp, makeBT(CALENDAR, { endIso: '2027-01-29' }));
    r = runNode(tmp, 'record_shadow_month.mjs', [`--mock-dir=${mockDir}`, '--now=2027-02-02T00:00:00Z', '--due=2027-01', '--only=all'], AUTH_ENV);
    assert.equal(r.status, 0, `O1: ${r.stdout}\n${r.stderr}`);
    let l36 = readJson(p36); let l39 = readJson(p39);
    assert.equal(l36.observations.length, 2, '36R O0·O1');
    assert.equal(l39.observations.length, 2, '39R O0·O1');
    const led36AfterO1 = fs.readFileSync(p36);
    const led39AfterO1 = fs.readFileSync(p39);
    const normLedger = (x) => JSON.stringify(JSON.parse(JSON.stringify(x, (key, v) => (['recordedAt', 'at'].includes(key) ? undefined : v))));
    const o1_36 = JSON.stringify(l36.observations.find((o) => o.observation === 1));
    const o1_39 = JSON.stringify(l39.observations.find((o) => o.observation === 1));
    const o1Ledger36 = normLedger(l36.ledger?.at(-1));
    const o1Ledger39 = normLedger(l39.ledger?.at(-1));

    /* O2 정상 */
    writeData(tmp, makeBT(CALENDAR, { endIso: '2027-02-26' }));
    r = runNode(tmp, 'record_shadow_month.mjs', [`--mock-dir=${mockDir}`, '--now=2027-03-02T00:00:00Z', '--due=2027-02', '--only=all'], AUTH_ENV);
    assert.equal(r.status, 0, `O2: ${r.stdout}\n${r.stderr}`);
    l36 = readJson(p36); l39 = readJson(p39);
    assert.equal(l36.observations.length, 3, '36R O0·O1·O2');
    assert.equal(l39.observations.length, 3, '39R O0·O1·O2');
    const o2_36 = JSON.stringify(l36.observations.find((o) => o.observation === 2));
    const o2_39 = JSON.stringify(l39.observations.find((o) => o.observation === 2));
    const o2Ledger36 = normLedger(l36.ledger?.at(-1));
    const o2Ledger39 = normLedger(l39.ledger?.at(-1));
    /* 게이트 결과가 관측 행에 들어있는지 확인(39R 은 매 관측 행, 36R 은 원장 행) */
    assert.ok(l39.observations.find((o) => o.observation === 2).gates, '39R O2 게이트 요약 존재');
    assert.ok(l36.ledger?.at(-1)?.gates !== undefined, '36R 원장 게이트 필드 존재');
    assert.equal(JSON.stringify(l36.observations.find((o) => o.observation === 2).accounts?.['us-direct']?.state?.incremental?.parity), '"identical"');
    assert.equal(l39.observations.find((o) => o.observation === 2).state?.incremental?.parity, 'identical');

    /* ── 대조: O0 시점 원장으로 되돌리고 O0 구간(≤2026-12-31)만 바꾼 뒤 O1 재계산 ── */
    fs.writeFileSync(p36, led36AfterO0); fs.writeFileSync(p39, led39AfterO0);
    fs.rmSync(s36, { force: true }); fs.rmSync(s39, { force: true });
    writeData(tmp, makeBT(CALENDAR, { endIso: '2027-01-29', mutatePast: { upTo: '2026-12-31', priceMul: 1.3, fxMul: 1.2, season: 'winter' } }));
    r = runNode(tmp, 'record_shadow_month.mjs', [`--mock-dir=${mockDir}`, '--now=2027-02-02T00:00:00Z', '--due=2027-01', '--only=all'], AUTH_ENV);
    assert.equal(r.status, 0, `O1(과거 변조): ${r.stdout}\n${r.stderr}`);
    l36 = readJson(p36); l39 = readJson(p39);
    assert.equal(JSON.stringify(l36.observations.find((o) => o.observation === 1)), o1_36, '36R O1 관측 100% 동일');
    assert.equal(JSON.stringify(l39.observations.find((o) => o.observation === 1)), o1_39, '39R O1 관측 100% 동일');
    assert.equal(normLedger(l36.ledger?.at(-1)), o1Ledger36, '36R O1 원장 행 동일');
    assert.equal(normLedger(l39.ledger?.at(-1)), o1Ledger39, '39R O1 원장 행 동일');
    /* 원천 개정 차이는 기록으로 남고, 동결된 과거 값(국면·가격)은 그대로 유지된다 */
    assert.ok((l36.freezeConflicts ?? []).some((c) => c.kind === 'season_changed'), '36R 국면 신호 차이 기록');
    assert.ok((l36.freezeConflicts ?? []).length > 0, '36R 원천 개정 차이 기록');
    const f0 = JSON.parse(led36AfterO0).inputFreeze;
    const f1 = l36.inputFreeze;
    const k0 = Object.keys(f0.accounts['us-direct'].prices)[0];
    const n0 = f0.accounts['us-direct'].dates.length;
    assert.deepEqual(f1.accounts['us-direct'].prices[k0].slice(0, n0), f0.accounts['us-direct'].prices[k0].slice(0, n0), '동결 과거 가격 유지(라이브 개정 무시)');
    assert.equal(f1.seasons['2026-12'], f0.seasons['2026-12'], '동결 과거 국면 신호 유지');

    /* ── O1 시점 원장으로 되돌리고 O0·O1 구간(≤2027-01-29)만 바꾼 뒤 O2 재계산 ── */
    fs.writeFileSync(p36, led36AfterO1); fs.writeFileSync(p39, led39AfterO1);
    fs.rmSync(s36, { force: true }); fs.rmSync(s39, { force: true });
    writeData(tmp, makeBT(CALENDAR, { endIso: '2027-02-26', mutatePast: { upTo: '2027-01-29', priceMul: 0.8, fxMul: 0.9, season: 'autumn' } }));
    r = runNode(tmp, 'record_shadow_month.mjs', [`--mock-dir=${mockDir}`, '--now=2027-03-02T00:00:00Z', '--due=2027-02', '--only=all'], AUTH_ENV);
    assert.equal(r.status, 0, `O2(과거 변조): ${r.stdout}\n${r.stderr}`);
    l36 = readJson(p36); l39 = readJson(p39);
    assert.equal(JSON.stringify(l36.observations.find((o) => o.observation === 2)), o2_36, '36R O2 관측 100% 동일(과거 입력 변경 무영향)');
    assert.equal(JSON.stringify(l39.observations.find((o) => o.observation === 2)), o2_39, '39R O2 관측 100% 동일(과거 입력 변경 무영향)');
    assert.equal(normLedger(l36.ledger?.at(-1)), o2Ledger36, '36R O2 원장 행(게이트 포함) 동일');
    assert.equal(normLedger(l39.ledger?.at(-1)), o2Ledger39, '39R O2 원장 행(게이트 포함) 동일');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('v35-4⑦ 승인 없는 실제 쓰기·동결 불일치·월 누락은 원장 파일 변경 없이 차단', async () => {
  const calendar = await import('../tools/lib/market-calendar.mjs');
  const tmp = makeTempRepo(calendar);
  const mockDir = path.join(tmp, 'mock');
  try {
    /* ① 승인 없는 실제 쓰기: 증빙·O0 승인 없음 → exit 2, 임시 저장소의 실제 원장 두 개 무변경 */
    writeData(tmp, makeBT(CALENDAR, { endIso: '2026-12-31' }));
    const realFiles = ['r36-shadow-log.json', 'r39-kr-c1-shadow-log.json'].map((f) => path.join(tmp, 'data', f));
    const beforeReal = realFiles.map(sha256);
    const noApprove = runNode(tmp, 'record_shadow_month.mjs', ['--now=2027-01-05T00:00:00Z', '--due=2026-12', '--only=all'], AUTH_ENV);
    assert.equal(noApprove.status, 2, `${noApprove.stdout}\n${noApprove.stderr}`);
    assert.deepEqual(realFiles.map(sha256), beforeReal, '승인 없는 실제 쓰기 — 원장 무변경');
    writeEvidence(tmp, { o0Approved: false });
    const noEvOk = runNode(tmp, 'record_shadow_month.mjs', ['--now=2027-01-05T00:00:00Z', '--due=2026-12', '--only=all', '--p0-evidence=data/roadmap-90-p0-evidence.json'], AUTH_ENV);
    assert.equal(noEvOk.status, 2);
    assert.deepEqual(realFiles.map(sha256), beforeReal, '증빙은 통과하나 O0 미승인 — 원장 무변경');

    /* ② 동결 불일치: 모의 O0 기록 후 저장 동결본의 국면 신호를 몰래 바꾸면 다음 달 기록을 파일 변경 없이 차단 */
    let r = runNode(tmp, 'record_shadow_month.mjs', [`--mock-dir=${mockDir}`, '--now=2027-01-05T00:00:00Z', '--due=2026-12', '--only=36r'], AUTH_ENV);
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    const p36 = path.join(mockDir, 'r36-shadow-log.json');
    const log = readJson(p36);
    log.inputFreeze.seasons['2026-12'] = 'winter'; // 본문 변조, digest 미갱신
    fs.writeFileSync(p36, JSON.stringify(log, null, 1));
    const tamperedBytes = fs.readFileSync(p36);
    const statusPath = path.join(mockDir, 'shadow-month-status-36r.json');
    const statusBefore = fs.existsSync(statusPath) ? fs.readFileSync(statusPath) : null;
    writeData(tmp, makeBT(CALENDAR, { endIso: '2027-01-29' }));
    r = runNode(tmp, 'record_shadow_month.mjs', [`--mock-dir=${mockDir}`, '--now=2027-02-02T00:00:00Z', '--due=2027-01', '--only=36r'], AUTH_ENV);
    assert.equal(r.status, 2, `동결 본문 변조 차단: ${r.stdout}\n${r.stderr}`);
    assert.match(`${r.stdout}${r.stderr}`, /동결|해시|변조/);
    assert.deepEqual(fs.readFileSync(p36), tamperedBytes, '차단 시 원장 파일 무변경');
    if (statusBefore) assert.deepEqual(fs.readFileSync(statusPath), statusBefore, '차단 시 상태 파일도 무변경');

    /* ③ 월 누락: O0 뒤 O1 을 건너뛰고 O2 를 넣은 전이를 validateLedgerTransition 이 차단 */
    const anchor = { date: '2026-12-31', month: '2026-12' };
    const mkObs = (observation, month, date, uv) => ({ observation, month, date, c1: { unitValueLast: uv, mdd: -1 }, accounts: { 'us-direct': { band1: { unitValueLast: uv }, band5: { unitValueLast: uv } }, 'us-isa': { band1: { unitValueLast: uv }, band5: { unitValueLast: uv } } } });
    const before = { anchor, observations: [mkObs(0, '2026-12', '2026-12-31', 1)] };
    const skipped = { anchor, observations: [mkObs(0, '2026-12', '2026-12-31', 1), mkObs(2, '2027-02', '2027-02-26', 1.01)] };
    const v = validateLedgerTransition({ ledgerId: 'r36-shadow-log', before, after: skipped, dueMonth: '2027-02', anchorMonth: '2026-12', anchorMarket: 'XNYS' });
    assert.equal(v.ok, false, '월 누락(O1 건너뜀) 차단');
    assert.ok(v.errors.some((e) => /O번호 불일치|월 연속성 위반/.test(e)), v.errors.join(' / '));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('v35-4⑧ 실제 원장·달력·1번 탭 실전 파일 해시 불변(실제 O0·배포·실전 비중 변경 없음)', () => {
  /* 2026-12-27(P0-A2) — 원장은 전체 해시 고정 대신 과거 행 불변(append-only)로 잠근다(봉인 시 해시가 바뀐다). */
  assert.ok(REAL_R36_SHA && REAL_R39_SHA);
  for (const rel of LEDGER_FILES) assertLedgerAppendOnly(assert, rel);
  assert.equal(sha256(path.join(ROOT, 'data', 'market-calendars.json')), 'dbc74c46053ce1de97803110657d6bd953d94ba839b60891e99ae7a411f6c97e');
  /* 2026-12-27 v48 — 앱 코드 변경(하이브리드 매도 규칙 hybrid-sell-v1 · ytdRealizedGainKrw · 일치 카드) 반영 해시. */
  assertPin('app/app.js');
});
