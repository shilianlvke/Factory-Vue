# 文档索引

> 最后同步：2026-12-08 · 基线版本：`v2.0.0`
> 文档状态：**现行**（与当前代码一致）/ **设计**（玩法或系统设计说明）/ **历史 / 历史背景**（已完成、已废弃或仅保留推导过程的记录）/ **审计**（特定时间点的检查报告）。

## 目录结构

文档按内容分到 6 个子目录，新文档请放入对应目录并在本索引登记：

| 目录 | 收录内容 |
| --- | --- |
| [`guides/`](guides/) | 入门、玩法概览、架构、开发、贡献与许可等**现行基线**说明 |
| [`design/`](design/) | 玩法与系统**设计**说明，含 [`galaxy/`](design/galaxy/) 星系设计与 [`icons/`](design/icons/) 图标规范 |
| [`ops/`](ops/) | 联机、账号、部署、容量、模组分发与商业化等**运行与运营**文档 |
| [`modding/`](modding/) | 内容包、插件 SDK、迁移指南与阶段三实现记录 |
| [`reviews/`](reviews/) | 代码 / 架构 / 设计 / 性能的 **review 与审计报告**（时间点快照） |
| [`history/`](history/) | 已完成的**历史改造**方案与实施记录 |

## 快速入口

| 我想… | 先看 |
| --- | --- |
| 了解游戏玩什么 | [玩法概览](guides/GAMEPLAY.md) |
| 在本地跑起来 | [开发与测试](guides/DEVELOPMENT.md) |
| 部署到飞牛 fnOS | [飞牛 fnOS Docker 部署](ops/DEPLOY_DOCKER.md) |
| 理解代码怎么分层 | [项目架构](guides/ARCHITECTURE.md) · [功能与代码地图](guides/FEATURE_MAP.md) |
| 写内容包或插件 | [内容包与插件](modding/MODDING.md) |
| 查配方与数值 | [《星火》规划书](design/DESIGN_FACTORY.md) · [配方清单](../配方清单.md) |
| 看最近的架构问题 | [架构与模块化评估报告](reviews/ARCHITECTURE_REVIEW_2026-12-07.md) |
| 参与贡献 | [参与贡献](guides/CONTRIBUTING.md) |
| 确认许可与素材来源 | [来源、许可与法律声明](guides/LEGAL.md) |

## guides —— 入门与现行基线

| 文档 | 状态 | 内容 |
| --- | --- | --- |
| [项目 README](../README.md) | 现行 | 项目简介、核心特性、快速开始与文档导航 |
| [玩法概览](guides/GAMEPLAY.md) | 现行 | 核心循环、基地六页签、星门、POI、星系与联机玩法 |
| [开发与测试](guides/DEVELOPMENT.md) | 现行 | 环境要求、安装、构建、脚本、测试与调试 |
| [项目架构](guides/ARCHITECTURE.md) | 现行 | 分层、单机 / 联机链路、内容与插件运行时、目录结构 |
| [功能与代码地图](guides/FEATURE_MAP.md) | 现行 | 功能到入口文件的对照表与快捷键说明 |
| [参与贡献](guides/CONTRIBUTING.md) | 现行 | 提交流程、代码与文档要求、Issue 模板 |
| [来源、许可与法律声明](guides/LEGAL.md) | 现行 | CC BY-NC 4.0、素材、商标、运营与免责声明 |

## design —— 玩法与系统设计

| 文档 | 状态 | 内容 |
| --- | --- | --- |
| [《星火》规划书](design/DESIGN_FACTORY.md) | 设计 | 材料、建筑、配方、运行机制、科技、塔防、战役与数值基线 |
| [配方清单](../配方清单.md) | 现行 | 67 条配方的输入、产出、时间、功率与解锁条件 |
| [新手聚焦引导](design/ONBOARDING_GUIDE.md) | 设计（已实现） | 7 屏 Spotlight 引导的交互、文案与触发规则 |
| [图标设计规范 v2](design/icons/ICON_SYSTEM_V2.md) | 设计 | 图标风格、分类、绘制规则与总览图（含 [可视化总览页](design/icons/ICON_SYSTEM_V2.html)） |
| [图标投放说明](../public/icons/README.md) | 现行 | 图标格式、尺寸、命名与 120 个文件清单 |

### design/galaxy —— 星系设计

| 文档 | 状态 | 内容 |
| --- | --- | --- |
| [星图与航线设计](design/galaxy/GALAXY_MAP_DESIGN.md) | 设计 | 自由布局星图、星区、航道与确定性生成 |
| [周目系统设计](design/galaxy/GALAXY_CYCLES.md) | 设计 | 多周目宇宙、共享层与周目切换 |
| [星系玩法与结算](design/galaxy/GALAXY_SYSTEMS_DETAIL.md) | 设计 | 航行、星门争夺、扫描、派系经济与世界事件 |
| [星系数值表](design/galaxy/GALAXY_BALANCE.md) | 设计 | 星系系统的数值标定与配置建议 |
| [星图 UI 交互稿](design/galaxy/GALAXY_UI_SPEC.md) | 设计 | 2.5D 三级星图的页面结构、交互与视觉规格 |

> 星图相关文档保留了改造期的推导过程；当前实现与最终数值以 `src/config/galaxyConfig.ts`、`src/logic/galaxyGen.ts` 和 [《星火》规划书](design/DESIGN_FACTORY.md) 为准。

## ops —— 联机、部署与运营

| 文档 | 状态 | 内容 |
| --- | --- | --- |
| [联机架构](ops/MULTIPLAYER.md) | 现行 | 服务端权威世界、协议、可见性、离线结算与持久化 |
| [账号、设备与后台](ops/ACCOUNT_ADMIN.md) | 现行 | 设备绑定、账号资料、后台管理 API、配置与验收标准 |
| [飞牛 fnOS Docker 部署](ops/DEPLOY_DOCKER.md) | 现行 | 一键源码部署、镜像导入、环境变量、反代与排障 |
| [容量与负载基线](ops/CAPACITY_BASELINE.md) | 现行 | C4 压测环境、公开基线与回归阈值（tick P95、存档/读档、CCU） |
| [模组分发、同步与上传](ops/MOD_DISTRIBUTION.md) | 现行 | C3 清单/下载接口、SHA-256 与 Ed25519 校验、暂存审核与回滚 |
| [商业化前置协调](ops/COMMERCIAL_ALIGNMENT.md) | 暂缓（DEFERRED） | C6 决策边界、接口清单与依赖图；不含任何支付或计费代码 |

> C3 / C4 / C6 为 [四方向战略评估报告](reviews/STRATEGY_ASSESSMENT_2026-12-07.md) 与 [架构评估报告](reviews/ARCHITECTURE_REVIEW_2026-12-07.md) 派生的落地项。

## modding —— 内容包与插件

| 文档 | 状态 | 内容 |
| --- | --- | --- |
| [内容包与插件](modding/MODDING.md) | 现行 | 两层模组模型、目录结构、构建命令与安全边界 |
| [内容包工作区说明](../mods/README.md) | 现行 | `mods/` 目录格式、`pack.json`、插件 manifest 与示例 |
| [插件 SDK（阶段三）](modding/PLUGIN_SDK.md) | 现行 | ABI v1、能力、Host imports、声明式 UI、签名与配置 |
| [插件迁移指南](modding/PLUGIN_MIGRATION.md) | 现行 | 阶段一内容包升级到阶段三插件的步骤与检查清单 |
| [插件阶段三实现记录](modding/MOD_PLUGIN_PHASE3.md) | 现行 | Worker 硬终止、Ed25519 信任、strict / compat 内容策略 |
| [core 内容包说明](../src/content/packs/core/README.md) | 现行 | 官方内容数据源、文件清单与修改约定 |

## reviews —— review 与审计报告

| 文档 | 状态 | 内容 |
| --- | --- | --- |
| [架构与模块化评估报告](reviews/ARCHITECTURE_REVIEW_2026-12-07.md) | 审计 | 前端 / 后端分层、依赖方向、超大模块与 CI 缺口的评级与整改路线 |
| [四方向战略评估报告](reviews/STRATEGY_ASSESSMENT_2026-12-07.md) | 审计 | 模组基座、核心玩法、玩家创作、账号授权的成熟度与优先级 |
| [规划书审查报告](reviews/DESIGN_AUDIT.md) | 审计 | 对 `DESIGN_FACTORY.md` 的可执行性、数值与结构审查 |
| [视觉规范一致性审计](reviews/UI_AUDIT.md) | 审计 | 全路由页面的 AnyGui 视觉规范检查与修复记录 |
| [后期性能审计](reviews/PERFORMANCE_AUDIT.md) | 审计 | 900+ 实体场景下的响应式、tick 与联机性能测量 |

> `reviews/` 下的结论反映审查当时代码；后续改动请以当前代码与对应现行文档为准。

## history —— 历史改造记录

| 文档 | 状态 | 替代它的现行文档 |
| --- | --- | --- |
| [星系改造总方案](history/GALAXY_REDESIGN.md) | 历史背景 | [星图与航线设计](design/galaxy/GALAXY_MAP_DESIGN.md) |
| [星系改造前置决策](history/GALAXY_DECISIONS.md) | 历史 | [星图与航线设计](design/galaxy/GALAXY_MAP_DESIGN.md) · [周目系统设计](design/galaxy/GALAXY_CYCLES.md) |
| [阶段一：内容包化改造](history/CONTENT_PACK_PHASE1.md) | 历史（已实施） | [内容包与插件](modding/MODDING.md) |
| [阶段二：模组插件化改造](history/MOD_PLUGIN_PHASE2.md) | 历史（已完成） | [插件 SDK](modding/PLUGIN_SDK.md) · [插件阶段三](modding/MOD_PLUGIN_PHASE3.md) |
| [AnyGui 六区布局迁移](history/LAYOUT_MIGRATION_ANYGUI.md) | 历史（已实施） | [项目架构](guides/ARCHITECTURE.md) |

## 文档维护约定

1. **按目录归档**：新文档先判断归属（`guides` / `design` / `ops` / `modding` / `reviews` / `history`），放入对应子目录并在本索引登记；根目录只保留 `README.md`、`配方清单.md` 和必要的项目文件。
2. **标题层级**：每篇文档一个 `#` 标题，章节用 `##`，子章节用 `###`，不跳级。
3. **状态标注**：在文档开头或索引中注明 `现行` / `设计` / `历史` / `审计`；历史文档要写明替代它的现行文档。
4. **链接有效**：相对链接从当前文件所在目录计算；修改文件名或移动文档时同步更新引用。
5. **数据口径**：材料、配方、建筑、科技数量以 `src/content/packs/core/*.json` 为准；任务数量以 `src/config/factory/campaign.ts` 为准；脚本以 `package.json` 为准。
6. **过期处理**：旧计划、旧路线图和已下线玩法不再作为现行说明；保留时归入 `history/`，并注明状态。`reviews/` 只增不改，反映审查当时结论。
