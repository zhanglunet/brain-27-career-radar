# PRD-600/T1：站点 typed API client 采集适配器设计

> trend issue [#3001](https://github.com/zhanglunet/trend/issues/3001)。来源：2026-12-24 日报，用户当日采纳；2026-12-26 用户同意开工 T1。
> 中央 PRD：`trend/adopted/PRD-600-brain27-reverse-api-client-adapter.md`。
> 设计日：2026-12-26 · 盘点基准：main `b6f1ced`。
> 状态：T1 设计稿；§10 四个方向问题已由用户于 2026-12-26 拍板，文档合并仍待用户批准。本 PR 只有这份文档，不改代码、迁移、Cron 或来源数据。

## 0. 结论

1. **当前失败的主因不在站点。** 2026-12-23 生产环境 114 个启用来源中 76 个失败，其中 64 个（84%）是 Worker 单次调用的子请求额度耗尽，请求没有发到站点。换成调接口解决不了这一类，[#198](https://github.com/zhanglunet/brain-27-career-radar/pull/198) 才能解决。
2. **适配器值得做，但理由要改。** 它真正能补的是「页面抓到了、职位没抽出来」：现有列表适配器丢弃跳到外部招聘系统的职位链接，读不到前端渲染的列表，并且静默截断到 25 条（§2.3 有实测）。这类问题今天不计入失败。
3. **优先用官方公开接口，不逆向私有接口。** 首个原型建议 `anthropic-careers`（Greenhouse 官方 Job Board API），第二个建议 `mistral-careers`（Ashby 官方 Job Postings API）。逆向工具只用来识别站点背后是哪家招聘系统。
4. **T2 有两个前置条件：** #198 合并、部署并积累 7 天基线；原型站点的条款结论经人工确认。基线若显示这两站没有问题，就按 §5 重新选站，或者停在这里。

## 1. PR 门槛自查（repos.yaml `default_pr_gate`）

| 门槛 | 落实 |
|---|---|
| require_integration_point | 定时任务 → `monitorSources` → `checkSource`（`lib/source-monitor.ts`）→ `processSourceDocument`（`lib/p1/pipeline.ts`）→ `getAdapter`（`lib/p1/adapters.ts`）。T2 在 `checkSource` 取数前按批准记录选择 client |
| no_missing_channel | 只用公开 HTTP 接口与现有 D1，不需要新账号、密钥或外部系统 |
| no_duplicate_module | 扩展现有 `lib/p1` 适配器注册表。`lib/paper-providers.ts` 是论文接口，`lib/opportunity-sources.mjs`（PRD-259）只管来源健康、零网络，都不承担职位接口取数 |
| impl_requires_devlog | T2–T5 各附 `docs/devlog/` 记录；批准与试运行结果落 D1，不只存内存 |

## 2. 现状盘点

### 2.1 采集入口

按 main 的全部迁移在本地 SQLite 重放后统计，共 114 个启用来源（另有 6 个停用）：

| 入口 | 数量 | 今天能得到什么 |
|---|---:|---|
| 列表页 + `career-listing` | 43 | 抽取同站职位链接，生成候选 |
| 详情页 + `oppo-job-detail` / `academic-detail` | 3 | 抽取标题、地点、截止日期等字段 |
| 列表页，无适配器 | 21 | 只比较页面内容是否变化 |
| 详情页，无适配器 | 47 | 只比较页面内容是否变化 |
| `source_type = api` / `rss` | 0 | 类型已在 schema 预留，没有来源使用 |

即只有 46 个来源（40%）会产出结构化候选。

本条不涉及的入口：论文（`paper-providers.ts`，已走官方 API）、政策、顶会、机构发现，以及求职平台的按需抓取（`platform/fetcher/`）。

### 2.2 失败构成

| 日期 | 启用来源 | 失败来源 | 主要错误 | 出处 |
|---|---:|---:|---|---|
| 2026-08-09 | 110 | 76 | `Too many subrequests by single Worker invocation` | `docs/weekly/2026-08-09.md` |
| 2026-10-17 | 120 | 69 | 当时归因为反爬、超时和 526 | [#13](https://github.com/zhanglunet/brain-27-career-radar/issues/13) |
| 2026-12-23 | 114 | 76 | 其中 64 个为子请求额度耗尽 | #198 |

2026-12-23 的 76 个失败拆开看：

| 类别 | 数量 | typed client 能否解决 | 应由谁解决 |
|---|---:|---|---|
| 平台额度耗尽，请求未发出 | 64 | 不能。多发请求只会更糟 | #198 分批巡检 |
| 证书错误（526）、页面搬走（404）、网站拒绝自动访问（403） | 12 | 526/404 改地址即可；403 不能绕 | #198 改地址、转人工 |

说明：

- 额度耗尽会遮住站点自身的问题，所以这 64 个来源的真实失败率**未知**。#198 修了 10 个地址，并把 5 个拒绝自动访问的来源转为人工核对，数量超过上表的 12，正是因为部分站点问题原先被额度错误盖住了。
- #13 点名的 OpenAI、Kimi、MiniMax、华为、智谱等「疑似反爬」尚无证据区分是站点拒绝还是额度耗尽，须等基线。
- 本次运行环境访问不了生产站点，以上生产数字引自 #198 和仓内周报，没有独立复测。

Cloudflare 免费版每次调用上限为 50 个外部子请求，重定向的每一跳都计数（[官方限制](https://developers.cloudflare.com/workers/platform/limits/)）。

### 2.3 不计入失败的漏采

用虚构页面直接调用 main 上的 `career-listing`：

| 输入 | 抽出候选 |
|---|---:|
| 1 个同站职位链接 | 1 |
| 1 个指向 `job-boards.greenhouse.io` 的职位链接 | **0** |
| 只有挂载点的前端渲染页面 | **0** |
| 60 个同站职位链接 | **25** |

原因分别是 `sameRegistrableHost` 过滤外站链接、抓取不执行脚本、列表和管线都按 25 条截断。三种情况的来源状态都是「成功」。

日志也看不出来：`source_check_logs.candidates_count` 存的是**首次发现**的候选数，`0` 可能是没有新职位，也可能是一条都没抽到。T2 因此必须先补「本次抽取条数」，否则没有可比的基线。

### 2.4 现有请求身份

`lib/source-monitor.ts` 用 Chrome 的 User-Agent 和 `Sec-Fetch-*` 头访问站点，这与本 PRD 的「零伪装」红线不一致。本条的新链路**不复用**这组请求头。旧链路由单独任务修改，见 §10 第 3 点。

## 3. 接口从哪里来

### 3.1 三级准入

| 级别 | 定义 | 处理 |
|---|---|---|
| L1 官方公开接口 | 厂商有公开文档，读取不需要登录或密钥 | 可以做原型 |
| L2 页面自用接口 | 网页自己在调用，匿名可读，但没有文档 | 只记录、不实现。要用须先修订 ADR-016 并单独拍板 |
| L3 受控接口 | 需要登录、cookie、签名、验证码、浏览器指纹，或站点已拒绝自动访问 | 拒绝，不再尝试 |

这条线来自 ADR-016「开放网站不等于可自动抓取 API」。它比 PRD 原文「逆向成 typed client」更窄：逆向得到的 L2 接口没有稳定性承诺，也没有机器访问许可。

### 3.2 识别步骤

1. 看来源页面的职位链接或公开招聘板地址，识别招聘系统厂商和租户名。租户名只取自雇主自己公开的地址，不猜测、不枚举。
2. 查该厂商是否有官方公开接口文档。有则归 L1，手写 client。
3. 看不出厂商时，可在开发机上对**公开页面**运行一次 reverse-api-engineer，只取它报告里的厂商、租户、接口形态和 robots 结论。
4. 查条款与 robots，填写 §5 的准入记录，交人工确认。

第 3 步的约束：使用全新的无登录浏览器（`auto` 提供方或 `--headless`），不连接本人的 Chrome；不使用手动采集模式，因为该模式的自带 Chromium 会注入隐藏自动化特征的脚本；HAR 可能含 cookie，不进仓库、issue 或日志；工具不进生产依赖。

### 3.3 借鉴对象

[kalil0321/reverse-api-engineer](https://github.com/kalil0321/reverse-api-engineer)，核对提交 `3a4443a`，LICENSE 为 MIT（Copyright (c) 2025 kalil0321）。

- **借鉴**：运行报告的形态，即厂商与租户、访问条件、分页、条数与站点总数对照、字段填充率。§4 的完整性校验来自这个思路。
- **不借鉴**：`browser/stealth.py` 的反检测脚本、复用本人登录态的采集方式。
- **不复用代码**。它的 Ashby 示例调用的是页面自用的 `non-user-graphql`，而 Ashby 另有官方公开接口，本设计选后者。

chrome-devtools-mcp 与 OpenCLI 的观察项并入本条，未核许可证，不使用。

## 4. 适配器契约（`source-api-client-v1`）

### 4.1 输入

每个 client 是仓内一份静态声明，加一个纯函数解析器：

| 字段 | 规则 |
|---|---|
| `client_id` / `version` | 如 `greenhouse-board` / `1`。解析逻辑变化必须升版本 |
| `source_id` | 必须是 `sources` 里已有的来源 |
| `vendor` / `tenant` | 厂商与租户名，附租户名的公开出处 |
| `endpoint` | 固定 HTTPS 地址，仅 `GET`，不接受外部传入的地址 |
| `access_level` | 只允许 `L1` |
| `doc_url` / `terms_url` / `reviewed_at` | 接口文档、条款、查阅日期，必填 |
| `rate_limit` | 数值加来源：`publisher-doc` 或 `self-imposed` |
| `max_bytes` | 该接口的响应上限，超过即失败，不截断后再解析 |

请求使用可识别的固定 User-Agent，带产品名和站点地址，不带 cookie、`Referer` 或 `Sec-Fetch-*`。重定向只接受同主机，跨主机视为失败。

### 4.2 输出

解析器先产出中间记录，再转成现有 `CandidateDraft`，后续去重、证据、审核全部沿用现有管线。

| 中间字段 | Greenhouse | Ashby | 写入 `CandidateDraft` |
|---|---|---|---|
| `external_id`（必填） | `id` | `jobUrl` 中的职位标识 | `metadata.externalId` |
| `title`（必填） | `title` | `title` | `title` |
| `url`（必填） | `absolute_url` | `jobUrl` | `canonicalUrl` |
| `location` | `location.name` | `location` | `location` |
| `employment_type` | 接口无此字段，留空 | `employmentType` | `Intern` → `kind=实习`，其余沿用现有标题规则 |
| `updated_at` | `updated_at` | `publishedAt` | `metadata.updatedAt` |
| `deadline` | 留空 | 留空 | `null`，不从正文猜 |

雇主名取来源登记名，不取接口返回值。Ashby 的 `isListed=false` 条目跳过并计数。

**溯源必填**，写入 `metadata`：`clientId`、`clientVersion`、`vendor`、`externalId`、`fetchedAt`、`endpointHost`。字段证据沿用 `field_evidence`，`extractor` 新增取值 `api-field`。

### 4.3 筛选与数量

招聘接口会一次返回全公司职位。第三方统计 2026-12-18 Anthropic 有 722 个、Mistral 有 294 个、OpenAI 有 903 个（[出处](https://fourweekmba.com/ai-7-ai-labs-list-2758-open-jobs-71-of-them-are-in-the-us/)），直接截前 25 条没有意义。

- 先按现有 `inferKind` 筛出实习、校招、博士、科研助理和研究岗位，再按更新时间倒序取前 25 条。
- 每次记录五个数：接口声明总数、实收、校验通过、筛中、写入。超过 25 条时标记 `truncated`，不静默丢弃。
- 生产环境已有 1398 条待审核（#198）。第一轮试运行因此只写试运行表，不进审核队列。

### 4.4 失败语义

任何一种失败都写入 `source_check_logs`，**不自动退回刮页面**，也不换身份重试。

| 代码 | 触发条件 | 动作 |
|---|---|---|
| `API_DENIED` | 401、403、验证页，或条款和 robots 变为拒绝 | 立即停用该 client，转人工，不重试 |
| `API_THROTTLED` | 429 | 本轮停止，遵守 `Retry-After`，不计入站点故障 |
| `API_GONE` | 404、410，或跨主机重定向 | 停用，提示招聘系统可能已迁移 |
| `API_UNAVAILABLE` | 5xx 或超时 | 沿用现有的一次重试，再失败就记录 |
| `API_SCHEMA_DRIFT` | 不是 JSON、必填字段缺失，或类型不符 | 整批拒绝，保留上次可信数据 |
| `API_INCOMPLETE` | 实收少于接口声明总数，或响应超过 `max_bytes` | 整批拒绝 |
| `API_EMPTY` | 返回 0 条，且上次成功不为 0 | 不当作职位全部关闭，转人工 |
| `CLIENT_NOT_APPROVED` | 没有与当前版本匹配的批准记录 | 不发请求 |

Worker 自身的子请求额度耗尽不属于上表，沿用 #198 的「延后到下一批」处理。

变更检测对排序后的 `external_id + title + location` 计算哈希，不对原始 JSON 计算，否则 `updated_at` 刷新会持续产生无意义的「页面变化」。

## 5. 原型站点选择

### 5.1 标准

必须全部满足：

1. 7 天基线显示该来源有采集问题：站点侧失败率 ≥ 20%，或抓取成功但抽取数为 0。平台额度错误不算。
2. 有 L1 官方公开接口，且租户名来自雇主公开页面。
3. 条款与 robots 已由人查阅，允许自动读取、保存职位字段并回链。
4. 接口响应不超过 `max_bytes`，在 Worker 的 CPU 和内存限制内能解析完。

满足后按优先级（critical 优先）、预期新增的相关职位数、同一厂商可复用的来源数排序。

### 5.2 候选

| 来源 | 接口 | 现状与依据 | 建议 |
|---|---|---|---|
| `anthropic-careers` | Greenhouse [Job Board API](https://docs.greenhouse.io/job-board.html)，`GET /v1/boards/{token}/jobs` | 有[公开招聘板](https://job-boards.greenhouse.io/anthropic)；默认不含正文，响应带 `meta.total` 可核对完整性 | **原型 1** |
| `mistral-careers` | Ashby [Job Postings API](https://developers.ashbyhq.com/docs/public-job-posting-api)，`GET /posting-api/job-board/{name}` | 登记的 Lever 地址已失效，#198 改为官网地址；第三方统计显示已迁到 Ashby | **原型 2**，先量响应大小 |
| `openai-careers` | 同为 Ashby | #13 记录连续失败 57 次；约 900 个职位，且每条都带正文，体积风险最大 | 备选，原型 2 达标后再看 |
| `nvidia-early-careers-uk-cn` | Workday 页面自用接口 | 未找到匿名公开接口的官方文档，暂归 L2 | 不做 |
| `kimi`、`minimax`、`zhipu`、`huawei`、`tencent`、`alibaba`、`baidu`、`bytedance` 等 | 未识别到官方公开接口 | 需要基线与条款 | 不做，继续现有巡检 |
| 高校、研究所、导师主页 | 静态页面 | 主要是地址和证书问题 | 不做，改地址即可 |

以上接口都**没有实际调用过**：本次运行环境的网络不允许访问这些主机。租户名、响应大小、字段填充率须在 T2 第一步实测。

### 5.3 准入记录的现状

沿用 PRD-117 的判定字段，两个原型今天都只能记为 `research_only`：

| 项 | Greenhouse | Ashby |
|---|---|---|
| 匿名读取 | 文档称只有提交申请的接口需要认证 | 文档未提认证 |
| 限流 | 文档称可能限流，无数值 | 文档未说明 |
| 文档写明的用途 | 供企业展示自己的职位 | 供企业取自己的职位填充招聘页 |
| 第三方保存与展示 | 接口文档未说明，**待人工核条款** | 接口文档未说明，**待人工核条款** |

PRD-117 要求限流有明确数值才能准入，PRD-259 则允许保守自设。本条采用后者：每来源最多每 6 小时 1 次请求。用户已接受，见 §10 第 2 点。

## 6. 上线人工确认门

两道门分开，合并代码不等于启用。

| 门 | 谁确认 | 看什么 | 留痕 |
|---|---|---|---|
| G1 准许试运行 | 用户 | 准入记录：接口文档、条款、robots、限流、请求身份 | `source_client_approvals`，`stage=trial` |
| G2 准许启用 | 用户 | T5 同站对照报告 | 同表，`stage=active` |

`source_client_approvals`（T2 新增 D1 表，只增不改）：`id`、`source_id`、`client_id`、`client_version`、`contract_hash`、`stage`（`trial` / `active` / `revoked`）、`evidence_ref`、`approved_by`、`approved_at`。

- 批准绑定 `contract_hash`。接口地址、字段映射、限流或版本改变后，旧批准自动失效。
- 默认拒绝：没有有效批准就返回 `CLIENT_NOT_APPROVED`，不发请求。
- 批准以单独的迁移 PR 写入，由用户合并，不新增后台页面，代码 PR 不得夹带批准记录。
- 撤销写一条 `revoked` 记录，下一轮生效。撤销后恢复页面巡检也是人的决定，不自动发生。

## 7. 同站对照怎么做

试运行期间，现有页面巡检照常运行并继续作为唯一正式数据来源。client 作为旁路运行，结果只写 `source_client_trials`，不写候选、机会或审核队列。

每个原型连续 7 天、每天 4 次，共 28 次，对照同一时段的页面巡检：

| 指标 | 算法 | 建议的推广线 |
|---|---|---|
| 抓取成功率 | 成功次数 ÷ 实际发出请求的次数，排除平台额度错误 | ≥ 95%，且不低于页面巡检 |
| 完整率 | 校验通过条数 ÷ 接口声明总数；Ashby 不提供总数，改与官网列表人工核对 | ≥ 98% |
| 新增有效职位 | client 筛中、页面巡检没有的职位，人工抽查 20 条（不足则全查） | 至少 1 条，且抽查正确率 ≥ 90% |
| 子请求成本 | 每次运行的外部请求数 | ≤ 2 |
| 维护成本 | 试运行期内结构漂移次数与修复工时 | 工时不高于页面方案 |

28 次的样本只够判断明显好坏：95% 意味着最多失败 1 次。任一项不达标就不推广，并记录原因。推广也只针对该来源，不外推到同厂商的其他来源。

预算：

- **外部请求**：每个来源每次加 1 个，放进 #198 的分批任务，不新增 Cron。
- **D1 调用**：免费版对内部服务也有每次 1000 个的上限。按现有管线估算，每条新候选最多约 7 次调用，25 条约 175 次。一批里若有多个来源同时首次入库，可能触顶，T2 要实测。
- **响应大小**：现有页面上限是 512 KiB，且超过后会截断。截断的 JSON 无法解析，所以 client 用独立的 `max_bytes`，以实测值定。

## 8. 划界

| 对象 | 它管什么 | 本条管什么 | 约束 |
|---|---|---|---|
| PRD-594（agent-news-monitor） | 资讯源正文抽取 | brain-27 的职位接口 | 不同仓库，不共享代码或队列 |
| PRD-175（投递批准门） | 投递、发信等不可逆动作 | 只读采集 | 不改 `lib/local-apply/approval/`，不新增动作类型；§6 是独立的门，不复用它的队列 |
| PRD-117（聚合搜索） | 多来源聚合与条款准入规则 | 已登记来源的取数方式 | 复用判定字段，不新增聚合来源 |
| PRD-259（来源健康层） | 健康状态、主备切换 | 单个来源的接口取数 | client **不登记为备源**，否则故障时会自动切换，绕过人工门 |
| #198（分批巡检） | 额度、调度、失效地址 | 不碰调度 | T2 基于 #198 合并后的代码 |
| 现有页面巡检 | 默认采集链路 | 可选的旁路 | 不删除、不替换 |

## 9. 红线与后续任务

红线（T4 逐条断言）：

1. 只采有权访问的公开职位，遵守条款与 robots。
2. 被拒绝就停用并如实记录，不伪装、不换身份、不绕验证。
3. 不使用登录态、cookie、签名或内嵌在页面里的密钥。
4. 未经批准不发请求，批准与契约哈希绑定。
5. 失败不静默退回页面抓取。
6. 对照不达标不推广。
7. 采集结果不自动发布，仍走现有人工审核。
8. 实现 PR 只开不合，由用户逐批批准。

| 任务 | 交付 | 验收 |
|---|---|---|
| 前置 | #198 合并并部署；7 天基线；G1 批准 | 能按来源给出站点侧失败率 |
| T2 | 抽取条数日志、`greenhouse-board` client、试运行表；实测响应大小后再做 `ashby-board` | 用脱敏样例离线重放通过；未批准时零请求 |
| T3 | 契约校验、溯源必填、§4.4 全部失败码 | 每个失败码至少一个反例测试 |
| T4 | §8、§9 的断言测试 | 移除任一约束时测试变红 |
| T5 | 28 次同站对照与结论 | 给出推广、不推广或限定范围的结论，交 G2 |

T2 的抽取条数日志不依赖 client，也不访问新站点，可以先做，让 7 天基线同时测到 §2.3 的漏采。

## 10. 已拍板的问题

用户 2026-12-26 同意以下四点：

| # | 决定 | 影响 |
|---|---|---|
| 1 | 只用官方公开接口，不做逆向得到的私有接口 | 国内大厂招聘站暂不覆盖 |
| 2 | 厂商没写限流数值时，自设每来源每 6 小时最多 1 次 | 满足限流一项；条款仍须由用户在 G1 逐站确认 |
| 3 | 现有巡检的 Chrome 请求头改为如实标明身份 | 由单独的任务修改，不在本条范围；7 天基线须注明该改动的上线时间，前后数据分开统计 |
| 4 | 先合并并部署 #198，观察 7 天，再写适配器 | 基线满 7 天前不写 client |

以上决定不等于 G1 或 G2 批准。Anthropic 与 Mistral 的条款尚未确认，两站的准入结论仍是 `research_only`。

## 11. 依据与局限

- 仓内：`lib/source-monitor.ts`、`lib/p1/`、`lib/opportunity-sources.mjs`、`drizzle/`、`docs/ARCHITECTURE.md` ADR-016、`docs/plans/2026-10-21-job-source-tos-checklist.md`、#13、#198。
- 外部文档查阅于 2026-12-26，部分为搜索服务的缓存副本：Greenhouse 与 Ashby 接口文档、Cloudflare 限制页。
- 没有访问任何招聘站、没有调用任何招聘接口、没有运行 reverse-api-engineer，也没有作出法律授权判断。
- §2.3 用虚构页面在本地调用现有适配器得到，只说明代码行为，不代表各站点当前的真实漏采量。
