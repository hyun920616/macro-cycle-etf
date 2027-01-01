/**
 * 한국 근원 CPI — 이름으로 고르기 · 실제 실패 사유 · 원천 순서 · 결정값 플래그 (2026-12-27)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import vm from 'node:vm';
import {
  CoreCpiError, assertNotHeadline, classifyFailure, collectKrCoreCpi, describeAttempts, kosisCoreRows, pickEcos, pickKosis, redact,
} from '../tools/lib/kr-core-cpi.mjs';
import { loadMonthlySeries, loadSnapshot } from '../tools/lib/step2-blocks.mjs';
import { kosisCoreCpi } from '../tools/roadmap90_kr3.mjs';
import { loadAllSeries } from '../tools/v36_p0_3.mjs';
import { fallbackNote, kosisFallbackKr } from '../tools/lib/kosis-fallback.mjs';
import { decision, readDecisions } from '../tools/lib/decisions.mjs';
import { compare } from '../tools/compare_kr_core.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const raw = (f) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'data/macro-snapshots/raw/2026-12', f))).toString('utf8'));
const KOSIS = raw('kosis_core_cpi_200501_202612.gz');
const HEAD = raw('ecos_901Y009_0_199001_202612.gz').StatisticSearch.row.map((r) => ({ m: `${r.TIME.slice(0, 4)}-${r.TIME.slice(4, 6)}`, v: Number(r.DATA_VALUE) }));
const ecosCore = (over = {}) => ({ StatisticSearch: { row: KOSIS.filter((r) => r.C1 === 'QB').map((r) => ({ ITEM_NAME1: '농산물 및 석유류제외지수', UNIT_NAME: '2020=100', TIME: r.PRD_DE, DATA_VALUE: r.DT, ...over })) } });

test('실제 원자료에서 QA 는 총지수(헤드라인), QB 가 근원이다', () => {
  const names = Object.fromEntries(KOSIS.map((r) => [r.C1, r.C1_NM]));
  assert.equal(names.QA, '총지수');
  assert.equal(names.QB, '농산물및석유류제외지수');
  const qa = pickKosis(KOSIS, { mode: 'legacy-headline' });
  const head = new Map(HEAD.map((r) => [r.m, r.v]));
  assert.equal(qa.rows.length, 263);
  assert.ok(qa.rows.every((r) => head.get(r.m) === r.v), 'QA 263개월이 ECOS 총지수와 모두 같다');
  const core = pickKosis(KOSIS);
  assert.equal(core.series, 'DT_1J22007/QB');
  assert.equal(core.rows.at(-1).v, 119.12);
  assert.equal(assertNotHeadline(core, HEAD), true);
  assert.throws(() => assertNotHeadline(qa, HEAD), /총지수와 모두 같다/);
});

test('표 번호·항목 코드·응답 형식이 바뀌어도 이름으로 고른다 (2025=100 새 표: UNIT_NM 없음 · 기준년이 ITM_NM 에)', () => {
  const renamed = KOSIS.map(({ UNIT_NM, ...r }) => ({ ...r, TBL_ID: 'DT_1M25007', C1: { QA: 'X1', QB: 'X2', QC: 'X3' }[r.C1], ITM_ID: 'T01', ITM_NM: '소비자물가지수(2025=100)' }));
  const r = pickKosis(renamed, { table: 'DT_1M25007' });
  assert.equal(r.series, 'DT_1M25007/X2');
  assert.equal(r.base, '2025');
  /* 지수와 등락률이 함께 오면 지수만 */
  const mixed = [...renamed, ...renamed.map((x) => ({ ...x, ITM_ID: 'T02', ITM_NM: '전년동월비', DT: '2.8' }))];
  assert.equal(pickKosis(mixed).rows.at(-1).v, 119.12);
  /* 같은 번호가 다른 항목을 가리키면 조용히 쓰지 않는다 */
  assert.throws(() => pickKosis(renamed.filter((x) => x.C1 !== 'X2')), (e) => e instanceof CoreCpiError && e.kind === 'item_mismatch');
  assert.throws(() => pickEcos(ecosCore({ ITEM_NAME1: '식료품및에너지제외지수' })), /항목 이름이/);
});

test('실패 사유 — 추정하지 않고 받은 그대로 분류하며 인증키를 남기지 않는다', () => {
  const kind = (e) => classifyFailure(e).kind;
  assert.throws(() => pickKosis({ err: '21', errMsg: '해당 통계표가 존재하지 않습니다.' }), (e) => kind(e) === 'table_removed' && classifyFailure(e).code === '21');
  assert.throws(() => pickKosis({ err: '11', errMsg: '인증KEY기간만료' }), (e) => kind(e) === 'auth');
  assert.throws(() => pickEcos({ RESULT: { CODE: 'INFO-200', MESSAGE: '해당하는 데이터가 없습니다.' } }), (e) => kind(e) === 'no_data');
  assert.equal(kind(new Error('curl: (28) Connection timed out after 90001 milliseconds')), 'network');
  assert.equal(kind(new Error('HTTP 502')), 'http');
  assert.equal(kind(new Error('KOSIS_API_KEY 없음')), 'no_key');
  const leaky = 'Command failed: curl https://kosis.kr/openapi?method=getList&apiKey=SECRETKEY123&x=1 https://ecos.bok.or.kr/api/StatisticSearch/ECOSKEY9/json/kr';
  assert.doesNotMatch(redact(leaky), /SECRETKEY123|ECOSKEY9/);
  assert.doesNotMatch(classifyFailure(new Error(leaky)).message, /SECRETKEY123|ECOSKEY9/);
});

test('원천 순서 — ECOS 가 되면 KOSIS 를 부르지 않고, 안 되면 다음 원천으로 넘어간다', async () => {
  const calls = [];
  const ok = await collectKrCoreCpi({ headlineRows: HEAD, env: {}, fetchJson: { ecos: async (s) => { calls.push(s.item); return ecosCore(); }, kosis: async (s) => { calls.push(s.table); return KOSIS; } } });
  assert.deepEqual(calls, ['QB']);
  assert.equal(ok.series, '901Y010/QB');

  const next = await collectKrCoreCpi({ headlineRows: HEAD, env: {}, fetchJson: {
    ecos: async () => { throw new Error('HTTP 500'); },
    kosis: async (s) => (s.table === 'DT_1J22007' ? KOSIS : { err: '21', errMsg: '해당 통계표가 존재하지 않습니다.' }),
  } });
  assert.equal(next.series, 'DT_1J22007/QB');
  assert.deepEqual(next.attempts.map((a) => a.ok), [false, false, true]);

  await assert.rejects(collectKrCoreCpi({ headlineRows: HEAD, env: {}, fetchJson: { ecos: async () => { throw new Error('curl: (28) timed out'); }, kosis: async () => ({ err: '21', errMsg: '해당 통계표가 존재하지 않습니다.' }) } }), (e) => {
    const text = describeAttempts(e.attempts);
    assert.match(text, /ECOS 901Y010\/QB — 연결 실패·시간 초과 \(28\)/);
    assert.match(text, /KOSIS DT_1J22007 — 통계표가 없어졌거나 번호가 바뀜 \(21\)/);
    const note = fallbackNote(e);
    assert.match(note, /통계표가 없어졌거나 번호가 바뀜 \(21\)/);
    assert.match(note, /직전 data\/cycle\.json/);
    const fb = kosisFallbackKr({ meta: { krSource: { live: true } }, kr: { current: { asOf: '2026-10' } } }, e);
    assert.equal(fb.source.note, note);
    assert.equal(fb.source.attempts.length, 3);
    return true;
  });
});

test('헤드라인이 근원 자리로 들어오면 그 원천을 버린다(이번 결함의 재발 방지)', async () => {
  const headlineAsCore = { StatisticSearch: { row: HEAD.map((r) => ({ ITEM_NAME1: '농산물및석유류제외지수', UNIT_NAME: '', TIME: r.m.replace('-', ''), DATA_VALUE: String(r.v) })) } };
  const r = await collectKrCoreCpi({ headlineRows: HEAD, env: {}, fetchJson: { ecos: async () => headlineAsCore, kosis: async () => KOSIS } });
  assert.equal(r.series, 'DT_1J22007/QB');
  assert.equal(r.attempts[0].kind, 'item_mismatch');
});

test('결정값 — 근원(권장)·지금 계산 두 갈래뿐이고 허용되지 않은 값이면 멈춘다', async () => {
  const d = readDecisions(ROOT);
  assert.deepEqual(Object.keys(d.krCoreCpi.options), ['core', 'legacy-headline']);
  assert.ok(decision('krCoreCpi', { data: d }) in d.krCoreCpi.options);
  assert.throws(() => decision('krCoreCpi', { data: { krCoreCpi: { ...d.krCoreCpi, value: 'QB' } } }), /허용되지 않는다/);
  const legacy = await collectKrCoreCpi({ mode: 'legacy-headline', headlineRows: HEAD, env: {}, fetchJson: { ecos: async (s) => { assert.equal(`${s.stat}/${s.item}`, '901Y009/0'); return { StatisticSearch: { row: HEAD.map((r) => ({ ITEM_NAME1: '총지수', UNIT_NAME: '2020=100', TIME: r.m.replace('-', ''), DATA_VALUE: String(r.v) })) } }; } } });
  assert.equal(legacy.itemName, '총지수');
});

test('채점·감사 도구 셋도 근원 항목만 읽는다(예전에는 거르지 않아 농산물및석유류 QC 가 들어갔다)', () => {
  const core = new Map(pickKosis(KOSIS).rows.map((r) => [r.m, r.v]));
  assert.equal(core.size, 263);
  const read = {
    'step2·step3': loadMonthlySeries(ROOT, { snapshot: loadSnapshot(ROOT, '2026-12'), seriesId: 'KOSIS DT_1J22007/QA' }),
    kr3: kosisCoreCpi(),
    'v36 P0-3': loadAllSeries().CORE_CPI.values,
  };
  for (const [tool, series] of Object.entries(read)) assert.deepEqual([...series].sort(), [...core].sort(), tool);
  assert.throws(() => kosisCoreRows(KOSIS.filter((r) => r.C1 !== 'QB')), /항목이 없다/, '근원이 없으면 다른 항목으로 때우지 않는다');
});

test('영향 범위 — 256개월 비교 숫자를 고정한다(문서 docs/data-contract-1b-errata.md 의 근거)', () => {
  const r = compare();
  assert.deepEqual([r.rows.length, r.sideDiffers, r.seasonDiffers, r.confirmedDiffers], [256, 81, 78, 104]);
  const last = r.rows.at(-1);
  assert.equal(last.month, '2026-10');
  assert.deepEqual([last.headline.season, last.core.season], ['summer', 'autumn']);
});

test('화면 문구 — 총지수로 계산된 값을 근원 CPI 라고 적지 않는다', () => {
  const app = fs.readFileSync(path.join(ROOT, 'app/app.js'), 'utf8');
  const at = app.indexOf('function cyKrCpiName(kr) {');
  const fn = vm.runInNewContext(`(${app.slice(at, app.indexOf('\n  }\n', at) + 4)})`);
  const name = (core) => fn({ inflation: { core } });
  assert.match(name({ series: 'DT_1J22007/QA' }), /총지수\(근원 아님/);
  assert.match(name({ series: '901Y009/0', definition: 'legacy-headline' }), /총지수\(예전 계산\)/);
  assert.equal(name({ series: '901Y010/QB', definition: 'core' }), '근원 CPI(농산물·석유류 제외)');
});
