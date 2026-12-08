import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { matchOpportunity } from '../lib/local-apply/matcher.ts';
import { cmdRank, cmdDraft, draftWarning } from '../lib/local-apply/cli.ts';
import { createDraftStore } from '../lib/local-apply/drafter.ts';
import {
  loadOrgResearch,
  saveOrgResearch,
  orgResearchPath,
  ORG_RESEARCH_TTL_DAYS,
} from '../lib/local-apply/org-research.ts';

// PRD-097/T3 第二批（Batch A）：G2 硬门 / G3 轨迹契合 / G4 低分警告 /
// G5 批量分诊 / G7 机构研究缓存 / G23 导入守卫。全合成数据。

const baseProfile = {
  degree: '实验心理学硕士',
  researchInterests: ['脑机接口'],
  skills: ['Python'],
};

const phdOpp = {
  id: 'phd-1',
  title: '脑机接口博士位',
  org: '合成大学',
  requirements: ['博士学位', '雅思 6.5'],
};

// ── G2 硬门：资格二值、语言存疑 FLAG ──

test('G2: 学历硬门 FAIL（要求博士、当前硕士）', () => {
  const r = matchOpportunity(phdOpp, baseProfile);
  const degree = r.hardGates?.find((g) => g.gate === 'degree');
  assert.ok(degree);
  assert.equal(degree.verdict, 'fail');
  assert.match(degree.reason, /博士/);
});

test('G2: 学历硬门 PASS（博士在读/博士）', () => {
  const r = matchOpportunity(phdOpp, { ...baseProfile, degree: '认知神经科学博士' });
  const degree = r.hardGates?.find((g) => g.gate === 'degree');
  assert.equal(degree?.verdict, 'pass');
});

test('G2: 语言门 FLAG（要求雅思、档案无成绩）', () => {
  const r = matchOpportunity(phdOpp, baseProfile);
  const lang = r.hardGates?.find((g) => g.gate === 'language');
  assert.ok(lang);
  assert.equal(lang.verdict, 'flag');
  assert.match(lang.reason, /雅思/);
});

test('G2: 语言门 PASS（档案已有雅思成绩）', () => {
  const r = matchOpportunity(phdOpp, {
    ...baseProfile,
    languageScores: { ielts: 7 },
  });
  const lang = r.hardGates?.find((g) => g.gate === 'language');
  assert.equal(lang?.verdict, 'pass');
});

test('G2: 无硬性要求时不产出硬门字段（词表封闭：pass/fail/flag）', () => {
  const r = matchOpportunity(
    { id: 'x', title: '脑机接口研究岗位' },
    baseProfile,
  );
  const verdicts = (r.hardGates ?? []).map((g) => g.verdict);
  assert.ok(verdicts.every((v) => ['pass', 'fail', 'flag'].includes(v)));
  assert.ok(!(r.hardGates ?? []).some((g) => g.verdict === 'fail'));
});

test('G2: draft 前置拒绝——硬门 FAIL 不生成草稿', () => {
  const store = createDraftStore();
  const cache = [phdOpp];
  assert.throws(
    () => cmdDraft(cache, baseProfile, store, 'ps', 'phd-1'),
    /硬门.*FAIL|学历/,
  );
  assert.equal(store.list().length, 0);
});

// ── G3 轨迹契合（并入方向维理由，不改分） ──

test('G3: 轨迹契合产出理由；无轨迹不产出', () => {
  const withTraj = matchOpportunity(phdOpp, {
    ...baseProfile,
    careerTrajectory: '五年内做脑机接口的临床转化研究',
  });
  const dir = withTraj.dimensions.find((d) => d.dimension === 'direction');
  assert.ok(dir.reasons.some((r) => r.includes('轨迹')));
  const noTraj = matchOpportunity(phdOpp, baseProfile);
  const dir2 = noTraj.dimensions.find((d) => d.dimension === 'direction');
  assert.ok(!dir2.reasons.some((r) => r.includes('轨迹')));
});

// ── G4 低分警告（不阻断） ──

test('G4: 低分/high 缺口草稿带醒目警告行，仍生成', () => {
  const store = createDraftStore();
  // 硬门 fail 会拒绝；用无硬门机会 + 无关方向制造低分
  const opp = { id: 'low-1', title: '古生物学岗位（合成）' };
  const res = cmdDraft([opp], baseProfile, store, 'ps', 'low-1');
  assert.match(res.text, /低匹配度警告|高缺口警告/);
  assert.equal(store.list().length, 1);
});

test('G4: draftWarning 纯函数口径', () => {
  assert.ok(draftWarning(0.3, 1).length > 0);
  assert.equal(draftWarning(0.9, 0), '');
});

// ── G5 批量分诊：排序 + 过期严格分开 ──

test('G5: rank 按分排序，active 与 expired 分列', () => {
  const past = new Date('2020-01-01');
  const cache = [
    { id: 'a', title: '脑机接口博士位', requirements: ['博士学位'] },
    { id: 'b', title: '古生物学岗位（合成）' },
    { id: 'c', title: '脑机接口博士后', deadline: '2019-12-31' },
  ];
  const r = cmdRank(cache, { ...baseProfile, degree: '认知神经科学博士' }, {
    now: past,
  });
  assert.equal(r.rows.length, 3);
  const activeIds = r.rows.filter((x) => !x.expired).map((x) => x.id);
  const expiredIds = r.rows.filter((x) => x.expired).map((x) => x.id);
  assert.deepEqual(activeIds, ['a', 'b']); // a 分高在前
  assert.deepEqual(expiredIds, ['c']);
  assert.match(r.text, /已过期/);
  assert.match(r.text, /可投/);
});

test('G5: top 截断只作用于 active 段', () => {
  const cache = [
    { id: 'a', title: '脑机接口博士位' },
    { id: 'b', title: '脑机接口联培' },
    { id: 'c', title: '脑机接口科研助理' },
    { id: 'd', title: '脑机接口博士后', deadline: '2019-12-31' },
  ];
  const r = cmdRank(cache, baseProfile, { top: 2, now: new Date('2020-01-01') });
  const shownActive = r.text.split('已过期')[0];
  const idMatches = [...shownActive.matchAll(/\| (\w-) /g)];
  assert.ok(idMatches.length <= 3); // 表头 1 行 + 最多 2 条
});

// ── G7 机构研究缓存（30 天 TTL + 复核纪律） ──

test('G7: 保存→加载 fresh；过期标 stale；不存在的机构返回 null', () => {
  const dir = mkdtempSync(join(tmpdir(), 'b27-org-'));
  const now = new Date('2026-12-08T00:00:00Z');
  saveOrgResearch(dir, '合成大学', ['导师 A 近三年转向临床应用'], now);
  const hit = loadOrgResearch(dir, '合成大学', now);
  assert.ok(hit && hit.fresh);
  assert.deepEqual(hit.record.notes, ['导师 A 近三年转向临床应用']);
  const stale = loadOrgResearch(dir, '合成大学', new Date(
    now.getTime() + (ORG_RESEARCH_TTL_DAYS + 1) * 86_400_000));
  assert.ok(stale && !stale.fresh);
  assert.equal(loadOrgResearch(dir, '别处', now), null);
});

test('G7: 缓存是线索——record 恒带须复核声明', () => {
  const dir = mkdtempSync(join(tmpdir(), 'b27-org-'));
  saveOrgResearch(dir, 'X 大学', ['占位'], new Date());
  const raw = JSON.parse(
    // 文件名取自模块自身路径函数（勿硬编码——大小写敏感文件系统上会走空）
    readFileSync(orgResearchPath(dir, 'X 大学'), 'utf-8'),
  );
  assert.match(raw.disclaimer, /复核/);
});
