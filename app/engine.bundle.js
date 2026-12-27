/* 자동 생성 파일 — 고치지 마세요. 원본: engine/*.js  (node tools/build-bundle.mjs) */
(function (global) {
'use strict';
/* ---- model.js ---- */
const model = (() => {

/**
 * macro-cycle-pwa / engine/model.js
 *
 * 모델 상수(MODEL RULE) 모음. 엑셀 3종에서 확인한 가중치·임계값은
 * fixtures/*.json 에 원본 그대로 보존되어 있고, 이 파일은 그 위에 얹는
 * '해석 규칙'(축·클러스터·연속점수 앵커·안전장치)만 담는다.
 *
 * 중요한 구분
 *  - EXCEL   : 엑셀 셀 수식에서 그대로 옮긴 규칙 (legacy 패리티 대상)
 *  - MODEL   : 5·6라운드 합의로 추가한 규칙 (검증 전까지 '설정값')
 * 여기 적힌 임계값은 투자 진실이 아니라 설정값이다. 바꾸면 결과가 바뀐다.
 */

const REGIMES = [
  { key: 'winter', label: '겨울(침체)' },
  { key: 'spring', label: '봄(회복)' },
  { key: 'summer', label: '여름(확장)' },
  { key: 'autumn', label: '가을(둔화)' },
];

const REGIME_KEYS = REGIMES.map((r) => r.key);

const STAGES = ['HOLD', 'WATCH', 'CONFIRM', 'IMPLEMENT'];

/** 엑셀 Macro_Input 행(3~12)과 1:1 대응하는 지표 키. */
const MACRO_KEYS = {
  us: [
    'ism_mfg',
    'ism_orders',
    'ism_services',
    'gdp_saar',
    'unemployment',
    'payrolls',
    'core_cpi',
    'fed_funds',
    'curve_10y2y',
    'hy_oas',
  ],
  kr: ['lei', 'coincident', 'cbsi', 'exports', 'gdp_qoq', 'retail', 'unemployment', 'employed', 'cpi', 'bok_rate'],
};

/**
 * 연속점수(축 점수) 설계.
 * levelAnchors    : [지표값, -1..+1 신호] — 값이 높을수록 경기·신용에 좋으면 +, 나쁘면 -
 * momentumAnchors : [직전 대비 변화, -1..+1 신호]
 * signal = (1 - momentumWeight) * level + momentumWeight * momentum, -1..+1 로 자른다.
 * 앵커는 엑셀 Scoring_Model 의 0/1/2/3 단계 임계값을 그대로 축으로 삼아
 * 계단을 직선으로 이은 것이다(임계값 자체를 새로 만들지 않는다).
 */
const MOM = 0.4;

const US_INDICATORS = {
  ism_mfg: {
    axis: 'growth',
    cluster: 'ism',
    levelAnchors: [
      [45, -1],
      [47.5, -0.6],
      [50, 0],
      [53, 0.6],
      [56, 1],
    ],
    momentumAnchors: [
      [-1.5, -1],
      [0, 0],
      [1.5, 1],
    ],
  },
  ism_orders: {
    axis: 'growth',
    cluster: 'ism',
    levelAnchors: [
      [45, -1],
      [50, 0],
      [53, 0.6],
      [58, 1],
    ],
    momentumAnchors: [
      [-2, -1],
      [0, 0],
      [2, 1],
    ],
  },
  ism_services: {
    axis: 'growth',
    cluster: 'services',
    levelAnchors: [
      [46, -1],
      [50, 0],
      [53.5, 0.5],
      [56, 1],
    ],
    momentumAnchors: [
      [-1.5, -1],
      [0, 0],
      [1.5, 1],
    ],
  },
  gdp_saar: {
    axis: 'growth',
    cluster: 'output',
    levelAnchors: [
      [-1, -1],
      [0, -0.8],
      [1, 0],
      [2, 0.4],
      [3.5, 1],
    ],
    momentumAnchors: [
      [-1, -1],
      [0, 0],
      [1, 1],
    ],
  },
  unemployment: {
    axis: 'employment',
    cluster: 'labor',
    levelAnchors: [
      [3.5, 1],
      [4, 0.4],
      [4.5, 0],
      [5.5, -0.8],
      [6.5, -1],
    ],
    momentumAnchors: [
      [-0.3, 0.8],
      [0, 0],
      [0.2, -0.6],
      [0.4, -1],
    ],
  },
  payrolls: {
    axis: 'employment',
    cluster: 'labor',
    levelAnchors: [
      [-50, -1],
      [0, -0.6],
      [100, 0],
      [175, 0.6],
      [300, 1],
    ],
    momentumAnchors: [
      [-60, -0.8],
      [0, 0],
      [60, 0.8],
    ],
  },
  core_cpi: {
    axis: 'inflation',
    cluster: 'prices',
    levelAnchors: [
      [1.5, -0.8],
      [2, -0.3],
      [2.5, 0.1],
      [3, 0.5],
      [4, 1],
    ],
    momentumAnchors: [
      [-0.2, -0.5],
      [0, 0],
      [0.2, 0.5],
    ],
  },
  fed_funds: {
    axis: 'rate',
    cluster: 'policy',
    levelAnchors: [
      [2, -0.3],
      [3, 0.2],
      [3.5, 0.5],
      [4.5, 0.8],
      [5.5, 1],
    ],
    momentumAnchors: [
      [-0.5, -0.8],
      [0, 0],
      [0.25, 0.5],
      [0.5, 0.9],
    ],
  },
  curve_10y2y: {
    axis: 'credit',
    cluster: 'curve',
    levelAnchors: [
      [-1, -1],
      [0, -0.3],
      [0.3, 0.2],
      [0.8, 0.6],
      [1.5, 0.3],
    ],
    momentumAnchors: [
      [-0.4, -0.8],
      [0, 0],
      [0.2, 0.5],
      [0.4, 0.8],
    ],
  },
  hy_oas: {
    axis: 'credit',
    cluster: 'spread',
    levelAnchors: [
      [2.5, 0.8],
      [3, 0.5],
      [3.5, 0.2],
      [4, 0],
      [5, -0.6],
      [6.5, -1],
    ],
    momentumAnchors: [
      [-0.3, 0.6],
      [0, 0],
      [0.15, -0.2],
      [0.3, -0.6],
      [0.5, -1],
    ],
  },
};

const KR_INDICATORS = {
  lei: {
    axis: 'growth',
    cluster: 'cycleIndex',
    levelAnchors: [
      [99, -1],
      [100, -0.5],
      [101, 0],
      [102, 0.5],
      [103, 0.8],
      [104, 1],
    ],
    momentumAnchors: [
      [-0.5, -1],
      [0, 0],
      [0.3, 0.7],
      [0.5, 1],
    ],
  },
  coincident: {
    axis: 'growth',
    cluster: 'cycleIndex',
    levelAnchors: [
      [99.5, -1],
      [100, -0.4],
      [101, 0.2],
      [102, 0.7],
      [103, 1],
    ],
    momentumAnchors: [
      [-0.5, -1],
      [0, 0],
      [0.3, 0.7],
      [0.5, 1],
    ],
  },
  cbsi: {
    axis: 'growth',
    cluster: 'sentiment',
    levelAnchors: [
      [95, -1],
      [98, -0.6],
      [100, 0],
      [102, 0.6],
      [105, 1],
    ],
    momentumAnchors: [
      [-2, -1],
      [0, 0],
      [2, 1],
    ],
  },
  exports: {
    axis: 'growth',
    cluster: 'external',
    levelAnchors: [
      [-10, -1],
      [0, -0.4],
      [10, 0.1],
      [20, 0.6],
      [40, 1],
    ],
    momentumAnchors: [
      [-10, -0.8],
      [0, 0],
      [10, 0.8],
    ],
  },
  gdp_qoq: {
    axis: 'growth',
    cluster: 'output',
    levelAnchors: [
      [-0.5, -1],
      [0, -0.7],
      [0.3, 0],
      [0.8, 0.5],
      [1.5, 1],
    ],
    momentumAnchors: [
      [-0.5, -0.8],
      [0, 0],
      [0.5, 0.8],
    ],
  },
  retail: {
    axis: 'growth',
    cluster: 'consumption',
    levelAnchors: [
      [-2, -1],
      [0, -0.2],
      [1, 0.3],
      [2, 0.8],
      [3, 1],
    ],
    momentumAnchors: [
      [-2, -1],
      [0, 0],
      [2, 1],
    ],
  },
  unemployment: {
    axis: 'employment',
    cluster: 'labor',
    levelAnchors: [
      [2, 0.9],
      [2.5, 0.5],
      [3, 0],
      [3.7, -0.5],
      [4.5, -1],
    ],
    momentumAnchors: [
      [-0.3, 0.8],
      [0, 0],
      [0.2, -0.6],
      [0.4, -1],
    ],
  },
  employed: {
    axis: 'employment',
    cluster: 'labor',
    levelAnchors: [
      [-50, -1],
      [0, -0.5],
      [50, 0],
      [100, 0.5],
      [200, 1],
    ],
    momentumAnchors: [
      [-50, -0.8],
      [0, 0],
      [50, 0.8],
    ],
  },
  cpi: {
    axis: 'inflation',
    cluster: 'prices',
    levelAnchors: [
      [1.5, -0.7],
      [2, -0.2],
      [2.5, 0.2],
      [3, 0.6],
      [4, 1],
    ],
    momentumAnchors: [
      [-0.3, -0.5],
      [0, 0],
      [0.3, 0.5],
    ],
  },
  bok_rate: {
    axis: 'rate',
    cluster: 'policy',
    levelAnchors: [
      [1.5, -0.4],
      [2.5, 0.1],
      [3, 0.4],
      [3.5, 0.7],
      [4.5, 1],
    ],
    momentumAnchors: [
      [-0.5, -0.8],
      [0, 0],
      [0.25, 0.6],
      [0.5, 0.9],
    ],
  },
};

const INDICATOR_MODEL = { us: US_INDICATORS, kr: KR_INDICATORS };

const MOMENTUM_WEIGHT = MOM;

/**
 * 축 → 클러스터 상대비중(축 안에서 합 1).
 * 클러스터 상한의 목적: 같은 정보를 두 번 세지 않기(이중계산 방지).
 *  - 미국: ISM 제조업 PMI 헤드라인과 신규주문은 같은 설문·같은 보고서 → cluster 'ism' 하나로 묶는다.
 *  - 한국: 선행·동행지수는 수출·소매·취업자의 합성치 → 'cycleIndex' 를 primary 로 두고
 *    구성항목 클러스터(external/consumption/labor)의 비중을 낮춰 격리한다(LEI 격리).
 */
const AXIS_CLUSTERS = {
  us: {
    growth: { ism: 0.35, services: 0.25, output: 0.4 },
    employment: { labor: 1 },
    credit: { spread: 0.6, curve: 0.4 },
    profit: { fundamentals: 1 },
    inflation: { prices: 1 },
    rate: { policy: 1 },
  },
  kr: {
    growth: { cycleIndex: 0.4, output: 0.25, external: 0.2, sentiment: 0.05, consumption: 0.1 },
    employment: { labor: 1 },
    credit: { manualSpread: 1 },
    profit: { fundamentals: 1 },
    inflation: { prices: 1 },
    rate: { policy: 1 },
  },
};

const DECISION_AXES = ['growth', 'employment', 'credit', 'profit'];
/* 27라운드 A — '데이터 충족률'의 분모. 이익(profit) 축은 23라운드에서 더한 보완축이라
 * 핵심 3축(성장·고용·신용)과 섬어 적는다(한국: 신용 미연동 → 충족률 2/3축). */
const CORE_DECISION_AXES = ['growth', 'employment', 'credit'];
const OVERLAY_AXES = ['inflation', 'rate'];

const AXIS_LABELS = {
  growth: '성장',
  employment: '고용',
  credit: '신용',
  profit: '이익',
  inflation: '물가',
  rate: '금리',
};

/** 축 판정 파라미터 (MODEL — 백테스트 전 임시 설정값). */
const AXIS_RULES = {
  minAvailability: 0.6, // 축 가용 가중치가 60% 미만이면 '축 없음'
  minAbsSignal: 20, // |축 점수| 20 이상이어야 방향 표에 넣는다
  agreementMinAxes: 3, // 3축 동방향이어야 전환 확정 근거
  minGapPoints: 15, // 1·2위 적합도 격차 하한 — 엑셀 V3_Control B14(WATCH 선두-2위 차이 기준) 그대로
  persistenceMonths: 2, // 같은 전환 신호 2개월 지속 → CONFIRM
};

/** Risk Gate / 실행 파라미터 (엑셀 V3_Control 과 동일한 기본값). */
const EXEC_RULES = {
  confirmRate: 0.4,
  bandPp: 1,
  coreFloorPct: 45,
  cycleCapPct: { 'us-direct': 30, 'us-isa': 30, 'kospi-isa': 35 },
  singleNonCoreCapPct: 15,
  totalTolerance: 1e-6,
};

/** 현금성 대기(차단 비중 보관) 자산. 6라운드: 단일 15% 상한 예외 + 환위험 표기. */
const CASH_PARK_NOTE = {
  SGOV: '달러 초단기 국채 — 원화 투자자는 환율 변동 위험이 그대로 남습니다.',
  '0048J0': 'KODEX 미국머니마켓액티브 — 환노출 상품이라 원화 환산 손익이 달라질 수 있습니다.',
  '423160': 'KODEX KOFR금리액티브(합성) — 합성 구조·거래비용을 확인하세요.',
};

/** 매매 전 Stop List 5문항(자산운용관리 매뉴얼 p.25 원문).
 *  19라운드 P0-2 — 3번 문항은 계좌 시장별로 문구가 다르다.
 *  기본값(us)은 원문 그대로 두고, 한국 계좌는 국내 대표지수 ETF 중복 점검 문구를 쓴다.
 *  STOP_LIST 는 기본(미국) 목록이라 기존 코드·테스트와 호환되고,
 *  실제 화면·판정에는 stopListFor(market) 을 쓴다. */
const STOP_LIST_Q3_BY_MARKET = {
  us: {
    text: '이미 VOO/QQQ에 큰 비중이 있는데 같은 종목이 많은 섹터 ETF를 더 사려는가?',
    action: '중복노출을 먼저 확인하고, 중복분만큼 확대 규모를 줄인다.',
  },
  kr: {
    text: '이미 KODEX 200 같은 국내 대표지수 ETF에 큰 비중이 있는데, 같은 대형주가 많이 담긴 섹터 ETF(KODEX 반도체 등)를 더 사려는가?',
    action: 'KODEX 200·반도체 등 국내 대표지수 ETF와 겹치는 종목이 있는지 먼저 확인하고, 중복분만큼 확대 규모를 줄인다.',
  },
};

const STOP_LIST = [
  {
    id: 'q1',
    text: '뉴스 헤드라인 하나만 보고 국면을 바꾸려는가?',
    action: '당일 매매를 미루고 9~11장 진단 절차로 돌아간다.',
  },
  {
    id: 'q2',
    text: '손실을 만회하려고 레버리지 ETF를 쓰려는가?',
    action: '레버리지·인버스는 이 전략의 도구가 아니다. 매수를 잠근다.',
  },
  {
    id: 'q3',
    text: STOP_LIST_Q3_BY_MARKET.us.text,
    action: STOP_LIST_Q3_BY_MARKET.us.action,
  },
  {
    id: 'q4',
    text: '스프레드·보수·세금·환율을 확인하지 않았는가?',
    action: '비용·환율을 확인하기 전에는 주문하지 않는다.',
  },
  {
    id: 'q5',
    text: '포트폴리오 전체가 아니라 해당 ETF 차트만 보고 있는가?',
    action: '전체 비중·CORE·중복·현금을 함께 보고 판단한다.',
  },
];

/** 계좌 시장(us|kr)에 맞는 5문항 목록. 모르는 값은 미국으로 본다. */
function stopListFor(market) {
  const key = market === 'kr' ? 'kr' : 'us';
  return STOP_LIST.map((q) => (q.id === 'q3' ? { ...q, ...STOP_LIST_Q3_BY_MARKET[key] } : { ...q }));
}

/** 5라운드 합의: 매도 대피 플레이북 기본 한도. */
const EVACUATION_RULES = {
  allowedTargets: ['cashPark'],
  maxDailyFraction: 0.25, // 하루에 바꿀 수 있는 비중(총자산 대비)
  forbidBuys: true,
};

/** Gate 판정 임계값(EXCEL). */
const GATE_RULES = {
  base: 50,
  earningsWeight: 25,
  momentumWeight: 15,
  valuationWeight: 10,
  passScore: 70,
  cautionScore: 45,
  cautionScale: 0.5,
  earningsPositive: {
    epsRevisionMin: 0, // EPS Revision 3M ≥ 0
    fwdGrowthMin: 0, // Forward EPS Growth > 0
  },
  earningsNegative: {
    epsRevisionMax: -2, // EPS Revision 3M ≤ -2
    fwdGrowthMax: 0, // Forward EPS Growth < 0
  },
  valuationCheap: 0.9,
  valuationExpensive: 1.15,
};

/**
 * 데이터 신선도 판정(EXCEL Macro_Input M열).
 * allowDays 초과 ~ allowDays*1.5 이내 → WATCH, 그 이상 → STALE, 날짜 없음 → DATE INPUT.
 */
const FRESHNESS = {
  watchFactor: 1.5,
  lowStaleCount: 2,
  mediumWatchCount: 3,
};

const REGIME_MATRIX_TEXT = {
  spring: { when: '성장 레벨 낮음 + 개선', play: '회복: 경기소비재·IT·산업재 후보 확대, 방어 초과분 축소' },
  summer: { when: '성장 레벨 높음 + 개선·견조', play: '확장: CORE 유지 + 기술·금융·소비 기울기' },
  autumn: { when: '성장 레벨 높음 + 악화', play: '둔화: 헬스케어·필수소비재·중기채·현금 확대' },
  winter: { when: '성장 레벨 낮음 + 악화', play: '침체: 방어주·국채·현금 중심' },
};

/** 오버레이 조언 문구. 배분 자체는 V3.1 모델을 그대로 쓰고, 오버레이는 경고만 낸다. */
const OVERLAY_ADVICE = {
  inflation: {
    high: '물가 재가속: 장기채(TLT)·고평가 성장주가 금리에 민감해집니다. 듀레이션 축소·TIP/현금 검토.',
    low: '물가 안정: 실질금리 부담이 줄어 장기채·성장주에 우호적입니다.',
  },
  rate: {
    high: '정책금리 긴축: 듀레이션과 고밸류 자산의 조정 위험을 먼저 봅니다.',
    low: '정책 완화·동결: 신용·소비 민감 자산에 우호적입니다.',
  },
};

return { REGIMES, REGIME_KEYS, STAGES, MACRO_KEYS, INDICATOR_MODEL, MOMENTUM_WEIGHT, AXIS_CLUSTERS, DECISION_AXES, CORE_DECISION_AXES, OVERLAY_AXES, AXIS_LABELS, AXIS_RULES, EXEC_RULES, CASH_PARK_NOTE, STOP_LIST_Q3_BY_MARKET, STOP_LIST, stopListFor, EVACUATION_RULES, GATE_RULES, FRESHNESS, REGIME_MATRIX_TEXT, OVERLAY_ADVICE };
})();

/* ---- scoring.js ---- */
const scoring = (() => {
  const { REGIMES, REGIME_KEYS, MACRO_KEYS, INDICATOR_MODEL, AXIS_CLUSTERS, DECISION_AXES, OVERLAY_AXES, MOMENTUM_WEIGHT, AXIS_RULES, } = model;
/**
 * macro-cycle-pwa / engine/scoring.js
 *
 * 두 층을 모두 제공한다.
 *  1) legacyRegimeTable : 엑셀 Scoring_Model 을 1:1 로 재현(패리티·신뢰도 표시용)
 *  2) axisScores        : 6라운드 합의의 4축 연속점수(클러스터 상한·LEI 격리)
 *
 * 순수 함수만 둔다(입력 → 출력, 전역 상태 없음).
 */


const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/* ------------------------------------------------------------------ *
 * 1. 엑셀 Scoring_Model 재현
 *    각 지표는 국면별로 0~3점. 같은 국면 함수를 (현재, 직전)에는 물론
 *    (직전, 직전직전)에도 적용해 '전월' 점수를 만든다(엑셀 G:J열).
 *    아래 함수들은 Scoring_Model C~F열 수식의 그대로 옮긴 것이다.
 * ------------------------------------------------------------------ */

const ismFamily = {
  winter: (v) => (v < 45 ? 3 : v < 50 ? 2 : v < 52 ? 1 : 0),
  spring: (v, p) =>
    v < 50 && v - p > 0 ? 3 : v >= 50 && v < 53 && v - p > 0 ? 2 : v - p > 0 ? 1 : 0,
  summer: (v, p) => (v >= 53 && v - p >= 0 ? 3 : v >= 50 ? 2 : v >= 47.5 ? 1 : 0),
  autumn: (v, p) => (v >= 50 && v - p < 0 ? 3 : v < 50 && v - p < 0 ? 2 : v - p < 0 ? 1 : 0),
};

const US_LEGACY = {
  ism_mfg: ismFamily,
  ism_orders: ismFamily,
  ism_services: ismFamily,
  gdp_saar: {
    winter: (v) => (v <= 0 ? 3 : v < 1 ? 2 : v < 1.5 ? 1 : 0),
    spring: (v, p) => (v > 0 && v < 2 && v - p > 0 ? 3 : v - p > 0 ? 2 : 0),
    summer: (v, p) => (v >= 2 && v - p >= -0.3 ? 3 : v >= 1.5 ? 2 : v > 0 ? 1 : 0),
    autumn: (v, p) => (v > 0 && v - p < -0.3 ? 3 : v < 1.5 && v - p < 0 ? 2 : v - p < 0 ? 1 : 0),
  },
  unemployment: {
    winter: (v, p) => (v - p >= 0.3 ? 3 : v >= 5.5 ? 2 : v - p >= 0.1 ? 1 : 0),
    spring: (v, p) => (v >= 4.5 && v - p < 0 ? 3 : v - p < 0 ? 2 : 0),
    summer: (v, p) => (v <= 4.5 && v - p <= 0.1 ? 3 : v <= 5 ? 2 : 0),
    autumn: (v, p) => (v <= 5 && v - p > 0 ? 3 : v - p >= 0.1 ? 2 : 0),
  },
  payrolls: {
    winter: (v, p) => (v < 0 ? 3 : v < 50 && v - p < 0 ? 2 : v < 100 ? 1 : 0),
    spring: (v, p) => (v >= 0 && v < 150 && v - p > 0 ? 3 : v >= 0 && v - p > 0 ? 2 : 0),
    summer: (v) => (v >= 150 ? 3 : v >= 100 ? 2 : v >= 0 ? 1 : 0),
    autumn: (v, p) => (v >= 0 && v < 150 && v - p < 0 ? 3 : v >= 0 && v - p < 0 ? 2 : 0),
  },
  core_cpi: {
    winter: (v, p) => (v < 2 && v - p <= 0 ? 3 : v < 2.5 && v - p < 0 ? 2 : 0),
    spring: (v, p) => (v <= 2.5 && v - p <= 0 ? 3 : v <= 3 && v - p < 0 ? 2 : 0),
    summer: (v, p) =>
      v >= 2.5 && v <= 3.5 && v - p >= 0 ? 3 : v > 2.5 ? 2 : v >= 2 && v < 2.5 ? 1 : 0,
    autumn: (v, p) => (v >= 3 && v - p <= 0 ? 3 : v >= 3.5 ? 2 : v - p < 0 ? 1 : 0),
  },
  fed_funds: {
    winter: (v, p) => (v - p < 0 ? 3 : v >= 5 ? 1 : 0),
    spring: (v, p) => (v < 3 && v - p <= 0 ? 3 : v - p < 0 ? 2 : 0),
    summer: (v, p) => (v - p > 0 && v < 5 ? 3 : v >= 3 && v < 4 && v - p === 0 ? 2 : v < 4 ? 1 : 0),
    autumn: (v, p) => (v >= 3.5 && v - p >= 0 ? 3 : v >= 3.5 ? 2 : v - p > 0 ? 1 : 0),
  },
  curve_10y2y: {
    winter: (v, p) => (v < 0 && v - p <= 0 ? 3 : v < 0 ? 2 : 0),
    spring: (v, p) => (v >= 0 && v - p > 0.1 ? 3 : v - p > 0 ? 2 : 0),
    summer: (v, p) => (v >= 0.3 && v <= 1.5 && v - p >= -0.1 ? 3 : v > 0 ? 2 : 0),
    autumn: (v, p) => (v <= 0.5 && v - p < 0 ? 3 : v < 0 ? 2 : v - p < 0 ? 1 : 0),
  },
  hy_oas: {
    winter: (v, p) => (v >= 5 || v - p >= 0.5 ? 3 : v >= 4.5 ? 2 : 0),
    spring: (v, p) => (v >= 4 && v - p < 0 ? 3 : v >= 3.5 && v - p < 0 ? 2 : 0),
    summer: (v, p) => (v < 4 && v - p <= 0.2 ? 3 : v < 4.5 ? 2 : 0),
    autumn: (v, p) => (v < 4.5 && v - p > 0.15 ? 3 : v - p > 0.05 ? 2 : 0),
  },
};

const KR_LEGACY = {
  lei: {
    winter: (v, p) => (v < 99 && v - p < 0 ? 3 : v < 100 && v - p < 0 ? 2 : v - p < 0 ? 1 : 0),
    spring: (v, p) => (v < 100.5 && v - p > 0 ? 3 : v < 102 && v - p > 0 ? 2 : v - p > 0 ? 1 : 0),
    summer: (v, p) => (v >= 102 && v - p >= 0 ? 3 : v >= 100.5 ? 2 : v >= 100 ? 1 : 0),
    autumn: (v, p) => (v >= 102 && v - p < 0 ? 3 : v >= 100 && v - p < 0 ? 2 : v - p < 0 ? 1 : 0),
  },
  coincident: {
    winter: (v, p) => (v < 99.5 && v - p < 0 ? 3 : v < 100 && v - p < 0 ? 2 : v - p < 0 ? 1 : 0),
    spring: (v, p) => (v < 100 && v - p > 0 ? 3 : v < 100.5 && v - p > 0 ? 2 : v - p > 0 ? 1 : 0),
    summer: (v, p) => (v >= 100.5 && v - p >= 0 ? 3 : v >= 100 ? 2 : v >= 99.5 ? 1 : 0),
    autumn: (v, p) => (v >= 100 && v - p < 0 ? 3 : v >= 99.5 && v - p < 0 ? 2 : v - p < 0 ? 1 : 0),
  },
  cbsi: {
    winter: (v) => (v < 95 ? 3 : v < 98 ? 2 : v < 100 ? 1 : 0),
    spring: (v, p) => (v < 100 && v - p > 0 ? 3 : v <= 102 && v - p > 0 ? 2 : v - p > 0 ? 1 : 0),
    summer: (v, p) => (v >= 102 && v - p >= 0 ? 3 : v >= 100 ? 2 : v >= 98 ? 1 : 0),
    autumn: (v, p) => (v >= 100 && v - p < 0 ? 3 : v - p < 0 ? 2 : 0),
  },
  exports: {
    winter: (v, p) => (v < 0 ? 3 : v < 5 && v - p < 0 ? 2 : v < 10 && v - p < 0 ? 1 : 0),
    spring: (v, p) => (v >= 0 && v < 20 && v - p > 0 ? 3 : v >= 0 && v - p > 0 ? 2 : v - p > 0 ? 1 : 0),
    summer: (v, p) => (v >= 20 && v - p >= 0 ? 3 : v >= 10 ? 2 : v >= 0 ? 1 : 0),
    autumn: (v, p) => (v >= 0 && v - p <= -5 ? 3 : v - p < 0 ? 2 : 0),
  },
  gdp_qoq: {
    winter: (v) => (v <= 0 ? 3 : v < 0.3 ? 2 : v < 0.5 ? 1 : 0),
    spring: (v, p) => (v > 0 && v < 0.8 && v - p > 0 ? 3 : v - p > 0 ? 2 : 0),
    summer: (v, p) => (v >= 0.8 && v - p >= -0.3 ? 3 : v >= 0.5 ? 2 : v > 0 ? 1 : 0),
    autumn: (v, p) =>
      v > 0 && v - p <= -0.5 ? 3 : v > 0 && v - p < 0 ? 2 : v <= 0.5 && v - p < 0 ? 1 : 0,
  },
  retail: {
    winter: (v, p) => (v <= -1.5 ? 3 : v < 0 ? 2 : v < 0.5 && v - p < 0 ? 1 : 0),
    spring: (v, p) => (v >= 0 && v < 1.5 && v - p > 0 ? 3 : v >= 0 && v - p > 0 ? 2 : v - p > 0 ? 1 : 0),
    summer: (v) => (v >= 1.5 ? 3 : v >= 0.5 ? 2 : v >= 0 ? 1 : 0),
    autumn: (v, p) => (v < 0 && p >= 0 ? 3 : v < 0 && v - p < 0 ? 2 : v - p < -1 ? 1 : 0),
  },
  unemployment: {
    winter: (v, p) => (v - p >= 0.3 ? 3 : v - p >= 0.1 ? 2 : v >= 4 ? 1 : 0),
    spring: (v, p) => (v >= 3 && v - p < 0 ? 3 : v - p <= -0.3 ? 2 : v - p < 0 ? 1 : 0),
    summer: (v, p) => (v <= 2.7 && v - p <= 0.1 ? 3 : v <= 3.2 ? 2 : v <= 3.7 ? 1 : 0),
    autumn: (v, p) => (v <= 3.5 && v - p >= 0.2 ? 3 : v - p > 0 ? 2 : v > 3.5 ? 1 : 0),
  },
  employed: {
    winter: (v, p) => (v < 0 ? 3 : v < 50 && v - p < 0 ? 2 : v < 100 && v - p < 0 ? 1 : 0),
    spring: (v, p) => (v >= 0 && v < 150 && v - p > 0 ? 3 : v >= 0 && v - p > 0 ? 2 : v - p > 0 ? 1 : 0),
    summer: (v) => (v >= 150 ? 3 : v >= 100 ? 2 : v >= 50 ? 1 : 0),
    autumn: (v, p) => (v >= 0 && v - p <= -50 ? 3 : v - p < 0 ? 2 : 0),
  },
  cpi: {
    winter: (v, p) => (v < 1.5 && v - p < 0 ? 3 : v < 2 && v - p < 0 ? 2 : v - p <= -0.3 ? 1 : 0),
    spring: (v, p) => (v >= 1 && v <= 2.5 && v - p > 0 ? 3 : v <= 2.5 && v - p > 0 ? 2 : v < 2.5 ? 1 : 0),
    summer: (v, p) => (v >= 1.5 && v <= 2.5 && Math.abs(v - p) <= 0.2 ? 3 : v <= 3 ? 2 : v < 3.5 ? 1 : 0),
    autumn: (v, p) => (v >= 3 && v - p > 0 ? 3 : v >= 2.5 && v - p > 0 ? 2 : v >= 3 ? 1 : 0),
  },
  bok_rate: {
    winter: (v, p) => (v - p < 0 && v <= 2.5 ? 3 : v - p < 0 ? 2 : v <= 1.5 ? 1 : 0),
    spring: (v, p) => (v - p < 0 ? 3 : v <= 2.5 && Math.abs(v - p) < 0.001 ? 2 : 0),
    summer: (v, p) => (Math.abs(v - p) < 0.001 && v >= 2 && v <= 3.5 ? 3 : v >= 2 && v <= 3.5 ? 2 : 0),
    autumn: (v, p) => (v - p > 0 ? 3 : v >= 3 && Math.abs(v - p) < 0.001 ? 2 : v >= 3 ? 1 : 0),
  },
};

const LEGACY = { us: US_LEGACY, kr: KR_LEGACY };

/**
 * 엑셀 Scoring_Model 재현.
 * @param {'us'|'kr'} market
 * @param {Array} indicators fixtures/macro-*.json 의 indicators 배열
 */
function legacyRegimeTable(market, indicators) {
  const keys = MACRO_KEYS[market];
  const scorers = LEGACY[market];
  const rows = indicators.map((ind, i) => ({
    id: keys[i],
    weight: ind.weight,
    current: { winter: null, spring: null, summer: null, autumn: null },
    prior: { winter: null, spring: null, summer: null, autumn: null },
    complete: true,
  }));

  indicators.forEach((ind, i) => {
    const scorer = scorers[keys[i]];
    const v = num(ind.current);
    const p = num(ind.prior);
    const pp = num(ind.prior2);
    const row = rows[i];
    if (v === null || p === null) {
      row.complete = false;
      return;
    }
    for (const regime of REGIME_KEYS) {
      row.current[regime] = scorer[regime](v, p);
      if (pp !== null) row.prior[regime] = scorer[regime](p, pp);
    }
  });

  const weightTotal = rows.reduce((s, r) => s + (r.weight || 0), 0);
  const weighted = { current: {}, prior: {} };
  for (const regime of REGIME_KEYS) {
    weighted.current[regime] = rows.reduce((s, r) => s + (r.weight || 0) * (r.current[regime] ?? 0), 0);
    weighted.prior[regime] = rows.reduce((s, r) => s + (r.weight || 0) * (r.prior[regime] ?? 0), 0);
  }
  const toFitness = (w) => (weightTotal > 0 ? (w / (weightTotal * 3)) * 100 : 0);
  const fitness = { current: {}, prior: {} };
  for (const regime of REGIME_KEYS) {
    fitness.current[regime] = toFitness(weighted.current[regime]);
    fitness.prior[regime] = toFitness(weighted.prior[regime]);
  }
  const sumOf = (obj) => REGIME_KEYS.reduce((s, k) => s + obj[k], 0);
  const currentSum = sumOf(fitness.current);
  const priorSum = sumOf(fitness.prior);
  const share = { current: {}, prior: {} };
  for (const regime of REGIME_KEYS) {
    share.current[regime] = currentSum > 0 ? fitness.current[regime] / currentSum : 1 / REGIME_KEYS.length;
    share.prior[regime] = priorSum > 0 ? fitness.prior[regime] / priorSum : 1 / REGIME_KEYS.length;
  }

  // 엑셀: INDEX(...,MATCH(MAX(...))) → 동점이면 앞 국면(겨울→봄→여름→가을)이 이긴다.
  const argmax = (obj) => {
    let best = REGIME_KEYS[0];
    for (const k of REGIME_KEYS) if (obj[k] > obj[best]) best = k;
    return best;
  };
  const second = (obj) => {
    const sorted = [...REGIME_KEYS].sort((a, b) => obj[b] - obj[a]);
    const tie = sorted.length > 1 && obj[sorted[0]] === obj[sorted[1]];
    return { key: sorted[1], tie };
  };

  const topKey = argmax(fitness.current);
  const priorTopKey = argmax(fitness.prior);
  const secondInfo = second(fitness.current);
  const maxFitness = fitness.current[topKey];
  const secondFitness = fitness.current[secondInfo.key];

  return {
    weightTotal,
    rows,
    weighted,
    fitness,
    share,
    top: { key: topKey, label: labelOf(topKey), value: maxFitness },
    priorTop: { key: priorTopKey, label: labelOf(priorTopKey), value: fitness.prior[priorTopKey] },
    second: { key: secondInfo.key, label: labelOf(secondInfo.key), value: secondFitness, tie: secondInfo.tie },
    gapPoints: maxFitness - secondFitness,
    // 엑셀 B23: 2위/1위 ≥ 0.65 → '전환 감시'
    transition:
      maxFitness > 0 && secondFitness / maxFitness >= 0.65 ? '전환 감시' : '현재 국면 우세',
    transitionRatio: maxFitness > 0 ? secondFitness / maxFitness : 0,
    complete: rows.every((r) => r.complete),
  };
}

function labelOf(key) {
  const found = REGIMES.find((r) => r.key === key);
  return found ? found.label : key;
}

/* ------------------------------------------------------------------ *
 * 2. 4축 연속점수(6라운드 합의)
 * ------------------------------------------------------------------ */

/** 앵커 사이를 직선 보간하고 양 끝은 잘라낸다. */
function interp(anchors, x) {
  if (x === null || !Number.isFinite(x)) return null;
  const pts = [...anchors].sort((a, b) => a[0] - b[0]);
  if (x <= pts[0][0]) return pts[0][1];
  if (x >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
  for (let i = 1; i < pts.length; i += 1) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    if (x <= x1) {
      if (x1 === x0) return y1;
      const t = (x - x0) / (x1 - x0);
      return y0 + t * (y1 - y0);
    }
  }
  return pts[pts.length - 1][1];
}

/** 지표 1개의 연속신호(-1..+1). 값이 없으면 available=false. */
function indicatorSignal(market, key, ind, model = INDICATOR_MODEL[market][key]) {
  const v = num(ind.current);
  const p = num(ind.prior);
  if (v === null || !model) {
    return { key, available: false, level: null, momentum: null, signal: null, delta: null };
  }
  const level = interp(model.levelAnchors, v);
  const delta = p === null ? null : v - p;
  const momentum = delta === null ? 0 : interp(model.momentumAnchors, delta);
  const signal = clamp((1 - MOMENTUM_WEIGHT) * level + MOMENTUM_WEIGHT * momentum, -1, 1);
  return { key, available: true, level, momentum, signal, delta, axis: model.axis, cluster: model.cluster };
}

/**
 * 축 점수. 클러스터 상대비중(모델)으로 평균내고 -100..+100 으로 편다.
 * 가용 가중치가 minAvailability 미만이면 축 자체를 unavailable 로 돌려
 * '없는 데이터를 다른 지표로 부풀리는' 일을 막는다.
 */
function axisScores(market, indicators, extras = {}) {
  const keys = MACRO_KEYS[market];
  const signals = indicators.map((ind, i) => indicatorSignal(market, keys[i], ind));
  const clusters = AXIS_CLUSTERS[market];
  const axes = {};
  const overlays = {};

  const buildAxis = (axisName) => {
    const spec = clusters[axisName];
    if (!spec) return null;
    const clusterResults = [];
    for (const [clusterName, shareWeight] of Object.entries(spec)) {
      const members = signals.filter(
        (s) => s.available && s.cluster === clusterName && (INDICATOR_MODEL[market][s.key]?.axis === axisName),
      );
      const allMemberWeight = indicators
        .map((ind, i) => ({ ind, s: signals[i] }))
        .filter(({ s }) => INDICATOR_MODEL[market][s.key]?.axis === axisName && s.cluster === clusterName)
        .reduce((sum, { ind }) => sum + (ind.weight || 0), 0);
      const availableWeight = members.reduce((sum, m) => {
        const idx = keys.indexOf(m.key);
        return sum + (indicators[idx]?.weight || 0);
      }, 0);
      // 클러스터 구성지표 과반이 있어야 클러스터를 '있다'고 본다.
      const usable = allMemberWeight > 0 && availableWeight / allMemberWeight >= 0.5;
      let mean = null;
      let level = null;
      let momentum = null;
      if (usable) {
        const wsum = members.reduce((sum, m) => sum + (indicators[keys.indexOf(m.key)]?.weight || 0), 0);
        mean = members.reduce(
          (sum, m) => sum + m.signal * (indicators[keys.indexOf(m.key)]?.weight || 0),
          0,
        ) / wsum;
        level = members.reduce(
          (sum, m) => sum + m.level * (indicators[keys.indexOf(m.key)]?.weight || 0),
          0,
        ) / wsum;
        momentum = members.reduce(
          (sum, m) => sum + m.momentum * (indicators[keys.indexOf(m.key)]?.weight || 0),
          0,
        ) / wsum;
      }
      clusterResults.push({
        cluster: clusterName,
        shareWeight,
        available: usable,
        signal: mean,
        level,
        momentum,
        coverage: allMemberWeight > 0 ? availableWeight / allMemberWeight : 0,
      });
    }
    const totalShare = clusterResults.reduce((s, c) => s + c.shareWeight, 0);
    const availShare = clusterResults.filter((c) => c.available).reduce((s, c) => s + c.shareWeight, 0);
    const availability = totalShare > 0 ? availShare / totalShare : 0;
    const usable = availability >= AXIS_RULES.minAvailability;
    if (!usable) {
      return { available: false, score: null, level: null, momentum: null, availability, clusters: clusterResults };
    }
    const used = clusterResults.filter((c) => c.available);
    const score = used.reduce((s, c) => s + c.signal * c.shareWeight, 0) / availShare;
    const level = used.reduce((s, c) => s + c.level * c.shareWeight, 0) / availShare;
    const momentum = used.reduce((s, c) => s + c.momentum * c.shareWeight, 0) / availShare;
    return {
      available: true,
      score: clamp(score * 100, -100, 100),
      level: clamp(level * 100, -100, 100),
      momentum: clamp(momentum * 100, -100, 100),
      availability,
      partial: availability < 0.999,
      clusters: clusterResults,
    };
  };

  for (const axis of DECISION_AXES) {
    if (axis === 'credit' && market === 'kr') {
      // 한국 신용축 보강: 엑셀에 없던 축. 수동 입력(회사채 스프레드)이 있을 때만 산다.
      const spread = num(extras.creditSpread);
      if (spread === null) {
        axes.credit = {
          available: false,
          score: null,
          availability: 0,
          manual: true,
          note: '한국 신용 스프레드(회사채 3년 AA− − 국고3년) 수동 입력이 없어 축을 비웁니다.',
          clusters: [],
        };
      } else {
        const s = clamp(interp(
          [
            [0.5, 0.8],
            [0.8, 0.4],
            [1.2, 0],
            [1.8, -0.5],
            [2.5, -1],
          ],
          spread,
        ), -1, 1);
        axes.credit = {
          available: true,
          score: s * 100,
          level: s * 100,
          momentum: 0,
          availability: 1,
          manual: true,
          partial: false,
          clusters: [{ cluster: 'manualSpread', shareWeight: 1, available: true, signal: s }],
        };
      }
      continue;
    }
    if (axis === 'profit') {
      // 이익축: Fundamental_Gates 의 Earnings 신호를 모아 쓴다(분기 입력).
      const f = extras.profit;
      if (!f || !f.available) {
        axes.profit = {
          available: false,
          score: null,
          availability: f ? f.availability : 0,
          note: f?.note ?? 'EPS Revision·Forward EPS Growth 입력이 없어 이익축을 비웁니다.',
          clusters: [],
        };
      } else {
        axes.profit = {
          available: true,
          score: clamp(f.score * 100, -100, 100),
          level: clamp(f.score * 100, -100, 100),
          momentum: 0,
          availability: f.availability,
          partial: f.availability < 0.999,
          clusters: [{ cluster: 'fundamentals', shareWeight: 1, available: true, signal: f.score }],
        };
      }
      continue;
    }
    axes[axis] = buildAxis(axis);
  }

  for (const axis of OVERLAY_AXES) {
    overlays[axis] = buildAxis(axis);
  }

  return { signals, axes, overlays };
}

/** 축 방향 요약: 전환 판정에 쓰는 최소한의 표. */
function axisDirections(axes, threshold = AXIS_RULES.minAbsSignal) {
  const out = {};
  for (const axis of DECISION_AXES) {
    const a = axes[axis];
    if (!a || !a.available) {
      out[axis] = 'none';
      continue;
    }
    if (a.score > threshold) out[axis] = 'up';
    else if (a.score < -threshold) out[axis] = 'down';
    else out[axis] = 'flat';
  }
  return out;
}

return { legacyRegimeTable, labelOf, interp, indicatorSignal, axisScores, axisDirections };
})();

/* ---- gates.js ---- */
const gates = (() => {
  const { FRESHNESS, GATE_RULES, STOP_LIST, stopListFor, CASH_PARK_NOTE } = model;
/**
 * macro-cycle-pwa / engine/gates.js
 *
 * 데이터 품질 → 모멘텀 → 이익·밸류에이션 → Signal Gate → Stop List.
 * 엑셀 V3.1 의 판정 규칙을 그대로 옮기되, 6라운드에서 합의한 코드 가드를 끼워 넣었다.
 *  - 음수·0 P/E 차단(적자 ETF를 '저평가 +1'로 만들지 않는다)
 *  - 결측을 다른 ETF로 재분배하지 않는다(차단분은 현금성 대기로)
 *  - 경계 등호를 문서화하고 >= 로 확정
 */


const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);

/* ------------------------------------------------------------------ *
 * 1) 데이터 품질 — 엑셀 Macro_Input L/M열, V3_Control B6
 * ------------------------------------------------------------------ */

function daysBetween(asOf, dateStr) {
  if (!dateStr) return null;
  const a = new Date(`${asOf}T00:00:00Z`);
  const b = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  return Math.round((a.getTime() - b.getTime()) / 86400000);
}

function freshnessOf(obsDate, allowDays, asOf) {
  if (!obsDate) return { status: 'DATE INPUT', elapsed: null, obsMonth: null, boundary: false };
  const elapsed = daysBetween(asOf, obsDate);
  if (elapsed === null) return { status: 'DATE INPUT', elapsed: null, obsMonth: null, boundary: false };
  const obsMonth = String(obsDate).slice(0, 7);
  /* 23라운드 ⑤ — 경과일이 하용일수와 '정확히 같은 날'을 경계로 따로 표시한다.
   *  경계는 여전히 FRESH(판정 가능)이고, D+(allowDays+1)부터 기존 WATCH 경로로 넘어간다.
   *  판정 결과는 바뀌지 않는다(표시만). */
  const boundary = elapsed === allowDays;
  if (elapsed <= allowDays) return { status: 'FRESH', elapsed, obsMonth, boundary };
  if (elapsed <= allowDays * FRESHNESS.watchFactor) return { status: 'WATCH', elapsed, obsMonth, boundary: false };
  return { status: 'STALE', elapsed, obsMonth, boundary: false };
}

/**
 * 판정 기준월 — 지표들의 관측월 중 가장 많이 겹치는 달(동률이면 최근 달).
 *  C1: 엑셀 스냅숏은 10월 지표가 다수이고, GDP(9월)·일별 신용지표(11월)처럼
 *  관측월이 다른 지표가 섞여 있다. '오늘'이 아니라 이 달을 기준월로 표기한다.
 */
function verdictMonthOf(rows) {
  const counts = {};
  for (const r of rows) {
    if (!r.obsMonth) continue;
    counts[r.obsMonth] = (counts[r.obsMonth] || 0) + 1;
  }
  let best = null;
  for (const [m, n] of Object.entries(counts)) {
    if (!best || n > best.n || (n === best.n && m > best.m)) best = { m, n };
  }
  return best ? best.m : null;
}

function dataQuality(market, indicators, asOf, snapshot = null) {
  // 판정 기준월을 먼저 정하고, 모든 행에 같은 값으로 적는다(행마다 다른 관측월은 obsMonth 로 따로 보인다).
  const obsMonths = indicators.map((ind) => (ind.obsDate ? String(ind.obsDate).slice(0, 7) : null));
  const verdictMonth = verdictMonthOf(obsMonths.map((m) => ({ obsMonth: m }))) || String(asOf || '').slice(0, 7) || null;
  const rows = indicators.map((ind) => {
    const f = freshnessOf(ind.obsDate, ind.allowDays ?? 45, asOf);
    return {
      id: ind.id,
      label: ind.label,
      obsDate: ind.obsDate,
      allowDays: ind.allowDays,
      refMonth: verdictMonth,
      /* 18라운드 ⑤ — 자동 수집 7개와 수동 3개를 행마다 구분한다(수집일도 지표별로 다르다). */
      auto: Boolean(ind.auto),
      autoSource: ind.autoSource || ind.source || null,
      collectedAt: ind.collectedAt || (snapshot && snapshot.collectedAt) || null,
      collectedKind: (snapshot && snapshot.kind) || null,
      releaseDate: ind.releaseDate || null,
      nextRelease: ind.nextRelease || null,
      ...f,
    };
  });
  const count = (s) => rows.filter((r) => r.status === s).length;
  const stale = count('STALE');
  const watch = count('WATCH');
  const dateInput = count('DATE INPUT');
  /* 23라운드 ⑤ — 하용일수 경계에 걸친 지표 목록(표시용). LOW/MEDIUM 판정에는 넣지 않는다. */
  const boundaryRows = rows.filter((r) => r.boundary).map((r) => ({ id: r.id, label: r.label, obsMonth: r.obsMonth, elapsed: r.elapsed, allowDays: r.allowDays }));
  let quality = 'HIGH';
  if (dateInput > 0 || stale >= FRESHNESS.lowStaleCount) quality = 'LOW';
  else if (stale === 1 || watch >= FRESHNESS.mediumWatchCount) quality = 'MEDIUM';
  return {
    market,
    asOf,
    quality,
    verdictMonth,
    snapshot: snapshot || null,
    counts: { FRESH: count('FRESH'), WATCH: watch, STALE: stale, 'DATE INPUT': dateInput },
    boundary: boundaryRows,
    freshRatio: rows.length ? count('FRESH') / rows.length : 0,
    rows,
    locked: quality === 'LOW',
    note:
      quality === 'LOW'
        ? '관측일 누락 또는 STALE 누적 → 최종 실행단계를 WATCH로 잠급니다. 매수부터 하지 말고 J열 날짜·최신값을 점검하세요.'
        : null,
  };
}

/* ------------------------------------------------------------------ *
 * 2) 모멘텀 — 엑셀 Momentum J열
 * ------------------------------------------------------------------ */

function momentumVerdict(price, ma50, ma200) {
  const c = num(price);
  const m50 = num(ma50);
  const m200 = num(ma200);
  if (!c || !m50 || !m200) return { verdict: '입력 필요', score: 0 };
  if (c > m50 && m50 > m200) return { verdict: '강세', score: 1 };
  if (c < m200 && m50 < m200) return { verdict: '약세', score: -1 };
  return { verdict: '중립', score: 0 };
}

function momentumTable(rows) {
  return rows.map((r) => {
    const v = momentumVerdict(r.price, r.ma50, r.ma200);
    const rangePos =
      num(r.high52) && num(r.low52) && r.high52 !== r.low52 && num(r.price)
        ? (r.price - r.low52) / (r.high52 - r.low52)
        : null;
    return { ...r, verdict: v.verdict, score: v.score, rangePosition: rangePos };
  });
}

/* ------------------------------------------------------------------ *
 * 3) Fundamental Gates — 엑셀 Fundamental_Gates F/H/L/N열
 * ------------------------------------------------------------------ */

function earningsGate(row) {
  const gateType = (row.gateType || 'NON-EQUITY').toUpperCase();
  if (gateType !== 'EQUITY') return { value: 0, raw: null, reason: 'NON-EQUITY(주식형 아님) → 중립 0' };
  const rev = num(row.epsRevision3m);
  const growth = num(row.fwdEpsGrowth);
  if (rev === null || growth === null) {
    return { value: 0, raw: null, missing: true, reason: 'EPS Revision·Forward EPS Growth 결측 → 중립 0' };
  }
  const { epsRevisionMin, fwdGrowthMin } = GATE_RULES.earningsPositive;
  const { epsRevisionMax, fwdGrowthMax } = GATE_RULES.earningsNegative;
  if (rev >= epsRevisionMin && growth > fwdGrowthMin) return { value: 1, raw: 1, reason: 'EPS Revision ≥ 0 & 성장 > 0' };
  if (rev <= epsRevisionMax || growth < fwdGrowthMax) return { value: -1, raw: -1, reason: 'EPS Revision ≤ −2 또는 성장 < 0' };
  return { value: 0, raw: 0, reason: '그 외 → 중립 0' };
}

/**
 * 밸류에이션. 6라운드 코드 가드:
 *  - Forward P/E ≤ 0 (적자) → 판정 불가·중립. (음수를 나누면 비율이 음수가 되어 '저평가'로 뒤집히는 버그 차단)
 *  - 5Y 중앙값 ≤ 0 또는 결측 → 중립.
 */
function valuationGate(row) {
  const gateType = (row.gateType || 'NON-EQUITY').toUpperCase();
  if (gateType !== 'EQUITY') return { value: 0, ratio: null, reason: 'NON-EQUITY → 중립 0' };
  const pe = num(row.fwdPE);
  const median = num(row.medianPE5y);
  if (pe === null || median === null) {
    return { value: 0, ratio: null, missing: true, reason: 'Forward P/E 또는 5Y 중앙값 결측 → 중립 0' };
  }
  if (pe <= 0) {
    return { value: 0, ratio: null, guarded: true, reason: 'Forward P/E ≤ 0(적자) → 판정 불가·중립 0 (저평가 판정 금지)' };
  }
  if (median <= 0) {
    return { value: 0, ratio: null, guarded: true, reason: '5Y Median P/E ≤ 0 → 판정 불가·중립 0' };
  }
  const ratio = pe / median;
  if (ratio <= GATE_RULES.valuationCheap) return { value: 1, ratio, reason: 'P/E ÷ 5Y 중앙 ≤ 0.90' };
  if (ratio >= GATE_RULES.valuationExpensive) return { value: -1, ratio, reason: 'P/E ÷ 5Y 중앙 ≥ 1.15' };
  return { value: 0, ratio, reason: '0.90 초과 1.15 미만 → 중립 0' };
}

function fundamentalTable(rows, overrides = {}) {
  return rows.map((row) => {
    const o = overrides[row.symbol] || {};
    const e = earningsGate(row);
    const v = valuationGate(row);
    const earningsFinal = num(o.earningsOverride) ?? e.value;
    const valuationFinal = num(o.valuationOverride) ?? v.value;
    return {
      symbol: row.symbol,
      role: row.role,
      gateType: row.gateType,
      earnings: earningsFinal,
      valuation: valuationFinal,
      earningsAuto: e,
      valuationAuto: v,
      overridden: num(o.earningsOverride) !== null || num(o.valuationOverride) !== null,
      fwdPE: num(row.fwdPE),
      medianPE5y: num(row.medianPE5y),
    };
  });
}

/** 이익축 재료: 주식형 ETF 의 Earnings 신호 평균(가용 비율 함께).
 *
 * 23라운드(합의 C — CPATAX A안) — 종목 EPS Revision·Forward EPS Growth 가 50% 미만으로
 * 차 있으면 `fallback`(거시 기업이익 FRED CPATAX, 분기 2개월 지연)으로 축을 채운다.
 *  - 50% 이상 차 있으면 **기존 종목 EPS 를 우선**한다(폴백을 쓰지 않는다).
 *  - 폴백 값은 `available:true · availability:0 · fallback:true` 로 돌려주고, score 는 0~1 로 정규화한다.
 *  - 이 값은 **표시용**이다. 실행단계(decideStage)의 agreement 는 폴백 제외 버전으로 계산한다(engine/index.js).
 */
function profitAxisInput(fundamentals, fallback = null) {
  const equity = fundamentals.filter((f) => (f.gateType || '').toUpperCase() === 'EQUITY');
  if (!equity.length) {
    return { available: false, availability: 0, score: 0, note: '주식형 ETF 가 없습니다.' };
  }
  const withData = equity.filter((f) => f.earningsAuto.raw !== null && f.earningsAuto.raw !== undefined);
  const availability = withData.length / equity.length;
  if (availability < 0.5) {
    const fb = usableFallback(fallback);
    if (fb) {
      return {
        available: true,
        availability: 0,
        score: fb.score / 100,
        fallback: true,
        sample: 0,
        source: fb.source || 'FRED CPATAX',
        fallbackInfo: fb,
        note:
          `EPS Revision·Forward EPS Growth 입력이 ${Math.round(availability * 100)}%뿐이라 ` +
          `거시 기업이익(${fb.source || 'FRED CPATAX'}·분기 ${fb.delayMonths == null ? 2 : fb.delayMonths}개월 지연) 대체 적용`,
      };
    }
    return {
      available: false,
      availability,
      score: 0,
      note: `EPS Revision·Forward EPS Growth 입력이 ${Math.round(availability * 100)}%뿐이라 이익축을 비웁니다(분기 입력).`,
    };
  }
  const mean = withData.reduce((s, f) => s + f.earningsAuto.raw, 0) / withData.length;
  return { available: true, availability, score: mean, note: null, sample: withData.length };
}

/** 폴백 입력이 실제로 쓸 수 있는 값인지 확인한다(0 은 유효한 '중립'이 아니라 '미집계'다 — 23라운드 ⑧). */
function usableFallback(fallback) {
  if (!fallback || typeof fallback !== 'object') return null;
  const score = num(fallback.score);
  if (score === null || score === 0) return null;
  return fallback;
}

/* ------------------------------------------------------------------ *
 * 4) Signal Gate — 엑셀 Signal_Gates H/I/J/K열
 * ------------------------------------------------------------------ */

function gateScore(earnings, momentum, valuation) {
  const e = num(earnings) ?? 0;
  const m = num(momentum) ?? 0;
  const v = num(valuation) ?? 0;
  const raw =
    GATE_RULES.base +
    GATE_RULES.earningsWeight * e +
    GATE_RULES.momentumWeight * m +
    GATE_RULES.valuationWeight * v;
  return Math.max(0, Math.min(100, raw));
}

function gateVerdict(role, earnings, momentum, score) {
  if (role === 'CORE') return 'CORE'; // CORE는 Gate로 신규 확대를 막지 않는다(엑셀 I4 텍스트 고정)
  const e = num(earnings) ?? 0;
  const m = num(momentum) ?? 0;
  if (e === -1 && m === -1) return 'BLOCK';
  if (score >= GATE_RULES.passScore) return 'PASS';
  if (score < GATE_RULES.cautionScore) return 'CAUTION';
  return 'NEUTRAL';
}

/**
 * 한 ETF 의 Gate 목표비중.
 *  - 전략목표 ≤ 현재비중(감축)이면 Gate 가 막지 않는다.
 *  - BLOCK 은 현재비중까지만, CAUTION 은 증가분의 절반만.
 */
function gateTargetFor({ role, currentPct, strategyPct, earnings, momentum, valuation, verdict }) {
  const c = currentPct || 0;
  const d = strategyPct || 0;
  const score = gateScore(earnings, momentum, valuation);
  const v = verdict || gateVerdict(role, earnings, momentum, score);
  if (d <= c) return { target: d, verdict: v, score, constrained: false };
  if (v === 'BLOCK') return { target: c, verdict: v, score, constrained: true };
  if (v === 'CAUTION') {
    return { target: c + (d - c) * GATE_RULES.cautionScale, verdict: v, score, constrained: true };
  }
  return { target: d, verdict: v, score, constrained: false };
}

/**
 * Signal Gate 표 전체 + 현금성 대기로 밀린 비중 처리.
 * 엑셀: SGOV(또는 KOFR) K = J + MAX(0, 100 − SUM(J))
 * 6라운드 가드: 밀린 비중은 '다른 ETF'로 재분배하지 않고 현금성 대기로만 간다.
 */
function signalGates({ etfs, currentWeights, strategyWeights, fundamentals, momentum, cashParkKey }) {
  const fmap = new Map(fundamentals.map((f) => [f.symbol, f]));
  const mmap = new Map(momentum.map((m) => [m.symbol, m]));
  const rows = etfs.map((etf) => {
    const f = fmap.get(etf.key);
    const m = mmap.get(etf.key);
    const earnings = f ? f.earnings : 0;
    const valuation = f ? f.valuation : 0;
    const momentumScore = m ? m.score : 0;
    const currentPct = currentWeights[etf.key] ?? 0;
    const strategyPct = strategyWeights[etf.key] ?? 0;
    const gateType = (f?.gateType || 'NON-EQUITY').toUpperCase();
    const gt = gateTargetFor({
      role: etf.role,
      currentPct,
      strategyPct,
      earnings,
      momentum: momentumScore,
      valuation,
    });
    // 무주식(채권·금·현금)은 Earnings·Valuation 입력 대상이 아니다.
    //  → 모멘텀만으로 목표를 절반 깎지 않도록 NEUTRAL 로 고정한다(직투·한국 시트의 처리와 일치).
    const isEquity = gateType === 'EQUITY';
    const verdict = isEquity ? gt.verdict : etf.role === 'CORE' ? 'CORE' : 'NEUTRAL';
    const target = isEquity ? gt.target : strategyPct;
    return {
      etf: etf.key,
      name: etf.name,
      role: etf.role,
      gateType,
      currentPct,
      strategyPct,
      earnings,
      momentum: momentumScore,
      momentumVerdict: m ? m.verdict : '입력 필요',
      valuation,
      gateScore: gt.score,
      verdict,
      primaryPct: target,
      finalPct: target,
      constrained: isEquity && gt.constrained,
      missing: {
        earnings: Boolean(f && f.earningsAuto.missing),
        valuation: Boolean(f && f.valuationAuto.missing),
        momentum: !m || m.verdict === '입력 필요',
      },
    };
  });

  const primarySum = rows.reduce((s, r) => s + r.primaryPct, 0);
  const deficit = Math.max(0, 100 - primarySum);
  const park = rows.find((r) => r.etf === cashParkKey);
  if (park && deficit > 1e-9) park.finalPct = park.primaryPct + deficit;
  const finalSum = rows.reduce((s, r) => s + r.finalPct, 0);

  return {
    rows,
    totals: { current: sum(rows, 'currentPct'), strategy: sum(rows, 'strategyPct'), primary: primarySum, final: finalSum },
    parkedPct: park ? deficit : 0,
    parkKey: cashParkKey,
    parkNote: CASH_PARK_NOTE[cashParkKey] || null,
    totalOk: Math.abs(finalSum - 100) < 1e-6,
    // Gate 로 막혀 목표에 못 미친 정도(현금성 대기로 간 비중)
    blockedPct: rows.reduce((s, r) => s + Math.max(0, r.strategyPct - r.primaryPct), 0),
  };
}

function sum(rows, field) {
  return rows.reduce((s, r) => s + (r[field] || 0), 0);
}

/* ------------------------------------------------------------------ *
 * 5) Stop List — 매수 Hard Lock / 매도 대피 플레이북
 * ------------------------------------------------------------------ */

/** @param {object} answers 5문항 답
 *  @param {'us'|'kr'} market  계좌 시장 — 3번 문항 문구가 시장별로 다르다(19라운드 P0-2). */
function evaluateStopList(answers = {}, market = 'us') {
  const answerOf = (id) => {
    const a = answers[id];
    if (!a) return 'unchecked';
    if (a.value === 'yes' || a.value === 'no' || a.value === 'unchecked') return a.value;
    if (a.checked === true) return 'yes';
    if (a.checked === false) return 'no';
    return 'unchecked';
  };
  const items = stopListFor(market).map((q) => {
    const answer = answerOf(q.id);
    return {
      ...q,
      answer,
      checked: answer === 'yes',
      unanswered: answer === 'unchecked',
      reason: answers[q.id]?.reason || '',
    };
  });
  const yes = items.filter((i) => i.checked);
  const unchecked = items.filter((i) => i.unanswered);
  const complete = unchecked.length === 0;
  return {
    items,
    yesCount: yes.length,
    uncheckedCount: unchecked.length,
    complete,
    buyLocked: yes.length > 0,
    sellAllowed: true,
    headline:
      yes.length > 0
        ? `Stop List ${yes.length}개 해당 → 오늘 매수·비중확대는 잠깁니다(매도·축소만 가능).`
        : !complete
          ? `Stop List ${unchecked.length}개 미점검 — 점검을 마치기 전에는 매매를 확정하지 않습니다.`
          : 'Stop List 5개 모두 점검 완료·해당 없음 → 계획된 리밸런싱을 진행할 수 있습니다.',
  };
}

return { daysBetween, freshnessOf, verdictMonthOf, dataQuality, momentumVerdict, momentumTable, earningsGate, valuationGate, fundamentalTable, profitAxisInput, gateScore, gateVerdict, gateTargetFor, signalGates, evaluateStopList };
})();

/* ---- state-machine.js ---- */
const stateMachine = (() => {
  const { AXIS_RULES, EXEC_RULES, EVACUATION_RULES, CORE_DECISION_AXES } = model;
  const { axisDirections } = scoring;
/**
 * macro-cycle-pwa / engine/state-machine.js
 *
 * HOLD → WATCH → CONFIRM(차이의 40%) → IMPLEMENT.
 * 엑셀 V3_Control 의 상태 규칙을 뼈대로 두고, 6라운드 합의의
 * '3축 동방향 + 1·2위 격차 + 2개월 지속' 조건과 Stop List 안전장치를 얹었다.
 *
 * 입력은 전부 순수 값이다(현재 시각·네트워크 없음) → 테스트 가능.
 */



/**
 * 국면 판정: 성장 축의 '레벨'과 '방향(모멘텀)' 2×2 (매뉴얼 p.11).
 * growth 축을 쓸 수 없으면 엑셀 가중합 1위를 그대로 쓰고 그 사실을 표시한다.
 */
function regimeFromAxes({ axes, legacyTop }) {
  const growth = axes?.growth;
  if (!growth || !growth.available) {
    return {
      key: legacyTop.key,
      label: legacyTop.label,
      basis: 'legacy-fallback',
      note: '성장 축을 계산할 수 없어 엑셀 가중합 1위 국면을 그대로 씁니다.',
    };
  }
  const directions = axisDirections(axes);
  const ups = Object.values(directions).filter((d) => d === 'up').length;
  const downs = Object.values(directions).filter((d) => d === 'down').length;
  const improving = ups >= downs;
  const levelHigh = growth.level >= 0;
  let key;
  if (levelHigh && improving) key = 'summer';
  else if (levelHigh && !improving) key = 'autumn';
  else if (!levelHigh && improving) key = 'spring';
  else key = 'winter';
  const label = { winter: '겨울(침체)', spring: '봄(회복)', summer: '여름(확장)', autumn: '가을(둔화)' }[key];
  return { key, label, basis: 'axes', levelHigh, improving, ups, downs, directions };
}

/** 같은 방향으로 움직이는 축 개수(|점수| ≥ minAbsSignal). */
function agreement(axes) {
  const dirs = axisDirections(axes);
  const up = Object.entries(dirs).filter(([, d]) => d === 'up').map(([k]) => k);
  const down = Object.entries(dirs).filter(([, d]) => d === 'down').map(([k]) => k);
  const dominant = up.length >= down.length ? 'up' : 'down';
  const count = dominant === 'up' ? up.length : down.length;
  const availableAxes = Object.values(dirs).filter((d) => d !== 'none').length;
  /* 27라운드 A — '일치도(count/availableAxes)' 와 '데이터 충족률(핵심 3축 중 몇 축이 있는가)'을
   * 섬어 적기 위한 값. 이익(profit) 축은 23라운드에서 더한 보완축이라 분모에서 빼고 따로 적늁다.
   * (한국 계좌: 성장·고용만 있고 신용은 수동 스프레드가 없어 미연동 → 일치도 2/2축 · 충족률 2/3축) */
  const coreAxes = CORE_DECISION_AXES.length;
  const coreAvailable = CORE_DECISION_AXES.filter((a) => dirs[a] !== 'none').length;
  const profitAvailable = dirs.profit !== 'none';
  // 6라운드: 3축 동방향이 원칙. 단 축이 2개만 살아 있을 때는 그 2개 일치로 판정하고
  // '축 부족'은 경고로 따로 남긴다(없는 데이터로 3축을 만들지 않는다).
  const required = Math.min(AXIS_RULES.agreementMinAxes, availableAxes);
  const ok = availableAxes >= 2 && count >= required;
  return { count, dominant, up, down, dirs, availableAxes, required, ok, coreAxes, coreAvailable, profitAvailable };
}

/**
 * 실행단계 결정.
 * @param {object} p
 * @param {object} p.now            { regime, second, gapPoints, legacyTransition }
 * @param {object} p.prior          State_Log 이전월 스냅샷 { stage, regime, second, asOf, persistence }
 * @param {object} p.dataQuality    gates.dataQuality() 결과
 * @param {object} p.agreement      agreement() 결과
 * @param {object} p.stopList       evaluateStopList() 결과
 * @param {object} [p.manualStage]  사용자가 넣은 예외 단계 { stage, reason, expiresAt }
 * @param {object} [p.evacuation]   { active, reason, expiresAt, dailyFraction }
 */
function decideStage({ now, prior, dataQuality, agreement: agr, stopList, manualStage, evacuation, rules = AXIS_RULES }) {
  const reasons = [];
  const flags = [];
  const priorStage = prior && prior.stage ? prior.stage : 'HOLD';
  const priorRegime = prior && prior.regime ? prior.regime : null;

  // 1) 전환 신호
  const regimeChanged = priorRegime !== null && now.regime.key !== regimeKey(priorRegime);
  const gapThin = now.gapPoints !== null && now.gapPoints < rules.minGapPoints;
  const weakAgreement = !agr.ok;
  const legacyWatch = now.legacyTransition === '전환 감시';
  const transition = regimeChanged || gapThin;

  if (regimeChanged) reasons.push(`국면이 지난달(${priorRegime})과 다릅니다 → 전환 의심`);
  if (gapThin) reasons.push(`1·2위 적합도 격차 ${fmt(now.gapPoints)}점 < ${rules.minGapPoints}점 기준 → 우위 약함`);
  if (legacyWatch) {
    flags.push({ code: 'TRANSITION_WATCH', text: '2위/1위 적합도 비율이 65% 이상입니다(엑셀 기준 \'전환 감시\'). 다음 국면 후보를 함께 보세요.' });
  }
  if (weakAgreement) {
    flags.push({
      code: 'WEAK_AGREEMENT',
      text: `같은 방향 축이 ${agr.count}개(가용 ${agr.availableAxes}개)로 3축 일치에 못 미칩니다. 확정이 아니라 조건부 WATCH로 봅니다.`,
    });
  }

  // 2) 같은 전환 신호가 지난달에도 있었는지(2개월 지속)
  //    엑셀 B9: 이전월 WATCH 이고 (주국면=이전 국면 또는 주국면=이전 2위국면) 이면 CONFIRM.
  const sameAsPriorRegime = priorRegime !== null && now.regime.label === priorRegime;
  const priorSecond = prior && prior.second ? prior.second : null;
  const matchesPriorSecond = priorSecond !== null && now.regime.label === priorSecond;
  const persistence = transition ? (priorStage === 'WATCH' && (sameAsPriorRegime || matchesPriorSecond) ? 2 : 1) : 0;
  const persisted = persistence >= rules.persistenceMonths;

  // 3) 단계 전이
  let stage;
  let basis;
  if (dataQuality.locked) {
    stage = 'WATCH';
    basis = 'DATA_LOCK';
    reasons.unshift('데이터 품질 LOW → 최종 실행단계 WATCH 잠금(엑셀 V3_Control B11 규칙)');
  } else if (priorStage === 'CONFIRM' || priorStage === 'IMPLEMENT') {
    if (!regimeChanged) {
      stage = 'IMPLEMENT';
      basis = 'UPTREND';
      reasons.push(`이전 단계 ${priorStage} + 국면 유지 → IMPLEMENT(목표까지 실행)`);
    } else {
      stage = 'WATCH';
      basis = 'REVERSAL';
      reasons.push('국면이 바뀌어 이전 단계를 이어가지 않고 WATCH로 되돌립니다.');
    }
  } else if (transition) {
    if (priorStage === 'WATCH' && persisted) {      stage = 'CONFIRM';
      basis = 'PERSISTED';
      reasons.push(`WATCH가 ${persistence}개월째 같은 신호 → CONFIRM(차이의 ${Math.round(EXEC_RULES.confirmRate * 100)}%만 실행)`);
    } else {
      stage = 'WATCH';
      basis = 'NEW_SIGNAL';
      reasons.push('전환 신호가 새로 생김 → WATCH(매매 보류·관찰)');
    }
  } else {
    stage = 'HOLD';
    basis = 'NO_SIGNAL';
    reasons.push('뚜렷한 전환 신호가 없음 → HOLD(밴드를 넘는 차이는 조정 가능)');
  }

  // 4) 수동 단계(예외) — LOW 잠금은 뚫지 못한다.
  let manualApplied = false;
  if (manualStage && manualStage.stage) {
    if (dataQuality.locked && manualStage.stage !== 'WATCH') {
      flags.push({
        code: 'MANUAL_BLOCKED',
        text: `수동 단계 ${manualStage.stage}는 적용하지 않았습니다. 데이터 품질 LOW에서는 WATCH 잠금이 우선합니다.`,
      });
    } else {
      stage = manualStage.stage;
      manualApplied = true;
      basis = 'MANUAL';
      reasons.push(`사용자 예외 단계 ${manualStage.stage} 적용(${manualStage.reason || '사유 미기재'}, 만료 ${manualStage.expiresAt || '미설정'})`);
      if (!manualStage.expiresAt) {
        flags.push({ code: 'NO_EXPIRY', text: '예외 단계에 만료일이 없습니다. 대체통제 원칙상 만료일을 정하세요.' });
      }
    }
  }

  // 5) Stop List / 대피 모드
  const buyLocked = Boolean(stopList?.buyLocked) || Boolean(evacuation?.active);
  if (stopList?.buyLocked) {
    flags.push({ code: 'STOPLIST_LOCK', text: stopList.headline });
  }
  if (evacuation?.active) {
    flags.push({
      code: 'EVACUATION',
      text: `대피 플레이북 가동: 매도는 ${EVACUATION_RULES.allowedTargets.includes('cashPark') ? '현금성 대기' : ''} 방향으로만, 하루 ${Math.round((evacuation.dailyFraction ?? EVACUATION_RULES.maxDailyFraction) * 100)}% 한도. 사유·만료일 기록 필요.`,
    });
  }

  return {
    stage,
    basis,
    reasons,
    flags,
    transition,
    regimeChanged,
    persistence,
    buyLocked,
    sellAllowed: true,
    manualApplied,
    priorStage,
    lockedByDataQuality: dataQuality.locked,
  };
}

function regimeKey(label) {
  const map = { '겨울(침체)': 'winter', '봄(회복)': 'spring', '여름(확장)': 'summer', '가을(둔화)': 'autumn' };
  return map[label] || label;
}

const fmt = (x) => (typeof x === 'number' ? x.toFixed(1) : String(x));

/**
 * 단계별 실행목표.
 *  HOLD / IMPLEMENT : Gate 목표까지
 *  CONFIRM          : 현재 + 40% × (Gate 목표 − 현재)
 *  WATCH            : 현재비중으로 잠금 (매수·매도 모두 보류)
 *  buyLocked        : 증가만 막고 축소는 허용
 *  evacuation       : 현금성 대기 방향 매도만 허용
 */
function executionTargets({ stage, rows, buyLocked, evacuation, cashParkKey }) {
  const out = rows.map((r) => {
    const target = r.finalPct;
    let exec = target;
    let mode = 'full';
    if (stage === 'WATCH') {
      exec = r.currentPct;
      mode = 'frozen';
    } else if (stage === 'CONFIRM') {
      exec = r.currentPct + EXEC_RULES.confirmRate * (target - r.currentPct);
      mode = 'confirm40';
    }
    if (buyLocked && exec > r.currentPct) {
      exec = r.currentPct;
      mode = 'buy_locked';
    }
    if (evacuation?.active) {
      // 대피: 현금성 대기만 늘리고 나머지는 줄이기만 허용
      const isPark = r.etf === cashParkKey;
      if (!isPark && exec > r.currentPct) {
        exec = r.currentPct;
        mode = 'evacuation';
      }
    }
    return { ...r, execPct: exec, mode };
  });
  return out;
}

return { regimeFromAxes, agreement, decideStage, executionTargets };
})();

/* ---- portfolio.js ---- */
const portfolio = (() => {
  const { REGIMES, REGIME_KEYS, EXEC_RULES, CASH_PARK_NOTE } = model;
/**
 * macro-cycle-pwa / engine/portfolio.js
 *
 * 배분·한도·리밸런싱 계산. 엑셀 Allocation_Model / V3_Control / 운용계산 시트를 옮기고
 * 6라운드 코드 가드를 넣었다.
 *  - 합계 100% 검증 (반올림·잔차 처리 포함)
 *  - SGOV/KOFR(현금성 대기)는 비CORE 단일 15% 상한의 예외 + 환위험 표기
 *  - 결측·차단 비중은 다른 ETF로 재분배하지 않는다
 *  - 정수주 반올림 후 현금이 음수가 되면 매수를 줄여 보고한다
 */


const round = (x, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

/** 국면 비중 × 국면별 기본배분 = 전략목표 (엑셀 SUMPRODUCT). */
function blendAllocation(account, regimeShares) {
  const out = {};
  for (const etf of account.etfs) {
    out[etf.key] = REGIMES.reduce((s, r) => s + (regimeShares[r.key] || 0) * (etf.alloc[r.key] || 0), 0);
  }
  return out;
}

/** 가중치 합이 100이 되도록 보정(잔차는 가장 큰 항목에 붙인다). */
function normalizeTo100(weights, tolerance = EXEC_RULES.totalTolerance) {
  const keys = Object.keys(weights);
  const total = keys.reduce((s, k) => s + weights[k], 0);
  if (Math.abs(total) < 1e-12) return { weights: { ...weights }, total: 0, ok: false, adjusted: 0 };
  const scaled = {};
  for (const k of keys) scaled[k] = (weights[k] / total) * 100;
  const residual = 100 - keys.reduce((s, k) => s + scaled[k], 0);
  const biggest = Object.entries(weights).sort((a, b) => b[1] - a[1])[0];
  if (biggest) scaled[biggest[0]] += residual;
  const finalTotal = keys.reduce((s, k) => s + scaled[k], 0);
  return { weights: scaled, total: finalTotal, ok: Math.abs(finalTotal - 100) <= tolerance, adjusted: residual };
}

/** 현재 비중(%) — 보유 평가액 기준. 계좌가 비어 있으면 전부 0. */
function currentWeights(account, holdings) {
  const values = {};
  let equity = 0;
  for (const etf of account.etfs) {
    const h = holdings?.[etf.key] || {};
    const qty = Number(h.qty) || 0;
    const price = Number(h.price) || 0;
    const v = qty * price;
    values[etf.key] = v;
    equity += v;
  }
  const cash = Number(holdings?.cash) || 0;
  const addCash = Number(holdings?.addCash) || 0;
  const total = equity + cash + addCash;
  const pct = {};
  for (const etf of account.etfs) pct[etf.key] = total > 0 ? (values[etf.key] / total) * 100 : 0;
  return { pct, values, equity, cash, addCash, total };
}

/**
 * Risk Gate. 엑셀 V3_Control B36:B41 + 6라운드 예외.
 */
function riskGates({ account, rows, cashParkKey }) {
  const limits = {
    coreFloorPct: account.limits.coreFloor ?? EXEC_RULES.coreFloorPct,
    cycleCapPct:
      account.limits.cycleCap ?? EXEC_RULES.cycleCapPct[account.id] ?? EXEC_RULES.cycleCapPct['us-direct'],
    singleNonCoreCapPct: account.limits.singleNonCoreCap ?? EXEC_RULES.singleNonCoreCapPct,
    bandPp: account.limits.bandPp ?? EXEC_RULES.bandPp,
  };
  const total = rows.reduce((s, r) => s + r.execPct, 0);
  const currentTotal = rows.reduce((s, r) => s + (r.currentPct || 0), 0);
  // 계좌에 현금이 있으면 ETF 비중 합은 100%보다 작다. '합계 100%' 검증은
  //  ETF 실행목표 + 남는 현금 = 100% 로 본다(현금이 음수가 되면 그때가 위반).
  const cashPct = Math.max(0, 100 - currentTotal);
  const cashAfterPct = cashPct - (total - currentTotal);
  const core = rows.filter((r) => r.role === 'CORE').reduce((s, r) => s + r.execPct, 0);
  const cycle = rows.filter((r) => r.role === 'CYCLE').reduce((s, r) => s + r.execPct, 0);
  const nonCore = rows.filter((r) => r.role !== 'CORE');
  const park = rows.find((r) => r.etf === cashParkKey);
  const capped = nonCore.filter((r) => r.etf !== cashParkKey);
  const maxSingle = capped.reduce((m, r) => Math.max(m, r.execPct), 0);
  const parkPct = park ? park.execPct : 0;

  // 실행할 것이 하나도 없는 계좌(빈 계좌·전면 보류)는 CORE 하한을 위반으로 보지 않는다.
  const idle = Math.abs(total) <= 1e-9;
  const checks = [
    {
      id: 'coreFloor',
      label: 'CORE 실행비중',
      value: core,
      limit: limits.coreFloorPct,
      op: '>=',
      pass: idle ? true : core >= limits.coreFloorPct - 1e-9,
      unit: '%',
      note: idle
        ? '계좌가 비어 있거나 실행이 전면 보류되어 CORE 하한은 판정하지 않습니다.'
        : cashPct > 1
          ? `아직 투입하지 않은 현금 ${round(cashPct, 1)}%가 있어 CORE 비중을 총자산 대비로 계산했습니다.`
          : null,
    },
    {
      id: 'cycleCap',
      label: 'CYCLE 실행비중',
      value: cycle,
      limit: limits.cycleCapPct,
      op: '<=',
      pass: cycle <= limits.cycleCapPct + 1e-9,
      unit: '%',
    },
    {
      id: 'singleNonCore',
      label: '최대 비CORE 단일 ETF',
      value: maxSingle,
      limit: limits.singleNonCoreCapPct,
      op: '<=',
      pass: maxSingle <= limits.singleNonCoreCapPct + 1e-9,
      unit: '%',
      note:
        park && parkPct > limits.singleNonCoreCapPct
          ? `현금성 대기 ${park.etf} ${round(parkPct, 2)}%는 6라운드 합의로 단일 상한 예외. ${CASH_PARK_NOTE[park.etf] || ''}`
          : null,
    },
    {
      id: 'total',
      label: '실행목표 + 현금 = 100%',
      value: total + Math.max(0, cashAfterPct),
      limit: 100,
      op: '=',
      pass: total <= 100 + 1e-6 && cashAfterPct >= -1e-6,
      unit: '%',
      note: cashPct > 1e-6 ? `투자 전 현금 ${round(cashPct, 2)}% 중 실행 후 ${round(Math.max(0, cashAfterPct), 2)}%가 남습니다.` : null,
    },
  ];

  const turnover = rows
    .filter((r) => r.execPct - r.currentPct > 0)
    .reduce((s, r) => s + (r.execPct - r.currentPct), 0);

  return {
    limits,
    checks,
    coreExec: core,
    cycleExec: cycle,
    maxSingleNonCore: maxSingle,
    parkPct,
    parkKey: cashParkKey,
    turnover,
    cashPct,
    cashAfterPct,
    pass: checks.every((c) => c.pass),
    failures: checks.filter((c) => !c.pass).map((c) => c.label),
  };
}

/** 밴드 판정(1pp): 차이가 밴드 안이면 유지. */
function bandAction(execPct, currentPct, bandPp) {
  const diff = execPct - currentPct;
  if (Math.abs(diff) < bandPp) return { action: '유지', diffPp: diff };
  return { action: diff > 0 ? `증가 +${diff.toFixed(1)}pp` : `감소 ${Math.abs(diff).toFixed(1)}pp`, diffPp: diff };
}

/**
 * 보유수량 → 권장 매매수량. 엑셀 운용계산 P/Q열.
 *  |차이금액| < 현재가 → 0주, 아니면 정수주 내림.
 */
function planOrders({ account, rows, holdings, cashParkKey }) {
  const state = currentWeights(account, holdings);
  const prices = {};
  const qtys = {};
  const costs = {};
  for (const etf of account.etfs) {
    const h = holdings?.[etf.key] || {};
    prices[etf.key] = Number(h.price) || 0;
    qtys[etf.key] = Number(h.qty) || 0;
    costs[etf.key] = Number(h.avgCost) || 0;
  }
  const total = state.total;
  const orders = rows.map((r) => {
    const price = prices[r.etf];
    const held = state.values[r.etf] || 0;
    const targetAmount = (total * r.execPct) / 100;
    const diffAmount = targetAmount - held;
    let qty = 0;
    if (price > 0 && total > 0 && Math.abs(diffAmount) >= price) {
      qty = Math.sign(diffAmount) * Math.floor(Math.abs(diffAmount) / price);
    }
    return {
      etf: r.etf,
      name: r.name,
      role: r.role,
      price,
      heldQty: qtys[r.etf],
      avgCost: costs[r.etf],
      costValue: qtys[r.etf] * costs[r.etf],
      pnl: held - qtys[r.etf] * costs[r.etf],
      heldValue: held,
      currentPct: r.currentPct,
      execPct: r.execPct,
      targetAmount,
      diffAmount,
      qty,
      side: qty > 0 ? '매수' : qty < 0 ? '매도' : '유지',
      estimated: qty * price,
    };
  });

  const buyCost = orders.filter((o) => o.qty > 0).reduce((s, o) => s + o.qty * o.price, 0);
  const sellProceeds = orders.filter((o) => o.qty < 0).reduce((s, o) => s - o.qty * o.price, 0);
  const postCash = state.cash + state.addCash - buyCost + sellProceeds;

  // 현금이 모자라면 매수 주문을 큰 순서로 줄여 현금을 지킨다(엑셀 안내문의 '매매 후 현금 음수' 경고를 코드로).
  let adjusted = false;
  if (postCash < 0) {
    adjusted = true;
    let shortfall = -postCash;
    for (const o of orders.filter((x) => x.qty > 0).sort((a, b) => b.estimated - a.estimated)) {
      const canCut = Math.min(o.qty, Math.ceil(shortfall / o.price));
      o.qty -= canCut;
      shortfall -= canCut * o.price;
      o.side = o.qty > 0 ? '매수' : '유지';
      o.estimated = o.qty * o.price;
      if (shortfall <= 0) break;
    }
  }
  const finalBuy = orders.filter((o) => o.qty > 0).reduce((s, o) => s + o.estimated, 0);
  const finalSell = orders.filter((o) => o.qty < 0).reduce((s, o) => s - o.estimated, 0);

  const totalCost = orders.reduce((s2, o) => s2 + (o.costValue || 0), 0);
  const totalValue = orders.reduce((s2, o) => s2 + (o.heldValue || 0), 0);
  return {
    orders,
    pnl: {
      totalCost,
      totalValue,
      amount: totalValue - totalCost,
      pct: totalCost > 0 ? (totalValue / totalCost - 1) * 100 : null,
    },
    total,
    cashBefore: state.cash,
    addCash: state.addCash,
    buyCost: finalBuy,
    sellProceeds: finalSell,
    cashAfter: state.cash + state.addCash - finalBuy + finalSell,
    cashAdjusted: adjusted,
    postWeights: Object.fromEntries(
      orders.map((o) => {
        const post = o.heldValue + o.qty * o.price;
        return [o.etf, total > 0 ? (post / total) * 100 : 0];
      }),
    ),
  };
}

/** 환노출 비중(미국 ISA 상단 B13 로직). 직투는 전액 USD, 한국 ISA 는 국내자산. */
function fxExposure(account, weightsPct) {
  if (account.id === 'kospi-isa') {
    return { exposurePct: 0, label: '국내자산(원화)', detail: '환율 노출 없음' };
  }
  if (account.id === 'us-direct') {
    return {
      exposurePct: 100,
      label: 'USD 100%',
      detail: '전액 달러 자산입니다. SGOV 대기자금도 원화 환위험이 그대로 남습니다.',
    };
  }
  const unhedged = account.etfs.filter((e) => (e.fx || '').includes('환노출'));
  const total = unhedged.reduce((s, e) => s + (weightsPct[e.key] || 0), 0);
  return {
    exposurePct: total,
    label: `환노출 ${total.toFixed(1)}%`,
    detail: unhedged.map((e) => `${e.key}(${e.underlying || e.name})`).join(', '),
  };
}

/** 6라운드 '합계 100%·최소단위 반올림 검증'. */
function verifyTotal(rows) {
  const total = rows.reduce((s, r) => s + r.execPct, 0);
  return { total, ok: Math.abs(total - 100) <= 1e-6, diff: 100 - total };
}

/* ------------------------------------------------------------------ *
 * 다음 적립금 배분 계산기 (매도 없이) — 9라운드 1순위 기능
 * ------------------------------------------------------------------ */

/**
 * 월 추가 적립금을 '매도 없이' 목표 비중에 가장 가깝게 배분한다.
 *
 * rows: [{ etf, name, role, price, currentValue, targetPct }]
 *  - lotSize > 0 이면 그 단위(주)로만 산다. 0 이면 소수점 매수.
 *  - 목표에 못 미치는 종목의 부족액(deficit) 비율대로 나누고,
 *    남은 돈은 가장 부족한 종목을 한 단위씩 채우는 데 쓴다.
 */
function planContribution({ rows, amount, lotSize = 0 }) {
  const budget = Math.max(0, Number(amount) || 0);
  const totalBefore = rows.reduce((s, r) => s + (Number(r.currentValue) || 0), 0);
  const totalAfter = totalBefore + budget;
  const preDeviation = rows.reduce((s, r) => {
    const cur = totalBefore > 0 ? ((Number(r.currentValue) || 0) / totalBefore) * 100 : 0;
    return s + Math.abs((Number(r.targetPct) || 0) - cur);
  }, 0);

  const deficits = rows.map((r) => {
    const desired = (totalAfter * (Number(r.targetPct) || 0)) / 100;
    const value = Number(r.currentValue) || 0;
    return { key: r.etf, deficit: Math.max(0, desired - value) };
  });
  const deficitSum = deficits.reduce((s, d) => s + d.deficit, 0);
  const deficitByKey = Object.fromEntries(deficits.map((d) => [d.key, d.deficit]));

  const buyQty = {};
  const buyValue = {};
  let spent = 0;
  const unitOf = (price) => {
    if (!(price > 0)) return Infinity;
    return lotSize > 0 ? lotSize : 1e-4; // 소수점 매수는 0.0001주 단위
  };

  if (budget > 0 && deficitSum > 1e-9) {
    const scale = Math.min(1, budget / deficitSum);
    for (const r of rows) {
      const price = Number(r.price) || 0;
      const want = (deficitByKey[r.etf] || 0) * scale;
      if (!(price > 0) || want <= 0) continue;
      const unit = unitOf(price);
      const qty = Math.floor(want / price / unit) * unit;
      const q = round(qty, 4);
      if (q > 0) {
        buyQty[r.etf] = (buyQty[r.etf] || 0) + q;
        buyValue[r.etf] = (buyValue[r.etf] || 0) + q * price;
        spent += q * price;
      }
    }
    // 남은 돈으로 가장 부족한 종목을 한 단위씩 더 산다(최대 200회).
    let leftover = budget - spent;
    for (let n = 0; n < 200; n += 1) {
      const post = rows.map((r) => {
        const value = (Number(r.currentValue) || 0) + (buyQty[r.etf] || 0) * (Number(r.price) || 0);
        return { r, gap: (Number(r.targetPct) || 0) - (value / totalAfter) * 100 };
      });
      post.sort((a, b) => b.gap - a.gap);
      let bought = false;
      for (const { r, gap } of post) {
        if (gap <= 0.01) continue;
        const price = Number(r.price) || 0;
        if (!(price > 0)) continue;
        const unit = unitOf(price);
        const cost = price * unit;
        if (cost <= leftover + 1e-9) {
          buyQty[r.etf] = round((buyQty[r.etf] || 0) + unit, 4);
          buyValue[r.etf] = (buyValue[r.etf] || 0) + cost;
          leftover -= cost;
          spent += cost;
          bought = true;
          break;
        }
      }
      if (!bought) break;
    }
  }

  const buys = rows
    .map((r) => {
      const qty = round(buyQty[r.etf] || 0, 4);
      return {
        etf: r.etf,
        name: r.name,
        role: r.role,
        price: Number(r.price) || 0,
        qty,
        amount: round((buyValue[r.etf] || 0), 2),
        targetPct: Number(r.targetPct) || 0,
      };
    })
    .filter((b) => b.qty > 0)
    .sort((a, b) => b.amount - a.amount);

  const postValues = rows.map((r) => (Number(r.currentValue) || 0) + (buyValue[r.etf] || 0));
  const postTotal = postValues.reduce((s, v) => s + v, 0);
  const postDeviation = rows.reduce((s, r, i) => {
    const postPct = postTotal > 0 ? (postValues[i] / postTotal) * 100 : 0;
    return s + Math.abs((Number(r.targetPct) || 0) - postPct);
  }, 0);

  return {
    amount: budget,
    totalBefore: round(totalBefore, 2),
    totalAfter: round(totalAfter, 2),
    buys,
    invested: round(spent, 2),
    remainingCash: round(budget - spent, 2),
    postTotal: round(postTotal, 2),
    preDeviation: round(preDeviation, 2),
    postDeviation: round(postDeviation, 2),
    improvement: round(preDeviation - postDeviation, 2),
  };
}

/* ------------------------------------------------------------------ *
 * 31라운드 P0-③ — CYCLE 합계 상한(cycleCap) 강제
 * ------------------------------------------------------------------ */

/** 계좌별 CYCLE 상한 기본값(엑셀 V3_Control · v26 한국 후보표 30%). */
const DEFAULT_CYCLE_CAP = { 'us-direct': 30, 'us-isa': 30, 'kospi-isa': 35 };

/**
 * 목표비중에서 CYCLE 합계가 capPct 를 넘으면 CYCLE 을 비례 축소하고
 * 줄인 만큼을 방어자산(DEFENSE) 비중에 비례 배분한다.
 *  - TACTICAL·OVERLAY·EXCLUDED 는 건드리지 않는다(C8 장기채·금은 별도 규칙).
 *  - 방어자산이 없으면 현금성 대체자산 → 나머지 비CYCLE 순으로 돌린다.
 *  - capPct 가 null/undefined 이거나 역할 정보가 없으면 그대로 돌려준다(기존 동작 불변).
 *
 * @param {object} targets { ETF키: 비중% }
 * @param {{roles?:object, capPct?:number|null}} input
 * @returns {{targets:object, cycleBefore:number, cycleAfter:number, capped:boolean}}
 */
function enforceCycleCap(targets, { roles = {}, capPct = null } = {}) {
  const out = { ...(targets || {}) };
  const keys = Object.keys(out);
  const roleOf = (k) => roles[k] || null;
  const cycle = keys.filter((k) => roleOf(k) === 'CYCLE');
  const cycleSum = cycle.reduce((s, k) => s + (Number(out[k]) || 0), 0);
  const cap = capPct == null ? null : Number(capPct);
  if (cap == null || !Number.isFinite(cap) || cap < 0 || !cycle.length) {
    return { targets: out, cycleBefore: cycleSum, cycleAfter: cycleSum, capped: false };
  }
  if (cycleSum <= cap + 1e-9) {
    return { targets: out, cycleBefore: cycleSum, cycleAfter: cycleSum, capped: false };
  }
  const scale = cap / cycleSum;
  let freed = 0;
  for (const k of cycle) {
    const w = (Number(out[k]) || 0) * scale;
    freed += (Number(out[k]) || 0) - w;
    out[k] = w;
  }
  const def = keys.filter((k) => roleOf(k) === 'DEFENSE');
  const defSum = def.reduce((s, k) => s + (Number(out[k]) || 0), 0);
  if (defSum > 1e-9) {
    for (const k of def) out[k] = (Number(out[k]) || 0) + (freed * (Number(out[k]) || 0)) / defSum;
  } else {
    /* 방어자산이 없으면 현금성 대체자산, 그다음 나머지 비CYCLE 로 넘긴다. */
    const park = keys.find((k) => /SGOV|423160|453640|0048J0/.test(k) && roleOf(k) !== 'CYCLE');
    const fallback = park ? [park] : keys.filter((k) => roleOf(k) !== 'CYCLE');
    const sum = fallback.reduce((s, k) => s + (Number(out[k]) || 0), 0);
    if (sum > 1e-9) for (const k of fallback) out[k] = (Number(out[k]) || 0) + (freed * (Number(out[k]) || 0)) / sum;
    else if (fallback.length) out[fallback[0]] = (Number(out[fallback[0]]) || 0) + freed;
  }
  const cycleAfter = cycle.reduce((s, k) => s + (Number(out[k]) || 0), 0);
  return { targets: out, cycleBefore: cycleSum, cycleAfter, capped: true };
}

/** 국면 4개 비중의 평균 = '타이밍 없이 같은 자산구성을 고정한' 혼합 벤치마크. */
function staticMix(allocBySeason) {
  const keys = Object.keys(allocBySeason[REGIME_KEYS[0]] || {});
  const mix = {};
  for (const k of keys) mix[k] = REGIME_KEYS.reduce((s, season) => s + (allocBySeason[season]?.[k] || 0), 0) / REGIME_KEYS.length;
  const total = Object.values(mix).reduce((s, v) => s + v, 0);
  for (const k of keys) mix[k] = total > 0 ? (mix[k] / total) * 100 : 0;
  return mix;
}

return { blendAllocation, normalizeTo100, currentWeights, riskGates, bandAction, planOrders, fxExposure, verifyTotal, planContribution, DEFAULT_CYCLE_CAP, enforceCycleCap, staticMix };
})();

/* ---- cycle.js ---- */
const cycle = (() => {

/* engine/cycle.js — '한·미 경기 사이클' (15라운드 합의: [경기흐름] × [물가] × [금리] 3축)
 *
 * 왜 따로 두는가
 *  - 기존 '오늘의 판단'(10지표 4축)과 '간이 전략 시뮬레이션'에는 이 모델을 섞지 않는다(사용자 확정: 완전 독립).
 *  - 이 파일은 계산만 한다. 수집은 tools/build_cycle.mjs, 그리기는 app/app.js 가 맡는다.
 *
 * 15라운드 확정식 (AI 단톡방 전원 합의) — 23라운드에서 이 주석을 실제 코드와 일치시켰다
 *   경기 G = 0.60·Z(CFNAIMA3) + 0.40·Z(−Δ₃ln IC4WSA)        Z: 직전 120개월(현재값 제외), 최소 60개월, ±3 절단
 *   물가 I = π3M − π6M (근원 CPI·근원 PCE 동일 비중, 연율 %)   |I| > 0.3 이면 방향 확정
 *   금리 R = Z₁₂₀(DFII5 월평균)  — **경보용**. 국면 판정·목표비중·주문에 쓰지 않는다.
 *   신용 NFCI = 원지수 그대로       — **경보용**. 국면 판정·목표비중·주문에 쓰지 않는다.
 *     (15라운드 문구의 'NFCI > +1 이면 주식 위험예산 −5%p' 규칙은 코드에서 계산된 적이 없고,
 *      23라운드 만장일치 A 로 상수(nfciGate·riskBudgetCutPp)와 화면 단정 문구를 삭제했다.)
 *   겨울 경계 게이트 = T10Y3M 역전(<0) → 다음 달 막 플러스(≥0)로 넘어온 달만
 *   판정 = 경기×물가 2축 + pivot 게이트, 월간 신호 2회 연속에서 전환, 중립·결측은 기존 국면 유지
 *
 * 23라운드(4자 만장일치 A) — R·NFCI '경보 배선, 권한 0'
 *   금리 R·신용 NFCI 는 경보이며 국면 판정·비중에 쓰지 않는다.
 *   여름 = 경기 G방향 up ∧ 물가 I방향 up
 *          (물가 방향은 |I| > +0.3%p 에서 확정되고, 중립 밴드 |I| ≤ 0.3 에서는 직전 방향을 유지한다)
 *   가을 = 경기 G방향 down ∧ 물가방향 up
 *   경보는 코드가 실제로 만든다 — NFCI > +1 (NFCI_STRESS) · R > +1.5 (REAL_RATE_TIGHT).
 *   요약(summary.alerts·alertHistory)과 각 행(row.alerts)에 남겨 data/cycle.json 에 이력이 보존된다.
 *
 * 16라운드 4자 만장일치 반영(D3·D5·D6·D8·D10)
 *   D3 한국: 수출 YoY |x|>40% 달은 수출 가중 0 — 선행지수 단독(g=leadZ) + 화면 '수출 축 제외(이상치)'
 *   D5 rollingZ: 현재값을 창에 넣지 않고 '직전' 120개월로만 평균·표준편차를 낸다
 *   D6 backValue: ±1·±2개월 이웃 대체 제거 — 정확한 시차가 없으면 null(그 달 판정 보류)
 *   D8 기준월: R·NFCI·T10Y3M 의 실제 기준월을 행마다 기록(ref)하고 요약에 그대로 넘긴다
 *   D10 겨울 게이트: '역전에서 막 플러스로 넘어온 달' 하나만(3개월+ 완만한 재상승은 대상 아님)
 *
 * 판정 규칙(조건부 매트릭스 — 단순 합산 금지)
 *   🌱 봄     G>0    ∧ 물가 재가속 아님(P≤0)
 *   ☀️ 여름   G>0    ∧ P>0  ∧ NFCI≤0
 *   🍂 가을   G≤0    ∧ P>0  ∧ R=긴축
 *   ❄️ 겨울   G≤0    ∧ (P≤0 ∨ 금리역전 후 재상승)
 *   P = I > +0.3%p. 빈 칸(여름인데 NFCI>0 / 가을인데 R 완화)은 국면을 유지하되 경고를 붙인다.
 *   신호 강도: |G| ≥ 0.15 이고 |I| ≥ 0.3 일 때 '강함', 아니면 '약함'(확정 유보 표시).
 *   축별 히스테리시스: 중립 구간(|G|<0.15, |I|<0.3)에서는 직전 방향을 유지한다.
 *
 * 28라운드(P2 백테스트·연구 5자 만장일치) — 계절 비중 축 상한만 바꿨다
 *   ② weightClip 0.6 → 1.0 : 계절 비중의 (G, I) 정규화 상한을 ±1.0 으로 넓혔다.
 *      근거 — ±0.6 은 2004년 이후 달의 17.2%를 포화시켰다(1등 계절이 상한에 붙어 G·I 가 더 움직여도 비중이
 *      반응하지 않음). ±1.0 이면 포화가 6.2%로 줄고 거래가 9% 줄며 CAGR +0.10%p(미국 직투 9.08→9.18%),
 *      MDD 는 사실상 같다. 성과 개선이 아니라 '극단에서도 모델이 반응하게' 만드는 정합성 수정이다.
 *      **국면 판정·목표비중·주문 산식은 그대로다** — 이 상한은 2번 탭의 표시용 계절 비중(과 시계 핀 위치)에만 쓰인다.
 *      ±1.5 승격은 사전 고정 조건(하위기간 CAGR −0.05%p·MDD +0.3%p 이내, 1등 계절 평균 35% 이상 유지,
 *      거래비용 반영 재확인, 사용자 승인)을 만족할 때 다음 배포에서 검토한다(docs/r28-p2-decisions.md).
 *   ③ 게이트 — R > +1.5 자동 위험자산 상한 캡 배선 계획은 공식 폐기(2022-10~2025-02 27개월 주식 축소가
 *      회복 구간이었고 MDD 개선 0 · CAGR −0.38%p). NFCI > +1 −10%p 는 tailInsurance 플래그로 설계만 두고
 *      기본 OFF 다 — 현행 '경보 + 신규 확대 보류'를 유지한다. */

const CYCLE_PARAMS = {
  zWindow: 120,
  zMin: 60,
  zClip: 3,
  /* 28라운드 ② — 계절 비중·시계 핀의 (G, I) 정규화 상한. 0.6 → 1.0 (포화 17.2% → 6.2%). */
  weightClip: 1.0,
  /* 28라운드 ③ — 꼬리보험 플래그 '설계만, 기본 OFF'.
   *  켜면 NFCI > +1 인 달에 위험자산 상한을 riskCutPp 만큼 낮춘다(백테스트: GFC 9개월, MDD −2.1%p, CAGR −0.05%p).
   *  표본이 2008 한 번뿐이라 자동 배선하지 않는다 — 켜려면 사용자 승인 + 거래비용 반영 재확인이 필요하다.
   *  R > +1.5 게이트는 28라운드에서 폐기했다(자동 상한 캡 배선 없음). */
  tailInsurance: { enabled: false, nfciAbove: 1.0, riskCutPp: 10, source: '28R P2 백테스트(NFCI 단독 −10%p: 미국 직투 MDD −39.4→−37.3%, CAGR 9.08→9.03%)' },
  growthWeights: { cfnai: 0.6, claims: 0.4 },
  growthThreshold: 0.15,
  inflationThreshold: 0.3,
  exportAnomalyPct: 40,
  rateTightZ: 0.5,
  /* 23라운드 — 경보 임계값. 판정 투표권은 없고 row.alerts 로만 남는다. */
  alertRules: { nfciStress: 1.0, realRateTight: 1.5 },
  confirmMonths: 2,
  pivotWindowMonths: 12,
  bandRatio: 0.25,
  bandMinPp: 2,
  bandMaxPp: 5,
  /* 22라운드 합의 D — 물가는 근원 CPI + 근원 PCE 동일 비중.
   *  두 지표의 3M−6M SAAR 방향이 다르면(한쪽 +, 다른쪽 −) 확정을 유보한다. */
  inflationWeights: { coreCpi: 0.5, corePce: 0.5 },
  inflationConflictFloor: 0.05,
  /* 22라운드 합의 D — 5년 후 5년 기대인플레이션(T5YIFR) 2.5% 상향 이탈은 경보.
   *  판정 투표권은 주지 않고 화면 배지로만 쓴다. */
  expectationAlertPp: 2.5,
  expectationTopPp: 2.6,
  /* 22라운드 합의 C — 소프트(설문)-하드(실물) 괴리 2단 경보.
   *  ISM 3종 중 2개 이상 ≥52 이면서 (CFNAI 3개월 평균 <0 또는 비농업고용 전월비 ≤0) 2개월.
   *  CFNAI < −0.15 이면 한 단계 위(신규 확대 감속 안내). 매매 차단은 없다. */
  divergence: {
    ismLevel: 52,
    ismMinCount: 2,
    cfnaiLevel: 0,
    cfnaiSlow: -0.15,
    payrollLevel: 0,
    months: 2,
    ismBreakdown: 50,
    resolveCfnai: 0.15,
  },
};

/* 20라운드 — 사계절 색을 한눈에 구분되는 팔레트로 통일한다. 2026-12-18 앱 아이콘(4계절 시계방향 순환)과
   통일: 봄=핑크 · 여름=초록 · 가을=갈색 · 겨울=아이스 블루. 화면 글자용(조금 진한 톤)은 app/app.js SEASON_HEX.ink 가 맡고,
   여기 color 는 원호·막대 같은 색면에 쓰는 값이다. 두 표는 tests/round20.test.js 가 맞춰 본다. */
const SEASONS = {
  spring: { ko: '봄', en: 'Early', grade: '회복', icon: '🌱', color: '#d96b90', phase: 'Early (회복)' },
  summer: { ko: '여름', en: 'Mid', grade: '확장', icon: '☀️', color: '#3d9a65', phase: 'Mid (확장)' },
  autumn: { ko: '가을', en: 'Late', grade: '둔화', icon: '🍂', color: '#a86b3a', phase: 'Late (둔화)' },
  /* 40R 합의 B-1 ⑥ — '겨울 = 침체 = Recession' 표기를 끊었다.
   *  이 4계절은 경기·물가 위치의 이름일 뿐 공식 경기침체(NBER) 판정이 아니다.
   *  비경계일 화면에 'Recession·침체'를 노출하면 실제 침체 판정으로 오해된다. */
  winter: { ko: '겨울', en: 'Winter', grade: '둔화·수축', icon: '❄️', color: '#3b6e9c', phase: 'Winter (경기 둔화 · 물가 안정)' },
};

/** 4계절 이름이 공식 경기침체 판정이 아니라는 고정 문구(화면·데이터 공통). */
const SEASON_SCOPE_NOTE =
  '이 4계절은 경기(G)와 물가(I) 위치에 붙인 이름이며 공식 경기침체(NBER) 판정이 아닙니다. 겨울은 경기 둔화 + 물가 안정 구간이고, 확정 국면과 이번 달 후보를 따로 표시합니다.';

/* ---------------- 작은 도구 ---------------- */

/** 'YYYY-MM' → 달력 월 수(연*12+월). 형식이 틀리면 null — 연속월 판정의 월 키 검증용. */
function monthIndexOf(monthKey) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(monthKey ?? ''));
  if (!m) return null;
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  return Number(m[1]) * 12 + (mo - 1);
}

function clip(v, lo, hi) {
  if (v == null || !Number.isFinite(v)) return null;
  return Math.min(hi, Math.max(lo, v));
}

const round = (x, d = 2) => {
  if (x == null || !Number.isFinite(x)) return null;
  const f = 10 ** d;
  return Math.round(x * f) / f;
};

function mean(xs) {
  const v = xs.filter((x) => x != null && Number.isFinite(x));
  if (!v.length) return null;
  return v.reduce((a, b) => a + b, 0) / v.length;
}

function std(xs) {
  const v = xs.filter((x) => x != null && Number.isFinite(x));
  if (v.length < 2) return null;
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length);
}

/**
 * 직전 window개(최대) 관측값으로 표준화. 관측값이 min개 미만이면 null.
 *
 * D5(16라운드) — 창에 '현재값을 넣지 않는다'. 비교 대상은 직전 120개월뿐이다.
 *  (예전에는 현재값까지 넣어 평균·표준편차를 냈기 때문에 Z 가 스스로를 희석했다.)
 * null 이 섞인 구간은 '관측된 값만' 창에 넣는다(결측을 0으로 채우지 않는다).
 */
function rollingZ(values, { window = CYCLE_PARAMS.zWindow, min = CYCLE_PARAMS.zMin, clipTo = CYCLE_PARAMS.zClip } = {}) {
  const out = [];
  const history = [];
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i];
    if (v == null || !Number.isFinite(v) || history.length < min) {
      out.push(null);
    } else {
      const m = history.reduce((a, b) => a + b, 0) / history.length;
      const sd = Math.sqrt(history.reduce((a, b) => a + (b - m) ** 2, 0) / history.length);
      out.push(sd > 0 ? clip((v - m) / sd, -clipTo, clipTo) : 0);
    }
    if (v != null && Number.isFinite(v)) {
      history.push(v);
      if (history.length > window) history.shift();
    }
  }
  return out;
}

const monthAdd = (mk, n) => {
  const [y, m] = String(mk).split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** 월별 값 Map 을 기준 월 배열에 맞춰 배열로 편다(없으면 null). */
function alignSeries(months, map) {
  return months.map((m) => {
    const v = map instanceof Map ? map.get(m) : map[m];
    return v == null || !Number.isFinite(v) ? null : v;
  });
}

/**
 * 정확히 k개월 전 값.
 *
 * D6(16라운드) — 이웃 달(±1·±2개월)로 대신 채우지 않는다. 발표 공백이면 null 을 돌려주고
 * 그 달의 판정은 보류된다(다른 달 값을 끌어와 시차를 흐리지 않는다).
 */
function backValue(arr, i, k) {
  const j = i - k;
  if (j < 0 || j >= arr.length) return null;
  const v = arr[j];
  return v == null || !Number.isFinite(v) ? null : v;
}

/** 연율 환산: n개월 동안의 변화율을 1년 기준으로. */
function annualized(level, months) {
  if (level == null || months <= 0) return null;
  const r = level ** (12 / months) - 1;
  return Number.isFinite(r) ? r * 100 : null;
}

/** 연율 물가상승률(SAAR): i 시점 수준 ÷ span개월 전 수준. */
function piSaar(levels, i, span) {
  const a = backValue(levels, i, span);
  const b = levels[i];
  if (a == null || b == null || a <= 0) return null;
  return annualized(b / a, span);
}

/* ---------------- 국면 판정 ---------------- */

/** 두 축의 방향만으로 계절을 정한다(15라운드 조건부 매트릭스). */
function quadrantSeason(gSide, iSide) {
  if (!gSide || !iSide) return null;
  if (gSide === 'up') return iSide === 'up' ? 'summer' : 'spring';
  return iSide === 'up' ? 'autumn' : 'winter';
}

/**
 * 축별 히스테리시스 — 중립 구간(|G|<0.15, |I|<0.3)에서는 '직전 방향'을 유지한다.
 * 이렇게 해야 G 가 0 근처에서 흔들릴 때 국면이 매달 뒤집히지 않는다(15라운드 '중립은 기존 국면 유지').
 */
function classifySides(rows) {
  const p = CYCLE_PARAMS;
  let gSide = null;
  let iSide = null;
  /* D2 — 중립(±문턱 안) 구간에서 '언제부터 그 방향을 유지하는지'를 문장으로 남기기 위해
   * 각 축이 마지막으로 문턱을 넘어 방향을 확정한 달을 기록한다. */
  let gSince = null;
  let iSince = null;
  const out = rows.map((row) => {
    if (row.g != null) {
      if (row.g >= p.growthThreshold) {
        gSide = 'up';
        gSince = row.m;
      } else if (row.g <= -p.growthThreshold) {
        gSide = 'down';
        gSince = row.m;
      } else if (!gSide) {
        gSide = row.g > 0 ? 'up' : 'down';
        gSince = row.m;
      }
    }
    if (row.i != null) {
      if (row.i > p.inflationThreshold) {
        iSide = 'up';
        iSince = row.m;
      } else if (row.i < -p.inflationThreshold) {
        iSide = 'down';
        iSince = row.m;
      } else if (!iSide) {
        iSide = row.i > 0 ? 'up' : 'down';
        iSince = row.m;
      }
    }
    let season = row.g == null || row.i == null ? null : quadrantSeason(gSide, iSide);
    /* 금리 역전 후 재상승은 '겨울 경계' 게이트 — 경기가 꺾여 있으면 겨울로 못 박는다(15라운드). */
    if (season && gSide === 'down' && row.pivot) season = 'winter';
    /* 22라운드 D — 근원 CPI·PCE 방향이 갈리면 판정은 하되 '확정 유보'(신호 약함)로 내린다.
     * 40R 합의 B-1 ⑤(P0-3) — 한국 수출 축이 제외돼 선행지수 단독(g = leadZ)이면
     *  '제한적 참고'로 강등한다: 표시는 하되 확정 강도로 쓰지 않고 신규 확정을 막는다. */
    const limitedReference = Boolean(row.exportAxisExcluded);
    const strong =
      row.g != null &&
      row.i != null &&
      Math.abs(row.g) >= p.growthThreshold &&
      Math.abs(row.i) >= p.inflationThreshold &&
      !row.inflationConflict &&
      !limitedReference;
    let note = '지표 결측 — 기존 국면 유지';
    if (season) {
      if (season === 'summer') {
        /* 27라운드 A(① P0) — 결측(null)을 '완화'로 쓰지 않는다. NFCI 0 은 '중립'(완화 아님).
         *  한국 행은 구조적으로 nfci 가 null 이라(ECOS·KOSIS 에 NFCI 없음) 예전에는 늘 '완화'로 찍혔다. */
        if (row.nfci == null) {
          note = '경기 확장 + 물가 재가속 + 신용 미확인(데이터 미연동)';
        } else if (row.nfci > 0) {
          note = '경기 확장 + 물가 재가속 — 다만 신용 여건(NFCI)이 조여 있습니다(경보 — 비중 미반영)';
        } else if (row.nfci === 0) {
          note = '경기 확장 + 물가 재가속 + 신용 여건 중립(NFCI 0)';
        } else {
          note = '경기 확장 + 물가 재가속 + 신용 여건 완화';
        }
      } else if (season === 'spring') {
        note = '경기 확장 + 물가 재가속 아님';
      } else if (season === 'autumn') {
        const tight = row.r != null && row.r >= p.rateTightZ;
        note = '경기 둔화 + 물가 재가속' + (tight ? ' + 실질금리 긴축' : ' — 실질금리 긴축은 아직 미확인');
        /* D2 — G 가 문턱 안(중립)인데도 가을인 이유를 숨기지 않고 적는다. */
        if (row.g != null && Math.abs(row.g) < p.growthThreshold) {
          note += ` · 경기 G 중립(±${p.growthThreshold} 안), ${gSince ? `${gSince} 이후` : '직전'} 하강 방향 유지`;
        }
      } else {
        note = row.pivot ? '경기 둔화 + 물가 안정 + 금리 역전에서 막 플러스로 넘어온 달(겨울 경계)' : '경기 둔화 + 물가 안정';
      }
      if (row.inflationConflict) note += ' · 근원 CPI와 근원 PCE의 3M−6M 방향이 달라 확정을 유보합니다';
    }
    if (season && limitedReference) {
      note += ' · 수출 축 제외로 선행지수 단독 — 제한적 참고(신규 확정 보류)';
    }
    /* 23라운드 ① — 경보를 코드가 실제로 만든다(판정·비중에는 쓰지 않는다).
     * 값이 없으면(null) 경보도 만들지 않는다 — 결측을 '중립 0'으로 바꿔 판단하지 않는다(23라운드 ⑧). */
    const alerts = [];
    if (row.nfci != null && row.nfci > p.alertRules.nfciStress) {
      alerts.push({ code: 'NFCI_STRESS', level: 'warn', m: row.m, value: row.nfci });
    }
    if (row.r != null && row.r > p.alertRules.realRateTight) {
      alerts.push({ code: 'REAL_RATE_TIGHT', level: 'warn', m: row.m, value: row.r });
    }
    /* 27라운드 A — 신용 상태를 문장과 별도로 값으로 남긴다(화면·테스트가 같은 값을 본다). */
    const creditState = row.nfci == null ? 'unknown' : row.nfci > 0 ? 'tight' : row.nfci === 0 ? 'neutral' : 'easy';
    return {
      ...row,
      alerts,
      creditState,
      gSide,
      iSide,
      sideSince: { g: gSince, i: iSince },
      rawSeason: season,
      strength: season ? (strong ? 'strong' : 'weak') : null,
      /* 40R B-1 ⑤(P0-3) — 선행 단독이면 '제한적 참고'(확정 근거로 쓰지 않는다). */
      limitedReference,
      confirmable: Boolean(season) && strong,
      why: note,
      cond: {
        gUp: row.g != null ? row.g > 0 : null,
        gDown: row.g != null ? row.g <= 0 : null,
        pAcc: row.i != null ? row.i > p.inflationThreshold : null,
        pDec: row.i != null ? row.i < -p.inflationThreshold : null,
        tight: row.r != null ? row.r >= p.rateTightZ : null,
        pivot: Boolean(row.pivot),
        gSide,
        iSide,
      },
    };
  });
  return out;
}

/** 다음에 무엇이 확인되면 국면이 바뀌는지 — '트리거' 문장. */
function nextTrigger({ g, i, r }) {
  const p = CYCLE_PARAMS;
  if (g == null || i == null) return '지표가 들어오면 다시 판정합니다.';
  if (g > 0 && i > p.inflationThreshold) {
    if (g < p.growthThreshold) {
      return `경기 신호가 약합니다. G 가 +${p.growthThreshold} 를 넘어 ${p.confirmMonths}개월 이어지면 '여름' 확정, G 가 −${p.growthThreshold} 아래로 꺾이면 '가을'로 갑니다.`;
    }
    return `물가 재가속이 꺾여 I ≤ +${p.inflationThreshold}%p 로 내려오면 '봄', 경기가 꺾여 G ≤ −${p.growthThreshold} 가 되면 '가을'입니다.`;
  }
  if (g > 0) return `물가가 재가속(I > +${p.inflationThreshold}%p)하면 '여름'입니다.`;
  if (i > p.inflationThreshold) return `경기가 더 꺾이고 실질금리가 긴축(R ≥ ${p.rateTightZ})이면 '가을'이 굳어집니다. 물가가 꺾이면 '겨울'입니다.`;
  return `경기가 살아나 G > +${p.growthThreshold} 가 ${p.confirmMonths}개월 이어지면 '봄'으로 돌아섭니다.`;
}

/**
 * 월별 원신호 배열 → 확정 국면(2개월 연속).
 * rows[i] = { m, g, i, r, nfci, pivot, rawSeason, ... }
 *
 * 40R 합의 B-1 ⑤(경기 P0-2) — 확정 계약을 바꿨다.
 *  예전: 후보 2개월 연속이면 `confirmed = raw` 로 국면을 **먼저 바꾸고** 뒤에 status='weak' 만 달았다.
 *        (미국 60개월 내부 전환 13회 중 11회가 약한 신호, 3회는 CPI/PCE 충돌 중이었다.)
 *  이제: **유효하고 강한 신호가 같은 후보에서 2개월 연속**일 때만 새로 확정한다.
 *        약함·CPI/PCE 충돌·결측은 후보만 보여 주고 마지막 확정값을 유지하며,
 *        그 달에 필요한 연속 기록을 **끊는다(초기화)**. 기존 확정값이 없으면 미확정이다.
 *
 *  `initialSeason` — 창 시작 시점의 확정 국면을 넘겨 이어받는다(예: data/cycle.json 은 60개월만
 *  남기므로 그 이전 이력을 다시 계산할 수 없다. 재계산 도구가 저장된 시작값을 넘긴다).
 */
function confirmSeasons(rows, { initialSeason = null } = {}) {
  const p = CYCLE_PARAMS;
  let confirmed = initialSeason ?? null;
  let confirmedSince = null;
  let candidate = null;
  let streak = 0;
  let prevIndex = null;
  const out = [];
  for (const row of rows) {
    const raw = row.rawSeason;
    /* 로드맵 90 0단계 — 연속월 판정은 **월 키를 검증**한다. 월 표기가 틀렸거나 앞 달과 1개월 간격이
     * 아니면(누락·중복) 그 달에 필요한 연속 기록을 초기화한다. 빠진 달을 건너뛰어 2개월 연속을
     * 채우지 못하게 하는 것이 목적이다(결측 월을 이웃 값으로 메우지 않는다는 D6 규칙과 같은 취지). */
    const mi = monthIndexOf(row.m);
    if (mi == null || (prevIndex != null && mi !== prevIndex + 1)) {
      candidate = null;
      streak = 0;
    }
    prevIndex = mi;
    /* '유효+강한' = 월 키 유효 ∧ 지표 결측 없음 ∧ strength==='strong' ∧ 확정 가능(제한적 참고 제외). */
    const qualified = mi != null && raw != null && row.strength === 'strong' && row.confirmable !== false;
    if (raw == null) {
      candidate = null;
      streak = 0;
    } else {
      if (raw !== candidate) {
        candidate = raw;
        streak = 0;
      }
      streak = qualified ? streak + 1 : 0;
    }
    if (qualified && streak >= p.confirmMonths && confirmed !== raw) {
      confirmed = raw;
      confirmedSince = row.m;
    }
    let status;
    if (raw == null) status = confirmed ? 'hold' : 'none';
    else if (!qualified) status = 'weak';
    else if (confirmed === raw) status = 'confirmed';
    else status = 'pending';
    out.push({ ...row, candidate: raw == null ? null : candidate, streak, season: confirmed, confirmedSince, status, monthKeyValid: mi != null });
  }
  return out;
}

/* ---------------- 시계열 조립 ---------------- */

/**
 * 물가 I — 근원 CPI·근원 PCE 의 3M−6M SAAR 차이를 같은 비중으로 평균한다(22라운드 합의 D).
 *  - 한쪽만 있으면 그 지표만 쓴다(결측을 다른 지표로 채우지 않는다).
 *  - 두 지표의 방향(부호)이 다르면 conflict=true — 판정은 하되 '확정 유보'로 내린다.
 *  - |i| ≤ inflationConflictFloor 는 방향 없음(0)으로 본다(0 근처 흔들림으로 유보하지 않게).
 */
function inflationGap(cpi3, cpi6, pce3, pce6, weights = CYCLE_PARAMS.inflationWeights) {
  const iCpi = cpi3 == null || cpi6 == null ? null : round(cpi3 - cpi6, 3);
  const iPce = pce3 == null || pce6 == null ? null : round(pce3 - pce6, 3);
  const parts = [];
  if (iCpi != null) parts.push([iCpi, weights.coreCpi]);
  if (iPce != null) parts.push([iPce, weights.corePce]);
  let i = null;
  if (parts.length) {
    const total = parts.reduce((a, [, w]) => a + w, 0);
    i = total > 0 ? round(parts.reduce((a, [v, w]) => a + v * w, 0) / total, 3) : null;
  }
  const dir = (v) => (v == null ? 0 : v > CYCLE_PARAMS.inflationConflictFloor ? 1 : v < -CYCLE_PARAMS.inflationConflictFloor ? -1 : 0);
  const dCpi = dir(iCpi);
  const dPce = dir(iPce);
  const conflict = dCpi !== 0 && dPce !== 0 && dCpi !== dPce;
  /* 로드맵 90 0단계 — 가용 축·출처·확정 가능 여부를 값으로 남긴다(한쪽 결측을 숨기지 않는다).
   *  기준은 완화하지 않는다: 한쪽만 있으면 그 지표만 쓰고(22R D 설계 그대로), 둘 다 없으면 I 는 null 이라
   *  새 국면 확정이 불가능하다. */
  const availableAxes = [iCpi != null ? 'cpi' : null, iPce != null ? 'pce' : null].filter(Boolean);
  const source = availableAxes.length === 2 ? 'cpi+pce' : availableAxes[0] ?? 'none';
  return {
    i,
    iCpi,
    iPce,
    conflict,
    dCpi,
    dPce,
    source,
    availableAxes,
    singleSource: availableAxes.length === 1,
    confirmable: i != null && !conflict,
    blockedReason: i == null ? 'core_input_missing' : conflict ? 'cpi_pce_conflict' : null,
  };
}

/**
 * 미국 3축.
 * inputs: { months:string[], cfnai:Map, claims:Map, coreCpi:Map, dfii5:Map, dff:Map, nfci:Map, t10y3m:Map,
 *           corePce?:Map, t5yifr?:Map, dgs2?:Map }
 *  - claims·dfii5·dff·nfci·t10y3m 은 일간/주간 → 월평균, coreCpi·cfnai·corePce 는 월값
 *  - corePce(근원 PCE)·t5yifr(5Y5Y 기대인플레)·dgs2(2년물)는 22라운드에서 더한 '참고' 입력이다.
 *    없으면 예전과 똑같이 근원 CPI 단독으로 I 를 계산한다(기존 테스트·재현성 보존).
 */
function buildUsRows(inputs) {
  const p = CYCLE_PARAMS;
  const months = inputs.months;
  const cfnai = alignSeries(months, inputs.cfnai);
  const claims = alignSeries(months, inputs.claims);
  const core = alignSeries(months, inputs.coreCpi);
  const dfii5 = alignSeries(months, inputs.dfii5);
  const dff = alignSeries(months, inputs.dff);
  const nfci = alignSeries(months, inputs.nfci);
  const t10y3m = alignSeries(months, inputs.t10y3m);
  const corePce = inputs.corePce ? alignSeries(months, inputs.corePce) : months.map(() => null);
  const t5yifr = inputs.t5yifr ? alignSeries(months, inputs.t5yifr) : months.map(() => null);
  const dgs2 = inputs.dgs2 ? alignSeries(months, inputs.dgs2) : months.map(() => null);

  const cfnaiZ = rollingZ(cfnai);
  const claimsImp = months.map((m, i) => {
    const a = backValue(claims, i, 3);
    const b = claims[i];
    if (a == null || b == null || a <= 0 || b <= 0) return null;
    return -(Math.log(b) - Math.log(a)) * 100; // 청구 증가 = 경기 악화 → 부호 반전
  });
  const claimsZ = rollingZ(claimsImp);
  const dfii5Z = rollingZ(dfii5);

  /** D8 — 그 달에 값이 없으면 "마지막으로 관측된 달"과 몇 달 전인지(gap)를 남긴다. */
  const lastFilled = (arr, i) => {
    for (let j = i; j >= 0; j -= 1) if (arr[j] != null) return { m: months[j], gap: i - j };
    return null;
  };

  const raw = months.map((m, i) => {
    const c = cfnaiZ[i];
    const cl = claimsZ[i];
    const g = c == null || cl == null ? null : p.growthWeights.cfnai * c + p.growthWeights.claims * cl;
    const pi3 = piSaar(core, i, 3);
    const pi6 = piSaar(core, i, 6);
    const pce3 = piSaar(corePce, i, 3);
    const pce6 = piSaar(corePce, i, 6);
    const gap = inflationGap(pi3, pi6, pce3, pce6);
    const infl = gap.i;
    const coreBase = backValue(core, i, 12);
    const coreYoy = core[i] != null && coreBase != null && coreBase > 0 ? (core[i] / coreBase - 1) * 100 : null;
    const dff3 = backValue(dff, i, 3);
    const realPolicy = dff[i] != null && coreYoy != null ? dff[i] - coreYoy : null;
    const lookback = t10y3m.slice(Math.max(0, i - (p.pivotWindowMonths - 1)), i + 1).filter((v) => v != null);
    const trough = lookback.length ? Math.min(...lookback) : null;
    /* 겨울 경계 게이트(D10) = 직전 달이 역전(<0)인데 이번 달이 플러스(≥0)로 '막 넘어온' 달 하나뿐.
     *  3개월 이상에 걸친 완만한 재상승이나, 역전 뒤 이미 여러 달 플러스인 상태는 게이트가 아니다. */
    const prev1 = t10y3m[i - 1];
    const pivot = t10y3m[i] != null && t10y3m[i] >= 0 && prev1 != null && prev1 < 0;
    const ref = {
      cfnai: lastFilled(cfnai, i),
      claims: lastFilled(claims, i),
      coreCpi: lastFilled(core, i),
      dfii5: lastFilled(dfii5, i),
      dff: lastFilled(dff, i),
      nfci: lastFilled(nfci, i),
      t10y3m: lastFilled(t10y3m, i),
      corePce: lastFilled(corePce, i),
      t5yifr: lastFilled(t5yifr, i),
      dgs2: lastFilled(dgs2, i),
    };
    return {
      m,
      g: g == null ? null : round(g, 3),
      dG: null,
      i: infl == null ? null : round(infl, 3),
      r: dfii5Z[i] == null ? null : round(dfii5Z[i], 3),
      nfci: nfci[i] == null ? null : round(nfci[i], 3),
      pivot: Boolean(pivot),
      inflationConflict: Boolean(gap.conflict),
      ref,
      parts: {
        cfnai: cfnai[i] == null ? null : round(cfnai[i], 2),
        cfnaiZ: c == null ? null : round(c, 3),
        claims: claims[i] == null ? null : Math.round(claims[i]),
        claimsImp: claimsImp[i] == null ? null : round(claimsImp[i], 2),
        claimsZ: cl == null ? null : round(cl, 3),
        coreCpi: core[i] == null ? null : round(core[i], 3),
        pi3: pi3 == null ? null : round(pi3, 2),
        pi6: pi6 == null ? null : round(pi6, 2),
        pi3Pce: pce3 == null ? null : round(pce3, 2),
        pi6Pce: pce6 == null ? null : round(pce6, 2),
        iCpi: gap.iCpi,
        iPce: gap.iPce,
        inflationSource: gap.source,
        inflationAvailableAxes: gap.availableAxes,
        inflationSingleSource: gap.singleSource,
        corePce: corePce[i] == null ? null : round(corePce[i], 3),
        coreYoy: coreYoy == null ? null : round(coreYoy, 2),
        t5yifr: t5yifr[i] == null ? null : round(t5yifr[i], 2),
        dgs2: dgs2[i] == null ? null : round(dgs2[i], 2),
        dgs2Dff: dgs2[i] != null && dff[i] != null ? round(dgs2[i] - dff[i], 2) : null,
        dfii5: dfii5[i] == null ? null : round(dfii5[i], 2),
        dfii5Z: dfii5Z[i] == null ? null : round(dfii5Z[i], 3),
        dff: dff[i] == null ? null : round(dff[i], 2),
        dff3: dff3 == null || dff[i] == null ? null : round(dff[i] - dff3, 2),
        realPolicy: realPolicy == null ? null : round(realPolicy, 2),
        t10y3m: t10y3m[i] == null ? null : round(t10y3m[i], 2),
        trough: trough == null ? null : round(trough, 2),
      },
    };
  });

  for (let i = 1; i < raw.length; i += 1) {
    if (raw[i].g != null && raw[i - 1].g != null) raw[i].dG = round(raw[i].g - raw[i - 1].g, 3);
  }
  for (const row of raw) {
    /* 국면은 classifySides 가 붙인다(축별 히스테리시스 → 2개월 확인). */
  }
  return confirmSeasons(classifySides(raw));
}

/**
 * 한국 3축(참고). ECOS·KOSIS 실시간 값.
 * inputs: { months, leading:Map, exports:Map, coreCpi:Map, baseRate:Map, longRate:Map }
 *  - leading: 경기선행지수 순환변동치(ECOS 901Y067/I16E)
 *  - exports: 수출금액(ECOS 901Y118/T002, 천불) → 3개월 평균 YoY
 *  - coreCpi: 농산물·석유류 제외 소비자물가지수(KOSIS DT_1J22007 총지수)
 *  - baseRate: 한국은행 기준금리(ECOS 722Y001/0101000)
 *  - longRate: 국고채 10년(FRED IRLTLT01KRM156N)
 */
function buildKrRows(inputs) {
  const p = CYCLE_PARAMS;
  const months = inputs.months;
  const leading = alignSeries(months, inputs.leading);
  const exportsV = alignSeries(months, inputs.exports);
  const core = alignSeries(months, inputs.coreCpi);
  const base = alignSeries(months, inputs.baseRate);
  const longRate = inputs.longRate ? alignSeries(months, inputs.longRate) : months.map(() => null);

  const leadZ = rollingZ(leading);
  /* 27라운드 C(P1) — 수출 원지수(금액) 3개월 평균 수준과, 내수 쪽 선행지수의 3개월 변화.
   * 외수(수출)와 내수(선행지수)를 화면에서 나란히 볼 수 있게 값으로 남긴다(판정식 불변). */
  const expLevel3 = months.map((m, i) => {
    const s = exportsV.slice(i - 2, i + 1);
    return s.length === 3 && s.every((v) => v != null) ? s.reduce((a, b) => a + b, 0) / 3 : null;
  });
  const leadingMom3 = months.map((m, i) => {
    const a = i >= 3 ? leading[i - 3] : null;
    if (a == null || leading[i] == null) return null;
    return leading[i] - a;
  });
  const expYoY = months.map((m, i) => {
    const win3 = (end) => {
      const s = exportsV.slice(end - 2, end + 1);
      return s.length === 3 && s.every((v) => v != null) ? s.reduce((a, b) => a + b, 0) / 3 : null;
    };
    const now = win3(i);
    const prev = win3(i - 12);
    if (now == null || prev == null || prev <= 0) return null;
    return (now / prev - 1) * 100;
  });
  const expZ = rollingZ(expYoY);

  /** D8 과 같은 이유로 한국 축도 실제 기준월을 남긴다. */
  const lastFilled = (arr, i) => {
    for (let j = i; j >= 0; j -= 1) if (arr[j] != null) return { m: months[j], gap: i - j };
    return null;
  };

  /* 27라운드 C — 수출 축이 빠진 달이 몇 달째 이어지는지 세는 카운터. */
  let exportStreak = 0;
  const raw = months.map((m, i) => {
    /* D3 — 수출 YoY 가 ±40%를 넘으면 계열 개편·단위 변경 의심이므로 수출 축을 뺐다.
     * 그 달의 경기는 선행지수 단독(g = leadZ)으로 계산하고, 화면에 '수출 축 제외(이상치)'를 붙인다. */
    const exportAnomaly = expYoY[i] != null && Math.abs(expYoY[i]) > p.exportAnomalyPct;
    /* 27라운드 C(P0) — 몇 달째 연속으로 빠졌는지 센다. 3개월 이상이면 화면에 강조 경고를 세운다. */
    exportStreak = exportAnomaly ? exportStreak + 1 : 0;
    const gWeighted =
      leadZ[i] == null || expZ[i] == null ? null : p.growthWeights.cfnai * leadZ[i] + p.growthWeights.claims * expZ[i];
    const g = exportAnomaly ? (leadZ[i] == null ? null : leadZ[i]) : gWeighted;
    const pi3 = piSaar(core, i, 3);
    const pi6 = piSaar(core, i, 6);
    const infl = pi3 == null || pi6 == null ? null : pi3 - pi6;
    const coreBase = backValue(core, i, 12);
    const coreYoy = core[i] != null && coreBase != null && coreBase > 0 ? (core[i] / coreBase - 1) * 100 : null;
    const realPolicy = base[i] != null && coreYoy != null ? base[i] - coreYoy : null;
    const base3 = backValue(base, i, 3);
    return {
      m,
      g: g == null ? null : round(g, 3),
      dG: null,
      i: infl == null ? null : round(infl, 3),
      r: null,
      nfci: null,
      pivot: false,
      exportAxisExcluded: Boolean(exportAnomaly),
      /* 27라운드 C — 연속 제외 개월수와 그 달 실제로 적용한 가중치(동적 표시용). */
      exportExcludedMonths: exportAnomaly ? exportStreak : 0,
      exportAppliedWeights: exportAnomaly
        ? { lead: 1, exports: 0 }
        : { lead: p.growthWeights.cfnai, exports: p.growthWeights.claims },
      ref: {
        leading: lastFilled(leading, i),
        exports: lastFilled(exportsV, i),
        coreCpi: lastFilled(core, i),
        baseRate: lastFilled(base, i),
      },
      parts: {
        leading: leading[i] == null ? null : round(leading[i], 2),
        leadingZ: leadZ[i] == null ? null : round(leadZ[i], 3),
        exports: exportsV[i] == null ? null : Math.round(exportsV[i]),
        exports3m: expLevel3[i] == null ? null : Math.round(expLevel3[i]),
        expYoY: expYoY[i] == null ? null : round(expYoY[i], 2),
        expZ: expZ[i] == null ? null : round(expZ[i], 3),
        leadingMom3: leadingMom3[i] == null ? null : round(leadingMom3[i], 2),
        coreCpi: core[i] == null ? null : round(core[i], 3),
        pi3: pi3 == null ? null : round(pi3, 2),
        pi6: pi6 == null ? null : round(pi6, 2),
        /* 로드맵 90 0단계 — 근원 CPI 입력이 없으면 I 를 만들지 않는다(헤드라인 CPI 로 대체 금지).
         *  화면·검수가 '왜 계산이 안 됐는지'를 알 수 있게 출처와 결측 사유를 남긴다. */
        inflationSource: pi3 == null || pi6 == null ? 'none' : 'kr-core-cpi',
        coreInput: 'kosis-core-cpi(DT_1J22007)',
        coreInputMissing: core[i] == null,
        coreYoy: coreYoy == null ? null : round(coreYoy, 2),
        baseRate: base[i] == null ? null : round(base[i], 2),
        baseChange3: base3 == null || base[i] == null ? null : round(base[i] - base3, 2),
        realPolicy: realPolicy == null ? null : round(realPolicy, 2),
        longRate: longRate[i] == null ? null : round(longRate[i], 2),
        termSpread: longRate[i] != null && base[i] != null ? round(longRate[i] - base[i], 2) : null,
      },
    };
  });

  /* 한국은 기준금리−근원CPI(실질 기준금리)의 Z 를 금리축으로 쓴다. */
  const realSeries = raw.map((r) => r.parts.realPolicy);
  const realZ = rollingZ(realSeries);
  for (let i = 0; i < raw.length; i += 1) {
    raw[i].r = realZ[i] == null ? null : round(realZ[i], 3);
    raw[i].parts.realZ = realZ[i] == null ? null : round(realZ[i], 3);
    if (i > 0 && raw[i].g != null && raw[i - 1].g != null) raw[i].dG = round(raw[i].g - raw[i - 1].g, 3);
  }
  for (const row of raw) {
    /* 국면은 classifySides 가 붙인다(축별 히스테리시스 → 2개월 확인). */
  }
  return confirmSeasons(classifySides(raw));
}

/** 마지막으로 세 축이 모두 계산된 달의 요약. */
function summarize(rows, { label = '미국' } = {}) {
  const withSignal = rows.filter((r) => r.g != null && r.i != null);
  const last = withSignal[withSignal.length - 1] || rows[rows.length - 1] || null;
  if (!last) return null;
  const quadrant = last.rawSeason || null;
  const season = last.season || null; // 확정 국면(2개월 연속)
  const shown = quadrant || season;
  const meta = shown ? SEASONS[shown] : null;
  const g = last.g;
  const i = last.i;
  const gUp = g != null && g > 0;
  const weakGrowth = g != null && Math.abs(g) < CYCLE_PARAMS.growthThreshold;
  let boundary = null;
  if (weakGrowth && i != null && i > CYCLE_PARAMS.inflationThreshold) boundary = '여름(Mid) ↔ 가을(Late) 경계';
  else if (weakGrowth && i != null) boundary = '봄(Early) ↔ 여름(Mid) 경계';
  const statusLabel =
    last.status === 'confirmed'
      ? '확정'
      : last.status === 'weak'
        ? last.rawSeason && last.season && last.rawSeason === last.season
          ? '신호 약함 — 확정 국면 유지'
          : '확정 유보 — 신호 약함'
        : last.status === 'pending'
          ? `유예 — ${CYCLE_PARAMS.confirmMonths - last.streak}개월 더 확인 필요`
          : last.status === 'hold'
            ? '보류 — 기존 국면 유지'
            : '판정 없음';
  /* D8 — 금리(R)·NFCI·T10Y3M 은 국면을 정하는 G·I 와 기준월이 다를 수 있다.
   * 그 달에 값이 없으면 마지막 관측월과 몇 달 전인지(gap)를 그대로 넘긴다. */
  const ref = last.ref || null;
  const staleAxes = ref
    ? Object.entries(ref)
        .filter(([, v]) => !v || v.gap > 0)
        .map(([key, v]) => ({ key, m: v ? v.m : null, gap: v ? v.gap : null }))
    : [];
  /* 22라운드 D·F — 새로 더한 축은 판정 투표권 없이 화면 표시용으로만 넘긴다. */
  const parts = last.parts || {};
  const t5 = parts.t5yifr;
  const expectation =
    t5 == null
      ? null
      : {
          m: ref && ref.t5yifr ? ref.t5yifr.m : last.m,
          v: t5,
          alert: t5 >= CYCLE_PARAMS.expectationAlertPp,
          level: t5 >= CYCLE_PARAMS.expectationTopPp ? 'high' : t5 >= CYCLE_PARAMS.expectationAlertPp ? 'watch' : 'ok',
          threshold: CYCLE_PARAMS.expectationAlertPp,
        };
  const ratePath =
    parts.dgs2 == null && parts.dgs2Dff == null
      ? null
      : {
          m: ref && ref.dgs2 ? ref.dgs2.m : last.m,
          dgs2: parts.dgs2 == null ? null : parts.dgs2,
          dff: parts.dff == null ? null : parts.dff,
          diff: parts.dgs2Dff == null ? null : parts.dgs2Dff,
        };
  return {
    asOf: last.m,
    season,
    quadrant,    label: meta ? meta.ko : '중립',
    en: meta ? meta.en : '—',
    grade: meta ? meta.grade : '중립',
    icon: meta ? meta.icon : '·',
    phase: meta ? meta.phase : '중립',
    color: meta ? meta.color : '#8b8f86',
    status: last.status,
    statusLabel,
    strength: last.strength || null,
    streak: last.streak,
    boundary,
    g,
    dG: last.dG,
    i,
    r: last.r,
    nfci: last.nfci,
    pivot: last.pivot,
    why: last.why,
    trigger: nextTrigger({ g, i, r: last.r }),
    cond: last.cond || null,
    parts: last.parts,
    /* 23라운드 ① — 경보(권한 0). 지금 달의 경보와 전체 기간의 발생 이력을 함께 넘긴다.
     * 화면·데이터가 '경보를 띄웠다'는 사실과 '비중을 바꾸지 않았다'는 사실을 같이 남길 수 있게. */
    alerts: last.alerts || [],
    /* 28라운드 ③ — 꼬리보험 플래그 상태를 데이터에도 남긴다(기본 OFF · 국면·비중·주문에 미적용). */
    tailInsurance: { enabled: Boolean(CYCLE_PARAMS.tailInsurance.enabled), nfciAbove: CYCLE_PARAMS.tailInsurance.nfciAbove, riskCutPp: CYCLE_PARAMS.tailInsurance.riskCutPp },
    weightClip: CYCLE_PARAMS.weightClip,
    alertHistory: ['NFCI_STRESS', 'REAL_RATE_TIGHT'].map((code) => {
      const hit = rows.filter((r) => (r.alerts || []).some((a) => a.code === code));
      return { code, months: hit.length, first: hit.length ? hit[0].m : null, last: hit.length ? hit[hit.length - 1].m : null };
    }),
    alertRules: CYCLE_PARAMS.alertRules,
    inflationConflict: Boolean(last.inflationConflict),
    inflation: {
      m: last.m,
      iCpi: parts.iCpi == null ? null : parts.iCpi,
      iPce: parts.iPce == null ? null : parts.iPce,
      conflict: Boolean(last.inflationConflict),
      source: parts.inflationSource || (parts.iCpi != null || parts.iPce != null ? null : 'none'),
      /* 로드맵 90 0단계 — 가용 축·출처·확정 가능 여부를 화면·검수에 그대로 넘긴다. */
      availableAxes: [parts.iCpi != null ? 'cpi' : null, parts.iPce != null ? 'pce' : null].filter(Boolean),
      singleSource: [parts.iCpi, parts.iPce].filter((v) => v != null).length === 1,
      confirmable: i != null && !last.inflationConflict,
      blockedReason: i == null ? (parts.inflationSource === 'none' ? 'core_input_missing' : 'core_input_missing') : last.inflationConflict ? 'cpi_pce_conflict' : null,
      weights: CYCLE_PARAMS.inflationWeights,
    },
    expectation,
    ratePath,
    refMonths: ref
      ? {
          cfnai: ref.cfnai || null,
          claims: ref.claims || null,
          coreCpi: ref.coreCpi || null,
          corePce: ref.corePce || null,
          t5yifr: ref.t5yifr || null,
          dgs2: ref.dgs2 || null,
          dfii5: ref.dfii5 || null,
          dff: ref.dff || null,
          nfci: ref.nfci || null,
          t10y3m: ref.t10y3m || null,
          leading: ref.leading || null,
          exports: ref.exports || null,
          baseRate: ref.baseRate || null,
        }
      : null,
    staleAxes,
    sideSince: last.sideSince || null,
    gSide: last.gSide || null,
    iSide: last.iSide || null,
    exportAxisExcluded: Boolean(last.exportAxisExcluded),
    /* 27라운드 C — 연속 제외 개월수 · 실제 적용 가중치(선행 100% / 수출 0%). */
    exportExcludedMonths: Number(last.exportExcludedMonths) || 0,
    exportStreakWarn: (Number(last.exportExcludedMonths) || 0) >= 3,
    exportAppliedWeights: last.exportAppliedWeights || null,
    /* 27라운드 A — 신용축 상태(unknown = 데이터 미연동, 결측≠중립≠완화). */
    creditState: last.creditState || null,
    /* 40R 합의 B-1 ⑥(경기 P0-1) — 확정 / 후보 / 기준월 / 유사도를 **별도 필드**로 강제한다.
     * 화면이 하나의 '현재 국면'으로 합쳐 부르지 못하게 여기서 이름을 나눠 준다. */
    display: (() => {
      const sim = g != null && i != null ? seasonWeights({ g, i }) : null;
      const confirmedMeta = season ? SEASONS[season] : null;
      const candidateMeta = quadrant ? SEASONS[quadrant] : null;
      return {
        baseMonth: last.m,
        confirmedSeason: season,
        confirmedLabel: confirmedMeta ? confirmedMeta.ko : null,
        confirmedTag: '확정 국면',
        confirmedRule: '유효·강한 신호 2개월 연속',
        confirmedSince: last.confirmedSince ?? null,
        monthsSinceConfirmed:
          last.confirmedSince && last.m ? (Number(last.m.slice(0, 4)) - Number(last.confirmedSince.slice(0, 4))) * 12 + (Number(last.m.slice(5, 7)) - Number(last.confirmedSince.slice(5, 7))) : null,
        candidateSeason: quadrant,
        candidateLabel: candidateMeta ? candidateMeta.ko : null,
        candidateTag: '이번 달 후보',
        candidateIsConfirmed: Boolean(season && quadrant && season === quadrant),
        confirmMonthsRemaining: last.status === 'pending' ? Math.max(0, CYCLE_PARAMS.confirmMonths - (Number(last.streak) || 0)) : 0,
        confirmedIsOfficialRecession: false,
        similarity: sim,
        similarityLabel: '유사도',
        similarityIsProbability: false,
        similarityNote: '유사도 = 4계절 중심까지의 거리를 정규화한 2축 상대 가중치(발생 확률 아님, 합 100%).',
        officialRecessionJudgment: false,
        scopeNote: SEASON_SCOPE_NOTE,
        limitedReference: Boolean(last.limitedReference),
      };
    })(),
    /* 40R B-1 ⑤(P0-3) — 선행 단독(수출 축 제외)이면 '제한적 참고'. */
    limitedReference: Boolean(last.limitedReference),
    confirmable: last.confirmable !== false,
    market: label,
  };
}

/**
 * 4단계 시계 위 핀 위치. 가로축 = 물가(낮음 ← → 높음), 세로축 = 경기(약함 ↓ ↑ 강함).
 *  이렇게 두면 왼쪽 위 봄 → 오른쪽 위 여름 → 오른쪽 아래 가을 → 왼쪽 아래 겨울로
 *  그림에서 '시계 방향'이 되고, 사분면의 (경기, 물가) 조합도 그대로 맞는다.
 *  각도 = atan2(경기, 물가) — 오른쪽 0°, 위 90°.
 */
function phasePoint(summary, { radius = 0.325 } = {}) {
  if (!summary || summary.g == null || summary.i == null) return null;
  const ix = clip(summary.i / CYCLE_PARAMS.weightClip, -1, 1);
  const gy = clip(summary.g / CYCLE_PARAMS.weightClip, -1, 1);
  const ang = Math.atan2(gy, ix);
  return {
    angleDeg: round((ang * 180) / Math.PI, 1),
    x: round(0.5 + Math.cos(ang) * radius, 4),
    y: round(0.5 - Math.sin(ang) * radius, 4),
    ix: round(ix, 3),
    gy: round(gy, 3),
  };
}

/** 사분면 중심(정규화 좌표: x=물가, y=경기). 봄=왼쪽 위, 여름=오른쪽 위, 가을=오른쪽 아래, 겨울=왼쪽 아래. */
const SEASON_CENTERS = {
  spring: { x: -0.5, y: 0.5 },
  summer: { x: 0.5, y: 0.5 },
  autumn: { x: 0.5, y: -0.5 },
  winter: { x: -0.5, y: -0.5 },
};

/**
 * 계절별 비중(%) — (G, I) 위치에서 4계절 중심까지의 거리를 소프트맥스로 바꾸고 합계 100으로 맞춘다.
 *  확률 예측이 아니라 '지금 위치가 어느 계절에 가까운가'를 나타내는 상대 비중이다.
 *  σ=0.8: 경계선 부근이면 인접한 두 계절이 비슷하게, 중심에 가까우면 그 계절이 크게 나온다.
 *  (G, I) 는 CYCLE_PARAMS.weightClip(28라운드 0.6→1.0) 으로 나눈 뒤 ±1 로 자른다 — 상한에 붙으면
 *  그 축은 더 움직여도 비중이 반응하지 않는다(화면이 그 사실을 '포화값'으로 적는다).
 */
function seasonWeights(summary, { sigma = 0.8 } = {}) {
  if (!summary || summary.g == null || summary.i == null) return null;
  const x = clip(summary.i / CYCLE_PARAMS.weightClip, -1, 1);
  const y = clip(summary.g / CYCLE_PARAMS.weightClip, -1, 1);
  const keys = Object.keys(SEASON_CENTERS);
  const raw = {};
  let sum = 0;
  for (const k of keys) {
    const c = SEASON_CENTERS[k];
    const d2 = (x - c.x) ** 2 + (y - c.y) ** 2;
    raw[k] = Math.exp(-d2 / (2 * sigma * sigma));
    sum += raw[k];
  }
  const pct = {};
  for (const k of keys) pct[k] = Math.round((raw[k] / sum) * 1000) / 10;
  const maxKey = keys.reduce((a, b) => (pct[b] > pct[a] ? b : a), keys[0]);
  const residual = Math.round((100 - keys.reduce((s, k) => s + pct[k], 0)) * 10) / 10;
  pct[maxKey] = Math.round((pct[maxKey] + residual) * 10) / 10;
  return { spring: pct.spring, summer: pct.summer, autumn: pct.autumn, winter: pct.winter };
}

/* ---------------- 화면 표시용 국면(2번 탭 히어로) ----------------
 * 판정(2개월 연속 확정 국면)과 화면 제목은 서로 다른 물음에 답한다.
 *  - 판정: "지금 국면을 확정할 수 있나" — 축별 히스테리시스 + 2개월 연속 규칙.
 *  - 제목: "지금 경기·물가 위치가 어느 계절 어디쯤인가" — 4계절 비중 1등 + 경계면 초/늦 접두어.
 * 기존 '오늘의 판단'·'간이 전략 시뮬레이션'의 판정·실전 비중에는 쓰지 않는다. */

/** 사계절 시계방향 순서 — 봄 → 여름 → 가을 → 겨울 → 봄. */
const SEASON_CYCLE = ['spring', 'summer', 'autumn', 'winter'];

/** G·I 부호만 보는 '가장 가까운 계절'(축별 히스테리시스 없음) — 최근 12개월 막대 색에 쓴다. */
function nearestSeason(g, i) {
  if (g == null || i == null) return null;
  const p = CYCLE_PARAMS;
  if (g > 0) return i > p.inflationThreshold ? 'summer' : 'spring';
  return i > p.inflationThreshold ? 'autumn' : 'winter';
}

/**
 * 히어로 제목 — 4계절 비중 1등 계절을 부르되, 경계 구간이면 초/늦 접두어로 방향을 보인다.
 *  경계 = (|G| < 0.15 또는 |I| < 0.3 같은 약한 신호) 이고 1·2등 격차 < 15%p.
 *   2등이 시계방향 '다음' 계절 → 늦여름(다음 계절로 넘어가는 중)
 *   2등이 시계방향 '이전' 계절 → 초가을(앞 계절에서 막 넘어옴)
 *  경계가 아니면 접두어 없이 계절 이름만 쓴다.
 */
function displayVerdict(summary, weights) {
  if (!summary || summary.g == null || summary.i == null) return null;
  const p = CYCLE_PARAMS;
  const w = weights || seasonWeights(summary);
  if (!w) return null;
  const order = SEASON_CYCLE;
  const topKey = order.reduce((a, b) => ((w[b] || 0) > (w[a] || 0) ? b : a), order[0]);
  const rest = order.filter((k) => k !== topKey);
  const secondKey = rest.reduce((a, b) => ((w[b] || 0) > (w[a] || 0) ? b : a), rest[0]);
  const topPct = Math.round((w[topKey] || 0) * 10) / 10;
  const secondPct = Math.round((w[secondKey] || 0) * 10) / 10;
  const gap = Math.round((topPct - secondPct) * 10) / 10;
  const weak = Math.abs(summary.g) < p.growthThreshold || Math.abs(summary.i) < p.inflationThreshold;
  const iTop = order.indexOf(topKey);
  const isNext = secondKey === order[(iTop + 1) % order.length];
  const isPrev = secondKey === order[(iTop + order.length - 1) % order.length];
  const pair = weak && gap < 15 && (isNext || isPrev);
  const top = SEASONS[topKey];
  const second = SEASONS[secondKey];
  const label = pair ? `${isNext ? '늦' : '초'}${top.ko}` : top.ko;
  const gWord =
    summary.g >= p.growthThreshold ? '경기 확장' : summary.g <= -p.growthThreshold ? '경기 수축' : '경기 중립';
  const iWord =
    summary.i > p.inflationThreshold ? '물가 재가속' : summary.i < -p.inflationThreshold ? '물가 둔화' : '물가 안정';
  const rWord =
    summary.r == null ? null : summary.r >= p.rateTightZ ? '실질금리 긴축' : summary.r <= -p.rateTightZ ? '실질금리 완화' : null;
  /* 27라운드 A — 신용 상태를 히어로 원인 줄에도 그대로 적는다(결측을 '완화'로 쓰지 않는다). */
  const creditWord =
    summary.creditState === 'unknown'
      ? '신용 미확인(데이터 미연동)'
      : summary.creditState === 'neutral'
        ? '신용 중립'
        : summary.creditState === 'tight'
          ? '신용 조임(경보)'
          : summary.creditState === 'easy'
            ? '신용 완화'
            : null;
  return {
    mode: pair ? 'pair' : 'single',
    season: topKey,
    label,
    icon: top.icon,
    en: top.en,
    grade: top.grade,
    topLabel: top.ko,
    topPct,
    second: secondKey,
    secondLabel: second.ko,
    secondIcon: second.icon,
    secondPct,
    gap,
    weak,
    edge: pair ? (isNext ? 'late' : 'early') : null,
    badge: pair ? `${isNext ? `${top.ko}↔${second.ko}` : `${second.ko}↔${top.ko}`} 경계 · 신호 약함` : null,
    why: [gWord, iWord, rWord, creditWord].filter(Boolean).join(' + '),
  };
}

/* ---------------- 22라운드 ③·④ — 확인용 지표와 소프트-하드 괴리 ----------------
 * 둘 다 '읽는 눈'을 돕는 참고 장치다. 국면 점수(G·I·R)·실전 비중·주문에는 손대지 않는다. */

const toMap = (src) => {
  if (!src) return new Map();
  if (src instanceof Map) return src;
  return new Map(Object.entries(src).filter(([, v]) => v != null && Number.isFinite(Number(v))).map(([k, v]) => [k, Number(v)]));
};

/**
 * ③ 무투표 확인 카드 — 산업생산·실질 소매판매의 '실물 폭'을 숫자로만 보여 준다.
 *  levels: Map<월, 값>. asOf 가 없으면 마지막 관측월.
 *  반환: { asOf, level, mom3, mom6, yoy, dir, rows[최근 tail개월] }
 *  mom3 = 3개월 변화의 연율(%), yoy = 전년동월비(%).
 *  판정·투표에는 쓰지 않는다(합의 E: CFNAI·실업수당 2종 투표 유지).
 */
function realSideCheck(levels, { asOf = null, tail = 6 } = {}) {
  const map = toMap(levels);
  if (!map.size) return null;
  const keys = [...map.keys()].sort();
  const lastM = asOf && map.has(asOf) ? asOf : keys[keys.length - 1];
  const at = (m) => (map.has(m) ? map.get(m) : null);
  const now = at(lastM);
  if (now == null) return null;
  const a3 = at(monthAdd(lastM, -3));
  const a6 = at(monthAdd(lastM, -6));
  const a12 = at(monthAdd(lastM, -12));
  const mom3 = a3 != null && a3 > 0 ? (now / a3) ** 4 * 100 - 100 : null;
  const mom6 = a6 != null && a6 > 0 ? (now / a6) ** 2 * 100 - 100 : null;
  const yoy = a12 != null && a12 > 0 ? (now / a12 - 1) * 100 : null;
  const dir = mom3 == null ? null : mom3 >= 0.3 ? 'up' : mom3 <= -0.3 ? 'down' : 'flat';
  const from = Math.max(0, keys.length - Math.max(2, tail));
  const rows = keys.slice(from).map((m) => {
    const b = at(monthAdd(m, -3));
    const v = map.get(m);
    return { m, v: round(v, 2), mom3: b != null && b > 0 && v != null ? round((v / b) ** 4 * 100 - 100, 2) : null };
  });
  return {
    asOf: lastM,
    level: round(now, 2),
    mom3: mom3 == null ? null : round(mom3, 2),
    mom6: mom6 == null ? null : round(mom6, 2),
    yoy: yoy == null ? null : round(yoy, 2),
    dir,
    rows,
    scope: '국면 점수·투표에 미반영(참고)',
  };
}

/**
 * ④ 소프트(설문)-하드(실물) 괴리 2단 경보 (22라운드 합의 C).
 *
 * 조건 — 아래 두 달 모두에서
 *   소프트: ISM 3종 중 2개 이상 ≥ 52
 *   하드  : CFNAI(3개월 평균) < 0 또는 비농업고용 전월비 ≤ 0
 * 이면 '심리-실물 괴리' 배지. 같은 상태에서 CFNAI < −0.15 이면 2단(신규 확대 1개월 유보·감속 안내).
 * 매매를 막지 않는다(차단 없음).
 *
 * 입력은 화면이 가진 값 그대로 받는다(엔진은 순수 계산만).
 *   ismMonths: [{ m:'2026-10', values:[ISM제조, ISM신규주문, ISM서비스] }] — 최신이 마지막
 *   cfnai    : [{ m, v }] — 월별 CFNAI 3개월 평균(오래된 순)
 *   payrolls : [{ m, v }] — 비농업고용 전월비(천명, 오래된 순)
 */
function softHardDivergence({ ismMonths = [], cfnai = [], payrolls = [] } = {}) {
  const p = CYCLE_PARAMS.divergence;
  const latestAt = (rows, m) => {
    const list = (rows || []).filter((r) => r && r.m && r.m <= m && r.v != null && Number.isFinite(r.v)).sort((a, b) => (a.m < b.m ? -1 : 1));
    return list.length ? list[list.length - 1] : null;
  };
  const ismList = (ismMonths || []).filter((r) => r && r.m && Array.isArray(r.values) && r.values.some((v) => v != null));
  const window = ismList.slice(-p.months);
  const checks = window.map((mm) => {
    const vals = mm.values.filter((v) => v != null && Number.isFinite(v));
    const hits = vals.filter((v) => v >= p.ismLevel).length;
    const soft = vals.length >= 3 && hits >= p.ismMinCount;
    const c = latestAt(cfnai, mm.m);
    const pr = latestAt(payrolls, mm.m);
    const hardCfnai = Boolean(c && c.v < p.cfnaiLevel);
    const hardPayroll = Boolean(pr && pr.v <= p.payrollLevel);
    return {
      m: mm.m,
      ism: vals.map((v) => round(v, 2)),
      ismHits: hits,
      soft,
      cfnai: c ? { m: c.m, v: round(c.v, 2) } : null,
      payroll: pr ? { m: pr.m, v: round(pr.v, 2) } : null,
      hard: hardCfnai || hardPayroll,
      hardBy: hardCfnai ? 'cfnai' : hardPayroll ? 'payroll' : null,
    };
  });
  const active = checks.length >= p.months && checks.every((c) => c.soft && c.hard);
  const latest = checks.length ? checks[checks.length - 1] : null;
  /* 아직 2개월을 못 채우고 이번 달만 조건에 맞는 상태 — 배지는 띄우되 '형성 1개월째'로 적는다. */
  const forming = !active && Boolean(latest && latest.soft && latest.hard);
  const lastMonth = window.length ? window[window.length - 1].m : null;
  const latestCfnai = lastMonth ? latestAt(cfnai, lastMonth) : null;
  const slow = Boolean(latestCfnai && latestCfnai.v < p.cfnaiSlow);
  /* 해소 추적 — ISM 이 50 아래로 내려가면 '하방 강화', CFNAI 가 +0.15 이상 2개월이면 괴리 해소로 본다. */
  const latestIsm = window.length ? window[window.length - 1].values.filter((v) => v != null) : [];
  const ismBelow = latestIsm.length === 3 && latestIsm.every((v) => v < p.ismBreakdown);
  const cfnaiTail = (cfnai || []).filter((r) => r && r.v != null).sort((a, b) => (a.m < b.m ? -1 : 1)).slice(-p.months);
  const resolved = cfnaiTail.length >= p.months && cfnaiTail.every((r) => r.v >= p.resolveCfnai);
  let state = 'none';
  let level = 0;
  if (active) {
    state = 'active';
    level = slow ? 3 : 2;
  } else if (forming) {
    state = 'forming';
    level = 1;
  } else if (resolved) {
    state = 'resolved';
  } else if (ismBelow) {
    state = 'soft-breakdown';
  }
  return {
    active,
    forming,
    level,
    state,
    slow,
    checks,
    asOf: lastMonth,
    threshold: { ism: p.ismLevel, ismMinCount: p.ismMinCount, cfnai: p.cfnaiLevel, payroll: p.payrollLevel, months: p.months, slow: p.cfnaiSlow },
    note:
      state === 'active'
        ? slow
          ? '심리-실물 괴리 2단 — CFNAI 가 −0.15 아래로 더 꺾였습니다. 신규 위험자산 확대를 1개월 유보·감속하세요(매매 차단은 아닙니다).'
          : '심리-실물 괴리 — 설문(ISM)은 52 위인데 실물(CFNAI·고용)은 0 아래입니다. 체제 전환 초기의 마찰 신호로, 새 확대는 한 번 더 확인하세요(매매 차단은 아닙니다).'
        : state === 'forming'
          ? '심리-실물 괴리 형성 — 이번 달만 조건에 맞고, 2개월째가 확인되면 경보로 올라갑니다(지금은 경보 아님).'
          : state === 'resolved'
            ? '괴리 해소 — CFNAI 가 +0.15 이상 2개월 이어졌습니다.'
            : state === 'soft-breakdown'
              ? 'ISM 이 50 아래로 내려가 심리도 꺾였습니다(괴리 해소가 아니라 하방 강화).'
              : '지금은 소프트-하드 괴리 조건에 해당하지 않습니다.',
  };
}

/** 가을/겨울 방어자산 — 15라운드 전원 합의 표(비중 %). */
const DEFENSIVE_GUIDE = {
  autumn: {
    key: 'autumn',
    title: '가을(스태그) 방어자산',
    note: '물가가 고착되고 실질금리가 올라 장기채가 주식과 함께 빠집니다(2022년). 중장기 국채는 넣지 않습니다.',
    rows: [
      { key: '현금·초단기채 (SGOV·KOFR·CD)', pct: 70 },
      { key: '중장기 국채', pct: 0, ban: true },
      { key: '금 (GLD 등)', pct: 20 },
      { key: '달러 현금성', pct: 10 },
    ],
  },
  winter: {
    key: 'winter',
    title: '겨울(둔화·수축) 방어자산',
    note: '금리 인하가 시작되면 듀레이션이 수익이 됩니다. 단, 완화(인하)가 확인된 뒤에만 편입합니다.',
    rows: [
      { key: '현금·초단기채 (SGOV·KOFR·CD)', pct: 30 },
      { key: '중장기 국채', pct: 50 },
      { key: '금 (GLD 등)', pct: 10 },
      { key: '달러 현금성', pct: 10 },
    ],
  },
};

/** C안 학술 리밸런싱 밴드: clamp(0.25 × 목표비중, 2%p, 5%p). */
function rebalanceBand(targetPct) {
  const p = CYCLE_PARAMS;
  const raw = p.bandRatio * Number(targetPct || 0);
  return Math.min(p.bandMaxPp, Math.max(p.bandMinPp, raw));
}

/* ============================================================================
 * 29라운드 (v26) — CFA 기반 한·미 경기 사이클 고도화 및 엔진 단일화 확장
 *
 * 기존 v25 함수(buildUsRows, buildKrRows, classifySides)는 회귀 패리티를 위해
 * 100% 보존하고, v26 단일 엔진용 함수(buildUsRowsV26, buildKrRowsV26,
 * classifySidesV26, seasonWeightsToShare)를 별도 export 로 제공한다.
 * ============================================================================ */

const CYCLE_PARAMS_V26 = {
  ...CYCLE_PARAMS,
  // 1) 물가 레벨 게이트 — 저물가 반등(리플레이션)과 고물가 재가속(스태그) 분리
  inflationLevelFloor: 2.0,   // coreYoy < 2.0% 이면 단기 반등(I > +0.3)을 인플레 과열로 보지 않음
  inflationLevelWarn: 2.2,    // I > +0.3%p 와 결합해 물가 상승(up) 확정
  inflationLevelSticky: 3.0,  // coreYoy >= 3.0% & I > -0.3%p 이면 긴축 압력(up) 유지
  // 2) T10Y3M 역전 해제 후 겨울 경계 유효 창 (1개월 → 6개월)
  pivotActiveMonths: 6,
  claimsSpikeRatio: 1.15,     // 신규 실업수당 52주(12개월) 저점 대비 +15% 이상 악화
  // 3) 한국 소규모 개방경제 복합 경기 축 G_kr 가중치 (합 1.0)
  krGrowthWeights: {
    usGrowth: 0.35,           // 글로벌(미국) 실물 경기 G_us
    leadMom3: 0.35,           // 한국 선행지수 3개월 모멘텀 Z (수준 착시 제거)
    exportsWin: 0.15,         // 수출 YoY ±40% 윈저라이징 후 Z (±2.0 캡)
    fxStability: 0.15,        // 원/달러 3개월 변화율 부호반전 Z (원화 안정/강세 = +)
  },
  krExportWinsorPct: 40,
  krExportZCap: 2.0,
  // 4) 한국 회사채 AA- 3년 − 국고채 3년 신용 스프레드 경보(%p)
  krCreditAlert: { watch: 1.2, stress: 1.8 },
};

/**
 * v26 국면 판정(물가 레벨 게이트 + 6개월 금리차 정상화 창 + 한국 신용 스프레드 경보 반영).
 */
function classifySidesV26(rows, params = CYCLE_PARAMS_V26) {
  let gSide = null;
  let iSide = null;
  let gSince = null;
  let iSince = null;
  return rows.map((row) => {
    if (row.g != null) {
      if (row.g >= params.growthThreshold) {
        gSide = 'up';
        gSince = row.m;
      } else if (row.g <= -params.growthThreshold) {
        gSide = 'down';
        gSince = row.m;
      } else if (!gSide) {
        gSide = row.g >= 0 ? 'up' : 'down';
        gSince = row.m;
      }
    }
    const coreYoy = row.parts?.coreYoy ?? null;
    if (row.i != null) {
      if (coreYoy != null) {
        const isUp =
          (row.i > params.inflationThreshold && coreYoy >= params.inflationLevelWarn) ||
          (coreYoy >= params.inflationLevelSticky && row.i > -params.inflationThreshold);
        const isDown =
          (row.i < -params.inflationThreshold && coreYoy < params.inflationLevelSticky) ||
          coreYoy < params.inflationLevelFloor;
        if (isUp) {
          iSide = 'up';
          iSince = row.m;
        } else if (isDown) {
          iSide = 'down';
          iSince = row.m;
        } else if (!iSide) {
          iSide = row.i > 0 && coreYoy >= params.inflationLevelFloor ? 'up' : 'down';
          iSince = row.m;
        }
      } else {
        if (row.i > params.inflationThreshold) {
          iSide = 'up';
          iSince = row.m;
        } else if (row.i < -params.inflationThreshold) {
          iSide = 'down';
          iSince = row.m;
        } else if (!iSide) {
          iSide = row.i > 0 ? 'up' : 'down';
          iSince = row.m;
        }
      }
    }

    let season = row.g == null || row.i == null ? null : quadrantSeason(gSide, iSide);
    if (season && gSide === 'down' && row.pivotV26) season = 'winter';

    const strong =
      row.g != null &&
      row.i != null &&
      Math.abs(row.g) >= params.growthThreshold &&
      Math.abs(row.i) >= params.inflationThreshold &&
      !row.inflationConflict;

    const alerts = [];
    if (row.nfci != null && row.nfci > params.alertRules.nfciStress) {
      alerts.push({ code: 'NFCI_STRESS', level: 'warn', m: row.m, value: row.nfci });
    }
    if (row.r != null && row.r > params.alertRules.realRateTight) {
      alerts.push({ code: 'REAL_RATE_TIGHT', level: 'warn', m: row.m, value: row.r });
    }
    if (row.krCreditSpread != null) {
      if (row.krCreditSpread >= params.krCreditAlert.stress) {
        alerts.push({ code: 'KR_CREDIT_STRESS', level: 'warn', m: row.m, value: row.krCreditSpread });
      } else if (row.krCreditSpread >= params.krCreditAlert.watch) {
        alerts.push({ code: 'KR_CREDIT_WATCH', level: 'info', m: row.m, value: row.krCreditSpread });
      }
    }

    const creditState =
      row.krCreditSpread != null
        ? row.krCreditSpread >= params.krCreditAlert.stress
          ? 'tight'
          : row.krCreditSpread >= params.krCreditAlert.watch
            ? 'neutral'
            : 'easy'
        : row.nfci == null
          ? 'unknown'
          : row.nfci > 0
            ? 'tight'
            : row.nfci === 0
              ? 'neutral'
              : 'easy';

    return {
      ...row,
      alerts,
      creditState,
      gSide,
      iSide,
      sideSince: { g: gSince, i: iSince },
      rawSeason: season,
      strength: season ? (strong ? 'strong' : 'weak') : null,
    };
  });
}

/**
 * 미국 v26 시계열 생성 — 물가 레벨 게이트 + 6개월 T10Y3M 정상화 창 적용.
 */
function buildUsRowsV26(inputs, params = CYCLE_PARAMS_V26) {
  const baseRows = buildUsRows(inputs);
  const months = inputs.months;
  const t10y3m = alignSeries(months, inputs.t10y3m);
  const claims = alignSeries(months, inputs.claims);
  const coreCpi = alignSeries(months, inputs.coreCpi);
  const corePce = inputs.corePce ? alignSeries(months, inputs.corePce) : months.map(() => null);

  let uninvertCountdown = 0;
  const enriched = baseRows.map((row, i) => {
    const prev1 = i > 0 ? t10y3m[i - 1] : null;
    const cur = t10y3m[i];
    if (cur != null && cur >= 0 && prev1 != null && prev1 < 0) {
      uninvertCountdown = params.pivotActiveMonths;
    } else if (cur != null && cur < 0) {
      uninvertCountdown = 0;
    } else if (uninvertCountdown > 0) {
      uninvertCountdown -= 1;
    }

    // 실업수당 12개월 저점 대비 +15% 이상 악화 여부
    const clWin = claims.slice(Math.max(0, i - 11), i + 1).filter((v) => v != null && v > 0);
    const clLow = clWin.length >= 6 ? Math.min(...clWin) : null;
    const claimsSpiked = claims[i] != null && clLow != null && claims[i] >= clLow * params.claimsSpikeRatio;
    const pivotV26 = uninvertCountdown > 0 && claimsSpiked;

    // 근원 CPI·PCE YoY 평균 (물가 레벨 게이트용)
    const cpiBase = backValue(coreCpi, i, 12);
    const cpiYoy = coreCpi[i] != null && cpiBase != null && cpiBase > 0 ? (coreCpi[i] / cpiBase - 1) * 100 : null;
    const pceBase = backValue(corePce, i, 12);
    const pceYoy = corePce[i] != null && pceBase != null && pceBase > 0 ? (corePce[i] / pceBase - 1) * 100 : null;
    const yoyList = [cpiYoy, pceYoy].filter((v) => v != null);
    const coreYoyAvg = yoyList.length ? round(yoyList.reduce((a, b) => a + b, 0) / yoyList.length, 2) : row.parts.coreYoy;

    return {
      ...row,
      pivotV26,
      parts: {
        ...row.parts,
        coreYoy: coreYoyAvg,
        uninvertCountdown,
        claimsSpiked,
      },
    };
  });

  return confirmSeasons(classifySidesV26(enriched, params));
}

/**
 * 한국 v26 복합 시계열 생성 — 소규모 개방경제 4요소 복합 G_kr + 신용 스프레드 경보.
 * inputs: buildKrRows 입력 + { usG?: Map, usdkrw?: Map, krCreditSpread?: Map }
 */
function buildKrRowsV26(inputs, params = CYCLE_PARAMS_V26) {
  const months = inputs.months;
  const leading = alignSeries(months, inputs.leading);
  const exportsV = alignSeries(months, inputs.exports);
  const core = alignSeries(months, inputs.coreCpi);
  const base = alignSeries(months, inputs.baseRate);
  const longRate = inputs.longRate ? alignSeries(months, inputs.longRate) : months.map(() => null);
  const usG = inputs.usG ? alignSeries(months, inputs.usG) : months.map(() => null);
  const usdkrw = inputs.usdkrw ? alignSeries(months, inputs.usdkrw) : months.map(() => null);
  const krSpread = inputs.krCreditSpread ? alignSeries(months, inputs.krCreditSpread) : months.map(() => null);

  // 1) 선행지수 3개월 모멘텀 Z
  const leadingMom3 = months.map((_, i) => {
    const a = backValue(leading, i, 3);
    return a == null || leading[i] == null ? null : leading[i] - a;
  });
  const leadMomZ = rollingZ(leadingMom3, { window: params.zWindow, min: params.zMin, clipTo: params.zClip });

  // 2) 수출 3개월 평균 YoY → ±40% 윈저라이징 후 Z (±2.0 캡)
  const expYoYWin = months.map((_, i) => {
    const win3 = (end) => {
      if (end < 2) return null;
      const s = exportsV.slice(end - 2, end + 1);
      return s.length === 3 && s.every((v) => v != null) ? s.reduce((a, b) => a + b, 0) / 3 : null;
    };
    const now = win3(i);
    const prev = win3(i - 12);
    if (now == null || prev == null || prev <= 0) return null;
    const raw = (now / prev - 1) * 100;
    return clip(raw, -params.krExportWinsorPct, params.krExportWinsorPct);
  });
  const expZ = rollingZ(expYoYWin, { window: params.zWindow, min: params.zMin, clipTo: params.krExportZCap });

  // 3) 원/달러 3개월 변화율 부호반전 Z (원화 강세/안정 = +)
  const fxImp = months.map((_, i) => {
    const a = backValue(usdkrw, i, 3);
    const b = usdkrw[i];
    if (a == null || b == null || a <= 0 || b <= 0) return null;
    return -(Math.log(b) - Math.log(a)) * 100;
  });
  const fxZ = rollingZ(fxImp, { window: params.zWindow, min: params.zMin, clipTo: params.zClip });

  const w = params.krGrowthWeights;
  const raw = months.map((m, i) => {
    const partsList = [];
    if (usG[i] != null) partsList.push([usG[i], w.usGrowth]);
    if (leadMomZ[i] != null) partsList.push([leadMomZ[i], w.leadMom3]);
    if (expZ[i] != null) partsList.push([expZ[i], w.exportsWin]);
    if (fxZ[i] != null) partsList.push([fxZ[i], w.fxStability]);
    const wSum = partsList.reduce((s, [, wt]) => s + wt, 0);
    // 최소 50% 이상 가용 가중치가 확보될 때만 G_kr 산출
    const g = wSum >= 0.5 ? round(partsList.reduce((s, [v, wt]) => s + v * wt, 0) / wSum, 3) : null;

    const pi3 = piSaar(core, i, 3);
    const pi6 = piSaar(core, i, 6);
    const infl = pi3 == null || pi6 == null ? null : round(pi3 - pi6, 3);
    const coreBase = backValue(core, i, 12);
    const coreYoy = core[i] != null && coreBase != null && coreBase > 0 ? round((core[i] / coreBase - 1) * 100, 2) : null;
    const realPolicy = base[i] != null && coreYoy != null ? round(base[i] - coreYoy, 2) : null;

    return {
      m,
      g,
      dG: null,
      i: infl,
      r: null,
      nfci: null,
      krCreditSpread: krSpread[i] == null ? null : round(krSpread[i], 2),
      pivot: false,
      pivotV26: false,
      parts: {
        leading: leading[i] == null ? null : round(leading[i], 2),
        leadingMom3: leadingMom3[i] == null ? null : round(leadingMom3[i], 2),
        leadMomZ: leadMomZ[i] == null ? null : round(leadMomZ[i], 3),
        expYoYWin: expYoYWin[i] == null ? null : round(expYoYWin[i], 2),
        expZ: expZ[i] == null ? null : round(expZ[i], 3),
        usG: usG[i] == null ? null : round(usG[i], 3),
        fxZ: fxZ[i] == null ? null : round(fxZ[i], 3),
        coreYoy,
        realPolicy,
        baseRate: base[i] == null ? null : round(base[i], 2),
        longRate: longRate[i] == null ? null : round(longRate[i], 2),
        krCreditSpread: krSpread[i] == null ? null : round(krSpread[i], 2),
        weightCoverage: round(wSum, 2),
      },
    };
  });

  const realZ = rollingZ(raw.map((r) => r.parts.realPolicy), { window: params.zWindow, min: params.zMin, clipTo: params.zClip });
  for (let i = 0; i < raw.length; i += 1) {
    raw[i].r = realZ[i] == null ? null : round(realZ[i], 3);
    if (i > 0 && raw[i].g != null && raw[i - 1].g != null) {
      raw[i].dG = round(raw[i].g - raw[i - 1].g, 3);
    }
  }
  return confirmSeasons(classifySidesV26(raw, params));
}

/**
 * seasonWeights({spring, summer, autumn, winter}, 합 100) → blendAllocation 용 0..1 비율 객체로 변환.
 */
function seasonWeightsToShare(weights) {
  if (!weights) return null;
  const keys = ['winter', 'spring', 'summer', 'autumn'];
  const total = keys.reduce((s, k) => s + (Number(weights[k]) || 0), 0);
  if (total <= 0) return null;
  return Object.fromEntries(keys.map((k) => [k, (Number(weights[k]) || 0) / total]));
}

return { CYCLE_PARAMS, SEASONS, SEASON_SCOPE_NOTE, monthIndexOf, clip, mean, std, rollingZ, monthAdd, alignSeries, backValue, annualized, piSaar, quadrantSeason, classifySides, nextTrigger, confirmSeasons, inflationGap, buildUsRows, buildKrRows, summarize, phasePoint, SEASON_CENTERS, seasonWeights, SEASON_CYCLE, nearestSeason, displayVerdict, realSideCheck, softHardDivergence, DEFENSIVE_GUIDE, rebalanceBand, CYCLE_PARAMS_V26, classifySidesV26, buildUsRowsV26, buildKrRowsV26, seasonWeightsToShare };
})();

/* ---- filters.js ---- */
const filters = (() => {

/**
 * macro-cycle-pwa / engine/filters.js
 *
 * 18라운드 4자 만장일치 합의안 ①C6 ②C7 ③C8 을 '시뮬레이션 안에서만' 구현한다.
 *  - 기본 전략(오늘의 판단의 실제 추천 비중)은 건드리지 않는다. 여기 함수는 전부
 *    backtest.js 의 config.targetsTransform 훅으로만 쓰이고, 훅이 없으면 아무 영향이 없다.
 *  - 신호 계산(월말 1회)은 build_backtest.mjs 가 과거 데이터로 미리 만들어 두고,
 *    브라우저는 그 월별 신호를 받아 상한만 적용한다(같은 계산을 두 번 하지 않는다).
 *  - 수치는 17·17.5라운드에서 사전 고정한 임계값 그대로다(결과를 보고 바꾸지 않았다).
 *
 * C6 — 4계층 시장 리스크 필터
 *   ① 지수 10개월 이동평균 하회 ② 20일 실현변동성 25% 초과
 *   ③ NFCI > 0 2주 연속(1주 지연) ④ 신규 실업수당 4주평균 ≥ 52주 최저 × 1.15(1주 지연)
 *   → 신호 0/1/2/3/4개 = 위험자산 상한 100/80/65/45/30%
 * C7 — 비상 낙폭 상한 + 히스테리시스(min(C6 상한, 낙폭 상한))
 *   A안 -10→80 / -15→65 / -18→50 / -20→30 · B안(기본값) -18 구간 삭제, -20→30 통합
 *   복귀는 발동 낙폭 대비 +3%p 회복 + 위험신호 10거래일 연속 정상 → 월말에 최대 +15%p 한 단계
 * C8 — 가을 장기채 정량 트리거(자동 매수 없음, 화면 표시용)
 *   10Y < 3개월 MA AND (신규 실업수당 증가 OR 선행지수 음전환)
 */

const RISKY_ROLES = ['CORE', 'CYCLE'];
const DEFENSIVE_ROLE = 'DEFENSE';
const TACTICAL_ROLE = 'TACTICAL';

const C6_CAPS = [100, 80, 65, 45, 30];
const C7_A = [
  [-20, 30],
  [-18, 50],
  [-15, 65],
  [-10, 80],
];
const C7_B = [
  [-20, 30],
  [-15, 65],
  [-10, 80],
];
const C7_RULES = {
  recoveryPp: 3,
  stepPp: 15,
  floorPct: 30,
};

const FILTER_THRESHOLDS = {
  c6: 'MA10 하회 · 20일 변동성 25% · NFCI>0(2주) · 실업수당 +15% → 상한 100/80/65/45/30%',
  c7: 'A안 -10→80/-15→65/-18→50/-20→30 · B안(기본) -18 삭제·-20→30 통합 · 복귀 +3%p 회복 & 10거래일 정상 → 월말 +15%p',
  c8: '10Y < 3개월 MA AND (실업수당 증가 OR 선행지수 음전환) → 가을 TLT 10~15% (자동 매수 없음)',
};

/* ---------------- 기초 ---------------- */

const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const shiftDate = (iso, days) => new Date(new Date(`${iso}T00:00:00Z`).getTime() + days * 86400000).toISOString().slice(0, 10);
const monthOf = (d) => String(d).slice(0, 7);

/** rows(오름차순 {d,v}) 에서 date 이하 마지막 값의 인덱스. */
function asOfIndex(rows, date) {
  let lo = 0;
  let hi = rows.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].d <= date) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/** 날짜가 속한 달의 바로 전 달(YYYY-MM). */
function prevMonth(mk) {
  const [y, m] = mk.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/* ---------------- C6·C8 월말 신호 ---------------- */

/**
 * 계좌 하나의 월말 신호를 만든다. '그 달 마지막 거래일 종가'까지만 쓴다(룩어헤드 금지).
 * 발표 지연: NFCI·실업수당 1주(7일), 10Y 금리 1일, 선행지수(CFNAI 대체) 2개월.
 * @param {{dates:string[], index:number[], fred:{dgs10:Array,ic4wsa:Array,nfci:Array,cfnai:Array}}} input
 * @returns {Array<{m:string,c:number,cap:number,b:boolean,n:boolean}>} 오름차순
 */
function buildMonthlySignals({ dates, index, fred }) {
  const monthEndIdx = new Map();
  for (let i = 0; i < dates.length; i += 1) {
    const mk = monthOf(dates[i]);
    if (!monthEndIdx.has(mk)) monthEndIdx.set(mk, []);
    monthEndIdx.get(mk).push(i);
  }
  const lastOfMonth = new Map([...monthEndIdx].map(([mk, arr]) => [mk, arr[arr.length - 1]]));
  const monthsSorted = [...lastOfMonth.keys()].sort();
  const monthlyClose = new Map([...lastOfMonth].map(([mk, i]) => [mk, index[i]]));

  const logRet = new Array(dates.length).fill(null);
  for (let i = 1; i < dates.length; i += 1) {
    if (index[i] > 0 && index[i - 1] > 0) logRet[i] = Math.log(index[i] / index[i - 1]);
  }

  const byMonth = new Map();
  for (let mi = 0; mi < monthsSorted.length; mi += 1) {
    const mk = monthsSorted[mi];
    const i = lastOfMonth.get(mk);
    const date = dates[i];

    /* ① 10개월 이동평균 하회 */
    const closes = monthsSorted.slice(Math.max(0, mi - 9), mi + 1).map((m) => monthlyClose.get(m));
    const ma10 = closes.length === 10 ? closes.reduce((a, b) => a + b, 0) / 10 : null;
    const ma10Breach = ma10 != null && index[i] < ma10;

    /* ② 20일 실현변동성 25% 초과 */
    const rets = logRet.slice(Math.max(1, i - 19), i + 1).filter((x) => x != null);
    let vol20 = null;
    if (rets.length >= 15) {
      const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
      const varr = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1);
      vol20 = Math.sqrt(varr) * Math.sqrt(252);
    }
    const volBreach = vol20 != null && vol20 > 0.25;

    /* ③ NFCI > 0 2주 연속(1주 지연) */
    const nfciCut = shiftDate(date, -7);
    const nfciEnd = asOfIndex(fred.nfci, nfciCut);
    const nfciTwo = nfciEnd >= 1 ? [fred.nfci[nfciEnd].v, fred.nfci[nfciEnd - 1].v] : [];
    const nfciBreach = nfciTwo.length === 2 && nfciTwo.every((v) => v > 0);

    /* ④ 신규 실업수당 4주평균 ≥ 52주 최저 × 1.15 (1주 지연) */
    const claimsEnd = asOfIndex(fred.ic4wsa, shiftDate(date, -7));
    let claimsBreach = false;
    let claimsNow = null;
    if (claimsEnd >= 52) {
      const window = fred.ic4wsa.slice(claimsEnd - 51, claimsEnd + 1).map((r) => r.v);
      const low52 = Math.min(...window);
      claimsNow = fred.ic4wsa[claimsEnd].v;
      claimsBreach = claimsNow >= low52 * 1.15;
    }

    const count = [ma10Breach, volBreach, nfciBreach, claimsBreach].filter(Boolean).length;

    /* C8 — 10Y < 3개월 MA AND (실업수당 증가 OR 선행지수 음전환) */
    const dgsEnd = asOfIndex(fred.dgs10, shiftDate(date, -1));
    let tenY = null;
    let tenY3m = null;
    if (dgsEnd >= 0) {
      tenY = fred.dgs10[dgsEnd].v;
      const window = fred.dgs10.slice(Math.max(0, dgsEnd - 62), dgsEnd + 1).map((r) => r.v);
      tenY3m = window.reduce((a, b) => a + b, 0) / window.length;
    }
    const claimsUp = claimsEnd >= 13 && fred.ic4wsa[claimsEnd].v > fred.ic4wsa[claimsEnd - 13].v;
    const [yy, mm] = mk.split('-').map(Number);
    const leiMonth = new Date(Date.UTC(yy, mm - 1 - 2, 1));
    const leiKey = `${leiMonth.getUTCFullYear()}-${String(leiMonth.getUTCMonth() + 1).padStart(2, '0')}`;
    const leiIdx = asOfIndex(fred.cfnai, `${leiKey}-28`);
    const leiNegative = leiIdx >= 0 && fred.cfnai[leiIdx].v < 0;

    byMonth.set(mk, {
      m: mk,
      c: count,
      cap: C6_CAPS[count],
      b: Boolean(tenY != null && tenY3m != null && tenY < tenY3m && (claimsUp || leiNegative)),
      t: round(tenY, 2),
      t3: round(tenY3m, 2),
      u: Boolean(claimsUp),
      l: Boolean(leiNegative),
      n: false,
    });
  }

  /* 정상화 10거래일 연속 — 월말 직전 10거래일이 모두 그 달 신호 0 이었는지 */
  for (const mk of monthsSorted) {
    const i = lastOfMonth.get(mk);
    let ok = true;
    for (let k = 0; k < 10; k += 1) {
      const j = i - k;
      if (j < 0) {
        ok = false;
        break;
      }
      const sj = byMonth.get(monthOf(dates[j]));
      if (!sj || sj.c !== 0) {
        ok = false;
        break;
      }
    }
    byMonth.get(mk).n = ok;
  }

  return monthsSorted.map((mk) => byMonth.get(mk));
}

/* ---------------- 상한 적용 ---------------- */

/**
 * 33라운드 G항 — 계좌의 역할(roles)을 실제로 찾아낸다.
 *
 * 왜 필요한가: 상한 필터(C6·C7)는 '위험자산(CORE·CYCLE)'과 '방어자산(DEFENSE)'을 구분해서
 * 위험자산만 자른다. 역할을 못 찾으면 전부 DEFENSE 로 보여 아무것도 자르지 않는다 —
 * 즉 조용한 no-op 이 된다. 이전 라운드(29R·31R)에서 '앱 경로에서 C6 가 no-op'이었던 원인이
 * 정확히 이 침묵이었고, 데이터에 roles 가 들어온 뒤에도 (a) 배열 형태 roles,
 * (b) 계좌 픽스처의 etfs[].role, (c) 필드 자체가 없는 계좌 는 같은 방식으로 조용히 꺼진다.
 *
 * 해석 순서: ① roles 객체 → ② roles 배열(keys 와 같은 순서) → ③ etfs[].role(픽스처 계좌)
 *           → ④ 아무것도 없으면 missing(침묵하지 않고 호출부가 표시한다).
 *
 * @returns {{roles: object, source: string, missing: boolean, missingKeys: string[]}}
 */
function resolveRoles(account = {}) {
  const keys = Array.isArray(account.keys) && account.keys.length
    ? account.keys
    : Array.isArray(account.etfs)
      ? account.etfs.map((e) => e && e.key).filter(Boolean)
      : [];
  const finish = (roles, source) => {
    const missingKeys = keys.filter((k) => !roles[k]);
    return { roles, source, missing: keys.length > 0 && Object.keys(roles).length === 0, missingKeys };
  };

  const r = account.roles;
  if (r && typeof r === 'object' && !Array.isArray(r)) {
    const out = {};
    for (const k of keys) if (r[k]) out[k] = r[k];
    if (Object.keys(out).length) return finish(out, 'roles');
  }
  if (Array.isArray(r) && r.length) {
    const out = {};
    keys.forEach((k, i) => {
      if (r[i]) out[k] = r[i];
    });
    if (Object.keys(out).length) return finish(out, 'roles-array');
  }
  if (Array.isArray(account.etfs) && account.etfs.length) {
    const out = {};
    for (const e of account.etfs) if (e && e.key && e.role) out[e.key] = e.role;
    if (Object.keys(out).length) return finish(out, 'etfs');
  }
  return finish({}, 'missing');
}

function roleMap(account) {
  const resolved = resolveRoles(account);
  const out = {};
  const keys = Array.isArray(account.keys) && account.keys.length
    ? account.keys
    : Object.keys(resolved.roles);
  for (const k of keys) out[k] = resolved.roles[k] || DEFENSIVE_ROLE;
  return out;
}

/** 위험자산 합계를 cap% 로 자르고, 줄인 만큼을 방어자산에 비중대로 돌려준다. */
function applyRiskyCap(account, targets, cap) {
  const roles = roleMap(account);
  const risky = account.keys.filter((k) => RISKY_ROLES.includes(roles[k]));
  const def = account.keys.filter((k) => roles[k] === DEFENSIVE_ROLE);
  const riskySum = risky.reduce((s, k) => s + (targets[k] || 0), 0);
  if (riskySum <= cap + 1e-9) return targets;
  const scale = cap / riskySum;
  const out = { ...targets };
  let freed = 0;
  for (const k of risky) {
    const w = (targets[k] || 0) * scale;
    freed += (targets[k] || 0) - w;
    out[k] = w;
  }
  const defSum = def.reduce((s, k) => s + (targets[k] || 0), 0);
  if (defSum > 0) {
    for (const k of def) out[k] = (targets[k] || 0) + (freed * (targets[k] || 0)) / defSum;
  } else {
    const park = account.keys.find((k) => /SGOV|423160|453640/.test(k)) || account.keys[0];
    out[park] = (out[park] || 0) + freed;
  }
  return out;
}

/** C8 — 가을 장기채를 0%(기본)로 두거나, 트리거가 서면 weight% 로 허용한다(재원은 방어자산). */
function applyAutumnBond(account, targets, weight) {
  const roles = roleMap(account);
  const tactical = account.keys.find((k) => roles[k] === TACTICAL_ROLE);
  if (!tactical) return targets;
  const def = account.keys.filter((k) => roles[k] === DEFENSIVE_ROLE);
  const out = { ...targets };
  const current = out[tactical] || 0;
  let need = weight - current;
  if (Math.abs(need) < 1e-9) return out;
  out[tactical] = weight;
  if (need > 0) {
    const pool = def.reduce((s, k) => s + (out[k] || 0), 0);
    if (pool > 0) {
      const take = Math.min(need, pool);
      for (const k of def) out[k] = (out[k] || 0) - take * ((out[k] || 0) / pool);
      need -= take;
    }
    if (need > 0) {
      const core = account.keys.filter((k) => roles[k] === 'CORE');
      const coreSum = core.reduce((s, k) => s + (out[k] || 0), 0);
      for (const k of core) out[k] = (out[k] || 0) - Math.min(out[k] || 0, coreSum > 0 ? need * ((out[k] || 0) / coreSum) : 0);
    }
  } else {
    const pool = def.reduce((s, k) => s + (out[k] || 0), 0);
    for (const k of def) out[k] = (out[k] || 0) + Math.abs(need) * (pool > 0 ? (out[k] || 0) / pool : 0);
  }
  return out;
}

/* ---------------- C7 상태기계 ---------------- */

function capForDrawdown(dd, table) {
  for (const [thr, cap] of table) if (dd <= thr / 100) return cap;
  return 100;
}

function createC7State(variant = 'B') {
  const table = variant === 'A' ? C7_A : C7_B;
  const state = { variant: variant === 'A' ? 'A' : 'B', cap: 100, triggerDd: 0, log: [] };
  return {
    state,
    at: ({ month, date, unitValue, peakUnit, normalized }) => {
      const dd = peakUnit > 0 ? unitValue / peakUnit - 1 : 0;
      const allowed = capForDrawdown(dd, table);
      const before = state.cap;
      if (allowed < state.cap) {
        state.cap = allowed;
        state.triggerDd = dd;
      } else if (allowed > state.cap) {
        if (dd >= state.triggerDd + C7_RULES.recoveryPp / 100 && normalized) state.cap = Math.min(allowed, state.cap + C7_RULES.stepPp);
      }
      state.log.push({ month, date, ddPct: round(dd * 100, 2), allowed, cap: state.cap, before, normalized: Boolean(normalized) });
      return state.cap;
    },
  };
}

/* ---------------- 목표비중 변환 ---------------- */

/**
 * simulate(config.targetsTransform) 에 넘길 변환기를 만든다.
 * @param {object} input
 * @param {object} input.account 계좌(keys·roles·targetsBySeason 을 쓴다)
 * @param {Array} input.signals buildMonthlySignals 결과
 * @param {object} input.seasons 월별 국면(YYYY-MM → season)
 * @param {boolean} input.c6 기본 ON 규칙
 * @param {false|'A'|'B'} input.c7 실험 규칙(기본 OFF)
 * @param {boolean|number} input.c8 가을 장기채 허용(표시용이면 false)
 */
function makeFilterTransform({ account, signals, seasons = {}, c6 = false, c7 = false, c8 = false }) {
  const map = new Map((signals || []).map((s) => [s.m, s]));
  const c7state = c7 ? createC7State(c7 === 'A' ? 'A' : 'B') : null;
  const decisions = [];
  /* 33라운드 G항 — 역할을 못 찾으면 상한을 걸 수 없다. 조용히 넘기지 않고 호출부에 알린다. */
  const roleInfo = resolveRoles(account);
  const diagnostics = {
    rolesSource: roleInfo.source,
    rolesMissing: roleInfo.missing,
    missingKeys: roleInfo.missingKeys,
    /* 위험자산을 하나도 식별하지 못한 달(=상한을 걸었지만 아무것도 안 잘린 달) 수 */
    inactiveMonths: 0,
    requestedMonths: 0,
  };

  const transform = (ctx) => {
    /* 월중 납입 배분은 '직전 월말'까지 공개된 신호만 쓴다(그 달 신호는 월말에야 나온다). */
    const s = map.get(ctx.monthEnd ? ctx.month : prevMonth(ctx.month)) || null;
    let t = { ...ctx.targets };
    const season = seasons[ctx.month];

    if (c8 && season === 'autumn') {
      const weight = c8 === true ? (s && s.b ? 10 : 0) : s && s.b ? Number(c8) : 0;
      t = applyAutumnBond(account, t, weight);
    }

    let cap = 100;
    let cap6 = 100;
    let cap7 = 100;
    if (c6) {
      cap6 = s ? s.cap : 100;
      cap = Math.min(cap, cap6);
    }
    if (c7state && ctx.monthEnd) {
      cap7 = c7state.at({ month: ctx.month, date: ctx.date, unitValue: ctx.unitValue, peakUnit: ctx.peakUnit, normalized: !!(s && s.n) });
      cap = Math.min(cap, cap7);
    }
    if (cap < 100) {
      t = applyRiskyCap(account, t, cap);
      if (roleInfo.missing) {
        /* 역할이 없어 위험자산을 찾지 못했다 — 목표비중은 그대로다. 이 사실을 남긴다. */
        diagnostics.requestedMonths += 1;
        if (ctx.monthEnd) diagnostics.inactiveMonths += 1;
      }
    }

    if (ctx.monthEnd) {
      decisions.push({
        month: ctx.month,
        date: ctx.date,
        signals: s ? s.c : null,
        cap6,
        cap7: c7state ? cap7 : null,
        cap: round(cap, 1),
        bondTrigger: s ? s.b : null,
        season: season || null,
        rolesMissing: roleInfo.missing || undefined,
      });
    }
    return t;
  };

  return { transform, decisions, c7State: c7state ? c7state.state : null, roles: roleInfo, diagnostics };
}

/** 화면에 쓸 요약 — 발동 개월 수·최저 상한·최근 신호. */
function summarizeFilterRun(decisions, diagnostics = null) {
  if (!decisions || !decisions.length) return null;
  const active = decisions.filter((d) => d.cap < 100);
  const min = decisions.reduce((m, d) => (d.cap < m.cap ? d : m), decisions[0]);
  return {
    months: decisions.length,
    activeMonths: active.length,
    minCap: min.cap,
    minCapMonth: min.month,
    last: decisions[decisions.length - 1],
    /* 33라운드 G항 — 역할을 못 찾아 상한이 실제로는 걸리지 않은 실행을 화면에서 구분한다. */
    rolesSource: diagnostics ? diagnostics.rolesSource : undefined,
    rolesMissing: diagnostics ? Boolean(diagnostics.rolesMissing) : undefined,
    inactiveMonths: diagnostics ? diagnostics.inactiveMonths : undefined,
  };
}

return { C6_CAPS, C7_A, C7_B, C7_RULES, FILTER_THRESHOLDS, asOfIndex, prevMonth, buildMonthlySignals, resolveRoles, applyRiskyCap, applyAutumnBond, capForDrawdown, createC7State, makeFilterTransform, summarizeFilterRun };
})();

/* ---- backtest.js ---- */
const backtest = (() => {
  const { planContribution, staticMix, enforceCycleCap } = portfolio;
/**
 * macro-cycle-pwa / engine/backtest.js
 *
 * 실제 과거 데이터로 '지금 규칙'을 돌려보는 적립식 백테스트 엔진.
 *  - 입력: 일별 수정종가(배당 재투자) 배열 + 월별 국면 신호 + 계좌별 국면 배분
 *  - 출력: 납입액·평가금액·손익, IRR(내 적립 수익률), TWR(전략 자체 수익률),
 *          일별 단위가치 기준 MDD·회복 기간, 국면별 성과, 시작연도별 결과 범위
 *
 * 설계 원칙 (8라운드 합의)
 *  - look-ahead 차단: 국면 신호는 '직전 월까지 발표된' 거시지표로만 정한다(1개월 시차).
 *  - 체결: 월말 종가에 판정하고 다음 거래일 종가에 체결한다.
 *  - 비용·세금을 뺀다: 거래비용(bp), 미국 직투 매도 실현차익 세율, ISA 연 납입한도.
 *  - 배당은 수정종가에 이미 재투자되어 있다고 본다.
 *
 * 이 파일은 전부 순수 함수다(전역 상태·네트워크·Date.now 없음).
 */



const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

const SEASONS = ['winter', 'spring', 'summer', 'autumn'];
const SEASON_LABELS = { winter: '겨울(침체)', spring: '봄(회복)', summer: '여름(확장)', autumn: '가을(둔화)' };

/* ------------------------------------------------------------------ *
 * 1. 거시 → 국면 (축약 규칙, 1개월 시차)
 * ------------------------------------------------------------------ */

/**
 * 실측 거시지표로 국면을 정하는 축약 규칙.
 *
 * 앱의 본 엔진은 10개 지표를 4축 연속점수로 합성한다. 백테스트는 그 10개 지표의
 * 과거 전체 시계열을 무료로 구할 수 없어, 같은 2×2(성장 수준 높음/낮음 × 개선/악화)
 * 발상만 실제 FRED 시계열로 재현한다. 규칙은 아래처럼 고정되어 있고 data/backtest.json
 * 의 meta.rules.regime 에 같은 문장이 기록된다.
 *
 *  growthYoY      : 산업생산(INDPRO) 전년동월비 %
 *  growthMomentum : 산업생산 3개월 변화 연율 %
 *  unemploymentChange : 실업률 3개월 변화(%p)
 *  oasLevel / oasChange : 미국 하이일드 스프레드(%)와 3개월 변화(%p)
 */
function regimeFromMacro({ growthYoY, growthMomentum, unemploymentChange, oasLevel, oasChange }) {
  const levelHigh = Number.isFinite(growthYoY) ? growthYoY >= 1.0 : false;
  const improving = Number.isFinite(growthMomentum) ? growthMomentum > 0 : false;
  const laborWeak = Number.isFinite(unemploymentChange) ? unemploymentChange >= 0.3 : false;
  const creditStress =
    (Number.isFinite(oasLevel) && oasLevel >= 7.0) || (Number.isFinite(oasLevel) && oasLevel >= 5.5 && Number.isFinite(oasChange) && oasChange >= 0.75);

  let season;
  let why;
  if (creditStress) {
    season = 'winter';
    why = `신용 스트레스(하이일드 ${round(oasLevel, 1)}%, 3개월 ${oasChange >= 0 ? '+' : ''}${round(oasChange, 2)}%p)`;
  } else if (levelHigh) {
    if (improving && !laborWeak) {
      season = 'summer';
      why = '성장 수준 높음 + 개선';
    } else {
      season = 'autumn';
      why = laborWeak ? '성장 수준 높지만 고용 악화' : '성장 수준 높음 + 둔화';
    }
  } else {
    season = improving && !laborWeak ? 'spring' : 'winter';
    why = season === 'spring' ? '성장 수준 낮음 + 개선' : '성장 수준 낮음 + 악화';
  }
  return { season, levelHigh, improving, laborWeak, creditStress, why };
}

/* ------------------------------------------------------------------ *
 * 3. 시뮬레이션
 * ------------------------------------------------------------------ */

const monthOf = (iso) => String(iso).slice(0, 7);
const yearOf = (iso) => Number(String(iso).slice(0, 4));

function addMonths(monthKey, n) {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function daysBetween(a, b) {
  return (new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000;
}

/**
 * 적립식/일시불 시뮬레이션.
 *
 * dates   : 오름차순 ISO 날짜
 * prices  : { KEY: [가격...] } (dates 와 같은 길이, 수정종가)
 * account : { keys, targetsBySeason, costBps, taxRate, lotSize, annualCap }
 * seasons : { 'YYYY-MM': 'winter' ... } — 그 달에 적용할 국면(직전 월까지의 지표로 결정)
 * config  : { mode:'dca'|'lump', amount, start, end, bandPp, pause, fixedTargets }
 */
function simulate({ dates, prices, account, seasons, config }) {
  const {
    mode = 'dca',
    amount = 0,
    start = dates[0],
    end = dates[dates.length - 1],
    bandPp = 1,
    pause = null,
    fixedTargets = null,
    collectStart = true,
  } = config;
  const costRate = (account.costBps ?? 0) / 10000;
  const taxRate = account.taxRate ?? 0;
  const lotSize = account.lotSize > 0 ? account.lotSize : 0;
  const annualCap = account.annualCap ?? null;
  const keys = account.keys;

  /* 31라운드 P0-③ — CYCLE 합계 상한(cycleCap) 강제.
   *  config.cycleCapPct 를 명시하면 그 값을, 없으면 계좌가 선언한 limits.cycleCap 을 쓴다.
   *  계좌가 limits 를 선언하지 않은 기존 데이터 경로(앱 백테스트·기존 테스트)는 cap=null 로 예전과 완전히 같다. */
  const cycleCapPct =
    config.cycleCapPct !== undefined ? config.cycleCapPct : account.limits?.cycleCap ?? null;
  const hasRoles = Boolean(account.roles && Object.keys(account.roles).length);
  const cycleCapLog = {
    capPct: cycleCapPct == null ? null : Number(cycleCapPct),
    months: 0,
    cappedMonths: 0,
    maxBefore: 0,
    maxAfter: 0,
    /* 상한은 선언했는데 역할(roles) 정보가 없으면 CYCLE 을 찾을 수 없어 강제할 수 없다 — 침묵하지 않고 표시한다. */
    rolesMissing: cycleCapPct != null && !hasRoles,
  };
  const applyCycleCap = (targets) => {
    if (cycleCapPct == null) return targets;
    const res = enforceCycleCap(targets, { roles: account.roles || {}, capPct: Number(cycleCapPct) });
    cycleCapLog.months += 1;
    cycleCapLog.maxBefore = Math.max(cycleCapLog.maxBefore, res.cycleBefore);
    cycleCapLog.maxAfter = Math.max(cycleCapLog.maxAfter, res.cycleAfter);
    if (res.capped) cycleCapLog.cappedMonths += 1;
    return res.targets;
  };

  let i0 = dates.findIndex((d) => d >= start);
  if (i0 < 0) i0 = dates.length - 1;
  let i1 = dates.length - 1;
  while (i1 > i0 && dates[i1] > end) i1 -= 1;

  const shares = Object.fromEntries(keys.map((k) => [k, 0]));
  const avgCost = Object.fromEntries(keys.map((k) => [k, 0]));
  let cash = 0;
  let contributed = 0;
  let units = 0;
  let unitValue = 1;
  let peakUnit = 1;
  let pausedUntilMonth = null;
  let pauseArmed = true;
  const pausePeriods = [];
  let pendingTarget = null;
  let trades = 0;
  let turnover = 0;
  let realizedTax = 0;

  const values = Object.fromEntries(keys.map((k) => [k, 0]));
  const contributedByYear = {};
  const monthly = [];
  const dailyUnit = [];
  const dailyValue = [];
  const dailyContributed = [];
  /* C2 — IRR 은 '실제로 돈이 들어온 날'의 현금흐름으로 푼다.
   *  예전에는 월별 contributed 증분을 월말(monthly[i].date)에 넣어서,
   *  일시불이 시작일이 아니라 그 달 마지막 거래일에 납입된 것으로 계산됐다(IRR 과대·부호 역전). */
  const cashFlows = [];

  const priceAt = (k, i) => Number(prices[k]?.[i]) || 0;

  const portfolioValue = (i) => {
    let v = cash;
    for (const k of keys) v += shares[k] * priceAt(k, i);
    return v;
  };

  const targetsForMonth = (mk) => {
    if (fixedTargets) return fixedTargets;
    /* 2026-12-27(A3) — 빈 국면을 조용히 '여름'으로 바꾸어 계산하지 않는다.
     *  seasons 에 그 달 국면이 없으면 계산을 거부한다(국면 누락은 호출하는 쪽 입력 오류 — 원장 기록 전에 멈춘다). */
    const season = seasons[mk];
    if (!season) {
      throw new Error(`simulate: ${mk} 국면(seasons)이 없다 — 빈 국면을 '여름'으로 대신하지 않는다(입력 누락)`);
    }
    const targets = account.targetsBySeason?.[season];
    if (!targets) {
      throw new Error(`simulate: ${mk} 국면 '${season}' 의 목표비중(targetsBySeason)이 없다 — 다른 국면으로 대신하지 않는다`);
    }
    return targets;
  };

  /**
   * 18라운드 실험 훅 — 기본 동작은 건드리지 않는다.
   *  config.targetsTransform 이 없으면 지금까지와 완전히 같은 목표비중을 쓴다.
   *  있으면 월말 판정과 납입 배분 때 그 달의 상태(단위가치·고점)를 넘겨 목표비중을 바꿀 수 있다.
   *  C6(시장 리스크 상한)·C7(낙폭 상한)·C8(가을 장기채)을 백테스트에서만 켜기 위한 통로다.
   */
  const resolveTargets = (mk, i, monthEnd = false) => {
    const base = targetsForMonth(mk);
    if (typeof config.targetsTransform !== 'function') return applyCycleCap(base);
    const next = config.targetsTransform({ month: mk, date: dates[i], targets: base, unitValue, peakUnit, index: i, monthEnd });
    return applyCycleCap(next && typeof next === 'object' ? next : base);
  };

  /** 목표 비중으로 리밸런싱(밴드 넘는 것만, 매도 먼저). 체결가는 그날 종가. */
  const rebalance = (i, targets) => {
    const totalValue = portfolioValue(i);
    if (totalValue <= 0) return;
    const targetValue = {};
    for (const k of keys) targetValue[k] = (totalValue * (targets[k] || 0)) / 100;
    // 매도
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
      realizedTax += tax;
      turnover += proceeds;
      trades += 1;
    }
    // 매수 (현금 한도)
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
      turnover += cost;
      trades += 1;
    }
    // 남은 현금으로 아직 목표에 못 미친 종목을 한 단위씩(밴드 무시, 현금 소진까지)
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
      turnover += cost;
      trades += 1;
    }
  };

  /** 추가 납입금을 매도 없이 배분(부족액 비율 → 한 단위씩). */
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
      turnover += cost;
      trades += 1;
    }
  };

  /** 납입분만큼 단위를 발행한다(단위가치 = 평가금액/단위 → 납입이 수익률을 흔들지 않는다). */
  const contributeUnits = (add) => {
    if (!(add > 0)) return;
    if (!(unitValue > 0)) unitValue = 1;
    units += add / unitValue;
  };

  const checkPause = (mk, i) => {
    if (!pause || !pause.enabled) return;
    if (pausedUntilMonth && mk >= pausedUntilMonth) pausedUntilMonth = null;
    if (pausedUntilMonth) return;
    // 같은 하락 구간에서 1년을 쉬고 나면, 새 고점을 다시 만들기 전에는 또 멈추지 않는다(시나리오는 '1년 중단').
    if (!pauseArmed) {
      if (unitValue >= peakUnit - 1e-12) pauseArmed = true;
      return;
    }
    const dd = peakUnit > 0 ? unitValue / peakUnit - 1 : 0;
    if (dd <= -(pause.triggerDrawdownPct ?? 15) / 100) {
      pausedUntilMonth = addMonths(mk, 1 + (pause.durationMonths ?? 12));
      pauseArmed = false;
      pausePeriods.push({ from: addMonths(mk, 1), to: pausedUntilMonth, drawdownPct: round(dd * 100, 1) });
    }
  };

  for (let i = i0; i <= i1; i += 1) {
    const date = dates[i];
    const mk = monthOf(date);
    const prevMk = i > i0 ? monthOf(dates[i - 1]) : null;
    const nextMk = i < i1 ? monthOf(dates[i + 1]) : null;
    const firstOfMonth = prevMk !== mk;
    const lastOfMonth = nextMk !== mk;

    // 1) 전월 판정을 오늘 종가에 체결
    if (pendingTarget) {
      rebalance(i, pendingTarget);
      pendingTarget = null;
    }

    // 2) 납입(월초) — 일시불은 첫날 한 번
    const paused = pausedUntilMonth && mk < pausedUntilMonth;
    if (i === i0 && mode === 'lump') {
      contributed += amount;
      cash += amount;
      contributedByYear[yearOf(date)] = (contributedByYear[yearOf(date)] || 0) + amount;
      contributeUnits(amount);
      cashFlows.push({ date, amount });
      deployCash(i, resolveTargets(mk, i));
    } else if (mode === 'dca' && firstOfMonth && !paused) {
      let add = amount;
      if (annualCap) {
        const y = yearOf(date);
        const used = contributedByYear[y] || 0;
        add = Math.max(0, Math.min(amount, annualCap - used));
      }
      if (add > 0) {
        contributed += add;
        cash += add;
        contributedByYear[yearOf(date)] = (contributedByYear[yearOf(date)] || 0) + add;
        contributeUnits(add);
        cashFlows.push({ date, amount: add });
        deployCash(i, resolveTargets(mk, i));
      }
    }

    // 3) 평가금액 → 단위가치
    const value = portfolioValue(i);
    if (units <= 0) {
      units = 1;
      unitValue = 1;
    } else {
      unitValue = value / units;
    }
    peakUnit = Math.max(peakUnit, unitValue);

    dailyValue.push(round(value, 2));
    dailyContributed.push(round(contributed, 2));
    dailyUnit.push(round(unitValue, 6));

    // 4) 월말: 이번 달 국면(직전 월까지의 지표로 결정됨)에 맞춰 다음 거래일 종가에 리밸런싱을 예약하고,
    //    납입중단 시나리오를 판정한다. 다음 달 국면은 아직 발표되지 않은 지표가 필요하므로 여기서 쓰지 않는다.
    if (lastOfMonth) {
      pendingTarget = resolveTargets(mk, i, true);
      monthly.push({
        date,
        month: mk,
        contributed: round(contributed, 2),
        value: round(value, 2),
        cash: round(cash, 2),
        unitValue: round(unitValue, 6),
        season: seasons[mk] || null,
      });
      checkPause(mk, i);
    }
  }

  const lastValue = dailyValue.length ? dailyValue[dailyValue.length - 1] : 0;
  const finalUnit = dailyUnit.length ? dailyUnit[dailyUnit.length - 1] : 1;
  const years = Math.max(daysBetween(dates[i0], dates[i1]) / 365.25, 1 / 365.25);

  /* MDD 산식 (3단계 7개안 ⑦ 검수 결과)
   *   MDD 는 평가금액(dailyValue) 이 아니라 **납입을 뺀 일별 기준가(dailyUnit = 단위가치/NAV)** 로 잰다.
   *   납입이 매달 들어오면 평가금액은 계속 커져서, 고점 대비 하락이 실제보다 얕게(과소) 계산된다.
   *   기준가는 납입액만큼 단위를 발행해 납입 시점 효과를 지운 값이라, 시장 하락만 남는다.
   *   이 계약은 tests/backtest.test.js 의 'MDD 는 납입 유입을 제외한 일별 기준가로 계산한다' 가 고정한다.
   */
  const mdd = maxDrawdown(dailyUnit, dates.slice(i0, i1 + 1));

  return {
    start: dates[i0],
    end: dates[i1],
    years: round(years, 3),
    contributed: round(contributed, 2),
    value: round(lastValue, 2),
    cash: round(cash, 2),
    pnl: round(lastValue - contributed, 2),
    pnlPct: contributed > 0 ? round((lastValue / contributed - 1) * 100, 2) : null,
    unitValue: round(finalUnit, 6),
    twrTotal: round((finalUnit - 1) * 100, 2),
    irr: contributed > 0 ? irrFromFlows(cashFlows, lastValue, dates[i1]) : null,
    mdd,
    lossVsContrib: maxLossVsContributed(dailyValue, dailyContributed, dates.slice(i0, i1 + 1)),
    monthly,
    dailyUnit,
    dailyValue,
    dailyContributed,
    datesUsed: { start: dates[i0], end: dates[i1] },
    contributionsByYear: contributedByYear,
    trades,
    turnover: round(turnover, 2),
    realizedTax: round(realizedTax, 2),
    pausePeriods,
    collectStart,
    cashFlows,
    cycleCap: cycleCapLog,
  };
}

/* ------------------------------------------------------------------ *
 * 4. 지표
 * ------------------------------------------------------------------ */

/**
 * 일별 기준가(= 단위가치/NAV, 납입 영향 제거) 기준 최대낙폭·회복 개월.
 * 평가금액 배열을 넣으면 납입 유입 때문에 낙폭이 과소계산되므로 절대 넘기지 않는다.
 */
function maxDrawdown(series, dates = []) {
  if (!series || series.length === 0) return { pct: 0, peakDate: null, troughDate: null, recoveryMonths: null, recovered: true };
  let peak = series[0];
  let peakIdx = 0;
  let best = { dd: 0, peakIdx: 0, troughIdx: 0 };
  for (let i = 1; i < series.length; i += 1) {
    if (series[i] > peak) {
      peak = series[i];
      peakIdx = i;
    }
    const dd = peak > 0 ? series[i] / peak - 1 : 0;
    if (dd < best.dd) best = { dd, peakIdx, troughIdx: i };
  }
  let recoveryIdx = null;
  if (best.dd < 0) {
    const target = series[best.peakIdx];
    for (let i = best.troughIdx + 1; i < series.length; i += 1) {
      if (series[i] >= target) {
        recoveryIdx = i;
        break;
      }
    }
  }
  const recoveryMonths =
    best.dd < 0 && recoveryIdx != null && dates.length > recoveryIdx
      ? Math.round((daysBetween(dates[best.peakIdx], dates[recoveryIdx]) / 30.44) * 10) / 10
      : null;
  return {
    pct: round(best.dd * 100, 1),
    peakDate: dates[best.peakIdx] || null,
    troughDate: dates[best.troughIdx] || null,
    recoveryMonths,
    recovered: best.dd === 0 ? true : recoveryIdx != null,
  };
}

/** 평가금액이 누적 납입원금을 밑돈 최대 비율(내가 버틸 선). */
function maxLossVsContributed(values, contributed, dates = []) {
  let worst = 0;
  let idx = -1;
  for (let i = 0; i < values.length; i += 1) {
    if (!(contributed[i] > 0)) continue;
    const r = values[i] / contributed[i] - 1;
    if (r < worst) {
      worst = r;
      idx = i;
    }
  }
  return { pct: round(worst * 100, 1), date: idx >= 0 ? dates[idx] || null : null };
}

/**
 * 실제 납입일 현금흐름 + 최종 평가액으로 IRR(연율)을 이분법으로 푼다.
 *  t=0 은 첫 납입일(일시불이면 매수일)이다. 납입은 음수, 최종 평가액은 양수.
 */
function irrFromFlows(flows, finalValue, endDate) {
  if (!flows || flows.length === 0) return null;
  const t0 = flows[0].date;
  const series = flows
    .filter((f) => f.amount > 1e-9)
    .map((f) => ({ t: daysBetween(t0, f.date) / 365.25, amount: -f.amount }));
  if (!series.length) return null;
  const endT = daysBetween(t0, endDate) / 365.25;
  series.push({ t: Math.max(endT, 1 / 365.25), amount: finalValue });
  return solveIrr(series);
}

/** 월별 납입흐름 + 최종 평가액으로 IRR(연율)을 이분법으로 푼다(월 스냅숏만 있을 때 쓰는 보조 함수). */
function irrFromMonthly(monthly, finalValue, startDate, endDate) {
  if (!monthly || monthly.length === 0) return null;
  const flows = [];
  let prev = 0;
  for (const m of monthly) {
    const add = m.contributed - prev;
    prev = m.contributed;
    if (add > 1e-9) flows.push({ t: daysBetween(startDate, m.date) / 365.25, amount: -add });
  }
  const endT = daysBetween(startDate, endDate) / 365.25;
  flows.push({ t: Math.max(endT, 1 / 365.25), amount: finalValue });
  return solveIrr(flows);
}

function solveIrr(flows) {
  const npv = (r) => flows.reduce((s, f) => s + f.amount / (1 + r) ** f.t, 0);
  let lo = -0.9999;
  let hi = 2.0;
  if (npv(lo) * npv(hi) > 0) {
    // 해가 구간 밖(예: 원금 전액 손실 직전) — 경계값을 돌려준다.
    return round((npv(lo) > 0 ? lo : hi) * 100, 2);
  }
  for (let n = 0; n < 200; n += 1) {
    const mid = (lo + hi) / 2;
    if (npv(lo) * npv(mid) <= 0) hi = mid;
    else lo = mid;
  }
  return round(((lo + hi) / 2) * 100, 2);
}

/** 월 단위가치 → 연율 변동성·샤프(무위험 0 가정). */
function riskStats(monthly) {
  const rets = [];
  for (let i = 1; i < monthly.length; i += 1) {
    const a = monthly[i - 1].unitValue;
    const b = monthly[i].unitValue;
    if (a > 0) rets.push(b / a - 1);
  }
  if (rets.length < 2) return { volatility: null, sharpe: null };
  const mean = rets.reduce((s, r) => s + r, 0) / rets.length;
  const varr = rets.reduce((s, r) => s + (r - mean) ** 2, 0) / (rets.length - 1);
  const vol = Math.sqrt(varr) * Math.sqrt(12) * 100;
  const years = monthly.length / 12;
  const cagr = monthly.length > 1 && monthly[0].unitValue > 0 ? (monthly[monthly.length - 1].unitValue / monthly[0].unitValue) ** (1 / years) - 1 : null;
  return {
    volatility: round(vol, 1),
    sharpe: cagr != null && vol > 0 ? round((cagr * 100) / vol, 2) : null,
  };
}

/** 시작연도별 결과 — 같은 금액·같은 규칙으로 시작 시점만 바꾼다. */
function startYearRanges({ dates, prices, account, seasons, config, horizons = [3, 5, 10] }) {
  const firstYear = yearOf(dates[0]);
  const lastYear = yearOf(dates[dates.length - 1]);
  const rows = [];
  const byHorizon = Object.fromEntries(horizons.map((h) => [h, []]));
  for (let y = firstYear; y <= lastYear; y += 1) {
    const start = `${y}-01-01`;
    if (start > config.end) break;
    const row = { year: y };
    for (const h of horizons) {
      const end = `${y + h}-01-01` <= config.end ? `${y + h}-01-01` : config.end;
      const years = daysBetween(start, end) / 365.25;
      if (years < h * 0.9) {
        row[`y${h}`] = null;
        continue;
      }
      const sim = simulate({ dates, prices, account, seasons, config: { ...config, start, end } });
      row[`y${h}`] = sim.irr;
      if (sim.irr != null) byHorizon[h].push(sim.irr);
    }
    rows.push(row);
  }
  const ranges = {};
  for (const h of horizons) {
    const arr = byHorizon[h].slice().sort((a, b) => a - b);
    ranges[`y${h}`] = arr.length
      ? { min: round(arr[0], 1), median: round(arr[Math.floor(arr.length / 2)], 1), max: round(arr[arr.length - 1], 1), n: arr.length }
      : null;
  }
  return { rows, ranges };
}

/* ------------------------------------------------------------------ *
 * 5. 전체 실행: 전략 + 혼합 벤치마크 + 지수
 * ------------------------------------------------------------------ */

/**
 * runBacktest — 화면이 한 번에 쓰는 진입점.
 *
 * series : { dates, prices, seasons }
 * account: { keys, targetsBySeason, costBps, taxRate, lotSize, annualCap }
 * indexKey: 100% 적립 비교용 지수 키(예: SPY, 069500)
 * config : { mode, amount, start, end, bandPp, pause, withStarts }
 */
function runBacktest({ series, account, indexKey, config }) {
  const { dates, prices, seasons } = series;
  const base = { dates, prices, account, seasons, config };
  const strategy = simulate(base);

  /* 18라운드 — targetsTransform(C6·C7 상한)은 '전략'에만 건다.
   * 혼합 벤치마크와 지수는 같은 자산구성을 '필터 없이' 적립한 비교 대상이므로 상한을 걸면 비교가 왜곡된다. */
  const { targetsTransform, ...plainConfig } = config;
  const mix = staticMix(account.targetsBySeason);
  const benchmark = simulate({ ...base, config: { ...plainConfig, fixedTargets: mix, withStarts: false } });

  let index = null;
  if (indexKey && prices[indexKey]) {
    // 지수 적립은 계좌 종목이 아니라 지수 하나만 산다 → keys 에 지수를 넣은 별도 계좌로 돌린다.
    const indexAccount = {
      ...account,
      keys: [indexKey],
      targetsBySeason: Object.fromEntries(SEASONS.map((s) => [s, { [indexKey]: 100 }])),
      lotSize: 0,
      taxRate: 0,
      annualCap: null,
    };
    /* 지수 적립은 '전략'이 아니라 비교 지표다 — cycleCap 을 걸면 비교가 왜곡되므로 명시적으로 끈다. */
    index = simulate({ dates, prices, account: indexAccount, seasons, config: { ...plainConfig, cycleCapPct: null, fixedTargets: { [indexKey]: 100 }, withStarts: false } });
  }

  const monthly = strategy.monthly.map((m, i) => {
    const b = benchmark.monthly[i];
    const x = index ? index.monthly[i] : null;
    return {
      date: m.date,
      contributed: m.contributed,
      value: m.value,
      benchmark: b ? b.value : null,
      index: x ? x.value : null,
      season: m.season,
      unitValue: m.unitValue,
    };
  });

  const regime = regimeBreakdown(strategy, benchmark, index);
  const yearly = yearlyBreakdown(strategy, benchmark, index);
  const stats = riskStats(strategy.monthly);
  const benchStats = riskStats(benchmark.monthly);
  const idxStats = index ? riskStats(index.monthly) : null;
  const worst3y = rollingWorst(strategy.monthly, 36);
  const worst12m = rollingWorst(strategy.monthly, 12);
  const benchWorst3y = rollingWorst(benchmark.monthly, 36);
  const benchWorst12m = rollingWorst(benchmark.monthly, 12);
  const idxWorst3y = index ? rollingWorst(index.monthly, 36) : null;
  const idxWorst12m = index ? rollingWorst(index.monthly, 12) : null;

  let starts = null;
  if (config.withStarts !== false) {
    starts = startYearRanges({ dates, prices, account, seasons, config: { ...plainConfig, pause: plainConfig.pause } });
  }

  return {
    meta: {
      accountId: account.id || null,
      start: strategy.start,
      end: strategy.end,
      years: strategy.years,
      mode: config.mode,
      amount: config.amount,
      currency: account.currency || null,
      benchmarkMix: Object.fromEntries(Object.entries(mix).map(([k, v]) => [k, round(v, 2)])),
      pause: config.pause || null,
      annualCap: account.annualCap ?? null,
      costBps: account.costBps ?? 0,
      taxRate: account.taxRate ?? 0,
      /* 31라운드 P0-③ — CYCLE 상한이 실제로 얼마나 걸렸는지(백테스트 전용 기록). */
      cycleCap: strategy.cycleCap,
      cycleCapBench: benchmark.cycleCap,
      /* 18라운드 ④C9 — 이중 게이트(USD·KRW)는 일별 기준가(NAV)를 환율로 바꿔 다시 잰다. */
      nav: strategy.dailyUnit,
    },
    headline: {
      contributed: strategy.contributed,
      value: strategy.value,
      pnl: strategy.pnl,
      pnlPct: strategy.pnlPct,
      irr: strategy.irr,
      twrAnnual: strategy.irr != null && strategy.monthly.length ? twrAnnual(strategy) : null,
      twrTotal: strategy.twrTotal,
      mdd: strategy.mdd,
      lossVsContrib: strategy.lossVsContrib,
      volatility: stats.volatility,
      sharpe: stats.sharpe,
      worst3y,
      worst12m,
      bench: {
        contributed: benchmark.contributed,
        value: benchmark.value,
        pnl: benchmark.pnl,
        pnlPct: benchmark.pnlPct,
        irr: benchmark.irr,
        twrAnnual: twrAnnual(benchmark),
        mdd: benchmark.mdd,
        volatility: benchStats.volatility,
        worst3y: benchWorst3y,
        worst12m: benchWorst12m,
      },
      index: index
        ? {
            key: indexKey,
            contributed: index.contributed,
            value: index.value,
            pnl: index.pnl,
            pnlPct: index.pnlPct,
            irr: index.irr,
            twrAnnual: twrAnnual(index),
            mdd: index.mdd,
            volatility: idxStats.volatility,
            worst3y: idxWorst3y,
            worst12m: idxWorst12m,
          }
        : null,
      trades: strategy.trades,
      turnover: strategy.turnover,
      realizedTax: strategy.realizedTax,
      pausePeriods: strategy.pausePeriods,
    },
    monthly,
    yearly,
    regime,
    starts,
  };
}

function twrAnnual(strategy) {
  const m = strategy.monthly;
  if (m.length < 2) return null;
  const years = Math.max(daysBetween(m[0].date, m[m.length - 1].date) / 365.25, 1 / 365.25);
  const first = m[0].unitValue;
  const last = m[m.length - 1].unitValue;
  if (!(first > 0)) return null;
  return round(((last / first) ** (1 / years) - 1) * 100, 2);
}

function rollingWorst(monthly, months) {
  let worst = null;
  for (let i = months; i < monthly.length; i += 1) {
    const a = monthly[i - months].unitValue;
    const b = monthly[i].unitValue;
    if (!(a > 0)) continue;
    const r = (b / a - 1) * 100;
    if (!worst || r < worst.pct) worst = { pct: round(r, 1), from: monthly[i - months].date, to: monthly[i].date };
  }
  return worst;
}

function monthlyReturns(monthly) {
  const out = [];
  for (let i = 1; i < monthly.length; i += 1) {
    const a = monthly[i - 1].unitValue;
    if (!(a > 0)) continue;
    out.push({ month: monthly[i].date.slice(0, 7), season: monthly[i].season, r: monthly[i].unitValue / a - 1 });
  }
  return out;
}

function regimeBreakdown(strategy, benchmark, index) {
  const s = monthlyReturns(strategy.monthly);
  const bMap = Object.fromEntries(monthlyReturns(benchmark.monthly).map((x) => [x.month, x.r]));
  const iMap = index ? Object.fromEntries(monthlyReturns(index.monthly).map((x) => [x.month, x.r])) : {};
  const groups = {};
  for (const x of s) {
    if (!x.season) continue;
    const g = (groups[x.season] = groups[x.season] || { season: x.season, months: 0, sum: 0, benchSum: 0, indexSum: 0, worst: null, wins: 0, compared: 0 });
    g.months += 1;
    g.sum += x.r;
    g.benchSum += bMap[x.month] ?? 0;
    g.indexSum += iMap[x.month] ?? 0;
    if (x.r < (g.worst ?? 0)) g.worst = x.r;
    if (iMap[x.month] != null) {
      g.compared += 1;
      if (x.r > iMap[x.month]) g.wins += 1;
    }
  }
  return SEASONS.filter((k) => groups[k]).map((k) => {
    const g = groups[k];
    return {
      season: k,
      label: SEASON_LABELS[k],
      months: g.months,
      avg: round((g.sum / g.months) * 100, 2),
      benchAvg: round((g.benchSum / g.months) * 100, 2),
      indexAvg: g.compared ? round((g.indexSum / g.months) * 100, 2) : null,
      worst: round(g.worst * 100, 2),
      winRate: g.compared ? round((g.wins / g.compared) * 100, 0) : null,
    };
  });
}

function yearlyBreakdown(strategy, benchmark, index) {
  const byYear = {};
  const add = (sim, field) => {
    for (let i = 0; i < sim.monthly.length; i += 1) {
      const m = sim.monthly[i];
      const y = yearOf(m.date);
      const prev = i > 0 ? sim.monthly[i - 1] : null;
      const g = (byYear[y] = byYear[y] || { year: y });
      if (!prev || yearOf(prev.date) !== y) {
        g[`${field}Start`] = prev ? prev.unitValue : m.unitValue;
        g[`${field}ContribStart`] = prev ? prev.contributed : 0;
      }
      g[`${field}End`] = m.unitValue;
      g[`${field}Contrib`] = m.contributed;
      g[`${field}Value`] = m.value;
    }
  };
  add(strategy, 's');
  add(benchmark, 'b');
  if (index) add(index, 'i');
  return Object.values(byYear)
    .sort((a, b) => a.year - b.year)
    .map((g) => ({
      year: g.year,
      contributed: round((g.sContrib || 0) - (g.sContribStart || 0), 2),
      value: g.sValue,
      returnPct: g.sStart > 0 ? round((g.sEnd / g.sStart - 1) * 100, 1) : null,
      benchReturnPct: g.bStart > 0 ? round((g.bEnd / g.bStart - 1) * 100, 1) : null,
      indexReturnPct: g.iStart > 0 ? round((g.iEnd / g.iStart - 1) * 100, 1) : null,
    }));
}

return { SEASONS, SEASON_LABELS, regimeFromMacro, simulate, maxDrawdown, maxLossVsContributed, irrFromFlows, irrFromMonthly, riskStats, startYearRanges, runBacktest };
})();

/* ---- index.js ---- */
const engine = (() => {
  const { REGIMES, REGIME_KEYS, AXIS_LABELS, DECISION_AXES, OVERLAY_AXES, OVERLAY_ADVICE, REGIME_MATRIX_TEXT, EXEC_RULES } = model;
  const { legacyRegimeTable, axisScores, axisDirections, labelOf } = scoring;
  const { dataQuality, momentumTable, fundamentalTable, profitAxisInput, signalGates, evaluateStopList, } = gates;
  const { regimeFromAxes, agreement, decideStage, executionTargets } = stateMachine;
  const { currentWeights, blendAllocation, riskGates, bandAction, planOrders, fxExposure, verifyTotal, } = portfolio;
/**
 * macro-cycle-pwa / engine/index.js
 *
 * 한 계좌의 한 달치 판정을 한 번에 계산하는 진입점.
 * 입력(픽스처·사용자 입력) → 출력(히어로 카드·게이트·주문 계획) 전부 순수 계산이며,
 * 같은 입력이면 항상 같은 출력이 나온다. (asOf 를 인자로 받는다 — 오늘 날짜에 의존하지 않음)
 */


/* 29라운드 합의 B — 이 파일은 engine/cycle.js 를 import 하지 않는다(2번 탭 독립성 유지).
 *  통합 엔진(v26)의 계절 비중은 상위 레이어(app/tools)가 cycle.js 로 계산해
 *  `shareOverride`(0~1 비율)로 주입한다. 엔진은 검증·적용만 한다. */




const pct = (x, d = 1) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(d) : '—');

/** 사용자가 직접 고친 지표값을 반영한다(모달에서 ISM 수치 등). */
function applyMacroOverrides(indicators, overrides = {}) {
  return indicators.map((ind) => {
    const o = overrides[ind.id];
    if (!o) return ind;
    return {
      ...ind,
      current: o.current ?? ind.current,
      prior: o.prior ?? ind.prior,
      prior2: o.prior2 ?? ind.prior2,
      obsDate: o.obsDate ?? ind.obsDate,
      userEdited: true,
    };
  });
}

function runModel(input) {
  const {
    accounts,
    accountId,
    asOf,
    macroUS,
    macroKR,
    momentum,
    fundamental,
    holdings = {},
    priorState = null,
    stopListAnswers = {},
    manualStage = null,
    evacuation = null,
    macroOverrides = {},
    fundamentalOverrides = {},
    creditSpread = null,
    profitFallback = null,
    /* 29라운드 — 실전 기본은 'legacy-excel'. 'unified-v26' 은 명시적으로 줄 때만 쓴다. */
    allocationEngine = 'legacy-excel',
    shareOverride = null,
    accountsV26 = null,
  } = input;

  const v26Requested = allocationEngine === 'unified-v26';
  const v26Share = v26Requested ? normalizeShareOverride(shareOverride) : null;
  /* 29라운드 합의 A — 결측 시 자동 legacy 폴백 금지: 명시 요청인데 비중이 없으면 계산을 멈춘다
   *  (조용히 legacy 로 주문을 내지 않는다). 화면은 이 오류를 잡아 사유를 그대로 보여 준다. */
  if (v26Requested && !v26Share) {
    throw new Error('UNIFIED_V26_SHARE_MISSING: allocationEngine=unified-v26 인데 유효한 shareOverride 가 없습니다');
  }

  const activeAccounts = v26Requested && accountsV26 ? accountsV26 : accounts;
  const account = activeAccounts.accounts.find((a) => a.id === accountId);
  if (!account) throw new Error(`unknown account: ${accountId}`);
  const market = account.market;
  const macroSource = market === 'kr' ? macroKR : macroUS;

  const indicators = applyMacroOverrides(macroSource.indicators, macroOverrides);
  const dq = dataQuality(market, indicators, asOf, macroSource.snapshot || null);
  const legacy = legacyRegimeTable(market, indicators);

  // 모멘텀·펀더멘털은 계좌의 ETF 키 기준으로 정렬한다.
  //  (엑셀 ISA 시트는 '379800 미국S&P500' 처럼 코드+이름을 함께 적으므로 선두 코드로 맞춘다)
  const resolveEtf = (symbol) => {
    const s = String(symbol || '').trim();
    const head = s.split(/\s+/)[0];
    return account.etfs.find((e) => e.key === s || e.underlying === s || e.key === head || e.underlying === head);
  };
  const momRows = (momentum[accountId] || []).map((m) => {
    const etf = resolveEtf(m.symbol);
    return { ...m, symbol: etf ? etf.key : m.symbol };
  });
  const mom = momentumTable(momRows);

  const fundRows = (fundamental[accountId] || []).map((f) => {
    const etf = resolveEtf(f.symbol);
    return { ...f, symbol: etf ? etf.key : f.symbol };
  });
  const funds = fundamentalTable(fundRows, fundamentalOverrides);
  /* 23라운드 ② (합의 C — CPATAX A안)
   *  - 폴백은 **미국 계좌에만** 전달한다(한국 계좌는 종목 EPS 경로 그대로).
   *  - `profitBase` = 폴백 제외(기존 방식) · `profit` = 폴백 포함(표시용).
   *  - 국면·agreement·단계 판정은 **profitBase** 로만 계산한다 → CPATAX 보완만으로 WATCH 가 풀리거나
   *    과거 주문이 바뀌지 않는다(합의 C-③). 폴백 포함 agreement 는 화면 표기용으로만 넘긴다. */
  const fallbackForMarket = market === 'kr' ? null : profitFallback;
  const profitBase = profitAxisInput(funds);
  const profit = profitAxisInput(funds, fallbackForMarket);

  const scoredBase = axisScores(market, indicators, { profit: profitBase, creditSpread });
  const scored = axisScores(market, indicators, { profit, creditSpread });
  const regime = regimeFromAxes({ axes: scoredBase.axes, legacyTop: legacy.top });
  const agr = agreement(scoredBase.axes);
  const agrWithFallback = agreement(scored.axes);
  const stopList = evaluateStopList(stopListAnswers, market);

  const held = currentWeights(account, holdings);
  const activeShare = v26Share || legacy.share.current;
  const strategy = blendAllocation(account, activeShare);

  const gates = signalGates({
    etfs: account.etfs,
    currentWeights: held.pct,
    strategyWeights: strategy,
    fundamentals: funds,
    momentum: mom,
    cashParkKey: account.cashPark,
  });

  const decision = decideStage({
    now: {
      regime,
      second: legacy.second,
      gapPoints: legacy.gapPoints,
      legacyTransition: legacy.transition,
    },
    prior: priorState,
    dataQuality: dq,
    agreement: agr,
    stopList,
    manualStage,
    evacuation,
  });

  const exec = executionTargets({
    stage: decision.stage,
    rows: gates.rows,
    buyLocked: decision.buyLocked,
    evacuation,
    cashParkKey: account.cashPark,
  });

  const withBand = exec.map((r) => {
    const band = bandAction(r.execPct, r.currentPct, account.limits.bandPp ?? EXEC_RULES.bandPp);
    return { ...r, ...band, finalPct: r.finalPct };
  });

  const risk = riskGates({ account, rows: withBand, cashParkKey: account.cashPark });
  const orderPlan = planOrders({ account, rows: withBand, holdings, cashParkKey: account.cashPark });
  const fx = fxExposure(account, gates.totals.final ? Object.fromEntries(gates.rows.map((r) => [r.etf, r.finalPct])) : {});
  const total = verifyTotal(withBand);

  const overlays = OVERLAY_AXES.map((axis) => {
    const a = scored.overlays[axis];
    if (!a || !a.available) {
      return { axis, label: AXIS_LABELS[axis], available: false, score: null, text: '지표 데이터 없음' };
    }
    const high = a.score >= 30;
    const low = a.score <= -30;
    const text = high ? OVERLAY_ADVICE[axis].high : low ? OVERLAY_ADVICE[axis].low : '중립 구간 — 배분을 바꿀 근거가 약합니다.';
    return { axis, label: AXIS_LABELS[axis], available: true, score: a.score, state: high ? 'high' : low ? 'low' : 'mid', text };
  });

  const actionLine = buildActionLine({ decision, risk, orderPlan, total, account });
  const axisTable = DECISION_AXES.map((axis) => {
    const a = scored.axes[axis];
    return {
      axis,
      label: AXIS_LABELS[axis],
      available: Boolean(a && a.available),
      score: a && a.available ? a.score : null,
      level: a && a.available ? a.level : null,
      momentum: a && a.available ? a.momentum : null,
      availability: a ? a.availability : 0,
      partial: Boolean(a && a.partial),
      note: a && a.note ? a.note : null,
      fallback: Boolean(axis === 'profit' && profit.fallback),
      fallbackInfo: axis === 'profit' && profit.fallback ? profit.fallbackInfo || null : null,
    };
  });

  const checks = [
    { id: 'dq', label: '데이터 품질', value: dq.quality, pass: dq.quality !== 'LOW', detail: `${dq.counts.FRESH}신선 / ${dq.counts.WATCH}주의 / ${dq.counts.STALE}오래됨 / ${dq.counts['DATE INPUT']}날짜없음` },
    { id: 'gateTotal', label: 'Gate 목표 합계 100%', value: `${pct(gates.totals.final, 3)}%`, pass: gates.totalOk },
    { id: 'execTotal', label: '실행목표 합계 99–100%', value: `${pct(total.total, 2)}% + 현금 ${pct(Math.max(0, risk.cashAfterPct), 2)}`, pass: risk.checks.find((c) => c.id === 'total').pass },
    { id: 'risk', label: 'Risk Gate', value: risk.pass ? 'PASS' : `FAIL (${risk.failures.join(', ')})`, pass: risk.pass },
    {
      id: 'axis',
      label: '축 동방향 (참고)',
      value: `${agr.count}개 일치 / 가용 ${agr.availableAxes}축`,
      pass: agr.ok,
      soft: true,
      detail:
        '3축 미만이면 확정이 아니라 조건부 WATCH로 봅니다(차단 사유는 아닙니다).' +
        (profit.fallback && agrWithFallback.count !== agr.count
          ? ` 이익축 보완(CPATAX) 시 ${agrWithFallback.count}/${agrWithFallback.availableAxes}축 — 단계 판정에는 반영하지 않습니다.`
          : ''),
    },
    {
      id: 'cash',
      label: '매매 후 현금',
      value: `${Math.round(orderPlan.cashAfter).toLocaleString('ko-KR')}`,
      pass: orderPlan.cashAfter >= 0,
      detail: orderPlan.cashAdjusted ? '현금 부족으로 매수 주문을 자동으로 줄였습니다.' : '음수 아님',
    },
  ];

  return {
    account: {
      id: account.id,
      name: account.name,
      subtitle: account.subtitle,
      currency: account.currency,
      cashPark: account.cashPark,
      market,
    },
    asOf,
    macro: {
      market,
      indicators,
      freshness: dq,
      legacy,
      axes: scored.axes,
      overlays: scored.overlays,
      axisTable,
      signals: scored.signals,
    },
    regime: {
      ...regime,
      label: regime.label || labelOf(regime.key),
      share: legacy.share.current,
      sharePct: Object.fromEntries(REGIME_KEYS.map((k) => [k, legacy.share.current[k] * 100])),
      fitness: legacy.fitness.current,
      second: legacy.second,
      gapPoints: legacy.gapPoints,
      legacyTransition: legacy.transition,
      matrix: REGIME_MATRIX_TEXT[regime.key] || null,
      agreement: agr,
      /* 23라운드 ③ — 이익축 보완(CPATAX)까지 포함한 참고 agreement. 단계 판정에는 쓰지 않는다. */
      agreementWithFallback: agrWithFallback,
    },
    profitFallback: profit.fallback
      ? { applied: true, ...(profit.fallbackInfo || {}), note: profit.note }
      : { applied: false, note: profitBase.note || null },
    dataQuality: dq,
    stopList,
    decision,
    gates: { ...gates, rows: withBand },
    risk,
    orders: orderPlan,
    fx,
    overlays,
    actionLine,
    checks,
    /* 29라운드 — 어느 엔진이 실전 비중을 정했는지 화면·로그에 그대로 남긴다. */
    allocationEngine: v26Share ? 'unified-v26' : 'legacy-excel',
    activeShare,
    diagnosticLegacy: {
      top: legacy.top,
      share: legacy.share.current,
      fitness: legacy.fitness.current,
    },
    legend: {
      regimes: REGIMES,
      note: v26Share
        ? '29R 실험 모드 — 실전 목표비중이 2번 탭(cycle.js) 계절 가중치를 씁니다. 30라운드 승격 심사 전에는 기본값이 아닙니다.'
        : '국면 점수는 확률이 아니라 모델 내부 상대강도입니다. 임계값은 검증 전 설정값입니다.',
    },
  };
}

/**
 * 29라운드 — 상위 레이어가 넣어 준 계절 비중(0~1)을 검증한다.
 *  - 네 계절 키가 모두 유한한 0 이상 수이고 합이 1(±2%)일 때만 정규화해 돌려준다.
 *  - 하나라도 빠지거나 0 합이면 null → 호출부가 '결측'으로 처리한다(자동 대체 없음).
 */
function normalizeShareOverride(share) {
  if (!share || typeof share !== 'object') return null;
  const keys = ['winter', 'spring', 'summer', 'autumn'];
  const vals = keys.map((k) => Number(share[k]));
  if (vals.some((v) => !Number.isFinite(v) || v < 0)) return null;
  const total = vals.reduce((a, b) => a + b, 0);
  if (total <= 0 || Math.abs(total - 1) > 0.02) return null;
  return Object.fromEntries(keys.map((k, i) => [k, vals[i] / total]));
}

function buildActionLine({ decision, risk, orderPlan, total, account }) {
  if (decision.buyLocked && decision.stage !== 'WATCH') {
    return '오늘은 매수·비중확대를 잠그고, 축소·정리만 검토하세요.';
  }
  switch (decision.stage) {
    case 'WATCH':
      return risk.pass
        ? '이번 달은 리밸런싱을 멈추고 데이터·신호를 확인합니다.'
        : '매매 보류. Risk Gate 한도 위반 항목부터 정리하세요.';
    case 'CONFIRM':
      return `목표 차이의 ${Math.round((account.limits.confirmRate ?? EXEC_RULES.confirmRate) * 100)}%만 나눠서 실행하세요.`;
    case 'IMPLEMENT':
      return '실행목표까지 분할 매매(2~3회)로 이동합니다.';
    case 'HOLD':
    default: {
      const moves = orderPlan.orders.filter((o) => o.qty !== 0).length;
      if (!moves) return '밴드(1pp) 안이면 아무것도 하지 않아도 됩니다.';
      return `밴드를 넘는 ${moves}개 종목만 목표 쪽으로 조정하세요.`;
    }
  }
}

return { applyMacroOverrides, runModel, normalizeShareOverride };
})();
const api = {
  model,
  scoring,
  gates,
  stateMachine,
  portfolio,
  cycle,
  filters,
  backtest,
  engine,
  runModel: engine.runModel,
  applyMacroOverrides: engine.applyMacroOverrides,
};
if (typeof module !== 'undefined' && module.exports) module.exports = api;
global.MCE = api;
})(typeof window !== 'undefined' ? window : globalThis);
