/* macro-cycle-pwa / app/app.js
   화면 조립만 담당한다. 계산은 전부 engine(MCE)에서 온다.
   2단계: 쉬운 말 첫 화면(TOP 5) · 다음 적립금 배분 계산기 · 적립식 백테스트 탭 */
(function () {
  'use strict';

  var MCE = window.MCE;
  var F = window.MCF;
  var MCB = window.MCB || null;
  var MCC = window.MCC || null;
  var STORE = 'mcpwa.v1';
  /* 읽지 못한 저장값의 원문 보관함(마지막 1건). */
  var STORE_BROKEN = 'mcpwa.broken.v1';
  /* v45 3-2 — 주문표 기준가(비수정 종가 · window.MCQ) · 거래소 달력+39R 환노출 결정(window.MCR). */
  var QUOTES = window.MCQ || null;
  var REF = window.MCR || null;
  /* v46 3-3 — 판정 이력 · 운영 무결성(SLA) 읽기 전용 요약 번들(window.MCS). */
  var SLA = window.MCS || null;
  var BACKUP_STORE = 'mcpwa.backup.v1';
  var PREIMPORT_STORE = 'mcpwa.preImport.v1';
  var BEHAVIOR_STORE = 'mcpwa.behavior.v1';
  var stateLoadError = null;

  var state = loadState();
  var model = null;
  var tab = state.account || 'us-direct';
  var view = state.view || 'today';

  /* ---------------- 전략 프리셋 v43 (2026-12-24 AI 단톡방 만장일치 합의 반영) ----------------
   * 운영 버튼은 딱 2개: allstatic-def10-k75(AllStatic-Def10-K75 · 완전고정 방어형 · 기본값) /
   * dual-k75(① Dual-K75 · 수익 우선형).
   * l0(오리지널 4계절)와 옛 def10k75(③ Def10-K75 (Core45))는 운영 버튼에서 빼고
   * ARCHIVED_STRATEGY_PRESETS 에 계산·정의를 그대로 보존한다(재현·O0 기준선·역사적 벤치마크용).
   * 현재 보는 선택은 PRESET_STORE, 사용자가 '기본값으로 설정'한 기본 전략은 PRESET_DEFAULT_STORE 에
   * 따로 저장한다(둘 다 본 저장소 mcpwa.v1 과 분리).
   * 저장된 기본 전략이 없거나 잘못되면 PRESET_DEFAULT(allstatic-def10-k75).
   * 예전 저장값 l0 / def10k75 / def10-k75-c45 는 allstatic-def10-k75 로, dual-k75-c45 는 dual-k75 로
   * 안전하게 이전한다(크래시 없음 · localStorage 가 막혀 있으면 기본값으로 폴백). */
  /* ---- STRATEGY-PRESET-STORE-START ---- */
  var PRESET_STORE = 'mcpwa.strategyPreset.v1';
  var PRESET_DEFAULT_STORE = 'mcpwa.strategyDefault.v1';
  var PRESET_DEFAULT = 'allstatic-def10-k75';
  var STRATEGY_PRESETS = [
    {
      id: 'allstatic-def10-k75',
      label: 'AllStatic-Def10-K75',
      short: 'AllStatic-Def10-K75',
      badge: '완전고정 방어형',
      summary: '<b>AllStatic-Def10-K75</b> (완전고정 방어형) — 미국 직투 Def10(±5%p·C6 OFF) · 미국 ISA A_B5(±5%p·C6 OFF) · 한국 ISA A_B5_K75(±5%p·C6 OFF·계절 신호 미적용·코어 51.25% 고정·주식 75% 목표·비주식 25%)',
    },
    {
      id: 'dual-k75',
      label: '① Dual-K75',
      short: '① Dual-K75',
      badge: '수익 우선형',
      summary: '<b>① Dual-K75</b> (수익 우선형) — 미국 직투 A_B5(±5%p·C6 OFF) · 미국 ISA A_B5(±5%p·C6 OFF) · 한국 ISA K75_Core45(±1%p·C6 ON·계절 신호 적용·코어 45% 사수·주식 75% 목표)',
    },
  ];
  /* 운영 버튼 아님 — 계산·정의 보존용 아카이브. */
  var ARCHIVED_STRATEGY_PRESETS = [
    {
      id: 'l0',
      label: 'L0 (오리지널 4계절)',
      short: 'L0 (참고·미통과)',
      badge: '게이트 미통과 · 비교용',
      archived: true,
      legacy: true,
      summary: '<b>L0 (오리지널 4계절)</b> — 3계좌 모두 L0 ±1%p · C6 ON · 역사적 벤치마크 참고용(실전 폐기)',
      archiveNote: '2026-12-24 AI 단톡방 합의 — 실전 폐기, 12/31 O0 기준선·역사 벤치마크 비교용 보존(운영 버튼 아님).',
    },
    {
      id: 'def10k75',
      label: '③ Def10-K75 (Core45)',
      short: '③ Def10-K75',
      badge: '아카이브',
      archived: true,
      legacyIds: ['def10-k75-c45'],
      summary: '<b>③ Def10-K75 (Core45)</b> — 미국 직투 Def10(±5%p·C6 OFF) · 미국 ISA A_B5(±5%p·C6 OFF) · 한국 ISA K75_Core45(±1%p·C6 ON·코어 45% 사수·주식 75% 목표)',
      archiveNote: '2026-12-24 합의로 아카이브 — 실전 폐기·재현용 보존(운영 버튼 아님).',
    },
  ];
  /* 예전 저장값 이전표 — l0·def10k75·def10-k75-c45 는 AllStatic-Def10-K75 로, dual-k75-c45 는 ① Dual-K75 로. */
  var PRESET_ID_MIGRATION = {
    'dual-k75-c45': 'dual-k75',
    l0: 'allstatic-def10-k75',
    def10k75: 'allstatic-def10-k75',
    'def10-k75-c45': 'allstatic-def10-k75',
    'allstatic-k75': 'allstatic-def10-k75',
  };

  function presetById(id) {
    for (var i = 0; i < STRATEGY_PRESETS.length; i += 1) if (STRATEGY_PRESETS[i].id === id) return STRATEGY_PRESETS[i];
    for (var a = 0; a < ARCHIVED_STRATEGY_PRESETS.length; a += 1) {
      var ap = ARCHIVED_STRATEGY_PRESETS[a];
      if (ap.id === id || (ap.legacyIds && ap.legacyIds.indexOf(id) > -1)) return ap;
    }
    for (var d = 0; d < STRATEGY_PRESETS.length; d += 1) if (STRATEGY_PRESETS[d].id === PRESET_DEFAULT) return STRATEGY_PRESETS[d];
    return STRATEGY_PRESETS[0];
  }
  function normalizePresetId(raw, fallback) {
    if (raw == null || raw === '') return fallback;
    if (PRESET_ID_MIGRATION[raw]) return PRESET_ID_MIGRATION[raw];
    if (STRATEGY_PRESETS.some(function (p) { return p.id === raw; })) return raw;
    if (ARCHIVED_STRATEGY_PRESETS.some(function (p) { return p.id === raw; })) return PRESET_DEFAULT;
    return fallback;
  }
  function loadDefaultStrategyPreset() {
    try {
      var raw = localStorage.getItem(PRESET_DEFAULT_STORE);
      var norm = normalizePresetId(raw, PRESET_DEFAULT);
      if (raw && norm !== raw) localStorage.setItem(PRESET_DEFAULT_STORE, norm);
      return norm;
    } catch (e) {
      return PRESET_DEFAULT;
    }
  }
  function saveDefaultStrategyPreset(id) {
    try {
      localStorage.setItem(PRESET_DEFAULT_STORE, id);
    } catch (e) {
      /* 저장이 막힌 환경에서도 화면 선택은 유지한다. */
    }
  }
  var defaultStrategyPreset = loadDefaultStrategyPreset();
  function loadStrategyPreset() {
    try {
      var raw = localStorage.getItem(PRESET_STORE);
      var norm = normalizePresetId(raw, defaultStrategyPreset);
      if (raw && norm !== raw) localStorage.setItem(PRESET_STORE, norm);
      return norm;
    } catch (e) {
      return defaultStrategyPreset;
    }
  }
  function saveStrategyPreset(id) {
    try {
      localStorage.setItem(PRESET_STORE, id);
    } catch (e) {
      /* 저장이 막힌 환경에서도 화면 선택은 유지한다. */
    }
  }
  var strategyPreset = loadStrategyPreset();
  /* ---- STRATEGY-PRESET-STORE-END ---- */

  /* ---------------- 저장 ---------------- */
  function todayISO() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function defaultState() {
    return {
      account: 'us-direct',
      view: 'today',
      accounts: {},
      macro: { us: {}, kr: {} },
      stopList: {},
      core: {},
      manualStage: null,
      evacuation: null,
      creditSpread: null,
      asOf: todayISO(),
      contrib: {},
      bt: {},
      /* 45R K-④ — 월별 실행 비중 스냅숏(지난달 대비 변경 여부 판단용, 이 기기에만 저장). */
      monthSnapshots: {},
    };
  }

  function loadState() {
    var raw = null;
    try {
      raw = localStorage.getItem(STORE);
      if (!raw) return defaultState();
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('저장된 상태가 객체가 아닙니다');
      /* asOf 는 저장본이 아니라 오늘이다. 예전에는 처음 연 날짜가 그대로 굳어 지표 경과일이 늘지 않았다. */
      return Object.assign(defaultState(), parsed, { asOf: todayISO(), macro: Object.assign({ us: {}, kr: {} }, parsed.macro) });
    } catch (e) {
      /* v45 3-2 — JSON 파싱 실패 시 조용히 빈 상태로 대체하지 않는다. 안전 경고 배너를 띄운다.
       * 화면을 그리면 곧바로 새 상태가 같은 키에 저장되므로, 깨진 원문은 먼저 다른 키로 옮겨 둔다. */
      var kept = false;
      try {
        localStorage.setItem(STORE_BROKEN, JSON.stringify({ at: new Date().toISOString(), raw: raw }));
        kept = true;
      } catch (e2) { /* 저장 공간이 없으면 원문을 지킬 수 없다 — 배너가 그렇게 알린다 */ }
      stateLoadError = { message: String((e && e.message) || e), kept: kept };
      return defaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORE, JSON.stringify(state));
    } catch (e) {
      /* file:// 등 저장이 막힌 환경에서는 조용히 넘어간다(화면은 계속 동작) */
    }
  }

  /* ---------------- v45 3-2 — JSON 백업/복원 코어 (순수 함수) ----------------
   * 설계서 §2.1~2.2 · 합의 B-1·B-2. localStorage·화면에 기대지 않는다 — 단위 테스트가 이 마커 블록을 그대로 떼어 검증한다.
   * 체크섬은 정규형(canonical) payload JSON 의 SHA-256 이며 파일 손상 탐지용이다(암호화·진위 보증 아님). */
  /* ---- V45-BACKUP-CORE-START ---- */
  var BACKUP_KIND = 'macro-cycle-backup';
  var BACKUP_SCHEMA_VERSION = 1;
  var BACKUP_NOTE = '평문 JSON입니다. checksum은 파일 손상 탐지용이며 암호화·진위 보증이 아닙니다.';
  var BACKUP_WARN_PLAIN = '평문 파일 — 보유 수량·현금·평단가가 그대로 들어 있습니다. 암호화되지 않았습니다.';
  var BACKUP_KEEP_WHERE = '이 기기 문서 폴더(예: 다운로드) 또는 본인 계정만 쓰는 개인 클라우드 폴더에 둡니다. 공개 저장소(GitHub)·단톡방·메일 첨부·공유 링크 금지.';
  var BACKUP_RESTORE_NOTE = 'localStorage는 이 브라우저·이 주소(https://hyun920616.github.io)에만 있습니다. 기기를 바꾸거나 브라우저 데이터를 지우면 사라지므로 이 JSON이 유일한 복구 수단입니다.';
  var BACKUP_CHECKSUM_LIMIT = 'checksum은 파일이 잘리거나 값이 바뀐 손상 탐지용입니다. 암호화가 아니며, 서명·진위 보증도 아닙니다. 파일을 가진 사람은 누구나 읽고 고칠 수 있습니다.';
  var BACKUP_ERR = {
    PARSE_ERROR: 'JSON 파일이 아닙니다(잘렸거나 손상). 기존 상태는 그대로입니다.',
    CHECKSUM_MISMATCH: '체크섬이 맞지 않습니다 — 파일이 바뀌었거나 손상됐습니다. 적용하지 않았습니다.',
    CHECKSUM_MISSING: '체크섬이 없습니다 — 파일이 바뀌었거나 손상됐을 수 있어 적용하지 않았습니다.',
    UNSUPPORTED_SCHEMA: '더 새 버전에서 만든 백업입니다. 앱을 업데이트한 뒤 불러오세요.',
    INVALID_FORMAT: '이 앱의 백업 파일이 아닙니다.',
    VALIDATION_FAILED: '백업 내용이 이 앱의 형식과 맞지 않습니다. 적용하지 않았습니다.',
  };
  var BEHAVIOR_REASONS = [
    { code: 'MARKET_STALE', label: '데이터 낡음' },
    { code: 'SIGNAL_WATCH', label: 'WATCH — 신규 확대 보류' },
    { code: 'NO_CASH', label: '이번 달 입금 없음' },
    { code: 'BROKER_ISSUE', label: '증권사 사정·주문 불가' },
    { code: 'PLANNED_PAUSE', label: '사전 계획된 중단' },
    { code: 'OTHER', label: '그 밖' },
  ];
  var BACKUP_STATE_FIELDS = ['account', 'view', 'asOf', 'accounts', 'contrib', 'core', 'monthSnapshots', 'stopList', 'macro', 'manualStage', 'evacuation', 'creditSpread', 'bt', 'allocationEngine'];

  function backupSortDeep(v) {
    if (Array.isArray(v)) return v.map(backupSortDeep);
    if (v && typeof v === 'object') {
      var out = {};
      Object.keys(v).sort().forEach(function (k) {
        if (v[k] === undefined) return;
        out[k] = backupSortDeep(v[k]);
      });
      return out;
    }
    return v;
  }
  /** 키를 사전순 재귀 정렬한 공백 없는 JSON — 체크섬·서명의 정규형. */
  function canonicalJson(v) {
    return JSON.stringify(backupSortDeep(v));
  }
  function backupUtf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') return Array.prototype.slice.call(new TextEncoder().encode(str));
    var out = [];
    var s = String(str);
    for (var i = 0; i < s.length; i += 1) {
      var c = s.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
        var cp = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(i + 1) - 0xdc00);
        i += 1;
        out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      } else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return out;
  }
  var BACKUP_SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  /** 순수 JS SHA-256(동기) — crypto.subtle 을 못 쓰는 환경(file:// 등)에서도 체크섬을 만든다. 결과는 node:crypto 와 같다. */
  function sha256Hex(str) {
    var bytes = backupUtf8Bytes(String(str));
    var h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a, h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    var l = bytes.length;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    var hi = Math.floor(l / 0x20000000);
    var lo = (l << 3) >>> 0;
    bytes.push((hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff);
    bytes.push((lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff);
    var K = BACKUP_SHA256_K;
    var rotr = function (x, n) { return (x >>> n) | (x << (32 - n)); };
    for (var i = 0; i < bytes.length; i += 64) {
      var w = new Array(64);
      for (var t = 0; t < 16; t += 1) {
        w[t] = ((bytes[i + t * 4] << 24) | (bytes[i + t * 4 + 1] << 16) | (bytes[i + t * 4 + 2] << 8) | bytes[i + t * 4 + 3]) | 0;
      }
      for (var t2 = 16; t2 < 64; t2 += 1) {
        var x = w[t2 - 15];
        var y = w[t2 - 2];
        var s0 = (rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3)) | 0;
        var s1 = (rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10)) | 0;
        w[t2] = (w[t2 - 16] + s0 + w[t2 - 7] + s1) | 0;
      }
      var a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (var r = 0; r < 64; r += 1) {
        var S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) | 0;
        var ch = ((e & f) ^ (~e & g)) | 0;
        var t1 = (h + S1 + ch + K[r] + w[r]) | 0;
        var S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) | 0;
        var maj = ((a & b) ^ (a & c) ^ (b & c)) | 0;
        var t3 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t3) | 0;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
      h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
    }
    return [h0, h1, h2, h3, h4, h5, h6, h7].map(function (x) { return ('00000000' + (x >>> 0).toString(16)).slice(-8); }).join('');
  }
  function backupChecksum(payload) {
    return sha256Hex(canonicalJson(payload));
  }
  function backupPad2(n) { return String(n).padStart(2, '0'); }
  /** 기기 로컬 시각 + 오프셋 (예 2026-12-27T09:12:03+09:00). */
  function isoLocalWithOffset(d) {
    var dt = d instanceof Date ? d : new Date(d);
    var off = -dt.getTimezoneOffset();
    var sign = off >= 0 ? '+' : '-';
    var abs = Math.abs(off);
    return dt.getFullYear() + '-' + backupPad2(dt.getMonth() + 1) + '-' + backupPad2(dt.getDate()) + 'T' +
      backupPad2(dt.getHours()) + ':' + backupPad2(dt.getMinutes()) + ':' + backupPad2(dt.getSeconds()) +
      sign + backupPad2(Math.floor(abs / 60)) + ':' + backupPad2(abs % 60);
  }
  /** 내보내기 봉투. opts: { state, presets, behavior, now(ISO), lastRestoredAt(ISO|null) } */
  function buildBackupEnvelope(opts) {
    var payload = { state: opts.state, presets: opts.presets || {}, behavior: opts.behavior || null };
    return {
      kind: BACKUP_KIND,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      createdAt: opts.now || isoLocalWithOffset(new Date()),
      lastRestoredAt: opts.lastRestoredAt || null,
      checksum: { algo: 'sha256', target: 'payload', value: backupChecksum(payload) },
      note: BACKUP_NOTE,
      payload: payload,
    };
  }
  function backupFileName(d) {
    var dt = d instanceof Date ? d : new Date(d);
    return 'macro-cycle-backup_' + dt.getFullYear() + backupPad2(dt.getMonth() + 1) + backupPad2(dt.getDate()) + '_' + backupPad2(dt.getHours()) + backupPad2(dt.getMinutes()) + '.json';
  }
  /** 1) 파싱. 실패하면 { ok:false, code:'PARSE_ERROR' } — 기존 상태는 한 글자도 바꾸지 않는다. */
  function parseBackupText(text) {
    if (typeof text !== 'string' || !text.trim()) return { ok: false, code: 'PARSE_ERROR' };
    try {
      return { ok: true, raw: JSON.parse(text) };
    } catch (e) {
      return { ok: false, code: 'PARSE_ERROR' };
    }
  }
  /** 2) 스키마 마이그레이션 — v0(원시 mcpwa.v1 상태) 래핑 / v1 통과 / v>1 거부. */
  function migrateBackup(raw) {
    if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, code: 'INVALID_FORMAT' };
    if (typeof raw.schemaVersion === 'number' && raw.schemaVersion > BACKUP_SCHEMA_VERSION) return { ok: false, code: 'UNSUPPORTED_SCHEMA' };
    if (raw.kind === BACKUP_KIND) {
      if (raw.schemaVersion !== BACKUP_SCHEMA_VERSION) return { ok: false, code: 'UNSUPPORTED_SCHEMA' };
      if (!raw.payload || typeof raw.payload !== 'object' || Array.isArray(raw.payload)) return { ok: false, code: 'INVALID_FORMAT' };
      return { ok: true, backup: raw, migratedFrom: 'v1', warnings: [] };
    }
    if (raw.kind != null) return { ok: false, code: 'INVALID_FORMAT' };
    if (typeof raw.schemaVersion === 'number' && raw.schemaVersion > 0) return { ok: false, code: 'INVALID_FORMAT' };
    var looksLikeState = ('accounts' in raw) || ('account' in raw) || ('asOf' in raw) || ('contrib' in raw) || ('macro' in raw);
    if (!looksLikeState) return { ok: false, code: 'INVALID_FORMAT' };
    var wrapped = {
      kind: BACKUP_KIND,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      createdAt: null,
      lastRestoredAt: null,
      checksum: null,
      note: BACKUP_NOTE,
      payload: { state: raw, presets: {}, behavior: null },
    };
    return { ok: true, backup: wrapped, migratedFrom: 'v0', warnings: ['체크섬 없음(구형 v0 백업) — 무결성 확인 없이 형식 검증만 합니다.'] };
  }
  /** 3) 체크섬 확인 — 없으면 CHECKSUM_MISSING, 다르면 CHECKSUM_MISMATCH. */
  function verifyBackupChecksum(backup) {
    var cs = backup && backup.checksum;
    if (!cs || typeof cs !== 'object' || !cs.value) return { ok: false, code: 'CHECKSUM_MISSING' };
    if (cs.algo !== 'sha256' || cs.target !== 'payload') return { ok: false, code: 'CHECKSUM_MISMATCH' };
    var want = String(cs.value).toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(want)) return { ok: false, code: 'CHECKSUM_MISMATCH' };
    var got = backupChecksum(backup.payload);
    if (got !== want) return { ok: false, code: 'CHECKSUM_MISMATCH', expected: want, actual: got };
    return { ok: true, code: 'OK', value: got };
  }
  /* 계좌 입력 밖의 상태 — 항목마다 '이름 · 검증 · 요약'을 한곳에 둔다. 예전에는 검증 없이 그대로 복원했고 미리보기에도 나오지 않았다. */
  var BACKUP_ISO = /^\d{4}-\d{2}-\d{2}$/;
  var BACKUP_ID = /^[\w-]{1,40}$/;
  function backupObj(v, path, errors) {
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    errors.push(path + ' 형식 오류');
    return null;
  }
  function backupText(v, max) { return typeof v === 'string' ? v.slice(0, max || 200) : ''; }
  function backupException(v, path, errors) {
    if (v == null) return null;
    var o = backupObj(v, path, errors);
    if (!o) return undefined;
    if (o.expiresAt && !BACKUP_ISO.test(String(o.expiresAt))) { errors.push(path + '.expiresAt 값 오류'); return undefined; }
    return { reason: backupText(o.reason), expiresAt: o.expiresAt ? String(o.expiresAt) : '' };
  }
  var BACKUP_REST = {
    macro: {
      label: '직접 고친 지표 값',
      empty: { us: {}, kr: {} },
      clean: function (v, path, errors, ignored) {
        var src = backupObj(v, path, errors);
        if (!src) return undefined;
        var out = { us: {}, kr: {} };
        Object.keys(src).forEach(function (mk) {
          if (!out[mk]) { ignored.push(path + '.' + mk); return; }
          var rows = backupObj(src[mk], path + '.' + mk, errors) || {};
          Object.keys(rows).forEach(function (id) {
            var at = path + '.' + mk + '.' + id;
            if (!BACKUP_ID.test(id)) { errors.push(at + ' 이름 오류'); return; }
            var o = backupObj(rows[id], at, errors);
            if (!o) return;
            var dst = {};
            Object.keys(o).forEach(function (f) {
              if (['current', 'prior', 'prior2'].indexOf(f) > -1) {
                if (typeof o[f] === 'number' && isFinite(o[f])) dst[f] = o[f]; else errors.push(at + '.' + f + ' 값 오류');
              } else if (f === 'obsDate' || f === 'savedFor') {
                if (BACKUP_ISO.test(String(o[f]))) dst[f] = String(o[f]); else errors.push(at + '.' + f + ' 값 오류');
              } else ignored.push(at + '.' + f);
            });
            if (Object.keys(dst).length) out[mk][id] = dst;
          });
        });
        return out;
      },
      count: function (v) { return Object.keys(v.us || {}).length + Object.keys(v.kr || {}).length + '개'; },
    },
    stopList: {
      label: '매매 전 5문항',
      empty: {},
      clean: function (v, path, errors) {
        var src = backupObj(v, path, errors);
        if (!src) return undefined;
        var out = {};
        Object.keys(src).forEach(function (id) {
          var o = src[id] || {};
          var val = o.value || (o.checked === true ? 'yes' : o.checked === false ? 'no' : 'unchecked');
          if (!BACKUP_ID.test(id) || ['unchecked', 'yes', 'no'].indexOf(val) < 0) { errors.push(path + '.' + id + ' 값 오류'); return; }
          out[id] = { value: val, checked: val === 'yes' };
        });
        return out;
      },
      count: function (v) {
        var n = function (x) { return Object.keys(v).filter(function (k) { return v[k].value === x; }).length; };
        return '예 ' + n('yes') + ' · 아니오 ' + n('no');
      },
    },
    manualStage: {
      label: '수동 실행단계',
      empty: null,
      clean: function (v, path, errors) {
        var o = backupException(v, path, errors);
        if (!o) return o;
        if (['HOLD', 'WATCH', 'CONFIRM', 'IMPLEMENT'].indexOf(v.stage) < 0) { errors.push(path + '.stage 값 오류'); return undefined; }
        return { stage: v.stage, reason: o.reason, expiresAt: o.expiresAt };
      },
      count: function (v) { return v ? v.stage + (v.expiresAt ? '(~' + v.expiresAt + ')' : '') : '없음'; },
    },
    evacuation: {
      label: '급락장 대응 가이드',
      empty: null,
      clean: function (v, path, errors) {
        var o = backupException(v, path, errors);
        if (!o) return o;
        var f = Number(v.dailyFraction);
        return { active: Boolean(v.active), reason: o.reason, expiresAt: o.expiresAt, dailyFraction: f > 0 && f <= 1 ? f : 0.25 };
      },
      count: function (v) { return v && v.active ? '켜짐' + (v.expiresAt ? '(~' + v.expiresAt + ')' : '') : '꺼짐'; },
    },
    creditSpread: {
      label: '한국 신용 스프레드',
      empty: null,
      clean: function (v, path, errors) {
        if (v == null) return null;
        if (typeof v === 'number' && isFinite(v) && Math.abs(v) <= 100) return v;
        errors.push(path + ' 값 오류');
        return undefined;
      },
      count: function (v) { return v == null ? '없음' : v + '%p'; },
    },
    bt: {
      label: '시뮬레이션 설정',
      empty: {},
      clean: function (v, path, errors, ignored, accById) {
        var src = backupObj(v, path, errors);
        if (!src) return undefined;
        var out = {};
        Object.keys(src).forEach(function (aid) {
          if (!accById[aid]) { ignored.push(path + '.' + aid); return; }
          var o = backupObj(src[aid], path + '.' + aid, errors);
          if (!o) return;
          var dst = {};
          if (o.mode === 'dca' || o.mode === 'lump') dst.mode = o.mode;
          if (o.c7v === 'A' || o.c7v === 'B') dst.c7v = o.c7v;
          ['dcaAmount', 'lumpAmount', 'amount', 'startYear'].forEach(function (f) {
            if (o[f] == null) return;
            if (typeof o[f] === 'number' && isFinite(o[f]) && o[f] >= 0) dst[f] = o[f]; else errors.push(path + '.' + aid + '.' + f + ' 값 오류');
          });
          ['pause', 'showIndex', 'c6', 'c7'].forEach(function (f) { if (typeof o[f] === 'boolean') dst[f] = o[f]; });
          out[aid] = dst;
        });
        return out;
      },
      count: function (v) { return Object.keys(v).length + '계좌'; },
    },
    monthSnapshots: {
      label: '지난달 비중 기록',
      empty: {},
      clean: function (v, path, errors, ignored, accById) {
        var src = backupObj(v, path, errors);
        if (!src) return undefined;
        var out = {};
        Object.keys(src).forEach(function (aid) {
          if (!accById[aid]) { ignored.push(path + '.' + aid); return; }
          if (!Array.isArray(src[aid])) { errors.push(path + '.' + aid + ' 형식 오류'); return; }
          out[aid] = src[aid].slice(-24).filter(function (e) { return e && /^\d{4}-\d{2}$/.test(String(e.month)); }).map(function (e) {
            var w = {};
            Object.keys(e.weights || {}).forEach(function (k) { if (isFinite(Number(e.weights[k]))) w[k] = Number(e.weights[k]); });
            return { month: e.month, at: backupText(e.at, 10), regime: backupText(e.regime, 40), stage: backupText(e.stage, 20), weights: w, sig: backupText(e.sig, 4000) };
          });
        });
        return out;
      },
      count: function (v) { return Object.keys(v).reduce(function (n, k) { return n + v[k].length; }, 0) + '건'; },
    },
  };
  /** 4) 화이트리스트·타입·범위 검증.
   *  ctx: { accounts:[{id,currency,etfs:[{key}]}], coreTickers:[...], normalizePreset:fn(raw,fallback) }
   *  모르는 계좌·종목 키·모르는 최상위 필드는 버리지 않고 ignored 에 센다. 타입·범위가 틀린 값은 errors → 적용 거부. */
  function validateBackupPayload(payload, ctx) {
    ctx = ctx || {};
    var errors = [];
    var warnings = [];
    var ignored = [];
    var clean = { state: {}, presets: {}, behavior: null };
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      errors.push('payload 형식 오류');
      return { errors: errors, warnings: warnings, ignored: ignored, clean: clean };
    }
    Object.keys(payload).forEach(function (k) {
      if (['state', 'presets', 'behavior'].indexOf(k) < 0) ignored.push('payload.' + k);
    });
    var accounts = ctx.accounts || [];
    var accById = {};
    accounts.forEach(function (a) { accById[a.id] = a; });
    var isNum = function (v) { return typeof v === 'number' && isFinite(v); };
    var st = payload.state;
    if (st == null || typeof st !== 'object' || Array.isArray(st)) {
      errors.push('payload.state 형식 오류');
      st = null;
    }
    if (st) {
      Object.keys(st).forEach(function (k) {
        if (BACKUP_STATE_FIELDS.indexOf(k) < 0) { ignored.push('state.' + k); return; }
        if (k === 'asOf') return; /* 기준일은 언제나 오늘 — 백업의 옛 날짜를 되살리지 않는다 */
        if (BACKUP_REST[k]) {
          var c = BACKUP_REST[k].clean(st[k], 'state.' + k, errors, ignored, accById);
          if (c !== undefined) clean.state[k] = c;
          return;
        }
        clean.state[k] = st[k];
      });
      if (st.accounts != null) {
        if (typeof st.accounts !== 'object' || Array.isArray(st.accounts)) errors.push('accounts 형식 오류');
        else {
          var cleanAcc = {};
          Object.keys(st.accounts).forEach(function (aid) {
            var a = accById[aid];
            if (!a) { ignored.push('accounts.' + aid); return; }
            var src = st.accounts[aid];
            if (!src || typeof src !== 'object' || Array.isArray(src)) { errors.push('accounts.' + aid + ' 형식 오류'); return; }
            var dst = { qty: {}, price: {}, avgCost: {}, ticker: {} };
            var keys = (a.etfs || []).map(function (e) { return e.key; });
            ['qty', 'price', 'avgCost', 'avgFx', 'costKrw'].forEach(function (f) {
              if (src[f] == null) return;
              if (typeof src[f] !== 'object' || Array.isArray(src[f])) { errors.push('accounts.' + aid + '.' + f + ' 형식 오류'); return; }
              Object.keys(src[f]).forEach(function (ek) {
                if (keys.indexOf(ek) < 0) { ignored.push('accounts.' + aid + '.' + f + '.' + ek); return; }
                var v = src[f][ek];
                if (!isNum(v) || v < 0 || (f === 'avgFx' && v > 1e5)) { errors.push('accounts.' + aid + '.' + f + '.' + ek + ' 값 오류'); return; }
                (dst[f] = dst[f] || {})[ek] = v;
              });
            });
            ['cash', 'addCash', 'minOrder'].forEach(function (f) {
              if (src[f] == null) return;
              var v = src[f];
              if (!isNum(v) || v < 0) { errors.push('accounts.' + aid + '.' + f + ' 값 오류'); return; }
              dst[f] = v;
            });
            /* v48 — 올해 기실현 양도손익(원): 음수(손익통산 손실) 허용 · 현실적 범위(|v| ≤ 1e13)만. */
            if (src.ytdRealizedGainKrw != null) {
              var yv = src.ytdRealizedGainKrw;
              if (!isNum(yv) || Math.abs(yv) > 1e13) errors.push('accounts.' + aid + '.ytdRealizedGainKrw 값 오류');
              else dst.ytdRealizedGainKrw = yv;
            }
            if (src.ytdYear != null) {
              if (!isNum(src.ytdYear) || src.ytdYear % 1 !== 0 || src.ytdYear < 2000 || src.ytdYear > 2100) errors.push('accounts.' + aid + '.ytdYear 값 오류');
              else if (dst.ytdRealizedGainKrw != null) dst.ytdYear = src.ytdYear;
            }
            if (src.avgFxAll != null) {
              if (!isNum(src.avgFxAll) || src.avgFxAll < 0 || src.avgFxAll > 1e5) errors.push('accounts.' + aid + '.avgFxAll 값 오류');
              else if (src.avgFxAll > 0) dst.avgFxAll = src.avgFxAll;
            }
            if (src.ticker != null) {
              if (typeof src.ticker !== 'object' || Array.isArray(src.ticker)) errors.push('accounts.' + aid + '.ticker 형식 오류');
              else {
                Object.keys(src.ticker).forEach(function (ek) {
                  if (keys.indexOf(ek) < 0) { ignored.push('accounts.' + aid + '.ticker.' + ek); return; }
                  var t = src.ticker[ek];
                  if (typeof t !== 'string' || (ctx.coreTickers && ctx.coreTickers.indexOf(t) < 0)) { errors.push('accounts.' + aid + '.ticker.' + ek + ' 값 오류'); return; }
                  dst.ticker[ek] = t;
                });
              }
            }
            var at = src.priceAt && typeof src.priceAt === 'object' && !Array.isArray(src.priceAt) ? src.priceAt : {};
            Object.keys(at).forEach(function (ek) {
              if (dst.price[ek] == null || !BACKUP_ISO.test(String(at[ek]))) return;
              dst.priceAt = dst.priceAt || {};
              dst.priceAt[ek] = String(at[ek]);
            });
            /* 2027-01-02 P0 — 시세 입력 시각(UTC ISO). 있으면 그 입력이 속한 거래 세션을 달력으로 계산한다. */
            var atU = src.priceAtUtc && typeof src.priceAtUtc === 'object' && !Array.isArray(src.priceAtUtc) ? src.priceAtUtc : {};
            Object.keys(atU).forEach(function (ek) {
              if (dst.price[ek] == null || typeof atU[ek] !== 'string' || !isFinite(Date.parse(atU[ek]))) return;
              dst.priceAtUtc = dst.priceAtUtc || {};
              dst.priceAtUtc[ek] = atU[ek];
            });
            Object.keys(src).forEach(function (k) {
              if (['qty', 'price', 'avgCost', 'avgFx', 'costKrw', 'avgFxAll', 'ticker', 'priceAt', 'priceAtUtc', 'cash', 'addCash', 'minOrder', 'ytdRealizedGainKrw', 'ytdYear'].indexOf(k) < 0) ignored.push('accounts.' + aid + '.' + k);
            });
            cleanAcc[aid] = dst;
          });
          clean.state.accounts = cleanAcc;
        }
      }
      if (st.contrib != null) {
        if (typeof st.contrib !== 'object' || Array.isArray(st.contrib)) errors.push('contrib 형식 오류');
        else {
          var cleanC = {};
          Object.keys(st.contrib).forEach(function (aid) {
            if (!accById[aid]) { ignored.push('contrib.' + aid); return; }
            var v = st.contrib[aid];
            if (!isNum(v) || v < 0) { errors.push('contrib.' + aid + ' 값 오류'); return; }
            cleanC[aid] = v;
          });
          clean.state.contrib = cleanC;
        }
      }
      if (st.core != null) {
        if (typeof st.core !== 'object' || Array.isArray(st.core)) errors.push('core 형식 오류');
        else {
          var cleanCore = {};
          Object.keys(st.core).forEach(function (aid) {
            if (!accById[aid]) { ignored.push('core.' + aid); return; }
            var t = st.core[aid];
            if (t == null) return;
            if (typeof t !== 'string' || (ctx.coreTickers && ctx.coreTickers.indexOf(t) < 0)) { errors.push('core.' + aid + ' 값 오류'); return; }
            cleanCore[aid] = t;
          });
          clean.state.core = cleanCore;
        }
      }
      if (st.allocationEngine != null && st.allocationEngine !== 'legacy-excel' && st.allocationEngine !== 'unified-v26') {
        errors.push('allocationEngine 값 오류');
      }
      if (st.account != null && !accById[st.account]) { ignored.push('state.account'); delete clean.state.account; }
      if (st.view != null && ['today', 'cycle', 'backtest'].indexOf(st.view) < 0) { errors.push('view 값 오류'); }
    }
    var presets = payload.presets || {};
    if (typeof presets !== 'object' || Array.isArray(presets)) { errors.push('presets 형식 오류'); presets = {}; }
    var norm = typeof ctx.normalizePreset === 'function' ? ctx.normalizePreset : function (x, fb) { return x == null || x === '' ? fb : x; };
    if (presets.strategyPreset != null) clean.presets.strategyPreset = norm(presets.strategyPreset, null);
    if (presets.strategyDefault != null) clean.presets.strategyDefault = norm(presets.strategyDefault, null);
    Object.keys(presets).forEach(function (k) {
      if (k !== 'strategyPreset' && k !== 'strategyDefault') ignored.push('presets.' + k);
    });
    var beh = payload.behavior;
    if (beh != null) {
      var entries = Array.isArray(beh) ? beh : beh.entries;
      if (!Array.isArray(entries)) { errors.push('behavior 형식 오류'); }
      else {
        var cleanE = [];
        entries.forEach(function (e, i) {
          if (!e || typeof e !== 'object') { errors.push('behavior.entries[' + i + '] 형식 오류'); return; }
          if (typeof e.month !== 'string' || !/^\d{4}-\d{2}$/.test(e.month)) { errors.push('behavior.entries[' + i + '].month 형식 오류'); return; }
          if (e.action !== 'executed' && e.action !== 'skipped') { errors.push('behavior.entries[' + i + '].action 값 오류'); return; }
          var codes = BEHAVIOR_REASONS.map(function (r) { return r.code; });
          if (e.reasonCode != null && codes.indexOf(e.reasonCode) < 0) { errors.push('behavior.entries[' + i + '].reasonCode 값 오류'); return; }
          cleanE.push({ month: e.month, at: typeof e.at === 'string' ? e.at : null, action: e.action, reasonCode: e.reasonCode == null ? null : e.reasonCode, note: typeof e.note === 'string' ? e.note : '' });
        });
        clean.behavior = { schemaVersion: 1, entries: cleanE };
      }
    }
    return { errors: errors, warnings: warnings, ignored: ignored, clean: clean };
  }
  /** 5) 변경 미리보기용 diff. current: { state, presets, behavior } · payload: 백업 payload. */
  function diffBackupPayload(current, payload, ctx) {
    ctx = ctx || {};
    var accounts = ctx.accounts || [];
    var cur = current || {};
    var curState = cur.state || {};
    var curPresets = cur.presets || {};
    var nextState = (payload && payload.state) || {};
    var nextPresets = (payload && payload.presets) || {};
    var curBeh = (cur.behavior && cur.behavior.entries) || [];
    var nextBeh = (payload && payload.behavior && payload.behavior.entries) || [];
    var money = typeof ctx.money === 'function' ? ctx.money : function (curKey, v) { return String(v); };
    var fmtQty = function (v) { return String(Math.round(Number(v) * 10000) / 10000); };
    var signed = function (v) { return (v >= 0 ? '+' : '−') + fmtQty(Math.abs(v)); };
    /* 연도까지 함께 비교한다 — 같은 금액이라도 다른 해 실적이면 다른 값이다. */
    var ytdText = function (x) {
      if (x.ytdRealizedGainKrw == null) return '0원';
      return Math.round(Number(x.ytdRealizedGainKrw)).toLocaleString('ko-KR') + '원' + (x.ytdYear ? '(' + x.ytdYear + '년)' : '');
    };
    var hasInput = function (s) {
      if (!s || typeof s !== 'object') return false;
      if (Number(s.cash) > 0 || Number(s.addCash) > 0) return true;
      var q = s.qty || {};
      return Object.keys(q).some(function (k) { return Number(q[k]) > 0; });
    };
    var fmtContrib = function (acct, v) {
      if (v == null) return '—';
      if (acct.currency === 'USD') return '$' + Math.round(Number(v)).toLocaleString('en-US');
      return Number(v).toLocaleString('ko-KR') + '만원';
    };
    var pushContribCore = function (a, push) {
      var bc = curState.contrib && curState.contrib[a.id] != null ? Number(curState.contrib[a.id]) : null;
      var fc = nextState.contrib && nextState.contrib[a.id] != null ? Number(nextState.contrib[a.id]) : null;
      if (bc !== fc) push('contrib.' + a.id, '이번 달 신규 현금 ' + fmtContrib(a, bc) + ' → ' + fmtContrib(a, fc));
      var bcore = curState.core && curState.core[a.id] != null ? curState.core[a.id] : null;
      var fcore = nextState.core && nextState.core[a.id] != null ? nextState.core[a.id] : null;
      if (bcore !== fcore) push('core.' + a.id, 'CORE 티커 ' + (bcore || '미입력') + ' → ' + (fcore || '미입력'));
    };
    var out = { accounts: [], presets: [], rest: [], behavior: null, changes: [], totalChanges: 0, accountsChanged: 0, accountsUnchanged: 0, ignored: ctx.ignored || 0 };
    accounts.forEach(function (a) {
      var before = (curState.accounts && curState.accounts[a.id]) || null;
      var after = (nextState.accounts && nextState.accounts[a.id]) || null;
      var beforeIn = hasInput(before);
      var afterIn = hasInput(after);
      var changes = [];
      var push = function (field, text) { changes.push({ field: field, text: text }); };
      var curKey = a.currency || 'USD';
      if (afterIn && !beforeIn) {
        var nHold = Object.keys((after && after.qty) || {}).filter(function (k) { return Number(after.qty[k]) > 0; }).length;
        var cashTxt = Number(after.cash) > 0 ? ' · 현금 ' + money(curKey, after.cash) : '';
        var lines = '보유 ' + nHold + '종목' + cashTxt + ' (이전: 미입력)';
        push('accounts.' + a.id, lines);
        var extra = [['price', '현재가'], ['avgCost', '평단가'], ['avgFx', '매입 환율'], ['costKrw', '원화 취득단가'], ['ticker', '티커']].map(function (x) {
          var n = Object.keys((after && after[x[0]]) || {}).length;
          return n ? x[1] + ' ' + n + '개' : '';
        }).filter(Boolean);
        if (Number(after.addCash) > 0) extra.push('추가 투자금 ' + money(curKey, after.addCash));
        if (Number(after.minOrder) > 0) extra.push('최소 주문금액 ' + money(curKey, after.minOrder));
        if (Number(after.avgFxAll) > 0) extra.push('계좌 평균 매입 환율 ' + after.avgFxAll);
        if (after.ytdRealizedGainKrw != null) extra.push('기실현 양도손익 ' + ytdText(after));
        if (extra.length) push('accounts.' + a.id + '.extra', '함께 들어오는 값 — ' + extra.join(' · '));
        pushContribCore(a, push);
        out.accounts.push({ id: a.id, currency: curKey, status: 'new', changes: changes });
        out.totalChanges += changes.length;
        out.accountsChanged += 1;
        return;
      }
      if (beforeIn && !afterIn) {
        push('accounts.' + a.id, '보유·현금 입력을 비웁니다 (이전 입력 → 미입력)');
        pushContribCore(a, push);
        out.accounts.push({ id: a.id, currency: curKey, status: 'cleared', changes: changes });
        out.totalChanges += changes.length;
        out.accountsChanged += 1;
        return;
      }
      if (afterIn || beforeIn) {
        var b = before || {};
        var f = after || {};
        (a.etfs || []).forEach(function (e) {
          var k = e.key;
          var bq = (b.qty && b.qty[k] != null) ? Number(b.qty[k]) : 0;
          var fq = (f.qty && f.qty[k] != null) ? Number(f.qty[k]) : 0;
          if (bq !== fq) push('qty:' + k, k + ' 수량 ' + fmtQty(bq) + ' → ' + fmtQty(fq) + '주 (' + signed(fq - bq) + ')');
          var bp = b.price && b.price[k] != null ? Number(b.price[k]) : null;
          var fp = f.price && f.price[k] != null ? Number(f.price[k]) : null;
          if (bp !== fp) push('price:' + k, k + ' 현재가 ' + (bp == null ? '미입력' : money(curKey, bp)) + ' → ' + (fp == null ? '미입력' : money(curKey, fp)));
          var ba = b.avgCost && b.avgCost[k] != null ? Number(b.avgCost[k]) : null;
          var fa = f.avgCost && f.avgCost[k] != null ? Number(f.avgCost[k]) : null;
          if (ba !== fa) push('avgCost:' + k, k + ' 평단가 ' + (ba == null ? '미입력' : money(curKey, ba)) + ' → ' + (fa == null ? '미입력' : money(curKey, fa)));
          [['avgFx', '매입 환율', '원/달러'], ['costKrw', '원화 취득단가', '원']].forEach(function (x) {
            var bx = b[x[0]] && b[x[0]][k] != null ? Number(b[x[0]][k]) : null;
            var fx = f[x[0]] && f[x[0]][k] != null ? Number(f[x[0]][k]) : null;
            if (bx !== fx) push(x[0] + ':' + k, k + ' ' + x[1] + ' ' + (bx == null ? '미입력' : bx.toLocaleString('ko-KR') + x[2]) + ' → ' + (fx == null ? '미입력' : fx.toLocaleString('ko-KR') + x[2]));
          });
          var bt = b.ticker && b.ticker[k] != null ? b.ticker[k] : null;
          var ft = f.ticker && f.ticker[k] != null ? f.ticker[k] : null;
          if (bt !== ft) push('ticker:' + k, k + ' 티커 ' + (bt || '미입력') + ' → ' + (ft || '미입력'));
        });
        ['cash', 'addCash', 'minOrder'].forEach(function (field) {
          var bv = b[field] != null ? Number(b[field]) : 0;
          var fv = f[field] != null ? Number(f[field]) : 0;
          if (bv !== fv) {
            var label = field === 'cash' ? '현금 잔액' : field === 'addCash' ? '추가 투자금' : '최소 주문금액';
            push(field, label + ' ' + money(curKey, bv) + ' → ' + money(curKey, fv));
          }
        });
        /* v48 — 올해 기실현 양도손익(원). */
        if (ytdText(b) !== ytdText(f)) push('ytdRealizedGainKrw', '올해 기실현 양도손익 ' + ytdText(b) + ' → ' + ytdText(f));
        var bfx = Number(b.avgFxAll) || 0;
        var ffx = Number(f.avgFxAll) || 0;
        if (bfx !== ffx) push('avgFxAll', '계좌 평균 매입 환율 ' + (bfx || '미입력') + ' → ' + (ffx || '미입력'));
      }
      pushContribCore(a, push);
      var status = changes.length ? 'changed' : 'unchanged';
      if (changes.length) { out.totalChanges += changes.length; out.accountsChanged += 1; } else out.accountsUnchanged += 1;
      out.accounts.push({ id: a.id, currency: curKey, status: status, changes: changes });
    });
    /* 백업에 없는 전략·기록은 복원해도 그대로 남는다 — 미리보기도 '변경 없음'으로 센다. */
    [['strategyPreset', '보는 전략'], ['strategyDefault', '기본 전략']].forEach(function (x) {
      var to = nextPresets[x[0]];
      if (to != null && to !== (curPresets[x[0]] || null)) out.presets.push({ field: x[0], text: x[1] + ' ' + (curPresets[x[0]] || '—') + ' → ' + to });
    });
    out.totalChanges += out.presets.length;
    Object.keys(BACKUP_REST).forEach(function (k) {
      var f = BACKUP_REST[k];
      var from = curState[k] == null ? f.empty : curState[k];
      var to = nextState[k] == null ? f.empty : nextState[k];
      if (canonicalJson(from) === canonicalJson(to)) return;
      var a = f.count(from);
      var b = f.count(to);
      out.rest.push({ field: k, text: f.label + ' ' + (a === b ? a + ' — 내용이 바뀝니다' : a + ' → ' + b) });
    });
    out.totalChanges += out.rest.length;
    var hasBeh = Boolean(payload && payload.behavior && payload.behavior.entries);
    out.behavior = { from: curBeh.length, to: hasBeh ? nextBeh.length : curBeh.length, changed: hasBeh && canonicalJson(curBeh) !== canonicalJson(nextBeh) };
    if (out.behavior.changed) out.totalChanges += 1;
    out.maxAccountChanges = out.accounts.reduce(function (m, x) { return Math.max(m, x.changes.length); }, 0);
    return out;
  }
  /** dirty flag 서명 — 보유·금액·전략의 내용 지문. 마지막 내보내기 서명과 다르면 dirty. */
  function backupSignature(stateObj, presets) {
    var s = stateObj || {};
    return sha256Hex(canonicalJson({
      accounts: s.accounts || {},
      contrib: s.contrib || {},
      core: s.core || {},
      macro: Object.assign({ us: {}, kr: {} }, s.macro),
      manualStage: s.manualStage || null,
      evacuation: s.evacuation || null,
      creditSpread: s.creditSpread == null ? null : s.creditSpread,
      presets: presets || {},
    }));
  }
  function stateHasUserInput(stateObj) {
    var a = (stateObj && stateObj.accounts) || {};
    return Object.keys(a).some(function (id) {
      var s = a[id] || {};
      if (Number(s.cash) > 0 || Number(s.addCash) > 0) return true;
      var q = s.qty || {};
      return Object.keys(q).some(function (k) { return Number(q[k]) > 0; });
    });
  }
  /** 1차 dirty flag + 2차 월 리마인드 → 배너 하나로 단일화(제미나이 메모 ①). */
  function computeBackupBanner(meta, sig, hasInput, month) {
    var m = meta || {};
    var dirty = Boolean(hasInput) && (!m.lastExportAt || m.lastExportSig !== sig);
    var reminder = Boolean(hasInput) && Boolean(month) && m.lastReminderMonth !== month && m.reminderDismissedMonth !== month;
    return { show: dirty || reminder, dirty: dirty, reminder: reminder, month: month || null };
  }
  function behaviorNormalize(raw) {
    var out = { schemaVersion: 1, entries: [] };
    if (!raw || typeof raw !== 'object') return out;
    var list = Array.isArray(raw) ? raw : raw.entries;
    if (!Array.isArray(list)) return out;
    list.forEach(function (e) {
      if (!e || typeof e !== 'object' || !/^\d{4}-\d{2}$/.test(String(e.month || ''))) return;
      if (e.action !== 'executed' && e.action !== 'skipped') return;
      out.entries.push({ month: e.month, at: e.at || null, action: e.action, reasonCode: e.reasonCode == null ? null : e.reasonCode, note: typeof e.note === 'string' ? e.note : '' });
    });
    return out;
  }
  /** 월 1건 — 같은 달 항목이 있으면 덮어쓴다(월 1건, 수정 가능). */
  function behaviorRecord(log, entry) {
    var base = behaviorNormalize(log);
    var items = base.entries.filter(function (e) { return e.month !== entry.month; });
    items.push({ month: entry.month, at: entry.at || null, action: entry.action, reasonCode: entry.action === 'skipped' ? (entry.reasonCode || 'OTHER') : null, note: entry.note || '' });
    items.sort(function (a, b) { return a.month < b.month ? -1 : a.month > b.month ? 1 : 0; });
    return { schemaVersion: 1, entries: items };
  }
  /** 요약 — 사전 계획된 중단(PLANNED_PAUSE)은 분모(관측 대상 달)에서 뺀다. 비율(%) 같은 헤드라인 없음. */
  function behaviorSummary(raw) {
    var log = behaviorNormalize(raw);
    var months = {};
    log.entries.forEach(function (e) { months[e.month] = e; });
    var allMonths = Object.keys(months).sort();
    var planned = allMonths.filter(function (m) { return months[m].reasonCode === 'PLANNED_PAUSE'; });
    var observed = allMonths.filter(function (m) { return planned.indexOf(m) < 0; });
    var recordedObserved = observed.filter(function (m) { return months[m] && months[m].action; });
    return {
      recorded: recordedObserved.length,
      observed: observed.length,
      plannedPaused: planned.length,
      total: allMonths.length,
      text: '기록 있는 달 ' + recordedObserved.length + '/' + observed.length + ' (계획 중단 ' + planned.length + '개 제외) — 비공개·이 기기만',
      entries: log.entries,
    };
  }
  /** 적용 트랜잭션 — ① 직전 스냅샷 저장 ② 적용 ③ 어느 단계든 예외면 스냅샷으로 자동 복구.
   *  hooks: { now, savePre(pre), apply(clean), restore(pre) } */
  function applyBackupTransaction(clean, currentSnapshot, hooks) {
    hooks = hooks || {};
    var snap = currentSnapshot || {};
    var pre = { at: snap.at || hooks.now || null, state: snap.state, presets: snap.presets || {}, behavior: snap.behavior || null };
    var preText = JSON.stringify(pre);
    try {
      if (hooks.savePre) hooks.savePre(pre);
      hooks.apply(clean);
      return { ok: true, pre: pre };
    } catch (e) {
      var restored = pre;
      try { restored = JSON.parse(preText); } catch (e2) { restored = pre; }
      try { if (hooks.restore) hooks.restore(restored); } catch (e3) { /* 복구도 실패하면 caller 가 보고한다 */ }
      return { ok: false, code: 'APPLY_FAILED', message: String((e && e.message) || e), pre: restored };
    }
  }
  /* ---- V45-BACKUP-CORE-END ---- */

  /* ---------------- v45 3-2 — G-1 주문 상단 데이터 신선도 게이트 (표시 전용 · 순수 함수) ----------------
   * 설계서 §3.1. 이 게이트는 표시 전용이다 — 엔진 입력(state.asOf·dataQuality)을 바꾸지 않고
   * **오늘 날짜(nowMs·todayISO)** 로 따로 판정한다. 거래소 달력 = window.MCR.marketCalendars. */
  /* ---- V45-FRESH-GATE-START ---- */
  var FG_GRACE_MS = 2 * 3600 * 1000;
  var FG_BUILT_AT_MAX_H = 24;
  var FG_CUTOFF_BUFFER_MIN = 15;
  var FG_WATCH_FACTOR = 1.5;
  var FG_MANUAL_ALLOW_DAYS = 45;
  var FG_FUND_ALLOW_DAYS = 45;
  var FG_LEVEL_RANK = { ok: 0, info: 0, warn: 1, wait: 2, stale: 3, unknown: 4 };

  function fgParts(ms, tz) {
    var dtf = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    var p = {};
    dtf.formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; });
    return { year: Number(p.year), month: Number(p.month), day: Number(p.day), hour: Number(p.hour) % 24, minute: Number(p.minute), second: Number(p.second), date: p.year + '-' + p.month + '-' + p.day };
  }
  function fgTzOffsetMs(ms, tz) {
    var p = fgParts(ms, tz);
    var asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    return asUtc - Math.floor(ms / 1000) * 1000;
  }
  /** 거래소 현지 벽시계(dateISO + hhmm) → UTC 밀리초. DST 는 그 시점 오프셋으로 계산한다. */
  function fgZonedToUtc(dateISO, hhmm, tz) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateISO));
    var hm = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm));
    if (!m || !hm) return NaN;
    var guess = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(hm[1]), Number(hm[2]), 0);
    var off1 = fgTzOffsetMs(guess, tz);
    var t1 = guess - off1;
    var off2 = fgTzOffsetMs(t1, tz);
    return guess - off2;
  }
  function fgAddDays(dateISO, n) {
    var d = new Date(dateISO + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function fgIsWeekend(dateISO) {
    var w = new Date(dateISO + 'T00:00:00Z').getUTCDay();
    return w === 0 || w === 6;
  }
  function fgExchange(cal, exchange) {
    return cal && cal.exchanges ? cal.exchanges[exchange] || null : null;
  }
  function fgYearTable(cal, exchange, year) {
    var ex = fgExchange(cal, exchange);
    if (!ex || !ex.years) return null;
    return ex.years[String(year)] || null;
  }
  /** 거래일인가 — true/false, 그 해 달력이 없거나 불완전(complete!==true)이면 null(미확인). */
  function fgIsSession(cal, exchange, dateISO) {
    if (fgIsWeekend(dateISO)) return false;
    var yt = fgYearTable(cal, exchange, dateISO.slice(0, 4));
    if (!yt || yt.complete !== true) return null;
    return !(yt.holidays || []).some(function (h) { return String(h && h.date ? h.date : h) === dateISO; });
  }
  function fgCloseLocal(cal, exchange, dateISO) {
    var ex = fgExchange(cal, exchange);
    if (!ex) return null;
    var yt = fgYearTable(cal, exchange, dateISO.slice(0, 4));
    var early = yt && yt.earlyClose ? yt.earlyClose.filter(function (e) { return e && e.date === dateISO; })[0] : null;
    return early && early.closeLocal ? early.closeLocal : ex.sessionCloseLocal || '16:00';
  }
  /** 그 세션의 마감 컷오프 UTC(마감 + 15분 — data/backtest.json meta.freshness.rule 과 같은 규칙). */
  function fgCutoffUtc(cal, exchange, dateISO) {
    var ex = fgExchange(cal, exchange);
    if (!ex) return NaN;
    var close = fgCloseLocal(cal, exchange, dateISO);
    return fgZonedToUtc(dateISO, close, ex.timezone || 'UTC') + FG_CUTOFF_BUFFER_MIN * 60000;
  }
  /** 직전 확정 세션(expectedSession) = (거래일 d, 컷오프 ≤ now) 인 가장 늦은 d.
   *  그 해(거래소 현지 날짜 기준) 달력이 없거나 complete!==true 면 UNKNOWN(달력 미확인). */
  function fgExpectedSession(cal, exchange, nowMs) {
    var ex = fgExchange(cal, exchange);
    if (!ex) return { status: 'UNKNOWN', date: null, exchange: exchange, reason: '거래소 달력 없음(' + exchange + ')' };
    var local = fgParts(nowMs, ex.timezone || 'UTC').date;
    var y = local.slice(0, 4);
    var yt = fgYearTable(cal, exchange, y);
    if (!yt || yt.complete !== true) {
      return { status: 'UNKNOWN', date: null, exchange: exchange, reason: exchange + ' ' + y + ' 거래일 달력 미확인' };
    }
    for (var i = 0; i < 40; i += 1) {
      var d = fgAddDays(local, -i);
      var isS = fgIsSession(cal, exchange, d);
      if (isS === null) {
        return { status: 'UNKNOWN', date: null, exchange: exchange, reason: exchange + ' ' + d.slice(0, 4) + ' 거래일 달력 미확인' };
      }
      if (!isS) continue;
      var cutoff = fgCutoffUtc(cal, exchange, d);
      if (cutoff <= nowMs) return { status: 'OK', date: d, cutoffUtc: cutoff, exchange: exchange };
    }
    return { status: 'UNKNOWN', date: null, exchange: exchange, reason: exchange + ' 직전 확정 세션을 달력에서 찾지 못함' };
  }
  /** (fromExcl, toIncl] 사이의 거래일 수. 달력 미확인이면 null. */
  function fgSessionsBetween(cal, exchange, fromExcl, toIncl) {
    if (!fromExcl || !toIncl) return null;
    if (toIncl <= fromExcl) return 0;
    var n = 0;
    var d = fromExcl;
    var guard = 0;
    while (d < toIncl && guard < 400) {
      d = fgAddDays(d, 1);
      guard += 1;
      var s = fgIsSession(cal, exchange, d);
      if (s === null) return null;
      if (s) n += 1;
    }
    return n;
  }
  /** (fromExcl, toIncl] 의 휴장일(평일) 목록 — '12/31 휴장' 설명용. */
  function fgHolidaysBetween(cal, exchange, fromExcl, toIncl) {
    var out = [];
    if (!fromExcl || !toIncl) return out;
    var d = fromExcl;
    var guard = 0;
    while (d < toIncl && guard < 400) {
      d = fgAddDays(d, 1);
      guard += 1;
      if (fgIsWeekend(d)) continue;
      var s = fgIsSession(cal, exchange, d);
      if (s === false) out.push(d);
    }
    return out;
  }
  /** 환율 자료 판정 — 신선도 게이트와 미국 직투 매도 보류가 **같은 기준**을 쓴다(2027-01-02 P1).
   *  비교 대상은 주문 기준가의 직접 입력 날짜가 아니라, 달력으로 구한 직전 확정 미국 거래일(XNYS)이다.
   *  월요일 낮에 넣은 수동가(미국 날짜 월요일) 하나 때문에 금요일 환율이 '낡음'으로 보이고 VOO 매도가 막히던 불일치를 없앤다.
   *  반환: { status:'ok'|'wait'|'stale'|'unknown'|'bad-rate', lag, expectedDate, cutoffUtc, graceUntil } */
  function fgFxStatus(cal, fxLastDate, fxRate, nowMs, graceMs) {
    var g = graceMs != null ? graceMs : FG_GRACE_MS;
    if (typeof fxRate !== 'number' || !isFinite(fxRate) || !(fxRate > 0)) {
      return { status: 'bad-rate', lag: null, expectedDate: null, cutoffUtc: NaN, graceUntil: NaN };
    }
    var exp = fgExpectedSession(cal, 'XNYS', nowMs);
    if (!exp || exp.status !== 'OK' || !exp.date || !fxLastDate) {
      return { status: 'unknown', lag: null, expectedDate: exp && exp.date ? exp.date : null, cutoffUtc: exp && exp.cutoffUtc, graceUntil: NaN };
    }
    var lag = fgSessionsBetween(cal, 'XNYS', fxLastDate, exp.date);
    if (lag == null) return { status: 'unknown', lag: null, expectedDate: exp.date, cutoffUtc: exp.cutoffUtc, graceUntil: NaN };
    if (lag <= 0) return { status: 'ok', lag: 0, expectedDate: exp.date, cutoffUtc: exp.cutoffUtc, graceUntil: NaN };
    var graceUntil = exp.cutoffUtc + g;
    return { status: nowMs <= graceUntil ? 'wait' : 'stale', lag: lag, expectedDate: exp.date, cutoffUtc: exp.cutoffUtc, graceUntil: graceUntil };
  }
  /** 입력 시각(UTC ms)이 속한 '진행 중이던 거래 세션'의 날짜 — 컷오프(마감 + 15분)가 입력 시각보다 뒤인 첫 거래일.
   *  예: 토요일 01:00 KST(미국 금요일 장중) 입력 → 금요일 세션. 금요일 장 마감 뒤 입력 → 다음 거래일(월요일) 세션.
   *  같은 세션의 확정 종가가 나중에 들어오면 그 종가가 이 수동 입력을 이긴다(2027-01-02 P0). 달력을 확인할 수 없으면 null. */
  function fgInputSessionDate(cal, exchange, inputMs) {
    if (!isFinite(inputMs)) return null;
    var ex = fgExchange(cal, exchange);
    if (!ex) return null;
    var local = fgParts(inputMs, ex.timezone || 'UTC').date;
    for (var i = 0; i < 60; i += 1) {
      var d = fgAddDays(local, i);
      var isS = fgIsSession(cal, exchange, d);
      if (isS === null) return null;
      if (!isS) continue;
      var cutoff = fgCutoffUtc(cal, exchange, d);
      if (isFinite(cutoff) && cutoff > inputMs) return d;
    }
    return null;
  }
  /** 지금 내는 미국 주식 주문이 어느 해 양도소득이 되는지 — 해는 판 날이 아니라 **국내 결제일**로 나뉜다.
   *  체결: 다음 미국 정규장(장중이면 오늘). 결제: 미국은 체결 다음 거래일, 국내는 그다음 한국 영업일.
   *  2026년 증권사 공지(현지 12/29 체결 → 12/31 국내 결제)와 같은 셈이다. 현지 12/30 체결분처럼 미국 결제는 올해, 국내 결제는
   *  내년인 날은 boundary:true — 증권사마다 다르게 안내하므로 어느 해로 볼지 정하지 않는다. */
  function fgUsTaxYear(nowMs, cal) {
    var isUs = function (d) { var s = fgIsSession(cal, 'XNYS', d); return s === null ? !fgIsWeekend(d) : s; };
    /* 한국 영업일 — 거래소는 12/31 에 쉬지만 결제(은행·예탁원)는 한다 */
    var isKr = function (d) {
      if (fgIsWeekend(d) || d.slice(5) === '01-01') return false;
      if (d.slice(5) === '12-31') return true;
      var s = fgIsSession(cal, 'XKRX', d);
      return s === null ? true : s;
    };
    var next = function (d, ok) { do { d = fgAddDays(d, 1); } while (!ok(d)); return d; };
    var p = fgParts(nowMs, 'America/New_York');
    var hhmm = (p.hour < 10 ? '0' : '') + p.hour + ':' + (p.minute < 10 ? '0' : '') + p.minute;
    var trade = isUs(p.date) && hhmm < (fgCloseLocal(cal, 'XNYS', p.date) || '16:00') ? p.date : next(p.date, isUs);
    var usSettle = next(trade, isUs);
    var krSettle = next(usSettle, isKr);
    return { year: Number(krSettle.slice(0, 4)), tradeDate: trade, settleDate: krSettle, boundary: usSettle.slice(0, 4) !== krSettle.slice(0, 4) };
  }
  function fgDaysBetween(fromISO, toISO) {
    var a = Date.parse(String(fromISO).slice(0, 10) + 'T00:00:00Z');
    var b = Date.parse(String(toISO).slice(0, 10) + 'T00:00:00Z');
    if (!isFinite(a) || !isFinite(b)) return null;
    return Math.round((b - a) / 86400000);
  }
  function fgMonthDiff(fromYM, toYM) {
    var a = /^(\d{4})-(\d{2})/.exec(String(fromYM || ''));
    var b = /^(\d{4})-(\d{2})/.exec(String(toYM || ''));
    if (!a || !b) return null;
    return (Number(b[1]) - Number(a[1])) * 12 + (Number(b[2]) - Number(a[2]));
  }
  function fgMmdd(iso) {
    var m = /^\d{4}-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? Number(m[1]) + '/' + Number(m[2]) : String(iso || '—');
  }
  function fgClockText(iso) {
    var s = String(iso || '');
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(s);
    if (!m) return s || '—';
    return Number(m[2]) + '-' + Number(m[3]) + ' ' + m[4] + ':' + m[5];
  }
  /**
   * G-1 신선도 게이트 판정.
   * ctx = { nowMs, calendar, accountId, market('us'|'kr'), priceEnd, closes:{XNYS,XKRX},
   *         builtAt, indicatorsAutoFailed, dqRows, fundamentalRows, cycleUs, cycleKr, todayISO,
   *         fxLastDate, fxRate, fxInOrders(미국 직투 과세 매도 계산에 환율이 쓰이는 계좌인지), currency('USD'|'KRW'),
   *         priceSource: {type:'quotes'|'saved'|'fixture', asOf, exchange:'XNYS'|'XKRX', name, ignored} 또는 그 배열,
   *         usesSignals(완전 고정 전략이면 false), graceMs }
   * 반환: { state:'ok'|'wait'|'stale'|'unknown', mask, hasWarn, items:[{key,level,mask,text,short}], reasons:[text], summary }
   */
  function evaluateFreshGate(ctx) {
    ctx = ctx || {};
    var cal = ctx.calendar || null;
    var nowMs = ctx.nowMs != null ? ctx.nowMs : Date.now();
    var graceMs = ctx.graceMs != null ? ctx.graceMs : FG_GRACE_MS;
    var exch = ctx.market === 'kr' ? 'XKRX' : 'XNYS';
    var otherExch = exch === 'XNYS' ? 'XKRX' : 'XNYS';
    var items = [];
    var add = function (key, level, text, short, mask, scope) {
      items.push({ key: key, level: level, text: text, short: short || text, mask: Boolean(mask), scope: scope || null });
    };
    var exp = fgExpectedSession(cal, exch, nowMs);
    var expOther = fgExpectedSession(cal, otherExch, nowMs);
    var closes = ctx.closes || {};
    var fxClose = closes[exch] || null;

    /* #1 종가 기준일 지연 */
    if (exp.status !== 'OK') {
      add('close', 'unknown', exp.reason || '거래일 달력 미확인', '거래일 달력 미확인', true);
    } else {
      var priceEnd = ctx.priceEnd || null;
      var lag = fgSessionsBetween(cal, exch, priceEnd, exp.date);
      if (lag == null) {
        add('close', 'unknown', (priceEnd || '—') + ' 종가 기준일을 달력으로 계산할 수 없음', '달력 미확인', true);
      } else if (lag <= 0) {
        add('close', 'ok', (exch === 'XNYS' ? '미국' : '한국') + ' 종가 ' + priceEnd, (exch === 'XNYS' ? '미국' : '한국') + ' 종가 ' + priceEnd);
      } else if (nowMs <= exp.cutoffUtc + graceMs) {
        add('close', 'wait', '자동수집 반영 대기 — 마지막 확정 거래일 ' + exp.date + ' · 종가 기준일 ' + priceEnd + '(' + lag + '거래일 지연, 컷오프 + 2시간 유예 중)', '자동수집 반영 대기', true);
      } else {
        add('close', 'stale', (exch === 'XNYS' ? '미국' : '한국') + ' 종가 기준일 ' + priceEnd + ' · 마지막 확정 거래일 ' + exp.date + ' → ' + lag + '거래일 지연 (유예 2시간 초과)', '종가 ' + lag + '거래일 지연', true);
      }
    }

    /* #2 자동수집 최근 성공(24시간 기준 — 기존 freshNotice 와 같은 경계) */
    var builtMs = ctx.builtAt ? Date.parse(ctx.builtAt) : NaN;
    if (!ctx.indicatorsAutoFailed && !isFinite(builtMs)) {
      add('builtAt', 'stale', '자동수집 기록(meta.builtAt) 없음 — 최신 확정 종가를 확인할 수 없음', '자동수집 기록 없음', true);
    } else {
      var hours = (nowMs - builtMs) / 3600000;
      if (!isFinite(hours)) add('builtAt', 'stale', '자동수집 기록 시각을 읽을 수 없음', '자동수집 시각 오류', true);
      else if (hours > FG_BUILT_AT_MAX_H) add('builtAt', 'stale', '자동수집 마지막 성공 ' + fgClockText(ctx.builtAt) + ' UTC — 기준 24시간 초과', '자동수집 24시간 초과', true);
      else add('builtAt', 'ok', '자동수집 ' + fgClockText(ctx.builtAt) + ' UTC', '자동수집 ' + String(ctx.builtAt).slice(5, 10).replace('-', '-') + ' ' + String(ctx.builtAt).slice(11, 16));
      if (Number(ctx.indicatorsAutoFailed) > 0) add('builtAt', 'warn', '자동수집 실패 지표 ' + ctx.indicatorsAutoFailed + '개', '자동수집 실패 ' + ctx.indicatorsAutoFailed + '개');
    }

    /* #3 한·미 거래일 불일치 — 안내 배지(차단 아님) */
    if (exp.status === 'OK' && expOther.status === 'OK' && exp.date !== expOther.date) {
      var usD = exch === 'XNYS' ? exp.date : expOther.date;
      var krD = exch === 'XKRX' ? exp.date : expOther.date;
      var lateEx = usD > krD ? 'XKRX' : 'XNYS';
      var gap = fgHolidaysBetween(cal, lateEx, usD > krD ? krD : usD, usD > krD ? usD : krD);
      var gapTxt = gap.length ? ' (' + gap.map(fgMmdd).join('·') + ' 휴장)' : '';
      add('mismatch', 'warn', '한·미 거래일 다름 — 미국 ' + fgMmdd(usD) + ' 정상 거래일 · 한국 ' + fgMmdd(krD) + ' 마지막 거래일' + gapTxt, '한·미 거래일 다름');
    }

    /* 완전 고정 전략은 지표·Fundamental 을 계산에 쓰지 않는다. 낡아도 주문 숫자를 가리지 않고 알리기만 한다. */
    var addSignal = function (key, level, text, short, mask) {
      if (ctx.usesSignals === false && level !== 'ok') add(key, 'info', text + ' · 지금 전략은 쓰지 않는 값', short + '(미사용)');
      else add(key, level, text, short, mask);
    };

    /* #5 수동지표 경과일 (ISM 3종·수출) — 엔진 asOf(고정) 대신 오늘 날짜로 다시 계산한다 */
    var today = ctx.todayISO || new Date(nowMs).toISOString().slice(0, 10);
    var manualRows = (ctx.dqRows || []).filter(function (r) { return r && r.auto === false && r.obsDate; });
    if (manualRows.length) {
      var worst = { level: 'ok', elapsed: -1, allow: FG_MANUAL_ALLOW_DAYS, row: null };
      manualRows.forEach(function (r) {
        var allow = Number(r.allowDays) || FG_MANUAL_ALLOW_DAYS;
        var elapsed = fgDaysBetween(r.obsDate, today);
        if (elapsed == null) return;
        var lv = elapsed > allow * FG_WATCH_FACTOR ? 'stale' : elapsed > allow ? 'warn' : 'ok';
        if (FG_LEVEL_RANK[lv] > FG_LEVEL_RANK[worst.level] || (FG_LEVEL_RANK[lv] === FG_LEVEL_RANK[worst.level] && elapsed > worst.elapsed)) {
          worst = { level: lv, elapsed: elapsed, allow: allow, row: r };
        }
      });
      if (worst.row) {
        var r = worst.row;
        var nm = r.id && r.id.indexOf('us-') === 0 && ['us-1', 'us-2', 'us-3'].indexOf(r.id) > -1 ? 'ISM 3종' : (r.label || r.id);
        var base = nm + ' D+' + worst.elapsed + '/' + worst.allow;
        if (worst.level === 'stale') addSignal('manual', 'stale', '수동지표 ' + base + ' — 오래됨 (허용 ' + worst.allow + '일 초과)', base + ' 오래됨', true);
        else if (worst.level === 'warn') addSignal('manual', 'warn', '수동지표 ' + base + ' — 허용일 경과(WATCH 구간)', base, true);
        else if (worst.elapsed === worst.allow) add('manual', 'ok', '수동지표 ' + base + ' — 허용일 경계(아직 FRESH, D+' + (worst.allow + 1) + '부터 WATCH)', base + ' 경계');
        else add('manual', 'ok', '수동지표 ' + base + ' (허용 안)', base);
      }
    }

    /* #6 Fundamental Gates 경과일 — updateDate null 은 상시 '미집계/미적용' 표시(차단 아님) */
    var frows = (ctx.fundamentalRows || []).filter(function (x) { return x && x.updateDate; });
    if (frows.length) {
      var latest = frows.map(function (x) { return x.updateDate; }).sort().slice(-1)[0];
      var fdays = fgDaysBetween(latest, today);
      if (fdays != null) {
        if (fdays > FG_FUND_ALLOW_DAYS * FG_WATCH_FACTOR) addSignal('fundamental', 'stale', 'Fundamental Gates 기준일 ' + latest + ' — D+' + fdays + '/' + FG_FUND_ALLOW_DAYS + ' (오래됨)', 'Fundamental D+' + fdays + '/' + FG_FUND_ALLOW_DAYS, true);
        else if (fdays > FG_FUND_ALLOW_DAYS) addSignal('fundamental', 'warn', 'Fundamental Gates 기준일 ' + latest + ' — D+' + fdays + '/' + FG_FUND_ALLOW_DAYS + ' (허용일 경과)', 'Fundamental D+' + fdays + '/' + FG_FUND_ALLOW_DAYS);
        else add('fundamental', 'ok', 'Fundamental Gates 기준일 ' + latest + ' — D+' + fdays + '/' + FG_FUND_ALLOW_DAYS, 'Fundamental D+' + fdays + '/' + FG_FUND_ALLOW_DAYS);
      }
    }

    /* #7 사이클 기준월 — ≥2개월 경고(차단 아님) */
    var curYM = String(today).slice(0, 7);
    var cyDiff = [];
    if (ctx.cycleUs) cyDiff.push({ name: '미국', asOf: ctx.cycleUs, d: fgMonthDiff(ctx.cycleUs, curYM) });
    if (ctx.cycleKr) cyDiff.push({ name: '한국', asOf: ctx.cycleKr, d: fgMonthDiff(ctx.cycleKr, curYM) });
    if (cyDiff.length) {
      var maxD = cyDiff.reduce(function (m, x) { return x.d != null && x.d > m ? x.d : m; }, 0);
      var cyTxt = '사이클 기준월 ' + cyDiff.map(function (x) { return x.name + ' ' + x.asOf; }).join(' · ');
      if (maxD >= 2) add('cycle', 'warn', cyTxt + ' — ' + maxD + '개월 전 기준(발표 시차 2~4주) · 판정은 기준월 데이터 기준', cyTxt + ' (' + maxD + '개월 전)');
      else add('cycle', 'ok', cyTxt, cyTxt);
    }

    /* #8 환율 기준일 — 미국 직투(과세) 매도 수량은 원화 평가차익 = 현재가×환율 − 원화 취득가로 계산한다.
     * 환율이 낡았거나 관측일을 모르면 그 매도와 매도대금을 쓰는 재매수를 보류한다.
     * 가림 범위는 '환율에 의존하는 미국 직투 매도·재투자'(scope:'sell')뿐이다 — 고정 현금으로 사는 신규 매수까지
     * 가리지 않는다(2027-01-02 P1). 매도 수량은 주문 계획(buildHybridSellPlan sellBlock)이 아예 만들지 않는다. */
    var fxInOrders = ctx.fxInOrders != null ? Boolean(ctx.fxInOrders) : ctx.accountId === 'us-direct';
    var usExp = exch === 'XNYS' ? exp : expOther;
    var fxAmt = typeof ctx.fxRate === 'number' && isFinite(ctx.fxRate) && ctx.fxRate > 0 ? ' ' + ctx.fxRate.toLocaleString('ko-KR') + '원' : '';
    var fxS = fgFxStatus(cal, ctx.fxLastDate, ctx.fxRate, nowMs, graceMs);
    if (fxS.status === 'ok') {
      add('fx', 'ok', '환율 ' + ctx.fxLastDate + fxAmt, '환율 ' + ctx.fxLastDate + fxAmt);
    } else if (fxS.status === 'bad-rate') {
      if (fxInOrders) add('fx', 'stale', '환율 값이 올바르지 않습니다(' + String(ctx.fxRate == null ? '없음' : ctx.fxRate) + ') — 미국 직투 매도 수량을 보류합니다', '환율 값 오류', true, 'sell');
      else add('fx', 'warn', '환율 값을 읽을 수 없습니다', '환율 값 오류');
    } else if (fxS.status === 'unknown') {
      var fxNoDate = !ctx.fxLastDate;
      if (fxInOrders) {
        add('fx', 'stale',
          fxNoDate
            ? '환율' + fxAmt + '의 관측일을 확인할 수 없음 — 미국 직투 매도 수량을 보류합니다'
            : '환율 ' + ctx.fxLastDate + fxAmt + ' 기준일을 거래일 달력으로 확인할 수 없음 — 미국 직투 매도 수량을 보류합니다',
          fxNoDate ? '환율 관측일 확인 불가' : '환율 확인 불가', true, 'sell');
      } else if (fxNoDate) add('fx', 'warn', '환율의 관측일을 확인할 수 없음', '환율 관측일 확인 불가');
      else add('fx', 'warn', '환율 ' + ctx.fxLastDate + fxAmt, '환율 ' + ctx.fxLastDate + fxAmt);
    } else if (fxS.status === 'wait') {
      if (fxInOrders) add('fx', 'wait', '환율 ' + ctx.fxLastDate + fxAmt + ' 기준 — 자동수집 반영 대기(마지막 미국 거래일 ' + fxS.expectedDate + ') · 미국 직투 매도 수량을 보류합니다', '환율 반영 대기', true, 'sell');
      else add('fx', 'warn', '환율 ' + ctx.fxLastDate + fxAmt + ' 기준(낡음)', '환율 ' + ctx.fxLastDate + '(낡음)');
    } else if (fxS.status === 'stale') {
      if (fxInOrders) add('fx', 'stale', '환율 ' + ctx.fxLastDate + fxAmt + ' 기준(낡음) — ' + fxS.lag + '거래일 지남 · 미국 직투 과세 매도 수량 계산에 쓰이므로 매도와 그 대금을 쓰는 주문을 보류합니다', '환율 ' + ctx.fxLastDate + '(낡음)', true, 'sell');
      else add('fx', 'warn', '환율 ' + ctx.fxLastDate + fxAmt + ' 기준(낡음)', '환율 ' + ctx.fxLastDate + '(낡음)');
    } else if (fxInOrders) {
      add('fx', 'stale', '환율' + fxAmt + '의 관측일을 확인할 수 없음 — 미국 직투 매도 수량을 보류합니다', '환율 관측일 확인 불가', true, 'sell');
    }

    /* #9 주문 기준가 원천 — 비수정 종가 quotes 면 그 기준일 지연을 보고, 픽스처(2026-11-27)면 낡음 */
    var priceItem = function (ps) {
      if (ps.type === 'saved') {
        if (!ps.asOf) return ['warn', '주문 기준가 직접 입력(입력 날짜 없음) — 날짜 없는 입력가는 쓰지 않고 자동 기준가로 계산합니다', '기준가 직접 입력(날짜 없음)'];
        var sExp = ps.exchange && ps.exchange !== exch ? expOther : exp;
        var sLag = sExp.status === 'OK' ? fgSessionsBetween(cal, sExp.exchange, ps.asOf, sExp.date) : null;
        if (sLag == null || sLag <= 0) return ['info', '주문 기준가 직접 입력(' + ps.asOf + ') — 자동 기준가를 쓰지 않음', '기준가 직접 입력 ' + ps.asOf];
        return ['stale', '직접 입력한 기준가가 ' + ps.asOf + ' 값 — ' + sLag + '거래일 지남 (새로 입력하거나 지우세요)', '직접 입력 ' + sLag + '거래일 지남', true];
      }
      if (ps.type === 'quotes') {
        /* 기준가가 거래되는 시장의 달력으로 본다. 미국 ISA 는 계좌는 '미국'이지만 종목은 한국 상장 ETF 라
         * 계좌 시장(XNYS)으로 재면 한국만 쉰 날·미국만 쉰 날에 멀쩡한 기준가를 '지연'으로 막았다. */
        var qExch = ps.exchange || (ps.market === 'kr' ? 'XKRX' : 'XNYS');
        var qExp = qExch === exch ? exp : expOther;
        var qLag = qExp && qExp.status === 'OK' ? fgSessionsBetween(cal, qExp.exchange, ps.asOf, qExp.date) : null;
        if (qLag == null) return ['unknown', '주문 기준가 원천 ' + (ps.asOf || '—') + ' — 거래일 달력으로 확인 불가', '기준가 확인 불가', true];
        if (qLag <= 0) return ['ok', '주문 기준가 비수정 종가 ' + ps.asOf, '기준가 비수정 종가 ' + ps.asOf];
        if (nowMs <= qExp.cutoffUtc + graceMs) return ['wait', '주문 기준가 비수정 종가 ' + ps.asOf + ' — 자동수집 반영 대기', '기준가 반영 대기', true];
        return ['stale', '주문 기준가 원천 ' + ps.asOf + ' — ' + qLag + '거래일 지연 (직접 입력 시 대체)', '기준가 ' + qLag + '거래일 지연', true];
      }
      var fExp = ps.market === 'kr' ? (exch === 'XKRX' ? exp : expOther) : usExpFn(exch, exp, expOther);
      var fLag = fExp && fExp.status === 'OK' && ps.asOf ? fgSessionsBetween(cal, fExp.exchange, ps.asOf, fExp.date) : null;
      if (fLag != null && fLag <= 0) return ['ok', '주문 기준가 원천 ' + ps.asOf, '기준가 원천 ' + ps.asOf];
      /* 날짜를 모르는 픽스처 가격도 확정값으로 보지 않는다. */
      return ['stale', '주문 기준가 원천 ' + (ps.asOf || '날짜 모름') + ' (자동 갱신 아님 — 직접 입력 시 대체)', '기준가 원천 ' + (ps.asOf || '날짜 모름') + '(픽스처)', true];
    };
    /* 종목마다 원천이 다를 수 있다 — 첫 종목만 보지 않고 가장 나쁜 것을 기준으로 삼는다. */
    var priceList = [].concat(ctx.priceSource || []);
    var ignoredPrice = priceList.map(function (ps) { return ps && ps.ignored ? ps.ignored : null; }).filter(Boolean);
    var worstPrice = null;
    priceList.forEach(function (ps) {
      var it = priceItem(ps);
      var rank = FG_LEVEL_RANK[it[0]];
      if (!worstPrice || rank > worstPrice.rank) worstPrice = { rank: rank, it: it, names: ps.name ? [ps.name] : [] };
      else if (rank === worstPrice.rank && it[1] === worstPrice.it[1] && ps.name) worstPrice.names.push(ps.name);
    });
    if (worstPrice) {
      var who = worstPrice.rank > 0 && worstPrice.names.length ? ' · ' + worstPrice.names.slice(0, 3).join(', ') + (worstPrice.names.length > 3 ? ' 외 ' + (worstPrice.names.length - 3) + '종목' : '') : '';
      add('priceSource', worstPrice.it[0], worstPrice.it[1] + who, worstPrice.it[2], worstPrice.it[3]);
    }
    if (ignoredPrice.length) {
      var igOne = ignoredPrice[0];
      var igWhy = igOne.reason === 'no-date' ? '입력 날짜 없음' : igOne.reason === 'future' ? '미래 날짜(' + igOne.asOf + ')' : '날짜 형식 오류(' + igOne.asOf + ')';
      /* 2027-01-02 P0 — 가격 단위는 계좌 통화를 따른다(달러 계좌 SGOV $50 이 '50원'으로 보이지 않게). */
      var igCur = ctx.currency || (ctx.accountId === 'us-direct' ? 'USD' : 'KRW');
      var igPriceTxt = igCur === 'USD' ? '$' + Number(igOne.price).toLocaleString('en-US', { maximumFractionDigits: 4 }) : Number(igOne.price).toLocaleString('ko-KR') + '원';
      add('priceIgnored', 'warn', '직접 입력한 가격 ' + igPriceTxt + (ignoredPrice.length > 1 ? ' 외 ' + (ignoredPrice.length - 1) + '종목' : '') + '은 ' + igWhy + ' — 쓰지 않고 자동 기준가로 계산합니다', '날짜 없는 입력가 무시', false);
    }

    var state = 'ok';
    items.forEach(function (it) {
      if (it.level === 'unknown') state = FG_LEVEL_RANK['unknown'] > FG_LEVEL_RANK[state] ? 'unknown' : state;
    });
    if (state !== 'unknown') {
      if (items.some(function (it) { return it.level === 'stale'; })) state = 'stale';
      else if (items.some(function (it) { return it.level === 'wait'; })) state = 'wait';
    }
    /* scope:'sell' 항목(미국 직투 환율)은 매도 계획만 보류하고 신규 매수 등 나머지 주문 수량은 그대로 표시한다. */
    var isBad = function (it) { return it.level === 'stale' || it.level === 'unknown' || it.level === 'wait' || (it.level === 'warn' && it.mask); };
    var blocking = items.filter(function (it) { return isBad(it) && it.scope !== 'sell'; });
    var sellHold = items.some(function (it) { return isBad(it) && it.scope === 'sell'; });
    var mask = blocking.length > 0;
    var hasWarn = items.some(function (it) { return it.level === 'warn' || it.level === 'wait' || it.level === 'unknown'; });
    var reasons = items.filter(isBad).map(function (it) { return it.text; });
    var okShorts = items.filter(function (it) { return it.level === 'ok' || it.level === 'info'; }).map(function (it) { return it.short; });
    return {
      state: state,
      mask: mask,
      hasWarn: hasWarn,
      items: items,
      reasons: reasons,
      okShorts: okShorts,
      expected: exp,
      expectedOther: expOther,
      exchange: exch,
      sellHold: sellHold,
      headline:
        state === 'ok'
          ? '주문 데이터 최신 — 수량을 확정값으로 표시합니다'
          : !mask && sellHold
            ? (state === 'wait'
              ? '환율 반영 대기 — 미국 직투 매도만 보류하고 나머지 주문 수량은 표시합니다'
              : state === 'unknown'
                ? '환율 확인 불가 — 미국 직투 매도만 보류하고 나머지 주문 수량은 표시합니다'
                : '환율 자료 낡음 — 미국 직투 과세 매도만 보류하고 나머지 주문 수량은 표시합니다')
            : state === 'wait'
              ? '자동수집 반영 대기 — 오늘 16:30/07:00(KST) 수집 후 수량을 표시합니다 (컷오프 + 2시간 유예 중)'
              : state === 'stale'
                ? '⚠ 데이터 낡음 — 주문 수량을 확정값으로 표시하지 않습니다'
                : '거래일 달력 미확인 — 확인 전 수량을 표시하지 않습니다',
    };
  }
  function usExpFn(exch, exp, expOther) {
    return exch === 'XNYS' ? exp : expOther;
  }
  /* ---- V45-FRESH-GATE-END ---- */

  /* ---------------- v45 3-2 — 신규 적립금 우선 배분 (buildAccrualPlan, 순수 함수) ----------------
   * 설계서 §2.3 · 합의 B-3·B-4·G-2. 기존 presetBuildOrderPlan(매도 포함)의 1~6단계 산술을 그대로 복제하되
   * 3단계의 '매도' 분기만 없앤다 — 밴드 안·매도 없는 입력에서는 기존 결과와 수치까지 같아야 한다.
   * 밴드 밖 초과보유는 매도 주문을 만들지 않고 비강제 '매도 검토 필요' 배지만 단다(자동 매도 수량·금액 없음). */
  /* ---- V45-ACCRUAL-PLAN-START ---- */
  function buildAccrualPlan(opts) {
    opts = opts || {};
    var weights = opts.weights || {};
    var rows = opts.rows || [];
    var bandPp = Number(opts.bandPp) || 1;
    var contribution = Math.max(0, Number(opts.contribution) || 0);
    var cash = Math.max(0, Number(opts.cash) || 0) + Math.max(0, Number(opts.addCash) || 0);
    var lotSize = Number(opts.lotSize) || 0;
    var unit = lotSize > 0 ? lotSize : 0.0001;
    var minOrderAmount = Number(opts.minOrderAmount) > 0 ? Number(opts.minOrderAmount) : null;
    var budget = cash + contribution;
    var heldTotal = 0;
    for (var i = 0; i < rows.length; i += 1) heldTotal += Number(rows[i].heldValue) || 0;
    var totalBefore = heldTotal + cash;
    var totalAfter = totalBefore + contribution;
    var empty = totalBefore <= 0;
    var floorQty = function (wantValue, price) {
      if (!(price > 0) || !(wantValue > 0)) return 0;
      return Math.floor(wantValue / price / unit + 1e-9) * unit;
    };
    var out = [];
    var minResidual = [];
    for (var j = 0; j < rows.length; j += 1) {
      var r = rows[j];
      var targetPct = Number(weights[r.etf]) || 0;
      var heldValue = Number(r.heldValue) || 0;
      var heldQty = Number(r.heldQty) || 0;
      var price = Number(r.price) || 0;
      var currentPct = totalBefore > 0 ? (heldValue / totalBefore) * 100 : 0;
      var diffPp = targetPct - currentPct;
      var desiredValue = (totalAfter * targetPct) / 100;
      var deltaValue = desiredValue - heldValue;
      var overBand = !empty && diffPp <= -(bandPp - 1e-9);
      var underBand = !empty && diffPp >= bandPp - 1e-9;
      var side = '유지';
      var qty = 0;
      var amount = 0;
      var reason = '';
      var diffTxt = (diffPp >= 0 ? '+' : '−') + Math.abs(diffPp).toFixed(1) + '%p';
      if (empty) {
        if (targetPct > 0 && contribution > 0) {
          qty = floorQty(desiredValue, price);
          if (qty > 0) {
            side = '매수';
            amount = qty * price;
            reason = '첫 매수 — 목표 ' + targetPct.toFixed(1) + '% × 신규 현금';
          } else {
            reason = '첫 매수 대상 — 배분액이 1단위 미만';
          }
        } else if (targetPct > 0) {
          reason = '목표 ' + targetPct.toFixed(1) + '% — 신규 현금을 넣으면 매수';
        } else {
          reason = '목표 0% — 주문 없음';
        }
      } else if (overBand) {
        /* 초과보유는 매도하지 않는다 — 매도 검토 후보로만 표시. */
        reason = '초과보유(' + diffTxt + ', 밴드 ±' + bandPp + '%p 초과) — 신규 현금 배분 대상 아님';
      } else if (underBand) {
        qty = floorQty(deltaValue, price);
        if (qty > 0) {
          side = '매수';
          amount = qty * price;
          reason = '목표 ' + targetPct.toFixed(1) + '% vs 현재 ' + currentPct.toFixed(1) + '% → ' + diffTxt + ' (밴드 ±' + bandPp + '%p 초과)';
        } else {
          reason = '밴드 초과이지만 1단위 미만 — 주문 없음';
        }
      } else {
        var newCashBuy = contribution * (targetPct / 100);
        if (newCashBuy > 0 && totalAfter > 0) {
          qty = floorQty(newCashBuy, price);
          if (qty > 0) {
            side = '매수';
            amount = qty * price;
            reason = '밴드 ±' + bandPp + '%p 안(' + diffTxt + ') — 신규 현금을 목표 비율대로 배분';
          } else {
            reason = '밴드 ±' + bandPp + '%p 안(' + diffTxt + ') — 배분액이 1단위 미만';
          }
        } else {
          reason = '밴드 ±' + bandPp + '%p 안(' + diffTxt + ') — 유지';
        }
      }
      /* 최소 주문금액(선택 · 기본 미설정) — 금액 < 최소 주문금액 인 매수 행은 유지로 내리고 잔차로 센다. */
      if (side === '매수' && minOrderAmount != null && amount < minOrderAmount) {
        minResidual.push(r.etf);
        qty = 0;
        amount = 0;
        side = '유지';
        reason = '최소 주문금액 미만 — 잔차';
      }
      out.push({
        etf: r.etf, name: r.name || r.etf, role: r.role, price: price,
        targetPct: targetPct, currentPct: currentPct, diffPp: diffPp,
        heldQty: heldQty, heldValue: heldValue, desiredValue: desiredValue, deltaValue: deltaValue,
        side: side, qty: presetRound(qty, 4), amount: presetRound(amount, 2), reason: reason,
        overBand: overBand, underBand: underBand, bandPp: bandPp, sellReview: false, postPct: null, postDiff: null, sellReviewReason: null,
      });
    }
    /* 현금 한도 — 매수 합계가 (현금 + 신규 현금)을 넘으면 매수를 비례 축소한다(매도 대금 없음). */
    var buyTotal0 = 0;
    for (var a = 0; a < out.length; a += 1) if (out[a].side === '매수') buyTotal0 += out[a].amount;
    var cashLimited = false;
    if (buyTotal0 > budget + 1e-6 && buyTotal0 > 0) {
      cashLimited = true;
      var scale2 = Math.max(0, budget / buyTotal0);
      for (var b = 0; b < out.length; b += 1) {
        var row = out[b];
        if (row.side !== '매수') continue;
        var q2 = floorQty(row.amount * scale2, row.price);
        if (q2 > 0) {
          row.qty = presetRound(q2, 4);
          row.amount = presetRound(q2 * row.price, 2);
          row.reason += ' · 현금 한도에 맞춰 축소';
        } else {
          row.side = '유지';
          row.qty = 0;
          row.amount = 0;
          row.reason = '현금 한도로 매수 보류';
        }
      }
    }
    /* 남은 현금은 목표에 못 미친 종목의 부족 비율대로 배분(초과보유 종목은 deficit 0 → 더 사지 않음). */
    var spentBuy = 0;
    for (var e = 0; e < out.length; e += 1) if (out[e].side === '매수') spentBuy += out[e].amount;
    var leftCash = budget - spentBuy;
    if (leftCash > 1e-6 && totalAfter > 0) {
      var deficits = [];
      var defSum = 0;
      for (var f = 0; f < out.length; f += 1) {
        var rr = out[f];
        if (!(rr.targetPct > 0) || rr.overBand) continue;
        var postVal = rr.heldValue + (rr.side === '매수' ? rr.amount : 0);
        var wantVal = (totalAfter * rr.targetPct) / 100;
        var defVal = Math.max(0, wantVal - postVal);
        if (defVal > 1e-9) { deficits.push({ row: rr, def: defVal }); defSum += defVal; }
      }
      if (defSum > 1e-6) {
        var defScale = Math.min(1, leftCash / defSum);
        for (var g = 0; g < deficits.length; g += 1) {
          var dr = deficits[g].row;
          var addWant = deficits[g].def * defScale;
          var addQty = floorQty(addWant, dr.price);
          if (!(addQty > 0)) continue;
          var addAmt = addQty * dr.price;
          if (minOrderAmount != null && dr.side !== '매수' && addAmt < minOrderAmount) { minResidual.push(dr.etf); continue; }
          if (dr.side === '매수') {
            dr.qty = presetRound(dr.qty + addQty, 4);
            dr.amount = presetRound(dr.amount + addAmt, 2);
          } else if (dr.side === '유지') {
            dr.side = '매수';
            dr.qty = presetRound(addQty, 4);
            dr.amount = presetRound(addAmt, 2);
            dr.reason = '밴드 ±' + bandPp + '%p 안(' + (dr.diffPp >= 0 ? '+' : '−') + Math.abs(dr.diffPp).toFixed(1) + '%p) — 남은 현금을 부족 비율대로 배분 · 현재 ' + dr.currentPct.toFixed(1) + '% → 목표 ' + dr.targetPct.toFixed(1) + '%';
          }
        }
      }
    }
    /* 정수주 계좌(한국 ISA 등 lotSize>0)는 남은 현금으로 살 수 있는 가장 부족한 종목을 1주씩 더 산다. */
    if (lotSize > 0) {
      for (var n = 0; n < 100; n += 1) {
        var buyNow = 0;
        for (var x1 = 0; x1 < out.length; x1 += 1) if (out[x1].side === '매수') buyNow += out[x1].amount;
        var remain = budget - buyNow;
        var pickRow = null, pickGap = 0.01;
        for (var x2 = 0; x2 < out.length; x2 += 1) {
          var qr = out[x2];
          if (!(qr.targetPct > 0) || !(qr.price > 0) || qr.overBand) continue;
          var one = qr.price * lotSize;
          if (minOrderAmount != null && one < minOrderAmount) continue;
          if (one > remain + 1e-6) continue;
          var pvNow = qr.heldValue + (qr.side === '매수' ? qr.amount : 0);
          var gapPct = (((totalAfter * qr.targetPct) / 100 - pvNow) / totalAfter) * 100;
          if (gapPct > pickGap) { pickGap = gapPct; pickRow = qr; }
        }
        if (!pickRow) break;
        var addOne = pickRow.price * lotSize;
        if (pickRow.side === '매수') {
          pickRow.qty = presetRound(pickRow.qty + lotSize, 4);
          pickRow.amount = presetRound(pickRow.amount + addOne, 2);
        } else {
          pickRow.side = '매수';
          pickRow.qty = presetRound(lotSize, 4);
          pickRow.amount = presetRound(addOne, 2);
          pickRow.reason = '밴드 ±' + bandPp + '%p 안(' + (pickRow.diffPp >= 0 ? '+' : '−') + Math.abs(pickRow.diffPp).toFixed(1) + '%p) — 남은 현금으로 가장 부족한 종목 1주 추가 매수 · 현재 ' + pickRow.currentPct.toFixed(1) + '% → 목표 ' + pickRow.targetPct.toFixed(1) + '%';
        }
      }
    }
    /* 합계·매도 검토 배지(비강제) — 매도 수량·금액은 계산하지 않는다. */
    var finalBuy = 0, buyCount = 0, keepCount = 0, sellReviewCount = 0;
    var maxAbs = 0;
    for (var c = 0; c < out.length; c += 1) {
      var ro = out[c];
      if (ro.side === '매수') { finalBuy += ro.amount; buyCount += 1; } else keepCount += 1;
      if (Math.abs(ro.diffPp) > maxAbs) maxAbs = Math.abs(ro.diffPp);
      var postValue = ro.heldValue + (ro.side === '매수' ? ro.amount : 0);
      var postPct = totalAfter > 0 ? (postValue / totalAfter) * 100 : 0;
      var postDiff = ro.targetPct - postPct;
      ro.postPct = presetRound(postPct, 4);
      ro.postDiff = presetRound(postDiff, 4);
      if (ro.overBand && postDiff <= -(bandPp - 1e-9)) {
        ro.sellReview = true;
        sellReviewCount += 1;
        ro.sellReviewReason =
          '매도 검토 필요 — 적립금만으로 밴드 ±' + bandPp + '%p 안으로 못 돌아옴 · 목표 ' + ro.targetPct.toFixed(1) + '% vs 배분 후 ' + postPct.toFixed(1) +
          '% (' + (postDiff >= 0 ? '+' : '−') + Math.abs(postDiff).toFixed(1) + '%p) · 자동 매도 주문은 만들지 않습니다';
        ro.reason += ' · ' + ro.sellReviewReason;
      }
    }
    var bandExceeded = out.filter(function (x) { return Math.abs(x.diffPp) >= bandPp - 1e-9; }).length;
    var residual = presetRound(Math.max(0, budget - finalBuy), 2);
    var residualCount = {};
    minResidual.forEach(function (k) { residualCount[k] = true; });
    var minResidualN = Object.keys(residualCount).length;
    var residualNote = '';
    if (residual > 0.005) {
      if (minResidualN > 0) residualNote = '최소 주문금액 미만 ' + minResidualN + '종목 잔차';
      else residualNote = lotSize > 0 ? '1주(거래단위) 미만 잔차' : '1단위(0.0001주) 미만 잔차';
    }
    var noTrade = buyCount === 0 && sellReviewCount === 0;
    var noTradeNote = '';
    if (empty) {
      noTradeNote = contribution > 0 && buyCount > 0 ? '보유 없음 — 신규 현금으로 첫 매수 ' + buyCount + '종목' : '보유 없음 — 목표 비중만 제시';
    } else if (sellReviewCount > 0) {
      noTradeNote = '매도 검토 필요 ' + sellReviewCount + '종목 — 자동 매도 주문은 만들지 않습니다';
    } else if (buyCount === 0) {
      if (bandExceeded === 0) noTradeNote = '무거래 밴드 ±' + bandPp + '%p 안 — 리밸런싱 조정 없음 (최대 차이 ' + maxAbs.toFixed(1) + '%p)';
      else if (budget <= 0) noTradeNote = '조정 없음 — 넣을 신규 현금 없음';
      else if (minResidualN > 0) noTradeNote = '조정 없음 — 최소 주문금액 미만';
      else noTradeNote = '조정 없음 — 목표를 이미 채웠습니다';
    } else if (bandExceeded === 0) {
      noTradeNote = '무거래 밴드 ±' + bandPp + '%p 안 — 리밸런싱 조정 없음 (최대 차이 ' + maxAbs.toFixed(1) + '%p) · 신규 현금 배분만 실행';
    }
    return {
      rows: out, bandPp: bandPp, empty: empty,
      totalBefore: presetRound(totalBefore, 2), totalAfter: presetRound(totalAfter, 2),
      contribution: contribution, cash: cash, budget: presetRound(budget, 2),
      buyCount: buyCount, sellCount: 0, keepCount: keepCount,
      buyTotal: presetRound(finalBuy, 2), sellTotal: 0, cashLimited: cashLimited,
      sellReviewCount: sellReviewCount, bandExceeded: bandExceeded,
      residual: residual, residualNote: residualNote, minResidualCount: minResidualN,
      minOrderAmount: minOrderAmount,
      noTrade: noTrade, noTradeNote: noTradeNote, maxAbs: presetRound(maxAbs, 4),
      rebal: { needed: !empty && bandExceeded > 0, count: bandExceeded, maxAbs: presetRound(maxAbs, 4) },
    };
  }
  /* ---- V45-ACCRUAL-PLAN-END ---- */

  /* ---------------- v48 — 하이브리드 매도 규칙 (hybrid-sell-v1, 순수 함수) ----------------
   * 사용자 확정(2026-12-27 20:14 KST): "한국 ISA는 밴드 초과 시 매도하고, 미국 직투는 연 250만원 공제 안에서만 매도하는 절충안".
   *  - 1단계(전 계좌 공통): 적립금 우선 배분 — buildAccrualPlan 결과를 그대로 쓴다(밴드 안·매도 없는 입력은 v45 와 같은 수치).
   *  - 2단계(적립 후에도 ±bandPp 밴드 초과 = row.sellReview):
   *      · 매도 타깃은 기존 백테스트(engine/backtest.js rebalance)·presetBuildOrderPlan 과 같이 '목표 비중'(totalAfter × targetPct)까지.
   *        (밴드 경계에서 멈추지 않고 목표 비중으로 되돌린다 — 2026-12-24 실측·2026-12-27 Opus B1 재계산과 같은 타깃.)
   *      · ISA·연금(비과세·과세이연): 초과분 전량 매도 수량 생성. 계좌 안 매도는 양도세가 없다(비과세·손익통산; ISA 만기 분리과세는 별도).
   *      · 미국 직투(과세): 연 250만원 양도차익 기본공제(US_TAX_FREE_GAIN_KRW) 잔여액
   *        = max(0, 2,500,000 − ytdRealizedGainKrw) 안에서만 매도 수량 생성. 평가차익 ≤ 0(손실) 종목은 양도세가 없어 전량 허용
   *        (손익통산으로 올해 기실현 양도손익이 줄어 공제 여력이 늘어난다).
   *        평균단가가 없으면(빈값·0·NaN) 임의로 매도하지 않고 보류 — '평균단가 입력 시 연 250만원 공제 내 매도 계산'.
   *        한도 초과분은 매도하지 않고 보류 — '연 250만원 공제 한도 초과분 매도 보류(적립금 우선 조정)'.
   *      · 2026-12-28 — 과세 차익은 **원화 차익**이다. 산 금액은 산 날, 판 금액은 판 날의 환율로 각각 바꾼 뒤 뺀다
   *        (소득세법 시행령 제178조의5). v48 첫 판은 (현재가 − 평단) × 지금 환율로 계산해 환차익이 빠졌고, 달러로는 손실이지만
   *        원화로는 이익인 종목을 '손실 — 전량 매도'로 처리했다. 매입 환율(또는 원화 취득단가)이 없으면 매도하지 않고 보류한다.
   *      · 손실 종목을 먼저 계산한다 — 늘어난 공제를 같은 계획의 이익 종목이 쓰고, 결과가 표의 줄 순서에 좌우되지 않는다.
   *  - 3단계: 매도 대금은 목표 미달 종목에 부족 비율대로 재투자(목표 비중까지 · 받은 대금 한도).
   *  환율: opts.fxRate(지금 원/달러) — 앱은 backtest-data.js(r39-fx.json 과 같은 FX 계열) 마지막 값. 없으면 달러 과세 계좌의 매도를 보류한다. */
  /* ---- V48-HYBRID-SELL-START ---- */
  var HYBRID_SELL_VERSION = 'hybrid-sell-v1';
  var US_TAX_FREE_GAIN_KRW = 2500000;
  var US_CAPITAL_GAINS_TAX_RATE = 0.22;
  /** 매도 규칙 세 갈래 — fixtures/decisions.json 의 executionRule 이 고른다. measured 는 실측표(HYBRID_SELL_MEASURED)의 이름이다.
   *  규칙이 셋이어도 계산은 아래 buildHybridSellPlan 한 곳에서 한다. 주문표·실측·전진 기록이 이 함수를 같이 쓴다. */
  var SELL_RULES = {
    hybrid: { label: '하이브리드', measured: 'hybrid' },
    'two-way': { label: '전 계좌 매도', measured: 'full' },
    'no-sell': { label: '무매도', measured: 'none' },
  };
  var HYBRID_SELL_NOTE = {
    noAvg: '평균단가 입력 시 연 250만원 공제 내 매도 계산',
    noFx: '매입 환율(또는 원화 취득단가) 입력 시 연 250만원 공제 내 매도 계산',
    noRate: '지금 환율을 읽지 못해 원화 양도차익을 계산할 수 없음',
    cap: '연 250만원 공제 한도 초과분 매도 보류(적립금 우선 조정)',
    isa: '비과세·손익통산 계좌 — 계좌 내 매도는 양도세 없음(ISA 만기 분리과세는 별도)',
    pension: '연금·과세이연 계좌 — 계좌 내 매도는 과세 없음(인출·연금소득세는 별도)',
    loss: '손실 종목(평가차익 ≤ 0) — 양도세 없음 · 손익통산으로 공제 여력 증가',
    taxable: '과세 계좌 — 연 250만원 양도차익 기본공제 잔여액 안에서만 매도',
    noSell: '매도하지 않는 규칙 — 팔지는 직접 정하세요',
  };

  /** 계좌 메타로 매도 정책 판정. meta: { id, label, name, taxTreatment|taxType } — 메타가 없으면 계좌 id·이름으로 판단(모르면 과세로 보수 처리). */
  function hybridAccountPolicy(meta) {
    meta = meta || {};
    var id = meta.id || meta.accountId || null;
    var tex = String(meta.taxTreatment || meta.taxType || '').toLowerCase();
    var name = String(meta.name || meta.label || '');
    var label = meta.label || meta.name || id || '계좌';
    if (tex === 'taxable' || tex === 'taxable-us' || tex === '과세') return { kind: 'taxable', taxable: true, id: id, label: label, note: HYBRID_SELL_NOTE.taxable };
    if (tex === 'isa' || tex === 'isa-비과세') return { kind: 'isa', taxable: false, id: id, label: label, note: HYBRID_SELL_NOTE.isa };
    if (tex === 'pension' || tex === 'tax-deferred' || tex === '과세이연' || tex === '연금') return { kind: 'pension', taxable: false, id: id, label: label, note: HYBRID_SELL_NOTE.pension };
    if (id === 'us-direct') return { kind: 'taxable', taxable: true, id: id, label: label, note: HYBRID_SELL_NOTE.taxable };
    if (id === 'us-isa' || id === 'kospi-isa') return { kind: 'isa', taxable: false, id: id, label: label, note: HYBRID_SELL_NOTE.isa };
    if (/연금|IRP|퇴직|과세이연|비과세/.test(name)) return { kind: 'pension', taxable: false, id: id, label: label, note: HYBRID_SELL_NOTE.pension };
    if (/ISA/i.test(name)) return { kind: 'isa', taxable: false, id: id, label: label, note: HYBRID_SELL_NOTE.isa };
    /* 메타를 알 수 없는 계좌는 과세 계좌로 보수적으로 다룬다(공제 한도 밖 매도 안 함). */
    return { kind: 'taxable', taxable: true, id: id, label: label, note: '계좌 메타 미확인 — 과세 계좌로 보수 처리(연 250만원 공제 안에서만 매도)' };
  }

  /** 세금 계산용 원화 취득단가(원/주). ① 직접 적은 원화 취득단가 ② 달러 평단 × 종목 매입 환율 ③ 달러 평단 × 계좌 평균 매입 환율.
   *  셋 다 없으면 krw:null 과 함께 무엇이 빠졌는지(source: 'no-avg' | 'no-fx')를 돌려준다. */
  function hybridCostKrw(row, opts) {
    row = row || {}; opts = opts || {};
    var pos = function (v) { return v != null && v !== '' && isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null; };
    var direct = pos(row.costKrw);
    if (direct != null) return { krw: direct, fx: null, source: 'krw' };
    var avg = pos(row.avgCost);
    if (avg == null) return { krw: null, fx: null, source: 'no-avg' };
    if (opts.currency === 'KRW') return { krw: avg, fx: 1, source: 'krw-account' };
    var fx = pos(row.avgFx);
    if (fx != null) return { krw: avg * fx, fx: fx, source: 'row-fx' };
    fx = pos(opts.acctAvgFx);
    if (fx != null) return { krw: avg * fx, fx: fx, source: 'account-fx' };
    return { krw: null, fx: null, source: 'no-fx' };
  }

  /** 저장된 '기실현 양도손익'을 지금 주문의 귀속 연도에 맞춰 읽는다. 해외주식 양도손익은 해마다 새로 세고 손실도 넘어가지 않는다.
   *  해가 지났으면 0, 연도를 모르는 옛 저장값은 안전한 쪽(공제를 줄이는 이익)만 센다. */
  function hybridYtdFor(saved, taxYear) {
    var raw = saved ? saved.ytdRealizedGainKrw : null;
    var v = raw != null && raw !== '' && isFinite(Number(raw)) ? Number(raw) : null;
    if (v == null) return { value: 0, status: 'none', year: null, saved: null };
    var y = Number(saved.ytdYear);
    if (!(y >= 2000 && y <= 2100)) return { value: Math.max(0, v), status: 'unknown-year', year: null, saved: v };
    if (y === taxYear) return { value: v, status: 'ok', year: y, saved: v };
    return { value: 0, status: y < taxYear ? 'past-year' : 'future-year', year: y, saved: v };
  }

  /** opts: buildAccrualPlan 옵션 + { accountId|accountMeta, currency('USD'|'KRW', 과세 계좌 기본 'USD'),
   *   rows[].avgCost(계좌 통화) · rows[].avgFx(종목 매입 환율) · rows[].costKrw(원화 취득단가/주) · acctAvgFx(계좌 평균 매입 환율),
   *   ytdRealizedGainKrw(원, 기본 0), fxRate(지금 원/달러), sellBlock(과세 계좌 매도를 모두 보류할 사유),
   *   rule('hybrid' 기본 | 'two-way' | 'no-sell'), stockCap({ pct, keys } — 비과세 계좌에서 주식 합계 상한도 지키게 할 때만) } */
  function buildHybridSellPlan(opts) {
    opts = opts || {};
    var rule = opts.rule || 'hybrid';
    if (!Object.prototype.hasOwnProperty.call(SELL_RULES, rule)) throw new Error('알 수 없는 매도 규칙: ' + rule);
    var base = buildAccrualPlan(opts);
    var policy = hybridAccountPolicy(opts.accountMeta || { id: opts.accountId });
    var bandPp = base.bandPp;
    var lotSize = Number(opts.lotSize) || 0;
    var unit = lotSize > 0 ? lotSize : 0.0001;
    var currency = opts.currency || (policy.taxable ? 'USD' : 'KRW');
    var fxRate = currency === 'KRW' ? 1 : Number(opts.fxRate) > 0 ? Number(opts.fxRate) : null;
    var ytdIn = Number(opts.ytdRealizedGainKrw);
    if (!isFinite(ytdIn)) ytdIn = 0;
    var ytd = ytdIn;
    var allowanceStart = policy.taxable ? Math.max(0, US_TAX_FREE_GAIN_KRW - ytd) : null;
    var floorQty = function (wantValue, price) {
      if (!(price > 0) || !(wantValue > 0)) return 0;
      return Math.floor(wantValue / price / unit + 1e-9) * unit;
    };
    var rowsIn = opts.rows || [];
    var out = base.rows;
    var fmtKrw = function (v) { return Math.round(v).toLocaleString('ko-KR'); };
    for (var j = 0; j < out.length; j += 1) {
      var src = rowsIn[j] || {};
      var ro0 = out[j];
      var ac = src.avgCost;
      ro0.avgCost = (ac != null && ac !== '' && isFinite(Number(ac)) && Number(ac) > 0) ? Number(ac) : null;
      ro0.avgCostMissing = ro0.avgCost == null;
      ro0.hybridSell = false; ro0.hybridFullSell = false; ro0.hybridLossSell = false; ro0.hybridPartialSell = false;
      ro0.sellHold = false; ro0.holdReason = null; ro0.hybridPotentialQty = 0; ro0.hybridSellQty = 0; ro0.hybridDeferredQty = 0; ro0.realizedGainKrw = 0;
      ro0.sellReviewReasonMasked = null;
      var ck = policy.taxable ? hybridCostKrw(src, { currency: currency, acctAvgFx: opts.acctAvgFx }) : { krw: null, fx: null, source: null };
      ro0.costKrw = ck.krw; ro0.costFx = ck.fx; ro0.costSource = ck.source;
      ro0.gainPerUnitKrw = ck.krw != null && fxRate != null ? ro0.price * fxRate - ck.krw : null;
    }
    var postAfterSell = function (row) {
      var v = row.heldValue + (row.side === '매수' ? row.amount : row.side === '매도' ? -row.amount : 0);
      row.postPct = base.totalAfter > 0 ? presetRound((v / base.totalAfter) * 100, 4) : 0;
      row.postDiff = presetRound(row.targetPct - row.postPct, 4);
    };
    var sellCountH = 0, sellTotalH = 0, holdCount = 0, cappedCount = 0, lossSellCount = 0, realizedGainKrw = 0, taxUnknown = false;
    /* ---------- 2단계: 밴드 초과분 매도 — 정책(계좌 메타)에 따라 ---------- */
    var order = out.map(function (_, i) { return i; });
    if (policy.taxable) {
      var late = function (i) { return out[i].gainPerUnitKrw != null && out[i].gainPerUnitKrw <= 0 ? 0 : 1; };
      order.sort(function (x, y) { return late(x) - late(y) || x - y; });
    }
    for (var a = 0; a < order.length; a += 1) {
      var r = out[order[a]];
      if (!r.sellReview || r.side === '매수') continue; /* 적립 후 밴드 안으로 돌아온 종목은 매도 없음 */
      var diffTxt = (r.diffPp >= 0 ? '+' : '−') + Math.abs(r.diffPp).toFixed(1) + '%p';
      var excessValue = r.heldValue - r.desiredValue;
      var wantQty = Math.min(r.heldQty, presetRound(floorQty(excessValue, r.price), 4));
      if (!(wantQty > 1e-9)) continue;
      r.hybridPotentialQty = wantQty;
      var head = '밴드 ±' + bandPp + '%p 초과(' + diffTxt + ') · 목표 ' + r.targetPct.toFixed(1) + '%까지 ';
      if (rule === 'no-sell') {
        /* 안 B — 팔지 않는다. 배지 문구는 1단계가 만든 '매도 검토 필요'를 그대로 둔다 */
        r.sellHold = true; r.holdReason = HYBRID_SELL_NOTE.noSell; holdCount += 1;
      } else if (!policy.taxable) {
        /* 비과세·과세이연(ISA·연금): 초과분 전량 매도 — 계좌 안 매도는 양도세 없음 */
        r.side = '매도'; r.qty = wantQty; r.amount = presetRound(wantQty * r.price, 2);
        r.hybridSell = true; r.hybridFullSell = true; r.hybridSellQty = wantQty;
        r.sellReview = false; r.sellReviewReason = null;
        r.reason = head + '매도 — ' + policy.note;
        postAfterSell(r);
      } else if (rule === 'two-way') {
        /* 안 A — 공제 한도를 따지지 않고 목표까지 판다. 취득가를 모르면 세금을 계산하지 못했다고 알린다 */
        var gAll = r.gainPerUnitKrw == null ? null : wantQty * r.gainPerUnitKrw;
        if (gAll == null) taxUnknown = true;
        else {
          ytd += gAll; realizedGainKrw += gAll; r.realizedGainKrw = presetRound(gAll, 0);
          if (gAll <= 0) { lossSellCount += 1; r.hybridLossSell = true; }
        }
        r.side = '매도'; r.qty = wantQty; r.amount = presetRound(wantQty * r.price, 2);
        r.hybridSell = true; r.hybridFullSell = true; r.hybridSellQty = wantQty;
        r.sellReview = false; r.sellReviewReason = null;
        r.reason = head + '매도 — 공제 한도를 따지지 않는 규칙' + (gAll == null ? ' · 취득가를 몰라 양도세를 계산하지 못함' : ' (실현 손익 ' + fmtKrw(gAll) + '원)');
        postAfterSell(r);
      } else if (opts.sellBlock || r.gainPerUnitKrw == null) {
        /* 안전장치 — 평균단가·매입 환율·지금 환율이 없거나 연말 결제일 경계면 임의로 매도하지 않고 보류 */
        var holdWhy = opts.sellBlock || (r.costSource === 'no-avg' ? HYBRID_SELL_NOTE.noAvg : r.costKrw == null ? HYBRID_SELL_NOTE.noFx : HYBRID_SELL_NOTE.noRate);
        r.sellHold = true; r.holdReason = holdWhy; holdCount += 1;
        r.sellReviewReason = '매도 보류 — ' + holdWhy + ' · 밴드 ±' + bandPp + '%p 초과(' + diffTxt + ') · 목표 ' + r.targetPct.toFixed(1) + '% vs 배분 후 ' + r.postPct.toFixed(1) + '%';
        r.sellReviewReasonMasked = r.sellReviewReason;
        r.reason += ' · ' + r.sellReviewReason;
      } else {
        var gainPerUnit = r.gainPerUnitKrw;
        /* 보여 줄 근거 — 산 금액과 판 금액을 각각 그때 환율로 바꾼 1주당 원화 */
        var basisTxt = currency === 'KRW' ? '' : ' · 1주당 취득 ' + fmtKrw(r.costKrw) + '원' + (r.costFx ? '(매입 환율 ' + Math.round(r.costFx).toLocaleString('ko-KR') + ')' : '') + ' → 지금 ' + fmtKrw(r.price * fxRate) + '원';
        if (gainPerUnit <= 0) {
          /* 손실 종목(평가차익 ≤ 0): 양도세 없음 → 밴드 복구 매도 허용 · 손익통산(−)으로 공제 여력 증가 */
          var lossKrw = wantQty * gainPerUnit;
          ytd += lossKrw; realizedGainKrw += lossKrw; lossSellCount += 1;
          r.side = '매도'; r.qty = wantQty; r.amount = presetRound(wantQty * r.price, 2);
          r.hybridSell = true; r.hybridFullSell = true; r.hybridLossSell = true; r.hybridSellQty = wantQty; r.realizedGainKrw = presetRound(lossKrw, 0);
          r.sellReview = false; r.sellReviewReason = null;
          r.reason = head + '매도 — ' + HYBRID_SELL_NOTE.loss + ' (실현 손익 ' + fmtKrw(lossKrw) + '원 · 손익통산 반영)' + basisTxt;
          postAfterSell(r);
        } else {
          var allowance = Math.max(0, US_TAX_FREE_GAIN_KRW - ytd);
          var capRaw = allowance / gainPerUnit;
          var capQty = presetRound(Math.floor(capRaw / unit + 1e-9) * unit, 4);
          var qty = Math.min(wantQty, capQty);
          if (!(qty > 1e-9)) {
            /* 공제 한도 소진 — 매도 보류 */
            r.sellHold = true; r.holdReason = HYBRID_SELL_NOTE.cap; holdCount += 1;
            r.sellReviewReason = '매도 보류 — ' + HYBRID_SELL_NOTE.cap + ' · 잔여 공제 ' + fmtKrw(allowance) + '원 · 밴드 ±' + bandPp + '%p 초과(' + diffTxt + ') · 목표 ' + r.targetPct.toFixed(1) + '% vs 배분 후 ' + r.postPct.toFixed(1) + '%';
            r.sellReviewReasonMasked = '매도 보류 — ' + HYBRID_SELL_NOTE.cap + ' · 밴드 ±' + bandPp + '%p 초과(' + diffTxt + ') · 목표 ' + r.targetPct.toFixed(1) + '% vs 배분 후 ' + r.postPct.toFixed(1) + '%';
            r.reason += ' · ' + r.sellReviewReason;
          } else {
            var gainKrw = qty * gainPerUnit;
            ytd += gainKrw; realizedGainKrw += gainKrw;
            r.side = '매도'; r.qty = qty; r.amount = presetRound(qty * r.price, 2);
            r.hybridSell = true; r.hybridSellQty = qty; r.realizedGainKrw = presetRound(gainKrw, 0);
            postAfterSell(r);
            if (qty < wantQty - 1e-9) {
              var deferred = presetRound(wantQty - qty, 4);
              r.hybridPartialSell = true; r.hybridDeferredQty = deferred; cappedCount += 1;
              r.sellReview = true;
              r.sellReviewReason = '매도 보류(부분) — ' + HYBRID_SELL_NOTE.cap + ' · 공제 잔여 ' + fmtKrw(allowance) + '원 한도로 ' + qty + '주만 매도 · 초과분 ' + deferred + '주 보류';
              /* 2027-01-02 P0 — 화면을 가린(신선도) 상태에서는 수량·손익을 설명 문구에도 적지 않는다. */
              r.sellReviewReasonMasked = '매도 보류(부분) — ' + HYBRID_SELL_NOTE.cap + ' · 수량·실현손익은 신선도 확인 후 표시';
              r.reason = head + '부분 매도 ' + qty + '주(연 250만원 공제 잔여 ' + fmtKrw(allowance) + '원 한도 · 평가차익 ' + fmtKrw(gainKrw) + '원) · 초과분 ' + deferred + '주 보류 — ' + HYBRID_SELL_NOTE.cap + basisTxt;
            } else {
              r.sellReview = false; r.sellReviewReason = null;
              r.reason = head + '매도 — 당해 양도차익 ' + fmtKrw(gainKrw) + '원 ≤ 공제 잔여 ' + fmtKrw(allowance) + '원(연 250만원 기본공제 내 · 양도세 0)' + basisTxt;
            }
          }
        }
      }
      if (r.hybridSell) { sellCountH += 1; sellTotalH += r.amount; }
    }
    /* ---------- 3단계: 매도 대금 재투자 — 목표 미달 종목에 부족 비율대로(목표 비중까지 · 받은 대금 한도) ---------- */
    var reinvestTotal = 0, reinvestCount = 0;
    /** money 를 pick 을 통과한 종목의 부족분에 나눠 산다. 남은 돈을 돌려준다. */
    var reinvest = function (money, pick) {
      if (!(money > 1e-6) || !(base.totalAfter > 0)) return money;
      var deficits = [], defSum = 0;
      for (var f = 0; f < out.length; f += 1) {
        var dr = out[f];
        if (!(dr.targetPct > 0) || dr.side === '매도' || !pick(dr)) continue;
        var pv = dr.heldValue + (dr.side === '매수' ? dr.amount : 0);
        var def = Math.max(0, (base.totalAfter * dr.targetPct) / 100 - pv);
        if (def > 1e-9) { deficits.push({ row: dr, def: def }); defSum += def; }
      }
      if (!(defSum > 1e-6)) return money;
      var scale = Math.min(1, money / defSum);
      for (var g = 0; g < deficits.length; g += 1) {
        var drow = deficits[g].row;
        var addQty = presetRound(floorQty(deficits[g].def * scale, drow.price), 4);
        if (!(addQty > 0)) continue;
        var addAmt = presetRound(addQty * drow.price, 2);
        if (addAmt > money + 1e-6) continue;
        if (drow.side === '매수') {
          drow.qty = presetRound(drow.qty + addQty, 4);
          drow.amount = presetRound(drow.amount + addAmt, 2);
        } else if (drow.side === '유지') {
          drow.side = '매수'; drow.qty = addQty; drow.amount = addAmt;
          drow.reason = '매도 대금 재투자 — 목표 ' + drow.targetPct.toFixed(1) + '%까지 부족분 매수 · 현재 ' + drow.currentPct.toFixed(1) + '%';
        }
        drow.postPct = presetRound(((drow.heldValue + drow.amount) / base.totalAfter) * 100, 4);
        drow.postDiff = presetRound(drow.targetPct - drow.postPct, 4);
        money -= addAmt; reinvestTotal += addAmt; reinvestCount += 1;
      }
      return money;
    };
    var proceedsLeft = reinvest(sellTotalH, function () { return true; });
    /* ---------- 4단계(선택): 주식 합계 상한 — stockCapRule 이 enforce 일 때만 온다. 세금이 없는 계좌에서만 판다 ---------- */
    var stockCapCut = 0;
    if (opts.stockCap && rule !== 'no-sell' && !policy.taxable && !base.empty && base.totalAfter > 0) {
      var isStock = {};
      opts.stockCap.keys.forEach(function (k) { isStock[k] = true; });
      var over = [], overSum = 0, stockSum = 0;
      out.forEach(function (x) {
        if (!isStock[x.etf]) return;
        var v = x.heldValue + (x.side === '매수' ? x.amount : x.side === '매도' ? -x.amount : 0);
        stockSum += v;
        if (v > x.desiredValue) { over.push({ row: x, v: v - x.desiredValue }); overSum += v - x.desiredValue; }
      });
      var need = stockSum - (base.totalAfter * opts.stockCap.pct) / 100;
      if (need > 0 && overSum > 0) {
        over.forEach(function (o) {
          var x = o.row;
          var cut = presetRound(floorQty(Math.min(1, need / overSum) * o.v, x.price), 4);
          if (!(cut > 0)) return;
          var lessBuy = x.side === '매수' ? Math.min(x.qty, cut) : 0; /* 사려던 몫부터 줄이고, 그래도 넘으면 판다 */
          var more = presetRound(Math.min(x.heldQty - (x.side === '매도' ? x.qty : 0), cut - lessBuy), 4);
          if (lessBuy > 0) {
            x.qty = presetRound(x.qty - lessBuy, 4);
            if (!(x.qty > 0)) { x.qty = 0; x.side = '유지'; }
          }
          if (more > 0) {
            x.qty = presetRound((x.side === '매도' ? x.qty : 0) + more, 4);
            x.side = '매도'; x.hybridSell = true; x.hybridSellQty = x.qty;
          }
          x.amount = presetRound(x.qty * x.price, 2);
          x.reason = '주식 합계 ' + ((stockSum / base.totalAfter) * 100).toFixed(1) + '% → 상한 ' + opts.stockCap.pct + '%까지 ' + (more > 0 ? '매도' : '매수 축소') + ' · ' + x.reason;
          postAfterSell(x);
          stockCapCut += presetRound((lessBuy + Math.max(0, more)) * x.price, 2);
        });
        proceedsLeft += reinvest(stockCapCut, function (x) { return !isStock[x.etf]; });
        /* 상한 때문에 판 것까지 다시 센다 */
        sellCountH = 0; sellTotalH = 0;
        out.forEach(function (x) { if (x.side === '매도') { sellCountH += 1; sellTotalH += x.amount; } });
      }
    }
    /* ---------- 합계 ---------- */
    var buyCountH = 0, buyTotalH = 0, keepCountH = 0, reviewCountH = 0;
    for (var c = 0; c < out.length; c += 1) {
      var r2 = out[c];
      if (r2.side === '매수') { buyCountH += 1; buyTotalH += r2.amount; }
      else if (r2.side !== '매도') keepCountH += 1;
      if (r2.sellReview) reviewCountH += 1;
    }
    var ytdAfter = ytd;
    var allowanceAfter = policy.taxable ? Math.max(0, US_TAX_FREE_GAIN_KRW - ytdAfter) : null;
    /* 이 계획 때문에 늘어나는 세금 — 규칙대로면 0 이지만 적어 두지 않고 계산한다. */
    var overBy = function (v) { return Math.max(0, v - US_TAX_FREE_GAIN_KRW); };
    var expectedTax = policy.taxable ? Math.max(0, overBy(ytdAfter) - overBy(ytdIn)) * US_CAPITAL_GAINS_TAX_RATE : 0;
    var residualH = presetRound(Math.max(0, base.budget + sellTotalH - buyTotalH), 2);
    var residualNoteH = residualH > 0.005 ? base.residualNote : '';
    var noTradeH = buyCountH === 0 && sellCountH === 0 && holdCount === 0;
    var noteH = base.noTradeNote;
    if (!base.empty) {
      if (sellCountH > 0) {
        noteH = (rule === 'hybrid' ? '하이브리드 매도 ' : '매도 ') + sellCountH + '종목 · 매수 ' + buyCountH + '종목' + (reviewCountH ? ' · 매도 보류 ' + reviewCountH + '종목' : '');
      } else if (holdCount > 0 && rule !== 'no-sell') {
        noteH = '매도 보류 ' + holdCount + '종목 — 적립금 우선 조정' + (cappedCount ? ' · 부분 보류 ' + cappedCount + '종목' : '');
      } else if (buyCountH === 0 && base.sellReviewCount > 0 && rule !== 'no-sell') {
        noteH = '매도 보류 — 적립금 우선 조정';
      }
    }
    return {
      version: HYBRID_SELL_VERSION, rule: rule, policy: policy,
      rows: out, bandPp: bandPp, empty: base.empty,
      totalBefore: base.totalBefore, totalAfter: base.totalAfter,
      contribution: base.contribution, cash: base.cash, budget: base.budget,
      buyCount: buyCountH, sellCount: sellCountH, keepCount: keepCountH,
      buyTotal: presetRound(buyTotalH, 2), sellTotal: presetRound(sellTotalH, 2),
      reinvestTotal: presetRound(reinvestTotal, 2), reinvestCount: reinvestCount, proceedsLeft: presetRound(Math.max(0, proceedsLeft), 2),
      cashLimited: base.cashLimited, sellReviewCount: reviewCountH, holdCount: holdCount,
      cappedCount: cappedCount, lossSellCount: lossSellCount, bandExceeded: base.bandExceeded,
      residual: residualH, residualNote: residualNoteH, minResidualCount: base.minResidualCount,
      minOrderAmount: base.minOrderAmount,
      noTrade: noTradeH, noTradeNote: noteH, maxAbs: base.maxAbs,
      rebal: { needed: !base.empty && base.bandExceeded > 0, count: base.bandExceeded, maxAbs: base.maxAbs },
      fxRate: fxRate, ytdRealizedGainKrw: ytdIn, ytdRealizedAfterKrw: presetRound(ytdAfter, 0),
      allowanceBeforeKrw: allowanceStart == null ? null : presetRound(allowanceStart, 0),
      allowanceAfterKrw: allowanceAfter == null ? null : presetRound(allowanceAfter, 0),
      realizedGainKrw: presetRound(realizedGainKrw, 0), expectedTaxKrw: presetRound(expectedTax, 0), usTaxFreeGainKrw: US_TAX_FREE_GAIN_KRW,
      taxBasis: 'krw-at-each-settlement', sellBlock: policy.taxable ? opts.sellBlock || null : null, taxUnknown: taxUnknown,
      stockCapPct: opts.stockCap ? opts.stockCap.pct : null, stockCapCut: presetRound(stockCapCut, 2),
    };
  }
  /* ---- V48-HYBRID-SELL-END ---- */

  /* ---------------- v45 3-2 — 조건부 3계좌 통합 익스포저 1줄 바 (F, 순수 함수) ----------------
   * 설계서 §5 · 합의 F. 보유 입력이 1계좌라도 있을 때만 표시한다.
   * 부분 입력이면 '부분 집계(n/3 계좌)' — 미입력 계좌는 0%가 아니라 '미입력'으로 적고 분모에서 뺀다.
   * USD 노출은 etfs[].fx(환노출/환헤지/국내자산) + USD 현금, ISA 미국주식 슬리브는 r39-fx.json 결정(pick) 가정:
   * U0 → 100% · M5 → 50% · H0 → 0%. */
  /* ---- V45-EXPOSURE-START ---- */
  var EXPOSURE_PICK_FACTOR = { U0: 1, M5: 0.5, H0: 0 };
  var EXPOSURE_ACCOUNT_LABEL = { 'us-direct': '미국 직투', 'us-isa': '미국 ISA', 'kospi-isa': '한국 ISA' };
  function exposurePickFactor(pick) {
    return EXPOSURE_PICK_FACTOR[pick] != null ? EXPOSURE_PICK_FACTOR[pick] : 1;
  }
  /** opts: { accounts, holdings:{id:{cash,addCash,rows:[{key,qty,price}]}}, included:[ids], fxRate, fxDate, r39pick, equityKeysByAccount } */
  function computeExposure(opts) {
    opts = opts || {};
    var accounts = opts.accounts || [];
    var holdings = opts.holdings || {};
    var included = opts.included || [];
    var fxRate = Number(opts.fxRate) || 0;
    var pick = opts.r39pick || 'U0';
    var pickFactor = exposurePickFactor(pick);
    var eqMap = opts.equityKeysByAccount || {};
    var totalSum = 0, stockSum = 0, usdSum = 0, krSum = 0, foreignSum = 0;
    var perAccount = [];
    accounts.forEach(function (a) {
      if (included.indexOf(a.id) < 0) return;
      var h = holdings[a.id] || { cash: 0, addCash: 0, rows: [] };
      var isUsdAcct = a.currency === 'USD';
      var eq = eqMap[a.id] || [];
      var etfByKey = {};
      (a.etfs || []).forEach(function (e) { etfByKey[e.key] = e; });
      var total = 0, stock = 0, usd = 0, kr = 0, foreign = 0;
      (h.rows || []).forEach(function (row) {
        var v = (Number(row.qty) || 0) * (Number(row.price) || 0);
        if (!(v > 0)) return;
        var vKrw = isUsdAcct ? v * fxRate : v;
        var e = etfByKey[row.key] || {};
        total += vKrw;
        if (eq.indexOf(row.key) > -1) stock += vKrw;
        var usdFactor = 0;
        if (e.fx === '환노출') usdFactor = 1;
        else if (e.fx === '환헤지' || e.fx === '국내자산') usdFactor = 0;
        else if (e.currency === 'USD') usdFactor = 1; /* IEF·TLT — fx 속성 누락, 달러 자산 */
        if (a.id !== 'us-direct') usdFactor *= pickFactor; /* ISA 미국주식 슬리브의 환노출 가정(39R 결정) */
        usd += vKrw * usdFactor;
        if (e.fx === '국내자산') kr += vKrw;
        else foreign += vKrw;
      });
      var cashV = (Number(h.cash) || 0) + (Number(h.addCash) || 0);
      if (cashV > 0) {
        if (isUsdAcct) {
          var cKrw = cashV * fxRate;
          total += cKrw; usd += cKrw; foreign += cKrw;
        } else {
          total += cashV;
          kr += cashV; /* 원화 현금은 국내 자산 */
        }
      }
      perAccount.push({ id: a.id, label: EXPOSURE_ACCOUNT_LABEL[a.id] || a.id, total: total, stock: stock, usd: usd, kr: kr, foreign: foreign });
      totalSum += total; stockSum += stock; usdSum += usd; krSum += kr; foreignSum += foreign;
    });
    var missing = [];
    accounts.forEach(function (a) {
      if (included.indexOf(a.id) < 0) missing.push({ id: a.id, label: EXPOSURE_ACCOUNT_LABEL[a.id] || a.id });
    });
    var pctOf = function (v) {
      if (!(totalSum > 0)) return null;
      return Math.round((v / totalSum) * 1000) / 10;
    };
    var stockPct = pctOf(stockSum);
    return {
      includedCount: included.length,
      totalAccounts: accounts.length,
      partial: included.length > 0 && included.length < accounts.length,
      missing: missing,
      included: included.slice(),
      perAccount: perAccount,
      stockPct: stockPct,
      defensePct: stockPct == null ? null : Math.round((100 - stockPct) * 10) / 10,
      usdPct: pctOf(usdSum),
      krPct: pctOf(krSum),
      foreignPct: pctOf(foreignSum),
      krMissing: included.indexOf('kospi-isa') < 0,
      pick: pick,
      pickFactor: pickFactor,
      fxRate: fxRate,
      fxDate: opts.fxDate || null,
      totalKrw: totalSum,
    };
  }
  /* ---- V45-EXPOSURE-END ---- */

  /* ---------------- v46 3-3 — 판정 이력 · 운영 무결성(SLA) 읽기 전용 뷰어 (순수 함수) ----------------
   * 합의 C(2026-12-26): 신규 로그 체계 없음 — 기존 로그 파일(수집 기록 · 전진 섀도우 원장 · 관측 밴드 · 월별 스냅숏)만
   * 읽어 보여 주는 읽기 전용 카드. 12개월 미만은 수익률·성과 숫자를
   * 완전 마스킹(표본 축적 중 n/12), 12개월 이후에도 판정어 없이 중립 기술통계·관측 밴드 이탈 사실만.
   * 승격은 사전 등록 36/60개월 게이트를 따른다. 이 블록은 판정·비중·주문·로그를 바꾸지 않는다. */
  /* ---- V46-SLA-VIEW-START ---- */
  var SLA_MASK_MONTHS = 12;
  var SLA_ACCT_LABEL = { 'us-direct': '미국 직투', 'us-isa': '미국 ISA', 'kospi-isa': '한국 ISA' };

  function slaKst(iso) {
    if (!iso) return '—';
    var t = Date.parse(iso);
    if (!isFinite(t)) return String(iso);
    var d = new Date(t + 9 * 3600 * 1000);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
  }
  function slaFullDate(v) {
    if (!v) return '—';
    var s = String(v);
    return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s;
  }
  function slaDurMin(min) {
    if (min == null || min === '' || !isFinite(Number(min))) return '—';
    var m = Math.round(Number(min));
    var sign = m < 0 ? '-' : '';
    var abs = Math.abs(m);
    if (abs < 60) return sign + abs + '분';
    var h = Math.floor(abs / 60);
    var r = abs % 60;
    return sign + h + '시간' + (r ? ' ' + r + '분' : '');
  }
  function slaShortSha(sha) {
    if (!sha) return '—';
    var s = String(sha);
    return s.length > 16 ? s.slice(0, 8) + '…' + s.slice(-6) : s;
  }
  function slaNum(n) {
    if (n == null || !isFinite(Number(n))) return '—';
    return String(Math.round(Number(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function slaSampleMonths(sla) {
    var s = sla && sla.sample;
    if (!s) return 0;
    var n = Number(s.n);
    if (isFinite(n) && n >= 0) return Math.floor(n);
    /* 두 원장이 모두 채운 개월 수 — 한쪽만 앞서 있어도 성과 숫자를 먼저 열지 않는다. */
    var mn = null;
    if (Array.isArray(s.ledgers)) s.ledgers.forEach(function (l) { var k = Number(l && l.observationCount); if (isFinite(k) && (mn == null || k < mn)) mn = Math.floor(k); });
    return mn == null ? 0 : Math.max(0, mn);
  }
  function slaSampleMasked(sla) { return slaSampleMonths(sla) < SLA_MASK_MONTHS; }
  function slaSampleLabel(sla) {
    var n = slaSampleMonths(sla);
    return slaSampleMasked(sla) ? '표본 축적 중 ' + n + '/' + SLA_MASK_MONTHS : '관측 ' + n + '개월';
  }
  function slaHashLabel(status) {
    return status === 'match' ? '일치' : status === 'mismatch' ? '불일치' : status === 'pending' ? '대기' : '없음';
  }
  function slaStrategyText(strategy) {
    if (!strategy) return '—';
    if (typeof strategy === 'string') return strategy;
    var bits = [];
    if (strategy.text) bits.push(String(strategy.text).replace(/^없음\s*—\s*/, ''));
    if (strategy.bandPp != null) bits.push('밴드 ±' + strategy.bandPp + '%p');
    if (strategy.dcaKrwPerMonth != null) bits.push('월 ' + slaNum(strategy.dcaKrwPerMonth) + '원');
    if (strategy.costBps != null) bits.push('비용 ' + strategy.costBps + 'bp');
    if (strategy.taxRate != null) bits.push('세금 ' + Math.round(Number(strategy.taxRate) * 100) + '%');
    return bits.join(' · ') || '—';
  }

  /** 표본 누적 상태 — 12개월 미만이면 중립 기술통계·관측 밴드 사실도 그리지 않는다(완전 마스킹). */
  function slaSampleHtml(sla) {
    var s = (sla && sla.sample) || {};
    var n = slaSampleMonths(sla);
    var masked = slaSampleMasked(sla);
    var gate = s.gate || {};
    var interim = gate.interimMonths != null ? gate.interimMonths : gate.r39InterimMonths != null ? gate.r39InterimMonths : 36;
    var finalM = gate.maxMonths != null ? gate.maxMonths : gate.r39FinalMonths != null ? gate.r39FinalMonths : 60;
    var evalMonths = Array.isArray(gate.evaluationMonths) && gate.evaluationMonths.length ? gate.evaluationMonths : [36, 48, 60];
    var out = '<div class="sla-block">';
    out += '<h3 class="sla-h">표본 누적 상태</h3>';
    out += '<div class="sla-row"><span class="sla-chip' + (masked ? ' mask' : '') + '">' + esc(slaSampleLabel(sla)) + '</span>' +
      '<span class="sla-dim">O0(2026년 12월 월말) 봉인 이후 완료된 월 기준</span></div>';
    if (masked) {
      out += '<p class="sla-note">12개월 미만 — 수익률·성과 숫자를 표시하지 않습니다(완전 마스킹).</p>';
    } else {
      out += '<p class="sla-note">관측 ' + n + '개월 — 수익률은 중립 기술통계로만 병기하고, 관측 밴드 이탈은 판정어 없이 사실만 적습니다.</p>';
      if (Array.isArray(s.neutralStats) && s.neutralStats.length) {
        out += '<ul class="sla-list sla-stats">' + s.neutralStats.map(function (x) {
          return '<li><b>' + esc(String(x && x.label != null ? x.label : '')) + '</b> ' + esc(String(x && x.value != null ? x.value : '')) + '</li>';
        }).join('') + '</ul>';
      }
      if (Array.isArray(s.observedBand) && s.observedBand.length) {
        out += '<ul class="sla-list">' + s.observedBand.map(function (x) { return '<li>' + esc(String(x)) + '</li>'; }).join('') + '</ul>';
      }
    }
    out += '<p class="sla-note"><b>승격 게이트</b> — 사전 등록 평가 시점 ' + evalMonths.map(function (m) { return esc(String(m)); }).join(' · ') + '개월(최대 관측 ' + esc(String(finalM)) + '개월). ' +
      esc(String(interim)) + '개월은 승격 심사가 아닌 1차 안전성 점검이며, 최종 승격 판단은 ' + esc(String(finalM)) + '개월 게이트를 따릅니다.</p>';
    var ledgers = Array.isArray(s.ledgers) ? s.ledgers : [];
    if (ledgers.length) {
      out += '<ul class="sla-list">' + ledgers.map(function (l) {
        var accts = Array.isArray(l.accounts) && l.accounts.length ? ' (' + l.accounts.map(function (id) { return SLA_ACCT_LABEL[id] || id; }).join(' · ') + ')' : '';
        var anchor = l.anchorPending || !l.anchorDate ? 'anchor 대기' : 'anchor ' + slaFullDate(l.anchorDate);
        var miss = Number(l.missingMonths) > 0 ? ' · 결측 월 ' + l.missingMonths + '개월' : ' · 결측 월 없음';
        var line = '<b>' + esc(String(l.label || l.id || '전진 섀도우')) + '</b>' + esc(accts) + ' — 관측 ' + esc(String(l.observationCount != null ? l.observationCount : 0)) + '개월 · 관측 ' +
          esc(String(l.observationsLen != null ? l.observationsLen : 0)) + '건 · 평가 ' + esc(String(l.evaluationsLen != null ? l.evaluationsLen : 0)) + '건 · ' + esc(anchor) + esc(miss);
        if (l.status) line += '<br /><span class="sla-dim">상태: ' + esc(String(l.status)) + '</span>';
        if (l.operational && l.operational.liveReplacementApproved != null) line += '<br /><span class="sla-dim">실전 교체 승인: ' + (l.operational.liveReplacementApproved ? '있음' : '없음') + '</span>';
        return '<li>' + line + '</li>';
      }).join('') + '</ul>';
    }
    return out + '</div>';
  }

  /** 사전 합의 관측 밴드(36R L0 밴드) — 사실 요약만(수익률 숫자는 담지 않는다). */
  function slaBandHtml(sla) {
    var b = sla && sla.band;
    if (!b) return '';
    var bands = Array.isArray(b.bandsPp) && b.bandsPp.length ? b.bandsPp.map(function (p) { return '±' + p + '%p'; }).join(' · ') : '—';
    var hist = b.historicalReference || {};
    var accs = hist.accounts && typeof hist.accounts === 'object' ? Object.keys(hist.accounts) : [];
    var facts = accs.map(function (k) {
      var x = hist.accounts[k] || {};
      var fg = Array.isArray(x.failedGates) && x.failedGates.length ? '사전 게이트 미충족 ' + x.failedGates.join('·') : '사전 게이트 미충족 없음';
      return (SLA_ACCT_LABEL[k] || k) + ' ' + fg;
    }).join(' / ');
    return '<p class="sla-note"><b>사전 합의 관측 밴드(36R L0 밴드 · ' + esc(slaFullDate(b.generatedAt)) + ')</b> — 밴드 ' + esc(bands) +
      (b.allowedMddPct != null ? ' · MDD 한도 ' + esc(String(b.allowedMddPct)) + '%' : '') +
      '. 역사 참고 구간(2016~2026) 게이트 사실: ' + esc(facts || '기록 없음') + ' — 역사 참고이며 승격 판정이 아닙니다.</p>';
  }

  /** O0 봉인 상태 — 두 원장이 모두 봉인돼야 '봉인됨', 하나면 '부분 봉인'. */
  function slaSealLabel(o0) {
    if (!o0) return '대기';
    if (o0.mismatch) return '앵커 불일치';
    if (o0.sealed) return '봉인됨';
    return o0.partial ? '부분 봉인 ' + o0.sealedCount + '/' + o0.ledgerCount : '대기';
  }
  function slaRunLabel(run) {
    if (!run) return '';
    if (run.outcome === 'success') return '성공(자료 갱신)';
    if (run.outcome === 'no_change') return '성공(새 자료 없음)';
    if (run.outcome === 'failure') return '실패' + (run.failedStep ? ' — ' + run.failedStep : '');
    return '결과 기록 없음';
  }

  /** 자동 수집 · 봉인 SLA 블록. */
  function slaLiveHtml(sla, nowMs) {
    var live = (sla && sla.live) || {};
    var hash = (sla && sla.hash) || {};
    var anchors = (sla && sla.anchors) || {};
    var o0 = (sla && sla.o0) || {};
    var ev = sla && sla.evidence ? sla.evidence : null;
    var recent = Array.isArray(live.recent) ? live.recent : [];
    var latest = recent[0] || null;
    var xUs = anchors.XNYS || {};
    var xKr = anchors.XKRX || {};
    var rows = [];
    if (latest && latest.at) {
      rows.push(['최근 수집', '<b>' + esc(slaKst(latest.at)) + ' KST</b> · seq ' + esc(String(latest.seq != null ? latest.seq : '—')) + ' · ' + esc(String(latest.workflow || '—')) + '(' + esc(String(latest.event || '—')) + ') · 커밋 ' + esc(String(latest.commit || '—')) + ' · run ' + esc(String(latest.runId || '—'))]);
      /* 24시간 판정은 번들을 만든 때가 아니라 **지금 보는 때** 기준으로 한다. 예전에는 만든 순간의 답이 며칠이고 남았다. */
      var runs = live.runs || {};
      var okAt = Date.parse(runs.lastOkAt || latest.at);
      var viewAt = nowMs != null ? nowMs : Date.now();
      var res = runs.last ? '<b class="sla-' + (runs.last.outcome === 'failure' ? 'warn' : 'ok') + '">' + esc(slaRunLabel(runs.last)) + '</b> · ' + esc(slaKst(runs.last.at)) + ' KST' : esc(String(latest.result || '자료 갱신'));
      if (isFinite(okAt)) res += viewAt - okAt <= 24 * 3600 * 1000 ? ' · 최근 24시간 내 성공 있음' : ' · 최근 24시간 초과 — 갱신 지연 가능';
      if (runs.failuresLast14 > 0) res += ' · 최근 14회 중 실패 ' + esc(String(runs.failuresLast14)) + '회';
      if (!runs.present) res += ' · <span class="sla-dim">실패 이력은 아직 기록되지 않습니다</span>';
      rows.push(['최근 실행', res]);
      var lag = esc(slaDurMin(latest.buildLagMin)) + ' (기록 − 빌드)';
      if (latest.cronLagMin != null) lag += ' · cron 예정 대비 +' + esc(slaDurMin(latest.cronLagMin));
      else lag += ' · 수동 실행';
      rows.push(['수집 지연', lag]);
    } else {
      rows.push(['최근 수집', '기록 0건 — 자동 수집 기록이 없습니다']);
      rows.push(['수집 지연', '—']);
    }
    var logLine = 'live-update-log entries ' + esc(String(live.entryCount != null ? live.entryCount : 0)) + '건';
    if (live.updatedAt) logLine += ' · 최신 갱신 ' + esc(slaKst(live.updatedAt)) + ' KST';
    if (live.maxGapMin != null) logLine += ' · 기록 간격 최대 ' + esc(slaDurMin(live.maxGapMin)) + ' · 24시간 초과 공백 ' + esc(String(live.gapsOver24h != null ? live.gapsOver24h : 0)) + '회';
    rows.push(['수집 기록', logLine]);

    var anchorTxt = o0.sealed ? 'anchor 기록됨(2/2)' : o0.partial ? 'anchor ' + o0.sealedCount + '/' + o0.ledgerCount + ' — 나머지 대기' : 'anchor 대기';
    var o0Text = '<b' + (o0.partial || o0.mismatch ? ' class="sla-warn"' : '') + '>' + esc(slaSealLabel(o0)) + '</b>' + ' — ' + (o0.sealed ? '예정 시각 ' : '') + esc(String(o0.scheduledSeal || '미국·한국 12월 마지막 종가가 모두 들어온 뒤')) + (o0.sealed ? '' : ' 예정') +
      ' · 시장별 앵커 XNYS ' + esc(slaFullDate(xUs.lastSession)) + (xUs.monthEndHoliday ? '' : ' 정상 거래일') +
      ' · XKRX ' + esc(slaFullDate(xKr.lastSession)) + (xKr.monthEndHoliday ? ' (' + esc(String(xKr.holidayName || '휴장')) + ' → 직전 거래일)' : '') +
      ' · 현재 관측 ' + esc(String(o0.observationCount != null ? o0.observationCount : 0)) + '건 / ' + anchorTxt;
    if (ev) o0Text += ' · P0 증빙 passed ' + (ev.passed ? 'true' : 'false') + ' · o0Approved ' + (ev.o0Approved ? 'true' : 'false');
    rows.push(['O0 기준선 봉인', o0Text]);

    var hStatus = hash.status || 'none';
    var hText = '<b class="sla-' + (hStatus === 'match' ? 'ok' : hStatus === 'mismatch' ? 'warn' : 'dim') + '">' + esc(slaHashLabel(hStatus)) + '</b>';
    if (hStatus === 'match') {
      hText += ' — data/backtest.json SHA-256 ' + esc(slaShortSha(hash.currentSha256)) + ' == 최신 기록 sha256After · 기준선 대조 완료 · 체인 ' + esc(String(hash.checkedEntries != null ? hash.checkedEntries : 0)) + '/' + esc(String(live.entryCount != null ? live.entryCount : hash.checkedEntries != null ? hash.checkedEntries : 0)) + '건';
    } else if (hStatus === 'mismatch') {
      hText += ' — ' + esc(hash.brokenAt === 'current' ? '현재 data/backtest.json 해시가 최신 기록과 다름' : 'seq ' + String(hash.brokenAt) + ' 연결 불일치') +
        ' · 현재 ' + esc(slaShortSha(hash.currentSha256)) + ' vs 기록 ' + esc(slaShortSha(hash.lastLoggedSha256));
    } else if (hStatus === 'pending') {
      hText += ' — 기준선만 있고 수집 기록 0건';
    } else {
      hText += ' — live-update-log 또는 기준선 해시 없음';
    }
    rows.push(['해시 무결성', hText]);

    var ledgers = sla && sla.sample && Array.isArray(sla.sample.ledgers) ? sla.sample.ledgers : [];
    var missSum = 0;
    ledgers.forEach(function (l) { var m = Number(l && l.missingMonths); if (isFinite(m) && m > 0) missSum += m; });
    var n = slaSampleMonths(sla);
    rows.push(['결측 월', (missSum > 0 ? esc(String(missSum)) + '개월' : '없음') + ' — 관측 ' + esc(String(n)) + '개월' + (n === 0 ? ' (관측 시작 전)' : '')]);

    var snaps = Array.isArray(sla && sla.macroSnapshots) ? sla.macroSnapshots : [];
    if (snaps.length) {
      rows.push(['월별 스냅숏', snaps.map(function (s) {
        var c = s.counts || {};
        return esc(String(s.month || '—')) + (s.attempt != null ? ' (attempt ' + esc(String(s.attempt)) + ')' : '') + ' · ' +
          esc(String(s.capturedAtLocal || slaKst(s.capturedAt) + ' KST')) + ' · sources ' + esc(String(c.sources != null ? c.sources : '—')) +
          ' · warnings ' + esc(String(c.warnings != null ? c.warnings : s.warningsCount != null ? s.warningsCount : '—')) +
          ' · missing ' + esc(String(c.missing != null ? c.missing : s.missingCount != null ? s.missingCount : '—'));
      }).join(' / ')]);
    } else {
      rows.push(['월별 스냅숏', '스냅숏 없음']);
    }

    var out = '<div class="sla-block">';
    out += '<h3 class="sla-h">자동 수집 · 봉인 SLA</h3>';
    out += '<ul class="sla-kv">' + rows.map(function (r) { return '<li><span class="sla-k">' + r[0] + '</span><span class="sla-v">' + r[1] + '</span></li>'; }).join('') + '</ul>';
    if (recent.length) {
      out += '<details class="sla-runs"><summary>최근 수집 기록 ' + recent.length + '건 보기</summary>' +
        '<div class="sla-tbl-wrap"><table class="sla-tbl"><thead><tr><th>seq</th><th>시각(KST)</th><th>워크플로</th><th>커밋</th><th>변경</th><th>지연</th></tr></thead><tbody>' +
        recent.map(function (r) {
          var lagCell = slaDurMin(r.buildLagMin) + (r.cronLagMin != null ? ' · +' + slaDurMin(r.cronLagMin) : '');
          return '<tr><td>' + esc(String(r.seq != null ? r.seq : '—')) + '</td><td>' + esc(slaKst(r.at)) + '</td><td>' + esc(String(r.workflow || '—')) +
            (r.event === 'schedule' ? '' : ' <span class="sla-dim">수동</span>') + '</td><td>' + esc(String(r.commit || '—')) + '</td><td>' +
            esc(String(r.changedCount != null ? r.changedCount : '—')) + '개</td><td>' + esc(lagCell) + '</td></tr>';
        }).join('') + '</tbody></table></div></details>';
    }
    return out + '</div>';
  }

  /** 엔진 · 전략 스냅숏 블록 (읽기 전용 메타). */
  function slaEngineHtml(sla) {
    var eng = (sla && sla.engine) || {};
    var ev = sla && sla.evidence ? sla.evidence : null;
    var ends = eng.backtestEnds && typeof eng.backtestEnds === 'object' ? eng.backtestEnds : {};
    var endsTxt = Object.keys(ends).map(function (k) { return (SLA_ACCT_LABEL[k] || k) + ' ' + slaFullDate(ends[k]); }).join(' · ');
    var rows = [];
    rows.push(['앱 · 엔진', '앱 캐시 ' + esc(String(eng.cache || '—')) + ' · 엔진 번들 ' + esc(slaShortSha(eng.engineBundleSha256))]);
    rows.push(['데이터 기준', 'data/backtest.json builtAt ' + esc(slaKst(eng.backtestBuiltAt)) + ' KST' + (endsTxt ? ' · 종가 기준일 ' + esc(endsTxt) : '') + ' · SHA-256 ' + esc(slaShortSha(eng.backtestSha256))]);
    if (eng.cycleBuiltAt || eng.cycleUsAsOf || eng.cycleKrAsOf) {
      rows.push(['사이클 기준월', '미국 ' + esc(String(eng.cycleUsAsOf || '—')) + ' · 한국 ' + esc(String(eng.cycleKrAsOf || '—')) + ' · 데이터 ' + esc(slaKst(eng.cycleBuiltAt)) + ' KST']);
    }
    if (ev) {
      var testsTxt = Array.isArray(ev.tests) && ev.tests.length ? ' · tests ' + ev.tests.map(function (t) { return String(t.pass != null ? t.pass : '—') + '/' + String(t.total != null ? t.total : '—'); }).join(', ') : '';
      rows.push(['P0 증빙', 'passed ' + (ev.passed ? 'true' : 'false') + ' · codeCommit ' + esc(String(ev.codeCommit || '—')) + ' · o0Approved ' + (ev.o0Approved ? 'true' : 'false') + esc(testsTxt) + ' · ' + esc(slaKst(ev.generatedAt)) + ' KST']);
    }
    var ledgers = sla && sla.sample && Array.isArray(sla.sample.ledgers) ? sla.sample.ledgers : [];
    if (ledgers.length) {
      rows.push(['전략 스냅숏', ledgers.map(function (l) { return esc(String(l.label || l.id || '원장')) + ': ' + esc(slaStrategyText(l.strategy)); }).join(' · ')]);
    }
    var out = '<div class="sla-block">';
    out += '<h3 class="sla-h">엔진 · 전략 스냅숏</h3>';
    out += '<ul class="sla-kv">' + rows.map(function (r) { return '<li><span class="sla-k">' + r[0] + '</span><span class="sla-v">' + r[1] + '</span></li>'; }).join('') + '</ul>';
    return out + '</div>';
  }

  /** 메인 — 판정 이력 · 운영 무결성(SLA) 읽기 전용 카드(접힌 details). 자료가 없어도 안전하게 그린다. */
  function slaViewHtml(sla) {
    var a = sla && typeof sla === 'object' && sla.kind ? sla : null;
    var head = '<summary>판정 이력 · 운영 무결성(SLA) <span class="sla-ro">읽기 전용</span></summary>';
    if (!a) {
      return '<section class="card sec-sla" id="sla-viewer"><details class="sla-details">' + head +
        '<div class="sla-body"><p class="sla-note">SLA 자료가 없습니다 — app/sla-data.js 번들을 찾지 못했거나 비어 있습니다(읽기 전용). 이 카드는 판정·비중·주문·로그를 바꾸지 않습니다.</p></div>' +
        '</details></section>';
    }
    return '<section class="card sec-sla" id="sla-viewer"><details class="sla-details">' + head +
      '<div class="sla-body">' +
      slaSampleHtml(a) + slaBandHtml(a) + slaLiveHtml(a, null) + slaEngineHtml(a) +
      '<p class="sla-foot">읽기 전용 — 기존 로그 파일(수집 기록 · 전진 섀도우 원장 · 관측 밴드 · 월별 스냅숏)만 읽어 만든 요약입니다. 새 기록·판정·평가를 만들지 않으며 판단·비중·주문·로그를 바꾸지 않습니다. · 번들 생성 ' + esc(slaKst(a.generatedAt)) + ' KST</p>' +
      '</div></details></section>';
  }
  /* ---- V46-SLA-VIEW-END ---- */

  function v26ShareFor(account) {
    var v = MCC && MCC.v26;
    if (!v) return null;
    var c = account.market === 'kr' ? (v.kr && v.kr.current) : (v.us && v.us.current);
    if (!c || !MCE.cycle || !MCE.cycle.seasonWeights) return null;
    var w = MCE.cycle.seasonWeights(c);
    return w && MCE.cycle.seasonWeightsToShare ? MCE.cycle.seasonWeightsToShare(w) : null;
  }

  /* ---------------- 계산 ---------------- */
  function accountDef() {
    return F.accounts.accounts.filter(function (a) { return a.id === tab; })[0];
  }

  function holdingsFor(account) {
    var saved = state.accounts[account.id] || {};
    var rows = F.momentum[account.id] || [];
    var out = { cash: Number(saved.cash) || 0, addCash: Number(saved.addCash) || 0 };
    account.etfs.forEach(function (etf) {
      var row = rows.filter(function (r) { return String(r.symbol).split(/\s+/)[0] === etf.key; })[0];
      var price = saved.price && saved.price[etf.key] != null ? Number(saved.price[etf.key]) : row ? row.price : 0;
      var ticker = saved.ticker && saved.ticker[etf.key];
      if ((!saved.price || saved.price[etf.key] == null) && ticker) {
        var opt = coreOptionList().filter(function (o) { return o.ticker === ticker; })[0];
        if (opt && isUsCore(account, etf.key)) price = opt.price;
      }
      out[etf.key] = {
        qty: saved.qty && saved.qty[etf.key] != null ? Number(saved.qty[etf.key]) : 0,
        price: price,
        avgCost: saved.avgCost && saved.avgCost[etf.key] != null ? Number(saved.avgCost[etf.key]) : 0,
      };
    });
    return out;
  }

  function hasHoldings(account) {
    var h = holdingsFor(account);
    if (Number(h.cash) > 0 || Number(h.addCash) > 0) return true;
    return account.etfs.some(function (e) { return Number(h[e.key] && h[e.key].qty) > 0; });
  }

  function modelInput(account) {
    var g = F.golden[account.id];
    return {
      accounts: F.accounts,
      accountsV26: F.accountsV26 || null,
      accountId: account.id,
      asOf: state.asOf || todayISO(),
      macroUS: macroWithAuto(F.macroUS),
      /* macroKR — 41라운드부터 9개는 tools/build_manual_kr.mjs 가 ECOS 로 매일 받아 픽스처에 써 두고,
       *  앱은 그 값을 그대로 읽는다(지표별 auto 플래그가 픽스처에 실려 있다). 수출(kr-4)만 수동. */
      macroKR: F.macroKR,
      momentum: F.momentum,
      fundamental: F.fundamental,
      holdings: holdingsFor(account),
      priorState: {
        asOf: g.stateLog.asOf,
        stage: g.stateLog.stage,
        regime: g.stateLog.regime,
        second: g.stateLog.second,
      },
      stopListAnswers: state.stopList || {},
      manualStage: unexpired(state.manualStage),
      evacuation: unexpired(state.evacuation),
      macroOverrides: liveMacroOverrides(account.market),
      creditSpread: state.creditSpread == null ? null : Number(state.creditSpread),
      /* 23라운드 ② — 이익축 보완(FRED CPATAX). 엔진이 미국 계좌에만 쓰고, 단계 판정에는 넣지 않는다. */
      profitFallback: MCB && MCB.profitFallback ? MCB.profitFallback : null,
    };
  }

  function computeModel() {
    var account = accountDef();
    /* 29라운드 — 실전 엔진은 기본 'legacy-excel'. 'unified-v26' 은 명시 설정(localStorage)일 때만 쓰고,
     *  그때 필요한 계절 비중(shareOverride)은 이 상위 레이어가 cycle.js(번들 MCE.cycle)로 계산해 주입한다.
     *  엔진(engine/index.js)은 cycle.js 를 import 하지 않는다 — 29라운드 합의 B. */
    var engine = state.allocationEngine === 'unified-v26' ? 'unified-v26' : 'legacy-excel';
    var v26Share = engine === 'unified-v26' ? v26ShareFor(account) : null;
    model = MCE.runModel(Object.assign(modelInput(account), { allocationEngine: engine, shareOverride: v26Share }));
    return model;
  }

  /* 29라운드 합의 A — 'unified-v26' 을 명시했는데 신호가 결측이면 엔진이 던진다.
   *  여기서 legacy 로 조용히 되돌리지 않고, 화면을 멈추고 사유·복구 버튼을 보여 준다. */
  var engineError = null;
  function compute() {
    try {
      computeModel();
      engineError = null;
    } catch (e) {
      engineError = e;
    }
  }

  /* ---------------- 18라운드 ⑤ — 10지표 중 자동 7개 ----------------
   * data/backtest.json 의 indicatorsAuto(FRED 자동 수집)를 픽스처 위에 덮는다.
   * ISM 3종은 공식 API 가 없어 수동 입력을 유지하고, 화면에 최종 업데이트 경과일을 붙인다.
   * 자동 수집이 실패하면 이 블록이 없으므로 픽스처(수동 스냅숏)가 그대로 쓰인다. */
  function autoIndicators() {
    var b = MCB && MCB.indicatorsAuto;
    return b && Array.isArray(b.indicators) && b.indicators.length ? b : null;
  }

  /** 만료일이 지난 예외(수동 단계·급락장 가이드)는 계산에 넣지 않는다. 엔진은 날짜를 적기만 하고 끄지 않는다. */
  function unexpired(x) {
    return x && !(x.expiresAt && x.expiresAt < todayISO()) ? x : null;
  }
  /** 직접 고친 지표 값 중 지금도 유효한 것 — 고친 뒤 더 새로운 발표가 들어온 지표는 새 발표를 쓴다. */
  function liveMacroOverrides(market) {
    var saved = (state.macro && state.macro[market]) || {};
    var out = {};
    (macroWithAuto(market === 'kr' ? F.macroKR : F.macroUS).indicators || []).forEach(function (ind) {
      var o = saved[ind.id];
      if (!o) return;
      var since = o.savedFor || o.obsDate;
      if (since && ind.obsDate && String(ind.obsDate) > String(since)) return;
      out[ind.id] = o;
    });
    return out;
  }
  function macroWithAuto(base) {
    var block = autoIndicators();
    if (!block) return base;
    var byId = {};
    block.indicators.forEach(function (i) {
      if (i && !i.failed) byId[i.id] = i;
    });
    var autoCount = 0;
    var indicators = base.indicators.map(function (ind) {
      var a = byId[ind.id];
      if (!a) return Object.assign({}, ind, { auto: false });
      autoCount += 1;
      return Object.assign({}, ind, {
        current: a.current != null ? a.current : ind.current,
        prior: a.prior != null ? a.prior : ind.prior,
        prior2: a.prior2 != null ? a.prior2 : ind.prior2,
        obsDate: a.obsDate || ind.obsDate,
        allowDays: a.allowDays != null ? a.allowDays : ind.allowDays,
        releaseDate: null,
        nextRelease: null,
        auto: true,
        autoSource: a.source || null,
        autoNote: a.note || null,
        releaseLag: a.releaseLag || null,
        collectedAt: a.collectedAt || block.collectedAt || null,
        /* 27라운드 B — T10Y2Y·HY OAS 는 월간 기준(전월 말) 정렬. 당월 잠정(MTD)·전일 변동은 참고 전용. */
        basis: a.basis || null,
        basisMonth: a.basisMonth || null,
        mtd: a.mtd || null,
        prevDay: a.prevDay || null,
      });
    });
    /* 19라운드 P0-1 — 이 픽스처에 자동 수집 값이 하나도 안 붙었으면(한국 계좌)
     * 원래 스냅숏 문구를 그대로 둔다. '자동 7 + 수동 3 — ISM 3종' 같은 미국 문구가
     * 한국 탭에 덮여 보이던 경로를 없앤다. */
    if (autoCount === 0) return base;
    const manualCount = indicators.length - autoCount;
    return Object.assign({}, base, {
      indicators: indicators,
      snapshot: {
        kind: 'auto-manual-' + autoCount + '-' + manualCount,
        collectedAt: block.collectedAt || null,
        label: '자동 ' + autoCount + ' + 수동 ' + manualCount + ' — ISM ' + manualCount + '종만 직접 입력',
        note:
          'GDP·실업률·비농업고용·근원 CPI·Fed 중간값·10Y-2Y·HY OAS 는 FRED 자료로 매일 자동 갱신되고, ISM ' +
          manualCount +
          '종은 공식 API 가 없어 직접 입력합니다(표의 경과일 참고).',
      },
    });
  }

  /* ---------------- 포맷 ---------------- */
  function pct(x, d) {
    if (x == null || !isFinite(x)) return '—';
    return x.toFixed(d == null ? 1 : d) + '%';
  }
  function signed(x, d) {
    if (x == null || !isFinite(x)) return '—';
    var s = x.toFixed(d == null ? 1 : d);
    return (x > 0 ? '+' : '') + s;
  }
  /** 주문 수량 표시 — 주문 최소 단위(0.0001주)까지 그대로, 내부 수량을 넘지 않게 내림으로 보여 준다.
   *  (2027-01-02 P0) 예전에는 `(Math.round(q*10000)/10000).toLocaleString('ko-KR')` 의 기본 소수 3자리 반올림 때문에
   *  6.2658주가 6.266주(공제 한도 초과), 0.6766주가 0.677주(예산 $1,000.42)로 보였다. 주문표·조정 화면 모두 이 함수를 쓴다. */
  function fmtQty(q) {
    var n = Number(q);
    if (q == null || !isFinite(n)) return '—';
    var sign = n < 0 ? '−' : '';
    var a = Math.floor(Math.abs(n) * 10000 + 1e-7) / 10000;
    return sign + a.toLocaleString('ko-KR', { maximumFractionDigits: 4, minimumFractionDigits: 0 });
  }
  function money(x) {
    if (x == null || !isFinite(x)) return '—';
    var cur = accountDef().currency;
    var rounded = Math.round(x);
    return (cur === 'USD' ? '$' : '') + rounded.toLocaleString('ko-KR') + (cur === 'USD' ? '' : '원');
  }
  function usd(v) {
    if (v == null || !isFinite(v)) return '—';
    var sign = v < 0 ? '−' : '';
    return sign + '$' + Math.round(Math.abs(v)).toLocaleString('en-US');
  }
  function won(v) {
    if (v == null || !isFinite(v)) return '—';
    var sign = v < 0 ? '−' : '';
    return sign + Math.round(Math.abs(v)).toLocaleString('ko-KR') + '원';
  }
  function wonShort(v) {
    if (v == null || !isFinite(v)) return '—';
    var a = Math.abs(v);
    var sign = v < 0 ? '−' : '';
    if (a >= 1e8) {
      var eok = a / 1e8;
      return sign + (eok >= 100 ? Math.round(eok).toLocaleString('ko-KR') : eok.toFixed(1)) + '억원';
    }
    if (a >= 1e4) return sign + Math.round(a / 1e4).toLocaleString('ko-KR') + '만원';
    return sign + Math.round(a).toLocaleString('ko-KR') + '원';
  }
  function btMoney(v, cur) {
    return cur === 'USD' ? usd(v) : wonShort(v);
  }
  function btMoneyCompact(v, cur) {
    if (v == null || !isFinite(v)) return '—';
    var sign = v < 0 ? '−' : '';
    var a = Math.abs(v);
    if (cur === 'USD') {
      if (a >= 1e6) return sign + '$' + (a / 1e6).toFixed(2) + 'M';
      if (a >= 1e3) return sign + '$' + Math.round(a / 1e3) + 'k';
      return sign + '$' + Math.round(a);
    }
    return wonShort(v);
  }
  /** 소수 1자리 백분율, 음수는 '−'로. */
  function pct1(v) {
    if (v == null || !isFinite(v)) return '—';
    return v.toFixed(1).replace('-', '−') + '%';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function seasonWord(label) {
    var m = /^(?:초|늦)?(겨울|봄|여름|가을)/.exec(label || '');
    return m ? m[1] : label;
  }
  var SEASON_CLOCK = ['spring', 'summer', 'autumn', 'winter'];
  /* 21라운드 — 1번 히어로도 2번과 같은 개념을 쓴다.
     1등 계절과 2등 계절이 시계방향으로 이웃할 때만 초/늦 접두어를 붙인다(다음=늦, 이전=초).
     격차 판단은 앱에 이미 있는 '전환 감시' 기준(2등/1등 ≥ 0.65)을 그대로 쓴다 —
     그보다 벌어졌으면 확실한 중심 구간으로 보고 계절명만 쓴다. 판정 점수·비중은 건드리지 않는다(글자만). */
  function regimeSeasonWord(regime) {
    var base = seasonWord(regime.label);
    var key = regime.key;
    var secondKey = regime.second && regime.second.key;
    if (!key || !secondKey || key === secondKey) return base;
    var top = regime.fitness ? Number(regime.fitness[key]) : NaN;
    var secondVal = Number(regime.second.value);
    if (!isFinite(top) || top <= 0 || !isFinite(secondVal)) return base;
    var ratio = secondVal / top; // 앱이 이미 쓰는 '전환 감시' 기준과 같은 비율(2등/1등)
    if (ratio < 0.65 || ratio >= 1) return base;
    var i = SEASON_CLOCK.indexOf(key);
    if (i < 0) return base;
    if (secondKey === SEASON_CLOCK[(i + 1) % 4]) return '늦' + base;
    if (secondKey === SEASON_CLOCK[(i + 3) % 4]) return '초' + base;
    return base;
  }

  /* 20라운드 — 사계절 색 한 벌. 2026-12-18 앱 아이콘(4계절 시계방향 순환)과 통일:
     봄=핑크 · 여름=초록 · 가을=갈색 · 겨울=파랑.
     fill 은 4분면 원호·12개월 막대처럼 색면, ink 는 흰 배경 글자(대비 3:1 이상)에 쓴다.
     fill 은 엔진(engine/cycle.js SEASONS.color)과 같은 값을 쓴다 — tests/round20.test.js 가 둘을 맞춰 본다.
     1번 오늘의 판단·2번 경기 사이클·3번 시뮬레이션이 모두 이 표 하나를 본다. */
  var SEASON_HEX = {
    spring: { fill: '#d96b90', ink: '#a33f64', ko: '봄', en: 'Early' },
    summer: { fill: '#3d9a65', ink: '#276e46', ko: '여름', en: 'Mid' },
    autumn: { fill: '#a86b3a', ink: '#7a4a24', ko: '가을', en: 'Late' },
    winter: { fill: '#3b6e9c', ink: '#2c5a84', ko: '겨울', en: 'Winter' },
  };
  var SEASON_BY_KO = { '봄': 'spring', '여름': 'summer', '가을': 'autumn', '겨울': 'winter' };
  function seasonKey(word) {
    if (!word) return null;
    if (SEASON_HEX[word]) return word;
    var m = /^(?:초|늦)?(겨울|봄|여름|가을)/.exec(String(word).trim());
    return m ? SEASON_BY_KO[m[1]] : null;
  }
  function seasonFill(word) {
    var k = seasonKey(word);
    return k ? SEASON_HEX[k].fill : '#c9cbc4';
  }
  function seasonInk(word) {
    var k = seasonKey(word);
    return k ? SEASON_HEX[k].ink : '#2f6d4f';
  }
  /* 19라운드 P0-1 — 지표 안내는 계좌 시장에 맞춰 쓴다(한국 계좌에 FRED·ISM 문구 금지). */
  function dataTip() {
    var market = (model && model.macro && model.macro.market) || 'us';
    return market === 'kr'
      ? '지표 10개의 관측일을 오늘과 비교해 경과일만 봅니다(새 발표가 나왔는지는 보지 않아요). 한국 9개 지표는 매일 한국은행 ECOS 에서 자동으로 받고, 수출 증감률(kr-4)만 관세청 확정 발표 뒤 ‘지표 값 직접 수정’에서 넣습니다.'
      : TIPS.data;
  }

  function tip(text) {
    /* 마우스를 올려야만 보이던 설명을 눌러서(키보드·터치 포함) 펼치게 한다. */
    return ' <button type="button" class="tip" aria-expanded="false" aria-label="설명 보기" data-tip="' + esc(text) + '">?</button>';
  }
  /** 화면에 보이는 쉬운 말로 바꾼다(pp→%포인트, Gate→매수 전 안전점검). */
  function plain(s) {
    return String(s == null ? '' : s)
      .replace(/pp\b/g, '%포인트')
      .replace(/Gate/g, '매수 전 안전점검');
  }
  /** E) 자동 수집이 실패하면 data/backtest.json 의 builtAt 이 낡는다 → 기준일 옆에 '최신 확정 종가 확인 중'. */
  function freshNotice() {
    if (!MCB || !MCB.meta || !MCB.meta.builtAt) return null;
    var t = Date.parse(MCB.meta.builtAt);
    if (!isFinite(t)) return null;
    var hours = (Date.now() - t) / 3600000;
    if (hours <= 24) return null;
    var days = Math.floor(hours / 24);
    return {
      text: '최신 확정 종가 확인 중',
      tip:
        '가격 데이터는 마지막으로 ' + String(MCB.meta.builtAt).slice(0, 16).replace('T', ' ') +
        ' UTC 에 받았습니다(' + (days >= 1 ? days + '일 전' : '오늘') +
        '). 자동 수집이 아직 성공하지 못해 직전 확정 종가를 그대로 쓰고 있습니다.',
    };
  }

  function nextMonthLabel(asOf) {
    var m = /^(\d{4})-(\d{2})/.exec(asOf || '');
    if (!m) return null;
    var month = Number(m[2]) + 1;
    var year = Number(m[1]);
    if (month > 12) {
      month = 1;
      year += 1;
    }
    return (year !== Number(m[1]) ? year + '년 ' : '') + month + '월';
  }

  /* C1 — '오늘'과 '판정 기준월'은 다르다. 스냅숏 지표의 다수 관측월을 기준월로 쓴다. */
  function verdictMonth() {
    return (model && model.dataQuality && model.dataQuality.verdictMonth) || String((model && model.asOf) || '').slice(0, 7);
  }

  var TIPS = {
    verdict: '결론을 먼저 보여줍니다. 보유수량을 입력하면 목표와의 차이를 계산해 오늘 할 일을 제안합니다.',
    data: '지표 10개의 관측일을 오늘과 비교해 경과일만 봅니다(새 발표가 나왔는지는 보지 않아요). 미국 7개(GDP·실업률·고용·근원 CPI·Fed 중간값·10Y-2Y·HY OAS)는 FRED 자료로 매일 자동 갱신되고, ISM 3종만 직접 입력합니다.',
    risk: '한 상품에 너무 몰리지 않았는지, 중심축(CORE)이 너무 얇지 않은지 보는 마지막 안전장치입니다.',
    conf: '4개 축이 같은 방향을 가리키는지와 1·2위 국면 점수 차이로 봅니다. 확률이 아닙니다.',
    fit: '겨울·봄·여름·가을 중 지금 지표와 가장 잘 맞는 국면의 상대 점수입니다. 확률이 아닙니다.',
    basis: '성장 축의 수준(높음/낮음)과 4개 축의 방향(개선/악화)을 함께 봅니다. 축이 많이 같은 방향이면 판단이 더 단단합니다.',
    axes: '성장·고용·신용·이익 4개 축을 −100~+100 점수로 봅니다. +는 개선, −는 악화입니다. 물가·금리는 배분을 바꾸지 않고 경고만 합니다.',
    interp: '±20점을 기준으로 양호/주의를, ±80점을 기준으로 아주 좋음/나쁨을 붙였습니다. −5점보다 낮으면 주의로 봅니다.',
    orders: '이번 달 목표 비중과 지금 비중의 차이입니다. 밴드(전략마다 ±1%p 또는 ±5%p) 안이면 그대로 두고, 넘으면 목표 쪽으로 옮깁니다.',
    checks: '매수 전 안전점검은 "더 사도 되나"를, 위험 한도 점검은 "한도를 넘었나"를 확인합니다. 둘은 다릅니다.',
    stoplist: '충동 매매를 막는 5개 질문입니다. 하나라도 "예"면 오늘 매수·비중확대를 잠급니다(매도는 허용).',
    contrib: '이번 달에 넣을 돈을 어디에 얼마나 넣을지 계산합니다. 팔지 않고 사기만 해서 목표 비중에 가장 가깝게 만듭니다.',
    irr: '납입 시점을 반영한 연환산 수익률입니다(내부수익률). 내가 실제로 넣은 돈 기준이라, 납입이 몰린 시점에 따라 TWR과 달라집니다.',
    twr: '납입 시점의 영향을 뺀 전략 자체의 연평균 수익률입니다. 같은 규칙이 시장에서 얼마나 벌었는지 봅니다.',
    mdd: '납입금이 들어와도 흔들리지 않도록, 납입을 뺀 일별 기준가(단위가치)가 고점에서 가장 많이 떨어진 폭입니다. 회복까지 걸린 개월 수도 함께 봅니다.',
    lossline: '평가금액이 그때까지 넣은 원금보다 얼마나 아래로 내려갔는지입니다. 내가 버틸 수 있는 선을 가늠합니다.',
    bench: '같은 자산구성을 국면 타이밍 없이 고정한 혼합입니다. 지수 100%와 비교하면 채권·금을 섞은 전략이 불리해 비교 자체가 왜곡됩니다.',
    starts: '시작 시점을 바꾸면 결과가 크게 달라집니다. 한 가지 결과만 보지 않도록 범위를 함께 봅니다.',
  };

  /* ---------------- 22라운드 — 결합 안내 · 괴리 경보 (화면 표시 전용) ----------------
   * 이 블록은 문장과 배지만 만든다. 실전 비중·주문·Gate 계산에는 손대지 않는다. */
  function monthShift(mk, n) {
    var y = Number(String(mk).slice(0, 4));
    var m = Number(String(mk).slice(5, 7));
    if (!isFinite(y) || !isFinite(m)) return mk;
    var d = new Date(Date.UTC(y, m - 1 + n, 1));
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
  }

  /* 2번 탭의 오늘 표시값(4계절 거리 비중 + 초/늦 제목). 엔진 함수만 쓴다. */
  function cycleNow() {
    if (!MCC || !MCC.us || !MCC.us.current || !MCE.cycle) return null;
    var c = MCC.us.current;
    var w = cySeasonWeights(c);
    var d = cyDisplay(c, w);
    if (!w || !d) return null;
    return { c: c, w: w, d: d };
  }

  /* 22라운드 ①-G — 1번(오늘의 판단)과 2번(경기 사이클)이 같은 국면으로 확정되지 않았을 때
     '오늘의 결합 안내'를 1번 화면 위에 깔아 준다. 새 주문·비중 변경은 만들지 않는다(안내만). */
  function cycleCombineBanner() {
    if (!model || !model.regime || model.macro.market !== 'us') return '';
    var n = cycleNow();
    if (!n) return '';
    var sameBase = model.regime.key === n.d.season;
    var boundary = n.d.mode === 'pair';
    if (sameBase && !boundary) return '';
    var fit = model.regime.fitness || {};
    var score = Math.round(Number(fit[model.regime.key]) || 0);
    var todayWord = seasonWord(model.regime.label);
    var cyWord = (n.d.icon ? n.d.icon + ' ' : '') + n.d.label;
    var why = boundary
      ? '2번은 ' + esc(n.d.badge || '경계') + ' 상태입니다(' + esc(n.d.topLabel) + ' ' + n.d.topPct.toFixed(1) + '% vs ' + esc(n.d.secondLabel) + ' ' + n.d.secondPct.toFixed(1) + '%).'
      : '2번은 ' + esc(n.d.label) + '(' + esc(n.d.topLabel) + ' ' + n.d.topPct.toFixed(1) + '%)로 1번과 다른 계절을 부릅니다.';
    return (
      '<section class="card watch-banner" role="note" aria-label="두 화면 결합 안내">' +
      '<p class="wb-t"><b>결합 안내 — 두 화면이 같은 방향으로 확정되지 않았습니다</b></p>' +
      '<p class="wb-s">1번 오늘의 판단은 <b>' + esc(todayWord) + ' ' + score + '점</b>(확률 아님), ' +
      '2번 경기 사이클은 <b>' + esc(cyWord) + '</b>입니다. ' + why +
      '</p>' +
      '<p class="wb-x"><b>WATCH — 기존 비중 유지 · 신규 위험자산 확대 보류(정기 적립 유지)</b></p>' +
      '<p class="wb-n">새 주문을 만들지 않고, 정기 적립 매수는 그대로 둡니다. 매매 차단도 아닙니다. ' +
      '실전 비중·주문 수량은 계속 1번(오늘의 판단)이 정합니다 — 2번은 진단·경보만 맡습니다.</p>' +
      '<p class="wb-n"><b>이익축을 거시 기업이익(CPATAX)으로 보완해도 이 WATCH 는 풀지 않습니다</b>(23라운드 ⑨) — ' +
      '보완은 표시 전용이고, 해제는 국면·축이 실제로 같은 방향으로 확정될 때만 검토합니다.</p>' +
      '</section>'
    );
  }

  /* 22라운드 ④ — 소프트(ISM 설문)-하드(CFNAI·고용) 괴리 2단 경보.
     ISM 3종·비농업고용은 10지표(수동+자동), CFNAI 는 2번 탭 월별 행에서 가져온다.
     계좌 탭과 무관하게 '미국' 값으로만 계산한다(2번 탭과 같은 값). */
  function softHardBlock() {
    if (!MCE.cycle || !MCE.cycle.softHardDivergence) return null;
    if (!MCC || !MCC.us || !MCC.us.rows || !MCC.us.rows.length) return null;
    var base = macroWithAuto(F.macroUS);
    var inds = MCE.applyMacroOverrides(base.indicators || [], liveMacroOverrides('us'));
    var pick = function (id) {
      return inds.filter(function (i) { return i.id === id; })[0] || null;
    };
    var ism = [pick('us-1'), pick('us-2'), pick('us-3')];
    if (ism.some(function (i) { return !i; })) return null;
    var obs = ism[0].obsDate;
    var curM = obs ? String(obs).slice(0, 7) : null;
    if (!curM) return null;
    var prevM = monthShift(curM, -1);
    var pay = pick('us-6');
    var cfnai = MCC.us.rows
      .map(function (r) { return { m: r.m, v: r.parts && r.parts.cfnai != null ? r.parts.cfnai : null }; })
      .filter(function (r) { return r.v != null; });
    try {
      return MCE.cycle.softHardDivergence({
        ismMonths: [
          { m: prevM, values: ism.map(function (i) { return i.prior; }) },
          { m: curM, values: ism.map(function (i) { return i.current; }) },
        ],
        cfnai: cfnai,
        payrolls: pay ? [{ m: prevM, v: pay.prior }, { m: curM, v: pay.current }] : [],
      });
    } catch (e) {
      return null;
    }
  }

  /* ---------------- 렌더: 오늘의 판단 ---------------- */
  function fitText() {
    var f = model.regime.fitness;
    var main = seasonWord(model.regime.label);
    var second = seasonWord(model.regime.second.label);
    return main + ' ' + Math.round(f[model.regime.key]) + '점 / ' + second + ' ' + Math.round(model.regime.second.value) + '점';
  }

  function verdict() {
    var m = model;
    if (!hasHoldings(accountDef())) {
      return {
        line: '보유수량을 입력하면 오늘 판단을 계산할 수 있어요',
        sub: '입력 전에는 판단을 미룹니다. 지금은 목표 비중만 보여드릴게요.',
        tone: 'hold',
      };
    }
    if (m.decision.buyLocked) {
      return {
        line: '오늘은 매수·비중확대를 잠그고, 줄이는 것만 검토하세요',
        sub: '매매 전 5문항에 "예"가 있거나 급락장 대응 가이드가 켜져 있어요.',
        tone: 'warn',
      };
    }
    var moves = m.orders.orders.filter(function (o) { return o.qty !== 0; });
    if (m.decision.stage === 'HOLD' && moves.length === 0) {
      return { line: '오늘은 그대로 두세요', sub: '목표와 1%포인트 안이면 매매 불필요', tone: 'good' };
    }
    return { line: plain(m.actionLine), sub: m.decision.reasons[0] || '', tone: m.decision.stage === 'WATCH' ? 'warn' : 'info' };
  }

  /* 23라운드 ⑤ — ISM 3종이 '허용 45일' 경계에 걸친 달을 배지로 알린다(D+46부터는 기존 STALE/WATCH 경로). */
  function freshnessBoundary() {
    var rows = (model && model.dataQuality && model.dataQuality.rows) || [];
    return rows.filter(function (r) { return r.boundary; });
  }

  function boundaryLine() {
    var b = freshnessBoundary();
    if (!b.length) return '';
    /* 같은 기준월·같은 경과일 지표는 한 문장으로 묶는다(ISM 3종이 같은 달이면 한 줄). */
    var groups = [];
    b.forEach(function (r) {
      var key = [r.obsMonth, r.elapsed, r.allowDays].join('|');
      var g = groups.filter(function (x) { return x.key === key; })[0];
      if (!g) {
        g = { key: key, obsMonth: r.obsMonth, elapsed: r.elapsed, allowDays: r.allowDays, names: [] };
        groups.push(g);
      }
      g.names.push(String(r.label).replace(/^ISM\s+/, ''));
    });
    return (
      '<p class="hero-note"><b>경계 경고</b> — ' +
      groups.map(function (g) {
        var nm = g.names.some(function (n) { return n.indexOf('PMI') > -1; }) ? 'ISM ' + g.names.join('·') : g.names.join('·');
        return esc(nm) + ' 기준월 ' + esc(g.obsMonth || '—') + ' (D+' + esc(String(g.elapsed)) + '일 — 허용 ' + esc(String(g.allowDays)) + '일 경계)';
      }).join(' · ') +
      tip('관측일이 오늘로부터 허용일수와 정확히 같은 날입니다. 아직 STALE 은 아니지만, D+46일부터는 기존 STALE/WATCH 경로로 넘어갑니다. 새 발표가 나왔는지 먼저 확인하세요.') +
      '</p>'
    );
  }

  /* ---------------- 45R K-④ 실행 UX — 30초 판단 · 1분 매수 주문표 · 정적 벤치마크 비교 ----------------
   * 표시 전용 레이어다. 실전 엔진(legacy-excel)과 목표 비중·주문 계산식, 게이트 결과는 하나도 바꾸지 않고
   * 이미 계산된 model / data/backtest.json 결과를 읽어서 보여 주기만 한다. */

  /* 계좌 기본 설정(화면의 시뮬레이션 토글과 무관) — 적립식 · 기본 월 납입액 · 계좌 시작연도 · C6 ON. */
  function canonicalBtCfg(a) {
    var amount = a.currency === 'USD' ? 1000 : 100;
    return {
      mode: 'dca',
      dcaAmount: amount,
      lumpAmount: a.currency === 'USD' ? 10000 : 1000,
      amount: amount,
      startYear: Number(String(a.start).slice(0, 4)),
      pause: false,
      c6: true,
      c7: false,
      c7v: 'B',
    };
  }

  var BENCH_CACHE = { key: null, byAccount: {}, error: {} };

  /* 계좌별 '내 전략 vs 정적 벤치마크(A)' 요약 — backtest.json 실데이터를 같은 조건으로 다시 계산한다.
     정적 벤치마크(A)는 엔진이 runBacktest 안에서 staticMix(targetsBySeason)(4계절 단순평균 고정)으로 돌린
     결과(res.headline.bench)를 그대로 쓴다(같은 날짜·금액·비용·세금·환율). 더미 숫자 없음. */
  function canonicalBench(id) {
    if (!MCB || !MCB.accounts || !MCB.accounts[id]) return null;
    var key = String((MCB.meta && MCB.meta.builtAt) || '');
    if (BENCH_CACHE.key !== key) BENCH_CACHE = { key: key, byAccount: {}, error: {} };
    if (BENCH_CACHE.byAccount[id] !== undefined) return BENCH_CACHE.byAccount[id];
    var a = MCB.accounts[id];
    var res = null;
    try {
      res = runBtCore(id, canonicalBtCfg(a), { withStarts: false });
    } catch (e) {
      res = null;
      BENCH_CACHE.error[id] = String((e && e.message) || e); /* 화면에 이유를 보여 준다 — 예전에는 삼키고 카드를 지웠다 */
    }
    if (!res || !res.headline || !res.headline.bench) {
      BENCH_CACHE.byAccount[id] = null;
      if (!BENCH_CACHE.error[id]) BENCH_CACHE.error[id] = '비교 결과가 비어 있음';
      return null;
    }
    var h = res.headline;
    var b = h.bench;
    var out = {
      id: id,
      name: accountLabel(a),
      start: res.meta.start,
      end: res.meta.end,
      years: res.meta.years,
      mode: res.meta.mode,
      amount: res.meta.amount,
      currency: res.meta.currency,
      c6: true,
      strategy: { irr: h.irr, twr: h.twrAnnual, mdd: h.mdd ? h.mdd.pct : null },
      bench: { irr: b.irr, twr: b.twrAnnual, mdd: b.mdd ? b.mdd.pct : null },
      mix: res.meta.benchmarkMix || {},
      costBps: res.meta.costBps,
      taxRate: res.meta.taxRate,
      annualCap: res.meta.annualCap,
    };
    BENCH_CACHE.byAccount[id] = out;
    return out;
  }

  function execWeightsMap(m) {
    var out = {};
    (m.gates.rows || []).forEach(function (r) { out[r.etf] = Number(r.execPct) || 0; });
    return out;
  }

  /* 이번 달 실행 비중을 verdictMonth 키로 이 기기에 기록한다. 다음 달에는 이 기록이 '지난달 비중'이 된다.
     실전 계산에는 쓰지 않고, 아래 표시용 변경 비교에만 쓴다. */
  function saveMonthSnapshot(account) {
    var month = verdictMonth();
    state.monthSnapshots = state.monthSnapshots || {};
    var list = state.monthSnapshots[account.id] || (state.monthSnapshots[account.id] = []);
    var weights = execWeightsMap(model);
    var sig = JSON.stringify(weights) + '|' + model.regime.label + '|' + model.decision.stage;
    var cur = list.filter(function (x) { return x && x.month === month; })[0];
    if (!cur) {
      list.push({ month: month, at: todayISO(), regime: model.regime.label, stage: model.decision.stage, weights: weights, sig: sig });
      if (list.length > 24) list.splice(0, list.length - 24);
      saveState();
    } else if (cur.sig !== sig) {
      cur.at = todayISO();
      cur.regime = model.regime.label;
      cur.stage = model.decision.stage;
      cur.weights = weights;
      cur.sig = sig;
      saveState();
    }
    return list;
  }

  /* 지난달 대비 변경 여부 — 이 기기에 저장된 지난달 스냅숏이 있으면 그것을, 첫 사용이면 엑셀 스냅숏(golden, 2026-11-30)을
     '지난 기록'으로 놓고 실행 비중을 비교한다. 국면·단계 변화도 함께 본다. */
  function weightChangeInfo(account) {
    var m = model;
    var month = verdictMonth();
    var list = saveMonthSnapshot(account);
    var prevSnap = list
      .filter(function (x) { return x && x.month && x.month < month; })
      .sort(function (a, b) { return a.month < b.month ? 1 : -1; })[0] || null;
    var golden = F.golden && F.golden[account.id] ? F.golden[account.id] : null;
    var baseline = null;
    var baseLabel = null;
    if (prevSnap && prevSnap.weights) {
      baseline = prevSnap.weights;
      baseLabel = prevSnap.month + ' 기록';
    } else if (golden && golden.v3Control && golden.v3Control.targets) {
      baseline = {};
      golden.v3Control.targets.forEach(function (t) {
        baseline[String(t.etf).split(/\s+/)[0]] = Number(t.execPct) || 0;
      });
      baseLabel = (F.golden.asOf || '지난') + ' 스냅숏';
    }
    var band = Number((account.limits && account.limits.bandPp) || 1);
    var threshold = Math.max(0.5, band / 2);
    var rows = m.gates.rows.map(function (r) {
      var cur = Number(r.execPct) || 0;
      var base = baseline && baseline[r.etf] != null ? Number(baseline[r.etf]) : null;
      return {
        etf: r.etf,
        role: r.role,
        mode: r.mode,
        verdict: r.verdict,
        constrained: Boolean(r.constrained),
        cur: cur,
        base: base,
        diff: base == null ? null : cur - base,
      };
    });
    var diffs = rows
      .filter(function (r) { return r.diff != null; })
      .sort(function (a, b) { return Math.abs(b.diff) - Math.abs(a.diff); });
    var movers = diffs.filter(function (r) { return Math.abs(r.diff) >= threshold; });
    var frozen = rows.some(function (r) { return r.mode === 'frozen'; });
    var totalExec = rows.reduce(function (s, r) { return s + r.cur; }, 0);
    var priorStage = (prevSnap && prevSnap.stage) || m.decision.priorStage || null;
    var priorRegime =
      (prevSnap && prevSnap.regime) ||
      (golden && golden.stateLog && golden.stateLog.regime) ||
      null;
    var stageChanged = Boolean(priorStage && m.decision.stage && priorStage !== m.decision.stage);
    var regimeChanged = Boolean(m.decision.regimeChanged);
    var weightChanged = movers.length > 0;
    return {
      hasBaseline: Boolean(baseline),
      baseLabel: baseLabel,
      band: band,
      threshold: threshold,
      rows: rows,
      diffs: diffs,
      movers: movers,
      maxAbs: diffs.length ? Math.abs(diffs[0].diff) : 0,
      frozen: frozen,
      totalExec: totalExec,
      priorStage: priorStage,
      priorRegime: priorRegime,
      stageChanged: stageChanged,
      regimeChanged: regimeChanged,
      weightChanged: weightChanged,
      changed: Boolean(regimeChanged || stageChanged || weightChanged),
      constrainedMovers: movers.filter(function (r) { return r.constrained; }).length,
    };
  }

  function changeReasonHtml(ch) {
    if (!ch.hasBaseline) {
      if (!ch.changed) return '직전 상태와 국면·단계가 모두 같아 <b>변경 없음</b> — 같은 비중으로 적립을 이어가세요.';
      return '직전 상태 대비 ' + (ch.stageChanged ? '단계 ' + esc(ch.priorStage || '—') + ' → ' + esc(model.decision.stage) : '국면·단계') + ' 변경이 있습니다.';
    }
    var baseTxt = esc(ch.baseLabel);
    if (!ch.changed) {
      return (
        '지난 기록(' + baseTxt + ')과 <b>같아 바꿀 것이 없습니다</b> — 가장 큰 차이 ' + ch.maxAbs.toFixed(1) +
        '%p(변경 기준 ' + ch.threshold.toFixed(1) + '%p 안). 같은 비중으로 적립하세요.'
      );
    }
    var parts = [];
    if (ch.frozen) {
      parts.push('<b>WATCH(매매 보류)</b> — 실행 목표를 현재 비중에 고정해 신규 확대 없음');
      if (ch.stageChanged) parts.push('단계 ' + esc(ch.priorStage || '—') + ' → ' + esc(model.decision.stage));
    } else {
      if (ch.regimeChanged) parts.push('국면 변경(' + esc(ch.priorRegime || '—') + ' → ' + esc(model.regime.label) + ')');
      if (ch.stageChanged) parts.push('단계 ' + esc(ch.priorStage || '—') + ' → ' + esc(model.decision.stage));
      if (ch.movers.length) {
        var show = ch.movers
          .slice(0, 3)
          .map(function (r) {
            return esc(etfShortName(r.etf)) + ' ' + r.base.toFixed(1) + '→' + r.cur.toFixed(1) + '%(' + signed(r.diff, 1).replace('-', '−') + '%p)';
          })
          .join(' · ');
        parts.push(show + (ch.movers.length > 3 ? ' 외 ' + (ch.movers.length - 3) + '종목' : ''));
      }
      if (ch.constrainedMovers) {
        parts.push('신호 게이트 CAUTION ' + ch.constrainedMovers + '종목 축소 → ' + esc(etfShortName(model.account.cashPark)) + ' 대기자금으로 이동');
      }
    }
    if (!parts.length) parts.push('지표·가격 갱신으로 목표 비중이 조정됨');
    return '지난 기록(' + baseTxt + ') 대비 <b>비중 변경</b> — ' + parts.join(' · ');
  }

  /* 2번 탭(한·미 경기 사이클)의 지금 위치를 한 줄로 요약한다(표시용, 1번 판정과 섞지 않음). */
  function cycleFlowLine() {
    var out = [];
    if (MCC && MCC.us && MCC.us.current) {
      var wu = cySeasonWeights(MCC.us.current);
      var du = cyDisplay(MCC.us.current, wu);
      if (du) {
        out.push('미국 ' + esc(du.label) + '(' + esc(du.badge || du.topLabel + ' ' + Number(du.topPct).toFixed(1) + '%') + ')');
      }
    }
    if (MCC && MCC.kr && MCC.kr.current) {
      var wk = cySeasonWeights(MCC.kr.current);
      var dk = cyDisplay(MCC.kr.current, wk);
      if (dk) {
        out.push('한국 ' + esc(dk.label) + '(' + esc(dk.grade || '—') + (dk.topPct != null ? ' ' + Number(dk.topPct).toFixed(1) + '%' : '') + ')');
      }
    }
    return out.join(' · ');
  }

  /* ---------------- 전략 프리셋 계산 (순수 함수) ----------------
   * 수식 출처: tmp/bt631/bt_core45.mjs · bt_3acct_allstatic_k75.mjs (2026-12-24)
   * 이 구간은 화면·저장소에 기대지 않는다 — 단위 테스트가 그대로 떼어 내 검증한다. */
  /* ---- STRATEGY-PRESET-CORE-START ---- */
  var PRESET_STRATEGY_META = {
    L0: { name: 'L0', label: 'L0 (오리지널 4계절)', bandPp: 1, c6: true, fixed: false, rule: 'L0 국면 혼합 · ±1%p 밴드 · C6 ON' },
    A_B5: { name: 'A_B5', label: 'A_B5 (4계절 평균 고정)', bandPp: 5, c6: false, fixed: true, rule: '4계절 평균 고정 · 계절 신호 미적용 · ±5%p 밴드 · C6 OFF' },
    A_B5_Def10: { name: 'A_B5_Def10', label: 'A_B5_Def10 (Def10)', bandPp: 5, c6: false, fixed: true, rule: '코어 45% · 섹터 7종 24.75% · SGOV 8.5% · IEF 10% · TLT 3% · GLD 8.75% · ±5%p 밴드 · C6 OFF · 계절 신호 미적용' },
    A_B5_K75: { name: 'A_B5_K75', label: 'A_B5_K75 (완전고정 방어형)', bandPp: 5, c6: false, fixed: true, rule: '4계절 평균 고정 · 계절 신호 미적용 · 주식 75% 상한·비주식 25% · 코어 069500 51.25% 고정 · ±5%p 밴드 · C6 OFF' },
    K75_Core45: { name: 'K75_Core45', label: 'K75_Core45 (계절·C6)', bandPp: 1, c6: true, fixed: false, rule: 'L0 기반 + C6 ON · CYCLE 35% 상한 · 주식 75% 상한·비주식 25% · 코어 069500 하한 45% 사수 · ±1%p' },
  };
  var PRESET_ACCOUNT_STRATEGY = {
    'allstatic-def10-k75': { 'us-direct': 'A_B5_Def10', 'us-isa': 'A_B5', 'kospi-isa': 'A_B5_K75' },
    'dual-k75': { 'us-direct': 'A_B5', 'us-isa': 'A_B5', 'kospi-isa': 'K75_Core45' },
  };
  /* 운영 버튼 아님 — l0·옛 def10k75(③) 계산을 그대로 보존하는 아카이브 매핑. */
  var ARCHIVED_PRESET_ACCOUNT_STRATEGY = {
    'l0': { 'us-direct': 'L0', 'us-isa': 'L0', 'kospi-isa': 'L0' },
    'def10k75': { 'us-direct': 'A_B5_Def10', 'us-isa': 'A_B5', 'kospi-isa': 'K75_Core45' },
    'def10-k75-c45': { 'us-direct': 'A_B5_Def10', 'us-isa': 'A_B5', 'kospi-isa': 'K75_Core45' },
    'dual-k75-c45': { 'us-direct': 'A_B5', 'us-isa': 'A_B5', 'kospi-isa': 'K75_Core45' },
  };
  /* 2026-12-24 보고서 §5-1 — A_B5_K75 목표는 고정, 실보유는 ±5%p 밴드 드리프트로 벌어진다(무관리형 아님). */
  var PRESET_A_B5_K75_DRIFT_NOTE = '목표 코어 51.25% · 총주식 75% · 비주식 25% / ±5%p 밴드 드리프트로 과거 실보유 기준 코어 최저 38.98%(2026-11-25) · 총주식 최대 79.43%(2026-02-26) · 비주식 최소 20.52%(2026-02-26)까지 벌어질 수 있음 — 무관리형이 아닙니다.';
  var PRESET_TARGET_DRIFT_NOTE = '주식 75% 상한·코어 45% 하한은 목표 비중 기준이며 실제 보유는 드리프트가 발생합니다.';
  function presetDriftWarning() { return PRESET_A_B5_K75_DRIFT_NOTE; }
  var PRESET_EQUITY_KEYS = {
    'us-direct': ['VOO/VTI', 'XLK', 'XLY', 'XLI', 'XLF', 'XLV', 'XLP', 'XLU'],
    'us-isa': ['379800', '463680', '453660', '200030', '453650', '453640', '453630', '463640'],
    'kospi-isa': ['069500', '091160', '266390', '091180', '091170', '102970', '117680', '266420', '266410', '279530'],
  };
  var PRESET_KOSPI_STOCK_KEYS = PRESET_EQUITY_KEYS['kospi-isa'];
  var PRESET_KOSPI_NONSTOCK_KEYS = ['423160', '114260'];
  var PRESET_KOSPI_CORE_KEY = '069500';
  var PRESET_SEASONS = ['winter', 'spring', 'summer', 'autumn'];

  function presetRound(x, d) {
    if (x == null || !isFinite(x)) return null;
    var p = Math.pow(10, d == null ? 6 : d);
    return Math.round(x * p) / p;
  }
  function presetAccountStrategy(presetId, accountId) {
    var m = PRESET_ACCOUNT_STRATEGY[presetId] || ARCHIVED_PRESET_ACCOUNT_STRATEGY[presetId] || PRESET_ACCOUNT_STRATEGY[PRESET_DEFAULT];
    return m[accountId] || 'L0';
  }
  function presetAccountBand(presetId, accountId) {
    var st = presetAccountStrategy(presetId, accountId);
    return (PRESET_STRATEGY_META[st] || PRESET_STRATEGY_META.L0).bandPp;
  }
  /** 4계절 단순평균 고정 비중 — bt_core45 의 staticMix(BT.accounts[id].targetsBySeason) 와 같은 식. */
  function presetStaticMix(targetsBySeason, keys) {
    var out = {};
    var total = 0;
    for (var i = 0; i < keys.length; i += 1) {
      var k = keys[i];
      var s = 0;
      for (var j = 0; j < PRESET_SEASONS.length; j += 1) {
        var row = targetsBySeason && targetsBySeason[PRESET_SEASONS[j]];
        s += (row && Number(row[k])) || 0;
      }
      out[k] = s / PRESET_SEASONS.length;
      total += out[k];
    }
    if (total > 0) for (var n = 0; n < keys.length; n += 1) out[keys[n]] = (out[keys[n]] / total) * 100;
    return out;
  }
  /** A_B5_Def10 — bt_core45 의 Def10 공식 그대로: 코어 45 · 섹터 7종 합 24.75(4계절 평균 섹터 비율로 배분) · SGOV 8.5 · IEF 10 · TLT 3 · GLD 8.75, 잔차는 XLK. */
  function presetDef10Mix(staticA) {
    var sectors = ['XLK', 'XLY', 'XLI', 'XLF', 'XLV', 'XLP', 'XLU'];
    var secSum = 0;
    for (var i = 0; i < sectors.length; i += 1) secSum += Number(staticA[sectors[i]]) || 0;
    var d = { 'VOO/VTI': 45.0, SGOV: 8.5, IEF: 10.0, TLT: 3.0, GLD: 8.75 };
    for (var j = 0; j < sectors.length; j += 1) {
      var k = sectors[j];
      d[k] = ((Number(staticA[k]) || 0) * 24.75) / (secSum || 1);
    }
    var rest = 0;
    for (var key in d) rest += d[key];
    d.XLK += 100 - rest;
    var out = {};
    for (var k2 in d) out[k2] = presetRound(d[k2], 6);
    return out;
  }
  /** C6 4계층 위험자산 상한 — 판정 기준월 이하에서 가장 최근 월말 신호의 cap. */
  function presetLatestFilterCap(months, verdictMonth) {
    if (!months || !months.length) return { cap: 100, month: null, c: null };
    var pick = null;
    for (var i = 0; i < months.length; i += 1) {
      var m = months[i];
      if (!m) continue;
      if (verdictMonth && m.m > verdictMonth) continue;
      if (!pick || m.m >= pick.m) pick = m;
    }
    if (!pick) pick = months[months.length - 1];
    return { cap: Number(pick.cap) || 100, month: pick.m || null, c: pick.c == null ? null : pick.c };
  }
  /** K75_Core45 변환 — bt_core45 실행 순서 그대로:
   *  C6 상한 → CYCLE 35% 상한 → 총주식 75% 상한(비주식 KOFR/국고채 12.5+12.5) → 코어 45% 하한 사수(부족분만큼 코어 외 주식 비례 축소). */
  function presetK75Core45Transform(input) {
    var base = input.baseWeights || {};
    var stockKeys = input.stockKeys || PRESET_KOSPI_STOCK_KEYS;
    var nonStockKeys = input.nonStockKeys || PRESET_KOSPI_NONSTOCK_KEYS;
    var coreKey = input.coreKey || PRESET_KOSPI_CORE_KEY;
    var cap = input.c6Cap == null ? 100 : Number(input.c6Cap);
    var t = {};
    for (var k in base) t[k] = Number(base[k]) || 0;
    var info = {
      c6Cap: cap, c6Applied: false, cycleCapPct: 35, cycleCapped: false,
      stockCapPct: 75, stockCapApplied: false, coreFloorPct: 45, coreFloorApplied: false,
      coreBefore: null, stockBefore: null, shortfall: 0, floorScale: null,
      coreAfter: null, stockAfter: null, nonStockAfter: null, kofr: null, bond: null,
    };
    /* 1) C6 상한 — 위험자산(CORE·CYCLE)만 자르고 줄인 만큼 방어자산에 비례 배분 */
    if (cap < 100 && typeof input.applyRiskyCap === 'function') {
      t = input.applyRiskyCap(input.riskyCapAccount, t, cap);
      info.c6Applied = true;
    }
    /* 2) CYCLE 상한 35% */
    if (typeof input.enforceCycleCap === 'function') {
      var cyc = input.enforceCycleCap(t, { roles: input.roles || {}, capPct: 35 });
      t = cyc.targets;
      info.cycleCapped = Boolean(cyc.capped);
    }
    /* 3) 총 주식(코어+CYCLE+방어주식 3종) 75% 상한 — 코어 유지, 코어 외 주식 비례 축소, 비주식 KOFR 12.5·국고채 12.5 */
    var stockBefore = 0;
    for (var s1 = 0; s1 < stockKeys.length; s1 += 1) stockBefore += Number(t[stockKeys[s1]]) || 0;
    info.stockBefore = presetRound(stockBefore, 4);
    if (stockBefore > 75 + 1e-9) {
      info.stockCapApplied = true;
      var core = Number(t[coreKey]) || 0;
      var others = stockKeys.filter(function (x) { return x !== coreKey; });
      var otherSum = 0;
      for (var s2 = 0; s2 < others.length; s2 += 1) otherSum += Number(t[others[s2]]) || 0;
      var targetOther = Math.max(0, 75 - core);
      var scale = otherSum > 1e-9 ? Math.min(1, targetOther / otherSum) : 0;
      for (var s3 = 0; s3 < others.length; s3 += 1) t[others[s3]] = (Number(t[others[s3]]) || 0) * scale;
      t[nonStockKeys[0]] = 12.5; /* KOFR */
      t[nonStockKeys[1]] = 12.5; /* 국고채 3년 */
    }
    /* 4) 코어 45% 하한 사수 — 부족분만큼 코어 외 주식 비례 축소(총 주식·비주식 합계 유지) */
    var coreBefore = Number(t[coreKey]) || 0;
    info.coreBefore = presetRound(coreBefore, 4);
    if (coreBefore < 45 - 1e-9) {
      info.coreFloorApplied = true;
      var need = 45 - coreBefore;
      var others2 = stockKeys.filter(function (x) { return x !== coreKey; });
      var otherSum2 = 0;
      for (var s4 = 0; s4 < others2.length; s4 += 1) otherSum2 += Number(t[others2[s4]]) || 0;
      if (otherSum2 >= need - 1e-9) {
        var sc = (otherSum2 - need) / otherSum2;
        info.floorScale = presetRound(sc, 4);
        info.shortfall = presetRound(need, 4);
        for (var s5 = 0; s5 < others2.length; s5 += 1) t[others2[s5]] = (Number(t[others2[s5]]) || 0) * sc;
      } else {
        /* 코어 외 주식이 부족하면 나머지는 비주식에서 가져온다(bt_core45 와 같은 순서). */
        info.shortfall = presetRound(otherSum2, 4);
        for (var s6 = 0; s6 < others2.length; s6 += 1) t[others2[s6]] = 0;
        var fromNon = need - otherSum2;
        var nsSum = 0;
        for (var s7 = 0; s7 < nonStockKeys.length; s7 += 1) nsSum += Number(t[nonStockKeys[s7]]) || 0;
        if (nsSum > 1e-9) {
          var nsScale = Math.max(0, (nsSum - fromNon) / nsSum);
          for (var s8 = 0; s8 < nonStockKeys.length; s8 += 1) t[nonStockKeys[s8]] = (Number(t[nonStockKeys[s8]]) || 0) * nsScale;
        }
        info.floorScale = null;
      }
      t[coreKey] = 45;
    }
    var stockAfter = 0;
    for (var s9 = 0; s9 < stockKeys.length; s9 += 1) stockAfter += Number(t[stockKeys[s9]]) || 0;
    var nonAfter = 0;
    for (var s10 = 0; s10 < nonStockKeys.length; s10 += 1) nonAfter += Number(t[nonStockKeys[s10]]) || 0;
    info.coreAfter = presetRound(Number(t[coreKey]) || 0, 4);
    info.stockAfter = presetRound(stockAfter, 4);
    info.nonStockAfter = presetRound(nonAfter, 4);
    info.kofr = presetRound(Number(t[nonStockKeys[0]]) || 0, 4);
    info.bond = presetRound(Number(t[nonStockKeys[1]]) || 0, 4);
    return { weights: t, info: info };
  }
  /** 계좌 하나의 프리셋 목표 비중. l0Weights 는 K75_Core45 의 L0 기반(국면 혼합 전략 비중). */
  function presetComputeTargets(opts) {
    var presetId = opts.presetId;
    var accountId = opts.accountId;
    var strategy = presetAccountStrategy(presetId, accountId);
    var meta = PRESET_STRATEGY_META[strategy] || PRESET_STRATEGY_META.L0;
    var acc = opts.mcb && opts.mcb.accounts ? opts.mcb.accounts[accountId] : null;
    var keys = acc ? acc.keys : Object.keys(opts.l0Weights || {});
    var weights = {};
    var k75 = null;
    if (strategy === 'L0') {
      for (var k0 in (opts.l0Weights || {})) weights[k0] = Number(opts.l0Weights[k0]) || 0;
    } else if (strategy === 'A_B5') {
      weights = presetStaticMix(acc ? acc.targetsBySeason : null, keys);
    } else if (strategy === 'A_B5_Def10') {
      weights = presetDef10Mix(presetStaticMix(acc ? acc.targetsBySeason : null, keys));
    } else if (strategy === 'A_B5_K75') {
      /* 완전 고정형 — 4계절 평균 고정(A)에 K75 변환(주식 75% 상한 · 코어 45% 하한)만 적용, C6 없음. */
      var staticK = presetStaticMix(acc ? acc.targetsBySeason : null, keys);
      var resK = presetK75Core45Transform({
        baseWeights: staticK,
        roles: acc ? acc.roles : {},
        enforceCycleCap: opts.mce && opts.mce.portfolio ? opts.mce.portfolio.enforceCycleCap : null,
        c6Cap: 100,
      });
      weights = resK.weights;
      k75 = resK.info;
    } else if (strategy === 'K75_Core45') {
      var months = opts.mcb && opts.mcb.filters && opts.mcb.filters.accounts && opts.mcb.filters.accounts[accountId]
        ? opts.mcb.filters.accounts[accountId].months : null;
      var capInfo = presetLatestFilterCap(months, opts.verdictMonth);
      var res = presetK75Core45Transform({
        baseWeights: opts.l0Weights,
        roles: acc ? acc.roles : {},
        riskyCapAccount: acc,
        applyRiskyCap: opts.mce && opts.mce.filters ? opts.mce.filters.applyRiskyCap : null,
        enforceCycleCap: opts.mce && opts.mce.portfolio ? opts.mce.portfolio.enforceCycleCap : null,
        c6Cap: capInfo.cap,
      });
      weights = res.weights;
      k75 = res.info;
      k75.filterMonth = capInfo.month;
    }
    return { presetId: presetId, accountId: accountId, strategy: strategy, meta: meta, weights: weights, bandPp: meta.bandPp, c6: meta.c6, k75: k75 };
  }
  /** 주문표 계산 — 밴드를 넘은 종목은 목표까지 매수/매도, 밴드 안이면 이번 달 신규 현금만 목표 비율대로 매수. */
  function presetBuildOrderPlan(opts) {
    var weights = opts.weights || {};
    var rows = opts.rows || [];
    var bandPp = Number(opts.bandPp) || 1;
    var contribution = Math.max(0, Number(opts.contribution) || 0);
    var cash = Math.max(0, Number(opts.cash) || 0) + Math.max(0, Number(opts.addCash) || 0);
    var lotSize = Number(opts.lotSize) || 0;
    var unit = lotSize > 0 ? lotSize : 0.0001;
    var heldTotal = 0;
    for (var i = 0; i < rows.length; i += 1) heldTotal += Number(rows[i].heldValue) || 0;
    var totalBefore = heldTotal + cash;
    var totalAfter = totalBefore + contribution;
    var empty = totalBefore <= 0;
    var floorQty = function (wantValue, price) {
      if (!(price > 0) || !(wantValue > 0)) return 0;
      return Math.floor(wantValue / price / unit + 1e-9) * unit;
    };
    var out = [];
    for (var j = 0; j < rows.length; j += 1) {
      var r = rows[j];
      var targetPct = Number(weights[r.etf]) || 0;
      var heldValue = Number(r.heldValue) || 0;
      var heldQty = Number(r.heldQty) || 0;
      var price = Number(r.price) || 0;
      var currentPct = totalBefore > 0 ? (heldValue / totalBefore) * 100 : 0;
      var diffPp = targetPct - currentPct;
      var desiredValue = (totalAfter * targetPct) / 100;
      var deltaValue = desiredValue - heldValue;
      var side = '유지';
      var qty = 0;
      var amount = 0;
      var reason = '';
      var diffTxt = (diffPp >= 0 ? '+' : '−') + Math.abs(diffPp).toFixed(1) + '%p';
      if (empty) {
        if (targetPct > 0 && contribution > 0) {
          qty = floorQty(desiredValue, price);
          if (qty > 0) {
            side = '매수';
            amount = qty * price;
            reason = '첫 매수 — 목표 ' + targetPct.toFixed(1) + '% × 신규 현금';
          } else {
            reason = '첫 매수 대상 — 배분액이 1단위 미만';
          }
        } else if (targetPct > 0) {
          reason = '목표 ' + targetPct.toFixed(1) + '% — 신규 현금을 넣으면 매수';
        } else {
          reason = '목표 0% — 주문 없음';
        }
      } else if (Math.abs(diffPp) >= bandPp - 1e-9) {
        if (deltaValue > 0) {
          qty = floorQty(deltaValue, price);
          if (qty > 0) {
            side = '매수';
            amount = qty * price;
            reason = '목표 ' + targetPct.toFixed(1) + '% vs 현재 ' + currentPct.toFixed(1) + '% → ' + diffTxt + ' (밴드 ±' + bandPp + '%p 초과)';
          } else {
            reason = '밴드 초과이지만 1단위 미만 — 주문 없음';
          }
        } else if (deltaValue < 0) {
          qty = Math.min(heldQty, floorQty(-deltaValue, price));
          if (qty > 0) {
            side = '매도';
            amount = qty * price;
            reason = '목표 ' + targetPct.toFixed(1) + '% vs 현재 ' + currentPct.toFixed(1) + '% → ' + diffTxt + ' (밴드 ±' + bandPp + '%p 초과)';
          } else {
            reason = '밴드 초과이지만 보유·1단위 미만 — 주문 없음';
          }
        } else {
          reason = '밴드 초과이지만 차이 없음 — 유지';
        }
      } else {
        var newCashBuy = contribution * (targetPct / 100);
        if (newCashBuy > 0 && totalAfter > 0) {
          qty = floorQty(newCashBuy, price);
          if (qty > 0) {
            side = '매수';
            amount = qty * price;
            reason = '밴드 ±' + bandPp + '%p 안(' + diffTxt + ') — 신규 현금을 목표 비율대로 매수';
          } else {
            reason = '밴드 ±' + bandPp + '%p 안 — 배분액이 1단위 미만';
          }
        } else {
          reason = '밴드 ±' + bandPp + '%p 안(' + diffTxt + ') — 유지';
        }
      }
      out.push({
        etf: r.etf, name: r.name || r.etf, role: r.role, price: price,
        targetPct: targetPct, currentPct: currentPct, diffPp: diffPp,
        heldQty: heldQty, heldValue: heldValue, desiredValue: desiredValue, deltaValue: deltaValue,
        side: side, qty: presetRound(qty, 4), amount: presetRound(amount, 2), reason: reason,
      });
    }
    /* 현금 한도 — 매수 합계가 (현금+신규 현금+매도 대금)을 넘으면 매수를 비례 축소한다. */
    var sellTotal = 0;
    var buyTotal = 0;
    for (var a = 0; a < out.length; a += 1) {
      if (out[a].side === '매도') sellTotal += out[a].amount;
      if (out[a].side === '매수') buyTotal += out[a].amount;
    }
    var available = cash + contribution + sellTotal;
    var cashLimited = false;
    if (buyTotal > available + 1e-6 && buyTotal > 0) {
      cashLimited = true;
      var scale2 = Math.max(0, available / buyTotal);
      for (var b = 0; b < out.length; b += 1) {
        var row = out[b];
        if (row.side !== '매수') continue;
        var q2 = floorQty(row.amount * scale2, row.price);
        if (q2 > 0) {
          row.qty = presetRound(q2, 4);
          row.amount = presetRound(q2 * row.price, 2);
          row.reason += ' · 현금 한도에 맞춰 축소';
        } else {
          row.side = '유지';
          row.qty = 0;
          row.amount = 0;
          row.reason = '현금 한도로 매수 보류';
        }
      }
    }
    var finalBuy = 0, finalSell = 0, buyCount = 0, sellCount = 0, keepCount = 0;
    /* 남은 현금(신규 현금 + 매도 대금 − 지금까지 매수)은 목표에 못 미친 종목의 부족 비율대로 매수한다.
     * 밴드 안이라 유지로 남은 작은 비중 종목도 현금이 있으면 이 단계에서 목표까지 채워진다(현금 방치 금지). */
    var spentBuy = 0, gotSell = 0;
    for (var e = 0; e < out.length; e += 1) {
      if (out[e].side === '매수') spentBuy += out[e].amount;
      if (out[e].side === '매도') gotSell += out[e].amount;
    }
    var leftCash = cash + contribution + gotSell - spentBuy;
    if (leftCash > 1e-6 && totalAfter > 0) {
      var deficits = [];
      var defSum = 0;
      for (var f = 0; f < out.length; f += 1) {
        var rr = out[f];
        if (!(rr.targetPct > 0)) continue;
        var postVal = rr.heldValue + (rr.side === '매수' ? rr.amount : rr.side === '매도' ? -rr.amount : 0);
        var wantVal = (totalAfter * rr.targetPct) / 100;
        var defVal = Math.max(0, wantVal - postVal);
        if (defVal > 1e-9) { deficits.push({ row: rr, def: defVal }); defSum += defVal; }
      }
      if (defSum > 1e-6) {
        var defScale = Math.min(1, leftCash / defSum);
        for (var g = 0; g < deficits.length; g += 1) {
          var dr = deficits[g].row;
          var addWant = deficits[g].def * defScale;
          var addQty = floorQty(addWant, dr.price);
          if (!(addQty > 0)) continue;
          var addAmt = addQty * dr.price;
          if (dr.side === '매수') {
            dr.qty = presetRound(dr.qty + addQty, 4);
            dr.amount = presetRound(dr.amount + addAmt, 2);
          } else if (dr.side === '유지') {
            dr.side = '매수';
            dr.qty = presetRound(addQty, 4);
            dr.amount = presetRound(addAmt, 2);
            dr.reason = '밴드 ±' + bandPp + '%p 안(' + (dr.diffPp >= 0 ? '+' : '−') + Math.abs(dr.diffPp).toFixed(1) + '%p) — 남은 현금(신규 현금·매도 대금)을 부족 비율대로 매수 · 현재 ' + dr.currentPct.toFixed(1) + '% → 목표 ' + dr.targetPct.toFixed(1) + '%';
          }
        }
      }
    }
    /* 정수주 계좌(한국 ISA)는 남은 현금으로 살 수 있는 가장 부족한 종목을 1주씩 더 산다(planContribution 과 같은 방식). */
    if (lotSize > 0) {
      for (var n = 0; n < 100; n += 1) {
        var buyNow = 0, sellNow = 0;
        for (var x1 = 0; x1 < out.length; x1 += 1) {
          if (out[x1].side === '매수') buyNow += out[x1].amount;
          if (out[x1].side === '매도') sellNow += out[x1].amount;
        }
        var remain = cash + contribution + sellNow - buyNow;
        var pickRow = null, pickGap = 0.01;
        for (var x2 = 0; x2 < out.length; x2 += 1) {
          var qr = out[x2];
          if (!(qr.targetPct > 0) || !(qr.price > 0) || qr.side === '매도') continue;
          var one = qr.price * lotSize;
          if (one > remain + 1e-6) continue;
          var pvNow = qr.heldValue + (qr.side === '매수' ? qr.amount : 0);
          var gapPct = (((totalAfter * qr.targetPct) / 100 - pvNow) / totalAfter) * 100;
          if (gapPct > pickGap) { pickGap = gapPct; pickRow = qr; }
        }
        if (!pickRow) break;
        var addOne = pickRow.price * lotSize;
        if (pickRow.side === '매수') {
          pickRow.qty = presetRound(pickRow.qty + lotSize, 4);
          pickRow.amount = presetRound(pickRow.amount + addOne, 2);
        } else {
          pickRow.side = '매수';
          pickRow.qty = presetRound(lotSize, 4);
          pickRow.amount = presetRound(addOne, 2);
          pickRow.reason = '밴드 ±' + bandPp + '%p 안(' + (pickRow.diffPp >= 0 ? '+' : '−') + Math.abs(pickRow.diffPp).toFixed(1) + '%p) — 남은 현금으로 가장 부족한 종목 1주 추가 매수 · 현재 ' + pickRow.currentPct.toFixed(1) + '% → 목표 ' + pickRow.targetPct.toFixed(1) + '%';
        }
      }
    }
    for (var c = 0; c < out.length; c += 1) {
      if (out[c].side === '매수') { finalBuy += out[c].amount; buyCount += 1; }
      else if (out[c].side === '매도') { finalSell += out[c].amount; sellCount += 1; }
      else keepCount += 1;
    }
    var devRows = out.filter(function (x) { return Math.abs(x.diffPp) >= bandPp - 1e-9; });
    var maxAbs = 0;
    for (var d = 0; d < out.length; d += 1) if (Math.abs(out[d].diffPp) > maxAbs) maxAbs = Math.abs(out[d].diffPp);
    return {
      rows: out, bandPp: bandPp, empty: empty,
      totalBefore: presetRound(totalBefore, 2), totalAfter: presetRound(totalAfter, 2),
      contribution: contribution, cash: cash,
      buyCount: buyCount, sellCount: sellCount, keepCount: keepCount,
      buyTotal: presetRound(finalBuy, 2), sellTotal: presetRound(finalSell, 2), cashLimited: cashLimited,
      rebal: { needed: !empty && devRows.length > 0, count: devRows.length, maxAbs: maxAbs },
    };
  }
  /** 전략 규칙 문구 — 화면 표기용. */
  function presetRuleText(strategy) {
    var meta = PRESET_STRATEGY_META[strategy] || PRESET_STRATEGY_META.L0;
    if (strategy === 'K75_Core45') {
      return meta.rule + ' (KOFR 12.5%+국고채3년 12.5%) · 계절 신호 적용 · ' + PRESET_TARGET_DRIFT_NOTE;
    }
    if (strategy === 'A_B5_K75') {
      return meta.rule + ' (KOFR 12.5%+국고채3년 12.5%) · ' + PRESET_TARGET_DRIFT_NOTE;
    }
    if (strategy === 'A_B5') return meta.rule;
    if (strategy === 'A_B5_Def10') return meta.rule;
    return meta.rule;
  }
  /* ---- STRATEGY-PRESET-CORE-END ---- */

  /* ---- STRATEGY-COMPARE-DATA-START ---- */
  var STRATEGY_COMPARE = {"schema":"strategy-compare-summary/v2","meta":{"generatedAt":"2026-12-23T22:54:20.889Z","dataBuiltAt":"2026-12-19T22:26:42.349Z","dataEndDate":"2026-12-18","source":"tmp/bt631/bt_3acct_allstatic_k75_out.json","taxNote":"ISA 만기세 9.9% 반영(일반형 계좌별 200만원 공제) + 미국 직투 22% 수정 세금(실현차익 + 잔여 미실현손익 청산세) · 세후 XIRR","legacyTaxNote":"기존 엔진(bt_core45_out.json)은 ISA 만기세 전 기준이라 이 카드 수치와 다릅니다.","caveat":"ISA 1인 1계좌·총납입 1억원 한도 미반영 — 절대 금액보다 전략 간 상대 비교로만 해석하세요. ISA 만기세는 보수적 상한(배당·자본차익 구분 없이 순이익 전액 9.9%; 일반형 계좌당 200만원·서민형 400만원 공제, 서민형은 2계좌 합 39.6만원 절감). 표본은 22년 1개 경로입니다.","gateNote":"게이트: 전 기간 통합 |MDD| ≤ 22.90% · 한국 ISA |MDD| ≤ 35% · 연 회전율 ≤ 15.0%","amounts":{"us-direct":1000,"us-isa":1000000,"kospi-isa":1000000},"windows":{"full":{"start":"2004-11-18","end":"2026-12-18","note":"3계좌 통합 · 한국 ISA는 2017-10-17 합류"},"y2017":{"start":"2017-10-17","end":"2026-12-18","note":"3계좌 공통기간"}}},"presets":{"allstatic-def10-k75":{"label":"AllStatic-Def10-K75","short":"AllStatic-Def10-K75","badge":"완전고정 방어형","combo":"AllStatic-Def10-K75","accounts":{"us-direct":"A_B5_Def10","us-isa":"A_B5","kospi-isa":"A_B5_K75"},"rule":"미국 직투 Def10(코어 45.00% · 섹터 7종 24.75% · SGOV 8.50% · IEF 10.00% · TLT 3.00% · GLD 8.75% · ±5%p · C6 OFF) · 미국 ISA A_B5(4계절 평균 고정 · ±5%p · C6 OFF) · 한국 ISA A_B5_K75(4계절 평균 고정 · 계절 신호 미적용 · 코어 069500 51.25% 고정 · 주식 75% 상한·비주식 25% · ±5%p · C6 OFF)","gate":"PASS","gateText":"통과 — 전 기간 MDD −21.30% · 2017~ 공통 −22.82% 통과 · 연 회전율 7.2%","verified":true},"dual-k75":{"label":"① Dual-K75","short":"① Dual-K75","badge":"수익 우선형","combo":"Dual-K75_Core45","accounts":{"us-direct":"A_B5","us-isa":"A_B5","kospi-isa":"K75_Core45"},"rule":"미국 직투·미국 ISA A_B5(4계절 평균 고정 · ±5%p · C6 OFF) · 한국 ISA K75_Core45(L0 + C6 ON · CYCLE 35% 상한 · 주식 75% 상한·비주식 25% · 코어 45% 하한 사수 · ±1%p · 계절 신호 적용)","gate":"PASS","gateText":"통과 — 전 기간 MDD −22.86% · 연 회전율 12.2% (2017~ 공통 −23.20%는 참고)","verified":true},"l0":{"label":"L0 (오리지널 4계절)","short":"L0 (참고·미통과)","badge":"게이트 미통과 · 비교용","combo":"L0","accounts":{"us-direct":"L0","us-isa":"L0","kospi-isa":"L0"},"rule":"3계좌 모두 L0(국면 혼합 4계절) · 밴드 ±1%p · C6 ON · 역사적 벤치마크 참고용(실전 폐기)","gate":"FAIL","gateText":"FAIL — 한국 ISA MDD −36.73% · 연 회전율 228.5%","legacy":true,"archived":true}},"archived":{"def10k75":{"label":"③ Def10-K75 (Core45)","combo":"Def10-K75_Core45","accounts":{"us-direct":"A_B5_Def10","us-isa":"A_B5","kospi-isa":"K75_Core45"},"legacyIds":["def10-k75-c45","def10k75"],"note":"2026-12-24 합의로 아카이브 — 실전 폐기·재현용 보존(운영 버튼 아님)"}},"shadow":{"allstatic-k75":{"label":"AllStatic-K75","combo":"AllStatic-K75","accounts":{"us-direct":"A_B5","us-isa":"A_B5","kospi-isa":"A_B5_K75"},"gate":"FAIL","reason":"전 기간 MDD −22.94%로 감내선 −22.90%를 0.04%p 초과 — 운영 버튼 금지·섀도우 보존(차기 연구·재심사 후보)"}},"integrated":{"L0":{"full":{"label":"full 2004-11-18~2026-12-18 (kospi-isa 2017-10-17 합류)","window":{"start":"2004-11-18","end":"2026-12-18"},"years":22.08,"observations":266,"contributed":685904800,"value":2566405419,"afterTax":2520758216,"afterTaxMultiple":3.675,"preIsaTaxTakeHome":2520758216,"oldAfterTax":2401561960,"liquidationTax":45647203,"realizedTax":159881393,"cagr":10.23,"xirr":11.57,"xirrAfterTax":11.43,"xirrPreIsaTax":11.43,"postIsaTaxTakeHomeGeneral":2413838593,"postIsaTaxTakeHomeSeomin":2414234593,"xirrPostIsaTaxGeneral":11.09,"xirrPostIsaTaxSeomin":11.09,"postIsaTaxGeneralMultiple":3.519,"isaMaturityTaxGeneral":106919623,"isaMaturityTaxSeomin":106523623,"isaMaturityTaxSeominSaving":396000,"mdd":{"pct":-21.3,"peakDate":"2026-06-04","troughDate":"2026-11-20","recoveryMonths":null,"recovered":false,"precise":-21.35},"calmar":0.48,"calmarAfterTax":0.537,"avgEquityPct":79.1,"vol":11.1,"sharpe":0.92,"turnover":228.5,"turnoverAmount":38007529589,"worst3y":9.1,"worst5y":30.9,"endDrawdownPct":-17.2,"ongoingUnderwater":{"peakDate":"2026-06-04","months":6.5,"depthPct":-21.3},"subperiods":{"2004~09":{"start":"2004-11-18","end":"2009-12-31","years":5.12,"twrAnnual":4.76,"mddPct":-14.5,"mddPeak":"2008-10-07","mddTrough":"2008-10-30","mddRecovered":false},"2010~19":{"start":"2010-01-04","end":"2019-12-31","years":9.99,"twrAnnual":11.13,"mddPct":-16.8,"mddPeak":"2018-09-10","mddTrough":"2018-12-24","mddRecovered":true},"2020~26":{"start":"2020-01-02","end":"2026-12-18","years":6.96,"twrAnnual":12.75,"mddPct":-21.3,"mddPeak":"2026-06-04","mddTrough":"2026-11-20","mddRecovered":false}}},"y2017":{"label":"2017-10-17~2026-12-18 3계좌 공통","window":{"start":"2017-10-17","end":"2026-12-18"},"years":9.17,"observations":111,"contributed":361967250,"value":690357136,"afterTax":681486381,"afterTaxMultiple":1.883,"preIsaTaxTakeHome":681486381,"oldAfterTax":670443557,"liquidationTax":8870755,"realizedTax":17558203,"cagr":11.97,"xirr":13.81,"xirrAfterTax":13.54,"xirrPreIsaTax":13.54,"postIsaTaxTakeHomeGeneral":659188210,"postIsaTaxTakeHomeSeomin":659584210,"xirrPostIsaTaxGeneral":12.84,"xirrPostIsaTaxSeomin":12.85,"postIsaTaxGeneralMultiple":1.821,"isaMaturityTaxGeneral":22298171,"isaMaturityTaxSeomin":21902171,"isaMaturityTaxSeominSaving":396000,"mdd":{"pct":-26,"peakDate":"2026-06-18","troughDate":"2026-11-20","recoveryMonths":null,"recovered":false,"precise":-25.96},"calmar":0.46,"calmarAfterTax":0.521,"avgEquityPct":80.5,"vol":13.2,"sharpe":0.89,"turnover":254.7,"turnoverAmount":6425854662,"worst3y":17.2,"worst5y":36.7,"endDrawdownPct":-22.3,"ongoingUnderwater":{"peakDate":"2026-06-18","months":6,"depthPct":-26},"subperiods":{"2004~09":null,"2010~19":{"start":"2017-10-17","end":"2019-12-31","years":2.2,"twrAnnual":6.89,"mddPct":-15,"mddPeak":"2018-10-03","mddTrough":"2018-12-24","mddRecovered":true},"2020~26":{"start":"2020-01-02","end":"2026-12-18","years":6.96,"twrAnnual":13.58,"mddPct":-26,"mddPeak":"2026-06-18","mddTrough":"2026-11-20","mddRecovered":false}}}},"Dual-K75_Core45":{"full":{"label":"full 2004-11-18~2026-12-18 (kospi-isa 2017-10-17 합류)","window":{"start":"2004-11-18","end":"2026-12-18"},"years":22.08,"observations":266,"contributed":685904800,"value":2969902989,"afterTax":2741824365,"afterTaxMultiple":3.997,"preIsaTaxTakeHome":2741824365,"oldAfterTax":2733690968,"liquidationTax":228078624,"realizedTax":9165763,"cagr":11.03,"xirr":12.71,"xirrAfterTax":12.09,"xirrPreIsaTax":12.09,"postIsaTaxTakeHomeGeneral":2627074337,"postIsaTaxTakeHomeSeomin":2627470337,"xirrPostIsaTaxGeneral":11.75,"xirrPostIsaTaxSeomin":11.75,"postIsaTaxGeneralMultiple":3.83,"isaMaturityTaxGeneral":114750028,"isaMaturityTaxSeomin":114354028,"isaMaturityTaxSeominSaving":396000,"mdd":{"pct":-22.9,"peakDate":"2020-02-21","troughDate":"2020-03-23","recoveryMonths":4.9,"recovered":true,"precise":-22.86},"calmar":0.482,"calmarAfterTax":0.528,"avgEquityPct":80.8,"vol":10.9,"sharpe":1,"turnover":12.2,"turnoverAmount":2231477074,"worst3y":10.1,"worst5y":26.2,"endDrawdownPct":-16,"ongoingUnderwater":{"peakDate":"2026-06-30","months":5.6,"depthPct":-20.1},"subperiods":{"2004~09":{"start":"2004-11-18","end":"2009-12-31","years":5.12,"twrAnnual":4.23,"mddPct":-16,"mddPeak":"2008-10-07","mddTrough":"2009-03-11","mddRecovered":false},"2010~19":{"start":"2010-01-04","end":"2019-12-31","years":9.99,"twrAnnual":11.91,"mddPct":-14.2,"mddPeak":"2018-10-03","mddTrough":"2018-12-24","mddRecovered":true},"2020~26":{"start":"2020-01-02","end":"2026-12-18","years":6.96,"twrAnnual":14.57,"mddPct":-22.9,"mddPeak":"2020-02-21","mddTrough":"2020-03-23","mddRecovered":true}}},"y2017":{"label":"2017-10-17~2026-12-18 3계좌 공통","window":{"start":"2017-10-17","end":"2026-12-18"},"years":9.17,"observations":111,"contributed":361967250,"value":708836358,"afterTax":682826246,"afterTaxMultiple":1.886,"preIsaTaxTakeHome":682826246,"oldAfterTax":682858899,"liquidationTax":26010113,"realizedTax":0,"cagr":12.74,"xirr":14.36,"xirrAfterTax":13.58,"xirrPreIsaTax":13.58,"postIsaTaxTakeHomeGeneral":661427374,"postIsaTaxTakeHomeSeomin":661823374,"xirrPostIsaTaxGeneral":12.91,"xirrPostIsaTaxSeomin":12.93,"postIsaTaxGeneralMultiple":1.827,"isaMaturityTaxGeneral":21398872,"isaMaturityTaxSeomin":21002872,"isaMaturityTaxSeominSaving":396000,"mdd":{"pct":-23.2,"peakDate":"2026-06-18","troughDate":"2026-11-20","recoveryMonths":null,"recovered":false,"precise":-23.2},"calmar":0.549,"calmarAfterTax":0.585,"avgEquityPct":78.1,"vol":12.4,"sharpe":1.01,"turnover":61.2,"turnoverAmount":1601105685,"worst3y":22.6,"worst5y":48.3,"endDrawdownPct":-19.9,"ongoingUnderwater":{"peakDate":"2026-06-18","months":6,"depthPct":-23.2},"subperiods":{"2004~09":null,"2010~19":{"start":"2017-10-17","end":"2019-12-31","years":2.2,"twrAnnual":7.95,"mddPct":-12.3,"mddPeak":"2018-10-03","mddTrough":"2018-12-24","mddRecovered":true},"2020~26":{"start":"2020-01-02","end":"2026-12-18","years":6.96,"twrAnnual":14.23,"mddPct":-23.2,"mddPeak":"2026-06-18","mddTrough":"2026-11-20","mddRecovered":false}}}},"Def10-K75_Core45":{"full":{"label":"full 2004-11-18~2026-12-18 (kospi-isa 2017-10-17 합류)","window":{"start":"2004-11-18","end":"2026-12-18"},"years":22.08,"observations":266,"contributed":685904800,"value":2836509804,"afterTax":2646302552,"afterTaxMultiple":3.858,"preIsaTaxTakeHome":2646302552,"oldAfterTax":2629644278,"liquidationTax":190207252,"realizedTax":18686917,"cagr":10.79,"xirr":12.35,"xirrAfterTax":11.81,"xirrPreIsaTax":11.81,"postIsaTaxTakeHomeGeneral":2531552524,"postIsaTaxTakeHomeSeomin":2531948524,"xirrPostIsaTaxGeneral":11.46,"xirrPostIsaTaxSeomin":11.46,"postIsaTaxGeneralMultiple":3.691,"isaMaturityTaxGeneral":114750028,"isaMaturityTaxSeomin":114354028,"isaMaturityTaxSeominSaving":396000,"mdd":{"pct":-21.2,"peakDate":"2020-02-21","troughDate":"2020-03-23","recoveryMonths":4.8,"recovered":true,"precise":-21.22},"calmar":0.509,"calmarAfterTax":0.557,"avgEquityPct":76.5,"vol":10.6,"sharpe":1.01,"turnover":13.3,"turnoverAmount":2336887691,"worst3y":12.8,"worst5y":28.9,"endDrawdownPct":-15.9,"ongoingUnderwater":{"peakDate":"2026-06-30","months":5.6,"depthPct":-19.8},"subperiods":{"2004~09":{"start":"2004-11-18","end":"2009-12-31","years":5.12,"twrAnnual":4.61,"mddPct":-15,"mddPeak":"2008-10-07","mddTrough":"2009-05-07","mddRecovered":false},"2010~19":{"start":"2010-01-04","end":"2019-12-31","years":9.99,"twrAnnual":11.4,"mddPct":-13.2,"mddPeak":"2018-10-03","mddTrough":"2018-12-24","mddRecovered":true},"2020~26":{"start":"2020-01-02","end":"2026-12-18","years":6.96,"twrAnnual":14.23,"mddPct":-21.2,"mddPeak":"2020-02-21","mddTrough":"2020-03-23","mddRecovered":true}}},"y2017":{"label":"2017-10-17~2026-12-18 3계좌 공통","window":{"start":"2017-10-17","end":"2026-12-18"},"years":9.17,"observations":111,"contributed":361967250,"value":696451066,"afterTax":673165719,"afterTaxMultiple":1.86,"preIsaTaxTakeHome":673165719,"oldAfterTax":673198373,"liquidationTax":23285347,"realizedTax":0,"cagr":12.38,"xirr":13.99,"xirrAfterTax":13.28,"xirrPreIsaTax":13.28,"postIsaTaxTakeHomeGeneral":651766847,"postIsaTaxTakeHomeSeomin":652162847,"xirrPostIsaTaxGeneral":12.6,"xirrPostIsaTaxSeomin":12.62,"postIsaTaxGeneralMultiple":1.801,"isaMaturityTaxGeneral":21398872,"isaMaturityTaxSeomin":21002872,"isaMaturityTaxSeominSaving":396000,"mdd":{"pct":-23.2,"peakDate":"2026-06-18","troughDate":"2026-11-20","recoveryMonths":null,"recovered":false,"precise":-23.23},"calmar":0.534,"calmarAfterTax":0.572,"avgEquityPct":74.3,"vol":12,"sharpe":1.02,"turnover":62,"turnoverAmount":1601105685,"worst3y":22.2,"worst5y":46.5,"endDrawdownPct":-20.1,"ongoingUnderwater":{"peakDate":"2026-06-18","months":6,"depthPct":-23.2},"subperiods":{"2004~09":null,"2010~19":{"start":"2017-10-17","end":"2019-12-31","years":2.2,"twrAnnual":7.61,"mddPct":-11.5,"mddPeak":"2018-10-03","mddTrough":"2018-12-24","mddRecovered":true},"2020~26":{"start":"2020-01-02","end":"2026-12-18","years":6.96,"twrAnnual":13.86,"mddPct":-23.2,"mddPeak":"2026-06-18","mddTrough":"2026-11-20","mddRecovered":false}}}},"AllStatic-K75":{"full":{"label":"full 2004-11-18~2026-12-18 (kospi-isa 2017-10-17 합류)","window":{"start":"2004-11-18","end":"2026-12-18"},"years":22.08,"observations":266,"contributed":685904800,"value":2971598395,"afterTax":2743519771,"afterTaxMultiple":4,"preIsaTaxTakeHome":2743519771,"oldAfterTax":2735386373,"liquidationTax":228078624,"realizedTax":9165763,"cagr":11.04,"xirr":12.71,"xirrAfterTax":12.09,"xirrPreIsaTax":12.09,"postIsaTaxTakeHomeGeneral":2628601898,"postIsaTaxTakeHomeSeomin":2628997898,"xirrPostIsaTaxGeneral":11.76,"xirrPostIsaTaxSeomin":11.76,"postIsaTaxGeneralMultiple":3.832,"isaMaturityTaxGeneral":114917873,"isaMaturityTaxSeomin":114521873,"isaMaturityTaxSeominSaving":396000,"mdd":{"pct":-22.9,"peakDate":"2020-02-21","troughDate":"2020-03-23","recoveryMonths":4.9,"recovered":true,"precise":-22.94},"calmar":0.482,"calmarAfterTax":0.528,"avgEquityPct":80.7,"vol":10.9,"sharpe":1,"turnover":6.3,"turnoverAmount":1151673760,"worst3y":10.1,"worst5y":26.2,"endDrawdownPct":-15.9,"ongoingUnderwater":{"peakDate":"2026-06-30","months":5.6,"depthPct":-20},"subperiods":{"2004~09":{"start":"2004-11-18","end":"2009-12-31","years":5.12,"twrAnnual":4.23,"mddPct":-16,"mddPeak":"2008-10-07","mddTrough":"2009-03-11","mddRecovered":false},"2010~19":{"start":"2010-01-04","end":"2019-12-31","years":9.99,"twrAnnual":11.92,"mddPct":-14.2,"mddPeak":"2018-10-03","mddTrough":"2018-12-24","mddRecovered":true},"2020~26":{"start":"2020-01-02","end":"2026-12-18","years":6.96,"twrAnnual":14.57,"mddPct":-22.9,"mddPeak":"2020-02-21","mddTrough":"2020-03-23","mddRecovered":true}}},"y2017":{"label":"2017-10-17~2026-12-18 3계좌 공통","window":{"start":"2017-10-17","end":"2026-12-18"},"years":9.17,"observations":111,"contributed":361967250,"value":710531764,"afterTax":684521651,"afterTaxMultiple":1.891,"preIsaTaxTakeHome":684521651,"oldAfterTax":684554304,"liquidationTax":26010113,"realizedTax":0,"cagr":12.84,"xirr":14.41,"xirrAfterTax":13.63,"xirrPreIsaTax":13.63,"postIsaTaxTakeHomeGeneral":662954934,"postIsaTaxTakeHomeSeomin":663350934,"xirrPostIsaTaxGeneral":12.96,"xirrPostIsaTaxSeomin":12.97,"postIsaTaxGeneralMultiple":1.832,"isaMaturityTaxGeneral":21566717,"isaMaturityTaxSeomin":21170717,"isaMaturityTaxSeominSaving":396000,"mdd":{"pct":-23.2,"peakDate":"2020-02-19","troughDate":"2020-03-23","recoveryMonths":4.9,"recovered":true,"precise":-23.22},"calmar":0.553,"calmarAfterTax":0.588,"avgEquityPct":78,"vol":12.6,"sharpe":1,"turnover":19.9,"turnoverAmount":521302370,"worst3y":23.3,"worst5y":49.3,"endDrawdownPct":-19.7,"ongoingUnderwater":{"peakDate":"2026-06-18","months":6,"depthPct":-22.8},"subperiods":{"2004~09":null,"2010~19":{"start":"2017-10-17","end":"2019-12-31","years":2.2,"twrAnnual":8.48,"mddPct":-12.3,"mddPeak":"2018-10-03","mddTrough":"2018-12-24","mddRecovered":true},"2020~26":{"start":"2020-01-02","end":"2026-12-18","years":6.96,"twrAnnual":14.18,"mddPct":-23.2,"mddPeak":"2020-02-19","mddTrough":"2020-03-23","mddRecovered":true}}}},"AllStatic-Def10-K75":{"full":{"label":"full 2004-11-18~2026-12-18 (kospi-isa 2017-10-17 합류)","window":{"start":"2004-11-18","end":"2026-12-18"},"years":22.08,"observations":266,"contributed":685904800,"value":2838205209,"afterTax":2647997957,"afterTaxMultiple":3.861,"preIsaTaxTakeHome":2647997957,"oldAfterTax":2631339684,"liquidationTax":190207252,"realizedTax":18686917,"cagr":10.79,"xirr":12.35,"xirrAfterTax":11.82,"xirrPreIsaTax":11.82,"postIsaTaxTakeHomeGeneral":2533080084,"postIsaTaxTakeHomeSeomin":2533476084,"xirrPostIsaTaxGeneral":11.47,"xirrPostIsaTaxSeomin":11.47,"postIsaTaxGeneralMultiple":3.693,"isaMaturityTaxGeneral":114917873,"isaMaturityTaxSeomin":114521873,"isaMaturityTaxSeominSaving":396000,"mdd":{"pct":-21.3,"peakDate":"2020-02-21","troughDate":"2020-03-23","recoveryMonths":4.8,"recovered":true,"precise":-21.3},"calmar":0.507,"calmarAfterTax":0.555,"avgEquityPct":76.5,"vol":10.6,"sharpe":1.01,"turnover":7.2,"turnoverAmount":1257084377,"worst3y":12.8,"worst5y":28.9,"endDrawdownPct":-15.8,"ongoingUnderwater":{"peakDate":"2026-06-30","months":5.6,"depthPct":-19.7},"subperiods":{"2004~09":{"start":"2004-11-18","end":"2009-12-31","years":5.12,"twrAnnual":4.61,"mddPct":-15,"mddPeak":"2008-10-07","mddTrough":"2009-05-07","mddRecovered":false},"2010~19":{"start":"2010-01-04","end":"2019-12-31","years":9.99,"twrAnnual":11.41,"mddPct":-13.2,"mddPeak":"2018-10-03","mddTrough":"2018-12-24","mddRecovered":true},"2020~26":{"start":"2020-01-02","end":"2026-12-18","years":6.96,"twrAnnual":14.23,"mddPct":-21.3,"mddPeak":"2020-02-21","mddTrough":"2020-03-23","mddRecovered":true}}},"y2017":{"label":"2017-10-17~2026-12-18 3계좌 공통","window":{"start":"2017-10-17","end":"2026-12-18"},"years":9.17,"observations":111,"contributed":361967250,"value":698146471,"afterTax":674861125,"afterTaxMultiple":1.864,"preIsaTaxTakeHome":674861125,"oldAfterTax":674893778,"liquidationTax":23285347,"realizedTax":0,"cagr":12.48,"xirr":14.04,"xirrAfterTax":13.33,"xirrPreIsaTax":13.33,"postIsaTaxTakeHomeGeneral":653294408,"postIsaTaxTakeHomeSeomin":653690408,"xirrPostIsaTaxGeneral":12.65,"xirrPostIsaTaxSeomin":12.67,"postIsaTaxGeneralMultiple":1.805,"isaMaturityTaxGeneral":21566717,"isaMaturityTaxSeomin":21170717,"isaMaturityTaxSeominSaving":396000,"mdd":{"pct":-22.8,"peakDate":"2026-06-18","troughDate":"2026-11-20","recoveryMonths":null,"recovered":false,"precise":-22.82},"calmar":0.547,"calmarAfterTax":0.585,"avgEquityPct":74.2,"vol":12.2,"sharpe":1.01,"turnover":20.2,"turnoverAmount":521302370,"worst3y":22.8,"worst5y":47.5,"endDrawdownPct":-19.8,"ongoingUnderwater":{"peakDate":"2026-06-18","months":6,"depthPct":-22.8},"subperiods":{"2004~09":null,"2010~19":{"start":"2017-10-17","end":"2019-12-31","years":2.2,"twrAnnual":8.15,"mddPct":-11.5,"mddPeak":"2018-10-03","mddTrough":"2018-12-24","mddRecovered":true},"2020~26":{"start":"2020-01-02","end":"2026-12-18","years":6.96,"twrAnnual":13.81,"mddPct":-22.8,"mddPeak":"2026-06-18","mddTrough":"2026-11-20","mddRecovered":false}}}}},"perAccount":{"us-direct":{"L0":{"account":"us-direct","window":{"start":"2004-11-18","end":"2026-12-18"},"years":22.081,"observations":266,"contributed":266000,"value":825672,"afterTax":791576,"afterTaxMultiple":2.976,"oldAfterTax":702544,"liquidationTax":34096,"unrealizedGain":154980,"realizedTax":137513,"cagr":8.41,"xirr":9.22,"xirrAfterTax":8.91,"isaTaxGeneral":0,"postIsaTaxTakeHomeGeneral":791576,"mdd":-31.7,"mddPrecise":-31.67,"mddPeak":"2007-10-09","mddTrough":"2009-03-09","recoveryMonths":30.2,"recovered":true,"calmar":0.265,"calmarAfterTax":0.281,"avgEquityPct":79.4,"turnover":231.2,"worst3y":-13,"worst5y":13.3,"endDrawdownPct":-6,"ongoingUnderwater":{"peakDate":"2026-08-13","months":4.2,"depthPct":-10.6},"stockCapLog":null},"A_B5":{"account":"us-direct","window":{"start":"2004-11-18","end":"2026-12-18"},"years":22.081,"observations":266,"contributed":266000,"value":1067980,"afterTax":897620,"afterTaxMultiple":3.375,"oldAfterTax":891545,"liquidationTax":170360,"unrealizedGain":774366,"realizedTax":7883,"cagr":9.83,"xirr":11.14,"xirrAfterTax":9.85,"isaTaxGeneral":0,"postIsaTaxTakeHomeGeneral":897620,"mdd":-42.1,"mddPrecise":-42.14,"mddPeak":"2007-10-12","mddTrough":"2009-03-09","recoveryMonths":39,"recovered":true,"calmar":0.233,"calmarAfterTax":0.234,"avgEquityPct":80.2,"turnover":4.6,"worst3y":-24.8,"worst5y":11.2,"endDrawdownPct":-5.5,"ongoingUnderwater":{"peakDate":"2026-08-13","months":4.2,"depthPct":-9.6},"stockCapLog":null},"A_B5_Def10":{"account":"us-direct","window":{"start":"2004-11-18","end":"2026-12-18"},"years":22.081,"observations":266,"contributed":266000,"value":968344,"afterTax":826271,"afterTaxMultiple":3.106,"oldAfterTax":813828,"liquidationTax":142073,"unrealizedGain":645786,"realizedTax":16073,"cagr":9.34,"xirr":10.42,"xirrAfterTax":9.23,"isaTaxGeneral":0,"postIsaTaxTakeHomeGeneral":826271,"mdd":-36.2,"mddPrecise":-36.17,"mddPeak":"2007-10-31","mddTrough":"2009-03-09","recoveryMonths":36.1,"recovered":true,"calmar":0.258,"calmarAfterTax":0.255,"avgEquityPct":70.8,"turnover":6.3,"worst3y":-18.5,"worst5y":17,"endDrawdownPct":-4.9,"ongoingUnderwater":{"peakDate":"2026-08-13","months":4.2,"depthPct":-8.6},"stockCapLog":null}},"us-isa":{"L0":{"account":"us-isa","window":{"start":"2004-11-18","end":"2026-12-18"},"years":22.081,"observations":266,"contributed":266000000,"value":1217988301,"afterTax":1217988301,"afterTaxMultiple":4.579,"oldAfterTax":1217988301,"liquidationTax":0,"unrealizedGain":146267097,"realizedTax":0,"cagr":10.71,"xirr":12.11,"xirrAfterTax":12.11,"isaTaxGeneral":94048842,"postIsaTaxTakeHomeGeneral":1123939459,"mdd":-19.7,"mddPrecise":-19.72,"mddPeak":"2026-06-30","mddTrough":"2026-11-20","recoveryMonths":null,"recovered":false,"calmar":0.544,"calmarAfterTax":0.615,"avgEquityPct":79.1,"turnover":239.1,"worst3y":11.8,"worst5y":29.2,"endDrawdownPct":-15.2,"ongoingUnderwater":{"peakDate":"2026-06-30","months":5.6,"depthPct":-19.7},"stockCapLog":null},"A_B5":{"account":"us-isa","window":{"start":"2004-11-18","end":"2026-12-18"},"years":22.081,"observations":266,"contributed":266000000,"value":1315255893,"afterTax":1315255893,"afterTaxMultiple":4.945,"oldAfterTax":1315255893,"liquidationTax":0,"unrealizedGain":954344083,"realizedTax":0,"cagr":11.05,"xirr":12.67,"xirrAfterTax":12.67,"isaTaxGeneral":103678333,"postIsaTaxTakeHomeGeneral":1211577560,"mdd":-23.2,"mddPrecise":-23.16,"mddPeak":"2020-02-21","mddTrough":"2020-03-23","recoveryMonths":4.9,"recovered":true,"calmar":0.476,"calmarAfterTax":0.546,"avgEquityPct":80.3,"turnover":5.9,"worst3y":8.9,"worst5y":25.3,"endDrawdownPct":-14.4,"ongoingUnderwater":{"peakDate":"2026-06-30","months":5.6,"depthPct":-18.7},"stockCapLog":null}},"kospi-isa":{"L0":{"account":"kospi-isa","window":{"start":"2017-10-17","end":"2026-12-18"},"years":9.169,"observations":111,"contributed":111000000,"value":243007886,"afterTax":243007886,"afterTaxMultiple":2.189,"oldAfterTax":243007886,"liquidationTax":0,"unrealizedGain":22070202,"realizedTax":0,"cagr":10.32,"xirr":16.4,"xirrAfterTax":16.4,"isaTaxGeneral":12870781,"postIsaTaxTakeHomeGeneral":230137105,"mdd":-36.7,"mddPrecise":-36.73,"mddPeak":"2026-06-18","mddTrough":"2026-11-23","recoveryMonths":null,"recovered":false,"calmar":0.281,"calmarAfterTax":0.447,"avgEquityPct":84.4,"turnover":257,"worst3y":-9.4,"worst5y":-4.8,"endDrawdownPct":-32.8,"ongoingUnderwater":{"peakDate":"2026-06-18","months":6,"depthPct":-36.7},"stockCapLog":null},"K75_Core45":{"account":"kospi-isa","window":{"start":"2017-10-17","end":"2026-12-18"},"years":9.169,"observations":111,"contributed":111000000,"value":224835298,"afterTax":224835298,"afterTaxMultiple":2.026,"oldAfterTax":224835298,"liquidationTax":0,"unrealizedGain":29487050,"realizedTax":0,"cagr":9.44,"xirr":14.8,"xirrAfterTax":14.8,"isaTaxGeneral":11071695,"postIsaTaxTakeHomeGeneral":213763603,"mdd":-33.8,"mddPrecise":-33.81,"mddPeak":"2026-06-18","mddTrough":"2026-11-23","recoveryMonths":null,"recovered":false,"calmar":0.279,"calmarAfterTax":0.438,"avgEquityPct":74.3,"turnover":186.6,"worst3y":-6.8,"worst5y":-2.2,"endDrawdownPct":-29.9,"ongoingUnderwater":{"peakDate":"2026-06-18","months":6,"depthPct":-33.8},"stockCapLog":{"capPct":75,"checks":111,"triggered":44,"maxStockBeforePct":76.72670489421793}},"A_B5_K75":{"account":"kospi-isa","window":{"start":"2017-10-17","end":"2026-12-18"},"years":9.169,"observations":111,"contributed":111000000,"value":226530704,"afterTax":226530704,"afterTaxMultiple":2.041,"oldAfterTax":226530704,"liquidationTax":0,"unrealizedGain":69806809,"realizedTax":0,"cagr":9.76,"xirr":14.96,"xirrAfterTax":14.96,"isaTaxGeneral":11239540,"postIsaTaxTakeHomeGeneral":215291164,"mdd":-32.6,"mddPrecise":-32.55,"mddPeak":"2026-06-18","mddTrough":"2026-11-23","recoveryMonths":null,"recovered":false,"calmar":0.299,"calmarAfterTax":0.459,"avgEquityPct":74.5,"turnover":37.3,"worst3y":-6,"worst5y":0.2,"endDrawdownPct":-29.2,"ongoingUnderwater":{"peakDate":"2026-06-18","months":6,"depthPct":-32.6},"stockCapLog":{"capPct":75,"checks":111,"triggered":57,"maxStockBeforePct":77.90140811692027}}}},"gates":{"L0":{"fullMddPrecise":-21.35,"fullMddGate":-22.9,"fullPass229":true,"commonMddPrecise":-25.96,"commonPass229":false,"kospiIsaStrategy":"L0","kospiIsaMddPrecise":-36.73,"kospiIsaGate":-35,"kospiIsaPass35":false,"turnoverAnnualFull":228.5,"turnoverGate":15,"turnoverPass15":false,"turnoverAnnualCommon":254.7,"allPass":false},"Dual-K75_Core45":{"fullMddPrecise":-22.86,"fullMddGate":-22.9,"fullPass229":true,"commonMddPrecise":-23.2,"commonPass229":false,"kospiIsaStrategy":"K75_Core45","kospiIsaMddPrecise":-33.81,"kospiIsaGate":-35,"kospiIsaPass35":true,"turnoverAnnualFull":12.2,"turnoverGate":15,"turnoverPass15":true,"turnoverAnnualCommon":61.2,"allPass":true},"Def10-K75_Core45":{"fullMddPrecise":-21.22,"fullMddGate":-22.9,"fullPass229":true,"commonMddPrecise":-23.23,"commonPass229":false,"kospiIsaStrategy":"K75_Core45","kospiIsaMddPrecise":-33.81,"kospiIsaGate":-35,"kospiIsaPass35":true,"turnoverAnnualFull":13.3,"turnoverGate":15,"turnoverPass15":true,"turnoverAnnualCommon":62,"allPass":true},"AllStatic-K75":{"fullMddPrecise":-22.94,"fullMddGate":-22.9,"fullPass229":false,"commonMddPrecise":-23.22,"commonPass229":false,"kospiIsaStrategy":"A_B5_K75","kospiIsaMddPrecise":-32.55,"kospiIsaGate":-35,"kospiIsaPass35":true,"turnoverAnnualFull":6.3,"turnoverGate":15,"turnoverPass15":true,"turnoverAnnualCommon":19.9,"allPass":false},"AllStatic-Def10-K75":{"fullMddPrecise":-21.3,"fullMddGate":-22.9,"fullPass229":true,"commonMddPrecise":-22.82,"commonPass229":true,"kospiIsaStrategy":"A_B5_K75","kospiIsaMddPrecise":-32.55,"kospiIsaGate":-35,"kospiIsaPass35":true,"turnoverAnnualFull":7.2,"turnoverGate":15,"turnoverPass15":true,"turnoverAnnualCommon":20.2,"allPass":true}},"ruleChecks":{"K75_Core45":{"dailyActual":{"days":2222,"minCore":40.02,"minCoreDate":"2026-11-25","maxStock":78.53,"maxStockDate":"2026-05-29","minNonStock":21.42,"minNonStockDate":"2026-05-29","daysCoreBelow45":448,"daysStockAbove75":847,"daysNonBelow25":896},"stockCapTriggered":44,"stockCapSoldAmount":10817229,"trades":2605},"A_B5_K75":{"dailyActual":{"days":2222,"minCore":38.98,"minCoreDate":"2026-11-25","maxStock":79.43,"maxStockDate":"2026-02-26","minNonStock":20.52,"minNonStockDate":"2026-02-26","daysCoreBelow45":59,"daysStockAbove75":1000,"daysNonBelow25":1052},"stockCapTriggered":57,"stockCapSoldAmount":28003200,"trades":1497,"target":{"102970":1.4844,"114260":12.5,"117680":1.4844,"266390":2.1441,"266410":2.474,"266420":3.4635,"279530":3.2986,"423160":12.5,"069500":51.25,"091160":4.4531,"091180":2.309,"091170":2.6389}},"k75TargetLog":{"months":111,"minCore":45,"maxStock":75,"minNonStock":25,"allPass":true}},"comparisons":{"AllStatic-K75_vs_Dual-K75_Core45":{"full":{"preIsaTaxTakeHomeDiff":1695406,"postIsaTaxGeneralDiff":1527561,"postIsaTaxGeneralDiffPct":0.06,"postIsaTaxSeominDiff":1527561,"cagrDiffPp":0.01,"xirrPreIsaTaxDiffPp":0,"xirrPostIsaTaxGeneralDiffPp":0.01,"mddFullDiffPp":-0.08,"mddCommonDiffPp":-0.02,"turnoverDiffPp":-5.9,"feesDiffKRW":-1079804},"y2017":{"preIsaTaxTakeHomeDiff":1695405,"postIsaTaxGeneralDiff":1527560,"postIsaTaxGeneralDiffPct":0.23,"postIsaTaxSeominDiff":1527560,"cagrDiffPp":0.1,"xirrPreIsaTaxDiffPp":0.05,"xirrPostIsaTaxGeneralDiffPp":0.05,"mddFullDiffPp":-0.02,"mddCommonDiffPp":-0.02,"turnoverDiffPp":-41.3,"feesDiffKRW":-1079803}},"AllStatic-K75_vs_Def10-K75_Core45":{"full":{"preIsaTaxTakeHomeDiff":97217219,"postIsaTaxGeneralDiff":97049374,"postIsaTaxGeneralDiffPct":3.83,"postIsaTaxSeominDiff":97049374,"cagrDiffPp":0.25,"xirrPreIsaTaxDiffPp":0.28,"xirrPostIsaTaxGeneralDiffPp":0.3,"mddFullDiffPp":-1.72,"mddCommonDiffPp":0.01,"turnoverDiffPp":-7,"feesDiffKRW":-1185214},"y2017":{"preIsaTaxTakeHomeDiff":11355932,"postIsaTaxGeneralDiff":11188087,"postIsaTaxGeneralDiffPct":1.72,"postIsaTaxSeominDiff":11188087,"cagrDiffPp":0.46,"xirrPreIsaTaxDiffPp":0.35,"xirrPostIsaTaxGeneralDiffPp":0.36,"mddFullDiffPp":0.01,"mddCommonDiffPp":0.01,"turnoverDiffPp":-42.1,"feesDiffKRW":-1079803}},"AllStatic-Def10-K75_vs_Def10-K75_Core45":{"full":{"preIsaTaxTakeHomeDiff":1695405,"postIsaTaxGeneralDiff":1527560,"postIsaTaxGeneralDiffPct":0.06,"postIsaTaxSeominDiff":1527560,"cagrDiffPp":0,"xirrPreIsaTaxDiffPp":0.01,"xirrPostIsaTaxGeneralDiffPp":0.01,"mddFullDiffPp":-0.08,"mddCommonDiffPp":0.41,"turnoverDiffPp":-6.1,"feesDiffKRW":-1079803},"y2017":{"preIsaTaxTakeHomeDiff":1695406,"postIsaTaxGeneralDiff":1527561,"postIsaTaxGeneralDiffPct":0.23,"postIsaTaxSeominDiff":1527561,"cagrDiffPp":0.1,"xirrPreIsaTaxDiffPp":0.05,"xirrPostIsaTaxGeneralDiffPp":0.05,"mddFullDiffPp":0.41,"mddCommonDiffPp":0.41,"turnoverDiffPp":-41.8,"feesDiffKRW":-1079803}},"AllStatic-Def10-K75_vs_Dual-K75_Core45":{"full":{"preIsaTaxTakeHomeDiff":-93826408,"postIsaTaxGeneralDiff":-93994253,"postIsaTaxGeneralDiffPct":-3.58,"postIsaTaxSeominDiff":-93994253,"cagrDiffPp":-0.24,"xirrPreIsaTaxDiffPp":-0.27,"xirrPostIsaTaxGeneralDiffPp":-0.28,"mddFullDiffPp":1.56,"mddCommonDiffPp":0.38,"turnoverDiffPp":-5,"feesDiffKRW":-974393},"y2017":{"preIsaTaxTakeHomeDiff":-7965121,"postIsaTaxGeneralDiff":-8132966,"postIsaTaxGeneralDiffPct":-1.23,"postIsaTaxSeominDiff":-8132966,"cagrDiffPp":-0.26,"xirrPreIsaTaxDiffPp":-0.25,"xirrPostIsaTaxGeneralDiffPp":-0.26,"mddFullDiffPp":0.38,"mddCommonDiffPp":0.38,"turnoverDiffPp":-41,"feesDiffKRW":-1079803}},"AllStatic-Def10-K75_vs_AllStatic-K75":{"full":{"preIsaTaxTakeHomeDiff":-95521814,"postIsaTaxGeneralDiff":-95521814,"postIsaTaxGeneralDiffPct":-3.63,"postIsaTaxSeominDiff":-95521814,"cagrDiffPp":-0.25,"xirrPreIsaTaxDiffPp":-0.27,"xirrPostIsaTaxGeneralDiffPp":-0.29,"mddFullDiffPp":1.64,"mddCommonDiffPp":0.4,"turnoverDiffPp":0.9,"feesDiffKRW":105411},"y2017":{"preIsaTaxTakeHomeDiff":-9660526,"postIsaTaxGeneralDiff":-9660526,"postIsaTaxGeneralDiffPct":-1.46,"postIsaTaxSeominDiff":-9660526,"cagrDiffPp":-0.36,"xirrPreIsaTaxDiffPp":-0.3,"xirrPostIsaTaxGeneralDiffPp":-0.31,"mddFullDiffPp":0.4,"mddCommonDiffPp":0.4,"turnoverDiffPp":0.3,"feesDiffKRW":0}},"Def10-K75_Core45_vs_Dual-K75_Core45":{"full":{"preIsaTaxTakeHomeDiff":-95521813,"postIsaTaxGeneralDiff":-95521813,"postIsaTaxGeneralDiffPct":-3.64,"postIsaTaxSeominDiff":-95521813,"cagrDiffPp":-0.24,"xirrPreIsaTaxDiffPp":-0.28,"xirrPostIsaTaxGeneralDiffPp":-0.29,"mddFullDiffPp":1.64,"mddCommonDiffPp":-0.03,"turnoverDiffPp":1.1,"feesDiffKRW":105410},"y2017":{"preIsaTaxTakeHomeDiff":-9660527,"postIsaTaxGeneralDiff":-9660527,"postIsaTaxGeneralDiffPct":-1.46,"postIsaTaxSeominDiff":-9660527,"cagrDiffPp":-0.36,"xirrPreIsaTaxDiffPp":-0.3,"xirrPostIsaTaxGeneralDiffPp":-0.31,"mddFullDiffPp":-0.03,"mddCommonDiffPp":-0.03,"turnoverDiffPp":0.8,"feesDiffKRW":0}},"AllStatic-K75_vs_L0":{"full":{"preIsaTaxTakeHomeDiff":222761555,"postIsaTaxGeneralDiff":214763305,"postIsaTaxGeneralDiffPct":8.9,"postIsaTaxSeominDiff":214763305,"cagrDiffPp":0.81,"xirrPreIsaTaxDiffPp":0.66,"xirrPostIsaTaxGeneralDiffPp":0.67,"mddFullDiffPp":-1.59,"mddCommonDiffPp":2.74,"turnoverDiffPp":-222.2,"feesDiffKRW":-55779584},"y2017":{"preIsaTaxTakeHomeDiff":3035270,"postIsaTaxGeneralDiff":3766724,"postIsaTaxGeneralDiffPct":0.57,"postIsaTaxSeominDiff":3766724,"cagrDiffPp":0.87,"xirrPreIsaTaxDiffPp":0.09,"xirrPostIsaTaxGeneralDiffPp":0.12,"mddFullDiffPp":2.74,"mddCommonDiffPp":2.74,"turnoverDiffPp":-234.8,"feesDiffKRW":-7952356}}}};
  /* ---- STRATEGY-COMPARE-DATA-END ---- */

  /* ---- V44-COMPARE-DATA-START ---- */
  var V44_COMPARE_SERIES = {"schema":"v44-compare-series/v1","meta":{"version":"v44","generatedAt":"2026-12-24T02:56:44.931Z","dataBuiltAt":"2026-12-19T22:26:42.349Z","dataEndDate":"2026-12-18","source":"tmp/bt631/bt_v44_bench_out.json","amounts":{"us-direct":1000,"us-isa":1000000,"kospi-isa":1000000},"windows":{"full":{"start":"2004-11-18","end":"2026-12-18","label":"전 기간 2004-11~2026-12","note":"3계좌 통합 · 한국 ISA는 2017-10-17 합류"},"y2017":{"start":"2017-10-17","end":"2026-12-18","label":"공통기간 2017-10~2026-12","note":"3계좌 공통기간(전 계좌 재시작)"}},"taxNote":"ISA 만기세 9.9%(일반형 계좌별 200만원 공제) · 미국 직투 22% 수정 세금 — 계좌별 순이익(value−contributed)에 대해 일반형 max(0, 순이익−200만원)×9.9% · 서민형 max(0, 순이익−400만원)×9.9% 를 us-isa·kospi-isa 각각 별도 적용. 세후 XIRR = irrFromFlows(통합 원화 현금흐름, 세후 수령액, 종료일). 미국 직투 22%는 엔진이 매도 시 실현차익에 즉시 차감하고, 종료 시 잔여 미실현손익에 청산세(22% × max(0, 미실현손익))를 부과하는 수정 기준(bt_core45.mjs와 동일). 벤치마크에도 같은 세금 기준을 적용.","benchNote":"벤치마크 3전술은 운영 전략과 같은 3계좌 납입 스케줄(미국 직투 월 $1,000 · ISA 각 월 100만원 · 연 2,000만원 한도)·같은 종료일(2026-12-18)·같은 거래비용·같은 세금(미국 직투 22% 수정 세금 · ISA 만기세 9.9% 일반형 계좌별 200만원 공제)으로 계산하고, 운용 규칙만 고정 비중 + ±5%p 밴드 리밸런싱으로 단순화했습니다.","proxyNote":"올웨더는 원자재(DBC·GSG 등) 가격 시계열이 데이터에 없어 원자재 7.5%를 금(GLD·0064K0)에 합산한 \"원자재 미포함 프록시\"입니다. ISA 두 계좌(미국 ISA·한국 ISA)는 국내 상장 동일 상품(379800 미국S&P500 · 484790 미국30년국채 · 0091C0 미국10년국채 · 0064K0 금 · 0048J0 미국머니마켓)으로 구현했습니다. 한국 ISA 가격은 us-isa 가격 시계열을 한국 거래일 달력으로 직전 종가 승계해 사상했습니다. 세금은 운영 전략과 같은 기준(미국 직투 22% 수정 세금 · ISA 만기세 9.9% 일반형 계좌별 200만원 공제)입니다.","seriesNote":"차트는 월별(월말) 값입니다. 평가액은 청산세 전 원화 평가액(억 원), 수익률은 TWR 누적(단위가치 지수−1), 낙폭은 각 달의 최저 낙폭(일별 고점 대비)입니다 — 요약표 MDD(일별 최저)와 같은 기준입니다. 납입원금은 6전술이 같은 스케줄(미국 직투 월 $1,000 · ISA 각 월 100만원 · 연 2,000만원 한도)입니다.","parityNote":"기존 3전술(AllStatic-Def10-K75 · ① Dual-K75 · L0)은 v43 실측(bt_3acct_allstatic_k75_out.json)과 100% 일치 확인(통합 10건 · 계좌별 18건).","parity":{"allMatch":true,"integratedRows":10,"integratedAllMatch":true,"perAccountRows":18,"perAccountAllMatch":true},"caveat":"보수적 상한 추정: 수정종가(배당 재투자) 기준이라 배당/자본차익 구분 없이 순이익 전액에 9.9%를 매김. 1인 1계좌·ISA 총납입 1억원 한도는 미반영(us-isa 누적 2.66억, kospi-isa 1.11억). 국내 주식형 ETF는 일반계좌 매매차익 비과세이므로 실제 ISA 세금은 이보다 작을 수 있음."},"strategies":[{"key":"allstatic-def10-k75","label":"AllStatic-Def10-K75","short":"AllStatic-Def10-K75","kind":"operating","badge":"운영 · 기본","defaultOn":true,"color":"#2f6d4f","rule":"운영 기본 전략 — 미국 직투 Def10(±5%p·C6 OFF) · 미국 ISA A_B5 · 한국 ISA A_B5_K75(±5%p·C6 OFF·계절 신호 미적용)","summary":{"full":{"years":22.08,"observations":266,"contributed":685904800,"value":2838205209,"twr":10.79,"xirrPreIsaTax":11.82,"xirrAfterTax":11.47,"mddPrecise":-21.3,"mddPct":-21.3,"mddPeak":"2020-02-21","mddTrough":"2020-03-23","mddRecovered":true,"mddRecoveryMonths":4.8,"preIsaTaxTakeHome":2647997957,"postIsaTaxTakeHomeGeneral":2533080084,"postIsaTaxGeneralMultiple":3.693,"turnover":7.2,"feesKRW":1747412,"avgEquityPct":76.5,"vol":10.6,"sharpe":1.01,"worst3y":12.8,"worst5y":28.9,"endDrawdownPct":-15.8,"liquidationTax":190207252,"realizedTax":18686917,"isaMaturityTaxGeneral":114917873},"y2017":{"years":9.17,"observations":111,"contributed":361967250,"value":698146471,"twr":12.48,"xirrPreIsaTax":13.33,"xirrAfterTax":12.65,"mddPrecise":-22.82,"mddPct":-22.8,"mddPeak":"2026-06-18","mddTrough":"2026-11-20","mddRecovered":false,"mddRecoveryMonths":null,"preIsaTaxTakeHome":674861125,"postIsaTaxTakeHomeGeneral":653294408,"postIsaTaxGeneralMultiple":1.805,"turnover":20.2,"feesKRW":632081,"avgEquityPct":74.2,"vol":12.2,"sharpe":1.01,"worst3y":22.8,"worst5y":47.5,"endDrawdownPct":-19.8,"liquidationTax":23285347,"realizedTax":0,"isaMaturityTaxGeneral":21566717}}},{"key":"dual-k75","label":"① Dual-K75","short":"① Dual-K75","kind":"operating","badge":"운영","defaultOn":true,"color":"#2563eb","rule":"운영 수익 우선형 — 미국 직투·미국 ISA A_B5 · 한국 ISA K75_Core45(C6 ON · 주식 75% 상한 · 코어 45% 사수 · ±1%p)","summary":{"full":{"years":22.08,"observations":266,"contributed":685904800,"value":2969902989,"twr":11.03,"xirrPreIsaTax":12.09,"xirrAfterTax":11.75,"mddPrecise":-22.86,"mddPct":-22.9,"mddPeak":"2020-02-21","mddTrough":"2020-03-23","mddRecovered":true,"mddRecoveryMonths":4.9,"preIsaTaxTakeHome":2741824365,"postIsaTaxTakeHomeGeneral":2627074337,"postIsaTaxGeneralMultiple":3.83,"turnover":12.2,"feesKRW":2721805,"avgEquityPct":80.8,"vol":10.9,"sharpe":1,"worst3y":10.1,"worst5y":26.2,"endDrawdownPct":-16,"liquidationTax":228078624,"realizedTax":9165763,"isaMaturityTaxGeneral":114750028},"y2017":{"years":9.17,"observations":111,"contributed":361967250,"value":708836358,"twr":12.74,"xirrPreIsaTax":13.58,"xirrAfterTax":12.91,"mddPrecise":-23.2,"mddPct":-23.2,"mddPeak":"2026-06-18","mddTrough":"2026-11-20","mddRecovered":false,"mddRecoveryMonths":null,"preIsaTaxTakeHome":682826246,"postIsaTaxTakeHomeGeneral":661427374,"postIsaTaxGeneralMultiple":1.827,"turnover":61.2,"feesKRW":1711884,"avgEquityPct":78.1,"vol":12.4,"sharpe":1.01,"worst3y":22.6,"worst5y":48.3,"endDrawdownPct":-19.9,"liquidationTax":26010113,"realizedTax":0,"isaMaturityTaxGeneral":21398872}}},{"key":"l0","label":"L0 (오리지널 4계절)","short":"L0","kind":"reference","badge":"참고 · 미통과","defaultOn":false,"color":"#8a8f86","rule":"3계좌 모두 L0(오리지널 4계절 · C6 ON · ±1%p) — 역사적 벤치마크 참고용(실전 폐기)","summary":{"full":{"years":22.08,"observations":266,"contributed":685904800,"value":2566405419,"twr":10.23,"xirrPreIsaTax":11.43,"xirrAfterTax":11.09,"mddPrecise":-21.35,"mddPct":-21.3,"mddPeak":"2026-06-04","mddTrough":"2026-11-20","mddRecovered":false,"mddRecoveryMonths":null,"preIsaTaxTakeHome":2520758216,"postIsaTaxTakeHomeGeneral":2413838593,"postIsaTaxGeneralMultiple":3.519,"turnover":228.5,"feesKRW":57421585,"avgEquityPct":79.1,"vol":11.1,"sharpe":0.92,"worst3y":9.1,"worst5y":30.9,"endDrawdownPct":-17.2,"liquidationTax":45647203,"realizedTax":159881393,"isaMaturityTaxGeneral":106919623},"y2017":{"years":9.17,"observations":111,"contributed":361967250,"value":690357136,"twr":11.97,"xirrPreIsaTax":13.54,"xirrAfterTax":12.84,"mddPrecise":-25.96,"mddPct":-26,"mddPeak":"2026-06-18","mddTrough":"2026-11-20","mddRecovered":false,"mddRecoveryMonths":null,"preIsaTaxTakeHome":681486381,"postIsaTaxTakeHomeGeneral":659188210,"postIsaTaxGeneralMultiple":1.821,"turnover":254.7,"feesKRW":8584437,"avgEquityPct":80.5,"vol":13.2,"sharpe":0.89,"worst3y":17.2,"worst5y":36.7,"endDrawdownPct":-22.3,"liquidationTax":8870755,"realizedTax":17558203,"isaMaturityTaxGeneral":22298171}}},{"key":"all-weather","label":"올웨더 (원자재 미포함 프록시)","short":"올웨더","kind":"benchmark","badge":"벤치마크 · 프록시","defaultOn":true,"color":"#d97706","rule":"주식 30% · 장기국채(TLT) 40% · 중기국채(IEF) 15% · 금(GLD) 15% — 원자재 7.5%는 데이터에 없어 금에 합산한 프록시 · ±5%p 밴드","proxy":"원자재(DBC·GSG 등) 가격 시계열이 데이터에 없어 원자재 7.5%를 금(GLD·0064K0)에 합산(금 15%) — 원자재 미포함 프록시","summary":{"full":{"years":22.08,"observations":266,"contributed":685904800,"value":1526170690,"twr":7.68,"xirrPreIsaTax":7.05,"xirrAfterTax":6.82,"mddPrecise":-17.34,"mddPct":-17.3,"mddPeak":"2021-11-09","mddTrough":"2023-01-02","mddRecovered":true,"mddRecoveryMonths":30.1,"preIsaTaxTakeHome":1471304069,"postIsaTaxTakeHomeGeneral":1432117630,"postIsaTaxGeneralMultiple":2.088,"turnover":12.3,"feesKRW":2202504,"avgEquityPct":31.4,"vol":9.4,"sharpe":0.81,"worst3y":-4.6,"worst5y":21.4,"endDrawdownPct":-14.2,"liquidationTax":54866621,"realizedTax":35454267,"isaMaturityTaxGeneral":39186439},"y2017":{"years":9.17,"observations":111,"contributed":361967250,"value":484538811,"twr":7.07,"xirrPreIsaTax":5.98,"xirrAfterTax":5.67,"mddPrecise":-17.99,"mddPct":-18,"mddPeak":"2021-11-09","mddTrough":"2022-12-28","mddRecovered":true,"mddRecoveryMonths":30.8,"preIsaTaxTakeHome":476667993,"postIsaTaxTakeHomeGeneral":469749498,"postIsaTaxGeneralMultiple":1.298,"turnover":19.5,"feesKRW":538325,"avgEquityPct":30.8,"vol":8.9,"sharpe":0.78,"worst3y":-5.7,"worst5y":19.5,"endDrawdownPct":-13.4,"liquidationTax":7870819,"realizedTax":1179688,"isaMaturityTaxGeneral":6918495}}},{"key":"sixty-forty","label":"60/40","short":"60/40","kind":"benchmark","badge":"벤치마크","defaultOn":false,"color":"#7c3aed","rule":"주식(S&P 500) 60% · 중기 미국국채(IEF) 40% · ±5%p 밴드","proxy":"S&P 500 = VOO/VTI·379800, 중기 미국국채 = IEF·0091C0","summary":{"full":{"years":22.08,"observations":266,"contributed":685904800,"value":2036770912,"twr":8.74,"xirrPreIsaTax":9.24,"xirrAfterTax":8.96,"mddPrecise":-16.15,"mddPct":-16.1,"mddPeak":"2026-06-30","mddTrough":"2026-12-15","mddRecovered":false,"mddRecoveryMonths":null,"preIsaTaxTakeHome":1916521221,"postIsaTaxTakeHomeGeneral":1852081834,"postIsaTaxGeneralMultiple":2.7,"turnover":8.9,"feesKRW":1819360,"avgEquityPct":61.8,"vol":8.8,"sharpe":0.98,"worst3y":11.4,"worst5y":24.3,"endDrawdownPct":-12.7,"liquidationTax":120249691,"realizedTax":25207985,"isaMaturityTaxGeneral":64439387},"y2017":{"years":9.17,"observations":111,"contributed":361967250,"value":580877090,"twr":10.33,"xirrPreIsaTax":9.56,"xirrAfterTax":9.07,"mddPrecise":-15.73,"mddPct":-15.7,"mddPeak":"2020-02-21","mddTrough":"2020-03-23","mddRecovered":true,"mddRecoveryMonths":3.2,"preIsaTaxTakeHome":564021477,"postIsaTaxTakeHomeGeneral":551205072,"postIsaTaxGeneralMultiple":1.523,"turnover":15.7,"feesKRW":489656,"avgEquityPct":60.6,"vol":9.7,"sharpe":1.05,"worst3y":18.9,"worst5y":44,"endDrawdownPct":-12.1,"liquidationTax":16855612,"realizedTax":92896,"isaMaturityTaxGeneral":12816405}}},{"key":"sp500","label":"S&P 500 100%","short":"S&P 500 100%","kind":"benchmark","badge":"벤치마크","defaultOn":true,"color":"#c0392b","rule":"원화 환산 S&P 500 100% (미국 직투 VOO/VTI · ISA 두 계좌 379800 KODEX 미국S&P500) · 매월 신규 적립만","proxy":"S&P 500 = VOO/VTI·379800(KODEX 미국S&P500, 원화 환산)","summary":{"full":{"years":22.08,"observations":266,"contributed":685904800,"value":3526632650,"twr":11.73,"xirrPreIsaTax":13.34,"xirrAfterTax":13,"mddPrecise":-30.16,"mddPct":-30.2,"mddPeak":"2020-02-19","mddTrough":"2020-03-23","mddRecovered":true,"mddRecoveryMonths":5.7,"preIsaTaxTakeHome":3225694361,"postIsaTaxTakeHomeGeneral":3084919695,"postIsaTaxGeneralMultiple":4.498,"turnover":3.3,"feesKRW":950156,"avgEquityPct":100,"vol":13.2,"sharpe":0.88,"worst3y":-7,"worst5y":11.1,"endDrawdownPct":-15.4,"liquidationTax":300938289,"realizedTax":0,"isaMaturityTaxGeneral":140774666},"y2017":{"years":9.17,"observations":111,"contributed":361967250,"value":779742006,"twr":15.89,"xirrPreIsaTax":15.47,"xirrAfterTax":14.74,"mddPrecise":-30.2,"mddPct":-30.2,"mddPeak":"2020-02-19","mddTrough":"2020-03-23","mddRecovered":true,"mddRecoveryMonths":5.7,"preIsaTaxTakeHome":747549676,"postIsaTaxTakeHomeGeneral":721913142,"postIsaTaxGeneralMultiple":1.994,"turnover":12.1,"feesKRW":471759,"avgEquityPct":99.9,"vol":15,"sharpe":1.04,"worst3y":34.5,"worst5y":79.3,"endDrawdownPct":-15.4,"liquidationTax":32192330,"realizedTax":0,"isaMaturityTaxGeneral":25636534}}}],"series":{"dates":{"full":["2004-11-30","2004-12-31","2005-01-31","2005-02-28","2005-03-31","2005-04-29","2005-05-31","2005-06-30","2005-07-29","2005-08-31","2005-09-30","2005-10-31","2005-11-30","2005-12-30","2006-01-31","2006-02-28","2006-03-31","2006-04-28","2006-05-31","2006-06-30","2006-07-31","2006-08-31","2006-09-29","2006-10-31","2006-11-30","2006-12-29","2007-01-31","2007-02-28","2007-03-30","2007-04-30","2007-05-31","2007-06-29","2007-07-31","2007-08-31","2007-09-28","2007-10-31","2007-11-30","2007-12-31","2008-01-31","2008-02-29","2008-03-31","2008-04-30","2008-05-30","2008-06-30","2008-07-31","2008-08-29","2008-09-30","2008-10-31","2008-11-28","2008-12-31","2009-01-30","2009-02-27","2009-03-31","2009-04-30","2009-05-29","2009-06-30","2009-07-31","2009-08-31","2009-09-30","2009-10-30","2009-11-30","2009-12-31","2010-01-29","2010-02-26","2010-03-31","2010-04-30","2010-05-28","2010-06-30","2010-07-30","2010-08-31","2010-09-30","2010-10-29","2010-11-30","2010-12-31","2011-01-31","2011-02-28","2011-03-31","2011-04-29","2011-05-31","2011-06-30","2011-07-29","2011-08-31","2011-09-30","2011-10-31","2011-11-30","2011-12-30","2012-01-31","2012-02-29","2012-03-30","2012-04-30","2012-05-31","2012-06-29","2012-07-31","2012-08-31","2012-09-28","2012-10-31","2012-11-30","2012-12-31","2013-01-31","2013-02-28","2013-03-28","2013-04-30","2013-05-31","2013-06-28","2013-07-31","2013-08-30","2013-09-30","2013-10-31","2013-11-29","2013-12-31","2014-01-31","2014-02-28","2014-03-31","2014-04-30","2014-05-30","2014-06-30","2014-07-31","2014-08-29","2014-09-30","2014-10-31","2014-11-28","2014-12-31","2015-01-30","2015-02-27","2015-03-31","2015-04-30","2015-05-29","2015-06-30","2015-07-31","2015-08-31","2015-09-30","2015-10-30","2015-11-30","2015-12-31","2016-01-29","2016-02-29","2016-03-31","2016-04-29","2016-05-31","2016-06-30","2016-07-29","2016-08-31","2016-09-30","2016-10-31","2016-11-30","2016-12-30","2017-01-31","2017-02-28","2017-03-31","2017-04-28","2017-05-31","2017-06-30","2017-07-31","2017-08-31","2017-09-29","2017-10-31","2017-11-30","2017-12-29","2018-01-31","2018-02-28","2018-03-30","2018-04-30","2018-05-31","2018-06-29","2018-07-31","2018-08-31","2018-09-28","2018-10-31","2018-11-30","2018-12-31","2019-01-31","2019-02-28","2019-03-29","2019-04-30","2019-05-31","2019-06-28","2019-07-31","2019-08-30","2019-09-30","2019-10-31","2019-11-29","2019-12-31","2020-01-31","2020-02-28","2020-03-31","2020-04-30","2020-05-29","2020-06-30","2020-07-31","2020-08-31","2020-09-30","2020-10-30","2020-11-30","2020-12-31","2021-01-29","2021-02-26","2021-03-31","2021-04-30","2021-05-31","2021-06-30","2021-07-30","2021-08-31","2021-09-30","2021-10-29","2021-11-30","2021-12-31","2022-01-31","2022-02-28","2022-03-31","2022-04-29","2022-05-31","2022-06-30","2022-07-29","2022-08-31","2022-09-30","2022-10-31","2022-11-30","2022-12-30","2023-01-31","2023-02-28","2023-03-31","2023-04-28","2023-05-31","2023-06-30","2023-07-31","2023-08-31","2023-09-29","2023-10-31","2023-11-30","2023-12-29","2024-01-31","2024-02-29","2024-03-29","2024-04-30","2024-05-31","2024-06-28","2024-07-31","2024-08-30","2024-09-30","2024-10-31","2024-11-29","2024-12-31","2025-01-31","2025-02-28","2025-03-31","2025-04-30","2025-05-30","2025-06-30","2025-07-31","2025-08-29","2025-09-30","2025-10-31","2025-11-28","2025-12-31","2026-01-30","2026-02-27","2026-03-31","2026-04-30","2026-05-29","2026-06-30","2026-07-31","2026-08-31","2026-09-30","2026-10-30","2026-11-30","2026-12-18"],"y2017":["2017-10-31","2017-11-30","2017-12-29","2018-01-31","2018-02-28","2018-03-30","2018-04-30","2018-05-31","2018-06-29","2018-07-31","2018-08-31","2018-09-28","2018-10-31","2018-11-30","2018-12-31","2019-01-31","2019-02-28","2019-03-29","2019-04-30","2019-05-31","2019-06-28","2019-07-31","2019-08-30","2019-09-30","2019-10-31","2019-11-29","2019-12-31","2020-01-31","2020-02-28","2020-03-31","2020-04-30","2020-05-29","2020-06-30","2020-07-31","2020-08-31","2020-09-30","2020-10-30","2020-11-30","2020-12-31","2021-01-29","2021-02-26","2021-03-31","2021-04-30","2021-05-31","2021-06-30","2021-07-30","2021-08-31","2021-09-30","2021-10-29","2021-11-30","2021-12-31","2022-01-31","2022-02-28","2022-03-31","2022-04-29","2022-05-31","2022-06-30","2022-07-29","2022-08-31","2022-09-30","2022-10-31","2022-11-30","2022-12-30","2023-01-31","2023-02-28","2023-03-31","2023-04-28","2023-05-31","2023-06-30","2023-07-31","2023-08-31","2023-09-29","2023-10-31","2023-11-30","2023-12-29","2024-01-31","2024-02-29","2024-03-29","2024-04-30","2024-05-31","2024-06-28","2024-07-31","2024-08-30","2024-09-30","2024-10-31","2024-11-29","2024-12-31","2025-01-31","2025-02-28","2025-03-31","2025-04-30","2025-05-30","2025-06-30","2025-07-31","2025-08-29","2025-09-30","2025-10-31","2025-11-28","2025-12-31","2026-01-30","2026-02-27","2026-03-31","2026-04-30","2026-05-29","2026-06-30","2026-07-31","2026-08-31","2026-09-30","2026-10-30","2026-11-30","2026-12-18"]},"contributed":{"full":[0.02,0.04,0.06,0.08,0.1,0.12,0.14,0.16,0.18,0.2,0.22,0.24,0.26,0.28,0.3,0.32,0.34,0.36,0.38,0.4,0.42,0.44,0.46,0.48,0.5,0.52,0.54,0.55,0.57,0.59,0.61,0.63,0.65,0.67,0.69,0.71,0.73,0.75,0.77,0.79,0.81,0.82,0.84,0.87,0.89,0.91,0.93,0.95,0.97,1,1.02,1.04,1.07,1.09,1.12,1.14,1.16,1.18,1.21,1.23,1.25,1.27,1.29,1.31,1.33,1.36,1.38,1.4,1.42,1.44,1.46,1.49,1.51,1.53,1.55,1.57,1.59,1.61,1.63,1.66,1.68,1.7,1.72,1.74,1.76,1.78,1.8,1.82,1.85,1.87,1.89,1.91,1.93,1.95,1.97,1.99,2.02,2.04,2.06,2.08,2.1,2.12,2.14,2.16,2.18,2.2,2.23,2.25,2.27,2.29,2.31,2.33,2.35,2.37,2.39,2.41,2.43,2.45,2.47,2.49,2.51,2.53,2.55,2.57,2.6,2.62,2.64,2.66,2.68,2.7,2.72,2.74,2.77,2.79,2.81,2.83,2.85,2.88,2.9,2.92,2.94,2.96,2.98,3,3.02,3.05,3.07,3.09,3.11,3.13,3.15,3.18,3.2,3.22,3.24,3.27,3.3,3.33,3.36,3.39,3.42,3.46,3.49,3.52,3.55,3.58,3.61,3.64,3.67,3.7,3.74,3.77,3.8,3.83,3.86,3.89,3.92,3.96,3.99,4.02,4.05,4.08,4.12,4.15,4.18,4.21,4.24,4.28,4.31,4.34,4.37,4.4,4.43,4.47,4.5,4.53,4.56,4.59,4.62,4.65,4.68,4.72,4.75,4.78,4.81,4.84,4.87,4.91,4.94,4.97,5,5.04,5.07,5.1,5.14,5.17,5.2,5.24,5.27,5.3,5.33,5.37,5.4,5.43,5.47,5.5,5.53,5.57,5.6,5.63,5.67,5.7,5.73,5.77,5.8,5.83,5.87,5.9,5.94,5.97,6,6.04,6.07,6.11,6.14,6.17,6.21,6.24,6.28,6.31,6.34,6.38,6.41,6.45,6.48,6.52,6.55,6.59,6.62,6.66,6.69,6.73,6.76,6.79,6.83,6.86],"y2017":[0.03,0.06,0.09,0.12,0.15,0.19,0.22,0.25,0.28,0.31,0.34,0.37,0.4,0.43,0.46,0.5,0.53,0.56,0.59,0.62,0.65,0.68,0.72,0.75,0.78,0.81,0.84,0.88,0.91,0.94,0.97,1,1.04,1.07,1.1,1.13,1.16,1.2,1.23,1.26,1.29,1.32,1.35,1.38,1.41,1.44,1.48,1.51,1.54,1.57,1.6,1.63,1.67,1.7,1.73,1.76,1.8,1.83,1.86,1.9,1.93,1.96,2,2.03,2.06,2.1,2.13,2.16,2.19,2.23,2.26,2.29,2.33,2.36,2.39,2.43,2.46,2.49,2.53,2.56,2.59,2.63,2.66,2.7,2.73,2.76,2.8,2.83,2.87,2.9,2.94,2.97,3,3.04,3.07,3.1,3.14,3.17,3.21,3.24,3.28,3.31,3.35,3.38,3.42,3.45,3.49,3.52,3.55,3.59,3.62]},"strategies":{"allstatic-def10-k75":{"full":{"value":[0.02,0.04,0.06,0.08,0.1,0.12,0.14,0.17,0.19,0.21,0.23,0.25,0.27,0.29,0.3,0.32,0.35,0.36,0.37,0.39,0.42,0.45,0.47,0.5,0.53,0.55,0.58,0.6,0.62,0.64,0.69,0.7,0.71,0.75,0.77,0.79,0.81,0.83,0.84,0.84,0.9,0.95,1.01,0.98,0.97,1.07,1.11,1.06,1.2,1.07,1.14,1.19,1.16,1.16,1.22,1.25,1.31,1.4,1.37,1.4,1.47,1.49,1.48,1.55,1.59,1.61,1.68,1.68,1.72,1.72,1.77,1.84,1.9,1.95,1.97,2.07,2.04,2.08,2.1,2.08,2.05,2.06,2.18,2.23,2.32,2.38,2.44,2.52,2.63,2.63,2.65,2.7,2.69,2.78,2.81,2.73,2.75,2.67,2.9,2.94,3.13,3.16,3.28,3.29,3.39,3.3,3.29,3.38,3.47,3.52,3.55,3.68,3.69,3.63,3.67,3.73,3.78,3.86,3.97,4.07,4.37,4.37,4.38,4.54,4.54,4.45,4.65,4.62,4.95,4.79,4.74,4.88,4.94,4.99,5,5.22,5.06,5.08,5.37,5.32,5.37,5.32,5.29,5.42,5.6,5.88,5.84,5.89,5.83,5.99,6.03,6.21,6.19,6.29,6.49,6.5,6.45,6.48,6.8,6.67,6.48,6.55,6.76,7.05,7.21,7.45,7.48,7.28,7.31,6.91,7.31,7.55,7.84,8.28,8.13,8.42,8.75,8.94,9.01,8.96,9.29,9.4,9.75,9.41,8.71,9.54,10.11,10,10.51,11.03,10.56,10.08,10.66,10.91,11.06,11.25,11.72,12.05,12.3,12.64,13.08,13.56,13.3,13.88,14.1,14.69,14.22,13.88,14.47,14.08,13.75,13.33,14.38,14.36,14.07,14.84,14.68,13.44,13.89,14.47,14.82,15.49,15.37,16.12,16.02,16.33,15.9,15.71,16.28,16.86,17.62,18.42,19.24,19.12,19.73,20.45,20.49,20.46,20.65,21.4,22.53,23.07,23.38,23.47,23.11,22.47,22.61,23.21,24.28,24.66,25.99,27.11,28.01,27.77,28.61,29.36,28.76,30.58,32.61,33.49,30.54,30.27,29.72,29.18,28.35,28.38],"uv":[0.978643,0.957324,0.953143,0.943894,0.939027,0.918367,0.956249,0.974399,0.990474,0.984282,1.002798,0.99493,1.007196,0.992969,0.96499,0.974033,0.994354,0.968031,0.953918,0.958273,0.967174,0.996644,1.004048,1.019479,1.034249,1.038228,1.060872,1.056036,1.06795,1.059891,1.122171,1.09925,1.089028,1.11145,1.120022,1.125469,1.124894,1.127987,1.110182,1.087942,1.137494,1.176491,1.220135,1.162832,1.127725,1.220122,1.243423,1.163731,1.281069,1.126241,1.16617,1.19693,1.146087,1.119632,1.156775,1.164891,1.19538,1.253964,1.206978,1.216311,1.261856,1.257558,1.235317,1.269819,1.283316,1.287584,1.323388,1.30364,1.318994,1.306782,1.325492,1.358578,1.391257,1.41006,1.410985,1.464719,1.431676,1.439867,1.440704,1.412065,1.381054,1.375943,1.438175,1.454666,1.500912,1.523877,1.5486,1.588155,1.642694,1.629005,1.627805,1.647259,1.62851,1.667881,1.6765,1.614472,1.611477,1.552146,1.677685,1.688845,1.781431,1.789497,1.844282,1.838363,1.878867,1.821832,1.800354,1.839934,1.875742,1.891889,1.899293,1.956705,1.950604,1.908681,1.917386,1.940125,1.953894,1.98568,2.030349,2.072748,2.214067,2.206099,2.197478,2.270029,2.256057,2.201262,2.289101,2.267287,2.414028,2.326512,2.29372,2.348417,2.369011,2.383912,2.376281,2.470234,2.385734,2.382733,2.511029,2.474883,2.489205,2.458057,2.430943,2.481024,2.556222,2.670965,2.64465,2.657674,2.621543,2.680775,2.690923,2.759984,2.743204,2.778448,2.85606,2.849344,2.811154,2.810737,2.93834,2.866446,2.771883,2.79026,2.864936,2.97515,3.030868,3.11571,3.115658,3.018674,3.020938,2.842983,2.994487,3.080096,3.181788,3.350897,3.275665,3.379835,3.499123,3.563415,3.575364,3.543358,3.663911,3.692079,3.81881,3.672204,3.386938,3.69582,3.905464,3.850283,4.034177,4.220659,4.029046,3.832643,4.041822,4.123458,4.168517,4.229576,4.394337,4.503715,4.588622,4.700727,4.851693,5.020598,4.913406,5.112763,5.184376,5.388362,5.204908,5.069599,5.271173,5.117258,4.987091,4.822445,5.188868,5.169946,5.056185,5.319502,5.250139,4.793279,4.941914,5.135949,5.248806,5.474753,5.422163,5.674737,5.626238,5.724583,5.562263,5.482685,5.671808,5.862096,6.111813,6.37851,6.650319,6.598037,6.796689,7.03139,7.034242,7.011183,7.065696,7.309554,7.683643,7.855393,7.948359,7.967376,7.83617,7.606351,7.642151,7.8324,8.181674,8.300738,8.735646,9.099902,9.390317,9.298268,9.567311,9.804756,9.595804,10.188929,10.852087,11.134386,10.141028,10.040975,9.848889,9.657193,9.373946,9.372368],"mdd":[-3.6,-5.1,-6.4,-7.5,-8,-9.8,-9.4,-6,-3.5,-3.9,-2.3,-6.2,-3.2,-3.7,-6.8,-7.3,-7.3,-7.1,-7.5,-9.5,-10.8,-8.7,-6.6,-6.3,-1.8,-3.2,-1.4,-3.5,-6.2,-4.4,-3.8,-3.1,-4.6,-4.9,-2.3,-2.9,-5.2,-2.9,-6.2,-5.6,-5.7,-4.6,-3.8,-8.1,-13.3,-11.5,-7.2,-14.6,-13.7,-14.5,-14.1,-11.3,-14.3,-14.9,-15,-12.5,-13.3,-8.7,-9.4,-8.6,-7.8,-4.8,-6.8,-7.8,-4,-3.7,-4.3,-4.7,-5.7,-5.3,-3.8,-4.5,-2.6,-2.8,-3.8,-2.1,-2.9,-3.5,-3.6,-5.4,-5.7,-10.5,-8.1,-4.4,-4.6,-2.2,-1.7,-0.8,-3.3,-2.3,-3.1,-2.5,-2.4,-2.4,-2,-5.5,-9.6,-9.1,-8.4,-4.5,-3,-5.3,-5,-4,-2.6,-3.9,-5,-6.1,-4.3,-3.3,-1.4,-2.3,-1.3,-5.2,-4.5,-2.7,-1.8,-2.7,-1.5,-4.9,-2.2,-5.1,-4.4,-2.4,-3.8,-5.1,-5.1,-2.3,-1.5,-7.5,-7,-6.9,-4.9,-3.7,-5.7,-6.7,-4.4,-4.8,-4,-4.9,-1.7,-3.9,-5.5,-3.9,-3.2,-1.9,-3.3,-4.5,-4.4,-3.5,-2.6,-0.8,-1.8,-2.1,-0.6,-1.1,-3.2,-2.3,-2,-6,-7.1,-8.2,-5.8,-3,-1.7,-1.3,-1.3,-5.8,-6.7,-13.2,-10.9,-4.9,-2.5,-1.2,-2.8,-3.6,-1.3,-1.6,-1,-1.9,-1.2,-1.3,-1.4,-7.9,-21.3,-16.5,-9,-5.3,-2.9,-1.1,-8.5,-10.8,-9.5,-6.3,-4.9,-3.1,-2.9,-1.2,-2.2,-1.4,-1.4,-1.3,-2.8,-2.9,-2.7,-4,-7.6,-9.2,-7.6,-5.6,-10.5,-13.2,-10.3,-5.3,-7.4,-8,-7.4,-12.3,-12.2,-9.1,-7.7,-2.9,-2.8,-1.7,-3,-2.5,-3,-5.4,-4.2,-1.8,-1.8,-1.5,-1.2,-2.4,-2.1,-0.8,-3.8,-7.1,-5.7,-2.2,-2.3,-2.9,-2.5,-3.7,-6.5,-11.1,-8.6,-6.2,-2.8,-1.4,-1,-2,-3.2,-3.7,-3,-2.3,-4.4,-2.1,-1.6,-4.3,-10,-9.8,-12.2,-14,-19.4,-19.7]},"y2017":{"value":[0.03,0.06,0.09,0.13,0.15,0.18,0.21,0.25,0.28,0.32,0.36,0.39,0.4,0.43,0.44,0.5,0.54,0.58,0.64,0.65,0.71,0.75,0.79,0.83,0.86,0.91,0.96,1.01,1,0.95,1.07,1.16,1.19,1.28,1.36,1.35,1.32,1.45,1.54,1.59,1.64,1.73,1.8,1.86,1.93,1.99,2.07,2.05,2.13,2.16,2.29,2.23,2.23,2.33,2.31,2.29,2.21,2.39,2.42,2.36,2.51,2.54,2.38,2.5,2.61,2.69,2.82,2.84,2.97,2.99,3.06,3.02,2.99,3.15,3.3,3.4,3.58,3.77,3.77,3.89,4.06,4.11,4.1,4.14,4.29,4.47,4.58,4.69,4.74,4.71,4.65,4.74,4.97,5.21,5.29,5.62,6,6.17,6.22,6.66,7.08,6.73,7.41,8.2,8.37,7.55,7.56,7.49,7.18,6.98,6.98],"uv":[1.000151,0.988687,0.989704,1.027398,0.997937,0.977105,0.988733,0.998032,1.016005,1.02685,1.047258,1.048153,0.996859,1.003739,0.95869,1.012857,1.032937,1.052636,1.099507,1.065754,1.10009,1.117844,1.126373,1.140687,1.136232,1.163823,1.186855,1.207394,1.159889,1.067999,1.16022,1.219345,1.213704,1.272642,1.322303,1.280646,1.22842,1.311426,1.364,1.383891,1.401727,1.447076,1.478846,1.5043,1.535082,1.559055,1.594482,1.557269,1.590518,1.593291,1.660348,1.594794,1.570372,1.619178,1.580992,1.548906,1.476682,1.570237,1.565547,1.508806,1.578894,1.580779,1.459775,1.515255,1.557347,1.588844,1.643752,1.637686,1.693808,1.686322,1.70511,1.662825,1.627158,1.695103,1.757377,1.797582,1.874005,1.952787,1.937619,1.977575,2.048058,2.054655,2.037114,2.040212,2.093044,2.166157,2.202263,2.237157,2.245813,2.21554,2.170161,2.196017,2.28591,2.383987,2.404924,2.535896,2.693477,2.751595,2.761092,2.937824,3.109081,2.938855,3.220355,3.543844,3.605626,3.237051,3.228913,3.183085,3.037106,2.938057,2.925902],"mdd":[-0.5,-1.6,-1.6,-1.1,-5.3,-6.2,-6.6,-4.7,-3.2,-2.6,-0.9,-0.6,-6.6,-6.6,-11.5,-10.2,-3.8,-2.4,-0.7,-3.1,-3.4,-1,-2.1,-0.6,-1.7,-0.8,-0.7,-1.5,-7.4,-21.8,-16.4,-8.6,-4.2,-2.7,-1.3,-6.8,-8.6,-7.3,-1.4,-3.3,-2.3,-2.2,-1.1,-1.7,-0.8,-1.1,-0.9,-2.5,-2.9,-2.9,-3.4,-7.3,-7.7,-6.7,-5.3,-9.4,-12.8,-11,-6.1,-9.5,-9.8,-8.1,-12.4,-12.6,-8.6,-8.5,-4,-3.5,-2.1,-2.8,-2,-2.7,-5.3,-3.9,-1.1,-1.4,-0.9,-0.8,-2.4,-1.6,-0.8,-3.8,-7.9,-6.2,-3.4,-2.2,-2.1,-1.7,-2.9,-5.3,-9.8,-7,-3.7,-0.5,-1.7,-0.9,-1.2,-3,-2.4,-1.4,-1.4,-5.9,-4.5,-3,-5.2,-14.7,-11.8,-13.6,-17.8,-22.8,-22.7]}},"dual-k75":{"full":{"value":[0.02,0.04,0.06,0.08,0.1,0.12,0.14,0.16,0.19,0.21,0.23,0.25,0.27,0.29,0.3,0.32,0.35,0.36,0.37,0.39,0.42,0.45,0.47,0.5,0.53,0.55,0.58,0.6,0.62,0.64,0.7,0.7,0.71,0.75,0.77,0.8,0.81,0.83,0.83,0.84,0.89,0.95,1,0.97,0.96,1.06,1.1,1.04,1.16,1.04,1.1,1.14,1.13,1.13,1.19,1.23,1.28,1.37,1.34,1.37,1.45,1.47,1.46,1.53,1.57,1.6,1.65,1.64,1.69,1.69,1.75,1.81,1.88,1.93,1.96,2.06,2.03,2.07,2.09,2.06,2.03,2.03,2.14,2.2,2.29,2.35,2.41,2.5,2.62,2.61,2.62,2.68,2.67,2.76,2.8,2.72,2.73,2.65,2.9,2.94,3.13,3.17,3.3,3.31,3.41,3.32,3.31,3.41,3.5,3.56,3.59,3.72,3.73,3.68,3.72,3.78,3.83,3.92,4.03,4.14,4.45,4.45,4.44,4.62,4.61,4.52,4.73,4.7,5.04,4.86,4.81,4.96,5.03,5.08,5.07,5.28,5.14,5.15,5.46,5.4,5.46,5.41,5.38,5.51,5.72,6,5.97,6.03,5.97,6.12,6.17,6.36,6.34,6.44,6.65,6.68,6.63,6.66,7.01,6.86,6.66,6.73,6.95,7.26,7.44,7.69,7.73,7.49,7.53,7.08,7.51,7.77,8.06,8.54,8.35,8.66,9.01,9.18,9.26,9.21,9.58,9.69,10.05,9.65,8.87,9.76,10.37,10.26,10.8,11.37,10.87,10.36,11.01,11.28,11.43,11.66,12.18,12.53,12.79,13.15,13.61,14.13,13.85,14.48,14.71,15.35,14.84,14.46,15.1,14.66,14.32,13.83,14.97,14.94,14.61,15.46,15.3,13.97,14.44,15.04,15.4,16.1,15.99,16.82,16.73,17.05,16.58,16.36,17,17.62,18.42,19.3,20.16,20.02,20.68,21.45,21.48,21.45,21.66,22.44,23.69,24.24,24.56,24.63,24.18,23.47,23.67,24.33,25.48,25.88,27.28,28.46,29.4,29.13,29.95,30.61,30.11,32.06,34.23,35.11,32.02,31.78,31.21,30.58,29.67,29.7],"uv":[0.978455,0.95841,0.953221,0.944716,0.939247,0.91707,0.956354,0.973869,0.992482,0.984992,1.003586,0.995005,1.008473,0.993228,0.965424,0.974967,0.995855,0.968894,0.953512,0.958323,0.966601,0.996946,1.005783,1.022476,1.037084,1.042255,1.065675,1.058888,1.071445,1.065203,1.130198,1.106439,1.093329,1.115716,1.124983,1.130133,1.126338,1.127887,1.104266,1.079237,1.128353,1.170781,1.215695,1.15256,1.117549,1.210762,1.2272,1.139741,1.244889,1.093238,1.126903,1.148911,1.104774,1.086321,1.124879,1.133794,1.16717,1.226209,1.181348,1.188852,1.234921,1.234589,1.20978,1.244963,1.26242,1.26616,1.294342,1.269946,1.289745,1.272794,1.296295,1.330606,1.362394,1.386016,1.389212,1.443685,1.41105,1.419353,1.418962,1.390114,1.355691,1.343432,1.400126,1.423408,1.467868,1.492298,1.517866,1.560864,1.618197,1.603219,1.59704,1.619294,1.601057,1.64093,1.650823,1.589001,1.586236,1.529178,1.657652,1.670191,1.764823,1.775241,1.833861,1.82981,1.873548,1.813947,1.795084,1.83809,1.877514,1.897144,1.900135,1.960521,1.955933,1.913985,1.9244,1.948052,1.961399,1.996061,2.041603,2.086714,2.23175,2.223222,2.207456,2.288971,2.273068,2.218994,2.30933,2.286255,2.438143,2.341572,2.305278,2.369461,2.392468,2.406389,2.389521,2.480422,2.403517,2.39933,2.532579,2.492396,2.510643,2.480664,2.452867,2.503086,2.588298,2.707685,2.682,2.699111,2.662605,2.723044,2.734881,2.80677,2.791333,2.82566,2.908986,2.905524,2.87079,2.870971,3.009214,2.932043,2.830886,2.851289,2.930084,3.044808,3.108259,3.199499,3.201382,3.092463,3.096472,2.897848,3.061595,3.154516,3.259835,3.4396,3.349316,3.462483,3.58696,3.644127,3.661249,3.630924,3.762318,3.794542,3.920787,3.752877,3.438557,3.76994,3.990892,3.936974,4.130029,4.336047,4.13414,3.9291,4.164135,4.251758,4.299139,4.370676,4.553472,4.672885,4.757798,4.880487,5.040407,5.221946,5.104186,5.326508,5.399222,5.620364,5.42155,5.271691,5.493667,5.321148,5.18625,4.999831,5.397576,5.374616,5.24341,5.536519,5.467607,4.980572,5.136282,5.33795,5.45318,5.691582,5.638943,5.920559,5.87534,5.976219,5.801647,5.71193,5.9227,6.127399,6.394955,6.688006,6.97493,6.912652,7.130389,7.384633,7.38097,7.360711,7.4204,7.674721,8.091059,8.267021,8.365048,8.376548,8.211782,7.959512,8.015836,8.227571,8.603366,8.729241,9.187314,9.573866,9.877007,9.774127,10.038434,10.248949,10.069166,10.708511,11.420688,11.704681,10.662058,10.572025,10.372378,10.152053,9.838504,9.836397],"mdd":[-3.7,-5.1,-6.4,-7.5,-8,-10,-9.6,-6,-3.5,-3.9,-2.3,-6.4,-3.2,-3.9,-6.9,-7.4,-7.2,-7.2,-7.7,-9.7,-11.2,-8.9,-6.7,-6.3,-2,-3.2,-1.4,-3.5,-6.4,-4.4,-3.7,-3.2,-4.9,-5.3,-2.8,-3.2,-5.7,-3.2,-7.2,-6.7,-6.9,-4.5,-3.9,-8.6,-14,-12.1,-7.4,-14.6,-14.2,-15.2,-15.2,-12.2,-16,-15.8,-15.6,-13,-13.9,-8.8,-9.4,-8.7,-7.8,-4.7,-6.6,-7.7,-3.8,-3.1,-4.5,-5.1,-6,-5.6,-4,-4.5,-2.7,-2.8,-3.6,-1.9,-3.2,-3.7,-3.7,-5.8,-6.1,-11.7,-9.2,-5.4,-5,-2.2,-1.7,-0.8,-3.3,-2.5,-3.5,-3,-2.5,-2.5,-2.1,-5.6,-9.8,-9.2,-8.3,-4.5,-3,-5.4,-4.8,-4.1,-2.5,-4.1,-5.1,-6.2,-4.1,-3.1,-1.6,-2.6,-1.4,-5.4,-4.5,-2.6,-1.9,-2.8,-1.6,-5.2,-2.1,-5.2,-4.6,-2.5,-3.9,-5.2,-5.1,-2.3,-1.5,-8,-7.4,-7.2,-5,-3.7,-6.2,-7.5,-4.3,-4.7,-3.8,-5.2,-1.6,-3.7,-5.4,-3.7,-3.2,-1.9,-3.3,-4.5,-4.5,-3.6,-2.8,-0.8,-1.8,-2.2,-0.6,-1.1,-3.1,-2.1,-1.8,-6.4,-7.4,-8.6,-6.1,-3.1,-1.7,-1.3,-1.2,-6.2,-7.1,-14.2,-11.8,-5.4,-2.9,-1.2,-3.1,-3.9,-1.4,-1.8,-0.9,-2.1,-1.1,-1.3,-1.5,-8.5,-22.9,-17.7,-9.8,-5.9,-3.4,-1.1,-8.8,-11.1,-9.8,-6.1,-4.8,-3.1,-2.9,-1.2,-2.3,-1.4,-1.6,-1.4,-2.9,-3,-2.8,-4.1,-7.9,-9.7,-8.1,-5.9,-11,-13.9,-10.8,-5.5,-7.8,-8.5,-7.7,-12.6,-12.5,-9.3,-8.1,-3.1,-3,-1.6,-3,-2.6,-3.1,-5.7,-4.4,-1.8,-1.9,-1.5,-1.2,-2.5,-2.1,-0.8,-4,-7.5,-5.9,-2.3,-2.4,-2.9,-2.7,-3.9,-6.9,-11.9,-9.1,-6.5,-3,-1.5,-1,-2.1,-3.4,-3.7,-3.1,-2.3,-4.7,-2.4,-1.6,-4.5,-10,-9.7,-12,-13.9,-19.7,-20.1]},"y2017":{"value":[0.03,0.06,0.09,0.13,0.15,0.18,0.21,0.25,0.28,0.32,0.36,0.39,0.4,0.43,0.44,0.5,0.54,0.58,0.64,0.65,0.71,0.75,0.79,0.83,0.86,0.91,0.96,1.01,1,0.95,1.07,1.15,1.18,1.27,1.36,1.35,1.32,1.45,1.54,1.6,1.65,1.74,1.82,1.87,1.95,2.01,2.09,2.07,2.15,2.19,2.32,2.25,2.25,2.36,2.33,2.31,2.23,2.41,2.43,2.37,2.53,2.57,2.4,2.52,2.62,2.7,2.83,2.85,3,3.02,3.09,3.04,3.01,3.17,3.33,3.45,3.64,3.83,3.83,3.95,4.13,4.17,4.17,4.21,4.36,4.56,4.67,4.78,4.83,4.78,4.71,4.81,5.05,5.31,5.4,5.73,6.13,6.31,6.35,6.77,7.14,6.83,7.51,8.33,8.51,7.68,7.7,7.64,7.3,7.09,7.09],"uv":[1.000773,0.989832,0.990843,1.029153,0.998499,0.97639,0.989223,0.999067,1.016508,1.030659,1.051751,1.053115,0.999543,1.006261,0.956428,1.013304,1.034911,1.054694,1.102576,1.065413,1.099367,1.116242,1.121774,1.135029,1.131823,1.160688,1.181975,1.201877,1.151315,1.062384,1.154755,1.213128,1.20994,1.267904,1.322307,1.279858,1.22699,1.315121,1.368816,1.389995,1.409444,1.459947,1.492152,1.515383,1.548067,1.574227,1.610622,1.571308,1.610754,1.612505,1.68214,1.614316,1.58664,1.640265,1.598346,1.565998,1.486603,1.585998,1.580572,1.520467,1.596228,1.598971,1.474945,1.526694,1.567141,1.595479,1.65314,1.648019,1.711024,1.704884,1.72452,1.681604,1.643709,1.716448,1.781835,1.82635,1.907705,1.98934,1.974123,2.017757,2.092919,2.095847,2.078488,2.083987,2.13751,2.221253,2.257326,2.290928,2.298351,2.260351,2.210332,2.242273,2.33963,2.443382,2.466297,2.603096,2.7683,2.830507,2.835862,3.006952,3.151921,3.003356,3.286301,3.625334,3.691181,3.314056,3.307778,3.26722,3.109254,3.005268,2.992175],"mdd":[-0.5,-1.6,-1.5,-1.1,-5.6,-6.5,-6.9,-4.9,-3.2,-2.8,-0.8,-0.6,-6.9,-7,-12.3,-10.9,-4.3,-2.7,-0.7,-3.4,-3.8,-1.1,-2.5,-0.7,-1.9,-0.8,-0.7,-1.5,-7.8,-22.5,-16.8,-8.8,-4.2,-2.7,-1.1,-7,-8.8,-7.5,-1.2,-3.4,-2.3,-2.3,-1.1,-1.8,-0.9,-1.3,-0.9,-2.7,-3.1,-3,-3.5,-7.6,-8.1,-7.2,-5.5,-9.7,-13.4,-11.6,-6.5,-10,-10.3,-8.5,-12.7,-12.9,-9.1,-9.2,-4.9,-4.4,-2.6,-2.8,-2.3,-2.8,-5.6,-4.1,-1.2,-1.5,-0.9,-0.7,-2.6,-1.6,-0.8,-4.1,-8.3,-6.5,-3.5,-2.2,-2.2,-1.8,-3.1,-5.8,-10.7,-7.6,-4,-0.5,-1.8,-0.9,-1.4,-3,-2.4,-1.5,-1.2,-5.3,-4,-3,-5.3,-14.7,-11.7,-13.5,-17.8,-23.2,-23.1]}},"l0":{"full":{"value":[0.02,0.04,0.06,0.08,0.1,0.11,0.14,0.16,0.19,0.21,0.23,0.25,0.27,0.29,0.3,0.32,0.35,0.36,0.37,0.39,0.41,0.44,0.47,0.5,0.53,0.55,0.58,0.59,0.62,0.63,0.7,0.7,0.71,0.74,0.77,0.79,0.81,0.83,0.84,0.84,0.9,0.94,0.99,0.98,0.97,1.07,1.13,1.1,1.27,1.15,1.23,1.29,1.25,1.21,1.26,1.3,1.35,1.43,1.39,1.43,1.5,1.51,1.51,1.57,1.63,1.66,1.7,1.68,1.74,1.71,1.78,1.86,1.93,2,2.01,2.11,2.08,2.1,2.11,2.09,2.04,2.02,2.12,2.17,2.25,2.31,2.39,2.5,2.62,2.61,2.59,2.66,2.64,2.75,2.79,2.69,2.7,2.62,2.86,2.9,3.09,3.12,3.29,3.3,3.41,3.32,3.29,3.38,3.49,3.57,3.57,3.71,3.72,3.65,3.7,3.77,3.82,3.91,4.02,4.13,4.45,4.44,4.38,4.62,4.58,4.49,4.66,4.63,4.95,4.81,4.78,4.95,5.04,5.08,5.15,5.39,5.2,5.23,5.51,5.52,5.54,5.49,5.45,5.6,5.66,5.92,5.88,5.91,5.85,6,6.05,6.24,6.24,6.32,6.57,6.51,6.47,6.51,6.91,6.78,6.54,6.63,6.88,7.16,7.36,7.63,7.64,7.32,7.33,6.82,7.21,7.44,7.72,8.14,8.09,8.33,8.61,8.91,8.94,8.88,9.15,9.24,9.6,9.34,8.85,9.5,9.95,9.74,10.25,10.59,10.03,9.55,10.2,10.44,10.6,10.89,11.38,11.58,11.79,12.07,12.44,12.95,12.69,13.34,13.45,14.1,13.52,13.15,13.73,13.41,13.02,12.64,13.61,13.58,13.32,14.06,13.89,12.74,12.97,13.39,13.72,14.38,14.32,15.18,15.1,15.29,14.92,14.58,15.24,15.67,16.38,17.05,17.81,17.8,18.39,19.17,19.23,19.1,18.97,19.55,20.32,20.65,20.95,20.92,20.31,19.72,19.89,20.54,21.22,21.7,22.94,24.02,24.87,24.6,25.39,26.34,25.8,27.7,29.96,30.73,27.85,27.66,27.22,26.41,25.62,25.66],"uv":[0.977856,0.957119,0.946061,0.936512,0.928936,0.899121,0.943826,0.958827,0.983079,0.972004,0.989597,0.982166,0.992255,0.978173,0.948371,0.958487,0.983354,0.956329,0.936104,0.940247,0.940954,0.970537,0.984161,1.004074,1.01938,1.025786,1.044927,1.031225,1.04291,1.037103,1.108251,1.086411,1.070206,1.0913,1.097621,1.100541,1.103971,1.103181,1.08695,1.072981,1.119986,1.143987,1.181788,1.147623,1.114613,1.199789,1.236278,1.180463,1.334621,1.188234,1.249899,1.284497,1.218071,1.154578,1.189016,1.201169,1.224034,1.27616,1.226516,1.235339,1.279785,1.267049,1.252945,1.286401,1.314866,1.32225,1.34019,1.301614,1.330152,1.29643,1.329927,1.371424,1.408318,1.441761,1.43787,1.491689,1.453449,1.455928,1.446967,1.41676,1.37483,1.341904,1.394476,1.416405,1.455931,1.480794,1.512968,1.567923,1.635261,1.614073,1.590856,1.615204,1.593121,1.642842,1.654203,1.585323,1.581025,1.521746,1.64532,1.657477,1.751423,1.76053,1.839555,1.836948,1.883501,1.822614,1.793719,1.835136,1.883766,1.9134,1.903148,1.966312,1.962113,1.913697,1.927981,1.952349,1.971034,2.00556,2.052839,2.094548,2.246231,2.234637,2.192432,2.301986,2.272951,2.216174,2.290485,2.266577,2.409515,2.333503,2.305696,2.378719,2.408886,2.421129,2.440713,2.545658,2.445273,2.447643,2.568134,2.561795,2.562342,2.529948,2.503483,2.560167,2.577382,2.685252,2.658291,2.664811,2.624382,2.685935,2.697238,2.770496,2.760563,2.789907,2.887997,2.848404,2.816581,2.82072,2.982418,2.913127,2.794828,2.820642,2.912419,3.021025,3.089799,3.192247,3.179807,3.034216,3.025422,2.804726,2.951308,3.033897,3.134705,3.292436,3.256788,3.341503,3.442021,3.545726,3.54507,3.511569,3.604737,3.625695,3.753463,3.641194,3.439183,3.676768,3.838096,3.746229,3.926857,4.046493,3.819309,3.627177,3.859655,3.941272,3.990147,4.08672,4.257697,4.320644,4.388104,4.480222,4.605979,4.779426,4.673349,4.900101,4.929686,5.155167,4.931335,4.787036,4.983644,4.856572,4.706211,4.554879,4.892782,4.870649,4.763957,5.016275,4.942943,4.524823,4.595172,4.730421,4.834932,5.054982,5.02198,5.31351,5.274252,5.326412,5.187176,5.058159,5.27428,5.41063,5.645089,5.864366,6.112138,6.098484,6.290727,6.544026,6.551409,6.49563,6.440558,6.626795,6.876192,6.975809,7.064044,7.042753,6.827962,6.618398,6.66161,6.870318,7.085425,7.234442,7.636497,7.983103,8.253578,8.150811,8.403412,8.703208,8.513874,9.13062,9.862885,10.105658,9.145948,9.072997,8.918224,8.641872,8.371114,8.376263],"mdd":[-3.9,-5.1,-6.9,-8.4,-8.9,-11.8,-11.2,-7.3,-4.9,-5,-3.8,-7.6,-3.3,-3.8,-6.9,-7.6,-7.1,-6.8,-8,-9.9,-12.3,-9.9,-7.3,-6.9,-2.2,-3.4,-1.6,-4,-7.1,-4.5,-3.7,-3.3,-5.2,-6,-3.7,-3.6,-5.5,-3,-5.3,-5.4,-5.1,-3.9,-3.2,-6.6,-10.3,-9.3,-6.4,-14.5,-12.7,-11.4,-8.9,-6.7,-10.3,-13.9,-14.3,-12,-11.6,-8.8,-9.5,-8.8,-8.2,-5.5,-7.5,-8.9,-4.6,-3.2,-5.6,-5.9,-6.9,-7,-5.1,-5.3,-2.9,-2.9,-4.2,-2.7,-4,-4.6,-5.2,-7.7,-7.9,-15.3,-13,-8.9,-6.9,-4.3,-1.6,-0.7,-3.3,-3,-5.2,-5,-4.2,-3.3,-2.8,-6.6,-10.9,-10.4,-9.8,-5.9,-3.9,-5.8,-4.4,-4.2,-2.4,-4.4,-5.9,-7.4,-5,-3.5,-2.1,-3.3,-1.9,-6.1,-5,-2.7,-2,-3,-2,-5.8,-2.2,-5.6,-5.8,-3.1,-3.8,-5.2,-5.7,-3,-2.3,-6.4,-6.4,-6.3,-3.6,-2.7,-2.8,-2.9,-4.5,-4.5,-3.9,-4.1,-2.3,-4.7,-6.2,-4.3,-3.9,-1.9,-3.1,-4.7,-4.1,-3.5,-2.7,-0.9,-1.9,-2.5,-1.1,-1.4,-3.6,-2.7,-2,-6.8,-7.9,-9.1,-6.2,-2.5,-1.9,-1.4,-1.4,-7.7,-8.9,-16.8,-14.2,-8.2,-5.9,-2.1,-1.9,-2.3,-1.1,-1.3,-1.8,-2.6,-2.1,-1.3,-1,-6.9,-17.8,-13.2,-7.2,-5.6,-3.6,-1.2,-9,-11.3,-10,-6,-4.6,-2.9,-2.6,-1.2,-2.6,-1.7,-2,-1.4,-2.9,-3,-2.9,-4.1,-8.6,-10.4,-9.4,-6,-11.5,-13.7,-11.3,-5.8,-7.8,-8.4,-8.1,-12.5,-12.5,-11.4,-9.7,-5.4,-5.6,-2.7,-3,-2.2,-3.2,-6.7,-5,-2,-2,-1.3,-1.1,-1.3,-1.3,-0.9,-4.7,-9.1,-7.3,-4.8,-2.7,-2.7,-2,-4.4,-8.2,-14,-10.7,-8,-4.7,-2.5,-1,-2.4,-2.8,-3.4,-2.7,-1.3,-4.1,-2.5,-1.9,-4.9,-11.2,-10.3,-12.7,-15.2,-21.3,-21.2]},"y2017":{"value":[0.03,0.06,0.09,0.13,0.16,0.18,0.22,0.25,0.28,0.32,0.36,0.39,0.39,0.43,0.43,0.49,0.53,0.57,0.63,0.65,0.7,0.74,0.78,0.82,0.85,0.9,0.94,0.99,0.99,0.97,1.07,1.14,1.16,1.25,1.32,1.3,1.28,1.41,1.51,1.57,1.63,1.73,1.78,1.84,1.91,1.96,2.04,2.02,2.11,2.13,2.27,2.18,2.17,2.28,2.26,2.24,2.14,2.32,2.34,2.28,2.43,2.47,2.31,2.39,2.48,2.56,2.69,2.73,2.89,2.91,2.97,2.93,2.87,3.06,3.19,3.3,3.48,3.66,3.68,3.8,4,4.03,4.01,4,4.12,4.26,4.34,4.44,4.48,4.4,4.34,4.45,4.73,4.92,5.03,5.38,5.81,5.99,6.04,6.52,6.95,6.62,7.39,8.33,8.49,7.57,7.61,7.56,7.11,6.9,6.9],"uv":[1.000048,0.99138,0.994908,1.042141,1.010035,0.98206,0.997831,1.009305,1.021613,1.037416,1.060977,1.061416,0.991861,0.996802,0.938616,0.994681,1.014881,1.03362,1.077593,1.053674,1.081595,1.094062,1.110089,1.119254,1.115772,1.137888,1.156672,1.179032,1.140627,1.076443,1.14864,1.194214,1.182938,1.23922,1.276342,1.225569,1.172475,1.266621,1.325794,1.348793,1.376227,1.428734,1.449439,1.470938,1.501215,1.518081,1.554438,1.511573,1.556553,1.548107,1.624107,1.541896,1.511318,1.564611,1.526968,1.490799,1.408951,1.501453,1.495302,1.434587,1.506631,1.506913,1.392071,1.4242,1.453068,1.481492,1.536942,1.541098,1.611346,1.607665,1.617191,1.580011,1.530867,1.612253,1.66395,1.703975,1.777256,1.853389,1.847985,1.889249,1.971733,1.966499,1.941525,1.921117,1.962654,2.013494,2.034151,2.066407,2.066426,2.013475,1.972074,2.005995,2.114851,2.185357,2.218749,2.357517,2.529978,2.591628,2.598614,2.790579,2.959382,2.80474,3.114853,3.494737,3.546456,3.14854,3.150484,3.118167,2.916373,2.819448,2.806879],"mdd":[-0.5,-1.5,-1.5,-0.9,-6.2,-7.3,-7.7,-5.3,-3.3,-3.8,-0.9,-0.7,-8.6,-8.8,-15,-13.2,-6.7,-5.3,-2.5,-2.2,-2.3,-0.8,-1.4,-0.8,-2.2,-0.9,-0.6,-1.1,-6.4,-18.6,-13.2,-6.6,-3.9,-2.6,-1.2,-7.5,-9.2,-7.8,-0.7,-4,-2.3,-2.1,-1.2,-2.1,-1,-1.7,-1.4,-2.9,-3.5,-3.2,-3.6,-8.8,-9.3,-9,-6.3,-10.9,-14.4,-13.2,-8.1,-11.9,-12.2,-10.4,-14.5,-14.7,-12.4,-12.1,-8.2,-8.2,-5.2,-3.8,-2.1,-2.9,-6.6,-4.9,-1.3,-1.7,-0.8,-0.5,-1.8,-1.4,-1,-4.9,-10.1,-7.7,-5.7,-4,-2,-1.3,-3.7,-7.1,-12.9,-9,-4.9,-0.5,-1.6,-0.9,-1.5,-2.9,-2.1,-1.1,-1.5,-5.3,-5,-3.9,-6.1,-17.1,-13.5,-14.9,-20.3,-26,-25.5]}},"all-weather":{"full":{"value":[0.02,0.04,0.06,0.08,0.1,0.12,0.14,0.17,0.19,0.21,0.23,0.25,0.27,0.29,0.31,0.33,0.35,0.36,0.38,0.4,0.42,0.46,0.48,0.5,0.53,0.54,0.57,0.6,0.61,0.63,0.66,0.67,0.7,0.73,0.76,0.79,0.83,0.86,0.9,0.92,0.97,0.99,1.03,1.05,1.04,1.12,1.2,1.19,1.43,1.39,1.41,1.5,1.46,1.38,1.42,1.44,1.47,1.55,1.54,1.57,1.64,1.59,1.62,1.67,1.66,1.71,1.85,1.92,1.92,2.02,2.01,2.02,2.08,2.06,2.04,2.13,2.11,2.16,2.21,2.18,2.24,2.39,2.65,2.6,2.71,2.77,2.82,2.83,2.85,2.9,3.06,3.06,3.1,3.15,3.15,3.08,3.1,2.99,3.11,3.14,3.26,3.31,3.28,3.23,3.25,3.22,3.18,3.23,3.22,3.2,3.35,3.43,3.44,3.43,3.47,3.52,3.57,3.67,3.7,3.78,4.01,4.08,4.31,4.24,4.27,4.15,4.24,4.17,4.42,4.39,4.42,4.43,4.44,4.48,4.68,4.96,4.76,4.78,4.96,5.1,5.14,5.08,5.04,5.06,4.94,5.09,5.08,5.11,5.06,5.2,5.25,5.37,5.34,5.49,5.54,5.53,5.47,5.54,5.62,5.5,5.49,5.5,5.65,5.84,5.85,5.97,5.92,5.87,5.91,5.98,6.16,6.23,6.52,6.69,6.93,7.08,7.29,7.84,7.72,7.64,7.76,7.69,8.2,8.4,8.44,8.88,9.15,9.06,9.53,9.55,9.27,8.89,9.04,9.11,9.08,8.91,8.86,9.06,9.29,9.53,9.91,10.12,9.97,10.23,10.5,10.64,10.38,10.28,10.28,9.91,9.64,9.59,10.03,9.92,9.69,9.66,9.78,9.22,9.66,9.79,10.17,10.55,10.33,10.53,10.29,10.4,9.97,9.84,10.27,10.81,11.07,11.21,11.67,11.49,11.83,12.17,12.45,12.5,12.72,12.94,13.33,13.38,13.53,13.94,14.03,13.77,13.48,13.74,14.12,14.35,15.21,15.72,16.26,16,16.37,16.87,16.58,16.82,17.33,17.43,16.09,16.07,15.42,15.52,15.22,15.26],"uv":[0.977714,0.962287,0.976106,0.962893,0.959614,0.963628,0.993977,1.021108,1.008184,1.022821,1.027576,1.016611,1.024553,1.03113,1.007395,1.015064,1.013216,0.991285,0.985474,0.988482,1.006832,1.033077,1.03531,1.043965,1.067881,1.053363,1.063326,1.082664,1.081162,1.068942,1.093417,1.075328,1.09509,1.117708,1.126264,1.14112,1.174676,1.185773,1.213549,1.211666,1.25835,1.260024,1.275143,1.277827,1.244054,1.317255,1.382147,1.343609,1.583547,1.51376,1.509217,1.576961,1.516922,1.41296,1.42349,1.425139,1.434882,1.488785,1.453558,1.46057,1.504569,1.441571,1.447963,1.470972,1.448464,1.474373,1.572678,1.617065,1.592956,1.662921,1.63345,1.626587,1.651892,1.621608,1.58811,1.640424,1.613697,1.634787,1.656917,1.619575,1.644523,1.744482,1.911152,1.863198,1.926563,1.951908,1.972147,1.965428,1.962763,1.987893,2.079244,2.06515,2.074705,2.098177,2.080336,2.020205,2.023395,1.938833,2.003226,2.00743,2.068952,2.087611,2.058003,2.011046,2.012524,1.977357,1.940177,1.958869,1.939112,1.916179,1.99359,2.029896,2.020903,2.00329,2.017572,2.034696,2.051166,2.093941,2.103472,2.137439,2.25245,2.278792,2.397832,2.346523,2.351445,2.272929,2.310314,2.263984,2.383943,2.359881,2.363901,2.357439,2.349784,2.362087,2.453671,2.585435,2.470016,2.47348,2.555521,2.61394,2.624932,2.582989,2.548983,2.548558,2.479753,2.544824,2.52929,2.532498,2.497685,2.553003,2.566891,2.616675,2.590302,2.656006,2.670299,2.647497,2.605394,2.621879,2.648266,2.577292,2.558955,2.546758,2.604357,2.675398,2.666569,2.708291,2.669282,2.631125,2.635219,2.655953,2.720533,2.737345,2.852199,2.91218,3.000484,3.05063,3.127447,3.347608,3.286893,3.23716,3.274304,3.233022,3.432726,3.504201,3.505065,3.673936,3.770721,3.723288,3.902081,3.89617,3.770664,3.601038,3.649093,3.66567,3.640506,3.561738,3.530683,3.59769,3.673973,3.755926,3.895493,3.964187,3.893326,3.981813,4.075391,4.115976,4.003658,3.952316,3.942703,3.78609,3.67239,3.639546,3.793274,3.739947,3.642912,3.618048,3.64915,3.429234,3.581142,3.615276,3.744271,3.870145,3.778395,3.840393,3.740653,3.765945,3.598771,3.540638,3.683268,3.865209,3.945645,3.984051,4.134706,4.061307,4.169105,4.275696,4.361155,4.368039,4.432814,4.49536,4.620599,4.627014,4.665931,4.793294,4.814462,4.711507,4.603305,4.67954,4.79801,4.865111,5.143981,5.303396,5.473162,5.375386,5.488705,5.642431,5.534049,5.601309,5.760578,5.780687,5.32532,5.31062,5.083671,5.104204,4.995764,4.998797],"mdd":[-2.6,-4.7,-5.6,-4.9,-6.3,-5.7,-5,-1.6,-2.8,-3.5,-1.6,-5,-2.4,-2.1,-4,-3.9,-5.4,-5.6,-5.5,-7.1,-6.1,-5.5,-3.4,-3.4,-0.7,-3.5,-1.5,-2.9,-3.2,-3.1,-3.6,-4,-3.3,-1.9,-1.6,-1.4,-1.2,-2.3,-1.3,-2.9,-3.3,-4.8,-3.7,-5.3,-6.6,-6.3,-4,-14,-13.1,-6.1,-6.4,-7,-7.4,-12.4,-14,-13.8,-12.6,-12,-11.1,-10,-10.3,-10.6,-11.3,-11.3,-10.4,-11.1,-7.7,-3.8,-3.7,-3.1,-3,-3.8,-4.8,-4.2,-5.5,-5.7,-3.1,-4.3,-2.1,-3,-2.8,-2.8,-3,-5.4,-3,-2.3,-2.8,-2.1,-3.6,-3,-0.7,-2.8,-2.6,-3.3,-2.3,-4.4,-5.5,-7.7,-8.5,-6.1,-5.8,-4.2,-5.5,-6.5,-7.6,-8.7,-10.3,-10.7,-10.9,-11.2,-10.5,-7.4,-5.9,-6.9,-6.9,-6.4,-5.7,-4.2,-3.8,-1.8,-2.4,-2.2,-1.3,-3.5,-5.2,-5.3,-6.7,-6.3,-5.7,-3.3,-4.2,-3.9,-4.8,-4,-2.7,-1,-4.8,-4.8,-4.5,-3,-3.4,-5.1,-6.5,-6.8,-7.9,-8.7,-6.7,-7.4,-7.7,-6.7,-6.3,-4.1,-4.2,-3.2,-1.4,-2.1,-3.1,-2.8,-2.8,-5.4,-5.3,-5.8,-5.2,-4.2,-2.3,-2.3,-2.4,-3.8,-5,-4.3,-2.7,-1.6,-1.5,-1.4,-0.3,-0.9,-1.2,-0.9,-4.8,-4.9,-6,-4,-3.1,-1.7,-10.5,-2.6,-2.3,-2.7,-1.1,-2.6,-5.1,-8.8,-7.8,-8.7,-8.6,-11.2,-11.5,-9.7,-8.6,-7.6,-4.5,-2.2,-2.7,-2.4,-2.8,-2.6,-5.6,-7,-6.1,-8.9,-11.7,-14.7,-12.1,-9.8,-12.8,-14.5,-15.6,-17.3,-17.3,-14.2,-14,-9.3,-10.4,-11.2,-10.5,-11.5,-13.2,-14.9,-14,-10.1,-6.8,-6.2,-4,-2.5,-2.3,-1.6,-3.1,-2.6,-1.5,-1.2,-2.3,-3.1,-3.5,-1.3,-2.8,-5.7,-5.8,-5.2,-2.8,-0.9,-0.6,-1.5,-2.6,-3.5,-3.2,-2.9,-5.4,-3.1,-2.6,-3.4,-8.6,-8.8,-12.7,-13.3,-15.9,-15.5]},"y2017":{"value":[0.03,0.06,0.09,0.12,0.15,0.18,0.21,0.25,0.28,0.31,0.35,0.38,0.4,0.43,0.47,0.51,0.55,0.6,0.65,0.7,0.74,0.79,0.88,0.9,0.92,0.96,0.98,1.07,1.13,1.15,1.25,1.31,1.33,1.43,1.45,1.45,1.41,1.47,1.51,1.53,1.52,1.54,1.61,1.67,1.74,1.84,1.9,1.89,1.97,2.05,2.1,2.07,2.08,2.1,2.04,2.02,2.03,2.14,2.14,2.1,2.12,2.18,2.1,2.22,2.26,2.38,2.49,2.46,2.53,2.52,2.56,2.47,2.46,2.6,2.77,2.85,2.9,3.04,3.02,3.13,3.24,3.35,3.39,3.47,3.54,3.68,3.71,3.78,3.92,3.97,3.93,3.88,3.98,4.1,4.19,4.46,4.63,4.82,4.77,4.87,5.08,5,5.09,5.26,5.33,4.97,5,4.82,4.88,4.81,4.85],"uv":[0.989842,0.976954,0.980999,0.988418,0.966546,0.961727,0.95779,0.978351,1.00093,0.997655,1.012743,0.998179,0.982774,0.985394,0.992153,1.019572,1.025991,1.067816,1.088127,1.119862,1.142188,1.168525,1.24779,1.227011,1.211307,1.22424,1.212079,1.282795,1.307469,1.303933,1.373143,1.404435,1.389899,1.456278,1.452025,1.414594,1.352345,1.374452,1.381578,1.369589,1.338472,1.330663,1.35822,1.385497,1.416463,1.46784,1.492562,1.463631,1.498159,1.531264,1.545015,1.500967,1.485484,1.478582,1.414707,1.374662,1.360567,1.415808,1.390854,1.347793,1.337121,1.355107,1.280723,1.336958,1.342681,1.391722,1.434321,1.400768,1.42269,1.39362,1.398625,1.334232,1.307499,1.36562,1.438758,1.460617,1.4721,1.52483,1.494448,1.534681,1.573327,1.605952,1.610599,1.634793,1.649865,1.698869,1.697258,1.711705,1.759547,1.768013,1.734096,1.695527,1.724518,1.763017,1.787206,1.887392,1.945083,2.007108,1.974912,2.001282,2.071965,2.026516,2.048108,2.101132,2.117587,1.960569,1.95865,1.876916,1.885869,1.84597,1.846688],"mdd":[-1.6,-2.2,-2.3,-2.1,-4.4,-4.2,-4.5,-4.1,-3,-2.2,-2.2,-2.3,-3.8,-5,-4.3,-2.6,-1.6,-1.5,-1.4,-0.4,-0.8,-1.2,-0.8,-4.1,-4.6,-5.6,-3.6,-2.7,-1.7,-10.9,-2.8,-2.2,-2.5,-0.9,-2.6,-4.8,-8.3,-7.2,-7.8,-7.8,-10.6,-10.7,-8.8,-7.8,-6.7,-3.6,-1.8,-2.7,-2.4,-2.8,-2.5,-5.6,-6.8,-6.2,-9.2,-12,-15.2,-12.6,-10.7,-14.1,-15.9,-16.8,-18,-18,-15,-14.9,-10.3,-11.4,-12.1,-11.3,-12.3,-14.3,-16.2,-15.2,-11.3,-8,-7.7,-5.6,-4.5,-4.2,-1.6,-3.1,-2.4,-1.4,-1.4,-2,-3.1,-3.5,-1.1,-2.7,-5.4,-5.6,-4.8,-2.6,-0.8,-0.5,-1.7,-2.6,-3.1,-3.2,-2,-5.3,-3.1,-2.7,-3.4,-8.1,-8.2,-12,-12.6,-15.2,-14.7]}},"sixty-forty":{"full":{"value":[0.02,0.04,0.06,0.08,0.1,0.12,0.14,0.17,0.19,0.21,0.23,0.25,0.27,0.29,0.3,0.32,0.34,0.35,0.37,0.39,0.41,0.44,0.47,0.49,0.52,0.54,0.57,0.59,0.61,0.63,0.67,0.68,0.7,0.74,0.76,0.78,0.8,0.82,0.83,0.84,0.9,0.94,0.99,0.97,0.96,1.06,1.09,1.07,1.2,1.1,1.14,1.18,1.18,1.18,1.22,1.25,1.3,1.38,1.35,1.38,1.44,1.45,1.46,1.51,1.54,1.57,1.64,1.65,1.7,1.72,1.75,1.81,1.86,1.88,1.92,1.99,1.97,2,2.03,2.02,2.01,2.03,2.15,2.19,2.27,2.35,2.39,2.46,2.54,2.56,2.61,2.65,2.65,2.72,2.74,2.68,2.7,2.64,2.83,2.88,3.03,3.08,3.17,3.18,3.24,3.16,3.17,3.25,3.33,3.36,3.41,3.5,3.52,3.48,3.54,3.58,3.62,3.7,3.79,3.89,4.14,4.14,4.17,4.29,4.31,4.24,4.39,4.36,4.64,4.52,4.52,4.61,4.68,4.71,4.75,4.91,4.79,4.8,5.05,5.02,5.05,5.02,5,5.1,5.23,5.46,5.41,5.44,5.4,5.53,5.57,5.71,5.7,5.79,5.94,5.96,5.91,5.94,6.15,6.03,5.9,5.96,6.15,6.39,6.52,6.72,6.73,6.58,6.62,6.37,6.68,6.85,7.13,7.48,7.43,7.63,7.9,8.09,8.13,8.08,8.34,8.37,8.7,8.54,8.1,8.73,9.17,9.07,9.37,9.75,9.41,9.03,9.49,9.61,9.72,9.88,10.12,10.37,10.54,10.85,11.23,11.58,11.4,11.77,11.99,12.33,11.99,11.72,11.98,11.59,11.43,11.16,12.01,11.9,11.62,12.1,12.02,11.11,11.5,11.83,12.14,12.66,12.52,13.01,12.91,13.15,12.82,12.58,13.06,13.58,14.16,14.54,15.06,14.84,15.35,15.9,16.05,16.06,16.21,16.56,17.43,17.8,17.91,18.06,17.69,17.23,17.3,17.76,18.48,18.79,19.51,20.13,20.6,20.32,20.4,20.57,20.59,21.55,22.55,23.11,21.47,21.2,20.8,20.72,20.3,20.37],"uv":[0.977426,0.962708,0.964265,0.952805,0.947683,0.935254,0.97276,0.987137,0.994762,0.995435,1.002248,0.991918,1.000729,0.989204,0.959086,0.965274,0.97814,0.949632,0.938317,0.94516,0.955427,0.981787,0.992922,1.005632,1.018182,1.018685,1.03258,1.032885,1.043798,1.036531,1.08426,1.067307,1.065735,1.089009,1.089992,1.091042,1.103008,1.102118,1.090092,1.075303,1.124156,1.15449,1.181387,1.137475,1.108456,1.194337,1.208328,1.156479,1.269017,1.143402,1.160769,1.17887,1.149732,1.124443,1.144245,1.150461,1.175542,1.22546,1.184983,1.191117,1.223318,1.207842,1.198722,1.224904,1.231377,1.236344,1.273676,1.267938,1.28814,1.285171,1.293843,1.318481,1.342755,1.343237,1.352818,1.390189,1.361375,1.363827,1.373001,1.350976,1.332835,1.332218,1.397968,1.405564,1.442282,1.478337,1.49301,1.5248,1.560807,1.559021,1.573234,1.584722,1.573786,1.601469,1.602469,1.55355,1.555352,1.506945,1.601433,1.619133,1.691333,1.708801,1.746716,1.739905,1.761275,1.70542,1.701265,1.734451,1.762824,1.769242,1.783924,1.821276,1.817871,1.788762,1.806971,1.817121,1.831283,1.861648,1.896342,1.934623,2.045502,2.037642,2.04095,2.090608,2.087734,2.045525,2.107353,2.083867,2.207074,2.141019,2.126827,2.15953,2.183763,2.188256,2.196269,2.261292,2.194161,2.187234,2.293095,2.268057,2.273734,2.251731,2.232945,2.269069,2.31591,2.406112,2.374546,2.378295,2.351742,2.398566,2.407777,2.460509,2.446355,2.472884,2.530686,2.524617,2.48947,2.488739,2.5625,2.500121,2.437038,2.446179,2.511683,2.599618,2.636993,2.705835,2.697269,2.625827,2.629251,2.515689,2.625906,2.683167,2.778898,2.900957,2.870181,2.935513,3.027046,3.085673,3.087902,3.058458,3.146413,3.145886,3.254905,3.184717,3.008679,3.228434,3.381786,3.331255,3.42868,3.555078,3.421087,3.271405,3.427608,3.457507,3.487153,3.53522,3.609519,3.684955,3.73428,3.833814,3.955658,4.068437,3.994705,4.114021,4.17634,4.286699,4.157094,4.050402,4.130096,3.983929,3.919969,3.815064,4.09322,4.046395,3.940511,4.08995,4.050467,3.733713,3.854173,3.954997,4.047284,4.2079,4.151818,4.300611,4.257445,4.326156,4.205037,4.118385,4.264174,4.420256,4.600581,4.712078,4.867429,4.787584,4.940995,5.105753,5.142256,5.134406,5.172626,5.273284,5.538057,5.645106,5.668987,5.705819,5.579734,5.424233,5.435135,5.56854,5.782572,5.868163,6.081587,6.265817,6.399646,6.303151,6.318555,6.359941,6.353905,6.640467,6.93619,7.098392,6.583301,6.48937,6.356743,6.322614,6.18598,6.195772],"mdd":[-3.2,-4.6,-5.5,-6.4,-7.2,-7.9,-7.5,-4.2,-2.3,-3.4,-2,-5.9,-2.7,-3.2,-6.1,-6.7,-6.9,-7.5,-8.8,-9.6,-10.7,-8.5,-6,-5.8,-2.2,-2.8,-1.2,-3,-4.4,-3.5,-3,-2.7,-3.2,-3.5,-1.4,-2.2,-4,-2.2,-4.7,-4.3,-4.2,-3.4,-3.4,-7,-11.6,-9.9,-5.6,-12.4,-10.5,-10.5,-10.4,-9,-11.7,-12,-12.9,-10.9,-11.3,-8.1,-8.1,-7.4,-7.4,-5.5,-6.9,-7.4,-4.6,-4.7,-4.6,-4,-4,-3,-2.1,-2.5,-2.1,-2.4,-2.9,-1.9,-2.1,-3.3,-3.1,-3.7,-4.2,-7.7,-5.6,-3.7,-3.3,-1.4,-1.5,-0.6,-2.7,-1.5,-1.7,-1.7,-1.7,-1.8,-1.3,-4.4,-7.5,-7.2,-6.8,-3.3,-2.5,-3.7,-3.8,-3.6,-2.3,-4,-4.8,-5.1,-3.5,-2.8,-1.2,-1.4,-1.1,-4,-3.2,-1.5,-1.5,-2.1,-1.1,-3.7,-1.9,-4,-3.2,-1.6,-3.5,-4.3,-4.7,-2.5,-1.9,-6,-5.6,-5.4,-3.7,-2.7,-4.1,-4.8,-3.7,-4,-3.5,-4.1,-1.6,-3.5,-4.8,-3.2,-2.6,-1.5,-3,-4.2,-4.1,-3.2,-2.2,-0.7,-1.6,-1.8,-0.6,-1.2,-2.9,-2.2,-2.2,-5.3,-6.2,-7.1,-5.2,-2.7,-1.7,-1.3,-1.3,-5,-5.7,-10.8,-8.3,-3.8,-1.4,-1,-2,-2.6,-1.1,-1.4,-1.4,-1.7,-1.3,-1.3,-0.9,-5.7,-15.7,-12,-5.7,-3.9,-2.2,-0.7,-7.2,-9.6,-8.5,-6.1,-5.4,-3.1,-2.9,-0.9,-1.9,-1.3,-0.9,-1.2,-2.5,-2.4,-2.3,-3.3,-6.5,-8.6,-7,-7.4,-10.9,-13.7,-10.4,-5.9,-8.4,-9,-9.3,-13.4,-13.2,-10.1,-9.2,-5.2,-4.8,-4.6,-2.7,-2.2,-2.8,-5.6,-4.3,-1.5,-1.4,-1.4,-1.3,-2.7,-2.2,-0.7,-3.2,-5,-4.1,-1.9,-2.2,-2.7,-2.8,-2.9,-5.5,-10.8,-8.1,-6.1,-2.9,-1,-0.8,-1.7,-2.4,-3,-2.8,-2.3,-4,-1.8,-1.2,-3.2,-7.6,-8.6,-10.7,-11.5,-15.8,-16.1]},"y2017":{"value":[0.03,0.06,0.09,0.13,0.15,0.18,0.21,0.25,0.29,0.32,0.36,0.39,0.41,0.45,0.46,0.51,0.55,0.6,0.66,0.69,0.74,0.79,0.84,0.87,0.9,0.95,0.99,1.05,1.06,1.03,1.15,1.23,1.25,1.32,1.4,1.38,1.36,1.45,1.5,1.54,1.59,1.66,1.73,1.78,1.86,1.95,2.03,2.03,2.12,2.18,2.27,2.22,2.21,2.28,2.22,2.22,2.2,2.39,2.39,2.35,2.47,2.49,2.34,2.45,2.54,2.63,2.77,2.76,2.89,2.9,2.97,2.92,2.9,3.04,3.19,3.34,3.46,3.61,3.58,3.73,3.88,3.95,3.98,4.05,4.15,4.39,4.5,4.55,4.62,4.55,4.47,4.52,4.66,4.86,4.97,5.18,5.36,5.53,5.49,5.54,5.61,5.62,5.92,6.21,6.39,5.98,5.94,5.85,5.86,5.77,5.81],"uv":[0.996462,0.985463,0.98495,1.009913,0.989776,0.966519,0.972315,0.997184,1.028604,1.043322,1.069542,1.065755,1.037517,1.039429,0.994267,1.040376,1.062684,1.098989,1.144433,1.132264,1.160816,1.194457,1.216392,1.217878,1.208474,1.241483,1.242872,1.283477,1.256024,1.186247,1.280982,1.338565,1.320588,1.364036,1.413341,1.362522,1.305909,1.36826,1.3806,1.390525,1.406709,1.439326,1.470414,1.489122,1.527829,1.575187,1.617821,1.587478,1.633721,1.657107,1.698571,1.642595,1.607956,1.635009,1.574763,1.552421,1.510384,1.617667,1.595324,1.548773,1.606797,1.596823,1.480837,1.526322,1.560911,1.598779,1.659178,1.637853,1.694424,1.679775,1.703422,1.654586,1.621013,1.680566,1.746654,1.808327,1.857041,1.917398,1.8841,1.944716,2.008383,2.024521,2.023744,2.040021,2.074275,2.175589,2.214723,2.222338,2.238438,2.190766,2.134713,2.139666,2.192143,2.270704,2.304595,2.384423,2.453173,2.514947,2.481126,2.485448,2.501395,2.493959,2.608361,2.722414,2.782108,2.589752,2.556549,2.503983,2.493996,2.442243,2.445603],"mdd":[-0.7,-2.1,-1.6,-1.7,-4.8,-5.6,-6.3,-4.4,-2,-1.5,-1.3,-1.1,-4.8,-5.6,-10.5,-8.1,-3.5,-1.2,-0.9,-1.9,-2.4,-1.1,-1.4,-1.2,-1.6,-1.2,-1.2,-0.6,-5.6,-15.7,-11.8,-4.6,-3.7,-1.8,-0.6,-6.9,-9.2,-8.2,-5.5,-4.9,-3,-2.4,-0.9,-1.9,-1.2,-0.8,-1.1,-2.5,-2.2,-2.2,-3.1,-6.3,-8.3,-6.9,-7.6,-10.8,-13.8,-10.4,-6.4,-9.1,-9.7,-9.9,-13.5,-13.3,-10.2,-9.4,-5.5,-5.1,-4.9,-3,-2.2,-2.9,-5.5,-4.2,-1.3,-1.2,-1.3,-1.3,-2.8,-2.2,-0.7,-3.2,-4.8,-3.8,-1.9,-2.1,-2.6,-2.7,-2.7,-5.2,-10.3,-6.8,-5.6,-2.5,-0.9,-0.7,-1.4,-2.5,-2.8,-2.6,-2.3,-4,-1.8,-1.2,-3.2,-7.2,-8.1,-10.2,-10.9,-15.1,-15.4]}},"sp500":{"full":{"value":[0.02,0.04,0.06,0.08,0.1,0.11,0.14,0.16,0.19,0.21,0.23,0.25,0.28,0.29,0.3,0.32,0.35,0.36,0.37,0.39,0.42,0.45,0.47,0.5,0.53,0.56,0.59,0.6,0.63,0.65,0.71,0.72,0.72,0.76,0.78,0.8,0.81,0.82,0.8,0.8,0.86,0.93,0.99,0.93,0.92,1.03,1.04,0.96,1.04,0.91,0.95,0.96,0.97,1,1.07,1.1,1.17,1.26,1.23,1.26,1.33,1.37,1.35,1.41,1.47,1.5,1.52,1.48,1.56,1.53,1.6,1.68,1.74,1.82,1.87,1.98,1.95,1.97,1.98,1.95,1.9,1.85,1.92,2.02,2.1,2.17,2.23,2.35,2.48,2.46,2.44,2.51,2.5,2.6,2.64,2.56,2.57,2.51,2.78,2.83,3.03,3.09,3.26,3.29,3.41,3.3,3.3,3.43,3.56,3.65,3.63,3.78,3.81,3.74,3.8,3.87,3.92,4.02,4.14,4.26,4.59,4.58,4.48,4.76,4.74,4.67,4.89,4.85,5.22,4.97,4.87,5.12,5.22,5.25,5.13,5.3,5.22,5.24,5.6,5.47,5.55,5.53,5.49,5.64,5.98,6.32,6.26,6.33,6.26,6.42,6.47,6.69,6.69,6.76,7.05,7.11,7.08,7.12,7.57,7.38,7.09,7.21,7.49,7.84,8.11,8.42,8.48,8.1,8.13,7.44,8.02,8.35,8.68,9.3,8.93,9.32,9.74,9.78,9.93,9.89,10.4,10.54,10.85,10.23,9.02,10.17,10.91,10.78,11.36,12.16,11.5,10.92,11.87,12.14,12.33,12.79,13.5,13.98,14.24,14.75,15.31,16.03,15.64,16.54,16.77,17.57,16.9,16.31,17.2,16.47,16.14,15.39,16.94,16.87,16.35,17.61,17.36,15.6,16.22,16.96,17.33,18.23,18.1,19.33,19.32,19.73,19.16,18.78,19.62,20.4,21.53,22.8,23.87,23.55,24.6,25.71,25.7,25.66,25.89,26.92,28.87,29.72,30.01,29.83,28.63,27.48,28.15,29.16,30.82,31.32,32.91,34.23,35.24,34.74,35.05,34.87,34.83,37.77,40.37,41.42,38.04,37.61,37.25,36.43,35.19,35.27],"uv":[0.977897,0.959935,0.952973,0.949967,0.940865,0.909875,0.954527,0.970341,0.999128,0.987693,1.00694,0.993999,1.012719,0.990511,0.961731,0.971246,0.998099,0.967815,0.946585,0.954738,0.960738,0.99072,1.005411,1.026304,1.040822,1.051635,1.07582,1.059599,1.077124,1.075804,1.155545,1.1311,1.10725,1.128447,1.139662,1.138536,1.120264,1.115733,1.06499,1.033126,1.082681,1.145989,1.193633,1.107083,1.065149,1.164827,1.152342,1.041619,1.10366,0.945661,0.96004,0.952101,0.928294,0.93776,0.981078,0.989409,1.030142,1.089652,1.049289,1.05172,1.092918,1.104756,1.071214,1.107234,1.137114,1.138012,1.137446,1.096414,1.133952,1.096966,1.132736,1.170938,1.202757,1.243215,1.261166,1.316009,1.283842,1.284436,1.275543,1.247755,1.200902,1.153111,1.185162,1.233262,1.268855,1.299177,1.324212,1.380201,1.441629,1.420704,1.394393,1.424347,1.40685,1.447477,1.460336,1.40142,1.398665,1.354137,1.487643,1.504418,1.599873,1.6164,1.695096,1.701553,1.751004,1.682072,1.675406,1.728193,1.782616,1.818863,1.796404,1.860031,1.86459,1.824303,1.84163,1.86568,1.87946,1.919163,1.966748,2.01292,2.1572,2.144429,2.087564,2.20842,2.186465,2.144108,2.236061,2.21142,2.368972,2.243902,2.192327,2.290415,2.328947,2.329348,2.270327,2.335291,2.290653,2.285995,2.434848,2.368273,2.395117,2.379103,2.351828,2.405648,2.540313,2.674772,2.641138,2.662192,2.625676,2.682392,2.69388,2.776609,2.765924,2.785845,2.898623,2.908644,2.883468,2.888273,3.059571,2.96718,2.839432,2.874416,2.973178,3.102421,3.193415,3.30484,3.315095,3.156517,3.156457,2.876129,3.086437,3.204053,3.318037,3.54155,3.387361,3.522911,3.671357,3.673343,3.716431,3.689831,3.867019,3.909636,4.011872,3.76932,3.312873,3.723473,3.980447,3.921579,4.121787,4.399851,4.151455,3.929324,4.259355,4.345408,4.403568,4.553575,4.794441,4.955912,5.036256,5.206047,5.392107,5.631708,5.486544,5.790182,5.858527,6.12443,5.883073,5.667358,5.963461,5.698897,5.574565,5.304317,5.825952,5.791485,5.600083,6.018864,5.923223,5.311972,5.513071,5.753233,5.867674,6.158367,6.105257,6.50731,6.492169,6.619105,6.415645,6.277253,6.547003,6.796344,7.161189,7.572968,7.916811,7.798273,8.134468,8.490756,8.475646,8.451781,8.515777,8.845475,9.472796,9.740955,9.822639,9.753036,9.350062,8.965577,9.171758,9.488643,10.016723,10.17016,10.674926,11.091804,11.404979,11.234566,11.323612,11.253411,11.228064,12.165341,12.990216,13.314746,12.218588,12.06902,11.943249,11.670472,11.263593,11.276724],"mdd":[-3.9,-5.1,-6.5,-7.7,-8,-11.3,-10.6,-6.5,-3.9,-4.1,-2.8,-6.9,-3.3,-4.8,-7.6,-8.5,-7.8,-7.9,-9.8,-11.4,-13.2,-10.2,-7.7,-7.2,-2.6,-3.5,-1.6,-4.5,-7.6,-4.6,-3.6,-3.9,-6.4,-7.1,-4.9,-4.7,-8.6,-5.9,-12.9,-12.3,-13.4,-8.6,-4.6,-10.9,-18.2,-15.2,-10,-21.7,-23.4,-24.3,-25.6,-23.7,-28.3,-26.3,-24.2,-21.2,-22.7,-16,-16.4,-16.2,-15.2,-12.3,-13.7,-15.1,-10.9,-9.2,-12.1,-11.5,-12.2,-12.1,-9.9,-10,-6.7,-3,-3.1,-1.9,-4.5,-4.8,-5.4,-8.4,-8.8,-18.6,-16,-12.5,-9.8,-5.7,-1.9,-0.7,-3.2,-3.5,-5.7,-5.9,-4.2,-3.1,-3,-6.7,-11.5,-9.9,-8.3,-5.1,-3.2,-5.6,-4.1,-4.5,-2.3,-5.2,-5.6,-6.9,-3.7,-2.7,-2.6,-4.1,-2.1,-6.1,-4.5,-1.9,-2.4,-3.5,-2.3,-6.5,-2,-6.1,-6.7,-3.8,-4.5,-5.1,-5,-2.3,-1.8,-10.5,-9.3,-8.6,-5.3,-4,-9,-11.7,-4.2,-5,-3.5,-6.8,-3.3,-4.3,-6,-3.9,-3.7,-2,-3.7,-5.1,-5.4,-4.3,-3.7,-1,-1.9,-2.8,-1.3,-1.1,-3.1,-2.3,-2,-8,-9.1,-10.5,-7.2,-3.2,-1.8,-1.3,-1,-8.4,-9.4,-19,-16,-8,-5,-1.2,-4.6,-5.6,-1.8,-3.6,-1.4,-3.4,-0.8,-1.5,-2.3,-10.9,-30.2,-24.1,-14.2,-9.5,-6.4,-1.7,-10.9,-13,-11.5,-6,-5.1,-2.9,-2.7,-1.2,-2.9,-1.7,-2.3,-1.7,-3.3,-3.4,-3.3,-5,-9.2,-11.8,-10.6,-7.8,-13.5,-17,-13.3,-6.6,-9.7,-10.2,-9.1,-14.9,-14.5,-10.3,-9.8,-4.4,-4.6,-1.5,-3,-3.1,-3.3,-7,-4.9,-1.9,-2.5,-1.6,-1.7,-3.6,-2.8,-0.9,-4.8,-9.4,-7.8,-3.3,-2.7,-3.3,-3.6,-5.2,-9.8,-17.2,-12.6,-9,-4.9,-2.2,-1.1,-2.9,-4.1,-3.9,-3.4,-3.8,-6.1,-2.9,-1.3,-4.7,-9.1,-9.5,-11.8,-12.7,-20.3,-21.1]},"y2017":{"value":[0.03,0.06,0.09,0.13,0.16,0.18,0.21,0.25,0.29,0.34,0.38,0.41,0.42,0.45,0.44,0.51,0.56,0.61,0.68,0.68,0.74,0.81,0.84,0.88,0.91,0.99,1.03,1.09,1.05,0.95,1.11,1.22,1.23,1.33,1.45,1.4,1.35,1.5,1.56,1.61,1.7,1.82,1.92,1.98,2.08,2.18,2.31,2.29,2.45,2.51,2.65,2.56,2.52,2.68,2.59,2.57,2.47,2.75,2.77,2.71,2.95,2.94,2.67,2.8,2.95,3.05,3.23,3.24,3.48,3.51,3.61,3.53,3.49,3.67,3.86,4.09,4.36,4.59,4.55,4.79,5.03,5.06,5.07,5.15,5.38,5.8,6.01,6.08,6.07,5.86,5.65,5.81,6.05,6.42,6.55,6.91,7.22,7.46,7.39,7.47,7.46,7.48,8.14,8.73,8.98,8.28,8.21,8.16,8,7.76,7.8],"uv":[0.9995,0.992385,0.994465,1.049419,1.018703,0.975997,0.991526,1.024705,1.067728,1.098807,1.136633,1.139846,1.085323,1.084228,0.985463,1.059107,1.099209,1.137559,1.213504,1.160924,1.207701,1.257888,1.258582,1.273365,1.264564,1.324601,1.339821,1.373983,1.290477,1.133313,1.277249,1.362934,1.34303,1.411145,1.505907,1.419054,1.344566,1.456782,1.486003,1.506008,1.556708,1.63864,1.693463,1.720513,1.778719,1.842029,1.923669,1.874154,1.977452,2.000571,2.090126,1.9977,1.935411,2.036487,1.946122,1.903644,1.811392,1.989075,1.977176,1.911628,2.053822,2.021229,1.819934,1.88192,1.963581,2.002617,2.101469,2.08338,2.220412,2.216998,2.258684,2.189475,2.142036,2.233789,2.328157,2.442915,2.582953,2.699965,2.659491,2.774133,2.89563,2.890469,2.882511,2.904469,3.016831,3.230523,3.32791,3.349662,3.325868,3.188705,3.057682,3.127638,3.235489,3.415337,3.467819,3.639745,3.781685,3.888274,3.83512,3.860501,3.836291,3.827576,4.146853,4.427713,4.538024,4.164643,4.113414,4.070588,3.977597,3.839164,3.843586],"mdd":[-0.8,-2.8,-2,-2,-7.9,-8.9,-10,-6.7,-2.8,-1.8,-1.3,-0.9,-8.3,-9.3,-19.1,-16.1,-8.1,-5.2,-1.2,-4.6,-5.6,-1.8,-3.6,-1.4,-3.3,-0.9,-1.5,-1.7,-10.9,-30.2,-24,-13.7,-9.5,-6.4,-1.7,-10.9,-13,-11.5,-6.1,-5.2,-2.9,-2.5,-1.2,-2.9,-1.6,-2.3,-1.7,-3.3,-3,-3.3,-5,-9.2,-11.8,-10.5,-7.8,-13.5,-17,-13.3,-6.6,-9.7,-10.2,-9.1,-14.9,-14.5,-10.3,-9.8,-4.4,-4.7,-1.5,-2.9,-3.1,-3.3,-7,-4.9,-1.9,-2.5,-1.4,-1.5,-3.6,-2.7,-0.9,-4.8,-9.4,-7.8,-3.2,-2.7,-3.3,-3.6,-5.2,-9.8,-17.2,-11.4,-9,-4.9,-2.2,-1.1,-2.5,-4.1,-3.8,-3.4,-3.8,-6.1,-2.9,-1.3,-4.7,-9.1,-9.5,-11.8,-12.7,-20.3,-21.1]}}}}};
  /* ---- V44-COMPARE-DATA-END ---- */

  /* ---- V48-HYBRID-DATA-START ---- */
  var HYBRID_SELL_MEASURED = {"schema":"hybrid-sell-measured/v2","version":"v48","rule":{"id":"hybrid-sell-v1","usTaxFreeGainKrw":2500000,"usCapitalGainsTaxRate":0.22,"taxBasis":"krw-at-each-settlement","text":"1단계 적립금 우선 배분(전 계좌) → 2단계 밴드 ±5%p 초과 시: 한국 ISA·미국 ISA는 목표 비중까지 매도(비과세·손익통산) · 미국 직투는 연 250만원 양도차익 기본공제 잔여액 안에서만 매도(초과분 보류 · 손실 종목은 전액 허용) → 3단계 매도 대금은 목표 미달 종목에 재투자"},"meta":{"generatedAt":"2026-12-27T15:40:08.399Z","dataFile":"git c20bec6:data/backtest.json","dataBuiltAt":"2026-12-19T22:26:42.349Z","dataSha256":"f04c0728bd78cdd057ddd043ba0ae08ce5ce00d621d1e75eed52a80d11ee902c","endDate":"2026-12-18","planSimNote":"plan = 앱 주문표 함수(buildHybridSellPlan)를 매월 첫 거래일 종가에 그대로 집행(engine/execution.js) · 수수료 차감 · 미국 직투 양도차익은 산 날·판 날 환율로 각각 바꾼 원화로 세고 그해 순이익에서 250만원을 뺀 나머지에 22% 과세 · 납입금의 지분은 그날 종가의 단위가치로 발행(2026-12-28 수정)","engineSimNote":"engine = 2026-12-24 실측 방식(deployCash + 밴드 rebalance + K75 주식 75% 상한) · full 은 동결 실측과 같은 입력","frozenBaseline":"2026-12-24 3계좌 실측(bt_3acct_allstatic_k75_report.txt) · Opus 5.6 리뷰(2026-12-27) B1 무매도 표"},"windows":{"full":{"start":"2004-11-18","end":"2026-12-18"},"y2017":{"start":"2017-10-17","end":"2026-12-18"}},"modes":{"none":{"key":"none","rule":"no-sell","label":"무매도 (적립금 우선 배분만)","short":"무매도"},"full":{"key":"full","rule":"two-way","label":"전 계좌 매도 (밴드 초과 시 전량)","short":"전 계좌 매도"},"hybrid":{"key":"hybrid","rule":"hybrid","label":"하이브리드 v48 (ISA 밴드 매도 · 미국 직투 연 250만원 공제 내 매도)","short":"하이브리드 v48"},"hybridCap":{"key":"hybridCap","rule":"hybrid","cap":true,"label":"하이브리드 + 한국 ISA 주식 75% 상한","short":"하이브리드+상한"}},"parity":{"engineFull":{"cagr":true,"mddFull":true,"mddCommon":true,"mddKospiIsa":true,"mddUsDirect":true,"mddUsIsa":true,"turnoverFull":true,"postIsaTaxTakeHomeGeneral":true,"realizedTaxKrw":true},"planNoneVsOpus":{"mddFull":true,"mddCommon":true,"mddKospiIsa":true},"allPass":true},"plan":{"summary":{"none":{"label":"무매도 (적립금 우선 배분만)","short":"무매도","cagr":11.3,"cagrCommon":12.68,"xirrPreIsaTax":12.25,"xirrPostIsaTaxGeneral":11.9,"mddFull":-23.82,"mddCommon":-27.19,"mddKospiIsa":-41.48,"mddUsDirect":-33.95,"mddUsIsa":-25.61,"turnoverFull":3.7,"turnoverCommon":13.8,"turnoverAmountKrw":685311750,"postIsaTaxTakeHomeGeneral":2676129311,"postIsaTaxTakeHomeGeneralCommon":657800243,"contributionsKrw":685904800,"realizedTaxKrw":0,"isaMaturityTaxGeneralKrw":123515602,"liquidationTaxKrw":242540516,"totalTaxKrw":366056118,"saleCount":0,"trades":7366,"accountCagr":{"us-direct":9.9,"us-isa":11.52,"kospi-isa":9.54}},"full":{"label":"전 계좌 매도 (밴드 초과 시 전량)","short":"전 계좌 매도","cagr":11.11,"cagrCommon":12.89,"xirrPreIsaTax":12.02,"xirrPostIsaTaxGeneral":11.67,"mddFull":-23.9,"mddCommon":-23.56,"mddKospiIsa":-33.99,"mddUsDirect":-34.76,"mddUsIsa":-25.99,"turnoverFull":6.5,"turnoverCommon":19.6,"turnoverAmountKrw":1175935400,"postIsaTaxTakeHomeGeneral":2598333643,"postIsaTaxTakeHomeGeneralCommon":669740549,"contributionsKrw":685904800,"realizedTaxKrw":21836033,"isaMaturityTaxGeneralKrw":120019907,"liquidationTaxKrw":202678509,"totalTaxKrw":344534449,"saleCount":11,"trades":7643,"accountCagr":{"us-direct":9.6,"us-isa":11.39,"kospi-isa":9.91}},"hybrid":{"label":"하이브리드 v48 (ISA 밴드 매도 · 미국 직투 연 250만원 공제 내 매도)","short":"하이브리드 v48","cagr":11.29,"cagrCommon":12.86,"xirrPreIsaTax":12.19,"xirrPostIsaTaxGeneral":11.85,"mddFull":-24.09,"mddCommon":-23.71,"mddKospiIsa":-33.99,"mddUsDirect":-34.76,"mddUsIsa":-25.99,"turnoverFull":5.3,"turnoverCommon":19,"turnoverAmountKrw":972933125,"postIsaTaxTakeHomeGeneral":2658116619,"postIsaTaxTakeHomeGeneralCommon":667300318,"contributionsKrw":685904800,"realizedTaxKrw":0,"isaMaturityTaxGeneralKrw":120019907,"liquidationTaxKrw":240328885,"totalTaxKrw":360348792,"saleCount":20,"trades":7571,"accountCagr":{"us-direct":9.98,"us-isa":11.39,"kospi-isa":9.91},"usDirectControl":{"full":{"blockedCount":71,"blockedValueKrw":4803404388,"cappedCount":13,"cappedDeferredKrw":572286442,"lossSellCount":0,"realizedGainKrw":24211052,"fxOnlyGainKrw":1206276,"realizedTaxKrw":0},"y2017":{"blockedCount":0,"blockedValueKrw":0,"cappedCount":1,"cappedDeferredKrw":10135818,"lossSellCount":0,"realizedGainKrw":2499960,"fxOnlyGainKrw":164796,"realizedTaxKrw":0}}},"hybridCap":{"label":"하이브리드 + 한국 ISA 주식 75% 상한","short":"하이브리드+상한","cagr":11.29,"cagrCommon":12.77,"xirrPreIsaTax":12.18,"xirrPostIsaTaxGeneral":11.83,"mddFull":-24.08,"mddCommon":-23,"mddKospiIsa":-32.38,"mddUsDirect":-34.76,"mddUsIsa":-25.99,"turnoverFull":5.4,"turnoverCommon":19.7,"turnoverAmountKrw":989695124,"postIsaTaxTakeHomeGeneral":2653894895,"postIsaTaxTakeHomeGeneralCommon":663078594,"contributionsKrw":685904800,"realizedTaxKrw":0,"isaMaturityTaxGeneralKrw":119556032,"liquidationTaxKrw":240328885,"totalTaxKrw":359884917,"saleCount":93,"trades":7567,"accountCagr":{"us-direct":9.98,"us-isa":11.39,"kospi-isa":9.63}}},"accounts":{"none":{"us-direct":{"start":"2004-11-18","end":"2026-12-18","cagr":9.9,"xirrAfterTax":9.66,"mdd":-33.95,"mddPeak":"2007-10-31","mddTrough":"2009-03-09","takeHome":874673,"saleCount":0,"drift":{"stockMax":83.52,"stockMaxDate":"2021-12-29","daysStockAbove75":3294,"days":5556,"coreMin":34.99,"coreMinDate":"2008-11-20"}},"us-isa":{"start":"2004-11-18","end":"2026-12-18","cagr":11.52,"xirrAfterTax":13.16,"mdd":-25.61,"mddPeak":"2020-02-19","mddTrough":"2020-03-23","takeHome":1294039759,"saleCount":0,"drift":{"stockMax":91.38,"stockMaxDate":"2024-02-22","daysStockAbove75":5246,"days":5556,"coreMin":43.86,"coreMinDate":"2009-02-23"}},"kospi-isa":{"start":"2017-10-17","end":"2026-12-18","cagr":9.54,"xirrAfterTax":14.53,"mdd":-41.48,"mddPeak":"2026-06-22","mddTrough":"2026-11-23","takeHome":211076979,"saleCount":0,"drift":{"stockMax":90.2,"stockMaxDate":"2026-06-22","daysStockAbove75":1742,"days":2222,"coreMin":47.99,"coreMinDate":"2020-03-19"}}},"full":{"us-direct":{"start":"2004-11-18","end":"2026-12-18","cagr":9.6,"xirrAfterTax":9.36,"mdd":-34.76,"mddPeak":"2007-10-31","mddTrough":"2009-03-09","takeHome":840328,"saleCount":5,"drift":{"stockMax":79.52,"stockMaxDate":"2018-10-03","daysStockAbove75":2933,"days":5556,"coreMin":34.99,"coreMinDate":"2008-11-20"}},"us-isa":{"start":"2004-11-18","end":"2026-12-18","cagr":11.39,"xirrAfterTax":12.93,"mdd":-25.99,"mddPeak":"2020-02-19","mddTrough":"2020-03-23","takeHome":1255855119,"saleCount":3,"drift":{"stockMax":90.09,"stockMaxDate":"2018-10-03","daysStockAbove75":5462,"days":5556,"coreMin":44,"coreMinDate":"2008-11-20"}},"kospi-isa":{"start":"2017-10-17","end":"2026-12-18","cagr":9.91,"xirrAfterTax":15.18,"mdd":-33.99,"mddPeak":"2026-06-18","mddTrough":"2026-11-23","takeHome":217447264,"saleCount":3,"drift":{"stockMax":84.24,"stockMaxDate":"2026-04-29","daysStockAbove75":1631,"days":2222,"coreMin":39.82,"coreMinDate":"2026-11-25"}}},"hybrid":{"us-direct":{"start":"2004-11-18","end":"2026-12-18","cagr":9.98,"xirrAfterTax":9.75,"mdd":-34.76,"mddPeak":"2007-10-31","mddTrough":"2009-03-09","takeHome":884982,"saleCount":14,"drift":{"stockMax":83.34,"stockMaxDate":"2021-12-29","daysStockAbove75":3412,"days":5556,"coreMin":34.99,"coreMinDate":"2008-11-20"}},"us-isa":{"start":"2004-11-18","end":"2026-12-18","cagr":11.39,"xirrAfterTax":12.93,"mdd":-25.99,"mddPeak":"2020-02-19","mddTrough":"2020-03-23","takeHome":1255855119,"saleCount":3,"drift":{"stockMax":90.09,"stockMaxDate":"2018-10-03","daysStockAbove75":5462,"days":5556,"coreMin":44,"coreMinDate":"2008-11-20"}},"kospi-isa":{"start":"2017-10-17","end":"2026-12-18","cagr":9.91,"xirrAfterTax":15.18,"mdd":-33.99,"mddPeak":"2026-06-18","mddTrough":"2026-11-23","takeHome":217447264,"saleCount":3,"drift":{"stockMax":84.24,"stockMaxDate":"2026-04-29","daysStockAbove75":1631,"days":2222,"coreMin":39.82,"coreMinDate":"2026-11-25"}}},"hybridCap":{"us-direct":{"start":"2004-11-18","end":"2026-12-18","cagr":9.98,"xirrAfterTax":9.75,"mdd":-34.76,"mddPeak":"2007-10-31","mddTrough":"2009-03-09","takeHome":884982,"saleCount":14,"drift":{"stockMax":83.34,"stockMaxDate":"2021-12-29","daysStockAbove75":3412,"days":5556,"coreMin":34.99,"coreMinDate":"2008-11-20"}},"us-isa":{"start":"2004-11-18","end":"2026-12-18","cagr":11.39,"xirrAfterTax":12.93,"mdd":-25.99,"mddPeak":"2020-02-19","mddTrough":"2020-03-23","takeHome":1255855119,"saleCount":3,"drift":{"stockMax":90.09,"stockMaxDate":"2018-10-03","daysStockAbove75":5462,"days":5556,"coreMin":44,"coreMinDate":"2008-11-20"}},"kospi-isa":{"start":"2017-10-17","end":"2026-12-18","cagr":9.63,"xirrAfterTax":14.75,"mdd":-32.38,"mddPeak":"2026-06-18","mddTrough":"2026-11-23","takeHome":213225540,"saleCount":76,"drift":{"stockMax":79.38,"stockMaxDate":"2026-02-26","daysStockAbove75":794,"days":2222,"coreMin":39.06,"coreMinDate":"2026-11-25"}}}}},"engine":{"summary":{"none":{"label":"무매도 (적립금 우선 배분만)","short":"무매도","cagr":10.8,"cagrCommon":12.39,"xirrPreIsaTax":11.77,"xirrPostIsaTaxGeneral":11.42,"mddFull":-21.98,"mddCommon":-26.45,"mddKospiIsa":-41.3,"mddUsDirect":-36.17,"mddUsIsa":-23.16,"turnoverFull":3.9,"turnoverCommon":13.9,"turnoverAmountKrw":685310579,"postIsaTaxTakeHomeGeneral":2518157757,"postIsaTaxTakeHomeGeneralCommon":648116310,"contributionsKrw":685904800,"realizedTaxKrw":0,"isaMaturityTaxGeneralKrw":113754667,"liquidationTaxKrw":210441380,"totalTaxKrw":324196047,"saleCount":0,"trades":5010,"accountCagr":{"us-direct":9.4,"us-isa":11.03,"kospi-isa":9.49}},"full":{"label":"전 계좌 매도 (밴드 초과 시 전량)","short":"전 계좌 매도","cagr":10.79,"cagrCommon":12.48,"xirrPreIsaTax":11.82,"xirrPostIsaTaxGeneral":11.47,"mddFull":-21.3,"mddCommon":-22.82,"mddKospiIsa":-32.55,"mddUsDirect":-36.17,"mddUsIsa":-23.16,"turnoverFull":7.2,"turnoverCommon":20.2,"turnoverAmountKrw":1257084377,"postIsaTaxTakeHomeGeneral":2533080084,"postIsaTaxTakeHomeGeneralCommon":653294408,"contributionsKrw":685904800,"realizedTaxKrw":18686917,"isaMaturityTaxGeneralKrw":114917873,"liquidationTaxKrw":190207252,"totalTaxKrw":323812042,"saleCount":7,"trades":6186,"accountCagr":{"us-direct":9.34,"us-isa":11.05,"kospi-isa":9.76}},"hybrid":{"label":"하이브리드 v48 (ISA 밴드 매도 · 미국 직투 연 250만원 공제 내 매도)","short":"하이브리드 v48","cagr":10.82,"cagrCommon":12.48,"xirrPreIsaTax":11.81,"xirrPostIsaTaxGeneral":11.46,"mddFull":-21.3,"mddCommon":-22.82,"mddKospiIsa":-32.55,"mddUsDirect":-36.17,"mddUsIsa":-23.16,"turnoverFull":6.2,"turnoverCommon":20.2,"turnoverAmountKrw":1084045012,"postIsaTaxTakeHomeGeneral":2530226111,"postIsaTaxTakeHomeGeneralCommon":653294408,"contributionsKrw":685904800,"realizedTaxKrw":0,"isaMaturityTaxGeneralKrw":114917873,"liquidationTaxKrw":208863885,"totalTaxKrw":323781758,"saleCount":9,"trades":6261,"accountCagr":{"us-direct":9.4,"us-isa":11.05,"kospi-isa":9.76},"usDirectControl":{"years":{"2024":{"year":2024,"realizedGainKrw":2499988.5923347003,"sells":1,"blockedSells":0,"blockedValueKrw":0,"soldValueKrw":2724017.6602060203,"allowanceStartKrw":2500000,"cappedCount":1},"2025":{"year":2025,"realizedGainKrw":2499982.7231108295,"sells":1,"blockedSells":0,"blockedValueKrw":0,"soldValueKrw":2664065.8822017605,"allowanceStartKrw":2500000,"cappedCount":1},"2026":{"year":2026,"realizedGainKrw":2499995.131943682,"sells":2,"blockedSells":6,"blockedValueKrw":495887474.53497595,"soldValueKrw":3261510.3566031,"allowanceStartKrw":2500000,"cappedCount":2}},"totals":{"sellCount":4,"sellValueKrw":8649593.89901088,"blockedCount":6,"blockedValueKrw":495887474.53497595,"cappedCount":4,"cappedSoldValueKrw":8649593.89901088,"cappedDeferredValueKrw":279964704.22603106,"realizedGainKrw":7499966.4473892115,"realizedLossKrw":0,"realizedTaxKrw":0,"lossSellCount":0,"lossSellValueKrw":0},"log":[{"date":"2024-07-01","key":"XLK","action":"capped","qty":17.5073,"gainKrw":2499989,"ytdRealizedGainKrw":2499989,"allowanceAfterKrw":11},{"date":"2025-11-03","key":"XLK","action":"capped","qty":12.4296,"gainKrw":2499983,"ytdRealizedGainKrw":2499983,"allowanceAfterKrw":17},{"date":"2026-03-02","key":"GLD","action":"capped","qty":4.6271,"gainKrw":2499967,"ytdRealizedGainKrw":2499967,"allowanceAfterKrw":33},{"date":"2026-06-01","key":"XLK","action":"capped","qty":0.0001,"gainKrw":28,"ytdRealizedGainKrw":2499995,"allowanceAfterKrw":5},{"date":"2026-07-01","key":"XLK","action":"blocked","wantValueKrw":96973638,"allowanceKrw":5},{"date":"2026-08-03","key":"XLK","action":"blocked","wantValueKrw":81915072,"allowanceKrw":5},{"date":"2026-09-01","key":"XLK","action":"blocked","wantValueKrw":82670249,"allowanceKrw":5},{"date":"2026-10-01","key":"XLK","action":"blocked","wantValueKrw":94539514,"allowanceKrw":5},{"date":"2026-11-02","key":"XLK","action":"blocked","wantValueKrw":72799911,"allowanceKrw":5},{"date":"2026-12-01","key":"XLK","action":"blocked","wantValueKrw":66989091,"allowanceKrw":5}]}}}}};
  /* ---- V48-HYBRID-DATA-END ---- */

  function currentPresetDef() {
    return presetById(strategyPreset);
  }
  function presetPreviewActive() {
    return STRATEGY_PRESETS.some(function (p) { return p.id === strategyPreset; });
  }
  /* ---------------- 사용자가 정하는 갈래 · 지금 규칙의 실측 ---------------- */
  /** fixtures/decisions.json(번들에서는 MCF.decisions)의 결정값. 허용되지 않은 값은 빌드가 막는다. */
  function decisionValue(name, fallback) {
    var d = F && F.decisions && F.decisions[name];
    return d && d.options && Object.prototype.hasOwnProperty.call(d.options, d.value) ? d.value : fallback;
  }
  function sellRuleId() { return decisionValue('executionRule', 'hybrid'); }
  /** 한국 ISA 주식 75% 목표를 보유에도 강제할지(상한으로 지킬지) — 하이브리드 규칙에서만. */
  function stockCapOn() { return sellRuleId() === 'hybrid' && decisionValue('stockCapRule', 'target-only') === 'enforce'; }
  /** 실측표에서 지금 규칙의 이름(none·full·hybrid·hybridCap). */
  function measuredMode() { return stockCapOn() ? 'hybridCap' : SELL_RULES[sellRuleId()].measured; }
  /** 지금 규칙으로 기본 전략(AllStatic-Def10-K75)을 잰 계좌별 한 줄. 주문표 함수를 매달 그대로 집행한 값이다. */
  function measuredAccount(id) {
    var P = HYBRID_SELL_MEASURED && HYBRID_SELL_MEASURED.plan;
    var a = P && P.accounts && P.accounts[measuredMode()];
    return (a && a[id]) || null;
  }
  /** 팔지 못한 종목을 부르는 말 — 무매도 규칙은 보류가 아니라 직접 정할 검토 대상이다. */
  function heldWord(pl) { return pl.rule === 'no-sell' ? '매도 검토' : '매도 보류'; }
  /** 감내선(%) — id 는 'integrated' 또는 계좌. 없으면 null. */
  function mddLimit(id) {
    var v = F && F.decisions && F.decisions.mddLimitPct ? F.decisions.mddLimitPct[id] : null;
    return v > 0 ? v : null;
  }
  /** 한국 ISA 실보유가 목표에서 벌어진 폭 — 지금 주문표 규칙의 실측. */
  function krDriftText() {
    var a = measuredAccount('kospi-isa');
    var d = a && a.drift;
    if (!d) return '실제 보유는 목표에서 벌어짐';
    return '코어 최저 ' + d.coreMin.toFixed(2) + '%(' + d.coreMinDate + ') · 총주식 최대 ' + d.stockMax.toFixed(2) + '%(' + d.stockMaxDate + ') · 총주식이 75%를 넘은 날 ' + Math.round((d.daysStockAbove75 / d.days) * 100) + '%';
  }
  /* 저장된 기본 전략(사용자가 '기본값으로 설정'한 전략)과 지금 보는 전략이 같은지. */
  function presetIsSavedDefault(id) {
    return id === defaultStrategyPreset;
  }
  function presetStatusText(id) {
    return presetIsSavedDefault(id) ? '기본값 적용 중' : '미리보기 중';
  }
  function presetBadgeText(p) {
    return (p.badge ? p.badge + ' · ' : '') + presetStatusText(p.id);
  }
  /* 전략 선택기 아래에 늘 보이는 한국 ISA 드리프트 안내(2026-12-24 보고서 §5-1 실측 숫자). */
  /** 전략 선택기 아래 한 줄 — 숫자는 지금 규칙의 실측에서 읽는다. */
  function presetDriftBrief() {
    return '한국 ISA 드리프트 주의 — 목표 코어 51.25% · 총주식 75% · 비주식 25% / 지금 주문표 규칙의 실측에서 ' + krDriftText() + ' — 목표 비중 기준이며 실제 보유는 드리프트가 납니다(무관리형 아님).';
  }
  /* v45 3-2 D-1 — 주문표 기준가: saved.price(직접 입력) → data/quotes.json 비수정 종가(오늘 확정 종가) → 픽스처(momentum/coreOptions).
   * 엔진 입력 holdingsFor() 는 손대지 않는다(O0 출력 불변). priceSource·priceAsOf 는 신선도 게이트 표시용. */
  function quoteFor(account, etfKey) {
    var q = QUOTES && QUOTES.accounts && QUOTES.accounts[account.id];
    if (!q) return null;
    var asOf = q.date || QUOTES.asOf || null;
    if (isUsCore(account, etfKey)) {
      var t = coreTicker(account);
      if (t && q.coreTickers && q.coreTickers[t] != null) return { price: Number(q.coreTickers[t]), source: 'quotes', asOf: asOf, exchange: q.market || null };
      return null;
    }
    if (q.prices && q.prices[etfKey] != null) return { price: Number(q.prices[etfKey]), source: 'quotes', asOf: asOf, exchange: q.market || null };
    return null;
  }
  /** 예전 화면은 CORE 티커를 바꾸면 고정 가격(11-27)을 '직접 입력'으로 저장했다. 그 흔적이면 입력으로 보지 않는다. */
  function isLeftoverCorePrice(account, etfKey, price, at) {
    return !at && isUsCore(account, etfKey) && coreOptionList().some(function (o) { return Number(o.price) === Number(price); });
  }
  function presetRowsFor(account) {
    var h = holdingsFor(account);
    var acc = state.accounts[account.id] || {};
    var typedAll = acc.price || {};
    var typedAt = acc.priceAt || {};
    var typedAtUtc = acc.priceAtUtc || {};
    var savedAvgCost = acc.avgCost || {};
    return account.etfs.map(function (etf) {
      var x = h[etf.key] || { qty: 0, price: 0 };
      var mom = (F.momentum[account.id] || []).filter(function (r) { return String(r.symbol).split(/\s+/)[0] === etf.key; })[0];
      var price = mom ? Number(mom.price) || 0 : Number(x.price) || 0;
      var source = 'momentum';
      var asOf = mom && mom.asOf ? mom.asOf : null;
      var exchange = null;
      var at = typedAt[etf.key] || null;
      var atUtcRaw = typedAtUtc[etf.key] || null;
      var typeVal = typedAll[etf.key];
      var hasTypedValue = typeVal != null && typeVal !== '' && isFinite(Number(typeVal)) && Number(typeVal) > 0;
      var leftoverCore = hasTypedValue && isLeftoverCorePrice(account, etf.key, typeVal, at);
      /* 2027-01-02 P0-2 — 직접 입력가는 입력일(as_of)이 유효한 날짜이고 자동 기준가보다 최신일 때만 쓴다.
       * 날짜 없는 입력·미래 날짜·형식 오류는 자동 기준가를 이기지 못한다(틀린 가격으로 주문 수량이 바뀌지 않게). */
      var atFmt = typeof at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(at);
      var atMs = atFmt ? Date.parse(at + 'T00:00:00Z') : NaN;
      var atValid = isFinite(atMs) && new Date(atMs).toISOString().slice(0, 10) === at;
      var todayStr = todayISO();
      var typedDateReason = !hasTypedValue || leftoverCore ? null : !at ? 'no-date' : !atValid ? 'invalid-date' : at > todayStr ? 'future' : null;
      var typed = hasTypedValue && !leftoverCore && !typedDateReason;
      var ignoredInput = typedDateReason ? { price: Number(typeVal), asOf: at || null, reason: typedDateReason } : null;
      var q = quoteFor(account, etf.key);
      var hasQuote = Boolean(q && q.price > 0);
      /* 2027-01-02 P0-3 — 장중에 넣은 수동가는 '한국 날짜'가 아니라 그 입력이 속한 미국(한국) 거래 세션의 값이다.
       * 입력 시각(UTC)이 있으면 컷오프(마감+15분)가 그 시각보다 뒤인 첫 거래일에 귀속한다.
       * 같은 세션의 확정 종가가 들어오면(as_of >= 세션 날짜) 자동 기준가로 돌아간다.
       * 시각이 없는 예전 입력은 날짜만으로 보고, 달력을 확인할 수 없으면 수동가가 자동 종가를 이기지 못한다. */
      var atSession = at;
      var atSessionKnown = true;
      if (typed && atUtcRaw) {
        var inMs = Date.parse(atUtcRaw);
        var calIn = REF && REF.marketCalendars ? REF.marketCalendars : null;
        var exchIn = (q && q.exchange) || (account.market === 'kr' ? 'XKRX' : 'XNYS');
        var sess = isFinite(inMs) ? fgInputSessionDate(calIn, exchIn, inMs) : null;
        if (sess) atSession = sess;
        else atSessionKnown = false;
      }
      var autoWins = hasQuote && q.asOf && (atSessionKnown ? (q.asOf >= atSession) : true);
      if (typed && !autoWins) {
        price = Number(typeVal);
        source = 'saved';
        asOf = atSession;
        exchange = q ? q.exchange : null;
      } else if (hasQuote) {
        price = q.price;
        source = 'quotes';
        asOf = q.asOf;
        exchange = q.exchange;
      } else if (isUsCore(account, etf.key)) {
        var opt = coreOption(account);
        if (opt) { price = opt.price; source = 'coreOptions'; asOf = (F.coreOptions && F.coreOptions.asOf) || null; }
      }
      var qty = Number(x.qty) || 0;
      /* v48 — 평균단가(계좌 통화): 미국 직투 하이브리드 매도의 연 250만원 양도차익 공제 계산에 쓴다. 없으면 null(매도 보류). */
      var acRaw = savedAvgCost[etf.key];
      var avgCost = (acRaw != null && acRaw !== '' && isFinite(Number(acRaw)) && Number(acRaw) > 0) ? Number(acRaw) : null;
      return { etf: etf.key, name: etfDisplayName(etf.key), role: etf.role, price: price, heldQty: qty, heldValue: qty * price, priceSource: source, priceAsOf: asOf, priceExchange: exchange, avgCost: avgCost,
        priceInputIgnored: ignoredInput,
        avgFx: (acc.avgFx || {})[etf.key], costKrw: (acc.costKrw || {})[etf.key] };
    });
  }
  /** 지금 내는 미국 주식 주문의 양도소득 귀속 연도(국내 결제일 기준). */
  function usTaxYearNow() {
    return fgUsTaxYear(Date.now(), window.MCR && window.MCR.marketCalendars);
  }
  /* 현재 계좌의 프리셋 뷰 — 운영 프리셋이면 항상 전략 기준 계산을 만든다(아카이브 l0 일 때만 null → 기존 L0 경로 보존). */
  function presetView() {
    if (!presetPreviewActive()) return null;
    var account = accountDef();
    if (!account || !MCB) return null;
    var preset = currentPresetDef();
    var l0Weights = {};
    (model.gates.rows || []).forEach(function (r) { l0Weights[r.etf] = Number(r.strategyPct) || 0; });
    var targets = presetComputeTargets({
      presetId: preset.id, accountId: account.id, mcb: MCB,
      verdictMonth: verdictMonth(), l0Weights: l0Weights, mce: MCE,
    });
    var h = holdingsFor(account);
    var c = contribAmount(account);
    var rows = presetRowsFor(account);
    /* v48 — 하이브리드 매도 규칙(hybrid-sell-v1): 1단계 적립금 우선 배분(buildAccrualPlan) → 2단계 밴드 초과 시
     * 한국 ISA·미국 ISA는 목표 비중까지 매도(비과세·손익통산), 미국 직투는 연 250만원 양도차익 공제 안에서만 매도.
     * 환율은 라이브 backtest-data.js 의 fx 마지막 값이고 fxDates 로 실제 관측일을 확인한다(2027-01-02 P0-1). */
    var acctMeta = {
      id: account.id, label: accountLabel(account), name: account.name,
      taxTreatment: account.taxTreatment || (account.id === 'us-direct' ? 'taxable' : (account.id === 'us-isa' || account.id === 'kospi-isa' ? 'isa' : null)),
    };
    var fxRate = account.currency === 'USD' ? null : 1; /* 달러 계좌인데 환율이 없으면 1로 치지 않는다 — 과세 계좌 매도를 보류한다 */
    var fxAsOf = null;
    var fxStaleNote = null;
    if (account.currency === 'USD' && MCB && MCB.accounts && MCB.accounts['us-direct']) {
      var usFxAcc = MCB.accounts['us-direct'];
      var fxArr = usFxAcc.fx || [];
      var fxRawLast = fxArr.length ? fxArr[fxArr.length - 1] : null;
      var fxLast = typeof fxRawLast === 'number' ? fxRawLast : NaN;
      if (isFinite(fxLast) && fxLast > 0) fxRate = fxLast;
      /* 2027-01-02 P0-1 — 환율은 참고값이 아니다. 미국 직투 과세 매도 수량은 원화 평가차익
       * (현재가×환율 − 원화 취득가)으로 연 250만원 공제 한도를 계산하므로 환율이 낡으면 수량이 틀어진다.
       * 기준일은 주가 배열 끝이 아니라 실제 환율 관측일(fxDates)에서 읽고, 주문 기준가 날짜보다 낡았거나 없으면 매도를 보류한다. */
      var fxDates = Array.isArray(usFxAcc.fxDates) ? usFxAcc.fxDates : [];
      fxAsOf = fxDates.length ? fxDates[fxDates.length - 1] : null;
      /* 2027-01-02 P1 — 환율 기준일은 신선도 게이트와 같은 기준(자동 종가의 관측일)에 견준다.
       * 직접 입력한 수동가의 날짜(예: 월요일 장중 SGOV 입력)를 기준으로 삼지 않는다 — 게이트는 정상인데 매도만 막히던 불일치.
       * 게이트가 최신(ok)일 때 자동 종가 날짜는 직전 확정 미국 거래일과 같으므로 두 판정이 어긋나지 않는다. */
      if (typeof fxRate !== 'number' || !isFinite(fxRate) || !(fxRate > 0)) {
        fxStaleNote = '지금 환율을 읽지 못해 미국 직투 매도를 보류합니다 — 다음 수집 후 다시 계산';
      } else if (!fxAsOf) {
        fxStaleNote = '환율 관측일을 확인할 수 없어(기준일 없음) 미국 직투 매도를 보류합니다 — 다음 수집 후 다시 계산';
      } else {
        var fxAutoDate = null;
        rows.forEach(function (r) {
          var qq = quoteFor(account, r.etf);
          var d = qq && /^\d{4}-\d{2}-\d{2}$/.test(String(qq.asOf || '')) ? qq.asOf : null;
          if (d && (!fxAutoDate || d > fxAutoDate)) fxAutoDate = d;
        });
        if (!fxAutoDate) {
          rows.forEach(function (r) {
            var d = r && /^\d{4}-\d{2}-\d{2}$/.test(String(r.priceAsOf || '')) ? r.priceAsOf : null;
            if (d && (!fxAutoDate || d > fxAutoDate)) fxAutoDate = d;
          });
        }
        var calFx = REF && REF.marketCalendars ? REF.marketCalendars : null;
        var fxLag = fxAutoDate ? fgSessionsBetween(calFx, 'XNYS', fxAsOf, fxAutoDate) : null;
        if (!fxAutoDate) fxStaleNote = '주문 기준가의 날짜를 확인할 수 없어(환율 기준일 ' + fxAsOf + ') 미국 직투 매도를 보류합니다 — 다음 수집 후 다시 계산';
        else if (fxLag == null) fxLag = fxAsOf < fxAutoDate ? Math.max(1, Math.round((Date.parse(fxAutoDate) - Date.parse(fxAsOf)) / 86400000)) : 0;
        if (fxAutoDate && fxLag != null && fxLag >= 1) fxStaleNote = '환율 기준일 ' + fxAsOf + '이(가) 자동 종가 날짜 ' + fxAutoDate + '보다 ' + fxLag + '거래일 낡아 미국 직투 매도를 보류합니다 — 다음 수집 후 다시 계산';
      }
    }
    var savedAcc = state.accounts[account.id] || {};
    var taxYear = usTaxYearNow();
    var ytd = hybridYtdFor(savedAcc, taxYear.year);
    var sellBlock = taxYear.boundary
      ? '연말 결제일 경계(현지 ' + fgMmdd(taxYear.tradeDate) + ' 체결) — 올해 실적인지 내년 실적인지 증권사마다 달라 1월 첫 거래일에 다시 계산'
      : ytd.status === 'future-year' ? '저장된 양도손익의 연도(' + ytd.year + '년)가 이 주문의 귀속 연도(' + taxYear.year + '년)보다 늦음 — 계좌 입력에서 확인' : null;
    if (!sellBlock && fxStaleNote) sellBlock = fxStaleNote;
    var plan = buildHybridSellPlan({
      weights: targets.weights, rows: rows, bandPp: targets.bandPp,
      contribution: c.amount, cash: h.cash, addCash: h.addCash,
      lotSize: account.currency === 'USD' ? 0 : 1,
      minOrderAmount: savedMinOrder(account),
      accountMeta: acctMeta, fxRate: fxRate,
      ytdRealizedGainKrw: ytd.value,
      currency: account.currency === 'USD' ? 'USD' : 'KRW', acctAvgFx: savedAcc.avgFxAll, sellBlock: sellBlock,
      rule: sellRuleId(),
      stockCap: stockCapOn() && account.id === 'kospi-isa' ? { pct: 75, keys: PRESET_KOSPI_STOCK_KEYS } : null,
    });
    var byRole = {};
    plan.rows.forEach(function (r) { byRole[r.role] = (byRole[r.role] || 0) + r.targetPct; });
    var eqKeys = PRESET_EQUITY_KEYS[account.id] || [];
    var stockPct = 0;
    eqKeys.forEach(function (k) { stockPct += Number(targets.weights[k]) || 0; });
    return {
      preset: preset, account: account, strategy: targets.strategy, meta: targets.meta,
      ruleText: presetRuleText(targets.strategy), bandPp: targets.bandPp, c6: targets.c6,
      weights: targets.weights, k75: targets.k75, byRole: byRole, stockPct: presetRound(stockPct, 4), nonStockPct: presetRound(100 - stockPct, 4),
      plan: plan, contrib: c, fxRate: fxRate, fxAsOf: fxAsOf, fxBlock: fxStaleNote, taxYear: taxYear, ytd: ytd,
    };
  }
  /** 운영 전략을 보는데 시세 자료가 없을 때 — 폐기한 L0 비중으로 넘어가지 않고 비워 둔다. */
  function presetMissingHtml() {
    return '<p class="note warn"><b>시세 자료를 읽지 못했습니다.</b> 이 전략의 목표 비중과 주문은 계산하지 않았습니다. 연결을 확인하고 새로고침하세요. 입력한 보유 수량은 그대로 있습니다.</p>';
  }
  /** 매수 잠금 — 사용자가 켠 두 가지(매매 전 5문항의 '예' · 급락장 대응 가이드). 어느 전략을 보든 똑같이 적용한다. */
  function buyLockReason() {
    if (!model || !model.decision || !model.decision.buyLocked) return '';
    var why = [];
    if (model.stopList && model.stopList.buyLocked) why.push('매매 전 5문항에 "예"가 있음');
    var ev = unexpired(state.evacuation);
    if (ev && ev.active) why.push('급락장 대응 가이드 켜짐' + (ev.expiresAt ? '(~' + ev.expiresAt + ')' : ''));
    return why.join(' · ') || '매수 잠금';
  }
  function presetMeasured(accountId) {
    if (!STRATEGY_COMPARE || !STRATEGY_COMPARE.perAccount) return null;
    var st = presetAccountStrategy(strategyPreset, accountId);
    var a = STRATEGY_COMPARE.perAccount[accountId];
    return a && a[st] ? { strat: st, data: a[st] } : null;
  }
  function presetDriftNoteHtml() {
    return '<p class="note warn sp-drift"><b>한국 ISA 드리프트 주의</b> — 목표는 코어 <b>51.25%</b> · 총주식 <b>75%</b> · 비주식 <b>25%</b>지만, 지금 주문표 규칙의 실측에서 <b>' + esc(krDriftText()) + '</b>였습니다. ' +
      (stockCapOn()
        ? '총주식 75% 상한은 매달 주문할 때 한 번 맞추므로 그 사이에는 넘을 수 있습니다.'
        : '주식 75% 는 목표 비중에만 적용합니다(2026-12-31 확정). 종목마다 밴드 ±5%p 안이면 총주식이 75%를 넘어도 팔지 않습니다.') +
      ' 무관리형이 아닙니다.</p>';
  }
  function strategyBarHtml() {
    var p = currentPresetDef();
    var isDef = p.id === defaultStrategyPreset;
    var defP = presetById(defaultStrategyPreset);
    var btns = STRATEGY_PRESETS.map(function (x) {
      var on = x.id === p.id;
      var pinned = x.id === defaultStrategyPreset;
      return '<button type="button" class="sp-btn' + (on ? ' on' : '') + (pinned ? ' is-default' : '') + '" data-preset="' + esc(x.id) + '" aria-pressed="' + String(on) + '"' +
        (pinned ? ' aria-description="저장된 기본 전략"' : '') + '>' +
        (pinned ? '<span class="sp-pin" aria-hidden="true">★</span> ' : '') + esc(x.short) + '</button>';
    }).join('');
    var acc = accountDef();
    var accStrat = presetAccountStrategy(p.id, acc ? acc.id : tab);
    var actions = isDef ? '' :
      ' <button type="button" class="sp-set-default" data-set-default="' + esc(p.id) + '">기본값으로 설정</button>' +
      ' <button type="button" class="sp-reset" data-preset="' + esc(defaultStrategyPreset) + '" title="저장된 기본 전략: ' + esc(defP.label) + '">기본값으로 돌아가기</button>';
    return (
      '<div class="sp-head"><span class="sp-eyebrow">전략 선택 · 운영 2개</span>' +
      '<span class="sp-badge' + (isDef ? '' : ' on') + '">' + esc(presetStatusText(p.id)) + '</span></div>' +
      '<div class="sp-tabs" role="group" aria-label="전략 프리셋 선택">' + btns + '</div>' +
      '<p class="sp-summary">' + p.summary + actions + '</p>' +
      '<p class="sp-acc">지금 보는 계좌 ' + esc(acc ? accountLabel(acc) : '') + ' 적용: <b>' + esc(PRESET_STRATEGY_META[accStrat].label) + '</b> — ' + esc(presetRuleText(accStrat)) + '</p>' +
      (p.id === 'allstatic-def10-k75' ? '<p class="note warn sp-drift">' + esc(presetDriftBrief()) + '</p>' : '')
    );
  }
  function presetQuick30Html(pv) {
    var m = model;
    var season = regimeSeasonWord(m.regime);
    var grade = String(m.regime.label).replace(/^[^()]*/, '').replace(/[()]/g, '');
    var fixed = Boolean(pv.meta && pv.meta.fixed);
    /* 완전 고정형은 계절 신호를 쓰지 않는다 — 제목부터 '계절 신호 미적용'을 밝힌다. */
    var title = fixed
      ? (pv.strategy === 'A_B5_K75' ? '완전 고정형 · 계절 신호 미적용' : '고정 비중 · 계절 신호 미적용')
      : season + (grade ? '(' + grade + ')' : '') + ' 국면 · 계절 신호 적용';
    var roleKeys = ['CORE', 'CYCLE', 'DEFENSE', 'TACTICAL', 'OVERLAY'];
    var roleLine = roleKeys
      .filter(function (k) { return pv.byRole[k] != null && pv.byRole[k] > 0.0001; })
      .map(function (k) { return k + ' ' + pct(pv.byRole[k], 1); })
      .join(' · ');
    var top3 = pv.plan.rows
      .slice()
      .sort(function (a, b) { return b.targetPct - a.targetPct; })
      .slice(0, 3)
      .map(function (r) { return esc(etfShortName(r.etf)) + ' ' + pct(r.targetPct, 1); })
      .join(' · ');
    var pl = pv.plan;
    var g = freshGateNow();
    var masked = Boolean(g && g.mask);
    var reviewNames = pl.rows.filter(function (r) { return r.sellReview; }).map(function (r) { return etfShortName(r.etf); });
    var rebalText;
    var lock = buyLockReason();
    if (lock) {
      rebalText = '<b>매수 잠금</b> — ' + esc(lock) + ' · 이번 달 매수 수량을 내지 않습니다' + (reviewNames.length ? ' · 매도 검토 ' + reviewNames.map(esc).join(', ') : '');
    } else if (pl.empty) {
      rebalText = '<b>보유 없음</b> — 신규 현금 ' + esc(money(pv.contrib.amount)) + '로 첫 매수 ' + pl.buyCount + '종목 (밴드 ±' + pv.bandPp + '%p)';
    } else if (masked) {
      rebalText = '<b>주문 수량 보류</b> — ' + esc(g.state === 'unknown' ? '거래일 달력 미확인' : g.state === 'wait' ? '자동수집 반영 대기' : '데이터 낡음') +
        ' · ' + heldWord(pl) + ' ' + pl.sellReviewCount + '종목' + (reviewNames.length ? '(' + reviewNames.map(esc).join(', ') + ')' : '') + ' · 적립금 배분 후 비중은 가격과 무관';
    } else if (pl.rebal.needed) {
      rebalText = '<b>리밸런싱 필요</b> — 밴드 ±' + pv.bandPp + '%p 초과 ' + pl.rebal.count + '종목 (매수 ' + pl.buyCount + ' · 매도 ' + pl.sellCount + ' · ' + heldWord(pl) + ' ' + pl.sellReviewCount + '종목' + (reviewNames.length ? ' ' + reviewNames.map(esc).join(', ') : '') + ' · ' + SELL_RULES[pl.rule].label + ' 규칙)' +
        (pl.noTradeNote ? '<span class="q30-dim">' + esc(pl.noTradeNote) + '</span>' : '');
    } else {
      rebalText = '밴드 ±' + pv.bandPp + '%p 안 — <b>리밸런싱 불필요</b> (최대 차이 ' + pl.rebal.maxAbs.toFixed(1) + '%p) · 매도 보류 0종목' +
        (pl.noTradeNote ? '<span class="q30-dim">' + esc(pl.noTradeNote) + '</span>' : '');
    }
    var gateLine = g ? '<li class="q30-fg"><span class="q30-k">신선도</span><span class="q30-fg-line ' + freshGateClass(g) + '">' + esc(g.headline) + (g.reasons.length ? ' — ' + esc(g.reasons[0]) : '') + '</span></li>' : '';
    var defenseText;
    if (pv.strategy === 'K75_Core45' && pv.k75) {
      var k = pv.k75;
      var coreOk = k.coreAfter >= 45 - 1e-6;
      var stockOk = k.stockAfter <= 75 + 1e-6;
      var nonOk = k.nonStockAfter >= 25 - 1e-6;
      defenseText =
        '<b>K75_Core45 — 코어 45% 사수 · 주식 75% 목표</b>' +
        (k.coreFloorApplied ? ' · 이번 달 코어 45% 하한 <b>발동</b>' : ' · 이번 달 코어 하한 여유') +
        (k.stockCapApplied ? ' · 이번 달 주식 75% 목표 <b>반영</b>' : ' · 주식 목표 여유') +
        ' (C6 상한 ' + esc(String(k.c6Cap)) + '% · CYCLE 35% 상한 ' + (k.cycleCapped ? '발동' : '여유') + ')' +
        '<span class="q30-dim">코어 ' + pct(k.coreAfter, 1) + ' ≥ 45% ' + (coreOk ? '✓' : '✗') +
        ' · 주식 ' + pct(k.stockAfter, 1) + ' ≤ 75% ' + (stockOk ? '✓' : '✗') +
        ' · 안전자산 ' + pct(k.nonStockAfter, 1) + ' ≥ 25% ' + (nonOk ? '✓' : '✗') +
        ' (KOFR ' + pct(k.kofr, 1) + ' + 국고채3년 ' + pct(k.bond, 1) + ')</span>';
    } else if (pv.strategy === 'A_B5_K75') {
      var dk = pv.k75 || {};
      defenseText =
        '<b>A_B5_K75 — 완전 고정형 · 계절 신호 미적용 · 코어 51.25% 고정 · 주식 75% 목표·비주식 25%</b>' +
        ' (C6 OFF · 밴드 ±' + pv.bandPp + '%p)' +
        '<span class="q30-dim">목표 코어 ' + pct(dk.coreAfter == null ? 51.25 : dk.coreAfter, 2) + ' · 총주식 ' + pct(dk.stockAfter == null ? 75 : dk.stockAfter, 2) + ' · 비주식 ' + pct(dk.nonStockAfter == null ? 25 : dk.nonStockAfter, 2) +
        ' — 목표 비중 기준 · 지금 주문표 규칙의 실측에서 ' + esc(krDriftText()) + '(무관리형 아님)</span>';
    } else if (pv.strategy === 'A_B5' || pv.strategy === 'A_B5_Def10') {
      defenseText = '<b>' + esc(pv.meta.label) + '</b> — ' + esc(pv.ruleText) + '<span class="q30-dim">완전 고정형 · 계절 신호 미적용 · C6 OFF(규칙상 미적용) · 밴드 ±' + pv.bandPp + '%p</span>';
    } else {
      defenseText = esc(pv.ruleText);
    }
    /* 전략 실측 — 기본 전략은 '지금 주문표 규칙'으로 잰 값을 보여 준다. 예전에는 규칙이 다른 옛 엔진 값(매달 75% 상한 점검·전량 매도)이 나와
     *  바로 아래 주문표의 실측 카드와 숫자가 달랐다. ① Dual-K75 는 주문표 실측이 없어 옛 엔진 값이라고 밝힌다. */
    var now = pv.preset.id === 'allstatic-def10-k75' ? measuredAccount(pv.account.id) : null;
    var bench = now ? null : presetMeasured(pv.account.id);
    var benchHtml = '';
    if (now) {
      var lim = mddLimit(pv.account.id);
      benchHtml =
        '<p class="q30-bench"><span class="q30-bench-t">전략 실측 (지금 주문표 규칙 — ' + esc(HYBRID_SELL_MEASURED.modes[measuredMode()].short) + ')</span> ' +
        esc(pv.preset.label) + ' · 이 계좌 ' + esc(pv.strategy) + ' — TWR <b>' + pct1(now.cagr) + '</b> · ' + (pv.account.id === 'us-direct' ? '세후 XIRR' : 'XIRR(ISA세 전)') + ' <b>' + pct1(now.xirrAfterTax) + '</b> · MDD <b>' + pct1(now.mdd) + '</b> · 세후 최종 <b>' + esc(btMoneyCompact(now.takeHome, pv.account.currency)) + '</b>' +
        (lim && Math.abs(now.mdd) > lim ? ' <b class="down">감내선 ' + lim + '%를 넘습니다</b>' : '') +
        '<span class="q30-bench-n">' + esc(now.start) + '~' + esc(now.end) + ' · 주문표 함수를 매달 첫 거래일 종가에 그대로 집행한 결과 · ISA 만기세 일반형(계좌별 200만원 공제) 반영 · 1인 1계좌·납입한도 미반영</span></p>';
    } else if (bench && bench.data) {
      var d = bench.data;
      var cur = pv.account.currency;
      var isIsa = pv.account.id !== 'us-direct';
      var afterTake = d.postIsaTaxTakeHomeGeneral != null ? d.postIsaTaxTakeHomeGeneral : d.afterTax;
      var xirrLabel = isIsa ? 'XIRR(ISA세 전)' : '세후 XIRR';
      benchHtml =
        '<p class="q30-bench"><span class="q30-bench-t">전략 실측 (' + (isIsa ? 'ISA 만기세 9.9% 반영' : '미국 직투 22% 수정 세금') + ')</span> ' +
        esc(pv.preset.label) + ' · 이 계좌 ' + esc(bench.strat) + ' — TWR <b>' + pct1(d.cagr) + '</b> · ' + xirrLabel + ' <b>' + pct1(d.xirrAfterTax) + '</b> · MDD <b>' + pct1(d.mdd) + '</b> · 세후 최종 <b>' + esc(btMoneyCompact(afterTake, cur)) + '</b>' +
        '<span class="q30-bench-n">' + esc(d.window.start) + '~' + esc(d.window.end) + ' · ISA 만기세 일반형(계좌별 200만원 공제) 반영 · 상대 비교용(1인 1계좌·납입한도 미반영) · 옛 엔진 실측(밴드 초과 전량 매도 · 매달 75% 상한 점검)이라 지금 주문표의 매도 규칙과 다릅니다</span></p>';
    }
    var driftHtml = pv.strategy === 'A_B5_K75' ? presetDriftNoteHtml() : '';
    return (
      '<div class="q30-inner q30-preset">' +
      '<div class="q30-head"><div><div class="q30-eyebrow">30초 판단 · ' + esc(pv.strategy) + (presetIsSavedDefault(pv.preset.id) ? '' : ' · 미리보기') + '</div><h2 class="q30-title">' + esc(title) + '</h2></div>' +
      '<span class="q30-badge preset">' + esc(presetBadgeText(pv.preset)) + '</span></div>' +
      '<p class="q30-weight">전략 목표 비중 — ' + esc(roleLine) +
      '<span class="q30-dim">주식 비중 <b>' + pct(pv.stockPct, 1) + '</b> (비주식 ' + pct(pv.nonStockPct, 1) + ') · 상위 ' + top3 + '</span></p>' +
      '<ul class="q30-why">' +
      '<li><span class="q30-k">전략</span><span>' + esc(pv.preset.label) + ' — 이 계좌 <b>' + esc(pv.meta.label) + '</b> · 밴드 ±' + pv.bandPp + '%p · C6 ' + (pv.c6 ? 'ON' : 'OFF') + ' · 계절 신호 ' + (fixed ? '미적용' : '적용') + '</span></li>' +
      gateLine +
      '<li><span class="q30-k">리밸런싱</span><span>' + rebalText + '</span></li>' +
      '<li><span class="q30-k">방어 상태</span><span>' + defenseText + '</span></li>' +
      '</ul>' +
      driftHtml +
      benchHtml +
      '</div>'
    );
  }
  /* v48 — '주문 규칙 = 실측 규칙' 일치 카드: 앱 주문표 함수(buildHybridSellPlan)를 매월 그대로 집행한 결과를 규칙별로 나란히.
   *  ✓ 는 지금 고른 규칙(fixtures/decisions.json). 감내선을 넘은 칸은 ⚠ 로 표시한다. */
  function hybridMeasuredCardHtml() {
    var D = HYBRID_SELL_MEASURED;
    if (!D || !D.plan || !D.plan.summary) return '';
    var P = D.plan.summary, E = D.engine && D.engine.summary ? D.engine.summary : null;
    var now = measuredMode();
    var over = function (v, id) { var l = mddLimit(id); return l && Math.abs(v) > l ? ' <span title="감내선 ' + l + '% 초과">⚠</span>' : ''; };
    var trs = ['none', 'full', 'hybrid', 'hybridCap'].map(function (k) {
      var s = P[k]; if (!s) return '';
      return '<tr class="hm-row' + (k === now ? ' on' : '') + '"><th>' + esc(s.short) + (k === now ? ' ✓' : '') + '</th>' +
        '<td>' + pct1(s.cagr) + '</td><td>' + pct1(s.mddFull) + over(s.mddFull, 'integrated') + '</td><td>' + pct1(s.mddCommon) + over(s.mddCommon, 'integrated') + '</td>' +
        '<td>' + pct1(s.mddKospiIsa) + over(s.mddKospiIsa, 'kospi-isa') + '</td><td>' + pct1(s.mddUsDirect) + '</td>' +
        '<td>' + (s.turnoverFull == null ? '—' : s.turnoverFull.toFixed(1) + '%') + '</td>' +
        '<td>' + (s.realizedTaxKrw > 0 ? esc(wonShort(s.realizedTaxKrw)) : '0원') + '</td></tr>';
    }).join('');
    var from = now === 'none' ? 'hybrid' : 'none';
    var a = P[from], b = P[now];
    var delta = a.short + ' → ' + b.short + ': 한국 ISA MDD ' + pct1(a.mddKospiIsa) + ' → ' + pct1(b.mddKospiIsa) +
      ' · 통합 MDD(2017~) ' + pct1(a.mddCommon) + ' → ' + pct1(b.mddCommon) +
      ' · 통합 MDD(전 기간) ' + pct1(a.mddFull) + ' → ' + pct1(b.mddFull) +
      ' · 연 회전율 ' + a.turnoverFull.toFixed(1) + '% → ' + b.turnoverFull.toFixed(1) + '%';
    var badKr = mddLimit('kospi-isa') && Math.abs(b.mddKospiIsa) > mddLimit('kospi-isa');
    var badAll = mddLimit('integrated') && Math.max(Math.abs(b.mddFull), Math.abs(b.mddCommon)) > mddLimit('integrated');
    var limitNote = badKr || badAll
      ? '<p class="note warn hm-limit">지금 고른 규칙은 과거 실측에서 ' + [badKr ? '한국 ISA 감내선 ' + mddLimit('kospi-isa') + '%' : '', badAll ? '통합 감내선 ' + mddLimit('integrated') + '%' : ''].filter(Boolean).join('와 ') + '를 넘었습니다.</p>'
      : '';
    var drift = measuredAccount('kospi-isa') && measuredAccount('kospi-isa').drift;
    var capNote = drift && P.hybridCap && now !== 'none'
      ? '<p class="note hm-note">주식 75% 는 ' + (stockCapOn() ? '상한으로 지켜 보유에도 적용 중입니다' : '목표로만 두며(2026-12-31 확정) 보유에는 상한으로 강제하지 않습니다') + '. 지금 규칙의 실측에서 한국 ISA 총주식은 ' + Math.round((drift.daysStockAbove75 / drift.days) * 100) + '%의 날에 75%를 넘었고 최대 ' + drift.stockMax.toFixed(1) + '%였습니다.' +
        (stockCapOn() ? '' : ' 보유에도 상한을 지키게 한 결과가 ‘' + esc(P.hybridCap.short) + '’ 줄입니다(한국 ISA 연수익 ' + pct1(b.accountCagr['kospi-isa']) + ' → ' + pct1(P.hybridCap.accountCagr['kospi-isa']) + ').') + '</p>'
      : '';
    var engNote = E && E.full
      ? '<p class="note hm-note hm-eng">참고 — 옛 엔진 실측(2026-12-24 · 새 현금을 부족한 종목부터 배분 · 매달 75% 상한 점검) 전 계좌 매도: TWR ' + pct1(E.full.cagr) +
        ' · MDD 전기간 ' + pct1(E.full.mddFull) + ' · 2017~ ' + pct1(E.full.mddCommon) + ' · 한ISA ' + pct1(E.full.mddKospiIsa) + '. 3번 탭 전략 비교 카드가 이 값입니다. 주문표는 밴드 안 종목을 목표 비율대로 사므로 통합 수익과 통합 낙폭이 모두 조금 큽니다.</p>'
      : '';
    var meta = D.meta || {};
    var ctl = P.hybrid.usDirectControl && P.hybrid.usDirectControl.full;
    var heldNote = SELL_RULES[sellRuleId()].measured === 'hybrid' && ctl && ctl.blockedCount
      ? '<p class="note hm-note">미국 직투는 공제 한도가 계좌 크기에 비해 작아 매도가 자주 막힙니다. 이 실측에서 한 주도 못 팔고 보류한 것이 ' + ctl.blockedCount + '번, 일부만 판 것이 ' + ctl.cappedCount + '번입니다. 그래서 미국 직투의 낙폭은 무매도와 거의 같습니다(' + pct1(P.none.mddUsDirect) + ' → ' + pct1(P.hybrid.mddUsDirect) + ').</p>'
      : '';
    return '<div class="hm-card" id="hybrid-measured">' +
      '<p class="hm-title"><b>주문 규칙 = 실측 규칙</b> — 이 앱의 주문표 함수를 매월 첫 거래일 종가에 그대로 집행해 잰 결과 (지금 규칙 <b>' + esc(b.short) + '</b> · ' + esc(meta.endDate || '') + ' 종료)</p>' +
      '<div class="hm-tbl-wrap" tabindex="0" role="region" aria-label="옆으로 넘겨 보는 표"><table class="tbl hm-tbl"><thead><tr><th>규칙</th><th>TWR</th><th>MDD 전기간</th><th>MDD 2017~</th><th>한국 ISA</th><th>미국 직투</th><th>연 회전율</th><th>예상 양도세(실현)</th></tr></thead><tbody>' + trs + '</tbody></table></div>' +
      limitNote +
      '<p class="note hm-delta">' + esc(delta) + '</p>' +
      '<p class="note hm-note">무매도 = 적립금 배분만. 전 계좌 매도 = 공제 한도 없이 밴드 초과분을 전량 매도(미국 직투는 그해 순이익에서 250만원을 뺀 나머지에 22% 과세). 하이브리드 = 한국 ISA·미국 ISA는 목표 비중까지 매도(비과세·손익통산), 미국 직투는 연 250만원 양도차익 공제 안에서만 매도 — 한도 초과분과 평균단가·매입 환율이 없는 종목은 보류. ⚠ 는 감내선(통합 ' + (mddLimit('integrated') || '—') + '% · 한국 ISA ' + (mddLimit('kospi-isa') || '—') + '%) 초과. ' + esc(meta.dataFile || '') + ' 데이터.</p>' +
      capNote +
      heldNote +
      engNote +
      '</div>';
  }
  function presetSideTag(side) {
    var cls = side === '매수' ? 'buy' : side === '매도' ? 'sell' : side === '검토' ? 'review' : 'keep';
    return '<span class="po-side ' + cls + '">' + esc(side) + '</span>';
  }
  /* 주문 행 — 신선도 게이트가 낡음(stale/wait/unknown)이면 수량·금액을 '—'로 가린다(mask). 매도 검토 배지는 수량에 의존하지 않는다. */
  function presetOrderRowHtml(r, mask) {
    var g = freshGateNow();
    var masked = mask == null ? Boolean(g && g.mask) : Boolean(mask);
    var isReview = Boolean(r.sellReview);
    var diffTxt = (r.diffPp >= 0 ? '+' : '−') + Math.abs(r.diffPp).toFixed(1) + '%p';
    var qtyTxt = r.side === '유지' ? '—' : fmtQty(r.qty) + '주';
    var amtTxt = r.side === '유지' ? '—' : money(r.amount);
    var locked = r.side === '매수' ? buyLockReason() : '';
    var nums = locked
      ? '<span class="po-nums pending"><b>잠금</b><em>—</em></span>'
      : masked
      ? '<span class="po-nums pending"><b>—</b><em>—</em></span>'
      : '<span class="po-nums"><b>' + esc(qtyTxt) + '</b><em>' + esc(amtTxt) + '</em></span>';
    var why = locked ? '매수 잠금 — ' + locked : masked ? '신선도 확인 후 수량 확정 (밴드 ±' + (r.bandPp != null ? r.bandPp : '') + '%p ' + diffTxt + ')' : r.reason;
    /* v48 하이브리드 — 매도 보류(평단 누락·공제 한도 초과)는 '왜 보류했는지'를, 부분 매도는 남은 보류분을 적는다. */
    var badgeSub = r.sellHold
      ? '자동 매도 주문 없음 · 보류 — ' + (r.holdReason || '') + ' (매도 수량을 만들지 않았습니다).'
      : r.hybridPartialSell
        ? (masked ? '공제 한도 안의 수량만 매도 주문 · 남은 수량은 신선도 확인 후 표시.' : '공제 한도 안의 수량만 매도 주문 · 나머지 ' + (r.hybridDeferredQty != null ? r.hybridDeferredQty : '—') + '주 보류.')
        : '자동 매도 주문 없음 · 매도는 직접 판단하세요.';
    /* 2027-01-02 P0 — 가린 화면에서는 보류 사유에 적힌 수량·손익(6.2658주·47.3746주 등)을 지운 문구를 쓴다. */
    var reviewTxt = masked ? (r.sellReviewReasonMasked || '매도 보류 — 신선도 확인 후 표시') : r.sellReviewReason;
    var badge = isReview && r.sellReviewReason
      ? '<span class="po-badge">' + esc(masked ? reviewTxt.replace(' · 자동 매도 주문은 만들지 않습니다', '') + ' · 배분 후 비중은 적립금 기준(가격 무관)' : r.sellReviewReason) + '</span>' +
        '<p class="po-why po-why-2">' + esc(badgeSub) + '</p>'
      : '';
    return (
      '<div class="' + (isReview ? 'po-row po-review' : 'po-row po-' + (r.side === '매수' ? 'buy' : r.side === '매도' ? 'sell' : 'keep')) + '">' +
      '<div class="po-top"><span class="po-name">' + esc(etfDisplayName(r.etf)) +
      '<span class="po-sub">' + esc(r.etf) + ' · ' + esc(r.role) + ' · 목표 ' + pct(r.targetPct, 1) + ' · 현재 ' + pct(r.currentPct, 1) + '</span></span>' +
      presetSideTag(isReview ? '검토' : r.side) + nums + '</div>' +
      '<p class="po-why">' + esc(why) + '</p>' + badge + '</div>'
    );
  }
  function presetContributionHtml() {
    var pv = presetView();
    if (!pv) return presetMissingHtml();
    var pl = pv.plan;
    var g = freshGateNow();
    var masked = Boolean(g.mask);
    /* 2026-12-27(D1) — 매수 잠금(5문항 '예' · 급락장 가이드)을 기본 전략 경로에도 적용한다.
     *  예전에는 L0 경로에만 걸려, 잠긴 상태에서도 이 주문표는 '매수 12종목'을 그대로 보여 줬다. */
    var buyLocked = Boolean(model && model.decision && model.decision.buyLocked);
    var active = pl.rows.filter(function (r) { return (r.side !== '유지' || r.sellReview) && !(buyLocked && r.side === '매수'); }).sort(function (a, b) { return b.amount - a.amount; });
    var keep = pl.rows.filter(function (r) { return r.side === '유지' && !r.sellReview; });
    var activeHtml = active.length
      ? active.map(function (r) { return presetOrderRowHtml(r, masked); }).join('')
      : '<p class="note">' + (pl.empty ? '보유 없음 — 목표 비중만 제시합니다. 이번 달 신규 현금을 넣으면 목표 비율대로 첫 매수 계획을 계산합니다.' : '이번 달은 밴드를 넘는 종목이 없고 넣을 신규 현금도 없어 ' + esc(pl.noTradeNote || '주문이 없습니다.') + '</p>');
    var keepHtml = keep.length
      ? '<details class="po-keep"><summary>유지 ' + keep.length + '종목 보기 (밴드 ±' + pv.bandPp + '%p 안)</summary>' + keep.map(function (r) { return presetOrderRowHtml(r, masked); }).join('') + '</details>'
      : '';
    var sumLine;
    if (buyLocked) {
      sumLine =
        '<b>매수 잠금</b> — 매수 대상 <b>' + pl.buyCount + '종목</b> 주문 보류(수량·금액 표시 안 함) · 매도 <b>' + (masked ? '—' : pl.sellCount + '종목 ' + esc(money(pl.sellTotal))) + '</b>' +
        (pl.sellReviewCount ? ' · ' + heldWord(pl) + ' <b>' + pl.sellReviewCount + '종목</b>' : '') +
        '<span class="q30-dim">신규 현금 ' + esc(money(pl.contribution)) + ' · 매매 전 5문항·급락장 가이드로 매수·비중확대 잠김(매도·축소는 허용) · 잠금 해제 후 주문표 표시</span>';
    } else if (masked) {
      sumLine =
        '매수 대상 <b>' + pl.buyCount + '종목</b> · 매도 대상 <b>' + pl.sellCount + '종목</b> · <b>금액 미확정(신선도 확인 후)</b>' +
        (pl.sellReviewCount ? ' · ' + heldWord(pl) + ' <b>' + pl.sellReviewCount + '종목</b>' : '') +
        '<span class="q30-dim">밴드 ±' + pv.bandPp + '%p · 신규 현금 ' + esc(money(pl.contribution)) + ' · 1단계 적립금 우선 배분 → 2단계 밴드 초과분 ' + (pl.rule === 'no-sell' ? '매도 검토 표시' : SELL_RULES[pl.rule].label === '하이브리드' ? '하이브리드 매도' : '매도') + '</span>';
    } else {
      sumLine =
        '매수 <b>' + pl.buyCount + '종목 ' + esc(money(pl.buyTotal)) + '</b> · 매도 <b>' + pl.sellCount + '종목 ' + esc(money(pl.sellTotal)) + '</b>' +
        (pl.reinvestTotal > 0.005 ? ' <span class="q30-dim">(매도 대금 재투자 ' + esc(money(pl.reinvestTotal)) + ')</span>' : '') +
        (pl.residual > 0.005 ? ' · 잔여 현금 <b>' + esc(money(pl.residual)) + '</b> <span class="q30-dim">' + esc(pl.residualNote) + '</span>' : '') +
        (pl.sellReviewCount ? ' · ' + heldWord(pl) + ' <b>' + pl.sellReviewCount + '종목</b>' : '') +
        (pl.cappedCount ? ' · 부분 매도 <b>' + pl.cappedCount + '종목</b>' : '') +
        (pl.cashLimited ? ' · 현금 한도로 매수 축소' : '') +
        '<span class="q30-dim">신규 현금 ' + esc(money(pl.contribution)) + ' · 투입 후 총평가 ' + esc(money(pl.totalAfter)) + ' · 밴드 ±' + pv.bandPp + '%p · 최소 주문금액 ' + (pl.minOrderAmount != null ? esc(money(pl.minOrderAmount)) : '미설정(거래단위 규칙만)') + ' · ' + esc(pv.preset.label) + ' / ' + esc(pv.strategy) + '</span>';
    }
    /* v48 — 공제·정책 한 줄: 과세 계좌(미국 직투)는 연 250만원 양도차익 공제 잔여, ISA 는 비과세·손익통산 안내. */
    var allowanceLine = '';
    if (pl.policy) {
      if (pl.policy.taxable) {
        var won0 = function (v) { return Math.round(Number(v) || 0).toLocaleString('ko-KR') + '원'; };
        var ytdNote = pv.ytd.status === 'past-year'
          ? '저장된 양도손익 ' + won0(pv.ytd.saved) + '은 ' + pv.ytd.year + '년 실적이라 ' + pv.taxYear.year + '년 계산에는 넣지 않았습니다.'
          : pv.ytd.status === 'unknown-year'
            ? '저장된 양도손익 ' + won0(pv.ytd.saved) + '에 연도가 없습니다. 이익이면 공제에서 빼고, 손실이면 무시했습니다. 계좌 입력을 열어 다시 저장하면 ' + pv.taxYear.year + '년 값으로 기록됩니다.'
            : '';
        /* 2027-01-02 P0 — 가린 화면에서는 이 계획이 만드는 실현손익·주문 후 공제 잔여·예상 양도세처럼 가격에서 계산된 값을 적지 않는다.
         *      기실현 양도손익·공제 잔여는 사용자가 입력한 값이라 그대로 둔다. */
        var planTaxTxt = masked
          ? ' · 이 계획의 실현손익·예상 양도세·주문 후 공제 잔여는 신선도 확인 후 표시'
          : ' → 이 계획 뒤 <b>' + esc(wonShort(pl.allowanceAfterKrw == null ? 0 : pl.allowanceAfterKrw)) + '</b>' +
            (pl.realizedGainKrw ? ' · 이 계획 실현손익 <b>' + (pl.realizedGainKrw > 0 ? '+' : '') + esc(wonShort(pl.realizedGainKrw)) + '</b>(환차익 포함)' : '') +
            (pl.taxUnknown ? ' · 예상 양도세 <b>계산하지 못함</b>(평균단가나 매입 환율이 없는 종목이 있음)' : pl.expectedTaxKrw > 0 ? ' · 예상 양도세 <b>' + esc(wonShort(pl.expectedTaxKrw)) + '</b>' : ' · 예상 양도세 <b>0원</b>' + (pl.rule === 'hybrid' ? '(한도 안 매도 · 초과분 보류)' : ''));
        allowanceLine = '<p class="note hm-allow">미국 직투 과세 계좌 — <b>' + pv.taxYear.year + '년</b>(국내 결제일 기준) 기실현 양도손익 <b>' + esc(wonShort(pl.ytdRealizedGainKrw || 0)) + '</b> · 연 250만원 양도차익 기본공제 잔여 <b>' + esc(wonShort(pl.allowanceBeforeKrw == null ? 0 : pl.allowanceBeforeKrw)) + '</b>' + planTaxTxt +
          ' · 지금 환율 ' + (pv.fxRate ? Number(pv.fxRate).toLocaleString('ko-KR') + '원/달러(r39-fx 계열)' : '없음' + (pl.rule === 'hybrid' ? ' — 매도 보류' : '')) + '</p>' +
          (ytdNote ? '<p class="note warn hm-ytd">' + esc(ytdNote) + '</p>' : '') +
          (!masked && pl.sellCount > 0 ? '<p class="note hm-ytd">주문을 실제로 냈다면 계좌 입력의 ' + pv.taxYear.year + '년 양도손익을 <b>' + won0(pl.ytdRealizedAfterKrw) + '</b>으로 고쳐 두세요. 평균단가로 어림한 값입니다. 증권사가 먼저 산 주식부터 판 것으로(선입선출) 신고하면 실제 차익이 더 클 수 있으니, 주문 전에 증권사 앱의 양도소득 조회와 맞춰 보세요.</p>' : '');
      } else {
        allowanceLine = '<p class="note hm-allow">' + esc(pl.policy.note) + (pl.rule === 'no-sell' ? ' — 지금 규칙은 팔지 않습니다.' : ' — 밴드 초과분은 목표 비중까지 매도 주문을 만들고(양도세 0원 · 손익통산), 매도 대금은 부족 종목에 재투자합니다.') +
          (pl.stockCapCut > 0 ? ' 주식 합계 상한 ' + pl.stockCapPct + '%를 맞추느라 ' + esc(money(pl.stockCapCut)) + '만큼 주식을 줄였습니다.' : '') + '</p>';
      }
    }
    var bandLine = pl.noTradeNote && !pl.empty ? '<p class="note bandline">' + esc(pl.noTradeNote) + '</p>' : '';
    var maskedNote = masked
      ? '<p class="note warn">수량·금액·잔여 현금은 데이터가 최신이 되면 표시됩니다. 목표 비중·구성은 그대로입니다. 거래일 달력 미확인 시에도 같은 방식으로 가립니다.</p>'
      : '';
    /* 매도 규칙 안내 — 규칙이 바뀌면 문구도 함께 바뀐다(fixtures/decisions.json) */
    var step1 = '1단계 새 현금·보유 현금 배분(적립금 우선 배분) — 밴드 아래로 벗어난 종목은 목표까지, 밴드 안 종목은 목표 비율대로 삽니다. 밴드 위로 벗어난 종목에는 넣지 않습니다. → 2단계 그래도 밴드 ±' + pv.bandPp + '%p를 넘는 초과보유는 ';
    var ruleNote = pl.rule === 'two-way'
      ? '<b>매도 규칙 — 전 계좌 매도(안 A)</b>: ' + step1 + '<b>세 계좌 모두 목표 비중까지 매도</b>합니다. 미국 직투는 연 250만원을 넘는 이익에 양도세 22%가 붙습니다.'
      : pl.rule === 'no-sell'
        ? '<b>매도 규칙 — 무매도(안 B)</b>: ' + step1 + '<b>팔지 않고 매도 검토로만 표시</b>합니다. 언제 얼마나 팔지는 직접 정해야 합니다.'
        : '<b>하이브리드 매도 규칙 v48 (hybrid-sell-v1)</b>: ' + step1 + '<b>한국 ISA·미국 ISA는 목표 비중까지 매도</b>(비과세·손익통산), <b>미국 직투는 연 250만원 양도차익 기본공제 안에서만 매도</b>하고 초과분은 보류합니다. 평균단가나 매입 환율이 없는 과세 종목은 매도 보류.' +
          (stockCapOn() ? ' 한국 ISA는 주식 합계가 75%를 넘으면 넘은 만큼 더 팝니다.' : '');
    var lockedNote = buyLocked
      ? '<p class="note warn po-lock">지금은 매매 전 5문항·급락장 가이드로 매수·비중확대를 잠근 상태입니다(' + esc(buyLockReason()) + ') — 이번 달 신규 현금 매수 주문은 표시하지 않습니다(매도·축소만 허용' + (pl.reinvestTotal > 0.005 ? ' · 매도 대금은 재투자하지 말고 현금으로 두세요' : '') + '). 매수 잠금을 풀면 같은 조건으로 다시 계산됩니다.</p>'
      : '';
    return (
      '<p class="note warn po-note"><b>' + esc(presetBadgeText(pv.preset)) + '</b> — ' + esc(presetRuleText(pv.strategy)) + ' · ' + ruleNote + '</p>' +
      (pv.strategy === 'A_B5_K75' ? presetDriftNoteHtml() : '') +
      lockedNote +
      maskedNote +
      '<div class="po-sum">' + sumLine + '</div>' +
      allowanceLine +
      bandLine +
      '<div class="po-list">' + activeHtml + '</div>' + keepHtml +
      '<p class="note">' + (pl.empty ? '계좌가 비어 있어(보유 없음) 목표 비중만 제시합니다. 신규 현금을 넣으면 목표 비율대로 첫 매수 계획을 계산합니다. ' : '현재 보유·현금(입력값)과 신규 현금을 합쳐 계산했습니다. ') +
      '수수료·세금·환율은 빼고 계산한 계획 예시라 실제 주문 수량·금액과 다를 수 있습니다. 입력한 신규 현금은 이 기기에 저장됩니다.</p>' +
      hybridMeasuredCardHtml()
    );
  }

  /* ① 30초 판단 카드 — 이번 달 실행 비중 1줄 + 근거 3줄 + 정적 벤치마크 대비 1줄. */
  function quick30Html() {
    if (presetPreviewActive()) {
      var pv = presetView();
      return pv ? presetQuick30Html(pv) : '<div class="q30-inner q30-preset"><h2 class="q30-title">판단 보류</h2>' + presetMissingHtml() + '</div>';
    }
    var m = model;
    var account = accountDef();
    var ch = weightChangeInfo(account);
    var season = regimeSeasonWord(m.regime);
    var grade = String(m.regime.label).replace(/^[^()]*/, '').replace(/[()]/g, '');
    var title = season + (grade ? '(' + grade + ')' : '') + ' 국면';
    var rows = m.gates.rows;
    var roleKeys = ['CORE', 'CYCLE', 'DEFENSE', 'TACTICAL', 'OVERLAY'];
    var byRole = {};
    rows.forEach(function (r) { byRole[r.role] = (byRole[r.role] || 0) + (Number(r.execPct) || 0); });
    var roleLine = roleKeys
      .filter(function (k) { return byRole[k] != null; })
      .map(function (k) { return k + ' ' + (byRole[k] || 0).toFixed(1) + '%'; })
      .join(' · ');
    var top3 = rows
      .slice()
      .sort(function (a, b) { return (Number(b.execPct) || 0) - (Number(a.execPct) || 0); })
      .slice(0, 3)
      .map(function (r) { return esc(etfShortName(r.etf)) + ' ' + pct(r.execPct, 1); })
      .join(' · ');
    var frozenEmpty = ch.frozen && ch.totalExec < 0.05;
    var weightHtml = frozenEmpty
      ? '<b>WATCH</b> — 이번 달 신규 확대 보류(실행 목표는 ' + (hasHoldings(account) ? '보유 비중 유지' : '현재 비중 0% 고정') + ')'
      : '이번 달 실행 비중 — ' + esc(roleLine) + '<span class="q30-dim">상위 ' + top3 + '</span>';

    /* 근거 ① 데이터 기준일·신선도 (미국/한국 기준일) */
    var usA = MCB && MCB.accounts && MCB.accounts['us-direct'];
    var krA = MCB && MCB.accounts && MCB.accounts['kospi-isa'];
    var q = m.dataQuality.quality;
    var qWord = q === 'HIGH' ? '좋음' : q === 'MEDIUM' ? '보통(일부 지표 오래됨)' : q === 'LOW' ? '낮음(판단 신뢰 주의)' : String(q || '—');
    var dqRows = (m.dataQuality && m.dataQuality.rows) || [];
    var watchN = dqRows.filter(function (r) { return r.status === 'WATCH'; }).length;
    var staleN = dqRows.filter(function (r) { return r.status === 'STALE' || r.status === 'DATE INPUT'; }).length;
    var fresh = freshNotice();
    var dataLine =
      '가격 기준일 미국 <b>' + esc(usA ? usA.end : '—') + '</b> · 한국 <b>' + esc(krA ? krA.end : '—') + '</b> · 판정 기준월 <b>' + esc(verdictMonth()) + '</b> · 지표 신선도 <b>' + esc(qWord) + '</b>' +
      (watchN ? ' (' + watchN + '개 허용일 경과)' : '') +
      (staleN ? ' (' + staleN + '개 오래됨)' : '') +
      (fresh ? ' · ' + esc(fresh.text) : '');

    /* 근거 ② 한·미 경기 흐름 + 1번 판정 축 */
    var flow = cycleFlowLine();
    var axes = (m.macro.axisTable || [])
      .map(function (a) { return esc(a.label) + ' ' + (a.available ? signed(a.score, 0) : '—'); })
      .join(' · ');
    var flowHtml =
      (flow ? flow + ' <span class="q30-dim">(2번 탭 기준)</span>' : '2번 탭 경기 데이터 없음') +
      (axes ? ' · 1번 판정 축: ' + axes : '');

    /* 정적 벤치마크(4계절 단순평균) 대비 성과 1줄 */
    var bench = canonicalBench(account.id);
    var benchHtml = '';
    if (bench && bench.strategy.twr != null && bench.bench.twr != null) {
      var s = bench.strategy;
      var b = bench.bench;
      var dTwr = s.twr - b.twr;
      var dMdd = s.mdd == null || b.mdd == null ? null : s.mdd - b.mdd;
      benchHtml =
        '<p class="q30-bench"><span class="q30-bench-t">정적 벤치마크 대비</span> ' +
        'TWR <b>' + pct1(s.twr) + '</b> vs ' + pct1(b.twr) + ' (' + signed(dTwr, 1).replace('-', '−') + '%p)' +
        (dMdd == null ? '' : ' · MDD <b>' + pct1(s.mdd) + '</b> vs ' + pct1(b.mdd) + ' (' + (dMdd >= 0 ? '낙폭 ' + Math.abs(dMdd).toFixed(1) + '%p 작음' : '낙폭 ' + Math.abs(dMdd).toFixed(1) + '%p 큼') + ')') +
        ' · IRR ' + pct1(s.irr) + ' vs ' + pct1(b.irr) +
        '<span class="q30-bench-n">4계절 단순평균 고정(벤치마크 A) · ' + esc(String(bench.start).slice(0, 7)) + '~' + esc(bench.end) + ' · 세금·환율 반영 적립 시뮬레이션</span></p>';
    }

    var badge = ch.changed
      ? '<span class="q30-badge changed">비중 변경</span>'
      : '<span class="q30-badge same">지난달과 동일</span>';
    return (
      '<div class="q30-inner">' +
      '<div class="q30-head"><div><div class="q30-eyebrow">30초 판단</div><h2 class="q30-title">' + esc(title) + '</h2></div>' + badge + '</div>' +
      '<p class="q30-weight">' + weightHtml + '</p>' +
      '<ul class="q30-why">' +
      '<li><span class="q30-k">데이터</span><span>' + dataLine + '</span></li>' +
      '<li><span class="q30-k">한·미 경기</span><span>' + flowHtml + '</span></li>' +
      '<li><span class="q30-k">변동 사유</span><span>' + changeReasonHtml(ch) + '</span></li>' +
      '</ul>' +
      benchHtml +
      '</div>'
    );
  }

  function btMixList(mix) {
    return Object.keys(mix || {})
      .sort(function (x, y) { return mix[y] - mix[x]; })
      .map(function (k) { return '<span>' + esc(k) + ' <b>' + Number(mix[k]).toFixed(2).replace(/\.?0+$/, '') + '%</b></span>'; })
      .join('');
  }

  function btCompareBlock(c) {
    var s = c.strategy;
    var b = c.bench;
    var maxTwr = Math.max(Math.abs(Number(s.twr) || 0), Math.abs(Number(b.twr) || 0), 1);
    var wS = Math.max(4, Math.min(100, ((Number(s.twr) || 0) / maxTwr) * 100));
    var wB = Math.max(4, Math.min(100, ((Number(b.twr) || 0) / maxTwr) * 100));
    var amtTxt = c.currency === 'USD' ? '$' + Number(c.amount).toLocaleString('en-US') : Math.round(Number(c.amount) / 10000).toLocaleString('ko-KR') + '만원';
    var dTwr = s.twr == null || b.twr == null ? null : s.twr - b.twr;
    var dMdd = s.mdd == null || b.mdd == null ? null : s.mdd - b.mdd;
    var delta = [];
    if (dTwr != null) delta.push('TWR ' + signed(dTwr, 1).replace('-', '−') + '%p');
    if (dMdd != null) delta.push(dMdd >= 0 ? '낙폭 ' + Math.abs(dMdd).toFixed(1) + '%p 작음' : '낙폭 ' + Math.abs(dMdd).toFixed(1) + '%p 큼');
    return (
      '<div class="vs-acct" data-account="' + esc(c.id) + '">' +
      '<div class="vs-top"><b>' + esc(c.name) + '</b><span>' + esc(c.start) + ' ~ ' + esc(c.end) + ' (' + Number(c.years).toFixed(1) + '년) · 적립식 월 ' + esc(amtTxt) + ' · C6 ON</span></div>' +
      '<div class="vs-row vs-strategy"><span class="vs-k">내 전략 (세금·환율 반영)</span><span class="vs-track"><i style="width:' + wS.toFixed(1) + '%"></i></span><span class="vs-v">' + pct1(s.twr) + '</span></div>' +
      '<div class="vs-row vs-bench"><span class="vs-k">4계절 고정 평균 (벤치마크 A)</span><span class="vs-track"><i style="width:' + wB.toFixed(1) + '%"></i></span><span class="vs-v">' + pct1(b.twr) + '</span></div>' +
      '<p class="vs-metrics"><span>IRR <b>' + pct1(s.irr) + '</b> vs <b>' + pct1(b.irr) + '</b></span><span>MDD <b>' + pct1(s.mdd) + '</b> vs <b>' + pct1(b.mdd) + '</b></span>' +
      (delta.length ? '<span class="vs-delta">' + esc(delta.join(' · ')) + '</span>' : '') +
      '</p>' +
      '<details class="vs-details"><summary>정적 벤치마크 A 고정 비중 보기</summary><div class="vs-mix">' + btMixList(c.mix) + '</div></details>' +
      '</div>'
    );
  }

  /* ③ 내 전략 vs 정적 벤치마크 — 간이 전략 시뮬레이션 탭 최상단 1화면 비교 카드. */
  function btCompareCard() {
    if (!MCB || !MCB.accounts) return '';
    var ids = ['us-direct', 'us-isa', 'kospi-isa'];
    var got = {};
    var cards = ids
      .map(function (id) {
        var c = canonicalBench(id);
        if (!c) return MCB.accounts[id] ? '<div class="vs-acct vs-failed" data-account="' + id + '"><p class="note warn"><b>' + esc(accountLabel(MCB.accounts[id])) + '</b> — 비교를 계산하지 못했습니다. ' + esc(BENCH_CACHE.error[id] || '') + '</p></div>' : '';
        got[id] = c;
        return btCompareBlock(c);
      })
      .join('');
    if (!cards) return '';
    /* 세 계좌의 이유가 같으면 한 번만 적는다 */
    var endNotes = Object.keys(got).map(function (id) { return btEndNote(MCB.accounts[id], got[id].end); }).filter(function (t, i, all) { return t && all.indexOf(t) === i; });
    var us = got['us-direct'];
    var isa = got['us-isa'];
    var kr = got['kospi-isa'];
    var taxPct = us && us.taxRate ? Math.round(us.taxRate * 100) + '%' : '—';
    var capTxt = isa && isa.annualCap ? Math.round(isa.annualCap / 10000).toLocaleString('ko-KR') + '만원' : '—';
    return (
      '<section class="card bt-vs" id="bt-vs">' +
      '<h2>내 전략 vs 정적 벤치마크</h2>' +
      '<p class="note ref-note"><b>참고 — 오리지널 4계절(L0) 기준</b> · 현재 기본 전략 AllStatic-Def10-K75 와 ① Dual-K75 의 실측 비교는 바로 아래 <b>전략 비교</b> 카드가 기준입니다. 이 카드는 L0(국면 규칙 + C6) 참고 계산입니다.</p>' +
      '<p class="hint">계좌별 <b>세금·환율 반영 성과</b>를 <b>4계절 단순평균 고정(정적 벤치마크 A)</b>과 나란히 비교합니다. 내 전략 = 1번 탭 국면 규칙 + C6 4계층 위험 상한. 막대는 전략 자체 연평균 수익률(TWR), 아래 숫자는 내 돈 기준 연평균(IRR)·최대낙폭(MDD)이며 <b>앞이 내 전략, 뒤가 정적 벤치마크 A</b>입니다.</p>' +
      (endNotes.length ? '<p class="note bt-end">' + esc(endNotes.join(' ')) + '</p>' : '') +
      '<div class="vs-list">' + cards + '</div>' +
      '<p class="note">계산 근거 — <b>data/backtest.json</b> 실데이터를 각 계좌 기본 설정(적립식 · 기본 월 납입액 · 계좌 시작일 · C6 4계층 위험 상한 ON)으로 다시 계산했습니다. 전략과 정적 벤치마크에 같은 날짜·같은 금액·같은 거래비용·세금·환율을 적용했고, 정적 벤치마크는 위험 상한 없이 4계절 평균 비중을 고정해 적립한 결과입니다(더미 숫자 아님).</p>' +
      '<p class="note">세금·환율 — <b>미국 직투</b>: 달러 그대로 · 매도 실현차익 ' + esc(taxPct) + ' 과세 · 거래비용 ' + esc(String(us ? us.costBps : '—')) + 'bp / ' +
      '<b>미국 ISA(가정)</b>: 기초자산 달러 수익을 원/달러(KRW)로 원화 환산 · ISA 과세이연(연 납입한도 ' + esc(capTxt) + ') · 거래비용 ' + esc(String(isa ? isa.costBps : '—')) + 'bp / ' +
      '<b>한국 ISA(가정)</b>: 원화 그대로 · ISA 과세이연(연 납입한도 ' + esc(capTxt) + ') · 거래비용 ' + esc(String(kr ? kr.costBps : '—')) + 'bp. 배당은 수정종가 재투자(원천징수 미반영)입니다.</p>' +
      '</section>'
    );
  }

  function renderHero() {
    var m = model;
    var quality = m.dataQuality.quality;
    var pv = presetPreviewActive() ? presetView() : null;
    var v = verdict();
    /* 완전 고정형(계절 신호 미적용) 계좌는 오늘의 판단도 전략 기준으로 바꾼다. */
    if (pv && pv.meta && pv.meta.fixed) {
      if (pv.strategy === 'A_B5_K75') {
        v = { line: '한국 ISA 완전 고정 — 계절 신호 미적용', sub: '코어 069500 51.25% 고정 · 총주식 75% 목표 · 비주식 25% · ±5%p 밴드 · C6 OFF', tone: 'info' };
      } else if (pv.strategy === 'A_B5_Def10') {
        v = { line: '미국 직투 완충형 고정 — 계절 신호 미적용', sub: 'Def10 코어 45% · 섹터 7종 24.75% · SGOV 8.5% · IEF 10% · TLT 3% · GLD 8.75% · ±5%p 밴드 · C6 OFF', tone: 'info' };
      } else {
        v = { line: '고정 비중 — 계절 신호 미적용', sub: '4계절 평균 고정 · ±5%p 밴드 · C6 OFF', tone: 'info' };
      }
    }
    var lock = buyLockReason();
    if (presetPreviewActive() && !pv) v = { line: '시세 자료를 읽지 못해 판단을 보류합니다', sub: '연결을 확인하고 새로고침하세요.', tone: 'warn' };
    else if (pv && lock) v = { line: '오늘은 매수·비중확대를 잠그고, 줄이는 것만 검토하세요', sub: lock, tone: 'warn' };
    /* 19라운드 P0-1 — '자동 7 + 수동 3' 하드코딩 제거. 지금 계좌의 지표에서 센다(한국 ISA는 자동 0 + 수동 10). */
    var autoCount = m.macro.indicators.filter(function (i) { return i.auto; }).length;
    var manualCount = m.macro.indicators.length - autoCount;
    var countsText = m.macro.indicators.length ? ' · 자동 ' + autoCount + ' + 수동 ' + manualCount : ' · 수동 스냅숏';
    var qualityText =
      quality === 'LOW'
        ? '지표 날짜가 비어 판단을 멈췄어요'
        : quality === 'MEDIUM'
          ? '판정 기준월 ' + verdictMonth() + ' · 일부 지표 오래됨'
          : '판정 기준월 ' + verdictMonth() + countsText;
    var riskText = m.risk.pass ? '위험 점검 통과' : '위험 한도 ' + m.risk.failures.length + '개 초과';
    var confText =
      m.regime.agreement.ok && m.regime.gapPoints >= 15 ? '신뢰도 높음' : m.regime.agreement.count >= 2 ? '신뢰도 보통' : '신뢰도 낮음';
    var summary =
      '<span class="' + (quality === 'HIGH' ? '' : 'warnish') + '">' + qualityText + tip(dataTip()) + '</span>' +
      '<span class="' + (m.risk.pass ? '' : 'warnish') + '">' + riskText + tip(TIPS.risk) + '</span>' +
      '<span>' + confText + tip(TIPS.conf) + '</span>';
    var agr0 = m.regime.agreement || {};
    /* 27라운드 A — 일치도(count/가용 축)와 데이터 충족률(핵심 3축 중 몇 축)을 분리해 적는다.
     *  한국 계좌는 신용 축이 미연동(수동 스프레드 없음)이라 '일치도 2/2축 · 충족 2/3축'이 된다. */
    var coverageText =
      '일치도 ' + agr0.count + '/' + agr0.availableAxes + '축' +
      (agr0.coreAvailable != null ? ' · 데이터 충족 ' + agr0.coreAvailable + '/' + (agr0.coreAxes || 3) + '축' : '') +
      (agr0.profitAvailable ? ' + 이익축' : '');
    var basis =
      m.regime.basis === 'axes'
        ? '성장 수준 ' + (m.regime.levelHigh ? '높음' : '낮음') + ' · ' + (m.regime.improving ? '개선 방향' : '악화 방향') + ' · ' + coverageText
        : m.regime.note;
    var next = nextMonthLabel(verdictMonth());
    /* 22라운드 ①-G — 점수 옆에 '확률이 아니다'를 화면에 직접 적는다(툴팁만으로는 부족). */
    var fitAll = m.regime.fitness || {};
    var topScore = Math.round(Number(fitAll[m.regime.key]) || 0);
    var scoreNote =
      '<p class="hero-note"><b>' + esc(seasonWord(m.regime.label)) + ' ' + topScore + '점</b>은 ' +
      '<b>보정된 확률이 아니라</b> <b>10개 지표를 0~3점으로 채점해 가중합한 국면 적합도</b>(100점 만점 = 10지표 가중치 합 × 3점)를 환산한 모델 내부 상대강도입니다' +
      tip('확률·예측치가 아닙니다. 같은 지표면 같은 점수가 나오는 규칙 계산값입니다. 27라운드 문구 정정 — 예전에는 “4개 축 0~3점 루브릭”이라고 적었지만, 이 점수의 출처는 4축 점수가 아니라 엑셀 Scoring_Model 의 10지표 0~3점 가중합입니다.') + '</p>';
    /* 22라운드 ① — 판정의 전제가 비어 있으면 숨기지 않고 히어로에 그대로 적는다. */
    var profitAxis = (m.macro.axisTable || []).filter(function (a) { return a.axis === 'profit'; })[0];
    var agr = m.regime.agreement || {};
    var agrFb = m.regime.agreementWithFallback || null;
    var pf = m.profitFallback || null;
    var stateBits = [];
    /* 27라운드 A — 결측 축을 '공백'으로 숨기지 않고 적는다(결측≠중립≠완화). */
    var creditAxis = (m.macro.axisTable || []).filter(function (a) { return a.axis === 'credit'; })[0];
    if (creditAxis && !creditAxis.available) stateBits.push('신용 축 미연동(수동 스프레드 없음) — 결측을 중립·완화로 쓰지 않음');
    if (profitAxis && !profitAxis.available) stateBits.push('이익 축 공백');
    /* 23라운드 ③ — 기존 agreement 와 '이익축 보완 시' 를 분리 병기한다(단계 판정은 앞의 값만 쓴다). */
    if (agr.ok === false) {
      var agrTxt = '3축 동방향 합의 미충족 (일치 ' + agr.count + '/' + agr.availableAxes + '축' +
        (agr.coreAvailable != null ? ' · 데이터 충족 ' + agr.coreAvailable + '/' + (agr.coreAxes || 3) + '축' : '');
      if (agrFb && agrFb.count > agr.count) agrTxt += ' — 이익축 보완 시 ' + agrFb.count + '/' + agrFb.availableAxes;
      stateBits.push(agrTxt + ')');
    }
    if (pf && pf.applied) stateBits.push('이익축: 거시 기업이익(CPATAX) 보완 — 표시 전용 · 단계 판정 미반영');
    var stateLine = stateBits.length
      ? '<p class="hero-states">' +
        stateBits.map(function (s) { return '<span class="state-pill warn">' + esc(s) + '</span>'; }).join('') +
        '<span class="hero-states-note">판정의 전제가 다 채워지지 않았다는 뜻입니다 — 숨기지 않고 그대로 적습니다.</span></p>'
      : '';
    var fixedHero = Boolean(pv && pv.meta && pv.meta.fixed);
    var presetHeroNote = presetPreviewActive() && pv
      ? '<p class="note warn hero-preset-note"><b>' + esc(currentPresetDef().label) + ' · ' + esc(pv.meta.label) + ' · ' + esc(presetStatusText(strategyPreset)) + '</b> — 위 30초 판단·1분 매수 주문표·이번 달 조정은 이 전략 기준입니다. ' +
        (fixedHero
          ? '이 계좌는 <b>완전 고정형(계절 신호 미적용 · 밴드 ±' + pv.bandPp + '%p)</b>입니다. 아래 국면·축·점수·안전 규칙 상세는 <b>참고용 오리지널 4계절(L0)</b> 분석입니다.'
          : '이 계좌는 <b>' + esc(pv.meta.label) + '</b>(L0 기반 계절 규칙 + C6 ON · 밴드 ±' + pv.bandPp + '%p)입니다. 아래 국면·축 상세는 L0 기준 참고 분석입니다.') +
        '</p>'
      : '';
    var heroEyebrow = '오늘의 판단' + (pv ? (fixedHero ? ' · 완전고정 방어형(계절 신호 미적용)' : ' · ' + esc(pv.strategy)) : '');
    var html =
      presetHeroNote +
      '<div class="verdict ' + v.tone + '">' +
      '<div class="eyebrow">' + heroEyebrow + tip(TIPS.verdict) + '</div>' +
      '<h2 class="verdict-line">' + esc(v.line) + '</h2>' +
      '<p class="verdict-sub">' + esc(v.sub) + '</p>' +
      '</div>' +
      '<div class="summary-line">' + summary + '</div>' +
      '<div class="regime regime-row' + (fixedHero ? ' ref' : '') + '">' +
      (fixedHero ? '<span class="ref-tag">L0 참고</span>' : '') +
      '<span class="season" style="color:' + seasonInk(m.regime.label) + '">' + esc(regimeSeasonWord(m.regime)) + '</span>' +
      '<span class="regime-mid">' + esc(String(m.regime.label).replace(/^[^()]*/, '').replace(/[()]/g, '')) + ' 국면' + (fixedHero ? ' (계절 신호 미적용)' : '') + '</span>' +
      '<span class="fit">' + esc(fitText()) + tip(TIPS.fit) + '</span>' +
      '</div>' +
      scoreNote +
      stateLine +
      boundaryLine() +
      '<p class="basis">이유: ' + esc(basis) + tip(TIPS.basis) + '</p>' +
      (next
        ? '<p class="next-check">' +
          esc(next) +
          (m.macro.market === 'kr'
            ? ' 발표분은 아직 반영 전입니다 — 한국 9개 지표는 다음 자동 수집(매일 2회)에서 들어오고, 수출(kr-4)만 ‘지표 값 직접 수정’에서 넣습니다</p>'
            : ' 발표분은 아직 반영 전입니다 — 자동 ' +
              autoCount +
              '개는 다음 수집에서 자동으로 들어오고, ISM ' +
              manualCount +
              '종만 ‘지표 값 직접 수정’에서 넣습니다</p>')
        : '') +
      /* 23라운드 ⑥ — 한국 계좌 판정의 입력이 무엇인지 숨기지 않고 적는다. */
      (m.macro.market === 'kr'
        ? '<p class="hero-note"><b>판정 입력</b> — 이 판정은 <b>한국 10지표</b>(ECOS 자동 9 + 수출 수동 1)로 계산합니다 (아래 국면·축은 L0 참고 분석). 미국 지표는 이 계좌 판정에 쓰지 않습니다 — 시뮬레이션의 한국 ISA 는 미국 신호를 쓴 <b>가정</b>이고, 2번 탭의 한국 3축(ECOS·KOSIS)은 <b>참고 표시(비중 미연결)</b>입니다.</p>'
        : '') +
      '<button class="row-link" data-act="holdings">' + (hasHoldings(accountDef()) ? '보유수량·현금 수정 →' : '보유수량·현금 입력하기 (선택) →') + '</button>';
    var heroBox = document.getElementById('hero');
    heroBox.innerHTML = html;
    /* 29R UI — 히어로 윗선·배경 빛을 지금 국면 계절 색으로 칠한다(판정·계산 불변). */
    if (m.regime.key) heroBox.setAttribute('data-season', String(m.regime.key));
  }

  /* ---------------- 렌더: 섹션 ---------------- */
  function axisWord(v) {
    if (v >= 80) return { text: '아주 좋음', cls: 'good' };
    if (v >= 20) return { text: '양호', cls: 'good' };
    if (v > -5) return { text: '중립', cls: '' };
    if (v > -30) return { text: '주의', cls: 'warn' };
    return { text: '나쁨', cls: 'warn' };
  }

  function axisRow(a) {
    if (!a.available) {
      return (
        '<div class="axis off"><span class="label">' + esc(a.label) + '</span>' +
        '<span class="none">이번 달 미집계 · 판정 제외' + tip(a.note || '입력이 없어 이 축은 비어 있습니다.') + '</span><span class="val">—</span></div>'
      );
    }
    var v = a.score;
    var dir = v > 0 ? 'up' : v < 0 ? 'down' : 'flat';
    var width = Math.min(50, Math.abs(v) / 2);
    var fillStyle = dir === 'up' ? 'width:' + width + '%' : dir === 'down' ? 'width:' + width + '%' : 'width:2px';
    var w = axisWord(v);
    var row =
      '<div class="axis"><span class="label">' + esc(a.label) + (a.partial ? ' *' : '') + '</span>' +
      '<span class="track"><span class="fill ' + dir + '" style="' + fillStyle + '"></span></span>' +
      '<span class="val">' + signed(v, 0) + '<span class="interp ' + w.cls + '">' + w.text + '</span>' + tip(TIPS.interp) + '</span></div>';
    /* 23라운드 ② — CPATAX 폴백은 '표시 전용'임을 카드 안에 그대로 적는다. */
    if (a.fallback) {
      var fb = a.fallbackInfo || {};
      row +=
        '<p class="axis-src"><b>이익(집계·분기) ' + signed(v, 0) + ' · ' + esc(fb.source || 'FRED CPATAX') + ' · ' + esc(fb.m || '—') + ' · ' +
        esc(String(fb.delayMonths == null ? 2 : fb.delayMonths)) + '개월 지연 · 미국 전체 세후이익</b> — ' +
        '거시 기업이익(CPATAX·분기 지연) 대체 적용. 종목 EPS 리비전이 아니고, <b>단계 판정·목표비중에는 반영하지 않습니다</b>.</p>';
    }
    return row;
  }

  /* 27라운드 D(④ P0) — 이름이 비슷한 세 숫자를 한 자리에서 구분해 적는다.
     · 대표 국면 = 4축 방향 규칙이 정한 '이름'(점수 아님)
     · 계절 혼합 비중 = 10지표 적합도를 합 100으로 나눈 비율
     · ETF 기본배분 혼합비 = 위 비율만큼 4계절 기본배분을 섞은 값(목표비중의 재료)
     계산식은 바꾸지 않고 표기만 분리한다. */
  function sectionRegimeMix() {
    var m = model;
    var share = m.regime.sharePct || {};
    var fit = m.regime.fitness || {};
    var keys = ['winter', 'spring', 'summer', 'autumn'];
    var words = { winter: '겨울', spring: '봄', summer: '여름', autumn: '가을' };
    var shareLine = keys
      .map(function (k) { return esc(words[k]) + ' <b>' + (share[k] == null ? '—' : share[k].toFixed(1) + '%') + '</b>'; })
      .join(' · ');
    var fitLine = keys
      .map(function (k) { return esc(words[k]) + ' ' + (fit[k] == null ? '—' : Math.round(fit[k]) + '점'); })
      .join(' · ');
    var top = m.regime.key;
    return (
      '<section class="card sec-mix"><h2>대표 국면 · 계절 혼합 비중 · ETF 기본배분 혼합비' + tip('세 숫자는 이름이 비슷해 보이지만 쓰임이 다릅니다. 대표 국면은 이름이고, 계절 혼합 비중은 적합도를 합 100으로 나눈 비율이며, ETF 기본배분 혼합비는 그 비율만큼 4계절 기본배분을 섞은 값입니다.') + '</h2>' +
      '<p class="hint">이름만 보면 섞여 헷갈리기 쉬운 세 가지를 분리해 적었습니다(계산식은 그대로).</p>' +
      '<dl class="regime-mix">' +
      '<dt>대표 국면</dt><dd><b>' + esc(seasonWord(m.regime.label)) + '</b> — 4축 <b>방향 규칙</b>(성장 축 수준 높음/낮음 + 개선/악화)으로 정한 <b>이름</b>입니다. 점수·확률이 아닙니다.</dd>' +
      '<dt>계절 혼합 비중</dt><dd>' + shareLine + ' (합 100%) — 10지표 적합도(' + fitLine + ')를 합 100으로 나눈 상대 비율입니다.</dd>' +
      '<dt>ETF 기본배분 혼합비</dt><dd>위 혼합 비중만큼 4계절 <b>기본배분</b>을 섞어 ETF 목표비중을 만듭니다 — 이 계좌의 대표 국면(' + esc(seasonWord(m.regime.label)) + ') 섞임 비율 <b>' + (share[top] == null ? '—' : share[top].toFixed(1) + '%') + '</b>. 월 단위 판정이 바뀌면 이 비율이 따라 바뀝니다.' +
      (m.macro.market === 'kr' ? ' 한국 계좌는 한국 10지표로 따로 계산합니다.' : '') + '</dd>' +
      '</dl></section>'
    );
  }

  function sectionAxes() {
    var m = model;
    var rows = m.macro.axisTable.map(axisRow).join('');
    var chips = m.overlays
      .map(function (o) {
        var word = o.state === 'high' ? '높음' : o.state === 'low' ? '낮음' : '중립';
        return '<span class="pill ' + (o.state === 'high' ? 'warn' : o.state === 'low' ? 'good' : '') + '">' + esc(o.label) + ' ' + (o.available ? signed(o.score, 0) + ' · ' + word : '—') + '</span>';
      })
      .join('');
    var advice = m.overlays
      .filter(function (o) { return o.available && o.state !== 'mid'; })
      .map(function (o) { return '<p class="note">' + esc(o.text) + '</p>'; })
      .join('');
    var missing = m.macro.axisTable.filter(function (a) { return !a.available; });
    var missNote = missing.length
      ? '<p class="note">비어 있는 축: ' + missing.map(function (a) { return esc(a.label) + ' — 이번 달 미집계(판정 제외)'; }).join(' · ') +
        '. 결측은 0(중립)이 아니라 <b>미집계·판정 제외</b>이고, 다른 축으로 채우지 않습니다.</p>'
      : '';
    return (
      '<section class="card sec-axes"><h2>국면을 정하는 4축' + tip(TIPS.axes) + '</h2>' +
      '<p class="hint">엑셀 가중합 1위가 아니라, 축별 연속점수(−100~+100)와 방향으로 국면을 정합니다(판정이지 예측이 아닙니다).</p>' +
      rows +
      '<div class="overlay-chips">' + chips + '</div>' +
      advice +
      missNote +
      '</section>'
    );
  }

  /* 23라운드 ⑧ — Gate 채점에 쓰는 종목 값의 '미집계'를 0(중립)과 구분해 적는다. */
  function missingGateNote(m) {
    var rows = (m.gates && m.gates.rows) || [];
    var miss = rows.filter(function (r) { return r.missing && (r.missing.earnings || r.missing.valuation); });
    if (!miss.length) return '';
    var earn = miss.filter(function (r) { return r.missing.earnings; }).length;
    var val = miss.filter(function (r) { return r.missing.valuation; }).length;
    return (
      '<p class="note"><b>미집계 ≠ 중립(0)</b> — ' + miss.length + '종목의 Gate 입력이 비었습니다 (이익 ' + earn + ' · 밸류 ' + val + '). ' +
      '화면에서는 <b>미집계</b>로 적고 0(중립)과 같은 값으로 보지 않습니다. Gate 채점식은 이번 라운드에서 바꾸지 않았습니다(비중 불변).</p>'
    );
  }

  /* 이번 달 조정 — 지금 고른 전략(① Dual-K75 / AllStatic-Def10-K75)의 목표 비중·밴드로 보여 준다.
   * 아카이브 l0 경로(아래)는 계산 보존용으로만 남겼다. */
  function sectionOrdersPresetHtml(pv) {
    var pl = pv.plan;
    var lock = buyLockReason();
    var g = freshGateNow();
    var masked = Boolean(g && g.mask);
    var rows = pl.rows
      .slice()
      .sort(function (a, b) { return b.targetPct - a.targetPct; })
      .map(function (r) {
        var diff = r.diffPp;
        var cls = diff > 0.05 ? 'plus' : diff < -0.05 ? 'minus' : '';
        var right;
        if (pl.empty) right = '목표 ' + pct(r.targetPct, 1);
        else if (r.side === '유지') right = r.sellReview ? '검토' : '유지';
        else if (lock && r.side === '매수') right = '매수 잠금';
        else if (masked) right = r.side + ' · 수량 확인 후';
        else right = r.side + ' ' + fmtQty(r.qty) + '주 · ' + money(r.amount);
        return (
          '<li><span class="name">' + esc(r.etf) + (r.sellReview ? ' <span class="po-side review">검토</span>' : '') + '</span>' +
          '<span class="desc">' + (etfDesc(r.etf) ? '<span class="etf-desc">' + esc(etfDesc(r.etf)) + '</span>' : '') +
          esc(r.role) + ' · 목표 ' + pct(r.targetPct, 1) + ' · 현재 ' + pct(r.currentPct, 1) + ' (' + (diff >= 0 ? '+' : '−') + Math.abs(diff).toFixed(1) + '%p)</span>' +
          '<span class="amount ' + (pl.empty ? '' : cls) + '">' + esc(right) + '</span></li>'
        );
      })
      .join('');
    var orders = pl.rows.filter(function (r) { return r.side !== '유지'; });
    var orderText;
    if (lock) orderText = '매수 잠금 — ' + lock;
    else if (masked) orderText = '주문 수량 보류 — ' + (g.state === 'unknown' ? '거래일 달력 미확인' : g.state === 'wait' ? '자동수집 반영 대기' : '데이터 낡음');
    else if (orders.length) orderText = orders.slice(0, 6).map(function (r) { return esc(r.etf) + ' ' + r.side + ' ' + fmtQty(Math.abs(r.qty)) + '주'; }).join(' · ');
    else orderText = '지금은 주문 없음';
    var reviews = pl.rows.filter(function (r) { return r.sellReview; });
    var reviewHtml = reviews.length
      ? '<ul class="review-list">' + reviews.map(function (r) { return '<li><b>' + esc(r.etf) + '</b> — ' + esc(masked ? (r.sellReviewReasonMasked || '매도 보류 — 신선도 확인 후 표시') : r.sellReviewReason) + '</li>'; }).join('') + '</ul>'
      : '';
    return (
      '<section class="card sec-orders"><h2>이번 달 조정' + tip(TIPS.orders) + ' <span class="ref-tag">' + esc(pv.preset.label) + '</span></h2>' +
      '<p class="hint">지금 전략 <b>' + esc(pv.preset.label) + '</b> · 이 계좌 <b>' + esc(pv.meta.label) + '</b> — 밴드 ±' + pv.bandPp + '%p · C6 ' + (pv.c6 ? 'ON' : 'OFF') + ' · 계절 신호 ' + (pv.meta.fixed ? '미적용(완전 고정형)' : '적용') + '. ' + esc(pv.ruleText) + '</p>' +
      (pv.strategy === 'A_B5_K75' ? presetDriftNoteHtml() : '') +
      '<ul class="list">' + rows + '</ul>' +
      (pl.empty ? '<p class="note">계좌가 비어 있어(보유·현금 0) 목표 비중만 보여줍니다. 보유수량과 현금을 입력하면 실제 차이와 주문 수량을 계산합니다.</p>' : '') +
      (pl.noTradeNote && !pl.empty ? '<p class="note bandline">' + esc(pl.noTradeNote) + '</p>' : '') +
      reviewHtml +
      '<p class="note">' + esc(orderText) +
      ' · 신규 현금 ' + esc(money(pl.contribution)) + ' · 투입 후 총평가 ' + esc(money(pl.totalAfter)) +
      (pl.residual > 0.005 && !masked ? ' · 잔여 현금 ' + esc(money(pl.residual)) + ' (' + esc(pl.residualNote) + ')' : '') +
      (pl.sellReviewCount ? ' · ' + heldWord(pl) + ' ' + pl.sellReviewCount + '종목(' + SELL_RULES[pl.rule].label + ' 규칙 — 사유는 위 보류 목록)' : '') +
      (pl.cashLimited ? ' · 현금 부족으로 매수 축소' : '') + '</p>' +
      valuationGateNoteHtml() +
      '<p class="note ref-note"><b>참고</b> — 오리지널 4계절(L0)의 국면 기반 조정 계산은 내부에 그대로 보존되어 있지만, 지금 화면의 목표 비중·주문은 전략 선택기에서 고른 전략 기준입니다.</p>' +
      '<button class="row-link" data-act="holdings">보유수량·현금·평단 입력 →</button> <button class="row-link" data-act="backup">백업 →</button>' +
      '</section>'
    );
  }
  function sectionOrders() {
    if (presetPreviewActive()) {
      var pv = presetView();
      if (pv) return sectionOrdersPresetHtml(pv);
      /* 2026-12-27(D2) — 백테스트 번들(backtest-data.js)을 못 받아 전략 계산이 불가능할 때
       *  폐기된 L0 주문(model.orders)으로 넘어가지 않고 주문표를 막는다(가림 없이 노출 금지). */
      return (
        '<section class="card sec-orders"><h2>이번 달 조정' + tip(TIPS.orders) + '</h2>' +
        '<p class="note warn">백테스트 데이터(backtest-data.js)를 불러오지 못해 전략 주문을 계산할 수 없습니다 — 폐기된 L0 주문을 대신 보여드리지 않습니다. 연결이 회복되면 다시 계산합니다.</p>' +
        '</section>'
      );
    }
    var m = model;
    var empty = !(m.orders.total > 0);
    var rows = m.gates.rows
      .slice()
      .sort(function (a, b) { return b.execPct - a.execPct; })
      .map(function (r) {
        var diff = r.execPct - r.currentPct;
        var cls = diff > 0.05 ? 'plus' : diff < -0.05 ? 'minus' : '';
        var right = empty ? pct(r.execPct) : Math.abs(diff) < 0.05 ? '유지' : signed(diff) + '%포인트';
        return (
          '<li><span class="name">' + esc(r.etf) + '</span>' +
          '<span class="desc">' + (etfDesc(r.etf) ? '<span class="etf-desc">' + esc(etfDesc(r.etf)) + '</span>' : '') +
          esc(r.role) + (empty ? ' · 목표 비중' : ' · 목표 ' + pct(r.execPct)) + '</span>' +
          '<span class="amount ' + (empty ? '' : cls) + '">' + right + '</span></li>'
        );
      })
      .join('');
    var emptyNote = empty
      ? '<p class="note">계좌가 비어 있어(보유·현금 0) 목표 비중만 보여줍니다. 보유수량과 현금을 입력하면 실제 차이와 주문 수량을 계산합니다.</p>'
      : '';
    var orders = m.orders.orders.filter(function (o) { return o.qty !== 0; });
    var orderText = orders.length
      ? orders
          .slice(0, 6)
          .map(function (o) {
            return esc(o.etf) + ' ' + o.side + ' ' + fmtQty(Math.abs(o.qty)) + '주';
          })
          .join(' · ')
      : '지금은 주문 없음';
    return (
      '<section class="card sec-orders"><h2>이번 달 조정' + tip(TIPS.orders) + '</h2>' +
      '<p class="hint">' + esc(plain(m.decision.reasons[0] || '')) + '</p>' +
      '<ul class="list">' + rows + '</ul>' +
      emptyNote +
      missingGateNote(m) +
      '<p class="note">' + esc(orderText) +
      ' · 매매 후 현금 ' + esc(money(m.orders.cashAfter)) + (m.orders.cashAdjusted ? ' (현금 부족으로 매수 축소)' : '') + '</p>' +
      (m.orders.pnl.pct == null
        ? ''
        : '<p class="note">평가손익 ' + (m.orders.pnl.amount >= 0 ? '+' : '−') + esc(money(Math.abs(m.orders.pnl.amount))) +
          ' (' + signed(m.orders.pnl.pct) + '%) · 매입원금 ' + esc(money(m.orders.pnl.totalCost)) + '</p>') +
      '<button class="row-link" data-act="holdings">보유수량·현금·평단 입력 →</button>' +
      '</section>'
    );
  }

  /* ---------------- 다음 적립금 배분 계산기 ---------------- */
  function coreOptionList() {
    return (F.coreOptions && F.coreOptions.options) || [];
  }

  /** C3 — 미국 직투 CORE(VOO/VTI)는 가격이 약 2배 다르므로, 지금 사는 티커를 골라 수량을 계산한다. */
  function coreTicker(account) {
    var list = coreOptionList();
    var saved = state.core && state.core[account.id];
    if (saved && list.some(function (o) { return o.ticker === saved; })) return saved;
    return list[0] ? list[0].ticker : null;
  }

  function coreOption(account) {
    var t = coreTicker(account);
    return coreOptionList().filter(function (o) { return o.ticker === t; })[0] || null;
  }

  function isUsCore(account, etfKey) {
    if (!account || account.id !== 'us-direct') return false;
    var etf = (account.etfs || []).filter(function (e) { return e.key === etfKey; })[0];
    return Boolean(etf && etf.role === 'CORE');
  }

  /** 전 종목 한 줄 설명 — 이번 달 조정·배분·보유 입력에서 같은 문구를 쓴다. */
  function etfDesc(key) {
    var a = accountDef();
    var etf = (a.etfs || []).filter(function (e) { return e.key === key; })[0];
    return etf && etf.desc ? etf.desc : '';
  }

  function priceText(v, cur) {
    if (v == null || !isFinite(v)) return '—';
    return cur === 'USD' ? '$' + Number(v).toFixed(2) : Math.round(v).toLocaleString('ko-KR') + '원';
  }

  /** 1분 매수 주문표의 종목 표시명 — 미국 직투는 티커, ISA 두 계좌는 상품명(앞의 종목코드는 아래 줄에). */
  function etfDisplayName(key) {
    var a = accountDef();
    var e = (a.etfs || []).filter(function (x) { return x.key === key; })[0];
    if (!e) return key;
    if (a.id === 'us-direct') return key;
    var nm = String(e.name || key);
    var code = String(key);
    if (nm.indexOf(code) === 0) nm = nm.slice(code.length).trim();
    return nm || key;
  }

  /** 30초 판단 카드(상위·변동 사유·대기자금)용 짧은 종목명 — 숫자 종목코드는 메타데이터 상품명을 줄여
   *  한눈에 알아보게 한다(379800 → 미국S&P500, 0048J0 → 미국머니마켓, 423160 → KOFR금리).
   *  미국 직투는 영문 티커(VOO/VTI·XLK·SGOV …)를 그대로 쓴다. */
  function etfShortName(key) {
    var a = accountDef();
    if (!a || a.id === 'us-direct') return key;
    var e = (a.etfs || []).filter(function (x) { return x.key === key; })[0];
    if (!e) return key;
    var nm = String(e.name || key);
    var code = String(key);
    if (nm.indexOf(code) === 0) nm = nm.slice(code.length).trim();
    /* 브랜드 접두어(KODEX)는 빼되 'KODEX 200'처럼 그것이 이름인 상품은 유지한다. */
    if (/^KODEX\s+/.test(nm) && !/^KODEX\s+\d+$/.test(nm)) nm = nm.replace(/^KODEX\s+/, '');
    /* 미국S&P500+섹터명 → 미국+섹터명 (미국S&P500 자체는 그대로) */
    nm = nm.replace(/^미국S&P500(?=.)/, '미국');
    /* 장식 수식어 정리: (합성)·(H), 길면 붙어 있는 '액티브' (금액티브는 이름의 일부라 유지) */
    nm = nm.replace(/\(합성\)|\(H\)/g, '');
    if (/액티브$/.test(nm) && nm.replace(/액티브$/, '').length >= 3) nm = nm.replace(/액티브$/, '');
    nm = nm.replace(/\s+/g, ' ').trim();
    return nm || key;
  }

  function contribRows() {
    var m = model;
    var account = accountDef();
    var savedPrice = (state.accounts[account.id] && state.accounts[account.id].price) || {};
    return m.gates.rows.map(function (r) {
      var o = m.orders.orders.filter(function (x) { return x.etf === r.etf; })[0] || {};
      var price = Number(o.price) || 0;
      if (isUsCore(account, r.etf) && savedPrice[r.etf] == null) {
        var opt = coreOption(account);
        if (opt) price = opt.price;
      }
      return {
        etf: r.etf,
        name: r.name,
        role: r.role,
        price: price,
        currentValue: Number(o.heldValue) || 0,
        targetPct: Number(r.execPct) || 0,
      };
    });
  }

  function contribAmount(account) {
    var unit = account.currency === 'USD' ? 1 : 10000;
    var saved = state.contrib[account.id];
    var disp = saved == null ? (account.currency === 'USD' ? 1000 : 100) : Number(saved);
    return { disp: disp, amount: disp * unit, unit: unit };
  }

  /* 45R K-④ ② 1분 매수 주문표 — 기존 적립금 배분 계산(planContribution)을 그대로 쓰되,
     팔지 않고 이번 달 신규 현금만 목표 비중(execPct)에 맞춰 매수하는 매수 전용 표로 보여 준다(매도 컬럼 없음). */
  function contributionResultHtml() {
    if (presetPreviewActive()) {
      var pvc = presetContributionHtml();
      if (pvc) return pvc;
      /* 2026-12-27(D2) — 전략 데이터를 못 받으면 폐기된 L0 매수 주문표를 대신 보여주지 않는다. */
      return '<p class="note warn">백테스트 데이터(backtest-data.js)를 불러오지 못해 이번 달 매수 주문표를 계산할 수 없습니다 — 폐기된 L0 주문표를 대신 보여드리지 않습니다. 연결이 회복되면 다시 계산합니다.</p>';
    }
    var account = accountDef();
    var c = contribAmount(account);
    var lot = account.currency === 'USD' ? 0 : 1;
    var plan = MCE.portfolio.planContribution({ rows: contribRows(), amount: c.amount, lotSize: lot });
    var buyLocked = Boolean(model.decision.buyLocked);
    var frozen = model.gates.rows.some(function (r) { return r.mode === 'frozen'; });
    var cur = account.currency;
    var coreOpt = coreOption(account);
    var buys = plan.buys
      .map(function (b) {
        var usCore = isUsCore(account, b.etf);
        var pick = '';
        if (usCore) {
          var opts = coreOptionList()
            .map(function (o) { return '<option value="' + esc(o.ticker) + '"' + (o.ticker === coreOpt.ticker ? ' selected' : '') + '>' + esc(o.ticker) + '</option>'; })
            .join('');
          pick = '<select class="core-pick" data-core="1" aria-label="CORE 매수 티커">' + opts + '</select>';
        }
        var sub = [];
        if (!usCore) sub.push(esc(b.etf));
        if (etfDesc(b.etf)) sub.push(esc(etfDesc(b.etf)));
        sub.push((usCore ? 'CORE' : esc(b.role)) + ' · 목표 ' + pct(b.targetPct));
        return (
          '<tr' + (usCore ? ' class="contrib-core"' : '') + '>' +
          '<td class="bs-name"><span class="name">' + esc(etfDisplayName(b.etf)) + '</span>' + pick +
          '<span class="bs-sub">' + sub.join(' · ') + '</span></td>' +
          '<td class="bs-qty">' + fmtQty(b.qty) + '주</td>' +
          '<td class="bs-amt">' + esc(money(b.amount)) + '<span class="bs-sub">× ' + esc(priceText(b.price, cur)) + '</span></td>' +
          '</tr>'
        );
      })
      .join('');
    var asOf = (F.momentum[account.id] && F.momentum[account.id][0] && F.momentum[account.id][0].asOf) || (F.coreOptions && F.coreOptions.asOf) || '—';
    var srcNote = account.id === 'us-direct' && coreOpt
      ? 'VOO ' + priceText(669.79, 'USD') + ' / VTI ' + priceText(359.4, 'USD') + ' (2026-11-27 종가, Yahoo Finance 일별)'
      : esc(asOf) + ' 종가 (Yahoo Finance 일별)';
    var emptyMsg;
    if (plan.buys.length) emptyMsg = '';
    else if (!(c.amount > 0)) emptyMsg = '<p class="note">이번 달 신규 현금을 입력하면 어느 종목을 몇 주·얼마씩 살지 바로 계산합니다.</p>';
    else if (frozen) emptyMsg = '<p class="note warn">이번 달은 <b>WATCH(매매 보류)</b>라 실행 목표가 현재 비중에 고정되어 있습니다 — 신규 확대 매수 없음. 보유 비중은 그대로 유지합니다.</p>';
    else emptyMsg = '<p class="note">넣을 금액이 없거나 목표를 이미 채웠습니다.</p>';
    var table = plan.buys.length
      ? '<div class="bs-tbl-wrap"><table class="tbl bs-tbl"><thead><tr><th>종목</th><th>수량</th><th>금액</th></tr></thead><tbody>' + buys + '</tbody></table></div>'
      : '';
    return (
      (buyLocked ? '<p class="note warn">지금은 매매 전 5문항·급락장 가이드로 매수·비중확대를 잠근 상태입니다 — 실제로 사지는 않고 계획만 보여드립니다.</p>' : '') +
      table +
      emptyMsg +
      '<p class="note bs-sum">넣은 돈 ' + esc(money(plan.invested)) + ' · 남는 현금 ' + esc(money(plan.remainingCash)) +
      ' · 목표에서 벗어난 정도 ' + plan.preDeviation.toFixed(1) + '%p → ' + plan.postDeviation.toFixed(1) + '%p' + tip(TIPS.contrib) + '</p>' +
      '<p class="note">매도 주문 없음 — 팔지 않고 이번 달 신규 현금만 배분합니다. 예시 기준가 — ' + srcNote + '. ' +
      (lot
        ? '수량은 1주 단위 정수 매수 기준이라 잔여 현금이 남을 수 있고, 수수료·세금·환율은 빼고 계산했으니 실제 주문 수량·금액과 다를 수 있습니다.'
        : '수량은 소수점 매수 가정이라 실제 주문 수량과 다를 수 있고, 수수료·세금은 빼고 계산했습니다.') +
      ' 입력한 금액은 이 기기에 저장됩니다.' +
      '</p>'
    );
  }

  function buySheetHtml() {
    var account = accountDef();
    var c = contribAmount(account);
    var saved = state.contrib[account.id] != null;
    var presetOn = presetPreviewActive();
    var accStrat = presetAccountStrategy(strategyPreset, account.id);
    var accMeta = PRESET_STRATEGY_META[accStrat] || PRESET_STRATEGY_META.L0;
    /* v44 이전 문구(보존): 밴드를 넘은 종목은 목표까지 매수/매도, 밴드 안이면 신규 현금만 목표 비율대로 매수합니다. */
    var intro = presetOn
      ? '이번 달 <b>신규 현금(월급 등)</b>과 보유 현금을 합쳐 <b>' + esc(currentPresetDef().label) + '</b> 목표 비중대로 <b>적립금 우선 배분</b>한 뒤, 적립 후에도 밴드 ±' + accMeta.bandPp + '%p를 넘는 초과보유는 <b>' + esc(SELL_RULES[sellRuleId()].label) + ' 규칙</b>으로 정리합니다(규칙은 아래에 적었습니다 · 매수·매도 주문을 대신 내지 않는 <b>계획 예시</b>).'
      : '팔지 않고 <b>이번 달 신규 현금(월급 등)</b>만 넣어 목표 비중에 맞춰 어느 종목을 몇 주·얼마씩 살지 계산합니다(매수 전용 · 매도 없음). 실제 주문이 아니라 <b>계획 예시</b>입니다.';
    var presetExtra = presetOn ? exposureBarHtml() + behaviorLineHtml() : '';
    return (
      '<section class="card sec-contrib buy-sheet' + (freshGateNow() && freshGateNow().mask ? ' masked' : '') + '">' + freshGateHtml() + '<h2>1분 매수 주문표' + tip(TIPS.contrib) + '</h2>' +
      '<p class="hint">' + intro + '</p>' +
      (presetOn ? '<p class="hint">지금은 <b>' + esc(currentPresetDef().label) + '</b> ' + esc(presetStatusText(strategyPreset)) + ' · 이 계좌 <b>' + esc(accMeta.label) + '</b> — 밴드 ±' + accMeta.bandPp + '%p · C6 ' + (accMeta.c6 ? 'ON' : 'OFF') + ' · 계절 신호 ' + (accMeta.fixed ? '미적용(완전 고정형)' : '적용') + '.</p>' : '') +
      '<div class="contrib-input bs-budget">' +
      '<label for="contrib-amount">이번 달 신규 현금</label>' +
      (account.currency === 'USD' ? '<span class="cur">$</span>' : '') +
      '<input id="contrib-amount" type="number" min="0" step="' + (account.currency === 'USD' ? '100' : '10') + '" value="' + esc(String(c.disp)) + '" inputmode="numeric" />' +
      (account.currency === 'USD' ? '' : '<span class="cur">만원</span>') +
      '<span class="bs-saved">' + (saved ? '저장된 값' : '기본값') + '</span>' +
      (presetOn ? '<span class="bs-cash-dim">+ 보유 현금 ' + esc(money((holdingsFor(account).cash || 0) + (holdingsFor(account).addCash || 0))) + '</span>' : '') +
      '</div>' +
      '<div id="contrib-result">' + contributionResultHtml() + '</div>' +
      presetExtra +
      '</section>'
    );
  }

  function sectionChecks() {
    var m = model;
    var checks = m.checks
      .map(function (c) {
        var mark = c.pass ? '<span class="ok">✓</span>' : c.soft ? '<span class="dim">–</span>' : '<span class="no">✕</span>';
        return '<tr><td>' + esc(c.label) + '</td><td>' + esc(c.value) + '</td><td>' + mark + '</td></tr>';
      })
      .join('');
    var limits = m.risk.checks
      .map(function (c) {
        return (
          '<tr><td>' + esc(c.label) + '</td><td>' + pct(c.value) + ' / ' + c.op + ' ' + pct(c.limit, 0) + '</td><td>' + (c.pass ? '<span class="ok">✓</span>' : '<span class="no">✕</span>') + '</td></tr>'
        );
      })
      .join('');
    var parkNote = m.risk.checks.filter(function (c) { return c.note; }).map(function (c) { return c.note; });
    var flags = m.decision.flags
      .map(function (f) { return '<p class="note warn">' + esc(plain(f.text)) + '</p>'; })
      .join('');
    return (
      '<section class="card sec-checks"><h2>매매 전 안전 규칙 확인' + tip(TIPS.checks) + '</h2>' +
      '<p class="hint">목표 합계 ' + pct(m.gates.totals.final, 2) + ' · 막힌 비중 ' + pct(m.gates.parkedPct, 2) + ' → ' + esc(m.account.cashPark) + ' 대기</p>' +
      '<table class="tbl"><tbody>' + limits + '</tbody></table>' +
      (parkNote.length ? '<p class="note">' + parkNote.map(esc).join(' ') + '</p>' : '') +
      '<p class="hint" style="margin-top:16px">검증 체크</p>' +
      '<table class="tbl"><tbody>' + checks + '</tbody></table>' +
      flags +
      valuationGateNoteHtml() +
      '<button class="row-link" data-act="decision">급락장 대응 가이드 →</button>' +
      '</section>'
    );
  }

  function sectionStopList() {
    var m = model;
    var tagOf = function (i) {
      if (i.answer === 'yes' || i.checked) return { cls: 'warn', text: '예' };
      if (i.answer === 'no') return { cls: 'ok', text: '아니오' };
      return { cls: 'dim', text: '미점검' };
    };
    var items = m.stopList.items
      .map(function (i) {
        var t = tagOf(i);
        return (
          '<li><span class="desc">' + esc(i.text) + '</span>' +
          '<span class="tag ' + t.cls + '">' + t.text + '</span></li>'
        );
      })
      .join('');
    var done = m.stopList.items.length - m.stopList.uncheckedCount;
    return (
      '<section class="card sec-stoplist"><h2>매매 전 5문항' + tip(TIPS.stoplist) + '</h2>' +
      '<p class="hint">' + esc(m.stopList.headline) + ' <span class="dim">(' + done + '/' + m.stopList.items.length + ' 점검)</span></p>' +
      '<ul class="list">' + items + '</ul>' +
      '<button class="row-link" data-act="stoplist">5문항 점검하기 →</button>' +
      '</section>'
    );
  }

  /* 27라운드 B(③ P0) — 일별로만 갱신되는 두 지표(10Y-2Y · HY OAS)를 **월간 판정(전월 말)** 으로 정렬한 사실과,
     당월 잠정(MTD)·전일 변동을 **참고 전용(판정 입력 아님)** 으로 분리해 적는다. */
  function monthlyBasisNote() {
    var list = (model.macro.indicators || []).filter(function (i) { return i.basis === 'month-end'; });
    if (!list.length) return '';
    var items = list
      .map(function (i) {
        var mtd = i.mtd || {};
        var pd = i.prevDay || {};
        var bits = [];
        if (mtd.v != null) {
          bits.push('당월 잠정(MTD) <b>' + esc(String(mtd.v)) + '</b> (' + esc(mtd.d || '') +
            (mtd.vsMonthEnd == null ? '' : ', 전월 말 대비 ' + signed(mtd.vsMonthEnd, 2)) + ')');
        }
        if (pd.v != null) {
          bits.push('전일 <b>' + esc(String(pd.v)) + '</b> (' + esc(pd.d || '') +
            (pd.chg == null ? '' : ', ' + signed(pd.chg, 2)) + ')');
        }
        return '<li><b>' + esc(i.label) + '</b> — 판정 입력: 전월 말(' + esc(i.basisMonth || '') + ') <b>' + esc(String(i.current)) +
          '</b> / 재전월 말 ' + esc(String(i.prior)) + ' · ' + bits.join(' · ') + '</li>';
      })
      .join('');
    return (
      '<p class="note monthly-basis-note"><b>월간 판정(전월 말)</b> — T10Y2Y·HY OAS 는 일별로 발표되지만, 엑셀 점수표는 월 단위 3개월치를 비교합니다. ' +
      '그래서 이 두 지표는 <b>이미 끝난 달의 말일값</b>으로 채워 가을·겨울 판정에 넣고, 당월 잠정(MTD)과 전일 변동은 판정 입력에서 빼 두었습니다.</p>' +
      '<details class="monthly-basis"><summary>당월 잠정(MTD) · 전일 변동 보기 — 참고용, 판정 미반영</summary><ul>' + items + '</ul></details>'
    );
  }

  function sectionData() {
    var m = model;
    var c = m.dataQuality.counts;
    var snap = m.dataQuality.snapshot || {};
    var vm = verdictMonth();
    var md = function (iso) {
      if (!iso) return '—';
      var p = String(iso).split('-');
      return p.length === 3 ? Number(p[1]) + '/' + Number(p[2]) : String(iso);
    };
    var autoCount = m.macro.indicators.filter(function (i) { return i.auto; }).length;
    var manualCount = m.macro.indicators.length - autoCount;
    var rows = m.macro.indicators
      .map(function (ind, i) {
        var fr = m.dataQuality.rows[i];
        var auto = Boolean(ind.auto);
        /* 18라운드 ⑤ — 지표마다 as_of(관측 시점)를 적고, 수동(ISM)은 '최종 업데이트 경과일' 배지를 붙인다. */
        var bits = ['as_of ' + (fr.obsMonth || '—')];
        if (fr.collectedAt) bits.push('수집 ' + md(fr.collectedAt));
        if (fr.releaseDate) bits.push('발표 ' + md(fr.releaseDate));
        /* 41라운드 — 자동 수집이 급변 가드로 멈춘 지표는 '자동' 배지 대신 이유를 붙인다. */
        var blocked = ind.autoBlocked
          ? '<span class="tag warn">자동 갱신 중단</span> '
          : '';
        var badge = blocked + (auto
          ? '<span class="tag ok">자동</span>'
          : '<span class="tag warn">수동</span> <span class="tag">최종 업데이트 D+' + (fr.elapsed == null ? '—' : fr.elapsed) + '일 경과</span>');
        return (
          '<tr><td>' + badge + '<br />' + esc(ind.label) + '<br /><span class="dim" style="font-size:12px">' + esc(bits.join(' · ')) + '</span></td>' +
          '<td><b>' + esc(String(ind.current)) + (ind.unit ? ' ' + esc(String(ind.unit)) : '') + '</b></td>' +
          '<td>' + (ind.prior == null ? '—' : esc(String(ind.prior))) + '</td>' +
          '<td>' + (ind.prior2 == null ? '—' : esc(String(ind.prior2))) + '</td>' +
          '<td>' + esc(fr.status) + ' · ' + (fr.elapsed == null ? '—' : fr.elapsed + '일') + (fr.boundary ? ' · <b class="warnish">경계</b>' : '') + '</td></tr>'
        );
      })
      .join('');
    return (
      '<section class="card sec-data"><h2>지표 · 데이터' + tip(dataTip()) + '</h2>' +
      '<p class="hint">' + esc(m.macro.market === 'kr' ? '한국 10지표' : '미국 10지표') + ' · <b>자동 ' + autoCount + ' / 수동 ' + manualCount + '</b> · 신선 ' + c.FRESH + ' / 주의 ' + c.WATCH + ' / 오래됨 ' + c.STALE + ' / 날짜없음 ' + c['DATE INPUT'] + ' — 신선도는 관측일이 오늘로부터 며칠 지났는지만 봅니다.</p>' +
      '<p class="note">' + esc(snap.label || '수동 스냅숏') +
      ' — 자동 수집 기준일 ' + esc(snap.collectedAt || '—') + ' · 판정 기준월 ' + esc(vm) +
      ' (지표마다 관측 시점이 다르면 아래 줄에 그대로 적었습니다). ' + esc(snap.note || '') + '</p>' +
      '<div class="tbl-wrap" tabindex="0" role="region" aria-label="옆으로 넘겨 보는 표"><table class="tbl"><thead><tr><th>지표 · as_of/수집/발표</th><th>현재값</th><th>전월</th><th>2개월 전</th><th>상태</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      monthlyBasisNote() +
      '<p class="hint tbl-scroll-note">표를 옆으로 넘기면 <b>전월 · 2개월 전</b> 값이 보입니다 →</p>' +
      '<p class="hint">스프레드시트 Macro_Input 과 같이 <b>현재·전월·2개월 전 3개월치</b>를 함께 적었습니다 — 국면 점수는 ‘현재 vs 전월’과 ‘전월 vs 2개월 전’을 같이 봐서 방향을 정합니다.</p>' +
      (m.macro.market === 'us'
        ? '<p class="hint">자동 ' + autoCount + ' — FRED 무료·무키(GDPC1 · UNRATE · PAYEMS · CPILFESL · DFEDTARU/L · T10Y2Y · BAMLH0A0HYM2). ISM ' + manualCount + '종은 ISM 보도자료에만 있어 직접 입력합니다.</p>' +
          '<p class="hint"><b>신용 지표 역할 분리(27라운드 E)</b> — 이 탭의 <b>신용 축은 HY OAS</b>(10지표)가 맡고, 2번 탭의 <b>NFCI 는 경보 전용(권한 0)</b>입니다. NFCI 가 나빠져도 이 탭의 국면·목표비중은 바뀌지 않습니다.</p>'
        : '<p class="hint">자동 ' + autoCount + ' — 한국 9개 지표(선행·동행·CBSI·GDP·소매판매·실업률·취업자·CPI·기준금리)는 한국은행 ECOS OpenAPI 에서 매일 자동 수집합니다. 수출 증감률(kr-4)만 ECOS 가 한 달 늦고 개정치가 달라 관세청 확정 발표 뒤 직접 넣습니다(수동 ' + manualCount + ').</p>' +
          '<p class="hint"><b>신용 축(27라운드 A)</b> — 한국 계좌는 신용 스프레드를 직접 넣기 전까지 <b>신용 축이 미연동</b>입니다. 이때 신용을 ‘완화’나 0(중립)으로 채우지 않고 <b>데이터 충족 2/3축</b>으로 적습니다.</p>') +
      '<button class="row-link" data-act="macro">지표 값 직접 수정 →</button>' +
      '</section>'
    );
  }

  function sectionGlossary() {
    var pv = presetPreviewActive() ? presetView() : null;
    var bandLine = pv
      ? '지금 전략은 ' + pv.preset.label + ' · 이 계좌 ' + pv.meta.label + ' — 밴드 ±' + pv.bandPp + '%p, C6 ' + (pv.c6 ? 'ON' : 'OFF') + ', 계절 신호 ' + (pv.meta.fixed ? '미적용(완전 고정형)' : '적용') + '. 밴드 안쪽 차이는 거래하지 않습니다(수수료·세금 아끼기).'
      : '목표와 1%포인트 안쪽 차이는 거래하지 않습니다(수수료·세금 아끼기).';
    var items = [
      ['국면(계절)', '겨울=경기 둔화·물가 안정, 봄=회복, 여름=확장, 가을=둔화. 이 4계절은 공식 경기침체(NBER) 판정이 아니며, "여름 88점"은 확률이 아니라 모델 안에서 얼마나 잘 맞는지 나타내는 상대 점수입니다. AllStatic-Def10-K75 는 이 계절 신호를 쓰지 않는 완전 고정형입니다.'],
      ['그대로 두기 / 관찰 / 일부 실행 / 실행', 'HOLD / WATCH / CONFIRM / IMPLEMENT. 관찰은 매매를 멈추고, 일부 실행은 목표 차이의 40%만 옮깁니다.'],
      ['CORE / CYCLE / DEFENSE', '중심축(시장 전체) / 경기에 따라 기우는 위성 / 둔화 때 충격을 줄이는 방어 자산.'],
      ['매수 전 안전점검', '"지금 더 사도 되나?"를 이익·추세·가격으로 한 번 더 검사하는 문입니다.'],
      ['위험 한도 점검', '한 상품에 너무 몰리지 않았는지, 중심축이 너무 얇지 않은지 보는 마지막 안전장치입니다.'],
      ['밴드(전략별 ±%p)', bandLine],
      ['C6 4계층 위험 필터', 'L0 기반 계절 전략(① Dual-K75 의 한국 ISA K75_Core45)에만 적용됩니다. 완전 고정형(AllStatic-Def10-K75 · 미국 계좌 A_B5)은 C6 OFF(규칙상 미적용)입니다.'],
      ['신선도', '지표가 최신인지 표시입니다. 신선 / 주의 / 오래됨 / 날짜없음.'],
      ['현금성 대기', '안전점검에 막힌 비중을 억지로 다른 ETF에 넣지 않고 잠시 쌓아 두는 자리(SGOV·KOFR 등)입니다.'],
      ['IRR / TWR', 'IRR은 내가 넣은 돈과 시점을 반영한 연평균(내 적립 수익률), TWR은 납입 영향을 뺀 전략 자체 수익률입니다.'],
      ['최대 낙폭(MDD)', '일별 평가금액이 고점에서 가장 많이 떨어진 폭입니다.'],
    ];
    return (
      '<section class="card sec-glossary full"><details><summary>용어가 어려우면 여기부터 (쉬운 말 풀이)</summary><dl class="glossary">' +
      items.map(function (kv) { return '<dt>' + esc(kv[0]) + '</dt><dd>' + esc(kv[1]) + '</dd>'; }).join('') +
      '</dl></details></section>'
    );
  }

  /* ---------------- 한·미 경기 사이클 (15라운드 3축) ---------------- */

  function cySigned(v, d) {
    if (v == null || !isFinite(v)) return '—';
    return (v > 0 ? '+' : '') + Number(v).toFixed(d == null ? 2 : d);
  }

  /* C1 — 판정에 쓴 기준월 값과, 그 뒤에 나온 최신 발표값을 섞지 않고 나란히 적는다. */
  function cyLatestLag(latest, c) {
    if (!latest || !latest.m || !c || !c.asOf || latest.m === c.asOf || latest.v == null) return '';
    return ' · 최신 ' + esc(latest.m) + ' ' + pct(latest.v, 2) + '(판정 미반영)';
  }

  function cyTrack(v) {
    var x = Number(v);
    if (!isFinite(x)) return '<div class="cy-track"><span class="cy-mid"></span></div>';
    var w = Math.min(50, (Math.abs(x) / 3) * 50);
    return '<div class="cy-track"><span class="cy-mid"></span><span class="cy-fill ' + (x >= 0 ? 'up' : 'down') + '" style="width:' + w.toFixed(1) + '%"></span></div>';
  }

  function cyAxis(o) {
    return (
      '<div class="cy-axis">' +
      '<div class="cy-axis-top"><span class="cy-axis-name">' + esc(o.name) + '</span>' +
      '<span class="cy-axis-score">' + esc(o.score) + '</span>' +
      '<span class="tag ' + esc(o.tone || '') + '">' + esc(o.word) + '</span></div>' +
      cyTrack(o.v) +
      '<p class="cy-axis-note">' + o.note + '</p>' +
      '</div>'
    );
  }

  /* 4단계 시계 — 가로축 물가(낮음←→높음), 세로축 경기(약함↓↑강함).
   *  왼쪽 위 봄 → 오른쪽 위 여름 → 오른쪽 아래 가을 → 왼쪽 아래 겨울 = 그림에서 시계 방향. */
  function cyWheel(us, kr) {
    var C = 160;
    var R = 104;
    var rad = function (a) { return (a * Math.PI) / 180; };
    var pt = function (a, r) { return [C + r * Math.cos(rad(a)), C - r * Math.sin(rad(a))]; };
    var arcPath = function (a1, a2, r) {
      var A = pt(a1, r);
      var B = pt(a2, r);
      return 'M ' + A[0].toFixed(1) + ' ' + A[1].toFixed(1) + ' A ' + r + ' ' + r + ' 0 0 0 ' + B[0].toFixed(1) + ' ' + B[1].toFixed(1);
    };
    var bands = [
      { a1: 94, a2: 176, ko: '봄', en: 'Early', key: 'spring' },
      { a1: 4, a2: 86, ko: '여름', en: 'Mid', key: 'summer' },
      { a1: -86, a2: -4, ko: '가을', en: 'Late', key: 'autumn' },
      { a1: 184, a2: 266, ko: '겨울', en: 'Winter', key: 'winter' },
    ];
    var nowKey = (us.current && us.current.quadrant) || null;
    var phaseOf = function (side) {
      if (!side || !side.current) return null;
      return (MCE.cycle && MCE.cycle.phasePoint ? MCE.cycle.phasePoint(side.current) : null) || side.phase || null;
    };
    var svg = '<svg class="cy-svg" viewBox="0 0 320 320" role="img" aria-label="피델리티 4단계 사이클 위의 미국·한국 현재 위치">';
    svg += '<title>피델리티 4단계 사이클 — 봄(회복)·여름(확장)·가을(둔화)·겨울(경기 둔화·물가 안정) 위의 현재 위치</title>';
    // 축 십자
    svg += '<line x1="' + (C - R) + '" y1="' + C + '" x2="' + (C + R) + '" y2="' + C + '" stroke="#e6e7e1" stroke-width="1" />';
    svg += '<line x1="' + C + '" y1="' + (C - R) + '" x2="' + C + '" y2="' + (C + R) + '" stroke="#e6e7e1" stroke-width="1" />';
    bands.forEach(function (b) {
      var col = seasonFill(b.key);
      svg +=
        '<path d="' + arcPath(b.a1, b.a2, R) + '" fill="none" stroke="' + col + '" stroke-width="' +
        (b.key === nowKey ? 16 : 10) + '" stroke-linecap="round" opacity="' + (b.key === nowKey ? 1 : 0.42) + '" />';
      var mid = (b.a1 + b.a2) / 2;
      var L = pt(mid, R + 30);
      svg +=
        '<text x="' + L[0].toFixed(1) + '" y="' + (L[1] - 5).toFixed(1) + '" text-anchor="middle" font-size="15" font-weight="700" fill="' + seasonInk(b.key) + '">' +
        b.ko + '</text>' +
        '<text x="' + L[0].toFixed(1) + '" y="' + (L[1] + 13).toFixed(1) + '" text-anchor="middle" font-size="12" fill="#56655b">' + b.en + '</text>';
    });
    svg += '<text x="' + C + '" y="' + (C - R - 46) + '" text-anchor="middle" font-size="12" fill="#56655b">경기 강함</text>';
    svg += '<text x="' + C + '" y="' + (C + R + 46) + '" text-anchor="middle" font-size="12" fill="#56655b">경기 약함</text>';
    svg += '<text text-anchor="middle" font-size="12" fill="#56655b"><tspan x="' + (C + R + 38) + '" y="' + (C - 4) + '">물가</tspan><tspan x="' + (C + R + 38) + '" dy="15">높음</tspan></text>';
    svg += '<text text-anchor="middle" font-size="12" fill="#56655b"><tspan x="' + (C - R - 38) + '" y="' + (C - 4) + '">물가</tspan><tspan x="' + (C - R - 38) + '" dy="15">낮음</tspan></text>';

    function pin(phase, label, color, dash, rOff) {
      if (!phase) return '';
      var P = pt(phase.angleDeg, R + (rOff || 0));
      var out = '';
      if (rOff) {
        var A = pt(phase.angleDeg, R - 10);
        out += '<line x1="' + A[0].toFixed(1) + '" y1="' + A[1].toFixed(1) + '" x2="' + P[0].toFixed(1) + '" y2="' + P[1].toFixed(1) + '" stroke="' + color + '" stroke-width="1.2" stroke-dasharray="3 3" opacity="0.7" />';
      }
      out += '<circle cx="' + P[0].toFixed(1) + '" cy="' + P[1].toFixed(1) + '" r="13" fill="#fff" stroke="' + color + '" stroke-width="3"' + (dash ? ' stroke-dasharray="4 3"' : '') + ' />';
      out += '<text x="' + P[0].toFixed(1) + '" y="' + (P[1] + 3.6).toFixed(1) + '" text-anchor="middle" font-size="12" font-weight="800" fill="' + color + '">' + label + '</text>';
      return out;
    }
    svg += pin(phaseOf(us), 'US', '#1b1d1a', false, 0);
    var kPhase = phaseOf(kr);
    if (kPhase) svg += pin(kPhase, 'KR', '#8b8f86', true, -34);
    svg += '<circle cx="' + C + '" cy="' + C + '" r="3" fill="#d8dad2" />';
    svg += '</svg>';
    return svg;
  }

  /* 계절별 비중 — 지금 위치가 4계절 중심에 얼마나 가까운지(합계 100%). */
  var SEASON_ORDER = ['spring', 'summer', 'autumn', 'winter'];
  function cySeasonWeights(c) {
    if (!c || !MCE.cycle || !MCE.cycle.seasonWeights) return null;
    try {
      return MCE.cycle.seasonWeights(c);
    } catch (e) {
      return null;
    }
  }
  function topSeason(w) {
    if (!w) return null;
    return SEASON_ORDER.reduce(function (a, b) { return (w[b] || 0) > (w[a] || 0) ? b : a; }, SEASON_ORDER[0]);
  }

  /* 21라운드 — 히어로 제목은 '지금 어디쯤인가'를 말한다.
     엔진 displayVerdict 가 1등 계절 + 경계면 초/늦 접두어를 정한다(판정·실전 비중과 무관). */
  function cyDisplay(c, w) {
    if (!c || !MCE.cycle || !MCE.cycle.displayVerdict) return null;
    try {
      return MCE.cycle.displayVerdict(c, w || cySeasonWeights(c));
    } catch (e) {
      return null;
    }
  }
  /* 23라운드 ④ — 확정 국면(season) vs 현재 사분면(quadrant) 을 분리해 병기하고,
     유예(pending)면 몇 개월 더 확인해야 하는지 숫자로 적는다(미국·한국 동일).
     40R 합의 B-1 ⑥(경기 P0-1) — 엔진이 넘기는 `display`(기준월·확정·이번 달 후보·유사도)를
     그대로 써서 '하나의 현재 국면'처럼 읽히지 않게 네 가지를 따로 부른다. */
  function cySplitLine(c) {
    if (!c) return '';
    var KO = { spring: '봄', summer: '여름', autumn: '가을', winter: '겨울' };
    var d = c.display || null;
    var seasonKo = d ? d.confirmedLabel || '없음(미확정)' : c.season ? KO[c.season] : '없음(미확정)';
    var sinceTxt = d && d.confirmedSince ? ' <span class="cy-mini">(' + d.confirmedSince + ' 확정' + (d.monthsSinceConfirmed >= 3 ? ' · ' + d.monthsSinceConfirmed + '개월 경과' : '') + ')</span>' : '';
    var quadKo = d ? d.candidateLabel || '없음' : c.quadrant ? KO[c.quadrant] : '없음';
    var baseMonth = (d && d.baseMonth) || c.asOf || '—';
    var pending = c.status === 'pending';
    var remain = pending ? Math.max(0, 2 - (Number(c.streak) || 0)) : 0;
    var same = Boolean(c.season && c.quadrant && c.season === c.quadrant);
    var w = cySeasonWeights(c);
    var top = w ? topSeason(w) : null;
    var simTxt = top && w ? (d && d.similarityLabel ? d.similarityLabel : '유사도') + ' 1위 ' + KO[top] + ' ' + Number(w[top]).toFixed(1) + '%' : '';
    return (
      '<p class="cy-split"><b>기준월</b> ' + esc(baseMonth) +
      ' · <b>확정 국면</b> ' + esc(seasonKo) + sinceTxt + ' <span class="cy-mini">(2개월 연속 규칙)</span>' +
      ' · <b>이번 달 후보</b> ' + esc(quadKo) + (same ? ' <span class="cy-mini">(확정과 같음)</span>' : '') +
      ' · <b>확인 남은 개월</b> ' + (pending ? remain + '개월' : same ? '0개월(확정)' : c.status === 'weak' ? '— (신호 약함)' : '—') +
      (simTxt ? ' · <b>유사도</b> ' + esc(simTxt.replace(/^유사도 /, '')) : '') +
      '</p>'
    );
  }

  /* 히스테리시스 없이 그 달 G·I 부호만으로 보는 '가장 가까운 계절' — 막대 색에 쓴다. */
  function cyNearSeason(r) {
    if (!r) return null;
    if (!MCE.cycle || !MCE.cycle.nearestSeason) return r.season;
    try {
      return MCE.cycle.nearestSeason(r.g, r.i) || r.season;
    } catch (e) {
      return r.season;
    }
  }

  /* 20라운드 — 히어로 맨 앞의 4계절 비중 카드.
     21라운드 — 바로 아래 '지금 국면' 제목이 이 카드의 1등 계절과 같은 계절을 부르고,
     경계 구간이면 초/늦 접두어로 방향을 보인다(엔진 displayVerdict). */
  function cySeasonGrid(w) {
    if (!w) return '';
    var maxK = topSeason(w);
    return (
      '<div class="cy-seasons" role="list" aria-label="지금 경기·물가 위치가 각 계절에 가까운 정도(합계 100%)">' +
      SEASON_ORDER.map(function (k) {
        var v = Number(w[k]);
        if (!isFinite(v)) v = 0;
        var pctTxt = v.toFixed(1) + '%';
        return (
          '<div class="cy-season' + (k === maxK ? ' top' : '') + '" data-season="' + k + '" role="listitem" aria-label="' + esc(SEASON_HEX[k].ko + ' ' + pctTxt) + '">' +
          '<span class="cy-season-name">' + esc(SEASON_HEX[k].ko) + '</span>' +
          '<span class="cy-season-pct" style="color:' + seasonInk(k) + '">' + pctTxt + '</span>' +
          '<span class="cy-season-track"><i style="width:' + Math.max(3, Math.min(100, v)).toFixed(1) + '%;background:' + seasonFill(k) + '"></i></span>' +
          (k === maxK ? '<span class="cy-season-top">가장 가까움</span>' : '') +
          '</div>'
        );
      }).join('') +
      '</div>'
    );
  }

  /* 22라운드 ①-G — 4계절 % 아래에 '확률이 아니라 거리 지표'임을 직접 적는다.
     27라운드 E(⑤ P1) — '2축 상대 가중치 · 확률 아님 · 현재 조건에서의 포화값 · NFCI 미반영'을 숫자와 함께 적는다.
     28라운드 ② — 상한을 ±0.6 → ±1.0 으로 넓혔다. 화면 문구의 상한값은 엔진(CYCLE_PARAMS.weightClip)과
     같은 값이어야 하므로 아래 상수를 쓰고, tests/round28.test.js 가 둘을 대조한다. */
  var CY_WEIGHT_CLIP = 1.0; /* = engine CYCLE_PARAMS.weightClip (28라운드) */
  function cyPctNote(c) {
    var extra = '';
    if (c) {
      var w = cySeasonWeights(c);
      var top = w ? topSeason(w) : null;
      var ko = { spring: '봄', summer: '여름', autumn: '가을', winter: '겨울' };
      var clipTxt = CY_WEIGHT_CLIP.toFixed(1);
      var x = Math.min(1, Math.abs(Number(c.i)) / CY_WEIGHT_CLIP);
      var y = Math.min(1, Math.abs(Number(c.g)) / CY_WEIGHT_CLIP);
      var sat = [];
      if (x >= 0.999) sat.push('물가 I');
      if (y >= 0.999) sat.push('경기 G');
      if (top && w) {
        extra =
          ' 지금 값은 ' + (sat.length ? '<b>' + esc(sat.join('·')) + ' 가 상한(±' + clipTxt + ')에 붙은 포화값</b>' : '<b>포화 전</b>') +
          ' — ' + esc(ko[top]) + ' <b>' + Number(w[top]).toFixed(1) + '%</b>' +
          (sat.length ? '(더 움직여도 이 비율은 상한을 넘지 않습니다)' : '') + '.';
      }
    }
    return (
      '<p class="cy-note-mini">위 % 는 <b>보정된 확률이 아니라</b> <b>유사도(발생 확률 아님)</b> — 경기·물가 <b>2축 상대 가중치</b>로, 지금 (경기, 물가) 위치에서 4계절 중심까지의 거리를 정규화한 지표입니다(합 100%).' + extra +
      ' 이 계산에는 <b>NFCI·금리·신용이 들어 있지 않습니다</b> — 신용은 1번 탭의 HY OAS 가 맡고, 이 탭 NFCI 는 경보(권한 0)입니다.</p>'
    );
  }

  /* 40R 합의 B-1 ⑥(경기 P0-1) — 4계절 이름이 공식 경기침체 판정이 아니라는 문구(엔진 고정 문구). */
  function cyScopeNote(c) {
    var note = c && c.display && c.display.scopeNote;
    if (!note) return '';
    return '<p class="cy-note-mini cy-scope">' + esc(note) + '</p>';
  }

  /* 22라운드 ④ — 소프트-하드 괴리 배지·근거 줄. 조건에 맞을 때만 그린다(판정·비중 불변). */
  function cyDivergenceBlock(div) {
    if (!div || div.state === 'none') return '';
    var tone = div.state === 'active' ? 'warn' : div.state === 'forming' ? 'info' : div.state === 'resolved' ? 'good' : 'warn';
    var label =
      div.state === 'active'
        ? div.slow
          ? '심리-실물 괴리 · 감속'
          : '심리-실물 괴리'
        : div.state === 'forming'
          ? '심리-실물 괴리 형성 1개월째'
          : div.state === 'resolved'
            ? '심리-실물 괴리 해소'
            : '심리 하방 강화';
    var list = (div.checks || [])
      .map(function (k) {
        return (
          '<li><b>' + esc(k.m) + '</b> · ISM ' + esc((k.ism || []).join(' / ')) + ' → ' + esc(k.ismHits) + '/3개 ≥52 ' +
          '· CFNAI ' + (k.cfnai ? cySigned(k.cfnai.v, 2) + ' (' + esc(k.cfnai.m) + ')' : '—') +
          ' · 고용 ' + (k.payroll ? cySigned(k.payroll.v, 0) + '천 (' + esc(k.payroll.m) + ')' : '—') +
          ' → ' + (k.soft && k.hard ? '조건 충족' : k.soft ? '소프트만 충족' : '미충족') + '</li>'
        );
      })
      .join('');
    return (
      '<div class="cy-divergence">' +
      '<p class="dv-t"><span class="cy-badge ' + tone + '">' + esc(label) + '</span> <b>설문은 52 위, 실물은 0 아래</b></p>' +
      '<p class="dv-s">22라운드 합의 C — ISM 3종 중 2개 이상 ≥52 이면서 (CFNAI 3개월 평균 &lt;0 또는 비농업고용 전월비 ≤0) 인 달이 ' +
      '2개 이어질 때 경보입니다. 매매 차단은 없습니다.</p>' +
      '<ul class="dv-l">' + list + '</ul>' +
      '<p class="dv-n">' + esc(div.note) + '</p>' +
      '</div>'
    );
  }

  /* 22라운드 ③ — 무투표 확인 카드(산업생산·실질 소매판매). 국면 점수·투표에는 넣지 않는다. */
  function cyConfirmRow(o) {
    if (!o || !o.asOf) return '';
    var word = o.dir === 'up' ? '확장' : o.dir === 'down' ? '축소' : o.dir === 'flat' ? '횡보' : '—';
    var tone = o.dir === 'down' ? 'warn' : o.dir === 'up' ? 'good' : '';
    var tail = (o.rows || [])
      .slice(-6)
      .map(function (r) {
        return '<span class="cc-cell" title="' + esc(r.m + ' ' + r.v + (r.mom3 == null ? '' : ' · 3M ' + r.mom3 + '%')) + '"><i>' + esc(String(r.m).slice(5)) + '</i><b>' + pct(r.mom3, 1) + '</b></span>';
      })
      .join('');
    return (
      '<div class="cc-row">' +
      '<div class="cc-head"><span class="cc-name">' + esc(o.name) + '</span>' +
      '<span class="tag ' + tone + '">' + esc(word) + '</span></div>' +
      '<p class="cc-num">' + esc(o.asOf) + ' <b>' + (o.level == null ? '—' : Number(o.level).toLocaleString()) + '</b> ' + esc(o.unit || '') +
      ' · 3개월 연율 <b>' + pct(o.mom3, 1) + '</b> · ' + (o.yoy == null ? '전년동월비 값 없음(발표 공백)' : '전년동월비 ' + pct(o.yoy, 1)) + '</p>' +
      '<div class="cc-tail" aria-label="최근 6개월 3개월 연율">' + tail + '</div>' +
      '</div>'
    );
  }

  function cyConfirmCard(cf) {
    if (!cf || (!cf.indpro && !cf.rrsfs)) return '';
    return (
      '<div class="card cy-card cy-confirm">' +
      '<h2>확인용 실물 지표 <span class="cy-badge">무투표 · 판정 미반영</span></h2>' +
      '<p class="hint">22라운드 합의 E — 산업생산·실질 소매판매는 <b>국면 점수·투표에 넣지 않고</b> 실물 폭만 확인합니다. ' +
      '4종 투표로 올리는 것은 표본외 검증을 통과한 뒤입니다.</p>' +
      cyConfirmRow(cf.indpro) +
      cyConfirmRow(cf.rrsfs) +
      '</div>'
    );
  }

  /* D8 — 국면을 정하는 G·I 와 게이트로 쓰는 R·NFCI·T10Y3M 의 기준월이 다를 수 있어 따로 적는다. */
  function cyRefLine(c) {
    var rm = (c && c.refMonths) || null;
    var one = function (label, k) {
      if (!rm || !rm[k]) return label + ' 결측';
      var r = rm[k];
      return label + ' ' + r.m + (r.gap ? ' (' + r.gap + '개월 전 값)' : '');
    };
    return one('DFII5', 'dfii5') + ' · ' + one('NFCI', 'nfci') + ' · ' + one('10Y−3M', 't10y3m') +
      ' · ' + one('근원 PCE', 'corePce') + ' · ' + one('5Y5Y', 't5yifr') + ' · ' + one('DGS2', 'dgs2');
  }

  function cyStaleLine(c) {
    var stale = (c && c.staleAxes) || [];
    if (!stale.length) return '';
    var names = {
      cfnai: 'CFNAI',
      claims: '신규 실업수당',
      coreCpi: '근원 CPI',
      corePce: '근원 PCE',
      t5yifr: '기대인플레(5Y5Y)',
      dgs2: '2년물(DGS2)',
      dfii5: 'DFII5',
      dff: '기준금리(DFF)',
      nfci: 'NFCI',
      t10y3m: '10Y−3M',
    };
    return (
      '<p class="cy-basis-warn">결측 확인 — ' +
      stale.map(function (s) { return esc(names[s.key] || s.key) + (s.m ? ' ' + esc(s.m) + ' 이후 값 없음' : ' 값 없음'); }).join(' · ') +
      ' → 직전 관측값으로 보되, 기준월이 다르다는 점을 감안하세요.</p>'
    );
  }

  /* ── 로드맵 90 · 4단계 — 검증 등급 표시 ───────────────────────────────────
     이 블록은 '표시'만 한다. 판정·비중·주문 계산(engine/*, 1번 탭)에는 어떤 값도 넘기지 않는다.
     숫자는 화면용 상수이고, tests/roadmap90-step4.test.js 가 원자료와 대조한다(어긋나면 테스트가 깨진다).
       · 전진 스냅숏 수만 상수가 아니다 — 수집 때마다 다시 만드는 sla-data.js 에서 실제 캡처된 달을 센다(gradeForwardCount)
       · 과거 시점 복원 0% — data/macro-vintage-coverage.json 의 한국 계열 8개 모두 vintageAvailable=false
       · §7 관문 최선 2/6 — data/roadmap-90-step3-scoring.json 변형 C 의 US-C1·US-C2 (문턱은 아직 잠정)
     등급이 바뀌면 이 상수와 테스트를 함께 고친다. */
  var GRADE = {
    current: 'G0',
    stageLabel: '개발 완료 · 점수 미산정',
    gateLabel: '관문 미달 · 미인증',
    thresholdsProvisional: true,
    forward: { required: 12 },
    us: { revisedOnly: true, floorsPassed: 2, floorsJudged: 6 },
    kr: {
      track: 'K-Rev',
      tier: '참고 등급',
      vintageSeriesAvailable: 0,
      vintageSeriesTotal: 8,
      vintageRecoveredPct: 0,
      liveStart: '2027-01',
    },
  };

  /* 사전등록 v0.11 §4.4 고정 경고 문구 — 문구 고정·임의 변경 금지. 고치지 말 것. */
  var GRADE_KR_FIXED =
    '한국: 참고 등급 — 발표 시점 값(빈티지)을 복원할 공개 자료가 없어 과거 검증은 개정치 기준입니다. ' +
    '90점 인증은 2027-01 발표분부터의 전진 스냅숏으로만 합니다.';

  function gradeNum(a, b) {
    return String(a) + '/' + String(b);
  }

  /* K-Live 전진 스냅숏 수 = 2027-01 이후 실제로 캡처된 '달'의 수(사전등록 §4.4 '숫자는 실제 캡처 수').
     같은 달을 다시 뜬 판(r2)은 한 달로 센다. 요약 번들을 못 읽었으면 0 으로 꾸미지 않고 '—' 로 적는다. */
  function gradeForwardCount(sla) {
    if (!sla || !Array.isArray(sla.macroSnapshots)) return '—';
    var months = {};
    sla.macroSnapshots.forEach(function (s) {
      var m = String((s && s.month) || '');
      if (/^\d{4}-\d{2}$/.test(m) && m >= GRADE.kr.liveStart) months[m] = true;
    });
    return Object.keys(months).length;
  }

  /* 2번 탭 맨 위 — 두 나라의 검증 등급을 한 카드에 적는다.
     '미검증 상태를 확정처럼 표시'하지 않기 위한 카드다(§7.4 감점 항목). */
  function cyGradeCard() {
    var g = GRADE;
    var snap = gradeNum(gradeForwardCount(SLA), g.forward.required);
    return (
      '<div class="card cy-grade" role="note" aria-label="검증 등급">' +
      '<p class="cy-grade-h">검증 등급 <b>' + esc(g.current) + '</b> · ' + esc(g.stageLabel) +
        ' <span class="cy-badge warn">' + esc(g.gateLabel) + '</span></p>' +
      '<p class="cy-grade-line"><b>미국</b> — 개정치 참고(발표 시점 값 아님) · 12회 전진 스냅숏 <b>' + snap + '</b>' +
        ' · §7 필수 관문 최선 <b>' + gradeNum(g.us.floorsPassed, g.us.floorsJudged) + '</b> 통과' +
        (g.thresholdsProvisional ? '(잠정 문턱)' : '') +
        ' → <b>' + esc(g.gateLabel) + '</b></p>' +
      '<p class="cy-grade-line"><b>한국</b> Track <b>' + esc(g.kr.track) + '</b> <span class="cy-badge warn">' + esc(g.kr.tier) + '</span>' +
        ' — 과거 시점 복원 <b>' + g.kr.vintageRecoveredPct + '%</b>(복원 가능 계열 ' +
          gradeNum(g.kr.vintageSeriesAvailable, g.kr.vintageSeriesTotal) + ')' +
        ' · 전진 12회 <b>K-Live 축적 대기</b>(' + esc(g.kr.liveStart) + ' 발표분부터) · K-Live 스냅숏 <b>' + snap + '</b></p>' +
      '<p class="cy-grade-fixed">' + esc(GRADE_KR_FIXED) + '</p>' +
      '<p class="cy-grade-rm"><b>배지 제거 조건</b> — G3 최종 인증(국가별 문턱 + §7 필수 관문 전부 + 12회 전진 스냅숏)을 마치고 ' +
        '사용자가 승인할 때만 지웁니다. 그 전에는 화면에서 지우지 않습니다.</p>' +
      '<p class="cy-grade-note">점수는 사전등록 §7 문턱이 잠정값이라 내지 않습니다(게이트 c 승인 전). ' +
        '이 카드는 표시 전용이며 1번 탭 판정·비중 계산과 무관합니다.</p>' +
      '</div>'
    );
  }

  /* 히어로 상태줄에 붙는 짧은 등급 배지 — 자세한 숫자는 위 카드에 있다. */
  function cyGradeMakeUs() {
    return ' <span class="cy-badge warn" title="로드맵 90 검증 등급">G0 · ' + esc(GRADE.gateLabel) + '</span>';
  }

  function cyGradeMakeKr() {
    return (
      '<p class="cy-grade-warn" role="note"><b>Track ' + esc(GRADE.kr.track) + '</b> (' + esc(GRADE.kr.tier) +
      ' · 과거 시점 복원 ' + GRADE.kr.vintageRecoveredPct + '% · 전진 12회 K-Live 축적 대기)' +
      ' — K-Live 스냅숏 ' + gradeNum(gradeForwardCount(SLA), GRADE.forward.required) +
      '. 이 배지는 G3 최종 인증과 사용자 승인 전에는 지우지 않습니다(제거 조건은 위 ‘검증 등급’ 카드).</p>'
    );
  }

  /* D13 — 기존 '오늘의 판단'과 이 탭의 판정이 갈리는 이유를 1줄로 잇는다. */
  function cyBridge(us) {
    if (!model || !model.regime || !us || !us.current) return '';
    var todayWord = seasonWord(model.regime.label);
    var d = cyDisplay(us.current, cySeasonWeights(us.current));
    var cycBase = d ? d.topLabel : us.current.label;
    var cycWord = d ? d.icon + ' ' + d.label : us.current.label;
    var edge = d && d.badge ? ' (' + d.badge + ')' : '';
    var score = model.regime.fitness ? Math.round(model.regime.fitness[model.regime.key]) : null;
    if (todayWord === cycBase) {
      return (
        '<p class="cy-notice-b"><b>두 화면은 같은 판정입니다</b> — 기존 ‘오늘의 판단’도 ' + esc(todayWord) + ', 이 탭도 ' + esc(cycWord) + esc(edge) +
        '입니다(계산은 섞지 않은 별도 모델).</p>'
      );
    }
    return (
      '<p class="cy-notice-b"><b>두 화면의 판정이 왜 다른가</b> — 기존 ‘오늘의 판단’은 ' + esc(todayWord) + (score == null ? '' : ' ' + score + '점') +
      '인데, 이 탭은 ' + esc(cycWord) + esc(edge) +
      '입니다. 기존 모델은 ISM 설문(서베이) 지표가 강세를 가리키고, 이 모델은 CFNAI·신규 실업수당 같은 실물 지표와 물가 재가속을 봅니다.</p>'
    );
  }

  /* D7·D8·D9 — 계산 기준을 화면에 그대로 적는다(문구와 산식이 어긋나지 않게). */
  function cyBasis(meta, us) {
    return (
      '<div class="card cy-basis">' +
      '<h2>판정 기준 · 주의</h2>' +
      '<p><b>기준월 개별 표기</b> — 국면은 경기(G)·물가(I) 로 정하고, 금리·신용은 게이트로 봅니다. ' + esc(cyRefLine(us.current)) + '.</p>' +
      cyStaleLine(us.current) +
      '<p><b>빈티지</b> — ' + esc((meta && meta.vintage) || '현재 개정된 FRED 자료로 관측월별 재계산했습니다 — 당시 발표 빈티지(ALFRED)는 재현하지 않았습니다.') +
      ' 28라운드에서 2011-05 이후 구간을 실시간 빈티지로 검증하고 종결했습니다(아래 28라운드 결정 참고).</p>' +
      /* 27라운드 F(⑥ P1) — CFNAI 중복 가중과 22년 백테스트의 3지표 대체 규칙을 숨기지 않고 적는다. */
      '<p><b>CFNAI 중복 가중</b> — 경기 G = 0.6·Z(CFNAI) + 0.4·Z(−Δ₃ln 신규실업수당) 입니다. CFNAI 는 85개 지표를 묶은 합성지수라 <b>신규 실업수당 청구가 이미 안에 들어 있습니다</b>. ' +
      '그래서 같은 정보가 두 번 들어가는 <b>중복 가중</b>입니다 — 27라운드에 이 사실을 화면에 적었고, 가중치는 유지합니다(28라운드 P2 실측으로 A 60:40 유지 확정).</p>' +
      /* 28라운드 ② — 계절 비중 상한을 0.6 → 1.0 으로 넓혔고, 그 이유와 범위를 적는다. */
      '<p><b>계절 비중 상한 ±1.0 (28라운드)</b> — 4계절 % 의 (경기, 물가) 정규화 상한을 ±0.6 → <b>±1.0</b> 으로 넓혔습니다. ' +
      '±0.6 은 2004년 이후 달의 <b>17.2%</b> 를 포화시켰고(1등 계절이 상한에 붙어 G·I 가 더 움직여도 비중이 반응하지 않음), ±1.0 이면 6.2% 로 줄어듭니다. ' +
      '<b>국면 판정·목표비중·주문은 바뀌지 않았습니다</b> — 이 상한은 표시용 계절 비중과 시계 핀에만 쓰입니다.</p>' +
      '<p><b>22년 백테스트의 대체 규칙</b> — 3번 탭의 22년 시뮬레이션은 이 탭의 10지표 4축 엔진을 돌린 성과가 아니라 <b>INDPRO · UNRATE · HY OAS 3지표</b>로 축약한 규칙입니다. ' +
      'ALFRED 실시간 빈티지도 재현하지 않아 과거 판정에는 나중에 개정된 값이 섞입니다. 그래서 그 성과를 <b>현행 엔진의 검증 성과로 홍보하지 않습니다</b>.</p>' +
      '<p><b>규칙 범위</b> — NFCI·실질금리(R)는 <b>경보</b>입니다. 국면 판정과 목표비중에 쓰지 않으며, 신규 확대 보류 연동은 백테스트·24라운드 합의 전에는 켜지 않습니다.</p>' +
      /* 28라운드 ①③⑤ — 가중치 확정·게이트 폐기·빈티지 종결·BIS 는 접이식으로 묶는다.
         문구는 그대로 두되 펼치지 않은 상태로 두는 이유: 이 카드가 더 길어지면 좌우 2열 높이 균형이 깨진다(tools/check_cycle.py). */
      '<details class="cy-r28"><summary>28라운드 결정 — 가중치·게이트·빈티지·BIS</summary>' +
      '<p><b>가중치 A(60:40) 유지 확정</b> — B(80:20)·C(100:0)는 CAGR 차 0.02~0.06%p·MDD 0.1%p 로 <b>통계적 무차별 구간</b>, ' +
      'D(잔차)는 시작연도 창 11개 전부에서 열위(평균 −0.31%p)라 <b>기각</b>했습니다(docs/r28-p2-decisions.md).</p>' +
      '<p><b>위험자산 상한 캡(게이트) — 폐기·보류</b> — 금리 R &gt; +1.5 에 위험자산 상한을 거는 배선 계획은 28라운드 백테스트 후 <b>공식 폐기</b>했습니다. ' +
      '2022-10~2025-02 27개월 연속 주식을 깎았는데 그 구간은 회복 구간이었고, 2008·2020 최대낙폭은 건드리지 못했기 때문입니다(CAGR −0.38%p, MDD 개선 0). ' +
      'NFCI &gt; +1 일 때 −10%p 캡을 거는 안은 <b>꼬리보험 플래그(tailInsurance)</b>로 설계만 해 두고 <b>기본 OFF</b> 입니다 — 2008년 한 번(9개월)만 발동한 표본이라 자동 배선하지 않고, ' +
      '지금처럼 <b>경보 + 신규 확대 보류</b>로만 대응합니다. 자동으로 비중을 깎는 배선은 어디에도 없습니다.</p>' +
      '<p><b>빈티지 — 2011-05 이후 검증 종결</b> — 실시간 빈티지(ALFRED · 키 없이 웹 폼으로 184개 빈티지 확보)로 <b>2011-05 이후 구간을 검증하고 종결</b>했습니다 — ' +
      '첫 발표치와 현재 개정치가 0.1 넘게 다른 달이 37.1%, 확정 국면이 바뀐 달은 2.8%(178개월 중 5개월)로 결론을 뒤집을 크기가 아니었습니다. ' +
      '다만 CFNAI 의 첫 빈티지가 2011-05-23 이라 <b>2004~2011 구간은 실시간 재현이 불가</b>합니다(그 구간은 지금도 개정치 기준입니다).</p>' +
      '<p><b>중기 금융사이클(BIS) — P3 과제</b> — 민간신용/GDP · 실질주택가격 갭은 BIS 공개 벌크(무키)로 바로 받을 수 있고(한국 신용 256분기 · 주택가격 207분기 · 2026-Q2까지), ' +
      '지금은 <b>수집·그림자 표시까지만 허용</b>합니다. 판정·비중에는 넣지 않았고 모델 편입은 <b>P3 과제</b>로 등록했습니다(분기 주기 · 1~2분기 발표 지연 · 월간 파이프라인 추가 필요).</p>' +
      '</details>' +
      (us && us.current && (us.current.alertHistory || []).length
        ? '<p><b>경보 이력</b> — ' +
          (us.current.alertHistory || [])
            .map(function (a) {
              var nm = a.code === 'NFCI_STRESS' ? 'NFCI > +1 (신용 경색)' : 'R > +1.5 (실질금리 긴축)';
              return esc(nm) + ' <b>' + a.months + '개월</b>' + (a.months ? ' (' + esc(a.first) + '~' + esc(a.last) + ')' : '');
            })
            .join(' · ') +
          ' — 경보는 데이터(data/cycle.json)에 남기고, 판정·비중은 바꾸지 않습니다.</p>'
        : '') +
      '</div>'
    );
  }

  /* 21라운드 — 히어로 제목.
     경계(신호 약함 + 1·2등 근접)면 '☀️ 늦여름'처럼 방향을 보이고, 확실한 구간이면 '☀️ 여름(Mid) · 확장'. */
  function cyVerdict(c, d) {
    var label = d ? d.label : c.label;
    var icon = d ? d.icon : c.icon;
    var en = d ? d.en : c.en;
    var grade = d ? d.grade : c.grade;
    var key = d ? d.season : c.season || c.label;
    var pair = !!(d && d.mode === 'pair');
    var main = esc((icon ? icon + ' ' : '') + label + (pair ? '' : '(' + en + ') · ' + grade));
    var sub = '';
    if (pair) {
      sub =
        '<span class="cy-edge">' + esc(d.badge) + '</span>' +
        '<span class="cy-verdict-pcts">' +
        esc(d.topLabel + ' ' + d.topPct.toFixed(1) + '% · ' + d.secondLabel + ' ' + d.secondPct.toFixed(1) + '%') +
        '</span>';
    }
    return (
      '<p class="cy-verdict"><span class="cy-verdict-tag">지금 국면</span> ' +
      '<b style="color:' + seasonInk(key) + '">' + main + '</b></p>' +
      (sub ? '<p class="cy-verdict-sub">' + sub + '</p>' : '')
    );
  }

  /* 20라운드 — 최근 12개월 막대. 21라운드 — 색은 그 달 G·I로 본 '가장 가까운 계절'로 통일하고
     색 범례(계절 색 점 봄 · 여름 · 가을 · 겨울)를 바로 위에 붙인다. 2026-12-18 — 옛 색 이모지 대신
     막대와 같은 계절 색 토큰(var(--s-spring·summer·autumn·winter)) 점으로 그린다. 확정 전(유보·유예) 달은 0.72 로만 흐리다.
     22라운드 — 막대를 12칸 그리드로 세우고 각 막대 아래에 그 달의 년월을 1:1 로 적는다.
     연도는 첫 달과 해가 바뀌는 1월에만 윗줄로 붙이고(25 / 11 처럼 두 줄), 나머지는 두 자리 월만.
     오른쪽 끝 '25-11 → 26-10' 요약은 칸마다 월이 붙어 중복이라 없앴다. */
  function cyHistory(rows) {
    if (!rows || !rows.length) return '';
    var words = { spring: '봄', summer: '여름', autumn: '가을', winter: '겨울' };
    var last = rows.slice(-12);
    var cells = last
      .map(function (r, i) {
        var faded = r.status === 'weak' || r.status === 'pending';
        var mark = r.status === 'weak' ? ' · 확정 유보' : r.status === 'pending' ? ' · 확정 전' : '';
        var near = cyNearSeason(r);
        var ym = String(r.m || '').split('-');
        var mon = ym[1] || '';
        var yearLine = i === 0 || mon === '01' ? '<span class="cy-hist-y">' + esc("'" + String(ym[0] || '').slice(2)) + '</span>' : ''; /* '25 — 네 자리는 360px 에서 옆 칸과 겹친다 */
        return (
          '<span class="cy-hist-col" title="' +
          esc(r.m + ' ' + (near ? words[near] : '결측') + mark) + '">' +
          '<span class="cy-hist-cell' + (faded ? ' faded' : '') + '" data-season="' + esc(near || '') + '" style="background:' + seasonFill(near) + '"></span>' +
          '<span class="cy-hist-m">' + yearLine + '<span class="cy-hist-d">' + esc(mon) + '</span></span>' +
          '</span>'
        );
      })
      .join('');
    var legend = SEASON_ORDER.map(function (k) {
      return '<span class="cy-hist-legend-item"><span class="cy-hist-dot" data-season="' + k + '"></span>' + words[k] + '</span>';
    }).join('');
    return (
      '<div class="cy-hist" aria-label="최근 12개월 국면">' +
      '<span class="cy-hist-label"><b>최근 12개월 흐름</b> · 색 = 그 달의 국면(가장 가까운 계절) · 흐린 달 = 확정 전</span>' +
      '<span class="cy-hist-legend" aria-label="계절 색 범례">' + legend + '</span>' +
      '<span class="cy-hist-bars">' + cells + '</span>' +
      '</div>'
    );
  }

  /* 23라운드 — 미국 히어로 바로 아래에 같은 구성의 한국 히어로를 세운다.
     한국은 참고 판정이라 상태 줄에 '참고 · ECOS·KOSIS 실시간'과 수출 축 제외 여부를 그대로 적는다.
     판정·실전 비중은 건드리지 않고, 화면에 이미 있는 한국 3축 값을 같은 모양으로 한 번 더 보여 줄 뿐이다. */
  function cyKrHero(kr) {
    var kc = kr && kr.current;
    if (!kc) return '';
    var wKr = cySeasonWeights(kc);
    if (!wKr) return '';
    var dKr = cyDisplay(kc, wKr);
    var tone = kc.status === 'confirmed' ? 'ok' : 'warn';
    return (
      '<div class="card cy-hero cy-hero-kr">' +
      '<p class="cy-eyebrow">한국 기준 · ' + esc(kc.asOf) + ' · 지금 위치가 어느 계절에 가까운가</p>' +
      cySeasonGrid(wKr) +
      cyPctNote(kc) +
      '<div class="cy-hero-left">' +
      cyVerdict(kc, dKr) +
      cySplitLine(kc) +
      cyScopeNote(kc) +
      '<p class="cy-statusline"><span class="tag ' + tone + '">' + esc(kc.statusLabel) + '</span>' +
        ' <span class="cy-badge ' + (kr.live ? 'good' : 'warn') + '">참고 · ECOS·KOSIS ' + (kr.live ? '실시간' : '이전 값') + '</span>' +
        (kc.exportStreakWarn
          ? '<span class="cy-badge warn">수출 축 <b>3개월 이상 연속 제외</b>(' + (kc.exportExcludedMonths || 0) + '개월)</span>'
          : kc.exportAxisExcluded
            ? '<span class="cy-badge warn">수출 축 제외(이상치)</span>'
            : '') + '</p>' +
      cyGradeMakeKr() +
      '<p class="cy-cause">' + esc((dKr && dKr.why) || kc.why) + '</p>' +
      cyKrExportLine(kc) +
      '<div class="cy-chips">' +
      '<span class="pill">경기 G ' + cySigned(kc.g) + '</span>' +
      '<span class="pill">물가 I ' + cySigned(kc.i) + '%p</span>' +
      '<span class="pill">금리 R ' + cySigned(kc.r) + '</span>' +
      '</div>' +
      '</div>' +
      '<div class="cy-hero-right">' +
      '<p class="cy-trigger"><b>다음 트리거</b> — ' + esc(kc.trigger) + '</p>' +
      cyHistory(kr.rows) +
      '</div>' +
      '</div>'
    );
  }

  /* 28라운드 ④ — 수출 ±40% 제외를 '표기 문제'로 정확히 적는다.
     실제 적용 가중치(선행 100% / 수출 0%) · 연속 제외 기간 · '판정 불변'(처리 방식을 바꿔도 확정 국면이 같았다)을
     히어로(요약)에 함께 적고, 3축 카드 상세에도 같은 사실을 적는다. 판정·비중 산식은 바꾸지 않는다. */
  function cyKrExportLine(c) {
    if (!c || !c.exportAxisExcluded) return '';
    var p = (c.parts || {});
    var streak = Number(c.exportExcludedMonths) || 0;
    return (
      '<p class="cy-note-mini cy-export-line"><b>수출 축 제외</b> — 수출 YoY ' + cySigned(p.expYoY) + '%' +
      (streak >= 2 ? ' 가 <b>' + streak + '개월 연속</b> ±40%를 넘어' : ' 가 ±40%를 넘어') +
      ' 이 달 경기 G 는 선행지수 단독입니다 · 적용 가중치 <b>선행 100% / 수출 0%</b>' +
      ' (정상 달은 선행 60% / 수출 40%).' +
      ' <b>이 처리는 판정을 바꾸지 않습니다</b> — 같은 기간을 ±25%·±40% 윈저 캡과 원값으로 다시 계산해도' +
      ' 확정 국면이 달라진 달은 248개월 중 0~1개월이었습니다(28라운드 P2).</p>'
    );
  }

  /* 27라운드 C(② P0·P1) — 수출 축이 빠진 달의 실제 적용 가중치를 그대로 적는다(선행 100% / 수출 0%). */
  function cyExportWeights(c) {
    var w = c && c.exportAppliedWeights;
    if (!w) return '';
    var lead = Math.round(Number(w.lead) * 100);
    var exp = Math.round(Number(w.exports) * 100);
    return '적용 가중치 — 선행 ' + lead + '% / 수출 ' + exp + '%' + (exp === 0 ? ' <b>(수출 축 제외)</b>' : '');
  }

  /* 27라운드 C(P1) — 외수(수출 원지수)와 내수(선행지수)를 나란히 적어 디커플링이 보이게 한다.
     가용 범위: 수출금액(천불) 3개월 평균 · 경기선행지수 순환변동치. 물량·단가 분리, 소매판매·서비스는 미연동. */
  function cyKrSplitParts(c) {
    var p = (c && c.parts) || {};
    if (p.expYoY == null && p.leading == null) return '';
    var ext =
      '<div><b>외수 · 수출(원지수)</b><span>' +
      (p.exports3m == null
        ? '—'
        : (Number(p.exports3m) / 100000).toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '억달러 (3개월 평균, 천불 원자료)') +
      ' · 전년동월비 <b>' + cySigned(p.expYoY) + '%</b> (Z ' + cySigned(p.expZ) + ')</span></div>';
    var dom =
      '<div><b>내수 · 경기선행지수</b><span>' +
      (p.leading == null ? '—' : p.leading + ' (2020=100)') +
      ' · 3개월 변화 <b>' + cySigned(p.leadingMom3) + '</b> (Z ' + cySigned(p.leadingZ) + ')</span></div>';
    return (
      '<div class="cy-split-parts">' + ext + dom + '</div>' +
      '<p class="cy-note-mini">외수(수출)와 내수가 반대로 움직이면(디커플링) 경기 판정이 어느 쪽을 보고 있는지 이 줄에서 확인하세요. ' +
      '수출금액만 받아오므로 <b>물량·단가 분리 원지수</b>와 <b>소매판매·서비스업 지수</b>는 아직 미연동입니다(가용 범위).</p>'
    );
  }

  function cyUsCard(us) {
    var c = us.current;
    var p = c.parts || {};
    var L = us.latest || {};
    var gw = c.g >= 0.15 ? '확장' : c.g <= -0.15 ? '수축' : '중립';
    var iw = c.i > 0.3 ? '재가속' : c.i < -0.3 ? '둔화' : '안정';
    if (c.inflationConflict) iw = '방향 불일치';
    var rw = c.r >= 0.5 ? '긴축' : c.r <= -0.5 ? '완화' : '중립';
    var tone = function (w) { return w === '중립' || w === '안정' ? '' : 'warn'; };
    /* 22라운드 D — 물가는 근원 CPI + 근원 PCE 동일 비중. 방향이 갈리면 확정 유보. */
    var cpiLine =
      '근원 CPI 3M ' + pct(p.pi3, 2) + ' / 6M ' + pct(p.pi6, 2) + ' → ' + cySigned(p.iCpi) + '%p' +
      ' · 근원 PCE 3M ' + pct(p.pi3Pce, 2) + ' / 6M ' + pct(p.pi6Pce, 2) + ' → ' + cySigned(p.iPce) + '%p' +
      ' → 동일 비중 평균 <b>I ' + cySigned(c.i) + '%p</b>' +
      (c.i > 0.3 ? ' (재가속 기준 +0.3%p 초과)' : c.i < -0.3 ? ' (둔화 기준 −0.3%p 미만)' : ' (±0.3%p 안 = 안정)');
    if (c.inflationConflict) {
      cpiLine += '<br /><b class="warnish">근원 CPI와 근원 PCE의 3M−6M 방향이 달라 판정을 확정하지 않았습니다(확정 유보).</b>';
    }
    if (L.coreCpi && L.coreCpi.m && L.coreCpi.m !== c.asOf) {
      cpiLine += ' · 근원 CPI 최신 발표 ' + esc(L.coreCpi.m) + ': 3M ' + pct(L.coreCpi.pi3, 2) + ' / 6M ' + pct(L.coreCpi.pi6, 2);
    }
    if (L.corePce && L.corePce.m && L.corePce.m !== c.asOf) {
      cpiLine += ' · 근원 PCE 최신 발표 ' + esc(L.corePce.m) + ': 3M ' + pct(L.corePce.pi3, 2) + ' / 6M ' + pct(L.corePce.pi6, 2);
    }
    /* D12 — 신용 경색 게이트와 실질금리 긴축 경고를 한 배지에 섞지 않고 따로 적는다. */
    var gate = '';
    if (c.nfci == null) gate += '<span class="pill">신용 경색 경보: 판단 불가 (NFCI 결측 — 미집계)</span>';
    else if (c.nfci > 1) gate += '<span class="pill warn">신용 경색 경보: 발동 (NFCI ' + cySigned(c.nfci) + ' · 판정·비중 미반영)</span>';
    else gate += '<span class="pill good">신용 경색 경보: 미발동 (NFCI ' + cySigned(c.nfci) + ')</span>';
    if (c.r == null) gate += '<span class="pill">실질금리 긴축 경보: 판단 불가 (R 결측 — 미집계)</span>';
    else if (c.r > 1.5) gate += '<span class="pill warn">실질금리 긴축 경보: 발동 (R ' + cySigned(c.r) + ' > +1.5 · 판정·비중 미반영)</span>';
    else if (c.r >= 0.5) gate += '<span class="pill warn">실질금리 긴축 경고: 발동 (DFII5 ' + pct(p.dfii5, 2) + ' · 장기채/듀레이션 주의)</span>';
    else gate += '<span class="pill good">실질금리 긴축 경고: 미발동 (R ' + cySigned(c.r) + ')</span>';
    if (c.pivot) gate += '<span class="pill warn">겨울 경계: 금리 역전에서 막 플러스로 넘어온 달</span>';
    /* 22라운드 F — 기대인플레 경보는 판정 투표권 없이 배지로만 보여 준다. */
    var exp = c.expectation;
    if (exp) {
      gate +=
        '<span class="pill ' + (exp.alert ? 'warn' : 'good') + '">기대인플레 5Y5Y(T5YIFR) ' + pct(exp.v, 2) + ' · ' +
        (exp.alert ? '경보 — ' + pct(exp.threshold, 1) + ' 상향 이탈' : '경보 아님(기준 ' + pct(exp.threshold, 1) + ')') + '</span>';
    } else {
      gate += '<span class="pill">기대인플레 5Y5Y: 판단 불가(결측)</span>';
    }
    var ratePathLine = c.ratePath
      ? '<br />금리 기대경로 — DGS2−DFF <b>' + cySigned(c.ratePath.diff, 2) + '%p</b> (2년물 ' + pct(c.ratePath.dgs2, 2) +
        ' − 기준금리 ' + pct(c.ratePath.dff, 2) + ' · ' + esc(c.ratePath.m) + ' 월평균) <span class="cy-mini">참고(판정 미반영)</span>'
      : '<br />금리 기대경로 — DGS2 결측';
    var divBlock = cyDivergenceBlock(softHardBlock());
    return (
      '<div class="card cy-card">' +
      '<h2><span class="cy-dot us"></span>미국 3축 <span class="cy-badge">판정 기준</span></h2>' +
      '<p class="hint">' + esc(c.asOf) + ' 기준 · 경기·물가로 국면을 정하고 금리·신용은 게이트로 얹습니다.</p>' +
      cyAxis({
        name: '경기흐름',
        score: 'G ' + cySigned(c.g),
        word: gw,
        tone: tone(gw),
        v: c.g,
        note:
          'CFNAI 3개월 평균 <b>' + (p.cfnai == null ? '—' : p.cfnai) + '</b> (Z ' + cySigned(p.cfnaiZ) + ')' +
          ' · 신규 실업수당 <b>' + (p.claims == null ? '—' : Number(p.claims).toLocaleString()) + '건</b> (3개월 ' + cySigned(p.claimsImp) + '%)' +
          ' → 0.6·Z(CFNAI) + 0.4·Z(−Δ₃ln청구)',
      }) +
      cyAxis({ name: '물가', score: 'I ' + cySigned(c.i) + '%p', word: iw, tone: tone(iw), v: c.i * 3, note: cpiLine }) +
      cyAxis({
        name: '금리·신용',
        score: 'R ' + cySigned(c.r),
        word: rw,
        tone: tone(rw),
        v: c.r,
        note:
          '5년 실질금리(DFII5) <b>' + pct(p.dfii5, 2) + '</b> (판정 기준월 ' + esc(c.asOf) + ' 월평균, Z ' + cySigned(p.dfii5Z) + ')' +
          cyLatestLag(L.dfii5, c) +
          ' · 기준금리(DFF) <b>' + pct(p.dff, 2) + '</b> (판정 기준월 ' + esc(c.asOf) + ', 3개월 ' + cySigned(p.dff3) + '%p)' +
          cyLatestLag(L.dff, c) +
          ' · NFCI <b>' + cySigned(c.nfci) + '</b> · 10Y−3M <b>' + cySigned(p.t10y3m) + '%p</b>' +
          ratePathLine +
          '<br />기준월 — ' + esc(cyRefLine(c)),
      }) +
      '<div class="cy-gates">' + gate + '</div>' +
      divBlock +
      '</div>'
    );
  }

  /** 한국 물가축에 실제로 들어간 계열 이름. 항목 QA·ECOS 901Y009 는 총지수이므로 근원이라고 적지 않는다. */
  function cyKrCpiName(kr) {
    var core = (kr && kr.inflation && kr.inflation.core) || {};
    if (core.definition === 'legacy-headline') return '소비자물가 총지수(예전 계산)';
    if (/\/QA$|901Y009/.test(String(core.series || ''))) return '소비자물가 총지수(근원 아님 · 다음 수집에서 정정)';
    return '근원 CPI(농산물·석유류 제외)';
  }

  function cyKrCard(kr) {
    if (!kr || !kr.current) {
      return '<div class="card cy-card"><h2><span class="cy-dot kr"></span>한국 3축 <span class="cy-badge">참고</span></h2><p class="note">한국 지표가 아직 없습니다. ECOS·KOSIS 키를 등록하고 <code>node tools/build_cycle.mjs</code> 를 실행하면 채워집니다.</p></div>';
    }
    var c = kr.current;
    var p = c.parts || {};
    var L = kr.latest || {};
    var gw = c.g >= 0.15 ? '확장' : c.g <= -0.15 ? '수축' : '중립';
    var iw = c.i > 0.3 ? '재가속' : c.i < -0.3 ? '둔화' : '안정';
    var rw = c.r == null ? '—' : c.r >= 0.5 ? '긴축' : c.r <= -0.5 ? '완화' : '중립';
    var tone = function (w) { return w === '중립' || w === '안정' ? '' : 'warn'; };
    return (
      '<div class="card cy-card">' +
      '<h2><span class="cy-dot kr"></span>한국 3축 <span class="cy-badge ' + (kr.live ? 'good' : 'warn') + '">' + (kr.live ? 'ECOS·KOSIS 실시간' : '이전 값') + ' · 참고</span>' +
      (c.exportAxisExcluded && c.exportStreakWarn
        ? '<span class="cy-badge warn">수출 축 3개월 이상 연속 제외(' + (c.exportExcludedMonths || 0) + '개월)</span>'
        : c.exportAxisExcluded
          ? '<span class="cy-badge warn">수출 축 제외(이상치)</span>'
          : '') +
      '</h2>' +
      '<p class="hint">' + esc(c.asOf) + ' 기준 · 발표 시차 2~4주. 판정은 참고용이고, 한국 ISA 비중 조정(틸트)은 백테스트 검증 전까지 0%p 입니다.</p>' +
      cyAxis({
        name: '경기흐름',
        score: 'G ' + cySigned(c.g),
        word: gw,
        tone: tone(gw),
        v: c.g,
        note:
          '경기선행지수 순환변동치 <b>' + (p.leading == null ? '—' : p.leading) + '</b> (Z ' + cySigned(p.leadingZ) + ')' +
          ' · 수출 3개월 평균 전년동월비 <b>' + cySigned(p.expYoY) + '%</b> (Z ' + cySigned(p.expZ) + ')' +
          (cyExportWeights(c) ? '<br />' + cyExportWeights(c) : '') +
          (c.exportAxisExcluded
            ? '<br />수출 축 제외(이상치) — 이 달 경기 G 는 수출 가중 0, 선행지수 단독(g = leadZ)' +
              (c.exportExcludedMonths ? ' · <b>' + c.exportExcludedMonths + '개월째 연속</b>' : '') + '입니다.'
            : ''),
      }) +
      cyKrSplitParts(c) +
      cyAxis({
        name: '물가',
        score: 'I ' + cySigned(c.i) + '%p',
        word: iw,
        tone: tone(iw),
        v: c.i * 3,
        note: esc(cyKrCpiName(kr)) + ' 3M ' + pct(p.pi3, 2) + ' / 6M ' + pct(p.pi6, 2) + ' → I ' + cySigned(c.i) + '%p · 전년동월비 ' + pct(p.coreYoy, 2),
      }) +
      cyAxis({
        name: '금리',
        score: 'R ' + cySigned(c.r),
        word: rw,
        tone: tone(rw),
        v: c.r,
        note:
          '기준금리 <b>' + pct(p.baseRate, 2) + '</b> (판정 기준월 ' + esc(c.asOf) + ' · 3개월 ' + cySigned(p.baseChange3) + '%p)' +
          cyLatestLag(L.baseRate, c) +
          ' · 실질 기준금리(기준금리−근원CPI) <b>' + cySigned(p.realPolicy) + '%</b> (Z ' + cySigned(p.realZ) + ')' +
          (p.longRate != null ? ' · 국고10년 ' + pct(p.longRate, 2) : ''),
      }) +
      (kr.live
        ? ''
        : '<p class="note warn">이번 수집에서 한국 물가 자료를 새로 받지 못해 이전 값을 보여 줍니다. ' + esc((MCC && MCC.meta && MCC.meta.krSource && MCC.meta.krSource.note) || '사유가 기록되지 않았습니다.') + '</p>') +
      (c.exportAxisExcluded && c.exportStreakWarn
        ? '<p class="note warn"><b>수출 축 3개월 이상 연속 제외</b> — 수출 YoY ' + cySigned(p.expYoY) + '% 가 ' + (c.exportExcludedMonths || 0) +
          '개월째 ±40%를 넘어, 이 기간 경기 G 는 <b>' + (cyExportWeights(c) || '선행 100% / 수출 0%') + '</b> 로 계산됐습니다. ' +
          '수출을 빼고 보면 내수만으로 판정하는 셈이라, 해석할 때 수출 원지수와 내수 지표를 함께 보세요. ' +
          '이 처리는 <b>판정을 바꾸지 않습니다</b> — 처리 방식(현행 0% 제외 · ±25%·±40% 윈저 캡 · 원값)을 바꿔도 확정 국면은 같은 달이었습니다(28라운드 P2 검증).</p>'
        : c.exportAnomaly || c.exportAxisExcluded
          ? '<p class="note warn">수출 YoY ' + cySigned(p.expYoY) + '% — 계열 개편·단위 변경 같은 이상 신호입니다. 이 달은 ' + (cyExportWeights(c) || '수출 가중 0') + ' 으로 판정했습니다.</p>'
          : '') +
      cyKrRateLag(kr) +
      '</div>'
    );
  }

  /* D14 — 기준금리 기준월과 최신 발표월이 다를 때 그 차이를 1줄로 적는다. */
  function cyKrRateLag(kr) {
    var c = kr && kr.current;
    var L = (kr && kr.latest) || {};
    var base = L.baseRate;
    var p = (c && c.parts) || {};
    if (!c || !base || !base.m || p.baseRate == null || !c.asOf || base.m === c.asOf) return '';
    return (
      '<p class="note cy-lag">기준금리 — 판정 기준월(' + esc(c.asOf) + ') ' + pct(p.baseRate, 2) + ' 로 계산했습니다. 최신 발표월은 ' + esc(base.m) + ' ' + pct(base.v, 2) +
      ' 이지만, 판정 기준월이 ' + esc(c.asOf) + ' 이라 이번 판정에는 반영되지 않았습니다.</p>'
    );
  }

  function cyGuideCard(guide) {
    var rows = (guide.autumn.rows || []).map(function (r, i) {
      var w = guide.winter.rows[i] || {};
      return (
        '<tr><td>' + esc(r.key) + '</td>' +
        '<td class="' + (r.ban ? 'no' : '') + '">' + (r.ban ? '0% · 금지' : r.pct + '%') + '</td>' +
        '<td>' + (w.pct == null ? '—' : w.pct + '%') + '</td></tr>'
      );
    }).join('');
    var band = MCE.cycle && MCE.cycle.rebalanceBand;
    var examples = [30, 10, 5].map(function (w) {
      var v = band ? band(w) : Math.min(5, Math.max(2, 0.25 * w));
      return '<li>' + w + '% 목표 → <b>±' + Number(v).toFixed(1) + '%p</b> 벗어나면 다시 맞춤</li>';
    }).join('');
    return (
      '<div class="card cy-card cy-guide-card">' +
      '<h2>가을·겨울 방어자산 &amp; 리밸런싱 밴드 <span class="cy-badge">참고 가이드</span></h2>' +
      '<p class="hint">15라운드에서 만장일치로 정한 표입니다. 가을과 겨울은 방어자산이 다릅니다.</p>' +
      '<table class="tbl cy-guide-tbl"><thead><tr><th>방어자산</th><th>가을 (스태그)</th><th>겨울 (둔화·수축)</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="cy-guide-note"><b>가을</b> — ' + esc(guide.autumn.note) + '<br /><b>겨울</b> — ' + esc(guide.winter.note) + '</p>' +
      '<p class="cy-guide-note"><b>리밸런싱 밴드</b> — 목표비중의 25%를 쓰되 2%p보다 좁히지 않고 5%p보다 넓히지 않습니다: <code>clamp(0.25 × w, 2%p, 5%p)</code></p>' +
      '<ul class="cy-band">' + examples + '</ul>' +
      '</div>'
    );
  }

  /** 18라운드 ⑥ D11 — 한국 경기 모멘텀·국고3Y 스프레드는 '참고'로만 보여 준다(판정 불변). */
  /* ---------------- 29라운드 — v26 섀도우 카드 ----------------
   * 2번 탭에 "v26 통합 엔진이면 지금 어떻게 다른가"를 병렬로 적는다.
   * 29라운드 합의 A·I — 실전 비중·주문은 legacy 그대로이고, 이 카드는 기록·비교만 한다. */
  function cyV26Card() {
    var v = MCC && MCC.v26;
    if (!v) return '';
    var rows = [];
    ['us', 'kr'].forEach(function (key) {
      var side = v[key];
      if (!side || !side.current) return;
      var c = side.current;
      var w = side.season || {};
      var top = Object.keys(w).sort(function (a, b) { return w[b] - w[a]; })[0];
      var ko = { spring: '봄', summer: '여름', autumn: '가을', winter: '겨울' }[top] || '—';
      rows.push(
        '<div class="cy-v26-row">' +
        '<b>' + (key === 'us' ? '미국' : '한국') + ' v26</b>' +
        '<span>G ' + cySigned(c.g) + ' · I ' + cySigned(c.i) + '%p</span>' +
        '<span>' + esc(ko) + ' 우세 ' + (w[top] == null ? '—' : w[top] + '%') + '</span>' +
        '<span class="cy-v26-sub">' + esc(c.asOf || '') + '</span>' +
        '</div>',
      );
    });
    var cmp = [];
    ['us', 'kr'].forEach(function (key) {
      var side = v[key];
      if (!side || !side.compare || !side.compare.summary) return;
      var s = side.compare.summary;
      cmp.push(
        '<li><b>' + (key === 'us' ? '미국' : '한국') + '</b> — 최근 ' + s.monthsCompared + '개월 중 계절 판정이 다른 달 ' + s.seasonChangedMonths +
          '개(' + s.seasonChangedPct + '%) · 계절 비중 최대 차 ' + (s.maxDiffPp == null ? '—' : s.maxDiffPp + '%p') +
          ' · 평균 최대 차 ' + (s.avgMaxDiffPp == null ? '—' : s.avgMaxDiffPp + '%p') + '</li>',
      );
    });
    var miss = (v.missing && (v.missing.us || []).concat(v.missing.kr || [])) || [];
    var lastKr = v.kr && v.kr.compare && v.kr.compare.rows && v.kr.compare.rows[v.kr.compare.rows.length - 1];
    var spreadVal = lastKr && lastKr.v26 ? lastKr.v26.krCreditSpread : null;
    var rates = v.inputs && v.inputs.krRates;
    var preview = v26Preview();
    var previewHtml = '';
    if (preview && preview.rows.length) {
      previewHtml =
        '<details class="cy-v26-prev"><summary>1번 탭 목표비중 미리보기 — ' + esc(preview.account) + ' (legacy → v26)</summary>' +
        preview.rows.slice(0, 8).map(function (r) {
          var d = Math.round((r.v26 - r.legacy) * 10) / 10;
          return (
            '<div class="cy-v26-etf"><span>' + esc(r.name) + '</span>' +
            '<span>' + pct1(r.legacy) + '%</span><span>' + pct1(r.v26) + '%</span>' +
            '<span class="' + (d > 0 ? 'up' : d < 0 ? 'down' : '') + '">' + (d > 0 ? '+' : '') + d + '%p</span></div>'
          );
        }).join('') +
        '<p class="cy-v26-note">차이 0.5%p 이상만 적었습니다. 주문·단계 판정은 이 미리보기로 바꾸지 않습니다.</p></details>';
    }
    return (
      '<div class="card cy-card cy-v26">' +
      '<h2>29R 섀도우 — v26 통합 엔진 <span class="cy-badge">실전 미적용</span></h2>' +
      '<p class="hint">29라운드 5자 만장일치 A~J에 따라 v26을 <b>1번 탭과 병렬로만</b> 계산합니다. 지금 실전 목표비중·주문은 legacy-excel(10지표)이 정합니다 — 승격은 30라운드 심사입니다.</p>' +
      '<div class="cy-v26-grid">' + rows.join('') + '</div>' +
      (cmp.length ? '<ul class="cy-v26-cmp">' + cmp.join('') + '</ul>' : '') +
      '<p class="cy-v26-note"><b>한국 회사채 스프레드</b> — ' + (spreadVal == null ? '결측' : spreadVal + '%p') +
        ' (주의 1.2 · 경색 1.8%p, 2006~ ' + (rates && rates.spread ? rates.spread.months : '—') + '개월) · <b>표시·경보용</b>, 비중 산출에는 넣지 않습니다.</p>' +
      '<p class="cy-v26-note"><b>결측</b> — ' + (miss.length ? esc(miss.join(', ')) : '없음') + '. 빈 축은 0(중립)으로 대신 채우지 않습니다.</p>' +
      previewHtml +
      '</div>'
    );
  }

  /** v26 으로 계산했을 때의 계좌 목표비중(미리보기) — 실패하면 null. 전역 model 은 건드리지 않는다. */
  function v26Preview() {
    try {
      if (!MCC || !MCC.v26) return null;
      var account = accountDef();
      var share = v26ShareFor(account);
      if (!share) return null;
      var legacy = MCE.runModel(modelInput(account));
      var uni = MCE.runModel(Object.assign(modelInput(account), { allocationEngine: 'unified-v26', shareOverride: share }));
      var by = {};
      legacy.gates.rows.forEach(function (r) { by[r.etf] = r.strategyPct; });
      var out = uni.gates.rows
        .map(function (r) {
          return { etf: r.etf, name: r.name || r.etf, legacy: by[r.etf] || 0, v26: r.strategyPct || 0 };
        })
        .filter(function (r) { return Math.abs(r.v26 - r.legacy) >= 0.5; })
        .sort(function (a, b) { return Math.abs(b.v26 - b.legacy) - Math.abs(a.v26 - a.legacy); });
      return { account: account.name || account.id, rows: out };
    } catch (e) {
      return null;
    }
  }

  function cyRefCard(ref) {
    if (!ref || !ref.lead || !ref.lead.m) return '';
    var lead = ref.lead;
    var sp = ref.spread;
    var spPrev = null;
    (ref.rows || []).forEach(function (r) {
      if (r.spread != null && r.m !== (sp && sp.m)) spPrev = r;
    });
    var momWord = lead.mom3 == null ? '결측' : lead.mom3 >= 0.5 ? '확장 강도 유지' : lead.mom3 > 0 ? '확장 약화' : lead.mom3 > -1 ? '확장 강도 약화' : '수축 방향';
    var spreadWord = !sp ? '결측' : sp.spreadPp < 0 ? '역전' : '역전 아님 · 긴축 진행';
    var rows = (ref.rows || [])
      .map(function (r) {
        return (
          '<tr><td>' + esc(r.m) + '</td>' +
          '<td>' + (r.lead == null ? '—' : esc(String(r.lead))) + '</td>' +
          '<td>' + (r.mom3 == null ? '—' : cySigned(r.mom3, 2)) + '</td>' +
          '<td>' + (r.y3 == null ? '—' : pct(r.y3, 2)) + '</td>' +
          '<td>' + (r.base == null ? '—' : pct(r.base, 2)) + '</td>' +
          '<td><b>' + (r.spread == null ? '—' : cySigned(r.spread, 2) + '%p') + '</b></td></tr>'
        );
      })
      .join('');
    return (
      '<div class="card cy-card cy-ref">' +
      '<h2>참고 지표 — 한국 경기 모멘텀 · 국고3Y 스프레드 <span class="cy-badge">참고 · 판정 미반영</span></h2>' +
      '<p class="hint">D11 안(선행지수 3개월 모멘텀 + 국고3Y−기준금리)을 숫자로만 보여 줍니다. <b>기존 한국 판정식과 위 화면의 판정은 바꾸지 않았습니다.</b></p>' +
      '<div class="cy-ref-badges">' +
      '<span class="pill ' + (lead.mom3 != null && lead.mom3 < 0 ? 'warn' : '') + '">선행지수 3개월 모멘텀 ' + esc(lead.m) + ' · ' + cySigned(lead.mom3, 2) + ' (Z ' + cySigned(lead.momZ, 2) + ') → ' + esc(momWord) + '</span>' +
      (sp
        ? '<span class="pill ' + (sp.spreadPp < 0 ? 'warn' : '') + '">국고3Y−기준금리 ' + esc(sp.m) + ' · ' + cySigned(sp.spreadPp, 2) + '%p' +
          (spPrev ? ' (직전 ' + esc(spPrev.m) + ' ' + cySigned(spPrev.spread, 2) + '%p)' : '') +
          ' → ' + esc(spreadWord) + '</span>'
        : '<span class="pill">국고3Y−기준금리 결측</span>') +
      '</div>' +
      '<div class="tbl-wrap" tabindex="0" role="region" aria-label="옆으로 넘겨 보는 표"><table class="tbl cy-ref-tbl"><thead><tr><th>달</th><th>선행지수</th><th>3개월 모멘텀</th><th>국고3Y</th><th>기준금리</th><th>스프레드</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<p class="note">' + esc(ref.finding || '') + '</p>' +
      '<p class="hint">' + esc(ref.scope || '') + ' · <b>산식</b> ' + esc(ref.source || '') + '</p>' +
      '</div>'
    );
  }

  function cyFoot(meta, us, kr) {
    var src = (meta.sources.us || []).map(function (s) { return '<li><b>' + esc(s.name) + '</b> — ' + esc(s.desc) + '</li>'; }).join('');
    var srcKr = (meta.sources.kr || []).map(function (s) { return '<li><b>' + esc(s.name) + '</b> — ' + esc(s.desc) + '</li>'; }).join('');
    var lim = (meta.limitations || []).map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('');
    return (
      '<div class="card cy-card cy-foot"><details><summary>데이터 출처 · 계산 한계 (펼쳐 보기)</summary>' +
      '<p class="cy-foot-h">미국</p><ul class="cy-src">' + src + '</ul>' +
      '<p class="cy-foot-h">한국</p><ul class="cy-src">' + srcKr + '</ul>' +
      '<p class="cy-foot-h">한계</p><ul class="cy-src">' + lim + '</ul>' +
      '<p class="hint">' + esc(meta.lagNote || '') + '</p>' +
      '<p class="hint">생성 ' + esc(String(meta.builtAt).slice(0, 16).replace('T', ' ')) + ' UTC · 미국 ' + esc(us.current.asOf) + (kr && kr.current ? ' · 한국 ' + esc(kr.current.asOf) : '') + '</p>' +
      '</details></div>'
    );
  }

  /* 사이클 탭도 같은 규칙 — 좌우 독립 스택으로 빈 공간 없이 배치한다.
   * 방어자산 표는 폭이 필요한 3열 표라 두 열 아래에 전체 폭으로 둔다. */
  function cyColumns(us, kr) {
    var usCard = cyUsCard(us);
    var krCard = cyKrCard(kr);
    var basis = cyBasis(MCC.meta, us);
    var confirmCard = cyConfirmCard(us.confirm);
    var wide = !!(window.matchMedia && window.matchMedia('(min-width: 768px)').matches);
    if (!wide) return usCard + confirmCard + krCard + basis;
    return (
      '<div class="cy-cols">' +
      '<div class="cy-col">' + usCard + basis + '</div>' +
      '<div class="cy-col">' + krCard + confirmCard + '</div>' +
      '</div>'
    );
  }

  function renderCycle() {
    var el = document.getElementById('cycle');
    document.getElementById('hero').hidden = true;
    document.getElementById('sections').hidden = true;
    document.getElementById('backtest').hidden = true;
    hideExecUx();
    el.hidden = false;
    if (!MCC || !MCC.us || !MCC.us.current) {
      el.innerHTML = '<div class="card"><h2>경기 사이클 데이터가 없어요</h2><p class="note">tools/build_cycle.mjs 를 실행해 data/cycle.json 을 만들어 주세요.</p></div>';
      return;
    }
    var us = MCC.us;
    var kr = MCC.kr;
    var c = us.current;
    var tagTone = c.status === 'confirmed' ? 'ok' : 'warn';
    var wUs = cySeasonWeights(c);
    var dUs = cyDisplay(c, wUs);
    var sh = softHardBlock();
    var statusLine = c.statusLabel;
    el.innerHTML =
      '<h2 class="cy-title">한·미 경기 사이클 <span>(15라운드 3축 모델)</span></h2>' +
      cyGradeCard() +
      '<div class="cy-notice" role="note">' +
      '<p class="cy-notice-t">기존 \'오늘의 판단\'과는 별개로 돌아가는 모델입니다</p>' +
      '<p class="cy-notice-s">15라운드에서 합의한 <b>[경기흐름] × [물가] × [금리] 3축</b>을 조건부로 조합합니다(단순 합산 금지). 피델리티 4단계 사이클은 화면 뼈대로만 쓰고, 판정식은 우리 데이터로 만든 규칙입니다. 기존 화면의 판정·포트폴리오 계산에는 이 모델을 섞지 않았습니다.</p>' +
      cyBridge(us) +
      '</div>' +
      '<div class="card cy-hero">' +
      '<p class="cy-eyebrow">미국 기준 · ' + esc(c.asOf) + ' · 지금 위치가 어느 계절에 가까운가</p>' +
      cySeasonGrid(wUs) +
      cyPctNote(c) +
      '<div class="cy-hero-left">' +
      cyVerdict(c, dUs) +
      cySplitLine(c) +
      cyScopeNote(c) +
      '<p class="cy-statusline"><span class="tag ' + tagTone + '">' + esc(statusLine) + '</span>' +
        cyGradeMakeUs() +
        (c.boundary && !(dUs && dUs.badge) ? ' <span class="cy-boundary">' + esc(c.boundary) + '</span>' : '') +
        (sh && sh.state === 'active' ? ' <span class="cy-badge warn">심리-실물 괴리' + (sh.slow ? ' · 감속' : '') + '</span>' : '') +
        (sh && sh.state === 'forming' ? ' <span class="cy-badge info">심리-실물 괴리 형성 1개월째</span>' : '') +
        '</p>' +
      '<p class="cy-cause">' + esc((dUs && dUs.why) || c.why) + '</p>' +
      '<div class="cy-chips">' +
      '<span class="pill">경기 G ' + cySigned(c.g) + '</span>' +
      '<span class="pill">물가 I ' + cySigned(c.i) + '%p</span>' +
      '<span class="pill">금리 R ' + cySigned(c.r) + '</span>' +
      '<span class="pill ' + (c.nfci > 1 ? 'warn' : 'good') + '">NFCI ' + cySigned(c.nfci) + '</span>' +
      '</div>' +
      '</div>' +
      '<div class="cy-hero-right">' +
      '<p class="cy-trigger"><b>다음 트리거</b> — ' + esc(c.trigger) + '</p>' +
      cyHistory(us.rows) +
      '</div>' +
      '</div>' +
      cyKrHero(kr) +
      '<div class="card cy-card cy-wheel-card">' +
      '<div class="cy-wheel-side">' +
      '<h2>피델리티 4단계 사이클</h2>' +
      '<p class="hint">세로 = 경기(위 강함·아래 약함), 가로 = 물가(오른쪽 높음·왼쪽 낮음). 시계방향으로 봄(회복) → 여름(확장) → 가을(둔화) → 겨울(경기 둔화·물가 안정). 4계절 이름은 공식 경기침체 판정이 아닙니다.</p>' +
      '<div class="cy-legend">' +
      '<span><i class="pin-solid"></i>US · 미국 (판정 기준)</span>' +
      '<span><i class="pin-dash"></i>KR · 한국 (참고)</span>' +
      '</div>' +
      '</div>' +
      cyWheel(us, kr) +
      '</div>' +
      cyColumns(us, kr) +
      cyV26Card() +
      cyRefCard(kr && kr.reference) +
      cyGuideCard(MCC.guide || {}) +
      cyFoot(MCC.meta, us, kr);
    /* 29R UI — 두 히어로 카드의 윗선·배경 빛을 각자의 1등 계절 색으로 칠한다(값·판정 불변). */
    var usHeroEl = el.querySelector('.cy-hero:not(.cy-hero-kr)');
    if (usHeroEl && dUs && dUs.season) usHeroEl.setAttribute('data-season', String(dUs.season));
    var krHeroEl = el.querySelector('.cy-hero-kr');
    if (krHeroEl && kr && kr.current) {
      var wKrHero = cySeasonWeights(kr.current);
      var dKrHero = wKrHero ? cyDisplay(kr.current, wKrHero) : null;
      if (dKrHero && dKrHero.season) krHeroEl.setAttribute('data-season', String(dKrHero.season));
    }
  }

  /* 768px 이상에서는 좌·우 열을 각각 독립 세로 스택으로 흘린다.
   * 왼쪽 카드가 짧고 오른쪽이 길 때 그리드 행 높이 맞춤으로 생기던 큰 빈 공간을 없앤다.
   * 모바일(<768px)은 기존 순서 그대로 1열이다. */
  function sectionsHtml() {
    var wide = !!(window.matchMedia && window.matchMedia('(min-width: 768px)').matches);
    var banner = cycleCombineBanner();
    var pv = presetPreviewActive() ? presetView() : null;
    var activeLabel = pv ? pv.preset.label + ' · 이 계좌 ' + pv.meta.label : 'L0 (오리지널 4계절)';
    var refNote = pv
      ? '<p class="note ref-note"><b>참고 — 오리지널 4계절(L0) 분석</b> · 현재 전략 <b>' + esc(activeLabel) + '</b>' + (pv.meta.fixed ? '은 계절 신호를 쓰지 않는 완전 고정형입니다.' : '은 L0 기반 계절 규칙(C6 ON · ±1%p 밴드)입니다.') + ' 아래 4축·국면·안전 규칙 상세는 L0 분석(참고)이며, 목표 비중·주문은 위 30초 판단·1분 주문표·이번 달 조정이 기준입니다.</p>'
      : '';
    /* v46 3-3 — 판정 이력 · 운영 무결성(SLA) 읽기 전용 카드(접힘)를 맨 아래에 붙인다. */
    var slaCard = slaViewHtml(SLA);
    if (!wide) {
      return banner + refNote + sectionAxes() + sectionRegimeMix() + sectionOrders() + sectionChecks() + sectionStopList() + sectionData() + sectionGlossary() + slaCard;
    }
    return (
      banner +
      refNote +
      '<div class="sec-cols">' +
      '<div class="sec-col">' + sectionAxes() + sectionRegimeMix() + '</div>' +
      '<div class="sec-col">' + sectionOrders() + sectionChecks() + '</div>' +
      '</div>' +
      sectionStopList() +
      sectionData() +
      sectionGlossary() +
      slaCard
    );
  }

  function hideExecUx() {
    var sb = document.getElementById('strategy-bar');
    if (sb) sb.hidden = true;
    var q30 = document.getElementById('quick30');
    if (q30) q30.hidden = true;
    var bs = document.getElementById('buy-sheet');
    if (bs) bs.hidden = true;
  }

  function renderToday() {
    document.getElementById('hero').hidden = false;
    document.getElementById('backtest').hidden = true;
    document.getElementById('cycle').hidden = true;
    document.getElementById('sections').hidden = false;
    /* 2026-12-24 v43 — 전략 선택기(운영 2개: AllStatic-Def10-K75 · ① Dual-K75) → 30초 판단 → 1분 매수 주문표 */
    var sb = document.getElementById('strategy-bar');
    if (sb) {
      sb.hidden = false;
      sb.innerHTML = strategyBarHtml();
    }
    /* v45 3-2 — 미백업 변경 배너(dirty flag + 월 리마인드) · 상태 파싱 오류 경고 */
    refreshBackupBanner();
    /* 45R K-④ — 최상단 30초 판단 카드 → 바로 아래 1분 매수 주문표 → 기존 상세 히어로·섹션 */
    var q30 = document.getElementById('quick30');
    if (q30) {
      q30.hidden = false;
      q30.innerHTML = quick30Html();
    }
    var bs = document.getElementById('buy-sheet');
    if (bs) {
      bs.hidden = false;
      bs.innerHTML = buySheetHtml();
    }
    renderHero();
    document.getElementById('sections').innerHTML = sectionsHtml();
  }

  /* ---------------- 백테스트 ---------------- */
  function btCfg(id) {
    var a = MCB && MCB.accounts[id];
    if (!a) return null;
    var raw = state.bt[id] || {};
    var dcaDefault = a.currency === 'USD' ? 1000 : 100;
    var lumpDefault = a.currency === 'USD' ? 10000 : 1000;
    var cfg = {
      mode: raw.mode === 'lump' ? 'lump' : 'dca',
      dcaAmount: raw.dcaAmount != null ? raw.dcaAmount : raw.amount != null && raw.mode !== 'lump' ? raw.amount : dcaDefault,
      lumpAmount: raw.lumpAmount != null ? raw.lumpAmount : raw.amount != null && raw.mode === 'lump' ? raw.amount : lumpDefault,
      startYear: raw.startYear || Number(a.start.slice(0, 4)),
      pause: Boolean(raw.pause),
      showIndex: raw.showIndex !== false,
      /* 18라운드 ①C6 — 기본 ON 규칙(실전 비중 적용은 사용자 승인 전) · ②C7 — 기본 OFF 実験, 기본값 B안 */
      c6: raw.c6 !== false,
      c7: Boolean(raw.c7),
      c7v: raw.c7v === 'A' ? 'A' : 'B',
    };
    cfg.amount = cfg.mode === 'lump' ? cfg.lumpAmount : cfg.dcaAmount;
    state.bt[id] = cfg;
    return cfg;
  }

  /** 18라운드 ①·② — 과거 월말 신호(FRED 로 미리 계산해 둔 값)를 꺼낸다. */
  function btFilterSignals(id) {
    var a = MCB && MCB.filters && MCB.filters.accounts && MCB.filters.accounts[id];
    return a && a.months && a.months.length ? a.months : null;
  }

  /** 33라운드 G항 — 백테스트에 넘길 계좌. 역할(roles)을 실제로 확정해서 넘긴다.
   *  예전에는 데이터 계좌를 그대로 넘겨서 roles 가 배열이거나 없는 빌드에서 C6 가 조용히 꺼졌다.
   *  지금은 resolveRoles 로 (roles → roles 배열 → etfs[].role) 순서로 풀고, 그래도 없으면 화면에 경고를 띄운다. */
  function btFilterAccount(a) {
    var resolved = MCE.filters.resolveRoles(a);
    return {
      keys: a.keys,
      roles: resolved.roles,
      targetsBySeason: a.targetsBySeason,
      costBps: a.costBps,
      taxRate: a.taxRate,
      lotSize: a.lotSize,
      annualCap: a.annualCap,
      currency: a.currency,
    };
  }

  function runBt(id, opts) {
    return runBtCore(id, btCfg(id), opts);
  }

  /* 45R K-④ — 같은 계산을 화면 설정과 무관한 '계좌 기본 설정'으로 돌리기 위한 분리(계산식 불변). */
  function runBtCore(id, cfg, opts) {
    opts = opts || {};
    var a = MCB.accounts[id];
    var unit = a.currency === 'USD' ? 1 : 10000;
    var amount = Math.max(0, Number(cfg.amount) || 0) * unit;
    var start = Math.max(Number(a.start.slice(0, 4)), Number(cfg.startYear) || 0);
    var startDate = start + '-01-01';
    var base = {
      series: { dates: a.dates, prices: a.prices, seasons: MCB.macro.seasons },
      account: {
        keys: a.keys,
        /* 31라운드 P0-③ — 계좌가 상한·역할을 선언하면 시뮬레이터가 cycleCap 을 강제한다.
           data/backtest.json 계좌에는 두 필드가 없어 지금 화면 수치는 그대로다(선언이 생기면 자동 적용). */
        roles: a.roles,
        limits: a.limits,
        targetsBySeason: a.targetsBySeason,
        costBps: a.costBps,
        taxRate: a.taxRate,
        lotSize: a.lotSize,
        annualCap: a.annualCap,
        currency: a.currency,
      },
      indexKey: a.indexKey,
      config: {
        mode: cfg.mode,
        amount: amount,
        start: startDate,
        end: btSeasonEnd(a),
        bandPp: 1,
        pause: { enabled: opts.pause == null ? Boolean(cfg.pause) : Boolean(opts.pause), triggerDrawdownPct: 15, durationMonths: 12 },
        withStarts: opts.withStarts !== false,
      },
    };
    /* ①C6·②C7 은 targetsTransform 훅으로만 작용한다 — 신호가 없으면 예전 동작 그대로다. */
    var signals = btFilterSignals(id);
    var useC6 = cfg.c6 !== false;
    var useC7 = Boolean(cfg.c7);
    var ft = signals && (useC6 || useC7)
      ? MCE.filters.makeFilterTransform({
          account: btFilterAccount(a),
          signals: signals,
          seasons: MB_SEASONS(),
          c6: useC6,
          c7: useC7 ? cfg.c7v : false,
          c8: false,
        })
      : null;
    if (ft) base.config.targetsTransform = ft.transform;
    var res = MCE.backtest.runBacktest(base);
    if (ft) {
      var c7hits = ft.decisions.filter(function (d) { return d.cap7 != null && d.cap7 < 100; });
      res.filters = {
        c6: useC6,
        c7: useC7 ? cfg.c7v : null,
        summary: MCE.filters.summarizeFilterRun(ft.decisions, ft.diagnostics),
        rolesSource: ft.diagnostics.rolesSource,
        rolesMissing: ft.diagnostics.rolesMissing,
        inactiveMonths: ft.diagnostics.inactiveMonths,
        c7Months: c7hits.length,
        c7MinCap: c7hits.reduce(function (m, d) { return Math.min(m, d.cap7); }, 100),
        recent: ft.decisions.slice(-13),
      };
    } else if (signals) {
      res.filters = { c6: false, c7: null, summary: null, off: true };
    }
    return res;
  }

  function MB_SEASONS() {
    return (MCB && MCB.macro && MCB.macro.seasons) || {};
  }
  /** 간이 시뮬레이션의 마지막 날 — 국면이 정해진 달의 마지막 거래일.
   *  그달 국면은 전달 산업생산이 나와야(보통 그달 중순) 정해진다. 그 전에는 마지막 달이 비어 있고, 엔진은 빈 달을 만나면
   *  계산을 거부한다(v47 A3 — '여름'으로 채우지 않는다). 그래서 매달 초·중순마다 비교 카드와 시뮬레이션이 통째로 사라졌다.
   *  빈 달을 채우지 않고 그 앞 달까지만 계산한다. 중간 달이 비어 있으면 자료 오류이므로 엔진이 그대로 거부한다. */
  function btSeasonEnd(a) {
    var seasons = MB_SEASONS();
    var dates = a.dates || [];
    for (var i = dates.length - 1; i >= 0; i -= 1) {
      if (dates[i] <= a.end && seasons[dates[i].slice(0, 7)]) return dates[i];
    }
    return a.end;
  }
  /** 계산이 최신 거래일보다 앞에서 끝났으면 그 이유 한 줄. */
  function btEndNote(a, end) {
    if (!a || !end || end.slice(0, 7) >= String(a.end).slice(0, 7)) return '';
    return String(a.end).slice(0, 7) + ' 국면이 아직 정해지지 않아 ' + end + '까지만 계산했습니다(전달 산업생산이 발표되면 늘어납니다).';
  }

  function btLabel(a) {
    var cfg = btCfg(a.id);
    return { unit: a.currency === 'USD' ? '$' : '만원', mode: cfg.mode };
  }

  /** C2 — 헤더 기간은 '계좌 시작일'이 아니라 '선택한 시작연도(데이터가 시작되는 첫 거래일)' 기준이다. */
  function effStart(a, cfg) {
    var s = String(cfg.startYear) + '-01-01';
    return s < a.start ? a.start : s;
  }

  function btPeriodText(a, cfg) {
    return accountLabel(a) + ' · ' + effStart(a, cfg) + ' ~ ' + a.end + ' · ' + a.indexLabel + ' 비교';
  }

  /* ---------------- 백테스트: 기준·정의·균형 설명 (3단계 7개안 ③④⑥⑦) ---------------- */
  function btMixText(res) {
    var mix = res.meta.benchmarkMix || {};
    return Object.keys(mix)
      .sort(function (x, y) { return mix[y] - mix[x]; })
      .map(function (k) { return k + ' ' + mix[k].toFixed(1) + '%'; })
      .join(' · ');
  }

  function shortDate(iso) {
    var p = String(iso || '').split('-');
    return p.length === 3 ? Number(p[1]) + '/' + Number(p[2]) : String(iso || '');
  }

  /** ISA 두 계좌는 실제 상장 ETF·지표가 아니라 가정으로 근사했으므로 이름에 표시한다. */
  function accountLabel(a) {
    return a.id === 'us-direct' ? a.name : a.name + '(가정)';
  }

  function fxText(a) {
    if (a.id === 'us-isa') return '기초자산 달러 수익률 × 원/달러(KRW=X) 원화 환산 · 환헤지 상품(IEF·TLT)은 환효과 0으로 가정';
    if (a.id === 'kospi-isa') return '원화 그대로(환율 변환 없음)';
    return '달러 그대로(원화 환산 없음)';
  }

  /** ⑦ 계좌별 기준일을 따로 보여준다 — 미국 12/11, 한국 12/14 처럼 시장별 마지막 거래일이 다르다. */
  function btDatesLine() {
    if (!MCB) return '';
    var us = MCB.accounts['us-direct'];
    var kr = MCB.accounts['kospi-isa'];
    if (!us || !kr) return '';
    return (
      '가격 기준일 — 미국 계좌 ' + us.end + '(' + shortDate(us.end) + ') · 한국 ISA ' + kr.end + '(' + shortDate(kr.end) +
      ') · 시장별 마지막 거래일이 달라 계좌마다 다릅니다'
    );
  }

  /* ---------------- 18라운드 ①②③ — 시뮬레이션 규칙 UI ---------------- */

  /** ③ C8 — 표시용 트리거. 매수 로직은 넣지 않았다. */
  function btC8Block() {
    var sig = btFilterSignals(tab);
    if (!sig) return '';
    var latest = sig[sig.length - 1];
    var on = Boolean(latest.b);
    var num = function (v) { return v == null ? '—' : Number(v).toFixed(2) + '%'; };
    return (
      '<div class="bt-c8 ' + (on ? 'on' : '') + '">' +
      '<p class="bt-c8-h"><b>금리인하·장기채 참고 트리거</b> <span class="tag ' + (on ? 'warn' : '') + '">' + (on ? '발동' : '미발동') + '</span> <span class="dim">' + esc(latest.m) + ' 기준</span></p>' +
      '<p>10년 금리 ' + num(latest.t) + ' vs 3개월 평균 ' + num(latest.t3) + ' · 신규 실업수당 증가 ' + (latest.u ? '예' : '아니오') + ' · 선행지수 음전환 ' + (latest.l ? '예' : '아니오') + '</p>' +
      '<p class="dim">자동 매수는 넣지 않았습니다(표시 전용). 과거 가을 27개월 중 9회 발동했고, 2022-07 발동은 TLT 급락 구간이었습니다 — 다시 쓰려면 ‘정책금리 인하 전환 또는 실질금리 하락’ 조건이 필요합니다.</p>' +
      '</div>'
    );
  }

  function btRuleControls(cfg) {
    var has = Boolean(btFilterSignals(tab));
    return (
      '<div class="bt-rules" role="group" aria-label="18라운드 규칙">' +
      '<p class="bt-rules-t">18라운드 합의 규칙 <span>시뮬레이션에만 적용 — ‘오늘의 판단’ 목표비중은 그대로</span></p>' +
      '<label class="bt-check"><input type="checkbox" id="bt-c6"' + (cfg.c6 ? ' checked' : '') + (has ? '' : ' disabled') + ' />' +
      '<span>C6 4계층 리스크 필터</span><em class="tag ' + (cfg.c6 ? 'ok' : '') + '">기본 ON 규칙</em></label>' +
      '<p class="bt-rule-note">위험자산 상한 100/80/65/45/30% (지수 10개월선·변동성 25%·NFCI·실업수당). <b>실전 비중 적용은 별도 승인 전</b>입니다. 방어 개선은 주로 2008년 1회에 집중됐고, <b>표본 외(2016년~) 개선 폭은 +0.1%p</b>입니다(9.99/−22.3 vs 10.50/−22.4). 미국 직투 CAGR −0.29%p·MDD +3.4%p, 한국 ISA CAGR +0.19%p·MDD +5.4%p, 발동 83/266개월.</p>' +
      '<label class="bt-check"><input type="checkbox" id="bt-c7"' + (cfg.c7 ? ' checked' : '') + (has ? '' : ' disabled') + ' />' +
      '<span>C7 연속 낙폭 감속</span><em class="tag">실험 · 기본 OFF</em></label>' +
      '<div class="bt-c7-row">' +
      '<span>낙폭 상한</span>' +
      '<select id="bt-c7v"' + (cfg.c7 ? '' : ' disabled') + ' aria-label="C7 낙폭 상한 안">' +
      '<option value="B"' + (cfg.c7v === 'B' ? ' selected' : '') + '>B안 — −18% 단계 삭제·−20% 통합(기본값)</option>' +
      '<option value="A"' + (cfg.c7v === 'A' ? ' selected' : '') + '>A안 — −18% → 50%</option>' +
      '</select>' +
      '</div>' +
      '<p class="bt-rule-note warn">과거 백테스트 기준 <b>C6 단독 대비 수익률 저하</b>가 생겼습니다(미국 직투 −0.14%p · 한국 ISA −1.86%p, MDD 개선 0.0%p). −18% 단계는 낙폭을 줄이지 못 하고 상한 변경만 늘렸습니다.</p>' +
      btC8Block() +
      (has ? '' : '<p class="note warn">이 빌드의 데이터에 18라운드 월말 신호가 없어 C6·C7 을 적용할 수 없습니다.</p>') +
      '</div>'
    );
  }

  /** 시뮬레이션 결과 위에 ‘어떤 규칙이 걸렸는지’를 먼저 적는다. */
  function btRulesLine(res) {
    var f = res.filters;
    if (!f) return '';
    if (f.off) {
      return (
        '<div class="bt-rules-on">' +
        '<p class="bt-rules-on-h">적용한 규칙</p>' +
        '<p>C6·C7 모두 <b>꺼짐</b> — 18라운드 이전과 같은 기본 전략으로 계산했습니다.</p>' +
        '</div>'
      );
    }
    if (!f.summary) return '';
    var s = f.summary;
    var last = s.last || {};
    var parts = [];
    if (f.c6 && f.c7) {
      parts.push(
        '위험자산 상한이 걸린 달 <b>' + s.activeMonths + '/' + s.months + '개월</b> · 최저 상한 <b>' + s.minCap + '%</b>(' + esc(s.minCapMonth) + ') <span class="dim">— C6·C7 중 낮은 상한을 적용</span>',
      );
      if (last.signals != null) parts.push('최근 판정 ' + esc(last.month) + ' — 위험신호 ' + last.signals + '개 → 상한 ' + last.cap + '%');
    } else if (f.c6) {
      parts.push('C6 — 위험자산 상한이 걸린 달 <b>' + s.activeMonths + '/' + s.months + '개월</b> · 최저 상한 <b>' + s.minCap + '%</b>(' + esc(s.minCapMonth) + ')');
      if (last.signals != null) parts.push('최근 판정 ' + esc(last.month) + ' — 위험신호 ' + last.signals + '개 → 상한 ' + last.cap + '%');
    } else {
      parts.push('C6 — 꺼짐(기본 전략 그대로)');
    }
    if (f.c7) {
      parts.push('C7 ' + f.c7 + '안 — 낙폭 상한이 걸린 달 <b>' + f.c7Months + '/' + s.months + '개월</b>' + (f.c7Months ? ' · 최저 상한 ' + f.c7MinCap + '%' : ''));
    }
    return (
      '<div class="bt-rules-on">' +
      '<p class="bt-rules-on-h">적용한 규칙</p>' +
      (f.rolesMissing ? '<p class="note warn">이 계좌에는 자산 역할(CORE·CYCLE·DEFENSE) 정보가 없어 <b>C6 상한이 실제로는 걸리지 않았습니다</b>. 계산 결과는 상한 없는 기본 전략과 같습니다 — 역할 표를 확인해 주세요.</p>' : '') +
      parts.map(function (p) { return '<p>' + p + '</p>'; }).join('') +
      '<p class="dim">C6·C7 은 시뮬레이션 안에서만 적용됩니다. ‘오늘의 판단’의 실제 추천 비중은 바꾸지 않았습니다.' +
      (f.c6 || f.c7 ? ' 시작연도별 범위 표는 상한 없이 기본 전략으로 계산했습니다.' : '') +
      '</p>' +
      '</div>'
    );
  }

  /** ④ C9 — 반대통화(USD↔KRW) 성과. 일별 기준가(NAV)에 환율을 곱해 다시 잰다. */
  function btOtherCurrency(res, a) {
    if (!a.fx || !res.meta.nav || !a.fx.length) return null;
    var i0 = a.dates.indexOf(res.meta.start);
    if (i0 < 0) return null;
    var fx0 = a.fx[i0];
    if (!fx0) return null;
    var series = [];
    for (var i = 0; i < res.meta.nav.length; i += 1) {
      var fxi = a.fx[i0 + i];
      if (fxi == null) continue;
      series.push(a.currency === 'USD' ? res.meta.nav[i] * (fxi / fx0) : res.meta.nav[i] * (fx0 / fxi));
    }
    if (series.length < 30) return null;
    var years = (Date.parse(res.meta.end) - Date.parse(res.meta.start)) / (365.25 * 86400000);
    if (!(years > 0)) return null;
    var cagr = (Math.pow(series[series.length - 1] / series[0], 1 / years) - 1) * 100;
    var peak = -Infinity;
    var mdd = 0;
    series.forEach(function (v) {
      if (v > peak) peak = v;
      var dd = (v / peak - 1) * 100;
      if (dd < mdd) mdd = dd;
    });
    return { currency: a.currency === 'USD' ? 'KRW' : 'USD', cagr: cagr, mdd: mdd };
  }

  function btGate(res, a) {
    var h = res.headline;
    var cagr = h.twrAnnual;
    var mdd = h.mdd && h.mdd.pct;
    if (cagr == null || mdd == null) return '';
    var other = btOtherCurrency(res, a);
    var nativeCur = a.currency;
    var line = function (cur, c, m, ok) {
      return (
        '<span class="gate-line ' + (ok ? 'gate-ok' : 'gate-no') + '">' + (ok ? '✓' : '✗') + ' ' + esc(cur) + ' ' + pct1(c) + ' / ' + pct1(m) + (ok ? ' · 통과' : ' · 미달') + '</span>'
      );
    };
    var levels = [
      { label: '① 통과(Pass)', cond: '연 9% · 낙폭 −25%', ok: function (c, m) { return c >= 9 && m >= -25; } },
      { label: '② 목표(Target)', cond: '연 10% · 낙폭 −20%', ok: function (c, m) { return c >= 10 && m >= -20; } },
      { label: '③ 도전(15%)', cond: '연 15%', ok: function (c) { return c >= 15; } },
    ];
    var rows = levels.map(function (lv) {
      var okN = lv.ok(cagr, mdd);
      var okO = other ? lv.ok(other.cagr, other.mdd) : null;
      return (
        '<tr><td>' + esc(lv.label) + '<br /><span class="dim">' + esc(lv.cond) + '</span></td>' +
        '<td>' + line(nativeCur, cagr, mdd, okN) + (other ? line(other.currency, other.cagr, other.mdd, okO) : '<span class="gate-line gate-no">반대통화 판정 불가 — 환율 자료 부족</span>') + '</td></tr>'
      );
    }).join('');
    /* 2027-01-02 P1 — 반대통화 성과가 없으면(null) 이중 게이트는 통과가 아니라 '판정 불가'다.
     * 예전에는 other 가 없으면 반대통화 조건을 참으로 쳐서 한쪽 통화만으로 이중 게이트를 통과시켰다. */
    var bothOk = function (fn) { return Boolean(other) && fn(cagr, mdd) && fn(other.cagr, other.mdd); };
    var dualLevel = !other ? null : bothOk(levels[2].ok) ? '③ 도전(15%)' : bothOk(levels[1].ok) ? '② 목표(Target)' : bothOk(levels[0].ok) ? '① 통과(Pass)' : null;
    var dualRow =
      '<tr class="gate-dual"><td><b>④ 이중 게이트</b><br /><span class="dim">USD·KRW 동시(①~③ 기준)</span></td>' +
      '<td><span class="gate-line ' + (other ? (dualLevel ? 'gate-ok' : 'gate-no') : 'gate-no') + '">' +
      (!other ? '판정 불가 — 반대통화 성과를 계산할 수 없습니다(환율 자료 부족)' : dualLevel ? '두 통화가 동시에 넘은 가장 높은 단계 — ' + esc(dualLevel) + ' · 통과' : '두 통화가 동시에 넘은 단계 없음 · 미달') +
      '</span></td></tr>';
    return (
      '<div class="bt-block bt-gate"><h3>목표 게이트 — 4단 표기</h3>' +
      '<p class="hint">지금 설정으로 다시 잰 값입니다. ①~③ 은 기준통화와 반대통화를 따로 보고(한 줄에 하나씩), ④ 이중 게이트는 두 통화가 <b>동시에</b> 통과한 가장 높은 단계입니다(한쪽만 통과한 단계는 인정하지 않습니다).</p>' +
      '<div class="tbl-wrap" tabindex="0" role="region" aria-label="옆으로 넘겨 보는 표"><table class="tbl bt-gate-tbl"><thead><tr><th>게이트</th><th>수익률 / 최대낙폭 · 판정</th></tr></thead><tbody>' +
      rows + dualRow + '</tbody></table></div>' +
      '<p class="note">18라운드 실측(전체 기간·매월 $1,000/₩1,000,000)에서는 <b>어떤 변형도 USD·KRW 동시 통과가 없었습니다</b>. 미국 ISA는 원화 단독 10.96%/−20.2%(Target 0.2%p 차 미달)이고, C6를 켜면 10.59%/−19.7%로 <b>원화 단독 Target 을 통과</b>합니다 — 달러 기준은 9.41%/−37.4%로 실패했습니다.</p>' +
      (a.id === 'us-isa'
        ? '<p class="note">이 계좌의 원화 단독 판정은 위 표의 <b>' + esc(nativeCur) + ' 기준</b> 열입니다. 달러 기준은 반대통화 열로 확인하세요.</p>'
        : '') +
      '</div>'
    );
  }

  /** ④ 무엇을 어떻게 계산했는지 화면에 그대로 공개한다. */
  function btBasis(res, a) {    var m = res.meta;
    var lump = m.mode === 'lump';
    var tax = m.taxRate
      ? '매도 실현차익 ' + Math.round(m.taxRate * 100) + '% 과세(기본공제·손익통산 미적용)'
      : '과세이연(ISA)' + (m.annualCap ? ' · 연 납입한도 ' + Math.round(m.annualCap / 10000).toLocaleString('ko-KR') + '만원' : '');
    return (
      '<div class="bt-basis">' +
      '<p class="bt-basis-h">이 숫자가 계산된 기준</p>' +
      '<p><b>기간</b> ' + esc(m.start) + ' ~ ' + esc(m.end) + ' (' + Number(m.years).toFixed(1) + '년) · <b>기준일</b> ' + esc(m.end) + ' 종가(' + esc(shortDate(m.end)) + ')' +
      (freshNotice() ? ' · ' + esc(freshNotice().text) : '') +
      '</p>' +
      (lump
        ? '<p><b>매수</b> 시작일 종가에 한 번 매수 · 추가 납입 없음 · 납입금 단위 발행도 같은 종가 가정</p>'
        : '<p><b>매수·납입</b> 매월 첫 거래일 종가 매수 · 납입금 단위 발행도 동일 종가 가정</p>') +
      '<p><b>IRR</b> 납입 시점을 반영한 연환산 수익률(내가 실제로 넣은 돈 기준) · <b>TWR</b> 납입을 뺀 전략 자체 수익률(일별 기준가)' + tip(TIPS.irr) + tip(TIPS.twr) + '</p>' +
      '<p><b>MDD</b> 납입을 뺀 일별 기준가(단위가치)가 고점에서 가장 많이 떨어진 폭 · 회복까지 걸린 개월 병기' + tip(TIPS.mdd) + '</p>' +
      '<p><b>배당</b> 수정종가에 재투자(원천징수 미반영) · <b>비용</b> 거래 ' + m.costBps + 'bp · <b>세금</b> ' + esc(tax) + '</p>' +
      '<p><b>환율</b> ' + esc(fxText(a)) + '</p>' +
      '<p><b>혼합 벤치마크</b> ' + esc(btMixText(res)) + ' — 4국면 배분을 단순 평균해 고정한 비중, ' + (lump ? '같은 날 같은 금액을 한 번에 넣은 결과' : '같은 날짜·같은 금액으로 적립한 결과') + '</p>' +
      '</div>'
    );
  }

  /** ③ 한 숫자만 보고 오해하지 않도록, 같은 자산구성(혼합)을 1차 기준으로 놓고 지수를 참고로 붙인다. */
  function btBalance(res, a) {
    var h = res.headline;
    var idx = h.index;
    var bench = h.bench;
    var bits = [];
    bits.push('<b>1차 비교는 같은 자산구성(혼합 벤치마크)</b>입니다 — 국면 타이밍만 뺀 고정 비중이라 전략의 규칙만 따로 볼 수 있습니다.');
    if (bench && bench.twrAnnual != null && h.twrAnnual != null && bench.mdd && h.mdd.pct != null) {
      var dTwr = h.twrAnnual - bench.twrAnnual;
      var dMdd = h.mdd.pct - bench.mdd.pct; // +면 덜 빠졌다
      bits.push(
        '전략 자체 수익률(TWR)은 ' + pct1(h.twrAnnual) + '로 혼합 ' + pct1(bench.twrAnnual) + '보다 ' + Math.abs(dTwr).toFixed(1) + '%p ' +
          (dTwr >= 0 ? '높고' : '낮고') + ', 최대낙폭은 ' + pct1(h.mdd.pct) + '로 혼합 ' + pct1(bench.mdd.pct) + '보다 ' + Math.abs(dMdd).toFixed(1) + '%p ' +
          (dMdd >= 0 ? '작습니다(방어).' : '큽니다(이 구간엔 방어 효과가 없었습니다).'),
      );
    }
    if (idx && idx.twrAnnual != null && idx.mdd && idx.mdd.pct != null) {
      bits.push(
        '참고로 ' + esc(a.indexLabel) + ' 100% 고정은 TWR ' + pct1(idx.twrAnnual) + ' · 최대낙폭 ' + pct1(idx.mdd.pct) +
          '입니다 — 채권·금을 섞은 전략과 지수 100%는 비교 조건이 다릅니다.',
      );
    }
    bits.push('위의 <b>IRR</b>은 내가 넣은 돈 기준, <b>TWR</b>은 납입 시점을 뺀 전략 자체 수익률입니다 — 여기 비교는 TWR로 합니다.');
    if (h.mdd.pct < 0 && h.mdd.recoveryMonths == null) {
      bits.push(
        '낙폭 ' + pct1(h.mdd.pct) + '는 ' + esc(h.mdd.peakDate) + ' 고점 대비 아직 회복하지 못한 ' +
          '<b>진행형 낙폭</b>입니다 — 끝난 낙폭이 아니라 지금도 그 안에 있습니다.',
      );
    }
    if (a.id === 'us-isa') bits.push('미국 ISA는 국내상장 ETF 대신 기초자산의 달러 수익률을 원화로 환산한 <b>가정값</b>입니다(상품 보수·추적오차 제외).');
    if (a.id === 'kospi-isa') bits.push('한국 지표 장기 시계열이 없어 한국 계좌에도 <b>미국 신호를 그대로</b> 적용했습니다(가정).');
    if (!bits.length) return '';
    return (
      '<div class="bt-balance"><p class="bt-basis-h">균형해서 읽기</p>' +
      bits.map(function (b) { return '<p>' + b + '</p>'; }).join('') +
      '</div>'
    );
  }

  /** C5 — 평가금액 바로 아래에서 '낙폭 방어'만 먼저 보여 준다. */
  function btDefense(res) {
    var h = res.headline;
    var b = h.bench;
    if (!b || !b.mdd || b.mdd.pct == null || h.mdd == null || h.mdd.pct == null) return '';
    var d = h.mdd.pct - b.mdd.pct; // +면 덜 빠졌다
    var better = d >= 0;
    return (
      '<div class="bt-defense ' + (better ? 'good' : 'warn') + '">' +
      '<span class="k">낙폭 방어</span>' +
      '<p>' +
      (better
        ? '같은 자산구성(혼합)보다 최대낙폭이 <b>' + Math.abs(d).toFixed(1) + '%p 작습니다</b>'
        : '이 구간에서는 같은 자산구성(혼합)보다 최대낙폭이 <b>' + Math.abs(d).toFixed(1) + '%p 큽니다</b>') +
      ' <span class="dim">혼합 ' + pct1(b.mdd.pct) + ' vs 전략 ' + pct1(h.mdd.pct) + '</span></p>' +
      '</div>'
    );
  }

  /** ⑥ 납입 시점 효과로 IRR이 TWR보다 커진 계좌는 그 사실을 그 자리에서 말한다. */
  function btIrrTwrNote(res) {
    var h = res.headline;
    if (h.irr == null || h.twrAnnual == null) return '';
    var gap = h.irr - h.twrAnnual;
    var mustShow = res.meta.accountId === 'kospi-isa';
    if (!mustShow && gap < 2) return '';
    return (
      '<p class="bt-deflate">납입 시점 효과로 IRR(' + pct1(h.irr) + ')이 전략 자체 수익률(TWR ' + h.twrAnnual.toFixed(2) + '%)보다 높게 나왔습니다. ' +
      '초반에 넣은 돈이 오래 굴러간 효과이지, 같은 규칙이 매년 ' + pct1(h.irr) + '씩 벌었다는 뜻이 아닙니다.' + tip(TIPS.irr) + '</p>'
    );
  }

  function chartSvg(res) {
    var monthly = res.monthly;
    var n = monthly.length;
    if (!n) return '';
    var W = 760;
    var narrow = typeof window !== 'undefined' && window.innerWidth < 640;
    var H = narrow ? 500 : 300;
    var L = 8;
    var R = 8;
    var T = 18;
    var B = 26;
    var max = 1;
    monthly.forEach(function (m) {
      [m.value, m.contributed, m.benchmark, m.index].forEach(function (v) {
        if (v != null && v > max) max = v;
      });
    });
    max *= 1.04;
    var x = function (i) { return L + (n <= 1 ? 0 : (i / (n - 1)) * (W - L - R)); };
    var y = function (v) { return H - B - (Math.max(0, v) / max) * (H - T - B); };
    var line = function (key) {
      var d = '';
      for (var i = 0; i < n; i += 1) {
        var v = monthly[i][key];
        if (v == null) continue;
        d += (d ? ' L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1);
      }
      return d;
    };
    var area = function (key) {
      var d = 'M' + x(0).toFixed(1) + ' ' + y(0).toFixed(1);
      var started = false;
      for (var i = 0; i < n; i += 1) {
        var v = monthly[i][key];
        if (v == null) continue;
        d += ' L' + x(i).toFixed(1) + ' ' + y(v).toFixed(1);
        started = true;
      }
      if (!started) return '';
      d += ' L' + x(n - 1).toFixed(1) + ' ' + y(0).toFixed(1) + ' Z';
      return d;
    };
    var idx = function (date) {
      for (var i = 0; i < n; i += 1) if (monthly[i].date >= date) return i;
      return n - 1;
    };
    var mdd = res.headline.mdd;
    var shade = '';
    if (mdd && mdd.peakDate && mdd.troughDate && mdd.pct < 0) {
      var a = idx(mdd.peakDate);
      var b = idx(mdd.troughDate);
      shade =
        '<rect class="mdd-shade" x="' + x(a).toFixed(1) + '" y="' + T + '" width="' + Math.max(2, x(b) - x(a)).toFixed(1) + '" height="' + (H - T - B) + '" />' +
        '<text class="mdd-label" x="' + ((x(a) + x(b)) / 2).toFixed(1) + '" y="' + (T + 12) + '" text-anchor="middle">최대 낙폭</text>';
    }
    var yearTicks = '';
    var years = [0, Math.round((n - 1) / 2), n - 1];
    years.forEach(function (i, k) {
      yearTicks += '<text class="x-label" x="' + x(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + (k === 0 ? 'start' : k === 2 ? 'end' : 'middle') + '">' + monthly[i].date.slice(0, 4) + '</text>';
    });
    return (
      '<svg class="bt-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="납입원금과 평가금액 추이">' +
      shade +
      '<path class="area-contrib" d="' + area('contributed') + '" />' +
      '<path class="area-value" d="' + area('value') + '" />' +
      (n ? '<path class="line-index" d="' + line('index') + '" />' : '') +
      '<path class="line-bench" d="' + line('benchmark') + '" />' +
      '<path class="line-contrib" d="' + line('contributed') + '" />' +
      '<path class="line-value" d="' + line('value') + '" />' +
      yearTicks +
      '</svg>'
    );
  }

  function btTiles(res) {
    var cur = res.meta.currency;
    var h = res.headline;
    var contributionLabel = res.meta.mode === 'lump' ? '처음 넣은 돈' : '총 납입';
    return (
      '<div class="bt-tiles">' +
      '<div class="bt-tile"><span class="k">' + contributionLabel + '</span><b class="v">' + esc(btMoney(h.contributed, cur)) + '</b></div>' +
      '<div class="bt-tile"><span class="k">지금 평가금액</span><b class="v">' + esc(btMoney(h.value, cur)) + '</b></div>' +
      '<div class="bt-tile"><span class="k">손익</span><b class="v ' + (h.pnl >= 0 ? 'up' : 'down') + '">' + (h.pnl >= 0 ? '+' : '') + esc(btMoney(h.pnl, cur)) + '</b><span class="s">' + (h.pnlPct == null ? '—' : signed(h.pnlPct) + '%') + '</span></div>' +
      '</div>'
    );
  }

  function btHeadline(res) {
    var h = res.headline;
    var mdd = h.mdd;
    var rec = mdd.recoveryMonths == null ? (mdd.pct === 0 ? '낙폭 없음' : '아직 회복 전') : Math.round(mdd.recoveryMonths) + '개월';
    var loss = h.lossVsContrib;
    return (
      '<p class="bt-facts">' +
      '<span>기간 <b>' + esc(res.meta.start) + ' ~ ' + esc(res.meta.end) + '</b> (' + Number(res.meta.years).toFixed(1) + '년)</span>' +
      '<span>연평균(IRR) <b>' + pct1(h.irr) + '</b></span>' +
      '<span>최악(MDD) <b>' + (mdd.pct === 0 ? '—' : pct1(mdd.pct)) + '</b></span>' +
      '</p>' +
      '<p class="bt-rate">연평균 약 <b>' + pct1(h.irr) + '</b>씩 불어난 셈(IRR)' + tip(TIPS.irr) +
      ' · 전략 자체 수익률 <b>' + pct1(h.twrAnnual) + '</b>(TWR)' + tip(TIPS.twr) + '</p>' +
      '<p class="bt-drawdown">가장 힘들었던 구간 <b>' + (mdd.pct === 0 ? '—' : pct1(mdd.pct)) + '</b>' +
      (mdd.peakDate ? ' (' + esc(mdd.peakDate) + ' → ' + esc(mdd.troughDate) + ')' : '') +
      ' · 회복까지 <b>' + esc(rec) + '</b>' + tip(TIPS.mdd) + '</p>' +
      '<p class="bt-drawdown">내가 버틸 선: 납입원금 대비 최대 <b>' + (loss.pct === 0 ? '—' : pct1(loss.pct)) + '</b>' + (loss.date ? ' (' + esc(loss.date) + ')' : '') + tip(TIPS.lossline) + '</p>'
    );
  }

  /* 23라운드 ⑦ — 성적표가 '어떤 기준'인지 항상 구분해 적는다.
     23라운드 만장일치 보고서의 264개월 실측(계좌·기간·가격·수수료·세금·1%p 밴드·월초 납입 동일)을 그대로 옮겼다.
     이 화면은 '순수 1번' 또는 '1번+C6' 만 계산하고, '2번+22R보강' 은 계산하지 않는다(참고 수치만 병기). */
  var BT_R23_BASELINES = [
    {
      key: 'pure1',
      label: '순수 1번 (C6 OFF)',
      note: '1번 국면 규칙 · 18라운드 위험 상한 없음',
      us: { twr: 8.51, mdd: -35.1, calmar: 0.24 },
      isa: { twr: 10.96, mdd: -20.2, calmar: 0.54 },
      kr: { twr: 10.2, mdd: -42.0, calmar: 0.24 },
    },
    {
      key: 'c6',
      label: '1번+C6 (기본값)',
      note: '1번 국면 규칙 + C6 4계층 위험 상한',
      us: { twr: 8.27, mdd: -31.6, calmar: 0.26 },
      isa: { twr: 10.57, mdd: -19.7, calmar: 0.54 },
      kr: { twr: 10.34, mdd: -36.7, calmar: 0.28 },
    },
    {
      key: 'cycle',
      label: '2번+22R보강',
      note: '2번 국면 규칙(근원 CPI+PCE)으로만 교체 · 이 화면에서는 계산하지 않음',
      us: { twr: 8.87, mdd: -36.4, calmar: 0.24 },
      isa: { twr: 10.96, mdd: -18.1, calmar: 0.61 },
      kr: { twr: 9.35, mdd: -34.8, calmar: 0.27 },
    },
  ];

  function btCompareBasis(cfg) {
    var mine = cfg && cfg.c6 ? 'c6' : 'pure1';
    var line = function (name, o) {
      return (
        '<li><span class="cmp-acct">' + esc(name) + '</span>' +
        '<span class="cmp-num">TWR <b>' + pct1(o.twr) + '</b> · MDD <b>' + pct1(o.mdd) + '</b> · Calmar <b>' + Number(o.calmar).toFixed(2) + '</b></span></li>'
      );
    };
    return (
      '<div class="bt-block bt-cmp"><h3>비교 기준 — 이 숫자가 무엇을 비교한 것인지</h3>' +
      '<p class="hint">계좌·기간·가격·수수료·세금·1%p 밴드·월초 납입을 똑같이 두고 <b>국면을 정하는 규칙만</b> 바꿔 돌린 264개월(2004-11~2026-10) 실측입니다.</p>' +
      BT_R23_BASELINES.map(function (b) {
        return (
          '<div class="cmp-item' + (b.key === mine ? ' on' : '') + '">' +
          '<p class="cmp-t"><b>' + esc(b.label) + '</b>' + (b.key === mine ? ' <span class="tag ok">이 화면</span>' : '') + '</p>' +
          '<p class="cmp-note">' + esc(b.note) + '</p>' +
          '<ul class="cmp-rows">' + line('미국 직투', b.us) + line('미국 ISA', b.isa) + line('한국 ISA', b.kr) + '</ul>' +
          '</div>'
        );
      }).join('') +
      '<p class="note">위 C6 토글이 <b>' + (cfg && cfg.c6 ? '켜져 있어 이 화면은 1번+C6 기준' : '꺼져 있어 이 화면은 순수 1번 기준') +
      '</b>으로 계산됩니다. 2번 기준은 실행단계 승격 심사 전이라 이 화면에서 계산하지 않습니다(23라운드 합의 B).</p></div>'
    );
  }

  function btTable(res) {
    var h = res.headline;
    var cur = res.meta.currency;
    var row = function (label, a, b, c) {
      return '<tr><td>' + esc(label) + '</td><td>' + a + '</td><td>' + b + '</td><td>' + c + '</td></tr>';
    };
    var p = function (v) { return pct1(v); };
    var bench = h.bench;
    var index = h.index;
    return (
      '<table class="tbl bt-tbl"><thead><tr><th>성적표</th><th>전략</th><th>혼합</th><th>' + esc((MCB && MCB.accounts[res.meta.accountId] && MCB.accounts[res.meta.accountId].indexLabel) || '지수') + '</th></tr></thead><tbody>' +
      row('내 돈 기준 연평균(IRR)', p(h.irr), p(bench.irr), p(index && index.irr)) +
      row('전략 자체 연평균(TWR)', p(h.twrAnnual), p(bench.twrAnnual), p(index && index.twrAnnual)) +
      row('최대 낙폭(일별)', p(h.mdd.pct), p(bench.mdd.pct), p(index && index.mdd.pct)) +
      row('변동성(연)', p(h.volatility), p(bench.volatility), p(index && index.volatility)) +
      row('가장 나쁜 1년', p(h.worst12m && h.worst12m.pct), p(bench.worst12m && bench.worst12m.pct), p(index && index.worst12m && index.worst12m.pct)) +
      row('최악 3년', p(h.worst3y && h.worst3y.pct), p(bench.worst3y && bench.worst3y.pct), p(index && index.worst3y && index.worst3y.pct)) +
      row('지금 평가금액', esc(btMoneyCompact(h.value, cur)), esc(btMoneyCompact(bench.value, cur)), index ? esc(btMoneyCompact(index.value, cur)) : '—') +
      '</tbody></table>'
    );
  }

  function btRegime(res) {
    var rows = res.regime
      .map(function (r) {
        return (
          '<tr><td><i class="season-dot" style="background:' + seasonFill(r.season) + '"></i>' + esc(r.label) + '</td><td>' + r.months + '</td><td>' + pct1(r.avg) + '</td><td>' + pct1(r.benchAvg) + '</td><td>' +
          (r.indexAvg == null ? '—' : pct1(r.indexAvg)) + '</td><td>' + (r.winRate == null ? '—' : r.winRate + '%') + '</td></tr>'
        );
      })
      .join('');
    return (
      '<div class="bt-block"><h3>국면별 성과</h3><p class="hint">그 국면이었던 달의 월평균 수익률입니다(‘달’ 칸 = 그 국면이었던 개월 수). ‘지수 초과율’은 그 국면이던 달 중 전략 수익률이 지수 수익률보다 높았던 달의 비율입니다(6개월 중 4개월이면 67%). 월 단위 평균이라 낙폭은 담기지 않으니, 고점 대비 얼마나 빠졌는지는 위 성적표의 ‘최대 낙폭(일별 · 기준가 기준)’으로 보세요.</p>' +
      '<table class="tbl bt-tbl bt-regime"><thead><tr><th>국면</th><th>달</th><th>전략</th><th>혼합</th><th>지수</th><th>지수 초과율</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
    );
  }

  function btWorst(res) {
    var h = res.headline;
    var worstStart = null;
    if (res.starts) {
      res.starts.rows.forEach(function (r) {
        if (r.y10 != null && (worstStart == null || r.y10 < worstStart.y10)) worstStart = r;
      });
    }
    var pauseNote = '';
    if (h.pausePeriods && h.pausePeriods.length) {
      pauseNote = '<p>납입 중단이 실제로 걸린 구간: ' + h.pausePeriods.map(function (p) { return esc(p.from + ' ~ ' + p.to) + ' (고점 대비 ' + p.drawdownPct + '%)'; }).join(', ') + '</p>';
    }
    return (
      '<div class="bt-block bt-worst"><h3>가장 힘들었던 때</h3>' +
      '<p><b>최대 낙폭 ' + (h.mdd.pct === 0 ? '—' : pct1(h.mdd.pct)) + '</b>' + (h.mdd.peakDate ? ' · ' + esc(h.mdd.peakDate) + ' → ' + esc(h.mdd.troughDate) : '') + '</p>' +
      '<p>가장 나빴던 1년: ' + (h.worst12m ? esc(h.worst12m.from) + ' → ' + esc(h.worst12m.to) + ' · ' + pct1(h.worst12m.pct) : '—') + '</p>' +
      (worstStart ? '<p>가장 불운하게 시작한 해: <b>' + worstStart.year + '년</b> 시작 → 10년 연평균 <b>' + pct1(worstStart.y10) + '</b></p>' : '') +
      pauseNote +
      '<p class="hint">이 구간을 버틸 수 있었는지가 전략의 실제 승부처입니다. 납입을 계속했을 때와 멈췄을 때를 위 토글로 비교해 보세요.</p>' +
      '</div>'
    );
  }

  function btStarts(res) {
    if (!res.starts) return '';
    var ranges = res.starts.ranges;
    var line = function (label, key) {
      var r = ranges[key];
      if (!r) return '';
      return '<li><span class="name">' + label + '</span><span class="desc">' + r.n + '개 시작연도</span><span class="amount">' + pct1(r.min) + ' ~ ' + pct1(r.max) + '<br><span class="dim">중간 ' + pct1(r.median) + '</span></span></li>';
    };
    var rows = res.starts.rows
      .filter(function (r) { return r.y10 != null; })
      .map(function (r) { return '<tr><td>' + r.year + '</td><td>' + pct1(r.y3) + '</td><td>' + pct1(r.y5) + '</td><td>' + pct1(r.y10) + '</td></tr>'; })
      .join('');
    return (
      '<div class="bt-block"><h3>시작 시점을 바꾸면' + tip(TIPS.starts) + '</h3>' +
      '<ul class="list">' + line('3년', 'y3') + line('5년', 'y5') + line('10년', 'y10') + '</ul>' +
      '<details class="bt-details"><summary>시작연도별 표 보기</summary>' +
      '<table class="tbl"><thead><tr><th>시작연도</th><th>3년</th><th>5년</th><th>10년</th></tr></thead><tbody>' + rows + '</tbody></table></details>' +
      '</div>'
    );
  }

  function btAssumptions(res, a) {
    var meta = MCB.meta;
    return (
      '<details class="bt-details bt-assume"><summary>데이터·가정·한계 보기</summary>' +
      '<p><b>왜 ‘간이’인가</b> 실제 앱은 10개 지표를 4축으로 합성해 국면을 판단합니다. 이 시뮬레이션은 그 과거 시계열을 무료로 다 구할 수 없어, 같은 2×2 발상만 <b>3개 지표</b>(미국 산업생산·실업률·하이일드 스프레드)로 재현한 <b>간이 규칙</b>입니다. 한국 계좌에도 같은 미국 신호를 적용했습니다.</p>' +
      '<p><b>사후 수정</b> 과거 지표는 나중에 개정된 최신치를 오늘 내려받아 씁니다. 발표 시차(1개월)는 강제했지만, 그때는 알 수 없었던 값이 섞입니다(빈티지 미적용).</p>' +
      '<p><b>기준일</b> ' + esc(res.meta.end) + ' 종가 — 미국 시장과 한국 시장의 마지막 거래일이 달라 계좌별 기준일이 다릅니다(미국 ' + esc(MCB.accounts['us-direct'].end) + ' · 한국 ' + esc(MCB.accounts['kospi-isa'].end) + ').</p>' +
      '<p><b>혼합 벤치마크 구성</b> ' + esc(btMixText(res)) + '</p>' +
      '<ul>' + meta.limitations.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>' +
      '<p class="hint">출처: ' + esc(meta.sources.map(function (s) { return s.name; }).join(' / ')) + ' · 생성 ' + esc(meta.builtAt.slice(0, 10)) + '</p>' +
      '<p class="hint">' + esc(meta.rules.execution) + ' ' + esc(meta.rules.costs) + '</p>' +
      '</details>'
    );
  }

  function backtestResultsHtml(res, a, cfg) {
    var pauseCompare = '';
    if (cfg.pause && res.headline.pauseComparison) {
      var pc = res.headline.pauseComparison;
      var diff = pc.value - res.headline.value;
      pauseCompare =
        '<div class="bt-block"><h3>1년 납입을 멈췄다면</h3>' +
        '<p>멈춘 결과 <b>' + esc(btMoney(res.headline.value, res.meta.currency)) + '</b> vs 계속 넣은 결과 <b>' + esc(btMoney(pc.value, res.meta.currency)) + '</b></p>' +
        '<p class="hint">계속 넣었으면 ' + esc(btMoney(Math.abs(diff), res.meta.currency)) + ' 더 ' + (diff >= 0 ? '많아요' : '적어요') + ' · 연평균 ' + pct1(res.headline.irr) + ' vs ' + pct1(pc.irr) + '</p></div>';
    }
    return (
      btTiles(res) +
      btRulesLine(res) +
      btDefense(res) +
      btHeadline(res) +
      btIrrTwrNote(res) +
      '<div class="bt-chart-wrap">' + chartSvg(res) + '</div>' +
      '<div class="bt-legend">' +
      '<span><i class="sw contrib"></i>납입원금</span>' +
      '<span><i class="sw value"></i>평가금액</span>' +
      '<span><i class="sw bench"></i>혼합 벤치마크</span>' +
      '<span class="lg-index"><i class="sw index"></i>' + esc(a.indexLabel) + '</span>' +
      '</div>' +
      '<p class="hint">혼합 벤치마크는 같은 날짜·같은 금액으로 ' + (res.meta.mode === 'lump' ? '한 번에 넣은' : '적립한') + ' 결과입니다. 지수 100%는 참고용이에요.</p>' +
      btTable(res) +
      btCompareBasis(cfg) +
      btGate(res, a) +
      btBasis(res, a) +
      btBalance(res, a) +
      pauseCompare +
      btRegime(res) +
      btWorst(res) +
      btStarts(res) +
      btAssumptions(res, a)
    );
  }

  /* v40 — 상단 계좌 선택(#tabs)은 1번 '오늘의 판단'에서만 보이므로,
   *  3번 시뮬레이션의 상세 컨트롤 안에서는 이 작은 선택기로 계좌(tab)를 바꾼다. */
  function btAccountPicker() {
    var opts = [
      ['us-direct', '미국 직투'],
      ['us-isa', '미국 ISA'],
      ['kospi-isa', '한국 ISA'],
    ];
    return (
      '<div class="bt-acct-pick" role="group" aria-label="상세 시뮬레이션 계좌 선택">' +
      '<span class="bt-acct-label">계좌별 상세</span>' +
      '<div class="seg">' +
      opts.map(function (o) {
        var on = tab === o[0];
        return '<button type="button" data-bt-account="' + esc(o[0]) + '" class="' + (on ? 'on' : '') + '" aria-pressed="' + String(on) + '">' + esc(o[1]) + '</button>';
      }).join('') +
      '</div></div>'
    );
  }

  /** 3번 탭 — 아래 비교표는 옛 엔진 값이다. 1번 탭 주문표대로 샀을 때의 기본 전략 값을 먼저 적는다. */
  function measuredNowNoteHtml() {
    var s = HYBRID_SELL_MEASURED && HYBRID_SELL_MEASURED.plan.summary[measuredMode()];
    if (!s) return '';
    return '<p class="note hm-now"><b>1번 탭 주문표대로 샀다면</b>(기본 전략 · ' + esc(s.short) + ') — 통합 TWR <b>' + pct1(s.cagr) + '</b> · MDD <b>' + pct1(s.mddFull) + '</b>(2017~ ' + pct1(s.mddCommon) + ') · 한국 ISA MDD ' + pct1(s.mddKospiIsa) + '. 아래 표는 두 전략을 같은 조건에서 견주려고 <b>옛 엔진</b>(새 현금을 부족한 종목부터 배분 · 밴드 초과 전량 매도 · 매달 75% 상한 점검)으로 잰 값이라 숫자가 다릅니다.</p>';
  }
  /* 2026-12-24 v43 — 간이 전략 시뮬레이션 탭의 전략 비교 카드.
   * bt_3acct_allstatic_k75_out.json 실측(ISA 만기세 9.9% 일반형 반영 · 미국 직투 22% 수정 세금) 요약을 보여 준다.
   * 운영 버튼은 2개(AllStatic-Def10-K75 · ① Dual-K75)이고, L0 는 참고·미통과 비교 행으로만 둔다.
   * 선택은 오늘의 판단 탭 전략 선택기와 같은 localStorage 키(strategyPreset)를 쓴다. */
  function btPresetCompareCard() {
    if (!STRATEGY_COMPARE) return '';
    var curId = strategyPreset;
    var ids = STRATEGY_PRESETS.map(function (p) { return p.id; });
    var rowIds = ids.concat(['l0']);
    var btns = STRATEGY_PRESETS.map(function (p) {
      var on = p.id === curId;
      var pinned = p.id === defaultStrategyPreset;
      return '<button type="button" class="sp-btn' + (on ? ' on' : '') + (pinned ? ' is-default' : '') + '" data-bt-preset="' + esc(p.id) + '" aria-pressed="' + String(on) + '"' +
        (pinned ? ' aria-description="저장된 기본 전략"' : '') + '>' +
        (pinned ? '<span class="sp-pin" aria-hidden="true">★</span> ' : '') + esc(p.short) + '</button>';
    }).join('');
    var sel = STRATEGY_COMPARE.presets[curId] || STRATEGY_COMPARE.presets[PRESET_DEFAULT] || STRATEGY_COMPARE.presets.l0;
    var combo = STRATEGY_COMPARE.integrated[sel.combo];
    var full = combo.full;
    var y = combo.y2017;
    var pct2 = function (v) { return v == null || !isFinite(v) ? '—' : Number(v).toFixed(2) + '%'; };
    var mdd2 = function (m) { return m == null ? '—' : pct2(m.precise != null ? m.precise : m.pct); };
    var taxXirr = function (r) { return r && r.xirrPostIsaTaxGeneral != null ? r.xirrPostIsaTaxGeneral : r ? r.xirrAfterTax : null; };
    var taxTake = function (r) { return r && r.postIsaTaxTakeHomeGeneral != null ? r.postIsaTaxTakeHomeGeneral : r ? r.afterTax : null; };
    var taxMult = function (r) { return r && r.postIsaTaxGeneralMultiple != null ? r.postIsaTaxGeneralMultiple : r ? r.afterTaxMultiple : null; };
    var tiles =
      '<div class="bt-tiles bt-preset-tiles">' +
      '<div class="bt-tile"><span class="k">통합 TWR (전 기간)</span><b class="v">' + pct1(full.cagr) + '</b></div>' +
      '<div class="bt-tile"><span class="k">세후 XIRR (ISA 만기세 반영)</span><b class="v">' + pct1(taxXirr(full)) + '</b></div>' +
      '<div class="bt-tile"><span class="k">MDD (전 기간)</span><b class="v down">' + mdd2(full.mdd) + '</b></div>' +
      '<div class="bt-tile"><span class="k">세후 최종자산 (일반형)</span><b class="v">' + esc(wonShort(taxTake(full))) + '</b><span class="s">×' + Number(taxMult(full)).toFixed(2) + '</span></div>' +
      '</div>';
    var yLine =
      '<p class="bt-preset-y17"><b>공통기간 2017-10-17~2026-12-18</b> — TWR <b>' + pct1(y.cagr) + '</b> · 세후 XIRR <b>' + pct1(taxXirr(y)) + '</b> · MDD <b>' + mdd2(y.mdd) + '</b> · 세후 최종 <b>' + esc(wonShort(taxTake(y))) + '</b> (×' + Number(taxMult(y)).toFixed(2) + ')</p>';
    var acctRows = ['us-direct', 'us-isa', 'kospi-isa'].map(function (id) {
      var st = sel.accounts[id];
      var d = STRATEGY_COMPARE.perAccount[id] && STRATEGY_COMPARE.perAccount[id][st];
      if (!d) return '';
      var nm = id === 'us-direct' ? '미국 직투' : id === 'us-isa' ? '미국 ISA(가정)' : '한국 ISA(가정)';
      var cur = id === 'us-direct' ? 'USD' : 'KRW';
      var take = d.postIsaTaxTakeHomeGeneral != null ? d.postIsaTaxTakeHomeGeneral : d.afterTax;
      return (
        '<tr' + (id === tab ? ' class="on"' : '') + '><td>' + esc(nm) + '<span class="dim"> ' + esc(st) + '</span></td>' +
        '<td>' + esc(d.window.start) + '~' + esc(d.window.end) + '</td>' +
        '<td>' + pct1(d.cagr) + '</td><td>' + pct1(d.xirrAfterTax) + '</td><td>' + mdd2({ precise: d.mddPrecise, pct: d.mdd }) + '</td>' +
        '<td>' + esc(btMoneyCompact(take, cur)) + '</td></tr>'
      );
    }).join('');
    var cmpRows = rowIds.map(function (id) {
      var p = STRATEGY_COMPARE.presets[id];
      if (!p) return '';
      var c = STRATEGY_COMPARE.integrated[p.combo];
      var on = id === curId;
      var isDef = id === defaultStrategyPreset;
      var tagTxt = on && isDef ? '기본값 · 선택' : on ? '선택' : isDef ? '기본값' : '';
      var gateTag = p.gate === 'PASS' ? ' <span class="tag ok">PASS</span>' : p.gate === 'FAIL' ? ' <span class="tag warn">FAIL · 참고</span>' : '';
      return (
        '<tr' + (on ? ' class="on"' : '') + '><td>' + esc(p.label) + gateTag + (tagTxt ? ' <span class="tag ok">' + tagTxt + '</span>' : '') + '<span class="dim bt-preset-legacy">' + (p.legacy ? ' 참고·미통과' : '') + '</span></td>' +
        '<td>' + pct1(c.full.cagr) + '</td><td>' + pct1(taxXirr(c.full)) + '</td><td>' + mdd2(c.full.mdd) + '</td>' +
        '<td>' + esc(wonShort(taxTake(c.full))) + ' <span class="dim">×' + Number(taxMult(c.full)).toFixed(2) + '</span></td></tr>'
      );
    }).join('');
    var yCmp = rowIds.map(function (id) {
      var p = STRATEGY_COMPARE.presets[id];
      if (!p) return '';
      var c = STRATEGY_COMPARE.integrated[p.combo].y2017;
      return '<b>' + esc(p.label) + '</b> 세후 XIRR ' + pct1(taxXirr(c)) + ' · MDD ' + mdd2(c.mdd) + ' · TWR ' + pct1(c.cagr);
    }).join(' / ');
    var rc = STRATEGY_COMPARE.ruleChecks || {};
    var k75 = rc.K75_Core45 || {};
    var k75Daily = k75.dailyActual || {};
    var tc = rc.k75TargetLog || {};
    var k75line =
      'K75_Core45(① Dual-K75 한국 ISA) 목표 검증 — ' + (tc.months || 111) + '개월 · 최저 CORE ' + (tc.minCore || 45) + '% · 최대 총주식 ' + (tc.maxStock || 75) + '% · 최소 비주식 ' + (tc.minNonStock || 25) + '% · 목표 전부 통과 ' + (tc.allPass ? '✓' : '✗') +
      ' · 과거 실보유 기준 코어 최저 ' + (k75Daily.minCore != null ? k75Daily.minCore : 40.02) + '% · 총주식 최대 ' + (k75Daily.maxStock != null ? k75Daily.maxStock : 78.53) + '% · 비주식 최소 ' + (k75Daily.minNonStock != null ? k75Daily.minNonStock : 21.42) + '%' +
      ' · 상한 발동 ' + (k75.stockCapTriggered != null ? k75.stockCapTriggered : 44) + '회 · 거래 ' + Number(k75.trades != null ? k75.trades : 2605).toLocaleString('ko-KR') + '회';
    var a5k = rc.A_B5_K75 || {};
    var a5d = a5k.dailyActual || {};
    var tgt = a5k.target || {};
    var driftNums =
      '코어 ' + (tgt['069500'] != null ? tgt['069500'] : 51.25).toFixed(2) + '% · 총주식 75.00% · 비주식 25.00%';
    var driftActual =
      '과거 실보유 밴드 드리프트(옛 엔진) — 코어 최저 ' + (a5d.minCore != null ? a5d.minCore : 38.98).toFixed(2) + '%(' + esc(a5d.minCoreDate || '2026-11-25') + ') · 총주식 최대 ' + (a5d.maxStock != null ? a5d.maxStock : 79.43).toFixed(2) + '%(' + esc(a5d.maxStockDate || '2026-02-26') + ') · 비주식 최소 ' + (a5d.minNonStock != null ? a5d.minNonStock : 20.52).toFixed(2) + '%(' + esc(a5d.minNonStockDate || '2026-02-26') + ')' +
      ' · 코어<45 ' + (a5d.daysCoreBelow45 != null ? a5d.daysCoreBelow45 : 59) + '일 · 총주식>75 ' + (a5d.daysStockAbove75 != null ? a5d.daysStockAbove75 : 1000) + '일 · 비주식<25 ' + (a5d.daysNonBelow25 != null ? a5d.daysNonBelow25 : 1052) + '일' +
      ' · 상한 발동 ' + (a5k.stockCapTriggered != null ? a5k.stockCapTriggered : 57) + '회 · 거래 ' + Number(a5k.trades != null ? a5k.trades : 1497).toLocaleString('ko-KR') + '회';
    var a5line =
      'A_B5_K75(AllStatic-Def10-K75 한국 ISA) 목표 — ' + driftNums + ' (고정 · 항상 충족) · ' + driftActual + ' — 주식 75% 목표·코어 45% 하한은 목표 비중 기준이며 실제 보유는 드리프트가 납니다(무관리형 아님).';
    var arch = STRATEGY_COMPARE.archived && STRATEGY_COMPARE.archived.def10k75;
    var archC = arch ? STRATEGY_COMPARE.integrated[arch.combo] : null;
    var archLine = arch && archC
      ? '<p class="note bt-preset-foot"><b>아카이브(운영 버튼 아님) — ' + esc(arch.label) + '</b> — ' + esc(arch.note) + '. 참고 실측: 세후 XIRR <b>' + pct1(taxXirr(archC.full)) + '</b> · 세후 최종 <b>' + esc(wonShort(taxTake(archC.full))) + '</b> · MDD <b>' + mdd2(archC.full.mdd) + '</b> · 2017~ 공통 MDD ' + mdd2(archC.y2017.mdd) + '. 옛 ID(def10-k75-c45)는 저장값에서 AllStatic-Def10-K75로 안전 이전됩니다.</p>'
      : '';
    var sh = STRATEGY_COMPARE.shadow && STRATEGY_COMPARE.shadow['allstatic-k75'];
    var shC = sh ? STRATEGY_COMPARE.integrated[sh.combo] : null;
    var shLine = sh && shC
      ? '<p class="note bt-preset-foot"><b>섀도우 보존(운영 버튼 금지) — ' + esc(sh.label) + '</b> — ' + esc(sh.reason) + '. 참고 실측: 세후 XIRR <b>' + pct1(taxXirr(shC.full)) + '</b> · 세후 최종 <b>' + esc(wonShort(taxTake(shC.full))) + '</b> · 전 기간 MDD <b>' + mdd2(shC.full.mdd) + '</b>(한도 −22.90% 대비 0.04%p 초과 FAIL).</p>'
      : '';
    return (
      '<section class="card bt-preset" id="bt-preset-compare">' +
      '<h2>전략 비교 — ISA 만기세 9.9% 반영 실측</h2>' +
      '<p class="hint">운영 전략 2개(AllStatic-Def10-K75 · ① Dual-K75)를 고르면 그 전략의 3계좌 통합·계좌별 실측 성과를 보여줍니다. 수치는 bt_3acct_allstatic_k75_out.json 실측(종료 2026-12-18)이며, <b>ISA 만기세 9.9% 반영(일반형 계좌별 200만원 공제)</b>과 <b>미국 직투 22% 수정 세금</b> · <b>세후 XIRR</b> 기준입니다. 아래 계좌별 상세 시뮬레이터·차트와 ‘내 전략 vs 정적 벤치마크’ 카드는 기존 세금 기준(ISA세 전 · 실현차익만)·오리지널 4계절(L0) 참고 계산입니다.</p>' +
      measuredNowNoteHtml() +
      '<div class="sp-tabs bt-preset-tabs" role="group" aria-label="시뮬레이션 전략 선택">' + btns + '</div>' +
      '<p class="bt-preset-rule"><b>' + esc(sel.label) + '</b> <span class="tag ' + (sel.gate === 'PASS' ? 'ok' : 'warn') + '">' + (sel.gate === 'PASS' ? 'PASS' : '참고·미통과') + '</span> — ' + esc(sel.rule) + '</p>' +
      tiles + yLine +
      '<div class="tbl-wrap" tabindex="0" role="region" aria-label="옆으로 넘겨 보는 표"><table class="tbl bt-preset-tbl"><thead><tr><th>계좌 (전략)</th><th>기간</th><th>TWR</th><th>XIRR (ISA세 전)</th><th>MDD</th><th>세후 최종 (ISA 만기세 반영)</th></tr></thead><tbody>' + acctRows + '</tbody></table></div>' +
      '<p class="hint tbl-scroll-note">표를 옆으로 넘기면 전체 열이 보입니다 →</p>' +
      '<p class="note">계좌별 XIRR — 미국 직투는 미국 22% 세금 반영 후, ISA 두 계좌는 ISA 만기세 전 값입니다. 세후 최종은 일반형 ISA 만기세(계좌별 200만원 공제 · 계좌 순이익의 9.9%) 반영 후 값입니다.</p>' +
      '<h3 class="bt-preset-h3">한눈에 — 3계좌 통합 (원화) · 운영 2개 + L0 참고</h3>' +
      '<div class="tbl-wrap" tabindex="0" role="region" aria-label="옆으로 넘겨 보는 표"><table class="tbl bt-preset-tbl bt-preset-tbl-cmp"><thead><tr><th>전략</th><th>TWR</th><th>세후 XIRR (ISA 만기세 반영)</th><th>MDD</th><th>세후 최종 (일반형)</th></tr></thead><tbody>' + cmpRows + '</tbody></table></div>' +
      '<p class="note bt-preset-ycmp"><b>공통기간 2017-10-17~2026-12-18</b> — ' + yCmp + '</p>' +
      '<p class="note">' + esc(k75line) + '</p>' +
      '<p class="note warn sp-drift">' + esc(a5line) + '</p>' +
      archLine + shLine +
      '<h3 class="bt-preset-h3">6전술 비교 차트 — 운영 2 + L0 참고 + 벤치마크 3 (올웨더 · 60/40 · S&P 500 100%)</h3>' +
      '<div class="v44-chart-box" id="v44-chart-box">' + v44ChartBoxHtml() + '</div>' +
      '<h3 class="bt-preset-h3">6전술 요약 비교표 — 같은 3계좌 납입 · 같은 세금 기준</h3>' +
      v44SummaryTableHtml() +
      '<p class="note"><b>세금 기준</b> — ' + esc(STRATEGY_COMPARE.meta.taxNote) + ' · ' + esc(STRATEGY_COMPARE.meta.legacyTaxNote) + ' · ' + esc(STRATEGY_COMPARE.meta.gateNote) + '</p>' +
      '<p class="note">' + esc(STRATEGY_COMPARE.meta.caveat) + '</p>' +
      '<p class="note">기준 — 데이터 ' + esc(String(STRATEGY_COMPARE.meta.dataBuiltAt).slice(0, 10)) + ' 빌드(종료 ' + esc(STRATEGY_COMPARE.meta.dataEndDate) + ') · 실측 ' + esc(String(STRATEGY_COMPARE.meta.generatedAt).slice(0, 10)) + '. 전 기간은 2004-11-18~2026-12-18(한국 ISA 2017-10-17 합류), 공통기간은 2017-10-17~2026-12-18입니다.</p>' +
      '</section>'
    );
  }

  /* 2026-12-24 v44 — 6전술 비교 차트(올웨더 · 60/40 · S&P 500 100% 벤치마크 추가) + 6전술 요약 비교표.
   *  같은 3계좌 납입 스케줄·같은 세금 기준의 실측(audit/core45/v44-compare-series.json)이며,
   *  외부 라이브러리·CDN 없이 앱 안 SVG 로 그린다. 6개 전술 칩으로 모바일에서도 한 번에 켜고 끈다.
   *  기본 표시: AllStatic-Def10-K75 · ① Dual-K75 · 올웨더 · S&P 500 100% (L0·60/40 은 칩 한 번으로 켬). */
  var v44Win = 'full';
  var v44Metric = 'value';
  var v44On = {
    'allstatic-def10-k75': true, 'dual-k75': true, 'l0': false,
    'all-weather': true, 'sixty-forty': false, 'sp500': true,
  };

  function v44WinLabel(win) {
    return win === 'y2017' ? '공통기간 2017-10~2026-12' : '전 기간 2004-11~2026-12';
  }
  function v44MetricLabel(metric) {
    return metric === 'mdd' ? '낙폭(MDD %)' : metric === 'twr' ? '누적 수익률(TWR %)' : '누적 평가액(억 원)';
  }
  /* 지표별 차트 값 — value: 청산세 전 원화 평가액(억 원) · twr: 누적 TWR %(단위가치−1) · mdd: 월별 최저 낙폭 % */
  function v44MetricVals(sr, metric) {
    if (!sr) return [];
    if (metric === 'twr') return sr.uv.map(function (u) { return (u - 1) * 100; });
    if (metric === 'mdd') return sr.mdd;
    return sr.value;
  }
  function v44AxisLabel(v, metric) {
    if (metric === 'value') return (Math.round(v * 10) / 10).toLocaleString('ko-KR');
    return String(Math.round(v)).replace('-', '−') + '%';
  }
  function v44NiceStep(span, target) {
    var raw = span / Math.max(1, target);
    if (!(raw > 0)) return 1;
    var mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var norm = raw / mag;
    var step = norm <= 1.5 ? 1 : norm <= 3 ? 2 : norm <= 4.5 ? 2.5 : norm <= 7 ? 5 : 10;
    return step * mag;
  }
  function v44ChartSvg(win, metric) {
    var D = V44_COMPARE_SERIES;
    if (!D || !D.series || !D.series.dates) return '';
    var dates = D.series.dates[win];
    var n = dates ? dates.length : 0;
    if (!n) return '';
    var W = 640, H = 300, L = 46, R = 12, T = 16, B = 26;
    var lines = [];
    var vmax = 0, vmin = 0;
    D.strategies.forEach(function (s) {
      if (!v44On[s.key]) return;
      var sv = D.series.strategies[s.key] ? D.series.strategies[s.key][win] : null;
      var vals = v44MetricVals(sv, metric);
      for (var i = 0; i < vals.length; i += 1) {
        var v = vals[i];
        if (v == null || !isFinite(v)) continue;
        if (v > vmax) vmax = v;
        if (v < vmin) vmin = v;
      }
      lines.push({ key: s.key, color: s.color, vals: vals });
    });
    var contrib = metric === 'value' ? D.series.contributed[win] : null;
    if (contrib) for (var ci = 0; ci < contrib.length; ci += 1) if (contrib[ci] > vmax) vmax = contrib[ci];
    var noLines = lines.length === 0;
    var step = v44NiceStep(Math.max(vmax - vmin, 1), 4);
    var top = metric === 'mdd' ? 0 : Math.max(step, Math.ceil((vmax * 1.05) / step) * step);
    var bottom = metric === 'mdd' ? Math.floor((vmin * 1.05) / step) * step : 0;
    if (top === bottom) top = bottom + 1;
    var x = function (i) { return L + (n <= 1 ? 0 : (i / (n - 1)) * (W - L - R)); };
    var y = function (v) { return H - B - ((Math.max(bottom, Math.min(top, v)) - bottom) / (top - bottom)) * (H - T - B); };
    var grid = '';
    for (var gv = bottom; gv <= top + 1e-9; gv += step) {
      var gy = y(gv).toFixed(1);
      grid += '<line class="v44-grid" x1="' + L + '" y1="' + gy + '" x2="' + (W - R) + '" y2="' + gy + '" />' +
        '<text class="v44-axis" x="' + (L - 6) + '" y="' + (Number(gy) + 4).toFixed(1) + '" text-anchor="end">' + esc(v44AxisLabel(gv, metric)) + '</text>';
    }
    var tickIdx = [];
    var yr0 = Number(dates[0].slice(0, 4)), yr1 = Number(dates[n - 1].slice(0, 4));
    var ySpan = Math.max(1, yr1 - yr0);
    var yStep = ySpan > 15 ? 4 : ySpan > 8 ? 2 : 1;
    for (var ti = 0; ti < n; ti += 1) {
      var yr = Number(dates[ti].slice(0, 4));
      if (ti === 0 || (dates[ti].slice(5, 7) === '01' && yr % yStep === 0)) tickIdx.push(ti);
    }
    if (tickIdx[tickIdx.length - 1] !== n - 1) tickIdx.push(n - 1);
    var lastYear = dates[n - 1].slice(0, 4);
    tickIdx = tickIdx.filter(function (i) { return i === n - 1 || dates[i].slice(0, 4) !== lastYear; });
    var shown = [];
    tickIdx.forEach(function (i) { if (!shown.length || x(i) - x(shown[shown.length - 1]) >= 58) shown.push(i); });
    var xLabels = shown.map(function (i, k) {
      var t = dates[i].slice(5, 7) === '01' && i !== 0 && i !== n - 1 ? dates[i].slice(0, 4) : dates[i].slice(0, 7);
      var anchor = i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle';
      return '<text class="v44-axis" x="' + x(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + anchor + '">' + esc(t) + '</text>';
    }).join('');
    var pathOf = function (vals) {
      var d = '';
      for (var i = 0; i < vals.length; i += 1) {
        var v = vals[i];
        if (v == null || !isFinite(v)) continue;
        d += (d ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1);
      }
      return d;
    };
    var paths = '';
    if (contrib) paths += '<path class="v44-contrib" d="' + pathOf(contrib) + '" />';
    lines.forEach(function (ln) {
      var d = pathOf(ln.vals);
      if (!d) return;
      paths += '<path class="v44-line" d="' + d + '" stroke="' + esc(ln.color) + '" />';
      var lastI = -1;
      for (var i = ln.vals.length - 1; i >= 0; i -= 1) if (ln.vals[i] != null && isFinite(ln.vals[i])) { lastI = i; break; }
      if (lastI >= 0) paths += '<circle class="v44-dot" cx="' + x(lastI).toFixed(1) + '" cy="' + y(ln.vals[lastI]).toFixed(1) + '" r="3" fill="' + esc(ln.color) + '" />';
    });
    var aria = '6전술 비교 차트 — ' + v44MetricLabel(metric) + ' · ' + v44WinLabel(win);
    return (
      '<svg class="v44-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(aria) + '">' +
      grid + paths + xLabels +
      (noLines ? '<text class="v44-axis" x="' + (W / 2) + '" y="' + (H / 2) + '" text-anchor="middle">켜진 전술이 없습니다 — 위 칩을 눌러 켜세요</text>' : '') +
      '</svg>'
    );
  }
  function v44ChartBoxHtml() {
    var D = V44_COMPARE_SERIES;
    if (!D || !D.strategies || !D.series) return '';
    var win = v44Win === 'y2017' ? 'y2017' : 'full';
    var metric = v44Metric === 'mdd' ? 'mdd' : v44Metric === 'twr' ? 'twr' : 'value';
    var winBtns = [['full', '전 기간 2004~2026'], ['y2017', '공통기간 2017~2026']].map(function (o) {
      return '<button type="button" data-v44-win="' + o[0] + '" class="' + (win === o[0] ? 'on' : '') + '" aria-pressed="' + String(win === o[0]) + '">' + o[1] + '</button>';
    }).join('');
    var metBtns = [['value', '평가액(억 원)'], ['twr', '수익률(TWR %)'], ['mdd', '낙폭(MDD %)']].map(function (o) {
      return '<button type="button" data-v44-metric="' + o[0] + '" class="' + (metric === o[0] ? 'on' : '') + '" aria-pressed="' + String(metric === o[0]) + '">' + o[1] + '</button>';
    }).join('');
    var chips = D.strategies.map(function (s) {
      var on = !!v44On[s.key];
      return '<button type="button" class="v44-chip' + (on ? ' on' : '') + '" data-v44-chip="' + esc(s.key) + '" aria-pressed="' + String(on) + '">' +
        '<i class="v44-sw" style="background:' + esc(s.color) + '"></i>' + esc(s.short) + '</button>';
    }).join('');
    var note =
      metric === 'value'
        ? '청산세 전 원화 평가액(억 원)입니다. 회색 점선은 납입원금(6전술 같은 스케줄)입니다.'
        : metric === 'twr'
          ? '누적 수익률(TWR) = 단위가치 지수 − 1. 납입 시점의 영향을 뺀 운용 성과입니다.'
          : '낙폭 = 각 달의 최저 낙폭(일별 고점 대비)입니다 — 요약표 MDD(일별 최저)와 같은 기준입니다.';
    return (
      '<div class="v44-ctrl">' +
      '<div class="seg v44-seg" role="group" aria-label="비교 기간">' + winBtns + '</div>' +
      '<div class="seg v44-seg" role="group" aria-label="차트 지표">' + metBtns + '</div>' +
      '</div>' +
      '<div class="v44-chips" role="group" aria-label="차트에 표시할 전술 켜기·끄기">' + chips + '</div>' +
      v44ChartSvg(win, metric) +
      '<p class="hint v44-chart-note"><b>' + esc(v44WinLabel(win)) + '</b> · ' + esc(note) + ' 월별(월말) 값 · 외부 라이브러리 없이 앱 안에서 그립니다.</p>'
    );
  }
  function v44SummaryTableHtml() {
    var D = V44_COMPARE_SERIES;
    if (!D || !D.strategies) return '';
    var rows = D.strategies.map(function (s) {
      var f = s.summary.full, y = s.summary.y2017;
      var cls = s.kind === 'benchmark' ? 'v44-bench' : s.kind === 'reference' ? 'v44-ref' : 'v44-op';
      var tagCls = s.kind === 'operating' ? 'ok' : s.kind === 'reference' ? 'warn' : 'v44-tag-bench';
      return (
        '<tr class="' + cls + '">' +
        '<td><i class="v44-dot" style="background:' + esc(s.color) + '"></i><b>' + esc(s.short) + '</b> <span class="tag ' + tagCls + '">' + esc(s.badge) + '</span></td>' +
        '<td>' + pct1(f.twr) + '</td>' +
        '<td>' + pct1(f.xirrAfterTax) + '</td>' +
        '<td>' + pct1(f.mddPrecise) + '</td>' +
        '<td>' + pct1(y.mddPrecise) + '</td>' +
        '<td>' + esc(wonShort(f.postIsaTaxTakeHomeGeneral)) + ' <span class="dim">×' + Number(f.postIsaTaxGeneralMultiple).toFixed(2) + '</span></td>' +
        '<td>' + pct1(f.turnover) + '</td>' +
        '</tr>'
      );
    }).join('');
    return (
      '<div class="tbl-wrap" tabindex="0" role="region" aria-label="옆으로 넘겨 보는 표"><table class="tbl bt-preset-tbl v44-tbl">' +
      '<thead><tr><th>전술</th><th>TWR</th><th>세후 XIRR</th><th>MDD 전 기간</th><th>MDD 공통 2017~</th><th>세후 최종자산</th><th>연 회전율</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>' +
      '<p class="hint tbl-scroll-note">표를 옆으로 넘기면 전체 열이 보입니다 →</p>' +
      '<p class="note">TWR·세후 XIRR·세후 최종자산·연 회전율은 전 기간(2004-11-18~2026-12-18), MDD 공통은 공통기간(2017-10-17~2026-12-18) 값입니다. 세후 최종자산은 일반형 ISA 만기세(계좌별 200만원 공제 · 9.9%) 반영 후 수령액이고 ×는 납입원금 배수입니다.</p>' +
      '<p class="note"><b>벤치마크 3전술 가정</b> — ' + esc(D.meta.benchNote) + '</p>' +
      '<p class="note"><b>프록시 주석</b> — ' + esc(D.meta.proxyNote) + '</p>' +
      '<p class="note">' + esc(D.meta.seriesNote) + '</p>' +
      '<p class="note">' + esc(D.meta.parityNote) + '</p>'
    );
  }

  function renderBacktest() {
    var el = document.getElementById('backtest');
    document.getElementById('hero').hidden = true;
    document.getElementById('sections').hidden = true;
    document.getElementById('cycle').hidden = true;
    hideExecUx();
    el.hidden = false;
    if (!MCB) {
      el.innerHTML = '<div class="card"><h2>백테스트 데이터가 없어요</h2><p class="note">tools/build_backtest.mjs 를 실행해 data/backtest.json 을 만들어 주세요.</p></div>';
      return;
    }
    var a = MCB.accounts[tab];
    var cfg = btCfg(tab);
    var cur = a.currency;
    var years = [];
    for (var y = Number(a.start.slice(0, 4)); y <= Number(a.end.slice(0, 4)) - 1; y += 1) years.push(y);
    var unitLabel = cur === 'USD' ? '$' : '만원';
    var amountLabel = cfg.mode === 'lump' ? '한 번에' : '매달';
    el.innerHTML =
      '<h2 class="bt-view-title">간이 전략 시뮬레이션 <span>(가정 결과)</span></h2>' +
      '<div class="bt-notice" role="note">' +
      '<p class="bt-notice-t">모의실험입니다 — 실제 운용 실적이 아닙니다</p>' +
      '<p class="bt-notice-s">실제 앱의 <b>10지표 4축 판단이 아니라 <b>INDPRO · UNRATE · HY OAS</b> 3지표 간이 규칙</b>이며, <b>사후 수정된 과거 지표</b>를 썼고(ALFRED 실시간 빈티지 미재현), <b>한국 계좌도 미국 신호</b>를 적용했습니다. 18라운드 C6·C7 은 이 규칙 위에 얹은 리스크 상한입니다.</p>' +
      '</div>' +
      btPresetCompareCard() +
      btCompareCard() +
      '<div class="card bt-controls">' +
      btAccountPicker() +
      '<div class="seg" role="group" aria-label="투자 방식">' +
      '<button data-bt="dca" class="' + (cfg.mode === 'dca' ? 'on' : '') + '">적립식</button>' +
      '<button data-bt="lump" class="' + (cfg.mode === 'lump' ? 'on' : '') + '">일시불</button>' +
      '</div>' +
      '<div class="bt-input-row">' +
      '<span>' + amountLabel + '</span>' +
      (cur === 'USD' ? '<span class="cur">$</span>' : '') +
      '<input id="bt-amount" type="number" min="0" step="' + (cur === 'USD' ? '100' : '10') + '" value="' + esc(String(cfg.amount)) + '" inputmode="numeric" aria-label="납입 금액" />' +
      (cur === 'USD' ? '' : '<span class="cur">만원</span>') +
      '<span>·</span>' +
      '<select id="bt-start" aria-label="시작연도">' + years.map(function (yy) { return '<option value="' + yy + '"' + (Number(cfg.startYear) === yy ? ' selected' : '') + '>' + yy + '년부터</option>'; }).join('') + '</select>' +
      '</div>' +
      (cfg.mode === 'dca'
        ? '<label class="bt-check"><input type="checkbox" id="bt-pause"' + (cfg.pause ? ' checked' : '') + ' /><span>하락장에 1년 납입을 멈췄다면?</span><em>고점 대비 −15%에서 12개월 중단</em></label>'
        : '') +
      '<label class="bt-check small"><input type="checkbox" id="bt-index"' + (cfg.showIndex === false ? '' : ' checked') + ' /> <span>지수 100% 적립 비교 보기</span></label>' +
      btRuleControls(cfg) +
      '<p class="hint" id="bt-period">' + esc(btPeriodText(a, cfg)) + '</p>' +
      '<p class="hint bt-dates">' + esc(btDatesLine()) + '</p>' +
      '<p class="hint">국면 판단은 미국 산업생산·실업률·하이일드 스프레드를 1개월 시차로 쓴 축약 규칙입니다.' +
      (tab === 'kospi-isa' ? ' 한국 지표 장기 시계열이 없어 한국 계좌에도 같은 신호를 적용했습니다(가정).' : '') + '</p>' +
      '</div>' +
      '<div id="bt-results" class="card bt-results"><p class="note">계산 중…</p></div>';
    updateBacktestResults();
  }

  /** ⑤ 입력 오류를 계산 전에 걸려서 알아듣기 쉬운 말로 알린다. */
  function btAmountProblem(amount, a) {
    if (!isFinite(amount)) return '납입 금액을 숫자로 입력해 주세요.';
    if (amount <= 0) {
      return '넣을 금액을 1' + (a.currency === 'USD' ? '달러' : '만원') + ' 이상으로 입력해 주세요. 0이면 수익률을 계산할 수 없습니다.';
    }
    if (amount > 1e9) return '금액이 너무 큽니다. 10억 ' + (a.currency === 'USD' ? '달러' : '만원') + ' 이하로 입력해 주세요.';
    return null;
  }

  function updateBacktestResults() {
    var box = document.getElementById('bt-results');
    if (!box) return;
    var a = MCB.accounts[tab];
    var cfg = btCfg(tab);
    box.classList.toggle('hide-index', cfg.showIndex === false);
    var problem = btAmountProblem(Number(cfg.amount), a);
    if (problem) {
      box.innerHTML = '<p class="note warn">' + esc(problem) + '</p>';
      return;
    }
    setTimeout(function () {
      var res;
      try {
        res = runBt(tab);
      } catch (e) {
        box.innerHTML = '<p class="note warn">계산하지 못했어요: ' + esc(e.message) + '</p>';
        return;
      }
      if (cfg.pause && cfg.mode === 'dca') {
        try {
          var base = runBt(tab, { pause: false, withStarts: false });
          res.headline.pauseComparison = { value: base.headline.value, irr: base.headline.irr };
        } catch (e) {
          /* 비교 계산 실패는 본 결과에 영향을 주지 않는다 */
        }
      }
      var endNote = btEndNote(a, res.meta && res.meta.end);
      box.innerHTML = (endNote ? '<p class="note bt-end">' + esc(endNote) + '</p>' : '') + backtestResultsHtml(res, a, cfg);
    }, 20);
  }

  var btTimer = null;
  function scheduleBt() {
    clearTimeout(btTimer);
    btTimer = setTimeout(function () {
      var box = document.getElementById('bt-results');
      if (box) box.innerHTML = '<p class="note">계산 중…</p>';
      updateBacktestResults();
    }, 220);
  }

  function render() {
    fgMemo = null;
    if (engineError) {
      renderEngineError(engineError);
      return;
    }
    var asofEl = document.getElementById('asof');
    var fresh = freshNotice();
    asofEl.innerHTML =
      '기준일 ' + esc(model.asOf) +
      (view === 'today' ? ' · 판정 기준월 ' + esc(verdictMonth()) : '') +
      (fresh ? ' <span class="asof-note">· ' + esc(fresh.text) + tip(fresh.tip) + '</span>' : '');
    document.title = view === 'backtest' ? '투자사이클 — 간이 전략 시뮬레이션(가정 결과)' : view === 'cycle' ? '투자사이클 — 한·미 경기 사이클' : '투자사이클 — ETF 자동운용';
    Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (b) {
      b.setAttribute('aria-selected', String(b.dataset.account === tab));
      b.tabIndex = b.dataset.account === tab ? 0 : -1;
    });
    Array.prototype.forEach.call(document.querySelectorAll('#views button'), function (b) {
      b.setAttribute('aria-selected', String(b.dataset.view === view));
      b.tabIndex = b.dataset.view === view ? 0 : -1;
    });
    /* v40: 상단 계좌 선택(#tabs)은 1번 '오늘의 판단'에서만 보인다.
     *  2번 '한·미 경기 사이클'은 한·미 거시 공통, 3번 '간이 전략 시뮬레이션'은 #bt-vs 3계좌 비교 +
     *  상세 컨트롤 안의 계좌 선택기(btAccountPicker)로 충분하다. */
    var tabsEl = document.getElementById('tabs');
    if (tabsEl) tabsEl.hidden = view !== 'today';
    Array.prototype.forEach.call(document.querySelectorAll('#roles .role'), function (el) {
      el.classList.toggle('on', el.getAttribute('data-role') === view);
    });
    if (view === 'backtest') renderBacktest();
    else if (view === 'cycle') renderCycle();
    else renderToday();
  }

  /* 29라운드 — 실험 엔진(v26) 결측으로 계산이 멈춘 상태. 조용한 legacy 대신 사유와 복구 경로를 보여 준다. */
  function renderEngineError(err) {
    Array.prototype.forEach.call(['hero', 'sections', 'backtest', 'cycle'], function (id) {
      var el = document.getElementById(id);
      if (el) el.hidden = true;
    });
    hideExecUx();
    var box = document.getElementById('sections');
    if (!box) return;
    box.hidden = false;
    box.innerHTML =
      '<div class="card"><h2>계산을 멈췄습니다 — v26 실험 엔진 데이터 결측</h2>' +
      '<p class="note">지금 설정은 <b>unified-v26</b>(실험)인데, 이번 달 v26 계절 비중을 만들 수 없습니다. ' +
      '29라운드 합의 A에 따라 <b>legacy 엔진으로 조용히 대신 계산하지 않습니다</b> — 잘못된 주문이 나가지 않게 멈춥니다.</p>' +
      '<p class="note">사유: <code>' + esc(String(err && err.message ? err.message : err)) + '</code></p>' +
      '<div class="actions"><button class="btn primary" data-x="engine-legacy">legacy-excel 로 되돌리기</button></div></div>';
    var btn = box.querySelector('[data-x="engine-legacy"]');
    if (btn) {
      btn.addEventListener('click', function () {
        state.allocationEngine = 'legacy-excel';
        saveState();
        compute();
        render();
      });
    }
  }

  /* ---------------- 모달 ---------------- */
  var modal = document.getElementById('modal');
  var sheet = document.getElementById('sheet');

  var modalReturn = null;
  /** 입력칸과 이름표를 잇는다 — 칸이 하나면 label[for], 여럿이면 '이름표 + 칸 이름'. */
  function labelFields(root) {
    Array.prototype.forEach.call(root.querySelectorAll('.field'), function (f, i) {
      var label = f.querySelector('label');
      var ctl = Array.prototype.filter.call(f.querySelectorAll('input, select, textarea'), function (c) {
        return !c.getAttribute('aria-label') && !(c.labels && c.labels.length);
      });
      if (!label || !ctl.length) return;
      if (ctl.length === 1) {
        ctl[0].id = ctl[0].id || 'field-' + i;
        label.htmlFor = ctl[0].id;
        return;
      }
      var NAME = { qty: '수량', price: '현재가', current: '현재', prior: '전월', prior2: '2개월 전', obsDate: '관측일' };
      ctl.forEach(function (c) {
        c.setAttribute('aria-label', label.textContent.replace(/\s+/g, ' ').trim() + ' — ' + (NAME[c.dataset.h || c.dataset.f] || c.placeholder || '값'));
      });
    });
  }
  function sheetStops() {
    return Array.prototype.filter.call(sheet.querySelectorAll('button, input, select, textarea, a, summary'), function (e) {
      return !e.disabled && e.offsetWidth > 0;
    });
  }
  function openModal(html) {
    if (!modal.classList.contains('open')) modalReturn = document.activeElement;
    sheet.innerHTML = html;
    labelFields(sheet);
    modal.classList.add('open');
    var wrap = document.querySelector('.wrap');
    if (wrap) wrap.inert = true; /* 뒤 화면은 읽히지도, 초점을 받지도 않는다 */
    var title = sheet.querySelector('#modal-title');
    if (title) {
      title.setAttribute('tabindex', '-1');
      title.focus();
    }
  }
  function closeModal() {
    if (!modal.classList.contains('open')) return;
    modal.classList.remove('open');
    var wrap = document.querySelector('.wrap');
    if (wrap) wrap.inert = false;
    /* 저장하면 화면을 다시 그려 눌렀던 단추가 사라진다 — 같은 일을 하는 단추로 돌아간다. */
    var back = modalReturn;
    modalReturn = null;
    if (back && back.isConnected === false && back.dataset) {
      var key = back.dataset.act ? 'act' : back.dataset.x ? 'x' : null;
      back = key ? document.querySelector('.wrap [data-' + key + '="' + back.dataset[key] + '"]') : null;
    }
    if (back && back.focus) back.focus({ preventScroll: true });
  }
  modal.addEventListener('click', function (e) {
    if (e.target === modal) closeModal();
  });
  document.addEventListener('keydown', function (e) {
    if (!modal.classList.contains('open')) return;
    if (e.key === 'Escape') { closeModal(); return; }
    if (e.key !== 'Tab') return;
    var stops = sheetStops();
    if (!stops.length) return;
    var at = stops.indexOf(document.activeElement);
    if (e.shiftKey ? at <= 0 : at === stops.length - 1) {
      e.preventDefault();
      stops[e.shiftKey ? stops.length - 1 : 0].focus();
    }
  });

  /* '?' 설명 — 누르면 제목 아래에 펼치고, 다시 누르면 접는다. */
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('.tip[data-tip]') : null;
    if (!b) return;
    var host = b.closest('h1, h2, h3, h4, dt, summary') || b;
    var open = host.nextElementSibling;
    var shown = open && open.classList.contains('tip-box');
    if (shown) open.remove();
    else {
      var box = document.createElement('p');
      box.className = 'note tip-box';
      box.textContent = b.dataset.tip;
      host.insertAdjacentElement('afterend', box);
    }
    b.setAttribute('aria-expanded', String(!shown));
  });

  /* 탭 목록 — 좌우 화살표로 옮기고, Tab 키로는 지금 고른 탭에만 멈춘다. */
  ['views', 'tabs'].forEach(function (id) {
    var list = document.getElementById(id);
    list.addEventListener('keydown', function (e) {
      var step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      var all = Array.prototype.slice.call(list.querySelectorAll('[role="tab"]'));
      var next = all[(all.indexOf(e.target) + step + all.length) % all.length];
      if (!next) return;
      e.preventDefault();
      next.click();
      next.focus();
    });
  });

  function openMacro() {
    var market = model.macro.market;
    var saved = liveMacroOverrides(market);
    var num = function (a, b) { return esc(String(a != null ? a : b != null ? b : '')); };
    var autoCount = model.macro.indicators.filter(function (i) { return i.auto; }).length;
    var manualCount = model.macro.indicators.length - autoCount;
    var rows = model.macro.indicators
      .map(function (ind) {
        var o = saved[ind.id] || {};
        var badge = (ind.auto ? ' <span class="tag ok">자동</span>' : ' <span class="tag warn">수동</span>') + (saved[ind.id] ? ' <span class="tag warn">직접 고침</span>' : '');
        /* 19라운드 P1-1 — 단위가 없으면 빈 괄호 () 를 그리지 않는다. */
        var unit = ind.unit ? ' <span class="dim">(' + esc(String(ind.unit)) + ')</span>' : '';
        return (
          '<div class="field"><label>' + esc(ind.label) + badge + unit + '</label>' +
          '<div class="row3">' +
          '<input type="number" step="0.01" data-m="' + esc(ind.id) + '" data-f="current" value="' + num(o.current, ind.current) + '" placeholder="현재" />' +
          '<input type="number" step="0.01" data-m="' + esc(ind.id) + '" data-f="prior" value="' + num(o.prior, ind.prior) + '" placeholder="전월" />' +
          '<input type="number" step="0.01" data-m="' + esc(ind.id) + '" data-f="prior2" value="' + num(o.prior2, ind.prior2) + '" placeholder="2개월 전" />' +
          '</div>' +
          '<input style="margin-top:6px" type="date" data-m="' + esc(ind.id) + '" data-f="obsDate" value="' + esc(o.obsDate || ind.obsDate) + '" />' +
          '</div>'
        );
      })
      .join('');
    openModal(
      '<h3 id="modal-title">지표 값 수정</h3>' +
      '<p class="sub">바꾼 칸만 저장합니다. 저장 즉시 국면·게이트가 다시 계산되고, 그 지표의 더 새로운 발표가 들어오면 새 발표로 돌아갑니다.</p>' +
      '<p class="sub"><b>현재·전월·2개월 전</b> 세 칸을 채우세요 — 스프레드시트와 같이 ‘현재 vs 전월’·‘전월 vs 2개월 전’ 두 비교로 방향을 봅니다.</p>' +
      (market === 'us'
        ? '<p class="sub">자동 ' + autoCount + '개는 FRED 에서 매일 다시 받아옵니다 — 여기서 고친 값은 이 기기에만 남고 다음 자동 수집 값과 다를 수 있습니다. ISM ' + manualCount + '종(수동)은 이 화면에서 직접 넣는 것이 정상 경로입니다.</p>'
        : '<p class="sub">한국 ' + model.macro.indicators.length + '지표 중 ' + manualCount + '개(수출 증감률 kr-4)만 이 화면에서 직접 넣고, 나머지 ' + autoCount + '개는 한국은행 ECOS 에서 매일 자동으로 들어옵니다. 여기서 값을 넣으면 그 지표만 직접 입력값으로 덮어씁니다 — 비우면 다시 자동 수집값을 씁니다.</p>') +
      rows +
      '<div class="actions"><button class="btn ghost" data-x="close">취소</button>' + (Object.keys(saved).length ? '<button class="btn ghost" data-x="macro-reset">직접 고친 값 지우기</button>' : '') + '<button class="btn primary" data-x="macro-save">저장하고 다시 계산</button></div>'
    );
  }

  /** 숫자 입력칸의 value 속성 — 0·빈 값·숫자가 아닌 값은 빈칸. */
  function numAttr(v) {
    var n = Number(v);
    return isFinite(n) && n > 0 ? esc(String(n)) : '';
  }
  /** 음수도 되는 숫자 칸(기실현 양도손익). 숫자가 아니면 비운다. */
  function signedAttr(v) {
    var n = Number(v);
    return v != null && v !== '' && isFinite(n) ? esc(String(n)) : '';
  }
  function coreOptionPriceText(account, o) {
    var q = QUOTES && QUOTES.accounts && QUOTES.accounts[account.id];
    var live = q && q.coreTickers && q.coreTickers[o.ticker];
    return priceText(live != null ? live : o.price, 'USD') + ' (' + (live != null ? q.date : (F.coreOptions && F.coreOptions.asOf) || '날짜 모름') + ')';
  }
  function openHoldings() {
    var account = accountDef();
    var saved = state.accounts[account.id] || {};
    var mainRows = account.etfs
      .map(function (etf) {
        var at = (saved.priceAt && saved.priceAt[etf.key]) || null;
        var q = numAttr(saved.qty && saved.qty[etf.key]);
        var p = saved.price && !isLeftoverCorePrice(account, etf.key, saved.price[etf.key], at) ? numAttr(saved.price[etf.key]) : '';
        var auto = quoteFor(account, etf.key);
        var usCore = isUsCore(account, etf.key);
        var pick = '';
        if (usCore) {
          var tick = (saved.ticker && saved.ticker[etf.key]) || coreTicker(account);
          pick =
            '<div class="core-row"><span>매수 티커</span><select data-h="ticker" data-k="' + esc(etf.key) + '" aria-label="CORE 티커">' +
            coreOptionList()
              .map(function (o) {
                return '<option value="' + esc(o.ticker) + '"' + (o.ticker === tick ? ' selected' : '') + '>' + esc(o.ticker) + ' · ' + esc(coreOptionPriceText(account, o)) + '</option>';
              })
              .join('') +
            '</select></div>';
        }
        return (
          '<div class="field"><label>' + esc(etf.key) + ' · ' + esc(etf.name) + '</label>' +
          (etf.desc ? '<p class="etf-desc hfield">' + esc(etf.desc) + '</p>' : '') +
          pick +
          '<div class="row2">' +
          '<input type="number" step="0.0001" data-h="qty" data-k="' + esc(etf.key) + '" value="' + q + '" placeholder="수량" />' +
          '<input type="number" step="0.01" data-h="price" data-k="' + esc(etf.key) + '" value="' + p + '" placeholder="' + esc(auto ? '자동 ' + priceText(auto.price, account.currency) : '현재가') + '" />' +
          '</div>' + (p !== '' ? '<p class="etf-desc hfield">직접 입력한 현재가 ' + esc(at || '(날짜 모름)') + ' — 비우면 자동 기준가를 씁니다</p>' : '') + '</div>'
        );
      })
      .join('');
    /* 달러 과세 계좌만 매입 환율·원화 취득단가 칸을 더 낸다(원화 양도차익 계산용). */
    var costRowsHtml = function (taxUsd) {
      return account.etfs
        .map(function (etf) {
          var c = numAttr(saved.avgCost && saved.avgCost[etf.key]);
          var k = esc(etf.key);
          return (
            '<div class="field"><label>' + k + '</label>' +
            (taxUsd
              ? '<div class="row2"><input type="number" step="0.01" data-h="avgCost" data-k="' + k + '" value="' + c + '" placeholder="평단(달러)" aria-label="' + k + ' 평균단가(달러)" />' +
                '<input type="number" step="0.01" min="0" data-h="avgFx" data-k="' + k + '" value="' + numAttr(saved.avgFx && saved.avgFx[etf.key]) + '" placeholder="매입 환율(원/달러)" aria-label="' + k + ' 평균 매입 환율(원/달러)" /></div>' +
                '<input type="number" step="1" min="0" data-h="costKrw" data-k="' + k + '" value="' + numAttr(saved.costKrw && saved.costKrw[etf.key]) + '" placeholder="또는 원화 취득단가(원/주)" aria-label="' + k + ' 원화 취득단가(원/주)" />'
              : '<input type="number" step="0.01" data-h="avgCost" data-k="' + k + '" value="' + c + '" placeholder="평단" />') +
            '</div>'
          );
        })
        .join('');
    };
    /* v48 — 계좌 메타로 과세 여부 판정(미국 직투=과세 · ISA=비과세). 과세 계좌에만 '올해 기실현 양도손익' 입력을 띄운다. */
    var hPol = hybridAccountPolicy({
      id: account.id, label: accountLabel(account), name: account.name,
      taxTreatment: account.taxTreatment || (account.id === 'us-direct' ? 'taxable' : (account.id === 'us-isa' || account.id === 'kospi-isa' ? 'isa' : null)),
    });
    var taxUsd = hPol.taxable && account.currency === 'USD';
    var taxYear = usTaxYearNow();
    var ytd = hybridYtdFor(saved, taxYear.year);
    /* 지난해 값은 새해 칸에 옮겨 적지 않는다 — 저장하면 올해 값만 남는다. 연도를 모르는 옛 값은 보여 주고 확인을 받는다. */
    var ytdShown = ytd.status === 'ok' || ytd.status === 'unknown-year' ? signedAttr(ytd.saved) : '';
    var ytdRow = hPol.taxable
      ? '<div class="field"><label for="h-ytd">올해 기실현 양도손익 (원 · 연 250만원 양도차익 기본공제에서 차감) · ' + taxYear.year + '년 결제분</label>' +
        '<input type="number" step="1" id="h-ytd" data-year="' + taxYear.year + '" value="' + ytdShown + '" placeholder="기본 0 · 손실이면 음수(손익통산)" />' +
        (ytd.status === 'past-year' ? '<p class="sub">저장돼 있던 ' + ytd.year + '년 값 ' + esc(Math.round(ytd.saved).toLocaleString('ko-KR')) + '원은 지난해 실적이라 비웠습니다.</p>' : '') +
        (ytd.status === 'unknown-year' ? '<p class="sub">연도 없이 저장된 값입니다. ' + taxYear.year + '년 실적이 맞는지 확인하고 저장하세요.</p>' : '') +
        '<p class="sub">하이브리드 매도 규칙(v48)이 남은 공제 한도 = max(0, 2,500,000 − 이 값) 안에서만 미국 직투 매도 수량을 만듭니다. 초과분은 매도 보류. 증권사 앱의 해외주식 양도소득(원화) 금액을 적고, 다른 증권사에서 판 것도 더하세요.</p></div>' +
        (taxUsd
          ? '<div class="field"><label for="h-avgfx">계좌 평균 매입 환율 (원/달러)</label>' +
            '<input type="number" step="0.01" min="0" id="h-avgfx" data-h="avgFxAll" value="' + numAttr(saved.avgFxAll) + '" placeholder="예: 1250" />' +
            '<p class="sub">양도차익은 산 금액과 판 금액을 각각 결제한 날의 환율로 바꿔 뺍니다. 종목별 매입 환율이나 원화 취득단가를 아래 평단가 칸에 적으면 그 값이 먼저이고, 비운 종목은 이 환율로 계산합니다. 둘 다 없으면 미국 직투 매도를 보류합니다.</p></div>'
          : '')
      : '<p class="sub hm-hold-note">' + esc(hPol.note) + ' — 이 계좌는 양도차익 기본공제(연 250만원) 입력이 필요 없습니다.</p>';
    openModal(
      '<h3 id="modal-title">계좌 입력 · ' + esc(accountLabel(account)) + '</h3>' +
      '<p class="sub">' + esc(account.subtitle) + '. 수량과 현재가만 넣으면 주문·비중이 계산됩니다. 비워 두면 자동 수집 기준가(비수정 종가 ' + esc(quotesAsOfText()) + ')를 쓰고, 없으면 픽스처(2026-11-27 종가)로 내려갑니다.' +
      (account.id === 'us-direct' ? ' VOO·VTI는 가격이 달라 티커를 골라 주세요.' : '') + '</p>' +
      '<div class="field"><label>현금 잔액 (' + esc(account.currency) + ')</label><input type="number" step="1" data-h="cash" value="' + numAttr(saved.cash) + '" /></div>' +
      '<div class="field"><label>추가 투자금 (' + esc(account.currency) + ')</label><input type="number" step="1" data-h="addCash" value="' + numAttr(saved.addCash) + '" /></div>' +
      '<div class="field"><label>최소 주문금액 (선택, 비우면 미적용 · ' + esc(account.currency) + ')</label><input type="number" step="1" min="0" id="h-min-order" value="' + numAttr(saved.minOrder) + '" placeholder="예: 50000" /></div>' +
      ytdRow +
      mainRows +
      '<details class="opt"><summary>평단가 입력 (선택 · 손익 표시 + 미국 직투 하이브리드 매도 공제 계산에 사용)</summary>' + costRowsHtml(taxUsd) + '</details>' +
      '<div class="actions"><button class="btn ghost" data-x="close">취소</button><button class="btn primary" data-x="holdings-save">저장하고 다시 계산</button></div>'
    );
  }

  function openDecision() {
    var m = model;
    var ms = state.manualStage || {};
    var ev = state.evacuation || {};
    var stages = ['', 'HOLD', 'WATCH', 'CONFIRM', 'IMPLEMENT']
      .map(function (s) {
        var label = s === '' ? '자동(권장)' : s === 'HOLD' ? 'HOLD · 그대로 두기' : s === 'WATCH' ? 'WATCH · 관찰만' : s === 'CONFIRM' ? 'CONFIRM · 일부 실행' : 'IMPLEMENT · 실행';
        return '<option value="' + s + '"' + ((ms.stage || '') === s ? ' selected' : '') + '>' + label + '</option>';
      })
      .join('');
    openModal(
      '<h3 id="modal-title">급락장 대응 가이드</h3>' +
      '<p class="sub">자동 판정을 덮어쓸 때는 사유와 만료일을 남깁니다(개인용 대체통제). 데이터 품질이 낮으면 관찰 잠금이 우선합니다.</p>' +
      '<div class="field"><label>수동 실행단계</label><select id="ms-stage">' + stages + '</select></div>' +
      '<div class="field"><label>사유</label><input type="text" id="ms-reason" value="' + esc(ms.reason || '') + '" placeholder="예: 12월 세금·현금 필요" /></div>' +
      '<div class="field"><label>만료일</label><input type="date" id="ms-expiry" value="' + esc(ms.expiresAt || '') + '" /></div>' +
      '<div class="check"><input type="checkbox" id="ev-active"' + (ev.active ? ' checked' : '') + ' /><label for="ev-active"><span class="q">급락장 대응 가이드 켜기</span><br /><span class="a">매수 잠금 · 매도는 현금성 대기 방향으로만 · 하루 25% 한도</span></label></div>' +
      '<div class="field"><label>켠 이유</label><input type="text" id="ev-reason" value="' + esc(ev.reason || '') + '" /></div>' +
      '<div class="field"><label>끄는 날</label><input type="date" id="ev-expiry" value="' + esc(ev.expiresAt || '') + '" /></div>' +
      (m.macro.market === 'kr'
        ? '<div class="field"><label>한국 신용 스프레드 (회사채 AA− − 국고3년, %p)</label><input type="number" step="0.01" id="credit" value="' + esc(String(state.creditSpread == null ? '' : state.creditSpread)) + '" placeholder="예: 1.2" /></div>'
        : '') +
      '<div class="actions"><button class="btn ghost" data-x="close">취소</button><button class="btn primary" data-x="decision-save">저장</button></div>'
    );
  }

  function openStopList() {
    /* 19라운드 P0-2 — 3번 문항은 계좌 시장에 맞춘 문구를 쓴다(한국 ISA 에 VOO/QQQ 금지). */
    var items = MCE.model.stopListFor(model.macro.market).map(function (q) {
      var cur = (state.stopList && state.stopList[q.id]) || {};
      var val = cur.value || (cur.checked === true ? 'yes' : cur.checked === false ? 'no' : 'unchecked');
      var opts = [
        ['unchecked', '미점검'],
        ['no', '아니오'],
        ['yes', '예'],
      ]
        .map(function (o) {
          return (
            '<label><input type="radio" name="sl-' + esc(q.id) + '" value="' + o[0] + '"' + (val === o[0] ? ' checked' : '') + ' /> ' + o[1] + '</label>'
          );
        })
        .join('');
      return (
        '<div class="check sl-item"><p class="q">' + esc(q.text) + '</p><p class="a">' + esc(q.action) + '</p>' +
        '<div class="sl-opts" role="radiogroup" aria-label="' + esc(q.text) + '">' + opts + '</div></div>'
      );
    }).join('');
    openModal(
      '<h3 id="modal-title">매매 전 5문항</h3>' +
      '<p class="sub">처음에는 모두 <b>미점검</b>입니다. 하나라도 "예"면 오늘 매수·비중확대는 잠깁니다(매도·축소는 허용).</p>' +
      items +
      '<div class="actions"><button class="btn ghost" data-x="close">취소</button><button class="btn primary" data-x="stoplist-save">저장</button></div>'
    );
  }


  /* ---------------- v45 3-2 — 백업·신선도 게이트·적립 배분·Behavior Log·통합 익스포저 화면 ----------------
   * 설계서 §2.1~2.2 · §3.1.4 · §4 · §5 · §6. 표시·로컬 저장 레이어만 다루며 엔진 입력·판정·목표 비중은 그대로다. */
  function readLocalJson(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }
  function writeLocalJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
      return true;
    } catch (e) {
      return false;
    }
  }
  function backupMetaDefault() {
    return { schemaVersion: 1, lastExportAt: null, lastExportSig: null, lastImportAt: null, lastReminderMonth: null, reminderDismissedMonth: null };
  }
  function loadBackupMeta() {
    var m = readLocalJson(BACKUP_STORE, null);
    if (!m || typeof m !== 'object' || Array.isArray(m)) return backupMetaDefault();
    return Object.assign(backupMetaDefault(), m);
  }
  function saveBackupMeta(m) { return writeLocalJson(BACKUP_STORE, m); }
  function currentPresets() {
    return { strategyPreset: strategyPreset, strategyDefault: defaultStrategyPreset };
  }
  function currentBehavior() {
    return behaviorNormalize(readLocalJson(BEHAVIOR_STORE, null));
  }
  function saveBehavior(log) { return writeLocalJson(BEHAVIOR_STORE, behaviorNormalize(log)); }
  function currentBackupState() {
    return { state: state, presets: currentPresets(), behavior: currentBehavior() };
  }
  function backupBannerState() {
    var meta = loadBackupMeta();
    var sig = backupSignature(state, currentPresets());
    var hasInput = stateHasUserInput(state);
    var month = verdictMonth();
    return { meta: meta, sig: sig, hasInput: hasInput, month: month, banner: computeBackupBanner(meta, sig, hasInput, month), loadError: stateLoadError };
  }
  /** dirty flag(즉시) + 월 적립 주기 리마인드(같은 달 1회) → 배너 하나로 단일화. */
  function backupBannerHtml() {
    var st = backupBannerState();
    var out = '';
    if (st.loadError) {
      out +=
        '<div class="backup-bar state-error" role="alert"><span class="dot"></span><span class="txt"><b>저장된 상태를 읽지 못했어요</b>' +
        '<small>JSON 파싱 오류(' + esc(st.loadError.message) + ') — ' + (st.loadError.kept ? '깨진 원문은 이 기기에 따로 보관했습니다.' : '저장 공간이 없어 원문을 보관하지 못했습니다.') + ' 백업 JSON이 있으면 불러와 복원하세요.</small></span>' +
        (st.loadError.kept ? '<button type="button" class="btn" data-x="state-raw">원문 내려받기</button>' : '') +
        '<button type="button" class="btn" data-x="backup-open">백업 열기</button></div>';
    }
    if (st.banner.show) {
      var bits = [];
      if (st.banner.dirty) bits.push('아직 백업하지 않은 변경이 있어요');
      if (st.banner.reminder) bits.push('이번 달 적립 주기예요 — 입금 전에 JSON 백업 한 번');
      out +=
        '<div class="backup-bar" role="status"><span class="dot"></span><span class="txt">' + esc(bits.join(' · ')) +
        '<small>평문 JSON 백업 — 이 기기에만 저장된 정보를 파일로 옮겨 둡니다</small></span>' +
        '<button type="button" class="btn" data-x="backup-export">JSON 내보내기</button>' +
        (st.banner.reminder ? '<button type="button" class="btn ghost" data-x="backup-dismiss-month">이번 달은 안 보기</button>' : '') +
        '<button type="button" class="btn ghost" data-x="backup-open">백업 관리</button></div>';
      if (st.banner.reminder) {
        /* 같은 달 1회만 — 표시한 달을 기록한다. */
        st.meta.lastReminderMonth = st.month;
        saveBackupMeta(st.meta);
      }
    }
    return out;
  }
  function refreshBackupBanner() {
    var bb = document.getElementById('backup-banner');
    if (bb) bb.innerHTML = backupBannerHtml();
  }
  function backupValidateCtx() {
    return {
      accounts: (F.accounts.accounts || []).map(function (a) {
        return { id: a.id, currency: a.currency, etfs: (a.etfs || []).map(function (e) { return { key: e.key }; }) };
      }),
      coreTickers: coreOptionList().map(function (o) { return o.ticker; }),
      normalizePreset: function (raw, fb) { return normalizePresetId(raw, fb); },
    };
  }
  function backupDiffCtx(ignoredN) {
    return {
      accounts: (F.accounts.accounts || []).map(function (a) {
        return { id: a.id, currency: a.currency, etfs: (a.etfs || []).map(function (e) { return { key: e.key }; }) };
      }),
      ignored: ignoredN || 0,
      money: function (cur, v) { return cur === 'USD' ? usd(v) : won(v); },
    };
  }
  /** 파싱 → 마이그레이션 → 체크섬 → 검증 → diff 까지 한 번에. 어느 단계든 실패하면 상태를 바꾸지 않는다. */
  function runBackupPrecheck(text) {
    var p = parseBackupText(text);
    if (!p.ok) return { ok: false, code: p.code };
    var m = migrateBackup(p.raw);
    if (!m.ok) return { ok: false, code: m.code };
    var v = verifyBackupChecksum(m.backup);
    var warnings = (m.warnings || []).slice();
    if (!v.ok) {
      if (m.migratedFrom === 'v0' && v.code === 'CHECKSUM_MISSING') {
        /* v0(체크섬 없던 구형)는 경고만 — 이미 warnings 에 적혀 있다. */
      } else {
        return { ok: false, code: v.code };
      }
    }
    var val = validateBackupPayload(m.backup.payload, backupValidateCtx());
    if (val.errors.length) return { ok: false, code: 'VALIDATION_FAILED', errors: val.errors };
    /* 미리보기는 파일 원문이 아니라 '실제로 적용할 상태'와 비교한다 — 걸러낸 값·기본값으로 돌아가는 값까지 같아야 한다. */
    var applied = { state: Object.assign(defaultState(), val.clean.state), presets: val.clean.presets, behavior: val.clean.behavior };
    var diff = diffBackupPayload(currentBackupState(), applied, backupDiffCtx(val.ignored.length));
    return { ok: true, backup: m.backup, migratedFrom: m.migratedFrom, warnings: warnings, checksum: v.code, clean: val.clean, ignored: val.ignored, diff: diff };
  }
  function backupModalHtml() {
    var st = backupBannerState();
    var pre = readLocalJson(PREIMPORT_STORE, null);
    var meta = st.meta;
    var lastExport = meta.lastExportAt ? esc(String(meta.lastExportAt).replace('T', ' ').slice(0, 19)) : '없음';
    var lastImport = meta.lastImportAt ? esc(String(meta.lastImportAt).replace('T', ' ').slice(0, 19)) : '없음';
    return (
      '<h3 id="modal-title">백업 · 복원</h3>' +
      '<p class="sub">보유 수량·현금·평단가·전략·Behavior Log를 <b>JSON 파일</b> 하나로 내보내고 다시 불러옵니다.</p>' +
      '<p class="note"><b>마지막 내보내기</b> ' + lastExport + ' · <b>미백업 변경</b> ' + (st.banner.dirty ? '있음' : '없음') + ' · <b>마지막 복원</b> ' + lastImport + '</p>' +
      '<div class="actions backup-actions">' +
      '<button type="button" class="btn primary" data-x="backup-export">JSON 내보내기</button>' +
      '<label class="btn ghost" for="backup-file">JSON 불러오기</label>' +
      '<input type="file" id="backup-file" accept=".json,application/json" class="backup-file" />' +
      (pre
        ? '<button type="button" class="btn undo" data-x="backup-undo" title="이전 상태로 되돌리기 — 적용 직전 자동 스냅샷으로 복구" aria-label="이전 상태로 되돌리기">되돌리기</button>'
        : '<button type="button" class="btn undo" data-x="backup-undo" title="이전 상태로 되돌리기 — 적용 직전 자동 스냅샷이 있을 때만 활성" aria-label="이전 상태로 되돌리기" disabled>되돌리기</button>') +
      '</div>' +
      (pre ? '<p class="note">적용 직전 자동 스냅샷이 있습니다 (' + esc(String(pre.at || '').replace('T', ' ').slice(0, 19)) + ') — 1회 되돌리기로 그 상태로 복구합니다.</p>' : '') +
      '<p class="note"><b>체크섬(SHA-256)</b> — ' + esc(BACKUP_CHECKSUM_LIMIT) + '</p>' +
      '<p class="note warn"><b>평문 파일</b> — ' + esc(BACKUP_WARN_PLAIN.replace('평문 파일 — ', '')) + '</p>' +
      '<p class="note">보관 위치 — ' + esc(BACKUP_KEEP_WHERE) + '</p>' +
      '<p class="note">' + esc(BACKUP_RESTORE_NOTE) + '</p>' +
      '<div class="actions"><button type="button" class="btn ghost" data-x="close">닫기</button></div>'
    );
  }
  function openBackupModal() {
    openModal(backupModalHtml());
  }
  function backupErrorHtml(code, errors) {
    var msg = BACKUP_ERR[code] || '불러오지 못했습니다.';
    return (
      '<h3 id="modal-title">백업을 불러오지 못했습니다</h3>' +
      '<p class="note warn"><b>' + esc(code) + '</b> — ' + esc(msg) + '</p>' +
      (errors && errors.length ? '<ul class="backup-errs">' + errors.slice(0, 8).map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul>' : '') +
      '<p class="note">기존 상태·이 기기 저장소는 한 글자도 바꾸지 않았습니다.</p>' +
      '<div class="actions"><button type="button" class="btn ghost" data-x="close">닫기</button></div>'
    );
  }
  function backupPreviewHtml(res, fileName) {
    var d = res.diff;
    var b = res.backup;
    var blocks = d.accounts.map(function (a) {
      var chip = a.status === 'unchanged' ? '<span class="none">변경 없음</span>' : a.status === 'new' ? '<span class="new">새 입력</span>' : a.status === 'cleared' ? '<span class="cleared">비우기</span>' : '<span class="chg">변경 ' + a.changes.length + '건</span>';
      var items = a.changes.map(function (c) { return '<li>' + esc(c.text) + '</li>'; }).join('');
      return '<div class="diff"><div class="dh"><b>' + esc(EXPOSURE_ACCOUNT_LABEL[a.id] || a.id) + '</b>' + chip + '</div>' + (items ? '<ul>' + items + '</ul>' : '') + '</div>';
    }).join('');
    var presetLines = d.presets.map(function (p) { return '<li>' + esc(p.text) + '</li>'; }).join('');
    var behLine = d.behavior && d.behavior.changed ? '<div class="diff"><div class="dh"><b>Behavior Log</b><span class="chg">변경</span></div><ul><li>Behavior Log ' + d.behavior.from + '건 → ' + d.behavior.to + '건</li></ul></div>' : '';
    var created = b.createdAt ? esc(String(b.createdAt).replace('T', ' ').slice(0, 19)) : '—';
    var cs = res.checksum === 'OK' ? '✓ 체크섬 일치 — SHA-256 ' + esc(String(b.checksum && b.checksum.value ? b.checksum.value : '').slice(0, 4)) + '…' + esc(String(b.checksum && b.checksum.value ? b.checksum.value : '').slice(-4)) : '체크섬 없음(구형 v0 백업) — 형식 검증만';
    return (
      '<h3 id="modal-title">백업 불러오기 — 변경 미리보기</h3>' +
      '<p class="file"><b>' + esc(fileName || 'macro-cycle-backup.json') + '</b></p>' +
      '<p class="meta">schemaVersion ' + esc(String(b.schemaVersion)) + ' (' + esc(res.migratedFrom) + ') · 생성 ' + created + ' · 마지막 복원 ' + (b.lastRestoredAt ? esc(String(b.lastRestoredAt).slice(0, 19)) : '없음') + '</p>' +
      '<div class="chk"><span class="ico">' + (res.checksum === 'OK' ? '✓' : '!') + '</span><p><b>' + cs + '</b><small>' + esc(BACKUP_CHECKSUM_LIMIT) + '</small></p></div>' +
      (res.warnings.length ? '<p class="note warn">' + esc(res.warnings.join(' · ')) + '</p>' : '') +
      blocks +
      (presetLines ? '<div class="diff"><div class="dh"><b>전략</b><span class="chg">변경 ' + d.presets.length + '건</span></div><ul>' + presetLines + '</ul></div>' : '<div class="diff"><div class="dh"><b>전략</b><span class="none">변경 없음</span></div></div>') +
      (d.rest.length ? '<div class="diff"><div class="dh"><b>그 밖의 설정</b><span class="chg">변경 ' + d.rest.length + '건</span></div><ul>' + d.rest.map(function (r) { return '<li>' + esc(r.text) + '</li>'; }).join('') + '</ul></div>' : '') +
      behLine +
      '<p class="vsum">총 변경 <b>' + d.totalChanges + '건</b> · ' + d.accountsChanged + '계좌 · 변경 없음 ' + d.accountsUnchanged + '계좌 · 무시 ' + d.ignored + '개 · schemaVersion <b>' + esc(String(b.schemaVersion)) + '</b>(지원)</p>' +
      '<p class="note">복원 후 바로 반영 — 보유 입력·이번 달 신규 현금·CORE 티커·직접 고친 지표·매매 전 5문항·전략·Behavior Log. 복원된 입력으로 판정·목표 비중·주문표를 즉시 다시 계산합니다.</p>' +
      '<p class="note"><b>적용 직전 현재 상태를 자동 스냅샷으로 저장합니다</b> — 문제가 생기면 [되돌리기] 1회로 복구. 파싱 오류·체크섬 불일치면 적용하지 않고 기존 상태를 그대로 둡니다(롤백).</p>' +
      '<p class="note warn"><b>평문 파일</b> — 보유 수량·현금이 그대로 담깁니다. 보관: 이 기기 문서 폴더 또는 개인 전용 클라우드. <b>공개 저장소·단톡방·메일 첨부 금지.</b></p>' +
      '<div class="actions">' +
      '<button type="button" class="btn ghost" data-x="close">취소</button>' +
      '<button type="button" class="btn primary" data-x="backup-apply">가져오기 적용</button>' +
      '</div>'
    );
  }
  var backupPending = null;
  function downloadJson(name, text) {
    var url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }
  function doExportBrokenState() {
    var kept = readLocalJson(STORE_BROKEN, null);
    if (!kept || typeof kept.raw !== 'string') { toast('보관한 원문이 없습니다'); return; }
    downloadJson('macro-cycle-broken-' + String(kept.at || '').slice(0, 10) + '.txt', kept.raw);
  }
  function doExportBackup() {
    var st = backupBannerState();
    var now = new Date();
    var env = buildBackupEnvelope({
      state: state,
      presets: currentPresets(),
      behavior: currentBehavior(),
      now: isoLocalWithOffset(now),
      lastRestoredAt: st.meta.lastImportAt || null,
    });
    var name = backupFileName(now);
    try {
      downloadJson(name, JSON.stringify(env, null, 1));
    } catch (e) { /* file:// 등에서 다운로드가 막혀도 서명 기록은 남긴다 */ }
    st.meta.lastExportAt = env.createdAt;
    st.meta.lastExportSig = backupSignature(state, currentPresets());
    saveBackupMeta(st.meta);
    refreshBackupBanner();
    if (modal.classList.contains('open')) openBackupModal();
    toast('백업 JSON을 내보냈습니다 (' + name + ')');
  }
  function handleBackupFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var text = String(reader.result || '');
      var res = runBackupPrecheck(text);
      if (!res.ok) {
        openModal(backupErrorHtml(res.code, res.errors));
        return;
      }
      backupPending = res;
      openModal(backupPreviewHtml(res, file.name));
    };
    reader.onerror = function () { openModal(backupErrorHtml('PARSE_ERROR')); };
    reader.readAsText(file);
  }
  function restoreSnapshot(pre) {
    var snap = pre || readLocalJson(PREIMPORT_STORE, null);
    if (!snap) return false;
    state = Object.assign(defaultState(), JSON.parse(JSON.stringify(snap.state || {})));
    state.macro = Object.assign({ us: {}, kr: {} }, state.macro);
    tab = state.account || 'us-direct';
    view = state.view || 'today';
    saveState();
    if (snap.presets) {
      if (snap.presets.strategyPreset) { strategyPreset = normalizePresetId(snap.presets.strategyPreset, defaultStrategyPreset); saveStrategyPreset(strategyPreset); }
      if (snap.presets.strategyDefault) { defaultStrategyPreset = normalizePresetId(snap.presets.strategyDefault, PRESET_DEFAULT); saveDefaultStrategyPreset(defaultStrategyPreset); }
    }
    if (snap.behavior) saveBehavior(snap.behavior);
    compute();
    render();
    return true;
  }
  function applyCleanPayload(clean) {
    var next = Object.assign(defaultState(), JSON.parse(JSON.stringify(clean.state || {})));
    next.macro = Object.assign({ us: {}, kr: {} }, next.macro);
    state = next;
    tab = state.account || 'us-direct';
    view = state.view || 'today';
    saveState();
    if (clean.presets) {
      if (clean.presets.strategyPreset && STRATEGY_PRESETS.some(function (p) { return p.id === clean.presets.strategyPreset; })) {
        strategyPreset = clean.presets.strategyPreset;
        saveStrategyPreset(strategyPreset);
      }
      if (clean.presets.strategyDefault && STRATEGY_PRESETS.some(function (p) { return p.id === clean.presets.strategyDefault; })) {
        defaultStrategyPreset = clean.presets.strategyDefault;
        saveDefaultStrategyPreset(defaultStrategyPreset);
      }
    }
    if (clean.behavior) saveBehavior(clean.behavior);
    var meta = loadBackupMeta();
    meta.lastImportAt = isoLocalWithOffset(new Date());
    saveBackupMeta(meta);
    stateLoadError = null;
    compute();
    render();
  }
  function applyPendingBackup() {
    if (!backupPending || !backupPending.ok) return;
    var clean = backupPending.clean;
    var cur = currentBackupState();
    var res = applyBackupTransaction(
      clean,
      { state: JSON.parse(JSON.stringify(cur.state)), presets: cur.presets, behavior: cur.behavior, at: isoLocalWithOffset(new Date()) },
      {
        now: isoLocalWithOffset(new Date()),
        savePre: function (pre) { writeLocalJson(PREIMPORT_STORE, pre); },
        apply: function (c) { applyCleanPayload(c); },
        restore: function (pre) {
          /* 화면·상태 원복 — 이 경로에서 render 가 또 실패해도 state·저장소는 스냅샷으로 돌아간 상태를 유지한다. */
          state = Object.assign(defaultState(), JSON.parse(JSON.stringify(pre.state || {})));
          state.macro = Object.assign({ us: {}, kr: {} }, state.macro);
          tab = state.account || 'us-direct';
          view = state.view || 'today';
          try { saveState(); } catch (e) { /* noop */ }
          if (pre.presets) {
            if (pre.presets.strategyPreset) { strategyPreset = normalizePresetId(pre.presets.strategyPreset, defaultStrategyPreset); try { saveStrategyPreset(strategyPreset); } catch (e) { /* noop */ } }
            if (pre.presets.strategyDefault) { defaultStrategyPreset = normalizePresetId(pre.presets.strategyDefault, PRESET_DEFAULT); try { saveDefaultStrategyPreset(defaultStrategyPreset); } catch (e) { /* noop */ } }
          }
          if (pre.behavior) saveBehavior(pre.behavior);
          var meta0 = loadBackupMeta();
          meta0.lastImportAt = null;
          saveBackupMeta(meta0);
          compute();
          try { render(); } catch (e) { /* 원복 화면 렌더 실패는 무시 */ }
        },
      },
    );
    backupPending = null;
    if (res.ok) {
      closeModal();
      toast('백업을 불러왔습니다 — 되돌리기 1회 가능');
    } else {
      openModal(backupErrorHtml('APPLY_FAILED', ['적용 중 오류: ' + res.message, '직전 상태로 자동 복구했습니다.']));
    }
  }
  function doUndoImport() {
    var pre = readLocalJson(PREIMPORT_STORE, null);
    if (!pre) { toast('되돌릴 이전 상태가 없습니다'); return; }
    var cur = currentBackupState();
    var res = applyBackupTransaction(
      null,
      { state: JSON.parse(JSON.stringify(cur.state)), presets: cur.presets, behavior: cur.behavior, at: isoLocalWithOffset(new Date()) },
      {
        now: isoLocalWithOffset(new Date()),
        savePre: function (p2) { /* 되돌리기 실행 중에는 스냅샷 슬롯을 덮어쓰지 않는다 */ void p2; },
        apply: function () { restoreSnapshot(pre); },
        restore: function (p2) { restoreSnapshot(p2); },
      },
    );
    if (res.ok) {
      closeModal();
      toast('직전 상태로 되돌렸습니다 (되돌리기 완료)');
    } else {
      openModal(backupErrorHtml('APPLY_FAILED', ['되돌리기 중 오류: ' + res.message]));
    }
  }

  /* ---------------- G-1 신선도 게이트 — 화면 계산 ---------------- */
  var fgMemo = null;
  /** 자동수집 마지막 성공 시각 — 새 자료가 없던 휴일 실행도 '성공'으로 센다(워크플로 실행 기록 → 없으면 자료 생성 시각). */
  function fgLastCollectOk(builtAt) {
    var runs = SLA && SLA.live && SLA.live.runs;
    var ok = runs && runs.lastOkAt ? Date.parse(runs.lastOkAt) : NaN;
    var built = Date.parse(builtAt || '');
    return isFinite(ok) && !(isFinite(built) && built > ok) ? runs.lastOkAt : builtAt;
  }
  /** 판정 자체를 할 수 없을 때 — 모르면 가린다. */
  function fgUnavailable(text) {
    return { state: 'unknown', mask: true, hasWarn: true, items: [{ key: 'data', level: 'unknown', text: text, short: text, mask: true }], reasons: [text], okShorts: [], headline: '주문 데이터 확인 불가 — 수량을 표시하지 않습니다' };
  }
  function computeFreshGateNow() {
    var account = accountDef();
    if (!account || !MCB || !MCB.accounts || !MCB.accounts[account.id]) return fgUnavailable('시세 자료(backtest-data.js)를 읽지 못함 — 연결을 확인하고 새로고침하세요');
    var cal = REF && REF.marketCalendars ? REF.marketCalendars : null;
    var acc = MCB.accounts[account.id];
    var ps = null;
    var usesSignals = true;
    if (presetPreviewActive()) {
      var mkt = account.market === 'kr' ? 'kr' : 'us';
      ps = presetRowsFor(account).map(function (r) {
        return { type: r.priceSource === 'quotes' || r.priceSource === 'saved' ? r.priceSource : 'fixture', asOf: r.priceAsOf, market: mkt, exchange: r.priceExchange, name: etfShortName(r.etf), ignored: r.priceInputIgnored || null };
      });
      var meta = PRESET_STRATEGY_META[presetAccountStrategy(strategyPreset, account.id)];
      usesSignals = !(meta && meta.fixed);
    }
    var usD = MCB.accounts['us-direct'];
    var krD = MCB.accounts['kospi-isa'];
    var failed = 0;
    if (MCB.indicatorsAuto && Array.isArray(MCB.indicatorsAuto.indicators)) {
      failed = MCB.indicatorsAuto.indicators.filter(function (i) { return i && i.failed; }).length;
    }
    return evaluateFreshGate({
      nowMs: Date.now(),
      calendar: cal,
      accountId: account.id,
      market: account.market === 'kr' ? 'kr' : 'us',
      priceEnd: acc.end,
      closes: { XNYS: usD ? usD.end : null, XKRX: krD ? krD.end : null },
      builtAt: fgLastCollectOk(MCB.meta && MCB.meta.builtAt),
      indicatorsAutoFailed: failed,
      dqRows: (model && model.dataQuality && model.dataQuality.rows) || [],
      fundamentalRows: (F.fundamental && F.fundamental[account.id]) || [],
      cycleUs: MCC && MCC.us && MCC.us.current ? MCC.us.current.asOf : null,
      cycleKr: MCC && MCC.kr && MCC.kr.current ? MCC.kr.current.asOf : null,
      todayISO: todayISO(),
      /* 2027-01-02 P0-1 — 환율 기준일은 주가 날짜 배열 끝(usD.dates)이 아니라 실제 환율 관측일(fxDates)에서 읽는다. */
      fxLastDate: usD && Array.isArray(usD.fxDates) && usD.fxDates.length ? usD.fxDates[usD.fxDates.length - 1] : null,
      fxRate: usD && usD.fx ? usD.fx[usD.fx.length - 1] : null,
      fxInOrders: account.id === 'us-direct',
      currency: account.currency === 'USD' ? 'USD' : 'KRW',
      priceSource: ps,
      usesSignals: usesSignals,
    });
  }
  /** 화면 한 번 그릴 때 한 번만 계산한다. */
  function freshGateNow() {
    if (fgMemo) return fgMemo;
    try {
      fgMemo = computeFreshGateNow();
    } catch (e) {
      fgMemo = { state: 'unknown', mask: true, hasWarn: true, items: [{ key: 'error', level: 'unknown', text: '신선도 확인 중 오류: ' + String(e && e.message), short: '신선도 확인 오류', mask: true }], reasons: ['신선도 확인 중 오류'], okShorts: [], headline: '거래일 달력 미확인 — 확인 전 수량을 표시하지 않습니다' };
    }
    return fgMemo;
  }
  function freshGateClass(g) {
    return g.state === 'ok' ? 'fg-ok' : g.state === 'wait' ? 'fg-wait' : g.state === 'stale' ? 'fg-stale' : 'fg-unknown';
  }
  /** #buy-sheet 최상단 신선도 바 (4상태). */
  function freshGateHtml() {
    var g = freshGateNow();
    if (!g) return '';
    var cls = freshGateClass(g);
    var mark = g.state === 'ok' ? '✓' : g.state === 'wait' ? '…' : '!';
    var warn = g.items.filter(function (it) { return it.level === 'warn'; });
    var bad = g.items.filter(function (it) { return it.level === 'stale' || it.level === 'unknown' || it.level === 'wait'; });
    var body = '';
    if (g.state === 'ok') {
      body = '<div class="fg-body">' + g.okShorts.map(esc).join(' · ') + '</div>';
    } else {
      body = '<ul>' + bad.concat(warn).map(function (it) { return '<li>' + esc(it.text) + '</li>'; }).join('') + '</ul>';
    }
    if (warn.length && g.state !== 'ok' && bad.length === 0) {
      body = '<ul>' + warn.map(function (it) { return '<li>' + esc(it.text) + '</li>'; }).join('') + '</ul>';
    } else if (warn.length && g.state === 'ok') {
      body += '<ul class="fg-warn">' + warn.map(function (it) { return '<li>' + esc(it.text) + '</li>'; }).join('') + '</ul>';
    }
    return '<div id="fresh-gate" class="fg ' + cls + '"><div class="fg-head"><span class="fg-mark">' + mark + '</span><span>' + esc(g.headline) + '</span></div>' + body + '</div>';
  }

  /* ---------------- 3-1 valuationGate 결측 표시 정정 (표시만 · 산식 불변) ---------------- */
  function valuationGateNoteHtml() {
    var ids = ['us-direct', 'us-isa', 'kospi-isa'];
    var allRows = 0, allNull = 0, per = [];
    ids.forEach(function (id) {
      var rows = (F.fundamental && F.fundamental[id]) || [];
      allRows += rows.length;
      allNull += rows.filter(function (r) { return r.medianPE5y == null; }).length;
      var eq = rows.filter(function (r) { return r.gateType === 'EQUITY'; });
      var n = eq.filter(function (r) { return r.medianPE5y == null; }).length;
      per.push(EXPOSURE_ACCOUNT_LABEL[id] + ' ' + n + '/' + eq.length + ' EQUITY 결측');
    });
    return (
      '<p class="note val-gate-note"><b>밸류에이션 Gate 미적용(결측)</b> — medianPE5y ' + allNull + '/' + allRows + ' 종목 null (' + per.join(' · ') + ') · 밸류 기여 0 (가중치 10은 그대로, 산식 변경 없음).</p>'
    );
  }

  /* ---------------- F 조건부 3계좌 통합 익스포저 1줄 바 ---------------- */
  function exposureBarHtml() {
    if (!presetPreviewActive()) return '';
    var accounts = F.accounts.accounts || [];
    var holdings = {};
    var included = [];
    accounts.forEach(function (a) {
      if (!hasHoldings(a)) return;
      included.push(a.id);
      var h = holdingsFor(a);
      var rows = presetRowsFor(a).map(function (r) { return { key: r.etf, qty: r.heldQty, price: r.price }; });
      holdings[a.id] = { cash: h.cash, addCash: h.addCash, rows: rows };
    });
    if (!included.length) return '';
    var usD = MCB && MCB.accounts ? MCB.accounts['us-direct'] : null;
    var fxRate = usD && usD.fx ? usD.fx[usD.fx.length - 1] : 0;
    if (!(fxRate > 0)) return ''; /* 환율이 없으면 달러 계좌가 0원으로 섞인다 — 합치지 않는다 */
    var fxDate = usD && Array.isArray(usD.fxDates) && usD.fxDates.length ? usD.fxDates[usD.fxDates.length - 1] : null;
    var r39 = REF && REF.r39fx ? REF.r39fx : null;
    var pick = r39 && r39.decision && r39.decision.pick ? r39.decision.pick : 'U0';
    var r39date = r39 && r39.builtAt ? String(r39.builtAt).slice(0, 10) : '—';
    var ex = computeExposure({
      accounts: accounts.map(function (a) { return { id: a.id, currency: a.currency, etfs: a.etfs || [] }; }),
      holdings: holdings,
      included: included,
      fxRate: fxRate,
      fxDate: fxDate,
      r39pick: pick,
      equityKeysByAccount: PRESET_EQUITY_KEYS,
    });
    var g = freshGateNow();
    var p1 = function (v) { return v == null ? '—' : v.toFixed(1) + '%'; };
    var chip = ex.partial ? '<span class="exp-chip partial">부분 집계(' + ex.includedCount + '/' + ex.totalAccounts + ' 계좌)</span>' : '<span class="exp-chip">' + ex.includedCount + '/' + ex.totalAccounts + ' 계좌</span>';
    var krTxt = ex.krMissing ? '— <span class="dim">(한국 ISA 미입력)</span>' : p1(ex.krPct);
    var line =
      '<span class="m"><span class="lbl">주식</span> ' + p1(ex.stockPct) + ' · <span class="lbl">방어</span> ' + p1(ex.defensePct) + '</span><span class="sep">|</span>' +
      '<span class="m"><span class="lbl">USD 노출</span> ' + p1(ex.usdPct) + (g && g.items.some(function (it) { return it.key === 'fx' && ['warn', 'wait', 'unknown', 'stale'].indexOf(it.level) >= 0; }) ? ' <span class="warnish">(환율 낡음)</span>' : '') + '</span><span class="sep">|</span>' +
      '<span class="m"><span class="lbl">한국</span> ' + krTxt + ' : <span class="lbl">미국·해외</span> ' + p1(ex.foreignPct) + '</span>';
    var footBits = [];
    if (ex.missing.length) footBits.push(ex.missing.map(function (m) { return esc(m.label) + ' <b>미입력</b>'; }).join(' · ') + ' — 0%로 계산하지 않고 집계에서 제외(입력 후 전체 비중 표시)');
    footBits.push('39R ' + esc(pick) + (pick === 'U0' ? '(환노출 유지)' : pick === 'M5' ? '(50% 헤지)' : pick === 'H0' ? '(환헤지)' : '') + ' 가정 · r39-fx.json ' + esc(r39date));
    footBits.push('환율 ' + esc(String(fxDate || '—')) + ' ' + Number(fxRate).toLocaleString('ko-KR') + '원');
    if (g && g.items.some(function (it) { return it.key === 'priceSource' && it.level === 'stale'; })) footBits.push('기준가 ' + esc(String((g.items.filter(function (it) { return it.key === 'priceSource'; })[0] || {}).text || '').replace('주문 기준가 원천 ', '').replace(' (자동 갱신 아님 — 직접 입력 시 대체)', '')) + ' · 자동 종가 아님');
    return (
      '<div class="card exp" id="exposure-bar">' +
      '<div class="exp-head"><b>3계좌 통합 익스포저</b>' + chip + '</div>' +
      '<div class="exp-line">' + line + '</div>' +
      '<div class="exp-foot">' + footBits.join(' · ') + '</div>' +
      '</div>'
    );
  }

  /* ---------------- H 경량 Behavior Log (mcpwa.behavior.v1 — 비공개·이 기기만) ---------------- */
  var behaviorPickOpen = false;
  function behaviorReasonLabel(code) {
    var r = BEHAVIOR_REASONS.filter(function (x) { return x.code === code; })[0];
    return r ? r.label : String(code || '');
  }
  function behaviorLineHtml() {
    var log = currentBehavior();
    var month = verdictMonth();
    var cur = log.entries.filter(function (e) { return e.month === month; })[0] || null;
    var curTxt = cur
      ? (cur.action === 'executed' ? '이번 달: <b>실행함</b>' : '이번 달: <b>보류</b> — ' + esc(behaviorReasonLabel(cur.reasonCode)))
      : '이번 달 기록 없음 <span class="dim">(미기록이지 미실행이 아닙니다)</span>';
    var chips = behaviorPickOpen
      ? '<div class="bh-chips" role="group" aria-label="보류 사유">' + BEHAVIOR_REASONS.map(function (r) {
          return '<button type="button" class="bh-chip" data-x="behavior-reason" data-code="' + esc(r.code) + '">' + esc(r.label) + '</button>';
        }).join('') + '</div>'
      : '';
    var sum = behaviorSummary(log);
    return (
      '<div class="behavior-line" id="behavior-log">' +
      '<div class="bh-head"><span class="bh-t">실행 기록 <span class="dim">비공개 · 이 기기만</span></span><span class="bh-cur">' + curTxt + '</span></div>' +
      '<div class="bh-actions"><button type="button" class="btn ghost" data-x="behavior-exec">이번 달 실행함</button><button type="button" class="btn ghost" data-x="behavior-skip">이번 달 보류</button></div>' +
      chips +
      '<details class="bh-sum"><summary>요약 보기</summary><p>' + esc(sum.text) + '</p></details>' +
      '</div>'
    );
  }
  function recordBehaviorAction(action, reasonCode) {
    var log = currentBehavior();
    var next = behaviorRecord(log, { month: verdictMonth(), at: todayISO(), action: action, reasonCode: reasonCode || null, note: '' });
    saveBehavior(next);
    render();
    toast(action === 'executed' ? '이번 달 실행으로 기록했습니다.' : '이번 달 보류로 기록했습니다 — ' + behaviorReasonLabel(reasonCode));
  }

  /* ---------------- v45 동작 처리 (배너·주문표 버튼) ---------------- */
  function onV45Action(e) {
    var b = e.target.closest('[data-x]');
    if (!b) return;
    var act = b.dataset.x;
    if (act === 'backup-export') { e.preventDefault(); doExportBackup(); return; }
    if (act === 'backup-open') { e.preventDefault(); openBackupModal(); return; }
    if (act === 'state-raw') { e.preventDefault(); doExportBrokenState(); return; }
    if (act === 'backup-dismiss-month') {
      var m = loadBackupMeta();
      m.reminderDismissedMonth = verdictMonth();
      m.lastReminderMonth = verdictMonth();
      saveBackupMeta(m);
      refreshBackupBanner();
      return;
    }
    if (act === 'behavior-exec') { behaviorPickOpen = false; recordBehaviorAction('executed', null); return; }
    if (act === 'behavior-skip') { behaviorPickOpen = !behaviorPickOpen; render(); return; }
    if (act === 'behavior-reason') { behaviorPickOpen = false; recordBehaviorAction('skipped', b.dataset.code || 'OTHER'); return; }
  }
  function quotesAsOfText() {
    var q = QUOTES && QUOTES.accounts && QUOTES.accounts[tab];
    if (q && q.date) return q.date + ' 종가, Yahoo Finance 비수정 종가)';
    return '기준일 미수집';
  }
  function savedMinOrder(account) {
    var s = state.accounts && state.accounts[account.id];
    var v = s && s.minOrder != null ? Number(s.minOrder) : NaN;
    return isFinite(v) && v > 0 ? v : null;
  }

  /* ---------------- 이벤트 ---------------- */
  document.getElementById('views').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-view]');
    if (!b) return;
    view = b.dataset.view;
    state.view = view;
    saveState();
    render();
    /* 45R K-④ — 각 탭의 최상단 카드(30초 판단 · 내 전략 vs 정적 벤치마크)부터 보이도록 맨 위로 올린다. */
    try { window.scrollTo(0, 0); } catch (err) { /* noop */ }
  });

  document.getElementById('tabs').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-account]');
    if (!b) return;
    tab = b.dataset.account;
    state.account = tab;
    saveState();
    compute();
    render();
  });

  function handleAct(e) {
    var b = e.target.closest('[data-act]');
    if (!b) return;
    var act = b.dataset.act;
    if (act === 'macro') openMacro();
    if (act === 'holdings') openHoldings();
    if (act === 'decision') openDecision();
    if (act === 'stoplist') openStopList();
    if (act === 'backup') openBackupModal();
  }

  document.getElementById('sections').addEventListener('click', handleAct);
  document.getElementById('hero').addEventListener('click', handleAct);
  var backupBannerEl = document.getElementById('backup-banner');
  if (backupBannerEl) backupBannerEl.addEventListener('click', onV45Action);

  /* C3 — 주문(배분) 화면에서 CORE 를 VOO/VTI 중 무엇으로 살지 고른다.
     (45R K-④부터 배분 계산기는 #sections 밖 #buy-sheet 로 올라갔다 — 두 곳 모두에서 받는다.) */
  function onCoreChange(e) {
    var t = e.target;
    if (!t || !t.dataset || t.dataset.core == null) return;
    state.core = state.core || {};
    state.core[tab] = t.value;
    saveState();
    compute();
    render();
  }
  document.getElementById('sections').addEventListener('change', onCoreChange);
  var buySheetBox = document.getElementById('buy-sheet');
  if (buySheetBox) buySheetBox.addEventListener('change', onCoreChange);
  if (buySheetBox) buySheetBox.addEventListener('click', onV45Action);

  /* C3 — 보유 입력에서 티커를 바꾸면 가격 칸을 비우고 그 티커의 자동 기준가를 안내한다. */
  sheet.addEventListener('change', function (e) {
    var t = e.target;
    if (t && t.id === 'backup-file') {
      handleBackupFile(t.files && t.files[0]);
      return;
    }
    if (!t || !t.dataset || t.dataset.h !== 'ticker') return;
    var k = t.dataset.k;
    var opt = coreOptionList().filter(function (o) { return o.ticker === t.value; })[0];
    var priceInput = sheet.querySelector('[data-h="price"][data-k="' + k + '"]');
    /* 다른 티커의 가격은 남기지 않는다. 비워 두면 저장한 뒤 그 티커의 자동 기준가를 쓴다. */
    if (priceInput && opt) {
      priceInput.value = '';
      priceInput.placeholder = opt.ticker + ' ' + coreOptionPriceText(accountDef(), opt);
    }
  });

  function onContribInput(e) {
    if (e.target.id !== 'contrib-amount') return;
    var val = Number(e.target.value);
    if (!isFinite(val) || val < 0) {
      val = 0;
      e.target.value = '0';
    }
    state.contrib[tab] = val;
    saveState();
    var box = document.getElementById('contrib-result');
    if (box) box.innerHTML = contributionResultHtml();
    var saved = document.querySelector('.bs-saved');
    if (saved) saved.textContent = '저장된 값';
    refreshBackupBanner();
  }
  document.getElementById('sections').addEventListener('input', onContribInput);
  if (buySheetBox) buySheetBox.addEventListener('input', onContribInput);

  /* 2026-12-24 v43 — 전략 프리셋 선택(운영 2개: AllStatic-Def10-K75 · ① Dual-K75).
   * 선택은 분리된 localStorage 키(PRESET_STORE)에 저장하고, 오늘의 판단(30초 판단·1분 매수 주문표·방어 상태)과
   * 간이 전략 시뮬레이션(전략 비교 카드)을 즉시 다시 그린다.
   * '기본값으로 설정'은 지금 보는 전략을 사용자의 기본 전략(PRESET_DEFAULT_STORE)으로 저장한다. */
  function setDefaultStrategyPreset(id) {
    if (!STRATEGY_PRESETS.some(function (p) { return p.id === id; })) return;
    defaultStrategyPreset = id;
    saveDefaultStrategyPreset(id);
    strategyPreset = id;
    saveStrategyPreset(id);
    render();
    if (typeof toast === 'function') {
      var p = presetById(id);
      toast('기본 전략이 ' + p.label + '(으)로 저장됐습니다.');
    }
  }
  function setStrategyPreset(id) {
    if (!STRATEGY_PRESETS.some(function (p) { return p.id === id; })) return;
    strategyPreset = id;
    saveStrategyPreset(id);
    render();
    if (typeof toast === 'function') {
      var p = presetById(id);
      toast(p.id === defaultStrategyPreset ? '기본값 — ' + p.label + '(으)로 돌아왔습니다.' : p.label + ' 미리보기로 전환했습니다.');
    }
  }
  var strategyBarEl = document.getElementById('strategy-bar');
  if (strategyBarEl) {
    strategyBarEl.addEventListener('click', function (e) {
      var defBtn = e.target.closest('[data-set-default]');
      if (defBtn) {
        setDefaultStrategyPreset(defBtn.getAttribute('data-set-default'));
        return;
      }
      var b = e.target.closest('[data-preset]');
      if (!b) return;
      setStrategyPreset(b.getAttribute('data-preset'));
    });
  }

  document.getElementById('backtest').addEventListener('click', function (e) {
    var preBtn = e.target.closest('[data-bt-preset]');
    if (preBtn) {
      setStrategyPreset(preBtn.getAttribute('data-bt-preset'));
      return;
    }
    var v44wBtn = e.target.closest('[data-v44-win]');
    if (v44wBtn) {
      v44Win = v44wBtn.getAttribute('data-v44-win') === 'y2017' ? 'y2017' : 'full';
      var v44boxW = document.getElementById('v44-chart-box');
      if (v44boxW) v44boxW.innerHTML = v44ChartBoxHtml();
      return;
    }
    var v44mBtn = e.target.closest('[data-v44-metric]');
    if (v44mBtn) {
      var v44mm = v44mBtn.getAttribute('data-v44-metric');
      v44Metric = v44mm === 'mdd' ? 'mdd' : v44mm === 'twr' ? 'twr' : 'value';
      var v44boxM = document.getElementById('v44-chart-box');
      if (v44boxM) v44boxM.innerHTML = v44ChartBoxHtml();
      return;
    }
    var v44cBtn = e.target.closest('[data-v44-chip]');
    if (v44cBtn) {
      var v44key = v44cBtn.getAttribute('data-v44-chip');
      v44On[v44key] = !v44On[v44key];
      var v44boxC = document.getElementById('v44-chart-box');
      if (v44boxC) v44boxC.innerHTML = v44ChartBoxHtml();
      return;
    }
    var accBtn = e.target.closest('[data-bt-account]');
    if (accBtn) {
      tab = accBtn.dataset.btAccount;
      state.account = tab;
      saveState();
      compute();
      render();
      return;
    }
    var b = e.target.closest('[data-bt]');
    if (!b) return;
    var cfg = btCfg(tab);
    cfg.mode = b.dataset.bt;
    saveState();
    renderBacktest();
  });

  document.getElementById('backtest').addEventListener('input', function (e) {
    if (e.target.id !== 'bt-amount') return;
    var cfg = btCfg(tab);
    var val = Number(e.target.value);
    if (!isFinite(val) || val < 0) {
      val = 0;
      e.target.value = '0';
    }
    if (val > 1e9) {
      val = 1e9;
      e.target.value = '1000000000';
    }
    if (cfg.mode === 'lump') cfg.lumpAmount = val;
    else cfg.dcaAmount = val;
    cfg.amount = val;
    saveState();
    scheduleBt();
  });

  document.getElementById('backtest').addEventListener('change', function (e) {
    var cfg = btCfg(tab);
    if (e.target.id === 'bt-start') {
      cfg.startYear = Number(e.target.value);
      saveState();
      var period = document.getElementById('bt-period');
      if (period) period.textContent = btPeriodText(MCB.accounts[tab], cfg);
      scheduleBt();
    }
    if (e.target.id === 'bt-pause') {
      cfg.pause = e.target.checked;
      saveState();
      scheduleBt();
    }
    if (e.target.id === 'bt-index') {
      cfg.showIndex = e.target.checked;
      saveState();
      var box = document.getElementById('bt-results');
      if (box) box.classList.toggle('hide-index', !e.target.checked);
    }
    if (e.target.id === 'bt-c6') {
      cfg.c6 = e.target.checked;
      saveState();
      renderBacktest();
    }
    if (e.target.id === 'bt-c7') {
      cfg.c7 = e.target.checked;
      saveState();
      renderBacktest();
    }
    if (e.target.id === 'bt-c7v') {
      cfg.c7v = e.target.value === 'A' ? 'A' : 'B';
      saveState();
      scheduleBt();
    }
  });

  sheet.addEventListener('click', function (e) {
    var b = e.target.closest('[data-x]');
    if (!b) return;
    var act = b.dataset.x;
    if (act === 'close') return closeModal();
    if (act === 'macro-save' || act === 'macro-reset') {
      var market = model.macro.market;
      var keep = act === 'macro-reset' ? {} : Object.assign({}, liveMacroOverrides(market));
      var obsOf = {};
      (macroWithAuto(market === 'kr' ? F.macroKR : F.macroUS).indicators || []).forEach(function (ind) { obsOf[ind.id] = ind.obsDate; });
      if (act === 'macro-save') Array.prototype.forEach.call(sheet.querySelectorAll('[data-m]'), function (inp) {
        /* 바꾼 칸만 저장한다. 예전에는 지표 하나를 고쳐도 열 개가 모두 굳어 자동 수집이 끊겼다. */
        if (inp.value === inp.defaultValue) return;
        var id = inp.dataset.m;
        var v = inp.value === '' ? null : inp.type === 'number' ? Number(inp.value) : inp.value;
        var o = (keep[id] = Object.assign({}, keep[id]));
        if (v === null) delete o[inp.dataset.f];
        else o[inp.dataset.f] = v;
        o.savedFor = obsOf[id];
        if (!Object.keys(o).some(function (k) { return k !== 'savedFor'; })) delete keep[id];
      });
      state.macro[market] = keep;
      saveState();
      compute();
      render();
      closeModal();
      toast('지표를 반영해 다시 계산했습니다.');
    }
    if (act === 'holdings-save') {
      var account = accountDef();
      var saved = { qty: {}, price: {}, avgCost: {}, ticker: {} };
      Array.prototype.forEach.call(sheet.querySelectorAll('[data-h]'), function (inp) {
        var k = inp.dataset.k;
        var f = inp.dataset.h;
        var n = Math.max(0, Number(inp.value) || 0);
        if (f === 'cash' || f === 'addCash') saved[f] = n;
        else if (f === 'avgFxAll') { if (n > 0) saved.avgFxAll = n; }
        else if (f === 'avgFx' || f === 'costKrw') { if (n > 0) (saved[f] = saved[f] || {})[k] = n; }
        else if (f === 'ticker') saved.ticker[k] = inp.value;
        else if (inp.value !== '') saved[f][k] = n;
      });
      /* 현재가를 언제 넣었는지 함께 적는다. 손대지 않은 값은 예전 날짜(없으면 없음)를 그대로 둔다. */
      var before = state.accounts[account.id] || {};
      saved.priceAt = {};
      saved.priceAtUtc = {};
      Object.keys(saved.price).forEach(function (k) {
        var same = before.price && Number(before.price[k]) === saved.price[k];
        var at = same ? before.priceAt && before.priceAt[k] : todayISO();
        if (at) saved.priceAt[k] = at;
        /* 2027-01-02 P0 — 바꾼 값에는 입력 시각(UTC)도 적는다. 장중 입력이 어느 거래 세션에 속하는지 계산하는 데 쓴다. */
        var atU = same ? before.priceAtUtc && before.priceAtUtc[k] : new Date().toISOString();
        if (atU) saved.priceAtUtc[k] = atU;
      });
      var minOrderEl = sheet.querySelector('#h-min-order');
      if (minOrderEl && minOrderEl.value !== '' && isFinite(Number(minOrderEl.value)) && Number(minOrderEl.value) > 0) {
        saved.minOrder = Number(minOrderEl.value);
      }
      /* v48 — 올해 기실현 양도손익(원 · 손실은 음수). 비우면 0 으로 본다. */
      var ytdEl = sheet.querySelector('#h-ytd');
      if (ytdEl && ytdEl.value !== '' && isFinite(Number(ytdEl.value))) {
        saved.ytdRealizedGainKrw = Number(ytdEl.value);
        saved.ytdYear = Number(ytdEl.dataset.year); /* 어느 해 실적인지 함께 적는다 — 새해에는 저절로 0부터 센다 */
      }
      state.accounts[account.id] = saved;
      saveState();
      compute();
      render();
      closeModal();
      toast('계좌를 반영해 다시 계산했습니다.');
    }
    if (act === 'backup-export') { doExportBackup(); return; }
    if (act === 'backup-open') { openBackupModal(); return; }
    if (act === 'backup-apply') { applyPendingBackup(); return; }
    if (act === 'backup-undo') { doUndoImport(); return; }
    if (act === 'backup-dismiss-month') {
      var bm = loadBackupMeta();
      bm.reminderDismissedMonth = verdictMonth();
      bm.lastReminderMonth = verdictMonth();
      saveBackupMeta(bm);
      refreshBackupBanner();
      return;
    }
    if (act === 'decision-save') {
      var stage = sheet.querySelector('#ms-stage').value;
      state.manualStage = stage
        ? { stage: stage, reason: sheet.querySelector('#ms-reason').value, expiresAt: sheet.querySelector('#ms-expiry').value }
        : null;
      var evActive = sheet.querySelector('#ev-active').checked;
      state.evacuation = evActive
        ? { active: true, reason: sheet.querySelector('#ev-reason').value, expiresAt: sheet.querySelector('#ev-expiry').value, dailyFraction: 0.25 }
        : null;
      var credit = sheet.querySelector('#credit');
      /* 이 칸은 한국 계좌에만 나온다. 미국 계좌에서 저장할 때 한국 값을 지우지 않는다. */
      if (credit) state.creditSpread = credit.value !== '' ? Number(credit.value) : null;
      saveState();
      compute();
      render();
      closeModal();
      toast('판단 보정을 저장했습니다.');
    }
    if (act === 'stoplist-save') {
      var answers = {};
      model.stopList.items.forEach(function (q) {
        var el = sheet.querySelector('input[name="sl-' + q.id + '"]:checked');
        var v = el ? el.value : 'unchecked';
        answers[q.id] = { value: v, checked: v === 'yes' };
      });
      state.stopList = answers;
      saveState();
      compute();
      render();
      closeModal();
      toast(model.stopList.headline);
    }
  });

  var toastTimer = null;
  function toast(msg) {
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  /* ---------------- 화면 회전·창 크기 변경 ----------------
   * 폰을 돌리거나 창 폭이 바뀌면 SVG(viewBox)·차트·표가 새 폭에 맞춰 다시 그려지게 한다.
   * 계산 결과(국면·주문·백테스트)는 그대로 두고 배치만 다시 잡는다. */
  var lastViewport = { w: window.innerWidth, h: window.innerHeight };
  var relayoutTimer = null;
  function relayout() {
    var w = window.innerWidth;
    var h = window.innerHeight;
    var flipped = w > h !== lastViewport.w > lastViewport.h;
    var resized = Math.abs(w - lastViewport.w) > 24 || Math.abs(h - lastViewport.h) > 24;
    lastViewport = { w: w, h: h };
    if (!flipped && !resized) return;
    if (view === 'backtest') updateBacktestResults();
    else render();
  }
  function scheduleRelayout(delay) {
    clearTimeout(relayoutTimer);
    relayoutTimer = setTimeout(relayout, delay);
  }
  window.addEventListener('resize', function () { scheduleRelayout(160); });
  window.addEventListener('orientationchange', function () { scheduleRelayout(240); });
  if (window.matchMedia) {
    var layoutMq = window.matchMedia('(min-width: 768px)');
    var onLayoutMq = function () { scheduleRelayout(0); };
    if (layoutMq.addEventListener) layoutMq.addEventListener('change', onLayoutMq);
    else if (layoutMq.addListener) layoutMq.addListener(onLayoutMq);
  }

  /* ---------------- 시작 ---------------- */
  compute();
  render();

  // 검증 스크립트(tools/check_step2.py)가 현재 모델을 읽을 수 있게 열어 둔다. 화면 동작에는 영향 없음.
  window.MCPWA = {
    model: function () { return model; },
    state: function () { return state; },
    freshNotice: freshNotice,
    canonicalBench: canonicalBench,
    weightChangeInfo: weightChangeInfo,
    strategyPreset: function () { return strategyPreset; },
    defaultStrategyPreset: function () { return defaultStrategyPreset; },
    setStrategyPreset: setStrategyPreset,
    setDefaultStrategyPreset: setDefaultStrategyPreset,
    presetView: presetView,
    btPresetCompareCard: btPresetCompareCard,
    /* v45 3-2 검증용 노출 */
    freshGate: freshGateNow,
    exposureBarHtml: exposureBarHtml,
    ledger: function () { return { state: state, presets: currentPresets(), behavior: currentBehavior() }; },
    backupChecksum: backupChecksum,
    backupSignature: backupSignature,
  };

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
})();
