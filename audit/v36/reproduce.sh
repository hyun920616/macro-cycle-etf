#!/usr/bin/env bash
# audit/v36/reproduce.sh — 42R P0-1+P0-2+P0-3 오프라인 재현 스크립트 (API 키·네트워크 없음)
#
#   bash audit/v36/reproduce.sh
#
# 하는 일
#   1) manifest.json 의 입력(데이터·코드·테스트·원자료·보호 파일) SHA-256 검증
#   2) 감사 산출물 재생성 (네트워크 없음)
#        - tools/v36_alfred_probe.mjs      → audit/v36/alfred-probe.json
#        - tools/v36_leakage_audit.mjs     → audit/v36/leakage-audit.json
#        - tools/v36_negative_controls.mjs → audit/v36/negative-controls.json
#        - tools/v36_p0_2.mjs              → audit/v36/p0-2-*.json · p0-2-ablation.csv · p0-2-us-revised-insample-aux.csv · p0-2-report.md
#        - tools/v36_p0_3.mjs              → audit/v36/p0-3-*.json · p0-3-*.csv · p0-3-report.md
#        - tools/v36_bundle.mjs --tables   → coverage-matrix.csv · definition-grid.csv · independent-benchmark.csv · rubric-evidence.md
#   3) 출력 파일 SHA-256 을 manifest.json 기록값과 대조
#
# bash 호환: POSIX sh 가 아니라 bash 에서 실행한다(bash 3.2 이상). 외부 도구는 node 만 쓴다.
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
cd "$ROOT"

NODE_BIN="${NODE_BIN:-}"
if [ -z "$NODE_BIN" ]; then
  if command -v node >/dev/null 2>&1; then
    NODE_BIN="node"
  elif [ -x "/workspace/.tools/node-v22/bin/node" ]; then
    NODE_BIN="/workspace/.tools/node-v22/bin/node"
  else
    echo "[reproduce] 오류: node 를 찾을 수 없습니다. NODE_BIN=... 으로 지정하세요." >&2
    exit 127
  fi
fi

echo "[reproduce] root=$ROOT"
echo "[reproduce] node=$NODE_BIN ($("$NODE_BIN" -v))"

if [ ! -f "audit/v36/manifest.json" ]; then
  echo "[reproduce] 오류: audit/v36/manifest.json 이 없습니다." >&2
  exit 2
fi

echo "[reproduce] 1/3 입력·보호 파일 체크섬 검증"
"$NODE_BIN" tools/v36_bundle.mjs --verify-inputs

echo "[reproduce] 2/3 오프라인 재생성"
"$NODE_BIN" tools/v36_alfred_probe.mjs
"$NODE_BIN" tools/v36_leakage_audit.mjs --quiet
"$NODE_BIN" tools/v36_negative_controls.mjs
"$NODE_BIN" tools/v36_p0_2.mjs
"$NODE_BIN" tools/v36_p0_3.mjs
"$NODE_BIN" tools/v36_bundle.mjs --tables

echo "[reproduce] 3/3 출력 체크섬 검증"
"$NODE_BIN" tools/v36_bundle.mjs --verify-outputs

echo "[reproduce] PASS — 오프라인 재현·출력 체크섬 일치 (P0-1+P0-2+P0-3)"
