# 项目架构

> 适用于当前 `v2.0.0` 代码库。本文描述模块边界与运行链路；具体玩法与数值见 [玩法概览](GUIDE_GAMEPLAY.md) 和 [《星火》规划书](../design/DESIGN_FACTORY.md)。

## 设计原则

1. **无头核心**：世界状态、tick、命令与协议集中在 `src/core`，不依赖 DOM；UI 只渲染快照和派发命令。
2. **命令唯一写入口**：所有游戏写操作进入 `src/core/commands.ts`，单机与服务端复用同一套校验。
3. **服务端权威**：联机模式的世界由 `server/` 推进，客户端只提交命令、应用快照与增量补丁。
4. **内容与代码分离**：材料、配方、建筑、科技、分类、本地化由内容包提供，官方内容为 `core` 包。
5. **插件受控执行**：WASM 行为插件在可终止 Worker 中运行，能力默认拒绝；联机握手校验内容与模拟哈希。

## 运行形态

```text
┌──────────────────────────────────────────────┐
│               浏览器客户端                    │
│  Vue 3 + Pinia + Vue Router + Tailwind CSS   │
│  视图层只派发命令，不直接修改世界状态          │
└───────────────┬──────────────────────────────┘
                │
        ┌───────┴────────┐
        │                │
   单机模式            联机模式
        │                │
        ▼                ▼
┌──────────────┐    WebSocket
│  src/core    │        │
│  无头游戏核心 │        ▼
│  tick / 命令  │   Node.js 服务端
│  规则 / 状态  │   server/ + ws
└──────┬───────┘        │
       │                ▼
       ▼         服务端权威世界
  IndexedDB       data/world.json
                  data/players/*.json
```

内容包（`src/content`）与插件监督器（`src/plugins`）在单机、联机两侧共用；服务端额外提供 Node Worker 沙箱与信任策略。

## 代码分层

| 目录 | 职责 | 关键文件 |
| --- | --- | --- |
| `src/core/` | 无头引擎：世界、tick、命令、协议、工厂增量、星门相位 | `world.ts`、`engine.ts`、`commands.ts`、`protocol.ts`、`factoryDelta.ts`、`gatePhase.ts` |
| `src/logic/` | 纯游戏规则与数值计算，不依赖 UI | `logic/factory/*`、`logic/progression/*`、`galaxyGen.ts`、`gateCaptureLogic.ts`、`signalLogic.ts` |
| `src/content/` | 内容包编译与运行时 | `runtime.ts`、`schema.ts`、`loaderBrowser.ts`、`saveCompat.ts`、`packs/core/*` |
| `src/plugins/` | WASM 插件监督器、注册表、信任与 Worker 沙箱 | `supervisor.ts`、`registry.ts`、`trust.ts`、`sandbox/*` |
| `src/net/` | 联机客户端：连接、消息映射、快照 / 补丁应用 | `onlineClient.ts`、`messages.ts`、`apply.ts` |
| `src/stores/` | Pinia 状态与 UI 适配 | `gameStore.ts`、`factoryStore.ts`、`netStore.ts` |
| `src/views/` | 路由页面 | `HomeView.vue`、`OverviewView.vue`、`BaseView.vue`、`GalaxyView.vue`、`SettingsView.vue` |
| `src/components/` | 通用与业务组件 | `factory/`、`galaxy/`、`settings/`、`shell/`、`ui/` |
| `src/services/` | 单机存档、WebDAV 等浏览器服务 | `gamePersistence.ts`、`saveStorage.ts`、`webdavService.ts` |
| `server/` | HTTP 静态资源 + WebSocket 服务端 + 后台 | `main.ts`、`app.ts`、`room.ts`、`accounts.ts`、`config.ts`、`state.ts`、`persist.ts`、`modCatalog.ts`、`progression/*`、`admin/` |
| `scripts/` | 内容校验、无头 / 服务端冒烟测试、构建配置 | `content-cli.ts`、`*-smoke.ts`、`progression-*-smoke.ts`、`vite.*.config.ts` |
| `plugins-src/` | Rust 插件源码（示例电弧熔炉） | `example-arc-furnace/` |
| `mods/` | 数据型内容包与插件包 | `core` 由 `src/content/packs/core` 内置；`example*` 为示例 |

`src/core/gameSession.ts` 使用 Vue `ref` 作为会话容器，`src/content/vue.ts` 提供 Vue 注入适配；世界模型、规则计算与协议本身不依赖 Vue 或 DOM。

## 单机 tick

```text
tick()
  ├─ tickPlayerPhase()      工厂生产、配方、电力、库存
  ├─ tickGatePhase()        星门控制点与封锁
  └─ tickPlayerPostPhase()  报告裁剪（聊天记录等）
```

工厂推进走 `tickFactoryAccountAsync()`，默认经过插件监督器的 `prepare → tick → commit` 流程；同步版本仅保留给测试与旧调用。

## 联机 tick

服务端每个 tick 按周目分组推进：

1. 结算排队的命令；
2. 对每个在线玩家执行工厂阶段；
3. 每 60 秒撮合一次全局异步市场；
4. 推进星门等世界级状态；
5. 执行玩家收尾与报告裁剪；
6. 广播增量补丁并按间隔自动存档。

离线玩家在断线 30 秒后冻结，不继续消耗 CPU；重连时按 180 秒上限补算离线产出。

## 内容包运行时

- `core` 内容包是官方内容的唯一数据源：`src/content/packs/core/*.json`；
- `src/config/factory/*` 只是读取活动 `ContentIndex` 的兼容适配器，不再保存数值；
- 运行时由 `ContentIndex` 编译内容并计算稳定哈希；
- 联机握手校验 `contentHash`；客户端与服务端内容不一致时拒绝进入或给出可读提示；
- 内容包结构、校验命令与示例见 [内容包与插件](../modding/MOD_OVERVIEW.md)。

## 插件运行时

- `PluginSupervisor` 负责加载、能力门控、注册行为 / 系统 / 命令 / UI 与状态捕获；
- 浏览器与 Node 默认每个插件一个可终止 Worker，单次操作 100 ms 硬超时，超时直接 `terminate()`；
- WASM 目标为 `wasm32-unknown-unknown`，不链接 WASI，线性内存必须声明 max 且不超过 16 MiB；
- 服务端支持 Ed25519 签名、哈希 allowlist、公钥吊销与 `strict` / `compat` 内容策略；
- 联机握手比较 `simHash`（内容 + 模拟插件）与 `uiHash`（仅 UI 插件）；运行期插件失败会改变 `simHash` 并触发旧客户端重新握手。

插件 ABI、能力与安全配置见 [插件 SDK](../modding/MOD_PLUGIN_SDK.md) 与 [插件阶段三](../modding/MOD_PLUGIN_PHASE3.md)。

## 技术栈

| 分类 | 技术 |
| --- | --- |
| 前端 | Vue 3、TypeScript、Vite（Rolldown-Vite） |
| 状态与路由 | Pinia、Vue Router 4 |
| UI | Tailwind CSS v4、shadcn-vue、reka-ui、Lucide |
| 动画与反馈 | tw-animate-css、vue-sonner |
| 单机持久化 | IndexedDB |
| 联机服务端 | Node.js 22、WebSocket（ws） |
| 内容与插件 | JSON 内容包、Rust → WebAssembly、Web Worker / Node worker_threads |
| 部署 | Docker、飞牛 fnOS、Node 静态资源托管 |
| 质量保障 | vue-tsc、内容校验、无头引擎冒烟、服务端集成测试、i18n 校验 |

## 项目结构

```text
.
├── src/
│   ├── core/           # 无头引擎：世界、tick、命令、协议、工厂增量、星门相位
│   ├── logic/          # 纯游戏规则与数值计算（含 logic/factory）
│   ├── content/        # 内容包编译、加载、运行时与存档兼容
│   ├── plugins/        # 插件监督器、注册表、信任策略、Worker 沙箱
│   ├── net/            # 联机客户端：连接、消息、快照 / 补丁应用
│   ├── stores/         # Pinia 状态
│   ├── views/          # 路由页面
│   ├── components/     # UI 组件
│   ├── composables/    # 组合式函数
│   ├── config/         # 内容适配器与前端配置
│   ├── locales/        # 语言包（当前 zh-CN）
│   ├── services/       # 单机存档、WebDAV 等服务
│   ├── features/       # 背景、头像等前端特性
│   ├── router/         # 路由表
│   ├── styles/         # 全局样式与设计令牌
│   ├── types/          # 类型定义
│   ├── utils/          # 工具函数
│   └── assets/         # 前端资源
├── server/             # Node.js HTTP + WebSocket 服务端
├── scripts/            # 内容校验、冒烟测试与构建配置
├── plugins-src/        # Rust 插件源码（示例）
├── mods/               # 数据型内容包与插件包
├── public/             # 静态资源、内置插件与示例内容包
├── doc/                # 文档
├── Dockerfile          # 前端 + Node 服务端多阶段镜像
├── docker-compose.yml  # 飞牛运行配置
├── deploy-fnos.sh      # 飞牛一键部署脚本
└── docker-build.ps1    # Windows 构建并导出镜像
```

## 进一步阅读

- [开发与测试](GUIDE_DEVELOPMENT.md)
- [联机架构](../ops/OPS_MULTIPLAYER.md)
- [内容包与插件](../modding/MOD_OVERVIEW.md)
- [飞牛 fnOS Docker 部署](../ops/OPS_DEPLOY_DOCKER.md)
