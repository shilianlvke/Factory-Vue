# 阶段二：模组插件化改造计划（新机器 / 新机制 / 新 UI）

> **状态：历史记录（阶段二已完成）**：阶段三已落地，当前插件开发见 [插件 SDK](../modding/MOD_PLUGIN_SDK.md) 与 [内容包与插件](../modding/MOD_OVERVIEW.md)；本文保留阶段二的设计与实施过程。

> 状态：阶段二已完成并完成最终回归；实施记录与阶段三 P0 见第 15 节
> 阶段三（Worker 硬终止、Ed25519 信任、strict 内容策略）见 `doc/MOD_PLUGIN_PHASE3.md`
> 前置：`doc/CONTENT_PACK_PHASE1.md` 全部退出标准完成
> 目标：在内容包之上引入沙箱化行为插件，让模组可以新增机器、全局机制和 UI，同时保持确定性、联机一致性和服务端权威。
> 原则：先数据、后行为；先声明式、后代码；先单机、后联机；先官方验证、后开放生态。

## 1. 能力边界

阶段二不是“模组可以执行任意代码”，而是“模组可以在受控宿主里注册行为和界面”。

| 层级 | 能力 | 实现方式 |
| --- | --- | --- |
| Tier 0 | 物品、配方、建筑参数、科技、分类、图标、本地化 | 阶段一内容包 |
| Tier 1 | 新机器行为、新全局机制、新命令 | WASM 行为插件 + Host API |
| Tier 2 | 新 UI 面板、建筑检查器扩展、覆盖层 | 声明式 UI schema；复杂场景用 sandbox iframe |

明确不允许：

- 原生 `.node` 插件、任意系统调用、直接文件/网络访问。
- 直接操作 Vue/Pinia/DOM，或绕过命令层修改游戏状态。
- 客户端权威模拟；所有影响产出的插件必须在服务端运行。
- 未签名插件进入官方排行榜、官方联机房间或全球市场。
- 插件在运行中替换核心 tick 顺序或删除核心内容。

## 2. 目标架构

```text
插件包（manifest + wasm + ui schema + assets）
        ↓
PluginSupervisor（发现、依赖、加载、启停、错误隔离）
        ↓
WasmPluginInstance（浏览器 / Node 共用 WebAssembly + 白名单 host imports）
        ↓ host ABI + capabilities
ExtensionRegistry（behavior / system / command / ui）
        ↓
ContentIndex（阶段一）+ GameEngine（阶段二 hook）
        ↓
现有 Vue UI / Server / 存档 / 联机协议
```

关键分层：

- `WasmPluginInstance` 只负责执行与资源限制，不理解工厂业务；当前是同步宿主，不是 Worker/Wasmtime。
- `ExtensionRegistry` 把插件注册的行为、系统、UI 挂到引擎和界面扩展点。
- `GameEngine` 仍然是唯一模拟权威；插件通过受控 API 读写，不直接持有核心状态。
- UI 插件不直接 import Vue 组件，由宿主用声明式 schema 渲染。

## 3. 插件包格式

```text
mymod/
  manifest.json
  plugin.wasm
  content/
    items.json
    recipes.json
    buildings.json
  ui/
    panel.json
  assets/
    icons/
  locales/
    zh-CN.json
```

`manifest.json`：

```json
{
  "id": "mymod",
  "name": "Arc Furnace",
  "version": "1.0.0",
  "apiVersion": 1,
  "gameVersion": ">=2.0.0",
  "side": "simulation",
  "dependencies": [],
  "loadAfter": ["core"],
  "capabilities": [
    "content:write",
    "sim:building",
    "sim:tick",
    "ui:panel",
    "storage"
  ],
  "entry": "plugin.wasm",
  "content": ["content/items.json", "content/recipes.json", "content/buildings.json"],
  "ui": ["ui/panel.json"]
}
```

字段约束：

| 字段 | 说明 |
| --- | --- |
| `id` | 模组命名空间，所有内容 ID 使用 `id:localId` |
| `apiVersion` | Host ABI 版本；不兼容直接拒绝 |
| `gameVersion` | 游戏版本范围；语义化版本 |
| `side` | `simulation`（服务端权威）/ `client`（仅 UI）/ `both` |
| `dependencies` | 依赖的模组 ID + 版本范围 |
| `loadAfter` | 稳定加载顺序提示 |
| `capabilities` | 默认拒绝，安装时展示 |
| `entry` | WASM 入口；数据包可以省略 |
| `content` | 阶段一内容文件 |
| `ui` | 阶段二 UI 扩展声明 |

插件 ID、内容 ID、行为 ID、UI ID 全部命名空间化，禁止无前缀 ID。

## 4. Host ABI v1

阶段二实际冻结 ABI v1。ABI 分“控制面”和“热路径”：

- 控制面：注册、初始化、存档、UI 声明，使用 JSON/MessagePack，调用频率低。
- 热路径：建筑 tick、配方完成、状态读写，使用固定输入/输出缓冲，禁止每物品一次 JSON 序列化。

### 4.1 插件导出

| 导出 | 时机 | 用途 |
| --- | --- | --- |
| `plugin_register() -> i32` | 内容冻结前 | 返回注册 JSON，声明 behavior/system/command/UI |
| `plugin_init(seed: u32)` | 加载完成后 | 初始化插件状态；种子由 content hash 派生 |
| `plugin_tick(tick: u32, dt_ms: u32)` | 每个全局 tick | 全局机制 |
| `plugin_building_tick(id_len: usize, dt_ms: u32, ratio_permille: u32) -> f64` | 建筑 tick | 自定义机器行为，返回速度倍率 |
| `plugin_recipe_complete(id_len: usize, slot: u32) -> i32` | 配方完成 | 特殊产出/副作用 |
| `plugin_command(command_len: usize) -> i32` | 命令 | 自定义命令；负数表示失败 |
| `plugin_ui_snapshot(id_len: usize) -> i32` | UI 读取 | 返回只读 JSON 快照到输出缓冲 |
| `plugin_state_ptr() -> *mut u8` / `plugin_state_len() -> usize` | 存档 | 暴露固定状态区 |
| `plugin_load(len: usize) -> i32` | 读档 | 从输入缓冲恢复状态 |

未使用的可选导出可以省略；`plugin_register`、`plugin_state_ptr/len` 是示例插件使用的核心导出。当前没有 `plugin_shutdown`、`plugin_event` 导出，事件通过 `host_emit` 记录。

### 4.2 Host 导入

| Host API | 能力 | 说明 |
| --- | --- | --- |
| `host_log(ptr, len)` | 无 | 限流日志 |
| `host_state_get(key_ptr, key_len, out_ptr, out_cap)` | `storage` | 插件命名空间状态读取 |
| `host_state_set(key_ptr, key_len, value_ptr, value_len)` | `storage` | 插件命名空间状态写入 |
| `host_inventory_get(item_ptr, item_len) -> f64` | `sim:inventory` | 查询库存 |
| `host_inventory_add(item_ptr, item_len, amount)` | `sim:inventory` | 受控库存增加 |
| `host_inventory_remove(item_ptr, item_len, amount) -> i32` | `sim:inventory` | 受控库存扣除 |
| `host_rng_u32() -> u32` | 无 | 确定性随机 |
| `host_emit(event_ptr, event_len)` | `sim:event` | 记录自定义事件 |

约束：

- 插件只拿 ID/字节缓冲，不拿 JavaScript 对象引用。
- 所有写操作经过宿主校验；不能直接改 `FactoryAccount`。
- `host_rng_u32` 由 `插件 ID + tick + 调用序号` 派生，禁止插件自带未播种随机。
- 未声明对应能力的导入在绑定层直接 no-op/拒绝。
- 当前**未实现** `host_register_item/recipe/building`、`host_fluid_*`、`host_power_*`；内容仍由阶段一声明式 `pack.json` 提供。这是阶段二的明确设计边界，不是“注册式内容 ABI”。

## 5. 新机器

### 5.1 两种机器

1. **参数化核心行为**：`core:crafter`、`core:miner`、`core:generator`、`core:lab`、`core:storage` 等。模组只提供参数，不需要写代码。
2. **自定义行为**：模组注册 `mymod:arcSmelter`，由 WASM 实现 tick，适合新机制机器。

`BuildingDef`：

```json
{
  "id": "mymod:arcFurnace",
  "behavior": "mymod:arcSmelter",
  "categories": ["mymod:arcSmelting"],
  "cost": { "core:steel": 100, "core:processingUnit": 20 },
  "powerPerSlot": 300,
  "moduleSlots": false,
  "unlock": { "type": "tech", "tech": "mymod:arcTech" }
}
```

### 5.2 机器行为接口

插件注册：

```text
register_behavior("mymod:arcSmelter", {
  onBuildingTick(ctx),
  onRecipeStart(ctx),
  onRecipeComplete(ctx),
  onSlotChanged(ctx),
  getUiSchema(ctx)
})
```

`ctx` 只暴露宿主句柄：

- `ctx.buildingId`、`ctx.level`、`ctx.slots`
- `ctx.getSlot(index)`、`ctx.setSlotRecipe(...)`
- `ctx.inventory` / `ctx.fluids` / `ctx.power` 的受控 API
- `ctx.rng()`、`ctx.tick`、`ctx.dt`
- `ctx.emit(event)`、`ctx.log(...)`
- `ctx.state.get/set`（按建筑实例命名空间）

禁止：

- `ctx` 暴露 Pinia、`window`、`fetch`、`localStorage`。
- 插件直接修改其他建筑或其他玩家的状态。
- 插件在 tick 中执行无界循环；宿主按 fuel/时间片中断。

### 5.3 机器 tick 与确定性

- 引擎按固定顺序调用：核心建筑 tick → 插件系统 tick → 插件建筑 tick；顺序写入 ABI 文档。
- 所有插件按 manifest 稳定排序；不得依赖 `Map` 插入顺序之外的未定义顺序。
- 离线结算与在线 tick 使用同一套插件逻辑；插件必须支持 `dt` 批量推进。
- 插件不得使用墙钟；需要时间时只读 `ctx.tick`。
- 插件状态序列化后，重放必须得到相同结果。

### 5.4 示例验收插件

阶段二必须交付一个官方示例 `example-arc-furnace`：

- 新增 `mymod:arcFurnace` 机器。
- 新增 `mymod:arcSmelting` 分类和配方。
- 自定义电力曲线与副产物处理。
- 提供建筑检查器面板，显示温度/进度。
- 单机、服务端、存档、联机均通过。

这个示例同时作为 SDK 模板和 ABI 回归测试。

## 6. 新机制

### 6.1 全局系统

插件可注册 `system`：

```text
register_system("mymod:weather", {
  onTickStart(ctx),
  onTickEnd(ctx),
  onEvent(ctx, event),
  onResearchComplete(ctx, techId),
  onWaveStart(ctx),
  onWaveEnd(ctx)
})
```

用途：

- 新资源/环境机制（通过物品 + 插件状态表达）。
- 新事件、新任务条件、新经济规则。
- 与核心系统交互，但只能通过 Host API。

### 6.2 自定义命令

- 插件可注册 `mymod:doThing` 命令，UI 通过宿主派发。
- 命令必须声明参数 schema；服务端校验权限、速率、前置条件。
- 命令进入现有 `src/core/commands.ts` 的命令分发，但由插件 handler 执行。
- 单机与服务端共用同一命令校验逻辑；禁止客户端直接改状态。

### 6.3 新机制的数据边界

- 新物品/流体走阶段一内容包。
- 新机器状态放插件命名空间，不污染 `PlanetFactory` 核心字段。
- 新全局状态放 `pluginData["mymod"]`，带 schema 版本。
- 如需新核心字段，必须升级 ABI/引擎，不允许插件动态扩展核心对象。

## 7. 新 UI

### 7.1 UI 扩展点

| 扩展点 | 位置 | 典型用途 |
| --- | --- | --- |
| `factory.sidebar` | 工厂侧边栏 | 新工具入口 |
| `building.inspector` | 建筑检查器 | 机器状态/自定义槽位 |
| `tool.panel` | 浮动工具面板 | 大型配置界面 |
| `overlay` | 工厂画布覆盖层 | 可视化/提示 |
| `settings.section` | 设置页 | 模组配置 |

`manifest.ui`：

```json
[
  {
    "id": "mymod:arcPanel",
    "slot": "building.inspector",
    "entry": "ui/panel.json",
    "titleKey": "ui.mymod.arcPanel"
  }
]
```

### 7.2 两级 UI

**Level 1：声明式 schema（当前已实现）**

宿主提供安全组件白名单：

- 文本、数值、进度条、状态灯
- 键值对、按钮、分隔线
- 只读快照数据绑定；按钮通过命令派发

插件只输出 JSON schema 和数据绑定；宿主用现有 Vue 组件渲染。优点：主题一致、可访问性/键盘/触控由宿主保证、无 XSS。

**Level 2：sandbox iframe（已实现）**

用于复杂 UI：`sandbox="allow-scripts"`（不含 `allow-same-origin`）、`postMessage` 命令、CSP 限制子资源/`fetch`。iframe 不能访问父 DOM/Cookie/localStorage，命令只接受当前 `contentWindow` 发来的消息，并由监督器再次校验归属。CSP/sandbox 不是 CPU 或网络硬沙箱，iframe 仍按不可信 UI 对待。声明式仍是首选，iframe 只用于图表/画布等声明式难以覆盖的场景。

### 7.3 UI 与状态

- UI 不直接读写 Pinia；读取走宿主快照，写入走命令。
- 每次 tick 只推送差量；大列表分页/虚拟滚动由宿主负责。
- UI 插件声明 `side: client` 时不得影响模拟；服务端不加载其 UI 代码。
- 所有按钮/快捷键遵循现有可访问性规范；插件不能覆盖核心快捷键。

## 8. 运行时选择

### 8.1 当前实现

- 浏览器与 Node 共用 `WasmPluginInstance`，使用原生 `WebAssembly` 同步执行；同一个 `.wasm` 二进制。
- 插件编译目标 `wasm32-unknown-unknown`，不链接 WASI；请求未授权 import 会在实例化前拒绝。
- 资源限制：WASM ≤ 4 MiB、线性内存 ≤ 16 MiB、单次调用 ≤ 4 ms、单次操作累计 ≤ 16 ms、每 tick ≤ 4096 次调用、每 tick 日志 ≤ 32 条、状态 ≤ 64 KiB/128 个 key、每 tick 库存写入 ≤ 1,000,000 单位。
- 加载保护：实例化前解析 memory 段，拒绝初始内存或声明最大内存超过 16 MiB 的模块；拒绝 `start` section；编译/实例化等待上限 5 秒。
- 单次调用超时只能在函数返回后判定，**无法中断 WASM 内部无限循环**；这是当前同步宿主的已知硬限制。崩溃、抛错、超时、超内存会在返回后禁用该插件；无限循环会阻塞宿主线程。

### 8.2 阶段三 P0：硬中断

> 阶段三已落地：浏览器/Node 默认 Worker + 100 ms 操作硬超时 + `terminate()`；详见 `doc/MOD_PLUGIN_PHASE3.md`。以下为阶段二立项时的原始分析与部署约束，保留作历史记录。

- 目标：把插件调用放进 Worker/独立进程，用 fuel/epoch 或宿主侧信号中断死循环，再把结果同步/异步回主模拟。
- 影响：需要把 `tickFactory` 的插件段改成可等待的调用边界，并同步改造命令、UI 快照、存档捕获和联机 tick；不能在阶段二内局部替换而不破坏确定性。
- 阶段二部署约束：官方服务端只启用 `FACTORY_PLUGIN_ALLOWLIST` 内的插件，生产环境使用进程级超时/重启兜底；不加载不可信第三方插件。客户端设置页会展示“同步宿主”限制。

### 8.3 不支持

- 原生 Node addon、任意系统调用、动态库加载。
- 插件自带网络请求、下载器、自动更新器。
- 插件直接修改核心源码或构建产物。

## 9. 确定性、联机与存档

### 9.1 确定性

- 固定 tick、固定插件顺序、种子 RNG。
- 禁止墙钟、网络、未播种随机、并发不确定性。
- 浮点行为限制在 ABI 允许的数值范围；关键经济计算使用整数/定点。
- 服务端记录 `seed + pluginHashes + contentHash`，用于回放和问题复现。

### 9.2 联机

- 服务端是唯一模拟权威；客户端只发命令、渲染快照。
- `hello` 带上客户端 `simHash`（内容 + 模拟插件代码/版本/能力/依赖/顺序）；`welcome` 返回服务端清单。
- `simHash` 不一致直接拒绝，并提示缺失/多余/版本或能力不符的插件；插件运行期失败会刷新 `simHash`，在线房间在下一次 tick 前断开旧客户端重新握手。
- UI-only 插件使用独立 `uiHash`（包含面板 id、slot、声明、元素和 iframe HTML），不要求服务端匹配；不得影响模拟。
- 官方排行榜/全球市场只接受批准的内容与插件哈希；否则进入独立规则集。

### 9.3 存档

- `pluginData[pluginId]` 存 opaque bytes/JSON，带 `schemaVersion`、`codeHash`；读档只接受当前支持的 `schemaVersion=1`。
- 插件卸载或代码哈希变化后保留 orphaned 数据，重新安装且哈希匹配可恢复；无法恢复时给出报告。
- 插件定义的建筑/物品在核心存档中只存 ID；内容定义不写入存档。
- 状态区 ≤ 64 KiB、最多 128 个 key；存档捕获失败会删除本次 envelope 并禁用插件，避免半写入。

## 10. 安全

- 能力默认拒绝；安装时展示权限；服务端可用 `FACTORY_PLUGIN_ALLOWLIST` 强制 allowlist。
- allowlist 在内容装配前按插件目录跳过未授权包，并在读取 `pack.json` 前完成过滤；其物品/配方/建筑不会进入官方房间的 `ContentIndex`，损坏的被排除包也不会阻断服务端启动。`FACTORY_DISABLED_PLUGINS` 是保留存档的兼容性禁用，不等同于安全边界。
- 阶段二当时未实现签名/哈希白名单；阶段三已实现 Ed25519 + 哈希 allowlist，见 `doc/MOD_PLUGIN_PHASE3.md`。
- ZIP 路径穿越、解压炸弹、超大资源、SVG 脚本、HTML 注入全部拦截；WASM 只暴露白名单 host imports，不提供 WASI 文件/网络。
- UI 支持声明式 schema 与 sandbox iframe：iframe 使用 `sandbox="allow-scripts"`（不含 `allow-same-origin`），宿主注入 `default-src 'none'` CSP，禁止网络、表单、子 frame 和父级导航；命令只能通过 `postMessage` 回到宿主并按 iframe `contentWindow` 校验来源。
- 插件异常隔离：崩溃/超时/超内存只禁用该插件，不拖垮房间；失败时反注册 behavior/system/command/panel 并释放 WASM 实例，刷新 `simHash`/`uiHash`。无限循环是同步宿主已知限制，列入阶段三 P0（见 8.2）。
- 资源配额：每插件 WASM/内存、单次调用/单次操作时间、每 tick 调用次数、状态大小、日志速率、库存写入总量。

## 11. 实施阶段与状态

### M0 ABI 原型（已实现，设计有调整）

- 最小 WASM 插件注册 behavior/system/command/UI；内容（物品/配方/建筑/分类）仍由阶段一 `pack.json` 声明。
- 浏览器与 Node 宿主都能加载，输出一致的内容哈希。

**实现说明**：没有实现 `host_register_item/recipe/building`。这是有意的“声明式内容 + WASM 行为”边界；插件内容 ID 仍全部命名空间化。

### M1 插件宿主与生命周期（已实现）

- `PluginSupervisor`：manifest、依赖、加载顺序、启停、错误隔离。
- 能力校验、版本校验、代码哈希。
- 插件诊断页：已加载、错误、资源使用、禁用原因、最近日志。

**验证**：坏插件不会阻止 `core` 启动；依赖缺失有明确错误。

### M2 新机器（已实现）

- `register_behavior`、`plugin_building_tick`、`plugin_recipe_complete`。
- 机器状态命名空间与存档；示例 `example-arc-furnace` 跑通浏览器与 Node。
- 离线大步长使用指数温度收敛，避免旧版 `dt` 截断。

**验证**：示例机器能生产、耗电、存档、读档；浏览器已实际建造并看到炉温/炉渣/泄压面板。

### M3 新机制（已实现）

- 全局 system hooks、确定性随机、自定义命令。
- 命令校验、服务端分发、UI 调用链路。
- 示例环境温度系统与 `purge` 命令跑通。

### M4 新 UI（已实现：声明式 + sandbox iframe）

- 声明式 UI schema 宿主；`building.inspector` 扩展点。
- 主题、键盘、触控、错误边界沿用现有组件。
- iframe 面板以 `sandbox="allow-scripts"` + CSP 隔离，仅允许通过 `postMessage` 发命令；示例 `example-arc-furnace:arcIframe` 已跑通。

### M5 联机（已实现）

- `simHash` / `uiHash` 握手。
- 服务端加载插件、客户端匹配/拒绝。
- UI-only 插件不进入 `simHash`；服务端 allowlist 可强制官方房间规则。

### M6 SDK（已交付 Rust 示例与文档，JS 运行时未实现）

- `doc/PLUGIN_SDK.md`、`plugins-src/example-arc-furnace`。
- `pnpm plugin:build`、`pnpm smoke:plugin`、`pnpm smoke:plugin-server`。
- 未提供 `mod create/validate/pack/dev` 一体化 CLI 和 QuickJS。

### M7 加固（已实现阶段二边界）

- ZIP/WASM/UI 体积与数量上限、路径穿越、重复 ID、坏插件隔离、能力门控、allowlist 内容隔离。
- 单次操作总预算、加载期内存预检、start section 拒绝、库存写入事务回滚、状态 KV 上限。
- 1000 建筑/30 tick 压力测试、随机 WASM/非法 manifest 模糊测试、坏插件隔离、能力/UI 哈希差异、失败清理已通过。
- 阶段三 P0：WASM 无限循环硬中断（见 8.2）；阶段三 P1：签名校验、真实浏览器/服务端 E2E 对拍。

## 12. 测试与验收

### 12.1 ABI 一致性

- 浏览器 host 与 Node host 对同一插件返回相同注册结果、tick 结果、存档 bytes。
- 插件导出缺失、版本不匹配、host import 未声明均有明确错误。

### 12.2 机器与机制

- 示例机器：生产、耗电、堵料、断料、离线结算、存档/读档。
- 示例全局机制：tick 顺序、事件、命令、重放一致。
- 插件异常：抛错、超时、超内存被隔离；无限循环是同步宿主限制，列入阶段三 P0。

### 12.3 UI

- 声明式面板在 1440/800/420/375 宽度可用。
- iframe 无法访问父 DOM（浏览器实测 `SecurityError`）；命令只能经宿主，且按 iframe `contentWindow` 校验来源。
- 键盘、触控、焦点、关闭行为符合现有 UI 规范。
- 插件 UI 崩溃不影响工厂主界面。

### 12.4 联机与存档

- `simHash` 不一致拒绝；UI-only 插件不影响进入。
- 服务端重启后插件状态恢复。
- 卸载插件后 orphaned 数据可读；重装可恢复。
- 旧阶段一存档可升级到阶段二。

### 12.5 性能与安全

- 每 tick/加载/命令/UI 的插件调用预算；单次调用与单次操作累计超限均禁用插件。
- 1000 个插件建筑、30 tick 压力基准通过（`smoke:plugin-stress`，约 180–196 ms，90030 次调用）。
- 随机 WASM 40 次实例化失败、非法 manifest 40 次被隔离；恶意 zip、路径穿越、超大资产、SVG XSS 在 smoke 中拒绝。
- `smoke:plugin` 额外覆盖：能力差异改变 `simHash`、UI 内容改变 `uiHash`、失败插件清理、库存超限回滚、4 GiB 初始/声明最大内存预检、allowlist 内容排除、被排除目录在读取 `pack.json` 前跳过。
- sandbox iframe 已验证父页面无法读取其 DOM；命令来源按 `contentWindow` 校验。
- 官方服务器只允许 allowlist 插件；签名/哈希白名单列入阶段三。

## 13. 风险与回滚

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| ABI 频繁变动 | 模组反复重写 | `apiVersion`、兼容层、先冻结 v1 |
| 插件拖慢 tick | 联机卡顿 | 每 tick 预算、批量 hook、性能基准 |
| 沙箱逃逸/资源耗尽 | 服务端安全 | 无 WASI、fuel/内存、签名、allowlist |
| UI 生态碎片 | 风格/可访问性崩坏 | 声明式优先、iframe 隔离、主题 token |
| 存档被插件污染 | 无法回滚 | 插件状态命名空间、orphaned、版本迁移 |
| 联机不同步 | 房间不可用 | 服务端权威、simHash、拒绝不匹配 |
| 模组作弊 | 排行榜失真 | 验证哈希、官方规则集、独立榜单 |

回滚策略：

- 每个插件独立启停；坏插件可单独禁用，禁用后其建筑不再显示、不再耗电。
- 服务端 `FACTORY_DISABLED_PLUGINS` 强制禁用；`FACTORY_SAFE_MODE=1` 只加载纯数据插件。
- 设置页“内容包”可卸载外部插件包；内置示例可禁用，但不可重复安装覆盖。
- 阶段二上线前保留阶段一内容包回滚路径。

## 14. 阶段二退出标准

- [x] 阶段一的所有验收项仍然通过。
- [x] 一个示例 WASM 插件能新增机器、配方、分类，并在单机生产。
- [x] 同一插件能在 Node 服务端运行，浏览器/服务端结果一致（双宿主 180 tick 对拍通过；浏览器手工链路复验通过）。
- [x] 插件可注册全局机制和自定义命令。
- [x] 插件可注册声明式 UI 面板，复杂 UI 可用 sandbox iframe（声明式 + iframe 示例均已跑通）。
- [x] 插件状态可存档/读档；卸载后可 orphaned 恢复。
- [x] `simHash` 联机握手生效；不一致拒绝，UI-only 插件不阻塞联机。
- [x] 插件崩溃、超时、超内存均被隔离；无限循环硬中断列入阶段三 P0（同步宿主限制见 8.2，已完成威胁建模与部署约束）。
- [x] 官方示例、SDK、API 文档、迁移指南齐全（`PLUGIN_SDK.md`、`PLUGIN_MIGRATION.md`、`mods/README.md`）。
- [x] 性能、确定性、安全性测试通过（对拍、1000 建筑压力、随机 WASM/非法 manifest 模糊、iframe 隔离、全量 smoke）。

> 阶段二完成边界：同步 WASM 宿主无法硬中断第三方插件内部死循环；这不是“未验证”，而是已记录并在 8.2 明确排入阶段三 P0 的架构限制。官方部署必须使用 allowlist/安全模式与进程级兜底。

## 15. 实施记录

### 15.1 已落地

- 插件契约与能力：`src/plugins/schema.ts`、`src/plugins/registry.ts`。
- WASM 宿主：`src/plugins/wasmHost.ts`，浏览器/Node 共用，白名单 imports、内存/调用/日志/单次操作预算、初始内存预检、start section 拒绝。
- 监督器：`src/plugins/supervisor.ts`，依赖排序、错误隔离、启停、扩展注册/反注册、插件存档、状态 KV 上限、库存写入上限与失败回滚、`simHash`/`uiHash`。
- 浏览器包加载：`src/plugins/loaderBrowser.ts`、`src/content/loaderBrowser.ts`（zip 内 `manifest.json`/`plugin.wasm`/`ui`，IndexedDB）。
- Node 加载：`server/pluginNode.ts`（`mods/*/manifest.json`，路径越界保护）。
- 引擎 hook：`src/logic/factory/engine.ts`（system tick、建筑 tick、配方完成、电力需求）。
- 命令：`factory.plugin.command` 进入现有命令分发。
- 联机：协议 v6、`simHash`/`uiHash`、Hello/Welcome 插件清单、服务端 allowlist/禁用/安全模式。
- 存档：`pluginData[pluginId]` 捕获/恢复；代码哈希不匹配标记 orphaned，不强行恢复。
- UI：`PluginInspectorPanel.vue` 声明式面板与 sandbox iframe；设置页插件诊断、启停、日志、包管理。
- 示例：`plugins-src/example-arc-furnace`、`mods/example-arc-furnace`、`public/plugins/example-arc-furnace.zip`（含 `ui/panel.json` 与 `ui/iframe.html`）。
- 脚本：`scripts/plugin-build.ts`、`scripts/plugin-smoke.ts`、`scripts/plugin-server-smoke.ts`、`scripts/plugin-parity-smoke.ts`、`scripts/plugin-stress-smoke.ts`。
- 文档：`doc/PLUGIN_SDK.md`、`doc/PLUGIN_MIGRATION.md`、`mods/README.md`。

### 15.2 与计划偏差

1. **内容注册**：ABI 没有 `host_register_item/recipe/building`；物品/配方/建筑/分类仍由阶段一 JSON 内容包声明。WASM 只注册 behavior/system/command/UI。这样内容哈希、校验、存档兼容全部复用阶段一，代价是“纯代码插件”不能动态造内容。
2. **运行时**：没有 Worker/Wasmtime；使用同步 WebAssembly。调用返回后才能检查单次/累计预算，WASM 内部死循环仍会卡住主线程。
3. **UI**：实现声明式 schema 和 sandbox iframe；iframe 不含同源权限、网络被 CSP 禁止，命令只经宿主校验。复杂图表仍建议优先声明式。
4. **安全**：allowlist 在内容装配阶段排除未授权插件内容，但仍按 ID、不做签名/发布者校验；`FACTORY_SAFE_MODE` 只加载无 `entry` 的纯数据插件。无限循环硬中断留在阶段三 P0。
5. **SDK**：交付 Rust 示例与构建脚本，没有 `mod create/validate/pack/dev` 一体化 CLI，也没有 QuickJS。
6. **对拍**：`plugin-parity-smoke` 是同一 JS 宿主的 browser/server 双实例对拍，不是完整浏览器 E2E；浏览器生产/UI/存档链路已手工复验。

### 15.3 验证命令

```powershell
pnpm run typecheck
pnpm run build
pnpm test
pnpm run test:factory
pnpm run plugin:build
pnpm run smoke:plugin
pnpm run smoke:plugin-server
pnpm run smoke:plugin-parity
pnpm run smoke:plugin-stress
```

浏览器手工链路：设置 → 内容包确认 `example-arc-furnace` 已加载（2 面板，`simHash`/`uiHash` 与服务端对拍输出一致） → 建造电弧熔炉 → 选择“电弧冶炼铁板” → 建太阳能供电 → 观察声明式面板与 iframe 沙箱仪表 → 点击 iframe 按钮，设置页日志出现 `arc furnace pressure purged` → 父页面读取 iframe DOM 被 `SecurityError` 拒绝 → 导出/导入存档。

### 15.4 后续建议

- P0：为 WASM 增加 Worker/epoch 或 fuel 硬中断，避免恶意/错误插件卡死主线程（阶段二已记录边界，阶段三实施）。
- P1：服务端签名/哈希 allowlist；官方房间只允许签名包。
- P1：真实浏览器/服务端逐 tick E2E 对拍；当前 parity 仍是同一 JS 宿主的双实例。
- P2：声明式 UI 扩展更多组件；iframe 已可用，后续补数据桥与主题 token 透传。
- P2：`mod` CLI、AssemblyScript SDK。
