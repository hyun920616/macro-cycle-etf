#!/usr/bin/env node
/**
 * tools/r36_shadow_log.mjs — 36R 전진 섀도우 기록 (L0 밴드 1%p vs ±5%p)
 *
 * docs/r36-preregistration.md §8의 규칙을 그대로 따른다.
 *  - 기준점: 2026-12-15 종가(사전 등록 커밋 직전 마지막 데이터). 섀도우 계산은 2026-12-16(다음 거래일)부터.
 *  - 관측: 사전 등록 이후 첫 월말(2026-12-31)을 O0(앵커)로, 이후 완료된 월말마다 O1, O2, … 기록.
 *  - 최소 36개월 관측 후 36/48/60개월에만 승격 게이트 G1~G6 판정(두 계좌 모두·모든 게이트).
 *  - 조기 중단: 6개월~ |MDD|>30% 또는 |MDD| 격차 ≥3.0%p / 12개월~ 누적 TWR 격차 ≤ −2.0%p (한 계좌라도).
 *  - 실패(조기 중단·60개월 미달) → 현행 1%p 유지, 기준 완화·재심사 금지.
 *  - 기록 전용: 앱 코드·1번 탭 실전 비중·엔진(legacy-excel)을 바꾸지 않는다.
 *
 * 사용:
 *   node tools/r36_shadow_log.mjs --status   # 현재 기록 상태 읽기(파일 수정 없음)
 *   node tools/r36_shadow_log.mjs            # data/backtest.json 기준으로 관측 갱신 → data/r36-shadow-log.json
 *   node tools/r36_shadow_log.mjs --init     # 템플릿이 없을 때만 생성
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { shadowSimulate as simulate } from './lib/shadow-simulate.mjs';
import { resolveRoles } from '../engine/filters.js';
import { planContribution, enforceCycleCap } from '../engine/portfolio.js';
import { resolveAccountsMonthEnds, diagnoseRecordedMonths, monthKeyOf, loadCalendar, calendarStamp } from './lib/month-end.mjs';
import { applyInputFreeze, buildInputFreeze, extendInputFreeze, verifyFreezeUnchanged } from './lib/ledger-input-freeze.mjs';
import { writeLedgerFile, assertLedgerWrite, LedgerWriteBlocked } from './lib/ledger-gate.mjs';
import { assertSeasonsReady } from './lib/season-table.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const BT_PATH = path.join(ROOT, 'data', 'backtest.json');
const DEFAULT_LOG_PATH = path.join(ROOT, 'data', 'r36-shadow-log.json');
/* 로드맵 90 0단계 — 모의 원장·드라이런을 위해 경로를 바꿔 끼울 수 있다(실제 원장 경로가 기본). */
let LOG_PATH = process.env.MCS_R36_LOG_PATH ? path.resolve(process.env.MCS_R36_LOG_PATH) : DEFAULT_LOG_PATH;
export function setLogPath(p) {
  LOG_PATH = p ? path.resolve(p) : DEFAULT_LOG_PATH;
}
export function getLogPath() {
  return LOG_PATH;
}
const SNAPSHOT_PATH = path.join(ROOT, 'data', 'r36-snapshot-backtest-2026-12-15.json.gz');

const PREREG = { doc: 'docs/r36-preregistration.md', commit: '8e5842b', errataCommit: 'a9f67b9', registeredAt: '2026-12-16' };

/** 2026-12-27(A3) — 그 달 국면이 없으면 '여름'으로 대신하지 않고 거부한다(원장에 빈 국면을 굳히지 않는다). */
function seasonOf(seasons, mk) {
  const s = seasons?.[mk];
  if (!s) throw new Error(`36R 국면 누락: ${mk} — macro.seasons 에 그 달 국면이 없다('여름'으로 대신하지 않는다)`);
  return s;
}

/* 36R 5자 만장일치 합의(r36-consensus.md, 2026-12-16) A~E·G항에 따른 기록 체계 보완(규칙·문턱 불변).
 *  - 스냅숏 SHA-256·builtAt·자동 수집 시각(UTC 선후관계)·코드 커밋·실행 설정 고정
 *  - 36/48/60개월 계속·종료 조건 사전 고정(+ 다중검정 자동 해결 보장 아님 명시)
 *  - 조기 중단 시 계좌별 상태·사유 동시 기록(한 계좌라도 해당 시 36R 섀도우 전체 즉시 중단, §8-5 그대로)
 *  - 보조 진단 지표 4종(절대 회전율·1%p 대비 상대 감축률·적립금 제외 편도 회전율·회전율 요인 분해) 산출 배선
 *  - 월별 원장(신호·체결·현금흐름·거래비용·세금·회전율·게이트 충족 여부)과 변경 이력(changeLog·원장 revisions) 축적
 */
const RECORD_SCHEMA = 'r36-shadow-record-v2 (2026-12-16 기록 체계 보완 — 규칙·문턱 불변)';
const SNAPSHOT_META = {
  file: 'data/r36-snapshot-backtest-2026-12-15.json.gz',
  sourceDataFile: 'data/backtest.json',
  builtAt: '2026-12-15T23:13:30.045Z',
  builtAtKst: '2026-12-16T08:13:30.045+09:00',
  sourceCommit: 'e36a693',
  /* 아래 두 해시는 실행 시 파일에서 직접 계산하고, 파일이 없을 때만 이 고정값을 쓴다. */
  fileSha256: '6566cf79f72c984364d0cbfcd2a8d82ca2f10ed9ff8bc72772a4c70853c67644',
  jsonSha256: '5d3de7aad433184171a6287f81a28c5b092756337cf0210c73a03a0764899349',
  note: '사전 등록 시점 데이터(커밋 e36a693 data/backtest.json)를 gzip으로 보존. fileSha256 = .json.gz 파일 자체의 SHA-256, jsonSha256 = 압축 해제한 JSON 바이트의 SHA-256(= r36-l0-band.json conditions.dataSource.sha256).',
};
const AUTO_COLLECT_META = {
  commit: 'a454486',
  builtAt: '2026-12-16T10:36:50.484Z',
  commitAt: '2026-12-16T10:40:02Z',
  note: '2026-12-16 10:36Z 자동 수집 — 과거 가격 일부를 1센트 단위로 수정한 라이브 데이터. 사전 등록 시점 스냅숏(2026-12-15T23:13:30.045Z) 이후에 수집됐고, 전진 섀도우 기록의 입력 data/backtest.json이 이 상태(builtAt 2026-12-16T10:36:50.484Z)에서 시작한다.',
};
const CODE_COMMITS = {
  preregistration: '8e5842b',
  preregistrationAuthoredAt: '2026-12-16T10:36:50Z',
  errata: 'a9f67b9',
  errataAuthoredAt: '2026-12-16T10:38:10Z',
  preregistrationCommittedAt: '2026-12-16T10:41:52Z',
  historicalReport: '6eb053b',
  historicalReportCommittedAt: '2026-12-16T10:43:27Z',
  dataFix: 'e36a693',
  dataFixCommittedAt: '2026-12-16T10:33:56Z',
  autoCollect: AUTO_COLLECT_META.commit,
  recordingSupplement: '이 기록 체계 보완 커밋(실행 시 changeLog의 codeCommit = git HEAD로 기록)',
};
const UTC_ORDER = [
  { at: '2026-12-15T23:13:30.045Z', kst: '2026-12-16T08:13:30.045+09:00', event: '사전 등록 시점 데이터 스냅숏 builtAt (data/backtest.json, 커밋 e36a693)' },
  { at: '2026-12-16T10:33:56Z', kst: '2026-12-16T19:33:56+09:00', event: '커밋 e36a693 — 야후 마지막 거래일 종가 null 보정' },
  { at: '2026-12-16T10:36:50Z', kst: '2026-12-16T19:36:50+09:00', event: '사전 등록 8e5842b 작성(author 시각)' },
  { at: '2026-12-16T10:36:50.484Z', kst: '2026-12-16T19:36:50.484+09:00', event: '자동 수집 a454486 builtAt (라이브 data/backtest.json, author 시각과 같은 초 단위 시각대)' },
  { at: '2026-12-16T10:38:10Z', kst: '2026-12-16T19:38:10+09:00', event: '부록 A 정정 a9f67b9 작성(author 시각)' },
  { at: '2026-12-16T10:40:02Z', kst: '2026-12-16T19:40:02+09:00', event: '자동 수집 a454486 커밋(github-actions[bot] — rebase로 사전 등록 커밋 뒤에 놓임)' },
  { at: '2026-12-16T10:41:52Z', kst: '2026-12-16T19:41:52+09:00', event: '사전 등록 8e5842b·부록 A 정정 a9f67b9 커밋(committer 시각, rebase 후)' },
  { at: '2026-12-16T10:43:27Z', kst: '2026-12-16T19:43:27+09:00', event: '역사 재확인 리포트·기록 기반 6eb053b 커밋' },
];

/* 36·48·60개월 계속·종료 조건 사전 고정(36R 5자 합의 D항). */
const DECISION_SCHEDULE = {
  source: 'docs/r36-preregistration.md §8-3·§8-4·§8-5 · 36R 5자 합의 D항',
  note: '정기 판정은 36/48/60개월 월말 관측 시점에만 한다. 24개월 시점은 조기 중단 점검·중간 진단(모니터링)만 하고 승격 판정을 하지 않는다. 최대 관측 60개월.',
  caveat: '36·48·60개월 각 시점의 계속·종료 조건을 미리 고정하는 것은 선택 편향을 줄이는 장치다. 반복 판정(36/48/60)에 따른 다중검정 문제까지 자동으로 해결한다는 보장은 하지 않는다.',
  checkpoints: [
    {
      month: 24,
      kind: 'interim_monitoring',
      promotionJudgment: false,
      onReach: '조기 중단 조건(6개월~ MDD / 12개월~ 누적 TWR) 점검과 중간 진단(Sortino·UPI 등)만 기록. 승격 판정 없음. 다음 월부터 섀도우 계속.',
      continueCondition: '조기 중단 조건 미해당이면 36개월 판정 시점까지 계속',
      terminateCondition: '없음(승격 판정 시점이 아님). 조기 중단 조건 해당 시에만 §8-5에 따라 즉시 실패 종료',
    },
    {
      month: 36,
      kind: 'regular_evaluation',
      promotionJudgment: true,
      continueCondition: '두 계좌 중 하나라도 G1~G6 미충족 → 승격 후보 아님. 종료 아님 · 48개월 판정 시점까지 계속(매월 조기 중단 점검 유지)',
      terminateCondition: '두 계좌 모두 G1~G6 동시 충족 → "승격 후보" 판정 · 섀도우 판정 종료(실전 변경 아님 — 37R 검수+사용자 확인). 조기 중단 조건 해당 시에는 시점과 무관하게 즉시 실패 종료(§8-5)',
    },
    {
      month: 48,
      kind: 'regular_evaluation',
      promotionJudgment: true,
      continueCondition: '두 계좌 중 하나라도 G1~G6 미충족 → 승격 후보 아님. 종료 아님 · 60개월 판정 시점까지 계속(매월 조기 중단 점검 유지)',
      terminateCondition: '두 계좌 모두 G1~G6 동시 충족 → "승격 후보" 판정 · 섀도우 판정 종료(실전 변경 아님). 조기 중단 조건 해당 시 즉시 실패 종료(§8-5)',
    },
    {
      month: 60,
      kind: 'final_evaluation',
      promotionJudgment: true,
      continueCondition: '없음 — 최대 관측 기간(60개월). 60개월 이후 계속 없음',
      terminateCondition: '두 계좌 모두 G1~G6 동시 충족 → "승격 후보" 판정 · 섀도우 종료. 하나라도 미충족 → "종결(실패) — 60개월 미달, 현행 L0 밴드 1%p 유지"',
    },
  ],
};

/* 보조 진단 지표 4종(참고 병기 — G4 50.0% 원기준 절대 거부권 게이트와 별개). */
const AUX_TURNOVER_META = {
  source: '36R 5자 합의 C항 · 36R 레코딩 보완',
  note: '보조 진단 지표(참고 병기)다. 승격 판정은 G4 50.0% 원기준(연 회전율 양방향 ≤ 50.0%, 절대 거부권)으로만 한다. 이 지표들은 판정·구제·재설계에 쓰지 않는다.',
  metrics: {
    absoluteTurnoverPct: '절대 회전율 — G4 원기준과 같은 연 회전율(양방향 %) = (매수+매도) ÷ 평균 월말 평가액 ÷ 연수 × 100. 납입 배분 매수 포함',
    relativeReductionVsBand1Pct: '1%p 대비 상대 감축률 = (회전율_1%p − 회전율_±5%p) ÷ 회전율_1%p × 100 (%)',
    contributionExcludedOneWayTurnoverPct: '적립금 제외 편도 회전율 = (총 거래금액 − 신규 적립금 우선 배분 매수금액) ÷ 평균 월말 평가액 ÷ 연수 × 100 ÷ 2',
    decomposition: {
      regimeTransitionPct: '국면 전환 필수 — 월말 판정에서 그 달 국면(macro.seasons[mk])이 직전 적용 국면과 달라 목표비중이 바뀌어 실행된 리밸런싱 거래(매도+매수+잔여현금 배분)의 연 회전율 %',
      bandDriftPct: '밴드 이탈 조정 — 국면이 그대로인 달에 밴드 이탈로 실행된 리밸런싱 거래의 연 회전율 %',
      contributionPct: '신규 적립금 우선 배분 — 매월 초 납입금의 deployCash 매수 거래의 연 회전율 %',
      sharePct: '세 요인의 구성비 = 각 요인 금액 ÷ 총 거래금액 × 100',
    },
  },
};
const BASELINE = '2026-12-15';
const ACCOUNTS = ['us-direct', 'us-isa'];
const BAND_CURRENT = 1;
const BAND_CHALLENGER = 5;
const COSTS = [10, 25, 50];
const BASE_COST = 10;
const CAP = { 'us-direct': 30, 'us-isa': 30 };
const DCA_AMOUNT = { 'us-direct': 1000, 'us-isa': 1000000 };
const ALLOWED_MDD = 30.0;
const MARGIN_PP = 0.25;
const TAIL_MARGIN_PP = 1.0;
const TURNOVER_CAP = 50.0;
const EARLY = { drawdownMinObs: 6, drawdownGapPp: 3.0, cumulativeMinObs: 12, cumulativeGapPp: 2.0 };
const SHADOW = { minObservationMonths: 36, evaluationMonths: [36, 48, 60], maxMonths: 60 };

const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
function daysBetween(a, b) {
  return (new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000;
}

function loadData() {
  return JSON.parse(fs.readFileSync(BT_PATH, 'utf8'));
}

let BT_CACHE = null;
function getBT() {
  if (!BT_CACHE) BT_CACHE = loadData();
  return BT_CACHE;
}

let SNAPSHOT_HASH_CACHE = null;
function snapshotHashes() {
  if (SNAPSHOT_HASH_CACHE) return SNAPSHOT_HASH_CACHE;
  try {
    const gz = fs.readFileSync(SNAPSHOT_PATH);
    const json = zlib.gunzipSync(gz);
    SNAPSHOT_HASH_CACHE = {
      fileSha256: crypto.createHash('sha256').update(gz).digest('hex'),
      jsonSha256: crypto.createHash('sha256').update(json).digest('hex'),
      fileBytes: gz.length,
      jsonBytes: json.length,
      computedFromFile: true,
    };
  } catch {
    SNAPSHOT_HASH_CACHE = {
      fileSha256: SNAPSHOT_META.fileSha256,
      jsonSha256: SNAPSHOT_META.jsonSha256,
      computedFromFile: false,
    };
  }
  return SNAPSHOT_HASH_CACHE;
}

function dataInputInfo(data) {
  let sha256 = null;
  try {
    sha256 = crypto.createHash('sha256').update(fs.readFileSync(BT_PATH)).digest('hex');
  } catch { /* ignore */ }
  return { file: 'data/backtest.json', sha256, builtAt: data?.meta?.builtAt ?? null };
}

function gitHead() {
  try {
    return execSync('git rev-parse HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return null;
  }
}

function runtimeInfo() {
  return { node: process.version, platform: process.platform, arch: process.arch };
}

/** 실행 환경·스냅숏 해시·커밋 — 월별 원장·변경 이력(changeLog)에 매번 기록한다. */
function runContext(data) {
  const h = snapshotHashes();
  return {
    at: new Date().toISOString(),
    snapshot: {
      file: SNAPSHOT_META.file,
      fileSha256: h.fileSha256,
      jsonSha256: h.jsonSha256,
      builtAt: SNAPSHOT_META.builtAt,
    },
    input: dataInputInfo(data),
    codeCommit: gitHead(),
    runtime: runtimeInfo(),
    preregistration: { commit: PREREG.commit, errataCommit: PREREG.errataCommit },
  };
}

function dataProvenance(data) {
  const h = snapshotHashes();
  return {
    snapshot: {
      file: SNAPSHOT_META.file,
      fileSha256: h.fileSha256,
      jsonSha256: h.jsonSha256,
      fileBytes: h.fileBytes ?? null,
      jsonBytes: h.jsonBytes ?? null,
      builtAt: SNAPSHOT_META.builtAt,
      builtAtKst: SNAPSHOT_META.builtAtKst,
      sourceDataFile: SNAPSHOT_META.sourceDataFile,
      sourceCommit: SNAPSHOT_META.sourceCommit,
      note: SNAPSHOT_META.note,
      role: '사전 등록 시점 데이터 고정 — 역사 재확인·패리티 재현 입력',
    },
    autoCollection: { ...AUTO_COLLECT_META, role: '사전 등록 이후 자동 수집된 라이브 데이터 이력(UTC 선후관계)' },
    liveData: { ...dataInputInfo(data), role: '전진 섀도우 기록 갱신 입력(실행 때마다 changeLog에 해시·builtAt 기록)' },
    codeCommits: CODE_COMMITS,
    utcOrder: UTC_ORDER,
    utcOrderNote: '모든 시각은 UTC(Z). 괄호 안 KST는 +09:00. 스냅숏 builtAt(12-15T23:13:30Z) → 데이터 수정 커밋 e36a693(12-16T10:33:56Z) → 사전 등록 8e5842b 작성·자동 수집 a454486 builtAt(10:36:50Z대, 같은 초) → 정정 a9f67b9 작성(10:38:10Z) → 자동 수집 a454486 커밋(10:40:02Z) → 사전 등록·정정 커밋(10:41:52Z, rebase 후) → 리포트 6eb053b 커밋(10:43:27Z).',
  };
}

function newTemplate(builtAt) {
  const created = new Date().toISOString();
  const data = { meta: { builtAt: builtAt || null } };
  return {
    kind: 'r36-shadow-log',
    version: 1,
    schemaRevision: RECORD_SCHEMA,
    createdAt: created,
    updatedAt: created,
    preregistration: PREREG,
    comparison: {
      current: 'L0 밴드 1%p (현행)',
      challenger: 'L0 밴드 ±5%p (도전)',
      sensitivityNotRecorded: '±7%p 는 선택 불가 민감도 — 섀도우 승격 기록에 쓰지 않는다',
    },
    baseline: { date: BASELINE, dataBuiltAt: builtAt || null, note: '사전 등록 커밋(8e5842b) 직전 마지막 데이터 관측. 섀도우 계산은 2026-12-16(다음 거래일)부터. 2026-12-31 월말(O0)이 앵커.' },
    dataProvenance: dataProvenance(data),
    execution: {
      script: 'tools/r36_shadow_log.mjs',
      engine: 'engine/backtest.js simulate() (L0 legacy-excel, C6 OFF, targetsTransform 없음)',
      reproduce: 'node tools/r36_shadow_log.mjs',
      status: 'node tools/r36_shadow_log.mjs --status',
      config: {
        strategy: 'L0 legacy-excel (macro.seasons + targetsBySeason, C6 OFF, cycleCap 30%)',
        mode: 'dca',
        accounts: ACCOUNTS,
        dcaAmount: DCA_AMOUNT,
        costBps: COSTS,
        baseCostBps: BASE_COST,
        cycleCapPct: CAP,
        taxRate: { 'us-direct': 0.22, 'us-isa': 0 },
        bandCurrentPp: BAND_CURRENT,
        bandChallengerPp: BAND_CHALLENGER,
        bandSensitivityNotRecordedPp: 7,
        startDate: '2026-12-16 (기준점 2026-12-15 다음 거래일)',
        baseline: BASELINE,
      },
    },
    parameters: {
      accounts: ACCOUNTS,
      currency: { 'us-direct': 'USD', 'us-isa': 'KRW' },
      taxRate: { 'us-direct': 0.22, 'us-isa': 0 },
      dcaAmount: DCA_AMOUNT,
      costBps: COSTS,
      baseCostBps: BASE_COST,
      cycleCapPct: CAP,
      mode: 'dca',
      strategy: 'L0 legacy-excel (macro.seasons + targetsBySeason, C6 OFF)',
    },
    thresholds: {
      source: 'docs/r36-preregistration.md §6-3·§8-4·§8-5',
      minObservationMonths: SHADOW.minObservationMonths,
      evaluationMonths: SHADOW.evaluationMonths,
      maxMonths: SHADOW.maxMonths,
      gates: {
        G1: 'DCA·10bp CAGR·XIRR ≥ 1%p − 0.25%p (각 계좌)',
        G2: '|MDD| ≤ 30.0% (각 계좌)',
        G3: 'Calmar(표시 3자리) ≥ 1%p Calmar (P3 게이트 유지·교체 금지)',
        G4: '연 회전율(양방향) ≤ 50.0%',
        G5: '25bp·50bp 각각 CAGR·XIRR ≥ 1%p',
        G6: '최악 롤링 3년(36개월 누적) ≥ 1%p − 1.0%p',
        diagnostics: 'Sortino·UPI·Sharpe·연변동성·최악 5년·최장 수중기간·회복 개월·거래 건수·실현세금 — 필수 병기(게이트 아님)',
      },
      decisionSchedule: DECISION_SCHEDULE,
      earlyStop: {
        drawdownMinObs: EARLY.drawdownMinObs,
        drawdownAbsolutePct: ALLOWED_MDD,
        drawdownGapPp: EARLY.drawdownGapPp,
        cumulativeMinObs: EARLY.cumulativeMinObs,
        cumulativeGapPp: EARLY.cumulativeGapPp,
        wholeShadowStop: '한 계좌라도 조기 중단 사유가 발생하면 36R 섀도우 전체를 즉시 중단하고 양 계좌 상태·사유를 함께 기록한다(사전 등록 §8-5 그대로).',
        perAccountPromotion: '계좌별 독립 승격 판정은 37R 별도 사전 등록·별도 전진 검증 전용이며 36R 섀도우·판정에는 적용하지 않는다(36R은 두 계좌 모두 G1~G6 충족 필요).',
        noiseCaveat: '12개월~ 누적 TWR(±5%p−1%p) ≤ −2.0%p 조건(c)은 단기 노이즈에 의한 중단 가능성도 함께 기록한다(규칙대로 즉시 중단, 기준 완화·재심사·기간 연장 없음).',
        note: '한 계좌라도 조건 해당 시 즉시 조기 중단(실패) → 현행 1%p 유지, 기준 완화·재심사·기간 연장 금지',
      },
      auxiliaryTurnoverDiagnostics: AUX_TURNOVER_META,
      combined: '두 계좌 모두 모든 게이트(G1~G6)를 동시에 충족해야 승격 후보. 한 계좌라도 미달이면 승격 후보 아님·개선 표현 금지·현행 1%p 유지. 승격 후보 판정도 실전 변경 아님(37R 검수+사용자 확인).',
      promotionMarginPp: MARGIN_PP,
      allowedMddPct: ALLOWED_MDD,
      turnoverCapPct: TURNOVER_CAP,
      tailMarginPp: TAIL_MARGIN_PP,
    },
    status: '관측 대기(기준점 2026-12-15, 사전 등록 이후 미관측 기간 데이터 없음)',
    observationCount: 0,
    anchor: null,
    scheduleState: null,
    observations: [],
    evaluations: [],
    earlyStop: null,
    final: null,
    /* 월별 원장 — 관측이 기록될 때마다 신호·체결(부분월 미체결 포함)·현금흐름·거래비용·세금·회전율·게이트 충족 여부를 남긴다. */
    ledger: [],
    /* 변경 이력(append-only) — 관측 추가·평가·조기 중단·데이터 갱신 때 실행 환경·스냅숏 SHA-256·커밋을 기록한다. */
    changeLog: [],
  };
}

function accountFor(id, costBps, data) {
  const A = data.accounts[id];
  return {
    id,
    keys: A.keys,
    roles: resolveRoles(A).roles,
    targetsBySeason: A.targetsBySeason,
    costBps,
    taxRate: A.taxRate,
    lotSize: A.lotSize,
    annualCap: A.annualCap,
    currency: A.currency,
    limits: { cycleCap: CAP[id] },
  };
}

function irrRaw(flows, finalValue, endDate) {
  if (!flows || flows.length === 0) return null;
  const t0 = flows[0].date;
  const series = flows
    .filter((f) => f.amount > 1e-9)
    .map((f) => ({ t: daysBetween(t0, f.date) / 365.25, amount: -f.amount }));
  if (!series.length) return null;
  const endT = daysBetween(t0, endDate) / 365.25;
  series.push({ t: Math.max(endT, 1 / 365.25), amount: finalValue });
  const npv = (r) => series.reduce((s, f) => s + f.amount / (1 + r) ** f.t, 0);
  let lo = -0.9999;
  let hi = 2.0;
  if (npv(lo) * npv(hi) > 0) return (npv(lo) > 0 ? lo : hi) * 100;
  for (let n = 0; n < 200; n += 1) {
    const mid = (lo + hi) / 2;
    if (npv(lo) * npv(mid) <= 0) hi = mid;
    else lo = mid;
  }
  return ((lo + hi) / 2) * 100;
}

/**
 * 회전율 요인 분해용 보조 재시뮬레이션(engine/backtest.js simulate()와 같은 규칙·같은 호출을 그대로 재현).
 *  - 신규 적립금 우선 배분(deployCash) 매수 → contribution
 *  - 월말 판정에서 그 달 국면이 직전 적용 국면과 달라 목표비중이 바뀐 리밸런싱 → regimeTransition
 *  - 국면이 그대로인 달에 밴드 이탈로 실행된 리밸런싱 → bandDrift
 *  - 엔진은 집계 회전율만 반환하므로, 여기서 요인별로 나눠 합계가 엔진 반환값(turnover)·거래 건수(trades)와
 *    일치하는지 검증한다(불일치 시 오류로 실행 중단).
 *  - 보조 진단 전용: G4 원기준 판정·실전 계산에는 쓰지 않는다.
 */
function simulateTurnoverAudit(id, bandPp, costBps, startDate, endDate, engineSim = null, data = getBT()) {
  const A = data.accounts[id];
  const acc = accountFor(id, costBps, data);
  const dates = A.dates;
  const prices = A.prices;
  const seasons = data.macro.seasons;
  const amount = DCA_AMOUNT[id];
  const keys = acc.keys;
  const costRate = costBps / 10000;
  const taxRate = acc.taxRate ?? 0;
  const lotSize = acc.lotSize > 0 ? acc.lotSize : 0;
  const annualCap = acc.annualCap ?? null;
  const cycleCapPct = CAP[id];

  const applyCycleCap = (targets) => {
    if (cycleCapPct == null) return targets;
    return enforceCycleCap(targets, { roles: acc.roles || {}, capPct: Number(cycleCapPct) }).targets;
  };
  const targetsForMonth = (mk) => {
    /* 2026-12-27(A3) — 빈 국면을 '여름'으로 대신하지 않는다(audit 계산도 같은 규칙). */
    const season = seasonOf(seasons, mk);
    const t = acc.targetsBySeason?.[season];
    if (!t) throw new Error(`36R 회전율 감사: ${mk} 국면 '${season}' 의 목표비중이 없다`);
    return t;
  };
  const resolveTargets = (mk) => applyCycleCap(targetsForMonth(mk));

  let i0 = dates.findIndex((d) => d >= startDate);
  if (i0 < 0) i0 = dates.length - 1;
  let i1 = dates.length - 1;
  while (i1 > i0 && dates[i1] > endDate) i1 -= 1;

  const shares = Object.fromEntries(keys.map((k) => [k, 0]));
  const avgCost = Object.fromEntries(keys.map((k) => [k, 0]));
  const contributedByYear = {};
  let cash = 0;
  let pendingTarget = null;
  let pendingFactor = 'bandDrift';
  let lastSeason = null;
  let trades = 0;
  let totalTurnover = 0;
  const buckets = { regimeTransition: 0, bandDrift: 0, contribution: 0 };

  const priceAt = (k, i) => Number(prices[k]?.[i]) || 0;
  const portfolioValue = (i) => {
    let v = cash;
    for (const k of keys) v += shares[k] * priceAt(k, i);
    return v;
  };

  const rebalance = (i, targets) => {
    const bucket = pendingFactor;
    const totalValue = portfolioValue(i);
    if (totalValue <= 0) return;
    const targetValue = {};
    for (const k of keys) targetValue[k] = (totalValue * (targets[k] || 0)) / 100;
    const sells = [];
    const buys = [];
    for (const k of keys) {
      const cur = shares[k] * priceAt(k, i);
      const diff = targetValue[k] - cur;
      if (Math.abs(diff) < (bandPp / 100) * totalValue) continue;
      if (diff < 0) sells.push({ k, diff });
      else buys.push({ k, diff });
    }
    for (const s of sells) {
      const price = priceAt(s.k, i);
      if (!(price > 0)) continue;
      const unit = lotSize > 0 ? lotSize : 1e-4;
      let qty = lotSize > 0 ? Math.floor(Math.abs(s.diff) / price / unit) * unit : Math.abs(s.diff) / price;
      qty = Math.min(shares[s.k], round(qty, 4));
      if (qty <= 1e-9) continue;
      const proceeds = qty * price;
      const gain = proceeds - qty * avgCost[s.k];
      const tax = gain > 0 ? gain * taxRate : 0;
      shares[s.k] = round(shares[s.k] - qty, 4);
      cash += proceeds - proceeds * costRate - tax;
      totalTurnover += proceeds;
      buckets[bucket] += proceeds;
      trades += 1;
    }
    for (const b of buys) {
      const price = priceAt(b.k, i);
      if (!(price > 0)) continue;
      const unit = lotSize > 0 ? lotSize : 1e-4;
      const affordableCash = cash / (1 + costRate);
      const want = Math.min(b.diff, affordableCash);
      if (want <= 0) continue;
      let qty = lotSize > 0 ? Math.floor(want / price / unit) * unit : want / price;
      qty = round(qty, 4);
      if (qty <= 1e-9) continue;
      const cost = qty * price;
      const fee = cost * costRate;
      if (cost + fee > cash + 1e-9) continue;
      const prevCost = shares[b.k] * avgCost[b.k];
      shares[b.k] = round(shares[b.k] + qty, 4);
      avgCost[b.k] = (prevCost + cost) / shares[b.k];
      cash -= cost + fee;
      totalTurnover += cost;
      buckets[bucket] += cost;
      trades += 1;
    }
    for (let n = 0; n < 50; n += 1) {
      let bestK = null;
      let bestGap = 0;
      const tv = portfolioValue(i);
      for (const k of keys) {
        const gap = (tv * (targets[k] || 0)) / 100 - shares[k] * priceAt(k, i);
        if (gap > bestGap) {
          bestGap = gap;
          bestK = k;
        }
      }
      if (!bestK) break;
      const price = priceAt(bestK, i);
      const unit = lotSize > 0 ? lotSize : 1e-4;
      const cost = price * unit;
      if (!(price > 0) || cost <= 0 || cost * (1 + costRate) > cash) break;
      const prevCost = shares[bestK] * avgCost[bestK];
      shares[bestK] = round(shares[bestK] + unit, 4);
      avgCost[bestK] = (prevCost + cost) / shares[bestK];
      cash -= cost * (1 + costRate);
      totalTurnover += cost;
      buckets[bucket] += cost;
      trades += 1;
    }
  };

  const deployCash = (i, targets) => {
    if (cash <= 0) return;
    const rows = keys.map((k) => ({
      etf: k,
      price: priceAt(k, i),
      currentValue: shares[k] * priceAt(k, i),
      targetPct: targets[k] || 0,
    }));
    const plan = planContribution({ rows, amount: cash / (1 + costRate), lotSize });
    for (const b of plan.buys) {
      const cost = b.qty * b.price;
      const fee = cost * costRate;
      if (cost + fee > cash + 1e-9) continue;
      const prevCost = shares[b.etf] * avgCost[b.etf];
      shares[b.etf] = round(shares[b.etf] + b.qty, 4);
      avgCost[b.etf] = (prevCost + cost) / shares[b.etf];
      cash -= cost + fee;
      totalTurnover += cost;
      buckets.contribution += cost;
      trades += 1;
    }
  };

  for (let i = i0; i <= i1; i += 1) {
    const date = dates[i];
    const mk = date.slice(0, 7);
    const prevMk = i > i0 ? dates[i - 1].slice(0, 7) : null;
    const nextMk = i < i1 ? dates[i + 1].slice(0, 7) : null;
    const firstOfMonth = prevMk !== mk;
    const lastOfMonth = nextMk !== mk;

    if (pendingTarget) {
      rebalance(i, pendingTarget);
      pendingTarget = null;
    }

    if (firstOfMonth) {
      let add = amount;
      if (annualCap) {
        const y = Number(date.slice(0, 4));
        const used = contributedByYear[y] || 0;
        add = Math.max(0, Math.min(amount, annualCap - used));
      }
      if (add > 0) {
        contributedByYear[Number(date.slice(0, 4))] = (contributedByYear[Number(date.slice(0, 4))] || 0) + add;
        cash += add;
        deployCash(i, resolveTargets(mk));
        if (lastSeason == null) lastSeason = seasonOf(seasons, mk);
      }
    }

    if (lastOfMonth) {
      const seasonNow = seasonOf(seasons, mk);
      pendingTarget = resolveTargets(mk);
      pendingFactor = lastSeason != null && lastSeason !== seasonNow ? 'regimeTransition' : 'bandDrift';
      lastSeason = seasonNow;
    }
  }

  const totalRounded = round(totalTurnover, 2);
  if (engineSim) {
    const engineTurnover = Number(engineSim.turnover) || 0;
    if (Math.abs(totalRounded - engineTurnover) > 0.02 || trades !== engineSim.trades) {
      throw new Error(`회전율 요인 분해 불일치(${id}, band ${bandPp}%p, ${costBps}bp): audit total ${totalRounded}/trades ${trades} ≠ engine ${engineTurnover}/${engineSim.trades}`);
    }
  }
  return {
    buckets,
    total: totalTurnover,
    totalRounded,
    trades,
    reconciledWithEngine: Boolean(engineSim),
  };
}

/** 섀도우 시작(2026-12-16) 이후 ~ 관측일(obsDate)까지의 지표. */
function shadowMetrics(id, bandPp, costBps, obsDate, startDate, data = getBT()) {
  const A = data.accounts[id];
  const acc = accountFor(id, costBps, data);
  const sim = simulate({
    dates: A.dates,
    prices: A.prices,
    account: acc,
    seasons: data.macro.seasons,
    config: {
      mode: 'dca',
      amount: DCA_AMOUNT[id],
      start: startDate,
      end: obsDate,
      bandPp,
      pause: { enabled: false, triggerDrawdownPct: 15, durationMonths: 12 },
      withStarts: false,
      cycleCapPct: CAP[id],
    },
  });
  const monthly = sim.monthly;
  const m0 = monthly[0];
  const m1 = monthly[monthly.length - 1];
  const intervals = monthly.length - 1; // O0 → O1 … 월간 수익률 구간 수
  const days = Math.max(daysBetween(m0.date, m1.date), 1e-9);
  let cagrRaw = null;
  if (intervals >= 1 && m0.unitValue > 0) {
    const yrs = Math.max(days / 365.25, 1 / 365.25);
    cagrRaw = ((m1.unitValue / m0.unitValue) ** (1 / yrs) - 1) * 100;
  }
  const cagr = round(cagrRaw, 2);
  const xirrRaw = irrRaw(sim.cashFlows, sim.value, sim.end);
  const xirr = round(xirrRaw, 2);

  /* MDD — 엔진 maxDrawdown(일별 단위가치, 시작~관측일) 소수 1자리 */
  const mdd = sim.mdd?.pct ?? null;
  const calmar = cagr != null && mdd ? round(cagr / Math.abs(mdd), 3) : null;

  /* Sortino — MAR 0, 전체 N개월 목표 하방편차 */
  const rets = [];
  for (let i = 1; i < monthly.length; i += 1) {
    const a = monthly[i - 1].unitValue;
    const b = monthly[i].unitValue;
    if (a > 0) rets.push(b / a - 1);
  }
  let sortino = null;
  let downsideDeviation = null;
  if (rets.length >= 2) {
    let sq = 0;
    for (const r of rets) {
      const neg = Math.min(0, r);
      sq += neg * neg;
    }
    downsideDeviation = Math.sqrt(sq / rets.length) * Math.sqrt(12) * 100;
    if (cagrRaw != null && downsideDeviation > 0) sortino = cagrRaw / downsideDeviation;
  }

  /* UPI — 일별 단위가치 Ulcer Index */
  let ulcerIndex = null;
  let upi = null;
  if (sim.dailyUnit && sim.dailyUnit.length) {
    let peak = sim.dailyUnit[0];
    let sq = 0;
    for (let i = 0; i < sim.dailyUnit.length; i += 1) {
      if (sim.dailyUnit[i] > peak) peak = sim.dailyUnit[i];
      const ddPct = peak > 0 ? (sim.dailyUnit[i] / peak - 1) * 100 : 0;
      sq += ddPct * ddPct;
    }
    ulcerIndex = Math.sqrt(sq / sim.dailyUnit.length);
    if (cagrRaw != null && ulcerIndex > 0) upi = cagrRaw / ulcerIndex;
  }

  /* 최악 롤링 3년(36개월 누적) — 36개 구간 이상일 때만 */
  let worst3y = null;
  if (monthly.length >= 37) {
    for (let i = 36; i < monthly.length; i += 1) {
      const a = monthly[i - 36].unitValue;
      const b = monthly[i].unitValue;
      if (!(a > 0)) continue;
      const r = (b / a - 1) * 100;
      if (worst3y == null || r < worst3y) worst3y = r;
    }
  }

  /* 회전율(양방향, 연환산) — 35R 정의 */
  const meanValue = monthly.reduce((s, m) => s + (m.value || 0), 0) / Math.max(1, monthly.length);
  const turnoverRaw = (sim.turnover / Math.max(1, meanValue) / Math.max(0.5, sim.years)) * 100;

  /* 보조 진단 지표 4종(참고 병기) — G4 50.0% 원기준 절대 거부권 게이트와 별개.
   *  ① 절대 회전율(=turnoverRaw) ② 1%p 대비 상대 감축률(관측 행에서 두 밴드 비교로 산출)
   *  ③ 적립금 제외 편도 회전율 ④ 회전율 요인 분해(국면 전환 필수 / 밴드 이탈 조정 / 신규 적립금 우선 배분) */
  const audit = simulateTurnoverAudit(id, bandPp, costBps, startDate, obsDate, sim, data);
  const divisor = Math.max(1, meanValue) * Math.max(0.5, sim.years);
  const pctOf = (amt) => (amt / divisor) * 100;
  const contributionExcludedOneWayRaw = pctOf(audit.total - audit.buckets.contribution) / 2;
  const shareOf = (amt) => (audit.total > 0 ? (amt / audit.total) * 100 : 0);
  const auxTurnover = {
    note: AUX_TURNOVER_META.note,
    absoluteTurnoverPct: round(turnoverRaw, 1),
    contributionExcludedOneWayTurnoverPct: round(contributionExcludedOneWayRaw, 1),
    decomposition: {
      regimeTransitionPct: round(pctOf(audit.buckets.regimeTransition), 1),
      bandDriftPct: round(pctOf(audit.buckets.bandDrift), 1),
      contributionPct: round(pctOf(audit.buckets.contribution), 1),
      sharePct: {
        regimeTransition: round(shareOf(audit.buckets.regimeTransition), 1),
        bandDrift: round(shareOf(audit.buckets.bandDrift), 1),
        contribution: round(shareOf(audit.buckets.contribution), 1),
      },
      totalPct: round(pctOf(audit.total), 1),
    },
    amounts: {
      regimeTransition: round(audit.buckets.regimeTransition, 2),
      bandDrift: round(audit.buckets.bandDrift, 2),
      contribution: round(audit.buckets.contribution, 2),
      total: round(audit.total, 2),
      meanValue: round(meanValue, 2),
      years: sim.years,
    },
    reconciledWithEngine: { engineTurnover: sim.turnover, auditTotal: audit.totalRounded, engineTrades: sim.trades, auditTrades: audit.trades },
    raw: { contributionExcludedOneWayTurnoverPct: contributionExcludedOneWayRaw, ...audit.buckets },
  };

  const cumulativeTwrPct = intervals >= 1 && m0.unitValue > 0 ? (m1.unitValue / m0.unitValue - 1) * 100 : 0;
  return {
    /* v34 P0-2 — 직전 확정 월 상태(보유·현금·세무 원가·누적 성과·현금흐름)를 관측에 남긴다. */
    state: sim.finalState ?? null,
    bandPp,
    costBps,
    observationDate: obsDate,
    window: { from: m0.date, to: m1.date },
    intervals,
    unitValueLast: m1.unitValue,
    cumulativeTwrPct: round(cumulativeTwrPct, 4),
    cagr,
    xirr,
    mdd,
    mddPeak: sim.mdd?.peakDate ?? null,
    mddTrough: sim.mdd?.troughDate ?? null,
    calmar,
    sortino: round(sortino, 3),
    upi: round(upi, 3),
    ulcerIndex: round(ulcerIndex, 2),
    downsideDeviation: round(downsideDeviation, 4),
    worst3y: round(worst3y, 1),
    turnover: round(turnoverRaw, 1),
    auxiliaryTurnover: auxTurnover,
    value: round(sim.value, 0),
    contributed: round(sim.contributed, 0),
    trades: sim.trades,
    realizedTax: round(sim.realizedTax, 0),
    raw: { cagr: cagrRaw, xirr: xirrRaw, mdd, calmar: cagrRaw != null && mdd ? cagrRaw / Math.abs(mdd) : null, sortino, upi, turnover: turnoverRaw, cumulativeTwrPct },
  };
}

/** 관측 행 하나 계산: 두 계좌 × 두 규칙(10bp) + 25/50bp 는 평가 시점에만. */
/**
 * v34 P0-2 — 직전 확정 상태에서 다음 구간만 진행한다(엔진 상태 스텝).
 *  - 지표(성과 시계열)는 동결 입력 재생으로 계산하지만, 보유·현금·세무 원가·단위가치는
 *    **직전 확정 상태에서 새 구간만** 진행해 얻는다. 두 경로의 상태가 어긋나면 기록을 막는다(패리티 가드).
 */
function stepStateFromPrev({ id, bandPp, costBps, obsDate, prevState }) {
  const data = getBT();
  const A = data.accounts[id];
  const acc = accountFor(id, costBps, data);
  const start = A.dates.find((d) => d > prevState.asOf);
  if (!start) return { ok: false, reason: `직전 확정(${prevState.asOf}) 이후 거래일이 없다` };
  const sim = simulate({
    dates: A.dates,
    prices: A.prices,
    account: acc,
    seasons: data.macro.seasons,
    config: {
      mode: 'dca',
      amount: DCA_AMOUNT[id],
      start,
      end: obsDate,
      bandPp,
      pause: { enabled: false, triggerDrawdownPct: 15, durationMonths: 12 },
      withStarts: false,
      cycleCapPct: CAP[id],
      initialState: prevState,
    },
  });
  return { ok: true, state: sim.finalState, start };
}

function sortedJson(v) {
  if (Array.isArray(v)) return JSON.stringify(v.map((x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x)));
  if (v && typeof v === 'object') return JSON.stringify(Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])));
  return JSON.stringify(v ?? null);
}

export function stateParity(a, b) {
  if (!a || !b) return { ok: false, reason: '상태 없음' };
  const diffs = [];
  const numDiff = (x, y, tol, name) => {
    if (!Number.isFinite(Number(x)) || !Number.isFinite(Number(y)) || Math.abs(Number(x) - Number(y)) > tol) diffs.push(`${name} ${x} ≠ ${y}`);
  };
  if (a.asOf !== b.asOf) diffs.push(`asOf ${a.asOf} ≠ ${b.asOf}`);
  numDiff(a.unitValue, b.unitValue, 1e-6, 'unitValue');
  numDiff(a.unitValueRaw ?? a.unitValue, b.unitValueRaw ?? b.unitValue, 1e-9, 'unitValueRaw');
  numDiff(a.peakUnit, b.peakUnit, 1e-9, 'peakUnit');
  numDiff(a.cash, b.cash, 1e-4, 'cash');
  numDiff(a.units, b.units, 1e-9, 'units');
  numDiff(a.contributed, b.contributed, 1e-4, 'contributed');
  numDiff(a.turnover, b.turnover, 1e-6, 'turnover');
  numDiff(a.trades, b.trades, 1e-9, 'trades');
  numDiff(a.realizedTax, b.realizedTax, 1e-6, 'realizedTax');
  for (const k of new Set([...Object.keys(a.shares ?? {}), ...Object.keys(b.shares ?? {})])) {
    numDiff(a.shares?.[k], b.shares?.[k], 1e-6, `shares.${k}`);
    numDiff(a.avgCost?.[k], b.avgCost?.[k], 1e-6, `avgCost.${k}`);
  }
  if (sortedJson(a.pendingTarget ?? null) !== sortedJson(b.pendingTarget ?? null)) diffs.push('pendingTarget 다름(미체결 주문)');
  if (sortedJson(a.contributedByYear ?? {}) !== sortedJson(b.contributedByYear ?? {})) diffs.push('contributedByYear 다름');
  if (JSON.stringify(a.cashFlows ?? []) !== JSON.stringify(b.cashFlows ?? [])) diffs.push(`cashFlows 다름(${(a.cashFlows ?? []).length} vs ${(b.cashFlows ?? []).length})`);
  /* firstMonth 는 구간 시작 월 메타데이터라 상태 스텝(새 구간)과 전체 재생(첫 달)에서 다르다 — 상태 값이 아니므로 대조 제외. */
  return { ok: diffs.length === 0, diffs: diffs.slice(0, 12) };
}

function buildObservation(log, data, obsDate, observationNo, startDate, isEvaluation) {
  /* 지표·상태 계산은 getBT() 를 읽는다. 넘겨받은 자료를 쓰지 않으면 고정본을 넣어도 조용히 라이브 파일로 계산된다. */
  if (data?.accounts) BT_CACHE = data;
  const row = { observation: observationNo, date: obsDate, month: obsDate.slice(0, 7), isAnchor: observationNo === 0, accounts: {} };
  const prevObs = (log?.observations || []).filter((o) => !o.held).at(-1) ?? null;
  for (const id of ACCOUNTS) {
    const metrics = {};
    for (const cost of isEvaluation ? COSTS : [BASE_COST]) {
      metrics[`band1_${cost}bp`] = shadowMetrics(id, BAND_CURRENT, cost, obsDate, startDate, data);
      metrics[`band5_${cost}bp`] = shadowMetrics(id, BAND_CHALLENGER, cost, obsDate, startDate, data);
    }
    const m1 = metrics[`band1_${BASE_COST}bp`];
    const m5 = metrics[`band5_${BASE_COST}bp`];
    row.accounts[id] = {
      band1: m1,
      band5: m5,
      diff: {
        cagrPp: round((m5.cagr ?? 0) - (m1.cagr ?? 0), 2),
        xirrPp: round((m5.xirr ?? 0) - (m1.xirr ?? 0), 2),
        mddPp: round((m5.mdd ?? 0) - (m1.mdd ?? 0), 2),
        calmar: round((m5.calmar ?? 0) - (m1.calmar ?? 0), 3),
        turnoverPp: round((m5.turnover ?? 0) - (m1.turnover ?? 0), 1),
        sortino: round((m5.sortino ?? 0) - (m1.sortino ?? 0), 3),
        upi: round((m5.upi ?? 0) - (m1.upi ?? 0), 3),
        cumulativeTwrGapPp: round((m5.cumulativeTwrPct ?? 0) - (m1.cumulativeTwrPct ?? 0), 4),
      },
      costStress: isEvaluation
        ? {
            '25bp': { band1: metrics[`band1_25bp`], band5: metrics[`band5_25bp`] },
            '50bp': { band1: metrics[`band1_50bp`], band5: metrics[`band5_50bp`] },
          }
        : undefined,
    };
    /* 보조 진단 지표 4종(참고 병기) — G4 50.0% 원기준 판정과 별개.
     *  ① 절대 회전율 ② 1%p 대비 상대 감축률 ③ 적립금 제외 편도 회전율 ④ 회전율 요인 분해 */
    const relReduction = m1.raw.turnover > 0 ? ((m1.raw.turnover - m5.raw.turnover) / m1.raw.turnover) * 100 : null;
    const auxPack = (m) => (m.auxiliaryTurnover
      ? {
          absoluteTurnoverPct: m.turnover,
          contributionExcludedOneWayTurnoverPct: m.auxiliaryTurnover.contributionExcludedOneWayTurnoverPct,
          decomposition: m.auxiliaryTurnover.decomposition,
        }
      : null);
    row.accounts[id].auxTurnover = {
      note: AUX_TURNOVER_META.note,
      absoluteTurnoverPct: m5.turnover,
      relativeReductionVsBand1Pct: round(relReduction, 1),
      contributionExcludedOneWayTurnoverPct: m5.auxiliaryTurnover?.contributionExcludedOneWayTurnoverPct ?? null,
      decomposition: m5.auxiliaryTurnover?.decomposition ?? null,
      band5: auxPack(m5),
      band1: auxPack(m1),
    };
    /* 상태는 지표 객체에서 분리해 관측 행의 state 에만 남긴다(원장 비대화 방지). */
    const state1 = m1.state ?? null;
    const state5 = m5.state ?? null;
    for (const m of Object.values(metrics)) {
      if (!m || typeof m !== 'object') continue;
      if ('state' in m) delete m.state;
    }
    const prevState = prevObs?.accounts?.[id]?.state?.band1 ?? null;
    const prevState5 = prevObs?.accounts?.[id]?.state?.band5 ?? null;
    let incremental = { mode: prevState ? 'state_step' : 'anchor_full_run', ok: true };
    if (prevState && state1) {
      const step = stepStateFromPrev({ id, bandPp: BAND_CURRENT, costBps: BASE_COST, obsDate, prevState });
      const parity = step.ok ? stateParity(state1, step.state) : { ok: false, diffs: [step.reason] };
      /* 36R ±5%p 챌린저 밴드도 직전 확정 상태에서 한 구간 진행해 전체 재생과 대조한다. */
      let parity5 = { ok: true, diffs: [], start: null };
      if (prevState5 && state5) {
        const step5 = stepStateFromPrev({ id, bandPp: BAND_CHALLENGER, costBps: BASE_COST, obsDate, prevState: prevState5 });
        parity5 = step5.ok ? { ...stateParity(state5, step5.state), start: step5.start } : { ok: false, diffs: [step5.reason], start: null };
      }
      incremental = {
        mode: 'state_step',
        from: prevState.asOf,
        start: step.start ?? null,
        parity: parity.ok ? 'identical' : 'mismatch',
        diffs: parity.diffs ?? [],
        bands: {
          band1Pp: { parity: parity.ok ? 'identical' : 'mismatch', diffs: parity.diffs ?? [] },
          band5Pp: { parity: parity5.ok ? 'identical' : 'mismatch', diffs: parity5.diffs ?? [] },
        },
      };
      if (!parity.ok || !parity5.ok) {
        throw new Error(`상태 패리티 실패(${id} ${obsDate}): 직전 확정 상태에서 한 구간 진행한 결과와 동결 입력 재생 결과가 다르다 — ${JSON.stringify([...(parity.diffs ?? []), ...(parity5.diffs ?? [])].slice(0, 12))}`);
      }
    }
    row.accounts[id].state = { band1: state1, band5: state5, incremental };
  }
  return row;
}

/** 조기 중단 조건 점검 (§8-5). 관측 k(앵커 O0=0, 월간 구간 수) 기준. */
function checkEarlyStop(row, k) {
  const triggers = [];
  if (k >= EARLY.drawdownMinObs) {
    for (const id of ACCOUNTS) {
      const a = row.accounts[id];
      const m5 = Math.abs(a.band5.mdd ?? 0);
      const m1 = Math.abs(a.band1.mdd ?? 0);
      if (m5 > ALLOWED_MDD + 1e-9) {
        triggers.push({ code: 'a', account: id, reason: `절대 낙폭 한도 위반 |MDD(±5%p)| ${m5}% > ${ALLOWED_MDD}%`, value: m5, threshold: ALLOWED_MDD });
      }
      if (m5 - m1 >= EARLY.drawdownGapPp - 1e-9) {
        triggers.push({ code: 'b', account: id, reason: `낙폭 악화 |MDD(±5%p)|−|MDD(1%p)| = ${round(m5 - m1, 1)}%p ≥ ${EARLY.drawdownGapPp}%p`, value: round(m5 - m1, 2), threshold: EARLY.drawdownGapPp });
      }
    }
  }
  if (k >= EARLY.cumulativeMinObs) {
    for (const id of ACCOUNTS) {
      const a = row.accounts[id];
      const gap = (a.band5.cumulativeTwrPct ?? 0) - (a.band1.cumulativeTwrPct ?? 0);
      if (gap <= -EARLY.cumulativeGapPp + 1e-9) {
        triggers.push({ code: 'c', account: id, reason: `누적 성과 이탈 ±5%p−1%p = ${round(gap, 2)}%p ≤ −${EARLY.cumulativeGapPp}%p`, value: round(gap, 4), threshold: -EARLY.cumulativeGapPp });
      }
    }
  }
  return triggers;
}

/** 승격 게이트 G1~G6 (§8-4). 두 계좌 각각, 모든 게이트 동시 충족만 승격 후보. */
function evaluateGates(row) {
  const eps = 1e-9;
  const accounts = {};
  for (const id of ACCOUNTS) {
    const a = row.accounts[id];
    const b1 = a.band1;
    const b5 = a.band5;
    const c25_1 = a.costStress['25bp'].band1;
    const c25_5 = a.costStress['25bp'].band5;
    const c50_1 = a.costStress['50bp'].band1;
    const c50_5 = a.costStress['50bp'].band5;
    const gates = [];
    gates.push({ id: 'G1', pass: b5.cagr != null && b1.cagr != null && b5.cagr >= b1.cagr - MARGIN_PP - eps && b5.xirr != null && b1.xirr != null && b5.xirr >= b1.xirr - MARGIN_PP - eps, cagrDiff: round((b5.cagr ?? 0) - (b1.cagr ?? 0), 2), xirrDiff: round((b5.xirr ?? 0) - (b1.xirr ?? 0), 2) });
    gates.push({ id: 'G2', pass: Math.abs(b5.mdd ?? 0) <= ALLOWED_MDD + eps, mdd: b5.mdd });
    gates.push({ id: 'G3', pass: b5.calmar != null && b1.calmar != null && b5.calmar >= b1.calmar - eps, cand: b5.calmar, base: b1.calmar });
    gates.push({ id: 'G4', pass: b5.turnover != null && b5.turnover <= TURNOVER_CAP + eps, turnover: b5.turnover });
    gates.push({
      id: 'G5',
      pass: c25_5.cagr >= c25_1.cagr - eps && c25_5.xirr >= c25_1.xirr - eps && c50_5.cagr >= c50_1.cagr - eps && c50_5.xirr >= c50_1.xirr - eps,
      at25: { cagrDiff: round(c25_5.cagr - c25_1.cagr, 2), xirrDiff: round(c25_5.xirr - c25_1.xirr, 2) },
      at50: { cagrDiff: round(c50_5.cagr - c50_1.cagr, 2), xirrDiff: round(c50_5.xirr - c50_1.xirr, 2) },
    });
    gates.push({ id: 'G6', pass: b5.worst3y != null && b1.worst3y != null && b5.worst3y >= b1.worst3y - TAIL_MARGIN_PP - eps, cand: b5.worst3y, base: b1.worst3y });
    accounts[id] = { gates, failed: gates.filter((g) => !g.pass).map((g) => g.id), passAll: gates.every((g) => g.pass) };
  }
  const passed = ACCOUNTS.every((id) => accounts[id].passAll);
  return { accounts, allAccountsPass: passed };
}

/** 36·48·60개월 계속·종료 조건(사전 고정)에 따른 판정 결과. */
function decisionFor(k, allAccountsPass) {
  const cp = DECISION_SCHEDULE.checkpoints.find((c) => c.month === k) || null;
  if (!cp) {
    return { observation: k, checkpoint: k, kind: 'not_scheduled', promotionJudgment: false, decision: 'none', note: '정기 판정 시점(24/36/48/60개월) 아님' };
  }
  if (cp.kind === 'interim_monitoring') {
    return { observation: k, checkpoint: k, kind: cp.kind, promotionJudgment: false, decision: 'continue', appliedRule: cp.onReach };
  }
  if (allAccountsPass) {
    return { observation: k, checkpoint: k, kind: cp.kind, promotionJudgment: true, decision: 'terminate_promotion_candidate', appliedRule: cp.terminateCondition };
  }
  if (k >= SHADOW.maxMonths) {
    return { observation: k, checkpoint: k, kind: cp.kind, promotionJudgment: true, decision: 'terminate_failed_max_months', appliedRule: cp.terminateCondition };
  }
  return { observation: k, checkpoint: k, kind: cp.kind, promotionJudgment: true, decision: 'continue', appliedRule: cp.continueCondition, nextCheckpoint: SHADOW.evaluationMonths.find((m) => m > k) ?? null };
}

/**
 * 조기 중단 점검 상세 기록(§8-5 그대로) — 한 계좌라도 사유 해당 시 36R 섀도우 전체 즉시 중단,
 * 양 계좌 상태·사유를 함께 남긴다. 12개월 TWR ≤ −2.0%p(c)는 노이즈 중단 가능성도 함께 기록.
 * 계좌별 독립 승격 판정은 37R 별도 사전 등록 전용(36R에는 적용하지 않음).
 */
function assessEarlyStop(row, k, obsDate = null) {
  const triggers = checkEarlyStop(row, k);
  const triggered = triggers.length > 0;
  const accountStatus = {};
  for (const id of ACCOUNTS) {
    const a = row.accounts[id];
    const m5 = Math.abs(a.band5.mdd ?? 0);
    const m1 = Math.abs(a.band1.mdd ?? 0);
    const own = triggers.filter((t) => t.account === id);
    accountStatus[id] = {
      triggered: own.length > 0,
      status: own.length > 0 ? '조기 중단 사유 해당' : '조기 중단 사유 없음',
      triggers: own,
      wholeShadowImpact: triggered
        ? (own.length > 0 ? '사유 해당 계좌 — 36R 섀도우 전체 즉시 중단의 원인' : '본 계좌 사유 없음 — 다른 계좌의 조기 중단 사유로 36R 섀도우 전체 즉시 중단·함께 종료(§8-5)')
        : null,
      checked: { drawdown: k >= EARLY.drawdownMinObs, cumulative: k >= EARLY.cumulativeMinObs },
      mddBand5Pct: a.band5.mdd ?? null,
      mddBand1Pct: a.band1.mdd ?? null,
      mddGapPp: round(m5 - m1, 2),
      cumulativeTwrGapPp: round((a.band5.cumulativeTwrPct ?? 0) - (a.band1.cumulativeTwrPct ?? 0), 4),
    };
  }
  const noiseCaveat = triggers.some((t) => t.code === 'c')
    ? '조기 중단 조건 (c) 12개월~ 누적 TWR(±5%p−1%p) ≤ −2.0%p에 해당 — 단기 노이즈에 의한 중단 가능성도 있다. 사전 등록 규칙대로 즉시 중단하되 이 노이즈 중단 가능성을 함께 기록한다(기준 완화·재심사·기간 연장 없음).'
    : null;
  const out = {
    observation: k,
    date: obsDate ?? row.date ?? null,
    triggered,
    triggers,
    triggerAccounts: [...new Set(triggers.map((t) => t.account))],
    wholeShadowStopped: triggered,
    accountStatus,
    noiseCaveat,
    rule: '한 계좌라도 조기 중단 사유가 발생하면 36R 섀도우 전체를 즉시 중단하고 양 계좌 상태·사유를 함께 기록한다(사전 등록 §8-5). 계좌별 독립 승격 판정은 37R 별도 사전 등록·별도 전진 검증 전용이며 36R에는 적용하지 않는다.',
  };
  if (triggered) out.wholeShadowStatus = '양 계좌 모두 36R 섀도우 즉시 중단(전체 실험 종료) — 실패 처리, 현행 L0 밴드 1%p 유지';
  return out;
}

function isCalendarMonthEnd(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const next = new Date(d.getTime());
  next.setUTCDate(next.getUTCDate() + 1);
  return next.getUTCMonth() !== d.getUTCMonth();
}

/**
 * 월별 원장 1행 — 신호·체결(부분월 미체결 포함)·현금흐름·거래비용·세금·회전율·게이트 충족 여부.
 * 원장 행은 revisions 배열로 변경 이력을 남긴다(변경 시에만 새 revision 추가).
 */
function buildLedgerEntry({ row, obsDate, observationNo, k, isEvaluation, data = getBT() }) {
  const month = obsDate.slice(0, 7);
  const dates = data.accounts['us-direct'].dates;
  const idx = dates.indexOf(obsDate);
  const nextTradingDay = idx >= 0 && idx + 1 < dates.length ? dates[idx + 1] : null;
  const seasonRaw = data.macro.seasons[month] ?? null;
  /* 2026-12-27(A3) — 국면이 비면 '여름'으로 적지 않고 기록 자체를 거부한다(빈 국면을 굳히지 않는다).
   *  호출자(record_shadow_month)가 updater_error 로 받아 원장을 원복하고 exit 2 로 멈춘다. */
  if (seasonRaw == null) {
    throw new Error(`36R 원장 기록 거부: ${month} 국면이 data/backtest.json macro.seasons 에 없다 — 빈 국면을 '여름'으로 대신하지 않는다`);
  }
  const season = seasonRaw;
  const isPartialMonth = nextTradingDay == null && !isCalendarMonthEnd(obsDate);
  const recordedAt = new Date().toISOString();
  const targets = {};
  for (const id of ACCOUNTS) targets[id] = data.accounts[id].targetsBySeason?.[season] || null;
  const entry = {
    ledgerId: `O${observationNo}`,
    observation: observationNo,
    observationMonths: k,
    date: obsDate,
    month,
    recordedAt,
    revision: 1,
    revisions: [{ revision: 1, at: recordedAt, changes: ['최초 원장 기록 — 신호·체결·현금흐름·거래비용·세금·회전율'] }],
    partialMonth: {
      isPartialMonth,
      nextTradingDay,
      unfilledSignal: nextTradingDay == null,
      note: nextTradingDay
        ? `월말(${obsDate}) 판정 신호 → 다음 거래일(${nextTradingDay}) 종가 체결(데이터 존재)`
        : `부분월/마지막 관측(${obsDate}) — 이 날 판정 신호는 체결할 다음 거래일이 데이터에 없어 미체결(사전 등록 §3-2와 같은 처리)`,
    },
    signal: {
      month,
      season,
      seasonExplicit: seasonRaw,
      seasonFallback: null,
      targetsByAccount: targets,
      source: 'data.macro.seasons + account.targetsBySeason (L0 legacy-excel, C6 OFF, cycleCap 30%)',
      note: '월말 마지막 거래일 종가에 목표비중과 비교(\|괴리\| ≥ 밴드인 자산만 목표 복귀) — 체결은 다음 거래일 종가.',
    },
    execution: {},
    cashFlow: {},
    tradingCosts: {},
    taxes: {},
    turnover: {},
    gates: {
      evaluated: Boolean(isEvaluation),
      observationMonths: k,
      verdict: isEvaluation ? null : '판정 시점(36/48/60개월) 아님 — 게이트 판정 없음',
      result: null,
    },
  };
  for (const id of ACCOUNTS) {
    const a = row.accounts[id];
    const bandExec = (m) => ({
      trades: m.trades,
      turnoverAmount: m.auxiliaryTurnover?.amounts?.total ?? null,
      tradedInWindow: m.trades > 0,
      nextTradingDay,
      signalExecutable: nextTradingDay != null,
      status: nextTradingDay != null ? '다음 거래일 체결(데이터 존재)' : '미체결 — 다음 거래일 데이터 없음(부분월/마지막 관측)',
    });
    entry.execution[id] = { band1: bandExec(a.band1), band5: bandExec(a.band5) };
    entry.cashFlow[id] = {
      dcaAmount: DCA_AMOUNT[id],
      currency: a.band1 ? (id === 'us-direct' ? 'USD' : 'KRW') : null,
      contributedBand1: a.band1.contributed,
      contributedBand5: a.band5.contributed,
      note: '기준점 이후 누적 납입액(엔진 sim.contributed). 납입금은 매월 첫 거래일 매도 없이 부족 자산에 우선 배분.',
    };
    const feeOf = (m) => round(((m.auxiliaryTurnover?.amounts?.total ?? 0) * BASE_COST) / 10000, 2);
    entry.tradingCosts[id] = {
      costBps: BASE_COST,
      band1: { fee: feeOf(a.band1), note: '거래비용 근사 = 총 거래금액 × costBps/10000 (매수·매도 모두 같은 bp)' },
      band5: { fee: feeOf(a.band5), note: '거래비용 근사 = 총 거래금액 × costBps/10000 (매수·매도 모두 같은 bp)' },
    };
    entry.taxes[id] = {
      taxRate: id === 'us-direct' ? 0.22 : 0,
      band1: { realizedTax: a.band1.realizedTax },
      band5: { realizedTax: a.band5.realizedTax },
      note: id === 'us-direct' ? '매도 실현차익 22% 즉시 과세' : '과세이연(taxRate 0)',
    };
    entry.turnover[id] = {
      band1: { twoWayPct: a.band1.turnover, aux: a.band1.auxiliaryTurnover ?? null },
      band5: { twoWayPct: a.band5.turnover, aux: a.band5.auxiliaryTurnover ?? null },
      relativeReductionVsBand1Pct: a.auxTurnover?.relativeReductionVsBand1Pct ?? null,
      g4OriginalCriterion: '연 회전율(양방향) ≤ 50.0% — 절대 거부권 게이트(원기준). 보조 지표는 참고 병기.',
    };
  }
  return entry;
}

function appendChangeLog(log, data, action, detail = {}) {
  const entry = { seq: log.changeLog.length, action, ...runContext(data), detail };
  log.changeLog.push(entry);
  return entry;
}

/** 기존 템플릿 로드 시 새 스키마 필드를 보완한다(규칙·문턱값은 바꾸지 않음). */
function ensureLogSchema(log, data) {
  const t = newTemplate(log.baseline?.dataBuiltAt ?? data.meta?.builtAt ?? null);
  if (!log.schemaRevision) log.schemaRevision = RECORD_SCHEMA;
  if (!log.dataProvenance) log.dataProvenance = t.dataProvenance;
  if (!log.execution) log.execution = t.execution;
  if (!log.thresholds) log.thresholds = t.thresholds;
  else {
    if (!log.thresholds.decisionSchedule) log.thresholds.decisionSchedule = t.thresholds.decisionSchedule;
    if (!log.thresholds.auxiliaryTurnoverDiagnostics) log.thresholds.auxiliaryTurnoverDiagnostics = t.thresholds.auxiliaryTurnoverDiagnostics;
    if (log.thresholds.earlyStop) {
      for (const k of ['wholeShadowStop', 'perAccountPromotion', 'noiseCaveat']) {
        if (!(k in log.thresholds.earlyStop)) log.thresholds.earlyStop[k] = t.thresholds.earlyStop[k];
      }
    }
  }
  if (!Array.isArray(log.ledger)) log.ledger = [];
  if (!Array.isArray(log.changeLog)) log.changeLog = [];
  if (!('scheduleState' in log)) log.scheduleState = null;
  return log;
}

function updateLog({ upToMonth = null } = {}) {
  /* v34 P0-1 — 실제 원장 쓰기는 단일 게이트를 통과해야 한다(쓰기 전에 먼저 확인해 헛계산도 막는다). */
  assertLedgerWrite(LOG_PATH, { what: '36R 원장' });
  const liveData = loadData();
  let log;
  const existed = fs.existsSync(LOG_PATH);
  if (existed) log = JSON.parse(fs.readFileSync(LOG_PATH, 'utf8'));
  else log = newTemplate(liveData.meta?.builtAt || null);
  ensureLogSchema(log, liveData);
  /* v34 P0-2 — 확정 월 입력 동결. 과거는 동결본, 동결 이후만 라이브 값으로 계산한다. */
  const applied = applyInputFreeze(liveData, log.inputFreeze);
  const data = applied.data;
  BT_CACHE = data;
  if (applied.conflicts?.length) {
    log.freezeConflicts = [...(Array.isArray(log.freezeConflicts) ? log.freezeConflicts : []), ...applied.conflicts].slice(-200);
  }

  if (log.final || log.status?.startsWith('조기 중단') || log.status === '종결(실패)') return { log, changed: false, note: '이미 종결된 섀도우 기록 — 갱신하지 않음' };

  const dates = data.accounts['us-direct'].dates;
  const startIdx = dates.findIndex((d) => d > BASELINE);
  if (startIdx < 0) {
    const prevBuilt = log.baseline.dataBuiltAt;
    log.status = '관측 대기(기준점 2026-12-15, 사전 등록 이후 미관측 기간 데이터 없음)';
    log.baseline.dataBuiltAt = data.meta?.builtAt || log.baseline.dataBuiltAt;
    let dataChanged = false;
    if (existed && prevBuilt !== log.baseline.dataBuiltAt) {
      dataChanged = true;
      appendChangeLog(log, data, 'data_refreshed_no_new_observation', { previousBuiltAt: prevBuilt, dataBuiltAt: log.baseline.dataBuiltAt, note: '기준점 이후 데이터 없음 — 관측 변동 없음' });
    }
    if (dataChanged) log.updatedAt = new Date().toISOString();
    writeLedgerFile(LOG_PATH, JSON.stringify(log, null, 1));
    return { log, changed: dataChanged, newObs: 0, note: '기준점 이후 데이터 없음(관측 0개월)' };
  }
  const startDate = dates[startIdx];
  if (!log.baseline.shadowStart) log.baseline.shadowStart = startDate;

  /* 완료된 월말만 관측으로 센다 — 로드맵 90 0단계 P0: **거래소 공식 달력(버전)** 의 예상 마지막 세션과
     36R 두 계좌(us-direct·us-isa) 각자의 원천 마지막 관측일이 같을 때만 확정한다. 다음 달 자료 유입으로
     휴장을 추정하지 않고(그 규칙 삭제), 달력이 없거나 모호하면 pending(기록 금지). 원장 키는 원장ID+YYYY-MM. */
  const after = dates.filter((d) => d > BASELINE);
  const cal = loadCalendar({ root: ROOT });
  const resolved = resolveAccountsMonthEnds({
    accountDates: { 'us-direct': data.accounts['us-direct'].dates, 'us-isa': data.accounts['us-isa'].dates },
    after: { 'us-direct': after, 'us-isa': (data.accounts['us-isa'].dates || []).filter((d) => d > BASELINE) },
    accounts: ['us-direct', 'us-isa'],
    calendar: cal.calendar,
    calendarVersion: cal.version,
    anchorMonth: '2026-12',
  });
  log.calendar = { ...calendarStamp(cal.calendar, { file: cal.file, sha256: cal.sha256, tableHash: cal.tableHash, integrity: cal.integrity }), error: cal.error, checkedAt: new Date().toISOString() };
  /* 실행기가 대상 월(--due)을 정했으면 그 달까지만 기록한다(다음 달까지 앞질러 기록하지 않는다). */
  if (upToMonth) resolved.observations = resolved.observations.filter((o) => o.month <= upToMonth);
  const conflicts = diagnoseRecordedMonths({ ledgerId: 'r36-shadow-log', observations: (log.observations || []).filter((o) => !o.held), resolved, anchorMonth: log.anchor?.month ?? '2026-12' });
  if (conflicts.length > 0) {
    throw new Error(`원장ID+YYYY-MM 중복·불일치 차단: ${conflicts.map((c) => c.message).join(' / ')}`);
  }
  log.pendingMonth = resolved.pending ? { month: resolved.pending.month, market: resolved.pending.market ?? null, observedLastDate: resolved.pending.observedLastDate, expectedLastSession: resolved.pending.expectedLastSession ?? null, expectedLastWeekday: resolved.pending.expectedLastWeekday, calendarVersion: resolved.calendarVersion ?? null, verification: resolved.pending.verification ?? null, blocked: Boolean(resolved.pending.blocked), reason: resolved.pending.reason } : null;
  const obsDates = resolved.observations.filter((o) => !(log.observations || []).some((x) => !x.held && (x.month ?? monthKeyOf(x.date)) === o.month)).map((o) => o.date);
  const verificationByDate = new Map(resolved.observations.map((o) => [o.date, o.verification]));
  if (obsDates.length === 0) {
    const prevBuilt = log.baseline.dataBuiltAt;
    const waiting = resolved.pending ? ` · 달력상 마지막 세션 대기(${resolved.pending.month}: 원천 ${resolved.pending.observedLastDate} → 달력 ${resolved.pending.expectedLastSession ?? resolved.pending.expectedLastWeekday})` : '';
    log.status = `관측 대기(기준점 2026-12-15, 사전 등록 이후 미관측 기간 데이터 없음)${waiting}`;
    log.baseline.dataBuiltAt = data.meta?.builtAt || log.baseline.dataBuiltAt;
    let dataChanged = false;
    if (existed && prevBuilt !== log.baseline.dataBuiltAt) {
      dataChanged = true;
      appendChangeLog(log, data, 'data_refreshed_no_new_observation', { previousBuiltAt: prevBuilt, dataBuiltAt: log.baseline.dataBuiltAt, note: '완료된 월말 관측 없음 — 관측 변동 없음' });
    }
    if (dataChanged) log.updatedAt = new Date().toISOString();
    writeLedgerFile(LOG_PATH, JSON.stringify(log, null, 1));
    return { log, changed: dataChanged, newObs: 0, note: '완료된 월말 관측 없음(관측 0개월)' };
  }

  /* 기존 관측 유지, 새 관측만 추가 */
  let newObs = 0;
  for (const target of resolved.observations) {
    if ((log.observations || []).some((o) => !o.held && (o.month ?? monthKeyOf(o.date)) === target.month)) continue;
    const obsDate = target.date;
    /* O번호 = 앵커 월로부터 **달력 월 차이**(로드맵 90 0단계). 목록 인덱스(findIndex)를 쓰지 않는다. */
    const observationNo = target.observation;
    if (observationNo == null || !Number.isInteger(observationNo) || observationNo < 0) {
      throw new Error(`O번호 계산 실패: ${target.month} (달력 월 차이 필요 — 빠진 달 건너뛰기 금지)`);
    }
    const k = observationNo; // 앵커 이후 월간 수익률 구간 수
    /* 섀도우 시작 월부터 대상 월까지 국면이 하나라도 비면 기록하지 않는다(대체값 금지). */
    assertSeasonsReady(data.macro?.seasons, monthKeyOf(startDate), target.month, '36R 원장');
    const isEvaluation = SHADOW.evaluationMonths.includes(k);
    if (log.observations.some((o) => o.date === obsDate)) continue;
    const row = buildObservation(log, data, obsDate, observationNo, startDate, isEvaluation);
    const early = assessEarlyStop(row, k, obsDate);
    row.earlyStopCheck = early;
    if (k === 24) {
      row.interimMonitoring = { observationMonths: k, promotionJudgment: false, note: '24개월 중간 점검 — 조기 중단 점검·중간 진단(Sortino·UPI 포함)만 기록, 승격 판정 없음(사전 등록 §8-3)' };
    }
    log.observations.push(row);
    const ledgerEntry = buildLedgerEntry({ row, obsDate, observationNo, k, isEvaluation });
    log.ledger.push(ledgerEntry);
    newObs += 1;
    if (observationNo === 0) log.anchor = { date: obsDate, month: obsDate.slice(0, 7), verification: verificationByDate.get(obsDate) ?? null, note: '사전 등록 이후 첫 월말 앵커(O0) — 원천 마지막 거래일 확인된 날짜. 관측 개월 수는 이 앵커 이후 월간 수익률 구간 수.' };
    appendChangeLog(log, data, 'observation_added', { observation: k, date: obsDate, ledgerId: ledgerEntry.ledgerId, note: `월별 원장 ${ledgerEntry.ledgerId} 추가(신호·체결·현금흐름·거래비용·세금·회전율·보조 진단)` });

    if (early.triggered) {
      log.earlyStop = {
        ...early,
        note: '한 계좌라도 조기 중단 사유가 발생해 36R 섀도우 전체를 즉시 중단했다(사전 등록 §8-5). 양 계좌 상태·사유를 함께 기록하며, 계좌별 독립 승격 판정은 37R 별도 사전 등록 전용이다.',
      };
      log.status = '조기 중단(실패) — 현행 1%p 유지';
      log.final = { type: 'early_stop_failed', observation: k, date: obsDate, triggers: early.triggers, triggerAccounts: early.triggerAccounts, noiseCaveat: early.noiseCaveat, accountStatus: early.accountStatus, note: '기준 완화·재심사·기간 연장 금지(사전 등록 §8-5). 실전 비중·코드 불변.' };
      ledgerEntry.gates = { ...ledgerEntry.gates, evaluated: false, verdict: '조기 중단(실패) — 게이트 판정 없음', earlyStop: { triggers: early.triggers, triggerAccounts: early.triggerAccounts, noiseCaveat: early.noiseCaveat } };
      ledgerEntry.revision += 1;
      ledgerEntry.revisions.push({ revision: ledgerEntry.revision, at: new Date().toISOString(), changes: ['조기 중단 사유 기록(양 계좌 상태·사유 포함)'] });
      appendChangeLog(log, data, 'early_stop_failed', { observation: k, date: obsDate, triggers: early.triggers, triggerAccounts: early.triggerAccounts, noiseCaveat: early.noiseCaveat });
      break;
    }
    if (isEvaluation) {
      const ev = evaluateGates(row);
      const scheduleDecision = decisionFor(k, ev.allAccountsPass);
      const evaluation = { observation: k, date: obsDate, ...ev, verdict: ev.allAccountsPass ? '승격 후보' : '미달', scheduleDecision };
      log.evaluations.push(evaluation);
      log.scheduleState = scheduleDecision;
      ledgerEntry.gates = { evaluated: true, observationMonths: k, verdict: evaluation.verdict, result: ev, scheduleDecision };
      ledgerEntry.revision += 1;
      ledgerEntry.revisions.push({ revision: ledgerEntry.revision, at: new Date().toISOString(), changes: ['게이트 충족 여부 기록(G1~G6, 두 계좌)'] });
      appendChangeLog(log, data, 'evaluation', { observation: k, date: obsDate, verdict: evaluation.verdict, scheduleDecision });
      if (ev.allAccountsPass) {
        log.status = '승격 후보(37R 검수·사용자 확인 필요)';
        log.final = { type: 'promotion_candidate', observation: k, date: obsDate, scheduleDecision, note: '승격 후보 판정 — 실전 규칙 변경은 별도 라운드(37R 단톡방 검수+사용자 확인)에서만. 그때까지 1번 탭 실전 1%p 유지.' };
        break;
      }
      if (k >= SHADOW.maxMonths) {
        log.status = '종결(실패) — 60개월 미달, 현행 1%p 유지';
        log.final = { type: 'max_months_failed', observation: k, date: obsDate, failed: ev.accounts, scheduleDecision };
        break;
      }
    }
  }

  /* v34 P0-2 — 확정된 마지막 관측일까지 입력을 동결하고, 기존 동결 구간이 바뀌지 않았는지 검증한다. */
  const lastObs = (log.observations || []).filter((o) => !o.held).at(-1) ?? null;
  if (lastObs?.date) {
    const beforeFreeze = log.inputFreeze ?? null;
    const nextFreeze = beforeFreeze
      ? extendInputFreeze({ freeze: beforeFreeze, data: liveData, asOfDate: lastObs.date })
      : buildInputFreeze({ ledgerId: 'r36-shadow-log', data: liveData, asOfDate: lastObs.date, accounts: ACCOUNTS });
    const check = verifyFreezeUnchanged({ before: beforeFreeze, after: nextFreeze });
    if (!check.ok) throw new Error(`입력 동결 변조 차단: ${check.note}`);
    log.inputFreeze = nextFreeze;
    log.inputFreezeRule = '확정 월 입력(날짜·가격·환율·국면)은 동결(inputFreeze)되어 이후 라이브 파일 수정이 과거 성과를 바꾸지 않는다. 다음 달은 동결 구간 + 새 달 라이브 값만 쓴다.';
  }

  log.observationCount = Math.max(0, log.observations.length - (log.observations.some((o) => o.observation === 0) ? 1 : 0));
  if (!log.final) {
    const lastObs = log.observationCount;
    if (lastObs < SHADOW.minObservationMonths) {
      log.status = `관측 중(${lastObs}개월 / 최소 ${SHADOW.minObservationMonths}개월, 조기 중단 점검 중)`;
    } else {
      log.status = `관측 중(${lastObs}개월, 다음 판정 ${SHADOW.evaluationMonths.find((m) => m > lastObs) ?? '없음'})`;
    }
  }
  if (newObs > 0) {
    log.baseline.dataBuiltAt = data.meta?.builtAt || log.baseline.dataBuiltAt;
    log.updatedAt = new Date().toISOString();
  }
  writeLedgerFile(LOG_PATH, JSON.stringify(log, null, 1));
  return { log, changed: newObs > 0, newObs };
}

function printStatus() {
  const data = loadData();
  const log = fs.existsSync(LOG_PATH) ? JSON.parse(fs.readFileSync(LOG_PATH, 'utf8')) : newTemplate(data.meta?.builtAt || null);
  const dates = data.accounts['us-direct'].dates;
  const after = dates.filter((d) => d > BASELINE);
  const h = snapshotHashes();
  console.log('=== 36R 전진 섀도우 상태 ===');
  console.log('사전 등록:', log.preregistration.doc, `커밋 ${log.preregistration.commit}` + (log.preregistration.errataCommit ? ` (정정 ${log.preregistration.errataCommit})` : ''));
  console.log('비교:', log.comparison.current, 'vs', log.comparison.challenger, '(±7%p 기록 안 함)');
  console.log('기준점:', log.baseline.date, '· 데이터 builtAt:', data.meta?.builtAt || '?');
  console.log('스냅숏:', SNAPSHOT_META.file, '· builtAt:', SNAPSHOT_META.builtAt);
  console.log('  .gz SHA-256:', h.fileSha256);
  console.log('  JSON SHA-256:', h.jsonSha256);
  console.log('기준점 이후 데이터 일수:', after.length, after.length ? `(${after[0]} ~ ${after[after.length - 1]})` : '(없음)');
  console.log('상태:', log.status);
  console.log('관측 개월 수:', log.observationCount, `(최소 ${log.thresholds.minObservationMonths}개월, 판정 월 ${log.thresholds.evaluationMonths.join('/')})`);
  console.log('관측 행:', log.observations.length, '· 앵커:', log.anchor?.date || '없음', '· 평가 기록:', log.evaluations.length, '· 원장:', (log.ledger || []).length, '· 변경 이력:', (log.changeLog || []).length);
  if (log.earlyStop) console.log('조기 중단:', JSON.stringify(log.earlyStop));
  if (log.final) console.log('최종:', JSON.stringify(log.final));
  console.log('계속·종료 조건(사전 고정): 24개월 중간 점검(승격 판정 없음) · 36/48/60개월 판정 — 미충족 시 다음 판정까지 계속, 60개월 미달 종결(실패)');
  console.log('규칙: 최소 36개월 후 36/48/60개월 판정 · 조기 중단 6개월~(MDD) / 12개월~(누적, 노이즈 중단 가능성 병기) · 한 계좌라도 조기 중단 시 36R 전체 중단 · 두 계좌 모두 전 게이트 충족만 승격 후보');
  console.log('보조 진단(참고 병기, 판정 미사용): 절대 회전율 · 1%p 대비 상대 감축률 · 적립금 제외 편도 회전율 · 회전율 요인 분해(국면 전환 필수/밴드 이탈 조정/신규 적립금 우선 배분) — G4 50.0% 원기준 절대 거부권 게이트와 별개');
}

export { shadowMetrics, simulateTurnoverAudit, checkEarlyStop, assessEarlyStop, evaluateGates, decisionFor, buildObservation, buildLedgerEntry, newTemplate, updateLog, DECISION_SCHEDULE, RECORD_SCHEMA, SNAPSHOT_META };

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const args = process.argv.slice(2);
  const guarded = (fn, label) => {
    try {
      fn();
    } catch (err) {
      if (err instanceof LedgerWriteBlocked) {
        console.error(`[차단] ${label}: ${err.message}`);
        console.error(' → 실제 원장 기록은 상위 실행기 한 곳으로 통합됐다: node tools/p0_preflight.mjs && node tools/record_shadow_month.mjs --real --p0-evidence=data/roadmap-90-p0-evidence.json [--approve-o0]');
        process.exit(2);
      }
      throw err;
    }
  };
  if (args.includes('--status')) {
    printStatus();
  } else if (args.includes('--init')) {
    guarded(() => {
      if (fs.existsSync(LOG_PATH)) {
        console.log('이미 존재:', path.relative(ROOT, LOG_PATH));
      } else {
        const data = loadData();
        writeLedgerFile(LOG_PATH, JSON.stringify(newTemplate(data.meta?.builtAt || null), null, 1));
        console.log('생성:', path.relative(ROOT, LOG_PATH));
      }
    }, '36R 원장 --init');
  } else {
    guarded(() => {
      const res = updateLog();
      console.log('갱신:', path.relative(ROOT, LOG_PATH), '· 새 관측:', res.newObs ?? 0, res.note ? `· ${res.note}` : '');
      printStatus();
    }, '36R 원장 갱신');
  }
}
