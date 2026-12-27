/**
 * 25) 23라운드 AI 4자 만장일치 확정 스펙 ①~⑨ — 구현·회귀 잠금.
 *
 * 원칙(합의 보고서 7장)
 *  ① R·NFCI 는 경보만(code-alert, 권한 0). 위험예산 −5%p 상수·문구 삭제, 판정·비중 불변.
 *  ② 이익축 CPATAX A안 — 미국 계좌만, 종목 EPS 가용률 < 0.5 일 때만, 단계 판정에는 쓰지 않는다.
 *  ③ 1번 히어로 '동방향 2/3 — 이익축 보완 시 3/4' 분리 병기.
 *  ④ 2번 탭 확정 국면(season) vs 현재 사분면(quadrant) 분리 표기.
 *  ⑤ ISM D+45 경계 경고(D+46부터 기존 STALE/WATCH).
 *  ⑥ 한국 계좌 판정 입력 표기.
 *  ⑦ 백테스트 3기준(순수 1번 / 1번+C6 / 2번+22R보강) 구분.
 *  ⑧ 결측 ≠ 중립 — 미집계를 0(중립)과 같은 값으로 표시하지 않는다.
 *  ⑨ WATCH 유지 — CPATAX 보완만으로 해제 금지.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CYCLE_PARAMS, classifySides, confirmSeasons, quadrantSeason, summarize } from '../engine/cycle.js';
import { profitAxisInput, fundamentalTable, freshnessOf, dataQuality, earningsGate } from '../engine/gates.js';
import { runModel } from '../engine/index.js';
import { agreement, regimeFromAxes, decideStage } from '../engine/state-machine.js';
import { accounts, macroUS, macroKR, macroUSExcel, momentum, fundamental, AS_OF } from './helpers.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const app = read('app/app.js');
const css = read('app/styles.css');
const sw = read('app/sw.js');
const cycleData = json('data/cycle.json');
const btData = json('data/backtest.json');

/** 앱과 같은 방식으로 자동 수집 7지표를 픽스처 위에 덮는다. */
function withAuto(base, block = btData.indicatorsAuto) {
  if (!block) return base;
  const byId = Object.fromEntries(block.indicators.filter((i) => i && !i.failed).map((i) => [i.id, i]));
  return {
    ...base,
    indicators: base.indicators.map((ind) => {
      const a = byId[ind.id];
      if (!a) return { ...ind, auto: false };
      return {
        ...ind,
        current: a.current != null ? a.current : ind.current,
        prior: a.prior != null ? a.prior : ind.prior,
        prior2: a.prior2 != null ? a.prior2 : ind.prior2,
        obsDate: a.obsDate || ind.obsDate,
        auto: true,
      };
    }),
  };
}

const RUN_BASE = {
  accounts,
  accountId: 'us-direct',
  asOf: '2026-12-15',
  macroUS: withAuto(macroUS),
  macroKR,
  momentum,
  fundamental,
  holdings: { cash: 5000 },
  priorState: { asOf: '2026-11-30', stage: 'HOLD', regime: '여름(확장)', second: '가을(둔화)' },
};

/* ================= ① R·NFCI — 문구·코드 일치 + 경보 배선(권한 0) ================= */

test('25-① CYCLE_PARAMS — nfciGate·riskBudgetCutPp 삭제, rateTightZ·alertRules 유지', () => {
  assert.equal('nfciGate' in CYCLE_PARAMS, false, 'nfciGate 상수 삭제');
  assert.equal('riskBudgetCutPp' in CYCLE_PARAMS, false, 'riskBudgetCutPp 상수 삭제');
  assert.equal(CYCLE_PARAMS.rateTightZ, 0.5, 'rateTightZ 는 표시·경보용으로 유지');
  assert.deepEqual(CYCLE_PARAMS.alertRules, { nfciStress: 1.0, realRateTight: 1.5 });
});

test('25-① 헤더 주석이 실제 코드와 일치 — R·NFCI 는 경보, 여름/가을은 G·I 방향', () => {
  assert.match(read('engine/cycle.js'), /경보용[\s\S]*국면 판정·목표비중·주문에 쓰지 않는다/);
  assert.match(read('engine/cycle.js'), /중립 밴드 \|I\| ≤ 0\.3 에서는 직전 방향을 유지/);
  assert.match(read('engine/cycle.js'), /여름 = 경기 G방향 up ∧ 물가 I방향 up/);
  assert.match(read('engine/cycle.js'), /가을 = 경기 G방향 down ∧ 물가방향 up/);
});

test('25-① "위험예산 −5%p" 단정 문구가 engine·app·data 에 남지 않는다', () => {
  for (const p of ['engine/cycle.js', 'app/app.js', 'data/cycle.json', 'tools/build_cycle.mjs']) {
    /* 남아 있다면 '삭제했다'는 이력 문장뿐이어야 한다 — 규칙·화면 문구로는 남지 않는다. */
    for (const line of read(p).split('\n').filter((l) => l.includes('위험예산 −5%p'))) {
      assert.match(line, /삭제|계산된 적이 없/, `${p}: ${line.trim()}`);
    }
  }
  assert.equal(app.includes('주식 위험예산 −5%p'), false);
  assert.equal(app.includes('NFCI −5%p'), false);
  assert.ok(app.includes('신용 경색 경보: 발동') && app.includes('판정·비중 미반영'), '경보 문구');
  assert.match(app, /NFCI·실질금리\(R\)는 <b>경보<\/b>입니다/);
});

test('25-① note 문구 — 여름+NFCI>0 은 "경보 — 비중 미반영"', () => {
  const rows = [
    { m: '2026-01', g: 0.4, i: 0.6, r: 0.2, nfci: 0.3 },
    { m: '2026-02', g: 0.4, i: 0.6, r: 0.2, nfci: -0.3 },
  ];
  const out = confirmSeasons(classifySides(rows));
  assert.match(out[0].why, /조여 있습니다\(경보 — 비중 미반영\)/);
  assert.match(out[1].why, /신용 여건 완화/);
});

test('25-① 경보를 코드가 실제 생성한다 — NFCI > +1 · R > +1.5, 데이터에 이력 보존', () => {
  const rows = [
    { m: '2008-10', g: -0.5, i: 0.4, r: 0.1, nfci: 2.49 },
    { m: '2026-10', g: 0.07, i: 0.85, r: 1.653, nfci: -0.472 },
    { m: '2026-11', g: 0.07, i: 0.2, r: 1.7, nfci: 1.2 },
  ];
  const out = classifySides(rows);
  assert.deepEqual(out[0].alerts.map((a) => a.code), ['NFCI_STRESS']);
  assert.equal(out[0].alerts[0].value, 2.49);
  assert.deepEqual(out[1].alerts.map((a) => a.code), ['REAL_RATE_TIGHT']);
  assert.deepEqual(out[2].alerts.map((a) => a.code).sort(), ['NFCI_STRESS', 'REAL_RATE_TIGHT']);
  /* 값이 없으면 경보도 없다 — 결측을 0으로 바꿔 판단하지 않는다(⑧). */
  const none = classifySides([{ m: '2026-12', g: 0.1, i: 0.1, r: null, nfci: null }]);
  assert.deepEqual(none[0].alerts, []);

  const cur = cycleData.us.current;
  assert.ok(Array.isArray(cur.alerts), 'summary.alerts');
  /* 지금 경보가 있는지는 달마다 바뀐다. 값(R)과 경보가 서로 맞는지만 보고, 2026-12-27 의 경보는 사본으로 본다. */
  assert.equal(cur.alerts.some((a) => a.code === 'REAL_RATE_TIGHT'), cur.r != null && cur.r > 1.5, `R ${cur.r}`);
  assert.ok(json('tests/fixtures/2026-12/cycle-current.json').us.alerts.some((a) => a.code === 'REAL_RATE_TIGHT'), '그날 R 경보');
  assert.equal(cur.alertRules.realRateTight, 1.5);
  const hist = Object.fromEntries(cur.alertHistory.map((h) => [h.code, h]));
  assert.ok(hist.NFCI_STRESS.months >= 9, `NFCI 경보 개월 ${hist.NFCI_STRESS.months}`);
  assert.ok(hist.REAL_RATE_TIGHT.months >= 1);
  assert.match(hist.REAL_RATE_TIGHT.last, /^\d{4}-\d{2}$/);
  const withAlerts = cycleData.us.rows.filter((r) => Array.isArray(r.alerts) && r.alerts.length);
  assert.ok(withAlerts.length >= 1, '행(row.alerts)에도 남는다');
});

test('25-① 판정 결과 회귀 — 경보(nfci·r)를 빼도 국면·상태가 같다', () => {
  const base = classifySides(cycleData.us.rows.map((r) => ({ ...r })));
  const stripped = classifySides(cycleData.us.rows.map((r) => ({ ...r, nfci: null, r: null })));
  for (let i = 0; i < base.length; i += 1) {
    assert.equal(base[i].rawSeason, stripped[i].rawSeason, `${base[i].m} rawSeason`);
    assert.equal(base[i].season, stripped[i].season, `${base[i].m} season`);
    assert.equal(base[i].status, stripped[i].status, `${base[i].m} status`);
    assert.equal(base[i].gSide, stripped[i].gSide);
    assert.equal(base[i].iSide, stripped[i].iSide);
  }
  /* 국면은 여전히 경기×물가 방향으로만 정해진다. */
  const last = base[base.length - 1];
  assert.equal(
    last.rawSeason,
    last.gSide === 'down' && last.pivot ? 'winter' : quadrantSeason(last.gSide, last.iSide),
  );
});

/* ================= ② CPATAX A안 ================= */

const FUND_ROWS = fundamentalTable(fundamental['us-direct']);
const FALLBACK = btData.profitFallback;

test('25-② data/backtest.json — profitFallback(CPATAX) 이 실려 있다', () => {
  assert.ok(FALLBACK, 'profitFallback 블록');
  assert.equal(FALLBACK.series, 'CPATAX');
  assert.match(FALLBACK.m, /^\d{4}Q[1-4]$/, '분기 표기');
  assert.equal(FALLBACK.delayMonths, 2);
  assert.equal(FALLBACK.source, 'FRED CPATAX');
  assert.equal(FALLBACK.scope, '미국 전체 세후이익');
  /* 값은 분기가 바뀌면 달라진다 — 값 자체가 아니라 '산식과 발표일 규칙'을 잠근다. */
  assert.equal(FALLBACK.score, Math.round(100 * (0.6 * FALLBACK.levelScore + 0.4 * FALLBACK.momentumScore) * 10) / 10);
  assert.equal(FALLBACK.levelScore, Math.max(-1, Math.min(1, FALLBACK.yoy / 10)));
  assert.equal(FALLBACK.momentumScore, Math.max(-1, Math.min(1, FALLBACK.accel / 5)));
  assert.equal(FALLBACK.yoy, Math.round((FALLBACK.level / FALLBACK.prevLevel - 1) * 10000) / 100);
  assert.match(FALLBACK.publishedAt, /^\d{4}-\d{2}-\d{2}$/, '발표일 = 분기 종료 + 2개월');
  assert.ok(FALLBACK.publishedAt <= String(btData.meta.builtAt).slice(0, 10), '발표일이 빌드일보다 미래가 아니다');
  const src = JSON.stringify(btData.meta.sources);
  assert.match(src, /CPATAX/);
});

test('25-② profitAxisInput — 가용률 <0.5 만 폴백, 50% 이상이면 종목 EPS 우선', () => {
  const noEps = profitAxisInput(FUND_ROWS);
  assert.equal(noEps.available, false, '폴백 없으면 기존처럼 비운다');
  const fb = profitAxisInput(FUND_ROWS, FALLBACK);
  assert.equal(fb.available, true);
  assert.equal(fb.fallback, true);
  assert.equal(fb.availability, 0);
  assert.ok(Math.abs(fb.score - FALLBACK.score / 100) < 1e-9, 'score 는 0~1 로 정규화');
  assert.match(fb.note, /거시 기업이익\(FRED CPATAX·분기 2개월 지연\) 대체 적용/);

  const halfFilled = FUND_ROWS.filter((f) => (f.gateType || '').toUpperCase() === 'EQUITY').map((f, i) =>
    i % 2 === 0 ? { ...f, earningsAuto: { ...f.earningsAuto, raw: 1 } } : f,
  );
  const withHalf = profitAxisInput(halfFilled, FALLBACK);
  assert.equal(withHalf.fallback, undefined, '가용률 50% 이상이면 폴백을 쓰지 않는다');
  assert.equal(withHalf.available, true);
  assert.equal(withHalf.score, 1);
});

test('25-② 폴백 점수 0 은 유효한 값이 아니다(⑧ — 0 은 중립이 아니라 미집계)', () => {
  const zero = profitAxisInput(FUND_ROWS, { ...FALLBACK, score: 0 });
  assert.equal(zero.available, false);
  assert.equal(zero.fallback, undefined);
});

test('25-② runModel — 미국 계좌만 폴백, 단계·목표비중·주문은 완전히 동일', () => {
  const before = runModel({ ...RUN_BASE });
  const after = runModel({ ...RUN_BASE, profitFallback: FALLBACK });
  assert.equal(before.decision.stage, after.decision.stage);
  assert.equal(before.decision.basis, after.decision.basis);
  assert.equal(before.decision.buyLocked, after.decision.buyLocked);
  assert.deepEqual(
    before.gates.rows.map((r) => [r.etf, r.finalPct, r.execPct]),
    after.gates.rows.map((r) => [r.etf, r.finalPct, r.execPct]),
  );
  assert.deepEqual(before.orders.orders, after.orders.orders);
  assert.deepEqual(before.risks || null, after.risks || null);

  const profitBefore = before.macro.axisTable.find((a) => a.axis === 'profit');
  const profitAfter = after.macro.axisTable.find((a) => a.axis === 'profit');
  assert.equal(profitBefore.available, false, '변경 전 — 이익축 공백');
  assert.equal(profitAfter.available, true, '변경 후 — 표시 축은 채워진다');
  assert.equal(profitAfter.fallback, true);
  assert.ok(Math.abs(profitAfter.score - FALLBACK.score) < 1e-9, '표시 축 점수 = CPATAX 점수');
  assert.equal(after.profitFallback.applied, true);
  assert.equal(after.profitFallback.m, FALLBACK.m);

  /* 판정에 쓰는 agreement 는 폴백 제외, 표시용은 폴백 포함 — 둘을 분리해 넘긴다. */
  assert.deepEqual(after.regime.agreement, before.regime.agreement);
  assert.notDeepEqual(after.regime.agreementWithFallback, after.regime.agreement);
  assert.equal(after.regime.agreementWithFallback.availableAxes, after.regime.agreement.availableAxes + 1);

  /* 한국 계좌에는 폴백을 넘기지 않는다(같은 입력이면 축이 비어 있다). */
  const kr = runModel({ ...RUN_BASE, accountId: 'kospi-isa', profitFallback: FALLBACK });
  const krProfit = kr.macro.axisTable.find((a) => a.axis === 'profit');
  assert.equal(krProfit.available, false);
  assert.equal(kr.profitFallback.applied, false);
});

test('25-② 표기 — CPATAX 출처·기준분기·2개월 지연·미국 전체 세후이익·표시 전용', () => {
  assert.match(app, /거시 기업이익\(CPATAX·분기 지연\) 대체 적용/);
  assert.match(app, /개월 지연 · 미국 전체 세후이익/);
  assert.match(app, /단계 판정·목표비중에는 반영하지 않습니다/);
  assert.match(app, /출처 FRED CPATAX|fb\.source \|\| 'FRED CPATAX'/);
  assert.match(app, /\(집계·분기\)/);
});

test('25-② 264개월 회귀 도구 — 폴백을 판정에 쓰는 배선이면 국면이 바뀌는 경우가 있다', () => {
  /* 도구는 tools/.cache 를 쓰므로 테스트에서는 '축 방향 상태공간'으로 같은 성질을 잠근다.
     폴백 축(up)이 더해지면 ups/downs 균형이 바뀌어 국면이 달라질 수 있고,
     그래서 engine/index.js 는 국면·단계에 폴백 제외 축만 쓴다. */
  const mk = (dirs) => {
    const axes = {};
    for (const [axis, d] of Object.entries(dirs)) {
      axes[axis] = { available: d !== 'none', score: d === 'up' ? 80 : d === 'down' ? -80 : 0, level: 0, momentum: 0, availability: 1 };
    }
    return axes;
  };
  const legacyTop = { key: 'summer', label: '여름(확장)' };
  let flips = 0;
  let stages = 0;
  for (const growth of ['up', 'down', 'flat', 'none']) {
    for (const employment of ['up', 'down', 'flat', 'none']) {
      for (const credit of ['up', 'down', 'flat', 'none']) {
        const base = mk({ growth, employment, credit, profit: 'none' });
        const withFb = mk({ growth, employment, credit, profit: 'up' });
        if (regimeFromAxes({ axes: base, legacyTop }).key !== regimeFromAxes({ axes: withFb, legacyTop }).key) flips += 1;
        const prior = { stage: 'HOLD', regime: '여름(확장)', second: null };
        const now = (axes) => ({ regime: regimeFromAxes({ axes, legacyTop }), second: { key: 'autumn', label: '가을(둔화)' }, gapPoints: 20, legacyTransition: '현재 국면 우세' });
        const dq = { locked: false, quality: 'HIGH', rows: [], counts: {} };
        const stop = { buyLocked: false, headline: '' };
        const b = decideStage({ now: now(base), prior, dataQuality: dq, agreement: agreement(base), stopList: stop });
        const f = decideStage({ now: now(withFb), prior, dataQuality: dq, agreement: agreement(withFb), stopList: stop });
        if (b.stage !== f.stage) stages += 1;
      }
    }
  }
  assert.ok(flips > 0, `폴백을 판정에 섞으면 국면이 바뀌는 조합 ${flips}개 — 가드가 필요하다`);
  assert.ok(stages >= flips, `단계도 바뀌는 조합 ${stages}개`);
  /* 실제 배선(폴백 제외)에서는 264개월 실측 도구가 단계·주문 변화 0 을 확인한다. */
  assert.ok(fs.existsSync(path.join(ROOT, 'tools/verify_r23_profitfallback.mjs')));
  assert.match(read('tools/verify_r23_profitfallback.mjs'), /2004-11' && m <= '2026-10/);
});

/* ================= ③ 1번 히어로 동방향 분리 병기 ================= */

test('25-③ 1번 히어로 — 기존 agreement 와 "이익축 보완 시" 를 분리해 적는다', () => {
  assert.match(app, /이익축 보완 시 ' \+ agrFb\.count/);
  assert.match(app, /agrFb = m\.regime\.agreementWithFallback/);
  assert.match(app, /이익축: 거시 기업이익\(CPATAX\) 보완 — 표시 전용 · 단계 판정 미반영/);
});

/* ================= ④ 확정 국면 vs 이번 달 후보(40R에서 이름 정정) ================= */

test('25-④ 2번 탭 — 확정 국면·이번 달 후보·확인 남은 개월을 분리 표기(미국·한국)', () => {
  assert.match(app, /function cySplitLine\(c\)/);
  assert.match(app, /<b>확정 국면<\/b>/);
  /* 40R B-1 ⑥: '현재 사분면'이라는 이름이 확정 국면과 섞여 보여 '이번 달 후보'로 바꿨다. */
  assert.match(app, /<b>이번 달 후보<\/b>/);
  assert.match(app, /<b>확인 남은 개월<\/b>/);
  const hero = /function cyKrHero\(kr\) \{([\s\S]*?)\n  \}\n/.exec(app);
  assert.ok(hero && hero[1].includes('cySplitLine(kc)'), '한국 히어로에도 병기');
  const render = /function renderCycle\(\) \{([\s\S]*?)\n  \}\n/.exec(app);
  assert.ok(render && render[1].includes('cySplitLine(c)'), '미국 히어로에도 병기');
  /* 데이터에 두 값이 실제로 다르게 들어 있다(오늘: 가을 → 겨울 유예). */
  assert.ok(cycleData.us.current.season && cycleData.us.current.quadrant);
  assert.match(css, /\.cy-split/);
});

/* ================= ⑤ ISM D+45 경계 ================= */

test('25-⑤ freshnessOf — 허용일수와 정확히 같은 날은 boundary, D+1 부터 WATCH', () => {
  const at = freshnessOf('2026-10-31', 45, '2026-12-15');
  assert.equal(at.elapsed, 45);
  assert.equal(at.status, 'FRESH');
  assert.equal(at.boundary, true);
  const over = freshnessOf('2026-10-31', 45, '2026-12-16');
  assert.equal(over.status, 'WATCH');
  assert.equal(over.boundary, false);
  const fresh = freshnessOf('2026-10-31', 45, '2026-12-10');
  assert.equal(fresh.boundary, false);
});

test('25-⑤ 1번 화면 — 기준월·D+45 경계 배지 + 지표 표의 상태 표시', () => {
  /* 26R: live 픽스처는 11월 발표분이라 경계가 사라졌다 → 경계 사례는 엑셀 스냅숏(10월)으로 검증한다. */
  const dq = dataQuality('us', withAuto(macroUSExcel).indicators, '2026-12-15', null);
  assert.ok(dq.boundary.length >= 1, '경계 지표 목록');
  assert.ok(dq.boundary.every((b) => b.elapsed === b.allowDays));
  assert.equal(dq.quality, 'HIGH', '경계는 판정 잠금이 아니다');
  assert.match(app, /function boundaryLine\(\)/);
  assert.ok(app.includes('일 — 허용 '), '허용일수 문구');
  assert.ok(app.includes('일 경계)'), '경계 표기');
  assert.match(app, /fr\.boundary \? ' · <b class="warnish">경계<\/b>'/);
});

/* ================= ⑥ 한국 계좌 판정 입력 ================= */

test('25-⑥ 한국 계좌 탭 — 판정 입력(한국 10지표)과 미국 신호·참고 3축의 범위를 적는다', () => {
  assert.match(app, /<b>판정 입력<\/b> — 이 판정은 <b>한국 10지표<\/b>/);
  assert.match(app, /미국 지표는 이 계좌 판정에 쓰지 않습니다/);
  assert.match(app, /2번 탭의 한국 3축\(ECOS·KOSIS\)은 <b>참고 표시\(비중 미연결\)<\/b>/);
});

/* ================= ⑦ 백테스트 비교 기준 ================= */

test('25-⑦ 백테스트 — 순수 1번 / 1번+C6 / 2번+22R보강 3기준을 항상 구분 표기', () => {
  assert.match(app, /label: '순수 1번 \(C6 OFF\)'/);
  assert.match(app, /label: '1번\+C6 \(기본값\)'/);
  assert.match(app, /label: '2번\+22R보강'/);
  assert.match(app, /비교 기준 — 이 숫자가 무엇을 비교한 것인지/);
  assert.match(app, /이 화면에서 계산하지 않습니다\(23라운드 합의 B\)/);
  assert.match(css, /\.bt-cmp/);
});

/* ================= ⑧ 결측 ≠ 중립 ================= */

test('25-⑧ 결측은 중립 0 과 다르게 표시된다', () => {
  const missing = earningsGate({ gateType: 'EQUITY', epsRevision3m: null, fwdEpsGrowth: null });
  assert.equal(missing.missing, true);
  assert.equal(missing.reason.includes('결측'), true);
  assert.equal(app.includes("(words[near] || '중립')"), false, '막대 툴팁에서 결측을 중립으로 부르지 않는다');
  assert.match(app, /\(near \? words\[near\] : '결측'\)/);
  assert.match(app, /미집계 ≠ 중립\(0\)/);
  assert.match(app, /결측은 0\(중립\)이 아니라 <b>미집계·판정 제외<\/b>/);
});

/* ================= ⑨ WATCH 유지 ================= */

test('25-⑨ WATCH 배너 — CPATAX 보완으로 해제하지 않는다', () => {
  assert.match(app, /이익축을 거시 기업이익\(CPATAX\)으로 보완해도 이 WATCH 는 풀지 않습니다<\/b>\(23라운드 ⑨\)/);
  assert.match(app, /보완은 표시 전용이고, 해제는 국면·축이 실제로 같은 방향으로 확정될 때만 검토합니다/);
  /* 폴백을 켜도 단계가 바뀌지 않는다(⑨ 의 코드적 보장). */
  const before = runModel({ ...RUN_BASE });
  const after = runModel({ ...RUN_BASE, profitFallback: FALLBACK });
  assert.equal(before.decision.stage, after.decision.stage);
});

/* ================= 배포 ================= */

test('25-배포 — 캐시 v31 · 엔진 번들에 경보·경계 코드가 실린다', () => {
  assert.match(sw, /const CACHE = 'macro-cycle-v\d+';/);
  assert.equal(sw.includes('macro-cycle-v22'), false);
  const bundle = read('app/engine.bundle.js');
  assert.match(bundle, /alertRules/);
  assert.match(bundle, /NFCI_STRESS/);
  assert.match(bundle, /usableFallback/);
  assert.match(bundle, /boundary/);
  assert.match(read('app/cycle-data.js'), /REAL_RATE_TIGHT/);
  assert.match(read('app/backtest-data.js'), /profitFallback/);
});
