#!/usr/bin/env node
/**
 * tools/p0_preflight.mjs — '자동 실행 전 조건' 증빙 생성기 (로드맵 90 0단계 P0).
 *
 * 왜 필요한가
 *  - 실제 원장(36R·39R)에 쓰기 전에 **그 코드 커밋에서 P0 회귀·변경 금지 테스트가 통과했는지**와
 *    **어떤 데이터 스냅숏으로 판정하는지**를 대조해야 한다. 증빙이 없으면 기록기는 아무것도 쓰지 않는다.
 *
 * 하는 일
 *  1) P0 테스트 파일들을 실행하고(TAP 요약 파싱) 파일별 총계·통과·실패를 모은다.
 *  2) `data/backtest.json` 의 SHA-256·builtAt, 코드 커밋(HEAD), 도구 버전(node)을 기록한다.
 *  3) `data/roadmap-90-p0-evidence.json` 에 남긴다(기본). 실패가 하나라도 있으면 `passed:false`.
 *
 * 사용
 *   node tools/p0_preflight.mjs                     # 기본 파일: tests/roadmap90-step0.test.js
 *   node tools/p0_preflight.mjs --files=tests/roadmap90-step0.test.js,tests/round40-p0.test.js
 *   node tools/p0_preflight.mjs --out=<경로> --o0-approved --approved-by=<이름>
 *   node tools/p0_preflight.mjs --print             # 파일 없이 결과만 출력
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const DEFAULT_FILES = ['tests/roadmap90-step0.test.js'];
/** 증빙이 묶는 '코드' — 이 파일들이 바뀌면 증빙은 낡은 것이다(P0 규칙을 구현한 파일). */
export const CODE_FILES = [
  'tests/roadmap90-step0.test.js',
  'tools/lib/month-end.mjs',
  'tools/lib/market-calendar.mjs',
  'tools/lib/ledger-gate.mjs',
  'tools/lib/ledger-input-freeze.mjs',
  'tools/lib/shadow-simulate.mjs',
  'tools/record_shadow_month.mjs',
  'tools/r36_shadow_log.mjs',
  'tools/r39_kr_c1_shadow_log.mjs',
  'tools/build_cycle.mjs',
  'tools/build_backtest.mjs',
  'engine/cycle.js',
  /* 2026-12-27(A5) — 봉인 범위에 빠져 있던 전략 정의·필터·계좌 픽스처와 P0-A3(빈 국면 거부)를 구현한 엔진 파일. */
  'engine/backtest.js',
  'engine/portfolio.js',
  'engine/filters.js',
  'fixtures/accounts.json',
  'data/market-calendars.json',
];
export const DEFAULT_OUT = 'data/roadmap-90-p0-evidence.json';

const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

function gitHead(root) {
  try {
    const r = spawnSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
    return r.status === 0 ? r.stdout.trim() : null;
  } catch {
    return null;
  }
}

/** TAP 출력에서 파일별 요약을 읽는다. */
export function parseTap(raw) {
  const text = String(raw ?? '');
  const num = (re) => {
    const m = re.exec(text);
    return m ? Number(m[1]) : null;
  };
  const total = num(/^# tests (\d+)$/m);
  const pass = num(/^# pass (\d+)$/m);
  const fail = num(/^# fail (\d+)$/m);
  const failedSubtests = [...text.matchAll(/^not ok \d+ - (.+)$/gm)].map((m) => m[1]);
  return { total, pass, fail, failedSubtests };
}

/**
 * P0 증빙을 만든다(파일 쓰기). 테스트 실행이 실패해도 증빙에 실패를 남긴다(그 증빙으로는 기록 불가).
 */
export function buildEvidence({
  root = ROOT,
  files = DEFAULT_FILES,
  out = DEFAULT_OUT,
  approveO0 = false,
  approvedBy = null,
  nodeBin = process.execPath,
  run = true,
  write = true,
  extra = {},
} = {}) {
  const results = [];
  for (const f of files) {
    const abs = path.join(root, f);
    if (!fs.existsSync(abs)) {
      results.push({ file: f, total: 0, pass: 0, fail: 1, missing: true, failedSubtests: ['파일 없음'] });
      continue;
    }
    if (!run) continue;
    const r = spawnSync(nodeBin, ['--test', abs], { cwd: root, encoding: 'utf8', timeout: 600000 });
    const tap = parseTap(`${r.stdout ?? ''}\n${r.stderr ?? ''}`);
    const fail = tap.fail ?? (r.status === 0 ? 0 : 1);
    results.push({ file: f, total: tap.total ?? 0, pass: tap.pass ?? 0, fail, failedSubtests: tap.failedSubtests ?? [] });
  }
  const dataPath = path.join(root, 'data', 'backtest.json');
  const data = fs.existsSync(dataPath)
    ? { file: 'data/backtest.json', sha256: sha256(dataPath), builtAt: JSON.parse(fs.readFileSync(dataPath, 'utf8')).meta?.builtAt ?? null }
    : { file: 'data/backtest.json', sha256: null, builtAt: null };
  const calendarPath = path.join(root, 'data', 'market-calendars.json');
  const evidence = {
    kind: 'roadmap-90-p0-evidence',
    version: 1,
    generatedAt: new Date().toISOString(),
    passed: results.length > 0 && results.every((r) => Number(r.fail) === 0 && Number(r.total) > 0),
    codeCommit: gitHead(root),
    tools: { node: process.version, platform: process.platform },
    data,
    code: {
      files: Object.fromEntries(
        CODE_FILES.filter((f) => fs.existsSync(path.join(root, f))).map((f) => [f, sha256(path.join(root, f))]),
      ),
      note: 'P0 규칙을 구현한 파일 해시 — 하나라도 바뀌면 이 증빙은 낡은 것이므로 기록기가 거부한다.',
    },
    calendar: fs.existsSync(calendarPath)
      ? { file: 'data/market-calendars.json', sha256: sha256(calendarPath), version: JSON.parse(fs.readFileSync(calendarPath, 'utf8')).version ?? null }
      : null,
    tests: results,
    o0Approved: Boolean(approveO0),
    o0ApprovedBy: approvedBy,
    rule:
      '이 증빙은 P0 회귀·변경 금지 테스트 통과와 데이터 스냅숏을 묶는다. 기록기는 이 파일의 passed·data.sha256·codeCommit 을 현재 값과 대조하고, 실제 O0 기록은 별도 승인(o0Approved 또는 --approve-o0)이 있어야 한다.',
    ...extra,
  };
  if (write && out) {
    const p = path.isAbsolute(out) ? out : path.join(root, out);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, `${JSON.stringify(evidence, null, 1)}\n`);
    evidence.writtenTo = path.relative(root, p);
  }
  return evidence;
}

function main() {
  const args = process.argv.slice(2);
  const getArg = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
  const files = (getArg('files') ?? DEFAULT_FILES.join(',')).split(',').map((s) => s.trim()).filter(Boolean);
  const out = getArg('out') ?? DEFAULT_OUT;
  const ev = buildEvidence({
    files,
    out: args.includes('--print') ? null : out,
    approveO0: args.includes('--o0-approved'),
    approvedBy: getArg('approved-by'),
  });
  console.log(JSON.stringify({ passed: ev.passed, codeCommit: ev.codeCommit, data: ev.data, tests: ev.tests }, null, 1));
  if (ev.writtenTo) console.log(`wrote ${ev.writtenTo}`);
  process.exit(ev.passed ? 0 : 1);
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) main();
