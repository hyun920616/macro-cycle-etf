#!/usr/bin/env node
/**
 * tools/roadmap90_vintage_replay.mjs — 미국 '당시 값(as published)' 재생 (v34 재검수 4)
 *
 * 무엇이 문제였나
 *  - 1A 는 ALFRED 에서 **빈티지 날짜**만 받아 '발표일'을 복원했다. 2단계 비교는 그 발표일로
 *    as-of 선택을 했지만 **값은 최신 개정치**였다(`valueSource: current-revision`).
 *    빈티지 날짜가 있다는 것과 그때 값으로 재생할 수 있다는 것은 다른 문제다.
 *
 * 이 도구가 하는 일
 *  1) ALFRED 공개 다운로드(빈티지 전체 선택 · "Observations, Initial Release Only")에서 받은
 *     **최초 발표값과 최초 발표일**을 읽는다(`tools/.cache/alfred-initial/*.zip`).
 *     네트워크를 쓰지 않는다 — 내려받은 원본 파일을 그대로 읽는다.
 *  2) 두 비율을 **분리해서** 낸다.
 *     ⓐ 빈티지 날짜 발견률 — 그 달 값의 빈티지 날짜가 ALFRED 에 있는 비율(1A 실측)
 *     ⓑ 당시 값 재생 가능 비율 — 그 달 값의 **최초 발표값과 발표일**이 확보된 비율
 *  3) 결정월 M 의 판단에 'M 컷오프까지 실제로 발표된 최초 발표값'만 쓴다. 발표 전이거나 값이 없으면
 *     **결측으로 둔다 — 최신 개정치로 채우지 않는다**(2단계 하네스의 U-7 직전 값 한도도 그대로).
 *  4) 확보된 당시 값으로 미국 후보(US-BASE·US-C1·US-C2·US-V31)를 다시 돌려 기준모형 대비 비교한다.
 *
 * 한계(숨기지 않음)
 *  - '최초 발표값' 재생이다. 이후 개정으로 바뀐 값(그 시점 최신 개정치)은 쓰지 않는다.
 *    즉 "그때 처음 발표된 숫자로 판단했다면" 의 재생이고, "그때 알 수 있던 최신 숫자"와는 다르다.
 *    두 번째는 빈티지별 값 전체가 필요하다(ALFRED API 키 필요 — 이번 창에서는 확보하지 못했다).
 *  - 주간 계열(IC4WSA)은 주별 최초 발표값을 월평균해 월 값을 만든다(발표일 = 그 달 주별 발표일 중 마지막).
 *  - 시장금리(T10Y3M)·NFCI 는 개정 개념이 약해 동결 스냅숏 값을 쓴다(방향 채점 대상 아님, 게이트 전용).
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
import { monthIndex, monthKeyOf, monthList, evaluateEligibility, loadSnapshot, loadMonthlySeries } from './lib/step2-blocks.mjs';
import { runModel, agreement, buildCutoffs, pickAsOf } from './lib/step2-harness.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const INIT_DIRS = [path.join(ROOT, 'data', 'macro-initial-release'), path.join(ROOT, 'tools', '.cache', 'alfred-initial')];
const OUT = path.join(ROOT, 'data', 'roadmap-90-vintage-replay.json');
const CANDIDATES = path.join(ROOT, 'data', 'roadmap-90-step2-candidates.json');
const COVERAGE = path.join(ROOT, 'data', 'macro-vintage-coverage.json');
const CALENDAR = path.join(ROOT, 'data', 'market-calendars.json');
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

const SERIES_FILES = {
  INDPRO: 'INDPRO_4-2.zip',
  RRSFS: 'RRSFS_4.zip',
  IC4WSA: 'IC4WSA_4.zip',
  CPILFESL: 'CPILFESL_4.zip',
  PCEPILFE: 'PCEPILFE_4.zip',
  CFNAIMA3: 'CFNAIMA3_4.zip',
};

/** 최초 발표값 CSV → [{month, date, value}] (월 계열은 1건, 주간은 여러 건). */
export function parseInitialReleaseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  const head = lines[0].split(',');
  const rows = [];
  for (const line of lines.slice(1)) {
    const [d, v, rel] = line.split(',');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d ?? '')) continue;
    const value = Number(v);
    if (!Number.isFinite(value)) continue;
    rows.push({ date: d, month: d.slice(0, 7), value, releaseDate: /^\d{4}-\d{2}-\d{2}$/.test(rel ?? '') ? rel : null });
  }
  return { head, rows };
}

export function loadInitialRelease() {
  const out = {};
  for (const [id, file] of Object.entries(SERIES_FILES)) {
    const p = INIT_DIRS.map((d) => path.join(d, file)).find((x) => fs.existsSync(x)) ?? null;
    if (!p) { out[id] = null; continue; }
    const entries = readZipEntries(fs.readFileSync(p));
    const csvName = Object.keys(entries).find((n) => n.endsWith('.csv'));
    if (!csvName) { out[id] = null; continue; }
    const { rows } = parseInitialReleaseCsv(entries[csvName].toString('utf8'));
    out[id] = { file, sha256: crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'), rows };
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
  const cutoffMonths = monthList(WINDOW.start, WINDOW.end);
  const cutoffs = buildCutoffs(cutoffMonths, calendar);

  const init = initial ?? loadInitialRelease();
  const monthly = new Map();
  const release = new Map();
  const asPublished = {};
  for (const id of Object.keys(SERIES_FILES)) {
    const d = init[id];
    if (!d) { asPublished[id] = { available: false }; continue; }
    const m = toMonthly({ rows: d.rows, weekly: id === 'IC4WSA' });
    monthly.set(id, m.values);
    release.set(id, m.releases);
    let have = 0;
    let usable = 0;
    for (const mk of cutoffMonths) {
      const v = m.values.get(mk);
      const rel = m.releases.get(mk);
      if (v != null && rel) have += 1;
      if (v != null && rel && rel <= cutoffs.get(mk).isoDate) usable += 1;
    }
    asPublished[id] = {
      available: true,
      file: d.file,
      fileSha256: d.sha256,
      rows: d.rows.length,
      monthsWithInitialValue: have,
      pctInitialValue: round((have / WINDOW.months) * 100, 1),
      monthsUsableAtCutoff: usable,
      pctUsable: round((usable / WINDOW.months) * 100, 1),
      firstMonth: [...m.values.keys()].sort()[0] ?? null,
      lastMonth: [...m.values.keys()].sort().at(-1) ?? null,
    };
  }

  /* 게이트 계열(시장금리·NFCI) — 동결 스냅숏에서(방향 채점 대상 아님) */
  const snapshot = loadSnapshot(ROOT, '2026-12');
  for (const id of ['T10Y3M', 'NFCI']) {
    monthly.set(id, loadMonthlySeries(ROOT, { snapshot, seriesId: id }));
  }

  /* 결정월별 as-of — 최초 발표일이 컷오프를 넘으면 그 달 값은 '아직 없음' */
  const used = new Map();
  const asOfEvents = {};
  for (const id of monthly.keys()) {
    const rel = release.get(id) ?? null;
    const perMonth = new Map();
    let missing = 0;
    for (const mk of cutoffMonths) {
      const rec = pickAsOf({ monthlyMap: monthly.get(id), releaseMap: rel, decisionMonth: mk, cutoffDate: cutoffs.get(mk).isoDate, lagMonths: 0 });
      perMonth.set(mk, rec);
      if (!rec) missing += 1;
    }
    used.set(id, perMonth);
    asOfEvents[id] = { missingMonths: missing, missingPct: round((missing / WINDOW.months) * 100, 1) };
  }

  const months = monthList(WARMUP_START, WINDOW.end);
  const evalSet = new Set(cutoffMonths);
  const monthOffset = monthIndex(WARMUP_START);
  /* 월 배열 위치로 used 를 옮긴다(하네스와 같은 형태). */
  const usedAligned = new Map();
  for (const [id, perMonth] of used) usedAligned.set(id, new Map([...perMonth].map(([mk, rec]) => [mk, rec ? { obsMonth: rec.obsMonth, value: rec.value, gapMonths: rec.gapMonths, firstAvailableAt: rec.firstAvailableAt } : null])));
  void monthOffset;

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
    eligibility[m.id] = { ...elig, judged, concentrationRuleApplied: applyGate };
  }
  const base = results['US-BASE'];
  /* 실효 비교 구간 — 최초 발표값 워밍업(60개월) 때문에 초기 몇 달은 신호가 없다(개정치로 채우지 않음). */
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

  const asOfEventsPre = asOfEvents;

  /* 빈티지 날짜 발견률(1A) vs 당시 값 재생 가능 비율 — 분리 보고 */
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
  const krVintage = (cov.kr ?? []).map((k) => ({ id: k.id, vintageAvailable: k.vintageAvailable, windows: k.windows }));
  const krInitial = (cov.kr ?? []).every((k) => k.vintageAvailable === false) ? 0 : null;

  const coverage = {
    unit: '% of 120 months (2016-12~2026-11)',
    us: Object.fromEntries(Object.keys(SERIES_FILES).map((id) => [id, {
      vintageDatePct: usVintage[id]?.pctVintageDates ?? null,
      asPublishedPct: asPublished[id]?.pctInitialValue ?? null,
      asPublishedUsablePct: round(100 - (Object.values(asOfEventsPre[id]?.missingPct ?? 0)), 1),
      note: '빈티지 날짜 = ALFRED 에 그 달 값의 빈티지 날짜가 있는 비율(1A) / 당시 값 = 최초 발표값·발표일이 확보된 비율',
    }])),
    kr: { vintageDatePct: 0, asPublishedPct: krInitial, note: 'ECOS·KOSIS 는 빈티지·최초 발표값을 제공하지 않는다(1A 실측). K-Live 2027-01~ 전진 스냅숏으로만 가능', series: krVintage },
  };

  const out = {
    schema: 'macro-vintage-replay/v1',
    generatedAt: new Date().toISOString(),
    window: WINDOW,
    effectiveWindow: { start: effectiveStart, end: WINDOW.end, months: WINDOW.months - (monthIndex(effectiveStart) - monthIndex(WINDOW.start)), note: '최초 발표값 워밍업(60개월) 때문에 초기 구간은 신호가 없다 — 개정치로 채우지 않았다. 비교는 이 구간에서 한다.' },
    source: {
      kind: 'alfred-initial-release-only',
      how: 'ALFRED 공개 다운로드(빈티지 전체 선택 · Output Format: Observations, Initial Release Only · Zipped CSV)',
      files: Object.fromEntries(Object.entries(init).filter(([, v]) => v).map(([id, v]) => [id, { file: v.file, sha256: v.sha256, rows: v.rows.length }])),
      networkUsed: false,
    },
    rules: {
      values: '최초 발표값만 사용. 발표 전·값 없음은 결측(최신 개정치로 채우지 않음)',
      carry: '2단계 하네스 U-7 직전 값 한도 그대로',
      gates: 'T10Y3M·NFCI 는 동결 스냅숏(시장 자료, 방향 채점 대상 아님)',
      window: '2016-12~2026-11 (2단계와 같은 창)',
    },
    coverage,
    asPublished,
    asOfEvents,
    eligibility,
    models: Object.fromEntries(Object.entries(results).map(([id, r]) => [id, {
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
    }])),
    comparisons,
    interpretation: {
      note: '기준모형(US-BASE)과의 국면·방향 일치도이며 우열 점수가 아니다. 최초 발표값 재생은 "그때 처음 발표된 숫자로 판단했다면"이며, 그 시점 최신 개정치와는 다르다.',
      notDone: '빈티지별 개정 전체(그 시점 최신값) 재생은 ALFRED API 키가 필요해 확보하지 못했다 — 채우지 않고 남긴다.',
    },
  };

  if (print) {
    console.log(`미국 당시 값 재생 (${WINDOW.start}~${WINDOW.end})`);
    console.log('계열            빈티지 날짜  당시 값  컷오프 사용가능');
    for (const [id, c] of Object.entries(coverage.us)) {
      console.log(`${id.padEnd(10)} ${String(c.vintageDatePct ?? '-').padStart(8)}% ${String(c.asPublishedPct ?? '-').padStart(7)}% ${String(c.asPublishedUsablePct ?? '-').padStart(9)}%`);
    }
    for (const [id, r] of Object.entries(results)) {
      const cmp = comparisons[id];
      console.log(`${id.padEnd(8)} ${String(r.months).padStart(3)}개월 · 신호 ${String(r.signalMonths).padStart(3)} · 집중차단 ${String(r.concentrationBlockedMonths).padStart(2)} · 마지막 ${r.confirmedSeasonLast ?? '-'}`
        + (cmp ? ` · 기준 대비 국면 ${cmp.seasonAgreePct}% 방향 ${cmp.directionAgreePct}%` : ' · 기준'));
    }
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
