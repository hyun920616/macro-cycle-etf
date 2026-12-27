#!/usr/bin/env node
/**
 * tools/repin.mjs — tests/pins.json 의 고정 해시를 지금 파일에 맞추고 사유를 남긴다
 *
 *   node tools/repin.mjs --reason="매수 잠금을 기본 전략에도 적용"
 *   node tools/repin.mjs --check          # 고치지 않고 다른 파일만 보여 준다(다르면 exit 1)
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(import.meta.dirname, '..');
const FILE = path.join(ROOT, 'tests', 'pins.json');
const args = process.argv.slice(2);
const reason = (args.find((a) => a.startsWith('--reason=')) ?? '').slice('--reason='.length).trim();
const pins = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const sha = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');

const changed = Object.keys(pins.files).filter((rel) => sha(rel) !== pins.files[rel]);
if (!changed.length) {
  console.log('고정 해시와 다른 파일 없음');
  process.exit(0);
}
for (const rel of changed) console.log(`${rel}: ${pins.files[rel].slice(0, 12)}… → ${sha(rel).slice(0, 12)}…`);
if (args.includes('--check')) process.exit(1);
if (!reason) {
  console.error('사유가 필요하다: --reason="무엇을 왜 바꿨는지"');
  process.exit(2);
}
pins.history.push({ at: new Date().toISOString().slice(0, 10), reason, files: Object.fromEntries(changed.map((rel) => [rel, { from: pins.files[rel], to: sha(rel) }])) });
for (const rel of changed) pins.files[rel] = sha(rel);
fs.writeFileSync(FILE, `${JSON.stringify(pins, null, 1)}\n`);
console.log(`tests/pins.json 갱신 — ${changed.length}개 · 사유: ${reason}`);
