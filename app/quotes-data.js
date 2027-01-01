/* 자동 생성 파일 — 고치지 마세요. 원본: data/quotes.json (node tools/build_quotes.mjs) */
window.MCQ = {
 "kind": "unadjusted-close-quotes",
 "schemaVersion": 1,
 "asOf": "2026-12-31",
 "asOfByAccount": {
  "us-direct": "2026-12-31",
  "us-isa": "2026-12-30",
  "kospi-isa": "2026-12-30"
 },
 "failedAccounts": [
  {
   "account": "us-direct",
   "reason": "us-direct: 기준일이 뒤로 갔다 (2026-12-30 < 2026-12-31)",
   "keptDate": "2026-12-31"
  }
 ],
 "builtAt": "2027-01-01T02:33:48.455Z",
 "source": {
  "name": "Yahoo Finance chart API v8 — 비수정 종가 (indicators.quote.close, 분할·배당 조정 전)",
  "rule": "확정 봉만: 한국 15:30·미국 16:00 현지 마감 + 15분 (tools/lib/backtest-guard.mjs confirmedRows)",
  "note": "주문표(presetRowsFor)의 기준가 전용. 엔진 입력 data/backtest.json(수정종가)과 분리한다."
 },
 "accounts": {
  "us-direct": {
   "market": "XNYS",
   "currency": "USD",
   "date": "2026-12-31",
   "prices": {
    "XLK": 162.99,
    "XLY": 116.83,
    "XLI": 165.39,
    "XLF": 54.9,
    "XLV": 179.66,
    "XLP": 87.88,
    "XLU": 42.62,
    "SGOV": 100.46,
    "IEF": 89.62,
    "TLT": 77.79,
    "GLD": 326.88
   },
   "coreTickers": {
    "VOO": 665.01,
    "VTI": 356.39
   }
  },
  "us-isa": {
   "market": "XKRX",
   "currency": "KRW",
   "date": "2026-12-30",
   "prices": {
    "200030": 39010,
    "379800": 22220,
    "453630": 12640,
    "453640": 14675,
    "453650": 18320,
    "453660": 17100,
    "463640": 13495,
    "463680": 19225,
    "484790": 7915,
    "0048J0": 13240,
    "0091C0": 9345,
    "0064K0": 9960
   }
  },
  "kospi-isa": {
   "market": "XKRX",
   "currency": "KRW",
   "date": "2026-12-30",
   "prices": {
    "102970": 15665,
    "114260": 61595,
    "117680": 11685,
    "266390": 13870,
    "266410": 8825,
    "266420": 17200,
    "279530": 15910,
    "423160": 110720,
    "069500": 79720,
    "091160": 87275,
    "091180": 26040,
    "091170": 13765
   }
  }
 }
};
