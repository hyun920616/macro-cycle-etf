# 40R 요구사항 — 원장·문서 — 테스트 추적표

- 작성: 2026-12-17 · 근거: `handoffs/💬-40라운드-astra-ultra-통합-지시서-v2-팩트체크-5자-토론/r40-consensus.md` 조율안 v2(B-0 ~ B-6, F항)
- 상태 표기: **✅ 구현·검증 완료** / ⏸ 범위 제외(12/31 이후 별도 트랙)

| # | 요구사항(합의안) | 구현 위치 | 원장·문서(기록) | 테스트(잠금) | 상태 |
|---|---|---|---|---|---|
| B-0 | 전략 P0 4건 수정·회귀 통과가 **O0 기록의 필수 선행조건**. 통과 전에는 O0 보류, 12/31 기한 이유 예외·소급 기록 금지 | `tools/record_shadow_month.mjs`(pending 상태), `tools/lib/month-end.mjs`(월말 검증) | `data/shadow-month-status-{36r,39r}.json`(stateHistory `pending`→`validated`→`final`), 이 문서 | `round40-p0 ①`, `round39-followup ⑨`(pending→validated→final) | ✅ |
| B-1 ① | O0 중복·월말 지연 — **원천 마지막 거래일 검증 전 pending**, `원장ID + YYYY-MM` 중복 차단 | `tools/lib/month-end.mjs`(`resolveMonthEnds`·`verifyMonthEnd`·`diagnoseRecordedMonths`), `tools/r39_kr_c1_shadow_log.mjs`(`r39ShadowDates`·`r39Update`), `tools/r36_shadow_log.mjs` | 원장 `anchor.verification`, `pendingMonth`, run log `scheduleStatus` | `round40-p0 ①`·`①-b`, `round39-followup ⑦`(중복 월·앵커) | ✅ |
| B-1 ② | MDD 결측 0% 통과 차단 · 수중 미회복(우측 검열) A4 통과 차단 · 기간 연장 우회 금지 | `r39GateSummary`(A1/A4 null 처리·`unverified` 코드), `r39LongestUnderwater`(`ongoing`), `r39CheckEarlyStop` | 원장 `thresholds.checkpoints.a4RightCensoring`, `evaluations`(미검증 사유) | `round40-p0 ②`(2건), `round39-c1-shadow ⑥` | ✅ |
| B-1 ③ | 36개월 판정 계약 = **중간 안전성 점검**(승격 판정 아님) · 표·코드·테스트 3자 정합화 · 37개월 계속 기록 · 조기 승격 차단 | `r39DecidePromotion`(`interim_safety_only`), `r39TerminalOutcome`, `r39Update` | `docs/r39-kr-c1-preregistration.md §6-3`(정리안 전문: `docs/r40-baseline-441.md §2`) | `round40-p0 ③`, `round39-c1-shadow ④·⑥` | ✅ |
| B-1 ④ | 결측 복구 멱등성 — 보류를 확정과 **별도 이력**으로, 복구 후 그 달 확정 1건·추가 확정 0건, 보간 금지 | `r39Update`(`heldAttempts`), `r39MonthsToRecord`, `record_shadow_month`(held 인식) | 원장 `heldAttempts`, `changeLog`(`observation_held`) | `round40-p0 ④`, `round39-followup ⑫`(복구→확정 1건→3회차 0건) | ✅ |
| B-1 ⑤ | 경기 P0-2 — 약함·CPI/PCE 충돌·결측은 확정 유지, **유효+강한 2개월 연속만 확정**, 결측은 연속 초기화 | `engine/cycle.js` `confirmSeasons` | `data/cycle.json` `meta.seasonRule`, 60개월 전환 전후: `docs/r40-p0-report.md §3` | `round40-p0 ⑤`(3건), `tests/cycle.test.js` | ✅ |
| B-1 ⑥ | 경기 P0-3 — 선행 단독(`g = leadZ`)이면 **제한적 참고**로 강등·신규 확정 차단 | `engine/cycle.js` `classifySides`(`limitedReference`·`confirmable`) | `data/cycle.json` `current.limitedReference`, 행 `why` 문장 | `round40-p0 ⑥` | ✅ |
| B-1 ⑥ | 경기 P0-1 — 확정/후보/기준월/유사도를 **별도 필드**로 강제, 비경계일 `Recession`·`침체` 노출 금지 | `engine/cycle.js`(`SEASONS.winter`·`SEASON_SCOPE_NOTE`·`summarize.display`), `app/app.js`(`cySplitLine`·`cyScopeNote`·`cyPctNote`) | `data/cycle.json` `current.display` | `round40-p0 ⑦`(2건), `round25 ④`, `tools/check_cycle.py` | ✅ |
| F ① | 결함별 **실패 재현 테스트 먼저**(수정 전 실패 확인) | `tests/round40-p0.test.js`(신규 14건) | `docs/r40-p0-report.md §2`(수정 전 실행 결과) | 자기 자신 | ✅ |
| F ② | **441 기준선 대조표 + §6-3 정리안** | — | `docs/r40-baseline-441.md` | — | ✅ |
| F ③ | 요구사항-원장-테스트 **추적표** | — | 이 문서 | — | ✅ |
| F ④ | **불변성 테스트** — 1번 탭 비중·주문 diff 0, 36R·39R 원장 SHA-256 | `tests/round40-p0.test.js ⑧`(골든 해시 `fce4dadf…`, 원장 해시 3종) | 이 문서 §불변성 | `round40-p0 ⑧`(2건), `golden-excel.test.js` | ✅ |
| F ⑤ | 전후 보고 — 60개월 전환 13회 → 수정 후, O0 상태(1행·경과 0개월·평가 0건은 정상 통과 시) | `tools/r40_cycle_impact.mjs`, `tools/r40_repro.mjs` | `docs/r40-p0-report.md §2·§3` | — | ✅ |
| D | 경기 P1·P2, 전략 P2는 **이번 범위 제외**(12/31 이후) | 변경 없음 | — | — | ⏸ |
| E | 1번 탭 실전 엔진·비중·주문, 36R·39R 동결 원장·판정 조건, v26 섀도우 지위, 실전 교체 미승인 유지 | 변경 없음(원장 SHA-256 동일) | `data/r36-shadow-log.json`·`r39-kr-c1-shadow-log.json` 해시 | `round40-p0 ⑧` | ✅ |

## 불변성 잠금 값

| 대상 | SHA-256 |
|---|---|
| 1번 탭 `runModel` 출력(3계좌 국면·게이트·위험·단계, `excelInput`) | `fce4dadfbe41692ba30b4c930a2bae74a5f001b6089260be0352c3a8383164ec` |
| `data/r36-shadow-log.json` | `9e5537564e280c2dd119d217af0677f075f57ede03cd568270ec52bf12ac5c11` |
| `data/r39-kr-c1-shadow-log.json` | `190c2a34cd544578cfcc654880e53bfa1dc25ec4752b6dbdbba92d331f97ed21` |
| `data/r39-kr-c1-shadow-baseline.json` | `b0590156767acedc2ac7805d831dd6d267c381215c8f0601ab25134457fe2a07` |

- 위 값은 40R 착수 시점(HEAD `94856f6`)의 값이며, `tests/round40-p0.test.js ⑧` 이 상수로 잠근다.
- 39R 원장의 현재 상태: `observationCount 0` · `anchor null` · `observations []` · `evaluations []` · `final null` · `liveReplacementApproved false`.
