/**
 * tools/lib/indicators.mjs — 10지표 중 자동 수집 7개(FRED 무료·무키) 계산.
 *
 * 18라운드 ⑤: ISM 3종(제조업 PMI·신규주문·서비스 PMI)은 공식 API 가 없어 수동 입력을 유지하고,
 * 나머지 7개는 FRED 공개 CSV 로 자동 갱신한다. 값은 '마지막 관측치' 그대로이고,
 * 화면에는 지표마다 as_of(관측 시점)와 수집일을 따로 적는다.
 *
 *  - GDPC1   실질 GDP(십억 달러, 분기) → 전기 대비 연율(SAAR)
 *  - UNRATE  실업률(%)
 *  - PAYEMS  비농업고용(천명) → 전월 대비 증감(천명)
 *  - CPILFESL 근원 CPI 지수 → 전년동월비(%)
 *  - DFEDTARU/L Fed 목표범위 상·하한 → 중간값(%)
 *  - T10Y2Y  10년-2년 금리차(%p, 일별) → 27라운드 B부터 **전월 말** 기준으로 판정 입력
 *  - BAMLH0A0HYM2 미국 하이일드 OAS(%p, 일별) → 위와 같음(전월 말). 당월 잠정·전일은 참고 전용
 *
 * 가짜 값은 만들지 않는다. 시리즈가 비었거나 오래됐으면 그 지표는 '자동 갱신 실패'로 남기고
 * 앱은 기존 수동 스냅숏 값을 그대로 쓴다.
 */

const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const round = (x, d = 2) => (num(x) == null ? null : Math.round(x * 10 ** d) / 10 ** d);

export function parseFredRows(csv) {
  const lines = String(csv || '').trim().split('\n');
  const out = [];
  for (let i = 1; i < lines.length; i += 1) {
    const [d, v] = lines[i].split(',');
    if (!d || v == null || v === '' || v === '.') continue;
    const n = Number(v);
    if (Number.isFinite(n)) out.push({ d: d.trim(), v: n });
  }
  return out;
}

const lastDayOfMonth = (mk) => {
  const [y, m] = mk.split('-').map(Number);
  const d = new Date(Date.UTC(y, m, 0));
  return d.toISOString().slice(0, 10);
};

const monthKeyMonthsAgo = (mk, n) => {
  const [y, m] = mk.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 - n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** 월별 시리즈 → Map(YYYY-MM → {d,v}) */
function monthlyMap(rows) {
  const map = new Map();
  for (const r of rows) map.set(r.d.slice(0, 7), r);
  return map;
}

/**
 * 27라운드 B(③ P0) — 일별 시리즈를 '월간 기준(전월 말)'으로 정렬한다.
 *
 *  엑셀 Scoring_Model 은 월 단위 현재·전월·2개월 전 3개월치를 비교한다.
 *  us-9(T10Y2Y)·us-10(HY OAS)만 일별 마지막 3거래일을 넣으면 '하루 변동'이 월간 판정 입력이 되어,
 *  '전월' 표기가 거짓이 되고 국면 적합도가 하루치 잡음에 흔든다.
 *
 *  - 판정 입력(current·prior·prior2) = **이미 끝난 달의 마지막 관측값**(전월 말·재전월 말·3개월 전 말)
 *  - 당월 잠정(MTD)과 직전 거래일 변동은 mtd·prevDay 에 **참고로만** 남기고 판정에 쓰지 않는다.
 *  - 달이 끝났는지는 collectedAt(오늘)로 판단한다: 그 달의 달력 말일이 오늘보다 앞서야 '끝난 달'.
 *    (오늘이 그 달의 마지막 날이면 그 달은 아직 잠정이다.)
 */
function monthlyBasis(rows, collectedAt) {
  const last = rows[rows.length - 1];
  const lastMonth = String(last.d).slice(0, 7);
  const monthEnds = [...monthlyMap(rows).entries()]
    .map(([m, r]) => ({ m, d: r.d, v: r.v }))
    .sort((a, b) => (a.m < b.m ? -1 : a.m > b.m ? 1 : 0));
  const today = collectedAt || null;
  const done = monthEnds.filter((x) => (today ? lastDayOfMonth(x.m) < today : x.m < lastMonth));
  if (done.length < 3) {
    return {
      basis: 'daily-fallback',
      current: last.v,
      prior: rows.length > 1 ? rows[rows.length - 2].v : null,
      prior2: rows.length > 2 ? rows[rows.length - 3].v : null,
      obsDate: last.d,
      mtd: null,
      prevDay: null,
      basisMonth: lastMonth,
      note: `${last.d} 기준 — 끝난 달이 3개월이 안 돼 월간 정렬을 못 했습니다(일별 값 그대로).`,
    };
  }
  const cur = done[done.length - 1];
  const pri = done[done.length - 2];
  const pr2 = done[done.length - 3];
  const prev = rows.length > 1 ? rows[rows.length - 2] : null;
  return {
    basis: 'month-end',
    current: cur.v,
    prior: pri.v,
    prior2: pr2.v,
    obsDate: cur.d,
    basisMonth: cur.m,
    mtd: { v: last.v, d: last.d, m: lastMonth, vsMonthEnd: round(last.v - cur.v, 3) },
    prevDay: prev ? { v: prev.v, d: prev.d, chg: round(last.v - prev.v, 3) } : null,
    note: `${cur.d} 월말 기준 — 월간 판정(전월 말 ${cur.v} / 재전월 말 ${pri.v}). 당월 잠정(MTD) ${last.v}(${last.d})는 참고이고 판정 입력이 아닙니다.`,
  };
}

/** 같은 값이 이어지는 구간을 건너뛰며 직전 '다른 값'을 찾는다. */
function priorDistinct(values) {
  if (!values.length) return [];
  const out = [values[0]];
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] !== out[out.length - 1]) out.push(values[i]);
  }
  return out;
}

/**
 * @param {{series:Object<string, Array<{d:string,v:number}>>, collectedAt?: string}} input
 * @returns {Array<object>} us-4 ~ us-10
 */
export function computeIndicators({ series, collectedAt = null }) {
  const out = [];
  const push = (o) => out.push({ auto: true, collectedAt, ...o });

  /* 4) 실질 GDP SAAR */
  const gdp = series.GDPC1 || [];
  if (gdp.length >= 3) {
    const saarAt = (i) => (i >= 1 && gdp[i - 1].v > 0 ? (gdp[i].v / gdp[i - 1].v) ** 4 - 1 : null);
    const pctSaar = (i) => {
      const v = saarAt(i);
      return v == null ? null : round(v * 100, 2);
    };
    const last = gdp.length - 1;
    const qEnd = (d) => {
      const [y, m] = d.split('-').map(Number);
      const endMonth = Math.ceil(m / 3) * 3;
      return lastDayOfMonth(`${y}-${String(endMonth).padStart(2, '0')}`);
    };
    push({
      id: 'us-4',
      label: '미국 실질 GDP (SAAR)',
      unit: '%',
      current: pctSaar(last),
      prior: pctSaar(last - 1),
      prior2: pctSaar(last - 2),
      obsDate: qEnd(gdp[last].d),
      allowDays: 120,
      source: 'FRED GDPC1',
      sourceUrl: 'https://fred.stlouisfed.org/series/GDPC1',
      releaseLag: '분기 종료 후 약 4주(속보) → 8주(2차 추정)',
      note: `${gdp[last].d.slice(0, 4)}Q${Math.ceil(Number(gdp[last].d.slice(5, 7)) / 3)} 실질 GDP ${gdp[last].v.toLocaleString('en-US')}십억달러 → 전기 대비 연율 ${pctSaar(last)}%`,
    });
  } else {
    push({ id: 'us-4', label: '미국 실질 GDP (SAAR)', unit: '%', failed: 'FRED GDPC1 응답 없음' });
  }

  /* 5) 실업률 */
  const unrate = monthlyMap(series.UNRATE || []);
  const unKeys = [...unrate.keys()].sort();
  if (unKeys.length >= 3) {
    const k = unKeys[unKeys.length - 1];
    push({
      id: 'us-5',
      label: '실업률',
      unit: '%',
      current: round(unrate.get(k).v, 1),
      prior: round(unrate.get(unKeys[unKeys.length - 2]).v, 1),
      prior2: round(unrate.get(unKeys[unKeys.length - 3]).v, 1),
      obsDate: lastDayOfMonth(k),
      allowDays: 45,
      source: 'FRED UNRATE',
      sourceUrl: 'https://fred.stlouisfed.org/series/UNRATE',
      releaseLag: '다음 달 첫 금요일(고용보고서)',
      note: `${k} 계절조정 실업률 ${round(unrate.get(k).v, 1)}% (직전 ${round(unrate.get(unKeys[unKeys.length - 2]).v, 1)}%)`,
    });
  } else {
    push({ id: 'us-5', label: '실업률', unit: '%', failed: 'FRED UNRATE 응답 없음' });
  }

  /* 6) 비농업고용 증감(천명) */
  const payems = monthlyMap(series.PAYEMS || []);
  const pKeys = [...payems.keys()].sort();
  if (pKeys.length >= 4) {
    const diff = (k) => {
      const [y, m] = k.split('-').map(Number);
      const prev = monthKeyMonthsAgo(k, 1);
      if (!payems.has(prev)) return null;
      return payems.get(k).v - payems.get(prev).v;
    };
    const last = pKeys.length - 1;
    const k = pKeys[last];
    push({
      id: 'us-6',
      label: '비농업고용 증감',
      unit: '천명',
      current: round(diff(k), 0),
      prior: round(diff(pKeys[last - 1]), 0),
      prior2: round(diff(pKeys[last - 2]), 0),
      obsDate: lastDayOfMonth(k),
      allowDays: 45,
      source: 'FRED PAYEMS (전월 차분)',
      sourceUrl: 'https://fred.stlouisfed.org/series/PAYEMS',
      releaseLag: '다음 달 첫 금요일',
      note: `${k} 비농업고용 ${Math.round(payems.get(k).v).toLocaleString('en-US')}천명 → 전월 대비 ${round(diff(k), 0) >= 0 ? '+' : ''}${round(diff(k), 0)}천명`,
    });
  } else {
    push({ id: 'us-6', label: '비농업고용 증감', unit: '천명', failed: 'FRED PAYEMS 응답 없음' });
  }

  /* 7) 근원 CPI YoY — BLS 공백(예: 2025-10) 때문에 YoY 를 만들 수 없는 달은 건너뛰고,
   *    '비교 가능한 최근 3개월'을 쓰며 그 사실을 note 에 적는다(값을 채워 넣지 않는다). */
  const cpi = monthlyMap(series.CPILFESL || []);
  const cKeys = [...cpi.keys()].sort();
  const yoyOf = (k) => {
    const prev = monthKeyMonthsAgo(k, 12);
    return cpi.has(prev) && cpi.get(prev).v > 0 ? (cpi.get(k).v / cpi.get(prev).v - 1) * 100 : null;
  };
  if (cKeys.length >= 14) {
    const computable = cKeys.filter((k) => yoyOf(k) != null);
    if (computable.length >= 3) {
      const last = computable.length - 1;
      const k = computable[last];
      const skipped = cKeys.filter((x) => x > computable[last - 1] && x < k);
      push({
        id: 'us-7',
        label: '근원 CPI YoY',
        unit: '%',
        current: round(yoyOf(k), 2),
        prior: round(yoyOf(computable[last - 1]), 2),
        prior2: round(yoyOf(computable[last - 2]), 2),
        priorMonth: computable[last - 1],
        obsDate: lastDayOfMonth(k),
        allowDays: 45,
        source: 'FRED CPILFESL (전년동월비)',
        sourceUrl: 'https://fred.stlouisfed.org/series/CPILFESL',
        releaseLag: '다음 달 10~13일경',
        note:
          `${k} 근원 CPI 지수 ${round(cpi.get(k).v, 3)} → 전년동월비 ${round(yoyOf(k), 2)}%` +
          (skipped.length ? ` · ${skipped.join(', ')} 는 작년 동월 값이 없어 YoY 를 만들 수 없어 직전 비교월은 ${computable[last - 1]} 입니다` : ''),
      });
    } else {
      push({ id: 'us-7', label: '근원 CPI YoY', unit: '%', failed: 'FRED CPILFESL 전년동월비를 만들 수 없음' });
    }
  } else {
    push({ id: 'us-7', label: '근원 CPI YoY', unit: '%', failed: 'FRED CPILFESL 응답 없음' });
  }

  /* 8) Fed 목표금리 중간값 — 일별 시리즈에서 '마지막으로 값이 바뀐 날'(=FOMC 결정)을 관측일로 쓴다. */
  const upper = series.DFEDTARU || [];
  const lower = series.DFEDTARL || [];
  if (upper.length >= 3 && lower.length >= 3) {
    const lowerByDate = new Map(lower.map((r) => [r.d, r.v]));
    const upperByDate = new Map(upper.map((r) => [r.d, r.v]));
    const mids = upper
      .filter((r) => lowerByDate.has(r.d))
      .map((r) => ({ d: r.d, v: (r.v + lowerByDate.get(r.d)) / 2 }));
    let changeAt = mids.length - 1;
    for (let i = mids.length - 2; i >= 0; i -= 1) {
      if (mids[i].v !== mids[mids.length - 1].v) {
        changeAt = i + 1;
        break;
      }
    }
    const distinct = priorDistinct(mids.map((m) => m.v));
    const last = mids[mids.length - 1];
    const lo = lowerByDate.get(last.d);
    const hi = upperByDate.get(last.d);
    push({
      id: 'us-8',
      label: 'Fed 목표금리 중간값',
      unit: '%',
      current: round(last.v, 3),
      prior: round(distinct[distinct.length - 2] ?? last.v, 3),
      prior2: round(distinct[distinct.length - 3] ?? last.v, 3),
      obsDate: mids[changeAt].d,
      allowDays: 75,
      range: lo != null && hi != null ? [round(lo, 2), round(hi, 2)] : null,
      source: 'FRED DFEDTARU·DFEDTARL 평균',
      sourceUrl: 'https://fred.stlouisfed.org/series/DFEDTARU',
      releaseLag: 'FOMC 결정 당일',
      note: `${mids[changeAt].d} FOMC 목표범위 ${round(lo, 2)}~${round(hi, 2)}% → 중간값 ${round(last.v, 3)}%`,
    });
  } else {
    push({ id: 'us-8', label: 'Fed 목표금리 중간값', unit: '%', failed: 'FRED DFEDTARU/L 응답 없음' });
  }

  /* 9) 10Y-2Y — 27라운드 B: 판정 입력은 전월 말(월간 기준), 당월 잠정·전일은 참고 전용. */
  const t10y2y = series.T10Y2Y || [];
  if (t10y2y.length >= 3) {
    const mb = monthlyBasis(t10y2y, collectedAt);
    push({
      id: 'us-9',
      label: '미 국채 10Y-2Y 스프레드',
      unit: '%p',
      current: round(mb.current, 2),
      prior: round(mb.prior, 2),
      prior2: round(mb.prior2, 2),
      obsDate: mb.obsDate,
      allowDays: 40,
      basis: mb.basis,
      basisMonth: mb.basisMonth,
      mtd: mb.mtd,
      prevDay: mb.prevDay,
      source: 'FRED T10Y2Y',
      sourceUrl: 'https://fred.stlouisfed.org/series/T10Y2Y',
      releaseLag: '일별(1일 지연) — 판정은 전월 말 값, 당월 잠정은 참고',
      note: mb.note,
    });
  } else {
    push({ id: 'us-9', label: '미 국채 10Y-2Y 스프레드', unit: '%p', failed: 'FRED T10Y2Y 응답 없음' });
  }

  /* 10) HY OAS — 27라운드 B: 같은 이유로 전월 말 정렬. */
  const oas = series.BAMLH0A0HYM2 || [];
  if (oas.length >= 3) {
    const mb = monthlyBasis(oas, collectedAt);
    push({
      id: 'us-10',
      label: '미국 HY OAS',
      unit: '%p',
      current: round(mb.current, 2),
      prior: round(mb.prior, 2),
      prior2: round(mb.prior2, 2),
      obsDate: mb.obsDate,
      allowDays: 40,
      basis: mb.basis,
      basisMonth: mb.basisMonth,
      mtd: mb.mtd,
      prevDay: mb.prevDay,
      source: 'FRED BAMLH0A0HYM2',
      sourceUrl: 'https://fred.stlouisfed.org/series/BAMLH0A0HYM2',
      releaseLag: '일별(1일 지연) — 판정은 전월 말 값, 당월 잠정은 참고. FRED CSV 는 라이선스 때문에 2023-12-12 이후만 제공',
      note: mb.note,
    });
  } else {
    push({ id: 'us-10', label: '미국 HY OAS', unit: '%p', failed: 'FRED BAMLH0A0HYM2 응답 없음' });
  }

  return out;
}

/** 수집 결과 검증 — 실패·이상치·오래된 값을 걸러 낸다(문제가 있으면 기존 파일을 유지한다). */
export function validateIndicators(list, nowISO) {
  const problems = [];
  const ok = (list || []).filter((i) => !i.failed);
  if (ok.length < 5) problems.push(`자동 7개 중 성공 ${ok.length}개뿐`);
  const limitDays = { 'us-4': 140, 'us-5': 60, 'us-6': 60, 'us-7': 60, 'us-8': 90, 'us-9': 55, 'us-10': 55 };
  for (const ind of ok) {
    for (const f of ['current', 'prior']) {
      if (num(ind[f]) == null) problems.push(`${ind.id} ${f} 값 없음`);
    }
    if (!ind.obsDate) problems.push(`${ind.id} 관측일 없음`);
    else {
      const days = Math.round((new Date(`${nowISO}T00:00:00Z`) - new Date(`${ind.obsDate}T00:00:00Z`)) / 86400000);
      const limit = limitDays[ind.id] ?? 90;
      if (days > limit) problems.push(`${ind.id} 관측일이 ${days}일 지남(${ind.obsDate})`);
      if (days < -3) problems.push(`${ind.id} 관측일이 미래(${ind.obsDate})`);
    }
  }
  return problems;
}
