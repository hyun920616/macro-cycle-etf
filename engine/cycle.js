/* engine/cycle.js — '한·미 경기 사이클' (15라운드 합의: [경기흐름] × [물가] × [금리] 3축)
 *
 * 왜 따로 두는가
 *  - 기존 '오늘의 판단'(10지표 4축)과 '간이 전략 시뮬레이션'에는 이 모델을 섞지 않는다(사용자 확정: 완전 독립).
 *  - 이 파일은 계산만 한다. 수집은 tools/build_cycle.mjs, 그리기는 app/app.js 가 맡는다.
 *
 * 15라운드 확정식 (AI 단톡방 전원 합의)
 *   경기 G = 0.60·Z(CFNAIMA3) + 0.40·Z(−Δ₃ln IC4WSA)        Z: 직전 120개월(현재값 제외), 최소 60개월, ±3 절단
 *   물가 I = π3M − π6M   (근원 CPI, 연율 %)                   +0.3%p 초과 = 재가속
 *   금리 R = Z₁₂₀(DFII5 월평균)                               R ≥ 0.5 = 긴축
 *   신용 게이트 = NFCI 원지수 > +1 이면 주식 위험예산 −5%p
 *   겨울 경계 게이트 = T10Y3M 역전(<0) → 다음 달 막 플러스(≥0)로 넘어온 달만
 *   판정 = 경기×물가 2축 + 금리/신용 게이트, 월간 신호 2회 연속에서 전환, 중립·결측은 기존 국면 유지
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
 *   축별 히스테리시스: 중립 구간(|G|<0.15, |I|<0.3)에서는 직전 방향을 유지한다. */

export const CYCLE_PARAMS = {
  zWindow: 120,
  zMin: 60,
  zClip: 3,
  growthWeights: { cfnai: 0.6, claims: 0.4 },
  growthThreshold: 0.15,
  inflationThreshold: 0.3,
  exportAnomalyPct: 40,
  rateTightZ: 0.5,
  nfciGate: 1.0,
  riskBudgetCutPp: 5,
  confirmMonths: 2,
  pivotWindowMonths: 12,
  bandRatio: 0.25,
  bandMinPp: 2,
  bandMaxPp: 5,
};

/* 20라운드 — 사계절 색을 한눈에 구분되는 팔레트로 통일한다(봄=새싹 그린 · 여름=선샤인 골드 ·
   가을=테라코타 · 겨울=딥 아이스 블루). 화면 글자용(조금 진한 톤)은 app/app.js SEASON_HEX.ink 가 맡고,
   여기 color 는 원호·막대 같은 색면에 쓰는 값이다. 두 표는 tests/seasons.test.js 가 맞춰 본다. */
export const SEASONS = {
  spring: { ko: '봄', en: 'Early', grade: '회복', icon: '🌱', color: '#4a9d6b', phase: 'Early (회복)' },
  summer: { ko: '여름', en: 'Mid', grade: '확장', icon: '☀️', color: '#d99b1e', phase: 'Mid (확장)' },
  autumn: { ko: '가을', en: 'Late', grade: '둔화', icon: '🍂', color: '#c8552e', phase: 'Late (둔화)' },
  winter: { ko: '겨울', en: 'Recession', grade: '침체', icon: '❄️', color: '#3b6e9c', phase: 'Recession (침체)' },
};

/* ---------------- 작은 도구 ---------------- */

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
    const strong = row.g != null && row.i != null && Math.abs(row.g) >= p.growthThreshold && Math.abs(row.i) >= p.inflationThreshold;
    let note = '지표 결측 — 기존 국면 유지';
    if (season) {
      if (season === 'summer') {
        note =
          row.nfci != null && row.nfci > 0
            ? '경기 확장 + 물가 재가속 — 다만 신용 여건(NFCI)이 조여 위험예산 −5%p'
            : '경기 확장 + 물가 재가속 + 신용 여건 완화';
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
    }
    return {
      ...row,
      gSide,
      iSide,
      sideSince: { g: gSince, i: iSince },
      rawSeason: season,
      strength: season ? (strong ? 'strong' : 'weak') : null,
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
 */
export function confirmSeasons(rows) {
  const p = CYCLE_PARAMS;
  let confirmed = null;
  let candidate = null;
  let streak = 0;
  const out = [];
  for (const row of rows) {
    const raw = row.rawSeason;
    if (raw && raw === candidate) streak += 1;
    else if (raw) {
      candidate = raw;
      streak = 1;
    } else {
      candidate = null;
      streak = 0;
    }
    let status;
    if (raw == null) {
      status = confirmed ? 'hold' : 'none';
    } else if (raw !== candidate) {
      status = 'hold';
    } else if (streak >= p.confirmMonths) {
      confirmed = raw;
      status = row.strength === 'weak' ? 'weak' : 'confirmed';
    } else if (raw === confirmed) {
      status = row.strength === 'weak' ? 'weak' : 'confirmed';
    } else {
      status = 'pending';
    }
    out.push({ ...row, candidate: candidate, streak, season: confirmed, status });
  }
  return out;
}

/* ---------------- 시계열 조립 ---------------- */

/**
 * 미국 3축.
 * inputs: { months:string[], cfnai:Map, claims:Map, coreCpi:Map, dfii5:Map, dff:Map, nfci:Map, t10y3m:Map }
 *  - claims·dfii5·dff·nfci·t10y3m 은 일간/주간 → 월평균, coreCpi·cfnai 는 월값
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
    const infl = pi3 == null || pi6 == null ? null : pi3 - pi6;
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
    };
    return {
      m,
      g: g == null ? null : round(g, 3),
      dG: null,
      i: infl == null ? null : round(infl, 3),
      r: dfii5Z[i] == null ? null : round(dfii5Z[i], 3),
      nfci: nfci[i] == null ? null : round(nfci[i], 3),
      pivot: Boolean(pivot),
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
        coreYoy: coreYoy == null ? null : round(coreYoy, 2),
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

  const raw = months.map((m, i) => {
    /* D3 — 수출 YoY 가 ±40%를 넘으면 계열 개편·단위 변경 의심이므로 수출 축을 뺐다.
     * 그 달의 경기는 선행지수 단독(g = leadZ)으로 계산하고, 화면에 '수출 축 제외(이상치)'를 붙인다. */
    const exportAnomaly = expYoY[i] != null && Math.abs(expYoY[i]) > p.exportAnomalyPct;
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
        expYoY: expYoY[i] == null ? null : round(expYoY[i], 2),
        expZ: expZ[i] == null ? null : round(expZ[i], 3),
        coreCpi: core[i] == null ? null : round(core[i], 3),
        pi3: pi3 == null ? null : round(pi3, 2),
        pi6: pi6 == null ? null : round(pi6, 2),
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
        ? '확정 유보 — 신호 약함'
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
  return {
    asOf: last.m,
    season,
    quadrant,
    label: meta ? meta.ko : '중립',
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
    refMonths: ref
      ? {
          cfnai: ref.cfnai || null,
          claims: ref.claims || null,
          coreCpi: ref.coreCpi || null,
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
  const ix = clip(summary.i / 0.6, -1, 1);
  const gy = clip(summary.g / 0.6, -1, 1);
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
 */
export function seasonWeights(summary, { sigma = 0.8 } = {}) {
  if (!summary || summary.g == null || summary.i == null) return null;
  const x = clip(summary.i / 0.6, -1, 1);
  const y = clip(summary.g / 0.6, -1, 1);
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
    why: [gWord, iWord, rWord].filter(Boolean).join(' + '),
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
    title: '겨울(침체) 방어자산',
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
