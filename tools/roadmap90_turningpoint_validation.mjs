#!/usr/bin/env node
/**
 * tools/roadmap90_turningpoint_validation.mjs — v35 3항목: 재생 결과를 공식 전환점에 붙여 검증
 *
 * 원칙
 *  - 고정 분모: 사전등록 평가 창(2016-12~2026-11, 120개월)과 그 창의 공식 전환점(미국 NBER, 한국 기준순환일).
 *  - 미국 as-published 비교는 최초 발표값 워밍업 60개월 때문에 공통 창이 2020-05 에서 시작한다.
 *    → 2020-02 정점·2020-04 저점은 비교 창 밖이므로 **평가된 공식 전환점 0건**이고 전환점 지표는 '미검증'이다.
 *      (0건을 '탐지율 0%'로 바꿔 말하지 않는다. 기존에 본 사건은 회귀 사례로만 기록.)
 *  - 한국 as-published(Partial Vintage)는 조사월 20개 중 level3m 준비 1개월뿐이라 **미검증**(공식 분모 2, 평가 0).
 *    기존 3단계의 한국 결과는 K-Rev 참고 등급으로만 따로 적는다(당시 값 검증 아님).
 *  - 경기 방향과 물가 방향은 분리한다. 공식 물가 전환점 라벨 원천이 없으므로 물가 방향은 '미검증'.
 *  - 기준모형과의 일치율은 정확도가 아니다 — 이 표에 넣지 않는다.
 *  - ±3개월 매칭창·절대 합격선·후보·가중치·잠긴 계약은 변경하지 않는다(파일 해시로 확인).
 *
 * 읽기: data/cycle-labels.json, data/roadmap-90-vintage-replay.json, data/roadmap-90-step3-scoring.json,
 *       data/roadmap-90-kr-vintage-probe.json, data/roadmap-90-step2-candidates.json, data/data-contract-1b.json
 * 쓰기: data/roadmap-90-turningpoint-validation.json
 *
 * 사용
 *   node tools/roadmap90_turningpoint_validation.mjs          # 표 + JSON 쓰기
 *   node tools/roadmap90_turningpoint_validation.mjs --print  # 표만
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { monthIndexOf as monthIndex } from '../engine/cycle.js';
import { loadLabels, labelEvents } from './lib/step3-labels.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'data', 'roadmap-90-turningpoint-validation.json');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const sha = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');
const inRange = (m, start, end) => monthIndex(m) >= monthIndex(start) && monthIndex(m) <= monthIndex(end);

export function buildValidation({ root = ROOT } = {}) {
  const labels = loadLabels(root);
  const replay = readJson('data/roadmap-90-vintage-replay.json');
  const step3 = readJson('data/roadmap-90-step3-scoring.json');
  const probe = readJson('data/roadmap-90-kr-vintage-probe.json');
  const win = step3.primary.window;
  const usEvs = labelEvents(labels, { country: 'US' });
  const krEvs = labelEvents(labels, { country: 'KR' });
  const usInWindow = usEvs.filter((e) => inRange(e.month, win.start, win.end));
  const krInWindow = krEvs.filter((e) => inRange(e.month, win.start, win.end));

  const eff = replay.effectiveWindow;
  const usAfterEff = usInWindow.filter((e) => inRange(e.month, eff.start, win.end));
  const usBeforeEff = usInWindow.filter((e) => !inRange(e.month, eff.start, win.end));

  /* 미국 as-published(최초 발표값 재생, 경보 꺼 둔 진단) — 공식 전환점 0건 */
  const usAsPubModels = {};
  for (const [id, m] of Object.entries(replay.models)) {
    usAsPubModels[id] = {
      model: id,
      label: m.label,
      turningPointDenominator: { official: usAfterEff.length, evaluated: usAfterEff.length },
      matched: null,
      missed: null,
      missedStatus: '미검증',
      falseAlarms: null,
      falseAlarmsStatus: '미검증',
      detectionLatency: null,
      detectionLatencyStatus: '미검증',
      unconfirmedRate: m.unconfirmed?.notConfirmedRate ?? null,
      unconfirmedLongestRun: m.unconfirmed?.notConfirmedLongestRun ?? null,
      directionEventCountA2: (m.directionEventsA2 ?? []).length,
      regressionCaseEvents: m.directionEventsA2 ?? [],
      note: '공식 전환점이 비교 창 안에 0건이라 미탐·오경보·탐지 지연을 계산하지 않는다. 방향 사건 목록은 회귀 사례로만 남긴다.',
    };
  }

  /* 미국 개정치 참고(3단계 실행분) — 참고 등급, 이미 본 2020-02·2020-04 사건은 회귀 사례로만 */
  const usRefModels = {};
  for (const r of step3.primary.us) {
    const a2 = r.variants.A2;
    usRefModels[r.model] = {
      model: r.model,
      label: r.label ?? null,
      track: r.track ?? 'US-ALFRED',
      variant: 'A2',
      turningPointDenominator: { official: usInWindow.length, evaluated: usInWindow.length },
      matched: a2.matched,
      missed: a2.missedLabels.length,
      missedLabels: a2.missedLabels,
      falseAlarms: { count: a2.falseAlarms.count, perYear: a2.falseAlarms.perYear },
      detectionLatency: {
        primaryDaysMedian: a2.latency.primaryDaysMedian,
        secondaryMonthsMedian: a2.latency.secondaryMonthsMedian,
        definition: '주=인식일−라벨 월 값 최초 공표일(미국), 보조=decisionMonth−라벨 월',
      },
      unconfirmedRate: a2.unconfirmed.notConfirmedRate,
      unconfirmedLongestRun: a2.unconfirmed.notConfirmedLongestRun,
      regressionCaseOnly: true,
      note: '개정치 스냅숏 재생(참고 등급 — G1 인증 근거 아님). 창 안 2020-02 정점·2020-04 저점은 개발 중 이미 본 사건이므로 회귀 사례로만 쓴다.',
    };
  }

  /* 한국 as-published(Partial Vintage) — 원천 부족으로 미검증, 분모는 창 안 공식 전환점 수(2026-12-30 발표 반영) 유지 */
  const krAsPubModels = {};
  const krInWindowText = krInWindow.map((e) => `${e.month} ${e.type === 'peak' ? '정점' : '저점'} ${e.status === 'provisional' ? '잠정' : '확정'}`).join(' · ');
  for (const id of ['KR-BASE', 'KR-C1', 'KR-C2', 'KR-D1']) {
    krAsPubModels[id] = {
      model: id,
      turningPointDenominator: { official: krInWindow.length, evaluated: 0 },
      matched: null,
      missed: null,
      missedStatus: '미검증',
      falseAlarms: null,
      falseAlarmsStatus: '미검증',
      detectionLatency: null,
      detectionLatencyStatus: '미검증',
      unconfirmedRate: null,
      unconfirmedStatus: '미검증',
      reason: `Partial Vintage 로 판단 가능한 조사월이 부족하다(KR-D1 level3m 변환 준비 1/20, KR-B2 5/20). 공식 전환점 ${krInWindow.length}개월(${krInWindowText}) 모두 당시 판 재생 불가.`,
    };
  }

  /* 한국 K-Rev 참고(3단계 실행분: KR-BASE·KR-C1) */
  const krRefModels = {};
  for (const r of step3.primary.kr) {
    const a2 = r.variants.A2;
    krRefModels[r.model] = {
      model: r.model,
      label: r.label ?? null,
      variant: 'A2',
      turningPointDenominator: {
        official: krInWindow.length,
        evaluated: krInWindow.length,
        provisional: krInWindow.filter((e) => e.status === 'provisional').length,
      },
      matched: a2.matched,
      missed: a2.missedLabels.length,
      missedLabels: a2.missedLabels,
      falseAlarms: { count: a2.falseAlarms.count, perYear: a2.falseAlarms.perYear },
      detectionLatency: {
        primaryDaysMedian: null,
        primaryStatus: '미검증 — 한국 공표일 원천이 없어 주 시차를 계산하지 않는다(추정 금지)',
        secondaryMonthsMedian: a2.latency.secondaryMonthsMedian,
        definition: '보조=decisionMonth−라벨 월(개월)',
      },
      unconfirmedRate: a2.unconfirmed.notConfirmedRate,
      unconfirmedLongestRun: a2.unconfirmed.notConfirmedLongestRun,
      provisionalLabelsIncluded: krInWindow.filter((e) => e.status === 'provisional').map((e) => e.month),
      note: `K-Rev 참고 등급(개정치 재생) — 당시 값 검증이 아니다. 창 안 한국 라벨 ${krInWindow.length}건(확정 ${krInWindow.filter((e) => e.status === 'confirmed').length}·잠정 ${krInWindow.filter((e) => e.status === 'provisional').length})이며 §7.7 최소 검증량 미충족.`,
    };
  }

  const out = {
    schema: 'roadmap-90-turningpoint-validation/v1',
    fixedDenominators: {
      evaluationWindow: { start: win.start, end: win.end, months: win.months },
      usAsPublishedCommonWindow: { start: eff.start, end: eff.end, months: eff.months },
      usOfficialTurningPointsInWindow: usInWindow.map((e) => ({ month: e.month, type: e.type, dir: e.dir, status: e.status, cycle: e.cycle ?? null })),
      krOfficialTurningPointsInWindow: krInWindow.map((e) => ({ month: e.month, type: e.type, dir: e.dir, status: e.status, cycle: e.cycle ?? null })),
      note: `분모는 평가 창의 공식 전환점 수(미국 ${usInWindow.length}, 한국 ${krInWindow.length})를 고정한다. 미국 as-published 공통 비교 창(2020-05~)에는 공식 전환점이 0건이라 그 표의 전환점 지표는 미검증이다.`, 
    },
    policy: {
      matchWindowMonths: 3,
      variant: 'A2(경기 방향 2개월 지속 확인, decisionMonth 기준)',
      thresholdsUnchanged: true,
      thresholds: step3.primary.us[0]?.variants?.A2?.floors ?? null,
      baselineAgreementIsNotAccuracy: '기준모형과의 일치율은 정확도가 아니다 — 이 파일은 기준모형 대비 일치율을 정확도 지표로 쓰지 않는다.',
      cycleAndInflationSeparated: true,
      seenCasesRegressionOnly: '2020-02 정점·2020-04 저점은 개발 중 이미 본 사건이므로 회귀 사례로만 쓴다. 미사용 구간 비교는 모델·문턱을 먼저 동결한 뒤에만 한다.',
      lockedObjects: {
        candidatesFile: 'data/roadmap-90-step2-candidates.json',
        candidatesSha256: sha('data/roadmap-90-step2-candidates.json'),
        contractFile: 'data/data-contract-1b.json',
        contractSha256: sha('data/data-contract-1b.json'),
        changed: false,
      },
      note: '±3개월 매칭창·절대 합격선·후보·가중치·잠긴 계약은 변경하지 않았다(잠정 문턱 유지).',
    },
    businessCycle: {
      us: {
        asPublished: {
          source: 'data/roadmap-90-vintage-replay.json',
          track: 'US as-published(최초 발표값 재생 · 경보 꺼 둔 진단)',
          window: { start: eff.start, end: eff.end, months: eff.months },
          officialTurningPointsInWindow: { count: usAfterEff.length, labels: usAfterEff.map((e) => ({ month: e.month, type: e.type })) },
          excludedBeforeWindow: usBeforeEff.map((e) => ({ month: e.month, type: e.type, dir: e.dir, reason: 'BEFORE_EFFECTIVE_START' })),
          evaluatedOfficialTurningPoints: usAfterEff.length,
          status: usAfterEff.length === 0
            ? '미검증(평가된 공식 전환점 0건 — 2020-02 정점·2020-04 저점은 공통 비교 시작일 2020-05 앞)'
            : 'PARTIAL',
          perModel: usAsPubModels,
          note: '미국 공통 비교가 2020-05 부터라 2020-02 정점·2020-04 저점이 비교 창 밖이다 → 평가된 공식 전환점 0건. 기존에 본 사건은 회귀 사례로만 쓰고, 미사용 구간은 모델·문턱을 먼저 동결한 뒤 비교한다.',
        },
        revisedTrackReference: {
          source: 'data/roadmap-90-step3-scoring.json',
          track: 'US-ALFRED 개정치 참고(참고 채점 — G1 인증 근거 아님)',
          window: { start: win.start, end: win.end, months: win.months },
          officialTurningPointsInWindow: usInWindow.length,
          labels: usInWindow.map((e) => ({ month: e.month, type: e.type, status: e.status, cycle: e.cycle ?? null })),
          perModel: usRefModels,
          note: '고정 분모 2(2020-02 정점·2020-04 저점)로 숫자를 내되, 개정치 참고 등급이고 두 사건 모두 회귀 사례(이미 본 사건)다.',
        },
      },
      kr: {
        asPublishedPartialVintage: {
          source: 'data/roadmap-90-kr-vintage-probe.json',
          track: 'KR Partial Vintage(당시 판 복원 조사 — 후보·가중치·잠긴 계약 변경 없음)',
          window: { start: win.start, end: win.end, months: win.months },
          officialTurningPointsInWindow: { count: krInWindow.length, labels: krInWindow.map((e) => ({ month: e.month, type: e.type, dir: e.dir, status: e.status, cycle: e.cycle ?? null })) },
          labels: krInWindow.map((e) => ({ month: e.month, type: e.type, status: e.status })),
          evaluatedOfficialTurningPoints: 0,
          status: `미검증(원천 부족 — Partial Vintage 조사월 ${probe.surveyMonths.length}개 중 KR-D1 level3m 준비 ${probe.coverage.krD1.partialVintageTransformReady.count}/${probe.coverage.krD1.partialVintageTransformReady.denominator}; 공식 전환점 ${krInWindow.length}건 모두 당시 판 재생 불가)`,
          probeCoverage: {
            krD1: probe.coverage.krD1,
            perSeries: Object.fromEntries(Object.entries(probe.coverage.perSeries).map(([id, c]) => [id, {
              partialVintageRestored: c.partialVintageRestored,
              transformReady: { count: c.transformReadyMonths.count, denominator: c.transformReadyMonths.denominator },
            }])),
          },
          perModel: krAsPubModels,
          note: `공식 전환점 ${krInWindow.length}건(${krInWindowText})이 분모이지만 Partial Vintage 로 평가 가능한 개월이 없어 0건으로 낮춰 주장하지 않고 미검증으로 남긴다.`,
        },
        kRevReference: {
          source: 'data/roadmap-90-step3-scoring.json',
          track: 'K-Rev 참고 등급(개정치 재생) — 당시 값 검증 아님',
          window: { start: win.start, end: win.end, months: win.months },
          officialTurningPointsInWindow: krInWindow.length,
          labels: krInWindow.map((e) => ({ month: e.month, type: e.type, status: e.status, cycle: e.cycle ?? null })),
          perModel: krRefModels,
          notScoredModels: {
            'KR-C2': '3단계 채점 미실행(2단계 후보 실행 대상 아님) — K-Rev 비교는 data/roadmap-90-kr3-comparison.json 참고(정확도 아님)',
            'KR-D1': '3단계 채점 미실행(v34 신규 후보, 실행 파일 내부 정의) — K-Rev 비교는 data/roadmap-90-kr3-comparison.json 참고(정확도 아님)',
          },
          note: '확장 창(2006-01~)의 K-Rev 참고 결과는 step3 JSON expanded 에 있으나, 여기서는 사전등록 120개월 창만 고정 분모로 쓴다.',
        },
      },
      inflationDirection: {
        us: {
          status: '미검증',
          reason: '공식 물가 전환점 라벨 원천이 data/cycle-labels.json 에 없다(등록된 라벨은 NBER 경기 정점·저점뿐이다). 물가 방향 정확도를 공식 전환점으로 검증할 수 없고, 경기 방향 결과와 합산하지 않는다.',
        },
        kr: {
          status: '미검증',
          reason: '한국 물가 방향의 공식 전환점 라벨(한국은행 물가 목표 이탈 등) 원천을 등록하지 않았다. 경기 기준순환일 라벨로 물가 방향을 검증할 수 없으며 경기 방향과 합산하지 않는다.',
        },
      },
    },
  };
  return out;
}

export function printValidation(v) {
  const L = [];
  L.push('로드맵 90 v35 · 공식 전환점 대조 검증 (고정 분모 · 기준모형 일치율은 정확도 아님)');
  L.push(`평가 창 ${v.fixedDenominators.evaluationWindow.start}~${v.fixedDenominators.evaluationWindow.end} (${v.fixedDenominators.evaluationWindow.months}개월)`);
  L.push('');
  L.push('■ 미국 as-published (최초 발표값 재생 · 경보 끔)');
  const us = v.businessCycle.us.asPublished;
  L.push(`  비교 창 ${us.window.start}~${us.window.end} (${us.window.months}개월) · 평가된 공식 전환점 ${us.evaluatedOfficialTurningPoints}건 · ${us.status}`);
  L.push(`  창 밖(시작일 앞): ${us.excludedBeforeWindow.map((e) => `${e.month} ${e.type}`).join(', ') || '없음'}`);
  for (const [id, m] of Object.entries(us.perModel)) {
    L.push(`  ${id.padEnd(8)} 분모 ${m.turningPointDenominator.evaluated}/${m.turningPointDenominator.official} · 미탐 ${m.missed ?? '미검증'} · 오경보 ${m.falseAlarms ?? '미검증'} · 지연 ${m.detectionLatency ?? '미검증'} · 미확정률 ${m.unconfirmedRate ?? '미검증'}% · 방향사건(A2) ${m.directionEventCountA2}건(회귀 사례)`);
  }
  L.push('');
  L.push('■ 미국 개정치 참고(3단계 · 참고 채점)');
  const usr = v.businessCycle.us.revisedTrackReference;
  for (const [id, m] of Object.entries(usr.perModel)) {
    L.push(`  ${id.padEnd(8)} 분모 ${m.turningPointDenominator.evaluated}/${m.turningPointDenominator.official} · 매칭 ${m.matched} · 미탐 ${m.missed} · 오경보 ${m.falseAlarms.count}(${m.falseAlarms.perYear}/년) · 지연(보조중앙) ${m.detectionLatency.secondaryMonthsMedian}개월 · 미확정률 ${m.unconfirmedRate}%`);
  }
  L.push('');
  L.push('■ 한국 as-published Partial Vintage');
  const kr = v.businessCycle.kr.asPublishedPartialVintage;
  L.push(`  공식 전환점 ${kr.officialTurningPointsInWindow.count}건(잠정 ${kr.labels.filter((l) => l.status === 'provisional').length}) · 평가 ${kr.evaluatedOfficialTurningPoints}건 · ${kr.status}`);
  for (const [id, m] of Object.entries(kr.perModel)) {
    L.push(`  ${id.padEnd(8)} 분모 ${m.turningPointDenominator.evaluated}/${m.turningPointDenominator.official} · 미탐 ${m.missed ?? '미검증'} · 오경보 ${m.falseAlarms ?? '미검증'} · 지연 ${m.detectionLatency ?? '미검증'} · 미확정률 ${m.unconfirmedRate ?? '미검증'}`);
  }
  L.push('');
  L.push('■ 한국 K-Rev 참고(3단계 · 참고 등급)');
  const krr = v.businessCycle.kr.kRevReference;
  for (const [id, m] of Object.entries(krr.perModel)) {
    L.push(`  ${id.padEnd(8)} 분모 ${m.turningPointDenominator.evaluated}/${m.turningPointDenominator.official}(잠정 ${m.turningPointDenominator.provisional}) · 매칭 ${m.matched} · 미탐 ${m.missed} · 오경보 ${m.falseAlarms.count}(${m.falseAlarms.perYear}/년) · 지연(보조중앙) ${m.detectionLatency.secondaryMonthsMedian ?? '미검증'} · 미확정률 ${m.unconfirmedRate}%`);
  }
  L.push(`  미채점 모형: ${Object.keys(krr.notScoredModels).join(', ')}`);
  L.push('');
  L.push(`물가 방향: 미국=${v.businessCycle.inflationDirection.us.status} · 한국=${v.businessCycle.inflationDirection.kr.status} — 경기 방향과 분리(합산 금지)`);
  return L.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = buildValidation();
  if (!process.argv.includes('--print')) {
    fs.writeFileSync(OUT, `${JSON.stringify(out, null, 1)}\n`);
    console.log(`wrote ${path.relative(ROOT, OUT)}`);
  }
  console.log(printValidation(out));
}
