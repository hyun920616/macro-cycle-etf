# 배포 — `hyun920616/macro-cycle-etf`

> **상태(2026-12-14): 배포 완료.** 12라운드 A~G 반영·재빌드·검증 완료(`node --test` 144 pass / 0 fail).
> `main` 은 원격에 푸시 완료하고, 사용자가 GitHub 웹에서 **Pages 켜기** 와 **자동 수집 워크플로 추가** 를 마쳤다.
> - **라이브 주소:** https://hyun920616.github.io/macro-cycle-etf/ (루트 `index.html` → `./app/`)
> - Pages: `status=built`, source `main` / `/` (루트), 최신 빌드 `ec2c23a` (2026-12-14 04:47:29Z)
> - 검증: 루트·`/app/` 모두 **HTTP 200**, JS 오류 0, 콘솔 오류 0, 가로스크롤 0 (`screenshots/live-*.png`)
> - 워크플로 `update-data` active (ID 453004303), 수동 실행 49214772704 정상 트리거
> - **22라운드(2026-12-14):** '최근 12개월 흐름' 막대 아래에 칸별 년월 라벨(11·12·01…10, 연도는 첫 달·1월만) — 캐시 **v19**,
>   `node --test` **250 pass / 0 fail**, `check_cycle` 176 / `check_step3` 160 / `check_round19` 34 checks 0 fail,
>   390·1024·1280 라이브 가로스크롤 0 · JS 오류 0 (`screenshots/live-v14-hist-months.png`).
> 연결된 GitHub App 토큰에는 여전히 `administration`·`pages`·`workflows` 쓰기 권한이 없어 API 로는 403 이다(아래 기록 참고).

## 1. 저장소 만들고 올리기 — **완료(2026-12-14)**

```bash
cd projects/macro-cycle-pwa
gh repo create hyun920616/macro-cycle-etf --public --description "Macro cycle ETF allocation & simulation PWA"
#   → App 에 administration 권한이 없어 403. 저장소는 사용자가 웹(https://github.com/new)에서 만들었다.
git remote add origin https://github.com/hyun920616/macro-cycle-etf.git   # 이미 있으면 생략
git push -u origin main
```

- `.gitignore` 가 `tools/.cache/`, `screenshots/`, `.tools/`, `node_modules/` 를 뺀다.
  `app/`(번들 포함)과 `data/backtest.json` 은 **반드시** 올라가야 한다(배포·자동수집의 원본).
- public 저장소여야 GitHub Pages 무료 배포가 된다(사용자 2026-12-14 합의: public).
- **`.github/workflows/update-data.yml` 은 push 되지 않았다.** App 토큰에 `workflows` 쓰기 권한이 없어
  `refusing to allow a GitHub App to create or update workflow ... without workflows permission` 으로 거부됐고,
  Contents API(`PUT /contents/...`)도 같은 이유로 403 이다. 그래서 이 파일만 **히스토리에서 제거**한 뒤 main 을 올렸다
  (나머지 57개 파일은 그대로). 로컬 사본은 `.gitignore` 로 제외해 두었고(테스트는 로컬 사본을 읽는다),
  같은 내용을 `docs/update-data.workflow.yml` 에도 두었다 — 웹에서 복사해 붙여넣으라고.

## 2. 웹 배포 (GitHub Pages) — **완료(2026-12-14)**

사용자가 Settings → Pages 에서 켰다. 실제 설정은 **Source `Deploy from a branch` / Branch `main` / Folder `/` (루트)** 이고,
루트 `index.html` 이 `./app/` 으로 리다이렉트한다(그래서 주소 끝에 `/app/` 을 붙이지 않아도 열린다).
`gh api repos/hyun920616/macro-cycle-etf/pages` 로 확인한 값: `status=built`, `build_type=legacy`,
`source={branch: main, path: /}`.

**검증 결과(2026-12-14, 실제 배포 주소)**
- `curl` 루트·`/app/` 모두 **HTTP 200**
- `python3 tools/capture_live.py https://hyun920616.github.io/macro-cycle-etf/app/`: 390/1280 모두 JS 오류 0 · 콘솔 오류 0 ·
  가로스크롤 0 · 시뮬레이션 타일 정상 → `screenshots/live-*.png`, `screenshots/live-report.json`

**API 로는 안 됨(기록)**
```bash
gh api -X POST repos/hyun920616/macro-cycle-etf/pages \
  -f "source[branch]=main" -f "source[path]=/app" -H "Accept: application/vnd.github+json"
# → 403 Resource not accessible by integration (App 에 pages 권한 없음)
```
배포가 되면 아래로 확인한다.
```bash
gh api repos/hyun920616/macro-cycle-etf/pages/builds/latest --jq '.status,.url'
curl -sS -o /dev/null -w "%{http_code}\n" https://hyun920616.github.io/macro-cycle-etf/
python3 tools/capture_live.py      # HTTP 200 · JS 오류 0 · screenshots/live-*.png
```

확인 기준(배포 후 반드시):
- `curl` 로 **HTTP 200**
- 브라우저(390 / 1280)에서 화면 렌더링 + 콘솔 JS 오류 0
- 주소 끝에 `/app/` 을 붙이지 않아도 열려야 한다(위 설정은 `app` 폴더를 사이트 루트로 올린다)

대안(워크플로로 올리는 방식): `.github/workflows/pages.yml` 을 추가하고 Pages source 를
`build_type=workflow` 로 바꾼다. 지금은 브랜치 방식이 단순해서 그쪽을 기본으로 둔다.

## 3. 자동 수집 (`update-data`) — **등록·실행 확인 완료(2026-12-14)**

사용자가 웹에서 `.github/workflows/update-data.yml` 을 커밋했고(커밋 `ec2c23a`), 워크플로가 active 로 등록됐다.
`gh workflow list` → `update-data  active  453004303`.
수동 1회 실행: `gh workflow run update-data.yml -R hyun920616/macro-cycle-etf` → run `49214772704`.

아래는 웹에서 올리던 당시 절차(재발생 시 참고).
1. https://github.com/hyun920616/macro-cycle-etf/blob/main/docs/update-data.workflow.yml 열고 **Copy raw file**
2. https://github.com/hyun920616/macro-cycle-etf/new/main?filename=.github/workflows/update-data.yml 열기
3. 붙여넣고 **Commit changes**
4. 그 다음 `gh workflow run update-data.yml -R hyun920616/macro-cycle-etf` 로 한 번 돌려 확인

`docs/update-data.workflow.yml`
- 매일 2회: `30 7 * * *` (KST 16:30, 한국 장 마감 후) · `0 22 * * *` (KST 07:00, 미국 장 마감 후)
- 수동: `gh workflow run update-data.yml -R hyun920616/macro-cycle-etf`
- 하는 일: 9장 참고(2026-12-27 개정 — 기준가·운영 현황 자동 생성, 실패도 기록).
- `timeout-minutes: 45` — 멈춘 실행이 다음 실행을 막지 않는다.
- 아래 12라운드 안전장치 때문에, 수집이 실패하면 **기존 데이터와 `builtAt` 이 그대로 남고** 화면 상단
  기준일 옆에 `최신 확정 종가 확인 중` 배지가 뜬다.

로컬에서 같은 동작 확인:

```bash
node tools/build_backtest.mjs --refresh && node tools/build-bundle.mjs && node --test tests/*.test.js
```

## 4. 12라운드 A~G 안전장치 (이번 배포에 포함)

| 항목 | 내용 | 어디에 |
|---|---|---|
| A 미완성 봉 가드 | 장 마감 전 당일 봉은 버리고 직전 확정 종가까지만 사용. 한국 15:30·미국 16:00 현지 + 15분 정산 여유, 환율은 UTC 자정 | `tools/lib/backtest-guard.mjs` · `build_backtest.mjs` · `tests/backtest-guard.test.js` |
| B 원자적 교체 | 임시 파일 → 날짜 단조 증가·NaN/무한값·양수·마지막 확정일(7일 이내) 검증 → 통과할 때만 `data/backtest.json` 교체. 실패 시 기존 파일·`builtAt` 유지, 종료코드 1 | 같은 파일 · `writeBacktestAtomic` |
| C 스테이징 범위 | 디렉터리 전체가 아니라 `data/backtest.json app/backtest-data.js app/engine.bundle.js app/fixtures.js` 만 | `update-data.yml` |
| D rebase 후 재검증 | `git pull --rebase` 뒤 테스트 재실행, 통과할 때만 push | `update-data.yml` |
| E 운영 안전장치 | `timeout-minutes: 45`, 실패 시 화면 기준일 옆 `최신 확정 종가 확인 중`, 롤백은 아래 한 줄 | `update-data.yml` · `app/app.js` · 이 문서 |
| F 문구 | 기준 박스에 `매월 첫 거래일 종가 매수·납입금 단위 발행도 동일 종가 가정` | `app/app.js` `btBasis` |
| G 입력 범위 | 납입액 0·음수만 차단, 보유수량 0·잔여현금 0 은 정상 허용 | `app/app.js` · `tests/input-range.test.js` |

## 5. 롤백

```bash
git revert <되돌릴 커밋>   # 데이터만 되돌릴 때: git revert <chore(data) 커밋> 후 push → Pages 가 자동 재배포
```

데이터가 깨진 채로 올라갔다면 Pages 는 마지막 커밋을 그대로 서빙하므로, revert 커밋을 push 하는 것이
가장 빠른 복구다(워크플로가 다시 돌면 같은 문제가 반복될 수 있으니 원인을 먼저 확인한다).

## 6. 배포 후 할 일

- `README.md` 의 백테스트 표 숫자를 새 `data/backtest.json` 기준으로 다시 확인한다(자동 수집이 값을 바꾼다).
- 배포 URL 을 사용자에게 알리고, 다음 단계인 ChatGPT 매뉴얼 PDF 작업으로 넘어간다.

## 7. 18라운드 이후 추가된 생성물 (워크플로 수정 없음)

워크플로가 이미 커밋하는 파일 안에 함께 들어가므로 스테이징 목록을 바꿀 필요가 없다.

| 블록 | 만드는 곳 | 들어가는 파일 | 화면 |
|---|---|---|---|
| `meta.indicatorsAuto` (10지표 중 자동 7) | `tools/build_backtest.mjs` + `tools/lib/indicators.mjs` | `data/backtest.json` → `app/backtest-data.js` | 오늘의 판단 ‘지표 · 데이터’ |
| `filters` (C6·C8 월말 신호) · `accounts[].fx` | `tools/build_backtest.mjs` (엔진 `engine/filters.js`) | `data/backtest.json` → `app/backtest-data.js` | 시뮬레이션 ‘18라운드 합의 규칙’ |
| `kr.reference` (D11 참고) | `tools/build_cycle.mjs` (ECOS 817Y002) | `data/cycle.json` → `app/cycle-data.js` | 한·미 경기 사이클 ‘참고 지표’ |

- 서비스워커 캐시는 `app/sw.js` 의 `macro-cycle-v22` 이다(25라운드 — 23라운드 만장일치 ①~⑨). 화면 파일을 고치면 이 번호를 올린다.
- 지표 수집이 실패하면 `build_backtest.mjs` 는 **이전 `indicatorsAuto`/`filters` 블록을 그대로 유지**하고 가격만 갱신한다(가격 검증 실패는 기존대로 종료코드 1).
- `tools/.cache/cycle/ecos_817Y002_010200000_daily_<연도>.json` 이 있으면 ECOS 키 없이도 D11 을 재생성할 수 있다(로컬 재현용).

## 8. 24라운드(22라운드 합의 보강 ①~⑤) — 워크플로 수정 없음 (2026-12-15)

`data/cycle.json` 에 새로 들어간 블록은 모두 **이미 워크플로가 커밋하는 파일** 안에 실린다(스테이징 목록 변경 없음).

| 블록 | 만드는 곳 | 들어가는 파일 | 화면 |
|---|---|---|---|
| `us.current.inflation` · `parts.iCpi/iPce/pi3Pce/pi6Pce` · `inflationConflict` | `tools/build_cycle.mjs` + `engine/cycle.js`(`inflationGap`) | `data/cycle.json` → `app/cycle-data.js` | 2번 탭 물가 축(근원 CPI + 근원 PCE 동일 비중) |
| `us.current.expectation` (T5YIFR) · `us.current.ratePath` (DGS2−DFF) | 같음 (`FRED T5YIFR`·`FRED DGS2`) | 같음 | 2번 탭 배지·금리축 참고 줄 |
| `us.confirm.indpro/rrsfs` | 같음 (`realSideCheck`, `FRED INDPRO`·`FRED RRSFS`) | 같음 | 2번 탭 '확인용 실물 지표'(무투표) |
| `심리-실물 괴리` | 화면에서 `engine/cycle.js`(`softHardDivergence`) 에 ISM 3종(10지표)·CFNAI(cycle rows)·비농업고용(자동 지표)을 넘겨 계산 | `app/app.js` | 2번 탭 미국 히어로 배지 + 미국 카드 근거 |
| `WATCH 결합 안내` | 1번 `runModel` 결과 + 2번 표시 제목(`displayVerdict`) 비교 | `app/app.js` | 1번 탭 맨 위(미국 계좌만) |

- 새 FRED 계열 5개(`PCEPILFE`·`T5YIFR`·`DGS2`·`INDPRO`·`RRSFS`)은 `tools/.cache/cycle/fred_<ID>.csv` 에 캐시된다(키 필요 없음).
- `node tools/build_cycle.mjs` 는 캐시가 있으면 네트워크·키 없이도 같은 결과를 재생성한다(ECOS·KOSIS 키가 없으면 한국 축은 이전 값 유지).
- 자동 수집이 이 계열들을 못 받으면 `build_cycle.mjs` 는 `data/cycle.json` 을 갱신하지 않고 종료코드 1로 끝난다(화면은 직전 값을 그대로 보여 준다).
- 서비스워커 캐시: **`macro-cycle-v22`**.
- 이익축 폴백(FRED `CPATAX`)은 `tools/.cache/backtest/fred_CPATAX.csv` 에 캐시되고, 264개월 회귀는 `node tools/verify_r23_profitfallback.mjs` 로 다시 돌린다(`tools/.cache/verify/r23-profitfallback.json`).

## 9. 자동 수집 워크플로 개정 (2026-12-27)

**설치** — GitHub App 토큰으로는 이 파일을 올릴 수 없다. 웹에서 바꾼다.
1. `docs/update-data.workflow.yml` 을 열고 **Copy raw file**
2. https://github.com/hyun920616/macro-cycle-etf/edit/main/.github/workflows/update-data.yml 을 열어 전체를 바꿔 붙여 넣고 **Commit changes**
3. Actions → update-data → **Run workflow** 로 한 번 돌린다
4. `node --test tests/update-workflow.test.js` — 두 파일이 같은지 확인한다(바꾸기 전에는 이 시험 하나가 건너뜀으로 나온다)

**순서** 시세 → 경기 사이클 → 한국 지표 → **주문 기준가** → 번들 → 갱신 이력 → **실행 결과·운영 현황** → 시험 → P0 증빙 → 운영 현황(증빙 반영) → 커밋(rebase 후 재시험).

| 결과 | 저장소에 남는 것 | 화면(운영 현황) |
|---|---|---|
| 새 시세 있음 | `chore(data): 시장 데이터 자동 수집 …` 커밋 | 최근 실행: 성공 |
| 새 시세 없음(휴일) | `chore(run): … 새 시세 없음` 커밋 — 작은 파일 두세 개 | 최근 실행: 성공(새 자료 없음) |
| 실패 | `chore(run): … 실패 기록` 커밋 — `data/update-runs.json`·`app/sla-data.js` 만. 받은 자료는 버린다 | 최근 실행: 실패(단계 이름), 최근 14일 실패 횟수 |

- 커밋 제목 `chore(data): 시장 데이터 자동 수집 YYYY-MM-DDTHH:MMZ` 는 `tools/lib/live-update-guard.mjs` 가 검사하는 형식이다. 바꾸지 않는다.
- 외부 액션은 태그가 아니라 커밋으로 고정했다. 올릴 때는 새 태그가 가리키는 커밋을 확인해 두 파일을 함께 고친다.
- `ECOS_API_KEY`·`KOSIS_API_KEY` 는 Secrets 에만 둔다. 실패 문구에 주소가 섞여도 키는 지워진다(`redact`).
- 이 저장소는 60일 동안 활동이 없으면 GitHub 가 예약 실행을 끈다. 실행마다 커밋이 남으므로 보통은 해당하지 않지만, 화면의 '최근 실행'이 24시간을 넘으면 Actions 화면부터 본다.

## 10. 나머지 워크플로 (2026-12-27)

세 파일 모두 GitHub 웹 편집으로 올린다. 내용은 `docs/<이름>.workflow.yml` 과 같아야 한다(`tests/a11y-security.test.js` 가 대조한다).

| 파일 | 꼭 필요한가 | 하는 일 |
|---|---|---|
| `.github/workflows/update-data.yml` | 필요 | 9장 |
| `.github/workflows/test.yml` | 권장 | push·PR 마다 번들 일치·고정 해시·전체 시험·실제 브라우저 확인(오류·가로 넘침·접근성·창 초점) |
| `.github/workflows/record-shadow.yml` | 선택 | **O0 를 손으로 봉인한 뒤에만.** 매달 1~5일 09:30 KST 에 지난달 관측을 두 원장에 더한다. 봉인 전이면 아무것도 하지 않는다 |

브라우저 확인을 내 컴퓨터에서 돌리려면:

```bash
npm install --no-save --no-package-lock --ignore-scripts playwright@1.63.0 axe-core@4.14.1
npx playwright install chromium
npm run browser
```
