# PRD-600/T2 开发记录：来源检查日志记录抽取条数（2026-12-26）

> trend issue #3002 的第一部分。设计见 `docs/plans/2026-12-26-prd-600-reverse-api-client-adapter-design.md` §2.3 与 §9。本次不含任何接口 client。

## 问题

`source_check_logs.candidates_count` 只计首次发现的候选。值为 0 时，无法区分「没有新职位」和「一条都没抽到」，7 天基线因此看不出漏采。

## 改动

- 迁移 `0028` 新增可空列 `extracted_count`；`/api/logs` 返回 `extractedCount`，`/logs` 表格同步显示。
- 有适配器且抓取成功时记本次抽取条数，上限仍为现有的 25。等于 25 说明可能被截断。
- 无适配器、304、检查失败、解析异常或历史记录为空值，不记 0。

## PR 门槛

| 门槛 | 落实 |
|---|---|
| require_integration_point | `processSourceDocument` → `writeSourceCheckLog` |
| no_missing_channel | 不发新请求，不接新渠道 |
| no_duplicate_module | 扩展现有日志表与管线返回值 |
| impl_requires_devlog | 本文件 |

## 部署

先执行迁移 `0028`，再部署 Worker。顺序反了会导致写检查日志失败。
