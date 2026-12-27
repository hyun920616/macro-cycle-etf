/**
 * tests/ledger-append-only.mjs — 전진 섀도우 원장(36R · 39R C1)의 '추가만 됐는가(append-only)' 검사.
 *
 * 배경(2026-12-27 · Opus 5.6 평가 P0-A2):
 *  - 36R·39R 원장은 지금까지 '관측 0건 · anchor null · 파일 전체 SHA-256 고정'으로 잠겨 있었다.
 *  - 그래서 O0 를 봉인하는 순간 그 시험 17건이 실패하고, 실패한 시험이 P0 증빙에 들어가
 *    이후 O1 기록까지 막히는 구조였다.
 *  - 이제 봉인 전 상태(2026-12-27)는 tests/fixtures/ledger-baseline.json 에 사본으로 보존하고,
 *    라이브 원장은 그 기준선과 비교해 **과거 행이 하나도 바뀌지 않았고 새 행만 뒤에 붙었는지**를 검사한다.
 *    기준선과 바이트까지 같으면(아직 봉인 전) 그대로 통과한다.
 *
 * 검사 항목
 *  ① 고정 설정 블록(사전 등록·문턱·씨드·기준선 정의 등) 불변
 *  ② 기준선의 observations·ledger·evaluations·changeLog 행은 그대로 접두부(삭제·변조 금지)
 *  ③ 새 관측 — 날짜 오름차순, 월 중복 없음, O번호 = 앵커 월(2026-12) 기준 달력 월 차이,
 *     observationCount = O1.. 개수, anchor 가 있으면 2026-12 의 마지막 거래일이고 O0 관측이 있어야 한다.
 *  봉인 뒤에 늘어나는 값(anchor·observationCount·status·updatedAt·inputFreeze·baseline.dataBuiltAt 등)은 허용한다.
 *  ④ 기록기와 같은 검사(validateLedgerTransition)와 입력 동결본 — 월 빈칸 없음 · 동결 끝 = 마지막 관측 · 본문 해시 일치
 *  ⑤ 커밋 이력 — 원장을 바꾼 커밋마다 바로 앞 판의 '연장'이어야 한다.
 *     기준선은 관측 0건이라 ②만으로는 **봉인 뒤에 쌓인 관측**을 나중에 고쳐도 잡히지 않는다. ⑤가 그것을 잡는다.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { validateLedgerTransition } from '../tools/record_shadow_month.mjs';
import { verifyFreezeIntegrity, verifyFreezeUnchanged } from '../tools/lib/ledger-input-freeze.mjs';

export const ROOT = path.resolve(import.meta.dirname, '..');
const BASELINE_PATH = path.join(ROOT, 'tests', 'fixtures', 'ledger-baseline.json');
export const LEDGER_BASELINE = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
/** 기준선이 담은 파일별 SHA-256 (r36-shadow-log · r39-kr-c1-shadow-log · r39-kr-c1-shadow-baseline · r36-l0-band). */
export const BASELINE_HASHES = LEDGER_BASELINE.hashes;
/** 기준선 사본을 가진 '성장하는' 원장 2개. */
export const LEDGER_FILES = Object.keys(LEDGER_BASELINE.ledgers);

/* 기준선에서 절대 바뀌면 안 되는 설정 블록. */
const IMMUTABLE_BLOCKS = [
  'kind', 'version', 'schemaRevision', 'ledgerId', 'createdAt',
  'preregistration', 'comparison', 'thresholds', 'c1', 'separation', 'dataSource',
  'parameters', 'execution', 'dataProvenance', 'operationalStatus',
];
const ARRAYS = ['observations', 'ledger', 'evaluations', 'heldAttempts', 'changeLog'];

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const deepEq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const readLedger = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
export const ledgerSha = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');

/** 원장이 기준선과 같거나(봉인 전) 기준선의 과거 행을 그대로 두고 새 행만 붙였는지(봉인 뒤) 오류 목록. */
export function ledgerAppendOnlyErrors(rel) {
  const errors = [];
  const base = LEDGER_BASELINE.ledgers[rel];
  if (!base) return [`기준선에 없는 원장: ${rel}`];
  const cur = readLedger(rel);
  if (deepEq(cur, base)) return errors; /* 아직 봉인 전 — 기준선과 바이트가 같다 */
  if (!cur || typeof cur !== 'object') return ['원장 JSON 이 객체가 아니다'];

  for (const k of IMMUTABLE_BLOCKS) {
    if (base[k] === undefined) continue;
    if (!deepEq(base[k], cur[k])) errors.push(`고정 블록 변조: ${k}`);
  }
  for (const k of ARRAYS) {
    const b = Array.isArray(base[k]) ? base[k] : [];
    const c = Array.isArray(cur[k]) ? cur[k] : [];
    if (b.length > c.length) {
      errors.push(`${k} 행 삭제: 기준선 ${b.length}행 → 현재 ${c.length}행`);
      continue;
    }
    for (let i = 0; i < b.length; i += 1) {
      if (!deepEq(b[i], c[i])) {
        errors.push(`${k}[${i}] 과거 행 변조`);
        break;
      }
    }
  }

  const obs = (Array.isArray(cur.observations) ? cur.observations : []).filter((o) => !o.held);
  const months = obs.map((o) => o.month || String(o.date || '').slice(0, 7));
  for (let i = 0; i < obs.length; i += 1) {
    const o = obs[i];
    const mk = months[i];
    if (!/^\d{4}-\d{2}$/.test(mk)) {
      errors.push(`관측 ${i} 월 키 이상: ${mk}`);
      continue;
    }
    if (i > 0 && !(String(o.date) > String(obs[i - 1].date))) errors.push(`관측 날짜 순서 위반: ${obs[i - 1].date} → ${o.date}`);
    if (i > 0 && mk === months[i - 1]) errors.push(`관측 월 중복: ${mk}`);
    const [y, m] = mk.split('-').map(Number);
    const want = (y - 2026) * 12 + (m - 12);
    if (o.observation != null && Number(o.observation) !== want) errors.push(`O번호 불일치: ${mk} O${o.observation} ≠ O${want}`);
    if (i > 0 && o.observation != null && Number(o.observation) !== Number(obs[i - 1].observation ?? 0) + 1) {
      errors.push(`O번호 연속성 위반: ${obs[i - 1].observation} → ${o.observation}`);
    }
  }
  const expectedCount = obs.filter((o) => Number(o.observation ?? 0) > 0).length;
  if (cur.observationCount != null && Number(cur.observationCount) !== expectedCount) {
    errors.push(`observationCount ${cur.observationCount} ≠ 관측(O1..) ${expectedCount}`);
  }
  const anchorDate = cur.anchor && (cur.anchor.date || cur.anchor.month);
  if (anchorDate) {
    if (String(anchorDate).slice(0, 7) !== '2026-12') errors.push(`앵커가 2026-12 가 아니다: ${anchorDate}`);
    if (!obs.some((o) => o.date === anchorDate && Number(o.observation ?? 0) === 0)) errors.push(`앵커 ${anchorDate} 에 해당하는 O0 관측이 없다`);
  } else if (obs.length) {
    errors.push('관측이 있는데 anchor 가 없다');
  }
  errors.push(...verifySealedLedger(rel, cur));
  return errors;
}

/** node:assert 의 assert 로 원장 append-only 를 검사한다. */
export function assertLedgerAppendOnly(assert, rel) {
  assert.deepEqual(ledgerAppendOnlyErrors(rel), [], `${rel} — 봉인 뒤에는 과거 행 불변 + 새 행 추가만 허용`);
}

/** 봉인 전(기준선 그대로)인가. */
export function ledgerIsUnchanged(rel) {
  return ledgerSha(rel) === BASELINE_HASHES[rel];
}

export const LEDGER_SPECS = {
  'data/r36-shadow-log.json': { ledgerId: 'r36-shadow-log', anchorDate: '2026-12-31', anchorMarket: 'XNYS' },
  'data/r39-kr-c1-shadow-log.json': { ledgerId: '38R-kr-c1-shadow', anchorDate: '2026-12-30', anchorMarket: 'XKRX' },
};

/** 앞 판 → 뒤 판이 '연장'인지. */
export function verifyExtension(rel, before, after) {
  const spec = LEDGER_SPECS[rel];
  const v = validateLedgerTransition({ ledgerId: spec.ledgerId, before, after, anchorExpected: spec.anchorDate, anchorMarket: spec.anchorMarket });
  const errors = [...v.errors];
  if (before?.inputFreeze || after?.inputFreeze) {
    const f = verifyFreezeUnchanged({ before: before?.inputFreeze ?? null, after: after?.inputFreeze ?? null });
    if (!f.ok) errors.push(f.note);
  }
  return errors;
}

/** 봉인된 원장 한 판의 내부 일관성 — 앵커 = 달력 마지막 세션 · 관측 = 원장 행 · 동결본이 마지막 관측까지 온전. */
export function verifySealedLedger(rel, log) {
  const spec = LEDGER_SPECS[rel];
  const errors = verifyExtension(rel, LEDGER_BASELINE.ledgers[rel], log);
  if (!log.anchor) return errors;
  const obs = (log.observations ?? []).filter((o) => !o.held);
  if (log.anchor.date !== spec.anchorDate) errors.push(`앵커 ${log.anchor.date} ≠ ${spec.anchorMarket} 마지막 세션 ${spec.anchorDate}`);
  if ((log.ledger ?? []).length !== obs.length) errors.push(`관측 ${obs.length}건인데 원장 행은 ${(log.ledger ?? []).length}건이다`);
  const fz = verifyFreezeIntegrity(log.inputFreeze ?? null);
  if (!log.inputFreeze) errors.push('봉인된 원장에 입력 동결본이 없다');
  else if (!fz.ok) errors.push(fz.note);
  else if (log.inputFreeze.asOfDate !== obs.at(-1)?.date) errors.push(`동결 끝 ${log.inputFreeze.asOfDate} ≠ 마지막 관측 ${obs.at(-1)?.date}`);
  return errors;
}

const git = (args) => {
  try {
    return execFileSync('git', args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 });
  } catch {
    return null;
  }
};

/** 커밋 이력 검사 — 봉인 전 판부터 지금까지 모든 판이 바로 앞 판의 연장인지 본다. */
export function verifyLedgerHistory(rel) {
  const out = git(['log', '--format=%H', '--', rel]);
  if (!out) return { checked: 0, skipped: 'git 이력 없음', errors: [] };
  const versions = [];
  let foundBase = false;
  for (const c of out.toString('utf8').split('\n').filter(Boolean)) {
    const b = git(['show', `${c}:${rel}`]);
    if (!b) break;
    versions.unshift({ c, b });
    if (sha256(b) === BASELINE_HASHES[rel]) { foundBase = true; break; }
  }
  if (!foundBase) return { checked: 0, skipped: '봉인 전 판까지 이력이 닿지 않는다(얕은 복제)', errors: [] };
  const now = fs.readFileSync(path.join(ROOT, rel));
  if (sha256(now) !== sha256(versions.at(-1).b)) versions.push({ c: '작업 트리', b: now });
  const errors = [];
  for (let i = 1; i < versions.length; i += 1) {
    const e = verifyExtension(rel, JSON.parse(versions[i - 1].b.toString('utf8')), JSON.parse(versions[i].b.toString('utf8')));
    if (e.length) errors.push(`${versions[i].c.slice(0, 12)}: ${e.join(' / ')}`);
  }
  return { checked: versions.length - 1, skipped: null, errors };
}
