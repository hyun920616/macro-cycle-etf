# 엑셀 3종 전수 분석 — 실제 수식·가중치·임계값

이 문서는 피클 1(@yoonhyeonung9)에게 받은 워크북 3종의 셀 값과 **수식 원문**을 그대로 옮긴 기록이다.
엔진(`engine/`)은 이 문서의 규칙을 옮긴 것이고, `fixtures/` 는 여기 적힌 값을 기계가 읽을 수 있게 뽑아 둔 것이다.

| 파일 | 계좌 | 통화 | 상품군 | 모델 버전 |
|---|---|---|---|---|
| `0-us_direct.xlsx` | 미국 직투 | USD(+원화환산) | 미국 상장 ETF 12종 | V3 (`B18`=3.0) |
| `1-us_isa.xlsx` | 미국 ISA | 원 | 국내상장 미국자산 ETF 12종 | V3.1 (`B18`=3.1) |
| `2-kospi_isa.xlsx` | 한국 ISA | 원 | KOSPI/KRX ETF 12종 | V3.1 (`B18`=3.1) |

추출 스크립트: `tools/extract_fixtures.py` (openpyxl, `data_only=False` 로 수식 + `data_only=True` 로 캐시값을 함께 읽는다)
원본 덤프: `fixtures/workbook-formulas.json` (셀 주소 · 수식 · 캐시값 3종 × 17~18시트, 1.2MB)

---

## 0. 시트 지도

| 시트 | 역할 | 엔진 대응 |
|---|---|---|
| `Macro_Input` | 거시지표 10개: 현재/직전/직전2, 관측일(J), 허용경과일(K), 신선도(M) | `fixtures/macro-*.json`, `gates.dataQuality()` |
| `Scoring_Model` | 지표별 0~3점 → 가중점수 → 4국면 적합도·비중 | `scoring.legacyRegimeTable()` |
| `Allocation_Model` | 4국면 × 12상품 기본배분표, 국면비중 가중평균으로 전략목표 | `fixtures/accounts.json` → `portfolio.blendAllocation()` |
| `Momentum_가격체크` / `모멘텀_가격체크` | 현재가·52주 고저·50/200일선 → 추세판정 | `gates.momentumVerdict()` |
| `Fundamental_Gates` | EPS Revision·Forward EPS Growth·Forward P/E·5Y 중앙값 → ±1/0 | `gates.earningsGate()`, `gates.valuationGate()` |
| `Signal_Gates` | Earnings·Momentum·Valuation → Gate Score → 1차/최종 목표 | `gates.signalGates()` |
| `V3_Control` | 데이터 품질, Raw 전환신호, 자동/최종 실행단계, 실행목표, Risk Dashboard | `stateMachine.decideStage()`, `portfolio.riskGates()` |
| `State_Log` | 이전월 스냅샷(B4:B9) / 현재 스냅샷(E4:E9) | `priorState` 입력 |
| `직투_운용계산` / `ISA_운용계산` | 보유수량·현금·평단 → 목표금액·차이·권장매매수량 | `portfolio.planOrders()` |
| `ISA_상품매핑` | 미국 원형 ↔ 국내상장 ETF 코드·환정책 | `fixtures/accounts.json.productMapping` |
| `Validation_Test_V3` | 자체 검증 8항목 | `tests/golden-excel.test.js`, `tests/fixtures.test.js` |

---

## 1. Macro_Input — 가중치와 임계값

### 미국 (10지표, 가중치 합 100)

| # | 지표 | 가중치 | 단위 | 허용경과일 | 현재/직전/직전2 (엑셀 갱신본) |
|---|---|---|---|---|---|
| 1 | ISM 제조업 PMI | 12 | Index | 45 | 55.5 / 54.5 / 54.6 |
| 2 | ISM 제조업 신규주문 | 10 | Index | 45 | 55.5 / 55.3 / 53.7 |
| 3 | ISM 서비스 PMI | 10 | Index | 45 | 54.5 / 54.9 / 55.4 |
| 4 | 미국 실질 GDP (SAAR) | 12 | % | 120 | 4.3 / 2.2 / 2.5 |
| 5 | 실업률 | 12 | % | 45 | 4.1 / 4.2 / 4.1 |
| 6 | 비농업고용 증감 | 10 | 천명 | 45 | 165 / 60 / 186 |
| 7 | 근원 CPI YoY | 8 | % | 45 | 2.8 / 2.6 / 2.4 |
| 8 | Fed 목표금리 중간값 | 8 | % | 75 | 3.875 / 3.875 / 3.625 |
| 9 | 미 국채 10Y-2Y | 8 | %p | 21 | 0.25 / 0.29 / 0.31 |
| 10 | 미국 HY OAS | 10 | %p | 21 | 3.77 / 3.52 / 3.40 |

### 한국 (10지표, 가중치 합 100)

| # | 지표 | 가중치 | 허용경과일 | 현재/직전/직전2 |
|---|---|---|---|---|
| 1 | 선행종합지수 순환변동치 | 15 | 60 | 103.7 / 104.1 / 104.2 |
| 2 | 동행종합지수 순환변동치 | 10 | 60 | 101.8 / 102.2 / 101.7 |
| 3 | 제조업 기업심리지수(CBSI) | 10 | 45 | 104.8 / 105.6 / 99.5 |
| 4 | 수출 증감률 YoY | 14 | 45 | 93.7 / 83.5 / 68.7 |
| 5 | 실질 GDP QoQ | 12 | 120 | 1.0 / 0.6 / 1.8 |
| 6 | 소매판매 MoM | 8 | 60 | −4.2 / 3.5 / −1.8 |
| 7 | 실업률 | 8 | 45 | 2.0 / 2.0 / 2.0 |
| 8 | 취업자 증감 YoY(천명) | 8 | 45 | 139 / 113 / 184 |
| 9 | CPI YoY | 8 | 45 | 2.8 / 2.9 / 3.1 |
| 10 | 한국은행 기준금리 | 7 | 75 | 3.25 / 3.00 / 3.00 |

### 데이터 신선도 (`Macro_Input!M3:M12`)

```excel
=IF(J3="","DATE INPUT",IF(L3<=K3,"FRESH",IF(L3<=K3*1.5,"WATCH","STALE")))
L3 = IF(J3="","",TODAY()-J3)
```

`V3_Control!B6`:

```excel
=IF(COUNTIF(M,"DATE INPUT")>0,"LOW",
 IF(COUNTIF(M,"STALE")>=2,"LOW",
 IF(OR(COUNTIF(M,"STALE")=1,COUNTIF(M,"WATCH")>=3),"MEDIUM","HIGH")))
```

> 엔진은 `TODAY()` 대신 **`asOf` 인자**를 쓴다(같은 입력이면 같은 결과가 나오도록). 엑셀 캐시값은 2026-11-30 기준이므로 골든 테스트도 그 날짜를 쓴다.

---

## 2. Scoring_Model — 0~3점 규칙 (수식 그대로)

`SUMPRODUCT(가중치, 점수)` → `적합도 = 가중점수/(가중치합*3)*100` → `국면비중 = 적합도/4국면합`.

각 지표는 국면별 함수 `f(현재값, 직전값)` 로 0~3점을 받고, **전월 점수는 같은 함수에 (직전값, 직전직전값)을 넣어** 만든다(G:J열).

미국 예 (ISM 계열 3지표 공통):

| 국면 | 수식 |
|---|---|
| 겨울 | `IF(v<45,3,IF(v<50,2,IF(v<52,1,0)))` |
| 봄 | `IF(AND(v<50, v-p>0),3, IF(AND(v>=50,v<53,v-p>0),2, IF(v-p>0,1,0)))` |
| 여름 | `IF(AND(v>=53, v-p>=0),3, IF(v>=50,2, IF(v>=47.5,1,0)))` |
| 가을 | `IF(AND(v>=50, v-p<0),3, IF(AND(v<50, v-p<0),2, IF(v-p<0,1,0)))` |

나머지 지표의 국면별 수식은 `fixtures/workbook-formulas.json → us-direct.sheets.Scoring_Model` 의 `C~F열` 원문에 있고,
엔진에는 `engine/scoring.js` 의 `US_LEGACY` / `KR_LEGACY` 표로 1:1 옮겨 두었다(40 + 40개 함수).

### 현재 판정 (`Scoring_Model!B19~B23`)

```excel
B19 =INDEX($C$14:$F$14,1,MATCH(MAX($C$16:$F$16),$C$16:$F$16,0))     ' 현재 국면(동점이면 앞 국면)
B20 =INDEX($G$14:$J$14,1,MATCH(MAX($G$16:$J$16),$G$16:$J$16,0))     ' 전월 국면
B21 =MAX(C16:F16)                                                    ' 최고 적합도
B22 =INDEX($C$14:$F$14,1,MATCH(LARGE(C16:F16,2),C16:F16,0))          ' 2위 국면
B23 =IF(LARGE(C16:F16,2)/MAX(C16:F16)>=0.65,"전환 감시","현재 국면 우세")
```

엑셀 캐시 결과(2026-11-30): 미국 `겨울 0 / 봄 30 / 여름 88 / 가을 36` → **여름(확장)**, 2위 가을, 격차 52점, `현재 국면 우세`.
한국: `겨울 16.33 / 봄 25.33 / 여름 72.67 / 가을 50` → **여름(확장)**, 2위 가을, `전환 감시`(2위/1위 = 68.8%).
엔진 골든 테스트가 이 8개 값(현재·전월 가중점수 포함)을 전부 대조한다.

---

## 3. Allocation_Model — 국면별 기본배분 (합계 100)

미국 직투 / 미국 ISA (같은 표, 상품만 국내상장으로 교체)

| 국면 | CORE | XLK | XLY | XLI | XLF | XLV | XLP | XLU | SGOV | IEF | TLT | GLD |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 겨울(침체) | 45 | 0 | 0 | 0 | 0 | 10 | 8 | 5 | 8 | 8 | 6 | 10 |
| 봄(회복) | 55 | 10 | 8 | 5 | 5 | 2 | 0 | 0 | 4 | 4 | 2 | 5 |
| 여름(확장) | 55 | 12 | 7 | 5 | 6 | 2 | 0 | 0 | 5 | 2 | 1 | 5 |
| 가을(둔화) | 50 | 4 | 2 | 2 | 2 | 8 | 7 | 4 | 5 | 6 | 3 | 7 |

한국 ISA

| 국면 | KODEX 200 | 반도체 | 경기소비재 | 자동차 | 은행 | 증권 | 철강 | 헬스케어 | 필수소비재 | 고배당 | KOFR | 국고채3년 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 겨울 | 45 | 0 | 0 | 0 | 2 | 0 | 0 | 10 | 8 | 8 | 17 | 10 |
| 봄 | 55 | 10 | 6 | 6 | 5 | 4 | 3 | 2 | 0 | 3 | 4 | 2 |
| 여름 | 55 | 12 | 5 | 6 | 6 | 4 | 4 | 1 | 0 | 2 | 3 | 2 |
| 가을 | 50 | 5 | 2 | 2 | 3 | 1 | 2 | 8 | 7 | 7 | 8 | 5 |

전략목표 = `SUMPRODUCT(국면비중 P4:P7, 상품 열)` — 예: 미국 직투 CORE = 0×45 + 0.1948×55 + 0.5714×55 + 0.2338×50 = **53.83%**.

### 미국 ISA 상품 매핑 (`ISA_상품매핑`, `ISA_운용계산`)

| 미국 원형 | 국내상장 | 코드 | 환정책 |
|---|---|---|---|
| VOO/VTI | KODEX 미국S&P500 | 379800 | 환노출 |
| XLK | KODEX 미국S&P500테크놀로지 | 463680 | 환노출 |
| XLY | KODEX 미국S&P500경기소비재 | 453660 | 환노출 |
| XLI | KODEX 미국S&P500산업재(합성) | 200030 | 환노출 |
| XLF | KODEX 미국S&P500금융 | 453650 | 환노출 |
| XLV | KODEX 미국S&P500헬스케어 | 453640 | 환노출 |
| XLP | KODEX 미국S&P500필수소비재 | 453630 | 환노출 |
| XLU | KODEX 미국S&P500유틸리티 | 463640 | 환노출 |
| SGOV | KODEX 미국머니마켓액티브 | 0048J0 | 환노출 |
| IEF | KODEX 미국10년국채액티브(H) | 0091C0 | **환헤지** |
| TLT | KODEX 미국30년국채액티브(H) | 484790 | **환헤지** |
| GLD/IAU | KODEX 금액티브 | 0064K0 | 환노출 |

> 매핑 시트의 금(GLD) 행과 KODEX 국고채3년(114260) 행은 원본에서 비어 있어 `ISA_운용계산`·`Allocation_Model` 값으로 보완했다(`fixtures` 생성 스크립트에 표시).

---

## 4. Momentum — 추세 판정

```excel
J4 = IF(OR(C4=0,H4=0,I4=0),"입력 필요",
      IF(AND(C4>H4,H4>I4),"강세",
      IF(AND(C4<I4,H4<I4),"약세","중립")))
F4 = C4/D4-1                      ' 고점 대비
G4 = (C4-E4)/(D4-E4)              ' 52주 범위 내 위치
```

가격 원본(2026-11-27 종가)은 `fixtures/momentum.json` 에 24행 전부 들어 있고, 엔진 판정이 엑셀 J열과 같은지 테스트가 확인한다.
예: VOO 669.79 (50일 696.29 / 200일 674.31) → **중립**, XLI 165.56 (167.45 / 173.11) → **약세**, XLF 57.16 (55.87 / 54.07) → **강세**.

---

## 5. Fundamental_Gates — 이익·밸류에이션

```excel
F4(이익 자동) = IF(C4<>"EQUITY",0, IF(OR(D4="",E4=""),0,
                IF(AND(D4>=$R$6,E4>$R$7),1, IF(OR(D4<=$R$3,E4<$R$7),-1,0))))
H4(이익 최종) = IF(G4="",F4,G4)
K4(밸류 비율) = IF(OR(I4="",J4="",J4=0),"",I4/J4)
L4(밸류 자동) = IF(C4<>"EQUITY",0, IF(K4="",0, IF(K4<=$R$4,1, IF(K4>=$R$5,-1,0))))
N4(밸류 최종) = IF(M4="",L4,M4)
```

| 파라미터 | 셀 | 값 |
|---|---|---|
| EPS Revision 하향 강제 | `R3` | ≤ −2.0% |
| Valuation Cheap ratio | `R4` | ≤ 0.90 |
| Valuation Expensive ratio | `R5` | ≥ 1.15 |
| EPS Revision 긍정 하한 | `R6` | ≥ 0.0% |
| Forward EPS Growth 기준 | `R7` | > 0.0% |

엑셀 원본 상태: 8종 주식형 ETF 모두 **Forward P/E만 입력**(17.22 / 16.90 / 24.08 / 22.67 / 15.12 / 19.40 / 21.43 / 17.49), 5Y 중앙값·EPS Revision·성장은 미확보 → 자동판정 전부 0(중립).
→ 그 결과 Gate Score는 모멘텀만으로 결정된다(50 + 15×모멘텀).

---

## 6. Signal_Gates — Gate Score와 목표 조정

```excel
H4 = MAX(0,MIN(100, 50 + 25*E4 + 15*F4 + 10*G4))            ' E=이익, F=모멘텀, G=밸류
I5 = IF(AND(E5=-1,F5=-1),"BLOCK", IF(H5>=70,"PASS", IF(H5<45,"CAUTION","NEUTRAL")))
J5 = IF(D5<=C5, D5, IF(I5="BLOCK", C5, IF(I5="CAUTION", C5+0.5*(D5-C5), D5)))
K12(SGOV) = J12 + MAX(0, 100 - SUM($J$4:$J$15))              ' 막힌 비중은 현금성 대기로
```

원본의 세부 처리(그대로 옮긴 것):
- **CORE 행(I4)은 수식이 아니라 `"NEUTRAL"` 고정** → CORE는 Gate로 신규 확대를 막지 않는다.
- **미국 직투의 SGOV·IEF·TLT·GLD 행(I12:I15)도 `"NEUTRAL"` 고정** → 무주식 자산은 모멘텀만으로 목표를 깎지 않는다.
- 미국 ISA·한국 ISA 시트는 같은 행에 **수식**이 들어가 있어, 모멘텀이 약하면 채권 목표가 절반으로 줄어든다(아래 '의도된 차이' 참조).

엑셀 결과(미국 직투, 현재 55/12/7/5/6/2/0/0/0/8/0/5 기준):
`J 합계 99.53%` → SGOV `K = 4.81 + 0.47 = 5.27%` 로 **합계 100%**.
한국 ISA(계좌 비어 있음): `J 합계 83.00%` → KOFR `K = 6.07 + 16.99 = 23.06%` 로 **합계 100%**.

---

## 7. V3_Control — 상태·실행·한도

```excel
B6  데이터 품질           (위 1절)
B7  Raw 전환신호 = IF(OR(현재 1위<>전월 1위, MAX-LARGE(2)<B14, AND(State_Log!B6<>"",B4<>State_Log!B6)),"WATCH","HOLD")
B8  이전월 자동단계 = IF(State_Log!B5="","HOLD",State_Log!B5)
B9  자동 실행단계 = IF(B6="LOW","WATCH",
                    IF(AND(OR(State_Log!B5="CONFIRM",State_Log!B5="IMPLEMENT"),B4=State_Log!B6),"IMPLEMENT",
                    IF(B7="WATCH", IF(AND(State_Log!B5="WATCH",OR(B4=State_Log!B6,B4=State_Log!B7)),"CONFIRM","WATCH"),"HOLD")))
B11 최종 실행단계 = IF(B6="LOW","WATCH", IF(B10="",B9,B10))      ' B10=수동 단계
F21 실행목표 = IF($B$11="WATCH",C21, IF($B$11="CONFIRM",C21+$B$12*(E21-C21),E21))
G21 차이(pp) = F21-C21
H21 밴드 = IF(ABS(G21)<$B$13,"IN BAND","OUT")
```

| 파라미터 | 미국 직투/ISA | 한국 ISA |
|---|---|---|
| CONFIRM 실행률 `B12` | 40% | 40% |
| 리밸런싱 밴드 `B13` | 1pp | 1pp |
| WATCH 선두-2위 차이 `B14` | 15점 | 15점 |
| CYCLE 상한 `B15` | 30% | **35%** |
| 비CORE 단일 ETF 상한 `B16` | 15% | 15% |
| CORE 하한 `B17` | 45% | 45% |

Risk Dashboard(`B36:D41`):

```excel
B36 CORE 실행비중 = F21 (직투) / SUMIF(B21:B32,"CORE",F21:F32) (한국)   D36 = IF(B36>=C36,"PASS","FAIL")
B37 CYCLE 실행비중 = SUM(F22:F25) / SUMIF(...,"CYCLE",...)
B38 최대 비CORE ETF = MAX(F22:F32)
B39 예상 Turnover = SUMIF(G21:G32,">0",G21:G32)
B41 전체 = IF(OR(D36="FAIL",D37="FAIL",D38="FAIL"),"FAIL","PASS")
```

**원본에서 한국 ISA 는 Risk Gate FAIL** 이다: KOFR 23.06% > 단일 15%. 그 23.06%는 Gate에 막힌 비중이 몰린 '현금성 대기'다.

---

## 8. State_Log · 운용계산 · Validation

- `State_Log`: 이전월 스냅샷(기준일·자동단계·주국면·2위국면·격차·데이터품질)을 매달 값으로 복사해 두는 구조. 3파일 모두 `B5='HOLD'`, `B6='여름(확장)'`(한국은 `B7='봄(회복)'`, `B8=52.3`).
- `직투_운용계산`: `B4` USD/KRW, `B5` 현금, `B6` 추가 투자금(원), `D:F` 평단·현재가·수량, `T` 분배율.
  `P열 권장수량 = IF(OR(현재가<=0,총액<=0),0, IF(ABS(차이금액)<현재가,0, SIGN(차이)*ROUNDDOWN(ABS(차이)/현재가,0)))`
- `ISA_운용계산`: 원화 기준 동일 구조 + `B13 매매 후 환노출 비중 = (환노출 10종 평가액 합)/총액`.
- `Validation_Test_V3`: 신선도 10행 / 데이터 품질 HIGH / Fundamental 공란 중립 / Gate 합계 100 / 실행목표 합계 100 / 자동·최종 단계 HOLD / Risk PASS / 운용계산 목표합 100% — 8항목 모두 PASS.

---

## 9. 의도된 차이 (엑셀 → 엔진)

6라운드 합의와 코드 가드를 반영하면서 **일부러 다르게 만든 지점**이다. 각 항목은 테스트로 고정해 두었다.

| # | 항목 | 엑셀 | 엔진 | 이유 |
|---|---|---|---|---|
| 1 | 무주식 자산의 Gate | 미국 ISA·한국 ISA 시트는 채권·금 행에도 Gate 수식 → 모멘텀이 약하면 목표가 절반 | `gateType='NON-EQUITY'` 는 항상 NEUTRAL(목표 유지) | 채권·금에는 EPS·P/E가 없다. 미국 직투 시트가 이미 그렇게 고정해 두었다(3시트 중 2시트와 일치) |
| 2 | KOFR·SGOV 단일 15% | 한국 ISA Risk Gate **FAIL**(KOFR 23.06%) | 현금성 대기 1종은 15% 예외, 대신 상품·환위험 문구를 함께 표시 → **PASS** | Gate에 막힌 비중을 억지로 다른 ETF에 밀어 넣으면 '재분배'가 된다. 6라운드 합의 |
| 3 | 1·2위 격차 기준 | 15점(`B14`) | 15점 유지 | 6라운드에서 '격차 5점'은 검증 없는 새 임계값이라 기각 |
| 4 | '전환 감시'(2위/1위 ≥ 0.65) | `B23` 표시용 | 표시·배지로만 사용, 단계 전이 사유에서는 제외 | 엑셀도 B23을 B7에 넣지 않는다(원래 표시용) |
| 5 | 합계 100% 검증 | ETF 비중 합 = 100 | ETF 목표 + 남는 현금 = 100 (현금이 음수면 위반) | 계좌에 현금이 있으면 ETF 합은 100%보다 작다. WATCH로 매매를 멈춘 상태를 '실패'로 오판하지 않기 위해 |
| 6 | CORE 하한 | 실행비중 < 45 → FAIL | 실행이 전면 0(빈 계좌·전면 보류)이면 판정 보류 | 심사 대상이 없는 상태를 위반으로 표시하지 않는다 |
| 7 | 음수·0 P/E | `I/J≤0.90` 이면 +1 (적자 ETF가 '저평가') | P/E ≤ 0, 5Y 중앙값 ≤ 0 → 중립 고정 | 6라운드에서 확인된 퀀트 버그 |
| 8 | 결측 처리 | 결측 지표는 0점으로 채워 가중합 | 축 레이어에서는 클러스터 50% 미만이면 클러스터 폐기, 축 가용률 60% 미만이면 축 비움 | '없는 데이터를 다른 지표로 부풀리지 않는다' |

---

## 10. 재현 방법

```bash
python3 tools/extract_fixtures.py     # 워크북 → fixtures/*.json (수식 원문 포함)
node tools/build-bundle.mjs           # engine/*.js → app/engine.bundle.js, fixtures → app/fixtures.js
node --test tests/*.test.js           # 88개 테스트(엑셀 패리티 포함)
python3 tools/render_check.py         # 390px 브라우저 렌더·상호작용 검증 + 스크린샷
python3 tools/responsive_check.py     # 390 / 768 / 1280 반응형·가로스크롤 검증
```
