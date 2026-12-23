import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { cronWorkload, DISCOVERY_CRON, nextSourceRun, SOURCE_AND_POLICY_CRON } from "../lib/cron-schedule.ts";
import { monitorSources } from "../lib/source-monitor.ts";
import { createSqliteD1 } from "./helpers/sqlite-d1.mjs";

const DRIZZLE = new URL("../drizzle/", import.meta.url);
const NOW = new Date("2026-12-23T10:10:00.000Z");

async function radarDb() {
  const db = createSqliteD1();
  for (const file of readdirSync(DRIZZLE).filter((name) => name.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(new URL(file, DRIZZLE), "utf8"));
  }
  return db;
}

const count = async (db, sql) => (await db.prepare(sql).first()).n;
const ok = async () => new Response("<main>official</main>", { status: 200 });

test("一次 cron 只取一批，连续触发后覆盖全部启用来源且不重复", async () => {
  const db = await radarDb();
  const enabled = await count(db, "SELECT COUNT(*) AS n FROM sources WHERE enabled = 1");
  let total = 0;
  for (let tick = 0; tick < Math.ceil(enabled / 10); tick += 1) {
    const now = new Date(NOW.getTime() + tick * 20 * 60_000);
    const summary = await monitorSources(db, { trigger: "cron", fetcher: ok, now: () => now });
    assert.ok(summary.checkedCount <= 10);
    total += summary.checkedCount;
  }
  assert.equal(total, enabled);
  assert.equal(await count(db, "SELECT COUNT(*) AS n FROM sources WHERE enabled = 1 AND last_success_at IS NULL"), 0);
});

test("没有到期来源时不留下空的运行记录", async () => {
  const db = await radarDb();
  await db.prepare("UPDATE sources SET last_checked_at = ?").bind(NOW.toISOString()).run();
  const summary = await monitorSources(db, { trigger: "cron", fetcher: ok, now: () => NOW });
  assert.equal(summary.checkedCount, 0);
  assert.equal(await count(db, "SELECT COUNT(*) AS n FROM sync_runs"), 0);
});

test("子请求额度耗尽时停止本轮，不把失败记到来源头上，也不重试", async () => {
  const db = await radarDb();
  let calls = 0;
  const summary = await monitorSources(db, {
    trigger: "cron",
    now: () => NOW,
    fetcher: async () => {
      calls += 1;
      if (calls > 4) throw new Error("Too many subrequests by single Worker invocation.");
      return ok();
    },
  });
  assert.equal(calls, 8);
  assert.equal(summary.status, "partial");
  assert.equal(summary.checkedCount, 4);
  assert.equal(summary.failedCount, 0);
  assert.equal(await count(db, "SELECT COUNT(*) AS n FROM sources WHERE consecutive_failures > 0"), 0);
  assert.equal(await count(db, "SELECT COUNT(*) AS n FROM sources WHERE last_checked_at IS NOT NULL"), 4);
  const run = await db.prepare("SELECT error_summary FROM sync_runs").first();
  assert.match(run.error_summary, /6 sources deferred/);
});

test("长期返回 HTTP 错误的来源降为每日一次，额度造成的旧失败不降频", async () => {
  const db = await radarDb();
  await db.prepare("UPDATE sources SET enabled = 0").run();
  const eightHoursAgo = new Date(NOW.getTime() - 8 * 3_600_000).toISOString();
  const set = (id, code) => db.prepare(
    "UPDATE sources SET enabled = 1, check_interval_hours = 6, consecutive_failures = 50, last_status_code = ?, last_checked_at = ? WHERE id = ?",
  ).bind(code, eightHoursAgo, id).run();
  await set("mistral-careers", 404);
  await set("openai-careers", null);
  const checked = [];
  await monitorSources(db, {
    trigger: "cron",
    now: () => NOW,
    fetcher: async (url) => { checked.push(url); return ok(); },
  });
  assert.deepEqual(checked, ["https://openai.com/careers/"]);
});

test("cron 时刻分派到各自的工作负载", () => {
  const at = (iso) => Date.parse(iso);
  assert.equal(cronWorkload(DISCOVERY_CRON, at("2026-12-23T13:00:00Z")), "discovery");
  assert.equal(cronWorkload(SOURCE_AND_POLICY_CRON, at("2026-12-23T14:30:00Z")), "policy");
  assert.equal(cronWorkload(SOURCE_AND_POLICY_CRON, at("2026-12-23T14:10:00Z")), "sources");
  assert.equal(cronWorkload(SOURCE_AND_POLICY_CRON, at("2026-12-23T15:30:00Z")), "sources");
  assert.equal(nextSourceRun(new Date("2026-12-23T14:10:00Z")).toISOString(), "2026-12-23T14:50:00.000Z");
  assert.equal(nextSourceRun(new Date("2026-12-23T23:55:00Z")).toISOString(), "2026-12-24T00:10:00.000Z");
});
