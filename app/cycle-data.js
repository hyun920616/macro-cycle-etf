/* 자동 생성 파일 — 고치지 마세요. 원본: data/cycle.json (node tools/build_cycle.mjs) */
window.MCC = {
 "meta": {
  "builtAt": "2026-12-16T23:24:07.224Z",
  "model": "15라운드 합의 — [경기흐름] × [물가] × [금리] 3축 (경기·물가로 국면, 금리·신용은 게이트) · 16~22라운드 수정 반영(물가 = 근원 CPI+PCE 동일 비중 · 기대인플레·금리 기대경로·실물 확인·소프트-하드 괴리 경보)",
  "params": {
   "zWindow": 120,
   "zMin": 60,
   "zClip": 3,
   "weightClip": 1,
   "tailInsurance": {
    "enabled": false,
    "nfciAbove": 1,
    "riskCutPp": 10,
    "source": "28R P2 백테스트(NFCI 단독 −10%p: 미국 직투 MDD −39.4→−37.3%, CAGR 9.08→9.03%)"
   },
   "growthWeights": {
    "cfnai": 0.6,
    "claims": 0.4
   },
   "growthThreshold": 0.15,
   "inflationThreshold": 0.3,
   "exportAnomalyPct": 40,
   "rateTightZ": 0.5,
   "alertRules": {
    "nfciStress": 1,
    "realRateTight": 1.5
   },
   "confirmMonths": 2,
   "pivotWindowMonths": 12,
   "bandRatio": 0.25,
   "bandMinPp": 2,
   "bandMaxPp": 5,
   "inflationWeights": {
    "coreCpi": 0.5,
    "corePce": 0.5
   },
   "inflationConflictFloor": 0.05,
   "expectationAlertPp": 2.5,
   "expectationTopPp": 2.6,
   "divergence": {
    "ismLevel": 52,
    "ismMinCount": 2,
    "cfnaiLevel": 0,
    "cfnaiSlow": -0.15,
    "payrollLevel": 0,
    "months": 2,
    "ismBreakdown": 50,
    "resolveCfnai": 0.15
   }
  },
  "independent": "기존 오늘의 판단(10지표 4축)·간이 전략 시뮬레이션과 계산을 섞지 않는 독립 카테고리입니다.",
  "vintage": "현재 개정된 FRED 자료로 관측월별 재계산했습니다 — 그때 발표됐던 빈티지(ALFRED)는 재현하지 않았습니다.",
  "sources": {
   "us": [
    {
     "name": "FRED CFNAIMA3",
     "desc": "시카고연은 전미활동지수 3개월 평균"
    },
    {
     "name": "FRED IC4WSA",
     "desc": "신규 실업수당 청구 4주 평균(주간→월평균)"
    },
    {
     "name": "FRED CPILFESL",
     "desc": "근원 소비자물가지수(식품·에너지 제외)"
    },
    {
     "name": "FRED PCEPILFE",
     "desc": "근원 개인소비지출 물가지수(식품·에너지 제외) — 근원 CPI와 동일 비중(22라운드 D)"
    },
    {
     "name": "FRED T5YIFR",
     "desc": "5년 후 5년 기대인플레이션(일별→월평균) — 2.5% 상향 이탈 경보(참고)"
    },
    {
     "name": "FRED DGS2",
     "desc": "미 국채 2년물 금리(일별→월평균) — DGS2−DFF 금리 기대경로(참고)"
    },
    {
     "name": "FRED INDPRO",
     "desc": "산업생산 지수 — 무투표 확인 카드(판정 미반영)"
    },
    {
     "name": "FRED RRSFS",
     "desc": "실질 소매판매 — 무투표 확인 카드(판정 미반영)"
    },
    {
     "name": "FRED DFII5",
     "desc": "5년 물가연동국채(TIPS) 실질금리"
    },
    {
     "name": "FRED DFF",
     "desc": "연방기금 실효금리"
    },
    {
     "name": "FRED NFCI",
     "desc": "시카고연은 전미금융여건지수(주간→월평균)"
    },
    {
     "name": "FRED T10Y3M",
     "desc": "10년-3개월 금리차(역전 후 재상승 게이트)"
    },
    {
     "name": "FRED DEXKOUS",
     "desc": "원/달러 환율(일별→월말 종가) — 29R v26 한국 G_kr 환율 축(무키)"
    }
   ],
   "kr": [
    {
     "name": "한국은행 ECOS 901Y067/I16E",
     "desc": "경기선행지수 순환변동치(2020=100)"
    },
    {
     "name": "한국은행 ECOS 901Y118/T002",
     "desc": "수출금액(천불) — 3개월 평균 전년동월비"
    },
    {
     "name": "통계청 KOSIS DT_1J22007",
     "desc": "농산물·석유류 제외 소비자물가지수(근원, 2020=100)"
    },
    {
     "name": "한국은행 ECOS 722Y001/0101000",
     "desc": "기준금리(연%)"
    },
    {
     "name": "한국은행 ECOS 817Y002/010200000",
     "desc": "국고채 3년(일별) — 29R D11 참고 스프레드 · v26 krCreditSpread 기준금리"
    },
    {
     "name": "한국은행 ECOS 817Y002/010300000",
     "desc": "회사채 3년 AA-(일별) — 29R v26 krCreditSpread(2006~ 백필)"
    }
   ]
  },
  "krSource": {
   "stats": [
    {
     "name": "한국은행 ECOS 901Y067/I16E",
     "desc": "경기선행지수 순환변동치(2020=100)"
    },
    {
     "name": "한국은행 ECOS 901Y118/T002",
     "desc": "수출금액(천불) — 3개월 평균 전년동월비"
    },
    {
     "name": "통계청 KOSIS DT_1J22007",
     "desc": "농산물·석유류 제외 소비자물가지수(근원, 2020=100)"
    },
    {
     "name": "한국은행 ECOS 722Y001/0101000",
     "desc": "기준금리(연%)"
    },
    {
     "name": "한국은행 ECOS 817Y002/010200000",
     "desc": "국고채 3년(일별) — 29R D11 참고 스프레드 · v26 krCreditSpread 기준금리"
    },
    {
     "name": "한국은행 ECOS 817Y002/010300000",
     "desc": "회사채 3년 AA-(일별) — 29R v26 krCreditSpread(2006~ 백필)"
    }
   ],
   "longRate": "FRED IRLTLT01KRM156N (국고채 10년)",
   "live": true
  },
  "lagNote": "월별 지표는 발표 시차가 있습니다(CFNAI 3~4주, 근원 CPI 약 2주, 근원 PCE 약 4주, ECOS·KOSIS 2~4주). 화면에는 국면을 정하는 G·I 와 게이트용 R·NFCI·T10Y3M 의 기준월을 각각 따로 표시합니다.",
  "limitations": [
   "앱의 10지표 4축 엔진과 별개인 축약 모델입니다. 확률이 아니라 규칙 기반 판정입니다.",
   "22라운드에서 더한 근원 PCE·기대인플레이션(T5YIFR)·2년물(DGS2)·산업생산·실소매는 검증을 통과하기 전까지 화면에서 참고 등급입니다. 판정 투표권은 근원 PCE(물가 축 절반)에만 있고, 나머지는 경보·확인용입니다.",
   "현재 개정된 FRED 자료로 관측월별 재계산했습니다 — 당시 발표 빈티지(ALFRED)는 재현하지 않았습니다.",
   "Z 점수는 현재값을 뺀 직전 120개월 창(최소 60개월) 기준이라 시계열 초반부는 판정하지 않습니다.",
   "발표 공백이 있는 달은 정확한 시차 값이 없으면 그 달 판정을 보류합니다(이웃 달 값으로 대신 채우지 않습니다).",
   "한국 3축은 참고 표시입니다. 한국 ISA 비중 조정(틸트)은 백테스트 검증 전까지 0%p 로 둡니다.",
   "한국 수출금액(ECOS 901Y118)은 2026년 들어 전년 대비 크게 뛰었습니다(계열 개편 가능성). 수출 YoY 가 ±40%를 넘는 달은 수출 가중을 0으로 두고 선행지수 단독으로 계산하며, 화면에 수출 축 제외(이상치)를 표시합니다.",
   "NFCI·실질금리(R)는 경보입니다(권한 0) — 국면 판정·목표비중·주문에 쓰지 않고, 신규 확대 보류 연동은 백테스트 후 24라운드 합의 전까지 켜지 않습니다. 경보는 요약(alerts·alertHistory)과 행(row.alerts)에 남습니다.",
   "27라운드 — 한국 수출 원자료(ECOS 901Y118)는 금액(천불)만 있기에 물량·단가를 나눈 원지수는 아직 붙이지 않았습니다. 화면에는 수출금액 3개월 평균(원지수)과 내수 쪽 선행지수를 나란히 적고, 소매판매·서비스업 지수는 미연동으로 적습니다.",
   "27라운드 — NFCI 가 없는 달(한국은 구조적으로 없음)은 신용을 \"완화\"로 쓰지 않고 \"신용 미확인(데이터 미연동)\"으로 적습니다. NFCI 가 0 이면 \"중립\"입니다.",
   "투자 조언이 아닙니다. 실제 주문 전 호가·세금·환율을 확인하세요.",
   "29라운드 — v26 블록은 섀도우(병렬 기록)입니다. 1번 탭 실전 비중·주문은 legacy-excel 그대로이고, v26 승격은 30라운드 심사입니다.",
   "29라운드 — 회사채 3년 AA-·국고채 3년 백필은 ECOS 817Y002 일별입니다. 수집 방식(월평균/월말)은 v26.inputs.krRates 에 적습니다(sample 키는 호출당 10건 제한으로 월말값)."
  ],
  "seasonRule": "40R B-1 ⑤⑥ — 확정은 유효·강한 신호 2개월 연속만(약함·CPI/PCE 충돌·결측은 확정 유지·연속 초기화), 한국 선행 단독(수출 축 제외)은 제한적 참고로 강등해 신규 확정 보류. 원천 재수집 없이 저장된 입력에 같은 규칙을 다시 적용했다.",
  "reconfirmedAt": "2026-12-17T03:57:08.948Z"
 },
 "us": {
  "months": [
   "1980-01",
   "1980-02",
   "1980-03",
   "1980-04",
   "1980-05",
   "1980-06",
   "1980-07",
   "1980-08",
   "1980-09",
   "1980-10",
   "1980-11",
   "1980-12",
   "1981-01",
   "1981-02",
   "1981-03",
   "1981-04",
   "1981-05",
   "1981-06",
   "1981-07",
   "1981-08",
   "1981-09",
   "1981-10",
   "1981-11",
   "1981-12",
   "1982-01",
   "1982-02",
   "1982-03",
   "1982-04",
   "1982-05",
   "1982-06",
   "1982-07",
   "1982-08",
   "1982-09",
   "1982-10",
   "1982-11",
   "1982-12",
   "1983-01",
   "1983-02",
   "1983-03",
   "1983-04",
   "1983-05",
   "1983-06",
   "1983-07",
   "1983-08",
   "1983-09",
   "1983-10",
   "1983-11",
   "1983-12",
   "1984-01",
   "1984-02",
   "1984-03",
   "1984-04",
   "1984-05",
   "1984-06",
   "1984-07",
   "1984-08",
   "1984-09",
   "1984-10",
   "1984-11",
   "1984-12",
   "1985-01",
   "1985-02",
   "1985-03",
   "1985-04",
   "1985-05",
   "1985-06",
   "1985-07",
   "1985-08",
   "1985-09",
   "1985-10",
   "1985-11",
   "1985-12",
   "1986-01",
   "1986-02",
   "1986-03",
   "1986-04",
   "1986-05",
   "1986-06",
   "1986-07",
   "1986-08",
   "1986-09",
   "1986-10",
   "1986-11",
   "1986-12",
   "1987-01",
   "1987-02",
   "1987-03",
   "1987-04",
   "1987-05",
   "1987-06",
   "1987-07",
   "1987-08",
   "1987-09",
   "1987-10",
   "1987-11",
   "1987-12",
   "1988-01",
   "1988-02",
   "1988-03",
   "1988-04",
   "1988-05",
   "1988-06",
   "1988-07",
   "1988-08",
   "1988-09",
   "1988-10",
   "1988-11",
   "1988-12",
   "1989-01",
   "1989-02",
   "1989-03",
   "1989-04",
   "1989-05",
   "1989-06",
   "1989-07",
   "1989-08",
   "1989-09",
   "1989-10",
   "1989-11",
   "1989-12",
   "1990-01",
   "1990-02",
   "1990-03",
   "1990-04",
   "1990-05",
   "1990-06",
   "1990-07",
   "1990-08",
   "1990-09",
   "1990-10",
   "1990-11",
   "1990-12",
   "1991-01",
   "1991-02",
   "1991-03",
   "1991-04",
   "1991-05",
   "1991-06",
   "1991-07",
   "1991-08",
   "1991-09",
   "1991-10",
   "1991-11",
   "1991-12",
   "1992-01",
   "1992-02",
   "1992-03",
   "1992-04",
   "1992-05",
   "1992-06",
   "1992-07",
   "1992-08",
   "1992-09",
   "1992-10",
   "1992-11",
   "1992-12",
   "1993-01",
   "1993-02",
   "1993-03",
   "1993-04",
   "1993-05",
   "1993-06",
   "1993-07",
   "1993-08",
   "1993-09",
   "1993-10",
   "1993-11",
   "1993-12",
   "1994-01",
   "1994-02",
   "1994-03",
   "1994-04",
   "1994-05",
   "1994-06",
   "1994-07",
   "1994-08",
   "1994-09",
   "1994-10",
   "1994-11",
   "1994-12",
   "1995-01",
   "1995-02",
   "1995-03",
   "1995-04",
   "1995-05",
   "1995-06",
   "1995-07",
   "1995-08",
   "1995-09",
   "1995-10",
   "1995-11",
   "1995-12",
   "1996-01",
   "1996-02",
   "1996-03",
   "1996-04",
   "1996-05",
   "1996-06",
   "1996-07",
   "1996-08",
   "1996-09",
   "1996-10",
   "1996-11",
   "1996-12",
   "1997-01",
   "1997-02",
   "1997-03",
   "1997-04",
   "1997-05",
   "1997-06",
   "1997-07",
   "1997-08",
   "1997-09",
   "1997-10",
   "1997-11",
   "1997-12",
   "1998-01",
   "1998-02",
   "1998-03",
   "1998-04",
   "1998-05",
   "1998-06",
   "1998-07",
   "1998-08",
   "1998-09",
   "1998-10",
   "1998-11",
   "1998-12",
   "1999-01",
   "1999-02",
   "1999-03",
   "1999-04",
   "1999-05",
   "1999-06",
   "1999-07",
   "1999-08",
   "1999-09",
   "1999-10",
   "1999-11",
   "1999-12",
   "2000-01",
   "2000-02",
   "2000-03",
   "2000-04",
   "2000-05",
   "2000-06",
   "2000-07",
   "2000-08",
   "2000-09",
   "2000-10",
   "2000-11",
   "2000-12",
   "2001-01",
   "2001-02",
   "2001-03",
   "2001-04",
   "2001-05",
   "2001-06",
   "2001-07",
   "2001-08",
   "2001-09",
   "2001-10",
   "2001-11",
   "2001-12",
   "2002-01",
   "2002-02",
   "2002-03",
   "2002-04",
   "2002-05",
   "2002-06",
   "2002-07",
   "2002-08",
   "2002-09",
   "2002-10",
   "2002-11",
   "2002-12",
   "2003-01",
   "2003-02",
   "2003-03",
   "2003-04",
   "2003-05",
   "2003-06",
   "2003-07",
   "2003-08",
   "2003-09",
   "2003-10",
   "2003-11",
   "2003-12",
   "2004-01",
   "2004-02",
   "2004-03",
   "2004-04",
   "2004-05",
   "2004-06",
   "2004-07",
   "2004-08",
   "2004-09",
   "2004-10",
   "2004-11",
   "2004-12",
   "2005-01",
   "2005-02",
   "2005-03",
   "2005-04",
   "2005-05",
   "2005-06",
   "2005-07",
   "2005-08",
   "2005-09",
   "2005-10",
   "2005-11",
   "2005-12",
   "2006-01",
   "2006-02",
   "2006-03",
   "2006-04",
   "2006-05",
   "2006-06",
   "2006-07",
   "2006-08",
   "2006-09",
   "2006-10",
   "2006-11",
   "2006-12",
   "2007-01",
   "2007-02",
   "2007-03",
   "2007-04",
   "2007-05",
   "2007-06",
   "2007-07",
   "2007-08",
   "2007-09",
   "2007-10",
   "2007-11",
   "2007-12",
   "2008-01",
   "2008-02",
   "2008-03",
   "2008-04",
   "2008-05",
   "2008-06",
   "2008-07",
   "2008-08",
   "2008-09",
   "2008-10",
   "2008-11",
   "2008-12",
   "2009-01",
   "2009-02",
   "2009-03",
   "2009-04",
   "2009-05",
   "2009-06",
   "2009-07",
   "2009-08",
   "2009-09",
   "2009-10",
   "2009-11",
   "2009-12",
   "2010-01",
   "2010-02",
   "2010-03",
   "2010-04",
   "2010-05",
   "2010-06",
   "2010-07",
   "2010-08",
   "2010-09",
   "2010-10",
   "2010-11",
   "2010-12",
   "2011-01",
   "2011-02",
   "2011-03",
   "2011-04",
   "2011-05",
   "2011-06",
   "2011-07",
   "2011-08",
   "2011-09",
   "2011-10",
   "2011-11",
   "2011-12",
   "2012-01",
   "2012-02",
   "2012-03",
   "2012-04",
   "2012-05",
   "2012-06",
   "2012-07",
   "2012-08",
   "2012-09",
   "2012-10",
   "2012-11",
   "2012-12",
   "2013-01",
   "2013-02",
   "2013-03",
   "2013-04",
   "2013-05",
   "2013-06",
   "2013-07",
   "2013-08",
   "2013-09",
   "2013-10",
   "2013-11",
   "2013-12",
   "2014-01",
   "2014-02",
   "2014-03",
   "2014-04",
   "2014-05",
   "2014-06",
   "2014-07",
   "2014-08",
   "2014-09",
   "2014-10",
   "2014-11",
   "2014-12",
   "2015-01",
   "2015-02",
   "2015-03",
   "2015-04",
   "2015-05",
   "2015-06",
   "2015-07",
   "2015-08",
   "2015-09",
   "2015-10",
   "2015-11",
   "2015-12",
   "2016-01",
   "2016-02",
   "2016-03",
   "2016-04",
   "2016-05",
   "2016-06",
   "2016-07",
   "2016-08",
   "2016-09",
   "2016-10",
   "2016-11",
   "2016-12",
   "2017-01",
   "2017-02",
   "2017-03",
   "2017-04",
   "2017-05",
   "2017-06",
   "2017-07",
   "2017-08",
   "2017-09",
   "2017-10",
   "2017-11",
   "2017-12",
   "2018-01",
   "2018-02",
   "2018-03",
   "2018-04",
   "2018-05",
   "2018-06",
   "2018-07",
   "2018-08",
   "2018-09",
   "2018-10",
   "2018-11",
   "2018-12",
   "2019-01",
   "2019-02",
   "2019-03",
   "2019-04",
   "2019-05",
   "2019-06",
   "2019-07",
   "2019-08",
   "2019-09",
   "2019-10",
   "2019-11",
   "2019-12",
   "2020-01",
   "2020-02",
   "2020-03",
   "2020-04",
   "2020-05",
   "2020-06",
   "2020-07",
   "2020-08",
   "2020-09",
   "2020-10",
   "2020-11",
   "2020-12",
   "2021-01",
   "2021-02",
   "2021-03",
   "2021-04",
   "2021-05",
   "2021-06",
   "2021-07",
   "2021-08",
   "2021-09",
   "2021-10",
   "2021-11",
   "2021-12",
   "2022-01",
   "2022-02",
   "2022-03",
   "2022-04",
   "2022-05",
   "2022-06",
   "2022-07",
   "2022-08",
   "2022-09",
   "2022-10",
   "2022-11",
   "2022-12",
   "2023-01",
   "2023-02",
   "2023-03",
   "2023-04",
   "2023-05",
   "2023-06",
   "2023-07",
   "2023-08",
   "2023-09",
   "2023-10",
   "2023-11",
   "2023-12",
   "2024-01",
   "2024-02",
   "2024-03",
   "2024-04",
   "2024-05",
   "2024-06",
   "2024-07",
   "2024-08",
   "2024-09",
   "2024-10",
   "2024-11",
   "2024-12",
   "2025-01",
   "2025-02",
   "2025-03",
   "2025-04",
   "2025-05",
   "2025-06",
   "2025-07",
   "2025-08",
   "2025-09",
   "2025-10",
   "2025-11",
   "2025-12",
   "2026-01",
   "2026-02",
   "2026-03",
   "2026-04",
   "2026-05",
   "2026-06",
   "2026-07",
   "2026-08",
   "2026-09",
   "2026-10"
  ],
  "current": {
   "asOf": "2026-10",
   "season": "spring",
   "quadrant": "autumn",
   "label": "가을",
   "en": "Late",
   "grade": "둔화",
   "icon": "🍂",
   "phase": "Late (둔화)",
   "color": "#c8552e",
   "status": "weak",
   "statusLabel": "확정 유보 — 신호 약함",
   "strength": "weak",
   "streak": 0,
   "boundary": "여름(Mid) ↔ 가을(Late) 경계",
   "g": 0.067,
   "dG": -0.053,
   "i": 0.85,
   "r": 1.653,
   "nfci": -0.471,
   "pivot": false,
   "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2025-11 이후 하강 방향 유지",
   "trigger": "경기 신호가 약합니다. G 가 +0.15 를 넘어 2개월 이어지면 '여름' 확정, G 가 −0.15 아래로 꺾이면 '가을'로 갑니다.",
   "cond": {
    "gUp": true,
    "gDown": false,
    "pAcc": true,
    "pDec": false,
    "tight": true,
    "pivot": false,
    "gSide": "down",
    "iSide": "up"
   },
   "parts": {
    "cfnai": -0.05,
    "cfnaiZ": 0.017,
    "claims": 197450,
    "claimsImp": 6.79,
    "claimsZ": 0.141,
    "coreCpi": 339.9,
    "pi3": 3.75,
    "pi6": 2.69,
    "pi3Pce": 3.63,
    "pi6Pce": 2.98,
    "iCpi": 1.059,
    "iPce": 0.641,
    "inflationSource": "cpi+pce",
    "corePce": 131.312,
    "coreYoy": null,
    "t5yifr": 2.3,
    "dgs2": 4.74,
    "dgs2Dff": 0.86,
    "dfii5": 2.53,
    "dfii5Z": 1.653,
    "dff": 3.88,
    "dff3": 0.25,
    "realPolicy": null,
    "t10y3m": 0.9,
    "trough": 0.16
   },
   "alerts": [
    {
     "code": "REAL_RATE_TIGHT",
     "level": "warn",
     "m": "2026-10",
     "value": 1.653
    }
   ],
   "tailInsurance": {
    "enabled": false,
    "nfciAbove": 1,
    "riskCutPp": 10
   },
   "weightClip": 1,
   "alertHistory": [
    {
     "code": "NFCI_STRESS",
     "months": 46,
     "first": "1980-01",
     "last": "2009-05"
    },
    {
     "code": "REAL_RATE_TIGHT",
     "months": 29,
     "first": "2008-10",
     "last": "2026-10"
    }
   ],
   "alertRules": {
    "nfciStress": 1,
    "realRateTight": 1.5
   },
   "inflationConflict": false,
   "inflation": {
    "m": "2026-10",
    "iCpi": 1.059,
    "iPce": 0.641,
    "conflict": false,
    "source": "cpi+pce",
    "weights": {
     "coreCpi": 0.5,
     "corePce": 0.5
    }
   },
   "expectation": {
    "m": "2026-10",
    "v": 2.3,
    "alert": false,
    "level": "ok",
    "threshold": 2.5
   },
   "ratePath": {
    "m": "2026-10",
    "dgs2": 4.74,
    "dff": 3.88,
    "diff": 0.86
   },
   "refMonths": {
    "cfnai": {
     "m": "2026-10",
     "gap": 0
    },
    "claims": {
     "m": "2026-10",
     "gap": 0
    },
    "coreCpi": {
     "m": "2026-10",
     "gap": 0
    },
    "corePce": {
     "m": "2026-10",
     "gap": 0
    },
    "t5yifr": {
     "m": "2026-10",
     "gap": 0
    },
    "dgs2": {
     "m": "2026-10",
     "gap": 0
    },
    "dfii5": {
     "m": "2026-10",
     "gap": 0
    },
    "dff": {
     "m": "2026-10",
     "gap": 0
    },
    "nfci": {
     "m": "2026-10",
     "gap": 0
    },
    "t10y3m": {
     "m": "2026-10",
     "gap": 0
    },
    "leading": null,
    "exports": null,
    "baseRate": null
   },
   "staleAxes": [],
   "sideSince": {
    "g": "2025-11",
    "i": "2026-10"
   },
   "gSide": "down",
   "iSide": "up",
   "exportAxisExcluded": false,
   "exportExcludedMonths": 0,
   "exportStreakWarn": false,
   "exportAppliedWeights": null,
   "creditState": "easy",
   "display": {
    "baseMonth": "2026-10",
    "confirmedSeason": "spring",
    "confirmedLabel": "봄",
    "confirmedTag": "확정 국면",
    "confirmedRule": "유효·강한 신호 2개월 연속",
    "confirmedSince": "2022-04",
    "monthsSinceConfirmed": 54,
    "candidateSeason": "autumn",
    "candidateLabel": "가을",
    "candidateTag": "이번 달 후보",
    "candidateIsConfirmed": false,
    "confirmMonthsRemaining": 0,
    "confirmedIsOfficialRecession": false,
    "similarity": {
     "spring": 11,
     "summer": 41.6,
     "autumn": 37.5,
     "winter": 9.9
    },
    "similarityLabel": "유사도",
    "similarityIsProbability": false,
    "similarityNote": "유사도 = 4계절 중심까지의 거리를 정규화한 2축 상대 가중치(발생 확률 아님, 합 100%).",
    "officialRecessionJudgment": false,
    "scopeNote": "이 4계절은 경기(G)와 물가(I) 위치에 붙인 이름이며 공식 경기침체(NBER) 판정이 아닙니다. 겨울은 경기 둔화 + 물가 안정 구간이고, 확정 국면과 이번 달 후보를 따로 표시합니다.",
    "limitedReference": false
   },
   "limitedReference": false,
   "confirmable": false,
   "market": "미국"
  },
  "phase": {
   "angleDeg": 4.5,
   "x": 0.824,
   "y": 0.4745,
   "ix": 0.85,
   "gy": 0.067
  },
  "rows": [
   {
    "m": "2021-11",
    "g": 0.648,
    "dG": 0.317,
    "i": 0.277,
    "r": -1.939,
    "nfci": -0.576,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2021-11",
      "gap": 0
     },
     "claims": {
      "m": "2021-11",
      "gap": 0
     },
     "coreCpi": {
      "m": "2021-11",
      "gap": 0
     },
     "dfii5": {
      "m": "2021-11",
      "gap": 0
     },
     "dff": {
      "m": "2021-11",
      "gap": 0
     },
     "nfci": {
      "m": "2021-11",
      "gap": 0
     },
     "t10y3m": {
      "m": "2021-11",
      "gap": 0
     },
     "corePce": {
      "m": "2021-11",
      "gap": 0
     },
     "t5yifr": {
      "m": "2021-11",
      "gap": 0
     },
     "dgs2": {
      "m": "2021-11",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2021-11",
     "i": "2021-11"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "spring",
    "status": "weak",
    "candidate": "summer",
    "streak": 0,
    "inflationConflict": true,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 확장 + 물가 재가속 + 신용 여건 완화 · 근원 CPI와 근원 PCE의 3M−6M 방향이 달라 확정을 유보합니다",
    "parts": {
     "cfnai": 0.49,
     "cfnaiZ": 0.503,
     "claims": 252063,
     "claimsImp": 38.01,
     "claimsZ": 0.866,
     "coreCpi": 283.406,
     "pi3": 6.47,
     "pi6": 5.85,
     "pi3Pce": 4.96,
     "pi6Pce": 5.03,
     "iCpi": 0.624,
     "iPce": -0.07,
     "inflationSource": "cpi+pce",
     "corePce": 110.671,
     "coreYoy": 4.97,
     "t5yifr": 2.25,
     "dgs2": 0.51,
     "dgs2Dff": 0.43,
     "dfii5": -1.78,
     "dfii5Z": -1.939,
     "dff": 0.08,
     "dff3": -0.01,
     "realPolicy": -4.89,
     "t10y3m": 1.51,
     "trough": 0.85
    }
   },
   {
    "m": "2021-12",
    "g": 0.778,
    "dG": 0.13,
    "i": 1.953,
    "r": -1.567,
    "nfci": -0.545,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2021-12",
      "gap": 0
     },
     "claims": {
      "m": "2021-12",
      "gap": 0
     },
     "coreCpi": {
      "m": "2021-12",
      "gap": 0
     },
     "dfii5": {
      "m": "2021-12",
      "gap": 0
     },
     "dff": {
      "m": "2021-12",
      "gap": 0
     },
     "nfci": {
      "m": "2021-12",
      "gap": 0
     },
     "t10y3m": {
      "m": "2021-12",
      "gap": 0
     },
     "corePce": {
      "m": "2021-12",
      "gap": 0
     },
     "t5yifr": {
      "m": "2021-12",
      "gap": 0
     },
     "dgs2": {
      "m": "2021-12",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2021-12",
     "i": "2021-12"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "spring",
    "status": "pending",
    "candidate": "summer",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 확장 + 물가 재가속 + 신용 여건 완화",
    "parts": {
     "cfnai": 0.59,
     "cfnaiZ": 0.589,
     "claims": 219563,
     "claimsImp": 46.93,
     "claimsZ": 1.061,
     "coreCpi": 285.18,
     "pi3": 8.07,
     "pi6": 5.5,
     "pi3Pce": 6.48,
     "pi6Pce": 5.15,
     "iCpi": 2.577,
     "iPce": 1.328,
     "inflationSource": "cpi+pce",
     "corePce": 111.28,
     "coreYoy": 5.49,
     "t5yifr": 2.17,
     "dgs2": 0.68,
     "dgs2Dff": 0.6,
     "dfii5": -1.52,
     "dfii5Z": -1.567,
     "dff": 0.08,
     "dff3": 0,
     "realPolicy": -5.41,
     "t10y3m": 1.41,
     "trough": 1
    }
   },
   {
    "m": "2022-01",
    "g": 0.435,
    "dG": -0.343,
    "i": 1.275,
    "r": -1.21,
    "nfci": -0.555,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2022-01",
      "gap": 0
     },
     "claims": {
      "m": "2022-01",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-01",
      "gap": 0
     },
     "dfii5": {
      "m": "2022-01",
      "gap": 0
     },
     "dff": {
      "m": "2022-01",
      "gap": 0
     },
     "nfci": {
      "m": "2022-01",
      "gap": 0
     },
     "t10y3m": {
      "m": "2022-01",
      "gap": 0
     },
     "corePce": {
      "m": "2022-01",
      "gap": 0
     },
     "t5yifr": {
      "m": "2022-01",
      "gap": 0
     },
     "dgs2": {
      "m": "2022-01",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-01",
     "i": "2022-01"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "summer",
    "status": "confirmed",
    "candidate": "summer",
    "streak": 2,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 확장 + 물가 재가속 + 신용 여건 완화",
    "parts": {
     "cfnai": 0.27,
     "cfnaiZ": 0.291,
     "claims": 233650,
     "claimsImp": 29.54,
     "claimsZ": 0.652,
     "coreCpi": 286.757,
     "pi3": 7.43,
     "pi6": 5.9,
     "pi3Pce": 6.33,
     "pi6Pce": 5.3,
     "iCpi": 1.52,
     "iPce": 1.03,
     "inflationSource": "cpi+pce",
     "corePce": 111.822,
     "coreYoy": 6.05,
     "t5yifr": 2.1,
     "dgs2": 0.98,
     "dgs2Dff": 0.9,
     "dfii5": -1.26,
     "dfii5Z": -1.21,
     "dff": 0.08,
     "dff3": 0,
     "realPolicy": -5.97,
     "t10y3m": 1.62,
     "trough": 1.22
    }
   },
   {
    "m": "2022-02",
    "g": 0.213,
    "dG": -0.222,
    "i": 0.469,
    "r": -0.947,
    "nfci": -0.482,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2022-02",
      "gap": 0
     },
     "claims": {
      "m": "2022-02",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-02",
      "gap": 0
     },
     "dfii5": {
      "m": "2022-02",
      "gap": 0
     },
     "dff": {
      "m": "2022-02",
      "gap": 0
     },
     "nfci": {
      "m": "2022-02",
      "gap": 0
     },
     "t10y3m": {
      "m": "2022-02",
      "gap": 0
     },
     "corePce": {
      "m": "2022-02",
      "gap": 0
     },
     "t5yifr": {
      "m": "2022-02",
      "gap": 0
     },
     "dgs2": {
      "m": "2022-02",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-02",
     "i": "2022-02"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "summer",
    "status": "confirmed",
    "candidate": "summer",
    "streak": 3,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 확장 + 물가 재가속 + 신용 여건 완화",
    "parts": {
     "cfnai": 0.18,
     "cfnaiZ": 0.208,
     "claims": 226063,
     "claimsImp": 10.89,
     "claimsZ": 0.22,
     "coreCpi": 288.273,
     "pi3": 7.05,
     "pi6": 6.76,
     "pi3Pce": 6.25,
     "pi6Pce": 5.6,
     "iCpi": 0.288,
     "iPce": 0.649,
     "inflationSource": "cpi+pce",
     "corePce": 112.362,
     "coreYoy": 6.46,
     "t5yifr": 2.05,
     "dgs2": 1.44,
     "dgs2Dff": 1.36,
     "dfii5": -1.06,
     "dfii5Z": -0.947,
     "dff": 0.08,
     "dff3": 0,
     "realPolicy": -6.38,
     "t10y3m": 1.62,
     "trough": 1.23
    }
   },
   {
    "m": "2022-03",
    "g": 0.167,
    "dG": -0.046,
    "i": -0.845,
    "r": -1.259,
    "nfci": -0.389,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2022-03",
      "gap": 0
     },
     "claims": {
      "m": "2022-03",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-03",
      "gap": 0
     },
     "dfii5": {
      "m": "2022-03",
      "gap": 0
     },
     "dff": {
      "m": "2022-03",
      "gap": 0
     },
     "nfci": {
      "m": "2022-03",
      "gap": 0
     },
     "t10y3m": {
      "m": "2022-03",
      "gap": 0
     },
     "corePce": {
      "m": "2022-03",
      "gap": 0
     },
     "t5yifr": {
      "m": "2022-03",
      "gap": 0
     },
     "dgs2": {
      "m": "2022-03",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-03",
     "i": "2022-03"
    },
    "gSide": "up",
    "iSide": "down",
    "rawSeason": "spring",
    "season": "summer",
    "status": "pending",
    "candidate": "spring",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 확장 + 물가 재가속 아님",
    "parts": {
     "cfnai": 0.26,
     "cfnaiZ": 0.281,
     "claims": 217063,
     "claimsImp": 1.15,
     "claimsZ": -0.003,
     "coreCpi": 289.056,
     "pi3": 5.55,
     "pi6": 6.8,
     "pi3Pce": 5.6,
     "pi6Pce": 6.04,
     "iCpi": -1.255,
     "iPce": -0.436,
     "inflationSource": "cpi+pce",
     "corePce": 112.807,
     "coreYoy": 6.48,
     "t5yifr": 2.28,
     "dgs2": 1.91,
     "dgs2Dff": 1.71,
     "dfii5": -1.3,
     "dfii5Z": -1.259,
     "dff": 0.2,
     "dff3": 0.12,
     "realPolicy": -6.28,
     "t10y3m": 1.68,
     "trough": 1.23
    }
   },
   {
    "m": "2022-04",
    "g": 0.248,
    "dG": 0.081,
    "i": -0.864,
    "r": -0.278,
    "nfci": -0.357,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2022-04",
      "gap": 0
     },
     "claims": {
      "m": "2022-04",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-04",
      "gap": 0
     },
     "dfii5": {
      "m": "2022-04",
      "gap": 0
     },
     "dff": {
      "m": "2022-04",
      "gap": 0
     },
     "nfci": {
      "m": "2022-04",
      "gap": 0
     },
     "t10y3m": {
      "m": "2022-04",
      "gap": 0
     },
     "corePce": {
      "m": "2022-04",
      "gap": 0
     },
     "t5yifr": {
      "m": "2022-04",
      "gap": 0
     },
     "dgs2": {
      "m": "2022-04",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-04",
     "i": "2022-04"
    },
    "gSide": "up",
    "iSide": "down",
    "rawSeason": "spring",
    "season": "spring",
    "status": "confirmed",
    "candidate": "spring",
    "streak": 2,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 확장 + 물가 재가속 아님",
    "parts": {
     "cfnai": 0.27,
     "cfnaiZ": 0.288,
     "claims": 212550,
     "claimsImp": 9.46,
     "claimsZ": 0.187,
     "coreCpi": 290.514,
     "pi3": 5.34,
     "pi6": 6.38,
     "pi3Pce": 4.94,
     "pi6Pce": 5.63,
     "iCpi": -1.035,
     "iPce": -0.693,
     "inflationSource": "cpi+pce",
     "corePce": 113.178,
     "coreYoy": 6.16,
     "t5yifr": 2.45,
     "dgs2": 2.54,
     "dgs2Dff": 2.21,
     "dfii5": -0.54,
     "dfii5Z": -0.278,
     "dff": 0.33,
     "dff3": 0.25,
     "realPolicy": -5.83,
     "t10y3m": 1.98,
     "trough": 1.23
    }
   },
   {
    "m": "2022-05",
    "g": 0.074,
    "dG": -0.174,
    "i": -0.887,
    "r": 0.209,
    "nfci": -0.29,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2022-05",
      "gap": 0
     },
     "claims": {
      "m": "2022-05",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-05",
      "gap": 0
     },
     "dfii5": {
      "m": "2022-05",
      "gap": 0
     },
     "dff": {
      "m": "2022-05",
      "gap": 0
     },
     "nfci": {
      "m": "2022-05",
      "gap": 0
     },
     "t10y3m": {
      "m": "2022-05",
      "gap": 0
     },
     "corePce": {
      "m": "2022-05",
      "gap": 0
     },
     "t5yifr": {
      "m": "2022-05",
      "gap": 0
     },
     "dgs2": {
      "m": "2022-05",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-04",
     "i": "2022-05"
    },
    "gSide": "up",
    "iSide": "down",
    "rawSeason": "spring",
    "season": "spring",
    "status": "weak",
    "candidate": "spring",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 확장 + 물가 재가속 아님",
    "parts": {
     "cfnai": 0.01,
     "cfnaiZ": 0.047,
     "claims": 212125,
     "claimsImp": 6.36,
     "claimsZ": 0.115,
     "coreCpi": 292.063,
     "pi3": 5.36,
     "pi6": 6.2,
     "pi3Pce": 4.37,
     "pi6Pce": 5.31,
     "iCpi": -0.839,
     "iPce": -0.936,
     "inflationSource": "cpi+pce",
     "corePce": 113.571,
     "coreYoy": 6.03,
     "t5yifr": 2.35,
     "dgs2": 2.62,
     "dgs2Dff": 1.85,
     "dfii5": -0.15,
     "dfii5Z": 0.209,
     "dff": 0.77,
     "dff3": 0.69,
     "realPolicy": -5.26,
     "t10y3m": 1.91,
     "trough": 1.23
    }
   },
   {
    "m": "2022-06",
    "g": -0.084,
    "dG": -0.158,
    "i": 0.312,
    "r": 0.777,
    "nfci": -0.201,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2022-06",
      "gap": 0
     },
     "claims": {
      "m": "2022-06",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-06",
      "gap": 0
     },
     "dfii5": {
      "m": "2022-06",
      "gap": 0
     },
     "dff": {
      "m": "2022-06",
      "gap": 0
     },
     "nfci": {
      "m": "2022-06",
      "gap": 0
     },
     "t10y3m": {
      "m": "2022-06",
      "gap": 0
     },
     "corePce": {
      "m": "2022-06",
      "gap": 0
     },
     "t5yifr": {
      "m": "2022-06",
      "gap": 0
     },
     "dgs2": {
      "m": "2022-06",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-04",
     "i": "2022-06"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "spring",
    "status": "weak",
    "candidate": "summer",
    "streak": 0,
    "inflationConflict": true,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 확장 + 물가 재가속 + 신용 여건 완화 · 근원 CPI와 근원 PCE의 3M−6M 방향이 달라 확정을 유보합니다",
    "parts": {
     "cfnai": -0.22,
     "cfnaiZ": -0.164,
     "claims": 210563,
     "claimsImp": 3.04,
     "claimsZ": 0.038,
     "coreCpi": 294.05,
     "pi3": 7.09,
     "pi6": 6.32,
     "pi3Pce": 5.3,
     "pi6Pce": 5.45,
     "iCpi": 0.775,
     "iPce": -0.151,
     "inflationSource": "cpi+pce",
     "corePce": 114.273,
     "coreYoy": 5.91,
     "t5yifr": 2.34,
     "dgs2": 3,
     "dgs2Dff": 1.79,
     "dfii5": 0.3,
     "dfii5Z": 0.777,
     "dff": 1.2,
     "dff3": 1,
     "realPolicy": -4.7,
     "t10y3m": 1.6,
     "trough": 1.23
    }
   },
   {
    "m": "2022-07",
    "g": -0.088,
    "dG": -0.004,
    "i": 0.376,
    "r": 0.871,
    "nfci": -0.187,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2022-07",
      "gap": 0
     },
     "claims": {
      "m": "2022-07",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-07",
      "gap": 0
     },
     "dfii5": {
      "m": "2022-07",
      "gap": 0
     },
     "dff": {
      "m": "2022-07",
      "gap": 0
     },
     "nfci": {
      "m": "2022-07",
      "gap": 0
     },
     "t10y3m": {
      "m": "2022-07",
      "gap": 0
     },
     "corePce": {
      "m": "2022-07",
      "gap": 0
     },
     "t5yifr": {
      "m": "2022-07",
      "gap": 0
     },
     "dgs2": {
      "m": "2022-07",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-04",
     "i": "2022-07"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "spring",
    "status": "weak",
    "candidate": "summer",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 확장 + 물가 재가속 + 신용 여건 완화",
    "parts": {
     "cfnai": -0.16,
     "cfnaiZ": -0.109,
     "claims": 214850,
     "claimsImp": -1.08,
     "claimsZ": -0.057,
     "coreCpi": 295.088,
     "pi3": 6.45,
     "pi6": 5.89,
     "pi3Pce": 5.33,
     "pi6Pce": 5.14,
     "iCpi": 0.553,
     "iPce": 0.198,
     "inflationSource": "cpi+pce",
     "corePce": 114.658,
     "coreYoy": 5.9,
     "t5yifr": 2.14,
     "dgs2": 3.04,
     "dgs2Dff": 1.36,
     "dfii5": 0.38,
     "dfii5Z": 0.871,
     "dff": 1.68,
     "dff3": 1.35,
     "realPolicy": -4.22,
     "t10y3m": 0.6,
     "trough": 0.6
    }
   },
   {
    "m": "2022-08",
    "g": -0.031,
    "dG": 0.057,
    "i": 0.645,
    "r": 0.809,
    "nfci": -0.233,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2022-08",
      "gap": 0
     },
     "claims": {
      "m": "2022-08",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-08",
      "gap": 0
     },
     "dfii5": {
      "m": "2022-08",
      "gap": 0
     },
     "dff": {
      "m": "2022-08",
      "gap": 0
     },
     "nfci": {
      "m": "2022-08",
      "gap": 0
     },
     "t10y3m": {
      "m": "2022-08",
      "gap": 0
     },
     "corePce": {
      "m": "2022-08",
      "gap": 0
     },
     "t5yifr": {
      "m": "2022-08",
      "gap": 0
     },
     "dgs2": {
      "m": "2022-08",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-04",
     "i": "2022-08"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "spring",
    "status": "weak",
    "candidate": "summer",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 확장 + 물가 재가속 + 신용 여건 완화",
    "parts": {
     "cfnai": -0.01,
     "cfnaiZ": 0.028,
     "claims": 220375,
     "claimsImp": -3.82,
     "claimsZ": -0.12,
     "coreCpi": 296.535,
     "pi3": 6.27,
     "pi6": 5.81,
     "pi3Pce": 6.04,
     "pi6Pce": 5.2,
     "iCpi": 0.453,
     "iPce": 0.836,
     "inflationSource": "cpi+pce",
     "corePce": 115.248,
     "coreYoy": 6.29,
     "t5yifr": 2.33,
     "dgs2": 3.25,
     "dgs2Dff": 0.92,
     "dfii5": 0.34,
     "dfii5Z": 0.809,
     "dff": 2.33,
     "dff3": 1.56,
     "realPolicy": -3.96,
     "t10y3m": 0.18,
     "trough": 0.18
    }
   },
   {
    "m": "2022-09",
    "g": 0.079,
    "dG": 0.11,
    "i": -0.35,
    "r": 1.963,
    "nfci": -0.153,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2022-09",
      "value": 1.963
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2022-09",
      "gap": 0
     },
     "claims": {
      "m": "2022-09",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-09",
      "gap": 0
     },
     "dfii5": {
      "m": "2022-09",
      "gap": 0
     },
     "dff": {
      "m": "2022-09",
      "gap": 0
     },
     "nfci": {
      "m": "2022-09",
      "gap": 0
     },
     "t10y3m": {
      "m": "2022-09",
      "gap": 0
     },
     "corePce": {
      "m": "2022-09",
      "gap": 0
     },
     "t5yifr": {
      "m": "2022-09",
      "gap": 0
     },
     "dgs2": {
      "m": "2022-09",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-04",
     "i": "2022-09"
    },
    "gSide": "up",
    "iSide": "down",
    "rawSeason": "spring",
    "season": "spring",
    "status": "weak",
    "candidate": "spring",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 확장 + 물가 재가속 아님",
    "parts": {
     "cfnai": 0.08,
     "cfnaiZ": 0.107,
     "claims": 204438,
     "claimsImp": 2.95,
     "claimsZ": 0.036,
     "coreCpi": 298.226,
     "pi3": 5.8,
     "pi6": 6.45,
     "pi3Pce": 5.19,
     "pi6Pce": 5.24,
     "iCpi": -0.643,
     "iPce": -0.056,
     "inflationSource": "cpi+pce",
     "corePce": 115.727,
     "coreYoy": 6.62,
     "t5yifr": 2.31,
     "dgs2": 3.86,
     "dgs2Dff": 1.3,
     "dfii5": 1.25,
     "dfii5Z": 1.963,
     "dff": 2.55,
     "dff3": 1.35,
     "realPolicy": -4.07,
     "t10y3m": 0.3,
     "trough": 0.18
    }
   },
   {
    "m": "2022-10",
    "g": 0.085,
    "dG": 0.006,
    "i": -0.092,
    "r": 2.517,
    "nfci": -0.109,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2022-10",
      "value": 2.517
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2022-10",
      "gap": 0
     },
     "claims": {
      "m": "2022-10",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-10",
      "gap": 0
     },
     "dfii5": {
      "m": "2022-10",
      "gap": 0
     },
     "dff": {
      "m": "2022-10",
      "gap": 0
     },
     "nfci": {
      "m": "2022-10",
      "gap": 0
     },
     "t10y3m": {
      "m": "2022-10",
      "gap": 0
     },
     "corePce": {
      "m": "2022-10",
      "gap": 0
     },
     "t5yifr": {
      "m": "2022-10",
      "gap": 0
     },
     "dgs2": {
      "m": "2022-10",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-04",
     "i": "2022-09"
    },
    "gSide": "up",
    "iSide": "down",
    "rawSeason": "spring",
    "season": "spring",
    "status": "weak",
    "candidate": "spring",
    "streak": 0,
    "inflationConflict": true,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 확장 + 물가 재가속 아님 · 근원 CPI와 근원 PCE의 3M−6M 방향이 달라 확정을 유보합니다",
    "parts": {
     "cfnai": 0.03,
     "cfnaiZ": 0.059,
     "claims": 200600,
     "claimsImp": 6.86,
     "claimsZ": 0.124,
     "coreCpi": 299.399,
     "pi3": 5.97,
     "pi6": 6.21,
     "pi3Pce": 5.44,
     "pi6Pce": 5.39,
     "iCpi": -0.237,
     "iPce": 0.052,
     "inflationSource": "cpi+pce",
     "corePce": 116.186,
     "coreYoy": 6.29,
     "t5yifr": 2.32,
     "dgs2": 4.38,
     "dgs2Dff": 1.3,
     "dfii5": 1.71,
     "dfii5Z": 2.517,
     "dff": 3.08,
     "dff3": 1.4,
     "realPolicy": -3.21,
     "t10y3m": 0.11,
     "trough": 0.11
    }
   },
   {
    "m": "2022-11",
    "g": -0.041,
    "dG": -0.126,
    "i": -0.649,
    "r": 2.322,
    "nfci": -0.163,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2022-11",
      "value": 2.322
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2022-11",
      "gap": 0
     },
     "claims": {
      "m": "2022-11",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-11",
      "gap": 0
     },
     "dfii5": {
      "m": "2022-11",
      "gap": 0
     },
     "dff": {
      "m": "2022-11",
      "gap": 0
     },
     "nfci": {
      "m": "2022-11",
      "gap": 0
     },
     "t10y3m": {
      "m": "2022-11",
      "gap": 0
     },
     "corePce": {
      "m": "2022-11",
      "gap": 0
     },
     "t5yifr": {
      "m": "2022-11",
      "gap": 0
     },
     "dgs2": {
      "m": "2022-11",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-04",
     "i": "2022-11"
    },
    "gSide": "up",
    "iSide": "down",
    "rawSeason": "spring",
    "season": "spring",
    "status": "weak",
    "candidate": "spring",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 확장 + 물가 재가속 아님",
    "parts": {
     "cfnai": -0.19,
     "cfnaiZ": -0.145,
     "claims": 206500,
     "claimsImp": 6.5,
     "claimsZ": 0.115,
     "coreCpi": 300.325,
     "pi3": 5.21,
     "pi6": 5.74,
     "pi3Pce": 4.49,
     "pi6Pce": 5.26,
     "iCpi": -0.526,
     "iPce": -0.772,
     "inflationSource": "cpi+pce",
     "corePce": 116.52,
     "coreYoy": 5.97,
     "t5yifr": 2.3,
     "dgs2": 4.5,
     "dgs2Dff": 0.72,
     "dfii5": 1.61,
     "dfii5Z": 2.322,
     "dff": 3.78,
     "dff3": 1.45,
     "realPolicy": -2.19,
     "t10y3m": -0.43,
     "trough": -0.43
    }
   },
   {
    "m": "2022-12",
    "g": -0.213,
    "dG": -0.172,
    "i": -0.616,
    "r": 2.057,
    "nfci": -0.199,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2022-12",
      "value": 2.057
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2022-12",
      "gap": 0
     },
     "claims": {
      "m": "2022-12",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-12",
      "gap": 0
     },
     "dfii5": {
      "m": "2022-12",
      "gap": 0
     },
     "dff": {
      "m": "2022-12",
      "gap": 0
     },
     "nfci": {
      "m": "2022-12",
      "gap": 0
     },
     "t10y3m": {
      "m": "2022-12",
      "gap": 0
     },
     "corePce": {
      "m": "2022-12",
      "gap": 0
     },
     "t5yifr": {
      "m": "2022-12",
      "gap": 0
     },
     "dgs2": {
      "m": "2022-12",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-12",
     "i": "2022-12"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "pending",
    "candidate": "winter",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "cfnai": -0.35,
     "cfnaiZ": -0.29,
     "claims": 210150,
     "claimsImp": -2.76,
     "claimsZ": -0.098,
     "coreCpi": 301.394,
     "pi3": 4.32,
     "pi6": 5.06,
     "pi3Pce": 4.2,
     "pi6Pce": 4.69,
     "iCpi": -0.74,
     "iPce": -0.493,
     "inflationSource": "cpi+pce",
     "corePce": 116.923,
     "coreYoy": 5.69,
     "t5yifr": 2.2,
     "dgs2": 4.29,
     "dgs2Dff": 0.18,
     "dfii5": 1.45,
     "dfii5Z": 2.057,
     "dff": 4.1,
     "dff3": 1.55,
     "realPolicy": -1.58,
     "t10y3m": -0.74,
     "trough": -0.74
    }
   },
   {
    "m": "2023-01",
    "g": -0.112,
    "dG": 0.101,
    "i": -0.675,
    "r": 1.964,
    "nfci": -0.277,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2023-01",
      "value": 1.964
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2023-01",
      "gap": 0
     },
     "claims": {
      "m": "2023-01",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-01",
      "gap": 0
     },
     "dfii5": {
      "m": "2023-01",
      "gap": 0
     },
     "dff": {
      "m": "2023-01",
      "gap": 0
     },
     "nfci": {
      "m": "2023-01",
      "gap": 0
     },
     "t10y3m": {
      "m": "2023-01",
      "gap": 0
     },
     "corePce": {
      "m": "2023-01",
      "gap": 0
     },
     "t5yifr": {
      "m": "2023-01",
      "gap": 0
     },
     "dgs2": {
      "m": "2023-01",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-12",
     "i": "2023-01"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "cfnai": -0.17,
     "cfnaiZ": -0.122,
     "claims": 206125,
     "claimsImp": -2.72,
     "claimsZ": -0.097,
     "coreCpi": 302.642,
     "pi3": 4.4,
     "pi6": 5.19,
     "pi3Pce": 4.3,
     "pi6Pce": 4.87,
     "iCpi": -0.782,
     "iPce": -0.568,
     "inflationSource": "cpi+pce",
     "corePce": 117.415,
     "coreYoy": 5.54,
     "t5yifr": 2.24,
     "dgs2": 4.21,
     "dgs2Dff": -0.12,
     "dfii5": 1.41,
     "dfii5Z": 1.964,
     "dff": 4.33,
     "dff3": 1.25,
     "realPolicy": -1.21,
     "t10y3m": -1.16,
     "trough": -1.16
    }
   },
   {
    "m": "2023-02",
    "g": -0.072,
    "dG": 0.04,
    "i": 0.003,
    "r": 2.03,
    "nfci": -0.297,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2023-02",
      "value": 2.03
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2023-02",
      "gap": 0
     },
     "claims": {
      "m": "2023-02",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-02",
      "gap": 0
     },
     "dfii5": {
      "m": "2023-02",
      "gap": 0
     },
     "dff": {
      "m": "2023-02",
      "gap": 0
     },
     "nfci": {
      "m": "2023-02",
      "gap": 0
     },
     "t10y3m": {
      "m": "2023-02",
      "gap": 0
     },
     "corePce": {
      "m": "2023-02",
      "gap": 0
     },
     "t5yifr": {
      "m": "2023-02",
      "gap": 0
     },
     "dgs2": {
      "m": "2023-02",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-12",
     "i": "2023-01"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "cfnai": -0.11,
     "cfnaiZ": -0.066,
     "claims": 210813,
     "claimsImp": -2.07,
     "claimsZ": -0.081,
     "coreCpi": 304.123,
     "pi3": 5.16,
     "pi6": 5.18,
     "pi3Pce": 4.56,
     "pi6Pce": 4.52,
     "iCpi": -0.028,
     "iPce": 0.034,
     "inflationSource": "cpi+pce",
     "corePce": 117.825,
     "coreYoy": 5.5,
     "t5yifr": 2.22,
     "dgs2": 4.53,
     "dgs2Dff": -0.04,
     "dfii5": 1.5,
     "dfii5Z": 2.03,
     "dff": 4.57,
     "dff3": 0.79,
     "realPolicy": -0.93,
     "t10y3m": -1.04,
     "trough": -1.16
    }
   },
   {
    "m": "2023-03",
    "g": -0.097,
    "dG": -0.025,
    "i": 0.335,
    "r": 1.925,
    "nfci": -0.185,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2023-03",
      "value": 1.925
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2023-03",
      "gap": 0
     },
     "claims": {
      "m": "2023-03",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-03",
      "gap": 0
     },
     "dfii5": {
      "m": "2023-03",
      "gap": 0
     },
     "dff": {
      "m": "2023-03",
      "gap": 0
     },
     "nfci": {
      "m": "2023-03",
      "gap": 0
     },
     "t10y3m": {
      "m": "2023-03",
      "gap": 0
     },
     "corePce": {
      "m": "2023-03",
      "gap": 0
     },
     "t5yifr": {
      "m": "2023-03",
      "gap": 0
     },
     "dgs2": {
      "m": "2023-03",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-12",
     "i": "2023-03"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2022-12 이후 하강 방향 유지",
    "parts": {
     "cfnai": -0.1,
     "cfnaiZ": -0.056,
     "claims": 222188,
     "claimsImp": -5.57,
     "claimsZ": -0.158,
     "coreCpi": 305.147,
     "pi3": 5.07,
     "pi6": 4.7,
     "pi3Pce": 4.78,
     "pi6Pce": 4.49,
     "iCpi": 0.379,
     "iPce": 0.29,
     "inflationSource": "cpi+pce",
     "corePce": 118.295,
     "coreYoy": 5.57,
     "t5yifr": 2.23,
     "dgs2": 4.3,
     "dgs2Dff": -0.35,
     "dfii5": 1.45,
     "dfii5Z": 1.925,
     "dff": 4.65,
     "dff3": 0.54,
     "realPolicy": -0.92,
     "t10y3m": -1.2,
     "trough": -1.2
    }
   },
   {
    "m": "2023-04",
    "g": -0.21,
    "dG": -0.113,
    "i": 0.223,
    "r": 1.624,
    "nfci": -0.171,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2023-04",
      "value": 1.624
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2023-04",
      "gap": 0
     },
     "claims": {
      "m": "2023-04",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-04",
      "gap": 0
     },
     "dfii5": {
      "m": "2023-04",
      "gap": 0
     },
     "dff": {
      "m": "2023-04",
      "gap": 0
     },
     "nfci": {
      "m": "2023-04",
      "gap": 0
     },
     "t10y3m": {
      "m": "2023-04",
      "gap": 0
     },
     "corePce": {
      "m": "2023-04",
      "gap": 0
     },
     "t5yifr": {
      "m": "2023-04",
      "gap": 0
     },
     "dgs2": {
      "m": "2023-04",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-04",
     "i": "2023-03"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축",
    "parts": {
     "cfnai": -0.28,
     "cfnaiZ": -0.221,
     "claims": 221600,
     "claimsImp": -7.24,
     "claimsZ": -0.194,
     "coreCpi": 306.534,
     "pi3": 5.24,
     "pi6": 4.82,
     "pi3Pce": 4.35,
     "pi6Pce": 4.32,
     "iCpi": 0.421,
     "iPce": 0.025,
     "inflationSource": "cpi+pce",
     "corePce": 118.671,
     "coreYoy": 5.51,
     "t5yifr": 2.23,
     "dgs2": 4.02,
     "dgs2Dff": -0.81,
     "dfii5": 1.23,
     "dfii5Z": 1.624,
     "dff": 4.83,
     "dff3": 0.5,
     "realPolicy": -0.68,
     "t10y3m": -1.61,
     "trough": -1.61
    }
   },
   {
    "m": "2023-05",
    "g": -0.135,
    "dG": 0.075,
    "i": -0.181,
    "r": 1.848,
    "nfci": -0.206,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2023-05",
      "value": 1.848
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2023-05",
      "gap": 0
     },
     "claims": {
      "m": "2023-05",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-05",
      "gap": 0
     },
     "dfii5": {
      "m": "2023-05",
      "gap": 0
     },
     "dff": {
      "m": "2023-05",
      "gap": 0
     },
     "nfci": {
      "m": "2023-05",
      "gap": 0
     },
     "t10y3m": {
      "m": "2023-05",
      "gap": 0
     },
     "corePce": {
      "m": "2023-05",
      "gap": 0
     },
     "t5yifr": {
      "m": "2023-05",
      "gap": 0
     },
     "dgs2": {
      "m": "2023-05",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-04",
     "i": "2023-03"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2023-04 이후 하강 방향 유지",
    "parts": {
     "cfnai": -0.19,
     "cfnaiZ": -0.137,
     "claims": 220625,
     "claimsImp": -4.55,
     "claimsZ": -0.131,
     "coreCpi": 307.652,
     "pi3": 4.72,
     "pi6": 4.94,
     "pi3Pce": 4.26,
     "pi6Pce": 4.41,
     "iCpi": -0.216,
     "iPce": -0.146,
     "inflationSource": "cpi+pce",
     "corePce": 119.061,
     "coreYoy": 5.34,
     "t5yifr": 2.27,
     "dgs2": 4.13,
     "dgs2Dff": -0.92,
     "dfii5": 1.44,
     "dfii5Z": 1.848,
     "dff": 5.06,
     "dff3": 0.49,
     "realPolicy": -0.28,
     "t10y3m": -1.73,
     "trough": -1.73
    }
   },
   {
    "m": "2023-06",
    "g": -0.176,
    "dG": -0.041,
    "i": -0.501,
    "r": 2.263,
    "nfci": -0.219,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2023-06",
      "value": 2.263
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2023-06",
      "gap": 0
     },
     "claims": {
      "m": "2023-06",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-06",
      "gap": 0
     },
     "dfii5": {
      "m": "2023-06",
      "gap": 0
     },
     "dff": {
      "m": "2023-06",
      "gap": 0
     },
     "nfci": {
      "m": "2023-06",
      "gap": 0
     },
     "t10y3m": {
      "m": "2023-06",
      "gap": 0
     },
     "corePce": {
      "m": "2023-06",
      "gap": 0
     },
     "t5yifr": {
      "m": "2023-06",
      "gap": 0
     },
     "dgs2": {
      "m": "2023-06",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-06",
     "i": "2023-06"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "pending",
    "candidate": "winter",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "cfnai": -0.19,
     "cfnaiZ": -0.136,
     "claims": 243500,
     "claimsImp": -9.16,
     "claimsZ": -0.235,
     "coreCpi": 308.322,
     "pi3": 4.23,
     "pi6": 4.65,
     "pi3Pce": 3.62,
     "pi6Pce": 4.19,
     "iCpi": -0.423,
     "iPce": -0.579,
     "inflationSource": "cpi+pce",
     "corePce": 119.35,
     "coreYoy": 4.85,
     "t5yifr": 2.26,
     "dgs2": 4.64,
     "dgs2Dff": -0.44,
     "dfii5": 1.81,
     "dfii5Z": 2.263,
     "dff": 5.08,
     "dff3": 0.43,
     "realPolicy": 0.22,
     "t10y3m": -1.67,
     "trough": -1.73
    }
   },
   {
    "m": "2023-07",
    "g": -0.144,
    "dG": 0.032,
    "i": -0.874,
    "r": 2.344,
    "nfci": -0.256,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2023-07",
      "value": 2.344
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2023-07",
      "gap": 0
     },
     "claims": {
      "m": "2023-07",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-07",
      "gap": 0
     },
     "dfii5": {
      "m": "2023-07",
      "gap": 0
     },
     "dff": {
      "m": "2023-07",
      "gap": 0
     },
     "nfci": {
      "m": "2023-07",
      "gap": 0
     },
     "t10y3m": {
      "m": "2023-07",
      "gap": 0
     },
     "corePce": {
      "m": "2023-07",
      "gap": 0
     },
     "t5yifr": {
      "m": "2023-07",
      "gap": 0
     },
     "dgs2": {
      "m": "2023-07",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-06",
     "i": "2023-07"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "cfnai": -0.16,
     "cfnaiZ": -0.108,
     "claims": 239050,
     "claimsImp": -7.58,
     "claimsZ": -0.197,
     "coreCpi": 308.96,
     "pi3": 3.2,
     "pi6": 4.22,
     "pi3Pce": 2.88,
     "pi6Pce": 3.61,
     "iCpi": -1.015,
     "iPce": -0.734,
     "inflationSource": "cpi+pce",
     "corePce": 119.515,
     "coreYoy": 4.7,
     "t5yifr": 2.39,
     "dgs2": 4.83,
     "dgs2Dff": -0.29,
     "dfii5": 1.93,
     "dfii5Z": 2.344,
     "dff": 5.12,
     "dff3": 0.29,
     "realPolicy": 0.42,
     "t10y3m": -1.59,
     "trough": -1.73
    }
   },
   {
    "m": "2023-08",
    "g": -0.164,
    "dG": -0.02,
    "i": -1.099,
    "r": 2.426,
    "nfci": -0.316,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2023-08",
      "value": 2.426
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2023-08",
      "gap": 0
     },
     "claims": {
      "m": "2023-08",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-08",
      "gap": 0
     },
     "dfii5": {
      "m": "2023-08",
      "gap": 0
     },
     "dff": {
      "m": "2023-08",
      "gap": 0
     },
     "nfci": {
      "m": "2023-08",
      "gap": 0
     },
     "t10y3m": {
      "m": "2023-08",
      "gap": 0
     },
     "corePce": {
      "m": "2023-08",
      "gap": 0
     },
     "t5yifr": {
      "m": "2023-08",
      "gap": 0
     },
     "dgs2": {
      "m": "2023-08",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-08",
     "i": "2023-08"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "pending",
    "candidate": "winter",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "cfnai": -0.16,
     "cfnaiZ": -0.108,
     "claims": 243438,
     "claimsImp": -9.84,
     "claimsZ": -0.247,
     "coreCpi": 309.58,
     "pi3": 2.53,
     "pi6": 3.62,
     "pi3Pce": 2.03,
     "pi6Pce": 3.14,
     "iCpi": -1.09,
     "iPce": -1.108,
     "inflationSource": "cpi+pce",
     "corePce": 119.662,
     "coreYoy": 4.4,
     "t5yifr": 2.43,
     "dgs2": 4.9,
     "dgs2Dff": -0.43,
     "dfii5": 2.07,
     "dfii5Z": 2.426,
     "dff": 5.33,
     "dff3": 0.27,
     "realPolicy": 0.93,
     "t10y3m": -1.39,
     "trough": -1.73
    }
   },
   {
    "m": "2023-09",
    "g": 0.068,
    "dG": 0.232,
    "i": -0.637,
    "r": 2.537,
    "nfci": -0.329,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2023-09",
      "value": 2.537
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2023-09",
      "gap": 0
     },
     "claims": {
      "m": "2023-09",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-09",
      "gap": 0
     },
     "dfii5": {
      "m": "2023-09",
      "gap": 0
     },
     "dff": {
      "m": "2023-09",
      "gap": 0
     },
     "nfci": {
      "m": "2023-09",
      "gap": 0
     },
     "t10y3m": {
      "m": "2023-09",
      "gap": 0
     },
     "corePce": {
      "m": "2023-09",
      "gap": 0
     },
     "t5yifr": {
      "m": "2023-09",
      "gap": 0
     },
     "dgs2": {
      "m": "2023-09",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-08",
     "i": "2023-09"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "cfnai": -0.03,
     "cfnaiZ": 0.011,
     "claims": 225550,
     "claimsImp": 7.66,
     "claimsZ": 0.155,
     "coreCpi": 310.539,
     "pi3": 2.91,
     "pi6": 3.57,
     "pi3Pce": 2.38,
     "pi6Pce": 2.99,
     "iCpi": -0.658,
     "iPce": -0.617,
     "inflationSource": "cpi+pce",
     "corePce": 120.053,
     "coreYoy": 4.13,
     "t5yifr": 2.43,
     "dgs2": 5.02,
     "dgs2Dff": -0.31,
     "dfii5": 2.23,
     "dfii5Z": 2.537,
     "dff": 5.33,
     "dff3": 0.25,
     "realPolicy": 1.2,
     "t10y3m": -1.18,
     "trough": -1.73
    }
   },
   {
    "m": "2023-10",
    "g": -0.003,
    "dG": -0.071,
    "i": -0.02,
    "r": 2.704,
    "nfci": -0.291,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2023-10",
      "value": 2.704
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2023-10",
      "gap": 0
     },
     "claims": {
      "m": "2023-10",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-10",
      "gap": 0
     },
     "dfii5": {
      "m": "2023-10",
      "gap": 0
     },
     "dff": {
      "m": "2023-10",
      "gap": 0
     },
     "nfci": {
      "m": "2023-10",
      "gap": 0
     },
     "t10y3m": {
      "m": "2023-10",
      "gap": 0
     },
     "corePce": {
      "m": "2023-10",
      "gap": 0
     },
     "t5yifr": {
      "m": "2023-10",
      "gap": 0
     },
     "dgs2": {
      "m": "2023-10",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-08",
     "i": "2023-09"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "cfnai": -0.24,
     "cfnaiZ": -0.181,
     "claims": 211000,
     "claimsImp": 12.48,
     "claimsZ": 0.265,
     "coreCpi": 311.457,
     "pi3": 3.27,
     "pi6": 3.24,
     "pi3Pce": 2.72,
     "pi6Pce": 2.8,
     "iCpi": 0.034,
     "iPce": -0.075,
     "inflationSource": "cpi+pce",
     "corePce": 120.321,
     "coreYoy": 4.03,
     "t5yifr": 2.46,
     "dgs2": 5.07,
     "dgs2Dff": -0.26,
     "dfii5": 2.46,
     "dfii5Z": 2.704,
     "dff": 5.33,
     "dff3": 0.21,
     "realPolicy": 1.3,
     "t10y3m": -0.81,
     "trough": -1.73
    }
   },
   {
    "m": "2023-11",
    "g": 0.044,
    "dG": 0.047,
    "i": 0.51,
    "r": 2.362,
    "nfci": -0.304,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2023-11",
      "value": 2.362
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2023-11",
      "gap": 0
     },
     "claims": {
      "m": "2023-11",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-11",
      "gap": 0
     },
     "dfii5": {
      "m": "2023-11",
      "gap": 0
     },
     "dff": {
      "m": "2023-11",
      "gap": 0
     },
     "nfci": {
      "m": "2023-11",
      "gap": 0
     },
     "t10y3m": {
      "m": "2023-11",
      "gap": 0
     },
     "corePce": {
      "m": "2023-11",
      "gap": 0
     },
     "t5yifr": {
      "m": "2023-11",
      "gap": 0
     },
     "dgs2": {
      "m": "2023-11",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-08",
     "i": "2023-11"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2023-08 이후 하강 방향 유지",
    "parts": {
     "cfnai": -0.14,
     "cfnaiZ": -0.087,
     "claims": 217000,
     "claimsImp": 11.5,
     "claimsZ": 0.24,
     "coreCpi": 312.392,
     "pi3": 3.68,
     "pi6": 3.11,
     "pi3Pce": 2.92,
     "pi6Pce": 2.47,
     "iCpi": 0.578,
     "iPce": 0.442,
     "inflationSource": "cpi+pce",
     "corePce": 120.525,
     "coreYoy": 4.02,
     "t5yifr": 2.36,
     "dgs2": 4.88,
     "dgs2Dff": -0.45,
     "dfii5": 2.24,
     "dfii5Z": 2.362,
     "dff": 5.33,
     "dff3": 0,
     "realPolicy": 1.31,
     "t10y3m": -1.02,
     "trough": -1.73
    }
   },
   {
    "m": "2023-12",
    "g": -0.016,
    "dG": -0.06,
    "i": 0.084,
    "r": 1.907,
    "nfci": -0.348,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2023-12",
      "value": 1.907
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2023-12",
      "gap": 0
     },
     "claims": {
      "m": "2023-12",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-12",
      "gap": 0
     },
     "dfii5": {
      "m": "2023-12",
      "gap": 0
     },
     "dff": {
      "m": "2023-12",
      "gap": 0
     },
     "nfci": {
      "m": "2023-12",
      "gap": 0
     },
     "t10y3m": {
      "m": "2023-12",
      "gap": 0
     },
     "corePce": {
      "m": "2023-12",
      "gap": 0
     },
     "t5yifr": {
      "m": "2023-12",
      "gap": 0
     },
     "dgs2": {
      "m": "2023-12",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-08",
     "i": "2023-11"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": true,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2023-08 이후 하강 방향 유지 · 근원 CPI와 근원 PCE의 3M−6M 방향이 달라 확정을 유보합니다",
    "parts": {
     "cfnai": -0.17,
     "cfnaiZ": -0.112,
     "claims": 210900,
     "claimsImp": 6.72,
     "claimsZ": 0.129,
     "coreCpi": 313.195,
     "pi3": 3.47,
     "pi6": 3.19,
     "pi3Pce": 2.15,
     "pi6Pce": 2.26,
     "iCpi": 0.279,
     "iPce": -0.112,
     "inflationSource": "cpi+pce",
     "corePce": 120.694,
     "coreYoy": 3.92,
     "t5yifr": 2.24,
     "dgs2": 4.46,
     "dgs2Dff": -0.87,
     "dfii5": 1.88,
     "dfii5Z": 1.907,
     "dff": 5.33,
     "dff3": 0,
     "realPolicy": 1.41,
     "t10y3m": -1.42,
     "trough": -1.73
    }
   },
   {
    "m": "2024-01",
    "g": -0.138,
    "dG": -0.122,
    "i": 0.172,
    "r": 1.74,
    "nfci": -0.385,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2024-01",
      "value": 1.74
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2024-01",
      "gap": 0
     },
     "claims": {
      "m": "2024-01",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-01",
      "gap": 0
     },
     "dfii5": {
      "m": "2024-01",
      "gap": 0
     },
     "dff": {
      "m": "2024-01",
      "gap": 0
     },
     "nfci": {
      "m": "2024-01",
      "gap": 0
     },
     "t10y3m": {
      "m": "2024-01",
      "gap": 0
     },
     "corePce": {
      "m": "2024-01",
      "gap": 0
     },
     "t5yifr": {
      "m": "2024-01",
      "gap": 0
     },
     "dgs2": {
      "m": "2024-01",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-08",
     "i": "2023-11"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2023-08 이후 하강 방향 유지",
    "parts": {
     "cfnai": -0.32,
     "cfnaiZ": -0.248,
     "claims": 206000,
     "claimsImp": 2.4,
     "claimsZ": 0.028,
     "coreCpi": 314.319,
     "pi3": 3.73,
     "pi6": 3.5,
     "pi3Pce": 2.96,
     "pi6Pce": 2.84,
     "iCpi": 0.227,
     "iPce": 0.116,
     "inflationSource": "cpi+pce",
     "corePce": 121.201,
     "coreYoy": 3.86,
     "t5yifr": 2.31,
     "dgs2": 4.32,
     "dgs2Dff": -1.01,
     "dfii5": 1.76,
     "dfii5Z": 1.74,
     "dff": 5.33,
     "dff3": 0,
     "realPolicy": 1.47,
     "t10y3m": -1.4,
     "trough": -1.73
    }
   },
   {
    "m": "2024-02",
    "g": -0.125,
    "dG": 0.013,
    "i": 0.26,
    "r": 1.818,
    "nfci": -0.413,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2024-02",
      "value": 1.818
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2024-02",
      "gap": 0
     },
     "claims": {
      "m": "2024-02",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-02",
      "gap": 0
     },
     "dfii5": {
      "m": "2024-02",
      "gap": 0
     },
     "dff": {
      "m": "2024-02",
      "gap": 0
     },
     "nfci": {
      "m": "2024-02",
      "gap": 0
     },
     "t10y3m": {
      "m": "2024-02",
      "gap": 0
     },
     "corePce": {
      "m": "2024-02",
      "gap": 0
     },
     "t5yifr": {
      "m": "2024-02",
      "gap": 0
     },
     "dgs2": {
      "m": "2024-02",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-08",
     "i": "2023-11"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2023-08 이후 하강 방향 유지",
    "parts": {
     "cfnai": -0.28,
     "cfnaiZ": -0.21,
     "claims": 214250,
     "claimsImp": 1.28,
     "claimsZ": 0.003,
     "coreCpi": 315.564,
     "pi3": 4.12,
     "pi6": 3.9,
     "pi3Pce": 3.51,
     "pi6Pce": 3.21,
     "iCpi": 0.221,
     "iPce": 0.299,
     "inflationSource": "cpi+pce",
     "corePce": 121.57,
     "coreYoy": 3.76,
     "t5yifr": 2.25,
     "dgs2": 4.54,
     "dgs2Dff": -0.79,
     "dfii5": 1.87,
     "dfii5Z": 1.818,
     "dff": 5.33,
     "dff3": 0,
     "realPolicy": 1.57,
     "t10y3m": -1.23,
     "trough": -1.73
    }
   },
   {
    "m": "2024-03",
    "g": -0.148,
    "dG": -0.023,
    "i": 0.882,
    "r": 1.725,
    "nfci": -0.434,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2024-03",
      "value": 1.725
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2024-03",
      "gap": 0
     },
     "claims": {
      "m": "2024-03",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-03",
      "gap": 0
     },
     "dfii5": {
      "m": "2024-03",
      "gap": 0
     },
     "dff": {
      "m": "2024-03",
      "gap": 0
     },
     "nfci": {
      "m": "2024-03",
      "gap": 0
     },
     "t10y3m": {
      "m": "2024-03",
      "gap": 0
     },
     "corePce": {
      "m": "2024-03",
      "gap": 0
     },
     "t5yifr": {
      "m": "2024-03",
      "gap": 0
     },
     "dgs2": {
      "m": "2024-03",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-08",
     "i": "2024-03"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2023-08 이후 하강 방향 유지",
    "parts": {
     "cfnai": -0.29,
     "cfnaiZ": -0.218,
     "claims": 212350,
     "claimsImp": -0.69,
     "claimsZ": -0.042,
     "coreCpi": 316.792,
     "pi3": 4.67,
     "pi6": 4.07,
     "pi3Pce": 4.45,
     "pi6Pce": 3.3,
     "iCpi": 0.606,
     "iPce": 1.157,
     "inflationSource": "cpi+pce",
     "corePce": 122.016,
     "coreYoy": 3.82,
     "t5yifr": 2.24,
     "dgs2": 4.59,
     "dgs2Dff": -0.74,
     "dfii5": 1.82,
     "dfii5Z": 1.725,
     "dff": 5.33,
     "dff3": 0,
     "realPolicy": 1.51,
     "t10y3m": -1.26,
     "trough": -1.73
    }
   },
   {
    "m": "2024-04",
    "g": -0.064,
    "dG": 0.084,
    "i": 0.284,
    "r": 1.974,
    "nfci": -0.42,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2024-04",
      "value": 1.974
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2024-04",
      "gap": 0
     },
     "claims": {
      "m": "2024-04",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-04",
      "gap": 0
     },
     "dfii5": {
      "m": "2024-04",
      "gap": 0
     },
     "dff": {
      "m": "2024-04",
      "gap": 0
     },
     "nfci": {
      "m": "2024-04",
      "gap": 0
     },
     "t10y3m": {
      "m": "2024-04",
      "gap": 0
     },
     "corePce": {
      "m": "2024-04",
      "gap": 0
     },
     "t5yifr": {
      "m": "2024-04",
      "gap": 0
     },
     "dgs2": {
      "m": "2024-04",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-08",
     "i": "2024-03"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2023-08 이후 하강 방향 유지",
    "parts": {
     "cfnai": -0.09,
     "cfnaiZ": -0.033,
     "claims": 213938,
     "claimsImp": -3.78,
     "claimsZ": -0.112,
     "coreCpi": 317.649,
     "pi3": 4.31,
     "pi6": 4.02,
     "pi3Pce": 3.51,
     "pi6Pce": 3.24,
     "iCpi": 0.29,
     "iPce": 0.278,
     "inflationSource": "cpi+pce",
     "corePce": 122.252,
     "coreYoy": 3.63,
     "t5yifr": 2.34,
     "dgs2": 4.87,
     "dgs2Dff": -0.46,
     "dfii5": 2.11,
     "dfii5Z": 1.974,
     "dff": 5.33,
     "dff3": 0,
     "realPolicy": 1.7,
     "t10y3m": -0.9,
     "trough": -1.73
    }
   },
   {
    "m": "2024-05",
    "g": -0.06,
    "dG": 0.004,
    "i": -0.402,
    "r": 1.985,
    "nfci": -0.414,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2024-05",
      "value": 1.985
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2024-05",
      "gap": 0
     },
     "claims": {
      "m": "2024-05",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-05",
      "gap": 0
     },
     "dfii5": {
      "m": "2024-05",
      "gap": 0
     },
     "dff": {
      "m": "2024-05",
      "gap": 0
     },
     "nfci": {
      "m": "2024-05",
      "gap": 0
     },
     "t10y3m": {
      "m": "2024-05",
      "gap": 0
     },
     "corePce": {
      "m": "2024-05",
      "gap": 0
     },
     "t5yifr": {
      "m": "2024-05",
      "gap": 0
     },
     "dgs2": {
      "m": "2024-05",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-08",
     "i": "2024-05"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "cfnai": -0.12,
     "cfnaiZ": -0.057,
     "claims": 218063,
     "claimsImp": -1.76,
     "claimsZ": -0.064,
     "coreCpi": 318.095,
     "pi3": 3.25,
     "pi6": 3.68,
     "pi3Pce": 2.78,
     "pi6Pce": 3.15,
     "iCpi": -0.437,
     "iPce": -0.367,
     "inflationSource": "cpi+pce",
     "corePce": 122.406,
     "coreYoy": 3.39,
     "t5yifr": 2.34,
     "dgs2": 4.86,
     "dgs2Dff": -0.47,
     "dfii5": 2.17,
     "dfii5Z": 1.985,
     "dff": 5.33,
     "dff3": 0,
     "realPolicy": 1.94,
     "t10y3m": -0.97,
     "trough": -1.67
    }
   },
   {
    "m": "2024-06",
    "g": -0.124,
    "dG": -0.064,
    "i": -1.228,
    "r": 1.874,
    "nfci": -0.393,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2024-06",
      "value": 1.874
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2024-06",
      "gap": 0
     },
     "claims": {
      "m": "2024-06",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-06",
      "gap": 0
     },
     "dfii5": {
      "m": "2024-06",
      "gap": 0
     },
     "dff": {
      "m": "2024-06",
      "gap": 0
     },
     "nfci": {
      "m": "2024-06",
      "gap": 0
     },
     "t10y3m": {
      "m": "2024-06",
      "gap": 0
     },
     "corePce": {
      "m": "2024-06",
      "gap": 0
     },
     "t5yifr": {
      "m": "2024-06",
      "gap": 0
     },
     "dgs2": {
      "m": "2024-06",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-08",
     "i": "2024-06"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "cfnai": -0.14,
     "cfnaiZ": -0.072,
     "claims": 229700,
     "claimsImp": -7.85,
     "claimsZ": -0.202,
     "coreCpi": 318.39,
     "pi3": 2.03,
     "pi6": 3.34,
     "pi3Pce": 2.15,
     "pi6Pce": 3.3,
     "iCpi": -1.312,
     "iPce": -1.145,
     "inflationSource": "cpi+pce",
     "corePce": 122.667,
     "coreYoy": 3.27,
     "t5yifr": 2.3,
     "dgs2": 4.74,
     "dgs2Dff": -0.59,
     "dfii5": 2.1,
     "dfii5Z": 1.874,
     "dff": 5.33,
     "dff3": 0,
     "realPolicy": 2.06,
     "t10y3m": -1.2,
     "trough": -1.59
    }
   },
   {
    "m": "2024-07",
    "g": -0.14,
    "dG": -0.016,
    "i": -1.029,
    "r": 1.71,
    "nfci": -0.368,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2024-07",
      "value": 1.71
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2024-07",
      "gap": 0
     },
     "claims": {
      "m": "2024-07",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-07",
      "gap": 0
     },
     "dfii5": {
      "m": "2024-07",
      "gap": 0
     },
     "dff": {
      "m": "2024-07",
      "gap": 0
     },
     "nfci": {
      "m": "2024-07",
      "gap": 0
     },
     "t10y3m": {
      "m": "2024-07",
      "gap": 0
     },
     "corePce": {
      "m": "2024-07",
      "gap": 0
     },
     "t5yifr": {
      "m": "2024-07",
      "gap": 0
     },
     "dgs2": {
      "m": "2024-07",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-08",
     "i": "2024-07"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "cfnai": -0.15,
     "cfnaiZ": -0.08,
     "claims": 234563,
     "claimsImp": -9.2,
     "claimsZ": -0.231,
     "coreCpi": 318.94,
     "pi3": 1.64,
     "pi6": 2.96,
     "pi3Pce": 2.04,
     "pi6Pce": 2.78,
     "iCpi": -1.326,
     "iPce": -0.732,
     "inflationSource": "cpi+pce",
     "corePce": 122.872,
     "coreYoy": 3.23,
     "t5yifr": 2.36,
     "dgs2": 4.5,
     "dgs2Dff": -0.83,
     "dfii5": 1.98,
     "dfii5Z": 1.71,
     "dff": 5.33,
     "dff3": 0,
     "realPolicy": 2.1,
     "t10y3m": -1.18,
     "trough": -1.42
    }
   },
   {
    "m": "2024-08",
    "g": -0.165,
    "dG": -0.025,
    "i": -0.38,
    "r": 1.447,
    "nfci": -0.373,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2024-08",
      "gap": 0
     },
     "claims": {
      "m": "2024-08",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-08",
      "gap": 0
     },
     "dfii5": {
      "m": "2024-08",
      "gap": 0
     },
     "dff": {
      "m": "2024-08",
      "gap": 0
     },
     "nfci": {
      "m": "2024-08",
      "gap": 0
     },
     "t10y3m": {
      "m": "2024-08",
      "gap": 0
     },
     "corePce": {
      "m": "2024-08",
      "gap": 0
     },
     "t5yifr": {
      "m": "2024-08",
      "gap": 0
     },
     "dgs2": {
      "m": "2024-08",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-08",
     "i": "2024-08"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "pending",
    "candidate": "winter",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "cfnai": -0.23,
     "cfnaiZ": -0.15,
     "claims": 234700,
     "claimsImp": -7.35,
     "claimsZ": -0.186,
     "coreCpi": 319.75,
     "pi3": 2.1,
     "pi6": 2.67,
     "pi3Pce": 2.4,
     "pi6Pce": 2.59,
     "iCpi": -0.573,
     "iPce": -0.188,
     "inflationSource": "cpi+pce",
     "corePce": 123.135,
     "coreYoy": 3.29,
     "t5yifr": 2.25,
     "dgs2": 3.97,
     "dgs2Dff": -1.36,
     "dfii5": 1.74,
     "dfii5Z": 1.447,
     "dff": 5.33,
     "dff3": 0,
     "realPolicy": 2.04,
     "t10y3m": -1.42,
     "trough": -1.42
    }
   },
   {
    "m": "2024-09",
    "g": -0.093,
    "dG": 0.072,
    "i": 0.353,
    "r": 1.224,
    "nfci": -0.417,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2024-09",
      "gap": 0
     },
     "claims": {
      "m": "2024-09",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-09",
      "gap": 0
     },
     "dfii5": {
      "m": "2024-09",
      "gap": 0
     },
     "dff": {
      "m": "2024-09",
      "gap": 0
     },
     "nfci": {
      "m": "2024-09",
      "gap": 0
     },
     "t10y3m": {
      "m": "2024-09",
      "gap": 0
     },
     "corePce": {
      "m": "2024-09",
      "gap": 0
     },
     "t5yifr": {
      "m": "2024-09",
      "gap": 0
     },
     "dgs2": {
      "m": "2024-09",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-08",
     "i": "2024-09"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2024-08 이후 하강 방향 유지",
    "parts": {
     "cfnai": -0.25,
     "cfnaiZ": -0.166,
     "claims": 226438,
     "claimsImp": 1.43,
     "claimsZ": 0.017,
     "coreCpi": 320.732,
     "pi3": 2.97,
     "pi6": 2.5,
     "pi3Pce": 2.62,
     "pi6Pce": 2.38,
     "iCpi": 0.472,
     "iPce": 0.233,
     "inflationSource": "cpi+pce",
     "corePce": 123.462,
     "coreYoy": 3.28,
     "t5yifr": 2.25,
     "dgs2": 3.62,
     "dgs2Dff": -1.51,
     "dfii5": 1.53,
     "dfii5Z": 1.224,
     "dff": 5.13,
     "dff3": -0.2,
     "realPolicy": 1.85,
     "t10y3m": -1.2,
     "trough": -1.42
    }
   },
   {
    "m": "2024-10",
    "g": -0.137,
    "dG": -0.044,
    "i": 0.747,
    "r": 1.345,
    "nfci": -0.44,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2024-10",
      "gap": 0
     },
     "claims": {
      "m": "2024-10",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-10",
      "gap": 0
     },
     "dfii5": {
      "m": "2024-10",
      "gap": 0
     },
     "dff": {
      "m": "2024-10",
      "gap": 0
     },
     "nfci": {
      "m": "2024-10",
      "gap": 0
     },
     "t10y3m": {
      "m": "2024-10",
      "gap": 0
     },
     "corePce": {
      "m": "2024-10",
      "gap": 0
     },
     "t5yifr": {
      "m": "2024-10",
      "gap": 0
     },
     "dgs2": {
      "m": "2024-10",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-08",
     "i": "2024-10"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2024-08 이후 하강 방향 유지",
    "parts": {
     "cfnai": -0.3,
     "cfnaiZ": -0.21,
     "claims": 235875,
     "claimsImp": -0.56,
     "claimsZ": -0.028,
     "coreCpi": 321.731,
     "pi3": 3.55,
     "pi6": 2.59,
     "pi3Pce": 3.11,
     "pi6Pce": 2.58,
     "iCpi": 0.96,
     "iPce": 0.534,
     "inflationSource": "cpi+pce",
     "corePce": 123.816,
     "coreYoy": 3.3,
     "t5yifr": 2.34,
     "dgs2": 3.97,
     "dgs2Dff": -0.86,
     "dfii5": 1.68,
     "dfii5Z": 1.345,
     "dff": 4.83,
     "dff3": -0.5,
     "realPolicy": 1.53,
     "t10y3m": -0.62,
     "trough": -1.42
    }
   },
   {
    "m": "2024-11",
    "g": -0.069,
    "dG": 0.068,
    "i": 0.499,
    "r": 1.472,
    "nfci": -0.466,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2024-11",
      "gap": 0
     },
     "claims": {
      "m": "2024-11",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-11",
      "gap": 0
     },
     "dfii5": {
      "m": "2024-11",
      "gap": 0
     },
     "dff": {
      "m": "2024-11",
      "gap": 0
     },
     "nfci": {
      "m": "2024-11",
      "gap": 0
     },
     "t10y3m": {
      "m": "2024-11",
      "gap": 0
     },
     "corePce": {
      "m": "2024-11",
      "gap": 0
     },
     "t5yifr": {
      "m": "2024-11",
      "gap": 0
     },
     "dgs2": {
      "m": "2024-11",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-08",
     "i": "2024-11"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2024-08 이후 하강 방향 유지",
    "parts": {
     "cfnai": -0.29,
     "cfnaiZ": -0.199,
     "claims": 220800,
     "claimsImp": 6.11,
     "claimsZ": 0.125,
     "coreCpi": 322.657,
     "pi3": 3.69,
     "pi6": 2.89,
     "pi3Pce": 2.8,
     "pi6Pce": 2.6,
     "iCpi": 0.798,
     "iPce": 0.2,
     "inflationSource": "cpi+pce",
     "corePce": 123.989,
     "coreYoy": 3.29,
     "t5yifr": 2.25,
     "dgs2": 4.26,
     "dgs2Dff": -0.38,
     "dfii5": 1.84,
     "dfii5Z": 1.472,
     "dff": 4.64,
     "dff3": -0.69,
     "realPolicy": 1.35,
     "t10y3m": -0.26,
     "trough": -1.42
    }
   },
   {
    "m": "2024-12",
    "g": -0.01,
    "dG": 0.059,
    "i": 0.001,
    "r": 1.49,
    "nfci": -0.481,
    "pivot": true,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2024-12",
      "gap": 0
     },
     "claims": {
      "m": "2024-12",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-12",
      "gap": 0
     },
     "dfii5": {
      "m": "2024-12",
      "gap": 0
     },
     "dff": {
      "m": "2024-12",
      "gap": 0
     },
     "nfci": {
      "m": "2024-12",
      "gap": 0
     },
     "t10y3m": {
      "m": "2024-12",
      "gap": 0
     },
     "corePce": {
      "m": "2024-12",
      "gap": 0
     },
     "t5yifr": {
      "m": "2024-12",
      "gap": 0
     },
     "dgs2": {
      "m": "2024-12",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-08",
     "i": "2024-11"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "winter",
    "season": "spring",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": true,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정 + 금리 역전에서 막 플러스로 넘어온 달(겨울 경계) · 근원 CPI와 근원 PCE의 3M−6M 방향이 달라 확정을 유보합니다",
    "parts": {
     "cfnai": -0.1,
     "cfnaiZ": -0.022,
     "claims": 224250,
     "claimsImp": 0.97,
     "claimsZ": 0.008,
     "coreCpi": 323.259,
     "pi3": 3.19,
     "pi6": 3.08,
     "pi3Pce": 2.41,
     "pi6Pce": 2.51,
     "iCpi": 0.107,
     "iPce": -0.106,
     "inflationSource": "cpi+pce",
     "corePce": 124.198,
     "coreYoy": 3.21,
     "t5yifr": 2.24,
     "dgs2": 4.23,
     "dgs2Dff": -0.25,
     "dfii5": 1.89,
     "dfii5Z": 1.49,
     "dff": 4.48,
     "dff3": -0.65,
     "realPolicy": 1.26,
     "t10y3m": 0,
     "trough": -1.42
    }
   },
   {
    "m": "2025-01",
    "g": 0.073,
    "dG": 0.083,
    "i": -0.101,
    "r": 1.511,
    "nfci": -0.5,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2025-01",
      "value": 1.511
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2025-01",
      "gap": 0
     },
     "claims": {
      "m": "2025-01",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-01",
      "gap": 0
     },
     "dfii5": {
      "m": "2025-01",
      "gap": 0
     },
     "dff": {
      "m": "2025-01",
      "gap": 0
     },
     "nfci": {
      "m": "2025-01",
      "gap": 0
     },
     "t10y3m": {
      "m": "2025-01",
      "gap": 0
     },
     "corePce": {
      "m": "2025-01",
      "gap": 0
     },
     "t5yifr": {
      "m": "2025-01",
      "gap": 0
     },
     "dgs2": {
      "m": "2025-01",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-08",
     "i": "2024-11"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": true,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2024-08 이후 하강 방향 유지 · 근원 CPI와 근원 PCE의 3M−6M 방향이 달라 확정을 유보합니다",
    "parts": {
     "cfnai": -0.09,
     "cfnaiZ": -0.011,
     "claims": 214688,
     "claimsImp": 9.41,
     "claimsZ": 0.201,
     "coreCpi": 324.638,
     "pi3": 3.66,
     "pi6": 3.61,
     "pi3Pce": 2.59,
     "pi6Pce": 2.85,
     "iCpi": 0.058,
     "iPce": -0.261,
     "inflationSource": "cpi+pce",
     "corePce": 124.609,
     "coreYoy": 3.28,
     "t5yifr": 2.31,
     "dgs2": 4.27,
     "dgs2Dff": -0.06,
     "dfii5": 1.94,
     "dfii5Z": 1.511,
     "dff": 4.33,
     "dff3": -0.5,
     "realPolicy": 1.05,
     "t10y3m": 0.29,
     "trough": -1.42
    }
   },
   {
    "m": "2025-02",
    "g": 0.074,
    "dG": 0.001,
    "i": 0.087,
    "r": 1.244,
    "nfci": -0.497,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2025-02",
      "gap": 0
     },
     "claims": {
      "m": "2025-02",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-02",
      "gap": 0
     },
     "dfii5": {
      "m": "2025-02",
      "gap": 0
     },
     "dff": {
      "m": "2025-02",
      "gap": 0
     },
     "nfci": {
      "m": "2025-02",
      "gap": 0
     },
     "t10y3m": {
      "m": "2025-02",
      "gap": 0
     },
     "corePce": {
      "m": "2025-02",
      "gap": 0
     },
     "t5yifr": {
      "m": "2025-02",
      "gap": 0
     },
     "dgs2": {
      "m": "2025-02",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-08",
     "i": "2024-11"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": true,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2024-08 이후 하강 방향 유지 · 근원 CPI와 근원 PCE의 3M−6M 방향이 달라 확정을 유보합니다",
    "parts": {
     "cfnai": 0.06,
     "cfnaiZ": 0.127,
     "claims": 219750,
     "claimsImp": 0.48,
     "claimsZ": -0.005,
     "coreCpi": 325.465,
     "pi3": 3.53,
     "pi6": 3.61,
     "pi3Pce": 3.31,
     "pi6Pce": 3.06,
     "iCpi": -0.08,
     "iPce": 0.253,
     "inflationSource": "cpi+pce",
     "corePce": 125.002,
     "coreYoy": 3.14,
     "t5yifr": 2.24,
     "dgs2": 4.21,
     "dgs2Dff": -0.12,
     "dfii5": 1.67,
     "dfii5Z": 1.244,
     "dff": 4.33,
     "dff3": -0.31,
     "realPolicy": 1.19,
     "t10y3m": 0.12,
     "trough": -1.42
    }
   },
   {
    "m": "2025-03",
    "g": 0.03,
    "dG": -0.044,
    "i": 0.133,
    "r": 1.079,
    "nfci": -0.436,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2025-03",
      "gap": 0
     },
     "claims": {
      "m": "2025-03",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-03",
      "gap": 0
     },
     "dfii5": {
      "m": "2025-03",
      "gap": 0
     },
     "dff": {
      "m": "2025-03",
      "gap": 0
     },
     "nfci": {
      "m": "2025-03",
      "gap": 0
     },
     "t10y3m": {
      "m": "2025-03",
      "gap": 0
     },
     "corePce": {
      "m": "2025-03",
      "gap": 0
     },
     "t5yifr": {
      "m": "2025-03",
      "gap": 0
     },
     "dgs2": {
      "m": "2025-03",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-08",
     "i": "2024-11"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": true,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2024-08 이후 하강 방향 유지 · 근원 CPI와 근원 PCE의 3M−6M 방향이 달라 확정을 유보합니다",
    "parts": {
     "cfnai": 0,
     "cfnaiZ": 0.07,
     "claims": 225600,
     "claimsImp": -0.6,
     "claimsZ": -0.029,
     "coreCpi": 325.69,
     "pi3": 3.04,
     "pi6": 3.12,
     "pi3Pce": 3.08,
     "pi6Pce": 2.74,
     "iCpi": -0.073,
     "iPce": 0.338,
     "inflationSource": "cpi+pce",
     "corePce": 125.144,
     "coreYoy": 2.81,
     "t5yifr": 2.14,
     "dgs2": 3.97,
     "dgs2Dff": -0.36,
     "dfii5": 1.51,
     "dfii5Z": 1.079,
     "dff": 4.33,
     "dff3": -0.15,
     "realPolicy": 1.52,
     "t10y3m": -0.06,
     "trough": -1.42
    }
   },
   {
    "m": "2025-04",
    "g": 0.034,
    "dG": 0.004,
    "i": -0.25,
    "r": 1.112,
    "nfci": -0.389,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2025-04",
      "gap": 0
     },
     "claims": {
      "m": "2025-04",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-04",
      "gap": 0
     },
     "dfii5": {
      "m": "2025-04",
      "gap": 0
     },
     "dff": {
      "m": "2025-04",
      "gap": 0
     },
     "nfci": {
      "m": "2025-04",
      "gap": 0
     },
     "t10y3m": {
      "m": "2025-04",
      "gap": 0
     },
     "corePce": {
      "m": "2025-04",
      "gap": 0
     },
     "t5yifr": {
      "m": "2025-04",
      "gap": 0
     },
     "dgs2": {
      "m": "2025-04",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-08",
     "i": "2024-11"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": true,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2024-08 이후 하강 방향 유지 · 근원 CPI와 근원 PCE의 3M−6M 방향이 달라 확정을 유보합니다",
    "parts": {
     "cfnai": 0.06,
     "cfnaiZ": 0.123,
     "claims": 222688,
     "claimsImp": -3.66,
     "claimsZ": -0.099,
     "coreCpi": 326.467,
     "pi3": 2.27,
     "pi6": 2.97,
     "pi3Pce": 2.97,
     "pi6Pce": 2.78,
     "iCpi": -0.693,
     "iPce": 0.192,
     "inflationSource": "cpi+pce",
     "corePce": 125.524,
     "coreYoy": 2.78,
     "t5yifr": 2.13,
     "dgs2": 3.78,
     "dgs2Dff": -0.55,
     "dfii5": 1.57,
     "dfii5Z": 1.112,
     "dff": 4.33,
     "dff3": 0,
     "realPolicy": 1.55,
     "t10y3m": -0.04,
     "trough": -1.42
    }
   },
   {
    "m": "2025-05",
    "g": -0.099,
    "dG": -0.133,
    "i": -0.605,
    "r": 1.16,
    "nfci": -0.437,
    "pivot": true,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2025-05",
      "gap": 0
     },
     "claims": {
      "m": "2025-05",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-05",
      "gap": 0
     },
     "dfii5": {
      "m": "2025-05",
      "gap": 0
     },
     "dff": {
      "m": "2025-05",
      "gap": 0
     },
     "nfci": {
      "m": "2025-05",
      "gap": 0
     },
     "t10y3m": {
      "m": "2025-05",
      "gap": 0
     },
     "corePce": {
      "m": "2025-05",
      "gap": 0
     },
     "t5yifr": {
      "m": "2025-05",
      "gap": 0
     },
     "dgs2": {
      "m": "2025-05",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-08",
     "i": "2025-05"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정 + 금리 역전에서 막 플러스로 넘어온 달(겨울 경계)",
    "parts": {
     "cfnai": -0.17,
     "cfnaiZ": -0.089,
     "claims": 229450,
     "claimsImp": -4.32,
     "claimsZ": -0.113,
     "coreCpi": 326.893,
     "pi3": 1.77,
     "pi6": 2.64,
     "pi3Pce": 2.64,
     "pi6Pce": 2.97,
     "iCpi": -0.876,
     "iPce": -0.335,
     "inflationSource": "cpi+pce",
     "corePce": 125.818,
     "coreYoy": 2.77,
     "t5yifr": 2.24,
     "dgs2": 3.92,
     "dgs2Dff": -0.41,
     "dfii5": 1.64,
     "dfii5Z": 1.16,
     "dff": 4.33,
     "dff3": 0,
     "realPolicy": 1.56,
     "t10y3m": 0.06,
     "trough": -1.42
    }
   },
   {
    "m": "2025-06",
    "g": -0.155,
    "dG": -0.056,
    "i": -0.121,
    "r": 1.14,
    "nfci": -0.486,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2025-06",
      "gap": 0
     },
     "claims": {
      "m": "2025-06",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-06",
      "gap": 0
     },
     "dfii5": {
      "m": "2025-06",
      "gap": 0
     },
     "dff": {
      "m": "2025-06",
      "gap": 0
     },
     "nfci": {
      "m": "2025-06",
      "gap": 0
     },
     "t10y3m": {
      "m": "2025-06",
      "gap": 0
     },
     "corePce": {
      "m": "2025-06",
      "gap": 0
     },
     "t5yifr": {
      "m": "2025-06",
      "gap": 0
     },
     "dgs2": {
      "m": "2025-06",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-06",
     "i": "2025-05"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": true,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정 · 근원 CPI와 근원 PCE의 3M−6M 방향이 달라 확정을 유보합니다",
    "parts": {
     "cfnai": -0.24,
     "cfnaiZ": -0.153,
     "claims": 240313,
     "claimsImp": -6.32,
     "claimsZ": -0.157,
     "coreCpi": 327.658,
     "pi3": 2.44,
     "pi6": 2.74,
     "pi3Pce": 3.2,
     "pi6Pce": 3.14,
     "iCpi": -0.301,
     "iPce": 0.059,
     "inflationSource": "cpi+pce",
     "corePce": 126.133,
     "coreYoy": 2.91,
     "t5yifr": 2.27,
     "dgs2": 3.89,
     "dgs2Dff": -0.44,
     "dfii5": 1.64,
     "dfii5Z": 1.14,
     "dff": 4.33,
     "dff3": 0,
     "realPolicy": 1.42,
     "t10y3m": -0.04,
     "trough": -1.42
    }
   },
   {
    "m": "2025-07",
    "g": -0.049,
    "dG": 0.106,
    "i": 0.05,
    "r": 1.007,
    "nfci": -0.511,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2025-07",
      "gap": 0
     },
     "claims": {
      "m": "2025-07",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-07",
      "gap": 0
     },
     "dfii5": {
      "m": "2025-07",
      "gap": 0
     },
     "dff": {
      "m": "2025-07",
      "gap": 0
     },
     "nfci": {
      "m": "2025-07",
      "gap": 0
     },
     "t10y3m": {
      "m": "2025-07",
      "gap": 0
     },
     "corePce": {
      "m": "2025-07",
      "gap": 0
     },
     "t5yifr": {
      "m": "2025-07",
      "gap": 0
     },
     "dgs2": {
      "m": "2025-07",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-06",
     "i": "2025-05"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": true,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정 · 근원 CPI와 근원 PCE의 3M−6M 방향이 달라 확정을 유보합니다",
    "parts": {
     "cfnai": -0.12,
     "cfnaiZ": -0.043,
     "claims": 227375,
     "claimsImp": -2.08,
     "claimsZ": -0.058,
     "coreCpi": 328.682,
     "pi3": 2.74,
     "pi6": 2.51,
     "pi3Pce": 2.7,
     "pi6Pce": 2.84,
     "iCpi": 0.235,
     "iPce": -0.135,
     "inflationSource": "cpi+pce",
     "corePce": 126.363,
     "coreYoy": 3.05,
     "t5yifr": 2.32,
     "dgs2": 3.88,
     "dgs2Dff": -0.45,
     "dfii5": 1.51,
     "dfii5Z": 1.007,
     "dff": 4.33,
     "dff3": 0,
     "realPolicy": 1.28,
     "t10y3m": -0.02,
     "trough": -1.42
    }
   },
   {
    "m": "2025-08",
    "g": -0.029,
    "dG": 0.02,
    "i": 0.436,
    "r": 0.854,
    "nfci": -0.524,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2025-08",
      "gap": 0
     },
     "claims": {
      "m": "2025-08",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-08",
      "gap": 0
     },
     "dfii5": {
      "m": "2025-08",
      "gap": 0
     },
     "dff": {
      "m": "2025-08",
      "gap": 0
     },
     "nfci": {
      "m": "2025-08",
      "gap": 0
     },
     "t10y3m": {
      "m": "2025-08",
      "gap": 0
     },
     "corePce": {
      "m": "2025-08",
      "gap": 0
     },
     "t5yifr": {
      "m": "2025-08",
      "gap": 0
     },
     "dgs2": {
      "m": "2025-08",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-06",
     "i": "2025-08"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2025-06 이후 하강 방향 유지",
    "parts": {
     "cfnai": -0.15,
     "cfnaiZ": -0.069,
     "claims": 225350,
     "claimsImp": 1.8,
     "claimsZ": 0.031,
     "coreCpi": 329.7,
     "pi3": 3.48,
     "pi6": 2.62,
     "pi3Pce": 2.66,
     "pi6Pce": 2.65,
     "iCpi": 0.86,
     "iPce": 0.011,
     "inflationSource": "cpi+pce",
     "corePce": 126.646,
     "coreYoy": 3.11,
     "t5yifr": 2.33,
     "dgs2": 3.7,
     "dgs2Dff": -0.63,
     "dfii5": 1.35,
     "dfii5Z": 0.854,
     "dff": 4.33,
     "dff3": 0,
     "realPolicy": 1.22,
     "t10y3m": -0.04,
     "trough": -1.2
    }
   },
   {
    "m": "2025-09",
    "g": -0.078,
    "dG": -0.049,
    "i": 0.091,
    "r": 0.747,
    "nfci": -0.526,
    "pivot": true,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2025-09",
      "gap": 0
     },
     "claims": {
      "m": "2025-09",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-09",
      "gap": 0
     },
     "dfii5": {
      "m": "2025-09",
      "gap": 0
     },
     "dff": {
      "m": "2025-09",
      "gap": 0
     },
     "nfci": {
      "m": "2025-09",
      "gap": 0
     },
     "t10y3m": {
      "m": "2025-09",
      "gap": 0
     },
     "corePce": {
      "m": "2025-09",
      "gap": 0
     },
     "t5yifr": {
      "m": "2025-09",
      "gap": 0
     },
     "dgs2": {
      "m": "2025-09",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-06",
     "i": "2025-08"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "winter",
    "season": "spring",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": true,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정 + 금리 역전에서 막 플러스로 넘어온 달(겨울 경계) · 근원 CPI와 근원 PCE의 3M−6M 방향이 달라 확정을 유보합니다",
    "parts": {
     "cfnai": -0.23,
     "cfnaiZ": -0.142,
     "claims": 237313,
     "claimsImp": 1.26,
     "claimsZ": 0.019,
     "coreCpi": 330.418,
     "pi3": 3.41,
     "pi6": 2.92,
     "pi3Pce": 2.58,
     "pi6Pce": 2.89,
     "iCpi": 0.488,
     "iPce": -0.307,
     "inflationSource": "cpi+pce",
     "corePce": 126.94,
     "coreYoy": 3.02,
     "t5yifr": 2.32,
     "dgs2": 3.57,
     "dgs2Dff": -0.66,
     "dfii5": 1.24,
     "dfii5Z": 0.747,
     "dff": 4.22,
     "dff3": -0.11,
     "realPolicy": 1.2,
     "t10y3m": 0.05,
     "trough": -0.62
    }
   },
   {
    "m": "2025-10",
    "g": -0.173,
    "dG": -0.095,
    "i": -0.069,
    "r": 0.786,
    "nfci": -0.519,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2025-10",
      "gap": 0
     },
     "claims": {
      "m": "2025-10",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-09",
      "gap": 1
     },
     "dfii5": {
      "m": "2025-10",
      "gap": 0
     },
     "dff": {
      "m": "2025-10",
      "gap": 0
     },
     "nfci": {
      "m": "2025-10",
      "gap": 0
     },
     "t10y3m": {
      "m": "2025-10",
      "gap": 0
     },
     "corePce": {
      "m": "2025-10",
      "gap": 0
     },
     "t5yifr": {
      "m": "2025-10",
      "gap": 0
     },
     "dgs2": {
      "m": "2025-10",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-10",
     "i": "2025-08"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축",
    "parts": {
     "cfnai": -0.39,
     "cfnaiZ": -0.286,
     "claims": 226688,
     "claimsImp": 0.3,
     "claimsZ": -0.003,
     "coreCpi": null,
     "pi3": null,
     "pi6": null,
     "pi3Pce": 2.56,
     "pi6Pce": 2.63,
     "iCpi": null,
     "iPce": -0.069,
     "inflationSource": "pce",
     "corePce": 127.165,
     "coreYoy": null,
     "t5yifr": 2.25,
     "dgs2": 3.52,
     "dgs2Dff": -0.57,
     "dfii5": 1.29,
     "dfii5Z": 0.786,
     "dff": 4.09,
     "dff3": -0.24,
     "realPolicy": null,
     "t10y3m": 0.08,
     "trough": -0.26
    }
   },
   {
    "m": "2025-11",
    "g": -0.155,
    "dG": 0.018,
    "i": -0.551,
    "r": 0.804,
    "nfci": -0.508,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2025-11",
      "gap": 0
     },
     "claims": {
      "m": "2025-11",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-11",
      "gap": 0
     },
     "dfii5": {
      "m": "2025-11",
      "gap": 0
     },
     "dff": {
      "m": "2025-11",
      "gap": 0
     },
     "nfci": {
      "m": "2025-11",
      "gap": 0
     },
     "t10y3m": {
      "m": "2025-11",
      "gap": 0
     },
     "corePce": {
      "m": "2025-11",
      "gap": 0
     },
     "t5yifr": {
      "m": "2025-11",
      "gap": 0
     },
     "dgs2": {
      "m": "2025-11",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-11",
     "i": "2025-11"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "pending",
    "candidate": "winter",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "cfnai": -0.36,
     "cfnaiZ": -0.258,
     "claims": 224450,
     "claimsImp": 0.4,
     "claimsZ": 0,
     "coreCpi": 331.043,
     "pi3": 1.64,
     "pi6": 2.56,
     "pi3Pce": 2.28,
     "pi6Pce": 2.47,
     "iCpi": -0.916,
     "iPce": -0.187,
     "inflationSource": "cpi+pce",
     "corePce": 127.363,
     "coreYoy": 2.6,
     "t5yifr": 2.18,
     "dgs2": 3.55,
     "dgs2Dff": -0.33,
     "dfii5": 1.32,
     "dfii5Z": 0.804,
     "dff": 3.88,
     "dff3": -0.45,
     "realPolicy": 1.28,
     "t10y3m": 0.16,
     "trough": -0.06
    }
   },
   {
    "m": "2025-12",
    "g": -0.053,
    "dG": 0.102,
    "i": -0.415,
    "r": 0.88,
    "nfci": -0.523,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2025-12",
      "gap": 0
     },
     "claims": {
      "m": "2025-12",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-12",
      "gap": 0
     },
     "dfii5": {
      "m": "2025-12",
      "gap": 0
     },
     "dff": {
      "m": "2025-12",
      "gap": 0
     },
     "nfci": {
      "m": "2025-12",
      "gap": 0
     },
     "t10y3m": {
      "m": "2025-12",
      "gap": 0
     },
     "corePce": {
      "m": "2025-12",
      "gap": 0
     },
     "t5yifr": {
      "m": "2025-12",
      "gap": 0
     },
     "dgs2": {
      "m": "2025-12",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-11",
     "i": "2025-12"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "cfnai": -0.28,
     "cfnaiZ": -0.184,
     "claims": 221938,
     "claimsImp": 6.7,
     "claimsZ": 0.143,
     "coreCpi": 331.814,
     "pi3": 1.7,
     "pi6": 2.55,
     "pi3Pce": 2.63,
     "pi6Pce": 2.6,
     "iCpi": -0.852,
     "iPce": 0.021,
     "inflationSource": "cpi+pce",
     "corePce": 127.765,
     "coreYoy": 2.65,
     "t5yifr": 2.21,
     "dgs2": 3.5,
     "dgs2Dff": -0.22,
     "dfii5": 1.42,
     "dfii5Z": 0.88,
     "dff": 3.72,
     "dff3": -0.5,
     "realPolicy": 1.07,
     "t10y3m": 0.46,
     "trough": -0.06
    }
   },
   {
    "m": "2026-01",
    "g": 0.043,
    "dG": 0.096,
    "i": 0.48,
    "r": 0.844,
    "nfci": -0.561,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2026-01",
      "gap": 0
     },
     "claims": {
      "m": "2026-01",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-01",
      "gap": 0
     },
     "dfii5": {
      "m": "2026-01",
      "gap": 0
     },
     "dff": {
      "m": "2026-01",
      "gap": 0
     },
     "nfci": {
      "m": "2026-01",
      "gap": 0
     },
     "t10y3m": {
      "m": "2026-01",
      "gap": 0
     },
     "corePce": {
      "m": "2026-01",
      "gap": 0
     },
     "t5yifr": {
      "m": "2026-01",
      "gap": 0
     },
     "dgs2": {
      "m": "2026-01",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-11",
     "i": "2026-01"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2025-11 이후 하강 방향 유지",
    "parts": {
     "cfnai": -0.13,
     "cfnaiZ": -0.047,
     "claims": 208850,
     "claimsImp": 8.2,
     "claimsZ": 0.176,
     "coreCpi": 332.793,
     "pi3": null,
     "pi6": 2.52,
     "pi3Pce": 3.52,
     "pi6Pce": 3.04,
     "iCpi": null,
     "iPce": 0.48,
     "inflationSource": "pce",
     "corePce": 128.27,
     "coreYoy": 2.51,
     "t5yifr": 2.22,
     "dgs2": 3.54,
     "dgs2Dff": -0.1,
     "dfii5": 1.39,
     "dfii5Z": 0.844,
     "dff": 3.64,
     "dff3": -0.45,
     "realPolicy": 1.13,
     "t10y3m": 0.55,
     "trough": -0.06
    }
   },
   {
    "m": "2026-02",
    "g": 0.083,
    "dG": 0.04,
    "i": 0.844,
    "r": 0.695,
    "nfci": -0.533,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2026-02",
      "gap": 0
     },
     "claims": {
      "m": "2026-02",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-02",
      "gap": 0
     },
     "dfii5": {
      "m": "2026-02",
      "gap": 0
     },
     "dff": {
      "m": "2026-02",
      "gap": 0
     },
     "nfci": {
      "m": "2026-02",
      "gap": 0
     },
     "t10y3m": {
      "m": "2026-02",
      "gap": 0
     },
     "corePce": {
      "m": "2026-02",
      "gap": 0
     },
     "t5yifr": {
      "m": "2026-02",
      "gap": 0
     },
     "dgs2": {
      "m": "2026-02",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-11",
     "i": "2026-02"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2025-11 이후 하강 방향 유지",
    "parts": {
     "cfnai": 0.04,
     "cfnaiZ": 0.108,
     "claims": 218875,
     "claimsImp": 2.52,
     "claimsZ": 0.045,
     "coreCpi": 333.512,
     "pi3": 3.02,
     "pi6": 2.33,
     "pi3Pce": 4.27,
     "pi6Pce": 3.27,
     "iCpi": 0.691,
     "iPce": 0.997,
     "inflationSource": "cpi+pce",
     "corePce": 128.701,
     "coreYoy": 2.47,
     "t5yifr": 2.15,
     "dgs2": 3.47,
     "dgs2Dff": -0.17,
     "dfii5": 1.23,
     "dfii5Z": 0.695,
     "dff": 3.64,
     "dff3": -0.24,
     "realPolicy": 1.17,
     "t10y3m": 0.44,
     "trough": -0.06
    }
   },
   {
    "m": "2026-03",
    "g": 0.097,
    "dG": 0.014,
    "i": 0.642,
    "r": 0.738,
    "nfci": -0.471,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2026-03",
      "gap": 0
     },
     "claims": {
      "m": "2026-03",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-03",
      "gap": 0
     },
     "dfii5": {
      "m": "2026-03",
      "gap": 0
     },
     "dff": {
      "m": "2026-03",
      "gap": 0
     },
     "nfci": {
      "m": "2026-03",
      "gap": 0
     },
     "t10y3m": {
      "m": "2026-03",
      "gap": 0
     },
     "corePce": {
      "m": "2026-03",
      "gap": 0
     },
     "t5yifr": {
      "m": "2026-03",
      "gap": 0
     },
     "dgs2": {
      "m": "2026-03",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-11",
     "i": "2026-03"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2025-11 이후 하강 방향 유지",
    "parts": {
     "cfnai": 0.02,
     "cfnaiZ": 0.089,
     "claims": 210250,
     "claimsImp": 5.41,
     "claimsZ": 0.11,
     "coreCpi": 334.165,
     "pi3": 2.86,
     "pi6": 2.28,
     "pi3Pce": 4.02,
     "pi6Pce": 3.32,
     "iCpi": 0.583,
     "iPce": 0.7,
     "inflationSource": "cpi+pce",
     "corePce": 129.03,
     "coreYoy": 2.6,
     "t5yifr": 2.12,
     "dgs2": 3.71,
     "dgs2Dff": 0.07,
     "dfii5": 1.29,
     "dfii5Z": 0.738,
     "dff": 3.64,
     "dff3": -0.08,
     "realPolicy": 1.04,
     "t10y3m": 0.53,
     "trough": -0.04
    }
   },
   {
    "m": "2026-04",
    "g": 0.071,
    "dG": -0.026,
    "i": 0.017,
    "r": 0.768,
    "nfci": -0.48,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2026-04",
      "gap": 0
     },
     "claims": {
      "m": "2026-04",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-04",
      "gap": 0
     },
     "dfii5": {
      "m": "2026-04",
      "gap": 0
     },
     "dff": {
      "m": "2026-04",
      "gap": 0
     },
     "nfci": {
      "m": "2026-04",
      "gap": 0
     },
     "t10y3m": {
      "m": "2026-04",
      "gap": 0
     },
     "corePce": {
      "m": "2026-04",
      "gap": 0
     },
     "t5yifr": {
      "m": "2026-04",
      "gap": 0
     },
     "dgs2": {
      "m": "2026-04",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-11",
     "i": "2026-03"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2025-11 이후 하강 방향 유지",
    "parts": {
     "cfnai": 0.07,
     "cfnaiZ": 0.133,
     "claims": 209500,
     "claimsImp": -0.31,
     "claimsZ": -0.021,
     "coreCpi": 335.423,
     "pi3": 3.2,
     "pi6": null,
     "pi3Pce": 3.55,
     "pi6Pce": 3.54,
     "iCpi": null,
     "iPce": 0.017,
     "inflationSource": "pce",
     "corePce": 129.395,
     "coreYoy": 2.74,
     "t5yifr": 2.17,
     "dgs2": 3.8,
     "dgs2Dff": 0.16,
     "dfii5": 1.34,
     "dfii5Z": 0.768,
     "dff": 3.64,
     "dff3": 0,
     "realPolicy": 0.9,
     "t10y3m": 0.62,
     "trough": -0.04
    }
   },
   {
    "m": "2026-05",
    "g": 0.071,
    "dG": 0,
    "i": -0.167,
    "r": 0.914,
    "nfci": -0.506,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2026-05",
      "gap": 0
     },
     "claims": {
      "m": "2026-05",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-05",
      "gap": 0
     },
     "dfii5": {
      "m": "2026-05",
      "gap": 0
     },
     "dff": {
      "m": "2026-05",
      "gap": 0
     },
     "nfci": {
      "m": "2026-05",
      "gap": 0
     },
     "t10y3m": {
      "m": "2026-05",
      "gap": 0
     },
     "corePce": {
      "m": "2026-05",
      "gap": 0
     },
     "t5yifr": {
      "m": "2026-05",
      "gap": 0
     },
     "dgs2": {
      "m": "2026-05",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-11",
     "i": "2026-03"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": true,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2025-11 이후 하강 방향 유지 · 근원 CPI와 근원 PCE의 3M−6M 방향이 달라 확정을 유보합니다",
    "parts": {
     "cfnai": -0.03,
     "cfnaiZ": 0.039,
     "claims": 206550,
     "claimsImp": 5.8,
     "claimsZ": 0.119,
     "coreCpi": 336.121,
     "pi3": 3.17,
     "pi6": 3.09,
     "pi3Pce": 3.45,
     "pi6Pce": 3.86,
     "iCpi": 0.075,
     "iPce": -0.41,
     "inflationSource": "cpi+pce",
     "corePce": 129.796,
     "coreYoy": 2.82,
     "t5yifr": 2.27,
     "dgs2": 4,
     "dgs2Dff": 0.37,
     "dfii5": 1.52,
     "dfii5Z": 0.914,
     "dff": 3.63,
     "dff3": -0.01,
     "realPolicy": 0.8,
     "t10y3m": 0.8,
     "trough": -0.04
    }
   },
   {
    "m": "2026-06",
    "g": -0.007,
    "dG": -0.078,
    "i": -0.411,
    "r": 1.177,
    "nfci": -0.506,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2026-06",
      "gap": 0
     },
     "claims": {
      "m": "2026-06",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-06",
      "gap": 0
     },
     "dfii5": {
      "m": "2026-06",
      "gap": 0
     },
     "dff": {
      "m": "2026-06",
      "gap": 0
     },
     "nfci": {
      "m": "2026-06",
      "gap": 0
     },
     "t10y3m": {
      "m": "2026-06",
      "gap": 0
     },
     "corePce": {
      "m": "2026-06",
      "gap": 0
     },
     "t5yifr": {
      "m": "2026-06",
      "gap": 0
     },
     "dgs2": {
      "m": "2026-06",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-11",
     "i": "2026-06"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "cfnai": 0.02,
     "cfnaiZ": 0.083,
     "claims": 222438,
     "claimsImp": -5.63,
     "claimsZ": -0.143,
     "coreCpi": 336.065,
     "pi3": 2.29,
     "pi6": 2.58,
     "pi3Pce": 2.94,
     "pi6Pce": 3.48,
     "iCpi": -0.285,
     "iPce": -0.537,
     "inflationSource": "cpi+pce",
     "corePce": 129.969,
     "coreYoy": 2.57,
     "t5yifr": 2.22,
     "dgs2": 4.11,
     "dgs2Dff": 0.49,
     "dfii5": 1.84,
     "dfii5Z": 1.177,
     "dff": 3.63,
     "dff3": -0.01,
     "realPolicy": 1.06,
     "t10y3m": 0.66,
     "trough": -0.04
    }
   },
   {
    "m": "2026-07",
    "g": 0.036,
    "dG": 0.043,
    "i": -0.689,
    "r": 1.35,
    "nfci": -0.526,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2026-07",
      "gap": 0
     },
     "claims": {
      "m": "2026-07",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-07",
      "gap": 0
     },
     "dfii5": {
      "m": "2026-07",
      "gap": 0
     },
     "dff": {
      "m": "2026-07",
      "gap": 0
     },
     "nfci": {
      "m": "2026-07",
      "gap": 0
     },
     "t10y3m": {
      "m": "2026-07",
      "gap": 0
     },
     "corePce": {
      "m": "2026-07",
      "gap": 0
     },
     "t5yifr": {
      "m": "2026-07",
      "gap": 0
     },
     "dgs2": {
      "m": "2026-07",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-11",
     "i": "2026-07"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "cfnai": 0.02,
     "cfnaiZ": 0.082,
     "claims": 211313,
     "claimsImp": -0.86,
     "claimsZ": -0.033,
     "coreCpi": 336.789,
     "pi3": 1.64,
     "pi6": 2.42,
     "pi3Pce": 2.35,
     "pi6Pce": 2.95,
     "iCpi": -0.777,
     "iPce": -0.601,
     "inflationSource": "cpi+pce",
     "corePce": 130.148,
     "coreYoy": 2.47,
     "t5yifr": 2.23,
     "dgs2": 4.22,
     "dgs2Dff": 0.59,
     "dfii5": 2.07,
     "dfii5Z": 1.35,
     "dff": 3.63,
     "dff3": -0.01,
     "realPolicy": 1.16,
     "t10y3m": 0.73,
     "trough": -0.04
    }
   },
   {
    "m": "2026-08",
    "g": 0.053,
    "dG": 0.017,
    "i": -0.608,
    "r": 1.368,
    "nfci": -0.543,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2026-08",
      "gap": 0
     },
     "claims": {
      "m": "2026-08",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-08",
      "gap": 0
     },
     "dfii5": {
      "m": "2026-08",
      "gap": 0
     },
     "dff": {
      "m": "2026-08",
      "gap": 0
     },
     "nfci": {
      "m": "2026-08",
      "gap": 0
     },
     "t10y3m": {
      "m": "2026-08",
      "gap": 0
     },
     "corePce": {
      "m": "2026-08",
      "gap": 0
     },
     "t5yifr": {
      "m": "2026-08",
      "gap": 0
     },
     "dgs2": {
      "m": "2026-08",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-11",
     "i": "2026-08"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "cfnai": 0.01,
     "cfnaiZ": 0.073,
     "claims": 203250,
     "claimsImp": 1.61,
     "claimsZ": 0.024,
     "coreCpi": 337.765,
     "pi3": 1.97,
     "pi6": 2.57,
     "pi3Pce": 2.2,
     "pi6Pce": 2.82,
     "iCpi": -0.596,
     "iPce": -0.62,
     "inflationSource": "cpi+pce",
     "corePce": 130.505,
     "coreYoy": 2.45,
     "t5yifr": 2.31,
     "dgs2": 4.22,
     "dgs2Dff": 0.59,
     "dfii5": 2.12,
     "dfii5Z": 1.368,
     "dff": 3.63,
     "dff3": 0,
     "realPolicy": 1.18,
     "t10y3m": 0.81,
     "trough": 0.05
    }
   },
   {
    "m": "2026-09",
    "g": 0.12,
    "dG": 0.067,
    "i": 0.292,
    "r": 1.614,
    "nfci": -0.524,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2026-09",
      "value": 1.614
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2026-09",
      "gap": 0
     },
     "claims": {
      "m": "2026-09",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-09",
      "gap": 0
     },
     "dfii5": {
      "m": "2026-09",
      "gap": 0
     },
     "dff": {
      "m": "2026-09",
      "gap": 0
     },
     "nfci": {
      "m": "2026-09",
      "gap": 0
     },
     "t10y3m": {
      "m": "2026-09",
      "gap": 0
     },
     "corePce": {
      "m": "2026-09",
      "gap": 0
     },
     "t5yifr": {
      "m": "2026-09",
      "gap": 0
     },
     "dgs2": {
      "m": "2026-09",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-11",
     "i": "2026-08"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "spring",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "cfnai": 0.01,
     "cfnaiZ": 0.072,
     "claims": 203313,
     "claimsImp": 8.99,
     "claimsZ": 0.192,
     "coreCpi": 338.896,
     "pi3": 3.41,
     "pi6": 2.85,
     "pi3Pce": 2.99,
     "pi6Pce": 2.97,
     "iCpi": 0.561,
     "iPce": 0.022,
     "inflationSource": "cpi+pce",
     "corePce": 130.929,
     "coreYoy": 2.57,
     "t5yifr": 2.34,
     "dgs2": 4.65,
     "dgs2Dff": 0.9,
     "dfii5": 2.44,
     "dfii5Z": 1.614,
     "dff": 3.75,
     "dff3": 0.12,
     "realPolicy": 1.18,
     "t10y3m": 0.9,
     "trough": 0.08
    }
   },
   {
    "m": "2026-10",
    "g": 0.067,
    "dG": -0.053,
    "i": 0.85,
    "r": 1.653,
    "nfci": -0.471,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2026-10",
      "value": 1.653
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "ref": {
     "cfnai": {
      "m": "2026-10",
      "gap": 0
     },
     "claims": {
      "m": "2026-10",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-10",
      "gap": 0
     },
     "dfii5": {
      "m": "2026-10",
      "gap": 0
     },
     "dff": {
      "m": "2026-10",
      "gap": 0
     },
     "nfci": {
      "m": "2026-10",
      "gap": 0
     },
     "t10y3m": {
      "m": "2026-10",
      "gap": 0
     },
     "corePce": {
      "m": "2026-10",
      "gap": 0
     },
     "t5yifr": {
      "m": "2026-10",
      "gap": 0
     },
     "dgs2": {
      "m": "2026-10",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-11",
     "i": "2026-10"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "spring",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2025-11 이후 하강 방향 유지",
    "parts": {
     "cfnai": -0.05,
     "cfnaiZ": 0.017,
     "claims": 197450,
     "claimsImp": 6.79,
     "claimsZ": 0.141,
     "coreCpi": 339.9,
     "pi3": 3.75,
     "pi6": 2.69,
     "pi3Pce": 3.63,
     "pi6Pce": 2.98,
     "iCpi": 1.059,
     "iPce": 0.641,
     "inflationSource": "cpi+pce",
     "corePce": 131.312,
     "coreYoy": null,
     "t5yifr": 2.3,
     "dgs2": 4.74,
     "dgs2Dff": 0.86,
     "dfii5": 2.53,
     "dfii5Z": 1.653,
     "dff": 3.88,
     "dff3": 0.25,
     "realPolicy": null,
     "t10y3m": 0.9,
     "trough": 0.16
    }
   }
  ],
  "latest": {
   "cfnai": {
    "m": "2026-10",
    "v": -0.05
   },
   "claims": {
    "m": "2026-12",
    "v": 191750
   },
   "nfci": {
    "m": "2026-12",
    "v": -0.431
   },
   "dfii5": {
    "m": "2026-12",
    "v": 2.685
   },
   "dff": {
    "m": "2026-12",
    "v": 3.99
   },
   "t10y3m": {
    "m": "2026-12",
    "v": 0.602
   },
   "coreCpi": {
    "m": "2026-10",
    "v": 339.9,
    "pi3": 3.75,
    "pi6": 2.69,
    "i": 1.06,
    "yoy": null
   },
   "corePce": {
    "m": "2026-10",
    "v": 131.312,
    "pi3": 3.63,
    "pi6": 2.98,
    "i": 0.64,
    "yoy": 3.26
   },
   "t5yifr": {
    "m": "2026-12",
    "v": 2.113
   },
   "dgs2": {
    "m": "2026-12",
    "v": 4.787
   }
  },
  "confirm": {
   "indpro": {
    "asOf": "2026-10",
    "level": 102.42,
    "mom3": 0.64,
    "mom6": 1.53,
    "yoy": 1.83,
    "dir": "up",
    "rows": [
     {
      "m": "2026-06",
      "v": 101.95,
      "mom3": 3.17
     },
     {
      "m": "2026-07",
      "v": 102.25,
      "mom3": 2.43
     },
     {
      "m": "2026-08",
      "v": 102.24,
      "mom3": 1.81
     },
     {
      "m": "2026-09",
      "v": 102.82,
      "mom3": 3.44
     },
     {
      "m": "2026-10",
      "v": 102.42,
      "mom3": 0.64
     },
     {
      "m": "2026-11",
      "v": 102.29,
      "mom3": 0.21
     }
    ],
    "scope": "국면 점수·투표에 미반영(참고)",
    "name": "산업생산",
    "unit": "지수(2017=100)",
    "source": "FRED INDPRO"
   },
   "rrsfs": {
    "asOf": "2026-10",
    "level": 221851,
    "mom3": 4.7,
    "mom6": 3.77,
    "yoy": null,
    "dir": "up",
    "rows": [
     {
      "m": "2026-06",
      "v": 220375,
      "mom3": 4.63
     },
     {
      "m": "2026-07",
      "v": 219317,
      "mom3": 2.85
     },
     {
      "m": "2026-08",
      "v": 221620,
      "mom3": 4.87
     },
     {
      "m": "2026-09",
      "v": 221992,
      "mom3": 2.97
     },
     {
      "m": "2026-10",
      "v": 221851,
      "mom3": 4.7
     },
     {
      "m": "2026-11",
      "v": 222048,
      "mom3": 0.77
     }
    ],
    "scope": "국면 점수·투표에 미반영(참고)",
    "name": "실질 소매판매",
    "unit": "백만 달러(연율)",
    "source": "FRED RRSFS"
   },
   "scope": "22라운드 합의 E — 국면 점수·투표에는 넣지 않고 실물 폭만 보여 주는 확인용입니다."
  },
  "recent": [
   {
    "m": "2025-10",
    "season": "spring",
    "raw": "autumn",
    "status": "weak"
   },
   {
    "m": "2025-11",
    "season": "spring",
    "raw": "winter",
    "status": "pending"
   },
   {
    "m": "2025-12",
    "season": "spring",
    "raw": "winter",
    "status": "weak"
   },
   {
    "m": "2026-01",
    "season": "spring",
    "raw": "autumn",
    "status": "weak"
   },
   {
    "m": "2026-02",
    "season": "spring",
    "raw": "autumn",
    "status": "weak"
   },
   {
    "m": "2026-03",
    "season": "spring",
    "raw": "autumn",
    "status": "weak"
   },
   {
    "m": "2026-04",
    "season": "spring",
    "raw": "autumn",
    "status": "weak"
   },
   {
    "m": "2026-05",
    "season": "spring",
    "raw": "autumn",
    "status": "weak"
   },
   {
    "m": "2026-06",
    "season": "spring",
    "raw": "winter",
    "status": "weak"
   },
   {
    "m": "2026-07",
    "season": "spring",
    "raw": "winter",
    "status": "weak"
   },
   {
    "m": "2026-08",
    "season": "spring",
    "raw": "winter",
    "status": "weak"
   },
   {
    "m": "2026-09",
    "season": "spring",
    "raw": "winter",
    "status": "weak"
   },
   {
    "m": "2026-10",
    "season": "spring",
    "raw": "autumn",
    "status": "weak"
   }
  ]
 },
 "kr": {
  "current": {
   "asOf": "2026-10",
   "season": "summer",
   "quadrant": "summer",
   "label": "여름",
   "en": "Mid",
   "grade": "확장",
   "icon": "☀️",
   "phase": "Mid (확장)",
   "color": "#d99b1e",
   "status": "weak",
   "statusLabel": "신호 약함 — 확정 국면 유지",
   "strength": "weak",
   "streak": 0,
   "boundary": null,
   "g": 2.653,
   "dG": -0.347,
   "i": 0.953,
   "r": 0.343,
   "nfci": null,
   "pivot": false,
   "why": "경기 확장 + 물가 재가속 + 신용 미확인(데이터 미연동) · 수출 축 제외로 선행지수 단독 — 제한적 참고(신규 확정 보류)",
   "trigger": "물가 재가속이 꺾여 I ≤ +0.3%p 로 내려오면 '봄', 경기가 꺾여 G ≤ −0.15 가 되면 '가을'입니다.",
   "cond": {
    "gUp": true,
    "gDown": false,
    "pAcc": true,
    "pDec": false,
    "tight": false,
    "pivot": false,
    "gSide": "up",
    "iSide": "up"
   },
   "parts": {
    "leading": 103.7,
    "leadingZ": 2.653,
    "exports": 115409957,
    "exports3m": 111637682,
    "expYoY": 82.34,
    "expZ": 3,
    "leadingMom3": -0.5,
    "coreCpi": 120.73,
    "pi3": 3.24,
    "pi6": 2.29,
    "coreYoy": 2.82,
    "baseRate": 3,
    "baseChange3": 0.25,
    "realPolicy": 0.18,
    "longRate": 4.21,
    "termSpread": 1.21,
    "realZ": 0.343
   },
   "alerts": [],
   "tailInsurance": {
    "enabled": false,
    "nfciAbove": 1,
    "riskCutPp": 10
   },
   "weightClip": 1,
   "alertHistory": [
    {
     "code": "NFCI_STRESS",
     "months": 0,
     "first": null,
     "last": null
    },
    {
     "code": "REAL_RATE_TIGHT",
     "months": 3,
     "first": "2019-09",
     "last": "2024-10"
    }
   ],
   "alertRules": {
    "nfciStress": 1,
    "realRateTight": 1.5
   },
   "inflationConflict": false,
   "inflation": {
    "m": "2026-10",
    "iCpi": null,
    "iPce": null,
    "conflict": false,
    "source": null,
    "weights": {
     "coreCpi": 0.5,
     "corePce": 0.5
    }
   },
   "expectation": null,
   "ratePath": null,
   "refMonths": {
    "cfnai": null,
    "claims": null,
    "coreCpi": {
     "m": "2026-10",
     "gap": 0
    },
    "corePce": null,
    "t5yifr": null,
    "dgs2": null,
    "dfii5": null,
    "dff": null,
    "nfci": null,
    "t10y3m": null,
    "leading": {
     "m": "2026-10",
     "gap": 0
    },
    "exports": {
     "m": "2026-10",
     "gap": 0
    },
    "baseRate": {
     "m": "2026-10",
     "gap": 0
    }
   },
   "staleAxes": [],
   "sideSince": {
    "g": "2026-10",
    "i": "2026-10"
   },
   "gSide": "up",
   "iSide": "up",
   "exportAxisExcluded": true,
   "exportExcludedMonths": 7,
   "exportStreakWarn": true,
   "exportAppliedWeights": {
    "lead": 1,
    "exports": 0
   },
   "creditState": "unknown",
   "display": {
    "baseMonth": "2026-10",
    "confirmedSeason": "summer",
    "confirmedLabel": "여름",
    "confirmedTag": "확정 국면",
    "confirmedRule": "유효·강한 신호 2개월 연속",
    "confirmedSince": "2026-03",
    "monthsSinceConfirmed": 7,
    "candidateSeason": "summer",
    "candidateLabel": "여름",
    "candidateTag": "이번 달 후보",
    "candidateIsConfirmed": true,
    "confirmMonthsRemaining": 0,
    "confirmedIsOfficialRecession": false,
    "similarity": {
     "spring": 15.2,
     "summer": 67.5,
     "autumn": 14.1,
     "winter": 3.2
    },
    "similarityLabel": "유사도",
    "similarityIsProbability": false,
    "similarityNote": "유사도 = 4계절 중심까지의 거리를 정규화한 2축 상대 가중치(발생 확률 아님, 합 100%).",
    "officialRecessionJudgment": false,
    "scopeNote": "이 4계절은 경기(G)와 물가(I) 위치에 붙인 이름이며 공식 경기침체(NBER) 판정이 아닙니다. 겨울은 경기 둔화 + 물가 안정 구간이고, 확정 국면과 이번 달 후보를 따로 표시합니다.",
    "limitedReference": true
   },
   "limitedReference": true,
   "confirmable": false,
   "market": "한국"
  },
  "phase": {
   "angleDeg": 46.4,
   "x": 0.7242,
   "y": 0.2647,
   "ix": 0.953,
   "gy": 1
  },
  "rows": [
   {
    "m": "2021-11",
    "g": 1.348,
    "dG": -0.23,
    "i": 0.833,
    "r": -3,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2021-11",
      "gap": 0
     },
     "exports": {
      "m": "2021-11",
      "gap": 0
     },
     "coreCpi": {
      "m": "2021-11",
      "gap": 0
     },
     "baseRate": {
      "m": "2021-11",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2021-11",
     "i": "2021-11"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "summer",
    "status": "confirmed",
    "candidate": "summer",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 확장 + 물가 재가속 + 신용 미확인(데이터 미연동)",
    "parts": {
     "leading": 100.9,
     "leadingZ": 0.938,
     "exports": 60330542,
     "exports3m": 57301592,
     "expYoY": 24.22,
     "expZ": 1.963,
     "leadingMom3": -1.1,
     "coreCpi": 103.87,
     "pi3": 4.43,
     "pi6": 3.6,
     "coreYoy": 3.78,
     "baseRate": 1,
     "baseChange3": 0.25,
     "realPolicy": -2.78,
     "longRate": 2.36,
     "termSpread": 1.36,
     "realZ": -3
    }
   },
   {
    "m": "2021-12",
    "g": 1.212,
    "dG": -0.136,
    "i": -0.522,
    "r": -3,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2021-12",
      "gap": 0
     },
     "exports": {
      "m": "2021-12",
      "gap": 0
     },
     "coreCpi": {
      "m": "2021-12",
      "gap": 0
     },
     "baseRate": {
      "m": "2021-12",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2021-12",
     "i": "2021-12"
    },
    "gSide": "up",
    "iSide": "down",
    "rawSeason": "spring",
    "season": "summer",
    "status": "pending",
    "candidate": "spring",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 확장 + 물가 재가속 아님",
    "parts": {
     "leading": 100.7,
     "leadingZ": 0.714,
     "exports": 60734117,
     "exports3m": 58908344,
     "expYoY": 24.54,
     "expZ": 1.958,
     "leadingMom3": -0.9,
     "coreCpi": 104.04,
     "pi3": 3.42,
     "pi6": 3.94,
     "coreYoy": 3.7,
     "baseRate": 1,
     "baseChange3": 0.25,
     "realPolicy": -2.7,
     "longRate": 2.19,
     "termSpread": 1.19,
     "realZ": -3
    }
   },
   {
    "m": "2022-01",
    "g": 1.219,
    "dG": 0.007,
    "i": 0.803,
    "r": -2.823,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2022-01",
      "gap": 0
     },
     "exports": {
      "m": "2022-01",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-01",
      "gap": 0
     },
     "baseRate": {
      "m": "2022-01",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-01",
     "i": "2022-01"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "summer",
    "status": "confirmed",
    "candidate": "summer",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 확장 + 물가 재가속 + 신용 미확인(데이터 미연동)",
    "parts": {
     "leading": 100.9,
     "leadingZ": 0.915,
     "exports": 55455376,
     "exports3m": 58840012,
     "expYoY": 21.66,
     "expZ": 1.674,
     "leadingMom3": -0.3,
     "coreCpi": 104.85,
     "pi3": 5.93,
     "pi6": 5.13,
     "coreYoy": 3.77,
     "baseRate": 1.25,
     "baseChange3": 0.5,
     "realPolicy": -2.52,
     "longRate": 2.49,
     "termSpread": 1.24,
     "realZ": -2.823
    }
   },
   {
    "m": "2022-02",
    "g": 0.957,
    "dG": -0.262,
    "i": 0.839,
    "r": -2.726,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2022-02",
      "gap": 0
     },
     "exports": {
      "m": "2022-02",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-02",
      "gap": 0
     },
     "baseRate": {
      "m": "2022-02",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-02",
     "i": "2022-02"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "summer",
    "status": "confirmed",
    "candidate": "summer",
    "streak": 2,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 확장 + 물가 재가속 + 신용 미확인(데이터 미연동)",
    "parts": {
     "leading": 100.7,
     "leadingZ": 0.692,
     "exports": 54155835,
     "exports3m": 56781776,
     "expYoY": 18.26,
     "expZ": 1.356,
     "leadingMom3": -0.2,
     "coreCpi": 105.42,
     "pi3": 6.1,
     "pi6": 5.26,
     "coreYoy": 3.78,
     "baseRate": 1.25,
     "baseChange3": 0.25,
     "realPolicy": -2.53,
     "longRate": 2.69,
     "termSpread": 1.44,
     "realZ": -2.726
    }
   },
   {
    "m": "2022-03",
    "g": 0.826,
    "dG": -0.131,
    "i": 2.398,
    "r": -2.996,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2022-03",
      "gap": 0
     },
     "exports": {
      "m": "2022-03",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-03",
      "gap": 0
     },
     "baseRate": {
      "m": "2022-03",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-03",
     "i": "2022-03"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "summer",
    "status": "confirmed",
    "candidate": "summer",
    "streak": 3,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 확장 + 물가 재가속 + 신용 미확인(데이터 미연동)",
    "parts": {
     "leading": 100.5,
     "leadingZ": 0.475,
     "exports": 63786835,
     "exports3m": 57799349,
     "expYoY": 18.44,
     "expZ": 1.353,
     "leadingMom3": -0.2,
     "coreCpi": 106.1,
     "pi3": 8.16,
     "pi6": 5.76,
     "coreYoy": 4.18,
     "baseRate": 1.25,
     "baseChange3": 0.25,
     "realPolicy": -2.93,
     "longRate": 2.78,
     "termSpread": 1.53,
     "realZ": -2.996
    }
   },
   {
    "m": "2022-04",
    "g": 0.66,
    "dG": -0.166,
    "i": 0.923,
    "r": -3,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2022-04",
      "gap": 0
     },
     "exports": {
      "m": "2022-04",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-04",
      "gap": 0
     },
     "baseRate": {
      "m": "2022-04",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-04",
     "i": "2022-04"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "summer",
    "status": "confirmed",
    "candidate": "summer",
    "streak": 4,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 확장 + 물가 재가속 + 신용 미확인(데이터 미연동)",
    "parts": {
     "leading": 100.3,
     "leadingZ": 0.265,
     "exports": 57842816,
     "exports3m": 58595162,
     "expYoY": 17.48,
     "expZ": 1.253,
     "leadingMom3": -0.6,
     "coreCpi": 106.83,
     "pi3": 7.77,
     "pi6": 6.85,
     "coreYoy": 4.76,
     "baseRate": 1.5,
     "baseChange3": 0.25,
     "realPolicy": -3.26,
     "longRate": 3.22,
     "termSpread": 1.72,
     "realZ": -3
    }
   },
   {
    "m": "2022-05",
    "g": 0.788,
    "dG": 0.128,
    "i": 1.017,
    "r": -3,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2022-05",
      "gap": 0
     },
     "exports": {
      "m": "2022-05",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-05",
      "gap": 0
     },
     "baseRate": {
      "m": "2022-05",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-05",
     "i": "2022-05"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "summer",
    "status": "confirmed",
    "candidate": "summer",
    "streak": 5,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 확장 + 물가 재가속 + 신용 미확인(데이터 미연동)",
    "parts": {
     "leading": 100.5,
     "leadingZ": 0.476,
     "exports": 61591326,
     "exports3m": 61073659,
     "expYoY": 17.72,
     "expZ": 1.255,
     "leadingMom3": -0.2,
     "coreCpi": 107.5,
     "pi3": 8.13,
     "pi6": 7.11,
     "coreYoy": 5.34,
     "baseRate": 1.75,
     "baseChange3": 0.5,
     "realPolicy": -3.59,
     "longRate": 3.3,
     "termSpread": 1.55,
     "realZ": -3
    }
   },
   {
    "m": "2022-06",
    "g": 0.686,
    "dG": -0.102,
    "i": 0.018,
    "r": -3,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2022-06",
      "gap": 0
     },
     "exports": {
      "m": "2022-06",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-06",
      "gap": 0
     },
     "baseRate": {
      "m": "2022-06",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-06",
     "i": "2022-05"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "summer",
    "status": "weak",
    "candidate": "summer",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 확장 + 물가 재가속 + 신용 미확인(데이터 미연동)",
    "parts": {
     "leading": 100.6,
     "leadingZ": 0.578,
     "exports": 57679934,
     "exports3m": 59038025,
     "expYoY": 13.01,
     "expZ": 0.847,
     "leadingMom3": 0.1,
     "coreCpi": 108.21,
     "pi3": 8.2,
     "pi6": 8.18,
     "coreYoy": 6.04,
     "baseRate": 1.75,
     "baseChange3": 0.5,
     "realPolicy": -4.29,
     "longRate": 3.64,
     "termSpread": 1.89,
     "realZ": -3
    }
   },
   {
    "m": "2022-07",
    "g": 0.442,
    "dG": -0.244,
    "i": -0.232,
    "r": -3,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2022-07",
      "gap": 0
     },
     "exports": {
      "m": "2022-07",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-07",
      "gap": 0
     },
     "baseRate": {
      "m": "2022-07",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-07",
     "i": "2022-05"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "summer",
    "status": "weak",
    "candidate": "summer",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 확장 + 물가 재가속 + 신용 미확인(데이터 미연동)",
    "parts": {
     "leading": 100.3,
     "leadingZ": 0.261,
     "exports": 60241774,
     "exports3m": 59837678,
     "expYoY": 11.52,
     "expZ": 0.714,
     "leadingMom3": 0,
     "coreCpi": 108.73,
     "pi3": 7.31,
     "pi6": 7.54,
     "coreYoy": 6.33,
     "baseRate": 2.25,
     "baseChange3": 0.75,
     "realPolicy": -4.08,
     "longRate": 3.3,
     "termSpread": 1.05,
     "realZ": -3
    }
   },
   {
    "m": "2022-08",
    "g": 0.156,
    "dG": -0.286,
    "i": -1.911,
    "r": -2.511,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2022-08",
      "gap": 0
     },
     "exports": {
      "m": "2022-08",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-08",
      "gap": 0
     },
     "baseRate": {
      "m": "2022-08",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-08",
     "i": "2022-08"
    },
    "gSide": "up",
    "iSide": "down",
    "rawSeason": "spring",
    "season": "summer",
    "status": "pending",
    "candidate": "spring",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 확장 + 물가 재가속 아님",
    "parts": {
     "leading": 100.1,
     "leadingZ": 0.049,
     "exports": 56605950,
     "exports3m": 58175886,
     "expYoY": 6.81,
     "expZ": 0.317,
     "leadingMom3": -0.4,
     "coreCpi": 108.63,
     "pi3": 4.27,
     "pi6": 6.18,
     "coreYoy": 5.72,
     "baseRate": 2.5,
     "baseChange3": 0.75,
     "realPolicy": -3.22,
     "longRate": 3.32,
     "termSpread": 0.82,
     "realZ": -2.511
    }
   },
   {
    "m": "2022-09",
    "g": 0.117,
    "dG": -0.039,
    "i": -2.919,
    "r": -2.255,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2022-09",
      "gap": 0
     },
     "exports": {
      "m": "2022-09",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-09",
      "gap": 0
     },
     "baseRate": {
      "m": "2022-09",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-08",
     "i": "2022-09"
    },
    "gSide": "up",
    "iSide": "down",
    "rawSeason": "spring",
    "season": "summer",
    "status": "weak",
    "candidate": "spring",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 확장 + 물가 재가속 아님",
    "parts": {
     "leading": 100.1,
     "leadingZ": 0.045,
     "exports": 57176300,
     "exports3m": 58008008,
     "expYoY": 5.76,
     "expZ": 0.224,
     "leadingMom3": -0.5,
     "coreCpi": 108.82,
     "pi3": 2.27,
     "pi6": 5.19,
     "coreYoy": 5.48,
     "baseRate": 2.5,
     "baseChange3": 0.75,
     "realPolicy": -2.98,
     "longRate": 3.9,
     "termSpread": 1.4,
     "realZ": -2.255
    }
   },
   {
    "m": "2022-10",
    "g": -0.113,
    "dG": -0.23,
    "i": -2.818,
    "r": -1.928,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2022-10",
      "gap": 0
     },
     "exports": {
      "m": "2022-10",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-10",
      "gap": 0
     },
     "baseRate": {
      "m": "2022-10",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-08",
     "i": "2022-10"
    },
    "gSide": "up",
    "iSide": "down",
    "rawSeason": "spring",
    "season": "summer",
    "status": "weak",
    "candidate": "spring",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 확장 + 물가 재가속 아님",
    "parts": {
     "leading": 100,
     "leadingZ": -0.067,
     "exports": 52428092,
     "exports3m": 55403447,
     "expYoY": 0.89,
     "expZ": -0.183,
     "leadingMom3": -0.3,
     "coreCpi": 109.16,
     "pi3": 1.59,
     "pi6": 4.41,
     "coreYoy": 5.62,
     "baseRate": 3,
     "baseChange3": 0.75,
     "realPolicy": -2.62,
     "longRate": 4.27,
     "termSpread": 1.27,
     "realZ": -1.928
    }
   },
   {
    "m": "2022-11",
    "g": -0.538,
    "dG": -0.425,
    "i": -1.312,
    "r": -1.265,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2022-11",
      "gap": 0
     },
     "exports": {
      "m": "2022-11",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-11",
      "gap": 0
     },
     "baseRate": {
      "m": "2022-11",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-11",
     "i": "2022-11"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "summer",
    "status": "pending",
    "candidate": "winter",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 99.7,
     "leadingZ": -0.389,
     "exports": 51771855,
     "exports3m": 53792082,
     "expYoY": -6.12,
     "expZ": -0.761,
     "leadingMom3": -0.4,
     "coreCpi": 109.07,
     "pi3": 1.63,
     "pi6": 2.94,
     "coreYoy": 5.01,
     "baseRate": 3.25,
     "baseChange3": 0.75,
     "realPolicy": -1.76,
     "longRate": 3.92,
     "termSpread": 0.67,
     "realZ": -1.265
    }
   },
   {
    "m": "2022-12",
    "g": -1.045,
    "dG": -0.507,
    "i": -0.323,
    "r": -1.25,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2022-12",
      "gap": 0
     },
     "exports": {
      "m": "2022-12",
      "gap": 0
     },
     "coreCpi": {
      "m": "2022-12",
      "gap": 0
     },
     "baseRate": {
      "m": "2022-12",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2022-12",
     "i": "2022-12"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "winter",
    "status": "confirmed",
    "candidate": "winter",
    "streak": 2,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 99.1,
     "leadingZ": -1.026,
     "exports": 54848666,
     "exports3m": 53016204,
     "expYoY": -10,
     "expZ": -1.072,
     "leadingMom3": -1,
     "coreCpi": 109.26,
     "pi3": 1.63,
     "pi6": 1.95,
     "coreYoy": 5.02,
     "baseRate": 3.25,
     "baseChange3": 0.75,
     "realPolicy": -1.77,
     "longRate": 3.54,
     "termSpread": 0.29,
     "realZ": -1.25
    }
   },
   {
    "m": "2023-01",
    "g": -1.273,
    "dG": -0.228,
    "i": 0.896,
    "r": -1.022,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2023-01",
      "gap": 0
     },
     "exports": {
      "m": "2023-01",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-01",
      "gap": 0
     },
     "baseRate": {
      "m": "2023-01",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-01",
     "i": "2023-01"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "winter",
    "status": "pending",
    "candidate": "autumn",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 재가속 — 실질금리 긴축은 아직 미확인",
    "parts": {
     "leading": 98.9,
     "leadingZ": -1.232,
     "exports": 46339145,
     "exports3m": 50986555,
     "expYoY": -13.35,
     "expZ": -1.334,
     "leadingMom3": -1.1,
     "coreCpi": 110.07,
     "pi3": 3.38,
     "pi6": 2.48,
     "coreYoy": 4.98,
     "baseRate": 3.5,
     "baseChange3": 0.5,
     "realPolicy": -1.48,
     "longRate": 3.41,
     "termSpread": -0.09,
     "realZ": -1.022
    }
   },
   {
    "m": "2023-02",
    "g": -1.444,
    "dG": -0.171,
    "i": 1.547,
    "r": -0.778,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2023-02",
      "gap": 0
     },
     "exports": {
      "m": "2023-02",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-02",
      "gap": 0
     },
     "baseRate": {
      "m": "2023-02",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-02",
     "i": "2023-02"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "autumn",
    "status": "confirmed",
    "candidate": "autumn",
    "streak": 2,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 재가속 — 실질금리 긴축은 아직 미확인",
    "parts": {
     "leading": 98.5,
     "leadingZ": -1.644,
     "exports": 49994593,
     "exports3m": 50394135,
     "expYoY": -11.25,
     "expZ": -1.143,
     "leadingMom3": -1.2,
     "coreCpi": 110.33,
     "pi3": 4.7,
     "pi6": 3.15,
     "coreYoy": 4.66,
     "baseRate": 3.5,
     "baseChange3": 0.25,
     "realPolicy": -1.16,
     "longRate": 3.45,
     "termSpread": -0.05,
     "realZ": -0.778
    }
   },
   {
    "m": "2023-03",
    "g": -1.537,
    "dG": -0.093,
    "i": 1.544,
    "r": -0.416,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2023-03",
      "gap": 0
     },
     "exports": {
      "m": "2023-03",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-03",
      "gap": 0
     },
     "baseRate": {
      "m": "2023-03",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-03",
     "i": "2023-03"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "autumn",
    "status": "confirmed",
    "candidate": "autumn",
    "streak": 3,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 재가속 — 실질금리 긴축은 아직 미확인",
    "parts": {
     "leading": 98.4,
     "leadingZ": -1.725,
     "exports": 54882484,
     "exports3m": 50405407,
     "expYoY": -12.79,
     "expZ": -1.256,
     "leadingMom3": -0.7,
     "coreCpi": 110.52,
     "pi3": 4.69,
     "pi6": 3.15,
     "coreYoy": 4.17,
     "baseRate": 3.5,
     "baseChange3": 0.25,
     "realPolicy": -0.67,
     "longRate": 3.45,
     "termSpread": -0.05,
     "realZ": -0.416
    }
   },
   {
    "m": "2023-04",
    "g": -1.682,
    "dG": -0.145,
    "i": -0.403,
    "r": -0.063,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2023-04",
      "gap": 0
     },
     "exports": {
      "m": "2023-04",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-04",
      "gap": 0
     },
     "baseRate": {
      "m": "2023-04",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-04",
     "i": "2023-04"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "autumn",
    "status": "pending",
    "candidate": "winter",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 98.1,
     "leadingZ": -2.007,
     "exports": 49430879,
     "exports3m": 51435985,
     "expYoY": -12.22,
     "expZ": -1.193,
     "leadingMom3": -0.8,
     "coreCpi": 110.77,
     "pi3": 2.57,
     "pi6": 2.97,
     "coreYoy": 3.69,
     "baseRate": 3.5,
     "baseChange3": 0,
     "realPolicy": -0.19,
     "longRate": 3.32,
     "termSpread": -0.18,
     "realZ": -0.063
    }
   },
   {
    "m": "2023-05",
    "g": -1.608,
    "dG": 0.074,
    "i": -0.881,
    "r": 0.168,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2023-05",
      "gap": 0
     },
     "exports": {
      "m": "2023-05",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-05",
      "gap": 0
     },
     "baseRate": {
      "m": "2023-05",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-05",
     "i": "2023-05"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "winter",
    "status": "confirmed",
    "candidate": "winter",
    "streak": 2,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 98.3,
     "leadingZ": -1.763,
     "exports": 52054195,
     "exports3m": 52122519,
     "expYoY": -14.66,
     "expZ": -1.375,
     "leadingMom3": -0.2,
     "coreCpi": 111.13,
     "pi3": 2.93,
     "pi6": 3.81,
     "coreYoy": 3.38,
     "baseRate": 3.5,
     "baseChange3": 0,
     "realPolicy": 0.12,
     "longRate": 3.4,
     "termSpread": -0.1,
     "realZ": 0.168
    }
   },
   {
    "m": "2023-06",
    "g": -1.318,
    "dG": 0.29,
    "i": -1.172,
    "r": 0.645,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2023-06",
      "gap": 0
     },
     "exports": {
      "m": "2023-06",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-06",
      "gap": 0
     },
     "baseRate": {
      "m": "2023-06",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-06",
     "i": "2023-06"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "winter",
    "status": "confirmed",
    "candidate": "winter",
    "streak": 3,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 98.6,
     "leadingZ": -1.432,
     "exports": 54297754,
     "exports3m": 51927609,
     "expYoY": -12.04,
     "expZ": -1.148,
     "leadingMom3": 0.2,
     "coreCpi": 111.16,
     "pi3": 2.34,
     "pi6": 3.51,
     "coreYoy": 2.73,
     "baseRate": 3.5,
     "baseChange3": 0,
     "realPolicy": 0.77,
     "longRate": 3.61,
     "termSpread": 0.11,
     "realZ": 0.645
    }
   },
   {
    "m": "2023-07",
    "g": -1.141,
    "dG": 0.177,
    "i": -0.338,
    "r": 0.924,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2023-07",
      "gap": 0
     },
     "exports": {
      "m": "2023-07",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-07",
      "gap": 0
     },
     "baseRate": {
      "m": "2023-07",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-07",
     "i": "2023-07"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "winter",
    "status": "confirmed",
    "candidate": "winter",
    "streak": 4,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 98.9,
     "leadingZ": -1.114,
     "exports": 50457776,
     "exports3m": 52269908,
     "expYoY": -12.65,
     "expZ": -1.181,
     "leadingMom3": 0.8,
     "coreCpi": 111.29,
     "pi3": 1.89,
     "pi6": 2.23,
     "coreYoy": 2.35,
     "baseRate": 3.5,
     "baseChange3": 0,
     "realPolicy": 1.15,
     "longRate": 3.68,
     "termSpread": 0.18,
     "realZ": 0.924
    }
   },
   {
    "m": "2023-08",
    "g": -1.11,
    "dG": 0.031,
    "i": 0.638,
    "r": 0.193,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2023-08",
      "gap": 0
     },
     "exports": {
      "m": "2023-08",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-08",
      "gap": 0
     },
     "baseRate": {
      "m": "2023-08",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-08",
     "i": "2023-08"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "winter",
    "status": "pending",
    "candidate": "autumn",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 재가속 — 실질금리 긴축은 아직 미확인",
    "parts": {
     "leading": 98.8,
     "leadingZ": -1.201,
     "exports": 51994074,
     "exports3m": 52249868,
     "expYoY": -10.19,
     "expZ": -0.972,
     "leadingMom3": 0.5,
     "coreCpi": 112.28,
     "pi3": 4.2,
     "pi6": 3.57,
     "coreYoy": 3.36,
     "baseRate": 3.5,
     "baseChange3": 0,
     "realPolicy": 0.14,
     "longRate": 3.86,
     "termSpread": 0.36,
     "realZ": 0.193
    }
   },
   {
    "m": "2023-09",
    "g": -1.081,
    "dG": 0.029,
    "i": 1.961,
    "r": -0.048,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2023-09",
      "gap": 0
     },
     "exports": {
      "m": "2023-09",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-09",
      "gap": 0
     },
     "baseRate": {
      "m": "2023-09",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-09",
     "i": "2023-09"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "autumn",
    "status": "confirmed",
    "candidate": "autumn",
    "streak": 2,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 재가속 — 실질금리 긴축은 아직 미확인",
    "parts": {
     "leading": 98.8,
     "leadingZ": -1.186,
     "exports": 54650691,
     "exports3m": 52367514,
     "expYoY": -9.72,
     "expZ": -0.924,
     "leadingMom3": 0.2,
     "coreCpi": 112.85,
     "pi3": 6.22,
     "pi6": 4.26,
     "coreYoy": 3.7,
     "baseRate": 3.5,
     "baseChange3": 0,
     "realPolicy": -0.2,
     "longRate": 3.95,
     "termSpread": 0.45,
     "realZ": -0.048
    }
   },
   {
    "m": "2023-10",
    "g": -0.735,
    "dG": 0.346,
    "i": 2.744,
    "r": -0.088,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2023-10",
      "gap": 0
     },
     "exports": {
      "m": "2023-10",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-10",
      "gap": 0
     },
     "baseRate": {
      "m": "2023-10",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-10",
     "i": "2023-10"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "autumn",
    "status": "confirmed",
    "candidate": "autumn",
    "streak": 3,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 재가속 — 실질금리 긴축은 아직 미확인",
    "parts": {
     "leading": 99,
     "leadingZ": -0.977,
     "exports": 54989950,
     "exports3m": 53878238,
     "expYoY": -2.75,
     "expZ": -0.372,
     "leadingMom3": 0.1,
     "coreCpi": 113.27,
     "pi3": 7.31,
     "pi6": 4.56,
     "coreYoy": 3.77,
     "baseRate": 3.5,
     "baseChange3": 0,
     "realPolicy": -0.27,
     "longRate": 4.27,
     "termSpread": 0.77,
     "realZ": -0.088
    }
   },
   {
    "m": "2023-11",
    "g": -0.51,
    "dG": 0.225,
    "i": -1.376,
    "r": 0.26,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2023-11",
      "gap": 0
     },
     "exports": {
      "m": "2023-11",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-11",
      "gap": 0
     },
     "baseRate": {
      "m": "2023-11",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-11",
     "i": "2023-11"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "autumn",
    "status": "pending",
    "candidate": "winter",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 99.1,
     "leadingZ": -0.87,
     "exports": 55561090,
     "exports3m": 55067244,
     "expYoY": 2.37,
     "expZ": 0.03,
     "leadingMom3": 0.3,
     "coreCpi": 112.68,
     "pi3": 1.43,
     "pi6": 2.81,
     "coreYoy": 3.31,
     "baseRate": 3.5,
     "baseChange3": 0,
     "realPolicy": 0.19,
     "longRate": 3.89,
     "termSpread": 0.39,
     "realZ": 0.26
    }
   },
   {
    "m": "2023-12",
    "g": -0.285,
    "dG": 0.225,
    "i": -3.269,
    "r": 0.364,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2023-12",
      "gap": 0
     },
     "exports": {
      "m": "2023-12",
      "gap": 0
     },
     "coreCpi": {
      "m": "2023-12",
      "gap": 0
     },
     "baseRate": {
      "m": "2023-12",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2023-12",
     "i": "2023-12"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "winter",
    "status": "confirmed",
    "candidate": "winter",
    "streak": 2,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 99.3,
     "leadingZ": -0.668,
     "exports": 57573193,
     "exports3m": 56041411,
     "expYoY": 5.71,
     "expZ": 0.289,
     "leadingMom3": 0.5,
     "coreCpi": 112.73,
     "pi3": -0.42,
     "pi6": 2.84,
     "coreYoy": 3.18,
     "baseRate": 3.5,
     "baseChange3": 0,
     "realPolicy": 0.32,
     "longRate": 3.42,
     "termSpread": -0.08,
     "realZ": 0.364
    }
   },
   {
    "m": "2024-01",
    "g": -0.157,
    "dG": 0.128,
    "i": -3.76,
    "r": 0.638,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2024-01",
      "gap": 0
     },
     "exports": {
      "m": "2024-01",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-01",
      "gap": 0
     },
     "baseRate": {
      "m": "2024-01",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-01",
     "i": "2024-01"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "winter",
    "status": "confirmed",
    "candidate": "winter",
    "streak": 3,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 99.3,
     "leadingZ": -0.661,
     "exports": 54709823,
     "exports3m": 55948035,
     "expYoY": 9.73,
     "expZ": 0.6,
     "leadingMom3": 0.3,
     "coreCpi": 113.17,
     "pi3": -0.35,
     "pi6": 3.41,
     "coreYoy": 2.82,
     "baseRate": 3.5,
     "baseChange3": 0,
     "realPolicy": 0.68,
     "longRate": 3.35,
     "termSpread": -0.15,
     "realZ": 0.638
    }
   },
   {
    "m": "2024-02",
    "g": -0.129,
    "dG": 0.028,
    "i": 1.273,
    "r": 0.415,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2024-02",
      "gap": 0
     },
     "exports": {
      "m": "2024-02",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-02",
      "gap": 0
     },
     "baseRate": {
      "m": "2024-02",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-01",
     "i": "2024-02"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "winter",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 — 실질금리 긴축은 아직 미확인 · 경기 G 중립(±0.15 안), 2024-01 이후 하강 방향 유지",
    "parts": {
     "leading": 99.4,
     "leadingZ": -0.559,
     "exports": 52076390,
     "exports3m": 54786469,
     "expYoY": 8.72,
     "expZ": 0.516,
     "leadingMom3": 0.3,
     "coreCpi": 113.78,
     "pi3": 3.96,
     "pi6": 2.69,
     "coreYoy": 3.13,
     "baseRate": 3.5,
     "baseChange3": 0,
     "realPolicy": 0.37,
     "longRate": 3.43,
     "termSpread": -0.07,
     "realZ": 0.415
    }
   },
   {
    "m": "2024-03",
    "g": -0.151,
    "dG": -0.022,
    "i": 2.441,
    "r": 0.447,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2024-03",
      "gap": 0
     },
     "exports": {
      "m": "2024-03",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-03",
      "gap": 0
     },
     "baseRate": {
      "m": "2024-03",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-03",
     "i": "2024-03"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "winter",
    "status": "pending",
    "candidate": "autumn",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 재가속 — 실질금리 긴축은 아직 미확인",
    "parts": {
     "leading": 99.4,
     "leadingZ": -0.556,
     "exports": 56518309,
     "exports3m": 54434841,
     "expYoY": 7.99,
     "expZ": 0.455,
     "leadingMom3": 0.1,
     "coreCpi": 113.95,
     "pi3": 4.4,
     "pi6": 1.96,
     "coreYoy": 3.1,
     "baseRate": 3.5,
     "baseChange3": 0,
     "realPolicy": 0.4,
     "longRate": 3.39,
     "termSpread": -0.11,
     "realZ": 0.447
    }
   },
   {
    "m": "2024-04",
    "g": -0.073,
    "dG": 0.078,
    "i": 1.691,
    "r": 0.589,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2024-04",
      "gap": 0
     },
     "exports": {
      "m": "2024-04",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-04",
      "gap": 0
     },
     "baseRate": {
      "m": "2024-04",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-03",
     "i": "2024-04"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "winter",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2024-03 이후 하강 방향 유지",
    "parts": {
     "leading": 99.6,
     "leadingZ": -0.359,
     "exports": 56148299,
     "exports3m": 54914333,
     "expYoY": 6.76,
     "expZ": 0.356,
     "leadingMom3": 0.3,
     "coreCpi": 114.01,
     "pi3": 3,
     "pi6": 1.31,
     "coreYoy": 2.92,
     "baseRate": 3.5,
     "baseChange3": 0,
     "realPolicy": 0.58,
     "longRate": 3.57,
     "termSpread": 0.07,
     "realZ": 0.589
    }
   },
   {
    "m": "2024-05",
    "g": 0,
    "dG": 0.073,
    "i": -1.407,
    "r": 0.78,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2024-05",
      "gap": 0
     },
     "exports": {
      "m": "2024-05",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-05",
      "gap": 0
     },
     "baseRate": {
      "m": "2024-05",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-03",
     "i": "2024-05"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "winter",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 99.6,
     "leadingZ": -0.359,
     "exports": 58020557,
     "exports3m": 56895722,
     "expYoY": 9.16,
     "expZ": 0.539,
     "leadingMom3": 0.2,
     "coreCpi": 114.1,
     "pi3": 1.13,
     "pi6": 2.54,
     "coreYoy": 2.67,
     "baseRate": 3.5,
     "baseChange3": 0,
     "realPolicy": 0.83,
     "longRate": 3.53,
     "termSpread": 0.03,
     "realZ": 0.78
    }
   },
   {
    "m": "2024-06",
    "g": 0.085,
    "dG": 0.085,
    "i": -2.365,
    "r": 0.976,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2024-06",
      "gap": 0
     },
     "exports": {
      "m": "2024-06",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-06",
      "gap": 0
     },
     "baseRate": {
      "m": "2024-06",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-03",
     "i": "2024-06"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "winter",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 99.7,
     "leadingZ": -0.263,
     "exports": 57341634,
     "exports3m": 57170163,
     "expYoY": 10.1,
     "expZ": 0.608,
     "leadingMom3": 0.3,
     "coreCpi": 113.84,
     "pi3": -0.39,
     "pi6": 1.98,
     "coreYoy": 2.41,
     "baseRate": 3.5,
     "baseChange3": 0,
     "realPolicy": 1.09,
     "longRate": 3.34,
     "termSpread": -0.16,
     "realZ": 0.976
    }
   },
   {
    "m": "2024-07",
    "g": -0.031,
    "dG": -0.116,
    "i": -1.282,
    "r": 0.868,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2024-07",
      "gap": 0
     },
     "exports": {
      "m": "2024-07",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-07",
      "gap": 0
     },
     "baseRate": {
      "m": "2024-07",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-03",
     "i": "2024-07"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "winter",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 99.5,
     "leadingZ": -0.459,
     "exports": 57458788,
     "exports3m": 57606993,
     "expYoY": 10.21,
     "expZ": 0.611,
     "leadingMom3": -0.1,
     "coreCpi": 114.13,
     "pi3": 0.42,
     "pi6": 1.7,
     "coreYoy": 2.55,
     "baseRate": 3.5,
     "baseChange3": 0,
     "realPolicy": 0.95,
     "longRate": 3.17,
     "termSpread": -0.33,
     "realZ": 0.868
    }
   },
   {
    "m": "2024-08",
    "g": -0.098,
    "dG": -0.067,
    "i": 0.211,
    "r": 1.273,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2024-08",
      "gap": 0
     },
     "exports": {
      "m": "2024-08",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-08",
      "gap": 0
     },
     "baseRate": {
      "m": "2024-08",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-03",
     "i": "2024-07"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "winter",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 99.4,
     "leadingZ": -0.557,
     "exports": 57642924,
     "exports3m": 57481115,
     "expYoY": 10.01,
     "expZ": 0.59,
     "leadingMom3": -0.2,
     "coreCpi": 114.54,
     "pi3": 1.55,
     "pi6": 1.34,
     "coreYoy": 2.01,
     "baseRate": 3.5,
     "baseChange3": 0,
     "realPolicy": 1.49,
     "longRate": 3,
     "termSpread": -0.5,
     "realZ": 1.273
    }
   },
   {
    "m": "2024-09",
    "g": -0.142,
    "dG": -0.044,
    "i": 1.644,
    "r": 1.57,
    "nfci": null,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2024-09",
      "value": 1.57
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2024-09",
      "gap": 0
     },
     "exports": {
      "m": "2024-09",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-09",
      "gap": 0
     },
     "baseRate": {
      "m": "2024-09",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-03",
     "i": "2024-09"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "winter",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2024-03 이후 하강 방향 유지",
    "parts": {
     "leading": 99.3,
     "leadingZ": -0.652,
     "exports": 58544693,
     "exports3m": 57882135,
     "expYoY": 10.53,
     "expZ": 0.624,
     "leadingMom3": -0.4,
     "coreCpi": 114.65,
     "pi3": 2.88,
     "pi6": 1.23,
     "coreYoy": 1.6,
     "baseRate": 3.5,
     "baseChange3": 0,
     "realPolicy": 1.9,
     "longRate": 3.01,
     "termSpread": -0.49,
     "realZ": 1.57
    }
   },
   {
    "m": "2024-10",
    "g": -0.294,
    "dG": -0.152,
    "i": 0.781,
    "r": 1.629,
    "nfci": null,
    "pivot": false,
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2024-10",
      "value": 1.629
     }
    ],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2024-10",
      "gap": 0
     },
     "exports": {
      "m": "2024-10",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-10",
      "gap": 0
     },
     "baseRate": {
      "m": "2024-10",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-10",
     "i": "2024-10"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "winter",
    "status": "pending",
    "candidate": "autumn",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축",
    "parts": {
     "leading": 99.2,
     "leadingZ": -0.746,
     "exports": 57500192,
     "exports3m": 57895936,
     "expYoY": 7.46,
     "expZ": 0.383,
     "leadingMom3": -0.3,
     "coreCpi": 114.69,
     "pi3": 1.98,
     "pi6": 1.2,
     "coreYoy": 1.25,
     "baseRate": 3.25,
     "baseChange3": -0.25,
     "realPolicy": 2,
     "longRate": 3.07,
     "termSpread": -0.18,
     "realZ": 1.629
    }
   },
   {
    "m": "2024-11",
    "g": -0.389,
    "dG": -0.095,
    "i": -1.015,
    "r": 1.218,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2024-11",
      "gap": 0
     },
     "exports": {
      "m": "2024-11",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-11",
      "gap": 0
     },
     "baseRate": {
      "m": "2024-11",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-11",
     "i": "2024-11"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "winter",
    "status": "confirmed",
    "candidate": "winter",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 99.2,
     "leadingZ": -0.74,
     "exports": 56288629,
     "exports3m": 57444505,
     "expYoY": 4.32,
     "expZ": 0.139,
     "leadingMom3": -0.2,
     "coreCpi": 114.4,
     "pi3": -0.49,
     "pi6": 0.53,
     "coreYoy": 1.53,
     "baseRate": 3,
     "baseChange3": -0.5,
     "realPolicy": 1.47,
     "longRate": 3.01,
     "termSpread": 0.01,
     "realZ": 1.218
    }
   },
   {
    "m": "2024-12",
    "g": -0.564,
    "dG": -0.175,
    "i": -0.978,
    "r": 0.918,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2024-12",
      "gap": 0
     },
     "exports": {
      "m": "2024-12",
      "gap": 0
     },
     "coreCpi": {
      "m": "2024-12",
      "gap": 0
     },
     "baseRate": {
      "m": "2024-12",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2024-12",
     "i": "2024-12"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "winter",
    "status": "confirmed",
    "candidate": "winter",
    "streak": 2,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 98.9,
     "leadingZ": -1.023,
     "exports": 61359250,
     "exports3m": 58382690,
     "expYoY": 4.18,
     "expZ": 0.126,
     "leadingMom3": -0.4,
     "coreCpi": 114.91,
     "pi3": 0.91,
     "pi6": 1.89,
     "coreYoy": 1.93,
     "baseRate": 3,
     "baseChange3": -0.5,
     "realPolicy": 1.07,
     "longRate": 2.77,
     "termSpread": -0.23,
     "realZ": 0.918
    }
   },
   {
    "m": "2025-01",
    "g": -0.934,
    "dG": -0.37,
    "i": 0.817,
    "r": 0.692,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2025-01",
      "gap": 0
     },
     "exports": {
      "m": "2025-01",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-01",
      "gap": 0
     },
     "baseRate": {
      "m": "2025-01",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-01",
     "i": "2025-01"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "winter",
    "status": "pending",
    "candidate": "autumn",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축",
    "parts": {
     "leading": 98.5,
     "leadingZ": -1.395,
     "exports": 49176984,
     "exports3m": 55608288,
     "expYoY": -0.61,
     "expZ": -0.242,
     "leadingMom3": -0.7,
     "coreCpi": 115.71,
     "pi3": 3.61,
     "pi6": 2.79,
     "coreYoy": 2.24,
     "baseRate": 3,
     "baseChange3": -0.25,
     "realPolicy": 0.76,
     "longRate": 2.82,
     "termSpread": -0.18,
     "realZ": 0.692
    }
   },
   {
    "m": "2025-02",
    "g": -0.93,
    "dG": 0.004,
    "i": 3.298,
    "r": 0.672,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2025-02",
      "gap": 0
     },
     "exports": {
      "m": "2025-02",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-02",
      "gap": 0
     },
     "baseRate": {
      "m": "2025-02",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-02",
     "i": "2025-02"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "autumn",
    "status": "confirmed",
    "candidate": "autumn",
    "streak": 2,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축",
    "parts": {
     "leading": 98.5,
     "leadingZ": -1.372,
     "exports": 52292301,
     "exports3m": 54276178,
     "expYoY": -0.93,
     "expZ": -0.267,
     "leadingMom3": -0.7,
     "coreCpi": 116.08,
     "pi3": 6,
     "pi6": 2.71,
     "coreYoy": 2.02,
     "baseRate": 2.75,
     "baseChange3": -0.25,
     "realPolicy": 0.73,
     "longRate": 2.83,
     "termSpread": 0.08,
     "realZ": 0.672
    }
   },
   {
    "m": "2025-03",
    "g": -0.844,
    "dG": 0.086,
    "i": 2.01,
    "r": 0.656,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2025-03",
      "gap": 0
     },
     "exports": {
      "m": "2025-03",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-03",
      "gap": 0
     },
     "baseRate": {
      "m": "2025-03",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-03",
     "i": "2025-03"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "autumn",
    "status": "confirmed",
    "candidate": "autumn",
    "streak": 3,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축",
    "parts": {
     "leading": 98.7,
     "leadingZ": -1.159,
     "exports": 58064562,
     "exports3m": 53177949,
     "expYoY": -2.31,
     "expZ": -0.372,
     "leadingMom3": -0.2,
     "coreCpi": 116.29,
     "pi3": 4.89,
     "pi6": 2.88,
     "coreYoy": 2.05,
     "baseRate": 2.75,
     "baseChange3": -0.25,
     "realPolicy": 0.7,
     "longRate": 2.8,
     "termSpread": 0.04,
     "realZ": 0.656
    }
   },
   {
    "m": "2025-04",
    "g": -0.638,
    "dG": 0.206,
    "i": -0.632,
    "r": 0.639,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2025-04",
      "gap": 0
     },
     "exports": {
      "m": "2025-04",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-04",
      "gap": 0
     },
     "baseRate": {
      "m": "2025-04",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-04",
     "i": "2025-04"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "autumn",
    "status": "pending",
    "candidate": "winter",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 98.8,
     "leadingZ": -1.047,
     "exports": 58035745,
     "exports3m": 56130869,
     "expYoY": 2.22,
     "expZ": -0.026,
     "leadingMom3": 0.3,
     "coreCpi": 116.38,
     "pi3": 2.34,
     "pi6": 2.97,
     "coreYoy": 2.08,
     "baseRate": 2.75,
     "baseChange3": -0.25,
     "realPolicy": 0.67,
     "longRate": 2.66,
     "termSpread": -0.09,
     "realZ": 0.639
    }
   },
   {
    "m": "2025-05",
    "g": -0.594,
    "dG": 0.044,
    "i": -2.64,
    "r": 0.594,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2025-05",
      "gap": 0
     },
     "exports": {
      "m": "2025-05",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-05",
      "gap": 0
     },
     "baseRate": {
      "m": "2025-05",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-05",
     "i": "2025-05"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "winter",
    "status": "confirmed",
    "candidate": "winter",
    "streak": 2,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 98.9,
     "leadingZ": -0.936,
     "exports": 57261063,
     "exports3m": 57787123,
     "expYoY": 1.57,
     "expZ": -0.081,
     "leadingMom3": 0.4,
     "coreCpi": 116.27,
     "pi3": 0.66,
     "pi6": 3.3,
     "coreYoy": 1.9,
     "baseRate": 2.5,
     "baseChange3": -0.25,
     "realPolicy": 0.6,
     "longRate": 2.71,
     "termSpread": 0.21,
     "realZ": 0.594
    }
   },
   {
    "m": "2025-06",
    "g": -0.515,
    "dG": 0.079,
    "i": -2.383,
    "r": 0.398,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2025-06",
      "gap": 0
     },
     "exports": {
      "m": "2025-06",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-06",
      "gap": 0
     },
     "baseRate": {
      "m": "2025-06",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-06",
     "i": "2025-06"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "winter",
    "status": "confirmed",
    "candidate": "winter",
    "streak": 3,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 99,
     "leadingZ": -0.828,
     "exports": 59833797,
     "exports3m": 58376868,
     "expYoY": 2.11,
     "expZ": -0.045,
     "leadingMom3": 0.3,
     "coreCpi": 116.31,
     "pi3": 0.07,
     "pi6": 2.45,
     "coreYoy": 2.17,
     "baseRate": 2.5,
     "baseChange3": -0.25,
     "realPolicy": 0.33,
     "longRate": 2.84,
     "termSpread": 0.34,
     "realZ": 0.398
    }
   },
   {
    "m": "2025-07",
    "g": -0.261,
    "dG": 0.254,
    "i": -0.923,
    "r": 0.461,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2025-07",
      "gap": 0
     },
     "exports": {
      "m": "2025-07",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-07",
      "gap": 0
     },
     "baseRate": {
      "m": "2025-07",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-07",
     "i": "2025-07"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "winter",
    "status": "confirmed",
    "candidate": "winter",
    "streak": 4,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 99.4,
     "leadingZ": -0.442,
     "exports": 60724322,
     "exports3m": 59273061,
     "expYoY": 2.89,
     "expZ": 0.009,
     "leadingMom3": 0.6,
     "coreCpi": 116.52,
     "pi3": 0.48,
     "pi6": 1.4,
     "coreYoy": 2.09,
     "baseRate": 2.5,
     "baseChange3": -0.25,
     "realPolicy": 0.41,
     "longRate": 2.84,
     "termSpread": 0.34,
     "realZ": 0.461
    }
   },
   {
    "m": "2025-08",
    "g": -0.011,
    "dG": 0.25,
    "i": -0.018,
    "r": 0.778,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2025-08",
      "gap": 0
     },
     "exports": {
      "m": "2025-08",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-08",
      "gap": 0
     },
     "baseRate": {
      "m": "2025-08",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-07",
     "i": "2025-07"
    },
    "gSide": "down",
    "iSide": "down",
    "rawSeason": "winter",
    "season": "winter",
    "status": "weak",
    "candidate": "winter",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 안정",
    "parts": {
     "leading": 99.8,
     "leadingZ": -0.061,
     "exports": 58259332,
     "exports3m": 59605817,
     "expYoY": 3.7,
     "expZ": 0.065,
     "leadingMom3": 0.9,
     "coreCpi": 116.45,
     "pi3": 0.62,
     "pi6": 0.64,
     "coreYoy": 1.67,
     "baseRate": 2.5,
     "baseChange3": 0,
     "realPolicy": 0.83,
     "longRate": 2.82,
     "termSpread": 0.31,
     "realZ": 0.778
    }
   },
   {
    "m": "2025-09",
    "g": 0.018,
    "dG": 0.029,
    "i": 1.276,
    "r": 0.456,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2025-09",
      "gap": 0
     },
     "exports": {
      "m": "2025-09",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-09",
      "gap": 0
     },
     "baseRate": {
      "m": "2025-09",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-07",
     "i": "2025-09"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "winter",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 — 실질금리 긴축은 아직 미확인 · 경기 G 중립(±0.15 안), 2025-07 이후 하강 방향 유지",
    "parts": {
     "leading": 99.7,
     "leadingZ": -0.152,
     "exports": 65904118,
     "exports3m": 61629257,
     "expYoY": 6.47,
     "expZ": 0.274,
     "leadingMom3": 0.7,
     "coreCpi": 117.06,
     "pi3": 2.6,
     "pi6": 1.33,
     "coreYoy": 2.1,
     "baseRate": 2.5,
     "baseChange3": 0,
     "realPolicy": 0.4,
     "longRate": 2.85,
     "termSpread": 0.35,
     "realZ": 0.456
    }
   },
   {
    "m": "2025-10",
    "g": -0.061,
    "dG": -0.079,
    "i": 1.33,
    "r": 0.251,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2025-10",
      "gap": 0
     },
     "exports": {
      "m": "2025-10",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-10",
      "gap": 0
     },
     "baseRate": {
      "m": "2025-10",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-07",
     "i": "2025-10"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "winter",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 — 실질금리 긴축은 아직 미확인 · 경기 G 중립(±0.15 안), 2025-07 이후 하강 방향 유지",
    "parts": {
     "leading": 99.6,
     "leadingZ": -0.24,
     "exports": 59511578,
     "exports3m": 61225009,
     "expYoY": 5.75,
     "expZ": 0.208,
     "leadingMom3": 0.2,
     "coreCpi": 117.42,
     "pi3": 3.13,
     "pi6": 1.8,
     "coreYoy": 2.38,
     "baseRate": 2.5,
     "baseChange3": 0,
     "realPolicy": 0.12,
     "longRate": 2.93,
     "termSpread": 0.43,
     "realZ": 0.251
    }
   },
   {
    "m": "2025-11",
    "g": 0.122,
    "dG": 0.183,
    "i": 0.995,
    "r": 0.203,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2025-11",
      "gap": 0
     },
     "exports": {
      "m": "2025-11",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-11",
      "gap": 0
     },
     "baseRate": {
      "m": "2025-11",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-07",
     "i": "2025-11"
    },
    "gSide": "down",
    "iSide": "up",
    "rawSeason": "autumn",
    "season": "winter",
    "status": "weak",
    "candidate": "autumn",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": false,
    "why": "경기 둔화 + 물가 재가속 — 실질금리 긴축은 아직 미확인 · 경기 G 중립(±0.15 안), 2025-07 이후 하강 방향 유지",
    "parts": {
     "leading": 99.8,
     "leadingZ": -0.047,
     "exports": 60752618,
     "exports3m": 62056105,
     "expYoY": 8.03,
     "expZ": 0.375,
     "leadingMom3": 0,
     "coreCpi": 117.2,
     "pi3": 2.6,
     "pi6": 1.61,
     "coreYoy": 2.45,
     "baseRate": 2.5,
     "baseChange3": 0,
     "realPolicy": 0.05,
     "longRate": 3.25,
     "termSpread": 0.75,
     "realZ": 0.203
    }
   },
   {
    "m": "2025-12",
    "g": 0.355,
    "dG": 0.233,
    "i": -0.424,
    "r": 0.312,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2025-12",
      "gap": 0
     },
     "exports": {
      "m": "2025-12",
      "gap": 0
     },
     "coreCpi": {
      "m": "2025-12",
      "gap": 0
     },
     "baseRate": {
      "m": "2025-12",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2025-12",
     "i": "2025-12"
    },
    "gSide": "up",
    "iSide": "down",
    "rawSeason": "spring",
    "season": "winter",
    "status": "pending",
    "candidate": "spring",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 확장 + 물가 재가속 아님",
    "parts": {
     "leading": 100.2,
     "leadingZ": 0.331,
     "exports": 69513624,
     "exports3m": 63259273,
     "expYoY": 8.35,
     "expZ": 0.391,
     "leadingMom3": 0.5,
     "coreCpi": 117.57,
     "pi3": 1.75,
     "pi6": 2.18,
     "coreYoy": 2.31,
     "baseRate": 2.5,
     "baseChange3": 0,
     "realPolicy": 0.19,
     "longRate": 3.37,
     "termSpread": 0.87,
     "realZ": 0.312
    }
   },
   {
    "m": "2026-01",
    "g": 0.92,
    "dG": 0.565,
    "i": -0.514,
    "r": 0.539,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2026-01",
      "gap": 0
     },
     "exports": {
      "m": "2026-01",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-01",
      "gap": 0
     },
     "baseRate": {
      "m": "2026-01",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2026-01",
     "i": "2026-01"
    },
    "gSide": "up",
    "iSide": "down",
    "rawSeason": "spring",
    "season": "spring",
    "status": "confirmed",
    "candidate": "spring",
    "streak": 2,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 확장 + 물가 재가속 아님",
    "parts": {
     "leading": 100.7,
     "leadingZ": 0.795,
     "exports": 65842564,
     "exports3m": 65369602,
     "expYoY": 17.55,
     "expZ": 1.107,
     "leadingMom3": 1.1,
     "coreCpi": 118.03,
     "pi3": 2.09,
     "pi6": 2.61,
     "coreYoy": 2.01,
     "baseRate": 2.5,
     "baseChange3": 0,
     "realPolicy": 0.49,
     "longRate": 3.49,
     "termSpread": 0.98,
     "realZ": 0.539
    }
   },
   {
    "m": "2026-02",
    "g": 1.412,
    "dG": 0.492,
    "i": 0.782,
    "r": 0.55,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2026-02",
      "gap": 0
     },
     "exports": {
      "m": "2026-02",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-02",
      "gap": 0
     },
     "baseRate": {
      "m": "2026-02",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2026-02",
     "i": "2026-02"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "spring",
    "status": "pending",
    "candidate": "summer",
    "streak": 1,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 확장 + 물가 재가속 + 신용 미확인(데이터 미연동)",
    "parts": {
     "leading": 101.2,
     "leadingZ": 1.251,
     "exports": 67644517,
     "exports3m": 67666902,
     "expYoY": 24.67,
     "expZ": 1.654,
     "leadingMom3": 1.4,
     "coreCpi": 118.4,
     "pi3": 4.16,
     "pi6": 3.38,
     "coreYoy": 2,
     "baseRate": 2.5,
     "baseChange3": 0,
     "realPolicy": 0.5,
     "longRate": 3.61,
     "termSpread": 1.11,
     "realZ": 0.55
    }
   },
   {
    "m": "2026-03",
    "g": 2.158,
    "dG": 0.746,
    "i": 1.256,
    "r": 0.429,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportAppliedWeights": {
     "lead": 0.6,
     "exports": 0.4
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2026-03",
      "gap": 0
     },
     "exports": {
      "m": "2026-03",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-03",
      "gap": 0
     },
     "baseRate": {
      "m": "2026-03",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2026-03",
     "i": "2026-03"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "summer",
    "status": "confirmed",
    "candidate": "summer",
    "streak": 2,
    "inflationConflict": false,
    "limitedReference": false,
    "confirmable": true,
    "why": "경기 확장 + 물가 재가속 + 신용 미확인(데이터 미연동)",
    "parts": {
     "leading": 101.8,
     "leadingZ": 1.787,
     "exports": 87365411,
     "exports3m": 73617497,
     "expYoY": 38.44,
     "expZ": 2.715,
     "leadingMom3": 1.6,
     "coreCpi": 118.8,
     "pi3": 4.25,
     "pi6": 2.99,
     "coreYoy": 2.16,
     "baseRate": 2.5,
     "baseChange3": 0,
     "realPolicy": 0.34,
     "longRate": 3.73,
     "termSpread": 1.23,
     "realZ": 0.429
    }
   },
   {
    "m": "2026-04",
    "g": 2.206,
    "dG": 0.048,
    "i": 1.27,
    "r": 0.122,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": true,
    "exportExcludedMonths": 1,
    "exportAppliedWeights": {
     "lead": 1,
     "exports": 0
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2026-04",
      "gap": 0
     },
     "exports": {
      "m": "2026-04",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-04",
      "gap": 0
     },
     "baseRate": {
      "m": "2026-04",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2026-04",
     "i": "2026-04"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "summer",
    "status": "weak",
    "candidate": "summer",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": true,
    "confirmable": false,
    "why": "경기 확장 + 물가 재가속 + 신용 미확인(데이터 미연동) · 수출 축 제외로 선행지수 단독 — 제한적 참고(신규 확정 보류)",
    "parts": {
     "leading": 102.3,
     "leadingZ": 2.206,
     "exports": 85736013,
     "exports3m": 80248647,
     "expYoY": 42.97,
     "expZ": 2.975,
     "leadingMom3": 1.6,
     "coreCpi": 119.37,
     "pi3": 4.62,
     "pi6": 3.35,
     "coreYoy": 2.57,
     "baseRate": 2.5,
     "baseChange3": 0,
     "realPolicy": -0.07,
     "longRate": 3.74,
     "termSpread": 1.24,
     "realZ": 0.122
    }
   },
   {
    "m": "2026-05",
    "g": 2.685,
    "dG": 0.479,
    "i": 0.539,
    "r": -0.305,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": true,
    "exportExcludedMonths": 2,
    "exportAppliedWeights": {
     "lead": 1,
     "exports": 0
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2026-05",
      "gap": 0
     },
     "exports": {
      "m": "2026-05",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-05",
      "gap": 0
     },
     "baseRate": {
      "m": "2026-05",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2026-05",
     "i": "2026-05"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "summer",
    "status": "weak",
    "candidate": "summer",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": true,
    "confirmable": false,
    "why": "경기 확장 + 물가 재가속 + 신용 미확인(데이터 미연동) · 수출 축 제외로 선행지수 단독 — 제한적 참고(신규 확정 보류)",
    "parts": {
     "leading": 102.9,
     "leadingZ": 2.685,
     "exports": 87524288,
     "exports3m": 86875237,
     "expYoY": 50.34,
     "expZ": 3,
     "leadingMom3": 1.7,
     "coreCpi": 119.92,
     "pi3": 5.23,
     "pi6": 4.7,
     "coreYoy": 3.14,
     "baseRate": 2.5,
     "baseChange3": 0,
     "realPolicy": -0.64,
     "longRate": 4.08,
     "termSpread": 1.58,
     "realZ": -0.305
    }
   },
   {
    "m": "2026-06",
    "g": 3,
    "dG": 0.315,
    "i": -0.092,
    "r": -0.312,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": true,
    "exportExcludedMonths": 3,
    "exportAppliedWeights": {
     "lead": 1,
     "exports": 0
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2026-06",
      "gap": 0
     },
     "exports": {
      "m": "2026-06",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-06",
      "gap": 0
     },
     "baseRate": {
      "m": "2026-06",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2026-06",
     "i": "2026-05"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "summer",
    "status": "weak",
    "candidate": "summer",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": true,
    "confirmable": false,
    "why": "경기 확장 + 물가 재가속 + 신용 미확인(데이터 미연동) · 수출 축 제외로 선행지수 단독 — 제한적 참고(신규 확정 보류)",
    "parts": {
     "leading": 103.8,
     "leadingZ": 3,
     "exports": 101959542,
     "exports3m": 91739948,
     "expYoY": 57.15,
     "expZ": 3,
     "leadingMom3": 2,
     "coreCpi": 119.99,
     "pi3": 4.07,
     "pi6": 4.16,
     "coreYoy": 3.16,
     "baseRate": 2.5,
     "baseChange3": 0,
     "realPolicy": -0.66,
     "longRate": 4.18,
     "termSpread": 1.68,
     "realZ": -0.312
    }
   },
   {
    "m": "2026-07",
    "g": 3,
    "dG": 0,
    "i": -1.623,
    "r": 0.165,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": true,
    "exportExcludedMonths": 4,
    "exportAppliedWeights": {
     "lead": 1,
     "exports": 0
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2026-07",
      "gap": 0
     },
     "exports": {
      "m": "2026-07",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-07",
      "gap": 0
     },
     "baseRate": {
      "m": "2026-07",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2026-07",
     "i": "2026-07"
    },
    "gSide": "up",
    "iSide": "down",
    "rawSeason": "spring",
    "season": "summer",
    "status": "weak",
    "candidate": "spring",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": true,
    "confirmable": false,
    "why": "경기 확장 + 물가 재가속 아님 · 수출 축 제외로 선행지수 단독 — 제한적 참고(신규 확정 보류)",
    "parts": {
     "leading": 104.2,
     "leadingZ": 3,
     "exports": 99217076,
     "exports3m": 96233635,
     "expYoY": 62.36,
     "expZ": 3,
     "leadingMom3": 1.9,
     "coreCpi": 119.77,
     "pi3": 1.35,
     "pi6": 2.97,
     "coreYoy": 2.79,
     "baseRate": 2.75,
     "baseChange3": 0.25,
     "realPolicy": -0.04,
     "longRate": 4.29,
     "termSpread": 1.54,
     "realZ": 0.165
    }
   },
   {
    "m": "2026-08",
    "g": 3,
    "dG": 0,
    "i": -2.372,
    "r": 0.133,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": true,
    "exportExcludedMonths": 5,
    "exportAppliedWeights": {
     "lead": 1,
     "exports": 0
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2026-08",
      "gap": 0
     },
     "exports": {
      "m": "2026-08",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-08",
      "gap": 0
     },
     "baseRate": {
      "m": "2026-08",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2026-08",
     "i": "2026-08"
    },
    "gSide": "up",
    "iSide": "down",
    "rawSeason": "spring",
    "season": "summer",
    "status": "weak",
    "candidate": "spring",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": true,
    "confirmable": false,
    "why": "경기 확장 + 물가 재가속 아님 · 수출 축 제외로 선행지수 단독 — 제한적 참고(신규 확정 보류)",
    "parts": {
     "leading": 104.2,
     "leadingZ": 3,
     "exports": 98248830,
     "exports3m": 99808483,
     "expYoY": 67.45,
     "expZ": 3,
     "leadingMom3": 1.3,
     "coreCpi": 120.05,
     "pi3": 0.43,
     "pi6": 2.81,
     "coreYoy": 3.09,
     "baseRate": 3,
     "baseChange3": 0.5,
     "realPolicy": -0.09,
     "longRate": 4.29,
     "termSpread": 1.29,
     "realZ": 0.133
    }
   },
   {
    "m": "2026-09",
    "g": 3,
    "dG": 0,
    "i": -1.288,
    "r": 0.299,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": true,
    "exportExcludedMonths": 6,
    "exportAppliedWeights": {
     "lead": 1,
     "exports": 0
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2026-09",
      "gap": 0
     },
     "exports": {
      "m": "2026-09",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-09",
      "gap": 0
     },
     "baseRate": {
      "m": "2026-09",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2026-09",
     "i": "2026-09"
    },
    "gSide": "up",
    "iSide": "down",
    "rawSeason": "spring",
    "season": "summer",
    "status": "weak",
    "candidate": "spring",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": true,
    "confirmable": false,
    "why": "경기 확장 + 물가 재가속 아님 · 수출 축 제외로 선행지수 단독 — 제한적 참고(신규 확정 보류)",
    "parts": {
     "leading": 104.1,
     "leadingZ": 3,
     "exports": 121254258,
     "exports3m": 106240055,
     "expYoY": 72.39,
     "expZ": 3,
     "leadingMom3": 0.3,
     "coreCpi": 120.43,
     "pi3": 1.47,
     "pi6": 2.76,
     "coreYoy": 2.88,
     "baseRate": 3,
     "baseChange3": 0.5,
     "realPolicy": 0.12,
     "longRate": 4.45,
     "termSpread": 1.45,
     "realZ": 0.299
    }
   },
   {
    "m": "2026-10",
    "g": 2.653,
    "dG": -0.347,
    "i": 0.953,
    "r": 0.343,
    "nfci": null,
    "pivot": false,
    "alerts": [],
    "exportAxisExcluded": true,
    "exportExcludedMonths": 7,
    "exportAppliedWeights": {
     "lead": 1,
     "exports": 0
    },
    "creditState": "unknown",
    "ref": {
     "leading": {
      "m": "2026-10",
      "gap": 0
     },
     "exports": {
      "m": "2026-10",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-10",
      "gap": 0
     },
     "baseRate": {
      "m": "2026-10",
      "gap": 0
     }
    },
    "sideSince": {
     "g": "2026-10",
     "i": "2026-10"
    },
    "gSide": "up",
    "iSide": "up",
    "rawSeason": "summer",
    "season": "summer",
    "status": "weak",
    "candidate": "summer",
    "streak": 0,
    "inflationConflict": false,
    "limitedReference": true,
    "confirmable": false,
    "why": "경기 확장 + 물가 재가속 + 신용 미확인(데이터 미연동) · 수출 축 제외로 선행지수 단독 — 제한적 참고(신규 확정 보류)",
    "parts": {
     "leading": 103.7,
     "leadingZ": 2.653,
     "exports": 115409957,
     "exports3m": 111637682,
     "expYoY": 82.34,
     "expZ": 3,
     "leadingMom3": -0.5,
     "coreCpi": 120.73,
     "pi3": 3.24,
     "pi6": 2.29,
     "coreYoy": 2.82,
     "baseRate": 3,
     "baseChange3": 0.25,
     "realPolicy": 0.18,
     "longRate": 4.21,
     "termSpread": 1.21,
     "realZ": 0.343
    }
   }
  ],
  "latest": {
   "leading": {
    "m": "2026-10",
    "v": 103.7
   },
   "exports": {
    "m": "2026-10",
    "v": 115409957
   },
   "coreCpi": {
    "m": "2026-10",
    "v": 120.73,
    "pi3": 3.24,
    "pi6": 2.29,
    "i": 0.95,
    "yoy": 2.82
   },
   "baseRate": {
    "m": "2026-11",
    "v": 3.25
   },
   "longRate": {
    "m": "2026-11",
    "v": 3.902
   }
  },
  "reference": {
   "asOf": "2026-10",
   "leadAsOf": "2026-10",
   "spreadAsOf": "2026-11",
   "lead": {
    "m": "2026-10",
    "level": 103.7,
    "mom3": -0.5,
    "momZ": -0.87
   },
   "spread": {
    "m": "2026-11",
    "y3": 3.68,
    "base": 3.25,
    "spreadPp": 0.43
   },
   "rows": [
    {
     "m": "2026-07",
     "lead": 104.2,
     "mom3": 1.9,
     "momZ": 2.65,
     "y3": 3.83,
     "base": 2.75,
     "spread": 1.08
    },
    {
     "m": "2026-08",
     "lead": 104.2,
     "mom3": 1.3,
     "momZ": 1.7,
     "y3": 3.79,
     "base": 3,
     "spread": 0.79
    },
    {
     "m": "2026-09",
     "lead": 104.1,
     "mom3": 0.3,
     "momZ": 0.26,
     "y3": 3.99,
     "base": 3,
     "spread": 0.99
    },
    {
     "m": "2026-10",
     "lead": 103.7,
     "mom3": -0.5,
     "momZ": -0.87,
     "y3": 3.86,
     "base": 3,
     "spread": 0.86
    },
    {
     "m": "2026-11",
     "lead": null,
     "mom3": null,
     "momZ": null,
     "y3": 3.68,
     "base": 3.25,
     "spread": 0.43
    },
    {
     "m": "2026-12",
     "lead": null,
     "mom3": null,
     "momZ": null,
     "y3": 3.67,
     "base": null,
     "spread": null
    }
   ],
   "scope": "참고 표시 전용 — 기존 한국 판정식(G = 0.6·Z(선행지수) + 0.4·Z(수출 YoY))은 그대로 두었습니다.",
   "finding": "18라운드 실측: 선행지수 3개월 모멘텀을 넣어 다시 계산해도 2026-10~12 판정은 그대로였습니다(확장 강도만 약해짐). 과거 2006-01~2026-10 249개월 중 40개월(16%)에서 판정이 달랐고, 2008-04·2022-10은 위기를 더 빨리 알렸지만 2007-03~07은 위기 직전 방어를 늦췄습니다.",
   "source": "ECOS 817Y002/010200000(국고3년 일별→월평균) − ECOS 722Y001/0101000(기준금리)",
   "live": true
  },
  "live": true
 },
 "v26": {
  "mode": "shadow-only",
  "appliedToTrading": false,
  "engine": "unified-v26",
  "params": {
   "zWindow": 120,
   "zMin": 60,
   "zClip": 3,
   "weightClip": 1,
   "tailInsurance": {
    "enabled": false,
    "nfciAbove": 1,
    "riskCutPp": 10,
    "source": "28R P2 백테스트(NFCI 단독 −10%p: 미국 직투 MDD −39.4→−37.3%, CAGR 9.08→9.03%)"
   },
   "growthWeights": {
    "cfnai": 0.6,
    "claims": 0.4
   },
   "growthThreshold": 0.15,
   "inflationThreshold": 0.3,
   "exportAnomalyPct": 40,
   "rateTightZ": 0.5,
   "alertRules": {
    "nfciStress": 1,
    "realRateTight": 1.5
   },
   "confirmMonths": 2,
   "pivotWindowMonths": 12,
   "bandRatio": 0.25,
   "bandMinPp": 2,
   "bandMaxPp": 5,
   "inflationWeights": {
    "coreCpi": 0.5,
    "corePce": 0.5
   },
   "inflationConflictFloor": 0.05,
   "expectationAlertPp": 2.5,
   "expectationTopPp": 2.6,
   "divergence": {
    "ismLevel": 52,
    "ismMinCount": 2,
    "cfnaiLevel": 0,
    "cfnaiSlow": -0.15,
    "payrollLevel": 0,
    "months": 2,
    "ismBreakdown": 50,
    "resolveCfnai": 0.15
   },
   "inflationLevelFloor": 2,
   "inflationLevelWarn": 2.2,
   "inflationLevelSticky": 3,
   "pivotActiveMonths": 6,
   "claimsSpikeRatio": 1.15,
   "krGrowthWeights": {
    "usGrowth": 0.35,
    "leadMom3": 0.35,
    "exportsWin": 0.15,
    "fxStability": 0.15
   },
   "krExportWinsorPct": 40,
   "krExportZCap": 2,
   "krCreditAlert": {
    "watch": 1.2,
    "stress": 1.8
   }
  },
  "builtAt": "2026-12-16T23:24:07.227Z",
  "summary": "29라운드 5자 만장일치 A~J에 따라 v26 통합 엔진을 **병렬 기록만** 합니다. 1번 탭 실전 비중·주문 엔진은 legacy-excel 그대로이고, 승격은 30라운드 심사입니다.",
  "us": {
   "current": {
    "asOf": "2026-10",
    "season": "winter",
    "quadrant": "autumn",
    "label": "가을",
    "en": "Late",
    "grade": "둔화",
    "icon": "🍂",
    "phase": "Late (둔화)",
    "color": "#c8552e",
    "status": "pending",
    "statusLabel": "유예 — 1개월 더 확인 필요",
    "strength": "weak",
    "streak": 1,
    "boundary": "여름(Mid) ↔ 가을(Late) 경계",
    "g": 0.067,
    "dG": -0.053,
    "i": 0.85,
    "r": 1.653,
    "nfci": -0.471,
    "pivot": false,
    "why": "경기 둔화 + 물가 재가속 + 실질금리 긴축 · 경기 G 중립(±0.15 안), 2025-11 이후 하강 방향 유지",
    "trigger": "경기 신호가 약합니다. G 가 +0.15 를 넘어 2개월 이어지면 '여름' 확정, G 가 −0.15 아래로 꺾이면 '가을'로 갑니다.",
    "cond": {
     "gUp": true,
     "gDown": false,
     "pAcc": true,
     "pDec": false,
     "tight": true,
     "pivot": false,
     "gSide": "down",
     "iSide": "up"
    },
    "parts": {
     "cfnai": -0.05,
     "cfnaiZ": 0.017,
     "claims": 197450,
     "claimsImp": 6.79,
     "claimsZ": 0.141,
     "coreCpi": 339.9,
     "pi3": 3.75,
     "pi6": 2.69,
     "pi3Pce": 3.63,
     "pi6Pce": 2.98,
     "iCpi": 1.059,
     "iPce": 0.641,
     "inflationSource": "cpi+pce",
     "corePce": 131.312,
     "coreYoy": 3.26,
     "t5yifr": 2.3,
     "dgs2": 4.74,
     "dgs2Dff": 0.86,
     "dfii5": 2.53,
     "dfii5Z": 1.653,
     "dff": 3.88,
     "dff3": 0.25,
     "realPolicy": null,
     "t10y3m": 0.9,
     "trough": 0.16,
     "uninvertCountdown": 0,
     "claimsSpiked": false
    },
    "alerts": [
     {
      "code": "REAL_RATE_TIGHT",
      "level": "warn",
      "m": "2026-10",
      "value": 1.653
     }
    ],
    "tailInsurance": {
     "enabled": false,
     "nfciAbove": 1,
     "riskCutPp": 10
    },
    "weightClip": 1,
    "alertHistory": [
     {
      "code": "NFCI_STRESS",
      "months": 46,
      "first": "1980-01",
      "last": "2009-05"
     },
     {
      "code": "REAL_RATE_TIGHT",
      "months": 29,
      "first": "2008-10",
      "last": "2026-10"
     }
    ],
    "alertRules": {
     "nfciStress": 1,
     "realRateTight": 1.5
    },
    "inflationConflict": false,
    "inflation": {
     "m": "2026-10",
     "iCpi": 1.059,
     "iPce": 0.641,
     "conflict": false,
     "source": "cpi+pce",
     "weights": {
      "coreCpi": 0.5,
      "corePce": 0.5
     }
    },
    "expectation": {
     "m": "2026-10",
     "v": 2.3,
     "alert": false,
     "level": "ok",
     "threshold": 2.5
    },
    "ratePath": {
     "m": "2026-10",
     "dgs2": 4.74,
     "dff": 3.88,
     "diff": 0.86
    },
    "refMonths": {
     "cfnai": {
      "m": "2026-10",
      "gap": 0
     },
     "claims": {
      "m": "2026-10",
      "gap": 0
     },
     "coreCpi": {
      "m": "2026-10",
      "gap": 0
     },
     "corePce": {
      "m": "2026-10",
      "gap": 0
     },
     "t5yifr": {
      "m": "2026-10",
      "gap": 0
     },
     "dgs2": {
      "m": "2026-10",
      "gap": 0
     },
     "dfii5": {
      "m": "2026-10",
      "gap": 0
     },
     "dff": {
      "m": "2026-10",
      "gap": 0
     },
     "nfci": {
      "m": "2026-10",
      "gap": 0
     },
     "t10y3m": {
      "m": "2026-10",
      "gap": 0
     },
     "leading": null,
     "exports": null,
     "baseRate": null
    },
    "staleAxes": [],
    "sideSince": {
     "g": "2025-11",
     "i": "2026-10"
    },
    "gSide": "down",
    "iSide": "up",
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportStreakWarn": false,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "market": "미국"
   },
   "season": {
    "spring": 11,
    "summer": 41.6,
    "autumn": 37.5,
    "winter": 9.9
   },
   "rows": [
    {
     "m": "2021-11",
     "g": 0.648,
     "i": 0.277,
     "season": "summer",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2021-12",
     "g": 0.778,
     "i": 1.953,
     "season": "summer",
     "status": "confirmed",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2022-01",
     "g": 0.435,
     "i": 1.275,
     "season": "summer",
     "status": "confirmed",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2022-02",
     "g": 0.213,
     "i": 0.469,
     "season": "summer",
     "status": "confirmed",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2022-03",
     "g": 0.167,
     "i": -0.845,
     "season": "summer",
     "status": "confirmed",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2022-04",
     "g": 0.248,
     "i": -0.864,
     "season": "summer",
     "status": "confirmed",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2022-05",
     "g": 0.074,
     "i": -0.887,
     "season": "summer",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2022-06",
     "g": -0.084,
     "i": 0.312,
     "season": "summer",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2022-07",
     "g": -0.088,
     "i": 0.376,
     "season": "summer",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2022-08",
     "g": -0.031,
     "i": 0.645,
     "season": "summer",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2022-09",
     "g": 0.079,
     "i": -0.35,
     "season": "summer",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2022-10",
     "g": 0.085,
     "i": -0.092,
     "season": "summer",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2022-11",
     "g": -0.041,
     "i": -0.649,
     "season": "summer",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2022-12",
     "g": -0.213,
     "i": -0.616,
     "season": "summer",
     "status": "pending",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2023-01",
     "g": -0.112,
     "i": -0.675,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2023-02",
     "g": -0.072,
     "i": 0.003,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2023-03",
     "g": -0.097,
     "i": 0.335,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2023-04",
     "g": -0.21,
     "i": 0.223,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2023-05",
     "g": -0.135,
     "i": -0.181,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2023-06",
     "g": -0.176,
     "i": -0.501,
     "season": "autumn",
     "status": "confirmed",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2023-07",
     "g": -0.144,
     "i": -0.874,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2023-08",
     "g": -0.164,
     "i": -1.099,
     "season": "autumn",
     "status": "confirmed",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2023-09",
     "g": 0.068,
     "i": -0.637,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2023-10",
     "g": -0.003,
     "i": -0.02,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2023-11",
     "g": 0.044,
     "i": 0.51,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2023-12",
     "g": -0.016,
     "i": 0.084,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2024-01",
     "g": -0.138,
     "i": 0.172,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2024-02",
     "g": -0.125,
     "i": 0.26,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2024-03",
     "g": -0.148,
     "i": 0.882,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2024-04",
     "g": -0.064,
     "i": 0.284,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2024-05",
     "g": -0.06,
     "i": -0.402,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2024-06",
     "g": -0.124,
     "i": -1.228,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2024-07",
     "g": -0.14,
     "i": -1.029,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2024-08",
     "g": -0.165,
     "i": -0.38,
     "season": "autumn",
     "status": "confirmed",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2024-09",
     "g": -0.093,
     "i": 0.353,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2024-10",
     "g": -0.137,
     "i": 0.747,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2024-11",
     "g": -0.069,
     "i": 0.499,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2024-12",
     "g": -0.01,
     "i": 0.001,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2025-01",
     "g": 0.073,
     "i": -0.101,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2025-02",
     "g": 0.074,
     "i": 0.087,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2025-03",
     "g": 0.03,
     "i": 0.133,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2025-04",
     "g": 0.034,
     "i": -0.25,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2025-05",
     "g": -0.099,
     "i": -0.605,
     "season": "autumn",
     "status": "pending",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2025-06",
     "g": -0.155,
     "i": -0.121,
     "season": "winter",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2025-07",
     "g": -0.049,
     "i": 0.05,
     "season": "winter",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2025-08",
     "g": -0.029,
     "i": 0.436,
     "season": "winter",
     "status": "pending",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2025-09",
     "g": -0.078,
     "i": 0.091,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2025-10",
     "g": -0.173,
     "i": -0.069,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2025-11",
     "g": -0.155,
     "i": -0.551,
     "season": "autumn",
     "status": "pending",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2025-12",
     "g": -0.053,
     "i": -0.415,
     "season": "winter",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2026-01",
     "g": 0.043,
     "i": 0.48,
     "season": "winter",
     "status": "pending",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2026-02",
     "g": 0.083,
     "i": 0.844,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2026-03",
     "g": 0.097,
     "i": 0.642,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2026-04",
     "g": 0.071,
     "i": 0.017,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2026-05",
     "g": 0.071,
     "i": -0.167,
     "season": "autumn",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2026-06",
     "g": -0.007,
     "i": -0.411,
     "season": "autumn",
     "status": "pending",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2026-07",
     "g": 0.036,
     "i": -0.689,
     "season": "winter",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2026-08",
     "g": 0.053,
     "i": -0.608,
     "season": "winter",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2026-09",
     "g": 0.12,
     "i": 0.292,
     "season": "winter",
     "status": "weak",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    },
    {
     "m": "2026-10",
     "g": 0.067,
     "i": 0.85,
     "season": "winter",
     "status": "pending",
     "pivotV26": false,
     "creditState": "easy",
     "missing": []
    }
   ],
   "compare": {
    "rows": [
     {
      "m": "2023-11",
      "legacy": {
       "g": 0.044,
       "i": 0.51,
       "season": "winter",
       "weights": {
        "spring": 16.1,
        "summer": 35.6,
        "autumn": 33.3,
        "winter": 15
       }
      },
      "v26": {
       "g": 0.044,
       "i": 0.51,
       "season": "autumn",
       "weights": {
        "spring": 16.1,
        "summer": 35.6,
        "autumn": 33.3,
        "winter": 15
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2023-12",
      "legacy": {
       "g": -0.016,
       "i": 0.084,
       "season": "autumn",
       "weights": {
        "spring": 23.1,
        "summer": 26.3,
        "autumn": 26.9,
        "winter": 23.7
       }
      },
      "v26": {
       "g": -0.016,
       "i": 0.084,
       "season": "autumn",
       "weights": {
        "spring": 23.1,
        "summer": 26.3,
        "autumn": 26.9,
        "winter": 23.7
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2024-01",
      "legacy": {
       "g": -0.138,
       "i": 0.172,
       "season": "autumn",
       "weights": {
        "spring": 19.3,
        "summer": 25.3,
        "autumn": 31.4,
        "winter": 24
       }
      },
      "v26": {
       "g": -0.138,
       "i": 0.172,
       "season": "autumn",
       "weights": {
        "spring": 19.3,
        "summer": 25.3,
        "autumn": 31.4,
        "winter": 24
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2024-02",
      "legacy": {
       "g": -0.125,
       "i": 0.26,
       "season": "autumn",
       "weights": {
        "spring": 18,
        "summer": 27.1,
        "autumn": 33,
        "winter": 21.9
       }
      },
      "v26": {
       "g": -0.125,
       "i": 0.26,
       "season": "autumn",
       "weights": {
        "spring": 18,
        "summer": 27.1,
        "autumn": 33,
        "winter": 21.9
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2024-03",
      "legacy": {
       "g": -0.148,
       "i": 0.882,
       "season": "autumn",
       "weights": {
        "spring": 8.9,
        "summer": 35.3,
        "autumn": 44.6,
        "winter": 11.2
       }
      },
      "v26": {
       "g": -0.148,
       "i": 0.882,
       "season": "autumn",
       "weights": {
        "spring": 8.9,
        "summer": 35.3,
        "autumn": 44.6,
        "winter": 11.2
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2024-04",
      "legacy": {
       "g": -0.064,
       "i": 0.284,
       "season": "autumn",
       "weights": {
        "spring": 18.6,
        "summer": 28.9,
        "autumn": 32,
        "winter": 20.5
       }
      },
      "v26": {
       "g": -0.064,
       "i": 0.284,
       "season": "autumn",
       "weights": {
        "spring": 18.6,
        "summer": 28.9,
        "autumn": 32,
        "winter": 20.5
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2024-05",
      "legacy": {
       "g": -0.06,
       "i": -0.402,
       "season": "autumn",
       "weights": {
        "spring": 31.1,
        "summer": 16.6,
        "autumn": 18.2,
        "winter": 34.1
       }
      },
      "v26": {
       "g": -0.06,
       "i": -0.402,
       "season": "autumn",
       "weights": {
        "spring": 31.1,
        "summer": 16.6,
        "autumn": 18.2,
        "winter": 34.1
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2024-06",
      "legacy": {
       "g": -0.124,
       "i": -1.228,
       "season": "winter",
       "weights": {
        "spring": 37.3,
        "summer": 7.8,
        "autumn": 9.5,
        "winter": 45.4
       }
      },
      "v26": {
       "g": -0.124,
       "i": -1.228,
       "season": "autumn",
       "weights": {
        "spring": 37.3,
        "summer": 7.8,
        "autumn": 9.5,
        "winter": 45.4
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2024-07",
      "legacy": {
       "g": -0.14,
       "i": -1.029,
       "season": "winter",
       "weights": {
        "spring": 36.8,
        "summer": 7.7,
        "autumn": 9.6,
        "winter": 45.9
       }
      },
      "v26": {
       "g": -0.14,
       "i": -1.029,
       "season": "autumn",
       "weights": {
        "spring": 36.8,
        "summer": 7.7,
        "autumn": 9.6,
        "winter": 45.9
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2024-08",
      "legacy": {
       "g": -0.165,
       "i": -0.38,
       "season": "winter",
       "weights": {
        "spring": 28.1,
        "summer": 15.5,
        "autumn": 20.1,
        "winter": 36.3
       }
      },
      "v26": {
       "g": -0.165,
       "i": -0.38,
       "season": "autumn",
       "weights": {
        "spring": 28.1,
        "summer": 15.5,
        "autumn": 20.1,
        "winter": 36.3
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2024-09",
      "legacy": {
       "g": -0.093,
       "i": 0.353,
       "season": "winter",
       "weights": {
        "spring": 16.9,
        "summer": 29.4,
        "autumn": 34.1,
        "winter": 19.6
       }
      },
      "v26": {
       "g": -0.093,
       "i": 0.353,
       "season": "autumn",
       "weights": {
        "spring": 16.9,
        "summer": 29.4,
        "autumn": 34.1,
        "winter": 19.6
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2024-10",
      "legacy": {
       "g": -0.137,
       "i": 0.747,
       "season": "autumn",
       "weights": {
        "spring": 10.6,
        "summer": 34.1,
        "autumn": 42.2,
        "winter": 13.1
       }
      },
      "v26": {
       "g": -0.137,
       "i": 0.747,
       "season": "autumn",
       "weights": {
        "spring": 10.6,
        "summer": 34.1,
        "autumn": 42.2,
        "winter": 13.1
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2024-11",
      "legacy": {
       "g": -0.069,
       "i": 0.499,
       "season": "autumn",
       "weights": {
        "spring": 14.9,
        "summer": 32.4,
        "autumn": 36.1,
        "winter": 16.6
       }
      },
      "v26": {
       "g": -0.069,
       "i": 0.499,
       "season": "autumn",
       "weights": {
        "spring": 14.9,
        "summer": 32.4,
        "autumn": 36.1,
        "winter": 16.6
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2024-12",
      "legacy": {
       "g": -0.01,
       "i": 0.001,
       "season": "autumn",
       "weights": {
        "spring": 24.8,
        "summer": 24.8,
        "autumn": 25.2,
        "winter": 25.2
       }
      },
      "v26": {
       "g": -0.01,
       "i": 0.001,
       "season": "autumn",
       "weights": {
        "spring": 24.8,
        "summer": 24.8,
        "autumn": 25.2,
        "winter": 25.2
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2025-01",
      "legacy": {
       "g": 0.073,
       "i": -0.101,
       "season": "autumn",
       "weights": {
        "spring": 28.6,
        "summer": 24.3,
        "autumn": 21.7,
        "winter": 25.4
       }
      },
      "v26": {
       "g": 0.073,
       "i": -0.101,
       "season": "autumn",
       "weights": {
        "spring": 28.6,
        "summer": 24.3,
        "autumn": 21.7,
        "winter": 25.4
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2025-02",
      "legacy": {
       "g": 0.074,
       "i": 0.087,
       "season": "autumn",
       "weights": {
        "spring": 24.6,
        "summer": 28.2,
        "autumn": 25.2,
        "winter": 22
       }
      },
      "v26": {
       "g": 0.074,
       "i": 0.087,
       "season": "autumn",
       "weights": {
        "spring": 24.6,
        "summer": 28.2,
        "autumn": 25.2,
        "winter": 22
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2025-03",
      "legacy": {
       "g": 0.03,
       "i": 0.133,
       "season": "autumn",
       "weights": {
        "spring": 22.9,
        "summer": 28.3,
        "autumn": 26.9,
        "winter": 21.9
       }
      },
      "v26": {
       "g": 0.03,
       "i": 0.133,
       "season": "autumn",
       "weights": {
        "spring": 22.9,
        "summer": 28.3,
        "autumn": 26.9,
        "winter": 21.9
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2025-04",
      "legacy": {
       "g": 0.034,
       "i": -0.25,
       "season": "autumn",
       "weights": {
        "spring": 30.7,
        "summer": 20.7,
        "autumn": 19.6,
        "winter": 29
       }
      },
      "v26": {
       "g": 0.034,
       "i": -0.25,
       "season": "autumn",
       "weights": {
        "spring": 30.7,
        "summer": 20.7,
        "autumn": 19.6,
        "winter": 29
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2025-05",
      "legacy": {
       "g": -0.099,
       "i": -0.605,
       "season": "autumn",
       "weights": {
        "spring": 33.2,
        "summer": 12.9,
        "autumn": 15.1,
        "winter": 38.8
       }
      },
      "v26": {
       "g": -0.099,
       "i": -0.605,
       "season": "autumn",
       "weights": {
        "spring": 33.2,
        "summer": 12.9,
        "autumn": 15.1,
        "winter": 38.8
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2025-06",
      "legacy": {
       "g": -0.155,
       "i": -0.121,
       "season": "winter",
       "weights": {
        "spring": 24.1,
        "summer": 19.9,
        "autumn": 25.4,
        "winter": 30.6
       }
      },
      "v26": {
       "g": -0.155,
       "i": -0.121,
       "season": "winter",
       "weights": {
        "spring": 24.1,
        "summer": 19.9,
        "autumn": 25.4,
        "winter": 30.6
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2025-07",
      "legacy": {
       "g": -0.049,
       "i": 0.05,
       "season": "winter",
       "weights": {
        "spring": 23.1,
        "summer": 25,
        "autumn": 27,
        "winter": 24.9
       }
      },
      "v26": {
       "g": -0.049,
       "i": 0.05,
       "season": "winter",
       "weights": {
        "spring": 23.1,
        "summer": 25,
        "autumn": 27,
        "winter": 24.9
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2025-08",
      "legacy": {
       "g": -0.029,
       "i": 0.436,
       "season": "winter",
       "weights": {
        "spring": 16.4,
        "summer": 32.4,
        "autumn": 34,
        "winter": 17.2
       }
      },
      "v26": {
       "g": -0.029,
       "i": 0.436,
       "season": "winter",
       "weights": {
        "spring": 16.4,
        "summer": 32.4,
        "autumn": 34,
        "winter": 17.2
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2025-09",
      "legacy": {
       "g": -0.078,
       "i": 0.091,
       "season": "winter",
       "weights": {
        "spring": 21.8,
        "summer": 25.1,
        "autumn": 28.5,
        "winter": 24.6
       }
      },
      "v26": {
       "g": -0.078,
       "i": 0.091,
       "season": "autumn",
       "weights": {
        "spring": 21.8,
        "summer": 25.1,
        "autumn": 28.5,
        "winter": 24.6
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2025-10",
      "legacy": {
       "g": -0.173,
       "i": -0.069,
       "season": "winter",
       "weights": {
        "spring": 22.8,
        "summer": 20.5,
        "autumn": 26.8,
        "winter": 29.9
       }
      },
      "v26": {
       "g": -0.173,
       "i": -0.069,
       "season": "autumn",
       "weights": {
        "spring": 22.8,
        "summer": 20.5,
        "autumn": 26.8,
        "winter": 29.9
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2025-11",
      "legacy": {
       "g": -0.155,
       "i": -0.551,
       "season": "winter",
       "weights": {
        "spring": 30.9,
        "summer": 13.1,
        "autumn": 16.6,
        "winter": 39.4
       }
      },
      "v26": {
       "g": -0.155,
       "i": -0.551,
       "season": "autumn",
       "weights": {
        "spring": 30.9,
        "summer": 13.1,
        "autumn": 16.6,
        "winter": 39.4
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2025-12",
      "legacy": {
       "g": -0.053,
       "i": -0.415,
       "season": "winter",
       "weights": {
        "spring": 31.5,
        "summer": 16.5,
        "autumn": 17.9,
        "winter": 34.1
       }
      },
      "v26": {
       "g": -0.053,
       "i": -0.415,
       "season": "winter",
       "weights": {
        "spring": 31.5,
        "summer": 16.5,
        "autumn": 17.9,
        "winter": 34.1
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2026-01",
      "legacy": {
       "g": 0.043,
       "i": 0.48,
       "season": "winter",
       "weights": {
        "spring": 16.6,
        "summer": 35.1,
        "autumn": 32.8,
        "winter": 15.5
       }
      },
      "v26": {
       "g": 0.043,
       "i": 0.48,
       "season": "winter",
       "weights": {
        "spring": 16.6,
        "summer": 35.1,
        "autumn": 32.8,
        "winter": 15.5
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2026-02",
      "legacy": {
       "g": 0.083,
       "i": 0.844,
       "season": "autumn",
       "weights": {
        "spring": 11.2,
        "summer": 42,
        "autumn": 36.9,
        "winter": 9.9
       }
      },
      "v26": {
       "g": 0.083,
       "i": 0.844,
       "season": "autumn",
       "weights": {
        "spring": 11.2,
        "summer": 42,
        "autumn": 36.9,
        "winter": 9.9
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2026-03",
      "legacy": {
       "g": 0.097,
       "i": 0.642,
       "season": "autumn",
       "weights": {
        "spring": 14.4,
        "summer": 39.4,
        "autumn": 33.8,
        "winter": 12.4
       }
      },
      "v26": {
       "g": 0.097,
       "i": 0.642,
       "season": "autumn",
       "weights": {
        "spring": 14.4,
        "summer": 39.4,
        "autumn": 33.8,
        "winter": 12.4
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2026-04",
      "legacy": {
       "g": 0.071,
       "i": 0.017,
       "season": "autumn",
       "weights": {
        "spring": 26,
        "summer": 26.8,
        "autumn": 23.9,
        "winter": 23.3
       }
      },
      "v26": {
       "g": 0.071,
       "i": 0.017,
       "season": "autumn",
       "weights": {
        "spring": 26,
        "summer": 26.8,
        "autumn": 23.9,
        "winter": 23.3
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2026-05",
      "legacy": {
       "g": 0.071,
       "i": -0.167,
       "season": "autumn",
       "weights": {
        "spring": 29.7,
        "summer": 23,
        "autumn": 20.6,
        "winter": 26.7
       }
      },
      "v26": {
       "g": 0.071,
       "i": -0.167,
       "season": "autumn",
       "weights": {
        "spring": 29.7,
        "summer": 23,
        "autumn": 20.6,
        "winter": 26.7
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2026-06",
      "legacy": {
       "g": -0.007,
       "i": -0.411,
       "season": "autumn",
       "weights": {
        "spring": 32.6,
        "summer": 17.1,
        "autumn": 17.3,
        "winter": 33
       }
      },
      "v26": {
       "g": -0.007,
       "i": -0.411,
       "season": "autumn",
       "weights": {
        "spring": 32.6,
        "summer": 17.1,
        "autumn": 17.3,
        "winter": 33
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2026-07",
      "legacy": {
       "g": 0.036,
       "i": -0.689,
       "season": "winter",
       "weights": {
        "spring": 38.3,
        "summer": 13.1,
        "autumn": 12.4,
        "winter": 36.2
       }
      },
      "v26": {
       "g": 0.036,
       "i": -0.689,
       "season": "winter",
       "weights": {
        "spring": 38.3,
        "summer": 13.1,
        "autumn": 12.4,
        "winter": 36.2
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2026-08",
      "legacy": {
       "g": 0.053,
       "i": -0.608,
       "season": "winter",
       "weights": {
        "spring": 37.5,
        "summer": 14.5,
        "autumn": 13.4,
        "winter": 34.6
       }
      },
      "v26": {
       "g": 0.053,
       "i": -0.608,
       "season": "winter",
       "weights": {
        "spring": 37.5,
        "summer": 14.5,
        "autumn": 13.4,
        "winter": 34.6
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2026-09",
      "legacy": {
       "g": 0.12,
       "i": 0.292,
       "season": "winter",
       "weights": {
        "spring": 21.2,
        "summer": 33.5,
        "autumn": 27.7,
        "winter": 17.6
       }
      },
      "v26": {
       "g": 0.12,
       "i": 0.292,
       "season": "winter",
       "weights": {
        "spring": 21.2,
        "summer": 33.5,
        "autumn": 27.7,
        "winter": 17.6
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2026-10",
      "legacy": {
       "g": 0.067,
       "i": 0.85,
       "season": "winter",
       "weights": {
        "spring": 11,
        "summer": 41.6,
        "autumn": 37.5,
        "winter": 9.9
       }
      },
      "v26": {
       "g": 0.067,
       "i": 0.85,
       "season": "winter",
       "weights": {
        "spring": 11,
        "summer": 41.6,
        "autumn": 37.5,
        "winter": 9.9
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": null,
       "weightCoverage": null
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     }
    ],
    "summary": {
     "monthsCompared": 36,
     "avgMaxDiffPp": 0,
     "maxDiffPp": 0,
     "seasonChangedMonths": 8,
     "seasonChangedPct": 22.2,
     "lastSeason": {
      "legacy": "winter",
      "v26": "winter"
     }
    }
   }
  },
  "kr": {
   "current": {
    "asOf": "2026-10",
    "season": "spring",
    "quadrant": "summer",
    "label": "여름",
    "en": "Mid",
    "grade": "확장",
    "icon": "☀️",
    "phase": "Mid (확장)",
    "color": "#d99b1e",
    "status": "pending",
    "statusLabel": "유예 — 1개월 더 확인 필요",
    "strength": "strong",
    "streak": 1,
    "boundary": null,
    "g": 0.289,
    "dG": -0.593,
    "i": 0.953,
    "r": 0.343,
    "nfci": null,
    "pivot": false,
    "trigger": "물가 재가속이 꺾여 I ≤ +0.3%p 로 내려오면 '봄', 경기가 꺾여 G ≤ −0.15 가 되면 '가을'입니다.",
    "cond": null,
    "parts": {
     "leading": 103.7,
     "leadingMom3": -0.5,
     "leadMomZ": -0.869,
     "expYoYWin": 40,
     "expZ": 2,
     "usG": 0.067,
     "fxZ": 1.798,
     "coreYoy": 2.82,
     "realPolicy": 0.18,
     "baseRate": 3,
     "longRate": 4.21,
     "krCreditSpread": 0.69,
     "weightCoverage": 1
    },
    "alerts": [],
    "tailInsurance": {
     "enabled": false,
     "nfciAbove": 1,
     "riskCutPp": 10
    },
    "weightClip": 1,
    "alertHistory": [
     {
      "code": "NFCI_STRESS",
      "months": 0,
      "first": null,
      "last": null
     },
     {
      "code": "REAL_RATE_TIGHT",
      "months": 3,
      "first": "2019-09",
      "last": "2024-10"
     }
    ],
    "alertRules": {
     "nfciStress": 1,
     "realRateTight": 1.5
    },
    "inflationConflict": false,
    "inflation": {
     "m": "2026-10",
     "iCpi": null,
     "iPce": null,
     "conflict": false,
     "source": null,
     "weights": {
      "coreCpi": 0.5,
      "corePce": 0.5
     }
    },
    "expectation": null,
    "ratePath": null,
    "refMonths": null,
    "staleAxes": [],
    "sideSince": {
     "g": "2026-10",
     "i": "2026-10"
    },
    "gSide": "up",
    "iSide": "up",
    "exportAxisExcluded": false,
    "exportExcludedMonths": 0,
    "exportStreakWarn": false,
    "exportAppliedWeights": null,
    "creditState": "easy",
    "market": "한국"
   },
   "season": {
    "spring": 11.2,
    "summer": 49.9,
    "autumn": 31.7,
    "winter": 7.2
   },
   "rows": [
    {
     "m": "2021-11",
     "g": -0.292,
     "i": 0.833,
     "season": "autumn",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.54,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.648,
      "leadMomZ": -2.05,
      "expZ": 1.974,
      "fxZ": -0.646
     },
     "missing": []
    },
    {
     "m": "2021-12",
     "g": -0.028,
     "i": -0.522,
     "season": "autumn",
     "status": "weak",
     "creditState": "easy",
     "krCreditSpread": 0.61,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.778,
      "leadMomZ": -1.662,
      "expZ": 1.969,
      "fxZ": -0.091
     },
     "missing": []
    },
    {
     "m": "2022-01",
     "g": 0.095,
     "i": 0.803,
     "season": "autumn",
     "status": "weak",
     "creditState": "easy",
     "krCreditSpread": 0.57,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.435,
      "leadMomZ": -0.58,
      "expZ": 1.683,
      "fxZ": -0.713
     },
     "missing": []
    },
    {
     "m": "2022-02",
     "g": 0.091,
     "i": 0.839,
     "season": "autumn",
     "status": "weak",
     "creditState": "easy",
     "krCreditSpread": 0.59,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.213,
      "leadMomZ": -0.403,
      "expZ": 1.363,
      "fxZ": -0.312
     },
     "missing": []
    },
    {
     "m": "2022-03",
     "g": 0.05,
     "i": 2.398,
     "season": "autumn",
     "status": "weak",
     "creditState": "easy",
     "krCreditSpread": 0.66,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.167,
      "leadMomZ": -0.396,
      "expZ": 1.361,
      "fxZ": -0.491
     },
     "missing": []
    },
    {
     "m": "2022-04",
     "g": -0.267,
     "i": 0.923,
     "season": "autumn",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.69,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.248,
      "leadMomZ": -1.097,
      "expZ": 1.26,
      "fxZ": -1.057
     },
     "missing": []
    },
    {
     "m": "2022-05",
     "g": -0.022,
     "i": 1.017,
     "season": "autumn",
     "status": "weak",
     "creditState": "easy",
     "krCreditSpread": 0.76,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.074,
      "leadMomZ": -0.365,
      "expZ": 1.262,
      "fxZ": -0.727
     },
     "missing": []
    },
    {
     "m": "2022-06",
     "g": -0.123,
     "i": 0.018,
     "season": "autumn",
     "status": "weak",
     "creditState": "easy",
     "krCreditSpread": 0.76,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.084,
      "leadMomZ": 0.176,
      "expZ": 0.852,
      "fxZ": -1.884
     },
     "missing": []
    },
    {
     "m": "2022-07",
     "g": -0.054,
     "i": -0.232,
     "season": "autumn",
     "status": "weak",
     "creditState": "easy",
     "krCreditSpread": 0.89,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.088,
      "leadMomZ": -0.006,
      "expZ": 0.718,
      "fxZ": -0.862
     },
     "missing": []
    },
    {
     "m": "2022-08",
     "g": -0.531,
     "i": -1.911,
     "season": "autumn",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.98,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.031,
      "leadMomZ": -0.731,
      "expZ": 0.32,
      "fxZ": -2.086
     },
     "missing": []
    },
    {
     "m": "2022-09",
     "g": -0.637,
     "i": -2.919,
     "season": "autumn",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 1,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.079,
      "leadMomZ": -0.913,
      "expZ": 0.227,
      "fxZ": -2.527
     },
     "missing": []
    },
    {
     "m": "2022-10",
     "g": -0.542,
     "i": -2.818,
     "season": "autumn",
     "status": "confirmed",
     "creditState": "neutral",
     "krCreditSpread": 1.2,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.085,
      "leadMomZ": -0.567,
      "expZ": -0.182,
      "fxZ": -2.309
     },
     "missing": []
    },
    {
     "m": "2022-11",
     "g": -0.308,
     "i": -1.312,
     "season": "autumn",
     "status": "confirmed",
     "creditState": "neutral",
     "krCreditSpread": 1.59,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.041,
      "leadMomZ": -0.759,
      "expZ": -0.763,
      "fxZ": 0.575
     },
     "missing": []
    },
    {
     "m": "2022-12",
     "g": -0.434,
     "i": -0.323,
     "season": "autumn",
     "status": "confirmed",
     "creditState": "neutral",
     "krCreditSpread": 1.67,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.213,
      "leadMomZ": -1.853,
      "expZ": -1.075,
      "fxZ": 3
     },
     "missing": []
    },
    {
     "m": "2023-01",
     "g": -0.487,
     "i": 0.896,
     "season": "autumn",
     "status": "confirmed",
     "creditState": "neutral",
     "krCreditSpread": 1.24,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.112,
      "leadMomZ": -1.991,
      "expZ": -1.338,
      "fxZ": 3
     },
     "missing": []
    },
    {
     "m": "2023-02",
     "g": -0.942,
     "i": 1.547,
     "season": "autumn",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.8,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.072,
      "leadMomZ": -2.12,
      "expZ": -1.147,
      "fxZ": -0.022
     },
     "missing": []
    },
    {
     "m": "2023-03",
     "g": -0.747,
     "i": 1.544,
     "season": "autumn",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.72,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.097,
      "leadMomZ": -1.194,
      "expZ": -1.26,
      "fxZ": -0.708
     },
     "missing": []
    },
    {
     "m": "2023-04",
     "g": -1.006,
     "i": -0.403,
     "season": "autumn",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.81,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.21,
      "leadMomZ": -1.35,
      "expZ": -1.197,
      "fxZ": -1.871
     },
     "missing": []
    },
    {
     "m": "2023-05",
     "g": -0.345,
     "i": -0.881,
     "season": "autumn",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.81,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.135,
      "leadMomZ": -0.296,
      "expZ": -1.379,
      "fxZ": 0.088
     },
     "missing": []
    },
    {
     "m": "2023-06",
     "g": -0.119,
     "i": -1.172,
     "season": "autumn",
     "status": "pending",
     "creditState": "easy",
     "krCreditSpread": 0.81,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.176,
      "leadMomZ": 0.395,
      "expZ": -1.151,
      "fxZ": -0.15
     },
     "missing": []
    },
    {
     "m": "2023-07",
     "g": 0.459,
     "i": -0.338,
     "season": "autumn",
     "status": "pending",
     "creditState": "easy",
     "krCreditSpread": 0.8,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.144,
      "leadMomZ": 1.425,
      "expZ": -1.184,
      "fxZ": 1.259
     },
     "missing": []
    },
    {
     "m": "2023-08",
     "g": 0.127,
     "i": 0.638,
     "season": "autumn",
     "status": "pending",
     "creditState": "easy",
     "krCreditSpread": 0.77,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.164,
      "leadMomZ": 0.894,
      "expZ": -0.975,
      "fxZ": 0.121
     },
     "missing": []
    },
    {
     "m": "2023-09",
     "g": -0.048,
     "i": 1.961,
     "season": "summer",
     "status": "weak",
     "creditState": "easy",
     "krCreditSpread": 0.76,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.068,
      "leadMomZ": 0.38,
      "expZ": -0.926,
      "fxZ": -0.44
     },
     "missing": []
    },
    {
     "m": "2023-10",
     "g": -0.177,
     "i": 2.744,
     "season": "summer",
     "status": "pending",
     "creditState": "easy",
     "krCreditSpread": 0.8,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.003,
      "leadMomZ": 0.208,
      "expZ": -0.372,
      "fxZ": -1.283
     },
     "missing": []
    },
    {
     "m": "2023-11",
     "g": 0.319,
     "i": -1.376,
     "season": "summer",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.81,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.044,
      "leadMomZ": 0.546,
      "expZ": 0.032,
      "fxZ": 0.715
     },
     "missing": []
    },
    {
     "m": "2023-12",
     "g": 0.52,
     "i": -3.269,
     "season": "summer",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.73,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.016,
      "leadMomZ": 0.881,
      "expZ": 0.291,
      "fxZ": 1.156
     },
     "missing": []
    },
    {
     "m": "2024-01",
     "g": 0.291,
     "i": -3.76,
     "season": "summer",
     "status": "pending",
     "creditState": "easy",
     "krCreditSpread": 0.75,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.138,
      "leadMomZ": 0.536,
      "expZ": 0.604,
      "fxZ": 0.41
     },
     "missing": []
    },
    {
     "m": "2024-02",
     "g": 0.114,
     "i": 1.273,
     "season": "summer",
     "status": "weak",
     "creditState": "easy",
     "krCreditSpread": 0.7,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.125,
      "leadMomZ": 0.532,
      "expZ": 0.519,
      "fxZ": -0.712
     },
     "missing": []
    },
    {
     "m": "2024-03",
     "g": -0.048,
     "i": 2.441,
     "season": "summer",
     "status": "weak",
     "creditState": "easy",
     "krCreditSpread": 0.63,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.148,
      "leadMomZ": 0.19,
      "expZ": 0.459,
      "fxZ": -0.878
     },
     "missing": []
    },
    {
     "m": "2024-04",
     "g": 0.112,
     "i": 1.691,
     "season": "summer",
     "status": "weak",
     "creditState": "easy",
     "krCreditSpread": 0.54,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.064,
      "leadMomZ": 0.524,
      "expZ": 0.359,
      "fxZ": -0.682
     },
     "missing": []
    },
    {
     "m": "2024-05",
     "g": 0.076,
     "i": -1.407,
     "season": "summer",
     "status": "pending",
     "creditState": "easy",
     "krCreditSpread": 0.44,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.06,
      "leadMomZ": 0.347,
      "expZ": 0.543,
      "fxZ": -0.706
     },
     "missing": []
    },
    {
     "m": "2024-06",
     "g": 0.174,
     "i": -2.365,
     "season": "spring",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.45,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.124,
      "leadMomZ": 0.509,
      "expZ": 0.611,
      "fxZ": -0.348
     },
     "missing": []
    },
    {
     "m": "2024-07",
     "g": 0.043,
     "i": -1.282,
     "season": "spring",
     "status": "weak",
     "creditState": "easy",
     "krCreditSpread": 0.46,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.14,
      "leadMomZ": -0.173,
      "expZ": 0.615,
      "fxZ": 0.399
     },
     "missing": []
    },
    {
     "m": "2024-08",
     "g": 0.068,
     "i": 0.211,
     "season": "spring",
     "status": "weak",
     "creditState": "easy",
     "krCreditSpread": 0.49,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.165,
      "leadMomZ": -0.343,
      "expZ": 0.593,
      "fxZ": 1.046
     },
     "missing": []
    },
    {
     "m": "2024-09",
     "g": 0.013,
     "i": 1.644,
     "season": "spring",
     "status": "weak",
     "creditState": "easy",
     "krCreditSpread": 0.58,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.093,
      "leadMomZ": -0.678,
      "expZ": 0.627,
      "fxZ": 1.261
     },
     "missing": []
    },
    {
     "m": "2024-10",
     "g": -0.164,
     "i": 0.781,
     "season": "spring",
     "status": "pending",
     "creditState": "easy",
     "krCreditSpread": 0.57,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.137,
      "leadMomZ": -0.501,
      "expZ": 0.385,
      "fxZ": 0.012
     },
     "missing": []
    },
    {
     "m": "2024-11",
     "g": -0.254,
     "i": -1.015,
     "season": "winter",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.57,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.069,
      "leadMomZ": -0.324,
      "expZ": 0.14,
      "fxZ": -0.913
     },
     "missing": []
    },
    {
     "m": "2024-12",
     "g": -0.615,
     "i": -0.978,
     "season": "winter",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.65,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.01,
      "leadMomZ": -0.656,
      "expZ": 0.128,
      "fxZ": -2.675
     },
     "missing": []
    },
    {
     "m": "2025-01",
     "g": -0.58,
     "i": 0.817,
     "season": "winter",
     "status": "pending",
     "creditState": "easy",
     "krCreditSpread": 0.66,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.073,
      "leadMomZ": -1.151,
      "expZ": -0.242,
      "fxZ": -1.112
     },
     "missing": []
    },
    {
     "m": "2025-02",
     "g": -0.539,
     "i": 3.298,
     "season": "autumn",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.6,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.074,
      "leadMomZ": -1.132,
      "expZ": -0.267,
      "fxZ": -0.858
     },
     "missing": []
    },
    {
     "m": "2025-03",
     "g": -0.109,
     "i": 2.01,
     "season": "autumn",
     "status": "weak",
     "creditState": "easy",
     "krCreditSpread": 0.57,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.03,
      "leadMomZ": -0.276,
      "expZ": -0.372,
      "fxZ": 0.221
     },
     "missing": []
    },
    {
     "m": "2025-04",
     "g": 0.302,
     "i": -0.632,
     "season": "autumn",
     "status": "pending",
     "creditState": "easy",
     "krCreditSpread": 0.59,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.034,
      "leadMomZ": 0.574,
      "expZ": -0.025,
      "fxZ": 0.62
     },
     "missing": []
    },
    {
     "m": "2025-05",
     "g": 0.431,
     "i": -2.64,
     "season": "spring",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.58,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.099,
      "leadMomZ": 0.745,
      "expZ": -0.08,
      "fxZ": 1.445
     },
     "missing": []
    },
    {
     "m": "2025-06",
     "g": 0.46,
     "i": -2.383,
     "season": "spring",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.54,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.155,
      "leadMomZ": 0.576,
      "expZ": -0.044,
      "fxZ": 2.13
     },
     "missing": []
    },
    {
     "m": "2025-07",
     "g": 0.452,
     "i": -0.923,
     "season": "spring",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.49,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.049,
      "leadMomZ": 1.077,
      "expZ": 0.01,
      "fxZ": 0.605
     },
     "missing": []
    },
    {
     "m": "2025-08",
     "g": 0.543,
     "i": -0.018,
     "season": "spring",
     "status": "weak",
     "creditState": "easy",
     "krCreditSpread": 0.49,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.029,
      "leadMomZ": 1.563,
      "expZ": 0.067,
      "fxZ": -0.029
     },
     "missing": []
    },
    {
     "m": "2025-09",
     "g": 0.321,
     "i": 1.276,
     "season": "spring",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.46,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.078,
      "leadMomZ": 1.2,
      "expZ": 0.276,
      "fxZ": -0.752
     },
     "missing": []
    },
    {
     "m": "2025-10",
     "g": 0.032,
     "i": 1.33,
     "season": "spring",
     "status": "pending",
     "creditState": "easy",
     "krCreditSpread": 0.43,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.173,
      "leadMomZ": 0.357,
      "expZ": 0.21,
      "fxZ": -0.428
     },
     "missing": []
    },
    {
     "m": "2025-11",
     "g": -0.162,
     "i": 0.995,
     "season": "spring",
     "status": "pending",
     "creditState": "easy",
     "krCreditSpread": 0.42,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.155,
      "leadMomZ": 0.026,
      "expZ": 0.378,
      "fxZ": -1.156
     },
     "missing": []
    },
    {
     "m": "2025-12",
     "g": 0.26,
     "i": -0.424,
     "season": "spring",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.49,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.053,
      "leadMomZ": 0.851,
      "expZ": 0.393,
      "fxZ": -0.524
     },
     "missing": []
    },
    {
     "m": "2026-01",
     "g": 0.802,
     "i": -0.514,
     "season": "spring",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.5,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.043,
      "leadMomZ": 1.827,
      "expZ": 1.113,
      "fxZ": -0.128
     },
     "missing": []
    },
    {
     "m": "2026-02",
     "g": 1.163,
     "i": 0.782,
     "season": "spring",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.55,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.083,
      "leadMomZ": 2.284,
      "expZ": 1.662,
      "fxZ": 0.568
     },
     "missing": []
    },
    {
     "m": "2026-03",
     "g": 1.059,
     "i": 1.256,
     "season": "spring",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.59,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.097,
      "leadMomZ": 2.56,
      "expZ": 2,
      "fxZ": -1.143
     },
     "missing": []
    },
    {
     "m": "2026-04",
     "g": 1.129,
     "i": 1.27,
     "season": "spring",
     "status": "pending",
     "creditState": "easy",
     "krCreditSpread": 0.66,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.071,
      "leadMomZ": 2.475,
      "expZ": 2,
      "fxZ": -0.414
     },
     "missing": []
    },
    {
     "m": "2026-05",
     "g": 1.083,
     "i": 0.539,
     "season": "summer",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.63,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.071,
      "leadMomZ": 2.549,
      "expZ": 2,
      "fxZ": -0.891
     },
     "missing": []
    },
    {
     "m": "2026-06",
     "g": 1.284,
     "i": -0.092,
     "season": "summer",
     "status": "weak",
     "creditState": "easy",
     "krCreditSpread": 0.64,
     "weightCoverage": 1,
     "parts": {
      "usG": -0.007,
      "leadMomZ": 2.92,
      "expZ": 2,
      "fxZ": -0.235
     },
     "missing": []
    },
    {
     "m": "2026-07",
     "g": 1.364,
     "i": -1.623,
     "season": "summer",
     "status": "pending",
     "creditState": "easy",
     "krCreditSpread": 0.7,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.036,
      "leadMomZ": 2.652,
      "expZ": 2,
      "fxZ": 0.821
     },
     "missing": []
    },
    {
     "m": "2026-08",
     "g": 1.272,
     "i": -2.372,
     "season": "spring",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.7,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.053,
      "leadMomZ": 1.701,
      "expZ": 2,
      "fxZ": 2.388
     },
     "missing": []
    },
    {
     "m": "2026-09",
     "g": 0.882,
     "i": -1.288,
     "season": "spring",
     "status": "confirmed",
     "creditState": "easy",
     "krCreditSpread": 0.67,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.12,
      "leadMomZ": 0.258,
      "expZ": 2,
      "fxZ": 3
     },
     "missing": []
    },
    {
     "m": "2026-10",
     "g": 0.289,
     "i": 0.953,
     "season": "spring",
     "status": "pending",
     "creditState": "easy",
     "krCreditSpread": 0.69,
     "weightCoverage": 1,
     "parts": {
      "usG": 0.067,
      "leadMomZ": -0.869,
      "expZ": 2,
      "fxZ": 1.798
     },
     "missing": []
    }
   ],
   "compare": {
    "rows": [
     {
      "m": "2023-11",
      "legacy": {
       "g": -0.51,
       "i": -1.376,
       "season": "autumn",
       "weights": {
        "spring": 25.7,
        "summer": 5.4,
        "autumn": 11.9,
        "winter": 57
       }
      },
      "v26": {
       "g": 0.319,
       "i": -1.376,
       "season": "summer",
       "weights": {
        "spring": 51.5,
        "summer": 10.8,
        "autumn": 6.5,
        "winter": 31.2
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.81,
       "weightCoverage": 1
      },
      "maxDiffPp": 25.8,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2023-12",
      "legacy": {
       "g": -0.285,
       "i": -3.269,
       "season": "winter",
       "weights": {
        "spring": 32.3,
        "summer": 6.8,
        "autumn": 10.6,
        "winter": 50.3
       }
      },
      "v26": {
       "g": 0.52,
       "i": -3.269,
       "season": "summer",
       "weights": {
        "spring": 57.3,
        "summer": 12,
        "autumn": 5.3,
        "winter": 25.4
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.73,
       "weightCoverage": 1
      },
      "maxDiffPp": 25,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2024-01",
      "legacy": {
       "g": -0.157,
       "i": -3.76,
       "season": "winter",
       "weights": {
        "spring": 36.3,
        "summer": 7.6,
        "autumn": 9.7,
        "winter": 46.4
       }
      },
      "v26": {
       "g": 0.291,
       "i": -3.76,
       "season": "summer",
       "weights": {
        "spring": 50.6,
        "summer": 10.6,
        "autumn": 6.7,
        "winter": 32.1
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.75,
       "weightCoverage": 1
      },
      "maxDiffPp": 14.3,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2024-02",
      "legacy": {
       "g": -0.129,
       "i": 1.273,
       "season": "winter",
       "weights": {
        "spring": 7.8,
        "summer": 37.2,
        "autumn": 45.5,
        "winter": 9.5
       }
      },
      "v26": {
       "g": 0.114,
       "i": 1.273,
       "season": "summer",
       "weights": {
        "spring": 9.4,
        "summer": 45,
        "autumn": 37.7,
        "winter": 7.9
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.7,
       "weightCoverage": 1
      },
      "maxDiffPp": 7.8,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2024-03",
      "legacy": {
       "g": -0.151,
       "i": 2.441,
       "season": "autumn",
       "weights": {
        "spring": 7.6,
        "summer": 36.5,
        "autumn": 46.2,
        "winter": 9.7
       }
      },
      "v26": {
       "g": -0.048,
       "i": 2.441,
       "season": "summer",
       "weights": {
        "spring": 8.3,
        "summer": 39.8,
        "autumn": 42.9,
        "winter": 9
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.63,
       "weightCoverage": 1
      },
      "maxDiffPp": 3.3,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2024-04",
      "legacy": {
       "g": -0.073,
       "i": 1.691,
       "season": "autumn",
       "weights": {
        "spring": 8.2,
        "summer": 39,
        "autumn": 43.6,
        "winter": 9.2
       }
      },
      "v26": {
       "g": 0.112,
       "i": 1.691,
       "season": "summer",
       "weights": {
        "spring": 9.4,
        "summer": 45,
        "autumn": 37.7,
        "winter": 7.9
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.54,
       "weightCoverage": 1
      },
      "maxDiffPp": 6,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2024-05",
      "legacy": {
       "g": 0,
       "i": -1.407,
       "season": "autumn",
       "weights": {
        "spring": 41.3,
        "summer": 8.7,
        "autumn": 8.7,
        "winter": 41.3
       }
      },
      "v26": {
       "g": 0.076,
       "i": -1.407,
       "season": "summer",
       "weights": {
        "spring": 43.7,
        "summer": 9.2,
        "autumn": 8.2,
        "winter": 38.9
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.44,
       "weightCoverage": 1
      },
      "maxDiffPp": 2.4,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2024-06",
      "legacy": {
       "g": 0.085,
       "i": -2.365,
       "season": "winter",
       "weights": {
        "spring": 44.1,
        "summer": 9.2,
        "autumn": 8.1,
        "winter": 38.6
       }
      },
      "v26": {
       "g": 0.174,
       "i": -2.365,
       "season": "spring",
       "weights": {
        "spring": 46.9,
        "summer": 9.8,
        "autumn": 7.5,
        "winter": 35.8
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.45,
       "weightCoverage": 1
      },
      "maxDiffPp": 2.8,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2024-07",
      "legacy": {
       "g": -0.031,
       "i": -1.282,
       "season": "winter",
       "weights": {
        "spring": 40.3,
        "summer": 8.5,
        "autumn": 8.9,
        "winter": 42.3
       }
      },
      "v26": {
       "g": 0.043,
       "i": -1.282,
       "season": "spring",
       "weights": {
        "spring": 42.7,
        "summer": 9,
        "autumn": 8.4,
        "winter": 39.9
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.46,
       "weightCoverage": 1
      },
      "maxDiffPp": 2.4,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2024-08",
      "legacy": {
       "g": -0.098,
       "i": 0.211,
       "season": "winter",
       "weights": {
        "spring": 19.3,
        "summer": 26.9,
        "autumn": 31.3,
        "winter": 22.5
       }
      },
      "v26": {
       "g": 0.068,
       "i": 0.211,
       "season": "spring",
       "weights": {
        "spring": 22,
        "summer": 30.7,
        "autumn": 27.5,
        "winter": 19.8
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.49,
       "weightCoverage": 1
      },
      "maxDiffPp": 3.8,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2024-09",
      "legacy": {
       "g": -0.142,
       "i": 1.644,
       "season": "winter",
       "weights": {
        "spring": 7.7,
        "summer": 36.8,
        "autumn": 45.9,
        "winter": 9.6
       }
      },
      "v26": {
       "g": 0.013,
       "i": 1.644,
       "season": "spring",
       "weights": {
        "spring": 8.8,
        "summer": 41.7,
        "autumn": 40.9,
        "winter": 8.6
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.58,
       "weightCoverage": 1
      },
      "maxDiffPp": 5,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2024-10",
      "legacy": {
       "g": -0.294,
       "i": 0.781,
       "season": "autumn",
       "weights": {
        "spring": 8.8,
        "summer": 29.9,
        "autumn": 47.3,
        "winter": 14
       }
      },
      "v26": {
       "g": -0.164,
       "i": 0.781,
       "season": "spring",
       "weights": {
        "spring": 9.9,
        "summer": 33.7,
        "autumn": 43.6,
        "winter": 12.8
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.57,
       "weightCoverage": 1
      },
      "maxDiffPp": 3.8,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2024-11",
      "legacy": {
       "g": -0.389,
       "i": -1.015,
       "season": "autumn",
       "weights": {
        "spring": 29.1,
        "summer": 6.1,
        "autumn": 11.2,
        "winter": 53.6
       }
      },
      "v26": {
       "g": -0.254,
       "i": -1.015,
       "season": "winter",
       "weights": {
        "spring": 33.2,
        "summer": 7,
        "autumn": 10.4,
        "winter": 49.4
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.57,
       "weightCoverage": 1
      },
      "maxDiffPp": 4.2,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2024-12",
      "legacy": {
       "g": -0.564,
       "i": -0.978,
       "season": "winter",
       "weights": {
        "spring": 24.1,
        "summer": 5.2,
        "autumn": 12.6,
        "winter": 58.1
       }
      },
      "v26": {
       "g": -0.615,
       "i": -0.978,
       "season": "winter",
       "weights": {
        "spring": 22.7,
        "summer": 4.9,
        "autumn": 12.9,
        "winter": 59.5
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.65,
       "weightCoverage": 1
      },
      "maxDiffPp": 1.4,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2025-01",
      "legacy": {
       "g": -0.934,
       "i": 0.817,
       "season": "winter",
       "weights": {
        "spring": 4.1,
        "summer": 14.7,
        "autumn": 63.5,
        "winter": 17.7
       }
      },
      "v26": {
       "g": -0.58,
       "i": 0.817,
       "season": "winter",
       "weights": {
        "spring": 6.3,
        "summer": 22.5,
        "autumn": 55.7,
        "winter": 15.5
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.66,
       "weightCoverage": 1
      },
      "maxDiffPp": 7.8,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2025-02",
      "legacy": {
       "g": -0.93,
       "i": 3.298,
       "season": "autumn",
       "weights": {
        "spring": 3.3,
        "summer": 15.7,
        "autumn": 67,
        "winter": 14
       }
      },
      "v26": {
       "g": -0.539,
       "i": 3.298,
       "season": "autumn",
       "weights": {
        "spring": 5.2,
        "summer": 24.9,
        "autumn": 57.8,
        "winter": 12.1
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.6,
       "weightCoverage": 1
      },
      "maxDiffPp": 9.2,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2025-03",
      "legacy": {
       "g": -0.844,
       "i": 2.01,
       "season": "autumn",
       "weights": {
        "spring": 3.7,
        "summer": 17.4,
        "autumn": 65.2,
        "winter": 13.7
       }
      },
      "v26": {
       "g": -0.109,
       "i": 2.01,
       "season": "autumn",
       "weights": {
        "spring": 7.9,
        "summer": 37.8,
        "autumn": 44.9,
        "winter": 9.4
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.57,
       "weightCoverage": 1
      },
      "maxDiffPp": 20.4,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2025-04",
      "legacy": {
       "g": -0.638,
       "i": -0.632,
       "season": "autumn",
       "weights": {
        "spring": 19.6,
        "summer": 7.3,
        "autumn": 19.8,
        "winter": 53.3
       }
      },
      "v26": {
       "g": 0.302,
       "i": -0.632,
       "season": "autumn",
       "weights": {
        "spring": 44.9,
        "summer": 16.7,
        "autumn": 10.4,
        "winter": 28
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.59,
       "weightCoverage": 1
      },
      "maxDiffPp": 25.3,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2025-05",
      "legacy": {
       "g": -0.594,
       "i": -2.64,
       "season": "winter",
       "weights": {
        "spring": 23.4,
        "summer": 4.9,
        "autumn": 12.4,
        "winter": 59.3
       }
      },
      "v26": {
       "g": 0.431,
       "i": -2.64,
       "season": "spring",
       "weights": {
        "spring": 54.7,
        "summer": 11.5,
        "autumn": 5.9,
        "winter": 27.9
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.58,
       "weightCoverage": 1
      },
      "maxDiffPp": 31.4,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2025-06",
      "legacy": {
       "g": -0.515,
       "i": -2.383,
       "season": "winter",
       "weights": {
        "spring": 25.5,
        "summer": 5.4,
        "autumn": 12,
        "winter": 57.1
       }
      },
      "v26": {
       "g": 0.46,
       "i": -2.383,
       "season": "spring",
       "weights": {
        "spring": 55.5,
        "summer": 11.7,
        "autumn": 5.7,
        "winter": 27.1
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.54,
       "weightCoverage": 1
      },
      "maxDiffPp": 30,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2025-07",
      "legacy": {
       "g": -0.261,
       "i": -0.923,
       "season": "winter",
       "weights": {
        "spring": 32.3,
        "summer": 7.6,
        "autumn": 11.5,
        "winter": 48.6
       }
      },
      "v26": {
       "g": 0.452,
       "i": -0.923,
       "season": "spring",
       "weights": {
        "spring": 54.2,
        "summer": 12.8,
        "autumn": 6.3,
        "winter": 26.7
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.49,
       "weightCoverage": 1
      },
      "maxDiffPp": 21.9,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2025-08",
      "legacy": {
       "g": -0.011,
       "i": -0.018,
       "season": "winter",
       "weights": {
        "spring": 25.1,
        "summer": 24.4,
        "autumn": 24.9,
        "winter": 25.6
       }
      },
      "v26": {
       "g": 0.543,
       "i": -0.018,
       "season": "spring",
       "weights": {
        "spring": 35.5,
        "summer": 34.5,
        "autumn": 14.8,
        "winter": 15.2
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.49,
       "weightCoverage": 1
      },
      "maxDiffPp": 10.4,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2025-09",
      "legacy": {
       "g": 0.018,
       "i": 1.276,
       "season": "winter",
       "weights": {
        "spring": 8.8,
        "summer": 41.9,
        "autumn": 40.8,
        "winter": 8.5
       }
      },
      "v26": {
       "g": 0.321,
       "i": 1.276,
       "season": "spring",
       "weights": {
        "spring": 10.8,
        "summer": 51.5,
        "autumn": 31.2,
        "winter": 6.5
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.46,
       "weightCoverage": 1
      },
      "maxDiffPp": 9.6,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2025-10",
      "legacy": {
       "g": -0.061,
       "i": 1.33,
       "season": "autumn",
       "weights": {
        "spring": 8.3,
        "summer": 39.4,
        "autumn": 43.2,
        "winter": 9.1
       }
      },
      "v26": {
       "g": 0.032,
       "i": 1.33,
       "season": "spring",
       "weights": {
        "spring": 8.9,
        "summer": 42.4,
        "autumn": 40.3,
        "winter": 8.4
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.43,
       "weightCoverage": 1
      },
      "maxDiffPp": 3,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2025-11",
      "legacy": {
       "g": 0.122,
       "i": 0.995,
       "season": "autumn",
       "weights": {
        "spring": 9.5,
        "summer": 45.2,
        "autumn": 37.4,
        "winter": 7.9
       }
      },
      "v26": {
       "g": -0.162,
       "i": 0.995,
       "season": "spring",
       "weights": {
        "spring": 7.6,
        "summer": 36.1,
        "autumn": 46.5,
        "winter": 9.8
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.42,
       "weightCoverage": 1
      },
      "maxDiffPp": 9.1,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2025-12",
      "legacy": {
       "g": 0.355,
       "i": -0.424,
       "season": "autumn",
       "weights": {
        "spring": 41.9,
        "summer": 21.6,
        "autumn": 12.4,
        "winter": 24.1
       }
      },
      "v26": {
       "g": 0.26,
       "i": -0.424,
       "season": "spring",
       "weights": {
        "spring": 39.6,
        "summer": 20.4,
        "autumn": 13.6,
        "winter": 26.4
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.49,
       "weightCoverage": 1
      },
      "maxDiffPp": 2.3,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2026-01",
      "legacy": {
       "g": 0.92,
       "i": -0.514,
       "season": "spring",
       "weights": {
        "spring": 55.8,
        "summer": 25,
        "autumn": 5.9,
        "winter": 13.3
       }
      },
      "v26": {
       "g": 0.802,
       "i": -0.514,
       "season": "spring",
       "weights": {
        "spring": 53.7,
        "summer": 24.1,
        "autumn": 6.9,
        "winter": 15.3
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.5,
       "weightCoverage": 1
      },
      "maxDiffPp": 2.1,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2026-02",
      "legacy": {
       "g": 1.412,
       "i": 0.782,
       "season": "spring",
       "weights": {
        "spring": 18.8,
        "summer": 63.9,
        "autumn": 13.4,
        "winter": 3.9
       }
      },
      "v26": {
       "g": 1.163,
       "i": 0.782,
       "season": "spring",
       "weights": {
        "spring": 18.8,
        "summer": 63.9,
        "autumn": 13.4,
        "winter": 3.9
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.55,
       "weightCoverage": 1
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2026-03",
      "legacy": {
       "g": 2.158,
       "i": 1.256,
       "season": "summer",
       "weights": {
        "spring": 14.3,
        "summer": 68.4,
        "autumn": 14.3,
        "winter": 3
       }
      },
      "v26": {
       "g": 1.059,
       "i": 1.256,
       "season": "spring",
       "weights": {
        "spring": 14.3,
        "summer": 68.4,
        "autumn": 14.3,
        "winter": 3
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.59,
       "weightCoverage": 1
      },
      "maxDiffPp": 0,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2026-04",
      "legacy": {
       "g": 2.206,
       "i": 1.27,
       "season": "summer",
       "weights": {
        "spring": 14.3,
        "summer": 68.4,
        "autumn": 14.3,
        "winter": 3
       }
      },
      "v26": {
       "g": 1.129,
       "i": 1.27,
       "season": "spring",
       "weights": {
        "spring": 14.3,
        "summer": 68.4,
        "autumn": 14.3,
        "winter": 3
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.66,
       "weightCoverage": 1
      },
      "maxDiffPp": 0,
      "seasonChanged": true,
      "missing": []
     },
     {
      "m": "2026-05",
      "legacy": {
       "g": 2.685,
       "i": 0.539,
       "season": "summer",
       "weights": {
        "spring": 24.9,
        "summer": 57.8,
        "autumn": 12.1,
        "winter": 5.2
       }
      },
      "v26": {
       "g": 1.083,
       "i": 0.539,
       "season": "summer",
       "weights": {
        "spring": 24.9,
        "summer": 57.8,
        "autumn": 12.1,
        "winter": 5.2
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.63,
       "weightCoverage": 1
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2026-06",
      "legacy": {
       "g": 3,
       "i": -0.092,
       "season": "summer",
       "weights": {
        "spring": 44.3,
        "summer": 38.4,
        "autumn": 8,
        "winter": 9.3
       }
      },
      "v26": {
       "g": 1.284,
       "i": -0.092,
       "season": "summer",
       "weights": {
        "spring": 44.3,
        "summer": 38.4,
        "autumn": 8,
        "winter": 9.3
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.64,
       "weightCoverage": 1
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2026-07",
      "legacy": {
       "g": 3,
       "i": -1.623,
       "season": "summer",
       "weights": {
        "spring": 68.4,
        "summer": 14.3,
        "autumn": 3,
        "winter": 14.3
       }
      },
      "v26": {
       "g": 1.364,
       "i": -1.623,
       "season": "summer",
       "weights": {
        "spring": 68.4,
        "summer": 14.3,
        "autumn": 3,
        "winter": 14.3
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.7,
       "weightCoverage": 1
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2026-08",
      "legacy": {
       "g": 3,
       "i": -2.372,
       "season": "spring",
       "weights": {
        "spring": 68.4,
        "summer": 14.3,
        "autumn": 3,
        "winter": 14.3
       }
      },
      "v26": {
       "g": 1.272,
       "i": -2.372,
       "season": "spring",
       "weights": {
        "spring": 68.4,
        "summer": 14.3,
        "autumn": 3,
        "winter": 14.3
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.7,
       "weightCoverage": 1
      },
      "maxDiffPp": 0,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2026-09",
      "legacy": {
       "g": 3,
       "i": -1.288,
       "season": "spring",
       "weights": {
        "spring": 68.4,
        "summer": 14.3,
        "autumn": 3,
        "winter": 14.3
       }
      },
      "v26": {
       "g": 0.882,
       "i": -1.288,
       "season": "spring",
       "weights": {
        "spring": 66.1,
        "summer": 13.8,
        "autumn": 3.5,
        "winter": 16.6
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.67,
       "weightCoverage": 1
      },
      "maxDiffPp": 2.3,
      "seasonChanged": false,
      "missing": []
     },
     {
      "m": "2026-10",
      "legacy": {
       "g": 2.653,
       "i": 0.953,
       "season": "spring",
       "weights": {
        "spring": 15.2,
        "summer": 67.5,
        "autumn": 14.1,
        "winter": 3.2
       }
      },
      "v26": {
       "g": 0.289,
       "i": 0.953,
       "season": "spring",
       "weights": {
        "spring": 11.2,
        "summer": 49.9,
        "autumn": 31.7,
        "winter": 7.2
       },
       "pivotV26": false,
       "creditState": "easy",
       "krCreditSpread": 0.69,
       "weightCoverage": 1
      },
      "maxDiffPp": 17.6,
      "seasonChanged": false,
      "missing": []
     }
    ],
    "summary": {
     "monthsCompared": 36,
     "avgMaxDiffPp": 8.6,
     "maxDiffPp": 31.4,
     "seasonChangedMonths": 23,
     "seasonChangedPct": 63.9,
     "lastSeason": {
      "legacy": "spring",
      "v26": "spring"
     }
    }
   }
  },
  "inputs": {
   "usdkrw": {
    "m": "2026-12",
    "v": 1325.28
   },
   "krRates": {
    "corp3": {
     "months": 252,
     "method": "월평균 (ECOS 817Y002/D 연도별 수집, 키 사용)",
     "from": 2006,
     "to": 2026
    },
    "gov3": {
     "months": 252,
     "method": "월평균 (ECOS 817Y002/D 연도별 수집, 키 사용)",
     "from": 2006,
     "to": 2026
    },
    "spread": {
     "months": 252
    },
    "source": "한국은행 ECOS 817Y002/010300000(회사채 3년 AA-) − 010200000(국고채 3년)",
    "note": "스프레드는 표시·경보용입니다. 29라운드 합의 D③ — 임계 1.2/1.8%p 와 비중 반영은 30라운드 검증 전까지 보류."
   },
   "note": "USD/KRW 는 FRED DEXKOUS(무키) 일별 → 월말 종가. 국고·회사채는 ECOS 817Y002 일별 → 월별."
  },
  "missing": {
   "us": [],
   "kr": [],
   "note": "비어 있는 축은 0(중립)으로 대신 채우지 않습니다 — G_kr 은 가용 가중치 50% 이상일 때만 산출됩니다."
  }
 },
 "guide": {
  "band": "clamp(0.25 × 목표비중, 2%p, 5%p)",
  "autumn": {
   "key": "autumn",
   "title": "가을(스태그) 방어자산",
   "note": "물가가 고착되고 실질금리가 올라 장기채가 주식과 함께 빠집니다(2022년). 중장기 국채는 넣지 않습니다.",
   "rows": [
    {
     "key": "현금·초단기채 (SGOV·KOFR·CD)",
     "pct": 70
    },
    {
     "key": "중장기 국채",
     "pct": 0,
     "ban": true
    },
    {
     "key": "금 (GLD 등)",
     "pct": 20
    },
    {
     "key": "달러 현금성",
     "pct": 10
    }
   ]
  },
  "winter": {
   "key": "winter",
   "title": "겨울(침체) 방어자산",
   "note": "금리 인하가 시작되면 듀레이션이 수익이 됩니다. 단, 완화(인하)가 확인된 뒤에만 편입합니다.",
   "rows": [
    {
     "key": "현금·초단기채 (SGOV·KOFR·CD)",
     "pct": 30
    },
    {
     "key": "중장기 국채",
     "pct": 50
    },
    {
     "key": "금 (GLD 등)",
     "pct": 10
    },
    {
     "key": "달러 현금성",
     "pct": 10
    }
   ]
  }
 }
}
;
