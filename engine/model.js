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

export const REGIMES = [
  { key: 'winter', label: '겨울(침체)' },
  { key: 'spring', label: '봄(회복)' },
  { key: 'summer', label: '여름(확장)' },
  { key: 'autumn', label: '가을(둔화)' },
];

export const REGIME_KEYS = REGIMES.map((r) => r.key);

export const STAGES = ['HOLD', 'WATCH', 'CONFIRM', 'IMPLEMENT'];

/** 엑셀 Macro_Input 행(3~12)과 1:1 대응하는 지표 키. */
export const MACRO_KEYS = {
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

export const INDICATOR_MODEL = { us: US_INDICATORS, kr: KR_INDICATORS };

export const MOMENTUM_WEIGHT = MOM;

/**
 * 축 → 클러스터 상대비중(축 안에서 합 1).
 * 클러스터 상한의 목적: 같은 정보를 두 번 세지 않기(이중계산 방지).
 *  - 미국: ISM 제조업 PMI 헤드라인과 신규주문은 같은 설문·같은 보고서 → cluster 'ism' 하나로 묶는다.
 *  - 한국: 선행·동행지수는 수출·소매·취업자의 합성치 → 'cycleIndex' 를 primary 로 두고
 *    구성항목 클러스터(external/consumption/labor)의 비중을 낮춰 격리한다(LEI 격리).
 */
export const AXIS_CLUSTERS = {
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

export const DECISION_AXES = ['growth', 'employment', 'credit', 'profit'];
/* 27라운드 A — '데이터 충족률'의 분모. 이익(profit) 축은 23라운드에서 더한 보완축이라
 * 핵심 3축(성장·고용·신용)과 섬어 적는다(한국: 신용 미연동 → 충족률 2/3축). */
export const CORE_DECISION_AXES = ['growth', 'employment', 'credit'];
export const OVERLAY_AXES = ['inflation', 'rate'];

export const AXIS_LABELS = {
  growth: '성장',
  employment: '고용',
  credit: '신용',
  profit: '이익',
  inflation: '물가',
  rate: '금리',
};

/** 축 판정 파라미터 (MODEL — 백테스트 전 임시 설정값). */
export const AXIS_RULES = {
  minAvailability: 0.6, // 축 가용 가중치가 60% 미만이면 '축 없음'
  minAbsSignal: 20, // |축 점수| 20 이상이어야 방향 표에 넣는다
  agreementMinAxes: 3, // 3축 동방향이어야 전환 확정 근거
  minGapPoints: 15, // 1·2위 적합도 격차 하한 — 엑셀 V3_Control B14(WATCH 선두-2위 차이 기준) 그대로
  persistenceMonths: 2, // 같은 전환 신호 2개월 지속 → CONFIRM
};

/** Risk Gate / 실행 파라미터 (엑셀 V3_Control 과 동일한 기본값). */
export const EXEC_RULES = {
  confirmRate: 0.4,
  bandPp: 1,
  coreFloorPct: 45,
  cycleCapPct: { 'us-direct': 30, 'us-isa': 30, 'kospi-isa': 35 },
  singleNonCoreCapPct: 15,
  totalTolerance: 1e-6,
};

/** 현금성 대기(차단 비중 보관) 자산. 6라운드: 단일 15% 상한 예외 + 환위험 표기. */
export const CASH_PARK_NOTE = {
  SGOV: '달러 초단기 국채 — 원화 투자자는 환율 변동 위험이 그대로 남습니다.',
  '0048J0': 'KODEX 미국머니마켓액티브 — 환노출 상품이라 원화 환산 손익이 달라질 수 있습니다.',
  '423160': 'KODEX KOFR금리액티브(합성) — 합성 구조·거래비용을 확인하세요.',
};

/** 매매 전 Stop List 5문항(자산운용관리 매뉴얼 p.25 원문).
 *  19라운드 P0-2 — 3번 문항은 계좌 시장별로 문구가 다르다.
 *  기본값(us)은 원문 그대로 두고, 한국 계좌는 국내 대표지수 ETF 중복 점검 문구를 쓴다.
 *  STOP_LIST 는 기본(미국) 목록이라 기존 코드·테스트와 호환되고,
 *  실제 화면·판정에는 stopListFor(market) 을 쓴다. */
export const STOP_LIST_Q3_BY_MARKET = {
  us: {
    text: '이미 VOO/QQQ에 큰 비중이 있는데 같은 종목이 많은 섹터 ETF를 더 사려는가?',
    action: '중복노출을 먼저 확인하고, 중복분만큼 확대 규모를 줄인다.',
  },
  kr: {
    text: '이미 KODEX 200 같은 국내 대표지수 ETF에 큰 비중이 있는데, 같은 대형주가 많이 담긴 섹터 ETF(KODEX 반도체 등)를 더 사려는가?',
    action: 'KODEX 200·반도체 등 국내 대표지수 ETF와 겹치는 종목이 있는지 먼저 확인하고, 중복분만큼 확대 규모를 줄인다.',
  },
};

export const STOP_LIST = [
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
export function stopListFor(market) {
  const key = market === 'kr' ? 'kr' : 'us';
  return STOP_LIST.map((q) => (q.id === 'q3' ? { ...q, ...STOP_LIST_Q3_BY_MARKET[key] } : { ...q }));
}

/** 5라운드 합의: 매도 대피 플레이북 기본 한도. */
export const EVACUATION_RULES = {
  allowedTargets: ['cashPark'],
  maxDailyFraction: 0.25, // 하루에 바꿀 수 있는 비중(총자산 대비)
  forbidBuys: true,
};

/** Gate 판정 임계값(EXCEL). */
export const GATE_RULES = {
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
export const FRESHNESS = {
  watchFactor: 1.5,
  lowStaleCount: 2,
  mediumWatchCount: 3,
};

export const REGIME_MATRIX_TEXT = {
  spring: { when: '성장 레벨 낮음 + 개선', play: '회복: 경기소비재·IT·산업재 후보 확대, 방어 초과분 축소' },
  summer: { when: '성장 레벨 높음 + 개선·견조', play: '확장: CORE 유지 + 기술·금융·소비 기울기' },
  autumn: { when: '성장 레벨 높음 + 악화', play: '둔화: 헬스케어·필수소비재·중기채·현금 확대' },
  winter: { when: '성장 레벨 낮음 + 악화', play: '침체: 방어주·국채·현금 중심' },
};

/** 오버레이 조언 문구. 배분 자체는 V3.1 모델을 그대로 쓰고, 오버레이는 경고만 낸다. */
export const OVERLAY_ADVICE = {
  inflation: {
    high: '물가 재가속: 장기채(TLT)·고평가 성장주가 금리에 민감해집니다. 듀레이션 축소·TIP/현금 검토.',
    low: '물가 안정: 실질금리 부담이 줄어 장기채·성장주에 우호적입니다.',
  },
  rate: {
    high: '정책금리 긴축: 듀레이션과 고밸류 자산의 조정 위험을 먼저 봅니다.',
    low: '정책 완화·동결: 신용·소비 민감 자산에 우호적입니다.',
  },
};
