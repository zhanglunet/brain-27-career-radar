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

/** 网络豁免（封闭）：ollama.ts（本地模型出口）与 cloud-pull.ts（G20 白名单只读拉取）。 */
const NET_EXEMPT = new Set(['ollama.ts', 'cloud-pull.ts']);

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

test('G23: cloud-pull.ts 网络面受限（G20）——单端点白名单 + GET 字面量 + 参数键封闭', () => {
  const src = readFileSync(join(libDir, 'cloud-pull.ts'), 'utf-8');
  // 端点唯一且为白名单只读 API（改端点必须同步本守卫）
  assert.match(src, /export const CLOUD_API_BASE = "https:\/\/radar\.openagent\.hk";/);
  // 只出现这一个主机字面量
  const hosts = src.match(/https:\/\/[a-z0-9.\-]+/g) ?? [];
  assert.deepEqual([...new Set(hosts)], ['https://radar.openagent.hk']);
  // 请求方法只有 GET 字面量（无 POST/PUT）
  assert.match(src, /method: "GET"/);
  assert.doesNotMatch(src, /method: "(POST|PUT|DELETE|PATCH)"/);
  // 白名单参数键（公开搜索维度；个人字段一律不得入参）
  assert.match(src, /\["q", "region", "kind", "page"\]/);
  for (const personal of ['degree', 'profile', 'skills', 'experience', 'name']) {
    assert.ok(!src.includes(`params.set("${personal}"`), `cloud-pull 出现个人字段参数 ${personal}`);
  }
});
