#!/usr/bin/env node
/**
 * 라벨 주의(2026-12-31): 이 감사는 2026-12-30 국가데이터처 발표 전 사전등록 당시의 잠정 라벨(2017-09 정점·2020-05 저점) 기준으로 동결했다. 2026-12-30 공식 수정(2017-11 정점 확정·2020-05 저점 확정·2022-09 정점 잠정)은 data/cycle-labels.json v1.1.0 과 docs/kr-reference-date-2026-12-30-recalc.md 를 본다.
 * tools/v36_p0_3.mjs — 42R P0-3 (한국 고용동향 15개월 최초공표값 복원 · K-Rev 괴리/Flip Rate · 대표성 매트릭스 · 동행지수 교차표)
 *
 * 사전 등록: docs/r36-p0-3-preregistration.md (커밋 63c7305 — 실측 계산 전 커밋)
 *  - 이 스크립트는 그 문서의 규칙을 그대로 실행한다. 결과를 보고 기간·정의·판정 기준을 바꾸지 않는다.
 *  - 오프라인·결정적(시각·Math.random 없음). 네트워크 없음.
 *
 * 입력(모두 저장소 안 커밋 파일 — 오프라인)
 *  - data/r36-p0-3-kr-employment-sources.json   : 고용동향 20개월(신규 15 + v35 5) 최초공표값·이중 전사·다음 달 판 확인
 *  - data/roadmap-90-kr-vintage-sources.json    : v35 원천(읽기만 — 고용 5개월 해시·값 일치 확인)
 *  - data/roadmap-90-kr-vintage-probe.json      : v35 Partial Vintage(KR-B1p·KR-B1b 20개월 값) — 읽기만
 *  - data/macro-kr3-series/*.json               : K-Rev 3시리즈
 *  - data/r36-p0-3-kr-coincident-index.json     : ECOS 901Y067/I16D 동행지수순환변동치 (442개월)
 *  - data/macro-snapshots/2026-12.json + raw    : ECOS·KOSIS·FRED 커밋 스냅숏(해시 검증)
 *  - fixtures/macro-kr.json                     : 수동 10지표 설명용(단일 스냅숏 → 커버리지 [확인불가])
 *
 * 산출 (audit/v36/)
 *  - p0-3-kr-employment-restoration.json : 20개월 최초공표값 복원표 + 커버리지 + 이중 전사·교차 대조 요약
 *  - p0-3-kr-discrepancy-fliprate.json   : K-Rev↔당시값 괴리 · Flip Rate(F1·F2·F3·합동) — 관측치와 CP 95% 상한 분리
 *  - p0-3-kr-representativeness-matrix.csv : 한국 지표별 대표성 매트릭스
 *  - p0-3-kr-coincident-crosswalk.csv · .json : 경기동행지수(순환변동치) 교차표 + 상세(시차 곡선·전환점)
 *  - p0-3-report.md                      : P0-3 리포트
 *  - coverage-matrix.csv · rubric-evidence.md 는 v36_bundle.mjs --tables 가 이 산출을 읽어 갱신
 *
 * 사용
 *   node tools/v36_p0_3.mjs           # 산출 쓰기
 *   node tools/v36_p0_3.mjs --print   # 쓰지 않고 요약만
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { clopperPearson, round } from './lib/audit-v36.mjs';
import { kosisCoreRows } from './lib/kr-core-cpi.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const AUDIT = path.join(ROOT, 'audit/v36');
const WINDOW = { start: '2016-12', end: '2026-11', months: 120 };
const SURVEY = [
  '2017-03', '2017-04', '2017-05', '2017-06', '2017-07', '2017-08', '2017-09', '2017-10', '2017-11', '2017-12',
  '2019-11', '2019-12', '2020-01', '2020-02', '2020-03', '2020-04', '2020-05', '2020-06', '2020-07', '2020-08',
];
const V35_RESTORED = ['2017-08', '2017-09', '2017-10', '2017-11', '2020-05'];
const P03_TARGETS = SURVEY.filter((m) => !V35_RESTORED.includes(m));
const SERIES = ['KR-B1p', 'KR-B1b', 'KR-B2'];
const KR3_FILES = {
  'KR-B1p': 'data/macro-kr3-series/901Y033_AB00_2_201301_202612.json',
  'KR-B1b': 'data/macro-kr3-series/901Y100_G0_T3_201301_202612.json',
  'KR-B2': 'data/macro-kr3-series/901Y027_I61BA_I28B_201301_202612.json',
};
const KR3_LABEL = { 'KR-B1p': '광공업생산지수(계절조정)', 'KR-B1b': '소매판매액지수(계절조정)', 'KR-B2': '취업자 수(계절조정)' };
const D1_WEIGHTS = { 'KR-B1p': 0.40, 'KR-B1b': 0.30, 'KR-B2': 0.30 };
const LABELS = ['[실측-당시값]', '[참고-개정치]', '[잠정치]', '[합성-스트레스]', '[확인불가]'];

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const sha256Buf = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const sha256File = (rel) => sha256Buf(fs.readFileSync(path.join(ROOT, rel)));
const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csvLine = (cells) => cells.map(csvCell).join(',');
const roundN = (x, d = 3) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const monthIdx = (mk) => { const [y, m] = mk.split('-').map(Number); return y * 12 + (m - 1); };
const monthKey = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
const monthRange = (start, end) => { const out = []; for (let i = monthIdx(start); i <= monthIdx(end); i += 1) out.push(monthKey(i)); return out; };
const signOf = (x) => (x > 0 ? 1 : x < 0 ? -1 : 0);
const median = (arr) => {
  const a = arr.filter((x) => x != null && Number.isFinite(x)).slice().sort((x, y) => x - y);
  if (!a.length) return null;
  const n = a.length;
  return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
};
const mean = (arr) => {
  const a = arr.filter((x) => x != null && Number.isFinite(x));
  return a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
};

/** Clopper-Pearson 95% 양측 CI + 관측치와 분리한 단측 95% 통계적 상한(α=0.05). */
function cpBlock(x, n) {
  if (n == null || n <= 0 || x == null || !Number.isInteger(n) || !Number.isInteger(x)) return null;
  const cp = clopperPearson(x, n);
  const cp90 = clopperPearson(x, n, 0.10); // 양측 90% 상한 = 단측 95% 상한
  return {
    numerator: x,
    denominator: n,
    observedPct: roundN((x / n) * 100, 3),
    ci95: {
      method: cp.approx ? 'Wilson 95% (Clopper-Pearson 대표본 대체)' : 'Clopper-Pearson 95%',
      lowPct: roundN(cp.low * 100, 3),
      highPct: roundN(cp.high * 100, 3),
    },
    cpUpper95OneSided: {
      alpha: 0.05,
      method: 'Clopper-Pearson 단측 95% 상한 (이항 정확)',
      valuePct: cp90.approx ? null : roundN(cp90.high * 100, 3),
    },
  };
}

/* ------------------------------------------------------------------ *
 * 1. 한국 고용동향 최초공표값 복원
 * ------------------------------------------------------------------ */

export function buildEmploymentRestoration() {
  const sourcesRel = 'data/r36-p0-3-kr-employment-sources.json';
  const src = readJson(sourcesRel);
  const v35 = readJson('data/roadmap-90-kr-vintage-sources.json');
  if (src.schema !== 'r36-p0-3-kr-employment-sources/v1') throw new Error(`고용 원천 스키마 오류: ${src.schema}`);
  if (JSON.stringify(src.surveyMonths) !== JSON.stringify(SURVEY)) throw new Error('조사월 목록이 사전 등록과 다르다');

  const months = [];
  let dualAgree = 0;
  let summaryReadable = 0;
  let summaryAgree = 0;
  let visualChecked = 0;
  let visualAgree = 0;
  let pressTimeConfirmed = 0;
  let pressTimeMatched = 0;
  let nextAvail = 0;
  let nextNoChange = 0;
  const nextChanges = [];
  const v35Issues = [];

  for (const m of SURVEY) {
    const r = src.employment[m];
    if (!r) throw new Error(`조사월 누락: ${m}`);
    const s = src.sources[r.sourceId];
    if (!s) throw new Error(`원천 정보 누락: ${r.sourceId}`);
    const restored = r.restored === true && r.saThousand != null;
    const agree = r.doubleTranscription?.agree === true;
    if (agree) dualAgree += 1;
    if (r.summaryCrossCheck?.readable) {
      summaryReadable += 1;
      if (r.summaryCrossCheck.agree === true) summaryAgree += 1;
    }
    if (r.summaryCrossCheck?.visualRawCheck) {
      visualChecked += 1;
      if (r.summaryCrossCheck.visualRawCheck.agreeWithRawThousand === true) visualAgree += 1;
    }
    const covPt = s.coverPressTime;
    if (covPt?.pressTimeConfirmed) {
      pressTimeConfirmed += 1;
      if (String(covPt.coverTime).slice(0, 10) === r.published) pressTimeMatched += 1;
    }
    if (r.nextReleaseCheck?.available) {
      nextAvail += 1;
      if (r.nextReleaseCheck.status === 'NO_CHANGE') nextNoChange += 1;
      else nextChanges.push({
        observationMonth: m, firstRelease: r.saThousand,
        nextReleasePublished: r.nextReleaseCheck.published,
        nextReleaseValue: r.nextReleaseCheck.saThousand, delta: r.nextReleaseCheck.delta,
      });
    }
    if (r.provenance === 'v35') {
      const c = r.v35Consistency ?? {};
      const ok = c.sha256Match === true && c.saThousandMatch === true && c.rawThousandMatch === true && c.publishedMatch === true;
      if (!ok) v35Issues.push(m);
      const orig = v35.employment?.[m];
      if (!orig || orig.saThousand !== r.saThousand) v35Issues.push(`${m}:value`);
    }
    months.push({
      observationMonth: m,
      provenance: r.provenance,
      sourceId: r.sourceId,
      title: s.title,
      published: r.published,
      url: s.url,
      sha256: s.sha256,
      bytes: s.bytes,
      pages: s.pages,
      saThousand: r.saThousand,
      rawThousand: r.rawThousand,
      unit: r.unit,
      seasonalAdjustment: r.seasonalAdjustment,
      restored,
      pagesExtracted: r.page,
      doubleTranscription: {
        engines: r.doubleTranscription.engines,
        pymupdf: { sa: r.doubleTranscription.pymupdf.sa, raw: r.doubleTranscription.pymupdf.raw },
        pypdf: { sa: r.doubleTranscription.pypdf.sa, raw: r.doubleTranscription.pypdf.raw },
        agree,
      },
      summaryCrossCheck: r.summaryCrossCheck,
      nextReleaseCheck: r.nextReleaseCheck,
    });
  }

  const newRestored = months.filter((x) => P03_TARGETS.includes(x.observationMonth) && x.restored).length;
  const allRestored = months.filter((x) => x.restored).length;
  const missingNew = P03_TARGETS.filter((m) => !months.find((x) => x.observationMonth === m).restored);

  return {
    schema: 'audit-v36-p0-3-kr-employment-restoration/v1',
    deterministic: true,
    preregistration: 'docs/r36-p0-3-preregistration.md',
    sourceFile: sourcesRel,
    sourceFileSha256: sha256File(sourcesRel),
    surveyMonths: SURVEY,
    p03TargetMonths: P03_TARGETS,
    v35RestoredMonths: V35_RESTORED,
    coverage: {
      p03NewTargets: cpBlock(newRestored, P03_TARGETS.length),
      allSurveyMonths: cpBlock(allRestored, SURVEY.length),
      v35Previous: { restored: V35_RESTORED.length, denominator: SURVEY.length, note: 'v35 복원 5개월 — P0-3 에서 값·해시 일치 확인 후 그대로 인용(수정 없음).' },
      unverifiedNew: { numerator: missingNew.length, denominator: P03_TARGETS.length, list: missingNew, note: '확보 실패 달은 [확인불가] + 사유 — 개정치 대체·보간·외삽 없음(B-3′).' },
    },
    dualTranscription: {
      rule: 'PyMuPDF 와 pypdf 두 엔진이 같은 표에서 같은 값(계절조정 취업자·원계열)을 내야 복원 인정. 불일치·미추출은 [확인불가].',
      agreement: cpBlock(dualAgree, SURVEY.length),
    },
    summaryCrossCheck: {
      readable: summaryReadable,
      agree: summaryAgree,
      imageOnly: SURVEY.length - summaryReadable,
      visualRawChecked: visualChecked,
      visualRawAgree: visualAgree,
      note: '요약 p.11 <경제활동인구 구성> 표가 텍스트로 읽히는 판은 계절조정·원계열을 대조. 그림 도표인 6개 판은 원계열 취업자를 렌더링해 눈으로 대조(visualRawCheck — 판정 게이트 아님).',
    },
    pressTimeCoverCheck: {
      confirmed: pressTimeConfirmed,
      matchedPublishedDate: pressTimeMatched,
      note: 'PDF 표지 보도일시/배포일시가 텍스트로 읽히는 판만 확인 — 게시판 게시일·08:00 과 일치. 표지가 그림인 판(5개)은 게시판 게시일 기준.',
    },
    nextReleaseCheck: {
      available: nextAvail,
      noChange: nextNoChange,
      changed: nextChanges.length,
      changes: nextChanges,
      note: '다음 달 판(조사월 M+1 판)의 같은 통계표에서 M 값이 최초공표값과 같은지 기록. 바뀐 달은 계절조정 재추정 등으로 다음 달 판에서 이미 달라진 관측 사실.',
    },
    v35Consistency: { issues: v35Issues, ok: v35Issues.length === 0 },
    months,
    sources: src.sources,
  };
}

/* ------------------------------------------------------------------ *
 * 2. K-Rev ↔ 당시값 괴리 · Flip Rate
 * ------------------------------------------------------------------ */

function loadKrRevSeries() {
  const out = {};
  for (const sid of SERIES) {
    const p = KR3_FILES[sid];
    const d = readJson(p);
    out[sid] = { values: d.values, unit: d.unit, name: d.name, sourceFile: p, sourceHash: sha256File(p), fetchedAt: d.fetchedAt ?? null };
  }
  return out;
}

export function loadPartialVintage() {
  const emp = readJson('data/r36-p0-3-kr-employment-sources.json');
  const probe = readJson('data/roadmap-90-kr-vintage-probe.json');
  const out = { 'KR-B2': {}, 'KR-B1p': {}, 'KR-B1b': {} };
  for (const m of SURVEY) {
    out['KR-B2'][m] = emp.employment[m].restored ? emp.employment[m].saThousand : null;
    out['KR-B1p'][m] = probe.cells['KR-B1p'][m]['Partial Vintage'].value;
    out['KR-B1b'][m] = probe.cells['KR-B1b'][m]['Partial Vintage'].value;
  }
  const base = { 'KR-B1p': {}, 'KR-B1b': {} };
  for (const sid of ['KR-B1p', 'KR-B1b']) {
    for (const m of SURVEY) base[sid][m] = probe.cells[sid][m].baseYear ?? null;
  }
  return { pv: out, baseYear: base };
}

const momPct = (a, b) => (a > 0 && b > 0 ? (b / a - 1) * 100 : null); // a -> b 증감률(%)
const level3m = (a, b) => (a > 0 && b > 0 ? 100 * Math.log(b / a) : null);

export function computeFlipAndDiscrepancy() {
  const kr = loadKrRevSeries();
  const { pv, baseYear } = loadPartialVintage();
  const pairs = [];
  for (let i = 1; i < SURVEY.length; i += 1) {
    const p = SURVEY[i - 1];
    const m = SURVEY[i];
    if (monthIdx(m) - monthIdx(p) === 1) pairs.push([p, m]);
  }
  const l3Months = SURVEY.filter((m) => SURVEY.includes(monthKey(monthIdx(m) - 3)));

  const out = {
    schema: 'audit-v36-p0-3-kr-discrepancy-fliprate/v1',
    deterministic: true,
    preregistration: 'docs/r36-p0-3-preregistration.md',
    grade_label: '[참고-개정치]',
    note: 'K-Rev(현행 ECOS 개정치) ↔ Partial Vintage(최초공표값). KR-B2 는 수준(천명) 비교 가능. KR-B1p·KR-B1b 는 기준연도가 달라(2010/2015=100 vs K-Rev 2020=100) 수준 차를 쓰지 않고 기준연도 불변 변화율(전월비 % · level3m)만 비교한다.',
    definitions: {
      momPct: '전월비(%) = (v_M / v_{M−1} − 1) × 100',
      level3m: '100 × ln(v_M / v_{M−3}) (step2-blocks level3m 과 같은 식, 부호=방향)',
      flip: 'sgn(PV 판정) ≠ sgn(K-Rev 판정), sgn ∈ {+,0,−}. 양쪽 다 0 이면 뒤집힘 아님.',
      F1: '전월 방향 뒤집힘 — 블록 내 인접월 18쌍(2017-04~2017-12 9쌍 + 2019-12~2020-08 9쌍)/시리즈',
      F2: '3개월 방향 뒤집힘(level3m) — M·M−3 모두 복원된 14개월(2017-06~2017-12 7 + 2020-02~2020-08 7)/시리즈',
      F3: 'KR-D1_raw = 0.40×level3m_B1p + 0.30×level3m_B1b + 0.30×level3m_B2 (Z 변환 없는 원 %p 가중합, 방향만) — 14개월',
      pooled: '세 시리즈 (시리즈, 달) 판정 합동 — 같은 달 공통 충격으로 독립 아님, 합동 CI 는 참고용',
      upperBoundSplit: 'Flip Rate "상한" 은 ① 관측치(k/n, %) ② Clopper-Pearson 단측 95% 통계적 상한(alpha=0.05) 을 다른 필드·다른 행으로 분리 표기한다 — 하나로 합치지 않는다.',
    },
    pairs: pairs.map(([p, m]) => `${p}->${m}`),
    level3mMonths: l3Months,
    series: {},
    pooled: {},
    krD1: {},
  };

  const pooledF1 = { list: [], n: 0, k: 0 };
  const pooledF2 = { list: [], n: 0, k: 0 };

  for (const sid of SERIES) {
    const pvS = pv[sid];
    const krS = kr[sid].values;
    const s = {
      series: sid, label: KR3_LABEL[sid], unitKRev: kr[sid].unit,
      kRevSourceFile: kr[sid].sourceFile, kRevSourceHash: kr[sid].sourceHash,
      baseYearNote: sid === 'KR-B2' ? '수준(천명) 직접 비교 가능' : `기준연도 상이: PV 2017=${baseYear[sid]['2017-03']}=100, PV 2019-11~2020-08=${baseYear[sid]['2019-11']}=100, K-Rev ${kr[sid].unit}`,
      discrepancy: {},
      flip: {},
    };

    /* 2-1. 수준 괴리 (KR-B2 만) */
    if (sid === 'KR-B2') {
      const rows = SURVEY.map((m) => {
        const a = pvS[m];
        const b = krS[m];
        const delta = a != null && b != null ? b - a : null;
        return {
          month: m, partialVintage: a, kRev: b, delta,
          absDelta: delta == null ? null : Math.abs(delta),
          absDeltaPctOfPv: a ? roundN((Math.abs(delta) / a) * 100, 4) : null,
        };
      });
      const absList = rows.map((r) => r.absDelta).filter((x) => x != null);
      const maxRow = rows.reduce((best, r) => (r.absDelta != null && (best == null || r.absDelta > best.absDelta) ? r : best), null);
      s.discrepancy.level = {
        unit: '천명',
        n: rows.length,
        meanDelta: roundN(mean(rows.map((r) => r.delta)), 2),
        meanAbsDelta: roundN(mean(absList), 2),
        medianAbsDelta: roundN(median(absList), 2),
        observedMaxAbsDelta: { value: maxRow?.absDelta ?? null, month: maxRow?.month ?? null, pctOfPv: maxRow?.absDeltaPctOfPv ?? null },
        signAgree: rows.filter((r) => signOf(r.delta) === 1).length,
        signDisagree: rows.filter((r) => signOf(r.delta) === -1).length,
        unchanged: rows.filter((r) => signOf(r.delta) === 0).length,
        rows,
      };
    } else {
      s.discrepancy.level = {
        status: 'NOT_COMPARABLE_BASE_YEAR',
        note: s.baseYearNote,
        grade_label: '[확인불가]',
      };
    }

    /* 2-2. F1 전월 방향 */
    const f1rows = pairs.map(([p, m]) => {
      const pvDelta = momPct(pvS[p], pvS[m]);
      const krDelta = momPct(krS[p], krS[m]);
      const pvSign = pvDelta == null ? null : signOf(pvDelta);
      const krSign = krDelta == null ? null : signOf(krDelta);
      const flip = pvSign != null && krSign != null && pvSign !== krSign;
      const deltaPp = pvDelta == null || krDelta == null ? null : krDelta - pvDelta;
      const row = {
        month: m, prevMonth: p,
        pvChangePct: roundN(pvDelta, 4), krChangePct: roundN(krDelta, 4),
        deltaPp: roundN(deltaPp, 4),
        pvSign, krSign, flip,
      };
      pooledF1.list.push({ series: sid, ...row });
      pooledF1.n += 1; if (flip) pooledF1.k += 1;
      return row;
    });
    const f1MaxRow = f1rows.reduce((best, r) => (r.deltaPp != null && (best == null || Math.abs(r.deltaPp) > Math.abs(best.deltaPp) ? r : best)), null);
    s.flip.F1 = {
      definition: '전월 방향 뒤집힘 (전월비 % 부호)',
      pairs: f1rows.length,
      ...cpBlock(f1rows.filter((r) => r.flip).length, f1rows.length),
      observedMaxAbsDelta: { valuePp: f1MaxRow ? roundN(Math.abs(f1MaxRow.deltaPp), 4) : null, month: f1MaxRow?.month ?? null, signed: f1MaxRow?.deltaPp ?? null },
      meanAbsDeltaPp: roundN(mean(f1rows.map((r) => (r.deltaPp == null ? null : Math.abs(r.deltaPp)))), 4),
      rows: f1rows,
    };

    /* 2-3. F2 level3m 방향 */
    const f2rows = l3Months.map((m) => {
      const p3 = monthKey(monthIdx(m) - 3);
      const pvL = level3m(pvS[p3], pvS[m]);
      const krL = level3m(krS[p3], krS[m]);
      const pvSign = pvL == null ? null : signOf(pvL);
      const krSign = krL == null ? null : signOf(krL);
      const flip = pvSign != null && krSign != null && pvSign !== krSign;
      const deltaPp = pvL == null || krL == null ? null : krL - pvL;
      const row = {
        month: m, refMonth: p3,
        pvLevel3m: roundN(pvL, 4), krLevel3m: roundN(krL, 4), deltaPp: roundN(deltaPp, 4),
        pvSign, krSign, flip,
      };
      pooledF2.list.push({ series: sid, ...row });
      pooledF2.n += 1; if (flip) pooledF2.k += 1;
      return row;
    });
    const f2MaxRow = f2rows.reduce((best, r) => (r.deltaPp != null && (best == null || Math.abs(r.deltaPp) > Math.abs(best.deltaPp) ? r : best)), null);
    s.flip.F2 = {
      definition: '3개월 방향 뒤집힘 (level3m 부호)',
      months: f2rows.length,
      ...cpBlock(f2rows.filter((r) => r.flip).length, f2rows.length),
      observedMaxAbsDelta: { valuePp: f2MaxRow ? roundN(Math.abs(f2MaxRow.deltaPp), 4) : null, month: f2MaxRow?.month ?? null, signed: f2MaxRow?.deltaPp ?? null },
      meanAbsDeltaPp: roundN(mean(f2rows.map((r) => (r.deltaPp == null ? null : Math.abs(r.deltaPp)))), 4),
      rows: f2rows,
    };

    out.series[sid] = s;
  }

  /* 2-4. F3 KR-D1 합성 방향 */
  const d1rows = l3Months.map((m) => {
    const p3 = monthKey(monthIdx(m) - 3);
    let pvD = 0; let krD = 0; let ok = true;
    for (const sid of SERIES) {
      const a = level3m(pv[sid][p3], pv[sid][m]);
      const b = level3m(kr[sid].values[p3], kr[sid].values[m]);
      if (a == null || b == null) { ok = false; break; }
      pvD += D1_WEIGHTS[sid] * a; krD += D1_WEIGHTS[sid] * b;
    }
    if (!ok) return null;
    const pvSign = signOf(pvD); const krSign = signOf(krD);
    return { month: m, refMonth: p3, pvD1Raw: roundN(pvD, 4), krD1Raw: roundN(krD, 4), deltaPp: roundN(krD - pvD, 4), pvSign, krSign, flip: pvSign !== krSign };
  }).filter(Boolean);
  const d1MaxRow = d1rows.reduce((best, r) => (best == null || Math.abs(r.deltaPp) > Math.abs(best.deltaPp) ? r : best), null);
  out.krD1 = {
    label: 'KR-D1 참고 합성 (광공업 0.40 + 소매 0.30 + 취업자 0.30, Z 변환 없는 원 %p 가중합)',
    weights: D1_WEIGHTS,
    grade_label: '[참고-개정치]',
    F3: {
      definition: 'KR-D1_raw 합성 방향 뒤집힘 (부호)',
      months: d1rows.length,
      ...cpBlock(d1rows.filter((r) => r.flip).length, d1rows.length),
      observedMaxAbsDelta: { valuePp: d1MaxRow ? roundN(Math.abs(d1MaxRow.deltaPp), 4) : null, month: d1MaxRow?.month ?? null, signed: d1MaxRow ? d1MaxRow.deltaPp : null },
      meanAbsDeltaPp: roundN(mean(d1rows.map((r) => Math.abs(r.deltaPp))), 4),
      rows: d1rows,
    },
  };

  /* 2-5. 합동 */
  out.pooled = {
    F1: {
      definition: '합동 F1 (세 시리즈 × 18쌍 = 54판정) — 같은 달 공통 충격으로 독립 아님(CI 참고용)',
      ...cpBlock(pooledF1.k, pooledF1.n),
      rows: pooledF1.list,
    },
    F2: {
      definition: '합동 F2 (세 시리즈 × 14개월 = 42판정) — 같은 달 공통 충격으로 독립 아님(CI 참고용)',
      ...cpBlock(pooledF2.k, pooledF2.n),
      rows: pooledF2.list,
    },
  };
  return out;
}

/* ------------------------------------------------------------------ *
 * 공통: 커밋 스냅숏·시리즈 로드 (오프라인)
 * ------------------------------------------------------------------ */

function parseEcosRows(ids, byId, loadText) {
  const out = new Map();
  for (const id of ids) {
    const j = JSON.parse(loadText(id));
    for (const r of j?.StatisticSearch?.row ?? []) {
      const t = String(r.TIME ?? '');
      if (!/^\d{6}$/.test(t)) continue;
      const v = Number(String(r.DATA_VALUE).replace(/,/g, ''));
      if (Number.isFinite(v)) out.set(`${t.slice(0, 4)}-${t.slice(4, 6)}`, v);
    }
  }
  return out;
}
function parseEcosRowsDict(ids, loadText) {
  const out = new Map();
  for (const id of ids) {
    const j = JSON.parse(loadText(id));
    const rows = j?.rows;
    if (rows && typeof rows === 'object' && !Array.isArray(rows)) {
      for (const [k, v] of Object.entries(rows)) {
        const n = Number(v);
        if (/^\d{4}-\d{2}$/.test(k) && Number.isFinite(n)) out.set(k, n);
      }
    }
  }
  return out;
}
function parseKosisRows(id, loadText) {
  const out = new Map();
  for (const r of kosisCoreRows(JSON.parse(loadText(id)))) {
    const t = String(r.PRD_DE ?? '');
    if (!/^\d{6}$/.test(t)) continue;
    const v = Number(r.DT);
    if (Number.isFinite(v)) out.set(`${t.slice(0, 4)}-${t.slice(4, 6)}`, v);
  }
  return out;
}
function parseFredRows(id, loadText) {
  const text = loadText(id);
  const out = new Map();
  for (const line of text.split(/\r?\n/).slice(1)) {
    const p = line.split(',');
    if (p.length < 2) continue;
    const d = p[0].trim();
    const v = Number(p[1]);
    if (!/^\d{4}-\d{2}/.test(d) || !Number.isFinite(v)) continue;
    out.set(d.slice(0, 7), v); // 일별 → 그 달 마지막 관측값
  }
  return out;
}

export function loadMacroSnapshot() {
  const manifest = readJson('data/macro-snapshots/2026-12.json');
  const byId = new Map((manifest.sources || []).map((s) => [s.id, s]));
  const cache = new Map();
  const loadText = (id) => {
    if (cache.has(id)) return cache.get(id);
    const s = byId.get(id);
    if (!s) throw new Error(`스냅숏 2026-12 에 원천이 없다: ${id}`);
    const bytes = zlib.gunzipSync(fs.readFileSync(path.join(ROOT, s.storedPath)));
    const sha = sha256Buf(bytes);
    if (s.sha256 && sha !== s.sha256) throw new Error(`스냅숏 해시 불일치: ${id}`);
    const text = bytes.toString('utf8');
    cache.set(id, text);
    return text;
  };
  return { manifest, byId, loadText };
}

export function loadAllSeries() {
  const snap = loadMacroSnapshot();
  const krRev = loadKrRevSeries();
  const coinc = readJson('data/r36-p0-3-kr-coincident-index.json');
  const toMap = (obj) => new Map(Object.entries(obj).map(([k, v]) => [k, Number(v)]));
  const corpIds = [...snap.byId.keys()].filter((id) => /^ecos:817Y002_010300000_monthly_\d{4}$/.test(id)).sort();
  const series = {
    'KR-B1p': { values: toMap(krRev['KR-B1p'].values), sourceFile: KR3_FILES['KR-B1p'], label: '광공업생산지수(계절조정)' },
    'KR-B1b': { values: toMap(krRev['KR-B1b'].values), sourceFile: KR3_FILES['KR-B1b'], label: '소매판매액지수(계절조정)' },
    'KR-B2': { values: toMap(krRev['KR-B2'].values), sourceFile: KR3_FILES['KR-B2'], label: '취업자 수(계절조정)' },
    I16E: { values: parseEcosRows(['ecos:901Y067_I16E_199001_202612'], snap.byId, snap.loadText), sourceFile: 'data/macro-snapshots/raw/2026-12/ecos_901Y067_I16E_199001_202612.gz', label: '선행지수순환변동치' },
    EXPORTS: { values: parseEcosRows(['ecos:901Y118_T002_199001_202612'], snap.byId, snap.loadText), sourceFile: 'data/macro-snapshots/raw/2026-12/ecos_901Y118_T002_199001_202612.gz', label: '수출금액(천불)' },
    CORE_CPI: { values: parseKosisRows('kosis:core_cpi_200501_202612', snap.loadText), sourceFile: 'data/macro-snapshots/raw/2026-12/kosis_core_cpi_200501_202612.gz', label: '농산물·석유류제외 CPI(근원)' },
    CPI: { values: parseEcosRows(['ecos:901Y009_0_199001_202612'], snap.byId, snap.loadText), sourceFile: 'data/macro-snapshots/raw/2026-12/ecos_901Y009_0_199001_202612.gz', label: '소비자물가지수 총지수' },
    BASE_RATE: { values: parseEcosRows(['ecos:722Y001_0101000_199001_202612'], snap.byId, snap.loadText), sourceFile: 'data/macro-snapshots/raw/2026-12/ecos_722Y001_0101000_199001_202612.gz', label: '한국은행 기준금리' },
    TREAS3Y: { values: parseEcosRowsDict(['ecos:817Y002_010200000_monthly_2006'], snap.loadText), sourceFile: 'data/macro-snapshots/raw/2026-12/ecos_817Y002_010200000_monthly_2006.gz', label: '국고채 3년(월말값)' },
    CORP3Y: { values: parseEcosRowsDict(corpIds, snap.loadText), sourceFile: 'data/macro-snapshots/raw/2026-12/ecos_817Y002_010300000_monthly_*.gz', label: '회사채 3년 AA-(월말값)' },
    LONG_RATE: { values: parseFredRows('fred:IRLTLT01KRM156N', snap.loadText), sourceFile: 'data/macro-snapshots/raw/2026-12/fred_IRLTLT01KRM156N.gz', label: '한국 장기금리(국고 10년, OECD)' },
    I16D: { values: toMap(coinc.values), sourceFile: 'data/r36-p0-3-kr-coincident-index.json', label: '동행지수순환변동치' },
  };
  return series;
}

function coverageInWindow(map) {
  const months = monthRange(WINDOW.start, WINDOW.end);
  const have = months.filter((m) => map.get(m) != null && Number.isFinite(map.get(m)));
  const missing = months.filter((m) => !have.includes(m));
  return { numerator: have.length, denominator: months.length, missing };
}

/* ------------------------------------------------------------------ *
 * 3. 한국 대표성 매트릭스
 * ------------------------------------------------------------------ */

export const MATRIX_COLUMNS = [
  'indicator_id', 'indicator_name', 'area', 'official_classification', 'project_use', 'source_table',
  'frequency', 'publication_lag', 'revision_vintage_availability',
  'window_start', 'window_end', 'coverage_numerator', 'coverage_denominator', 'coverage_pct',
  'ci95_method', 'ci95_low_pct', 'ci95_high_pct', 'missing_n',
  'first_print_restored_numerator', 'first_print_restored_denominator', 'grade_label', 'source_file', 'note',
];

const INDICATOR_META = [
  {
    id: 'KR-B1p', seriesKey: 'KR-B1p', name: '광공업생산지수(계절조정)', area: '생산',
    official: '동행 구성(Coincident: Index of industrial production)',
    use: 'KR-D1 참고 합성 0.40 (3단계 미실행) · KR-C2 명세(미실행)', sourceTable: 'ECOS 901Y033/AB00/2',
    freq: '월', lag: '익월 말일경(산업활동동향) — 공식 일정 원천 확인불가',
    revision: 'ECOS 빈티지 API 없음 · 최초공표값 20개월 P0-3 복원(2017=2010=100, 2019-11~=2015=100) · K-Rev=2020=100',
    printRestored: [20, 20], grade: '[참고-개정치]',
    note: 'P0-3 괴리·Flip Rate(§3)는 기준연도 불변 변화율로 산출. 수준(지수)은 기준연도가 달라 K-Rev 와 비교하지 않음.',
  },
  {
    id: 'KR-B1b', seriesKey: 'KR-B1b', name: '소매판매액지수(계절조정)', area: '내수',
    official: '동행 구성(Coincident: Index of retail sales)',
    use: 'KR-D1 참고 합성 0.30 (3단계 미실행)', sourceTable: 'ECOS 901Y100/G0/T3',
    freq: '월', lag: '익월 말일경(산업활동동향) — 공식 일정 원천 확인불가',
    revision: 'ECOS 빈티지 API 없음 · 최초공표값 20개월 P0-3 복원(2017=2010=100, 2019-11~=2015=100) · K-Rev=2020=100',
    printRestored: [20, 20], grade: '[참고-개정치]',
    note: 'P0-3 괴리·Flip Rate(§3)는 기준연도 불변 변화율로 산출. 수준(지수)은 기준연도가 달라 K-Rev 와 비교하지 않음.',
  },
  {
    id: 'KR-B2', seriesKey: 'KR-B2', name: '취업자 수(계절조정)', area: '고용',
    official: '후행 구성(Lagging: Number of employed persons) — 동행은 비농림어업취업자수(별 항목)',
    use: 'KR-D1 참고 합성 0.30 (3단계 미실행) · KR-C2 명세(미실행)', sourceTable: 'ECOS 901Y027/I61BA/I28B (원자료: 고용동향)',
    freq: '월', lag: '익월 중순(고용동향, 보도일 08:00) — 공식 일정 원천 확인불가',
    revision: 'ECOS 빈티지 API 없음 · P0-3 에서 고용동향 보도자료로 최초공표값 15개월 신규 복원 → 20/20',
    printRestored: [20, 20], grade: '[실측-당시값]',
    note: '20개월 최초공표값 복원(15 신규 + v35 5) · 이중 전사 20/20 일치 · 다음 달 판 18/20 유지, 2/20 변경(2017-12 +138천명, 2019-12 +14천명).',
  },
  {
    id: 'KR-LEAD', seriesKey: 'I16E', name: '선행지수 순환변동치', area: '경기(선행)',
    official: '선행종합지수 순환변동치(공식 선행 7개 구성의 합성)',
    use: '한국 G 0.60 (KR-BASE·KR-C1)', sourceTable: 'ECOS 901Y067/I16E',
    freq: '월', lag: '익월 말일경(경기종합지수) — 공식 일정 원천 확인불가',
    revision: 'ECOS 빈티지 API 없음 → 최초공표값 재생 불가 · 최신 개정 스냅숏만',
    printRestored: null, grade: '[참고-개정치]',
    note: '교차표 기준축(동행지수)과 비교 대상. KR-BASE·KR-C1 단독 경기축.',
  },
  {
    id: 'KR-EXPORTS', seriesKey: 'EXPORTS', name: '수출금액(천불)', area: '수출',
    official: '비구성(공식 경기종합지수 구성에 없음)',
    use: '한국 G 0.40 (KR-C1, exports3m 변환)', sourceTable: 'ECOS 901Y118/T002',
    freq: '월', lag: '익월 중순경(통관 확정) — ECOS 는 관세청 확정치 · 공식 일정 원천 확인불가',
    revision: 'ECOS 빈티지 API 없음 · 개정·이상치(2026년 전년비 급등 구간) 있음 — 최신 스냅숏만',
    printRestored: null, grade: '[참고-개정치]',
    note: '1A·한국 10지표 대조에서 ECOS 가 한 달 늦고 개정치로 과거 값이 바뀜을 확인(수동 유지 사유).',
  },
  {
    id: 'KR-CORE-CPI', seriesKey: 'CORE_CPI', name: '농산물·석유류제외 CPI(근원)', area: '물가',
    official: '비구성(구성은 CPI 상승률=후행)',
    use: '한국 I (KR-BASE·KR-C1·KR-C2·KR-D1 공통 물가축)', sourceTable: 'KOSIS DT_1J22007/QA',
    freq: '월', lag: '익월 초(소비자물가) — 공식 일정 원천 확인불가',
    revision: 'KOSIS 공개 API 에 발표일·구값 없음 → 빈티지 미검증',
    printRestored: null, grade: '[참고-개정치]',
    note: '물가 방향 공식 전환점 라벨 원천 없음 → 방향 정확도는 미검증(P0-2 유지).',
  },
  {
    id: 'KR-CPI', seriesKey: 'CPI', name: '소비자물가지수 총지수', area: '물가',
    official: '후행 구성(Change rate of the consumer price index)',
    use: '참고 표시 전용(근원 대체 금지)', sourceTable: 'ECOS 901Y009/0',
    freq: '월', lag: '익월 초(소비자물가) — 공식 일정 원천 확인불가',
    revision: 'ECOS 빈티지 API 없음 → 빈티지 미검증',
    printRestored: null, grade: '[참고-개정치]',
    note: '물가축 입력은 근원 CPI 만(헤드라인 대체 금지 — 0단계 P0 규칙).',
  },
  {
    id: 'KR-BASE-RATE', seriesKey: 'BASE_RATE', name: '한국은행 기준금리', area: '금리',
    official: '비구성(금리 지표는 경기종합지수 구성이 아님)',
    use: '한국 금리', sourceTable: 'ECOS 722Y001/0101000',
    freq: '월(월말값)', lag: '금통위 결정 즉시(연 8회)',
    revision: 'ECOS 빈티지 API 없음 · 정책금리는 결정일 이후 통상 불변',
    printRestored: null, grade: '[참고-개정치]',
    note: '부호·0을 지나는 금리 → 교차표 변환은 12개월 차분(%p).',
  },
  {
    id: 'KR-TREAS3Y', seriesKey: 'TREAS3Y', name: '국고채 3년(일별→월별)', area: '금리',
    official: '비구성(장단기금리차의 구성 요소)',
    use: 'v26 신용 스프레드·참고', sourceTable: 'ECOS 817Y002/010200000',
    freq: '월(스냅숏은 월말값)', lag: '즉시(일별 시장금리)',
    revision: 'ECOS 빈티지 API 없음 · 스냅숏은 월말값(일평균 아님)',
    printRestored: null, grade: '[참고-개정치]',
    note: '교차표 변환은 12개월 차분(%p).',
  },
  {
    id: 'KR-CORP3Y', seriesKey: 'CORP3Y', name: '회사채 3년 AA-(일별→월별)', area: '금리',
    official: '비구성(후행 구성에 회사채 유통수익률이 별도로 있음)',
    use: 'v26 krCreditSpread', sourceTable: 'ECOS 817Y002/010300000',
    freq: '월(스냅숏은 월말값)', lag: '즉시(일별 시장금리)',
    revision: 'ECOS 빈티지 API 없음 · 스냅숏은 월말값(일평균 아님)',
    printRestored: null, grade: '[참고-개정치]',
    note: '교차표 변환은 12개월 차분(%p).',
  },
  {
    id: 'KR-LONG-RATE', seriesKey: 'LONG_RATE', name: '한국 장기금리(국고 10년, OECD)', area: '금리',
    official: '비구성',
    use: '한국 G 장기금리', sourceTable: 'FRED IRLTLT01KRM156N',
    freq: '월', lag: '약 1~2개월(스냅숏 마지막 2026-10)',
    revision: 'FRED 빈티지 미사용(최신 스냅숏만) · OECD 월별 개정 가능',
    printRestored: null, grade: '[참고-개정치]',
    note: '교차표 변환은 12개월 차분(%p).',
  },
  {
    id: 'KR-COINCIDENT', seriesKey: 'I16D', name: '동행지수 순환변동치', area: '동행기준',
    official: '동행종합지수 순환변동치(공식 동행 7개 구성의 합성) — 교차표 기준축',
    use: '대표성 교차표 기준축(판정 입력 아님)', sourceTable: 'ECOS 901Y067/I16D',
    freq: '월', lag: '익월 말일경(경기종합지수) — 공식 일정 원천 확인불가',
    revision: '최신 개정 스냅숏([참고-개정치]) · P0-3 에서 ECOS 표본키로 442개월 수령·저장',
    printRestored: null, grade: '[참고-개정치]',
    note: '공식 전환점(2017-09 정점·2020-05 저점, [잠정치])과의 교차는 p0-3-kr-coincident-crosswalk.json 참조.',
  },
  {
    id: 'KR-CBSI', seriesKey: null, name: '제조업 기업심리지수(CBSI)', area: '심리',
    official: '비구성(선행 구성의 경제심리지수와 별개)',
    use: '1번 탭 수동 10지표 kr-3 (fixtures/macro-kr.json)', sourceTable: 'ECOS 512Y013/C0000/AX (한국 10지표 대조 보고)',
    freq: '월', lag: '익월 20일대 후반(기업경기조사) — 공식 일정 원천 확인불가',
    revision: '커밋 스냅숏 아님(1번 탭 수동 픽스처 단일 스냅숏 2026-11) → 시계열 커버리지·개정 미검증',
    printRestored: null, grade: '[확인불가]',
    note: 'fixtures/macro-kr.json 단일 스냅숏만 존재 — 120개월 커버리지 없음.',
  },
  {
    id: 'KR-GDP', seriesKey: null, name: '실질 GDP QoQ', area: '생산·내수(총량)',
    official: '비구성',
    use: '1번 탭 수동 10지표 kr-5 (fixtures/macro-kr.json)', sourceTable: 'ECOS 200Y102/10111 (한국 10지표 대조 보고)',
    freq: '분기(Q)', lag: '분기 속보 약 4주·잠정 약 2개월',
    revision: '커밋 스냅숏 아님(1번 탭 수동 픽스처 단일 스냅숏 2026Q3) → 시계열 커버리지·개정 미검증',
    printRestored: null, grade: '[확인불가]',
    note: '분기 주기 · 월별 정렬 없이 커버리지 산출 불가([확인불가]).',
  },
];

export function buildRepresentativeness() {
  const series = loadAllSeries();
  const rows = [];
  for (const meta of INDICATOR_META) {
    const base = {
      indicator_id: meta.id, indicator_name: meta.name, area: meta.area,
      official_classification: meta.official, project_use: meta.use, source_table: meta.sourceTable,
      frequency: meta.freq, publication_lag: meta.lag, revision_vintage_availability: meta.revision,
      window_start: WINDOW.start, window_end: WINDOW.end,
      coverage_numerator: '', coverage_denominator: WINDOW.months, coverage_pct: '',
      ci95_method: '', ci95_low_pct: '', ci95_high_pct: '', missing_n: '',
      first_print_restored_numerator: '', first_print_restored_denominator: '',
      grade_label: meta.grade, source_file: '', note: meta.note,
    };
    if (meta.seriesKey) {
      const s = series[meta.seriesKey];
      const cov = coverageInWindow(s.values);
      const cp = cpBlock(cov.numerator, cov.denominator);
      base.coverage_numerator = cov.numerator;
      base.coverage_denominator = cov.denominator;
      base.coverage_pct = cp.observedPct;
      base.ci95_method = cp.ci95.method;
      base.ci95_low_pct = cp.ci95.lowPct;
      base.ci95_high_pct = cp.ci95.highPct;
      base.missing_n = cov.missing.length;
      base.source_file = s.sourceFile;
      if (meta.printRestored) {
        base.first_print_restored_numerator = meta.printRestored[0];
        base.first_print_restored_denominator = meta.printRestored[1];
      }
      if (cov.missing.length) {
        base.note = `${meta.note} 결손 월: ${cov.missing.slice(0, 8).join(', ')}${cov.missing.length > 8 ? ` 외 ${cov.missing.length - 8}` : ''}.`;
      }
    } else {
      base.coverage_numerator = '';
      base.coverage_denominator = WINDOW.months;
      base.missing_n = WINDOW.months;
      base.source_file = 'fixtures/macro-kr.json';
      base.note = `${meta.note} 평가 창 커버리지 120개월 원천 없음 → [확인불가].`;
    }
    rows.push(base);
  }
  return rows;
}

export function writeRepresentativenessCsv(rows) {
  const lines = [MATRIX_COLUMNS.join(',')];
  for (const r of rows) lines.push(csvLine(MATRIX_COLUMNS.map((c) => r[c])));
  fs.writeFileSync(path.join(AUDIT, 'p0-3-kr-representativeness-matrix.csv'), `${lines.join('\n')}\n`);
  return rows.length;
}

/* ------------------------------------------------------------------ *
 * 4. 경기동행지수(순환변동치) 교차표
 * ------------------------------------------------------------------ */

export const CROSSWALK_COLUMNS = [
  'indicator_id', 'indicator_name', 'transform', 'window_start', 'window_end',
  'n_months', 'missing_n', 'direction_agree_numerator', 'direction_agree_denominator', 'direction_agree_pct',
  'ci95_method', 'ci95_low_pct', 'ci95_high_pct',
  'pearson_r', 'lead_lag_best_k_months', 'lead_lag_r_at_best',
  'grade_label', 'source_file', 'note',
];

const CROSSWALK_META = [
  { id: 'KR-B1p', key: 'KR-B1p', name: '광공업생산지수(계절조정)', transform: 'level3m', grade: '[참고-개정치]', note: 'K-Rev 120개월 창(최신 개정치).' },
  { id: 'KR-B1b', key: 'KR-B1b', name: '소매판매액지수(계절조정)', transform: 'level3m', grade: '[참고-개정치]', note: 'K-Rev 120개월 창(최신 개정치).' },
  { id: 'KR-B2', key: 'KR-B2', name: '취업자 수(계절조정)', transform: 'level3m', grade: '[참고-개정치]', note: 'K-Rev 120개월 창(최신 개정치).' },
  { id: 'KR-D1', key: null, name: 'KR-D1 참고 합성 (B1p 0.40 + B1b 0.30 + B2 0.30 level3m 가중합)', transform: 'level3m_weighted_sum', grade: '[참고-개정치]', note: 'Z 변환 없는 원 %p 가중합 방향 — KR-D1 정의(roadmap90_kr3.mjs)의 방향 참고.' },
  { id: 'KR-LEAD', key: 'I16E', name: '선행지수 순환변동치', transform: 'level3m', grade: '[참고-개정치]', note: '한국 G 0.60 입력.' },
  { id: 'KR-EXPORTS', key: 'EXPORTS', name: '수출금액(천불)', transform: 'level3m', grade: '[참고-개정치]', note: '한국 G 0.40(KR-C1) 입력.' },
  { id: 'KR-CORE-CPI', key: 'CORE_CPI', name: '농산물·석유류제외 CPI(근원)', transform: 'level3m', grade: '[참고-개정치]', note: '한국 I 입력. 물가지수 수준 자체의 상승 → 동행지수와 기계적 동행이 아님.' },
  { id: 'KR-CPI', key: 'CPI', name: '소비자물가지수 총지수', transform: 'level3m', grade: '[참고-개정치]', note: '참고 표시 전용.' },
  { id: 'KR-BASE-RATE', key: 'BASE_RATE', name: '한국은행 기준금리', transform: 'diff12', grade: '[참고-개정치]', note: '금리 → 12개월 차분(%p).' },
  { id: 'KR-TREAS3Y', key: 'TREAS3Y', name: '국고채 3년(월말값)', transform: 'diff12', grade: '[참고-개정치]', note: '금리 → 12개월 차분(%p). 스냅숏은 월말값.' },
  { id: 'KR-CORP3Y', key: 'CORP3Y', name: '회사채 3년 AA-(월말값)', transform: 'diff12', grade: '[참고-개정치]', note: '금리 → 12개월 차분(%p). 스냅숏은 월말값.' },
  { id: 'KR-LONG-RATE', key: 'LONG_RATE', name: '한국 장기금리(국고 10년, OECD)', transform: 'diff12', grade: '[참고-개정치]', note: '금리 → 12개월 차분(%p).' },
  { id: 'KR-COINCIDENT', key: 'I16D', name: '동행지수 순환변동치 (기준축)', transform: 'level3m', grade: '[참고-개정치]', note: '기준축(자기 자신) — r=1, 일치율 100%.' },
];

function transformValue(transform, map, mk) {
  const b = map.get(mk);
  if (b == null || !Number.isFinite(b)) return null;
  if (transform === 'level3m') {
    const a = map.get(monthKey(monthIdx(mk) - 3));
    if (a == null || !Number.isFinite(a) || a <= 0 || b <= 0) return null;
    return 100 * Math.log(b / a);
  }
  if (transform === 'diff12') {
    const a = map.get(monthKey(monthIdx(mk) - 12));
    if (a == null || !Number.isFinite(a)) return null;
    return b - a;
  }
  return null;
}

function pearson(xs, ys) {
  const pts = [];
  for (let i = 0; i < xs.length; i += 1) if (xs[i] != null && ys[i] != null) pts.push([xs[i], ys[i]]);
  const n = pts.length;
  if (n < 3) return { r: null, n };
  const mx = pts.reduce((s, p) => s + p[0], 0) / n;
  const my = pts.reduce((s, p) => s + p[1], 0) / n;
  let num = 0; let dx = 0; let dy = 0;
  for (const [a, b] of pts) { num += (a - mx) * (b - my); dx += (a - mx) ** 2; dy += (b - my) ** 2; }
  if (dx <= 0 || dy <= 0) return { r: null, n };
  return { r: num / Math.sqrt(dx * dy), n };
}

export function computeCoincidentCrosswalk() {
  const series = loadAllSeries();
  const months = monthRange(WINDOW.start, WINDOW.end);
  const coincMap = series.I16D.values;
  const coincVals = months.map((m) => transformValue('level3m', coincMap, m));

  /* KR-D1 합성 (K-Rev 120개월, 원 %p 가중합) */
  const d1Vals = months.map((m) => {
    let sum = 0;
    for (const sid of SERIES) {
      const v = transformValue('level3m', series[sid].values, m);
      if (v == null) return null;
      sum += D1_WEIGHTS[sid] * v;
    }
    return sum;
  });

  const rows = [];
  const details = [];
  for (const meta of CROSSWALK_META) {
    let ind;
    let sourceFile;
    if (meta.id === 'KR-D1') { ind = d1Vals; sourceFile = 'data/macro-kr3-series/*.json'; }
    else {
      ind = months.map((m) => transformValue(meta.transform, series[meta.key].values, m));
      sourceFile = series[meta.key].sourceFile;
    }
    const nPts = ind.filter((v, i) => v != null && coincVals[i] != null).length;
    let agree = 0;
    for (let i = 0; i < months.length; i += 1) {
      if (ind[i] == null || coincVals[i] == null) continue;
      if (signOf(ind[i]) === signOf(coincVals[i])) agree += 1;
    }
    const cp = cpBlock(agree, nPts);
    const { r } = pearson(ind, coincVals);
    /* 교차상관 r(k) = corr(ind_t, coinc_{t+k}), k=-6..+6. 동률: |k| 작은 쪽, 같으면 음수(후행) 우선. */
    const lagCurve = [];
    let best = null;
    for (let k = -6; k <= 6; k += 1) {
      const xs = []; const ys = [];
      for (let i = 0; i < months.length; i += 1) {
        const j = i + k;
        if (j < 0 || j >= months.length) continue;
        xs.push(ind[i]); ys.push(coincVals[j]);
      }
      const pr = pearson(xs, ys);
      lagCurve.push({ k, r: roundN(pr.r, 4), n: pr.n });
      if (pr.r == null) continue;
      if (best == null || Math.abs(pr.r) > Math.abs(best.r) + 1e-12
        || (Math.abs(Math.abs(pr.r) - Math.abs(best.r)) <= 1e-12 && (Math.abs(k) < Math.abs(best.k) || (Math.abs(k) === Math.abs(best.k) && k < best.k)))) {
        best = { k, r: pr.r, n: pr.n };
      }
    }
    const missing = months.filter((m, i) => !(ind[i] != null && coincVals[i] != null));
    rows.push({
      indicator_id: meta.id, indicator_name: meta.name, transform: meta.transform,
      window_start: WINDOW.start, window_end: WINDOW.end,
      n_months: nPts, missing_n: months.length - nPts,
      direction_agree_numerator: agree, direction_agree_denominator: nPts, direction_agree_pct: cp.observedPct,
      ci95_method: cp.ci95.method, ci95_low_pct: cp.ci95.lowPct, ci95_high_pct: cp.ci95.highPct,
      pearson_r: roundN(r, 4),
      lead_lag_best_k_months: best?.k ?? null, lead_lag_r_at_best: best ? roundN(best.r, 4) : null,
      grade_label: meta.grade, source_file: sourceFile,
      note: `${meta.note} 부호 0 은 불일치로 셈. k>0 이면 지표가 동행보다 k개월 선행(corr(ind_t, coinc_{t+k})). N 부족 월: ${missing.length ? missing.slice(0, 4).join(', ') : '없음'}.`,
    });
    details.push({
      indicator_id: meta.id, indicator_name: meta.name, transform: meta.transform,
      lagCurve, n_months: nPts, agree, pearson_r: roundN(r, 4),
    });
  }

  /* 공식 전환점 vs 동행지수 순환변동치 국소 정점·저점 (±3개월 창, 연속 동일값은 뒤쪽 달) */
  const kv = [...coincMap.keys()].filter((k) => /^\d{4}-\d{2}$/.test(k)).sort();
  const extrema = [];
  for (let i = 3; i < kv.length - 3; i += 1) {
    const w = kv.slice(i - 3, i + 4).map((k) => coincMap.get(k));
    const cur = coincMap.get(kv[i]);
    const isPeak = cur === Math.max(...w) && cur > Math.min(...w);
    const isTrough = cur === Math.min(...w) && cur < Math.max(...w);
    if (isPeak) {
      const w2 = kv.slice(i - 2, i + 5).map((k) => coincMap.get(k));
      if (kv[i + 1] && coincMap.get(kv[i + 1]) === cur && Math.max(...w2) === cur) continue; // 뒤쪽 달 우선
      extrema.push({ month: kv[i], type: 'peak', value: cur });
    }
    if (isTrough) {
      const w2 = kv.slice(i - 2, i + 5).map((k) => coincMap.get(k));
      if (kv[i + 1] && coincMap.get(kv[i + 1]) === cur && Math.min(...w2) === cur) continue;
      extrema.push({ month: kv[i], type: 'trough', value: cur });
    }
  }
  const official = [
    { month: '2017-09', type: 'peak', grade_label: '[잠정치]' },
    { month: '2020-05', type: 'trough', grade_label: '[잠정치]' },
  ];
  const tpCompare = official.map((o) => {
    const sameType = extrema.filter((e) => e.type === o.type);
    let nearest = null;
    for (const e of sameType) {
      const d = monthIdx(e.month) - monthIdx(o.month);
      if (nearest == null || Math.abs(d) < Math.abs(nearest.diffMonths)) nearest = { month: e.month, value: e.value, diffMonths: d };
    }
    return { officialMonth: o.month, officialType: o.type, officialGrade: o.grade_label, coincidentNearest: nearest };
  });

  return {
    schema: 'audit-v36-p0-3-kr-coincident-crosswalk/v1',
    deterministic: true,
    preregistration: 'docs/r36-p0-3-preregistration.md',
    window: WINDOW,
    referenceAxis: {
      seriesId: 'ECOS 901Y067/I16D', name: '동행지수순환변동치', unit: '2020=100',
      sourceFile: 'data/r36-p0-3-kr-coincident-index.json', sourceFileSha256: sha256File('data/r36-p0-3-kr-coincident-index.json'),
      first: '1990-01', last: '2026-10', grade_label: '[참고-개정치]',
      note: 'ECOS 공개 표본키로 수령한 최신 개정 스냅숏(442개월) — 발표 시점 값(빈티지)이 아니다.',
    },
    transformRules: {
      level3m: '100 × ln(v_t / v_{t−3}) — 양수 지수·수량',
      diff12: 'v_t − v_{t−12} (%p) — 금리류(부호·0을 지남)',
      agreementSign: '두 변환값의 부호가 같으면 일치. 부호 0 인 달은 불일치로 센다.',
      leadLag: 'r(k)=corr(ind_t, coinc_{t+k}), k=−6..+6. 최대 |r| 의 k* (k*>0 이면 지표가 k*개월 선행). 동률이면 |k| 작은 쪽, 같으면 음수(후행) 우선.',
      turningPoint: '동행지수 순환변동치 국소 정점·저점: ±3개월 창의 최대/최소, 연속 동일값은 뒤쪽 달. 공식 라벨 2017-09 정점·2020-05 저점은 [잠정치].',
    },
    rows,
    details,
    turningPointCompare: {
      coincidentExtremaInWindow: extrema.filter((e) => e.month >= '2015-01' && e.month <= '2026-10'),
      officialVsNearest: tpCompare,
    },
    disclaimer: '상관·일치율·시차는 대표성의 참고 사실일 뿐 인과·선행성·채점표 점수 근거가 아니다. 90점·점수 환산 없음.',
  };
}

export function writeCrosswalkOutputs(cw) {
  const lines = [CROSSWALK_COLUMNS.join(',')];
  for (const r of cw.rows) lines.push(csvLine(CROSSWALK_COLUMNS.map((c) => r[c])));
  fs.writeFileSync(path.join(AUDIT, 'p0-3-kr-coincident-crosswalk.csv'), `${lines.join('\n')}\n`);
  fs.writeFileSync(path.join(AUDIT, 'p0-3-kr-coincident-crosswalk.json'), `${JSON.stringify(cw, null, 1)}\n`);
  return cw.rows.length;
}

/* ------------------------------------------------------------------ *
 * 5. 리포트
 * ------------------------------------------------------------------ */

function fmtPctBlock(b) {
  if (!b) return '—';
  return `${b.numerator}/${b.denominator} (${b.observedPct}%, CI 95% ${b.ci95.lowPct}~${b.ci95.highPct})`;
}

export function buildReportMarkdown({ rest, flip, matrix, cw }) {
  const L = [];
  L.push('# audit/v36 — 42R P0-3 리포트: 한국 고용 15개월 최초공표값 복원 · K-Rev 괴리/Flip Rate · 대표성 매트릭스 · 동행지수 교차표');
  L.push('');
  L.push('- 사전 등록: `docs/r36-p0-3-preregistration.md` (실측 전 커밋 `63c7305`). 규칙·기간·정의·판정 기준을 결과 후 바꾸지 않았다.');
  L.push('- 창: `2016-12~2026-11` (120개월) · 조사월 20개(`2017-03~2017-12`, `2019-11~2020-08`). 라벨 5단계 사용 · 모든 비율은 분자/분모·Clopper-Pearson 95% CI 동반(퍼센트 단독 표기 없음).');
  L.push('- 이 리포트는 결정적으로 재생성된다(`node tools/v36_p0_3.mjs`). 네트워크·시각·난수 없음.');
  L.push('');
  L.push('## 0. 요약');
  L.push('');
  L.push(`- **고용동향 최초공표값 복원(B-3′): 신규 대상 15개월 중 ${rest.coverage.p03NewTargets.numerator}/${rest.coverage.p03NewTargets.denominator} 확보 → 조사월 20개 합계 ${rest.coverage.allSurveyMonths.numerator}/${rest.coverage.allSurveyMonths.denominator}.** 모든 달에서 두 PDF 엔진(PyMuPDF·pypdf) 값 일치(${rest.dualTranscription.agreement.numerator}/${rest.dualTranscription.agreement.denominator}). 원문 URL·공표일·파일 SHA-256·추출 쪽 기록. K-Rev 로 채운 달 0.`);
  L.push(`- **K-Rev ↔ 당시값 괴리(참고 등급):** KR-B2 수준 최대 |Δ| = ${flip.series['KR-B2'].discrepancy.level.observedMaxAbsDelta.value}천명(${flip.series['KR-B2'].discrepancy.level.observedMaxAbsDelta.month}). KR-B1p·KR-B1b 는 기준연도가 달라 수준 비교 불가(변화율로만 비교).`);
  L.push(`- **Flip Rate(관측치, 참고 등급) — ① 관측치와 ② CP 95% 상한을 분리 표기:**`);
  L.push(`  - F1 전월 방향: KR-B2 ${fmtPctBlock(flip.series['KR-B2'].flip.F1)} · KR-B1p ${fmtPctBlock(flip.series['KR-B1p'].flip.F1)} · KR-B1b ${fmtPctBlock(flip.series['KR-B1b'].flip.F1)} · 합동 ${fmtPctBlock(flip.pooled.F1)}`);
  L.push(`  - F2 level3m 방향: KR-B2 ${fmtPctBlock(flip.series['KR-B2'].flip.F2)} · KR-B1p ${fmtPctBlock(flip.series['KR-B1p'].flip.F2)} · KR-B1b ${fmtPctBlock(flip.series['KR-B1b'].flip.F2)} · 합동 ${fmtPctBlock(flip.pooled.F2)}`);
  L.push(`  - F3 KR-D1_raw 합성 방향: ${fmtPctBlock(flip.krD1.F3)}`);
  L.push(`  - 관측 Flip Rate 와 별도로 각 판정의 **Clopper-Pearson 단측 95% 통계적 상한**은 §2 표 우측 열에 따로 적는다(하나의 숫자로 합치지 않는다).`);
  L.push(`- **대표성 매트릭스:** 한국 지표 ${matrix.length}행(생산·내수·고용·수출·물가·금리·심리·동행기준) — 커버리지 N/120 + CP 95% CI·결손 N·개정/빈티지 가용성·공식 경기종합지수 구성 분류를 사실 열로만 적었다(\`p0-3-kr-representativeness-matrix.csv\`).`);
  L.push(`- **동행지수(순환변동치) 교차표:** 기준축 ECOS 901Y067/I16D(442개월, [참고-개정치]) 대비 지표 ${cw.rows.length}행 — 동방향 일치율(k/n, CP 95% CI)·피어슨 r·교차상관 선·후행 시차(k*). 공식 전환점 2017-09 정점은 동행 순환변동치 국소 정점 ${cw.turningPointCompare.officialVsNearest[0].coincidentNearest?.month}(${cw.turningPointCompare.officialVsNearest[0].coincidentNearest?.diffMonths >= 0 ? '+' : ''}${cw.turningPointCompare.officialVsNearest[0].coincidentNearest?.diffMonths}개월), 2020-05 저점은 ${cw.turningPointCompare.officialVsNearest[1].coincidentNearest?.month}(${cw.turningPointCompare.officialVsNearest[1].coincidentNearest?.diffMonths >= 0 ? '+' : ''}${cw.turningPointCompare.officialVsNearest[1].coincidentNearest?.diffMonths}개월).`);
  L.push('');
  L.push('## 1. 고용동향 15개월 최초공표값 복원 (`p0-3-kr-employment-restoration.json`)');
  L.push('');
  L.push('- 원천: 국가데이터처(통계청) 보도자료 게시판(bid=210) 고용동향 PDF. 최초공표값 = 그 조사월을 다룬 첫 보도자료의 통계표 「11. 전체 경제활동인구(계절조정) 총괄」 월별 행의 계절조정 취업자(천명).');
  L.push('- 이중 전사: PyMuPDF `get_text` 와 pypdf `extract_text` 두 엔진이 같은 값(계절조정·원계열)을 내야 복원 인정.');
  L.push('');
  L.push('| 조사월 | 출처 | 공표일 | 계절조정 취업자(천명) | 원계열(천명) | 이중 전사 | 요약 p.11 | 다음 달 판 | SHA-256(앞 16) |');
  L.push('|---|---|---|---:|---:|---|---|---|---|');
  for (const m of rest.months) {
    const sumTxt = m.summaryCrossCheck?.readable ? (m.summaryCrossCheck.agree ? '일치' : '불일치!') : '그림 도표';
    const nextTxt = m.nextReleaseCheck?.available ? (m.nextReleaseCheck.status === 'NO_CHANGE' ? '유지' : `변경 ${m.nextReleaseCheck.delta >= 0 ? '+' : ''}${m.nextReleaseCheck.delta}`) : '—';
    L.push(`| ${m.observationMonth} | ${m.provenance === 'v35' ? 'v35 인용' : 'P0-3 신규'} (${m.sourceId}) | ${m.published} | ${m.saThousand?.toLocaleString?.('en-US') ?? m.saThousand} | ${m.rawThousand?.toLocaleString?.('en-US') ?? m.rawThousand} | ${m.doubleTranscription.agree ? '일치' : '불일치'} | ${sumTxt} | ${nextTxt} | ${m.sha256.slice(0, 16)} |`);
  }
  L.push('');
  L.push(`- 복원 커버리지: 신규 ${fmtPctBlock(rest.coverage.p03NewTargets)} · 합계 ${fmtPctBlock(rest.coverage.allSurveyMonths)} · 미복원 대상 ${rest.coverage.unverifiedNew.numerator}/${rest.coverage.unverifiedNew.denominator}([확인불가]).`);
  L.push(`- 이중 전사 일치: ${fmtPctBlock(rest.dualTranscription.agreement)} · 요약 p.11 대조: 읽히는 ${rest.summaryCrossCheck.readable}개 판 중 일치 ${rest.summaryCrossCheck.agree}개 · 그림 도표 ${rest.summaryCrossCheck.imageOnly}개 판은 도표의 원계열 취업자를 직접 읽어 대조 ${rest.summaryCrossCheck.visualRawAgree}/${rest.summaryCrossCheck.visualRawChecked} 일치.`);
  L.push(`- 표지 보도일시 텍스트 확인: ${rest.pressTimeCoverCheck.confirmed}/20 판(게시판 게시일과 일치 ${rest.pressTimeCoverCheck.matchedPublishedDate}/${rest.pressTimeCoverCheck.confirmed}) — 나머지는 게시판 게시일 기준.`);
  L.push(`- 다음 달 판 유지 확인: 가능 ${rest.nextReleaseCheck.available}/${SURVEY.length} · 유지 ${rest.nextReleaseCheck.noChange} · 변경 ${rest.nextReleaseCheck.changed}${rest.nextReleaseCheck.changed ? ` (${rest.nextReleaseCheck.changes.map((c) => `${c.observationMonth} ${c.firstRelease}→${c.nextReleaseValue}(${c.delta >= 0 ? '+' : ''}${c.delta})`).join(', ')})` : ''}.`);
  L.push('- v35 5개월분은 값·해시 일치 확인 후 그대로 인용(v35 원천 파일 수정 없음).');
  L.push('');
  L.push('## 2. K-Rev ↔ 당시값 괴리 및 Flip Rate (`p0-3-kr-discrepancy-fliprate.json`)');
  L.push('');
  L.push('- 라벨 `[참고-개정치]` — K-Rev(현행 ECOS 개정치)와 Partial Vintage(최초공표값) 비교. KR-B1p·KR-B1b 는 기준연도가 달라(2010/2015=100 vs K-Rev 2020=100) 수준 차이를 개정 괴리로 쓰지 않고 기준연도 불변 변화율(전월비·level3m)만 비교한다.');
  L.push('');
  L.push('### 2-1. 괴리 요약 (관측치)');
  L.push('');
  L.push('| 시리즈 | 비교 변환 | N | 평균 절대차 | 중위 절대차 | 관측 최대 절대차 (월) | 부호 일치/불일치/0 |');
  L.push('|---|---|---:|---:|---:|---|---|');
  {
    const b2 = flip.series['KR-B2'];
    L.push(`| KR-B2 | 수준(천명) | ${b2.discrepancy.level.n} | ${b2.discrepancy.level.meanAbsDelta}천명 | ${b2.discrepancy.level.medianAbsDelta}천명 | ${b2.discrepancy.level.observedMaxAbsDelta.value}천명 (${b2.discrepancy.level.observedMaxAbsDelta.month}) | ${b2.discrepancy.level.signAgree}/${b2.discrepancy.level.signDisagree}/${b2.discrepancy.level.unchanged} |`);
    for (const sid of ['KR-B1p', 'KR-B1b']) {
      const s = flip.series[sid];
      L.push(`| ${sid} | 전월비(%p) | ${s.flip.F1.pairs} | ${s.flip.F1.meanAbsDeltaPp}%p | — | ${s.flip.F1.observedMaxAbsDelta.valuePp}%p (${s.flip.F1.observedMaxAbsDelta.month}) | — |`);
      L.push(`| ${sid} | level3m(%p) | ${s.flip.F2.months} | ${s.flip.F2.meanAbsDeltaPp}%p | — | ${s.flip.F2.observedMaxAbsDelta.valuePp}%p (${s.flip.F2.observedMaxAbsDelta.month}) | — |`);
    }
    L.push(`| KR-D1_raw | level3m(%p) | ${flip.krD1.F3.months} | ${flip.krD1.F3.meanAbsDeltaPp}%p | — | ${flip.krD1.F3.observedMaxAbsDelta.valuePp}%p (${flip.krD1.F3.observedMaxAbsDelta.month}) | — |`);
  }
  L.push('');
  L.push('### 2-2. Flip Rate — ① 관측치(Flip 건수 k/n, %)와 ② Clopper-Pearson 단측 95% 통계적 상한을 **분리**');
  L.push('');
  L.push('| 판정 | 시리즈 | ① 관측 Flip Rate k/n (%) | CP 95% CI (양측) | ② CP 단측 95% 상한 | 관측 최대 절대차 (월) |');
  L.push('|---|---|---:|---|---:|---|');
  const addFlipRow = (label, sid, key) => {
    const f = sid === null ? null : flip.series[sid].flip[key];
    const src = sid === null ? (key === 'F1' ? flip.pooled.F1 : key === 'F3' ? flip.krD1.F3 : flip.pooled.F2) : f;
    if (!src) return;
    L.push(`| ${label} | ${sid ?? '합동/D1'} | ${src.numerator}/${src.denominator} (${src.observedPct}%) | ${src.ci95.lowPct}~${src.ci95.highPct} | ${src.cpUpper95OneSided.valuePct}% | ${src.observedMaxAbsDelta.valuePp ?? src.observedMaxAbsDelta.value} ${src.observedMaxAbsDelta.valuePp != null ? '%p' : '천명'} (${src.observedMaxAbsDelta.month}) |`);
  };
  addFlipRow('F1 전월 방향', 'KR-B2', 'F1');
  addFlipRow('F1 전월 방향', 'KR-B1p', 'F1');
  addFlipRow('F1 전월 방향', 'KR-B1b', 'F1');
  L.push(`| F1 전월 방향 | 합동 | ${flip.pooled.F1.numerator}/${flip.pooled.F1.denominator} (${flip.pooled.F1.observedPct}%) | ${flip.pooled.F1.ci95.lowPct}~${flip.pooled.F1.ci95.highPct} | ${flip.pooled.F1.cpUpper95OneSided.valuePct}% | — |`);
  addFlipRow('F2 level3m 방향', 'KR-B2', 'F2');
  addFlipRow('F2 level3m 방향', 'KR-B1p', 'F2');
  addFlipRow('F2 level3m 방향', 'KR-B1b', 'F2');
  L.push(`| F2 level3m 방향 | 합동 | ${flip.pooled.F2.numerator}/${flip.pooled.F2.denominator} (${flip.pooled.F2.observedPct}%) | ${flip.pooled.F2.ci95.lowPct}~${flip.pooled.F2.ci95.highPct} | ${flip.pooled.F2.cpUpper95OneSided.valuePct}% | — |`);
  addFlipRow('F3 KR-D1_raw 방향', null, 'F3');
  L.push('');
  L.push('- ① 관측 Flip Rate 는 표본에서 관측된 건수 비율이고, ② CP 단측 95% 상한은 관측 표본 기반 이항 정확 상한(α=0.05)이다. 두 수치를 하나의 "상한"으로 합치지 않는다. n=14~18 소표본이라 상한이 넓다(예: 0건이어도 k=0·n=14 의 CP 단측 95% 상한은 약 19.3%).');
  L.push('- 합동(pooled)은 같은 달 공통 충격으로 판정이 독립이 아니므로 CI 는 참고용이다. KR-D1_raw 는 Z 변환 없는 원 %p 가중합(방향만)으로 KR-D1 정의의 방향 참고이며 3단계 채점이 아니다.');
  L.push('- Flip Rate 는 [참고-개정치] 기준이다 — 당시값으로 모형을 다시 채점한 것이 아니고, 20개월 조각에서 120개월 롤링 Z·문턱 판정을 재현할 수 없다(사전 등록 §3).');
  L.push('');
  L.push('## 3. 한국 대표성 매트릭스 (`p0-3-kr-representativeness-matrix.csv`)');
  L.push('');
  L.push('| 지표 | 영역 | 공식 경기종합지수 구성 | 커버리지(120개월) | 결손 N | 최초공표 복원 | 라벨 |');
  L.push('|---|---|---|---:|---:|---|---|');
  for (const r of matrix) {
    const cov = r.coverage_pct === '' ? '[확인불가]' : `${r.coverage_numerator}/${r.coverage_denominator} (${r.coverage_pct}%, CI 95% ${r.ci95_low_pct}~${r.ci95_high_pct})`;
    const pr = r.first_print_restored_numerator === '' ? '—' : `${r.first_print_restored_numerator}/${r.first_print_restored_denominator}`;
    L.push(`| ${r.indicator_id} ${r.indicator_name} | ${r.area} | ${r.official_classification} | ${cov} | ${r.missing_n} | ${pr} | ${r.grade_label} |`);
  }
  L.push('');
  L.push('- 커버리지 = 창(2016-12~2026-11, 120개월)의 값 존재 개월(비결측) — 커밋된 스냅숏(`data/macro-snapshots/raw/2026-12/*.gz`, 해시 검증)·`data/macro-kr3-series/*.json`·`data/r36-p0-3-kr-coincident-index.json` 만 사용(오프라인). 발표 시차는 공표 관행을 적은 것이며 공식 일정 원천은 확인불가.');
  L.push('- 개정·빈티지: ECOS·KOSIS 공개 API 는 발표일·구값을 주지 않는다(1A 실측). 최초공표값 복원 20/20 은 KR-B1p·KR-B1b(v35)·KR-B2(P0-3) 20개 조사월에만 있고, 평가 창 120개월 전체 최초공표 재생은 아니다(창 내 Partial Vintage 20/120).');
  L.push('- KR-CBSI·KR-GDP(1번 탭 수동 10지표)는 커밋 스냅숏 시계열이 없어(단일 픽스처 스냅숏) 커버리지 [확인불가] 로 표기했다.');
  L.push('');
  L.push('## 4. 경기동행지수(순환변동치) 교차표 (`p0-3-kr-coincident-crosswalk.csv` · `.json`)');
  L.push('');
  L.push('| 지표 | 변환 | N | 동방향 일치 | 피어슨 r | 선·후행 k* (r) |');
  L.push('|---|---|---:|---|---:|---|');
  for (const r of cw.rows) {
    L.push(`| ${r.indicator_id} ${r.indicator_name} | ${r.transform} | ${r.n_months} | ${r.direction_agree_numerator}/${r.direction_agree_denominator} (${r.direction_agree_pct}%, CI 95% ${r.ci95_low_pct}~${r.ci95_high_pct}) | ${r.pearson_r} | ${r.lead_lag_best_k_months} (${r.lead_lag_r_at_best}) |`);
  }
  L.push('');
  L.push(`- 공식 전환점(잠정, [잠정치]) 대비 동행지수 순환변동치 국소 정점·저점: 2017-09 정점 → ${cw.turningPointCompare.officialVsNearest[0].coincidentNearest?.month} (${cw.turningPointCompare.officialVsNearest[0].coincidentNearest?.diffMonths >= 0 ? '+' : ''}${cw.turningPointCompare.officialVsNearest[0].coincidentNearest?.diffMonths}개월) · 2020-05 저점 → ${cw.turningPointCompare.officialVsNearest[1].coincidentNearest?.month} (${cw.turningPointCompare.officialVsNearest[1].coincidentNearest?.diffMonths >= 0 ? '+' : ''}${cw.turningPointCompare.officialVsNearest[1].coincidentNearest?.diffMonths}개월).`);
  L.push('- 변환: 양수 지수·수량 = level3m(100×ln(v_t/v_{t−3})), 금리류 = 12개월 차분(%p). 부호 0 은 불일치로 셈. k*>0 이면 지표가 동행보다 k*개월 선행(corr(ind_t, coinc_{t+k})). 반대 방향(음의 상관)은 최대 |r| 기준이므로 k* 와 함께 r 부호를 본다.');
  L.push('- 기준축은 ECOS 901Y067/I16D 최신 개정 스냅숏([참고-개정치])이며 발표 시점 값이 아니다. 상관·일치율·시차는 대표성의 참고 사실일 뿐 인과·선행성·채점표 점수 근거가 아니다.');
  L.push('');
  L.push('## 5. 한계와 주장하지 않는 것');
  L.push('');
  L.push('- 90점·채점표 점수 환산 없음(값·근거만).');
  L.push('- Flip Rate 는 참고 등급([참고-개정치])이며 20개월 조각 14~18 판정 소표본이다. 관측치와 CP 단측 95% 상한을 분리 표기하며 어느 것도 "완전한 상한"으로 단정하지 않는다.');
  L.push('- 고용동향 최초공표값은 요약 서식이 그림인 판(6개)에서 통계표(본문 「11. …」·「1. …」)의 텍스트를 두 엔진으로 추출해 검증했다. 그림 도표(원계열) 대조는 판단 게이트가 아니다.');
  L.push('- 동행지수 교차표의 KR 지표 1~11 은 K-Rev(최신 개정치) 기준이며 당시값이 아니다. 물가 방향 공식 라벨·개별 지표 빈티지는 미검증.');
  L.push('- 1번 탭 실전 비중(`legacy-excel`)·36R/39R 동결 원장·계약 1b.1.0·`app/*`·`data/backtest.json`·`data/cycle.json`·`data/market-calendars.json` 무수정(manifest protected SHA-256).');
  L.push('');
  return `${L.join('\n')}\n`;
}

/* ------------------------------------------------------------------ *
 * main
 * ------------------------------------------------------------------ */

export function run({ write = true } = {}) {
  const rest = buildEmploymentRestoration();
  const flip = computeFlipAndDiscrepancy();
  const matrix = buildRepresentativeness();
  const cw = computeCoincidentCrosswalk();
  const report = buildReportMarkdown({ rest, flip, matrix, cw });
  const files = {};
  if (write) {
    fs.mkdirSync(AUDIT, { recursive: true });
    const writeText = (rel, text) => {
      fs.writeFileSync(path.join(ROOT, rel), text);
      files[rel] = { bytes: Buffer.byteLength(text), sha256: sha256Buf(Buffer.from(text)) };
    };
    writeText('audit/v36/p0-3-kr-employment-restoration.json', `${JSON.stringify(rest, null, 1)}\n`);
    writeText('audit/v36/p0-3-kr-discrepancy-fliprate.json', `${JSON.stringify(flip, null, 1)}\n`);
    writeRepresentativenessCsv(matrix);
    writeCrosswalkOutputs(cw);
    writeText('audit/v36/p0-3-report.md', report);
    for (const rel of ['audit/v36/p0-3-kr-representativeness-matrix.csv', 'audit/v36/p0-3-kr-coincident-crosswalk.csv', 'audit/v36/p0-3-kr-coincident-crosswalk.json']) {
      const buf = fs.readFileSync(path.join(ROOT, rel));
      files[rel] = { bytes: buf.length, sha256: sha256Buf(buf) };
    }
  }
  return { rest, flip, matrix, cw, report, files };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const printOnly = process.argv.includes('--print');
  const r = run({ write: !printOnly });
  const { rest, flip, cw } = r;
  console.log(`P0-3 고용 복원: 신규 ${rest.coverage.p03NewTargets.numerator}/${rest.coverage.p03NewTargets.denominator} · 합계 ${rest.coverage.allSurveyMonths.numerator}/${rest.coverage.allSurveyMonths.denominator} · 이중 전사 일치 ${rest.dualTranscription.agreement.numerator}/${rest.dualTranscription.agreement.denominator}`);
  for (const sid of SERIES) {
    const s = flip.series[sid];
    console.log(`  ${sid} F1 ${s.flip.F1.numerator}/${s.flip.F1.denominator} (${s.flip.F1.observedPct}%, CP상한 ${s.flip.F1.cpUpper95OneSided.valuePct}%) · F2 ${s.flip.F2.numerator}/${s.flip.F2.denominator} (${s.flip.F2.observedPct}%, CP상한 ${s.flip.F2.cpUpper95OneSided.valuePct}%)`);
  }
  console.log(`  KR-D1 F3 ${flip.krD1.F3.numerator}/${flip.krD1.F3.denominator} (${flip.krD1.F3.observedPct}%, CP상한 ${flip.krD1.F3.cpUpper95OneSided.valuePct}%) · 합동 F1 ${flip.pooled.F1.numerator}/${flip.pooled.F1.denominator} F2 ${flip.pooled.F2.numerator}/${flip.pooled.F2.denominator}`);
  console.log(`대표성 매트릭스 ${r.matrix.length}행 · 동행지수 교차표 ${cw.rows.length}행`);
  if (!printOnly) {
    for (const [rel, f] of Object.entries(r.files)) console.log(`  ${rel} (${f.bytes}B, ${f.sha256.slice(0, 12)})`);
  }
}
