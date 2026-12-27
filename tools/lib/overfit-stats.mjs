/**
 * tools/lib/overfit-stats.mjs — 과최적화 검증에 쓰는 통계(외부 패키지 없음)
 *  - deflatedSharpe : 여러 번 시도해 고른 샤프지수를 시도 횟수·왜도·첨도로 깎는다 (Bailey · López de Prado 2014)
 *  - pboCscv        : 표본을 S 조각으로 나눠 '안에서 1등'이 밖에서 중간 아래로 떨어지는 비율 (Bailey 외 2015)
 *  - blockBootstrap : 일간 수익을 덩어리째 다시 뽑아 긴 기간의 분포를 본다
 */
export function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - p : p;
}

export function normInv(p) {
  if (!(p > 0 && p < 1)) throw new RangeError('확률은 0과 1 사이여야 한다');
  let lo = -10;
  let hi = 10;
  for (let i = 0; i < 80; i += 1) {
    const mid = (lo + hi) / 2;
    if (normCdf(mid) < p) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function moments(xs) {
  const n = xs.length;
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  let m2 = 0;
  let m3 = 0;
  let m4 = 0;
  for (const x of xs) {
    const d = x - mean;
    m2 += d * d;
    m3 += d ** 3;
    m4 += d ** 4;
  }
  const v = m2 / n;
  return { n, mean, sd: Math.sqrt(m2 / (n - 1)), skew: m3 / n / v ** 1.5, kurt: m4 / n / v ** 2 };
}

const EULER = 0.5772156649015329;

/** 실력이 0 인 전략을 trials 번 시도했을 때 기대되는 최고 샤프(같은 주기 단위). */
export function expectedMaxSharpe(trials, srVariance) {
  if (trials <= 1) return 0;
  return Math.sqrt(srVariance) * ((1 - EULER) * normInv(1 - 1 / trials) + EULER * normInv(1 - 1 / (trials * Math.E)));
}

/** @returns {{sharpe, benchmark, dsr}} sharpe·benchmark 는 입력 주기(월) 단위, dsr 은 확률 */
export function deflatedSharpe(returns, { trials, srVariance }) {
  const m = moments(returns);
  const sr = m.mean / m.sd;
  const sr0 = expectedMaxSharpe(trials, srVariance);
  const se = Math.sqrt(1 - m.skew * sr + ((m.kurt - 1) / 4) * sr * sr);
  return { sharpe: sr, benchmark: sr0, dsr: normCdf(((sr - sr0) * Math.sqrt(m.n - 1)) / se), skew: m.skew, kurt: m.kurt, n: m.n };
}

function* halves(n, k = n / 2, start = 0, picked = []) {
  if (picked.length === k) { yield picked; return; }
  for (let i = start; i <= n - (k - picked.length); i += 1) yield* halves(n, k, i + 1, [...picked, i]);
}

/** CSCV — matrix[후보][월] 수익률. 반환 pbo 는 0~1(낮을수록 좋다). */
export function pboCscv(matrix, { blocks = 16 } = {}) {
  if (blocks % 2) throw new RangeError('조각 수는 짝수여야 한다');
  const T = matrix[0].length;
  const size = Math.floor(T / blocks);
  const skip = T - size * blocks; /* 앞쪽 자투리는 버린다 */
  const stat = matrix.map((r) => Array.from({ length: blocks }, (_, b) => {
    let s = 0;
    let q = 0;
    for (let i = skip + b * size; i < skip + (b + 1) * size; i += 1) { s += r[i]; q += r[i] * r[i]; }
    return [s, q];
  }));
  const sharpe = (n, set) => {
    let s = 0;
    let q = 0;
    for (const b of set) { s += stat[n][b][0]; q += stat[n][b][1]; }
    const N = set.length * size;
    const mean = s / N;
    return mean / Math.sqrt(Math.max(1e-18, (q - N * mean * mean) / (N - 1)));
  };
  let below = 0;
  let combos = 0;
  let loss = 0;
  for (const inside of halves(blocks)) {
    const outside = Array.from({ length: blocks }, (_, b) => b).filter((b) => !inside.includes(b));
    let best = 0;
    let bestV = -Infinity;
    for (let n = 0; n < matrix.length; n += 1) { const v = sharpe(n, inside); if (v > bestV) { bestV = v; best = n; } }
    const mine = sharpe(best, outside);
    let under = 0;
    for (let n = 0; n < matrix.length; n += 1) if (n !== best && sharpe(n, outside) < mine) under += 1;
    if (under / (matrix.length - 1) <= 0.5) below += 1;
    if (mine < 0) loss += 1;
    combos += 1;
  }
  return { pbo: below / combos, lossProb: loss / combos, combos, candidates: matrix.length, monthsPerBlock: size };
}

/** 재현되는 난수(같은 seed → 같은 결과). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 일간 수익을 block 일씩 이어 붙여 years 년짜리 경로를 paths 개 만든다. haircut 은 연 %p 로 평균을 깎는 보수 가정. */
export function blockBootstrap(daily, { years = 25, block = 126, paths = 4000, seed = 20261227, perYear = 252, haircut = 0 } = {}) {
  const r = rng(seed);
  const n = daily.length;
  const days = Math.round(years * perYear);
  const drag = Math.log(1 + haircut / 100) / perYear;
  const log = daily.map((x) => Math.log(1 + x) - drag);
  const cagr = [];
  const mdd = [];
  for (let p = 0; p < paths; p += 1) {
    let level = 0;
    let peak = 0;
    let worst = 0;
    for (let i = 0; i < days;) {
      const s = Math.floor(r() * n);
      for (let j = 0; j < block && i < days; j += 1, i += 1) {
        level += log[(s + j) % n];
        if (level > peak) peak = level;
        else if (level - peak < worst) worst = level - peak;
      }
    }
    cagr.push((Math.exp(level / years) - 1) * 100);
    mdd.push((Math.exp(worst) - 1) * 100);
  }
  const sorted = (xs) => [...xs].sort((a, b) => a - b);
  const q = (xs, p) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))];
  const c = sorted(cagr);
  const m = sorted(mdd);
  return {
    paths, years, block, haircut,
    cagr: { p5: q(c, 0.05), p50: q(c, 0.5), p95: q(c, 0.95) },
    mdd: { p5: q(m, 0.05), p50: q(m, 0.5), p95: q(m, 0.95) },
    probCagrAtLeast: (x) => cagr.filter((v) => v >= x).length / paths,
    probMddWorseThan: (x) => mdd.filter((v) => v < -Math.abs(x)).length / paths,
  };
}
