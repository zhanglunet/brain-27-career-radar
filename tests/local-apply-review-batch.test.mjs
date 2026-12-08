import assert from 'node:assert/strict';
import test from 'node:test';
import { draftPs, draftEmail } from '../lib/local-apply/drafter.ts';
import { auditDraft } from '../lib/local-apply/drafter.ts';
import { cmdDraftCheck } from '../lib/local-apply/cli.ts';
import { createDraftStore } from '../lib/local-apply/drafter.ts';
import {
  reviewDraft,
  applyReview,
  ReviewProtocolError,
} from '../lib/local-apply/reviewer.ts';

// PRD-097/T3 第二批（Batch B）：G8 事实审计 / G11 草稿自检 /
// G12+G13 评审回路（结构化协议 + 机械修订）。全合成数据、零网络
//（评审用注入的假 client，不连 Ollama）。

const opp = {
  id: 'syn-1',
  title: '脑机接口博士位',
  org: '合成大学',
  type: '博士',
  keywords: ['脑机接口', 'EEG'],
};
const profile = {
  name: '张三（占位）',
  education: ['实验心理学硕士'],
  experience: ['用 EEG 做过注意力实验'],
  skills: ['Python'],
  interests: ['脑机接口'],
};

// ── G8：断言条件化 + 审计回路 ──

test('G8: 无关键词支撑时不再无条件断言「高度相关」', () => {
  const weakOpp = { ...opp, keywords: ['古生物学'] };
  const ps = draftPs(weakOpp, profile);
  assert.doesNotMatch(ps, /高度相关/);
  // 有支撑时才允许出现
  const ps2 = draftPs(opp, profile);
  assert.match(ps2, /高度相关|方向一致/);
});

test('G8: 套磁信「契合」断言同样条件化', () => {
  const weakOpp = { ...opp, keywords: ['古生物学'] };
  const email = draftEmail(weakOpp, profile);
  assert.doesNotMatch(email, /方向契合/);
});

test('G8: auditDraft——无据断言被点名，有据断言放行', () => {
  const content = '我在脑机接口方向有深入研究（EEG 实验经历）。我的古生物学造诣深厚。';
  const r = auditDraft(content, profile, opp);
  assert.ok(r.some((c) => c.includes('古生物学')));
  assert.ok(!r.some((c) => c.includes('EEG')));
});

// ── G11：draft check（占位符/字数/标注）──

test('G11: cmdDraftCheck——占位符残留点名 + 标注在位检查', () => {
  const store = createDraftStore();
  const d1 = store.save('ps', 'syn-1', '> ⚠️ AI 草稿，需人工改写\n\n正文含 [待填写：姓名]。');
  const r1 = cmdDraftCheck(store, 'ps', 'syn-1');
  assert.equal(r1.placeholders, 1);
  assert.equal(r1.markerOk, true);
  assert.ok(!r1.pass);
  const d2 = store.save('ps', 'syn-1', '> ⚠️ AI 草稿，需人工改写\n\n完整正文，无占位符。');
  const r2 = cmdDraftCheck(store, 'ps', 'syn-1');
  assert.equal(r2.placeholders, 0);
  assert.ok(r2.pass);
});

test('G11: 无草稿时报错不猜', () => {
  const store = createDraftStore();
  assert.throws(() => cmdDraftCheck(store, 'ps', 'none-1'), /无草稿/);
});

// ── G12/G13：评审回路（注入假 client，零网络） ──

function fakeClient(reply) {
  return {
    checkAvailability: async () => ({ available: true, models: ['fake'] }),
    generate: async () => reply,
  };
}

const draft = {
  id: 'ps:syn-1:v1',
  kind: 'ps',
  opportunityId: 'syn-1',
  version: 1,
  createdAt: '2026-12-08T00:00:00Z',
  marker: 'AI 草稿，需人工改写',
  content: '我对脑机接口有浓厚兴趣，古生物学造诣深厚。',
};

test('G12: 评审协议——合法 JSON 的 edits 被解析', async () => {
  const reply = JSON.stringify({
    edits: [
      { old: '古生物学造诣深厚', new: '在 EEG 注意力实验中积累了对该方向的实证理解', reason: '无据断言替换为有据表述', kind: 'grounding' },
    ],
    verdict: 'revise',
    mustFix: ['补一段具体研究经历'],
    notes: ['结构可以'],
  });
  const r = await reviewDraft(draft, { profile, opp }, fakeClient(reply));
  assert.equal(r.verdict, 'revise');
  assert.equal(r.edits.length, 1);
  assert.equal(r.edits[0].kind, 'grounding');
  assert.deepEqual(r.mustFix, ['补一段具体研究经历']);
});

test('G13: old 不在原文的 edit 被丢弃并点名（失败不瞎改）', async () => {
  const reply = JSON.stringify({
    edits: [
      { old: '不存在的句子', new: 'x', reason: 'r', kind: 'style' },
      { old: '浓厚兴趣', new: '持续兴趣', reason: '措辞', kind: 'style' },
    ],
    verdict: 'revise',
    mustFix: [],
    notes: [],
  });
  const r = await reviewDraft(draft, { profile, opp }, fakeClient(reply));
  assert.equal(r.edits.length, 1); // 只有第二条合法
  assert.ok(r.droppedEdits.length === 1);
});

test('G13: 非 JSON 输出 → 协议错误，零修改', async () => {
  await assert.rejects(
    reviewDraft(draft, { profile, opp }, fakeClient('我觉得挺好的')),
    ReviewProtocolError,
  );
});

test('G13: applyReview——机械替换只动命中串；无标注入参补标注、有标注不重复', () => {
  const edits = [
    { old: '浓厚兴趣', new: '持续兴趣', reason: 'r', kind: 'style' },
  ];
  const out = applyReview(draft.content, edits);
  assert.ok(out.includes('持续兴趣'));
  assert.ok(out.includes('AI 草稿，需人工改写')); // 无标注入参 → 补回
  const marked = `> ⚠️ AI 草稿，需人工改写\n\n${draft.content}`;
  const out2 = applyReview(marked, edits);
  assert.equal((out2.match(/AI 草稿，需人工改写/g) ?? []).length, 1); // 不重复叠标注
});

test('G12: 本地模型不可用 → 明确报 ReviewUnavailable，不假装评审', async () => {
  const { ReviewUnavailable } = await import('../lib/local-apply/reviewer.ts');
  const down = {
    checkAvailability: async () => ({ available: false, models: [] }),
    generate: async () => { throw new Error('unreachable'); },
  };
  await assert.rejects(
    reviewDraft(draft, { profile, opp }, down),
    ReviewUnavailable,
  );
});
