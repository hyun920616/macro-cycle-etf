/**
 * tests/market-calendar-fixture.mjs — 테스트용 합성 데이터가 '거래일'만 만들도록 돕는다.
 *
 * 왜 필요한가
 *  - 로드맵 90 0단계부터 월말 판정이 **거래소 공식 달력**(data/market-calendars.json)을 근거로 한다.
 *    합성 데이터가 주말만 빼고 만들면, 달력상 휴장일(예: 2026-12-25·12-31 XKRX)이 원천에 섞여
 *    '달력·원천 불일치'로 차단된다. 실제 원천에는 휴장일 봉이 없으므로 합성 데이터도 그렇게 만든다.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const CAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'market-calendars.json'), 'utf8'));

const holidaySet = (market, year) => {
  const ys = CAL.exchanges?.[market]?.years?.[year];
  return new Set((ys?.holidays || []).map((h) => (typeof h === 'string' ? h : h.date)));
};

/** 그 날짜가 그 시장의 세션인가 — 달력이 없으면 평일만 본다(테스트 편의). */
export function isSession(market, iso) {
  const d = new Date(`${iso}T00:00:00Z`).getUTCDay();
  if (d === 0 || d === 6) return false;
  const year = iso.slice(0, 4);
  const ys = CAL.exchanges?.[market]?.years?.[year];
  if (!ys) return true; // 달력 미공표 연도는 평일로 둔다(그 달은 pending 이 되는 것이 정상)
  if (ys.complete !== true) return true;
  return !holidaySet(market, year).has(iso);
}

/** 계좌 → 필수 시장(테스트 기본값). */
export const ACCOUNT_MARKET = { 'us-direct': 'XNYS', 'us-isa': 'XNYS', 'kospi-isa': 'XKRX' };

export function accountIsSession(account, iso) {
  return isSession(ACCOUNT_MARKET[account] ?? 'XNYS', iso);
}

export function calendar() {
  return CAL;
}

/**
 * 테스트 전용 달력 — 저장소 달력에 합성 데이터가 가는 연도(2027·2028 XKRX)의 커버리지만 켠다.
 *  · 휴장일 목록은 비어 있다(합성 데이터는 주말만 빼고 만든다). **실제 달력이 아니다.**
 */
export function testCalendar() {
  const cal = JSON.parse(JSON.stringify(CAL));
  /* 테스트용으로 연도를 덧붙이므로 버전 해시는 무효다 — 해시 검사 대상에서 뺀다(실제 달력은 테스트가 고정). */
  delete cal.versionHash;
  cal.version = `${cal.version}-test`;
  for (const y of ['2027', '2028']) {
    if (cal.exchanges?.XKRX?.years && !cal.exchanges.XKRX.years[y]?.complete) {
      cal.exchanges.XKRX.years[y] = {
        complete: true,
        holidays: [],
        note: '테스트 전용 — 합성 데이터에 맞춘 빈 휴장일 목록(실제 달력 아님)',
      };
    }
  }
  return cal;
}

/** 그 시장의 그 달 마지막 세션(달력에 없으면 null). */
export function lastSessionOf(market, monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let last = null;
  for (let d = 1; d <= days; d += 1) {
    const iso = `${monthKey}-${String(d).padStart(2, '0')}`;
    if (isSession(market, iso)) last = iso;
  }
  return last;
}
