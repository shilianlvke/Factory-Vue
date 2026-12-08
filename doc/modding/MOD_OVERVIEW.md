# 内容包与插件

> 当前基线：内容包（阶段一）+ 数据型 / WASM 插件（阶段三）。
> 完整规范见 [mods/README.md](../../mods/README.md)、[插件 SDK](MOD_PLUGIN_SDK.md) 与 [插件阶段三](MOD_PLUGIN_PHASE3.md)。

## 两层模组模型

| 层级 | 能做什么 | 不做什么 | 入口 |
| --- | --- | --- | --- |
| 内容包 | 新增材料、配方、建筑参数、科技、分类、图标、本地化 | 不执行第三方 JS / WASM / 原生代码 | `pack.json` |
| 插件包 | 在内容包之上注册 WASM 行为、全局系统、命令、声明式 UI 或 sandbox iframe | WASM 不能访问文件、网络、DOM；iframe 不能访问父页面 DOM；不能绕过宿主校验 | `manifest.json` + `plugin.wasm` |

只增加数据时保持内容包即可，不需要 WASM。新增机器行为、全局机制、命令或复杂 UI 时才升级为插件包。

## 目录结构

```text
mods/example-arc-furnace/
  manifest.json          # 插件契约：id/version/capabilities/entry/ui
  pack.json              # 内容包清单（声明 content/ 下的文件）
  content/
    categories.json
    items.json
    recipes.json
    buildings.json
  locales/zh-CN.json
  ui/panel.json          # 声明式 UI
  ui/iframe.html         # 可选：sandbox iframe UI
  assets/icons/*.svg
  plugin.wasm            # wasm32-unknown-unknown，无 WASI
```

内容 JSON 既可以放在包根目录，也可以放在 `content/` 等子目录；以 `pack.json` 的 `content` / `locales` 路径为准。

- 内容 ID 使用 `packId:localId`；包内引用自己的内容可写短 ID，加载时补命名空间。
- 插件不能占用 `core` 命名空间。
- 浏览器安装 zip 时，`manifest.json` 与 `pack.json` 必须在 zip 根目录或同一个一级子目录。

## 快速开始

```bash
# 内容包
pnpm content:validate   # 校验 core + mods/ 下所有包
pnpm content:hash       # 输出内容哈希与包清单
pnpm content:pack       # 打包 mods/example 为 public/content-packs/example-pack.zip
pnpm smoke:content      # 内容装配、zip 导入、非法包、旧存档清洗

# 插件（需要 Rust + wasm32-unknown-unknown）
rustup target add wasm32-unknown-unknown
pnpm plugin:build       # 编译示例、注入内存上限、复制 wasm、打包 zip
pnpm smoke:plugin
pnpm smoke:plugin-trust
pnpm smoke:plugin-content
pnpm smoke:plugin-server
pnpm build:node-server && pnpm smoke:plugin-worker
```

浏览器打开「设置 → 内容包」可查看加载状态、能力、`codeHash`、最近 tick 耗时与日志；内置示例为 `example-arc-furnace`。

## 安全与联机一致性

- 每个插件默认一个可终止 Worker；单次操作 100 ms 硬超时，超时直接 `terminate()`；
- WASM 必须声明线性内存 max，且不超过 16 MiB；不允许 `start` section、WASI、文件或网络；
- 能力默认拒绝：未声明的库存、状态、事件 API 在绑定层失效；
- 服务端支持 Ed25519 签名、`codeHash` / `contentHash` allowlist、公钥吊销与 `required` / `optional` / `off` 信任模式；
- `FACTORY_PLUGIN_CONTENT_POLICY=strict` 会在读档时清理禁用 / 失败 / 未授权插件的内容；`compat` 只禁用代码，保留旧存档内容；
- 联机握手比较 `contentHash`、`simHash` 与 `uiHash`；模拟插件不一致会拒绝进入，UI-only 插件不阻塞联机。

具体环境变量、签名流程与 ABI 见 [插件 SDK](MOD_PLUGIN_SDK.md) 第 7 节。

## 示例

- `mods/example`：纯数据内容包，新增冶炼分类、矿石 / 锭、熔炼配方与示例熔炉；
- `mods/example-arc-furnace`：阶段三插件示例，包含 WASM 行为、声明式面板、sandbox iframe，并用于插件信任与 allowlist 冒烟测试。

## 延伸阅读

- [内容包工作区说明](../../mods/README.md)
- [插件 SDK（阶段三）](MOD_PLUGIN_SDK.md)
- [插件迁移指南（阶段一 → 阶段三）](MOD_PLUGIN_MIGRATION.md)
- [插件阶段三实现记录](MOD_PLUGIN_PHASE3.md)
- [阶段一：内容包化改造计划](../history/HISTORY_CONTENT_PACK_PHASE1.md)（历史）
- [阶段二：模组插件化改造计划](../history/HISTORY_MOD_PLUGIN_PHASE2.md)（历史）
