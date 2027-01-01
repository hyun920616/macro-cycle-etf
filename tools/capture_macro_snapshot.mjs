#!/usr/bin/env node
/**
 * tools/capture_macro_snapshot.mjs — 월별 거시지표 원천 스냅숏 수집기 (로드맵 90 · 1단계)
 *
 * 왜 필요한가
 *  - 지금 data/cycle.json 은 "현재 개정치"로 계산된다. 2027-01 발표분부터는 그 달에 실제로
 *    알 수 있던 값(최초 공표본)을 남겨 두어야 나중에 그 시점의 판정을 그대로 재현할 수 있다.
 *    그래서 매월 원천 응답을 **공표 시점 기준 불변 스냅숏**으로 떠 두고, 해시로 검증한다.
 *
 * 무엇을 떠는가 (원천만, 파생 계산 없음)
 *  - fixtures/macro-us.json · fixtures/macro-kr.json (수동 10지표 스냅숏)
 *  - tools/.cache/cycle/fred_*.csv          (FRED 공개 CSV 응답)
 *  - tools/.cache/cycle/ecos_*.json          (한국은행 ECOS StatisticSearch 응답)
 *  - tools/.cache/cycle/kosis_*.json         (KOSIS 근원 CPI 응답)
 *  - data/cycle.json                        (그 시점 모델이 실제로 낸 값 — role: derived, 참고용)
 *    ※ 읽기만 한다. 이 스크립트는 위 원천·data/cycle.json 을 **고치지 않는다.**
 *
 * 불변 원칙
 *  - 같은 달 스냅숏은 한 번만 만든다. 내용이 달라지면 덮어쓰지 않고 거부한다(exit 2).
 *    정말 새 판이 필요하면 `--supersede` 로 `YYYY-MM.r2.json` 을 따로 만든다(원본 보존).
 *  - 원천 raw 사본은 gzip 으로 `data/macro-snapshots/raw/<month>/` 에 쓰고, 무결성은
 *    **압축을 푼 바이트의 SHA-256** 으로 잰다(압축 방식이 바뀌어도 검증이 유지된다).
 *  - manifest 의 digest = 정렬된 `id<TAB>sha256` 줄들의 SHA-256. 원천 순서가 달라도 같다.
 *
 * 사용
 *   node tools/capture_macro_snapshot.mjs                    # 이번 달(KST) 캡처
 *   node tools/capture_macro_snapshot.mjs --month=2027-01
 *   node tools/capture_macro_snapshot.mjs --dry-run          # 파일 안 쓰고 결과만
 *   node tools/capture_macro_snapshot.mjs --verify           # 모든 스냅숏 해시 검증
 *   node tools/capture_macro_snapshot.mjs --list             # 만든 스냅숏 목록
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { CORE_NAME } from './lib/kr-core-cpi.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const SNAP_DIR = path.join('data', 'macro-snapshots');
const SCHEMA = 'macro-snapshot/v1';
const KST_OFFSET_MIN = 540;

/** 원천 후보 목록 — 글롭으로 훑어 새 시리즈가 자동으로 포함되게 한다. */
export const SOURCE_SPECS = [
  { kind: 'fixture', dir: 'fixtures', pattern: 'macro-*.json', idPrefix: 'fixture:' },
  { kind: 'fred_csv', dir: 'tools/.cache/cycle', pattern: 'fred_*.csv', idPrefix: 'fred:' },
  { kind: 'ecos_json', dir: 'tools/.cache/cycle', pattern: 'ecos_*.json', idPrefix: 'ecos:' },
  { kind: 'kosis_json', dir: 'tools/.cache/cycle', pattern: 'kosis_*.json', idPrefix: 'kosis:' },
  { kind: 'derived', file: 'data/cycle.json', idPrefix: 'derived:', role: 'derived' },
];

/* ---------------- 순수 함수 ---------------- */

export function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/** KST 기준 월 키. (UTC 16시 이후는 다음 달 — 한국 공표 시각이 대개 KST 오전·오후이므로 KST 로 자른다) */
export function monthKey(now = new Date(), offsetMin = KST_OFFSET_MIN) {
  const t = new Date(now.getTime() + offsetMin * 60000);
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function isValidMonth(mk) {
  return typeof mk === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(mk);
}

/** 원천 순서와 무관한 무결성 digest. */
export function canonicalDigest(sources) {
  const lines = sources
    .map((s) => `${s.id}\t${s.sha256}`)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .join('\n');
  return sha256Hex(Buffer.from(lines, 'utf8'));
}

const globToRegExp = (pattern) =>
  new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);

/** 파일명 → id 본문. 'fred_CPILFESL.csv' → 'CPILFESL', 'macro-us.json' → 'macro-us'. */
export function baseName(name) {
  return String(name)
    .replace(/\.[A-Za-z0-9]+$/, '')
    .replace(/^(fred|ecos|kosis|macro)_/, (m) => (m === 'macro_' ? 'macro-' : ''));
}

/** 스냅숏 대상 파일 목록(정렬). 없는 디렉터리는 건너뛴다. */
export function listSourceFiles(root, specs = SOURCE_SPECS) {
  const out = [];
  for (const spec of specs) {
    if (spec.file) {
      const abs = path.join(root, spec.file);
      if (fs.existsSync(abs)) {
        out.push({ id: `${spec.idPrefix}${baseName(path.basename(spec.file))}`, kind: spec.kind, role: spec.role || 'source', sourcePath: spec.file, abs });
      }
      continue;
    }
    const dirAbs = path.join(root, spec.dir);
    if (!fs.existsSync(dirAbs)) continue;
    const re = globToRegExp(spec.pattern);
    for (const name of fs.readdirSync(dirAbs).sort()) {
      if (!re.test(name)) continue;
      out.push({
        id: `${spec.idPrefix}${baseName(name)}`,
        kind: spec.kind,
        role: spec.role || 'source',
        sourcePath: `${spec.dir}/${name}`,
        abs: path.join(dirAbs, name),
      });
    }
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** 원천 텍스트에서 관측 범위를 뽑는다(요약·지연 경보용, 계산에는 쓰지 않는다). */
export function describeSource(kind, text) {
  try {
    if (kind === 'fred_csv') {
      const lines = String(text).trim().split('\n');
      let first = null;
      let last = null;
      let count = 0;
      for (let i = 1; i < lines.length; i += 1) {
        const [d, v] = lines[i].split(',');
        if (!d || v == null || v === '' || v === '.') continue;
        if (!Number.isFinite(Number(v))) continue;
        if (!first) first = d.trim();
        last = d.trim();
        count += 1;
      }
      return { observations: count, firstObs: first, lastObs: last };
    }
    if (kind === 'ecos_json') {
      const json = JSON.parse(text);
      const body = json.StatisticSearch || json;
      const rows = Array.isArray(body.row) ? body.row : [];
      const times = rows.map((r) => String(r.TIME || '')).filter(Boolean).sort();
      const asDate = (t) => (t.length >= 8 ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}` : `${t.slice(0, 4)}-${t.slice(4, 6)}`);
      return {
        observations: rows.length,
        firstObs: times.length ? asDate(times[0]) : null,
        lastObs: times.length ? asDate(times[times.length - 1]) : null,
      };
    }
    if (kind === 'kosis_json') {
      const rows = Array.isArray(JSON.parse(text)) ? JSON.parse(text) : [];
      /* 근원은 이름으로 센다(QA 는 총지수). 2025=100 새 표는 항목 코드가 다를 수 있다. 이름이 없는 응답만 예전 코드로 센다. */
      const named = rows.filter((r) => String(r.C1_NM ?? '').replace(/\s/g, '') === CORE_NAME);
      const core = named.length ? named : rows.filter((r) => r.C1 === 'QA' && r.ITM_ID === 'T');
      const prds = [...new Set(core.map((r) => String(r.PRD_DE || '')).filter(Boolean))].sort();
      return {
        observations: prds.length,
        firstObs: prds.length ? `${prds[0].slice(0, 4)}-${prds[0].slice(4, 6)}` : null,
        lastObs: prds.length ? `${prds[prds.length - 1].slice(0, 4)}-${prds[prds.length - 1].slice(4, 6)}` : null,
      };
    }
    if (kind === 'fixture') {
      const d = JSON.parse(text);
      return { market: d.market || null, indicators: Array.isArray(d.indicators) ? d.indicators.length : null, collectedAt: d.snapshot?.collectedAt || null };
    }
    if (kind === 'derived') {
      const d = JSON.parse(text);
      return { builtAt: d.meta?.builtAt || null, usAsOf: d.us?.current?.asOf || null, krAsOf: d.kr?.current?.asOf || null };
    }
  } catch {
    return { parseError: true };
  }
  return {};
}

/** 'YYYY-MM' 과 'YYYY-MM-DD' 의 개월 차(뒤가 이르면 양수). */
export function monthsBehind(obsDate, monthK) {
  if (!obsDate || !isValidMonth(monthK)) return null;
  const [y, m] = obsDate.slice(0, 7).split('-').map(Number);
  const [sy, sm] = monthK.split('-').map(Number);
  return (sy - y) * 12 + (sm - m);
}

/** 스냅숏 경로들. attempt>1 이면 `YYYY-MM.r2.json` 처럼 별도 판. */
export function snapshotPaths(root, month, attempt = 1) {
  const suffix = attempt > 1 ? `.r${attempt}` : '';
  const manifestRel = `${SNAP_DIR}/${month}${suffix}.json`;
  const rawRel = `${SNAP_DIR}/raw/${month}${suffix}`;
  return {
    manifestRel,
    manifestAbs: path.join(root, manifestRel),
    rawRel,
    rawAbs: path.join(root, rawRel),
  };
}

/* ---------------- 캡처 ---------------- */

function writeRawOnce(abs, buf, meta) {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const gz = zlib.gzipSync(buf, { level: 9 });
  try {
    fs.writeFileSync(abs, gz, { flag: 'wx' });
    return 'written';
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    const existing = zlib.gunzipSync(fs.readFileSync(abs));
    if (sha256Hex(existing) === meta.sha256) return 'identical';
    return 'conflict';
  }
}

/**
 * 한 달 스냅숏을 만든다.
 * @returns {{status:'created'|'unchanged'|'refused'|'dry-run'|'error', manifestPath?:string, manifest?:object, reason?:string, problems?:string[]}}
 */
export function captureSnapshot({ root = ROOT, month = monthKey(), now = new Date(), dryRun = false, supersede = false, specs = SOURCE_SPECS } = {}) {
  if (!isValidMonth(month)) return { status: 'error', reason: `월 키가 잘못됐다: ${month} (YYYY-MM)` };
  const files = listSourceFiles(root, specs);
  if (!files.length) return { status: 'error', reason: '원천 파일이 하나도 없다(fixtures/ 또는 tools/.cache/cycle 확인)' };
  const hasFixture = files.some((f) => f.kind === 'fixture');
  if (!hasFixture) return { status: 'error', reason: 'fixtures/macro-*.json 이 없다 — 수동 10지표 스냅숏 없이는 스냅숏을 만들지 않는다' };

  const warnings = [];
  const sources = [];
  const missing = [];
  for (const f of files) {
    let buf;
    try {
      buf = fs.readFileSync(f.abs);
    } catch {
      missing.push(f.sourcePath);
      continue;
    }
    const sha256 = sha256Hex(buf);
    const info = describeSource(f.kind, buf.toString('utf8'));
    const lag = info.lastObs ? monthsBehind(info.lastObs, month) : null;
    if (lag != null && lag > 2 && f.kind !== 'fixture' && f.kind !== 'derived') {
      warnings.push(`${f.id}: 마지막 관측 ${info.lastObs} (기준월 ${month}보다 ${lag}개월 이전)`);
    }
    sources.push({
      id: f.id,
      kind: f.kind,
      role: f.role,
      sourcePath: f.sourcePath,
      bytes: buf.length,
      sha256,
      ...info,
      lagMonths: lag,
      _buf: buf,
    });
  }
  if (!sources.length) return { status: 'error', reason: '읽을 수 있는 원천 파일이 없다', missing };

  const digest = canonicalDigest(sources);
  const existingAttempt1 = snapshotPaths(root, month, 1);
  let attempt = 1;
  if (fs.existsSync(existingAttempt1.manifestAbs)) {
    const prev = JSON.parse(fs.readFileSync(existingAttempt1.manifestAbs, 'utf8'));
    if (prev?.integrity?.digest === digest) {
      return { status: 'unchanged', manifestPath: existingAttempt1.manifestRel, manifest: prev, month };
    }
    if (!supersede) {
      return {
        status: 'refused',
        reason:
          `${existingAttempt1.manifestRel} 이 이미 있고 내용이 다르다(digest ${prev?.integrity?.digest?.slice(0, 12)}… → ${digest.slice(0, 12)}…). ` +
          '공표 시점 스냅숏은 불변이므로 덮어쓰지 않는다. 새 판이 필요하면 --supersede (YYYY-MM.r2.json 으로 별도 보존).',
        month,
        existingDigest: prev?.integrity?.digest || null,
        newDigest: digest,
      };
    }
    attempt = 2;
    for (;;) {
      if (!fs.existsSync(snapshotPaths(root, month, attempt).manifestAbs)) break;
      attempt += 1;
    }
  }

  const paths = snapshotPaths(root, month, attempt);
  const manifest = {
    schema: SCHEMA,
    month,
    attempt,
    capturedAt: now.toISOString(),
    capturedAtLocal: formatKst(now),
    publicationBasis: {
      kind: 'monthly-first-release',
      dataCutoff: now.toISOString(),
      rule:
        '이 파일은 캡처 시점에 받아 둔 원천 응답 그대로다. 이후 원천이 개정돼도 이 파일은 바꾸지 않는다. ' +
        '판정 재현은 이 스냅숏의 값만 쓴다(뒤에 개정된 값으로 과거 판정을 다시 쓰지 않는다).',
    },
    repoHead: gitHead(root),
    counts: { sources: sources.length, warnings: warnings.length, missing: missing.length },
    warnings,
    missing,
    sources: sources.map(({ _buf, ...s }) => ({ ...s, storedPath: `${paths.rawRel}/${rawName(s.id)}.gz` })),
    integrity: {
      algorithm: 'sha256',
      scope: 'source bytes (gzip 해제 후)',
      digest,
      digestRule: "sha256 of sorted lines 'id<TAB>sha256'",
      rawDir: paths.rawRel,
    },
  };

  if (dryRun) {
    return { status: 'dry-run', manifestPath: paths.manifestRel, manifest, month, warnings };
  }

  const conflicts = [];
  for (const s of sources) {
    const res = writeRawOnce(path.join(paths.rawAbs, `${rawName(s.id)}.gz`), s._buf, s);
    if (res === 'conflict') conflicts.push(s.id);
  }
  if (conflicts.length) {
    return { status: 'refused', reason: `raw 사본이 이미 있고 내용이 다르다: ${conflicts.join(', ')}`, month, conflicts };
  }

  fs.mkdirSync(path.dirname(paths.manifestAbs), { recursive: true });
  const tmp = `${paths.manifestAbs}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(manifest, null, 2)}\n`);
  fs.renameSync(tmp, paths.manifestAbs);
  return { status: 'created', manifestPath: paths.manifestRel, manifest, month, warnings };
}

const rawName = (id) => id.replace(/[^A-Za-z0-9._-]+/g, '_');

function formatKst(date) {
  const t = new Date(date.getTime() + KST_OFFSET_MIN * 60000);
  return `${t.toISOString().slice(0, 10)} ${t.toISOString().slice(11, 16)} KST`;
}

function gitHead(root) {
  try {
    return String(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' })).trim() || null;
  } catch {
    return null;
  }
}

/* ---------------- 검증 ---------------- */

export function listSnapshots(root = ROOT) {
  const dir = path.join(root, SNAP_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /^\d{4}-\d{2}(\.r\d+)?\.json$/.test(f))
    .sort()
    .map((f) => ({ file: `${SNAP_DIR}/${f}`, month: f.slice(0, 7), attempt: /\.r(\d+)\.json$/.test(f) ? Number(f.match(/\.r(\d+)\.json$/)[1]) : 1 }));
}

/** 스냅숏 하나를 검증: raw 해시·digest·누락 파일. */
export function verifySnapshot(root = ROOT, manifestRel) {
  const problems = [];
  const abs = path.join(root, manifestRel);
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch (e) {
    return { ok: false, file: manifestRel, problems: [`manifest 를 읽을 수 없다: ${e.message}`] };
  }
  if (manifest.schema !== SCHEMA) problems.push(`schema 불일치: ${manifest.schema}`);
  const seen = [];
  for (const s of manifest.sources || []) {
    const rawAbs = path.join(root, s.storedPath);
    if (!fs.existsSync(rawAbs)) {
      problems.push(`${s.id}: raw 파일 없음 (${s.storedPath})`);
      continue;
    }
    let buf;
    try {
      buf = zlib.gunzipSync(fs.readFileSync(rawAbs));
    } catch (e) {
      problems.push(`${s.id}: gzip 해제 실패 (${e.message})`);
      continue;
    }
    const hash = sha256Hex(buf);
    if (hash !== s.sha256) problems.push(`${s.id}: sha256 불일치 (기록 ${s.sha256.slice(0, 12)}… / 실제 ${hash.slice(0, 12)}…)`);
    else seen.push({ id: s.id, sha256: s.sha256 });
  }
  if (seen.length === (manifest.sources || []).length) {
    const digest = canonicalDigest(seen);
    if (digest !== manifest.integrity?.digest) {
      problems.push(`manifest digest 불일치 (기록 ${String(manifest.integrity?.digest).slice(0, 12)}… / 실제 ${digest.slice(0, 12)}…)`);
    }
  }
  return { ok: problems.length === 0, file: manifestRel, month: manifest.month, problems };
}

/* ---------------- CLI ---------------- */

export function main(argv = process.argv.slice(2)) {
  const arg = (name) => {
    const hit = argv.find((a) => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : null;
  };
  const has = (name) => argv.includes(`--${name}`);
  const root = arg('root') ? path.resolve(arg('root')) : ROOT;

  if (has('list')) {
    const items = listSnapshots(root);
    if (!items.length) {
      console.log('스냅숏 없음');
      return 0;
    }
    for (const it of items) console.log(`${it.file}  (${it.month}${it.attempt > 1 ? ` · 판 ${it.attempt}` : ''})`);
    return 0;
  }

  if (has('verify')) {
    const targets = arg('month') ? listSnapshots(root).filter((s) => s.month === arg('month')) : listSnapshots(root);
    if (!targets.length) {
      console.log('검증할 스냅숏이 없다');
      return 0;
    }
    let bad = 0;
    for (const t of targets) {
      const r = verifySnapshot(root, t.file);
      if (r.ok) console.log(`OK   ${r.file} (${(verifyCount(root, t.file) ?? '?')}개 원천)`);
      else {
        bad += 1;
        console.log(`FAIL ${r.file}`);
        for (const p of r.problems) console.log(`     · ${p}`);
      }
    }
    return bad ? 1 : 0;
  }

  const month = arg('month') || monthKey();
  const res = captureSnapshot({ root, month, dryRun: has('dry-run'), supersede: has('supersede') });
  if (res.status === 'created') {
    console.log(`스냅숏 생성: ${res.manifestPath} (원천 ${res.manifest.counts.sources}개, digest ${res.manifest.integrity.digest.slice(0, 12)}…)`);
    for (const w of res.warnings) console.log(`  경고 · ${w}`);
    for (const m of res.manifest.missing) console.log(`  누락 · ${m}`);
    return 0;
  }
  if (res.status === 'unchanged') {
    console.log(`이미 같은 내용의 스냅숏이 있다: ${res.manifestPath} — 아무것도 쓰지 않았다`);
    return 0;
  }
  if (res.status === 'dry-run') {
    console.log(`[dry-run] ${res.manifestPath} 를 만들었을 것이다 (원천 ${res.manifest.counts.sources}개, digest ${res.manifest.integrity.digest.slice(0, 12)}…)`);
    for (const w of res.warnings) console.log(`  경고 · ${w}`);
    return 0;
  }
  if (res.status === 'refused') {
    console.error(`거부: ${res.reason}`);
    return 2;
  }
  console.error(`오류: ${res.reason || '알 수 없음'}`);
  for (const p of res.problems || []) console.error(`  · ${p}`);
  return 1;
}

function verifyCount(root, manifestRel) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(root, manifestRel), 'utf8'));
    return (m.sources || []).length;
  } catch {
    return null;
  }
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) process.exit(main());
