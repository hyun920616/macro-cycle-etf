# 배포 준비 — `hyun920616/macro-cycle-etf`

> **상태: 보류.** 2026-12-14 사용자 지시(12:27)로 저장소 생성·push·Pages 배포는 하지 않았다.
> 단톡방 AI 검토를 한 번 받은 뒤 아래 순서대로 실행하면 된다. 코드·워크플로·설정 파일은 이미 저장소 안에 다 들어 있다.

## 1. 저장소 만들고 올리기

```bash
cd projects/macro-cycle-pwa
# 이 작업공간에는 git 사용자 정보가 없어 첫 커밋에서 -c 로 지정했다(로컬 커밋 1개 있음).
# 새로 커밋할 때는 아래처럼 지정하거나 git config 로 넣는다.
#   git config user.name "hyun" && git config user.email "...@..."
git status              # 2026-12-14 로컬 커밋 이후 변경 없음
gh repo create hyun920616/macro-cycle-etf --public --source=. --remote=origin --push
```

- `.gitignore` 가 `tools/.cache/`, `screenshots/`, `.tools/`, `node_modules/` 를 뺀다.
  `app/`(번들 포함)과 `data/backtest.json` 은 **반드시** 올라가야 한다(배포·자동수집의 원본).
- public 저장소여야 GitHub Pages 무료 배포가 된다(사용자 2026-12-14 합의: public).
- GitHub App 토큰에 `workflows` 쓰기 권한이 없으면 `.github/workflows/update-data.yml` push 가 거부된다.
  이때는 GitHub 웹에서 파일을 직접 올리거나(2026-11-28 시세 점검 저장소에서 쓴 방법),
  pickle GitHub App 설치에 Actions 워크플로 권한을 준다.

## 2. 웹 배포 (GitHub Pages, `app/` 그대로)

`app/` 은 상대경로만 쓰므로 `https://hyun920616.github.io/macro-cycle-etf/` 하위 경로에서 그대로 동작한다.
(`sw.js`·`manifest.webmanifest` 도 `./` 기준, `app/.nojekyll` 포함)

```bash
# 1) Pages 를 'main 브랜치의 /app 폴더' 로 켠다 (한 번만)
gh api -X POST repos/hyun920616/macro-cycle-etf/pages \
  -f "source[branch]=main" -f "source[path]=/app" \
  -H "Accept: application/vnd.github+json"

# 2) 첫 빌드 상태 확인 (status: built 가 될 때까지 1~2분)
gh api repos/hyun920616/macro-cycle-etf/pages/builds/latest --jq '.status,.url'

# 3) 실제 응답 확인
curl -sS -o /dev/null -w "%{http_code}\n" https://hyun920616.github.io/macro-cycle-etf/
```

확인 기준(배포 후 반드시):
- `curl -I` 로 **HTTP 200**
- 브라우저(390/768/1280)에서 화면 렌더링 + 콘솔 JS 오류 0
- 주소 끝에 `/app/` 을 붙이지 않아도 열려야 한다(위 설정은 `app` 폴더를 사이트 루트로 올린다)

대안(워크플로로 올리는 방식): `.github/workflows/pages.yml` 을 추가하고 Pages source 를
`build_type=workflow` 로 바꾼다. 지금은 브랜치 방식이 단순해서 그쪽을 기본으로 둔다.

## 3. 자동 수집 (`update-data`)

`.github/workflows/update-data.yml`
- 매일 2회: `30 7 * * *` (KST 16:30, 한국 장 마감 후) · `0 22 * * *` (KST 07:00, 미국 장 마감 후)
- 수동: `gh workflow run update-data -R hyun920616/macro-cycle-etf`
- 하는 일: `node tools/build_backtest.mjs --refresh` → `node tools/build-bundle.mjs`
  → `node --test tests/*.test.js` → 변경 있으면 `data/`, `app/` 자동 커밋·푸시(`git pull --rebase` 재시도 3회)
- 테스트가 실패하면 커밋하지 않는다(깨진 데이터가 배포되지 않게).
- `build_backtest.mjs` 는 같은 데이터면 `meta.builtAt` 을 유지해 커밋이 매일 쌓이지 않게 한다.

로컬에서 같은 동작 확인(2026-12-14 실행 완료):

```bash
node tools/build_backtest.mjs --refresh && node tools/build-bundle.mjs && node --test tests/*.test.js
```

## 4. 배포 후 할 일

- `README.md` 의 백테스트 표 숫자를 새 `data/backtest.json` 기준으로 다시 확인한다(자동 수집이 값을 바꾼다).
- 배포 URL 을 사용자에게 알리고, 다음 단계인 ChatGPT 매뉴얼 PDF 작업으로 넘어간다.
