#!/usr/bin/env node
/**
 * tools/record_shadow_month.mjs — 36R·39R 전진 섀도우 월간 자동 기록 실행기
 *   (39R 합의 F항 2026-12-17 → 로드맵 90 0단계 P0 2026-12-17)
 *
 * 매월 1일(휴장 시 다음 거래일)에 두 원장을 수집·검증·분리 커밋하기 위한 도구다.
 *  - 36R 원장(`r36-shadow-log`, data/r36-shadow-log.json)과 39R C1 원장(`38R-kr-c1-shadow`,
 *    data/r39-kr-c1-shadow-log.json)을 각각의 갱신 함수로만 갱신한다(상호 참조·공유 없음).
 *
 * 로드맵 90 0단계에서 더한 P0 규칙
 *  ⓐ **월말 = 거래소 공식 달력** — 달력 버전(`data/market-calendars.json`)의 그 달 예상 마지막 세션과
 *     **계좌별 자기 원천**의 마지막 관측일이 같을 때만 기록한다. 36R 두 계좌는 각자의 시장 자료로,
 *     39R C1 은 국내 시장(XKRX)으로 따로 검증한다. 달력이 없거나 모호하면 pending(기록 금지).
 *     '다음 달 자료가 3일 왔다'는 이유로 휴장을 추정하지 않는다(그 규칙 삭제).
 *  ⓑ **O번호 = 달력 월 차이**(O0 부터). 빠진 달을 건너뛰어 뒷달을 확정하지 않는다.
 *  ⓒ **자동 실행 전 조건** — 실제 원장에 쓰기 전에 P0 회귀·변경 금지 검증 증빙
 *     (`tools/p0_preflight.mjs` 가 만드는 evidence JSON)과 현재 데이터 스냅숏 SHA-256 을 대조한다.
 *     증빙이 없거나 낡았거나 실패면 아무것도 쓰지 않고 멈춘다(exit 2).
 *     **실제 O0(첫 앵커) 기록은 이 지시만으로 승인되지 않는다 — `--approve-o0` 또는 증빙의
 *     `o0Approved` 가 있어야 한다.** 없으면 O0 이 필요한 실행은 exit 2 로 멈춘다.
 *  ⓓ **초회는 쓰기 없는 드라이런** — `--dry-run` 은 임시 디렉터리에서만 계산하고 저장소에는 아무것도
 *     쓰지 않는다(잠금 파일도 만들지 않는다). `--mock-dir=<경로>` 는 모의 원장에만 기록한다.
 *
 * 2026-12-27 O0 봉인 점검에서 더한 규칙
 *  ⓔ **두 원장은 함께 봉인한다** — O0(첫 앵커)는 36R·39R 이 모두 기록 가능할 때만 쓴다. 한쪽만 준비됐으면
 *     둘 다 쓰지 않고 exit 3 으로 기다린다. 한쪽만 쓰려면 사람이 `--allow-partial-o0`(또는 `--only`)를 붙인다.
 *     실제 쓰기 전에 같은 입력으로 임시 디렉터리에서 먼저 돌려 **둘 다 검증을 통과할 때만** 쓴다.
 *  ⓕ **앵커 월 전에는 '정상 종료'로 끝내지 않는다** — 12월 31일에 실행하면 대상 월이 11월이라 아무것도 기록하지
 *     않으면서 exit 0 이었다. 이제 가능한 시각을 알려 주고 exit 3 으로 끝낸다.
 *  ⓖ **국면이 없는 달은 기록하지 않는다** — summer 로 대신하던 동작을 없앴다(exit 3, 다음 수집 뒤 재시도).
 *
 * 39R F항에서 이어지는 안전장치
 *      ① pending / validated / final 상태 구분(원장별 상태 파일 data/shadow-month-status-{36r,39r}.json)
 *      ② 멱등 — 원장 id + 관측월 고유키(`<ledgerId>/<YYYY-MM>`). 두 번째 실행은 원장을 바꾸지 않는다.
 *      ③ 동시 실행 잠금 — data/.shadow-month.lock (이미 있으면 exit 4, 아무것도 쓰지 않는다)
 *      ④ 앵커 불변 — 앵커가 바뀌면 차단·원복. 새 앵커는 2026-12 월말만 허용.
 *      ⑤ 결측 시 기록 보류 — 갱신 함수가 held 로 남긴 달은 관측으로 세지 않는다(보간·대체 없음).
 *      ⑥ 이상치·중복·앵커 변경 차단 — 커밋 전에 원장을 백업해 두고, 검증 실패 시 원장을 원복한다.
 *      ⑦ 스케줄 장애와 원천 결측 구분 — 데이터 수집이 아직 완료 월을 못 채운 경우 source_not_refreshed(exit 3).
 *      ⑧ 실패 알림 — 오류 시 `::error::` 출력 + 비정상 종료코드.
 *      ⑨ 최초 1회 실행은 사람이 결과를 확인(강제 승인 아님). `--confirm-first-run` 으로 확인 로그만 기록한다.
 *  - 라이브 데이터는 39R B항 가드(checkLiveSnapshot)를 통과해야 한다(기록 스냅숏 또는 지정 워크플로 기록).
 *
 * 사용:
 *   node tools/record_shadow_month.mjs [--only=36r|39r|all] [--now=<ISO>] [--due=YYYY-MM]
 *   node tools/record_shadow_month.mjs --dry-run [...]                  # 쓰기 없는 드라이런(임시 디렉터리)
 *   node tools/record_shadow_month.mjs --mock-dir=<경로> [...]          # 모의 원장에만 기록
 *   node tools/record_shadow_month.mjs --real --p0-evidence=<경로> [--approve-o0] [--allow-partial-o0] [...]   # 실제 원장(게이트)
 *   node tools/record_shadow_month.mjs --confirm-first-run [--only=...] [--by=<이름>]
 * 종료코드: 0 정상(final/idle/held/noop/드라이런) · 2 차단(증빙·앵커·O0 승인·이상치·중복·라이브 미승인)
 *           · 3 아직 기록할 수 없음(데이터 미갱신·달력 대기·국면 없음·앵커 월 전·짝 원장 대기) · 4 동시 실행 잠금 중 · 1 그 밖의 오류
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { updateLog as r36UpdateLog, setLogPath as setR36LogPath } from './r36_shadow_log.mjs';
import { r39Update as r39UpdateFn, setLogPath as setR39LogPath } from './r39_kr_c1_shadow_log.mjs';
import { checkLiveSnapshot, readJsonFile, sha256File } from './lib/live-update-guard.mjs';
import { openLedgerGate, closeLedgerGate, verifyP0Evidence as verifyP0EvidenceGate, LedgerWriteBlocked } from './lib/ledger-gate.mjs';
import { verifyFreezeIntegrity } from './lib/ledger-input-freeze.mjs';
import { missingSeasonMonths } from './lib/season-table.mjs';
import {
  resolveAccountsMonthEnds,
  expectedLastSession,
  loadCalendar,
  calendarStamp,
  monthDiff,
  monthKeyOf,
  requiredMarkets,
  accountMarket,
  sealEarliest,
} from './lib/month-end.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const DATA_PATH = path.join(DATA_DIR, 'backtest.json');
const FIXTURE_PATH = path.join(DATA_DIR, 'r38-kr-locked-fixture.json');
const LOCK_PATH = path.join(DATA_DIR, '.shadow-month.lock');
const P0_EVIDENCE_PATH = path.join(DATA_DIR, 'roadmap-90-p0-evidence.json');

export const LEDGERS = {
  '36r': {
    key: '36r',
    ledgerId: 'r36-shadow-log',
    ledgerPath: path.join(DATA_DIR, 'r36-shadow-log.json'),
    statusPath: path.join(DATA_DIR, 'shadow-month-status-36r.json'),
    runLogPath: path.join(DATA_DIR, 'shadow-month-runs-36r.json'),
    /* 로드맵 90 0단계 — 36R 두 계좌는 각자의 필수 시장 자료로 검증한다. */
    accounts: ['us-direct', 'us-isa'],
    anchorMonth: '2026-12',
    anchorMarket: 'XNYS',
    setLogPath: (p) => setR36LogPath(p),
    updater: (opts) => r36UpdateLog(opts),
  },
  '39r': {
    key: '39r',
    ledgerId: '38R-kr-c1-shadow',
    ledgerPath: path.join(DATA_DIR, 'r39-kr-c1-shadow-log.json'),
    statusPath: path.join(DATA_DIR, 'shadow-month-status-39r.json'),
    runLogPath: path.join(DATA_DIR, 'shadow-month-runs-39r.json'),
    /* 로드맵 90 0단계 — 국내 C1 은 국내 시장(XKRX)을 따로 검증한다. */
    accounts: ['kospi-isa'],
    anchorMonth: '2026-12',
    anchorMarket: 'XKRX',
    setLogPath: (p) => setR39LogPath(p),
    updater: (opts) => r39UpdateFn(opts),
  },
};

export const MONTH_KEY_SEP = '/';
export const OUTLIER_MONTHLY_PCT = 60; // 월 단위가치 변동 절대값 60% 초과 = 이상치

/** 실행 파일이 쓰는 파일 경로(드라이런이면 임시, 모의면 모의 경로). */
const CTX = { mode: 'real', dryRun: false, writes: [] };

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const toIso = (d) => (d instanceof Date ? d.toISOString() : new Date(d).toISOString());

function writeJson(file, obj, { pretty = 1, newline = false } = {}) {
  if (CTX.dryRun) {
    CTX.writes.push({ file, dryRun: true, bytes: Buffer.byteLength(JSON.stringify(obj)) });
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(obj, null, pretty)}${newline ? '\n' : ''}`);
  CTX.writes.push({ file, dryRun: false, bytes: Buffer.byteLength(JSON.stringify(obj)) });
}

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
    version: 2,
    mode: 'real',
    ledgerId,
    status: 'idle',
    observationMonth: null,
    observationCount: 0,
    anchor: null,
    lastLedgerSha256: null,
    lastDataSha256: null,
    calendar: null,
    records: [],
    stateHistory: [],
    firstRunReview: {
      required: true,
      confirmed: false,
      confirmedAt: null,
      confirmedBy: null,
      note: '최초 1회 실행 결과는 사람이 확인한다(강제 승인 아님·확인 로그만 남김). `node tools/record_shadow_month.mjs --confirm-first-run` 으로 확인을 기록한다.',
    },
    p0: null,
    updatedAt: null,
  };
}

function loadStatus(statusPath, ledgerId) {
  let s = null;
  if (fs.existsSync(statusPath)) s = readJsonFile(statusPath);
  else if (CTX.dryRun && path.basename(statusPath) && fs.existsSync(path.join(DATA_DIR, path.basename(statusPath)))) {
    /* 드라이런은 저장소의 상태 파일을 읽어 '지금 기록하면 어떻게 되는지'를 계산한다(쓰지는 않는다). */
    s = readJsonFile(path.join(DATA_DIR, path.basename(statusPath)));
  }
  if (!s) return newStatus(ledgerId);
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
 * 직전 월말 '포트폴리오 상태' 지문 — 마지막 확정 관측의 보유·단위가치·비중 상태 + 원장 설정.
 *  로드맵 90 0단계(B‑⑥′): 과거 개정자료가 섞여도 **이전 관측·직전 월말 상태**가 변하지 않았음을
 *  실행 로그에 남기고, 변하면 차단한다.
 */
export function portfolioStateDigest(ledger) {
  if (!ledger) return null;
  const obs = (ledger.observations || []).filter((o) => !o.held);
  const last = obs.at(-1) ?? null;
  const state = last
    ? {
      observation: last.observation ?? null,
      date: last.date ?? null,
      month: last.month ?? null,
      c1: last.c1 ?? null,
      l0: last.l0 ?? null,
      w1: last.w1 ?? null,
      accounts: last.accounts ?? null,
      holdings: last.holdings ?? null,
      weights: last.weights ?? null,
      unitValueLast: last.unitValueLast ?? null,
      cash: last.cash ?? null,
    }
    : null;
  const config = {
    c1: ledger.c1 ?? null,
    comparison: ledger.comparison ?? null,
    thresholds: ledger.thresholds ?? null,
    separation: ledger.separation ?? null,
    preregistration: ledger.preregistration ?? null,
    dataSource: ledger.dataSource ?? null,
    baseline: ledger.baseline
      ? { ...ledger.baseline, dataBuiltAt: undefined, dataSha256: undefined }
      : null,
  };
  return sha256(JSON.stringify({ state, config }));
}

/** 원장의 '불변이어야 하는' 설정 블록(실행마다 갱신되는 필드는 제외). */
export const IMMUTABLE_BLOCKS = ['c1', 'comparison', 'thresholds', 'separation', 'preregistration', 'dataSource', 'parameters', 'execution'];
/** 뒤에 더하기만 하는 목록 — 이미 있는 줄은 바뀌거나 빠질 수 없다. */
export const APPEND_ONLY_LISTS = ['ledger', 'evaluations', 'changeLog'];

/**
 * 원장 전이 검증(순수 함수) — before/after 원장 객체를 비교한다.
 * 앵커 불변, 기존 관측 불변, 중복 월, 월 순서, 이상치(월 단위가치 변동 ±60% 초과), 미래 월 관측,
 * O번호(달력 월 차이) 일치를 막는다.
 */
export function validateLedgerTransition({ ledgerId, before, after, dueMonth = null, outlierPct = OUTLIER_MONTHLY_PCT, anchorMonth = '2026-12', anchorExpected = null, anchorMarket = null }) {
  const errors = [];
  const info = { newRecords: [], held: [], anchorCreated: null, observationNumber: [], stateDigestBefore: null, stateDigestAfter: null, baselineUnchanged: null };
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
    if (afterAnchor.slice(0, 7) !== anchorMonth) errors.push(`새 앵커가 ${anchorMonth} 의 마지막 거래일이 아니다: ${afterAnchor}`);
    /* 로드맵 90 0단계 — 앵커는 **거래소 달력의 그 달 마지막 세션**이어야 한다(휴장·지연 보정 금지). */
    if (anchorExpected && afterAnchor !== anchorExpected) {
      errors.push(`새 앵커가 ${anchorMarket ?? ''} 달력의 ${anchorMonth} 마지막 세션(${anchorExpected})이 아니다: ${afterAnchor}`);
    }
  }

  /* 직전 월말 포트폴리오 상태·사전등록 설정 불변(B‑⑥′) */
  info.stateDigestBefore = portfolioStateDigest(before ?? null);
  info.stateDigestAfter = portfolioStateDigest(after);
  for (const key of IMMUTABLE_BLOCKS) {
    if (before?.[key] === undefined) continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(after?.[key])) {
      errors.push(`원장 설정 변조: ${key} — 직전 월말·사전등록 설정은 불변이다`);
    }
  }
  for (const key of APPEND_ONLY_LISTS) {
    const a = Array.isArray(before?.[key]) ? before[key] : [];
    const b = Array.isArray(after?.[key]) ? after[key] : [];
    if (b.length < a.length) errors.push(`기존 기록 삭제: ${key} ${a.length} → ${b.length}`);
    else if (a.length && JSON.stringify(b.slice(0, a.length)) !== JSON.stringify(a)) errors.push(`기존 기록 변조: ${key} — 이미 있는 줄은 바꿀 수 없다`);
  }
  if (before?.baseline) {
    /* 기준선은 한 번 채워지면 불변이다 — null → 값(첫 확정에서 shadowStart 를 채우는 것)은 허용하고,
     * 값이 다른 값으로 바뀌거나 지워지면 차단한다. 실행마다 갱신되는 dataBuiltAt·dataSha256 은 제외. */
    const skip = new Set(['dataBuiltAt', 'dataSha256']);
    let changed = [];
    for (const key of new Set([...Object.keys(before.baseline), ...Object.keys(after?.baseline ?? {})])) {
      if (skip.has(key)) continue;
      const a = before.baseline[key] ?? null;
      const b = after?.baseline?.[key] ?? null;
      if (a == null && b != null) continue;
      if (JSON.stringify(a) !== JSON.stringify(b)) changed.push(key);
    }
    info.baselineUnchanged = changed.length === 0;
    if (changed.length) errors.push(`원장 기준선(baseline) 변조: ${changed.join(', ')} — 기준점·시작일은 불변이다`);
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

  /* O번호 = 달력 월 차이(빠진 달 건너뛰기·뒷달 확정 금지) */
  const nonHeld = afterObs.filter((o) => !o.held);
  nonHeld.forEach((o, i) => {
    const mk = o.month ?? monthKeyOf(o.date);
    const want = monthDiff(anchorMonth, mk);
    if (want == null) {
      errors.push(`관측 월 키 형식 오류: ${mk}`);
      return;
    }
    info.observationNumber.push({ month: mk, recorded: o.observation ?? null, expected: want });
    if (o.observation != null && Number(o.observation) !== want) {
      errors.push(`O번호 불일치: ${ledgerId}/${mk} O${o.observation} ≠ 달력 월 차이 O${want} — 빠진 달을 건너뛴 기록은 인정하지 않는다`);
    }
    if (want !== i) {
      errors.push(`월 연속성 위반: ${ledgerId}/${mk} 은 앵커(${anchorMonth}) 기준 O${want} 인데 목록 ${i}번째다 — 빠진 달 건너뛰기 금지`);
    }
  });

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
    }
    if (dueMonth && mk > dueMonth) errors.push(`미래 월 관측 차단: ${mk} > 당월 대상 ${dueMonth}`);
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
  }
  /* 보류는 확정 관측과 별도 이력(`heldAttempts`)에 남는다. 새 보류 시도도 'held'로 보고한다. */
  const beforeHeld = Array.isArray(before?.heldAttempts) ? before.heldAttempts : [];
  const afterHeld = Array.isArray(after.heldAttempts) ? after.heldAttempts : [];
  for (const h of afterHeld) {
    const isNew = !beforeHeld.some((x) => x.month === h.month && x.attempt === h.attempt);
    if (isNew) info.held.push({ date: h.date, month: h.month, reason: h.reason ?? '결측 — 관측 보류' });
  }

  return { ok: errors.length === 0, errors, info };
}

/**
 * 계좌별·시장별 월말 판정 — 로드맵 90 0단계 핵심.
 *  36R 두 계좌는 각자의 필수 시장 자료(us-direct·us-isa → XNYS)로, 39R C1 은 국내 시장(XKRX)으로
 *  따로 검증한다. 한 계좌라도 그 달을 확정하지 못하면 그 달은 기록하지 않는다.
 *
 * @returns {{fresh:boolean, dueMonth, accounts, perAccount, observation, pending, reason, calendarVersion}}
 */
export function ledgerMonthStatus({ data, ledger, dueMonth, calendar, calendarVersion, accounts = null }) {
  const list = accounts ?? ledger.accounts ?? null;
  if (!list || !list.length) return { fresh: false, dueMonth, reason: '원장에 계좌 매핑 없음', perAccount: {}, observation: null, pending: null, calendarVersion };
  const accountDates = {};
  for (const a of list) {
    const acc = data.accounts?.[a];
    if (!acc) {
      return { fresh: false, dueMonth, reason: `${a} 계좌 데이터가 data/backtest.json 에 없다`, perAccount: {}, observation: null, pending: null, calendarVersion };
    }
    /* 대상 월 이후만 본다 — 과거 연도를 달력으로 다시 검증할 필요가 없다(달력은 그 해 것만 있으면 된다). */
    const all = Array.isArray(acc.dates) ? acc.dates : [];
    accountDates[a] = all.filter((d) => d >= `${dueMonth}-01`);
  }
  const resolved = resolveAccountsMonthEnds({ accountDates, accounts: list, calendar, calendarVersion, anchorMonth: ledger.anchorMonth ?? '2026-12' });
  const observation = (resolved.observations || []).find((o) => o.month === dueMonth) ?? null;
  const pending = resolved.pending && resolved.pending.month === dueMonth ? resolved.pending : null;
  const markets = list.map((a) => ({ account: a, ...accountMarket(a) })).map((m) => ({ account: m.account, market: m.markets[0], timezone: m.timezone, priceSource: m.priceSource }));
  if (observation) {
    return { fresh: true, dueMonth, reason: null, observation, pending: null, perAccount: resolved.perAccount, accounts: list, markets, calendarVersion };
  }
  const lastOf = (a) => (data.accounts?.[a]?.dates ?? []).at(-1) ?? null;
  const reason = pending?.reason
    ?? (resolved.pending
      ? `달력 대기: ${resolved.pending.month} ${resolved.pending.reason}`
      : `대상 월 ${dueMonth} 의 달력 판정 불가`);
  return {
    fresh: false,
    dueMonth,
    reason,
    observation: null,
    pending: pending ?? resolved.pending ?? null,
    perAccount: resolved.perAccount,
    accounts: list,
    markets,
    calendarVersion,
    lastDates: Object.fromEntries(list.map((a) => [a, lastOf(a)])),
    blocked: Boolean(pending?.blocked),
  };
}

function readRunLog(p) {
  if (fs.existsSync(p)) return readJsonFile(p);
  if (CTX.dryRun) {
    const fallback = path.join(DATA_DIR, path.basename(p));
    if (fs.existsSync(fallback)) return readJsonFile(fallback);
  }
  return { kind: 'shadow-month-run-log', version: 1, runs: [] };
}
function appendRunLog(p, run, at) {
  const log = readRunLog(p);
  log.runs.push(run);
  if (log.runs.length > 120) log.runs = log.runs.slice(-120);
  log.updatedAt = at;
  writeJson(p, log, { newline: true });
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
 * P0 증빙 검증 — 자동 실행 전 조건(로드맵 90 0단계).
 *  v34 P0-1: 구현을 `tools/lib/ledger-gate.mjs` 로 옮겼다. 하위 기록기도 같은 함수로 막기 위해
 *  여기서는 재수출만 한다(기존 호출·테스트 이름 유지).
 */
export const verifyP0Evidence = verifyP0EvidenceGate;

function gitHead() {
  try {
    return execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

/**
 * 한 원장 처리. 테스트에서 경로·updater·now 를 주입할 수 있도록 옵션을 받는다.
 */
export function processLedger({
  ledgerId,
  ledgerPath,
  statusPath,
  runLogPath,
  updater,
  dueMonth,
  now,
  runMeta,
  checkLive = true,
  root = ROOT,
  fixturePath = FIXTURE_PATH,
  calendar = null,
  calendarVersion = null,
  calendarMeta = null,
  anchorMonth = '2026-12',
  approveO0 = false,
  mode = 'real',
  setPath = null,
  anchorMarket = null,
  evidenceFile = null,
}) {
  const at = toIso(now);
  /* v34 P0-1 — 기록 경로 단일 게이트. 실제 원장이면 증빙·O0 승인을 여기서 다시 확인하고,
   *  모의·드라이런이면 실제 원장 경로가 아닐 때만 연다. 실패하면 아무것도 쓰지 않고 끝낸다. */
  const beforeRawForGate = fs.existsSync(ledgerPath) ? fs.readFileSync(ledgerPath, 'utf8') : null;
  const beforeForGate = beforeRawForGate ? JSON.parse(beforeRawForGate) : null;
  try {
    openLedgerGate({
      ledgerPath,
      mode,
      root,
      evidenceFile,
      dataPath: path.join(root, 'data', 'backtest.json'),
      approveO0,
      requireO0: !beforeForGate?.anchor,
      purpose: `record_shadow_month:${ledgerId}:${dueMonth}`,
    });
  } catch (err) {
    if (err instanceof LedgerWriteBlocked) {
      const errors = err.details?.errors?.length ? err.details.errors : [err.message];
      appendRunLog(runLogPath, { at, ledgerId, dueMonth, mode, ...runMeta, status: 'blocked', scheduleStatus: 'blocked', newObservations: [], held: [], errors }, at);
      return { ledgerId, status: 'blocked', changed: false, errors, exitCode: 2, newObservations: [], held: [] };
    }
    throw err;
  }
  try {
  const status = loadStatus(statusPath, ledgerId);
  status.mode = mode;
  const beforeRaw = fs.existsSync(ledgerPath) ? fs.readFileSync(ledgerPath, 'utf8') : null;
  const before = beforeRaw ? JSON.parse(beforeRaw) : null;
  /* v35 4항목 — 저장된 동결본을 쓰기 전에 본문 해시를 재계산한다. 변조(과거 날짜·가격·환율·국면 신호)면
   *  상태·원장 파일을 하나도 건드리지 않고 차단한다. */
  if (before?.inputFreeze) {
    const fz = verifyFreezeIntegrity(before.inputFreeze, '원장 inputFreeze');
    if (!fz.ok) {
      return { ledgerId, status: 'blocked', changed: false, errors: [`입력 동결 본문 변조 차단: ${fz.note}`], exitCode: 2, newObservations: [], held: [] };
    }
  }
  const beforeSha = beforeRaw ? sha256(beforeRaw) : null;
  const dataRaw = fs.readFileSync(path.join(root, 'data', 'backtest.json'));
  const dataSha = sha256(dataRaw);
  const dataBuiltAt = JSON.parse(dataRaw.toString('utf8')).meta?.builtAt ?? null;

  const baseRun = {
    at,
    ledgerId,
    dueMonth,
    mode,
    ...runMeta,
    dataSha256: dataSha,
    dataBuiltAt,
    ledgerSha256Before: beforeSha,
    calendar: calendarMeta ?? null,
  };

  /* ② 멱등 — 대상 월이 이미 final 기록이고 원장 해시도 그대로면 재기록 없이 noop */
  const dueKey = recordKey(ledgerId, dueMonth);
  if (status.records.some((r) => r.key === dueKey) && status.lastLedgerSha256 === beforeSha) {
    pushState(status, status.status === 'blocked' ? 'final' : status.status, at, { event: 'idempotent_noop', dueMonth });
    writeJson(statusPath, status);
    const res = { ledgerId, status: 'noop', changed: false, errors: [], exitCode: 0, newObservations: [], held: [] };
    appendRunLog(runLogPath, { ...baseRun, status: 'noop', scheduleStatus: 'ok', ledgerSha256After: beforeSha, newObservations: [], held: [], errors: [], note: '이미 기록된 관측월 — 멱등 재실행(변경 없음)' }, at);
    return res;
  }

  /* ① pending */
  pushState(status, 'pending', at, { event: 'record_start', dueMonth, ledgerSha256Before: beforeSha });
  status.observationMonth = dueMonth;
  status.calendar = calendarMeta ?? status.calendar ?? null;
  writeJson(statusPath, status);

  /* 원자성 — 원장 **사본**에 먼저 쓰고 검증을 통과한 뒤 rename 으로 확정한다.
   *  검증 실패·갱신기 오류 때 원본 파일은 한 바이트도 바뀌지 않는다(원복 쓰기도 필요 없다). */
  const workPath = `${ledgerPath}.next`;
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  if (beforeRaw != null) fs.writeFileSync(workPath, beforeRaw);
  else fs.rmSync(workPath, { force: true });
  if (typeof setPath === 'function') setPath(workPath);

  let updaterError = null;
  let updaterRes = null;
  try {
    updaterRes = updater();
  } catch (err) {
    updaterError = err;
  }
  if (typeof setPath === 'function') setPath(ledgerPath);
  if (updaterError) {
    fs.rmSync(workPath, { force: true });
    pushState(status, 'blocked', at, { event: 'updater_error', error: updaterError.message });
    writeJson(statusPath, status);
    appendRunLog(runLogPath, { ...baseRun, status: 'blocked', scheduleStatus: 'blocked', ledgerSha256After: beforeSha, newObservations: [], held: [], errors: [`updater_error: ${updaterError.message}`] }, at);
    return { ledgerId, status: 'blocked', changed: false, errors: [updaterError.message], exitCode: 2, newObservations: [], held: [] };
  }

  const afterRaw = fs.existsSync(workPath) ? fs.readFileSync(workPath, 'utf8') : beforeRaw;
  const afterSha = afterRaw == null ? null : sha256(afterRaw);
  const after = afterRaw == null ? {} : JSON.parse(afterRaw);

  /* ⑤⑥ 커밋 전 검증 — 앵커·중복·이상치·O번호. 실패 시 원장 원복. */
  const anchorExpected = calendar && anchorMarket
    ? expectedLastSession({ market: anchorMarket, monthKey: anchorMonth, calendar, calendarVersion }).date
    : null;
  const v = validateLedgerTransition({ ledgerId, before: before ?? { observations: [] }, after, dueMonth, anchorMonth, anchorExpected, anchorMarket });
  /* 실제 O0 기록은 별도 승인 필요(로드맵 90 0단계). 모의·드라이런은 승인 없이 계산만 한다. */
  if (v.ok && v.info.anchorCreated && mode === 'real' && !approveO0) {
    v.ok = false;
    v.errors.push('실제 O0(첫 앵커) 기록은 별도 승인이 필요하다 — --approve-o0 없이는 원장에 쓰지 않는다(원장 원복)');
  }
  if (!v.ok) {
    fs.rmSync(workPath, { force: true });
    pushState(status, 'blocked', at, { event: 'validation_blocked', errors: v.errors });
    writeJson(statusPath, status);
    appendRunLog(runLogPath, { ...baseRun, status: 'blocked', scheduleStatus: 'blocked', ledgerSha256After: beforeSha, newObservations: [], held: [], errors: v.errors }, at);
    return { ledgerId, status: 'blocked', changed: false, errors: v.errors, exitCode: 2, newObservations: [], held: [] };
  }

  /* 원자적 확정 — 검증 통과분만 원장 자리로 옮긴다(같은 디렉터리 rename). */
  let finalSha = beforeSha;
  if (afterRaw != null && afterSha !== beforeSha) {
    fs.renameSync(workPath, ledgerPath);
    finalSha = sha256(fs.readFileSync(ledgerPath));
  } else {
    fs.rmSync(workPath, { force: true });
    finalSha = beforeSha;
  }

  /* validated */
  pushState(status, 'validated', at, { event: 'validated', newRecords: v.info.newRecords.length, held: v.info.held.length });
  writeJson(statusPath, status);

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
      observation: o.observation ?? monthDiff(anchorMonth, mk),
      date: o.date,
      status: 'final',
      recordedAt: at,
      source: v.info.newRecords.some((r) => r.date === o.date) ? 'recorded' : 'recovered',
    });
  }
  status.observationCount = after.observationCount ?? null;
  status.anchor = after.anchor?.date ?? null;
  status.lastLedgerSha256 = finalSha;
  status.lastDataSha256 = dataSha;
  status.observationMonth = dueMonth;

  const hasDueRecord = status.records.some((r) => r.key === dueKey);
  const heldDue = v.info.held.some((h) => h.month === dueMonth);
  const finalState = (v.info.newRecords.length > 0 || hasDueRecord || heldDue) ? 'final' : 'idle';
  pushState(status, finalState, at, {
    event: 'finalized',
    newRecords: v.info.newRecords.length,
    held: v.info.held.length,
    ledgerSha256After: finalSha,
    ...(heldDue ? { note: '결측으로 대상 월 관측 보류(held) — 보간·대체 없음' } : {}),
  });
  writeJson(statusPath, status);

  const firstRun = status.records.length > 0 && status.firstRunReview && !status.firstRunReview.confirmed;
  const scheduleStatus = v.info.held.length > 0 ? 'source_missing_held' : 'ok';
  appendRunLog(runLogPath, {
    ...baseRun,
    status: finalState,
    scheduleStatus,
    ledgerSha256After: finalSha,
    newObservations: v.info.newRecords,
    held: v.info.held,
    anchorCreated: v.info.anchorCreated,
    stateDigestBefore: v.info.stateDigestBefore,
    stateDigestAfter: v.info.stateDigestAfter,
    stateDigestUnchanged: v.info.stateDigestBefore === v.info.stateDigestAfter,
    observationCount: status.observationCount,
    observationNumbers: v.info.observationNumber,
    firstRun,
    firstRunReview: firstRun ? '사람 확인 대기(강제 승인 아님 — --confirm-first-run 으로 확인 로그)' : undefined,
    errors: [],
    note: updaterRes?.note ?? null,
  }, at);

  return {
    ledgerId,
    status: finalState,
    changed: beforeSha !== finalSha,
    errors: [],
    exitCode: 0,
    newObservations: v.info.newRecords,
    held: v.info.held,
    observationCount: status.observationCount,
    firstRun,
    scheduleStatus,
  };
  } finally {
    closeLedgerGate();
  }
}

/** 최초 1회 사람 확인 로그 기록(강제 승인 아님). */
export function confirmFirstRun({ ledgerId, statusPath, by, now }) {
  const status = loadStatus(statusPath, ledgerId);
  const at = toIso(now);
  status.firstRunReview = { ...status.firstRunReview, required: true, confirmed: true, confirmedAt: at, confirmedBy: by ?? 'unknown' };
  pushState(status, status.status, at, { event: 'first_run_confirmed', by: by ?? 'unknown' });
  writeJson(statusPath, status);
  return status;
}

/** 실행 경로 만들기 — 실제 / 모의 / 드라이런(임시). */
function prepareTargets({ mode, mockDir, root = ROOT }) {
  const targets = {};
  for (const [k, c] of Object.entries(LEDGERS)) {
    const rel = (p) => path.join(root, path.relative(ROOT, p));
    const base = mode === 'real' ? null : mockDir;
    targets[k] = mode === 'real'
      ? { ...c, ledgerPath: rel(c.ledgerPath), statusPath: rel(c.statusPath), runLogPath: rel(c.runLogPath) }
      : {
        ...c,
        ledgerPath: path.join(base, path.basename(c.ledgerPath)),
        statusPath: path.join(base, path.basename(c.statusPath)),
        runLogPath: path.join(base, path.basename(c.runLogPath)),
      };
  }
  return targets;
}

function seedMockLedger(target, sourcePath) {
  if (fs.existsSync(target.ledgerPath)) return;
  fs.mkdirSync(path.dirname(target.ledgerPath), { recursive: true });
  if (fs.existsSync(sourcePath)) {
    fs.copyFileSync(sourcePath, target.ledgerPath);
    return;
  }
  fs.writeFileSync(target.ledgerPath, JSON.stringify({ observations: [] }, null, 1));
}

/** 원장 하나 실행 — 실제 기록과 예행이 같은 코드를 쓴다. */
function runLedger({ k, c, dueMonth, now, runMeta, cal, calMeta, approveO0, mode, evidenceFile = null }) {
  c.setLogPath(c.ledgerPath);
  try {
    return processLedger({
      ledgerId: c.ledgerId, ledgerPath: c.ledgerPath, statusPath: c.statusPath, runLogPath: c.runLogPath,
      updater: () => c.updater({ upToMonth: dueMonth }), dueMonth, now, runMeta, calendar: cal.calendar, calendarVersion: cal.version,
      calendarMeta: calMeta, anchorMonth: LEDGERS[k].anchorMonth, approveO0, mode,
      setPath: LEDGERS[k].setLogPath, anchorMarket: LEDGERS[k].anchorMarket,
      evidenceFile,
    });
  } finally {
    c.setLogPath(LEDGERS[k].ledgerPath);
  }
}

/** 실제 원장에 쓰기 전 예행 — 임시 디렉터리에서 같은 입력으로 돌려 하나라도 막히면 사유를 돌려준다. */
function rehearse({ plan, dueMonth, now, runMeta, cal, calMeta }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-month-rehearse-'));
  const saved = CTX.writes;
  CTX.writes = [];
  const bad = [];
  try {
    const targets = prepareTargets({ mode: 'mock', mockDir: dir });
    for (const { k } of plan) {
      seedMockLedger(targets[k], LEDGERS[k].ledgerPath);
      const res = runLedger({ k, c: targets[k], dueMonth, now, runMeta, cal, calMeta, approveO0: false, mode: 'mock' });
      const recorded = res.newObservations.some((o) => o.month === dueMonth) || res.status === 'noop';
      if (res.status === 'blocked') bad.push(`${targets[k].ledgerId}: ${res.errors.join(' / ')}`);
      else if (!recorded) bad.push(`${targets[k].ledgerId}: ${dueMonth} 관측이 만들어지지 않았다(${res.held.length ? '결측 보류' : res.status})`);
    }
  } finally {
    CTX.writes = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return bad;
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

  /* 실행 모드 — 기본은 실제 원장(게이트 통과 필요). 드라이런은 임시 디렉터리에서만 계산한다. */
  const dryRun = args.includes('--dry-run');
  const mockArg = getArg('mock-dir');
  const sandbox = dryRun ? fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-month-dry-')) : mockArg ? path.resolve(mockArg) : null;
  const mode = dryRun ? 'dry-run' : mockArg ? 'mock' : 'real';
  CTX.mode = mode;
  CTX.dryRun = dryRun;
  const approveO0 = args.includes('--approve-o0');
  const allowPartialO0 = args.includes('--allow-partial-o0');

  if (mode !== 'dry-run' && sandbox) fs.mkdirSync(sandbox, { recursive: true });

  const cleanup = () => {
    if (dryRun && sandbox) {
      try { fs.rmSync(sandbox, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  };

  /* ③ 동시 실행 잠금 — 드라이런은 잠금 파일도 만들지 않는다(쓰기 없음). */
  const lockPath = mode === 'real' ? LOCK_PATH : sandbox ? path.join(sandbox, '.shadow-month.lock') : LOCK_PATH;
  if (!dryRun && !acquireLock(lockPath, { pid: process.pid, at, only, mode })) {
    const msg = `이미 실행 중입니다(${path.relative(ROOT, lockPath)} 존재) — 아무것도 쓰지 않고 종료합니다.`;
    console.error(msg);
    if (process.env.GITHUB_ACTIONS) console.log(`::error::${msg}`);
    process.exit(4);
  }

  let o0Approved = approveO0;
  /* 실행 본체 — 잠금 해제·임시 정리가 반드시 실행되도록 process.exit 대신 반환값을 쓴다. */
  const runOnce = () => {
    let exitCode = 0;
    const dueMonth = dueArg ?? dueMonthFromNow(now);
    const cal = loadCalendar({ root: ROOT });
    const calMeta = { ...calendarStamp(cal.calendar, { file: cal.file, sha256: cal.sha256, tableHash: cal.tableHash, integrity: cal.integrity }), error: cal.error, checkedAt: at };
    if (!cal.calendar) console.error(`거래소 달력 없음/오류: ${cal.error}`);
    if (cal.calendar && cal.integrity === 'mismatch') {
      console.error('[경고] 거래소 달력 테이블 해시가 versionHash 와 다르다 — 표를 고친 뒤 version/versionHash 를 함께 갱신한다');
    }

    /* 자동 실행 전 조건 — 실제 원장에 쓰기 전에 P0 증빙·데이터 스냅숏 대조(로드맵 90 0단계). */
    if (mode === 'real') {
      const dataSha = sha256File(DATA_PATH);
      const ev = verifyP0Evidence({ file: getArg('p0-evidence') ?? P0_EVIDENCE_PATH, dataSha256: dataSha, currentCommit: gitHead(), approveO0, root: ROOT });
      if (!ev.ok) {
        const msg = `P0 검증 게이트 실패 — 실제 원장에 쓰지 않는다: ${ev.errors.join(' / ')}`;
        console.error(msg);
        if (process.env.GITHUB_ACTIONS) console.log(`::error::${msg}`);
        console.log(' → 쓰기 없는 드라이런: node tools/record_shadow_month.mjs --dry-run');
        return 2;
      }
      if (ev.warnings.length) for (const w of ev.warnings) console.error(`[경고] ${w}`);
      /* 증빙에 O0 승인이 있으면 그 승인을 따른다(사람이 남긴 승인 기록). */
      if (ev.evidence?.o0Approved === true) o0Approved = true;
    }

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
      const runMeta = {
        workflow: process.env.GITHUB_WORKFLOW ?? null,
        event: process.env.GITHUB_EVENT_NAME ?? null,
        actor: process.env.GITHUB_ACTOR ?? null,
        commit: process.env.GITHUB_SHA ?? null,
        runId: process.env.GITHUB_RUN_ID ?? null,
      };
      const targets = prepareTargets({ mode, mockDir: sandbox });

      /* ⓕ 앵커 월 전 — 기록할 것이 없는데 정상 종료하면 봉인된 것으로 오해한다. */
      const early = selected.filter((k) => dueMonth < LEDGERS[k].anchorMonth);
      if (early.length) {
        const eta = sealEarliest({ calendar: cal.calendar, calendarVersion: cal.version });
        const msg = `아직 봉인할 수 없다 — 지금 실행하면 대상 월이 ${dueMonth} 이고 O0 는 ${LEDGERS[early[0]].anchorMonth} 월말이다. 원장에는 아무것도 쓰지 않았다. 가장 이른 시각: ${eta.text}`;
        console.error(msg);
        if (process.env.GITHUB_ACTIONS) console.log(`::warning::${msg}`);
        return 3;
      }

      /* 기록 가능 여부를 원장마다 먼저 모두 본다 — 계좌별·시장별 월말 판정 + 국면 표 완비. */
      const plan = selected.map((k) => {
        const c = targets[k];
        const stamp = ledgerMonthStatus({ data, ledger: LEDGERS[k], dueMonth, calendar: cal.calendar, calendarVersion: cal.version });
        const src = fs.existsSync(c.ledgerPath) ? c.ledgerPath : LEDGERS[k].ledgerPath;
        const led = fs.existsSync(src) ? readJsonFile(src) : null;
        const frozenTo = led?.inputFreeze?.asOfDate?.slice(0, 7) ?? null;
        const gap = missingSeasonMonths(data.macro?.seasons, frozenTo ? nextMonth(frozenTo) : LEDGERS[k].anchorMonth, dueMonth);
        if (stamp.fresh && gap.length) {
          stamp.fresh = false;
          stamp.reason = `국면 표(macro.seasons)에 ${gap.join(', ')} 이 없다 — 대체 국면으로 기록하지 않는다(다음 update-data 뒤 재시도)`;
          stamp.lastDates = Object.fromEntries((LEDGERS[k].accounts ?? []).map((a) => [a, (data.accounts?.[a]?.dates ?? []).at(-1) ?? null]));
        }
        return { k, c, stamp, needsO0: !led?.anchor };
      });

      /* ⓔ 짝 봉인 — O0 는 두 원장이 모두 준비됐을 때만 쓴다. */
      const o0Plan = plan.filter((p) => p.needsO0);
      let holdPair = null;
      if (o0Plan.length && !allowPartialO0) {
        const waiting = plan.filter((p) => !p.stamp.fresh);
        const ready = o0Plan.filter((p) => p.stamp.fresh);
        if (selected.length > 1 && ready.length && waiting.length) {
          holdPair = `짝 원장 대기 — ${waiting.map((p) => `${p.c.ledgerId}(${p.stamp.reason})`).join(' / ')} 가 준비될 때까지 O0 를 쓰지 않는다. 한쪽만 먼저 봉인하려면 --allow-partial-o0`;
        } else if (selected.length > 1 && !waiting.length && mode === 'real') {
          const bad = rehearse({ plan, dueMonth, now, runMeta, cal, calMeta });
          if (bad.length) {
            console.error(`예행 실패 — 두 원장 모두 쓰지 않는다: ${bad.join(' / ')} (한쪽만 먼저 봉인하려면 --allow-partial-o0)`);
            if (process.env.GITHUB_ACTIONS) console.log(`::error::예행 실패: ${bad.join(' / ')}`);
            return 2;
          }
          console.log('예행 통과 — 같은 입력으로 두 원장이 모두 검증을 통과했다. 실제 원장에 기록한다.');
        }
      }
      if (selected.length === 1 && o0Plan.length && mode === 'real') {
        console.error(`[주의] --only=${only} — O0 를 한 원장에만 기록한다. 다른 원장을 기록하기 전까지 화면에는 '부분 봉인'으로 표시된다.`);
      }

      for (const { k, c, stamp, needsO0 } of plan) {
        if (holdPair && needsO0 && stamp.fresh) {
          stamp.fresh = false;
          stamp.reason = holdPair;
        }
        const runBase = {
          at, ledgerId: c.ledgerId, dueMonth, mode, ...runMeta,
          calendar: { version: cal.version, sha256: cal.sha256, file: cal.file },
          monthEnd: {
            fresh: stamp.fresh,
            markets: stamp.markets ?? null,
            perAccount: stamp.accounts ? Object.fromEntries(stamp.accounts.map((a) => [a, { market: stamp.perAccount[a]?.market, lastDate: stamp.perAccount[a]?.lastByMonth?.get(dueMonth) ?? null, pending: stamp.perAccount[a]?.pending ?? null, observation: (stamp.perAccount[a]?.observations ?? []).find((o) => o.month === dueMonth) ?? null }])) : null,
            observation: stamp.observation,
            pending: stamp.pending ? { month: stamp.pending.month, market: stamp.pending.market ?? null, verification: stamp.pending.verification ?? null, expectedLastSession: stamp.pending.expectedLastSession ?? null, reason: stamp.pending.reason } : null,
          },
        };
        if (!stamp.fresh) {
          /* ⑦ 스케줄 장애/데이터 지연/달력 대기 — 원장을 건드리지 않고 '운용 불가능'으로도 판정하지 않는다. */
          const status = loadStatus(c.statusPath, c.ledgerId);
          status.mode = mode;
          pushState(status, status.status, at, { event: 'source_not_refreshed', dueMonth, reason: stamp.reason, blocked: Boolean(stamp.blocked) });
          status.calendar = calMeta;
          writeJson(c.statusPath, status);
          appendRunLog(c.runLogPath, { ...runBase, status: 'source_not_refreshed', scheduleStatus: 'source_not_refreshed', lastDataDate: stamp.lastDates ?? null, errors: [], note: stamp.reason }, at);
          console.error(`[${c.ledgerId}] source_not_refreshed: ${stamp.reason}`);
          if (stamp.blocked) exitCode = 2;
          else if (exitCode === 0) exitCode = 3;
          continue;
        }
        if (mode !== 'real') seedMockLedger({ ...c }, LEDGERS[k].ledgerPath);
        const res = runLedger({ k, c, dueMonth, now, runMeta, cal, calMeta, approveO0: o0Approved, mode, evidenceFile: getArg('p0-evidence') ?? P0_EVIDENCE_PATH });
        console.log(`[${c.ledgerId}] ${res.status} · 새 관측 ${res.newObservations.length}건${res.held.length ? ` · 결측 보류 ${res.held.length}건` : ''}${res.errors.length ? ` · 오류: ${res.errors.join(' / ')}` : ''}`);
        if (res.status === 'blocked') exitCode = 2;
      }
      if (process.env.GITHUB_ACTIONS) {
        console.log(`::notice::원장 기록 모드=${mode} 대상월=${dueMonth} 달력=${cal.version ?? 'none'}`);
      }
      if (mode !== 'real') {
        console.log(`\n[${mode}] 저장소 원장·상태 파일은 건드리지 않았습니다. 쓰기 위치: ${sandbox}`);
        for (const w of CTX.writes.filter((x) => !x.dryRun)) console.log(` · ${path.relative(ROOT, w.file)}`);
        if (dryRun) console.log(' · (드라이런 — 쓰기 0건, 임시 디렉터리는 지웠습니다)');
      }
    }
    return exitCode;
  };

  let exitCode = 0;
  try {
    exitCode = runOnce();
  } finally {
    if (!dryRun) releaseLock(lockPath);
    cleanup();
  }
  process.exit(exitCode);
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) main();
