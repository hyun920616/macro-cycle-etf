/**
 * tools/lib/ledger-input-freeze.mjs — 확정 월 입력 동결 (v34 재검수 P0-2)
 *
 * 문제
 *  - 섀도우 기록기는 관측월마다 `data/backtest.json` **최신 파일**로 섀도우 시작일부터 다시 계산했다.
 *    그러면 나중에 과거 가격이 수정되거나(야후 수정종가·환율 보정) 국면 라벨이 바뀌면,
 *    이미 확정된 O0 의 성과·상태가 조용히 달라지고 그 위에 쌓인 O1·O2 도 함께 흔들린다.
 *    전진 검증 기록에서 확정 월이 나중 데이터로 바뀌는 것은 기록 자체를 무의미하게 만든다.
 *
 * 이 모듈이 하는 일
 *  - 확정된 관측 시점까지 사용한 **원천(계좌별 날짜·가격·환율 + 국면 라벨)** 을 원장 안에
 *    `inputFreeze` 로 불변 보존한다. 한 번 동결된 날짜의 값은 이후 실행에서 절대 덮어쓰지 않는다.
 *  - 다음 달 계산에는 `동결된 과거 + 새 달의 라이브 값` 만 쓴다. 최신 파일이 과거를 바꿔도
 *    시뮬레이션 입력의 과거 구간은 동결본이므로 확정 월 성과가 달라지지 않는다.
 *  - 라이브 파일과 동결본이 다른 날짜는 `conflicts` 로 기록한다(숨기지 않는다). 값은 동결본을 쓴다.
 *  - 동결본 자체의 SHA-256(`digest`)을 남겨, 원장의 동결 구간이 바뀌면 검증에서 잡는다.
 *
 * 하지 않는 것
 *  - 새 달 값의 동결 시점을 앞당기지 않는다. 동결은 **관측이 확정된 뒤** 그 관측일까지 확장된다.
 *  - 결측을 이웃 값으로 메우지 않는다(동결 구간에 없던 날짜는 라이브 값이 있어도 과거로 넣지 않는다).
 */
import crypto from 'node:crypto';

export const FREEZE_SCHEMA = 'ledger-input-freeze/v1';

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const stable = (v) => JSON.stringify(v);

/** 동결본의 지문 — 계좌·값·라벨 전체. */
export function freezeDigest(freeze) {
  if (!freeze) return null;
  const { digest, ...rest } = freeze;
  return sha256(stable(rest));
}

/** 저장된 동결본을 쓰기 전에 본문 해시를 다시 계산해 저장된 digest 와 대조한다(v35 4항목). */
export function verifyFreezeIntegrity(freeze, label = '동결본') {
  if (!freeze) return { ok: true, note: '동결 없음' };
  const stored = freeze.digest ?? null;
  const recomputed = freezeDigest(freeze);
  if (!stored) return { ok: false, note: `${label} 해시 없음 — 본문 해시 재계산 검증 불가(차단)` };
  if (stored !== recomputed) {
    return { ok: false, note: `${label} 본문 해시 불일치 — 변조 의심(저장 ${String(stored).slice(0, 12)}… ≠ 재계산 ${recomputed.slice(0, 12)}…)` };
  }
  return { ok: true, note: '본문 해시 일치' };
}

export function assertFreezeIntegrity(freeze, label = '동결본') {
  const v = verifyFreezeIntegrity(freeze, label);
  if (!v.ok) throw new Error(`${v.note}`);
  return v;
}

/** 라이브 국면 신호(seasons)가 동결 구간과 다른지 기록용으로 찾는다(값은 동결 유지). */
function seasonConflicts(freeze, data) {
  const out = [];
  const live = data?.macro?.seasons ?? {};
  for (const [mk, season] of Object.entries(freeze.seasons ?? {})) {
    if (mk in live && live[mk] !== season) {
      out.push({ kind: 'season_changed', month: mk, frozen: season, live: live[mk] });
    } else if (!(mk in live)) {
      out.push({ kind: 'season_missing_in_live', month: mk, frozen: season, live: null });
    }
  }
  return out;
}

/**
 * 라이브 데이터에서 동결본을 만든다.
 * @param {object} o
 * @param {string} o.ledgerId
 * @param {object} o.data data/backtest.json 형태
 * @param {string} o.asOfDate 동결 끝 거래일(마지막 확정 관측일)
 * @param {string[]} o.accounts
 */
export function buildInputFreeze({ ledgerId, data, asOfDate, accounts, frozenAt = null }) {
  const frozen = { schema: FREEZE_SCHEMA, ledgerId, asOfDate, accounts: {}, seasons: {}, frozenAt: frozenAt ?? new Date().toISOString() };
  for (const id of accounts) {
    const acc = data.accounts?.[id];
    if (!acc) throw new Error(`동결할 계좌가 데이터에 없다: ${id}`);
    const keep = acc.dates.filter((d) => d <= asOfDate).length;
    frozen.accounts[id] = {
      keys: [...acc.keys],
      dates: acc.dates.slice(0, keep),
      prices: Object.fromEntries(acc.keys.map((k) => [k, (acc.prices[k] ?? []).slice(0, keep)])),
      ...(Array.isArray(acc.fx) ? { fx: acc.fx.slice(0, keep) } : {}),
    };
  }
  const endMonth = asOfDate.slice(0, 7);
  for (const [mk, season] of Object.entries(data.macro?.seasons ?? {})) {
    if (mk <= endMonth) frozen.seasons[mk] = season;
  }
  frozen.digest = freezeDigest(frozen);
  return frozen;
}

/**
 * 동결본을 새 관측일까지 확장한다. 기존 날짜의 값은 절대 바꾸지 않고, 뒤에 붙는 날짜만 더한다.
 * 라이브 값이 동결 구간과 다르면 conflicts 에 남기고 동결본을 유지한다.
 */
export function extendInputFreeze({ freeze, data, asOfDate, frozenAt = null }) {
  if (!freeze) return null;
  assertFreezeIntegrity(freeze, '확장 전 동결본');
  const accounts = Object.keys(freeze.accounts);
  const conflicts = [];
  const next = {
    ...freeze,
    accounts: {},
    seasons: { ...freeze.seasons },
    frozenAt: frozenAt ?? new Date().toISOString(),
  };
  for (const id of accounts) {
    const f = freeze.accounts[id];
    const live = data.accounts?.[id];
    if (!live) { next.accounts[id] = f; continue; }
    const lastFrozen = f.dates.at(-1) ?? null;
    /* 동결 구간과 라이브 값이 다르면 기록(값은 동결 유지). */
    for (let i = 0; i < f.dates.length; i += 1) {
      const li = live.dates.indexOf(f.dates[i]);
      if (li < 0) { conflicts.push({ account: id, date: f.dates[i], kind: 'missing_in_live' }); continue; }
      for (const k of f.keys) {
        if (Number(f.prices[k]?.[i]) !== Number(live.prices[k]?.[li])) {
          conflicts.push({ account: id, date: f.dates[i], key: k, kind: 'price_changed', frozen: f.prices[k]?.[i] ?? null, live: live.prices[k]?.[li] ?? null });
        }
      }
      if (Array.isArray(f.fx) && Array.isArray(live.fx) && Number(f.fx[i]) !== Number(live.fx[li])) {
        conflicts.push({ account: id, date: f.dates[i], key: 'fx', kind: 'fx_changed', frozen: f.fx[i], live: live.fx[li] });
      }
    }
    const appendIdx = live.dates.map((d, i) => ({ d, i })).filter(({ d }) => d > (lastFrozen ?? '') && d <= asOfDate);
    next.accounts[id] = {
      keys: [...f.keys],
      dates: [...f.dates, ...appendIdx.map((x) => x.d)],
      prices: Object.fromEntries(f.keys.map((k) => [k, [...(f.prices[k] ?? []), ...appendIdx.map((x) => live.prices[k]?.[x.i] ?? null)]])),
      ...(Array.isArray(f.fx) ? { fx: [...f.fx, ...appendIdx.map((x) => live.fx?.[x.i] ?? null)] } : {}),
    };
  }
  /* 동결 구간의 국면 신호가 라이브에서 바뀌면 기록만 하고 동결본을 유지한다(최신 원천 정정 ≠ 동결 원장 변조). */
  conflicts.push(...seasonConflicts(freeze, data));
  const endMonth = asOfDate.slice(0, 7);
  for (const [mk, season] of Object.entries(data.macro?.seasons ?? {})) {
    if (mk > (freeze.asOfDate ?? '').slice(0, 7) && mk <= endMonth) next.seasons[mk] = season;
  }
  next.asOfDate = asOfDate > (freeze.asOfDate ?? '') ? asOfDate : freeze.asOfDate;
  next.conflicts = [...(freeze.conflicts ?? []), ...conflicts].slice(-50);
  next.digest = freezeDigest(next);
  return next;
}

/**
 * 시뮬레이션 입력 만들기 — 과거는 동결본, 동결 이후는 라이브 값.
 * @param {object} data 라이브 data/backtest.json
 * @param {object} freeze 원장의 inputFreeze
 * @param {string} [upToDate] 라이브 구간을 자를 마지막 날짜(없으면 전체)
 */
export function applyInputFreeze(data, freeze, upToDate = null) {
  if (!freeze) return { data, conflicts: [], source: 'live' };
  /* 저장된 동결본을 쓰기 전에 본문 해시 재계산 — 변조된 원장 동결본은 사용하지 않고 차단한다. */
  assertFreezeIntegrity(freeze, '원장 동결본');
  const out = JSON.parse(JSON.stringify(data));
  const conflicts = [];
  for (const [id, f] of Object.entries(freeze.accounts)) {
    const live = data.accounts?.[id];
    if (!live) continue;
    const lastFrozen = f.dates.at(-1) ?? null;
    const tail = live.dates.map((d, i) => ({ d, i })).filter(({ d }) => d > (lastFrozen ?? '') && (!upToDate || d <= upToDate));
    out.accounts[id] = {
      ...live,
      keys: [...f.keys],
      dates: [...f.dates, ...tail.map((x) => x.d)],
      prices: Object.fromEntries(f.keys.map((k) => [k, [...(f.prices[k] ?? []), ...tail.map((x) => live.prices[k]?.[x.i] ?? null)]])),
      ...(Array.isArray(f.fx) ? { fx: [...f.fx, ...tail.map((x) => live.fx?.[x.i] ?? null)] } : {}),
    };
    /* 라이브가 동결 구간을 바꿨는지 — 기록용(값은 동결 유지). */
    for (let i = 0; i < f.dates.length; i += 1) {
      const li = live.dates.indexOf(f.dates[i]);
      if (li < 0) { conflicts.push({ account: id, date: f.dates[i], kind: 'missing_in_live' }); continue; }
      for (const k of f.keys) {
        if (Number(f.prices[k]?.[i]) !== Number(live.prices[k]?.[li])) conflicts.push({ account: id, date: f.dates[i], key: k, kind: 'price_changed' });
      }
      if (Array.isArray(f.fx) && Array.isArray(live.fx) && Number(f.fx[i]) !== Number(live.fx[li])) conflicts.push({ account: id, date: f.dates[i], key: 'fx', kind: 'fx_changed' });
    }
  }
  conflicts.push(...seasonConflicts(freeze, data));
  out.macro = { ...(out.macro ?? {}), seasons: { ...(freeze.seasons ?? {}), ...Object.fromEntries(Object.entries(out.macro?.seasons ?? {}).filter(([mk]) => mk > (freeze.asOfDate ?? '').slice(0, 7))) } };
  return { data: out, conflicts, source: `freeze(${freeze.asOfDate}) + live` };
}

/** 원장의 동결 구간이 변조되지 않았는지 확인(이전 관측의 동결 지문과 비교). */
export function verifyFreezeUnchanged({ before, after }) {
  /* 이전 동결본이 있으면 먼저 그 본문 해시를 재계산해 저장 digest 와 대조한다. */
  if (!before) {
    if (after) {
      const vi = verifyFreezeIntegrity(after, '새 동결본');
      if (!vi.ok) return { ok: false, note: vi.note };
    }
    return { ok: true, note: '이전 동결 없음(첫 기록)' };
  }
  const vb = verifyFreezeIntegrity(before, '이전 동결본');
  if (!vb.ok) return { ok: false, note: vb.note };
  if (!after || typeof after !== 'object') return { ok: false, note: '확장 동결본 없음' };
  const a = before.digest ?? null;
  const b = after.digest ?? null;
  /* 확장은 허용 — 이전 동결의 모든 날짜·값·국면 신호가 그대로 남아 있어야 한다. */
  if (a === b) {
    const va0 = verifyFreezeIntegrity(after, '확장 동결본');
    if (!va0.ok) return { ok: false, note: va0.note };
    return { ok: true, note: '동결 동일' };
  }
  if (before.schema !== after.schema) return { ok: false, note: `동결 스키마 변경: ${before.schema} → ${after.schema}` };
  if (before.ledgerId !== after.ledgerId) return { ok: false, note: `동결 원장ID 변경: ${before.ledgerId} → ${after.ledgerId}` };
  if ((after.asOfDate ?? '') < (before.asOfDate ?? '')) return { ok: false, note: `동결 끝 날짜가 뒤로 갔다: ${before.asOfDate} → ${after.asOfDate}` };
  const beforeAccounts = Object.keys(before.accounts ?? {});
  for (const id of beforeAccounts) {
    const afterAcc = after?.accounts?.[id];
    if (!afterAcc) return { ok: false, note: `동결 계좌 소실: ${id}` };
    const beforeAcc = before.accounts[id];
    if (JSON.stringify(afterAcc.keys) !== JSON.stringify(beforeAcc.keys)) return { ok: false, note: `동결 계좌 구성 변경: ${id}` };
    const keep = beforeAcc.dates.length;
    if (afterAcc.dates.length < keep) return { ok: false, note: `동결 날짜 축소: ${id}` };
    for (let i = 0; i < keep; i += 1) {
      if (afterAcc.dates[i] !== beforeAcc.dates[i]) return { ok: false, note: `동결 날짜 변경: ${id} ${beforeAcc.dates[i]} → ${afterAcc.dates[i]}` };
      for (const k of beforeAcc.keys) {
        if (Number(afterAcc.prices[k]?.[i]) !== Number(beforeAcc.prices[k]?.[i])) {
          return { ok: false, note: `동결 가격 변경: ${id} ${k} ${beforeAcc.dates[i]}` };
        }
      }
      if (Array.isArray(beforeAcc.fx) && Number(afterAcc.fx?.[i]) !== Number(beforeAcc.fx?.[i])) {
        return { ok: false, note: `동결 환율 변경: ${id} ${beforeAcc.dates[i]}` };
      }
    }
    if (afterAcc.dates.length > keep) {
      /* 확장은 동결 끝 이후 날짜만 허용. */
      const last = beforeAcc.dates.at(-1);
      for (const d of afterAcc.dates.slice(keep)) if (last && d <= last) return { ok: false, note: `동결 구간에 과거 날짜 삽입: ${id} ${d}` };
    }
  }
  /* 국면 신호(seasons) — 과거 국면 변경·삭제·과거 월 삽입 모두 차단. */
  const beforeSeasons = before.seasons ?? {};
  const afterSeasons = after.seasons ?? {};
  for (const [mk, season] of Object.entries(beforeSeasons)) {
    if (!(mk in afterSeasons)) return { ok: false, note: `동결 국면 신호 삭제: ${mk}` };
    if (afterSeasons[mk] !== season) return { ok: false, note: `동결 국면 신호 변경: ${mk} ${season} → ${afterSeasons[mk]}` };
  }
  const beforeEndMonth = (before.asOfDate ?? '').slice(0, 7);
  for (const mk of Object.keys(afterSeasons)) {
    if (mk <= beforeEndMonth && !(mk in beforeSeasons)) return { ok: false, note: `동결 구간에 과거 국면 신호 삽입: ${mk} (${afterSeasons[mk]})` };
  }
  /* 내용이 그대로여도 확장본 digest 가 본문과 맞지 않으면(필드 변조·digest 조작) 차단한다. */
  const va = verifyFreezeIntegrity(after, '확장 동결본');
  if (!va.ok) return { ok: false, note: va.note };
  return { ok: true, note: '동결 확장(기존 구간 불변)' };
}
