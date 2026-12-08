/**
 * 云端只读拉取（PRD-097/T3 第二批 G20）——设计 §四的「摘要 API 降级」路径。
 *
 * 端点：自家部署的公开机会清单 API（radar.openagent.hk/api/opportunities，
 * docs/OPERATIONS.md「网络层」明文允许：本地助手只允许向只读端点发 GET）。
 *
 * 红线（代码层执行）：
 * 1. 只发 GET；URL 只含白名单查询参数（q/region/kind/page）——全部是
 *    公开搜索词，零个人档案字段（G23 守卫测试钉住本文件的网络面）；
 * 2. 拉回的是公开情报（机会清单），映射按白名单 + 枚举校验，
 *    枚举外的值丢弃不猜（self_funded/unknown 资助、unverified 真实性等）；
 * 3. 本模块不写任何文件——落盘由调用方（pull 命令）决定。
 */

import type { MatchOpportunity } from "./matcher.ts";

/** 白名单只读端点（G23 守卫断言此字面量；改端点须同步守卫测试）。 */
export const CLOUD_API_BASE = "https://radar.openagent.hk";

/** 白名单查询参数（封闭集合：只含公开搜索维度）。 */
const ALLOWED_PARAMS = ["q", "region", "kind", "page"] as const;

/** API 行形状（app/api/opportunities/route.ts format() 的输出子集）。 */
export type CloudRow = {
  id: string;
  name: string;
  org: string;
  kind: string;
  location: string;
  deadline: string;
  deadlineAt: string | null;
  fundingType: string;
  tags: string[];
  authenticityState?: string;
  why?: string;
  action?: string;
  eligibilityDetails?: string;
};

/** 本地资助枚举（与 lib/wiki/schema.ts WIKI_FUNDINGS 对齐；枚举外丢弃）。 */
const LOCAL_FUNDINGS = new Set(["full", "partial", "mixed"]);

/** 白名单映射：枚举外字段丢弃不猜。 */
export function mapCloudOpportunity(row: CloudRow): MatchOpportunity {
  const opp: MatchOpportunity = { id: row.id, title: row.name };
  if (typeof row.org === "string" && row.org) opp.org = row.org;
  if (typeof row.deadlineAt === "string" && row.deadlineAt) opp.deadline = row.deadlineAt;
  if (typeof row.fundingType === "string" && LOCAL_FUNDINGS.has(row.fundingType)) {
    opp.funding = row.fundingType as MatchOpportunity["funding"];
  }
  if (Array.isArray(row.tags)) {
    const kws = row.tags.filter((t): t is string => typeof t === "string" && t.length > 0);
    if (kws.length > 0) opp.keywords = kws;
  }
  const bodyParts = [row.why, row.action, row.eligibilityDetails]
    .filter((x): x is string => typeof x === "string" && x.length > 0);
  if (bodyParts.length > 0) opp.body = bodyParts.join("\n\n");
  if (
    row.authenticityState === "trusted" ||
    row.authenticityState === "pending" ||
    row.authenticityState === "suspicious"
  ) {
    opp.authenticity = { state: row.authenticityState };
  }
  return opp;
}

export type CloudPullOptions = {
  /** 公开搜索词（不含任何个人信息）。 */
  query?: string;
  region?: string;
  kind?: string;
  /** 拉几页（每页 24 条），默认 1。 */
  pages?: number;
  /** 测试注入；默认 globalThis.fetch。 */
  fetchFn?: typeof fetch;
  timeoutMs?: number;
};

export type CloudPullResult = {
  items: MatchOpportunity[];
  total: number;
  fetchedAt: string;
};

function buildUrl(opts: CloudPullOptions, page: number): string {
  const params = new URLSearchParams();
  if (opts.query) params.set("q", opts.query);
  if (opts.region) params.set("region", opts.region);
  if (opts.kind) params.set("kind", opts.kind);
  params.set("page", String(page));
  // 防御性断言：参数键封闭在白名单内（多一层代码层红线）。
  for (const key of params.keys()) {
    if (!(ALLOWED_PARAMS as readonly string[]).includes(key)) {
      throw new Error(`云端拉取出现白名单外参数：${key}`);
    }
  }
  return `${CLOUD_API_BASE}/api/opportunities?${params.toString()}`;
}

/** 拉取并映射（GET、白名单参数、超时中断；503/非 2xx 抛错不猜）。 */
export async function fetchCloudOpportunities(
  opts: CloudPullOptions = {},
): Promise<CloudPullResult> {
  const fetchFn = opts.fetchFn ?? globalThis.fetch;
  const pages = Math.max(1, Math.min(10, opts.pages ?? 1));
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const items: MatchOpportunity[] = [];
  let total = 0;
  let fetchedAt = new Date().toISOString();
  for (let page = 1; page <= pages; page += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let resp: Response;
    try {
      resp = await fetchFn(buildUrl(opts, page), { method: "GET", signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
    if (!resp.ok) {
      throw new Error(`云端只读 API ${resp.status}：放弃本轮拉取（本地缓存不受影响）`);
    }
    const data = (await resp.json()) as {
      generatedAt?: string;
      total?: number;
      opportunities?: CloudRow[];
    };
    if (typeof data.generatedAt === "string") fetchedAt = data.generatedAt;
    if (typeof data.total === "number") total = data.total;
    for (const row of data.opportunities ?? []) {
      if (typeof row?.id === "string" && typeof row?.name === "string") {
        items.push(mapCloudOpportunity(row));
      }
    }
  }
  return { items, total, fetchedAt };
}
