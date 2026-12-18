#!/usr/bin/env node
/**
 * tools/roadmap90_vintage_replay.mjs — 미국 '당시 값(as published)' 재생 (v35, 지시서 1)
 *
 * v34 에서 무엇이 틀렸나 (이 파일의 머리말이 곧 수정 이유다)
 *  ① parseInitialReleaseCsv 가 공란('')을 Number('')=0 으로 받아들여 CPILFESL 2025-10 행
 *     `2025-10-01,,2025-12-18` 이 값 0 인 관측으로 들어왔다 → 120/120 이 됐다. RRSFS 도 같은 공란.
 *  ② coverage.us[*].asPublishedUsablePct = 100 - Object.values(asOfEvents[id].missingPct) — 숫자에
 *     Object.values() 를 쓰면 [] 라서 100 - [] === 100 이 된다 → 결측과 무관하게 전 계열 100%.
 *  ③ pickAsOf 를 직접 불러 계약 carryMaxMonths·변환 의존 입력·발표시각을 보지 않았다.
 *  ④ T10Y3M·NFCI 는 2026-12 동결 스냅숏(현재 값)을 '당시 값'처럼 썼다. NFCI 는 주마다 개정된다.
 *
 * v35 에서 하는 일
 *  - CSV 는 숫자 변환 전에 공란·'.'·잘못된 날짜·중복·발표일 역전을 걸러 anomalies 로 남긴다.
 *    양수 지수(INDPRO·RRSFS·CPILFESL·PCEPILFE)의 0 이하 값은 오류/결측, CFNAIMA3 의 0·음수는 유효.
 *  - 선택은 tools/lib/vintage-select.mjs 의 selectAsOf(series, cutoff, policy) 하나만 쓴다.
 *    carryMaxMonths 는 data/data-contract-1b.json(1b.1.0)에서 읽고, 초과하면 모델에 값을 주지 않는다.
 *    변환(3M−6M 등)의 의존 관측치와 롤링 Z 창까지 판단일 이전 공표인지 확인한다.
 *  - 게이트 계열(NFCI·T10Y3M)은 최초 발표값 빈티지가 없으므로 '미검증'으로 두고, 경보를 끈
 *    별도 진단만 실행한다(알림/pivot 없음). 최초 발표값 재생과 개정 스냅숏을 섞지 않는다.
 *  - 보고는 ① 최초 공표값 확보율 ② 판단일 사용 가능 이전 관측값 비율 ③ 후보별 전체 필수
 *    입력·워밍업·경보 충족 비율(분모 120)을 각각 분자/분모로 낸다. 모르는 값은 100% 대신 '미검증'.
 *
 * 사용
 *   node tools/roadmap90_vintage_replay.mjs            # 표 + data/roadmap-90-vintage-replay.json
 *   node tools/roadmap90_vintage_replay.mjs --print
 *   node tools/roadmap90_vintage_replay.mjs --json
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { monthIndex, monthKeyOf, monthList, evaluateEligibility, loadSnapshot, loadMonthlySeries, align, transformRaw, transformZ } from './lib/step2-blocks.mjs';
import { runModel, buildCutoffs } from './lib/step2-harness.mjs';
import { selectAsOf, measureCoverage } from './lib/vintage-select.mjs';
import { eventsFromDirection, unconfirmedStats } from './lib/step3-score.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const INIT_DIRS = [path.join(ROOT, 'data', 'macro-initial-release'), path.join(ROOT, 'tools', '.cache', 'alfred-initial')];
const OUT = path.join(ROOT, 'data', 'roadmap-90-vintage-replay.json');
const CANDIDATES = path.join(ROOT, 'data', 'roadmap-90-step2-candidates.json');
const COVERAGE = path.join(ROOT, 'data', 'macro-vintage-coverage.json');
const CALENDAR = path.join(ROOT, 'data', 'market-calendars.json');
const CONTRACT = path.join(ROOT, 'data', 'data-contract-1b.json');
const WINDOW = { start: '2016-12', end: '2026-11', months: 120 };
const WARMUP_START = '2014-01';

const round = (x, d = 3) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

/* ------------------------------------------------------------------ *
 * ZIP 리더(외부 도구 없이) — ALFRED 가 주는 zipped CSV
 * ------------------------------------------------------------------ */
export function readZipEntries(buf) {
  const eocd = (() => {
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
      if (buf.readUInt32LE(i) === 0x06054b50) return i;
    }
    throw new Error('ZIP EOCD 없음');
  })();
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const out = {};
  for (let n = 0; n < count; n += 1) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error('ZIP 중앙 디렉터리 손상');
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    const lnameLen = buf.readUInt16LE(localOff + 26);
    const lextraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lnameLen + lextraLen;
    const raw = buf.subarray(dataStart, dataStart + compSize);
    out[name] = method === 0 ? raw : zlib.inflateRawSync(raw);
    off += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

export const SERIES_FILES = {
  INDPRO: 'INDPRO_4-2.zip',
  RRSFS: 'RRSFS_4.zip',
  IC4WSA: 'IC4WSA_4.zip',
  CPILFESL: 'CPILFESL_4.zip',
  PCEPILFE: 'PCEPILFE_4.zip',
  CFNAIMA3: 'CFNAIMA3_4.zip',
};

/* 값이 양수여야 하는 지수 / 0 이상 / 부호 자유(CFNAI) */
export const VALUE_RULES = {
  INDPRO: 'positive',
  RRSFS: 'positive',
  CPILFESL: 'positive',
  PCEPILFE: 'positive',
  IC4WSA: 'nonnegative',
  CFNAIMA3: 'any',
};

/* 발표 시각(ET) — 공식 일정에서 확인한 시각만 verified=true. 장 마감 16:00 ET 전인지 selectAsOf 가 확인한다. */
export const RELEASE_TIMES = {
  CPILFESL: { verified: true, et: '08:30', source: 'https://www.bls.gov/news.release/archives/cpi_10242025.htm' },
  INDPRO: { verified: true, et: '09:15', source: 'https://www.newyorkfed.org/research/calendars/i-nov25.html' },
  RRSFS: { verified: true, et: '08:30', source: 'https://www.census.gov/economic-indicators/calendar-listview-2025.html' },
  IC4WSA: { verified: true, et: '08:30', source: 'https://www.dol.gov/ui/data.pdf' },
  CFNAIMA3: { verified: true, et: '08:30', source: 'https://www.chicagofed.org/research/data/cfnai/current-data' },
  PCEPILFE: { verified: false, et: null, source: null, note: '이 창에 같은 날 발표 사례 0건 — BEA 발표 시각은 이번 조사에서 별도 확인하지 않았다' },
};

/* 계열별 대표 변환(② 가용률 계산에 쓰는 변환 — 모형 사용과 같은 것) */
export const SERIES_TRANSFORM = {
  INDPRO: 'level3m',
  RRSFS: 'level3m',
  IC4WSA: 'claims3m',
  CPILFESL: 'pi3m6m',
  PCEPILFE: 'pi3m6m',
  CFNAIMA3: 'z-level',
};

export const NFCI_REVISION = {
  source: 'https://www.chicagofed.org/research/data/nfci/current-data',
  quote: 'The history of the NFCI and the ANFCI can change from week to week depending on incoming data, data revisions, and changes in the estimated weight given each financial indicator, although these changes tend to be very small.',
  note: 'NFCI 는 주 1회 갱신되며 과거 이력도 주마다 바뀐다(시카고 연은 공식 설명). 2026-12 동결 스냅숏 값은 현재 개정치이므로 당시 값(as published)으로 주장하지 않는다.',
};

const isIsoDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '') && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/**
 * 최초 발표값 CSV → { head, rows, anomalies, missingRows }.
 *  - 숫자 변환 전에 형식·공란·'.'·음수(양수 지수)·중복 관측월·발표일 역전·비단조를 검사한다.
 *  - 공란/'.' 는 0 으로 바꾸지 않고 결측(missingRows)으로 둔다 → rows 에 넣지 않는다.
 *  - invalid date / duplicate / non-numeric 은 rows 에 넣지 않고 anomalies 에 남긴다.
 *  - opts.valueRule: 'positive' | 'nonnegative' | 'any' (기본 any — 호출부 loadInitialRelease 가 계열별로 넘긴다)
 */
export function parseInitialReleaseCsv(text, opts = {}) {
  const valueRule = opts.valueRule ?? 'any';
  const lines = String(text).split(/\r?\n/);
  const head = lines[0].split(',');
  const rows = [];
  const anomalies = [];
  const missingRows = [];
  const seenPeriods = new Map();
  let prevRel = null;
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) continue;
    const lineNo = i + 1;
    const parts = line.split(',');
    if (parts.length !== 3) {
      anomalies.push({ line: lineNo, kind: 'malformed_columns', raw: line, columns: parts.length });
      continue;
    }
    const [d, v, rel] = parts;
    if (!isIsoDay(d)) {
      anomalies.push({ line: lineNo, kind: 'bad_date', raw: line, date: d });
      continue;
    }
    if (seenPeriods.has(d)) {
      anomalies.push({ line: lineNo, kind: 'duplicate_period', raw: line, period: d, firstLine: seenPeriods.get(d) });
      continue;
    }
    seenPeriods.set(d, lineNo);
    if (!isIsoDay(rel)) {
      anomalies.push({ line: lineNo, kind: 'bad_release_date', raw: line, releaseDate: rel });
      continue;
    }
    if (rel <= d) {
      anomalies.push({ line: lineNo, kind: 'release_not_after_period', raw: line, period: d, releaseDate: rel });
    }
    if (prevRel && rel < prevRel) {
      anomalies.push({ line: lineNo, kind: 'release_date_not_monotonic', raw: line, period: d, releaseDate: rel, prevReleaseDate: prevRel });
    }
    prevRel = rel;
    const month = d.slice(0, 7);
    const vTrim = v.trim();
    if (vTrim === '') {
      anomalies.push({ line: lineNo, kind: 'blank_value', raw: line, period: d, month, releaseDate: rel });
      missingRows.push({ month, date: d, releaseDate: rel, raw: line, line: lineNo, reason: 'BLANK_VALUE' });
      continue;
    }
    if (vTrim === '.') {
      anomalies.push({ line: lineNo, kind: 'dot_value', raw: line, period: d, month, releaseDate: rel });
      missingRows.push({ month, date: d, releaseDate: rel, raw: line, line: lineNo, reason: 'DOT_VALUE' });
      continue;
    }
    if (!/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(vTrim)) {
      anomalies.push({ line: lineNo, kind: 'non_numeric_value', raw: line, period: d, value: v });
      continue;
    }
    const value = Number(vTrim);
    if (!Number.isFinite(value)) {
      anomalies.push({ line: lineNo, kind: 'non_finite_value', raw: line, period: d, value: v });
      continue;
    }
    if (valueRule === 'positive' && value <= 0) {
      anomalies.push({ line: lineNo, kind: 'nonpositive_value', raw: line, period: d, month, value });
      missingRows.push({ month, date: d, releaseDate: rel, raw: line, line: lineNo, reason: 'NONPOSITIVE_VALUE' });
      continue;
    }
    if (valueRule === 'nonnegative' && value < 0) {
      anomalies.push({ line: lineNo, kind: 'negative_value', raw: line, period: d, month, value });
      missingRows.push({ month, date: d, releaseDate: rel, raw: line, line: lineNo, reason: 'NEGATIVE_VALUE' });
      continue;
    }
    rows.push({ date: d, month, value, releaseDate: rel });
  }
  return { head, rows, anomalies, missingRows };
}

/** ZIP 하나를 원문 그대로 전수 검사한다(파서와 별개로 원시 행을 센다). */
export function scanInitialReleaseZip(id, buf) {
  const entries = readZipEntries(buf);
  const csvName = Object.keys(entries).find((n) => n.endsWith('.csv'));
  const text = entries[csvName].toString('utf8');
  const lines = text.split(/\r?\n/);
  const head = lines[0].split(',');
  const counts = { totalRows: 0, blank: 0, dot: 0, nonNumeric: 0, neg: 0, zero: 0, badDate: 0, badRel: 0, dupPeriod: 0, relBeforePeriod: 0, relNotMonotonic: 0, extraCols: 0, emptyLines: 0 };
  const blankLines = [];
  const dotLines = [];
  const badDateLines = [];
  const badRelLines = [];
  const duplicateLines = [];
  const releaseInversionLines = [];
  const nonMonotonicLines = [];
  const negExamples = [];
  const seen = new Map();
  let prevRel = null;
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) { counts.emptyLines += 1; continue; }
    counts.totalRows += 1;
    const lineNo = i + 1;
    const p = line.split(',');
    if (p.length !== 3) { counts.extraCols += 1; continue; }
    const [d, v, rel] = p;
    if (!isIsoDay(d)) { counts.badDate += 1; badDateLines.push({ line: lineNo, raw: line }); continue; }
    if (seen.has(d)) { counts.dupPeriod += 1; duplicateLines.push({ line: lineNo, raw: line, firstLine: seen.get(d) }); }
    else seen.set(d, lineNo);
    if (!isIsoDay(rel)) { counts.badRel += 1; badRelLines.push({ line: lineNo, raw: line }); }
    else {
      if (rel <= d) { counts.relBeforePeriod += 1; releaseInversionLines.push({ line: lineNo, raw: line, period: d, releaseDate: rel }); }
      if (prevRel && rel < prevRel) { counts.relNotMonotonic += 1; nonMonotonicLines.push({ line: lineNo, raw: line, prevReleaseDate: prevRel, releaseDate: rel }); }
      prevRel = rel;
    }
    const vt = String(v ?? '').trim();
    if (vt === '') { counts.blank += 1; blankLines.push({ line: lineNo, raw: line, period: d, releaseDate: rel }); }
    else if (vt === '.') { counts.dot += 1; dotLines.push({ line: lineNo, raw: line, period: d }); }
    else if (!/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(vt)) { counts.nonNumeric += 1; }
    else {
      const n = Number(vt);
      if (n < 0) { counts.neg += 1; if (negExamples.length < 3) negExamples.push({ line: lineNo, raw: line }); }
      if (n === 0) counts.zero += 1;
    }
  }
  return {
    file: SERIES_FILES[id],
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    csvName,
    entries: Object.keys(entries),
    header: head.join(','),
    ...counts,
    uniquePeriods: seen.size,
    firstPeriod: [...seen.keys()].sort()[0] ?? null,
    lastPeriod: [...seen.keys()].sort().at(-1) ?? null,
    negValuesAllowedBySeries: id === 'CFNAIMA3',
    negNote: id === 'CFNAIMA3'
      ? 'CFNAI 는 0 을 중심으로 부호가 바뀌는 지수 — 음수 84건·0 3건은 정의상 유효값이다(오류 아님).'
      : '양수 지수 — 음수/0 은 오류 또는 결측으로 처리한다.',
    blankLines,
    dotLines,
    badDateLines,
    badRelLines,
    duplicateLines,
    releaseInversionLines,
    nonMonotonicLines,
    negExamples,
  };
}

export function loadInitialRelease() {
  const out = {};
  for (const [id, file] of Object.entries(SERIES_FILES)) {
    const p = INIT_DIRS.map((d) => path.join(d, file)).find((x) => fs.existsSync(x)) ?? null;
    if (!p) { out[id] = null; continue; }
    const buf = fs.readFileSync(p);
    const entries = readZipEntries(buf);
    const csvName = Object.keys(entries).find((n) => n.endsWith('.csv'));
    if (!csvName) { out[id] = null; continue; }
    const text = entries[csvName].toString('utf8');
    const parsed = parseInitialReleaseCsv(text, { valueRule: VALUE_RULES[id] });
    out[id] = {
      file,
      sha256: crypto.createHash('sha256').update(buf).digest('hex'),
      rows: parsed.rows,
      anomalies: parsed.anomalies,
      missingRows: parsed.missingRows,
      head: parsed.head,
      scan: scanInitialReleaseZip(id, buf),
    };
  }
  return out;
}

/** 월별 값/발표일 — 주간 계열은 월평균(발표일은 그 달 마지막 발표일). */
export function toMonthly({ rows, weekly = false }) {
  const values = new Map();
  const releases = new Map();
  if (!weekly) {
    for (const r of rows) {
      if (!r.releaseDate) continue;
      values.set(r.month, r.value);
      releases.set(r.month, r.releaseDate);
    }
    return { values, releases };
  }
  const byMonth = new Map();
  for (const r of rows) {
    if (!r.releaseDate) continue;
    if (!byMonth.has(r.month)) byMonth.set(r.month, []);
    byMonth.get(r.month).push(r);
  }
  for (const [mk, list] of byMonth) {
    values.set(mk, list.reduce((s, x) => s + x.value, 0) / list.length);
    releases.set(mk, list.map((x) => x.releaseDate).sort().at(-1));
  }
  return { values, releases };
}

/* ------------------------------------------------------------------ *
 * 비교 실행
 * ------------------------------------------------------------------ */
export function runVintageReplay({ print = false, initial = null } = {}) {
  const spec = JSON.parse(fs.readFileSync(CANDIDATES, 'utf8'));
  const cov = JSON.parse(fs.readFileSync(COVERAGE, 'utf8'));
  const calendar = JSON.parse(fs.readFileSync(CALENDAR, 'utf8'));
  const contract = JSON.parse(fs.readFileSync(CONTRACT, 'utf8'));
  const contractUs = new Map((contract.series.us || []).map((s) => [s.id, s]));
  const cutoffMonths = monthList(WINDOW.start, WINDOW.end);
  const cutoffs = buildCutoffs(cutoffMonths, calendar);

  const init = initial ?? loadInitialRelease();
  const monthly = new Map();
  const release = new Map();
  const seriesObj = {};
  const asPublished = {};
  const selectionLedger = {};
  const asOfEvents = {};
  const coverageUs = {};
  const zipScanSeries = {};

  for (const id of Object.keys(SERIES_FILES)) {
    const d = init[id];
    if (!d) { asPublished[id] = { available: false }; coverageUs[id] = { status: '미검증', initialValue: { numerator: null, denominator: WINDOW.months, pct: '미검증' }, usableAtCutoff: { numerator: null, denominator: WINDOW.months, pct: '미검증' }, missingMonths: null }; continue; }
    const m = toMonthly({ rows: d.rows, weekly: id === 'IC4WSA' });
    monthly.set(id, m.values);
    release.set(id, m.releases);
    zipScanSeries[id] = d.scan;
    const cspec = contractUs.get(id);
    const rt = RELEASE_TIMES[id];
    const sObj = {
      id,
      values: m.values,
      releases: m.releases,
      verified: true,
      sourceHash: d.sha256,
      edition: 'alfred-initial-release-only',
      valueRule: VALUE_RULES[id],
    };
    seriesObj[id] = sObj;
    const policy = {
      carryMaxMonths: cspec.carryMaxMonths ?? 0,
      publishLagSlaDays: cspec.publishLagSlaDays ?? 0,
      transform: SERIES_TRANSFORM[id],
      maxBackMonths: 24,
      valueRule: VALUE_RULES[id],
      releaseTimeVerified: rt.verified === true,
      releaseTimeEt: rt.et,
    };
    const cover = measureCoverage({ series: sObj, months: cutoffMonths, cutoffs, policy });
    selectionLedger[id] = cover.months;
    asPublished[id] = {
      available: true,
      file: d.file,
      fileSha256: d.sha256,
      rows: d.rows.length,
      monthsWithInitialValue: cover.initialValue.numerator,
      pctInitialValue: cover.initialValue.pct,
      monthsUsableAtCutoff: cover.usableAtCutoff.numerator,
      pctUsable: cover.usableAtCutoff.pct,
      firstMonth: [...m.values.keys()].sort()[0] ?? null,
      lastMonth: [...m.values.keys()].sort().at(-1) ?? null,
      valueRule: VALUE_RULES[id],
      releaseTime: rt,
      anomalies: d.anomalies,
      missingRows: d.missingRows,
    };
    asOfEvents[id] = {
      missingMonths: cover.usableAtCutoff.denominator - cover.usableAtCutoff.numerator,
      missingPct: cover.usableAtCutoff.pct === '미검증' ? '미검증' : round(100 - cover.usableAtCutoff.pct, 1),
      statusCounts: cover.missingReasons,
    };
    const usV = null;
    coverageUs[id] = {
      vintageDatePct: null,
      initialValue: cover.initialValue,
      asPublishedPct: cover.initialValue.pct,
      usableAtCutoff: cover.usableAtCutoff,
      usableValueOnly: cover.usableValueOnly,
      asPublishedUsablePct: cover.usableAtCutoff.pct,
      missingMonths: cover.missingMonths,
      missingReasons: cover.missingReasons,
      note: '① initialValue = 해당 관측월 최초 공표값 확보율(값+발표일) / ② usableAtCutoff = 판단일 컷오프에 계약 carryMaxMonths·발표시각·변환 의존을 통과한 관측월 비율 · 셋 모두 분모 120개월(2016-12~2026-11) · 출처 미검증이면 미검증',
    };
    void usV;
  }
  /* 빈티지 날짜 발견률(1A 실측)은 별도 측정이므로 합친다. */
  const usVintage = {};
  for (const s of cov.us ?? []) {
    const w = s.windows?.[0];
    usVintage[s.series] = {
      vintageDates: s.vintageCount ?? null,
      firstVintage: s.firstVintage ?? null,
      lastVintage: s.lastVintage ?? null,
      monthsReconstructed: w?.reconstructedMonths ?? null,
      pctVintageDates: w?.coveragePct ?? null,
      missingMonths: w?.missingMonths ?? null,
    };
  }
  for (const id of Object.keys(SERIES_FILES)) {
    if (coverageUs[id]) coverageUs[id].vintageDatePct = usVintage[id]?.pctVintageDates ?? null;
  }
  const krVintage = (cov.kr ?? []).map((k) => ({ id: k.id, vintageAvailable: k.vintageAvailable, windows: k.windows }));
  const krInitial = (cov.kr ?? []).every((k) => k.vintageAvailable === false) ? 0 : null;

  const coverage = {
    unit: '% of 120 months (2016-12~2026-11)',
    us: coverageUs,
    kr: { vintageDatePct: 0, asPublishedPct: krInitial, note: 'ECOS·KOSIS 는 빈티지·최초 발표값을 제공하지 않는다(1A 실측). K-Live 2027-01~ 전진 스냅숏으로만 가능', series: krVintage },
  };

  /* 결정월별 as-of — selectAsOf 결과를 runModel 의 used 형식으로 옮긴다. */
  const usedAligned = new Map();
  for (const id of Object.keys(SERIES_FILES)) {
    if (!selectionLedger[id]) { usedAligned.set(id, new Map()); continue; }
    usedAligned.set(id, new Map(selectionLedger[id].map((rec) => [rec.m, rec.status === 'ok' ? {
      obsMonth: rec.observationMonth,
      value: rec.value,
      gapMonths: rec.gapMonths,
      carriedMonths: rec.carryMonths,
      firstAvailableAt: rec.releaseDate,
    } : null])));
  }
  /* 게이트 계열(T10Y3M·NFCI)은 as-published 값이 없다 → monthly 에 넣지 않는다(경보 끈 진단). */

  const months = monthList(WARMUP_START, WINDOW.end);
  const evalSet = new Set(cutoffMonths);

  const results = {};
  const eligibility = {};
  for (const m of spec.models ? Object.values(spec.models).filter((x) => x.country === 'US') : []) {
    const pre = runModel({ model: m, months, evalSet, monthly, used: usedAligned, applyConcentration: false });
    const shape = pre.rows.map((r) => ({ m: r.m, blocks: Object.fromEntries(Object.keys(r.effectiveWeights || {}).map((k) => [k, 1])) }));
    const elig = evaluateEligibility(m, shape, spec);
    const judged = m.eligibility?.evaluate !== false;
    const applyGate = judged && elig.pass.eligible;
    results[m.id] = applyGate ? runModel({ model: m, months, evalSet, monthly, used: usedAligned, applyConcentration: true }) : pre;
    results[m.id].concentrationRuleApplied = applyGate;
    results[m.id].gateSource = 'unverified-gate-disabled';
    results[m.id].alertsEnabled = false;
    eligibility[m.id] = { ...elig, judged, concentrationRuleApplied: applyGate };
  }
  const base = results['US-BASE'];
  const firstSignal = (r) => r.rows.find((x) => x.g != null && x.i != null)?.m ?? null;
  const effectiveStart = Object.values(results).map(firstSignal).filter(Boolean).sort().at(-1) ?? WINDOW.start;
  const sliced = (r) => ({ ...r, rows: r.rows.filter((x) => x.m >= effectiveStart) });
  const baseS = sliced(base);
  const agreementFrom = (a, b) => {
    const bs = sliced(b);
    let same = 0; let both = 0; let dirSame = 0; let dirBoth = 0;
    for (let i = 0; i < Math.min(a.rows.length, bs.rows.length); i += 1) {
      const ra = a.rows[i]; const rb = bs.rows[i];
      if (ra.season && rb.season) { both += 1; if (ra.season === rb.season) same += 1; }
      if (ra.g != null && rb.g != null) { dirBoth += 1; if (Math.sign(ra.g) === Math.sign(rb.g)) dirSame += 1; }
    }
    return { a: a.id, b: b.id, from: effectiveStart, seasonSame: same, seasonBoth: both, seasonAgreePct: both ? round((same / both) * 100, 1) : null, directionSame: dirSame, directionBoth: dirBoth, directionAgreePct: dirBoth ? round((dirSame / dirBoth) * 100, 1) : null };
  };
  const comparisons = Object.fromEntries(Object.entries(results).map(([id, r]) => [id, id === 'US-BASE' ? null : agreementFrom(baseS, r)]));

  /* ③ 후보별 전체 필수 입력·워밍업 충족 판단월 + 경보(미검증) 분리 */
  const transformCache = new Map();
  const getT = (seriesId, transform) => {
    const key = `${seriesId}|${transform}`;
    if (transformCache.has(key)) return transformCache.get(key);
    const vals = align(months, monthly.get(seriesId) ?? new Map());
    const outT = { raw: transformRaw(transform, vals), z: transformZ(transform, vals) };
    transformCache.set(key, outT);
    return outT;
  };
  const modelCoverage = {};
  for (const m of Object.values(spec.models).filter((x) => x.country === 'US')) {
    const ledgerBySeries = Object.fromEntries(Object.keys(SERIES_FILES).map((id) => [id, new Map((selectionLedger[id] ?? []).map((c) => [c.m, c]))]));
    const growthBlocks = (m.growth?.blocks ?? []).filter((b) => b.series);
    const inflBlocks = (m.inflation?.blocks ?? []).filter((b) => b.series);
    const cellList = [];
    let ready = 0;
    for (const mk of cutoffMonths) {
      const missingBlocks = [];
      for (const b of growthBlocks) {
        const rec = ledgerBySeries[b.series]?.get(mk);
        const j = rec?.observationMonth != null ? monthIndex(rec.observationMonth) - monthIndex(WARMUP_START) : -1;
        const t = getT(b.series, b.transform);
        const ok = rec?.status === 'ok' && j >= 0 && j < t.z.length && t.z[j] != null;
        if (!ok) missingBlocks.push({ block: b.block, series: b.series, transform: b.transform, kind: 'growth', reason: rec?.status !== 'ok' ? rec?.missingReason ?? rec?.status : 'WARMUP_OR_TRANSFORM_NULL' });
      }
      for (const b of inflBlocks) {
        const rec = ledgerBySeries[b.series]?.get(mk);
        const j = rec?.observationMonth != null ? monthIndex(rec.observationMonth) - monthIndex(WARMUP_START) : -1;
        const t = getT(b.series, b.transform);
        const ok = rec?.status === 'ok' && j >= 0 && j < t.raw.length && t.raw[j] != null;
        if (!ok) missingBlocks.push({ block: b.block, series: b.series, transform: b.transform, kind: 'inflation', reason: rec?.status !== 'ok' ? rec?.missingReason ?? rec?.status : 'WARMUP_OR_TRANSFORM_NULL' });
      }
      const isReady = missingBlocks.length === 0;
      if (isReady) ready += 1;
      cellList.push({ m: mk, ready: isReady, missingBlocks });
    }
    const gateSeries = m.gate?.series ?? [];
    modelCoverage[m.id] = {
      requiredGrowth: growthBlocks.map((b) => ({ block: b.block, series: b.series, transform: b.transform, weight: b.weight })),
      requiredInflation: inflBlocks.map((b) => ({ block: b.block, series: b.series, transform: b.transform, weight: b.weight })),
      directionReady: { numerator: ready, denominator: cutoffMonths.length, pct: round((ready / cutoffMonths.length) * 100, 1), label: '전체 필수 방향 입력 + 워밍업(경보 제외)' },
      alerts: gateSeries.length
        ? { required: gateSeries, status: '미검증', reason: '게이트 계열(T10Y3M·NFCI)은 최초 발표값 빈티지가 없고 스냅숏은 주마다 개정되는 현재값이라 당시 경보를 재생할 수 없다(selectAsOf: source_unverified).' }
        : { required: [], status: '해당없음' },
      fullWithAlerts: gateSeries.length
        ? { status: '미검증', numerator: null, denominator: cutoffMonths.length, pct: '미검증', reason: '경보가 미검증이라 전체 비율을 숫자로 주장하지 않는다(경보 끈 진단만 제공).' }
        : { status: 'ok', numerator: ready, denominator: cutoffMonths.length, pct: round((ready / cutoffMonths.length) * 100, 1) },
      months: cellList,
    };
  }

  const modelSummaries = Object.fromEntries(Object.entries(results).map(([id, r]) => {
    const effRows = r.rows.filter((x) => x.m >= effectiveStart);
    const evOut = (e) => ({ month: e.decisionMonth ?? e.month, decisionMonth: e.decisionMonth ?? e.month, signalMonth: e.signalMonth ?? e.month, dir: e.dir });
    return [id, {
      id,
      label: r.label,
      kind: r.kind,
      months: r.months,
      signalMonths: r.signalMonths,
      seasonCounts: r.seasonCounts,
      transitions: r.transitions,
      confirmedSeasonLast: r.confirmedSeasonLast,
      concentrationBlockedMonths: r.concentrationBlockedMonths,
      concentrationRuleApplied: r.concentrationRuleApplied,
      leaveOneOut: r.leaveOneOut,
      gateSource: 'unverified-gate-disabled',
      alertsEnabled: false,
      effectiveRows: effRows.length,
      directionEventsA: eventsFromDirection(effRows, { minRunMonths: 1 }).map(evOut),
      directionEventsA2: eventsFromDirection(effRows, { minRunMonths: 2 }).map(evOut),
      unconfirmed: unconfirmedStats(effRows),
    }];
  }));

  const zipScanTotals = { totalRows: 0, blank: 0, dot: 0, nonNumeric: 0, neg: 0, zero: 0, badDate: 0, badRel: 0, dupPeriod: 0, relBeforePeriod: 0, relNotMonotonic: 0, extraCols: 0, emptyLines: 0 };
  for (const sc of Object.values(zipScanSeries)) for (const k of Object.keys(zipScanTotals)) zipScanTotals[k] += Number(sc[k] ?? 0);
  const zipScan = { series: zipScanSeries, totals: zipScanTotals, note: '보유 ALFRED ZIP 6개 전수 검사(원시 CSV 행 기준). CFNAIMA3 음수 84·0 3건은 부호 자유 지수라 유효값이다.' };

  const out = {
    schema: 'macro-vintage-replay/v1',
    generatedAt: new Date().toISOString(),
    window: WINDOW,
    effectiveWindow: { start: effectiveStart, end: WINDOW.end, months: WINDOW.months - (monthIndex(effectiveStart) - monthIndex(WINDOW.start)), note: '최초 발표값 워밍업(60개월) 때문에 초기 구간은 신호가 없다 — 개정치로 채우지 않았다. 경보(T10Y3M·NFCI)는 미검증이라 꺼 두고 비교한다.' },
    source: {
      kind: 'alfred-initial-release-only',
      how: 'ALFRED 공개 다운로드(빈티지 전체 선택 · Output Format: Observations, Initial Release Only · Zipped CSV)',
      files: Object.fromEntries(Object.entries(init).filter(([, v]) => v).map(([id, v]) => [id, { file: v.file, sha256: v.sha256, rows: v.rows.length }])),
      networkUsed: false,
    },
    rootCause: {
      symptom: 'v34 산출물: CPILFESL asPublishedPct 120/120(100%) · 전 계열 asPublishedUsablePct 100%',
      defects: [
        {
          where: 'tools/roadmap90_vintage_replay.mjs parseInitialReleaseCsv',
          defect: "Number('') === 0 이고 Number.isFinite(0) === true 이므로 값이 빈칸인 2025-10 행이 값 0 인 관측으로 들어왔다.",
          evidence: { series: 'CPILFESL', file: SERIES_FILES.CPILFESL, sha256: init.CPILFESL?.sha256 ?? null, line: 131, raw: '2025-10-01,,2025-12-18' },
          effect: 'monthsWithInitialValue 119→120, pctInitialValue 99.2→100.0 (RRSFS 도 같은 공란 2025-10-01,,2026-01-14 로 120/120).',
          modelImpact: '그 0 값은 pi3m6m·level3m 변환의 a<=0 조건에 걸려 변환값이 null 이 되고, 2025-12 컷오프에서는 같은 날(2025-12-18) 공표된 더 최근 관측 2025-11 이 먼저 선택돼 0 이 직접 선택되지는 않았다 — 모델 신호 변화 없이 커버리지 표만 부풀었다.',
        },
        {
          where: 'coverage.us[*].asPublishedUsablePct',
          defect: '100 - Object.values(asOfEvents[id].missingPct) — missingPct 는 숫자라 Object.values(number) === [] 이고 100 - [] === 100 이 된다.',
          effect: '결측이 있어도 전 계열 usable 이 항상 100% 로 출력됐다.',
        },
      ],
    },
    zipScan,
    rules: {
      values: '최초 발표값만 사용. 공란·.·잘못된 날짜는 결측/오류로 제외하고 최신 개정치로 채우지 않음. 양수 지수(INDPRO·RRSFS·CPILFESL·PCEPILFE)의 0 이하 값은 오류/결측, CFNAIMA3 의 0·음수는 유효값.',
      carry: '계약 data/data-contract-1b.json(1b.1.0)의 carryMaxMonths·publishLagSlaDays 를 selectAsOf 가 읽어, carryMonths = max(0, gapMonths − ceil(SLA/30)) > carryMaxMonths 이면 모델에 값을 주지 않는다(가용률에서도 제외).',
      gates: 'T10Y3M·NFCI 는 최초 발표값 빈티지가 없어(스냅숏은 주마다 개정되는 현재값) 당시 경보를 재생하지 않는다 — 미검증 · 경보 끈 별도 진단만 실행(알림/pivot 없음).',
      mixingPolicy: '최초 발표값만 사용한 결과와 당시까지 공개된 최신 개정판을 사용한 결과를 섞지 않는다 — 이 파일의 모형 결과는 모두 최초 발표값(경보 끈 진단)이다.',
      window: '2016-12~2026-11 (2단계와 같은 창)',
      releaseTime: '발표일이 컷오프와 같으면 공식 일정으로 확인한 발표 시각이 16:00 ET 마감 전일 때만 사용한다. 시각을 모르면 그날은 쓰지 않고 이전 발표분으로 내려간다.',
    },
    coverage,
    asPublished,
    asOfEvents,
    selectionLedger,
    gateAsPublished: {
      T10Y3M: {
        status: '미검증',
        reason: 'ALFRED 최초 발표값 빈티지 ZIP 을 보유하지 않았고(6 계열만 수집), 스냅숏 값은 2026-12 현재 개정치다. 당시 금리차 경보(pivot)를 as-published 로 재생할 수 없다.',
        snapshotSource: 'data/macro-snapshots/2026-12.json',
      },
      NFCI: {
        status: '미검증',
        reason: '시카고 연은 공식 설명상 NFCI 이력은 주마다 개정된다. 스냅숏 값은 현재 개정치이므로 당시 금융여건 경보(nfciStress)를 as-published 로 재생할 수 없다.',
        revisionNoteSource: NFCI_REVISION.source,
        revisionQuote: NFCI_REVISION.quote,
        snapshotSource: 'data/macro-snapshots/2026-12.json',
      },
      diagnostic: '경보를 끈(게이트 계열 제외) 별도 진단만 models / modelsAlertsDisabled 에 기록했다. 두 결과를 섞지 않는다.',
    },
    eligibility,
    models: modelSummaries,
    modelsAlertsDisabled: modelSummaries,
    coverageModels: modelCoverage,
    comparisons,
    interpretation: {
      note: '기준모형(US-BASE)과의 국면·방향 일치도이며 우열 점수가 아니다. 최초 발표값 재생은 "그때 처음 발표된 숫자로 판단했다면"이며, 그 시점 최신 개정치와는 다르다.',
      notDone: '빈티지별 개정 전체(그 시점 최신값) 재생은 ALFRED API 키가 필요해 확보하지 못했다 — 채우지 않고 남긴다.',
      alertNotDone: 'NFCI·T10Y3M 당시 경보 재생은 빈티지 ZIP 이 없어 미검증이다.',
      officialTurningPoints: '미국 공통 비교 시작일이 2020-05 라 2020-02 정점·2020-04 저점이 비교 창 밖에 있다 → 평가된 공식 전환점 0건(지시서 3).',
    },
  };
  /* coverage.models 별칭(테스트·보고서가 쓰는 이름) */
  out.coverage.models = modelCoverage;

  if (print) {
    console.log(`미국 당시 값 재생 (${WINDOW.start}~${WINDOW.end})`);
    console.log('계열        빈티지날짜   ①최초공표값     ②컷오프 사용가능    결측사유');
    for (const [id, c] of Object.entries(coverage.us)) {
      const iv = c.initialValue;
      const uc = c.usableAtCutoff;
      console.log(`${id.padEnd(10)} ${String(c.vintageDatePct ?? '-').padStart(7)}%  ${String(iv.pct).padStart(5)}% (${iv.numerator}/${iv.denominator})  ${String(uc.pct).padStart(5)}% (${uc.numerator}/${uc.denominator})  ${JSON.stringify(c.missingReasons)}`);
    }
    for (const [id, r] of Object.entries(results)) {
      const cmp = comparisons[id];
      const mc = modelCoverage[id];
      console.log(`${id.padEnd(8)} 신호 ${String(r.signalMonths).padStart(3)} · 방향입력+워밍업 ${mc.directionReady.numerator}/${mc.directionReady.denominator} · 경보 ${mc.alerts.status}`
        + (cmp ? ` · 기준 대비 국면 ${cmp.seasonAgreePct}% 방향 ${cmp.directionAgreePct}%` : ' · 기준'));
    }
    console.log(`게이트(NFCI·T10Y3M): ${out.gateAsPublished.T10Y3M.status} (경보 끈 별도 진단만 실행)`);
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const write = !process.argv.includes('--print');
  const json = process.argv.includes('--json');
  const out = runVintageReplay();
  if (write) {
    fs.writeFileSync(OUT, `${JSON.stringify(out, null, 1)}\n`);
    console.log(`wrote ${path.relative(ROOT, OUT)}`);
  }
  if (json) console.log(JSON.stringify(out, null, 1));
  else runVintageReplay({ print: true });
}
