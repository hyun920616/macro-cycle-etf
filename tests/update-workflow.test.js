/**
 * 자동 수집 — 시장별 기준일 · 실행 결과 기록 · 워크플로 정합성 (2026-12-27)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildQuotes, QUOTE_SYMBOLS } from '../tools/build_quotes.mjs';
import { TRACKED_LIVE_FILES, recordLiveUpdate, validateLiveLog } from '../tools/lib/live-update-guard.mjs';
import { KEEP_RUNS, STEP_LABEL, appendRun, changedSources, firstFailedStep, sourceNotes } from '../tools/record_update_run.mjs';
import { renderSummary } from '../tools/update_summary.mjs';
import { loadFreshGate, read, readJSON } from './v45-helpers.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DOC = read('docs/update-data.workflow.yml');

/* ---------------- 주문 기준가 ---------------- */
const TZ = { US: 'America/New_York', KR: 'Asia/Seoul' };
const noonUtc = (iso, market) => Date.parse(`${iso}T${market === 'KR' ? '03' : '17'}:00:00Z`) / 1000;
/** 심볼별 날짜를 정해 야후 응답을 흉내 낸다. */
const yahoo = (dateOf, priceOf = () => 100) => (url) => {
  const sym = decodeURIComponent(/chart\/([^?]+)/.exec(url)[1]);
  const market = sym.endsWith('.KS') ? 'KR' : 'US';
  const last = dateOf(sym);
  if (last == null) return JSON.stringify({ chart: { result: null, error: { code: 'Not Found' } } });
  const days = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'].filter((d) => d <= last);
  return JSON.stringify({ chart: { result: [{ meta: { exchangeTimezoneName: TZ[market], currency: market === 'KR' ? 'KRW' : 'USD' }, timestamp: days.map((d) => noonUtc(d, market)), indicators: { quote: [{ close: days.map(() => priceOf(sym)) }] } }] } });
};
const at = (iso) => new Date(iso);
const run = (dateOf, o = {}) => buildQuotes({ now: at('2026-12-31T22:30:00Z'), fetcher: yahoo(dateOf, o.priceOf), prev: o.prev ?? null, pauseMs: 0 });

test('기준가 — 미국과 한국의 기준일이 달라도 저장하고 계좌별 날짜를 적는다(12/31 한국 휴장)', async () => {
  const payload = await run((s) => (s.endsWith('.KS') ? '2026-12-30' : '2026-12-31'));
  assert.equal(payload.failedAccounts, undefined);
  assert.deepEqual(payload.asOfByAccount, { 'us-direct': '2026-12-31', 'us-isa': '2026-12-30', 'kospi-isa': '2026-12-30' });
  assert.equal(payload.accounts['us-direct'].date, '2026-12-31');
  assert.equal(payload.accounts['us-isa'].date, '2026-12-30', '미국 ISA 의 종목은 한국 상장 ETF 다');
  assert.equal(payload.accounts['us-isa'].market, 'XKRX');
});

test('기준가 — 한 계좌가 실패하면 그 계좌만 이전 값을 지키고, 뒤로 간 날짜·섞인 날짜는 받지 않는다', async () => {
  const prev = await run(() => '2026-12-30', { priceOf: () => 50 });
  const one = await run((s) => (s === 'GLD' ? null : '2026-12-31'), { prev });
  assert.equal(one.failedAccounts.length, 1);
  assert.equal(one.failedAccounts[0].account, 'us-direct');
  assert.equal(one.accounts['us-direct'].date, '2026-12-30');
  assert.equal(one.accounts['us-direct'].prices.XLK, 50, '실패한 계좌는 값도 섞지 않는다');
  assert.equal(one.accounts['kospi-isa'].date, '2026-12-31');
  const back = await run((s) => (s.endsWith('.KS') ? '2026-12-29' : '2026-12-31'), { prev });
  assert.deepEqual(back.failedAccounts.map((f) => f.account).sort(), ['kospi-isa', 'us-isa']);
  assert.match(back.failedAccounts[0].reason, /뒤로 갔다/);
  const mixed = await run((s) => (s === '091160.KS' ? '2026-12-29' : '2026-12-30'));
  assert.match(mixed.failedAccounts[0].reason, /종목별 마지막 확정일이 다르다/);
  await assert.rejects(run(() => null), /수집 실패/);
  assert.equal(Object.keys(QUOTE_SYMBOLS).length, 3);
});

test('신선도 게이트 — 기준가는 그 종목이 거래되는 시장의 달력으로 본다', () => {
  const G = loadFreshGate(read('app/app.js'));
  const cal = readJSON('data/market-calendars.json');
  const ctx = (exchange) => ({
    nowMs: Date.UTC(2027, 0, 1, 1, 0), calendar: cal, accountId: 'us-isa', market: 'us', priceEnd: '2026-12-31',
    closes: { XNYS: '2026-12-31', XKRX: '2026-12-30' }, builtAt: '2026-12-31T22:35:00Z', todayISO: '2027-01-01',
    priceSource: { type: 'quotes', asOf: '2026-12-30', market: 'us', exchange },
  });
  const ps = (g) => g.items.find((i) => i.key === 'priceSource');
  /* 한국은 12/31 이 휴장이라 12/30 종가가 최신이다. 예전에는 미국 달력으로 재서 '1거래일 지연'으로 수량을 숨겼다. */
  assert.equal(ps(G.evaluateFreshGate(ctx('XKRX'))).level, 'ok');
  assert.notEqual(ps(G.evaluateFreshGate(ctx('XNYS'))).level, 'ok');
});

/* ---------------- 실행 결과 ---------------- */
test('실행 결과 — 실패한 단계 이름 · 새 자료 없음 · 같은 실행은 한 줄 · 보관 개수', () => {
  assert.equal(firstFailedStep({ backtest: { outcome: 'success' }, tests: { outcome: 'failure' }, commit: { outcome: 'skipped' } }), '시험');
  assert.equal(firstFailedStep({}), '준비 단계 또는 시간 초과');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'runs-'));
  try {
    fs.mkdirSync(path.join(tmp, 'data'));
    const git = (...a) => execFileSync('git', a, { cwd: tmp, stdio: 'pipe' });
    git('init', '-q');
    git('config', 'user.email', 't@t');
    git('config', 'user.name', 't');
    const put = (o) => fs.writeFileSync(path.join(tmp, 'data/backtest.json'), JSON.stringify(o));
    put({ meta: { builtAt: '1', freshness: { builtAtLocal: 'a' } }, v: 1 });
    git('add', '.');
    git('commit', '-qm', 'x');
    put({ meta: { builtAt: '2', freshness: { builtAtLocal: 'b' } }, v: 1 });
    assert.deepEqual(changedSources(tmp), [], '생성 시각만 다르면 새 자료가 아니다');
    put({ meta: { builtAt: '2', freshness: { builtAtLocal: 'b' } }, v: 2 });
    assert.deepEqual(changedSources(tmp), ['data/backtest.json']);
    appendRun(tmp, { at: '2027-01-01T00:00:00Z', runId: '9', attempt: '1', outcome: 'success' });
    const twice = appendRun(tmp, { at: '2027-01-01T00:05:00Z', runId: '9', attempt: '1', outcome: 'failure', failedStep: '커밋·푸시' });
    assert.deepEqual(twice.runs.map((r) => r.outcome), ['failure'], '결과를 적은 뒤 실패하면 실패로 바뀐다');
    let last;
    for (let i = 0; i < KEEP_RUNS + 5; i += 1) last = appendRun(tmp, { at: `t${i}`, runId: `r${i}`, attempt: '1', outcome: 'no_change' });
    assert.equal(last.runs.length, KEEP_RUNS);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  assert.ok(Array.isArray(sourceNotes(ROOT)));
});

test('갱신 이력 — 화면이 쓰는 자료를 모두 추적하고, 이 로그를 읽어 만드는 파일은 넣지 않는다(순환)', () => {
  for (const f of ['data/quotes.json', 'app/quotes-data.js', 'app/ref-data.js', 'fixtures/macro-kr.json']) assert.ok(TRACKED_LIVE_FILES.includes(f), f);
  for (const f of ['app/sla-data.js', 'data/update-runs.json', 'data/roadmap-90-p0-evidence.json', 'data/live-update-log.json']) assert.ok(!TRACKED_LIVE_FILES.includes(f), f);
});

test('갱신 이력 — 시세는 그대로이고 다른 자료만 바뀐 실행은 멈추지 않고, 사슬에도 잇지 않는다', () => {
  const env = { GITHUB_WORKFLOW: 'update-data', GITHUB_EVENT_NAME: 'schedule', GITHUB_SHA: 'a'.repeat(40) };
  const snapshot = fs.readFileSync(path.join(ROOT, 'data/backtest.json'));
  const before = Object.fromEntries(TRACKED_LIVE_FILES.map((f) => [f, fs.existsSync(path.join(ROOT, f)) ? fs.readFileSync(path.join(ROOT, f)) : null]));
  const log = fs.readFileSync(path.join(ROOT, 'data/live-update-log.json'), 'utf8');
  const res = recordLiveUpdate({ root: ROOT, env, beforeFiles: { ...before, 'data/backtest.json': snapshot, 'data/cycle.json': '{}' } });
  assert.deepEqual([res.changed, res.reason, res.changedFiles], [false, 'snapshot_unchanged', ['data/cycle.json']]);
  assert.equal(fs.readFileSync(path.join(ROOT, 'data/live-update-log.json'), 'utf8'), log, '로그 파일은 그대로다');
  assert.equal(validateLiveLog(JSON.parse(log)).ok, true);
});

test('요약 — 한국 줄은 한국 값을 찍는다(예전에는 미국 G·I 를 찍었다)', () => {
  const cur = (asOf, g, i) => ({ asOf, label: 'L', statusLabel: 'S', g, i });
  const md = renderSummary({ cycle: { meta: { krSource: { live: true } }, us: { current: { ...cur('2026-11', 0.04, 0.77), r: 1.6 } }, kr: { current: cur('2026-10', 2.65, 0.41), inflation: { core: { source: 'ECOS' } } } } });
  assert.match(md, /- 미국 2026-11 L\(S\) G 0\.04 I 0\.77 R 1\.6/);
  assert.match(md, /- 한국 2026-10 L\(S\) G 2\.65 I 0\.41/);
});

/* ---------------- 워크플로 파일 ---------------- */
test('워크플로 — 순서·커밋 목록·실패 기록·액션 고정', () => {
  const at0 = (s) => { const i = DOC.indexOf(s); assert.ok(i > 0, `워크플로에 없다: ${s}`); return i; };
  const order = ['tools/build_backtest.mjs --refresh', 'tools/build_cycle.mjs --refresh', 'tools/build_manual_kr.mjs --refresh', 'tools/build_quotes.mjs', 'tools/build-bundle.mjs', 'tools/record_live_update.mjs', 'tools/klive_snapshot.mjs', '--phase=result', 'node --test tests/*.test.js', 'tools/p0_preflight.mjs', 'git add data/backtest.json'];
  for (let i = 1; i < order.length; i += 1) assert.ok(at0(order[i - 1]) < at0(order[i]), `${order[i - 1]} 다음에 ${order[i]}`);
  /* 운영 현황은 시험 전에 한 번, 새 증빙을 담아 한 번 더 */
  assert.ok(DOC.indexOf('tools/build_sla.mjs') < at0('node --test tests/*.test.js'));
  assert.ok(DOC.indexOf('tools/build_sla.mjs', at0('tools/p0_preflight.mjs')) < at0('git add data/backtest.json'));
  const add = /git add (data\/backtest\.json[\s\S]*?)\n\s+if git diff/.exec(DOC)[1];
  for (const f of [...TRACKED_LIVE_FILES, 'data/live-update-log.json', 'data/roadmap-90-p0-evidence.json', 'data/update-runs.json', 'app/sla-data.js', 'data/r47-default-log.json', 'data/macro-snapshots']) assert.ok(add.includes(f), `커밋 목록에 없다: ${f}`);
  assert.match(DOC, /if: failure\(\) \|\| cancelled\(\)/);
  assert.match(DOC, /git add data\/update-runs\.json app\/sla-data\.js\n/, '실패 기록은 두 파일만 커밋한다');
  for (const [, ref] of DOC.matchAll(/uses:\s*[\w./-]+@(\S+)/g)) assert.match(ref, /^[0-9a-f]{40}$/, '외부 액션은 커밋으로 고정한다');
  for (const id of Object.keys(STEP_LABEL)) assert.match(DOC, new RegExp(`\\n\\s+id: ${id}\\n`), `단계 id ${id}`);
  assert.doesNotMatch(DOC, /secrets\.[A-Z_]+\s*\}\}(?!\n)/, '인증키는 env 줄에서만 쓴다');
});

test('워크플로 — K-Live 스냅숏이 실패하거나 시험을 깨도 수집은 계속하고, 커밋하지 못한 스냅숏은 치운다', () => {
  const step = (name) => { const i = DOC.indexOf(`- name: ${name}`); assert.ok(i > 0, name); return DOC.slice(i, DOC.indexOf('\n      - name:', i + 1)); };
  const clean = 'git clean -fdq -- data/macro-snapshots';
  assert.match(step('K-Live 월별 스냅숏'), /timeout \d+ node tools\/klive_snapshot\.mjs \|\| \{/, '실패해도 다음 단계로 간다');
  assert.ok(step('K-Live 월별 스냅숏').includes(clean), '반쪽 파일을 남기지 않는다');
  const tests = step('시험 (실패하면');
  assert.ok(tests.indexOf('exit 1') < tests.indexOf(clean), '새 스냅숏이 없을 때 실패는 그대로 실패다');
  assert.ok(tests.lastIndexOf('node --test tests/*.test.js') > tests.indexOf('tools/build_sla.mjs'), '빼고 나면 운영 현황을 다시 만들고 시험한다');
  const failed = step('실패 기록');
  assert.ok(failed.indexOf(clean) > 0 && failed.indexOf(clean) < failed.indexOf('tools/build_sla.mjs'), '저장소에 없는 스냅숏을 화면이 세지 않는다');
});

/* 워크플로는 GitHub 웹에서 따로 붙여 넣으므로 코드보다 늦게 바뀐다. '판' 줄이 다르면 설치 대기, 같으면 한 글자도 달라선 안 된다. */
test('실제 워크플로와 문서 사본이 같다', (t) => {
  const live = read('.github/workflows/update-data.yml');
  const edition = (text) => /^# 워크플로 판: (\S+)$/m.exec(text)?.[1] ?? '표시 없음';
  assert.notEqual(edition(DOC), '표시 없음', "docs 사본에 '# 워크플로 판:' 줄이 있어야 한다");
  if (edition(live) !== edition(DOC)) {
    t.skip(`설치 대기 — 지금 판 ${edition(live)} → 새 판 ${edition(DOC)}: docs/update-data.workflow.yml 을 GitHub 웹 편집으로 붙여 넣는다`);
    return;
  }
  assert.equal(live, DOC, '.github/workflows/update-data.yml 과 docs/update-data.workflow.yml 이 다르다');
});
