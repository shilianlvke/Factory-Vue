# 插件迁移指南（阶段一内容包 → 阶段三隔离插件）

> 适用：已有阶段一 `mods/<pack>/pack.json` 内容包，准备增加 WASM 行为、命令或 UI。  
> 不要求重写内容 JSON；阶段一内容包可以原样继续使用，但阶段三默认要求 Worker 隔离与可声明的内存上限。

## 1. 迁移判断

先确定模组属于哪一层：

- **只新增物品、配方、建筑参数、科技、分类、图标、本地化**：保持阶段一内容包，不要加 WASM。
- **新增机器行为、全局机制、命令**：增加 `manifest.json` 与 `plugin.wasm`，内容仍放 `pack.json`。
- **只新增界面**：可以只写 `manifest.json` + `ui/*.json`，不提供 WASM。
- **需要任意文件/网络/原生能力**：阶段二不支持；应拆成宿主功能或放弃该设计。

## 2. 目录迁移

阶段一：

```text
mods/mymod/
  pack.json
  items.json
  recipes.json
  buildings.json
  locales/zh-CN.json
```

阶段二在同一个目录增加：

```text
mods/mymod/
  manifest.json          # 新增：插件身份、能力、入口
  plugin.wasm            # 可选：Rust/C 编译产物
  ui/panel.json          # 可选：声明式面板
  ui/panel.html          # 可选：sandbox iframe 面板
  pack.json              # 保留
  ...
```

`pack.json` 的 `id` 必须与 `manifest.json` 的 `id` 一致；内容 ID 继续使用 `mymod:localId`。插件不能占用 `core` 命名空间。

## 3. manifest 最小模板

```json
{
  "id": "mymod",
  "name": "My Mod",
  "version": "1.0.0",
  "apiVersion": 1,
  "gameVersion": ">=2.0.0",
  "side": "simulation",
  "capabilities": ["sim:building", "sim:tick", "sim:command", "sim:inventory", "storage"],
  "entry": "plugin.wasm"
}
```

能力按实际需要申请；未声明的库存、状态和事件 API 会在宿主绑定层失效。`side: client` 只能注册 UI，不能注册 behavior/system/command。

## 4. 内容与行为的连接

阶段一建筑通过 `behavior` 字段连接行为：

```json
{
  "id": "mymod:smelter",
  "name": "My Smelter",
  "behavior": "mymod:smelterBehavior",
  "categories": ["mymod:smelting"],
  "baseCost": { "core:ironPlate": 20 },
  "powerPerSlot": 120,
  "speed": 1,
  "moduleSlots": false,
  "unlock": { "type": "always" }
}
```

- 建筑、配方、分类仍由 `pack.json` 及其 JSON 文件声明。
- 行为、系统、命令、UI 的 ID 由 WASM 的 `plugin_register` 返回，必须使用 `mymod:` 前缀。
- 插件配方类别会由内容运行时补命名空间；不要在 `recipes.json` 里手写宿主限定后的 ID。
- 如果建筑复用 core 行为（`core:crafter` 等），不需要 WASM。

## 5. WASM ABI v1 迁移

如果从阶段一的自定义脚本/原型迁移，按 ABI v1 重写导出：

| 导出 | 用途 |
| --- | --- |
| `plugin_input_ptr` / `plugin_input_cap` | 宿主写入 JSON 输入的固定缓冲 |
| `plugin_output_ptr` / `plugin_output_cap` | 插件写回 JSON 输出的固定缓冲 |
| `plugin_register` | 返回注册 JSON 的字节数 |
| `plugin_building_tick` | 建筑 tick；输入含 building/slots/tick/dt |
| `plugin_recipe_complete` | 配方完成；返回产物/副产物 |
| `plugin_tick` | 全局 system tick |
| `plugin_command` | 命令入口 |
| `plugin_ui_snapshot` | 声明式 UI 快照 |
| `plugin_state_ptr` / `plugin_state_len` | 可选：持久化状态区 |
| `plugin_load` | 可选：读档恢复 |
| `plugin_api_version` | 可选：返回 1，宿主会校验 |

完整输入/输出字段、host imports、能力门控见 `doc/PLUGIN_SDK.md`。示例实现见 `plugins-src/example-arc-furnace/src/lib.rs`。

迁移时优先保持**纯函数 + 固定 tick**：不要读墙钟、不要用未播种随机、不要在同一 tick 内依赖调用顺序之外的全局状态。需要随机数时使用 `host_rng_u32`。

## 6. UI 迁移

### 声明式面板

阶段一没有插件 UI；阶段二推荐先把面板写成声明式 JSON（`ui/panel.json`）：

```json
{
  "id": "mymod:panel",
  "slot": "building.inspector",
  "title": "My Panel",
  "behavior": "mymod:smelterBehavior",
  "elements": [
    { "type": "status", "label": "温度", "value": "temperature", "tone": "warn" },
    { "type": "button", "label": "泄压", "command": "mymod:purge", "variant": "outline" }
  ]
}
```

按钮只能发命令，不能直接改状态；所有写操作仍走命令层。

### sandbox iframe 面板

需要复杂图表/画布时，可增加 `ui/panel.html`，在 manifest 中声明 `kind: "iframe"`：

```json
{
  "id": "mymod:iframe",
  "slot": "building.inspector",
  "entry": "ui/panel.html",
  "kind": "iframe",
  "title": "My Dashboard",
  "behavior": "mymod:smelterBehavior"
}
```

iframe 以 `sandbox="allow-scripts"` 运行，不能访问父 DOM、Cookie 或本地存储；CSP 禁止 `fetch`、表单、子 frame 和外部资源，但不应把 CSP 当作 CPU/网络硬沙箱。需要触发游戏操作时，通过 `parent.postMessage({ type: "factory.plugin.command", command: "mymod:purge" }, "*")`，宿主会校验命令归属后转发。

## 7. 存档与联机

- 插件状态写入 `planetFactory.pluginData[pluginId]`，带 `schemaVersion` 和 `codeHash`。
- 修改 WASM 后 `codeHash` 变化，旧状态会被标记 orphaned，不自动加载；需要提供迁移或让玩家重新开始该插件状态。
- `simHash` 包含内容哈希，以及所有 simulation 插件的 id/version/apiVersion/side/能力/依赖/顺序/代码哈希；联机双方必须一致。
- UI-only 插件的 `uiHash` 不阻塞进入服务器；`uiHash` 包含面板声明、元素和 iframe HTML。
- 官方房间可用 `FACTORY_PLUGIN_ALLOWLIST` 限制插件 ID 或 `id@version#codeHash#contentHash~publisherKeyId`，并在内容装配阶段排除未授权插件内容；`FACTORY_PLUGIN_TRUST=required` 时无签名/未知密钥/哈希不匹配都会拒绝。
- `FACTORY_DISABLED_PLUGINS` 在 strict 内容策略下同时禁用代码与内容；只有 `FACTORY_PLUGIN_CONTENT_POLICY=compat` 才保留“只禁代码、旧存档内容继续存在”的阶段二行为。

## 7.1 旧存档迁移：strict 还是 compat

| 场景 | 策略 | 行为 |
| --- | --- | --- |
| 官方联机房间、插件已下架/禁用的存档 | `strict`（服务端默认） | 读档时移除禁用/失败/未授权插件命名空间的建筑、库存/流体/载荷/装备/矿脉、科技、已解锁配方、`recipeBonus`、`priority`、模板条目与 `pluginData` |
| 单机旧存档、只想先关插件代码 | `compat` | 不删除任何内容，插件代码不运行；可能出现“建筑还在但不生产”的旧行为 |
| 重新启用插件 | 任意 | 若内容仍在，strict 也不会删除当前已加载插件命名空间的内容 |

- 迁移是就地、幂等、只读判断；`PluginSupervisor.sanitizeFactoryState()` 返回移除统计。
- 浏览器单机默认 `compat` 以兼容旧存档；需要彻底清理时在设置中切到严格模式（当前版本尚未暴露 UI 开关，可用服务端或代码配置）。
- 服务端启动期离线补算、玩家重连补算、单机离线补算都走异步插件路径，不会跳过 Worker 插件。

## 7.2 Worker 与内存上限

- 生产入口默认每个插件一个 Worker；100 ms 操作硬超时直接 `terminate()`，插件进入 `error`。
- `plugin_tick`/`plugin_building_tick`/`plugin_recipe_complete`/命令/UI/读档均通过 Worker 消息；库存写入先 journal，主线程校验后才提交。
- WASM memory section 必须声明 max；Rust 构建加 `RUSTFLAGS=-C link-arg=--max-memory=16777216`，`pnpm plugin:build` 已内置。
- 同步宿主只保留给测试/纯数据路径；不要在生产入口依赖它处理不可信代码。

## 8. 迁移检查清单

- [ ] `manifest.json` 的 id/version/apiVersion/side/capabilities 完整。
- [ ] `pack.json` 与 manifest 同 id；内容 ID 全部命名空间化。
- [ ] 建筑 `behavior` 指向已注册行为；没有行为时复用 core 行为。
- [ ] WASM 目标为 `wasm32-unknown-unknown`，不链接 WASI，不请求白名单外 import。
- [ ] memory section 声明 max，且 max ≤ 16 MiB。
- [ ] 官方房间已配置公钥库、带哈希的 allowlist，并按需生成 `publisher/signature/codeHash/contentHash`。
- [ ] 已确认 `strict`/`compat` 内容策略，旧存档迁移结果符合预期。
- [ ] `plugin_register` 返回合法 JSON，ID 均以插件 id 开头。
- [ ] 库存/状态/事件能力与代码实际调用一致。
- [ ] 声明式面板字段只读快照；按钮只发命令。
- [ ] iframe 面板不访问父 DOM/网络，命令经 `postMessage`。
- [ ] 运行 `pnpm plugin:build`（如有 Rust 源）、`pnpm smoke:plugin`、`pnpm smoke:plugin-trust`、`pnpm smoke:plugin-content`；服务端另跑 `pnpm build:node-server && pnpm smoke:plugin-worker`。
- [ ] 在浏览器设置页确认插件已加载、`simHash` 一致，并实际生产/存档/读档一次。

## 9. 回滚

- 删除 `manifest.json`/`plugin.wasm` 后，目录退回纯内容包；`pack.json` 内容仍可用。
- 设置页可禁用插件；禁用后插件建筑不再显示、不再耗电，存档中的 `pluginData` 保留为 orphaned。
- 服务端可设 `FACTORY_DISABLED_PLUGINS=mymod` 强制禁用，或 `FACTORY_SAFE_MODE=1` 只加载纯数据插件。
- 阶段一内容包不需要迁移即可继续启动；阶段二 ABI 变更应提升 `apiVersion`，不要静默改变 v1 语义。
