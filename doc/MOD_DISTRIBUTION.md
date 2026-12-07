# 模组分发、同步与上传（C3）

本文描述玩家加入模组服时如何自动同步内容包/插件，以及管理员如何上传、审核、启用、回滚与 pin 版本。

## 1. 设计边界

- **默认不静默下载**：客户端只有在用户确认后才会下载模组包（P-25 的默认策略）。
- **服务端是版本权威**：`/api/mods/manifest` 返回当前已加载模组的版本与 zip SHA-256；
  客户端下载后必须复核哈希，再走与手动导入完全相同的 IndexedDB 安装与内容校验。
- **旧服务端兼容**：没有 `/api/mods/*` 的服务器，客户端预检失败后直接连接，保持原有行为。
- **启停/回滚需要重启**：与现有 `disabledMods` / `disabledPlugins` 语义一致，
  上传或切换版本只改磁盘，重启服务端后才会重新装配内容与插件。

## 2. 玩家侧流程

1. 点击「连接服务器」后，客户端请求 `GET /api/mods/manifest`；
2. 对比服务端 `content.packs` / 插件清单与本地已安装包：
   - 缺少或版本不同 → 加入下载列表；
   - 本地多余且服务端未加载 → 提示将禁用；
   - 服务端已加载但没有可分发包 → 明确提示无法自动同步；
3. 弹出「服务器模组同步」确认框，列出将下载/禁用的包与体积；
4. 用户确认后：
   - 禁用多余内容包；
   - 逐个下载 zip，校验 `X-Mod-Sha256` 与本地计算的 SHA-256；
   - 调用现有导入流程安装到 IndexedDB；
5. 安装完成后刷新页面，重新装配内容与插件，再次连接即可通过握手。

取消不会下载任何内容，也不会修改本地已安装包（禁用动作只在确认后发生）。

## 3. 下载接口

### `GET /api/mods/manifest`

公开只读接口，返回：

```json
{
  "generatedAt": 0,
  "content": { "hash": "sha256…", "packs": [{ "id": "example", "version": "1.0.0" }] },
  "plugins": { "simHash": "…", "uiHash": "…", "items": [{ "id": "…", "version": "…", "codeHash": "…" }] },
  "packages": [
    {
      "id": "example-arc-furnace",
      "name": "Example Arc Furnace",
      "version": "1.0.0",
      "kind": "plugin",
      "fileName": "example-arc-furnace-1.0.0.zip",
      "sha256": "…",
      "bytes": 12345
    }
  ],
  "warnings": []
}
```

模组目录内容变化后最多 5 秒内刷新（内存缓存）；管理员操作会主动清缓存。

### `GET /api/mods/download?id=<id>&version=<version>`

返回 `application/zip`，并带：

- `X-Mod-Id` / `X-Mod-Version` / `X-Mod-Sha256`
- `Content-Disposition: attachment; filename="<id>-<version>.zip"`

非法 id 返回 400，未找到或版本不符返回 404。

## 4. 后台管理

后台「模组」页新增：

| 操作 | 接口 | 说明 |
| --- | --- | --- |
| 上传 | `POST /api/mods/upload`（`application/zip`） | 校验后写入 `data/mod-staging/<uploadId>/`，进入待审核区 |
| 待审核 | `GET /api/mods/staged` | 返回 id/version/类型/哈希/文件清单 |
| 启用 | `POST /api/mods/staged/<uploadId>/enable` | 旧版本先备份到 `data/mod-backups/<id>/`，再复制到 `mods/<id>` |
| 备份列表 | `GET /api/mods/backups?id=<id>` | 按时间倒序 |
| 回滚 | `POST /api/mods/<id>/rollback` | 可指定 `backupId`，默认最新；当前版本同样先备份 |
| Pin | `POST /api/mods/<id>/pin` | `{ version }` 固定分发版本；`null` 取消 |

Pin 规则：pin 存在时，清单不再下发其他版本，启用不同版本会被拒绝（409 `version_pinned`）。
Pin 只约束分发与启用，不会热切换已加载版本。

### 上传校验

- zip 大小 ≤ 32 MB、文件数 ≤ 512、解压后 ≤ 64 MB；
- 拒绝绝对路径与 `..`；
- 必须包含 `pack.json` 和/或 `manifest.json`，且 id/version 合法；
- 同时存在时 id 必须一致；
- `pack.json` 声明的 `content`/`locales` 文件、插件 `entry`/UI 入口必须存在；
- 插件 `manifest.codeHash`（64 位 SHA-256）必须与包内 WASM 一致。

## 5. 签名策略（P-25 待确认）

默认只做传输完整性校验（zip SHA-256）。设置以下环境变量后，清单会附带 Ed25519 签名：

```bash
FACTORY_MOD_SIGNING_KEY=<base64url PKCS#8 Ed25519 私钥>
FACTORY_MOD_KEY_ID=<keyId>
```

响应中的 `signature.publicKey` 与签名同源，只能证明清单未被中间人替换，
**不能作为官方信任锚**。正式签名/密钥分发/官方服与社区服策略仍需业务确认。

## 6. 测试

```bash
pnpm run smoke:mods
```

覆盖：清单内容 hash、下载包哈希、浏览器 zip 解析与内容 hash 复现、
两个客户端成功握手 + 缺插件客户端被拒绝、缺失/版本不一致/多余包同步计划、
路径穿越与 codeHash 不符的恶意包拒绝、暂存/启用/备份/回滚/pin。
