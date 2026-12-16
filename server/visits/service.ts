/**
 * 来访票据：只认服务端签发的短时令牌，不接受地址。
 *
 * 票据保存在内存中；服务端重启即失效，避免把一次性授权写进存档。
 */
import { createHash, randomBytes } from 'node:crypto'
import type { Position } from '@/types/game'
import type { SerializedSiteCoordinate } from '@/core/coordinates'

export interface VisitGrant {
  token: string
  expiresAt: number
}

export interface VisitSite {
  position: Position
  coordinate?: SerializedSiteCoordinate
}

interface VisitTicket {
  hash: string
  granterId: string
  /** 首次解析时绑定，之后其他账号无法使用同一张票据 */
  granteeId?: string
  position: Position
  coordinate?: SerializedSiteCoordinate
  createdAt: number
  expiresAt: number
}

const TOKEN_TTL_MS = 30 * 60 * 1000
const GRANT_WINDOW_MS = 60 * 1000
const MAX_GRANTS_PER_WINDOW = 5
const MAX_ACTIVE_PER_GRANTER = 8

const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex')

export class VisitService {
  private readonly tickets = new Map<string, VisitTicket>()

  grant(granterId: string, site: VisitSite, now = Date.now()): VisitGrant | null {
    this.prune(now)
    const active = [...this.tickets.values()].filter(ticket => ticket.granterId === granterId)
    if (active.length >= MAX_ACTIVE_PER_GRANTER) {
      const oldest = active.sort((a, b) => a.createdAt - b.createdAt)[0]
      if (oldest) this.tickets.delete(oldest.hash)
    }
    const recent = [...this.tickets.values()].filter(
      ticket => ticket.granterId === granterId && now - ticket.createdAt < GRANT_WINDOW_MS
    )
    if (recent.length >= MAX_GRANTS_PER_WINDOW) return null

    const token = randomBytes(18).toString('base64url')
    const hash = hashToken(token)
    const expiresAt = now + TOKEN_TTL_MS
    this.tickets.set(hash, {
      hash,
      granterId,
      position: { ...site.position },
      ...(site.coordinate ? { coordinate: { ...site.coordinate } } : {}),
      createdAt: now,
      expiresAt
    })
    return { token, expiresAt }
  }

  resolve(token: string, viewerId: string, now = Date.now()): VisitSite | null {
    this.prune(now)
    const ticket = this.tickets.get(hashToken(token))
    if (!ticket || ticket.expiresAt <= now) return null
    if (ticket.granteeId && ticket.granteeId !== viewerId) return null
    // 首次解析即绑定到当前账号；票据被转发后，后来者无法重复使用。
    ticket.granteeId = viewerId
    return {
      position: { ...ticket.position },
      ...(ticket.coordinate ? { coordinate: { ...ticket.coordinate } } : {})
    }
  }

  revoke(token: string, granterId: string): boolean {
    const hash = hashToken(token)
    const ticket = this.tickets.get(hash)
    if (!ticket || ticket.granterId !== granterId) return false
    this.tickets.delete(hash)
    return true
  }

  /** 账号删除或玩家数据清理时撤销该账号签发的全部票据。 */
  revokeAll(granterId: string): void {
    for (const [hash, ticket] of this.tickets) {
      if (ticket.granterId === granterId) this.tickets.delete(hash)
    }
  }

  private prune(now: number): void {
    for (const [hash, ticket] of this.tickets) {
      if (ticket.expiresAt <= now) this.tickets.delete(hash)
    }
  }
}