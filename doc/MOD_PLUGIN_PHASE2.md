# 阶段二：模组插件化改造计划（新机器 / 新机制 / 新 UI）

> 状态：规划稿，未开始实现  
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
PluginHost（浏览器 Worker / Node Wasmtime）
        ↓ host ABI + capabilities
ExtensionRegistry（behavior / system / command / ui）
        ↓
ContentIndex（阶段一）+ GameEngine（阶段二 hook）
        ↓
现有 Vue UI / Server / 存档 / 联机协议
```

关键分层：

- `PluginHost` 只负责执行与资源限制，不理解工厂业务。
- `ExtensionRegistry` 把插件注册的行为、系统、UI 挂到引擎和界面扩展点。
- `GameEngine` 仍然是唯一模拟权威；插件通过受控 API 读写，不直接持有核心状态。
- UI 插件不直接 import Vue 组件，由宿主渲染或 iframe 承载。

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

## 4. Host ABI v0

ABI 分“控制面”和“热路径”：

- 控制面：注册、初始化、存档、UI 声明，使用 JSON/MessagePack，调用频率低。
- 热路径：建筑 tick、配方完成、状态读写，尽量使用共享内存/typed array 或批量调用，禁止每物品一次 JSON 序列化。

### 4.1 插件导出

| 导出 | 时机 | 用途 |
| --- | --- | --- |
| `plugin_register(host)` | 内容冻结前 | 注册内容、behavior、system、command、UI |
| `plugin_init(seed)` | 内容冻结后 | 初始化插件状态 |
| `plugin_tick(tick)` | 每个全局 tick | 全局机制 |
| `plugin_building_tick(instance, dt)` | 建筑 tick | 自定义机器行为 |
| `plugin_recipe_complete(instance, slot, recipe)` | 配方完成 | 特殊产出/副作用 |
| `plugin_event(event)` | 事件总线 | 研究完成、波次、市场等 |
| `plugin_save() -> bytes` | 存档 | 序列化插件状态 |
| `plugin_load(bytes)` | 读档 | 恢复插件状态 |
| `plugin_shutdown()` | 卸载/关闭 | 清理资源 |

导出名和参数在 ABI v1 冻结；后续只做向后兼容扩展。

### 4.2 Host 导入

| Host API | 能力 | 说明 |
| --- | --- | --- |
| `host_register_item` | `content:write` | 注册物品/流体 |
| `host_register_recipe` | `content:write` | 注册配方 |
| `host_register_building` | `content:write` | 注册建筑定义 |
| `host_register_behavior` | `sim:building` | 注册机器行为 |
| `host_register_system` | `sim:tick` | 注册全局系统 |
| `host_register_command` | `sim:command` | 注册命令 |
| `host_register_ui` | `ui:panel` | 注册声明式 UI |
| `host_query_*` | 只读 | 查询内容、库存、建筑、科技 |
| `host_state_get/set` | `storage` | 插件命名空间状态 |
| `host_rng_u32` | 无 | 确定性随机 |
| `host_log` | 无 | 限流日志 |
| `host_emit_event` | `sim:event` | 发出自定义事件 |
| `host_inventory_*` | `sim:inventory` | 受控库存读写 |
| `host_fluid_*` | `sim:fluid` | 受控流体读写 |
| `host_power_*` | `sim:power` | 受控电力读写 |

约束：

- 插件只拿句柄/ID，不拿 JavaScript 对象引用。
- 所有写操作经过宿主校验；不能直接改 `FactoryAccount`。
- `host_rng_u32` 由服务端种子驱动；禁止插件自带未播种随机。
- `host_log` 限流；日志进入插件诊断面板。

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

**Level 1：声明式 schema（默认）**

宿主提供安全组件白名单：

- 文本、数值、进度条、状态灯
- 下拉、开关、滑块、按钮
- 表格、列表、物品槽、流体槽
- 标签页、折叠块

插件只输出 JSON schema 和数据绑定；宿主用现有 Vue 组件渲染。优点：主题一致、可访问性/键盘/触控由宿主保证、无 XSS。

**Level 2：sandbox iframe（复杂 UI）**

- 插件提供 HTML/JS bundle，运行在 `sandbox="allow-scripts"` iframe。
- 只能通过 `postMessage` RPC 读取宿主提供的快照、派发命令。
- 禁止访问父页面 DOM、Cookie、localStorage；CSP 限制网络。
- 宿主提供主题 token、尺寸约束、关闭/焦点管理。
- iframe 崩溃不影响游戏主界面。

### 7.3 UI 与状态

- UI 不直接读写 Pinia；读取走宿主快照，写入走命令。
- 每次 tick 只推送差量；大列表分页/虚拟滚动由宿主负责。
- UI 插件声明 `side: client` 时不得影响模拟；服务端不加载其 UI 代码。
- 所有按钮/快捷键遵循现有可访问性规范；插件不能覆盖核心快捷键。

## 8. 运行时选择

### 8.1 WASM 优先

- 浏览器：Web Worker + 原生 WebAssembly；不使用 WASI 网络/文件能力。
- 服务端：Wasmtime / Wazero / Extism 一类可计量运行时；同一 `.wasm` 二进制。
- 宿主实现两套（浏览器 JS host、Node host），共用 ABI 一致性测试。
- 计量：内存上限、fuel/epoch 中断、单 tick CPU 预算、日志限流、状态大小上限。

### 8.2 JS 脚本（可选）

- 通过 QuickJS 编译到 WASM，在 Worker 中运行；与 WASM 共用 Host ABI。
- 适合轻量模组和快速原型；不作为服务端唯一安全边界。
- 禁止 `eval` 之外的逃逸；无 DOM、无网络、无文件系统。
- 若生态不需要，可延后到阶段二后半段。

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
- `hello` 带上客户端 `simHash`（内容 + 行为插件代码哈希）；`welcome` 返回服务端清单。
- `simHash` 不一致直接拒绝，并提示缺失/多余/版本不符的插件。
- UI-only 插件使用独立 `uiHash`，不要求服务端匹配；不得影响模拟。
- 官方排行榜/全球市场只接受批准的内容与插件哈希；否则进入独立规则集。

### 9.3 存档

- `pluginData[pluginId]` 存 opaque bytes/JSON，带 `schemaVersion`、`codeHash`。
- 插件卸载后保留 orphaned 数据，重新安装可恢复；无法恢复时给出报告。
- 插件定义的建筑/物品在核心存档中只存 ID；内容定义不写入存档。
- 存档迁移按 `contentHash`/`apiVersion` 执行；不兼容时阻止加载而不是静默降级。

## 10. 安全

- 能力默认拒绝；安装时展示权限；服务端可强制 allowlist。
- 插件包签名/哈希；官方房间默认只允许签名插件。
- ZIP 路径穿越、解压炸弹、超大资源、SVG 脚本、HTML 注入全部拦截。
- WASM 只暴露白名单 host imports；不提供 WASI 文件/网络。
- UI iframe sandbox + CSP；禁止父页面 DOM 访问。
- 插件异常隔离：崩溃/超时只禁用该插件，不拖垮房间；保留错误报告和禁用原因。
- 资源配额：每插件内存、fuel、每 tick 调用次数、状态大小、实体数量、日志速率。

## 11. 实施阶段

### M0 ABI 原型

- 一个最小 WASM 插件：注册一个物品、一个配方、一个 behavior。
- 浏览器 Worker 与 Node 宿主都能加载，输出一致的内容哈希。
- 不接 UI，不接联机。

**退出**：同一 `.wasm` 在两端注册出相同内容。

### M1 插件宿主与生命周期

- `PluginSupervisor`：manifest、依赖、加载顺序、启停、错误隔离。
- 能力校验、版本校验、代码哈希。
- 插件诊断页：已加载、错误、资源使用、禁用原因。

**退出**：坏插件不会阻止 `core` 启动；依赖缺失有明确错误。

### M2 新机器

- `register_behavior`、`onBuildingTick`、`onRecipeComplete`。
- 机器状态命名空间与存档。
- 示例 `example-arc-furnace` 跑通单机。

**退出**：示例机器能生产、耗电、存档、读档、离线结算。

### M3 新机制

- 全局 system hooks、事件总线、自定义命令。
- 命令校验、服务端分发、UI 调用链路。
- 示例全局机制（如环境/天气）跑通。

**退出**：插件机制在单机与服务端行为一致。

### M4 新 UI

- 声明式 UI schema 宿主；`building.inspector`、`tool.panel` 扩展点。
- iframe 沙箱（可选，但至少完成一个复杂面板原型）。
- 主题、键盘、触控、错误边界。

**退出**：示例插件面板可操作机器并显示实时状态。

### M5 联机

- `simHash` / `uiHash` 握手。
- 服务端加载插件、客户端匹配/拒绝。
- UI-only 插件、官方规则集、排行榜限制。

**退出**：内容/插件不一致无法进入；一致时多人协同正常。

### M6 SDK 与 JS（可选）

- Rust/AssemblyScript/C++ SDK 包装。
- QuickJS 运行时与同一 ABI。
- `mod create`、`mod validate`、`mod pack`、`mod dev` 工具。
- 示例、API 文档、迁移指南。

### M7 加固

- fuzz、资源耗尽、恶意包、确定性回放、性能基准。
- ABI v1 冻结；后续只做兼容扩展。

## 12. 测试与验收

### 12.1 ABI 一致性

- 浏览器 host 与 Node host 对同一插件返回相同注册结果、tick 结果、存档 bytes。
- 插件导出缺失、版本不匹配、host import 未声明均有明确错误。

### 12.2 机器与机制

- 示例机器：生产、耗电、堵料、断料、离线结算、存档/读档。
- 示例全局机制：tick 顺序、事件、命令、重放一致。
- 插件异常：抛错、超时、超内存、无限循环均被隔离。

### 12.3 UI

- 声明式面板在 1440/800/420/375 宽度可用。
- iframe 无法访问父 DOM；命令只能经宿主。
- 键盘、触控、焦点、关闭行为符合现有 UI 规范。
- 插件 UI 崩溃不影响工厂主界面。

### 12.4 联机与存档

- `simHash` 不一致拒绝；UI-only 插件不影响进入。
- 服务端重启后插件状态恢复。
- 卸载插件后 orphaned 数据可读；重装可恢复。
- 旧阶段一存档可升级到阶段二。

### 12.5 性能与安全

- 每 tick 插件调用预算；超过预算降级/禁用。
- 1000 个插件建筑、10 个行为插件的压力测试。
- 恶意 zip、路径穿越、超大资产、SVG XSS、无限循环测试。
- 官方服务器只允许签名/allowlist 插件。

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

- `plugins.enabled` 总开关；关闭后按纯 `core` 内容启动。
- `plugins.safeMode`：只加载签名插件，禁用所有 behavior/system。
- 每个插件独立启停；坏插件可单独禁用。
- 阶段二上线前保留阶段一内容包回滚路径。

## 14. 阶段二退出标准

- [ ] 一个示例 WASM 插件能新增机器、配方、分类，并在单机生产。
- [ ] 同一插件能在 Node 服务端运行，浏览器/服务端结果一致。
- [ ] 插件可注册全局机制和自定义命令。
- [ ] 插件可注册声明式 UI 面板，复杂 UI 可用 sandbox iframe。
- [ ] 插件状态可存档/读档；卸载后可 orphaned 恢复。
- [ ] `simHash` 联机握手生效；不一致拒绝，UI-only 插件不阻塞联机。
- [ ] 插件崩溃、超时、超内存、无限循环均被隔离。
- [ ] 官方示例、SDK、API 文档、迁移指南齐全。
- [ ] 性能、确定性、安全性测试通过。
- [ ] 阶段一的所有验收项仍然通过。
