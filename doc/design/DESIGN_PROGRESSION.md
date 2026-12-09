# Factory-Vue「进度系统」模块化落地规划

> 分支：`FactoryDev`（基于最新 `origin/main` `0c1be4a`）
> 核查日期：2026-12-08（后台控制台第一梯队合并后重新核对）
> 修订：2026-12-08 第二轮，补齐“任务/成就全量 CRUD、JSON 落盘、原版自动备份、可视化后台”
> 范围：战役任务、成就、排行榜（即 `ToolPanels` 的「进度」页），不含工厂仿真、科技树、波次战斗和市场规则本身
> 方法：按当前代码走查调用链、状态字段、定义来源和后台实现，再给出可落地的分阶段方案

> 基线说明：第一次核查时本地 `main` 停在 `503e1e6`，已 rebase 到 `origin/main 0c1be4a`。最新提交主要变化在后台控制台、文档目录和 UI 视觉体系；**进度系统核心文件（`account.ts`、`campaign.ts`、`achievements.ts`、`leaderboard.ts`、`protocol.ts`）未改动**。`REVIEW_ARCHITECTURE_2026-12-07.md` 与当前代码的任务口径一致：132 条战役任务（由 `pnpm smoke:progression-content` 输出）。

> 2026-12-09 更新：内置 132 条任务、12 个成就、7 个章节已迁到 `src/content/progression/` 原生 JSON；
> `src/config/factory/campaign.ts` / `achievements.ts` 只保留兼容导出。服务端直接以这些文件作为基线，
> 不再在首次启动时生成 `baseline/builtin-<hash>.json` 或 `published.json`；后台第一次发布时才写 `published.json`。

---

## 0. 结论先行

**适合拆分，但应拆成“领域模块 + 同步事实总线”，不是通用异步事件总线，也不是把工厂仿真改成事件溯源。**

| 决策 | 结论 | 主要依据 |
|---|---|---|
| 是否拆模块 | **是**，拆为独立的 `progression` 领域模块 | `account.ts` 直接 import 成就/战役/波次/前哨/市场；`actions.ts` 直接查 `QUEST_MAP`；`protocol.ts` 直接 import 排行榜；新增一个进度能力要改 6 个以上层次 |
| 总线形态 | **同步、强类型、进程内、每世界一个实例** | `tickFactoryAccountSteps` 已有 `prepare/commit` 生成器边界；服务端和单机共用普通对象；异步总线会破坏 tick 确定性和服务端权威 |
| 状态归属 | `FactoryAccount.progression` 命名空间，保留旧字段做双写镜像 | 现有存档是扁平字段，直接改结构会破坏老存档；双读双写可平滑迁移 |
| 定义管理 | 内置定义以 `src/content/progression/` 原生 JSON 为源；后台可编辑/新增，发布后热更新 | `campaign.ts`/`achievements.ts` 只做兼容导出；内容包 schema v1 还没有任务/成就段，所以进度内容使用独立目录，不混入 core 内容包 |
| 排行榜 | 服务端读模型 + 后台查询；协议层不再算分 | `core/protocol.ts` 的 `collectPlayerProfiles` 直接调用 `factoryScoreOf`，把序列化和业务规则绑在一起 |
| 后台接入 | 复用 `AdminDomainService`、现有鉴权/CSRF/审计和字符串式后台 UI | 后台与游戏同进程，已有唯一的领域读写门面和审计链，不需要另起服务 |
| 定义持久化 | 内置定义是仓库内的原生 JSON；运行时覆盖层是 published/draft/backups；原子写、版本化、可恢复 | 内置内容随代码分发，不再首次启动生成 baseline；后台覆盖层复用 `ConfigHistory` 的 `tmp + rename` + 60 版本模式，不引入数据库 |
| 后台编辑范围 | 任务全字段 CRUD；成就内容全字段 CRUD，12 个中 10 个规则可编辑，2 个复杂算法只读 | 不引入任意表达式/脚本引擎；需要新算法时走代码扩展并注册 predicate key |
| 明确不做 | 事件溯源、全局异步总线、任意表达式/脚本式成就、服务端私改规则而客户端继续用 TS 常量 | 与现有确定性 tick、内容包哈希、单机/联机共用存档的架构不匹配 |

**适配度评估：7/10。** 收益主要来自“进度域变化不再穿透仿真层”，风险主要来自存档字段迁移、定义版本管理和后台发布时的客户端/服务端一致性。分阶段做可以拿到大部分收益，且每阶段都能独立回退。后台全量 CRUD、JSON 落盘和自动备份会增加 Phase 4 的工作量，但不改变模块边界。

### 0.1 关键问题的直接回答

| 问题 | 结论 | 边界与说明 |
|---|---|---|
| 能否完整增删改任务？ | **能。** 132 条内置任务与后台新建任务进入同一 Catalog，支持新增、复制、修改全部内容字段、退役、恢复；`id` 永久不可改。 | “删除”默认是**退役**：玩家不再看到、不再判定、不再可领，历史 `claimed` 保留；物理清除（purge）仅允许后台新建且无任何存档引用的任务。 |
| 能否完整增删改成就？ | **内容层能。** 名称/描述/奖励/顺序/隐藏/启用/退役/恢复均可视化编辑；12 个成就中 10 个的判定可规则化编辑，`calculator`/`bankrupt` 的算法只读，但阈值参数可调。 | 不引入任意表达式或脚本引擎；需要全新判定算法时走代码扩展，后台只登记规则 key。这样既能“新增成就”，又不会把不可校验的逻辑塞进 JSON。 |
| 能否用 JSON 文件落盘？ | **能，且内置内容原生就是文件。** 任务/成就源在 `src/content/progression/`；运行时覆盖层 `published.json`、`draft.json`、`backups/` 都是完整快照，不存增量 diff。 | 玩家进度仍保存在世界存档；进度 JSON 只承载任务/成就定义、版本和备份元数据，不混入玩家状态。 |
| 原版任务/成就能否自动备份？ | **能。** 原版内容以 `src/content/progression/` 的 JSON 随仓库版本管理；每次发布、回滚、导入、恢复、purge 前自动写 `backups/`；备份保留最近 60 个。 | 不再在首次启动生成不可变 baseline 文件；要回到原版，直接使用仓库内的原生内容。历史版本由 git 与 `backups/` 共同保留。 |
| 后台能否可视化增删改？ | **能。** 表格 + 编辑器抽屉/模态框 + 目标/奖励构建器 + 删除确认 + 备份恢复页；日常操作不需要手写 JSON。 | JSON 导入/导出只作为批量导入、排障和跨环境迁移的补充入口；沿用现有字符串式后台 UI，不引入 React/Vue 管理端。 |
| 任务锚点会不会被后台变更重置？ | **不会。** 玩家状态持久化 `anchorId + anchorChapter + anchorOrder`；当前任务删除时按保存顺序找后继，前置插入标记 `skipped`，重写只清当前 ready。 | 当前任务之后的任务全部 `locked`，不能提前 ready/领取；内置定义变更只在维护窗口发布并强制更新客户端，不做旧客户端在线兼容。 |

因此，本轮方案把“后台只读预览 + 少量新增”提升为“**内容层全量 CRUD + 文件落盘 + 自动备份 + 可视化编辑**”。代价是 Phase 4 需要拆成 4A–4D 四个可独立合并的小步，而不是一个 PR 全做完。

---

## 1. 现状核查

### 1.1 相关项目结构

| 层 | 关键目录/文件 | 进度相关职责 |
|---|---|---|
| 类型 | `src/types/factory.ts` | `CampaignGoal`、`CampaignQuest`、`CampaignReward`、`FactoryAccount` |
| 定义 | `src/content/progression/`（原生 JSON）、`src/config/factory/campaign.ts`/`achievements.ts`（兼容导出） | 132 条战役任务、12 个成就 |
| 规则 | `src/logic/factory/campaign.ts`、`achievements.ts`、`leaderboard.ts`、`cycle.ts` | 目标判定、奖励发放、成就判定、排行榜算分 |
| tick | `src/logic/factory/account.ts` | 每步推进工厂、统计、波次、前哨、市场、成就、战役 ready |
| 命令 | `src/core/commands.ts`、`src/logic/factory/actions.ts` | 领取任务奖励、发射火箭、重置周目 |
| 协议 | `src/core/protocol.ts` | 把玩家档案/工厂分数下发客户端 |
| 前端 | `src/stores/factoryStore.ts`、`src/components/factory/FactoryCampaign.vue`、`FactoryAchievements.vue`、`FactoryLeaderboard.vue`、`src/views/OverviewView.vue` | 任务/成就/排行榜面板与概览卡片 |
| 服务端 | `server/tickLoop.ts`、`server/room.ts`、`server/broadcastService.ts`、`src/core/engine.ts` | 服务端权威 tick 与补丁下发 |
| 后台 | `server/admin/adminServer.ts`、`adminDomain.ts`、`adminScript.ts`、`adminScriptPlus.ts`、`adminEvents.ts`、`adminUi.ts`、`adminProgressionUi.ts` | 总览/告警/联机设置/在线存档/账号/模组/审计，以及进度管理（任务/成就/排行榜/备份） |
| 测试 | `scripts/factory-campaign-smoke.ts`、`factory-achievements-smoke.ts`、`factory-progression-smoke.ts`、`progression-content-smoke.ts`、`progression-catalog-smoke.ts`、`progression-admin-smoke.ts`、`admin-console-smoke.ts`、`tests/` | 进度内容、判定、落盘与后台冒烟 |

### 1.2 「进度系统」的实际组成

| 子域 | 定义规模 | 规则位置 | 持久化状态 | UI | 现有覆盖 |
|---|---|---|---|---|---|
| 战役任务 | 7 章、132 条任务、14 种目标类型、11 类奖励字段 | `logic/factory/campaign.ts`（289 行） | `campaignClaimed`、`campaignReady` | `FactoryCampaign.vue`（296 行）、`OverviewView.vue` 内嵌当前任务卡 | `smoke:factory-campaign` |
| 成就 | 12 个成就 | `logic/factory/achievements.ts`（118 行）+ 固定的 `evaluateAchievements` | `achievements`、`achStats` | `FactoryAchievements.vue`（64 行）+ `useGameRuntime` toast | `smoke:factory-achievements` |
| 排行榜 | 4 个维度：产能/发射/波次/前哨 | `logic/factory/leaderboard.ts`（45 行） | 不持久化，实时由 `productionWindow` 算 | `FactoryLeaderboard.vue`（109 行） | 无独立服务端查询测试 |
| 周目 | `cycle` / `launchCount` | `logic/factory/cycle.ts`、`actions.ts` | `FactoryAccount.cycle` | 状态栏/发射面板 | `smoke:factory-cycle` |

### 1.3 核心调用链

```text
UI: ToolPanels / OverviewView / FactoryCampaign / FactoryAchievements / FactoryLeaderboard
  │
  ├─ factoryStore getters: accountView / campaignContext / campaignReady / achievements
  │
  └─ dispatchCommand
        └─ src/core/commands.ts
              ├─ factory.campaign.claim  → actions.claimQuestRewardAccount
              ├─ factory.campaign.claimReady → 逐个 claimQuestRewardAccount
              └─ factory.launch          → actions.launchRocketAccount
                                            │
                                            └─ 重置工厂、清 campaignClaimed、cycle+1、launchCount+1

服务端 tickLoop
  └─ room.tickPlayer
        └─ core/engine.ts 的 tickPlayerPhase
              └─ tickFactoryAccountAsync
                    └─ tickFactoryAccountSteps  (prepare → tickFactory → commit)
                          ├─ productionWindow.add
                          ├─ statsHistory.record
                          ├─ trackAchievementsAccount       // 每步扫全部建筑槽位
                          ├─ stepBattle / settleWaveAccount // 写 achStats.zeroLoss
                          ├─ tickOutpostCapped / matchMarket
                          ├─ checkAchievementsAccount       // 每步判定 12 个固定成就
                          └─ syncCampaignReadyAccount       // 每 5 游戏秒锁存 ready

状态: FactoryAccount（普通对象，单机与服务端共用）
  │
  ├─ collectPlayerProfiles → factoryScoreOf → PlayerPublicProfile.factory
  └─ broadcast patch / snapshot → netStore → UI
```

### 1.4 运行细节与已发现的问题

**战役任务**

- `syncCampaignReadyAccount` 每 5 游戏秒遍历全部任务，把已达成的任务写入 `campaignReady`；奖励必须手动领取，领取后写入 `campaignClaimed`。
- `questStatus` 的章节内顺序依赖 `CAMPAIGN_QUESTS` 数组顺序，而不是显式 `order` 字段；后台插入/排序任务时不能只改章节号。
- **发现一个语义漏洞：** `launchRocketAccount` 在发射后执行 `account.campaignClaimed = []`，但没有清空 `account.campaignReady`。结果是上一周目已经 ready、尚未领取的任务，在新周目会立即保持 ready 并可再次领取。需要补测试并在模块化时统一“周目切换”的进度状态转换。
- `account.ts` 注释仍写“130 个任务”，实际 `config/factory/campaign.ts` 中有 132 条 `q(...)`，说明注释已经漂移。
- `config/factory/campaign.ts` 在模块加载时直接修改 `QUESTS` 的奖励（`CAMPAIGN_REWARD_SCALE = 2`）。这属于“定义在 import 时产生副作用”，不利于后台编辑和内容包序列化。

**成就**

- `trackAchievementsAccount` 每个 tick 步长扫描全部建筑和槽位，维护 `fullLoadSeconds`、欠压、拆解、锈群 HP 等累计值。
- `evaluateAchievements` 是固定 ID 的 `if` 链：`firstMine`、`fullLoad`、`zeroLoss`、`minimal`、`collector`、`powerOut`、`salvager`、`miner`、`cycler`、`rustSlayer`、`calculator`、`bankrupt`。**后台新增成就不能只加一条定义，必须同时扩展判定代码。**
- `calculator` 是唯一做了 30 秒墙钟节流的判定；其他成就在每个 tick 步长重复判定。
- 成就奖励即时发放且周目不重置；但 `normalizeFactoryAccount` 只要发现 `achStats.salvagedWreck` 不是数字，就会把整个 `achStats` 重置为全新对象。这是未来的迁移隐患：新增字段或单个字段异常会丢掉全部累计进度。

**排行榜**

- `factoryScoreOf` 用 `productionWindowOf(account)` 的最近 60 秒窗口按基础价折算产能，结果缓存在 `WeakMap` 里 5 秒。
- `core/protocol.ts` 的 `collectPlayerProfiles` 直接调用 `factoryScoreOf`，因此协议序列化层依赖工厂排行榜规则和诊断模块。
- `FactoryLeaderboard.vue` 文案写“每小时刷新”，但组件没有定时器；实际跟随每次 patch 重算。服务端没有排行榜查询接口，客户端把 `netStore.players` 里同周目的档案合并排序。
- `src/logic/cycleRankingLogic.ts` 仍按 `Player.points` 排名，但运行时代码从不更新 `points`（服务端创建玩家与重置存档时都置 0，只有测试会写值）。该文件目前只被 `scripts/galaxy-smoke.ts` 引用，属于历史遗留，不应作为新排行榜的基础。

**后台**

- `AdminDomainService` 是后台读写世界/账号的唯一门面，已有 `listPlayers()`、`getPlayer()`、`listSaveSummaries()` 等只读能力。
- `/api/saves` 的摘要只暴露 `cycle`、`points` 等字段；`points` 运行时为 0，不能代表进度。
- 没有任务/成就定义的 CRUD，没有排行榜查询，也没有玩家进度详情接口。

### 1.5 耦合点清单

| # | 位置 | 现状 | 后果 | 严重度 |
|---|---|---|---|---|
| 1 | `logic/factory/account.ts` | 直接 import `campaign`、`achievements`、`waves`、`outposts`、`market`，tick 内固定调用顺序 | 改任务/成就判定要动仿真账户 tick；模块边界不存在 | 高 |
| 2 | `logic/factory/campaign.ts` | import `engine` 的 `instanceCount/totalLevel/grantBuilding/upgradeBuildingFree`，并 import 5 张配置表 | 规则层同时依赖仿真实现和内容数据，难以单测/复用 | 高 |
| 3 | `logic/factory/campaign.ts` | `isChapterUnlocked`/`questStatus` 直接读全局 `CAMPAIGN_QUESTS` | 无法注入后台 Catalog；任务集合变化会隐式改变所有判定 | 高 |
| 4 | `logic/factory/actions.ts` | `claimQuestRewardAccount` 直接查 `QUEST_MAP`、调 `applyReward`；`launchRocketAccount` 直接写 `achStats.minimalLaunch` | 命令层与进度定义/成就统计耦合；周目重置散落在动作里 | 高 |
| 5 | `core/protocol.ts` | `collectPlayerProfiles` import `factoryScoreOf` | 协议层承担业务算分；排行榜规则改动会影响网络协议 | 中高 |
| 6 | `FactoryCampaign.vue`、`OverviewView.vue` | 直接 import `CAMPAIGN_QUESTS/CHAPTERS`、`questStatus`、`goalProgress`，并各自遍历当前任务 | 同一套任务状态在两处重复推导，容易出现口径不一致 | 中 |
| 7 | `FactoryAchievements.vue`、`useGameRuntime.ts` | 直接 import `ACHIEVEMENT_MAP`，靠数组长度变化弹 toast | UI 依赖“数组末尾新增”的隐式协议；后台新增/重排成就会出现错位提示 | 中 |
| 8 | `config/factory/campaign.ts` | 模块加载时原地放大奖励 | 定义不可序列化/不可重复加载；后台导出的 JSON 与运行时不一致 | 中 |
| 9 | `logic/factory/account.ts` | `achStats` 整体重置式归一化 | 新增统计字段或单字段损坏会丢历史进度 | 中高 |
| 10 | `scripts/check-doc-counts.mjs` | 硬编码读取 `src/config/factory/campaign.ts` 并数 `q(` | 一旦把定义迁到 `config/progression/`，`pnpm check:docs` 会误报 | 低 |
| 11 | `logic/cycleRankingLogic.ts` | 基于永远为 0 的 `Player.points` | 误导后续排行榜实现；与 `factoryScoreOf` 形成两套口径 | 低 |
| 12 | `admin` | 没有进度领域服务/路由/视图 | 后台无法制作任务、新增成就、查询排行榜 | 高 |
| 13 | `server/admin/adminServer.ts` | 已有 1591 行、单文件路由 switch；同目录已拆出 `adminScriptPlus.ts`、`adminEvents.ts` 等扩展 | 若把进度路由直接塞进 `adminServer.ts`，会继续放大超大文件 | 中高 |

### 1.6 已有的有利条件

这些条件决定了不需要“推倒重来”：

- **命令层已经是唯一写入口。** 任务领取、发射都走 `core/commands.ts`，没有 UI 直接改存档。
- **tick 生成器已有 `prepare/commit` 边界。** `tickFactoryAccountSteps` 的 `commit` 阶段天然适合作为“事实发布点”，不必把 `tickFactory` 改成事件驱动。
- **`FactoryAccount` 是普通对象。** 单机离线补算、服务端 tick、测试共用同一套逻辑；同步总线不会引入 Vue/Worker 依赖。
- **内容包已有稳定哈希、补丁、allowlist 和回滚链路。** 后台定义可以复用这套分发思路，不需要新造资源系统。
- **后台已经有可复用的扩展骨架。** `adminScriptPlus.ts` 已在同一个 IIFE 内拼接扩展脚本，`adminEvents.ts` 已有 SSE 事件总线，`adminAlerts.ts`/`adminConfigHistory.ts` 已示范“规则/版本落盘 + 后台回滚”的模式；进度后台可以沿用，不必新起管理端。
- **后台已有 `AdminDomainService`、审计、CSRF、会话和同进程访问世界的条件。** 新能力可以沿用，不需要另起后台服务。
- **已有 `smoke:factory-campaign`、`smoke:factory-achievements`、`smoke:factory-cycle`、`smoke:factory-progression`。** 模块化可以用现有冒烟做行为对照。
- **`EngineContext.emit` 已存在。** 它适合做“引擎 → UI/服务端”的对外事件；领域总线可以专注“模块之间”的事实传递，二者职责分开。

---

## 2. 是否适合“模块 + 总线”

### 2.1 三种方案对比

| 方案 | 做法 | 收益 | 风险 | 结论 |
|---|---|---|---|---|
| A. 只抽文件 | 把 `campaign.ts`/`achievements.ts` 移到新目录，调用关系不变 | 目录清爽，改动小 | `account.ts` 仍直接调用，新增能力仍穿透多层；没有解决核心问题 | 不单独采用 |
| B. 模块 + 同步事实总线 | 进度域拥有规则/状态/服务；工厂 tick 只发事实；命令层调用进度服务 | 变更隔离、可单测、后台可插拔、排行榜可独立演进 | 需要迁移状态和调用顺序，短期改动量中等 | **推荐** |
| C. 事件溯源 / 通用异步总线 / 插件化模块 | 所有状态由事件重建，或通过全局消息总线解耦 | 理论上最松耦合 | 与确定性 tick、存档体积、服务端权威、插件沙箱冲突；排障成本高 | 不采用 |

### 2.2 为什么总线适合，但必须是同步的

- **确定性。** `tickFactoryAccountSteps` 的每一步必须在同一调用栈内完成；异步事件会让“这一 tick 的成就判定”可能发生在下一 tick，服务端和单机结果不一致。
- **服务端权威。** 联机模式下客户端只做展示，服务端是唯一判定者。异步总线会引入“客户端先弹成就、服务端后拒绝”的竞态。
- **持久化简单。** 进度状态仍然存在 `FactoryAccount` 里，事件只是“本步发生了什么”的投影；读档不需要重放几万条事件。
- **性能可控。** 每一步只发一条聚合事实，不按槽位/材料发事件；132 条任务、12 个成就的判定仍然在 O(任务数) 级别。
- **现有代码兼容。** `GameContext` 已经承载内容/插件，增加一个可选的 `progression` 运行时即可；不需要新框架、DI 容器或消息中间件。

### 2.3 总线的硬约束

1. **同步、进程内、每世界一个实例。** 单机一个 `GameContext`，服务端每个房间一个；不要做模块级全局单例。
2. **只传事实，不传命令。** 写操作仍然走 `commands.ts`；总线消费者不能反向修改工厂。
3. **强类型联合，不用字符串 topic + 通配符。** `ProgressionFact` 是判别联合，`on(type, handler)` 精确订阅；禁止 `on('*')`。
4. **每个 tick 步长最多一条 `factory.step`。** 不按槽位、不按材料、不按每个任务发事件。
5. **handler 不抛穿 tick。** 单个订阅者异常只记录并标记该模块降级，不影响工厂推进。
6. **事件不是真相。** 状态以 `FactoryAccount.progression` 为准；事件只用于即时通知、审计和缓存失效，不用于重建状态。

### 2.4 明确不建议的做法

- 不要把 Pinia/Vue 响应式当总线：UI store 只是读模型，不能承担领域事件。
- 不要让 `core/protocol.ts` 继续调用 `factoryScoreOf`：协议层只做序列化，算分由排行榜服务注入。
- 不要让后台直接改 `campaignReady`/`achievements` 的 JSON 来“发奖励”：所有玩家状态变更必须走领域服务，才能保证幂等和审计。
- 不要给后台开放任意 JS/表达式成就：只开放有限的 `counter`/`flag`/`stat` 规则；复杂成就仍由代码实现。
- 不要把内置定义和后台新增定义走两套不一致的判定：必须合并成一个 `ProgressionCatalog`，再注入所有规则函数。

---

## 3. 模块边界与目录设计

### 3.1 范围边界

| 属于进度模块 | 不属于进度模块 |
|---|---|
| 战役任务定义、章节/顺序、目标进度、ready/claimed、奖励领取 | 工厂生产、建筑放置、科技树研究、波次战斗数值 |
| 成就定义、累计统计、解锁、奖励、永久记录 | 市场撮合、前哨运输、舰船建造规则 |
| 排行榜分数投影、周目分组、后台查询/分页 | 网络补丁、鉴权、存档文件格式本身 |
| 进度 Catalog 的校验、版本、发布、回滚 | 内容包物品/配方/建筑/科技的定义与加载 |
| 玩家进度状态 schema、迁移、归档 | 周目重置的工厂重建（由 `resetFactory` 负责，进度模块只消费 `launch` 事实） |
| 进度后台页面/接口/审计 | 后台账号、模组、联机配置管理 |

**关键边界：进度模块可以依赖工厂领域的“只读查询端口”和“奖励发放端口”，但工厂仿真/账户 tick 不得 import 进度模块的规则或定义。** 依赖方向必须是单向的。

### 3.2 依赖方向

```text
UI (components / stores)
  │  只读 selectors；命令仍走 dispatchCommand
  ▼
ProgressionFacade (selectors + command handlers)
  │
  ▼
ProgressionService (应用服务，拥有用例编排)
  ├─ ProgressionRules      纯函数：目标判定、成就规则、排行榜投影
  ├─ ProgressionState      持久化状态 + 迁移/归一化
  ├─ ProgressionCatalog    内置定义 + 后台定义，版本/校验
  ├─ RewardPort            → logic/progression/adapters/factoryReward
  └─ LeaderboardPort       → server/progression/leaderboardService

工厂 tick (account/engine)
  └─ 只通过 FactBus 发事实，不 import ProgressionRules

后台 (adminServer / AdminDomainService)
  └─ ProgressionAdminService → CatalogStore / LeaderboardService / 玩家进度只读
```

依赖规则（可用脚本检查）：

- `src/logic/progression/rules/**` 只能 import `types`、`config/progression`、同目录纯函数；不得 import `stores`、`components`、`server`、`core/protocol`、`logic/factory/engine`。需要建筑数量/等级/库存/科技/舰船等查询时，通过 `ProgressionQuery` 端口注入；`calculator`/`bankrupt` 的配方诊断也通过 `AchievementDiagnosticsPort` 注入，rules 不直接 import `diagnostics`。
- `src/core/protocol.ts` 不得 import `logic/progression/rules/leaderboard`。
- `src/logic/factory/account.ts` 在 Phase 2 后不得 import `campaign`、`achievements`、`leaderboard`。
- `server/admin/**` 只能通过 `AdminDomainService`/`ProgressionAdminService` 读写，不直接操作 `ServerState.players`。

### 3.3 推荐目录

不新增 `src/modules` 顶层，沿用项目现有的 `core / logic / config / stores / components / server` 分层；“模块”是一组同域文件和明确端口，不是一个新运行时容器。

```text
src/core/events/
  typedBus.ts                  # 通用同步强类型总线（约 50 行，无依赖）
  progressionFacts.ts          # ProgressionFact / Notice 类型

src/logic/progression/
  contracts.ts                 # Catalog、State、Query、Reward、Leaderboard 类型
  catalog.ts                   # 内置 + 后台定义合并、revision 计算、校验入口
  state.ts                     # 创建/归一化/迁移/旧字段镜像
  service.ts                   # tick 订阅、claim、launch、achievement 编排
  selectors.ts                 # 给 UI 的视图模型（当前任务、章节、成就列表、排名）
  ports.ts                     # RewardPort / FactoryQueryPort / LeaderboardPort
  rules/
    campaign.ts                # 从 logic/factory/campaign.ts 迁入的纯判定
    achievements.ts            # 从 logic/factory/achievements.ts 迁入的规则
    leaderboard.ts             # 从 logic/factory/leaderboard.ts 迁入的分数投影
  adapters/
    factoryQuery.ts            # PlanetFactory/FactoryAccount → ProgressionQuery
    factoryReward.ts           # ProgressionReward → 现有 engine/applyReward
    factoryFacts.ts            # tick 结果 → ProgressionFact

src/config/progression/
  builtinCampaign.ts           # 内置 132 条任务（从 config/factory/campaign.ts 迁入）
  builtinAchievements.ts       # 内置 12 个成就
  index.ts                     # 内置 Catalog 组装；保留旧路径 re-export

src/stores/progressionStore.ts # Pinia 读模型（非权威）
src/components/factory/progress/
  ProgressionPanel.vue         # 可选：统一「进度」面板（游戏内三 tab，不含后台备份页）
  FactoryCampaign.vue          # 从 components/factory 迁入或 re-export
  FactoryAchievements.vue
  FactoryLeaderboard.vue

server/progression/
  catalogStore.ts              # 内存 Catalog、CRUD、单写队列、version 乐观锁
  catalogPersistence.ts        # published/draft/backups/baseline 原子写、revision、保留策略
  catalogValidation.ts         # schema/引用/规则/奖励校验与 diff
  catalogLoader.ts             # 启动加载、损坏隔离、回退、注入 GameContext
  leaderboardService.ts        # 服务端读模型/缓存/分页
  adminService.ts              # 后台用例：CRUD/validate/publish/rollback/restore/query

server/admin/
  adminProgressionUi.ts        # 后台进度页 HTML/脚本片段（四 tab 的列表/编辑器/备份页）
  adminProgressionRoutes.ts    # 独立路由挂载：/api/progression、/api/leaderboard

tests/progression/
  campaignAnchor.test.ts         # 锚点、顺序锁、readyHash、周目重置
  progressionBus.test.ts         # 同步事实总线与订阅者隔离
  # 校验/持久化/备份/排行榜/后台接口由 scripts/progression-*-smoke.ts 端到端覆盖

scripts/
  progression-catalog-smoke.ts   # 落盘/发布/回滚/备份保留/损坏恢复
  progression-boundary-smoke.ts  # 规则层、协议层、服务端边界
  progression-admin-smoke.ts     # 后台 API 鉴权/CRUD/发布/回滚/审计/排行榜

scripts/
  progression-boundary-smoke.ts   # 校验禁止 import
  progression-catalog-smoke.ts    # JSON round-trip/基线/损坏回退/备份保留
  progression-admin-smoke.ts      # 后台 CRUD/发布/回滚/恢复/查询
```

### 3.4 兼容 shim

迁移期保留旧路径，避免一次性改几十个 import：

```ts
// src/logic/factory/campaign.ts
export * from '@/logic/progression/rules/campaign'
export * from '@/logic/progression/adapters/factoryReward' // 如旧调用点需要 applyReward
```

```ts
// src/config/factory/campaign.ts
export * from '@/config/progression/builtinCampaign'
```

```ts
// src/config/factory/achievements.ts
export * from '@/config/progression/builtinAchievements'
```

同时更新 `scripts/check-doc-counts.mjs` 的读取路径；否则 `pnpm check:docs` 会数不到 `q(` 而失败。兼容 shim 保留 1–2 个发布周期，Phase 5 再删除。

---

## 4. 核心数据模型

### 4.1 Catalog：定义与版本

```ts
export interface ProgressionCatalog {
  schemaVersion: 1
  /** stableStringify(catalog content) 的 SHA-256；用于客户端/服务端一致性校验 */
  revision: string
  /** 发布版本，单调递增；用于后台展示、比较和回滚 */
  version: number
  /** 内置奖励放大系数；仅作来源标记，quest.reward 存最终生效值 */
  rewardScale: number
  chapters: CampaignChapterDef[]
  quests: CampaignQuestDef[]
  achievements: AchievementDefV2[]
  /** 退役/清除墓碑；禁止复用 id，避免与旧存档的 claimed/unlocked 冲突 */
  retired: {
    quests: Record<string, RetiredEntry>
    achievements: Record<string, RetiredEntry>
  }
}

export interface RetiredEntry {
  retiredAt: string
  retiredBy: string
  reason?: string
  /** retire：仍可从后台恢复；purge：物理清除，只能从备份恢复 */
  mode: 'retire' | 'purge'
  /** 退役时是否已有玩家领取/解锁；purge 必须为 false */
  hadPlayerRefs: boolean
}

export interface CampaignChapterDef {
  number: number
  name: string
  order: number
  enabled: boolean
}

export interface CampaignQuestDef {
  /** 永久稳定；发布后不可改、不可复用 */
  id: string
  chapter: number
  /** 章节内顺序；当前 132 条由数组索引生成，后台新增时必须显式写入 */
  order: number
  name: string
  desc?: string
  main: CampaignGoal
  sub: CampaignGoal[]
  reward: CampaignReward
  enabled: boolean
  /** 'builtin' | 'admin'，仅用于后台展示和过滤，不参与判定 */
  source: 'builtin' | 'admin'
  /** 每次内容变更 +1；后台用来做乐观锁和 diff */
  version: number
  createdAt: string
  updatedAt: string
  /** 内置任务首次导入时的定义哈希；后台编辑后仍保留，用于基线对比 */
  builtinHash?: string
  tags?: string[]
}
```

落盘文件是“文件头 + 完整快照”，不是增量补丁：

```ts
export interface CatalogFile {
  schemaVersion: 1
  kind: 'published' | 'draft' | 'backup' | 'baseline'
  /** 文件头 revision 必须与 catalog 内容重算结果一致；加载时校验 */
  revision: string
  version: number
  createdAt: string
  updatedAt: string
  actor?: string
  note?: string
  /** 备份专属元数据 */
  reason?: 'publish' | 'rollback' | 'import' | 'restore' | 'purge' | 'pre-restore' | 'bootstrap'
  fromVersion?: number
  backupId?: string
  size?: number
  /** 完整 Catalog 内容；revision/version 在文件头，加载时补回运行时对象 */
  catalog: Omit<ProgressionCatalog, 'revision' | 'version'>
}
```

约定：

- **`id` 是主键，不是展示名。** 后台改名可以，改 id 必须走“新建 + 旧 id 退役”，不能就地改；后台新建 id 统一用 `admin-` 前缀，避免和内置的 `1-1` 这类数字 id 冲突。
- **`order` 必填。** 当前 `questStatus` 依赖数组顺序；引入 Catalog 后统一按 `chapter` 再按 `order` 排序，避免后台插入导致顺序漂移。内置 132 条在首次导出时把数组索引固化成 `order`，之后不再依赖数组顺序。
- **章节与任务分离。** `chapters` 只存章节元数据，任务通过 `chapter` 字段归属；UI 适配层再组装成现有 `CampaignChapter.quests` 结构。
- **内置定义不做运行时原地修改。** 移除 `config/factory/campaign.ts` 末尾的 `for (const quest of QUESTS)` 放大循环，改为 `buildBuiltinCatalog()` 深拷贝后生成新对象；Catalog 存最终生效奖励，`rewardScale` 只记录来源，避免 JSON 反复导入时二次放大。
- **后台定义带 `source: 'admin'`**，便于审计和“只显示内置/只显示后台”的过滤；判定逻辑不区分来源。
- **`retired` 是墓碑，不是数组。** 记录退役时间、操作者、原因、方式和是否有玩家引用；`retire` 可恢复，`purge` 只能从备份恢复。

### 4.2 State：玩家进度状态

```ts
export interface ProgressionState {
  schemaVersion: 2
  /** 上次判定使用的 Catalog 版本；版本变化时触发 re-evaluate */
  catalogRevision: string
  campaign: {
    /** 永久领取记录；跨周目会清空，但保留 retired id 识别能力 */
    claimed: string[]
    /** 已锁存的完成态；同一时刻只允许当前锚点一条 */
    ready: string[]
    /** quest id -> 锁存 ready 时的定义哈希；定义改了但未领取时要重新判定 */
    readyHash: Record<string, string>
    /** ready 锁存时间，便于后台排查“为什么一直可领” */
    readyAt: Record<string, number>
    /** 当前任务锚点：稳定 id 与保存时的章节/章节内顺序 */
    anchorId?: string
    anchorChapter?: number
    anchorOrder?: number
    /** 已越过但未领取的任务；当前任务被删除/重写或前置插入时写入，永不回退到它 */
    skipped: string[]
    lastCheckAt: number
  }
  achievements: {
    /** 永久解锁记录，周目不重置 */
    unlocked: string[]
    unlockedAt: Record<string, number>
    stats: AchievementStats
    /** 后台数据驱动成就的计数器/开关 */
    counters: Record<string, number>
    flags: Record<string, boolean>
  }
  /** 只增不减；用于 UI 增量提示和后台审计关联 */
  revision: number
}
```

`FactoryAccount` 迁移策略：

```ts
export interface FactoryAccount {
  // ...现有字段保持不变
  /** 新权威状态；旧存档没有该字段 */
  progression?: ProgressionState

  // 兼容镜像，Phase 2–4 双写；Phase 5 删除
  campaignClaimed: string[]
  campaignReady: string[]
  achievements: string[]
  achStats: AchievementStats
}
```

归一化顺序：

1. `normalizeFactoryAccount` 先补工厂/市场/波次等旧字段。
2. `normalizeProgression(account)`：
   - 若 `progression` 不存在：从 `campaignClaimed`、`campaignReady`、`achievements`、`achStats` 构造；
   - 若存在：逐字段补默认值，**不整体重置 `achStats`**；
   - `ready = ready.filter(id => !claimed.includes(id))`，清理历史重复；
   - `readyHash` 缺失时按当前 Catalog 补齐；若某任务的当前定义哈希与 `readyHash[id]` 不一致，把该 id 从 `ready` 移除（**不碰 `claimed`**），让下一次 tick 按新目标重新判定；
   - 已退役/已 purge 的任务从 `ready` 移除；`claimed` 中的 id 保留，仅用于历史展示和防重复发奖；
   - 未知 id 保留在数组中（可能是后台已退役/回滚的定义），不删除；
   - 写入 `schemaVersion`、`catalogRevision`。
3. 双写镜像：`campaignClaimed = progression.campaign.claimed`、`campaignReady = progression.campaign.ready`、`achievements = progression.achievements.unlocked`、`achStats = progression.achievements.stats`。
4. 读取一律走 `progressionOf(account)`；旧字段只用于旧客户端兼容和回滚。

**不要做的事：** 不要在 `normalizeFactoryAccount` 里因为一个字段缺失就 `account.achStats = createAchievementStats()`。改为逐字段 `typeof` 检查 + 默认值合并；这是现有代码里最现实的数据丢失风险。

### 4.2.1 战役任务锚点与顺序锁（本轮新增的硬约束）

**结论：** 任务序列必须是“全局单线、当前任务唯一”。不能再用“数组里第一个未领取”隐式推导当前任务，也不能让 `syncCampaignReady` 扫描全部任务。玩家状态里必须持久化 `anchorId + anchorChapter + anchorOrder`，它是唯一权威的“我在哪”标记。

**状态不变量：**

1. **唯一当前任务。** 任意时刻最多一个任务处于 `active` 或 `ready`；`anchorId` 指向它。其他未领取任务只能是 `locked` 或 `skipped`。
2. **后续任务锁定。** 所有 `(chapter, order)` 大于锚点的任务一律 `locked`，即使目标条件已满足也不能 `ready`、不能领取。只有当前任务领取后，锚点才推进到下一个未领取任务。
3. **领取即推进。** `claim` 只接受 `anchorId` 且状态为 `ready` 的任务；领取成功后把该 id 写入 `claimed`、从 `ready` 移除、清 `readyHash`，再按顺序找下一个未领取任务作为新锚点。
4. **锚点不因定义集合变化而回退。** 新增任务、删除任务、重排章节都只影响锚点之后的序列；绝不能把玩家重置回 `1-1`。
5. **已越过的任务不补做。** 锚点之前新增的任务标记为 `skipped`，显示“已跳过”，不参与判定、不发奖、不回退。是否允许玩家补做属于产品选择；v1 明确不补做，避免“新任务插队”改变当前进度。`skipped` 计入 UI 的“已处理”数量，但**不计入 `claimed`**，也不发奖励。

**锚点解析规则（`normalizeCampaignAnchor` 的唯一入口）：**

| 情况 | 处理 |
|---|---|
| 存档无锚点（老存档） | 按 `claimed` 从全局顺序找第一个未领取任务作为锚点；若 `campaignReady` 里有未来任务，只保留“恰好等于该锚点”的一条，其余清掉 |
| 锚点任务仍存在且未领取 | 保留同一 `anchorId`，用当前 Catalog 刷新 `anchorChapter/anchorOrder`；把锚点之前所有未领取任务写入 `skipped` |
| 当前任务被删除/退役 | 用保存的 `(anchorChapter, anchorOrder)` 找“顺序在其之后、第一个未领取且未退役”的任务；旧 id 写入 `skipped`；找不到则 `anchor=null`，表示没有可进行任务，不回退 |
| 当前任务之前新增任务 | 新任务顺序小于锚点，写入 `skipped`；锚点不变 |
| 当前任务之后新增任务 | 新任务成为锚点领取后的后继，不能立即 ready |
| 当前任务被重写（同 id） | 锚点不变；`readyHash` 与当前定义不一致时只清该任务的 `ready`，`claimed` 不动，下一次 tick 按新目标重新判定 |
| 当前任务被移动到更早章节/顺序 | 仍保留当前锚点，不自动回退；后台 diff 必须提示“该任务已位于玩家锚点之前，将按 skipped 处理” |
| 全部任务已领取/跳过 | `anchor=null`；UI 显示“暂无可进行任务”，不回到第一个 |
| 周目切换 | 清 `claimed`、`ready`、`readyHash`、`anchor*`、`skipped`，重新从新周目第一个未领取任务开始；不得保留旧周目 ready |

**判定顺序（`questStatus`）：**

1. 已 `claimed` → `claimed`。
2. 不在当前锚点：顺序在锚点之前 → `skipped`；顺序在锚点之后 → `locked`。**这一步必须先于“目标是否达成”判断**，否则未来任务仍会被算成 `ready`。
3. 等于当前锚点：`ready`（已锁存或目标已达成）否则 `active`。
4. 无锚点：所有未领取任务 → `skipped`/`locked`，不返回 `active`。

**`ready` 锁存规则：**

- `syncCampaignReadyAccount` 只评估当前锚点，不再遍历全部 `CAMPAIGN_QUESTS`。
- 锁存时写入 `readyHash[anchorId] = campaignQuestHash(anchor)`；定义变化时只清当前锚点的 ready。
- 归一化时 `ready` 只保留 `anchorId` 一条；任何未来任务的历史 ready 一律清掉，等它成为锚点后重新判定。
- `readyAt` 同理只保留当前锚点。

**与后台维护窗口的关系：** 内置任务/成就的修改、退役、重排只在服务器维护窗口发布；维护完成后提升 `PROTOCOL_VERSION` 并强制旧客户端更新。因此锚点逻辑不需要为“旧客户端还在用旧定义”做在线兼容分支，只需要保证**服务端 Catalog 的锚点解析是确定的**，并且客户端更新后拿到同一份 Catalog。后台新增任务仍按同一套锚点规则处理，不另开“旧客户端兼容”路径。

进度规则不直接拿 `PlanetFactory`，而是拿一个只读查询端口；这样规则可以脱离引擎单测，后台预览也能复用同一套判定。

```ts
export interface ProgressionQuery {
  buildingCount(type: BuildingId): number
  buildingTotalLevel(type: BuildingId): number
  buildingTotal(): number
  materialAmount(id: MaterialId): number
  payloadCount(id: PayloadId): number
  shipCount(name: string): number
  hasTech(id: TechId): boolean
  waveClears(wave: number): number
  outpostCount(): number
  routeCapacity(): number
  cycle(): number
  launchCount(): number
  powerMachineCount(target: 'steamEngine' | 'steamTurbine'): number
  productionRate(id: MaterialId): number
  totalMaterials(): number
  allProductionSlotsRunning(): boolean
}
```

`adapters/factoryQuery.ts` 负责把 `FactoryAccount`/`PlanetFactory` 包装成该端口；`isGoalMet`/`goalProgress`/`questStatus` 只依赖端口，不再 import `engine` 或全局配置表。

### 4.3 成就规则模型

内置 12 个成就中，10 个可以映射到通用规则，2 个保留代码算法但阈值参数可调。成就定义仍统一进入 Catalog；后台可以改内容字段，规则编辑器按 `rule.kind` 渲染，不要求管理员写 JSON。

```ts
export interface AchievementDefV2 {
  id: string
  name: string
  desc: string
  reward: CampaignReward
  rule: AchievementRule
  enabled: boolean
  /** 列表顺序；后台可拖拽 */
  order: number
  /** 隐藏成就：不在列表展示，但仍可判定 */
  hidden?: boolean
  source: 'builtin' | 'admin'
  version: number
  createdAt: string
  updatedAt: string
  /** 内置成就首次导入时的定义哈希，用于基线对比 */
  builtinHash?: string
}

export type AchievementRule =
  // 累计统计阈值：覆盖 AchievementStats 里已有的布尔/数字字段
  | { kind: 'stat'; key: keyof AchievementStats; op: 'gte' | 'eq'; value: number | boolean }
  // 通用计数器：由 FactBus 维护，后台只能选注册过的 key
  | { kind: 'counter'; key: CounterKey; gte: number }
  // 通用布尔开关
  | { kind: 'flag'; key: string; value: true }
  // 集合/持有类
  | { kind: 'collection'; what: 'allMaterials'; min?: number }
  // 注册过的特殊谓词：后台只能选 key 和阈值
  | { kind: 'predicate'; key: 'outpostsActive'; gte: number }
  // 代码实现、参数可调的复杂判定；算法只读
  | { kind: 'builtin'; evaluator: 'calculator'; params: { ratio: number } }
  | { kind: 'builtin'; evaluator: 'bankrupt'; params: { minTotal: number; windowSeconds: number } }
```

现有 12 个成就的映射（也是后台“规则只读/可编辑”的判定依据）：

| 成就 id | 建议规则 | 后台能力 |
|---|---|---|
| `firstMine` | `stat { key:'builtMine', op:'eq', value:true }` | 规则/阈值/奖励/开关可编辑 |
| `fullLoad` | `stat { key:'fullLoadSeconds', op:'gte', value:600 }` | 规则/阈值/奖励/开关可编辑 |
| `zeroLoss` | `stat { key:'zeroLoss', op:'eq', value:true }` | 规则/阈值/奖励/开关可编辑 |
| `minimal` | `stat { key:'minimalLaunch', op:'eq', value:true }` | 规则/阈值/奖励/开关可编辑 |
| `collector` | `collection { what:'allMaterials', min:1 }` | 规则/阈值/奖励/开关可编辑 |
| `powerOut` | `stat { key:'powerOut', op:'eq', value:true }` | 规则/阈值/奖励/开关可编辑 |
| `salvager` | `stat { key:'salvagedWreck', op:'gte', value:1000 }` | 规则/阈值/奖励/开关可编辑 |
| `miner` | `predicate { key:'outpostsActive', gte:5 }` | 阈值/奖励/开关可编辑；谓词 key 只读 |
| `cycler` | `counter { key:'launch.count', gte:12 }` | 阈值/奖励/开关可编辑；计数器 key 可选注册项 |
| `rustSlayer` | `stat { key:'rustHpKilled', op:'gte', value:1_000_000 }` | 规则/阈值/奖励/开关可编辑 |
| `calculator` | `builtin { evaluator:'calculator', params:{ ratio:0.99 } }` | 名称/描述/奖励/开关可编辑；`ratio` 可在 0.9–1.0 内调整；算法只读 |
| `bankrupt` | `builtin { evaluator:'bankrupt', params:{ minTotal:100000, windowSeconds:3600 } }` | 名称/描述/奖励/开关可编辑；金额/时间窗可调；算法只读 |

后台开放 `stat`、`counter`、`flag`、`collection`、`predicate` 五种；`builtin` 只允许编辑已有 `calculator`/`bankrupt` 的参数，**不允许后台新增一个新的 builtin evaluator**。需要全新判定算法时，走代码扩展并在 `predicate` 注册表登记 key，后台只负责选 key 和阈值。`outpostsActive` 必须复用现有 `miner` 的语义（前哨 ≥5 且每个 `mineSlots > 0`），不能另写一套近似判定。这样既能让成就新增/修改真正可用，又不会把任意判定逻辑塞进 JSON。

通用计数器由 `ProgressionService` 在事实回调里维护，首批只注册这些稳定 key：

```ts
type CounterKey =
  | `wave.clear.${number}`
  | `launch.count`
  | `outpost.max`
  | `building.built.${BuildingId}`
  | `research.completed.${TechId}`
  | `market.trade.count`
  | `cycle.max`
```

不要在后台开放“任意表达式”或“任意公式”，否则校验、性能和作弊面都会失控。修改成就的生效规则也要固定：

- 已 `unlocked` 的成就永久保留，改规则/奖励不回收、不二次发奖；
- 未解锁的玩家按新规则判定；
- 退役成就只移出判定和列表，已解锁记录保留；恢复后沿用原 id，已解锁玩家不会重复解锁；
- `purge` 仅用于后台新建且无任何存档引用的成就，执行前必须备份。

### 4.4 排行榜读模型

```ts
export interface FactoryScore {
  production: number
  launchCount: number
  maxWave: number
  outposts: number
  cycle: number
}

export interface LeaderboardEntry {
  playerId: string
  name: string
  cycle: number
  values: FactoryScore
  rank: number
  online: boolean
  lastSeenAt?: number
}

export interface LeaderboardQuery {
  cycle?: number
  category: 'production' | 'launchCount' | 'maxWave' | 'outposts'
  page: number
  pageSize: number
  search?: string
}

export interface LeaderboardPage {
  total: number
  entries: LeaderboardEntry[]
  /** 查询时使用的快照时间；production 可能因窗口冷启动而为 0 */
  generatedAt: number
  /** true 表示 production 列来自上一次持久化快照或冷启动估算 */
  stale: boolean
}
```

分数来源优先级（解决重启后产能为 0 的问题）：

1. 最近 60 秒 `productionWindow.materialRate * basePrice`；
2. 若窗口没有样本，回退到 `account.productionMaterialRates`（已持久化在存档里）；
3. 若仍为空，标记 `stale: true`，不要伪造 0 分排名；后台查询显示“数据预热中”。

`LeaderboardService` 在服务端每 60 秒生成一次快照（可配置），按周目缓存；后台查询走缓存分页。游戏内现有 `FactoryLeaderboard.vue` 可以继续用 `netStore.players` 的实时档案，不必立刻改成请求服务端；但**算分函数必须只有一份**，客户端和服务端都从 `logic/progression/rules/leaderboard` 取。

### 4.5 奖励发放结果

当前 `applyReward` 返回 `void`，`grantBuilding`/`upgradeBuildingFree` 失败会被静默忽略，然后任务仍被标记 claimed。后台新增奖励更容易踩到“建筑上限/等级上限/重复解锁”。

```ts
export interface RewardApplyResult {
  applied: boolean
  /** 已发放但被上限/已解锁吞掉的部分 */
  skipped: Array<{
    kind: 'building' | 'buildingLevel' | 'recipe' | 'suit' | 'moduleSlot'
    id?: string
    amount?: number
    reason: 'maxInstances' | 'maxLevel' | 'alreadyUnlocked' | 'noSpace'
  }>
  /** 可选：按设计书 §10.4 折算成材料的补偿 */
  compensation?: Partial<Record<MaterialId, number>>
}

export interface RewardPort {
  apply(account: FactoryAccount, reward: CampaignReward, idempotencyKey: string): RewardApplyResult
}
```

`ProgressionService` 在领取时先调用 `RewardPort.apply`，成功后再写 `claimed`；若 `skipped` 非空，记录到审计/玩家进度详情，而不是静默吞掉。幂等键用 `quest:${id}` / `achievement:${id}`，保证重复请求不会二次发奖。

---

## 5. 后台管理能力与接口

### 5.1 现有后台约束

- `server/admin/adminServer.ts` 是独立 HTTP 通道，已有登录会话、CSRF、`appendAudit`、`AdminDomainService`；文件已到 1591 行，新增路由应拆到 `server/admin/adminProgressionRoutes.ts`，只在主 switch 里挂一个入口。
- 后台 UI 是 `adminUi.ts` + `adminScript.ts` + `adminScriptPlus.ts` 的字符串模板，没有前端构建链；`adminScriptPlus.ts` 已在同一个 IIFE 内拼接扩展模块（`viewTitles`、SSE、告警、命令面板都在这里），新增页面沿用这个模式，不引入 React/Vue 管理端。
- 后台与游戏服务同进程，`AdminDomainService` 已能访问 `Room`、`ServerState.players` 和存档摘要；不需要另起 API 服务。
- 已有 `AdminEventBus`（`server/admin/adminEvents.ts`）通过 `/api/events` SSE 推送告警/审计/系统事件；进度发布、回滚、批量退役应复用这条事件流，并把发布/回滚加入高危审计类型。
- 现有导航：总览、告警、联机设置、在线存档、账号、模组、审计日志；新增「进度」页放在「在线存档」之后即可。

### 5.2 能力矩阵

| 能力 | v1 范围 | 说明 |
|---|---|---|
| 任务制作 | 全量内容 CRUD：新增、复制、修改全部字段（章节、顺序、名称、描述、主目标、子目标、奖励、标签、启用）、退役/恢复、JSON 导入导出 | 只允许现有 14 种目标类型和 11 类奖励字段；`id` 不可改；132 条内置任务也可编辑；删除默认退役，purge 仅限后台新建且无引用 |
| 成就制作 | 全量内容 CRUD：新增、修改、退役/恢复；规则编辑器覆盖 `stat/counter/flag/collection/predicate`；`calculator`/`bankrupt` 参数可调 | 12 个成就中 10 个的判定可规则化编辑；2 个复杂算法只读；不开放任意表达式/脚本 |
| JSON 落盘 | 原生内容在 `src/content/progression/`；运行时覆盖层 `published.json`、`draft.json`、`backups/`；原子写、revision/version、启动加载/恢复 | 完整快照，不做增量 diff；玩家进度仍保存在世界存档，不混入 Catalog |
| 原版内容 | 原版以 `src/content/progression/` 的 JSON 随仓库分发；不写 baseline 文件；每次发布/回滚/导入/恢复/purge 前写 `backups/`；保留最近 60 个 | 内置定义更新随代码/JSON 版本走，历史由 git 保留；后台只读/可恢复 |
| 可视化编辑 | 列表、搜索、状态/来源过滤、抽屉编辑器、目标/奖励构建器、删除确认、发布 diff 预览、备份恢复页 | 日常操作不需要手写 JSON；JSON 导入/导出只作为批量、排障和跨环境迁移入口 |
| 排行榜查询 | 按周目/维度/分页/在线状态/昵称搜索；玩家详情；CSV 导出 | 复用服务端 `LeaderboardService`，与游戏内同一算分函数 |
| 玩家进度查看 | 只读：claimed/ready/readyHash/unlocked/stats/counters/score | 用于客服排查；不做直接改存档 |
| 发布/回滚 | 草稿校验、发布、历史版本、回滚、审计、维护窗口检查 | 原子写；发布时在线客户端收到新 Catalog；只在维护窗口发布，维护后强制更新旧客户端 |
| 高风险操作 | purge、baseline 恢复、回滚、批量退役 | 必须二次确认 + 自动备份 + 引用扫描 + 审计；内置定义禁止 purge |

### 5.3 接口设计

统一前缀 `/api/progression`。所有写接口要求现有 CSRF 头/会话；返回沿用 `{ ok, ... }`，错误用 400/404/409 + `{ ok:false, error, issues? }`。

| 方法 | 路径 | 用途 | 关键参数/返回 |
|---|---|---|---|
| `GET` | `/api/progression/catalog` | 查看已发布/草稿摘要 | `{ published: {revision,version,quests,achievements,publishedAt}, draft: {...}, issues: [] }` |
| `GET` | `/api/progression/catalog?status=published\|draft&full=1` | 取完整 Catalog 供编辑器/导出 | `{ catalog, revision, version }`；默认只返回摘要 |
| `GET` | `/api/progression/quests?status=published\|draft` | 任务列表 | `{ quests, chapters, total }`；支持状态/来源/搜索/分页 |
| `GET` | `/api/progression/quests/:id?status=...` | 单个任务详情 | 完整 `CampaignQuestDef` + 引用计数 |
| `POST` | `/api/progression/quests` | 新建草稿任务 | body: `CampaignQuestDef`；`id` 必须 `admin-` 前缀；服务端补 `source/version/timestamps` |
| `PUT` | `/api/progression/quests/:id` | 修改草稿任务（含内置） | 不允许改 `id`；可改 `chapter/order/name/desc/main/sub/reward/enabled/tags`；`version` 乐观锁 |
| `DELETE` | `/api/progression/quests/:id?mode=retire\|purge` | 退役/物理清除 | 默认 `retire`：写 `retired.quests` 墓碑；`purge` 仅 `source=admin` 且无 `claimed/ready` 引用，否则 409 |
| `POST` | `/api/progression/quests/:id/restore` | 恢复退役任务 | 清除墓碑、`enabled=false` 先恢复为草稿；已 `claimed` 保留 |
| `POST` | `/api/progression/quests/:id/duplicate` | 复制任务 | 生成 `admin-<slug>` 新 id，默认 disabled，`version=1` |
| `GET` | `/api/progression/achievements?status=...` | 成就列表 | 返回 `rule`、`builtin`、`editableRule` 标记 |
| `GET` | `/api/progression/achievements/:id?status=...` | 单个成就详情 | 完整 `AchievementDefV2` + 引用计数 |
| `POST` | `/api/progression/achievements` | 新建成就 | `rule.kind` 允许 `stat/counter/flag/collection/predicate`；`builtin` 仅内置 id 可用 |
| `PUT` | `/api/progression/achievements/:id` | 修改草稿成就（含内置） | 不可改 id；内容字段全可改；`calculator/bankrupt` 只能改 params，不能改 evaluator |
| `DELETE` | `/api/progression/achievements/:id?mode=retire\|purge` | 退役/物理清除 | 默认 `retire`；`purge` 仅 `source=admin` 且无 `unlocked` 引用，否则 409 |
| `POST` | `/api/progression/achievements/:id/restore` | 恢复退役成就 | 已 `unlocked` 保留，恢复后不会重复解锁 |
| `POST` | `/api/progression/validate` | 校验草稿 | 返回 `issues: [{path, code, message, level}]` + `diff`；不写盘 |
| `POST` | `/api/progression/publish` | 发布草稿 | `{ note, maintenance: true }`；仅维护窗口可调用；校验→备份→原子写→bump revision→广播→审计。`PROTOCOL_VERSION` 在发布前随代码发版提升，不由此接口动态修改 |
| `POST` | `/api/progression/rollback` | 回滚 | `{ version }`；先备份当前，再加载备份 + 校验 + 原子替换 |
| `GET` | `/api/progression/baseline` | 查看原版基线 | `{ hash, createdAt, quests, achievements, version }`；baseline 只读 |
| `POST` | `/api/progression/baseline/restore` | 从原版基线恢复 | `{ scope:'builtin-only'\|'full' }`；full 会清掉后台新增，恢复前自动备份 |
| `GET` | `/api/progression/backups` | 备份列表 | 按时间倒序返回 `id/reason/version/actor/note/size`；最多 60 条 |
| `GET` | `/api/progression/backups/:id` | 下载/查看单个备份 | 返回完整 `CatalogFile`；下载文件名 `progression-<version>-<reason>.json` |
| `POST` | `/api/progression/backups/:id/restore` | 从备份恢复 | 先给当前版本写 `pre-restore` 备份，再校验/替换/审计 |
| `POST` | `/api/progression/import` | 导入 JSON 到草稿 | `multipart` 或 JSON body；大小上限、schema 校验、id 冲突检查；不直接发布 |
| `GET` | `/api/progression/export?status=published\|draft` | 导出完整 JSON | 附件下载；`Content-Disposition` 带 revision/version |
| `GET` | `/api/leaderboard` | 排行榜查询 | `cycle/category/page/pageSize/search`；返回 `LeaderboardPage` |
| `POST` | `/api/leaderboard/refresh` | 强制失效 60 秒缓存 | 后台刷新快照；审计 `admin.leaderboard.refresh` |
| `GET` | `/api/leaderboard/export` | 导出当前筛选 CSV | 带 BOM；`category/cycle/search` 与查询一致 |
| `GET` | `/api/leaderboard/player/:id` | 玩家分数详情 | `{ score, breakdown, ranks, updatedAt }` |
| `GET` | `/api/progression/players/:id` | 玩家进度详情（只读） | `{ campaign, achievements, stats, counters, catalogRevision }` |

请求示例（任务）：

```json
{
  "id": "admin-7-21",
  "chapter": 7,
  "order": 21,
  "name": "新纪元：联合生产线",
  "desc": "在第七章追加一条后台制作任务",
  "main": { "type": "building", "target": "mine", "amount": 3 },
  "sub": [{ "type": "research", "target": "automation", "amount": 1 }],
  "reward": { "materials": { "ironPlate": 200 }, "darkMatter": 100 },
  "enabled": true,
  "tags": ["admin"]
}
```

请求示例（数据驱动成就）：

```json
{
  "id": "admin-veteran-launcher",
  "name": "老练发射员",
  "desc": "累计发射 30 次",
  "rule": { "kind": "counter", "key": "launch.count", "gte": 30 },
  "reward": { "darkMatter": 500 },
  "enabled": true,
  "order": 13
}
```

校验规则（必须）：

- id 唯一、非空、长度受限；后台新建必须 `admin-` 前缀；不得与内置/已退役 id 冲突。
- `chapter` 必须是现有章节；v1 不开放新增章节，任务只能挂到 1–7 章；`order` 在章节内唯一。
- `main` 和 `sub` 的目标类型必须在 14 种白名单内；`target` 必须能在当前 `ContentIndex` 解析（材料/建筑/科技/载荷/舰船/发电机械/波次号）。
- `amount` 为正数；`wave` 为正整数且在合理波次上限内；`produce` 的 amount 为每秒产能。
- 奖励 key 必须能在当前内容/配置中解析；`suit` 只能是 `basic/reinforced/modular`；`moduleSlotBonus` 有上限。
- `source`、`version`、`createdAt`、`updatedAt`、`builtinHash` 由服务端生成，客户端提交值被忽略；`version` 用于乐观锁，提交旧版本返回 409。
- 成就 `rule.kind` 必须在白名单内：`stat/counter/flag/collection/predicate/builtin`；`counter.key` 必须是注册的 `CounterKey`；`predicate.key` 必须是注册谓词；`builtin.evaluator` 只允许 `calculator/bankrupt`，参数必须在上下限内。
- 不允许任意表达式、函数体、JSONPath、脚本字段；出现未知字段直接 400。
- 导入 JSON 必须过 schema 校验、大小上限（建议 5 MB）和 id 冲突检查；导入只写 `draft.json`，不直接发布。
- 发布前必须通过全部 error 级校验；warning 可确认后发布。

### 5.4 发布、分发与客户端一致性

这是本方案最需要说清楚的一点：**不能让服务端用后台 JSON 判定、客户端还继续用打包时的 TS 常量。** 否则玩家看到的任务进度、成就列表会和实际发奖不一致。

推荐 v1 分发链路：

1. 服务端启动时读取 `src/content/progression/`，构建并校验内置 Catalog；`published.json` 不存在时直接在内存中作为已发布版本（version=1），不生成 baseline 或 published 文件。
2. `welcome` 消息增加可选字段：
   ```ts
   progression?: {
     revision: string
     version: number
     /** server：联机服务端下发；builtin：单机回退 */
     source: 'server' | 'builtin'
     catalog: ProgressionCatalog
   }
   ```
   客户端 `src/stores/netStore.ts` 收到 welcome 后调用 `setActiveProgressionCatalog` 覆盖内置 Catalog；没有该字段时重置为内置 Catalog。联机模式**不保留“旧客户端 + 旧定义”回退**：维护后客户端必须更新到同一 `PROTOCOL_VERSION` 才能进入。
3. 后台发布成功后：
   - 在 tick 间隙原子替换 `GameContext.progression.catalog`；
   - 通过新增的 `progression.catalog` 消息广播给所有在线客户端；
   - 客户端收到后替换 Catalog，重新渲染任务/成就列表；
   - `AdminEventBus.publish` 推送一条 `admin.progression.catalog.publish` 审计事件，后台事件流和告警页即时可见。
4. **兼容策略按维护窗口统一处理，不再做在线分级：**
   - 内置任务/成就的新增、修改、退役、重排，只在服务器维护窗口发布；
   - 维护完成时提升 `PROTOCOL_VERSION`（至少 +1），join 时拒绝旧客户端并提示更新；
   - 发布页只展示“本次变更会影响哪些定义/哪些玩家 ready 会被清空”，不计算 `additive/display/breaking`，也不检查在线旧客户端；
   - 后台新增的纯 admin 定义可以随同一维护窗口发布，不单独做热更新兼容。
5. 单机模式明确只使用内置 Catalog；后台新增定义只对联机服生效。若要让单机也吃到，后续把 Catalog 导出为内容包/内置文件再发版。

**为什么 v1 不直接塞进内容包：**

- `ContentIndex` 目前只有 `items/recipes/buildings/techs/categories` 五类，没有 tasks/achievements；要加就得动 `ContentPackBundle`、`ContentIndex`、哈希、校验、加载器和 schema 版本。
- `runtime.ts` 的 `qualify(packId, id)` 会给非 core 包的 id 加 `packId:` 前缀；现有任务 id 是 `1-1` 这类存档主键，直接搬进内容包会改变 id，触发老存档迁移。
- 后台模组启用当前是 `restartRequired: true`；后台“制作任务”如果每次都要重启，体验不可接受。

因此 v1 用独立 Catalog + welcome 分发，v2 再在 `ContentSchemaVersion` 升级时把 Catalog 折进内容包，复用现有哈希/allowlist/回滚。这样既不新造资源系统，也不强行改内容包契约。

### 5.5 后台页面结构

新增「进度」导航页，内部四个 tab：**任务、成就、排行榜、备份与基线**。所有编辑通过表单完成，不要求管理员手写 JSON。

**任务制作**

- 顶部工具栏：搜索、章节/来源（内置/后台）/状态（启用/退役）过滤、新建、复制、校验、保存草稿、发布、导入、导出。
- 左侧章节树（章节名/顺序/启用状态），右侧任务列表（id、名称、章节、顺序、状态、来源、版本、目标摘要、奖励摘要、引用数、更新时间）。
- 行操作：编辑、复制、退役、恢复、查看 JSON。退役任务单独分组显示，可一键恢复。
- 编辑器抽屉：`id` 只读、章节/顺序、名称/描述、主目标、子目标列表（增删/上下移）、奖励（材料/载荷/装备/舰船/暗物质/建筑/等级/配方/加成/模块槽/工程服）、标签、启用。
- 目标编辑器按 `CampaignGoalType` 渲染对应 target 选择器：材料选择器、建筑选择器、科技选择器、舰船选择器、波次数字输入、发电机械选择器。
- 删除弹窗必须二选一：**退役**（默认，玩家不再看到/判定，`claimed` 保留）或 **物理清除**（仅后台新建且无任何存档引用，按钮显示为危险操作，需输入 id 二次确认）。
- 右侧预览：用与游戏内相同的 `questStatus/goalProgress` 渲染当前任务卡，支持选择一名在线玩家做“只读预览”。
- 发布前 diff：新增/修改/退役/恢复的任务分列；修改了 `main/sub/reward/chapter/enabled/order` 的任务标红并列出“将清空哪些玩家的 ready（不碰 claimed）”；如果任务被移动到玩家锚点之前，额外提示“该玩家将按 skipped 处理”。

**成就**

- 列表：id、名称、规则类型、阈值/参数、奖励、隐藏、启用、来源（内置/后台）、已解锁人数、更新时间。
- 行操作：编辑、退役、恢复、查看 JSON；退役成就单独分组，已解锁记录保留。
- 编辑器：名称/描述/奖励/顺序/隐藏/启用 + 规则构建器；规则类型下拉只显示当前允许的 `stat/counter/flag/collection/predicate`；`builtin` 仅内置 `calculator`/`bankrupt` 条目显示，新建成就不可选。
- 规则构建器按类型渲染：`stat` 选字段/比较符/值；`counter` 选注册 key/阈值；`flag` 选注册 key；`collection` 选 `allMaterials`/最小值；`predicate` 选 `outpostsActive`/阈值；`builtin` 只允许 `calculator`/`bankrupt`，evaluator 只读、参数可调并显示上下限。
- 发布前校验：奖励 key、规则 key、id 冲突、参数越界；`calculator`/`bankrupt` 的算法字段不可编辑，页面明确标注“代码实现，参数可调”。

**排行榜**

- 过滤器：周目、维度、在线状态、昵称搜索。
- 表格：名次、玩家、产能、发射、最高波次、前哨、在线、最后在线时间。
- 分页 + CSV 导出；点击行打开玩家进度详情（只读），显示 claimed/ready/readyHash/unlocked/stats/score breakdown。
- “刷新快照”按钮只重建服务端缓存，不改玩家数据。

**备份与基线**

- 基线卡片：显示 `src/content/progression/` 的 revision、更新时间、132 条任务、12 个成就；提供下载和“从原生基线恢复”。
- 恢复范围二选一：`builtin-only` 只重置内置任务/成就，保留后台新增；`full` 整份回到原版（后台新增会被备份后清除）。两种都要二次确认。
- 备份列表：时间、版本、原因（publish/rollback/import/restore/purge）、操作者、备注、大小；支持查看、下载、与当前版本 diff、恢复。
- “从备份恢复”会先给当前版本自动写一条 `pre-restore` 备份，再替换；恢复后可继续编辑草稿。
- 页面显示当前落盘路径 `data/progression/published.json`、最后写入时间、revision/version、备份数量，方便运维排查。
- JSON 导入/导出放在本 tab 的“高级”区：导入只写 draft，导出可选择 published/draft；日常制作不依赖它。

### 5.6 后台 UI 对接点（具体文件）

- `server/admin/adminUi.ts`：在「在线存档」之后增加 `<button data-view="progression">进度</button>`；导航现在是 7 项（总览/告警/联机设置/在线存档/账号/模组/审计日志），`#view` 容器不变。
- `server/admin/adminScript.ts`：
  - `state` 增加 `progression: null`、`progressionTab: 'quests'`；
  - `loadView` 增加 `else if (view === 'progression')` 分支，调用 `loadProgression()`；
  - 为控制单文件体积，把渲染函数放到 `adminProgressionUi.ts` 的字符串片段 `ADMIN_PROGRESSION_SCRIPT`，在 `ADMIN_SCRIPT` 末尾、`${ADMIN_SCRIPT_PLUS}` 之后拼接；现有 IIFE 的 `state/api/esc/toast` 词法作用域可直接共享。
- `server/admin/adminScriptPlus.ts`：`viewTitles()` 增加 `progression: '进度与排行榜'`；若进度页也接 SSE，事件处理沿用 `initExtensions` 里已有的 `EventSource`。
- `server/admin/adminStyles.ts`：复用现有 `.card/.table/.field/.btn`，只补编辑器双栏、目标行、排行榜表格的少量样式；符合 `DESIGN_UI_SYSTEM.md` 的后台控制台层令牌。
- `server/admin/adminServer.ts`：新增 `adminProgressionRoutes.ts`，在 `adminServer` 的请求入口按 `pathname.startsWith('/api/progression')` / `pathname === '/api/leaderboard'` 挂载；不要把十几条路由塞进 1591 行的主 switch。所有写操作调用 `AdminDomainService` 上的进度方法，并 `appendAudit`。
- `server/admin/adminEvents.ts`：发布/回滚/purge/baseline 恢复调用 `AdminEventBus.publish({ kind: 'audit', level: 'warn', ... })`；把 `admin.progression.catalog.publish`、`admin.progression.catalog.rollback`、`admin.progression.quest.purge`、`admin.progression.baseline.restore` 加入 `HIGH_RISK_AUDIT_TYPES`，让后台事件流即时提醒。
- `doc/design/DESIGN_ADMIN_CONSOLE.md`：落地后在模块表新增 `M14 进度与成就`，避免后台能力清单与实现脱节。

审计事件建议：

```text
admin.progression.quest.create
admin.progression.quest.update
admin.progression.quest.retire
admin.progression.quest.purge
admin.progression.quest.restore
admin.progression.achievement.create
admin.progression.achievement.update
admin.progression.achievement.retire
admin.progression.achievement.purge
admin.progression.achievement.restore
admin.progression.catalog.validate
admin.progression.catalog.publish
admin.progression.catalog.rollback
admin.progression.catalog.import
admin.progression.backup.restore
admin.progression.baseline.restore
admin.leaderboard.query
```

审计只记录 id、revision、操作者、时间、变更摘要；不记录完整奖励 JSON（避免日志过大），完整版本留在 `data/progression/backups/`。`purge` 和 `baseline.restore` 必须记录 `backupId` 和引用扫描结果。

### 5.7 JSON 落盘与自动备份

**目录布局**

```text
src/content/progression/                 # 原生内容，随仓库分发
  manifest.json                          # schemaVersion / rewardScale / 创建时间
  chapters.json                          # 7 个章节
  quests/
    chapter-1.json … chapter-7.json      # 132 条任务，按章节拆分
  achievements.json                      # 12 个成就（含数据驱动规则）

data/progression/                        # 运行时覆盖层；按需创建
  published.json                         # 第一次后台发布后才存在
  draft.json                             # 第一次保存草稿后才存在
  draft.prev.json                        # 上一次草稿，单步撤销用
  backups/
    20261208T104500Z-v12-publish.json    # 发布前自动备份
    20261208T110000Z-v12-rollback.json
    20261208T111500Z-v12-pre-restore.json
```

**文件格式**

- `published.json` / `draft.json` / `backups/*.json` 都是 `CatalogFile`：文件头 `kind/revision/version/createdAt/updatedAt/actor/note` + 完整 `catalog`。
- 原生内容基线不再是磁盘文件：`CatalogStore` 用 `src/content/progression/` 装配内存 Catalog，并生成同结构的只读 `CatalogFile` 视图供后台展示/恢复。
- `revision` 是 `catalog` 内容（chapters/quests/achievements/retired）的规范化 SHA-256，不包含 `updatedAt/actor/note`；文件头 `revision` 必须与重算结果一致，否则判定损坏；加载时用文件头 `revision/version` 补回运行时 `ProgressionCatalog`。
- 备份文件包含 `reason`（`publish/rollback/import/restore/purge/pre-restore/bootstrap`）、`fromVersion`、`backupId`、`size`；文件本身不加密，依赖 `data/` 目录权限。

**生命周期**

1. **原生内容基线**
   - `CatalogStore.init()` 读取 `src/content/progression/`，装配内置 132 条任务 + 12 个成就并校验 Catalog；
   - 不再写 `baseline/builtin-<hash>.json`，也不再因为游戏版本更新而追加 baseline 文件；
   - 后台“基线卡片”使用内存中的只读 `CatalogFile` 视图；历史版本由 git 保留。
2. **首次启动与首次发布**
   - `published.json` 不存在时，直接把原生基线作为已发布版本（version=1），**不生成文件、不写 bootstrap 备份**；
   - 第一次后台发布时才写 `published.json`，并把当前基线写为一条 publish 备份；
   - 若 `published.json` 存在但损坏：先重命名为 `published.corrupt-<timestamp>.json`，再加载最近一个校验通过的备份；没有备份则回退原生基线，并发布告警，绝不静默覆盖。
3. **保存草稿**
   - 每次保存把旧 `draft.json` 复制为 `draft.prev.json`，再原子写新 `draft.json`；
   - 草稿不进入 60 个发布备份，避免编辑过程把备份列表刷满。
4. **发布**
   - 先校验；校验失败不写盘；
   - 把当前 `published.json` 复制为 `backups/<timestamp>-v<version>-publish.json`；
   - 备份成功后才原子替换 `published.json`，`version = 当前 version + 1`，广播、审计；
   - 备份失败或磁盘满时中止发布，返回 500，当前版本保持不变。
5. **回滚 / 从备份恢复 / 从基线恢复**
   - 先把当前版本写为 `pre-restore` 备份；
   - 读取目标 `CatalogFile`，校验 schema/revision/引用；
   - 原子替换 `published.json`，`version = 当前 version + 1`（保持单调，不倒退）；
   - 恢复只换定义，不回滚玩家已领取/已解锁奖励。
6. **purge / 物理清除**
   - 先扫描所有存档的 `campaign.claimed`、`campaign.ready`、`achievements.unlocked`；有引用则 409；
   - 仅 `source='admin'` 允许 purge；内置定义只能 `retire`；
   - purge 前写备份，purge 后写墓碑 `mode='purge'`，仍可从备份恢复。
7. **保留与清理**
   - `backups/` 只保留最近 60 个，按时间淘汰最旧；
   - 原生内容不在运行目录留副本，避免出现“两份原版”；需要固定旧版本时用 git 或后台备份。
8. **原子写与并发**
   - 复用 `server/admin/adminConfigHistory.ts` 已验证的 `tmp + rename` 模式：写临时文件、`fsync`、`rename` 覆盖；
   - `CatalogStore` 内部用单一 Promise 队列串行化保存/发布/恢复，避免两个管理员同时写；
   - 所有写接口带 `If-Match`/`version` 乐观锁，旧版本提交返回 409。
9. **错误处理**
   - JSON 解析失败、revision 不匹配、schema 缺字段、引用了不存在的材料/建筑/科技：都进入“损坏/非法”分支，保留原文件并告警；
   - 不允许把损坏文件直接覆盖成空 Catalog；
   - 原生内容在启动时校验；若 `src/content/progression/` 不合法，服务端拒绝启动并报出首个错误 code，而不是静默使用空 Catalog。

这套落盘方式与现有 `ConfigHistory` 的“完整快照 + 最近 60 条 + tmp/rename”一致，不引入数据库、ORM 或外部依赖。

---

## 6. 分阶段实施步骤

每个阶段都可独立合并、独立回退；不要一次性把模块、总线、后台、内容包全做完。

### Phase 0：基线与行为固化（1 个迭代）

- 给当前 132 条任务建立“行为快照”测试：选取代表性任务，记录 `questStatus`/`goalProgress` 在固定存档下的输出。
- 给 12 个成就建立固定存档的解锁快照；给 `factoryScoreOf` 建立分数快照。
- 记录 `pnpm bench:capacity` 的基线（同一机器、同一存档）。
- 增加老存档 fixture：包含 `campaignClaimed/campaignReady/achievements/achStats` 的扁平结构。

**退出标准：** 后续任何重构都能用这些快照证明“行为未变”；基线数据入库/写入文档。

### Phase 1：抽取纯规则与 Catalog 外壳（不动 tick 顺序）

- 把 `logic/factory/campaign.ts` 的判定/进度/奖励适配拆到 `logic/progression/rules/campaign.ts` 和 `adapters/factoryReward.ts`。
- 把 `logic/factory/achievements.ts` 的统计/判定拆到 `logic/progression/rules/achievements.ts`。
- 把 `logic/factory/leaderboard.ts` 拆到 `logic/progression/rules/leaderboard.ts`。
- 新建 `ProgressionCatalog`，先由内置 `CAMPAIGN_QUESTS`/`ACHIEVEMENTS` 组装；保留旧路径 re-export。
- 把 `campaign.ts` 末尾的奖励放大循环改成 `buildBuiltinCatalog()` 内的纯函数缩放：深拷贝原始定义、生成新对象，不在 import 时改 `QUESTS`；补一条 `baseline -> JSON -> load -> revision 不变` 的 round-trip 测试。
- 定义 `AchievementDefV2`/`AchievementRule` 与 12 个内置成就的规则映射；`calculator`/`bankrupt` 保留 evaluator，参数外置；先不接后台 UI。
- **修复两个 P0 语义问题：**
  1. 发射后同时清空 `campaignReady` 与 `campaignClaimed`；
  2. `normalizeFactoryAccount` 对 `achStats` 改为逐字段合并，不整体重置。
- 更新 `check-doc-counts.mjs` 的读取路径。

**退出标准：** `pnpm test:factory` 全绿；行为快照不变（除两个明确修复）；`check:docs` 通过；内置 Catalog JSON round-trip 的 revision 一致、奖励不二次放大；没有新增循环依赖。

### Phase 2：状态命名空间 + 服务 + 同步事实总线（核心阶段）

- 增加 `FactoryAccount.progression`，实现 `normalizeProgression` 与双读双写。
- **新增锚点字段：`campaign.anchorId/anchorChapter/anchorOrder/skipped`。** 锚点由 `normalizeCampaignAnchor` 统一解析；老存档无锚点时按 `claimed` 推导第一个未领取任务，不能默认回到 `1-1`。
- **顺序锁：** `questStatus` 只允许锚点任务 `active/ready`；锚点之前未领取 → `skipped`，锚点之后 → `locked`。`syncCampaignReadyAccount` 只评估锚点，不再遍历全部任务；`claimQuestRewardAccount` 只接受锚点且 `ready` 的任务，领取后推进锚点。
- 新增 `logic/progression/service.ts`：订阅 `factory.step`/`wave.settled`/`launch` 事实，维护 stats/counters/ready/unlocked。
- 在 `tickFactoryAccountSteps` 的 `commit` 之后增加 `settled` 阶段（或等价的 post-commit 回调），由 `ProgressionService` 处理；`account.ts` 不再直接 import campaign/achievements。
- `claimQuestRewardAccount` 改为调用 `ProgressionService.claim`；`actions.ts` 保留薄兼容包装。
- `launchRocketAccount` 去掉 `achStats.minimalLaunch` 写入，改为在命令成功后发 `factory.launch` 事实；`ProgressionService` 记录“建筑数 ≤20 时发射”。发射时必须清空 `claimed/ready/readyHash/anchor*/skipped`，不能只清 `claimed`。
- 新增 `GameContext.progression` 可选字段；单机/服务端各自组装。
- `syncCampaignReady` 锁存 ready 时写入当前锚点定义 hash；`normalizeProgression` 发现 hash 变化时只清当前锚点的 ready、不碰 claimed，下一 tick 按新目标重新判定。
- UI 增加 `progressionStore` 读模型；`FactoryCampaign`/`FactoryAchievements` 改读 selector，不直接 import 定义。

**退出标准：** 老存档加载后 `progression` 正确生成；新存档 round-trip 后旧字段与新字段一致；`smoke:factory-cycle` 证明发射后 ready/anchor/skipped 清空；`smoke:factory-progression` 的 tick 开销不超过基线 5%；单机/联机行为一致；当前任务删除、前置插入、重写、后续任务提前达标四类 fixture 全部按 §4.2.1 处理。

### Phase 3：排行榜服务端读模型 + 协议解耦

- `LeaderboardService`：按周目缓存分数、60 秒刷新、分页查询、`productionMaterialRates` 冷启动回退。
- `core/protocol.ts` 删除 `factoryScoreOf` import；`collectPlayerProfiles` 接受注入的 `profileFactory`/`scoreOf`，或由 `broadcastService` 传入共享 profiles。
- 服务端广播使用 `LeaderboardService`/共享 profiles，客户端仍可用实时 profile；算分函数单一来源。
- 删除或隔离 `cycleRankingLogic.ts`：标记为 legacy，只保留给历史 smoke；不再作为任何新 UI/接口的数据源。
- 修正 `FactoryLeaderboard.vue` 的“每小时刷新”文案，或真的加 60 秒刷新；不要保留错误承诺。

**退出标准：** `grep` 证明 `core/protocol.ts` 不再依赖 `logic/factory/leaderboard`；后台排行榜查询与游戏内同周目同维度排序一致；服务端重启后 `production` 不无故归零（stale 标记正确）。

### Phase 4：后台 Catalog 落盘 + 全量 CRUD + 可视化页面

Phase 4 拆成 4A–4D，四个 PR 可独立合并；不要一个 PR 同时做落盘、CRUD、页面和分发。

**4A：JSON 落盘与基线**

- `CatalogStore`/`CatalogPersistence`：`published.json`/`draft.json`/`draft.prev.json`/`backups/`，原子写（tmp + fsync + rename），revision 计算，启动加载；不再创建 `baseline/`。
- 原生基线：启动时读取并校验 `src/content/progression/`；`published.json` 缺失时直接在内存中使用原生基线；损坏文件隔离并回退最近备份，没有备份则回退原生基线。
- 单写队列、`version` 乐观锁、备份保留 60；首次启动不生成任何 Catalog 文件。
- `scripts/progression-catalog-smoke.ts`：round-trip、原生基线、零首次生成文件、损坏回退、备份恢复。

**4B：管理服务与 CRUD**

- `ProgressionAdminService`：任务/成就全量 CRUD、章节内排序、退役/恢复、purge 引用扫描、校验、diff、发布、回滚、备份/基线恢复。
- `adminServer` 路由 + `AdminDomainService` 门面 + 审计；路由拆到 `adminProgressionRoutes.ts`，并接入 `AdminEventBus` SSE。
- 校验器复用 `ContentIndex` 的 `buildingById/techById/recipeById/itemById`，不另建 ID 表。
- 所有写接口带 CSRF + `version` 乐观锁；purge/baseline restore 必须二次确认 + 自动备份 + 引用扫描。

**4C：可视化后台页面**

- `adminUi/adminScript/adminScriptPlus/adminStyles` 增加「进度」页四 tab；`adminProgressionUi.ts` 承载列表、编辑器抽屉、目标/奖励构建器、diff、备份页。
- 任务：全字段表单、行内退役/恢复、purge 危险确认、发布前 diff。
- 成就：规则构建器（stat/counter/flag/collection/predicate/builtin）、参数上下限、内置算法只读标注。
- 备份与基线：基线卡片、备份列表、diff、下载、恢复；JSON 导入/导出放“高级”区。
- 后台设计文档 `doc/design/DESIGN_ADMIN_CONSOLE.md` 增加 M14 进度与成就模块。

**4D：分发、兼容与验收**

- 定义分发：`welcome.progression` + `progression.catalog` 广播；客户端 `progressionCatalogStore` 合并。
- 发布只在服务器维护窗口执行：维护完成时提升 `PROTOCOL_VERSION`，join 拒绝旧客户端；不再计算 `additive/display/breaking`，也不检查在线旧客户端。
- `scripts/progression-admin-smoke.ts`：可视化 CRUD、发布/回滚、备份/恢复、基线恢复、排行榜分页；额外覆盖“当前任务删除 → 后继锚点”“前置插入 → skipped”“重写 → readyHash 清 ready”“后续任务提前达标 → locked”。
- 更新 `DESIGN_ADMIN_CONSOLE.md` M14、`doc/README.md` 索引与后台截图/说明（如需要）。

**退出标准：** 后台可视化完成“新增任务 → 修改目标/奖励 → 退役 → 恢复 → 发布 → 回滚”全链路；成就完成“新增规则成就 → 修改阈值 → 退役/恢复 → 发布”；`data/progression/` 下 published/draft/backups/baseline 全部生成且可恢复；非法目标/奖励/规则被 400 拒绝并给出字段级错误；所有写操作有审计；在线客户端在下一个消息周期看到新 Catalog；发布只发生在维护窗口，维护后旧客户端被 `PROTOCOL_VERSION` 拒绝；排行榜分页/搜索/CSV 可用。

### Phase 5：清理与固化

- 删除 `campaignClaimed/campaignReady/achievements/achStats` 的直接读写（保留 schema 兼容读取一个版本）。
- 删除兼容 re-export、`cycleRankingLogic` 死代码、旧 `FactoryCampaign` 重复逻辑。
- 更新 `doc/guides/GUIDE_ARCHITECTURE.md` 模块表、`doc/guides/GUIDE_FEATURE_MAP.md`、`doc/design/DESIGN_FACTORY.md` §10、`doc/design/DESIGN_ADMIN_CONSOLE.md`、`doc/README.md` 索引与 README 计数口径。
- 增加 `scripts/progression-boundary-smoke.ts` 到 `test:factory`。
- 把 `smoke:progression-admin` 与现有 `smoke:admin-console` 一起加入 CI/发布门禁。

**退出标准：** 依赖边界由脚本强制；全量 `pnpm test` 通过；老存档 fixture 与新存档 fixture 都能加载；后台发布/回滚演练通过。

---

## 7. 兼容性与数据迁移风险

| # | 风险 | 触发场景 | 影响 | 规避/验证 |
|---|---|---|---|---|
| R1 | 扁平字段 → 嵌套 `progression` 丢进度 | 老存档首次加载、版本回滚 | 玩家任务/成就丢失 | 双读双写；`normalizeProgression` 幂等；老存档 fixture 回归；保留旧字段至少 2 个版本 |
| R2 | `achStats` 整体重置 | 新增统计字段、单字段类型异常 | 累计达标进度清零 | 改为逐字段 `typeof` + 默认值合并；迁移测试覆盖“缺一个字段” |
| R3 | 发射后 `campaignReady` 未清空 | 周目切换 | 旧任务在新周目直接可领，奖励可刷 | Phase 1 修复；`smoke:factory-cycle` 断言 `ready`/`claimed` 均为空；加“发射前有 ready、发射后不可领”用例 |
| R4 | 任务 id 变更/复用 | 后台改名、删除后重建 | 旧 `claimed/ready` 对不上，可能重复发奖 | id 永久稳定；后台新建必须 `admin-` 前缀；删除默认 `retire` 墓碑，内置禁止 purge；`purge` 仅后台新建且无引用；禁止复用 id |
| R5 | 成就定义删除后重复解锁 | 后台删成就再新建同 id | 已发奖励再发一次 | `achievements.unlocked` 永久保留；id 不复用；奖励幂等键；退役/恢复保留原 id；purge 仅后台新建且无 unlocked 引用 |
| R6 | 编辑任务后 ready 误判 | 改主/子目标、奖励、章节、启用，或回滚 | 玩家用旧完成态领取新奖励，或已完成任务被错误清空 | `readyHash` 记录锁存时的定义哈希；只清空“定义已变且未 claimed”的 ready；`claimed` 永不清；成就已 unlocked 不回收；后台 diff 显示影响玩家数 |
| R7 | 联机/单机 Catalog 不一致 | 后台定义只在服务端；单机仍用内置 | 玩家切换模式后看到不同任务 | 单机明确只用内置；联机客户端从 welcome 拿 Catalog；未知 id 保留不删；导出/内置化流程 |
| R8 | 内置定义变更与客户端不一致 | 维护窗口修改/退役内置任务或成就 | 旧客户端用旧定义判定，结果与服务端不一致 | 只在维护窗口发布；维护完成提升 `PROTOCOL_VERSION` 并强制更新；join 拒绝旧客户端；不做在线兼容分支 |
| R22 | 玩家任务被重置回第一个 | 老存档无锚点、当前任务被删除、当前任务之前插入新任务、章节重排 | 玩家进度倒退、重复领奖、客服投诉 | 持久化 `anchorId + anchorChapter + anchorOrder`；当前任务删除时按保存顺序找后继而不是 `find first`；前置插入写入 `skipped`；`smoke:factory-campaign` 覆盖四类 fixture |
| R23 | 未来任务被提前完成/提前 ready | `syncCampaignReady` 扫描全部任务、`claim` 不校验锚点、章节解锁看 `ready` | 玩家一次完成多条任务、奖励被批量领取 | 只评估锚点；`questStatus` 先判锚点/顺序再判目标；`claim` 只接受锚点 `ready`；章节解锁只作展示，不再放开后续任务 |
| R24 | 锚点定义被重写后旧 ready 继续可领 | 后台改主/子目标、奖励、顺序但 id 不变 | 用旧完成态领新奖励 | `readyHash` 只记录当前锚点；hash 变化清该锚点 ready、不碰 claimed；下一次 tick 重新判定 |
| R25 | 全量退役/无可用任务时锚点悬空 | 当前任务被删除且后续无可领取任务 | UI 回到第一个任务或报错 | `anchor=null` 是合法状态；UI 显示“暂无可进行任务”；不自动回退；后台 diff 提示 |
| R9 | 重启后排行榜产能为 0 | `productionWindow` 是内存 WeakMap | 后台排行榜/游戏内产能排名突然掉底 | `productionMaterialRates` 持久化回退；`stale` 标记；快照持久化可选；重启冒烟 |
| R10 | 奖励被上限吞掉但仍标记领取 | 建筑实例满、等级满、配方已解锁 | 玩家少拿奖励，客服投诉 | `RewardApplyResult.skipped`；按设计书 §10.4 折算补偿；领取前预检；后台奖励上限校验 |
| R11 | 内容包 id 前缀改变任务主键 | v2 把定义搬进非 core 内容包 | 老存档 `1-1` 对不上 `pack:1-1` | 迁移时保留 core 原 id / alias 映射；`canonicalToLegacyId` 只对 core 生效；上线前做全量 id 对照 |
| R12 | 发布与 tick 并发 | 后台在 tick/插件 await 期间发布 | 一半玩家用旧 Catalog、一半用新 Catalog | 发布排到 tick 边界；Catalog 对象原子替换；发布前暂停接受新 claim；审计 revision |
| R13 | 总线性能退化 | 每个槽位/材料都发事件 | tick 变慢、GC 压力 | 每步一条聚合事实；规则只读 `ProgressionQuery`；`bench:capacity` 对比；禁止 wildcard |
| R14 | 文档/计数校验失效 | 定义迁走后 `check-doc-counts` 仍读旧文件 | CI 误报/漏报 | Phase 1 同步更新路径；保留稳定 re-export 或显式改脚本；`pnpm check:docs` 纳入门禁 |
| R15 | JSON 损坏/半写 | 磁盘满、进程被杀、手工改坏 | 启动无 Catalog、后台打不开、玩家进度异常 | tmp + fsync + rename；revision 校验；损坏文件隔离；回退最近备份/baseline；启动告警 |
| R16 | 备份无限增长/磁盘占满 | 高频发布、导入、恢复 | 磁盘写满导致存档/日志失败 | 只保留最近 60 个备份；baseline 不淘汰；发布前检查磁盘余量；备份大小展示；定期归档可选 |
| R17 | 内置奖励二次放大 | JSON 导入后再次经过 `CAMPAIGN_REWARD_SCALE` 循环 | 后台导入后奖励翻倍，经济失衡 | Phase 1 移除模块加载原地放大；`buildBuiltinCatalog()` 新对象；JSON 存最终值；round-trip 测试 revision 与奖励值 |
| R18 | purge 删掉仍被引用的定义 | 玩家已领取/已 ready/已解锁，后台执行物理清除 | 历史进度丢失、客服无法解释 | purge 前扫描全部存档（claimed/ready/unlocked）；有引用返回 409；仅 `source=admin` 允许；先备份再写墓碑 |
| R19 | 可视化编辑器产生非法组合 | 目标/奖励类型与 target 不匹配、规则参数越界、id 冲突 | 发布后判定异常或客户端崩溃 | 前后端共用 schema 校验；编辑器按类型限制选择器；发布前全量 validate；未知字段 400 |
| R20 | 多管理员并发编辑覆盖 | 两人同时改同一任务/发布 | 后写覆盖先写，丢改动 | `version` 乐观锁；旧版本 409；`CatalogStore` 单写队列；发布 diff 展示 base revision |
| R21 | 从 baseline 全量恢复误删后台内容 | 管理员选 `full` 恢复 | 后台新建任务/成就被清空 | 恢复前自动备份；`builtin-only/full` 二选一确认；审计记录 backupId；可从 `pre-restore` 找回 |

**迁移原则：**

- 先“双读双写”，再“读新写新”，最后“删旧字段”；不要一步到位。
- 任何 id 变更都必须有 alias 表；内置/有玩家引用的定义只能软删除（`retire`）；只有后台新建且无引用的定义才允许 `purge`，且必须先备份。
- 任何后台发布都必须可回滚；回滚/恢复只换 Catalog，不回滚玩家已得奖励（避免二次发奖）。
- 任何定义变更都要先过 schema/引用校验；内置定义变更只在服务器维护窗口发布，维护完成提升 `PROTOCOL_VERSION` 并强制更新旧客户端，不做在线兼容分级。
- JSON 文件是唯一权威定义源；内存 Catalog 只是它的只读快照，禁止绕过 `CatalogStore` 直接改内存。

---

## 8. 验收标准

### 8.1 功能验收

- [x] 现有 132 条任务、12 个成就的判定结果与 Phase 0 快照一致（除明确修复的 `campaignReady` 问题）。
- [x] 老存档（无 `progression` 字段）加载后，`campaignClaimed`/`campaignReady`/`achievements`/`achStats` 全部保留，不出现归零。
- [x] 新存档保存 → 重新加载 → 旧字段与新 `progression` 字段一致。
- [x] 发射火箭后，`campaignReady` 与 `campaignClaimed` 同时清空；新周目不能直接领取上一周目 ready 的任务。
- [x] 成就只解锁一次、只发一次奖励；周目切换不清空成就。
- [ ] 游戏内排行榜与后台排行榜在同一周目、同一维度、同一数据快照下排序一致；重启后 `production` 不无故归零。
- [ ] 后台可视化完成“新建任务 → 修改主/子目标与奖励 → 退役 → 恢复 → 发布 → 回滚”全链路；132 条内置任务中的任意一条都能改目标/奖励/名称/顺序并发布。
- [ ] 后台可视化完成“新建成就 → 修改规则/阈值 → 退役 → 恢复 → 发布”；10 个可规则化成就全部可改，`calculator`/`bankrupt` 可改名称/描述/奖励/开关和参数，但 evaluator 只读。
- [ ] `purge` 仅对后台新建且无 `claimed`/`ready`/`unlocked` 引用的定义生效；有引用返回 409；内置定义只能退役不能 purge。
- [x] `src/content/progression/` 原生 JSON 提供 132 条任务 + 12 个成就；首次启动不生成 `published.json`/`draft.json`/`baseline/`；第一次后台发布才写 `published.json`，第一次保存草稿才写 `draft.json`。
- [ ] 每次发布/回滚/导入/恢复/purge 前都自动产生备份；备份列表最多 60 条，原生内容不进入备份淘汰。
- [x] 从备份恢复、从 baseline 的 `builtin-only/full` 恢复都能成功；恢复前自动生成 `pre-restore` 备份；玩家已领取/已解锁奖励不回滚。
- [x] 修改任务目标/奖励后，旧 `ready` 被清空并重新判定，`claimed` 保留；未修改的任务 ready 不受影响。
- [ ] 修改成就规则/阈值后，已 `unlocked` 玩家不回收、不二次发奖；未解锁玩家按新规则判定。
- [ ] 后台能新建一个 `counter` 成就，玩家达成后解锁并只发一次奖励。
- [ ] 后台非法输入（不存在的材料/建筑/科技、重复 id、负数量、非法奖励字段、非法规则 key、参数越界、未知字段）返回 400 + 字段级错误。
- [x] 老存档（无锚点字段）加载后，按 `claimed` 推导第一个未领取任务作为锚点；不会因为数组顺序变化回到 `1-1`。
- [x] 当前任务目标已达成但未领取时，后续任务保持 `locked`；完成/领取当前任务后，下一条才 `active`。
- [x] 当前任务之后的任务即使目标条件全部满足，也不进入 `ready`、不可领取；`claimReady` 不能批量领取未来任务。
- [x] 当前任务被删除/退役时，锚点按保存的 `(chapter, order)` 推进到下一个未领取任务，不回到第一个；旧 id 进入 `skipped`。
- [x] 当前任务之前新增任务时，新任务标记 `skipped`，当前锚点不变；当前任务之后新增任务时，新任务只能成为后继，不能立即 ready。
- [x] 当前任务同 id 被重写时，`readyHash` 变化只清该任务 ready，`claimed` 保留，下一次 tick 按新目标重新判定。
- [x] 全量退役/无可用任务时 `anchor=null`，UI 显示“暂无可进行任务”，不自动回到第一个。
- [x] 内置任务/成就变更只在维护窗口发布；维护后 `PROTOCOL_VERSION` 提升，旧客户端 join 被拒绝；不存在 `additive/display/breaking` 在线兼容分支。

### 8.2 技术验收

- [x] `pnpm typecheck` 通过。
- [x] `pnpm lint` 通过。
- [x] `pnpm test:unit` 通过，新增 `tests/progression/*` 覆盖规则/迁移/校验/排行榜/CatalogPersistence/备份恢复。
- [x] `pnpm test:factory` 通过（含 `smoke:factory-campaign`、`smoke:factory-achievements`、`smoke:factory-cycle`、`smoke:factory-progression`）。
- [x] `pnpm smoke:admin-console` 通过；`smoke:progression-admin` 与 `smoke:admin-console` 已进入 `test:factory` 发布门禁。
- [x] `scripts/progression-catalog-smoke.ts` 通过：内置 Catalog JSON round-trip revision 不变、奖励不二次放大；首次启动不生成 baseline/published/draft；损坏 published 回退最近备份；连续 70 次发布后只保留 60 条备份。
- [x] `pnpm check:docs` 通过（核心内容计数）；任务/成就数量由 `smoke:progression-content` 输出，不再要求 README 固定 132。
- [x] `scripts/progression-boundary-smoke.ts` 通过：`logic/progression/rules` 只依赖相对契约；`core/protocol.ts` 不 import 排行榜实现；`server/progression` 不 import 客户端 store。
- [x] `scripts/progression-admin-smoke.ts` 通过：鉴权/CSRF/校验/任务 CRUD/成就 CRUD/退役/恢复/purge/发布/回滚/备份恢复/基线恢复/审计/排行榜分页与 CSV。
- [ ] 同一存档、同一机器，`bench:capacity` 的 tick 时间相对 Phase 0 基线不超过 +5%。**（未执行：本轮未保留 Phase 0 基准机数据）**
- [ ] 发布 500 条任务/200 个成就的 Catalog，后台列表分页与客户端渲染不出现明显卡顿（目标 P95 < 100ms，按实际机器校准）。**（未执行：需专用压测数据目录）**
- [x] `data/progression/backups/` 连续 70 次发布后只保留 60 条；首次启动生成 0 个 baseline/published/draft 文件。

### 8.3 安全与运维验收

- [x] 所有写接口必须登录 + CSRF；未登录返回 401，缺 CSRF 返回 403。
- [x] 所有创建/修改/退役/恢复/purge/发布/回滚/导入/备份恢复/基线恢复写审计；审计不含完整奖励 JSON/令牌。
- [ ] `purge` 前必须扫描全部存档引用；有 `claimed`/`unlocked` 返回 409；执行前自动备份；审计记录 `backupId`。
- [x] `baseline` 文件只读；后台接口不能覆盖/删除 baseline，只能读取和恢复。
- [ ] 导入 JSON 有 5 MB 上限、schema 校验、未知字段拒绝、id 冲突检查；导入只写 draft，不直接发布。
- [x] 备份下载/恢复只接受服务端生成的 `backupId`，不接受任意路径；防止路径穿越。
- [ ] 后台渲染对名称/描述做转义，禁止 HTML 注入；长度限制生效。
- [x] `data/progression/published.json` 原子写；发布失败不破坏当前版本；备份可回滚。
- [x] 损坏/半写 JSON 不会导致启动崩溃：隔离损坏文件，回退最近有效备份/baseline，并产生告警。
- [ ] 发布/回滚演练：至少两次连续发布 + 一次回滚 + 一次 baseline 恢复，在线客户端不崩、玩家状态不丢。

### 8.4 文档验收

- [x] `doc/guides/GUIDE_ARCHITECTURE.md` 增加 progression 模块边界与依赖图。
- [x] `doc/guides/GUIDE_FEATURE_MAP.md` 更新任务/成就/排行榜入口和后台入口。
- [x] `doc/design/DESIGN_FACTORY.md` §10 更新“任务定义来源/后台制作/成就规则限制”。
- [x] `doc/design/DESIGN_ADMIN_CONSOLE.md` 增加 M14 进度与成就模块。
- [x] `doc/README.md` 索引登记；`README.md` 任务计数口径不变（132 条内置）；后台新增定义单独说明。

---

## 9. 建议的下一步

1. **先做 Phase 0 + Phase 1**：抽规则、建 Catalog 外壳、补行为快照，同时修 `campaignReady` 和 `achStats` 两个 P0 问题，并移除奖励放大副作用。这一步不改 tick 主体，风险最低，但能立刻止住“周目刷任务奖励”“迁移丢成就统计”和“JSON 二次放大奖励”的隐患。
2. **再做 Phase 2**：引入 `ProgressionState` + `ProgressionService` + 同步事实总线，把 `account.ts` 里的直接调用移出去。这是模块化的核心，不宜和后台改造混在一个 PR。
3. **后台按 4A → 4B → 4C → 4D 推进**：先落盘/基线，再 CRUD/接口，再做可视化页面，最后接分发与维护窗口；不要先做页面再补存储。
4. **开工前需要确认 3 个产品决策：**
   - 后台新增任务是只对联机服生效，还是也要能导出给单机/内置？（本文默认：联机维护窗口发布；单机只用内置，需要时导出 JSON 再发版）
   - `baseline` 的 `full` 恢复是否需要更高权限/二次审批？本文默认：仅管理员 + 二次确认 + 自动备份，不额外做角色系统。
   - 已越过任务是否允许玩家补做？（本文默认：不允许，显示 `skipped`，避免新任务插队改变当前进度）

如果只能先做一件事：**先修 `campaignReady` 周目清空问题，并把 `achStats` 归一化改成逐字段合并。** 这两个是当前代码里最确定的正确性/数据风险，且不依赖任何模块化重构。

### 9.1 本轮实施记录（2026-12-08）

**已落地（Phase 0/1 的 P0 子集）：**

- `FactoryAccount` 增加 `campaignAnchorId/campaignAnchorChapter/campaignAnchorOrder/campaignSkipped/campaignReadyHash`，`CampaignQuest` 增加稳定 `order`。
- 新增 `logic/factory/campaignProgress.ts`：老存档锚点推导、当前任务删除后的后继解析、前置插入 `skipped`、`readyHash` 定义变更清理、无后继时保留边界。
- `questStatus` 改为“先锚点/顺序、后目标”；当前任务之后一律 `locked`，`claim` 只接受当前锚点且 `ready`。
- `syncCampaignReadyAccount` 只评估当前锚点；`launchRocketAccount` 清空 `ready/readyHash/anchor*/skipped`；`achStats` 改为逐字段补默认值。
- `CAMPAIGN_REWARD_SCALE` 改为复制生成 `CAMPAIGN_QUESTS`，不再原地修改任务定义，避免 JSON/测试重复放大。
- 新增 `tests/progression/campaignAnchor.test.ts`，并扩展 `smoke:factory-campaign` 覆盖删除/前置插入/重写/后续锁定/周目重置。

**本轮继续落地（Phase 2–4）：**

- Phase 2：新增 `src/logic/progression/` 的 contracts / catalog / runtime / state / rules，`FactoryAccount.progression` 作为只读镜像；`progressionBus` 同步派发 `factory.snapshot` / `factory.launch` / `wave.settled`，`ProgressionService` 负责计数器归一化。任务面板、成就面板、总览改为读运行时 Catalog，并由 `catalogRevisionTick` 触发重算。
- Phase 3：新增 `server/progression/leaderboardService.ts`，60 秒缓存、四维排名、玩家详情；`protocol` 不再 import 工厂算分，欢迎消息/快照由调用方注入分数。`FactoryLeaderboard` 文案同步为 60 秒缓存。
- Phase 4A：`CatalogStore` 以 `data/progression/{published,draft,baseline,backups}` 落盘；原子写、校验、发布、回滚、备份恢复、损坏隔离、baseline 引导全部实现，`smoke:progression-catalog` 覆盖首次发布、round-trip、回滚与损坏恢复。
- Phase 4B：`ProgressionAdminService` 提供任务/成就 CRUD、退役/物理清除、恢复、复制、校验/差异、发布、回滚、baseline/备份恢复、导入导出、玩家进度；后台路由统一 `{ok,...}` 并写审计。
- Phase 4C：后台新增“进度”四 tab：任务、成就、排行榜、备份与基线；发布弹窗强制勾选维护窗口，物理清除需输入 ID 二次确认。
- Phase 4D：`PROTOCOL_VERSION=9`，welcome 与 `progression.catalog` 广播分发 Catalog；发布/回滚/备份恢复后同步运行时并广播；旧客户端在 hello 阶段被版本检查拒绝，按维护窗口强制更新。
- `applyReward` 已返回 `RewardApplyResult`，满级/已解锁/已拥有等跳过项写入 `skipped`。

**已知边界：**

- 后台新增任务只对启动该数据目录的联机服生效；单机仍使用内置 Catalog，跨端分发需导出 JSON 后随版本发布。
- 维护窗口目前以发布请求的 `maintenance:true` 与后台勾选表达，不提供独立“维护模式”开关。
- `data/progression/*` 为运行时数据目录，不纳入仓库。
- 500 条任务/200 个成就的渲染 P95 与 tick +5% 容量基准尚未在专用压测目录执行；当前门禁覆盖功能、持久化、协议与后台 API。

**验证结果（2026-12-08）：**

- `pnpm typecheck`、`pnpm test:unit`（78）、`pnpm test:factory` 全量通过；`test:factory` 已纳入 `progression-catalog` / `progression-boundary` / `progression-admin` / `admin-console` 四个冒烟。
- `pnpm smoke:progression-content` 通过：原生 JSON 7 章节 / 132 任务 / 12 成就、id 唯一、order 显式、规则完整、Catalog 引用校验。
- `pnpm smoke:progression-catalog` 通过：原生基线、round-trip、发布、连续 70 次发布后备份保留 60 份、回滚、损坏隔离（132 任务 / 12 成就）。
- `pnpm smoke:progression-boundary` 通过：规则层只依赖契约，`core/protocol` 不依赖排行榜实现，`server/progression` 不依赖客户端 store。
- `pnpm smoke:progression-admin` 通过：未登录 401、缺 CSRF 403、任务/成就 CRUD、退役/恢复/purge、校验、发布/回滚、备份/原生基线读取、审计、排行榜分页与 CSV。
- 本地服务端启动后验证 `/api/progression/*`、`/api/leaderboard`、`/api/leaderboard/export`；通过 API 新建、校验、发布任务并重启确认 published v3/133 持久化；首次启动不生成 published/draft/baseline，第一次发布后才生成 `published.json` 与对应备份。
- 真实 WS 客户端欢迎消息返回 `revision=639ced620810`、133 条任务、v3，并确认欢迎快照的玩家工厂分数已注入。

---

## 附录 A：关键文件与规模

| 文件 | 行数 | 说明 |
|---|---:|---|
| `src/config/factory/campaign.ts` | 约 450 | 132 条任务、7 章；奖励缩放通过复制生成，不再原地修改定义 |
| `src/config/factory/achievements.ts` | 39 | 12 个成就定义 |
| `src/logic/factory/campaign.ts` | 289 | 目标判定、章节解锁、奖励发放 |
| `src/logic/factory/achievements.ts` | 118 | 12 个固定成就判定 + 统计类型 |
| `src/logic/factory/leaderboard.ts` | 45 | 4 维分数、5 秒 WeakMap 缓存 |
| `src/logic/factory/account.ts` | 371 | tick 主循环、统计、成就、战役 ready |
| `src/logic/factory/actions.ts` | 744 | 领取奖励、发射、波次等动作 |
| `src/core/protocol.ts` | 619 | 玩家档案、快照/补丁、排行榜算分调用 |
| `src/core/commands.ts` | 834 | 命令入口 |
| `src/components/factory/FactoryCampaign.vue` | 296 | 任务面板 |
| `src/components/factory/FactoryAchievements.vue` | 64 | 成就面板 |
| `src/components/factory/FactoryLeaderboard.vue` | 109 | 排行榜面板 |
| `server/admin/adminServer.ts` | 1591 | 后台 HTTP 路由/鉴权/审计 |
| `server/admin/adminScript.ts` | 873 | 后台字符串式 UI 主脚本 |
| `server/admin/adminScriptPlus.ts` | 1233 | 后台扩展脚本：态势感知/告警/SSE/命令面板/配置预演 |
| `server/admin/adminEvents.ts` | 113 | 后台 SSE 事件总线与高危审计类型 |
| `server/admin/adminDomain.ts` | 154 | 后台领域门面 |
| `server/admin/adminConfigHistory.ts` | 116 | 现有“完整快照 + 最近 60 条 + tmp/rename”落盘参考 |

## 附录 B：现有命令/状态字段索引

| 关注点 | 位置 |
|---|---|
| 任务领取命令 | `src/core/commands.ts` 的 `factory.campaign.claim` / `claimReady` |
| 任务领取实现 | `src/logic/factory/actions.ts` 的 `claimQuestRewardAccount` |
| 发射/周目重置 | `src/logic/factory/actions.ts` 的 `launchRocketAccount` |
| 任务 ready 锁存 | `src/logic/factory/account.ts` 的 `syncCampaignReadyAccount` |
| 成就统计/判定 | `src/logic/factory/account.ts` 的 `trackAchievementsAccount` / `checkAchievementsAccount` |
| 成就规则 | `src/logic/factory/achievements.ts` 的 `evaluateAchievements` |
| 排行榜算分 | `src/logic/factory/leaderboard.ts` 的 `factoryScoreOf` |
| 玩家档案下发 | `src/core/protocol.ts` 的 `collectPlayerProfiles` |
| 后台玩家/存档读取 | `server/admin/adminDomain.ts` 的 `listPlayers` / `listSaveSummaries` |
| 后台事件流 | `server/admin/adminEvents.ts` 的 `AdminEventBus.publish` / `subscribe` |
| 后台路由 | `server/admin/adminServer.ts` 的 `/api/saves`、`/api/accounts` 等 |
| 现有落盘参考 | `server/admin/adminConfigHistory.ts` 的 `record/persist`（tmp + rename、60 版本） |
| 进度定义落盘 | `src/content/progression/` 原生 JSON + 运行时 `data/progression/published.json`、`draft.json`、`backups/` |
