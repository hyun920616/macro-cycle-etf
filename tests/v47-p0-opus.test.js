/**
 * v47 — Claude Opus 5.6 코드 평가(2026-12-27) P0 수정 회귀 시험.
 *
 *  A3  빈 국면을 '여름'으로 대신하지 않고 거부(engine/backtest.js · tools/lib/shadow-simulate.mjs · r36_shadow_log)
 *  A4  build_sla — 봉인은 36R AND 39R · 예정 시각 2027-01-01 08:30 KST · 실행 결과 실제 상태 반영 · 봉인 뒤 결측 월 0
 *  D1  매수 잠금(buyLocked)이 기본 전략 주문표(presetContributionHtml)에도 적용
 *  D2  backtest-data.js 로드 실패 시 폐기된 L0 주문을 대신 노출하지 않고 주문표를 막음
 *  D3  서비스워커 — 성공 응답(res.ok)만 캐시에 덮어쓰기 · engine.bundle.js 는 네트워크 우선
 *  (quotes) build_quotes — 시장별 기준일 개별 허용(한국 12/28 · 미국 12/24 같은 날 공존) + 차이 7일 상한
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { simulate } from '../engine/backtest.js';
import { shadowSimulate } from '../tools/lib/shadow-simulate.mjs';
import { buildSlaData, O0_SCHEDULED_SEAL } from '../tools/build_sla.mjs';
import { buildQuotes } from '../tools/build_quotes.mjs';
import { LEDGER_BASELINE } from './ledger-append-only.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/* ---------------- A3 — 빈 국면 거부 ---------------- */
const accA3 = {
  keys: ['A'], roles: { A: 'CORE' },
  targetsBySeason: { summer: { A: 100 }, winter: { A: 100 } },
  costBps: 10, taxRate: 0, lotSize: 0,
};
const datesA3 = ['2026-12-30', '2026-12-31'];
const pricesA3 = { A: [10, 11] };
const cfgA3 = { mode: 'lump', amount: 1000, start: datesA3[0], end: datesA3[1], bandPp: 1 };

test('v47-A3 엔진 simulate — 그 달 국면이 없으면 여름으로 대신하지 않고 거부한다', () => {
  assert.throws(
    () => simulate({ dates: datesA3, prices: pricesA3, account: accA3, seasons: {}, config: cfgA3 }),
    /국면\(seasons\)이 없다/,
  );
  /* 국면은 있는데 그 국면의 목표비중(targetsBySeason)이 없어도 거부(여름으로 대신하지 않는다) */
  assert.throws(
    () => simulate({ dates: datesA3, prices: pricesA3, account: accA3, seasons: { '2026-12': 'autumn' }, config: cfgA3 }),
    /목표비중\(targetsBySeason\)이 없다/,
  );
  const ok = simulate({ dates: datesA3, prices: pricesA3, account: accA3, seasons: { '2026-12': 'summer' }, config: cfgA3 });
  assert.ok(ok.value > 0 && Number.isFinite(ok.value), '국면이 채워지면 정상 계산');
});

test('v47-A3 섀도우 사본 shadowSimulate — 같은 규칙(빈 국면 거부)', () => {
  assert.throws(
    () => shadowSimulate({ dates: datesA3, prices: pricesA3, account: accA3, seasons: {}, config: cfgA3 }),
    /국면\(seasons\)이 없다/,
  );
  const ok = shadowSimulate({ dates: datesA3, prices: pricesA3, account: accA3, seasons: { '2026-12': 'summer' }, config: cfgA3 });
  assert.ok(ok.value > 0);
});

test('v47-A3 원장 기록기 — 빈 국면이면 기록을 거부한다(여름으로 쓰지 않는다)', () => {
  const src = read('tools/r36_shadow_log.mjs');
  assert.ok(src.includes('36R 원장 기록 거부: ${month} 국면이 data/backtest.json macro.seasons 에 없다'), 'buildLedgerEntry 국면 누락 거부');
  assert.ok(!src.includes("seasonRaw || 'summer'"), '여름 대체 잔재 없음');
  assert.ok(!src.includes('|| \'summer\''), "여름 대체 잔재 없음('summer' 기본값)");
  const sim = read('tools/lib/shadow-simulate.mjs');
  assert.ok(!sim.includes('targetsBySeason?.summer'), 'shadowSimulate 여름 대체 제거');
});

/* ---------------- A4 — build_sla 봉인 조건·결과 표시 ---------------- */
function makeSlaRoot() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sla-'));
  fs.cpSync(path.join(ROOT, 'data'), path.join(tmp, 'data'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'app'), { recursive: true });
  for (const f of ['sw.js', 'engine.bundle.js']) fs.copyFileSync(path.join(ROOT, 'app', f), path.join(tmp, 'app', f));
  return tmp;
}
function sealedLedger(rel, anchorDate) {
  const l = JSON.parse(JSON.stringify(LEDGER_BASELINE.ledgers[rel]));
  l.anchor = { date: anchorDate, month: '2026-12', verification: 'calendar_exact', note: 'test' };
  l.observations = [{ observation: 0, date: anchorDate, month: '2026-12', isAnchor: true }];
  l.ledger = [{ month: '2026-12', observation: 0 }];
  l.observationCount = 0;
  l.updatedAt = '2027-01-01T00:30:00.000Z';
  return l;
}

test('v47-A4 봉인 조건 — 36R·39R 둘 다 anchor 가 있어야 sealed(하나만 있으면 partial)', () => {
  assert.equal(O0_SCHEDULED_SEAL, '2027-01-01 08:30 KST');
  const tmp = makeSlaRoot();
  try {
    const p36 = path.join(tmp, 'data', 'r36-shadow-log.json');
    const p39 = path.join(tmp, 'data', 'r39-kr-c1-shadow-log.json');
    /* ① 둘 다 봉인 전(기준선) */
    fs.writeFileSync(p36, JSON.stringify(LEDGER_BASELINE.ledgers['data/r36-shadow-log.json']));
    fs.writeFileSync(p39, JSON.stringify(LEDGER_BASELINE.ledgers['data/r39-kr-c1-shadow-log.json']));
    let d = buildSlaData({ root: tmp, now: new Date('2027-01-01T00:00:00Z') });
    assert.equal(d.o0.sealed, false);
    assert.equal(d.o0.anchorPending, true);
    assert.equal(d.o0.partial, false);
    assert.equal(d.o0.scheduledSeal, '2027-01-01 08:30 KST');
    assert.deepEqual(d.o0.ledgers, { r36: false, r39: false });
    /* ② 36R 만 봉인 — 예전 OR 조건이면 sealed:true 로 잘못 보였다 */
    fs.writeFileSync(p36, JSON.stringify(sealedLedger('data/r36-shadow-log.json', '2026-12-31')));
    d = buildSlaData({ root: tmp, now: new Date('2027-01-01T00:00:00Z') });
    assert.equal(d.o0.sealed, false, '36R 하나만 기록돼도 sealed 가 아니다');
    assert.equal(d.o0.anchorPending, true);
    assert.equal(d.o0.partial, true);
    assert.deepEqual(d.o0.ledgers, { r36: true, r39: false });
    /* 39R 만 봉인해도 마찬가지 */
    fs.writeFileSync(p36, JSON.stringify(LEDGER_BASELINE.ledgers['data/r36-shadow-log.json']));
    fs.writeFileSync(p39, JSON.stringify(sealedLedger('data/r39-kr-c1-shadow-log.json', '2026-12-30')));
    d = buildSlaData({ root: tmp, now: new Date('2027-01-01T00:00:00Z') });
    assert.equal(d.o0.sealed, false, '39R 하나만 기록돼도 sealed 가 아니다');
    assert.equal(d.o0.partial, true);
    /* ③ 둘 다 봉인 — sealed · 결측 월 0(봉인 직후 1개월 거짓 표시 없음) */
    fs.writeFileSync(p36, JSON.stringify(sealedLedger('data/r36-shadow-log.json', '2026-12-31')));
    d = buildSlaData({ root: tmp, now: new Date('2027-01-01T00:00:00Z') });
    assert.equal(d.o0.sealed, true);
    assert.equal(d.o0.anchorPending, false);
    assert.equal(d.o0.partial, false);
    assert.deepEqual(d.o0.ledgers, { r36: true, r39: true });
    for (const l of d.sample.ledgers) {
      assert.equal(l.missingMonths, 0, `${l.id} 봉인 직후 결측 월 0`);
      assert.equal(l.anchorPending, false);
      assert.ok(l.anchorDate === '2026-12-31' || l.anchorDate === '2026-12-30');
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('v47-A4 실행 결과 표시 — 기록됨(성공) 고정이 아니라 항목 상태를 반영한다', () => {
  const tmp = makeSlaRoot();
  try {
    const btRaw = fs.readFileSync(path.join(tmp, 'data', 'backtest.json'));
    const sha = sha256(btRaw);
    const base = 'a'.repeat(64);
    const mid = 'b'.repeat(64);
    const mk = (seq, before, after, changed, at) => ({
      seq, at, workflow: 'update-data', event: 'schedule', commit: 'abcdef1', runId: '1',
      builtAtBefore: '2026-12-26T00:00:00.000Z', builtAtAfter: '2026-12-27T00:00:00.000Z',
      changed, files: [{ file: 'data/backtest.json', sha256Before: before, sha256After: after }],
    });
    const log = {
      kind: 'live-update-log', designatedWorkflow: 'update-data', allowedEvents: ['schedule', 'workflow_dispatch'],
      baseline: { sha256: base, builtAt: '2026-12-26T00:00:00.000Z' },
      entries: [
        mk(0, base, mid, ['data/backtest.json'], '2026-12-27T00:10:00.000Z'),
        mk(1, mid, sha, [], '2026-12-27T01:10:00.000Z'),
      ],
    };
    fs.writeFileSync(path.join(tmp, 'data', 'live-update-log.json'), JSON.stringify(log));
    const d = buildSlaData({ root: tmp, now: new Date('2026-12-27T02:00:00.000Z') });
    assert.equal(d.hash.status, 'match', '해시 체인은 현재 backtest.json 과 일치');
    assert.equal(d.live.recent[0].result, '변경 없음(커밋 안 함)', '변경 0건 항목은 성공으로 표시하지 않는다');
    assert.equal(d.live.recent[1].result, '기록됨(성공)', '변경 파일이 있는 정상 항목');
    assert.equal(d.live.latestResult, '변경 없음(커밋 안 함)');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

/* ---------------- D1·D2 — app.js 주문표 안전장치 ---------------- */
test('v47-D1 매수 잠금이 기본 전략 주문표(presetContributionHtml)에도 적용된다', () => {
  const app = read('app/app.js');
  const fn = app.slice(app.indexOf('function presetContributionHtml() {'), app.indexOf('function quick30Html() {'));
  assert.ok(fn.includes('var buyLocked = Boolean(model && model.decision && model.decision.buyLocked);'), 'buyLocked 를 프리셋 경로에서 읽는다');
  assert.ok(fn.includes('!(buyLocked && r.side === \'매수\')'), '잠금이면 매수 행을 주문 목록에서 뺀다');
  assert.ok(fn.includes('매수 잠금') && fn.includes('매수·비중확대를 잠근 상태'), '잠금 안내 문구');
  assert.ok(!/buyLocked[\s\S]{0,120}buyLocked[\s\S]{0,200}매수 <b>' \+ pl\.buyCount \+ '종목 ' \+ esc\(money\(pl\.buyTotal\)\)/.test(fn));
});

test('v47-D2 backtest-data 로드 실패 시 폐기된 L0 주문을 대신 보여주지 않는다', () => {
  const app = read('app/app.js');
  const so = app.slice(app.indexOf('function sectionOrders() {'), app.indexOf('/* ---------------- 다음 적립금 배분 계산기'));
  assert.ok(so.includes('if (presetPreviewActive()) {'), '프리셋 분기');
  assert.ok(so.includes('if (pv) return sectionOrdersPresetHtml(pv);'));
  assert.ok(so.includes('백테스트 데이터(backtest-data.js)를 불러오지 못해 전략 주문을 계산할 수 없습니다'), 'L0 폴백 대신 차단 안내');
  /* 차단 return 문이 L0 경로(var m = model;)보다 앞에 있어야 한다 */
  assert.ok(so.indexOf('폐기된 L0 주문을 대신 보여드리지 않습니다') < so.indexOf('var m = model;'));
  const c = app.slice(app.indexOf('function contributionResultHtml() {'), app.indexOf('function buySheetHtml() {'));
  assert.ok(c.includes("if (pvc) return pvc;") && c.includes('폐기된 L0 주문표를 대신 보여드리지 않습니다'), '매수 주문표도 차단');
});

/* ---------------- D3 — 서비스워커 ---------------- */
test('v47-D3 sw.js — 성공 응답만 캐시 · engine.bundle.js 네트워크 우선', () => {
  const sw = read('app/sw.js');
  /* 실제 동작(오류 응답을 저장하지 않는다 · 오류면 저장본 · 새 판 우선)은 tests/sw-behavior.test.js 가 가짜 망으로 돌려 본다. */
  assert.match(sw, /const cacheable = \(res\) => Boolean\(res && res\.ok/, '저장 조건 한 곳');
  const ca = /const CODE_ASSETS = \[([^\]]*)\]/.exec(sw);
  for (const f of ['./app.js', './engine.bundle.js']) assert.ok(ca && ca[1].includes(`'${f}'`), `${f} 네트워크 우선 — 새 엔진과 옛 화면이 섞이지 않는다`);
  assert.match(sw, /const CACHE = 'macro-cycle-v\d+';/);
});

/* ---------------- quotes — 시장별 기준일 개별 허용 ---------------- */
function yahooFake(dateStr, tz, close = 100) {
  const midday = `${dateStr}T12:00:00Z`; /* 날짜가 tz 에서 그 날짜로 남도록 정오 UTC 사용 */
  const ts = Math.floor(Date.parse(midday) / 1000);
  return JSON.stringify({
    chart: {
      result: [{
        meta: { exchangeTimezoneName: tz, currency: tz === 'Asia/Seoul' ? 'KRW' : 'USD' },
        timestamp: [ts],
        indicators: { quote: [{ close: [close] }] },
      }],
    },
  });
}

test('v47-quotes 시장별 기준일이 달라도 통과 — 한국 2026-12-28 · 미국 2026-12-24 (16:30 KST 실행)', async () => {
  const now = new Date('2026-12-28T16:30:00+09:00');
  /* 16:30 KST = 07:30 UTC. KR 은 12-28 15:30 KST 마감 확정(12-28 06:30Z), 미국은 12-24 마감이 최신. */
  const fetcher = (url) => {
    const sym = decodeURIComponent(/chart\/([^?]+)\?/.exec(url)[1]);
    if (sym.endsWith('.KS')) return yahooFake('2026-12-28', 'Asia/Seoul', 12345);
    return yahooFake('2026-12-24', 'America/New_York', 250);
  };
  const q = await buildQuotes({ now, fetcher });
  assert.equal(q.accounts['us-direct'].date, '2026-12-24', '미국 직투 기준일');
  assert.equal(q.accounts['us-isa'].date, '2026-12-28', '미국 ISA(국내 상장) 기준일');
  assert.equal(q.accounts['kospi-isa'].date, '2026-12-28', '한국 ISA 기준일');
  assert.equal(q.asOf, '2026-12-28', 'asOf = 가장 최신 계좌 기준일');
  assert.deepEqual(q.asOfByAccount, { 'us-direct': '2026-12-24', 'us-isa': '2026-12-28', 'kospi-isa': '2026-12-28' });
  assert.deepEqual(q.accounts['us-direct'].coreTickers, { VOO: 250, VTI: 250 });
  assert.equal(q.accounts['kospi-isa'].prices['069500'], 12345);
});

test('v47-quotes 시장별 기준일 차이가 7일을 넘으면 거부한다', async () => {
  const now = new Date('2027-01-12T16:30:00+09:00');
  const fetcher = (url) => {
    const sym = decodeURIComponent(/chart\/([^?]+)\?/.exec(url)[1]);
    if (sym.endsWith('.KS')) return yahooFake('2027-01-12', 'Asia/Seoul', 100);
    return yahooFake('2026-12-31', 'America/New_York', 100); /* 12일 차 */
  };
  await assert.rejects(() => buildQuotes({ now, fetcher }), /시장별 기준일 차이가 너무 크다/);
});
