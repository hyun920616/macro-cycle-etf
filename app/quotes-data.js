/* 자동 생성 파일 — 고치지 마세요. 원본: data/quotes.json (node tools/build_quotes.mjs) */
window.MCQ = {
 "kind": "unadjusted-close-quotes",
 "schemaVersion": 1,
 "asOf": "2026-12-28",
 "asOfByAccount": {
  "us-direct": "2026-12-28",
  "us-isa": "2026-12-28",
  "kospi-isa": "2026-12-28"
 },
 "builtAt": "2026-12-29T04:11:51.745Z",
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
   "date": "2026-12-28",
   "prices": {
    "200030": 38890,
    "379800": 22275,
    "453630": 12625,
    "453640": 14675,
    "453650": 18300,
    "453660": 17100,
    "463640": 13600,
    "463680": 19100,
    "484790": 7980,
    "0048J0": 13325,
    "0091C0": 9380,
    "0064K0": 10085
   }
  },
  "kospi-isa": {
   "market": "XKRX",
   "currency": "KRW",
   "date": "2026-12-28",
   "prices": {
    "102970": 15450,
    "114260": 61595,
    "117680": 11185,
    "266390": 13870,
    "266410": 8680,
    "266420": 15900,
    "279530": 15845,
    "423160": 110950,
    "069500": 79630,
    "091160": 86800,
    "091180": 25845,
    "091170": 13855
   }
  }
 }
};
