/**
 * tools/lib/backtest-guard.mjs — 수집 안전장치의 순수 함수 모음.
 *
 *  A) 확정 종가 가드: 장 마감 전에 받은 당일 봉(미완성 봉)은 버리고 직전 확정 종가까지만 쓴다.
 *     - 한국: 15:30 마감(KST) + 15분 정산 여유, 미국: 16:00 마감(현지) + 15분.
 *     - 서버 시각이 아니라 '그 시장의 현지 시각'으로 판단한다(한국 장중 11:12에 돌려도 안전).
 *  B) 원자적 교체: 임시 파일에 먼저 쓰고, 구조 검증(날짜 단조 증가·NaN/무한값 없음·마지막 확정일 유효)을
 *     통과할 때만 data/backtest.json 을 바꾼다. 실패하면 기존 파일과 builtAt 을 그대로 둔다.
 *
 * 여기 있는 함수는 네트워크·파일 상태와 무관하게 값만 받아 값만 돌려준다(테스트로 고정하기 쉽게).
 */
import fs from 'node:fs';

/** 시장별 마감 시각(현지 분 단위)과 정산 여유. FX 봉은 런던 거래일 기준이라 런던 하루가 끝나야(23:59 + 15분) 확정된다. */
export const MARKET_CLOSE = { KR: 15 * 60 + 30, US: 16 * 60, FX: 23 * 60 + 59 };
export const SETTLE_BUFFER_MIN = 15;
const MARKET_TZ = { KR: 'Asia/Seoul', US: 'America/New_York', FX: 'Europe/London' };

/** 심볼 시장의 기본 거래소 시간대 — Yahoo 응답 meta.exchangeTimezoneName 이 없을 때만 쓰는 기본값. */
export function marketTimezone(symbol) {
  return MARKET_TZ[marketOfSymbol(symbol)] || 'UTC';
}

/** Yahoo 봉 시각(초)을 거래소 현지 날짜(YYYY-MM-DD)로 바꾼다.
 *  KRW=X 일봉은 런던 자정 기준이라 영국 서머타임에는 전날 23:00 UTC 다 — UTC 로 자르면 하루 앞 날짜가 찍혀
 *  정상 환율이 '낡음'으로 보이고 미국 직투가 주말 내내 가려졌다(2027-01-02 P1).
 *  응답이 준 exchangeTimezoneName 을 그대로 쓰고, 없을 때만 시장 기본값으로 계산한다. */
export function barDateOfTimestamp(timestampSec, timezone) {
  const t = Number(timestampSec);
  if (!Number.isFinite(t)) return null;
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: timezone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' });
  return fmt.format(new Date(t * 1000));
}

/** 심볼 → 시장. 한국 상장(.KS/.KQ)과 코스피 지수만 KR, 환율은 FX(UTC), 나머지 미국 ETF 는 US. */
export function marketOfSymbol(symbol) {
  const s = String(symbol || '');
  if (/=X$/.test(s)) return 'FX';
  if (/\.(KS|KQ)$/i.test(s)) return 'KR';
  if (/^\^KS/.test(s) || /^\^KQ/.test(s)) return 'KR';
  return 'US';
}

/** 그 시장의 현지 날짜(YYYY-MM-DD)와 분 단위 시각. */
export function localMarketClock(now, market) {
  const tz = MARKET_TZ[market] || MARKET_TZ.US;
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const p = {};
  for (const part of fmt.formatToParts(new Date(now))) p[part.type] = part.value;
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

/**
 * 봉 날짜가 '확정'되었는가.
 *  - 지난 날짜의 봉 → 확정
 *  - 오늘 날짜의 봉 → 그 시장이 마감+정산 여유를 지났을 때만 확정
 *  - 미래 날짜의 봉 → 확정 아님(버린다)
 */
export function isBarConfirmed(date, { market = 'US', now = new Date() } = {}) {
  const d = String(date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const clock = localMarketClock(now, market);
  if (d < clock.date) return true;
  if (d > clock.date) return false;
  return clock.minutes >= MARKET_CLOSE[market] + SETTLE_BUFFER_MIN;
}

/** 확정된 봉만 남긴다. rows: [{d, c}]. 버린 봉은 이유와 함께 돌려준다. */
export function confirmedRows(rows, { market = 'US', now = new Date() } = {}) {
  const clock = localMarketClock(now, market);
  const out = [];
  const dropped = [];
  for (const r of rows || []) {
    const d = String((r && r.d) || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
      dropped.push({ date: d, reason: 'bad-date' });
      continue;
    }
    if (d > clock.date) {
      dropped.push({ date: d, reason: 'future-bar' });
      continue;
    }
    if (d === clock.date && clock.minutes < MARKET_CLOSE[market] + SETTLE_BUFFER_MIN) {
      dropped.push({ date: d, reason: 'market-open' });
      continue;
    }
    out.push(r);
  }
  return { rows: out, dropped };
}

/**
 * C) 마지막 봉의 '종가 누락' 보정.
 *
 *  2026-12-16 확인 — Yahoo chart API 가 **마지막 거래일 봉**에 시가·고가·저가·거래량은 그대로 주면서
 *  close·adjclose 만 null 로 내려 주는 일이 있다(SPY·VOO·GLD·IEF·SHY·XLU·SGOV 전부 2026-12-15 봉).
 *  그 봉을 그냥 버리면 마지막 확정일이 하루 뒤로 밀려 regressionErrors 의 '뒤로 갔다' 에 걸리고,
 *  자동 갱신이 그날 내내 멈춘다(12-16 17:19 실행이 이 이유로 실패).
 *
 *  그래서 아래 조건을 **모두** 만족할 때만 그 봉의 종가를 같은 응답의 meta.regularMarketPrice 로 채운다.
 *   - 그 봉이 시리즈의 마지막 봉이고 날짜 형식이 맞다
 *   - regularMarketTime 의 '그 시장 현지 날짜'가 그 봉의 날짜와 같다(다른 세션 가격을 끌어오지 않는다)
 *   - regularMarketPrice 가 그 봉의 저가~고가 안에 있다(단위·통화가 어긋나지 않았다는 확인)
 *   - 그 봉의 거래량이 0보다 크다(실제로 거래된 봉이다)
 *  하나라도 어긋나면 null 을 돌려준다 — 그때는 예전처럼 봉을 버린다(추측으로 채우지 않는다).
 *
 *  lastBar: { date, adj, quoteClose, low, high, volume, regularMarketPrice, regularMarketTime }
 *  반환: { date, price, source } | null
 */
export function repairTrailingBar(lastBar, { market = 'US', now = new Date() } = {}) {
  if (!lastBar || typeof lastBar !== 'object') return null;
  const date = String(lastBar.date || '');
  if (!DATE_RE.test(date)) return null;
  /* 그 봉 자체에 쓸 만한 종가가 있으면 그것을 쓴다(조회값 우선). */
  for (const [source, v] of [['adj', lastBar.adj], ['close', lastBar.quoteClose]]) {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return { date, price: n, source };
  }
  const price = Number(lastBar.regularMarketPrice);
  if (!(Number.isFinite(price) && price > 0)) return null;
  const stamp = lastBar.regularMarketTime == null ? null : new Date(Number(lastBar.regularMarketTime) * 1000);
  if (!stamp || Number.isNaN(stamp.getTime())) return null;
  if (localMarketClock(stamp, market).date !== date) return null;
  const low = Number(lastBar.low);
  const high = Number(lastBar.high);
  const volume = Number(lastBar.volume);
  if (!(Number.isFinite(low) && Number.isFinite(high) && low > 0 && high >= low)) return null;
  /* 저가·고가는 소수점 아래를 그대로 주는데 regularMarketPrice 는 센트로 반올림돼 온다(예: SGOV 100.57 vs high 100.56999…).
     센트 이하 오차만 받아 준다 — 다른 세션 가격이면 이 폭에 들어올 수 없다. */
  const tol = Math.max(0.005, price * 1e-4);
  if (!(price >= low - tol && price <= high + tol)) return null;
  if (!(Number.isFinite(volume) && volume > 0)) return null;
  return { date, price, source: 'regularMarketPrice' };
}

/** 마지막 확정 봉 날짜(없으면 null). */
export function lastConfirmedDate(rows, opts) {
  const { rows: kept } = confirmedRows(rows, opts);
  return kept.length ? String(kept[kept.length - 1].d) : null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;

/**
 * data/backtest.json 구조 검증. 오류 문구 배열을 돌려준다(빈 배열 = 통과).
 *  - 날짜가 엄격히 단조 증가(중복·역행 금지)
 *  - 가격 배열 길이 일치, 모든 값이 유한한 양수(NaN·Infinity·0·음수 금지)
 *  - start/end 가 실제 첫·마지막 날짜와 일치
 *  - 마지막 봉이 '확정'이고, 그 시장의 오늘 기준 maxStaleDays 이내
 */
export function validateBacktest(data, { now = new Date(), maxStaleDays = 7 } = {}) {
  const errors = [];
  if (!data || typeof data !== 'object') return ['데이터가 객체가 아니다'];
  const builtAt = data.meta && data.meta.builtAt;
  if (!builtAt || Number.isNaN(Date.parse(builtAt))) errors.push(`meta.builtAt 이 ISO 시각이 아니다: ${builtAt}`);
  const accounts = data.accounts || {};
  const ids = Object.keys(accounts);
  if (!ids.length) errors.push('계좌가 하나도 없다');

  for (const id of ids) {
    const a = accounts[id] || {};
    const market = a.market || (id.startsWith('us') ? 'US' : 'KR');
    const dates = Array.isArray(a.dates) ? a.dates : [];
    if (!dates.length) {
      errors.push(`${id}: dates 가 비었다`);
      continue;
    }
    for (let i = 0; i < dates.length; i += 1) {
      const d = dates[i];
      if (!DATE_RE.test(String(d))) {
        errors.push(`${id}: 날짜 형식 오류 ${i} ${d}`);
        break;
      }
      if (i > 0 && !(String(d) > String(dates[i - 1]))) {
        errors.push(`${id}: 날짜가 단조 증가하지 않는다 (${dates[i - 1]} → ${d})`);
        break;
      }
    }
    const end = dates[dates.length - 1];
    if (a.start !== dates[0]) errors.push(`${id}: start ${a.start} ≠ 첫 날짜 ${dates[0]}`);
    if (a.end !== end) errors.push(`${id}: end ${a.end} ≠ 마지막 날짜 ${end}`);

    if (!isBarConfirmed(end, { market, now })) {
      errors.push(`${id}: 마지막 봉 ${end} 이 아직 확정 전이다(${market})`);
    } else {
      const clock = localMarketClock(now, market);
      const age = (Date.parse(`${clock.date}T00:00:00Z`) - Date.parse(`${end}T00:00:00Z`)) / DAY_MS;
      if (age > maxStaleDays) errors.push(`${id}: 마지막 확정일 ${end} 이 ${age.toFixed(0)}일 전이다(허용 ${maxStaleDays}일)`);
    }

    const prices = a.prices || {};
    const keys = Object.keys(prices);
    if (!keys.length) errors.push(`${id}: prices 가 비었다`);
    for (const k of keys) {
      const arr = prices[k];
      if (!Array.isArray(arr)) {
        errors.push(`${id}/${k}: 배열이 아니다`);
        continue;
      }
      if (arr.length !== dates.length) {
        errors.push(`${id}/${k}: 길이 ${arr.length} ≠ ${dates.length}`);
        continue;
      }
      for (let i = 0; i < arr.length; i += 1) {
        const v = arr[i];
        if (typeof v !== 'number' || !Number.isFinite(v) || !(v > 0)) {
          errors.push(`${id}/${k}: ${dates[i]} 값이 유한한 양수가 아니다 (${v})`);
          break;
        }
      }
    }
    /* 환율 — 있으면 주가 날짜와 길이가 같고, 모든 값이 유한한 양수여야 한다(0·음수·문자열·NaN 금지, 2027-01-02 P1). */
    if (a.fx !== undefined) {
      if (!Array.isArray(a.fx) || a.fx.length !== dates.length) errors.push(`${id}: fx 길이가 dates 와 다르다`);
      else {
        for (let i = 0; i < a.fx.length; i += 1) {
          const v = a.fx[i];
          if (typeof v !== 'number' || !Number.isFinite(v) || !(v > 0)) {
            errors.push(`${id}: fx[${i}] 값이 유한한 양수가 아니다 (${v})`);
            break;
          }
        }
      }
      if (a.fxDates !== undefined) {
        if (!Array.isArray(a.fxDates) || a.fxDates.length !== dates.length) {
          errors.push(`${id}: fxDates 길이가 dates 와 다르다`);
        } else {
          for (let i = 0; i < dates.length; i += 1) {
            const fd = a.fxDates[i];
            if (fd == null) continue;
            if (!DATE_RE.test(String(fd)) || String(fd) > dates[i]) {
              errors.push(`${id}: fxDates[${i}] ${fd} 가 주가 날짜 ${dates[i]} 보다 뒤거나 날짜 형식이 아니다`);
              break;
            }
          }
        }
      }
    }
  }
  return errors;
}

/**
 * B-2) 직전 파일 대비 마지막 확정일이 뒤로 가지 않았는지.
 * 예외: 직전 파일의 마지막 봉 자체가 미확정 봉이면(이번 가드로 버리는 것이 맞다) 역행을 허용한다.
 */
export function regressionErrors(data, prev, { now = new Date() } = {}) {
  if (!prev || !prev.accounts) return [];
  const errors = [];
  for (const [id, a] of Object.entries(data.accounts || {})) {
    const p = prev.accounts[id];
    if (!p || !p.end) continue;
    const market = a.market || (id.startsWith('us') ? 'US' : 'KR');
    if (String(a.end) < String(p.end)) {
      const prevConfirmed = isBarConfirmed(p.end, { market, now });
      if (prevConfirmed) errors.push(`${id}: 마지막 확정일이 ${p.end} → ${a.end} 로 뒤로 갔다`);
    }
  }
  return errors;
}

/**
 * B) 원자적 교체. 임시 파일 → 검증 → rename. 실패하면 기존 파일을 건드리지 않는다.
 * 반환: { ok, bytes } 또는 { ok:false, error }
 */
export function writeBacktestAtomic(outPath, data, { now = new Date(), validate = validateBacktest } = {}) {
  const tmp = `${outPath}.tmp-${process.pid}`;
  let text;
  try {
    text = JSON.stringify(data);
  } catch (e) {
    return { ok: false, error: `직렬화 실패: ${e.message}` };
  }
  try {
    fs.writeFileSync(tmp, text);
    const parsed = JSON.parse(fs.readFileSync(tmp, 'utf8'));
    const errors = validate(parsed, { now });
    if (errors.length) throw new Error(errors.slice(0, 6).join(' / '));
    fs.renameSync(tmp, outPath);
    return { ok: true, bytes: Buffer.byteLength(text) };
  } catch (e) {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      /* 임시 파일 정리 실패는 무시 — 본 작업 결과에 영향 없음 */
    }
    return { ok: false, error: e.message };
  }
}
