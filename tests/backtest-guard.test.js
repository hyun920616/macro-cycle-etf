/**
 * 12라운드 A·B 안전장치 — 수집 가드(미완성 봉 제거)와 원자적 교체(검증 후에만 파일 교체).
 *   A) 한국 장중 11:12 처럼 마감 전에 받은 당일 봉은 버리고 직전 확정 종가까지만 쓴다.
 *   B) 날짜 단조 증가 · NaN/무한값 없음 · 마지막 확정일 유효성을 통과할 때만 data/backtest.json 을 바꾼다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  marketOfSymbol,
  localMarketClock,
  isBarConfirmed,
  confirmedRows,
  lastConfirmedDate,
  repairTrailingBar,
  validateBacktest,
  regressionErrors,
  writeBacktestAtomic,
} from '../tools/lib/backtest-guard.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

/* ---------------- A) 미완성 봉 가드 ---------------- */

test('A: 심볼로 시장을 가른다 — 한국 상장·코스피는 KR, 환율은 FX, 미국 ETF는 US', () => {
  assert.equal(marketOfSymbol('069500.KS'), 'KR');
  assert.equal(marketOfSymbol('423160.KS'), 'KR');
  assert.equal(marketOfSymbol('^KS11'), 'KR');
  assert.equal(marketOfSymbol('SPY'), 'US');
  assert.equal(marketOfSymbol('KRW=X'), 'FX');
});

test('A: 시장 현지 시각으로 판단한다 — 한국 장중 11:12(KST)에는 당일 봉이 확정이 아니다', () => {
  // 2026-12-14 11:12 KST = 02:12 UTC
  const now = new Date('2026-12-14T02:12:00Z');
  const clock = localMarketClock(now, 'KR');
  assert.equal(clock.date, '2026-12-14');
  assert.equal(clock.minutes, 11 * 60 + 12);
  assert.equal(isBarConfirmed('2026-12-14', { market: 'KR', now }), false);
  assert.equal(isBarConfirmed('2026-12-11', { market: 'KR', now }), true);
});

test('A: 한국 마감(15:30) 전에는 오늘 봉을 버리고, 마감+정산 여유 뒤에는 쓴다', () => {
  const rows = [
    { d: '2026-12-10', c: 100 },
    { d: '2026-12-11', c: 101 },
    { d: '2026-12-14', c: 102 },
  ];
  const during = confirmedRows(rows, { market: 'KR', now: new Date('2026-12-14T02:12:00Z') }); // 11:12 KST
  assert.deepEqual(during.rows.map((r) => r.d), ['2026-12-10', '2026-12-11']);
  assert.deepEqual(during.dropped, [{ date: '2026-12-14', reason: 'market-open' }]);

  const justBefore = confirmedRows(rows, { market: 'KR', now: new Date('2026-12-14T06:29:00Z') }); // 15:29 KST
  assert.equal(justBefore.rows.length, 2);

  const after = confirmedRows(rows, { market: 'KR', now: new Date('2026-12-14T07:00:00Z') }); // 16:00 KST
  assert.deepEqual(after.rows.map((r) => r.d), ['2026-12-10', '2026-12-11', '2026-12-14']);
  assert.equal(after.dropped.length, 0);
});

test('A: 미국도 같은 규칙 — 뉴욕 장중에는 당일 봉을 버리고 마감 뒤에만 쓴다', () => {
  const rows = [
    { d: '2026-12-10', c: 10 },
    { d: '2026-12-11', c: 11 },
    { d: '2026-12-14', c: 12 },
  ];
  const open = new Date('2026-12-14T15:00:00Z'); // 10:00 ET
  assert.equal(localMarketClock(open, 'US').date, '2026-12-14');
  assert.deepEqual(confirmedRows(rows, { market: 'US', now: open }).rows.map((r) => r.d), ['2026-12-10', '2026-12-11']);

  const closed = new Date('2026-12-14T22:00:00Z'); // 17:00 ET
  assert.deepEqual(confirmedRows(rows, { market: 'US', now: closed }).rows.map((r) => r.d), ['2026-12-10', '2026-12-11', '2026-12-14']);
});

test('A: 미래 날짜 봉은 확정이 아니므로 버린다 · 마지막 확정일을 돌려준다', () => {
  const rows = [
    { d: '2026-12-11', c: 1 },
    { d: '2026-12-15', c: 1 },
  ];
  const out = confirmedRows(rows, { market: 'KR', now: new Date('2026-12-14T04:00:00Z') });
  assert.deepEqual(out.dropped, [{ date: '2026-12-15', reason: 'future-bar' }]);
  assert.equal(lastConfirmedDate(rows, { market: 'KR', now: new Date('2026-12-14T04:00:00Z') }), '2026-12-11');
  assert.equal(lastConfirmedDate([], { market: 'KR' }), null);
});

/* ---------------- C) 마지막 봉 종가 누락 보정 ---------------- */

const US_CLOSED = new Date('2026-12-16T08:19:00Z'); // 2026-12-16 03:19 ET(장 마감 뒤)

function nullCloseBar(over = {}) {
  return {
    date: '2026-12-15',
    adj: null,
    quoteClose: null,
    low: 688.45,
    high: 701.88,
    volume: 74816897,
    regularMarketPrice: 688.57,
    regularMarketTime: 1797368400, // 2026-12-15 21:00 UTC = 16:00 ET
    ...over,
  };
}

test('C: 마지막 봉 close 가 null 이고 meta 가 같은 날 마감가를 주면 그 값으로 채운다', () => {
  const r = repairTrailingBar(nullCloseBar(), { market: 'US', now: US_CLOSED });
  assert.deepEqual(r, { date: '2026-12-15', price: 688.57, source: 'regularMarketPrice' });
});

test('C: 봉에 종가가 있으면 그것을 먼저 쓴다(보정 아님)', () => {
  const r = repairTrailingBar(nullCloseBar({ adj: 690.1, quoteClose: 690.1 }), { market: 'US', now: US_CLOSED });
  assert.deepEqual(r, { date: '2026-12-15', price: 690.1, source: 'adj' });
});

test('C: 저가·고가가 센트 밑까지 있어도 반올림 오차는 받아 준다(SGOV 100.57 vs 고가 100.56999…)', () => {
  const r = repairTrailingBar(
    nullCloseBar({ low: 100.55999755859375, high: 100.56999969482422, regularMarketPrice: 100.57, volume: 24915474, regularMarketTime: 1797368423 }),
    { market: 'US', now: US_CLOSED },
  );
  assert.deepEqual(r, { date: '2026-12-15', price: 100.57, source: 'regularMarketPrice' });
});

test('C: 조건이 하나라도 어긋나면 채우지 않는다(추측 금지)', () => {
  // ① 가격이 그 봉의 저가~고가 밖
  assert.equal(repairTrailingBar(nullCloseBar({ regularMarketPrice: 1200 }), { market: 'US', now: US_CLOSED }), null);
  // ② regularMarketTime 이 다른 날(다른 세션 가격을 끌어오지 않는다)
  assert.equal(repairTrailingBar(nullCloseBar({ regularMarketTime: 1797368400 - 86400 }), { market: 'US', now: US_CLOSED }), null);
  // ③ 거래량 0(거래된 봉이 아니다)
  assert.equal(repairTrailingBar(nullCloseBar({ volume: 0 }), { market: 'US', now: US_CLOSED }), null);
  // ④ 가격·시각이 아예 없다
  assert.equal(repairTrailingBar(nullCloseBar({ regularMarketPrice: null }), { market: 'US', now: US_CLOSED }), null);
  assert.equal(repairTrailingBar(nullCloseBar({ regularMarketTime: null }), { market: 'US', now: US_CLOSED }), null);
  // ⑤ 봉 정보 자체가 없다
  assert.equal(repairTrailingBar(null, { market: 'US', now: US_CLOSED }), null);
});

test('C: 보정한 봉을 이어 붙이면 마지막 확정일 역행 검증을 통과한다', () => {
  const now = new Date('2026-12-16T08:19:00Z');
  const rows = [
    { d: '2026-12-11', c: 100 },
    { d: '2026-12-14', c: 101 },
  ];
  const r = repairTrailingBar(nullCloseBar({ low: 95, high: 105, regularMarketPrice: 99 }), { market: 'US', now });
  assert.ok(r);
  const next = sampleData([...rows.map((x) => x.d), r.date], [100, 101, r.price]);
  next.accounts['kospi-isa'].market = 'US';
  const prev = sampleData(['2026-12-11', '2026-12-15'], [100, 102]);
  prev.accounts['kospi-isa'].market = 'US';
  // 보정 봉이 없으면 12-14 로 되돌아가 역행에 걸린다.
  const withoutRepair = sampleData(['2026-12-11', '2026-12-14'], [100, 101]);
  withoutRepair.accounts['kospi-isa'].market = 'US';
  assert.ok(regressionErrors(withoutRepair, prev, { now })[0].includes('뒤로 갔다'));
  assert.deepEqual(regressionErrors(next, prev, { now }), []);
});

/* ---------------- B) 구조 검증 ---------------- */

const NOW = new Date('2026-12-14T04:00:00Z'); // KST 13:00, ET 23:00(12/13)

function sampleData(dates = ['2026-12-10', '2026-12-11'], prices = [100, 101]) {
  return {
    meta: { builtAt: '2026-12-14T04:00:00.000Z' },
    accounts: {
      'kospi-isa': { market: 'KR', dates, start: dates[0], end: dates[dates.length - 1], prices: { A: prices } },
    },
  };
}

test('B: 정상 데이터는 검증을 통과한다', () => {
  assert.deepEqual(validateBacktest(sampleData(), { now: NOW }), []);
});

test('B: NaN·Infinity·0·음수 가격은 통과하지 못한다', () => {
  for (const bad of [NaN, Infinity, -Infinity, 0, -5, null]) {
    const errors = validateBacktest(sampleData(['2026-12-10', '2026-12-11'], [100, bad]), { now: NOW });
    assert.equal(errors.length, 1, String(bad));
    assert.match(errors[0], /유한한 양수가 아니다/);
  }
});

test('B: 날짜가 단조 증가하지 않으면(역행·중복) 통과하지 못한다', () => {
  const back = validateBacktest(sampleData(['2026-12-11', '2026-12-10'], [1, 2]), { now: NOW });
  assert.ok(back.some((e) => e.includes('단조 증가')));
  const dup = validateBacktest(sampleData(['2026-12-10', '2026-12-10'], [1, 2]), { now: NOW });
  assert.ok(dup.some((e) => e.includes('단조 증가')));
});

test('B: 마지막 봉이 아직 확정 전이면 통과하지 못한다(장중에 받은 데이터 차단)', () => {
  const errors = validateBacktest(sampleData(['2026-12-11', '2026-12-14'], [1, 2]), { now: NOW });
  assert.ok(errors.some((e) => e.includes('아직 확정 전')));
});

test('B: 마지막 확정일이 7일 넘게 낡으면 통과하지 못한다', () => {
  const errors = validateBacktest(sampleData(['2026-11-27', '2026-11-30'], [1, 2]), { now: NOW });
  assert.ok(errors.some((e) => e.includes('일 전이다')));
});

test('B: 길이 불일치·start/end 불일치·가격 없음을 잡는다', () => {
  const d = sampleData();
  d.accounts['kospi-isa'].prices.A = [100];
  d.accounts['kospi-isa'].start = '2000-01-01';
  d.accounts['kospi-isa'].end = '2099-01-01';
  const errors = validateBacktest(d, { now: NOW });
  assert.ok(errors.some((e) => e.includes('길이 1')));
  assert.ok(errors.some((e) => e.includes('start')));
  assert.ok(errors.some((e) => e.includes('end')));
});

test('B: 직전 파일보다 마지막 확정일이 뒤로 가면 막는다 — 단, 직전 값이 미확정 봉이면 버리는 것이 맞으므로 허용', () => {
  const prev = sampleData(['2026-12-10', '2026-12-14'], [1, 2]); // 12/14 는 장중 봉(미확정)
  const next = sampleData(['2026-12-10', '2026-12-11'], [1, 2]);
  assert.deepEqual(regressionErrors(next, prev, { now: NOW }), []); // 미확정 봉을 버린 정상 교정

  const prevConfirmed = sampleData(['2026-12-10', '2026-12-11'], [1, 2]);
  const behind = sampleData(['2026-12-09', '2026-12-10'], [1, 2]);
  assert.ok(regressionErrors(behind, prevConfirmed, { now: NOW })[0].includes('뒤로 갔다'));
});

/* ---------------- B) 원자적 교체 ---------------- */

test('B: 검증을 통과하면 임시 파일을 거쳐 교체되고, 실패하면 기존 파일이 그대로 남는다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mce-guard-'));
  const out = path.join(dir, 'backtest.json');
  const original = JSON.stringify(sampleData(['2026-12-10', '2026-12-11'], [7, 8]));
  fs.writeFileSync(out, original);

  // 실패하는 데이터(NaN) → 기존 파일 유지, 임시 파일도 남기지 않는다
  const broken = sampleData(['2026-12-10', '2026-12-11'], [7, NaN]);
  const fail = writeBacktestAtomic(out, broken, { now: NOW });
  assert.equal(fail.ok, false);
  assert.equal(fs.readFileSync(out, 'utf8'), original);
  assert.deepEqual(fs.readdirSync(dir), ['backtest.json']);

  // 날짜 형식이 깨진 데이터 → 역시 기존 파일 유지
  const oddDate = sampleData(['2026-12-10', '2026-12-11'], [7, 8]);
  oddDate.accounts['kospi-isa'].dates[1] = '2026-12-1';
  const badDate = writeBacktestAtomic(out, oddDate, { now: NOW });
  assert.equal(badDate.ok, false);
  assert.match(badDate.error, /날짜/);
  assert.equal(fs.readFileSync(out, 'utf8'), original);

  // 통과하는 데이터 → 교체
  const good = sampleData(['2026-12-10', '2026-12-11'], [7, 9]);
  assert.equal(writeBacktestAtomic(out, good, { now: NOW }).ok, true);
  assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).accounts['kospi-isa'].prices.A[1], 9);

  fs.rmSync(dir, { recursive: true, force: true });
});

/* ---------------- 실제 데이터 ---------------- */

test('B: 저장소의 실제 data/backtest.json 이 확정 종가 가드를 통과한다', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/backtest.json'), 'utf8'));
  const errors = validateBacktest(raw, { now: new Date(raw.meta.builtAt) });
  assert.deepEqual(errors, []);
  // A) 로 버린 봉이 있으면 meta 에 남아 있어야 한다(투명성)
  assert.ok(raw.meta.freshness && typeof raw.meta.freshness.rule === 'string');
  assert.ok(Array.isArray(raw.meta.freshness.droppedBars));
});
