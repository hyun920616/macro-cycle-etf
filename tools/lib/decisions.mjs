/**
 * tools/lib/decisions.mjs — fixtures/decisions.json 의 사용자 결정값을 읽는다.
 *  허용값이 아니면 조용히 기본값으로 가지 않고 멈춘다(오타가 전략을 바꾸지 않게).
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
export const DECISIONS_REL = 'fixtures/decisions.json';

export function readDecisions(root = ROOT) {
  return JSON.parse(fs.readFileSync(path.join(root, DECISIONS_REL), 'utf8'));
}

export function decision(name, { root = ROOT, data = null } = {}) {
  const d = (data ?? readDecisions(root))[name];
  if (!d || !d.options) throw new Error(`${DECISIONS_REL}: '${name}' 항목이 없다`);
  if (!(d.value in d.options)) throw new Error(`${DECISIONS_REL}: ${name} 값 '${d.value}' 은 허용되지 않는다(${Object.keys(d.options).join(' | ')})`);
  return d.value;
}
