#!/usr/bin/env node
/**
 * tools/record_update_run.mjs — update-data 워크플로 실행 결과를 한 줄씩 data/update-runs.json 에 남긴다
 *
 * 왜 필요한가
 *  - data/live-update-log.json 에는 **자료가 바뀐 실행만** 남는다. 그래서 화면의 '최근 실행'은 항상 '기록됨(성공)' 이었고
 *    시험 실패로 며칠 멈춰도 저장소와 화면 어디에도 흔적이 없었다.
 *  - 새 자료가 없는 날(휴일)도 '수집은 성공했다'는 사실을 남겨야 화면의 24시간 판정이 틀리지 않는다.
 *
 * 사용(워크플로 안에서만 의미가 있다)
 *   node tools/record_update_run.mjs --phase=result    # 시험 전 — 자료가 바뀌었으면 success, 아니면 no_change
 *   node tools/record_update_run.mjs --phase=failure   # 실패 뒤 — STEPS_JSON 에서 처음 실패한 단계를 찾아 적는다
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { redact } from './lib/kr-core-cpi.mjs';
import { monthKey, snapshotPaths } from './capture_macro_snapshot.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
export const RUN_LOG_REL = 'data/update-runs.json';
export const KR_STATUS_REL = 'data/kr-auto-status.json';
export const KEEP_RUNS = 200; // 하루 2회 기준 약 100일

/** 워크플로 단계 id → 화면에 보일 이름. */
export const STEP_LABEL = {
  backtest: '시세·지표 수집',
  cycle: '경기 사이클 수집',
  manual_kr: '한국 지표 수집',
  quotes: '주문 기준가 수집',
  bundle: '번들 생성',
  livelog: '갱신 이력 기록',
  r47: '기본 전략 전진 기록',
  sla: '운영 현황 생성',
  tests: '시험',
  p0: 'P0 증빙',
  commit: '커밋·푸시',
};

/** STEPS_JSON(toJSON(steps)) 에서 처음 실패한 단계. */
export function firstFailedStep(steps) {
  for (const id of Object.keys(STEP_LABEL)) {
    const s = steps?.[id];
    if (s && (s.outcome === 'failure' || s.outcome === 'cancelled')) return STEP_LABEL[id];
  }
  return '준비 단계 또는 시간 초과';
}

/** 실행 시각 구분(2027-01-02 P1) — 한국 지표가 실패한 실행에서도 미국 시세(가격)는 성공한다.
 *  가격 성공 시각(data/backtest.json meta.builtAt)과 한국 자동지표 마지막 성공 시각(data/kr-auto-status.json
 *  lastSuccessAt)을 따로 읽어 실행 기록·요약·화면이 둘을 섞지 않게 한다. */
export function collectionTimes(root) {
  const read = (rel) => {
    try { return JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8')); } catch { return null; }
  };
  const bt = read('data/backtest.json');
  const status = read(KR_STATUS_REL);
  const kr = read('fixtures/macro-kr.json');
  const priceOkAt = bt?.meta?.builtAt ?? bt?.meta?.freshness?.builtAtLocal ?? null;
  const krOkAt = status?.lastSuccessAt ?? null;
  const krFailed = Boolean(status && status.ok === false);
  return {
    priceOkAt,
    krOkAt,
    krFailed,
    krFailedIds: Array.isArray(status?.failedIds) ? status.failedIds : [],
    krAttemptAt: status?.lastAttemptAt ?? null,
    krCollectedAt: kr?.snapshot?.collectedAt ?? kr?.autoCollection?.lastRun ?? null,
  };
}

/** 성공했더라도 알아야 할 것 — 이전 값으로 버틴 원천과 아직 뜨지 못한 이번 달 스냅숏을 적는다. */
export function sourceNotes(root, now = new Date()) {
  const notesPrefix = [];
  const times = collectionTimes(root);
  if (times.krFailed) {
    notesPrefix.push(`한국 지표 수집 실패${times.krFailedIds.length ? ` (${times.krFailedIds.join(', ')})` : ''} — 한국 마지막 성공 ${times.krOkAt ?? '기록 없음'} · 가격 성공 ${times.priceOkAt ?? '기록 없음'} (기존 값 유지)`);
  }
  const read = (rel) => {
    try { return JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8')); } catch { return null; }
  };
  const notes = [...notesPrefix];
  const cycle = read('data/cycle.json');
  if (cycle?.meta?.krSource?.live === false) notes.push(`한국 경기축 이전 값 — ${String(cycle.meta.krSource.note ?? '').split(' — ')[0]}`);
  if (cycle?.meta?.usSource?.live === false) notes.push(`미국 경기축 이전 값 — ${cycle.meta.usSource.reason ?? '사유 없음'}`);
  const bt = read('data/backtest.json');
  const fred = bt?.meta?.freshness?.fredFallback;
  if (Array.isArray(fred?.failed) && fred.failed.length) notes.push(`FRED 이전 값 ${fred.failed.length}개`);
  const q = read('data/quotes.json');
  const late = Object.entries(q?.accounts ?? {}).filter(([id, a]) => {
    const ref = a.market === 'XKRX' ? bt?.accounts?.['kospi-isa']?.end : bt?.accounts?.['us-direct']?.end;
    return ref && a.date && a.date < ref;
  }).map(([id, a]) => `${id} ${a.date}`);
  if (late.length) notes.push(`주문 기준가 지연 — ${late.join(', ')}`);
  /* 급변 가드로 이전 값을 유지한 한국 지표 — 수집은 성공했지만 값이 새것이 아니므로 요약에 적는다. */
  const kr = read('fixtures/macro-kr.json');
  const blocked = kr?.autoCollection?.blocked;
  if (Array.isArray(blocked) && blocked.length) notes.push(`한국 자동지표 이전 값 유지 ${blocked.length}개`);
  /* 놓친 달은 나중에 채울 수 없다. 들어올 때까지 실행 요약에 계속 적는다. */
  const month = monthKey(now);
  if (!fs.existsSync(snapshotPaths(root, month).manifestAbs)) notes.push(`K-Live 스냅숏 ${month} 아직 없음`);
  return notes.map((s) => redact(s).slice(0, 200));
}

export function appendRun(root, run) {
  const file = path.join(root, RUN_LOG_REL);
  let log = { kind: 'update-run-log', version: 1, note: 'update-data 워크플로 실행 결과. 성공·새 자료 없음·실패를 모두 남긴다(자료 변경 이력은 data/live-update-log.json).', runs: [] };
  if (fs.existsSync(file)) log = { ...log, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  /* 같은 실행을 다시 적으면(결과 기록 뒤 실패) 마지막 결과로 바꾼다. */
  const runs = (log.runs ?? []).filter((r) => !(run.runId && r.runId === run.runId && r.attempt === run.attempt));
  runs.push(run);
  const next = { ...log, updatedAt: run.at, runs: runs.slice(-KEEP_RUNS) };
  fs.writeFileSync(file, `${JSON.stringify(next, null, 1)}\n`);
  return next;
}

/** 결과 판정에 쓰는 원자료 — 화면용 번들은 여기서 만들어지므로 보지 않는다. */
export const SOURCE_FILES = ['data/backtest.json', 'data/cycle.json', 'data/quotes.json', 'fixtures/macro-kr.json'];
const TIME_KEYS = new Set(['builtAt', 'builtAtLocal', 'collectedAt']);
const withoutTimes = (text) => JSON.stringify(JSON.parse(text, (k, v) => (TIME_KEYS.has(k) ? undefined : v)));

/** 직전 커밋과 비교해 **값**이 바뀐 원자료 목록. 생성 시각만 다르면 '새 자료 없음'이다. */
export function changedSources(root, files = SOURCE_FILES) {
  return files.filter((rel) => {
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) return false;
    let before;
    try {
      before = execFileSync('git', ['show', `HEAD:${rel}`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 128 * 1024 * 1024 });
    } catch {
      return true;
    }
    const now = fs.readFileSync(abs, 'utf8');
    return before !== now && withoutTimes(before) !== withoutTimes(now);
  });
}

function main() {
  const phase = (process.argv.find((a) => a.startsWith('--phase=')) ?? '').slice(8);
  const env = process.env;
  const base = {
    at: new Date().toISOString(),
    event: env.GITHUB_EVENT_NAME ?? null,
    runId: env.GITHUB_RUN_ID ?? null,
    attempt: env.GITHUB_RUN_ATTEMPT ?? null,
    commit: env.GITHUB_SHA ? env.GITHUB_SHA.slice(0, 12) : null,
  };
  let run;
  const times = collectionTimes(ROOT);
  const timeNote = `가격 성공 ${times.priceOkAt ?? '기록 없음'} · 한국 지표 성공 ${times.krOkAt ?? times.krCollectedAt ?? '기록 없음'}`;
  if (phase === 'result') {
    const changed = changedSources(ROOT);
    run = { ...base, outcome: changed.length ? 'success' : 'no_change', changed, failedStep: null, notes: sourceNotes(ROOT), priceOkAt: times.priceOkAt, krOkAt: times.krOkAt };
  } else if (phase === 'failure') {
    let steps = {};
    try { steps = JSON.parse(env.STEPS_JSON || '{}'); } catch { /* 단계 정보가 깨져도 실패 사실은 남긴다 */ }
    run = { ...base, outcome: 'failure', changed: [], failedStep: firstFailedStep(steps), notes: sourceNotes(ROOT), priceOkAt: times.priceOkAt, krOkAt: times.krOkAt };
  } else {
    console.error('사용법: --phase=result | --phase=failure');
    process.exit(2);
  }
  appendRun(ROOT, run);
  console.log(`실행 결과 기록: ${run.outcome}${run.failedStep ? ` (${run.failedStep})` : ''} · ${timeNote}${run.notes.length ? ` · ${run.notes.join(' / ')}` : ''}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
