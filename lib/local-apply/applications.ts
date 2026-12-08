/**
 * 申请状态跟踪 + 投递归档（PRD-097/T3 第二批 G18+G21）。
 *
 * 形态借鉴 ai-job-search 的 job_search_tracker（状态词表单点定义、
 * /outcome 推进、终态行永不覆盖、更新不倒退），实现自研（SQLite，
 * 与草稿库同文件 ~/.brain27/brain27.db，独立表）。
 *
 * G21 归档：投递时冻结「提交版草稿 + 机会快照」——一投递一快照，
 * 事后可复盘「当时投的是哪一版、对应哪份 JD」（备面一致性 G14 的地基）。
 *
 * 数据主权红线：只读写本地 SQLite，零网络；无发送能力（mark/archive
 * 只记账，投递本身永远人工）。
 */

import Database from "better-sqlite3";
import { chmodSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { defaultDbPath } from "./sqlite-store.ts";

/** 状态词表（单点定义，封闭；CLI 展示同源取这里）。 */
export const APPLICATION_STATUSES = [
  "drafting",
  "submitted",
  "interview",
  "offer",
  "rejected",
  "withdrawn",
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

/** 终态：一旦进入永不覆盖（含同态附注——终态行是冻结记录）。 */
export const TERMINAL_STATUSES: ReadonlySet<ApplicationStatus> = new Set([
  "offer",
  "rejected",
  "withdrawn",
]);

/** 推进序（不倒退的依据；终态并列最高且互斥不可换）。 */
export const STATUS_RANK: Record<ApplicationStatus, number> = {
  drafting: 0,
  submitted: 1,
  interview: 2,
  offer: 3,
  rejected: 3,
  withdrawn: 3,
};

export type StatusEvent = {
  status: ApplicationStatus;
  note?: string;
  at: string;
};

export type ApplicationRecord = {
  opportunityId: string;
  status: ApplicationStatus;
  updatedAt: string;
  createdAt: string;
  history: StatusEvent[];
};

/** G21 归档快照：提交版草稿（冻结）+ 机会快照（JD 当时的样子）。 */
export type ApplicationSnapshot = {
  opportunityId: string;
  archivedAt: string;
  drafts: { id: string; kind: string; version: number; content: string }[];
  opportunity: { id: string; title: string; body?: string };
};

export type ApplicationStore = {
  /** 推进状态（不倒退、终态不覆盖、词表外拒绝）。 */
  mark(opportunityId: string, status: ApplicationStatus, note?: string, now?: Date): ApplicationRecord;
  list(): ApplicationRecord[];
  get(opportunityId: string): ApplicationRecord | undefined;
  /** G21：冻结提交版（一投递一快照，重复归档拒绝）。 */
  archive(opportunityId: string, drafts: ApplicationSnapshot["drafts"], opportunity: ApplicationSnapshot["opportunity"], now?: Date): ApplicationSnapshot;
  snapshot(opportunityId: string): ApplicationSnapshot | undefined;
  close(): void;
};

type StoreOptions = {
  /** 缺省 defaultDbPath()；测试必须传临时文件。 */
  path?: string;
  now?: () => Date;
};

function isStatus(v: string): v is ApplicationStatus {
  return (APPLICATION_STATUSES as readonly string[]).includes(v);
}

export function createApplicationStore(options: StoreOptions = {}): ApplicationStore {
  const dbPath = options.path ?? defaultDbPath();
  const now = options.now ?? (() => new Date());
  mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
  const db = new Database(dbPath);
  try {
    chmodSync(dbPath, 0o600);
  } catch {
    // 最佳努力（与 sqlite-store 同口径）
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS applications (
      opportunity_id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS application_events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      opportunity_id TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT,
      at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS application_snapshots (
      opportunity_id TEXT PRIMARY KEY,
      archived_at TEXT NOT NULL,
      drafts_json TEXT NOT NULL,
      opportunity_json TEXT NOT NULL
    );
  `);
  const insertApp = db.prepare(
    `INSERT INTO applications (opportunity_id, status, created_at, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(opportunity_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`,
  );
  const getApp = db.prepare(
    `SELECT opportunity_id, status, created_at, updated_at FROM applications WHERE opportunity_id = ?`,
  );
  const listApps = db.prepare(
    `SELECT opportunity_id, status, created_at, updated_at FROM applications ORDER BY created_at`,
  );
  const insertEvent = db.prepare(
    `INSERT INTO application_events (opportunity_id, status, note, at) VALUES (?, ?, ?, ?)`,
  );
  const listEvents = db.prepare(
    `SELECT status, note, at FROM application_events WHERE opportunity_id = ? ORDER BY seq`,
  );
  const insertSnap = db.prepare(
    `INSERT INTO application_snapshots (opportunity_id, archived_at, drafts_json, opportunity_json)
     VALUES (?, ?, ?, ?)`,
  );
  const getSnap = db.prepare(
    `SELECT opportunity_id, archived_at, drafts_json, opportunity_json
     FROM application_snapshots WHERE opportunity_id = ?`,
  );

  const toRecord = (row: { opportunity_id: string; status: string; created_at: string; updated_at: string }): ApplicationRecord => ({
    opportunityId: row.opportunity_id,
    status: row.status as ApplicationStatus,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    history: (listEvents.all(row.opportunity_id) as { status: string; note: string | null; at: string }[]).map((e) => ({
      status: e.status as ApplicationStatus,
      note: e.note ?? undefined,
      at: e.at,
    })),
  });

  return {
    mark(opportunityId, status, note, at = now()) {
      if (!isStatus(status)) {
        throw new Error(`状态词表外：${status}（合法值：${APPLICATION_STATUSES.join("/")})`);
      }
      const existing = getApp.get(opportunityId) as { status: string } | undefined;
      if (existing) {
        const prev = existing.status as ApplicationStatus;
        if (TERMINAL_STATUSES.has(prev)) {
          throw new Error(`终态行永不覆盖：${opportunityId} 已是 ${prev}`);
        }
        if (STATUS_RANK[status] < STATUS_RANK[prev]) {
          throw new Error(`状态不倒退：${opportunityId} 已到 ${prev}，不能回 ${status}`);
        }
      }
      const ts = at.toISOString();
      insertApp.run(opportunityId, status, ts, ts);
      insertEvent.run(opportunityId, status, note ?? null, ts);
      return toRecord(getApp.get(opportunityId) as { opportunity_id: string; status: string; created_at: string; updated_at: string });
    },
    list() {
      return (listApps.all() as { opportunity_id: string }[]).map((r) =>
        toRecord(getApp.get(r.opportunity_id) as { opportunity_id: string; status: string; created_at: string; updated_at: string }),
      );
    },
    get(opportunityId) {
      const row = getApp.get(opportunityId) as { opportunity_id: string } | undefined;
      return row ? toRecord(row as { opportunity_id: string; status: string; created_at: string; updated_at: string }) : undefined;
    },
    archive(opportunityId, drafts, opportunity, at = now()) {
      const existing = getSnap.get(opportunityId);
      if (existing) {
        throw new Error(`一投递一快照：${opportunityId} 已有归档（${(existing as { archived_at: string }).archived_at}）`);
      }
      const snap: ApplicationSnapshot = {
        opportunityId,
        archivedAt: at.toISOString(),
        drafts,
        opportunity,
      };
      insertSnap.run(opportunityId, snap.archivedAt, JSON.stringify(drafts), JSON.stringify(opportunity));
      return snap;
    },
    snapshot(opportunityId) {
      const row = getSnap.get(opportunityId) as
        | { opportunity_id: string; archived_at: string; drafts_json: string; opportunity_json: string }
        | undefined;
      if (!row) return undefined;
      return {
        opportunityId: row.opportunity_id,
        archivedAt: row.archived_at,
        drafts: JSON.parse(row.drafts_json) as ApplicationSnapshot["drafts"],
        opportunity: JSON.parse(row.opportunity_json) as ApplicationSnapshot["opportunity"],
      };
    },
    close() {
      db.close();
    },
  };
}

/** CLI 展示用的状态标签（与状态词表同源）。 */
export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  drafting: "写材料中",
  submitted: "已投递",
  interview: "面试中",
  offer: "已录取（终态）",
  rejected: "被拒（终态）",
  withdrawn: "已撤回（终态）",
};
