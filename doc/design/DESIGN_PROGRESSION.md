# Factory-Vue「进度系统」模块化落地规划

> 分支：`FactoryDev`（基于最新 `origin/main` `0c1be4a`）
> 核查日期：2026-12-08（后台控制台第一梯队合并后重新核对）
> 范围：战役任务、成就、排行榜（即 `ToolPanels` 的「进度」页），不含工厂仿真、科技树、波次战斗和市场规则本身
> 方法：按当前代码走查调用链、状态字段、定义来源和后台实现，再给出可落地的分阶段方案

> 基线说明：第一次核查时本地 `main` 停在 `503e1e6`，已 rebase 到 `origin/main 0c1be4a`。最新提交主要变化在后台控制台、文档目录和 UI 视觉体系；**进度系统核心文件（`account.ts`、`campaign.ts`、`achievements.ts`、`leaderboard.ts`、`protocol.ts`）未改动**。`REVIEW_ARCHITECTURE_2026-12-07.md` 与当前代码的任务口径一致：132 条战役任务（以 `pnpm check:docs` 校验为准）。

---

## 0. 结论先行

**适合拆分，但应拆成“领域模块 + 同步事实总线”，不是通用异步事件总线，也不是把工厂仿真改成事件溯源。**

| 决策 | 结论 | 主要依据 |
|---|---|---|
| 是否拆模块 | **是**，拆为独立的 `progression` 领域模块 | `account.ts` 直接 import 成就/战役/波次/前哨/市场；`actions.ts` 直接查 `QUEST_MAP`；`protocol.ts` 直接 import 排行榜；新增一个进度能力要改 6 个以上层次 |
| 总线形态 | **同步、强类型、进程内、每世界一个实例** | `tickFactoryAccountSteps` 已有 `prepare/commit` 生成器边界；服务端和单机共用普通对象；异步总线会破坏 tick 确定性和服务端权威 |
| 状态归属 | `FactoryAccount.progression` 命名空间，保留旧字段做双写镜像 | 现有存档是扁平字段，直接改结构会破坏老存档；双读双写可平滑迁移 |
| 定义管理 | 内置定义继续走代码/内容包；后台新增定义进“版本化 Catalog” | 当前 `campaign.ts`/`achievements.ts` 是 TS 常量，后台无法热改；内容包 schema v1 还没有任务/成就段 |
| 排行榜 | 服务端读模型 + 后台查询；协议层不再算分 | `core/protocol.ts` 的 `collectPlayerProfiles` 直接调用 `factoryScoreOf`，把序列化和业务规则绑在一起 |
| 后台接入 | 复用 `AdminDomainService`、现有鉴权/CSRF/审计和字符串式后台 UI | 后台与游戏同进程，已有唯一的领域读写门面和审计链，不需要另起服务 |
| 明确不做 | 事件溯源、全局异步总线、任意表达式/脚本式成就、服务端私改规则而客户端继续用 TS 常量 | 与现有确定性 tick、内容包哈希、单机/联机共用存档的架构不匹配 |

**适配度评估：7/10。** 收益主要来自“进度域变化不再穿透仿真层”，风险主要来自存档字段迁移、定义版本管理和后台发布时的客户端/服务端一致性。分阶段做可以拿到大部分收益，且每阶段都能独立回退。

---

## 1. 现状核查

### 1.1 相关项目结构

| 层 | 关键目录/文件 | 进度相关职责 |
|---|---|---|
| 类型 | `src/types/factory.ts` | `CampaignGoal`、`CampaignQuest`、`CampaignReward`、`FactoryAccount` |
| 定义 | `src/config/factory/campaign.ts`、`achievements.ts` | 132 条战役任务、12 个成就的静态定义 |
| 规则 | `src/logic/factory/campaign.ts`、`achievements.ts`、`leaderboard.ts`、`cycle.ts` | 目标判定、奖励发放、成就判定、排行榜算分 |
| tick | `src/logic/factory/account.ts` | 每步推进工厂、统计、波次、前哨、市场、成就、战役 ready |
| 命令 | `src/core/commands.ts`、`src/logic/factory/actions.ts` | 领取任务奖励、发射火箭、重置周目 |
| 协议 | `src/core/protocol.ts` | 把玩家档案/工厂分数下发客户端 |
| 前端 | `src/stores/factoryStore.ts`、`src/components/factory/FactoryCampaign.vue`、`FactoryAchievements.vue`、`FactoryLeaderboard.vue`、`src/views/OverviewView.vue` | 任务/成就/排行榜面板与概览卡片 |
| 服务端 | `server/tickLoop.ts`、`server/room.ts`、`server/broadcastService.ts`、`src/core/engine.ts` | 服务端权威 tick 与补丁下发 |
| 后台 | `server/admin/adminServer.ts`、`adminDomain.ts`、`adminScript.ts`、`adminScriptPlus.ts`、`adminEvents.ts`、`adminUi.ts` | 总览/告警/联机设置/在线存档/账号/模组/审计；已有 SSE 事件流、告警、配置历史；仍没有进度管理 |
| 测试 | `scripts/factory-campaign-smoke.ts`、`factory-achievements-smoke.ts`、`factory-progression-smoke.ts`、`admin-console-smoke.ts`、`tests/` | 现有冒烟覆盖，尚无进度模块单测 |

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
  ProgressionPanel.vue         # 可选：统一「进度」三 tab
  FactoryCampaign.vue          # 从 components/factory 迁入或 re-export
  FactoryAchievements.vue
  FactoryLeaderboard.vue

server/progression/
  catalogStore.ts              # draft/published JSON、原子写、备份、revision
  catalogLoader.ts             # 启动加载、校验、注入 GameContext
  leaderboardService.ts        # 服务端读模型/缓存/分页
  adminService.ts              # 后台用例：CRUD/validate/publish/rollback/query

server/admin/
  adminProgressionUi.ts        # 后台进度页 HTML/脚本片段（沿用字符串式 UI）
  adminProgressionRoutes.ts    # 可选：路由注册辅助

tests/progression/
  campaignRules.test.ts
  achievementsRules.test.ts
  stateMigration.test.ts
  catalogValidation.test.ts
  leaderboard.test.ts
  adminProgression.test.ts

scripts/
  progression-boundary-smoke.ts   # 校验禁止 import
  progression-admin-smoke.ts      # 后台 CRUD/发布/回滚/查询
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
  /** stableStringify(catalog) 的 SHA-256；用于客户端/服务端一致性校验 */
  revision: string
  /** 发布版本，单调递增；用于后台展示和回滚 */
  version: number
  chapters: CampaignChapterDef[]
  quests: CampaignQuestDef[]
  achievements: AchievementDefV2[]
  /** 已退役 ID 的墓碑；禁止复用，避免与旧存档的 claimed/unlocked 冲突 */
  retiredQuestIds: string[]
  retiredAchievementIds: string[]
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
  version: number
  tags?: string[]
}
```

约定：

- **`id` 是主键，不是展示名。** 后台改名可以，改 id 必须走“新建 + 旧 id 退役”，不能就地改。
- **`order` 必填。** 当前 `questStatus` 依赖数组顺序；引入 Catalog 后统一按 `chapter` 再按 `order` 排序，避免后台插入导致顺序漂移。
- **章节与任务分离。** `chapters` 只存章节元数据，任务通过 `chapter` 字段归属；UI 适配层再组装成现有 `CampaignChapter.quests` 结构。
- **内置定义不做运行时原地修改。** 把 `CAMPAIGN_REWARD_SCALE` 的放大移到构建/生成阶段，Catalog 里存最终奖励值。
- **后台定义带 `source: 'admin'`**，便于审计和“只显示内置/只显示后台”的过滤；判定逻辑不区分来源。

### 4.2 State：玩家进度状态

```ts
export interface ProgressionState {
  schemaVersion: 2
  /** 上次判定使用的 Catalog 版本；版本变化时触发 re-evaluate */
  catalogRevision: string
  campaign: {
    /** 永久领取记录；跨周目会清空，但保留 retired id 识别能力 */
    claimed: string[]
    /** 已锁存的完成态；周目切换必须与 claimed 一起清空 */
    ready: string[]
    /** ready 锁存时间，便于后台排查“为什么一直可领” */
    readyAt: Record<string, number>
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
   - 未知 id 保留在数组中（可能是后台已退役/回滚的定义），不删除；
   - 写入 `schemaVersion`、`catalogRevision`。
3. 双写镜像：`campaignClaimed = progression.campaign.claimed`、`campaignReady = progression.campaign.ready`、`achievements = progression.achievements.unlocked`、`achStats = progression.achievements.stats`。
4. 读取一律走 `progressionOf(account)`；旧字段只用于旧客户端兼容和回滚。

**不要做的事：** 不要在 `normalizeFactoryAccount` 里因为一个字段缺失就 `account.achStats = createAchievementStats()`。改为逐字段 `typeof` 检查 + 默认值合并；这是现有代码里最现实的数据丢失风险。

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

内置 12 个成就里，`calculator`、`bankrupt` 依赖配方诊断/时间窗口，不适合后台可视化编辑。建议把成就规则分成两类：

```ts
export interface AchievementDefV2 {
  id: string
  name: string
  desc: string
  reward: CampaignReward
  rule: AchievementRule
  enabled: boolean
  source: 'builtin' | 'admin'
  version: number
  /** 隐藏成就：不在列表展示，但仍可判定 */
  hidden?: boolean
}

export type AchievementRule =
  // 后台可创建：累计统计阈值
  | { kind: 'stat'; key: keyof AchievementStats; op: 'gte' | 'eq'; value: number | boolean }
  // 后台可创建：通用计数器（由 FactBus 维护）
  | { kind: 'counter'; key: string; gte: number }
  // 后台可创建：布尔开关
  | { kind: 'flag'; key: string; value: true }
  // 后台可创建：集合/持有类
  | { kind: 'collection'; what: 'allMaterials' | 'allBuildings' | 'allTechs'; min?: number }
  // 内置复杂规则：只读，不允许后台编辑
  | { kind: 'builtin'; evaluator: 'calculator' | 'bankrupt' | 'zeroLoss' | 'miner' }
```

后台只开放 `stat`、`counter`、`flag`、`collection` 四种；`builtin` 在后台显示为“代码实现，只读”。这样既能让“成就新增”真正可用，又不会把任意判定逻辑塞进 JSON。

通用计数器由 `ProgressionService` 在事实回调里维护，建议首批只注册这些稳定 key：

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

不要在后台开放“任意表达式”或“任意公式”，否则校验、性能和作弊面都会失控。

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
| 任务制作 | 章节元数据、任务 CRUD、目标/奖励编辑、排序、启用/停用、复制、JSON 导入导出 | 只允许现有 14 种目标类型和 11 类奖励字段；不做任意脚本 |
| 成就新增 | 数据驱动成就 CRUD（stat/counter/flag/collection） | `calculator`/`bankrupt` 等复杂成就只读展示 |
| 排行榜查询 | 按周目/维度/分页/在线状态/昵称搜索；玩家详情；CSV 导出 | 复用服务端 `LeaderboardService`，与游戏内同一算分函数 |
| 玩家进度查看 | 只读：claimed/ready/unlocked/stats/counters/score | 用于客服排查；不做直接改存档 |
| 发布/回滚 | 草稿校验、发布、历史版本、回滚、审计 | 原子写；发布时在线客户端收到新 Catalog |
| 高风险操作 | 重置玩家进度、删除定义 | 默认不提供；如确需，必须二次确认 + 备份 + 审计 |

### 5.3 接口设计

统一前缀 `/api/progression`。所有写接口要求现有 CSRF 头/会话；返回沿用 `{ ok, ... }`，错误用 400/404/409 + `{ ok:false, error, issues? }`。

| 方法 | 路径 | 用途 | 关键参数/返回 |
|---|---|---|---|
| `GET` | `/api/progression/catalog` | 查看已发布/草稿摘要 | `{ published: {revision,version,quests,achievements,publishedAt}, draft: {...}, issues: [] }` |
| `GET` | `/api/progression/quests?status=published\|draft` | 任务列表 | `{ quests, chapters, total }` |
| `POST` | `/api/progression/quests` | 新建草稿任务 | body: `CampaignQuestDef`；校验 id 唯一、章节/顺序、目标/奖励引用 |
| `PUT` | `/api/progression/quests/:id` | 修改草稿任务 | 不允许改 `id`；可改 `name/desc/order/main/sub/reward/enabled/tags` |
| `DELETE` | `/api/progression/quests/:id` | 退役任务 | 软删除：写 `retiredQuestIds`，不物理删除；已领取记录保留 |
| `POST` | `/api/progression/quests/:id/duplicate` | 复制任务 | 生成新 id（如 `8-1-copy`），默认 disabled |
| `GET` | `/api/progression/achievements?status=...` | 成就列表 | 返回 `rule` 与 `builtin` 标记 |
| `POST` | `/api/progression/achievements` | 新建数据驱动成就 | body: `AchievementDefV2`；`rule.kind` 只允许四种 |
| `PUT` | `/api/progression/achievements/:id` | 修改草稿成就 | 不可改 id；内置复杂成就只读 |
| `DELETE` | `/api/progression/achievements/:id` | 退役成就 | 软删除；已解锁记录保留 |
| `POST` | `/api/progression/validate` | 校验草稿 | 返回 `issues: [{path, code, message, level}]`；不写盘 |
| `POST` | `/api/progression/publish` | 发布草稿 | `{ note }`；校验通过后原子写、bump revision、广播、审计 |
| `POST` | `/api/progression/rollback` | 回滚 | `{ version }`；加载备份 + 校验 + 原子替换 |
| `GET` | `/api/leaderboard` | 排行榜查询 | `cycle/category/page/pageSize/search/online`；返回 `LeaderboardPage` |
| `GET` | `/api/leaderboard/player/:id` | 玩家分数详情 | `{ score, breakdown, ranks, updatedAt }` |
| `GET` | `/api/progression/players/:id` | 玩家进度详情（只读） | `{ campaign, achievements, stats, counters, catalogRevision }` |
| `GET` | `/api/progression/players/:id/export` | 导出玩家进度 JSON | 客服排查用；不包含令牌/密码 |

请求示例（任务）：

```json
{
  "id": "8-1",
  "chapter": 8,
  "order": 1,
  "name": "新纪元",
  "desc": "在第八章节迈出第一步",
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
  "id": "veteranLauncher",
  "name": "老练发射员",
  "desc": "累计发射 30 次",
  "rule": { "kind": "counter", "key": "launch.count", "gte": 30 },
  "reward": { "darkMatter": 500 },
  "enabled": true
}
```

校验规则（必须）：

- id 唯一、非空、长度受限；不得与内置/已退役 id 冲突。
- `chapter` 必须存在于 `chapters`；`order` 在章节内唯一。
- `main` 和 `sub` 的目标类型必须在 14 种白名单内；`target` 必须能在当前 `ContentIndex` 解析（材料/建筑/科技/载荷/舰船/发电机械/波次号）。
- `amount` 为正数；`wave` 为正整数且在合理波次上限内；`produce` 的 amount 为每秒产能。
- 奖励 key 必须能在当前内容/配置中解析；`suit` 只能是 `basic/reinforced/modular`；`moduleSlotBonus` 有上限。
- 成就 `rule.key` 必须在服务端注册的 `CounterKey` 列表中；不允许任意字符串。
- 发布前必须通过全部 error 级校验；warning 可确认后发布。

### 5.4 发布、分发与客户端一致性

这是本方案最需要说清楚的一点：**不能让服务端用后台 JSON 判定、客户端还继续用打包时的 TS 常量。** 否则玩家看到的任务进度、成就列表会和实际发奖不一致。

推荐 v1 分发链路：

1. 服务端启动时从 `data/progression/published.json` 加载 Catalog；不存在则用内置 Catalog。
2. `welcome` 消息增加可选字段：
   ```ts
   progression?: {
     revision: string
     version: number
     catalog: ProgressionCatalog
   }
   ```
   客户端 `progressionCatalogStore` 用它覆盖内置 Catalog；单机/旧服务端没有该字段时回退内置 Catalog。
3. 后台发布成功后：
   - 在 tick 间隙原子替换 `GameContext.progression.catalog`；
   - 通过新增的 `progression.catalog` 消息广播给在线客户端（旧客户端会忽略未知消息，继续显示内置目录；服务端仍按新 Catalog 判定）；
   - 客户端收到后替换 Catalog，重新渲染任务/成就列表；
   - `AdminEventBus.publish` 推送一条 `admin.progression.catalog.publish` 审计事件，后台事件流和告警页即时可见。
4. 若团队不接受“旧客户端看不到后台新增任务”，则在启用后台定义时把 `PROTOCOL_VERSION` 提升一版，并在 join 时拒绝旧客户端；这属于产品决策，不是技术必需。
5. 单机模式明确只使用内置 Catalog；后台新增定义只对联机服生效。若要让单机也吃到，后续把 Catalog 导出为内容包/内置文件再发版。

**为什么 v1 不直接塞进内容包：**

- `ContentIndex` 目前只有 `items/recipes/buildings/techs/categories` 五类，没有 tasks/achievements；要加就得动 `ContentPackBundle`、`ContentIndex`、哈希、校验、加载器和 schema 版本。
- `runtime.ts` 的 `qualify(packId, id)` 会给非 core 包的 id 加 `packId:` 前缀；现有任务 id 是 `1-1` 这类存档主键，直接搬进内容包会改变 id，触发老存档迁移。
- 后台模组启用当前是 `restartRequired: true`；后台“制作任务”如果每次都要重启，体验不可接受。

因此 v1 用独立 Catalog + welcome 分发，v2 再在 `ContentSchemaVersion` 升级时把 Catalog 折进内容包，复用现有哈希/allowlist/回滚。这样既不新造资源系统，也不强行改内容包契约。

### 5.5 后台页面结构

新增「进度」导航页，内部三个 tab：

**任务制作**

- 左侧章节树（章节名/顺序/启用状态），右侧任务列表（id、名称、章节、顺序、启用、目标摘要、奖励摘要）。
- 编辑器：基础信息、主目标、子目标列表、奖励（材料/载荷/装备/舰船/暗物质/建筑/等级/配方/加成/模块槽/工程服）、标签、启用。
- 目标编辑器按 `CampaignGoalType` 渲染对应 target 选择器：材料选择器、建筑选择器、科技选择器、舰船选择器、波次数字输入、发电机械选择器。
- 顶部按钮：新建、复制、校验、保存草稿、发布、回滚、导入/导出 JSON。
- 右侧预览：用与游戏内相同的 `questStatus/goalProgress` 渲染当前任务卡，支持选择一名在线玩家做“只读预览”。

**成就**

- 列表：id、名称、规则类型、阈值、奖励、启用、来源（内置/后台）。
- 编辑器：名称/描述/奖励 + 规则类型选择；`counter` 只能选服务端注册的 key；`builtin` 只读并标注“代码实现”。
- 发布前校验：奖励 key、规则 key、id 冲突。

**排行榜**

- 过滤器：周目、维度、在线状态、昵称搜索。
- 表格：名次、玩家、产能、发射、最高波次、前哨、在线、最后在线时间。
- 分页 + CSV 导出；点击行打开玩家进度详情（只读），显示 claimed/ready/unlocked/stats/score breakdown。
- “刷新快照”按钮只重建服务端缓存，不改玩家数据。

### 5.6 后台 UI 对接点（具体文件）

- `server/admin/adminUi.ts`：在「在线存档」之后增加 `<button data-view="progression">进度</button>`；导航现在是 7 项（总览/告警/联机设置/在线存档/账号/模组/审计日志），`#view` 容器不变。
- `server/admin/adminScript.ts`：
  - `state` 增加 `progression: null`、`progressionTab: 'quests'`；
  - `loadView` 增加 `else if (view === 'progression')` 分支，调用 `loadProgression()`；
  - 为控制单文件体积，把渲染函数放到 `adminProgressionUi.ts` 的字符串片段 `ADMIN_PROGRESSION_SCRIPT`，在 `ADMIN_SCRIPT` 末尾、`${ADMIN_SCRIPT_PLUS}` 之后拼接；现有 IIFE 的 `state/api/esc/toast` 词法作用域可直接共享。
- `server/admin/adminScriptPlus.ts`：`viewTitles()` 增加 `progression: '进度与排行榜'`；若进度页也接 SSE，事件处理沿用 `initExtensions` 里已有的 `EventSource`。
- `server/admin/adminStyles.ts`：复用现有 `.card/.table/.field/.btn`，只补编辑器双栏、目标行、排行榜表格的少量样式；符合 `DESIGN_UI_SYSTEM.md` 的后台控制台层令牌。
- `server/admin/adminServer.ts`：新增 `adminProgressionRoutes.ts`，在 `adminServer` 的请求入口按 `pathname.startsWith('/api/progression')` / `pathname === '/api/leaderboard'` 挂载；不要把十几条路由塞进 1591 行的主 switch。所有写操作调用 `AdminDomainService` 上的进度方法，并 `appendAudit`。
- `server/admin/adminEvents.ts`：发布/回滚调用 `AdminEventBus.publish({ kind: 'audit', level: 'warn', ... })`；把 `admin.progression.catalog.publish`、`admin.progression.catalog.rollback` 加入 `HIGH_RISK_AUDIT_TYPES`，让后台事件流即时提醒。
- `doc/design/DESIGN_ADMIN_CONSOLE.md`：落地后在模块表新增 `M14 进度与成就`，避免后台能力清单与实现脱节。

审计事件建议：

```text
admin.progression.quest.create
admin.progression.quest.update
admin.progression.quest.retire
admin.progression.achievement.create
admin.progression.achievement.update
admin.progression.achievement.retire
admin.progression.catalog.validate
admin.progression.catalog.publish
admin.progression.catalog.rollback
admin.leaderboard.query
```

审计只记录 id、revision、操作者、时间、变更摘要；不记录完整奖励 JSON（避免日志过大），完整版本留在 `data/progression/backups/`。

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
- **修复两个 P0 语义问题：**
  1. 发射后同时清空 `campaignReady` 与 `campaignClaimed`；
  2. `normalizeFactoryAccount` 对 `achStats` 改为逐字段合并，不整体重置。
- 更新 `check-doc-counts.mjs` 的读取路径。

**退出标准：** `pnpm test:factory` 全绿；行为快照不变（除两个明确修复）；`check:docs` 通过；没有新增循环依赖。

### Phase 2：状态命名空间 + 服务 + 同步事实总线（核心阶段）

- 增加 `FactoryAccount.progression`，实现 `normalizeProgression` 与双读双写。
- 新增 `logic/progression/service.ts`：订阅 `factory.step`/`wave.settled`/`launch` 事实，维护 stats/counters/ready/unlocked。
- 在 `tickFactoryAccountSteps` 的 `commit` 之后增加 `settled` 阶段（或等价的 post-commit 回调），由 `ProgressionService` 处理；`account.ts` 不再直接 import campaign/achievements。
- `claimQuestRewardAccount` 改为调用 `ProgressionService.claim`；`actions.ts` 保留薄兼容包装。
- `launchRocketAccount` 去掉 `achStats.minimalLaunch` 写入，改为在命令成功后发 `factory.launch` 事实；`ProgressionService` 记录“建筑数 ≤20 时发射”。
- 新增 `GameContext.progression` 可选字段；单机/服务端各自组装。
- UI 增加 `progressionStore` 读模型；`FactoryCampaign`/`FactoryAchievements` 改读 selector，不直接 import 定义。

**退出标准：** 老存档加载后 `progression` 正确生成；新存档 round-trip 后旧字段与新字段一致；`smoke:factory-cycle` 证明发射后 ready 清空；`smoke:factory-progression` 的 tick 开销不超过基线 5%；单机/联机行为一致。

### Phase 3：排行榜服务端读模型 + 协议解耦

- `LeaderboardService`：按周目缓存分数、60 秒刷新、分页查询、`productionMaterialRates` 冷启动回退。
- `core/protocol.ts` 删除 `factoryScoreOf` import；`collectPlayerProfiles` 接受注入的 `profileFactory`/`scoreOf`，或由 `broadcastService` 传入共享 profiles。
- 服务端广播使用 `LeaderboardService`/共享 profiles，客户端仍可用实时 profile；算分函数单一来源。
- 删除或隔离 `cycleRankingLogic.ts`：标记为 legacy，只保留给历史 smoke；不再作为任何新 UI/接口的数据源。
- 修正 `FactoryLeaderboard.vue` 的“每小时刷新”文案，或真的加 60 秒刷新；不要保留错误承诺。

**退出标准：** `grep` 证明 `core/protocol.ts` 不再依赖 `logic/factory/leaderboard`；后台排行榜查询与游戏内同周目同维度排序一致；服务端重启后 `production` 不无故归零（stale 标记正确）。

### Phase 4：后台 Catalog + 任务/成就制作 + 排行榜页面

- `CatalogStore`：`draft.json`/`published.json`/`backups/`，原子写（tmp + rename），revision 计算，启动加载。
- `ProgressionAdminService`：CRUD、校验、发布、回滚、玩家进度只读、排行榜查询。
- `adminServer` 路由 + `AdminDomainService` 门面 + 审计；路由拆到 `adminProgressionRoutes.ts`，并接入 `AdminEventBus` SSE。
- `adminUi/adminScript/adminScriptPlus/adminStyles` 增加「进度」页三 tab；`adminProgressionUi.ts` 承载复杂渲染。
- 定义分发：`welcome.progression` + `progression.catalog` 广播；客户端 `progressionCatalogStore` 合并。
- 校验器复用 `ContentIndex` 的 `buildingById/techById/recipeById/itemById`，不另建 ID 表。
- 后台设计文档 `doc/design/DESIGN_ADMIN_CONSOLE.md` 增加 M14 进度与成就模块。

**退出标准：** 后台能新建一条任务、通过校验、发布，在线客户端在下一个消息周期看到；能回滚到上一版本；非法目标/奖励被 400 拒绝并给出字段级错误；所有写操作有审计；排行榜分页/搜索/CSV 可用。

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
| R4 | 任务 id 变更/复用 | 后台改名、删除后重建 | 旧 `claimed/ready` 对不上，可能重复发奖 | id 永久稳定；删除走 `retiredQuestIds` 墓碑；禁止复用；后台只允许改 name/desc/order/reward，不允许改 id |
| R5 | 成就定义删除后重复解锁 | 后台删成就再新建同 id | 已发奖励再发一次 | `achievements.unlocked` 永久保留；id 不复用；奖励幂等键；后台软删除 |
| R6 | Catalog 版本变化导致 ready 误判 | 发布新任务/改目标/回滚 | 已完成任务显示未完成，或反之 | `catalogRevision` 变化时只重新评估“未 claimed”的任务；ready 已锁存的保留至领取；后台预览显示影响范围 |
| R7 | 联机/单机 Catalog 不一致 | 后台定义只在服务端；单机仍用内置 | 玩家切换模式后看到不同任务 | 单机明确只用内置；联机客户端从 welcome 拿 Catalog；未知 id 保留不删；导出/内置化流程 |
| R8 | 旧客户端不认新 Catalog | 服务端启用后台任务，旧客户端仍用 TS 常量 | 旧客户端看不到新任务，但服务端按新规则判定 | 旧客户端忽略未知消息、继续内置目录；若必须一致，提升 `PROTOCOL_VERSION` 并拒绝旧客户端；发布页提示兼容版本 |
| R9 | 重启后排行榜产能为 0 | `productionWindow` 是内存 WeakMap | 后台排行榜/游戏内产能排名突然掉底 | `productionMaterialRates` 持久化回退；`stale` 标记；快照持久化可选；重启冒烟 |
| R10 | 奖励被上限吞掉但仍标记领取 | 建筑实例满、等级满、配方已解锁 | 玩家少拿奖励，客服投诉 | `RewardApplyResult.skipped`；按设计书 §10.4 折算补偿；领取前预检；后台奖励上限校验 |
| R11 | 内容包 id 前缀改变任务主键 | v2 把定义搬进非 core 内容包 | 老存档 `1-1` 对不上 `pack:1-1` | 迁移时保留 core 原 id / alias 映射；`canonicalToLegacyId` 只对 core 生效；上线前做全量 id 对照 |
| R12 | 发布与 tick 并发 | 后台在 tick/插件 await 期间发布 | 一半玩家用旧 Catalog、一半用新 Catalog | 发布排到 tick 边界；Catalog 对象原子替换；发布前暂停接受新 claim；审计 revision |
| R13 | 总线性能退化 | 每个槽位/材料都发事件 | tick 变慢、GC 压力 | 每步一条聚合事实；规则只读 `ProgressionQuery`；`bench:capacity` 对比；禁止 wildcard |
| R14 | 文档/计数校验失效 | 定义迁走后 `check-doc-counts` 仍读旧文件 | CI 误报/漏报 | Phase 1 同步更新路径；保留稳定 re-export 或显式改脚本；`pnpm check:docs` 纳入门禁 |

**迁移原则：**

- 先“双读双写”，再“读新写新”，最后“删旧字段”；不要一步到位。
- 任何 id 变更都必须有 alias 表；任何删除都必须软删除 + 墓碑。
- 任何后台发布都必须可回滚；回滚只换 Catalog，不回滚玩家已得奖励（避免二次发奖）。

---

## 8. 验收标准

### 8.1 功能验收

- [ ] 现有 132 条任务、12 个成就的判定结果与 Phase 0 快照一致（除明确修复的 `campaignReady` 问题）。
- [ ] 老存档（无 `progression` 字段）加载后，`campaignClaimed`/`campaignReady`/`achievements`/`achStats` 全部保留，不出现归零。
- [ ] 新存档保存 → 重新加载 → 旧字段与新 `progression` 字段一致。
- [ ] 发射火箭后，`campaignReady` 与 `campaignClaimed` 同时清空；新周目不能直接领取上一周目 ready 的任务。
- [ ] 成就只解锁一次、只发一次奖励；周目切换不清空成就。
- [ ] 游戏内排行榜与后台排行榜在同一周目、同一维度、同一数据快照下排序一致；重启后 `production` 不无故归零。
- [ ] 后台能完成“新建章节/任务 → 校验 → 发布 → 在线客户端看到 → 回滚”的完整链路。
- [ ] 后台能新建一个 `counter` 成就，玩家达成后解锁并只发一次奖励。
- [ ] 后台非法输入（不存在的材料/建筑/科技、重复 id、负数量、非法奖励字段）返回 400 + 字段级错误。

### 8.2 技术验收

- [ ] `pnpm typecheck` 通过。
- [ ] `pnpm lint` 通过。
- [ ] `pnpm test:unit` 通过，新增 `tests/progression/*` 覆盖规则/迁移/校验/排行榜。
- [ ] `pnpm test:factory` 通过（含 `smoke:factory-campaign`、`smoke:factory-achievements`、`smoke:factory-cycle`、`smoke:factory-progression`）。
- [ ] `pnpm smoke:admin-console` 通过；新增的 `smoke:progression-admin` 与 `smoke:admin-console` 一起进入发布门禁。
- [ ] `pnpm check:docs` 通过，任务计数仍为 132（后台新增不计入内置 README 口径）。
- [ ] `scripts/progression-boundary-smoke.ts` 通过：`logic/progression/rules` 无禁止 import；`core/protocol.ts` 不 import 排行榜；`account.ts` 不 import 进度规则。
- [ ] `scripts/progression-admin-smoke.ts` 通过：鉴权/CSRF/校验/发布/回滚/审计/排行榜分页。
- [ ] 同一存档、同一机器，`bench:capacity` 的 tick 时间相对 Phase 0 基线不超过 +5%。
- [ ] 发布 500 条任务/200 个成就的 Catalog，后台列表分页与客户端渲染不出现明显卡顿（目标 P95 < 100ms，按实际机器校准）。

### 8.3 安全与运维验收

- [ ] 所有写接口必须登录 + CSRF；未登录返回 401，缺 CSRF 返回 403。
- [ ] 所有创建/修改/退役/发布/回滚/查询写审计；审计不含完整奖励 JSON/令牌。
- [ ] 后台渲染对名称/描述做转义，禁止 HTML 注入；长度限制生效。
- [ ] `data/progression/published.json` 原子写；发布失败不破坏当前版本；备份可回滚。
- [ ] 发布/回滚演练：至少两次连续发布 + 一次回滚，在线客户端不崩、玩家状态不丢。

### 8.4 文档验收

- [ ] `doc/guides/GUIDE_ARCHITECTURE.md` 增加 progression 模块边界与依赖图。
- [ ] `doc/guides/GUIDE_FEATURE_MAP.md` 更新任务/成就/排行榜入口和后台入口。
- [ ] `doc/design/DESIGN_FACTORY.md` §10 更新“任务定义来源/后台制作/成就规则限制”。
- [ ] `doc/design/DESIGN_ADMIN_CONSOLE.md` 增加 M14 进度与成就模块。
- [ ] `doc/README.md` 索引登记；`README.md` 任务计数口径不变（132 条内置）；后台新增定义单独说明。

---

## 9. 建议的下一步

1. **先做 Phase 0 + Phase 1**：抽规则、建 Catalog 外壳、补行为快照，同时修 `campaignReady` 和 `achStats` 两个 P0 问题。这一步不改 tick 主体，风险最低，但能立刻止住“周目刷任务奖励”和“迁移丢成就统计”的隐患。
2. **再做 Phase 2**：引入 `ProgressionState` + `ProgressionService` + 同步事实总线，把 `account.ts` 里的直接调用移出去。这是模块化的核心，不宜和后台改造混在一个 PR。
3. **后台放 Phase 4**：等 Catalog/State 稳定后再做 CRUD/发布/排行榜页面，避免后台先于运行时契约落地。
4. **开工前需要确认 3 个产品决策：**
   - 后台新增任务是只对联机服生效，还是也要能导出给单机/内置？
   - 内置 132 条任务是否允许后台直接编辑，还是只能“新增/复制”，内置保持只读？
   - 后台发布后，旧客户端是“忽略新任务继续玩”，还是提升协议版本强制更新？

如果只能先做一件事：**先修 `campaignReady` 周目清空问题，并把 `achStats` 归一化改成逐字段合并。** 这两个是当前代码里最确定的正确性/数据风险，且不依赖任何模块化重构。

---

## 附录 A：关键文件与规模

| 文件 | 行数 | 说明 |
|---|---:|---|
| `src/config/factory/campaign.ts` | 440 | 132 条任务、7 章、奖励放大副作用 |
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
