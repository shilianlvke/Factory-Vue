# 联机账号、设备与后台管理

> 本文记录 v2.0.0 账号体系重构的现状梳理、设计、接口、配置、兼容性与验收标准。协议版本：**v7**；存档版本：**v4**。

## 1. 目标与结论

本次重构解决四个问题：

1. **设备绑定归属账号**：一台设备可以注册/登录多个账号，不再有“设备被某个账号独占”的全局绑定；
2. **账号管理从 `Room` 中拆出**：注册、登录、设备、资料、密码、解绑、注销集中到 `AccountService`；
3. **“个人资料”成为账号资料**：昵称、头像、简介由服务端保存，登录后自动关联本机资料缓存；
4. **独立后台管理地址**：默认 `25123` 端口，不占用游戏端口，可热改联机配置、管理在线存档及其模组快照。

核心约束：

- v4 起设备绑定存放在 `Account.deviceBindings`，`ServerState.devices` 只作为 v3 迁移遗留的空对象；
- 一台设备可以同时出现在多个账号的设备列表中，同一设备可注册多个账号；
- 一个账号可绑定多台设备，默认上限为 1；达到上限时自动解绑该账号最早绑定的设备；
- 每个账号在每台设备上有独立令牌；一台设备上的不同账号互不影响；
- 旧存档（v1/v2/v3）首次加载自动迁移到 v4，不丢账号、不丢玩家分片；
- 后台与游戏同进程、不同端口，后台故障不影响游戏服务。

## 2. 重构前现状

### 2.1 账号注册

- `Room.join()` 内嵌账号逻辑：按昵称查找账号；不存在则用昵称 + 密码创建；
- 账号字段只有 `id / name / token / locale / createdAt / lastSeenAt / passwordHash / passwordSalt`；
- 一个账号只有一个 `token`，换设备登录会覆盖旧令牌；
- 没有设备概念，无法判断“这台设备已绑定哪个账号”。

### 2.2 个人资料

- `src/stores/profileStore.ts` 的 `LocalProfile` 仅存本机：`userId / nickname / bio / avatarUrl / createdAt / customized`；
- 联机时昵称禁止编辑，头像/简介也不会上传到服务器；
- 换设备后资料丢失，其他玩家也看不到简介/头像。

### 2.3 在线存档与模组

- `data/world.json` 存全局账号/市场/星门/残骸；
- `data/players/<id>.json` 存单个玩家工厂、聊天等；
- 玩家分片没有统一的存档元信息（保存时间、内容哈希、插件清单），后台无法判断存档与当前模组是否匹配；
- 没有后台管理入口，`MAX_ACCOUNT` 环境变量未实现，`docker-compose.yml` 只暴露 `25122`。

## 3. 模块结构

```text
server/
  accounts.ts              账号领域服务：注册/登录/设备/资料/密码/解绑/注销
  config.ts                联机运行时配置：默认值 ← 环境变量 ← data/server-config.json
  state.ts                 ServerState v4：Account.tokens / deviceBindings / profile
  persist.ts               分片存档 + saveMeta + 备份/恢复/删除
  modCatalog.ts            mods/ 目录清单（内容包 / 插件 ID 与目录名）
  audit.ts                 data/audit.log（JSONL，2MB 轮转）
  room.ts                  Room：会话、命令、tick、补丁；调用 AccountService
  app.ts                   HTTP + /ws + /api/server-info + /api/info
  main.ts                  启动游戏服务 + 独立后台服务
  admin/
    adminAuth.ts           后台密码、Cookie 会话、CSRF、登录限流
    adminServer.ts         后台 HTTP API 与安全头
    adminUi.ts             单文件后台页面（原生 JS，无额外构建依赖）

src/
  net/deviceIdentity.ts    设备 ID / 设备密钥 / 设备展示名
  net/onlineClient.ts      握手带设备信息；账号请求按 requestId 匹配
  net/messages.ts          错误码 → 文案
  stores/netStore.ts       联机状态、账号状态、账号操作
  stores/profileStore.ts   本机资料 ↔ 账号资料关联
  components/settings/pages/AccountPage.vue   账号管理页
  components/settings/pages/ProfilePage.vue   个人资料页（联机时写账号）
```

## 4. 数据模型（STATE_VERSION = 4）

### 4.1 Account

```ts
interface Account {
  id: string                    // 同时作为 playerId，形如 p_xxx
  name: string                  // 昵称，账号内唯一（忽略大小写）
  token?: string                // 旧版单令牌，仅迁移期使用；加载后转为 legacyTokenHash
  legacyTokenHash?: string      // 旧版单令牌的 SHA-256（迁移期兼容）
  tokens?: Record<string, AccountToken>  // deviceId -> 设备令牌（仅保存 hash）
  deviceBindings?: Record<string, DeviceBinding> // deviceId -> 该账号的绑定（v4）
  locale: 'zh-CN'
  createdAt: number
  lastSeenAt: number
  passwordHash?: string         // 旧账号可能没有
  passwordSalt?: string
  profile?: AccountProfile      // { bio, avatarUrl }
  status?: 'active' | 'disabled'
  role?: 'player' | 'admin'
  failedAttempts?: number
  lockedUntil?: number
  lastDeviceId?: string
}

interface AccountToken {
  hash?: string                 // SHA-256；不保存明文令牌
  issuedAt: number
  lastUsedAt: number
  expiresAt?: number
}
```

### 4.2 DeviceBinding

```ts
interface DeviceBinding {
  id: string                    // 客户端持久化的随机设备 ID
  accountId: string             // 归属账号；同一设备可以有多个账号的绑定
  label: string                 // “Windows · Chrome”，仅展示
  secret: string                // 服务端下发的设备密钥（按账号隔离）
  boundAt: number
  lastSeenAt: number
  lastAddress?: string          // 仅审计
}
```

`ServerState.devices: Record<deviceId, DeviceBinding>` 是 v3 的旧全局设备表；v4 加载后一律清空，只作为迁移兼容字段保留。设备绑定只存在于 `Account.deviceBindings`，删除账号时随账号一起删除。

### 4.3 AccountSummary（下发给客户端）

只包含可公开/本人可见字段，不含密码哈希与令牌：

```ts
interface AccountSummary {
  id: string
  name: string
  role: 'player' | 'admin'
  status: 'active' | 'disabled'
  createdAt: number
  lastSeenAt: number
  hasPassword: boolean
  profile: { bio: string; avatarUrl: string }
  devices: Array<{
    id: string
    label: string
    boundAt: number
    lastSeenAt: number
    current: boolean
  }>
}
```

### 4.4 存档元信息

`Player.saveMeta`：

```ts
interface PlayerSaveMeta {
  savedAt: number
  stateVersion: number
  gameVersion: string
  contentHash: string
  contentPacks: Array<{ id: string; version: string }>
  plugins: Array<{ id: string; version: string }>
}
```

每次 `saveWorld()` 写入玩家分片前刷新。后台据此显示“内容一致 / 内容不一致 / 旧档”以及缺失模组。

## 5. 注册、登录与设备绑定

### 5.1 首次连接（自动注册）

客户端 `hello` 必须携带：

```ts
{
  t: 'hello',
  protocolVersion: 7,
  name: string,
  password?: string,
  token?: string,
  deviceId: string,       // 8–80 位 [a-zA-Z0-9:_-]
  deviceLabel?: string,
  deviceSecret?: string,
  contentHash, contentPacks, simHash, plugins, uiHash
}
```

服务端 `AccountService.authenticate()` 顺序：

1. 校验 `deviceId`，缺失返回 `auth:device_required`；
2. 有令牌：按 SHA-256 找账号；令牌与昵称不匹配时按“新登录”处理；令牌过期 → `auth:token_expired`；
3. 有令牌且该账号在此设备已有绑定，但 `deviceSecret` 不匹配 → `auth:device_verification_failed`；
4. 有令牌但该账号在此设备从未绑定：必须提供密码或该账号在其它设备上的有效设备密钥，否则 `auth:password_required`（不能仅凭令牌接管账号）；
5. 无令牌但昵称已存在：必须用密码登录；即使该设备已绑定其它账号也允许，登录后为该账号追加绑定；密码错误累计 5 次锁定 5 分钟；
6. 设备已绑定其它账号且昵称不存在：仍可注册新账号（校验注册开关 / 账号上限 / 密码长度）；
7. 绑定设备（写入当前账号的 `deviceBindings`），签发该账号在该设备上的令牌，返回 `welcome.account` 与 `welcome.device.secret`。

### 5.2 边界情况

| 场景 | 行为 |
| --- | --- |
| 同一设备注册第二个账号 | 允许；新账号获得独立绑定与令牌，原账号不受影响 |
| 同一设备切换登录两个已有账号 | 允许；输入另一个昵称 + 密码即可，两个账号的令牌/绑定互不覆盖 |
| 同一昵称在新设备用密码登录 | 登录同一账号；达到该账号设备上限时解绑它最早的设备，旧连接以 `device_replaced` 断开 |
| 同一昵称在新设备不用密码 | 拒绝：`auth:password_required`（旧无密码账号为 `auth:invalid_credentials`） |
| 同一浏览器多窗口 | 共享 `deviceId`；设备密钥按账号隔离，同一账号同一时间只保留一个在线会话 |
| 设备密钥丢失但密码正确 | 允许恢复，只轮换该账号在该设备上的 secret，写审计 `device.secret_recovered` |
| 密码连续错误 5 次 | 锁定 5 分钟：`auth:account_locked` |
| 账号被管理员禁用 | 该账号令牌全部失效；登录返回 `auth:account_disabled`，不影响同设备其它账号 |
| 当前设备被管理员解绑 | 只移除当前账号的绑定，连接被关闭：`session:device_unbound`；同设备其它账号不受影响 |
| 管理员重置密码 | 该账号全部令牌失效，连接被关闭：`session:password_reset` |
| 注销账号 | 删除该账号及其绑定、玩家数据；连接关闭；同设备其它账号保留 |

### 5.3 令牌模型

- `Account.tokens[deviceId]` 是该账号在该设备上的独立令牌，服务端只保存 SHA-256，不保存明文；
- 同一设备上的不同账号各有自己的 `tokens[deviceId]`，互不覆盖；
- 令牌重连保留原令牌，并滑动续期（默认 30 天，`ACCOUNT_TOKEN_TTL_DAYS` 可配）；过期返回 `auth:token_expired`；
- 密码登录会轮换当前账号在该设备上的令牌；
- 修改密码：保留当前账号当前设备的令牌，删除该账号其它设备令牌；
- 账号管理支持“其他设备全部下线”（`account.logout_all`）：保留当前账号当前设备令牌，吊销该账号其它设备；
- 管理员禁用 / 重置密码：清空该账号全部令牌；`deviceBindings` 保留，便于恢复后识别设备；
- 旧版 `Account.token` / `tokens[*].token` 在加载或首次登录时迁移为哈希，`world.json` 不出现明文令牌。

### 5.4 密码与登录限流

- 新账号与改密的最短密码长度为 **8 位**，最长 64 位；
- 旧账号短密码允许登录，`AccountSummary.passwordWeak` 标记为 true，客户端在账号页提示改密；改密后清除标记；
- 凭据失败统一返回 `auth:invalid_credentials`，不区分账号不存在 / 密码错误 / 旧账号无密码；
- 账号级：连续失败 5 次锁定 5 分钟（`auth:account_locked`）；
- 地址级：同一 TCP 连接地址 10 分钟内失败 20 次后拒绝（`auth:too_many_attempts`）；
- 失败响应固定延迟 300ms；
- TOTP / 恢复码 / 邮箱找回仍为待确认项（P-12），本轮未实现玩家侧 2FA。

## 6. 个人资料关联

### 6.1 字段与约束

| 字段 | 约束 |
| --- | --- |
| 昵称 | 1–24 字符，账号内唯一（忽略大小写），同步到 `Player.name` |
| 简介 | 0–80 字符，去除控制字符 |
| 头像 | `data:image/(png|jpeg|jpg|webp);base64,...`，≤ 160,000 字符，客户端压缩到最长边 512px |

公开玩家档案（排行榜 / 银河页）只携带 ≤ 16,000 字符的头像；更长的头像仍在账号页和个人资料页显示，但不会进入每秒补丁，避免多人大头像超过 WebSocket 消息上限。`Player.saveMeta` 只在服务端和后台使用，不进入联机快照 / 补丁。

### 6.2 关联链路

```text
ProfilePage 编辑
  └─ profileStore.save()
       ├─ 单机：写 localStorage + gameStore.player.name
       └─ 联机：netStore.updateAccountProfile()
                └─ AccountService.updateProfile()
                     ├─ Account.profile
                     └─ Player.profile（公开档案）
```

登录 / 改名 / 换头像后：

- `main.ts` 监听 `netStore.account.id/name`，调用 `profile.syncFromAccount()`；
- `ProfilePage` 监听账号资料变化，刷新编辑草稿；
- `profileStore.displayName/avatarUrl/dirty` 联机时优先使用账号数据；
- 本机 `LocalProfile.accountId/accountName` 只记录“最近关联账号”，不上传。

### 6.3 原子性

`updateProfile()` 先校验全部字段，再一次性提交；避免“昵称已改、简介校验失败”的半更新状态。

## 7. 协议变更（v6 → v7）

### 7.1 客户端 → 服务端

| 消息 | 变更 |
| --- | --- |
| `hello` | 新增 `deviceId`、`deviceLabel`、`deviceSecret` |
| `account` | 新增账号管理请求：`get / profile / password / unbind / delete` |

`account` 请求字段：

```ts
{
  t: 'account'
  requestId?: string
  action: 'get' | 'profile' | 'password' | 'unbind' | 'delete'
  nickname?: string
  bio?: string
  avatarUrl?: string
  current?: string
  next?: string
  password?: string
  deviceId?: string
}
```

### 7.2 服务端 → 客户端

| 消息 | 变更 |
| --- | --- |
| `welcome` | 新增 `account: AccountSummary`、`device: { id, secret, replaced? }`、`motd` |
| `account` | 新增账号管理结果：`ok / error / message / account / device` |

`PlayerPublicProfile` 新增可选 `bio`、`avatarUrl`，用于其他玩家查看公开资料。

### 7.3 错误码

认证错误（服务端以 `auth:<code>` 下发）：

`device_required`、`device_verification_failed`、`password_required`、`invalid_credentials`（账号不存在 / 密码错误 / 旧账号无密码统一文案）、`too_many_attempts`（地址失败过多）、`registration_closed`、`server_full`、`account_disabled`、`account_locked`、`token_expired`。

`device_bound` 仅保留给旧客户端兼容，v4 服务端不再返回。

账号操作错误：

`not_found`、`wrong_password`、`password_required`、`password_too_short`（少于 8 位）、`password_too_long`、`name_taken`、`name_invalid`、`bio_too_long`、`avatar_invalid`、`avatar_too_large`、`device_not_found`、`self_unbind_disabled`、`account_disabled`。

会话关闭原因：

`replaced`、`device_replaced`、`device_unbound`、`account_closed`、`account_disabled`、`password_reset`、`save_reset`、`save_deleted`、`save_restored`、`save_migrated`、`account_merged`。

## 8. 后台管理服务

### 8.1 启动方式

- 与游戏服务同进程，默认端口 `25123`；
- 默认只监听 `127.0.0.1`；远程访问必须显式设置 `ADMIN_HOST`，且已配置强密码或存在 `data/admin.json`；
- `ADMIN_ENABLED=0` 可关闭；
- `ADMIN_PORT` 与游戏端口相同则跳过后台启动并打印错误；
- 后台启动失败只影响后台，游戏服务继续运行；
- 首次启动无 `data/admin.json` 且未设置 `ADMIN_PASSWORD` 时，生成随机强密码并打印一次；旧版本遗留的 `123456` 会在启动时自动轮换。

### 8.2 鉴权

- 密码使用 scrypt 哈希，写入 `data/admin.json`；`ADMIN_PASSWORD` 至少 8 位；
- 登录成功：`fv_admin` HttpOnly + SameSite=Strict Cookie，8 小时会话；
- 所有写请求要求 `x-admin-csrf`，与登录返回的 CSRF token 做定时安全比较；
- 登录限流按 TCP 连接地址计数（每分钟 5 次），伪造 `X-Forwarded-For` 不能更换限流桶；
- 只有来自 `ADMIN_TRUSTED_PROXIES` 的连接，其 `X-Forwarded-For` 才会用于审计地址；
- 登录失败固定延迟 400ms，并对密码错误、动态码缺失/错误返回统一错误文案；
- 可选 TOTP：配置 `ADMIN_TOTP_SECRET`（base32）后登录必须提供动态码；
- 安全头：CSP、`X-Frame-Options: DENY`、`nosniff`、`no-referrer`。

### 8.3 API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/` | 后台单页 |
| GET | `/api/session` | 当前会话 / CSRF |
| POST | `/api/login` | 登录 |
| POST | `/api/logout` | 退出 |
| GET | `/api/overview` | 总览（端口、在线、账号、存档、内容、插件、审计） |
| GET/PUT | `/api/config` | 读取 / 更新联机配置 |
| GET | `/api/saves` | 在线存档列表（含 `saveMeta`、缺失模组） |
| POST | `/api/saves/import` | 导入完整玩家 JSON：先备份目标当前档，再覆盖/新建；支持指定目标账号 |
| GET | `/api/saves/:id` | 存档详情 + 备份列表 |
| GET | `/api/saves/:id/download` | 下载玩家分片 |
| GET | `/api/saves/:id/backups` | 备份列表 |
| POST | `/api/saves/:id/backup` | 手动备份（在线时取内存态） |
| POST | `/api/saves/:id/reset` | 重置进度（先自动备份） |
| POST | `/api/saves/:id/restore` | 用备份恢复（先自动备份当前档） |
| POST | `/api/saves/:id/migrate` | 存档迁移 / 复制：把另一个玩家的进度替换到该玩家 |
| DELETE | `/api/saves/:id` | 删除存档（先自动备份） |
| GET | `/api/accounts` | 账号列表（含设备、存档大小、同名标记） |
| POST | `/api/accounts/:id/unbind` | 解绑指定设备 |
| POST | `/api/accounts/:id/status` | 启用 / 禁用 |
| POST | `/api/accounts/:id/password` | 重置密码 |
| POST | `/api/accounts/:id/merge` | 合并重复账号：转移设备与令牌，删除被合并账号 |
| DELETE | `/api/accounts/:id` | 注销账号并删除存档（先备份） |
| GET | `/api/mods` | 内容包 / 插件目录、启用状态、诊断 |
| GET | `/api/audit?limit=200` | 审计日志（支持 `type` 前缀 / `actor` / `q` / `since` / `until` / `risk=1` 组合检索） |
| GET | `/api/audit/export` | 审计导出 CSV（同一套检索条件，带 BOM） |
| POST | `/api/admin-password` | 修改后台密码（会使所有后台会话失效） |

### 8.3.1 态势感知与治理扩展

第一梯队扩展的接口（设计见 [后台控制台功能扩展设计](../design/DESIGN_ADMIN_CONSOLE.md)）：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/metrics` | 指标快照：tick P50/P95、存档耗时、堆内存、磁盘余量、Prometheus 抓取地址与样例 |
| GET | `/api/health/deps` | 依赖健康：内容 hash / 插件 simHash / 模组 pin / 磁盘余量 / 存档元信息 / 内容一致性 |
| GET | `/api/alerts` | 告警规则、当前触发列表、指标样本 |
| PUT | `/api/alerts` | 覆盖告警规则（校验后落 `data/admin-alerts.json`） |
| GET | `/api/events?limit=60` | 最近事件（告警 + 高危操作 + 系统事件） |
| GET | `/api/events/stream` | 事件流 SSE（登录后连接，25 秒心跳，最多 8 个订阅） |
| GET | `/api/search?q=` | 全局搜索：账号 / 存档 / 模组 / 配置项 |
| POST | `/api/config/preview` | 变更预演：diff、影响面、服务端收敛值（不写入） |
| GET | `/api/config/history` | 配置版本历史（最近 60 版，落 `data/admin-config-history.json`） |
| GET | `/api/config/history/:id` | 版本详情与"与当前配置的差异" |
| POST | `/api/config/rollback` | 回滚到指定版本（本身也记一条新版本） |
| POST | `/api/saves/audit` | 存档体检：损坏 / 孤儿 / 内容漂移 / 缺模组 / 重名 / 冷档 / 超体积 |
| POST | `/api/saves/batch` | 批量备份 / 重置 / 删除；`dryRun` 先出计划，确认后逐项自动备份 |

写操作（配置保存、回滚、批量操作、账号与存档的破坏性操作）都接受可选的 `note` 字段，作用是"操作原因"：会写进审计明细，并推送到事件流。

后台对账号（解绑 / 启停 / 重置密码 / 注销）和存档（备份后会修改数据的操作）完成变更后会调用 `Room.persistNow()`，不等待下一次自动存档。

### 8.4 存档备份布局

```text
data/backups/<backupId>/
  player.json                  # 玩家分片
  meta.json                    # { id, playerId, playerName, createdAt, reason, sizeBytes }
```

`backupId` 形如 `<YYYYMMDDHHMMSS>-<playerId>-<random>`；`reason`：`manual`、`before_reset`、`before_restore`、`before_import`、`before_delete`、`before_account_delete`、`before_migrate`、`before_migrate_source`、`before_merge`、`before_merge_source`。列表按 `meta.playerId` 过滤，不依赖目录名。

### 8.5 存档迁移与账号合并

**导入存档** `POST /api/saves/import`：

```json
{ "player": { ...完整玩家 JSON... }, "targetId": "p_xxxx", "note": "玩家申诉恢复" }
```

- `player` 必须是后台「下载」得到的完整玩家 JSON，至少包含 `id`、`planets`、`factory`；
- `targetId` 可选：不填时使用文件内 `player.id`；填写时把玩家 ID 重写为目标账号；
- 目标必须有账号或已有存档，避免导入成无法登录的孤儿档；
- 目标已有存档时先自动备份（`before_import`），在线玩家会被 `save_restored` 断开；
- 导入成功后立即 `persistNow()`，并写审计 `admin.save_import`；
- 文件体积上限 32 MB，服务端校验 JSON 与玩家基本结构，超限/畸形直接拒绝。

后台「在线存档」页右上角提供「导入存档」按钮：选择 JSON、选择目标账号（或按文件内 ID）、二次确认后执行。

**存档迁移** `POST /api/saves/:id/migrate`：

```json
{ "sourceId": "p_xxxx", "mode": "move" | "copy" }
```

- `:id` 是目标玩家，`sourceId` 是源玩家；
- `move`：目标接管源进度，源玩家存档从世界与 `data/players/<id>.json` 移除；源账号保留，下次登录重新开局；
- `copy`：源存档保持不变，目标获得一份进度副本；
- 目标账号保留昵称、头像、简介、母星与本地偏好，只替换工厂、科技、资源、周目、发现等游戏进度；
- 聊天记录不迁移，避免把源玩家的私聊带给另一个账号；
- 目标在线会被 `save_migrated` 断开；`move` 时源在线也会被断开；
- 迁移前自动备份目标存档；`move` 还会备份源存档。

后台界面在「在线存档」每行提供「迁移」按钮，可选择源存档、切换迁移/复制模式。

**账号合并** `POST /api/accounts/:id/merge`：

```json
{ "mergeId": "p_yyyy", "saveMode": "keep" | "merge" }
```

- `:id` 是保留账号，`mergeId` 是被合并账号；
- 被合并账号的设备绑定与登录令牌转移到保留账号；同一设备上两个账号冲突时保留保留账号已有绑定，令牌冲突时保留当前令牌；
- 设备数可能暂时超过 `maxDevicesPerAccount`，刻意不自动解绑，避免玩家丢失原设备凭证；
- `saveMode=keep`：保留账号存档不变，删除被合并账号存档；
- `saveMode=merge`：用被合并账号存档覆盖保留账号（语义同 `migrate` 的 `move`）；
- 被合并账号永久删除；保留账号的昵称与密码不变，玩家需要用保留账号的昵称和密码登录；
- 双方存档在操作前自动备份。

**重复账号排查**：

1. 后台「账号」页出现「同名」标记，说明存在两个及以上同名账号；「在线存档」页出现「无账号」标记，说明该玩家分片没有对应账号（孤儿存档）。
2. 同名账号能否出现取决于昵称查重是否被绕过：正常注册 / 改名都会被 `findByName` 拦截；常见原因是两个服务进程共用同一 `data` 目录、旧存档与 `players/` 分片来源不一致、或历史昵称带有不可见字符。
3. 设备 ID 只是浏览器按站点保存的随机 UUID，不是硬件指纹；换地址 / 端口 / 浏览器 / 清站点数据都会变成“新设备”，但这本身不会绕过同名查重。
4. 处理建议：先备份 `data/`，确认只有一个服务进程挂载该目录；用「合并」把重复账号的设备与存档归并到保留账号；孤儿存档确认无人使用后再删除。
5. 服务端现在会在登录与改名查重时忽略首尾空格和零宽字符，历史昵称中的不可见字符不会再造成新的同名账号。

## 9. 配置项

### 9.1 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | `25122` | 游戏端口 |
| `HOST` | `0.0.0.0` | 游戏监听地址 |
| `ADMIN_PORT` | `25123` | 后台端口 |
| `ADMIN_HOST` | `127.0.0.1` | 后台监听地址；远程访问必须显式配置，且需强密码或已有 `data/admin.json` |
| `ADMIN_ENABLED` | 开启 | `0` 关闭后台 |
| `ADMIN_PASSWORD` | 空 | ≥8 位；优先级高于 `data/admin.json`。设置后每次启动都会把文件密码覆盖成该值；空则读取文件，文件不存在时生成随机强密码并打印一次 |
| `ADMIN_TOTP_SECRET` | 空 | 可选 base32 TOTP 密钥；配置后登录需要动态码 |
| `ADMIN_TRUSTED_PROXIES` | 空 | 受信任反向代理地址（逗号分隔），仅这些来源的 `X-Forwarded-For` 会被采信 |
| `MAX_ACCOUNT` | `0` | 账号总数上限，0 = 不限 |
| `GAME_SPEED` | `1` | 游戏倍速，0.1–100 |
| `VISIBILITY` | `public` | `public` / `full` |
| `COMMAND_RATE_LIMIT` | `30` | 每秒每人命令上限 |
| `TICK_MS` | `1000` | tick 间隔，需重启 |
| `AUTOSAVE_MS` | `30000` | 自动存档间隔，需重启 |
| `ACCOUNT_TOKEN_TTL_DAYS` | `30` | 登录令牌有效期（天）；每次使用滑动续期 |
| `FACTORY_DISABLED_PLUGINS` | 空 | 逗号分隔的禁用插件 ID |
| `FACTORY_SAFE_MODE` | 空 | `1` 只加载纯数据插件 |

### 9.2 `data/server-config.json`

后台写入，优先级高于环境变量：

```json
{
  "registrationMode": "open",
  "maxAccounts": 0,
  "maxDevicesPerAccount": 1,
  "allowDeviceSelfUnbind": true,
  "gameSpeed": 1,
  "visibility": "public",
  "locale": "zh-CN",
  "motd": "",
  "commandRateLimit": 30,
  "tickMs": 1000,
  "autosaveMs": 30000,
  "disabledMods": [],
  "disabledPlugins": [],
  "safeMode": false
}
```

- 热生效：`registrationMode`、`maxAccounts`、`maxDevicesPerAccount`、`allowDeviceSelfUnbind`、`gameSpeed`、`visibility`、`locale`、`motd`、`commandRateLimit`；
- `maxDevicesPerAccount` 收紧时立即按账号解绑多余设备并断开对应在线会话，不需要等下次登录；
- 需重启：`tickMs`、`autosaveMs`、`disabledMods`、`disabledPlugins`、`safeMode`。

## 10. 改动范围

| 范围 | 文件 |
| --- | --- |
| 协议 | `src/core/protocol.ts`、`src/types/game.ts` |
| 服务端账号 | `server/accounts.ts`（新增）、`server/state.ts`、`server/room.ts` |
| 服务端配置 | `server/config.ts`（新增）、`server/main.ts`、`server/pluginPolicy.ts` |
| 服务端存档 | `server/persist.ts`、`server/audit.ts`（新增） |
| 后台 | `server/admin/adminAuth.ts`、`adminServer.ts`、`adminUi.ts`（新增） |
| 客户端联机 | `src/net/deviceIdentity.ts`（新增）、`onlineClient.ts`、`messages.ts`、`stores/netStore.ts` |
| 客户端资料 | `src/stores/profileStore.ts`、`ProfilePage.vue`、`AccountPage.vue`、`AccountMenu.vue` |
| 登录页 / 设置 | `HomeView.vue`、`OnlinePanel.vue`、`SettingsWindow.vue`、`settingsSections.ts`、`settings.css` |
| 部署 | `Dockerfile`、`docker-compose.yml`、`deploy-fnos.sh` |
| 测试 | `scripts/server-smoke.ts`、`scripts/plugin-server-smoke.ts`、`scripts/account-admin-smoke.ts`（新增） |

## 11. 兼容性影响

1. **协议 v8 不兼容 v7 及更旧客户端**：内容/插件哈希升级为 SHA-256，旧客户端会收到 `protocol mismatch` 或 `hash algorithm mismatch`；部署后需同时刷新前端与 `server-dist`。
2. **v1/v2/v3 存档自动迁移**：`parseState()` 接受版本 1/2/3/4；v4 迁移把旧全局 `devices` 表写入对应账号的 `deviceBindings`，并清空旧表。旧账号第一次令牌登录会把单 `token` 迁移到 `tokens[deviceId]`。
3. **旧账号没有密码**：只能靠原设备令牌登录；建议管理员在后台重置密码后让玩家换设备。
4. **本机资料缓存**：`factory-vue.profile.v1` 新增 `accountId/accountName`；旧数据缺少字段时按可选处理，不会丢失昵称/头像。
5. **设备 ID 存储**：`${APP_ID}-device-id-v1`；设备密钥按「服务器 origin + 账号名」存 `${APP_ID}-device-secret-v2:<origin>:<account>`，读取时兼容旧版 `${APP_ID}-device-secret-v1:<origin>`。清理浏览器站点数据会生成新设备，原绑定需管理员解绑。
6. **多窗口**：同一浏览器共享 `deviceId`；同一设备可登录多个账号，但同一账号同一时间只保留一个在线会话。
7. **存档分片**：`world.json` 不再内嵌玩家；老版本内嵌玩家仍会在读取时合并。后台下载/恢复只操作单个玩家分片。
8. **Docker**：`25123` 默认只绑定宿主机回环；远程访问需显式放开端口映射并配置 `ADMIN_HOST` 与强密码。后台不再使用默认密码 `123456`。
9. **端口冲突**：`ADMIN_PORT` 与游戏端口相同会跳过后台，不影响游戏。

## 12. 验收标准

### 12.1 自动化

```bash
pnpm typecheck
pnpm build
pnpm check:i18n
pnpm build:node-server
pnpm smoke:server
pnpm smoke:account-admin
pnpm smoke:content
pnpm smoke:plugin-server
pnpm smoke:persistence
pnpm smoke:plugin-content
```

验收点：

- 类型检查、前端构建、i18n 检查通过；
- `smoke:server` 覆盖旧流程：双人登录、令牌重连、存档重启、顶号；
- `smoke:account-admin` 覆盖：
  - 同设备注册第二个账号 → 允许，两个账号各自有独立绑定；
  - 同名密码换设备 → 同一 `playerId`，旧连接 `device_replaced`；
  - 资料更新 → `AccountSummary` 与 `Player.profile` 同步；
  - v3 存档迁移 → `STATE_VERSION=4`、`Account.deviceBindings` 补齐、旧 `devices` 清空；
  - 后台登录 / CSRF / 总览 / 存档备份 / 重置 / 恢复 / 导入 / 配置热更新；
  - 关闭注册 → `auth:registration_closed`；
  - 禁用账号 → 旧令牌登录 `auth:account_disabled`。

### 12.2 手工

1. 启动 `pnpm dev:server`，访问 `http://localhost:25122`，首次连接创建账号；
2. 设置 → 个人资料：改昵称/头像/简介，保存后重新登录，资料仍在；
3. 设置 → 账号管理：看到账号 ID、当前设备、设备数；修改密码后其它设备令牌失效；
4. 另一浏览器用同昵称 + 密码登录：进入同一账号，旧设备收到 `device_replaced`；
5. 后台 `http://localhost:25123`：用首次启动打印的随机密码登录（或 `ADMIN_PASSWORD`），修改公告/注册开关，刷新登录页可见；
6. 后台在线存档：备份 → 重置 → 恢复，玩家数据恢复且在线玩家被踢下线；
7. 后台在线存档：把 B 的存档「复制」给 A，A 获得 B 的进度、昵称/母星不变，B 存档保留；再用「迁移」把 C 的存档交给 A，C 下次登录重新开局；
8. 后台账号：对同名账号执行「合并」，设备与存档归并到保留账号，被合并账号消失，原设备可用保留账号昵称登录；
9. 后台模组：禁用示例插件，重启后 `/api/info` 的插件清单纯净；存档列表标记缺失模组。

## 13. 已知边界

- 设备 ID 是浏览器本地随机值，不是硬件指纹；清站点数据 / 换浏览器会变成“新设备”。这是隐私与可执行性之间的折中，不能用于反作弊。
- 同一账号同一时间只保留一个在线会话（`sessions` 以 `playerId` 为键）；设备绑定归属账号，只用于登录与设备管理。
- 后台是单进程内存会话，重启后需重新登录；没有多管理员 / 角色权限系统。
- 后台默认监听 `0.0.0.0`，公网部署必须自行加防火墙、HTTPS 反向代理与强密码。
- 账号注销是硬删除；虽然后台注销会先备份，玩家自助注销当前不会自动备份，界面已明确提示不可撤销。
