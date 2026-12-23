import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CLOUD_API_BASE } from "../lib/local-apply/cloud-pull.ts";
import { SITE_HOST, SITE_ORIGIN } from "../lib/site.ts";

test("云端拉取的白名单主机与站点域名一致", () => {
  assert.equal(CLOUD_API_BASE, SITE_ORIGIN);
});

test("生产路由只绑定站点域名，不占用私有平台的 offer.gripe", () => {
  const source = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
  assert.deepEqual(source.match(/pattern: [^,]+/g), ["pattern: SITE_HOST"]);
  assert.notEqual(SITE_HOST, "offer.gripe");
});

test("运行代码不再引用已过期的 openagent.hk", () => {
  const files = execFileSync("git", ["ls-files", "app", "lib", "worker", "platform", "scripts", "vite.config.ts"], { encoding: "utf8" }).trim().split("\n");
  const stale = files.filter((file) => /openagent\.hk/i.test(readFileSync(file).toString("latin1")));
  assert.deepEqual(stale, []);
});
