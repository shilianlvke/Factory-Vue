/**
 * 服务端入口
 *
 * 用法：
 *   pnpm build:server && node server-dist/main.js
 *
 * 环境变量：
 *   PORT=25122            监听端口
 *   HOST=0.0.0.0          监听地址
 *   STATIC_DIR=docs       前端构建产物目录
 *   DATA_DIR=data         存档目录（world.json）
 *   GAME_SPEED=1          游戏速度倍率
 *   NPC_COUNT=200         新建世界时的 NPC 星球数（已废弃，NPC 已下线）
 *   VISIBILITY=public     public | full
 *   LOCALE=zh-CN          默认语言
 *   COMMAND_RATE_LIMIT=30       每秒每人命令上限
 *   TICK_MS=1000          tick 间隔
 *   AUTOSAVE_MS=30000     自动存档间隔
 *   FACTORY_DISABLED_PLUGINS=a,b  兼容别名：strict 内容策略下同时禁用代码与内容
 *   FACTORY_PLUGIN_ALLOWLIST=a,b  非空时只允许列表内插件（官方房间；未列出插件的内容也会排除）
 *   FACTORY_PLUGIN_ALLOWLIST 可写 JSON 或 id@version#codeHash#contentHash~publisherKeyId
 *   FACTORY_PLUGIN_TRUST=required|optional|off  默认有 allowlist 时 required，否则 optional
 *   FACTORY_PLUGIN_TRUST_KEYS={"keyId":"base64url-ed25519-public-key"}
 *   FACTORY_ALLOW_UNSIGNED=1      仅本地/受信任环境允许无签名插件
 *   FACTORY_PLUGIN_CONTENT_POLICY=strict|compat  默认 strict；compat 仅用于旧存档兼容
 *   FACTORY_SAFE_MODE=1   只加载纯数据插件，禁用所有 WASM 行为
 */
import { networkInterfaces } from 'node:os'
import { resolve } from 'node:path'
import type { Locale } from '@/locales'
import { startServer } from './app'
import { setRouteMode } from '@/config/routeMode'
import type { VisibilityMode } from '@/core/protocol'
import { loadServerContent } from './contentNode'
import { readPluginDirectoryPackages } from './pluginNode'
import { parseServerPluginPolicy } from './pluginPolicy'
import { createNodeSandbox } from './pluginSandboxNode'
import { setActiveContent } from '@/content/active'
import { setActivePlugins } from '@/plugins/active'
import { PluginSupervisor } from '@/plugins/supervisor'

const env = process.env
// 航线距离口径：legacy（默认）/ v2（方案 C）
setRouteMode(env.ROUTE_DISTANCE_MODE)

// 插件包先于内容装配读取：allowlist 不仅要禁用代码，还要把未授权插件的
// pack.json 数据排除在全局 ContentIndex 之外，避免其物品/配方/建筑继续影响官方房间。
const pluginPolicy = parseServerPluginPolicy(env)
const pluginAllowlist = pluginPolicy.allowlistIds
const modsDir = resolve(env.CONTENT_DIR ?? 'mods')
const allPluginPackages = readPluginDirectoryPackages(modsDir)
const pluginPackages = allPluginPackages.filter(
  pkg => pluginAllowlist.length === 0 || pluginAllowlist.includes(pkg.manifest.id)
)
const allowlistExcludedIds = pluginAllowlist.length === 0
  ? []
  : allPluginPackages
      .filter(pkg => !pluginAllowlist.includes(pkg.manifest.id))
      .flatMap(pkg => [pkg.manifest.id, pkg.content?.manifest.id].filter((id): id is string => Boolean(id)))
const allowlistExcludedDirs = pluginAllowlist.length === 0
  ? []
  : allPluginPackages
      .filter(pkg => !pluginAllowlist.includes(pkg.manifest.id))
      .map(pkg => pkg.dirName)
      .filter((name): name is string => Boolean(name))
// 兼容别名 FACTORY_DISABLED_PLUGINS 在 strict 内容策略下必须同时移除内容；
// compat 模式保留旧行为：只禁用代码，存档和内容仍按旧版本读取。
const disabledContentIds = pluginPolicy.contentPolicy === 'strict'
  ? allPluginPackages
      .filter(pkg => pluginPolicy.disabledPlugins.includes(pkg.manifest.id))
      .flatMap(pkg => [pkg.manifest.id, pkg.content?.manifest.id].filter((id): id is string => Boolean(id)))
  : []
const disabledContentDirs = pluginPolicy.contentPolicy === 'strict'
  ? allPluginPackages
      .filter(pkg => pluginPolicy.disabledPlugins.includes(pkg.manifest.id))
      .map(pkg => pkg.dirName)
      .filter((name): name is string => Boolean(name))
  : []
const excludedPackIds = [...new Set([...allowlistExcludedIds, ...disabledContentIds])]
const excludedPackDirs = [...new Set([...allowlistExcludedDirs, ...disabledContentDirs])]

// 内容包必须在任何游戏逻辑/存档读取之前装配。
const loadedContent = loadServerContent({ contentDir: modsDir, excludePackIds: excludedPackIds, excludeDirs: excludedPackDirs })
setActiveContent(loadedContent.index)
console.log(`[content] 已加载内容包：${loadedContent.packs.map(pack => `${pack.id}@${pack.version}`).join(', ')}（hash=${loadedContent.index.hash}）`)
if (loadedContent.packs.length === 1) {
  console.warn('[content] 未发现 mods/ 内容包，服务端只加载了 core；客户端安装插件后会出现 content mismatch')
}
if (excludedPackIds.length > 0) {
  console.log(`[content] 已排除插件内容：${excludedPackIds.join(', ')}（allowlist/disabled，content=${pluginPolicy.contentPolicy}）`)
}

// 插件在内容之后、世界状态读取之前加载；坏插件只禁用自己。
// FACTORY_PLUGIN_ALLOWLIST 非空时作为官方房间白名单：未列出插件不进入服务端模拟。
if (pluginAllowlist.length > 0) {
  console.log(`[plugin] allowlist 已启用：${pluginAllowlist.join(', ')}（trust=${pluginPolicy.trust.mode}，content=${pluginPolicy.contentPolicy}）`)
}
const pluginSupervisor = await PluginSupervisor.create(pluginPackages, {
  content: loadedContent.index,
  gameVersion: '2.0.0',
  source: 'server',
  safeMode: env.FACTORY_SAFE_MODE === '1',
  disabledPlugins: pluginPolicy.disabledPlugins,
  trust: pluginPolicy.trust,
  contentPolicy: pluginPolicy.contentPolicy,
  sandboxFactory: () => createNodeSandbox()
})
setActivePlugins(pluginSupervisor)
const pluginErrors = pluginSupervisor.errorsList()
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
const visibility = (env.VISIBILITY === 'full' ? 'full' : 'public') as VisibilityMode

const running = await startServer({
  port,
  host: env.HOST ?? '0.0.0.0',
  staticDir: resolve(env.STATIC_DIR ?? 'docs'),
  dataDir: resolve(env.DATA_DIR ?? 'data'),
  visibility,
  gameSpeed: num(env.GAME_SPEED, 1),
  locale: (env.LOCALE ?? 'zh-CN') as Locale,
  commandRateLimit: num(env.COMMAND_RATE_LIMIT, 30),
  tickMs: num(env.TICK_MS, 1000),
  autosaveMs: num(env.AUTOSAVE_MS, 30_000)
})

console.log('=======================================')
console.log('Factorio Vue TS 联机服务已启动')
console.log(`本地访问:   http://localhost:${running.port}`)
console.log(`局域网访问: http://${lanAddress()}:${running.port}`)
console.log(`WebSocket:  ws://localhost:${running.port}/ws`)
console.log(`健康检查:   http://localhost:${running.port}/health`)
console.log(`可见性模式: ${visibility}`)
console.log('=======================================')

let shuttingDown = false
const shutdown = async (signal: string): Promise<void> => {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`\n[server] 收到 ${signal}，正在保存并退出…`)
  try {
    await running.close()
  } finally {
    process.exit(0)
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))
