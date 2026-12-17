# 40R 기준선 대조표 (441) 과 §6-3 정리안

- 작성: 2026-12-17 · 대상 저장소 `hyun920616/macro-cycle-etf` · 기준 커밋 **`94856f6`**(40R 직전 main)
- 근거 문서: `handoffs/💬-40라운드-astra-ultra-통합-지시서-v2-팩트체크-5자-토론/r40-consensus.md`(조율안 v2) · 같은 폴더 `r40-factcheck.md`
- 사용자 첨부 지시서: `attachments/2026-12-17/macro-cycle-etf-developer-handoff-v2.md-*.txt`
- 실행 명령: `node --test tests/*.test.js` (Node v22.14) · `python3 tools/check_cycle.py` · `python3 tools/check_step3.py` · `python3 tools/check_round19.py`

---

## 1. 기준선 확인 (수정 전)

| 항목 | 값 | 비고 |
|---|---|---|
| 전체 테스트 | **441 pass / 0 fail** (4.99~6.1s) | 40R 조율안 A항의 '기준선 441'과 일치 |
| 지시서의 "선별 테스트 199건" | **불일치** | 이 저장소 전체 실행 수는 441 — 지시서 문구를 40R에서 441로 정정 |
| 36R·39R 전진 원장 | 0개월 · 앵커 없음 · 평가 0건 · 실전 미승인 | `data/r36-shadow-log.json`, `data/r39-kr-c1-shadow-log.json` |
| 1번 탭 실전 엔진 | `legacy-excel` | `engine/model.js` `EXEC_RULES`, 골든 해시로 잠금 |

### 파일별 테스트 건수 (수정 후 = 455)

| 파일 | 건수 | 40R 변경 |
|---|---:|---|
| cycle.test.js | 34 | 약신호 확정 테스트 1건을 새 계약으로 교체(아래 3절) |
| backtest.test.js | 24 | — |
| round18.test.js | 22 | sw 캐시 버전 v31 |
| round24.test.js | 22 | sw 캐시 버전 v31 |
| round25.test.js | 21 | '현재 사분면' → '이번 달 후보', sw v31 |
| backtest-guard.test.js | 19 | — |
| state-machine.test.js | 19 | — |
| round27.test.js | 17 | sw v31 |
| gates.test.js | 16 | — |
| portfolio.test.js | 15 | — |
| round21.test.js | 15 | sw v31 |
| round40-p0.test.js | **14 (신규)** | 40R 결함 재현 + 불변성 (통과 전 실패 확인) |
| round39-followup.test.js | 14 | 임시 저장소에 `tools/lib` 전체 복사, 보류(held) 분리·복구 멱등 검증 추가 |
| round29-v26.test.js | 13 | sw v31 |
| guards.test.js / round28.test.js | 12 / 12 | sw v31(28) |
| round19.test.js / round39-c1-shadow.test.js / scoring.test.js | 11 each | 39R: 36개월 계약 3곳 정합화 |
| fixtures.test.js / round39-fx.test.js / step3-ui.test.js | 10 each | — |
| golden-excel.test.js / round20.test.js / round23.test.js / round33-parity.test.js / round38.test.js | 9 each | sw v31(20·23) |
| round36-l0-band.test.js | 8 | — |
| round31-p0.test.js / round36-shadow-record.test.js | 7 / 7 | 36R: 기준 커밋 필터(2번 탭 UI/엔진 3파일만 예외) |
| round35-transition.test.js | 6 | — |
| round22.test.js / round26.test.js / round12-guards.test.js | 5 / 5 / 5 | sw v31(22) |
| input-range.test.js | 4 | — |
| bundle.test.js | 3 | — |
| backtest-hook.test.js | 2 | — |
| **합계** | **455** | 441 + 신규 14 |

---

## 2. §6-3 정리안 (문서·코드·테스트 3자 정합화)

### 2-1. 상충의 정체

`docs/r39-kr-c1-preregistration.md §6-3` 은 같은 절 안에서 두 말을 하고 있었다.

- **표(수정 전)**: `k = 36개월` + 게이트 전부 통과 + 위기 존재 → **`승격 후보(전진 검증 통과)`**
- **바로 아래 불릿**: "**36개월 = '안전성 점검'(승격 심사 아님)** … 조기 승격 금지"
- **코드(수정 전)**: `r39DecidePromotion` 이 36개월에 `promotion_candidate`·`promotionJudgment=true` 를 반환 → `r39Update` 가 `log.final` 을 만들어 **원장이 36개월에 종료**(37개월 기록 불가)
- **기존 테스트**: `tests/round39-c1-shadow.test.js` ④·⑥ 이 조기 후보를 기대

40R 5자 합의(조율안 v2 · B-1 ③)는 **"중간 안전성 점검, 승격 판정 아님"** 으로 확정하고 표·코드·테스트를 함께 맞추라고 정했다.

### 2-2. 확정 문안 (반영 완료)

| 시점 | 조건 | 결과 기록 |
|---|---|---|
| **k = 36** | 게이트 전부 통과 + 위기 존재 | `36개월 중간 안전성 점검 — 승격 판정 아님`(`interim_safety_only`) · 승격 후보 아님 · **원장 종결 없음** · 37개월부터 계속 기록 |
| k = 36 | 게이트 미충족 | `중간 안전성 점검 — 미달 기록(계속 관측)` |
| k = 36 | 위기 없음 | `중간 안전성 점검 — A1·A4 미검증` · 조기 승격 금지 |
| k = 36 | A1 돌파 | 승격 자격 상실(영구) · 관측은 60개월까지 계속 |
| 36 < k < 60 | — | 판정 없음(매월 조기 중단 점검·원장 기록만) |
| **k = 60** | 게이트 전부 통과 | `승격 후보(전진 검증 통과)` · 섀도우 판정 종료 |
| k = 60 | 게이트 실패 | `종결(실패) — 현행 L0 유지` |
| k = 60 | 위기 없음 | `종결 — A1·A4 미검증(위기 없음)` |
| k = 60 | 게이트 미검증(A4 우측 검열·MDD 결측) | `종결 — 미검증 → 승격 요건 미충족(승격 불가)`(`closed_unverified`) |
| k = 60 | A4 수중 미회복 | `A4 미검증(우측 검열) → 승격 불가` · 기간 연장 우회 금지 |

**완화·연장 없음** — 문턱(`A1 40.0% · A3 −20.0% · A4 60개월 · Calmar(C1)≥Calmar(L0) · W1`)과 판정 시점(36·60)은 그대로다. 없앤 것은 "36개월에 승격 후보·원장 종결을 낼 수 있다"는 **조기 승격 경로**뿐이며, 이는 사전등록을 **엄격하게** 만드는 방향이다.

### 2-3. 반영 위치

- 문서: `docs/r39-kr-c1-preregistration.md §6-3` (표 2행 추가·3행 문구 정정 · 40R 정합화 불릿 추가)
- 코드: `tools/r39_kr_c1_shadow_log.mjs` — `r39DecidePromotion`(36 → `interim_safety_only`), `r39TerminalOutcome`(36점검은 종결 아님), `r39Update`(종결 판정 시에만 `log.final`)
- 테스트: `tests/round40-p0.test.js ③`, `tests/round39-c1-shadow.test.js ④·⑥`
- 원장: **무수정**(SHA-256 동결). 원장에 이미 들어 있던 `thresholds.checkpoints.safetyCheckNote`·`a4RightCensoring` 문구가 새 계약과 일치한다.

---

## 3. 기존 테스트 중 바꾼 3건 (규칙 완화 아님)

| 파일 | 바꾼 것 | 이유 |
|---|---|---|
| `tests/cycle.test.js` | "확정됐어도 신호가 약하면 상태는 weak(확정 유보 표시)" → "약한 신호는 국면을 확정하지 않는다" | 종전 테스트가 **결함(P0-2) 자체를 기대값으로 고정**하고 있었다. 약신호 2개월로 확정되던 동작을 40R B-1 ⑤가 금지 |
| `tests/round25.test.js` | `<b>현재 사분면</b>` → `<b>이번 달 후보</b>` | 40R B-1 ⑥의 이름 정정(확정 국면과 섞여 보이던 표기) |
| `tests/round39-c1-shadow.test.js` | 36개월 `promotion_candidate`/`deferred_no_crisis`/`continue_below` → `interim_safety_only` | 2절의 §6-3 정합화 |

그 밖에 `tests/round36-shadow-record.test.js` 는 **기준 비교 커밋**(`6eb053b`)과 **2번 탭 UI/엔진 3파일**(`app/app.js`·`app/engine.bundle.js`·`engine/cycle.js`) 예외 목록만 추가했다. 1번 탭 실전 엔진 파일(`engine/model.js`·`scoring.js`·`gates.js`·`portfolio.js`·`index.js`·`backtest.js`)은 36R 기준 커밋 이후 **한 번도 바뀌지 않았음**을 같은 테스트가 명시적으로 확인한다.
