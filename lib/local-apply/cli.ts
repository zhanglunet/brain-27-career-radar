/**
 * brain27 CLI —— PRD-080 生产落地-1：把 T2/T3/T4 串成命令行。
 *
 * 数据主权红线（T1 设计 §二/§五）：
 * - 本模块永不发起网络请求（无 fetch / WebSocket / 子进程联网）；
 * - 个人档案、草稿、评估结果只读本地文件、只写本地文件，绝不上云；
 * - v0.1 的 `pull` 从本地 JSON 文件读机会情报（真实 MCP/摘要 API 接线是后续事项，
 *   见 ISSUE_FOLLOWUP_MCP_WIRING）。
 * - 面试为非交互版（只出题）；交互式模拟是后续事项。
 * - 草稿存储为 SQLite 落盘（~/.brain27/brain27.db，PRD-097/T3 接线 sqlite-store.ts，接口与内存版一致）。
 */

import {
  matchOpportunity,
  type MatchOpportunity,
  type LocalProfile as MatcherProfile,
  type MatchResult,
} from "./matcher.ts";
import {
  draftCv,
  draftPs,
  draftEmail,
  AI_DRAFT_MARKER,
  auditDraft,
  type DraftKind,
  type DraftStore,
  type Draft,
  type OpportunityInput as DrafterOpportunity,
  type UserProfile as DrafterProfile,
  type GapAnalysis,
  type GapItem as DrafterGapItem,
  type GapDimension as DrafterGapDimension,
} from "./drafter.ts";
import {
  reviewDraft,
  applyReview,
  renderReview,
  ReviewUnavailable,
} from "./reviewer.ts";
import {
  generateQuestions,
  INTERVIEW_CATEGORY_LABELS,
  startMockSession,
  answerQuestion,
  completeSession,
  mockFollowUp,
  runMockWithAnswers,
  semanticReviewPoints,
  type LocalOpportunity as InterviewOpportunity,
  type LocalProfile as InterviewProfile,
  type GapItem as InterviewGapItem,
  type GapDimension as InterviewGapDimension,
  type InterviewQuestion,
} from "./interview.ts";
import { authenticityDisplay } from "../authenticity/display.ts";

// ── CLI 档案：T2 档案为正，另加 T3/T4 需要的可选字段 ──

/** CLI 统一档案（JSON 文件形状）。绝不上云。 */
export type CliProfile = MatcherProfile & {
  /** 姓名（可选；T3 套磁信/PS 用，无则用占位符）。 */
  name?: string;
  /** 研究/项目经历，每条一句话（T3/T4 用）。 */
  experience?: string[];
};

/** 本地机会缓存（pull 产物）。 */
export type OpportunityCache = MatchOpportunity[];

// ── 适配器：三模块并行开发，类型各自为政，CLI 做最小转换 ──
// （统一类型是后续事项；此处转换逻辑有损，已在注释写明。）

function toDrafterOpportunity(o: MatchOpportunity): DrafterOpportunity {
  return {
    id: o.id,
    title: o.title,
    org: o.org ?? "未知机构",
    type: o.type ?? "unknown",
    region: o.region,
    deadline: o.deadline ?? null,
    keywords: o.keywords,
    mentors: o.mentors,
    description: o.body,
  };
}

function toDrafterProfile(p: CliProfile): DrafterProfile {
  return {
    name: p.name,
    education: [p.degree],
    experience: p.experience ?? [],
    skills: p.skills,
    interests: p.researchInterests,
  };
}

function toInterviewOpportunity(o: MatchOpportunity): InterviewOpportunity {
  return {
    id: o.id,
    title: o.title,
    org: o.org ?? "未知机构",
    type: o.type,
    region: o.region,
    funding: o.funding,
    deadline: o.deadline ?? null,
    keywords: o.keywords,
    mentor: o.mentors,
    description: o.body,
  };
}

function toInterviewProfile(p: CliProfile): InterviewProfile {
  return {
    education: [p.degree],
    researchInterests: p.researchInterests,
    skills: p.skills,
    experience: p.experience ?? [],
  };
}

/**
 * T2 的缺口是字符串（带维度前缀），T3/T4 要结构化 GapItem。
 * 按前缀推断维度；推断失败兜底为方向维度（v0.1 有损，文档已注明）。
 */
function adaptGaps(
  gaps: string[],
): { drafter: DrafterGapItem[]; interview: InterviewGapItem[] } {
  const drafter: DrafterGapItem[] = [];
  const interview: InterviewGapItem[] = [];
  for (const g of gaps) {
    let dDim: DrafterGapDimension = "direction";
    let iDim: InterviewGapDimension = "research_direction";
    if (g.startsWith("导师缺口")) {
      dDim = "mentor";
      iDim = "mentor";
    } else if (
      g.startsWith("类型不匹配") ||
      g.startsWith("地区不匹配") ||
      g.startsWith("资助不满足") ||
      g.startsWith("已过截止日") ||
      g.startsWith("学历门槛")
    ) {
      dDim = "eligibility";
      iDim = "requirements";
    }
    const severity = g.startsWith("已过截止日") || g.startsWith("学历门槛") ? "high" : "medium";
    drafter.push({ dimension: dDim, severity, detail: g });
    interview.push({ dimension: iDim, severity, description: g });
  }
  return { drafter, interview };
}

function toGapAnalysis(result: MatchResult): GapAnalysis {
  return {
    opportunityId: result.opportunityId,
    score: result.score,
    gaps: adaptGaps(result.gaps).drafter,
  };
}

// ── pull：校验 + 过滤 ──

const PULL_WHITELIST = [
  "id",
  "title",
  "org",
  "type",
  "region",
  "funding",
  "deadline",
  "body",
  "keywords",
  "mentors",
  "requirements",
  "authenticity",
] as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function toStringArray(v: unknown): string[] | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v)) return undefined;
  const out = v.filter((x): x is string => typeof x === "string");
  return out;
}

/** 校验单条机会：只要 id/title 为字符串即收录，其余按白名单字段取值。 */
function sanitizeOpportunity(raw: unknown): MatchOpportunity | null {
  if (!isRecord(raw)) return null;
  const id = raw["id"];
  const title = raw["title"];
  if (typeof id !== "string" || id.length === 0) return null;
  if (typeof title !== "string" || title.length === 0) return null;
  const opp: MatchOpportunity = { id, title };
  const get = (k: string): unknown => raw[k];
  if (typeof get("org") === "string") opp.org = get("org") as string;
  if (typeof get("type") === "string") opp.type = get("type") as MatchOpportunity["type"];
  if (typeof get("region") === "string") opp.region = get("region") as MatchOpportunity["region"];
  if (typeof get("funding") === "string") opp.funding = get("funding") as MatchOpportunity["funding"];
  if (typeof get("deadline") === "string" || get("deadline") === null)
    opp.deadline = get("deadline") as string | null;
  if (typeof get("body") === "string") opp.body = get("body") as string;
  const keywords = toStringArray(get("keywords"));
  if (keywords) opp.keywords = keywords;
  const mentors = toStringArray(get("mentors"));
  if (mentors) opp.mentors = mentors;
  const requirements = toStringArray(get("requirements"));
  if (requirements) opp.requirements = requirements;
  // PRD-176/T2（T1 §2.3）：authenticity 只读继承，内部只做 state/checkedAt
  // 字符串校验；缺字段 = unverified（老 cache.json 零迁移）。
  const authenticityRaw = get("authenticity");
  if (isRecord(authenticityRaw) && typeof authenticityRaw["state"] === "string" &&
      ["trusted", "pending", "suspicious"].includes(authenticityRaw["state"])) {
    const authenticity: NonNullable<MatchOpportunity["authenticity"]> = {
      state: authenticityRaw["state"] as NonNullable<MatchOpportunity["authenticity"]>["state"],
    };
    if (typeof authenticityRaw["checkedAt"] === "string") {
      authenticity.checkedAt = authenticityRaw["checkedAt"];
    }
    if (Array.isArray(authenticityRaw["signals"])) {
      const signals = authenticityRaw["signals"].filter(
        (s: unknown): s is { code: string; detail: string } =>
          isRecord(s) && typeof s["code"] === "string" && typeof s["detail"] === "string",
      );
      if (signals.length > 0) authenticity.signals = signals;
    }
    opp.authenticity = authenticity;
  }
  return opp;
}

export type PullOptions = {
  /** 按机会类型过滤（字符串精确匹配，如 "ra"）。 */
  type?: string;
  /** 按地区过滤（字符串精确匹配，如 "英国"）。 */
  region?: string;
};

export type PullResult = {
  cached: OpportunityCache;
  total: number;
  kept: number;
  dropped: number;
};

/**
 * pull：从本地 JSON（数组）读入机会，做白名单校验 + 可选过滤。
 * v0.1 不做网络拉取；真实 MCP/摘要 API 接线是后续事项。
 */
export function cmdPull(raw: unknown, opts: PullOptions = {}): PullResult {
  const arr = Array.isArray(raw) ? raw : [];
  const total = arr.length;
  let dropped = 0;
  const kept: MatchOpportunity[] = [];
  for (const item of arr) {
    const opp = sanitizeOpportunity(item);
    if (!opp) {
      dropped += 1;
      continue;
    }
    if (opts.type !== undefined && opp.type !== opts.type) {
      dropped += 1;
      continue;
    }
    if (opts.region !== undefined && opp.region !== opts.region) {
      dropped += 1;
      continue;
    }
    kept.push(opp);
  }
  return { cached: kept, total, kept: kept.length, dropped };
}

// ── match：T2 ──

function findOpportunity(cache: OpportunityCache, id: string): MatchOpportunity {
  const opp = cache.find((o) => o.id === id);
  if (!opp) throw new Error(`机会不存在：${id}（先用 brain27 pull 拉取/载入机会）`);
  return opp;
}

export type MatchCommandResult = {
  result: MatchResult;
  text: string;
};

export function cmdMatch(
  cache: OpportunityCache,
  profile: CliProfile,
  opportunityId: string,
  now: Date = new Date(),
): MatchCommandResult {
  const opp = findOpportunity(cache, opportunityId);
  const result = matchOpportunity(opp, profile, { now });
  const lines: string[] = [];
  lines.push(`匹配度 ${result.score.toFixed(2)}（${opp.title} / ${opp.org ?? "未知机构"}）`);
  for (const d of result.dimensions) {
    const label =
      d.dimension === "direction" ? "方向" : d.dimension === "mentor" ? "导师" : "条件";
    lines.push(`  ${label} ${d.score.toFixed(2)}×${d.weight}：${d.reasons.join("；")}`);
  }
  // G2 硬门：资格/语言二值判定（fail ✗ / flag ⚠），置于维度之后、缺口之前。
  for (const g of result.hardGates ?? []) {
    const mark = g.verdict === "fail" ? "✗" : g.verdict === "flag" ? "⚠" : "✓";
    lines.push(`  硬门[${g.gate === "degree" ? "资格" : "语言"}] ${mark} ${g.reason}`);
  }
  if (result.gaps.length > 0) {
    lines.push(`缺口 ${result.gaps.length} 项：`);
    for (const g of result.gaps) lines.push(`  - ${g}`);
  } else {
    lines.push("无明显缺口");
  }
  lines.push(result.summary);
  lines.push(guardText(result));
  lines.push(authenticityText(opp, result));
  return { result, text: lines.join("\n") };
}

/** 门禁是审查信号，不构成来源访问许可或申请授权。 */
function guardText(result: MatchResult): string {
  const flags = result.guardFlags ?? [];
  if (flags.length === 0) return "内容检查：未检出已知风险（不代表安全或接入许可）；申请/提交须人工核验，CLI 不提供投递。";
  // 只展示类别，不把第三方载荷原样写到终端（可能包含控制字符）。
  return `内容检查：待人工确认，命中 ${flags.length} 项：${[...new Set(flags.map(f => f.kind))].join("、")}。禁止生成草稿、申请或提交；请人工核对来源正文与网站限制，不得绕过访问限制。`;
}

// ── 真实性展示（PRD-176/T3，trend #882；T1 §2.3/§3.3/§5.2）──

/**
 * 「真实性」行（match 输出行尾追加，T1 §5.2）。展示口径取自
 * lib/authenticity/display.ts（T1 §3.3 单一来源）：
 * 缺字段 = unverified（灰色「未复核」）；本地不产生终审 state，以云端为准。
 */
export function authenticityText(opp: MatchOpportunity, result?: MatchResult): string {
  const display = authenticityDisplay(opp.authenticity?.state);
  const checkedAt = opp.authenticity?.checkedAt ? `（复核于 ${opp.authenticity.checkedAt}）` : "";
  const base = `真实性：${display.label}${checkedAt}${display.hint ? `——${display.hint}` : ""}`;
  // 本地 signals 与云端 state 冲突时按更严者呈现警示（T1 §2.3）：
  // 云端说「可信」而本地 posting-guard 命中 → 提示按更严口径人工核对。
  const localHits = result?.guardFlags?.length ?? 0;
  if (opp.authenticity?.state === "trusted" && localHits > 0) {
    return `${base}；注意：本地内容检查命中 ${localHits} 项，与云端「可信」结论不一致——按更严者呈现，请人工核对后再使用`;
  }
  return base;
}

// ── rank：批量分诊（PRD-097/T3 G5）──

export type RankRow = {
  id: string;
  title: string;
  org?: string;
  score: number;
  /** 已过截止日（与「不合格」严格分开，单独成列）。 */
  expired: boolean;
  /** 硬门 FAIL（资格不满足；分高也不建议投）。 */
  hardFail: boolean;
};

export type RankOptions = {
  /** shortlist 截断条数（只作用于未过期段），默认 10。 */
  top?: number;
  now?: Date;
};

export type RankResult = {
  rows: RankRow[];
  text: string;
};

/**
 * G5 批量分诊：缓存内全部机会一次评估，按分排序出 shortlist；
 * 已过截止日的机会与在投机会严格分开（过期排后、单独标注，不混排）。
 * 纯本地：只遍历缓存 + matchOpportunity 纯函数。
 */
export function cmdRank(
  cache: OpportunityCache,
  profile: CliProfile,
  opts: RankOptions = {},
): RankResult {
  const now = opts.now ?? new Date();
  const top = opts.top ?? 10;
  const rows: RankRow[] = cache.map((opp) => {
    const r = matchOpportunity(opp, profile, { now });
    const expired = (() => {
      if (!opp.deadline) return false;
      const dl = new Date(opp.deadline);
      return !Number.isNaN(dl.getTime()) && dl.getTime() < now.getTime();
    })();
    return {
      id: opp.id,
      title: opp.title,
      org: opp.org,
      score: r.score,
      expired,
      hardFail: (r.hardGates ?? []).some((g) => g.verdict === "fail"),
    };
  });
  const active = rows.filter((r) => !r.expired).sort((a, b) => b.score - a.score);
  const expired = rows.filter((r) => r.expired).sort((a, b) => b.score - a.score);
  const lines: string[] = [];
  lines.push(`批量分诊：缓存 ${cache.length} 条，可投 ${active.length} 条，已过期 ${expired.length} 条（严格分开）`);
  lines.push(`## 可投 shortlist（前 ${Math.min(top, active.length)} / ${active.length}）`);
  lines.push("| ID | 匹配度 | 硬门 | 标题 |");
  for (const r of active.slice(0, top)) {
    lines.push(`| ${r.id} | ${r.score.toFixed(2)} | ${r.hardFail ? "✗ 资格不合格" : "—"} | ${r.title}${r.org ? ` / ${r.org}` : ""} |`);
  }
  if (expired.length > 0) {
    lines.push("## 已过期（不建议投，单列不混排）");
    lines.push("| ID | 匹配度 | 标题 |");
    for (const r of expired) {
      lines.push(`| ${r.id} | ${r.score.toFixed(2)} | ${r.title} |`);
    }
  }
  lines.push("排序仅按规则分；资格是否投由硬门列与用户裁决（brain27 match <id> 看逐维理由）。");
  return { rows, text: lines.join("\n") };
}

// ── draft：T3 ──

/**
 * G4 低分/高缺口警告（轻量确认门形态：本地生成免费，只警告不阻断）。
 * 返回警告行；无风险返回空串。
 */
export function draftWarning(score: number, highGapCount: number): string {
  const parts: string[] = [];
  if (score < 0.5) parts.push(`低匹配度警告（${score.toFixed(2)} < 0.50）`);
  if (highGapCount > 0) parts.push(`高缺口 ${highGapCount} 项`);
  if (parts.length === 0) return "";
  return `⚠ ${parts.join("；")}——草稿仍按原样生成，强烈建议先核对硬门与缺口清单再决定是否使用。`;
}

export type DraftCommandResult = {
  draft: Draft;
  text: string;
};

const DRAFT_FNS: Record<DraftKind, (opp: DrafterOpportunity, profile: DrafterProfile, analysis?: GapAnalysis) => string> = {
  cv: draftCv,
  ps: draftPs,
  email: (opp, profile) => draftEmail(opp, profile),
};

export function cmdDraft(
  cache: OpportunityCache,
  profile: CliProfile,
  store: DraftStore,
  kind: DraftKind,
  opportunityId: string,
  now: Date = new Date(),
): DraftCommandResult {
  const opp = findOpportunity(cache, opportunityId);
  // 先跑 T2 拿缺口，再喂给 T3（链式调用）。
  const matchResult = matchOpportunity(opp, profile, { now });
  if (matchResult.guardFlags?.length) throw new Error(guardText(matchResult));
  // G2 硬门 FAIL：资格不满足，拒绝生成（fail-close；flag 只提示不拦）。
  const failGates = (matchResult.hardGates ?? []).filter((g) => g.verdict === "fail");
  if (failGates.length > 0) {
    throw new Error(
      `硬门 FAIL，拒绝生成草稿：${failGates.map((g) => g.reason).join("；")}`,
    );
  }
  const analysis = toGapAnalysis(matchResult);
  const content = DRAFT_FNS[kind](
    toDrafterOpportunity(opp),
    toDrafterProfile(profile),
    analysis,
  );
  const draft = store.save(kind, opportunityId, content);
  const kindLabel = kind === "cv" ? "简历建议" : kind === "ps" ? "个人陈述" : "套磁信";
  const highGaps = analysis.gaps.filter((g) => g.severity === "high").length;
  const warning = draftWarning(matchResult.score, highGaps);
  const lines = [
    `已保存草稿 ${draft.id}（${kindLabel}，版本 v${draft.version}，匹配度 ${matchResult.score.toFixed(2)}）`,
  ];
  if (warning) lines.push(warning);
  lines.push(guardText(matchResult), "---", content);
  return { draft, text: lines.join("\n") };
}

// ── check：草稿自检（PRD-097/T3 G11，检查不可跳过——发前必过一遍） ──

export type DraftCheckResult = {
  /** `[待填写` 残留数（最可能真实发生的交付事故）。 */
  placeholders: number;
  /** 正文字符数（不含标注块）。 */
  chars: number;
  /** AI 标注在位。 */
  markerOk: boolean;
  /** 占位符清零且标注在位才算过。 */
  pass: boolean;
  text: string;
};

export function cmdDraftCheck(
  store: DraftStore,
  kind: DraftKind,
  opportunityId: string,
): DraftCheckResult {
  const draft = store.get(kind, opportunityId);
  if (!draft) throw new Error(`无草稿：${kind} / ${opportunityId}（先 brain27 draft 生成）`);
  const placeholders = (draft.content.match(/\[待填写/g) ?? []).length;
  const markerOk = draft.content.includes(AI_DRAFT_MARKER);
  const pass = placeholders === 0 && markerOk;
  const lines = [
    `草稿自检：${draft.id}（v${draft.version}）`,
    `- 占位符残留：${placeholders} 处${placeholders > 0 ? "——发前必须清零" : " ✓"}`,
    `- AI 标注：${markerOk ? "在位 ✓" : "缺失 ✗（不得去掉标注）"}`,
    `- 篇幅：${draft.content.length} 字符`,
    pass ? "结论：可进入人工改写。" : "结论：未过——清掉占位符/补回标注后再查一次。",
  ];
  return { placeholders, chars: draft.content.length, markerOk, pass, text: lines.join("\n") };
}

// ── review：评审回路（PRD-097/T3 G12+G13，本地 Ollama 独立角色评审） ──

export type ReviewCommandResult = {
  /** 机械应用后保存的新版本；无合法 edits 时为 null（原文不动）。 */
  newDraft: Draft | null;
  text: string;
};

export async function cmdReview(
  cache: OpportunityCache,
  profile: CliProfile,
  store: DraftStore,
  kind: DraftKind,
  opportunityId: string,
  client: Parameters<typeof reviewDraft>[2],
): Promise<ReviewCommandResult> {
  const draft = store.get(kind, opportunityId);
  if (!draft) throw new Error(`无草稿：${kind} / ${opportunityId}`);
  const opp = findOpportunity(cache, opportunityId);
  const report = await reviewDraft(
    draft,
    {
      profile: toDrafterProfile(profile),
      opp: {
        id: opp.id,
        title: opp.title,
        org: opp.org ?? "未知机构",
        keywords: opp.keywords,
      },
    },
    client,
  );
  let newDraft: Draft | null = null;
  if (report.edits.length > 0) {
    // G13：机械替换 → 存为新版本（旧版保留可回退；用不用新版由人决定）。
    newDraft = store.save(kind, opportunityId, applyReview(draft.content, report.edits));
  }
  // 附 G8 审计结果（对原稿跑一遍确定性审计，与模型评审互相印证）。
  const unsupported = auditDraft(draft.content, toDrafterProfile(profile), toDrafterOpportunity(opp));
  const auditNote =
    unsupported.length > 0
      ? `\nG8 确定性审计另点名 ${unsupported.length} 句无据断言（逐句核对后删或补据）。`
      : "\nG8 确定性审计：未发现无据断言。";
  return { newDraft, text: renderReview(report, newDraft) + auditNote };
}

// ── interview：T4（v0.1 非交互，只出题） ──

export type InterviewCommandResult = {
  questions: InterviewQuestion[];
  text: string;
};

export function cmdInterview(
  cache: OpportunityCache,
  profile: CliProfile,
  opportunityId: string,
  now: Date = new Date(),
  store?: DraftStore,
): InterviewCommandResult {
  const opp = findOpportunity(cache, opportunityId);
  // 先跑 T2 拿缺口，再喂给 T4（链式调用）。
  const matchResult = matchOpportunity(opp, profile, { now });
  const gaps = adaptGaps(matchResult.gaps).interview;
  const questions = generateQuestions(
    toInterviewOpportunity(opp),
    toInterviewProfile(profile),
    gaps,
  );
  const lines: string[] = [];
  lines.push(
    `面试准备：${opp.title} / ${opp.org ?? "未知机构"}（${questions.length} 题，v0.1 非交互版；交互模拟见 brain27 mock）`,
  );
  lines.push(guardText(matchResult));
  // G14 一致性简报：备面从已写材料出发——T3 写的 PS 说了什么，这里必须知道。
  const drafts = store ? store.list(opportunityId) : [];
  if (drafts.length > 0) {
    lines.push("## 一致性简报（面试间说的不能超出纸面写的；超出部分先补进材料）");
    for (const d of drafts) {
      const kindLabel = d.kind === "cv" ? "简历建议" : d.kind === "ps" ? "个人陈述" : "套磁信";
      const body = d.content.replace(/^>.*$/gm, "").replace(/\s+/g, " ").trim();
      lines.push(`- ${d.id}（${kindLabel}）：${body.slice(0, 80)}${body.length > 80 ? "…" : ""}`);
    }
  }
  let n = 0;
  for (const q of questions) {
    n += 1;
    const label = INTERVIEW_CATEGORY_LABELS[q.category] ?? q.category;
    lines.push(`[${label}] ${n}. ${q.question}`);
    lines.push(`    考察：${q.intent}；思路：${q.suggestedAngle}`);
  }
  return { questions, text: lines.join("\n") };
}

// ── status：本地盘点 ──

export type StatusResult = {
  text: string;
  counts: {
    opportunities: number;
    drafts: number;
    profile: string;
    /** 真实性分布（PRD-176/T3；缺字段计 unverified）。 */
    authenticity: { unverified: number; trusted: number; pending: number; suspicious: number };
  };
};

export function cmdStatus(
  cache: OpportunityCache,
  profile: CliProfile,
  store: DraftStore,
): StatusResult {
  const drafts = store.list();
  // 真实性分布（T1 §3.3 展示口径；缺字段 = unverified，老 cache.json 零迁移）。
  const authenticity = { unverified: 0, trusted: 0, pending: 0, suspicious: 0 };
  for (const opp of cache) {
    const state = opp.authenticity?.state ?? "unverified";
    if (state === "trusted" || state === "pending" || state === "suspicious") {
      authenticity[state] += 1;
    } else {
      authenticity.unverified += 1;
    }
  }
  const authLine =
    `- 真实性：已核验·可信 ${authenticity.trusted} · 待验证 ${authenticity.pending} · ` +
    `可疑 ${authenticity.suspicious} · 未复核 ${authenticity.unverified}`;
  const lines = [
    "brain27 本地状态（纯本地：本命令不发送任何数据）",
    `- 档案：${profile.degree}（兴趣：${profile.researchInterests.join("、") || "未填"}）`,
    `- 缓存机会：${cache.length} 条`,
    authLine,
    `- 草稿：${drafts.length} 份${drafts.length > 0 ? `（${drafts.map((d) => d.id).join("、")}）` : ""}`,
  ];
  if (authenticity.suspicious > 0) {
    const suspiciousIds = cache
      .filter((o) => o.authenticity?.state === "suspicious")
      .map((o) => o.id);
    lines.push(
      `  注意：${suspiciousIds.length} 条被标记「可疑」（${suspiciousIds.join("、")}）——展示仅作参考，投递前须人工复核`,
    );
  }
  return {
    text: lines.join("\n"),
    counts: {
      opportunities: cache.length,
      drafts: drafts.length,
      profile: profile.degree,
      authenticity,
    },
  };
}

// ── app：申请状态跟踪 + 归档（PRD-097/T3 第二批 G18+G21） ──

/** G24：档案问答 → CliProfile（校验必填与枚举；setup 与 --json 导入共用）。 */
export function buildProfileFromAnswers(
  answers: Record<string, string>,
): CliProfile {
  const degree = (answers.degree ?? "").trim();
  if (!degree) throw new Error("degree 必填（当前学历，如「实验心理学硕士」）");
  const list = (v: string | undefined): string[] =>
    (v ?? "").split(/[,;，；]/).map((s) => s.trim()).filter(Boolean);
  const researchInterests = list(answers.researchInterests);
  if (researchInterests.length === 0) {
    throw new Error("researchInterests 必填（逗号/分号分隔，至少一个方向）");
  }
  const profile: CliProfile = {
    degree,
    researchInterests,
    skills: list(answers.skills),
  };
  const name = (answers.name ?? "").trim();
  if (name) profile.name = name;
  const mentors = list(answers.mentorsOfInterest);
  if (mentors.length > 0) profile.mentorsOfInterest = mentors;
  const regions = list(answers.targetRegions);
  if (regions.length > 0) profile.targetRegions = regions as CliProfile["targetRegions"];
  const experience = list(answers.experience);
  if (experience.length > 0) profile.experience = experience;
  const fundingNeed = (answers.fundingNeed ?? "").trim();
  if (fundingNeed) {
    if (fundingNeed !== "full" && fundingNeed !== "partial" && fundingNeed !== "any") {
      throw new Error("fundingNeed 只能是 full/partial/any");
    }
    profile.fundingNeed = fundingNeed;
  }
  const scores: { ielts?: number; toefl?: number; gre?: number } = {};
  for (const key of ["ielts", "toefl", "gre"] as const) {
    const raw = (answers[key] ?? "").trim();
    if (raw) {
      const n = Number(raw);
      if (Number.isNaN(n) || n <= 0) throw new Error(`${key} 须为正数`);
      scores[key] = n;
    }
  }
  if (Object.keys(scores).length > 0) profile.languageScores = scores;
  const traj = (answers.careerTrajectory ?? "").trim();
  if (traj) profile.careerTrajectory = traj;
  return profile;
}

/** `app` 命令族（状态跟踪 + 归档；只依赖本地 SQLite/--db 与公开缓存）。 */
export async function runAppCommand(
  positional: string[],
  flags: Record<string, string | boolean>,
  defaults: { cache: string },
): Promise<number> {
  const {
    createApplicationStore,
    APPLICATION_STATUSES,
    APPLICATION_STATUS_LABELS,
  } = await import("./applications.ts");
  const { createSqliteDraftStore } = await import("./sqlite-store.ts");
  const [sub, id, status] = positional;
  const appStore = createApplicationStore();
  try {
    if (sub === "list") {
      const rows = appStore.list();
      if (rows.length === 0) {
        console.log("暂无申请记录（brain27 app mark <id> <status> 开始跟踪）");
        return 0;
      }
      console.log(`申请跟踪：${rows.length} 条（词表：${APPLICATION_STATUSES.join("/")}；不倒退、终态不覆盖）`);
      for (const r of rows) {
        console.log(`- ${r.opportunityId}：${APPLICATION_STATUS_LABELS[r.status]}（更新于 ${r.updatedAt}）`);
      }
      return 0;
    }
    if (sub === "mark") {
      if (!id || !status) throw new Error("app mark 用法：brain27 app mark <opportunity-id> <status> [--note 备注]");
      const note = flagString(flags, "note");
      const rec = appStore.mark(id, status as never, note);
      console.log(`已推进：${rec.opportunityId} → ${APPLICATION_STATUS_LABELS[rec.status]}（历史 ${rec.history.length} 步）`);
      return 0;
    }
    if (sub === "show") {
      if (!id) throw new Error("app show 用法：brain27 app show <opportunity-id>");
      const rec = appStore.get(id);
      if (!rec) throw new Error(`无记录：${id}`);
      console.log(`${rec.opportunityId}：${APPLICATION_STATUS_LABELS[rec.status]}`);
      for (const e of rec.history) {
        console.log(`  ${e.at} ${e.status}${e.note ? `（${e.note}）` : ""}`);
      }
      const snap = appStore.snapshot(id);
      if (snap) {
        console.log(`归档快照（${snap.archivedAt}）：草稿 ${snap.drafts.length} 份 + 机会「${snap.opportunity.title}」快照`);
      }
      return 0;
    }
    if (sub === "archive") {
      if (!id) throw new Error("app archive 用法：brain27 app archive <opportunity-id>（冻结当前最新草稿 + 机会快照）");
      // 机会快照从公开缓存取（只取公开字段）。
      let opp: { id: string; title: string; body?: string };
      try {
        const cacheRaw = await loadJsonFile(defaults.cache);
        const found = cmdPull(cacheRaw).cached.find((o) => o.id === id);
        if (!found) throw new Error(`缓存中无此机会：${id}`);
        opp = { id: found.id, title: found.title, body: found.body };
      } catch (e) {
        throw new Error(`归档需要机会快照，读缓存失败：${(e as Error).message}`);
      }
      // 冻结各 kind 最新版草稿。
      const draftStore = createSqliteDraftStore();
      try {
        const kinds: DraftKind[] = ["cv", "ps", "email"];
        const drafts = kinds
          .map((k) => draftStore.get(k, id))
          .filter((d): d is Draft => d !== undefined)
          .map((d) => ({ id: d.id, kind: d.kind, version: d.version, content: d.content }));
        if (drafts.length === 0) {
          throw new Error("无草稿可归档（先 brain27 draft 生成并人工定稿）");
        }
        const snap = appStore.archive(id, drafts, opp);
        console.log(`已冻结归档：${snap.drafts.length} 份草稿 + 机会快照（${snap.archivedAt}；一投递一快照，不可重归档）`);
        return 0;
      } finally {
        draftStore.close();
      }
    }
    console.error("app 用法：brain27 app <list|mark|show|archive> [args]");
    return 1;
  } finally {
    appStore.close();
  }
}

/** G24：setup 档案建档入口（问答式 or --json 导入；写 0600）。 */
export async function runSetupCommand(
  flags: Record<string, string | boolean>,
  defaultProfilePath: string,
): Promise<number> {
  const { writeFile, chmod } = await import("node:fs/promises");
  const { dirname } = await import("node:path");
  const { mkdir } = await import("node:fs/promises");
  const out = flagString(flags, "out") ?? defaultProfilePath;
  const jsonIn = flagString(flags, "json");
  const force = flags["force"] === true;
  let profile: CliProfile;
  if (jsonIn) {
    const raw = (await loadJsonFile(jsonIn)) as Record<string, string>;
    profile = buildProfileFromAnswers(raw);
  } else {
    const { createInterface } = await import("node:readline/promises");
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const ask = async (q: string): Promise<string> => ((await rl.question(q)) as string).trim();
    try {
      console.log("brain27 setup——问答式建档（个人档案只写本机，绝不上云）");
      const answers: Record<string, string> = {
        degree: await ask("当前学历（必填，如「实验心理学硕士」）："),
        researchInterests: await ask("研究兴趣（必填，逗号分隔）："),
        skills: await ask("技能关键词（逗号分隔，可空）："),
        name: await ask("姓名（可空，PS/套磁信用）："),
        fundingNeed: await ask("资助需求 full/partial/any（可空）："),
        ielts: await ask("雅思成绩（可空）："),
        toefl: await ask("托福成绩（可空）："),
        gre: await ask("GRE 成绩（可空）："),
        careerTrajectory: await ask("五年路径一句话（可空，G3 轨迹契合用）："),
      };
      profile = buildProfileFromAnswers(answers);
    } finally {
      rl.close();
    }
  }
  const { access } = await import("node:fs/promises");
  let exists = false;
  try {
    await access(out);
    exists = true;
  } catch {
    exists = false;
  }
  if (exists && !force) {
    console.error(`档案已存在：${out}（--force 覆盖；建议先备份）`);
    return 1;
  }
  await mkdir(dirname(out), { recursive: true, mode: 0o700 });
  await writeFile(out, JSON.stringify(profile, null, 2) + "\n", "utf-8");
  await chmod(out, 0o600).catch(() => undefined);
  console.log(`档案已写入（0600）：${out}`);
  console.log("可选字段（mentorsOfInterest/targetRegions/experience/starExamples）用 --json 导入或手编；见 docs/plans/2026-10-19-local-apply-design.md");
  return 0;
}

// ── 参数解析与入口 ──

export const HELP_TEXT = `brain27 —— 本地申请助手（PRD-080）

纯本地保证：所有命令只读本地文件、只写本地文件，不向任何服务器发送数据。
个人档案、草稿、评估结果永不出机器。

用法：
  brain27 pull --input <opportunities.json> [--type <type>] [--region <region>] [--cache <path>]
      从本地 JSON 载入机会情报到本地缓存
  brain27 pull --cloud "<搜索词>" [--region R] [--kind K] [--pages N] [--cache <path>]
      云端只读拉取（PRD-097 G20）：白名单 GET 公开机会 API，与本地缓存按 id 合并
  brain27 setup [--json <answers.json>] [--out <path>] [--force]
      档案建档向导（PRD-097 G24）：问答式或 JSON 导入；写 0600，绝不上云
  brain27 app <list|mark|show|archive> [id] [status] [--note t] [--db <path>]
      申请状态跟踪（PRD-097 G18）：词表封闭、不倒退、终态不覆盖；
      archive 冻结提交版草稿+机会快照（G21，一投递一快照）
  brain27 rank [--top N] [--profile <path>] [--cache <path>]
      批量分诊（PRD-097 G5）：全缓存一次评估排序出 shortlist；已过期单列不混排
  brain27 match <opportunity-id> [--profile <path>] [--cache <path>]
      T2 匹配度评估 + 缺口分析（含硬门：资格 FAIL 拒绝草稿、语言 FLAG 存疑交用户）
  brain27 draft <cv|ps|email> <opportunity-id> [--profile <path>] [--cache <path>]
      T3 草稿生成（本地存档、版本化；草稿带 AI 标注，需人工改写；
      低分/高缺口先出警告——G4；硬门 FAIL 拒绝——G2）
  brain27 check <cv|ps|email> <opportunity-id> [--db <path>]
      草稿自检（PRD-097 G11）：占位符残留/标注在位/篇幅——检查不可跳过，发前必过
  brain27 review <cv|ps|email> <opportunity-id> [--profile <path>] [--cache <path>] [--db <path>]
      评审回路（PRD-097 G12/G13）：本地 Ollama 独立角色评审 + 结构化协议
      （合法 edits 机械存为新版本，旧版保留；模型不可用则如实跳过）
  brain27 interview <opportunity-id> [--profile <path>] [--cache <path>]
      T4 面试问题集（v0.1 非交互版；交互式模拟是后续事项）
  brain27 org show <机构名> | org save <机构名> <笔记文本>
      机构研究缓存（PRD-097 G7）：30 天 TTL；缓存是线索，入稿前须复核
  brain27 status [--profile <path>] [--cache <path>]
      本地数据盘点
  brain27 approvals <list|show|approve|reject|cancel> [id] [--status <七态|all>] [--opportunity <id>] [--note <text>] [--json] [--db <path>]
      批准队列本地确认入口（PRD-175/T3）：列出待批 / 查看含审计留痕 /
      批准 / 拒绝 / 撤回；每条决定追加写入本地审计（append-only）。
      批准 ≠ 执行：执行仍须经批准门唯一执行口（gate.execute）。

命中内容检查风险时，草稿生成禁止，须人工核对来源；无自动申请或提交命令。

默认路径：--profile ~/.brain27/profile.json，--cache ~/.brain27/cache.json，--db ~/.brain27/brain27.db`;

// ── 机构研究缓存（PRD-097/T3 G7）：本地 JSON，30 天 TTL ──

async function orgResearchDir(): Promise<string> {
  const { homedir } = await import("node:os");
  const { join } = await import("node:path");
  const root = process.env.BRAIN27_HOME ?? join(homedir(), ".brain27");
  return join(root, "org-research");
}

/** `org show/save` 子命令（分派于档案加载之前，与 approvals 同款）。 */
export async function runOrgCommand(positional: string[]): Promise<number> {
  const { loadOrgResearch, saveOrgResearch, ORG_RESEARCH_DISCLAIMER } = await import(
    "./org-research.ts"
  );
  const [sub, org, ...rest] = positional;
  if (sub !== "show" && sub !== "save") {
    console.error("org 用法：brain27 org show <机构名> | brain27 org save <机构名> <笔记文本>");
    return 1;
  }
  if (!org) {
    console.error("org 缺少 <机构名>");
    return 1;
  }
  const dir = await orgResearchDir();
  if (sub === "show") {
    const hit = loadOrgResearch(dir, org);
    if (!hit) {
      console.log(`无「${org}」研究缓存——先从云端情报下钻，再 brain27 org save 入库`);
      return 0;
    }
    const state = hit.fresh ? `fresh（30 天内）` : "stale（超 30 天，须复核后再用）";
    console.log(`机构研究缓存：${hit.record.org}（${state}，checkedAt ${hit.record.checkedAt}）`);
    for (const n of hit.record.notes) console.log(`- ${n}`);
    console.log(`⚠ ${ORG_RESEARCH_DISCLAIMER}`);
    return 0;
  }
  const note = rest.join(" ").trim();
  if (!note) {
    console.error("org save 需要 <笔记文本>（一条一行可用 ; 分隔）");
    return 1;
  }
  const notes = note.split(/;\s*/).filter(Boolean);
  const record = saveOrgResearch(dir, org, notes);
  console.log(`已保存「${record.org}」研究缓存 ${record.notes.length} 条（${record.checkedAt}）`);
  console.log(`⚠ ${ORG_RESEARCH_DISCLAIMER}`);
  return 0;
}

export type ParsedArgs = {
  // PRD-175/T3（trend #877）追加 "approvals"；PRD-097/T3 第二批追加
  // "rank"/"org"（G5/G7）、"check"/"review"（G11/G12+G13）、"mock"（G16/G17）
  // 与 "app"/"setup"（G18/G21/G24）。
  command: "pull" | "rank" | "match" | "draft" | "check" | "review" | "interview" | "mock" | "org" | "app" | "setup" | "status" | "approvals" | "help";
  positional: string[];
  flags: Record<string, string | boolean>;
};

/** 极简参数解析：command + 位置参数 + --key value / --key=value。 */
export function parseArgs(argv: string[]): ParsedArgs {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  let command: ParsedArgs["command"] = "help";
  const rest = [...argv];
  if (rest.length > 0 && !rest[0].startsWith("-")) {
    const c = rest.shift() as string;
    if (c === "pull" || c === "rank" || c === "match" || c === "draft" || c === "check" || c === "review" || c === "interview" || c === "mock" || c === "org" || c === "app" || c === "setup" || c === "status" || c === "approvals") {
      command = c;
    } else {
      return { command: "help", positional: [], flags: {} };
    }
  }
  let i = 0;
  while (i < rest.length) {
    const tok = rest[i];
    if (tok.startsWith("--")) {
      const eq = tok.indexOf("=");
      if (eq >= 0) {
        flags[tok.slice(2, eq)] = tok.slice(eq + 1);
      } else if (i + 1 < rest.length && !rest[i + 1].startsWith("--")) {
        flags[tok.slice(2)] = rest[i + 1];
        i += 1;
      } else {
        flags[tok.slice(2)] = true;
      }
    } else {
      positional.push(tok);
    }
    i += 1;
  }
  return { command, positional, flags };
}

// ── 文件 IO（薄层；测试不碰真实 home） ──

export async function loadJsonFile(path: string): Promise<unknown> {
  const { readFile } = await import("node:fs/promises");
  return JSON.parse(await readFile(path, "utf-8"));
}

export async function saveJsonFile(path: string, data: unknown): Promise<void> {
  const { writeFile, mkdir } = await import("node:fs/promises");
  const { dirname } = await import("node:path");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(data, null, 2) + "\n", "utf-8");
}

/** 默认路径（仅 main 调用；测试传显式路径，不读真实 home）。 */
export async function defaultPaths(): Promise<{ profile: string; cache: string }> {
  const { homedir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = join(homedir(), ".brain27");
  return { profile: join(dir, "profile.json"), cache: join(dir, "cache.json") };
}

function flagString(flags: Record<string, string | boolean>, key: string): string | undefined {
  const v = flags[key];
  return typeof v === "string" ? v : undefined;
}

/**
 * CLI 入口（薄层）：参数解析 + 文件 IO + 命令分发 + 输出。
 * 返回进程退出码（0 成功，非 0 失败）。
 */
export async function main(argv: string[]): Promise<number> {
  const parsed = parseArgs(argv);
  if (parsed.command === "help") {
    console.log(HELP_TEXT);
    return 0;
  }
  const defaults = await defaultPaths();
  const profilePath = flagString(parsed.flags, "profile") ?? defaults.profile;
  const cachePath = flagString(parsed.flags, "cache") ?? defaults.cache;

  // PRD-175/T3（trend #877）：approvals 命令族在加载档案/缓存之前分派——
  // 批准队列只依赖本地 SQLite（--db），与 profile/cache 文件无关；
  // 现有命令的代码路径零改动（T1 §5.2）。
  if (parsed.command === "approvals") {
    const { runApprovals } = await import("./approval-cli.ts");
    return runApprovals(parsed.positional, parsed.flags);
  }
  // PRD-097/T3 G7：org 研究缓存同样只依赖本地 JSON，先于档案分派。
  if (parsed.command === "org") {
    return runOrgCommand(parsed.positional);
  }
  // PRD-097/T3 G18/G21：app 状态跟踪与归档（本地 SQLite + 公开缓存）。
  if (parsed.command === "app") {
    return runAppCommand(parsed.positional, parsed.flags, { cache: cachePath });
  }
  // PRD-097/T3 G24：setup 档案建档（问答式；--json 非交互导入）。
  if (parsed.command === "setup") {
    return runSetupCommand(parsed.flags, profilePath);
  }
  // PRD-097/T3 G11：check 只依赖本地 SQLite 草稿库（--db），先于档案分派。
  if (parsed.command === "check") {
    const [kind, id] = parsed.positional;
    if (!kind || !id) throw new Error("check 用法：brain27 check <cv|ps|email> <opportunity-id>");
    const { createSqliteDraftStore } = await import("./sqlite-store.ts");
    const store = createSqliteDraftStore();
    try {
      const r = cmdDraftCheck(store, kind as DraftKind, id);
      console.log(r.text);
      return r.pass ? 0 : 1;
    } finally { store.close(); }
  }

  try {
    if (parsed.command === "pull") {
      // G20：--cloud "<query>" 走白名单只读 API 拉公开机会（GET、零个人字段）。
      const cloudFlag = parsed.flags["cloud"];
      const cloudQuery = typeof cloudFlag === "string" ? cloudFlag : undefined;
      if (cloudFlag !== undefined) {
        const { fetchCloudOpportunities } = await import("./cloud-pull.ts");
        const pagesRaw = flagString(parsed.flags, "pages");
        const cloud = await fetchCloudOpportunities({
          query: cloudQuery || undefined,
          region: flagString(parsed.flags, "region"),
          pages: pagesRaw !== undefined ? Number(pagesRaw) || 1 : 1,
        });
        // 与既有缓存合并（按 id 去重，云端条目更新本地同 id）。
        let existing: OpportunityCache = [];
        try {
          existing = cmdPull(await loadJsonFile(cachePath)).cached;
        } catch {
          existing = []; // 无缓存文件视为空
        }
        const byId = new Map(existing.map((o) => [o.id, o]));
        for (const item of cloud.items) byId.set(item.id, item);
        const merged = [...byId.values()];
        await saveJsonFile(cachePath, merged);
        console.log(
          `云端拉取：${cloud.items.length} 条（总库 ${cloud.total}，快照 ${cloud.fetchedAt}），合并后缓存 ${merged.length} 条 → ${cachePath}`,
        );
        return 0;
      }
      const inputPath = flagString(parsed.flags, "input");
      if (!inputPath) throw new Error("pull 需要 --input <opportunities.json> 或 --cloud \"<搜索词>\"");
      const raw = await loadJsonFile(inputPath);
      const result = cmdPull(raw, {
        type: flagString(parsed.flags, "type"),
        region: flagString(parsed.flags, "region"),
      });
      await saveJsonFile(cachePath, result.cached);
      console.log(
        `已缓存 ${result.kept} 条机会（共 ${result.total} 条，丢弃 ${result.dropped} 条）→ ${cachePath}`,
      );
      return 0;
    }

    const cacheRaw = await loadJsonFile(cachePath);
    const pullResult = cmdPull(cacheRaw);
    const cache = pullResult.cached;
    const profileRaw = await loadJsonFile(profilePath);
    const profile = profileRaw as CliProfile;
    if (typeof profile.degree !== "string" || !Array.isArray(profile.researchInterests)) {
      throw new Error(`档案文件格式不正确：${profilePath}（需要 degree/researchInterests）`);
    }
    if (parsed.command === "status") {
      const { createSqliteDraftStore } = await import("./sqlite-store.ts");
      const store = createSqliteDraftStore();
      try {
        console.log(cmdStatus(cache, profile, store).text);
        return 0;
      } finally { store.close(); }
    }
    const opportunityId = parsed.positional[0];
    if (parsed.command === "rank") {
      const topRaw = flagString(parsed.flags, "top");
      const top = topRaw !== undefined ? Math.max(1, Math.min(100, Number(topRaw) || 10)) : 10;
      console.log(cmdRank(cache, profile, { top }).text);
      return 0;
    }
    if (!opportunityId) throw new Error(`缺少 <opportunity-id>，用法见 brain27 ${parsed.command} --help`);
    if (parsed.command === "match") {
      console.log(cmdMatch(cache, profile, opportunityId).text);
      return 0;
    }
    if (parsed.command === "interview") {
      // G14：备面时带上已写材料（本地 SQLite 草稿库）出一致性简报。
      // 简报是增强项：库开不了（如 BRAIN27_HOME 被占位文件挡住）就静默
      // 降级为无简报——interview 不因存储失败而失败（写路径才显式失败，
      // 见 tests/local-apply-safety.test.mjs 的口径）。
      const { createSqliteDraftStore } = await import("./sqlite-store.ts");
      let store: ReturnType<typeof createSqliteDraftStore> | undefined;
      try {
        store = createSqliteDraftStore();
      } catch {
        store = undefined;
      }
      try {
        console.log(cmdInterview(cache, profile, opportunityId, new Date(), store).text);
        return 0;
      } finally { store?.close(); }
    }
    if (parsed.command === "mock") {
      // G16/G17：模拟面试。--answers "答1;答2;…" 为非交互批跑形态；
      // 无 --answers 走 readline 交互；复盘优先语义版（本地模型可用时），
      // 不可用回退启发式并如实标注。
      const opp = findOpportunity(cache, opportunityId);
      const matchResult = matchOpportunity(opp, profile);
      const gaps = adaptGaps(matchResult.gaps).interview;
      const iOpp = toInterviewOpportunity(opp);
      const iProfile = toInterviewProfile(profile);
      const answersRaw = flagString(parsed.flags, "answers");
      let run: ReturnType<typeof runMockWithAnswers>;
      if (answersRaw !== undefined) {
        const answers = answersRaw.split(/;\s*/).filter(Boolean);
        run = runMockWithAnswers(iOpp, iProfile, gaps, answers);
      } else {
        const { createInterface } = await import("node:readline/promises");
        const rl = createInterface({ input: process.stdin, output: process.stdout });
        const questions = generateQuestions(iOpp, iProfile, gaps);
        let session = startMockSession(iOpp, questions);
        try {
          for (let i = 0; i < questions.length; i += 1) {
            const label = INTERVIEW_CATEGORY_LABELS[questions[i].category] ?? questions[i].category;
            const answer = await rl.question(`[Q${i + 1}·${label}] ${questions[i].question}\n> `);
            session = answerQuestion(session, i, answer);
            const fu = mockFollowUp(answer);
            if (fu) console.log(`  ⚠ ${fu}`);
          }
        } finally {
          rl.close();
        }
        const { session: done, review } = completeSession(session);
        const lines = [`模拟面试（${opp.title}）：${done.questions.length} 题，作答 ${done.answers.length} 题`, "## 复盘"];
        for (const p of review) lines.push(`  [${p.kind === "strength" ? "✓" : p.kind === "gap" ? "✗" : "·"}] ${p.text}`);
        run = { session: done, review, followUps: [], text: lines.join("\n") };
      }
      console.log(run.text);
      // G17 语义复盘（best-effort：不可用回退启发式已在上面的复盘里）。
      if (run.session.answers.length > 0) {
        try {
          const { createOllamaClient } = await import("./ollama.ts");
          const pts = await semanticReviewPoints(run.session, createOllamaClient());
          if (pts.length > 0) {
            console.log("## 语义复盘（本地模型点评）");
            for (const p of pts) console.log(`  [${p.kind === "strength" ? "✓" : p.kind === "gap" ? "✗" : "·"}] ${p.text}`);
          }
        } catch {
          console.log("## 语义复盘：本地模型不可用，以上为启发式复盘（篇幅口径；内容语义点评待模型可用时补跑）");
        }
      }
      return 0;
    }
    if (parsed.command === "draft") {
      const kinds: DraftKind[] = ["cv", "ps", "email"];
      const kindFirst = kinds.includes(parsed.positional[0] as DraftKind);
      const kind = (kindFirst ? parsed.positional[0] : parsed.positional[1]) as DraftKind;
      const id = kindFirst ? parsed.positional[1] : parsed.positional[0];
      if (!kind || !kinds.includes(kind)) throw new Error("draft 用法：brain27 draft <cv|ps|email> <opportunity-id>");
      if (!id) throw new Error("draft 缺少 <opportunity-id>");
      // 检查先于 SQLite 初始化；命中时不生成或保存草稿。
      const review = matchOpportunity(findOpportunity(cache, id), profile);
      if (review.guardFlags?.length) throw new Error(guardText(review));
      const { createSqliteDraftStore } = await import("./sqlite-store.ts");
      const store = createSqliteDraftStore();
      try {
        console.log(cmdDraft(cache, profile, store, kind, id).text);
        return 0;
      } finally { store.close(); }
    }
    if (parsed.command === "review") {
      const [kind, id] = parsed.positional;
      if (!kind || !id) throw new Error("review 用法：brain27 review <cv|ps|email> <opportunity-id>");
      const { createSqliteDraftStore } = await import("./sqlite-store.ts");
      const { createOllamaClient } = await import("./ollama.ts");
      const store = createSqliteDraftStore();
      try {
        const client = createOllamaClient();
        const r = await cmdReview(cache, profile, store, kind as DraftKind, id, client);
        console.log(r.text);
        return 0;
      } catch (err) {
        if (err instanceof ReviewUnavailable) {
          console.log(err.message);
          return 0; // 如实跳过不算失败
        }
        throw err;
      } finally { store.close(); }
    }
    console.log(HELP_TEXT);
    return 0;
  } catch (err) {
    console.error(`brain27: ${(err as Error).message}`);
    return 1;
  }
}
