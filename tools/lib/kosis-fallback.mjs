/**
 * tools/lib/kosis-fallback.mjs — 한국 근원 CPI 수집 실패 시 한국 축 폴백 (2026-12-18 사용자 승인 B안)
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
import { describeAttempts } from './kr-core-cpi.mjs';

const KEPT =
  ' — 직전 data/cycle.json 의 한국 축을 그대로 유지했다. ' +
  '근원 입력이 없으므로 이번 빌드에서는 새 국면을 확정하지 않는다. 미국 축·시세는 정상 갱신.';

export const FALLBACK_NOTE = `한국 근원 CPI 수집 실패(원천별 사유 없음)${KEPT}`;

/**
 * 실제 실패 사유로 안내 문구를 만든다.
 *  예전에는 사유와 상관없이 '네트워크 차단·타임아웃'이라고 적었다. 실제로는 2026-12-18 개편으로 통계표가 없어져
 *  err 21 이 오고 있었는데, 화면과 기록이 모두 네트워크 문제라고 말해 원인을 찾을 수 없었다.
 */
export function fallbackNote(failure = null) {
  const why = describeAttempts((failure?.attempts ?? []).filter((a) => !a.ok));
  return why ? `한국 근원 CPI 수집 실패(${why})${KEPT}` : FALLBACK_NOTE;
}

/** 직전 cycle.json 의 inflation 블록이 없을 때 쓰는 최소 표기(가용성 없음·확정 불가). */
function emptyInflation() {
  return {
    core: { available: false, source: null, series: null, last: null, reason: '근원 CPI 수집 실패 — 직전 값 유지(대체 없음)' },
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
 * @param {{attempts?: {source:string, ok:boolean, kind?:string, code?:string, message?:string}[]}|null} [failure] 이번 빌드의 원천별 실패 사유
 * @returns {{rows: any[]|null, current: object, latest: any, reference: any, inflation: object, source: object}|null}
 */
export function kosisFallbackKr(prev, failure = null) {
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
      note: fallbackNote(failure),
      ...(failure?.attempts?.length ? { attempts: failure.attempts } : {}),
    },
  };
}
