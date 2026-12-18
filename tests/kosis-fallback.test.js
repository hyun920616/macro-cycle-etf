/**
 * tests/kosis-fallback.test.js — KOSIS 근원 CPI 연결 실패 시 한국 축 폴백 (2026-12-18 B안)
 *
 * 2026-12-18 아침 러너에서 kosis.kr:443 이 TCP 타임아웃(curl 28)으로 막혀, 근원 CPI 가 빠진 cycle.json 이
 * 만들어지고 그걸 검사하는 #76·#360·#412 가 실패해 미국 축·시세 갱신까지 커밋되지 않았다.
 * 폴백은 "값을 지어내지 않고, 새로 확정하지도 않고, 직전 커밋된 한국 축만 유지"해야 한다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { kosisFallbackKr, FALLBACK_NOTE } from '../tools/lib/kosis-fallback.mjs';

const prevSample = () => ({
  meta: {
    krSource: {
      stats: [{ name: '한국은행 ECOS 901Y067/I16E', desc: '경기선행지수' }],
      live: true,
    },
  },
  kr: {
    current: { asOf: '2026-10', label: '여름', season: 'summer', g: 2.653, i: 0.953, parts: { pi3: 3.24 } },
    rows: [{ m: '2026-10', g: 2.653, i: 0.953 }],
    latest: { leading: { m: '2026-10', v: 103.7 } },
    reference: { asOf: '2026-10' },
    inflation: { core: { available: true, last: { m: '2026-10' } }, usableForConfirm: true, computedThisBuild: true, fallbackBlocked: false },
  },
});

test('KOSIS 장애 폴백 — 직전 한국 축(값·행·기준월)을 그대로 쓰고 값을 새로 만들지 않는다', () => {
  const prev = prevSample();
  const fb = kosisFallbackKr(prev);
  assert.ok(fb, '직전 값이 있으면 폴백한다');
  assert.equal(fb.current, prev.kr.current, '현재 판정은 직전 객체 그대로(재계산 없음)');
  assert.equal(fb.rows, prev.kr.rows, '월별 행도 그대로');
  assert.equal(fb.latest, prev.kr.latest, '원자료 요약도 그대로');
  assert.equal(fb.reference, prev.kr.reference, '참고 지표도 그대로');
  assert.equal(fb.inflation.core, prev.kr.inflation.core, '근원 CPI 값은 직전 것 그대로(헤드라인 대체 없음)');
});

test('KOSIS 장애 폴백 — 새 확정 없음·사유를 남긴다(krSource.live=false, computedThisBuild=false)', () => {
  const prev = prevSample();
  const fb = kosisFallbackKr(prev);
  assert.equal(fb.source.live, false, '이번 빌드 수집은 실패로 기록');
  assert.equal(fb.source.kosisLive, false, 'KOSIS 만 실패한 사실을 따로 남긴다');
  assert.equal(fb.source.note, FALLBACK_NOTE);
  assert.match(fb.source.note, /직전 data\/cycle\.json/);
  assert.match(fb.source.note, /새 국면을 확정하지 않는다/);
  assert.equal(fb.inflation.computedThisBuild, false, '이번 빌드에서 계산하지 않았다');
  assert.deepEqual(fb.source.stats, prev.meta.krSource.stats, '직전 출처 목록은 유지');
  /* 직전 객체를 변형하지 않는다(원본 보존) */
  assert.equal(prev.kr.inflation.computedThisBuild, true);
});

test('KOSIS 장애 폴백 — 직전 한국 축이 없으면 폴백하지 않는다(빈 축으로 확정 금지)', () => {
  assert.equal(kosisFallbackKr(null), null);
  assert.equal(kosisFallbackKr({}), null);
  assert.equal(kosisFallbackKr({ kr: null }), null);
  assert.equal(kosisFallbackKr({ kr: { rows: [] } }), null);
  /* inflation 블록만 없는 직전 파일도 '확정 불가'로 표기해 유지한다 */
  const prev = prevSample();
  delete prev.kr.inflation;
  const fb = kosisFallbackKr(prev);
  assert.ok(fb);
  assert.equal(fb.inflation.usableForConfirm, false);
  assert.equal(fb.inflation.blockedReason, 'kosis_unreachable_prev_values_kept');
});
