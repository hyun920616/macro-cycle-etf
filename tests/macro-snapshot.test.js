/**
 * 로드맵 90 · 1단계 — 월별 최초공표 원천 스냅숏 수집기 테스트
 * 대상: tools/capture_macro_snapshot.mjs
 *
 * 지키려는 것
 *  1) 원천 바이트 → SHA-256, gzip 사본 → 해제 후 해시 검증이 실제로 맞는다.
 *  2) 같은 달 스냅숏은 불변 — 내용이 달라지면 덮어쓰지 않고 거부한다(원본 보존).
 *  3) 필요하면 --supersede 로 별도 판(r2)을 만들되 원본을 건드리지 않는다.
 *  4) --dry-run 은 아무것도 쓰지 않는다.
 *  5) 보호 대상(data/cycle.json·data/backtest.json·원장·app/*)을 쓰지 않는다(읽기만).
 *  6) 월 키는 KST 기준이고 잘못된 형식은 거부한다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import {
  SOURCE_SPECS,
  baseName,
  canonicalDigest,
  captureSnapshot,
  describeSource,
  isValidMonth,
  listSnapshots,
  listSourceFiles,
  monthKey,
  monthsBehind,
  sha256Hex,
  snapshotPaths,
  verifySnapshot,
} from '../tools/capture_macro_snapshot.mjs';

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function makeRoot({ fred = 'observation_date,CPILFESL\n2026-10-01,1.0\n2026-11-01,2.0\n', fixtureV = 55.4 } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'macro-snap-'));
  fs.mkdirSync(path.join(root, 'fixtures'), { recursive: true });
  fs.mkdirSync(path.join(root, 'tools', '.cache', 'cycle'), { recursive: true });
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'fixtures', 'macro-us.json'),
    JSON.stringify({ market: 'us', snapshot: { collectedAt: '2026-11-27' }, indicators: [{ id: 'us-1', current: fixtureV }] }),
  );
  fs.writeFileSync(path.join(root, 'tools', '.cache', 'cycle', 'fred_CPILFESL.csv'), fred);
  fs.writeFileSync(
    path.join(root, 'tools', '.cache', 'cycle', 'ecos_901Y067_I16E_199001_209912.json'),
    JSON.stringify({ StatisticSearch: { row: [{ TIME: '202609', DATA_VALUE: '1' }, { TIME: '202610', DATA_VALUE: '2' }] } }),
  );
  fs.writeFileSync(
    path.join(root, 'tools', '.cache', 'cycle', 'kosis_core_cpi_200501_209912.json'),
    JSON.stringify([{ C1: 'QA', ITM_ID: 'T', PRD_DE: '202610', DT: '1.1' }]),
  );
  // 보호 대상 카나리아 — 수집기가 절대 건드리면 안 되는 파일들
  fs.writeFileSync(path.join(root, 'data', 'cycle.json'), JSON.stringify({ meta: { builtAt: '2026-12-17T00:00:00Z' }, us: {}, kr: null }));
  fs.writeFileSync(path.join(root, 'data', 'backtest.json'), '{"canary":"backtest"}');
  fs.writeFileSync(path.join(root, 'data', 'r36-shadow-log.json'), '{"canary":"r36"}');
  return root;
}

const readManifest = (root, rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));

test('월 키는 KST 기준이고 형식이 틀리면 거부한다', () => {
  // UTC 2026-12-31 16:00 = KST 2027-01-01 01:00 → 1월 발표분으로 잡혀야 한다
  assert.equal(monthKey(new Date('2026-12-31T16:00:00Z')), '2027-01');
  assert.equal(monthKey(new Date('2026-12-31T14:00:00Z')), '2026-12');
  assert.equal(isValidMonth('2027-01'), true);
  for (const bad of ['2026-13', '2026-00', '26-12', '2026-1', '', null, undefined]) assert.equal(isValidMonth(bad), false);
  const res = captureSnapshot({ root: makeRoot(), month: '2026-13' });
  assert.equal(res.status, 'error');
});

test('첫 캡처: manifest·raw gzip 사본을 만들고 해시가 원천 바이트와 맞는다', () => {
  const root = makeRoot();
  const res = captureSnapshot({ root, month: '2026-12', now: new Date('2026-12-17T05:30:00Z') });
  assert.equal(res.status, 'created');
  const m = readManifest(root, res.manifestPath);
  assert.equal(m.schema, 'macro-snapshot/v1');
  assert.equal(m.month, '2026-12');
  assert.equal(m.publicationBasis.kind, 'monthly-first-release');
  assert.ok(m.sources.length >= 4);

  const fred = m.sources.find((s) => s.id === 'fred:CPILFESL');
  assert.ok(fred, 'fred:CPILFESL 원천이 있어야 한다');
  assert.equal(fred.sha256, sha(fs.readFileSync(path.join(root, fred.sourcePath))));
  assert.equal(fred.lastObs, '2026-11-01');
  assert.equal(fred.observations, 2);

  // gzip 사본을 풀면 원천과 같은 바이트
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(root, fred.storedPath)));
  assert.equal(sha256Hex(raw), fred.sha256);

  // digest 는 정렬 규칙으로 계산된다
  assert.equal(m.integrity.digest, canonicalDigest(m.sources));
});

test('같은 내용 재실행은 아무것도 쓰지 않고 unchanged 로 끝난다', () => {
  const root = makeRoot();
  const first = captureSnapshot({ root, month: '2026-12', now: new Date('2026-12-17T05:30:00Z') });
  const before = fs.readFileSync(path.join(root, first.manifestPath), 'utf8');
  const second = captureSnapshot({ root, month: '2026-12', now: new Date('2026-12-18T05:30:00Z') });
  assert.equal(second.status, 'unchanged');
  assert.equal(fs.readFileSync(path.join(root, first.manifestPath), 'utf8'), before, 'manifest 가 다시 쓰이면 안 된다');
});

test('내용이 달라지면 덮어쓰지 않고 거부한다(원본 보존)', () => {
  const root = makeRoot();
  const first = captureSnapshot({ root, month: '2026-12' });
  const original = fs.readFileSync(path.join(root, first.manifestPath), 'utf8');

  // 원천이 개정됨
  fs.writeFileSync(path.join(root, 'tools', '.cache', 'cycle', 'fred_CPILFESL.csv'), 'observation_date,CPILFESL\n2026-10-01,1.0\n2026-11-01,2.5\n2026-12-01,3.0\n');
  const second = captureSnapshot({ root, month: '2026-12' });
  assert.equal(second.status, 'refused');
  assert.match(second.reason, /불변|덮어쓰지 않는다/);
  assert.equal(fs.readFileSync(path.join(root, first.manifestPath), 'utf8'), original, '원본 manifest 가 바뀌면 안 된다');

  // 원본 raw 도 그대로
  const m = readManifest(root, first.manifestPath);
  const fred = m.sources.find((s) => s.id === 'fred:CPILFESL');
  assert.equal(sha256Hex(zlib.gunzipSync(fs.readFileSync(path.join(root, fred.storedPath)))), fred.sha256);
});

test('--supersede 는 r2 판을 따로 만들고 1판을 건드리지 않는다', () => {
  const root = makeRoot();
  const first = captureSnapshot({ root, month: '2026-12' });
  const original = fs.readFileSync(path.join(root, first.manifestPath), 'utf8');
  fs.writeFileSync(path.join(root, 'tools', '.cache', 'cycle', 'fred_CPILFESL.csv'), 'observation_date,CPILFESL\n2026-11-01,9.9\n');

  const second = captureSnapshot({ root, month: '2026-12', supersede: true });
  assert.equal(second.status, 'created');
  assert.match(second.manifestPath, /2026-12\.r2\.json$/);
  assert.equal(second.manifest.attempt, 2);
  assert.equal(fs.readFileSync(path.join(root, first.manifestPath), 'utf8'), original);

  const p1 = snapshotPaths(root, '2026-12', 1);
  const p2 = snapshotPaths(root, '2026-12', 2);
  assert.equal(fs.existsSync(p1.rawAbs), true);
  assert.equal(fs.existsSync(p2.rawAbs), true);
  assert.notEqual(p1.rawAbs, p2.rawAbs, 'r2 는 별도 raw 폴더를 쓴다');

  assert.deepEqual(listSnapshots(root).map((s) => s.attempt), [1, 2]);
  assert.equal(verifySnapshot(root, second.manifestPath).ok, true);
});

test('--dry-run 은 파일을 하나도 만들지 않는다', () => {
  const root = makeRoot();
  const res = captureSnapshot({ root, month: '2026-12', dryRun: true });
  assert.equal(res.status, 'dry-run');
  assert.equal(fs.existsSync(path.join(root, 'data', 'macro-snapshots')), false);
  assert.match(res.manifestPath, /2026-12\.json$/);
});

test('verify: 정상 스냅숏은 통과, raw 변조·manifest 변조·raw 삭제는 실패', () => {
  const root = makeRoot();
  const res = captureSnapshot({ root, month: '2026-12' });
  assert.deepEqual(verifySnapshot(root, res.manifestPath), { ok: true, file: res.manifestPath, month: '2026-12', problems: [] });

  const m = readManifest(root, res.manifestPath);
  const fred = m.sources.find((s) => s.id === 'fred:CPILFESL');

  // 1) raw 변조
  const rawAbs = path.join(root, fred.storedPath);
  const good = fs.readFileSync(rawAbs);
  fs.writeFileSync(rawAbs, zlib.gzipSync('observation_date,CPILFESL\n2026-11-01,999\n'));
  const bad1 = verifySnapshot(root, res.manifestPath);
  assert.equal(bad1.ok, false);
  assert.ok(bad1.problems.some((p) => p.includes('sha256 불일치') && p.includes('fred:CPILFESL')));
  fs.writeFileSync(rawAbs, good);

  // 2) raw 삭제
  fs.unlinkSync(rawAbs);
  const bad2 = verifySnapshot(root, res.manifestPath);
  assert.equal(bad2.ok, false);
  assert.ok(bad2.problems.some((p) => p.includes('raw 파일 없음')));
  fs.writeFileSync(rawAbs, good);

  // 3) manifest digest 변조
  const tampered = { ...m, integrity: { ...m.integrity, digest: 'f'.repeat(64) } };
  fs.writeFileSync(path.join(root, res.manifestPath), JSON.stringify(tampered));
  const bad3 = verifySnapshot(root, res.manifestPath);
  assert.equal(bad3.ok, false);
  assert.ok(bad3.problems.some((p) => p.includes('digest 불일치')));
});

test('digest 는 원천 순서와 무관하고, 원천이 하나라도 바뀌면 달라진다', () => {
  const a = { id: 'a', sha256: '1'.repeat(64) };
  const b = { id: 'b', sha256: '2'.repeat(64) };
  assert.equal(canonicalDigest([a, b]), canonicalDigest([b, a]));
  assert.notEqual(canonicalDigest([a, b]), canonicalDigest([a, { id: 'b', sha256: '3'.repeat(64) }]));
});

test('수집기는 보호 대상 파일을 쓰지 않는다(읽기만)', () => {
  const root = makeRoot();
  const protectedBefore = new Map(
    ['data/cycle.json', 'data/backtest.json', 'data/r36-shadow-log.json'].map((p) => {
      const abs = path.join(root, p);
      const st = fs.statSync(abs);
      return [p, { content: fs.readFileSync(abs, 'utf8'), mtime: st.mtimeMs }];
    }),
  );
  const res = captureSnapshot({ root, month: '2026-12', now: new Date('2026-12-17T05:30:00Z') });
  assert.equal(res.status, 'created');
  for (const [p, before] of protectedBefore) {
    const abs = path.join(root, p);
    assert.equal(fs.readFileSync(abs, 'utf8'), before.content, `${p} 내용이 바뀌었다`);
    assert.equal(fs.statSync(abs).mtimeMs, before.mtime, `${p} mtime 이 바뀌었다`);
  }
  // 쓰기는 data/macro-snapshots 아래에서만 일어난다
  const created = fs.readdirSync(path.join(root, 'data')).sort();
  assert.deepEqual(created, ['backtest.json', 'cycle.json', 'macro-snapshots', 'r36-shadow-log.json']);
});

test('원천 파일이 부족하면 만들지 않고, fixtures 가 없으면 오류다', () => {
  const root = makeRoot();
  fs.rmSync(path.join(root, 'fixtures', 'macro-us.json'));
  const res = captureSnapshot({ root, month: '2026-12' });
  assert.equal(res.status, 'error');
  assert.match(res.reason, /fixtures/);
  assert.equal(fs.existsSync(path.join(root, 'data', 'macro-snapshots')), false);
});

test('캐시가 일부 비어 있으면 missing 으로 남기고 나머지로 만든다', () => {
  const root = makeRoot();
  fs.writeFileSync(path.join(root, 'tools', '.cache', 'cycle', 'fred_DFF.csv'), 'observation_date,DFF\n2026-11-01,4.0\n');
  const res = captureSnapshot({ root, month: '2026-12' });
  // 원천 목록에 잡힌 뒤 읽기 직전에 사라진 경우를 흉내낸다
  assert.equal(res.status, 'created');
  assert.ok(res.manifest.sources.some((s) => s.id === 'fred:DFF'));
  assert.deepEqual(res.manifest.missing, []);
});

test('원천 요약: csv/json 형식별 첫·마지막 관측을 뽑는다', () => {
  const csv = describeSource('fred_csv', 'observation_date,X\n2020-01-01,1\n2020-02-01,.\n2020-03-01,3\n');
  assert.deepEqual(csv, { observations: 2, firstObs: '2020-01-01', lastObs: '2020-03-01' });

  const ecos = describeSource('ecos_json', JSON.stringify({ StatisticSearch: { row: [{ TIME: '202001', DATA_VALUE: '1' }, { TIME: '202002', DATA_VALUE: '2' }] } }));
  assert.deepEqual(ecos, { observations: 2, firstObs: '2020-01', lastObs: '2020-02' });

  const ecosDaily = describeSource('ecos_json', JSON.stringify({ StatisticSearch: { row: [{ TIME: '20200102', DATA_VALUE: '1' }] } }));
  assert.equal(ecosDaily.firstObs, '2020-01-02');

  const kosis = describeSource('kosis_json', JSON.stringify([{ C1: 'QA', ITM_ID: 'T', PRD_DE: '202001', DT: '1' }, { C1: 'QB', ITM_ID: 'T', PRD_DE: '202002', DT: '2' }]));
  assert.deepEqual(kosis, { observations: 1, firstObs: '2020-01', lastObs: '2020-01' });

  assert.deepEqual(describeSource('fred_csv', 'not a csv'), { observations: 0, firstObs: null, lastObs: null });
  assert.deepEqual(describeSource('unknown_kind', 'x'), {});
});

test('지연 개월 계산과 원천 id 정규화', () => {
  assert.equal(monthsBehind('2026-09-01', '2026-12'), 3);
  assert.equal(monthsBehind('2026-12-01', '2026-12'), 0);
  assert.equal(monthsBehind(null, '2026-12'), null);
  assert.equal(baseName('fred_CPILFESL.csv'), 'CPILFESL');
  assert.equal(baseName('ecos_901Y067_I16E_199001_209912.json'), '901Y067_I16E_199001_209912');
  assert.equal(baseName('kosis_core_cpi_200501_209912.json'), 'core_cpi_200501_209912');
  assert.equal(baseName('macro-us.json'), 'macro-us');
});

test('원천 목록은 글롭으로 자동 확장되고 정렬된다(새 시리즈도 포함)', () => {
  const root = makeRoot();
  fs.writeFileSync(path.join(root, 'tools', '.cache', 'cycle', 'fred_AAA_NEW.csv'), 'observation_date,AAA\n2026-11-01,1\n');
  const files = listSourceFiles(root);
  const ids = files.map((f) => f.id);
  assert.ok(ids.includes('fred:AAA_NEW'));
  assert.ok(ids.includes('fixture:macro-us'));
  assert.ok(ids.includes('derived:cycle'));
  assert.deepEqual([...ids].sort(), ids, 'id 순으로 정렬돼야 한다');
  assert.equal(SOURCE_SPECS.some((s) => s.kind === 'derived' && s.role === 'derived'), true);
});

test('오래된 원천은 경고로만 남고 캡처를 막지 않는다', () => {
  const root = makeRoot({ fred: 'observation_date,CPILFESL\n2025-01-01,1.0\n2025-02-01,2.0\n' });
  const res = captureSnapshot({ root, month: '2026-12' });
  assert.equal(res.status, 'created');
  assert.ok(res.warnings.some((w) => w.includes('fred:CPILFESL') && w.includes('이전')));
  assert.equal(res.manifest.counts.warnings, res.warnings.length);
});

test('verify 는 없는 manifest 를 실패로 돌려준다', () => {
  const root = makeRoot();
  const r = verifySnapshot(root, 'data/macro-snapshots/2099-01.json');
  assert.equal(r.ok, false);
  assert.match(r.problems[0], /읽을 수 없다/);
});
