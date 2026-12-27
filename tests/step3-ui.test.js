/**
 * 11) 3단계 — 11라운드 7개안이 화면·문구·설정에 남아 있는지 소스로 고정한다.
 *     (계산 로직은 backtest.test.js 가, 화면 렌더는 tools/check_step3.py 가 본다)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const html = read('app/index.html');
const app = read('app/app.js');
const css = read('app/styles.css');

test('① 탭·제목이 ‘백테스트’ 대신 ‘간이 전략 시뮬레이션(가정 결과)’', () => {
  assert.ok(html.includes('간이 전략 시뮬레이션(가정 결과)'));
  assert.ok(!/>백테스트</.test(html), '탭에 옛 이름이 남아 있다');
  assert.ok(app.includes('간이 전략 시뮬레이션 <span>(가정 결과)</span>'), '화면 제목');
  assert.ok(app.includes("document.title = view === 'backtest'"), '브라우저 제목도 바뀐다');
});

test('① 상단 고정 고지 3요소 + sticky', () => {
  for (const s of ['3지표 간이 규칙', '사후 수정된 과거 지표', '한국 계좌도 미국 신호', '10지표 4축 판단이 아니라']) {
    assert.ok(app.includes(s), s);
  }
  assert.match(css, /#backtest \.bt-notice\s*\{[^}]*position:\s*sticky/s);
  assert.match(css, /\.bt-notice[\s\S]{0,200}top: 0/);
});

test('② 국면표의 모순 문구 삭제 + 개월 수·MDD 안내', () => {
  assert.ok(!app.includes('덜 빠졌는지'), '모순 문구가 남아 있다');
  assert.ok(app.includes('그 국면이었던 개월 수'));
  assert.ok(app.includes('최대 낙폭(일별 · 기준가 기준)'));
});

test('③ 헤드라인에 기간·연평균(IRR)·최악(MDD) 병기 + 균형 설명', () => {
  assert.ok(app.includes('연평균(IRR)'));
  assert.ok(app.includes('최악(MDD)'));
  assert.ok(app.includes('function btBalance'));
  assert.ok(app.includes('균형해서 읽기'));
  assert.ok(app.includes('진행형 낙폭'), '회복 전 낙폭을 진행형으로 설명한다');
});

test('④ 기준일·배당·비용·환율·세금·벤치마크·IRR/TWR 정의 공개', () => {
  assert.ok(app.includes('이 숫자가 계산된 기준'));
  assert.ok(app.includes('납입 시점을 반영한 연환산 수익률'), 'IRR 정의 문구');
  for (const s of ['<b>배당</b>', '<b>비용</b>', '<b>세금</b>', '<b>환율</b>', '<b>혼합 벤치마크</b>']) {
    assert.ok(app.includes(s), s);
  }
});

test('⑤ 단정 표현 완화 · ISA 가정 표기 · 입력 오류 처리', () => {
  assert.ok(!app.includes('확정돼요'));
  assert.ok(!app.includes('확정합니다'));
  // ISA 두 계좌 이름에 '가정' 태그
  assert.equal((html.match(/<i class="as">가정<\/i>/g) || []).length, 2);
  assert.ok(app.includes('function accountLabel'), 'accountLabel 이 (가정) 을 붙인다');
  assert.ok(app.includes('이상으로 입력해 주세요'), '금액 0·과대 입력 안내');
  assert.ok(app.includes('function btAmountProblem'));
});

test('⑥ IRR·TWR 격차 문구(한국 ISA 필수)', () => {
  assert.ok(app.includes("납입 시점 효과로 IRR("));
  assert.ok(app.includes("mustShow = res.meta.accountId === 'kospi-isa'"));
  assert.ok(app.includes('전략 자체 수익률(TWR '));
});

test('⑦ 계좌별 기준일 분리 표시', () => {
  assert.ok(app.includes('function btDatesLine'));
  assert.ok(app.includes('미국 계좌 '));
  assert.ok(app.includes('한국 ISA '));
});

test('자동 수집 워크플로: 매일 2회 cron + 수동 실행 + 테스트 후 커밋', () => {
  const wf = read('.github/workflows/update-data.yml');
  assert.match(wf, /cron: '30 7 \* \* \*'/);
  assert.match(wf, /cron: '0 22 \* \* \*'/);
  assert.ok(wf.includes('workflow_dispatch'));
  assert.ok(wf.includes('node tools/build_backtest.mjs --refresh'));
  assert.ok(wf.includes('node tools/build-bundle.mjs'));
  assert.ok(wf.includes('node --test tests/*.test.js'));
  assert.ok(wf.includes('git pull --rebase'));
  assert.ok(wf.includes('permissions:') && wf.includes('contents: write'));
});

test('배포 설정: app/ 상대경로 + .nojekyll + 배포 문서', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'app', '.nojekyll')));
  const manifest = JSON.parse(read('app/manifest.webmanifest'));
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');
  assert.ok(read('app/sw.js').includes("'./index.html'"));
  assert.ok(fs.existsSync(path.join(ROOT, 'docs', 'deploy.md')));
});

test('① 상단 화면 탭 3개는 모바일에서도 한 줄(줄바꿈 금지·좁은 폭 글자 축소)', () => {
  assert.match(css, /@media \(max-width: 767px\) \{\s*\.views \{ flex-wrap: nowrap;/, '모바일에서 탭 줄바꿈 금지');
  assert.ok(!/\.views button:last-child \{ grid-column/.test(css), '3번째 탭만 다음 줄로 내리는 옛 규칙이 없다');
  assert.match(css, /@media \(max-width: 430px\) \{\s*\.views button \{[^}]*font-size: 12px/, '360~430px 탭 글자 — 12px 아래로는 줄이지 않는다');
});
