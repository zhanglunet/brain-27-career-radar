import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createApplicationStore,
  APPLICATION_STATUSES,
  TERMINAL_STATUSES,
  STATUS_RANK,
} from '../lib/local-apply/applications.ts';
import { mapCloudOpportunity, CLOUD_API_BASE } from '../lib/local-apply/cloud-pull.ts';

// PRD-097/T3 第二批（Batch D）：G18 申请状态跟踪 / G21 归档 /
// G20 云端只读拉取 / G24 setup。全合成数据；云端拉取用注入假 fetch 零真网。

// ── G18：tracker + 状态词表单点 + 不倒退 + 终态不覆盖 ──

test('G18: 状态词表单点定义且封闭', () => {
  assert.deepEqual([...APPLICATION_STATUSES], [
    'drafting', 'submitted', 'interview', 'offer', 'rejected', 'withdrawn',
  ]);
  assert.ok(TERMINAL_STATUSES.has('offer'));
  assert.ok(!TERMINAL_STATUSES.has('interview'));
});

test('G18: 全生命周期推进', () => {
  const dir = mkdtempSync(join(tmpdir(), 'b27-app-'));
  const s = createApplicationStore({ path: join(dir, 'a.db') });
  const t0 = new Date('2026-12-08T00:00:00Z');
  s.mark('opp-1', 'drafting', '开始写 PS', t0);
  s.mark('opp-1', 'submitted', '12-10 提交', new Date(t0.getTime() + 86400000));
  s.mark('opp-1', 'interview', '12-15 一面', new Date(t0.getTime() + 2 * 86400000));
  s.mark('opp-1', 'offer', '口头 offer', new Date(t0.getTime() + 3 * 86400000));
  const rec = s.get('opp-1');
  assert.equal(rec.status, 'offer');
  assert.equal(rec.history.length, 4);
  s.close();
});

test('G18: 状态不倒退（offer 回 interview 拒绝）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'b27-app-'));
  const s = createApplicationStore({ path: join(dir, 'a.db') });
  s.mark('opp-1', 'interview');
  assert.throws(() => s.mark('opp-1', 'submitted'), /倒退/);
  s.close();
});

test('G18: 终态行永不覆盖（offer 后再 mark 拒绝；同态附注也拒）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'b27-app-'));
  const s = createApplicationStore({ path: join(dir, 'a.db') });
  s.mark('opp-1', 'offer');
  assert.throws(() => s.mark('opp-1', 'rejected'), /终态/);
  assert.throws(() => s.mark('opp-1', 'offer', '补注'), /终态/);
  s.close();
});

test('G18: 未知状态拒绝（词表封闭）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'b27-app-'));
  const s = createApplicationStore({ path: join(dir, 'a.db') });
  assert.throws(() => s.mark('opp-1', 'hired'), /词表/);
  s.close();
});

// ── G21：投递归档（冻结草稿版本 + 机会快照） ──

test('G21: archive 冻结快照，后续草稿新版本不影响快照', () => {
  const dir = mkdtempSync(join(tmpdir(), 'b27-app-'));
  const s = createApplicationStore({ path: join(dir, 'a.db') });
  const drafts = [
    { id: 'ps:opp-1:v1', kind: 'ps', opportunityId: 'opp-1', version: 1, createdAt: 't1', marker: 'm', content: 'v1 正文' },
  ];
  const opp = { id: 'opp-1', title: '岗位', org: '机构', body: 'JD 原文' };
  s.mark('opp-1', 'drafting');
  s.archive('opp-1', drafts, opp);
  const snap1 = s.snapshot('opp-1');
  assert.equal(snap1.drafts[0].content, 'v1 正文');
  assert.equal(snap1.opportunity.body, 'JD 原文');
  // 冻结：再归档第二次被拒（一投递一快照）
  assert.throws(() => s.archive('opp-1', drafts, opp), /快照/);
  s.close();
});

// ── G20：云端只读拉取（映射 + 红线） ──

test('G20: mapCloudOpportunity 白名单映射（枚举外字段丢弃不猜）', () => {
  const row = {
    id: 'c-1', name: '脑机接口博士位', org: '合成大学',
    kind: '博士', status: '立即行动', fit: '', location: '英国 London',
    deadline: '2026-12-31', deadlineAt: '2026-12-31', deadlineStatus: 'confirmed',
    fundingType: 'full', mastersEligible: true,
    tags: ['脑机接口', 'EEG'], authenticityState: 'trusted',
    why: '方向契合', action: '尽快联系',
  };
  const m = mapCloudOpportunity(row);
  assert.equal(m.id, 'c-1');
  assert.equal(m.title, '脑机接口博士位');
  assert.equal(m.deadline, '2026-12-31');
  assert.equal(m.funding, 'full');
  assert.deepEqual(m.keywords, ['脑机接口', 'EEG']);
  assert.equal(m.authenticity?.state, 'trusted');
  assert.match(m.body ?? '', /方向契合/);
  // 枚举外资助（self_funded/unknown）→ 丢弃
  const m2 = mapCloudOpportunity({ ...row, fundingType: 'self_funded', authenticityState: 'unverified' });
  assert.equal(m2.funding, undefined);
  assert.equal(m2.authenticity, undefined);
});

test('G20: 端点恒为白名单只读 API（GET、无个人字段）', async () => {
  assert.equal(CLOUD_API_BASE, 'https://radar.openagent.hk');
  let captured;
  const fakeFetch = async (url, init) => {
    captured = { url: String(url), method: init?.method ?? 'GET' };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        generatedAt: 't', page: 1, pageSize: 1, total: 1,
        opportunities: [{
          id: 'c-1', name: 'x', org: 'y', kind: '博士', location: '', tags: [],
          deadlineAt: null, fundingType: 'unknown', authenticityState: 'unverified',
          why: '', action: '',
        }],
      }),
    };
  };
  const { fetchCloudOpportunities } = await import('../lib/local-apply/cloud-pull.ts');
  const r = await fetchCloudOpportunities({ query: '脑机接口', fetchFn: fakeFetch });
  assert.equal(r.items.length, 1);
  assert.ok(captured.url.startsWith('https://radar.openagent.hk/api/opportunities?'));
  assert.equal(captured.method, 'GET');
  assert.ok(!captured.url.includes('profile') && !captured.url.includes('degree'));
});

// ── G24：setup 向导（非交互导入 + 校验） ──

test('G24: buildProfileFromAnswers 校验必填与枚举', async () => {
  const { buildProfileFromAnswers } = await import('../lib/local-apply/cli.ts');
  const ok = buildProfileFromAnswers({
    degree: '实验心理学硕士',
    researchInterests: '脑机接口, 认知神经科学',
    skills: 'Python; EEG',
    name: '张三（占位）',
    fundingNeed: 'full',
    ielts: '7',
  });
  assert.equal(ok.degree, '实验心理学硕士');
  assert.deepEqual(ok.researchInterests, ['脑机接口', '认知神经科学']);
  assert.deepEqual(ok.skills, ['Python', 'EEG']);
  assert.equal(ok.languageScores?.ielts, 7);
  assert.equal(ok.fundingNeed, 'full');
  assert.throws(() => buildProfileFromAnswers({ degree: '', researchInterests: '' }), /degree/);
  assert.throws(() => buildProfileFromAnswers({ degree: 'x', researchInterests: 'y', fundingNeed: '很多' }), /fundingNeed/);
});
