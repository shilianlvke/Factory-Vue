# 工厂插件 SDK（阶段三）

> 适用：`apiVersion = 1`
> 运行时：浏览器 / Node 默认使用可终止 Worker 隔离；测试与纯数据路径保留同步宿主
> 插件目标：`wasm32-unknown-unknown`，不链接 WASI
> 示例：`plugins-src/example-arc-furnace`、`mods/example-arc-furnace`

## 1. 快速开始

前置：Rust stable、`wasm32-unknown-unknown` target、Node 20+、pnpm。

```bash
rustup target add wasm32-unknown-unknown
pnpm plugin:build
pnpm smoke:plugin
pnpm smoke:plugin-server
```

`pnpm plugin:build` 会：

1. 用 `cargo build --release --target wasm32-unknown-unknown` 编译 `plugins-src/example-arc-furnace`，并注入 `RUSTFLAGS=-C link-arg=--max-memory=16777216`；
2. 复制 `.wasm` 到 `mods/example-arc-furnace/plugin.wasm`；
3. 打包 `public/plugins/example-arc-furnace.zip`。

**WASM 必须声明线性内存 max 上限**，且 max 不超过 16 MiB；没有 max 的模块会在加载阶段被直接拒绝。Rust 标准 target 默认不写 max，构建时必须显式加链接参数（`plugin:build` 已内置）。

浏览器打开「设置 → 内容包」，确认示例插件为「已加载」；进入工厂，在建筑库的「电弧冶炼」分类建造电弧熔炉。

## 2. 插件包结构

```text
my-plugin/
  manifest.json          # 必需：插件身份、能力、入口、UI 声明
  pack.json              # 可选：阶段一内容包清单
  categories.json
  items.json
  recipes.json
  buildings.json
  techs.json
  locales/zh-CN.json
  ui/panel.json          # 声明式 UI
  ui/panel.html          # 可选：sandbox iframe UI
  assets/icons/*.svg
  plugin.wasm            # 可选：没有 entry 的纯数据插件不需要
```

- 目录名不必等于插件 id，但建议一致。
- 内容 ID 必须写成 `my-plugin:localId`；模组内部引用自己的内容可以写短 ID，由内容运行时补命名空间。
- 插件包不能占用 `core` 命名空间。
- 浏览器安装 zip 时，`manifest.json`、`pack.json` 必须在 zip 根目录或同一个一级子目录。

## 3. manifest.json

```json
{
  "id": "my-plugin",
  "name": "My Plugin",
  "version": "1.0.0",
  "apiVersion": 1,
  "gameVersion": ">=2.0.0",
  "side": "simulation",
  "dependencies": [{ "id": "core", "version": ">=2.0.0" }],
  "loadAfter": ["core"],
  "capabilities": ["sim:building", "sim:tick", "sim:command", "sim:inventory", "ui:panel", "storage"],
  "entry": "plugin.wasm",
  "publisher": { "id": "my-publisher", "keyId": "release-2026" },
  "signature": { "algorithm": "ed25519", "keyId": "release-2026", "value": "<base64url>" },
  "codeHash": "<64 位十六进制 SHA-256>",
  "contentHash": "fedcba9876543210",
  "content": ["categories.json", "items.json", "recipes.json", "buildings.json"],
  "ui": [
    {
      "id": "my-plugin:mainPanel",
      "slot": "building.inspector",
      "entry": "ui/panel.json",
      "titleKey": "ui.my-plugin.mainPanel",
      "behavior": "my-plugin:myBehavior"
    }
  ]
}
```

| 字段 | 必需 | 说明 |
| --- | --- | --- |
| `id` | 是 | 小写命名空间，建议 `作者.包` 或 `包名`；不能是 `core` |
| `name` | 是 | 展示名 |
| `version` | 是 | 语义化版本 |
| `apiVersion` | 是 | 当前只接受 `1` |
| `gameVersion` | 否 | 语义化版本范围；缺省不限制 |
| `side` | 是 | `simulation` / `client` / `both`；`client` 只能注册 UI |
| `dependencies` | 否 | 依赖插件 id + 可选版本范围 |
| `loadAfter` | 否 | 仅影响加载顺序，不声明依赖 |
| `capabilities` | 否 | 能力白名单；默认拒绝 |
| `entry` | 否 | WASM 入口；纯数据插件省略 |
| `content` | 否 | 内容文件清单；实际以同目录 `pack.json` 为准 |
| `publisher` | 否 | `{ id, keyId, publicKey? }`；`publicKey` 只用于交叉核对信任库，不参与签名 |
| `signature` | 否 | `{ algorithm: "ed25519", keyId, value }`，`value` 为 base64url |
| `codeHash` | 否 | 声明 WASM 哈希；SHA-256（64 位十六进制），必须与包内实际字节一致；迁移期仍接受旧 16 位哈希 |
| `contentHash` | 否 | 声明内容哈希；SHA-256，必须与 `pack.json` 装配后的稳定 JSON 一致；迁移期仍接受旧 16 位哈希 |
| `ui` | 否 | 声明式 JSON 或 sandbox iframe HTML；`entry` 必须是包内文件 |

## 4. 能力

| 能力 | 允许 |
| --- | --- |
| `content:write` | 预留；当前内容由 `pack.json` 声明，WASM 不动态注册内容 |
| `sim:building` | 注册 behavior，接收建筑 tick |
| `sim:tick` | 注册 system，接收全局 tick |
| `sim:command` | 注册并执行命令 |
| `sim:event` | 使用 `host_emit` |
| `sim:inventory` | 使用 `host_inventory_get/add/remove` |
| `sim:fluid` | 预留，当前无 host import |
| `sim:power` | 预留，当前无 host import |
| `ui:panel` | 注册声明式 UI |
| `storage` | 使用 `host_state_get/set` 和插件持久化状态 |

未声明的能力在绑定层直接失效：库存 API 返回 0/false，状态 API 拒绝，事件丢弃。`plugin_register` 中注册对应扩展点会被注册表拒绝。

## 5. ABI v1

### 5.1 必需/可选导出

| 导出 | 签名 | 必需 | 说明 |
| --- | --- | --- | --- |
| `plugin_api_version` | `() -> i32` | 建议 | 返回 1；存在时宿主校验 |
| `plugin_input_ptr` | `() -> *mut u8` | 是 | 输入缓冲区指针 |
| `plugin_input_cap` | `() -> usize` | 是 | 输入缓冲区容量 |
| `plugin_output_ptr` | `() -> *mut u8` | 是 | 输出缓冲区指针 |
| `plugin_output_cap` | `() -> usize` | 是 | 输出缓冲区容量 |
| `plugin_register` | `() -> i32` | 有 `entry` 时是 | 返回注册 JSON 的字节数 |
| `plugin_init` | `(seed: u32) -> void` | 否 | 加载后初始化；seed 由插件 id + 内容哈希派生 |
| `plugin_tick` | `(tick: u32, dt_ms: u32) -> i32` | 否 | 全局 system |
| `plugin_building_tick` | `(id_len: usize, dt_ms: u32, power_permille: u32) -> f64` | 有 behavior 时是 | 返回速度倍率 0–4 |
| `plugin_recipe_complete` | `(id_len: usize, slot: u32) -> i32` | 否 | 配方完成 |
| `plugin_command` | `(command_len: usize) -> i32` | 有 command 时是 | 返回负数表示失败 |
| `plugin_ui_snapshot` | `(id_len: usize) -> i32` | 有 UI 时是 | 返回快照 JSON 字节数 |
| `plugin_state_ptr` | `() -> *mut u8` | 有存档时是 | 固定状态区指针 |
| `plugin_state_len` | `() -> usize` | 有存档时是 | 状态区长度，≤ 64 KiB |
| `plugin_load` | `(len: usize) -> i32` | 有存档时是 | 从输入缓冲区恢复状态 |

`memory` 必须导出，并且 memory section 必须同时声明初始页数和 max 页数；max 超过 16 MiB 或没有 max 都会在实例化前被拒绝。宿主每次调用后检查内存 ≤ 16 MiB。

### 5.2 输入/输出约定

- 宿主把参数写入 `plugin_input_ptr` 指向的缓冲区，再以长度参数调用导出。
- `plugin_building_tick` 的输入是建筑实例 id 的 UTF-8 字节；`power_permille` 是 0–1000 的供电比例。
- `plugin_recipe_complete` 的输入是 `建筑id|槽位|配方id`，`id_part()` 取第一个 `|` 前的内容。
- `plugin_command` 的输入是 `commandId` 或 `commandId:buildingId`。
- `plugin_ui_snapshot` 的输入是建筑实例 id。
- 插件把 JSON/二进制写入 `plugin_output_ptr`，返回实际字节数；宿主最多读取 256 KiB。
- 插件不得假设输入缓冲区在调用间保持内容；每次调用都可能被覆盖。
- 示例使用 4096 字节输入、8192 字节输出；宿主只要求容量足够。
- 单次导出调用目标 ≤ 4 ms；一个 tick/命令/UI/存档阶段累计目标 ≤ 16 ms。Worker 模式另有 **100 ms 操作硬超时**：超时立即 `terminate()` Worker，插件进入 `error`，不会阻塞主线程；`load` 使用 5000 ms 超时。
- 宿主在实例化前解析 memory 段：必须存在 max，初始内存和声明最大内存均 ≤ 16 MiB，否则直接拒绝，不会先分配 4 GiB；`start` section 被禁止，初始化统一走 `plugin_init`。
- Worker 内同样保留逐调用预算；硬超时是最后防线，不是常规调度手段。同步宿主仅用于测试/无 Worker 环境，不能硬中断无限循环。

### 5.3 Host imports

模块名固定 `env`，只允许以下函数：

```c
void host_log(const uint8_t* ptr, size_t len);
int  host_state_get(const uint8_t* key, size_t key_len, uint8_t* out, size_t out_cap);
void host_state_set(const uint8_t* key, size_t key_len, const uint8_t* value, size_t value_len);
double host_inventory_get(const uint8_t* item, size_t item_len);
void host_inventory_add(const uint8_t* item, size_t item_len, double amount);
int  host_inventory_remove(const uint8_t* item, size_t item_len, double amount);
uint32_t host_rng_u32(void);
void host_emit(const uint8_t* event, size_t event_len);
```

- `host_state_get` 返回写入字节数；`-1` 表示键不存在，`-2` 表示输出容量不足。
- `host_inventory_add` 的 `amount` 必须 > 0；单次最多 1,000,000，单插件每 tick 累计最多 1,000,000；只接受当前 `ContentIndex` 中存在的物品，未知物品会被忽略。
- 库存写入记录在事务日志中：同一阶段失败会恢复写入前的库存与产物，不会留下半写入。
- `host_inventory_remove` 返回 1 成功、0 失败。
- `host_rng_u32` 由 `插件 id + tick + 调用序号` 确定性派生；不要使用墙钟或未播种随机。
- 每个 tick 日志最多 32 条，每条截断到 200 字符。
- 插件请求任何未列出的 import 会在实例化前失败。

### 5.4 注册 JSON

```json
{
  "behaviors": ["my-plugin:myBehavior"],
  "systems": ["my-plugin:mySystem"],
  "commands": ["my-plugin:myCommand"],
  "ui": ["my-plugin:mainPanel"]
}
```

- 每个数组 ≤ 128 项，id ≤ 256 字符。
- 所有 id 必须以 `manifest.id + ":"` 开头。
- `ui` 中的 id 必须已在 `manifest.ui` 声明。
- 注册失败会让整个插件进入 `error`，不影响 core。

### 5.5 状态与存档

- 插件把需要持久化的定长状态放在 `plugin_state_ptr/len` 暴露的区域内。
- 宿主在存档时复制该区域，连同 `host_state_set` 写入的键值一起存入 `pluginData[pluginId]`。
- 读档时先恢复到输入缓冲区，再调用 `plugin_load(len)`；插件应自行校验长度/版本。
- 状态区 ≤ 64 KiB；键 ≤ 128 字符，值 ≤ 2048 字符；总 key 数 ≤ 128，总字节 ≤ 64 KiB。
- 插件代码哈希变化或 `schemaVersion` 不是 1 时，旧状态被标记为 `orphaned`，不会强行恢复。
- 存档捕获失败会删除本次 envelope、回滚本阶段库存写入并禁用插件，避免留下半写入状态。
- 卸载插件后 `pluginData` 仍保留，重装同 id/同代码哈希可恢复；UI 会显示 orphaned。

## 6. 声明式 UI

`ui/panel.json`：

```json
{
  "id": "my-plugin:mainPanel",
  "slot": "building.inspector",
  "title": "My Machine",
  "description": "状态来自插件快照",
  "behavior": "my-plugin:myBehavior",
  "elements": [
    { "type": "status", "label": "状态", "value": "status" },
    { "type": "progress", "label": "温度", "value": "temperature", "max": 1.5 },
    { "type": "kv", "items": [{ "label": "产量", "value": "rate" }] },
    { "type": "divider" },
    { "type": "button", "label": "执行", "command": "my-plugin:doThing", "variant": "danger" }
  ]
}
```

可用元素：

| `type` | 字段 |
| --- | --- |
| `text` | `text`、`tone`: `muted/default/danger` |
| `status` | `label`、`value`、`tone`: `ok/warn/danger/muted` |
| `progress` | `label`、`value`、`max`、`unit` |
| `kv` | `items[]`: `label`、`value`、`tone` |
| `button` | `label`、`command`、`args?`、`variant`: `default/outline/danger` |
| `divider` | 无 |

- `value` 是快照 JSON 的顶层键；数字显示两位小数，字符串原样显示。
- `PluginInspectorPanel` 按 `store.revision` 和面板 id 通过 `watch` 批量请求 `uiSnapshotAsync`；Worker 返回过期时用 token 丢弃，不阻塞渲染。
- 按钮调用 `store.pluginCommandAsync(pluginId, command, { ...args, buildingId })`；宿主会校验命令归属，Worker 超时会终止该插件的 Worker。
- 当前只实现 `building.inspector` 的实际渲染；`factory.sidebar`、`tool.panel`、`overlay`、`settings.section` 已在 schema 中预留，尚未接入页面。
- 声明式面板不执行插件 HTML/JS，也不允许网络请求。

### 6.1 sandbox iframe 面板

需要图表、画布或复杂交互时，可提供包内 HTML，并在 manifest 声明 `kind: "iframe"`：

```json
{
  "id": "my-plugin:mainIframe",
  "slot": "building.inspector",
  "entry": "ui/panel.html",
  "kind": "iframe",
  "title": "My Dashboard",
  "behavior": "my-plugin:myBehavior"
}
```

- 宿主以 `sandbox="allow-scripts"` 渲染 `srcdoc`，不授予 `allow-same-origin`；iframe 不能读取父 DOM、Cookie、localStorage。
- 宿主注入 CSP：`default-src 'none'`，只允许内联脚本/样式和 `data:`/`blob:` 图片；`connect-src 'none'`，网络、字体、媒体、表单和子 frame 均被禁止。CSP 不能替代 CPU/网络硬沙箱，iframe 内死循环或自我导航仍需按不可信 UI 对待。
- 命令通过 `parent.postMessage({ type: 'factory.plugin.command', panelId, command, args }, '*')` 发送；宿主校验 `panelId` 属于当前面板、命令以插件 id 开头，再交给 `store.pluginCommand`。
- iframe HTML 上限 256 KiB；不加载外部资源。示例见 `mods/example-arc-furnace/ui/iframe.html`。

## 7. 联机与安全

- 服务端和客户端各自加载同一插件；握手比较 `simHash`、`uiHash` 和插件清单。
- `simHash` 覆盖内容哈希，以及成功加载、`side != client` 的 WASM 插件的 id/version/apiVersion/side/能力/依赖/`loadAfter`/codeHash；运行期插件失败会刷新哈希，服务端会断开旧客户端重新握手。
- UI-only 插件只进入 `uiHash`（包含面板声明、元素、iframe HTML），不阻塞联机。
- 服务端环境变量：
  - `FACTORY_PLUGIN_TRUST=required|optional|off`：有 allowlist 时默认 `required`，否则 `optional`；`required` 对签名/密钥/哈希 fail closed。
  - `FACTORY_PLUGIN_ALLOWLIST=a,b`：简单 id，或 `id@version#codeHash#contentHash~publisherKeyId`；也可写 JSON 数组。非空时只加载列表内插件，并在内容装配阶段排除未列出插件的内容。
  - `FACTORY_PLUGIN_TRUST_KEYS={"keyId":"base64url-ed25519-public-key"}`：受信任公钥库。
  - `FACTORY_ALLOW_UNSIGNED=1` / `FACTORY_PLUGIN_ALLOW_UNSIGNED=1`：仅 `optional` 模式生效，显式允许无签名；`required` 忽略。
  - `FACTORY_PLUGIN_REVOKED_KEYS`、`FACTORY_PLUGIN_REVOKED_PUBLISHERS`：逗号分隔的吊销列表。
  - `FACTORY_PLUGIN_CONTENT_POLICY=strict|compat`：服务端默认 `strict`；strict 下禁用/失败/未授权插件的建筑、库存、配方、科技与 `pluginData` 会从读档中清理；`compat` 只禁用代码、保留旧内容。
  - `FACTORY_DISABLED_PLUGINS=a,b`：兼容别名；strict 下同时排除代码与内容，compat 下只禁用代码。
  - `FACTORY_SAFE_MODE=1`：只加载纯数据插件，禁用所有 WASM。
- 签名覆盖 `id/version/apiVersion/codeHash/contentHash/capabilities/dependencies/publisherId/publisherKeyId`；manifest 里的 `publisher.publicKey` 必须与信任库一致（如填写）。allowlist 再按版本/代码/内容/发布者锁定具体构建。
- 纯数据插件同样经过签名/allowlist 校验，不能以“没有 entry”绕过 required 模式。
- ZIP 包限制：≤ 512 个文件、解压后 ≤ 32 MiB、WASM ≤ 4 MiB、UI ≤ 256 KiB，拒绝绝对路径和 `..`。

### 7.1 签名与哈希 allowlist

签名流程（Node 22+，`crypto.subtle` 支持 Ed25519）：

1. 用发布密钥对生成 `keyId` 和 base64url 公钥，写入服务端 `FACTORY_PLUGIN_TRUST_KEYS`；
2. 计算 `codeHash = hashBytes(wasm)`、`contentHash = hashText(stableJson(pkg.content))`；两者均为 SHA-256（`src/core/sha256.ts`，浏览器/Node 结果一致）；
3. 对 `pluginSignaturePayload()` 返回的稳定 JSON 签名；
4. 把 `publisher`、`signature`、`codeHash`、`contentHash` 写回 manifest；
5. 把同一组哈希写进 `FACTORY_PLUGIN_ALLOWLIST=id@version#codeHash#contentHash~keyId`。

`scripts/plugin-trust-smoke.ts` 里有完整的动态生成/签名/验证示例。签名私钥不要提交到仓库；服务端只保存公钥。

## 8. 调试

1. 设置 → 内容包：查看插件状态、能力、codeHash、最近 tick 耗时、调用次数、最近日志。
2. 插件失败时状态为「错误」，`disabledReason` 显示原因；core 与其他插件继续运行。
3. 浏览器内置示例来自 `${BASE_URL}plugins/example-arc-furnace.zip`；外部包从设置页导入。
4. 本地开发：`pnpm dev --host 127.0.0.1`，默认端口以终端输出为准。
5. 服务端调试：`pnpm build:node-server && node server-dist/main.js`（端口见 `server/main.ts`）。

## 9. 已知限制

- 浏览器与 Node 默认使用 Worker 隔离；Worker 内仍是同步 WASM，靠 100 ms 操作硬超时 `terminate()` 兜底。Node 侧是 `worker_threads`，不是独立子进程；没有 Wasmtime fuel/epoch 级抢占。
- 同步宿主（测试、无 Worker 环境、纯数据路径）无法硬中断无限循环，只能在导出返回后按预算禁用；生产入口不应回退到同步宿主。
- 没有 WASI、文件、网络、DOM。
- 没有 `host_register_item/recipe/building`；内容必须走 `pack.json`。
- iframe 只用 sandbox + CSP 隔离，不提供父页面数据桥；CSP 不是 CPU/网络硬沙箱，iframe 内死循环仍需按不可信 UI 对待。
- 没有插件市场、自动更新和在线密钥分发；信任库由部署方配置。
- `sim:fluid`、`sim:power` 是预留能力，尚无 host API。

## 10. 版本策略

- `apiVersion` 不兼容时拒绝加载。
- `plugin_api_version` 存在时与宿主 `PLUGIN_API_VERSION` 比较。
- ABI v1 内只做向后兼容扩展；新增导出/import 必须同时升级文档和 smoke 测试。
- 插件代码哈希变化会使旧存档状态进入 orphaned，不会静默迁移。
