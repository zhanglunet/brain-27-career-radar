import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * PRD-097/T5 验收钉值（brain #47 / trend #491）：
 * ① 差距清单 26 项在验收报告全部有交代（22 落地 + 4 决策关闭 = 84.6% ≥ 80%）；
 * ② 复用合规：G1 MIT 署名 + 仓级第三方声明 + 形态借鉴声明在位；
 * ③ 回归口径：本文件所在套件即回归（npm run verify 全量跑）。
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const report = readFileSync(
  join(root, 'docs/plans/2026-12-08-prd097-t5-acceptance.md'),
  'utf-8',
);
const gapList = readFileSync(
  join(root, 'docs/plans/2026-10-20-prd080-gap-list.md'),
  'utf-8',
);

test('T5-1: 26 项逐项复算——每个 G 编号在报告中有交代', () => {
  for (let i = 1; i <= 26; i += 1) {
    const id = `| G${i} |`;
    assert.ok(report.includes(id), `验收报告缺 G${i} 行`);
  }
});

test('T5-1: 关闭率口径钉值（22 落地 / 4 决策关闭 / 84.6%）', () => {
  assert.match(report, /22\/26 = 84\.6%/);
  assert.match(report, /≥ 80%/);
  for (const decisionClosed of ['G6', 'G10', 'G22', 'G25']) {
    assert.ok(report.includes(`| ${decisionClosed} | 不学·决策关闭`), `${decisionClosed} 应为决策关闭`);
  }
});

test('T5-1: 差距清单底账在库（T2 交付物可复核）', () => {
  assert.match(gapList, /结论分布.*抄 1 项.*改 21 项.*不学 4 项/);
});

test('T5-2: 复用合规——G1 MIT 署名与仓级声明在位', () => {
  const guard = readFileSync(join(root, 'lib/local-apply/posting-guard.ts'), 'utf-8');
  assert.match(guard, /Adapted from MadsLorentzen\/ai-job-search \(MIT License\)/);
  assert.ok(existsSync(join(root, 'THIRD_PARTY_NOTICES.md')));
  const notice = readFileSync(join(root, 'THIRD_PARTY_NOTICES.md'), 'utf-8');
  assert.match(notice, /MIT License/);
  assert.match(notice, /posting-guard\.ts/);
});

test('T5-2: 形态借鉴声明在位（零代码复用如实标注）', () => {
  const reviewer = readFileSync(join(root, 'lib/local-apply/reviewer.ts'), 'utf-8');
  assert.match(reviewer, /形态借鉴/);
  const org = readFileSync(join(root, 'lib/local-apply/org-research.ts'), 'utf-8');
  assert.match(org, /形态借鉴/);
});

test('T5-2: 偏差如实注记（G20 真网未跑 / G26 实证数据待真实使用）', () => {
  assert.match(report, /真网联调.*未跑/);
  assert.match(report, /待真实使用数据产生后补/);
});
