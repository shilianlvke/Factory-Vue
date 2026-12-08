import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ProgressionAdminService } from '../progression/adminService'
import type { LeaderboardService } from '../progression/leaderboardService'
import { AdminProgressionError as ProgressionError } from '../progression/adminService'
import type { LeaderboardQuery } from '@/logic/progression/contracts'
import { catalogRevision } from '@/logic/progression/catalog'

const MAX_BODY = 5 * 1024 * 1024

const json = (res: ServerResponse, status: number, payload: unknown, extra: Record<string, string> = {}): void => {
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Content-Length', Buffer.byteLength(body))
  res.setHeader('Cache-Control', 'no-store')
  for (const [key, value] of Object.entries(extra)) res.setHeader(key, value)
  res.end(body)
}

const readBody = (req: IncomingMessage): Promise<Record<string, unknown>> =>
  new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new ProgressionError(413, 'body_too_large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      if (!raw.trim()) return resolve({})
      try {
        const parsed = JSON.parse(raw) as unknown
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid')
        resolve(parsed as Record<string, unknown>)
      } catch {
        reject(new ProgressionError(400, 'invalid_json'))
      }
    })
    req.on('error', reject)
  })

const queryInt = (url: URL, key: string, fallback?: number): number | undefined => {
  const raw = url.searchParams.get(key)
  if (raw === null || raw === '') return fallback
  const value = Number(raw)
  return Number.isFinite(value) ? Math.floor(value) : fallback
}

const statusOf = (url: URL): 'published' | 'draft' =>
  url.searchParams.get('status') === 'published' ? 'published' : 'draft'

export interface ProgressionRouteContext {
  progression: ProgressionAdminService
  leaderboard: LeaderboardService
  audit: (type: string, detail?: string) => void
}

const fail = (res: ServerResponse, error: unknown): void => {
  if (error instanceof ProgressionError) {
    json(res, error.status, { ok: false, error: error.message, issues: error.issues })
    return
  }
  const message = (error as Error).message ?? 'internal_error'
  if (message === 'conflict') json(res, 409, { ok: false, error: 'version_conflict' })
  else if (message.startsWith('catalog_invalid')) json(res, 400, { ok: false, error: 'catalog_invalid' })
  else json(res, 500, { ok: false, error: 'internal_error' })
}

/**
 * 进度后台路由。调用方已完成登录与 CSRF 校验；本模块只负责业务与审计。
 * 返回 true 表示路径已命中。
 */
export const handleProgressionRoute = async (
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  method: string,
  ctx: ProgressionRouteContext
): Promise<boolean> => {
  const pathname = url.pathname
  if (!pathname.startsWith('/api/progression') && pathname !== '/api/leaderboard' && !pathname.startsWith('/api/leaderboard/')) return false

  try {
    if (pathname === '/api/progression/catalog' && method === 'GET') {
      const status = statusOf(url)
      if (url.searchParams.get('full') === '1') {
        const catalog = ctx.progression.getCatalog(status)
        json(res, 200, { ok: true, status, catalog, revision: catalog.revision, version: catalog.version })
      } else {
        const summary = ctx.progression.summary()
        const draft = ctx.progression.getCatalog('draft')
        const validation = ctx.progression.validateDraft()
        json(res, 200, {
          ok: true,
          published: summary.published,
          draft: summary.draft,
          validation: validation.validation,
          diff: validation.diff,
          draftRevision: catalogRevision(draft)
        })
      }
      return true
    }

    if (pathname === '/api/progression/quests' && method === 'GET') {
      const result = ctx.progression.listQuests(statusOf(url), {
        search: url.searchParams.get('search') ?? undefined,
        chapter: queryInt(url, 'chapter'),
        source: url.searchParams.get('source') ?? undefined,
        enabled: url.searchParams.get('enabled') ?? undefined
      })
      json(res, 200, { ok: true, ...result })
      return true
    }

    if (pathname === '/api/progression/quests' && method === 'POST') {
      const body = await readBody(req)
      const summary = await ctx.progression.createQuest(body as never, 'admin', queryInt(url, 'version'))
      ctx.audit('admin.progression.quest.create', `任务 ${String(body.id)} · draft v${summary.version}`)
      json(res, 200, { ok: true, draft: summary })
      return true
    }

    const questMatch = pathname.match(/^\/api\/progression\/quests\/([^/]+)(?:\/(restore|duplicate))?$/)
    if (questMatch) {
      const id = decodeURIComponent(questMatch[1]!)
      const action = questMatch[2]
      if (action === 'restore' && method === 'POST') {
        const summary = await ctx.progression.restoreQuest(id, 'admin', queryInt(url, 'version'))
        ctx.audit('admin.progression.quest.restore', id)
        json(res, 200, { ok: true, draft: summary })
        return true
      }
      if (action === 'duplicate' && method === 'POST') {
        const body = await readBody(req)
        const newId = String(body.id ?? '')
        const summary = await ctx.progression.duplicateQuest(id, newId, 'admin', queryInt(url, 'version'))
        ctx.audit('admin.progression.quest.create', `${id} → ${newId}`)
        json(res, 200, { ok: true, draft: summary })
        return true
      }
      if (!action && method === 'GET') {
        json(res, 200, { ok: true, quest: ctx.progression.getQuest(id, statusOf(url)) })
        return true
      }
      if (!action && method === 'PUT') {
        const body = await readBody(req)
        const summary = await ctx.progression.updateQuest(id, body as never, 'admin', queryInt(url, 'version'), queryInt(url, 'itemVersion'))
        ctx.audit('admin.progression.quest.update', id)
        json(res, 200, { ok: true, draft: summary })
        return true
      }
      if (!action && method === 'DELETE') {
        const mode = url.searchParams.get('mode') === 'purge' ? 'purge' : 'retire'
        const reason = url.searchParams.get('reason') ?? undefined
        const summary = await ctx.progression.deleteQuest(id, mode, 'admin', reason, queryInt(url, 'version'))
        ctx.audit(mode === 'purge' ? 'admin.progression.quest.purge' : 'admin.progression.quest.retire', id)
        json(res, 200, { ok: true, draft: summary })
        return true
      }
    }

    if (pathname === '/api/progression/achievements' && method === 'GET') {
      const result = ctx.progression.listAchievements(statusOf(url), {
        search: url.searchParams.get('search') ?? undefined,
        source: url.searchParams.get('source') ?? undefined,
        enabled: url.searchParams.get('enabled') ?? undefined
      })
      json(res, 200, { ok: true, ...result })
      return true
    }

    if (pathname === '/api/progression/achievements' && method === 'POST') {
      const body = await readBody(req)
      const summary = await ctx.progression.createAchievement(body as never, 'admin', queryInt(url, 'version'))
      ctx.audit('admin.progression.achievement.create', String(body.id))
      json(res, 200, { ok: true, draft: summary })
      return true
    }

    const achievementMatch = pathname.match(/^\/api\/progression\/achievements\/([^/]+)(?:\/(restore))?$/)
    if (achievementMatch) {
      const id = decodeURIComponent(achievementMatch[1]!)
      const action = achievementMatch[2]
      if (action === 'restore' && method === 'POST') {
        const summary = await ctx.progression.restoreAchievement(id, 'admin', queryInt(url, 'version'))
        ctx.audit('admin.progression.achievement.restore', id)
        json(res, 200, { ok: true, draft: summary })
        return true
      }
      if (!action && method === 'GET') {
        json(res, 200, { ok: true, achievement: ctx.progression.getAchievement(id, statusOf(url)) })
        return true
      }
      if (!action && method === 'PUT') {
        const body = await readBody(req)
        const summary = await ctx.progression.updateAchievement(id, body as never, 'admin', queryInt(url, 'version'), queryInt(url, 'itemVersion'))
        ctx.audit('admin.progression.achievement.update', id)
        json(res, 200, { ok: true, draft: summary })
        return true
      }
      if (!action && method === 'DELETE') {
        const mode = url.searchParams.get('mode') === 'purge' ? 'purge' : 'retire'
        const summary = await ctx.progression.deleteAchievement(id, mode, 'admin', url.searchParams.get('reason') ?? undefined, queryInt(url, 'version'))
        ctx.audit(mode === 'purge' ? 'admin.progression.achievement.purge' : 'admin.progression.achievement.retire', id)
        json(res, 200, { ok: true, draft: summary })
        return true
      }
    }

    if (pathname === '/api/progression/validate' && method === 'POST') {
      const result = ctx.progression.validateDraft()
      json(res, 200, { ok: result.validation.ok, ...result })
      return true
    }

    if (pathname === '/api/progression/publish' && method === 'POST') {
      const body = await readBody(req)
      if (body.maintenance !== true) {
        json(res, 409, { ok: false, error: 'maintenance_window_required' })
        return true
      }
      const summary = await ctx.progression.publish('admin', typeof body.note === 'string' ? body.note : undefined, queryInt(url, 'version'))
      ctx.audit('admin.progression.catalog.publish', `v${summary.version} · ${summary.revision}`)
      json(res, 200, { ok: true, published: summary })
      return true
    }

    if (pathname === '/api/progression/rollback' && method === 'POST') {
      const body = await readBody(req)
      const version = Number(body.version)
      if (!Number.isFinite(version)) throw new ProgressionError(400, 'version_required')
      const summary = await ctx.progression.rollback(version, 'admin', typeof body.note === 'string' ? body.note : undefined)
      ctx.audit('admin.progression.catalog.rollback', `v${summary.version} · ${summary.revision}`)
      json(res, 200, { ok: true, published: summary })
      return true
    }

    if (pathname === '/api/progression/baseline' && method === 'GET') {
      json(res, 200, { ok: true, baseline: await ctx.progression.getBaseline() })
      return true
    }

    if (pathname === '/api/progression/baseline/restore' && method === 'POST') {
      const body = await readBody(req)
      const scope = body.scope === 'full' ? 'full' : 'builtin-only'
      const summary = await ctx.progression.restoreBaseline(scope, 'admin', typeof body.note === 'string' ? body.note : undefined)
      ctx.audit('admin.progression.baseline.restore', `${scope} · v${summary.version}`)
      json(res, 200, { ok: true, published: summary })
      return true
    }

    if (pathname === '/api/progression/backups' && method === 'GET') {
      json(res, 200, { ok: true, backups: await ctx.progression.listBackups() })
      return true
    }

    const backupMatch = pathname.match(/^\/api\/progression\/backups\/([^/]+)(?:\/(restore))?$/)
    if (backupMatch) {
      const id = decodeURIComponent(backupMatch[1]!)
      if (method === 'GET' && !backupMatch[2]) {
        json(res, 200, { ok: true, backup: await ctx.progression.readBackup(id) })
        return true
      }
      if (method === 'POST' && backupMatch[2] === 'restore') {
        const summary = await ctx.progression.restoreBackup(id, 'admin')
        ctx.audit('admin.progression.backup.restore', id)
        json(res, 200, { ok: true, published: summary })
        return true
      }
    }

    if (pathname === '/api/progression/import' && method === 'POST') {
      const body = await readBody(req)
      const raw = body.catalog ?? body
      const summary = await ctx.progression.importDraft(raw as never, 'admin', '导入 JSON', queryInt(url, 'version'))
      ctx.audit('admin.progression.catalog.import', `draft v${summary.version}`)
      json(res, 200, { ok: true, draft: summary })
      return true
    }

    if (pathname === '/api/progression/export' && method === 'GET') {
      const status = statusOf(url)
      const catalog = ctx.progression.getCatalog(status)
      const body = JSON.stringify({ schemaVersion: 1, kind: status, revision: catalog.revision, version: catalog.version, catalog }, null, 2)
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.setHeader('Content-Disposition', `attachment; filename="progression-${status}-v${catalog.version}.json"`)
      res.setHeader('Content-Length', Buffer.byteLength(body))
      res.end(body)
      return true
    }

    if (pathname === '/api/progression/players' && method === 'GET') {
      const players = ctx.leaderboard.query({ category: 'production', page: 1, pageSize: 100 }).entries
      json(res, 200, { ok: true, players })
      return true
    }

    const playerProgressMatch = pathname.match(/^\/api\/progression\/players\/([^/]+)(?:\/export)?$/)
    if (playerProgressMatch && method === 'GET') {
      const id = decodeURIComponent(playerProgressMatch[1]!)
      const data = await ctx.progression.playerProgress(id)
      json(res, 200, { ok: true, player: data })
      return true
    }

    if (pathname === '/api/leaderboard/refresh' && method === 'POST') {
      ctx.leaderboard.invalidate()
      ctx.audit('admin.leaderboard.refresh')
      json(res, 200, { ok: true })
      return true
    }

    if (pathname === '/api/leaderboard/export' && method === 'GET') {
      const query: LeaderboardQuery = {
        category: url.searchParams.get('category') === 'launchCount'
          ? 'launchCount'
          : url.searchParams.get('category') === 'maxWave'
            ? 'maxWave'
            : url.searchParams.get('category') === 'outposts'
              ? 'outposts'
              : 'production',
        cycle: queryInt(url, 'cycle'),
        page: 1,
        pageSize: 100,
        search: url.searchParams.get('search') ?? undefined
      }
      const body = ctx.leaderboard.csv(query)
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/csv; charset=utf-8')
      res.setHeader('Content-Disposition', 'attachment; filename="leaderboard.csv"')
      res.setHeader('Content-Length', Buffer.byteLength(body))
      res.setHeader('Cache-Control', 'no-store')
      res.end(body)
      return true
    }

    if (pathname === '/api/leaderboard' && method === 'GET') {
      const categoryParam = url.searchParams.get('category')
      const category =
        categoryParam === 'launchCount' || categoryParam === 'maxWave' || categoryParam === 'outposts' ? categoryParam : 'production'
      const query: LeaderboardQuery = {
        category,
        cycle: queryInt(url, 'cycle'),
        page: queryInt(url, 'page', 1)!,
        pageSize: queryInt(url, 'pageSize', 20)!,
        search: url.searchParams.get('search') ?? undefined
      }
      json(res, 200, { ok: true, page: ctx.leaderboard.query(query) })
      return true
    }

    const leaderboardPlayerMatch = pathname.match(/^\/api\/leaderboard\/player\/([^/]+)$/)
    if (leaderboardPlayerMatch && method === 'GET') {
      const id = decodeURIComponent(leaderboardPlayerMatch[1]!)
      const result = ctx.leaderboard.player(id)
      if (!result) {
        json(res, 404, { ok: false, error: 'player_not_found' })
        return true
      }
      json(res, 200, { ok: true, player: { playerId: id, ...result } })
      return true
    }

    if (pathname.startsWith('/api/leaderboard') || pathname.startsWith('/api/progression')) {
      json(res, 404, { ok: false, error: 'not_found' })
      return true
    }
    return false
  } catch (error) {
    fail(res, error)
    return true
  }
}
