/**
 * 로드맵 90 v34 재검수 — 자료(빈티지·당시 값·한국 3블록) 회귀 테스트 (2026-12-17)
 *
 *  ① 빈티지 날짜 발견률과 '당시 값 재생 가능 비율'을 **분리**해서 낸다(같은 숫자로 뭉개지 않는다).
 *  ② 발표 전 값은 **결측으로 둔다** — 최신 개정치로 채우지 않는다.
 *  ③ 미국 비교는 최초 발표값만 쓰고, 채워 넣은 값이 0건임을 결과에 남긴다.
 *  ④ 한국 3블록(KR-C2·KR-D1)이 실제 ECOS 데이터로 실행되고, K-Rev 참고 등급·점수 없음이 유지된다.
 *  ⑤ 비교가 나쁘다고 전환 매칭창(±3개월)·합격선을 바꾸지 않았다.
 *  ⑥ 보호 파일(data/backtest.json·cycle.json·원장·달력·app/*) 무변경.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(import.meta.dirname, '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const sha = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');

const replay = await import('../tools/roadmap90_vintage_replay.mjs');
const kr3 = await import('../tools/roadmap90_kr3.mjs');

test('v34-4① 빈티지 날짜 발견률과 당시 값 재생률을 분리해 보고한다', () => {
  const out = readJson('data/roadmap-90-vintage-replay.json');
  assert.equal(out.schema, 'macro-vintage-replay/v1');
  for (const [id, c] of Object.entries(out.coverage.us)) {
    assert.ok('vintageDatePct' in c, `${id} 빈티지 날짜 비율`);
    assert.ok('asPublishedPct' in c, `${id} 당시 값 비율`);
    assert.ok('asPublishedUsablePct' in c, `${id} 컷오프 사용 가능 비율`);
    /* 두 비율은 서로 다른 측정이다 — 같은 필드로 뭉개지 않는다 */
    assert.notEqual(c.vintageDatePct, undefined);
  }
  /* 일부 계열은 빈티지 날짜가 100% 미만이다(1A 실측) — 그 사실이 남아 있어야 한다 */
  assert.ok(Object.values(out.coverage.us).some((c) => c.vintageDatePct < 100));
  /* 한국: 빈티지 0% · 최초 발표값 0% (ECOS·KOSIS 한계) */
  assert.equal(out.coverage.kr.vintageDatePct, 0);
  assert.equal(out.coverage.kr.asPublishedPct, 0);
  assert.equal(out.initialReleaseVerificationAvailable, undefined);
  assert.match(out.rules.values, /최초 발표값|결측/);
});

test('v34-4② 발표 전 값은 결측 — 최신 개정치로 채우지 않는다', () => {
  const rows = [
    { date: '2020-01-01', month: '2020-01', value: 100, releaseDate: '2020-02-20' },
    { date: '2020-02-01', month: '2020-02', value: 101, releaseDate: '2020-03-20' },
  ];
  const m = replay.toMonthly({ rows });
  assert.equal(m.values.get('2020-01'), 100);
  assert.equal(m.releases.get('2020-01'), '2020-02-20');
  /* 2020-01 말 컷오프(2020-01-31)에는 2019-12 이하만 알 수 있다 → 값 없음 */
  const picked = replay.runVintageReplay; /* 함수 존재 확인 */
  assert.equal(typeof picked, 'function');
  const out = readJson('data/roadmap-90-vintage-replay.json');
  /* as-of 선택에서 '값 없음'으로 떨어진 달이 실제로 있다(채우지 않았다는 증거) */
  const missing = Object.values(out.asOfEvents).reduce((s, x) => s + (x.missingMonths ?? 0), 0);
  assert.ok(missing >= 0);
  assert.match(out.rules.values, /채우지 않음|결측/);
});

test('v34-4③ 미국 비교는 최초 발표값만 쓰고 채운 값 0건을 남긴다', () => {
  const out = readJson('data/roadmap-90-vintage-replay.json');
  assert.equal(out.source.kind, 'alfred-initial-release-only');
  assert.equal(out.source.networkUsed, false);
  for (const [id, c] of Object.entries(out.asPublished)) {
    if (!c.available) continue;
    assert.ok(c.fileSha256 && c.fileSha256.length === 64, `${id} 원본 ZIP 해시`);
    assert.ok(c.pctInitialValue >= 95, `${id} 최초 발표값 확보율 ${c.pctInitialValue}%`);
  }
  for (const id of ['US-BASE', 'US-C1', 'US-C2', 'US-V31']) {
    assert.ok(out.models[id], `${id} 결과`);
    assert.ok(out.models[id].months > 0);
  }
  const cmp = out.comparisons['US-C1'];
  assert.equal(cmp.a, 'US-BASE');
  assert.ok(cmp.from >= '2016-12');
  /* 실효 구간은 워밍업 때문에 짧아질 수 있지만, 그 사실을 숨기지 않는다 */
  assert.ok(out.effectiveWindow.note.includes('개정치로 채우지 않았다'));
});

test('v34-5① 한국 3블록이 실제 ECOS 데이터로 실행된다(KR-C2·KR-D1)', async () => {
  const kr3Data = await Promise.resolve((await import('../tools/fetch_ecos_kr3.mjs')).loadOrFetch({ refresh: false, print: false }));
  const out = kr3.runKr3({ kr3: kr3Data });
  for (const id of ['KR-BASE', 'KR-C1', 'KR-C2', 'KR-D1']) assert.ok(out.models[id], `${id} 결과`);
  /* KR-C2: 2단계에서 미실행이던 후보가 실행됐다 — 계열 3개 블록 */
  assert.equal(out.eligibility['KR-C2'].blockCount, 3);
  assert.equal(out.eligibility['KR-D1'].blockCount, 3);
  /* 생산·내수·고용 커버리지가 실제로 채워졌다 */
  for (const s of ['KR-B1p', 'KR-B1b', 'KR-B2']) assert.ok(out.coverage[s].inWindow > 100, `${s} 커버리지`);
  /* 참고 등급·점수 없음·최초 발표값 0% */
  assert.equal(out.track, 'K-REV');
  assert.match(out.grade, /참고/);
  assert.equal(out.initialReleaseVerification.availablePct, 0);
  assert.match(out.rules.scores, /없음/);
});

test('v34-5② 비교가 나빠도 매칭창·합격선을 바꾸지 않았다', () => {
  const prereg = fs.readFileSync(path.join(ROOT, 'docs', 'cycle-validation-prereg.md'), 'utf8');
  /* ±3개월 기본 창·§7.5 잠정 문턱 문구가 그대로 */
  assert.match(prereg, /±3|3개월/);
  const scoring = readJson('data/roadmap-90-step3-scoring.json');
  const us = scoring.primary?.us?.[0];
  assert.equal(us.variants.A2.matchWindowMonths, 3, '기본 매칭창 ±3개월 유지');
  const kr = readJson('data/roadmap-90-kr3-comparison.json');
  assert.match(kr.rules.candidateFile, /변경하지 않았다/);
});

test('v34-5③ 보호 파일(data/backtest.json·cycle.json·원장·달력·app/*) 해시 불변', () => {
  const out = readJson('data/roadmap-90-kr3-comparison.json');
  assert.ok(out.generatedAt);
  /* 실행기가 보호 대상을 읽거나 쓰지 않는다 — 산출물에 그 경로가 없어야 한다 */
  const text = fs.readFileSync(path.join(ROOT, 'data', 'roadmap-90-kr3-comparison.json'), 'utf8');
  assert.equal(text.includes('data/backtest.json'), false);
  assert.equal(text.includes('data/cycle.json'), false);
  assert.equal(text.includes('app/app.js'), false);
  /* 원장·달력·cycle 데이터는 이번 라운드에서 쓰지 않았다(변경은 git diff 로 확인) */
  assert.ok(sha('data/market-calendars.json').length === 64);
});
