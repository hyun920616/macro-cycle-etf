/**
 * K-Live 월별 스냅숏 자동 캡처 (tools/klive_snapshot.mjs, 2027-01-01)
 *
 * 한 번 뜬 달은 바꿀 수 없고 놓친 달은 채울 수 없다. 그래서 '빠진 채로 뜨지 않는다'와 '실패가 흔적을 남기지 않는다'를 본다.
 * 원천은 저장소에 보관된 2026-12 응답을 2027-01 에 받은 것처럼 꾸민 임시 폴더다. 네트워크를 쓰지 않는다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { missingSources, runKliveSnapshot } from '../tools/klive_snapshot.mjs';
import { verifySnapshot } from '../tools/capture_macro_snapshot.mjs';
import { loadContract, validateSnapshot } from '../tools/lib/data-contract-1b.mjs';
import { sourceNotes } from '../tools/record_update_run.mjs';


const ROOT = path.resolve(import.meta.dirname, '..');
const RAW = path.join(ROOT, 'data/macro-snapshots/raw/2026-12');
const raw = (name) => zlib.gunzipSync(fs.readFileSync(path.join(RAW, `${name}.gz`))).toString('utf8');
/* 폐지된 옛 표의 응답을 새 표(2025=100)처럼 바꾼다. 항목 코드는 일부러 다르게 둔다 — 이름으로 골라야 한다. */
const KOSIS_NEW = JSON.stringify(JSON.parse(raw('kosis_core_cpi_200501_202612')).map((r) => ({ ...r, TBL_ID: 'DT_1M25007', C1: `N${r.C1}` })));
const ERR21 = JSON.stringify({ err: '21', errMsg: '해당 통계표가 존재하지 않습니다.' });
const KEYS = { ecosKey: 'ECOS-SECRET', kosisKey: 'KOSIS-SECRET' };

/** 수집 직후의 러너를 흉내 낸 임시 저장소. */
function makeRoot(t, { drop = [], change = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'klive-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const d of ['fixtures', 'data/macro-snapshots', 'tools/.cache/cycle']) fs.mkdirSync(path.join(root, d), { recursive: true });
  for (const f of ['fixtures/macro-us.json', 'fixtures/macro-kr.json', 'data/cycle.json', 'data/data-contract-1b.json', 'data/macro-snapshots/2026-12.json']) fs.copyFileSync(path.join(ROOT, f), path.join(root, f));
  for (const gz of fs.readdirSync(RAW)) {

    const name = gz.replace(/\.gz$/, '');
    if (!/^(fred|ecos)_/.test(name) || /_209912$/.test(name) || drop.includes(name)) continue;
    const ext = name.startsWith('fred_') ? 'csv' : 'json';
    fs.writeFileSync(path.join(root, 'tools/.cache/cycle', `${name.replace(/_202612$/, '_202701')}.${ext}`), change[name] ?? raw(name));
  }
  return root;
}
const JAN2 = '2027-01-01T23:10:00Z'; // KST 2027-01-02 08:10
/** at 시각에 돌린다. 캐시는 ageHours 시간 전에 받은 것으로 맞춘다(기본은 방금). */
function run(root, { at = JAN2, ageHours = 0, kosis = KOSIS_NEW, ecos = ERR21, ...o } = {}) {
  const now = new Date(at);
  const cache = path.join(root, 'tools/.cache/cycle');
  const got = new Date(now.getTime() - ageHours * 3600e3);
  for (const f of fs.readdirSync(cache)) fs.utimesSync(path.join(cache, f), got, got);
  return runKliveSnapshot({ root, now, ...KEYS, fetchText: (url) => (url.includes('kosis.kr') ? kosis : ecos), ...o });
}

const snapFiles = (root) => fs.readdirSync(path.join(root, 'data/macro-snapshots')).sort();

test('첫 실행에서 뜨고, 해시·계약을 통과하며, 같은 달에는 다시 뜨지 않는다', (t) => {
  const root = makeRoot(t);
  assert.ok(sourceNotes(root, new Date(JAN2)).includes('K-Live 스냅숏 2027-01 아직 없음'));
  const r = run(root);
  assert.equal(r.status, 'created', r.reason);
  assert.deepEqual(snapFiles(root), ['2026-12.json', '2027-01.json', 'raw']);
  const m = JSON.parse(fs.readFileSync(path.join(root, 'data/macro-snapshots/2027-01.json'), 'utf8'));
  assert.deepEqual(verifySnapshot(root, 'data/macro-snapshots/2027-01.json').problems, []);
  assert.deepEqual(validateSnapshot(loadContract(root), m).filter((f) => f.severity === 'error'), []);
  const core = m.sources.find((s) => s.id.startsWith('kosis:core_cpi'));
  assert.deepEqual([core.observations, core.lastObs], [263, '2026-11'], '코드가 바뀐 새 표에서도 근원을 이름으로 센다');
  assert.ok(!sourceNotes(root, new Date(JAN2)).some((n) => n.startsWith('K-Live')));
  assert.equal(run(root, { fetchText: () => assert.fail('이미 있으면 받지 않는다') }).status, 'exists');
});


test('필수 원천이 빠지면 뜨지 않고 저장소에 아무것도 남기지 않는다', (t) => {
  const quota = JSON.stringify({ RESULT: { CODE: 'ERROR-602', MESSAGE: '과도한 OpenAPI호출로 이용이 제한되었습니다.' } });
  const cases = [
    [{}, { kosis: ERR21 }, /kosis:core_cpi.*KOSIS err 21/, '근원 원천을 못 받음'],
    [{ change: { ecos_901Y067_I16E_199001_202612: quota } }, {}, /ecos:901Y067_I16E/, '오류 응답만 담긴 파일'],
    [{ drop: ['fred_INDPRO'] }, {}, /fred:INDPRO/, '지난 스냅숏에 있던 미국 계열이 없음'],
    [{ drop: ['ecos_817Y002_010200000_monthly_2006'] }, {}, /ecos:817Y002_010200000_monthly/, '연초 — 그해 국고채 자료가 아직 없어 금리 수집이 멈춘 날'],
    [{ change: { fred_DFF: `${raw('fred_DFF')}\n# ${KEYS.ecosKey}` } }, {}, /인증키/, '응답에 인증키가 섞임'],
    [{}, { ageHours: 72 }, /오래된 캐시/, '며칠 전에 받아 둔 응답'],
  ];
  for (const [setup, opt, reason, why] of cases) {
    const root = makeRoot(t, setup);
    const r = run(root, opt);
    assert.equal(r.status, 'waiting', why);
    assert.match(r.reason, reason, why);

    assert.doesNotMatch(r.reason, /SECRET/, '사유에 인증키를 적지 않는다');
    assert.deepEqual(snapFiles(root), ['2026-12.json'], why);
  }
});

test('뜨다가 멈추면 이번에 만든 파일을 지운다. 목록 없이 남은 원자료가 있으면 덧쓰지 않는다', (t) => {
  const root = makeRoot(t);
  const blocker = path.join(root, 'data/macro-snapshots/2027-01.json.tmp');
  fs.mkdirSync(blocker); // 원자료를 다 쓴 뒤 목록 파일을 쓰는 순간 실패한다
  assert.throws(() => run(root));
  assert.ok(!fs.existsSync(path.join(root, 'data/macro-snapshots/raw/2027-01')), '반쪽 원자료가 남으면 그 달을 다시 뜰 수 없다');
  fs.rmSync(blocker, { recursive: true });
  fs.mkdirSync(path.join(root, 'data/macro-snapshots/raw/2027-01'), { recursive: true });
  assert.match(run(root).reason, /목록 파일 없이 남아 있다/);
  fs.rmSync(path.join(root, 'data/macro-snapshots/raw/2027-01'), { recursive: true });
  assert.equal(run(root).status, 'created');

});

test('월말(25일~)에는 필수가 아닌 원천이 빠져도 뜨고 그 사실을 적는다. 한국 필수 원천은 끝까지 필요하다', (t) => {
  const us = run(makeRoot(t, { drop: ['fred_INDPRO'] }), { at: '2027-01-25T23:10:00Z' });
  assert.equal(us.status, 'created', us.reason);
  assert.ok(us.notes.includes('fred:INDPRO 없이 떴다'));
  assert.equal(run(makeRoot(t), { at: '2027-01-30T23:10:00Z', kosis: ERR21 }).status, 'waiting');
  const contract = loadContract(ROOT);
  const dec = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/macro-snapshots/2026-12.json'), 'utf8'));
  assert.deepEqual(missingSources(contract, dec, [dec]), { required: [], others: [] });
});
