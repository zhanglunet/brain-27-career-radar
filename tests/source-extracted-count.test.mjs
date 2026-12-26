import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { monitorSources } from "../lib/source-monitor.ts";
import { createSqliteD1 } from "./helpers/sqlite-d1.mjs";

const DRIZZLE = new URL("../drizzle/", import.meta.url);
const LISTING = "anthropic-careers";
const PLAIN = "cambridge-current-jobs";

async function radarDb() {
  const db = createSqliteD1();
  for (const file of readdirSync(DRIZZLE).filter((name) => name.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(new URL(file, DRIZZLE), "utf8"));
  }
  await db.prepare("UPDATE sources SET enabled = 0 WHERE id NOT IN (?, ?)").bind(LISTING, PLAIN).run();
  return db;
}

async function check(db, fetcher, at) {
  const { runId } = await monitorSources(db, { trigger: "manual", fetcher, now: () => new Date(at) });
  const read = (id) => db.prepare(
    "SELECT ok, extracted_count, candidates_count FROM source_check_logs WHERE run_id = ? AND source_id = ?",
  ).bind(runId, id).first();
  return { listing: await read(LISTING), plain: await read(PLAIN) };
}

const page = (html) => async () => new Response(html, { status: 200 });
const JOBS = '<a href="/careers/jobs/1">Research Scientist Intern</a><a href="/careers/jobs/2">Research Engineer</a>';

test("再次检查时没有新候选，但仍记录本次抽取条数", async () => {
  const db = await radarDb();
  const first = await check(db, page(JOBS), "2026-12-27T00:00:00.000Z");
  assert.deepEqual([first.listing.extracted_count, first.listing.candidates_count], [2, 2]);
  const second = await check(db, page(JOBS), "2026-12-27T06:00:00.000Z");
  assert.deepEqual([second.listing.extracted_count, second.listing.candidates_count], [2, 0]);
});

test("抓取成功但一条都没抽到时记 0；没有适配器的来源记空", async () => {
  const db = await radarDb();
  const { listing, plain } = await check(db, page('<div id="root"></div>'), "2026-12-27T00:00:00.000Z");
  assert.equal(listing.ok, 1);
  assert.equal(listing.extracted_count, 0);
  assert.equal(plain.ok, 1);
  assert.equal(plain.extracted_count, null);
});

test("304 和失败的检查记空，不当作抽取为 0", async () => {
  const db = await radarDb();
  const unchanged = await check(db, async () => new Response(null, { status: 304 }), "2026-12-27T00:00:00.000Z");
  assert.equal(unchanged.listing.extracted_count, null);
  const denied = await check(db, async () => new Response("", { status: 403 }), "2026-12-27T06:00:00.000Z");
  assert.equal(denied.listing.ok, 0);
  assert.equal(denied.listing.extracted_count, null);
});
