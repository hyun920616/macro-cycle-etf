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

export const CYCLE_PARAMS = {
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
export const SEASONS = {
  spring: { ko: '봄', en: 'Early', grade: '회복', icon: '🌱', color: '#d96b90', phase: 'Early (회복)' },
  summer: { ko: '여름', en: 'Mid', grade: '확장', icon: '☀️', color: '#3d9a65', phase: 'Mid (확장)' },
  autumn: { ko: '가을', en: 'Late', grade: '둔화', icon: '🍂', color: '#a86b3a', phase: 'Late (둔화)' },
  /* 40R 합의 B-1 ⑥ — '겨울 = 침체 = Recession' 표기를 끊었다.
   *  이 4계절은 경기·물가 위치의 이름일 뿐 공식 경기침체(NBER) 판정이 아니다.
   *  비경계일 화면에 'Recession·침체'를 노출하면 실제 침체 판정으로 오해된다. */
  winter: { ko: '겨울', en: 'Winter', grade: '둔화·수축', icon: '❄️', color: '#3b6e9c', phase: 'Winter (경기 둔화 · 물가 안정)' },
};

/** 4계절 이름이 공식 경기침체 판정이 아니라는 고정 문구(화면·데이터 공통). */
export const SEASON_SCOPE_NOTE =
  '이 4계절은 경기(G)와 물가(I) 위치에 붙인 이름이며 공식 경기침체(NBER) 판정이 아닙니다. 겨울은 경기 둔화 + 물가 안정 구간이고, 확정 국면과 이번 달 후보를 따로 표시합니다.';

/* ---------------- 작은 도구 ---------------- */

/** 'YYYY-MM' → 달력 월 수(연*12+월). 형식이 틀리면 null — 연속월 판정의 월 키 검증용. */
export function monthIndexOf(monthKey) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(monthKey ?? ''));
  if (!m) return null;
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  return Number(m[1]) * 12 + (mo - 1);
}

export function clip(v, lo, hi) {
  if (v == null || !Number.isFinite(v)) return null;
  return Math.min(hi, Math.max(lo, v));
}

const round = (x, d = 2) => {
  if (x == null || !Number.isFinite(x)) return null;
  const f = 10 ** d;
  return Math.round(x * f) / f;
};

export function mean(xs) {
  const v = xs.filter((x) => x != null && Number.isFinite(x));
  if (!v.length) return null;
  return v.reduce((a, b) => a + b, 0) / v.length;
}

export function std(xs) {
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
export function rollingZ(values, { window = CYCLE_PARAMS.zWindow, min = CYCLE_PARAMS.zMin, clipTo = CYCLE_PARAMS.zClip } = {}) {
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

export const monthAdd = (mk, n) => {
  const [y, m] = String(mk).split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** 월별 값 Map 을 기준 월 배열에 맞춰 배열로 편다(없으면 null). */
export function alignSeries(months, map) {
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
export function backValue(arr, i, k) {
  const j = i - k;
  if (j < 0 || j >= arr.length) return null;
  const v = arr[j];
  return v == null || !Number.isFinite(v) ? null : v;
}

/** 연율 환산: n개월 동안의 변화율을 1년 기준으로. */
export function annualized(level, months) {
  if (level == null || months <= 0) return null;
  const r = level ** (12 / months) - 1;
  return Number.isFinite(r) ? r * 100 : null;
}

/** 연율 물가상승률(SAAR): i 시점 수준 ÷ span개월 전 수준. */
export function piSaar(levels, i, span) {
  const a = backValue(levels, i, span);
  const b = levels[i];
  if (a == null || b == null || a <= 0) return null;
  return annualized(b / a, span);
}

/* ---------------- 국면 판정 ---------------- */

/** 두 축의 방향만으로 계절을 정한다(15라운드 조건부 매트릭스). */
export function quadrantSeason(gSide, iSide) {
  if (!gSide || !iSide) return null;
  if (gSide === 'up') return iSide === 'up' ? 'summer' : 'spring';
  return iSide === 'up' ? 'autumn' : 'winter';
}

/**
 * 축별 히스테리시스 — 중립 구간(|G|<0.15, |I|<0.3)에서는 '직전 방향'을 유지한다.
 * 이렇게 해야 G 가 0 근처에서 흔들릴 때 국면이 매달 뒤집히지 않는다(15라운드 '중립은 기존 국면 유지').
 */
export function classifySides(rows) {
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
export function nextTrigger({ g, i, r }) {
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
export function confirmSeasons(rows, { initialSeason = null } = {}) {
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
export function inflationGap(cpi3, cpi6, pce3, pce6, weights = CYCLE_PARAMS.inflationWeights) {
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
export function buildUsRows(inputs) {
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
export function buildKrRows(inputs) {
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
export function summarize(rows, { label = '미국' } = {}) {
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
export function phasePoint(summary, { radius = 0.325 } = {}) {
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
export const SEASON_CENTERS = {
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
export function seasonWeights(summary, { sigma = 0.8 } = {}) {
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
export const SEASON_CYCLE = ['spring', 'summer', 'autumn', 'winter'];

/** G·I 부호만 보는 '가장 가까운 계절'(축별 히스테리시스 없음) — 최근 12개월 막대 색에 쓴다. */
export function nearestSeason(g, i) {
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
export function displayVerdict(summary, weights) {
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
export function realSideCheck(levels, { asOf = null, tail = 6 } = {}) {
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
export function softHardDivergence({ ismMonths = [], cfnai = [], payrolls = [] } = {}) {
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
export const DEFENSIVE_GUIDE = {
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
export function rebalanceBand(targetPct) {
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

export const CYCLE_PARAMS_V26 = {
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
export function classifySidesV26(rows, params = CYCLE_PARAMS_V26) {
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
export function buildUsRowsV26(inputs, params = CYCLE_PARAMS_V26) {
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
export function buildKrRowsV26(inputs, params = CYCLE_PARAMS_V26) {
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
export function seasonWeightsToShare(weights) {
  if (!weights) return null;
  const keys = ['winter', 'spring', 'summer', 'autumn'];
  const total = keys.reduce((s, k) => s + (Number(weights[k]) || 0), 0);
  if (total <= 0) return null;
  return Object.fromEntries(keys.map((k) => [k, (Number(weights[k]) || 0) / total]));
}
