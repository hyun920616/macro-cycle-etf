/**
 * tools/lib/ledger-gate.mjs — 실제 원장(36R·39R) 쓰기 단일 게이트 (v34 재검수 P0-1)
 *
 * 왜 필요한가
 *  - 36R·39R 원장은 사전 등록된 전진 섀도우 기록이다. 여기에 한 번 잘못 쓴 값은 되돌릴 수 없고,
 *    이후 36/48/60개월 판정 전체가 오염된다. 그런데 상위 실행기(`record_shadow_month.mjs`)에는
 *    P0 증빙·O0 승인 게이트가 있었지만 **하위 기록기(`r36_shadow_log.mjs`·`r39_kr_c1_shadow_log.mjs`)를
 *    직접 실행하거나 그 갱신 함수를 import 해 호출하면** 게이트를 지나지 않고 실제 원장에 쓸 수 있었다.
 *
 * 이 모듈이 하는 일
 *  - `openLedgerGate()` 로 **한 실행 안에서** 실제 원장 쓰기 권한을 연다. 열기 전에
 *    ① 대상 경로가 이 저장소의 실제 원장인지 ② P0 증빙(`data/roadmap-90-p0-evidence.json`)이
 *    이 데이터 스냅숏·코드와 맞는지 ③ O0(첫 앵커) 기록이면 승인(`--approve-o0` 또는 증빙 `o0Approved`)이
 *    있는지를 확인한다. 하나라도 빠지면 열리지 않고, 하위 기록기의 모든 쓰기는 예외로 막힌다.
 *  - 모의·드라이런(`mode: 'mock'|'dry-run'`)은 실제 원장 경로에 쓸 수 없다(임시 경로만 허용).
 *  - 실제 원장은 `<원장>.next`(원자적 확정용 사본)까지만 허용한다. 최종 `rename` 은 상위 실행기가 한다.
 *
 * 쓰는 곳
 *  - `tools/r36_shadow_log.mjs` · `tools/r39_kr_c1_shadow_log.mjs` 의 모든 원장 쓰기 직전 `assertLedgerWrite`
 *  - `tools/record_shadow_month.mjs` 가 게이트를 열고 닫는다(유일한 정상 경로).
 *
 * 이 게이트를 통과하는 정상 경로는 하나다:
 *   node tools/p0_preflight.mjs  →  node tools/record_shadow_month.mjs --real --p0-evidence=... [--approve-o0]
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CODE_FILES } from './p0-code-files.mjs';

export const ROOT = path.resolve(import.meta.dirname, '..', '..');
export const REAL_LEDGER_REL_PATHS = ['data/r36-shadow-log.json', 'data/r39-kr-c1-shadow-log.json'];
export const DEFAULT_EVIDENCE_REL_PATH = 'data/roadmap-90-p0-evidence.json';

const sha256File = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

/** 이 저장소의 실제 원장 경로인가(심볼릭 링크·상대경로 차이를 흡수). */
export function realLedgerPath(absPath) {
  const resolved = path.resolve(absPath);
  for (const rel of REAL_LEDGER_REL_PATHS) {
    if (resolved === path.resolve(ROOT, rel)) return rel;
  }
  return null;
}

export class LedgerWriteBlocked extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'LedgerWriteBlocked';
    this.code = 'LEDGER_WRITE_BLOCKED';
    this.details = details;
  }
}

const GATE = {
  open: false,
  mode: null,
  ledger: null,
  allowed: [],
  evidence: null,
  approvedO0: false,
  purpose: null,
  openedAt: null,
};

export function gateStatus() {
  return { open: GATE.open, mode: GATE.mode, ledger: GATE.ledger, allowed: [...GATE.allowed], purpose: GATE.purpose, openedAt: GATE.openedAt, approvedO0: GATE.approvedO0 };
}

/**
 * P0 증빙 검증 — 실제 원장 쓰기 전 조건.
 *  - 증빙이 없거나, 실패 표시이거나, 0단계 테스트 결과가 없거나, 데이터 SHA-256 이 다르거나,
 *    증빙 이후 P0 구현 파일이 바뀌었으면 통과하지 못한다.
 *  - O0(첫 앵커) 기록은 별도 승인이 필요하다(증빙 `o0Approved` 또는 실행 인자 `--approve-o0`).
 */
export function verifyP0Evidence({ file = null, dataPath = null, dataSha256 = null, currentCommit = null, root = ROOT, requireO0 = false, approveO0 = false } = {}) {
  const errors = [];
  const warnings = [];
  const p = file ?? path.join(root, DEFAULT_EVIDENCE_REL_PATH);
  if (!fs.existsSync(p)) {
    return { ok: false, evidence: null, errors: [`P0 검증 증빙이 없다(${path.relative(root, p)}) — node tools/p0_preflight.mjs 로 먼저 만든다`], warnings };
  }
  let ev;
  try {
    ev = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    return { ok: false, evidence: null, errors: [`P0 증빙 파일 형식 오류: ${e.message}`], warnings };
  }
  if (ev.kind !== 'roadmap-90-p0-evidence') errors.push(`P0 증빙 종류 불일치: ${ev.kind}`);
  if (ev.passed !== true) errors.push('P0 증빙: 회귀·변경 금지 검증이 통과 표시가 아니다');
  if (!Array.isArray(ev.tests) || !ev.tests.length) errors.push('P0 증빙: 테스트 결과가 없다');
  else {
    const failed = ev.tests.filter((t) => Number(t.fail) > 0);
    if (failed.length) errors.push(`P0 증빙: 실패한 테스트 파일 ${failed.map((t) => `${t.file}(${t.fail})`).join(', ')}`);
    if (!ev.tests.some((t) => /roadmap-?90/.test(String(t.file)) && Number(t.total) > 0)) {
      errors.push('P0 증빙: 0단계 필수 테스트(tests/roadmap90-step0.test.js) 결과가 계약에 없다 — 승인 증빙으로 쓸 수 없다');
    }
  }
  const want = ev.data?.sha256 ?? null;
  if (dataPath || dataSha256) {
    if (!want) errors.push('P0 증빙: 데이터 스냅숏 SHA-256 이 없다');
    else {
      const now = dataSha256 ?? (fs.existsSync(dataPath) ? sha256File(dataPath) : null);
      if (now !== want) errors.push(`데이터 스냅숏 불일치: 증빙 ${String(want).slice(0, 12)}… ≠ 현재 ${String(now).slice(0, 12)}… — 증빙을 다시 만들어야 한다`);
    }
  }
  /* 코드 결속 — P0 규칙을 구현한 파일 해시가 그대로여야 한다(커밋 번호보다 강한 결속). */
  const evFiles = ev.code?.files ?? null;
  if (evFiles && Object.keys(evFiles).length) {
    const stale = [];
    for (const [rel, want] of Object.entries(evFiles)) {
      const p2 = path.join(root, rel);
      if (!fs.existsSync(p2)) stale.push(`${rel}(없음)`);
      else if (sha256File(p2) !== want) stale.push(rel);
    }
    if (stale.length) errors.push(`P0 코드가 증빙 이후 바뀌었다: ${stale.join(', ')} — node tools/p0_preflight.mjs 로 다시 검증한다`);
    /* 옛 목록으로 만든 증빙 — 계산 코드가 빠져 있으면 '바뀌지 않았다'는 말을 할 수 없다. */
    const absent = CODE_FILES.filter((rel) => !(rel in evFiles) && fs.existsSync(path.join(root, rel)));
    if (absent.length) errors.push(`P0 증빙이 묶지 않은 코드가 있다: ${absent.join(', ')} — node tools/p0_preflight.mjs 로 다시 만든다`);
  } else {
    warnings.push('P0 증빙에 코드 파일 해시가 없다 — 테스트·데이터 해시로만 묶였다');
  }
  if (currentCommit && ev.codeCommit && ev.codeCommit !== currentCommit) {
    warnings.push(`증빙을 만든 커밋(${String(ev.codeCommit).slice(0, 7)})과 현재 커밋(${String(currentCommit).slice(0, 7)})이 다르다 — 코드 해시가 같으면 기록은 가능하다`);
  }
  if (requireO0 && !approveO0 && ev.o0Approved !== true) {
    errors.push('실제 O0(첫 앵커) 기록은 별도 승인이 필요하다 — --approve-o0(또는 증빙 o0Approved:true) 없이는 기록하지 않는다');
  }
  return { ok: errors.length === 0, evidence: ev, errors, warnings };
}

/**
 * 게이트 열기.
 * @param {object} o
 * @param {string} o.ledgerPath 실제로 쓰려는 원장 경로(또는 모의 경로)
 * @param {'real'|'mock'|'dry-run'} o.mode
 * @param {string} [o.root] 저장소 루트(테스트 주입)
 * @param {string} [o.evidenceFile] P0 증빙 경로
 * @param {string} [o.dataPath] 데이터 스냅숏 경로
 * @param {boolean} [o.approveO0]
 * @param {boolean} [o.requireO0]
 * @param {string} [o.purpose]
 */
export function openLedgerGate({ ledgerPath, mode = 'real', root = ROOT, evidenceFile = null, dataPath = null, approveO0 = false, requireO0 = false, purpose = null } = {}) {
  const resolved = path.resolve(ledgerPath);
  if (mode === 'real') {
    const rel = realLedgerPath(resolved);
    if (!rel) {
      throw new LedgerWriteBlocked(`게이트: 실제 기록 모드인데 대상이 이 저장소의 실제 원장이 아니다 — ${resolved}`, { ledgerPath: resolved });
    }
    const data = dataPath ?? path.join(root, 'data', 'backtest.json');
    const ev = verifyP0Evidence({ file: evidenceFile, dataPath: data, root, requireO0, approveO0 });
    if (!ev.ok) {
      throw new LedgerWriteBlocked(`게이트: P0 검증을 통과하지 못해 실제 원장에 쓰지 않는다 — ${ev.errors.join(' / ')}`, { errors: ev.errors, ledgerPath: resolved });
    }
    GATE.open = true;
    GATE.mode = mode;
    GATE.ledger = resolved;
    GATE.allowed = [resolved, `${resolved}.next`];
    GATE.evidence = ev.evidence;
    GATE.approvedO0 = Boolean(approveO0 || ev.evidence?.o0Approved === true);
    GATE.purpose = purpose;
    GATE.openedAt = new Date().toISOString();
    return gateStatus();
  }
  /* 모의·드라이런 — 실제 원장 경로에는 절대 쓸 수 없다. */
  if (realLedgerPath(resolved)) {
    throw new LedgerWriteBlocked(`게이트: ${mode} 모드에서 실제 원장 경로에 쓰려 했다 — ${resolved}`, { ledgerPath: resolved });
  }
  GATE.open = true;
  GATE.mode = mode;
  GATE.ledger = resolved;
  GATE.allowed = [resolved, `${resolved}.next`];
  GATE.evidence = null;
  GATE.approvedO0 = false;
  GATE.purpose = purpose;
  GATE.openedAt = new Date().toISOString();
  return gateStatus();
}

/** 원장 쓰기 직전 호출 — 게이트가 열려 있지 않거나 대상이 허용 목록에 없으면 던진다. */
export function assertLedgerWrite(targetPath, { what = 'ledger' } = {}) {
  const resolved = path.resolve(targetPath);
  if (!GATE.open) {
    throw new LedgerWriteBlocked(
      `게이트: 원장 쓰기가 승인되지 않았다(${what}) — 실제 원장은 node tools/record_shadow_month.mjs --real --p0-evidence=... [--approve-o0] 경로로만 쓸 수 있다`,
      { target: resolved },
    );
  }
  if (!GATE.allowed.includes(resolved)) {
    throw new LedgerWriteBlocked(`게이트: 이 실행에서 허용되지 않은 원장 경로다(${what}) — ${resolved}`, { target: resolved, allowed: [...GATE.allowed] });
  }
  return true;
}

export function closeLedgerGate() {
  const prev = gateStatus();
  GATE.open = false;
  GATE.mode = null;
  GATE.ledger = null;
  GATE.allowed = [];
  GATE.evidence = null;
  GATE.approvedO0 = false;
  GATE.purpose = null;
  GATE.openedAt = null;
  return prev;
}

/** 하위 기록기가 쓰기 직전에 부르는 헬퍼 — 파일을 쓰고, 게이트를 통과하지 못하면 아무것도 쓰지 않는다. */
export function writeLedgerFile(file, text, opts = {}) {
  assertLedgerWrite(file, opts);
  fs.writeFileSync(file, text);
}
