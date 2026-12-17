/**
 * tools/lib/month-end.mjs — '완료된 월말' 판정(40R 합의 B-1 ①).
 *
 * 왜 필요한가
 *  - 예전 규칙은 "그 달 다음 달 데이터가 있으면 그 달의 마지막 거래일"로 관측을 기록했다.
 *    12/30 자료와 1/4 자료가 먼저 들어오고 12/31 이 늦게 오면, 12/30 을 12월 마지막 거래일로
 *    확정해 O0(앵커)를 잘못 만들고, 12/31 이 도착하면 같은 달이 한 번 더 기록될 수 있었다.
 *  - 그래서 **원천의 마지막 거래일이 확인되기 전에는 pending** 으로 두고 아무것도 기록하지 않는다.
 *    원장 키는 날짜가 아니라 `원장ID/YYYY-MM` 이며, 이미 기록된 월과 확인된 마지막 거래일이
 *    다르면 새 행을 만들지 않고 충돌로 잡아 사람 검토로 넘긴다(중복·소급 수정 금지).
 *
 * 판정 규칙(사전 고정)
 *  ① 그 달의 마지막 관측일이 달력상 마지막 평일(월~금)과 같으면 `exact` 로 확정.
 *  ② 아니면(휴장) 그 달 마지막 관측일 이후 남은 평일이 3거래일 이하이고,
 *     다음 달 데이터가 3거래일 이상 쌓였을 때만 `holiday_grace` 로 확정(관측일은 실제 마지막 거래일).
 *  ③ 그 밖에는 pending — 관측을 기록하지 않는다(원천 지연·부분월·결측).
 *  거래소 휴장표를 코드에 넣지 않고 '원천이 스스로 보여 준 거래일'만 근거로 삼는다.
 */

export const MONTH_KEY_SEP = '/';

export const MONTH_END_RULES = {
  /* 다음 달 데이터가 이만큼(거래일) 쌓여야 '그 달이 끝났다'는 근거로 인정한다. */
  nextMonthConfirmTradingDays: 3,
  /* 달력상 마지막 평일 대비 이만큼(평일)까지만 이른 거래일을 휴장으로 인정한다. */
  maxBusinessDaysShort: 3,
  note: '거래소 휴장표를 쓰지 않는다 — 원천(backtest.json)이 보여 준 거래일만으로 판정한다. 부분월·지연은 pending.',
};

export function monthKeyOf(dateStr) {
  return String(dateStr ?? '').slice(0, 7);
}

const isWeekend = (d) => d.getUTCDay() === 0 || d.getUTCDay() === 6;

/** 달력상 그 달의 마지막 평일(월~금) — 상한선으로만 쓴다. */
export function lastWeekdayOfMonth(monthKey) {
  const [y, m] = String(monthKey).split('-').map(Number);
  let d = new Date(Date.UTC(y, m, 0)); // 그 달 마지막 날
  while (isWeekend(d)) d = new Date(d.getTime() - 86400000);
  return d.toISOString().slice(0, 10);
}

/** a 다음날부터 b 까지의 평일 수(둘 다 포함 경계: a < day <= b). */
export function businessDaysBetween(a, b) {
  if (!a || !b) return 0;
  let n = 0;
  for (let d = new Date(`${a}T00:00:00Z`); d <= new Date(`${b}T00:00:00Z`); d = new Date(d.getTime() + 86400000)) {
    if (d.toISOString().slice(0, 10) > a && !isWeekend(d)) n += 1;
  }
  return n;
}

function nextMonthKey(monthKey) {
  const [y, m] = String(monthKey).split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/**
 * 한 달의 완료 판정.
 * @param {{monthKey:string, lastDate:string, dates:string[], rules?:object}} input
 * @returns {{month:string, date:string|null, verification:'exact'|'holiday_grace'|null, verified:boolean,
 *            expectedLastWeekday:string, observedLastDate:string, businessDaysShort:number,
 *            nextMonthTradingDays:number, reason:string}}
 */
export function verifyMonthEnd({ monthKey, lastDate, dates, rules = MONTH_END_RULES }) {
  const expectedLastWeekday = lastWeekdayOfMonth(monthKey);
  const nextKey = nextMonthKey(monthKey);
  const nextMonthTradingDays = (dates || []).filter((d) => monthKeyOf(d) === nextKey).length;
  const base = {
    month: monthKey,
    date: lastDate ?? null,
    expectedLastWeekday,
    observedLastDate: lastDate ?? null,
    businessDaysShort: 0,
    nextMonthTradingDays,
  };
  if (!lastDate) {
    return { ...base, verified: false, verification: null, reason: `${monthKey} 관측일 없음` };
  }
  if (lastDate === expectedLastWeekday) {
    return { ...base, verified: true, verification: 'exact', reason: `${lastDate} = 달력상 마지막 평일` };
  }
  const short = businessDaysBetween(lastDate, expectedLastWeekday);
  if (short > 0 && short <= rules.maxBusinessDaysShort && nextMonthTradingDays >= rules.nextMonthConfirmTradingDays) {
    return {
      ...base,
      businessDaysShort: short,
      verified: true,
      verification: 'holiday_grace',
      reason: `${lastDate} 는 마지막 평일(${expectedLastWeekday})보다 ${short}거래일 이르지만 다음 달 ${nextMonthTradingDays}거래일이 확인돼 휴장으로 본다`,
    };
  }
  return {
    ...base,
    businessDaysShort: short,
    verified: false,
    verification: null,
    reason: `${monthKey} 마지막 거래일 미확인 — 마지막 관측 ${lastDate}, 달력상 마지막 평일 ${expectedLastWeekday}, 다음 달 ${nextMonthTradingDays}거래일(원천 지연·부분월 가능)`,
  };
}

/**
 * 데이터 달력 → 확정된 월말 관측 목록 + 대기 중인 달.
 *  - 관측 번호(O0, O1, …)는 확정된 월말의 순서다. 확정되지 않은 달이 나오면 거기서 멈춘다
 *    (뒤 달을 앞질러 기록해 번호가 비는 일을 막는다).
 * @param {{dates:string[], after?:string[], anchorMonth?:string, rules?:object}} input
 */
export function resolveMonthEnds({ dates = [], after = null, anchorMonth = null, rules = MONTH_END_RULES }) {
  const list = (after ?? dates).slice().sort();
  const lastByMonth = new Map();
  for (const d of list) lastByMonth.set(monthKeyOf(d), d);
  const months = [...lastByMonth.keys()].sort();
  const observations = [];
  let pending = null;
  for (let i = 0; i < months.length; i += 1) {
    const mk = months[i];
    const isLastMonth = i === months.length - 1;
    /* 마지막 달은 아직 진행 중일 수 있으므로 판정 대상이 아니다(다음 달이 없으면 완료 근거 없음). */
    if (isLastMonth) break;
    const v = verifyMonthEnd({ monthKey: mk, lastDate: lastByMonth.get(mk), dates: list, rules });
    if (!v.verified) {
      pending = { ...v, reason: v.reason };
      break;
    }
    observations.push({
      month: mk,
      date: v.date,
      verification: v.verification,
      isAnchor: anchorMonth ? mk === anchorMonth : false,
      expectedLastWeekday: v.expectedLastWeekday,
      nextMonthTradingDays: v.nextMonthTradingDays,
    });
  }
  return { observations, pending, months, lastByMonth };
}

/**
 * 이미 기록된 월과 지금 확인된 마지막 거래일이 어긋나는지 — 새 행을 만들지 않고 충돌로 보고한다.
 *  - 같은 원장에 같은 YYYY-MM 이 두 번 있으면 그것도 충돌이다.
 */
export function diagnoseRecordedMonths({ ledgerId, observations = [], resolved }) {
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
  return conflicts;
}
