# 内容包工作区

`mods/` 下的每个一级子目录是一个数据型内容包，服务端启动时按目录名扫描并加载；
浏览器可在「设置 → 内容包」中导入打包后的 `.zip` 或单文件 `.json`。

阶段一内容包不执行第三方 JavaScript、WASM 或原生代码，只能提供数据。
阶段二起，带 `manifest.json` 的目录是**插件包**：可以附带 `plugin.wasm`、声明式 UI，或 sandbox iframe HTML。

## 插件包（阶段二）

```text
mods/example-arc-furnace/
  manifest.json          # 插件契约：id/version/capabilities/entry/ui
  pack.json              # 阶段一内容包清单
  categories.json
  items.json
  recipes.json
  buildings.json
  locales/zh-CN.json
  ui/panel.json          # 声明式 UI schema
  ui/iframe.html         # 可选：sandbox iframe UI，不能访问父页面 DOM
  assets/icons/*.svg
  plugin.wasm            # wasm32-unknown-unknown，无 WASI
```

`manifest.json` 关键字段：

```json
{
  "id": "example-arc-furnace",
  "version": "1.0.0",
  "apiVersion": 1,
  "side": "simulation",
  "capabilities": ["sim:building", "sim:tick", "sim:command", "sim:inventory", "ui:panel", "storage"],
  "entry": "plugin.wasm",
  "ui": [
    { "id": "example-arc-furnace:arcPanel", "slot": "building.inspector", "entry": "ui/panel.json", "behavior": "example-arc-furnace:arcSmelter" },
    { "id": "example-arc-furnace:arcIframe", "slot": "building.inspector", "entry": "ui/iframe.html", "kind": "iframe", "title": "沙箱仪表", "behavior": "example-arc-furnace:arcSmelter" }
  ]
}
```

- 插件内容 ID、behavior/system/command/UI ID 必须使用 `manifest.id` 命名空间。
- 内容（物品/配方/建筑/分类）仍由 `pack.json` 声明；WASM 只注册行为/系统/命令/UI。
- 能力默认拒绝；未声明的 `host_inventory_*`、`storage`、`host_emit` 在宿主绑定层失效。
- `side: client` 只能注册 UI，不能注册 behavior/system/command。
- iframe UI 使用 `sandbox="allow-scripts"`（不含 `allow-same-origin`）并注入严格 CSP；命令只能通过 `parent.postMessage` 发回宿主校验。CSP 不是 CPU/网络硬沙箱，iframe 仍应视为不可信 UI。
- 资源边界：WASM ≤ 4 MiB、初始/运行内存 ≤ 16 MiB、单次调用 ≤ 4 ms、单次操作累计 ≤ 16 ms、每 tick ≤ 4096 次调用、状态 ≤ 64 KiB/128 key、库存写入 ≤ 1,000,000/tick；不允许 `start` section。
- 库存写入只接受当前内容包已有物品，失败阶段会回滚，避免插件半写入经济状态。
- 浏览器包需要把 `manifest.json`、`plugin.wasm`、`ui/`、`pack.json` 和内容 JSON 一起打成 zip；内置包放在 `public/plugins/`。

构建与验证：

```bash
pnpm plugin:build          # cargo 编译示例并复制 wasm、打包 public/plugins/example-arc-furnace.zip
pnpm smoke:plugin          # Node 宿主：注册/生产/副产物/命令/UI/存档/simHash/坏插件
pnpm smoke:plugin-server   # 服务端握手：/api/info、simHash 拒绝、welcome 清单
```

ABI 与 SDK 细节见 `doc/PLUGIN_SDK.md`，阶段一→阶段二迁移见 `doc/PLUGIN_MIGRATION.md`，阶段二范围与限制见 `doc/MOD_PLUGIN_PHASE2.md`。

## 目录格式

```text
mods/example/
  pack.json
  categories.json
  items.json
  recipes.json
  buildings.json
  techs.json
  locales/
    zh-CN.json
  assets/
    icons/
```

`pack.json`：

```json
{
  "id": "example",
  "name": "Example Pack",
  "version": "1.0.0",
  "schemaVersion": 1,
  "gameVersion": ">=2.0.0",
  "dependencies": ["core"],
  "loadAfter": ["core"],
  "content": ["categories.json", "items.json", "recipes.json", "buildings.json", "techs.json"],
  "locales": ["locales/zh-CN.json"],
  "assets": ["assets/icons"]
}
```

- `id` 不能是 `core`；建议使用作者命名空间，如 `author.pack`。
- 新内容 ID 使用 `packId:localId`；模组内引用自己的内容可写短 ID，加载时会补命名空间。
- `dependencies` 中的包必须已安装/启用；`loadAfter` 只影响装配顺序。
- 新增建筑只能复用已注册的 `behavior`：`core:crafter`、`core:miner`、`core:extractor`、
  `core:power`、`core:lab`、`core:logistics`、`core:defense`、`core:silo`、`core:vent`。
- 图标放在 `assets/icons/`，`icon` 写相对该目录的路径；缺失时回退占位图。

## 常用命令

```bash
pnpm content:validate   # 校验 core + mods/ 下所有包
pnpm content:hash       # 输出当前内容哈希与包清单
pnpm content:pack       # 把 mods/example 打包为 public/content-packs/example-pack.zip
pnpm smoke:content      # 内容装配、zip 导入、补丁、非法包、示例生产、旧存档清洗
```

服务端可用 `CONTENT_DIR=/path/to/mods` 指定内容目录；默认读取项目根目录的 `mods/`。
内容包加载失败会拒绝启动，不会带着半套内容进入游戏。

## 示例包

`mods/example` 新增：

- 分类 `example:smelt`
- 物品 `example:ore`、`example:ingot`
- 配方 `example:smeltOre`（2 矿 → 1 锭，2 秒）
- 建筑 `example:furnace`（复用 `core:crafter`，成本 10 铁板）

浏览器导入 `public/content-packs/example-pack.zip` 后刷新页面，即可在配方图鉴中看到示例分类，
并可在示例熔炉中实际生产。
