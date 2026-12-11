/**
 * 邮箱验证码与一次性票据
 *
 * 全部是进程内状态：重启后验证码与票据失效，玩家重新获取即可。
 * 这样做的好处是不用把验证码写进存档，也不会出现长期有效的「后门」。
 *
 * 限流是三层：单邮箱 / 单连接地址 / 全站；账号换绑额外按账号限流。
 */
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import type { MailCodePurpose } from './templates'

export type EmailPurpose = 'register' | 'reset'

export interface VerificationOptions {
  codeTtlMs?: number
  cooldownMs?: number
  maxAttempts?: number
  perEmailHourly?: number
  perIpHourly?: number
  perAccountHourly?: number
  globalHourly?: number
  registerTicketTtlMs?: number
  resetTicketTtlMs?: number
  accountCodeTtlMs?: number
  now?: () => number
}

export type CodeRequestError = 'rate_limited'
export type CodeRequestResult =
  | { ok: true; code: string; expiresInSec: number; cooldownSec: number }
  | { ok: false; error: CodeRequestError; retryAfterSec: number }

export type CodeVerifyError = 'code_invalid' | 'code_expired' | 'code_attempts_exceeded'

export type TicketIssue =
  | { ok: true; ticket: string; expiresAt: number }
  | { ok: false; error: CodeVerifyError }

export type TicketResult = 'ok' | 'invalid' | 'expired'
export type AccountCodeResult = 'ok' | 'invalid' | 'expired' | 'attempts' | 'missing'

interface CodeRecord {
  hash: Buffer
  salt: string
  email: string
  purpose: MailCodePurpose
  expiresAt: number
  attempts: number
}

interface TicketRecord {
  email: string
  purpose: EmailPurpose
  deviceHash: string
  exp: number
  uses: number
  maxUses: number
}

interface AccountCodeRecord {
  email: string
  record: CodeRecord
}

const HOUR = 60 * 60_000
const sha256 = (value: string): Buffer => createHash('sha256').update(value).digest()
const sameBuffer = (a: Buffer, b: Buffer): boolean => a.length === b.length && timingSafeEqual(a, b)

export class EmailVerification {
  private readonly codeTtlMs: number
  private readonly cooldownMs: number
  private readonly maxAttempts: number
  private readonly perEmailHourly: number
  private readonly perIpHourly: number
  private readonly perAccountHourly: number
  private readonly globalHourly: number
  private readonly registerTicketTtlMs: number
  private readonly resetTicketTtlMs: number
  private readonly accountCodeTtlMs: number
  private readonly clock: () => number
  private readonly secret = randomBytes(32)

  private readonly codes = new Map<string, CodeRecord>()
  private readonly tickets = new Map<string, TicketRecord>()
  private readonly accountCodes = new Map<string, AccountCodeRecord>()
  private readonly cooldowns = new Map<string, number>()
  private readonly windows = new Map<string, { count: number; resetAt: number }>()

  constructor(options: VerificationOptions = {}) {
    this.codeTtlMs = options.codeTtlMs ?? 10 * 60_000
    this.cooldownMs = options.cooldownMs ?? 60_000
    this.maxAttempts = options.maxAttempts ?? 5
    this.perEmailHourly = options.perEmailHourly ?? 5
    this.perIpHourly = options.perIpHourly ?? 15
    this.perAccountHourly = options.perAccountHourly ?? 5
    this.globalHourly = options.globalHourly ?? 300
    this.registerTicketTtlMs = options.registerTicketTtlMs ?? 60 * 60_000
    this.resetTicketTtlMs = options.resetTicketTtlMs ?? 15 * 60_000
    this.accountCodeTtlMs = options.accountCodeTtlMs ?? 15 * 60_000
    this.clock = options.now ?? Date.now
  }

  private codeKey(email: string, purpose: MailCodePurpose): string {
    return `${purpose}:${email}`
  }

  /** 对外暴露的验证码参数（登录页显示倒计时用） */
  get codeTtlSeconds(): number {
    return Math.ceil(this.codeTtlMs / 1000)
  }

  get cooldownSeconds(): number {
    return Math.ceil(this.cooldownMs / 1000)
  }

  /** 冷却中返回剩余秒数；否则 0 */
  private cooldownLeft(key: string, now: number): number {
    const until = this.cooldowns.get(key)
    if (!until) return 0
    if (now >= until) {
      this.cooldowns.delete(key)
      return 0
    }
    return Math.max(1, Math.ceil((until - now) / 1000))
  }

  /** 命中窗口限额返回需要等待的秒数；未超限返回 0（不计数） */
  private windowBlocked(key: string, limit: number, now: number): number {
    const entry = this.windows.get(key)
    if (!entry || now >= entry.resetAt) {
      if (entry) this.windows.delete(key)
      return 0
    }
    if (entry.count < limit) return 0
    return Math.max(1, Math.ceil((entry.resetAt - now) / 1000))
  }

  private recordWindow(key: string, now: number): void {
    const entry = this.windows.get(key)
    if (!entry || now >= entry.resetAt) {
      this.windows.set(key, { count: 1, resetAt: now + HOUR })
      return
    }
    entry.count += 1
  }

  private createCode(
    email: string,
    purpose: MailCodePurpose,
    now: number
  ): { record: CodeRecord; code: string } {
    const salt = randomBytes(8).toString('hex')
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
    return {
      code,
      record: {
        hash: sha256(`${salt}:${code}`),
        salt,
        email,
        purpose,
        expiresAt: now + this.codeTtlMs,
        attempts: 0
      }
    }
  }

  /**
   * 申请验证码（注册 / 忘记密码）。
   * 调用方负责把返回的 code 发出去；发送失败用 discardCode 撤销。
   */
  requestCode(input: { email: string; purpose: EmailPurpose; address?: string }): CodeRequestResult {
    const now = this.clock()
    this.prune()
    const emailKey = `cd:email:${input.email}`
    const ipKey = input.address ? `cd:ip:${input.address}` : ''
    const wait = Math.max(
      this.cooldownLeft(emailKey, now),
      ipKey ? this.cooldownLeft(ipKey, now) : 0,
      this.windowBlocked(`win:email:${input.email}`, this.perEmailHourly, now),
      input.address ? this.windowBlocked(`win:ip:${input.address}`, this.perIpHourly, now) : 0,
      this.windowBlocked('win:global', this.globalHourly, now)
    )
    if (wait > 0) return { ok: false, error: 'rate_limited', retryAfterSec: wait }

    const { record, code } = this.createCode(input.email, input.purpose, now)
    this.codes.set(this.codeKey(input.email, input.purpose), record)
    this.cooldowns.set(emailKey, now + this.cooldownMs)
    if (ipKey) this.cooldowns.set(ipKey, now + this.cooldownMs)
    this.recordWindow(`win:email:${input.email}`, now)
    if (input.address) this.recordWindow(`win:ip:${input.address}`, now)
    this.recordWindow('win:global', now)

    return {
      ok: true,
      code,
      expiresInSec: Math.ceil(this.codeTtlMs / 1000),
      cooldownSec: Math.ceil(this.cooldownMs / 1000)
    }
  }

  /** 发送失败时撤销验证码；限流计数保留，避免被用来无限重试 */
  discardCode(email: string, purpose: EmailPurpose): void {
    this.codes.delete(this.codeKey(email, purpose))
  }

  /** 校验验证码并签发票据（绑定邮箱 + 用途 + 设备） */
  verifyCode(input: { email: string; purpose: EmailPurpose; code: string; deviceId: string }): TicketIssue {
    const now = this.clock()
    const key = this.codeKey(input.email, input.purpose)
    const record = this.codes.get(key)
    if (!record) return { ok: false, error: 'code_invalid' }
    if (now >= record.expiresAt) {
      this.codes.delete(key)
      return { ok: false, error: 'code_expired' }
    }
    const presented = sha256(`${record.salt}:${input.code}`)
    if (!sameBuffer(presented, record.hash)) {
      record.attempts += 1
      if (record.attempts >= this.maxAttempts) {
        this.codes.delete(key)
        return { ok: false, error: 'code_attempts_exceeded' }
      }
      return { ok: false, error: 'code_invalid' }
    }
    this.codes.delete(key)
    const ttl = input.purpose === 'register' ? this.registerTicketTtlMs : this.resetTicketTtlMs
    return this.issueTicket({
      email: input.email,
      purpose: input.purpose,
      deviceId: input.deviceId,
      ttlMs: ttl,
      maxUses: input.purpose === 'register' ? 3 : 1
    })
  }

  private issueTicket(input: {
    email: string
    purpose: EmailPurpose
    deviceId: string
    ttlMs: number
    maxUses: number
  }): TicketIssue {
    const now = this.clock()
    const payload = {
      e: input.email,
      p: input.purpose,
      d: createHash('sha256').update(input.deviceId).digest('hex').slice(0, 24),
      exp: now + input.ttlMs,
      j: randomBytes(9).toString('hex')
    }
    const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
    const signature = createHmac('sha256', this.secret).update(body).digest('base64url')
    this.tickets.set(payload.j, {
      email: input.email,
      purpose: input.purpose,
      deviceHash: payload.d,
      exp: payload.exp,
      uses: 0,
      maxUses: input.maxUses
    })
    return { ok: true, ticket: `${body}.${signature}`, expiresAt: payload.exp }
  }

  private readTicket(ticket: string): { payload: { e: string; p: EmailPurpose; d: string; exp: number; j: string }; record: TicketRecord } | null {
    const dot = ticket.indexOf('.')
    if (dot <= 0 || dot >= ticket.length - 1) return null
    const body = ticket.slice(0, dot)
    const signature = ticket.slice(dot + 1)
    const expected = createHmac('sha256', this.secret).update(body).digest('base64url')
    const a = Buffer.from(signature)
    const b = Buffer.from(expected)
    if (!sameBuffer(a, b)) return null
    try {
      const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
        e?: unknown
        p?: unknown
        d?: unknown
        exp?: unknown
        j?: unknown
      }
      if (
        typeof payload.e !== 'string' ||
        (payload.p !== 'register' && payload.p !== 'reset') ||
        typeof payload.d !== 'string' ||
        typeof payload.exp !== 'number' ||
        typeof payload.j !== 'string'
      ) {
        return null
      }
      const record = this.tickets.get(payload.j)
      if (!record) return null
      return {
        payload: { e: payload.e, p: payload.p, d: payload.d, exp: payload.exp, j: payload.j },
        record
      }
    } catch {
      return null
    }
  }

  consumeRegisterTicket(input: { email: string; deviceId: string; ticket: string }): TicketResult {
    return this.consumeTicket('register', input)
  }

  consumeResetTicket(input: { email: string; ticket: string }): TicketResult {
    return this.consumeTicket('reset', input)
  }

  private consumeTicket(
    purpose: EmailPurpose,
    input: { email: string; ticket: string; deviceId?: string }
  ): TicketResult {
    const now = this.clock()
    const parsed = this.readTicket(input.ticket)
    if (!parsed) return 'invalid'
    const { payload, record } = parsed
    if (payload.p !== purpose || record.purpose !== purpose) return 'invalid'
    if (payload.e !== input.email || record.email !== input.email) return 'invalid'
    if (now >= payload.exp || now >= record.exp) {
      this.tickets.delete(payload.j)
      return 'expired'
    }
    if (purpose === 'register') {
      const deviceHash = createHash('sha256').update(input.deviceId ?? '').digest('hex').slice(0, 24)
      if (deviceHash !== record.deviceHash) return 'invalid'
    }
    if (record.uses >= record.maxUses) {
      this.tickets.delete(payload.j)
      return 'invalid'
    }
    record.uses += 1
    if (record.uses >= record.maxUses) this.tickets.delete(payload.j)
    return 'ok'
  }

  /* --------------------------- 账号页：补验 / 换绑 --------------------------- */

  requestAccountCode(input: { accountId: string; email: string; address?: string }): CodeRequestResult {
    const now = this.clock()
    this.prune()
    const accountKey = `cd:account:${input.accountId}`
    const emailKey = `cd:email:${input.email}`
    const ipKey = input.address ? `cd:ip:${input.address}` : ''
    const wait = Math.max(
      this.cooldownLeft(accountKey, now),
      this.cooldownLeft(emailKey, now),
      ipKey ? this.cooldownLeft(ipKey, now) : 0,
      this.windowBlocked(`win:account:${input.accountId}`, this.perAccountHourly, now),
      this.windowBlocked(`win:email:${input.email}`, this.perEmailHourly, now),
      input.address ? this.windowBlocked(`win:ip:${input.address}`, this.perIpHourly, now) : 0,
      this.windowBlocked('win:global', this.globalHourly, now)
    )
    if (wait > 0) return { ok: false, error: 'rate_limited', retryAfterSec: wait }

    const { record, code } = this.createCode(input.email, 'bind', now)
    record.expiresAt = now + this.accountCodeTtlMs
    this.accountCodes.set(input.accountId, { email: input.email, record })
    this.cooldowns.set(accountKey, now + this.cooldownMs)
    this.cooldowns.set(emailKey, now + this.cooldownMs)
    this.recordWindow(`win:account:${input.accountId}`, now)
    this.recordWindow(`win:email:${input.email}`, now)
    if (input.address) this.recordWindow(`win:ip:${input.address}`, now)
    this.recordWindow('win:global', now)

    return {
      ok: true,
      code,
      expiresInSec: Math.ceil(this.accountCodeTtlMs / 1000),
      cooldownSec: Math.ceil(this.cooldownMs / 1000)
    }
  }

  discardAccountCode(accountId: string): void {
    this.accountCodes.delete(accountId)
  }

  pendingAccountEmail(accountId: string): string | undefined {
    return this.accountCodes.get(accountId)?.email
  }

  verifyAccountCode(accountId: string, email: string, code: string): AccountCodeResult {
    const now = this.clock()
    const entry = this.accountCodes.get(accountId)
    if (!entry) return 'missing'
    if (entry.email !== email) return 'missing'
    const record = entry.record
    if (now >= record.expiresAt) {
      this.accountCodes.delete(accountId)
      return 'expired'
    }
    const presented = sha256(`${record.salt}:${code}`)
    if (!sameBuffer(presented, record.hash)) {
      record.attempts += 1
      if (record.attempts >= this.maxAttempts) {
        this.accountCodes.delete(accountId)
        return 'attempts'
      }
      return 'invalid'
    }
    this.accountCodes.delete(accountId)
    return 'ok'
  }

  /** 清理过期条目，避免长跑进程里 Map 无限增长 */
  private prune(): void {
    const now = this.clock()
    if (this.codes.size > 500) {
      for (const [key, record] of this.codes) if (now >= record.expiresAt) this.codes.delete(key)
    }
    if (this.tickets.size > 1000) {
      for (const [key, record] of this.tickets) if (now >= record.exp) this.tickets.delete(key)
    }
    if (this.accountCodes.size > 500) {
      for (const [key, entry] of this.accountCodes) if (now >= entry.record.expiresAt) this.accountCodes.delete(key)
    }
    if (this.windows.size > 2000) {
      for (const [key, entry] of this.windows) if (now >= entry.resetAt) this.windows.delete(key)
    }
    if (this.cooldowns.size > 2000) {
      for (const [key, until] of this.cooldowns) if (now >= until) this.cooldowns.delete(key)
    }
  }
}
