/**
 * v39 — 상단 메뉴 순서 재배치(화면 선택 #views → 역할 안내 #roles → 계좌 선택 #tabs) 회귀 테스트
 *   - 2번 '한·미 경기 사이클' 탭에서는 계좌 선택(#tabs)을 숨긴다(초기 렌더·탭 전환 모두 render() 한 곳에서 처리).
 *   - 30초 판단 카드(#quick30)의 '상위 …'·'변동 사유'(대기자금 포함)에는 숫자 종목코드 대신 짧은 종목명을 쓴다.
 *   - 불변 경계: 계산·비중(engine/*)과 계좌 정의(fixtures/accounts.json)는 건드리지 않는다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const html = read('app/index.html');
const app = read('app/app.js');
const css = read('app/styles.css');
const sw = read('app/sw.js');

const fnBody = (name) => {
  const m = new RegExp(`function ${name}\\([^)]*\\) \\{([\\s\\S]*?)\\n  \\}\\n`).exec(app);
  return m ? m[1] : '';
};

function loadFixtures() {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(read('app/fixtures.js'), sandbox);
  return sandbox.window.MCF;
}

function shortNameFn(account) {
  const m = /  function etfShortName\(key\) \{[\s\S]*?\n  \}/.exec(app);
  assert.ok(m, 'app.js 에 etfShortName(key) 가 있다');
  return new Function('accountDef', `${m[0]}\n  return etfShortName;`)(() => account);
}

test('v39-1 상단 메뉴 순서: 헤더 → #views(화면 선택) → #roles(역할 안내) → #tabs(계좌 선택) → 본문', () => {
  const head = html.indexOf('<header class="app-head">');
  const views = html.indexOf('id="views"');
  const roles = html.indexOf('id="roles"');
  const tabs = html.indexOf('id="tabs"');
  const main = html.indexOf('<main id="main">');
  assert.ok(head > -1 && views > head, `헤더 다음에 #views: head=${head} views=${views}`);
  assert.ok(roles > views, `#roles 는 #views 뒤: views=${views} roles=${roles}`);
  assert.ok(tabs > roles, `#tabs 는 #roles 뒤: roles=${roles} tabs=${tabs}`);
  assert.ok(main > tabs, `#tabs 다음에 본문: tabs=${tabs} main=${main}`);
});

test('v39-2 #tabs 숨김: render() 가 view !== "today" 일 때 숨기고 today 에서만 보인다', () => {
  const r = fnBody('render');
  assert.ok(r.includes("document.getElementById('tabs')"), 'render() 가 #tabs 를 찾는다');
  assert.match(r, /tabsEl\.hidden\s*=\s*view !== 'today'/, 'today 에서만 hidden=false (cycle·backtest 숨김)');
  /* 초기 렌더와 화면 탭 전환 모두 같은 render() 를 거친다 */
  assert.match(app, /document\.getElementById\('views'\)\.addEventListener\('click',[\s\S]{0,400}render\(\)/);
  assert.match(app, /\/\* ---------------- 시작 ---------------- \*\/\s*compute\(\);\s*render\(\);/);
  assert.ok(css.includes('[hidden] { display: none !important; }'), 'hidden 속성이 실제로 숨긴다');
});

test('v40-1 3번 시뮬레이션 상세 컨트롤 안에 작은 계좌 선택기(btAccountPicker)가 있다', () => {
  const picker = fnBody('btAccountPicker');
  assert.ok(picker.includes('data-bt-account='), '계좌 선택 버튼에 data-bt-account');
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) assert.ok(picker.includes(id), `계좌 ${id} 선택 버튼`);
  assert.ok(picker.includes('aria-pressed'), '계좌 선택 버튼 상태 표시');
  const rb = fnBody('renderBacktest');
  assert.match(rb, /<div class="card bt-controls">' \+\s*btAccountPicker\(\)/, '.bt-controls 카드 상단에 계좌 선택기');
  assert.ok(rb.includes('모의실험입니다'), '기존 모의실험 고지 유지');
  assert.ok(rb.includes('btCompareCard()'), '최상단 3계좌 비교 카드(#bt-vs) 유지');
});

test('v40-2 data-bt-account 클릭: tab·state.account 를 바꾸고 compute()·render() 로 상세 시뮬레이션을 다시 그린다', () => {
  assert.match(
    app,
    /closest\('\[data-bt-account\]'\)[\s\S]{0,400}tab = accBtn\.dataset\.btAccount;[\s\S]{0,200}state\.account = tab;[\s\S]{0,200}compute\(\);[\s\S]{0,80}render\(\);/,
    '계좌 전환 로직'
  );
});

test('v40-3 계좌 선택기 스타일: .bt-acct-pick · .bt-acct-label', () => {
  assert.ok(css.includes('.bt-acct-pick {'), '계좌 선택기 행');
  assert.ok(css.includes('.bt-acct-label {'), '계좌 선택기 라벨');
  assert.match(css, /@media \(max-width: 430px\) \{[\s\S]{0,120}\.bt-acct-pick \.seg button/, '모바일 보정');
});

test('v40-4 서비스워커 캐시 v40 · 3번 탭 상단 계좌 숨김 설명', () => {
  assert.ok(sw.includes("const CACHE = 'macro-cycle-v43';"));
  assert.ok(sw.includes("1번 '오늘의 판단' 탭에서만 표시"));
  assert.ok(sw.includes('btAccountPicker'));
});

test('v39-3 모바일 360~390px 화면 탭 3개 한 줄 배치 유지', () => {
  assert.match(css, /@media \(max-width: 767px\) \{\s*\.views \{ flex-wrap: nowrap;/);
  assert.match(css, /@media \(max-width: 430px\) \{\s*\.views button \{[^}]*font-size: 11px/);
});

test('v39-4 30초 판단 카드: 상위·변동 사유·대기자금에 숫자 종목코드 대신 짧은 종목명(etfShortName)', () => {
  const q = fnBody('quick30Html');
  assert.ok(q.includes('esc(etfShortName(r.etf))'), '상위 3종목은 짧은 종목명');
  assert.ok(!/esc\(r\.etf\)\s*\+\s*' '\s*\+\s*pct\(/.test(q), '상위 줄에 raw 종목코드(r.etf) 직접 표기 없음');
  const c = fnBody('changeReasonHtml');
  assert.ok(c.includes('esc(etfShortName(r.etf))'), '변동 사유 종목 증감은 짧은 종목명');
  assert.ok(c.includes('esc(etfShortName(model.account.cashPark))'), '대기자금 문구도 짧은 종목명');
});

test('v39-5 etfShortName: 미국 ISA 숫자 코드 → 읽기 쉬운 짧은 종목명(코드 없음)', () => {
  const F = loadFixtures();
  const acct = F.accounts.accounts.find((a) => a.id === 'us-isa');
  const name = shortNameFn(acct);
  const expected = {
    '379800': '미국S&P500',
    '463680': '미국테크놀로지',
    '453660': '미국경기소비재',
    '200030': '미국산업재',
    '453650': '미국금융',
    '453640': '미국헬스케어',
    '453630': '미국필수소비재',
    '463640': '미국유틸리티',
    '0048J0': '미국머니마켓',
    '0091C0': '미국10년국채',
    '484790': '미국30년국채',
    '0064K0': '금액티브',
  };
  for (const [key, want] of Object.entries(expected)) {
    const got = name(key);
    assert.equal(got, want, `${key} → ${got}`);
    assert.ok(!got.includes(key), `${key} 결과에 종목코드가 남지 않는다: ${got}`);
  }
});

test('v39-6 etfShortName: 한국 ISA 숫자 코드 → 짧은 종목명 · 미국 직투는 영문 티커 그대로', () => {
  const F = loadFixtures();
  const kr = F.accounts.accounts.find((a) => a.id === 'kospi-isa');
  const kn = shortNameFn(kr);
  const expected = {
    '069500': 'KODEX 200',
    '091160': '반도체',
    '266390': '경기소비재',
    '091180': '자동차',
    '091170': '은행',
    '102970': '증권',
    '117680': '철강',
    '266420': '헬스케어',
    '266410': '필수소비재',
    '279530': '고배당주',
    '423160': 'KOFR금리',
    '114260': '국고채3년',
  };
  for (const [key, want] of Object.entries(expected)) assert.equal(kn(key), want, `${key} → ${kn(key)}`);
  const us = F.accounts.accounts.find((a) => a.id === 'us-direct');
  const un = shortNameFn(us);
  for (const key of ['VOO/VTI', 'XLK', 'SGOV']) assert.equal(un(key), key, `미국 직투 ${key} 유지`);
});

test('v39-7 서비스워커 캐시 v40 · v39 변경 설명 유지', () => {
  assert.ok(sw.includes("const CACHE = 'macro-cycle-v43';"));
  assert.ok(sw.includes('상단 메뉴 순서 재배치'));
  assert.ok(sw.includes('짧은 종목명'));
});
