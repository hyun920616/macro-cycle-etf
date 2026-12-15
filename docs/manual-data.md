# 수동 데이터 20종 — 목록·발표 주기·갱신 절차 (26라운드, 2026-12-15)

사용자가 "수동데이터는 모두 맡긴다"고 한 뒤 만든 관리표다. 앱의 **1번 탭(오늘의 판단)** 은
아래 20개 값으로 국면·축 점수를 계산하고, **2번 탭(경기 사이클)** 은 `data/cycle.json`
(FRED·ECOS·KOSIS 자동)을 따로 쓴다. 값이 들어 있는 파일과 키는 둘뿐이다.

| 파일 | 대상 | 자동/수동 |
|---|---|---|
| `fixtures/macro-us.json` | 미국 10지표 | **수동 3**(ISM 3종) + 자동 7(FRED, `data/backtest.json` 의 `indicatorsAuto` 가 화면에서 덮음) |
| `fixtures/macro-kr.json` | 한국 10지표 | **수동 10**(자동 수집 없음 — 전부 직접 입력) |

`npm run build`(=`node tools/build-bundle.mjs`)가 `app/fixtures.js` 로 묶는다. 앱은 그 번들을 읽는다.

## 미국 — 직접 입력이 필요한 3종 (ISM)

| 키 | 지표 | 값(현재/전월/2개월전) | 기준월 | 발표 | 다음 발표 | 출처 |
|---|---|---|---|---|---|---|
| `us-1` | ISM 제조업 PMI | 55.4 / 55.5 / 54.5 | 2026-11 | 2026-12-01 | **2027-01-05** | ismworld.org `pmi/november` |
| `us-2` | ISM 제조업 신규주문 | 56.9 / 55.5 / 55.3 | 2026-11 | 2026-12-01 | **2027-01-05** | 〃 |
| `us-3` | ISM 서비스 PMI | 55.8 / 54.5 / 54.9 | 2026-11 | 2026-12-03 | **2027-01-07** | ismworld.org `services/november` |

- 주기: **매월 1영업일(제조업)·3영업일(서비스) 10:00 ET** = 한국 시간 다음날 00:00 무렵.
  ISM 공식 캘린더(2027년)는 1월만 공휴일 때문에 밀린다(1/5·1/7).
- 허용 경과일 45일. 기준월 말일 + 45일째 되는 날 앱이 **'경계' 배지**를 띄운다(1번 탭 상단 + 지표 표).
- 3종은 같은 달 기준월을 유지해야 한다(`dataQuality` 판정 기준월·소프트-하드 괴리 계산이 이 기준월을 쓴다).

## 미국 — 자동 7종 (참고: 픽스처 값은 스냅숏일 뿐, 앱은 FRED 최신값을 쓴다)

| 키 | 지표 | FRED 계열 | 발표 | 다음(2026-12-15 기준) |
|---|---|---|---|---|
| `us-4` | 실질 GDP(SAAR) | GDPC1 | 분기 종료 후 4주(속보)·8주(2차) | 2026-12-23 (3차) |
| `us-5` | 실업률 | UNRATE | 다음 달 첫 금요일(고용보고서) | 2027-01-08 무렵 |
| `us-6` | 비농업고용 증감 | PAYEMS | 〃 | 〃 |
| `us-7` | 근원 CPI YoY | CPILFESL | 다음 달 10~13일 | — (자동) |
| `us-8` | Fed 목표금리 중간값 | DFEDTARU·L | FOMC 결정 당일 | 2027-01-27 무렵 |
| `us-9` | 10Y-2Y 스프레드 | T10Y2Y | 일별(1일 지연) | 매일 |
| `us-10` | HY OAS | BAMLH0A0HYM2 | 일별(1일 지연) | 매일 |

## 한국 — 10종 모두 수동

| 키 | 지표 | 값(현재/전월/2개월전) | 기준월 | 주기·발표 | 다음 발표 | 출처 |
|---|---|---|---|---|---|---|
| `kr-1` | 선행종합지수 순환변동치 | 103.7 / 104.1 / 104.2 | 2026-10 | 매월 말일경 08:00 산업활동동향 | **2026-12-30** | 국가데이터처 |
| `kr-2` | 동행종합지수 순환변동치 | 101.8 / 102.2 / 101.7 | 2026-10 | 〃 | **2026-12-30** | 〃 |
| `kr-3` | 제조업 CBSI | 104.8 / 105.6 / 99.5 | 2026-11 | 매월 20일대 후반 06:00 기업경기조사 | **2026-12-29** | 한국은행 |
| `kr-4` | 수출 증감률 YoY | 100.2 / 93.7 / 83.5 | 2026-11 | 매월 1일 수출입동향(잠정) | 2027-01-01 무렵 | 산업통상부 |
| `kr-5` | 실질 GDP QoQ | 1.1 / 0.6 / 1.8 | 2026Q3(잠정) | 분기: 속보 ~4주·잠정 ~2개월 | Q4 속보 2027-01 하순(일정 미공표) | 한국은행 |
| `kr-6` | 소매판매 MoM | −4.2 / 3.5 / −1.8 | 2026-10 | 매월 말일경 08:00 산업활동동향 | **2026-12-30** | 국가데이터처 |
| `kr-7` | 실업률 | 2.0 / 2.0 / 2.0 | 2026-10 | 매월 중순 08:00 고용동향 | **2026-12-16 08:00** | 국가데이터처 |
| `kr-8` | 취업자 증감 YoY(천명) | 139 / 113 / 184 | 2026-10 | 〃 | **2026-12-16 08:00** | 〃 |
| `kr-9` | CPI YoY | 2.7 / 2.8 / 2.9 | 2026-11 | 매월 초 08:00 소비자물가동향 | **2026-12-31** | 국가데이터처 |
| `kr-10` | 기준금리 | 3.25 / 3.00 / 3.00 | 2026-11-26 | 금통위 연 8회(3·6·9·12월 없음) | **2027-01-14** | 한국은행 |

## 갱신 절차 (매달)

```
1) 공식 발표 확인        → 위 출처에서 값·발표일을 확인한다(2곳 이상 교차 확인).
2) 값 3개월치 밀기       → current ← 새 값, prior ← 지난 값, prior2 ← 그 전 값.
   obsDate=기준월 말일 · releaseDate=발표일 · nextRelease=다음 발표일 · source=URL · note=한 줄 근거.
3) 엑셀 점수 행 재계산   → 아래 node 한 줄(엑셀 Scoring_Model 과 어긋나지 않게).
4) 번들 다시 만들기      → node tools/build-bundle.mjs
5) 검증                  → node --test tests/*.test.js  (round26 이 값·발표일을 잠근다 — 값이 바뀌면 같이 고친다)
                            node tools/verify_r26_manual.mjs  (수동 20종 기준월·경과일·판정 요약)
6) 배포                  → app/sw.js 의 CACHE 버전을 올리고(현재 v23) 커밋·푸시.
```

`excelScoreRows` 재계산(3단계):

```bash
node --input-type=module -e "
import fs from 'node:fs';
import { legacyRegimeTable } from './engine/scoring.js';
const f='fixtures/macro-us.json';           // 또는 macro-kr.json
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

주의: `fixtures/` 의 JSON 은 **들여쓰기 2칸·비ASCII 그대로**로 저장한다(파이썬 `json.dump(..., ensure_ascii=False, indent=2)`).
`12.0` 같은 실수 표기가 `12` 로 바뀌면 diff 가 지저분해진다(값은 같다).

## 엑셀 패리티와의 관계 (26라운드에서 바꾼 것)

엑셀에서 뽑은 `fixtures/golden-excel.json`(캐시값)은 **2026-11 스냅숏** 기준이다.
live 픽스처가 매달 움직이므로 엑셀 대조 테스트는 `tests/fixtures/excel-2026-11/` 의 **동결 사본**으로 돌린다
(`tests/helpers.mjs` 의 `excelInput()`). 그래서 "엔진이 엑셀을 재현하는가"와 "데이터가 최신인가"를 따로 검증한다.
