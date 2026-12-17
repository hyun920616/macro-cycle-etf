/**
 * tools/lib/market-calendar.mjs — 거래소 공식 달력(버전)·계좌→필수 시장 매핑 (로드맵 90 0단계 P0).
 *
 * 왜 필요한가
 *  - 40R 까지는 '원천이 스스로 보여 준 거래일'만으로 월말을 판정했다. 그 방식은 다음 달 자료가
 *    조금 쌓이면 휴장을 **추정**했다(예: 12/30 이 마지막 관측, 다음 달 3거래일 → 12/31 휴장으로 단정).
 *    실제로는 원천이 12/31 을 그냥 늦게 줄 수도 있어 O0 가 틀어질 수 있고, 반대로 거래소 휴장일을
 *    다음 달 자료 유입만으로 단정하는 것도 근거가 아니다.
 *  - 그래서 **거래소가 공표한 달력**(버전 있는 목록)을 유일한 근거로 삼는다. 달력이 없거나 모호하면
 *    기록하지 않고 대기한다(pending). '다음 달 데이터 N일'로 휴장을 추정하지 않는다.
 *
 * 계좌 → 필수 시장·가격 원천·시간대 (지시서 0단계 '월말' 항목)
 *  - us-direct : XNYS(미국 주식시장 종가, America/New_York) — data/backtest.json 의 자기 dates/prices
 *  - us-isa    : XNYS(같은 미국 시장 종가) + 원/달러 환산(FRED DEXKOUS = 뉴욕 연준 영업일 고시)
 *  - kospi-isa : XKRX(한국거래소 유가증권시장, Asia/Seoul) — 국내 시장을 **따로** 검증한다
 *  36R 두 계좌는 각 계좌의 자기 달력 자료로, 39R C1 은 국내 시장으로 각각 검증한다(한 계좌·한 시장이
 *  다른 계좌를 대신 검증하지 않는다).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const ROOT = path.resolve(import.meta.dirname, '..', '..');
export const CALENDAR_FILE = 'data/market-calendars.json';

/** 계좌 → 필수 시장·가격 원천·시간대·세션 마감. */
export const ACCOUNT_MARKETS = {
  'us-direct': {
    account: 'us-direct',
    label: '36R 미국 직투(USD)',
    markets: ['XNYS'],
    timezone: 'America/New_York',
    sessionCloseLocal: '16:00',
    priceSource: 'data/backtest.json accounts.us-direct.dates (Yahoo 수정종가 · 배당 재투자)',
    conversion: null,
  },
  'us-isa': {
    account: 'us-isa',
    label: '36R 미국 ISA(KRW)',
    markets: ['XNYS'],
    timezone: 'America/New_York',
    sessionCloseLocal: '16:00',
    priceSource: 'data/backtest.json accounts.us-isa.dates (Yahoo 수정종가 · 배당 재투자)',
    conversion: {
      quote: 'USD/KRW',
      source: 'FRED DEXKOUS (뉴욕 연준 영업일 고시)',
      calendarBasis: 'XNYS',
    },
  },
  'kospi-isa': {
    account: 'kospi-isa',
    label: '39R 한국 ISA C1',
    markets: ['XKRX'],
    timezone: 'Asia/Seoul',
    sessionCloseLocal: '15:30',
    priceSource: 'data/backtest.json accounts.kospi-isa.dates (Yahoo 수정종가 · 배당 재투자)',
    conversion: null,
  },
};

export function accountMarket(account) {
  const m = ACCOUNT_MARKETS[account];
  if (!m) throw new Error(`계좌→필수 시장 매핑 없음: ${account} (lib/market-calendar.mjs ACCOUNT_MARKETS)`);
  return m;
}

/** 원장이 요구하는 필수 시장(계좌별). */
export function requiredMarkets(accounts) {
  const out = [];
  for (const a of accounts) {
    for (const mk of accountMarket(a).markets) {
      if (!out.includes(mk)) out.push(mk);
    }
  }
  return out;
}

const isWeekend = (d) => d.getUTCDay() === 0 || d.getUTCDay() === 6;

/** 달력상 그 달의 마지막 평일(월~금) — 상한선으로만 쓴다. */
export function lastWeekdayOfMonth(monthKey) {
  const [y, m] = String(monthKey).split('-').map(Number);
  let d = new Date(Date.UTC(y, m, 0));
  while (isWeekend(d)) d = new Date(d.getTime() - 86400000);
  return d.toISOString().slice(0, 10);
}

export function isWeekendDate(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  return isWeekend(d);
}

/** a 다음날부터 b 까지의 평일 수(a < day <= b). */
export function businessDaysBetween(a, b) {
  if (!a || !b) return 0;
  let n = 0;
  for (let d = new Date(`${a}T00:00:00Z`); d <= new Date(`${b}T00:00:00Z`); d = new Date(d.getTime() + 86400000)) {
    const iso = d.toISOString().slice(0, 10);
    if (iso > a && !isWeekend(d)) n += 1;
  }
  return n;
}

/** 'YYYY-MM' → 달력 월 수(연*12+월) — 개월 차이 계산용. */
export function monthIndex(monthKey) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(monthKey ?? ''));
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  return y * 12 + (mo - 1);
}

/** b - a 개월(달력 월 차이). 형식이 틀리면 null. */
export function monthDiff(a, b) {
  const ia = monthIndex(a);
  const ib = monthIndex(b);
  if (ia == null || ib == null) return null;
  return ib - ia;
}

export function isValidMonthKey(monthKey) {
  return monthIndex(monthKey) != null;
}

export function nextMonthKey(monthKey) {
  const [y, m] = String(monthKey).split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/**
 * 달력 로드. `calendar` 를 직접 주면 그것을 쓴다(테스트·검수용).
 * 반환: { calendar, version, sha256, file, error }
 */
export function loadCalendar({ root = ROOT, file = CALENDAR_FILE, calendar = null } = {}) {
  if (calendar) {
    return { calendar, version: calendar.version ?? null, sha256: null, file: null, error: null };
  }
  const p = path.join(root, file);
  if (!fs.existsSync(p)) {
    return { calendar: null, version: null, sha256: null, file, error: `거래소 달력 파일 없음: ${file}` };
  }
  const raw = fs.readFileSync(p);
  let parsed;
  try {
    parsed = JSON.parse(raw.toString('utf8'));
  } catch (e) {
    return { calendar: null, version: null, sha256: null, file, error: `거래소 달력 파일 형식 오류: ${e.message}` };
  }
  const want = parsed.versionHash ?? null;
  const got = tableHash(parsed);
  return {
    calendar: parsed,
    version: parsed.version ?? null,
    sha256: crypto.createHash('sha256').update(raw).digest('hex'),
    tableHash: got,
    integrity: want ? (want === got ? 'ok' : 'mismatch') : 'unhashed',
    file,
    error: null,
  };
}

/** 그 해 목록 상태 — { covered, complete, holidays:Set, reason } */
export function yearStatus({ market, monthKey, calendar }) {
  const year = String(monthKey ?? '').slice(0, 4);
  const ex = calendar?.exchanges?.[market];
  if (!calendar) return { covered: false, complete: false, holidays: new Set(), reason: '거래소 달력 없음' };
  if (!ex) return { covered: false, complete: false, holidays: new Set(), reason: `달력에 시장 없음: ${market}` };
  const y = ex.years?.[year];
  if (!y) {
    return { covered: false, complete: false, holidays: new Set(), reason: `${market} ${year}년 휴장일이 달력에 없다(미공표·미확인) — 대기` };
  }
  const holidays = new Set((y.holidays || []).map((h) => (typeof h === 'string' ? h : h.date)));
  if (y.complete !== true) {
    return { covered: true, complete: false, holidays, reason: `${market} ${year}년 휴장일 목록이 '불완전'으로 표시됨 — 대기` };
  }
  return { covered: true, complete: true, holidays, reason: null };
}

/** 그 달의 모든 세션(평일 − 휴장일). 목록이 없으면 null. */
export function sessionsOfMonth({ market, monthKey, calendar }) {
  const st = yearStatus({ market, monthKey, calendar });
  if (!st.complete) return null;
  const [y, m] = String(monthKey).split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const out = [];
  for (let d = 1; d <= days; d += 1) {
    const iso = `${monthKey}-${String(d).padStart(2, '0')}`;
    if (isWeekendDate(iso)) continue;
    if (st.holidays.has(iso)) continue;
    out.push(iso);
  }
  return out;
}

/**
 * 달력이 말하는 그 달의 '예상 마지막 세션'.
 * @returns {{market, month, status:'ok'|'not_published'|'unknown_market'|'no_calendar',
 *            date:string|null, lastWeekday:string, calendarVersion:string|null, reason:string|null}}
 */
export function expectedLastSession({ market, monthKey, calendar, calendarVersion = null }) {
  const lastWeekday = lastWeekdayOfMonth(monthKey);
  const base = { market, month: monthKey, lastWeekday, date: null, calendarVersion, reason: null };
  if (!isValidMonthKey(monthKey)) {
    return { ...base, status: 'not_published', reason: `월 키 형식 오류: ${monthKey}` };
  }
  if (!calendar) return { ...base, status: 'no_calendar', reason: '거래소 달력 없음' };
  if (!calendar.exchanges?.[market]) return { ...base, status: 'unknown_market', reason: `달력에 시장 없음: ${market}` };
  const sessions = sessionsOfMonth({ market, monthKey, calendar });
  if (!sessions) {
    const st = yearStatus({ market, monthKey, calendar });
    return { ...base, status: 'not_published', reason: st.reason };
  }
  if (!sessions.length) return { ...base, status: 'not_published', reason: `${market} ${monthKey} 세션이 달력에 없다` };
  return { ...base, status: 'ok', date: sessions[sessions.length - 1] };
}

/** 키 순서에 흔들리지 않는 직렬화(해시용). */
export function stableStringify(value) {
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.keys(v).sort().map((k) => [k, walk(v[k])]));
    }
    return v;
  };
  return JSON.stringify(walk(value));
}

/**
 * '연도별 공식 휴장일 정적 테이블'의 버전 해시 — `data/market-calendars.json` 의 `versionHash`.
 *  테이블(version + exchanges)을 고치면 이 값도 함께 갱신해야 하며, 테스트가 이 값을 고정해
 *  조용한 수정을 잡는다(출처·버전 해시 포함 요구).
 */
export function tableHash(calendar) {
  if (!calendar) return null;
  return crypto.createHash('sha256').update(stableStringify({ version: calendar.version, exchanges: calendar.exchanges })).digest('hex');
}

/** 보관용 달력 스탬프 — 원장·상태 파일에 남겨 나중에 '어떤 달력으로 판정했는지' 확인할 수 있게. */
export function calendarStamp(calendar, { file = CALENDAR_FILE, sha256 = null, tableHash: hash = null, integrity = null } = {}) {
  if (!calendar) return { file, version: null, sha256, available: false };
  return {
    file,
    version: calendar.version ?? null,
    sha256,
    versionHash: hash ?? calendar.versionHash ?? null,
    integrity,
    available: true,
    markets: Object.keys(calendar.exchanges || {}),
    note: '거래소 공식 달력 버전. 이 버전으로 계산한 예상 마지막 세션과 원천 마지막 관측일이 같을 때만 월말을 확정한다.',
  };
}
