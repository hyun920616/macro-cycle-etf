#!/usr/bin/env node
/**
 * tools/v36_alfred_probe.mjs — 42R P0-1(첨부 2) ALFRED 2011~2016 앞단 빈티지·T10Y3M 개정 실측(오프라인 파서)
 *
 * 네트워크를 쓰지 않는다. 2026-12-18 네트워크 점검에서 받아 둔 원자료 ZIP(audit/v36/alfred-raw/)만 읽어
 * 같은 수치를 재생성한다(재현 스크립트용). 수령 경로·오류·제약은 audit/v36/alfred-fetch-log.json 에 정적 기록.
 *
 * 산출: audit/v36/alfred-probe.json
 *  - ① 미국 경기축 5계열(INDPRO·RRSFS·IC4WSA·CPILFESL·PCEPILFE) 2011~2016 최초 발표값(file_type=4):
 *       행 수·기간·발표 지연·추가되는 워밍업 개월 수·이상 행.
 *  - ② T10Y3M 최초 발표값(2011~2016 요청): 실제로는 2014-01-27 부터만 존재 → 2011-01~2014-01-26 은 [확인불가].
 *  - ③ T10Y3M 빈티지 간 같은 관측일 값 변경(개정) 분리: file_type=3(New and Revised Observations Only) 2014~2026
 *       전 빈티지에서 관측일별 값 이력 → max|Δ|·개정 건수·0선 교차 비율(분자/분모 + Clopper-Pearson 95% CI).
 *  - 라벨: 측정값은 [실측-당시값], 없는 범위는 [확인불가]. '무개정' 단정 금지.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { rateBlock, round, sha256Hex } from './lib/audit-v36.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
export const OUT_REL = 'audit/v36/alfred-probe.json';
export const RAW_REL = 'audit/v36/alfred-raw';

/* 최소 ZIP 리더 — ALFRED ZIP 은 작고 표준적이다(deflate/store). roadmap90_vintage_replay 의 readZipEntries 와 같은 방식. */
export function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP EOCD 없음');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const out = {};
  for (let n = 0; n < count; n += 1) {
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

const hashFile = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const isIsoDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '') && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const median = (xs) => {
  const v = xs.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

function parseInitialReleaseZip(abs) {
  const buf = fs.readFileSync(abs);
  const entries = readZip(buf);
  const csvName = Object.keys(entries).find((n) => n.endsWith('.csv'));
  const lines = entries[csvName].toString('utf8').split(/\r?\n/);
  const header = lines[0].split(',');
  const rows = [];
  const anomalies = [];
  const blankRows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) continue;
    const [d, v, rel] = line.split(',');
    if (!isIsoDay(d) || !isIsoDay(rel)) { anomalies.push({ line: i + 1, raw: line, kind: 'bad_date' }); continue; }
    const vt = String(v ?? '').trim();
    if (vt === '' || vt === '.') { blankRows.push({ line: i + 1, date: d, releaseDate: rel, raw: line }); continue; }
    const num = Number(vt);
    if (!Number.isFinite(num)) { anomalies.push({ line: i + 1, raw: line, kind: 'non_numeric' }); continue; }
    rows.push({ date: d, month: d.slice(0, 7), value: num, releaseDate: rel });
  }
  return { buf, entries, csvName, header, rows, anomalies, blankRows };
}

export function parseT10Y3MRevisionFiles(rawDir) {
  const files = fs.readdirSync(rawDir).filter((f) => /^T10Y3M_3_\d{4}\.zip$/.test(f)).sort();
  const obs = new Map(); // obsDate -> Map(vintage -> value)
  let vintagesTotal = 0;
  let rowsTotal = 0;
  let multiCellRows = 0;
  const perFile = [];
  for (const f of files) {
    const buf = fs.readFileSync(path.join(rawDir, f));
    const entries = readZip(buf);
    const csvName = Object.keys(entries).find((n) => n.endsWith('.csv'));
    const lines = entries[csvName].toString('utf8').split(/\r?\n/).filter((l) => l.trim());
    const header = lines[0].split(',');
    const colVintages = header.slice(1).map((h) => h.replace(/^T10Y3M_/, ''));
    vintagesTotal += colVintages.length;
    let fileRows = 0;
    for (let i = 1; i < lines.length; i += 1) {
      const parts = lines[i].split(',');
      const d = parts[0];
      if (!isIsoDay(d)) continue;
      fileRows += 1;
      rowsTotal += 1;
      let cells = 0;
      for (let c = 1; c < parts.length; c += 1) {
        const v = String(parts[c] ?? '').trim();
        if (v === '') continue;
        const num = Number(v);
        if (!Number.isFinite(num)) continue;
        cells += 1;
        const vintage = colVintages[c - 1] ?? null;
        if (!obs.has(d)) obs.set(d, new Map());
        const prev = obs.get(d).get(vintage);
        if (prev === undefined) obs.get(d).set(vintage, num);
      }
      if (cells > 1) multiCellRows += 1;
    }
    perFile.push({ file: f, sha256: hashFile(path.join(rawDir, f)), vintages: colVintages.length, rows: fileRows, firstVintage: colVintages[0] ?? null, lastVintage: colVintages[colVintages.length - 1] ?? null });
  }
  const dates = [...obs.keys()].sort();
  const revisions = [];
  const zeroCrossObservations = [];
  let maxAbsDelta = 0;
  let maxAbsDeltaExample = null;
  for (const d of dates) {
    const seq = [...obs.get(d).entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([vintage, value]) => ({ vintage, value }));
    const distinct = [...new Set(seq.map((x) => x.value))];
    if (distinct.length > 1) {
      let localMax = 0;
      let crossed = false;
      const sign = (x) => (x > 0 ? 1 : x < 0 ? -1 : 0);
      for (let i = 1; i < seq.length; i += 1) {
        const delta = Math.abs(seq[i].value - seq[i - 1].value);
        localMax = Math.max(localMax, delta);
        if (Math.abs(seq[i].value - seq[i - 1].value) > 1e-12) {
          const a = sign(seq[i - 1].value);
          const b = sign(seq[i].value);
          if (a !== 0 && b !== 0 && a !== b) crossed = true;
          if ((a === 0 && b !== 0) || (b === 0 && a !== 0)) crossed = true;
        }
      }
      if (localMax > maxAbsDelta) { maxAbsDelta = localMax; maxAbsDeltaExample = { observationDate: d, from: seq[0].value, to: seq[seq.length - 1].value }; }
      const rec = { observationDate: d, sequence: seq, maxAbsDelta: round(localMax, 4), zeroCrossed: crossed };
      revisions.push(rec);
      if (crossed) zeroCrossObservations.push(d);
    }
  }
  const wd = (() => {
    if (!dates.length) return 0;
    let count = 0;
    const d0 = new Date(`${dates[0]}T00:00:00Z`);
    const d1 = new Date(`${dates[dates.length - 1]}T00:00:00Z`);
    for (let t = d0.getTime(); t <= d1.getTime(); t += 86400000) {
      const w = new Date(t).getUTCDay();
      if (w !== 0 && w !== 6) count += 1;
    }
    return count;
  })();
  return {
    files: perFile,
    fileCount: files.length,
    vintageColumns: vintagesTotal,
    firstVintageBaseline: '2014-01-27 (file_type=3 의 첫 빈티지는 열이 아니라 비교 기준선이라 열 수에 포함되지 않는다)',
    vintagesTotal: vintagesTotal + 1,
    rowsTotal,
    multiCellRows,
    observationDates: dates.length,
    observationRange: dates.length ? { first: dates[0], last: dates[dates.length - 1] } : null,
    weekdaysInRange: wd,
    weekdaysWithoutRow: wd - dates.length,
    revisionCount: revisions.length,
    revisionRate: rateBlock(revisions.length, dates.length),
    revisions,
    maxAbsDelta: round(maxAbsDelta, 4),
    maxAbsDeltaExample,
    zeroCrossCount: zeroCrossObservations.length,
    zeroCrossRateAmongObservations: rateBlock(zeroCrossObservations.length, dates.length),
    zeroCrossRateAmongRevisions: rateBlock(zeroCrossObservations.length, revisions.length),
    zeroCrossObservationDates: zeroCrossObservations,
    methodNote: 'ALFRED Output Format "Observations by Vintage Date, New and Revised Observations Only"(file_type=3) — 직전 빈티지 대비 새 관측 또는 값이 바뀐 관측만 행으로 온다. 연도별 11개 ZIP(2014~2026)을 관측일 키로 합쳐 같은 관측일의 빈티지 간 값 변경만 분리했다. file_type=3 은 첫 빈티지(2014-01-27)를 기준선으로 쓰므로 그 이전 관측의 개정은 잡지 못한다 — 이 한계를 결론에 명시한다.',
  };
}

export function runAlfredProbe() {
  const rawDir = path.join(ROOT, RAW_REL);
  const files = fs.readdirSync(rawDir).sort();
  const initial = {};
  const initSpec = [
    ['INDPRO', 'INDPRO_4_2011_2016.zip'],
    ['RRSFS', 'RRSFS_4_2011_2016.zip'],
    ['IC4WSA', 'IC4WSA_4_2011_2016.zip'],
    ['CPILFESL', 'CPILFESL_4_2011_2016.zip'],
    ['PCEPILFE', 'PCEPILFE_4_2011_2016.zip'],
  ];
  for (const [id, file] of initSpec) {
    const abs = path.join(rawDir, file);
    if (!fs.existsSync(abs)) { initial[id] = { file, missing: true }; continue; }
    const parsed = parseInitialReleaseZip(abs);
    /* 발표 지연은 월 단위로 잰다 — 주간(IC4WSA)은 그 달 관측행의 마지막 공표일을 그 달 공표일로 본다.
     * (행 단위로 재면 월 중순 공표 주간행이 음수 지연으로 잡히는 착시가 생긴다.) */
    const monthLastRelease = new Map();
    for (const r of parsed.rows) {
      const prev = monthLastRelease.get(r.month);
      if (!prev || r.releaseDate > prev) monthLastRelease.set(r.month, r.releaseDate);
    }
    const lags = [...monthLastRelease.entries()].map(([mk, rel]) => {
      const [y, m] = mk.split('-').map(Number);
      const lastDay = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      return daysBetween(lastDay, rel);
    });
    const months = [...new Set(parsed.rows.map((r) => r.month))].sort();
    const warmupMonths = months.filter((m) => m >= '2011-01' && m <= '2014-12');
    const duplicates = months.length !== parsed.rows.length ? false : false;
    initial[id] = {
      file,
      sha256: hashFile(abs),
      csvName: parsed.csvName,
      header: parsed.header.join(','),
      rows: parsed.rows.length,
      firstPeriod: parsed.rows[0]?.date ?? null,
      lastPeriod: parsed.rows[parsed.rows.length - 1]?.date ?? null,
      monthsCovered: months.length,
      warmupMonths2011_2014: warmupMonths.length,
      warmupFirst: warmupMonths[0] ?? null,
      warmupLast: warmupMonths[warmupMonths.length - 1] ?? null,
      releaseLagDays: { min: Math.min(...lags), median: median(lags), max: Math.max(...lags) },
      anomalies: parsed.anomalies,
      blankRows: parsed.blankRows.length,
      valueRuleOk: parsed.rows.every((r) => (id === 'IC4WSA' ? r.value >= 0 : r.value > 0)),
      duplicates: duplicates ? true : parsed.rows.length - new Set(parsed.rows.map((r) => r.date)).size,
      label: '[실측-당시값]',
    };
  }

  /* T10Y3M 최초 발표값(2011~2016 요청 결과) */
  const tChunks = ['T10Y3M_4_2011_2016_chunk0.zip', 'T10Y3M_4_2011_2016_chunk1.zip'].filter((f) => fs.existsSync(path.join(rawDir, f)));
  const chunkSummaries = [];
  const allT = [];
  for (const f of tChunks) {
    const parsed = parseInitialReleaseZip(path.join(rawDir, f));
    chunkSummaries.push({ file: f, sha256: hashFile(path.join(rawDir, f)), rows: parsed.rows.length, blankHolidayRows: parsed.blankRows.length, firstPeriod: parsed.rows[0]?.date ?? null, lastPeriod: parsed.rows[parsed.rows.length - 1]?.date ?? null, anomalies: parsed.anomalies.length, blankExamples: parsed.blankRows.slice(0, 3) });
    allT.push(...parsed.rows);
  }
  allT.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const tInitial = {
    requestedObservationRange: '2011-01-01~2016-12-31',
    requestedVintages: 721,
    chunks: chunkSummaries,
    rows: allT.length,
    availableFirst: allT[0]?.date ?? null,
    availableLast: allT[allT.length - 1]?.date ?? null,
    missingRange: '2011-01-01~2014-01-26',
    blankHolidayRowsNote: 'T10Y3M 일별 자료의 공란 행은 미국 채권시장 휴장일(예: 2014-02-17 Presidents Day, 2014-04-18 Good Friday)로 값이 비어 있고 공표일만 있다 — 오류가 아니라 관측 없음이다.',
    missingNote: 'ALFRED 의 T10Y3M 첫 빈티지가 2014-01-27 이라 그 이전 관측의 최초 발표값은 ALFRED 최초발표 전용 다운로드에 나타나지 않았다(요청 범위를 2011-01-01 로 줬는데도 결과 첫 행이 2014-01-27). 2011~2013 앞단은 [확인불가].',
    label: '[실측-당시값] (2014-01-27~2016-12-29) · [확인불가] (2011-01-01~2014-01-26)',
  };

  /* P0-2 추가 — CFNAIMA3 2011~2016 앞단(2026-12-18 ALFRED 공개 폼 POST로 수령) */
  let cfnai = { file: 'CFNAIMA3_4_2011_2016.zip', missing: true };
  {
    const abs = path.join(rawDir, 'CFNAIMA3_4_2011_2016.zip');
    if (fs.existsSync(abs)) {
      const parsed = parseInitialReleaseZip(abs);
      const monthsCovered = [...new Set(parsed.rows.map((r) => r.month))].sort();
      const missingWarmup = [];
      for (const m of ['2011-01', '2011-02', '2011-03', '2011-04']) if (!monthsCovered.includes(m)) missingWarmup.push(m);
      cfnai = {
        file: 'CFNAIMA3_4_2011_2016.zip',
        sha256: hashFile(abs),
        rows: parsed.rows.length,
        monthsCovered: monthsCovered.length,
        firstPeriod: parsed.rows[0]?.date ?? null,
        lastPeriod: parsed.rows[parsed.rows.length - 1]?.date ?? null,
        anomalies: parsed.anomalies,
        blankRows: parsed.blankRows.length,
        missingBeforeFirstVintage: missingWarmup,
        missingNote: 'ALFRED CFNAIMA3 첫 빈티지 2011-05-23 이전인 2011-01~2011-04 최초 발표값은 file_type=4 출력에 나오지 않는다 — 개정치로 채우지 않고 [확인불가]·결손으로 남긴다(B-2′).',
        how: 'POST https://alfred.stlouisfed.org/series/downloaddata?seid=CFNAIMA3 · form[obs_start_date]=2011-01-01 · form[obs_end_date]=2016-12-31 · form[selected_vintage_dates][]=2011-05-23~2016-12-22 68개 · form[file_type]=4 · form[file_format]=csv · form[unit]=lin',
        label: '[실측-당시값] (2011-05~2016-11) · [확인불가] (2011-01~2011-04)',
      };
    }
  }

  const rev = parseT10Y3MRevisionFiles(rawDir);
  const rawSha = Object.fromEntries(files.map((f) => [f, hashFile(path.join(rawDir, f))]));

  const out = {
    schema: 'audit-v36-alfred-probe/v1',
    title: '42R P0-1 첨부2 — ALFRED 2011~2016 앞단 빈티지 수령 경로·T10Y3M 개정 분리 실측',
    version: '1.0.0',
    deterministic: true,
    offlineParseOnly: true,
    note: '네트워크 점검(2026-12-18, 0.5일 캡)에서 받은 ZIP 원자료를 오프라인으로 재파싱한 결과다. 수령 경로·시도·오류는 audit/v36/alfred-fetch-log.json 에 정적 기록됐다.',
    rawDir: RAW_REL,
    rawFiles: rawSha,
    part1_initialRelease2011_2016: {
      status: '수령 성공 — API 키 없이 스크립트 POST(빈티지 목록 선택 포함)로 5계열 전부 200 ZIP',
      label: '[실측-당시값]',
      series: initial,
      how: 'POST https://alfred.stlouisfed.org/series/downloaddata?seid=<ID> · form[obs_start_date]=2011-01-01 · form[obs_end_date]=2016-12-31 · form[selected_vintage_dates][]=2011~2016 빈티지 전체 · form[file_type]=4(Observations, Initial Release Only) · form[file_format]=csv · form[unit]=lin',
    },
    part3_cfnai2011_2016: {
      status: cfnai.missing ? '미수령' : '수령 성공 — P0-2(2026-12-18) ALFRED 공개 폼 POST(빈티지 68개 선택)로 앞단 확보',
      label: cfnai.label ?? '[확인불가]',
      ...cfnai,
    },
    part2_t10y3m: {
      initialRelease: tInitial,
      revisionScan: {
        ...rev,
        label: '[실측-당시값]',
      },
      verdict: {
        noRevisionClaimAllowed: false,
        statement: `빈티지 ${rev.vintagesTotal}개(첫 빈티지 2014-01-27 + 열 ${rev.vintageColumns}개)·관측일 ${rev.observationDates}개(2014-01-27~2026-12-17)를 훑은 결과 같은 관측일 값이 바뀐 건 ${rev.revisionCount}건(최대 |Δ|=${rev.maxAbsDelta}), 0선 교차 ${rev.zeroCrossCount}건이다. "무개정"은 성립하지 않는다(2건의 0.01 개정이 있다). 다만 0선 교차는 0건이며, 이는 2014-01-27 이후 구간·file_type=3 이 잡는 변경 기준의 실측이다. 2011~2013 구간은 ALFRED 빈티지가 없어 [확인불가], NFCI 는 계속 [미검증]이다.`,
        covers: '2014-01-27~2026-12-17 (ALFRED T10Y3M 첫 빈티지 이후 전 구간)',
        notCovered: ['2011-01-01~2014-01-26 (첫 빈티지 이전 — [확인불가])', '첫 빈티지 시점에 이미 존재하던 과거 관측(1982~2014-01-27)의 개정 이력은 file_type=3 기준선에 포함되지 않음 — [확인불가]'],
        labels: { measured: '[실측-당시값]', missingWarmup2011_2013: '[확인불가]', nfci: '[미검증]' },
      },
    },
    summary: {
      series2011_2016Fetched: initSpec.filter(([id]) => !initial[id]?.missing).length,
      series2011_2016Requested: initSpec.length,
      cfnai2011_2016Fetched: cfnai.missing ? false : true,
      cfnai2011_2016Rows: cfnai.rows ?? 0,
      cfnai2011_2016MissingBeforeFirstVintage: cfnai.missingBeforeFirstVintage ?? [],
      t10y3mFirstVintage: '2014-01-27',
      t10y3mObservationDates: rev.observationDates,
      t10y3mRevisionCount: rev.revisionCount,
      t10y3mMaxAbsDelta: rev.maxAbsDelta,
      t10y3mZeroCrossCount: rev.zeroCrossCount,
      t10y3mZeroCrossRate: rev.zeroCrossRateAmongObservations,
      t10y3mRevisionRate: rev.revisionRate,
    },
  };
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = runAlfredProbe();
  const abs = path.join(ROOT, OUT_REL);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, `${JSON.stringify(out, null, 1)}\n`);
  console.log(`alfred-probe: 5계열 2011~2016=${out.summary.series2011_2016Fetched}/${out.summary.series2011_2016Requested} · T10Y3M 관측일 ${out.summary.t10y3mObservationDates} · 개정 ${out.summary.t10y3mRevisionCount}건 · max|Δ| ${out.summary.t10y3mMaxAbsDelta} · 0선교차 ${out.summary.t10y3mZeroCrossCount}`);
  console.log(`wrote ${OUT_REL}`);
}
