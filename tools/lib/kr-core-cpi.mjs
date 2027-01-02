/**
 * tools/lib/kr-core-cpi.mjs — 한국 근원 CPI(농산물및석유류제외지수) 고르기·원천 순서·실패 사유
 *
 * 고친 문제 두 가지 (2026-12-27)
 *  ① **총지수를 근원으로 읽고 있었다.** 코드가 KOSIS DT_1J22007 의 항목 'QA' 를 근원이라고 적어 두고 썼지만
 *     원자료의 이름은 QA='총지수', QB='농산물및석유류제외지수' 다. 이제 코드가 아니라 **항목 이름**으로 고르고,
 *     고른 값이 헤드라인과 24개월 내내 같으면 거부한다.
 *  ② **옛 통계표가 없어졌다.** 국가데이터처가 2026-12-18 에 2025=100 으로 개편하면서 2020=100 표를 지웠고,
 *     옛 표를 부르면 err 21 을 돌려준다. 우리 로그는 이것을 '네트워크 차단·타임아웃'으로 적고 있었다.
 *
 * 원천 순서(앞에서 성공하면 뒤는 부르지 않는다)
 *  1) 한국은행 ECOS 901Y010/QB — 같은 키로 다른 9개 지표를 매일 받고 있어 가장 안정적이다
 *  2) KOSIS 새 표(2025=100) — 국가데이터처 「소비자물가조사 통계표 변경 내역」(2026-12-18 공표)에
 *     DT_1J22007 → DT_1M25007(농산물 및 석유류제외지수)로 적혀 있다. 번호는 공식 변경 내역으로 확인했고,
 *     실제 응답은 항목 이름 검사를 통과할 때만 쓴다. 환경변수 KOSIS_CORE_TBL 로 바꿀 수 있다
 *  3) KOSIS 옛 표(2020=100) — 캐시가 남아 있는 환경에서만 의미가 있다
 */
export const CORE_NAME = '농산물및석유류제외지수';
export const HEADLINE_NAME = '총지수';

const squash = (s) => String(s ?? '').replace(/[\s·ㆍ,]/g, '');
const month = (t) => `${String(t).slice(0, 4)}-${String(t).slice(4, 6)}`;

/** 인증키가 주소에 들어가므로 오류 문구·로그·저장 파일에 남기기 전에 반드시 거친다. */
export function redact(text) {
  return String(text ?? '')
    .replace(/(apiKey=)[^&\s"']+/gi, '$1***')
    .replace(/(StatisticSearch\/)[^/\s]+/gi, '$1***');
}

export class CoreCpiError extends Error {
  constructor(kind, message, code = null) {
    super(redact(message));
    this.name = 'CoreCpiError';
    this.kind = kind;
    this.code = code;
  }
}

export const FAILURE_KO = {
  table_removed: '통계표가 없어졌거나 번호가 바뀜',
  auth: '인증키 문제',
  no_key: '인증키 미등록',
  quota: '호출 한도 초과',
  no_data: '조회 결과 없음',
  network: '연결 실패·시간 초과',
  http: 'HTTP 오류 응답',
  item_mismatch: '응답 항목이 근원 CPI 가 아님',
  format: '응답 형식 오류',
  unknown: '알 수 없는 오류',
};

/** 원인 분류 — 추정으로 '네트워크'라고 적지 않는다. */
export function classifyFailure(e) {
  const message = redact(e?.message ?? e).replace(/\s+/g, ' ').slice(0, 200);
  if (e instanceof CoreCpiError) return { kind: e.kind, code: e.code, message };
  if (/API_KEY 없음/.test(message)) return { kind: 'no_key', code: null, message };
  const http = /HTTP (\d{3})/.exec(message);
  if (http) return { kind: http[1] === '000' ? 'network' : 'http', code: http[1], message };
  if (/curl: \((6|7|28|35|52|55|56)\)|timed? ?out|ETIMEDOUT|ECONNRE|ENOTFOUND|Could not resolve/i.test(message)) return { kind: 'network', code: /curl: \((\d+)\)/.exec(message)?.[1] ?? null, message };
  if (e instanceof SyntaxError) return { kind: 'format', code: null, message };
  return { kind: 'unknown', code: null, message };
}

/** KOSIS 는 오류도 HTTP 200 으로 준다: {"err":"21","errMsg":"..."} */
function throwKosisError(json) {
  const code = json?.err != null ? String(json.err) : null;
  const msg = json?.errMsg ?? JSON.stringify(json).slice(0, 120);
  const kind = code === '21' ? 'table_removed' : code === '10' || code === '11' ? 'auth' : code === '30' ? 'no_data' : code && /^4[0-2]$/.test(code) ? 'quota' : 'format';
  throw new CoreCpiError(kind, `KOSIS err ${code ?? '?'} — ${msg}`, code);
}

function finish(rows, meta) {
  const by = new Map();
  for (const r of rows) {
    if (!/^\d{4}-\d{2}$/.test(r.m) || !Number.isFinite(r.v) || r.v <= 0) continue;
    if (by.has(r.m) && by.get(r.m) !== r.v) throw new CoreCpiError('format', `${meta.label}: ${r.m} 값이 둘이다(${by.get(r.m)}, ${r.v})`);
    by.set(r.m, r.v);
  }
  const out = [...by].map(([m, v]) => ({ m, v })).sort((a, b) => (a.m < b.m ? -1 : 1));
  if (out.length < 60) throw new CoreCpiError('no_data', `${meta.label}: 값이 ${out.length}개월뿐이다`);
  return { ...meta, rows: out, first: out[0].m, last: out.at(-1).m };
}

/**
 * KOSIS 응답에서 근원(농산물및석유류제외지수) 행만 남긴다 — 채점·감사 도구가 함께 쓴다.
 *  DT_1J22007 응답에는 총지수(QA)·농산물및석유류제외지수(QB)·농산물및석유류(QC)가 같이 온다. 거르지 않고 월별로 담으면
 *  마지막에 오는 QC 가 근원 자리에 들어간다. 근원 행이 없으면 다른 항목으로 때우지 않고 멈춘다.
 */
export function kosisCoreRows(json) {
  const rows = (Array.isArray(json) ? json : []).filter((r) => squash(r.C1_NM) === CORE_NAME);
  if (!rows.length) throw new CoreCpiError('item_mismatch', `KOSIS 응답에 '${CORE_NAME}' 항목이 없다`);
  return rows;
}

const wantName = (mode) => (mode === 'legacy-headline' ? HEADLINE_NAME : CORE_NAME);

/** KOSIS 응답 → 항목 이름으로 고른 월별 지수. 코드(QA·QB)와 표 번호는 개편 때 바뀔 수 있어 믿지 않는다. */
export function pickKosis(json, { mode = 'core', table = null } = {}) {
  if (!Array.isArray(json)) throwKosisError(json);
  const want = wantName(mode);
  const hit = json.filter((r) => squash(r.C1_NM) === want);
  if (!hit.length) throw new CoreCpiError('item_mismatch', `KOSIS ${table ?? ''}: '${want}' 항목이 없다(받은 항목: ${[...new Set(json.map((r) => r.C1_NM))].slice(0, 6).join(', ') || '없음'})`);
  const codes = [...new Set(hit.map((r) => r.C1))];
  const items = [...new Set(hit.map((r) => r.ITM_ID))];
  /* 지수와 등락률이 함께 오면 지수만 쓴다. */
  const item = items.length === 1 ? items[0] : items.find((id) => !/률|등락|전년|전월/.test(hit.find((r) => r.ITM_ID === id)?.ITM_NM ?? ''));
  if (codes.length !== 1 || item == null) throw new CoreCpiError('item_mismatch', `KOSIS ${table ?? ''}: '${want}' 항목이 하나로 정해지지 않는다(${codes.join(',')} · ${items.join(',')})`);
  const rows = hit.filter((r) => r.ITM_ID === item);
  const base = /(20\d\d)\s*[=＝]\s*100/.exec(`${rows[0].UNIT_NM ?? ''} ${rows[0].ITM_NM ?? ''} ${rows[0].TBL_NM ?? ''}`)?.[1] ?? null;
  const tbl = rows[0].TBL_ID ?? table;
  return finish(rows.map((r) => ({ m: month(r.PRD_DE), v: Number(r.DT) })), {
    provider: '국가데이터처 KOSIS', series: `${tbl}/${codes[0]}`, label: `KOSIS ${tbl}/${codes[0]}`, itemName: rows[0].C1_NM, base,
  });
}

/** ECOS 응답 → 항목 이름을 확인한 월별 지수. */
export function pickEcos(json, { mode = 'core', stat = '901Y010', item = 'QB' } = {}) {
  const body = json?.StatisticSearch;
  if (!body || !Array.isArray(body.row)) {
    const r = json?.RESULT;
    const code = r?.CODE ?? null;
    const kind = /INFO-100/.test(code ?? '') ? 'auth' : /INFO-200/.test(code ?? '') ? 'no_data' : /ERROR-6/.test(code ?? '') ? 'quota' : 'format';
    throw new CoreCpiError(kind, `ECOS ${stat}/${item}: ${code ?? '?'} ${r?.MESSAGE ?? '응답 형식 오류'}`, code);
  }
  const want = wantName(mode);
  const names = [...new Set(body.row.map((r) => r.ITEM_NAME1))];
  if (names.length !== 1 || squash(names[0]) !== want) throw new CoreCpiError('item_mismatch', `ECOS ${stat}/${item}: 항목 이름이 '${want}' 이 아니다(${names.join(', ')})`);
  const base = /(20\d\d)\s*[=＝]\s*100/.exec(`${body.row[0].UNIT_NAME ?? ''}`)?.[1] ?? null;
  return finish(body.row.map((r) => ({ m: month(r.TIME), v: Number(r.DATA_VALUE) })), {
    provider: '한국은행 ECOS', series: `${stat}/${item}`, label: `ECOS ${stat}/${item}`, itemName: names[0], base,
  });
}

/** 근원으로 받은 값이 헤드라인과 사실상 같은 계열이면 거부한다(이번 결함을 다시 만들지 않는다). */
export function assertNotHeadline(core, headlineRows, { months = 24 } = {}) {
  const h = new Map(headlineRows.map((r) => [r.m, r.v]));
  const recent = core.rows.filter((r) => h.has(r.m)).slice(-months);
  if (recent.length < months) return true;
  if (recent.every((r) => Math.abs(r.v - h.get(r.m)) < 0.0051)) {
    throw new CoreCpiError('item_mismatch', `${core.label}: 최근 ${months}개월이 총지수와 모두 같다 — 헤드라인을 근원으로 읽고 있다`);
  }
  return true;
}

/** 원천 목록. legacy-headline 은 옛 계산 재현용이며 총지수를 그대로 쓴다. */
export function coreSources(mode = 'core', env = process.env) {
  if (mode === 'legacy-headline') return [{ id: 'ecos', stat: '901Y009', item: '0' }];
  return [
    { id: 'ecos', stat: '901Y010', item: 'QB' },
    { id: 'kosis', table: env.KOSIS_CORE_TBL || 'DT_1M25007' },
    { id: 'kosis', table: 'DT_1J22007' },
  ];
}

/**
 * 순서대로 시도한다. 모두 실패하면 시도마다의 사유를 담아 던진다.
 * @param {{ecos:(s)=>Promise<object>, kosis:(s)=>Promise<object>}} fetchJson 원천별 JSON 받기
 */
export async function collectKrCoreCpi({ mode = 'core', headlineRows = [], fetchJson, env = process.env }) {
  const attempts = [];
  for (const s of coreSources(mode, env)) {
    const label = s.id === 'ecos' ? `ECOS ${s.stat}/${s.item}` : `KOSIS ${s.table}`;
    try {
      const json = await fetchJson[s.id](s);
      const core = s.id === 'ecos' ? pickEcos(json, { mode, stat: s.stat, item: s.item }) : pickKosis(json, { mode, table: s.table });
      if (mode === 'core') assertNotHeadline(core, headlineRows);
      attempts.push({ source: label, ok: true });
      return { ...core, mode, attempts };
    } catch (e) {
      attempts.push({ source: label, ok: false, ...classifyFailure(e) });
    }
  }
  const err = new CoreCpiError('unknown', `한국 근원 CPI 를 받지 못했다 — ${attempts.map((a) => `${a.source}: ${FAILURE_KO[a.kind]}${a.code ? `(${a.code})` : ''}`).join(' · ')}`);
  err.attempts = attempts;
  throw err;
}

export const describeAttempts = (attempts = []) =>
  attempts.map((a) => (a.ok ? `${a.source} 성공` : `${a.source} — ${FAILURE_KO[a.kind] ?? a.kind}${a.code ? ` (${a.code})` : ''}`)).join(' · ');
