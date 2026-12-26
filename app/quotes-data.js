/* 자동 생성 파일 — 고치지 마세요. 원본: data/quotes.json (node tools/build_quotes.mjs) */
window.MCQ = {
 "kind": "unadjusted-close-quotes",
 "schemaVersion": 1,
 "asOf": "2026-12-24",
 "builtAt": "2026-12-26T23:25:47.035Z",
 "source": {
  "name": "Yahoo Finance chart API v8 — 비수정 종가 (indicators.quote.close, 분할·배당 조정 전)",
  "rule": "확정 봉만: 한국 15:30·미국 16:00 현지 마감 + 15분 (tools/lib/backtest-guard.mjs confirmedRows)",
  "note": "주문표(presetRowsFor)의 기준가 전용. 엔진 입력 data/backtest.json(수정종가)과 분리한다."
 },
 "accounts": {
  "us-direct": {
   "market": "XNYS",
   "currency": "USD",
   "date": "2026-12-24",
   "prices": {
    "XLK": 167.56,
    "XLY": 119.01,
    "XLI": 169.66,
    "XLF": 56.1,
    "XLV": 181.48,
    "XLP": 89.01,
    "XLU": 43.69,
    "SGOV": 100.37,
    "IEF": 90.73,
    "TLT": 79.67,
    "GLD": 332.44
   },
   "coreTickers": {
    "VOO": 680.68,
    "VTI": 364.72
   }
  },
  "us-isa": {
   "market": "XKRX",
   "currency": "KRW",
   "date": "2026-12-24",
   "prices": {
    "200030": 38870,
    "379800": 22210,
    "453630": 12575,
    "453640": 14560,
    "453650": 18205,
    "453660": 17045,
    "463640": 13450,
    "463680": 19365,
    "484790": 7995,
    "0048J0": 13305,
    "0091C0": 9375,
    "0064K0": 10220
   }
  },
  "kospi-isa": {
   "market": "XKRX",
   "currency": "KRW",
   "date": "2026-12-24",
   "prices": {
    "102970": 15870,
    "114260": 61580,
    "117680": 11280,
    "266390": 14235,
    "266410": 8745,
    "266420": 15575,
    "279530": 16025,
    "423160": 110930,
    "069500": 81495,
    "091160": 89085,
    "091180": 26360,
    "091170": 13925
   }
  }
 }
};
