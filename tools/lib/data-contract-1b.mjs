/**
 * tools/lib/data-contract-1b.mjs — 한·미 데이터 계약(1B) 검증기.
 *
 * 무엇을 하는가
 *  - `data/data-contract-1b.json`(계약 정의)을 읽어, (1) 계약 자체의 정합성, (2) 계약 ↔ 1A 실측
 *    (`data/macro-vintage-coverage.json`) 대조, (3) 월별 스냅숏(`data/macro-snapshots/YYYY-MM.json`)의
 *    필수 원천·지연 점검, (4) 데이터 레코드 한 건의 스키마·트랙·누설·대체 금지 규칙 검사를 순수 함수로 한다.
 *
 * 원칙(왜 이 파일이 있는가)
 *  - 로드맵 90 §1 은 "발표 전 사용·개정값 혼입 0건", "결측을 0·이웃 달로 메우지 않음", "미국 지표 대입으로
 *    빈티지 부족을 메우지 않음"을 요구한다. 문장만 있으면 지켜졌는지 알 수 없으므로 위반을 코드로 막는다.
 *  - 한국은 발표 시점 값이 없으므로(1A §5) `Track K-Rev`(참고 등급)와 `Track K-Live`(전진 스냅숏)로 나눈다.
 *    K-Rev 레코드가 채점에 섞이면 오류, K-Rev 에 없는 최초 공표일을 지어내면 오류다.
 *  - 관세청 수출은 개정 이력이 조회되지 않고 값이 현행화로 덮인다(1B 실측 `data/data-contract-1b-evidence.json`).
 *    그래서 한국 수출 레코드는 `publish_stage`(잠정/확정/재개정/연간확정)를 반드시 남긴다.
 *
 * 쓰지 않는 것
 *  - 이 모듈은 파일을 쓰지 않는다. `data/cycle.json`·`data/backtest.json`·원장·`app/*` 를 읽지도 않는다.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const CONTRACT_REL_PATH = 'data/data-contract-1b.json';
export const COVERAGE_REL_PATH = 'data/macro-vintage-coverage.json';
export const EVIDENCE_REL_PATH = 'data/data-contract-1b-evidence.json';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const MONTH_KEY = /^\d{4}-\d{2}$/;

export const REQUIRED_RECORD_FIELDS = [
  'country',
  'series_id',
  'source',
  'observation_period',
  'fetched_at',
  'timezone',
  'unit',
  'adjustment',
  'quality',
  'track',
  'publish_stage',
];

const finding = (code, severity, message, extra = {}) => ({ code, severity, message, ...extra });

/* ------------------------------------------------------------------ *
 * 읽기
 * ------------------------------------------------------------------ */

export function readJson(root, relPath) {
  return JSON.parse(fs.readFileSync(path.join(root, relPath), 'utf8'));
}

export function loadContract(root) {
  const contract = readJson(root, CONTRACT_REL_PATH);
  if (contract.schema !== 'macro-data-contract/v1') {
    throw new Error(`계약 스키마가 다르다: ${contract.schema}`);
  }
  return contract;
}

export function sha256File(absPath) {
  return crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex');
}

/** 모든 시리즈(미국·한국·수동)를 id 로 찾을 수 있게 한다. */
export function indexSeries(contract) {
  const map = new Map();
  const add = (list, group) => {
    for (const s of list || []) {
      if (map.has(s.id)) throw new Error(`계약에 시리즈 id 중복: ${s.id}`);
      map.set(s.id, { ...s, group });
    }
  };
  add(contract.series?.us, 'us');
  add(contract.series?.kr, 'kr');
  add(contract.series?.manual?.us, 'manual-us');
  add(contract.series?.manual?.kr, 'manual-kr');
  return map;
}

/* ------------------------------------------------------------------ *
 * (1) 계약 자체 정합성
 * ------------------------------------------------------------------ */

export function validateContractSelf(contract) {
  const out = [];
  if (!contract.version) out.push(finding('CONTRACT_SELF_INVALID', 'error', 'version 이 없다'));
  if (!contract.lockedAt || !ISO_DATE.test(contract.lockedAt)) {
    out.push(finding('CONTRACT_SELF_INVALID', 'error', 'lockedAt 이 YYYY-MM-DD 가 아니다'));
  }
  for (const f of ['US', 'KR']) {
    const c = contract.decisionCutoffs?.[f];
    if (!c?.timezone || !c?.rule) out.push(finding('CONTRACT_SELF_INVALID', 'error', `decisionCutoffs.${f} 누락`));
  }
  const rules = contract.rules || [];
  const codes = new Set(rules.map((r) => r.code));
  if (codes.size !== rules.length) out.push(finding('CONTRACT_SELF_INVALID', 'error', '규칙 코드가 중복됐다'));
  for (const rule of rules) {
    if (!['error', 'warn'].includes(rule.severity)) {
      out.push(finding('CONTRACT_SELF_INVALID', 'error', `규칙 ${rule.id} 의 severity 가 error/warn 이 아니다`));
    }
  }
  const trackNames = Object.keys(contract.tracks || {});
  let map;
  try {
    map = indexSeries(contract);
  } catch (e) {
    out.push(finding('CONTRACT_SELF_INVALID', 'error', e.message));
    return out;
  }
  for (const [id, spec] of map) {
    if (!spec.vintageTrack) out.push(finding('CONTRACT_SELF_INVALID', 'error', `${id}: vintageTrack 없음`));
    else if (!trackNames.includes(spec.vintageTrack)) {
      out.push(finding('CONTRACT_SELF_INVALID', 'error', `${id}: 계약에 없는 트랙 ${spec.vintageTrack}`));
    }
    if (!spec.country) out.push(finding('CONTRACT_SELF_INVALID', 'error', `${id}: country 없음`));
    if (!spec.unit) out.push(finding('CONTRACT_SELF_INVALID', 'error', `${id}: unit 없음`));
    if (spec.group !== 'manual-us' && spec.group !== 'manual-kr' && !spec.publishLagSlaDays) {
      out.push(finding('CONTRACT_SELF_INVALID', 'error', `${id}: publishLagSlaDays 없음`));
    }
  }
  // 근원/헤드라인 분리
  const core = contract.coreInflationRule?.coreSeriesIds || [];
  const headline = contract.coreInflationRule?.headlineSeriesIds || [];
  for (const id of core) {
    if (!map.has(id)) out.push(finding('CONTRACT_SELF_INVALID', 'error', `근원 시리즈 ${id} 가 계약에 없다`));
  }
  for (const id of headline) {
    if (!map.has(id)) out.push(finding('CONTRACT_SELF_INVALID', 'error', `헤드라인 시리즈 ${id} 가 계약에 없다`));
  }
  for (const id of core) {
    if (headline.includes(id)) out.push(finding('CONTRACT_SELF_INVALID', 'error', `${id} 가 근원이면서 헤드라인이다`));
  }
  const coreSpecs = core.map((id) => map.get(id)).filter(Boolean);
  if (coreSpecs.length === 2 && !coreSpecs.every((s) => s.group === 'us')) {
    // 미국은 CPI·PCE 두 축, 한국은 KOSIS 한 축 — 나라별 근원 축이 섞이지 않았는지
    const groups = new Set(coreSpecs.map((s) => s.group));
    if (groups.size > 1) out.push(finding('CONTRACT_SELF_INVALID', 'error', '근원 CPI 축이 한 나라에만 있어야 한다'));
  }
  // 채점 금지 트랙
  const krevScorable = [...map.values()].filter((s) => s.vintageTrack === 'K-REV' && s.scoringEligible);
  if (krevScorable.length) {
    out.push(finding('CONTRACT_SELF_INVALID', 'error', `K-REV 시리즈가 채점 가능으로 표시됐다: ${krevScorable.map((s) => s.id).join(',')}`));
  }
  if (contract.scoringPolicy?.krScoringAllowed !== false) {
    out.push(finding('CONTRACT_SELF_INVALID', 'error', '한국 채점은 K-Live 12회 전까지 금지여야 한다'));
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * (2) 1A 실측 ↔ 계약 대조
 * ------------------------------------------------------------------ */

export function reconcileCoverage(contract, coverage) {
  const out = [];
  const map = indexSeries(contract);
  const covUs = new Set((coverage.us || []).map((s) => s.series));
  const covKr = new Set((coverage.kr || []).map((s) => s.id));

  const contractUs = (contract.series.us || []).map((s) => s.id);
  for (const id of contractUs) {
    if (!covUs.has(id)) {
      out.push(finding('CONTRACT_COVERAGE_MISMATCH', 'error', `계약 미국 시리즈 ${id} 가 1A 실측에 없다`, { seriesId: id }));
    }
  }
  for (const id of covUs) {
    if (!map.has(id)) {
      out.push(finding('CONTRACT_COVERAGE_MISMATCH', 'error', `1A 실측 미국 시리즈 ${id} 가 계약에 없다`, { seriesId: id }));
    }
  }
  const contractKr = (contract.series.kr || []).map((s) => s.id);
  for (const id of contractKr) {
    if (!covKr.has(id)) {
      out.push(finding('CONTRACT_COVERAGE_MISMATCH', 'error', `계약 한국 시리즈 ${id} 가 1A 실측에 없다`, { seriesId: id }));
    }
  }
  for (const id of covKr) {
    if (!contractKr.includes(id) && !(map.has(id) && map.get(id).group === 'us')) {
      out.push(finding('CONTRACT_COVERAGE_MISMATCH', 'error', `1A 실측 한국 시리즈 ${id} 가 계약에 없다`, { seriesId: id }));
    }
  }
  return out;
}

export function validateCoverage(contract, coverage) {
  const out = [];
  const covUs = new Map((coverage.us || []).map((s) => [s.series, s]));
  for (const spec of contract.series.us || []) {
    const c = covUs.get(spec.id);
    if (!c) continue;
    const w = c.windows?.[0];
    if (!w) {
      out.push(finding('CONTRACT_COVERAGE_MISMATCH', 'error', `${spec.id}: 120개월 창 실측이 없다`, { seriesId: spec.id }));
      continue;
    }
    const pct = Number(w.coveragePct);
    if (spec.requiredForG1 && !(pct >= 95)) {
      out.push(
        finding('CONTRACT_COVERAGE_BELOW_FLOOR', 'error', `필수 시리즈 ${spec.id} 복원률 ${pct}% < 95% (G-1 미달)`, {
          seriesId: spec.id,
          observedPct: pct,
        }),
      );
    }
    if (spec.publishLagSlaDays && Number(w.maxLagDays) > Number(spec.publishLagSlaDays)) {
      out.push(
        finding('CONTRACT_SLA_INCONSISTENT', 'warn', `${spec.id}: SLA ${spec.publishLagSlaDays}일 < 실측 지연상한 ${w.maxLagDays}일`, {
          seriesId: spec.id,
        }),
      );
    }
    if (spec.vintageTrack === 'US-ALFRED' && Boolean(w.qualified95) !== Boolean(spec.vintageEligible)) {
      out.push(
        finding('CONTRACT_COVERAGE_MISMATCH', 'error', `${spec.id}: vintageEligible(${spec.vintageEligible}) 가 실측 95%(${w.qualified95}) 와 다르다`, {
          seriesId: spec.id,
        }),
      );
    }
  }
  const covKr = new Map((coverage.kr || []).map((s) => [s.id, s]));
  for (const spec of contract.series.kr || []) {
    const c = covKr.get(spec.id);
    if (!c) continue;
    /* FRED(OECD) 경유 한국 계열은 빈티지 유무를 미국 표(ALFRED 실측)로 판정한다.
     * 1A 한국 표는 이 계열을 vintageAvailable=false 로 적었지만, 같은 계열을 미국 표에서는 89.2% 로 쟀다.
     * 계약은 측정값을 따르고, 이 불일치는 1B 문서에 사실로 남긴다. */
    const fredId = spec.id.startsWith('FRED ') ? spec.id.slice(5) : null;
    if (fredId) {
      const us = covUs.get(fredId);
      if (!us) {
        out.push(finding('CONTRACT_COVERAGE_MISMATCH', 'error', `${spec.id}: 미국 표에 같은 계열(${fredId}) 실측이 없다`, { seriesId: spec.id }));
        continue;
      }
      const qualified = Boolean(us.windows?.[0]?.qualified95);
      if (Boolean(spec.vintageEligible) !== qualified) {
        out.push(
          finding('CONTRACT_COVERAGE_MISMATCH', 'error', `${spec.id}: vintageEligible(${spec.vintageEligible}) 가 ALFRED 실측 95%(${qualified}) 와 다르다`, {
            seriesId: spec.id,
          }),
        );
      }
      continue;
    }
    if (spec.vintageAvailable && !c.vintageAvailable) {
      out.push(finding('CONTRACT_COVERAGE_MISMATCH', 'error', `${spec.id}: 계약은 빈티지 있음, 실측은 없음`, { seriesId: spec.id }));
    }
    if (!spec.vintageAvailable && c.vintageAvailable) {
      out.push(finding('CONTRACT_COVERAGE_MISMATCH', 'error', `${spec.id}: 계약은 빈티지 없음, 실측은 있음`, { seriesId: spec.id }));
    }
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * (3) 스냅숏 점검 (K-Live)
 * ------------------------------------------------------------------ */

export function validateSnapshot(contract, snapshot) {
  const out = [];
  const sources = snapshot.sources || [];
  if (!sources.length) {
    out.push(finding('CONTRACT_SNAPSHOT_MISSING_SERIES', 'error', '스냅숏에 원천이 하나도 없다'));
    return out;
  }
  for (const spec of contract.series.kr || []) {
    if (!spec.requiredInput) continue;
    const prefix = spec.snapshotPrefix;
    if (!prefix) {
      out.push(finding('CONTRACT_SNAPSHOT_MISSING_SERIES', 'error', `${spec.id}: snapshotPrefix 가 계약에 없다`, { seriesId: spec.id }));
      continue;
    }
    const hits = sources.filter((s) => String(s.id).startsWith(prefix));
    if (!hits.length) {
      out.push(
        finding('CONTRACT_SNAPSHOT_MISSING_SERIES', 'error', `${spec.id}: 스냅숏 ${snapshot.month} 에 원천 ${prefix}… 가 없다`, {
          seriesId: spec.id,
        }),
      );
      continue;
    }
    const lags = hits.map((h) => h.lagMonths).filter((v) => v != null);
    if (!lags.length) continue;
    const worst = Math.max(...lags);
    if (spec.publishLagSlaMaxMonths != null && worst > spec.publishLagSlaMaxMonths) {
      out.push(
        finding(
          'CONTRACT_SNAPSHOT_LAG_BREACH',
          'warn',
          `${spec.id}: 스냅숏 관측 지연 ${worst}개월 > SLA ${spec.publishLagSlaMaxMonths}개월`,
          { seriesId: spec.id, observedLagMonths: worst },
        ),
      );
    }
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * (4) 레코드 검증
 * ------------------------------------------------------------------ */

function periodEndDate(period) {
  if (MONTH_KEY.test(period)) {
    const [y, m] = period.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0));
    return last;
  }
  if (ISO_DATE.test(period)) return new Date(`${period}T00:00:00Z`);
  return null;
}

function addDays(date, days) {
  return new Date(date.getTime() + days * 86400000);
}

/**
 * 레코드 한 건.
 * opts.cutoffAt — 그 달 의사결정 컷오프(ISO). 주면 누설 검사를 한다.
 * opts.now — SLA 경과 검사 기준 시각(ISO). 주면 공표 시차 검사를 한다.
 */
export function validateRecord(contract, record, opts = {}) {
  const out = [];
  const map = indexSeries(contract);
  const spec = map.get(record?.series_id);
  if (!spec) {
    out.push(finding('CONTRACT_UNKNOWN_SERIES', 'error', `계약에 없는 시리즈: ${record?.series_id}`, { field: 'series_id' }));
    return out;
  }
  const id = spec.id;

  // 필수 필드
  for (const f of REQUIRED_RECORD_FIELDS) {
    if (record[f] == null || record[f] === '') {
      out.push(finding('CONTRACT_RECORD_FIELD_MISSING', 'error', `${id}: 필수 필드 ${f} 없음`, { seriesId: id, field: f }));
    }
  }
  if (!('value' in record)) {
    out.push(finding('CONTRACT_RECORD_FIELD_MISSING', 'error', `${id}: 필수 필드 value 없음`, { seriesId: id, field: 'value' }));
  }
  if (record.observation_period != null && !MONTH_KEY.test(record.observation_period) && !ISO_DATE.test(record.observation_period)) {
    out.push(finding('CONTRACT_RECORD_FIELD_MISSING', 'error', `${id}: observation_period 형식(${record.observation_period})`, { seriesId: id, field: 'observation_period' }));
  }
  if (record.fetched_at != null && !ISO_DATETIME.test(record.fetched_at)) {
    out.push(finding('CONTRACT_RECORD_FIELD_MISSING', 'error', `${id}: fetched_at 이 ISO 8601 이 아니다`, { seriesId: id, field: 'fetched_at' }));
  }

  // 나라·트랙·단위
  if (record.country && record.country !== spec.country) {
    out.push(finding('CONTRACT_COUNTRY_MISMATCH', 'error', `${id}: country ${record.country} ≠ 계약 ${spec.country}`, { seriesId: id, field: 'country' }));
  }
  /* 같은 한국 시리즈를 과거에는 K-REV(개정치), 2027-01 발표분부터는 K-LIVE(전진 스냅숏)로 기록한다.
   * 그래서 K-REV 시리즈에는 K-LIVE 레코드를 허용하고, 규칙은 레코드가 선언한 트랙을 기준으로 적용한다. */
  const allowedTracks = spec.vintageTrack === 'K-REV' ? ['K-REV', 'K-LIVE'] : [spec.vintageTrack];
  const track = record.track || spec.vintageTrack;
  if (record.track && !allowedTracks.includes(record.track)) {
    out.push(finding('CONTRACT_TRACK_MISMATCH', 'error', `${id}: track ${record.track} ∉ 계약 허용 ${allowedTracks.join('|')}`, { seriesId: id, field: 'track' }));
  }
  if (record.unit && record.unit !== spec.unit) {
    out.push(finding('CONTRACT_UNIT_MISMATCH', 'error', `${id}: unit ${record.unit} ≠ 계약 ${spec.unit}`, { seriesId: id, field: 'unit' }));
  }
  if (record.adjustment && spec.adjustment && record.adjustment !== spec.adjustment) {
    out.push(
      finding('CONTRACT_ADJUSTMENT_MISMATCH', 'warn', `${id}: adjustment ${record.adjustment} ≠ 계약 ${spec.adjustment}`, {
        seriesId: id,
        field: 'adjustment',
      }),
    );
  }

  // 결측 대체 금지
  const filled = record.fill ?? record.filled ?? record.fill_value;
  if (record.value == null && filled != null) {
    out.push(finding('CONTRACT_FILL_FORBIDDEN', 'error', `${id}: 결측을 ${JSON.stringify(filled)} 로 채웠다`, { seriesId: id, field: 'value' }));
  }
  if (record.value != null && (record.fill != null || record.filled === true)) {
    out.push(finding('CONTRACT_FILL_FORBIDDEN', 'error', `${id}: 대체값을 실제값처럼 표시했다`, { seriesId: id, field: 'value' }));
  }
  if (record.value == null && record.quality !== 'missing') {
    out.push(finding('CONTRACT_FILL_FORBIDDEN', 'error', `${id}: value 가 null 인데 quality=${record.quality} (missing 이어야 한다)`, { seriesId: id, field: 'quality' }));
  }
  if (record.proxy != null) {
    out.push(finding('CONTRACT_FILL_FORBIDDEN', 'error', `${id}: 대체(proxy) 입력은 판정 입력으로 쓸 수 없다`, { seriesId: id, field: 'proxy' }));
  }
  if (record.value != null && !Number.isFinite(Number(record.value))) {
    out.push(finding('CONTRACT_RECORD_FIELD_MISSING', 'error', `${id}: value 가 숫자가 아니다`, { seriesId: id, field: 'value' }));
  }

  // 근원/헤드라인
  const headline = contract.coreInflationRule?.headlineSeriesIds || [];
  if (record.role === 'core_inflation' && headline.includes(id)) {
    out.push(finding('CONTRACT_HEADLINE_AS_CORE', 'error', `${id}: 헤드라인 물가를 근원 자리에 넣었다`, { seriesId: id }));
  }
  if (record.role === 'core_inflation' && !(contract.coreInflationRule?.coreSeriesIds || []).includes(id)) {
    out.push(finding('CONTRACT_HEADLINE_AS_CORE', 'error', `${id}: 근원 축이 아닌 시리즈를 core_inflation 으로 썼다`, { seriesId: id }));
  }

  // 나라 대체
  if (record.role === 'kr_input' && spec.country !== 'KR') {
    out.push(finding('CONTRACT_CROSS_COUNTRY_SUBSTITUTE', 'error', `${id}: 한국 입력 자리에 다른 나라 시리즈를 넣었다`, { seriesId: id }));
  }
  if (record.substituteFor && record.substituteFor !== id) {
    const target = map.get(record.substituteFor);
    if (target && target.country !== spec.country) {
      out.push(
        finding('CONTRACT_CROSS_COUNTRY_SUBSTITUTE', 'error', `${id} 를 ${record.substituteFor} 대신 쓰려 했다(나라가 다르다)`, {
          seriesId: id,
        }),
      );
    }
    if (target && target.id === record.substituteFor && target.unit !== spec.unit) {
      out.push(finding('CONTRACT_FILL_FORBIDDEN', 'error', `${id} 를 ${record.substituteFor} 대신 쓰려 했다(단위가 다르다)`, { seriesId: id }));
    }
  }

  // 트랙별 규칙(레코드가 선언한 트랙 기준)
  if (track === 'US-ALFRED') {
    if (!ISO_DATE.test(String(record.first_available_at))) {
      out.push(
        finding('CONTRACT_FIRST_AVAILABLE_MISSING', 'error', `${id}: US-ALFRED 는 first_available_at(YYYY-MM-DD) 이 필요하다`, {
          seriesId: id,
          field: 'first_available_at',
        }),
      );
    }
    if (!ISO_DATE.test(String(record.vintage_at))) {
      out.push(
        finding('CONTRACT_FIRST_AVAILABLE_MISSING', 'error', `${id}: US-ALFRED 는 vintage_at(YYYY-MM-DD) 이 필요하다`, {
          seriesId: id,
          field: 'vintage_at',
        }),
      );
    }
    if (opts.cutoffAt) {
      const cut = new Date(opts.cutoffAt);
      for (const field of ['first_available_at', 'vintage_at']) {
        const v = record[field];
        if (ISO_DATE.test(String(v)) && new Date(`${v}T23:59:59Z`) > cut) {
          out.push(
            finding('CONTRACT_PRE_RELEASE_USE', 'error', `${id}: ${field} ${v} 가 컷오프 ${opts.cutoffAt} 이후다(발표 전 값)`, {
              seriesId: id,
              field,
            }),
          );
        }
      }
    }
  }
  if (track === 'K-REV') {
    if (record.first_available_at != null) {
      out.push(
        finding('CONTRACT_FIRST_AVAILABLE_FABRICATED', 'error', `${id}: K-REV 는 first_available_at 이 null 이어야 한다(공개 자료에 없는 날짜)`, {
          seriesId: id,
          field: 'first_available_at',
        }),
      );
    }
    if (record.scored === true) {
      out.push(finding('CONTRACT_KREV_SCORED', 'error', `${id}: K-REV 레코드로 점수를 내면 안 된다`, { seriesId: id }));
    }
    if (spec.revisionPolicy?.publishStageRequired && record.publish_stage === 'not_applicable') {
      out.push(
        finding('CONTRACT_PUBLISH_STAGE_MISSING', 'error', `${id}: 공표 판(잠정/확정/재개정)을 남겨야 한다`, {
          seriesId: id,
          field: 'publish_stage',
        }),
      );
    }
    const allowedStages = spec.revisionPolicy?.stages || [];
    if (record.publish_stage && record.publish_stage !== 'not_applicable' && allowedStages.length && !allowedStages.includes(record.publish_stage)) {
      out.push(
        finding('CONTRACT_PUBLISH_STAGE_MISSING', 'warn', `${id}: 계약에 없는 공표 판 ${record.publish_stage}`, { seriesId: id, field: 'publish_stage' }),
      );
    }
  }
  if (track === 'K-LIVE') {
    if (!record.snapshot_hash) {
      out.push(finding('CONTRACT_SNAPSHOT_HASH_MISSING', 'error', `${id}: K-LIVE 는 snapshot_hash 가 필요하다`, { seriesId: id, field: 'snapshot_hash' }));
    }
    if (record.first_available_at != null && record.fetched_at && String(record.first_available_at) !== String(record.fetched_at).slice(0, 10)) {
      out.push(
        finding('CONTRACT_FIRST_AVAILABLE_MISSING', 'warn', `${id}: K-LIVE 의 first_available_at 은 캡처일이어야 한다`, {
          seriesId: id,
          field: 'first_available_at',
        }),
      );
    }
  }
  if (track === 'MANUAL-REF' && record.scored === true) {
    out.push(finding('CONTRACT_KREV_SCORED', 'error', `${id}: 수동 입력 레코드로 점수를 내면 안 된다`, { seriesId: id }));
  }

  // 빈티지 이력 주장
  if (record.vintageHistory === true && spec.revisionPolicy?.historyAvailable === false) {
    out.push(
      finding('CONTRACT_VINTAGE_CLAIM_UNSUPPORTED', 'error', `${id}: 이 시리즈는 개정 이력이 제공되지 않는다`, { seriesId: id }),
    );
  }

  // 직전 값 사용
  const carried = Number(record.carriedMonths ?? 0);
  if (Number.isFinite(carried) && spec.carryMaxMonths != null && carried > spec.carryMaxMonths) {
    out.push(
      finding('CONTRACT_CARRY_EXCEEDED', 'error', `${id}: 직전 값 ${carried}개월 사용 > 한도 ${spec.carryMaxMonths}개월`, {
        seriesId: id,
        field: 'carriedMonths',
      }),
    );
  }

  // 공표 시차 SLA
  if (opts.now && record.value == null && spec.publishLagSlaDays) {
    const end = periodEndDate(record.observation_period);
    if (end) {
      const due = addDays(end, Number(spec.publishLagSlaDays));
      if (new Date(opts.now) > due) {
        out.push(
          finding('CONTRACT_SLA_BREACH', 'warn', `${id}: ${record.observation_period} 값이 SLA(${spec.publishLagSlaDays}일) 안에 없다`, {
            seriesId: id,
          }),
        );
      }
    }
  }
  return out;
}

export function validateRecords(contract, records, opts = {}) {
  const out = [];
  for (const r of records || []) out.push(...validateRecord(contract, r, opts));
  return out;
}

/* ------------------------------------------------------------------ *
 * (5) 증거 해시
 * ------------------------------------------------------------------ */

export function verifyEvidenceHashes(contract, root) {
  const out = [];
  for (const [name, ref] of Object.entries(contract.evidenceRefs || {})) {
    if (!ref?.path || !ref.sha256) continue;
    const abs = path.join(root, ref.path);
    const severity = ref.optional ? 'warn' : 'error';
    if (!fs.existsSync(abs)) {
      out.push(finding('CONTRACT_EVIDENCE_HASH_MISMATCH', severity, `증거 파일 없음: ${ref.path}`, { ref: name, path: ref.path }));
      continue;
    }
    const actual = sha256File(abs);
    if (actual !== ref.sha256) {
      out.push(
        finding('CONTRACT_EVIDENCE_HASH_MISMATCH', severity, `증거 파일 해시 불일치: ${ref.path} (계약 ${ref.sha256.slice(0, 12)}… ≠ 실제 ${actual.slice(0, 12)}…)`, {
          ref: name,
          path: ref.path,
        }),
      );
    }
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 요약·출력
 * ------------------------------------------------------------------ */

export function summarize(findings) {
  const errors = findings.filter((f) => f.severity === 'error').length;
  const warnings = findings.filter((f) => f.severity === 'warn').length;
  return { errors, warnings, ok: errors === 0, total: findings.length };
}

export function formatFinding(f) {
  const tag = f.severity === 'error' ? '❌' : '⚠️ ';
  return `${tag} [${f.code}] ${f.message}`;
}

export function formatFindings(findings) {
  if (!findings.length) return '계약 위반 0건';
  return findings.map(formatFinding).join('\n');
}
