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

export const C6_CAPS = [100, 80, 65, 45, 30];
export const C7_A = [
  [-20, 30],
  [-18, 50],
  [-15, 65],
  [-10, 80],
];
export const C7_B = [
  [-20, 30],
  [-15, 65],
  [-10, 80],
];
export const C7_RULES = {
  recoveryPp: 3,
  stepPp: 15,
  floorPct: 30,
};

export const FILTER_THRESHOLDS = {
  c6: 'MA10 하회 · 20일 변동성 25% · NFCI>0(2주) · 실업수당 +15% → 상한 100/80/65/45/30%',
  c7: 'A안 -10→80/-15→65/-18→50/-20→30 · B안(기본) -18 삭제·-20→30 통합 · 복귀 +3%p 회복 & 10거래일 정상 → 월말 +15%p',
  c8: '10Y < 3개월 MA AND (실업수당 증가 OR 선행지수 음전환) → 가을 TLT 10~15% (자동 매수 없음)',
};

/* ---------------- 기초 ---------------- */

const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const shiftDate = (iso, days) => new Date(new Date(`${iso}T00:00:00Z`).getTime() + days * 86400000).toISOString().slice(0, 10);
const monthOf = (d) => String(d).slice(0, 7);

/** rows(오름차순 {d,v}) 에서 date 이하 마지막 값의 인덱스. */
export function asOfIndex(rows, date) {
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
export function prevMonth(mk) {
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
export function buildMonthlySignals({ dates, index, fred }) {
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
export function resolveRoles(account = {}) {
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
export function applyRiskyCap(account, targets, cap) {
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
export function applyAutumnBond(account, targets, weight) {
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

export function capForDrawdown(dd, table) {
  for (const [thr, cap] of table) if (dd <= thr / 100) return cap;
  return 100;
}

export function createC7State(variant = 'B') {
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
export function makeFilterTransform({ account, signals, seasons = {}, c6 = false, c7 = false, c8 = false }) {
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
export function summarizeFilterRun(decisions, diagnostics = null) {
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
