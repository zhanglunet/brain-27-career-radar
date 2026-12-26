# BRAIN / 27｜2027 脑科学与人工智能机会雷达

面向 2027 年毕业的实验心理学硕士，持续汇总全球脑科学、认知神经科学、脑机接口与脑启发人工智能方向的博士、奖学金、高校科研助理和企业校招机会。

[访问线上网站](https://radar.offer.gripe) · [学术顶会](https://radar.offer.gripe/conferences) · [持续发现](https://radar.offer.gripe/discovery) · [2027 校招](https://radar.offer.gripe/campus-2027) · [情报日报](https://radar.offer.gripe/reports) · [全球地图](https://radar.offer.gripe/map) · [大模型公司](https://radar.offer.gripe/ai-companies) · [统一日历](https://radar.offer.gripe/calendar) · [知识图谱](https://radar.offer.gripe/knowledge-graph) · [北京](https://radar.offer.gripe/beijing) · [上海](https://radar.offer.gripe/shanghai) · [深圳](https://radar.offer.gripe/shenzhen) · [英国](https://radar.offer.gripe/uk) · [爱尔兰](https://radar.offer.gripe/ireland) · [中国香港](https://radar.offer.gripe/hong-kong) · [导师雷达](https://radar.offer.gripe/researchers) · [双语论文](https://radar.offer.gripe/papers)

![BRAIN / 27 脑科学与人工智能机会雷达首页](docs/images/brain-27-radar.jpg)

## 项目简介

BRAIN / 27 不是简单的招聘链接集合，而是一套可审计、可追踪的机会情报系统。系统以高校、科研机构和企业官方页面为主要信息源，通过 Cloudflare Cron 定时检查内容变化，将来源快照、逐来源日志、候选记录、字段证据和审核结论保存在 D1 数据库中。

当前版本为 `v0.13.0`，重点覆盖：

- 英国：中国学生重点关注的 Oxford、Cambridge、UCL 等高校与研究机构；
- 中国大陆：清华、北大，以及北京、上海、深圳的高校、科研机构和科技企业；
- 中国香港：港大、港中文、港科大等高校及香港企业机会；
- 爱尔兰：高校、研究机构及跨国企业校招入口；
- 机会类型：博士、联合培养博士、科研助理、校招、实习和研究岗位；
- 资助信息：全奖、部分奖学金、混合资助、自费和待确认，并明确国际学生学费差额风险。
- 时间管理：统一显示官方截止日、预计日期、滚动申请和待确认机会，并自动生成提前准备任务。
- 学术顶会：跟踪心理学、脑科学、认知科学和 AI 的 13 个重点会议，区分正式论文会议与摘要型年会，并把精确投稿节点和会议日期接入统一日历。

## 当前数据规模

| 指标 | 当前数量 |
| --- | ---: |
| 官方信息源 | 116 |
| 公开机会 | 63 |
| 硕士可申请的科研助理机会 | 9 |
| 机构/公司 | 53 |
| 北京机构 | 15 |
| 首批重点导师 | 21 |

普通来源每 24 小时检查一次；重点来源每 6 小时检查一次。受访问限制的来源仍会显示在来源目录中，并标记为人工核对。

## 核心功能

- 全局搜索：任意页面用 `⌘/Ctrl+K` 或 `/` 搜索公开机会、机构、导师、论文、顶会、信息源和历史报告；
- 全部机会：在统一清单中按关键词、类型、状态、地区、截止状态、博士资助和硕士资格筛选、排序与分页；
- 机会雷达：按状态、机会类型和关键词筛选博士、科研助理及就业机会；
- 持续发现：从已登记招聘页发现同站新岗位，并从 UKRI、中科院等官方目录发现新的公司和研究机构；候选核验后才公开；
- 2027 校招专项：集中查看国内外大厂、大模型厂商及中国、英国研究机构的 22 项校招、实习和研究机会，并区分已确认批次与等待开放；
- 情报报告：每天统计新增机会、来源和论文，保留历史日报，并自动生成周报和月报；
- 导师雷达：按地区、机构、主题和研究方法跟踪 16 位重点导师及官方主页；
- 最新论文：通过 6 个学术数据库发现近 18 个月成果候选，以 DOI、PMID、PMCID、arXiv ID 去重并透明区分候选和已核验状态；
- 双语论文：保留英文原题与摘要，通过 Workers AI 有界异步生成中文译文并保存翻译状态；
- 知识图谱：连接论文、导师、研究方向、机构和机会，只呈现数据库中有证据的关系；
- 统一日历：集中展示开放日、截止日和截止前 30/14/7/3/当天准备任务；
- 北京科研生态：首批整合北京高校、全国重点实验室、中科院研究所及博士、科研助理、实习和研究岗位；
- 大模型公司雷达：覆盖 18 家全球与中国头部团队，严格区分官方招聘入口、已核验机会和等待发现状态；
- 全球与区域视图：世界地图先显示区域聚合点，再下钻到疏排城市点；并可进入北京、上海、深圳、英国、爱尔兰、中国香港独立页面；
- 论文数据库：Crossref、Europe PMC、arXiv、PubMed、PMC、DOAJ 已自动接入；网页继续列出 OpenAlex、CORE 等需要配置或研究中的来源；
- 奖学金标注：展示资助类型、覆盖范围、核验时间和国际学生适用边界；
- 科研助理路径：独立标注硕士申请条件、学历要求和博士过渡价值，但不承诺受聘后自动转博；
- 信息源目录：按地区、覆盖类型、机构类型、自动状态和失败状态检索全部来源；
- 历史采集日志：查看每次运行、每个来源的 HTTP 状态、变化结果和处理数量；
- 自动稳定性观察：页面变化先进入观察，连续稳定后自动结案；新机会、解析冲突和高风险语义变化仍保留人工审核；
- 响应式页面：适配电脑、平板和手机，移动端使用单列卡片及可横向滚动的筛选栏；
- 手机导航：所有页面提供统一菜单按钮、分组入口、当前页高亮与快速全局搜索；
- 网页文档：在线展示系统状态、运行方式、操作说明和完整 PRD。

## 自动更新流程

```mermaid
flowchart LR
    A[Cloudflare Cron] --> B[查询到期信息源]
    B --> C[抓取官方页面]
    C --> D[保存快照与采集日志]
    D --> E[结构化抽取与字段证据]
    E --> F{风险判断}
    F -->|内容稳定| G[自动结案]
    F -->|新机会或语义冲突| H[人工审核队列]
    G --> I[D1 数据库]
    H --> I
    I --> J[公开网站与 API]
```

自动审核只处理来源页面的稳定性观察，不会在未经确认的情况下自动发布高风险机会。截止日期、开放状态、机会类型和资助信息等关键字段发生变化时，系统会保留证据并进入审核流程。

## 本地申请助手

机会情报在云端，申请材料在本地——**日记不出机器，报纸可以上云。**

BRAIN / 27 除了这个网站，还有一个跑在你自己电脑上的本地助手：它只读云端公开的机会情报，在本地完成匹配评估、材料草稿和面试准备。你的简历、个人陈述、套磁信永远只存在本机 `~/.brain27/` 里（档案 `profile.json` + 草稿库 `brain27.db`；SQLite 持久化须先合入 #50），不上传、不回写云端。默认路径可由显式参数或 `BRAIN27_HOME`（仅草稿库）改变。路径位于本机并不保证操作系统权限已安全配置，详见 [本地助手数据边界](docs/OPERATIONS.md#本地助手数据边界)。

边界很简单：**上云的只有本来就公开的机会信息；绝不上云的是你的简历、背景档案、PS/套磁信草稿、匹配评估和面试记录。** 本地助手不做自动投递——材料可以 AI 辅助，点下"提交"的永远是你本人。

### 现状与边界（v0.1，请先读完再用）

- 所有 AI 草稿都带标注，是初稿不是终稿：本地模型写出的 PS 需要你人工改写后才能投递，我们不承诺直发可用；`check` 命令查占位符残留与标注在位，`review` 命令用本地模型独立角色评审并给出结构化修改建议（机械修订存为新版本，旧版保留）。
- `pull` 支持本地 JSON 与云端只读拉取两种入口（`--cloud "搜索词"`：白名单 GET 公开机会 API，与本地缓存按 id 合并）；`interview` 出问题集并附与已写材料的一致性简报，`mock` 提供交互式模拟面试与复盘（规则追问 + 本地模型语义点评）。
- 本文依赖 #50 的 SQLite 接线先合入；后续 CLI 入口与门禁修复见独立 PR。当前启动入口以实际合入版本为准。

⚠️ `~/.brain27/` 是你的申请档案柜：不要把它提交到任何 git 仓库，也不要同步到网盘。

设计与数据边界完整说明见 [PRD-080 本地运行方案设计](docs/plans/2026-10-19-local-apply-design.md)。

## 私有求职空间（开发中）

除了公开雷达和本地助手，仓库里还在建设一个多用户的私有求职 / 升学空间（`platform/`）：用户受邀注册、经管理员审批后登录，各自拥有私有数据空间。它和公开站点是两个独立部署，个人资料在用户同意后存入平台的 Cloudflare 账号，**不进入公开站点**。部署、运维与数据边界见 [私有平台运维与数据边界](docs/platform/OPERATIONS.md)。

## 技术架构

- 前端与服务端：React 19、Next.js 16、vinext；
- 云端运行：Cloudflare Workers；
- 数据库：Cloudflare D1、Drizzle ORM；
- 自动任务：Cloudflare Cron Triggers；
- 双语翻译：Cloudflare Workers AI；
- 资源服务：Cloudflare Assets、Images；
- 质量保障：TypeScript、ESLint、Node.js Test Runner；
- 生产域名：[radar.offer.gripe](https://radar.offer.gripe)。

## 本地开发

### 环境要求

- Node.js `>= 22.13.0`
- npm
- Cloudflare Wrangler

### 启动项目

```bash
npm install
npm run db:migrate:local
npm run dev
```

本地 D1 状态保存在 `.wrangler/state`。构建生成的 Worker 配置位于 `dist/server/wrangler.json`。

### 常用命令

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 启动本地开发服务器 |
| `npm run build` | 生成生产构建 |
| `npm run verify` | 执行类型检查、Lint、构建和全部测试 |
| `npm test` | 执行 SSR、抽取和来源监控测试 |
| `npm run db:migrate:local` | 应用本地 D1 迁移和种子数据 |
| `npm run db:generate` | 根据 Schema 生成 Drizzle 迁移 |
| `npm run cf:typegen` | 生成 Cloudflare 绑定类型 |
| `npm run deploy` | 构建并发布到 Cloudflare Workers |

## 生产部署

生产发布需要真实的 D1 数据库 ID：

```bash
npx wrangler d1 create brain-27-career-radar
export BRAIN_RADAR_D1_ID='<database-id>'
npm run build
npx wrangler d1 migrations apply brain-27-career-radar \
  --remote \
  --config dist/server/wrangler.json
npm run deploy
```

部署前应先导出远程 D1 回滚备份，迁移后核对来源数、机会数和待执行迁移，再发布 Worker 并验证自定义域名。不要提交 `.env`、访问令牌、数据库凭据或临时备份。

## 项目结构

```text
app/                 页面、组件和 API 路由
db/                  D1 数据模型与数据库访问
drizzle/             数据库迁移与种子数据
lib/p1/              来源适配、结构化抽取和风险决策
lib/local-apply/     本地申请助手（CLI，个人材料不出机器）
public/               公共静态资源
docs/                 PRD、架构、运维、开发和部署记录
tests/                自动化测试
scripts/              发布环境检查脚本
```

## 项目文档

- [产品需求文档](docs/PRD.md)
- [P2 学术情报雷达 PRD](docs/PRD_P2_ACADEMIC.md)
- [P2.3 双语论文、知识图谱与统一日历 PRD](docs/PRD_P2_3_KNOWLEDGE_GRAPH.md)
- [P2 学术情报与全球科研政策 PRD](docs/PRD_P2_ACADEMIC.md)
- [系统架构与设计决策](docs/ARCHITECTURE.md)
- [运行与部署操作手册](docs/OPERATIONS.md)
- [开发日志](docs/DEVELOPMENT_LOG.md)
- [部署记录](docs/DEPLOYMENT_LOG.md)
- [线上系统说明](https://radar.offer.gripe/system)
- [线上需求文档](https://radar.offer.gripe/prd)
- [线上 P2 学术情报 PRD](https://radar.offer.gripe/prd/academic)
- [线上 P2.3 PRD](https://radar.offer.gripe/prd/knowledge-graph)

## 信息使用边界

岗位、招生批次和奖学金信息会随时变化。系统提供的是发现、跟踪和决策辅助，申请或投递前必须再次打开机构官方页面核对截止时间、学历要求、签证条件和资助范围。

## 开源依赖

- [vinext](https://github.com/cloudflare/vinext)
- [Drizzle ORM](https://orm.drizzle.team/docs/get-started/d1-new)
- [Cloudflare Workers](https://developers.cloudflare.com/workers/)
