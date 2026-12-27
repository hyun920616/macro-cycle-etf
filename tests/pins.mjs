/**
 * tests/pins.mjs — '의도하지 않은 변경'을 잡는 파일 고정 해시를 한 곳(tests/pins.json)에서 관리한다
 *
 * 예전에는 app/app.js 한 줄을 고칠 때마다 같은 해시를 시험 파일 네 곳과 감사 manifest 까지 손으로 고쳐야 했다.
 * 그러면 해시 고정이 '검토'가 아니라 '통과시키기 위한 절차'가 된다. 이제 고칠 곳은 하나이고 사유가 남는다.
 *
 *   node tools/repin.mjs --reason="무엇을 왜 바꿨는지"
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(import.meta.dirname, '..');
export const PINS_REL = 'tests/pins.json';
const PINS = JSON.parse(fs.readFileSync(path.join(ROOT, PINS_REL), 'utf8'));

export const isPinned = (rel) => rel in PINS.files;
export const pinOf = (rel) => PINS.files[rel];

export function assertPin(rel) {
  assert.ok(isPinned(rel), `${PINS_REL} 에 없는 파일: ${rel}`);
  const now = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');
  assert.equal(now, PINS.files[rel], `${rel} 이 고정 해시와 다르다 — 의도한 변경이면 node tools/repin.mjs --reason="..." 로 다시 고정한다`);
}
