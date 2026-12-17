# 수동 데이터 관리표 — 목록·발표 주기·갱신 절차 (26라운드 → 41라운드 갱신, 2026-12-17)

앱의 **1번 탭(오늘의 판단)** 은 아래 20개 값으로 국면·축 점수를 계산하고,
**2번 탭(경기 사이클)** 은 `data/cycle.json`(FRED·ECOS·KOSIS 자동)을 따로 쓴다.

| 파일 | 대상 | 자동/수동 |
|---|---|---|
| `fixtures/macro-us.json` | 미국 10지표 | **수동 3**(ISM 3종) + 자동 7(FRED, `data/backtest.json` 의 `indicatorsAuto` 가 화면에서 덮음) |
| `fixtures/macro-kr.json` | 한국 10지표 | **자동 9**(ECOS, `tools/build_manual_kr.mjs`) + **수동 1**(수출 `kr-4`) |

`npm run build`(=`node tools/build-bundle.mjs`)가 `app/fixtures.js` 로 묶는다. 앱은 그 번들을 읽는다.
지표마다 `auto: true/false` 플래그가 실려 있어 1번 탭 표에 **자동/수동 배지**와 **자동 9 / 수동 1** 이 그대로 나온다.

---

## 1. 미국 — 직접 입력이 필요한 3종 (ISM)

| 키 | 지표 | 값(현재/전월/2개월전) | 기준월 | 발표 | 다음 발표 | 출처 |
|---|---|---|---|---|---|---|
| `us-1` | ISM 제조업 PMI | 55.4 / 55.5 / 54.5 | 2026-11 | 2026-12-01 | **2027-01-05** | ismworld.org `pmi/november` |
| `us-2` | ISM 제조업 신규주문 | 56.9 / 55.5 / 55.3 | 2026-11 | 2026-12-01 | **2027-01-05** | 〃 |
| `us-3` | ISM 서비스 PMI | 55.8 / 54.5 / 54.9 | 2026-11 | 2026-12-03 | **2027-01-07** | ismworld.org `services/november` |

- 주기: **매월 1영업일(제조업)·3영업일(서비스) 10:00 ET** = 한국 시간 다음날 00:00 무렵.
- 허용 경과일 45일. 기준월 말일 + 45일째 되는 날 앱이 **'경계' 배지**를 띄운다.
- 3종은 같은 달 기준월을 유지해야 한다(`dataQuality` 판정 기준월·소프트-하드 괴리 계산이 이 기준월을 쓴다).

## 2. 미국 — 자동 7종 (픽스처 값은 스냅숏일 뿐, 앱은 FRED 최신값을 쓴다)

| 키 | 지표 | FRED 계열 | 발표 | 다음(2026-12-15 기준) |
|---|---|---|---|---|
| `us-4` | 실질 GDP(SAAR) | GDPC1 | 분기 종료 후 4주(속보)·8주(2차) | 2026-12-23 (3차) |
| `us-5` | 실업률 | UNRATE | 다음 달 첫 금요일(고용보고서) | 2027-01-08 무렵 |
| `us-6` | 비농업고용 증감 | PAYEMS | 〃 | 〃 |
| `us-7` | 근원 CPI YoY | CPILFESL | 다음 달 10~13일 | — (자동) |
| `us-8` | Fed 목표금리 중간값 | DFEDTARU·L | FOMC 결정 당일 | 2027-01-27 무렵 |
| `us-9` | 10Y-2Y 스프레드 | T10Y2Y | 일별(1일 지연) | 매일 |
| `us-10` | HY OAS | BAMLH0A0HYM2 | 일별(1일 지연) | 매일 |

---

## 3. 한국 — 자동 9 + 수동 1 (41라운드)

### 3-1. 수집 경로

```
.github/workflows/update-data.yml
  └─ node tools/build_manual_kr.mjs      ← ECOS_API_KEY(Secrets)로 9개 지표를 받아 fixtures/macro-kr.json 갱신
  └─ node tools/build-bundle.mjs         ← fixtures/*.json → app/fixtures.js (앱이 읽는 번들)
```

- 스크립트는 **값·엑셀 점수행(excelScoreRows)을 같은 실행에서 계산**한다. 점수행이 엔진(`legacyRegimeTable`) 계산과
  어긋나면 파일을 쓰지 않고 exit 1 로 멈춘다(잘못된 데이터를 커밋하지 않는다).
- ECOS 가 값을 주지 않았거나 급변 가드에 걸린 지표는 **이전 값을 그대로 둔다**(파일을 지우거나 0으로 채우지 않는다).
  이때 해당 지표에 `autoBlocked: { at, reason, candidate }` 가 남고, 1번 탭 표에 **'자동 갱신 중단'** 배지가 붙는다.
- 인증키는 코드·저장소에 넣지 않는다. `ECOS_API_KEY` 가 없으면 `tools/.cache/ecos-kr/` 캐시로만 재생성한다.

### 3-2. 지표별 통계표·항목 (계열 선택 근거)

| 키 | 지표 | ECOS 통계표 / 항목 | 변환 | 주기 |
|---|---|---|---|---|
| `kr-1` | 선행종합지수 순환변동치 (15) | `901Y067` / `I16E` | 레벨 | 월 |
| `kr-2` | 동행종합지수 순환변동치 (10) | `901Y067` / `I16D` | 레벨 | 월 |
| `kr-3` | 제조업 CBSI (10) | `512Y013` / `C0000` × **`AX`(원계열)** | 레벨 | 월 |
| `kr-4` | **수출 증감률 YoY (14) — 수동** | 관세청 확정치(ECOS 아님) | — | 월 1일 잠정·15일 확정 |
| `kr-5` | 실질 GDP QoQ (12) | `200Y102` / `10111` | 레벨(전기비 %) | 분기 |
| `kr-6` | 소매판매 MoM (8) | `901Y100` / `G0` × **`T3`(계절조정지수)** | 전월비 ×100 | 월 |
| `kr-7` | 실업률 (8) | `901Y027` / `I61BC` × **`I28A`(원계열)** | 레벨 | 월 |
| `kr-8` | 취업자 증감 YoY (8) | `901Y027` / `I61BA` × `I28A` | 전년동월 차이(천명) | 월 |
| `kr-9` | CPI YoY (8) | `901Y009` / `0`(총지수) | 전년동월비 ×100 | 월 |
| `kr-10` | 기준금리 (7) | `722Y001` / `0101000` | 레벨(월말값) | 월(금통위) |

**계열 선택을 바꾸면 값이 어긋난다** — 실측으로 확인한 사실이다.
- CBSI 는 `AX`(원계열). `AY`(계절조정)를 쓰면 106.5/106.8 로 발표치와 다르다.
- 실업률은 `I28A`(원계열). `I28B`(계절조정)는 2.6% 로 앱이 쓰는 값과 다르다.
- 소매판매는 `T3`(계절조정지수)만 MoM 3개월이 발표치와 맞는다(`T2` 로 계산하면 +6.9/−4.1%).
- CPI 는 지수가 소수 2자리로 오므로, 지수 1자리 반올림에서 계산하는 경계에서만 ±0.1%p 차이가 날 수 있다.
- 취업자(천명)는 수준값이 정수로 반올림돼 있어 전년동월 차이에 **±1천명** 오차가 난다(2026-11 발표 94 → 계산 93).
  점수에는 영향이 없다(임계 안쪽).

### 3-3. 왜 수출(kr-4)만 수동인가

1. **발표시차** — ECOS `901Y118/T002` 는 관세청 통관 수출이 **다음 달 중순 확정된 뒤** 들어온다(잠정치는 ECOS 에 없다).
   자동화하면 매달 초 2~6주 동안 전월 값이 그대로 남는다.
2. **개정치** — 과거 값이 다시 계산돼 발표 시점 값과 0.5%p 안팎 어긋난다.
3. **계열 이상치** — 2026년 수출 전년비가 1.5~2배로 뛰는 구간이라(계열 개편 의심) 그대로 흘리면 1번 탭 점수가 흔들린다.

그래서 kr-4 는 지금처럼 **관세청 확정치를 발표일에 직접 넣는다**(아래 4절).

### 3-4. 급변 가드

| 지표 | 가드 | 이유 |
|---|---|---|
| kr-1·2·3·7·10 | 이전 값 대비 **±40%** | 지수·% 레벨 — 0 에서 멀어 상대 변화가 의미 있다 |
| kr-5 | 절대 **3.0%p** | 분기 성장률이 한 분기에 3%p 넘게 튀면 입력 오류로 본다 |
| kr-6 | 절대 **15%p** | 계절조정 전월비는 원래 크게 흔들린다(상대 ±40% 는 늘 걸린다) |
| kr-8 | 절대 **500천명** | 취업자 증감의 월별 변동 폭 |
| kr-9 | 절대 **3.0%p** | CPI YoY 월별 변동 폭 |

같은 관측월의 값이 바뀐 경우(같은 발표분의 개정)는 가드를 걸지 않는다 — 새 발표분이 아니기 때문이다.
가드가 걸리면 그 지표만 반영을 멈추고 **나머지 지표는 정상 반영**한다. 워크플로에는 `::warning::` 이 찍힌다.

### 3-5. 발표일 표기

- `releaseDate` — 확인된 발표일이 있으면 그대로(`releaseDateBasis: 'verified'`).
  관측월이 새로 바뀐 발표분을 이번 실행에서 처음 본 경우 실행일로 적는다(`'observed-in-build'`).
  원래 비어 있던 값은 공표 규칙으로 채우고 `'estimated'` 로 표시한다.
- `nextRelease` — 공표 규칙으로 계산한 값이며 `nextReleaseEstimated: true` 면 **추정값**이다.
  (산업활동동향 익월 말 · 기업경기조사 그 달 하순 · 고용동향 익월 중순 · 물가 익월 초 · GDP 분기 일정 미공표 · 금통위 연 8회)
- `StatisticSchedule` API 는 응답하지 않아(503) 일정을 자동으로 받을 수 없다.

---

## 4. 갱신 절차

### 4-1. 자동 (매일 2회, 워크플로)

```
node tools/build_manual_kr.mjs   →  fixtures/macro-kr.json (값·점수행·메타)
node tools/build-bundle.mjs      →  app/fixtures.js
```

수동으로 한 번 돌려 볼 때:

```bash
ECOS_API_KEY=... node tools/build_manual_kr.mjs            # 캐시 재사용
ECOS_API_KEY=... node tools/build_manual_kr.mjs --refresh  # 원자료 새로 받기
node tools/build_manual_kr.mjs --dry-run                   # 파일을 쓰지 않고 결과만 확인
node tools/build_manual_kr.mjs --key=sample                # 공개 sample 키(호출당 10행)로 점검
```

### 4-2. 수출(kr-4) — 매달 직접

```
1) 관세청 확정치 확인      → 산업통상부 '수출입 동향' 보도자료(매월 1일 잠정 · 15일 확정).
2) 세 값 밀기              → current ← 새 값, prior ← 지난 값, prior2 ← 그 전 값.
   obsDate=기준월 말일 · releaseDate=발표일 · nextRelease=다음 발표일 · source=보도자료 URL · note=한 줄 근거.
3) 점수행 재계산           → node tools/build_manual_kr.mjs (kr-4 는 건드리지 않고 점수행만 다시 계산한다)
4) 번들·검증               → node tools/build-bundle.mjs && node --test tests/*.test.js
5) 배포                    → app/sw.js 의 CACHE 버전을 올리고(현재 v33) 커밋·푸시.
```

`excelScoreRows` 는 이제 **손으로 고치지 않는다** — `build_manual_kr.mjs` 가 엔진(`legacyRegimeTable`)으로 계산해 넣는다.
(예전 미국 ISM 3종만 수동으로 맞추는 절차는 그대로다: 아래 명령.)

```bash
node --input-type=module -e "
import fs from 'node:fs';
import { legacyRegimeTable } from './engine/scoring.js';
const f='fixtures/macro-us.json';
const ids=['us-1','us-2','us-3'];
const d=JSON.parse(fs.readFileSync(f,'utf8'));
const t=legacyRegimeTable(d.market,d.indicators);
d.indicators.forEach((ind,i)=>{ if(!ids.includes(ind.id)||!ind.excelScoreRows) return;
  const r=t.rows[i];
  for (const k of ['winter','spring','summer','autumn']) { ind.excelScoreRows[k]=[r.current[k]]; ind.excelScoreRows['prior'+k[0].toUpperCase()+k.slice(1)]=[r.prior[k]]; }
});
fs.writeFileSync(f, JSON.stringify(d,null,2)+'\n');
"
```

주의: `fixtures/` 의 JSON 은 **들여쓰기 2칸·비ASCII 그대로**로 저장한다.
`15.0` 같은 실수 표기가 `15` 로 바뀌면 diff 가 지저분해진다(값은 같다). `build_manual_kr.mjs` 의 `toJsonText()` 가
`weight`·`weightTotal`·`allowDays`·`current`·`prior`·`prior2` 의 정수 표기를 `.0` 으로 유지한다.

## 5. 검증이 잠그는 것

| 테스트 | 잠그는 내용 |
|---|---|
| `tests/round41-kr9.test.js` | 계열 선택·계산(전월비·전년동월비·차이·레벨·분기), 급변 가드, kr-4 보존, **점수행·국면 적합도 불변**(겨울 19.0 · 봄 17.33 · 여름 70.0 · 가을 55.33), 메타(자동 9/수동 1), 저장 표기, ECOS 파싱, 발표일 규칙 |
| `tests/round26.test.js` | 지표 값·발표일 잠금(41라운드 값으로 갱신) |
| `tests/fixtures.test.js` C1 | macro-us 는 수동 스냅숏, macro-kr 은 `auto-9-manual-1` |
| `tools/verify_r26_manual.mjs` | 기준월·경과일·판정 요약 |

## 6. 엑셀 패리티와의 관계

엑셀에서 뽑은 `fixtures/golden-excel.json`(캐시값)은 **2026-11 스냅숏** 기준이다.
live 픽스처가 매달 움직이므로 엑셀 대조 테스트는 `tests/fixtures/excel-2026-11/` 의 **동결 사본**으로 돌린다
(`tests/helpers.mjs` 의 `excelInput()`). 그래서 "엔진이 엑셀을 재현하는가"와 "데이터가 최신인가"를 따로 검증한다.

한국도 이제 live 픽스처가 자동으로 움직인다. **엑셀 패리티는 동결 사본 기준으로 계속 통과**하고,
"자동 수집이 정의대로 계산되는가"는 `tests/round41-kr9.test.js` 가 따로 잠근다.
