# audit/v36 — 평가관 채점표 4행 ↔ 주장 ↔ 근거 파일·코드 라인 (42R P0-1)

- 기준 코드: `projects/macro-cycle-pwa` HEAD `391c64e` (v35 로컬 커밋 5개 위 P0-1 로컬 커밋). 원격 push·배포 없음.
- 라벨 5단계: `[실측-당시값]` · `[참고-개정치]` · `[잠정치]` · `[합성-스트레스]` · `[확인불가]`. 모든 비율은 분자/분모 + Clopper-Pearson 95% CI 를 `coverage-matrix.csv` 에 함께 낸다(퍼센트 단독 표기 금지).
- 이 문서의 라인 번호는 위 커밋의 파일 실제 라인이다. 파일이 바뀌면 `manifest.json` SHA-256 검증이 먼저 실패한다.

## 1. 채점표 4행 요약

| 행(배점) | 이번 P0-1 이 만든 주장 | 라벨 | 근거(파일:라인 · 산출물 필드) |
|---|---|---|---|
| 현지 경제 대표성 (30) | 미국 as-published 최초 발표값 6계열 확보(예 INDPRO 120/120, RRSFS 119/120) · 한국 Partial Vintage 광공업·소매 20/20·취업자 5/20 · ALFRED 2011~2016 5계열 수령 · 경쟁모형 스키마 잠금 | `[실측-당시값]` · `[참고-개정치]` · `[확인불가]` | `data/roadmap-90-vintage-replay.json` `coverage.us` / `coverageModels` · `audit/v36/alfred-probe.json` `part1_initialRelease2011_2016` · `audit/v36/independent-benchmark.csv` · `tools/v36_alfred_probe.mjs:190` |
| 발표시차·개정·결측 (25) | selectAsOf 단일 함수 · 발표시각(<16:00 ET) 규칙 · carryMaxMonths · T10Y3M 개정 실측(개정 2/3221, max\|Δ\|=0.01, 0선 교차 0/3221) · NFCI [확인불가] · T10Y3M 2011~2013 [확인불가] | `[실측-당시값]` · `[확인불가]` | `tools/lib/vintage-select.mjs:37`(발표시각), `:54`(변환 의존·창 검사), `:97`(selectAsOf) · `tools/roadmap90_vintage_replay.mjs:137`(공란 파싱 수정)·`:282`(ZIP 로드)·`:307`(월별 변환) · `audit/v36/alfred-probe.json` `part2_t10y3m.revisionScan` · `tools/v36_alfred_probe.mjs:88` |
| 판정·화면 해석 (25) | 국면 판정 엔진 인과성(미래 값·공표일·주가 공격에도 과거 불변) · 플라시보 음성대조 · 1번 탭·동결 원장·계약·app/* 무수정 | `[실측-당시값]` · `[참고-개정치]` · `[합성-스트레스]` | `engine/cycle.js:158`(rollingZ)·`:233`(classifySides)·`:379`(confirmSeasons) · `tools/lib/step2-harness.mjs:308`(blockZTable)·`:392`(runModel) · `engine/backtest.js:95`(simulate) · `audit/v36/leakage-audit.json` `summary`(`2000128` 비교 / 불일치 `0`) · `audit/v36/negative-controls.json` · `tools/v36_leakage_audit.mjs:385` · `tools/v36_negative_controls.mjs:194` · `audit/v36/manifest.json` protected |
| 독립 검증·교차 확인 (20) | 단일 감사 번들(manifest·coverage·정의격자·경쟁모형·재현 스크립트) · v35 원장과 기준선 0차이 · 양성 대조(누설 검출 능력) · 오프라인 재현 체크섬 | `[실측-당시값]` | `audit/v36/manifest.json` · `audit/v36/coverage-matrix.csv` · `audit/v36/definition-grid.csv` · `audit/v36/independent-benchmark.csv` · `audit/v36/reproduce.sh` · `audit/v36/leakage-audit.json` `baselineFidelity`·`harnessSelfTest` · `tools/lib/audit-v36.mjs:79`(blockPermute)·`:148`(clopperPearson) · `tools/v36_bundle.mjs` |

## 2. P0-1 주장별 1:1 증거

### 2-1. 룩어헤드 공격 감사 (`audit/v36/leakage-audit.json`)

- 주장: 기준 시점 t 이후(t+1~미래)의 거시지표 값·공표일·주가를 8개 시나리오로 공격해도 t 이하 selectAsOf·국면 판정·신호가 1비트도 바뀌지 않는다.
- 실측: 총 비교 2,000,128건, 불일치 0건 — as-published 580,800(0) · 계약 게이트 987,360(0) · 주가 431,968(0).
- 컷오프: 120개월(2016-12~2026-11) 전수 + 주가 12개 컷오프. 시나리오 정의 `tools/v36_leakage_audit.mjs:42`(SCENARIOS)·`:262`(attackMonthlyMaps)·`:327`(attackPrices)·`:349`(compareRecords).
- 기준선 충실성: as-published 원장 vs v35 재생 720레코드 차이 0 · 계약 게이트 vs contractGate 1320건 차이 0. 잘라내기(≤t) 동등성 2610건 불일치 0.
- 양성 대조: 과거 값 변조 검출=true(1/43) · 누설 선택기(+45일) 검출=true(6/6).
- 근접 경계(참고): 같은 달(t) 관측이 아직 공표 전일 때 값 변조는 선택 결과 불변, 공표일 되감기는 선택을 바꿈(공표일 메타데이터 신뢰 — 데이터 진위는 ZIP SHA-256 으로 고정). `nearBoundary` 필드 참조.

### 2-2. 플라시보 음성대조 (`audit/v36/negative-controls.json`)

- 설계: 비겹침 블록 치환 12개월 · 시드 고정 30회 · 시드 기준 `audit-v36-negctl-2026-12-18` · 관측월 키·공표일·선택 원장 고정(값만 치환). 블록 길이 민감도 6·24개월 각 10회.
- 자기상관 보존: `autocorrelationCheck.asPublished.series` 에 계열별 원본 lag-1 · 플라시보 평균/min/max · 다중집합 보존 횟수 기록. 구현 `tools/lib/audit-v36.mjs:79`(blockPermute)·`:95`(lag1Autocorr).
- 신호 정의: `tools/v36_negative_controls.mjs:66`(computeSignalMetrics) — 확정 국면(season)이 직전 달과 달라진 달. 위양성 = 공식 전환점(미국 NBER 2020-02·2020-04, 한국 2017-09·2020-05 잠정) ±3개월 밖.

| 모형 | 실제 신호(분자/분모) | 실제 위양성률(분자/분모) | 플라시보 평균 신호 | 차이 | p(플라시보≥실제) | 라벨 |
|---|---:|---:|---:|---:|---:|---|
| US-V31 | 7/120 | 6/7 | 5.1333 | 1.8667 | 0.3226 | [실측-당시값] 대 [합성-스트레스] |
| US-BASE | 10/120 | 9/10 | 11.2 | -1.2 | 0.7097 | [실측-당시값] 대 [합성-스트레스] |
| US-C1 | 8/120 | 7/8 | 5.3 | 2.7 | 0.129 | [실측-당시값] 대 [합성-스트레스] |
| US-C2 | 8/120 | 7/8 | 3.3333 | 4.6667 | 0.0323 | [실측-당시값] 대 [합성-스트레스] |
| KR-BASE | 33/120 | 28/33 | 25.3333 | 7.6667 | 0.0323 | [참고-개정치]·[잠정치] 대 [합성-스트레스] |
| KR-C1 | 26/120 | 21/26 | 11.6 | 14.4 | 0.0323 | [참고-개정치]·[잠정치] 대 [합성-스트레스] |

- 원자료(집계 전): `raw.asPublished`·`raw.kRev` — 치환별·모형별 월별 `{m,g,i,rawSeason,season,status}` 행과 시드 목록. 해석은 예단하지 않는다(플라시보가 실제보다 많으면 신호 특별함 없음, 적으면 데이터 의존 신호 — 어느 쪽도 "예측력"의 증명이 아니다).

### 2-3. ALFRED 2011~2016 · T10Y3M (`audit/v36/alfred-probe.json` · `alfred-fetch-log.json` · `alfred-raw/`)

- 2011~2016 최초 발표값: 5계열 전부 수령(5/5) — API 키 없이 스크립트 POST(빈티지 목록 선택 포함·일별 450개 한도 분할). 상세 `alfred-fetch-log.json`.
- T10Y3M: 첫 빈티지 2014-01-27 → 2011-01~2013-12 는 [확인불가]. 빈티지 간 같은 관측일 값 변경: 빈티지 3183개(열 3182) · 관측일 3221개(2014-01-27~2026-12-17) · 개정 2건(2022-04-01, 2022-05-18) · max|Δ|=0.01 · 0선 교차 0건. **"무개정" 단정 불가**.
- 원자료 ZIP 20개 해시: `alfred-probe.json` `rawFiles`. 오프라인 파서 `tools/v36_alfred_probe.mjs:88`(T10Y3M 개정)·`:190`(전체).

### 2-4. 재현·체크섬

- `bash audit/v36/reproduce.sh` — API 키·네트워크 없이 ① 입력 SHA-256 검증 → ② `v36_alfred_probe`·`v36_leakage_audit`·`v36_negative_controls`·`v36_bundle --tables` 재생성 → ③ 출력 SHA-256 이 `manifest.json` 과 일치하는지 검증.
- 전 출력은 결정적(시각·난수 없음). manifest.json 만 실행 시각(generatedAt)을 갖는다(자기 해시는 manifest 에 넣지 않음을 명시).

## 3. 이번 P0-1 에서 주장하지 않는 것

- 채점표 4행 점수 환산·90점 달성 주장 없음(값·근거만).
- P0-2 항목(워밍업 앞단 반영·정의 격자 값·독립 경쟁모형 값·미탐 원인분해)은 스키마만 잠그고 값을 채우지 않았다.
- NFCI·T10Y3M 2011~2013·물가 방향 공식 라벨은 `[확인불가]`(미검증) 로 남긴다.
- 1번 탭 실전 비중(`legacy-excel`)·36R/39R 동결 원장·계약 1b.1.0·`app/*`·`data/backtest.json`·`data/cycle.json`·`data/market-calendars.json` 은 무수정(manifest protected SHA-256).

