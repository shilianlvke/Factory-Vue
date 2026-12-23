/**
 * 独立后台管理服务
 *
 * 与游戏服务同进程、不同端口（默认 25123），提供：
 * - 后台登录（Cookie + CSRF，登录限流）
 * - 态势感知：指标带、告警规则、事件流（SSE）、依赖健康
 * - 联机配置：分组表单、变更预演、版本历史与回滚
 * - 在线存档：列表 / 下载 / 备份 / 重置 / 删除 / 恢复 / 体检 / 批量干跑
 * - 账号列表 / 禁用 / 重置密码 / 注销
 * - 内容包与插件目录、启用状态、运行时诊断
 * - 审计检索与导出
 */

import { statfsSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import http from 'node:http'
import type { ContentHandshake } from '@/core/protocol'
import type { PluginDiagnostic } from '@/plugins/schema'
import { appendAudit, auditToCsv, readAudit, searchAudit } from '../audit'
import type { OnlineConfig, ServerConfigStore } from '../config'
import { HOT_CONFIG_KEYS, normalizeConfig, RESTART_CONFIG_KEYS } from '../config'
import {
  enableStagedMod,
  listModBackups,
  listStagedMods,
  readModPinsForAdmin,
  rollbackMod,
  setModPin,
  stageModUpload
} from '../modAdmin'
import { readModDirectoryEntries } from '../modCatalog'
import { metrics, renderMetrics } from '../observability'
import { backupPlayerShard } from '../persist'
import { afterCommit, type OperationQueue } from '../db/operations'
import { adminAudit, listBackups, verifiedBackup, hasTrades } from '../db/backups'
import type { Database } from '../db/pool'
import type { AlertEvaluation, AlertSample } from './adminAlerts'
import {
  ALERT_METRIC_LABEL,
  ALERT_METRICS,
  AlertEngine,
  alertRulesFile,
  alertText,
  loadAlertRules,
  normalizeRules,
  SEVERITY_LABEL,
  saveAlertRules
} from './adminAlerts'
import { ADMIN_COOKIE, AdminAuth } from './adminAuth'
import { ConfigHistory } from './adminConfigHistory'
import { CONFIG_FIELDS, CONFIG_GROUP_ORDER, diffConfig } from './adminConfigMeta'
import type { BatchAction, SaveAuditRow } from './adminDiagnostics'
import {
  auditSaves,
  BATCH_ACTION_META,
  buildBatchPlan,
  buildDependencyHealth,
  SAVE_ISSUE_META
} from './adminDiagnostics'
import { DEPLOY_ACTION_LABEL, DeployService } from './adminDeploy'
import type { DeployAction, DeployRequestInput } from './adminDeploy'
import type { AdminDomainService } from './adminDomain'
import { AdminEventBus, HIGH_RISK_LABELS, isHighRiskAuditType, MAX_EVENT_SUBSCRIBERS } from './adminEvents'
import { handleProgressionRoute } from './adminProgressionRoutes'
import { handleMailRoute } from './adminMailRoutes'
import type { MailService } from '../mail/mailService'
import { resolveSaveImport } from './saveImport'
import { ADMIN_HTML } from './adminUi'

export interface AdminContext {
  dataDir: string
  serverPort: number
  startedAt: number
  contentDir: string
  /** 前端构建产物目录；部署页从这里读取 version.json，缺省时版本显示为空 */
  staticDir?: string
  /** 领域服务：后台只能通过它读写世界与账号 */
  domain: AdminDomainService
  config: ServerConfigStore
  content: () => ContentHandshake
  plugins: () => PluginDiagnostic[] | null
  pluginSimHash: () => string | null
  /** 进度后台服务；未装配时进度路由返回 503 */
  progression?: import('../progression/adminService').ProgressionAdminService
  leaderboard?: import('../progression/leaderboardService').LeaderboardService
  /** 官方发件邮箱与验证码服务；未装配时邮件路由返回 503 */
  mail?: MailService | null
}

export interface AdminServerOptions {
  database?: Database
  operations?: OperationQueue
  port: number
  host: string
  dataDir: string
  adminPassword?: string
  /** 受信任反向代理的 socket 地址；只有这些来源的 X-Forwarded-For 会被采信 */
  trustedProxies?: string[]
  /** 可选 TOTP：base32 密钥；配置后登录必须提供动态码 */
  totpSecret?: string
  context: AdminContext
}

export interface RunningAdminServer {
  port: number
  close: () => Promise<void>
  generatedPassword?: string
}

const MAX_BODY_BYTES = 512 * 1024
/** 导入存档可能包含完整工厂/插件状态，单独放宽；其它后台写接口仍走 512KB 上限 */
const MAX_SAVE_IMPORT_BYTES = 32 * 1024 * 1024

const now = (): number => Date.now()

const json = (res: ServerResponse, status: number, payload: unknown, extra: Record<string, string> = {}): void => {
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Content-Length', Buffer.byteLength(body))
  res.setHeader('Cache-Control', 'no-store')
  for (const [key, value] of Object.entries(extra)) res.setHeader(key, value)
  afterCommit(() => res.end(body))
}

/** 读取二进制请求体（模组 zip 上传），超过上限直接拒绝。 */
const readBinaryBody = (req: IncomingMessage, limit: number): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('body_too_large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })

const readBody = (req: IncomingMessage, limit = MAX_BODY_BYTES): Promise<unknown> =>
  new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('body_too_large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      if (!raw.trim()) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(raw) as unknown)
      } catch {
        reject(new Error('invalid_json'))
      }
    })
    req.on('error', reject)
  })

const cookieValue = (req: IncomingMessage, name: string): string => {
  const header = req.headers.cookie
  if (!header) return ''
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    if (part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim())
  }
  return ''
}

const normalizeAddress = (value: string): string => value.replace(/^::ffff:/i, '')

/**
 * 解析审计用客户端地址。
 *
 * 默认只信任 TCP 连接地址；只有 socket 地址出现在 `trustedProxies` 中时，
 * 才采信 `X-Forwarded-For`。限流桶永远使用 socket 地址，伪造 XFF 无法绕过。
 */
export const resolveClientAddress = (req: IncomingMessage, trustedProxies: readonly string[] = []): string => {
  const socketAddress = req.socket.remoteAddress ?? 'unknown'
  if (trustedProxies.length === 0) return socketAddress
  const trusted = new Set(trustedProxies.map(item => normalizeAddress(item.trim())).filter(Boolean))
  if (!trusted.has(normalizeAddress(socketAddress))) return socketAddress
  const forwarded = req.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded) {
    const first = forwarded.split(',')[0]!.trim()
    if (first) return first
  }
  return socketAddress
}

/** 登录失败固定延迟：提高暴力破解成本，同时避免错误响应成为账号探测器 */
const LOGIN_FAILURE_DELAY_MS = 400
const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

const isSecure = (req: IncomingMessage): boolean => {
  const proto = req.headers['x-forwarded-proto']
  if (typeof proto === 'string' && proto.split(',')[0]!.trim() === 'https') return true
  return Boolean((req.socket as { encrypted?: boolean }).encrypted)
}

const sanitizeId = (value: string): string => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** 昵称查重用的归一化键：忽略首尾空白、大小写与零宽/方向控制字符 */
const INVISIBLE_NAME_CHARS = /[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g
const nameKey = (name: string): string => name.replace(INVISIBLE_NAME_CHARS, '').trim().toLowerCase()

const countNames = (names: string[]): Map<string, number> => {
  const counts = new Map<string, number>()
  for (const name of names) {
    const key = nameKey(name)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

const accountErrorStatus = (error: string): number => {
  if (error === 'not_found') return 404
  if (error === 'wrong_password' || error === 'password_required') return 403
  return 400
}

/** 从请求体里取操作备注；高危操作要求写明原因，最长 160 字 */
const noteOf = (body: unknown): string => {
  if (!body || typeof body !== 'object') return ''
  const raw = (body as { note?: unknown }).note
  if (typeof raw !== 'string') return ''
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 160)
}

const withNote = (detail: string, note: string): string => (note ? `${detail}；原因=${note}` : detail)

export const startAdminServer = async (options: AdminServerOptions): Promise<RunningAdminServer> => {
  const { context, database } = options
  const saveInfo = (id: string) => {
    const player = context.domain.getPlayer(id)
    return {
      exists: !!player,
      sizeBytes: player ? Buffer.byteLength(JSON.stringify(player)) : 0,
      mtime: player?.saveMeta?.savedAt ?? 0
    }
  }
  const auth = new AdminAuth(options.dataDir, { totpSecret: options.totpSecret })
  const init = auth.init(options.adminPassword)

  // 后台自有状态：都落在 data/ 下，与游戏存档、账号库分开
  const alertEngine = new AlertEngine(loadAlertRules(options.dataDir))
  const events = new AdminEventBus()
  const history = new ConfigHistory(options.dataDir)
  // 部署任务只落文件：后台排队，宿主机 deploy-fnos.sh --agent 执行
  const deploy = new DeployService({
    dataDir: options.dataDir,
    serverPort: context.serverPort,
    adminPort: options.port,
    contentDir: context.contentDir,
    staticDir: context.staticDir
  })

  /** 数据目录所在分区的余量；取不到时返回 -1，界面按"未知"处理 */
  const readDisk = (): { freeMb: number; totalMb: number } => {
    try {
      const stat = statfsSync(options.dataDir)
      const blockSize = Number(stat.bsize) || 4096
      return {
        freeMb: Math.round((Number(stat.bavail) * blockSize) / (1024 * 1024)),
        totalMb: Math.round((Number(stat.blocks) * blockSize) / (1024 * 1024))
      }
    } catch {
      return { freeMb: -1, totalMb: -1 }
    }
  }

  const sampleMetrics = (): AlertSample => {
    const snapshot = metrics.snapshot()
    const stats = context.domain.stats()
    const plugins = context.plugins() ?? []
    return {
      tickP95: Math.round(snapshot.tick.p95),
      tickAvg: Math.round(snapshot.tick.avg),
      saveAvg: Math.round(snapshot.save.avg),
      online: stats.online,
      queueDepth: stats.queueDepth,
      pluginErrors: plugins.filter(plugin => plugin.status === 'error').length,
      heapUsedMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
      diskFreeMb: readDisk().freeMb
    }
  }

  let evaluation: AlertEvaluation = alertEngine.evaluate(sampleMetrics())

  /** 评估告警并在触发集合变化时推送事件；返回最新评估结果 */
  const evaluateAlerts = (): AlertEvaluation => {
    evaluation = alertEngine.evaluate(sampleMetrics())
    if (evaluation.changed) {
      for (const alert of evaluation.fired) {
        events.publish({
          kind: 'alert',
          level: alert.severity === 'crit' ? 'crit' : 'warn',
          title: `告警触发 · ${ALERT_METRIC_LABEL[alert.metric]}`,
          detail: `${alertText(alert)}${alert.note ? ` · ${alert.note}` : ''}`
        })
      }
      for (const alert of evaluation.cleared) {
        events.publish({
          kind: 'alert',
          level: 'info',
          title: `告警恢复 · ${ALERT_METRIC_LABEL[alert.metric]}`,
          detail: alertText(alert)
        })
      }
    }
    return evaluation
  }

  // 后台自己盯着：没有页面打开时告警也要评估，事件流接到下次连接时补发
  const alertTimer = setInterval(evaluateAlerts, 5000)
  alertTimer.unref?.()

  /**
   * 部署代理与任务状态也接进事件流：任务完成 / 失败 / 代理掉线时，
   * 页面不必盯着部署页也能收到提示。
   */
  const deployTimer = setInterval(() => {
    for (const transition of deploy.pollTransitions()) {
      if (transition.type === 'agent') {
        events.publish({
          kind: 'system',
          level: transition.online ? 'info' : 'warn',
          title: transition.online ? '部署代理已连接' : '部署代理已断开',
          detail: transition.online
            ? [
                transition.agent?.repo,
                transition.agent?.branch && `${transition.agent.branch}@${transition.agent.commit}`
              ]
                .filter(Boolean)
                .join(' · ')
            : '后台仍可排队，任务会在代理上线后执行'
        })
        continue
      }
      const job = transition.job
      const label = DEPLOY_ACTION_LABEL[job.action as DeployAction] ?? job.action
      if (job.state === 'running') {
        events.publish({
          kind: 'audit',
          level: 'info',
          title: `部署任务开始 · ${label}`,
          detail: job.note || undefined
        })
        continue
      }
      if (job.state !== 'succeeded' && job.state !== 'failed' && job.state !== 'canceled') continue
      const seconds =
        job.startedAt !== null && job.finishedAt !== null
          ? Math.max(0, Math.round((job.finishedAt - job.startedAt) / 1000))
          : null
      events.publish({
        kind: 'audit',
        level: job.state === 'failed' ? 'crit' : job.state === 'succeeded' ? 'info' : 'warn',
        title: `部署任务${job.state === 'succeeded' ? '完成' : job.state === 'failed' ? '失败' : '取消'} · ${label}`,
        detail: [job.message, seconds !== null ? `耗时 ${seconds}s` : '', job.note].filter(Boolean).join(' · ')
      })
    }
  }, 3000)
  deployTimer.unref?.()

  /**
   * 存档行：把账号名、分片体积、内容一致性、重名与缺模组都算好。
   * 列表、体检、批量、依赖健康四处共用，避免各自算一遍再对不上。
   */
  const collectSaves = (): { rows: SaveAuditRow[]; accounts: ReturnType<AdminDomainService['listAccounts']> } => {
    const accounts = context.domain.listAccounts()
    const names = new Map(accounts.map(account => [account.id, account.name]))
    const accountNameCounts = countNames(accounts.map(account => account.name))
    const saveNameCounts = countNames(context.domain.listPlayers().map(player => player.name))
    const activeContent = context.content()
    const activePluginIds = new Set((context.plugins() ?? []).map(plugin => plugin.pluginId))
    const activePackIds = new Set(activeContent.packs.map(pack => pack.id))
    const rows = context.domain.listSaveSummaries().map(save => {
      const info = saveInfo(save.id)
      const accountName = names.get(save.accountId) ?? save.name
      const savePlugins = save.saveMeta?.plugins ?? []
      const savePacks = save.saveMeta?.contentPacks ?? []
      const missingMods = [
        ...savePacks.filter(pack => !activePackIds.has(pack.id)).map(pack => pack.id),
        ...savePlugins.filter(plugin => !activePluginIds.has(plugin.id)).map(plugin => plugin.id)
      ].filter((id, index, list) => list.indexOf(id) === index)
      const duplicateCount = Math.max(
        saveNameCounts.get(nameKey(save.name)) ?? 0,
        accountNameCounts.get(nameKey(save.name)) ?? 0
      )
      return {
        ...save,
        accountName,
        accountExists: names.has(save.accountId),
        duplicateName: duplicateCount > 1,
        duplicateCount,
        sizeBytes: info.sizeBytes,
        fileExists: info.exists,
        fileMtime: info.mtime,
        contentOk: save.saveMeta?.contentHash ? save.saveMeta.contentHash === activeContent.hash : null,
        currentContentHash: activeContent.hash,
        mods: [...savePacks, ...savePlugins],
        missingMods,
        metaPending: !save.saveMeta
      }
    })
    return { rows, accounts }
  }

  const handleAdmin = async (req: IncomingMessage, res: ServerResponse) => {
    let url: URL
    try {
      url = new URL(req.url ?? '/', 'http://localhost')
    } catch {
      json(res, 400, { ok: false, error: 'bad_request' })
      return
    }
    const pathname = url.pathname
    const method = (req.method ?? 'GET').toUpperCase()
    const address = resolveClientAddress(req, options.trustedProxies ?? [])
    // 限流桶只用 TCP 连接地址，不能使用可伪造的 X-Forwarded-For
    const socketAddress = req.socket.remoteAddress ?? 'unknown'

    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')

    /** 记审计 + 高危操作同步推事件：页面开着时立刻看到，没开时下次连接补发 */
    const auditWithEvent = (event: Parameters<typeof appendAudit>[2]) => {
      if (/^admin\.(save_|account_|homeworld_)/.test(event.type)) adminAudit(event.type, event.accountId)
      const entry = appendAudit(options.dataDir, `admin:${address}`, event)
      if (isHighRiskAuditType(entry.type)) {
        events.publish({
          kind: 'audit',
          level: entry.type.includes('delete') ? 'crit' : 'warn',
          title: HIGH_RISK_LABELS[entry.type] ?? entry.type,
          detail: [entry.accountName, entry.detail].filter(Boolean).join(' · ') || entry.type
        })
      }
      return entry
    }

    if (pathname === '/' && method === 'GET') {
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
      )
      res.end(ADMIN_HTML)
      return
    }
    if (pathname === '/favicon.ico') {
      res.statusCode = 204
      res.end()
      return
    }

    const session = auth.session(cookieValue(req, ADMIN_COOKIE))
    const mutating = method !== 'GET' && method !== 'HEAD'

    // ------------------------------ 登录 / 会话 ------------------------------
    if (pathname === '/api/session' && method === 'GET') {
      if (!session) {
        json(res, 200, { authenticated: false, totpEnabled: auth.totpEnabled })
        return
      }
      json(res, 200, {
        authenticated: true,
        csrf: session.csrf,
        expiresAt: session.expiresAt,
        totpEnabled: auth.totpEnabled
      })
      return
    }

    if (pathname === '/api/login' && method === 'POST') {
      let body: { password?: unknown; totp?: unknown }
      try {
        body = (await readBody(req)) as { password?: unknown; totp?: unknown }
      } catch (error) {
        json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
        return
      }
      const password = typeof body.password === 'string' ? body.password : ''
      const totp = typeof body.totp === 'string' ? body.totp : ''
      const result = auth.login(password, socketAddress, totp)
      if (!result.ok) {
        auditWithEvent({ type: 'admin.login_failed', detail: result.error })
        // 固定失败延迟；对外统一错误文案，不泄露密码是否正确 / TOTP 是否匹配
        await sleep(LOGIN_FAILURE_DELAY_MS)
        const tooMany = result.error === 'too_many_attempts'
        json(res, tooMany ? 429 : 401, {
          ok: false,
          error: tooMany ? 'too_many_attempts' : 'wrong_password',
          totpEnabled: auth.totpEnabled
        })
        return
      }
      const secure = isSecure(req) ? '; Secure' : ''
      res.setHeader(
        'Set-Cookie',
        `${ADMIN_COOKIE}=${encodeURIComponent(result.session.id)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor((result.session.expiresAt - now()) / 1000)}${secure}`
      )
      auditWithEvent({ type: 'admin.login' })
      json(res, 200, { ok: true, csrf: result.session.csrf, expiresAt: result.session.expiresAt })
      return
    }

    if (pathname === '/api/logout' && method === 'POST') {
      if (session) {
        auth.logout(session.id)
        auditWithEvent({ type: 'admin.logout' })
      }
      res.setHeader('Set-Cookie', `${ADMIN_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`)
      json(res, 200, { ok: true })
      return
    }

    // 之后所有接口都需要登录
    if (!session) {
      json(res, 401, { ok: false, error: 'unauthorized' })
      return
    }
    if (mutating && !auth.csrfMatches(session, String(req.headers['x-admin-csrf'] ?? ''))) {
      json(res, 403, { ok: false, error: 'invalid_csrf' })
      return
    }

    if (
      pathname.startsWith('/api/progression') ||
      pathname === '/api/leaderboard' ||
      pathname.startsWith('/api/leaderboard/')
    ) {
      if (!context.progression || !context.leaderboard) {
        json(res, 503, { ok: false, error: 'progression_service_unavailable' })
        return
      }
      const handled = await handleProgressionRoute(req, res, url, method, {
        progression: context.progression,
        leaderboard: context.leaderboard,
        audit: (type, detail) => auditWithEvent({ type, detail })
      })
      if (handled) return
    }

    if (pathname.startsWith('/api/mail')) {
      if (!context.mail) {
        json(res, 503, { ok: false, error: 'mail_service_unavailable' })
        return
      }
      const handled = await handleMailRoute(req, res, url, method, {
        mail: context.mail,
        audit: (type, detail) => {
          auditWithEvent({ type, detail })
        },
        json,
        readBody
      })
      if (handled) return
    }

    // ------------------------------ 态势感知 ------------------------------
    if (pathname === '/api/overview' && method === 'GET') {
      const accounts = context.domain.listAccounts()
      const plugins = context.plugins() ?? []
      const stats = context.domain.stats()
      const { rows } = collectSaves()
      const current = evaluateAlerts()
      const pins = readModPinsForAdmin(options.dataDir)
      const disk = readDisk()
      json(res, 200, {
        server: {
          port: context.serverPort,
          uptime: Math.floor((now() - context.startedAt) / 1000),
          startedAt: context.startedAt,
          online: stats.online,
          players: stats.players,
          accounts: accounts.length,
          saves: stats.saves,
          tick: stats.tick,
          queueDepth: stats.queueDepth,
          dataDir: context.dataDir,
          contentDir: context.contentDir,
          metricsUrl: `http://127.0.0.1:${context.serverPort}/metrics`
        },
        metrics: {
          tick: metrics.snapshot().tick,
          save: metrics.snapshot().save,
          counters: metrics.snapshot().counters,
          sample: sampleMetrics(),
          heapUsedMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
          rssMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
          disk
        },
        alerts: current.active,
        health: buildDependencyHealth({
          contentHash: context.content().hash,
          packs: context.content().packs.map(pack => pack.id),
          pluginSimHash: context.pluginSimHash(),
          pluginLoaded: plugins.filter(plugin => plugin.status === 'loaded').length,
          pluginTotal: plugins.length,
          pluginErrors: plugins.filter(plugin => plugin.status === 'error').length,
          pins,
          modIds: readModDirectoryEntries(context.contentDir).map(item => item.id),
          diskFreeMb: disk.freeMb,
          diskTotalMb: disk.totalMb,
          metaPendingSaves: rows.filter(row => row.metaPending).length,
          contentDrift: rows.filter(row => row.contentOk === false).length,
          totalSaves: rows.length
        }),
        events: events.recent(8),
        content: context.content(),
        plugins: {
          total: plugins.length,
          loaded: plugins.filter(plugin => plugin.status === 'loaded').length,
          errors: plugins.filter(plugin => plugin.status === 'error').length,
          simHash: context.pluginSimHash()
        },
        config: context.config.get(),
        configHistory: history.latest(),
        audit: readAudit(options.dataDir, 6)
      })
      return
    }

    if (pathname === '/api/metrics' && method === 'GET') {
      const snapshot = metrics.snapshot()
      const memory = process.memoryUsage()
      const plugins = context.plugins() ?? []
      json(res, 200, {
        tick: snapshot.tick,
        save: snapshot.save,
        market: snapshot.market,
        counters: snapshot.counters,
        sample: sampleMetrics(),
        heapUsedMb: Math.round(memory.heapUsed / 1024 / 1024),
        heapTotalMb: Math.round(memory.heapTotal / 1024 / 1024),
        rssMb: Math.round(memory.rss / 1024 / 1024),
        disk: readDisk(),
        // Prometheus 抓取地址：游戏端口已开放 /metrics，后台只做展示与复制
        prometheus: `http://127.0.0.1:${context.serverPort}/metrics`,
        prometheusSample: renderMetrics({
          online: context.domain.stats().online,
          players: context.domain.stats().players,
          tick: context.domain.stats().tick,
          uptimeSeconds: Math.floor((now() - context.startedAt) / 1000),
          pluginErrors: plugins.filter(plugin => plugin.status === 'error').length,
          pluginTimeouts: plugins.filter(plugin => plugin.terminated).length
        }),
        scrapedAt: now()
      })
      return
    }

    if (pathname === '/api/alerts' && method === 'GET') {
      const current = evaluateAlerts()
      json(res, 200, {
        rules: alertEngine.listRules(),
        active: current.active,
        evaluatedAt: current.at,
        metrics: ALERT_METRICS,
        severityLabels: SEVERITY_LABEL,
        sample: sampleMetrics(),
        file: alertRulesFile(options.dataDir)
      })
      return
    }

    if (pathname === '/api/alerts' && method === 'PUT') {
      let body: unknown
      try {
        body = await readBody(req)
      } catch (error) {
        json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
        return
      }
      const raw =
        body && typeof body === 'object' && !Array.isArray(body)
          ? ((body as { rules?: unknown }).rules ?? [])
          : Array.isArray(body)
            ? body
            : []
      const { rules, issues } = normalizeRules(raw)
      if (!rules.length) {
        json(res, 400, { ok: false, error: 'no_valid_rules', issues })
        return
      }
      alertEngine.setRules(rules)
      const saved = saveAlertRules(options.dataDir, rules)
      const current = evaluateAlerts()
      auditWithEvent({ type: 'admin.alerts_update', detail: `${rules.length} 条规则` })
      json(res, 200, { ok: true, rules, issues, active: current.active, saved })
      return
    }

    // ------------------------------ 事件流 ------------------------------
    if (pathname === '/api/events' && method === 'GET') {
      const limit = Number(url.searchParams.get('limit') ?? 60)
      json(res, 200, {
        events: events.recent(Number.isFinite(limit) ? limit : 60),
        subscribers: events.subscriberCount()
      })
      return
    }

    if (pathname === '/api/events/stream' && method === 'GET') {
      if (events.subscriberCount() >= MAX_EVENT_SUBSCRIBERS) {
        json(res, 429, { ok: false, error: 'too_many_streams' })
        return
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        // 反向代理不缓冲，否则事件会憋到连接关闭才到
        'X-Accel-Buffering': 'no'
      })
      let closed = false
      const send = (payload: unknown): void => {
        if (closed || res.writableEnded) return
        res.write(`data: ${JSON.stringify(payload)}\n\n`)
      }
      send({
        type: 'hello',
        events: events.recent(20),
        alerts: evaluation.active,
        sample: sampleMetrics(),
        intervalMs: 5000
      })
      const unsubscribe = events.subscribe(event => send({ type: 'event', event }))
      const heartbeat = setInterval(() => {
        if (closed || res.writableEnded) return
        res.write(': ping\n\n')
      }, 25_000)
      heartbeat.unref?.()
      const finish = (): void => {
        if (closed) return
        closed = true
        clearInterval(heartbeat)
        unsubscribe()
      }
      req.on('close', finish)
      res.on('close', finish)
      return
    }

    if (pathname === '/api/health/deps' && method === 'GET') {
      const { rows } = collectSaves()
      const plugins = context.plugins() ?? []
      const disk = readDisk()
      json(
        res,
        200,
        buildDependencyHealth({
          contentHash: context.content().hash,
          packs: context.content().packs.map(pack => pack.id),
          pluginSimHash: context.pluginSimHash(),
          pluginLoaded: plugins.filter(plugin => plugin.status === 'loaded').length,
          pluginTotal: plugins.length,
          pluginErrors: plugins.filter(plugin => plugin.status === 'error').length,
          pins: readModPinsForAdmin(options.dataDir),
          modIds: readModDirectoryEntries(context.contentDir).map(item => item.id),
          diskFreeMb: disk.freeMb,
          diskTotalMb: disk.totalMb,
          metaPendingSaves: rows.filter(row => row.metaPending).length,
          contentDrift: rows.filter(row => row.contentOk === false).length,
          totalSaves: rows.length
        })
      )
      return
    }

    // ------------------------------ 全局搜索 ------------------------------
    if (pathname === '/api/search' && method === 'GET') {
      const query = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      if (query.length < 1) {
        json(res, 200, { q: '', accounts: [], saves: [], mods: [], config: [] })
        return
      }
      const { rows } = collectSaves()
      const hits = (text: unknown): boolean =>
        String(text ?? '')
          .toLowerCase()
          .includes(query)
      const accounts = context.domain
        .listAccounts()
        .filter(account => hits(account.name) || hits(account.id))
        .slice(0, 8)
        .map(account => ({
          id: account.id,
          name: account.name,
          status: account.status
        }))
      const saves = rows
        .filter(row => hits(row.name) || hits(row.id) || hits(row.accountName))
        .slice(0, 8)
        .map(row => ({ id: row.id, name: row.name, online: row.online, sizeBytes: row.sizeBytes }))
      const mods = readModDirectoryEntries(context.contentDir)
        .filter(item => hits(item.id) || hits(item.version))
        .slice(0, 8)
        .map(item => ({ id: item.id, version: item.version }))
      const config = CONFIG_FIELDS.filter(field => hits(field.label) || hits(field.key)).map(field => ({
        key: String(field.key),
        label: field.label,
        group: field.group,
        value: context.config.get()[field.key]
      }))
      json(res, 200, { q: url.searchParams.get('q') ?? '', accounts, saves, mods, config })
      return
    }

    // ------------------------------ 部署管理 ------------------------------
    if (pathname === '/api/deploy' && method === 'GET') {
      json(res, 200, { ok: true, ...deploy.snapshot() })
      return
    }

    if (pathname === '/api/deploy/jobs' && method === 'POST') {
      let body: DeployRequestInput
      try {
        body = (await readBody(req)) as DeployRequestInput
      } catch (error) {
        json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
        return
      }
      const result = deploy.createRequest(body, `admin:${address}`)
      if (!result.ok) {
        json(res, result.error === 'queue_full' ? 429 : 400, result)
        return
      }
      const job = result.job
      const detail = [
        `action=${job.action}`,
        job.tree ? `tree=${job.tree}` : '',
        job.port !== null ? `port=${job.port}` : '',
        job.adminPort !== null ? `admin_port=${job.adminPort}` : '',
        job.clear ? 'clear=1' : ''
      ]
        .filter(Boolean)
        .join('；')
      auditWithEvent({
        type: job.clear ? 'admin.deploy.clear' : `admin.deploy.${job.action}`,
        detail: withNote(detail, job.note)
      })
      json(res, 202, { ok: true, job })
      return
    }

    const deployCancelMatch = pathname.match(/^\/api\/deploy\/jobs\/([^/]+)\/cancel$/)
    if (deployCancelMatch && method === 'POST') {
      const id = sanitizeId(deployCancelMatch[1]!)
      const result = deploy.cancel(id)
      if (!result.ok) {
        json(res, result.error === 'job_already_started' ? 409 : 404, result)
        return
      }
      auditWithEvent({ type: 'admin.deploy.cancel', detail: `job=${id}` })
      json(res, 200, { ok: true, job: result.job })
      return
    }

    const deployJobMatch = pathname.match(/^\/api\/deploy\/jobs\/([^/]+)$/)
    if (deployJobMatch && method === 'GET') {
      const id = sanitizeId(deployJobMatch[1]!)
      const tail = Number(url.searchParams.get('tail') ?? 400)
      const job = deploy.readJob(id, Number.isFinite(tail) ? tail : 400)
      if (!job) {
        json(res, 404, { ok: false, error: 'job_not_found' })
        return
      }
      json(res, 200, { ok: true, job })
      return
    }

    // ------------------------------ 联机配置 ------------------------------
    if (pathname === '/api/config' && method === 'GET') {
      json(res, 200, {
        config: context.config.get(),
        hotKeys: [...HOT_CONFIG_KEYS],
        restartKeys: [...RESTART_CONFIG_KEYS],
        fields: CONFIG_FIELDS,
        groups: CONFIG_GROUP_ORDER,
        history: history.list(8),
        historyCount: history.count()
      })
      return
    }

    if (pathname === '/api/config/preview' && method === 'POST') {
      let body: unknown
      try {
        body = await readBody(req)
      } catch (error) {
        json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
        return
      }
      const submitted =
        body && typeof body === 'object' && !Array.isArray(body) ? ((body as { config?: unknown }).config ?? body) : {}
      const current = context.config.get()
      // 预演与真实写入共用 normalizeConfig，保证"看到的"就是"会写下去的"
      const next = normalizeConfig(submitted as Partial<OnlineConfig>, current)
      const rows = diffConfig(current, next, submitted as Partial<OnlineConfig>)
      json(res, 200, {
        ok: true,
        rows,
        next,
        empty: rows.length === 0,
        restartRequired: rows.filter(row => row.impact === 'restart').map(row => row.key),
        affectsOnline: rows.some(row => row.affectsOnline)
      })
      return
    }

    if (pathname === '/api/config/history' && method === 'GET') {
      const limit = Number(url.searchParams.get('limit') ?? 30)
      json(res, 200, {
        versions: history.list(Number.isFinite(limit) ? limit : 30),
        count: history.count(),
        current: context.config.get()
      })
      return
    }

    const versionMatch = pathname.match(/^\/api\/config\/history\/([^/]+)$/)
    if (versionMatch && method === 'GET') {
      const version = history.get(sanitizeId(versionMatch[1]!))
      if (!version) {
        json(res, 404, { ok: false, error: 'version_not_found' })
        return
      }
      json(res, 200, { version, diff: diffConfig(version.config, context.config.get()) })
      return
    }

    if (pathname === '/api/config/rollback' && method === 'POST') {
      let body: { id?: unknown; note?: unknown }
      try {
        body = (await readBody(req)) as { id?: unknown; note?: unknown }
      } catch (error) {
        json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
        return
      }
      const version = history.get(typeof body.id === 'string' ? body.id : '')
      if (!version) {
        json(res, 404, { ok: false, error: 'version_not_found' })
        return
      }
      const note = noteOf(body)
      const change = context.config.update(version.config)
      if (change.changed.length) {
        history.record({
          actor: `admin:${address}`,
          config: change.config,
          changed: change.changed.map(String),
          restartRequired: change.restartRequired.map(String),
          note: withNote(`回滚到 ${version.id}`, note)
        })
      }
      auditWithEvent({
        type: 'admin.config_rollback',
        detail: withNote(`version=${version.id}；changed=${change.changed.join(',')}`, note)
      })
      json(res, 200, {
        ok: true,
        config: change.config,
        changed: change.changed,
        restartRequired: change.restartRequired,
        version: version.id
      })
      return
    }

    if (pathname === '/api/config' && method === 'PUT') {
      let body: unknown
      try {
        body = await readBody(req)
      } catch (error) {
        json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
        return
      }
      const note = noteOf(body)
      const patch =
        body && typeof body === 'object' && !Array.isArray(body) ? ((body as { config?: unknown }).config ?? body) : {}
      const change = context.config.update(patch as Partial<OnlineConfig>)
      if (change.changed.length) {
        const recorded = history.record({
          actor: `admin:${address}`,
          config: change.config,
          changed: change.changed.map(String),
          restartRequired: change.restartRequired.map(String),
          note: note || undefined
        })
        auditWithEvent({
          type: 'admin.config',
          detail: withNote(
            change.changed.join(',') +
              (change.restartRequired.length ? `；需重启：${change.restartRequired.join(',')}` : ''),
            note
          )
        })
        if (change.restartRequired.length) {
          events.publish({
            kind: 'system',
            level: 'warn',
            title: '配置已保存但需重启',
            detail: `${change.restartRequired.join('、')} 只有下次启动才生效`
          })
        }
        json(res, 200, {
          ok: true,
          config: change.config,
          changed: change.changed,
          restartRequired: change.restartRequired,
          version: recorded?.id ?? null
        })
        return
      }
      json(res, 200, { ok: true, config: change.config, changed: [], restartRequired: [], version: null })
      return
    }

    // ------------------------------ 在线存档 ------------------------------
    if (pathname === '/api/saves' && method === 'GET') {
      const { rows } = collectSaves()
      json(res, 200, { saves: rows, content: context.content() })
      return
    }

    /** 导入完整玩家 JSON：先备份目标当前档，再替换；目标可以是文件内玩家或指定账号 */
    if (pathname === '/api/saves/import' && method === 'POST') {
      let body: { player?: unknown; targetId?: unknown; note?: unknown }
      try {
        body = (await readBody(req, MAX_SAVE_IMPORT_BYTES)) as { player?: unknown; targetId?: unknown; note?: unknown }
      } catch (error) {
        json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
        return
      }
      const resolved = resolveSaveImport(body, {
        account: id => context.domain.findAccount(id),
        player: id => context.domain.getPlayer(id)
      })
      if (!resolved.ok) {
        json(res, resolved.error === 'target_not_found' ? 404 : 400, { ok: false, error: resolved.error })
        return
      }

      if (
        database &&
        ((await hasTrades(database, resolved.targetId)) || (await hasTrades(database, resolved.sourceId)))
      ) {
        adminAudit('admin.save_import', resolved.targetId, 'blocked', '外部存档缺少成交边界')
        json(res, 409, { ok: false, error: 'backup_reconciliation_required' })
        return
      }
      const current = context.domain.getPlayer(resolved.targetId)
      const wasOnline = context.domain.isOnline(resolved.targetId)
      let safety: ReturnType<typeof backupPlayerShard> = null
      if (current) {
        safety = backupPlayerShard(options.dataDir, resolved.targetId, 'before_import', current)
        if (!safety) {
          json(res, 400, { ok: false, error: 'backup_failed' })
          return
        }
      }

      let ok = false
      let failure = ''
      try {
        ok = context.domain.restoreSave(resolved.player)
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error)
        ok = false
      }
      const saved = ok ? context.domain.persistNow() : false
      auditWithEvent({
        type: 'admin.save_import',
        accountId: resolved.targetId,
        accountName: resolved.account?.name ?? resolved.player.name,
        detail: withNote(
          `source=${resolved.sourceId}；target=${resolved.targetId}；backup=${safety ? safety.id : 'no_backup'}；` +
            `wasOnline=${wasOnline}${failure ? `；error=${failure}` : ''}`,
          noteOf(body)
        )
      })
      if (!ok) {
        json(res, 400, { ok: false, error: 'import_failed', message: failure || 'restore_failed' })
        return
      }
      json(res, 200, {
        ok: true,
        saved,
        backup: safety,
        targetId: resolved.targetId,
        sourceId: resolved.sourceId,
        wasOnline
      })
      return
    }

    /** 存档体检：只读扫描，给出问题分类与修复建议，不改任何数据 */
    if (pathname === '/api/saves/audit' && method === 'POST') {
      const { rows, accounts } = collectSaves()
      const saveIds = new Set(rows.map(row => row.id))
      const accountsWithoutSave = accounts.filter(account => !saveIds.has(account.id)).map(account => account.id)
      const report = auditSaves(rows, accountsWithoutSave)
      json(res, 200, {
        ...report,
        issueMeta: SAVE_ISSUE_META,
        staleDays: 30
      })
      return
    }

    /** 批量操作：先干跑给计划，再由页面确认执行 */
    if (pathname === '/api/saves/batch' && method === 'POST') {
      let body: { action?: unknown; ids?: unknown; dryRun?: unknown; note?: unknown }
      try {
        body = (await readBody(req)) as { action?: unknown; ids?: unknown; dryRun?: unknown; note?: unknown }
      } catch (error) {
        json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
        return
      }
      const action =
        body.action === 'backup' || body.action === 'reset' || body.action === 'delete' ? body.action : null
      if (!action) {
        json(res, 400, { ok: false, error: 'invalid_action' })
        return
      }
      const ids = Array.isArray(body.ids)
        ? [...new Set(body.ids.filter((id): id is string => typeof id === 'string' && id.length > 0))].slice(0, 50)
        : []
      if (!ids.length) {
        json(res, 400, { ok: false, error: 'no_targets' })
        return
      }
      const { rows } = collectSaves()
      const plan = buildBatchPlan(rows, action as BatchAction, ids)
      if (body.dryRun !== false) {
        json(res, 200, { ok: true, dryRun: true, plan, actionMeta: BATCH_ACTION_META })
        return
      }
      if (plan.executable === 0) {
        json(res, 400, { ok: false, error: 'nothing_executable', plan })
        return
      }
      const note = noteOf(body)
      const results: Array<{ id: string; name: string; ok: boolean; detail: string }> = []
      for (const step of plan.steps) {
        if (step.blocked) {
          results.push({ id: step.id, name: step.name, ok: false, detail: step.reason ?? 'blocked' })
          continue
        }
        const player = context.domain.getPlayer(step.id)
        if (!player) {
          results.push({ id: step.id, name: step.name, ok: false, detail: 'save_not_found' })
          continue
        }
        try {
          const backup = backupPlayerShard(options.dataDir, step.id, `batch_${action}`, player)
          if (!backup) throw new Error('backup_failed')
          if (action === 'backup') {
            results.push({
              id: step.id,
              name: step.name,
              ok: Boolean(backup),
              detail: backup ? backup.id : 'backup_failed'
            })
            continue
          }
          const outcome = action === 'reset' ? context.domain.resetSave(step.id) : context.domain.deleteSave(step.id)
          results.push({
            id: step.id,
            name: step.name,
            ok: outcome.ok,
            detail: backup ? `backup=${backup.id}` : 'no_backup'
          })
        } catch (error) {
          results.push({
            id: step.id,
            name: step.name,
            ok: false,
            detail: error instanceof Error ? error.message : 'failed'
          })
        }
      }
      const saved = action === 'backup' ? false : context.domain.persistNow()
      const failed = results.filter(item => !item.ok).length
      auditWithEvent({
        type: action === 'backup' ? 'admin.save_backup_batch' : `admin.save_${action}_batch`,
        detail: withNote(
          `${results.length - failed}/${results.length} 成功${failed ? `；失败 ${failed}` : ''}${
            plan.blocked ? `；阻断 ${plan.blocked}` : ''
          }`,
          note
        )
      })
      json(res, 200, { ok: failed === 0, dryRun: false, plan, results, saved })
      return
    }

    const saveMatch = pathname.match(/^\/api\/saves\/([^/]+)(?:\/([a-z]+))?$/)
    if (saveMatch) {
      const playerId = sanitizeId(saveMatch[1]!)
      const action = saveMatch[2] ?? ''
      const player = context.domain.getPlayer(playerId)
      if (!player) {
        json(res, 404, { ok: false, error: 'save_not_found' })
        return
      }

      if (!action && method === 'GET') {
        json(res, 200, { save: player, backups: database ? await listBackups(database, playerId) : [] })
        return
      }

      if (action === 'download' && method === 'GET') {
        const payload = JSON.stringify(player, null, 2)
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Content-Disposition', `attachment; filename="${playerId.replace(/[^a-zA-Z0-9._-]/g, '_')}.json"`)
        res.setHeader('Cache-Control', 'no-store')
        res.end(payload)
        auditWithEvent({
          type: 'admin.save_download',
          accountId: playerId,
          accountName: player.name
        })
        return
      }

      if (action === 'backups' && method === 'GET') {
        json(res, 200, { backups: database ? await listBackups(database, playerId) : [] })
        return
      }

      if (action === 'backup' && method === 'POST') {
        const meta = backupPlayerShard(options.dataDir, playerId, 'manual', player)
        if (!meta) {
          json(res, 400, { ok: false, error: 'backup_failed' })
          return
        }
        auditWithEvent({
          type: 'admin.save_backup',
          accountId: playerId,
          accountName: player.name,
          detail: meta.id
        })
        json(res, 200, { ok: true, backup: meta })
        return
      }

      if (action === 'reset' && method === 'POST') {
        let note = ''
        try {
          note = noteOf(await readBody(req))
        } catch {
          note = ''
        }
        const meta = backupPlayerShard(options.dataDir, playerId, 'before_reset', player)
        if (!meta) {
          json(res, 500, { ok: false, error: 'backup_failed' })
          return
        }
        const result = context.domain.resetSave(playerId)
        const saved = context.domain.persistNow()
        auditWithEvent({
          type: 'admin.save_reset',
          accountId: playerId,
          accountName: player.name,
          detail: withNote(meta ? `backup=${meta.id}` : 'no_backup', note)
        })
        json(res, 200, { ok: result.ok, saved, wasOnline: result.wasOnline, backup: meta })
        return
      }

      if (action === 'restore' && method === 'POST') {
        let body: { backupId?: unknown; note?: unknown }
        try {
          body = (await readBody(req)) as { backupId?: unknown; note?: unknown }
        } catch (error) {
          json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
          return
        }
        const backupId = typeof body.backupId === 'string' ? body.backupId : ''
        const note = noteOf(body)
        const restored = database ? await verifiedBackup(database, options.dataDir, playerId, backupId) : null
        if (
          !restored ||
          restored.id !== playerId ||
          restored.spawn?.claimId !== player.spawn?.claimId ||
          restored.homeworldPlanetId !== player.homeworldPlanetId
        ) {
          adminAudit('admin.save_restore', playerId, 'blocked', '备份归属、摘要或后续交易无法核对')
          json(res, 409, { ok: false, error: 'backup_reconciliation_required' })
          return
        }
        const safety = backupPlayerShard(options.dataDir, playerId, 'before_restore', player)
        if (!safety) {
          json(res, 500, { ok: false, error: 'backup_failed' })
          return
        }
        const ok = context.domain.restoreSave(restored)
        const saved = ok ? context.domain.persistNow() : false
        auditWithEvent({
          type: 'admin.save_restore',
          accountId: playerId,
          accountName: player.name,
          detail: withNote(`backup=${backupId}${safety ? `；safety=${safety.id}` : ''}`, note)
        })
        json(res, 200, { ok, saved, backup: safety })
        return
      }

      if (action === 'migrate' && method === 'POST') {
        let body: { sourceId?: unknown; mode?: unknown; note?: unknown }
        try {
          body = (await readBody(req)) as { sourceId?: unknown; mode?: unknown; note?: unknown }
        } catch (error) {
          json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
          return
        }
        const sourceId = typeof body.sourceId === 'string' ? body.sourceId : ''
        const mode = body.mode === 'copy' ? 'copy' : 'move'
        if (!sourceId || sourceId === playerId) {
          json(res, 400, { ok: false, error: 'invalid_source' })
          return
        }
        const source = context.domain.getPlayer(sourceId)
        if (!source) {
          json(res, 404, { ok: false, error: 'source_not_found' })
          return
        }
        const safety = backupPlayerShard(options.dataDir, playerId, 'before_migrate', player)
        if (!safety) {
          json(res, 400, { ok: false, error: 'backup_failed' })
          return
        }
        let sourceSafety: ReturnType<typeof backupPlayerShard> = null
        if (mode === 'move') {
          sourceSafety = backupPlayerShard(options.dataDir, sourceId, 'before_migrate_source', source)
          if (!sourceSafety) {
            json(res, 400, { ok: false, error: 'backup_failed' })
            return
          }
        }
        const result = context.domain.migrateSave(playerId, sourceId, mode)
        if (!result.ok) {
          json(res, 400, { ok: false, error: result.error })
          return
        }
        const saved = context.domain.persistNow()
        auditWithEvent({
          type: 'admin.save_migrate',
          accountId: playerId,
          accountName: player.name,
          detail: withNote(
            `source=${sourceId}；mode=${mode}；backup=${safety.id}${sourceSafety ? `；sourceBackup=${sourceSafety.id}` : ''}`,
            noteOf(body)
          )
        })
        json(res, 200, {
          ok: true,
          mode,
          saved,
          backup: safety,
          sourceBackup: sourceSafety,
          targetOnline: result.targetOnline,
          sourceOnline: result.sourceOnline
        })
        return
      }

      if (!action && method === 'DELETE') {
        let note = ''
        try {
          note = noteOf(await readBody(req))
        } catch {
          note = ''
        }
        const meta = backupPlayerShard(options.dataDir, playerId, 'before_delete', player)
        if (!meta) {
          json(res, 500, { ok: false, error: 'backup_failed' })
          return
        }
        const result = context.domain.deleteSave(playerId)
        const saved = context.domain.persistNow()
        auditWithEvent({
          type: 'admin.save_delete',
          accountId: playerId,
          accountName: player.name,
          detail: withNote(meta ? `backup=${meta.id}` : 'no_backup', note)
        })
        json(res, 200, { ok: result.ok, saved, wasOnline: result.wasOnline, backup: meta })
        return
      }
    }

    // ------------------------------ 坐标运营 ------------------------------
    if (pathname === '/api/coordinates' && method === 'GET') {
      const query = (url.searchParams.get('q') ?? '').trim()
      json(res, 200, {
        overview: context.domain.coordinateOverview(),
        systems: context.domain.coordinateSystems({ query, limit: 100 }),
        bodies: context.domain.coordinateBodies({ query, limit: 100 }),
        tombstones: context.domain.coordinateTombstones(100)
      })
      return
    }

    if (pathname === '/api/coordinates/lookup' && method === 'GET') {
      const address = (url.searchParams.get('address') ?? '').trim()
      const accountId = (url.searchParams.get('account') ?? '').trim()
      json(res, 200, context.domain.coordinateLookup({ address, accountId }))
      return
    }

    if (pathname === '/api/coordinates/release' && method === 'POST') {
      let body: { accountId?: unknown; note?: unknown }
      try {
        body = (await readBody(req)) as { accountId?: unknown; note?: unknown }
      } catch {
        json(res, 400, { ok: false, error: 'body_invalid' })
        return
      }
      const accountId = typeof body.accountId === 'string' ? sanitizeId(body.accountId) : ''
      if (!accountId) {
        json(res, 400, { ok: false, error: 'account_required' })
        return
      }
      // 账号可能已被注销；孤儿归属仍按 ownerId 释放，不能在这里提前 404。
      const account = context.domain.findAccount(accountId)
      const note = noteOf(body)
      // 先备份分片，再解除归属；失败时保留原档。
      const backup = backupPlayerShard(
        options.dataDir,
        accountId,
        'before_homeworld_release',
        context.domain.getPlayer(accountId)
      )
      if (context.domain.getPlayer(accountId) && !backup) {
        json(res, 500, { ok: false, error: 'backup_failed' })
        return
      }
      const result = context.domain.releaseHomeworld(accountId, note || 'admin_release')
      if (!result.ok) {
        json(res, 400, { ok: false, error: result.error })
        return
      }
      const saved = context.domain.persistNow()
      auditWithEvent({
        type: 'admin.homeworld_release',
        accountId,
        accountName: account?.name ?? accountId,
        detail:
          `address=${result.address}；backup=${backup?.id ?? 'none'}` +
          `${account ? '' : '；account=deleted'}${note ? `；${note}` : ''}`
      })
      json(res, 200, { ok: true, address: result.address, addresses: result.addresses, backup, saved })
      return
    }

    // ------------------------------ 账号 ------------------------------
    if (pathname === '/api/accounts' && method === 'GET') {
      const listed = context.domain.listAccounts()
      const accountNameCounts = countNames(listed.map(account => account.name))
      const accounts = listed.map(account => {
        const player = context.domain.getPlayer(account.id)
        const duplicateCount = accountNameCounts.get(nameKey(account.name)) ?? 0
        return {
          ...account,
          duplicateName: duplicateCount > 1,
          duplicateCount,
          duplicateIds:
            duplicateCount > 1
              ? listed
                  .filter(item => item.id !== account.id && nameKey(item.name) === nameKey(account.name))
                  .map(item => item.id)
              : [],
          player: player
            ? {
                online: context.domain.isOnline(account.id),
                points: player.points,
                lastSeenAt: player.lastSeenAt,
                saveSize: saveInfo(account.id).sizeBytes
              }
            : null
        }
      })
      json(res, 200, { accounts })
      return
    }

    const accountMatch = pathname.match(/^\/api\/accounts\/([^/]+)(?:\/([a-z]+))?$/)
    if (accountMatch) {
      const accountId = sanitizeId(accountMatch[1]!)
      const action = accountMatch[2] ?? ''
      const account = context.domain.findAccount(accountId)
      if (!account) {
        json(res, 404, { ok: false, error: 'account_not_found' })
        return
      }

      if (!action && method === 'DELETE') {
        let note = ''
        try {
          note = noteOf(await readBody(req))
        } catch {
          note = ''
        }
        const beforeDelete = context.domain.getPlayer(accountId)
        if (beforeDelete && !backupPlayerShard(options.dataDir, accountId, 'before_account_delete', beforeDelete)) {
          json(res, 500, { ok: false, error: 'backup_failed' })
          return
        }
        const result = context.domain.removeAccount(accountId)
        if (!result.ok) {
          json(res, 400, { ok: false, error: result.error })
          return
        }
        context.domain.persistNow()
        auditWithEvent({
          type: 'admin.account_delete',
          accountId,
          accountName: account.name,
          detail: withNote(
            result.released.length ? `注销账号与存档；释放坐标=${result.released.join('、')}` : '注销账号与存档',
            note
          )
        })
        json(res, 200, { ok: true, released: result.released })
        return
      }

      if (action === 'merge' && method === 'POST') {
        let body: { mergeId?: unknown; saveMode?: unknown; note?: unknown }
        try {
          body = (await readBody(req)) as { mergeId?: unknown; saveMode?: unknown; note?: unknown }
        } catch (error) {
          json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
          return
        }
        const mergeId = typeof body.mergeId === 'string' ? body.mergeId : ''
        const saveMode = body.saveMode === 'merge' ? 'merge' : 'keep'
        if (!mergeId || mergeId === accountId) {
          json(res, 400, { ok: false, error: 'invalid_merge' })
          return
        }
        const mergedAccount = context.domain.findAccount(mergeId)
        if (!mergedAccount) {
          json(res, 404, { ok: false, error: 'account_not_found' })
          return
        }

        const keepPlayer = context.domain.getPlayer(accountId)
        const mergedPlayer = context.domain.getPlayer(mergeId)
        let keepBackup: ReturnType<typeof backupPlayerShard> = null
        let mergedBackup: ReturnType<typeof backupPlayerShard> = null
        if (keepPlayer) {
          keepBackup = backupPlayerShard(options.dataDir, accountId, 'before_merge', keepPlayer)
          if (!keepBackup) {
            json(res, 400, { ok: false, error: 'backup_failed' })
            return
          }
        }
        if (mergedPlayer) {
          mergedBackup = backupPlayerShard(options.dataDir, mergeId, 'before_merge_source', mergedPlayer)
          if (!mergedBackup) {
            json(res, 400, { ok: false, error: 'backup_failed' })
            return
          }
        }

        const merged = context.domain.mergeAccounts(accountId, mergeId, saveMode)
        if (!merged.ok) {
          json(res, 400, { ok: false, error: merged.error })
          return
        }
        const saveMigrated = merged.saveMigrated
        const mergedPlayerNow = context.domain.getPlayer(accountId)
        if (mergedPlayerNow) mergedPlayerNow.profile = { ...merged.account.profile }
        const saved = context.domain.persistNow()
        auditWithEvent({
          type: 'admin.account_merge',
          accountId,
          accountName: account.name,
          detail: withNote(
            `merged=${mergeId}/${merged.merged.name}；save=${saveMode}${saveMigrated ? '(migrated)' : ''}` +
              `${merged.adopted ? `；继承坐标=${merged.adopted}` : ''}` +
              `${merged.released.length ? `；释放坐标=${merged.released.join('、')}` : ''}` +
              `${merged.releaseError ? `；释放失败=${merged.releaseError}` : ''}`,
            noteOf(body)
          )
        })
        json(res, 200, {
          ok: true,
          saved,
          account: merged.account,
          merged: merged.merged,
          saveMode,
          saveMigrated,
          released: merged.released,
          ...(merged.adopted ? { adopted: merged.adopted } : {}),
          ...(merged.releaseError ? { releaseError: merged.releaseError } : {}),
          backup: keepBackup,
          mergedBackup
        })
        return
      }

      if (action === 'status' && method === 'POST') {
        let body: { status?: unknown; note?: unknown }
        try {
          body = (await readBody(req)) as { status?: unknown }
        } catch (error) {
          json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
          return
        }
        const status = body.status === 'disabled' ? 'disabled' : 'active'
        const result = context.domain.setStatus(accountId, status)
        if (!result.ok) {
          json(res, 400, { ok: false, error: result.error })
          return
        }
        if (status === 'disabled') context.domain.kick(accountId, 'account_disabled')
        context.domain.persistNow()
        auditWithEvent({
          type: status === 'disabled' ? 'admin.account_disable' : 'admin.account_enable',
          accountId,
          accountName: account.name,
          detail: withNote(status === 'disabled' ? '禁用账号' : '启用账号', noteOf(body))
        })
        json(res, 200, { ok: true, account: result.account })
        return
      }

      if (action === 'password' && method === 'POST') {
        let body: { password?: unknown; note?: unknown }
        try {
          body = (await readBody(req)) as { password?: unknown }
        } catch (error) {
          json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
          return
        }
        const password = typeof body.password === 'string' ? body.password : ''
        const result = context.domain.resetPassword(accountId, password)
        if (!result.ok) {
          json(res, accountErrorStatus(result.error), { ok: false, error: result.error })
          return
        }
        context.domain.kick(accountId, 'password_reset')
        context.domain.persistNow()
        auditWithEvent({
          type: 'admin.account_reset_password',
          accountId,
          accountName: account.name,
          detail: withNote('后台重置密码，玩家会被踢下线', noteOf(body))
        })
        json(res, 200, { ok: true, account: result.account })
        return
      }
    }

    // ------------------------------ 模组 ------------------------------
    if (pathname === '/api/mods' && method === 'GET') {
      const config = context.config.get()
      const manifests = readModDirectoryEntries(context.contentDir)
      const plugins = context.plugins() ?? []
      const byId = new Map(plugins.map(plugin => [plugin.pluginId, plugin]))
      const packs = manifests.map(item => {
        const plugin = byId.get(item.id)
        const disabled = config.disabledMods.includes(item.id) || config.disabledPlugins.includes(item.id)
        return {
          ...item,
          enabled: !disabled,
          packEnabled: !config.disabledMods.includes(item.id),
          pluginEnabled: !config.disabledPlugins.includes(item.id),
          pluginStatus: plugin?.status ?? null,
          codeHash: plugin?.codeHash ?? null,
          error: plugin?.error ?? null,
          behaviors: plugin?.behaviors.length ?? 0,
          systems: plugin?.systems.length ?? 0
        }
      })
      json(res, 200, {
        contentDir: context.contentDir,
        content: context.content(),
        packs,
        plugins: plugins.map(plugin => ({
          ...plugin,
          enabled: !config.disabledPlugins.includes(plugin.pluginId)
        })),
        disabledMods: config.disabledMods,
        disabledPlugins: config.disabledPlugins,
        safeMode: config.safeMode,
        staged: listStagedMods(options.dataDir),
        backups: listModBackups(options.dataDir),
        pins: readModPinsForAdmin(options.dataDir)
      })
      return
    }

    if (pathname === '/api/mods/upload' && method === 'POST') {
      let bytes: Buffer
      try {
        bytes = await readBinaryBody(req, 32 * 1024 * 1024)
      } catch (error) {
        json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
        return
      }
      const result = stageModUpload(options.dataDir, bytes)
      if (!result.ok) {
        json(res, 400, { ok: false, error: 'invalid_package', issues: result.issues })
        return
      }
      auditWithEvent({
        type: 'admin.mod_upload',
        detail: `${result.staged.id}@${result.staged.version} sha256=${result.staged.sha256.slice(0, 12)}`
      })
      json(res, 200, { ok: true, staged: result.staged, restartRequired: true })
      return
    }

    if (pathname === '/api/mods/staged' && method === 'GET') {
      json(res, 200, { staged: listStagedMods(options.dataDir) })
      return
    }

    const stagedEnable = pathname.match(/^\/api\/mods\/staged\/([0-9a-f]{8})\/enable$/)
    if (stagedEnable && method === 'POST') {
      const result = enableStagedMod(options.dataDir, context.contentDir, stagedEnable[1]!)
      if (!result.ok) {
        json(res, result.error === 'version_pinned' ? 409 : 404, result)
        return
      }
      auditWithEvent({
        type: 'admin.mod_enable',
        detail: `${result.id}@${result.version}${result.backupId ? ` backup=${result.backupId}` : ''}`
      })
      json(res, 200, result)
      return
    }

    if (pathname === '/api/mods/backups' && method === 'GET') {
      const id = url.searchParams.get('id') ?? undefined
      json(res, 200, { backups: listModBackups(options.dataDir, id) })
      return
    }

    const rollbackRoute = pathname.match(/^\/api\/mods\/([a-z0-9][a-z0-9-]{0,63})\/rollback$/)
    if (rollbackRoute && method === 'POST') {
      let body: { backupId?: unknown }
      try {
        body = (await readBody(req)) as { backupId?: unknown }
      } catch (error) {
        json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
        return
      }
      const backupId = typeof body.backupId === 'string' ? body.backupId : undefined
      const result = rollbackMod(options.dataDir, context.contentDir, rollbackRoute[1]!, backupId)
      if (!result.ok) {
        json(res, 404, result)
        return
      }
      auditWithEvent({
        type: 'admin.mod_rollback',
        detail: `${result.id} -> ${result.backupId}`
      })
      json(res, 200, result)
      return
    }

    const pinRoute = pathname.match(/^\/api\/mods\/([a-z0-9][a-z0-9-]{0,63})\/pin$/)
    if (pinRoute && method === 'POST') {
      let body: { version?: unknown }
      try {
        body = (await readBody(req)) as { version?: unknown }
      } catch (error) {
        json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
        return
      }
      const version = typeof body.version === 'string' && body.version.trim() ? body.version.trim() : null
      const result = setModPin(options.dataDir, pinRoute[1]!, version)
      if (!result.ok) {
        json(res, 400, result)
        return
      }
      auditWithEvent({
        type: 'admin.mod_pin',
        detail: version ? `${pinRoute[1]}@${version}` : `${pinRoute[1]} unpin`
      })
      json(res, 200, { ok: true, pins: readModPinsForAdmin(options.dataDir) })
      return
    }

    // ------------------------------ 审计 ------------------------------
    if (pathname === '/api/audit' && method === 'GET') {
      const limit = Number(url.searchParams.get('limit') ?? 100)
      const since = Number(url.searchParams.get('since') ?? '')
      const until = Number(url.searchParams.get('until') ?? '')
      const entries = searchAudit(options.dataDir, {
        limit: Number.isFinite(limit) ? limit : 100,
        type: url.searchParams.get('type') ?? undefined,
        actor: url.searchParams.get('actor') ?? undefined,
        q: url.searchParams.get('q') ?? undefined,
        since: Number.isFinite(since) && since > 0 ? since : undefined,
        until: Number.isFinite(until) && until > 0 ? until : undefined,
        riskOnly: url.searchParams.get('risk') === '1'
      })
      json(res, 200, {
        entries,
        total: entries.length,
        query: Object.fromEntries(url.searchParams)
      })
      return
    }

    if (pathname === '/api/audit/export' && method === 'GET') {
      const since = Number(url.searchParams.get('since') ?? '')
      const until = Number(url.searchParams.get('until') ?? '')
      const entries = searchAudit(options.dataDir, {
        limit: 500,
        type: url.searchParams.get('type') ?? undefined,
        actor: url.searchParams.get('actor') ?? undefined,
        q: url.searchParams.get('q') ?? undefined,
        since: Number.isFinite(since) && since > 0 ? since : undefined,
        until: Number.isFinite(until) && until > 0 ? until : undefined,
        riskOnly: url.searchParams.get('risk') === '1'
      })
      const csv = auditToCsv(entries)
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/csv; charset=utf-8')
      res.setHeader('Content-Disposition', `attachment; filename="audit-${new Date().toISOString().slice(0, 10)}.csv"`)
      res.setHeader('Cache-Control', 'no-store')
      res.end(csv)
      return
    }

    // ------------------------------ 后台密码 ------------------------------
    if (pathname === '/api/admin-password' && method === 'POST') {
      let body: { current?: unknown; next?: unknown }
      try {
        body = (await readBody(req)) as { current?: unknown; next?: unknown }
      } catch (error) {
        json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
        return
      }
      const current = typeof body.current === 'string' ? body.current : ''
      const next = typeof body.next === 'string' ? body.next : ''
      if (!auth.changePassword(current, next)) {
        json(res, 400, { ok: false, error: 'wrong_password_or_too_short' })
        return
      }
      auditWithEvent({ type: 'admin.password_change' })
      json(res, 200, { ok: true })
      return
    }

    json(res, 404, { ok: false, error: 'not_found' })
  }
  const server = http.createServer((req, res) => {
    const task = options.operations ? options.operations.run(() => handleAdmin(req, res)) : handleAdmin(req, res)
    void task.catch(error => {
      console.error('[admin] 请求处理失败', error)
      if (res.headersSent) res.destroy()
      else json(res, 503, { ok: false, error: 'save_unavailable' })
    })
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port, options.host, () => {
      server.off('error', reject)
      resolve()
    })
  })

  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : options.port

  return {
    port,
    generatedPassword: init.generatedPassword,
    close: async () => {
      // 告警与部署轮询定时器不持有句柄，但关服务时一起停掉，避免测试里泄漏 interval
      clearInterval(alertTimer)
      clearInterval(deployTimer)
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  }
}
