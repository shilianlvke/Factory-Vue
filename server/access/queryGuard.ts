/**
 * 账号 + IP 双键固定窗口限流。
 *
 * 只用于会触发模板生成、候选生成或写入的高频入口；内存态，不落存档。
 */
export type AccessAction =
  | 'homeworld.candidates'
  | 'homeworld.claim'
  | 'template.preview'
  | 'template.custom.save'
  | 'template.share.create'
  | 'template.share.import'
  | 'invite.create'
  | 'invite.resolve'
  | 'invite.claim'
  | 'starmap'

interface WindowState {
  start: number
  count: number
}

export interface AccessDecision {
  ok: boolean
  retryAfterMs?: number
}

const LIMITS: Record<AccessAction, { max: number; windowMs: number }> = {
  'homeworld.candidates': { max: 30, windowMs: 60_000 },
  'homeworld.claim': { max: 5, windowMs: 60_000 },
  'template.preview': { max: 60, windowMs: 60_000 },
  'template.custom.save': { max: 20, windowMs: 60_000 },
  'template.share.create': { max: 20, windowMs: 60_000 },
  'template.share.import': { max: 20, windowMs: 60_000 },
  'invite.create': { max: 10, windowMs: 60_000 },
  'invite.resolve': { max: 30, windowMs: 60_000 },
  'invite.claim': { max: 5, windowMs: 60_000 },
  starmap: { max: 120, windowMs: 60_000 }
}

const MAX_KEYS_PER_ACTION = 10_000

class FixedWindow {
  private readonly buckets = new Map<string, WindowState>()
  private operations = 0
  private readonly limit: { max: number; windowMs: number }

  constructor(limit: { max: number; windowMs: number }) {
    this.limit = limit
  }

  take(key: string, now: number): AccessDecision {
    this.operations += 1
    if (this.operations % 512 === 0) this.prune(now)
    const bucket = this.buckets.get(key)
    if (!bucket || now >= bucket.start + this.limit.windowMs) {
      this.buckets.set(key, { start: now, count: 1 })
      return { ok: true }
    }
    if (bucket.count >= this.limit.max) {
      return { ok: false, retryAfterMs: Math.max(0, bucket.start + this.limit.windowMs - now) }
    }
    bucket.count += 1
    return { ok: true }
  }

  private prune(now: number): void {
    if (this.buckets.size <= MAX_KEYS_PER_ACTION) {
      for (const [key, bucket] of this.buckets) {
        if (now >= bucket.start + this.limit.windowMs) this.buckets.delete(key)
      }
      return
    }
    this.buckets.clear()
  }
}

export class QueryGuard {
  private readonly windows = new Map<AccessAction, FixedWindow>()

  check(action: AccessAction, accountId: string, ip: string | undefined, now = Date.now()): AccessDecision {
    let window = this.windows.get(action)
    if (!window) {
      window = new FixedWindow(LIMITS[action])
      this.windows.set(action, window)
    }
    const account = window.take(`${action}:account:${accountId}`, now)
    if (!account.ok) return account
    if (!ip) return { ok: true }
    return window.take(`${action}:ip:${ip}`, now)
  }
}