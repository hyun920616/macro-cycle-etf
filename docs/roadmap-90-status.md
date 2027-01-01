# 로드맵 90 — 0단계(P0) 상태표

- 작성 2026-12-17 · 브랜치 **`feat/roadmap-90-step0`**(작업 당시 기준 커밋 **`14b5498`** = v31, `main`)
- 작업 폴더였던 `projects/macro-cycle-pwa-roadmap90`(git worktree)은 병합 후 정리했다(브랜치도 삭제, 이력은 병합 커밋 `5433be8` 의 두 번째 부모 `e185513`).
- 지시서: `attachments/2026-12-17/macro-cycle-etf-roadmap-90.md-*.txt` — '시작하자마자 할 일' + '0. P0'
- 보존 기록(커밋·파일 SHA-256·도구 버전): `docs/roadmap-90-baseline.json`
- 2026-12-17 **`main` 병합(`5433be8`)·푸시·라이브 반영 완료** — 다만 병합 후 `app/engine.bundle.js` 가 구버전이라 원본 엔진과 어긋나 있어 번들을 다시 만들어 `6c6bd92` 로 올렸다(테스트 468/468·라이브 200·콘솔 오류 0).
- **실제 O0 기록은 하지 않았다** — `--approve-o0`(또는 증빙 `o0Approved:true`) 전에는 기록기가 원장을 원복하고 exit 2 로 멈춘다.
- 41라운드 5자 토론(v2 합의, `handoffs/💬-41라운드-v31-90점-로드맵-원문-5자-토론/r41-consensus.md`)의 0단계 보강 5건을 반영했다(아래 §2-B).
- **2026-12-17 2단계 커밋:** 로컬 커밋(`git log --oneline` 의 `feat(로드맵90 2단계)` · 부모 `d5cf134`) — 미국 3블록 후보 고정·비교 실행기·1B 계약(U-7) 연결, 테스트 556/556. **푸시·배포는 하지 않았다.**
- **2026-12-17 3단계 커밋:** 로컬 커밋(`feat(로드맵90 3단계)`) — 공식 사후 라벨 등록부(NBER·국가데이터처 기준순환일) + 정량 채점 실행기, 테스트 **584/584**(556 + 3단계 28). **푸시·배포는 하지 않았다.**
- **2026-12-17 4단계 커밋:** 로컬 커밋(`feat(로드맵90 4단계)`) — 2번 탭에 **검증 등급 카드**(미국 G0·관문 미달·미인증 / 한국 Track K-Rev 참고 등급·고정 경고)와 히어로 배지. 실전 계산 로직 무수정, 테스트 **592/592**(584 + 4단계 8). **푸시·배포는 하지 않았다**(배포는 게이트 d).
- **2026-12-17 추가:** 1단계(한·미 데이터 계약)의 1A·1B 가 끝났다 — 1A `docs/r41-1a-vintage-report.md`, 1B `docs/data-contract-1b.md`(계약 잠금 `data/data-contract-1b.json`). 이 문서의 §1 상태표만 갱신하고 0단계 기록은 그대로 둔다(§2-C).

## 1. 단계 상태

| 단계 | 완료 조건 | 상태 | 담당 모듈 | 의존성 | 테스트 / 증거 |
|---|---|---|---|---|---|
| **0. 안전장치·기준선** | 알려진 재현 사례 차단 + 기존 운용 출력·원장 동일 | **구현·검증 완료(브랜치)** | `tools/lib/market-calendar.mjs`(신규) · `tools/lib/month-end.mjs` · `tools/record_shadow_month.mjs` · `tools/r36_shadow_log.mjs` · `tools/r39_kr_c1_shadow_log.mjs` · `tools/build_cycle.mjs` · `engine/cycle.js` · `tools/p0_preflight.mjs`(신규) · `data/market-calendars.json`(신규) | 거래소 공식 달력(2026 XNYS·XKRX, 2027–28 XNYS) | `tests/roadmap90-step0.test.js` (a)~(h)+보강 4건+드라이런 13건 · 전체 468/468 · `docs/roadmap-90-testlogs/*.txt` |
| 1. 한·미 데이터 계약 | 발표 시점·개정·결측 입력·감사 로그·당시 재생 | **1A·1B 완료(2026-12-17)** — 2단계(비교군·모형 설계) 대기 | `tools/vintage_coverage.mjs`(1A) · `tools/capture_macro_snapshot.mjs`(1A) · `data/data-contract-1b.json` · `tools/lib/data-contract-1b.mjs` · `tools/check_data_contract_1b.mjs` · `docs/r41-1a-vintage-report.md` · `docs/data-contract-1b.md` · `docs/cycle-validation-prereg.md`(초안) | 0단계 통과, ALFRED 공개 페이지, 관세청 오픈API 문서 | `tests/vintage-coverage.test.js` 13 + `tests/macro-snapshot.test.js` 16 + `tests/data-contract-1b.test.js` 35 · 전체 532/532 · 원자료 `data/macro-vintage-coverage.json`·`data/data-contract-1b-evidence.json` · 첫 스냅숏 `data/macro-snapshots/2026-12.json` |
| 2. 비교군·모형 설계 | 기준모형·개선안·사전등록·비교 실행기 | **완료(2026-12-17)** — 미국 3블록 적격 2개·한국 참고 2개 고정, 비교 실행기·1B 계약 연결 | `data/roadmap-90-step2-candidates.json` · `tools/lib/step2-blocks.mjs` · `tools/lib/step2-harness.mjs` · `tools/roadmap90_step2.mjs` · `docs/cycle-validation-prereg.md` §3.4·§5·§11.5 | 1단계(계약 1b.1.0) | `tests/roadmap90-step2.test.js` 24 · 전체 **556/556** · `data/roadmap-90-step2-blocks.json`·`-comparison.json`(digest `84a55780…`) |
| 3. 정확도·강건성 | 미사용 기간 비교·전환점 성적·실패 원인 | **완료(2026-12-17)** — 공식 라벨 등록부·정량 채점 실행기. **점수 없음**(잠정 문턱·개정치) | `data/cycle-labels.json`(신규) · `tools/lib/step3-labels.mjs` · `tools/lib/step3-score.mjs` · `tools/roadmap90_step3.mjs` · `docs/roadmap-90-step3-report.md` · prereg §11.6 | 1·2단계 | `tests/roadmap90-step3.test.js` 28 · 전체 **584/584** · `data/roadmap-90-step3-scoring.json`(digest `93432858…`) |
| 4. 화면·운영·최종 채점 | 위험 표시·장애 대응·배포 전 검증·양국 점수 | **화면 문구·배지 정비 완료(2026-12-17)** — 미검증·참고 등급 표시. **점수·인증 아님**(G0). 운영·배포 전 검증과 최종 채점은 대기 | `app/app.js`(`cyGradeCard`·`GRADE`) · `app/styles.css`(`.cy-grade`) · `tests/roadmap90-step4.test.js` · `tools/check_roadmap90_step4.py` | 4단계(문구) ← 2·3단계 · 배포는 게이트 d | 테스트 **592/592** · `docs/roadmap-90-testlogs/after-step4-full-suite.txt`·`after-step4-browser-check.txt` · `screenshots/step4-*.png` |
| 별도. ETF 섀도우 | 기존 사전등록 관측 | **기록기 개발만**(0단계 병행) — O0 미기록 | `tools/record_shadow_month.mjs` | 사용자 승인(O0) | — |

## 2. 0단계 요구 → 구현 → 증거

| # | 지시서 요구 | 구현 | 확인(테스트) |
|---|---|---|---|
| ① | 계좌→필수 시장·가격 원천·시간대 매핑 | `market-calendar.mjs ACCOUNT_MARKETS`: `us-direct`/`us-isa` → **XNYS**(America/New_York, 16:00, Yahoo 수정종가, ISA는 +FRED DEXKOUS 환산) · `kospi-isa` → **XKRX**(Asia/Seoul, 15:30) | (b), (d) |
| ② | 거래소 공식 달력 버전·예상 마지막 세션 저장 | `data/market-calendars.json`(version `2026.1`, NYSE 페이지·KRX 2026 휴장일 17일, 교차 확인 3곳) → `expectedLastSession()` 이 달마다 계산 | (a)(b)(d) |
| ③ | 실제 종가 도착 전 `pending` | `verifyMonthEnd()`: 달력 마지막 세션 ≠ 원천 마지막 관측 → `session_missing`(기록 금지) | (a)(c) |
| ④ | 36R 두 계좌 각자 자료 · 국내 C1 별도 시장 | `resolveAccountsMonthEnds()` — 계좌마다 자기 `dates`, 한 계좌라도 미확정이면 그 달 미기록(`account_mismatch`) | (a)(b)(d) |
| ⑤ | 다음 달 자료 3일 유입으로 휴장 추정 금지 | `holiday_grace` 규칙·`nextMonthConfirmTradingDays` **삭제**. 다음 달 거래일 수는 정보로만 남김 | (a) — 12/30+1월 4일에도 O0 0행 |
| ⑥ | 달력 모호 시 대기 | 연도 미공표·불완전(`complete:false`) → `not_published`, 원천에 달력 휴장일 존재 → `calendar_conflict`(blocked) | (a)(b)(d) |
| ⑦ | O번호 = O0부터 달력 월 차이, 빠진 달 건너뛰기 금지 | `monthDiff`/`assignObservationNumbers`, `validateLedgerTransition` 이 `observation != monthDiff` 또는 목록 순번 불일치를 차단 | (d) |
| ⑧ | 확정행 키 `ledgerId+YYYY-MM` | 기존 유지 + 상태 파일 `records[].key`·원장 진단(`diagnoseRecordedMonths`)에 `observation_number_mismatch` 추가 | (c)(d) |
| ⑨ | 보류·오류·확정 분리, 충돌 시 기록 후 중단 | `observations`(확정) / `heldAttempts`(보류) / `stateHistory`(오류) / `runLog` — 충돌은 `month_last_day_changed`·`duplicate_month` 로 차단·원복 | (c)(d) |
| ⑩ | 비정상 데이터·동시 실행·중단 재시도 | 잠금(exit 4) · 이상치 ±60% 차단(기존) · 상태 파일 유실 시 원장에서 `recovered` 복구 | (d) |
| ⑪ | 확정 원장 덮어쓰기 금지 | `validateLedgerTransition` 기존 관측 불변 + 실패 시 원장 바이트 원복 | (c)(d) |
| ⑫ | 한국 헤드라인 CPI → 근원 CPI 금지 | `build_cycle.mjs` 의 `krCore \|\| cpiTotal` **5곳 제거**(`coreMap`만 사용). 화면에는 `kr.inflation.headlineReference`(참고값)로 별도 표시 | (g) |
| ⑬ | 근원 입력 없으면 새 국면 확정 금지 | 엔진: 근원 입력 없으면 `i=null` → `rawSeason=null` → 확정 유지(신규 확정 없음). `summarize().inflation.blockedReason='core_input_missing'` | (g) |
| ⑭ | 미국 CPI/PCE 한쪽 결측 — 가용 축·출처·확정 가능 여부 명시, 기준 완화 금지 | `inflationGap()` 이 `availableAxes`·`source`·`singleSource`·`confirmable`·`blockedReason` 반환. 계산 방식은 22R D 그대로(완화 없음), 데이터에 `us.inflationCoverage` | (g) 부가 |
| ⑮ | 연속월 판정 월 키 검증·누락 초기화 | `confirmSeasons()` 가 월 키 형식 오류·중복·1개월 미만 간격에서 `candidate/streak` 초기화, `monthKeyValid` 기록 | (g) |
| ⑯ | 자동 실행 전 조건(CI·데이터 스냅숏 대조) | `tools/p0_preflight.mjs` → `data/roadmap-90-p0-evidence.json`(tests pass + **P0 구현 파일 해시** + 데이터 SHA-256). 기록기는 `passed`·파일 해시·데이터 해시 대조 실패 시 원장에 쓰지 않고 exit 2 | (부가), `verifyP0Evidence` |
| ⑰ | 초회 드라이런, 이후 모의 원장만 | `--dry-run`(임시 디렉터리, 잠금 파일도 안 만듦) · `--mock-dir=<경로>`(모의 원장) | (부가), (b)(c)(d) |
| ⑱ | 실제 O0 기록은 이 지시만으로 승인 아님 | `processLedger` 가 앵커 생성 시 `--approve-o0`(또는 증빙 `o0Approved`) 없으면 원장 원복·exit 2 | (d) 부가 |
| ⑲ | 테스트가 만든 파일을 기존 원장과 분리 | 모의·드라이런은 `os.tmpdir()`/`--mock-dir` 에만 씀. 기존 원장 SHA-256 불변 | (h) |

## 2-B. 41라운드 합의(v2) 0단계 보강 5건

| # | 보강 요구 | 구현 | 확인 |
|---|---|---|---|
| B-1 | 3일 휴장 추정(`holiday_grace`) **완전 폐기** · (b)는 **연도별 공식 휴장일 정적 테이블(출처·버전 해시)** 로 검증 | 규칙·`nextMonthConfirmTradingDays` 삭제. `data/market-calendars.json` 에 출처(URL·확인일)·`version`·`versionHash`(테이블 해시) 고정, `tableHash()` 로 재계산 검증, 기록기·원장 스탬프에 `versionHash`·`integrity` 기록 | `(b-0)` — 버전 해시 `fbf3d69b…` 상수 고정·출처 URL/확인일·연도별 `complete`·XNYS 12/31 거래일 / XKRX 12/31 휴장 |
| B-2 | `dataFreshnessForDue()` 공통 참조(`kospi-isa ?? us-direct`) 제거 — 36R 최신성에 국내 계좌 날짜 금지 | 함수 삭제. `ledgerMonthStatus()` 가 **원장별 계좌 목록**으로만 판정(36R=us-direct·us-isa→XNYS, 39R=kospi-isa→XKRX) | `round39-followup ⑧` — 미국 두 계좌를 12/30 에서 끊고 국내는 1월까지 넣어도 **36R 12월은 미완료**, C1 은 12/30 확정 |
| B-3 | O번호 달력 월 차이 통일(36R·39R `findIndex` 제거) | 두 기록기 모두 `target.observation`(=`monthDiff(anchorMonth, month)`)만 사용, 없으면 예외. `validateLedgerTransition` 이 목록 순번≠월 차이도 차단 | `(d)` 월 연속성 위반·`(d-2)` O번호 |
| B-4 | 공통 승인 가드·원자성·직전 월말 상태 불변 | ① `verifyP0Evidence()` 하나로 증빙·데이터 해시·**P0 구현 파일 해시**·**0단계 테스트 계약** 검증 ② 갱신은 원장 사본(`.next`)에 쓰고 **검증 통과 후 rename** 으로 확정(실패 시 원본 바이트 무변경·임시 파일 정리) ③ 앵커는 **달력의 그 달 마지막 세션**이어야 함 ④ `portfolioStateDigest()` 로 직전 월말 포트폴리오 상태·사전등록·문턱 블록 불변 검증(실행로그에 before/after 지문) ⑤ 드라이런 무기록 | `(d)` 원자성(차단 시 원본·`.next` 무변경) · `(d-2)` 변조 차단 3종 · `(d-3)` 증빙 없음/실패/데이터 불일치 차단 · `(부가)` 드라이런 diff 0 |
| B-5 | `diff 0` 에 **v26 섀도우 무간섭** 포함 | v26 도 `coreCpi: coreMap`(KOSIS 근원)만 사용. `data/cycle.json`(v26 산출물) 해시 불변 확인 + v26 `G_kr` 이 근원 CPI 와이어링과 무관함을 산출로 확인 | `(h-2)` — cycle.json 해시·배선 정적 검사·`buildKrRowsV26` G_kr 동일 |

> 부수 수정: 기록기가 일찍 종료할 때(`process.exit`) 잠금 해제가 건너뛰어져 `.shadow-month.lock` 이 남던 문제를 `runOnce()` 반환 구조로 고쳤다(가드 실패·라이브 미승인 경로 모두 정리).

## 2-C. 1단계 1B — 한·미 데이터 계약(2026-12-17)

1A(`docs/r41-1a-vintage-report.md`) 뒤에 붙는 1B. 전문은 **`docs/data-contract-1b.md`**, 기계 계약은 `data/data-contract-1b.json`. 0단계·1A 파일은 바꾸지 않았다.

| # | 1B 요구 | 구현 | 확인 |
|---|---|---|---|
| ① | 미국·한국 각각의 데이터 계약(필수 지표·출처·공표 시차 SLA·결측/대체 금지·빈티지 트랙) | `data/data-contract-1b.json` — 시리즈 46(미국 18·한국 8·수동 20), 트랙 4(`US-ALFRED`·`K-REV`·`K-LIVE`·`MANUAL-REF`), 규칙 24, 컷오프(XNYS 16:00 ET·XKRX 15:30 KST), 증거 해시 | `data-contract-1b` 1·2·3·4 |
| ② | 1A 실측·`macro-vintage-coverage.json` 기준 계약 위반 시 명확한 오류/경고 | `tools/lib/data-contract-1b.mjs`(순수 함수) + `tools/check_data_contract_1b.mjs`(읽기 전용 CLI). 목록 불일치·95% 미달·SLA 모순·증거 해시 불일치를 코드로 낸다 | 6·7·8·11·12 |
| ③ | 미국 13필수 / 95% 미달 2건 처리 명시 | `requiredForG1` 13개(CFNAI~DEXKOUS) 전부 `US-ALFRED`·≥95%. `IRLTLT01KRM156N`(89.2%)·`BAMLH0A0HYM2`(30.8%)는 필수 제외 + 이유 기록 | 4 |
| ④ | 한국 트랙 분리(기준 하향 금지) | `K-REV` 7계열은 `vintageAvailable=false`·채점 금지, 같은 `series_id` 로 `K-LIVE`(2027-01~) 기록. K-Rev 로 점수 내면 `CONTRACT_KREV_SCORED` | 5·14·15·25 |
| ⑤ | 관세청 수출 잠정→확정 개정 이력 실측 | `data/data-contract-1b-evidence.json` — 오픈API 38건 감사, 요청변수에 판 구분 없음, 전월 현행화 규칙, 2026-10·11 잠정→확정→재개정 실측(115,276→115,410→115,375 / 121,639→121,674), ECOS 대조 | 7·9·13 |
| ⑥ | 계약 위반 레코드 차단(누설·결측 대체·헤드라인/근원 혼입·나라 대체·직전값 한도) | R1~R24. 각 위반마다 전용 코드·심각도(error/warn) | 16~28 |
| ⑦ | 보호 대상 diff 0 | 검사기가 `data/cycle.json`·원장·달력·`app/*` 를 읽지도 쓰지 않는다 | 33 |

- 계약 정의는 **잠금**(`status: locked`, `1b.1.0`). 시리즈·필수 여부·트랙·금지 규칙을 바꾸려면 사전등록 §9 게이트(c) 승인 후 새 판으로 남긴다.
- 1A 한국 표의 `FRED IRLTLT01KRM156N vintageAvailable=false` 는 미국 표(89.2%)와 어긋난다. 계약은 측정값을 따랐고 이 사실을 `docs/data-contract-1b.md` §4.1·§9 에 남겼다(1A 문서 수정은 별건).
- 관세청은 **개정 이력 API 를 제공하지 않고 값이 현행화로 덮인다.** “확정치”도 최종이 아니고 연간 확정(다음 해 2월)까지 정정된다 — 수출 값에는 `publish_stage` 를 남긴다.

## 2-D. 2단계 — 미국 3블록·후보 고정·비교 실행기(2026-12-17)

전문은 **`docs/cycle-validation-prereg.md`** §3.4(측정 정의·실측)·§5.1~5.3(후보 고정)·§11.5(실행 결과).

| # | 2단계 요구 | 구현 | 확인 |
|---|---|---|---|
| ① | CFNAI 구성 포함·상관 중복 정리 | `data/roadmap-90-step2-candidates.json` `compositionOverlaps` — CFNAI↔청구는 **구성 포함으로 같은 블록**(실측 \|ρ\|=0.58 < 0.85, 상관만으로는 못 잡음) | step2 8·9 |
| ② | 블록 정의(B1 실물·B2 고용·B3 금융·B4 물가)에 맞는 3블록 구조 | B1 을 **B1a 생산(INDPRO)·B1b 내수(RRSFS)** 로 나눠 국내 실물 3블록을 채움. B3 금융은 **게이트 전용(방향 가중 0)** — §7.6(금리·신용은 방향 채점 대상 아님) | step2 5·7, blocks.json `definitions` |
| ③ | 적격성(3블록 이상·단일 블록 ≤50%)을 실제 데이터로 검증 | 설계 가중·결측 재가중 실효 가중(월별)·빼보기 기여도 계산. US-C1·C2 **적격**, KR-C1 **부적격**(블록 2·0.60), v31 사실상 1블록(소급 없음) | step2 6·7·22, blocks.json `eligibility`·`contributions` |
| ④ | 미국 기준모형 1 + 개선 후보 1~2 고정 | US-BASE(생산 단독) · **US-C1**(0.40/0.30/0.30 가중합) · **US-C2**(같은 3블록 중앙값) · US-V31 비교군 | step2 1·2·4 |
| ⑤ | 한국 K-Rev 참고 기준모형 1 + 후보 1~2 (90점 금지 유지) | KR-BASE · KR-C1(선행 0.60+수출 0.40, **부적격 기록**) · KR-C2(생산·취업자 3블록안, **데이터 없음 → 미실행**) | step2 21, comparison.json `notExecuted` |
| ⑥ | §7 채점표·잠정 문턱은 잠정 표기 유지 | 문서에 그대로 `잠정 제안값` 표기. 후보 파일은 "후보·모형 정의만 고정"을 명시 | step2 4(문서 일치) |
| ⑦ | 1B 계약 호출·U-7 연결 | `contractGate()` 가 레코드 15필드를 만들어 `validateRecord` 로 검사. 누설 0(컷오프 이후 값 배제), **직전 값 한도 초과 → 결측 처리·기록**(`--strict-carry` 면 중단) | step2 12~17 |
| ⑧ | 신규 단위·적격성·재현성 테스트 + 기존 532 유지 | `tests/roadmap90-step2.test.js` 24건 · 전체 **556/556** | 556/556 |
| ⑨ | 보호 대상 diff 0 · 로컬 커밋만 | 실행기가 보호 대상을 읽지도 쓰지 않는다(테스트). 푸시·배포 없음 | step2 23 |

- **실행 결과(점수 아님):** US-C1 ↔ US-V31 국면 84.2%·방향 84.7% 일치, US-C2(중앙값) ↔ US-C1 국면 48.3% — 결합 방식 하나로 확정 국면이 크게 달라진다. **어느 쪽이 나은지는 라벨 없이 말하지 않는다**(§11.5 읽는 법 1~5).
- **U-7 연쇄:** 2025-10~11 공표 지연 → 청구·근원CPI·실질소매가 한도 초과로 결측 → US-C1 실효 가중 0.5714~1.00 → **신규 확정 보류 3개월**(2025-10·11·2026-02). 2026-02 는 원천 결측(RRSFS 2025-10 값 없음)이 3개월 변환을 null 로 만든 경우로, 같은 안전장치에 걸렸다. 계약이 판정까지 내려온 첫 사례다.
- **한계(숨기지 않음):** 값은 **개정치**(빈티지 값 없음, 1A O-1) → G1 인증 근거 아님. 과거 109개월 컷오프는 '마지막 평일' 근사(±3일 민감도 4.47%/15.38%). 한국 국내 생산·고용 시리즈가 계약에 없어 KR-C2 는 미실행.

## 2-E. 3단계 — 공식 사후 라벨(NBER·한국 기준순환일) 정량 채점(2026-12-17)

전문은 **`docs/roadmap-90-step3-report.md`**, 채점 규칙 요약은 prereg §11.6. **점수 없음**(§7.1·§7.5 잠정, 게이트 c 미승인).

| # | 3단계 요구 | 구현 | 확인 |
|---|---|---|---|
| ① | 미국 NBER 공식 정점·저점을 **실제 출처**에서 확인해 JSON 등록부로 | `data/cycle-labels.json` `us` — NBER 표(N1, `last updated 03/14/2023`)와 공지 목록(N2)에서 1980~2020 6쌍 + **발표일**. 2026-12-17 조회 시 마지막 발표는 2021-07-19(2020-04 저점) — 이후 새 전환 없음 | step3 2·5 |
| ② | 한국 기준순환일(잠정/미확정 포함)을 실제 출처에서 | `kr` — 2026-12-17 시점: S1·S2 표대로 2017-09·2020-05 잠정. **2026-12-30 발표(S4, v1.1.0) 반영 후: 제11순환기 정점 2017-11(수정·확정)·제12순환기 저점 2020-05(확정)·제12순환기 정점 2022-09(잠정), 다음 저점 미설정(null)** | step3 3·4, `docs/kr-reference-date-2026-12-30-recalc.md` |
| ③ | 추측 날짜 금지 | 미설정 항목은 null + `scheduledAnnouncement`. 검증기가 `LABEL_INVENTED_PENDING` 으로 날짜 삽입을 막는다 | step3 1·4 |
| ④ | 미국 4모형·한국 2모형 채점(탐지율·F1·시차·오경보/연·미확정률·최대 연속) | `tools/roadmap90_step3.mjs` — 변형 4종(경기 방향/확정 국면/방향+2개월/겨울) × 매칭 ±3(±6 민감도) | step3 7~16·21 |
| ⑤ | **의사결정 가능 시점** 기준 시차 | 주 = 인식일(사건 월 컷포프) − 라벨 월 값 공표일(ALFRED 실측). 한국은 공표일 부재로 **계산하지 않음**(추정 금지) | step3 15 |
| ⑥ | §7.7 최소 검증량 **실측** + 현재 창과 확장 창 구분 | `minVerification` + `labels.windowSurvey`(120·144·미국 2순환기·한국 3순환기 창) | step3 17·18·19·23 |
| ⑦ | 원칙: 잠정 유지 · 미국 참고 채점 · 한국 K-Rev 참고(90점 금지) | `policy` 블록에 문장으로 고정, 테스트로 검사 | step3 22 |
| ⑧ | 보호 대상 diff 0 · 로컬 커밋만 | 실행기가 보호 대상을 읽지도 쓰지 않는다(테스트 전후 SHA-256) | step3 20 |

**결과 요지(점수 아님)**

| 항목 | 미국 | 한국 |
|---|---|---|
| 검증 가능 라벨(±3) | 1쌍(2020-02/2020-04) | 10년 창 1쌍 · 확장 창 3쌍 |
| 최선 탐지율 | 50%(정점만) — C1 하강 전환 −3개월, V31·C1·C2 겨울 진입 +2~+3개월 | 0%(10년) · 0%(확장 0/6) |
| 저점 탐지 | 전 모형 미탐 | 전 모형 미탐 |
| §7.5 하한 | 최선 2/6 → `관문 미달 · 미인증` | 최선 2/6 → 동일 |
| §7.7 | 미충족(1/2·1/2). 2순환기 창은 ALFRED 빈티지 시작 때문에 **채점 불가** | 10년 창 미충족 · **확장 창 충족**(3/3·순환기 4)이나 참고 등급 |

- **정의 의존성(중요):** 같은 모델이 '전환'을 무엇으로 세는지에 따라 F1 0 ↔ 0.40, 미확정률 0~1.2% ↔ 78~82% 로 바뀐다. ±3개월을 ±6개월로 넓히면 **미국 네 모형 모두 탐지율 100%** 가 된다 → 실패는 '못 봤다'가 아니라 '±3개월 안에 못 봤다'다. **정의·매칭창·미확정률 정의를 게이트(c)에서 확정해야 점수를 인증에 쓸 수 있다.**
- **2026-12-31 한국 라벨 갱신·재채점 완료:** 2026-12-30 발표(2017-11 확정·2020-05 확정·2022-09 잠정) 반영. 한국 ±3 매칭 0/3(기본)·0/7(확장)로 결론 불변, 기본 창 §7.7 정점 2/2·저점 1/2(미충족), 확장 창 충족 유지, ±6 민감도에서 2022-09 정점이 처음 매칭(2023-01~03, +4~+6개월, 탐지율 33.3%·F1 0.25). 전환점 대조 분모 한국 2→3. 전문 `docs/kr-reference-date-2026-12-30-recalc.md`.
- **다음 손잡이:** `FRED_API_KEY` → 빈티지 값으로 확장 창·G-3/G-4 재현. 다음 저점(제13순환기 시작) 발표 대기(수축 지속 vs 확장 진입 판단 유보).

## 2-F. 4단계 — 미검증·참고 등급 화면 문구·배지(2026-12-17)

지시서 4단계 중 **화면 표시·문구** 부분이다. 판정·비중·주문 계산(`engine/*`, 1번 탭)은 손대지 않았다 — 바뀐 파일은 `app/app.js`(표시 함수·상수만) · `app/styles.css`(카드 스타일) · `app/sw.js`(캐시 이름) · 테스트뿐이다(§4-B).

| # | 4단계 요구 | 구현 | 확인 |
|---|---|---|---|
| ① | 미국 화면에 G0·미인증 상태를 과장 없이 | 2번 탭 맨 위 `검증 등급` 카드 + 미국 히어로 배지 `G0 · 관문 미달 · 미인증` — 개정치 참고(발표 시점 값 아님) · 12회 전진 스냅숏 **0/12** · §7 필수 관문 최선 **2/6** 통과(잠정 문턱) | step4 ②⑤ · 브라우저 3뷰포트 |
| ② | 한국 고정 경고 배지 + 제거 조건 | 한국 히어로 안 `Track K-Rev (참고 등급 · 과거 시점 복원 0% · 전진 12회 K-Live 축적 대기) — K-Live 스냅숏 0/12` + 사전등록 §4.4 고정 문구(한 글자도 안 바꿈) + `배지 제거 조건 — G3 최종 인증 + 사용자 승인` | step4 ③④ · 브라우저 3뷰포트 |
| ③ | '90점 인증' 같은 미달성 표현 금지 | 금지 패턴 회귀 검사(`90/100 인증`·`인증 완료`·`90점 인증 완료`·`G1~G3 완료`) — 소스와 렌더된 화면 텍스트 모두 | step4 ② · 브라우저(미달성 표현 없음) |
| ④ | 실전 계산 로직 무수정 | `engine/*`·`data/*` 변경 0(P0 증빙 해시 대조) · `GRADE` 가 1번 탭 계산에 닿지 않음 | step4 ⑧ · `git diff`(엔진·데이터 0) |
| ⑤ | 캐시 버전 | `macro-cycle-v31 → v32` + 주석. 이미 설치된 폰에도 새 화면이 뜨게 한다 | step4 ⑦ · 브라우저(로컬 HTTP) |
| ⑥ | 문구·가독성 직접 확인 | 로컬 정적 서버 + Chromium 390·768·1280. 콘솔 오류 0 · 가로 스크롤 0 · 잘림 0 · 본문 12px↑ · 고정 경고문 대비 4.5:1↑ | `tools/check_roadmap90_step4.py` 45/45 · 기존 `tools/check_cycle.py` 240/240 |

**화면에 적힌 숫자의 근거(고정값을 손으로 적지 않는다)**

| 숫자 | 원자료 | 산출 |
|---|---|---|
| 전진 스냅숏 **n/12** (고정 숫자 아님) | `data/macro-snapshots/` → `app/sla-data.js` | 2027-01 이후 캡처된 달 수 / 사전등록 §8.3 12회 |
| 과거 시점 복원 **0%**(계열 0/8) | `data/macro-vintage-coverage.json` `kr[]` | `vintageAvailable=true` 계열 수 / 전체 8계열 |
| §7 최선 **2/6** | `data/roadmap-90-step3-scoring.json` `primary.us[].variants` | 변형 C 의 US-C1·US-C2 통과 수(6 항목) |
| 등급 **G0**·점수 미산정 | 같은 파일 `policy` (`provisional:true`, `scoreNotComputed`) | 문턱이 잠정이라 100점 환산을 내지 않는다 |

`tests/roadmap90-step4.test.js` ⑤가 **화면 상수와 원자료를 매번 대조**한다 — 등급이 바뀌면 테스트가 깨져 숫자를 고치게 된다(낡은 숫자가 화면에 남지 않는다). 전진 스냅숏 수는 상수가 아니라 실제 캡처된 달을 세므로 스냅숏이 쌓여도 깨지지 않는다(2027-01-01). 캡처는 `update-data` 의 K-Live 단계(`tools/klive_snapshot.mjs`)가 매월 한 번 한다.

- **미달성 상태를 확정처럼 보이지 않게** 한 장치: 등급 카드는 경고색 왼쪽 선 + `관문 미달 · 미인증` 배지로 시작하고, "이 카드는 표시 전용이며 1번 탭 판정·비중 계산과 무관합니다"를 카드 안에 적었다.
- **탭 역할 분리 확인:** 등급 카드는 2번 탭에만 있다(1번·3번 탭에서 없음 — 브라우저 검사).
- **남은 것:** 4단계의 나머지(운영 알림·롤백 절차 문서·재현 명령 하나로 재생·최종 채점)와 라이브 배포는 **게이트 d(사용자 승인)** 전이라 하지 않았다. 배포 전 검증은 이 로컬 브라우저 검사로 대신했다.


## 2-G. v34 재검수 5대 항목 (2026-12-17)

전문은 **`docs/roadmap-90-v34-recheck-report.md`**. 로컬 커밋 **`4f6df24`**(부모 `d8743e2`). 사용자 «v34 재검수 반영 지시»(P0 2건 → 경기 검증 3건)를 로컬 커밋까지만 반영했다(푸시·배포 없음). 보호 파일(`data/backtest.json`·`data/cycle.json`·36R/39R 원장·`data/market-calendars.json`·`app/*`) 무변경.

| # | 요구 | 구현 | 확인 |
|---|---|---|---|
| P0-1 | 기록 경로를 하나로 — 하위 스크립트 직접 실행·함수 호출도 승인·사전검증 없이 실제 원장에 못 쓰게 | `tools/lib/ledger-gate.mjs`(증빙·O0 승인·경로 검사) · `record_shadow_month` 가 유일한 게이트 · `r36`/`r39` 모든 원장 쓰기 `writeLedgerFile` | `tests/roadmap90-v34-p0.test.js` ①~③ · 수정 전 5실패 → 수정 후 6/6 |
| P0-2 | 직전 월 상태 고정·다음 달만 계산 (O0→O1 불변) | `tools/lib/ledger-input-freeze.mjs`(확정 입력 동결·확장·변조 차단) · 관측별 `state` · `tools/lib/shadow-simulate.mjs`(초기 상태/최종 상태, 실전 엔진 무변경) · 상태 스텝 + 패리티 가드 | ⑤⑥⑦ — O0 가격·환율·국면을 바꿔도 O1 100% 동일 · 수정 전에는 O1이 달라져 실패 |
| 3 | A2 둘째 달 결측·탐지일 소급 수정 | `tools/lib/step3-score.mjs` `eventsFromDirection` — 자기 달 값이 있는 2개월만 인정, 사건월=둘째 달(`signalMonth` 별도) | step3 30/30 · 수정 전 3실패 · 재채점 digest `93432858→ea59d85b` |
| 4 | 미국 '당시 값' 재생·비율 분리 | `tools/roadmap90_vintage_replay.mjs` — ALFRED Initial Release Only 6계열(원본 `data/macro-initial-release/`) | 빈티지 날짜 96.7~99.2% vs 당시 값 99.2~100% 분리 · 개정치로 채운 칸 0 · `data/roadmap-90-vintage-replay.json` |
| 5 | 한국 국내 생산·내수·고용 3블록 실실행 | `tools/fetch_ecos_kr3.mjs`(ECOS 901Y033·901Y100·901Y027) · `tools/roadmap90_kr3.mjs` — KR-C2 실행 + 신규 KR-D1 | K-Rev 참고 등급 · 최초 발표값 검증 가능 0% · `data/roadmap-90-kr3-comparison.json` |

- **전체 테스트 616/616**(작업 전 592/592, +24: v34 P0 6 + step3 2 + v34 자료 6 + 기존 집계 차이).
- 90점 미표시 유지: 독립 성능 증거 없음(미국 §7.5 최선 2/6, 한국 참고 등급, 전진 스냅숏 0/12). 실제 O0 기록 없음.
- 남은 결정: 실제 O0 승인 · 예약 실행에 P0 증빙/`--approve-o0` 반영 · 1B 계약 v1c(한국 생산·고용) 승인 · ALFRED API 키 확보 시 빈티지 전체 재생.

## 3. 필수 테스트 (a)~(h) 결과

| 케이스 | 수정 전(v31 `14b5498`) | 수정 후(`feat/roadmap-90-step0`) | 근거 |
|---|---|---|---|
| (a) 12/31 정상 거래일인데 1월 먼저 | **실패** — 12/30 을 `holiday_grace` 로 앵커(0행이어야) | 통과 — 관측 0행·`session_missing`·원장 무변경(exit 3) | `repro-*.txt` a |
| (b) 시장별 마감 시차 | **실패** — 39R 이 12/31 을 앵커로 기대(당시 규칙) | 통과 — 36R `2026-12-31`(XNYS)·C1 `2026-12-30`(XKRX), 각 1행·경과 0개월·평가 0건 | b |
| (c) 1월 누락·부분 누락 → 복구 | **실패** | 통과 — 누락 시 원장 무변경(exit 3), 복구 1행, 재시도 0행 | c |
| (d) 충돌·동시 접근·중단 복구 | **실패** — 기록된 12/30 vs 12/31 충돌 미검출, O2 건너뛰기 허용 | 통과 — `month_last_day_changed`·`duplicate_month`·`월 연속성 위반`, 잠금 exit 4, `recovered` | c/d |
| (e) MDD 결측·미회복·위기 없음 | 통과(40R 기구현) | 통과(불변) | — |
| (f) 36개월 점검·37개월 기록·60개월 최종 | 통과(40R 기구현) | 통과(불변) | — |
| (g) KOSIS 장애/복구 | **실패** — `krCore \|\| cpiTotal` 폴백 존재, 월 키 중복·누락에서 확정 | 통과 — I 결측·`core_input_missing`·복구 시 계산, 중복/누락 초기화 | `repro-*.txt` g |
| (h) 1번 탭 diff 0 · 동결 원장 해시 | 통과 | 통과(불변) | `fce4dadf…` · `9e5537…` · `190c2a…` |
| (b-0) 연도별 공식 휴장일 정적 테이블 | **실패** — 달력·버전 해시 없음 | 통과 — 출처·버전·`versionHash` 고정 | b-0 |
| (d-2) 직전 월말 포트폴리오 상태 불변 | **실패** — API 없음 | 통과 — 관측·설정 변조 차단, 지문 불변 | d-2 |
| (d-3) 공통 승인 가드 | **실패** — 게이트 없음 | 통과 — 증빙 없음/실패/데이터 불일치 모두 exit 2·무기록 | d-3 |
| (h-2) v26 섀도우 무간섭 | **실패** — `krCore \|\| cpiTotal` 배선 | 통과 — G_kr 동일·cycle.json 해시 불변 | h-2 |

- 수정 전 로그: `docs/roadmap-90-testlogs/before-v31-roadmap90-tests.txt` (**13건 중 3건 통과 / 10건 실패** — 통과 3건은 (e)(f)(h) 불변 항목)
- 수정 후 로그: `docs/roadmap-90-testlogs/after-feat-roadmap90-tests.txt` (**13/13**) · 전체 `after-feat-full-suite.txt` (**468/468**)
- 재현·대조표: `node tools/roadmap90_repro.mjs` → `repro-before-v31.txt` ↔ `repro-after-feat.txt`
- 수정 전 코드 = `projects/macro-cycle-pwa-before` (14b5498, 새 테스트·달력만 복사해 실행)

## 4. 이번에 바꾼 파일

| 파일 | 변경 |
|---|---|
| `data/market-calendars.json` **(신규)** | XNYS 2026–2028 휴장·조기마감(NYSE 공식), XKRX 2026 휴장 17일(교차 확인 3곳·거래소 12/17 발표로 최종 매매거래일 12/30 확인). XKRX 2027 은 `complete:false`(미확인 → 그 해 달은 pending) |
| `tools/lib/market-calendar.mjs` **(신규)** | 계좌→시장·시간대·가격 원천 매핑, 달력 로드/버전, `expectedLastSession`, `sessionsOfMonth`, `monthDiff` |
| `tools/lib/month-end.mjs` | 달력 기반 `verifyMonthEnd`/`resolveMonthEnds` 재작성, `resolveAccountsMonthEnds`(계좌별), `diagnoseRecordedMonths` 에 O번호 검사, `holiday_grace` 삭제 |
| `tools/record_shadow_month.mjs` | 계좌별 월말 판정(`ledgerMonthStatus`), 달력 스탬프, `--dry-run`/`--mock-dir`/`--real`/`--p0-evidence`/`--approve-o0`, P0 게이트(`verifyP0Evidence`), O번호 검사, `upToMonth` 전달 |
| `tools/r36_shadow_log.mjs` | 계좌별(us-direct·us-isa) 달력 판정, 원장에 `calendar` 스탬프, `upToMonth`, `setLogPath`(모의 원장) |
| `tools/r39_kr_c1_shadow_log.mjs` | XKRX 달력 판정, `calendar` 스탬프, `upToMonth`, `setLogPath` |
| `tools/build_cycle.mjs` | 근원 CPI 폴백 제거(5곳) · `kr.inflation`(근원/헤드라인 참고) · `us.inflationCoverage` · 폴백 위반 시 빌드 중단 · main 가드 |
| `engine/cycle.js` | `confirmSeasons` 월 키·연속성 검증, `inflationGap` 가용성 필드, `summarize().inflation` 확정 가능 여부, KR parts 출처 표시 |
| `tools/p0_preflight.mjs` **(신규)** | P0 증빙 생성기(TAP 파싱·데이터 해시·P0 구현 파일 해시) |
| `tools/roadmap90_repro.mjs` **(신규)** | 수정 전/후 대조표 |
| `tests/roadmap90-step0.test.js` **(신규)** | (a)~(h) + (b-0)(d-2)(d-3)(h-2) + 드라이런 13건 |
| `tests/market-calendar-fixture.mjs` **(신규)** | 합성 데이터가 달력 휴장일을 만들지 않게 하는 헬퍼 + 테스트 전용 달력 |
| `tests/round39-c1-shadow.test.js` · `tests/round39-followup.test.js` · `tests/round40-p0.test.js` | 계약 변경 반영: C1 앵커 12/30, 계좌별 합성 달력, 3거래일 휴장 추정 → 달력 판정, P0 증빙 주입 |

## 4-B. 4단계에서 바꾼 파일(문구·배지만)

| 파일 | 변경 |
|---|---|
| `app/app.js` | `GRADE` 상수·`GRADE_KR_FIXED`(§4.4 고정 문구)·`cyGradeCard()`(2번 탭 맨 위) · `cyGradeMakeUs()`(미국 히어로 배지) · `cyGradeMakeKr()`(한국 히어로 고정 경고줄) · `renderCycle()` 에서 한 번 호출. **판정·비중·주문 계산 경로는 무수정** |
| `app/styles.css` | `.cy-grade`·`.cy-grade-h`·`.cy-grade-line`·`.cy-grade-fixed`·`.cy-grade-rm`·`.cy-grade-note`·`.cy-grade-warn`(모바일 보정 포함). 1번 탭 규칙 무변경 |
| `app/sw.js` | `CACHE` `macro-cycle-v31 → v32` + 이력 주석. 로직 무변경 |
| `tests/roadmap90-step4.test.js` **(신규)** | 8건 — 배치·미국/한국 문구·금지 표현·§4.4 문구 일치·화면 숫자=원자료·스타일·캐시·보호 대상 |
| `tools/check_roadmap90_step4.py` **(신규)** | 로컬 정적 서버 + Chromium 3뷰포트(390·768·1280) 렌더 검사·스크린샷 15장(콘솔 오류·가로 스크롤·잘림·글자 크기·대비) |
| `tests/round18·20·21·22·23·24·25·27·28·29-v26.test.js` | 캐시 이름 고정값 `v31 → v32`(각 라운드의 臒은 배포 검사) |
| `tests/round36-shadow-record.test.js` | 2번 탭 UI 파일 목록 `R40_CYCLE_TAB` 에 `app/styles.css` 추가(40R이 `app.js`를 넣은 것과 같은 이유 — 1번 탭 불변은 40P ⑧ 골든 해시가 잠근다) |
| `docs/roadmap-90-testlogs/after-step4-full-suite.txt`·`after-step4-browser-check.txt` **(신규)** | 전체 592/592 · 브라우저 45/45 · 기존 cycle 검사 240/240 |

## 5. 발견한 사실 (팩트)

1. **한국 물가 폴백이 실제로 있었다.** `tools/build_cycle.mjs` 는 KOSIS 근원 CPI 수집이 실패하면 `krCore || cpiTotal` 로 **헤드라인 CPI(ECOS 901Y009 총지수)** 를 `coreCpi` 자리에 넣어 물가축 I 를 계산했다(5곳). 화면에는 "대체"라고만 적혀 근원이 아닌 값으로 국면이 확정될 수 있었다. 엔진(`engine/cycle.js`) 자체는 근원 입력이 없으면 I 를 만들지 않았으므로, 결함은 **빌드 계층의 대체**였다(수정 전 재현: `repro-before-v31.txt` g5).
2. **40R 의 '3거래일 휴장 추정' 규칙이 남아 있었다.** `resolveMonthEnds` 는 마지막 관측일 이후 평일 3일 이내 + 다음 달 3거래일이면 `holiday_grace` 로 확정했다. 12/30+1월 4일이면 12/31 이 늦게 와도 12/30 이 앵커가 된다(수정 전 재현 a).
3. **12/31 은 시장마다 다르다.** XNYS 2026-12-31 은 정상 거래일이지만 **XKRX 2026-12-31 은 연말 휴장**(거래소 2026-12-17 발표, 최종 매매거래일 12/30). 39R C1 의 O0 는 12/30, 36R 은 12/31 이어야 한다 — 이전 코드·테스트는 둘 다 12/31 로 가정했다.
4. **원천 데이터에는 휴장일 봉이 없다.** 실제 `data/backtest.json` 의 `kospi-isa.dates` 에 2026년 KRX 휴장 17일이 하나도 없고, `us-direct.dates` 에도 NYSE 휴장일이 없다 → 달력 대조(`calendar_conflict`)가 실데이터에서 오탐을 내지 않는다(확인: 2026-01~12 월말이 모두 달력의 마지막 세션과 일치).
5. **2027년 XKRX 달력은 아직 확인하지 못했다.** 그래서 `data/market-calendars.json` 의 XKRX 2027 은 `complete:false` 이고, 2027년 달은 **pending**(기록 금지)이 된다. 2027-01-31 이전에 거래소 공고로 달력을 추가해야 월간 기록이 계속된다(임의 추정 금지).
6. **월간 기록 예약이 게이트에 걸린다.** `scheduled-actions/📊-거시사이클-섀도우-월간-자동-기록` 은 지금 `node tools/record_shadow_month.mjs --only=36r`(플래그 없음)로 돌고, 2027-01-01 에 O0 를 기록할 예정이다. 이 브랜치를 합치면 **P0 증빙이 없고 `--approve-o0` 도 없으므로 exit 2 로 멈춘다**(설계대로). 사용자 결정 필요 — §6.

## 6. 남은 결정·다음 단계

1. **실제 O0 기록 승인**(사용자): 2027-01-01 예약 실행 전에 ① `node tools/p0_preflight.mjs` 로 증빙 생성 ② `--approve-o0` 추가(1회) 를 예약 실행 절차에 반영할지. 반영하지 않으면 그 실행은 exit 2 로 멈추고 사용자에게 알린다(원장 무변경).
2. **2027 XKRX 달력 추가**(운영): 거래소 공고 확인 후 `data/market-calendars.json` 에 `years.2027` 채우고 `version` 올리기. 그 전까지 2027년 달은 pending.
3. **워크플로 반영**(권한): `update-data.yml` 에 P0 증빙 생성 단계를 넣는 변경은 GitHub App `workflows` 권한 제한으로 푸시가 거부된다(39R 문서와 같은 제약) — 사용자가 직접 반영하거나 월간 기록 직전에 수동 실행.
   - 넣을 자리: `테스트 (실패하면 커밋하지 않는다)` 단계 **바로 뒤**, `변경이 있으면 자동 커밋·푸시` **앞** — `- name: P0 증빙 생성 (로드맵 90 0단계)` / `run: node tools/p0_preflight.mjs`.
   - 같은 커밋에 남도록 `git add` 목록 끝에 `data/roadmap-90-p0-evidence.json` 을 더한다(앞의 경로 순서는 그대로 — `tests/round12-guards.test.js` C 검사가 그 접두어를 본다).
   - 이 단계가 없으면 `data/backtest.json` 이 갱신될 때마다(자동 수집은 `builtAt` 때문에 사실상 매 실행) 증빙의 데이터 SHA-256 이 낡아 월간 기록기가 exit 2 로 막힌다.
4. **3단계 완료 → 4단계(화면·운영·최종 채점)**: 공식 라벨 대조 채점은 끝냈고 `어느 후보가 낫다`는 말은 하지 않는다(§2-E·`docs/roadmap-90-step3-report.md`). 다음은 (a) **정의·문턱 확정**(게이트 c: '전환'·'미확정 월'·매칭창 ±3), (b) 2026-12-30 한국 정점 라벨 반영·재채점, (c) ~~4단계 화면 문구(미검증·참고 등급 표시)~~ **완료(2026-12-17, §2-F)**, (d) 12회 스냅숏·K-Live 시작, (e) 라이브 배포(게이트 d).
5. **한국 3블록은 계약 새 판이 필요**(사용자 승인): KR-C2(광공업생산·취업자)를 실행하려면 ECOS·KOSIS 수집 + `data-contract-1b.json` 재잠금(v1c)이 있어야 한다. 코드·시리즈를 지어내지 않았다.
6. **빈티지 값 확보**(1A O-1): `FRED_API_KEY` 가 있으면 ALFRED 값 수집으로 개정치 혼입을 없앨 수 있다. 그때까지 2단계 결과는 개정치 재생이며 G1 인증 근거가 아니다.

## 7. 재현 명령

```
# 3단계(공식 라벨 대조 채점) — 읽기 전용 실행, 결과 파일 기록
node tools/roadmap90_step3.mjs                  # 표 + data/roadmap-90-step3-scoring.json
node tools/roadmap90_step3.mjs --print          # 파일 쓰지 않고 표만
node tools/roadmap90_step3.mjs --json           # 기계 판독
node tools/roadmap90_step3.mjs --no-expanded    # 확장 창(한국) 생략
node --test tests/roadmap90-step3.test.js       # 28/28
# 2단계(3블록 적격성 + 후보 비교) — 읽기 전용 실행, 결과 파일 기록
node tools/roadmap90_step2.mjs                  # 표 출력 + data/roadmap-90-step2-*.json
node tools/roadmap90_step2.mjs --print          # 파일 쓰지 않고 표만
node tools/roadmap90_step2.mjs --json           # 기계 판독
node tools/roadmap90_step2.mjs --strict-carry   # 직전 값 한도 초과 시 중단(기본: 결측 처리·기록)
node --test tests/roadmap90-step2.test.js       # 24/24
# 전체 테스트
node --test tests/*.test.js                     # 592/592 (0단계 468 + 1A 29 + 1B 35 + 2단계 24 + 3단계 28 + 4단계 8)
# 4단계(검증 등급 표시) — 소스 계약 테스트 + 로컬 브라우저 렌더 검사
node --test tests/roadmap90-step4.test.js       # 8/8
python3 tools/check_roadmap90_step4.py          # 로컬 HTTP + Chromium 390/768/1280 · 45/45 · screenshots/step4-*.png
python3 tools/check_cycle.py                    # 2번 탭 기존 검사 240/240
# 0단계 필수 테스트만
node --test tests/roadmap90-step0.test.js       # 13/13
# 1B 계약 검사
node tools/check_data_contract_1b.mjs           # 읽기 전용 · 오류 0이면 exit 0
node --test tests/data-contract-1b.test.js      # 35/35
# 수정 전/후 대조표
node tools/roadmap90_repro.mjs
# P0 증빙 생성(기록기 게이트 통과용)
node tools/p0_preflight.mjs                     # data/roadmap-90-p0-evidence.json
# 쓰기 없는 드라이런 / 모의 원장
node tools/record_shadow_month.mjs --dry-run
node tools/record_shadow_month.mjs --mock-dir=/tmp/shadow-mock --due=2026-12
# 실제 원장(게이트 + O0 승인)
node tools/record_shadow_month.mjs --real --p0-evidence=data/roadmap-90-p0-evidence.json --approve-o0
```
