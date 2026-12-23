/**
 * 服务端入口
 *
 * 用法：
 *   pnpm build:node-server && node server-dist/main.js
 *   首次创建新宇宙时单独执行 node server-dist/main.js --init-world
 *
 * 环境变量：
 *   PORT=25122            监听端口
 *   HOST=0.0.0.0          监听地址
 *   STATIC_DIR=docs       前端构建产物目录
 *   DATA_DIR=data         配置、密钥与备份目录
 *   GAME_SPEED=1          游戏速度倍率
 *   NPC_COUNT=200         新建世界时的 NPC 星球数（已废弃，NPC 已下线）
 *   VISIBILITY=public     public | full
 *   LOCALE=zh-CN          默认语言
 *   COMMAND_RATE_LIMIT=30       每秒每人命令上限
 *   TICK_MS=1000          tick 间隔
 *   AUTOSAVE_MS=30000     自动存档间隔
 *   ACCOUNT_TOKEN_TTL_DAYS=30   登录令牌有效期（天）；每次使用滑动续期
 *   FACTORY_DISABLED_PLUGINS=a,b  同时禁用这些插件的代码与内容
 *   FACTORY_PLUGIN_ALLOWLIST=a,b  非空时只允许列表内插件（官方房间；未列出插件的内容也会排除）
 *   FACTORY_PLUGIN_ALLOWLIST 可写 JSON 或 id@version#codeHash#contentHash~publisherKeyId
 *   FACTORY_PLUGIN_TRUST=required|optional|off  默认有 allowlist 时 required，否则 optional
 *   FACTORY_PLUGIN_TRUST_KEYS={"keyId":"base64url-ed25519-public-key"}
 *   FACTORY_ALLOW_UNSIGNED=1      仅本地/受信任环境允许无签名插件
 *   FACTORY_SAFE_MODE=1   只加载纯数据插件，禁用所有 WASM 行为
 *   FACTORY_CONTENT_ALLOWLIST=id@version#sha256,...  非空时只加载哈希匹配的内容包
 *   FACTORY_CONTENT_ALLOWED_ASSETS=https://cdn.example/  允许的外部资源前缀（逗号分隔）
 *   ADMIN_ENABLED=1       是否启动独立后台（默认 1）
 *   ADMIN_PORT=25123      后台管理端口（必须与游戏端口不同）
 *   ADMIN_HOST=127.0.0.1  后台监听地址；默认仅回环，远程访问必须显式配置
 *   ADMIN_PASSWORD=...    后台管理密码（≥8 位）；缺省时首次启动生成随机密码并打印一次
 *   ADMIN_TOTP_SECRET=... 可选：base32 TOTP 密钥；配置后后台登录需要动态码
 *   ADMIN_TRUSTED_PROXIES=127.0.0.1,::1  可选：受信任反向代理地址列表（逗号分隔）；
 *                         只有来自这些地址的 X-Forwarded-For 会被采信
 *   TRUSTED_PROXIES=127.0.0.1,::1  可选：游戏注册入口的受信任反向代理；
 *                         只有这些来源的 X-Forwarded-For 会用于发行区解析
 *   GEOIP_DB_PATH=data/GeoLite2-Country.mmdb  可选：MaxMind GeoLite2-Country 数据库；
 *                         缺失时注册发行区回退 2e00（geo_db_miss）
 *   GEOIP_AUTO_UPDATE=1   可选：数据库缺失/损坏时启动期自动从镜像拉取（默认 1；0 关闭）
 *   GEOIP_MIRROR_URL=https://cdn.jsdelivr.net/npm/geolite2-country@1.0.6/GeoLite2-Country.mmdb.gz
 *                         可选：覆盖自动拉取的镜像地址（gzip mmdb）
 *   GEOIP_FETCH_TIMEOUT_MS=15000  可选：自动拉取超时，超出后降级 2e00 继续启动
 */
import { networkInterfaces } from 'node:os'
import { resolve } from 'node:path'
import { openDatabase } from './db/pool'
import { worldRepository } from './db/repository'
import { initializeCoordinateKeys } from './registry'
import { createState } from './state'
import { acquireServerLock } from './lock'
import { startServer } from './app'
import { loadServerContent, parseContentAllowlist } from './contentNode'
import { readPluginDirectoryPackages } from './pluginNode'
import { readModDirectoryEntries } from './modCatalog'
import { parseServerPluginPolicy } from './pluginPolicy'
import { createNodeSandbox } from './pluginSandboxNode'
import { contentMetaOf, setActiveContent } from '@/content/active'
import { setActivePlugins } from '@/plugins/active'
import { createGameContext } from '@/core/context'
import { PluginSupervisor } from '@/plugins/supervisor'
import { ADMIN_DEFAULT_HOST, canStartRemoteAdmin, loadServerConfig } from './config'
import { appendAudit } from './audit'
import { startAdminServer } from './admin/adminServer'
import type { RunningAdminServer } from './admin/adminServer'
import { AdminDomainService } from './admin/adminDomain'
import { ADMIN_PASSWORD_MIN_LENGTH, hasStoredAdminCredential } from './admin/adminAuth'
import { CatalogStore } from './progression/catalogStore'
import { ProgressionAdminService } from './progression/adminService'
import { LeaderboardService } from './progression/leaderboardService'
import { setActiveProgressionCatalog } from '@/logic/progression/runtime'
import { logEvent, metrics } from './observability'

const env = process.env
// Worker 默认继承进程环境，启动插件前移除数据库口令。
const databasePassword = env.PGPASSWORD
delete env.PGPASSWORD

/* --------------------------- 进程级异常兜底 --------------------------- */

/** 启动完成后的优雅退出句柄；启动期发生致命错误时直接以非零码退出。 */
let fatalHandler: ((kind: string, error: unknown) => void) | null = null

const logFatal = (kind: string, error: unknown): void => {
  const payload = {
    level: 'fatal',
    kind,
    at: new Date().toISOString(),
    message: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : undefined
  }
  console.error(JSON.stringify(payload))
}

process.on('uncaughtException', error => {
  logFatal('uncaughtException', error)
  if (fatalHandler) fatalHandler('uncaughtException', error)
  else process.exit(1)
})
process.on('unhandledRejection', reason => {
  logFatal('unhandledRejection', reason)
  if (fatalHandler) fatalHandler('unhandledRejection', reason)
  else process.exit(1)
})

const splitList = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map(item => item.trim())
    .filter(Boolean)

const dataDir = resolve(env.DATA_DIR ?? 'data')
// 联机配置：默认值 ← 环境变量 ← data/server-config.json（后台可改）
const config = loadServerConfig(dataDir, env)

// 插件包先于内容装配读取：allowlist 不仅要禁用代码，还要把未授权插件的
// pack.json 数据排除在全局 ContentIndex 之外，避免其物品/配方/建筑继续影响官方房间。
const pluginPolicy = parseServerPluginPolicy(env, { disabledPlugins: config.get().disabledPlugins })
const pluginAllowlist = pluginPolicy.allowlistIds
const modsDir = resolve(env.CONTENT_DIR ?? 'mods')
const allPluginPackages = readPluginDirectoryPackages(modsDir)
const pluginPackages = allPluginPackages.filter(
  pkg => pluginAllowlist.length === 0 || pluginAllowlist.includes(pkg.manifest.id)
)
const allowlistExcludedIds =
  pluginAllowlist.length === 0
    ? []
    : allPluginPackages
        .filter(pkg => !pluginAllowlist.includes(pkg.manifest.id))
        .flatMap(pkg => [pkg.manifest.id, pkg.content?.manifest.id].filter((id): id is string => Boolean(id)))
const allowlistExcludedDirs =
  pluginAllowlist.length === 0
    ? []
    : allPluginPackages
        .filter(pkg => !pluginAllowlist.includes(pkg.manifest.id))
        .map(pkg => pkg.dirName)
        .filter((name): name is string => Boolean(name))
// 禁用插件的代码与内容必须一起移除，避免“插件已禁用但建筑还在跑”。
const disabledContentIds = allPluginPackages
  .filter(pkg => pluginPolicy.disabledPlugins.includes(pkg.manifest.id))
  .flatMap(pkg => [pkg.manifest.id, pkg.content?.manifest.id].filter((id): id is string => Boolean(id)))
const disabledContentDirs = allPluginPackages
  .filter(pkg => pluginPolicy.disabledPlugins.includes(pkg.manifest.id))
  .map(pkg => pkg.dirName)
  .filter((name): name is string => Boolean(name))
// 后台按模组 ID / 目录名禁用内容包（重启生效）
const adminDisabledMods = config.get().disabledMods
const adminDisabledEntries = readModDirectoryEntries(modsDir).filter(
  entry => adminDisabledMods.includes(entry.id) || adminDisabledMods.includes(entry.dirName)
)
const adminDisabledIds = [
  ...allPluginPackages
    .filter(
      pkg =>
        adminDisabledMods.includes(pkg.manifest.id) ||
        adminDisabledMods.includes(pkg.dirName ?? '') ||
        (pkg.content ? adminDisabledMods.includes(pkg.content.manifest.id) : false)
    )
    .flatMap(pkg => [pkg.manifest.id, pkg.content?.manifest.id].filter((id): id is string => Boolean(id))),
  ...adminDisabledEntries.map(entry => entry.id)
]
const adminDisabledDirs = [
  ...allPluginPackages
    .filter(
      pkg =>
        adminDisabledMods.includes(pkg.manifest.id) ||
        adminDisabledMods.includes(pkg.dirName ?? '') ||
        (pkg.content ? adminDisabledMods.includes(pkg.content.manifest.id) : false)
    )
    .map(pkg => pkg.dirName)
    .filter((name): name is string => Boolean(name)),
  ...adminDisabledEntries.map(entry => entry.dirName)
]
const excludedPackIds = [...new Set([...allowlistExcludedIds, ...disabledContentIds, ...adminDisabledIds])]
const excludedPackDirs = [...new Set([...allowlistExcludedDirs, ...disabledContentDirs, ...adminDisabledDirs])]

// 内容包必须在任何游戏逻辑/存档读取之前装配。
const contentAllowlistRaw = env.FACTORY_CONTENT_ALLOWLIST
const contentAllowlist = parseContentAllowlist(contentAllowlistRaw)
if ((contentAllowlistRaw ?? '').trim() && contentAllowlist.length === 0) {
  console.error('[content] FACTORY_CONTENT_ALLOWLIST 格式非法（示例：id@1.0.0#sha256），拒绝启动避免误放行')
  process.exit(1)
}
const loadedContent = loadServerContent({
  contentDir: modsDir,
  excludePackIds: excludedPackIds,
  excludeDirs: excludedPackDirs,
  allowedPackHashes: contentAllowlist,
  allowedExternalAssets: splitList(env.FACTORY_CONTENT_ALLOWED_ASSETS)
})
setActiveContent(loadedContent.index)
console.log(
  `[content] 已加载内容包：${loadedContent.packs.map(pack => `${pack.id}@${pack.version}`).join(', ')}（hash=${loadedContent.index.hash}）`
)
if (loadedContent.packs.length === 1) {
  console.warn('[content] 未发现 mods/ 内容包，服务端只加载了 core；客户端安装插件后会出现 content mismatch')
}
if (excludedPackIds.length > 0) {
  console.log(`[content] 已排除插件内容：${excludedPackIds.join(', ')}（allowlist/disabled）`)
}

// 插件在内容之后、世界状态读取之前加载；坏插件只禁用自己。
// FACTORY_PLUGIN_ALLOWLIST 非空时作为官方房间白名单：未列出插件不进入服务端模拟。
if (pluginAllowlist.length > 0) {
  console.log(`[plugin] allowlist 已启用：${pluginAllowlist.join(', ')}（trust=${pluginPolicy.trust.mode}）`)
}
const pluginSupervisor = await PluginSupervisor.create(pluginPackages, {
  content: loadedContent.index,
  gameVersion: '2.0.0',
  source: 'server',
  safeMode: env.FACTORY_SAFE_MODE === '1' || config.get().safeMode,
  disabledPlugins: pluginPolicy.disabledPlugins,
  trust: pluginPolicy.trust,
  sandboxFactory: () => createNodeSandbox()
})
setActivePlugins(pluginSupervisor)
// 服务端显式上下文：Room/tick/存档/后台都从这里读取内容与插件，不再依赖进程级单例。
const gameContext = createGameContext({ content: loadedContent.index, plugins: pluginSupervisor })
const pluginErrors = pluginSupervisor.errorsList()
metrics.inc('pluginStartupErrors', pluginErrors.length)
console.log(
  `[plugin] 已加载 ${pluginSupervisor.pluginIds().length} 个插件，simHash=${pluginSupervisor.simHash}` +
    (pluginErrors.length ? `，${pluginErrors.length} 个错误` : '')
)
for (const error of pluginErrors) console.warn(`[plugin] ${error}`)

const num = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

const lanAddress = (): string => {
  const nets = networkInterfaces()
  for (const list of Object.values(nets)) {
    for (const net of list ?? []) {
      if (net.family === 'IPv4' && !net.internal) return net.address
    }
  }
  return 'localhost'
}

const port = num(env.PORT, 25122)
const visibility = config.get().visibility

// 进度 Catalog 必须在接受连接前装配：服务端判定与下发的定义保持一致
const progressionStore = new CatalogStore({ dataDir, logger: message => console.warn(message) })
await progressionStore.init()
setActiveProgressionCatalog(progressionStore.publishedCatalog)

const universeId = env.UNIVERSE_ID?.trim() || 'default'
const database = await openDatabase(
  universeId,
  error => {
    console.error('[db] 写锁失效，停止服务', error.message)
    process.exit(1)
  },
  databasePassword
)
if (process.argv.includes('--init-world')) {
  const lock = acquireServerLock(dataDir)
  try {
    if (!env.UNIVERSE_ID?.trim()) throw new Error('显式初始化必须指定 UNIVERSE_ID')
    await worldRepository(database, gameContext).initialize(() =>
      createState({
        universeId,
        context: gameContext,
        gameSpeed: config.get().gameSpeed,
        locale: config.get().locale,
        coordinateKeys: initializeCoordinateKeys(env, resolve(dataDir, 'keys/coordinates.json'))
      })
    )
    console.log('[db] 新宇宙已初始化')
  } finally {
    lock.release()
    await database.close()
    pluginSupervisor.dispose()
  }
  process.exit(0)
}
const running = await startServer({
  database,
  universeId,
  port,
  host: env.HOST ?? '0.0.0.0',
  staticDir: resolve(env.STATIC_DIR ?? 'docs'),
  dataDir,
  contentDir: modsDir,
  visibility,
  gameSpeed: config.get().gameSpeed,
  locale: config.get().locale,
  commandRateLimit: config.get().commandRateLimit,
  tickMs: config.get().tickMs,
  autosaveMs: config.get().autosaveMs,
  config,
  context: gameContext,
  accountTokenTtlMs: Math.max(1, num(env.ACCOUNT_TOKEN_TTL_DAYS, 30)) * 24 * 60 * 60_000,
  trustedProxies: splitList(env.TRUSTED_PROXIES),
  geoIpDbPath: env.GEOIP_DB_PATH ? resolve(env.GEOIP_DB_PATH) : undefined,
  geoIpAutoFetch: env.GEOIP_AUTO_UPDATE !== '0',
  geoIpSourceUrl: env.GEOIP_MIRROR_URL?.trim() || undefined,
  geoIpFetchTimeoutMs: num(env.GEOIP_FETCH_TIMEOUT_MS, 15_000),
  audit: event => {
    appendAudit(dataDir, 'system', event)
  }
}).catch(async error => {
  await database.close()
  pluginSupervisor.dispose()
  throw error
})

// ----------------------------- 独立后台管理 -----------------------------
let admin: RunningAdminServer | null = null
let adminHost = ADMIN_DEFAULT_HOST
if (env.ADMIN_ENABLED !== '0') {
  const adminPort = num(env.ADMIN_PORT, 25123)
  adminHost = (env.ADMIN_HOST ?? ADMIN_DEFAULT_HOST).trim() || ADMIN_DEFAULT_HOST
  const explicitPassword = (env.ADMIN_PASSWORD ?? '').trim()
  if (adminPort === running.port) {
    console.error(`[admin] ADMIN_PORT=${adminPort} 与游戏端口相同，已跳过后台启动；请换一个端口`)
  } else if (
    !canStartRemoteAdmin({
      host: adminHost,
      hasExplicitPassword: explicitPassword.length >= ADMIN_PASSWORD_MIN_LENGTH,
      hasStoredCredential: hasStoredAdminCredential(dataDir)
    })
  ) {
    logEvent('error', 'admin.remote_refused', { host: adminHost })
    console.error(
      `[admin] 拒绝在非回环地址 ${adminHost} 启动后台：未设置 ADMIN_PASSWORD（≥${ADMIN_PASSWORD_MIN_LENGTH} 位）且没有 data/admin.json。`
    )
    console.error('[admin] 请显式设置强密码，或改用 ADMIN_HOST=127.0.0.1 并通过 SSH 隧道 / 受信任反向代理访问。')
  } else {
    try {
      const adminDomain = new AdminDomainService(running.room, running.room.accounts, running.room.state)
      const leaderboard = new LeaderboardService({ domain: adminDomain })
      const progression = new ProgressionAdminService({
        store: progressionStore,
        domain: adminDomain,
        onPublish: catalog => {
          setActiveProgressionCatalog(catalog)
          running.broadcastProgression()
        },
        onRollback: catalog => {
          setActiveProgressionCatalog(catalog)
          running.broadcastProgression()
        }
      })
      admin = await startAdminServer({
        database,
        operations: running.operations,
        port: adminPort,
        host: adminHost,
        dataDir,
        adminPassword: env.ADMIN_PASSWORD,
        trustedProxies: splitList(env.ADMIN_TRUSTED_PROXIES),
        totpSecret: env.ADMIN_TOTP_SECRET,
        context: {
          dataDir,
          serverPort: running.port,
          startedAt: Date.now(),
          contentDir: modsDir,
          staticDir: resolve(env.STATIC_DIR ?? 'docs'),
          domain: adminDomain,
          progression,
          leaderboard,
          config: running.config,
          mail: running.mail,
          content: () => contentMetaOf(gameContext.content),
          plugins: () => gameContext.plugins?.diagnostics() ?? [],
          pluginSimHash: () => gameContext.plugins?.simHash ?? ''
        }
      })
    } catch (error) {
      console.error('[admin] 后台管理启动失败（游戏服务不受影响）', error)
    }
  }
}

logEvent('info', 'server.started', {
  port: running.port,
  adminPort: admin?.port ?? null,
  adminHost,
  contentHash: loadedContent.index.hash,
  plugins: pluginSupervisor.pluginIds().length,
  pluginErrors: pluginErrors.length
})

console.log('=======================================')
console.log('Factorio Vue TS 联机服务已启动')
console.log(`本地访问:   http://localhost:${running.port}`)
console.log(`局域网访问: http://${lanAddress()}:${running.port}`)
console.log(`WebSocket:  ws://localhost:${running.port}/ws`)
console.log(`健康检查:   http://localhost:${running.port}/health`)
console.log(`可见性模式: ${running.config.get().visibility}`)
console.log(
  `注册模式:   ${running.config.get().registrationMode}（账号上限 ${running.config.get().maxAccounts || '不限'}）`
)
console.log(
  `GeoIP:      ${
    running.geoIp.ready
      ? `${running.geoIp.version}（${running.geoIp.source === 'downloaded' ? '启动时自动拉取' : '本地已有'}）`
      : '未加载（发行区回退 2e00）'
  }`
)
if ((env.HOST ?? '').includes(':') && env.HOST !== '::') {
  console.warn('[server] HOST 仅监听 IPv6，注册入口要求 IPv4；请改用 0.0.0.0 或双栈 ::')
}
if (admin) {
  const adminDisplayHost = adminHost === '0.0.0.0' || adminHost === '::' ? lanAddress() : adminHost
  console.log(`后台管理:   http://${adminDisplayHost}:${admin.port}/`)
  console.log(
    `后台监听:   ${adminHost}${adminHost === ADMIN_DEFAULT_HOST ? '（仅本机可访问；远程请显式设置 ADMIN_HOST）' : ''}`
  )
  if (admin.generatedPassword) {
    console.log(`后台初始密码: ${admin.generatedPassword}`)
    console.log('（首次部署随机生成；已写入 data/admin.json，请登录后立即修改，或用 ADMIN_PASSWORD 覆盖）')
  }
}
console.log('=======================================')

let shuttingDown = false
const shutdown = async (signal: string, exitCode = 0): Promise<void> => {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`\n[server] 收到 ${signal}，正在保存并退出…`)
  try {
    if (admin) await admin.close()
    await running.close()
  } catch (error) {
    console.error('[server] 退出前保存失败', error)
    exitCode = exitCode === 0 ? 1 : exitCode
  } finally {
    process.exit(exitCode)
  }
}

// 启动完成后接管进程级异常：记录结构化错误并尽力保存后退出
fatalHandler = (kind, _error) => {
  void shutdown(kind, 1)
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))
