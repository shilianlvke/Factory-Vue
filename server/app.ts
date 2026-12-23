/**
 * 服务端启动器
 *
 * 单进程同时提供：
 * - 静态资源（docs/，即前端构建产物）
 * - WebSocket 游戏协议（/ws）
 * - 运维接口（/health、/api/info）
 * - 世界 tick 与自动存档
 */

import type { Database } from './db/pool'
import { worldRepository } from './db/repository'
import { afterCommit, operationQueue, requestSave, type OperationQueue } from './db/operations'
import http from 'node:http'
import { join } from 'node:path'
import type { WebSocket } from 'ws'
import { WebSocketServer } from 'ws'
import { contentMetaOf } from '@/content/active'
import { defaultGameContext, type GameContext } from '@/core/context'
import type { AccountProfile, ClientMessage, ServerMessage, VisibilityMode } from '@/core/protocol'
import { PROTOCOL_VERSION } from '@/core/protocol'
import type { Locale } from '@/locales'
import { isLocale } from '@/locales'
import { activeProgressionCatalog } from '@/logic/progression/runtime'
import type { AccountAuditEvent } from './accounts'
import { normalizeEmail, sanitizeName } from './accounts'
import type { OnlineConfig } from './config'
import { ServerConfigStore } from './config'
import { applySecurityHeaders, createStaticHandler, sendJson } from './http'
import { acquireServerLock } from './lock'
import { MailService } from './mail/mailService'
import { buildModManifest, normalizeModDownload } from './modDistribution'
import { logEvent, metrics, renderMetrics } from './observability'
import { RegionBinder } from './regions/binder'
import { resolveClientAddresses } from './regions/clientIp'
import type { GeoIpSource } from './regions/geoip'
import { openGeoIp } from './regions/geoip'
import { regionDisplayName } from './regions/types'
import { loadCoordinateKeyRing, ephemeralCoordinateKeyRing } from './registry'
import type { ClientConnection } from './room'
import { Room } from './room'
import { createState } from './state'

export interface StartOptions {
  port?: number
  host?: string
  /** 前端构建产物目录 */
  staticDir: string
  database?: Database
  /** 配置和密钥目录，纯内存测试不传。 */
  dataDir?: string
  /** 当前世界所属宇宙；用于注册表与重建备份命名 */
  universeId?: string
  visibility?: VisibilityMode
  gameSpeed?: number
  locale?: Locale
  /** 每秒命令上限 */
  commandRateLimit?: number
  /** tick 间隔（毫秒） */
  tickMs?: number
  /** 自动存档间隔（毫秒） */
  autosaveMs?: number
  /** 新账号是否强制邮箱验证；不传时读 EMAIL_VERIFICATION */
  requireEmailVerification?: boolean
  /** 关闭静态资源服务（测试用） */
  serveStatic?: boolean
  /** 联机运行时配置；不传时按上方选项构造内存配置 */
  config?: ServerConfigStore
  /** 账号审计（后台日志） */
  audit?: (event: AccountAuditEvent) => void
  /** 登录令牌有效期（毫秒）；不传使用默认 30 天 */
  accountTokenTtlMs?: number
  /** 显式内容/插件上下文；未提供时回退进程级单例（迁移期兼容） */
  context?: GameContext
  /** 模组分发根目录；默认 CONTENT_DIR 或 mods */
  contentDir?: string
  /** 邮件服务；测试可注入 dryRun / 自定义配置 */
  mail?: MailService
  /** 受信任反向代理（IP 或 CIDR）；只有这些来源的 X-Forwarded-For 会被采信 */
  trustedProxies?: string[]
  /** GeoLite2-Country.mmdb 路径；默认使用 dataDir/GeoLite2-Country.mmdb */
  geoIpDbPath?: string
  /** 数据库缺失时是否从镜像自动拉取；默认关闭，由服务入口按 GEOIP_AUTO_UPDATE 开启 */
  geoIpAutoFetch?: boolean
  /** 覆盖镜像地址（gzip mmdb） */
  geoIpSourceUrl?: string
  /** 自动拉取超时（毫秒） */
  geoIpFetchTimeoutMs?: number
}

export interface RunningServer {
  autosave: () => Promise<void>
  operations: OperationQueue
  port: number
  room: Room
  config: ServerConfigStore
  /** 官方发件邮箱与验证码服务（后台接口共用同一个实例） */
  mail: MailService
  /** 发行区 GeoIP 状态（诊断用） */
  geoIp: { ready: boolean; version: string; source: GeoIpSource }
  close: () => Promise<void>
  /** 维护窗口发布后向所有在线连接广播新 Catalog */
  broadcastProgression: () => void
}

/** 到达会话允许的消息：模板、候选、落位、邀请码、账号与心跳 */
const ARRIVAL_SESSION_MESSAGES = new Set<ClientMessage['t']>([
  'ping',
  'account',
  'template.list',
  'template.preview',
  'template.custom.save',
  'template.custom.delete',
  'template.share.create',
  'template.share.revoke',
  'template.share.import',
  'homeworld.candidates',
  'homeworld.claim',
  'invite.resolve',
  'invite.claim'
])

const readJsonBody = async (req: http.IncomingMessage, limit: number): Promise<unknown> => {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > limit) {
      const error = new Error('body_too_large') as Error & { status?: number }
      error.status = 413
      throw error
    }
    chunks.push(buffer)
  }
  if (chunks.length === 0) return null
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
}

export const startServer = async (options: StartOptions): Promise<RunningServer> => {
  if (Boolean(options.dataDir) !== Boolean(options.database)) throw new Error('持久化启动必须同时提供数据库和密钥目录')
  const repository = options.database
    ? worldRepository(options.database, options.context ?? defaultGameContext())
    : null
  const context = options.context ?? defaultGameContext()
  const coordinateKeys = options.dataDir
    ? loadCoordinateKeyRing(process.env, join(options.dataDir, 'keys', 'coordinates.json'))
    : ephemeralCoordinateKeyRing(process.env)

  const config =
    options.config ??
    new ServerConfigStore({
      gameSpeed: options.gameSpeed,
      visibility: options.visibility,
      locale: options.locale,
      commandRateLimit: options.commandRateLimit,
      tickMs: options.tickMs,
      autosaveMs: options.autosaveMs,
      // 环境变量供容器/测试显式关闭强制邮箱注册；不设置时保持默认开启
      requireEmailVerification:
        options.requireEmailVerification ?? (process.env.EMAIL_VERIFICATION === '0' ? false : undefined)
    })
  const initialConfig: OnlineConfig = { ...config.get() }

  const universeId = options.universeId ?? process.env.UNIVERSE_ID ?? 'default'
  if (options.database && options.database.universeId !== universeId) throw new Error('宇宙写锁与配置不符')
  const state = repository
    ? await repository.load(coordinateKeys)
    : createState({
        universeId,
        gameSpeed: initialConfig.gameSpeed,
        locale: initialConfig.locale,
        context,
        coordinateKeys
      })
  if (repository) {
    console.log(`[server] 读取存档：${Object.keys(state.players).length} 名玩家`)
    const activeContent = contentMetaOf(context.content)
    if (state.content && state.content.hash !== activeContent.hash) {
      console.warn(
        `[content] 存档内容 hash=${state.content.hash} 与当前 hash=${activeContent.hash} 不一致，按当前内容包继续`
      )
    }
    state.content = activeContent
    state.gameSpeed = initialConfig.gameSpeed
  }
  state.universeId = universeId

  const geoIpDbPath =
    options.geoIpDbPath ?? (options.dataDir ? join(options.dataDir, 'GeoLite2-Country.mmdb') : undefined)
  const geoIpResult = await openGeoIp({
    dbPath: geoIpDbPath,
    autoFetch: options.geoIpAutoFetch ?? false,
    sourceUrl: options.geoIpSourceUrl,
    timeoutMs: options.geoIpFetchTimeoutMs
  })
  if (geoIpResult.warning) console.warn(`[geoip] ${geoIpResult.warning}`)
  else console.log(`[geoip] 已加载 ${geoIpResult.provider.version}（${geoIpResult.source}）`)
  const regionBinder = new RegionBinder(state, geoIpResult.provider)
  const trustedProxies = options.trustedProxies ?? []
  const resolveRegistrationIp = (req: http.IncomingMessage) =>
    resolveClientAddresses({
      socketAddress: req.socket.remoteAddress,
      forwardedFor: req.headers['x-forwarded-for'],
      trustedProxies
    })

  // 注册前发行区预检：按连接地址限流，避免被用于批量探测/耗尽动态区段
  const regionPreviewHits = new Map<string, { count: number; resetAt: number }>()
  const allowRegionPreview = (address?: string): boolean => {
    const key = address || 'unknown'
    const now = Date.now()
    const hit = regionPreviewHits.get(key)
    if (!hit || hit.resetAt <= now) {
      regionPreviewHits.set(key, { count: 1, resetAt: now + 60_000 })
      return true
    }
    if (hit.count >= 30) return false
    hit.count += 1
    return true
  }

  // 待复核纠偏：每账号只有一次，按连接地址限流，避免被用来试探不同出口 IP 的发行区
  const regionRebindHits = new Map<string, { count: number; resetAt: number }>()
  const allowRegionRebind = (address?: string): boolean => {
    const key = address || 'unknown'
    const now = Date.now()
    const hit = regionRebindHits.get(key)
    if (!hit || hit.resetAt <= now) {
      regionRebindHits.set(key, { count: 1, resetAt: now + 60_000 })
      return true
    }
    if (hit.count >= 5) return false
    hit.count += 1
    return true
  }

  // 自助删除在线角色：不可撤销，按连接地址限流，避免令牌泄露后被反复利用
  const characterDeleteHits = new Map<string, { count: number; resetAt: number }>()
  const allowCharacterDelete = (address?: string): boolean => {
    const key = address || 'unknown'
    const now = Date.now()
    const hit = characterDeleteHits.get(key)
    if (!hit || hit.resetAt <= now) {
      characterDeleteHits.set(key, { count: 1, resetAt: now + 60_000 })
      return true
    }
    if (hit.count >= 3) return false
    hit.count += 1
    return true
  }

  // 同一数据目录只允许一个进程；陈旧锁会在 acquireServerLock 内自动接管。
  const lock = options.dataDir ? acquireServerLock(options.dataDir) : null
  const mail = options.mail ?? new MailService({ dataDir: options.dataDir ?? null })
  const room = new Room(state, {
    loadPassword: repository?.loadPassword,
    config,
    dataDir: options.dataDir,
    audit: options.audit,
    accountTokenTtlMs: options.accountTokenTtlMs,
    context,
    mail,
    regionBinder
  })
  const save = async () => {
    if (!repository) return
    const started = Date.now()
    const generation = room.saveGeneration
    const dirty = room.consumeDirtyPlayers()
    try {
      await repository.save(state)
      room.markClean(generation)
      metrics.observeSave(true, Date.now() - started)
    } catch (error) {
      room.restoreDirtyPlayers(dirty)
      metrics.observeSave(false, Date.now() - started)
      throw error
    }
  }
  const operations = operationQueue(save, error => {
    console.error('[db] 当前操作失败，停止接单', error)
    if (repository) void close().catch(error => console.error('[db] 停服失败', error))
  })
  await room.settleServerRestart().catch(error => {
    lock?.release()
    throw error
  })

  // 配置热更新：配置本身由 ServerConfigStore 保存，Room 只同步世界状态与账号策略
  const unsubscribeConfig = config.onChange(() => room.applyOnlineConfig())

  // 预加载默认语言（报告文案需要）
  await room.ensureTranslator(state.locale).catch(error => {
    lock?.release()
    throw error
  })

  const staticHandler = options.serveStatic === false ? null : createStaticHandler(options.staticDir)

  /** 解析请求路径；畸形 URL 返回 null，由调用方回 400，不向事件循环抛出异常 */
  const pathnameOf = (rawUrl: string | undefined): string | null => {
    try {
      return new URL(rawUrl ?? '/', 'http://localhost').pathname
    } catch {
      return null
    }
  }

  const handleRequest = async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
    applySecurityHeaders(res)
    const pathname = pathnameOf(req.url)
    if (pathname === null) {
      sendJson(res, 400, { error: 'bad_request' })
      return
    }

    // 非 Upgrade 请求访问 /ws 时给出明确状态，避免被 SPA 回退成 200 index.html
    if (pathname === '/ws') {
      res.statusCode = 426
      res.setHeader('Upgrade', 'websocket')
      res.setHeader('Connection', 'Upgrade')
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      res.end('WebSocket endpoint: connect with ws:// or wss://')
      return
    }

    if (pathname === '/health') {
      sendJson(res, 200, {
        ok: true,
        tick: room.tickCount,
        online: room.onlineCount,
        players: room.playerCount,
        uptime: Math.floor(process.uptime())
      })
      return
    }

    if (pathname === '/api/server-info') {
      const cfg = config.get()
      const body = JSON.stringify({
        protocolVersion: PROTOCOL_VERSION,
        motd: cfg.motd,
        registrationMode: cfg.registrationMode,
        maxAccounts: cfg.maxAccounts,
        emailVerification: {
          required: cfg.requireEmailVerification,
          available: mail.ready(),
          codeTtlSec: mail.verification.codeTtlSeconds,
          cooldownSec: mail.verification.cooldownSeconds
        },
        content: contentMetaOf(context.content),
        online: room.onlineCount,
        players: room.playerCount
      })
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.setHeader('Content-Length', Buffer.byteLength(body))
      // 登录页可能从其它源的静态站点访问，只开放只读公开信息
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Cache-Control', 'no-store')
      res.end(body)
      return
    }

    if (pathname === '/api/account/login') {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
      res.setHeader('Cache-Control', 'no-store')
      if (req.method === 'OPTIONS') {
        res.statusCode = 204
        res.end()
        return
      }
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'method_not_allowed' })
        return
      }
      try {
        const body = (await readJsonBody(req, 8 * 1024)) as {
          identifier?: unknown
          password?: unknown
        } | null
        const identifier = typeof body?.identifier === 'string' ? body.identifier.trim() : ''
        const password = typeof body?.password === 'string' ? body.password : ''
        if (!identifier || !password) {
          sendJson(res, 400, { ok: false, error: 'invalid_request' })
          return
        }
        // 登录页同时签发当前会话令牌，后续只读查询无需再次提交密码。
        const byEmail = identifier.includes('@') ? room.accounts.findByEmail(identifier) : undefined
        const existing = byEmail ?? room.accounts.findByName(identifier)
        if (!existing) {
          sendJson(res, 401, { ok: false, error: 'invalid_credentials' })
          return
        }
        const result = await room.accounts.authenticate({
          name: existing.name,
          email: existing.email,
          password,
          address: req.socket.remoteAddress
        })
        if (!result.ok || result.isNew) {
          sendJson(res, !result.ok && result.error === 'too_many_attempts' ? 429 : 401, {
            ok: false,
            error: result.ok ? 'invalid_credentials' : result.error
          })
          return
        }
        sendJson(res, 200, { ok: true, account: result.summary, token: result.token })
      } catch (error) {
        const status = (error as { status?: number } | null)?.status
        if (status === 413) {
          sendJson(res, 413, { ok: false, error: 'body_too_large' })
        } else {
          sendJson(res, 400, { ok: false, error: 'invalid_request' })
        }
      }
      return
    }

    if (pathname === '/api/account/region/preview') {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
      res.setHeader('Cache-Control', 'no-store')
      if (req.method === 'OPTIONS') {
        res.statusCode = 204
        res.end()
        return
      }
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'method_not_allowed' })
        return
      }
      if (!allowRegionPreview(req.socket.remoteAddress)) {
        sendJson(res, 429, { ok: false, error: 'RATE_LIMITED' })
        return
      }
      const binding = regionBinder.preview(resolveRegistrationIp(req))
      sendJson(res, 200, {
        ok: true,
        region: {
          code: binding.regionCode,
          name: regionDisplayName(binding.regionCode, binding.registrationCountry),
          ...(binding.registrationCountry ? { country: binding.registrationCountry } : {}),
          confidence: binding.geoConfidence,
          needsReview: Boolean(binding.needsReview),
          fallbackReason: binding.fallbackReason
        }
      })
      return
    }

    if (pathname === '/api/account/region/rebind') {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      res.setHeader('Cache-Control', 'no-store')
      if (req.method === 'OPTIONS') {
        res.statusCode = 204
        res.end()
        return
      }
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'method_not_allowed' })
        return
      }
      if (!allowRegionRebind(req.socket.remoteAddress)) {
        sendJson(res, 429, { ok: false, error: 'RATE_LIMITED' })
        return
      }
      const authorization = req.headers.authorization
      const token =
        typeof authorization === 'string' && authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : ''
      const account = token ? room.accounts.findAccountByToken(token) : undefined
      if (!account) {
        sendJson(res, 401, { ok: false, error: 'unauthorized' })
        return
      }
      const result = room.accounts.rebindRegion(account.id, resolveRegistrationIp(req))
      if (!result.ok) {
        sendJson(res, result.error === 'not_found' ? 404 : 409, { ok: false, error: result.error })
        return
      }
      room.persistNow()
      sendJson(res, 200, { ok: true, account: result.account, message: result.message })
      return
    }

    if (pathname === '/api/account/character/delete') {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      res.setHeader('Cache-Control', 'no-store')
      if (req.method === 'OPTIONS') {
        res.statusCode = 204
        res.end()
        return
      }
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'method_not_allowed' })
        return
      }
      if (!allowCharacterDelete(req.socket.remoteAddress)) {
        sendJson(res, 429, { ok: false, error: 'RATE_LIMITED' })
        return
      }
      const authorization = req.headers.authorization
      const token =
        typeof authorization === 'string' && authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : ''
      const account = token ? room.accounts.findAccountByToken(token) : undefined
      if (!account) {
        sendJson(res, 401, { ok: false, error: 'unauthorized' })
        return
      }
      let body: { universeId?: unknown; confirm?: unknown } | null = null
      try {
        body = (await readJsonBody(req, 8 * 1024)) as { universeId?: unknown; confirm?: unknown } | null
      } catch {
        sendJson(res, 400, { ok: false, error: 'invalid_request' })
        return
      }
      const universeId = typeof body?.universeId === 'string' ? body.universeId : ''
      if (universeId && universeId !== state.universeId) {
        sendJson(res, 409, { ok: false, error: 'universe_mismatch' })
        return
      }
      const result = room.deleteCharacter(account.id, typeof body?.confirm === 'string' ? body.confirm : '')
      if (!result.ok) {
        const status =
          result.error === 'account_not_found' || result.error === 'character_not_found'
            ? 404
            : result.error === 'account_disabled'
              ? 403
              : 409
        sendJson(res, status, { ok: false, error: result.error })
        return
      }
      sendJson(res, 200, {
        ok: true,
        universeId: state.universeId,
        releasedPlanets: result.releasedPlanets,
        marketOrders: result.orders,
        invites: result.invites
      })
      return
    }

    if (pathname === '/api/account/register') {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
      res.setHeader('Cache-Control', 'no-store')
      if (req.method === 'OPTIONS') {
        res.statusCode = 204
        res.end()
        return
      }
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'method_not_allowed' })
        return
      }
      try {
        const body = (await readJsonBody(req, 256 * 1024)) as {
          name?: unknown
          email?: unknown
          password?: unknown
          emailTicket?: unknown
          locale?: unknown
          profile?: unknown
        } | null
        const rawName = typeof body?.name === 'string' ? body.name.trim() : ''
        const name = sanitizeName(rawName)
        const email = normalizeEmail(typeof body?.email === 'string' ? body.email : '')
        const password = typeof body?.password === 'string' ? body.password : ''
        const emailTicket = typeof body?.emailTicket === 'string' ? body.emailTicket : ''
        if (!rawName || !email || !password) {
          sendJson(res, 400, { ok: false, error: 'invalid_request' })
          return
        }
        // 注册入口只允许创建新账号，不能借注册接口登录已有账号
        if (room.accounts.findByName(name)) {
          sendJson(res, 409, { ok: false, error: 'name_taken' })
          return
        }
        if (room.accounts.findByEmail(email)) {
          sendJson(res, 409, { ok: false, error: 'email_taken' })
          return
        }
        const result = await room.accounts.authenticate({
          name,
          email,
          emailTicket,
          password,
          locale: isLocale(body?.locale) ? body.locale : config.get().locale,
          profile:
            body?.profile && typeof body.profile === 'object' ? (body.profile as Partial<AccountProfile>) : undefined,
          address: req.socket.remoteAddress,
          registrationIp: resolveRegistrationIp(req)
        })
        if (!result.ok) {
          const status =
            result.error === 'email_taken' || result.error === 'name_taken'
              ? 409
              : result.error === 'registration_closed'
                ? 403
                : result.error === 'too_many_attempts'
                  ? 429
                  : result.error === 'email_verification_unavailable'
                    ? 503
                    : 400
          sendJson(res, status, { ok: false, error: result.error })
          return
        }
        // 理论上竞态才会走到这里：同一呼号/邮箱刚好被另一请求创建
        if (!result.isNew) {
          sendJson(res, 409, { ok: false, error: room.accounts.findByName(name) ? 'name_taken' : 'email_taken' })
          return
        }
        room.persistNow()
        sendJson(res, 200, {
          ok: true,
          account: result.summary,
          token: result.token
        })
      } catch (error) {
        const status = (error as { status?: number } | null)?.status
        if (status === 413) {
          sendJson(res, 413, { ok: false, error: 'body_too_large' })
        } else {
          sendJson(res, 400, { ok: false, error: 'invalid_request' })
        }
      }
      return
    }

    if (pathname === '/api/account/email/policy' && req.method === 'GET') {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Cache-Control', 'no-store')
      sendJson(res, 200, {
        ok: true,
        required: config.get().requireEmailVerification,
        available: mail.ready(),
        codeTtlSec: mail.verification.codeTtlSeconds,
        cooldownSec: mail.verification.cooldownSeconds
      })
      return
    }

    if (
      pathname === '/api/account/email/code' ||
      pathname === '/api/account/email/verify' ||
      pathname === '/api/account/password/reset'
    ) {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
      res.setHeader('Cache-Control', 'no-store')
      if (req.method === 'OPTIONS') {
        res.statusCode = 204
        res.end()
        return
      }
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'method_not_allowed' })
        return
      }
      try {
        const body = (await readJsonBody(req, 8 * 1024)) as Record<string, unknown> | null
        const email = normalizeEmail(typeof body?.email === 'string' ? body.email : '')
        if (!email) {
          sendJson(res, 400, { ok: false, error: 'email_invalid' })
          return
        }

        if (pathname === '/api/account/email/code') {
          const purpose = body?.purpose === 'reset' ? 'reset' : body?.purpose === 'register' ? 'register' : ''
          if (!purpose) {
            sendJson(res, 400, { ok: false, error: 'invalid_request' })
            return
          }
          if (!mail.ready()) {
            sendJson(res, 503, { ok: false, error: 'mail_disabled' })
            return
          }
          const locale = isLocale(body?.locale) ? body.locale : config.get().locale
          let deliver = true
          if (purpose === 'register') {
            if (room.accounts.findByEmail(email)) {
              sendJson(res, 409, { ok: false, error: 'email_taken' })
              return
            }
          } else {
            // 忘记密码：只有已验证邮箱才真的发信；未知/未验证邮箱也返回 ok，避免枚举
            deliver = Boolean(room.accounts.findByEmail(email)?.emailVerifiedAt)
          }
          const result = await mail.requestCode(
            { email, purpose, address: req.socket.remoteAddress, locale },
            { deliver }
          )
          if (!result.ok) {
            const status =
              result.error === 'mail_disabled'
                ? 503
                : result.error === 'rate_limited' || result.error === 'daily_limit'
                  ? 429
                  : 502
            sendJson(res, status, {
              ok: false,
              error:
                result.error === 'mail_disabled' || result.error === 'daily_limit' || result.error === 'rate_limited'
                  ? result.error
                  : 'mail_send_failed',
              ...(result.retryAfterSec ? { retryAfterSec: result.retryAfterSec } : {})
            })
            return
          }
          sendJson(res, 200, {
            ok: true,
            maskedEmail: result.maskedEmail,
            cooldownSec: result.cooldownSec,
            expiresInSec: result.expiresInSec,
            ...(result.debugCode ? { debugCode: result.debugCode } : {})
          })
          return
        }

        if (pathname === '/api/account/email/verify') {
          const purpose = body?.purpose === 'reset' ? 'reset' : body?.purpose === 'register' ? 'register' : ''
          const code = typeof body?.code === 'string' ? body.code.trim() : ''
          if (!purpose || !/^\d{6}$/.test(code)) {
            sendJson(res, 400, { ok: false, error: 'invalid_request' })
            return
          }
          if (!mail.ready()) {
            sendJson(res, 503, { ok: false, error: 'mail_disabled' })
            return
          }
          const issued = mail.verification.verifyCode({ email, purpose, code })
          if (!issued.ok) {
            sendJson(res, 400, { ok: false, error: issued.error })
            return
          }
          sendJson(res, 200, { ok: true, ticket: issued.ticket, expiresAt: issued.expiresAt })
          return
        }

        // 忘记密码
        const ticket = typeof body?.ticket === 'string' ? body.ticket : ''
        const password = typeof body?.password === 'string' ? body.password : ''
        if (!ticket || !password) {
          sendJson(res, 400, { ok: false, error: 'invalid_request' })
          return
        }
        const reset = await room.accounts.resetPasswordByEmail({ email, ticket, password })
        if (!reset.ok) {
          sendJson(res, reset.error === 'account_disabled' ? 403 : 400, { ok: false, error: reset.error })
          return
        }
        // 密码重置后所有在线会话立即下线，避免旧令牌继续存活
        room.kick(reset.accountId, 'password_reset')
        room.persistNow()
        sendJson(res, 200, { ok: true })
        return
      } catch (error) {
        const status = (error as { status?: number } | null)?.status
        if (status === 413) {
          sendJson(res, 413, { ok: false, error: 'body_too_large' })
        } else {
          sendJson(res, 400, { ok: false, error: 'invalid_request' })
        }
        return
      }
    }

    if (
      pathname === '/api/world/arrival-state' &&
      (req.method === 'GET' || req.method === 'POST' || req.method === 'OPTIONS')
    ) {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      res.setHeader('Cache-Control', 'no-store')
      if (req.method === 'OPTIONS') {
        res.statusCode = 204
        res.end()
        return
      }
      let account: ReturnType<typeof room.accounts.findAccountByToken>
      if (req.method === 'GET') {
        const authorization = req.headers.authorization
        const token =
          typeof authorization === 'string' && authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : ''
        account = room.accounts.findAccountByToken(token)
      } else {
        // 浏览器切换账号后可能保留旧令牌；当前会话可直接用呼号与密码换取只读存档状态。
        try {
          const body = (await readJsonBody(req, 8 * 1024)) as { identifier?: unknown; password?: unknown } | null
          const identifier = typeof body?.identifier === 'string' ? body.identifier.trim() : ''
          const password = typeof body?.password === 'string' ? body.password : ''
          if (identifier && password) {
            const verified = await room.accounts.verifyCredentials({
              identifier,
              password,
              address: req.socket.remoteAddress
            })
            if (verified.ok) account = state.accounts[verified.account.id]
          }
        } catch (error) {
          const status = (error as { status?: number } | null)?.status
          sendJson(res, status === 413 ? 413 : 400, {
            ok: false,
            error: status === 413 ? 'body_too_large' : 'invalid_request'
          })
          return
        }
      }
      if (!account) {
        sendJson(res, 401, { ok: false, error: 'unauthorized' })
        return
      }
      const player = state.players[account.id]
      const spawn = account.profile?.spawns?.[universeId]
      sendJson(res, 200, {
        ok: true,
        accountId: account.id,
        callsign: account.name,
        // 已有 spawn 但玩家尚未建号时，仍视为已落户：再次接入会由 join 按 spawn 建首档。
        joined: Boolean((player && Object.keys(player.planets ?? {}).length > 0) || spawn),
        homeworld: account.profile?.homeworld ?? null
      })
      return
    }

    if (pathname === '/metrics') {
      const plugins = context.plugins?.diagnostics() ?? []
      const body = renderMetrics({
        online: room.onlineCount,
        players: room.playerCount,
        tick: room.tickCount,
        uptimeSeconds: Math.floor(process.uptime()),
        pluginErrors: plugins.filter(plugin => plugin.status === 'error').length,
        pluginTimeouts: plugins.filter(plugin => plugin.terminated).length,
        pluginBudgetSkips: plugins.reduce((sum, plugin) => sum + (plugin.skippedTicks ?? 0), 0),
        pluginCircuitBreaks: plugins.filter(plugin => plugin.circuitBroken).length
      })
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.end(body)
      return
    }

    if (pathname === '/api/mods/manifest' && req.method === 'GET') {
      const manifest = buildModManifest({
        contentDir: options.contentDir ?? process.env.CONTENT_DIR ?? 'mods',
        dataDir: options.dataDir ?? process.cwd(),
        content: contentMetaOf(context.content),
        plugins: context.plugins?.simulationPlugins() ?? [],
        simHash: context.plugins?.simHash,
        uiHash: context.plugins?.uiHash
      })
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.end(JSON.stringify(manifest))
      return
    }

    if (pathname === '/api/mods/download' && req.method === 'GET') {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const id = url.searchParams.get('id') ?? ''
      const version = url.searchParams.get('version') ?? undefined
      const found = normalizeModDownload(options.contentDir ?? process.env.CONTENT_DIR ?? 'mods', id, version)
      if (!found.ok) {
        sendJson(res, found.error === 'invalid_id' ? 400 : 404, { error: found.error })
        return
      }
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/zip')
      res.setHeader('Content-Length', found.zip.byteLength)
      res.setHeader('Content-Disposition', `attachment; filename="${found.info.fileName}"`)
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('X-Mod-Id', found.info.id)
      res.setHeader('X-Mod-Version', found.info.version)
      res.setHeader('X-Mod-Sha256', found.info.sha256)
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.end(Buffer.from(found.zip))
      return
    }

    if (pathname === '/api/info') {
      const cfg = config.get()
      sendJson(res, 200, {
        protocolVersion: PROTOCOL_VERSION,
        content: contentMetaOf(context.content),
        plugins: context.plugins?.simulationPlugins() ?? [],
        simHash: context.plugins?.simHash,
        gameSpeed: state.gameSpeed,
        visibility: room.visibility,
        locale: cfg.locale,
        registrationMode: cfg.registrationMode,
        maxAccounts: cfg.maxAccounts,
        motd: cfg.motd,
        players: room.playerCount,
        online: room.onlineCount
      })
      return
    }

    if (staticHandler) {
      staticHandler(req, res)
      return
    }

    sendJson(res, 404, { error: 'not found' })
  }

  const server = http.createServer((req, res) => {
    const task = pathnameOf(req.url)?.startsWith('/api/')
      ? operations.run(() => handleRequest(req, res), req.method === 'POST')
      : handleRequest(req, res)
    void task.catch(error => {
      // 兜底：任何未被 http.ts 消化的异常都不能冒泡到进程顶层
      console.error('[http] 请求处理失败', error)
      if (!res.headersSent) sendJson(res, 500, { error: 'internal_error' })
      else res.destroy()
    })
  })

  if (process.env.DEBUG_WS === '1') {
    server.on('upgrade', request => {
      console.log(
        `[ws] upgrade url=${request.url ?? ''} host=${request.headers.host ?? ''} ` +
          `upgrade=${request.headers.upgrade ?? ''} connection=${request.headers.connection ?? ''} ` +
          `remote=${request.socket.remoteAddress ?? ''}`
      )
    })
  }

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 256 * 1024 })

  wss.on('connection', (socket: WebSocket, request) => {
    if (process.env.DEBUG_WS === '1') {
      console.log(`[ws] connected url=${request.url ?? ''} remote=${request.socket.remoteAddress ?? ''}`)
    }
    let playerId: string | null = null
    /** 到达会话：账号存在但本宇宙未落户，游戏域消息一律拒绝 */
    let pendingArrival = false

    const connection: ClientConnection = {
      send: (message: ServerMessage) => {
        // 1 = OPEN
        if (socket.readyState === 1) {
          const body = JSON.stringify(message)
          afterCommit(() => {
            if (socket.readyState === 1) socket.send(body)
          })
        }
      },
      close: (reason?: string) => {
        try {
          afterCommit(() => socket.close(1000, reason))
        } catch {
          socket.terminate()
        }
      }
    }

    const sendError = (message: string): void => connection.send({ t: 'error', message })

    const handleMessage = async (raw: Buffer | string) => {
      let message: ClientMessage
      try {
        message = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8')) as ClientMessage
      } catch {
        sendError('invalid json')
        return
      }

      if (!message || typeof message !== 'object' || typeof (message as { t?: unknown }).t !== 'string') {
        sendError('invalid message')
        return
      }

      if (
        /^(hello$|account$|template\.(custom|share)\.|homeworld\.claim$|invite\.(create|claim|revoke)$|explore\.claim$|warp\.execute$)/.test(
          message.t
        )
      )
        requestSave()
      // 未登录：只接受 hello
      if (!playerId) {
        if (message.t !== 'hello') {
          sendError('hello required')
          return
        }
        if (message.protocolVersion !== PROTOCOL_VERSION) {
          sendError(`protocol mismatch: server=${PROTOCOL_VERSION}`)
          connection.close('protocol mismatch')
          return
        }

        const serverContent = contentMetaOf(context.content)
        // 哈希算法不一致时给出明确提示，避免被误报成“内容包不一致”
        if (message.hashAlgorithm && message.hashAlgorithm !== serverContent.hashAlgorithm) {
          sendError(`hash algorithm mismatch: server=${serverContent.hashAlgorithm}`)
          connection.close('hash algorithm mismatch')
          return
        }
        if (message.contentHash !== serverContent.hash) {
          const clientIds = new Set((message.contentPacks ?? []).map(pack => pack.id))
          const serverIds = new Set(serverContent.packs.map(pack => pack.id))
          const missing = serverContent.packs.filter(pack => !clientIds.has(pack.id)).map(pack => pack.id)
          const extra = (message.contentPacks ?? []).filter(pack => !serverIds.has(pack.id)).map(pack => pack.id)
          const detail = [
            missing.length ? `客户端缺少：${missing.join(', ')}` : '',
            extra.length ? `客户端多出：${extra.join(', ')}` : ''
          ]
            .filter(Boolean)
            .join('；')
          sendError(`content mismatch${detail ? `（${detail}）` : ''}`)
          connection.close('content mismatch')
          return
        }

        const serverPlugins = context.plugins
        if (serverPlugins && message.simHash !== serverPlugins.simHash) {
          const clientIds = new Set((message.plugins ?? []).map(plugin => plugin.id))
          const serverList = serverPlugins.simulationPlugins()
          const serverIds = new Set(serverList.map(plugin => plugin.id))
          const missing = serverList.filter(plugin => !clientIds.has(plugin.id)).map(plugin => plugin.id)
          const extra = (message.plugins ?? []).filter(plugin => !serverIds.has(plugin.id)).map(plugin => plugin.id)
          const detail = [
            missing.length ? `客户端缺少插件：${missing.join(', ')}` : '',
            extra.length ? `客户端多出插件：${extra.join(', ')}` : '',
            !missing.length && !extra.length ? '插件版本或代码哈希不一致' : ''
          ]
            .filter(Boolean)
            .join('；')
          sendError(`plugin mismatch${detail ? `（${detail}）` : ''}`)
          connection.close('plugin mismatch')
          return
        }

        try {
          const result = await room.join(
            {
              name: message.name,
              email: message.email,
              emailTicket: message.emailTicket,
              profile: message.profile,
              password: message.password,
              token: message.token,
              locale: message.locale,
              address: request.socket.remoteAddress,
              registrationIp: resolveRegistrationIp(request)
            },
            connection
          )
          if (!result.ok) {
            // auth:* 供客户端本地化提示
            sendError(`auth:${result.error}`)
            return
          }
          if ('pending' in result) {
            // 到达会话：账号已确认，但本宇宙还没有落位，只允许选模板/看候选/落位。
            playerId = result.account.id
            pendingArrival = true
            connection.send({
              t: 'welcome',
              protocolVersion: PROTOCOL_VERSION,
              playerId: result.account.id,
              token: result.token,
              tick: room.tickCount,
              serverTime: Date.now(),
              pending: true,
              universeId,
              account: result.accountSummary,
              motd: config.get().motd,
              content: serverContent
            })
            console.log(`[server] ${result.account.name}(${result.account.id}) 进入到达会话，等待落位`)
            return
          }
          playerId = result.player.id
          connection.send({
            t: 'welcome',
            protocolVersion: PROTOCOL_VERSION,
            playerId: result.player.id,
            token: result.token,
            tick: room.tickCount,
            serverTime: Date.now(),
            snapshot: result.snapshot,
            universeId,
            account: result.accountSummary,
            motd: config.get().motd,
            content: serverContent,
            progression: {
              revision: activeProgressionCatalog().revision,
              version: activeProgressionCatalog().version,
              source: 'server',
              catalog: activeProgressionCatalog()
            },
            plugins: serverPlugins
              ? {
                  simHash: serverPlugins.simHash,
                  uiHash: serverPlugins.uiHash,
                  plugins: serverPlugins.simulationPlugins()
                }
              : undefined
          })
          console.log(`[server] ${result.account.name}(${result.player.id}) 加入，在线 ${room.onlineCount} 人`)
        } catch (error) {
          console.error('[server] 加入失败', error)
          sendError('join failed')
        }
        return
      }

      // 已登录：命令 / 心跳 / 菜单暂停 / 账号管理
      if (pendingArrival && !ARRIVAL_SESSION_MESSAGES.has(message.t)) {
        // 还没落户：没有玩家、没有基地，游戏域指令一律不执行
        connection.send({ t: 'error', message: 'arrival pending: 请先完成母星落位' })
        return
      }
      if (message.t === 'market.status') {
        if (typeof message.marketId !== 'string' || !Number.isSafeInteger(message.seq)) return
        const receipt = state.marketReceipts?.[playerId]?.[message.marketId]
        connection.send(
          receipt?.ok
            ? { t: 'ack', seq: message.seq }
            : { t: 'reject', seq: message.seq, reason: receipt?.reason ?? '未找到成交回执，请核对资产' }
        )
      } else if (message.t === 'cmd') {
        if (
          typeof message.command?.type !== 'string' ||
          (message.marketId !== undefined && typeof message.marketId !== 'string')
        )
          return
        room.enqueueCommandFor(playerId, message.seq, message.command, message.marketId)
      } else if (message.t === 'template.list') {
        if (!Number.isSafeInteger(message.requestId)) return
        connection.send({
          t: 'template.list',
          requestId: message.requestId,
          ok: true,
          templates: room.templateList(playerId, message.scope === 'library' ? 'library' : 'homeworld')
        })
      } else if (message.t === 'template.preview') {
        if (!Number.isSafeInteger(message.requestId)) return
        if (typeof message.templateId !== 'string' || !message.templateId) {
          connection.send({
            t: 'template.preview',
            requestId: message.requestId,
            ok: false,
            error: 'TEMPLATE_NOT_FOUND'
          })
          return
        }
        const access = room.checkAccess('template.preview', playerId, request.socket.remoteAddress)
        if (!access.ok) {
          connection.send({
            t: 'template.preview',
            requestId: message.requestId,
            ok: false,
            error: 'RATE_LIMITED',
            retryAfterMs: access.retryAfterMs
          })
          return
        }
        const result = room.templatePreview(playerId, message.templateId, message.config, message.templateVersion)
        connection.send({
          t: 'template.preview',
          requestId: message.requestId,
          ...result
        })
      } else if (message.t === 'template.custom.save') {
        if (!Number.isSafeInteger(message.requestId)) return
        if (
          typeof message.name !== 'string' ||
          !message.name.trim() ||
          typeof message.baseTemplateId !== 'string' ||
          !message.baseTemplateId
        ) {
          connection.send({
            t: 'template.custom.save',
            requestId: message.requestId,
            ok: false,
            error: 'CUSTOM_TEMPLATE_INVALID'
          })
          return
        }
        const access = room.checkAccess('template.custom.save', playerId, request.socket.remoteAddress)
        if (!access.ok) {
          connection.send({
            t: 'template.custom.save',
            requestId: message.requestId,
            ok: false,
            error: 'RATE_LIMITED',
            retryAfterMs: access.retryAfterMs
          })
          return
        }
        const result = room.saveTemplate(playerId, {
          name: message.name,
          baseTemplateId: message.baseTemplateId,
          config: message.config
        })
        connection.send({
          t: 'template.custom.save',
          requestId: message.requestId,
          ...result
        })
      } else if (message.t === 'template.custom.delete') {
        if (!Number.isSafeInteger(message.requestId)) return
        const result = room.deleteTemplate(playerId, message.templateId)
        connection.send({
          t: 'template.custom.delete',
          requestId: message.requestId,
          ...result
        })
      } else if (message.t === 'template.share.create') {
        if (!Number.isSafeInteger(message.requestId)) return
        const access = room.checkAccess('template.share.create', playerId, request.socket.remoteAddress)
        if (!access.ok) {
          connection.send({
            t: 'template.share.create',
            requestId: message.requestId,
            ok: false,
            error: 'RATE_LIMITED',
            retryAfterMs: access.retryAfterMs
          })
          return
        }
        const result = room.shareTemplate(playerId, message.templateId)
        connection.send({
          t: 'template.share.create',
          requestId: message.requestId,
          ...result
        })
      } else if (message.t === 'template.share.revoke') {
        if (!Number.isSafeInteger(message.requestId)) return
        const result = room.revokeTemplateShare(playerId, message.templateId)
        connection.send({
          t: 'template.share.revoke',
          requestId: message.requestId,
          ...result
        })
      } else if (message.t === 'template.share.import') {
        if (!Number.isSafeInteger(message.requestId)) return
        const access = room.checkAccess('template.share.import', playerId, request.socket.remoteAddress)
        if (!access.ok) {
          connection.send({
            t: 'template.share.import',
            requestId: message.requestId,
            ok: false,
            error: 'RATE_LIMITED',
            retryAfterMs: access.retryAfterMs
          })
          return
        }
        const result = room.importTemplate(playerId, message.code, message.name)
        connection.send({
          t: 'template.share.import',
          requestId: message.requestId,
          ...result
        })
      } else if (message.t === 'homeworld.candidates') {
        if (!Number.isSafeInteger(message.requestId)) return
        if (typeof message.universeId !== 'string' || message.universeId !== universeId) {
          connection.send({
            t: 'homeworld.candidates',
            requestId: message.requestId,
            ok: false,
            error: 'CROSS_UNIVERSE_UNAVAILABLE'
          })
          return
        }
        if (typeof message.templateId !== 'string' || !message.templateId) {
          connection.send({
            t: 'homeworld.candidates',
            requestId: message.requestId,
            ok: false,
            error: 'TEMPLATE_NOT_FOUND'
          })
          return
        }
        const access = room.checkAccess('homeworld.candidates', playerId, request.socket.remoteAddress)
        if (!access.ok) {
          connection.send({
            t: 'homeworld.candidates',
            requestId: message.requestId,
            ok: false,
            error: 'RATE_LIMITED',
            retryAfterMs: access.retryAfterMs
          })
          return
        }
        const result = room.requestCandidates(playerId, universeId, {
          templateId: message.templateId,
          templateVersion: message.templateVersion,
          config: message.config,
          refresh: message.refresh,
          candidateId: message.candidateId
        })
        connection.send({
          t: 'homeworld.candidates',
          requestId: message.requestId,
          ...result
        })
      } else if (message.t === 'homeworld.claim') {
        if (!Number.isSafeInteger(message.requestId)) return
        if (typeof message.universeId !== 'string' || message.universeId !== universeId) {
          connection.send({
            t: 'homeworld.claim',
            requestId: message.requestId,
            ok: false,
            error: 'CROSS_UNIVERSE_UNAVAILABLE'
          })
          return
        }
        const access = room.checkAccess('homeworld.claim', playerId, request.socket.remoteAddress)
        if (!access.ok) {
          connection.send({
            t: 'homeworld.claim',
            requestId: message.requestId,
            ok: false,
            error: 'RATE_LIMITED',
            retryAfterMs: access.retryAfterMs
          })
          return
        }
        if (
          typeof message.candidateId !== 'string' ||
          !message.candidateId ||
          !Number.isSafeInteger(message.planetIndex)
        ) {
          const failure = room.recordAccessResult(
            'homeworld.claim',
            playerId,
            request.socket.remoteAddress,
            'failure',
            'CANDIDATE_INVALID',
            typeof message.candidateId === 'string' ? message.candidateId : ''
          )
          connection.send({
            t: 'homeworld.claim',
            requestId: message.requestId,
            ok: false,
            error: failure.ok ? 'CANDIDATE_INVALID' : 'RATE_LIMITED',
            ...(failure.ok ? {} : { retryAfterMs: failure.retryAfterMs })
          })
          return
        }
        const result = room.claimHomeworld(playerId, universeId, {
          candidateId: message.candidateId,
          planetIndex: message.planetIndex,
          requestId: message.requestId,
          claimId: typeof message.claimId === 'string' && message.claimId.trim() ? message.claimId.trim() : undefined,
          name: message.name
        })
        const claimFailure =
          !result.ok && ['CANDIDATE_INVALID', 'PLANET_NOT_FOUND', 'SATELLITE_NOT_SETTLEABLE'].includes(result.error)
        const accessResult = room.recordAccessResult(
          'homeworld.claim',
          playerId,
          request.socket.remoteAddress,
          result.ok ? 'success' : claimFailure ? 'failure' : 'neutral',
          result.ok ? 'OK' : result.error,
          message.candidateId
        )
        if (!accessResult.ok) {
          connection.send({
            t: 'homeworld.claim',
            requestId: message.requestId,
            ok: false,
            error: 'RATE_LIMITED',
            retryAfterMs: accessResult.retryAfterMs
          })
          return
        }
        connection.send({
          t: 'homeworld.claim',
          requestId: message.requestId,
          ...result
        })
      } else if (message.t === 'invite.create') {
        if (!Number.isSafeInteger(message.requestId)) return
        if (typeof message.universeId !== 'string' || message.universeId !== universeId) {
          connection.send({
            t: 'invite.create',
            requestId: message.requestId,
            ok: false,
            error: 'CROSS_UNIVERSE_UNAVAILABLE'
          })
          return
        }
        const access = room.checkAccess('invite.create', playerId, request.socket.remoteAddress)
        if (!access.ok) {
          connection.send({
            t: 'invite.create',
            requestId: message.requestId,
            ok: false,
            error: 'RATE_LIMITED',
            retryAfterMs: access.retryAfterMs
          })
          return
        }
        const result = room.createInvite(playerId, universeId, {
          ttlDays: message.ttlDays === 30 ? 30 : 7,
          maxUses: message.maxUses === 3 || message.maxUses === 5 ? message.maxUses : 1,
          note: typeof message.note === 'string' ? message.note : undefined
        })
        const accessResult = room.recordAccessResult(
          'invite.create',
          playerId,
          request.socket.remoteAddress,
          result.ok ? 'success' : 'failure',
          result.ok ? 'OK' : result.error
        )
        if (!accessResult.ok) {
          connection.send({
            t: 'invite.create',
            requestId: message.requestId,
            ok: false,
            error: 'RATE_LIMITED',
            retryAfterMs: accessResult.retryAfterMs
          })
          return
        }
        connection.send({
          t: 'invite.create',
          requestId: message.requestId,
          ...result
        })
      } else if (message.t === 'invite.list') {
        if (!Number.isSafeInteger(message.requestId)) return
        if (typeof message.universeId !== 'string' || message.universeId !== universeId) {
          connection.send({
            t: 'invite.list',
            requestId: message.requestId,
            ok: false,
            error: 'CROSS_UNIVERSE_UNAVAILABLE'
          })
          return
        }
        connection.send({
          t: 'invite.list',
          requestId: message.requestId,
          ok: true,
          invites: room.listInvites(playerId, universeId)
        })
      } else if (message.t === 'invite.revoke') {
        if (!Number.isSafeInteger(message.requestId)) return
        if (typeof message.code !== 'string' || !message.code) {
          connection.send({ t: 'invite.revoke', requestId: message.requestId, ok: false, error: 'INVITE_INVALID' })
          return
        }
        const result = room.revokeInvite(playerId, message.code)
        connection.send({
          t: 'invite.revoke',
          requestId: message.requestId,
          ...result
        })
      } else if (message.t === 'invite.resolve') {
        if (!Number.isSafeInteger(message.requestId)) return
        const code = typeof message.code === 'string' ? message.code : ''
        const access = room.checkAccess('invite.resolve', playerId, request.socket.remoteAddress)
        if (!access.ok) {
          connection.send({
            t: 'invite.resolve',
            requestId: message.requestId,
            ok: false,
            error: 'RATE_LIMITED',
            retryAfterMs: access.retryAfterMs
          })
          return
        }
        const result = room.resolveInvite(playerId, code, {
          refresh: message.refresh,
          candidateId: message.candidateId,
          config: message.config
        })
        const securityFailure =
          !result.ok &&
          ['INVITE_INVALID', 'CANDIDATE_INVALID', 'CANDIDATE_NOT_FOUND', 'CANDIDATE_EXPIRED'].includes(result.error)
        const accessResult = room.recordAccessResult(
          'invite.resolve',
          playerId,
          request.socket.remoteAddress,
          result.ok ? 'success' : securityFailure ? 'failure' : 'neutral',
          result.ok ? 'OK' : result.error,
          code
        )
        if (!accessResult.ok) {
          connection.send({
            t: 'invite.resolve',
            requestId: message.requestId,
            ok: false,
            error: 'RATE_LIMITED',
            retryAfterMs: accessResult.retryAfterMs
          })
          return
        }
        connection.send({
          t: 'invite.resolve',
          requestId: message.requestId,
          ...result
        })
      } else if (message.t === 'invite.claim') {
        if (!Number.isSafeInteger(message.requestId)) return
        if (typeof message.universeId !== 'string' || message.universeId !== universeId) {
          connection.send({
            t: 'invite.claim',
            requestId: message.requestId,
            ok: false,
            error: 'CROSS_UNIVERSE_UNAVAILABLE'
          })
          return
        }
        const access = room.checkAccess('invite.claim', playerId, request.socket.remoteAddress)
        if (!access.ok) {
          connection.send({
            t: 'invite.claim',
            requestId: message.requestId,
            ok: false,
            error: 'RATE_LIMITED',
            retryAfterMs: access.retryAfterMs
          })
          return
        }
        if (
          typeof message.code !== 'string' ||
          !message.code ||
          typeof message.candidateId !== 'string' ||
          !message.candidateId ||
          !Number.isSafeInteger(message.planetIndex)
        ) {
          const code = typeof message.code === 'string' ? message.code : ''
          const failure = room.recordAccessResult(
            'invite.claim',
            playerId,
            request.socket.remoteAddress,
            'failure',
            'INVITE_INVALID',
            code
          )
          connection.send({
            t: 'invite.claim',
            requestId: message.requestId,
            ok: false,
            error: failure.ok ? 'INVITE_INVALID' : 'RATE_LIMITED',
            ...(failure.ok ? {} : { retryAfterMs: failure.retryAfterMs })
          })
          return
        }
        const result = room.claimInvite(playerId, universeId, {
          code: message.code,
          candidateId: message.candidateId,
          planetIndex: message.planetIndex,
          requestId: message.requestId,
          claimId: typeof message.claimId === 'string' && message.claimId.trim() ? message.claimId.trim() : undefined,
          name: typeof message.name === 'string' ? message.name : undefined
        })
        const securityFailure =
          !result.ok &&
          [
            'INVITE_INVALID',
            'CANDIDATE_INVALID',
            'CANDIDATE_NOT_FOUND',
            'CANDIDATE_EXPIRED',
            'PLANET_NOT_FOUND',
            'SATELLITE_NOT_SETTLEABLE'
          ].includes(result.error)
        const accessResult = room.recordAccessResult(
          'invite.claim',
          playerId,
          request.socket.remoteAddress,
          result.ok ? 'success' : securityFailure ? 'failure' : 'neutral',
          result.ok ? 'OK' : result.error,
          message.code
        )
        if (!accessResult.ok) {
          connection.send({
            t: 'invite.claim',
            requestId: message.requestId,
            ok: false,
            error: 'RATE_LIMITED',
            retryAfterMs: accessResult.retryAfterMs
          })
          return
        }
        connection.send({
          t: 'invite.claim',
          requestId: message.requestId,
          ...result
        })
      } else if (message.t === 'explore.candidates' || message.t === 'explore.claim') {
        if (!Number.isSafeInteger(message.requestId)) return
        const access = room.checkAccess('explore', playerId, request.socket.remoteAddress)
        if (!access.ok) {
          connection.send({
            t: message.t,
            requestId: message.requestId,
            ok: false,
            error: 'RATE_LIMITED',
            retryAfterMs: access.retryAfterMs
          })
          return
        }
        if (message.universeId !== universeId) {
          connection.send({
            t: message.t,
            requestId: message.requestId,
            ok: false,
            error: 'CROSS_UNIVERSE_UNAVAILABLE'
          })
          return
        }
        if (message.t === 'explore.candidates') {
          if (!Number.isSafeInteger(message.nonce) || message.nonce < 0) {
            connection.send({ t: message.t, requestId: message.requestId, ok: false, error: 'INVALID_REQUEST' })
            return
          }
          const result = room.exploreCandidates(playerId, universeId, message.nonce)
          connection.send({
            ...(result ?? { ok: false, error: 'PLAYER_REQUIRED' }),
            t: message.t,
            requestId: message.requestId
          })
          return
        }
        if (typeof message.candidateId !== 'string' || !message.candidateId) {
          connection.send({ t: message.t, requestId: message.requestId, ok: false, error: 'INVALID_REQUEST' })
          return
        }
        const result = room.exploreClaim(playerId, universeId, message.candidateId)
        connection.send({
          ...(result ?? { ok: false, error: 'PLAYER_REQUIRED' }),
          t: message.t,
          requestId: message.requestId
        })
      } else if (message.t === 'starmap.local' || message.t === 'starmap.system') {
        if (!Number.isSafeInteger(message.requestId)) return
        const access = room.checkAccess('starmap', playerId, request.socket.remoteAddress)
        if (!access.ok) {
          connection.send({
            t: message.t,
            requestId: message.requestId,
            ok: false,
            error: 'RATE_LIMITED',
            retryAfterMs: access.retryAfterMs
          })
          return
        }
        if (
          message.universeId !== universeId ||
          !Number.isInteger(message.region) ||
          message.region < 0 ||
          message.region > 0xffff
        ) {
          connection.send({
            t: message.t,
            requestId: message.requestId,
            ok: false,
            error: 'CROSS_UNIVERSE_UNAVAILABLE'
          })
          return
        }
        if (message.t === 'starmap.local') {
          const result = room.starmapLocal(playerId, universeId, message.region)
          connection.send({
            ...(result ?? { ok: false, error: 'PLAYER_REQUIRED' }),
            t: 'starmap.local',
            requestId: message.requestId
          })
          return
        }
        const parseId = (value: unknown): bigint | null => {
          if (typeof value !== 'string' || !/^[0-9]{1,32}$/.test(value)) return null
          try {
            const id = BigInt(value)
            return id > 0n ? id : null
          } catch {
            return null
          }
        }
        const galaxy = parseId(message.galaxy)
        const system = parseId(message.system)
        if (!galaxy || !system) {
          connection.send({ t: 'starmap.system', requestId: message.requestId, ok: false, error: 'INVALID_COORDINATE' })
          return
        }
        const result = room.starmapSystem(playerId, universeId, message.region, galaxy, system)
        connection.send({
          ...(result ?? { ok: false, error: 'PLAYER_REQUIRED' }),
          t: 'starmap.system',
          requestId: message.requestId
        })
      } else if (message.t === 'warp.plan' || message.t === 'warp.execute') {
        if (!Number.isSafeInteger(message.requestId)) return
        const access = room.checkAccess('warp', playerId, request.socket.remoteAddress)
        if (!access.ok) {
          connection.send({
            t: message.t,
            requestId: message.requestId,
            ok: false,
            error: 'RATE_LIMITED',
            retryAfterMs: access.retryAfterMs
          })
          return
        }
        if (
          message.universeId !== universeId ||
          !Number.isInteger(message.region) ||
          message.region < 0 ||
          message.region > 0xffff ||
          typeof message.system !== 'string' ||
          !/^[0-9]{1,20}$/.test(message.system)
        ) {
          connection.send({ t: message.t, requestId: message.requestId, ok: false, error: 'INVALID_COORDINATE' })
          return
        }
        const result =
          message.t === 'warp.plan'
            ? room.warpPlan(playerId, universeId, message.region, message.system, message.requestId)
            : room.warpExecute(playerId, universeId, message.region, message.system, message.requestId)
        connection.send({
          ...(result ?? { ok: false, error: 'PLAYER_REQUIRED' }),
          t: message.t,
          requestId: message.requestId
        })
      } else if (message.t === 'site.self') {
        if (!Number.isSafeInteger(message.requestId)) return
        const access = room.checkAccess('site.self', playerId, request.socket.remoteAddress)
        if (!access.ok) {
          connection.send({
            t: 'site.self',
            requestId: message.requestId,
            position: null,
            error: 'RATE_LIMITED',
            retryAfterMs: access.retryAfterMs
          })
          return
        }
        const site = room.selfSiteDetails(playerId)
        const accessResult = room.recordAccessResult(
          'site.self',
          playerId,
          request.socket.remoteAddress,
          site ? 'success' : 'failure',
          site ? 'OK' : 'SITE_UNAVAILABLE'
        )
        if (!accessResult.ok) {
          connection.send({
            t: 'site.self',
            requestId: message.requestId,
            position: null,
            error: 'RATE_LIMITED',
            retryAfterMs: accessResult.retryAfterMs
          })
          return
        }
        connection.send({
          t: 'site.self',
          requestId: message.requestId,
          position: site?.position ?? null,
          ...(site ? {} : { error: 'SITE_UNAVAILABLE' as const }),
          ...(site?.coordinate ? { coordinate: site.coordinate } : {})
        })
      } else if (message.t === 'visit.grant') {
        if (!Number.isSafeInteger(message.requestId)) return
        const access = room.checkAccess('visit.grant', playerId, request.socket.remoteAddress)
        if (!access.ok) {
          connection.send({
            t: 'visit.grant',
            requestId: message.requestId,
            ok: false,
            error: 'RATE_LIMITED',
            retryAfterMs: access.retryAfterMs
          })
          return
        }
        const grant = room.grantVisit(playerId)
        const accessResult = room.recordAccessResult(
          'visit.grant',
          playerId,
          request.socket.remoteAddress,
          grant ? 'success' : 'failure',
          grant ? 'OK' : 'SITE_UNAVAILABLE'
        )
        if (!accessResult.ok) {
          connection.send({
            t: 'visit.grant',
            requestId: message.requestId,
            ok: false,
            error: 'RATE_LIMITED',
            retryAfterMs: accessResult.retryAfterMs
          })
          return
        }
        connection.send({
          t: 'visit.grant',
          requestId: message.requestId,
          ok: Boolean(grant),
          ...(grant ? { token: grant.token, expiresAt: grant.expiresAt } : { error: 'SITE_UNAVAILABLE' as const })
        })
      } else if (message.t === 'visit.resolve') {
        if (!Number.isSafeInteger(message.requestId)) return
        const access = room.checkAccess('visit.resolve', playerId, request.socket.remoteAddress)
        if (!access.ok) {
          connection.send({
            t: 'visit.resolve',
            requestId: message.requestId,
            position: null,
            error: 'RATE_LIMITED',
            retryAfterMs: access.retryAfterMs
          })
          return
        }
        const token = typeof message.token === 'string' ? message.token.trim() : ''
        const site = token && token.length <= 128 ? room.resolveVisit(playerId, token) : null
        const accessResult = room.recordAccessResult(
          'visit.resolve',
          playerId,
          request.socket.remoteAddress,
          site ? 'success' : 'failure',
          site ? 'OK' : 'SITE_UNAVAILABLE',
          token
        )
        if (!accessResult.ok) {
          connection.send({
            t: 'visit.resolve',
            requestId: message.requestId,
            position: null,
            error: 'RATE_LIMITED',
            retryAfterMs: accessResult.retryAfterMs
          })
          return
        }
        connection.send({
          t: 'visit.resolve',
          requestId: message.requestId,
          position: site?.position ?? null,
          ...(site ? {} : { error: 'SITE_UNAVAILABLE' as const }),
          ...(site?.coordinate ? { coordinate: site.coordinate } : {})
        })
      } else if (message.t === 'visit.revoke') {
        if (!Number.isSafeInteger(message.requestId)) return
        const token = typeof message.token === 'string' ? message.token.trim() : ''
        connection.send({
          t: 'visit.revoke',
          requestId: message.requestId,
          ok: Boolean(token) && room.revokeVisit(playerId, token)
        })
      } else if (message.t === 'ping') {
        connection.send({ t: 'pong', time: message.time })
      } else if (message.t === 'pause') {
        room.pause(playerId)
      } else if (message.t === 'resume') {
        room.resume(playerId)
      } else if (message.t === 'focus') {
        room.setFocus(playerId, message.buildingId)
      } else if (message.t === 'account') {
        const handled = await room.handleAccountRequest(playerId, message)
        connection.send(handled.result)
        if (handled.disconnect) {
          const closedPlayerId = playerId
          playerId = null
          room.leave(closedPlayerId, connection)
          connection.close('account_closed')
        }
      } else if (message.t === 'hello') {
        sendError('already joined')
      }
    }
    socket.on('message', (raw: Buffer | string) => {
      void operations.run(() => handleMessage(raw)).catch(() => socket.terminate())
    })

    socket.on('close', () => {
      void operations
        .run(() => {
          if (playerId) {
            room.leave(playerId, connection)
            console.log(`[server] ${playerId} 断开，在线 ${room.onlineCount} 人`)
          }
        })
        .catch(() => socket.terminate())
    })

    socket.on('error', error => {
      console.error('[server] socket 错误', error)
    })
  })

  // ----------------------------- tick 循环 -----------------------------
  const tickMs = options.tickMs ?? initialConfig.tickMs
  let ticking = false
  const tickTimer = setInterval(() => {
    if (ticking) return
    ticking = true
    void operations
      .run(() => room.tickOnce(Date.now()))
      .catch(error => console.error('[server] tick 失败', error))
      .finally(() => {
        ticking = false
      })
  }, tickMs)
  const autosaveMs = options.autosaveMs ?? initialConfig.autosaveMs
  let saving = false
  const autosave = async () => {
    if (saving || !room.isDirty()) return
    saving = true
    try {
      await operations.run(async () => {
        try {
          await save()
        } catch (error) {
          const code = (error as { code?: string }).code
          if (!['40001', '55P03', '57014'].includes(code ?? '')) throw error
          logEvent('error', 'persist.autosave_failed', { retry: true })
        }
      })
    } finally {
      saving = false
    }
  }
  const saveTimer = repository
    ? setInterval(() => {
        void autosave().catch(error => console.error('[db] 自动保存失败', error))
      }, autosaveMs)
    : null

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port ?? 25122, options.host ?? '0.0.0.0', () => {
      server.off('error', reject)
      resolve()
    })
  }).catch(error => {
    clearInterval(tickTimer)
    if (saveTimer) clearInterval(saveTimer)
    lock?.release()
    throw error
  })

  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : (options.port ?? 25122)
  logEvent('info', 'server.single_world', { worlds: 1, rooms: 1, dataDir: options.dataDir ?? null })

  let shutdown: Promise<void> | undefined
  function close(): Promise<void> {
    shutdown ??= stop()
    return shutdown
  }
  async function stop() {
    unsubscribeConfig()
    clearInterval(tickTimer)
    if (saveTimer) clearInterval(saveTimer)
    const stopped = new Promise<void>(resolve => server.close(() => resolve()))
    for (const client of wss.clients) client.terminate()
    wss.close()
    try {
      await operations.close()
    } finally {
      await options.database?.close()
      lock?.release()
      await stopped
    }
  }

  const broadcastProgression = (): void => {
    const catalog = activeProgressionCatalog()
    const payload = JSON.stringify({
      t: 'progression.catalog',
      progression: { revision: catalog.revision, version: catalog.version, source: 'server', catalog }
    })
    for (const client of wss.clients) {
      if (client.readyState === 1) client.send(payload)
    }
  }

  return {
    operations,
    autosave,
    port,
    room,
    config,
    mail,
    geoIp: {
      ready: geoIpResult.provider.ready,
      version: geoIpResult.provider.version,
      source: geoIpResult.source
    },
    close,
    broadcastProgression
  }
}
