# 40R 구현·검증 보고 — 전략 P0 4건 · 경기 P0-1·2·3

- 실행: 2026-12-17 · 대상 `hyun920616/macro-cycle-etf` (기준 커밋 `94856f6` → 이번 배포 커밋은 아래 7절)
- 근거: 40R 조율안 v2(`r40-consensus.md`) · 팩트체크(`r40-factcheck.md`) · 사용자 첨부 지시서 v2
- 범위 밖(합의 D항): 경기 P1·P2, 전략 P2 — 12/31 이후 별도 트랙
- 불변 원칙(합의 E항): 1번 탭 실전 엔진(`legacy-excel`)·비중·주문, 36R·39R 동결 원장·판정 조건, v26 섀도우 지위, 실전 교체 미승인 — **전부 무변경**

---

## 1. 결론

| # | 요구 | 결과 |
|---|---|---|
| ① | O0 중복·월말 지연 — 원천 마지막 거래일 검증 전 pending, `원장ID+YYYY-MM` 중복 차단 | **완료** — 12/30·1/4·1/5 만 먼저 오면 **관측 0건 + pending 2026-12**(수정 전: 앵커 12/30). 12/31 도착 시 `exact`, 휴장이면 다음 달 3거래일 확인 후 `holiday_grace` 로 확정. 이미 기록된 월과 확인된 날짜가 다르면 **새 행 없이 충돌 차단**(사람 검토) |
| ② | MDD 결측 0% 통과 차단 · 수중 미회복 A4 통과 차단 | **완료** — `A1 = null(미검증)`(수정 전 `true`), 진행 중 수중 `A4 = null(우측 검열)`(수정 전 `months=40 → 통과`). 60개월 판정에서 게이트가 '미검증'이면 `closed_unverified`(종결 — 미검증, 승격 불가) |
| ③ | 36개월 = 중간 안전성 점검(승격 판정 아님), §6-3 표·코드·테스트 정합화 | **완료** — 36개월은 `interim_safety_only`(승격 후보·`log.final` 없음, 37개월부터 계속 기록). 60개월 최종에서만 승격 후보·종결. 사전등록 §6-3 표 정정(문턱·판정 시점 불변) |
| ④ | 결측 복구 멱등성 — 보류를 확정과 분리 | **완료** — `heldAttempts`(보류 이력)와 `observations`(확정) 분리. 복구 후 그 달 **확정 1건**, 재실행 **추가 0건**, 보간 없음 |
| ⑤ | 경기 P0-2 — 약함·충돌·결측은 확정 유지 | **완료** — '봄 확정 → CPI/PCE 충돌 겨울 후보 ×2' 가 **봄 유지**(수정 전 겨울 확정). 미국 60개월 내부 전환 **13회 → 2회** |
| ⑥ | 경기 P0-3 — 선행 단독은 '제한적 참고'·신규 확정 차단 | **완료** — 2026-10 한국은 `limitedReference=true`·`confirmable=false` → **미확정 유지**(수정 전 여름 확정) |
| ⑦ | 경기 P0-1 — 확정/후보/기준월/유사도 별도 필드, `Recession/침체` 노출 금지 | **완료** — `summarize.display`(확정 국면·이번 달 후보·기준월·유사도·공식 침체 판정 아님) + `SEASONS.winter` 영문/등급 정정 + 히어로에 `기준월 · 확정 국면(2022-04 확정 · 54개월 경과) · 이번 달 후보 · 확인 남은 개월 · 유사도 1위` |

## 2. 수정 전 결함 재현 (실행 기록)

`node tools/r40_repro.mjs` — 수정 전 코드(HEAD `94856f6`)에서의 출력:

```
①  12/30 + 1/4·1/5 먼저 도착(12/31 지연) 시 O0      앵커 2026-12-30 · 관측 ["2026-12-30"]
①  원장ID+YYYY-MM 중복(12/30 기록 뒤 12/31 확인)      차단 없음(날짜 키만 비교)
②  MDD 결측(null) A1 판정                          pass=true (0% 로 통과)
②  진행 중 수중 40개월 → A4                         months=40 (완료 구간처럼 계산) · ongoing 없음
③  36개월 게이트 통과+위기 존재                      decision=promotion_candidate → log.final 생성(원장 종료)
④  보류 후 같은 달 값 복구                          observations.some(o=>o.date===obsDate) 로 그 달 영구 skip → 확정 0건
⑤  봄 확정 → CPI/PCE 충돌 겨울 후보 ×2               최종 확정=winter · status=weak
⑥  한국 수출 7개월 연속 제외(선행 단독) → 확정        strength=strong · 확정=summer
⑦  확정/후보/기준월/유사도 별도 필드                  display=없음(한 덩어리)
⑧  미국 60개월 확정 국면 전환                       13회
⑧  한국 60개월 확정 국면 전환                       16회
```

수정 전 코드에서 `tests/round40-p0.test.js` 14건은 **12건 실패**(①·②·③·④·⑤·⑥·⑦ 계열), 불변성 2건은 통과였다.

## 3. 수정 후 결과 · 전후 수치

`node tools/r40_repro.mjs` (수정 후):

```
①  앵커 없음 · 관측 [] · pending 2026-12
①  중복 → 충돌 1건으로 차단·사람 검토
②  A1 pass=null (값이 없는 0% 통과 금지)
②  수중 40개월 · ongoing=true → A4 pass=null(우측 검열)
③  36개월 decision=interim_safety_only · 종결 없음
④  보류(heldAttempts)와 확정(observations) 분리 → 확정 1건·추가 0건
⑤  봄 유지(spring)
⑥  limitedReference=true · confirmable=false · 확정=null
⑦  확정=spring · 후보=autumn · 기준월=2026-10 · 유사도 4계절
```

`node tools/r40_cycle_impact.mjs` — 저장된 `data/cycle.json` 입력에 두 규칙을 각각 적용:

| 시장(60개월) | 확정 국면 전환 | 원신호→확정 탐지 시차(평균/최대) | 마지막 확정 |
|---|---|---|---|
| 미국 | **13회 → 2회** | 1.5개월/6 → **1.0개월/2** (표본 19 → 3) | winter → **spring**(2022-04 확정) |
| 한국 | **16회 → 9회** | 1.3개월/9 → **6.4개월/49** (표본 19 → 18) | spring → **summer** |

- 미국 60개월 중 **약한 신호 50개월**, CPI/PCE 충돌 13개월 — 종전에는 이 약한 달들이 국면을 바꿨다.
- 전환이 줄고 시차가 늘어난 것은 **의도된 결과**다(약함·충돌·결측이 확정을 못 바꾼다). 그 대신 화면은 `확정 국면`과 `이번 달 후보`를 따로 보여 주고, 확정이 오래됐으면 `(2022-04 확정 · 54개월 경과)`처럼 경과를 적는다.
- 한국 7개월(2026-04~10)은 **수출 축 제외 → 선행 단독**이라 '제한적 참고'로 강등됐다.

## 4. O0 · 원장 상태

`node tools/r39_kr_c1_shadow_log.mjs --status` (읽기 전용)

```
38R 마지막 관측일: 2026-12-16 · 그 이후 데이터: 0 (없음)
앵커 O0: 없음(기준 2026-12-31 이전)
상태: 관측 대기(...) · 전진 검증 대상 · 실전 적용 미승인 · 실전 교체 미승인 · 검증 개시 전 — 성과 판정 불가
관측 개월 수: 0 / 중간 심사 36 · 최종 60
관측 행: 0 · 앵커: 없음 · 판정 기록: 0 · 원장: 0 · 변경 이력: 0
결측 보류 이력(확정 아님): 0 건
```

- **0행 · 경과 0개월 · 평가 0건** — 12/17 기준 데이터가 2026-12-16 까지라 12월 마지막 거래일이 아직 없다(정상 대기). B-0 에 따라 **전략 P0 4건이 통과한 뒤에만** O0 를 기록하며, 12/31 기한을 이유로 예외·소급 기록하지 않는다.
- 36R 도 같은 월말 판정(`tools/lib/month-end.mjs`)을 쓰도록 맞췄다. 두 원장 SHA-256 은 이번 라운드에서 **한 바이트도 바뀌지 않았다**.

## 5. 테스트·검증

| 검증 | 결과 |
|---|---|
| `node --test tests/*.test.js` | **455 pass / 0 fail** (기준선 441 + 신규 14) |
| `python3 tools/check_cycle.py` | **240/240** · 가로 스크롤 0 · JS 오류 0 (390/844/768/1280) |
| `python3 tools/check_step3.py` | **160/160** · 가로 스크롤 0 · JS 오류 0 |
| `python3 tools/check_round19.py` | **34/34** |
| 불변성 — 1번 탭 골든 해시 | `fce4dadf…3164ec` 동일 (diff 0) |
| 불변성 — 36R/39R 원장·38R 픽스처 SHA-256 | `9e553756…`, `190c2a34…`, `b0590156…` 동일 |

## 6. 변경 파일

- 엔진·화면: `engine/cycle.js`(확정 계약·제한적 참고·4계절 표기·display 필드) · `app/app.js`(기준월/확정/후보/유사도 분리, 침체 표기 제거) · `app/engine.bundle.js`·`app/cycle-data.js`(재생성) · `app/sw.js`(캐시 v31)
- 원장 도구: `tools/lib/month-end.mjs`(신규) · `tools/r39_kr_c1_shadow_log.mjs` · `tools/r36_shadow_log.mjs` · `tools/record_shadow_month.mjs`
- 데이터: `data/cycle.json`(국면 재계산 — 원천 재수집 없음, `meta.seasonRule`·`reconfirmedAt` 기록)
- 도구(신규): `tools/r40_repro.mjs` · `tools/r40_cycle_impact.mjs` · `tools/rebuild_cycle_seasons.mjs`
- 문서: `docs/r40-baseline-441.md` · `docs/r40-traceability.md` · `docs/r40-p0-report.md` · `docs/r39-kr-c1-preregistration.md §6-3`
- 테스트: `tests/round40-p0.test.js`(신규 14) · `round39-c1-shadow`(36개월 계약) · `round39-followup`(보류·복구) · `round36-shadow-record`(기준 커밋 예외) · `round25`(이번 달 후보) · `cycle`(약신호 확정 금지) · sw 버전 표기 10개 파일

## 7. 배포

- 커밋: `{{COMMIT}}`
- 라이브: `https://hyun920616.github.io/macro-cycle-etf/app/` — HTTP 200 · 콘솔 오류 0 · 캐시 `macro-cycle-v31`
- 검증: {{LIVE}}
