#!/usr/bin/env node
/**
 * tools/roadmap90_step3.mjs — 로드맵 90 3단계 실행기: 공식 사후 라벨(NBER·한국 기준순환일) 대조 채점
 *
 * 사용
 *   node tools/roadmap90_step3.mjs                # 채점 실행 + 표 출력 + data/roadmap-90-step3-scoring.json 기록
 *   node tools/roadmap90_step3.mjs --print        # 파일을 쓰지 않고 표만
 *   node tools/roadmap90_step3.mjs --json         # 기계 판독 JSON(파일 기록 없음)
 *   node tools/roadmap90_step3.mjs --snapshot=2026-12
 *   node tools/roadmap90_step3.mjs --strict-carry # 직전 값 한도 초과 시 중단(기본: 결측 처리)
 *   node tools/roadmap90_step3.mjs --no-expanded  # 확장 창(한국) 생략
 *
 * 쓰는 파일(신규)
 *   data/roadmap-90-step3-scoring.json   라벨별 매칭·탐지율·F1·시차·오경보·미확정·§7.7 판정
 *
 * 읽기만 하는 파일
 *   data/cycle-labels.json (신규 등록부) · data/roadmap-90-step2-candidates.json · data/data-contract-1b.json
 *   data/macro-snapshots/<월>.json(+raw) · data/macro-vintage-coverage.json · data/market-calendars.json
 * 쓰지 않는 파일(보호 대상)
 *   data/backtest.json · data/cycle.json · data/r36-shadow-log.json · data/r39-kr-c1-shadow-log.json
 *   data/market-calendars.json · data/roadmap-90-p0-evidence.json · app/*
 *
 * 지위
 *   §7.1 배점·§7.5 하한은 **잠정(provisional)** 이고 사용자 승인(게이트 c) 전이다. 이 실행기는 100점을 내지 않는다.
 *   미국 값은 개정치 재생이므로 **G1 인증 근거가 아니다(참고 채점)**. 한국은 **K-Rev 참고 등급**으로만 기록한다.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadCandidates, evaluateEligibility, monthKeyOf, monthIndex } from './lib/step2-blocks.mjs';
import { buildCutoffs, loadReleaseDates, contractGate, modelSeriesIds, runModel, stableStringify, sha256, loadSnapshot, loadContract } from './lib/step2-harness.mjs';
import { loadLabels, validateLabels, labelEvents, labelsInWindow, cyclesInWindow } from './lib/step3-labels.mjs';
import { VARIANTS, scoreModel, minVerificationCheck } from './lib/step3-score.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n, d = null) => {
  const hit = argv.find((a) => a.startsWith(`${n}=`));
  return hit ? hit.slice(n.length + 1) : d;
};

const OUT = 'data/roadmap-90-step3-scoring.json';

const round = (x, d = 3) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const pct = (x) => (x == null ? '—' : `${(x * 100).toFixed(0)}%`);

/** 창 정의 — 기본(사전 고정) 창과 확장 창. */
export function windowDefs(spec) {
  return [
    {
      id: 'primary',
      label: '10년 창(2단계에서 사전 고정)',
      start: spec.window.start,
      end: spec.window.end,
      months: spec.window.months,
      countries: ['US', 'KR'],
      role: 'primary',
    },
    {
      id: 'expanded-kr',
      label: '확장 창(한국, 참고) — KOSIS 근원CPI 가용 시작(2005-01)+12개월',
      start: '2006-01',
      end: spec.window.end,
      countries: ['KR'],
      role: 'expanded',
      why: '한국 계열 값이 2005-01(KOSIS 근원CPI)부터 있어 12개월 변환이 2006-01부터 성립한다. 공표일이 없어 as-of 선택이 계약 SLA(lagMonths)로만 이뤄지므로 공표일 캐시가 필요 없다 → 재현 가능. 미국은 CFNAI·IC4WSA ALFRED 빈티지 목록이 2011-05·2009-05에서 시작해 그 이전은 누설 없는 재생이 불가하다(확장 창 채점 불가, 사유는 labels.windowSurvey).',
    },
  ];
}

/**
 * 후보 창별 라벨 수 조사 — "확장 가능 창(있는 경우)" 판정용(채점 아님, 라벨 산수).
 * 채점하지 않는 창도 여기서는 라벨이 몇 개 들어오는지 세어, §7.7 을 채우려면 어디까지 내려가야 하는지 보여준다.
 */
export function labelWindowSurvey(labels, windows) {
  const out = [];
  for (const w of windows) {
    const months = monthIndex(w.end) - monthIndex(w.start) + 1;
    for (const country of w.countries) {
      const evs = labelEvents(labels, { country }).filter((e) => monthIndex(e.month) >= monthIndex(w.start) && monthIndex(e.month) <= monthIndex(w.end));
      const peaks = evs.filter((e) => e.type === 'peak');
      const troughs = evs.filter((e) => e.type === 'trough');
      out.push({
        window: w.id,
        country,
        start: w.start,
        end: w.end,
        months,
        peaks: peaks.length,
        troughs: troughs.length,
        peakMonths: peaks.map((p) => p.month),
        troughMonths: troughs.map((t) => t.month),
        cycles: cyclesInWindow(labels, { country, start: w.start, end: w.end }),
        meetsMinimum: peaks.length >= 2 && troughs.length >= 2,
        scorable: w.scorable?.[country] ?? true,
        blockedReason: w.blockedReason?.[country] ?? null,
      });
    }
  }
  return out;
}

export function runStep3({ root = ROOT, snapshotMonth = '2026-12', strictCarry = false, includeExpanded = true } = {}) {
  const spec = loadCandidates(root);
  const labels = loadLabels(root);
  const labelFindings = validateLabels(labels);
  const labelErrors = labelFindings.filter((f) => f.severity === 'error');
  if (labelErrors.length) {
    const err = new Error(`라벨 등록부 무결성 오류: ${labelErrors.map((f) => f.message).join(' / ')}`);
    err.findings = labelErrors;
    throw err;
  }

  const contract = loadContract(root);
  const snapshot = loadSnapshot(root, snapshotMonth);
  const calendar = JSON.parse(fs.readFileSync(path.join(root, 'data/market-calendars.json'), 'utf8'));
  const releases = loadReleaseDates(root);
  const models = Object.values(spec.models);

  const windows = windowDefs(spec).filter((w) => includeExpanded || w.role === 'primary');

  const results = [];
  const surveys = [];
  for (const w of windows) {
    const evalMonths = [];
    for (let i = monthIndex(w.start); i <= monthIndex(w.end); i += 1) evalMonths.push(monthKeyOf(i));
    const evalSet = new Set(evalMonths);
    const allMonths = [];
    for (let i = monthIndex(w.start) - 132; i <= monthIndex(w.end); i += 1) allMonths.push(monthKeyOf(i));
    const cutoffs = buildCutoffs(evalMonths, calendar);
    const wModels = models.filter((m) => w.countries.includes(m.country) && m.executed !== false);
    const seriesIds = [...new Set(wModels.flatMap((m) => modelSeriesIds(m)))];
    const gate = contractGate({
      root,
      snapshot,
      contract,
      months: evalMonths,
      cutoffs,
      releases,
      seriesIds,
      fetchedAt: snapshot.manifest.capturedAt,
      onCarryExceeded: strictCarry ? 'abort' : 'drop',
    });

    const windowInfo = { start: w.start, end: w.end, months: evalMonths.length };

    /* 라벨 — 매칭창별로 '검증 가능' 집합이 달라지므로 ±3·±6 을 따로 만든다. */
    const labelSets = {};
    for (const mw of [3, 6]) {
      labelSets[mw] = {};
      for (const country of w.countries) {
        labelSets[mw][country] = labelsInWindow(labelEvents(labels, { country }), { start: w.start, end: w.end, matchWindowMonths: mw });
      }
    }

    /* 창별 라벨 조사 */
    for (const country of w.countries) {
      const evs = labelSets[3][country].eligible;
      surveys.push({
        window: w.id,
        role: w.role,
        country,
        start: w.start,
        end: w.end,
        months: evalMonths.length,
        peaks: evs.filter((e) => e.type === 'peak').length,
        troughs: evs.filter((e) => e.type === 'trough').length,
        peakMonths: evs.filter((e) => e.type === 'peak').map((e) => e.month),
        troughMonths: evs.filter((e) => e.type === 'trough').map((e) => e.month),
        provisionalLabels: evs.filter((e) => e.status === 'provisional').map((e) => e.month),
        cycles: cyclesInWindow(labels, { country, start: w.start, end: w.end }),
        scorable: true,
        blockedReason: null,
        excludedByMargin: labelSets[3][country].excluded.map((e) => ({ month: e.month, type: e.type, reason: e.reason })),
      });
    }

    for (const model of wModels) {
      const pre = runModel({ model, months: allMonths, evalSet, monthly: gate.monthly, used: gate.used, applyConcentration: false });
      const shape = pre.rows.map((r) => ({ m: r.m, blocks: Object.fromEntries(Object.keys(r.effectiveWeights || {}).map((k) => [k, 1])) }));
      const elig = evaluateEligibility(model, shape, spec);
      const judged = model.eligibility?.evaluate !== false;
      const applyGate = judged && elig.pass.eligible;
      const res = applyGate ? runModel({ model, months: allMonths, evalSet, monthly: gate.monthly, used: gate.used, applyConcentration: true }) : pre;
      const series = modelSeriesIds(model);
      const variantResults = {};
      for (const v of VARIANTS) {
        variantResults[v.id] = scoreModel({
          rows: res.rows,
          variant: v,
          labels: labelSets[3][model.country].eligible,
          cutoffs,
          releases,
          series,
          window: windowInfo,
          windowMonths: 3,
        });
      }
      /* 민감도 — ±6개월 매칭창(§6.2 '민감도 보고용') */
      const sensitivity6 = {};
      for (const v of VARIANTS) {
        const s = scoreModel({
          rows: res.rows,
          variant: v,
          labels: labelSets[6][model.country].eligible,
          cutoffs,
          releases,
          series,
          window: windowInfo,
          windowMonths: 6,
        });
        sensitivity6[v.id] = { recall: s.recall, f1: s.f1, falseAlarmPerYear: s.falseAlarms.perYear, matched: s.matched, eligible: s.eligibleLabels, secondaryMonthsMedian: s.latency.secondaryMonthsMedian, floors: s.floors };
      }

      const mv = minVerificationCheck({
        rows: res.rows,
        variant: VARIANTS[0],
        labels: labelSets[3][model.country].eligible,
        cutoffs,
        releases,
        series,
        window: windowInfo,
        windowMonths: 3,
        cycleIds: cyclesInWindow(labels, { country: model.country, start: w.start, end: w.end }),
      });

      results.push({
        window: w.id,
        windowRole: w.role,
        country: model.country,
        model: model.id,
        kind: model.kind,
        scorable: model.scorable !== false,
        track: model.track ?? 'US-ALFRED',
        series,
        concentrationRuleApplied: applyGate,
        variants: variantResults,
        sensitivity6,
        minVerification: mv,
      });
    }
  }

  const us = results.filter((r) => r.country === 'US');
  const kr = results.filter((r) => r.country === 'KR');
  const primaryUS = us.filter((r) => r.window === 'primary');
  const primaryKR = kr.filter((r) => r.window === 'primary');

  const payload = {
    schema: 'macro-step3-scoring/v1',
    generatedFrom: {
      labels: 'data/cycle-labels.json',
      labelsVersion: labels.version,
      candidates: 'data/roadmap-90-step2-candidates.json',
      candidatesVersion: spec.version,
      contract: 'data/data-contract-1b.json',
      contractVersion: contract.version,
      snapshot: `data/macro-snapshots/${snapshotMonth}.json`,
      snapshotDigest: snapshot.manifest.integrity?.digest ?? null,
      snapshotCapturedAt: snapshot.manifest.capturedAt,
      releaseDates: 'data/macro-vintage-coverage.json (ALFRED 최초 공표일 실측)',
      cutoffs: 'data/market-calendars.json XNYS 마지막 세션(2026~2028 공식, 그 이전은 마지막 평일 근사)',
      repoHead: gitHead(root),
    },
    policy: {
      provisional: true,
      provisionalNote: '§7.1 배점·§7.5 하한·§7.4 관문 값은 **잠정(provisional)** 이다. 사용자 승인(게이트 c) 전이므로 100점 환산·인증 표기를 하지 않는다. 이 파일은 "어느 후보가 나은가"의 근거가 아니라 "지금 무엇이 측정되었고 무엇이 막혀 있는가"의 기록이다.',
      usVerdict: '참고 채점 — G1 인증 근거 아님(빈티지 값 없이 개정치로 재생)',
      krVerdict: 'K-Rev 참고 등급 — 90점 부여 금지, 미국 점수와 평균 금지(§4.2)',
      scoreNotComputed: '§7.1 100점 배점 산정 없음(잠정 문턱·게이트 c 미승인)',
      floorsAreProvisional: true,
      unconfirmedDefinitionIsOpen: '§7.5 의 "미확정 월" 정의가 사전등록 문서에 없다. 이 실행기는 (1) 확정 국면이 없는 달을 §7.5 비교 대상(noJudgment)으로, (2) 이번 달 판정이 확정되지 않은 달(사유 분해)을 보조로 낸다. 정의 확정은 게이트 c 안건으로 남긴다.',
    },
    definitions: {
      events: VARIANTS.map((v) => ({ id: v.id, label: v.label, note: v.note })),
      primaryVariant: 'A',
      matching: '일대일 — 라벨 시간 순, 같은 방향·미사용 사건 중 |차이| ≤ 매칭창의 최근접. 기본 ±3개월(§6.2), ±6개월은 민감도.',
      recall: '일대일 매칭된 전환 / 검증 가능 전환(창 경계 ±매칭창 안에 들어오는 라벨만)',
      f1: '이벤트 F1 = 2PR/(P+R), P = 매칭 / 전체 사건, R = 매칭 / 검증 가능 라벨',
      falseAlarm: '매칭되지 않은 사건 / (창 개월/12)',
      latencyPrimary: '주 = 인식일(사건 월 컷오프) − 라벨 월 값을 알 수 있게 된 날(미국: ALFRED 최초 공표일 중 가장 늦은 것). 한국은 공표일이 없어 계산하지 않는다(추정 금지, §6.3).',
      latencySecondary: '보조 = 사건 월 − 라벨 월(개월). 음수 = 라벨보다 먼저 말했다.',
      unconfirmed: '(1) noJudgment = 확정 국면이 없는 달 (2) notConfirmed = 이번 달 상태가 confirmed 가 아닌 달, 사유 분해',
      labelsUsedAs: '사후 정답으로만. 판정 입력 아님(§6.1).',
    },
    labels: {
      us: labelSummary(labels, 'US'),
      kr: labelSummary(labels, 'KR'),
      windowSurvey: [
        ...surveys,
        ...labelWindowSurvey(labels, [
          {
            id: 'ten-year-144m',
            label: '1A 두 번째 창(144개월, 채점 없음)',
            start: '2014-12',
            end: spec.window.end,
            countries: ['US', 'KR'],
            scorable: { US: false, KR: false },
            blockedReason: {
              US: '채점하지 않음 — 사전 고정 창이 아니고, 2014-12~2016-11 구간은 1A 공표일 실측이 없다(라벨 수만 참고)',
              KR: '채점하지 않음 — 사전 고정 창이 아니다(라벨 수만 참고). 채점은 2006-01~ 확장 창에서 했다',
            },
          },
          {
            id: 'us-two-cycles',
            label: '미국 2순환기 창(2001-01~, 채점 불가)',
            start: '2001-01',
            end: spec.window.end,
            countries: ['US'],
            scorable: { US: false },
            blockedReason: { US: 'CFNAI(2011-05~)·IC4WSA(2009-05~) ALFRED 빈티지 목록 이전 구간 — 누설 없는 as-of 재생 불가(스냅숏 값은 있으나 공표일 실측이 없다)' },
          },
          {
            id: 'kr-3-cycles',
            label: '한국 3순환기 창(2006-01~, 확장 채점)',
            start: '2006-01',
            end: spec.window.end,
            countries: ['KR'],
            scorable: { KR: true },
            blockedReason: { KR: null },
          },
        ]),
      ],
      findings: labelFindings,
    },
    primary: {
      window: { id: 'primary', start: spec.window.start, end: spec.window.end, months: spec.window.months },
      us: primaryUS,
      kr: primaryKR,
    },
    expanded: results.filter((r) => r.windowRole === 'expanded'),
    notExecuted: models
      .filter((m) => m.executed === false)
      .map((m) => ({ id: m.id, country: m.country, reason: m.notExecutedReason ?? null, expected: m.eligibility?.expected ?? null })),
    expandedNotes: windows.filter((w) => w.role === 'expanded').map((w) => ({ id: w.id, label: w.label, why: w.why })),
    notScoredWindows: [
      {
        country: 'US',
        window: '2001-01~2026-11 (정점 2회·저점 2회를 담는 최소 창)',
        reason: '§7.7 최소 검증량을 채우려면 2007-12 정점·2009-06 저점이 창에 들어와야 한다. 그러나 CFNAI(ALFRED 빈티지 2011-05-23~)·IC4WSA(2009-05-28~)는 그 이전 빈티지 목록이 없어 "그때 알 수 있던 값"으로 재생할 수 없다(1A 실측 firstVintage). 추정 공표일·최신 개정치로 과거를 재생하면 누설·개정 혼입이 생기므로 하지 않는다.',
        needed: 'FRED_API_KEY 로 ALFRED 빈티지 값·공표일을 2001년까지 수집(1A O-1)',
      },
    ],
    digest: null,
  };

  payload.digest = sha256(stableStringify(payload));
  return { payload, results };
}

function labelSummary(labels, country) {
  const evs = labelEvents(labels, { country });
  const src = country === 'US' ? labels.us : labels.kr;
  const lastEv = evs[evs.length - 1] ?? null;
  return {
    authority: src.authority,
    sources: src.sources.map((s) => ({ id: s.id, title: s.title, url: s.url, accessed: s.accessed })),
    coverage: src.coverage,
    events: evs.length,
    peaks: evs.filter((e) => e.type === 'peak').length,
    troughs: evs.filter((e) => e.type === 'trough').length,
    provisional: evs.filter((e) => e.status === 'provisional').map((e) => e.month),
    latest: country === 'US'
      ? labels.us.latest
      : { type: lastEv?.type ?? null, month: lastEv?.month ?? null, status: lastEv?.status ?? null },
    pending: country === 'US' ? null : labels.kr.openCycle,
    notes: src.notes,
  };
}

function gitHead(root) {
  try {
    return fs.readFileSync(path.join(root, '.git', 'HEAD'), 'utf8').trim();
  } catch {
    return null;
  }
}

function printTable(payload) {
  const L = [];
  L.push('로드맵 90 · 3단계 사후 라벨 채점 (문턱 잠정 · 점수 없음)');
  const kp = payload.labels.kr.pending;
  L.push(`라벨: 미국 NBER ${payload.labels.us.events}건(잠정 ${payload.labels.us.provisional.length}) · 한국 기준순환일 ${payload.labels.kr.events}건(잠정 ${payload.labels.kr.provisional.join(',') || '없음'}, 제${kp.cycle}순환기 정점 ${kp.peak ?? '미설정'}${kp.peakStatus === 'provisional' ? ' 잠정' : ''}·다음 저점 ${kp.troughEnd ?? '미설정'})`);
  L.push('');
  L.push('창별 검증 가능 라벨(§7.7 최소 검증량)');
  L.push('  창                  국가  개월  정점  저점  순환기  §7.7    채점');
  for (const s of payload.labels.windowSurvey) {
    const need = s.peaks >= 2 && s.troughs >= 2 && s.cycles.length >= 2;
    L.push(`  ${String(s.window).padEnd(18)} ${s.country}  ${String(s.months).padStart(4)}  ${String(s.peaks).padStart(4)}  ${String(s.troughs).padStart(4)}  ${String(s.cycles.length).padStart(6)}  ${(need ? '충족' : '미충족').padEnd(6)}  ${s.scorable ? 'O' : 'X'}`);
  }
  const blocks = [
    { label: '기본 창(사전 고정)', rows: [...payload.primary.us, ...payload.primary.kr] },
    { label: '확장 창(보조)', rows: payload.expanded },
  ];
  for (const b of blocks) {
    for (const r of b.rows) {
      L.push('');
      L.push(`■ ${r.model} (${r.country}${r.window === 'primary' ? '' : ` · ${r.window}`})${r.scorable === false ? ' — 참고 등급' : ''}`);
      L.push('  변형 사건 매칭 탐지율 정밀도   F1 오경보/연 시차보조 시차주(일) 미확정엄격(최장) 통과/판정');
      for (const v of payload.definitions.events) {
        const x = r.variants[v.id];
        if (!x) continue;
        L.push(
          `  ${v.id.padEnd(2)} ${String(x.eventCount).padStart(4)} ${String(x.matched).padStart(4)} ${pct(x.recall).padStart(5)} ${pct(x.precision).padStart(5)} ${String(x.f1 ?? '—').padStart(4)} ${String(x.falseAlarms.perYear ?? '—').padStart(8)} ${String(x.latency.secondaryMonthsMedian ?? '—').padStart(7)} ${String(x.latency.primaryDaysMedian ?? '—').padStart(9)} ${String(x.unconfirmed.notConfirmedRate ?? '—').padStart(13)}(${x.unconfirmed.notConfirmedLongestRun}) ${String(x.floorsPassed.length).padStart(3)}/${x.floorsJudged}  ${x.floorsFailed.length ? `미달:${x.floorsFailed.join(',')}` : '전부 통과'}`,
        );
      }
      const a = r.variants.A;
      if (a.latency.matches.length) L.push(`  매칭(A): ${a.latency.matches.map((m) => `${m.label}(${m.labelStatus})→${m.event} ${m.diffMonths >= 0 ? '+' : ''}${m.diffMonths}개월`).join(' · ')}`);
      if (a.missedLabels.length) L.push(`  미탐지(A): ${a.missedLabels.map((m) => `${m.month}(${m.type})`).join(', ')}`);
      const c = r.variants.C;
      if (c && c.latency.matches.length) L.push(`  매칭(C): ${c.latency.matches.map((m) => `${m.label}→${m.event} ${m.diffMonths >= 0 ? '+' : ''}${m.diffMonths}개월`).join(' · ')}`);
      const mv = r.minVerification;
      L.push(`  §7.7: 정점 ${mv.peaks}/2 · 저점 ${mv.troughs}/2 · 순환기 ${mv.cycles.length}/2 · 하나 빼기 ${mv.leaveOneOutHolds == null ? '—' : mv.leaveOneOutHolds ? '결론 유지' : '결론 흔들림'} → ${mv.sufficient ? '충족' : `부족(${mv.missing.join(', ')})`}`);
    }
  }
  L.push('');
  L.push('판정');
  L.push(`  미국: ${payload.policy.usVerdict}`);
  L.push(`  한국: ${payload.policy.krVerdict}`);
  L.push(`  ${payload.policy.provisionalNote}`);
  L.push(`  확장 창 미채점(미국): ${payload.notScoredWindows[0].reason}`);
  return L.join('\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isMain) {
  try {
    const snapshotMonth = opt('--snapshot', '2026-12');
    const { payload } = runStep3({ snapshotMonth, strictCarry: flag('--strict-carry'), includeExpanded: !flag('--no-expanded') });
    if (flag('--json')) {
      console.log(JSON.stringify(payload, null, 2));
    } else {
      console.log(printTable(payload));
      if (!flag('--print')) {
        fs.writeFileSync(path.join(ROOT, OUT), `${JSON.stringify(payload, null, 2)}\n`);
        console.log(`\n기록: ${OUT}`);
      }
      console.log(`digest ${payload.digest}`);
    }
  } catch (e) {
    console.error(`❌ ${e.message}`);
    if (e.findings) for (const f of e.findings) console.error(`   [${f.code}] ${f.message}`);
    process.exit(2);
  }
}
