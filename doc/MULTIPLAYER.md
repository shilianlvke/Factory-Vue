# 联机架构

> 适用于当前 `v2.0.0` 代码库。本文描述服务端权威世界的运行方式、协议与持久化；单机与联机的分层见 [项目架构](ARCHITECTURE.md)。

## 1. 总体模型

联机模式由 **Node.js 单进程服务端** 同时提供：

- 前端静态资源（`docs/`）；
- WebSocket 游戏协议（`/ws`）；
- 运维接口（`/health`、`/api/info`）；
- 世界 tick 与自动存档。

服务端是唯一权威状态源。客户端只负责：

1. 通过 `hello` 完成登录与内容 / 插件握手；
2. 通过 `cmd` 提交命令；
3. 应用 `welcome` 全量快照与后续增量 `patch`；
4. 渲染 UI，不直接修改世界。

```text
客户端 UI ──dispatchCommand──▶ OnlineClient ──cmd──▶ Room
   ▲                                                  │
   └──── welcome / patch / ack / reject ◀─────────────┘
```

## 2. 进程结构

```text
server/
  main.ts              CLI 入口：读取环境变量、启动、优雅退出
  app.ts               HTTP + WebSocket + tick 定时器 + 自动存档
  room.ts              Room：玩家、会话、命令队列、tick、补丁广播
  state.ts             ServerState 定义、创建、序列化
  persist.ts           原子写入 world.json 与 players/*.json
  http.ts              静态资源、SPA 回退、目录穿越防护、/reset-sw
  auth.ts              scrypt 密码哈希与重连令牌
  contentNode.ts       服务端内容包装配
  pluginNode.ts        插件包读取
  pluginPolicy.ts      信任 / allowlist / 内容策略解析
  pluginSandboxNode.ts Node Worker 沙箱
  pluginWorker.ts      插件 Worker 入口
```

## 3. tick 模型

服务端默认每 `1000 ms` 执行一次 `Room.tickOnce()`：

1. 检查插件 `simHash` 是否变化，变化则断开旧客户端重新握手；
2. 结算排队中的命令；
3. 按周目分组，对每个在线玩家执行工厂阶段（`tickPlayerPhase`）；
4. 每 60 秒撮合一次全局异步市场；
5. 推进星门等世界级状态（`tickGatePhase`）；
6. 执行玩家收尾与报告裁剪；
7. 广播增量补丁，并按 `AUTOSAVE_MS` 自动存档。

命令只在 tick 之外结算，避免在某个 tick 中途改变当前玩家。

### 离线与重连

- 玩家断线后，服务端继续 tick 30 秒作为宽限；
- 超过宽限后冻结该玩家，不再消耗 CPU；
- 重连时按最多 180 秒补算冻结期间的工厂产出；
- 服务端停机后重启，最多补算 3 分钟，超过宽限不再追平。

## 4. 账号与会话

- 账号首次登录使用昵称 + 密码注册；密码使用 Node 内置 `scrypt`，每个账号独立随机盐；
- 登录成功后服务端下发 `token`，客户端可用令牌重连；
- 换设备登录需要昵称 + 密码；
- 玩家档案中的 `online` / `lastSeenAt` 由服务端会话实时维护，并通过补丁同步给其他玩家。

## 5. 协议

协议版本：`PROTOCOL_VERSION = 6`。客户端与服务端版本不一致时直接断开。

### 5.1 客户端 → 服务端

| 消息 | 说明 |
| --- | --- |
| `hello` | 协议版本、昵称、密码或令牌、语言、`contentHash`、`simHash`、`uiHash` 与插件清单 |
| `cmd` | `{ seq, command }`，服务端调用 `applyCommand` 二次校验 |
| `ping` | 心跳 |
| `pause` | 进入主菜单时暂停接收补丁 |
| `resume` | 恢复接收补丁，服务端先回一份全量快照 |
| `focus` | 声明当前打开的建筑，服务端只为该建筑下发槽位 progress |

### 5.2 服务端 → 客户端

| 消息 | 说明 |
| --- | --- |
| `welcome` | `playerId`、`token`、全量 `snapshot`、内容与插件握手信息 |
| `snapshot` | 从主菜单恢复时的全量快照（不重新认证、不换令牌） |
| `patch` | 增量：自身字段、工厂路径增量、报告、可见星球、玩家档案、事件 |
| `ack` / `reject` | 命令结果；`reject` 带可本地化的原因 |
| `pong` | 心跳响应 |
| `scan` | 传感器类命令的异步结果 |
| `error` | 通用错误 |

### 5.3 握手校验

`hello` 阶段依次校验：

1. `protocolVersion`；
2. `contentHash` 与服务端内容包清单；不一致时提示客户端缺少 / 多出的包；
3. `simHash` 与模拟插件清单；不一致时提示缺少 / 多出插件或版本、代码哈希不一致。

`uiHash` 仅用于 UI-only 插件，不阻塞进入服务器。运行期插件失败导致 `simHash` 变化时，服务端会断开旧客户端，让它们重新握手。

## 6. 可见性

| 模式 | 行为 |
| --- | --- |
| `public`（默认） | 自己的玩家数据全量；其他玩家的星球只下发公开字段 |
| `full` | 下发其它星球的完整数据，仅用于调试或过渡 |

`public` 模式下，其他玩家的星球只包含 `id / name / ownerId / position / isMoon / temperature / oreDeposits` 等公开信息，资源、建筑、队列、工厂细节一律不下发。补丁通过「上次发送的 JSON」做差异，避免每秒产生全宇宙增量。

## 7. 持久化

```text
data/
  world.json             全局：账号、市场、星门、残骸、内容哈希
  players/<id>.json      每个玩家一份：工厂、聊天等
```

- 每 30 秒（`AUTOSAVE_MS`）自动落盘，退出时再存一次；
- 只重写脏玩家分片，减少 IO；
- 写入使用临时文件 + `rename`，避免写一半断电损坏；
- 读取时合并全局文件与玩家分片，并兼容旧版内嵌玩家格式；
- 内容哈希不一致时按当前内容包继续，并在控制台告警。

## 8. 全局市场、聊天与排行榜

- **全局异步市场**：所有玩家共享同一订单簿，每 60 秒撮合一次，材料与星币双向结算；
- **聊天**：服务端保存最近 100 条聊天记录，随玩家分片持久化；
- **排行榜**：按周目分组，展示产能、发射、最高波次与前哨数量；
- **星门**：服务端推进控制点、封锁与过路费结算。

## 9. 运行配置

启动方式与环境变量见 [开发与测试](DEVELOPMENT.md)；Docker 部署见 [飞牛 fnOS Docker 部署](DEPLOY_DOCKER.md)。

服务端常用变量：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | `25122` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `STATIC_DIR` | `docs` | 前端构建产物 |
| `DATA_DIR` | `data` | 存档目录 |
| `CONTENT_DIR` | `mods` | 内容包目录 |
| `GAME_SPEED` | `1` | 游戏倍速 |
| `VISIBILITY` | `public` | `public` / `full` |
| `LOCALE` | `zh-CN` | 默认语言 |
| `COMMAND_RATE_LIMIT` | `30` | 每秒每人命令上限 |
| `TICK_MS` | `1000` | tick 间隔 |
| `AUTOSAVE_MS` | `30000` | 自动存档间隔 |
| `FACTORY_PLUGIN_TRUST` | 有 allowlist 时 `required`，否则 `optional` | 插件信任模式 |
| `FACTORY_PLUGIN_ALLOWLIST` | 空 | 插件 allowlist，可带版本 / 哈希 / 发布者 |
| `FACTORY_PLUGIN_CONTENT_POLICY` | `strict` | `strict` / `compat` 内容策略 |
| `FACTORY_SAFE_MODE` | 空 | `1` 时只加载纯数据插件 |

> `docker-compose.yml` 中仍保留 `NPC_COUNT`、`NEWBIE_PROTECTION_HOURS`、`MAX_ACCOUNT` 等旧变量；当前服务端已不使用它们。

## 10. 反向代理

服务端自带静态资源；如果前面有 nginx，必须转发 WebSocket：

```nginx
location / {
    proxy_pass http://127.0.0.1:25122;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 3600s;
}
```

Lucky、SakuraFrp 等穿透工具同样需要开启 WebSocket，并保留 `/ws` 路径，不要改写。

## 11. 验证

```bash
pnpm smoke:server
pnpm smoke:plugin-server
pnpm build:node-server && pnpm smoke:plugin-worker
```

`smoke:server` 使用真实 WebSocket 客户端覆盖：健康检查、协议版本拒绝、双人登录、母星坐标不冲突、公开视图不泄露资源、命令接受 / 拒绝、增量补丁、令牌重连、存档重启恢复与在线人数。

## 12. 已知边界

- 单进程运行，没有多节点分片或房间集群；
- 当前只维护 Web 端 + 飞牛 fnOS Docker 部署；Android、Electron、Go 服务端等旧形态已移除；
- 旧舰队、PvP、军官、战斗模拟器与 NPC 外交不在联机玩法内；
- 公网部署请自行完成 HTTPS/WSS、访问控制、备份与安全加固。
