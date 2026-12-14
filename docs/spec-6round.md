# 5·6라운드 합의 스펙 → 엔진 구현 대응표

AI 단톡방(제미나이 · ChatGPT · 뮤즈 1 · 마누스/CFA) 릴레이 토론에서 확정한 스펙을
어디에 어떻게 구현했는지, 무엇으로 검증했는지 적는다.

## A. 유지 (V3.1 뼈대 그대로)

| 항목 | 구현 | 검증 |
|---|---|---|
| `HOLD → WATCH → CONFIRM(40%) → IMPLEMENT` | `engine/state-machine.js: decideStage()`, `executionTargets()` | `tests/state-machine.test.js` 19개 |
| Risk Gate 한도: CORE 하한 45%, CYCLE 30%(한국ISA 35%), 비CORE 단일 15%, 밴드 1pp | `engine/portfolio.js: riskGates()`, `bandAction()` / `fixtures/accounts.json.limits` | `tests/portfolio.test.js`, `tests/golden-excel.test.js` |
| Data Quality 4단계: FRESH / WATCH / STALE / DATE INPUT → LOW면 WATCH 잠금 | `engine/gates.js: freshnessOf()`, `dataQuality()` | `tests/gates.test.js` |
| Signal Gate 3신호 50 ± 25/15/10, PASS≥70 / CAUTION<45 / BLOCK(E·M 동시 −1) | `engine/gates.js: gateScore()`, `gateVerdict()`, `gateTargetFor()` | `tests/gates.test.js`, `tests/golden-excel.test.js` |
| BLOCK·CAUTION으로 막힌 비중은 SGOV(미국)·KOFR(한국)로 임시 보관 | `signalGates()` 의 `parkedPct`, `parkKey` | 위와 동일 + `tests/guards.test.js` |
| Fundamental 컷: EPS Rev 0 / −2, Fwd 성장 0, P/E 0.90 / 1.15 | `earningsGate()`, `valuationGate()` (경계 등호 `>=`/`>` 문서화) | `tests/gates.test.js` |
| 엑셀 가중합 국면 판정은 **신뢰도 표시**로 유지 | `scoring.legacyRegimeTable()` → 히어로의 '적합도 88점' | `tests/scoring.test.js` (8개 값 전부 패리티) |

## B. 업그레이드 (구조 교체)

### 1. 국면 결정 = 이층 구조
- **아래층: 4축 연속점수(−100~+100)** — `scoring.axisScores()`
  - 축: 성장 · 고용 · 신용 · **이익**(분기 EPS 입력에서 계산)
  - 각 지표는 `levelAnchors`/`momentumAnchors` 로 직선 보간, `signal = 0.6·level + 0.4·momentum`
  - 앵커는 엑셀 0~3점 임계값을 그대로 축으로 삼아 계단을 직선으로 이은 것(새 임계값을 만들지 않음)
- **클러스터 상한 / 이중계산 제거** — `model.AXIS_CLUSTERS`
  - 미국: ISM 헤드라인+신규주문 = 한 클러스터(`ism`, 35%) → 같은 설문을 두 번 세지 않음
  - 한국: 선행·동행 = `cycleIndex`(40%) 를 primary 로, 그 구성항목인 수출(20%)·소매(10%)·취업자(labor)는 비중을 낮춰 격리 → **LEI 격리**
  - 클러스터 구성지표의 절반 미만이 있으면 그 클러스터는 버린다. 축 가용률 < 60% 면 축을 비운다(재분배 금지)
- **위층: 상태전이 엔진** — `state-machine.js: regimeFromAxes()` + `decideStage()`
  - 국면: 성장 축 **레벨**(높음/낮음) × **방향**(개선/악화) 2×2 (자산운용관리 매뉴얼 p.11)
  - 전환 신호: ① 국면이 지난달과 다름 ② 1·2위 적합도 격차 < 15점 ③ (엑셀) 2위/1위 ≥ 0.65 는 **경고 배지**
  - 확정: 이전월 WATCH + 같은 국면 지속(2개월) → CONFIRM. 3축 동방향 여부는 `WEAK_AGREEMENT` 경고로 분리
- **물가·금리 Overlay 분리** — `OVERLAY_AXES` (`core_cpi`→inflation, `fed_funds`/`bok_rate`→rate)
  - 배분을 바꾸지 않고 **조언 문구만** 낸다(검증 전 임계값으로 비중을 흔들지 않기 위해)
- **한국 신용·이익축 보강**
  - 신용: 회사채 AA− − 국고3년 스프레드 수동 입력(`creditSpread`) → 없으면 축을 비우고 이유를 표시
  - 이익: `Fundamental_Gates` 의 Earnings 신호 평균(입력률 50% 미만이면 축 비움)

### 2. 축 점수 설계값 (MODEL — 검증 전 설정값)

| 파라미터 | 값 | 근거 |
|---|---|---|
| `MOMENTUM_WEIGHT` | 0.4 | 레벨 우선, 방향 보조 |
| `AXIS_RULES.minAbsSignal` | 20 | 축 방향 표에 넣는 최소 세기 |
| `AXIS_RULES.agreementMinAxes` | 3 | 매뉴얼 '최소 3개 축' |
| `AXIS_RULES.minGapPoints` | 15 | 엑셀 `V3_Control!B14` (새로 만들지 않음) |
| `AXIS_RULES.persistenceMonths` | 2 | 엑셀 WATCH→CONFIRM 조건 |
| `AXIS_RULES.minAvailability` | 0.6 | 결측 축을 억지로 만들지 않기 위한 하한 |

> **모든 임계값은 설정값이지 투자 진실이 아니다.** 백테스트·민감도 분석 없이 바꾸지 않는다는 6라운드 합의에 따라
> `engine/model.js` 한 곳에 모아 두었다.

## C. 안전장치

| 항목 | 구현 | 동작 |
|---|---|---|
| 매수 Hard Lock | `gates.evaluateStopList()` → `decideStage().buyLocked` → `executionTargets(mode='buy_locked')` | 5문항 중 하나라도 '예'면 **증가만** 0, 축소는 허용 |
| 매도 대피 플레이북 | `evacuation` 입력 + `EVACUATION_RULES` | 매도는 현금성 대기 방향으로만, 하루 25% 한도, 사유·만료일 기록 |
| 결측 시 차단 | `dataQuality().locked` → `decideStage(basis='DATA_LOCK')` | CONFIRM·IMPLEMENT·자동매매 진입 불가(수동 예외도 못 뚫음) |
| 확정 국면 / 신뢰도 분리 표시 | 히어로: 국면 + `신뢰도 높음/보통/낮음` + `n/m축 동방향` + 신선도 | '여름 88점'이 확률이 아님을 화면에서 명시 |
| 개인용 대체통제 | 수동 단계에 사유·만료일 요구(`NO_EXPIRY` 경고), LOW에서는 차단 | 결재선 대신 코드로 강제 |

## D. 코드 가드 (6라운드 확정)

| # | 가드 | 구현 | 테스트 |
|---|---|---|---|
| 1 | 음수·0 P/E 차단 | `valuationGate()` — `pe<=0` 또는 `median<=0` → 중립 | `guards.test.js` ① |
| 2 | 경계 등호 확정 | EPS 0% & 성장 0% = 0 (성장>0 조건) | ② |
| 3 | point-in-time | `asOf` 인자로만 신선도 계산(오늘 날짜 의존 없음) | ③ |
| 4 | 결측 재분배 금지 | 클러스터/축 가용률 규칙 + 막힌 비중은 현금성 대기로만 | ④ |
| 5 | SGOV·KOFR 15% 예외 + 환위험 표기 | `riskGates()` `singleNonCore.note` | ⑤ |
| 6 | 합계 100%·최소단위 반올림 | `normalizeTo100()`, `verifyTotal()`, `riskGates().checks.total` | ⑥ |
| 7 | 배당·분할 조정 가격 | `fixtures/momentum.json` 은 엑셀 입력값 그대로. **미구현(2단계 과제)** — 앱은 사용자가 입력한 현재가·이평선을 쓴다 | — |
| 8 | 매수 잠금/매도 대피 | 위 C | ⑦ |
| 9 | 무주식 자산 Gate 제외 | `gateType==='NON-EQUITY'` → NEUTRAL | ⑨ |
| 10 | Gate 점수와 매매 승인 분리 | 점수는 표시, 승인은 단계·Stop List·Risk Gate가 결정 | ⑩ |

## E. 남은 과제 (2단계)

1. **가격 데이터 자동 수집** — 현재는 엑셀 시점(2026-11-27 종가) 값과 사용자 수동 입력만. 배당·분할 조정은 수집 단계에서 처리해야 한다.
2. **백테스트·민감도 분석** — 축 앵커·가중치·격차 기준을 검증하는 작업. 통과 전에는 위 값을 '설정값'으로 유지.
3. **State_Log 자동 스냅샷** — 앱에서 매달 확정 국면·단계를 저장하고 다음 달 비교에 쓰기(현재는 엑셀 2026-11-23 스냅샷을 기본값으로 사용).
4. **한국 신용 스프레드 자동 입력** — 현재 수동.
5. **GitHub 푸시·Cloudflare 배포** — 저장소 이름·배포 승인 후(이번 단계에서는 로컬 번들까지만).
