/**
 * macro-cycle-pwa / engine/state-machine.js
 *
 * HOLD → WATCH → CONFIRM(차이의 40%) → IMPLEMENT.
 * 엑셀 V3_Control 의 상태 규칙을 뼈대로 두고, 6라운드 합의의
 * '3축 동방향 + 1·2위 격차 + 2개월 지속' 조건과 Stop List 안전장치를 얹었다.
 *
 * 입력은 전부 순수 값이다(현재 시각·네트워크 없음) → 테스트 가능.
 */
import { AXIS_RULES, EXEC_RULES, EVACUATION_RULES, CORE_DECISION_AXES } from './model.js';
import { axisDirections } from './scoring.js';

/**
 * 국면 판정: 성장 축의 '레벨'과 '방향(모멘텀)' 2×2 (매뉴얼 p.11).
 * growth 축을 쓸 수 없으면 엑셀 가중합 1위를 그대로 쓰고 그 사실을 표시한다.
 */
export function regimeFromAxes({ axes, legacyTop }) {
  const growth = axes?.growth;
  if (!growth || !growth.available) {
    return {
      key: legacyTop.key,
      label: legacyTop.label,
      basis: 'legacy-fallback',
      note: '성장 축을 계산할 수 없어 엑셀 가중합 1위 국면을 그대로 씁니다.',
    };
  }
  const directions = axisDirections(axes);
  const ups = Object.values(directions).filter((d) => d === 'up').length;
  const downs = Object.values(directions).filter((d) => d === 'down').length;
  const improving = ups >= downs;
  const levelHigh = growth.level >= 0;
  let key;
  if (levelHigh && improving) key = 'summer';
  else if (levelHigh && !improving) key = 'autumn';
  else if (!levelHigh && improving) key = 'spring';
  else key = 'winter';
  const label = { winter: '겨울(침체)', spring: '봄(회복)', summer: '여름(확장)', autumn: '가을(둔화)' }[key];
  return { key, label, basis: 'axes', levelHigh, improving, ups, downs, directions };
}

/** 같은 방향으로 움직이는 축 개수(|점수| ≥ minAbsSignal). */
export function agreement(axes) {
  const dirs = axisDirections(axes);
  const up = Object.entries(dirs).filter(([, d]) => d === 'up').map(([k]) => k);
  const down = Object.entries(dirs).filter(([, d]) => d === 'down').map(([k]) => k);
  const dominant = up.length >= down.length ? 'up' : 'down';
  const count = dominant === 'up' ? up.length : down.length;
  const availableAxes = Object.values(dirs).filter((d) => d !== 'none').length;
  /* 27라운드 A — '일치도(count/availableAxes)' 와 '데이터 충족률(핵심 3축 중 몇 축이 있는가)'을
   * 섬어 적기 위한 값. 이익(profit) 축은 23라운드에서 더한 보완축이라 분모에서 빼고 따로 적늁다.
   * (한국 계좌: 성장·고용만 있고 신용은 수동 스프레드가 없어 미연동 → 일치도 2/2축 · 충족률 2/3축) */
  const coreAxes = CORE_DECISION_AXES.length;
  const coreAvailable = CORE_DECISION_AXES.filter((a) => dirs[a] !== 'none').length;
  const profitAvailable = dirs.profit !== 'none';
  // 6라운드: 3축 동방향이 원칙. 단 축이 2개만 살아 있을 때는 그 2개 일치로 판정하고
  // '축 부족'은 경고로 따로 남긴다(없는 데이터로 3축을 만들지 않는다).
  const required = Math.min(AXIS_RULES.agreementMinAxes, availableAxes);
  const ok = availableAxes >= 2 && count >= required;
  return { count, dominant, up, down, dirs, availableAxes, required, ok, coreAxes, coreAvailable, profitAvailable };
}

/**
 * 실행단계 결정.
 * @param {object} p
 * @param {object} p.now            { regime, second, gapPoints, legacyTransition }
 * @param {object} p.prior          State_Log 이전월 스냅샷 { stage, regime, second, asOf, persistence }
 * @param {object} p.dataQuality    gates.dataQuality() 결과
 * @param {object} p.agreement      agreement() 결과
 * @param {object} p.stopList       evaluateStopList() 결과
 * @param {object} [p.manualStage]  사용자가 넣은 예외 단계 { stage, reason, expiresAt }
 * @param {object} [p.evacuation]   { active, reason, expiresAt, dailyFraction }
 */
export function decideStage({ now, prior, dataQuality, agreement: agr, stopList, manualStage, evacuation, rules = AXIS_RULES }) {
  const reasons = [];
  const flags = [];
  const priorStage = prior && prior.stage ? prior.stage : 'HOLD';
  const priorRegime = prior && prior.regime ? prior.regime : null;

  // 1) 전환 신호
  const regimeChanged = priorRegime !== null && now.regime.key !== regimeKey(priorRegime);
  const gapThin = now.gapPoints !== null && now.gapPoints < rules.minGapPoints;
  const weakAgreement = !agr.ok;
  const legacyWatch = now.legacyTransition === '전환 감시';
  const transition = regimeChanged || gapThin;

  if (regimeChanged) reasons.push(`국면이 지난달(${priorRegime})과 다릅니다 → 전환 의심`);
  if (gapThin) reasons.push(`1·2위 적합도 격차 ${fmt(now.gapPoints)}점 < ${rules.minGapPoints}점 기준 → 우위 약함`);
  if (legacyWatch) {
    flags.push({ code: 'TRANSITION_WATCH', text: '2위/1위 적합도 비율이 65% 이상입니다(엑셀 기준 \'전환 감시\'). 다음 국면 후보를 함께 보세요.' });
  }
  if (weakAgreement) {
    flags.push({
      code: 'WEAK_AGREEMENT',
      text: `같은 방향 축이 ${agr.count}개(가용 ${agr.availableAxes}개)로 3축 일치에 못 미칩니다. 확정이 아니라 조건부 WATCH로 봅니다.`,
    });
  }

  // 2) 같은 전환 신호가 지난달에도 있었는지(2개월 지속)
  //    엑셀 B9: 이전월 WATCH 이고 (주국면=이전 국면 또는 주국면=이전 2위국면) 이면 CONFIRM.
  const sameAsPriorRegime = priorRegime !== null && now.regime.label === priorRegime;
  const priorSecond = prior && prior.second ? prior.second : null;
  const matchesPriorSecond = priorSecond !== null && now.regime.label === priorSecond;
  const persistence = transition ? (priorStage === 'WATCH' && (sameAsPriorRegime || matchesPriorSecond) ? 2 : 1) : 0;
  const persisted = persistence >= rules.persistenceMonths;

  // 3) 단계 전이
  let stage;
  let basis;
  if (dataQuality.locked) {
    stage = 'WATCH';
    basis = 'DATA_LOCK';
    reasons.unshift('데이터 품질 LOW → 최종 실행단계 WATCH 잠금(엑셀 V3_Control B11 규칙)');
  } else if (priorStage === 'CONFIRM' || priorStage === 'IMPLEMENT') {
    if (!regimeChanged) {
      stage = 'IMPLEMENT';
      basis = 'UPTREND';
      reasons.push(`이전 단계 ${priorStage} + 국면 유지 → IMPLEMENT(목표까지 실행)`);
    } else {
      stage = 'WATCH';
      basis = 'REVERSAL';
      reasons.push('국면이 바뀌어 이전 단계를 이어가지 않고 WATCH로 되돌립니다.');
    }
  } else if (transition) {
    if (priorStage === 'WATCH' && persisted) {      stage = 'CONFIRM';
      basis = 'PERSISTED';
      reasons.push(`WATCH가 ${persistence}개월째 같은 신호 → CONFIRM(차이의 ${Math.round(EXEC_RULES.confirmRate * 100)}%만 실행)`);
    } else {
      stage = 'WATCH';
      basis = 'NEW_SIGNAL';
      reasons.push('전환 신호가 새로 생김 → WATCH(매매 보류·관찰)');
    }
  } else {
    stage = 'HOLD';
    basis = 'NO_SIGNAL';
    reasons.push('뚜렷한 전환 신호가 없음 → HOLD(밴드를 넘는 차이는 조정 가능)');
  }

  // 4) 수동 단계(예외) — LOW 잠금은 뚫지 못한다.
  let manualApplied = false;
  if (manualStage && manualStage.stage) {
    if (dataQuality.locked && manualStage.stage !== 'WATCH') {
      flags.push({
        code: 'MANUAL_BLOCKED',
        text: `수동 단계 ${manualStage.stage}는 적용하지 않았습니다. 데이터 품질 LOW에서는 WATCH 잠금이 우선합니다.`,
      });
    } else {
      stage = manualStage.stage;
      manualApplied = true;
      basis = 'MANUAL';
      reasons.push(`사용자 예외 단계 ${manualStage.stage} 적용(${manualStage.reason || '사유 미기재'}, 만료 ${manualStage.expiresAt || '미설정'})`);
      if (!manualStage.expiresAt) {
        flags.push({ code: 'NO_EXPIRY', text: '예외 단계에 만료일이 없습니다. 대체통제 원칙상 만료일을 정하세요.' });
      }
    }
  }

  // 5) Stop List / 대피 모드
  const buyLocked = Boolean(stopList?.buyLocked) || Boolean(evacuation?.active);
  if (stopList?.buyLocked) {
    flags.push({ code: 'STOPLIST_LOCK', text: stopList.headline });
  }
  if (evacuation?.active) {
    flags.push({
      code: 'EVACUATION',
      text: `대피 플레이북 가동: 매도는 ${EVACUATION_RULES.allowedTargets.includes('cashPark') ? '현금성 대기' : ''} 방향으로만, 하루 ${Math.round((evacuation.dailyFraction ?? EVACUATION_RULES.maxDailyFraction) * 100)}% 한도. 사유·만료일 기록 필요.`,
    });
  }

  return {
    stage,
    basis,
    reasons,
    flags,
    transition,
    regimeChanged,
    persistence,
    buyLocked,
    sellAllowed: true,
    manualApplied,
    priorStage,
    lockedByDataQuality: dataQuality.locked,
  };
}

function regimeKey(label) {
  const map = { '겨울(침체)': 'winter', '봄(회복)': 'spring', '여름(확장)': 'summer', '가을(둔화)': 'autumn' };
  return map[label] || label;
}

const fmt = (x) => (typeof x === 'number' ? x.toFixed(1) : String(x));

/**
 * 단계별 실행목표.
 *  HOLD / IMPLEMENT : Gate 목표까지
 *  CONFIRM          : 현재 + 40% × (Gate 목표 − 현재)
 *  WATCH            : 현재비중으로 잠금 (매수·매도 모두 보류)
 *  buyLocked        : 증가만 막고 축소는 허용
 *  evacuation       : 현금성 대기 방향 매도만 허용
 */
export function executionTargets({ stage, rows, buyLocked, evacuation, cashParkKey }) {
  const out = rows.map((r) => {
    const target = r.finalPct;
    let exec = target;
    let mode = 'full';
    if (stage === 'WATCH') {
      exec = r.currentPct;
      mode = 'frozen';
    } else if (stage === 'CONFIRM') {
      exec = r.currentPct + EXEC_RULES.confirmRate * (target - r.currentPct);
      mode = 'confirm40';
    }
    if (buyLocked && exec > r.currentPct) {
      exec = r.currentPct;
      mode = 'buy_locked';
    }
    if (evacuation?.active) {
      // 대피: 현금성 대기만 늘리고 나머지는 줄이기만 허용
      const isPark = r.etf === cashParkKey;
      if (!isPark && exec > r.currentPct) {
        exec = r.currentPct;
        mode = 'evacuation';
      }
    }
    return { ...r, execPct: exec, mode };
  });
  return out;
}
