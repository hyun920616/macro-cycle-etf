/**
 * 7) 픽스처 무결성 — 엑셀에서 뽑아온 값이 그대로인지 지키는 회귀 방지선
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts, golden, coreOptions, live } from './helpers.mjs';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const { macroUS, macroKR, momentum, fundamental } = live;
const formulas = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures/workbook-formulas.json'), 'utf8'));
const near = (a, b) => Math.abs(a - b) < 1e-9;

test('원본 수식 덤프: 워크북 3종 × 필수 시트가 모두 있다', () => {
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const book = formulas[id];
    assert.ok(book, id);
    for (const sheet of ['Macro_Input', 'Scoring_Model', 'Allocation_Model', 'V3_Control', 'Signal_Gates', 'Fundamental_Gates', 'State_Log']) {
      assert.ok(book.sheets[sheet], `${id}/${sheet}`);
    }
  }
  // 수식 원문이 실제로 들어 있는지(값만 뽑고 끝나지 않았는지) 확인
  const scoring = formulas['us-direct'].sheets.Scoring_Model;
  const withFormula = scoring.filter((c) => typeof c.formula === 'string' && c.formula.startsWith('='));
  assert.ok(withFormula.length > 80);
  assert.ok(withFormula.some((c) => c.cell === 'C16' && c.formula.includes('$B$15*3')));
});

test('거시지표: 시장별 10개, 가중치 합 100, 관측일·출처가 채워짐', () => {
  for (const [market, fixture] of [['us', macroUS], ['kr', macroKR]]) {
    assert.equal(fixture.indicators.length, 10, market);
    assert.ok(near(fixture.weightTotal, 100));
    for (const ind of fixture.indicators) {
      assert.ok(ind.label && ind.weight > 0, `${market} ${ind.id}`);
      assert.match(ind.obsDate, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(String(ind.source).startsWith('http'));
      assert.ok(['FRESH', 'WATCH', 'STALE', 'DATE INPUT'].includes(ind.stale));
    }
  }
  assert.deepEqual(macroUS.indicators.map((i) => i.weight), [12, 10, 10, 12, 12, 10, 8, 8, 8, 10]);
  assert.deepEqual(macroKR.indicators.map((i) => i.weight), [15, 10, 10, 14, 12, 8, 8, 8, 8, 7]);
});

test('계좌 3종: ETF 12개, 국면별 배분 100%, 현금성 대기 자산 포함', () => {
  assert.equal(accounts.accounts.length, 3);
  for (const account of accounts.accounts) {
    assert.equal(account.etfs.length, 12, account.id);
    assert.ok(account.etfs.some((e) => e.key === account.cashPark), `${account.id} cashPark`);
    for (const regime of ['winter', 'spring', 'summer', 'autumn']) {
      const sum = account.etfs.reduce((s, e) => s + e.alloc[regime], 0);
      assert.ok(near(sum, 100), `${account.id} ${regime} ${sum}`);
    }
    const roles = new Set(account.etfs.map((e) => e.role));
    assert.ok(roles.has('CORE') && roles.has('CYCLE') && roles.has('DEFENSE'));
  }
  assert.equal(accounts.accounts.find((a) => a.id === 'kospi-isa').limits.cycleCap, 35);
  assert.equal(accounts.accounts.find((a) => a.id === 'us-direct').limits.cycleCap, 30);
});

test('상품매핑: 미국 원형 ↔ 국내상장 코드가 12쌍 모두 연결된다', () => {
  const isa = accounts.accounts.find((a) => a.id === 'us-isa');
  const map = accounts.productMapping['us-isa'];
  for (const etf of isa.etfs) {
    const m = map[etf.underlying];
    assert.ok(m, etf.underlying);
    assert.equal(String(m.krCode), String(etf.key));
  }
  const kospiMap = accounts.productMapping['kospi-isa'];
  assert.equal(Object.keys(kospiMap).length, 12);
  assert.equal(kospiMap['KODEX KOFR금리액티브(합성)'].krCode, '423160');
});

test('모멘텀·펀더멘털: 계좌별 12행, 판정/게이트 타입이 들어 있다', () => {
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    assert.equal(momentum[id].length, 12, id);
    assert.equal(fundamental[id].length, 12, id);
    for (const row of momentum[id]) {
      assert.ok(['강세', '중립', '약세', '입력 필요'].includes(row.verdict));
      assert.ok(row.price > 0 && row.ma50 > 0 && row.ma200 > 0);
    }
    for (const row of fundamental[id]) {
      assert.ok(['EQUITY', 'NON-EQUITY'].includes(row.gateType));
    }
  }
});

test('골든: 3계좌 모두 엑셀 캐시값(국면·단계·Risk Gate)이 기록돼 있다', () => {
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const g = golden[id];
    assert.ok(g.scoring.currentRegime);
    assert.ok(['HOLD', 'WATCH', 'CONFIRM', 'IMPLEMENT'].includes(g.v3Control.finalStage));
    assert.ok(['PASS', 'FAIL'].includes(g.v3Control.risk.overall));
    assert.equal(g.signalGates.rows.length, 12);
  }
  assert.ok(near(golden['us-direct'].scoring.fitness.E, 88));
  assert.ok(Math.abs(golden["kospi-isa"].scoring.fitness.E - 218 / 3) < 1e-6);
  assert.equal(golden['us-direct'].validation.at(-1).result, 'PASS');
});

test('State_Log 이전월 스냅샷이 골든에 남아 있다(상태전이 대조용)', () => {
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const s = golden[id].stateLog;
    assert.match(s.asOf, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(s.stage && s.regime && s.dataQuality);
  }
});

test('C3: 3계좌 전 종목(36개)에 쉬운 한 줄 설명이 있다', () => {
  for (const account of accounts.accounts) {
    for (const etf of account.etfs) {
      assert.ok(typeof etf.desc === 'string' && etf.desc.trim().length >= 3, `${account.id} ${etf.key} 설명 없음`);
    }
  }
  const us = accounts.accounts.find((a) => a.id === 'us-direct');
  assert.equal(us.etfs.find((e) => e.key === 'XLK').desc, '미국 기술주 (IT·반도체)');
});

test('C3: VOO/VTI 주문 기준가 옵션 — 같은 날 종가, 두 티커 가격이 다르다', () => {
  const voo = coreOptions.options.find((o) => o.ticker === 'VOO');
  const vti = coreOptions.options.find((o) => o.ticker === 'VTI');
  assert.ok(voo && vti);
  assert.equal(coreOptions.asOf, '2026-11-27');
  assert.ok(Math.abs(voo.price - 669.79) < 1e-9);
  assert.ok(Math.abs(vti.price - 359.4) < 1e-9);
  assert.ok(vti.price < voo.price * 0.6, 'VTI 가 VOO 의 60% 미만');
});

test('C1: macro-us 은 수동 스냅숏(자동 수집 대상 아님)을, macro-kr 은 자동 9 + 수동 1 을 명시한다', () => {
  /* 41라운드(한국 9지표 ECOS 자동 수집) — macro-kr 은 더 이상 '전부 수동' 스냅숏이 아니다.
   *  수출 증감률(kr-4)만 수동이고 나머지 9개는 매일 ECOS 로 갱신된다. */
  assert.equal(macroUS.snapshot.kind, 'manual');
  assert.match(macroUS.snapshot.collectedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(macroUS.snapshot.label.includes('자동 수집 대상 아님'), 'us');

  assert.equal(macroKR.snapshot.kind, 'auto-9-manual-1');
  assert.match(macroKR.snapshot.collectedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(macroKR.snapshot.label.includes('자동 9 + 수동 1'), 'kr');
  assert.ok(!macroKR.snapshot.label.includes('자동 수집 대상 아님'), 'kr 은 자동 수집 대상이다');

  for (const [name, f] of [['us', macroUS], ['kr', macroKR]]) {
    for (const ind of f.indicators) {
      assert.ok('releaseDate' in ind && 'nextRelease' in ind, `${name} ${ind.id}`);
    }
  }
  /* 지표별 자동 여부 — 9개 자동 · kr-4 1개 수동 */
  const autoIds = macroKR.indicators.filter((i) => i.auto).map((i) => i.id);
  assert.deepEqual(autoIds, ['kr-1', 'kr-2', 'kr-3', 'kr-5', 'kr-6', 'kr-7', 'kr-8', 'kr-9', 'kr-10']);
  assert.equal(macroKR.indicators.filter((i) => !i.auto).length, 1);
  assert.equal(macroKR.indicators.find((i) => i.id === 'kr-4').auto, false);
  for (const id of autoIds) {
    const ind = macroKR.indicators.find((i) => i.id === id);
    assert.match(ind.source, /ecos\.bok\.or\.kr/, `${id} 출처는 ECOS`);
    assert.match(ind.autoSource, /ECOS/, `${id} autoSource`);
    assert.ok(ind.autoItem && ind.autoItem.stat, `${id} 통계표·항목 코드`);
  }
});
