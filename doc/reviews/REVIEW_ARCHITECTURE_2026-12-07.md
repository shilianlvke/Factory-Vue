# Factory-Vue 架构与模块化评估报告

- 评估日期：2026-12-07
- 评估对象：`d:\PyPRG\Factory-Vue`，`v2.0.0`，`main` 分支
- 评估范围：`src/`（前端）、`server/`（Node 服务端）、`scripts/`、`mods/`、`plugins-src/` 与 `doc/`
- 评估方式：静态代码阅读、模块依赖抽样、代码规模统计、关键链路核对、1 项运行时验证
- 说明：本报告中的所有判断均来自仓库代码与文档；百分比与评分为基于证据的内部估计，不是精确度量。

---

## 1. 执行摘要

**总体判断：架构意图清晰、运行时能力扎实，但实现层存在明显的“架构债”。** 项目已经把“无头核心 + 命令唯一写入口 + 服务端权威 + 内容包 + 受控插件”这套设计写进文档，并在不少链路中真实落地；但核心层、逻辑层、内容层、插件层之间仍有反向依赖和全局单例，多个模块演化成了超大文件，且缺少 lint、单元测试、CI 与可观测性。当前形态适合内测与小规模社区服务器，距离“可长期低成本维护、可商业化运营”的平台还有明显差距。

**模块化评分（0–5，5 为最好）：**

| 维度 | 前端 | 后端 | 说明 |
| --- | ---: | ---: | --- |
| 职责划分 | 3.0 | 2.5 | 前端分层意图清楚，但视图/Store 承担过多；后端 `Room` 跨域严重 |
| 模块边界 | 2.5 | 2.5 | 内容/插件/核心边界存在双向依赖；服务端领域边界被 `Room` 穿透 |
| 依赖关系 | 2.0 | 3.0 | 前端核心层反向依赖配置与逻辑；后端依赖方向相对清楚 |
| 耦合控制 | 2.5 | 2.5 | 全局单例、超大模块、配置双份、共享可变状态 |
| 复用性 | 3.5 | 4.0 | 命令层、内容运行时、插件运行时、核心逻辑可被单机/联机复用 |
| 可维护性 | 2.5 | 2.5 | 类型严格、文档充分，但超大文件、遗留双栈、无 CI/单测 |
| **综合** | **2.7** | **2.8** | 评级约为 **B-** / **C+**，属于“可运行、可扩展，但演进成本偏高” |

**最值得肯定的五件事：**

1. **命令层真正复用了**：`src/core/commands.ts` 是前后端共用的写入口，服务端通过 `applyCommand` 二次校验，单机通过 `dispatchCommand` 派发，方向正确。
2. **内容包不是摆设**：`core` 内容包、schema 校验、命名空间、补丁、稳定哈希、浏览器导入、服务端目录加载均已落地，官方内容与第三方内容走同一条装配管线。
3. **插件隔离达到可用水平**：WASM、能力白名单、Worker 隔离、100 ms 硬超时、16 MiB 内存上限、Ed25519 签名、allowlist、吊销、strict/compat 内容策略，明显强于一般“脚本模组”。
4. **联机链路完整**：协议版本、握手校验、快照/增量补丁、服务端权威世界、断线冻结与离线补算、账号设备绑定、后台存档管理都已形成闭环。
5. **测试广度不错**：27 个 smoke 脚本覆盖引擎、市场、战役、成就、派系、进度、依赖、信号、插件、服务端与账号后台，构建前还有内容校验与 i18n 校验。

**最需要警惕的六件事：**

1. **可远程触发的进程级 DoS**：游戏 HTTP 静态服务对畸形 URL 没有兜底，`decodeURIComponent` 抛出的 `URIError` 会直接终止 Node 进程。已用最小复现验证。
2. **后台管理默认暴露**：默认 `0.0.0.0`、默认密码 `123456`、限流地址信任可伪造的 `X-Forwarded-For`，Docker Compose 默认映射后台端口。
3. **账号令牌可被用于新设备接管**：令牌校验不绑定 `deviceId`，`deviceSecret` 是可选的，且令牌无过期时间；令牌在浏览器与 `world.json` 中均明文保存。
4. **信任锚不是密码学哈希**：内容哈希、插件 `codeHash`、`contentHash` 都是 64 位非密码学哈希，却被用于联机一致性、allowlist 与签名 payload。
5. **超大模块**：`Room`、`PluginSupervisor`、`adminUi`、`OverviewView`、`FactoryRecipeCatalog`、`logic/factory/engine` 都是 1k–2.5k 行级文件，变更风险高。
6. **质量门禁缺失**：没有 ESLint/Prettier、没有 Vitest/Jest 单测、没有 GitHub Actions；现有 smoke 覆盖面广但隔离性差、无覆盖率。

> 商业化相关的法务与授权风险单独见 [四方向战略评估](REVIEW_STRATEGY_2026-12-07.md)。本报告聚焦技术架构。

---

## 2. 评估范围、方法与口径

### 2.1 范围

| 范围 | 是否纳入 | 说明 |
| --- | --- | --- |
| `src/` | 是 | Vue 3 + TypeScript 前端、无头核心、逻辑、内容包、插件、网络与 Store |
| `server/` | 是 | Node.js HTTP + WebSocket 服务端、账号、存档、后台管理 |
| `scripts/` | 是 | 内容 CLI、构建脚本、27 个 smoke 脚本 |
| `mods/`、`plugins-src/` | 是 | 内容包与 WASM 插件示例 |
| `doc/` | 是 | 作为设计意图与已知边界的对照材料 |
| `node_modules/`、`docs/` 构建产物 | 否 | 生成物，不反映架构 |
| `.trae-html-share-packages/`、`moonbit/` | 否 | 当前工作区未跟踪目录，未参与构建 |

### 2.2 方法

- 统计 `src/`、`server/`、`scripts/` 的文件数、行数与最大文件；
- 抽样读取核心链路：命令、tick、内容装配、插件加载、握手、账号、存档、后台；
- 检查关键 import 方向与全局单例；
- 用最小 Node 脚本验证畸形 URL 的运行时行为；
- 对照 `doc/ARCHITECTURE.md`、`doc/CONTENT_PACK_PHASE1.md`、`doc/PLUGIN_SDK.md`、`doc/ACCOUNT_ADMIN.md`、`doc/MULTIPLAYER.md` 中的设计声明与已知边界。

### 2.3 评分口径

| 分数 | 含义 |
| ---: | --- |
| 5 | 边界清楚、依赖单向、可独立测试、替换成本低 |
| 4 | 偶有越界，但整体可控，测试与文档基本齐全 |
| 3 | 能工作，但存在明显耦合或职责混合，需要谨慎修改 |
| 2 | 依赖混乱或超大模块，修改容易引发连锁问题 |
| 1 | 几乎无法独立理解/测试/替换 |

### 2.4 局限

- 未做全量动态性能压测、未做多节点/多房间并发验证；
- 未穷举所有 import 环，只对高价值链路做抽样；
- 行数统计含空行差异，报告中统一用“约”；
- 未评估 UI 视觉、可访问性与玩法平衡本身。

---

## 3. 系统全景

### 3.1 运行形态

```text
浏览器（Vue 3 + Pinia + Vue Router）
  ├─ 单机模式：src/core + src/logic 在浏览器内 tick，存档写 IndexedDB/localStorage
  └─ 联机模式：WebSocket 提交命令，应用服务端快照/增量补丁
                         │
                         ▼
                Node.js 单进程服务端
                server/app.ts + Room + ws
                         │
          ┌──────────────┼──────────────┐
          ▼              ▼              ▼
     world.json     players/*.json   backups/*
```

服务端同时托管前端静态资源、WebSocket 游戏协议、`/health`、`/api/info` 与独立后台管理端口。设计原则见 [doc/ARCHITECTURE.md](../guides/GUIDE_ARCHITECTURE.md#L5-L11)。

### 3.2 代码规模

| 区域 | 文件数（约） | 行数（约） | 备注 |
| --- | ---: | ---: | --- |
| `src/components` | 201 | 18,900 | 其中 `ui/` 116 个 shadcn-vue 组件，`factory/` 32 个 |
| `src/views` | 12 | 9,200 | `OverviewView`、`GalaxyView`、`FactoryView` 为大头 |
| `src/logic` | 32 | 6,700 | `logic/factory/engine.ts` 1,817 行 |
| `src/content` | 17 | 5,600 | `runtime.ts` 793 行，`loaderBrowser.ts` 335 行 |
| `src/config` | 23 | 3,500 | 含 `gameConfig.ts` 1,622 行遗留配置 |
| `src/plugins` | 15 | 3,000 | `supervisor.ts` 1,206 行 |
| `src/stores` | 9 | 2,000 | `netStore.ts` 678 行、`factoryStore.ts` 490 行 |
| `src/core` | 11 | 1,850 | `commands.ts` 711 行、`protocol.ts` 533 行 |
| `src` 其他 | 约 70 | 约 8,800 | composables、net、services、types、utils、styles、locales |
| `server` | 19 | 约 5,600 | `room.ts` 约 1,176 行、`accounts.ts` 710 行、`adminServer.ts` 755 行、`adminUi.ts` 1,095 行 |
| `scripts` | 约 30 | 约 4,300 | 27 个 smoke 脚本 |
| **合计** | **约 412 个 TS/Vue** | **约 66,500 行** | 不含 JSON 内容、CSS 与构建产物 |

### 3.3 模块地图

| 模块 | 职责 | 关键文件 | 边界质量 |
| --- | --- | --- | --- |
| `src/core` | 世界、tick、命令、协议、工厂增量、星门相位 | `world.ts`、`engine.ts`、`commands.ts`、`protocol.ts` | 中：命令层清晰，但反向依赖 `config/logic/plugins` |
| `src/logic` | 纯规则与数值计算 | `logic/factory/*`、`galaxyGen.ts`、`gateCaptureLogic.ts` | 中：大量规则可复用，但通过 `gameContent` 读取全局内容 |
| `src/content` | 内容包编译、校验、加载、存档兼容 | `runtime.ts`、`schema.ts`、`loaderBrowser.ts`、`saveCompat.ts` | 中：运行时完整，但与插件契约互相引用 |
| `src/plugins` | WASM 监督器、注册表、信任、Worker 沙箱 | `supervisor.ts`、`trust.ts`、`sandbox/*` | 中：安全边界强，但 `supervisor` 职责过多 |
| `src/net` | WebSocket 客户端、消息映射、快照/补丁应用 | `onlineClient.ts`、`messages.ts`、`apply.ts` | 较好：只负责连接与消息 |
| `src/stores` | Pinia 状态与 UI 适配 | `gameStore.ts`、`factoryStore.ts`、`netStore.ts` | 中低：`netStore` 混合传输、账号与持久化 |
| `src/views` | 路由页面 | `OverviewView.vue`、`FactoryView.vue`、`GalaxyView.vue` | 中低：页面直接 import 逻辑与配置，聚合逻辑重 |
| `src/components` | 通用与业务组件 | `factory/*`、`settings/*`、`shell/*`、`ui/*` | 中：业务组件可用，但大文件多 |
| `src/services` | 单机存档、IndexedDB、WebDAV | `gamePersistence.ts`、`saveStorage.ts` | 较好：目标单一 |
| `server` | HTTP + WS + 权威世界 + 账号 + 后台 | `app.ts`、`room.ts`、`accounts.ts`、`persist.ts`、`admin/*` | 中：账号拆出较好，`Room` 仍是上帝类 |

### 3.4 设计原则与落地差距

| 文档原则 | 实际落地 | 差距 |
| --- | --- | --- |
| 无头核心，不依赖 DOM | `core/world`、`core/engine`、`core/commands` 基本无 DOM；`core/gameSession.ts` 使用 Vue `ref` | 核心层并非完全无框架；核心还依赖 `config`、`logic`、`plugins` |
| 命令唯一写入口 | UI 通过 `dispatchCommand` 派发；服务端复用 `applyCommand` | 基本成立；但视图仍直接读逻辑与配置，插件命令另有一条受控通道 |
| 服务端权威 | 联机由 `Room` 推进世界，客户端只提交命令 | 成立；单机仍是本地权威 |
| 内容与代码分离 | 物品、配方、建筑、科技、分类、图标、本地化已进 `core` 包 | `balance.ts`、`campaign.ts`、`achievements`、`market`、`ships`、`equipment` 仍是 TS 常量；`gameContent` 仍是兼容门面 |
| 插件受控执行 | Worker + 能力白名单 + 超时 + 签名 + allowlist | 成立；但插件 tick 串行、Worker 数量无全局预算 |

结论：设计原则不是空话，但“内容与代码分离”和“无头核心”只完成了一半。架构文档描述的是目标态，代码处于迁移中间态。

---

## 4. 前端架构评估

### 4.1 职责划分

**做得好的部分：**

- `src/core/commands.ts` 把可序列化的玩家意图集中为 `GameCommand` 联合类型，单机与服务端共用，避免了“UI 直接改状态”的常见问题。
- `src/net/onlineClient.ts` 只负责连接、重连、收发消息，不碰游戏状态，边界清楚。
- `src/services/saveStorage.ts` 把 IndexedDB/localStorage 差异封装成同步存储接口，让上层持久化逻辑不需要改成异步。
- `src/content` 与 `src/plugins` 都有相对独立的 schema、校验和运行时，具备被其他宿主复用的潜力。

**主要问题：**

| 位置 | 现象 | 影响 |
| --- | --- | --- |
| `src/views/OverviewView.vue` | 约 2,500 行，脚本约 400 行，包含电力、仓储、科技、战役、成就等大量聚合计算 | 页面成为“第二逻辑层”，难以复用与单测 |
| `src/views/FactoryView.vue` | 约 1,700 行，直接 import `BUILDINGS`、`RECIPE_MAP`、`MATERIALS` 与 `logic/factory/engine` | 页面同时承担交互、布局、规则读取 |
| `src/components/factory/FactoryRecipeCatalog.vue` | 约 2,100 行，模板/样式占大头 | 单文件过大，审阅与样式隔离困难 |
| `src/stores/netStore.ts` | 678 行，混合连接参数、账号操作、单机存档备份、补丁应用 | Store 职责过宽，测试需要大量 mock |
| `src/stores/factoryStore.ts` | 490 行，混合状态适配、命令派发、插件、市场、战役摘要 | 业务规则与状态容器边界模糊 |
| `src/composables/useGameRuntime.ts` | 425 行，负责运行时启动、tick、通知、Konami、路由监听、成就提示 | 组合式函数变成“应用编排器” |

### 4.2 模块边界

前端模块边界的主要问题不是“目录没分”，而是“依赖方向没有守住”。

**实际依赖方向（抽样）：**

```text
views/components
  ├─→ stores
  │     ├─→ core/runtime、core/gameSession
  │     ├─→ logic/factory/*
  │     ├─→ net/*
  │     └─→ services/*
  ├─→ logic/factory/*（31 处）
  ├─→ core/*（7 处）
  └─→ content/gameContent（20 处）

core
  ├─→ config/galaxyConfig、config/factory/balance
  ├─→ logic/factory/actions、logic/factory/account、logic/gameLogic
  └─→ plugins/active

logic/factory/*
  ├─→ content/gameContent
  ├─→ content/active
  └─→ plugins/active

plugins/supervisor
  ├─→ logic/factory/engine（类型）
  ├─→ types/factory
  └─→ content/runtime（类型）

content/loaderBrowser
  └─→ plugins/schema（运行时常量）
```

这说明“`core` 是最底层、`logic` 只依赖纯类型”的目标没有完全实现。`core` 反向依赖 `config` 与 `logic`，`logic` 又通过全局单例依赖 `content` 与 `plugins`，`content` 与 `plugins` 的契约互相引用。它们共同组成一个“共享内核”，但这个内核没有明确的依赖倒置边界。

**具体证据：**

- `src/core/world.ts` 直接 import `@/config/galaxyConfig` 与 `@/logic/gameLogic`。
- `src/core/engine.ts` 直接调用 `@/logic/factory/account` 的 `tickFactoryAccountAsync`。
- `src/logic/factory/engine.ts` 在 3 处调用 `getActivePlugins()`，让“纯规则”带上了全局插件状态。
- `src/core/commands.ts` import `@/plugins/active`，命令校验与插件生命周期耦合。
- `src/content/loaderBrowser.ts` import `@/plugins/schema` 的 `MAX_PLUGIN_UI_BYTES`、`MAX_PLUGIN_WASM_BYTES`；`src/plugins/schema.ts` 又 import `ContentPackBundle` 类型。运行时依赖是单向的，但契约边界已经互相渗透。

### 4.3 依赖关系与耦合

#### 4.3.1 全局单例

前端至少有四个进程级可变单例：

| 单例 | 位置 | 作用 | 风险 |
| --- | --- | --- | --- |
| 活动内容 | `src/content/active.ts` | `getActiveContent()` / `setActiveContent()` | 同一页面只能有一套内容；测试与多会话隔离困难 |
| 活动插件 | `src/plugins/active.ts` | `getActivePlugins()` / `setActivePlugins()` | 逻辑层与命令层隐式依赖插件状态 |
| 游戏运行时 | `src/core/runtime.ts` | `setGameRuntime()` / `getGameRuntime()` | 单机世界与命令派发是全局的 |
| 联机通道 | `src/core/runtime.ts` | `setOnlineTransport()` | “是否联机”由全局变量决定，测试需重置 |

这些单例让代码写起来简单，但带来三个后果：

1. **不可重入**：同一进程无法同时存在两个世界/两个内容快照；
2. **测试污染**：单测必须先设置/清理全局状态，顺序敏感；
3. **隐式依赖**：`logic` 的函数签名看不出它依赖当前内容包或插件。

#### 4.3.2 内容与插件边界

内容包与插件包的契约都定义得不错，但存在两个结构性问题：

1. **内容哈希不是密码学哈希**
   `src/content/runtime.ts` 与 `src/plugins/hash.ts` 都使用同一套 64 位 FNV 变体（两个 32 位累加器拼成 16 位十六进制字符串），见 [runtime.ts](../../src/content/runtime.ts#L213-L224) 与 [hash.ts](../../src/plugins/hash.ts#L3-L30)。这个值被用于：
   - 联机 `contentHash` 一致性校验；
   - 插件 `codeHash` / `contentHash`；
   - Ed25519 签名 payload；
   - allowlist 版本锁定。
   64 位非密码学哈希的碰撞成本远低于 SHA-256，不适合作为信任锚。对于“官方服务器 + 玩家模组”的场景，这是需要尽快替换的设计。

2. **内容装配会修改模块级 core 对象**
   `coreBundle` 是模块加载时由 JSON import 生成的对象，`createContentIndex()` 直接把它传给 `buildContentIndex()`；`applyPatches()` 会对 `bundle.items/recipes/buildings/techs/categories` 中的目标对象执行 `Object.assign` 或清空重写，见 [runtime.ts](../../src/content/runtime.ts#L136-L145)、[runtime.ts](../../src/content/runtime.ts#L306-L346)、[runtime.ts](../../src/content/runtime.ts#L813-L815)。浏览器安装内容包时，`installPackFromFile()` 会先调用一次 `createContentIndex([...enabledBundles, bundle])` 做装配校验，见 [loaderBrowser.ts](../../src/content/loaderBrowser.ts#L297-L309)。如果这次校验失败或用户随后取消安装，core 对象可能已经被补丁修改，当前会话的 core 内容不再纯净。
   这是一个可复现的“安装失败污染 core”的风险，建议在装配前深拷贝 core bundle，或让 `applyPatches` 只作用于克隆。

3. **内容依赖版本未校验**
   `ContentPackManifest` 支持 `dependencies: [{ id, version }]` 与 `gameVersion`，见 [schema.ts](../../src/content/schema.ts#L10-L21)；但 `validateBundle()` 只检查依赖包 ID 是否存在，见 [runtime.ts](../../src/content/runtime.ts#L374-L379)，从未调用版本比较；`gameVersion` 在 `src/content` 中只有 schema 与 core `pack.json` 两处出现。
   结果：一个声明“需要 core >= 2.1.0”的模组可以在 core 2.0.0 上被接受，直到运行期才可能出现字段缺失或行为异常。

4. **内容包没有签名**
   插件有 Ed25519 签名与 allowlist；内容包只有 schema 校验与哈希。纯数据包可以修改 core 数值、引用外部 `http(s)` 资源（`lookupAsset` 会直接返回 `http:` / `https:` 引用），见 [runtime.ts](../../src/content/runtime.ts#L716-L725)。这意味着“只读数据”的模组仍然可以发起网络请求（图标/资源 URL），带来隐私与供应链风险。

#### 4.3.3 兼容门面与遗留双栈

`src/content/gameContent.ts` 只有 10 行：

```ts
export * from '@/config/factory'
export * from '@/config/factory/payloads'
export * from '@/config/factory/ships'
export * from '@/config/factory/zoneColors'
```

它的注释明确说“阶段一兼容门面”。但当前有 20 个文件从 `@/content/gameContent` 导入，只有 1 个文件（门面自身）直接 import `@/config/factory`。这说明迁移的“入口”已经收口，但门面仍然把 `config/factory/*` 的 TS 常量暴露成“内容”。其中：

- `balance.ts` 仍然是 179 行硬编码数值；
- `campaign.ts` 仍然是 200 行、132 条任务的 TS 表；
- `config/achievementConfig.ts` 423 行，是旧太空策略时代的成就配置；
- `config/gameConfig.ts` 1,622 行，是旧 OGame 风格建筑/舰船/科技配置；
- `src/utils/battleSimulator.ts` 506 行，当前 0 处引用。

更关键的是，`useGameRuntime.ts` 仍然 import `useGameConfig`（[useGameRuntime.ts](../../src/composables/useGameRuntime.ts#L14-L39)），而 `useGameConfig` 的数据源是 `config/gameConfig.ts`。但 `queueComplete` 事件在 `src/core` 与 `src/logic` 中 0 次 emit，说明这条通知链路对应的旧队列系统已经不存在。旧的 `achievementConfig.ts` 也只在自身与 `types/game.ts` 中出现。结论：**项目同时维护“工厂玩法栈”和“旧太空策略玩法栈”，后者大部分是死代码，但仍占用编译、阅读与心智成本。**

### 4.4 复用性

**可复用资产：**

- 命令层：`GameCommand` + `applyCommand` 可被单机、服务端、测试、回放复用；
- 内容运行时：`ContentIndex` 与 `createContentIndex` 不依赖 Vue，可被 Node 服务端直接使用；
- 插件运行时：`PluginSupervisor` 与 Worker 沙箱同时支持浏览器与 Node；
- 存档兼容：`sanitizeFactoryAccount` 可在单机、服务端、后台恢复三条链路复用；
- UI 基础组件：`src/components/ui` 116 个组件可作为设计系统基础；
- 工具：`storageCap`、`formatNumber`、`recipeCodex` 等纯函数可复用。

**阻碍复用的因素：**

- `logic/factory/engine.ts` 通过 `getActivePlugins()` / `getActiveContent()` 读取全局，无法作为纯函数库使用；
- `views` 中的聚合计算没有抽成 composable/selector，难以在报表、后台、测试中复用；
- `Room` 把 tick、命令、账号、存档、后台操作混在一起，无法作为“可嵌入的房间服务”复用；
- `netStore` 把连接、账号、存档备份混在一起，难以在其他客户端形态复用。

### 4.5 可维护性

**优势：**

- `tsconfig.app.json` 开启 `strict`、`noUnusedLocals`、`noUnusedParameters`、`noFallthroughCasesInSwitch`，类型纪律较好；
- 应用代码中 `: any` / `as any` 仅 2 处，`@ts-ignore` 0 处，`TODO/FIXME` 0 处（本次统计范围：`src/`、`server/`）；
- 文档覆盖架构、玩法、联机、账号、模组、插件、部署，且明确列出已知边界；
- smoke 测试数量多，覆盖关键链路；
- 构建脚本把内容校验放在 `build` 前，能阻挡非法内容包。

**问题：**

| 问题 | 证据 | 影响 |
| --- | --- | --- |
| 超大文件 | `OverviewView` 约 2,500 行、`FactoryRecipeCatalog` 约 2,100 行、`GalaxyView` 约 1,700 行、`FactoryView` 约 1,700 行、`logic/factory/engine` 1,817 行、`supervisor` 1,206 行、`adminUi` 1,095 行、`room` 约 1,176 行 | 审阅困难、冲突概率高、难以单测 |
| 遗留双栈 | 旧 `gameConfig` 1,622 行、旧 `achievementConfig` 423 行、`battleSimulator` 506 行；`queueComplete` 0 次 emit | 认知负担、死代码、误导新贡献者 |
| 无 lint/format | `package.json` 无 ESLint/Prettier/Biome；仓库无配置文件 | 风格与常见缺陷依赖人工 review |
| 无单元测试框架 | `package.json` 无 Vitest/Jest/Playwright；只有自定义 smoke | 纯函数与领域服务缺少快速、隔离的回归测试 |
| 无 CI | `.github` 仅 Issue 模板，无 workflow | 质量门禁依赖本地执行，PR 可绕过 |
| i18n 单语言 | `src/locales` 仅 `zh-CN`，`Locale` 类型只有 `'zh-CN'` | 海外发行/商业化前需大改 |
| 日志非结构化 | 多处 `console.log/warn/error`，无请求/会话 ID | 生产排障依赖文本检索 |
| 文档漂移 | README 写“63 种材料、130 条战役任务”，实际 core `items.json` 为 76 个条目（其中 63 个 material）、战役任务 132 条 | 需求/验收口径不一致 |

### 4.6 前端评分

| 维度 | 分数 | 依据 |
| --- | ---: | --- |
| 职责划分 | 3.0 | 核心/逻辑/内容/网络/Store/视图的目录意图清楚，但视图与 Store 过重 |
| 模块边界 | 2.5 | 内容/插件/核心双向依赖，兼容门面仍在 |
| 依赖关系 | 2.0 | `core` 反向依赖 `config/logic/plugins`；全局单例隐式依赖 |
| 耦合控制 | 2.5 | 单例、超大模块、配置双份 |
| 复用性 | 3.5 | 命令层、内容运行时、插件运行时复用性强 |
| 可维护性 | 2.5 | 类型严格、文档好，但遗留代码与质量门禁不足 |
| **综合** | **2.7** | 可运行、可扩展，但需要结构性治理 |

---

## 5. 后端架构评估

### 5.1 职责划分

| 文件 | 行数（约） | 职责 | 边界评价 |
| --- | ---: | --- | --- |
| `server/main.ts` | 231 | 环境变量、内容/插件装配、启动游戏与后台、优雅退出 | 较好：启动编排清晰 |
| `server/app.ts` | 367 | HTTP、WebSocket、握手、tick 定时器、自动存档 | 中：把传输、握手、tick、存档放在一起 |
| `server/room.ts` | 1,176 | 会话、命令队列、tick、市场、星门、账号请求、后台存档、广播、落盘 | 低：上帝类 |
| `server/accounts.ts` | 710 | 注册/登录/设备/资料/密码/解绑/注销/合并 | 较好：领域服务独立 |
| `server/state.ts` | 201 | 状态定义、创建、迁移、序列化 | 中：迁移逻辑与领域模型混合 |
| `server/persist.ts` | 230 | 原子写、分片、saveMeta、备份/恢复/删除 | 较好：文件操作集中 |
| `server/config.ts` | 188 | 默认值、环境变量、热配置、持久化 | 较好 |
| `server/admin/adminAuth.ts` | 155 | 后台密码、Cookie、CSRF、登录限流 | 较好：安全原语集中 |
| `server/admin/adminServer.ts` | 755 | 后台 HTTP API | 中：路由、业务、文件操作混在一起 |
| `server/admin/adminUi.ts` | 1,095 | 单文件后台 SPA（原生 JS） | 低：无构建、无模块、无测试 |
| `server/contentNode.ts` / `pluginNode.ts` / `pluginPolicy.ts` | 123 / 87 / 100 | 服务端内容与插件加载、策略解析 | 较好 |
| `server/pluginSandboxNode.ts` / `pluginWorker.ts` | 26 / 14 | Node Worker 沙箱入口 | 较好：薄适配层 |

`Room` 是后端最主要的结构性问题。它同时承担：

- 会话注册/断线/重连；
- 命令排队、限流、校验、ack/reject；
- 每 tick 的玩家阶段、市场撮合、星门推进、报告裁剪；
- 账号管理请求（资料、密码、解绑、注销）；
- 后台存档管理（摘要、重置、删除、恢复、迁移）；
- 广播与增量补丁；
- 立即落盘。

这导致任何跨领域改动都容易触碰 `Room`，也让“账号/存档/后台”无法独立测试。

### 5.2 模块边界

后端文件级边界比前端清楚：`accounts`、`persist`、`config`、`adminAuth`、`pluginPolicy` 都是独立模块。但**运行时边界**被 `Room` 穿透：

- `server/app.ts` 把 `room.state`、`room.accounts`、`room.config` 直接传给后台；
- `adminServer.ts` 直接操作 `context.state.players`、`context.room.*`、`context.accounts.*`；
- `Room` 直接调用 `saveWorld`、`removePlayerShard`、`AccountService`、`getActivePlugins()`；
- `Room` 同时保存 `onlineConfig` 与 `options` 两份配置字段，存在漂移风险。

此外，服务端与前端共用 `@/core`、`@/logic`、`@/content`、`@/plugins`，这是项目最大的复用优势，但也意味着服务端无法独立于前端构建产物演进：任何 `core/logic` 的破坏性改动都会同时影响单机、联机、smoke 与客户端构建。

### 5.3 依赖关系与耦合

**依赖方向（抽样）：**

```text
main.ts
  ├─→ contentNode / pluginNode / pluginPolicy / pluginSandboxNode
  ├─→ app.ts
  │     ├─→ room.ts
  │     │     ├─→ accounts.ts
  │     │     ├─→ persist.ts
  │     │     ├─→ state.ts
  │     │     ├─→ config.ts
  │     │     ├─→ core/*、logic/*、content/active、plugins/active
  │     │     └─→ saveWorld / removePlayerShard
  │     └─→ http.ts、state.ts、persist.ts
  └─→ admin/adminServer.ts
        ├─→ adminAuth.ts
        ├─→ persist.ts
        ├─→ accounts.ts
        ├─→ room.ts
        └─→ state.ts
```

依赖方向总体是“入口 → 传输 → 房间 → 领域/持久化”，没有前端那种明显的反向依赖。但耦合点集中在：

1. **`Room` 作为中介**：几乎所有领域操作都要经过它，形成“中心辐射”结构；
2. **全局活动内容/插件**：`server/main.ts` 设置 `setActiveContent` / `setActivePlugins`，`state.ts`、`persist.ts`、`room.ts` 通过 `getActiveContent()` / `getActivePlugins()` 读取。单进程单世界没问题，但无法承载多房间/多租户；
3. **配置双份**：`Room.options` 与 `Room.onlineConfig` 保存同一批字段，`applyOnlineConfig` 同时改两处，容易漏改；
4. **后台直接操作状态**：`adminServer.ts` 不是调用领域服务，而是直接读 `context.state.players`、调用 `context.room.migratePlayerSave`、`context.accounts.mergeAccounts`，边界由约定而非类型保证。

### 5.4 复用性

**优势：**

- `core` + `logic` + `content` + `plugins` 被单机与服务端共用，这是项目最有价值的复用；
- `AccountService` 与 `AdminAuth` 可以在其他 Node 宿主中复用；
- `persist.ts` 的分片/备份逻辑可以独立使用；
- `contentNode` / `pluginNode` 与浏览器 loader 共享同一套 schema 与校验。

**限制：**

- `Room` 不能作为库复用，因为它把 WebSocket 会话、世界推进、账号、存档、后台操作绑死；
- 全局活动内容/插件让“同一进程多世界”不可行；
- `state.ts` 的迁移与序列化依赖全局插件状态，难以在离线工具中复用；
- 后台 UI 是单文件原生 JS，无法复用前端设计系统。

### 5.5 可维护性

**优势：**

- 服务端代码量不大（约 5.6k 行），文件职责命名清楚；
- 原子写入、玩家分片、`saveMeta`、备份/恢复/迁移、审计日志都已具备；
- 后台鉴权有 scrypt、HttpOnly + SameSite=Strict Cookie、CSRF、登录限流、安全头；
- smoke 覆盖登录、命令、补丁、重连、存档、账号后台；
- 文档明确列出单进程、设备 ID 非硬件指纹、后台默认监听等边界。

**问题：**

| 问题 | 证据 | 影响 |
| --- | --- | --- |
| 无数据库/事务 | `persist.ts` 直接写 JSON；先写 `world.json`，再写玩家分片 | 崩溃时全局与分片可能不一致；无事务回滚 |
| 无进程锁 | 文档承认两个进程共用 `data` 会生成重复账号 | 误部署即数据损坏 |
| 无领域迁移框架 | `parseState` 只接受 v1/v2/v3，迁移逻辑散落在 `state.ts` | 后续 schema 变更风险高 |
| 无观测性 | 只有 `/health` 与控制台日志 | 无法定位慢 tick、存档失败、插件错误趋势 |
| 无负载测试 | 只有 `scripts/perf-audit.ts` 与 smoke | 不知道 100/500 CCU 下的 tick 延迟与内存 |
| 插件 tick 串行 | `supervisor.prepareTick()` 按 `for (const id of this.order)` 顺序 await | N 个插件 × 100 ms 超时 = tick 可能被拖慢数秒 |
| 单进程单世界 | `Room` 持有唯一 `world`，全局单例内容/插件 | 无法水平扩展、无法多房间 |
| 后台单文件 | `adminUi.ts` 1,095 行原生 JS | 无模块、无类型、无测试，安全与体验改动风险高 |
| 默认后台暴露 | `ADMIN_HOST` 默认 `0.0.0.0`、默认密码 `123456`、Compose 映射 25123 | 公网误部署即高危 |
| Docker 以 root 运行 | `Dockerfile` 无 `USER`，运行阶段仍安装 pnpm | 容器逃逸/供应链攻击面更大 |

### 5.6 后端评分

| 维度 | 分数 | 依据 |
| --- | ---: | --- |
| 职责划分 | 2.5 | 账号/存档/配置已拆，`Room` 仍是上帝类 |
| 模块边界 | 2.5 | 文件边界清楚，运行时边界被 `Room` 与后台穿透 |
| 依赖关系 | 3.0 | 入口→传输→房间→领域方向基本正确 |
| 耦合控制 | 2.5 | 全局单例、配置双份、后台直接操作状态 |
| 复用性 | 4.0 | 核心/逻辑/内容/插件跨单机与联机复用 |
| 可维护性 | 2.5 | 代码量小、文档好，但无 DB/事务/观测/CI/单测 |
| **综合** | **2.8** | 小规模可用，规模化与商业化前需结构性补强 |

---

## 6. 主要不足与风险清单

### 6.1 严重程度定义

| 级别 | 定义 | 处理要求 |
| --- | --- | --- |
| P0 | 可导致进程崩溃、账号接管、后台失守、信任链失效 | 公开部署/商业化前必须修复 |
| P1 | 可导致数据不一致、模组生态受阻、维护成本持续上升 | 下一阶段优先处理 |
| P2 | 影响体验、可读性、扩展性，但不构成直接事故 | 纳入常规迭代 |

### 6.2 风险总表

| ID | 级别 | 风险 | 关键证据 | 影响 | 建议 |
| --- | --- | --- | --- | --- | --- |
| R1 | P0 | 畸形 URL 触发未捕获 `URIError`，Node 进程退出 | [http.ts](../../server/http.ts#L35-L37)；最小复现验证 | 远程 DoS，整服不可用 | 包裹 URL 解析/解码；增加 `uncaughtException`/`unhandledRejection` 兜底与优雅退出 |
| R2 | P0 | 后台默认 `0.0.0.0` + 默认密码 `123456` + XFF 可伪造 | [adminAuth.ts](../../server/admin/adminAuth.ts#L31-L32)、[adminAuth.ts](../../server/admin/adminAuth.ts#L72-L90)、[adminServer.ts](../../server/admin/adminServer.ts#L115-L119)、[main.ts](../../server/main.ts#L190)、[docker-compose.yml](../../docker-compose.yml#L20-L30) | 后台被接管，可删号/删档/改配置 | 默认只监听 127.0.0.1；生产强制非默认密码；只信任已知代理的 XFF；按 socket 地址限流；增加 2FA |
| R3 | P0 | 令牌不绑定设备、`deviceSecret` 可选、无过期时间、明文存储 | [accounts.ts](../../server/accounts.ts#L182-L190)、[accounts.ts](../../server/accounts.ts#L241-L270)、[accounts.ts](../../server/accounts.ts#L407-L461)、[netStore.ts](../../src/stores/netStore.ts#L39)、[netStore.ts](../../src/stores/netStore.ts#L458-L468) | 令牌泄露即可在新设备登录并顶掉旧设备 | 令牌绑定 `deviceId`；新设备必须密码/设备密钥；服务端存哈希；增加 TTL 与“全部下线” |
| R4 | P0 | 64 位非密码学哈希被用作内容/代码信任锚 | [hash.ts](../../src/plugins/hash.ts#L3-L30)、[runtime.ts](../../src/content/runtime.ts#L213-L224)、[runtime.ts](../../src/content/runtime.ts#L727-L735) | 碰撞可绕过内容一致性/allowlist/签名语义 | 改用 SHA-256（Web Crypto / node:crypto）；哈希算法版本化；更新 allowlist 与签名测试向量 |
| R5 | P1 | `Room` 上帝类 | [room.ts](../../server/room.ts#L134-L169)、[room.ts](../../server/room.ts#L840-L1049)、[room.ts](../../server/room.ts#L1112-L1176) | 跨域改动易回归，难以单测 | 拆为 SessionRegistry、CommandQueue、TickLoop、SaveAdminFacade、BroadcastService |
| R6 | P1 | 遗留双栈与死代码 | `src/config/gameConfig.ts`、`src/composables/useGameConfig.ts`、`src/utils/battleSimulator.ts`；`queueComplete` 0 次 emit | 认知负担、构建体积、误改风险 | 删除旧 `gameConfig`/`achievementConfig`/`battleSimulator` 与旧类型；用 `knip`/`ts-prune` 建门禁 |
| R7 | P1 | 内容包版本/游戏版本未校验；装配修改 core；内容包无签名；资源可外链 | [schema.ts](../../src/content/schema.ts#L10-L21)、[runtime.ts](../../src/content/runtime.ts#L374-L379)、[runtime.ts](../../src/content/runtime.ts#L306-L346)、[runtime.ts](../../src/content/runtime.ts#L716-L725)、[loaderBrowser.ts](../../src/content/loaderBrowser.ts#L297-L309) | 模组在错误版本上运行；安装失败污染 core；隐私/供应链风险 | 深拷贝 core；复用 `satisfiesVersion` 校验 content deps/gameVersion；内容包签名或哈希 allowlist；限制资源为包内路径 |
| R8 | P1 | 无模组分发/同步/更新；服务端模组只能手工放文件 | [adminServer.ts](../../server/admin/adminServer.ts#L724-L758) 只读模组列表；[app.ts](../../server/app.ts#L245-L275) 只校验哈希不下载模组 | 联机服装模组需手工同步；生态无法规模化 | 设计 `/api/mods/manifest` + 签名包下载；客户端加入前同步；管理端上传/审核 |
| R9 | P1 | 插件 tick 串行、Worker 数量无全局预算 | [supervisor.ts](../../src/plugins/supervisor.ts#L739-L790)、[supervisor.ts](../../src/plugins/supervisor.ts#L793-L819) | N 个插件可拖慢 tick；内存随插件数线性增长 | 并行 `Promise.allSettled` + 全局 tick 预算；插件数量/总内存上限；慢插件熔断 |
| R10 | P1 | JSON 快照持久化无事务/fsync/进程锁 | [persist.ts](../../server/persist.ts#L34-L40)、[persist.ts](../../server/persist.ts#L105-L134)、[OPS_ACCOUNT_ADMIN.md](../ops/OPS_ACCOUNT_ADMIN.md#L512-L517) | 崩溃/双进程导致数据不一致 | SQLite/WAL 或追加日志；启动锁文件；事务写入；备份保留策略 |
| R11 | P1 | 无 lint/format、无单测、无 CI | `package.json` scripts；`.github` 仅 Issue 模板 | 回归依赖人工；PR 质量不稳定 | 引入 ESLint/Biome + Vitest + GitHub Actions；覆盖率门槛 |
| R12 | P1 | 无观测性 | 仅 `/health` 与控制台日志 | 慢 tick、存档失败、插件错误不可追踪 | 结构化日志、`/metrics`、tick/存档/插件指标、告警 |
| R13 | P1 | Docker 以 root 运行；生产默认开后台/允许未签名插件 | [Dockerfile](../../Dockerfile#L28-L63)、[docker-compose.yml](../../docker-compose.yml#L20-L41) | 攻击面扩大；误配置即高危 | 非 root 用户；运行时移除 pnpm；默认不暴露后台；生产禁用 `FACTORY_ALLOW_UNSIGNED` |
| R14 | P1 | 账号策略弱：密码最短 4 位、无邮箱/2FA/找回、账号可枚举 | [accounts.ts](../../server/accounts.ts#L17-L25)、[accounts.ts](../../server/accounts.ts#L275-L302) | 暴力破解、账号枚举、客服成本 | 最短 8–12 位；TOTP；恢复码；统一错误文案；IP+账号双限流 |
| R15 | P1 | 单语言、单区域 | [locales/index.ts](../../src/locales/index.ts#L1-L11)、[config.ts](../../server/config.ts#L90-L101) | 海外发行/商业化受阻 | 抽离 locale 注册表；增加 en-US；服务端 locale 配置 |
| R16 | P2 | 无正式 protocol/save 迁移框架 | [state.ts](../../server/state.ts#L180-L211)、[protocol.ts](../../src/core/protocol.ts) | 版本升级靠手写分支 | 迁移注册表 + golden fixtures + 兼容矩阵 |
| R17 | P2 | 无负载测试与容量基线 | 仅 `scripts/perf-audit.ts` | 不知道扩展上限 | k6/artillery 场景：100/500 CCU、20 插件、10 年存档 |
| R18 | P2 | 大文件与样式单体 | `OverviewView`、`FactoryRecipeCatalog`、`GalaxyView`、`adminUi` | 审阅/复用/主题化困难 | 拆组件、抽 composable、拆分样式文件、设置行数阈值 |
| R19 | P2 | 文档漂移 | README 与 core JSON/战役数量不一致 | 验收口径不一致 | 用脚本从 JSON 生成数量表；文档 CI 校验 |
| R20 | P2 | 前端无 CSP/安全头 | [http.ts](../../server/http.ts#L64-L76) 未设置 CSP | XSS 后令牌可被读取 | 增加 CSP、`X-Content-Type-Options`、`Referrer-Policy`；令牌改 HttpOnly |

### 6.3 最需要先处理的三组问题

**第一组：可用性与后台安全（R1、R2、R13）**
这三项都是“部署即暴露”的问题，修复成本低、收益高。尤其是 R1，已确认可以让 Node 进程直接退出；R2 则是默认配置下的后台接管风险。

**第二组：账号与信任链（R3、R4、R14）**
如果目标是买断制/商业化，账号就是资产凭证，令牌与哈希不能再按“内测工具”的标准设计。R3 与 R4 是结构性缺陷，不是加一条校验就能解决。

**第三组：可维护性与质量门禁（R5、R6、R11、R12）**
这三组不修复，后续每加一个模组平台/商业化功能，都会放大现有结构性问题。

---

## 7. 优化建议路线图

> 以下按“先止血、再治理、后平台化”排序，不使用时间估算；每阶段有独立验收标准。

### 7.1 阶段 A：安全与正确性止血

| 任务 | 具体动作 | 验收标准 |
| --- | --- | --- |
| A1 修复 HTTP DoS | 在 `createStaticHandler` 内包裹 `new URL` 与 `decodeURIComponent`；增加进程级 `uncaughtException`/`unhandledRejection` 日志与优雅退出；补畸形 URL 回归测试 | `GET /%`、非法百分号、超长路径不再导致进程退出 |
| A2 后台加固 | 默认 `ADMIN_HOST=127.0.0.1`；生产环境拒绝默认密码；只信任配置过的代理 XFF；按 socket 地址限流；登录失败延迟；可选 TOTP | 默认部署无法从公网直接访问后台；伪造 XFF 不能绕过限流 |
| A3 令牌安全 | 服务端存令牌哈希；令牌绑定 `deviceId`；新设备必须密码或设备密钥；增加 TTL/刷新与“全部下线”；前端不再把长期令牌放 localStorage | 旧令牌不能在新设备直接登录；令牌泄露可被用户主动失效 |
| A4 哈希升级 | 用 SHA-256 替换 64 位哈希；协议增加 `hashAlgorithm`；更新 allowlist/签名 payload 与测试向量；保留旧哈希仅作缓存键 | 相同内容在浏览器/Node 得到一致 SHA-256；旧 allowlist 有迁移方案 |
| A5 账号策略 | 密码最短 8–12 位；登录错误统一文案；IP+账号双限流；补充账号枚举测试 | 暴力破解成本显著上升；错误响应不泄露账号是否存在 |

### 7.2 阶段 B：边界治理与质量门禁

| 任务 | 具体动作 | 验收标准 |
| --- | --- | --- |
| B1 拆 `Room` | 提取 `SessionRegistry`（会话/设备）、`CommandQueue`（排队/限流/ack）、`TickLoop`（tick 编排）、`SaveAdminFacade`（后台存档）、`BroadcastService`（补丁） | `Room` 降到 300 行以内；每个服务可独立测试 |
| B2 拆 `PluginSupervisor` | 提取 `ManifestValidator`、`TrustVerifier`、`PluginLoader`、`WorkerPool`、`PluginStateStore`、`Diagnostics` | 单文件 < 500 行；信任/加载/执行可分别测试 |
| B3 拆视图 | 把 `OverviewView` 的电力/仓储/科技/战役聚合抽成 composable/selector；把 `FactoryRecipeCatalog` 拆成列表/详情/过滤；把 `adminUi` 拆成模块或接入前端构建 | 视图文件 < 800 行；聚合逻辑可在测试中直接调用 |
| B4 清理遗留双栈 | 删除 `gameConfig`、`achievementConfig`、`battleSimulator` 与对应旧类型；把通知链路改为工厂事件或移除；用 `knip`/`ts-prune` 建门禁 | 无 0 引用导出；构建体积下降；新贡献者只看到一套玩法栈 |
| B5 内容包硬化 | 深拷贝 core 再装配；复用 `satisfiesVersion` 校验 content deps/gameVersion；内容包签名或 allowlist；限制 `http(s)` 资源；补“安装失败不污染 core”测试 | 失败安装后 `getActiveContent()` 与安装前一致；错误版本包被拒绝 |
| B6 质量门禁 | 引入 ESLint/Biome + Prettier；引入 Vitest，先覆盖 `commands`、`AccountService`、`content/runtime`、`trust`、`satisfiesVersion`；GitHub Actions 跑 typecheck/content/i18n/smoke/单测 | PR 必须通过 lint + 单测 + smoke；覆盖率有基线 |
| B7 可观测性 | 结构化日志（sessionId/playerId/tick/耗时/结果）；`/metrics` 暴露 tick 时长、在线数、存档失败、插件错误；关键错误告警 | 能在 5 分钟内定位慢 tick/存档失败/插件崩溃 |

### 7.3 阶段 C：平台化与规模化

| 任务 | 具体动作 | 验收标准 |
| --- | --- | --- |
| C1 持久化升级 | SQLite/WAL 或追加日志；账号/玩家/市场分表；事务写入；启动锁；备份保留策略；迁移注册表 | 崩溃后数据一致；双进程启动被拒绝；迁移可回滚 |
| C2 插件调度 | `prepareTick` 并行化 + 全局预算；插件数量/总内存上限；慢插件熔断；指标上报 | 20 个插件下 tick P95 不超过设定预算 |
| C3 模组分发 | `/api/mods/manifest`、签名包下载、客户端加入前同步、管理端上传/审核、版本更新 | 玩家加入模组服无需手工拷贝；服务端可禁用/回滚版本 |
| C4 负载与容量 | k6/artillery 压测；100/500 CCU 场景；tick 延迟、内存、存档耗时基线 | 有公开的容量基线；扩容方案明确 |
| C5 国际化 | locale 注册表、en-US、内容 locale fallback、服务端 locale 配置 | 至少中英双语可切换；模组可提供多语言 |
| C6 商业化前置 | 与战略报告联动：集中账号、授权/权益模型、支付与退款、隐私合规 | 见 [四方向战略评估](REVIEW_STRATEGY_2026-12-07.md) |

---

## 8. 结论

**这是一个“文档先行、运行时扎实、工程质量滞后”的项目。**

- 架构设计的方向是对的：命令层、服务端权威、内容包、插件沙箱、账号设备绑定，都说明作者理解问题域；
- 真正的风险不在“功能不够”，而在“信任链、安全默认值、超大模块、遗留双栈、质量门禁”这些基础层；
- 如果只做三件事，建议是：
  1. **修复 R1/R2/R3/R4**：DoS、后台、令牌、哈希；
  2. **拆 `Room`/`Supervisor` 并清理遗留双栈**：让后续功能有地方放；
  3. **建立 lint + 单测 + CI + 指标**：让改动可验证。

完成这三件事后，再谈模组分发、官方内容运营与买断制授权，才不会把结构性问题复制到新系统里。

---

## 9. 附录

### 9.1 证据索引

| 主题 | 证据 |
| --- | --- |
| 架构原则 | [GUIDE_ARCHITECTURE.md](../guides/GUIDE_ARCHITECTURE.md#L5-L11)、[GUIDE_ARCHITECTURE.md](../guides/GUIDE_ARCHITECTURE.md#L43-L59) |
| 命令层 | [commands.ts](../../src/core/commands.ts#L1-L29)、[commands.ts](../../src/core/commands.ts#L44-L119) |
| 单机运行时 | [useGameRuntime.ts](../../src/composables/useGameRuntime.ts#L1-L39)、[useGameRuntime.ts](../../src/composables/useGameRuntime.ts#L269-L359) |
| 全局单例 | [runtime.ts](../../src/core/runtime.ts#L25-L45)、[active.ts](../../src/content/active.ts#L1-L27)、[active.ts](../../src/plugins/active.ts) |
| 内容装配 | [runtime.ts](../../src/content/runtime.ts#L136-L145)、[runtime.ts](../../src/content/runtime.ts#L306-L346)、[runtime.ts](../../src/content/runtime.ts#L490-L522)、[runtime.ts](../../src/content/runtime.ts#L813-L815) |
| 内容校验 | [schema.ts](../../src/content/schema.ts#L10-L21)、[runtime.ts](../../src/content/runtime.ts#L348-L484) |
| 内容导入 | [loaderBrowser.ts](../../src/content/loaderBrowser.ts#L171-L251)、[loaderBrowser.ts](../../src/content/loaderBrowser.ts#L270-L329) |
| 内容兼容门面 | `src/content/gameContent.ts`、[config/factory/index.ts](../../src/config/factory/index.ts#L1-L17) |
| 插件信任 | [trust.ts](../../src/plugins/trust.ts#L75-L91)、[trust.ts](../../src/plugins/trust.ts#L120-L206) |
| 插件调度 | [supervisor.ts](../../src/plugins/supervisor.ts#L739-L819)、[schema.ts](../../src/plugins/schema.ts#L9-L44) |
| 插件沙箱 | [sandbox/client.ts](../../src/plugins/sandbox/client.ts#L51-L80)、[MOD_PLUGIN_SDK.md](../modding/MOD_PLUGIN_SDK.md#L302-L310) |
| 联机握手 | [app.ts](../../server/app.ts#L219-L318)、[OPS_MULTIPLAYER.md](../ops/OPS_MULTIPLAYER.md#L113-L122) |
| 账号服务 | [accounts.ts](../../server/accounts.ts#L182-L270)、[accounts.ts](../../server/accounts.ts#L407-L490) |
| 后台安全 | [adminAuth.ts](../../server/admin/adminAuth.ts#L31-L110)、[adminServer.ts](../../server/admin/adminServer.ts#L115-L243) |
| 存档 | [persist.ts](../../server/persist.ts#L34-L134)、[state.ts](../../server/state.ts#L170-L211) |
| 后台 UI | [adminUi.ts](../../server/admin/adminUi.ts) |
| 部署 | [Dockerfile](../../Dockerfile#L28-L63)、[docker-compose.yml](../../docker-compose.yml#L20-L41) |
| 已知边界 | [OPS_ACCOUNT_ADMIN.md](../ops/OPS_ACCOUNT_ADMIN.md#L512-L517)、[OPS_MULTIPLAYER.md](../ops/OPS_MULTIPLAYER.md#L219-L226) |

### 9.2 评分明细

| 维度 | 前端依据 | 后端依据 |
| --- | --- | --- |
| 职责划分 | 目录意图清楚；视图/Store 过重 | 账号/存档/配置已拆；`Room` 跨域 |
| 模块边界 | 内容/插件/核心双向依赖 | 文件边界清楚；运行时边界被 `Room` 穿透 |
| 依赖关系 | `core` 反向依赖 `config/logic/plugins` | 入口→传输→房间→领域方向正确 |
| 耦合控制 | 全局单例、兼容门面、配置双份 | 全局单例、配置双份、后台直操作状态 |
| 复用性 | 命令/内容/插件运行时强 | 核心/逻辑/内容/插件跨端复用强 |
| 可维护性 | 类型严格、文档好；遗留双栈、无 CI/单测 | 代码量小、文档好；无 DB/观测/CI/单测 |

### 9.3 未覆盖与待确认

- 未做真实多人在线压测与长时间稳定性测试；
- 未验证浏览器端 WASM Worker 在低端设备上的实际内存占用；
- 未审计所有内容包/插件示例的许可证与素材来源；
- 未评估 UI 可访问性与移动端适配；
- 未确认项目未来的目标平台、服务器托管模式与商业化边界，这些会影响架构优先级，详见战略评估报告。

---

## 10. 整改状态（2026-12-07 后续执行）

> 本文是基线评估快照。以下为后续治理的落地结果，保留原文用于对照。

| 原条目 | 状态 | 落地内容 | 提交 |
| --- | --- | --- | --- |
| R1 畸形 URL DoS | 已修复 | 静态服务 URL/解码/文件读取兜底；进程级异常优雅退出；`smoke:http` | `5ffcf90` |
| R2 后台默认暴露 | 已修复 | 默认回环、随机初始密码、旧 `123456` 轮换、XFF 仅信任代理、socket 限流、可选 TOTP | `630a561` |
| R3 令牌接管/明文/无过期 | 已修复（HttpOnly 待定） | 令牌 SHA-256、设备绑定强校验、TTL/续期、全部下线；前端令牌移出 localStorage | `486124f` |
| R4 64 位非密码学哈希 | 已修复 | SHA-256（浏览器/Node 一致）、协议 v8 `hashAlgorithm`、迁移期双验 | `c9b65ea` |
| R6 遗留双栈/死代码 | 已修复 | 删除旧 `gameConfig`/`achievementConfig`/`battleSimulator` 等与 0 emit 的 `queueComplete` | `1f12e9f` |
| R7 内容版本/签名/core 污染/外链 | 已修复（签名可选） | 深拷贝装配、依赖/gameVersion 校验、哈希 allowlist、外部资源默认拒绝 | `efba503` |
| R12 无观测性 | 已修复 | 结构化日志 + `/metrics` + 告警/演练文档 | `2142d7a` |
| R13 Docker root/默认后台/未签名插件 | 已修复 | 非 root、移除运行期 pnpm、后台回环、Compose `trust=required` | `332e7f7` |
| R14 账号策略弱 | 已修复（2FA/找回待定） | 8 位密码、统一错误文案、账号锁 + 地址限流、失败延迟、弱密码提示 | `43801e2` |
| 5.3 配置双份 | 已修复 | 删除 `Room.options`/`onlineConfig`，统一 `ServerConfigStore` | `832af3d` |
| 5.2/5.3 后台直操作状态 | 已修复 | 新增 `AdminDomainService`，后台只走领域服务 | `a35a67c` |
| 4.3.3 内容兼容门面 | 已修复 | 删除 `content/gameContent.ts`，显式 `config/legacyGameConfig.ts` | `fe645f8` |

**仍未完成**：R5（拆 `Room`）、R8（模组分发）、R9（插件调度预算）、R10（持久化事务/锁）、R11（lint/单测/CI）、R15（国际化）、R17（负载基线）、R18（大文件拆分）、R19（文档计数自动化）、R20（静态 CSP/HttpOnly）。对应清单条目 B1/B2/B3/B6/B8 与 C1–C9 仍在 `.local` 执行清单中跟踪。
