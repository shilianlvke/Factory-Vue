import type { AdminDomainService } from '../admin/adminDomain'
import { factoryScoreOf } from '@/logic/factory/leaderboard'
import type { FactoryScore, LeaderboardEntry, LeaderboardPage, LeaderboardQuery } from '@/logic/progression/contracts'

interface CachedRow {
  playerId: string
  name: string
  score: FactoryScore
  online: boolean
  lastSeenAt?: number
}

export interface LeaderboardServiceOptions {
  domain: AdminDomainService
  ttlMs?: number
  now?: () => number
}

/** 服务端排行榜读模型：与游戏内共用 factoryScoreOf，按周目缓存，60 秒过期 */
export class LeaderboardService {
  private readonly domain: AdminDomainService
  private readonly ttlMs: number
  private readonly now: () => number
  private rows: CachedRow[] = []
  private generatedAt = 0

  constructor(options: LeaderboardServiceOptions) {
    this.domain = options.domain
    this.ttlMs = options.ttlMs ?? 60_000
    this.now = options.now ?? (() => Date.now())
  }

  invalidate(): void {
    this.generatedAt = 0
    this.rows = []
  }

  private refresh(): void {
    const now = this.now()
    if (this.generatedAt && now - this.generatedAt < this.ttlMs) return
    this.rows = this.domain.listPlayers().map(player => ({
      playerId: player.id,
      name: player.name,
      score: factoryScoreOf(player.factory),
      online: this.domain.isOnline(player.id),
      lastSeenAt: player.lastSeenAt
    }))
    this.generatedAt = now
  }

  private sorted(category: LeaderboardQuery['category']): CachedRow[] {
    this.refresh()
    return [...this.rows].sort((a, b) => b.score[category] - a.score[category] || a.name.localeCompare(b.name))
  }

  private filtered(query: Pick<LeaderboardQuery, 'category' | 'cycle' | 'search'>): CachedRow[] {
    const category = query.category ?? 'production'
    let rows = this.sorted(category)
    if (query.cycle !== undefined) rows = rows.filter(row => row.score.cycle === query.cycle)
    const search = query.search?.trim().toLowerCase()
    if (search) rows = rows.filter(row => row.name.toLowerCase().includes(search) || row.playerId.toLowerCase().includes(search))
    return rows
  }

  query(query: LeaderboardQuery): LeaderboardPage {
    const category = query.category ?? 'production'
    const page = Math.max(1, Math.floor(query.page || 1))
    const pageSize = Math.min(100, Math.max(1, Math.floor(query.pageSize || 20)))
    const rows = this.filtered({ ...query, category })
    const total = rows.length
    const entries: LeaderboardEntry[] = rows.slice((page - 1) * pageSize, page * pageSize).map((row, index) => ({
      playerId: row.playerId,
      name: row.name,
      cycle: row.score.cycle,
      values: row.score,
      rank: (page - 1) * pageSize + index + 1,
      online: row.online,
      lastSeenAt: row.lastSeenAt
    }))
    return { total, entries, generatedAt: this.generatedAt, stale: !this.generatedAt }
  }

  /** 导出当前筛选结果；CSV 带 BOM，昵称/ID 做引号转义 */
  csv(query: LeaderboardQuery): string {
    const rows = this.filtered(query)
    const quote = (value: unknown): string => {
      const text = value === undefined || value === null ? '' : String(value)
      return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
    }
    const lines = ['名次,玩家ID,昵称,周目,产能估值,发射次数,最高波次,前哨,在线,最后在线']
    rows.forEach((row, index) => {
      lines.push(
        [
          index + 1,
          row.playerId,
          row.name,
          row.score.cycle,
          row.score.production,
          row.score.launchCount,
          row.score.maxWave,
          row.score.outposts,
          row.online ? '在线' : '离线',
          row.lastSeenAt ? new Date(row.lastSeenAt).toISOString() : ''
        ]
          .map(quote)
          .join(',')
      )
    })
    return `\uFEFF${lines.join('\r\n')}\r\n`
  }

  player(playerId: string): { score: FactoryScore; ranks: Record<LeaderboardQuery['category'], number | null>; updatedAt: number } | null {
    this.refresh()
    const row = this.rows.find(item => item.playerId === playerId)
    if (!row) return null
    const ranks = {} as Record<LeaderboardQuery['category'], number | null>
    for (const category of ['production', 'launchCount', 'maxWave', 'outposts'] as const) {
      const filtered = this.sorted(category).filter(item => item.score.cycle === row.score.cycle)
      const index = filtered.findIndex(item => item.playerId === playerId)
      ranks[category] = index < 0 ? null : index + 1
    }
    return { score: row.score, ranks, updatedAt: this.generatedAt }
  }
}
