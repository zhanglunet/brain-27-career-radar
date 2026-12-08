import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * PRD-097/T3 第二批 G23：安全守卫防漂移（借鉴 ai-job-search security_guards 形态，
 * 检查项按本仓红线重列——形态借鉴，非代码复用）。
 *
 * 红线（T1 设计 §二/§五 + docs/OPERATIONS.md「网络层」）：
 * 1. 个人数据路径模块（matcher/drafter/interview/posting-guard/sqlite-store/
 *    approval 全家、docx 全家、cli）不得出现任何网络能力（fetch / http(s) import / WebSocket）；
 * 2. ollama.ts 是唯一本地模型出口：必须经 assertLoopback，默认 host 必须 loopback；
 * 3. 未来若加云端只读拉取（G20），只允许 GET、只允许白名单只读端点、
 *    请求中不得携带任何个人档案字段（本守卫在模块落地时同步收紧）。
 */

const libDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'local-apply');

function walkTs(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) out.push(...walkTs(join(dir, e.name)));
    else if (e.name.endsWith('.ts')) out.push(join(dir, e.name));
  }
  return out;
}

const files = walkTs(libDir);
const rel = (p) => p.slice(libDir.length + 1);

/** 唯一豁免：ollama.ts（本地模型出口，loopback 断言另测）。 */
const NET_EXEMPT = new Set(['ollama.ts']);

const NET_PATTERNS = [
  /\bfetch\s*\(/,
  /import\s+[^'"]*['"]node:http/,
  /import\s+[^'"]*['"]node:https/,
  /import\s+[^'"]*['"]websocket/i,
  /new\s+WebSocket\b/i,
];

test('G23: 个人数据模块零网络能力（fetch/http/WebSocket，全目录递归）', () => {
  for (const f of files) {
    if (NET_EXEMPT.has(rel(f))) continue;
    const src = readFileSync(f, 'utf-8');
    for (const re of NET_PATTERNS) {
      assert.doesNotMatch(src, re, `${rel(f)} 出现网络能力 ${re}`);
    }
  }
});

test('G23: ollama.ts 是唯一模型出口且强制 loopback', () => {
  const src = readFileSync(join(libDir, 'ollama.ts'), 'utf-8');
  assert.match(src, /export function assertLoopback/);
  assert.match(src, /DEFAULT_OLLAMA_HOST = "http:\/\/127\.0\.0\.1:/);
});
