/**
 * tools/lib/live-update-guard.mjs — 라이브 갱신 잠금 보완(39R 합의 A·B항 후속, 2026-12-17).
 *
 * f83e4c4 에서 "data/backtest.json 해시가 같거나 builtAt 이 더 새로우면 통과"로 완화한 잠금을
 * 아래 네 가지로 보완한다(합의 B①②③④⑤).
 *   ① 38R 핵심 판정 필드·원천 스냅숏은 `data/r38-kr-locked-fixture.json` 에 영구 SHA-256 잠금
 *      (`data/backtest.json` 전체 영구 고정은 하지 않는다).
 *   ② 라이브 갱신분 diff 로그 — `data/live-update-log.json` 에 변경 파일·전후 SHA-256·실행 주체·커밋 기록.
 *   ③ `builtAt` 단조 증가 검사(직전 승인 버전 대비, 엄격 >).
 *   ④ 지정 갱신 워크플로(`update-data`, `schedule`·`workflow_dispatch` 포함)에서만 라이브 해시 변경 허용.
 *
 * 이 모듈은 순수 검증 함수(테스트용)와 기록 함수(워크플로 실행용)를 함께 내보낸다.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

export const LIVE_LOG_REL = 'data/live-update-log.json';
export const LIVE_LOG_KIND = 'live-update-log';
export const DESIGNATED_WORKFLOW = 'update-data';
export const DESIGNATED_WORKFLOW_FILE = '.github/workflows/update-data.yml';
export const ALLOWED_EVENTS = ['schedule', 'workflow_dispatch'];
export const SNAPSHOT_FILE = 'data/backtest.json';

/** 지정 워크플로가 커밋하는 라이브 산출물 — diff 로그가 이 목록을 전부 훑는다. */
export const TRACKED_LIVE_FILES = [
  'data/backtest.json',
  'app/backtest-data.js',
  'app/engine.bundle.js',
  'app/fixtures.js',
  'data/cycle.json',
  'app/cycle-data.js',
  /* 2026-12-27 — 주문표 기준가·거래소 달력·한국 10지표도 화면에 그대로 쓰이는 라이브 산출물인데 이력에서 빠져 있었다. */
  'data/quotes.json',
  'app/quotes-data.js',
  'app/ref-data.js',
  'fixtures/macro-kr.json',
  /* 넣지 않는 것 — app/sla-data.js · data/update-runs.json · data/roadmap-90-p0-evidence.json 은
     이 로그 자체를 읽어 **나중에** 만들어진다. 넣으면 기록할 때마다 자기 해시가 바뀌는 순환이 된다. */
];

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

export function sha256File(file) {
  return sha256(fs.readFileSync(file));
}

export function readJsonFile(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function liveLogPath(root) {
  return path.join(root, LIVE_LOG_REL);
}

/** 지정 워크플로 밖의 라이브 해시 변경 시도. */
export class UnauthorizedLiveUpdateError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UnauthorizedLiveUpdateError';
  }
}

/**
 * 라이브 갱신 로그 구조·연쇄 검증.
 *  - 모든 항목이 지정 워크플로(update-data) + 허용 이벤트(schedule·workflow_dispatch) + 실행 주체·커밋을 갖는다.
 *  - seq 연속, 파일 해시 체인(before = 직전 after) 일치.
 *  - builtAt 이 기준선부터 항목마다 엄격히 증가(단조 증가)하고 before = 직전 after.
 */
export function validateLiveLog(log) {
  const errors = [];
  if (!log || typeof log !== 'object') return { ok: false, errors: ['live-update-log 없음/형식 오류'], entries: 0 };
  if (log.kind !== LIVE_LOG_KIND) errors.push(`kind 가 ${LIVE_LOG_KIND} 가 아니다: ${log.kind}`);
  if (log.designatedWorkflow !== DESIGNATED_WORKFLOW) errors.push(`designatedWorkflow 가 ${DESIGNATED_WORKFLOW} 가 아니다: ${log.designatedWorkflow}`);
  const allowed = Array.isArray(log.allowedEvents) ? log.allowedEvents : [];
  if (!ALLOWED_EVENTS.every((e) => allowed.includes(e))) errors.push(`allowedEvents 에 ${ALLOWED_EVENTS.join('·')} 가 있어야 한다`);
  for (const e of allowed) if (!ALLOWED_EVENTS.includes(e)) errors.push(`허용되지 않은 이벤트가 allowedEvents 에 있다: ${e}`);
  const base = log.baseline;
  if (!base || !base.sha256 || !base.builtAt) errors.push('baseline(기록 스냅숏 해시·builtAt)이 없다');
  const entries = Array.isArray(log.entries) ? log.entries : [];
  if (!Array.isArray(log.entries)) errors.push('entries 배열이 없다');

  let prevSha = base?.sha256 ?? null;
  let prevBuiltAt = base?.builtAt ? Date.parse(base.builtAt) : NaN;
  entries.forEach((e, i) => {
    const tag = `entry[${i}]`;
    if (e.seq !== i) errors.push(`${tag}: seq 불연속(${e.seq} ≠ ${i})`);
    if (e.workflow !== DESIGNATED_WORKFLOW) errors.push(`${tag}: 지정 갱신 워크플로(${DESIGNATED_WORKFLOW})가 아니다 — ${e.workflow}`);
    if (!ALLOWED_EVENTS.includes(e.event)) errors.push(`${tag}: 허용되지 않은 이벤트(${e.event}) — ${ALLOWED_EVENTS.join('·')} 만`);
    if (!e.executor || typeof e.executor !== 'string') errors.push(`${tag}: 실행 주체(executor) 없음`);
    if (!e.commit || !/^[0-9a-f]{7,40}$/i.test(String(e.commit))) errors.push(`${tag}: 커밋 없음/형식 오류`);
    if (!Array.isArray(e.files) || e.files.length === 0) errors.push(`${tag}: files(전후 해시) 없음`);
    const bt = Array.isArray(e.files) ? e.files.find((f) => f.file === SNAPSHOT_FILE) : null;
    if (!bt) {
      errors.push(`${tag}: ${SNAPSHOT_FILE} 항목 없음`);
      return;
    }
    if (bt.sha256Before !== prevSha) errors.push(`${tag}: 해시 체인 불일치(before ${String(bt.sha256Before).slice(0, 8)}… ≠ 직전 ${String(prevSha).slice(0, 8)}…)`);
    if (!bt.sha256After || bt.sha256After === bt.sha256Before) errors.push(`${tag}: ${SNAPSHOT_FILE} after 해시가 바뀌지 않았다`);
    const beforeMs = Date.parse(e.builtAtBefore);
    const afterMs = Date.parse(e.builtAtAfter);
    if (!Number.isFinite(beforeMs) || !Number.isFinite(afterMs)) errors.push(`${tag}: builtAt 형식 오류`);
    else {
      if (beforeMs !== prevBuiltAt) errors.push(`${tag}: builtAt 체인 불일치(before ≠ 직전 after)`);
      if (!(afterMs > prevBuiltAt)) errors.push(`${tag}: builtAt 단조 증가 위반(${e.builtAtAfter} ≤ 직전 ${new Date(prevBuiltAt).toISOString()})`);
    }
    /* changed 목록은 files 중 실제로 바뀐 파일만 담아야 한다. */
    const changed = (e.files || []).filter((f) => f.sha256Before !== f.sha256After).map((f) => f.file).sort();
    if (JSON.stringify(e.changed ?? []) !== JSON.stringify(changed)) errors.push(`${tag}: changed 목록이 files 와 불일치`);
    prevSha = bt.sha256After;
    prevBuiltAt = afterMs;
  });
  return { ok: errors.length === 0, errors, entries: entries.length, latest: entries.length ? entries[entries.length - 1] : null };
}

/**
 * 현재 data/backtest.json 이 기록된 스냅숏 그대로인지, 아니면 지정 워크플로의 기록된 갱신인지 확인한다.
 * @param {string} root 저장소 루트
 * @param {{sha256:string, builtAt:string}} recorded 기록된 스냅숏(38R 픽스처 sourceSnapshot)
 */
export function checkLiveSnapshot(root, recorded, opts = {}) {
  const env = opts.env ?? process.env;
  const btPath = path.join(root, SNAPSHOT_FILE);
  const nowSha = sha256File(btPath);
  const bt = readJsonFile(btPath);
  const nowBuiltAt = bt.meta?.builtAt ?? null;
  if (nowSha === recorded.sha256 && nowBuiltAt === recorded.builtAt) {
    return { ok: true, mode: 'recorded', sha256: nowSha, builtAt: nowBuiltAt, errors: [] };
  }
  const errors = [];
  /* ⓵ 명시적 diff 로그(data/live-update-log.json) — 지정 워크플로가 record_live_update.mjs 로 남긴 항목 */
  const logPath = liveLogPath(root);
  let explicitEntries = 0;
  if (fs.existsSync(logPath)) {
    let log = null;
    try {
      log = readJsonFile(logPath);
    } catch (err) {
      return { ok: false, mode: 'unauthorized', sha256: nowSha, builtAt: nowBuiltAt, errors: [`live-update-log 읽기 실패: ${err.message}`] };
    }
    const v = validateLiveLog(log);
    explicitEntries = v.entries;
    if (v.entries > 0 && !v.ok) {
      /* 기록이 있는데 변조됐으면 즉시 거부한다. */
      return { ok: false, mode: 'unauthorized', sha256: nowSha, builtAt: nowBuiltAt, errors: v.errors };
    }
    if (v.ok && v.entries > 0) {
      const last = v.latest;
      const f = last.files.find((x) => x.file === SNAPSHOT_FILE);
      if (f.sha256After === nowSha && last.builtAtAfter === nowBuiltAt && Date.parse(nowBuiltAt) > Date.parse(recorded.builtAt)) {
        return { ok: true, mode: 'authorized_live_update', sha256: nowSha, builtAt: nowBuiltAt, lastEntry: last, errors: [] };
      }
      errors.push(`현재 ${SNAPSHOT_FILE}/${nowBuiltAt} 가 명시적 라이브 갱신 로그의 마지막 항목과 다르다`);
    }
  }

  /* ⓶ git 이력 자동 수집 커밋 — 워크플로 파일 수정 전에도 지정 봇의 커밋을 diff 로그로 검증한다. */
  const gitRes = gitLiveUpdateEntries(root, recorded);
  if (gitRes.found) {
    if (!gitRes.ok) errors.push(...gitRes.errors);
    const lastState = gitRes.entries.length
      ? { sha256: gitRes.entries.at(-1).files.find((f) => f.file === SNAPSHOT_FILE).sha256After, builtAt: gitRes.entries.at(-1).builtAtAfter }
      : { sha256: recorded.sha256, builtAt: recorded.builtAt };
    const headMatchesCurrent = gitRes.headState && gitRes.headState.sha256 === nowSha && gitRes.headState.builtAt === nowBuiltAt;
    if (headMatchesCurrent) {
      if (gitRes.ok) {
        return { ok: true, mode: 'authorized_git_history', sha256: nowSha, builtAt: nowBuiltAt, entries: gitRes.entries, errors: [] };
      }
    } else if (gitRes.ok) {
      /* 아직 커밋 전 워크플로 실행 중 — 지정 워크플로(schedule·workflow_dispatch) 환경에서만 허용. */
      const envWorkflow = env.GITHUB_WORKFLOW === DESIGNATED_WORKFLOW && ALLOWED_EVENTS.includes(env.GITHUB_EVENT_NAME)
        && env.GITHUB_ACTIONS === 'true' && Boolean(env.GITHUB_SHA);
      const newerBuilt = nowBuiltAt && Date.parse(nowBuiltAt) > Date.parse(lastState.builtAt);
      if (envWorkflow && newerBuilt && nowSha !== lastState.sha256) {
        return {
          ok: true,
          mode: 'designated_workflow_in_progress',
          sha256: nowSha,
          builtAt: nowBuiltAt,
          note: '지정 워크플로(update-data) 실행 중 — 커밋되면 github-actions[bot] 자동 수집 커밋이 git 이력 diff 로그가 된다.',
          errors: [],
        };
      }
      errors.push(`커밋 전 라이브 변경이 지정 워크플로(update-data: schedule·workflow_dispatch) 실행 환경 밖에서 감지됐다`);
    } else {
      errors.push(`HEAD 의 ${SNAPSHOT_FILE} 상태를 현재 파일과 맞출 수 없다`);
    }
  } else if (explicitEntries === 0 && !errors.some((e) => e.includes('live-update-log'))) {
    errors.push(...gitRes.errors);
  }

  if (!errors.some((e) => e.includes('지정 워크플로') || e.includes('승인된 라이브 갱신 기록') || e.includes('live-update-log'))) {
    errors.push(`${SNAPSHOT_FILE} 이 기록 스냅숏과 다른데 지정 워크플로(${DESIGNATED_WORKFLOW})의 승인 기록(git 자동 수집 커밋 또는 live-update-log)이 없다 — 지정 워크플로 밖의 변경`);
  }
  return { ok: false, mode: 'unauthorized', sha256: nowSha, builtAt: nowBuiltAt, errors };
}

function gitShowFile(root, rel) {
  try {
    return execFileSync('git', ['show', `HEAD:${rel}`], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return null;
  }
}

function gitRun(root, args) {
  try {
    return execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return null;
  }
}

function gitShowRevFile(root, rev, rel) {
  return gitRun(root, ['show', `${rev}:${rel}`]);
}

function hashGitRevFile(root, rev, rel) {
  const b = gitShowRevFile(root, rev, rel);
  return b ? sha256(b) : null;
}

const AUTO_COLLECT_SUBJECT = /^chore\(data\): 시장 데이터 자동 수집 \d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/;
const BOT_NAME = 'github-actions[bot]';
const BOT_EMAIL = '41898282+github-actions[bot]@users.noreply.github.com';

/**
 * git 이력에서 라이브 갱신 diff 로그를 유도한다 — 워크플로 파일에 기록 단계를 넣기 전에도
 * 지정 워크플로(update-data)가 남긴 자동 수집 커밋(github-actions[bot] · `chore(data): 시장 데이터 자동 수집 …`)을
 * 변경 파일·전후 SHA-256·실행 주체·커밋·builtAt 단조 증가로 검증할 수 있게 한다.
 * 기록된 스냅숏(recorded) 이후 data/backtest.json 을 바꾼 커밋만 체인으로 본다.
 */
export function gitLiveUpdateEntries(root, recorded) {
  const fmt = '%H%x1f%an%x1f%ae%x1f%s%x1f%cI';
  const logOut = gitRun(root, ['log', '-n', '80', `--format=${fmt}`, '--', SNAPSHOT_FILE]);
  if (!logOut) return { ok: false, found: false, entries: [], errors: ['git 이력 없음'], headState: null };
  const lines = logOut.toString('utf8').trim().split('\n').filter(Boolean);
  if (lines.length === 0) return { ok: false, found: false, entries: [], errors: ['data/backtest.json 이 git 이력에 없다'], headState: null };
  const commits = lines.map((line) => {
    const [sha, an, ae, subject, date] = line.split('\x1f');
    return { sha, an, ae, subject, date };
  });
  const stateBy = new Map();
  const getState = (sha) => {
    if (stateBy.has(sha)) return stateBy.get(sha);
    const buf = gitShowRevFile(root, sha, SNAPSHOT_FILE);
    if (!buf) { stateBy.set(sha, null); return null; }
    let bt = {};
    try { bt = JSON.parse(buf.toString('utf8')); } catch { bt = {}; }
    const st = { sha256: sha256(buf), builtAt: bt.meta?.builtAt ?? null };
    stateBy.set(sha, st);
    return st;
  };
  const headState = getState(commits[0].sha);
  let recIdx = -1;
  for (let i = 0; i < commits.length; i += 1) {
    const st = getState(commits[i].sha);
    if (st && st.sha256 === recorded.sha256 && st.builtAt === recorded.builtAt) { recIdx = i; break; }
  }
  if (recIdx === -1) return { ok: false, found: false, entries: [], errors: ['기록 스냅숏이 git 이력에 없다'], headState };
  const newer = commits.slice(0, recIdx).reverse(); // 오래된 → 최신
  if (newer.length === 0) return { ok: true, found: true, entries: [], errors: [], headState };
  const errors = [];
  const entries = [];
  let prevState = { sha256: recorded.sha256, builtAt: recorded.builtAt };
  newer.forEach((c, idx) => {
    const st = getState(c.sha);
    const tag = `commit ${c.sha.slice(0, 7)}`;
    if (!st || !st.builtAt) { errors.push(`${tag}: data/backtest.json 상태를 읽을 수 없다`); return; }
    if (c.an !== BOT_NAME || c.ae !== BOT_EMAIL) errors.push(`${tag}: 지정 워크플로 봇(github-actions[bot]) 커밋이 아니다(작성자 ${c.an})`);
    if (!AUTO_COLLECT_SUBJECT.test(c.subject)) errors.push(`${tag}: 자동 수집 커밋 메시지 형식이 아니다(${c.subject})`);
    if (st.sha256 === prevState.sha256) errors.push(`${tag}: 해시가 바뀌지 않았다`);
    if (!(Date.parse(st.builtAt) > Date.parse(prevState.builtAt))) errors.push(`${tag}: builtAt 단조 증가 위반(${st.builtAt} ≤ ${prevState.builtAt})`);
    const namesOut = gitRun(root, ['diff-tree', '--no-commit-id', '--name-only', '-r', c.sha]);
    const names = namesOut ? namesOut.toString('utf8').trim().split('\n').filter(Boolean) : [];
    const files = TRACKED_LIVE_FILES.filter((rel) => rel === SNAPSHOT_FILE || names.includes(rel)).map((rel) => {
      if (rel === SNAPSHOT_FILE) return { file: rel, sha256Before: prevState.sha256, sha256After: st.sha256 };
      return { file: rel, sha256Before: hashGitRevFile(root, `${c.sha}^`, rel), sha256After: hashGitRevFile(root, c.sha, rel) };
    });
    entries.push({
      seq: idx,
      at: c.date,
      workflow: DESIGNATED_WORKFLOW,
      workflowFile: DESIGNATED_WORKFLOW_FILE,
      event: 'schedule',
      eventNote: 'git 자동 수집 커밋 — schedule/workflow_dispatch 구분은 커밋에 남지 않는다(둘 다 허용). 커밋 주체 github-actions[bot].',
      actor: BOT_NAME,
      commit: c.sha,
      subject: c.subject,
      executor: `update-data (github-actions[bot]) · git auto-collect commit ${c.sha.slice(0, 12)}`,
      builtAtBefore: prevState.builtAt,
      builtAtAfter: st.builtAt,
      changed: files.filter((f) => f.sha256Before !== f.sha256After).map((f) => f.file).sort(),
      files,
      source: 'git_history',
    });
    prevState = st;
  });
  return { ok: errors.length === 0, found: true, entries, errors, headState };
}

/**
 * 지정 워크플로 실행 중에 라이브 산출물의 전후 해시를 계산해 `data/live-update-log.json` 에 한 항목을 잇는다.
 * 변경이 없으면 아무것도 쓰지 않는다(멱등). 지정 워크플로가 아니거나 builtAt 이 단조 증가하지 않으면 거부한다.
 *
 * @param {object} o
 * @param {string} o.root 저장소 루트
 * @param {object} [o.env] 환경변수(기본 process.env) — GITHUB_WORKFLOW·GITHUB_EVENT_NAME·GITHUB_ACTOR·GITHUB_SHA·GITHUB_RUN_ID 등
 * @param {string[]} [o.files] 추적 파일 목록
 * @param {Record<string, Buffer|string|null>} [o.beforeFiles] 테스트용: HEAD 대신 '이전' 파일 내용 주입(있으면 git show 를 쓰지 않는다)
 * @param {Date} [o.now] 기록 시각
 * @returns {{changed:boolean, reason?:string, entry?:object, log?:object}}
 */
export function recordLiveUpdate({ root, env = process.env, files = TRACKED_LIVE_FILES, beforeFiles = null, now = new Date() }) {
  const workflow = env.GITHUB_WORKFLOW ?? null;
  const event = env.GITHUB_EVENT_NAME ?? null;
  if (workflow !== DESIGNATED_WORKFLOW) {
    throw new UnauthorizedLiveUpdateError(`지정 갱신 워크플로(${DESIGNATED_WORKFLOW})에서만 라이브 해시를 변경할 수 있습니다(현재 GITHUB_WORKFLOW=${workflow ?? '없음'}).`);
  }
  if (!ALLOWED_EVENTS.includes(event)) {
    throw new UnauthorizedLiveUpdateError(`허용 이벤트(${ALLOWED_EVENTS.join('·')})에서만 라이브 해시를 변경할 수 있습니다(현재 GITHUB_EVENT_NAME=${event ?? '없음'}).`);
  }
  const commit = env.GITHUB_SHA ?? null;
  if (!commit || !/^[0-9a-f]{7,40}$/i.test(String(commit))) {
    throw new UnauthorizedLiveUpdateError('커밋(HEAD SHA) 없이 라이브 갱신을 기록할 수 없습니다(GITHUB_SHA).');
  }
  const logPath = liveLogPath(root);
  if (!fs.existsSync(logPath)) throw new Error(`${LIVE_LOG_REL} 가 없습니다.`);
  const log = readJsonFile(logPath);
  const pre = validateLiveLog(log);
  if (!pre.ok) throw new Error(`live-update-log 가 이미 손상돼 있습니다: ${pre.errors.join(' / ')}`);

  const rows = [];
  for (const rel of files) {
    const abs = path.join(root, rel);
    let after = null;
    if (fs.existsSync(abs)) after = sha256File(abs);
    let before = null;
    if (beforeFiles && Object.prototype.hasOwnProperty.call(beforeFiles, rel)) {
      const b = beforeFiles[rel];
      before = b == null ? null : sha256(Buffer.isBuffer(b) ? b : Buffer.from(String(b)));
    } else {
      const g = gitShowFile(root, rel);
      before = g == null ? null : sha256(g);
    }
    rows.push({ file: rel, sha256Before: before, sha256After: after, changed: before !== after });
  }
  const changed = rows.filter((r) => r.changed).map((r) => r.file).sort();
  if (changed.length === 0) return { changed: false, reason: 'no_change', log };

  const btRow = rows.find((r) => r.file === SNAPSHOT_FILE);
  /* 시세는 그대로이고 경기 사이클·기준가만 바뀐 실행(휴일·발표일 엇갈림) — 이 로그는 data/backtest.json 해시의 사슬이므로
     항목을 잇지 않는다(이으면 사슬 검증이 깨진다). 무엇이 바뀌었는지는 data/update-runs.json 에 남는다. */
  if (!btRow.changed) return { changed: false, reason: 'snapshot_unchanged', changedFiles: changed, log };
  const beforeBt = beforeFiles && Object.prototype.hasOwnProperty.call(beforeFiles, SNAPSHOT_FILE)
    ? Buffer.isBuffer(beforeFiles[SNAPSHOT_FILE]) ? beforeFiles[SNAPSHOT_FILE] : Buffer.from(String(beforeFiles[SNAPSHOT_FILE]))
    : gitShowFile(root, SNAPSHOT_FILE);
  const afterBt = fs.readFileSync(path.join(root, SNAPSHOT_FILE));
  const prevEntry = pre.latest;
  const prevSha = prevEntry ? prevEntry.files.find((f) => f.file === SNAPSHOT_FILE).sha256After : log.baseline.sha256;
  const prevBuiltAt = prevEntry ? prevEntry.builtAtAfter : log.baseline.builtAt;
  if (!beforeBt) throw new Error(`이전 ${SNAPSHOT_FILE} 를 git HEAD 에서 찾지 못했습니다.`);
  const beforeBuiltAt = JSON.parse(beforeBt.toString('utf8')).meta?.builtAt ?? null;
  const afterBuiltAt = JSON.parse(afterBt.toString('utf8')).meta?.builtAt ?? null;
  if (btRow.sha256Before !== prevSha) {
    throw new Error(`${SNAPSHOT_FILE} 이전 해시가 승인 체인의 마지막(${String(prevSha).slice(0, 8)}…)과 다릅니다(${String(btRow.sha256Before).slice(0, 8)}…).`);
  }
  if (beforeBuiltAt !== prevBuiltAt) {
    throw new Error(`이전 builtAt(${beforeBuiltAt})이 승인 체인의 마지막(${prevBuiltAt})과 다릅니다.`);
  }
  if (!afterBuiltAt || !(Date.parse(afterBuiltAt) > Date.parse(prevBuiltAt))) {
    throw new Error(`builtAt 단조 증가 위반: 새 builtAt(${afterBuiltAt})이 직전 승인 버전(${prevBuiltAt})보다 새로워야 합니다.`);
  }

  const runId = env.GITHUB_RUN_ID ?? null;
  const runAttempt = env.GITHUB_RUN_ATTEMPT ?? null;
  const serverUrl = env.GITHUB_SERVER_URL ?? 'https://github.com';
  const repo = env.GITHUB_REPOSITORY ?? '';
  const actor = env.GITHUB_ACTOR ?? env.GITHUB_TRIGGERING_ACTOR ?? 'github-actions[bot]';
  const entry = {
    seq: log.entries.length,
    at: now.toISOString(),
    workflow,
    workflowFile: DESIGNATED_WORKFLOW_FILE,
    event,
    actor,
    triggeredBy: env.GITHUB_TRIGGERING_ACTOR ?? actor,
    executor: `${workflow} (${serverUrl}/${repo}) run ${runId ?? '-'}#${runAttempt ?? '-'} · actor ${actor} · 커밋 주체 github-actions[bot]`,
    commit,
    runId,
    runAttempt,
    ref: env.GITHUB_REF ?? null,
    builtAtBefore: beforeBuiltAt,
    builtAtAfter: afterBuiltAt,
    changed,
    files: rows.map(({ file, sha256Before, sha256After }) => ({ file, sha256Before, sha256After })),
    note: '지정 갱신 워크플로(update-data) 실행 — 라이브 산출물 diff 로그. data/backtest.json 만 38R·39R 잠금 검증 대상이다.',
  };
  const next = { ...log, entries: [...log.entries, entry], updatedAt: entry.at };
  const v = validateLiveLog(next);
  if (!v.ok) throw new Error(`갱신 로그 검증 실패: ${v.errors.join(' / ')}`);
  fs.writeFileSync(logPath, `${JSON.stringify(next, null, 1)}\n`);
  return { changed: true, entry, log: next };
}

export { sha256 };
