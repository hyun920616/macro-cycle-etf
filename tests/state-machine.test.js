/**
 * 3) 상태전이 엔진 테스트 — HOLD/WATCH/CONFIRM/IMPLEMENT, 데이터 잠금, Stop List
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { decideStage, executionTargets, agreement, regimeFromAxes } from '../engine/state-machine.js';

const dqOk = { quality: 'HIGH', locked: false };
const dqLow = { quality: 'LOW', locked: true };
const stopNone = { buyLocked: false, headline: 'Stop List 해당 없음' };

const axesUp = {
  growth: { available: true, score: 70, level: 80, momentum: 40 },
  employment: { available: true, score: 40, level: 30 },
  credit: { available: true, score: 30, level: 20 },
  profit: { available: false, score: null },
};
const axesMixed = {
  growth: { available: true, score: 5, level: 55, momentum: -40 },
  employment: { available: true, score: -30, level: -10 },
  credit: { available: true, score: -25, level: -20 },
  profit: { available: false, score: null },
};

const nowSummer = { regime: { key: 'summer', label: '여름(확장)' }, second: { key: 'autumn' }, gapPoints: 52, legacyTransition: '현재 국면 우세' };
const nowAutumn = { regime: { key: 'autumn', label: '가을(둔화)' }, second: { key: 'summer' }, gapPoints: 20, legacyTransition: '현재 국면 우세' };

const priorHoldSummer = { stage: 'HOLD', regime: '여름(확장)', second: '가을(둔화)' };
const priorWatchSummer = { stage: 'WATCH', regime: '여름(확장)', second: '가을(둔화)' };
const priorConfirmSummer = { stage: 'CONFIRM', regime: '여름(확장)', second: '가을(둔화)' };
const priorImplementSummer = { stage: 'IMPLEMENT', regime: '여름(확장)', second: '가을(둔화)' };

test('전환 신호가 없으면 HOLD', () => {
  const d = decideStage({ now: nowSummer, prior: priorHoldSummer, dataQuality: dqOk, agreement: agreement(axesUp), stopList: stopNone });
  assert.equal(d.stage, 'HOLD');
  assert.equal(d.basis, 'NO_SIGNAL');
  assert.equal(d.transition, false);
});

test('국면이 지난달과 다르면 WATCH (새 전환 신호)', () => {
  const d = decideStage({ now: nowAutumn, prior: priorHoldSummer, dataQuality: dqOk, agreement: agreement(axesMixed), stopList: stopNone });
  assert.equal(d.stage, 'WATCH');
  assert.equal(d.basis, 'NEW_SIGNAL');
  assert.equal(d.regimeChanged, true);
  assert.ok(d.reasons.some((r) => r.includes('지난달')));
});

test('WATCH 다음 달 같은 국면이 이어지면 CONFIRM(차이의 40%)', () => {
  const d = decideStage({ now: nowAutumn, prior: priorWatchSummer, dataQuality: dqOk, agreement: agreement(axesMixed), stopList: stopNone });
  assert.equal(d.stage, 'CONFIRM');
  assert.equal(d.persistence, 2);
});

test('WATCH 라도 지난달 2위 국면으로 넘어가는 중이면 CONFIRM (엑셀 B9 규칙)', () => {
  const prior = { stage: 'WATCH', regime: '여름(확장)', second: '가을(둔화)' };
  const now = { regime: { key: 'autumn', label: '가을(둔화)' }, second: { key: 'summer' }, gapPoints: 20, legacyTransition: '현재 국면 우세' };
  const d = decideStage({ now, prior, dataQuality: dqOk, agreement: agreement(axesMixed), stopList: stopNone });
  assert.equal(d.stage, 'CONFIRM');
});

test('CONFIRM·IMPLEMENT 는 국면이 유지되면 IMPLEMENT', () => {
  for (const prior of [priorConfirmSummer, priorImplementSummer]) {
    const d = decideStage({ now: nowSummer, prior, dataQuality: dqOk, agreement: agreement(axesUp), stopList: stopNone });
    assert.equal(d.stage, 'IMPLEMENT');
  }
});

test('IMPLEMENT 중에 국면이 바뀌면 WATCH 로 되돌린다', () => {
  const d = decideStage({ now: nowAutumn, prior: priorImplementSummer, dataQuality: dqOk, agreement: agreement(axesMixed), stopList: stopNone });
  assert.equal(d.stage, 'WATCH');
  assert.equal(d.basis, 'REVERSAL');
});

test('데이터 품질 LOW 는 다른 조건과 무관하게 WATCH 잠금', () => {
  const d = decideStage({ now: nowSummer, prior: priorImplementSummer, dataQuality: dqLow, agreement: agreement(axesUp), stopList: stopNone });
  assert.equal(d.stage, 'WATCH');
  assert.equal(d.basis, 'DATA_LOCK');
  assert.equal(d.lockedByDataQuality, true);
});

test('데이터 LOW 에서는 수동 예외단계도 적용되지 않고 경고를 남긴다', () => {
  const d = decideStage({
    now: nowSummer,
    prior: priorHoldSummer,
    dataQuality: dqLow,
    agreement: agreement(axesUp),
    stopList: stopNone,
    manualStage: { stage: 'IMPLEMENT', reason: '시장 판단', expiresAt: '2026-12-31' },
  });
  assert.equal(d.stage, 'WATCH');
  assert.equal(d.manualApplied, false);
  assert.ok(d.flags.some((f) => f.code === 'MANUAL_BLOCKED'));
});

test('수동 예외단계는 만료일이 없으면 경고한다', () => {
  const d = decideStage({
    now: nowSummer,
    prior: priorHoldSummer,
    dataQuality: dqOk,
    agreement: agreement(axesUp),
    stopList: stopNone,
    manualStage: { stage: 'CONFIRM', reason: '분할매수 시작' },
  });
  assert.equal(d.stage, 'CONFIRM');
  assert.equal(d.manualApplied, true);
  assert.ok(d.flags.some((f) => f.code === 'NO_EXPIRY'));
});

test('1·2위 격차가 기준(15점) 미만이면 전환 신호로 본다', () => {
  const now = { ...nowSummer, gapPoints: 12 };
  const d = decideStage({ now, prior: priorHoldSummer, dataQuality: dqOk, agreement: agreement(axesUp), stopList: stopNone });
  assert.equal(d.transition, true);
  assert.equal(d.stage, 'WATCH');
});

test('엑셀 "전환 감시" 표시는 단계가 아니라 경고로만 남긴다(국면·격차가 기준)', () => {
  const now = { ...nowSummer, legacyTransition: '전환 감시' };
  const d = decideStage({ now, prior: priorHoldSummer, dataQuality: dqOk, agreement: agreement(axesUp), stopList: stopNone });
  assert.equal(d.transition, false);
  assert.equal(d.stage, 'HOLD');
  assert.ok(d.flags.some((f) => f.code === 'TRANSITION_WATCH'));
});

test('축 동방향이 부족하면 조건부 경고를 남긴다(확정 아님)', () => {
  const mixed = {
    growth: { available: true, score: 40 },
    employment: { available: true, score: -40 },
    credit: { available: false, score: null },
    profit: { available: false, score: null },
  };
  const d = decideStage({ now: nowSummer, prior: priorHoldSummer, dataQuality: dqOk, agreement: agreement(mixed), stopList: stopNone });
  assert.ok(d.flags.some((f) => f.code === 'WEAK_AGREEMENT'));
});

test('Stop List 에 걸리면 매수 잠금, 단계는 유지', () => {
  const d = decideStage({
    now: nowSummer,
    prior: priorImplementSummer,
    dataQuality: dqOk,
    agreement: agreement(axesUp),
    stopList: { buyLocked: true, headline: 'Stop List 1개 해당' },
  });
  assert.equal(d.stage, 'IMPLEMENT');
  assert.equal(d.buyLocked, true);
  assert.ok(d.flags.some((f) => f.code === 'STOPLIST_LOCK'));
});

test('대피 플레이북: 매도만 허용, 하루 한도 표시', () => {
  const d = decideStage({
    now: nowAutumn,
    prior: priorHoldSummer,
    dataQuality: dqOk,
    agreement: agreement(axesMixed),
    stopList: stopNone,
    evacuation: { active: true, reason: '신용경색', expiresAt: '2026-12-20', dailyFraction: 0.25 },
  });
  assert.equal(d.buyLocked, true);
  assert.ok(d.flags.some((f) => f.code === 'EVACUATION' && f.text.includes('25%')));
});

test('실행목표: WATCH 는 현재비중 고정, CONFIRM 은 40%, IMPLEMENT 는 목표까지', () => {
  const rows = [
    { etf: 'A', currentPct: 10, finalPct: 20, role: 'CYCLE' },
    { etf: 'P', currentPct: 90, finalPct: 80, role: 'DEFENSE' },
  ];
  const frozen = executionTargets({ stage: 'WATCH', rows, cashParkKey: 'P' });
  assert.equal(frozen[0].execPct, 10);
  assert.equal(frozen[0].mode, 'frozen');
  const confirm = executionTargets({ stage: 'CONFIRM', rows, cashParkKey: 'P' });
  assert.equal(confirm[0].execPct, 14);
  assert.equal(confirm[0].mode, 'confirm40');
  const full = executionTargets({ stage: 'IMPLEMENT', rows, cashParkKey: 'P' });
  assert.equal(full[0].execPct, 20);
});

test('실행목표: 매수 잠금이면 증가만 막고 축소는 그대로', () => {
  const rows = [
    { etf: 'A', currentPct: 10, finalPct: 20, role: 'CYCLE' },
    { etf: 'B', currentPct: 30, finalPct: 20, role: 'CYCLE' },
  ];
  const out = executionTargets({ stage: 'IMPLEMENT', rows, buyLocked: true, cashParkKey: 'P' });
  assert.equal(out[0].execPct, 10);
  assert.equal(out[0].mode, 'buy_locked');
  assert.equal(out[1].execPct, 20); // 축소는 허용
});

test('실행목표: 대피 모드에서는 현금성 대기만 늘어난다', () => {
  const rows = [
    { etf: 'A', currentPct: 10, finalPct: 20, role: 'CYCLE' },
    { etf: 'P', currentPct: 90, finalPct: 80, role: 'DEFENSE' },
  ];
  const out = executionTargets({ stage: 'HOLD', rows, evacuation: { active: true }, cashParkKey: 'P' });
  assert.equal(out[0].execPct, 10); // 주식은 늘리지 않는다
  assert.equal(out[0].mode, 'evacuation');
  assert.equal(out[1].execPct, 80); // 현금성은 목표대로
});

test('국면 판정 2×2: 성장 레벨 × 방향', () => {
  const high = { growth: { available: true, score: 60, level: 70, momentum: 20 }, employment: { available: true, score: 30 }, credit: { available: true, score: 20 }, profit: { available: false } };
  assert.equal(regimeFromAxes({ axes: high, legacyTop: { key: 'summer', label: '여름(확장)' } }).key, 'summer');
  const lowUp = { ...high, growth: { available: true, score: 20, level: -30, momentum: 50 } };
  assert.equal(regimeFromAxes({ axes: lowUp, legacyTop: { key: 'summer', label: '여름(확장)' } }).key, 'spring');
  const highDown = { growth: { available: true, score: -20, level: 40, momentum: -60 }, employment: { available: true, score: -30 }, credit: { available: true, score: -20 }, profit: { available: false } };
  assert.equal(regimeFromAxes({ axes: highDown, legacyTop: { key: 'summer', label: '여름(확장)' } }).key, 'autumn');
  const lowDown = { growth: { available: true, score: -50, level: -40, momentum: -50 }, employment: { available: true, score: -30 }, credit: { available: true, score: -20 }, profit: { available: false } };
  assert.equal(regimeFromAxes({ axes: lowDown, legacyTop: { key: 'summer', label: '여름(확장)' } }).key, 'winter');
});

test('성장축을 못 쓰면 엑셀 가중합 1위로 대체하고 그 사실을 남긴다', () => {
  const r = regimeFromAxes({ axes: { growth: { available: false } }, legacyTop: { key: 'autumn', label: '가을(둔화)' } });
  assert.equal(r.key, 'autumn');
  assert.equal(r.basis, 'legacy-fallback');
});
