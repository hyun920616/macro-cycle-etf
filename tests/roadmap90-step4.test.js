/**
 * 로드맵 90 · 4단계 — 2번 탭(한·미 경기 사이클)의 '검증 등급' 표시·문구 회귀 테스트.
 *
 * 지키려는 것
 *  ① 미달성 상태(미국 G0·관문 미달·미인증, 한국 Track K-Rev 참고 등급)를 화면에 과장 없이 상시 표시한다.
 *  ② '90점 인증' 같은 미달성 표현이 화면 문구에 들어가지 않는다.
 *  ③ 화면에 적은 숫자(전진 스냅숏·빈티지 복원·§7 관문)가 원자료와 일치한다 — 숫자가 낡으면 이 테스트가 깨진다.
 *     전진 스냅숏은 달마다 늘어나는 수라 상수로 적지 않는다. 실제 파일로 만든 요약을 화면에 넣어 대조한다.
 *  ④ 사전등록 §4.4 고정 경고 문구가 한 글자도 바뀌지 않는다.
 *  ⑤ 1번 탭(실전 판정·비중)과 engine/* 계산 로직은 이번 단계에서 건드리지 않는다(P0 증빙 해시 대조).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { verifyP0Evidence } from '../tools/lib/ledger-gate.mjs';
import { CODE_FILES } from '../tools/lib/p0-code-files.mjs';
import { buildSlaData } from '../tools/build_sla.mjs';
import { bootApp } from './app-dom.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const readJSON = (p) => JSON.parse(read(p));
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, p))).digest('hex');

const APP = read('app/app.js');
const CSS = read('app/styles.css');
const SW = read('app/sw.js');
const PREREG = read('docs/cycle-validation-prereg.md');

/* app.js 안의 GRADE 상수만 떼어 내 실제 값으로 읽는다(화면이 쓰는 값 그대로). */
function gradeConstant() {
  const m = APP.match(/var GRADE = \{[\s\S]*?\n  \};/);
  assert.ok(m, 'app.js 에 GRADE 상수가 있다');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(m[0] + '\n;globalThis.__g = GRADE;', sandbox);
  return sandbox.__g;
}

/* 원자료에서 다시 계산한 값 — 화면 숫자의 근거. */
function actualState() {
  const snapshotDir = path.join(ROOT, 'data/macro-snapshots');
  const snapshots = fs
    .readdirSync(snapshotDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(snapshotDir, f), 'utf8')))
    .map((s) => ({ month: String(s.month || s.asOfMonth || '').slice(0, 7), file: s }))
    .filter((s) => /^\d{4}-\d{2}$/.test(s.month));
  /* K-Live 트랙은 2027-01 발표분부터(사전등록 §4.3). 그 이전 스냅숏은 전진 증거로 세지 않는다. */
  const forward = snapshots.filter((s) => s.month >= '2027-01').map((s) => s.month);
  /* 같은 달을 다시 뜬 판(YYYY-MM.r2.json)은 한 달로 센다 — 12회는 '12개월'이다. */
  const forwardMonths = [...new Set(forward)].sort();

  const vintage = readJSON('data/macro-vintage-coverage.json');
  const krSeries = vintage.kr || [];
  const vintageAvailable = krSeries.filter((s) => s.vintageAvailable === true).length;

  const scoring = readJSON('data/roadmap-90-step3-scoring.json');
  let best = { passed: -1, judged: -1, model: null, variant: null };
  for (const row of scoring.primary.us || []) {
    for (const [vid, v] of Object.entries(row.variants || {})) {
      const passed = (v.floorsPassed || []).length;
      if (passed > best.passed) best = { passed, judged: v.floorsJudged, model: row.model, variant: vid };
    }
  }
  return { snapshots: snapshots.length, forwardMonths, krSeries, vintageAvailable, best, scoring };
}

/* 2번 탭을 실제로 띄워 화면에 찍힌 'n/12' 를 모두 읽는다. sla=null 이면 요약 번들을 못 읽은 상태다. */
function shownForward(sla) {
  const app = bootApp({ patch: (w) => { w.MCS = sla; } });
  app.fire('views', 'click', { closest: () => ({ dataset: { view: 'cycle' } }) });
  const text = app.text('cycle');
  return [...text.matchAll(/(?:12회 전진 스냅숏|K-Live 스냅숏)\s*([\d—]+\/\d+)/g)].map((m) => m[1]);
}

const G = gradeConstant();
const A = actualState();

test('4단계 ① 검증 등급 카드가 2번 탭에 상시 붙는다(1번 탭·3번 탭 아님)', () => {
  assert.ok(APP.includes('function cyGradeCard'), '검증 등급 카드 함수');
  const cycle = APP.slice(APP.indexOf('function renderCycle'), APP.indexOf('function sectionsHtml'));
  assert.ok(cycle.includes('cyGradeCard()'), 'renderCycle 이 카드를 실제로 그린다(조건 없이 상시)');
  const today = APP.slice(APP.indexOf('function renderToday'), APP.indexOf('function btCfg'));
  assert.ok(!today.includes('cyGradeCard'), '1번 탭(오늘의 판단)에는 붙이지 않는다 — 두 화면을 섞지 않는다');
  assert.ok(!APP.slice(APP.indexOf('function renderBacktest')).includes('cyGradeCard'), '3번 탭에도 붙이지 않는다');
  /* 자세한 카드 + 두 히어로의 짧은 배지 */
  assert.ok(cycle.includes('cyGradeMakeUs()'), '미국 히어로 상태줄 배지');
  assert.ok(APP.slice(APP.indexOf('function cyKrHero'), APP.indexOf('function cyKrExportLine')).includes('cyGradeMakeKr()'), '한국 히어로 상태줄 배지');
});

test('4단계 ② 미국 화면: G0 · 관문 미달 · 미인증 + 개정치 참고 + 12회 전진 스냅숏', () => {
  for (const s of ['G0', '개발 완료 · 점수 미산정', '관문 미달 · 미인증', '개정치 참고', '12회 전진 스냅숏', '§7 필수 관문 최선']) {
    assert.ok(APP.includes(s), s);
  }
  /* 미달성 상태를 '확정·인증'처럼 보이게 하는 표현 금지 */
  const banned = [
    /90점\s*인증\s*(완료|달성|취득|통과|획득)/,
    /90\s*\/\s*100\s*인증/,
    /인증\s*(완료|획득|달성)/,
    /G[123]\s*(완료|달성|통과)/,
    /90점\s*(달성|돌파|확보)/,
    /검증\s*통과\s*·/,
  ];
  for (const re of banned) assert.ok(!re.test(APP), `금지 표현: ${re}`);
});

test('4단계 ③ 한국 화면: Track K-Rev 참고 등급 · 과거 시점 복원 0% · 전진 12회 K-Live 축적 대기', () => {
  for (const s of ['K-Rev', '참고 등급', '과거 시점 복원', 'K-Live 축적 대기', 'K-Live 스냅숏', '배지 제거 조건']) {
    assert.ok(APP.includes(s), s);
  }
  /* 고정 배지를 지우는 조건이 화면에 적혀 있고, 그 조건은 G3 + 사용자 승인이다 */
  const rm = APP.slice(APP.indexOf('cy-grade-rm'));
  assert.match(rm.slice(0, 400), /G3 최종 인증/);
  assert.match(rm.slice(0, 400), /사용자가 승인할 때만/);
});

test('4단계 ④ 사전등록 §4.4 고정 경고 문구와 한 글자도 다르지 않다', () => {
  const section = PREREG.slice(PREREG.indexOf('### 4.4 화면 고정 경고 배지'), PREREG.indexOf('## 5. 후보 수 상한'));
  const line = section
    .split('\n')
    .map((l) => l.replace(/^>\s*/, '').trim())
    .find((l) => l.startsWith('**한국: 참고 등급**'));
  assert.ok(line, '사전등록에 고정 문구가 있다');
  const fixed = line.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  const inApp = APP.match(/var GRADE_KR_FIXED =([\s\S]*?);\n/);
  assert.ok(inApp, 'app.js 에 고정 문구 상수');
  const pieces = [...inApp[1].matchAll(/'([^']*)'/g)].map((m) => m[1]);
  const rendered = pieces.join('').replace(/\s+/g, ' ').trim();
  assert.equal(rendered, fixed, '고정 문구가 사전등록과 같아야 한다(임의 변경 금지)');
  assert.ok(APP.includes("'" + pieces.join("'") + "'") || APP.includes(pieces[0]), '문구가 화면 조립에 쓰인다');
});

test('4단계 ⑤ 화면 숫자 = 원자료 (스냅숏·빈티지 복원·§7 관문)', () => {
  /* 전진 스냅숏 — 2027-01 발표분부터 12회. 지금 있는 파일로 요약을 새로 만들어 화면에 넣으면 실제 캡처 수가 찍힌다. */
  assert.equal(G.forward.required, 12, 'G3 필수 관문 12회');
  assert.ok(!('snapshots' in G.forward), '캡처 수를 상수로 적지 않는다(첫 전진 스냅숏이 들어오는 순간 시험이 깨졌다)');
  const fresh = buildSlaData({ root: ROOT });
  const n = A.forwardMonths.length;
  assert.deepEqual(shownForward(fresh), [`${n}/12`, `${n}/12`, `${n}/12`], `전진 스냅숏 실제 ${n}회`);
  /* 배포된 요약 번들은 다음 수집 때 다시 만들어지므로 그때까지 적게 셀 수는 있어도, 없는 스냅숏을 세면 안 된다. */
  const bundled = JSON.parse(/window\.MCS = ([\s\S]*);\n$/.exec(read('app/sla-data.js'))[1]).macroSnapshots.map((s) => s.month).filter((m) => m >= '2027-01');
  assert.deepEqual(bundled.filter((m) => !A.forwardMonths.includes(m)), [], '저장소에 없는 스냅숏을 화면이 센다');
  /* 세는 규칙 — 2026-12 제외, 같은 달 r2 는 한 번, 번들이 없으면 0 이 아니라 '—' */
  const rows = ['2026-12', '2027-01', '2027-01', '2027-02'].map((month) => ({ month }));
  assert.deepEqual([...new Set(shownForward({ ...fresh, macroSnapshots: rows }))], ['2/12']);
  assert.deepEqual([...new Set(shownForward(null))], ['—/12']);
  /* 한국 빈티지 복원 — 계열 단위 실측 */
  assert.equal(G.kr.vintageSeriesTotal, A.krSeries.length, '한국 계열 수');
  assert.equal(G.kr.vintageSeriesAvailable, A.vintageAvailable, '빈티지 복원 가능 계열 수');
  assert.equal(G.kr.vintageRecoveredPct, Math.round((A.vintageAvailable / A.krSeries.length) * 100), '복원 %');
  assert.equal(A.vintageAvailable, 0, '1A 실측: 한국은 빈티지 복원 가능 계열 0개');
  /* 사전등록 §4.3 K-Live 시작월 */
  assert.equal(G.kr.liveStart, '2027-01');
  assert.ok(APP.includes('2027-01 발표분부터'), 'K-Live 시작월이 화면에 있다');
  /* §7 필수 관문 — 잠정 문턱 기준 최선 통과 수 */
  assert.equal(G.us.floorsPassed, Math.max(0, A.best.passed), `§7 최선 통과 ${A.best.passed} (${A.best.model}/${A.best.variant})`);
  assert.equal(G.us.floorsJudged, A.best.judged, '§7 판정 항목 수');
  assert.ok(G.us.floorsPassed < G.us.floorsJudged, '관문 미달이어야 한다');
  /* 등급·점수 상태는 원자료 정책과 어긋나지 않는다 */
  assert.equal(G.current, 'G0', '3단계까지 G0(점수 미산정)');
  assert.equal(A.scoring.policy.provisional, true, '문턱은 아직 잠정');
  assert.equal(G.thresholdsProvisional, true);
  assert.equal(A.scoring.policy.usVerdict.includes('개정치'), true, '미국은 개정치 재생 = 참고 채점');
  assert.equal(G.us.revisedOnly, true);
  assert.equal(A.scoring.policy.krVerdict.includes('K-Rev 참고 등급'), true, '한국은 K-Rev 참고 등급');
});

test('4단계 ⑥ 문구·배지 스타일이 모바일에서 읽히게 정의돼 있다', () => {
  for (const cls of ['.cy-grade {', '.cy-grade-h {', '.cy-grade-line {', '.cy-grade-fixed {', '.cy-grade-rm {', '.cy-grade-note {', '.cy-grade-warn {']) {
    assert.ok(CSS.includes(cls), cls);
  }
  assert.match(CSS, /\.cy-grade \{[\s\S]{0,300}border-left: 4px solid var\(--warn\)/, '경고색 왼쪽 선으로 등급 자리임을 알린다');
  assert.match(CSS, /\.cy-grade-line \{[^}]*font-size: 12\.5px/, '본문 최소 12px 이상');
  assert.match(CSS, /@media \(max-width: 767px\) \{[\s\S]{0,400}\.cy-grade/, '모바일 보정');
  /* 한국 히어로 안 고정 경고는 배지 한 줄이 아니라 문장으로 읽힌다(사전등록 §4.4) */
  assert.match(APP, /cy-grade-warn/, '한국 히어로 고정 경고 요소');
  assert.ok(APP.includes('전진 12회 K-Live 축적 대기)'), '요구 문구 그대로');
  assert.ok(APP.includes('G3 최종 인증과 사용자 승인 전에는 지우지 않습니다'), '제거 조건이 배지 옆에도 있다');
});

test('4단계 ⑦ 서비스워커 캐시 버전을 올려 이미 설치된 폰에도 새 화면이 뜬다', () => {
  assert.match(SW, /const CACHE = 'macro-cycle-v\d+';/);
  assert.ok(SW.includes('로드맵90 4단계'), '캐시 주석에 이번 변경');
});

test('4단계 ⑧ 1번 탭 실전 엔진·보호 데이터는 그대로 (P0 증빙 해시 대조)', () => {
  const evidence = readJSON('data/roadmap-90-p0-evidence.json');
  /* 코드가 증빙보다 새것이면 '실패'가 아니라 '증빙을 다시 만들 때'다. 워크플로는 시험을 먼저 돌리고 증빙을 나중에
     만들기 때문에, 여기서 실패시키면 P0 코드를 한 줄만 고쳐도 자동 수집이 스스로 풀리지 않는 상태로 멈췄다.
     대신 그런 증빙으로는 실제 원장을 쓸 수 없어야 한다 — 그것을 확인한다. */
  const stale = Object.entries(evidence.code.files)
    .filter(([file, hash]) => !fs.existsSync(path.join(ROOT, file)) || sha256(file) !== hash).map(([file]) => file);
  if (stale.length || CODE_FILES.some((f) => !(f in evidence.code.files))) {
    const gate = verifyP0Evidence({ file: path.join(ROOT, 'data/roadmap-90-p0-evidence.json'), root: ROOT });
    assert.equal(gate.ok, false, `낡은 증빙(${stale.join(', ')})으로 게이트가 열렸다`);
    assert.match(gate.errors.join(' '), /증빙 이후 바뀌었다|묶지 않은 코드/);
  }
  /* data/backtest.json 은 매일 새 주가가 들어오면 다시 만들어진다(update-data.yml 의 --refresh).
     증빙(P0) 생성은 테스트 '뒤'에 도니, 그 실행에서는 새로 만든 백테스트가 증빙보다 최신이다.
     그래서 ① 증빙 때와 같은 파일이거나 ② 증빙 생성 시점 이후에 다시 만든 것이면서 구조가 온전할 때 통과한다.
     (엔진·도구 코드와 동결 달력은 위에서 그대로 대조한다 — 이 완화는 백테스트 산출물에만 적용된다.) */
  const backtest = readJSON(evidence.data.file);
  const builtAt = backtest?.meta?.builtAt;
  const acc = backtest?.accounts?.['kospi-isa'];
  const seasons = backtest?.macro?.seasons;
  const rebuiltAfterEvidence = Boolean(builtAt) && new Date(builtAt).getTime() >= new Date(evidence.generatedAt).getTime();
  const validBacktest = Boolean(
    rebuiltAfterEvidence &&
      Array.isArray(acc?.dates) &&
      acc.dates.length > 100 &&
      Array.isArray(acc.keys) &&
      acc.keys.length >= 12 &&
      acc.keys.every((k) => Array.isArray(acc.prices?.[k]) && acc.prices[k].length >= acc.dates.length) &&
      seasons &&
      typeof seasons === 'object' &&
      !Array.isArray(seasons) &&
      Object.keys(seasons).length > 0
  );
  const sameAsEvidence = sha256(evidence.data.file) === evidence.data.sha256;
  assert.ok(
    sameAsEvidence || validBacktest,
    `${evidence.data.file} 은 P0 증빙 그대로이거나, 증빙(${evidence.generatedAt}) 이후 새 주가로 다시 만든 유효한 백테스트여야 한다 (builtAt=${builtAt ?? '없음'})`
  );
  assert.equal(sha256(evidence.calendar.file), evidence.calendar.sha256, `${evidence.calendar.file} 불변`);
  /* 화면은 engine 결과를 그대로 받아 쓰기만 한다 — 1번 탭 계산 경로에 손대지 않았다 */
  assert.ok(APP.includes('var MCE = window.MCE;'));
  assert.ok(!/function (computeModel|compute)\(\)[\s\S]{0,600}GRADE/.test(APP), 'GRADE 가 1번 탭 계산에 닿지 않는다');
});
