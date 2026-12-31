#!/usr/bin/env node
/**
 * 라벨 주의(2026-12-31): 조사월 2017-09·2020-05 는 2026-12-30 발표 전 잠정 라벨 기준이다. 공식 수정(2017-11 정점 확정·2020-05 저점 확정·2022-09 정점 잠정)은 data/cycle-labels.json v1.1.0 / docs/kr-reference-date-2026-12-30-recalc.md. * tools/roadmap90_kr_vintage.mjs — 한국 전환점(2017-09, 2020-05) 당시 데이터 복원 조사 (v35 2항목)
 *
 * 목적
 *  - 새 후보를 늘리지 않고, 이미 실행된 KR-D1(광공업생산·소매판매·취업자)의 '당시 값'을
 *    공식 보도자료 원문(국가데이터처 게시 PDF)에서 복원해 트랙을 분리한다.
 *      · Partial Vintage : 당시 발표 판에서 복원한 값 (발표일·판·기준연도·표/페이지·해시 포함)
 *      · K-Rev           : 현행 ECOS 개정치 (참고 트랙, 당시 값 검증 아님)
 *      · K-Live          : 2027-01~ 전진 스냅숏 (아직 0개월)
 *  - 빈칸을 최신값으로 메우거나 전체 기간 가용률로 외삽하지 않는다. 못 구한 칸은 값 null · '미확정'.
 *  - 후보 파일·잠긴 계약·가중치는 읽기만 하고 바꾸지 않는다(해시를 결과에 기록해 비교만 한다).
 *
 * 입력: data/roadmap-90-kr-vintage-sources.json  (공식 원문 PDF에서 추출한 발표 판 기록 + 해시)
 *       data/macro-kr3-series/*.json              (현행 ECOS 개정치 K-Rev)
 * 출력: data/roadmap-90-kr-vintage-probe.json
 *
 * 사용
 *   node tools/roadmap90_kr_vintage.mjs          # 표 + JSON 쓰기
 *   node tools/roadmap90_kr_vintage.mjs --print  # JSON 쓰지 않고 표만
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const SOURCES_PATH = path.join(ROOT, 'data', 'roadmap-90-kr-vintage-sources.json');
const OUT = path.join(ROOT, 'data', 'roadmap-90-kr-vintage-probe.json');
const KR3_DIR = path.join(ROOT, 'data', 'macro-kr3-series');
const EVAL_WINDOW = { start: '2016-12', end: '2026-11', months: 120 };

const SERIES_META = {
  'KR-B1p': { label: '광공업생산지수(계절조정)', kind: 'index', revUnit: '2020=100', momKey: 'gongMomPct', indexKey: 'gongIndex', indexPageKey: 'gongIndex' },
  'KR-B1b': { label: '소매판매액지수(계절조정)', kind: 'index', revUnit: '2020=100', momKey: 'retailMomPct', indexKey: 'retailIndex', indexPageKey: 'retail' },
  'KR-B2': { label: '취업자 수(계절조정)', kind: 'level', revUnit: '천명' },
};
const KR3_FILE = {
  'KR-B1p': '901Y033_AB00_2_201301_202612.json',
  'KR-B1b': '901Y100_G0_T3_201301_202612.json',
  'KR-B2': '901Y027_I61BA_I28B_201301_202612.json',
};

const round = (x, d = 3) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const sha256File = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

function prevMonth(ym, k = 1) {
  let [y, m] = ym.split('-').map(Number);
  m -= k;
  while (m <= 0) { y -= 1; m += 12; }
  return `${y}-${String(m).padStart(2, '0')}`;
}
function monthRange(start, end) {
  const out = [];
  let [y, m] = start.split('-').map(Number);
  const [ey, em] = end.split('-').map(Number);
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

export function loadSources() {
  return readJson(SOURCES_PATH);
}

export function loadKr3Series() {
  const out = {};
  for (const [id, file] of Object.entries(KR3_FILE)) {
    const p = path.join(KR3_DIR, file);
    const d = readJson(p);
    out[id] = {
      id,
      name: d.name,
      unit: d.unit,
      fetchedAt: d.fetchedAt ?? null,
      sourceFile: path.relative(ROOT, p).replaceAll(path.sep, '/'),
      sourceHash: sha256File(p),
      values: d.values,
    };
  }
  return out;
}

/**
 * 발표 판 기록(releases)에서 한 관측월의 '같은 기준연도 판' 보고 이력을 시간순으로 모은다.
 * 다른 기준연도(개편판)의 보고는 같은 계열의 연속 개정이 아니므로 crossBaseEditions 로 분리한다.
 */
export function collectReports(sources, seriesId, month) {
  const meta = SERIES_META[seriesId];
  if (!meta || meta.kind !== 'index') return { reports: [], crossBaseEditions: [], baseYear: null };
  const all = [];
  for (const rel of Object.values(sources.releases)) {
    const rep = rel.reported?.[month];
    if (!rep) continue;
    const mom = rep[meta.momKey];
    const idx = rep[meta.indexKey];
    if (mom == null && idx == null) continue;
    const src = sources.sources[rel.sourceId];
    all.push({
      published: rel.published,
      sourceId: rel.sourceId,
      observationMonth: rel.observationMonth,
      baseYear: rel.baseYear ?? null,
      isFirstEditionOfMonth: rel.observationMonth === month,
      index: idx ?? null,
      momPct: mom ?? null,
      momPage: src?.extractedPages?.summary ?? null,
      indexPage: src?.extractedPages?.[meta.indexPageKey] ?? null,
    });
  }
  all.sort((a, b) => (a.published < b.published ? -1 : a.published > b.published ? 1 : 0));
  if (!all.length) return { reports: [], crossBaseEditions: [], baseYear: null };
  const first = all.find((r) => r.isFirstEditionOfMonth) ?? all[0];
  const baseYear = first.baseYear;
  const same = all.filter((r) => r.baseYear === baseYear);
  const cross = all.filter((r) => r.baseYear !== baseYear);
  const reports = same.map((r, i) => ({
    ...r,
    edition: i === 0 ? 'FIRST_RELEASE' : 'REVISED',
    editionLabel: i === 0 ? '최초 공표(잠정치 p)' : '개정 공표(잠정치 p)',
    baseEdition: `${baseYear}=100`,
  }));
  return { reports, crossBaseEditions: cross, baseYear };
}

export function buildCells(sources, kr3Series) {
  const survey = sources.surveyMonths;
  const cells = {};
  for (const id of Object.keys(SERIES_META)) {
    const meta = SERIES_META[id];
    const rev = kr3Series[id];
    cells[id] = {};
    for (const month of survey) {
      const revCell = {
        value: rev?.values?.[month] ?? null,
        unit: rev?.unit ?? meta.revUnit,
        baseYear: meta.kind === 'index' ? 2020 : null,
        seasonalAdjustment: meta.kind === 'index' || id === 'KR-B2' ? '계절조정' : null,
        sourceFile: rev?.sourceFile ?? null,
        sourceHash: rev?.sourceHash ?? null,
        fetchedAt: rev?.fetchedAt ?? null,
      };
      const liveCell = {
        status: '미확정',
        value: null,
        reason: 'NOT_COLLECTED_FUTURE',
        plannedStart: '2027-01',
        note: 'K-Live 전진 스냅숏은 2027-01부터 수집 예정 — 아직 없음(외삽·대체 없음)',
      };
      if (meta.kind === 'index') {
        const { reports, crossBaseEditions, baseYear } = collectReports(sources, id, month);
        if (reports.length) {
          const first = reports[0];
          const changes = [];
          let prev = { index: first.index, momPct: first.momPct };
          for (const r of reports.slice(1)) {
            if (r.index !== prev.index || r.momPct !== prev.momPct) {
              changes.push({
                published: r.published,
                sourceId: r.sourceId,
                editionLabel: r.editionLabel,
                baseEdition: r.baseEdition,
                index: r.index,
                momPct: r.momPct,
                pages: { summary: r.momPage, index: r.indexPage },
              });
            }
            prev = { index: r.index, momPct: r.momPct };
          }
          const restored = first.index != null && first.momPct != null;
          cells[id][month] = {
            series: id,
            seriesLabel: meta.label,
            observationMonth: month,
            unit: `${baseYear}=100`,
            baseYear,
            seasonalAdjustment: '계절조정',
            'Partial Vintage': {
              status: restored ? 'PARTIAL_VINTAGE_RESTORED' : '미확정',
              value: first.index,
              momPct: first.momPct,
              unit: `${baseYear}=100`,
              baseYear,
              seasonalAdjustment: '계절조정',
              firstRelease: {
                published: first.published,
                edition: first.editionLabel,
                sourceId: first.sourceId,
                pages: { summary: first.momPage, index: first.indexPage },
                note: `전월비 표: 요약 p.${first.momPage} / 지수 표: p.${first.indexPage}`,
              },
              revisions: changes,
              reports,
              crossBaseEditions,
              note: '가격·증감률(momPct)은 모델 지수 원값(value) 자리에 넣지 않는다. 같은 기준연도 판 안에서만 개정 이력을 잇는다.',
            },
            'K-Rev': revCell,
            'K-Live': liveCell,
          };
        } else {
          cells[id][month] = {
            series: id, seriesLabel: meta.label, observationMonth: month,
            unit: null, baseYear: null, seasonalAdjustment: '계절조정',
            'Partial Vintage': { status: '미확정', value: null, momPct: null, unit: null, baseYear: null, firstRelease: null, revisions: [], reports: [], crossBaseEditions: [], note: '해당 관측월의 당시 발판을 이번 조사에서 복원하지 못했다(추정·대체 없음).' },
            'K-Rev': revCell,
            'K-Live': liveCell,
          };
        }
      } else {
        const e = sources.employment?.[month];
        if (e) {
          const status = 'PARTIAL_VINTAGE_RESTORED';
          const reports = [{
            published: e.published, sourceId: e.sourceId, edition: 'FIRST_RELEASE', editionLabel: '최초 공표',
            value: e.saThousand, rawValue: e.rawThousand, page: e.page, unit: '천명', seasonalAdjustment: '계절조정',
          }];
          const revisions = [];
          if (e.heldAtNextRelease) {
            reports.push({
              published: e.heldAtNextRelease.published, sourceId: e.heldAtNextRelease.sourceId, edition: 'NEXT_RELEASE_CHECK',
              editionLabel: '다음 달 보도자료 확인(같은 값)', value: e.heldAtNextRelease.saThousand, rawValue: null,
              page: e.heldAtNextRelease.page, unit: '천명', seasonalAdjustment: '계절조정',
            });
            revisions.push({ ...e.heldAtNextRelease, status: e.heldAtNextRelease.saThousand === e.saThousand ? 'NO_CHANGE' : 'CHANGED' });
          }
          revisions.push({
            status: 'K_REV_NET_DIFFERENCE_ONLY',
            note: `현행 K-Rev(${rev?.values?.[month] ?? '없음'}) − 최초 공표(${e.saThousand}) = ${rev?.values?.[month] != null ? round(rev.values[month] - e.saThousand, 1) : null}천명. 단계별 개정 시점은 이번 조사에서 미확정.`,
          });
          cells[id][month] = {
            series: id, seriesLabel: meta.label, observationMonth: month,
            unit: '천명', baseYear: null, seasonalAdjustment: '계절조정',
            'Partial Vintage': {
              status, value: e.saThousand, momPct: null, unit: '천명', baseYear: null, seasonalAdjustment: '계절조정',
              rawValue: e.rawThousand,
              firstRelease: {
                published: e.published, edition: '최초 공표', sourceId: e.sourceId,
                pages: { summary: e.page, index: e.page },
                note: `고용동향 보도자료 p.${e.page} 경제활동인구 구성 표(취업자 계절조정계열 ${e.saThousand.toLocaleString()}천명, 원계열 ${e.rawThousand.toLocaleString()}천명)`,
              },
              revisions, reports, crossBaseEditions: [],
              note: '최초 공표 이후 다음 달 판본에서 값 유지(2017-09)는 확인했다. 그 뒤 계절조정 재추정 등으로 달라진 단계별 시점은 미확정이며 K-Rev와의 순차이만 기록한다.',
            },
            'K-Rev': revCell,
            'K-Live': liveCell,
          };
        } else {
          cells[id][month] = {
            series: id, seriesLabel: meta.label, observationMonth: month,
            unit: null, baseYear: null, seasonalAdjustment: '계절조정',
            'Partial Vintage': { status: '미확정', value: null, momPct: null, unit: null, baseYear: null, firstRelease: null, revisions: [], reports: [], crossBaseEditions: [], note: '이번 조사에서 해당 월 고용동향 원문을 복원하지 못했다(추정·대체 없음).' },
            'K-Rev': revCell,
            'K-Live': liveCell,
          };
        }
      }
    }
  }
  return cells;
}

/**
 * 판단일(cutoffDate) 기준으로 관측월(month)의 당시 판 값을 고른다.
 * 절단일과 같은 날 공표된 자료는 보도자료 배포시각(08:00 KST)이 장 마감 전이므로 사용 가능으로 본다.
 * 반환: {status:'AVAILABLE'|'NOT_YET_RELEASED', ...}
 */
export function resolveAsOf(cells, seriesId, month, cutoffDate) {
  const cell = cells?.[seriesId]?.[month];
  if (!cell) return { status: 'UNKNOWN_CELL', series: seriesId, observationMonth: month, cutoffDate, value: null, missingReason: 'UNKNOWN_CELL' };
  const pv = cell['Partial Vintage'];
  const reports = pv?.reports ?? [];
  const eligible = reports.filter((r) => r.published <= cutoffDate && r.edition !== 'NEXT_RELEASE_CHECK');
  if (!eligible.length) {
    return {
      status: 'NOT_YET_RELEASED', series: seriesId, seriesLabel: cell.seriesLabel, observationMonth: month, cutoffDate,
      value: null, index: null, momPct: null, rawValue: null, baseYear: null,
      published: null, sourceId: null, edition: null, editionLabel: null, pages: null,
      missingReason: 'NOT_YET_RELEASED', note: '절단일까지 공표된 판이 없다(이후 공표값을 앞당겨 쓰지 않는다).',
    };
  }
  const r = eligible[eligible.length - 1];
  const isIndex = SERIES_META[seriesId]?.kind === 'index';
  return {
    status: 'AVAILABLE', series: seriesId, seriesLabel: cell.seriesLabel, observationMonth: month, cutoffDate,
    value: r.value,
    index: isIndex ? r.index : null,
    momPct: isIndex ? r.momPct : null,
    rawValue: r.rawValue ?? null,
    unit: isIndex ? `${r.baseYear}=100` : '천명',
    baseYear: r.baseYear ?? null,
    seasonalAdjustment: '계절조정',
    published: r.published,
    sourceId: r.sourceId,
    edition: r.edition,
    editionLabel: r.editionLabel ?? null,
    pages: { summary: r.momPage ?? r.page ?? null, index: r.indexPage ?? r.page ?? null },
    missingReason: null,
    note: r.edition === 'FIRST_RELEASE' ? '최초 공표 판' : '이후 판에서 갱신된 값(같은 기준연도)',
  };
}

function coverageFraction(n, d) {
  return { numerator: n, denominator: d, pct: d ? round((n / d) * 100, 1) : null };
}

export function computeCoverage(cells, sources, kr3Series = null) {
  const survey = sources.surveyMonths;
  const perSeries = {};
  for (const id of Object.keys(SERIES_META)) {
    const m = cells[id];
    const restoredMonths = survey.filter((mo) => m[mo]['Partial Vintage'].status === 'PARTIAL_VINTAGE_RESTORED');
    const missingMonths = survey.filter((mo) => !restoredMonths.includes(mo));
    /* level3m 변환 준비: 관측월 M과 M-1, M-2, M-3 의 지수 원값이 모두 Partial Vintage 로 복원돼 있어야 한다. */
    const indexOf = (mo) => {
      const pv = m[mo]?.['Partial Vintage'];
      if (!pv || pv.status !== 'PARTIAL_VINTAGE_RESTORED') return null;
      return SERIES_META[id].kind === 'index' ? pv.value : pv.value; // B2도 수준값(천명)
    };
    const transformReady = survey.filter((mo) => [0, 1, 2, 3].every((k) => indexOf(prevMonth(mo, k)) != null));
    const windowMonths = monthRange(EVAL_WINDOW.start, EVAL_WINDOW.end);
    const inWindow = survey.filter((mo) => windowMonths.includes(mo));
    const kRevWindowCount = kr3Series?.[id]?.values
      ? windowMonths.filter((mo) => kr3Series[id].values[mo] != null).length
      : inWindow.filter((mo) => m[mo]['K-Rev'].value != null).length;
    perSeries[id] = {
      series: id,
      label: SERIES_META[id].label,
      surveyMonths: survey.length,
      partialVintageRestored: coverageFraction(restoredMonths.length, survey.length),
      restoredMonths,
      missingMonths: { count: missingMonths.length, list: missingMonths, status: '미확정' },
      transformReadyMonths: { count: transformReady.length, list: transformReady, denominator: survey.length, fraction: coverageFraction(transformReady.length, survey.length) },
      kRevAvailable: coverageFraction(survey.filter((mo) => m[mo]['K-Rev'].value != null).length, survey.length),
      kLiveAvailable: coverageFraction(0, survey.length),
      evaluationWindowPartialVintage: coverageFraction(inWindow.filter((mo) => m[mo]['Partial Vintage'].status === 'PARTIAL_VINTAGE_RESTORED').length, EVAL_WINDOW.months),
      evaluationWindowKRev: coverageFraction(kRevWindowCount, EVAL_WINDOW.months),
    };
  }
  const readySets = Object.keys(SERIES_META).map((id) => new Set(perSeries[id].transformReadyMonths.list));
  const d1Ready = survey.filter((mo) => readySets.every((s) => s.has(mo)));
  return {
    perSeries,
    krD1: {
      label: 'KR-D1 (광공업생산 0.40 + 소매판매 0.30 + 취업자 0.30)',
      requiredSeries: ['KR-B1p', 'KR-B1b', 'KR-B2'],
      partialVintageTransformReady: { count: d1Ready.length, list: d1Ready, denominator: survey.length, fraction: coverageFraction(d1Ready.length, survey.length) },
      status: d1Ready.length === 0
        ? '미검증(Partial Vintage 로 level3m 변환 가능한 조사월 0개 — 고용동향 월별 판본 미복원)'
        : `미검증(조사월 20개 중 최초 공표값 조합으로 level3m 계산 가능한 달 ${d1Ready.length}개[${d1Ready.join(', ')}]뿐 — 단일 판단시점 빈티지 재생·전 기간 검증 불가)`,
      firstPrintCombinationOnly: true,
      note: '후보·가중치·잠긴 계약은 변경하지 않았다. 위 준비 개월은 서로 다른 발표 판의 최초 공표값을 모은 조합이며 한 판단시점에 알 수 있던 단일 빈티지 재생이 아니다. K-Rev 120개월 창의 KR-D1 참고 결과는 data/roadmap-90-kr3-comparison.json 에 그대로 있다.',
    },
    tracks: {
      'Partial Vintage': '조사월 20개 안에서만 복원. 표본 창 밖으로 외삽하지 않는다.',
      'K-Rev': '현행 개정치 — 참고 트랙이며 당시 값 검증이 아니다.',
      'K-Live': '2027-01~ 전진 스냅숏 수집 예정(0개월).',
    },
  };
}

export function compositionCheck(sources) {
  const comp = sources.sources['comp-mods-composite-index'];
  const lc = (arr) => (arr ?? []).map((s) => s.toLowerCase());
  const leading = lc(comp.leading);
  const coincident = lc(comp.coincident);
  const lagging = lc(comp.lagging);
  const has = (list, words) => list.some((s) => words.some((w) => s.includes(w)));
  const out = {
    sourceId: comp.id,
    sourceUrl: comp.url,
    sourceSha256: comp.sha256,
    retrieved: comp.retrieved,
    reportClaimKo: '광공업생산·소매·고용이 선행지수에 직접 포함된다',
    official: {
      coincident: comp.coincident,
      leading: comp.leading,
      lagging: comp.lagging,
      coincidentKo: comp.coincidentKo,
      leadingKo: comp.leadingKo,
      laggingKo: comp.laggingKo,
    },
    classification: {
      광공업생산: { officialEn: 'Index of industrial production', group: '동행(Coincident)', inLeadingDirectly: false },
      소매판매: { officialEn: 'Index of retail sales', group: '동행(Coincident)', inLeadingDirectly: false },
      취업자: { officialEn: 'Number of employed persons', group: '후행(Lagging)', inLeadingDirectly: false, note: '동행에는 비농림어업취업자수(Non-agricultural employment size)가 있고, 후행의 취업자 수(Number of employed persons)와는 다른 항목이다.' },
    },
    leadingContains: {
      industrialProduction: has(leading, ['industrial production']),
      retailSales: has(leading, ['retail sales']),
      employedPersons: has(leading, ['employed persons']),
    },
    coincidentContains: {
      industrialProduction: has(coincident, ['industrial production']),
      retailSales: has(coincident, ['retail sales']),
      nonAgriculturalEmployment: has(coincident, ['non agricultural employment', 'non-agricultural employment']),
    },
    laggingContains: { employedPersons: has(lagging, ['number of employed persons']) },
    verdict: '오기(WRONG) — 공식 선행종합지수 7개 구성에 광공업생산·소매판매·취업자(취업자 수)는 직접 포함되지 않는다. 광공업생산·소매판매·비농림어업취업자수는 동행, 취업자 수는 후행 구성이다.',
    compositionVsSignalNote: '위 판정은 공식 구성(분류) 대조다. 실제 신호 중복은 구성과 별개로 signalOverlapDiagnostic 에서 따로 측정한다(분류가 다르다고 신호가 독립적이라는 뜻이 아니다).',
    lockedObjects: {
      candidatesFile: 'data/roadmap-90-step2-candidates.json',
      candidatesSha256: sha256File(path.join(ROOT, 'data', 'roadmap-90-step2-candidates.json')),
      contractFile: 'data/data-contract-1b.json',
      contractSha256: sha256File(path.join(ROOT, 'data', 'data-contract-1b.json')),
      changed: false,
      note: '후보 정의·가중치·잠긴 계약 파일은 읽기만 했고 해시는 수정 전 기준값과 같아야 한다.',
    },
  };
  return out;
}

/** ECOS 선행지수 캐시 읽기(다른 도구와 같은 캐시·스냅숏 경로). */
function readEcosLeading() {
  const cache = path.join(ROOT, 'tools', '.cache', 'cycle', 'ecos_901Y067_I16E_199001_209912.json');
  let raw;
  if (fs.existsSync(cache)) raw = readJson(cache);
  else {
    const snapDir = path.join(ROOT, 'data', 'macro-snapshots');
    const months = fs.existsSync(snapDir)
      ? fs.readdirSync(snapDir).filter((n) => /^\d{4}-\d{2}\.json$/.test(n)).sort().reverse() : [];
    for (const m of months) {
      const manifest = readJson(path.join(snapDir, m));
      const src = (manifest.sources || []).find((s) => path.basename(s.storedPath || '', '.gz') === 'ecos_901Y067_I16E_199001_209912');
      if (!src) continue;
      const bytes = zlib.gunzipSync(fs.readFileSync(path.join(ROOT, src.storedPath)));
      if (src.sha256 && crypto.createHash('sha256').update(bytes).digest('hex') !== src.sha256) throw new Error('선행지수 스냅숏 해시 불일치');
      raw = JSON.parse(bytes.toString('utf8'));
      break;
    }
  }
  if (!raw) throw new Error('ECOS 선행지수 캐시·스냅숏이 없다');
  const out = new Map();
  for (const r of raw?.StatisticSearch?.row || []) {
    const t = String(r.TIME ?? '');
    if (!/^\d{6}$/.test(t)) continue;
    const v = Number(r.DATA_VALUE);
    if (Number.isFinite(v)) out.set(`${t.slice(0, 4)}-${t.slice(4, 6)}`, v);
  }
  return out;
}

function pearson(xs, ys) {
  const n = xs.length;
  if (n < 3) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i += 1) {
    num += (xs[i] - mx) * (ys[i] - my);
    dx += (xs[i] - mx) ** 2;
    dy += (ys[i] - my) ** 2;
  }
  return dx > 0 && dy > 0 ? num / Math.sqrt(dx * dy) : null;
}

/**
 * 공식 구성과 별개로, 실제 신호 중복을 K-Rev 3개월 로그 변화 기준으로 진단한다(참고용, 모델 변경 아님).
 */
export function signalOverlapDiagnostic(kr3Series) {
  const li = readEcosLeading();
  const months = monthRange('2016-12', '2026-10').filter((m) => li.has(m));
  const compute3m = (get) => {
    const out = new Map();
    for (const m of months) {
      const a = get(prevMonth(m, 3));
      const b = get(m);
      if (a != null && b != null && a > 0 && b > 0) out.set(m, Math.log(b / a) * 100);
    }
    return out;
  };
  const li3 = compute3m((m) => li.get(m));
  const comps = {};
  for (const id of ['KR-B1p', 'KR-B1b', 'KR-B2']) {
    const vals = kr3Series[id].values;
    const c3 = compute3m((m) => vals[m]);
    const common = [...li3.keys()].filter((m) => c3.has(m));
    const xs = common.map((m) => c3.get(m));
    const ys = common.map((m) => li3.get(m));
    const agree = common.filter((m) => Math.sign(c3.get(m)) === Math.sign(li3.get(m))).length;
    comps[id] = {
      label: SERIES_META[id].label,
      pearsonWithLeading3m: round(pearson(xs, ys), 3),
      directionAgree: coverageFraction(agree, common.length),
      monthsUsed: common.length,
    };
  }
  return {
    status: 'K-REV_DIAGNOSTIC_ONLY',
    track: 'K-Rev(현행 개정치) 기준 — Partial Vintage 검증 아님, 모델·가중치 변경 없음',
    method: '두 계열의 3개월 로그 변화(%) 상관계수와 부호 일치율. 선행지수는 ECOS 901Y067/I16E 선행지수순환변동치.',
    window: { start: months[0] ?? null, end: months[months.length - 1] ?? null, months: months.length },
    perSeries: comps,
  };
}

export function turningPointChronology(cells) {
  const specs = {
    '2017-09': {
      'KR-B1p': ['2017-10-30', '2017-10-31', '2017-11-29', '2017-11-30', '2017-12-27', '2017-12-28', '2018-01-31'],
      'KR-B1b': ['2017-10-30', '2017-10-31', '2017-11-30', '2017-12-28', '2018-01-31'],
      'KR-B2': ['2017-10-17', '2017-10-18', '2017-11-14', '2017-11-15'],
    },
    '2020-05': {
      'KR-B1p': ['2020-06-29', '2020-06-30', '2020-07-30', '2020-07-31', '2020-08-31', '2020-09-29'],
      'KR-B1b': ['2020-06-29', '2020-06-30', '2020-07-30', '2020-07-31', '2020-08-31'],
      'KR-B2': ['2020-06-09', '2020-06-10'],
    },
  };
  const out = {};
  for (const [month, perSeries] of Object.entries(specs)) {
    out[month] = {};
    for (const [sid, cutoffs] of Object.entries(perSeries)) {
      out[month][sid] = {
        seriesLabel: SERIES_META[sid].label,
        observationMonth: month,
        cutoffs: cutoffs.map((c) => resolveAsOf(cells, sid, month, c)),
        kRev: { value: cells[sid][month]['K-Rev'].value, unit: cells[sid][month]['K-Rev'].unit, note: '현행 ECOS 개정치 — 당시 값 검증 아님' },
      };
    }
  }
  return out;
}

export function buildProbe({ sources = loadSources(), kr3Series = loadKr3Series(), includeOverlap = true } = {}) {
  const cells = buildCells(sources, kr3Series);
  const coverage = computeCoverage(cells, sources, kr3Series);
  const comp = compositionCheck(sources);
  const out = {
    schema: 'roadmap-90-kr-vintage-probe/v1',
    window: EVAL_WINDOW,
    surveyMonths: sources.surveyMonths,
    tracks: sources.tracks,
    scope: sources.scope,
    coverage,
    compositionCheck: comp,
    turningPoints: turningPointChronology(cells),
    cells,
    sourceRegister: Object.fromEntries(Object.values(sources.sources).map((s) => [s.id, {
      id: s.id, kind: s.kind, title: s.title, publisher: s.publisher, url: s.url,
      published: s.published ?? null, observationMonth: s.observationMonth ?? null,
      baseYear: s.baseYear ?? null, format: s.format, sha256: s.sha256, bytes: s.bytes ?? null, pages: s.pages ?? null,
      extractedPages: s.extractedPages ?? null,
    }])),
    integrity: {
      sourceHashLengthsOk: Object.values(sources.sources).every((s) => typeof s.sha256 === 'string' && s.sha256.length === 64),
      everyCellReportHasKnownSource: Object.values(cells).every((series) => Object.values(series).every((c) => (c['Partial Vintage'].reports || []).every((r) => sources.sources[r.sourceId]))),
      noEstimatedFill: Object.values(cells).every((series) => Object.values(series).every((c) => {
        const pv = c['Partial Vintage'];
        if (pv.status === '미확정') return pv.value === null;
        return c['K-Live'].value === null;
      })),
      note: '복원하지 못한 칸은 값 null·미확정으로 둔다. K-Rev 값을 Partial Vintage 자리에 복사하지 않는다.',
    },
  };
  if (includeOverlap) out.signalOverlapDiagnostic = signalOverlapDiagnostic(kr3Series);
  return out;
}

function printSummary(out) {
  console.log(`한국 전환점 당시 데이터 복원 조사 (${out.surveyMonths[0]}~${out.surveyMonths.at(-1)}, 조사월 ${out.surveyMonths.length}개)`);
  for (const [id, c] of Object.entries(out.coverage.perSeries)) {
    console.log(`${id.padEnd(6)} ${c.label} · Partial Vintage ${c.partialVintageRestored.numerator}/${c.partialVintageRestored.denominator} (${c.partialVintageRestored.pct}%) · level3m 준비 ${c.transformReadyMonths.count}/${c.transformReadyMonths.denominator} · K-Rev ${c.kRevAvailable.numerator}/${c.kRevAvailable.denominator} · K-Live ${c.kLiveAvailable.numerator}/${c.kLiveAvailable.denominator}`);
  }
  console.log(`KR-D1 Partial Vintage level3m 준비: ${out.coverage.krD1.partialVintageTransformReady.count}/${out.coverage.krD1.partialVintageTransformReady.denominator} — ${out.coverage.krD1.status}`);
  for (const month of ['2017-09', '2020-05']) {
    console.log(`\n[${month} 전환점]`);
    for (const [sid, tp] of Object.entries(out.turningPoints[month])) {
      const line = tp.cutoffs.map((c) => c.status === 'AVAILABLE'
        ? `${c.cutoffDate}→${sid === 'KR-B2' ? `${c.value?.toLocaleString()}천명` : `${c.momPct}%/${c.index}`}(${c.edition === 'FIRST_RELEASE' ? '최초' : '개정'}, ${c.published})`
        : `${c.cutoffDate}→미공표`).join(' | ');
      console.log(`${sid}: ${line} || K-Rev ${tp.kRev.value}`);
    }
  }
  console.log('\n선행지수 구성 대조:', out.compositionCheck.verdict);
  if (out.signalOverlapDiagnostic) {
    console.log('신호 중복 진단(K-Rev 참고, 별개 검사):');
    for (const [id, s] of Object.entries(out.signalOverlapDiagnostic.perSeries)) console.log(`  ${id}: r=${s.pearsonWithLeading3m} · 방향일치 ${s.directionAgree.numerator}/${s.directionAgree.denominator} (${s.directionAgree.pct}%)`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = buildProbe();
  if (!process.argv.includes('--print')) {
    fs.writeFileSync(OUT, `${JSON.stringify(out, null, 1)}\n`);
    console.log(`wrote ${path.relative(ROOT, OUT)}`);
  }
  printSummary(out);
}
