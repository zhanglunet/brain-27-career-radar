/**
 * 机构研究缓存（PRD-097/T3 G7）——形态借鉴 ai-job-search 的
 * company_research 缓存（按机构名落盘 + TTL + 「缓存是线索、入稿前须复核」），
 * 数据源与实现自研：本仓不做实时联网检索，笔记由用户/agent 从自家云端情报
 * 下钻后手工入库（`brain27 org save`），本地 JSON 落盘。
 *
 * 数据主权红线：只读写本地文件（~/.brain27/org-research/），零网络。
 * 纪律（照搬参照物）：缓存只是线索，入稿前必须人工复核。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** TTL：30 天（与参照物一致；过期不删除，只标 stale 提示复核）。 */
export const ORG_RESEARCH_TTL_DAYS = 30;

export const ORG_RESEARCH_DISCLAIMER =
  "缓存是线索不是事实：入稿/备面前必须逐条复核原始来源。";

export type OrgResearchRecord = {
  org: string;
  notes: string[];
  /** ISO 8601，最近一次写入。 */
  checkedAt: string;
  /** 恒等于 ORG_RESEARCH_DISCLAIMER（落盘即带，读侧免拼接）。 */
  disclaimer: string;
};

export type OrgResearchLookup = {
  record: OrgResearchRecord;
  /** 30 天内为 true；过期仍返回记录但 fresh=false（提示复核）。 */
  fresh: boolean;
};

function slug(org: string): string {
  return org.trim().replace(/[\\/:*?"<>|\s]+/g, "-").slice(0, 64) || "unnamed";
}

export function orgResearchPath(dir: string, org: string): string {
  return join(dir, `${slug(org)}.md.json`);
}

export function saveOrgResearch(
  dir: string,
  org: string,
  notes: string[],
  now: Date = new Date(),
): OrgResearchRecord {
  mkdirSync(dir, { recursive: true });
  const record: OrgResearchRecord = {
    org: org.trim(),
    notes: notes.map((n) => n.trim()).filter(Boolean),
    checkedAt: now.toISOString(),
    disclaimer: ORG_RESEARCH_DISCLAIMER,
  };
  writeFileSync(orgResearchPath(dir, record.org), JSON.stringify(record, null, 2) + "\n", "utf-8");
  return record;
}

export function loadOrgResearch(
  dir: string,
  org: string,
  now: Date = new Date(),
): OrgResearchLookup | null {
  const path = orgResearchPath(dir, org);
  if (!existsSync(path)) return null;
  let record: OrgResearchRecord;
  try {
    record = JSON.parse(readFileSync(path, "utf-8")) as OrgResearchRecord;
  } catch {
    return null;
  }
  if (typeof record.org !== "string" || !Array.isArray(record.notes)) return null;
  const age = now.getTime() - new Date(record.checkedAt).getTime();
  const fresh = age >= 0 && age <= ORG_RESEARCH_TTL_DAYS * 86_400_000;
  return { record, fresh };
}
