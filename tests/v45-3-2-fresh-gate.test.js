/**
 * v45(3-2) — G-1 주문 상단 데이터 신선도 게이트 (설계서 §3.1 · 합의 G-1)
 *
 *  - 거래소 달력(window.MCR.marketCalendars) + '마감 + 15분' 컷오프 + 유예 2시간으로 직전 확정 세션(expectedSession)을 구한다.
 *  - 4상태 fg-ok / fg-wait / fg-stale / fg-unknown — 낡으면 수량·금액을 확정값처럼 그리지 않는다(mask).
 *  - 판정은 오늘 날짜(nowMs·todayISO)로 따로 한다 — 엔진 입력(state.asOf·dataQuality)은 건드리지 않는다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { read, readJSON, loadFreshGate, slice } from './v45-helpers.mjs';

const app = read('app/app.js');
const html = read('app/index.html');
const sw = read('app/sw.js');
const cal = readJSON('data/market-calendars.json');
const G = loadFreshGate(app);

const utc = (y, mo, d, h, mi = 0) => Date.UTC(y, mo - 1, d, h, mi, 0);

function baseCtx(over = {}) {
  return Object.assign(
    {
      nowMs: utc(2026, 12, 26, 13, 56), /* 2026-12-26 22:56 KST */
      calendar: cal,
      accountId: 'us-direct',
      market: 'us',
      priceEnd: '2026-12-24',
      closes: { XNYS: '2026-12-24', XKRX: '2026-12-24' },
      builtAt: '2026-12-26T08:10:54Z',
      indicatorsAutoFailed: 0,
      dqRows: [
        { id: 'us-1', label: 'ISM 제조업 PMI', auto: false, obsDate: '2026-11-30', allowDays: 45 },
        { id: 'us-2', label: 'ISM 제조업 신규주문', auto: false, obsDate: '2026-11-30', allowDays: 45 },
        { id: 'us-3', label: 'ISM 서비스 PMI', auto: false, obsDate: '2026-11-30', allowDays: 45 },
        { id: 'us-5', label: '실업률', auto: true, obsDate: '2026-11-30', allowDays: 45 },
      ],
      fundamentalRows: [{ gateType: 'EQUITY', updateDate: '2026-11-30' }],
      cycleUs: '2026-11',
      cycleKr: '2026-11',
      todayISO: '2026-12-26',
      fxLastDate: '2026-12-24',
      fxRate: 1336.25,
      priceSource: { type: 'quotes', asOf: '2026-12-24', market: 'us' },
    },
    over,
  );
}
const item = (g, key) => g.items.filter((it) => it.key === key);

/* ---------------- F-01 expectedSession 경계 ---------------- */

test('F-01 expectedSession 경계 — 12/24 조기마감 13:00 · 12/25 휴장 · 12/31 XKRX 휴장 / XNYS 정상', () => {
  /* 2026-12-24 조기마감 13:00 ET → 컷오프 13:15 ET = 18:15 UTC */
  const e1 = G.fgExpectedSession(cal, 'XNYS', utc(2026, 12, 24, 18, 10)); /* 13:10 ET */
  assert.equal(e1.status, 'OK');
  assert.equal(e1.date, '2026-12-23', '컷오프 5분 전 → 직전 세션');
  const e2 = G.fgExpectedSession(cal, 'XNYS', utc(2026, 12, 24, 18, 20)); /* 13:20 ET */
  assert.equal(e2.date, '2026-12-24', '조기마감 컷오프(13:15 ET) 후 → 12/24');
  assert.equal(G.fgCloseLocal(cal, 'XNYS', '2026-12-24'), '13:00');
  /* 12/25 휴장 */
  assert.equal(G.fgIsSession(cal, 'XNYS', '2026-12-25'), false);
  assert.equal(G.fgExpectedSession(cal, 'XNYS', utc(2026, 12, 25, 15, 0)).date, '2026-12-24');
  assert.equal(G.fgExpectedSession(cal, 'XNYS', utc(2026, 12, 26, 17, 0)).date, '2026-12-24');
  /* 12/31 XKRX 휴장 → 12/30 */
  assert.equal(G.fgExpectedSession(cal, 'XKRX', utc(2026, 12, 31, 1, 0)).date, '2026-12-30');
  assert.equal(G.fgIsSession(cal, 'XKRX', '2026-12-31'), false);
  /* 12/31 XNYS 정상 거래일 — 같은 순간(12/31 10:00 KST = 12/30 20:00 ET)엔 12/30, 마감 컷오프 후엔 12/31 */
  assert.equal(G.fgExpectedSession(cal, 'XNYS', utc(2026, 12, 31, 1, 0)).date, '2026-12-30');
  assert.equal(G.fgExpectedSession(cal, 'XNYS', utc(2026, 12, 31, 21, 20)).date, '2026-12-31');
  /* 2027 XKRX 휴장일 16일 반영(연말 12/31 · 설날 대체 2/9 · 추석 9/14~16) */
  assert.equal(cal.exchanges.XKRX.years['2027'].complete, true);
  assert.equal(cal.exchanges.XKRX.years['2027'].holidays.length, 16);
  assert.equal(G.fgExpectedSession(cal, 'XKRX', utc(2027, 12, 31, 3, 0)).date, '2027-12-30');
});

/* ---------------- F-02 한·미 불일치 배지 ---------------- */

test('F-02 한·미 불일치 배지 — 2027-01-01 07:00 KST: XNYS 12/31 vs XKRX 12/30 (차단 아님)', () => {
  const nowMs = utc(2026, 12, 31, 22, 0); /* 2027-01-01 07:00 KST */
  assert.equal(G.fgExpectedSession(cal, 'XNYS', nowMs).date, '2026-12-31');
  assert.equal(G.fgExpectedSession(cal, 'XKRX', nowMs).date, '2026-12-30');
  const g = G.evaluateFreshGate(baseCtx({
    nowMs,
    todayISO: '2027-01-01',
    priceEnd: '2026-12-31',
    closes: { XNYS: '2026-12-31', XKRX: '2026-12-30' },
    builtAt: '2026-12-31T21:30:00Z',
    fxLastDate: '2026-12-31',
    dqRows: [],
    fundamentalRows: [{ gateType: 'EQUITY', updateDate: '2026-12-31' }],
    priceSource: { type: 'quotes', asOf: '2026-12-31', market: 'us' },
  }));
  const mm = item(g, 'mismatch')[0];
  assert.ok(mm, '한·미 불일치 안내 배지');
  assert.equal(mm.level, 'warn');
  assert.ok(mm.text.includes('미국 12/31 정상 거래일'));
  assert.ok(mm.text.includes('한국 12/30 마지막 거래일'));
  assert.ok(mm.text.includes('(12/31 휴장)'));
  assert.equal(g.mask, false, '불일치는 차단이 아니다(수량 유지)');
  assert.equal(item(g, 'close')[0].level, 'ok');
});

/* ---------------- F-03 달력 미확인 ---------------- */

test('F-03 달력 미확인 — 그 해 complete!==true → UNKNOWN → 수량 숨김(unknown)', () => {
  const partial = JSON.parse(JSON.stringify(cal));
  partial.exchanges.XKRX.years['2027'] = { complete: false, holidays: [] };
  const nowMs = utc(2027, 1, 2, 1, 0); /* 2027-01-02 10:00 KST */
  const e = G.fgExpectedSession(partial, 'XKRX', nowMs);
  assert.equal(e.status, 'UNKNOWN');
  assert.match(e.reason, /2027/);
  const g = G.evaluateFreshGate(baseCtx({
    calendar: partial,
    market: 'kr',
    accountId: 'kospi-isa',
    nowMs,
    todayISO: '2027-01-02',
    priceEnd: '2026-12-30',
    closes: { XNYS: '2026-12-31', XKRX: '2026-12-30' },
    builtAt: '2027-01-02T00:00:00Z',
    dqRows: [{ id: 'kr-4', label: '수출 증감률 YoY', auto: false, obsDate: '2026-11-30', allowDays: 45 }],
    fundamentalRows: [],
    priceSource: { type: 'quotes', asOf: '2026-12-30', market: 'kr' },
  }));
  assert.equal(g.state, 'unknown');
  assert.equal(g.mask, true);
  assert.ok(g.items.some((it) => it.key === 'close' && it.level === 'unknown' && /달력 미확인/.test(it.text)));
  assert.match(g.headline, /거래일 달력 미확인/);
  assert.ok(!/✓/.test(g.headline));
});

/* ---------------- F-04 종가 지연 OK (live seq) ---------------- */

test('F-04 종가 지연 OK — 2026-12-26 22:56 KST(seq 22, end 12-24) → lag 0 · state ok', () => {
  const g = G.evaluateFreshGate(baseCtx());
  assert.equal(g.state, 'ok');
  assert.equal(g.mask, false);
  const close = item(g, 'close')[0];
  assert.equal(close.level, 'ok');
  assert.equal(close.short, '미국 종가 2026-12-24');
  assert.ok(g.okShorts.includes('미국 종가 2026-12-24'));
  assert.ok(g.okShorts.some((s) => s.includes('환율 2026-12-24')));
  assert.ok(g.okShorts.some((s) => s.includes('ISM 3종 D+26/45')));
  assert.ok(g.okShorts.some((s) => s.includes('기준가 비수정 종가 2026-12-24')));
  assert.equal(g.items.some((it) => it.key === 'builtAt' && it.level === 'ok'), true);
  assert.match(g.headline, /주문 데이터 최신/);
});

/* ---------------- F-05 지연 WARN → STALE ---------------- */

test('F-05 종가 지연 — 유예 2시간 안이면 wait(마스킹) · 넘으면 stale("n거래일 지연")', () => {
  /* 12-24 14:00 ET = 19:00 UTC — 12-24 조기마감 컷오프 18:15 UTC + 2h(20:15 UTC) 안, but 종가는 12-23 */
  const waitCtx = baseCtx({
    nowMs: utc(2026, 12, 24, 19, 0),
    todayISO: '2026-12-25',
    priceEnd: '2026-12-23',
    builtAt: '2026-12-24T18:30:00Z',
    fxLastDate: '2026-12-23',
    dqRows: [{ id: 'us-1', label: 'ISM 제조업 PMI', auto: false, obsDate: '2026-11-30', allowDays: 45 }],
  });
  const gw = G.evaluateFreshGate(waitCtx);
  assert.equal(item(gw, 'close')[0].level, 'wait');
  assert.equal(gw.state, 'wait');
  assert.equal(gw.mask, true, 'wait 도 수량을 숨긴다');
  assert.match(gw.headline, /자동수집 반영 대기/);
  assert.match(gw.headline, /16:30\/07:00/);

  /* 12-26 22:56 KST — 같은 lag(12-23 → 12-24, 1거래일)지만 유예 초과 → stale */
  const staleG = G.evaluateFreshGate(baseCtx({ priceEnd: '2026-12-23' }));
  const close = item(staleG, 'close')[0];
  assert.equal(close.level, 'stale');
  assert.match(close.text, /1거래일 지연/);
  assert.match(close.text, /유예 2시간 초과/);
  assert.equal(staleG.state, 'stale');
  assert.equal(staleG.mask, true);
  /* 12-24 → 12-31 사이 5거래일(12-24·28·29·30·31) */
  assert.equal(G.fgSessionsBetween(cal, 'XNYS', '2026-12-23', '2026-12-31'), 5);
});

test('F-06 자동수집 24시간 경계 — 24h 이내 ok · 초과 stale · failed>0 → warn(수량 유지)', () => {
  const nowMs = utc(2026, 12, 26, 13, 56);
  const ok = G.evaluateFreshGate(baseCtx({ nowMs, builtAt: new Date(nowMs - 24 * 3600 * 1000).toISOString() }));
  assert.equal(item(ok, 'builtAt')[0].level, 'ok');
  const stale = G.evaluateFreshGate(baseCtx({ nowMs, builtAt: new Date(nowMs - 24 * 3600 * 1000 - 1000).toISOString() }));
  assert.equal(item(stale, 'builtAt')[0].level, 'stale');
  assert.equal(stale.state, 'stale');
  assert.equal(stale.mask, true);
  const failed = G.evaluateFreshGate(baseCtx({ nowMs, indicatorsAutoFailed: 1 }));
  assert.equal(item(failed, 'builtAt').some((it) => it.level === 'warn'), true);
  assert.equal(failed.state, 'ok');
  assert.equal(failed.mask, false, 'failed 는 문구만 — 수량 유지');
  const none = G.evaluateFreshGate(baseCtx({ nowMs, builtAt: null, indicatorsAutoFailed: 0 }));
  assert.equal(item(none, 'builtAt')[0].level, 'stale');
});

/* ---------------- F-07 수동지표 경계 ---------------- */

test('F-07 수동지표 경계 — ISM obsDate 2026-11-30 · allowDays 45: D+26 ok · D+45 경계 · D+46 warn(마스킹) · D+68 stale', () => {
  const at = (nowMs, todayISO) => {
    const exp = G.fgExpectedSession(cal, 'XNYS', nowMs);
    return G.evaluateFreshGate(baseCtx({
      nowMs,
      todayISO,
      priceEnd: exp.date,
      closes: { XNYS: exp.date, XKRX: exp.date },
      builtAt: new Date(nowMs - 3600000).toISOString(),
      fxLastDate: exp.date,
      priceSource: { type: 'quotes', asOf: exp.date, market: 'us' },
    }));
  };
  const d26 = at(utc(2026, 12, 26, 13, 56), '2026-12-26');
  assert.equal(item(d26, 'manual')[0].level, 'ok');
  assert.equal(item(d26, 'manual')[0].short, 'ISM 3종 D+26/45');
  const d45 = at(utc(2027, 1, 14, 15, 0), '2027-01-14');
  const m45 = item(d45, 'manual')[0];
  assert.equal(m45.level, 'ok');
  assert.match(m45.text, /경계/);
  assert.equal(d45.mask, false);
  const d46 = at(utc(2027, 1, 15, 15, 0), '2027-01-15');
  const m46 = item(d46, 'manual')[0];
  assert.equal(m46.level, 'warn');
  assert.equal(item(d46, 'manual')[0].mask, true);
  assert.equal(d46.mask, true, '수동지표 WATCH 구간은 수량 숨김');
  const d68 = at(utc(2027, 2, 6, 15, 0), '2027-02-06');
  assert.equal(item(d68, 'manual')[0].level, 'stale');
  assert.equal(d68.state, 'stale');
  assert.match(item(d68, 'manual')[0].text, /오래됨/);
});

/* ---------------- F-08 오늘 날짜 사용 ---------------- */

test('F-08 판정은 오늘 날짜(todayISO·nowMs) — state.asOf 고정과 무관 · 게이트 블록은 state 를 참조하지 않는다', () => {
  const block = slice(app, '/* ---- V45-FRESH-GATE-START ---- */', '/* ---- V45-FRESH-GATE-END ---- */');
  assert.equal(/state\.asOf/.test(block), false, '게이트 블록은 state.asOf 를 읽지 않는다');
  const nowMs = utc(2026, 12, 26, 13, 56);
  const a = G.evaluateFreshGate(baseCtx({ nowMs, todayISO: '2026-12-26' }));
  const b = G.evaluateFreshGate(baseCtx({ nowMs, todayISO: '2027-01-15' }));
  assert.equal(item(a, 'manual')[0].level, 'ok');
  assert.equal(item(b, 'manual')[0].level, 'warn');
  assert.notEqual(item(a, 'manual')[0].short, item(b, 'manual')[0].short);
  /* 엔진 입력 불변 — asOf 는 modelInput 에서 state.asOf 로 들어간다(기존 코드 그대로) */
  assert.ok(app.includes('asOf: state.asOf || todayISO(),'));
});

/* ---------------- F-09 흐름 상태 · 마스킹 문구 ---------------- */

test('F-09 흐름 상태 — stale/unknown 은 수량·금액 — 마스킹 · 합계 "금액 미확정" · 30초 판단 "주문 수량 보류"', () => {
  const stale = G.evaluateFreshGate(baseCtx({ priceEnd: '2026-12-23' }));
  assert.equal(stale.mask, true);
  const ok = G.evaluateFreshGate(baseCtx());
  assert.equal(ok.mask, false);
  const row = slice(app, '  function presetOrderRowHtml(r, mask) {', '  function presetContributionHtml() {');
  assert.ok(row.includes('po-nums pending') && row.includes("'—'"), '수량·금액 자리 —');
  assert.ok(row.includes('신선도 확인 후 수량 확정'));
  assert.ok(row.includes('r.sellReviewReason'));
  const pc = slice(app, 'function presetContributionHtml() {', '/* ① 30초 판단 카드');
  assert.ok(pc.includes('금액 미확정(신선도 확인 후)'));
  assert.ok(pc.includes('매수 대상 <b>'));
  const q30 = slice(app, 'function presetQuick30Html(pv) {', 'function presetSideTag(');
  assert.ok(q30.includes('주문 수량 보류'));
  assert.ok(q30.includes('freshGateClass(g)'));
  assert.ok(q30.includes('g.mask'));
  /* 합계 금액을 마스킹 상태에서 쓰지 않는다 */
  assert.ok(pc.indexOf("if (masked) {") > -1 && pc.indexOf("if (masked) {") < pc.indexOf("'종목 ' + esc(money(pl.buyTotal))"));
});

/* ---------------- F-10 사이클 기준월 ---------------- */

test('F-10 사이클 기준월 — 1개월 ok · 2개월 이상 경고(차단 아님)', () => {
  const g1 = G.evaluateFreshGate(baseCtx({ cycleUs: '2026-11', cycleKr: '2026-11' }));
  assert.equal(item(g1, 'cycle')[0].level, 'ok');
  const g2 = G.evaluateFreshGate(baseCtx({ cycleUs: '2026-11', cycleKr: '2026-10' }));
  const cy = item(g2, 'cycle')[0];
  assert.equal(cy.level, 'warn');
  assert.match(cy.text, /2개월 전 기준/);
  assert.equal(g2.hasWarn, true);
  assert.equal(g2.mask, false, '사이클 지연만으로 수량을 숨기지 않는다');
  assert.equal(g2.state, 'ok');
});

/* ---------------- F-11 환율 기준일 ---------------- */

test('F-11 환율 기준일 — 미국 직투(과세) 매도에 쓰이므로 낡으면 경고+수량 가림 · 다른 계좌는 라벨만', () => {
  const ok = G.evaluateFreshGate(baseCtx());
  assert.equal(item(ok, 'fx')[0].level, 'ok');
  assert.ok(item(ok, 'fx')[0].short.includes('환율 2026-12-24'));
  const old = G.evaluateFreshGate(baseCtx({ fxLastDate: '2026-12-23' }));
  const fx = item(old, 'fx')[0];
  assert.equal(fx.level, 'stale');
  assert.match(fx.text, /환율 2026-12-23.*기준\(낡음\)/);
  assert.match(fx.text, /미국 직투.*매도/);
  assert.equal(fx.mask, true, '낡은 환율로 미국 직투 매도 수량을 계산하지 않는다(sell 범위)');
  assert.equal(fx.scope, 'sell');
  assert.equal(old.mask, false, '2027-01-02 P1 — 낡은 환율은 매도만 보류하고 신규 매수 등 나머지 수량은 가리지 않는다');
  assert.equal(old.sellHold, true);
  /* 미국 ISA(비과세) 매도 수량은 환율에 의존하지 않는다 — 경고만 */
  const other = G.evaluateFreshGate(baseCtx({ accountId: 'us-isa', fxInOrders: false, fxLastDate: '2026-12-23' }));
  assert.equal(item(other, 'fx')[0].level, 'warn');
  assert.equal(other.mask, false);
  /* 관측일을 모르면 미국 직투는 가린다 */
  const undated = G.evaluateFreshGate(baseCtx({ fxLastDate: null }));
  assert.equal(item(undated, 'fx')[0].level, 'stale');
  assert.equal(item(undated, 'fx')[0].mask, true);
  assert.equal(item(undated, 'fx')[0].scope, 'sell');
  assert.equal(undated.mask, false, '2027-01-02 P1 — 매도만 보류, 화면 전체 가림 아님');
  assert.equal(undated.sellHold, true);
});

/* ---------------- F-12 기준가 원천 ---------------- */

test('F-12 기준가 원천 분류 — saved(직접 입력) · quotes(자동 종가) · fixture 2026-11-27 → STALE', () => {
  const saved = G.evaluateFreshGate(baseCtx({ priceSource: { type: 'saved' } }));
  assert.equal(item(saved, 'priceSource')[0].level, 'warn', '언제 넣었는지 모르는 값은 알린다(가리지는 않는다)');
  assert.match(item(saved, 'priceSource')[0].text, /직접 입력/);
  assert.equal(saved.mask, false);
  const today = G.evaluateFreshGate(baseCtx({ priceSource: { type: 'saved', asOf: '2026-12-27' } }));
  assert.equal(item(today, 'priceSource')[0].level, 'info');
  const oldTyped = G.evaluateFreshGate(baseCtx({ priceSource: { type: 'saved', asOf: '2026-12-01' } }));
  assert.equal(oldTyped.mask, true, '몇 주 전에 넣은 현재가로 주문 수량을 내지 않는다');
  /* 종목마다 원천이 다르면 가장 나쁜 것을 따른다 — 예전에는 첫 종목만 봤다 */
  const mixed = G.evaluateFreshGate(baseCtx({ priceSource: [
    { type: 'quotes', asOf: '2026-12-24', market: 'us', name: 'SGOV' },
    { type: 'fixture', asOf: '2026-11-27', market: 'us', name: 'VTI' },
  ] }));
  assert.equal(mixed.mask, true);
  assert.match(item(mixed, 'priceSource')[0].text, /2026-11-27.*VTI/);
  const quotes = G.evaluateFreshGate(baseCtx());
  assert.equal(item(quotes, 'priceSource')[0].level, 'ok');
  assert.equal(item(quotes, 'priceSource')[0].short, '기준가 비수정 종가 2026-12-24');
  /* 픽스처(2026-11-27) — v44 기본값이던 상태 → STALE → 수량 숨김 */
  const fixture = G.evaluateFreshGate(baseCtx({ priceSource: { type: 'fixture', asOf: '2026-11-27', market: 'us' } }));
  const ps = item(fixture, 'priceSource')[0];
  assert.equal(ps.level, 'stale');
  assert.match(ps.text, /2026-11-27/);
  assert.match(ps.text, /자동 갱신 아님/);
  assert.equal(fixture.state, 'stale');
  assert.equal(fixture.mask, true);
  /* 날짜 없는 수동가는 무시하고 자동 기준가로 계산하며, 이유를 경고로 보여 준다(P0-2) */
  const ignored = G.evaluateFreshGate(baseCtx({ currency: 'KRW', priceSource: [{ type: 'quotes', asOf: '2026-12-24', market: 'us', name: '379800', ignored: { price: 20000, asOf: null, reason: 'no-date' } }] }));
  assert.equal(item(ignored, 'priceIgnored')[0].level, 'warn');
  assert.match(item(ignored, 'priceIgnored')[0].text, /20,000원.*입력 날짜 없음.*자동 기준가/);
  /* 2027-01-02 P0 — 달러 계좌의 무시 안내는 원이 아니라 $ 로 적는다. */
  const usdIgnored = G.evaluateFreshGate(baseCtx({ currency: 'USD', priceSource: [{ type: 'quotes', asOf: '2026-12-24', market: 'us', name: 'SGOV', ignored: { price: 50, asOf: null, reason: 'no-date' } }] }));
  assert.match(item(usdIgnored, 'priceIgnored')[0].text, /\$50/);
  assert.doesNotMatch(item(usdIgnored, 'priceIgnored')[0].text, /50원/);
  assert.equal(ignored.mask, false, '자동 기준가는 유효하므로 수량을 가리지 않는다');
  /* app.js 의 priceSource 분류: 날짜가 유효하고 자동 기준가보다 최신인 직접 입력 → quotes → 픽스처 순서 */
  const rowsFn = slice(app, '  function presetRowsFor(account) {', '  /* 현재 계좌의 프리셋 뷰');
  assert.ok(rowsFn.includes("typedDateReason") && rowsFn.includes('at > todayStr'), '미래 날짜·날짜 없음 수동가는 거부한다');
  assert.ok(rowsFn.includes('atSession') && rowsFn.includes('fgInputSessionDate'), '2027-01-02 P0-3 — 직접 입력가는 입력이 속한 거래 세션(미국 확정 종가 날짜)과 견준다');
  assert.ok(rowsFn.includes('q.asOf >= atSession'), '같은 세션의 자동 종가가 오면 수동가보다 우선한다');
  assert.ok(rowsFn.indexOf("source = 'saved'") > -1 && rowsFn.indexOf("source = 'saved'") < rowsFn.indexOf("source = 'quotes'"), 'saved.price 우선, quotes 다음');
  assert.ok(rowsFn.indexOf("source = 'quotes'") < rowsFn.indexOf("source = 'coreOptions'"), 'quotes 다음 픽스처');
  const hf = slice(app, '  function holdingsFor(account) {', '  function hasHoldings(account) {');
  assert.equal(hf.includes('QUOTES'), false, '엔진 입력 holdingsFor 는 비수정 종가를 쓰지 않는다(불변)');
});

/* ---------------- F-13 정적 검사 ---------------- */

test('F-13 정적 검사 — index.html 번들 · app.js MCR/MCQ 클래스·문구 · sw.js 캐시 v45·ASSETS', () => {
  assert.ok(html.includes('<script src="quotes-data.js"></script>') && html.includes('<script src="ref-data.js"></script>'));
  assert.ok(html.indexOf('ref-data.js') < html.indexOf('app.js'));
  assert.ok(html.includes('id="backup-banner"'));
  assert.ok(app.includes('window.MCQ') && app.includes('window.MCR'));
  for (const s of ['fresh-gate', 'fg-ok', 'fg-wait', 'fg-stale', 'fg-unknown', 'fg-mark', 'fg-head', 'fg-body']) assert.ok(app.includes(s), s);
  assert.ok(app.includes('freshGateHtml()'));
  assert.ok(app.includes('freshGateNow()'));
  assert.match(sw, /const CACHE = 'macro-cycle-v\d+';/);
  assert.ok(sw.includes("'./ref-data.js'") && sw.includes("'./quotes-data.js'"));
  assert.ok(sw.includes('v45 3-2'));
  const css = read('app/styles.css');
  for (const s of ['.fg.fg-ok', '.fg.fg-wait', '.fg.fg-stale', '.fg.fg-unknown', '.backup-bar', '.po-row.po-review', '.po-nums.pending', '.card.exp']) assert.ok(css.includes(s), `css ${s}`);
});
