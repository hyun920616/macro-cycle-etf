/* macro-cycle-pwa / app/sw.js
   정적 자산만 캐시하는 최소 서비스워커.
   앱 파일(app.js·styles.css 등)을 고쳐 배포할 때는 CACHE 이름의 버전을 올린다(v3 → v4).
   v50 부터는 버전을 잊어도 새 화면이 뜬다 — 온라인이면 항상 서버본을 먼저 받고, 캐시는 오프라인용이다.

   18라운드: 데이터 번들(*-data.js·fixtures.js)은 '네트워크 우선'으로 받는다.
   자동 수집(7지표·C6 신호·환율)이 매일 갱신되는데, 캐시 우선이면 앱을 다시 설치하기 전까지
   예전 데이터가 계속 보이기 때문. 오프라인이면 캐시로 떨어진다. */
/* 21R 같은 날 핫픽스(D11 참고 표 tbl-wrap · 지표 5열 표의 모바일 배치)도 v18 캐시에 실리도록
   이 파일 내용을 바꿔 재설치를 유도한다 — 서비스워커는 sw.js 바이트가 바뀔 때만 새로 설치하고,
   install 의 addAll 이 캐시 항목을 다시 받아 온다. */
/* 22R: 12개월 막대 아래 년월 라벨 — 캐시 v19.
   23R: 미국 히어로 아래 한국 히어로 추가 — 캐시 v20.
   24R(22라운드 보강): 표기 정직화·근원 PCE+T5YIFR·무투표 확인 카드·심리-실물 괴리 배지·DGS2−DFF — 캐시 v21.
   25R(23라운드 만장일치 ①~⑨): R·NFCI 경보 배선(위험예산 −5%p 문구 삭제) · CPATAX 이익축 폴백(표시 전용) ·
     동방향 분리 병기 · 확정/사분면 분리 · ISM D+45 경계 배지 · 한국 계좌 판정 입력 표기 ·
     백테스트 3기준 표 · 결측≠중립 표기 — 캐시 v22.
   26R(수동 데이터 갱신): ISM 3종 11월 발표분(제조업 55.4 · 신규주문 56.9 · 서비스 55.8) ·
     한국 수출(11월 100.2%) · 3분기 GDP 잠정(1.1%) · CPI(11월 2.7%) — 캐시 v23.
   27R(26라운드 만장일치 P0·P1 ①~⑥): 신용 결측 표기(미확인·중립) · HY OAS·10Y2Y 월간(전월 말) 정렬 ·
     수출 축 연속 제외 경고+적용 가중치 동적 표시 · 원지수/내수 병기 · 적합도 문구 정정(10지표 0~3점 가중합) ·
     포화값·NFCI 역할 분리 · CFNAI 중복 가중·빈티지·3지표 대체 규칙 명시 — 캐시 v24.
   28R(P2 백테스트·연구 5자 만장일치 A~F): 계절 비중 상한 ±0.6 → ±1.0 · 수출 ±40% 제외 표기 보강(적용 가중치·연속 기간·
     판정 불변) · R > +1.5 게이트 폐기·NFCI 꼬리보험 플래그 설계만(기본 OFF) · 빈티지 종결·BIS P3 ·
     백테스트 한계 6건(명목·세전·비용 민감도·표본 편중·미완결 12월·발표 시차) — 캐시 v25.
   29R(29라운드 5자 만장일치 A~J): 실전 기본 엔진은 legacy-excel 그대로, v26 통합 엔진은 섀도우/토글(명시 설정)로만
     — 물가 레벨 게이트·겨울 경계 6개월 창·한국 G_kr 4요소·회사채 스프레드 경보·헬스케어 제외 배분표(v26) 병렬 기록 — 캐시 v26.
   31R(30라운드 H항 P0): 실전 엔진·비중 불변. 시뮬레이터에 cycleCap(계좌별 상한) 강제를 넣고,
     백테스트 계좌에 roles/limits 를 넘긴다(현재 데이터는 선언이 없어 화면 수치 그대로) — 캐시 v27.
   33R(G항 엔지니어링 P0): C6 역할 해석을 resolveRoles(roles 객체 → 배열 → etfs[].role → 없음 표시)로 정합화하고,
     역할이 없어 상한이 안 걸린 실행을 화면에 경고한다 · 백테스트-실전 패리티 테스트 9건 · O1·O0 사전 등록 1회 평가
     (실전 전략·추천 비중 불변) — 캐시 v28.
   29R(UI 리디자인): 피클 1 etf-cycle-app 의 Stone & Forest 디자인 톤·위계 이식
     (색 토큰·4계절 배지·tabular-nums·계좌/화면 탭 위계·히어로 계절 윗선) — 계산·데이터·비중 불변 — 캐시 v29.
   12/17 수동지표 갱신: 한국 11월 수출 확정치(100.3%) · 11월 고용동향(실업률 2.0% · 취업자 +94천명) — 캐시 v30.
   40R(40라운드 5자 합의 B-1 ①~⑥ 구현): 전략 P0 — 월말 마지막 거래일 검증 전 pending·원장ID+월 중복 차단 ·
     MDD 결측 0% 통과 차단/A4 우측 검열 미검증 · 36개월=안전성 점검(승격 판정 아님·60개월까지 기록) ·
     결측 보류를 확정과 분리(복구 시 확정 1건·추가 0건) / 경기 P0 — 약함·물가충돌·결측은 확정 유지 ·
     선행 단독=제한적 참고 · 확정/이번 달 후보/기준월/유사도 분리 표기(Recession·침체 노출 제거) — 캐시 v31.
   로드맵90 4단계: 2번 탭에 검증 등급 카드(G0·관문 미달·미인증 · 미국 개정치 참고·12회 전진 스냅숏 0/12 ·
     한국 Track K-Rev 참고 등급·과거 시점 복원 0%·K-Live 스냅숏 0/12·배지 제거 조건) — 판정·비중 불변 — 캐시 v32.
   41R(한국 9지표 ECOS 자동 수집): 한국 지표 10개 중 9개를 매일 ECOS 에서 자동 갱신(수출 kr-4 만 수동) ·
     1번 탭 지표 표에 지표별 '자동/수동' 배지와 '자동 9 + 수동 1' 라벨 · 급변 가드로 멈춘 지표는 '자동 갱신 중단' 표시
          — 1번 탭 실전 점수행·국면 적합도·비중은 그대로(겨울 19.0 · 봄 17.33 · 여름 70.0 · 가을 55.33) — 캐시 v33.
   같은 날 문구 정정: 한국 계좌의 '자동 수집 대상 아님·수동 입력' 안내를 자동 9 + 수출 수동 1 로 바꿈 — 캐시 v34.
   앱 아이콘 교체: 4계절 기하학 PNG 로고(icon-192·icon-512, any/maskable)를 PWA 아이콘으로 적용 — 캐시 v35.
   같은 날 색 범례 수정: '최근 12개월 흐름' 범례의 옛 색 이모지(🟢 봄 · 🟡 여름 · 🟠 가을 · 🔵 겨울)를
     막대와 같은 계절 색 점(CSS var --s-spring·summer·autumn·winter)으로 교체 — 캐시 v36.
   45R K-④ 실행 UX: 오늘의 판단 탭 최상단 '30초 판단' 카드(실행 비중 1줄 + 근거 3줄 + 정적 벤치마크 대비 1줄) →
     바로 아래 '1분 매수 주문표'(신규 현금 매수 전용·매도 컬럼 없음) → 간이 전략 시뮬레이션 탭 최상단
     '내 전략 vs 정적 벤치마크'(3계좌 IRR·TWR·MDD vs 4계절 단순평균 고정 A) — 실전 엔진·비중 계산식 불변 — 캐시 v37.
   상단 화면 탭 3개('오늘의 판단'·'한·미 경기 사이클'·'간이 전략 시뮬레이션(가정 결과)')가 360~390px 모바일에서도
     두 줄로 꺾이지 않고 한 줄에 나란히 들어가게 탭 바 레이아웃만 수정(문구·계산 불변) — 캐시 v38.
   상단 메뉴 순서 재배치: 화면 선택(#views) → 역할 안내(#roles) → 계좌 선택(#tabs) 순으로 바꾸고,
     2번 '한·미 경기 사이클' 탭에서는 계좌 선택(#tabs)을 숨김 · 30초 판단 카드의 '상위·변동 사유·대기자금'에
     숫자 종목코드 대신 짧은 종목명(미국S&P500·미국머니마켓·금액티브·KODEX 200 등) 표시(계산·비중 불변) — 캐시 v39.
   상단 계좌 선택(#tabs)은 1번 '오늘의 판단' 탭에서만 표시하고 2번 '한·미 경기 사이클'·3번 '간이 전략 시뮬레이션'에서는 숨김.
     3번 시뮬레이션 상세 컨트롤(.bt-controls) 안에 작은 계좌 선택기(btAccountPicker, data-bt-account)를 두어
     계좌별 상세 차트·수치 전환(tab 변경)을 유지(모의실험 고지·계산식·비중 불변) — 캐시 v40.
   2026-12-22 전략 프리셋 선택기: 오늘의 판단 상단 #strategy-bar 에서 오리지널 4계절(기본값) · ① Dual-K75 (Core45) ·
     ③ Def10-K75 (Core45) 3개 프리셋을 고르면 30초 판단 카드·1분 매수 주문표(밴드 ±5%p/±1%p·매수/매도)·
     방어 상태(K75_Core45 코어 45% 사수·주식 75% 상한)가 즉시 연동 미리보기로 바뀐다. 선택은 분리된
     localStorage 키(mcpwa.strategyPreset.v1)에 저장. 간이 전략 시뮬레이션 탭에는 3전략 실측(수정 세금 기준,
     bt_core45_out.json) 비교 카드 추가 — 기본값 l0 에서는 기존 계산·화면 100% 동일 — 캐시 v41.
   2026-12-23 전략 기본값 저장: #strategy-bar 의 '기본값으로 설정'이 지금 보는 전략을 사용자의 기본 전략
     (mcpwa.strategyDefault.v1)으로 저장하고, '기본값으로 돌아가기'는 그 저장된 기본 전략으로 돌아간다
     (저장값이 없으면 l0 오리지널 4계절). 배지는 '기본값 적용 중 / 미리보기 중' — 캐시 v42.
   2026-12-24 v43 AI 단톡방 만장일치 합의(A~D): #strategy-bar 운영 버튼을 2개(AllStatic-Def10-K75 완전고정 방어형 ·
     ① Dual-K75 수익 우선형)로 줄이고 기본값을 AllStatic-Def10-K75로 변경. l0(오리지널 4계절)·옛 def10k75는 아카이브(비버튼)로
     계산·정의 보존, 저장값 l0/def10k75/def10-k75-c45 → allstatic-def10-k75 · dual-k75-c45 → dual-k75 로 안전 이전.
     한국 ISA A_B5_K75(4계절 평균 고정 · 계절 신호 미적용 · 코어 069500 51.25% 고정 · 주식 75% 상한 · 비주식 25% · ±5%p)
     추가 + 드리프트 주의(코어 최저 38.98% · 총주식 최대 79.43% · 비주식 최소 20.52%).
     전략 비교 카드: ISA 만기세 9.9%(일반형 계좌별 200만원 공제) 반영 실측 · L0 참고·미통과 행 · 아카이브 Def10-K75/섀도우 AllStatic-K75 각주.
     1번 탭 전역을 활성 전략 기준으로 정리(히어로·이번 달 조정·용어 풀이·주문표 안내), L0 상세는 참고 표기 — 캐시 v43.
   2026-12-24 v44 3번 탭 '전략 비교 — ISA 만기세 9.9% 반영 실측' 카드에 6전술 비교 차트(SVG, 외부 라이브러리 없음) 추가:
     운영 2전술(AllStatic-Def10-K75 · ① Dual-K75) + L0 참고 + 벤치마크 3전술(올웨더[원자재 미포함 프록시 · 금 15%] · 60/40 · S&P 500 100%).
     같은 3계좌 납입 스케줄·같은 세금 기준(미국 직투 22% · ISA 만기세 9.9% 일반형 계좌별 200만원 공제) · 전 기간(2004-11~2026-12)/공통기간(2017-10~2026-12) 토글 ·
     평가액(억 원)·누적 수익률(TWR %)·낙폭(MDD %) 전환 · 6개 전술 칩 ON/OFF(기본 AllStatic-Def10-K75·① Dual-K75·올웨더·S&P 500 100%) ·
     6전술 요약 비교표(TWR·세후 XIRR·MDD 전 기간·MDD 공통·세후 최종자산·연 회전율) · 프록시·세금 가정 주석. 내장 데이터는 audit/core45/v44-compare-series.json — 캐시 v44.
   2026-12-27 v45 3-2 (AI 단톡방 만장일치 합의 A~I · O0 출력 불변): ① 보유 입력 JSON 백업/불러오기(schemaVersion 1·SHA-256 체크섬은
     손상 탐지용이며 암호화·진위 보증 아님·diff 미리보기·적용 직전 mcpwa.preImport.v1 자동 스냅샷·1회 되돌리기·파싱 오류 롤백·평문 경고)
     ② 미백업 dirty flag 배너 + 월 적립 주기 리마인드(같은 달 1회, 배너 하나로 단일화) ③ 신규 적립금 우선 배분(buildAccrualPlan — 자동 매도 주문 없음,
     밴드 밖 초과보유는 비강제 '매도 검토 필요' 배지, 정수 주·소수점, 잔여 현금·최소 주문금액 잔차, 무거래 밴드 '조정 없음')
     ④ G-1 주문 상단 데이터 신선도 게이트(거래소 달력 expectedSession + 마감+15분 + 유예 2시간 — fg-ok/fg-wait/fg-stale/fg-unknown,
     낡으면 수량·금액 — 마스킹·합계 '금액 미확정', 한·미 거래일 불일치 배지, 수동지표 45/67.5일, Fundamental 45일, 사이클 기준월, 기준가 원천)
     ⑤ 경량 Behavior Log(mcpwa.behavior.v1 — 실행/보류 사유 코드, PLANNED_PAUSE 분모 제외, 비공개·헤드라인 금지)
     ⑥ 조건부 3계좌 통합 익스포저 1줄 바(보유 입력 있을 때만, 부분 집계 n/3 계좌, 미입력은 0%가 아닌 미입력, r39-fx.json U0 가정)
     ⑦ 3-1 valuationGate 결측 표시 정정(미적용(결측) 36/36, 산식·가중치 불변) ⑧ D-1 주문 기준가 비수정 종가 data/quotes.json→app/quotes-data.js(window.MCQ),
     saved.price → quotes → 픽스처 순, 엔진 holdingsFor 불변 ⑨ data/market-calendars.json XKRX 2027 휴장일 16일 추가 → app/ref-data.js(window.MCR: 달력+39R 결정).
     판정 엔진·전략 비중·목표치·L0 아카이브·Dual-K75·AllStatic-Def10-K75·TAB1_GOLDEN_SHA·기존 로그 스키마 불변 — 캐시 v45.
   2026-12-27 v46 3-3 (AI 단톡방 합의 C · O0 출력 불변): 오늘의 판단 맨 아래에 '판정 이력 · 운영 무결성(SLA)' 읽기 전용 접힌 카드를
     추가한다(기존 로그 파일 live-update-log · r36/r39 shadow-log · r36-l0-band · macro-snapshots · market-calendars · P0 증빙만 읽어
     만든 app/sla-data.js → window.MCS 요약을 표시, 새 로그 체계·새 기록 없음). 12개월 미만은 수익률·성과 숫자 완전 마스킹
     (`표본 축적 중 n/12`), 12개월 이후에도 판정어 없이 중립 기술통계·관측 밴드 이탈 사실만 — 승격은 사전 등록 36/60개월 게이트.
     O0 기준선 봉인 상태(12/31 XNYS · 12/30 XKRX 앵커) · 해시 무결성(일치/대기/없음) · 수집 지연 · 엔진·전략 스냅숏 메타 표기.
     함께: 백업 모달 세 번째 버튼 라벨을 '되돌리기'로 줄여 390px에서 글자 잘림 없이 한 줄에 들어가게 함.
     판정 엔진·전략 비중·목표치·L0 아카이브·TAB1_GOLDEN_SHA·기존 로그 스키마 불변 — 캐시 v46. */
/* 2026-12-27 v47 (Opus 5.6 평가 P0 응답 · O0 출력 불변): ① 매수 잠금(buyLocked)을 기본 전략 주문표에도 적용(5문항 '예'·급락장
   가이드면 매수 주문 수량·금액을 표시하지 않음) ② backtest-data.js 로드 실패 시 폐기된 L0 주문을 대신 노출하지 않고 주문표를 막음
   ③ 서비스워커: 응답이 성공(ok)일 때만 캐시에 덮어쓰다(503 오류가 정상 캐시를 오염하지 않음) · engine.bundle.js 를 네트워크 우선(DATA_ASSETS)에 넣음
   ④ SLA 뷰어: 봉인 예정 2027-01-01 08:30 KST(미국 12/31 종가 수집 후) · 봉인은 36R·39R 둘 다 anchor 가 있을 때만 sealed · 실행 결과 실제 상태 표시. */
/* 2026-12-27 v48 (사용자 확정: 하이브리드 매도 규칙 hybrid-sell-v1 · O0 출력 불변): 기본 전략 주문표가 1단계 적립금 우선 배분 뒤
   2단계 밴드 초과 시 한국 ISA·미국 ISA는 목표 비중까지 매도(비과세·손익통산), 미국 직투는 연 250만원 양도차익 기본공제 안에서만 매도
   (초과분·평균단가 없는 종목 보류)하는 매도 수량을 만든다. 계좌 입력에 '올해 기실현 양도손익'(ytdRealizedGainKrw) 추가 · 백업/복원 포함.
   '주문 규칙 = 실측 규칙' 일치 카드(무매도/전 계좌 매도/하이브리드 3규칙 재계산) 추가 — 판정 엔진·전략 비중·TAB1_GOLDEN_SHA·동결 원장 불변. */
/* 2026-12-27 v50: 화면 파일까지 모두 네트워크 우선으로 바꾸고, 오류 응답은 저장하지 않는다(아래 규칙 1~5). */
/* 2026-12-31 v53: 한국 ISA K75 주식 75% 를 '상한'에서 '목표'로 확정(target-only)해 문구를 바로잡음(decisions.json 상태 갱신·판정 엔진·전략 비중·숫자 불변). */
/* 2027-01-01 v54: 검증 등급 카드의 'K-Live 스냅숏 n/12' 를 고정 숫자가 아니라 실제 캡처된 달 수로 표시(판정 엔진·전략 비중·숫자 불변). */
/* 2027-01-02 v55 (신년 총점검 P0 핫픽스): 날짜 없는 수동가는 자동 기준가를 이기지 못하고(P0-2), 미국 직투 과세 매도에 쓰는 환율은 실제 관측일(fxDates)이 기준가 날짜보다 낡으면 매도를 보류한다(P0-1). 판정 엔진·전략 비중·숫자 불변. */
/* 2027-01-02 v56 (신년 총점검 P0·P1 합의 수정): 주문 수량 표시를 0.0001주까지 내림으로 통일(6.2658주·0.6766주가 반올림되지 않음) ·
   신선도 가림 중 수량·손익 설명 문구 차단 · 장중 수동가를 거래 세션에 귀속(같은 세션 확정 종가가 우선) · 달러 계좌 가격 단위 $ ·
   낡은 환율은 미국 직투 과세 매도만 보류하고 신규 매수 수량은 표시 · 이중 게이트 반대통화 null 은 판정 불가. 판정 엔진·전략 비중·O0 원장 불변. */
const CACHE = 'macro-cycle-v56';
const CACHE_PREFIX = 'macro-cycle-';
const ASSETS = ['./', './index.html', './styles.css', './app.js', './engine.bundle.js', './fixtures.js', './backtest-data.js', './cycle-data.js', './quotes-data.js', './ref-data.js', './sla-data.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
/* 값이 자주 바뀌는 데이터 번들. */
const DATA_ASSETS = ['./fixtures.js', './backtest-data.js', './cycle-data.js', './quotes-data.js', './ref-data.js', './sla-data.js'];
/* 화면 코드. 엔진만 네트워크 우선이면 '새 엔진 + 옛 app.js' 조합이 생기므로 한 묶음으로 다룬다. */
const CODE_ASSETS = ['./', './index.html', './styles.css', './app.js', './engine.bundle.js'];
/* 연결은 됐지만 응답이 없는 망에서 화면이 멈추지 않게 하는 한도. */
const NETWORK_TIMEOUT_MS = 8000;

/* 규칙
   1) 데이터 번들과 화면 코드는 네트워크 우선, 아이콘·매니페스트는 캐시 우선.
   2) 2xx 이고 같은 출처인 응답만 저장한다. 404·500 이나 로그인 페이지가 정상 파일을 덮어쓰지 않는다.
   3) 서버가 오류를 주면 저장해 둔 정상 파일을 쓴다. 저장본도 없으면 오류를 그대로 보여 준다.
   4) index.html 로 대신하는 것은 화면 이동뿐이다. 스크립트 자리에 HTML 을 주면 문법 오류로 화면이 통째로 멈춘다.
   5) 같은 주소(github.io)를 쓰는 다른 앱의 캐시는 지우지 않는다. */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(ASSETS.map((a) => new Request(a, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const assetUrl = (a) => new URL(a, self.registration.scope).href;
const NETWORK_FIRST = new Set([...DATA_ASSETS, ...CODE_ASSETS].map(assetUrl));

function isNetworkFirst(request) {
  const url = new URL(request.url);
  return request.mode === 'navigate' || NETWORK_FIRST.has(`${url.origin}${url.pathname}`);
}

const cacheable = (res) => Boolean(res && res.ok && res.type === 'basic' && !res.redirected);

function store(event, res) {
  if (!cacheable(res)) return;
  const copy = res.clone();
  event.waitUntil(caches.open(CACHE).then((c) => c.put(event.request, copy)).catch(() => {}));
}

/* no-cache: 브라우저가 쥐고 있는 10분짜리 사본 대신 서버에 바뀌었는지 물어본다(안 바뀌었으면 304 라 가볍다).
   다만 같은 탭을 10분 안에 다시 새로고침하면 브라우저가 메모리에 든 스크립트를 바로 쓰고 여기까지 오지 않을 수 있다. */
function fromNetwork(request) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), NETWORK_TIMEOUT_MS);
  return fetch(request, { cache: 'no-cache', signal: ctl.signal }).finally(() => clearTimeout(timer));
}

async function saved(request) {
  const hit = (await caches.match(request)) || (await caches.match(request, { ignoreSearch: true }));
  if (hit) return hit;
  return request.mode === 'navigate' ? caches.match('./index.html') : undefined;
}

async function networkFirst(event) {
  let res = null;
  try {
    res = await fromNetwork(event.request);
    if (res.ok) {
      store(event, res);
      return res;
    }
  } catch {
    /* 오프라인·시간 초과 — 아래에서 저장본을 쓴다 */
  }
  return (await saved(event.request)) || res || Response.error();
}

async function cacheFirst(event) {
  const hit = await caches.match(event.request);
  if (hit) return hit;
  try {
    const res = await fetch(event.request);
    store(event, res);
    return res;
  } catch {
    return Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  if (new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(isNetworkFirst(event.request) ? networkFirst(event) : cacheFirst(event));
});
