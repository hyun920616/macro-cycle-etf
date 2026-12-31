/**
 * tools/lib/step3-labels.mjs — 로드맵 90 3단계: 공식 사후 라벨(정점·저점) 레지스트리 로더
 *
 * 원칙
 *  - 라벨은 **사후 정답**이다. 판정 입력으로 쓰지 않는다(docs/cycle-validation-prereg.md §6.1).
 *  - data/cycle-labels.json 에는 실제 출처에서 확인한 날짜만 들어 있다. 이 모듈은 그 값을 읽어
 *    '사건(peak/trough)' 목록으로 펴고, 창 안에서 **검증 가능한** 전환만 골라낸다.
 *  - 잠정/미확정 라벨을 숨기지 않는다: 각 사건에 status(confirmed/provisional/not_set)를 달아 넘긴다.
 *  - 날짜를 만들지 않는다: 월 단위 값만 다루고, 일(day)을 추정하지 않는다.
 *
 * 하지 않는 것: 파일 쓰기, 네트워크, 모델 계산.
 */
import fs from 'node:fs';
import path from 'node:path';
import { monthIndexOf as monthIndex } from '../../engine/cycle.js';

export const LABELS_REL_PATH = 'data/cycle-labels.json';

export function loadLabels(root) {
  const labels = JSON.parse(fs.readFileSync(path.join(root, LABELS_REL_PATH), 'utf8'));
  if (labels.schema !== 'macro-cycle-labels/v1') throw new Error(`라벨 파일 스키마가 다르다: ${labels.schema}`);
  return labels;
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const isMonth = (v) => typeof v === 'string' && MONTH_RE.test(v);
const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/**
 * 레지스트리 무결성 검사 — 형식·출처·상태 표기.
 *  findings: [{code, severity, message}] (code 는 테스트가 그대로 본다)
 *   - LABEL_BAD_MONTH       : 월 형식 오류
 *   - LABEL_BAD_DAY         : 발표일 형식 오류
 *   - LABEL_NO_SOURCE       : 출처 URL 없음
 *   - LABEL_STATUS_MISMATCH : status 목록과 실제 사건이 어긋남
 *   - LABEL_UNSORTED        : 전환점이 시간 순이 아님
 *   - LABEL_INVENTED_PENDING: 미설정(pending) 항목에 날짜를 넣음
 */
export function validateLabels(labels) {
  const findings = [];
  const push = (code, severity, message) => findings.push({ code, severity, message });

  for (const country of ['us', 'kr']) {
    const c = labels[country];
    if (!c) {
      push('LABEL_NO_COUNTRY', 'error', `${country} 섹션이 없다`);
      continue;
    }
    if (!Array.isArray(c.sources) || c.sources.length === 0) push('LABEL_NO_SOURCE', 'error', `${country}: 출처가 없다`);
    for (const s of c.sources || []) {
      if (!s.url || !/^https?:\/\//.test(s.url)) push('LABEL_NO_SOURCE', 'error', `${country}/${s.id}: 출처 URL 형식 오류`);
      if (!isDay(s.accessed)) push('LABEL_BAD_DAY', 'error', `${country}/${s.id}: 접근일 형식 오류`);
    }
  }

  /* 미국: 정점·저점 쌍, 시간 순, 발표일 형식 */
  let prev = null;
  for (const tp of labels.us?.turningPoints || []) {
    for (const k of ['peak', 'trough']) {
      if (!isMonth(tp[k])) push('LABEL_BAD_MONTH', 'error', `us.${k} 월 형식 오류: ${tp[k]}`);
      const mi = monthIndex(tp[k]);
      if (prev != null && mi != null && mi <= prev) push('LABEL_UNSORTED', 'error', `us 전환점이 시간 순이 아니다: ${tp[k]}`);
      if (mi != null) prev = mi;
    }
    for (const k of ['peakAnnounced', 'troughAnnounced']) {
      if (tp[k] != null && !isDay(tp[k])) push('LABEL_BAD_DAY', 'error', `us.${k} 발표일 형식 오류: ${tp[k]}`);
    }
  }

  /* 한국: 순환기 사슬(저점 → 정점 → 다음 저점)이 이어지는지 */
  const cycles = labels.kr?.cycles || [];
  for (let i = 0; i < cycles.length; i += 1) {
    const cy = cycles[i];
    for (const k of ['trough', 'peak', 'troughEnd']) {
      if (cy[k] != null && !isMonth(cy[k])) push('LABEL_BAD_MONTH', 'error', `kr.cycle${cy.cycle}.${k} 월 형식 오류: ${cy[k]}`);
    }
    if (i > 0) {
      const prevCy = cycles[i - 1];
      if (prevCy.troughEnd !== cy.trough) {
        push('LABEL_CHAIN_BROKEN', 'error', `kr 순환기 사슬 끊김: 제${prevCy.cycle}순환기 저점 ${prevCy.troughEnd} ≠ 제${cy.cycle}순환기 시작 ${cy.trough}`);
      }
    }
    if (cy.trough && cy.peak && monthIndex(cy.peak) <= monthIndex(cy.trough)) push('LABEL_UNSORTED', 'error', `kr.cycle${cy.cycle}: 정점이 저점보다 앞`);
    if (cy.peak && cy.troughEnd && monthIndex(cy.troughEnd) <= monthIndex(cy.peak)) push('LABEL_UNSORTED', 'error', `kr.cycle${cy.cycle}: 다음 저점이 정점보다 앞`);
  }

  /* 상태 목록 ↔ 실제 사건 일치 */
  for (const [country, evs] of Object.entries({ us: labelEvents(labels, { country: 'US' }), kr: labelEvents(labels, { country: 'KR' }) })) {
    const declared = labels[country]?.status;
    if (!declared) continue;
    const confirmed = new Set(declared.confirmed || []);
    const provisional = new Set(declared.provisional || []);
    for (const ev of evs) {
      if (ev.status === 'confirmed' && !confirmed.has(ev.month)) push('LABEL_STATUS_MISMATCH', 'error', `${country}: ${ev.month} 가 확정 목록에 없다`);
      if (ev.status === 'provisional' && !provisional.has(ev.month)) push('LABEL_STATUS_MISMATCH', 'error', `${country}: ${ev.month} 가 잠정 목록에 없다`);
      if (ev.status === 'confirmed' && provisional.has(ev.month)) push('LABEL_STATUS_MISMATCH', 'error', `${country}: ${ev.month} 가 확정·잠정 양쪽에 있다`);
    }
  }

  /* 미설정 항목에 날짜를 넣지 않았는지 + 진행 중 순환기(openCycle)가 마지막 순환기와 같은지 */
  const open = labels.kr?.openCycle;
  if (open && open.peakStatus === 'not_set' && open.peak != null) push('LABEL_INVENTED_PENDING', 'error', 'kr.openCycle.peak 가 미설정인데 날짜가 있다');
  if (open && open.troughEndStatus === 'not_set' && open.troughEnd != null) push('LABEL_INVENTED_PENDING', 'error', 'kr.openCycle.troughEnd 가 미설정인데 날짜가 있다');
  if (open) {
    const lastCycle = cycles[cycles.length - 1];
    if (lastCycle) {
      const expect = { cycle: lastCycle.cycle, trough: lastCycle.trough ?? null, peak: lastCycle.peak ?? null, troughEnd: lastCycle.troughEnd ?? null };
      for (const k of ['cycle', 'trough', 'peak', 'troughEnd']) {
        if ((open[k] ?? null) !== expect[k]) push('LABEL_STATUS_MISMATCH', 'error', `kr.openCycle.${k}=${open[k] ?? null} 가 마지막 순환기(제${lastCycle.cycle})의 ${k}=${expect[k]} 와 다르다`);
      }
      if (lastCycle.status) {
        if ((open.status?.trough ?? null) !== (lastCycle.status.trough ?? null)) push('LABEL_STATUS_MISMATCH', 'error', 'kr.openCycle.status.trough 가 마지막 순환기의 trough 상태와 다르다');
        if ((open.status?.peak ?? null) !== (lastCycle.status.peak ?? null)) push('LABEL_STATUS_MISMATCH', 'error', 'kr.openCycle.status.peak 가 마지막 순환기의 peak 상태와 다르다');
        if ((open.status?.troughEnd ?? null) !== (lastCycle.status.troughEnd ?? null)) push('LABEL_STATUS_MISMATCH', 'error', 'kr.openCycle.status.troughEnd 가 마지막 순환기의 troughEnd 상태와 다르다');
      }
    }
  }
  if (labels.us?.pending && labels.us.pending.month) push('LABEL_INVENTED_PENDING', 'warn', 'us.pending 에 날짜가 있다 — 확인 필요');

  return findings;
}

/**
 * 라벨 → 사건 목록.
 *  peak  = 정점 → 경기 하강 전환(downturn)의 공식 시점
 *  trough= 저점 → 경기 상승 전환(upturn)의 공식 시점
 *  중복 월(한 순환기의 끝 저점 = 다음 순환기의 시작 저점)은 1건으로 합친다.
 */
export function labelEvents(labels, { country }) {
  const out = [];
  if (country === 'US') {
    labels.us?.turningPoints?.forEach((tp, i) => {
      out.push({ country: 'US', type: 'peak', dir: 'down', month: tp.peak, status: 'confirmed', announced: tp.peakAnnounced ?? null, cycle: i + 1 });
      out.push({ country: 'US', type: 'trough', dir: 'up', month: tp.trough, status: 'confirmed', announced: tp.troughAnnounced ?? null, cycle: i + 1 });
    });
    return dedupeByMonth(out);
  }
  if (country === 'KR') {
    const cycles = labels.kr?.cycles || [];
    for (const cy of cycles) {
      const st = cy.status || {};
      if (cy.peak) out.push({ country: 'KR', type: 'peak', dir: 'down', month: cy.peak, status: st.peak ?? 'confirmed', announced: null, cycle: cy.cycle });
      if (cy.troughEnd) out.push({ country: 'KR', type: 'trough', dir: 'up', month: cy.troughEnd, status: st.troughEnd ?? 'confirmed', announced: null, cycle: cy.cycle });
    }
    return dedupeByMonth(out);
  }
  throw new Error(`알 수 없는 국가: ${country}`);
}

function dedupeByMonth(events) {
  const map = new Map();
  for (const ev of events) {
    const key = `${ev.month}|${ev.type}`;
    if (!map.has(key)) map.set(key, ev);
  }
  return [...map.values()].sort((a, b) => (monthIndex(a.month) - monthIndex(b.month)) || a.type.localeCompare(b.type));
}

/**
 * 창 안에서 '검증 가능한' 사건만 고른다.
 *  검증 가능 = 그 사건 월의 ±matchWindow 개월이 모두 평가 창 안에 있어, 이른 탐지·늦은 탐지 어느 쪽도
 *  창 밖으로 새지 않는 경우. (창 경계에서 걸린 사건을 성공/실패 어느 쪽으로도 세지 않는다.)
 */
export function labelsInWindow(events, { start, end, matchWindowMonths = 3 }) {
  const a = monthIndex(start);
  const b = monthIndex(end);
  const eligible = [];
  const excluded = [];
  for (const ev of events) {
    const mi = monthIndex(ev.month);
    if (mi == null) continue;
    if (mi - matchWindowMonths < a || mi + matchWindowMonths > b) {
      excluded.push({ ...ev, reason: mi - matchWindowMonths < a ? 'window_start_margin' : 'window_end_margin' });
      continue;
    }
    eligible.push(ev);
  }
  return { eligible, excluded };
}

/** 창 안의 순환기 수(서로 다른 순환기 2개 이상 판정용). */
export function cyclesInWindow(labels, { country, start, end }) {
  const a = monthIndex(start);
  const b = monthIndex(end);
  const within = (m) => monthIndex(m) >= a && monthIndex(m) <= b;
  const ids = new Set();
  if (country === 'US') {
    (labels.us?.turningPoints || []).forEach((tp, i) => {
      if (within(tp.peak) || within(tp.trough)) ids.add(i + 1);
    });
  } else {
    for (const cy of labels.kr?.cycles || []) {
      if (within(cy.trough) || (cy.peak && within(cy.peak)) || (cy.troughEnd && within(cy.troughEnd))) ids.add(cy.cycle);
    }
  }
  return [...ids].sort((x, y) => x - y);
}

export { monthIndex };
