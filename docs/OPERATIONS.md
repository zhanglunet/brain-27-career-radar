# 运行手册

## 本地初始化

```bash
npm install
npm run db:migrate:local
npm run dev
```

`db:migrate:local` 会先构建应用，再把迁移应用到 `.wrangler/state`。本地固定 preview UUID 仅用于让各命令连接同一实例。

## 完整验证

```bash
npm run cf:typegen
npm run verify
```

`verify` 包括 TypeScript、ESLint、构建、SSR 和来源巡检测试。

全局搜索入口为 `/search`，完整机会清单为 `/opportunities`。发布后至少检查：

```bash
curl -fsS 'https://radar.offer.gripe/api/search?q=脑机接口'
curl -fsS 'https://radar.offer.gripe/api/opportunities?region=英国&sort=deadline'
```

搜索只返回公开机构、公开导师、非 rejected 论文、正式来源、历史报告和 `published=1` 的机会；全部机会 API 使用白名单筛选，不接受任意 SQL 排序或地区表达式。

科研政策入口为 `/policies`，同步运行写入 `policy_sync_runs`，自动发现链接写入不公开的 `policy_candidates`，已核验页面变化写入 `policy_versions`。生产核查命令：

论文和机构发现使用 `0 1,7,13,19 * * *`。职业来源与政策共用触发器 `10,30,50 * * * *`：UTC 02:30、08:30、14:30、20:30 执行政策与顶会，其余时刻各检查最多 10 个到期职业来源。每次触发都是独立的 Worker 调用，各有自己的子请求额度（免费计划每次 50 个外部请求）。

```bash
npx wrangler d1 execute brain-27-career-radar --remote --config dist/server/wrangler.json \
  --command "SELECT status,started_at,feeds_checked,policies_checked,candidates_found,versions_added,failed_count FROM policy_sync_runs ORDER BY started_at DESC LIMIT 5; SELECT status,COUNT(*) FROM policy_candidates GROUP BY status;"
curl -fsS 'https://radar.offer.gripe/api/policies'
```

候选数增加是正常现象，不表示新政策已经公开。官方页面失败时保留既有已核验政策；修复来源或等待下次 Cron，不要删除历史版本。

手机导航由根布局统一注入，断点为 980px。发布后在首页和至少一个文档页确认 HTML 含 `打开网站导航`，并在手机上检查菜单可打开、可滚动、当前页面高亮、链接跳转和 ESC/遮罩关闭。

时间表运维入口：`/calendar`。`官方确认`可作为提交倒计时依据；`预计`只用于提前准备；`滚动`建议尽早申请；`待确认`必须继续核对官方页。英国截止时间按 `Europe/London` 保存，不要手工换算后覆盖原时区。

查询翻译积压与截止日期状态：

```bash
npx wrangler d1 execute brain-27-career-radar --remote \
  --config dist/server/wrangler.json \
  --command "SELECT translation_status, COUNT(*) FROM papers GROUP BY translation_status; SELECT deadline_status, COUNT(*) FROM opportunities WHERE published=1 GROUP BY deadline_status"
```

翻译由 Cron 在学术采集完成后自动执行，每轮最多 6 篇。检查 Workers Logs 中的 `radar.paper_translation.finished` 和 `radar.paper_translation.failed`；失败项会在后续轮次重试，不要删除英文原文。

## 本地触发 Cron

先启动构建后的 Worker：

```bash
npx wrangler dev --config dist/server/wrangler.json --persist-to .wrangler/state
```

按 Wrangler 启动提示请求本地 scheduled endpoint；Wrangler 4.118.0 当前使用：

```bash
curl 'http://localhost:8787/cdn-cgi/local/scheduled?cron=0+1+*+*+*'
```

如需由本地 Worker 受控连接远程 D1 验证，必须同时显式设置真实数据库 ID 和远程开关；不要在日常开发中默认连接生产数据：

```bash
export BRAIN_RADAR_D1_ID='<database-id>'
export BRAIN_RADAR_REMOTE_D1=true
npm run build
npx wrangler dev --test-scheduled --config dist/server/wrangler.json
```

查询最近运行：

```bash
npx wrangler d1 execute brain-27-career-radar --local \
  --persist-to .wrangler/state \
  --config dist/server/wrangler.json \
  --command "SELECT * FROM sync_runs ORDER BY started_at DESC LIMIT 5"
```

查询 P1 灰度结果：

```bash
npx wrangler d1 execute brain-27-career-radar --local \
  --persist-to .wrangler/state \
  --config dist/server/wrangler.json \
  --command "SELECT source_id, title, kind, state, canonical_url FROM candidate_records ORDER BY last_seen_at DESC; SELECT risk_level, status, COUNT(*) AS total FROM change_sets GROUP BY risk_level, status"
```

灰度期重点检查：候选标题是否准确、URL 是否重复、证据是否能回到对应快照、`change_sets` 是否正确分级，以及 `applied` 数量是否保持 0。不要在完成 7 天抽样验收前开启 `auto_merge_low_risk`。

查询逐来源日志和来源覆盖：

```bash
npx wrangler d1 execute brain-27-career-radar --local \
  --persist-to .wrangler/state \
  --config dist/server/wrangler.json \
  --command "SELECT outcome, COUNT(*) FROM source_check_logs GROUP BY outcome; SELECT coverage, COUNT(*) FROM sources GROUP BY coverage"
```

网页运维入口：`/sources` 查看全部 116 个来源、优先级与采集状态，`/logs` 按来源、结果、类型、地区和 UTC 日期检索历史及审核状态。旧版 `sync_runs` 仍保留；逐来源日志只从 `source_check_logs` 上线后的首次运行开始，不回填虚构历史。

2027 校招专项入口为 `/campus-2027`，API 为 `/api/campus-2027`。页面只收录 `tags_json` 带 `2027校招专题` 的公开机会；排查口径时查询：

```sql
SELECT status,kind,COUNT(*) FROM opportunities
WHERE published=1 AND tags_json LIKE '%2027校招专题%'
GROUP BY status,kind;
```

新增 Careers 入口首次 Cron 前显示等待检查是正常状态。维护者需要分别核对官方毕业窗口、具体岗位开放状态和工作许可，不能因入口可访问就把状态改成“立即行动”。

查询日报、周报和月报：

```bash
npx wrangler d1 execute brain-27-career-radar --local \
  --persist-to .wrangler/state \
  --config dist/server/wrangler.json \
  --command "SELECT period_type,period_start,period_end,new_opportunities,new_sources,new_papers,generated_at FROM intelligence_reports ORDER BY period_start DESC"
```

网页入口 `/reports`；API `/api/reports?periodType=daily|weekly|monthly&q=YYYY-MM`。报告在每次 Cron 的来源和论文管线结束后刷新，使用 UTC 日期；`radar.reports.refreshed` 日志记录三个周期的核心计数。

## 生产发布

1. 使用 `wrangler d1 create brain-27-career-radar` 创建真实数据库。
2. 把返回的 ID 设置为部署环境变量 `BRAIN_RADAR_D1_ID`。
3. 构建后执行远程迁移。
4. 运行 `npm run deploy`；预检会拒绝缺少生产 D1 ID 的部署。
5. 验证 `/api/radar` 返回 `dataOrigin=database`。
6. 在 Workers Logs 中检查 `radar.sync.*`、`radar.source.*` 和 `radar.reports.refreshed` 结构化事件。
7. 打开 `/system`，确认 D1 正常；再用 `/sources` 核对来源、用 `/logs` 核对自动观察和逐来源记录、用 `/reports` 核对日报/周报/月报。
8. P1 发布后确认 `pilotSources=5`，并检查候选、证据和待决策聚合数；前 7 天每日抽样复核。

## 生产域名

- 生产入口：`https://radar.offer.gripe`
- 备用入口：`https://brain-27-career-radar.zhanglu-net.workers.dev`
- 私有平台使用 `https://offer.gripe`，由独立 Worker `job-agent-platform` 提供，与本 Worker 的路由互不重叠。

域名常量在 `lib/site.ts`，生产 `routes` 从它读取；`lib/local-apply/cloud-pull.ts` 按守卫测试要求保留独立字面量，换域名时两处同步修改。Wrangler 部署会把版本化路由同步到 Cloudflare；只在 Dashboard 临时增加、但没有写入配置的域名，后续部署可能被覆盖删除。
- Custom Domain 由生产构建中的 `routes[].custom_domain=true` 管理，发布时由 Cloudflare 创建 DNS 与证书。
- `openagent.hk` 及其子域名已于 2026-12 过期停用，不续费。旧域名可能被他人注册，不得再写入代码、文档链接或请求标识。

## 故障处理

- 单来源失败：检查 `sources.consecutive_failures`，系统会保留最后可信内容。
- 来源返回 403：巡检以固定的 `Brain27CareerRadar` 标识访问，不带浏览器专用请求头。网站拒绝时如实记为失败，转人工核对，不得换成浏览器标识重试。
- 连续三次失败：系统创建 `repeated_failure` 审核项。
- 内容变化：系统保存新快照并创建 `content_changed` 审核项，不自动覆盖高风险语义字段。
- P1 解析失败：P0 来源巡检仍保持成功，同时创建 `parse_conflict` 审核项并记录适配器键和有限错误摘要。
- P1 候选误报：在 `change_sets` 和 `review_queue` 中保留待审状态，不修改公开机会；修正规则后回放验证。
- 自动观察：`content_changed` 首次进入 `observing`，下一轮相同哈希自动 `approved`；若期间再次变化，旧观察项自动 `rejected` 并由新哈希取代。
- 资助标注：全奖/半奖变化属于语义信息，不依据单纯哈希自动更新；国际生需重点核对 overseas fee 差额与名额上限。
- D1/API 不可用：浏览器保留静态种子，并显示 `STATIC/静态快照`。
- 紧急停更：在 Worker 配置中移除或暂时禁用 Cron，再重新部署；不要删除 D1。

## 日志与数据边界

- Worker 日志只记录运行 ID、来源 ID、状态、计数、最终 URL和有限错误信息。
- 论文翻译日志只记录论文 ID、计数、模型名和有限错误，不记录完整摘要。
- 不把完整网页正文写入日志；数据库快照只保存有限长度纯文本摘要。
- `.wrangler/`、`.env*` 和构建产物均不提交。

## 调度频率

- Cron：`0 1,7,13,19 * * *`（论文、机构发现）与 `10,30,50 * * * *`（职业来源分批；其中 4 个时刻为政策与顶会），分派见 `lib/cron-schedule.ts`。
- 连续 10 次以上返回 HTTP 错误的来源降为每 24 小时检查一次；子请求额度耗尽不计入来源失败，留给下一批。
- 重点来源：每 6 小时到期，包括牛津、剑桥、UCL、清华、北大、香港，以及上海、深圳高校和企业。
- 普通来源：每 24 小时到期；Cron 触发但未到期时不会重复访问。
- 招聘列表候选：随来源间隔执行，Critical 每 6 小时、High 通常每 12 小时、普通每 24 小时。
- 新机构目录：UKRI 与中科院重点目录每 24 小时，较稳定目录每 72 小时。

## 持续发现检查

候选不等于公开内容。检查最近机构发现运行、目录健康和待核验候选：

```bash
npx wrangler d1 execute brain-27-career-radar --remote --config dist/server/wrangler.json --command "SELECT status,started_at,finished_at,feeds_checked,candidates_found,failed_count FROM organization_discovery_runs ORDER BY started_at DESC LIMIT 5; SELECT id,name,last_success_at,consecutive_failures,last_error FROM organization_discovery_feeds ORDER BY id; SELECT status,region,candidate_type,COUNT(*) AS total FROM organization_candidates GROUP BY status,region,candidate_type; SELECT state,kind,COUNT(*) AS total FROM candidate_records GROUP BY state,kind;"
```

公开查看 `/discovery` 与 `/api/discovery`。批准机构前需核对官网归属、目标领域相关性和官方招聘入口；批准机会前需核对岗位标题、地点、毕业批次、学历、签证和截止日期。不要直接把候选表批量复制到公开表。

## 本地助手数据边界

本地助手（lib/local-apply/）与本站点是两套独立的东西：站点只存公开情报，个人申请材料永不进入 D1。运维与代码评审时按三条红线检查：

1. **网络层**：本地助手代码只允许向只读端点（MCP 只读接口 / 摘要 API）发 GET 请求；发现任何向云端 POST 个人数据的代码路径即为红线违规。
2. **日志层**：本地日志写入前必须过脱敏；简历、PS、套磁信的字段内容出现在日志中即为违规。
3. **落盘层**：个人数据保留在用户选择的本地路径（默认 `~/.brain27/`，草稿库支持 `BRAIN27_HOME`，档案与缓存支持 CLI 参数）；仓库内不得出现真实 profile.json 与草稿文件，示例一律用虚构数据。

### 权限要求与当前实现

建议的 Unix 权限要求是：专用数据目录 0700，档案、缓存与数据库 0600。这是使用前需由用户核验的要求，**不是 CLI 已实现的统一保证**：

- `saveJsonFile()` 的 `mkdir/writeFile` 未指定限制模式，新建缓存及目录受进程 umask 影响；常见结果可能是目录 0755、缓存 0644。
- CLI 读取已有 `profile.json`，不创建它，也不检查或收紧它的权限；用户创建的档案可能是 0644。
- SQLite 的 `mkdir(..., { mode: 0o700, recursive: true })` 仅在新建目录时指定模式，不收紧已有目录。数据库打开后尝试改为 0600，但 chmod 失败被忽略，因此也不能承诺权限始终成立。
- #50 先合入后，CLI 才会实际使用 SQLite。#51 的文档不构成接线或权限验收证据。

使用真实个人数据前，用户应自行选择专用且不共享的本地目录，核验目录、档案、缓存和数据库的属主及权限，并确认备份/同步软件不会上传这些文件。对无法核验的共享或受限文件系统，先不要放入个人数据。

本次文档修订不修改任何现有文件权限，也不提供对真实系统路径的批量 chmod。后续若要在代码中强制权限，应独立设计对已有目录、符号链接、非 Unix 文件系统以及 chmod 失败的处理；测试仅在隔离临时 fixture 中进行。

### 私有平台的数据边界

上面三条红线只针对本地助手。仓库里另有一个多用户私有平台（`platform/`，开发中），它在用户知情同意后把账号与求职资料存入平台的 Cloudflare 账号，数据边界完全不同，见 [私有平台运维与数据边界](platform/OPERATIONS.md)。两者互不影响：本地助手仍然不上传任何个人材料。
