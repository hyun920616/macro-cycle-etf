/**
 * tools/lib/step2-blocks.mjs — 로드맵 90 2단계: 미국 3블록 독립성·기여도 측정 (순수 계산, 쓰기 없음)
 *
 * 무엇을 재는가 (docs/cycle-validation-prereg.md §3.4 에 그대로 적었다)
 *  1) 상관: 월평균 → 1차 차분(모든 값이 양수면 로그 변화율, 부호가 바뀌는 금융 계열은 단순 차분)
 *     → 120개월 창 z 표준화 → 피어슨. |ρ| ≥ 0.85 쌍을 '중복 후보'로 낸다(보조 판정).
 *  2) 구성 포함: 합성지수(CFNAI)와 그 구성요소 계열은 상관과 무관하게 같은 블록이다(§3.3 1항).
 *  3) 블록 기여도:
 *     - 설계 가중치(모형 파일에 고정)
 *     - 실효 가중치(그 달 사용 가능한 블록만으로 재가중한 뒤의 몫, 최대값)
 *     - 적재값(block z 와 합성 G 의 상관), 빼보기(그 블록을 빼면 G 방향이 뒤집힌 달 수)
 *  4) 적격성: 경기축에서 '서로 다른 방향 블록 ≥ 3' ∧ '단일 블록 실효 가중 ≤ 0.50'(모든 달) ∧ '필수 물가(B4) 존재'.
 *     이 규칙은 **신규·개선 후보에만** 적용한다(v31·기준모형 소급 금지).
 *
 * 데이터 출처
 *  - 값: data/macro-snapshots/raw/<월>/*.gz (불변 스냅숏, gzip 해제 바이트 sha256 을 manifest 와 대조)
 *  - 공표일: data/macro-vintage-coverage.json us[].windows[0].firstReleaseByMonth (1A 실측)
 *  - 네트워크를 쓰지 않는다. 파일을 쓰지 않는다.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { rollingZ, clip } from '../../engine/cycle.js';
import { kosisCoreRows } from './kr-core-cpi.mjs';

export const CANDIDATES_REL_PATH = 'data/roadmap-90-step2-candidates.json';
export const COVERAGE_REL_PATH = 'data/macro-vintage-coverage.json';

export const readJson = (root, rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));

export function loadCandidates(root) {
  const spec = readJson(root, CANDIDATES_REL_PATH);
  if (spec.schema !== 'macro-step2-candidates/v1') throw new Error(`후보 파일 스키마가 다르다: ${spec.schema}`);
  return spec;
}

/* ------------------------------------------------------------------ *
 * 월 키 도구
 * ------------------------------------------------------------------ */

export function monthIndex(mk) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(mk ?? ''));
  if (!m) return null;
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  return Number(m[1]) * 12 + (mo - 1);
}

export const monthKeyOf = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;

export function monthList(start, end) {
  const a = monthIndex(start);
  const b = monthIndex(end);
  if (a == null || b == null || b < a) throw new Error(`창 형식 오류: ${start}~${end}`);
  const out = [];
  for (let i = a; i <= b; i += 1) out.push(monthKeyOf(i));
  return out;
}

/* ------------------------------------------------------------------ *
 * 불변 스냅숏 로드
 * ------------------------------------------------------------------ */

/** 스냅숏 manifest + 원천 바이트를 읽어 해시를 검증한다. */
export function loadSnapshot(root, month) {
  const manifestRel = `data/macro-snapshots/${month}.json`;
  const manifest = readJson(root, manifestRel);
  const byId = new Map((manifest.sources || []).map((s) => [s.id, s]));
  const cache = new Map();
  const load = (id) => {
    if (cache.has(id)) return cache.get(id);
    const src = byId.get(id);
    if (!src) throw new Error(`스냅숏 ${month} 에 원천이 없다: ${id}`);
    const abs = path.join(root, src.storedPath);
    const bytes = zlib.gunzipSync(fs.readFileSync(abs));
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    const out = {
      id,
      kind: src.kind,
      text: bytes.toString('utf8'),
      sha256,
      expectedSha256: src.sha256,
      hashOk: src.sha256 ? sha256 === src.sha256 : null,
      lagMonths: src.lagMonths ?? null,
      lastObs: src.lastObs ?? null,
      storedPath: src.storedPath,
    };
    cache.set(id, out);
    return out;
  };
  return { month, manifest, manifestRel, source: load, ids: [...byId.keys()] };
}

/** FRED CSV(observation_date,SERIES) → Map<'YYYY-MM-DD', number>. '.' 은 결측(null 취급, 버리지 않고 남긴다). */
export function parseFredCsv(text, { keepMissing = false } = {}) {
  const lines = text.trim().split(/\r?\n/);
  const out = new Map();
  for (let i = 1; i < lines.length; i += 1) {
    const [d, v] = lines[i].split(',');
    if (!d) continue;
    if (v == null || v === '' || v === '.') {
      if (keepMissing) out.set(d.trim(), null);
      continue;
    }
    const num = Number(v);
    if (!Number.isFinite(num)) continue;
    out.set(d.trim(), num);
  }
  return out;
}

/** 일별/주별 값 → 월평균. 결측은 빼고 평균을 낸다(0으로 채우지 않는다). */
export function toMonthly(daily) {
  const acc = new Map();
  for (const [d, v] of daily) {
    if (v == null || !Number.isFinite(v)) continue;
    const k = d.slice(0, 7);
    const cur = acc.get(k) || { sum: 0, n: 0 };
    cur.sum += v;
    cur.n += 1;
    acc.set(k, cur);
  }
  const out = new Map();
  for (const [k, { sum, n }] of acc) if (n > 0) out.set(k, sum / n);
  return out;
}

/** ECOS StatisticSearch 응답(JSON) → Map<'YYYY-MM', number>. */
export function parseEcosJson(text) {
  const obj = JSON.parse(text);
  const rows = obj?.StatisticSearch?.row || [];
  const out = new Map();
  for (const r of rows) {
    const t = String(r.TIME ?? '');
    if (!/^\d{6}$/.test(t)) continue;
    const k = `${t.slice(0, 4)}-${t.slice(4, 6)}`;
    const v = Number(r.DATA_VALUE);
    if (!Number.isFinite(v)) continue;
    out.set(k, v);
  }
  return out;
}

/** KOSIS 응답(JSON 배열) → 근원 CPI Map<'YYYY-MM', number> + 마지막 변경일(vintage_at 후보). 항목은 이름으로 고른다(kosisCoreRows). */
export function parseKosisJson(text) {
  const out = new Map();
  const lastChanged = new Map();
  for (const r of kosisCoreRows(JSON.parse(text))) {
    const t = String(r.PRD_DE ?? '');
    if (!/^\d{6}$/.test(t)) continue;
    const k = `${t.slice(0, 4)}-${t.slice(4, 6)}`;
    const v = Number(r.DT);
    if (!Number.isFinite(v)) continue;
    out.set(k, v);
    if (r.LST_CHN_DE) lastChanged.set(k, String(r.LST_CHN_DE).slice(0, 10));
  }
  return { series: out, lastChanged };
}

/** 계약 시리즈 id → 스냅숏 원천 id. */
export const SERIES_SOURCE = {
  CFNAIMA3: 'fred:CFNAIMA3',
  IC4WSA: 'fred:IC4WSA',
  INDPRO: 'fred:INDPRO',
  RRSFS: 'fred:RRSFS',
  CPILFESL: 'fred:CPILFESL',
  PCEPILFE: 'fred:PCEPILFE',
  CPIAUCSL: 'fred:CPIAUCSL',
  NFCI: 'fred:NFCI',
  T10Y3M: 'fred:T10Y3M',
  DFII5: 'fred:DFII5',
  DFF: 'fred:DFF',
  DGS2: 'fred:DGS2',
  'ECOS 901Y067/I16E': 'ecos:901Y067_I16E_199001_202612',
  'ECOS 901Y118/T002': 'ecos:901Y118_T002_199001_202612',
  'ECOS 722Y001/0101000': 'ecos:722Y001_0101000_199001_202612',
  'KOSIS DT_1J22007/QA': 'kosis:core_cpi_200501_202612',
};

/** 시리즈 하나를 월별 Map 으로 읽는다. 스냅숏 해시가 manifest 와 다르면 던진다. */
export function loadMonthlySeries(root, { snapshot, seriesId }) {
  const srcId = SERIES_SOURCE[seriesId];
  if (!srcId) throw new Error(`스냅숏 로더에 없는 시리즈: ${seriesId}`);
  const src = snapshot.source(srcId);
  if (src.hashOk === false) throw new Error(`스냅숏 원천 해시 불일치: ${srcId} (${src.sha256.slice(0, 12)} ≠ ${String(src.expectedSha256).slice(0, 12)})`);
  if (src.kind === 'fred_csv') return toMonthly(parseFredCsv(src.text));
  if (src.kind === 'ecos_json') return parseEcosJson(src.text);
  if (src.kind === 'kosis_json') return parseKosisJson(src.text).series;
  throw new Error(`알 수 없는 원천 종류: ${src.kind}`);
}

/* ------------------------------------------------------------------ *
 * 변환·표준화
 * ------------------------------------------------------------------ */

export const TRANSFORMS = {
  'z-level': { label: '수준 Z(직전 120개월)', needs: 0 },
  'level3m': { label: '3개월 로그 변화 연율(%) Z', needs: 3 },
  'claims3m': { label: '−3개월 로그 변화(청구 증가 = 경기 악화) Z', needs: 3 },
  'exports3m': { label: '3개월 평균 수출 YoY(%) Z', needs: 15 },
  'pi3m6m': { label: '3개월−6개월 연율 차(%p)', needs: 6 },
};

/** 월 배열에 맞춘 원값 배열. 없는 달은 null. */
export function align(months, map) {
  return months.map((m) => {
    const v = map.get(m);
    return v == null || !Number.isFinite(v) ? null : v;
  });
}

/** 변환 원계열(스케일 그대로). */
export function transformRaw(name, values) {
  const out = new Array(values.length).fill(null);
  const at = (i) => (i >= 0 && i < values.length ? values[i] : null);
  if (name === 'z-level') return values.slice();
  if (name === 'level3m' || name === 'claims3m') {
    for (let i = 0; i < values.length; i += 1) {
      const a = at(i - 3);
      const b = at(i);
      if (a == null || b == null || a <= 0 || b <= 0) continue;
      const r = -(Math.log(b) - Math.log(a)) * 100;
      out[i] = name === 'claims3m' ? r : -r;
    }
    return out;
  }
  if (name === 'exports3m') {
    const win3 = (end) => {
      const s = values.slice(Math.max(0, end - 2), end + 1);
      return s.length === 3 && s.every((v) => v != null && v > 0) ? s.reduce((x, y) => x + y, 0) / 3 : null;
    };
    for (let i = 0; i < values.length; i += 1) {
      const now = win3(i);
      const prev = win3(i - 12);
      out[i] = now != null && prev != null && prev > 0 ? (now / prev - 1) * 100 : null;
    }
    return out;
  }
  if (name === 'pi3m6m') {
    for (let i = 0; i < values.length; i += 1) {
      const a3 = at(i - 3);
      const a6 = at(i - 6);
      const b = at(i);
      if (a3 == null || a6 == null || b == null || a3 <= 0 || a6 <= 0) continue;
      const pi3 = ((b / a3) ** (12 / 3) - 1) * 100;
      const pi6 = ((b / a6) ** (12 / 6) - 1) * 100;
      out[i] = pi3 - pi6;
    }
    return out;
  }
  throw new Error(`알 수 없는 변환: ${name}`);
}

/** 변환 + 120개월 롤링 Z(현재값 제외·최소 60개월) — 엔진과 같은 함수를 쓴다. */
export function transformZ(name, values) {
  const raw = transformRaw(name, values);
  if (!TRANSFORMS[name]) throw new Error(`알 수 없는 변환: ${name}`);
  return rollingZ(raw);
}

/* ------------------------------------------------------------------ *
 * 상관·중복
 * ------------------------------------------------------------------ */

/** 상관용 변환: 양수 계열은 로그 변화율, 부호가 바뀌는 계열은 단순 차분. */
export function corrTransform(values) {
  const positive = values.every((v) => v == null || v > 0);
  const out = new Array(values.length).fill(null);
  for (let i = 1; i < values.length; i += 1) {
    const a = values[i - 1];
    const b = values[i];
    if (a == null || b == null) continue;
    if (positive && a > 0 && b > 0) out[i] = Math.log(b / a);
    else out[i] = b - a;
  }
  return out;
}

export function zScore(values) {
  const v = values.filter((x) => x != null && Number.isFinite(x));
  if (v.length < 2) return values.map(() => null);
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length);
  if (!sd) return values.map(() => null);
  return values.map((x) => (x == null ? null : (x - m) / sd));
}

export function pearson(a, b) {
  const pairs = [];
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    if (a[i] != null && b[i] != null) pairs.push([a[i], b[i]]);
  }
  if (pairs.length < 12) return { r: null, n: pairs.length };
  const mx = pairs.reduce((s, p) => s + p[0], 0) / pairs.length;
  const my = pairs.reduce((s, p) => s + p[1], 0) / pairs.length;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (const [x, y] of pairs) {
    sxy += (x - mx) * (y - my);
    sxx += (x - mx) ** 2;
    syy += (y - my) ** 2;
  }
  if (!sxx || !syy) return { r: null, n: pairs.length };
  return { r: sxy / Math.sqrt(sxx * syy), n: pairs.length };
}

/**
 * 상관 행렬 + |ρ| ≥ threshold 쌍.
 * series: [{ id, values(월 배열), block }]
 */
export function correlationMatrix(series, { threshold = 0.85 } = {}) {
  const zs = series.map((s) => ({ ...s, z: zScore(corrTransform(s.values)) }));
  const cells = [];
  const pairs = [];
  for (let i = 0; i < zs.length; i += 1) {
    for (let j = 0; j < zs.length; j += 1) {
      if (j < i) continue;
      const { r, n } = i === j ? { r: 1, n: zs[i].z.filter((x) => x != null).length } : pearson(zs[i].z, zs[j].z);
      cells.push({ a: zs[i].id, b: zs[j].id, r: r == null ? null : Math.round(r * 1000) / 1000, n });
      if (j > i && r != null && Math.abs(r) >= threshold) {
        pairs.push({ a: zs[i].id, b: zs[j].id, r: Math.round(r * 1000) / 1000, abs: Math.round(Math.abs(r) * 1000) / 1000, n });
      }
    }
  }
  return { cells, pairs, threshold, transform: 'log-diff(양수)/diff(그 외) → z(120개월) → Pearson' };
}

/* ------------------------------------------------------------------ *
 * 블록 가중·적격성
 * ------------------------------------------------------------------ */

const round = (x, d = 4) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

/** 경기축 설계 가중치를 블록별로 합산한다(같은 블록의 두 계열은 합쳐서 한 블록). */
export function designBlockWeights(growth) {
  const byBlock = new Map();
  let total = 0;
  for (const b of growth.blocks || []) {
    const w = Number(b.weight) || 0;
    total += w;
    byBlock.set(b.block, (byBlock.get(b.block) || 0) + w);
  }
  const out = {};
  for (const [k, v] of byBlock) out[k] = round(total > 0 ? v / total : null, 4);
  return out;
}

/**
 * 그 달의 실효 가중치(결측 블록은 재가중) — 로드맵 '결측 재가중 뒤 단일 블록 실효 가중'.
 * availableZ: { blockId: z|null }
 */
export function effectiveWeights(design, availableZ) {
  const avail = Object.entries(availableZ).filter(([, z]) => z != null);
  const cov = avail.reduce((s, [k]) => s + (design[k] || 0), 0);
  const out = {};
  for (const [k] of avail) out[k] = round(cov > 0 ? (design[k] || 0) / cov : null, 4);
  return { weights: out, coverage: round(cov, 4), available: avail.map(([k]) => k) };
}

/**
 * 모형 하나의 적격성. monthsZ: [{ m, blocks:{blockId:z|null} }]
 *
 * 적격성(구조) = ① 경기축 방향 블록 ≥3 ∧ ② 설계 가중 최대 ≤0.50 ∧ ③ 필수 물가(B4) 있음.
 * 그 달에 결측이 겹쳐 실효 가중이 50%를 넘는 것은 **월별 조치**(신규 확정 보류)이지
 * 후보 자격 박탈이 아니다(로드맵: '결측 재가중 뒤 단일 블록 실효 가중이 50%를 넘거나
 * 필수 물가가 없으면 신규 확정 보류'). 그래서 두 판정을 나눠 낸다.
 */
export function evaluateEligibility(model, monthsZ, spec) {
  const rules = spec.rules;
  const growth = model.growth || {};
  const design = designBlockWeights(growth);
  const directionBlocks = Object.entries(design).filter(([, w]) => w > 0).map(([k]) => k);
  const requiredInflation = (model.inflation?.blocks || []).length > 0;
  const months = [];
  let maxEffective = 0;
  let maxEffectiveMonth = null;
  for (const row of monthsZ) {
    const { weights, coverage } = effectiveWeights(design, row.blocks);
    const vals = Object.values(weights).filter((v) => v != null);
    const mx = vals.length ? Math.max(...vals) : null;
    if (mx != null && mx > maxEffective) {
      maxEffective = mx;
      maxEffectiveMonth = row.m;
    }
    months.push({ m: row.m, coverage, weights, maxEffectiveWeight: mx, overLimit: mx != null && mx > rules.maxBlockWeight + 1e-9, blocksAvailable: Object.keys(weights).length });
  }
  const passBlocks = directionBlocks.length >= rules.minBlocks;
  const passWeightDesign = Math.max(...Object.values(design).filter((v) => v != null), 0) <= rules.maxBlockWeight + 1e-9;
  const overMonths = months.filter((x) => x.overLimit);
  return {
    model: model.id,
    growthBlocks: directionBlocks,
    blockCount: directionBlocks.length,
    minBlocks: rules.minBlocks,
    designWeights: design,
    maxDesignWeight: Math.max(...Object.values(design).filter((v) => v != null), 0),
    maxEffectiveWeight: round(maxEffective, 4),
    maxEffectiveMonth,
    monthsOverLimit: overMonths.length,
    monthsOverLimitList: overMonths.map((x) => x.m),
    requiredInflation,
    inflationModule: (model.inflation?.blocks || []).map((b) => b.series),
    pass: {
      blocks: passBlocks,
      weightDesign: passWeightDesign,
      inflation: requiredInflation,
      eligible: passBlocks && passWeightDesign && requiredInflation,
    },
    concentrationAction: { rule: '신규 확정 보류', months: overMonths.map((x) => x.m), note: '월별 조치 — 후보 자격 박탈이 아니다' },
    months,
  };
}

/* ------------------------------------------------------------------ *
 * 결합
 * ------------------------------------------------------------------ */

/** 블록 z → 경기 G. weighted-sum 또는 median. 결측 재가중·최소 커버리지·집중 게이트를 적용한다. */
export function combineGrowth(model, blocksZ) {
  const growth = model.growth || {};
  const design = designBlockWeights(growth);
  const { weights, coverage, available } = effectiveWeights(design, blocksZ);
  const maxW = Object.values(weights).length ? Math.max(...Object.values(weights).filter((v) => v != null)) : null;
  const minCov = growth.minWeightCoverage ?? 0.5;
  let g = null;
  if (growth.combine === 'median') {
    const vals = Object.entries(weights)
      .map(([k, w]) => [blocksZ[k], w])
      .filter(([z]) => z != null)
      .map(([z]) => z)
      .sort((a, b) => a - b);
    const need = growth.minBlocksAvailable ?? 2;
    if (vals.length >= need) {
      const mid = Math.floor(vals.length / 2);
      g = vals.length % 2 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2;
    }
  } else {
    if (coverage >= minCov) {
      let acc = 0;
      for (const [k, w] of Object.entries(weights)) if (w != null && blocksZ[k] != null) acc += blocksZ[k] * w;
      g = acc;
    }
  }
  const concentrationBlocked = maxW != null && maxW > 0.5 + 1e-6;
  return {
    g: g == null ? null : round(clip(g, -3, 3), 3),
    effectiveWeights: weights,
    coverage,
    available,
    maxEffectiveWeight: round(maxW, 4),
    concentrationBlocked,
  };
}

/** 블록을 하나 뺀 뒤의 G(빼보기·기여도). */
export function combineGrowthWithout(model, blocksZ, dropBlock) {
  const rest = {};
  for (const [k, v] of Object.entries(blocksZ)) if (k !== dropBlock) rest[k] = v;
  return combineGrowth(model, rest).g;
}
