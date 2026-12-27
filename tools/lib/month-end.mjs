/**
 * tools/lib/month-end.mjs — '완료된 월말' 판정 (로드맵 90 0단계 P0 · 40R B-1 ① 계승).
 *
 * 왜 필요한가
 *  - 예전 규칙은 "그 달 다음 달 데이터가 있으면 그 달의 마지막 거래일" 또는 "다음 달 데이터가 3거래일
 *    쌓였으면 휴장"으로 관측을 기록했다. 12/30 자료와 1/4 자료가 먼저 들어오고 12/31 이 늦게 오면
 *    12/30 을 12월 마지막 거래일로 확정해 O0(앵커)를 잘못 만들 수 있었다.
 *  - 로드맵 90 0단계는 **거래소 공식 달력(버전)** 을 유일한 근거로 정한다.
 *    ① 달력의 그 달 '예상 마지막 세션'과 원천(계좌별 자기 자료)의 마지막 관측일이 같으면 확정.
 *    ② 원천이 그보다 이르면 pending — 실제 종가가 아직 오지 않은 것이다(기록하지 않는다).
 *    ③ 원천에 달력이 휴장이라고 하는 날짜가 있으면 충돌 — 달력이 틀렸거나 원천이 오염됐다.
 *       새 행을 만들지 않고 사람 검토로 넘긴다(추정·보정 금지).
 *    ④ 그 해 달력이 없거나(미공표) 불완전하면 모호 → pending.
 *  - '다음 달 자료가 3일 들어왔다'는 이유로 휴장을 추정하지 않는다(그 규칙은 삭제했다).
 *
 * 불변성
 *  - 확정행 키는 `원장ID/YYYY-MM`.
 *  - O번호는 O0부터 **달력 월 차이**로 계산한다. 빠진 달을 건너뛰어 뒷달을 확정·심사하지 않는다.
 *  - 이미 기록된 월과 지금 확인된 마지막 거래일이 다르면 새 행 없이 충돌로 보고한다(덮어쓰기 금지).
 *  - 보류(held)·오류·확정은 서로 다른 목록에 남긴다(원장이 관리).
 */
import {
  ACCOUNT_MARKETS,
  accountMarket,
  businessDaysBetween,
  calendarStamp,
  expectedLastSession,
  isValidMonthKey,
  lastWeekdayOfMonth,
  loadCalendar,
  monthDiff,
  monthIndex,
  nextMonthKey,
  requiredMarkets,
  sessionsOfMonth,
  tableHash,
} from './market-calendar.mjs';

export {
  lastWeekdayOfMonth,
  businessDaysBetween,
  monthDiff,
  isValidMonthKey,
  nextMonthKey,
  requiredMarkets,
  accountMarket,
  ACCOUNT_MARKETS,
  expectedLastSession,
  sessionsOfMonth,
  loadCalendar,
  calendarStamp,
  tableHash,
};

export const MONTH_KEY_SEP = '/';

export const MONTH_END_RULES = {
  calendarRequired: true,
  /** 원천에 달력 휴장일이 있으면 허용할까 — 아니오(충돌로 차단). */
  allowExtraSessions: false,
  note:
    '거래소 공식 달력(버전)의 예상 마지막 세션과 계좌별 원천 마지막 관측일이 같을 때만 확정한다. ' +
    '다음 달 자료 유입으로 휴장을 추정하지 않고, 달력이 없거나 모호하면 pending(기록 금지).',
};

export function monthKeyOf(dateStr) {
  return String(dateStr ?? '').slice(0, 7);
}

/** 달력 평일 여부(휴장일 고려 전). */
const isWeekendIso = (iso) => {
  const d = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return d === 0 || d === 6;
};

/**
 * 한 달의 완료 판정 — 거래소 달력 기준.
 * @param {{monthKey:string, lastDate:string|null, market?:string, calendar?:object,
 *          calendarVersion?:string|null, rules?:object}} input
 */
export function verifyMonthEnd({ monthKey, lastDate, dates = null, market = 'XNYS', calendar = null, calendarVersion = null, rules = MONTH_END_RULES }) {
  const expected = expectedLastSession({ market, monthKey, calendar, calendarVersion });
  const nextKey = nextMonthKey(monthKey);
  const base = {
    month: monthKey,
    market,
    date: lastDate ?? null,
    observedLastDate: lastDate ?? null,
    expectedLastSession: expected.date,
    expectedLastWeekday: expected.lastWeekday,
    calendarVersion: calendarVersion ?? calendar?.version ?? null,
    calendarStatus: expected.status,
    extraSessions: [],
    businessDaysShort: 0,
    nextMonthTradingDays: 0,
    blocked: false,
  };

  if (expected.status !== 'ok') {
    return { ...base, verified: false, verification: null, reason: expected.reason };
  }
  /* 다음 달 거래일 수는 '정보'로만 남긴다 — 판정 근거로 쓰지 않는다. */
  const nextSessions = sessionsOfMonth({ market, monthKey: nextKey, calendar });
  const nextMonthTradingDays = nextSessions ? nextSessions.length : 0;

  if (!lastDate) {
    return { ...base, nextMonthTradingDays, verified: false, verification: 'no_observation', reason: `${monthKey} 원천 관측일 없음 — 실제 종가 도착 전` };
  }
  if (!isValidMonthKey(monthKeyOf(lastDate)) || monthKeyOf(lastDate) !== monthKey) {
    return {
      ...base,
      nextMonthTradingDays,
      verified: false,
      verification: 'out_of_month',
      blocked: true,
      reason: `${monthKey} 원천 관측일이 그 달이 아니다: ${lastDate}`,
    };
  }

  /* 원천에 달력 휴장일이 섞여 있는지 — 있으면 달력·원천이 서로 다르다(차단). */
  const holidays = new Set(
    (calendar?.exchanges?.[market]?.years?.[monthKey.slice(0, 4)]?.holidays || []).map((h) => (typeof h === 'string' ? h : h.date)),
  );
  const monthDates = Array.isArray(dates) ? dates.filter((d) => monthKeyOf(d) === monthKey) : [];
  const extraSessions = monthDates.filter((d) => holidays.has(d));

  if (extraSessions.length && rules.allowExtraSessions !== true) {
    return {
      ...base,
      nextMonthTradingDays,
      extraSessions,
      verified: false,
      verification: 'calendar_conflict',
      blocked: true,
      reason: `${monthKey} 원천에 달력상 휴장일이 있다(${extraSessions.join(', ')}) — 달력 또는 원천 중 하나가 틀렸다. 추정으로 확정하지 않고 사람 검토로 넘긴다`,
    };
  }

  if (lastDate === expected.date) {
    return { ...base, nextMonthTradingDays, observedLastDate: lastDate, verified: true, verification: 'calendar_exact', reason: `${lastDate} = ${market} 달력의 ${monthKey} 마지막 세션` };
  }
  if (lastDate > expected.date) {
    return {
      ...base,
      nextMonthTradingDays,
      verified: false,
      verification: 'calendar_conflict',
      blocked: true,
      reason: `${monthKey} 원천 마지막 관측 ${lastDate} 가 달력의 마지막 세션 ${expected.date} 보다 뒤다 — 달력·원천 불일치, 사람 검토 필요`,
    };
  }
  /* 원천이 달력의 마지막 세션보다 이르다 — 그 세션의 종가가 아직 오지 않았다. */
  return {
    ...base,
    nextMonthTradingDays,
    businessDaysShort: businessDaysBetween(lastDate, expected.date),
    verified: false,
    verification: 'session_missing',
    reason: `${monthKey} 달력상 마지막 세션 ${expected.date} 인데 원천 마지막 관측은 ${lastDate} — 실제 종가 미도착(대기)`,
  };
}

/**
 * 한 계좌의 데이터 달력 → 확정된 월말 관측 목록 + 대기 중인 달.
 *  - 관측 번호(O0, O1, …)는 앵커 월로부터의 **달력 월 차이**다(빠진 달 건너뛰기 금지).
 * @param {{dates:string[], after?:string[]|null, anchorMonth?:string|null, market?:string,
 *          calendar?:object, calendarVersion?:string|null, rules?:object, maxMonths?:number}} input
 */
export function resolveMonthEnds({ dates = [], after = null, anchorMonth = null, market = 'XNYS', calendar = null, calendarVersion = null, rules = MONTH_END_RULES, stopAtFirstGap = true } = {}) {
  const list = (after ?? dates).slice().sort();
  const lastByMonth = new Map();
  for (const d of list) lastByMonth.set(monthKeyOf(d), d);
  const months = [...lastByMonth.keys()].sort();
  const observations = [];
  let pending = null;
  let gaps = [];
  for (let i = 0; i < months.length; i += 1) {
    const mk = months[i];
    const v = verifyMonthEnd({ monthKey: mk, lastDate: lastByMonth.get(mk), dates: list, market, calendar, calendarVersion, rules });
    if (!v.verified) {
      pending = v;
      if (stopAtFirstGap) break;
      continue;
    }
    observations.push({
      month: mk,
      date: v.date,
      market: v.market,
      verification: v.verification,
      isAnchor: anchorMonth ? mk === anchorMonth : false,
      observation: anchorMonth ? monthDiff(anchorMonth, mk) : observations.length,
      expectedLastSession: v.expectedLastSession,
      expectedLastWeekday: v.expectedLastWeekday,
      calendarVersion: v.calendarVersion,
      nextMonthTradingDays: v.nextMonthTradingDays,
    });
  }
  if (anchorMonth) {
    const nums = observations.map((o) => monthDiff(anchorMonth, o.month));
    gaps = nums.map((n, i) => (n !== i ? { index: i, month: observations[i].month, observation: n } : null)).filter(Boolean);
  }
  return { observations, pending, months, lastByMonth, market, calendarVersion, gaps };
}

/**
 * 여러 계좌를 함께 검증 — 36R 은 두 계좌가 **각자의 필수 시장 자료**로, 39R C1 은 국내 시장으로.
 *  · 한 계좌라도 그 달을 확정하지 못하면 그 달부터 기록하지 않는다(다른 계좌가 대신 검증하지 않는다).
 *  · 계좌별 달력 판정 결과를 그대로 남긴다(감사용).
 * @param {{accountDates: Record<string,string[]>, accounts:string[], calendar:object,
 *          calendarVersion?:string|null, anchorMonth?:string|null, after?:Record<string,string[]>,
 *          rules?:object}} input
 */
export function resolveAccountsMonthEnds({ accountDates = {}, accounts = [], calendar = null, calendarVersion = null, anchorMonth = null, after = {}, rules = MONTH_END_RULES }) {
  const perAccount = {};
  for (const acct of accounts) {
    const map = accountMarket(acct);
    const dates = accountDates[acct] || [];
    perAccount[acct] = {
      market: map.markets[0],
      markets: map.markets,
      label: map.label,
      timezone: map.timezone,
      priceSource: map.priceSource,
      ...resolveMonthEnds({
        dates,
        after: after[acct] ?? dates,
        anchorMonth,
        market: map.markets[0],
        calendar,
        calendarVersion,
        rules,
      }),
    };
  }
  const first = accounts[0];
  const base = perAccount[first];
  const observations = [];
  let pending = base?.pending ?? null;
  const blockedBy = [];
  for (const o of base?.observations ?? []) {
    let ok = true;
    for (const acct of accounts.slice(1)) {
      const other = perAccount[acct];
      const hit = (other?.observations ?? []).find((x) => x.month === o.month);
      if (!hit) {
        ok = false;
        const p = other?.pending && other.pending.month === o.month ? other.pending : null;
        blockedBy.push({
          month: o.month,
          account: acct,
          market: other?.market ?? null,
          reason: p?.reason ?? `${acct} 에서 ${o.month} 월말이 확정되지 않았다`,
          verification: p?.verification ?? null,
        });
        break;
      }
    }
    if (!ok) {
      pending = {
        month: o.month,
        market: base?.market ?? null,
        verified: false,
        verification: 'account_mismatch',
        blocked: false,
        reason: `${o.month} 계좌별 검증 불일치 — ${blockedBy.map((b) => `${b.account}(${b.market})`).join(', ')} 가 확정하지 못했다`,
        perAccount: Object.fromEntries(accounts.map((a) => [a, perAccount[a]?.pending ?? null])),
      };
      break;
    }
    observations.push(o);
  }
  const allPending = accounts.map((a) => perAccount[a]?.pending ?? null).filter(Boolean);
  return {
    observations,
    pending: pending ?? allPending[0] ?? null,
    perAccount,
    accounts,
    blockedBy,
    gaps: base?.gaps ?? [],
    calendarVersion,
    markets: [...new Set(accounts.flatMap((a) => perAccount[a]?.markets ?? []))],
    blocked: Boolean(allPending.some((p) => p.blocked)),
  };
}

/**
 * 이미 기록된 월과 지금 확인된 마지막 거래일이 어긋나는지 — 새 행을 만들지 않고 충돌로 보고한다.
 *  - 같은 원장에 같은 YYYY-MM 이 두 번 있으면 그것도 충돌이다.
 *  - 관측 번호가 달력 월 차이와 다르면(빠진 달 건너뛰기) 그것도 충돌이다.
 */
export function diagnoseRecordedMonths({ ledgerId, observations = [], resolved, anchorMonth = null }) {
  const conflicts = [];
  const verifiedByMonth = new Map((resolved?.observations || []).map((o) => [o.month, o]));
  const seen = new Map();
  for (const o of observations) {
    if (o?.held) continue;
    const mk = o.month ?? monthKeyOf(o.date);
    if (!mk) continue;
    if (seen.has(mk)) {
      conflicts.push({
        key: `${ledgerId}${MONTH_KEY_SEP}${mk}`,
        month: mk,
        recordedDate: seen.get(mk),
        verifiedDate: o.date,
        code: 'duplicate_month',
        message: `중복: ${ledgerId}/${mk} 이 이미 ${seen.get(mk)} 로 기록됐는데 ${o.date} 행이 또 있다 — 새 행을 만들지 않고 사람 검토로 넘긴다`,
      });
      continue;
    }
    seen.set(mk, o.date);
  }
  for (const [mk, date] of seen) {
    const v = verifiedByMonth.get(mk);
    if (!v) continue;
    if (v.date !== date) {
      conflicts.push({
        key: `${ledgerId}${MONTH_KEY_SEP}${mk}`,
        month: mk,
        recordedDate: date,
        verifiedDate: v.date,
        code: 'month_last_day_changed',
        message: `불일치: ${ledgerId}/${mk} 은 ${date} 로 기록됐는데 원천 마지막 거래일은 ${v.date} — 중복 기록·소급 수정 금지, 사람 검토 필요`,
      });
    }
  }
  /* O번호 = 앵커 월로부터 달력 월 차이 — 기록된 번호가 다르면 차단(건너뛰기·뒷달 확정 금지). */
  if (anchorMonth) {
    for (const [mk, date] of seen) {
      const rec = observations.find((o) => !o.held && (o.month ?? monthKeyOf(o.date)) === mk);
      const want = monthDiff(anchorMonth, mk);
      if (want == null) continue;
      if (rec && rec.observation != null && Number(rec.observation) !== want) {
        conflicts.push({
          key: `${ledgerId}${MONTH_KEY_SEP}${mk}`,
          month: mk,
          recordedDate: date,
          verifiedDate: verifiedByMonth.get(mk)?.date ?? null,
          code: 'observation_number_mismatch',
          message: `O번호 불일치: ${ledgerId}/${mk} 은 O${rec.observation} 로 기록됐는데 앵커(${anchorMonth}) 기준 달력 월 차이는 O${want} — 빠진 달을 건너뛴 기록은 인정하지 않는다`,
        });
      }
    }
  }
  return conflicts;
}

/**
 * 관측 목록에 O번호를 **달력 월 차이**로 부여한다(원장이 직접 번호를 계산할 때).
 *  · 번호가 0부터 1씩 이어지지 않으면 gaps 로 보고한다(확정 금지).
 */
export function assignObservationNumbers(observations = [], { anchorMonth = null } = {}) {
  if (!anchorMonth) return { observations, gaps: [] };
  const out = observations.map((o) => {
    const mk = o.month ?? monthKeyOf(o.date);
    return { ...o, month: mk, observation: monthDiff(anchorMonth, mk) };
  });
  const sorted = out.filter((o) => !o.held).slice().sort((a, b) => (a.month < b.month ? -1 : 1));
  const gaps = [];
  sorted.forEach((o, i) => {
    if (o.observation !== i) gaps.push({ index: i, month: o.month, observation: o.observation });
  });
  return { observations: out, gaps };
}

/** 'YYYY-MM' 목록이 앵커부터 1개월 간격으로 이어지는지. */
export function isContiguousFrom(anchorMonth, months = []) {
  return months.every((m, i) => monthDiff(anchorMonth, m) === i);
}

export { monthIndex };

/** O0 를 가장 일찍 봉인할 수 있는 시각 — 두 시장의 앵커 세션이 닫히고 그다음 자동 수집(22:00 UTC)이 끝난 뒤. */
export function sealEarliest({ calendar, calendarVersion = null, anchorMonth = '2026-12' } = {}) {
  const us = calendar ? expectedLastSession({ market: 'XNYS', monthKey: anchorMonth, calendar, calendarVersion }).date : null;
  const kr = calendar ? expectedLastSession({ market: 'XKRX', monthKey: anchorMonth, calendar, calendarVersion }).date : null;
  if (!us || !kr) return { usDate: us, krDate: kr, collectAt: null, text: '거래소 달력을 읽을 수 없어 계산하지 못했다' };
  const last = us > kr ? us : kr;
  /* 뉴욕 정규장은 21:00 UTC(겨울) 이전에 닫히고 자동 수집은 22:00 UTC 다. KST 로는 다음 날 07:00. */
  const collectAt = new Date(`${last}T22:00:00Z`);
  const kst = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'short' }).format(collectAt);
  return { usDate: us, krDate: kr, collectAt: collectAt.toISOString(), text: `${kst} KST 자동 수집이 끝난 뒤(미국 ${us}·한국 ${kr} 종가가 모두 들어온 뒤)` };
}
