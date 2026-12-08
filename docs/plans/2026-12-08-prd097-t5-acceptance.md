# PRD-097/T5 验收报告：ai-job-search 登顶拆解——差距清单关闭 + 复用合规 + PRD-080 回归

> trend issue #491（PRD-097）；本报告对应 brain issue #47（[PRD-097/T5] 验收）。
> 验收日：2026-12-08 · 验收人：张路代理（自动化流水线）· HEAD：本报告所在提交

## 结论：三项验收全过 ✅

| # | 验收项 | 口径 | 结果 |
|---|---|---|---|
| 1 | 差距清单关闭率 ≥ 80% | 落地项/26（「不学」以决策关闭单独列示、不计入落地） | **22/26 = 84.6%** |
| 2 | 复用合规审计 | MIT 复用逐项标注来源；License 声明保留；零未声明复用 | **通过**（G1 文件头署名 + THIRD_PARTY_NOTICES.md；3 处形态借鉴如实声明零代码复用） |
| 3 | PRD-080 链路回归不破 | 全仓测试套件 + PRD-080 验收测试 | **npm run verify 922/922**（typecheck+eslint+build+test 全绿；PRD-080 六模块验收测试 local-apply-acceptance 等全量在套件内） |

## 1. 差距清单逐项复算（26 项）

清单底账：`docs/plans/2026-10-20-prd080-gap-list.md`（T2）。口径：**落地** = 代码/文档已合入 main 且有测试或文档证据；**决策关闭** = 「不学」项按理由关闭不计入落地。

| # | 结论 | 落地证据（文件 / PR） |
|---|---|---|
| G1 | 抄 ✅ | posting-guard.ts（PR #50，11-20 前后）+ 强制审查（PR #54）+ MIT 署名 + THIRD_PARTY_NOTICES.md（本 PR） |
| G2 | 改 ✅ | matcher.ts 硬门（degree FAIL fail-close / language FLAG）+ cmdDraft 拒绝（PR #191） |
| G3 | 改 ✅ | matcher.ts careerTrajectory 轨迹理由（PR #191） |
| G4 | 改 ✅ | cli.ts draftWarning 低分/高缺口警告不阻断（PR #191） |
| G5 | 改 ✅ | cli.ts cmdRank 批量分诊、过期单列（PR #191） |
| G6 | 不学·决策关闭 | 薪资基准不适用博士资助体系；资助维度已是场景等价物（清单原文） |
| G7 | 改 ✅ | org-research.ts 30 天 TTL 缓存 + org show/save（PR #191） |
| G8 | 改 ✅ | drafter.ts 断言条件化 + auditDraft 审计回路（PR #193） |
| G9 | 改 ✅ | docx 生成 resume/cover-letter 成品输出（PRD-150，PR #58）+ 建议清单保留 |
| G10 | 不学·决策关闭 | LaTeX/PDF/ATS 验证回路绑定社招投递生态；其纪律由 G11 以 Markdown 形态承接（清单原文） |
| G11 | 改 ✅ | cmdDraftCheck 占位符/标注/篇幅 + check 命令（PR #193） |
| G12 | 改 ✅ | reviewer.ts 独立角色评审（本地 Ollama 注入 client）（PR #193） |
| G13 | 改 ✅ | 结构化 JSON 协议（old 逐字命中才应用/失败零修改）+ applyReview 机械修订（PR #193） |
| G14 | 改 ✅ | cmdInterview 一致性简报读草稿库（存储不可开静默降级）（PR #194） |
| G15 | 改 ✅ | starExamples 四段例子库映射进题目思路（PR #194） |
| G16 | 改 ✅ | mock readline 交互 + 规则追问 + --answers 批跑（PR #194） |
| G17 | 改 ✅ | semanticReviewPoints 语义复盘 + 启发式降级（PR #194） |
| G18 | 改 ✅ | applications.ts 状态词表封闭/不倒退/终态不覆盖 + app 命令族（PR #195） |
| G19 | 改 ✅ | SQLite 草稿落盘接线（PR #50 第一批） |
| G20 | 改 ✅ | cloud-pull.ts 白名单只读拉取 + pull --cloud 合并（PR #195；注：真网联调本机出网受限未跑，以路由源码逐字段核对+注入 fetch 全链测试为准） |
| G21 | 改 ✅ | archive 冻结提交版草稿+机会快照，一投递一快照（PR #195） |
| G22 | 不学·决策关闭 | 借宿主云端模型与「个人材料绝不出机器」红线直接冲突；本地路线是有意选择（清单原文） |
| G23 | 改 ✅ | guard-imports 测试：三出口封闭（个人数据模块零网络/ollama loopback/cloud-pull 单端点 GET）（PR #191→#195 扩展） |
| G24 | 改 ✅ | setup 问答向导 + --json 导入 + buildProfileFromAnswers 校验（PR #195） |
| G25 | 不学·决策关闭 | fork 上游更新工具链服务 fork 生态治理；本仓单仓无此面（清单原文） |
| G26 | 改 ✅ | README 本地助手叙事与实现对齐（T4 PR #51 落叙事面；本批 PR #195 同步现状：云端入口/mock/check/review）。注：实证漏斗数据段**待真实使用数据产生后补**——无数据不编造 |

**计数：落地 22 / 决策关闭 4 / 总 26 → 关闭率 22/26 = 84.6% ≥ 80% ✅**（口径与 T2 清单 §汇总统计 预估一致：22 项抄+改全部落地）。

## 2. 复用合规审计

| 检查 | 结果 |
|---|---|
| 唯一代码级复用（G1 抄）文件头署名 | ✅ posting-guard.ts：`Adapted from MadsLorentzen/ai-job-search (MIT License) … @ d621ebe63549` + 源码 URL |
| 仓级第三方声明 | ✅ THIRD_PARTY_NOTICES.md（本 PR 新增，含 MIT 许可证原文链接——来源声明保留义务） |
| 形态借鉴声明（零代码零文本） | ✅ reviewer.ts / org-research.ts / 差距清单自身均在文件头/正文如实标注「形态借鉴，非代码复用」 |
| 未声明复用扫描 | ✅ 全仓 `ai-job-search|MadsLorentzen` 命中仅上述声明处与差距清单/设计文档（引用性文本），无其他搬运 |
| 改/自研项无照搬 | ✅ 21 个「改」项实现全部自研（清单 §汇总：「参照物是 Markdown 剧本 + Python 工具，本仓是 TS CLI，几乎没有可直接搬运的代码」） |

## 3. PRD-080 链路回归

- `npm run verify`：typecheck + eslint + build + **922/922 tests**（含 PRD-080 六模块既有验收测试 local-apply-acceptance（已随 G8 登记导出面 5→6 项）、local-apply-cli/matcher/drafter/interview/safety/sqlite-store 全绿）。
- T1 设计 §二/§五红线全程未破：数据主权（matcher/drafter/interview/posting-guard/sqlite-store/approval/docx/cli 零网络——G23 守卫常驻钉值）；无发送能力（drafter 导出白名单 6 项无发送语义）；本地模型 loopback（ollama assertLoopback）；新增网络面仅 cloud-pull 白名单只读 GET（设计 §四与 OPERATIONS.md「网络层」明文允许的路径）。
- 既有命令兼容：pull/match/draft/interview/status/approvals 行为不变（新增能力全部向后兼容：可选参数/新命令）。

## 4. 偏差与注记（如实）

1. **G20 真网联调未跑**：本机出网到 radar.openagent.hk 超时（代理出网限制，livead#523 同款环境问题）；端点与映射以仓内路由源码（app/api/opportunities/route.ts format()）逐字段核对 + 注入假 fetch 全链测试为准。真网验证待出网恢复或在用户网络环境跑 `brain27 pull --cloud "脑机接口"`。
2. **G26 实证数据段**：参照物 README 的真实漏斗（69 投/20 初面/1 签约）类叙事，须来自本仓真实使用数据；当前无数据不编造，叙事框架与边界声明已就位，待真实使用后补一段即可。
3. **G24 三路径中的 CV 导入**：v0.1 落问答式 + --json 导入两路径；从已有 CV 文本自动抽取（参照物 Path B）未做——档案字段已稳定，抽取属增强项，留待真实需求。
4. **T3 分批交付**：T3 原计划单批，实际拆五批（第一批 #50 + 本次四批 #191/#193/#194/#195）——每批独立 PR/独立测试/独立回归，总量不变、可复核性更强。

## 5. 收尾

PRD-097 链 T1（#48 拆解报告）→ T2（#49 差距清单）→ T3（#50+#191/#193/#194/#195 五批落地）→ T4（#51 叙事对齐）→ T5（本报告）全部完成。trend 跟踪 issue #491 对应交付齐账。
