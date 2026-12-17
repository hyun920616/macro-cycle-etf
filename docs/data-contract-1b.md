# 한·미 데이터 계약 (로드맵 90 · 1단계 1B)

- **지위:** 로드맵 90 §1(한·미 데이터 계약)의 1B 산출물. `docs/cycle-validation-prereg.md` §3·§4·§6.3·§8 을 실행 규칙으로 옮긴 것.
- **기준 코드:** `projects/macro-cycle-pwa` HEAD `663494d` (v31 `14b5498` + 0단계 병합 `5433be8` + 1A `663494d`).
- **작성:** 2026-12-17, 피클 2 (`@nyamnyamno26` 님의 개인 비서).
- **기계 계약:** `data/data-contract-1b.json` (스키마 `macro-data-contract/v1`, 판 `1b.1.0`, 잠금).
- **검증기:** `tools/lib/data-contract-1b.mjs` (순수 함수) · `tools/check_data_contract_1b.mjs` (CLI, 읽기 전용).
- **테스트:** `tests/data-contract-1b.test.js` 35건. 전체 `node --test tests/*.test.js` **532/532** 통과(기존 497 + 1B 35).
- **요약 한 줄:** 미국은 ALFRED 빈티지로 **역사 검증이 가능하고**(필수 13시리즈 전부 95% 이상), 한국은 빈티지가 없어 **참고 등급(K-Rev) + 전진 스냅숏(K-Live)** 으로만 인증한다. 이 차이를 말이 아니라 **코드로** 지키게 만든 것이 이 계약이다.

---

## 1. 이 계약이 막는 것

로드맵 §1 의 요구는 문장으로는 다 지킬 수 있다. 문제는 **지켰는지 알 수 없다**는 것이다. 계약은 아래 다섯 가지를 검사 가능한 규칙으로 바꾼다.

| # | 막는 것 | 왜 위험한가 | 검사 코드 |
|---|---|---|---|
| 1 | 발표 전 값 사용(누설) | 그때 알 수 없던 값으로 과거 판정을 맞히면 성적이 부풀려진다 | `CONTRACT_PRE_RELEASE_USE` |
| 2 | 결측을 0·이웃 달·평균·다른 나라 값으로 메우기 | 메운 값은 오차가 아니라 **없는 정보**다. 채우면 결측률·정확도가 왜곡된다 | `CONTRACT_FILL_FORBIDDEN` |
| 3 | 헤드라인 CPI 를 근원 자리에 넣기 | 0단계에서 실제로 있던 폴백(`krCore \|\| cpiTotal`)과 같은 결함 | `CONTRACT_HEADLINE_AS_CORE` |
| 4 | 한국 참고 등급(K-Rev)을 점수로 쓰기 | 빈티지 0%인 자료로 "한국 90점"을 만들면 인증이 아니라 날조다 | `CONTRACT_KREV_SCORED` |
| 5 | 없는 최초 공표일·빈티지 이력 주장 | 한국 API 에는 발표 시점 값이 없다. 없는 날짜를 적으면 재현이 불가능해진다 | `CONTRACT_FIRST_AVAILABLE_FABRICATED` · `CONTRACT_VINTAGE_CLAIM_UNSUPPORTED` |

---

## 2. 트랙 4개 (국가별로 다른 경로)

| 트랙 | 나라 | 빈티지 출처 | 채점 | 화면 표기 |
|---|---|---|---|---|
| **US-ALFRED** | US (한국 계열 1개 포함) | ALFRED(FRED) 빈티지 날짜·값 | 120개월 복원률 ≥95% 인 시리즈만 | `미국 역사 검증` |
| **K-REV** | KR | **없음** — 현재 개정치뿐 | **금지** | `K-Rev 참고 등급` |
| **K-LIVE** | KR | 월별 불변 스냅숏(2027-01 발표분~) | 12회 + 검증 통과 후 | `K-Live 스냅숏 N/12` |
| **MANUAL-REF** | US·KR | 없음(단일 스냅숏) | **금지** | `수동 입력 참고` |

- 같은 한국 시리즈를 과거에는 `K-REV`, 2027-01 발표분부터는 `K-LIVE` 로 **같은 `series_id`** 로 기록한다(검증기가 두 트랙을 모두 허용).
- `K-LIVE` 는 `snapshot_hash`(그 달 스냅숏의 `integrity.digest`)가 없으면 거부한다 — "그때 캡처한 값"임을 증명할 수 없으면 전진 축적이 아니다.
- 한국 수출(관세청 원자료)은 `K-REV` 계열 중에서도 **`publish_stage`(잠정/확정/재개정/연간확정)를 반드시 남긴다**(§5).

---

## 3. 레코드 스키마 (필수 15필드)

로드맵 §1 의 13개 필드에, 1B 실측에서 필요해진 2개(`track`, `publish_stage`)를 더했다.

| 필드 | 타입 | 규칙 |
|---|---|---|
| `country` | `US`\|`KR` | **재는 경제의 나라**. 원천 제공기관 국가가 아니다(DEXKOUS 는 FRED 제공이지만 `KR`). |
| `series_id` | string | `data/data-contract-1b.json` 의 `series[].id` 와 정확히 같아야 한다. |
| `source` | object | `provider`·`seriesId`·`url` 필수. |
| `observation_period` | `YYYY-MM`\|`YYYY-MM-DD` | 관측 대상 기간(발표일 아님). |
| `first_available_at` | date\|null | 그 값이 **처음 공개된 날**. US-ALFRED 필수 / K-REV **null 이어야 함** / K-LIVE 는 캡처일. |
| `vintage_at` | date\|null | 그 값이 들어 있는 판의 날짜. ALFRED 빈티지일 / K-REV 는 KOSIS `LST_CHN_DE` 또는 null. |
| `fetched_at` | ISO 8601 | 수집 시각. |
| `timezone` | string | `America/New_York` \| `Asia/Seoul`. |
| `value` | number\|null | 결측은 **null**(채우지 않는다). |
| `unit` | string | 계약 `unit` 과 같아야 한다(예: `천불`). |
| `adjustment` | enum | `sa`\|`nsa`\|`원계열`\|`원계열(명목, 통관기준)`\|`원계열(순환변동치)`. |
| `quality` | enum | `final`\|`preliminary`\|`revised`\|`annual_final`\|`missing`. |
| `snapshot_hash` | string\|null | K-LIVE 필수(스냅숏 digest). |
| `track` | enum | `US-ALFRED`\|`K-REV`\|`K-LIVE`\|`MANUAL-REF`. |
| `publish_stage` | enum | `initial`\|`preliminary`\|`final`\|`revised`\|`annual_final`\|`not_applicable`. |

**예시 — 미국(빈티지 있음)**
```json
{
  "country": "US", "series_id": "CFNAIMA3",
  "source": { "provider": "FRED", "seriesId": "CFNAIMA3", "url": "https://fred.stlouisfed.org/series/CFNAIMA3" },
  "observation_period": "2026-10",
  "first_available_at": "2026-11-23", "vintage_at": "2026-11-23",
  "fetched_at": "2026-12-17T05:43:02.605Z", "timezone": "America/New_York",
  "value": -0.12, "unit": "index", "adjustment": "sa", "quality": "final",
  "snapshot_hash": null, "track": "US-ALFRED", "publish_stage": "initial"
}
```

**예시 — 한국(개정치 + 공표 판 기록)**
```json
{
  "country": "KR", "series_id": "ECOS 901Y118/T002",
  "source": { "provider": "ECOS", "seriesId": "901Y118", "url": "https://ecos.bok.or.kr/" },
  "observation_period": "2026-10",
  "first_available_at": null, "vintage_at": null,
  "fetched_at": "2026-12-17T05:43:02.605Z", "timezone": "Asia/Seoul",
  "value": 115409957, "unit": "천불", "adjustment": "원계열(명목, 통관기준)",
  "quality": "revised", "snapshot_hash": null, "track": "K-REV", "publish_stage": "revised"
}
```

---

## 4. 시리즈 명세

### 4.1 미국 18 (`series.us`)

| 시리즈 | 내용 | 블록 | 쓰임 | G-1 필수 | 공표 시차 SLA | 120개월 복원 | 채점 |
|---|---|---|---|---:|---:|---:|---|
| CFNAIMA3 | 시카고연은 전미활동지수 3개월 평균 | B2+합성 | 경기 G(0.60) | ✅ | 33일 | 96.7% | O |
| IC4WSA | 신규 실업수당 청구 4주 평균 | B2 | 경기 G(0.40) | ✅ | 14일 | 98.3% | O |
| CPILFESL | 근원 CPI | B4 | 물가 I(0.50) | ✅ | 22일 | 98.3% | O |
| PCEPILFE | 근원 PCE | B4 | 물가 I(0.50) | ✅ | 38일 | 97.5% | O |
| DFII5 | 5년 TIPS 실질금리 | B3 | 게이트 R | ✅ | 11일 | 100% | O |
| DFF | 연방기금 실효금리 | B3 | 게이트 R | ✅ | 11일 | 100% | O |
| NFCI | 전미금융여건지수 | B3 | 게이트 R·경보 | ✅ | 14일 | 100% | O |
| T10Y3M | 10년-3개월 | B3 | 게이트 R | ✅ | 11일 | 100% | O |
| T5YIFR | 5년 후 5년 기대인플레 | B3 | 참고 경보 | ✅ | 11일 | 100% | O |
| DGS2 | 2년물 | B3 | 참고 | ✅ | 11일 | 100% | O |
| INDPRO | 산업생산 | B1 | 확인 카드 | ✅ | 26일 | 99.2% | O |
| RRSFS | 실질 소매판매 | B1 | 확인 카드 | ✅ | 25일 | 98.3% | O |
| DEXKOUS | 원/달러 환율 | B3 | v26 환율 축 | ✅ | 14일 | 100% | O |
| IRLTLT01KRM156N | 한국 장기금리(OECD) | B3 | 한국 G 보조 | — | 23일 | **89.2%** | **X** |
| T10Y2Y | 10년-2년 | B3 | 10지표 us-9 | — | 11일 | 100% | O |
| BAMLH0A0HYM2 | 미국 HY OAS | B3 | 10지표 us-10 | — | 45일 | **30.8%** | **X** |
| CPIAUCSL | CPI 총지수(헤드라인) | B4 | 미사용 대조군 | — | 22일 | 98.3% | O |
| PCEPI | PCE 총지수(헤드라인) | B4 | 미사용 대조군 | — | 38일 | 97.5% | O |

- **G-1 필수 13개** = 1A 가 "CFNAI~DEXKOUS"로 센 범위. 전부 `US-ALFRED` 이고 95% 이상이다 → **미국 G-1 충족**.
- `CPIAUCSL`·`PCEPI` 는 판정 입력이 아니므로 필수에서 뺐다(1A 표에는 측정 대상으로만 있었다).
- **`IRLTLT01KRM156N` 은 한국 계열이지만 FRED(OECD) 경유라 빈티지가 있다.** 다만 89.2% 로 95% 관문에 못 미쳐 **G-2(공식 전환점 ±3개월 100% 확인)에 쓰지 않는다**. 1A 한국 표는 이 계열을 `vintageAvailable=false` 로 적었는데, 같은 계열을 1A 미국 표에서는 89.2% 로 쟀다 — 계약은 **측정값(후자)** 을 따르고 이 불일치를 여기 적어 둔다.
- **`BAMLH0A0HYM2` 는 2023-12-18 이전 빈티지가 없다** → 10지표 모델을 발표 시점 값으로 2024-01 이전까지 검증하는 것은 불가능하다(1번 탭 한계, 사실 기록).

### 4.2 한국 8 (`series.kr`)

| 시리즈 | 내용 | 쓰임 | 적격 필수 | 트랙 | SLA | 직전값 한도 |
|---|---|---|---:|---|---|---:|
| ECOS 901Y067/I16E | 선행종합지수 순환변동치 | 한국 G(0.60) | ✅ | K-REV | 31일/2개월 | 1개월 |
| ECOS 901Y118/T002 | 수출금액(통관기준) | 한국 G(0.40) | ✅ | K-REV | 45일/2개월 | 1개월 |
| KOSIS DT_1J22007/QA | 근원 CPI(농산물·석유류 제외) | 한국 I | ✅ | K-REV | 5일/1개월 | 1개월 |
| ECOS 722Y001/0101000 | 기준금리 | 한국 금리 | ✅ | K-REV | 31일/1개월 | 1개월 |
| FRED IRLTLT01KRM156N | 장기금리(국고 10년) | 한국 G 보조 | ✅ | US-ALFRED | 23일/2개월 | 1개월 |
| ECOS 817Y002/010200000 | 국고채 3년 | v26 신용 스프레드 | — | K-REV | 31일/1개월 | 0 |
| ECOS 817Y002/010300000 | 회사채 3년 AA- | v26 krCreditSpread | — | K-REV | 31일/1개월 | 0 |
| ECOS 901Y009/0 | CPI 총지수(헤드라인) | 참고 표시 전용 | — | K-REV | 5일/1개월 | 1개월 |

- **적격 필수 5계열**은 1A 가 "판정 적격 개월"을 셀 때 쓴 5개와 같다(선행·수출·근원CPI·기준금리·장기금리).
- `ECOS 901Y009/0` 은 `coreInputAllowed=false` — 근원 자리에 넣으면 `CONTRACT_HEADLINE_AS_CORE`.
- 한국 계열은 `vintageAvailable=false`, `vintageEligible=false` — 채점 트랙으로 올릴 수 없다.

### 4.3 수동 20 (`series.manual`) — 1번 탭 10지표 × 2

`fixtures/macro-us.json`·`macro-kr.json` 의 지표를 그대로 옮겼다(id·label·weight·unit·source·allowDays·obsDate·releaseDate). 모두 `MANUAL-REF`, `scorable=false`. 이유: **단일 스냅숏(빈티지 0개월)** — 1A §1.2·§1.4.

---

## 5. 관세청 수출 개정 이력 실측 (1B 1번 항목)

### 5.1 우리 앱은 어디서 수출을 받는가

| 경로 | 내용 |
|---|---|
| 엔진 입력 | **한국은행 ECOS `901Y118/T002` 수출금액(천불)** — `tools/build_cycle.mjs` 의 `ecos('901Y118','T002')` → `buildKrRows`(경기 G 0.40)·`buildKrRowsV26`(수출 축) |
| 1번 탭 | `fixtures/macro-kr.json` `kr-4` 수출 증감률 — **관세청 보도자료를 손으로 입력**(2026-12-15 확정치 100.3%) |
| 관세청 API 직접 호출 | **없음**(저장소 전체에서 `apis.data.go.kr` 사용 0건) |

- ECOS 수집이 실패하면 `data/cycle.json` 의 **이전 값을 그대로 유지**하고 `meta.krSource.live=false`·`'이번 빌드에서 수집 실패 — 이전 값 유지'` 로 표기한다(대체값이 아니라 미갱신이다). 계약의 `carryMaxMonths`(월 1개월)는 이 경로가 몇 달까지 늘어나는지 막는 규칙이다.
- **2단계에서 판정 계층에 연결됐다(U-7 해소):** `tools/lib/step2-harness.mjs` 의 `contractGate()` 가 결정월마다 `carriedMonths` 를 계산해 `validateRecord` 로 검사하고, 한도를 넘으면 그 시리즈·그 달을 **결측으로 내린 뒤 기록**한다(`--strict-carry` 면 중단). 2026-12-17 실측: 2025-10~11 공표 지연으로 4건이 결측 처리됐고, 그 결과 미국 3블록 후보의 실효 가중이 0.5714~1.00 으로 올라가 **신규 확정 보류**가 걸렸다(`docs/cycle-validation-prereg.md` §3.4).

### 5.2 API 감사 (2026-12-17 실제 호출·문서)

| 확인 | 결과 |
|---|---|
| 관세청 오픈API 전체 목록 | **38건**. 개정 이력·빈티지·판 구분 전용 API **없음** |
| `관세청_수출입총괄(GW)` (15102108) 요청변수 | `serviceKey`·`strtYymm`·`endYymm` **뿐** — 판 구분 파라미터 없음 |
| `관세청_수출 주요품목별 10일 단위 잠정치` (15157908) 요청변수 | 위와 동일. 응답 필드 `priodMon`·`priodDt`(`01~10`/`11~20`/`01~31`)·`itemUsdAmt00~10` — **공표일·판 구분 필드 없음**(기술문서 docx 실물 확인) |
| 무키 호출 | `Newtrade` → **HTTP 403 / code 30** `SERVICE_KEY_IS_NOT_REGISTERED_ERROR` (서비스는 살아 있음) |
| 덮어쓰기 규칙(공식 문구) | "매월 15일경 … **전월까지의 자료를 현행화**" / 10일 단위는 "당월통계는 잠정치 기준" |

**결론:** 과거의 잠정값은 API 에서 **사라진다**. 10일 단위 API 에 월 전체 버킷(`01~31`)이 있어 "월 잠정치 계열"을 받을 수는 있지만, 그 값이 **원래 발표된 잠정값인지 현행화된 값인지 응답만으로 구분할 수 없다**(문서는 현행화라고만 적는다 — 미확인으로 남김).

### 5.3 발표 일정과 보도자료(보관하면 비교 가능)

| 시점 | 문서 | 예시 |
|---|---|---|
| 11일·21일 | 10일 단위 잠정치 | — |
| **익월 1일** | `○월 수출입 현황 [잠정치]` | 2026-10분 → 2026-11-01 발표 |
| **익월 15일경** | `○월 월간 수출입 현황 [확정치]` | 2026-10분 → 2026-11-16 / 2026-11분 → 2026-12-15 |
| **다음 해 2월** | 연간 확정 | 각주: "연간 통계확정 시(2027년 2월)까지 일부 수치는 정정될 수 있음" |

보도자료는 대한민국 정책브리핑(`korea.kr`)에 관세청 자료로 전재되고, 관세청 수출입무역통계(`tradedata.go.kr`) 첫 화면에도 `수출입 확정통계`·`수출입 잠정통계` 블록이 따로 있다. **자동 수집 경로는 없고, 그때그때 내려받아 보관해야 판 비교가 된다.**

### 5.4 실제 개정 폭 (실측)

수출, 백만 달러(통관기준).

| 월 | 잠정 (익월 1일) | 확정 (익월 15일경) | 재개정 (다음 달 확정치에 재수록) | 잠정→확정 |
|---|---:|---:|---:|---:|
| 2026-10 | **115,276** (+93.7%) | **115,410** (+93.9%) | **115,375** (+93.9%) | +134 (+0.116%) |
| 2026-11 | **121,639** (+100.2%) | **121,674** (+100.3%) | — | +35 (+0.029%) |

- **"확정치"도 최종이 아니다.** 10월은 확정(11-16) 뒤 12-15 표에서 115,375 로 다시 바뀌었다(−35).
- 개정은 직전 달에서 멈추지 않는다: 2026-09 수출은 11-01 자료에서 121,050, 11-16 확정 표에서 121,254.
- 수입·무역수지도 같이 움직인다(10월 수입 72,775 → 72,765 → 72,748, 무역수지 42,500 → 42,645 → 42,627).
- 증거·출처·전재 경로는 `data/data-contract-1b-evidence.json` 에 값 단위로 남겼다(계약이 **sha256 으로 이 파일을 잠근다** — 파일이 바뀌면 검사기가 `CONTRACT_EVIDENCE_HASH_MISMATCH` 로 멈춘다).

### 5.5 ECOS 값과 관세청 판의 대조

| 항목 | 값 |
|---|---|
| ECOS `901Y118` 2026-10 (캐시 2026-12-14 15:31 수집) | 115,409,957 천불 = **115,409.957** 백만 |
| vs 관세청 11-16 확정치 | 115,410 → **반올림 수준으로 일치** |
| vs 관세청 12-15 재개정치 | 115,375 → **+34.96 백만(+0.03%)** |
| 2026-11 | ECOS 에 **없음**(관세청 확정치는 12-15 발표) |

- ECOS 캐시를 12-15 이전에 받았으므로, 이 차이가 "ECOS 의 지연"인지 "수집 시점 차이"인지 **이 자료만으로 구분할 수 없다(미확인)**. 어느 쪽이든 **엔진 입력(ECOS)은 관세청 최신 판과 최대 0.03% 어긋날 수 있다.**
- 수출 YoY ±40% 이상치 규칙처럼 임계에 붙는 판정은 이 정도 차이로도 뒤집힐 수 있으므로, 수출 값에는 `publish_stage` 를 남긴다.

---

## 6. 공표 시차 SLA 와 의사결정 컷오프

### 6.1 컷오프

| 나라 | 기준 | 근거 |
|---|---|---|
| US | 그 달 **XNYS 마지막 세션 16:00 ET** 에 이미 공개된 최신 빈티지만 | 0단계 `data/market-calendars.json` XNYS |
| KR | 그 달 **XKRX 마지막 세션 15:30 KST** 에 이미 공개된 값만 | 같은 파일 XKRX |

발표일이 컷오프보다 늦으면 그 달 판정에 쓰지 않는다(`CONTRACT_PRE_RELEASE_USE`, 감점 §7.2 의 "발표 전 값 1건당 −5"와 같은 사건).

### 6.2 SLA 값의 성격 (측정 vs 설계 선택)

| 구분 | 시리즈 | 값 | 근거 |
|---|---|---|---|
| **측정** | 미국 18 전부 | 11~45일 | 1A `maxLagDays`(시리즈별 공표 지연 중앙값+10일, 최대 45) |
| **측정** | 장기금리(FRED) | 23일 | 1A 동일 값 |
| **일정 기반** | 근원 CPI(KOSIS) | 5일 | 국가데이터처 CPI 익월 초 발표 |
| **일정 기반** | 선행지수 | 31일 | 익월 말 발표(2026-11분 → 2026-12-30 예정) |
| **일정 기반** | 수출 | 45일 | 관세청 확정 익월 15일(16일) + **ECOS 반영 여유 1개월**(설계 선택, 측정 아님) |
| **설계 선택** | 기준금리 | 31일 | 금통위는 월중 개최 — 월 내 공표를 보수적으로 31일 |

스냅숏 점검은 일(day) 대신 **개월(lagMonths)** 로 한다(`publishLagSlaMaxMonths`): 선행·수출 2개월, CPI·기준금리 1개월. 2026-12 스냅숏 실측값(선행 2·수출 2·근원CPI 1·기준금리 1·장기금리 2)은 모두 한도 안이다.

---

## 7. 규칙 24개 (코드 → 의미)

| # | 코드 | 심각도 | 내용 |
|---|---|---|---|
| R23 | `CONTRACT_RECORD_FIELD_MISSING` | error | 필수 필드 없음 / 형식 오류 |
| R1 | `CONTRACT_UNKNOWN_SERIES` | error | 계약에 없는 시리즈 |
| R2 | `CONTRACT_COUNTRY_MISMATCH` | error | 나라 불일치 |
| R3 | `CONTRACT_TRACK_MISMATCH` | error | 트랙 불일치(임의로 채점 트랙으로 올리기 금지) |
| R4 | `CONTRACT_FILL_FORBIDDEN` | error | 결측 대체·proxy·대체값 위장 |
| R5 | `CONTRACT_HEADLINE_AS_CORE` | error | 헤드라인 CPI 를 근원 자리에 |
| R6 | `CONTRACT_PRE_RELEASE_USE` | error | 발표 전 값 사용(누설) |
| R7 | `CONTRACT_FIRST_AVAILABLE_MISSING` | error | 미국 레코드에 최초 공표일·빈티지 없음 |
| R8 | `CONTRACT_FIRST_AVAILABLE_FABRICATED` | error | K-REV 에 없는 최초 공표일 |
| R9 | `CONTRACT_KREV_SCORED` | error | K-Rev·수동 입력으로 점수 내기 |
| R10 | `CONTRACT_CROSS_COUNTRY_SUBSTITUTE` | error | 한국 값을 미국 지표로 대체 |
| R11 | `CONTRACT_VINTAGE_CLAIM_UNSUPPORTED` | error | 개정 이력 없다는데 "이력 있음" |
| R12 | `CONTRACT_PUBLISH_STAGE_MISSING` | error | 한국 수출 공표 판 미기록 |
| R13 | `CONTRACT_SNAPSHOT_HASH_MISSING` | error | K-LIVE 스냅숏 해시 없음 |
| R14 | `CONTRACT_UNIT_MISMATCH` | error | 단위 불일치(천불↔백만 달러) |
| R15 | `CONTRACT_ADJUSTMENT_MISMATCH` | warn | 계절조정 여부 차이 |
| R16 | `CONTRACT_CARRY_EXCEEDED` | error | 직전 값 사용 한도 초과 |
| R17 | `CONTRACT_SLA_BREACH` | warn | 관측 월 + SLA 지났는데 값 없음 |
| R18 | `CONTRACT_COVERAGE_BELOW_FLOOR` | error | 필수 시리즈 95% 미달 |
| R19 | `CONTRACT_COVERAGE_MISMATCH` | error | 계약 ↔ 1A 실측 목록 불일치 |
| R20 | `CONTRACT_SNAPSHOT_MISSING_SERIES` | error | 스냅숏에 필수 원천 없음 |
| R21 | `CONTRACT_SNAPSHOT_LAG_BREACH` | warn | 스냅숏 관측 지연 초과 |
| R22 | `CONTRACT_EVIDENCE_HASH_MISMATCH` | error | 증거 파일 해시 불일치(계약이 낡음) |
| R24 | `CONTRACT_SLA_INCONSISTENT` | warn | SLA 가 1A 실측 지연보다 짧음 |

- **오류 1건이라도 있으면 검사기 종료코드 1** — 채점·판정 실행에 쓰지 않는다.
- 경고는 실행을 막지 않지만 화면·보고서에 **사유를 표시**해야 한다(로드맵 §4 "결측 사유 표시").

---

## 8. 검사·재현

```bash
cd projects/macro-cycle-pwa

# 계약 검사(읽기 전용, 오류 0이면 exit 0)
node tools/check_data_contract_1b.mjs
node tools/check_data_contract_1b.mjs --json            # 기계 판독
node tools/check_data_contract_1b.mjs --snapshot=data/macro-snapshots/2026-12.json
node tools/check_data_contract_1b.mjs --print-contract  # 계약 원문 출력

# 1B 테스트만 / 전체
node --test tests/data-contract-1b.test.js     # 35/35
node --test tests/*.test.js                    # 532/532
```

현재 결과(2026-12-17):

```
계약 data/data-contract-1b.json (1b.1.0, 잠금 2026-12-17)
시리즈: 미국 18 · 한국 8 · 수동 20
스냅숏: data/macro-snapshots/2026-12.json
결과: 오류 0건 · 경고 0건 — 통과
```

---

## 9. 미확인·열린 항목 (추측으로 채우지 않는다)

| # | 항목 | 상태 |
|---|---|---|
| U-1 | 관세청 오픈API **응답 값**(서비스키 미보유) | 요청변수·응답 필드 명세와 무키 오류까지 확인. 값 미확인 |
| U-2 | 10일 단위 `01~31` 버킷이 과거 달에 대해 **원래 잠정값을 보존하는지** | 문서는 "현행화"만 기술, 응답에 판 구분 없음 → 미확인 |
| U-3 | 관세청 **비공개** 개정 이력 시스템 존재 여부 | 공개 문서에 없음. "없다"고 단정하지 않음 |
| U-4 | ECOS 가 관세청 개정을 반영하는 **지연 규칙** | 공개 문서 없음. 5.5 의 차이는 수집 시점 차이와 구분 불가 |
| U-5 | 미국 빈티지 **값** 전체 자동 수집 | `FRED_API_KEY` 필요(1A O-1). 지금은 날짜 목록만 |
| U-6 | 1A 한국 표의 `FRED IRLTLT01KRM156N` `vintageAvailable=false` | 미국 표(89.2%)와 불일치. 계약은 측정값을 따름 — 1A 문서 수정은 별건 |
| U-7 | 수집 실패 시 이전 값 유지 기간의 강제 | **2단계에서 연결됨** — `step2-harness.contractGate()` 가 `carriedMonths` 를 계산해 검사하고 한도 초과 시 결측 처리·기록(2026-12-17 실측 4건). `build_cycle.mjs`(월간 빌드) 경로는 여전히 이 검사를 부르지 않는다 — 3단계 과제 |

---

## 10. 이번에 바꾼 파일

| 파일 | 변경 |
|---|---|
| `data/data-contract-1b.json` **(신규)** | 기계 계약(시리즈 46 = 미국 18 + 한국 8 + 수동 20, 트랙 4, 규칙 24, 컷오프·SLA·증거 해시) |
| `data/data-contract-1b-evidence.json` **(신규)** | 관세청 개정 이력 실측(API 감사·발표 일정·개정 폭·ECOS 대조·미확인) |
| `tools/lib/data-contract-1b.mjs` **(신규)** | 계약 로드·정합성·실측 대조·스냅숏 점검·레코드 검증(순수 함수, 쓰기 없음) |
| `tools/check_data_contract_1b.mjs` **(신규)** | 검사 CLI(읽기 전용, `--json`·`--snapshot`·`--print-contract`) |
| `tests/data-contract-1b.test.js` **(신규)** | 35건 |
| `docs/data-contract-1b.md` **(신규)** | 이 문서 |
| `docs/roadmap-90-status.md` | 1단계 상태에 1B 완료 반영 |
| `package.json` | `check:contract` 스크립트 추가 |

**바꾸지 않은 것:** `data/backtest.json`·`data/cycle.json`·`data/r36-shadow-log.json`·`data/r39-kr-c1-shadow-log.json`·`data/market-calendars.json`·`data/roadmap-90-p0-evidence.json`·`app/*` — 해시·mtime 불변(테스트 `검사기는 보호 대상 파일을 읽거나 쓰지 않는다`). 기존 untracked 4개 파일도 건드리지 않았다.
