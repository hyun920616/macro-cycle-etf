#!/usr/bin/env node
/**
 * tools/build_sla.mjs — v46(3-3) 판정 이력 · 운영 무결성(SLA) 읽기 전용 뷰어 번들 생성기
 *
 * 왜 있나
 *  - AI 단톡방 합의 C(2026-12-26): 3-3 「판정 이력」은 **신규 로그 체계를 만들지 않고** 기존 파일만 읽는
 *    읽기 전용 뷰어만 추가한다. 초기 12개월은 수익률·평가를 완전 마스킹(`표본 축적 중 n/12`)하고
 *    운영 무결성(SLA) 뷰를 우선한다.
 *  - 이 스크립트는 기존 로그 파일(`data/live-update-log.json` · `data/r36-shadow-log.json` ·
 *    `data/r39-kr-c1-shadow-log.json` · `data/r36-l0-band.json` · `data/macro-snapshots/*.json` ·
 *    `data/market-calendars.json` · `data/roadmap-90-p0-evidence.json` · `data/backtest.json` ·
 *    `data/update-runs.json`(워크플로 실행 결과 — 성공·실패·변경 없음))을
 *    **읽기만** 해서 요약을 `app/sla-data.js`(window.MCS)로 묶는다. 어떤 원본 파일도 쓰지 않는다.
 *  - 수익률·성과 숫자(CAGR·XIRR·MDD 등)는 번들에 담지 않는다 — 표본 12개월 미만 마스킹을 구조로 보장.
 *
 * 사용
 *   node tools/build_sla.mjs
 *   node tools/build_sla.mjs --out=app/sla-data.js
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { monthDiff, sealEarliest } from './lib/month-end.mjs';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const KIND = 'sla-view/v1';
export const SCHEMA_VERSION = 1;
export const SLA_OUT_REL = 'app/sla-data.js';
/* 2026-12-27(A4) — 미국 12/31 종가는 한국시간 2027-01-01 06:00 마감 → 07:00(KST) 자동 수집(UTC 22:00 전날) 뒤
 *  2027-01-01 08:30 KST 에 두 원장(36R·39R)을 함께 봉인한다. 12/31 18:00 에는 미국 종가가 아직 없다. */
export const O0_SCHEDULED_SEAL = '2027-01-01 08:30 KST';
export const O0_SCHEDULED_SEAL_NOTE = '미국 2026-12-31 종가 수집(2027-01-01 07:00 KST UTC 슬롯) 후 · 두 원장(36R·39R) 모두 --due=2026-12 --approve-o0';
/** 새 달 기록은 1일에 한다 — 자료 도착·재시도 여유로 3일까지는 '결측'으로 세지 않는다. */
export const RECORD_GRACE_DAYS = 3;
export const RUN_LOG_REL = 'data/update-runs.json';

/** update-data.yml 의 cron(UTC): '30 7 * * *' · '0 22 * * *' */
export const CRON_SLOTS_UTC = [
  [7, 30],
  [22, 0],
];

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const readJson = (abs) => {
  try {
    return JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch {
    return null;
  }
};

/** at(ISO) 시각 직전의 가장 가까운 update-data cron 슬롯(UTC, ms). 없으면 null. */
export function cronSlotBefore(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const d = new Date(t);
  let best = null;
  for (const dayOff of [0, -1]) {
    for (const [hh, mm] of CRON_SLOTS_UTC) {
      const c = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + dayOff, hh, mm);
      if (c <= t && (best == null || c > best)) best = c;
    }
  }
  return best;
}

/**
 * 결측 월 = (앵커 월부터 기록할 때가 된 달까지의 달 수) − (확정 관측 수).
 *  예전 식은 `마지막 갱신월 − 앵커월 + 1 − 관측 개월 수` 였다. 관측 개월 수는 O0 를 0 으로 세므로
 *  O0 를 막 봉인한 순간에도 '결측 1개월'로 표시됐다.
 */
export function missingMonths({ ledger, anchorMonth = '2026-12', now = new Date(), graceDays = RECORD_GRACE_DAYS }) {
  const kst = new Date(new Date(now).getTime() + 9 * 3600 * 1000);
  /* 오늘이 M월이면 기록할 때가 된 마지막 달은 M-1월, 매월 1~graceDays 일이면 M-2월. */
  const back = kst.getUTCDate() > graceDays ? 1 : 2;
  const due = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
  const expected = Math.max(0, (monthDiff(anchorMonth, due) ?? -1) + 1);
  const recorded = (Array.isArray(ledger?.observations) ? ledger.observations : []).filter((o) => !o.held).length;
  return Math.max(0, expected - recorded);
}

/** 거래소 달력(year·month, 1-based)의 월 마지막 거래일과 그 달 마지막 날의 휴장 여부. */
export function lastSessionOfMonth(calendar, exchange, year, month) {
  const y = calendar?.exchanges?.[exchange]?.years?.[String(year)];
  if (!y) return { date: null, complete: false, monthEndHoliday: false, holidayName: null };
  const holidays = new Map((y.holidays || []).map((h) => (typeof h === 'string' ? [h, null] : [h.date, h.name ?? null])));
  const earlyClose = new Map((y.earlyClose || []).map((e) => [e.date, e.closeLocal]));
  const pad = (n) => String(n).padStart(2, '0');
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthEndIso = `${year}-${pad(month)}-${pad(lastDay)}`;
  const monthEndHoliday = holidays.has(monthEndIso);
  const holidayName = monthEndHoliday ? holidays.get(monthEndIso) : null;
  let date = null;
  for (let day = lastDay; day >= 1; day -= 1) {
    const dt = new Date(Date.UTC(year, month - 1, day));
    const dow = dt.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const iso = `${year}-${pad(month)}-${pad(day)}`;
    if (holidays.has(iso)) continue;
    date = iso;
    break;
  }
  return { date, complete: y.complete === true, monthEndHoliday, holidayName, earlyClose: date ? earlyClose.get(date) || null : null };
}

/** 'YYYY-MM' → {year, month} */
function parseYearMonth(ym, fallback = { year: 2026, month: 12 }) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(ym || ''));
  if (!m) return fallback;
  return { year: Number(m[1]), month: Number(m[2]) };
}

/** 달력에서 O0 앵커월의 시장별 마지막 거래일을 계산한다. */
export function buildAnchors(calendar, anchorMonth, xkrxNextYearComplete = null) {
  const { year, month } = parseYearMonth(anchorMonth);
  const us = lastSessionOfMonth(calendar, 'XNYS', year, month);
  const kr = lastSessionOfMonth(calendar, 'XKRX', year, month);
  const mm = `${String(month).padStart(2, '0')}`;
  const usNote = us.monthEndHoliday ? `${mm}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')} 휴장 → ${us.date} 마지막 거래일` : `${mm}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')} 정상 거래일`;
  const krNote = kr.monthEndHoliday
    ? `${mm}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')} ${kr.holidayName || '휴장'} → ${kr.date} 마지막 거래일`
    : `${mm}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')} 정상 거래일`;
  const nextYear = String(year + 1);
  const nextYearComplete = xkrxNextYearComplete != null ? xkrxNextYearComplete : calendar?.exchanges?.XKRX?.years?.[nextYear]?.complete === true;
  return {
    month: `${year}-${String(month).padStart(2, '0')}`,
    XNYS: { ledger: '36R', lastSession: us.date, complete: us.complete, monthEndHoliday: us.monthEndHoliday, holidayName: us.holidayName, note: usNote },
    XKRX: { ledger: '39R C1', lastSession: kr.date, complete: kr.complete, monthEndHoliday: kr.monthEndHoliday, holidayName: kr.holidayName, note: krNote },
    calendarVersion: calendar?.version ?? null,
    xkrxNextYear: nextYear,
    xkrxNextYearComplete: nextYearComplete,
  };
}

/**
 * 기존 파일을 읽기만 해서 SLA 요약 객체를 만든다(원본 무수정).
 * @param {{root?: string, now?: Date}} opts
 */
export function buildSlaData({ root = ROOT, now = new Date() } = {}) {
  const abs = (rel) => path.join(root, rel);
  const readText = (rel) => {
    try {
      return fs.readFileSync(abs(rel), 'utf8');
    } catch {
      return null;
    }
  };
  const liveLog = readJson(abs('data/live-update-log.json'));
  const r36 = readJson(abs('data/r36-shadow-log.json'));
  const r39 = readJson(abs('data/r39-kr-c1-shadow-log.json'));
  const l0band = readJson(abs('data/r36-l0-band.json'));
  const calendars = readJson(abs('data/market-calendars.json'));
  const evidence = readJson(abs('data/roadmap-90-p0-evidence.json'));
  const backtestText = readText('data/backtest.json');
  const backtest = backtestText ? (() => { try { return JSON.parse(backtestText); } catch { return null; } })() : null;
  const cycle = readJson(abs('data/cycle.json'));
  const swText = readText('app/sw.js');
  const cacheMatch = /const CACHE = '([^']+)'/.exec(swText || '');
  const engineBundlePath = abs('app/engine.bundle.js');
  const engineBundleSha256 = fs.existsSync(engineBundlePath) ? sha256(fs.readFileSync(engineBundlePath)) : null;
  const currentSha256 = backtestText ? sha256(Buffer.from(backtestText, 'utf8')) : null;

  /* ---------- live-update-log 요약 ---------- */
  const entries = Array.isArray(liveLog?.entries) ? liveLog.entries : [];
  const dataFileOf = (e) => (Array.isArray(e?.files) ? e.files : []).find((f) => f && f.file === 'data/backtest.json') || null;
  const summarized = entries.map((e, i) => {
    const atMs = Date.parse(e.at);
    const builtAfterMs = e.builtAtAfter ? Date.parse(e.builtAtAfter) : null;
    const buildLagMin = Number.isFinite(atMs) && builtAfterMs != null && Number.isFinite(builtAfterMs) ? Math.round((atMs - builtAfterMs) / 60000) : null;
    const slot = e.event === 'schedule' ? cronSlotBefore(e.at) : null;
    const cronLagMin = slot != null && Number.isFinite(atMs) ? Math.round((atMs - slot) / 60000) : null;
    const df = dataFileOf(e);
    return {
      seq: e.seq ?? i,
      at: e.at || null,
      event: e.event || null,
      workflow: e.workflow || null,
      commit: e.commit ? String(e.commit).slice(0, 7) : null,
      runId: e.runId != null ? String(e.runId) : null,
      builtAtAfter: e.builtAtAfter || null,
      buildLagMin,
      cronLagMin,
      changedCount: Array.isArray(e.changed) ? e.changed.length : 0,
      dataShaBefore: df?.sha256Before || null,
      dataShaAfter: df?.sha256After || null,
      /* 2026-12-27(A4) — 예전에는 모든 기록을 '기록됨(성공)'으로 고정 표시했다. 이제 로그에 남은 실제 필드로
       *  결과를 판정한다(실패 표시·기록된 결과가 있으면 그대로, 변경 0건, 해시 기록 없음).
       *  실패한 실행은 live-update-log 자체에 남지 않으므로 그 사실은 live.recent24h·gapsOver24h·maxGapMin
       *  이 드러내고, 아래에서 체인 불일치도 항목별로 표시한다. */
      result: e.result != null
        ? String(e.result)
        : e.status === 'failed' || e.error
          ? '실패'
          : Array.isArray(e.changed) && e.changed.length === 0
            ? '변경 없음(커밋 안 함)'
            : !df || !df.sha256After
              ? '해시 기록 없음'
              : '기록됨(성공)',
    };
  });
  const lastSum = summarized.length ? summarized[summarized.length - 1] : null;
  const recent = summarized.slice(-8).reverse();
  const latestAtMs = lastSum ? Date.parse(lastSum.at) : null;
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  const recent24h = latestAtMs != null && Number.isFinite(latestAtMs) && Number.isFinite(nowMs) ? nowMs - latestAtMs <= 24 * 3600 * 1000 : null;
  let maxGapMin = 0;
  let gapsOver24h = 0;
  for (let i = 1; i < summarized.length; i += 1) {
    const a = Date.parse(summarized[i - 1].at);
    const b = Date.parse(summarized[i].at);
    if (Number.isFinite(a) && Number.isFinite(b)) {
      const gapMin = Math.round((b - a) / 60000);
      if (gapMin > maxGapMin) maxGapMin = gapMin;
      if (gapMin > 24 * 60) gapsOver24h += 1;
    }
  }
  let latestResult = lastSum ? lastSum.result : null;
  const live = {
    present: Boolean(liveLog),
    updatedAt: liveLog?.updatedAt || null,
    baseline: liveLog?.baseline ? { file: liveLog.baseline.file || null, sha256: liveLog.baseline.sha256 || null, builtAt: liveLog.baseline.builtAt || null } : null,
    entryCount: summarized.length,
    latestAt: lastSum?.at || null,
    latestSeq: lastSum?.seq ?? null,
    latestResult,
    recent,
    recent24h,
    maxGapMin: summarized.length > 1 ? maxGapMin : null,
    gapsOver24h: summarized.length > 1 ? gapsOver24h : 0,
  };

  /* ---------- 워크플로 실행 결과 — 실패와 '변경 없음'까지 포함(data/update-runs.json) ---------- */
  const runLog = readJson(abs(RUN_LOG_REL));
  const runRows = (Array.isArray(runLog?.runs) ? runLog.runs : []).map((r) => ({
    at: r.at || null,
    event: r.event || null,
    runId: r.runId != null ? String(r.runId) : null,
    outcome: ['success', 'no_change', 'failure'].includes(r.outcome) ? r.outcome : 'unknown',
    failedStep: r.failedStep || null,
    notes: Array.isArray(r.notes) ? r.notes.slice(0, 4).map(String) : [],
  }));
  const lastRun = runRows.at(-1) ?? null;
  live.runs = {
    present: Boolean(runLog),
    count: runRows.length,
    last: lastRun,
    lastOkAt: runRows.filter((r) => r.outcome === 'success' || r.outcome === 'no_change').at(-1)?.at ?? null,
    failuresLast14: runRows.slice(-14).filter((r) => r.outcome === 'failure').length,
    recent: runRows.slice(-8).reverse(),
  };

  /* ---------- 해시 무결성 (live-update-log 기준선·연쇄 · 현재 data/backtest.json) ---------- */
  const baselineSha = live.baseline?.sha256 || null;
  let checkedEntries = 0;
  let brokenAt = null;
  let chainOk = true;
  if (summarized.length) {
    if (baselineSha && summarized[0].dataShaBefore !== baselineSha) {
      chainOk = false;
      brokenAt = summarized[0].seq;
    }
    for (let i = 0; i < summarized.length && chainOk; i += 1) {
      if (i > 0 && summarized[i].dataShaBefore !== summarized[i - 1].dataShaAfter) {
        chainOk = false;
        brokenAt = summarized[i].seq;
        break;
      }
      checkedEntries += 1;
    }
    if (chainOk && currentSha256 && summarized[summarized.length - 1].dataShaAfter !== currentSha256) {
      chainOk = false;
      brokenAt = 'current';
    }
  }
  let hashStatus;
  if (!liveLog || !baselineSha) hashStatus = 'none';
  else if (!summarized.length) hashStatus = 'pending';
  else if (chainOk && currentSha256) hashStatus = 'match';
  else hashStatus = 'mismatch';
  /* 체인이 끊긴 항목은 결과 표시에도 반영한다(성공 고정 표시 방지). */
  if (brokenAt != null && brokenAt !== 'current') {
    const hit = summarized.find((x) => x.seq === brokenAt);
    if (hit) hit.result = '체인 불일치';
  }
  if (brokenAt === 'current' && summarized.length) summarized[summarized.length - 1].result = '기록 후 데이터 변경(현재 해시 불일치)';
  latestResult = summarized.length ? summarized[summarized.length - 1].result : null;
  const hash = {
    status: hashStatus,
    checkedEntries,
    brokenAt,
    baselineSha256: baselineSha,
    currentSha256,
    lastLoggedSha256: lastSum?.dataShaAfter || null,
    currentDataBuiltAt: backtest?.meta?.builtAt || null,
  };

  /* ---------- 전진 섀도우 원장 (읽기 전용 요약) ---------- */
  const obsLenOf = (o) => (Array.isArray(o?.observations) ? o.observations.length : 0);
  const evalLenOf = (o) => (Array.isArray(o?.evaluations) ? o.evaluations.length : 0);
  const r36n = Number.isFinite(r36?.observationCount) ? r36.observationCount : obsLenOf(r36);
  const r39n = Number.isFinite(r39?.observationCount) ? r39.observationCount : obsLenOf(r39);
  const anchorMonth = r39?.baseline?.anchorMonth || '2026-12';
  const anchors = buildAnchors(calendars, anchorMonth);
  const sample = {
    maskMonths: 12,
    n: Math.min(r36n, r39n), // 두 원장이 모두 12개월을 채울 때까지 가린다
    gate: {
      interimMonths: r36?.thresholds?.minObservationMonths ?? 36,
      evaluationMonths: Array.isArray(r36?.thresholds?.evaluationMonths) ? r36.thresholds.evaluationMonths.slice() : [36, 48, 60],
      maxMonths: r36?.thresholds?.maxMonths ?? 60,
      r39InterimMonths: r39?.thresholds?.checkpoints?.interimMonths ?? 36,
      r39FinalMonths: r39?.thresholds?.checkpoints?.finalMonths ?? 60,
    },
    ledgers: [
      {
        id: '36r',
        label: '36R 전진 섀도우',
        accounts: Array.isArray(r36?.parameters?.accounts) ? r36.parameters.accounts.slice() : [],
        strategy: r36?.parameters?.strategy || null,
        status: r36?.status || null,
        observationCount: r36n,
        observationsLen: obsLenOf(r36),
        evaluationsLen: evalLenOf(r36),
        anchorPending: !r36?.anchor,
        anchorDate: r36?.anchor?.date || null,
        updatedAt: r36?.updatedAt || null,
        baselineDate: r36?.baseline?.date || null,
        registeredAt: r36?.preregistration?.registeredAt || null,
        missingMonths: missingMonths({ ledger: r36, anchorMonth, now }),
      },
      {
        id: '39r',
        label: '39R 한국 C1 섀도우',
        accounts: ['kospi-isa'],
        strategy: r39?.c1
          ? {
              text: r39.c1.signal || null,
              targetsPct: r39.c1.targetsPct || null,
              bandPp: r39.c1.bandPp ?? null,
              dcaKrwPerMonth: r39.c1.dcaKrwPerMonth ?? null,
              costBps: r39.c1.costBps ?? null,
              taxRate: r39.c1.taxRate ?? null,
            }
          : null,
        status: r39?.status || null,
        observationCount: r39n,
        observationsLen: obsLenOf(r39),
        evaluationsLen: evalLenOf(r39),
        anchorPending: !r39?.anchor,
        anchorDate: r39?.anchor?.date || null,
        updatedAt: r39?.updatedAt || null,
        baselineDate: r39?.baseline?.lastObservedBy38R || null,
        anchorReferenceDate: r39?.baseline?.anchorReferenceDate || null,
        registeredAt: r39?.preregistration?.registeredAt || null,
        operational: {
          label: r39?.operationalStatus?.label || null,
          promotionApproved: Boolean(r39?.operationalStatus?.promotionApproved),
          liveReplacementApproved: Boolean(r39?.operationalStatus?.liveReplacementApproved),
        },
        missingMonths: missingMonths({ ledger: r39, anchorMonth, now }),
      },
    ],
  };

  /* ---------- O0 기준선 봉인 상태 ----------
   * 두 원장의 앵커가 **모두** 달력의 마지막 세션과 같아야 '봉인됨'이다. 예전에는 하나만 있어도 봉인됨으로 표시했다. */
  const o0Ledgers = [
    { id: '36r', label: '36R', anchorDate: r36?.anchor?.date ?? null, expected: anchors.XNYS.lastSession },
    { id: '39r', label: '39R C1', anchorDate: r39?.anchor?.date ?? null, expected: anchors.XKRX.lastSession },
  ].map((l) => ({ ...l, sealed: Boolean(l.anchorDate) && l.anchorDate === l.expected }));
  const sealedCount = o0Ledgers.filter((l) => l.sealed).length;
  const earliest = sealEarliest({ calendar: calendars, calendarVersion: calendars?.version ?? null, anchorMonth });
  const o0 = {
    scheduledSeal: O0_SCHEDULED_SEAL,
    scheduledSealNote: O0_SCHEDULED_SEAL_NOTE,
    earliestSeal: earliest.text,
    earliestSealAt: earliest.collectAt,
    approved: evidence ? Boolean(evidence.o0Approved) : null,
    sealed: sealedCount === o0Ledgers.length,
    partial: sealedCount > 0 && sealedCount < o0Ledgers.length,
    mismatch: o0Ledgers.some((l) => l.anchorDate && !l.sealed),
    sealedCount,
    ledgerCount: o0Ledgers.length,
    ledgers: { r36: o0Ledgers[0].sealed, r39: o0Ledgers[1].sealed },
    ledgerList: o0Ledgers,
    anchorPending: sealedCount < o0Ledgers.length,
    observationCount: r36n + r39n,
  };

  /* ---------- 36R 관측 밴드 사전 합의 (사실 요약만 — 수익률 숫자는 담지 않는다) ---------- */
  let band = null;
  if (l0band) {
    const bands = new Set();
    const bandsByAccount = {};
    for (const [acct, res] of Object.entries(l0band.results || {})) {
      const list = [];
      for (const [ruleKey, m] of Object.entries(res?.main || {})) {
        if (m && m.bandPp != null) {
          bands.add(m.bandPp);
          list.push({ rule: ruleKey, bandPp: m.bandPp, role: m.role || null });
        }
      }
      bandsByAccount[acct] = list;
    }
    const href = l0band.historicalReference || {};
    const accounts = {};
    for (const [acct, a] of Object.entries(href.accounts || {})) {
      accounts[acct] = {
        failedGates: Array.isArray(a?.failedGates) ? a.failedGates.slice() : [],
        passAll: Boolean(a?.passAll),
        primaryGatesPass: Boolean(a?.primaryGatesPass),
      };
    }
    band = {
      round: l0band.round || null,
      generatedAt: l0band.generatedAt || null,
      registeredCommit: l0band.preregistration?.commit || l0band.preregistration?.errataCommit || null,
      allowedMddPct: l0band.preregistration?.allowedMddPct ?? null,
      bandsPp: [...bands].sort((a, b) => a - b),
      bandsByAccount,
      historicalReference: {
        allAccountsPassPrimaryGates: Boolean(href.allAccountsPassPrimaryGates),
        accounts,
      },
    };
  }

  /* ---------- 월별 매크로 스냅숏 (요약 필드만) ---------- */
  const snapDir = abs('data/macro-snapshots');
  const macroSnapshots = [];
  try {
    for (const name of fs.readdirSync(snapDir).filter((n) => n.endsWith('.json')).sort()) {
      const s = readJson(path.join(snapDir, name));
      if (!s) continue;
      macroSnapshots.push({
        file: `data/macro-snapshots/${name}`,
        schema: s.schema || null,
        month: s.month || null,
        attempt: s.attempt ?? null,
        capturedAt: s.capturedAt || null,
        capturedAtLocal: s.capturedAtLocal || null,
        repoHead: s.repoHead ? String(s.repoHead).slice(0, 7) : null,
        counts: s.counts ? { sources: s.counts.sources ?? null, warnings: s.counts.warnings ?? null, missing: s.counts.missing ?? null } : null,
        warningsCount: Array.isArray(s.warnings) ? s.warnings.length : null,
        missingCount: Array.isArray(s.missing) ? s.missing.length : null,
      });
    }
  } catch {
    /* 디렉터리가 없으면 빈 목록 — 앱은 '스냅숏 없음'으로 표시한다. */
  }

  /* ---------- P0 증빙(읽기 전용) ---------- */
  const p0 = evidence
    ? {
        passed: Boolean(evidence.passed),
        generatedAt: evidence.generatedAt || null,
        codeCommit: evidence.codeCommit ? String(evidence.codeCommit).slice(0, 7) : null,
        dataSha256: evidence.data?.sha256 || null,
        dataBuiltAt: evidence.data?.builtAt || null,
        o0Approved: Boolean(evidence.o0Approved),
        tests: Array.isArray(evidence.tests)
          ? evidence.tests.map((t) => ({ file: t.file || null, total: t.total ?? null, pass: t.pass ?? null, fail: t.fail ?? null }))
          : [],
      }
    : null;

  /* ---------- 엔진·데이터 스냅숏 메타 ---------- */
  const backtestEnds = {};
  if (backtest?.accounts) for (const [id, a] of Object.entries(backtest.accounts)) backtestEnds[id] = a?.end || null;
  const engine = {
    cache: cacheMatch ? cacheMatch[1] : null,
    engineBundleSha256: engineBundleSha256,
    backtestBuiltAt: backtest?.meta?.builtAt || null,
    backtestSha256: currentSha256,
    backtestEnds,
    cycleBuiltAt: cycle?.meta?.builtAt || null,
    cycleUsAsOf: cycle?.us?.current?.asOf || null,
    cycleKrAsOf: cycle?.kr?.current?.asOf || null,
  };

  return {
    kind: KIND,
    schemaVersion: SCHEMA_VERSION,
    generatedAt: now instanceof Date ? now.toISOString() : new Date(now).toISOString(),
    note: '읽기 전용 요약 번들 — 기존 로그 파일만 읽어 만들며 새 기록·판정·평가를 만들지 않는다.',
    live,
    hash,
    anchors,
    o0,
    sample,
    band,
    macroSnapshots,
    evidence: p0,
    engine,
  };
}

/** `window.MCS = <json>;` 스크립트 본문 */
export function renderSlaScript(data) {
  return (
    '/* 자동 생성 파일 — 고치지 마세요. 원본: data/live-update-log.json · data/r36-shadow-log.json · data/r39-kr-c1-shadow-log.json · data/r36-l0-band.json · data/macro-snapshots/*.json · data/market-calendars.json · data/roadmap-90-p0-evidence.json · data/backtest.json · data/update-runs.json (읽기 전용 요약) (node tools/build_sla.mjs) */\n' +
    `window.MCS = ${JSON.stringify(data)};\n`
  );
}

/** app/sla-data.js 쓰기 */
export function writeSlaBundle({ root = ROOT, now = new Date(), outRel = SLA_OUT_REL } = {}) {
  const data = buildSlaData({ root, now });
  const outAbs = path.isAbsolute(outRel) ? outRel : path.join(root, outRel);
  fs.mkdirSync(path.dirname(outAbs), { recursive: true });
  fs.writeFileSync(outAbs, renderSlaScript(data));
  return { data, outAbs };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const opt = (n) => {
    const h = argv.find((a) => a.startsWith(`${n}=`));
    return h ? h.slice(n.length + 1) : null;
  };
  const outRel = opt('--out') || SLA_OUT_REL;
  const { data, outAbs } = writeSlaBundle({ outRel });
  console.log(
    `wrote ${path.relative(ROOT, outAbs)} (${fs.statSync(outAbs).size} bytes) · sample ${data.sample.n}/${data.sample.maskMonths} · hash ${data.hash.status} · entries ${data.live.entryCount} · anchors XNYS ${data.anchors.XNYS.lastSession} / XKRX ${data.anchors.XKRX.lastSession}`,
  );
}
