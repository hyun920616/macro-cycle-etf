/**
 * tests/frozen-base.mjs — 시간이 지나도 변하지 않는 시험 기준
 *
 * 왜 필요한가
 *  - 원장 기록 시험이 **실제 data/backtest.json** 위에 가상 날짜를 이어 붙였다. 그래서 자동 수집이 하루하루 쌓이면
 *    시험의 전제가 깨졌다. 예: "12/31 종가가 빠진 상태"를 시험하는데 실제 파일에 12/31 이 들어온 순간부터 실패 →
 *    봉인에 필요한 증빙(p0_preflight)이 passed:false → O0 를 영영 봉인할 수 없다.
 *  - 이제 2026-12-15 고정 스냅숏(저장소에 이미 있는 gz)과 봉인 전 원장 사본으로만 시험한다.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { LIVE_LOG_KIND, DESIGNATED_WORKFLOW, DESIGNATED_WORKFLOW_FILE, ALLOWED_EVENTS } from '../tools/lib/live-update-guard.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

export const FROZEN_SNAPSHOT = {
  file: 'data/r36-snapshot-backtest-2026-12-15.json.gz',
  jsonSha256: '5d3de7aad433184171a6287f81a28c5b092756337cf0210c73a03a0764899349',
  builtAt: '2026-12-15T23:13:30.045Z',
  lastDate: '2026-12-15',
};

/** 봉인 전 원장 — tests/fixtures/ledger-baseline.json(사용자 기준선) 한 벌만 쓴다. 다시 적으면 원래 파일과 바이트까지 같다. */
const LEDGER_BASELINE = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'ledger-baseline.json'), 'utf8'));
export const PRE_O0_LEDGERS = Object.fromEntries(Object.keys(LEDGER_BASELINE.ledgers).map((rel) => [rel, { sha256: LEDGER_BASELINE.hashes[rel] }]));

let snapshotBytes = null;
/** 고정 스냅숏 원문(압축 해제) — 해시가 다르면 바로 실패한다. */
export function frozenBacktestBytes() {
  if (!snapshotBytes) {
    snapshotBytes = zlib.gunzipSync(fs.readFileSync(path.join(ROOT, FROZEN_SNAPSHOT.file)));
    const got = sha256(snapshotBytes);
    if (got !== FROZEN_SNAPSHOT.jsonSha256) throw new Error(`시험 기준 스냅숏이 바뀌었다: ${got}`);
  }
  return snapshotBytes;
}

/** 고정 스냅숏 객체 — 부를 때마다 새 사본. */
export function frozenBacktest() {
  return JSON.parse(frozenBacktestBytes().toString('utf8'));
}

/** 봉인 전 원장 원문. */
export function preO0LedgerBytes(rel) {
  const text = JSON.stringify(LEDGER_BASELINE.ledgers[rel], null, 1);
  /* 두 기록기가 파일 끝 줄바꿈을 다르게 쓴다(36R 없음 · 39R 있음). */
  const bytes = [text, `${text}\n`].map((t) => Buffer.from(t)).find((x) => sha256(x) === PRE_O0_LEDGERS[rel].sha256);
  if (!bytes) throw new Error(`봉인 전 원장 사본이 바뀌었다: ${rel}`);
  return bytes;
}
export const preO0Ledger = (rel) => JSON.parse(preO0LedgerBytes(rel).toString('utf8'));

/**
 * 임시 저장소를 고정 기준으로 되돌린다 — 시장 자료 · 라이브 기록 로그 · 두 원장 · 38R 기준 스냅숏.
 * 실제 저장소 파일은 읽기만 한다.
 */
export function installFrozenBase(tmp) {
  const data = path.join(tmp, 'data');
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(data, 'backtest.json'), frozenBacktestBytes());
  for (const rel of Object.keys(PRE_O0_LEDGERS)) fs.writeFileSync(path.join(tmp, rel), preO0LedgerBytes(rel));
  const baseline = { file: 'data/backtest.json', sha256: FROZEN_SNAPSHOT.jsonSha256, builtAt: FROZEN_SNAPSHOT.builtAt, note: '시험용 고정 기준선' };
  fs.writeFileSync(path.join(data, 'live-update-log.json'), `${JSON.stringify({
    kind: LIVE_LOG_KIND,
    version: 1,
    designatedWorkflow: DESIGNATED_WORKFLOW,
    designatedWorkflowFile: DESIGNATED_WORKFLOW_FILE,
    allowedEvents: [...ALLOWED_EVENTS],
    baseline,
    entries: [],
    updatedAt: FROZEN_SNAPSHOT.builtAt,
  }, null, 1)}\n`);
  /* 기록기는 38R 픽스처의 sourceSnapshot 을 '기록된 스냅숏'으로 본다 — 임시 사본에서만 고정 기준으로 맞춘다. */
  const fxPath = path.join(data, 'r38-kr-locked-fixture.json');
  const fx = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'r38-kr-locked-fixture.json'), 'utf8'));
  fx.sourceSnapshot = { ...fx.sourceSnapshot, sha256: baseline.sha256, builtAt: baseline.builtAt };
  fs.writeFileSync(fxPath, JSON.stringify(fx, null, 1));
  return tmp;
}
