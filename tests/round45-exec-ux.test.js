/**
 * 45R K-④ 실행 UX (2027년 1분기 최소 사양을 라이브에 미리 반영) — 캐시 v37
 *  ① 오늘의 판단 탭 최상단 '30초 판단' 카드 — 이번 달 실행 비중 1줄 + 지난달 대비 배지 + 근거 3줄 + 정적 벤치마크 대비 1줄
 *  ② 그 바로 아래 '1분 매수 주문표' — 신규 현금(저장)으로 매수 전용(매도 컬럼 없음) 주문표
 *  ③ 간이 전략 시뮬레이션 탭 최상단 '내 전략 vs 정적 벤치마크' — 3계좌 IRR·TWR·MDD vs 4계절 단순평균 고정(A)
 *
 * 불변 경계: 실전 1번 탭 엔진(legacy-excel)·engine/portfolio.js·계좌 4계절 배분(accounts.json)은 그대로다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { runBacktest } from '../engine/backtest.js';
import { staticMix } from '../engine/portfolio.js';
import { seasonsForLiveTest } from './backtest-seasons.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const readJSON = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, p))).digest('hex');

const app = read('app/app.js');
const html = read('app/index.html');
const css = read('app/styles.css');
const sw = read('app/sw.js');
const backtest = readJSON('data/backtest.json');
const accounts = readJSON('fixtures/accounts.json');

const fnBody = (name) => {
  const m = new RegExp(`function ${name}\\([^)]*\\) \\{([\\s\\S]*?)\\n  \\}\\n`).exec(app);
  return m ? m[1] : '';
};

/* ---------------- 0. 배포 캐시 v37 ---------------- */

test('45K④-0 배포 캐시 v37 · 이번 변경 설명', () => {
  assert.ok(sw.includes("const CACHE = 'macro-cycle-v47';"));
  assert.ok(sw.includes('45R K-④'));
  assert.ok(sw.includes('30초 판단') && sw.includes('1분 매수 주문표') && sw.includes('내 전략 vs 정적 벤치마크'));
});

/* ---------------- ① 30초 판단 카드 ---------------- */

test('45K④-1 화면 배치: 30초 판단 → 1분 매수 주문표 → 기존 히어로 → 상세 섹션', () => {
  const q = html.indexOf('id="quick30"');
  const bs = html.indexOf('id="buy-sheet"');
  const hero = html.indexOf('id="hero"');
  assert.ok(q > -1 && bs > q && hero > bs, `순서 quick30=${q} buy-sheet=${bs} hero=${hero}`);
  const rt = fnBody('renderToday');
  assert.ok(rt.includes("getElementById('quick30')") && rt.includes('quick30Html()'));
  assert.ok(rt.includes("getElementById('buy-sheet')") && rt.includes('buySheetHtml()'));
  assert.ok(rt.indexOf('quick30Html()') < rt.indexOf('buySheetHtml()'), '30초 판단을 먼저 채운다');
  /* 다른 탭에서는 두 블록을 숨긴다 */
  assert.ok(fnBody('renderCycle').includes('hideExecUx()'));
  assert.ok(fnBody('renderBacktest').includes('hideExecUx()'));
  assert.ok(fnBody('hideExecUx').includes("getElementById('quick30')") && fnBody('hideExecUx').includes("getElementById('buy-sheet')"));
});

test('45K④-1 30초 판단: 실행 비중 1줄 · 배지(지난달과 동일/비중 변경) · 근거 3줄 · 정적 벤치마크 1줄', () => {
  const q = fnBody('quick30Html');
  assert.ok(q.includes('30초 판단') && q.includes('q30-title'));
  assert.ok(q.includes('지난달과 동일') && q.includes('비중 변경'));
  assert.ok(q.includes('이번 달 실행 비중'));
  for (const k of ['데이터', '한·미 경기', '변동 사유']) assert.ok(q.includes(`q30-k">${k}<`), `근거 줄 ${k}`);
  assert.ok(q.includes('가격 기준일 미국') && q.includes('한국'), '미국/한국 기준일');
  assert.ok(q.includes('판정 기준월') && q.includes('지표 신선도'));
  assert.ok(q.includes('정적 벤치마크 대비') && q.includes('TWR') && q.includes('MDD') && q.includes('IRR'));
  assert.ok(q.includes('4계절 단순평균 고정(벤치마크 A)'));
  assert.ok(q.includes('canonicalBench(account.id)'), '정적 벤치마크는 backtest.json 실데이터 재계산 결과를 쓴다');
});

test('45K④-1 변동 사유: 변경/동일 모두 문장을 내고, 저장 스냅숏이 없으면 엑셀 스냅숏을 지난 기록으로 쓴다', () => {
  const w = fnBody('weightChangeInfo');
  const s = fnBody('saveMonthSnapshot');
  assert.ok(s.includes('state.monthSnapshots[account.id]'));
  assert.ok(w.includes('v3Control') && w.includes('targets'), '첫 사용 시 golden(엑셀 스냅숏) 기준');
  assert.ok(w.includes('saveMonthSnapshot(account)'));
  assert.ok(w.includes('m.decision.regimeChanged') && w.includes('priorStage'));
  const c = fnBody('changeReasonHtml');
  assert.ok(c.includes('같아 바꿀 것이 없습니다'), '변경 없는 달의 명확한 답');
  assert.ok(c.includes('비중 변경'));
  assert.ok(c.includes('WATCH(매매 보류)'), 'WATCH 고정 달 설명');
});

/* ---------------- ② 1분 매수 주문표 ---------------- */

test('45K④-2 1분 매수 주문표: 매수 전용 3열 표(매도 컬럼 없음) · 신규 현금 입력 저장', () => {
  const bs = fnBody('buySheetHtml');
  const r = fnBody('contributionResultHtml');
  assert.ok(bs.includes('1분 매수 주문표'));
  assert.ok(bs.includes('이번 달 신규 현금(월급 등)'));
  assert.ok(bs.includes('id="contrib-amount"') && bs.includes('id="contrib-result"'), '기존 금액 입력·결과 id 유지');
  assert.ok(bs.includes('저장된 값') && bs.includes('기본값'));
  /* 표 헤더는 종목·수량·금액 3열뿐 — 매도 컬럼이 없다 */
  assert.ok(r.includes('<thead><tr><th>종목</th><th>수량</th><th>금액</th></tr></thead>'));
  const ths = (r.match(/<th>/g) || []).length;
  assert.equal(ths, 3, '표 헤더는 3열(매도 컬럼 없음)');
  assert.ok(!/>매도</.test(r) && !/매도 수량|매도 금액/.test(r));
  assert.ok(r.includes('매도 주문 없음'), '매수 전용임을 명시');
  /* 기존 실전 계산식·적립금 배분 함수를 그대로 쓴다(새 계산식 없음) */
  assert.ok(r.includes('MCE.portfolio.planContribution({ rows: contribRows(), amount: c.amount, lotSize: lot })'));
  assert.ok(r.includes('var lot = account.currency === ' + "'USD'" + ' ? 0 : 1;'));
});

test('45K④-2 신규 현금 입력은 state.contrib(이 기기 저장)에 남고, 기본값은 $1,000/100만원', () => {
  assert.ok(app.includes("state.contrib[tab] = val;"));
  assert.ok(app.includes("saveState();"));
  const ca = fnBody('contribAmount');
  assert.ok(ca.includes("account.currency === 'USD' ? 1000 : 100"));
  assert.ok(fnBody('onContribInput').includes('contributionResultHtml()'));
});

/* ---------------- ③ 내 전략 vs 정적 벤치마크 ---------------- */

test('45K④-3 최상단 비교 카드: 필수 고지 아래·컨트롤 위에 3계좌 비교 카드를 둔다', () => {
  const rb = fnBody('renderBacktest');
  const notice = rb.indexOf('bt-notice');
  const vs = rb.indexOf('btCompareCard()');
  const controls = rb.indexOf('card bt-controls');
  assert.ok(notice > -1 && vs > notice && controls > vs, `순서 notice=${notice} vs=${vs} controls=${controls}`);
  const card = fnBody('btCompareCard');
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) assert.ok(card.includes(id), id);
  assert.ok(card.includes('내 전략 vs 정적 벤치마크'));
  assert.ok(card.includes('4계절 단순평균 고정(정적 벤치마크 A)'));
  assert.ok(card.includes('data/backtest.json'));
  const block = fnBody('btCompareBlock');
  assert.ok(block.includes('내 전략 (세금·환율 반영)') && block.includes('4계절 고정 평균 (벤치마크 A)'));
  assert.ok(block.includes('IRR') && block.includes('MDD') && block.includes('vs') && block.includes('vs-track'));
  assert.ok(block.includes('정적 벤치마크 A 고정 비중 보기'));
  /* 더미 숫자 금지 — canonicalBench 가 backtest.json 으로 runBtCore 를 돌린 결과만 쓴다 */
  const cb = fnBody('canonicalBench');
  assert.ok(cb.includes('runBtCore(id, canonicalBtCfg(a)'));
  assert.ok(cb.includes('res.headline') && cb.includes('h.bench'));
  const cfg = fnBody('canonicalBtCfg');
  assert.ok(cfg.includes("a.currency === 'USD' ? 1000 : 100"));
  assert.ok(cfg.includes('c6: true') && cfg.includes("mode: 'dca'"));
});

test('45K④-3 정적 벤치마크 A = 4계절 단순평균 고정(계좌별 100%) · backtest.json 이 그 비중으로 계산된다', () => {
  const allocBySeason = (a) => {
    const out = { winter: {}, spring: {}, summer: {}, autumn: {} };
    for (const e of a.etfs) for (const s of ['winter', 'spring', 'summer', 'autumn']) out[s][e.key] = e.alloc[s];
    return out;
  };
  for (const a of accounts.accounts) {
    const mix = staticMix(allocBySeason(a));
    const sum = Object.values(mix).reduce((s, v) => s + v, 0);
    assert.ok(Math.abs(sum - 100) < 1e-9, `${a.id} 단순평균 합계 100`);
    const bt = backtest.accounts[a.id];
    assert.ok(bt && bt.targetsBySeason, `${a.id} backtest targetsBySeason`);
    for (const [k, v] of Object.entries(mix)) {
      const avg = (['winter', 'spring', 'summer', 'autumn'].reduce((s, season) => s + bt.targetsBySeason[season][k], 0)) / 4;
      assert.ok(Math.abs(avg - v) < 1e-6, `${a.id} ${k} 4계절 평균`);
    }
  }
});

test('45K④-3 실제 backtest.json 재계산: 3계좌 모두 전략·정적 벤치마크의 IRR·TWR·MDD 가 나오고 벤치마크 비중이 단순평균과 같다', () => {
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const a = backtest.accounts[id];
    const unit = a.currency === 'USD' ? 1 : 10000;
    const amount = (a.currency === 'USD' ? 1000 : 100) * unit;
    const start = `${Number(a.start.slice(0, 4))}-01-01`;
    const res = runBacktest({
      series: { dates: a.dates, prices: a.prices, seasons: seasonsForLiveTest(backtest.macro.seasons, a.dates) },
      account: {
        keys: a.keys, roles: a.roles, limits: a.limits, targetsBySeason: a.targetsBySeason,
        costBps: a.costBps, taxRate: a.taxRate, lotSize: a.lotSize, annualCap: a.annualCap, currency: a.currency,
      },
      indexKey: a.indexKey,
      config: { mode: 'dca', amount, start, end: a.end, bandPp: 1, pause: { enabled: false, triggerDrawdownPct: 15, durationMonths: 12 }, withStarts: false },
    });
    const h = res.headline;
    const b = h.bench;
    for (const [name, v] of [['전략 IRR', h.irr], ['전략 TWR', h.twrAnnual], ['벤치 IRR', b.irr], ['벤치 TWR', b.twrAnnual], ['전략 MDD', h.mdd && h.mdd.pct], ['벤치 MDD', b.mdd && b.mdd.pct]]) {
      assert.ok(v != null && Number.isFinite(v), `${id} ${name}`);
    }
    assert.ok(h.mdd.pct < 0 && b.mdd.pct < 0, `${id} MDD 는 음수`);
    /* 벤치마크 혼합 = 4계절 단순평균(staticMix) */
    const alloc = { winter: {}, spring: {}, summer: {}, autumn: {} };
    for (const e of (accounts.accounts.find((x) => x.id === id).etfs || [])) for (const s of ['winter', 'spring', 'summer', 'autumn']) alloc[s][e.key] = e.alloc[s];
    const mix = staticMix(alloc);
    for (const [k, v] of Object.entries(mix)) {
      assert.ok(Math.abs((res.meta.benchmarkMix[k] || 0) - v) < 0.01, `${id} ${k} 벤치마크 비중`);
    }
  }
});

/* ---------------- 불변 경계 ---------------- */

test('45K④ 경계: 실전 1번 탭 엔진·계좌 배분 파일은 그대로 (45R 기록 해시)', () => {
  assert.equal(sha('engine/portfolio.js'), '754ac52d8f6497c0e451ab6c75bf3ceceda37af78dceae572136e2d1c99c8d5e');
  assert.equal(sha('fixtures/accounts.json'), 'a7c934801750679b655c73413d233d50bf28598d8224582fc6f59b5f37a73e33');
  /* 실전 기본 엔진은 legacy-excel 그대로 */
  assert.ok(app.includes("var engine = state.allocationEngine === 'unified-v26' ? 'unified-v26' : 'legacy-excel';"));
  /* 기존 필수 고지·3탭 구조는 유지 */
  for (const s of ['오늘의 판단', '한·미 경기 사이클', '간이 전략 시뮬레이션(가정 결과)']) assert.ok(html.includes(s), s);
  assert.ok(app.includes('모의실험입니다 — 실제 운용 실적이 아닙니다'));
  assert.ok(app.includes('3지표 간이 규칙') && app.includes('사후 수정된 과거 지표') && app.includes('한국 계좌도 미국 신호'));
  assert.ok(app.includes('지수 초과율'));
  assert.ok(app.includes('진행형 낙폭'));
  /* 3가상 계좌 병렬 원장·하락장 체험은 이번 범위 밖 — 넣지 않는다 */
  assert.ok(!app.includes('3가상 계좌'));
});

test('45K④ 스타일: 카드 톤(#ffffff·--forest·--warn 테라코타) 위에 새 블록 클래스가 있다', () => {
  for (const s of ['.quick30 {', '.q30-badge.same {', '.q30-badge.changed {', '.bs-tbl {', '.vs-track {', '.bt-vs {']) assert.ok(css.includes(s), s);
  assert.match(css, /\.quick30 \{[\s\S]{0,200}background: var\(--surface\)/);
  assert.match(css, /\.vs-list \{ display: grid; grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(css, /@media \(min-width: 980px\)/);
});
