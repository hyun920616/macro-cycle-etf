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
 * v2 (2026-12-27 O0 봉인 점검) — 봉인 전에 고친 두 가지
 *  ① **이음매 배율(총수익 연결)** — 원천은 야후 수정종가(adjclose)라 배당락·분할이 생기면 **과거 전체**가 같은
 *     비율로 다시 계산된다. 동결본(옛 배율) 뒤에 라이브(새 배율)를 그대로 붙이면 배당만큼 가짜 하락이 생긴다.
 *     (12-31 100.00 동결 → 1월 0.35% 배당 → 라이브 12-31 은 99.65, 1-29 는 99.70 → 그대로 붙이면 −0.30%, 실제는 +0.05%)
 *     그래서 겹치는 최근 거래일의 라이브/동결 비율이 **모두 같으면** 그 배율로 나눠 붙인다(scaleOf).
 *     비율이 날마다 다르면 배당이 아니라 원천 정정이므로 예전처럼 배율 1로 붙이고 차이만 기록한다.
 *     배당·분할로 설명되지 않는 배율이면 추정하지 않고 멈춘다(사람 검토).
 *  ② **전략 정의 동결** — 국면별 목표비중·역할·세율·매매단위·납입한도를 첫 확정 때 함께 얼린다.
 *     나중에 data/backtest.json 의 정의가 바뀌어도(예: ISA 연 납입한도 변경) 이미 시작한 실험은 그대로 간다.
 *
 * 하지 않는 것
 *  - 새 달 값의 동결 시점을 앞당기지 않는다. 동결은 **관측이 확정된 뒤** 그 관측일까지 확장된다.
 *  - 결측을 이웃 값으로 메우지 않는다(동결 구간에 없던 날짜는 라이브 값이 있어도 과거로 넣지 않는다).
 */
import crypto from 'node:crypto';

export const FREEZE_SCHEMA = 'ledger-input-freeze/v2';

/** 첫 확정 때 함께 얼리는 계좌 정의 — 있는 필드만 저장한다. */
export const DEFINITION_FIELDS = ['roles', 'targetsBySeason', 'taxRate', 'lotSize', 'annualCap', 'costBps', 'currency'];

/** 이음매 배율 판정 기준. */
export const SCALE_RULES = {
  window: 60, // 동결 끝에서 거꾸로 볼 거래일 수
  minDays: 5, // 비교할 날이 이보다 적으면 있는 만큼만 쓴다(모두 같아야 한다)
  uniformShare: 0.9, // 같은 비율이어야 하는 날의 몫
  negligible: 1e-4, // 0.01% 미만 차이는 반올림으로 본다
  dividendMin: 0.9, // 한 번 이을 때 배당으로 볼 수 있는 가장 큰 축소(−10%)
  splits: [2, 3, 4, 5, 6, 8, 10, 15, 20, 25, 50, 100],
};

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

/** 계좌 정의에서 동결할 필드만 뽑는다. */
export function definitionOf(acc) {
  const out = {};
  for (const f of DEFINITION_FIELDS) if (acc && acc[f] !== undefined) out[f] = JSON.parse(JSON.stringify(acc[f]));
  return out;
}

const stableKeys = (v) => {
  if (Array.isArray(v)) return `[${v.map(stableKeys).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableKeys(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
};

/** 라이브의 계좌 정의가 동결 정의와 다르면 기록한다(값은 동결 유지). */
function definitionConflicts(id, frozenDef, live) {
  if (!frozenDef) return [];
  const now = definitionOf(live);
  return Object.keys(frozenDef)
    .filter((f) => stableKeys(frozenDef[f]) !== stableKeys(now[f]))
    .map((f) => ({ account: id, kind: 'definition_changed', field: f }));
}

/**
 * 동결본과 라이브의 겹치는 구간에서 배율(라이브 ÷ 동결)을 구한다.
 *  - kind: 'none'(차이 없음) · 'dividend' · 'split' · 'revision'(날마다 달라 원천 정정으로 봄) · 'unexplained'
 *  - 라이브 값을 factor 로 나누면 동결본과 같은 기준의 총수익 지수가 된다.
 */
export function scaleOf({ frozenDates, frozenPrices, liveDates, livePrices, rules = SCALE_RULES }) {
  const at = new Map(liveDates.map((d, i) => [d, i]));
  const rows = [];
  for (let i = frozenDates.length - 1; i >= 0 && rows.length < rules.window; i -= 1) {
    const li = at.get(frozenDates[i]);
    if (li === undefined) continue;
    const f = Number(frozenPrices?.[i]);
    const l = Number(livePrices?.[li]);
    if (f > 0 && l > 0) rows.push({ f, l, r: l / f });
  }
  if (!rows.length) return { factor: 1, kind: 'none', days: 0, uniform: null };
  const sorted = rows.map((x) => x.r).sort((a, b) => a - b);
  const mid = sorted[Math.floor(sorted.length / 2)];
  /* 원천이 소수 2자리로 반올림되므로 그만큼의 오차는 같은 비율로 본다. */
  const same = rows.filter((x) => Math.abs(x.r - mid) <= (0.0101 * (1 + mid)) / x.f + 2e-5);
  const uniform = same.length / rows.length;
  if (uniform < rules.uniformShare) return { factor: 1, kind: 'revision', days: rows.length, uniform };
  /* 하루 비율 대신 합계 비율을 쓴다 — 반올림 오차가 평균으로 줄어든다. */
  const factor = same.reduce((s, x) => s + x.l, 0) / same.reduce((s, x) => s + x.f, 0);
  if (Math.abs(factor - 1) < rules.negligible) return { factor: 1, kind: 'none', days: rows.length, uniform };
  if (factor < 1 && factor >= rules.dividendMin) return { factor, kind: 'dividend', days: rows.length, uniform };
  for (const n of rules.splits) {
    for (const s of [1 / n, n]) {
      /* 분할과 배당이 같은 달에 겹칠 수 있다. */
      if (factor <= s * 1.001 && factor >= s * rules.dividendMin) return { factor, kind: 'split', days: rows.length, uniform, ratio: s };
    }
  }
  return { factor, kind: 'unexplained', days: rows.length, uniform };
}

/**
 * 라이브가 동결 구간의 값을 바꾼 날을 기록한다.
 *  - 배당·분할로 전체가 같은 배율로 바뀐 종목은 'scale' 한 줄로 줄인다(배당 한 번에 수만 줄이 생겨 진짜 정정을 덮었다).
 *  - 그 배율로도 설명되지 않는 날만 'price_changed' 로 남긴다.
 */
function revisionConflicts(id, f, live, scales) {
  const out = [];
  const at = new Map(live.dates.map((d, i) => [d, i]));
  for (const [k, s] of Object.entries(scales)) {
    if (s.kind === 'dividend' || s.kind === 'split') out.push({ account: id, key: k, kind: 'scale', reason: s.kind, factor: s.factor });
  }
  const start = Math.max(0, f.dates.length - SCALE_RULES.window);
  for (let i = 0; i < f.dates.length; i += 1) {
    const li = at.get(f.dates[i]);
    if (li === undefined) { out.push({ account: id, date: f.dates[i], kind: 'missing_in_live' }); continue; }
    for (const k of f.keys) {
      const a = Number(f.prices[k]?.[i]);
      const b = Number(live.prices[k]?.[li]);
      if (a === b) continue;
      const s = scales[k];
      if (s && (s.kind === 'dividend' || s.kind === 'split')) {
        /* 오래된 구간은 이미 쌓인 배율이 달라 반올림 오차만 본다. 최근 구간만 정정 여부를 가린다. */
        if (i < start || Math.abs(b / s.factor - a) <= 0.0101 * (1 + 1 / s.factor) + a * 2e-5) continue;
      }
      out.push({ account: id, date: f.dates[i], key: k, kind: 'price_changed', frozen: f.prices[k]?.[i] ?? null, live: live.prices[k]?.[li] ?? null });
    }
    if (Array.isArray(f.fx) && Array.isArray(live.fx) && Number(f.fx[i]) !== Number(live.fx[li])) {
      out.push({ account: id, date: f.dates[i], key: 'fx', kind: 'fx_changed', frozen: f.fx[i], live: live.fx[li] });
    }
  }
  return out;
}

const round4 = (x) => Math.round(x * 1e4) / 1e4;

/** 한 계좌의 이음매 — 종목별 배율과 동결 기준으로 환산한 새 구간 값. */
function spliceAccount({ id, f, live, tail }) {
  const scales = {};
  const prices = {};
  for (const k of f.keys) {
    const s = scaleOf({ frozenDates: f.dates, frozenPrices: f.prices[k], liveDates: live.dates, livePrices: live.prices[k] });
    if (s.kind === 'unexplained') {
      throw new Error(`이음매 배율 차단: ${id} ${k} 의 과거 가격이 ${s.factor.toFixed(6)}배로 바뀌었다(${s.days}거래일 동일) — 배당·분할로 설명되지 않아 추정하지 않는다. 원천을 확인한 뒤 다시 기록한다`);
    }
    if (s.kind !== 'none') scales[k] = { factor: s.factor, kind: s.kind, days: s.days, ...(s.ratio ? { ratio: s.ratio } : {}) };
    prices[k] = tail.map((x) => {
      const v = live.prices[k]?.[x.i];
      if (v == null) return null;
      return s.factor === 1 ? v : round4(Number(v) / s.factor);
    });
  }
  return { scales, prices };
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
      definition: definitionOf(acc),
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
  const splices = [];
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
    const appendIdx = live.dates.map((d, i) => ({ d, i })).filter(({ d }) => d > (lastFrozen ?? '') && d <= asOfDate);
    /* 새 구간은 동결본과 같은 배율로 환산해 붙인다(applyInputFreeze 와 같은 함수 → 계산에 쓴 값 = 얼린 값). */
    const sp = spliceAccount({ id, f, live, tail: appendIdx });
    for (const [k, s] of Object.entries(sp.scales)) {
      if (appendIdx.length) splices.push({ asOf: asOfDate, from: appendIdx[0].d, account: id, key: k, factor: s.factor, kind: s.kind, days: s.days });
    }
    /* 동결 구간과 라이브 값이 다르면 기록(값은 동결 유지). */
    conflicts.push(...revisionConflicts(id, f, live, sp.scales), ...definitionConflicts(id, f.definition, live));
    next.accounts[id] = {
      keys: [...f.keys],
      dates: [...f.dates, ...appendIdx.map((x) => x.d)],
      prices: Object.fromEntries(f.keys.map((k) => [k, [...(f.prices[k] ?? []), ...sp.prices[k]]])),
      ...(Array.isArray(f.fx) ? { fx: [...f.fx, ...appendIdx.map((x) => live.fx?.[x.i] ?? null)] } : {}),
      /* 이 규칙이 들어오기 전에 봉인한 원장에는 정의가 없다. 다음 달을 붙일 때 그 시점의 정의를 얼리고 언제 얼렸는지 남긴다. */
      definition: f.definition ?? definitionOf(live),
      ...(f.definition ? (f.definitionSince ? { definitionSince: f.definitionSince } : {}) : { definitionSince: asOfDate }),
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
  /* 달마다 어떤 종목을 몇 배로 이었는지 남긴다(감사용 · 줄이지 않는다). */
  if (splices.length || freeze.splices) next.splices = [...(freeze.splices ?? []), ...splices];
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
  if (!freeze) return { data, conflicts: [], scales: {}, source: 'live' };
  /* 저장된 동결본을 쓰기 전에 본문 해시 재계산 — 변조된 원장 동결본은 사용하지 않고 차단한다. */
  assertFreezeIntegrity(freeze, '원장 동결본');
  const out = JSON.parse(JSON.stringify(data));
  const conflicts = [];
  const scales = {};
  for (const [id, f] of Object.entries(freeze.accounts)) {
    const live = data.accounts?.[id];
    if (!live) continue;
    const lastFrozen = f.dates.at(-1) ?? null;
    const tail = live.dates.map((d, i) => ({ d, i })).filter(({ d }) => d > (lastFrozen ?? '') && (!upToDate || d <= upToDate));
    const sp = spliceAccount({ id, f, live, tail });
    if (Object.keys(sp.scales).length) scales[id] = sp.scales;
    /* 라이브가 동결 구간을 바꿨는지 — 기록용(값은 동결 유지). */
    conflicts.push(...revisionConflicts(id, f, live, sp.scales), ...definitionConflicts(id, f.definition, live));
    out.accounts[id] = {
      ...live,
      /* 전략 정의는 첫 확정 때 얼린 값 — 라이브가 바뀌어도 이미 시작한 실험은 바뀌지 않는다. */
      ...(f.definition ? JSON.parse(JSON.stringify(f.definition)) : {}),
      keys: [...f.keys],
      dates: [...f.dates, ...tail.map((x) => x.d)],
      prices: Object.fromEntries(f.keys.map((k) => [k, [...(f.prices[k] ?? []), ...sp.prices[k]]])),
      ...(Array.isArray(f.fx) ? { fx: [...f.fx, ...tail.map((x) => live.fx?.[x.i] ?? null)] } : {}),
    };
  }
  conflicts.push(...seasonConflicts(freeze, data));
  out.macro = { ...(out.macro ?? {}), seasons: { ...(freeze.seasons ?? {}), ...Object.fromEntries(Object.entries(out.macro?.seasons ?? {}).filter(([mk]) => mk > (freeze.asOfDate ?? '').slice(0, 7))) } };
  return { data: out, conflicts, scales, source: `freeze(${freeze.asOfDate}) + live` };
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
    if (beforeAcc.definition && stableKeys(afterAcc.definition) !== stableKeys(beforeAcc.definition)) return { ok: false, note: `동결 전략 정의 변경: ${id}` };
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
  /* 이음매 기록은 뒤에 더하기만 한다. */
  const bs = before.splices ?? [];
  if (JSON.stringify((after.splices ?? []).slice(0, bs.length)) !== JSON.stringify(bs)) return { ok: false, note: '이음매 배율 기록 변조' };
  /* 내용이 그대로여도 확장본 digest 가 본문과 맞지 않으면(필드 변조·digest 조작) 차단한다. */
  const va = verifyFreezeIntegrity(after, '확장 동결본');
  if (!va.ok) return { ok: false, note: va.note };
  return { ok: true, note: '동결 확장(기존 구간 불변)' };
}
