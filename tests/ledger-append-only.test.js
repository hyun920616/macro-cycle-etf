/**
 * O0 봉인 규칙 (2026-12-27)
 *  A. 지금 저장소의 두 원장 — 봉인 전 사본과 같거나, 거기서 뒤에 더하기만 했다(커밋 이력 포함)
 *  B. 규칙 자체 — 고친 원장을 실제로 잡는가
 *  C. 이음매 — 배당·분할로 과거 전체가 다시 계산돼도 총수익이 끊기지 않는가
 *  D. 기록 거부 — 국면 없음 · 짝 원장 미준비 · 앵커 월 전 · 설명되지 않는 배율
 *  E. 증빙 목록 — 기록 결과를 바꿀 수 있는 코드가 모두 묶였는가
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LEDGER_SPECS, ledgerAppendOnlyErrors, verifyExtension, verifyLedgerHistory, verifySealedLedger } from './ledger-append-only.mjs';
import { preO0Ledger } from './frozen-base.mjs';
import { LEDGER_36, LEDGER_39, dropRepo, ledgerShas, ledgers, makeShadowRepo, marketFile, record, writeMarket } from './shadow-repo.mjs';
import { freezeDigest, scaleOf } from '../tools/lib/ledger-input-freeze.mjs';
import { CODE_FILES } from '../tools/lib/p0-code-files.mjs';
import { sealEarliest } from '../tools/lib/month-end.mjs';
import { buildSeasonTable, missingSeasonMonths } from '../tools/lib/season-table.mjs';
import { regimeFromMacro } from '../engine/backtest.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const clone = (v) => JSON.parse(JSON.stringify(v));

/* 배당 가정 — 미국 채권 매월 첫 거래일 0.35%, S&P500 1월 중순 0.35%, KODEX 200 1월 말 1.0% */
const DIVS = [
  ...['2027-01-04', '2027-02-01', '2027-03-01'].flatMap((ex) => ['SGOV', 'IEF', 'TLT'].map((key) => ({ account: 'us-direct', key, ex, yield: 0.0035 }))),
  { account: 'us-direct', key: 'VOO/VTI', ex: '2027-01-15', yield: 0.0035 },
  { account: 'kospi-isa', key: '069500', ex: '2027-01-28', yield: 0.01 },
];
const REAL = ['--p0-evidence=data/roadmap-90-p0-evidence.json'];

/** 봉인 → 1월 기록까지 돌린다. */
function sealTwoMonths({ dividends = [], basis = 'yahoo', mutateJan = null } = {}) {
  const tmp = makeShadowRepo();
  writeMarket(tmp, marketFile({ us: '2026-12-31', kr: '2026-12-30', dividends, basis }));
  const r0 = record(tmp, ['--now=2027-01-01T01:00:00Z', ...REAL]);
  assert.equal(r0.status, 0, r0.out);
  const o0 = ledgers(tmp);
  writeMarket(tmp, marketFile({ us: '2027-01-29', kr: '2027-01-29', dividends, basis, mutate: mutateJan }));
  const r1 = record(tmp, ['--now=2027-02-01T01:00:00Z', ...REAL]);
  assert.equal(r1.status, 0, r1.out);
  const o1 = ledgers(tmp);
  dropRepo(tmp);
  return { o0, o1, log: r0.out };
}
const uv36 = (l) => l.observations.map((o) => o.accounts['us-direct'].band1.unitValueLast);
const uv39 = (l) => l.observations.map((o) => o.c1.unitValueLast);

/* ---------------- A ---------------- */
test('A-1 지금 저장소의 두 원장은 봉인 전 사본이거나 그 연장이다', () => {
  for (const rel of Object.keys(LEDGER_SPECS)) assert.deepEqual(ledgerAppendOnlyErrors(rel), [], rel);
});

test('A-2 원장을 바꾼 커밋마다 바로 앞 판의 연장이다(과거를 새 해시로 덮는 커밋 차단)', () => {
  for (const rel of Object.keys(LEDGER_SPECS)) {
    const h = verifyLedgerHistory(rel);
    assert.deepEqual(h.errors, [], `${rel}: ${h.errors.join('\n')}`);
  }
});

/* ---------------- B ---------------- */
test('B 봉인·다음 달 기록은 통과하고, 고친 원장은 어디를 고쳤든 잡힌다', () => {
  const { o0, o1 } = sealTwoMonths();
  for (const [rel, key] of [[LEDGER_36, 'l36'], [LEDGER_39, 'l39']]) {
    assert.deepEqual(verifySealedLedger(rel, o0[key]), [], `${rel} O0`);
    assert.deepEqual(verifySealedLedger(rel, o1[key]), [], `${rel} O1`);
    assert.deepEqual(verifyExtension(rel, o0[key], o1[key]), [], `${rel} O0→O1 연장`);
    const bad = (name, edit) => {
      const x = clone(o1[key]);
      edit(x);
      const errors = [...verifySealedLedger(rel, x), ...verifyExtension(rel, o0[key], x)];
      assert.ok(errors.length > 0, `${rel}: '${name}' 을 잡지 못했다`);
    };
    bad('과거 관측 수치', (x) => { const o = x.observations[0]; if (o.c1) o.c1.unitValueLast += 0.01; else o.accounts['us-isa'].band5.unitValueLast += 0.01; });
    bad('앵커 날짜', (x) => { x.anchor.date = '2026-12-29'; });
    bad('문턱값', (x) => { x.thresholds.minObservationMonths = 1; x.thresholds.limits = { A1: 99 }; });
    bad('실행 설정', (x) => { x.execution.reproduce = 'x'; });
    bad('원장 행 삭제', (x) => { x.ledger.shift(); });
    bad('원장 행 수정', (x) => { x.ledger[0].date = '2026-12-01'; });
    bad('변경 이력 삭제', (x) => { x.changeLog = x.changeLog.slice(1); });
    bad('관측 월 건너뛰기', (x) => { x.observations[1].month = '2027-02'; x.observations[1].observation = 2; });
    bad('동결 가격(해시까지 다시 맞춤)', (x) => {
      const acc = Object.values(x.inputFreeze.accounts)[0];
      acc.prices[acc.keys[0]][10] += 1;
      x.inputFreeze.digest = freezeDigest(x.inputFreeze);
    });
    bad('동결 전략 정의(해시까지 다시 맞춤)', (x) => {
      Object.values(x.inputFreeze.accounts)[0].definition.taxRate = 0.5;
      x.inputFreeze.digest = freezeDigest(x.inputFreeze);
    });
  }
});

/* ---------------- C ---------------- */
test('C-1 배당락으로 과거 수정종가가 모두 줄어도 원장 수익률은 과거 불변 총수익 지수와 같다', () => {
  const yahoo = sealTwoMonths({ dividends: DIVS, basis: 'yahoo' }).o1;
  const truth = sealTwoMonths({ dividends: DIVS, basis: 'truth' }).o1;
  const none = sealTwoMonths().o1;
  for (const [name, f, k] of [['36R', uv36, 'l36'], ['39R C1', uv39, 'l39']]) {
    const y = f(yahoo[k]); const t = f(truth[k]); const n = f(none[k]);
    assert.ok(Math.abs(y[1] / t[1] - 1) < 2e-5, `${name}: 원장 ${y[1]} ≠ 총수익 ${t[1]}`);
    assert.ok(t[1] / n[1] - 1 > 5e-4, `${name}: 시험에 쓴 배당이 결과를 실제로 바꿔야 의미가 있다`);
  }
  const sp = yahoo.l36.inputFreeze.splices;
  assert.ok(sp.some((s) => s.key === 'SGOV' && s.kind === 'dividend' && Math.abs(s.factor - 0.9965) < 1e-4), '이음 배율을 원장에 남긴다');
  assert.ok((yahoo.l36.freezeConflicts ?? []).length < 20, `배당 한 번에 충돌 기록이 넘치지 않는다: ${(yahoo.l36.freezeConflicts ?? []).length}`);
});

test('C-2 배율 판정 — 배당·분할·정정·설명 불가를 가린다', () => {
  const dates = Array.from({ length: 40 }, (_, i) => `d${String(i).padStart(2, '0')}`);
  const frozen = dates.map((_, i) => Math.round((100 + Math.sin(i / 3) * 4) * 100) / 100);
  const run = (g) => scaleOf({ frozenDates: dates, frozenPrices: frozen, liveDates: dates, livePrices: frozen.map((v, i) => Math.round(g(v, i) * 100) / 100) });
  assert.equal(run((v) => v).kind, 'none');
  const dv = run((v) => v * 0.9965);
  assert.equal(dv.kind, 'dividend');
  assert.ok(Math.abs(dv.factor - 0.9965) < 2e-5);
  assert.equal(run((v) => v / 2).kind, 'split');
  assert.equal(run((v) => (v / 2) * 0.997).kind, 'split', '분할과 배당이 겹친 달');
  assert.equal(run((v) => v * 0.7).kind, 'unexplained');
  assert.equal(run((v) => v * 1.25).kind, 'unexplained');
  const rev = run((v, i) => (i % 2 ? v * 1.25 : v * 0.8));
  assert.deepEqual([rev.kind, rev.factor], ['revision', 1], '날마다 다른 정정은 배율로 보지 않는다');
  assert.equal(run((v, i) => (i === 39 ? v * 1.02 : v)).kind, 'none', '하루 정정이 전체 배율을 바꾸지 않는다');
});

test('C-3 봉인 뒤 납입한도·목표비중 정의가 바뀌어도 진행 중인 실험은 그대로다', () => {
  const base = sealTwoMonths().o1;
  const changed = sealTwoMonths({
    mutateJan: (bt) => {
      bt.accounts['us-isa'].annualCap = 40000000;
      bt.accounts['us-isa'].targetsBySeason.summer = { ...bt.accounts['us-isa'].targetsBySeason.winter };
      bt.accounts['kospi-isa'].annualCap = 1;
    },
  }).o1;
  assert.deepEqual(changed.l36.observations[1], base.l36.observations[1]);
  assert.deepEqual(changed.l39.observations[1], base.l39.observations[1]);
  assert.ok(changed.l36.freezeConflicts.some((c) => c.kind === 'definition_changed' && c.field === 'annualCap'), '바뀐 사실은 기록한다');
});

/* ---------------- D ---------------- */
test('C-4 이 규칙이 들어오기 전에 봉인한 원장(정의 없는 동결본)도 다음 달부터 정의가 얼려진다', () => {
  const tmp = makeShadowRepo();
  writeMarket(tmp, marketFile({ us: '2026-12-31', kr: '2026-12-30' }));
  assert.equal(record(tmp, ['--now=2027-01-01T01:00:00Z', ...REAL]).status, 0);
  /* 옛 코드가 남긴 모양으로 되돌린다 — 정의를 빼고 본문 해시를 다시 적는다 */
  for (const rel of [LEDGER_36, LEDGER_39]) {
    const file = path.join(tmp, rel);
    const log = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const a of Object.values(log.inputFreeze.accounts)) delete a.definition;
    log.inputFreeze.digest = freezeDigest(log.inputFreeze);
    fs.writeFileSync(file, JSON.stringify(log, null, 1));
  }
  const step = (us, kr, now, mutate = null) => {
    writeMarket(tmp, marketFile({ us, kr, mutate }));
    const r = record(tmp, [`--now=${now}`, ...REAL]);
    assert.equal(r.status, 0, r.out);
    return ledgers(tmp);
  };
  const o1 = step('2027-01-29', '2027-01-29', '2027-02-01T01:00:00Z');
  for (const key of ['l36', 'l39']) {
    for (const [id, a] of Object.entries(o1[key].inputFreeze.accounts)) {
      assert.ok(a.definition && Object.keys(a.definition).length > 0, `${key} ${id} 정의`);
      assert.equal(a.definitionSince, '2027-01-29', `${key} ${id} 언제 얼렸는지`);
    }
  }
  /* 그 뒤에 납입한도를 바꿔도 다음 달 기록은 얼린 정의로 계산한다 */
  const cap = (bt) => { for (const a of Object.values(bt.accounts)) if (a.annualCap) a.annualCap = 1; };
  const o2 = step('2027-02-26', '2027-02-26', '2027-03-02T00:00:00Z', cap);
  assert.deepEqual(o2.l39.inputFreeze.accounts['kospi-isa'].definition, o1.l39.inputFreeze.accounts['kospi-isa'].definition);
  assert.equal(o2.l39.inputFreeze.accounts['kospi-isa'].definitionSince, '2027-01-29');
  assert.ok(o2.l39.freezeConflicts.some((c) => c.kind === 'definition_changed' && c.field === 'annualCap'), '바뀐 정의를 기록한다');
  dropRepo(tmp);
});

test('D-1 대상 월 국면이 없으면 summer 로 대신하지 않고 기록을 미룬다(exit 3 · 원장 불변)', () => {
  const tmp = makeShadowRepo();
  try {
    writeMarket(tmp, marketFile({ us: '2026-12-31', kr: '2026-12-30', seasonsThrough: '2026-11' }));
    const before = ledgerShas(tmp);
    const r = record(tmp, ['--now=2027-01-01T01:00:00Z', ...REAL]);
    assert.equal(r.status, 3, r.out);
    assert.match(r.out, /국면 표\(macro\.seasons\)에 2026-12 이 없다/);
    assert.deepEqual(ledgerShas(tmp), before);
  } finally { dropRepo(tmp); }
});

test('D-2 한쪽 원장만 준비되면 둘 다 봉인하지 않는다 · 명시적으로 허용할 때만 부분 봉인', () => {
  const tmp = makeShadowRepo();
  try {
    /* 한국 12/30 은 들어왔고 미국 12/31 은 아직 */
    writeMarket(tmp, marketFile({ us: '2026-12-30', kr: '2026-12-30' }));
    const before = ledgerShas(tmp);
    const r = record(tmp, ['--now=2027-01-01T01:00:00Z', ...REAL]);
    assert.equal(r.status, 3, r.out);
    assert.match(r.out, /짝 원장 대기/);
    assert.deepEqual(ledgerShas(tmp), before, '두 원장 모두 그대로');
    const p = record(tmp, ['--now=2027-01-01T01:00:00Z', '--allow-partial-o0', ...REAL]);
    assert.equal(p.status, 3, p.out);
    const after = ledgers(tmp);
    assert.equal(after.l39.anchor?.date, '2026-12-30', '허용하면 준비된 원장만 기록');
    assert.equal(after.l36.anchor, null);
  } finally { dropRepo(tmp); }
});

test('D-3 한 원장이 검증에서 막히면 예행 단계에서 멈추고 둘 다 쓰지 않는다', () => {
  const tmp = makeShadowRepo();
  try {
    /* 국내 자료 하루 결측 → 39R 관측 보류. 36R 만 봉인되면 안 된다. */
    writeMarket(tmp, marketFile({ us: '2026-12-31', kr: '2026-12-30', mutate: (bt) => { const a = bt.accounts['kospi-isa']; a.prices['069500'][a.dates.length - 3] = null; } }));
    const before = ledgerShas(tmp);
    const r = record(tmp, ['--now=2027-01-01T01:00:00Z', ...REAL]);
    assert.equal(r.status, 2, r.out);
    assert.match(r.out, /예행 실패/);
    assert.deepEqual(ledgerShas(tmp), before);
  } finally { dropRepo(tmp); }
});

test('D-4 12월 31일 18시(KST)에 실행하면 성공처럼 끝나지 않고 가능한 시각을 알려 준다', () => {
  const tmp = makeShadowRepo();
  try {
    writeMarket(tmp, marketFile({ us: '2026-12-30', kr: '2026-12-30' }));
    const before = ledgerShas(tmp);
    const r = record(tmp, ['--now=2026-12-31T09:00:00Z', '--approve-o0', ...REAL]);
    assert.equal(r.status, 3, r.out);
    assert.match(r.out, /아직 봉인할 수 없다/);
    assert.match(r.out, /2027-01-01 07:00 KST/);
    assert.deepEqual(ledgerShas(tmp), before);
  } finally { dropRepo(tmp); }
  const cal = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'market-calendars.json'), 'utf8'));
  assert.deepEqual([sealEarliest({ calendar: cal }).usDate, sealEarliest({ calendar: cal }).krDate], ['2026-12-31', '2026-12-30']);
});

test('D-5 설명되지 않는 배율이면 다음 달 기록을 막고 원장은 그대로 둔다', () => {
  const tmp = makeShadowRepo();
  try {
    writeMarket(tmp, marketFile({ us: '2026-12-31', kr: '2026-12-30' }));
    assert.equal(record(tmp, ['--now=2027-01-01T01:00:00Z', ...REAL]).status, 0);
    const before = ledgerShas(tmp);
    writeMarket(tmp, marketFile({ us: '2027-01-29', kr: '2027-01-29', mutate: (bt) => {
      const a = bt.accounts['us-direct'];
      a.prices.GLD = a.prices.GLD.map((v, i) => (a.dates[i] <= '2026-12-31' ? Math.round(v * 70) / 100 : v));
    } }));
    const r = record(tmp, ['--now=2027-02-01T01:00:00Z', '--only=36r', ...REAL]);
    assert.equal(r.status, 2, r.out);
    assert.match(r.out, /이음매 배율 차단/);
    assert.deepEqual(ledgerShas(tmp), before);
  } finally { dropRepo(tmp); }
});

test('D-6 국면 표는 마지막 발표월의 다음 달까지만 만든다', () => {
  const months = Array.from({ length: 26 }, (_, i) => new Date(Date.UTC(2024, 9 + i, 1)).toISOString().slice(0, 7)); // 2024-10 ~ 2026-11
  const indpro = new Map(months.map((m, i) => [m, 100 + i * 0.2]));
  const unrate = new Map(months.map((m) => [m, 4.1]));
  const { seasons, trace } = buildSeasonTable({ indpro, unrate, oasAt: () => ({ v: 3.2, src: 'fred' }), rule: regimeFromMacro });
  assert.equal(Object.keys(seasons).at(-1), '2026-12', '11월 값이 있으면 12월 국면은 이미 정해진 것이다');
  assert.equal(trace.at(-1).month, '2026-12');
  assert.equal('2027-01' in seasons, false, '두 달 앞은 만들지 않는다');
  assert.deepEqual(missingSeasonMonths(seasons, '2026-11', '2027-01'), ['2027-01']);
});

/* ---------------- E ---------------- */
test('E 기록기에서 import 로 닿는 파일은 모두 P0 증빙 목록에 있다', () => {
  const seen = new Set();
  const walk = (rel) => {
    if (seen.has(rel)) return;
    seen.add(rel);
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    for (const m of text.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"](\.[^'"]+)['"]/g)) {
      const next = path.posix.join(path.posix.dirname(rel), m[1]);
      if (fs.existsSync(path.join(ROOT, next))) walk(next);
    }
  };
  walk('tools/record_shadow_month.mjs');
  assert.ok(seen.has('engine/portfolio.js'), '탐색이 엔진까지 닿는다');
  assert.deepEqual([...seen].filter((f) => !CODE_FILES.includes(f)), [], '증빙에 빠진 코드');
  assert.deepEqual(CODE_FILES.filter((f) => !fs.existsSync(path.join(ROOT, f))), [], '목록에만 있고 없는 파일');
  assert.equal(preO0Ledger(LEDGER_36).anchor, null);
});
