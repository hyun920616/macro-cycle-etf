/**
 * v45(3-2) — 조건부 3계좌 통합 익스포저 1줄 바(F) · 경량 Behavior Log(H) · 3-1 valuationGate 결측 표시 (설계서 §4·§5·§6)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { read, readJSON, loadExposure, loadBackup, loadGlobal, slice } from './v45-helpers.mjs';

const app = read('app/app.js');
const E = loadExposure(app);
const B = loadBackup(app);
const accs = readJSON('fixtures/accounts.json').accounts;
const accounts = accs.map((a) => ({ id: a.id, currency: a.currency, etfs: a.etfs }));
const equityKeysByAccount = new Function('return ' + app.match(/var PRESET_EQUITY_KEYS = (\{[\s\S]*?\});/)[1])();

const HOLDINGS = {
  'us-direct': {
    cash: 100,
    addCash: 0,
    rows: [
      { key: 'VOO/VTI', qty: 10, price: 680.68 },
      { key: 'IEF', qty: 10, price: 90.73 },
      { key: 'TLT', qty: 10, price: 79.67 },
      { key: 'SGOV', qty: 5, price: 100.37 },
      { key: 'XLK', qty: 5, price: 167.56 },
    ],
  },
  'us-isa': {
    cash: 150000,
    addCash: 0,
    rows: [
      { key: '379800', qty: 10, price: 22210 },
      { key: '0091C0', qty: 10, price: 9375 },
      { key: '484790', qty: 5, price: 7995 },
    ],
  },
  'kospi-isa': {
    cash: 50000,
    addCash: 0,
    rows: [
      { key: '069500', qty: 10, price: 81495 },
      { key: '423160', qty: 5, price: 110930 },
    ],
  },
};
const FX = 1336.25;
const exOf = (included, pick = 'U0', holdings = HOLDINGS) =>
  E.computeExposure({ accounts, holdings, included, fxRate: FX, fxDate: '2026-12-24', r39pick: pick, equityKeysByAccount });

/* ---------------- F: 통합 익스포저 ---------------- */

test('X-01 0계좌 입력 — 바 없음(빈 문자열) · includedCount 0', () => {
  const ex = exOf([]);
  assert.equal(ex.includedCount, 0);
  assert.equal(ex.stockPct, null);
  const fn = slice(app, '  function exposureBarHtml() {', '  /* ---------------- H 경량 Behavior Log');
  assert.ok(fn.includes("if (!included.length) return '';"), '보유 입력이 하나도 없으면 바를 그리지 않는다');
  assert.ok(fn.includes('hasHoldings(a)'), '보유 입력이 있는 계좌만 포함');
});

test('X-02 3/3 입력 — 주식/방어 · USD 노출 · 한국:미국·해외 · 3/3 계좌', () => {
  const ex = exOf(['us-direct', 'us-isa', 'kospi-isa']);
  assert.equal(ex.includedCount, 3);
  assert.equal(ex.partial, false);
  assert.deepEqual(ex.missing, []);
  assert.equal(ex.stockPct, 73.9);
  assert.equal(ex.defensePct, 26.1);
  assert.equal(ex.usdPct, 88.8);
  assert.equal(ex.krPct, 10.3);
  assert.equal(ex.foreignPct, 89.7);
  assert.ok(Math.abs(ex.stockPct + ex.defensePct - 100) < 0.11);
  assert.ok(Math.abs(ex.krPct + ex.foreignPct - 100) < 0.11);
  /* USD 환산: us-direct 달러 평가액 × 1336.25 가 원화 총액에 들어간다 */
  const usdTotal = 10 * 680.68 + 10 * 90.73 + 10 * 79.67 + 5 * 100.37 + 5 * 167.56 + 100;
  assert.ok(ex.perAccount.find((a) => a.id === 'us-direct').total > usdTotal * FX - 1);
});

test('X-03 부분 집계(2/3) — 미입력 계좌는 0%가 아니라 "미입력" · 분모에서 제외 · chip 문구', () => {
  const ex = exOf(['us-direct', 'kospi-isa']);
  assert.equal(ex.partial, true);
  assert.equal(ex.includedCount, 2);
  assert.equal(ex.totalAccounts, 3);
  assert.deepEqual(ex.missing, [{ id: 'us-isa', label: '미국 ISA' }]);
  /* us-isa 가 0% 로 들어가지 않는다 — 포함 계좌만의 비중이고 주식+방어=100 */
  assert.equal(ex.stockPct, 75);
  assert.equal(ex.defensePct, 25);
  assert.equal(ex.usdPct, 90.4);
  assert.equal(ex.krPct, 9.6);
  assert.equal(ex.foreignPct, 90.4);
  assert.ok(Math.abs(ex.stockPct + ex.defensePct - 100) < 0.11);
  /* 한국 ISA 미입력이면 한국 줄은 — */
  const noKr = exOf(['us-direct', 'us-isa']);
  assert.equal(noKr.krMissing, true);
  assert.deepEqual(noKr.missing.map((m) => m.id), ['kospi-isa']);
  const fn = slice(app, '  function exposureBarHtml() {', '  /* ---------------- H 경량 Behavior Log');
  assert.ok(fn.includes('부분 집계(') && fn.includes('계좌)'));
  assert.ok(fn.includes('<b>미입력</b>'));
  assert.ok(fn.includes('(한국 ISA 미입력)'));
  assert.ok(fn.includes('0%로 계산하지 않고 집계에서 제외'));
});

test('X-04 fx 속성 매핑 — 환헤지·국내자산 USD 0 · 환노출 100% · USD 현금 포함 · IEF·TLT(fx 없음·USD) 환노출', () => {
  /* us-isa 만: 379800 환노출 · 0091C0/484790 환헤지 · 현금 KRW */
  const isa = exOf(['us-isa'], 'U0');
  assert.equal(isa.perAccount[0].usd, 222100, '379800(환노출)만 USD 노출');
  /* kospi-isa: 국내자산 전부 → USD 0 */
  const kr = exOf(['kospi-isa'], 'U0');
  assert.equal(kr.usdPct, 0);
  assert.equal(kr.krPct, 100);
  /* us-direct: IEF·TLT(fx 누락·currency USD) 도 환노출, USD 현금도 포함 → USD 100% */
  const us = exOf(['us-direct'], 'U0');
  assert.equal(us.usdPct, 100);
  assert.equal(us.krPct, 0);
  assert.equal(us.foreignPct, 100);
  /* 현금이 USD 노출에 들어가는지: 현금만 있어도 USD 100% */
  const cashOnly = E.computeExposure({
    accounts,
    holdings: { 'us-direct': { cash: 500, addCash: 0, rows: [] } },
    included: ['us-direct'],
    fxRate: FX,
    r39pick: 'U0',
    equityKeysByAccount,
  });
  assert.equal(cashOnly.usdPct, 100);
  assert.ok(Math.abs(cashOnly.totalKrw - 500 * FX) < 1e-6);
});

test('X-05 r39 결합 가정 — pick U0 100% · M5 50% · H0 0% (ISA 미국주식 슬리브)', () => {
  const u0 = exOf(['us-isa'], 'U0');
  const m5 = exOf(['us-isa'], 'M5');
  const h0 = exOf(['us-isa'], 'H0');
  assert.equal(u0.pickFactor, 1);
  assert.equal(m5.pickFactor, 0.5);
  assert.equal(h0.pickFactor, 0);
  assert.equal(u0.usdPct, 43.9);
  assert.equal(m5.usdPct, 22);
  assert.equal(h0.usdPct, 0);
  assert.equal(E.exposurePickFactor('U0'), 1);
  assert.equal(E.exposurePickFactor('M5'), 0.5);
  assert.equal(E.exposurePickFactor('H0'), 0);
  /* us-direct(직접 보유 달러 자산)는 pick 과 무관하게 USD 100% */
  assert.equal(exOf(['us-direct'], 'H0').usdPct, 100);
  /* r39-fx.json 실제 결정 = U0 · 바 각주 문구 */
  const r39 = readJSON('data/r39-fx.json');
  assert.equal(r39.judgment.decision.pick, 'U0');
  const fn = slice(app, '  function exposureBarHtml() {', '  /* ---------------- H 경량 Behavior Log');
  assert.ok(fn.includes('39R ') && fn.includes('r39-fx.json'));
  assert.ok(fn.includes('U0') && fn.includes('환노출 유지'));
});

test('X-06 USD→KRW 환산 — fxRate 적용 · 날짜 라벨 · FX 낡음 라벨', () => {
  const one = E.computeExposure({
    accounts,
    holdings: { 'us-direct': { cash: 0, addCash: 0, rows: [{ key: 'VOO/VTI', qty: 1, price: 680.68 }] } },
    included: ['us-direct'],
    fxRate: FX,
    fxDate: '2026-12-24',
    r39pick: 'U0',
    equityKeysByAccount,
  });
  assert.ok(Math.abs(one.totalKrw - 680.68 * FX) < 1e-6);
  assert.equal(one.fxRate, FX);
  assert.equal(one.fxDate, '2026-12-24');
  const fn = slice(app, '  function exposureBarHtml() {', '  /* ---------------- H 경량 Behavior Log');
  assert.ok(fn.includes('환율 ') && fn.includes('fxRate') && fn.includes('fxDate'));
  assert.ok(fn.includes('환율 낡음'));
});

/* ---------------- H: Behavior Log ---------------- */

test('H-01 Behavior Log 1줄 체크 — 실행/보류 + 사유 코드 저장·덮어쓰기(월 1건)', () => {
  let log = null;
  log = B.behaviorRecord(log, { month: '2026-12', at: '2026-12-27', action: 'executed', reasonCode: null });
  assert.equal(log.entries.length, 1);
  log = B.behaviorRecord(log, { month: '2026-12', at: '2026-12-28', action: 'skipped', reasonCode: 'BROKER_ISSUE' });
  assert.equal(log.entries.length, 1);
  assert.equal(log.entries[0].reasonCode, 'BROKER_ISSUE');
  /* 화면 소스: 실행/보류 버튼 · 사유 코드 칩 6종 · 로컬 저장 키 */
  const line = slice(app, '  function behaviorLineHtml() {', '  function recordBehaviorAction(');
  assert.ok(line.includes('이번 달 실행함') && line.includes('이번 달 보류'));
  assert.ok(line.includes('behavior-reason') && line.includes('BEHAVIOR_REASONS'));
  assert.ok(app.includes("var BEHAVIOR_STORE = 'mcpwa.behavior.v1';"));
  assert.ok(app.includes("var BEHAVIOR_REASONS = [") && app.includes('PLANNED_PAUSE'));
  const rec = slice(app, '  function recordBehaviorAction(action, reasonCode) {', '  /* ---------------- v45 동작 처리');
  assert.ok(rec.includes('behaviorRecord(log') && rec.includes('saveBehavior(next)'));
  assert.ok(rec.includes('verdictMonth()'), '이번 달 = 판정 기준월');
});

test('H-02 계획된 중단 분모 제외 — PLANNED_PAUSE 는 관측 대상 달에서 빠진다', () => {
  let log = null;
  log = B.behaviorRecord(log, { month: '2026-12', at: '2026-12-31', action: 'executed', reasonCode: null });
  log = B.behaviorRecord(log, { month: '2027-01', at: '2027-01-02', action: 'skipped', reasonCode: 'PLANNED_PAUSE' });
  log = B.behaviorRecord(log, { month: '2027-02', at: '2027-02-02', action: 'skipped', reasonCode: 'MARKET_STALE' });
  const sum = B.behaviorSummary(log);
  assert.equal(sum.plannedPaused, 1);
  assert.equal(sum.observed, 2);
  assert.equal(sum.recorded, 2);
  assert.ok(sum.text.includes('계획 중단 1개 제외'));
  /* 기록 없는 달이 해석에 끼지 않는다 — 미기록 != 미실행 문구 */
  const line = slice(app, '  function behaviorLineHtml() {', '  function recordBehaviorAction(');
  assert.ok(line.includes('미기록이지 미실행이 아닙니다'));
});

test('H-03 헤드라인 금지 — 요약에 지속률·% 없음 · <details> 안에만 · 비공개', () => {
  let log = null;
  log = B.behaviorRecord(log, { month: '2026-12', at: '2026-12-31', action: 'executed', reasonCode: null });
  const sum = B.behaviorSummary(log);
  assert.ok(!/지속률|%/.test(sum.text), sum.text);
  const line = slice(app, '  function behaviorLineHtml() {', '  function recordBehaviorAction(');
  assert.ok(line.includes('<details class="bh-sum">'));
  const detailsBlock = line.slice(line.indexOf('<details class="bh-sum">'), line.indexOf('</details>'));
  assert.ok(detailsBlock.includes('sum.text'), '요약 문구는 details 안에만');
  assert.ok(!line.slice(0, line.indexOf('<details class="bh-sum">')).includes('sum.text'), 'details 앞에는 요약 없음');
  assert.ok(line.includes('비공개'));
  assert.ok(!/지속률/.test(app));
});

/* ---------------- 3-1 valuationGate 결측 표시 ---------------- */

test('3-1 valuationGate 결측 표시 — 기본 경로에서도 "미적용(결측) 36/36" 투명 표기 (산식·가중치 불변)', () => {
  const fundamental = readJSON('tests/fixtures/excel-2026-11/fundamental.json');
  let rowsAll = 0;
  let rowsNull = 0;
  const eqPer = {};
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const eq = fundamental[id].filter((r) => r.gateType === 'EQUITY');
    eqPer[id] = eq.filter((r) => r.medianPE5y == null).length + '/' + eq.length;
    rowsAll += fundamental[id].length;
    rowsNull += fundamental[id].filter((r) => r.medianPE5y == null).length;
  }
  assert.equal(rowsAll, 36);
  assert.equal(rowsNull, 36, 'medianPE5y 36/36 종목 null');
  assert.deepEqual(eqPer, { 'us-direct': '8/8', 'us-isa': '8/8', 'kospi-isa': '10/10' });
  const fn = slice(app, '  function valuationGateNoteHtml() {', '  /* ---------------- F 조건부 3계좌 통합 익스포저');
  assert.ok(fn.includes('밸류에이션 Gate 미적용(결측)<'));
  assert.ok(fn.includes("allNull + '/' + allRows"), '36/36 은 전체 행 null 수로 계산');
  assert.ok(fn.includes('medianPE5y'));
  assert.ok(fn.includes('밸류 기여 0'));
  assert.ok(fn.includes('가중치 10은 그대로, 산식 변경 없음'));
  assert.ok(fn.includes('EQUITY 결측'));
  assert.ok(fn.includes('EXPOSURE_ACCOUNT_LABEL[id]'));
  const so = slice(app, '  function sectionOrdersPresetHtml(pv) {', '  function sectionOrders() {');
  assert.ok(so.includes('valuationGateNoteHtml()'), '이번 달 조정 카드에 표시');
  const checks = slice(app, '  function sectionChecks() {', '  function sectionStopList() {');
  assert.ok(checks.includes('valuationGateNoteHtml()'), '안전 규칙 확인 카드에도 표시');
  /* 산식·가중치는 그대로 */
  const model = read('engine/model.js');
  const gates = read('engine/gates.js');
  assert.ok(model.includes('valuationWeight: 10'));
  assert.ok(model.includes('valuationCheap: 0.9') && model.includes('valuationExpensive: 1.15'));
  assert.ok(gates.includes('medianPE5y'));
});
