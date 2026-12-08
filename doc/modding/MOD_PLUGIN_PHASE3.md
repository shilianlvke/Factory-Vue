# 插件阶段三：可终止隔离、签名信任与严格内容策略

> **状态：现行实现记录（阶段三）**：ABI 与使用方式以 [插件 SDK](./MOD_PLUGIN_SDK.md) 为准；本文保留本阶段的边界、改造与验证结论。

> 前置：阶段二插件运行时、示例电弧熔炉、sandbox iframe UI 已完成。  
> 本阶段解决上一轮列出的三条保留边界：同步 WASM 无法硬中断、allowlist 只按 id、`FACTORY_DISABLED_PLUGINS` 只禁用代码。

## 1. 范围

| 边界 | 阶段二行为 | 阶段三改造 |
| --- | --- | --- |
| 同步 WASM 无限循环 | 只能在导出返回后按预算禁用，死循环会卡住宿主 | 浏览器 / Node 默认每插件一个可终止 Worker；操作 100 ms 硬超时，超时 `terminate()` |
| allowlist 只按插件 ID | 任意同名包可替换 | Ed25519 签名 manifest + codeHash/contentHash/publisherKeyId allowlist + 公钥吊销 |
| 禁用插件只禁代码 | 建筑/库存/配方/科技继续留在存档 | `strict` 内容策略在读档时清理；`compat` 仅保留旧存档兼容 |

## 2. Worker 隔离

### 2.1 结构

```text
主线程 PluginSupervisor
  ├─ SandboxClient（每个插件一个 Worker）
  │    ├─ load / prepare / recipe / command / ui / capture / restore
  │    ├─ 请求自增 id；100 ms 操作超时；超时 terminate
  │    └─ 状态镜像 stateMirror（存档同步读取，不等待 Worker）
  └─ 权威库存 / planetFactory

Worker SandboxRuntime
  ├─ WebAssembly.instantiate（同一 ABI v1）
  ├─ host 门面：库存 journal、状态 KV、RNG、日志、事件
  ├─ prepare：plugin_tick + 每个建筑 plugin_building_tick
  └─ recipe：plugin_recipe_complete 批量
```

- `src/plugins/sandbox/protocol.ts`：请求/响应、库存 journal、快照、事件批次。
- `src/plugins/sandbox/workerRuntime.ts`：Worker 内 WASM 与 host 门面；库存先写 journal，不直接改主线程。
- `src/plugins/sandbox/client.ts`：Worker 端口抽象、100 ms 操作超时、`load` 使用 5000 ms。
- `src/plugins/sandbox/browser.ts` / `browserWorker.ts`：浏览器入口。
- `server/pluginSandboxNode.ts` / `server/pluginWorker.ts`：Node `worker_threads` 入口。
- `scripts/vite.plugin-worker.config.ts`：单独构建 `server-dist/plugin-worker.js`。

### 2.2 tick 两阶段

`tickFactoryAccountSteps()` 把每个 60 秒步长拆成：

1. `prepare`：主线程收集库存/建筑/状态，`await supervisor.prepareTick()` 让 Worker 执行 tick，结果进入 `pendingFrame`；
2. `tickFactory()`：主线程跑核心生产；
3. `commit`：`await supervisor.commitRecipeEvents()` 批量执行配方完成，主线程按 journal 校验后写库存。

同步 `tickFactoryAccount()` 仍保留给测试/离线旧调用；`tickFactoryAccountAsync()` 是引擎、服务端房间和单机离线补算的默认路径。服务端重启补算通过 `Room.settleServerRestart()` 在监听前 await，单机 `checkOffline()` 也已改为 async。

### 2.3 硬终止验证

`pnpm build:node-server && pnpm smoke:plugin-worker` 包含：

- 真实 Node Worker 加载示例插件、31 个 1 秒 tick、槽位生产、炉渣副产物；
- Worker UI 快照与命令；
- 存档状态镜像与读档恢复；
- 不响应 Worker 的 100 ms 超时；
- 手工构造的无限循环 WASM：`plugin_tick` 内 `loop br 0`，加载成功后触发，Worker 在 1 秒内被 terminate。

浏览器实机验证：设置 → 内容包显示示例插件「已加载」、`code 2e1d546f9b1b45a8`；电弧熔炉面板显示温度/炉渣，点击「紧急泄压」后炉温从 1.29 降到 0.71，说明 Worker UI 快照与命令链路可用。

## 3. 签名信任与 allowlist

### 3.1 manifest 字段

```json
{
  "publisher": { "id": "my-publisher", "keyId": "release-2026", "publicKey": "<可选，base64url>" },
  "signature": { "algorithm": "ed25519", "keyId": "release-2026", "value": "<base64url>" },
  "codeHash": "<64 位十六进制 SHA-256>",
  "contentHash": "<64 位十六进制 SHA-256>"
}
```

- 签名 payload 固定覆盖：`id/version/apiVersion/codeHash/contentHash/capabilities/dependencies/publisherId/publisherKeyId`。
- 公钥不放进签名，由 `keyId` 从受信任密钥库解析；manifest 的 `publisher.publicKey` 如填写必须与信任库一致。
- `codeHash`/`contentHash` 如声明，必须先与实际包一致，再验签。
- 纯数据插件同样走信任校验，不能靠省略 `entry` 绕过 `required`。

### 3.2 服务端配置

```bash
FACTORY_PLUGIN_TRUST=required
FACTORY_PLUGIN_TRUST_KEYS={"release-2026":"<base64url-ed25519-public-key>"}
FACTORY_PLUGIN_ALLOWLIST='example-arc-furnace@1.0.0#2e1d546f9b1b45a8#25d0b64c7a9a7004~release-2026'
FACTORY_PLUGIN_REVOKED_KEYS=
FACTORY_PLUGIN_REVOKED_PUBLISHERS=
```

- 有 allowlist 时默认 `required`；无 allowlist 默认 `optional`。
- `optional` + `allowUnsigned` 允许未签名，但诊断标记 `unsigned`，不能当成已验证；`optional` 且未开启 `allowUnsigned` 仍会拒绝。
- `off` 只用于本地调试，不验签。
- allowlist 支持简单 id、JSON 数组，或 `id@version#codeHash#contentHash~publisherKeyId`。

### 3.3 验证

`pnpm smoke:plugin-trust` 用示例插件真实 WASM/内容动态生成 Ed25519 密钥，覆盖：

- 正确签名 + 哈希 allowlist → `loaded/verified`；
- allowlist 哈希不匹配、未知密钥、密钥吊销、发布者吊销、未签名 required、manifest contentHash 篡改 → 全部失败；
- optional + allowUnsigned → `unsigned` 但可加载；
- optional + allowUnsigned=false → 拒绝；
- 环境变量解析：allowlist 哈希格式、默认 required、key 库、disabled、compat。

## 4. strict / compat 内容策略

### 4.1 strict（服务端默认）

`migratePluginContent(factory, allowedIds, 'strict')` 就地清理：

- 未授权/失败/禁用插件命名空间的建筑；
- 库存、流体、载荷、装备、矿脉储量/上限；
- 科技、已解锁配方、`researchProgress`、`recipeBonus`、`priority`；
- 模板条目（建筑清空配方、配方置 null）；
- `pluginData` 与 orphaned 键。

`allowedContentPluginIds()` 只返回当前 `diagnostic.status === 'loaded'` 的插件；`restoreState()` 开头先迁移，`sanitizeFactoryState()` 可单独调用并返回统计。

### 4.2 compat（单机旧存档默认）

不做任何删除，只禁用插件代码。旧存档里可能保留“建筑还在但不生产”的阶段二行为，用于平滑过渡。

### 4.3 内容装配排除

`server/main.ts` 的 `excludedPackIds/excludedPackDirs` 现在同时包含：

- allowlist 未列出的插件；
- strict 下 `FACTORY_DISABLED_PLUGINS` 对应的插件。

因此 strict 下禁用插件不会进入 `ContentIndex`，也不会在旧存档迁移后留下可建造的幽灵内容。`compat` 只排除 allowlist，不排除 disabled。

### 4.4 验证

`pnpm smoke:plugin-content` 覆盖：

- strict + 已加载插件：建筑/库存保留；
- strict + disabled：建筑/库存/科技/配方/pluginData 移除；
- compat + disabled：旧内容保留；
- orphaned 键清理。

## 5. 示例插件重建

`pnpm plugin:build` 现在注入：

```bash
RUSTFLAGS='-C link-arg=--max-memory=16777216'
```

示例 `example-arc-furnace` 的新 WASM 为 49598 bytes，codeHash `2e1d546f9b1b45a8`；zip 12 文件 / 25693 bytes。`simHash` 更新为 `8a7dfaae88bcb914`，`uiHash` 保持 `ccd849ae4177afad`。

## 6. 已验证与未覆盖

已验证：

- `pnpm test` 全绿（含 trust/content 两个新 smoke）；
- `pnpm run build`、`pnpm run build:node-server` 通过；
- `pnpm smoke:plugin-worker` 通过（真实 Worker、读档、无限循环硬终止）；
- 浏览器实机：示例插件通过 Worker 加载，电弧熔炉面板与「紧急泄压」命令正常。

仍保留：

- Node 使用 `worker_threads`，不是独立子进程；没有 Wasmtime fuel/epoch 抢占。
- 同步宿主仍无法硬中断；只保留给测试/纯数据路径，生产入口默认 Worker。
- 浏览器 strict 内容策略尚未暴露设置页开关，单机默认 compat。
- iframe UI 仍是 sandbox + CSP，CPU 死循环不能硬中断；应视为不可信 UI。
- 没有插件市场、自动更新、在线密钥分发。

## 7. 回归命令

```bash
pnpm plugin:build
pnpm test
pnpm run build
pnpm run build:node-server
pnpm run smoke:plugin-worker
```

服务端官方部署建议：

```bash
FACTORY_PLUGIN_TRUST=required \
FACTORY_PLUGIN_TRUST_KEYS='{"release-2026":"..."}' \
FACTORY_PLUGIN_ALLOWLIST='example-arc-furnace@1.0.0#2e1d546f9b1b45a8#25d0b64c7a9a7004~release-2026' \
FACTORY_PLUGIN_CONTENT_POLICY=strict \
node server-dist/main.js
```
