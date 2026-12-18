/**
 * tools/lib/kosis-fallback.mjs — KOSIS 근원 CPI 연결 실패 시 한국 축 폴백 (2026-12-18 사용자 승인 B안)
 *
 * 왜 필요한가
 *  - 2026-12-18 아침 GitHub Actions 러너에서 kosis.kr:443 TCP 연결이 90초 타임아웃(curl 28)으로 막혀,
 *    build_cycle 이 근원 CPI 입력 없이 한국 물가축(I)을 결측으로 만든 cycle.json 을 만들었고,
 *    그 파일을 검사하는 테스트 3건(#76·#360·#412)이 실패해 **미국 축·시세 갱신까지 커밋되지 않았다**.
 *  - 원인은 우리 수집 코드가 아니라 외부 네트워크 차단이다. 그때 필요한 동작은 "새로 확정하지 않되,
 *    직전 커밋된 한국 축은 그대로 유지"다(워크플로 주석에 이미 적힌 '이전 값 유지' 취지와 같다).
 *
 * 규칙
 *  - 값을 지어내지 않는다: 헤드라인 CPI 대체·보간·추정 없음. 직전 파일의 한국 축을 그대로 돌려준다.
 *  - 새 국면을 확정하지 않는다: computedThisBuild=false, krSource.live=false, 사유를 남긴다.
 *  - 직전 값이 없으면 null 을 돌려주고, 호출자(build_cycle)가 빌드를 멈춘다(빈 축으로 확정하지 않는다).
 */

export const FALLBACK_NOTE =
  'KOSIS 근원 CPI 연결 실패(네트워크 차단·타임아웃) — 직전 data/cycle.json 의 한국 축을 그대로 유지했다. ' +
  '근원 입력이 없으므로 이번 빌드에서는 새 국면을 확정하지 않는다. 미국 축·시세는 정상 갱신.';

/** 직전 cycle.json 의 inflation 블록이 없을 때 쓰는 최소 표기(가용성 없음·확정 불가). */
function emptyInflation() {
  return {
    core: { available: false, source: null, series: 'DT_1J22007/QA', last: null, reason: 'KOSIS 근원 CPI 연결 실패 — 직전 값 유지(대체 없음)' },
    headlineReference: { source: '한국은행 ECOS 901Y009/0', last: null, role: '참고 표시 전용' },
    usableForConfirm: false,
    blockedReason: 'kosis_unreachable_prev_values_kept',
    fallbackBlocked: false,
    computedThisBuild: false,
    rule: '한국 헤드라인 CPI 를 근원 CPI 변수에 넣지 않는다(로드맵 90 0단계 P0).',
  };
}

/**
 * @param {{meta?: {krSource?: object}, kr?: {current?: object, rows?: any[], latest?: any, reference?: any, inflation?: object}}} prev
 * @returns {{rows: any[]|null, current: object, latest: any, reference: any, inflation: object, source: object}|null}
 */
export function kosisFallbackKr(prev) {
  const kr = prev && prev.kr;
  if (!kr || !kr.current) return null;
  const inflation = kr.inflation ? { ...kr.inflation, computedThisBuild: false } : emptyInflation();
  return {
    rows: kr.rows ?? null,
    current: kr.current,
    latest: kr.latest ?? null,
    reference: kr.reference ?? null,
    inflation,
    source: {
      ...((prev.meta && prev.meta.krSource) || {}),
      live: false,
      kosisLive: false,
      note: FALLBACK_NOTE,
    },
  };
}
