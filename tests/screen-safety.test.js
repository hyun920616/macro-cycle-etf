/**
 * 화면 안전 — 실제 앱을 띄워 '가려야 할 때 가리고, 저장·복원이 말한 대로 되는지' 확인한다 (2026-12-27)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { STORE, bootApp } from './app-dom.mjs';

const HOLD = { qty: { 'VOO/VTI': 10, SGOV: 20 }, price: {}, avgCost: {}, ticker: {}, cash: 500, addCash: 0 };
const base = (over = {}) => ({ account: 'us-direct', view: 'today', accounts: { 'us-direct': HOLD }, contrib: { 'us-direct': 3000 }, ...over });
const boot = (state, o = {}) => bootApp({ ...o, store: { [STORE]: state, ...(o.store ?? {}) } });
const row = (a, key) => a.win.MCPWA.presetView().plan.rows.find((r) => r.etf === key);
const plain = (x) => JSON.parse(JSON.stringify(x));
const QTY = /[\d,.]+주</; /* 수량이 찍힌 자리 */

/* ---------------- 매수 잠금 ---------------- */
for (const preset of ['allstatic-def10-k75', 'dual-k75']) {
  test(`매수 잠금 — 5문항의 '예'가 기본 전략의 세 화면에 모두 걸린다 (${preset})`, () => {
    const store = { 'mcpwa.strategyPreset.v1': preset };
    const open = boot(base(), { store });
    assert.match(open.html('buy-sheet'), QTY, '평소에는 수량이 보인다');
    const id = open.win.MCE.model.stopListFor('us')[0].id;
    const a = boot(base({ stopList: { [id]: { value: 'yes', checked: true } } }), { store });
    assert.match(a.text('quick30'), /매수 잠금 — 매매 전 5문항에 "예"가 있음/);
    assert.match(a.text('hero'), /매수·비중확대를 잠그고/);
    assert.match(a.text('buy-sheet'), /매수 잠금/);
    const buys = a.win.MCPWA.presetView().plan.rows.filter((r) => r.side === '매수');
    assert.ok(buys.length > 0, '계산은 하지만');
    for (const r of buys) assert.ok(!a.html('buy-sheet').includes(`${(Math.round(r.qty * 10000) / 10000).toLocaleString('ko-KR')}주`), `${r.etf} 수량은 보이지 않는다`);
    assert.match(a.text('sections'), /매수 잠금/);
  });
}

test('급락장 가이드 — 켜면 잠기고, 끄는 날이 지나면 저절로 풀린다', () => {
  const ev = (expiresAt) => base({ evacuation: { active: true, reason: '급락', expiresAt, dailyFraction: 0.25 } });
  assert.match(boot(ev('2026-12-31')).text('buy-sheet'), /급락장 대응 가이드 켜짐\(~2026-12-31\)/);
  assert.match(boot(ev('2026-12-27')).text('buy-sheet'), /매수 잠금/, '끄는 날 당일까지는 유지');
  assert.doesNotMatch(boot(ev('2026-12-20')).text('buy-sheet'), /매수 잠금/);
});

/* ---------------- 자료가 없을 때 ---------------- */
test('backtest-data.js 를 못 읽으면 — 폐기한 L0 비중을 보여 주지 않고 보류한다', () => {
  const a = boot(base(), { skip: ['backtest-data.js'] });
  assert.match(a.text('quick30'), /판단 보류.*시세 자료를 읽지 못했습니다/);
  assert.match(a.text('hero'), /시세 자료를 읽지 못해 판단을 보류합니다/);
  assert.match(a.text('buy-sheet'), /시세 자료를 읽지 못했습니다/);
  assert.doesNotMatch(a.html('buy-sheet'), QTY);
  assert.doesNotMatch(a.text('quick30'), /이번 달 실행 비중/);
  const g = a.win.MCPWA.freshGate();
  assert.deepEqual([g.state, g.mask], ['unknown', true]);
});

/* ---------------- 기준가 ---------------- */
test('CORE 티커를 VTI 로 바꿔도 11-27 가격이 저장되지 않고 그 티커의 자동 기준가를 쓴다', () => {
  const a = boot(base());
  const q = a.win.MCQ.accounts['us-direct'];
  a.fire('sections', 'click', a.el('sections').querySelector('[data-act="holdings"]'));
  const sel = a.input('[data-h="ticker"]', 'VTI');
  a.fire('sheet', 'change', sel);
  assert.equal(a.el('sheet').querySelector('[data-h="price"][data-k="VOO/VTI"]').value, '');
  a.press('[data-x="holdings-save"]');
  assert.deepEqual(a.state().accounts['us-direct'].price, {});
  const b = boot(base({ core: { 'us-direct': 'VTI' } }));
  assert.equal(row(b, 'VOO/VTI').price, q.coreTickers.VTI);
  assert.equal(b.win.MCPWA.freshGate().mask, false);
});

test('예전 화면이 남긴 11-27 가격은 입력으로 치지 않는다', () => {
  const left = { ...HOLD, price: { 'VOO/VTI': 359.4 }, ticker: { 'VOO/VTI': 'VTI' } };
  const a = boot(base({ core: { 'us-direct': 'VTI' }, accounts: { 'us-direct': left } }));
  assert.equal(row(a, 'VOO/VTI').price, a.win.MCQ.accounts['us-direct'].coreTickers.VTI);
});

test('직접 입력한 현재가는 입력한 날의 값이다 — 더 새로운 종가가 오면 자동 기준가로 돌아간다', () => {
  const typed = (at) => base({ accounts: { 'us-direct': { ...HOLD, price: { SGOV: 50 }, ...(at ? { priceAt: { SGOV: at } } : {}) } } });
  const auto = boot(base()).win.MCQ.accounts['us-direct'].prices.SGOV;
  assert.equal(row(boot(typed('2026-12-26')), 'SGOV').price, 50);
  assert.equal(row(boot(typed('2026-12-24')), 'SGOV').price, auto);
  const undated = boot(typed(null));
  assert.equal(row(undated, 'SGOV').price, auto, '2027-01-02 P0-2 — 날짜 없는 직접 입력가는 자동 기준가를 이기지 못한다');
  assert.match(undated.text('buy-sheet'), /날짜 없는 입력가 무시|쓰지 않고 자동 기준가로 계산/);
});

test('게이트 — 한 종목만 낡은 가격이어도 가린다', () => {
  const a = boot(base(), { patch: (w) => { delete w.MCQ.accounts['us-direct'].coreTickers; } });
  const g = a.win.MCPWA.freshGate();
  assert.equal(g.mask, true, '예전에는 첫 종목(기준가 최신)만 보고 통과했다');
  assert.match(g.reasons.join(' '), /2026-11-27/);
});

test('게이트 — 완전 고정 전략은 낡은 ISM 으로 막지 않고, 계절 신호를 쓰는 전략은 막는다', () => {
  const now = '2027-02-20T12:00:00Z';
  const fresh = (w) => {
    for (const a of Object.values(w.MCQ.accounts)) a.date = '2027-02-19';
    for (const a of Object.values(w.MCB.accounts)) { a.end = '2027-02-19'; }
    w.MCB.meta.builtAt = '2027-02-20T09:00:00Z';
  };
  const st = (account) => ({ ...base(), account, accounts: {} });
  const fixed = boot(st('kospi-isa'), { now, patch: fresh }).win.MCPWA.freshGate();
  assert.equal(fixed.mask, false, fixed.reasons.join(' / '));
  const seasonal = boot(st('kospi-isa'), { now, patch: fresh, store: { 'mcpwa.strategyPreset.v1': 'dual-k75' } }).win.MCPWA.freshGate();
  assert.equal(seasonal.mask, true);
  assert.match(seasonal.reasons.join(' '), /수동지표/);
});

/* ---------------- 저장 ---------------- */
test('지표 수정 — 바꾼 칸만 저장하고, 더 새로운 발표가 들어오면 새 발표를 쓴다', () => {
  const a = boot(base());
  a.fire('sections', 'click', a.el('sections').querySelector('[data-act="macro"]'));
  const inp = a.el('sheet').querySelector('[data-m="us-1"][data-f="current"]');
  const shown = Number(inp.value);
  inp.value = String(shown - 5);
  a.press('[data-x="macro-save"]');
  const saved = a.state().macro.us;
  assert.deepEqual(Object.keys(saved), ['us-1'], '열 개가 아니라 하나만');
  assert.equal(saved['us-1'].current, shown - 5);
  const cur = (x) => x.win.MCPWA.model().macro.indicators.find((i) => i.id === 'us-1').current;
  assert.equal(cur(boot(base({ macro: { us: saved, kr: {} } }))), shown - 5);
  const later = boot(base({ macro: { us: { 'us-1': { ...saved['us-1'], savedFor: '2026-01-31' } }, kr: {} } }));
  assert.equal(cur(later), shown, '그 뒤에 나온 발표가 이긴다');
});

test('미국 계좌에서 급락장 가이드를 저장해도 한국 신용 스프레드가 지워지지 않는다', () => {
  const a = boot(base({ creditSpread: 1.2 }));
  a.fire('sections', 'click', a.el('sections').querySelector('[data-act="decision"]'));
  a.press('[data-x="decision-save"]');
  assert.equal(a.state().creditSpread, 1.2);
});

test('깨진 저장값 — 원문을 따로 보관하고 새 상태로 덮어써도 되찾을 수 있다', () => {
  const broken = '{"accounts":{"us-direct":{"qty":{"SGOV":12';
  const a = boot(broken);
  assert.equal(JSON.parse(a.local.get('mcpwa.broken.v1')).raw, broken);
  assert.match(a.text('backup-banner'), /원문은 이 기기에 따로 보관/);
  a.press('[data-x="state-raw"]', 'backup-banner');
  assert.deepEqual(a.downloads, [broken]);
});

test('기준일 — 저장본의 옛 날짜로 굳지 않는다', () => {
  const a = boot(base({ asOf: '2026-01-05' }));
  assert.equal(a.win.MCPWA.model().asOf, '2026-12-27');
});

/* ---------------- 백업·복원 ---------------- */
const REST = {
  macro: { us: { 'us-1': { current: 48.2, savedFor: '2026-11-30' } }, kr: {} },
  stopList: { sl1: { value: 'yes', checked: true } },
  manualStage: { stage: 'WATCH', reason: '세금', expiresAt: '2027-01-10' },
  evacuation: { active: true, reason: '급락', expiresAt: '2027-01-10', dailyFraction: 0.25 },
  creditSpread: 1.35,
  bt: { 'us-direct': { mode: 'dca', dcaAmount: 777, startYear: 2010, c6: false } },
};
const importFile = (a, text) => {
  a.win.FileReader = class { readAsText(f) { this.result = f.text; this.onload(); } };
  a.fire('sheet', 'change', Object.assign(a.el('sheet'), { id: 'backup-file', files: [{ name: 'b.json', text }] }));
  a.el('sheet').id = 'sheet';
};
const exportFile = (state) => {
  const a = boot(state);
  a.fire('sections', 'click', a.el('sections').querySelector('[data-act="backup"]'));
  a.press('[data-x="backup-export"]');
  return a.downloads.at(-1);
};

test('복원 — 미리보기에 나온 것과 실제로 바뀌는 것이 같다', () => {
  const file = exportFile(base(REST));
  const a = boot(base());
  importFile(a, file);
  const preview = a.text('sheet');
  for (const label of ['직접 고친 지표 값 0개 → 1개', '매매 전 5문항', '수동 실행단계 없음 → WATCH', '급락장 대응 가이드 꺼짐 → 켜짐', '한국 신용 스프레드 없음 → 1.35%p', '시뮬레이션 설정']) assert.ok(preview.includes(label), label);
  a.press('[data-x="backup-apply"]');
  const got = a.state();
  for (const k of Object.keys(REST)) if (k !== 'bt') assert.deepEqual(got[k], REST[k], k);
  assert.equal(got.bt['us-direct'].dcaAmount, 777);
  assert.equal(got.asOf, '2026-12-27');
  /* 같은 백업을 다시 열면 '바뀔 것 없음' */
  importFile(a, file);
  assert.match(a.text('sheet'), /총 변경 0건/);
});

test('복원 — 백업에 없는 전략은 건드리지 않고 미리보기도 변경으로 세지 않는다', () => {
  const env = JSON.parse(exportFile(base()));
  delete env.payload.presets.strategyDefault;
  delete env.payload.behavior;
  const a = boot(base());
  env.checksum.value = a.win.MCPWA.backupChecksum(env.payload);
  importFile(a, JSON.stringify(env));
  assert.match(a.text('sheet'), /총 변경 0건/);
});

test('복원 — 계산에 쓰이는 값에 글자나 태그가 섞인 파일은 받지 않는다', () => {
  const bad = [
    ['creditSpread', '"><img src=x onerror=alert(1)>'],
    ['macro', { us: { 'us-1': { current: '"><script>1</script>' } }, kr: {} }],
    ['macro', { us: { '"><b>': { current: 1 } }, kr: {} }],
    ['bt', { 'us-direct': { dcaAmount: '1 onfocus=alert(1)' } }],
    ['manualStage', { stage: '<b>', reason: '', expiresAt: '' }],
    ['evacuation', { active: true, expiresAt: '내일' }],
    ['stopList', { x: { value: '<i>' } }],
    ['monthSnapshots', { 'us-direct': 'x' }],
  ];
  for (const [k, v] of bad) {
    const env = JSON.parse(exportFile(base()));
    env.payload.state[k] = v;
    const a = boot(base());
    env.checksum.value = a.win.MCPWA.backupChecksum(env.payload);
    const before = a.local.get(STORE);
    importFile(a, JSON.stringify(env));
    assert.match(a.text('sheet'), /VALIDATION_FAILED/, k);
    assert.equal(a.local.get(STORE), before, `${k} — 저장값을 바꾸지 않았다`);
    assert.doesNotMatch(a.html('sheet'), /<img|<script>1/);
  }
});

test('저장소에 이상한 값이 이미 들어 있어도 입력칸 밖으로 새지 않는다', () => {
  const x = '1"><img src=x onerror=alert(1)>';
  const a = boot(base({ creditSpread: x, macro: { us: { 'us-1': { current: x } }, kr: {} }, accounts: { 'us-direct': { ...HOLD, cash: x, minOrder: x, qty: { SGOV: x }, avgCost: { SGOV: x } } } }));
  for (const act of ['holdings', 'macro', 'decision']) {
    a.fire('sections', 'click', a.el('sections').querySelector(`[data-act="${act}"]`));
    assert.doesNotMatch(a.html('sheet'), /<img/, act);
  }
});

test('미백업 알림 — 직접 고친 지표만 바뀌어도 알린다', () => {
  const a = boot(base());
  const sig = (s) => a.win.MCPWA.backupSignature(plain(s), {});
  assert.notEqual(sig(base()), sig(base({ macro: REST.macro })));
  assert.equal(sig(base()), sig(base({ macro: { us: {}, kr: {} } })), '빈 값은 변경이 아니다');
});
