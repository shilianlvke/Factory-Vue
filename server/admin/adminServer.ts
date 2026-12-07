/**
 * 独立后台管理服务
 *
 * 与游戏服务同进程、不同端口（默认 25123），提供：
 * - 后台登录（Cookie + CSRF，登录限流）
 * - 联机配置（热配置 + 需重启配置）
 * - 在线存档列表 / 下载 / 备份 / 重置 / 删除 / 恢复
 * - 账号列表 / 解绑设备 / 禁用 / 重置密码 / 注销
 * - 内容包与插件目录、启用状态、运行时诊断
 * - 审计日志
 */
import http from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ContentHandshake } from '@/core/protocol'
import type { PluginDiagnostic } from '@/plugins/schema'
import type { ServerConfigStore } from '../config'
import { HOT_CONFIG_KEYS, RESTART_CONFIG_KEYS } from '../config'
import type { OnlineConfig } from '../config'
import type { AdminDomainService } from './adminDomain'
import { appendAudit, readAudit } from '../audit'
import { readModDirectoryEntries } from '../modCatalog'
import {
  listModBackups,
  listStagedMods,
  readModPinsForAdmin,
  rollbackMod,
  enableStagedMod,
  setModPin,
  stageModUpload
} from '../modAdmin'
import { backupPlayerShard, listPlayerBackups, playerShardInfo, readPlayerBackup, removePlayerShard } from '../persist'
import { AdminAuth, ADMIN_COOKIE } from './adminAuth'
import { ADMIN_HTML } from './adminUi'

export interface AdminContext {
  dataDir: string
  serverPort: number
  startedAt: number
  contentDir: string
  /** 领域服务：后台只能通过它读写世界与账号 */
  domain: AdminDomainService
  config: ServerConfigStore
  content: () => ContentHandshake
  plugins: () => PluginDiagnostic[] | null
  pluginSimHash: () => string | null
}

export interface AdminServerOptions {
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

const now = (): number => Date.now()

const json = (res: ServerResponse, status: number, payload: unknown, extra: Record<string, string> = {}): void => {
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Content-Length', Buffer.byteLength(body))
  res.setHeader('Cache-Control', 'no-store')
  for (const [key, value] of Object.entries(extra)) res.setHeader(key, value)
  res.end(body)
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

const readBody = (req: IncomingMessage): Promise<unknown> =>
  new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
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

export const startAdminServer = async (options: AdminServerOptions): Promise<RunningAdminServer> => {
  const { context } = options
  const auth = new AdminAuth(options.dataDir, { totpSecret: options.totpSecret })
  const init = auth.init(options.adminPassword)

  const server = http.createServer(async (req, res) => {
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
        appendAudit(options.dataDir, `admin:${address}`, { type: 'admin.login_failed', detail: result.error })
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
      appendAudit(options.dataDir, `admin:${address}`, { type: 'admin.login' })
      json(res, 200, { ok: true, csrf: result.session.csrf, expiresAt: result.session.expiresAt })
      return
    }

    if (pathname === '/api/logout' && method === 'POST') {
      if (session) {
        auth.logout(session.id)
        appendAudit(options.dataDir, `admin:${address}`, { type: 'admin.logout' })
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

    // ------------------------------ 总览 ------------------------------
    if (pathname === '/api/overview' && method === 'GET') {
      const accounts = context.domain.listAccounts()
      const plugins = context.plugins() ?? []
      const stats = context.domain.stats()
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
          dataDir: context.dataDir,
          contentDir: context.contentDir
        },
        content: context.content(),
        plugins: {
          total: plugins.length,
          loaded: plugins.filter(plugin => plugin.status === 'loaded').length,
          errors: plugins.filter(plugin => plugin.status === 'error').length,
          simHash: context.pluginSimHash()
        },
        config: context.config.get(),
        audit: readAudit(options.dataDir, 6)
      })
      return
    }

    // ------------------------------ 联机配置 ------------------------------
    if (pathname === '/api/config' && method === 'GET') {
      json(res, 200, {
        config: context.config.get(),
        hotKeys: [...HOT_CONFIG_KEYS],
        restartKeys: [...RESTART_CONFIG_KEYS]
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
      const patch =
        body && typeof body === 'object' && !Array.isArray(body) ? ((body as { config?: unknown }).config ?? body) : {}
      const change = context.config.update(patch as Partial<OnlineConfig>)
      appendAudit(options.dataDir, `admin:${address}`, {
        type: 'admin.config',
        detail:
          change.changed.join(',') +
          (change.restartRequired.length ? `；需重启：${change.restartRequired.join(',')}` : '')
      })
      json(res, 200, {
        ok: true,
        config: change.config,
        changed: change.changed,
        restartRequired: change.restartRequired
      })
      return
    }

    // ------------------------------ 在线存档 ------------------------------
    if (pathname === '/api/saves' && method === 'GET') {
      const accountList = context.domain.listAccounts()
      const names = new Map(accountList.map(account => [account.id, account.name]))
      const accountNameCounts = countNames(accountList.map(account => account.name))
      const saveNameCounts = countNames(context.domain.listPlayers().map(player => player.name))
      const saves = context.domain.listSaveSummaries().map(save => {
        const info = playerShardInfo(options.dataDir, save.id)
        const accountName = names.get(save.accountId) ?? save.name
        const activeContent = context.content()
        const savePlugins = save.saveMeta?.plugins ?? []
        const savePacks = save.saveMeta?.contentPacks ?? []
        const activePluginIds = new Set((context.plugins() ?? []).map(plugin => plugin.pluginId))
        const activePackIds = new Set(activeContent.packs.map(pack => pack.id))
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
          legacySave: !save.saveMeta
        }
      })
      json(res, 200, { saves, content: context.content() })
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
        json(res, 200, { save: player, backups: listPlayerBackups(options.dataDir, playerId) })
        return
      }

      if (action === 'download' && method === 'GET') {
        const payload = JSON.stringify(player, null, 2)
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Content-Disposition', `attachment; filename="${playerId.replace(/[^a-zA-Z0-9._-]/g, '_')}.json"`)
        res.setHeader('Cache-Control', 'no-store')
        res.end(payload)
        appendAudit(options.dataDir, `admin:${address}`, {
          type: 'admin.save_download',
          accountId: playerId,
          accountName: player.name
        })
        return
      }

      if (action === 'backups' && method === 'GET') {
        json(res, 200, { backups: listPlayerBackups(options.dataDir, playerId) })
        return
      }

      if (action === 'backup' && method === 'POST') {
        const meta = backupPlayerShard(options.dataDir, playerId, 'manual', player)
        if (!meta) {
          json(res, 400, { ok: false, error: 'backup_failed' })
          return
        }
        appendAudit(options.dataDir, `admin:${address}`, {
          type: 'admin.save_backup',
          accountId: playerId,
          accountName: player.name,
          detail: meta.id
        })
        json(res, 200, { ok: true, backup: meta })
        return
      }

      if (action === 'reset' && method === 'POST') {
        const meta = backupPlayerShard(options.dataDir, playerId, 'before_reset', player)
        const result = context.domain.resetSave(playerId)
        removePlayerShard(options.dataDir, playerId)
        const saved = context.domain.persistNow()
        appendAudit(options.dataDir, `admin:${address}`, {
          type: 'admin.save_reset',
          accountId: playerId,
          accountName: player.name,
          detail: meta ? `backup=${meta.id}` : 'no_backup'
        })
        json(res, 200, { ok: result.ok, saved, wasOnline: result.wasOnline, backup: meta })
        return
      }

      if (action === 'restore' && method === 'POST') {
        let body: { backupId?: unknown }
        try {
          body = (await readBody(req)) as { backupId?: unknown }
        } catch (error) {
          json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
          return
        }
        const backupId = typeof body.backupId === 'string' ? body.backupId : ''
        const restored = readPlayerBackup(options.dataDir, backupId)
        if (!restored || restored.id !== playerId) {
          json(res, 400, { ok: false, error: 'backup_not_found' })
          return
        }
        const safety = backupPlayerShard(options.dataDir, playerId, 'before_restore', player)
        const ok = context.domain.restoreSave(restored)
        const saved = ok ? context.domain.persistNow() : false
        appendAudit(options.dataDir, `admin:${address}`, {
          type: 'admin.save_restore',
          accountId: playerId,
          accountName: player.name,
          detail: `backup=${backupId}${safety ? `；safety=${safety.id}` : ''}`
        })
        json(res, 200, { ok, saved, backup: safety })
        return
      }

      if (action === 'migrate' && method === 'POST') {
        let body: { sourceId?: unknown; mode?: unknown }
        try {
          body = (await readBody(req)) as { sourceId?: unknown; mode?: unknown }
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
        appendAudit(options.dataDir, `admin:${address}`, {
          type: 'admin.save_migrate',
          accountId: playerId,
          accountName: player.name,
          detail: `source=${sourceId}；mode=${mode}；backup=${safety.id}${sourceSafety ? `；sourceBackup=${sourceSafety.id}` : ''}`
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
        const meta = backupPlayerShard(options.dataDir, playerId, 'before_delete', player)
        const result = context.domain.deleteSave(playerId)
        removePlayerShard(options.dataDir, playerId)
        const saved = context.domain.persistNow()
        appendAudit(options.dataDir, `admin:${address}`, {
          type: 'admin.save_delete',
          accountId: playerId,
          accountName: player.name,
          detail: meta ? `backup=${meta.id}` : 'no_backup'
        })
        json(res, 200, { ok: result.ok, saved, wasOnline: result.wasOnline, backup: meta })
        return
      }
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
                saveSize: playerShardInfo(options.dataDir, account.id).sizeBytes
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
        backupPlayerShard(options.dataDir, accountId, 'before_account_delete', context.domain.getPlayer(accountId))
        const result = context.domain.removeAccount(accountId)
        if (!result.ok) {
          json(res, 400, { ok: false, error: result.error })
          return
        }
        removePlayerShard(options.dataDir, accountId)
        context.domain.persistNow()
        appendAudit(options.dataDir, `admin:${address}`, {
          type: 'admin.account_delete',
          accountId,
          accountName: account.name
        })
        json(res, 200, { ok: true })
        return
      }

      if (action === 'merge' && method === 'POST') {
        let body: { mergeId?: unknown; saveMode?: unknown }
        try {
          body = (await readBody(req)) as { mergeId?: unknown; saveMode?: unknown }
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
        removePlayerShard(options.dataDir, mergeId)
        const mergedPlayerNow = context.domain.getPlayer(accountId)
        if (mergedPlayerNow) mergedPlayerNow.profile = { ...merged.account.profile }
        const saved = context.domain.persistNow()
        appendAudit(options.dataDir, `admin:${address}`, {
          type: 'admin.account_merge',
          accountId,
          accountName: account.name,
          detail: `merged=${mergeId}/${merged.merged.name}；devices=${merged.devicesMoved}；save=${saveMode}${saveMigrated ? '(migrated)' : ''}`
        })
        json(res, 200, {
          ok: true,
          saved,
          account: merged.account,
          merged: merged.merged,
          devicesMoved: merged.devicesMoved,
          saveMode,
          saveMigrated,
          backup: keepBackup,
          mergedBackup
        })
        return
      }

      if (action === 'unbind' && method === 'POST') {
        let body: { deviceId?: unknown }
        try {
          body = (await readBody(req)) as { deviceId?: unknown }
        } catch (error) {
          json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
          return
        }
        const deviceId = typeof body.deviceId === 'string' ? body.deviceId : ''
        const result = context.domain.unbindDevice(accountId, deviceId)
        if (!result.ok) {
          json(res, accountErrorStatus(result.error), { ok: false, error: result.error })
          return
        }
        if (context.domain.deviceOf(accountId) === deviceId) context.domain.kick(accountId, 'device_unbound')
        context.domain.persistNow()
        appendAudit(options.dataDir, `admin:${address}`, {
          type: 'admin.device_unbind',
          accountId,
          accountName: account.name,
          deviceId
        })
        json(res, 200, { ok: true, account: result.account })
        return
      }

      if (action === 'status' && method === 'POST') {
        let body: { status?: unknown }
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
        appendAudit(options.dataDir, `admin:${address}`, {
          type: status === 'disabled' ? 'admin.account_disable' : 'admin.account_enable',
          accountId,
          accountName: account.name
        })
        json(res, 200, { ok: true, account: result.account })
        return
      }

      if (action === 'password' && method === 'POST') {
        let body: { password?: unknown }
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
        appendAudit(options.dataDir, `admin:${address}`, {
          type: 'admin.account_reset_password',
          accountId,
          accountName: account.name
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
      appendAudit(options.dataDir, `admin:${address}`, {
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
      appendAudit(options.dataDir, `admin:${address}`, {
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
      appendAudit(options.dataDir, `admin:${address}`, {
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
      appendAudit(options.dataDir, `admin:${address}`, {
        type: 'admin.mod_pin',
        detail: version ? `${pinRoute[1]}@${version}` : `${pinRoute[1]} unpin`
      })
      json(res, 200, { ok: true, pins: readModPinsForAdmin(options.dataDir) })
      return
    }

    // ------------------------------ 审计 ------------------------------
    if (pathname === '/api/audit' && method === 'GET') {
      const limit = Number(url.searchParams.get('limit') ?? 100)
      json(res, 200, { entries: readAudit(options.dataDir, Number.isFinite(limit) ? limit : 100) })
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
      appendAudit(options.dataDir, `admin:${address}`, { type: 'admin.password_change' })
      json(res, 200, { ok: true })
      return
    }

    json(res, 404, { ok: false, error: 'not_found' })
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
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  }
}
