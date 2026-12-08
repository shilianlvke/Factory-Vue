# 开发与测试

> 适用于当前 `v2.0.0` 代码库。部署到飞牛 fnOS 请直接看 [Docker 部署](../ops/OPS_DEPLOY_DOCKER.md)。

## 环境要求

| 工具 | 版本 | 用途 |
| --- | --- | --- |
| Node.js | 22+ | 前端构建、服务端、测试 |
| pnpm | 10+ | 依赖安装与脚本 |
| 现代浏览器 | Chrome / Edge / Firefox / Safari | 运行游戏 |
| Rust（可选） | stable + `wasm32-unknown-unknown` | 仅编译 WASM 插件时需要 |

## 克隆与安装

```bash
git clone https://github.com/shilianlvke/Factory-Vue.git
cd Factory-Vue
pnpm install
```

## 本地开发

```bash
pnpm dev
```

默认地址：`http://localhost:25121`。需要局域网访问时可追加 `-- --host 0.0.0.0`。

## 构建

```bash
pnpm build
```

`pnpm build` 依次执行：

1. `pnpm content:validate`：校验 `core` 与 `mods/` 下的内容包；
2. `vue-tsc -b`：TypeScript 类型检查；
3. `vite build`：构建前端静态资源到 `docs/`。

预览生产构建：

```bash
pnpm preview
```

## 本地运行联机服务端

```bash
# 构建前端与 Node 服务端（含插件 Worker）
pnpm build
pnpm build:node-server

# 启动服务端（默认读取 docs/ 与 data/）
pnpm start:server
```

默认端口 `25122`，可用环境变量覆盖：

```bash
PORT=8080 STATIC_DIR=docs DATA_DIR=data CONTENT_DIR=mods pnpm start:server
```

启动后：

- 游戏页面：`http://localhost:25122`
- 健康检查：`http://localhost:25122/health`
- 服务端信息：`http://localhost:25122/api/info`
- WebSocket：`ws://localhost:25122/ws`

开发期也可以直接运行：

```bash
pnpm dev:server
```

该命令会先构建服务端再启动，适合频繁修改 `server/` 的场景。

## 常用脚本

| 命令 | 说明 |
| --- | --- |
| `pnpm dev` | 启动 Vite 开发服务器（25121） |
| `pnpm build` | 内容校验 + 类型检查 + 构建前端到 `docs/` |
| `pnpm preview` | 预览生产构建 |
| `pnpm typecheck` | TypeScript 类型检查 |
| `pnpm check:i18n` | 校验中文语言包的 key |
| `pnpm content:validate` | 校验 `core` 与 `mods/` 下所有内容包 |
| `pnpm content:hash` | 输出当前内容哈希与包清单 |
| `pnpm content:pack` | 把 `mods/example` 打包为 `public/content-packs/example-pack.zip` |
| `pnpm plugin:build` | 编译示例 Rust 插件、复制 WASM 并打包 zip |
| `pnpm build:node-server` | 构建 Node 服务端与插件 Worker 到 `server-dist/` |
| `pnpm dev:server` | 构建并启动本地 Node 服务端 |
| `pnpm start:server` | 启动已构建的 Node 服务端 |
| `pnpm test` | 完整测试套件（见下节） |
| `pnpm test:factory` | 工厂相关的较小子集 |

## 测试与质量

```bash
pnpm typecheck
pnpm check:i18n
pnpm content:validate
pnpm test
```

`pnpm test` 覆盖：

- 无头游戏引擎与工厂生产；
- 持久化、响应式、周目、星图规模与确定性；
- 满级账号与战役流程；
- 内容包装配与非法包；
- 插件加载、信任、内容策略、Worker 对拍与压力；
- 服务端登录、可见性、命令、补丁、tick、存档与重连；
- 真实 WebSocket 客户端链路。

以下测试需要额外的构建产物，未包含在 `pnpm test` 中：

```bash
pnpm build:node-server && pnpm smoke:plugin-worker
```

可用单个冒烟脚本定位问题，例如：

```bash
pnpm smoke
pnpm smoke:server
pnpm smoke:plugin
pnpm smoke:plugin-trust
pnpm smoke:plugin-content
pnpm smoke:plugin-worker
```

完整列表见 `package.json` 的 `scripts`。

## 目录与产物

| 路径 | 说明 | 是否入库 |
| --- | --- | --- |
| `docs/` | 前端构建产物 | 否（`.gitignore`） |
| `server-dist/` | Node 服务端与插件 Worker 产物 | 否 |
| `data/` | 联机存档：`world.json` + `players/*.json` | 否 |
| `scripts/.smoke-out/` | 冒烟测试临时产物 | 否 |
| `plugins-src/*/target/` | Rust 编译缓存 | 否 |

## 调试提示

- 页面仍显示旧版本时，访问 `/reset-sw` 清理 Service Worker 缓存；
- 联机模式必须保证 WebSocket 路径 `/ws` 可访问，反向代理配置见 [联机架构](../ops/OPS_MULTIPLAYER.md)；
- 内容包或插件改动后，先跑 `pnpm content:validate` 与对应 smoke，再启动服务端；
- 插件设置页位于「设置 → 内容包」，可查看加载状态、`codeHash`、最近 tick 耗时与日志。

## 相关文档

- [项目架构](GUIDE_ARCHITECTURE.md)
- [内容包与插件](../modding/MOD_OVERVIEW.md)
- [插件 SDK](../modding/MOD_PLUGIN_SDK.md)
- [飞牛 fnOS Docker 部署](../ops/OPS_DEPLOY_DOCKER.md)
