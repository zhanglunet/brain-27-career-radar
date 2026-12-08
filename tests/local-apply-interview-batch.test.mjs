import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateQuestions, mockFollowUp, runMockWithAnswers, semanticReviewPoints } from '../lib/local-apply/interview.ts';
import { cmdInterview } from '../lib/local-apply/cli.ts';
import { createDraftStore } from '../lib/local-apply/drafter.ts';

// PRD-097/T3 第二批（Batch C）：G14 面试读草稿一致性 / G15 STAR 例子库 /
// G16 mock 交互接线（含非交互 --answers 形态）/ G17 语义复盘。全合成数据、零网络。

const opp = {
  id: 'syn-1',
  title: '脑机接口博士位',
  org: '合成大学',
  keywords: ['脑机接口', 'EEG'],
};
const profile = {
  degree: '实验心理学硕士',
  researchInterests: ['脑机接口'],
  skills: ['Python'],
  experience: ['用 EEG 做过注意力实验'],
};

// ── G14：备面与已写材料的一致性衔接 ──

test('G14: 有草稿时面试准备带一致性简报；无草稿不出现', () => {
  const cache = [opp];
  const store = createDraftStore();
  store.save('ps', opp.id, '> ⚠️ AI 草稿，需人工改写\n\n# 个人陈述：研究兴趣在脑机接口方向。');
  const withDrafts = cmdInterview(cache, profile, opp.id, new Date(), store);
  assert.match(withDrafts.text, /一致性简报/);
  assert.match(withDrafts.text, /不能超出纸面写的/);
  assert.match(withDrafts.text, /ps:syn-1:v1/);
  const noDrafts = cmdInterview(cache, profile, opp.id, new Date(), createDraftStore());
  assert.doesNotMatch(noDrafts.text, /一致性简报/);
});

// ── G15：STAR 例子库映射 ──

const starProfile = {
  ...profile,
  starExamples: [
    {
      title: 'EEG 注意力实验',
      situation: '实验室需要在线注意力监测数据',
      task: '设计并采集 20 名被试数据',
      action: '搭建 EEG 采集流水线并用 Python 清洗',
      result: '论文一篇在投',
    },
  ],
};

test('G15: 有 STAR 例子的题目带可用例子映射；无例子不硬造', () => {
  const withStar = generateQuestions(opp, starProfile, []);
  assert.ok(withStar.some((q) => q.suggestedAngle.includes('可用例子')));
  const noStar = generateQuestions(opp, profile, []);
  assert.ok(!noStar.some((q) => q.suggestedAngle.includes('可用例子')));
});

// ── G16：mock 接线（规则追问 + 非交互批跑形态） ──

test('G16: mockFollowUp——过短回答触发追问，充分回答不追', () => {
  assert.ok(mockFollowUp('做过一点') !== null);
  assert.equal(mockFollowUp('我用 Python 搭建了 EEG 采集与清洗流水线，设计对照实验，采集二十名被试数据，最终产出论文一篇在投，其中我负责全部信号处理与统计分析'), null);
});

test('G16: runMockWithAnswers——全流程状态机接通并出复盘', () => {
  const r = runMockWithAnswers(opp, profile, [], [
    '我的研究问题是注意力在线监测，方法用 EEG 与 Python 流水线，我的贡献是独立完成采集到分析全链路，结果是一篇论文在投',
    '我选贵组因为方向一致且平台数据好',
    '短板是数学基础，我正在补线性代数并每周做题',
    '最弱的是英语口语，我每周参加组会英文汇报练习',
    '补充回答：还做过脑机接口课程项目',
    '未来五年我想做临床转化，毕业后进研究机构',
  ]);
  assert.ok(r.session.completedAt);
  assert.ok(r.review.length > 0);
  assert.match(r.text, /复盘/);
});

// ── G17：语义复盘（注入假 client，零网络；不可用回退启发式） ──

function fakeClient(reply) {
  return {
    checkAvailability: async () => ({ available: true, models: ['fake'] }),
    generate: async () => reply,
  };
}

test('G17: semanticReviewPoints——JSON 点评被解析', async () => {
  const session = runMockWithAnswers(opp, profile, [], [
    '我用 Python 搭建了 EEG 流水线并产出论文，贡献是独立完成全链路分析',
    '选贵组因为方向一致',
    '短板是数学，正在补',
  ]).session;
  const reply = JSON.stringify({
    points: [
      { kind: 'strength', text: '回答有方法有结果，贡献边界清楚' },
      { kind: 'gap', text: '第二题动机仍偏泛，未点名具体工作' },
    ],
  });
  const pts = await semanticReviewPoints(session, fakeClient(reply));
  assert.equal(pts.length, 2);
  assert.equal(pts[1].kind, 'gap');
});

test('G17: 模型不可用 → 语义复盘如实失败（调用方回退启发式）', async () => {
  const session = runMockWithAnswers(opp, profile, [], ['占位回答一句']).session;
  const down = {
    checkAvailability: async () => ({ available: false, models: [] }),
    generate: async () => { throw new Error('unreachable'); },
  };
  await assert.rejects(() => semanticReviewPoints(session, down));
});
