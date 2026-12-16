#!/usr/bin/env node
/**
 * tools/record_live_update.mjs — 라이브 갱신 diff 로그 기록(39R 합의 A·B항 후속).
 *
 * update-data 워크플로가 data/backtest.json 등을 새로 만든 뒤, 테스트 전에 실행한다.
 *   - 지정 워크플로(update-data: schedule·workflow_dispatch)에서만 동작한다(그 밖은 거부·비정상 종료).
 *   - data/live-update-log.json 에 변경 파일·전후 SHA-256·실행 주체·커밋·builtAt 단조 증가를 잇는다.
 *   - 변경이 없으면 아무것도 쓰지 않는다(멱등).
 *
 * 사용:
 *   node tools/record_live_update.mjs
 */
import path from 'node:path';
import { recordLiveUpdate, UnauthorizedLiveUpdateError, LIVE_LOG_REL } from './lib/live-update-guard.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const isActions = Boolean(process.env.GITHUB_ACTIONS);

try {
  const res = recordLiveUpdate({ root: ROOT, env: process.env });
  if (!res.changed) {
    console.log(`라이브 갱신 로그: 변경 없음(${res.reason}) — ${LIVE_LOG_REL} 유지`);
    process.exit(0);
  }
  const e = res.entry;
  console.log(`라이브 갱신 로그 기록: seq ${e.seq} · ${e.workflow}/${e.event} · actor ${e.actor} · commit ${e.commit}`);
  console.log(`  builtAt ${e.builtAtBefore} → ${e.builtAtAfter}`);
  for (const f of e.files.filter((x) => x.sha256Before !== x.sha256After)) {
    console.log(`  ${f.file}: ${String(f.sha256Before).slice(0, 12)}… → ${String(f.sha256After).slice(0, 12)}…`);
  }
} catch (err) {
  const msg = err instanceof UnauthorizedLiveUpdateError ? `지정 워크플로 밖의 라이브 갱신 거부: ${err.message}` : `라이브 갱신 로그 기록 실패: ${err.message}`;
  console.error(msg);
  if (isActions) console.log(`::error::${msg}`);
  process.exit(1);
}
