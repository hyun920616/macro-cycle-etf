/**
 * tools/lib/audit-v36.mjs — 42R P0-1 감사 번들 공통 도구 (결정적·오프라인)
 *
 * 여기에는 네트워크·시각(Date.now)·무작위(Math.random)가 없다. 같은 입력이면 항상 같은 바이트가 나온다.
 *  - 해시: stableStringify(키 정렬) → SHA-256
 *  - 시드 고정 PRNG: mulberry32 (블록 치환 음성대조용)
 *  - 블록 치환: 자기상관을 보존하는 비겹침 블록 순서 섞기
 *  - 소표본 비율 95% CI: Clopper-Pearson(정확) · Wilson(보조)
 *  - 자기상관 요약: lag-1 Pearson
 */
import crypto from 'node:crypto';

/** 키 순서를 고정한 JSON 문자열(숫자 -0 은 0 으로). */
export function stableStringify(value) {
  const walk = (v) => {
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) return null;
      return Object.is(v, -0) ? 0 : v;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const out = {};
      for (const k of Object.keys(v).sort()) {
        if (v[k] === undefined) continue;
        out[k] = walk(v[k]);
      }
      return out;
    }
    return v;
  };
  return JSON.stringify(walk(value));
}

export const sha256Hex = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const stableHash = (value) => sha256Hex(stableStringify(value));

/** 문자열 → 32bit 시드 (FNV-1a). */
export function seedOf(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** 시드 고정 PRNG — [0,1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates (rng 소비 순서 고정). */
export function shuffled(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

/**
 * 비겹침 블록 치환(non-overlapping block permutation).
 *  - 배열을 blockLen 길이 블록으로 나눠(마지막은 짧을 수 있음) 블록 순서만 섞는다.
 *  - 블록 안의 값 순서는 그대로 → 짧은 시차 자기상관이 보존된다.
 *  - 값의 다중집합은 원본과 정확히 같다(결측 null 도 한 값으로 취급해 자리를 옮긴다).
 *  - 반환: { permuted, blocks: [{fromIndex, length}], order }
 */
export function blockPermute(values, blockLen, rng) {
  const n = values.length;
  const blocks = [];
  for (let start = 0; start < n; start += blockLen) {
    blocks.push({ fromIndex: start, length: Math.min(blockLen, n - start) });
  }
  const order = shuffled(blocks.map((_, i) => i), rng);
  const permuted = [];
  for (const bi of order) {
    const b = blocks[bi];
    for (let j = 0; j < b.length; j += 1) permuted.push(values[b.fromIndex + j]);
  }
  return { permuted: permuted.slice(0, n), blocks: order.map((bi) => blocks[bi]), order };
}

/** lag-1 Pearson 자기상관(결측 쌍 제외). */
export function lag1Autocorr(values) {
  const xs = [];
  const ys = [];
  for (let i = 1; i < values.length; i += 1) {
    const a = values[i - 1];
    const b = values[i];
    if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) continue;
    xs.push(a);
    ys.push(b);
  }
  if (xs.length < 3) return null;
  const mx = xs.reduce((s, v) => s + v, 0) / xs.length;
  const my = ys.reduce((s, v) => s + v, 0) / ys.length;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < xs.length; i += 1) {
    num += (xs[i] - mx) * (ys[i] - my);
    dx += (xs[i] - mx) ** 2;
    dy += (ys[i] - my) ** 2;
  }
  if (dx <= 0 || dy <= 0) return null;
  return num / Math.sqrt(dx * dy);
}

/* ------------------------------------------------------------------ *
 * 소표본 95% 구간 — Clopper-Pearson(정확) · Wilson(보조)
 * ------------------------------------------------------------------ */

function logChoose(n, k) {
  let s = 0;
  for (let i = 1; i <= k; i += 1) s += Math.log(n - k + i) - Math.log(i);
  return s;
}

/** 이항 누적 P(X <= k | n, p). n <= 수백에서 안정적이도록 로그합 사용. */
export function binomCdf(k, n, p) {
  if (k < 0) return 0;
  if (k >= n) return 1;
  if (p <= 0) return 1;
  if (p >= 1) return 0;
  let sum = 0;
  for (let i = 0; i <= k; i += 1) {
    const lp = logChoose(n, i) + i * Math.log(p) + (n - i) * Math.log1p(-p);
    sum += Math.exp(lp);
  }
  return Math.min(1, sum);
}

/**
 * Clopper-Pearson 95% 정확 구간(비율 0~1). x=0 이면 하한 0, x=n 이면 상한 1.
 * Bisection 으로 이항 누적확률의 역함수를 푼다.
 */
export function clopperPearson(x, n, alpha = 0.05) {
  if (!Number.isInteger(n) || n <= 0) return { low: null, high: null };
  if (x < 0 || x > n) return { low: null, high: null };
  const half = alpha / 2;
  /* 꼬리 0/n 은 정확한 닫힌식 — 아주 큰 n(수십만 비교)에도 즉시 계산된다. */
  if (x === 0) return { low: 0, high: 1 - Math.pow(half, 1 / n) };
  if (x === n) return { low: Math.pow(half, 1 / n), high: 1 };
  /* 대표본(>2000)이면서 양쪽 꼬리가 모두 두꺼울 때만 이항 누적합이 느려 Wilson 으로 대체한다.
   * 꼬리에 가까우면(x 또는 n−x ≤ 200) n 이 커도 합 항 수가 적어 정확 CP 가 빠르다. */
  if (n > 2000 && Math.min(x, n - x) > 200) return { ...wilson(x, n), approx: true };
  const solveLow = () => {
    if (x === 0) return 0;
    let lo = 0;
    let hi = 1;
    for (let it = 0; it < 80; it += 1) {
      const mid = (lo + hi) / 2;
      // P(X >= x | p) = 1 - P(X <= x-1 | p) = half  →  p 를 키우면 P(X>=x) 커진다
      if (1 - binomCdf(x - 1, n, mid) < half) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  const solveHigh = () => {
    if (x === n) return 1;
    let lo = 0;
    let hi = 1;
    for (let it = 0; it < 80; it += 1) {
      const mid = (lo + hi) / 2;
      // P(X <= x | p) = half → p 를 키우면 P(X<=x) 작아진다
      if (binomCdf(x, n, mid) > half) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  return { low: solveLow(), high: solveHigh() };
}

/** Wilson 점수 구간(비율 0~1). */
export function wilson(x, n, z = 1.959963984540054) {
  if (!Number.isInteger(n) || n <= 0) return { low: null, high: null };
  const p = x / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / denom;
  return { low: Math.max(0, center - half), high: Math.min(1, center + half) };
}

/** 비율 묶음(점·분자·분모·CP·Wilson). 퍼센트 단독 표기를 금지하기 위한 공통 출력. */
export function rateBlock(x, n) {
  if (n == null || n <= 0) return { numerator: x ?? null, denominator: n ?? 0, point: null, ci95: null };
  const cp = clopperPearson(x, n);
  const method = cp.approx ? 'Wilson (Clopper-Pearson 대표본 대체)' : 'Clopper-Pearson';
  const { approx, ...bounds } = cp;
  void approx;
  return {
    numerator: x,
    denominator: n,
    point: x / n,
    ci95: { method, ...bounds },
    wilson95: wilson(x, n),
  };
}

export const round = (x, d = 6) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
