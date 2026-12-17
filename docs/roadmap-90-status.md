# 로드맵 90 — 0단계(P0) 상태표

- 작성 2026-12-17 · 브랜치 **`feat/roadmap-90-step0`**(작업 당시 기준 커밋 **`14b5498`** = v31, `main`)
- 작업 폴더였던 `projects/macro-cycle-pwa-roadmap90`(git worktree)은 병합 후 정리했다(브랜치도 삭제, 이력은 병합 커밋 `5433be8` 의 두 번째 부모 `e185513`).
- 지시서: `attachments/2026-12-17/macro-cycle-etf-roadmap-90.md-*.txt` — '시작하자마자 할 일' + '0. P0'
- 보존 기록(커밋·파일 SHA-256·도구 버전): `docs/roadmap-90-baseline.json`
- 2026-12-17 **`main` 병합(`5433be8`)·푸시·라이브 반영 완료** — 다만 병합 후 `app/engine.bundle.js` 가 구버전이라 원본 엔진과 어긋나 있어 번들을 다시 만들어 `6c6bd92` 로 올렸다(테스트 468/468·라이브 200·콘솔 오류 0).
- **실제 O0 기록은 하지 않았다** — `--approve-o0`(또는 증빙 `o0Approved:true`) 전에는 기록기가 원장을 원복하고 exit 2 로 멈춘다.
- 41라운드 5자 토론(v2 합의, `handoffs/💬-41라운드-v31-90점-로드맵-원문-5자-토론/r41-consensus.md`)의 0단계 보강 5건을 반영했다(아래 §2-B).
- **2026-12-17 추가:** 1단계(한·미 데이터 계약)의 1A·1B 가 끝났다 — 1A `docs/r41-1a-vintage-report.md`, 1B `docs/data-contract-1b.md`(계약 잠금 `data/data-contract-1b.json`). 이 문서의 §1 상태표만 갱신하고 0단계 기록은 그대로 둔다(§2-C).

## 1. 단계 상태

| 단계 | 완료 조건 | 상태 | 담당 모듈 | 의존성 | 테스트 / 증거 |
|---|---|---|---|---|---|
| **0. 안전장치·기준선** | 알려진 재현 사례 차단 + 기존 운용 출력·원장 동일 | **구현·검증 완료(브랜치)** | `tools/lib/market-calendar.mjs`(신규) · `tools/lib/month-end.mjs` · `tools/record_shadow_month.mjs` · `tools/r36_shadow_log.mjs` · `tools/r39_kr_c1_shadow_log.mjs` · `tools/build_cycle.mjs` · `engine/cycle.js` · `tools/p0_preflight.mjs`(신규) · `data/market-calendars.json`(신규) | 거래소 공식 달력(2026 XNYS·XKRX, 2027–28 XNYS) | `tests/roadmap90-step0.test.js` (a)~(h)+보강 4건+드라이런 13건 · 전체 468/468 · `docs/roadmap-90-testlogs/*.txt` |
| 1. 한·미 데이터 계약 | 발표 시점·개정·결측 입력·감사 로그·당시 재생 | **1A·1B 완료(2026-12-17)** — 2단계(비교군·모형 설계) 대기 | `tools/vintage_coverage.mjs`(1A) · `tools/capture_macro_snapshot.mjs`(1A) · `data/data-contract-1b.json` · `tools/lib/data-contract-1b.mjs` · `tools/check_data_contract_1b.mjs` · `docs/r41-1a-vintage-report.md` · `docs/data-contract-1b.md` · `docs/cycle-validation-prereg.md`(초안) | 0단계 통과, ALFRED 공개 페이지, 관세청 오픈API 문서 | `tests/vintage-coverage.test.js` 13 + `tests/macro-snapshot.test.js` 16 + `tests/data-contract-1b.test.js` 35 · 전체 532/532 · 원자료 `data/macro-vintage-coverage.json`·`data/data-contract-1b-evidence.json` · 첫 스냅숏 `data/macro-snapshots/2026-12.json` |
| 2. 비교군·모형 설계 | 기준모형·개선안·사전등록·비교 실행기 | 대기 | `docs/cycle-validation-prereg.md`(신규 예정) | 1단계 | — |
| 3. 정확도·강건성 | 미사용 기간 비교·전환점 성적·실패 원인 | 대기(1·2 통과 후에만 판정) | 백테스트 실행기 | 1·2단계 | — |
| 4. 화면·운영·최종 채점 | 위험 표시·장애 대응·배포 전 검증·양국 점수 | **부분 선행** — 0단계에서 화면 문구용 데이터 필드(`inflation.availableAxes`·`blockedReason`)만 추가 | `engine/cycle.js` `summarize()`, `app/app.js`(미수정) | 2·3단계 | — |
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
4. **1단계 1B 완료 → 2단계(비교군·모형 설계)**: 계약(`docs/data-contract-1b.md`)이 잠겼으므로, 다음은 미국 3블록 후보·단순 기준모형 1개·개선 후보 1~2개의 사전등록(`docs/cycle-validation-prereg.md` §5 잠금)과 비교 실행기다. 한국은 K-Rev 참고 등급으로만 돌린다.

## 7. 재현 명령

```
# 전체 테스트
node --test tests/*.test.js                     # 532/532 (0단계 468 + 1A 29 + 1B 35)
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
