#!/usr/bin/env node
/**
 * tools/build_c6c8.mjs — 18라운드 C6·C7·C8 실측 백테스트.
 *
 * 17·17.5라운드에서 4자 만장일치로 확정한 설계를 '그대로' 과거 데이터에 돌린다.
 *  - 라이브 앱의 기본 전략 동작은 건드리지 않는다. 이 스크립트는 data/backtest.json 을 읽기만 하고,
 *    결과를 handoffs/🔬-18라운드.../bt18-results.json 에 쓴다.
 *  - 임계값은 사전 고정(아래 상수). 결과를 보고 임계값을 고치지 않는다.
 *  - 비용·세금은 기존 엔진(simulate)이 그대로 뺀다(거래 10/20bp, 미국 직투 매도차익 22%).
 *
 * C6 (4계층 시장 리스크 필터, 월말 1회 판정)
 *   ① 지수 10개월 이동평균 하회  ② 20일 실현변동성 25% 초과
 *   ③ NFCI > 0 2주 연속(당시 발표값, 1주 지연)  ④ 신규 실업수당 4주평균 52주 최저 대비 +15%
 *   → 신호 0/1/2/3/4개 = 위험자산 상한 100/80/65/45/30%
 * C7 (비상 낙폭 상한 + 히스테리시스)
 *   min(C6 상한, 낙폭 상한) 단일 적용. A안 -10→80/-15→65/-18→50/-20→30,
 *   B안(제미나이 조건 비교) -18 구간을 없애고 -20→30 으로 통합.
 *   복귀: 발동 낙폭 대비 +3%p 회복 + 위험신호 10거래일 연속 정상 → 월말에 최대 +15%p 한 단계.
 *   전량 매도 금지(최소 30%).
 * C8 (가을 장기채 정량 트리거)
 *   가을 TLT 신규 0% 기본. 미 10Y < 3개월 MA AND (실업수당 증가 OR 선행지수 음전환) → TLT 10%(허용범위 10~15 중앙).
 *
 * 사용: node tools/build_c6c8.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { simulate, maxDrawdown, irrFromFlows } from '../engine/backtest.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, 'tools', '.cache');
const OUT_DIR = path.resolve(ROOT, '..', '..', 'handoffs', '🔬-18라운드-c6-c8-백테스트-10지표-자동화-단톡방-토론');

const round = (x, d = 2) => (x == null || Number.isNaN(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const daysBetween = (a, b) => (new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000;

/* ---------------- 원자료 ---------------- */
function parseFred(file) {
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  const out = [];
  for (let i = 1; i < lines.length; i += 1) {
    const [d, v] = lines[i].split(',');
    if (!d || v == null || v === '' || v === '.') continue;
    const num = Number(v);
    if (Number.isFinite(num)) out.push({ d: d.trim(), v: num });
  }
  return out;
}
const FRED = {
  dgs10: parseFred(path.join(CACHE, 'bt18', 'fred_DGS10.csv')),
  icsa: parseFred(path.join(CACHE, 'bt18', 'fred_ICSA.csv')),
  ic4wsa: parseFred(path.join(CACHE, 'bt18', 'fred_IC4WSA.csv')),
  nfci: parseFred(path.join(CACHE, 'bt18', 'fred_NFCI.csv')),
  cfnai: parseFred(path.join(CACHE, 'bt18', 'fred_CFNAIMA3.csv')),
  t10y3m: parseFred(path.join(CACHE, 'bt18', 'fred_T10Y3M.csv')),
};

/** rows(오름차순) 에서 date 이하 마지막 값. */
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
const asOf = (rows, date) => {
  const i = asOfIndex(rows, date);
  return i >= 0 ? rows[i] : null;
};
const shiftDate = (iso, days) => new Date(new Date(`${iso}T00:00:00Z`).getTime() + days * 86400000).toISOString().slice(0, 10);

/* 환율: 데이터 파일과 같이 쓰는 캐시(Yahoo KRW=X). */
const fxRaw = JSON.parse(fs.readFileSync(path.join(CACHE, 'backtest', 'yahoo_KRW_X.json'), 'utf8')).rows;
const fxAsOf = (date) => {
  const r = asOf(fxRaw.map((x) => ({ d: x.d, v: x.c })), date);
  return r ? r.v : null;
};

/* ---------------- 계좌·가격 ---------------- */
const bt = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'backtest.json'), 'utf8'));
const seasons = bt.macro.seasons || {};

const RISKY_ROLES = new Set(['CORE', 'CYCLE']);
const DEFENSIVE_ROLES = new Set(['DEFENSE']);
const TACTICAL_ROLE = 'TACTICAL';

function roleMap(account) {
  const out = {};
  for (const k of account.keys) out[k] = account.roles?.[k] || 'DEFENSE';
  return out;
}

/** 위험자산 합계를 cap% 로 자르고, 줄인 만큼을 방어자산에 비중대로 돌려준다. */
function applyRiskyCap(account, targets, cap) {
  const roles = roleMap(account);
  const risky = account.keys.filter((k) => RISKY_ROLES.has(roles[k]));
  const def = account.keys.filter((k) => DEFENSIVE_ROLES.has(roles[k]));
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
    /* 방어자산이 없으면 가장 안전한 축(단기채)로 — 계좌별 cashPark 개념 */
    const park = account.keys.find((k) => /SGOV|423160|453640/.test(k)) || account.keys[0];
    out[park] = (out[park] || 0) + freed;
  }
  return out;
}

/** C8 — 가을 장기채를 0%로 두거나(기본) 트리거 충족 시 10% 허용. 재원은 방어자산 비중대로. */
function applyAutumnBond(account, targets, weight) {
  const roles = roleMap(account);
  const tactical = account.keys.find((k) => roles[k] === TACTICAL_ROLE);
  if (!tactical) return targets;
  const def = account.keys.filter((k) => DEFENSIVE_ROLES.has(roles[k]));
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
      /* 방어자산으로 못 채우면 CORE 에서 뺀다 */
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

/* ---------------- C6 신호 ---------------- */
/**
 * 계좌별 월말 신호. '그 달 마지막 거래일 종가'까지만 쓴다(룩어헤드 금지).
 * 발표 지연: NFCI·실업수당은 1주(7일), 10Y 금리는 1일, CFNAI(선행지수 대체)는 2개월.
 */
function buildSignals(account) {
  const dates = account.dates;
  const idxKey = account.indexKey;
  const idx = account.indexPrices?.[idxKey] || account.prices?.[idxKey];
  const monthEndIdx = new Map();
  for (let i = 0; i < dates.length; i += 1) {
    const mk = dates[i].slice(0, 7);
    if (!monthEndIdx.has(mk)) monthEndIdx.set(mk, []);
    monthEndIdx.get(mk).push(i);
  }
  const lastOfMonth = new Map([...monthEndIdx].map(([mk, arr]) => [mk, arr[arr.length - 1]]));
  const monthlyClose = new Map([...lastOfMonth].map(([mk, i]) => [mk, idx[i]]));
  const monthsSorted = [...lastOfMonth.keys()].sort();

  const logRet = new Array(dates.length).fill(null);
  for (let i = 1; i < dates.length; i += 1) {
    if (idx[i] > 0 && idx[i - 1] > 0) logRet[i] = Math.log(idx[i] / idx[i - 1]);
  }

  const byMonth = new Map();
  for (let mi = 0; mi < monthsSorted.length; mi += 1) {
    const mk = monthsSorted[mi];
    const i = lastOfMonth.get(mk);
    const date = dates[i];
    /* ① 10개월 이동평균 하회 */
    const closes = monthsSorted.slice(Math.max(0, mi - 9), mi + 1).map((m) => monthlyClose.get(m));
    const ma10 = closes.length === 10 ? closes.reduce((a, b) => a + b, 0) / 10 : null;
    const ma10Breach = ma10 != null && idx[i] < ma10;
    /* ② 20일 실현변동성 25% 초과 */
    const rets = logRet.slice(Math.max(1, i - 19), i + 1).filter((x) => x != null);
    let vol20 = null;
    if (rets.length >= 15) {
      const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
      const varr = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1);
      vol20 = Math.sqrt(varr) * Math.sqrt(252);
    }
    const volBreach = vol20 != null && vol20 > 0.25;
    /* ③ NFCI > 0 2주 연속 (1주 지연) */
    const nfciCut = shiftDate(date, -7);
    const nfciRows = FRED.nfci;
    const nfciEnd = asOfIndex(nfciRows, nfciCut);
    const nfciTwo = nfciEnd >= 1 ? [nfciRows[nfciEnd].v, nfciRows[nfciEnd - 1].v] : [];
    const nfciBreach = nfciTwo.length === 2 && nfciTwo.every((v) => v > 0);
    /* ④ 신규 실업수당 4주평균이 52주 최저 대비 +15% (1주 지연) */
    const claimsCut = shiftDate(date, -7);
    const claimsEnd = asOfIndex(FRED.ic4wsa, claimsCut);
    let claimsBreach = false;
    let claims52Low = null;
    let claimsNow = null;
    if (claimsEnd >= 52) {
      const window = FRED.ic4wsa.slice(claimsEnd - 51, claimsEnd + 1).map((r) => r.v);
      claims52Low = Math.min(...window);
      claimsNow = FRED.ic4wsa[claimsEnd].v;
      claimsBreach = claimsNow >= claims52Low * 1.15;
    }
    const count = [ma10Breach, volBreach, nfciBreach, claimsBreach].filter(Boolean).length;
    byMonth.set(mk, {
      month: mk,
      date,
      index: i,
      count,
      cap: [100, 80, 65, 45, 30][count],
      ma10: round(ma10, 2),
      ma10Breach,
      vol20: vol20 == null ? null : round(vol20 * 100, 1),
      volBreach,
      nfci: nfciTwo.length ? round(nfciTwo[0], 3) : null,
      nfciBreach,
      claimsNow,
      claims52Low,
      claimsBreach,
    });

    /* C8 트리거 — 10Y < 3개월 MA AND (실업수당 증가 OR 선행지수 음전환) */
    const dgsCut = shiftDate(date, -1);
    const dgsEnd = asOfIndex(FRED.dgs10, dgsCut);
    let tenY = null;
    let tenY3m = null;
    if (dgsEnd >= 0) {
      tenY = FRED.dgs10[dgsEnd].v;
      const window = FRED.dgs10.slice(Math.max(0, dgsEnd - 62), dgsEnd + 1).map((r) => r.v);
      tenY3m = window.reduce((a, b) => a + b, 0) / window.length;
    }
    const claimsUp = claimsEnd >= 13 && FRED.ic4wsa[claimsEnd].v > FRED.ic4wsa[claimsEnd - 13].v;
    const [yy, mm] = mk.split('-').map(Number);
    const leiMonth = new Date(Date.UTC(yy, mm - 1 - 2, 1));
    const leiKey = `${leiMonth.getUTCFullYear()}-${String(leiMonth.getUTCMonth() + 1).padStart(2, '0')}`;
    const leiRows = FRED.cfnai;
    const lei = asOf(leiRows, `${leiKey}-28`);
    const leiNegative = Boolean(lei && lei.v < 0);
    const s = byMonth.get(mk);
    s.tenY = tenY == null ? null : round(tenY, 2);
    s.tenY3m = tenY3m == null ? null : round(tenY3m, 2);
    s.lei = lei ? lei.v : null;
    s.leiMonth = leiKey;
    s.claimsUp = claimsUp;
    s.bondTrigger = tenY != null && tenY3m != null && tenY < tenY3m && (claimsUp || leiNegative);
  }

  /* 정상화 10거래일 연속 — 각 월말에서 직전 10거래일 신호가 모두 0인지 */
  const monthsList = monthsSorted;
  for (let mi = 0; mi < monthsList.length; mi += 1) {
    const mk = monthsList[mi];
    const s = byMonth.get(mk);
    const i = s.index;
    let ok = true;
    for (let k = 0; k < 10; k += 1) {
      const j = i - k;
      if (j < 0) {
        ok = false;
        break;
      }
      /* 그 날짜가 속한 달의 월말 신호를 '그 달 판정'으로 본다(일별 신호를 따로 만들지 않음). */
      const mkj = dates[j].slice(0, 7);
      const sj = byMonth.get(mkj);
      if (!sj || sj.count !== 0) {
        ok = false;
        break;
      }
    }
    s.normalized10 = ok;
  }
  return byMonth;
}

/* ---------------- C7 상태기계 ---------------- */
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
function capForDrawdown(dd, table) {
  for (const [thr, cap] of table) if (dd <= thr / 100) return cap;
  return 100;
}
function makeCap7(table) {
  const state = { cap: 100, triggerDd: 0, log: [] };
  return {
    state,
    at: ({ month, date, unitValue, peakUnit, signals }) => {
      const dd = peakUnit > 0 ? unitValue / peakUnit - 1 : 0;
      const allowed = capForDrawdown(dd, table);
      const before = state.cap;
      if (allowed < state.cap) {
        state.cap = allowed;
        state.triggerDd = dd;
      } else if (allowed > state.cap) {
        if (dd >= state.triggerDd + 0.03 && signals.normalized10) state.cap = Math.min(allowed, state.cap + 15);
      }
      state.log.push({ month, date, ddPct: round(dd * 100, 2), allowed, cap: state.cap, before, normalized10: signals.normalized10 });
      return state.cap;
    },
  };
}

/* ---------------- 변형 정의 ---------------- */
const VARIANTS = [
  { id: 'base', label: '기본(현행)' },
  { id: 'c6', label: '+C6 시장 리스크 필터', c6: true },
  { id: 'c7a', label: '+C7 낙폭 상한 A안', c7: 'A' },
  { id: 'c7b', label: '+C7 낙폭 상한 B안(-20 통합)', c7: 'B' },
  { id: 'c6c7a', label: '+C6+C7 A안', c6: true, c7: 'A' },
  { id: 'c6c7b', label: '+C6+C7 B안', c6: true, c7: 'B' },
  { id: 'c6c7a_c8', label: '+C6+C7 A안+C8 장기채', c6: true, c7: 'A', c8: true },
  { id: 'c6c7b_c8', label: '+C6+C7 B안+C8 장기채', c6: true, c7: 'B', c8: true },
  { id: 'c6c7a_c8_15', label: '+C6+C7 A안+C8 15%', c6: true, c7: 'A', c8: 15 },
];

const prevMonth = (mk) => {
  const [y, m] = mk.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

function makeTransform({ variant, account, signalsByMonth, seasonOf }) {
  const c7 = variant.c7 ? makeCap7(variant.c7 === 'A' ? C7_A : C7_B) : null;
  const decisions = [];
  const transform = (ctx) => {
    /* 월중 납입 배분은 '직전 월말'까지 공개된 신호만 쓴다(그 달 신호는 월말에야 나온다). */
    const s = signalsByMonth.get(ctx.monthEnd ? ctx.month : prevMonth(ctx.month)) || null;
    let t = { ...ctx.targets };
    const season = seasonOf[ctx.month];
    /* C8 — 가을에만 적용(가을 TLT 0% 기본, 트리거 시 10~15%). */
    if (variant.c8 && season === 'autumn') {
      const weight = variant.c8 === true ? (s?.bondTrigger ? 10 : 0) : s?.bondTrigger ? variant.c8 : 0;
      t = applyAutumnBond(account, t, weight);
    }
    let cap = 100;
    let cap6 = 100;
    let cap7v = 100;
    if (variant.c6) {
      cap6 = s ? s.cap : 100;
      cap = Math.min(cap, cap6);
    }
    if (c7 && ctx.monthEnd) {
      cap7v = c7.at({ ...ctx, signals: s || { normalized10: false } });
      cap = Math.min(cap, cap7v);
    }
    if (cap < 100) t = applyRiskyCap(account, t, cap);
    if (ctx.monthEnd && (variant.c6 || c7)) {
      decisions.push({
        month: ctx.month,
        date: ctx.date,
        signals: s?.count ?? null,
        cap6,
        cap7: cap7v,
        cap: round(cap, 1),
        bondTrigger: s?.bondTrigger ?? null,
        season,
      });
    }
    return t;
  };
  return { transform, decisions, c7 };
}

/* ---------------- 지표 ---------------- */
function monthlyStats(monthly, dates) {
  if (!monthly || monthly.length < 2) return { cagr: null, vol: null, sharpe: null };
  const years = Math.max(daysBetween(monthly[0].date, monthly[monthly.length - 1].date) / 365.25, 1 / 365.25);
  const first = monthly[0].unitValue;
  const last = monthly[monthly.length - 1].unitValue;
  const cagr = first > 0 && last > 0 ? ((last / first) ** (1 / years) - 1) * 100 : null;
  const rets = [];
  for (let i = 1; i < monthly.length; i += 1) {
    const a = monthly[i - 1].unitValue;
    const b = monthly[i].unitValue;
    if (a > 0) rets.push(b / a - 1);
  }
  let vol = null;
  if (rets.length >= 2) {
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const varr = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1);
    vol = Math.sqrt(varr) * Math.sqrt(12) * 100;
  }
  return { cagr: round(cagr, 2), vol: round(vol, 1), sharpe: cagr != null && vol > 0 ? round(cagr / vol, 2) : null };
}

function rollingStats(monthly, unitSeries, dates, windowMonths) {
  const out = [];
  if (monthly.length <= windowMonths) return { windows: 0, medianCagr: null, worstCagr: null, worstCagrWindow: null, medianMdd: null, worstMdd: null, worstMddWindow: null };
  const byDate = new Map(dates.map((d, i) => [d, i]));
  for (let i = 0; i + windowMonths < monthly.length; i += 1) {
    const a = monthly[i];
    const b = monthly[i + windowMonths];
    if (!(a.unitValue > 0)) continue;
    const years = windowMonths / 12;
    const cagr = ((b.unitValue / a.unitValue) ** (1 / years) - 1) * 100;
    const ia = byDate.get(a.date);
    const ib = byDate.get(b.date);
    const mdd = ia != null && ib != null ? maxDrawdown(unitSeries.slice(ia, ib + 1), dates.slice(ia, ib + 1)).pct : null;
    out.push({ from: a.date, to: b.date, cagr: round(cagr, 2), mdd });
  }
  const cagrs = out.map((x) => x.cagr).sort((a, b) => a - b);
  const mdds = out.map((x) => x.mdd).filter((x) => x != null).sort((a, b) => a - b);
  const worstCagr = out.reduce((w, x) => (!w || x.cagr < w.cagr ? x : w), null);
  const worstMdd = out.reduce((w, x) => (!w || (x.mdd != null && x.mdd < w.mdd) ? x : w), null);
  return {
    windows: out.length,
    medianCagr: cagrs.length ? round(cagrs[Math.floor(cagrs.length / 2)], 2) : null,
    worstCagr: worstCagr ? worstCagr.cagr : null,
    worstCagrWindow: worstCagr ? `${worstCagr.from}~${worstCagr.to}` : null,
    medianMdd: mdds.length ? round(mdds[Math.floor(mdds.length / 2)], 1) : null,
    worstMdd: worstMdd ? worstMdd.mdd : null,
    worstMddWindow: worstMdd ? `${worstMdd.from}~${worstMdd.to}` : null,
  };
}

function stressWindow(monthly, unitSeries, dates, from, to) {
  const byDate = new Map(dates.map((d, i) => [d, i]));
  const ia = dates.findIndex((d) => d >= from);
  let ib = dates.length - 1;
  while (ib > ia && dates[ib] > to) ib -= 1;
  if (ia < 0 || ib <= ia) return null;
  const slice = unitSeries.slice(ia, ib + 1);
  const ret = (slice[slice.length - 1] / slice[0] - 1) * 100;
  const mdd = maxDrawdown(slice, dates.slice(ia, ib + 1));
  return { from: dates[ia], to: dates[ib], returnPct: round(ret, 1), mddPct: mdd.pct, mddTrough: mdd.troughDate };
}

/* ---------------- 실행 ---------------- */
const AMOUNTS = { 'us-direct': 1000, 'us-isa': 1000000, 'kospi-isa': 1000000 };
const results = { builtAt: new Date().toISOString(), thresholds: { c6: 'MA10·vol25·NFCI0(2주)·claims+15% → 100/80/65/45/30', c7a: C7_A, c7b: C7_B, c8: '10Y<3M MA AND (claims up OR LEI<0) → TLT 10~15%, 가을 기본 0%' }, accounts: {} };

for (const [acctId, account] of Object.entries(bt.accounts)) {
  const signals = buildSignals(account);
  const seasonOf = {};
  for (const [mk, s] of Object.entries(seasons)) seasonOf[mk] = s;
  const dates = account.dates;
  const config = { mode: 'dca', amount: AMOUNTS[acctId], bandPp: 1 };
  const i0 = dates.findIndex((d) => d >= config.start || true);
  const yearsAll = daysBetween(dates[0], dates[dates.length - 1]) / 365.25;
  const fx0 = fxAsOf(dates[0]);
  const accOut = { name: account.name, currency: account.currency, start: dates[0], end: dates[dates.length - 1], years: round(yearsAll, 2), amount: AMOUNTS[acctId], variants: {} };

  for (const variant of VARIANTS) {
    const { transform, decisions, c7 } = makeTransform({ variant, account, signalsByMonth: signals, seasonOf });
    const sim = simulate({ dates, prices: account.prices, account, seasons, config: { ...config, targetsTransform: transform } });
    /* 통화 환산 — 단위가치(NAV)에 환율을 곱한다. 납입 시점 효과는 NAV 가 이미 지웠다. */
    const i0d = dates.indexOf(sim.start);
    const fxs = dates.map((d) => fxAsOf(d) || fx0);
    /* 계좌 통화가 기준. USD 계좌를 원화로, 원화 계좌를 달러로 바꿔 이중 게이트를 본다. */
    const native = sim.dailyUnit;
    const other = sim.dailyUnit.map((u, i) =>
      round(account.currency === 'USD' ? u * (fxs[i] / fxs[i0d]) : u * (fxs[i0d] / fxs[i]), 6),
    );
    const otherName = account.currency === 'USD' ? 'KRW' : 'USD';
    const otherMonthly = sim.monthly.map((m) => {
      const i = dates.indexOf(m.date);
      return { ...m, unitValue: other[i] };
    });

    const mk = monthlyStats(sim.monthly);
    const md = maxDrawdown(native, dates.slice(0, sim.dailyUnit.length));
    const mkOther = monthlyStats(otherMonthly);
    const mdOther = maxDrawdown(other, dates.slice(0, other.length));

    /* 시작연도별·롤링·스트레스 */
    const rolling = {
      y5: rollingStats(sim.monthly, native, dates, 60),
      y10: rollingStats(sim.monthly, native, dates, 120),
      y15: rollingStats(sim.monthly, native, dates, 180),
    };
    const rollingOther = {
      y5: rollingStats(otherMonthly, other, dates, 60),
      y10: rollingStats(otherMonthly, other, dates, 120),
      y15: rollingStats(otherMonthly, other, dates, 180),
    };
    const stressNative = {
      '2008 금융위기': stressWindow(sim.monthly, native, dates, '2008-01-01', '2009-12-31'),
      '2020 코로나': stressWindow(sim.monthly, native, dates, '2020-01-01', '2020-12-31'),
      '2022 금리인상': stressWindow(sim.monthly, native, dates, '2022-01-01', '2022-12-31'),
    };
    /* 표본 외 — 2016-01 이후만. 같은 규칙을 상태기계만 새로 시작해 다시 돌린다. */
    const iOOS = dates.findIndex((d) => d >= '2016-01-01');
    const oosT = makeTransform({ variant, account, signalsByMonth: signals, seasonOf });
    const simOOS = simulate({ dates, prices: account.prices, account, seasons, config: { ...config, start: dates[iOOS], targetsTransform: oosT.transform } });

    const gate = {
      pass: mk.cagr != null && mk.cagr >= 9 && md.pct >= -25,
      target: mk.cagr != null && mk.cagr >= 10 && md.pct >= -20,
      challenge: mk.cagr != null && mk.cagr >= 15,
      other: { currency: otherName, pass: mkOther.cagr != null && mkOther.cagr >= 9 && mdOther.pct >= -25, target: mkOther.cagr != null && mkOther.cagr >= 10 && mdOther.pct >= -20 },
    };

    accOut.variants[variant.id] = {
      label: variant.label,
      cagr: mk.cagr,
      mdd: md,
      vol: mk.vol,
      sharpe: mk.sharpe,
      irr: sim.irr,
      contributed: sim.contributed,
      value: sim.value,
      pnlPct: sim.pnlPct,
      twrTotal: sim.twrTotal,
      trades: sim.trades,
      turnover: sim.turnover,
      realizedTax: sim.realizedTax,
      other: { currency: otherName, cagr: mkOther.cagr, mdd: mdOther.pct, vol: mkOther.vol },
      rolling,
      rollingOther,
      stress: stressNative,
      oos: { start: simOOS.start, cagr: (() => { const p = monthlyStats(simOOS.monthly); const m = maxDrawdown(simOOS.dailyUnit, dates.slice(0, simOOS.dailyUnit.length)); return { cagr: p.cagr, mdd: m.pct }; })() },
      gate,
      capLog: decisions.filter((d) => d.monthEnd !== false),
      c7State: c7 ? c7.state.log : null,
    };
    console.log(`  ${acctId} ${variant.id}: CAGR ${mk.cagr}% MDD ${md.pct}% | ${otherName} ${mkOther.cagr}% ${mdOther.pct}% | trades ${sim.trades} turnover ${round(sim.turnover, 0)}`);
  }
  results.accounts[acctId] = accOut;
}

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(path.join(OUT_DIR, 'bt18-results.json'), JSON.stringify(results, null, 1));
console.log('saved', path.join(OUT_DIR, 'bt18-results.json'));
