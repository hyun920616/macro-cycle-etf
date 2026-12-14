# 배포 — `hyun920616/macro-cycle-etf`

> **상태(2026-12-14):** 12라운드 A~G 반영·재빌드·검증 완료(`node --test` 144 pass / 0 fail).
> **`main` 은 원격에 푸시 완료** — 커밋 `4ed2ad1`, 파일 57개, 저장소 `hyun920616/macro-cycle-etf`(public).
> 남은 두 가지는 **GitHub 웹에서만** 할 수 있다. 연결된 GitHub App 토큰에 `administration`·`pages`·`workflows`
> 쓰기 권한이 없어 API 로는 전부 `403 Resource not accessible by integration` 이다.
>  1. **Pages 켜기** (아래 2단계 웹 방법)
>  2. **자동 수집 워크플로 올리기** (아래 3단계 웹 방법)
> 두 가지를 마치면 1~2분 뒤 https://hyun920616.github.io/macro-cycle-etf/ 가 열린다.
> 로컬 하위 경로 검증은 끝냈다(아래 2단계 "이미 확인한 것").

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

## 2. 웹 배포 (GitHub Pages, `app/` 그대로) — **남은 일**

`app/` 은 상대경로만 쓰므로 `https://hyun920616.github.io/macro-cycle-etf/` 하위 경로에서 그대로 동작한다.
(`sw.js`·`manifest.webmanifest` 도 `./` 기준, `app/.nojekyll` 포함)

**웹에서 켜는 방법(권장, 20초)**
1. https://github.com/hyun920616/macro-cycle-etf/settings/pages 열기
2. Source: **Deploy from a branch** / Branch: **main** / Folder: **`/app`** → **Save**
3. 1~2분 뒤 https://hyun920616.github.io/macro-cycle-etf/ 가 열린다

**이미 확인한 것(2026-12-14, 로컬 하위 경로 서빙)**
- `/macro-cycle-etf/app/` 로 서빙해 캡처: HTTP 200 · JS 오류 0 · 가로스크롤 0 · 시뮬레이션 타일 정상
  → `screenshots/local-live-*.png`, `screenshots/local-live-report.json`
- 즉 Pages 를 켜기만 하면 같은 결과가 나온다.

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

## 3. 자동 수집 (`update-data`) — **파일만 웹에서 올리면 끝**

**웹에서 올리는 방법(1분)**
1. https://github.com/hyun920616/macro-cycle-etf/blob/main/docs/update-data.workflow.yml 열고 **Copy raw file**
2. https://github.com/hyun920616/macro-cycle-etf/new/main?filename=.github/workflows/update-data.yml 열기
3. 붙여넣고 **Commit changes**
4. 그 다음 `gh workflow run update-data.yml -R hyun920616/macro-cycle-etf` 로 한 번 돌려 확인

`.github/workflows/update-data.yml`
- 매일 2회: `30 7 * * *` (KST 16:30, 한국 장 마감 후) · `0 22 * * *` (KST 07:00, 미국 장 마감 후)
- 수동: `gh workflow run update-data -R hyun920616/macro-cycle-etf`
- 하는 일: `node tools/build_backtest.mjs --refresh` → `node tools/build-bundle.mjs`
  → `node --test tests/*.test.js` → 변경 있으면 **생성물 4개 경로만** 스테이징해 자동 커밋
  → `git pull --rebase` → **테스트 재실행** → 통과할 때만 push(최대 3회 시도)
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
