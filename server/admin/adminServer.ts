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
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { ContentHandshake } from '@/core/protocol'
import type { PluginDiagnostic, PluginManifest } from '@/plugins/schema'
import type { ServerState } from '../state'
import type { Room } from '../room'
import type { ServerConfigStore } from '../config'
import { HOT_CONFIG_KEYS, RESTART_CONFIG_KEYS } from '../config'
import type { OnlineConfig } from '../config'
import type { AccountService } from '../accounts'
import { appendAudit, readAudit } from '../audit'
import {
  backupPlayerShard,
  listPlayerBackups,
  playerShardInfo,
  readPlayerBackup,
  removePlayerShard
} from '../persist'
import { AdminAuth, ADMIN_COOKIE } from './adminAuth'
import { ADMIN_HTML } from './adminUi'

export interface AdminContext {
  dataDir: string
  serverPort: number
  startedAt: number
  contentDir: string
  room: Room
  state: ServerState
  config: ServerConfigStore
  accounts: AccountService
  content: () => ContentHandshake
  plugins: () => PluginDiagnostic[] | null
  pluginSimHash: () => string | null
}

export interface AdminServerOptions {
  port: number
  host: string
  dataDir: string
  adminPassword?: string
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

const clientAddress = (req: IncomingMessage): string => {
  const forwarded = req.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded) return forwarded.split(',')[0]!.trim()
  return req.socket.remoteAddress ?? 'unknown'
}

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

const accountNameMap = (accounts: AccountService): Map<string, string> =>
  new Map(accounts.listAccounts().map(account => [account.id, account.name]))

const readDirManifests = (dir: string): Array<{
  dirName: string
  kind: 'content' | 'plugin'
  id: string
  name: string
  version: string
  hasPack: boolean
  hasPlugin: boolean
}> => {
  if (!existsSync(dir)) return []
  const out: Array<{
    dirName: string
    kind: 'content' | 'plugin'
    id: string
    name: string
    version: string
    hasPack: boolean
    hasPlugin: boolean
  }> = []
  const entries = readdirSync(dir)
  for (const name of entries) {
    const folder = join(dir, name)
    if (!statSync(folder).isDirectory()) continue
    let packId = ''
    let packName = ''
    let packVersion = '0.0.0'
    let plugin: PluginManifest | null = null
    const packFile = join(folder, 'pack.json')
    if (existsSync(packFile)) {
      try {
        const pack = JSON.parse(readFileSync(packFile, 'utf8')) as { id?: string; name?: string; version?: string }
        packId = pack.id ?? ''
        packName = pack.name ?? packId
        packVersion = pack.version ?? '0.0.0'
      } catch {
        // 坏包在插件诊断/启动日志里会体现
      }
    }
    const manifestFile = join(folder, 'manifest.json')
    if (existsSync(manifestFile)) {
      try {
        plugin = JSON.parse(readFileSync(manifestFile, 'utf8')) as PluginManifest
      } catch {
        plugin = null
      }
    }
    const id = plugin?.id || packId || name
    out.push({
      dirName: name,
      kind: plugin ? 'plugin' : 'content',
      id,
      name: plugin?.name || packName || name,
      version: plugin?.version || packVersion,
      hasPack: Boolean(packId),
      hasPlugin: Boolean(plugin)
    })
  }
  return out
}

const accountErrorStatus = (error: string): number => {
  if (error === 'not_found') return 404
  if (error === 'wrong_password' || error === 'password_required') return 403
  return 400
}

export const startAdminServer = async (options: AdminServerOptions): Promise<RunningAdminServer> => {
  const { context } = options
  const auth = new AdminAuth(options.dataDir)
  const init = auth.init(options.adminPassword)

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const pathname = url.pathname
    const method = (req.method ?? 'GET').toUpperCase()
    const address = clientAddress(req)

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
        json(res, 200, { authenticated: false })
        return
      }
      json(res, 200, { authenticated: true, csrf: session.csrf, expiresAt: session.expiresAt })
      return
    }

    if (pathname === '/api/login' && method === 'POST') {
      let body: { password?: unknown }
      try {
        body = (await readBody(req)) as { password?: unknown }
      } catch (error) {
        json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
        return
      }
      const password = typeof body.password === 'string' ? body.password : ''
      const result = auth.login(password, address)
      if (!result.ok) {
        appendAudit(options.dataDir, `admin:${address}`, { type: 'admin.login_failed', detail: result.error })
        json(res, result.error === 'too_many_attempts' ? 429 : 401, { ok: false, error: result.error })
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
      const accounts = context.accounts.listAccounts()
      const plugins = context.plugins() ?? []
      json(res, 200, {
        server: {
          port: context.serverPort,
          uptime: Math.floor((now() - context.startedAt) / 1000),
          startedAt: context.startedAt,
          online: context.room.onlineCount,
          players: context.room.playerCount,
          accounts: accounts.length,
          saves: Object.keys(context.state.players).length,
          tick: context.room.tickCount,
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
      const patch = body && typeof body === 'object' && !Array.isArray(body)
        ? (body as { config?: unknown }).config ?? body
        : {}
      const change = context.config.update(patch as Partial<OnlineConfig>)
      appendAudit(options.dataDir, `admin:${address}`, {
        type: 'admin.config',
        detail: change.changed.join(',') + (change.restartRequired.length ? `；需重启：${change.restartRequired.join(',')}` : '')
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
      const names = accountNameMap(context.accounts)
      const saves = context.room.playerSaveSummaries().map(save => {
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
        return {
          ...save,
          accountName,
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
      const player = context.state.players[playerId]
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
        appendAudit(options.dataDir, `admin:${address}`, { type: 'admin.save_download', accountId: playerId, accountName: player.name })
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
        appendAudit(options.dataDir, `admin:${address}`, { type: 'admin.save_backup', accountId: playerId, accountName: player.name, detail: meta.id })
        json(res, 200, { ok: true, backup: meta })
        return
      }

      if (action === 'reset' && method === 'POST') {
        const meta = backupPlayerShard(options.dataDir, playerId, 'before_reset', player)
        const result = context.room.resetPlayerSave(playerId)
        removePlayerShard(options.dataDir, playerId)
        const saved = context.room.persistNow()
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
        const ok = context.room.replacePlayerSave(restored)
        const saved = ok ? context.room.persistNow() : false
        appendAudit(options.dataDir, `admin:${address}`, {
          type: 'admin.save_restore',
          accountId: playerId,
          accountName: player.name,
          detail: `backup=${backupId}${safety ? `；safety=${safety.id}` : ''}`
        })
        json(res, 200, { ok, saved, backup: safety })
        return
      }

      if (!action && method === 'DELETE') {
        const meta = backupPlayerShard(options.dataDir, playerId, 'before_delete', player)
        const result = context.room.deletePlayerSave(playerId)
        removePlayerShard(options.dataDir, playerId)
        const saved = context.room.persistNow()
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
      const accounts = context.accounts.listAccounts().map(account => {
        const player = context.state.players[account.id]
        return {
          ...account,
          player: player
            ? {
                online: context.room.onlinePlayerIds().includes(account.id),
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
      const account = context.accounts.findById(accountId)
      if (!account) {
        json(res, 404, { ok: false, error: 'account_not_found' })
        return
      }

      if (!action && method === 'DELETE') {
        backupPlayerShard(options.dataDir, accountId, 'before_account_delete', context.state.players[accountId])
        const result = context.accounts.adminDeleteAccount(accountId)
        if (!result.ok) {
          json(res, 400, { ok: false, error: result.error })
          return
        }
        context.room.deletePlayerSave(accountId)
        removePlayerShard(options.dataDir, accountId)
        context.room.persistNow()
        appendAudit(options.dataDir, `admin:${address}`, {
          type: 'admin.account_delete',
          accountId,
          accountName: account.name
        })
        json(res, 200, { ok: true })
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
        const result = context.accounts.adminUnbindDevice(accountId, deviceId)
        if (!result.ok) {
          json(res, accountErrorStatus(result.error), { ok: false, error: result.error })
          return
        }
        if (context.room.deviceOf(accountId) === deviceId) context.room.kick(accountId, 'device_unbound')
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
        const result = context.accounts.setStatus(accountId, status)
        if (!result.ok) {
          json(res, 400, { ok: false, error: result.error })
          return
        }
        if (status === 'disabled') context.room.kick(accountId, 'account_disabled')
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
        const result = context.accounts.adminResetPassword(accountId, password)
        if (!result.ok) {
          json(res, accountErrorStatus(result.error), { ok: false, error: result.error })
          return
        }
        context.room.kick(accountId, 'password_reset')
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
      const manifests = readDirManifests(context.contentDir)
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
        safeMode: config.safeMode
      })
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
