/**
 * 评审回路（PRD-097/T3 第二批 G12+G13）——drafter–reviewer 分离的本地形态。
 *
 * 形态借鉴 ai-job-search 的 application-reviewer（独立只读角色 + 结构化反馈
 * 协议 + 机械修订），实现自研：单机单模型下做「角色分离」——reviewer 用独立
 * system prompt、只读输入（草稿 + 档案 + 机会）、结构化 JSON 返回；
 *drafter 侧机械执行通过校验的 edits（G13：old 必须逐字命中，失败不瞎改）。
 *
 * 数据主权红线：只经本地 Ollama（调用方注入 client，本模块零网络零 import fetch）；
 * 评审意见与修订都在本地落盘（新版本号），不发送任何内容。
 * 不代行：verdict 只是建议，改不改、用不用由人决定（新版本保留旧版可回退）。
 */

import type { Draft, DraftKind } from "./drafter.ts";
import { AI_DRAFT_MARKER } from "./drafter.ts";

/** G13 结构化协议：Part A 精确替换 + Part B 叙事（双轨，各有其位）。 */
export type ReviewEdit = {
  /** 必须逐字命中草稿原文的串（机械替换锚点；不命中即丢弃）。 */
  old: string;
  new: string;
  reason: string;
  /** grounding=事实对齐类，style=风格类（分开标，参照物纪律）。 */
  kind: "grounding" | "style";
};

export type ReviewReport = {
  /** "revise"（有必改项）或 "ok"（可用）。 */
  verdict: "revise" | "ok";
  edits: ReviewEdit[];
  /** 校验不过被丢弃的 edits（old 不在原文），如实呈现不静默。 */
  droppedEdits: { edit: ReviewEdit; why: string }[];
  mustFix: string[];
  notes: string[];
};

/** 协议不符（模型输出不可解析）——零修改显形，不猜。 */
export class ReviewProtocolError extends Error {
  constructor(message: string) {
    super(`评审协议不符（零修改）：${message}`);
    this.name = "ReviewProtocolError";
  }
}

/** 本地模型不可用——如实报告，不假装评审。 */
export class ReviewUnavailable extends Error {
  constructor(message: string) {
    super(`本地评审模型不可用，本次跳过：${message}`);
    this.name = "ReviewUnavailable";
  }
}

/** 评审输入的最小上下文（全部本地数据）。 */
export type ReviewContext = {
  profile: { education: string[]; experience: string[]; skills: string[]; interests: string[] };
  opp: { id: string; title: string; org: string; keywords?: string[] };
};

/** 调用方注入的本地模型 client（形状取自 ollama.ts 的 OllamaClient 子集）。 */
export type ReviewClient = {
  checkAvailability(): Promise<{ available: boolean; models: string[] }>;
  generate(prompt: string, system?: string): Promise<string>;
};

const REVIEWER_SYSTEM =
  "你是一位严格的首席研究员兼招生委员会成员，只输出 JSON，不输出任何解释性文字。";

function buildReviewerPrompt(
  draft: Draft,
  ctx: ReviewContext,
): string {
  return [
    `请以招生委员会视角评审以下${draft.kind} 草稿（机会：${ctx.opp.title} / ${ctx.opp.org}）。`,
    "评审要点：每句断言是否被申请人档案支撑（无据即删/改）；与机会方向的关联是否具体；不要编造新事实。",
    "申请人档案：",
    `- 教育：${ctx.profile.education.join("；")}`,
    `- 经历：${ctx.profile.experience.join("；") || "（空）"}`,
    `- 技能：${ctx.profile.skills.join("、") || "（空）"}`,
    `- 兴趣：${ctx.profile.interests.join("、") || "（空）"}`,
    `机会关键词：${(ctx.opp.keywords ?? []).join("、") || "（无）"}`,
    "---",
    draft.content,
    "---",
    "请只输出一行 JSON（中文值）：",
    '{"edits": [{"old": "草稿中逐字命中的原句片段", "new": "替换文本", "reason": "一句话理由", "kind": "grounding|style"}], "verdict": "revise|ok", "mustFix": ["必须人工处理的事项"], "notes": ["其他建议"]}',
    "约束：old 必须逐字取自草稿原文（找不到就别放进 edits）；不改事实、不新增档案里没有的经历。",
  ].join("\n");
}

function parseReviewJson(raw: string): {
  edits: ReviewEdit[];
  verdict: "revise" | "ok";
  mustFix: string[];
  notes: string[];
} {
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) throw new ReviewProtocolError("输出中无 JSON 对象");
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(m[0]) as Record<string, unknown>;
  } catch (e) {
    throw new ReviewProtocolError(`JSON 解析失败：${(e as Error).message}`);
  }
  const verdict = obj["verdict"] === "ok" ? "ok" : "revise";
  const strArr = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  const edits: ReviewEdit[] = [];
  if (Array.isArray(obj["edits"])) {
    for (const e of obj["edits"]) {
      if (typeof e !== "object" || e === null) continue;
      const rec = e as Record<string, unknown>;
      if (
        typeof rec["old"] === "string" && rec["old"].length > 0 &&
        typeof rec["new"] === "string"
      ) {
        edits.push({
          old: rec["old"],
          new: rec["new"],
          reason: typeof rec["reason"] === "string" ? rec["reason"] : "",
          kind: rec["kind"] === "style" ? "style" : "grounding",
        });
      }
    }
  }
  return { edits, verdict, mustFix: strArr(obj["mustFix"]), notes: strArr(obj["notes"]) };
}

/**
 * G12：评审草稿。先探测本地模型可用性（不可用 → ReviewUnavailable），
 * 再按 G13 协议解析；old 不在原文的 edits 丢弃并如实列出。
 */
export async function reviewDraft(
  draft: Draft,
  ctx: ReviewContext,
  client: ReviewClient,
): Promise<ReviewReport> {
  const avail = await client.checkAvailability();
  if (!avail.available) {
    throw new ReviewUnavailable("Ollama 未启动或无模型（brain27 interview 的语义复盘同样依赖它）");
  }
  const raw = await client.generate(buildReviewerPrompt(draft, ctx), REVIEWER_SYSTEM);
  const parsed = parseReviewJson(raw);
  const edits: ReviewEdit[] = [];
  const droppedEdits: { edit: ReviewEdit; why: string }[] = [];
  for (const e of parsed.edits) {
    if (draft.content.includes(e.old)) {
      edits.push(e);
    } else {
      droppedEdits.push({ edit: e, why: "old 未逐字命中草稿原文（防瞎改，已丢弃）" });
    }
  }
  return {
    verdict: parsed.verdict,
    edits,
    droppedEdits,
    mustFix: parsed.mustFix,
    notes: parsed.notes,
  };
}

/** G13：机械替换——只动逐字命中的串；AI 标注保持在新稿首部。 */
export function applyReview(content: string, edits: ReviewEdit[]): string {
  let out = content;
  for (const e of edits) {
    out = out.split(e.old).join(e.new);
  }
  if (!out.includes(AI_DRAFT_MARKER)) {
    return `> ⚠️ ${AI_DRAFT_MARKER}\n\n${out}`;
  }
  return out;
}

/** 供 CLI 打印的一屏摘要（评审结论 + 已应用/已丢弃 + 待人工项）。 */
export function renderReview(
  report: ReviewReport,
  newDraft: { id: string; version: number } | null,
): string {
  const lines: string[] = [];
  lines.push(`评审结论：${report.verdict === "ok" ? "可用（仍有建议见下）" : "需修订"}`);
  if (report.edits.length > 0) {
    lines.push(`已机械应用 ${report.edits.length} 处（新版本 ${newDraft ? newDraft.id : "未保存"}）：`);
    for (const e of report.edits) {
      lines.push(`  [${e.kind === "grounding" ? "事实对齐" : "风格"}] ${e.old.slice(0, 30)} → ${e.new.slice(0, 30)}（${e.reason}）`);
    }
  } else {
    lines.push("无自动应用项。");
  }
  for (const d of report.droppedEdits) {
    lines.push(`  ✗ 已丢弃：${d.edit.old.slice(0, 30)}…（${d.why}）`);
  }
  if (report.mustFix.length > 0) {
    lines.push("必须人工处理：");
    for (const m of report.mustFix) lines.push(`  - ${m}`);
  }
  for (const n of report.notes) lines.push(`  · ${n}`);
  lines.push("评审只是建议：用哪一版、改不改，由你决定（旧版本仍在库中可回退）。");
  return lines.join("\n");
}

export type { Draft, DraftKind };
