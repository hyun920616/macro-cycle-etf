/* 자동 생성 파일 — 고치지 마세요. 원본: data/quotes.json (node tools/build_quotes.mjs) */
window.MCQ = {
 "kind": "unadjusted-close-quotes",
 "schemaVersion": 1,
 "asOf": "2026-12-29",
 "asOfByAccount": {
  "us-direct": "2026-12-28",
  "us-isa": "2026-12-29",
  "kospi-isa": "2026-12-29"
 },
 "builtAt": "2026-12-29T15:56:27.767Z",
 "source": {
  "name": "Yahoo Finance chart API v8 — 비수정 종가 (indicators.quote.close, 분할·배당 조정 전)",
  "rule": "확정 봉만: 한국 15:30·미국 16:00 현지 마감 + 15분 (tools/lib/backtest-guard.mjs confirmedRows)",
  "note": "주문표(presetRowsFor)의 기준가 전용. 엔진 입력 data/backtest.json(수정종가)과 분리한다."
 },
 "accounts": {
  "us-direct": {
   "market": "XNYS",
   "currency": "USD",
   "date": "2026-12-28",
   "prices": {
    "XLK": 167.34,
    "XLY": 118.51,
    "XLI": 169.66,
    "XLF": 55.98,
    "XLV": 181.35,
    "XLP": 89.29,
    "XLU": 43.63,
    "SGOV": 100.37,
    "IEF": 90.72,
    "TLT": 79.67,
    "GLD": 329.02
   },
   "coreTickers": {
    "VOO": 679.22,
    "VTI": 363.99
   }
  },
  "us-isa": {
   "market": "XKRX",
   "currency": "KRW",
   "date": "2026-12-29",
   "prices": {
    "200030": 38855,
    "379800": 22225,
    "453630": 12630,
    "453640": 14605,
    "453650": 18260,
    "453660": 17000,
    "463640": 13555,
    "463680": 19390,
    "484790": 7910,
    "0048J0": 13220,
    "0091C0": 9350,
    "0064K0": 10060
   }
  },
  "kospi-isa": {
   "market": "XKRX",
   "currency": "KRW",
   "date": "2026-12-29",
   "prices": {
    "102970": 15820,
    "114260": 61520,
    "117680": 11440,
    "266390": 13895,
    "266410": 8705,
    "266420": 16485,
    "279530": 15890,
    "423160": 110675,
    "069500": 81115,
    "091160": 87950,
    "091180": 26150,
    "091170": 13970
   }
  }
 }
};
