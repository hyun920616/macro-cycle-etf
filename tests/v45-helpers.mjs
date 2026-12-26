/**
 * v45 3-2 테스트 공용 하네스 — app.js 의 마커 블록(순수 함수)을 그대로 떼어 검증한다(기존 strategy-presets.test.js 방식).
 * `.test.js` 가 아니므로 node --test 가 직접 실행하지 않는다.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { applyRiskyCap } from '../engine/filters.js';
import { enforceCycleCap } from '../engine/portfolio.js';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
export const readJSON = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

/** app/backtest-data.js 같은 `window.XXX = ...;` 번들을 브라우저처럼 읽는다. */
export function loadGlobal(file, name) {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(read(file), sandbox);
  return sandbox.window[name];
}

export function slice(src, a, b) {
  const i = src.indexOf(a);
  const j = src.indexOf(b, i);
  if (i < 0 || j < 0) throw new Error(`missing marker: ${a} / ${b}`);
  return src.slice(i + a.length, j);
}

/** STRATEGY-PRESET-CORE + V45-ACCRUAL-PLAN (presetRound 공유). */
export function loadAccrual(app) {
  const core = slice(app, '/* ---- STRATEGY-PRESET-CORE-START ---- */', '/* ---- STRATEGY-PRESET-CORE-END ---- */');
  const acc = slice(app, '/* ---- V45-ACCRUAL-PLAN-START ---- */', '/* ---- V45-ACCRUAL-PLAN-END ---- */');
  const f = new Function(
    'MCE',
    core +
      '\n' +
      acc +
      `
    return { PRESET_STRATEGY_META, PRESET_ACCOUNT_STRATEGY, PRESET_EQUITY_KEYS, PRESET_KOSPI_STOCK_KEYS, presetAccountStrategy,
      presetAccountBand, presetStaticMix, presetDef10Mix, presetLatestFilterCap, presetK75Core45Transform, presetComputeTargets,
      presetBuildOrderPlan, presetRuleText, buildAccrualPlan };`,
  );
  return f({ filters: { applyRiskyCap }, portfolio: { enforceCycleCap } });
}

export function loadBackup(app) {
  const code = slice(app, '/* ---- V45-BACKUP-CORE-START ---- */', '/* ---- V45-BACKUP-CORE-END ---- */');
  return new Function(
    code +
      `
    return { BACKUP_KIND, BACKUP_SCHEMA_VERSION, BACKUP_NOTE, BACKUP_ERR, BEHAVIOR_REASONS, BACKUP_STATE_FIELDS,
      BACKUP_WARN_PLAIN, BACKUP_KEEP_WHERE, BACKUP_RESTORE_NOTE, BACKUP_CHECKSUM_LIMIT,
      canonicalJson, backupSortDeep, sha256Hex, backupChecksum, isoLocalWithOffset, buildBackupEnvelope, backupFileName,
      parseBackupText, migrateBackup, verifyBackupChecksum, validateBackupPayload, diffBackupPayload, backupSignature,
      stateHasUserInput, computeBackupBanner, behaviorNormalize, behaviorRecord, behaviorSummary, applyBackupTransaction };`,
  )();
}

export function loadFreshGate(app) {
  const code = slice(app, '/* ---- V45-FRESH-GATE-START ---- */', '/* ---- V45-FRESH-GATE-END ---- */');
  return new Function(
    code +
      `
    return { FG_GRACE_MS, FG_WATCH_FACTOR, fgParts, fgZonedToUtc, fgCutoffUtc, fgExpectedSession, fgSessionsBetween, fgIsSession,
      fgCloseLocal, fgDaysBetween, fgMonthDiff, fgHolidaysBetween, evaluateFreshGate };`,
  )();
}

export function loadExposure(app) {
  const code = slice(app, '/* ---- V45-EXPOSURE-START ---- */', '/* ---- V45-EXPOSURE-END ---- */');
  return new Function(code + `\nreturn { exposurePickFactor, computeExposure, EXPOSURE_PICK_FACTOR };`)();
}

export const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
