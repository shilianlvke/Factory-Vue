# 飞牛 fnOS Docker 部署

项目使用「Vue 静态前端 + Node.js WebSocket 服务端」一体化镜像：**25122**（游戏）对外暴露，**25123**（后台管理）默认只绑定宿主机回环。容器以非 root 用户 `node` 运行，运行阶段不包含 pnpm 与 node_modules（`ws` 已打包进 `server-dist`）。

当前仓库只维护飞牛 fnOS 的 Docker 部署方式，不再提供 Electron、Android、Go 服务端、旧版 Pages 静态站点、静态 nginx 镜像等部署文件。

## 文件说明

| 文件 | 用途 |
|---|---|
| `Dockerfile` | 多阶段构建前端 + Node 服务端；运行阶段只保留构建产物，以 `node` 用户运行 |
| `docker-compose.yml` | 飞牛默认运行配置，只使用本地 `noskyman:latest` 镜像 |
| `deploy-fnos.sh` | 飞牛源码目录一键构建、启动、更新、查看日志 |
| `docker-build.ps1` | Windows 电脑构建镜像并导出 `noskyman.tar` |
| `.dockerignore` | 构建上下文排除项 |

`docker-compose.yml` 现在只包含 `image:`，不会再联网拉取 Docker Hub 的同名镜像。

## 方式一：飞牛上从源码一键部署（推荐）

前置条件：

- 飞牛「应用中心」已安装 Docker；
- 已安装 `git`；
- 能拉取 `node:22-alpine`，或在 Docker 设置里配置了镜像加速。

```bash
cd /vol1/docker
git clone <仓库地址> factorio
cd factorio

chmod +x deploy-fnos.sh
./deploy-fnos.sh
```

脚本会构建 `noskyman:latest`，然后执行 `docker compose up -d`。

镜像默认不内置示例插件：前端构建时设置 `VITE_DISABLE_BUILTIN_PLUGIN=1`，服务端 `mods/` 为空，客户端与服务端都只加载 core 内容，避免内容哈希不一致。需要模组时：

1. 对插件 manifest 签名，并把公钥写入 `FACTORY_PLUGIN_TRUST_KEYS`；
2. 把哈希写入 `FACTORY_PLUGIN_ALLOWLIST`；
3. 把插件目录挂载到 `/app/mods`（compose 中取消 `./mods:/app/mods` 注释）；
4. 保持 `FACTORY_PLUGIN_TRUST=required`。

`docker-compose.yml` 默认 `FACTORY_PLUGIN_TRUST=required`，不再设置 `FACTORY_ALLOW_UNSIGNED=1`。仅在完全受信任的本地开发环境，才可临时改为 `optional` 并显式允许未签名插件。

常用命令：

```bash
./deploy-fnos.sh                 # 首次部署：构建 + 启动
./deploy-fnos.sh --tree "Factory"          # 部署前切换到 Factory 分支
./deploy-fnos.sh --update        # git pull + 按需重建 + 启动
./deploy-fnos.sh --update --tree "Factory" # 更新并保持 Factory 分支
./deploy-fnos.sh --start         # 只启动
./deploy-fnos.sh --stop          # 停止并移除容器
./deploy-fnos.sh --restart       # 重启
./deploy-fnos.sh --logs          # 跟踪日志
./deploy-fnos.sh --status        # 查看状态
./deploy-fnos.sh --port 8080     # 修改游戏宿主机端口
./deploy-fnos.sh --admin-port 8081  # 修改后台宿主机端口
./deploy-fnos.sh --registry https://registry.npmmirror.com
./deploy-fnos.sh --base-image docker.m.daocloud.io/library/node:22-alpine
./deploy-fnos.sh --china         # 国内 npm + 基础镜像源
./deploy-fnos.sh --clear         # 清空 data/ 存档（交互确认）
./deploy-fnos.sh --clear --yes   # 清空存档并直接重新部署
```

`--tree` 用于部署前切换 git 分支或标签：脚本会 `git fetch`，本地有该分支则 checkout，只有远端分支则创建同名跟踪分支，然后按需快进。工作区有未提交修改时 git 可能拒绝切换，请先提交或 stash。非 git 目录使用 `--tree` 会直接报错。

存档位于 `./data/world.json`（全局）与 `./data/players/*.json`（玩家分片），重建容器不会删除。

- `server.lock`：数据目录启动锁，同一 `DATA_DIR` 只允许一个服务端进程；异常退出留下的陈旧锁会按 pid 自动接管。
- `save.txn`：存档事务标记，正常写入完成后删除。若启动时检测到该文件，会提示并以 `players/*.json` 为准恢复；写入顺序固定为“先分片、后全局”。
- `backups/<id>/`：后台重置/删除/迁移前的自动备份，每个玩家保留最近 20 份。
- 存档临时文件会先 `fsync` 再原子 `rename`（POSIX 下同时同步目录项），避免断电产生半写入。

## 方式二：电脑构建镜像，复制到飞牛

Windows：

```powershell
.\docker-build.ps1
# 等价于
# docker build -t noskyman:latest .
# docker save noskyman:latest -o noskyman.tar
```

把以下两个文件放到飞牛同一目录，例如 `/vol1/docker/factorio/`：

```text
/vol1/docker/factorio/
├── noskyman.tar
└── docker-compose.yml
```

飞牛「Docker」应用：

1. **镜像** → 导入 → 选择 `noskyman.tar`；
2. **项目** → 新建 → 选择 `docker-compose.yml`；
3. 启动。

或 SSH：

```bash
cd /vol1/docker/factorio
docker load -i noskyman.tar
docker compose up -d
```

## 端口与数据

```yaml
ports:
  - "${FACTORIO_PORT:-25122}:25122"
  - "127.0.0.1:${FACTORY_ADMIN_PORT:-25123}:25123"
volumes:
  - ./data:/app/data
```

修改宿主机端口：

```bash
FACTORIO_PORT=8080 FACTORY_ADMIN_PORT=8081 docker compose up -d
```

后台默认只绑定宿主机回环，地址为 `http://127.0.0.1:25123/`；其它机器无法直接访问。首次启动未设置 `FACTORY_ADMIN_PASSWORD` 时会生成随机强密码并打印到容器日志（不再使用 `123456`）：

```bash
docker compose logs noskyman | grep '后台初始密码'
```

需要从其它机器访问后台时，必须同时满足：

1. 显式设置至少 8 位的 `FACTORY_ADMIN_PASSWORD`（或已有 `data/admin.json`）；
2. 显式设置 `ADMIN_HOST=0.0.0.0`，并自行限制来源（防火墙 / 反向代理 / VPN）；
3. 把端口映射改为 `"${FACTORY_ADMIN_PORT:-25123}:25123"`（去掉 `127.0.0.1:` 前缀）。

如经反向代理访问，还要把代理地址加入 `ADMIN_TRUSTED_PROXIES`，否则 `X-Forwarded-For` 不会被采信，审计与限流只按代理地址计算。

## 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | 25122 | 容器内游戏端口，需与端口映射右侧一致 |
| `ADMIN_PORT` | 25123 | 容器内后台端口，需与端口映射右侧一致 |
| `ADMIN_HOST` | 127.0.0.1 | 后台监听地址；默认仅回环，远程必须显式配置 |
| `ADMIN_PASSWORD` | 空 | 后台密码（≥8 位）；空则读取 `data/admin.json`，文件不存在时生成随机强密码并打印一次 |
| `ADMIN_TOTP_SECRET` | 空 | 可选 base32 TOTP 密钥；配置后后台登录需要动态码 |
| `ADMIN_TRUSTED_PROXIES` | 空 | 受信任反向代理地址（逗号分隔）；只有这些来源的 `X-Forwarded-For` 会被采信 |
| `ADMIN_ENABLED` | 开启 | `0` 关闭后台 |
| `HOST` | 0.0.0.0 | 监听地址 |
| `STATIC_DIR` | docs | 前端构建产物目录 |
| `DATA_DIR` | data | 存档目录（`world.json` + `players/*.json`） |
| `FACTORY_LOCALE` | zh-CN | 服务端语言（`zh-CN` / `en-US`）；玩家仍可在客户端切换 |
| `CONTENT_DIR` | mods | 内容包目录 |
| `GAME_SPEED` | 1（Compose 中为 10） | 游戏倍速 |
| `VISIBILITY` | public | `public` 公开信息 / `full` 全部可见 |
| `LOCALE` | zh-CN | 默认语言 |
| `COMMAND_RATE_LIMIT` | 30 | 每秒每人命令上限 |
| `TICK_MS` | 1000 | tick 间隔 |
| `AUTOSAVE_MS` | 30000 | 自动存档间隔 |
| `MAX_ACCOUNT` | 0 | 账号总数上限，0 = 不限 |
| `FACTORY_ALLOW_UNSIGNED` | 空 | 仅本地 / 受信任环境允许未签名插件；Compose 生产示例不设置 |
| `FACTORY_PLUGIN_TRUST` | Compose 中 `required` | 插件信任模式：`required` / `optional` / `off` |
| `FACTORY_PLUGIN_ALLOWLIST` | 空 | 插件白名单，支持 `id` 或 `id@version#codeHash#contentHash~publisherKeyId` |
| `FACTORY_PLUGIN_TRUST_KEYS` | 空 | Ed25519 公钥库 JSON：`{"keyId":"base64url-public-key"}` |
| `FACTORY_PLUGIN_CONTENT_POLICY` | strict | `strict` 清理禁用插件内容；`compat` 仅禁用代码 |
| `FACTORY_CONTENT_ALLOWLIST` | 空 | 内容包哈希 allowlist：`id@version#sha256,...` 或 JSON；非空时只加载匹配的包 |
| `FACTORY_CONTENT_ALLOWED_ASSETS` | 空 | 允许的外部资源前缀（逗号分隔）；默认拒绝全部 `http(s)` 资源 |
| `FACTORY_SAFE_MODE` | 空 | `1` 时只加载纯数据插件，禁用所有 WASM |

> `docker-compose.yml` 中仍保留 `NPC_COUNT`、`NEWBIE_PROTECTION_HOURS` 等旧变量；当前服务端已不使用它们。`MAX_ACCOUNT` 已接入联机配置。插件信任与内容策略的完整说明见 [插件 SDK](../modding/MOD_PLUGIN_SDK.md) 第 7 节。

## 观测与排障

### 结构化日志

服务端关键事件输出单行 JSON（`time / level / event / 字段`），密码、令牌、设备密钥、头像等敏感键统一输出 `[redacted]`。常用事件：

| event | 含义 |
| --- | --- |
| `server.started` | 启动完成（端口、内容哈希、插件数） |
| `room.slow_tick` | tick 超过 200ms（每 30 个 tick 采样一次） |
| `room.command_rate_limited` / `room.command_rejected` | 命令限流 / 校验失败 |
| `persist.autosave_failed` / `persist.persist_now_failed` | 存档失败 |
| `plugin.simhash_changed` | 插件运行期失败导致模拟哈希变化 |
| `admin.remote_refused` | 非回环后台未配置强密码被拒绝启动 |

### `/metrics`

`GET /metrics` 输出 Prometheus 文本格式：

| 指标 | 说明 |
| --- | --- |
| `factory_uptime_seconds` / `factory_online_players` / `factory_players` | 运行时长与在线/存档玩家数 |
| `factory_tick_count` / `_duration_ms_avg` / `_p95` / `_max` | tick 样本与耗时 |
| `factory_slow_tick_total` | 超过 200ms 的 tick 次数 |
| `factory_command_rejects_total` | 命令拒绝次数 |
| `factory_saves_total` / `factory_save_failures_total` / `factory_save_duration_ms_avg` | 存档尝试、失败与耗时 |
| `factory_market_match_duration_ms_avg` | 市场撮合耗时 |
| `factory_plugin_errors` / `factory_plugin_timeouts` / `factory_plugin_runtime_errors_total` | 插件错误、硬超时与运行期失败 |

告警建议（Prometheus）：

```yaml
- alert: FactorySlowTick
  expr: factory_tick_duration_ms_p95 > 200
  for: 5m
- alert: FactorySaveFailing
  expr: increase(factory_save_failures_total[5m]) > 0
  for: 1m
- alert: FactoryPluginError
  expr: factory_plugin_errors > 0 or increase(factory_plugin_runtime_errors_total[5m]) > 0
  for: 5m
```

### 排障演练

1. **慢 tick**：`pnpm smoke:plugin-stress` 或临时调低 `TICK_MS`；观察 `room.slow_tick` 日志与 `factory_tick_duration_ms_p95`。
2. **存档失败**：把 `data/world.json` 临时替换为目录或收紧目录权限；观察 `persist.autosave_failed` 与 `factory_save_failures_total`，恢复后确认计数不再增长。
3. **插件崩溃/超时**：加载一个会超时的插件或使用 `pnpm smoke:plugin-worker`；观察 `plugin.simhash_changed`、`factory_plugin_timeouts` 与后台插件诊断。

## 反向代理 / HTTPS

必须转发 WebSocket：

```nginx
location / {
    proxy_pass http://127.0.0.1:25122;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
}
```

Lucky / SakuraFrp 等穿透工具同样需要开启 WebSocket，并保留 `/ws` 路径，不要改写。

服务端健康检查：

```bash
curl http://127.0.0.1:25122/health
```

## 更新与缓存

重新构建后，前端产物会输出到 `docs/`，并生成 `version.json`（版本号 + 构建时间）。客户端会轮询该文件，发现新构建时提示「发现新版本，刷新页面即可完成更新」。

如果首次打开仍是旧界面：

```text
http://<NAS IP>:25122/reset-sw
```

反向代理不要缓存 `index.html` 与 `version.json`；带 hash 的 `assets/` 可以长缓存。

## 常见问题

| 现象 | 处理 |
|---|---|
| 拉取 `noskyman:latest` 超时 | 确认使用的是当前 `docker-compose.yml`（只有 `image:`，无 `build:`），并先 `docker load` |
| `open Dockerfile: no such file` | 该错误只会在强制构建时出现；源码部署请使用完整仓库并运行 `./deploy-fnos.sh` |
| 进入游戏提示 `content mismatch（客户端多出: example-arc-furnace）` | 镜像内缺少 `mods/` 内置插件包，服务端只加载了 core。使用包含 `COPY --from=build /app/mods/example-arc-furnace ./mods/example-arc-furnace` 的最新 Dockerfile 重新构建：`./deploy-fnos.sh --update --china --force --tree "ReworkCore"` |
| 进入游戏提示 `content mismatch（客户端缺少: example）` | 镜像内误把 `mods/example` 示例内容包也内置了；它默认不在客户端安装。最新 Dockerfile 只内置 `example-arc-furnace` 插件包，重新构建即可。`docker compose logs` 中应看到 `core@2.0.0, example-arc-furnace@1.0.0` |
| 页面能开但进不了游戏 | 检查 25122 端口和 WebSocket 转发 |
| 打开是旧版本 | 访问 `/reset-sw` 清理 Service Worker 缓存 |
| 存档丢失 | 检查 `./data` 挂载路径是否变化 |

## 构建镜像加速

飞牛 Docker 设置中填写镜像加速地址，或编辑 `/etc/docker/daemon.json`：

```json
{
  "registry-mirrors": [
    "https://docker.m.daocloud.io",
    "https://dockerproxy.com"
  ]
}
```

然后重启 Docker。

npm 依赖可使用 `--registry https://registry.npmmirror.com` 或 `--china`。
