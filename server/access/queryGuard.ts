/**
 * 账号 + IP 双键访问防护：令牌桶限流与连续失败冷却。
 *
 * 只保留进程内存态；冷却和预算不是玩法平衡参数，统一在这里配置。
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
  | 'site.self'
  | 'visit.grant'
  | 'visit.resolve'
  | 'starmap'
  | 'warp'
  | 'explore'

interface TokenBucketState {
  tokens: number
  updatedAt: number
}

interface FailureState {
  count: number
  lastFailureAt: number
  blockedUntil: number
}

export interface AccessDecision {
  ok: boolean
  retryAfterMs?: number
}

interface AccessLimit {
  burst: number
  refillMs: number
}

const perMinute = (count: number): AccessLimit => ({ burst: count, refillMs: 60_000 / count })
const enumerationLimit = (): AccessLimit => ({ burst: 3, refillMs: 1000 })

const LIMITS: Record<AccessAction, AccessLimit> = {
  'homeworld.candidates': perMinute(30),
  'homeworld.claim': enumerationLimit(),
  'template.preview': perMinute(60),
  'template.custom.save': perMinute(20),
  'template.share.create': perMinute(20),
  'template.share.import': perMinute(20),
  'invite.create': { burst: 10, refillMs: 6 * 60_000 },
  'invite.resolve': enumerationLimit(),
  'invite.claim': enumerationLimit(),
  'site.self': enumerationLimit(),
  'visit.grant': enumerationLimit(),
  'visit.resolve': enumerationLimit(),
  starmap: perMinute(120),
  warp: perMinute(30),
  explore: perMinute(120)
}

const FAILURE_THRESHOLD = 10
const FAILURE_COOLDOWN_MS = 15 * 60_000
const MAX_KEYS_PER_ACTION = 10_000

class TokenBucket {
  private readonly buckets = new Map<string, TokenBucketState>()
  private operations = 0

  private readonly limit: AccessLimit

  constructor(limit: AccessLimit) {
    this.limit = limit
  }

  take(key: string, now: number): AccessDecision {
    this.operations += 1
    if (this.operations % 512 === 0) this.prune(now)
    const previous = this.buckets.get(key)
    const tokens = previous
      ? Math.min(this.limit.burst, previous.tokens + Math.max(0, now - previous.updatedAt) / this.limit.refillMs)
      : this.limit.burst
    if (tokens < 1) {
      this.buckets.set(key, { tokens, updatedAt: now })
      return { ok: false, retryAfterMs: Math.max(1, Math.ceil((1 - tokens) * this.limit.refillMs)) }
    }
    this.buckets.set(key, { tokens: tokens - 1, updatedAt: now })
    return { ok: true }
  }

  private prune(now: number): void {
    if (this.buckets.size > MAX_KEYS_PER_ACTION) {
      this.buckets.clear()
      return
    }
    for (const [key, bucket] of this.buckets) {
      const refilled = Math.min(
        this.limit.burst,
        bucket.tokens + Math.max(0, now - bucket.updatedAt) / this.limit.refillMs
      )
      if (refilled >= this.limit.burst) this.buckets.delete(key)
    }
  }
}

class FailureCooldown {
  private readonly states = new Map<string, FailureState>()
  private operations = 0

  check(key: string, now: number): AccessDecision {
    const blockedUntil = this.states.get(key)?.blockedUntil ?? 0
    return blockedUntil > now ? { ok: false, retryAfterMs: Math.max(1, blockedUntil - now) } : { ok: true }
  }

  fail(key: string, now: number): AccessDecision {
    this.operations += 1
    if (this.operations % 512 === 0) this.prune(now)
    const previous = this.states.get(key)
    const continuous = previous && now - previous.lastFailureAt <= FAILURE_COOLDOWN_MS
    const count = (continuous ? previous.count : 0) + 1
    if (count >= FAILURE_THRESHOLD) {
      const blockedUntil = now + FAILURE_COOLDOWN_MS
      this.states.set(key, { count: 0, lastFailureAt: now, blockedUntil })
      return { ok: false, retryAfterMs: FAILURE_COOLDOWN_MS }
    }
    this.states.set(key, { count, lastFailureAt: now, blockedUntil: 0 })
    return { ok: true }
  }

  succeed(key: string): void {
    this.states.delete(key)
  }

  private prune(now: number): void {
    if (this.states.size > MAX_KEYS_PER_ACTION) {
      this.states.clear()
      return
    }
    for (const [key, state] of this.states) {
      if (state.blockedUntil <= now && now - state.lastFailureAt > FAILURE_COOLDOWN_MS) this.states.delete(key)
    }
  }
}

export class QueryGuard {
  private readonly buckets = new Map<AccessAction, TokenBucket>()
  private readonly failures = new Map<AccessAction, FailureCooldown>()

  check(action: AccessAction, accountId: string, ip: string | undefined, now = Date.now()): AccessDecision {
    const failures = this.failureCooldown(action)
    const accountFailure = failures.check(this.accountKey(action, accountId), now)
    if (!accountFailure.ok) return accountFailure
    const ipFailure = ip ? failures.check(this.ipKey(action, ip), now) : { ok: true as const }
    if (!ipFailure.ok) return ipFailure

    let bucket = this.buckets.get(action)
    if (!bucket) {
      bucket = new TokenBucket(LIMITS[action])
      this.buckets.set(action, bucket)
    }
    const account = bucket.take(this.accountKey(action, accountId), now)
    if (!account.ok) return account
    return ip ? bucket.take(this.ipKey(action, ip), now) : { ok: true }
  }

  succeed(action: AccessAction, accountId: string, ip?: string): void {
    const failures = this.failureCooldown(action)
    failures.succeed(this.accountKey(action, accountId))
    if (ip) failures.succeed(this.ipKey(action, ip))
  }

  fail(action: AccessAction, accountId: string, ip: string | undefined, now = Date.now()): AccessDecision {
    const failures = this.failureCooldown(action)
    const account = failures.fail(this.accountKey(action, accountId), now)
    const ipResult = ip ? failures.fail(this.ipKey(action, ip), now) : { ok: true as const }
    if (!account.ok && !ipResult.ok) {
      return { ok: false, retryAfterMs: Math.max(account.retryAfterMs ?? 0, ipResult.retryAfterMs ?? 0) }
    }
    return !account.ok ? account : ipResult
  }

  private accountKey(action: AccessAction, accountId: string): string {
    return `${action}:account:${accountId}`
  }

  private ipKey(action: AccessAction, ip: string): string {
    return `${action}:ip:${ip}`
  }

  private failureCooldown(action: AccessAction): FailureCooldown {
    let cooldown = this.failures.get(action)
    if (!cooldown) {
      cooldown = new FailureCooldown()
      this.failures.set(action, cooldown)
    }
    return cooldown
  }
}
