#!/usr/bin/env node
/**
 * tools/record_shadow_month.mjs — 36R·39R 전진 섀도우 월간 자동 기록 실행기 (39R 합의 F항, 2026-12-17).
 *
 * 매월 1일(휴장 시 다음 거래일)에 두 원장을 수집·검증·분리 커밋하기 위한 도구다.
 *  - 36R 원장(`r36-shadow-log`, data/r36-shadow-log.json)과 39R C1 원장(`38R-kr-c1-shadow`,
 *    data/r39-kr-c1-shadow-log.json)을 각각의 갱신 함수로만 갱신한다(상호 참조·공유 없음).
 *  - F항 안전장치:
 *      ① pending / validated / final 상태 구분(원장별 상태 파일 data/shadow-month-status-{36r,39r}.json)
 *      ② 멱등 — 원장 id + 관측월 고유키(`<ledgerId>/<YYYY-MM>`). 두 번째 실행은 원장을 바꾸지 않는다.
 *      ③ 동시 실행 잠금 — data/.shadow-month.lock (이미 있으면 exit 4, 아무것도 쓰지 않는다)
 *      ④ 앵커 불변 — 앵커가 바뀌면 차단·원복. 새 앵커는 2026-12 월말만 허용.
 *      ⑤ 결측 시 기록 보류 — 갱신 함수가 held 행으로 남긴 달은 관측으로 세지 않는다(보간·대체 없음).
 *         (40R B-1 ④: 보류는 원장 `heldAttempts` 에 확정과 별도로 남고, 값이 복구되면 그 달이 1회 확정된다.)
 *      ⑥ 이상치·중복·앵커 변경 차단 — 커밋 전에 원장을 백업해 두고, 검증 실패 시 원장을 원복한다.
 *         (40R B-1 ①: 원장 키는 `원장ID/YYYY-MM` — 이미 기록된 월과 확인된 마지막 거래일이 다르면 새 행 없이 차단.)
 *      ⑦ 스케줄 장애와 원천 결측 구분 — 데이터 수집이 아직 완료 월을 못 채운 경우 source_not_refreshed(exit 3)
 *         로 기록하고 '운용 불가능'(i)으로 판정하지 않는다.
 *      ⑧ 실패 알림 — 오류 시 `::error::` 출력 + 비정상 종료코드.
 *      ⑨ 최초 1회 실행은 사람이 결과를 확인(강제 승인 아님). 상태 파일 firstRunReview 에 확인 전/후를 남기고
 *         `--confirm-first-run` 으로 확인 로그만 기록한다.
 *  - 라이브 데이터는 39R B항 가드(checkLiveSnapshot)를 통과해야 한다(기록 스냅숏 또는 지정 워크플로 기록).
 *
 * 사용:
 *   node tools/record_shadow_month.mjs [--only=36r|39r|all] [--now=<ISO>] [--due=YYYY-MM]
 *   node tools/record_shadow_month.mjs --confirm-first-run [--only=...] [--by=<이름>]
 * 종료코드: 0 정상(final/idle/held) · 2 차단(이상치·중복·앵커·라이브 미승인) · 3 데이터 미갱신(source_not_refreshed)
 *           · 4 동시 실행 잠금 중 · 1 그 밖의 오류
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { updateLog as r36UpdateLog } from './r36_shadow_log.mjs';
import { r39Update as r39UpdateFn } from './r39_kr_c1_shadow_log.mjs';
import { checkLiveSnapshot, readJsonFile, sha256File } from './lib/live-update-guard.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const DATA_PATH = path.join(DATA_DIR, 'backtest.json');
const FIXTURE_PATH = path.join(DATA_DIR, 'r38-kr-locked-fixture.json');
const LOCK_PATH = path.join(DATA_DIR, '.shadow-month.lock');

export const LEDGERS = {
  '36r': {
    key: '36r',
    ledgerId: 'r36-shadow-log',
    ledgerPath: path.join(DATA_DIR, 'r36-shadow-log.json'),
    statusPath: path.join(DATA_DIR, 'shadow-month-status-36r.json'),
    runLogPath: path.join(DATA_DIR, 'shadow-month-runs-36r.json'),
    accountForFreshness: 'us-direct',
    updater: () => r36UpdateLog(),
  },
  '39r': {
    key: '39r',
    ledgerId: '38R-kr-c1-shadow',
    ledgerPath: path.join(DATA_DIR, 'r39-kr-c1-shadow-log.json'),
    statusPath: path.join(DATA_DIR, 'shadow-month-status-39r.json'),
    runLogPath: path.join(DATA_DIR, 'shadow-month-runs-39r.json'),
    accountForFreshness: 'kospi-isa',
    updater: () => r39UpdateFn(),
  },
};

export const MONTH_KEY_SEP = '/';
export const OUTLIER_MONTHLY_PCT = 60; // 월 단위가치 변동 절대값 60% 초과 = 이상치

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const toIso = (d) => (d instanceof Date ? d.toISOString() : new Date(d).toISOString());

/** KST 기준 '지난달' — 매월 1일 실행이면 직전 달이 관측 대상이다. */
export function dueMonthFromNow(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(now instanceof Date ? now : new Date(now))
    .reduce((a, p) => ({ ...a, [p.type]: p.value }), {});
  const y = Number(parts.year);
  const m = Number(parts.month);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

export function prevMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

export function nextMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

export function recordKey(ledgerId, month) {
  return `${ledgerId}${MONTH_KEY_SEP}${month}`;
}

/** 상태 파일 기본값. */
export function newStatus(ledgerId) {
  return {
    kind: 'shadow-month-status',
    version: 1,
    ledgerId,
    status: 'idle',
    observationMonth: null,
    observationCount: 0,
    anchor: null,
    lastLedgerSha256: null,
    lastDataSha256: null,
    records: [],
    stateHistory: [],
    firstRunReview: {
      required: true,
      confirmed: false,
      confirmedAt: null,
      confirmedBy: null,
      note: '최초 1회 실행 결과는 사람이 확인한다(강제 승인 아님·확인 로그만 남김). `node tools/record_shadow_month.mjs --confirm-first-run` 으로 확인을 기록한다.',
    },
    updatedAt: null,
  };
}

function loadStatus(statusPath, ledgerId) {
  if (!fs.existsSync(statusPath)) return newStatus(ledgerId);
  const s = readJsonFile(statusPath);
  const base = newStatus(ledgerId);
  return {
    ...base,
    ...s,
    records: Array.isArray(s.records) ? s.records : [],
    stateHistory: Array.isArray(s.stateHistory) ? s.stateHistory : [],
    firstRunReview: { ...base.firstRunReview, ...(s.firstRunReview || {}) },
  };
}

function pushState(status, state, at, extra = {}) {
  status.status = state;
  status.updatedAt = at;
  status.stateHistory.push({ state, at, ...extra });
  if (status.stateHistory.length > 200) status.stateHistory = status.stateHistory.slice(-200);
}

/**
 * 원장 전이 검증(순수 함수) — before/after 원장 객체를 비교한다.
 * 앵커 불변, 기존 관측 불변, 중복 월, 월 순서, 이상치(월 단위가치 변동 ±60% 초과), 미래 월 관측을 막는다.
 */
export function validateLedgerTransition({ ledgerId, before, after, dueMonth = null, outlierPct = OUTLIER_MONTHLY_PCT }) {
  const errors = [];
  const info = { newRecords: [], held: [], anchorCreated: null };
  if (!after || typeof after !== 'object') return { ok: false, errors: ['after 원장 없음'], info };
  const beforeObs = Array.isArray(before?.observations) ? before.observations : [];
  const afterObs = Array.isArray(after.observations) ? after.observations : [];

  /* ④ 앵커 불변 */
  const beforeAnchor = before?.anchor?.date ?? null;
  const afterAnchor = after?.anchor?.date ?? null;
  if (beforeAnchor && afterAnchor !== beforeAnchor) errors.push(`앵커 변경 감지: ${beforeAnchor} → ${afterAnchor} — 앵커 재설정 금지`);
  if (beforeAnchor && !afterAnchor) errors.push(`앵커 삭제 감지: ${beforeAnchor}`);
  if (!beforeAnchor && afterAnchor) {
    info.anchorCreated = afterAnchor;
    if (afterAnchor.slice(0, 7) !== '2026-12') errors.push(`새 앵커가 2026년 12월 마지막 거래일이 아니다: ${afterAnchor}`);
  }

  /* 기존 관측 불변(삭제·변조 금지) + 중복 월 금지 */
  const beforeByDate = new Map(beforeObs.map((o) => [o.date, o]));
  for (const [d, o] of beforeByDate) {
    const now = afterObs.find((x) => x.date === d);
    if (!now) errors.push(`기존 관측 삭제: ${d}`);
    else if (JSON.stringify(now) !== JSON.stringify(o)) errors.push(`기존 관측 변조: ${d}`);
  }
  const seenMonths = new Map();
  for (const o of afterObs) {
    const mk = o.month ?? String(o.date ?? '').slice(0, 7);
    if (seenMonths.has(mk)) errors.push(`중복 관측 월: ${mk} (${seenMonths.get(mk)} · ${o.date})`);
    seenMonths.set(mk, o.date);
  }

  /* 날짜 오름차순 */
  for (let i = 1; i < afterObs.length; i += 1) {
    if (!(String(afterObs[i].date) > String(afterObs[i - 1].date))) errors.push(`관측 날짜 순서 위반: ${afterObs[i - 1].date} → ${afterObs[i].date}`);
  }

  /* 새 관측 — 이상치·미래 월·필수 수치 유한성 */
  const newObs = afterObs.filter((o) => !beforeByDate.has(o.date));
  const prevNonHeld = beforeObs.filter((o) => !o.held);
  let prevUv = {};
  if (ledgerId === '38R-kr-c1-shadow') {
    const last = prevNonHeld.at(-1);
    prevUv['c1'] = last?.c1?.unitValueLast ?? 1;
  } else {
    for (const id of ['us-direct', 'us-isa']) {
      const last = prevNonHeld.at(-1);
      prevUv[`${id}:band1`] = last?.accounts?.[id]?.band1?.unitValueLast ?? 1;
      prevUv[`${id}:band5`] = last?.accounts?.[id]?.band5?.unitValueLast ?? 1;
    }
  }
  for (const o of newObs) {
    const mk = o.month ?? String(o.date ?? '').slice(0, 7);
    if (o.held) {
      info.held.push({ date: o.date, month: mk, reason: o.reason ?? '결측 — 관측 보류' });
      continue;
    }    if (dueMonth && mk > dueMonth) errors.push(`미래 월 관측 차단: ${mk} > 당월 대상 ${dueMonth}`);
    info.newRecords.push({ date: o.date, month: mk, observation: o.observation ?? null, ledgerId });
    if (ledgerId === '38R-kr-c1-shadow') {
      const uv = o.c1?.unitValueLast;
      if (!Number.isFinite(uv) || uv <= 0) errors.push(`이상치 차단: ${o.date} 단위가치 없음/비정상(${uv})`);
      else {
        const prev = prevUv['c1'];
        const chg = (uv / prev - 1) * 100;
        if (Math.abs(chg) > outlierPct) errors.push(`이상치 차단: ${o.date} 월 단위가치 변동 ${chg.toFixed(1)}% (> ±${outlierPct}%)`);
        prevUv['c1'] = uv;
      }
      const mdd = o.c1?.mdd;
      if (mdd != null && (!Number.isFinite(mdd) || mdd > 0.05 || mdd < -100)) errors.push(`이상치 차단: ${o.date} MDD 비정상(${mdd})`);
    } else {
      for (const id of ['us-direct', 'us-isa']) {
        for (const band of ['band1', 'band5']) {
          const uv = o.accounts?.[id]?.[band]?.unitValueLast;
          const tag = `${id}:${band}`;
          if (!Number.isFinite(uv) || uv <= 0) {
            errors.push(`이상치 차단: ${o.date} ${tag} 단위가치 없음/비정상(${uv})`);
            continue;
          }
          const chg = (uv / prevUv[tag] - 1) * 100;
          if (Math.abs(chg) > outlierPct) errors.push(`이상치 차단: ${o.date} ${tag} 월 단위가치 변동 ${chg.toFixed(1)}% (> ±${outlierPct}%)`);
          prevUv[tag] = uv;
        }
      }
    }
  }  /* 40R B-1 ④ — 보류는 확정 관측과 별도 이력(`heldAttempts`)에 남는다. 새 보류 시도도 'held'로 보고한다.
     (예전 원장은 held 행을 observations 안에 두었으므로 그것도 계속 인식한다.) */
  const beforeHeld = Array.isArray(before?.heldAttempts) ? before.heldAttempts : [];
  const afterHeld = Array.isArray(after.heldAttempts) ? after.heldAttempts : [];
  for (const h of afterHeld) {
    const isNew = !beforeHeld.some((x) => x.month === h.month && x.attempt === h.attempt);
    if (isNew) info.held.push({ date: h.date, month: h.month, reason: h.reason ?? '결측 — 관측 보류' });
  }

  return { ok: errors.length === 0, errors, info };
}

/** 원장 마지막 관측 거래일이 대상 월 다음 달 이상인지(= 대상 월이 완료됐는지) 검사. */
export function dataFreshnessForDue(data, dueMonth) {
  const acct = data.accounts?.['kospi-isa'] ?? data.accounts?.['us-direct'];
  const dates = Array.isArray(acct?.dates) ? acct.dates : [];
  const lastDate = dates.at(-1) ?? null;
  if (!lastDate) return { fresh: false, lastDate: null, reason: '데이터 날짜 없음' };
  /* 완료된 월말 = 그 달 다음 달 데이터가 존재할 때(36R·39R 공통 규칙) */
  if (lastDate.slice(0, 7) <= dueMonth) {
    return { fresh: false, lastDate, reason: `데이터 마지막 날짜 ${lastDate} 가 대상 월 ${dueMonth} 다음 달에 이르지 않았다(데이터 갱신 지연/스케줄 장애 — 원천 결측과 구분)` };
  }
  return { fresh: true, lastDate };
}

function readRunLog(p) {
  if (!fs.existsSync(p)) return { kind: 'shadow-month-run-log', version: 1, runs: [] };
  return readJsonFile(p);
}
function appendRunLog(p, run, at) {
  const log = readRunLog(p);
  log.runs.push(run);
  if (log.runs.length > 120) log.runs = log.runs.slice(-120);
  log.updatedAt = at;
  fs.writeFileSync(p, `${JSON.stringify(log, null, 1)}\n`);
}

export function acquireLock(lockPath, meta) {
  try {
    const fd = fs.openSync(lockPath, 'wx');
    fs.writeSync(fd, `${JSON.stringify(meta)}\n`);
    fs.closeSync(fd);
    return true;
  } catch (err) {
    if (err.code === 'EEXIST') return false;
    throw err;
  }
}
export function releaseLock(lockPath) {
  try { fs.unlinkSync(lockPath); } catch { /* ignore */ }
}

/**
 * 한 원장 처리. 테스트에서 경로·updater·now 를 주입할 수 있도록 옵션을 받는다.
 */
export function processLedger({ ledgerId, ledgerPath, statusPath, runLogPath, updater, dueMonth, now, runMeta, checkLive = true, root = ROOT, fixturePath = FIXTURE_PATH }) {
  const at = toIso(now);
  const status = loadStatus(statusPath, ledgerId);
  const beforeRaw = fs.existsSync(ledgerPath) ? fs.readFileSync(ledgerPath, 'utf8') : null;
  const before = beforeRaw ? JSON.parse(beforeRaw) : null;
  const beforeSha = beforeRaw ? sha256(beforeRaw) : null;
  const dataRaw = fs.readFileSync(path.join(root, 'data', 'backtest.json'));
  const dataSha = sha256(dataRaw);
  const dataBuiltAt = JSON.parse(dataRaw.toString('utf8')).meta?.builtAt ?? null;

  const baseRun = {
    at,
    ledgerId,
    dueMonth,
    ...runMeta,
    dataSha256: dataSha,
    dataBuiltAt,
    ledgerSha256Before: beforeSha,
  };

  /* ② 멱등 — 대상 월이 이미 final 기록이고 원장 해시도 그대로면 재기록 없이 noop */
  const dueKey = recordKey(ledgerId, dueMonth);
  if (status.records.some((r) => r.key === dueKey) && status.lastLedgerSha256 === beforeSha) {
    pushState(status, status.status === 'blocked' ? 'final' : status.status, at, { event: 'idempotent_noop', dueMonth });
    fs.writeFileSync(statusPath, `${JSON.stringify(status, null, 1)}\n`);
    appendRunLog(runLogPath, { ...baseRun, status: 'noop', scheduleStatus: 'ok', ledgerSha256After: beforeSha, newObservations: [], held: [], errors: [], note: '이미 기록된 관측월 — 멱등 재실행(변경 없음)' }, at);
    return { ledgerId, status: 'noop', changed: false, errors: [], exitCode: 0, newObservations: [], held: [] };
  }

  /* ① pending */
  pushState(status, 'pending', at, { event: 'record_start', dueMonth, ledgerSha256Before: beforeSha });
  status.observationMonth = dueMonth;
  fs.writeFileSync(statusPath, `${JSON.stringify(status, null, 1)}\n`);

  let updaterError = null;
  let updaterRes = null;
  try {
    updaterRes = updater();
  } catch (err) {
    updaterError = err;
  }
  if (updaterError) {
    if (beforeRaw != null) fs.writeFileSync(ledgerPath, beforeRaw);
    pushState(status, 'blocked', at, { event: 'updater_error', error: updaterError.message });
    fs.writeFileSync(statusPath, `${JSON.stringify(status, null, 1)}\n`);
    appendRunLog(runLogPath, { ...baseRun, status: 'blocked', scheduleStatus: 'blocked', ledgerSha256After: beforeSha, newObservations: [], held: [], errors: [`updater_error: ${updaterError.message}`] }, at);
    return { ledgerId, status: 'blocked', changed: false, errors: [updaterError.message], exitCode: 2, newObservations: [], held: [] };
  }

  const afterRaw = fs.readFileSync(ledgerPath, 'utf8');
  const afterSha = sha256(afterRaw);
  const after = JSON.parse(afterRaw);

  /* ⑤⑥ 커밋 전 검증 — 앵커·중복·이상치. 실패 시 원장 원복. */
  const v = validateLedgerTransition({ ledgerId, before: before ?? { observations: [] }, after, dueMonth });
  if (!v.ok) {
    if (beforeRaw != null) fs.writeFileSync(ledgerPath, beforeRaw);
    pushState(status, 'blocked', at, { event: 'validation_blocked', errors: v.errors });
    fs.writeFileSync(statusPath, `${JSON.stringify(status, null, 1)}\n`);
    appendRunLog(runLogPath, { ...baseRun, status: 'blocked', scheduleStatus: 'blocked', ledgerSha256After: beforeSha, newObservations: [], held: [], errors: v.errors }, at);
    return { ledgerId, status: 'blocked', changed: false, errors: v.errors, exitCode: 2, newObservations: [], held: [] };
  }

  /* validated */
  pushState(status, 'validated', at, { event: 'validated', newRecords: v.info.newRecords.length, held: v.info.held.length });
  fs.writeFileSync(statusPath, `${JSON.stringify(status, null, 1)}\n`);

  /* 관측월 고유키 기록 + 크래시 복구(원장에 이미 있던 관측을 상태에 반영) */
  const existingKeys = new Set(status.records.map((r) => r.key));
  const afterObs = Array.isArray(after.observations) ? after.observations : [];
  for (const o of afterObs) {
    if (o.held) continue;
    const mk = o.month ?? String(o.date).slice(0, 7);
    const key = recordKey(ledgerId, mk);
    if (existingKeys.has(key)) continue;
    existingKeys.add(key);
    status.records.push({
      key,
      ledgerId,
      observationMonth: mk,
      date: o.date,
      observation: o.observation ?? null,
      status: 'final',
      recordedAt: at,
      source: v.info.newRecords.some((r) => r.date === o.date) ? 'recorded' : 'recovered',
    });
  }
  status.observationCount = after.observationCount ?? null;
  status.anchor = after.anchor?.date ?? null;
  status.lastLedgerSha256 = afterSha;
  status.lastDataSha256 = dataSha;
  status.observationMonth = dueMonth;

  const hasDueRecord = status.records.some((r) => r.key === dueKey);
  const heldDue = v.info.held.some((h) => h.month === dueMonth);
  const finalState = (v.info.newRecords.length > 0 || hasDueRecord || heldDue) ? 'final' : 'idle';
  pushState(status, finalState, at, {
    event: 'finalized',
    newRecords: v.info.newRecords.length,
    held: v.info.held.length,
    ledgerSha256After: afterSha,
    ...(heldDue ? { note: '결측으로 대상 월 관측 보류(held) — 보간·대체 없음' } : {}),
  });
  fs.writeFileSync(statusPath, `${JSON.stringify(status, null, 1)}\n`);

  const firstRun = status.records.length > 0 && status.firstRunReview && !status.firstRunReview.confirmed;
  const scheduleStatus = v.info.held.length > 0 ? 'source_missing_held' : 'ok';
  appendRunLog(runLogPath, {
    ...baseRun,
    status: finalState,
    scheduleStatus,
    ledgerSha256After: afterSha,
    newObservations: v.info.newRecords,
    held: v.info.held,
    anchorCreated: v.info.anchorCreated,
    observationCount: status.observationCount,
    firstRun,
    firstRunReview: firstRun ? '사람 확인 대기(강제 승인 아님 — --confirm-first-run 으로 확인 로그)' : undefined,
    errors: [],
    note: updaterRes?.note ?? null,
  }, at);

  return {
    ledgerId,
    status: finalState,
    changed: beforeSha !== afterSha,
    errors: [],
    exitCode: 0,
    newObservations: v.info.newRecords,
    held: v.info.held,
    observationCount: status.observationCount,
    firstRun,
    scheduleStatus,
  };
}

/** 최초 1회 사람 확인 로그 기록(강제 승인 아님). */
export function confirmFirstRun({ ledgerId, statusPath, by, now }) {
  const status = loadStatus(statusPath, ledgerId);
  const at = toIso(now);
  status.firstRunReview = { ...status.firstRunReview, required: true, confirmed: true, confirmedAt: at, confirmedBy: by ?? 'unknown' };
  pushState(status, status.status, at, { event: 'first_run_confirmed', by: by ?? 'unknown' });
  fs.writeFileSync(statusPath, `${JSON.stringify(status, null, 1)}\n`);
  return status;
}

function main() {
  const args = process.argv.slice(2);
  const getArg = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
  const only = getArg('only') ?? 'all';
  const now = getArg('now') ? new Date(getArg('now')) : new Date();
  const dueArg = getArg('due');
  const at = toIso(now);
  const selected = only === 'all' ? ['36r', '39r'] : [only];
  if (!selected.every((k) => k in LEDGERS)) {
    console.error('사용법: --only=36r|39r|all');
    process.exit(1);
  }

  if (args.includes('--confirm-first-run')) {
    const by = getArg('by') ?? process.env.GITHUB_ACTOR ?? 'user';
    for (const k of selected) {
      const c = LEDGERS[k];
      confirmFirstRun({ ledgerId: c.ledgerId, statusPath: c.statusPath, by, now });
      console.log(`최초 1회 확인 로그 기록: ${c.ledgerId} · by ${by} · ${at}`);
    }
    process.exit(0);
  }

  /* ③ 동시 실행 잠금 */
  const meta = { pid: process.pid, at, only };
  if (!acquireLock(LOCK_PATH, meta)) {
    const msg = `이미 실행 중입니다(${path.relative(ROOT, LOCK_PATH)} 존재) — 아무것도 쓰지 않고 종료합니다.`;
    console.error(msg);
    if (process.env.GITHUB_ACTIONS) console.log(`::error::${msg}`);
    process.exit(4);
  }

  let exitCode = 0;
  try {
    const dueMonth = dueArg ?? dueMonthFromNow(now);
    /* 라이브 데이터 승인 확인 — 기록 스냅숏 또는 지정 워크플로 기록만 */
    const fixture = readJsonFile(FIXTURE_PATH);
    const live = checkLiveSnapshot(ROOT, fixture.sourceSnapshot);
    if (!live.ok) {
      const msg = `라이브 데이터 미승인: ${live.errors.join(' / ')}`;
      console.error(msg);
      if (process.env.GITHUB_ACTIONS) console.log(`::error::${msg}`);
      exitCode = 2;
    } else {
      const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
      const fresh = dataFreshnessForDue(data, dueMonth);
      const runMeta = {
        workflow: process.env.GITHUB_WORKFLOW ?? null,
        event: process.env.GITHUB_EVENT_NAME ?? null,
        actor: process.env.GITHUB_ACTOR ?? null,
        commit: process.env.GITHUB_SHA ?? null,
        runId: process.env.GITHUB_RUN_ID ?? null,
      };
      if (!fresh.fresh) {
        /* ⑦ 스케줄 장애/데이터 갱신 지연 — 원장을 건드리지 않고 '운용 불가능'으로도 판정하지 않는다. */
        for (const k of selected) {
          const c = LEDGERS[k];
          const status = loadStatus(c.statusPath, c.ledgerId);
          pushState(status, status.status, at, { event: 'source_not_refreshed', dueMonth, reason: fresh.reason });
          fs.writeFileSync(c.statusPath, `${JSON.stringify(status, null, 1)}\n`);
          appendRunLog(c.runLogPath, {
            at, ledgerId: c.ledgerId, dueMonth, ...runMeta, status: 'source_not_refreshed', scheduleStatus: 'source_not_refreshed',
            lastDataDate: fresh.lastDate, errors: [], note: fresh.reason,
          }, at);
          console.error(`[${c.ledgerId}] source_not_refreshed: ${fresh.reason}`);
        }
        if (process.env.GITHUB_ACTIONS) console.log(`::error::대상 월 ${dueMonth} 데이터가 아직 완료되지 않았습니다(수집 지연 — 원천 결측·운용 불가능 아님).`);
        exitCode = 3;
      } else {
        for (const k of selected) {
          const c = LEDGERS[k];
          const res = processLedger({
            ledgerId: c.ledgerId, ledgerPath: c.ledgerPath, statusPath: c.statusPath, runLogPath: c.runLogPath,
            updater: c.updater, dueMonth, now, runMeta,
          });
          console.log(`[${c.ledgerId}] ${res.status} · 새 관측 ${res.newObservations.length}건${res.held.length ? ` · 결측 보류 ${res.held.length}건` : ''}${res.errors.length ? ` · 오류: ${res.errors.join(' / ')}` : ''}`);
          if (res.status === 'blocked') exitCode = 2;
        }
      }
    }
  } finally {
    releaseLock(LOCK_PATH);
  }
  process.exit(exitCode);
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) main();
