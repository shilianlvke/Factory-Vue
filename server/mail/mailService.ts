/**
 * 邮件服务：把配置、验证码、模板、传输与日志串起来
 *
 * 对外只暴露「申请验证码 / 校验 / 通知 / 测试发信 / 状态」，
 * HTTP 路由、WS 账号动作和后台都从这里调用，避免三处各自拼装。
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Locale } from '@/locales'
import type { Account } from '../state'
import {
  loadMailConfig,
  type MailConfig,
  type MailConfigStore,
  type MailConfigView,
  type MailFieldMeta,
  MAIL_FIELDS
} from './mailConfig'
import { EmailVerification, type AccountCodeResult, type TicketResult } from './verification'
import {
  maskEmail,
  renderCodeMail,
  renderEmailChangedMail,
  renderPasswordChangedMail,
  type MailCodePurpose
} from './templates'
import {
  MAIL_ERROR_TEXT,
  sendMailMessage,
  verifyMailTransport,
  type MailFailureKind
} from './transport'

export type MailServiceError = MailFailureKind | 'mail_disabled' | 'daily_limit' | 'rate_limited'

export type SendResult =
  | { ok: true }
  | { ok: false; error: MailServiceError; detail?: string; retryAfterSec?: number }

export interface CodeDeliveryResult {
  ok: true
  maskedEmail: string
  cooldownSec: number
  expiresInSec: number
  /** 仅测试用：内存中直接返回验证码（生产环境不会出现该字段） */
  debugCode?: string
}

export type CodeSendResult =
  | CodeDeliveryResult
  | { ok: false; error: MailServiceError; detail?: string; retryAfterSec?: number }

export type MailLogKind = 'code' | 'test' | 'password_changed' | 'email_changed'

export interface MailLogEntry {
  at: number
  kind: MailLogKind
  to: string
  ok: boolean
  error?: string
  detail?: string
}

export interface MailStatus {
  ready: boolean
  configured: boolean
  lastSentAt?: number
  lastTestAt?: number
  lastError?: { at: number; error: string; detail?: string }
  sentToday: number
  sentTotal: number
  dailyLimit: number
}

export interface MailServiceOptions {
  dataDir?: string | null
  config?: MailConfigStore
  verification?: EmailVerification
  /** 测试注入：跳过真实发送，直接记录 */
  dryRun?: boolean
  /** 测试注入：把内存验证码暴露给断言（生产不传） */
  exposeCodes?: boolean
  logger?: Pick<Console, 'warn'>
}

const MAX_LOG_ENTRIES = 200
const MAX_LOG_BYTES = 512 * 1024
const TEST_COOLDOWN_MS = 10_000

const startOfDay = (at: number): number => {
  const date = new Date(at)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

export class MailService {
  readonly config: MailConfigStore
  readonly verification: EmailVerification
  private readonly logFile: string | null
  private readonly options: MailServiceOptions
  private logs: MailLogEntry[] = []
  private sentTotal = 0
  private sentToday = 0
  private dayStart = 0
  private lastSentAt?: number
  private lastTestAt?: number
  private lastVerifyAt = 0
  private lastError?: { at: number; error: string; detail?: string }

  constructor(options: MailServiceOptions = {}) {
    this.options = options
    this.config = options.config ?? loadMailConfig(options.dataDir ?? null)
    this.verification = options.verification ?? new EmailVerification()
    this.logFile = options.dataDir ? join(options.dataDir, 'mail-log.jsonl') : null
    this.dayStart = startOfDay(Date.now())
    this.loadLogs()
  }

  fields(): readonly MailFieldMeta[] {
    return MAIL_FIELDS
  }

  view(): MailConfigView {
    return this.config.view()
  }

  rawConfig(): Readonly<MailConfig> {
    return this.config.get()
  }

  ready(): boolean {
    return this.config.ready()
  }

  isConfigured(): boolean {
    const config = this.config.get()
    return config.enabled && Boolean(config.host) && Boolean(config.fromAddress)
  }

  status(): MailStatus {
    this.rollDay()
    return {
      ready: this.ready(),
      configured: Boolean(this.config.get().host && this.config.get().fromAddress),
      lastSentAt: this.lastSentAt,
      lastTestAt: this.lastTestAt,
      lastError: this.lastError,
      sentToday: this.sentToday,
      sentTotal: this.sentTotal,
      dailyLimit: this.config.get().dailyLimit
    }
  }

  recentLogs(limit = 50): MailLogEntry[] {
    return this.logs.slice(-limit).reverse()
  }

  errorText(error: string): string {
    if (error === 'mail_disabled') return '邮件服务未启用或未配置'
    if (error === 'daily_limit') return '已达到今日发信上限'
    if (error === 'rate_limited') return '请求过于频繁，请稍后再试'
    return MAIL_ERROR_TEXT[error as MailFailureKind] ?? '发送失败'
  }

  private rollDay(): void {
    const start = startOfDay(Date.now())
    if (start !== this.dayStart) {
      this.dayStart = start
      this.sentToday = 0
    }
  }

  /** 记录一封已投递的邮件；只保存掩码收件人 */
  private record(entry: Omit<MailLogEntry, 'to'> & { to: string }): void {
    this.rollDay()
    const masked = maskEmail(entry.to)
    const record: MailLogEntry = { ...entry, to: masked }
    this.logs.push(record)
    if (this.logs.length > MAX_LOG_ENTRIES) this.logs = this.logs.slice(-MAX_LOG_ENTRIES)
    if (record.ok) {
      this.sentToday += 1
      this.sentTotal += 1
      this.lastSentAt = record.at
    } else {
      this.lastError = { at: record.at, error: record.error ?? 'unknown', detail: record.detail }
    }
    this.saveLogLine(record)
  }

  private loadLogs(): void {
    if (!this.logFile || !existsSync(this.logFile)) return
    try {
      const lines = readFileSync(this.logFile, 'utf8').split('\n').filter(Boolean).slice(-MAX_LOG_ENTRIES)
      const entries: MailLogEntry[] = []
      for (const line of lines) {
        try {
          const parsed = JSON.parse(line) as unknown
          if (!isRecord(parsed)) continue
          if (typeof parsed.at !== 'number' || typeof parsed.to !== 'string') continue
          if (typeof parsed.kind !== 'string' || typeof parsed.ok !== 'boolean') continue
          entries.push({
            at: parsed.at,
            kind: parsed.kind as MailLogKind,
            to: parsed.to,
            ok: parsed.ok,
            ...(typeof parsed.error === 'string' ? { error: parsed.error } : {}),
            ...(typeof parsed.detail === 'string' ? { detail: parsed.detail } : {})
          })
        } catch {
          // 单行损坏不影响其它记录
        }
      }
      this.logs = entries
      const today = startOfDay(Date.now())
      this.sentToday = entries.filter(entry => entry.ok && entry.at >= today).length
      this.sentTotal = entries.filter(entry => entry.ok).length
      const lastOk = [...entries].reverse().find(entry => entry.ok)
      if (lastOk) this.lastSentAt = lastOk.at
      const lastTest = [...entries].reverse().find(entry => entry.kind === 'test' && entry.ok)
      if (lastTest) this.lastTestAt = lastTest.at
      const lastFail = [...entries].reverse().find(entry => !entry.ok)
      if (lastFail) this.lastError = { at: lastFail.at, error: lastFail.error ?? 'unknown', detail: lastFail.detail }
    } catch (error) {
      this.options.logger?.warn('[mail] 读取发信日志失败', error)
    }
  }

  private saveLogLine(entry: MailLogEntry): void {
    if (!this.logFile) return
    try {
      mkdirSync(dirname(this.logFile), { recursive: true })
      appendFileSync(this.logFile, `${JSON.stringify(entry)}\n`, 'utf8')
      if (statSync(this.logFile).size > MAX_LOG_BYTES) {
        const keep = this.logs.slice(-100)
        writeFileSync(this.logFile, keep.map(item => JSON.stringify(item)).join('\n') + '\n', 'utf8')
      }
    } catch (error) {
      this.options.logger?.warn('[mail] 写入发信日志失败', error)
    }
  }

  private async deliver(input: {
    kind: MailLogKind
    to: string
    subject: string
    text: string
    html: string
  }): Promise<SendResult> {
    const config = this.config.get()
    if (!this.isConfigured()) return { ok: false, error: 'mail_disabled', detail: '邮件服务未启用' }
    this.rollDay()
    if (this.sentToday >= config.dailyLimit) {
      const result: SendResult = { ok: false, error: 'daily_limit', detail: `每日上限 ${config.dailyLimit}` }
      this.record({ at: Date.now(), kind: input.kind, to: input.to, ok: false, error: 'daily_limit' })
      return result
    }
    if (this.options.dryRun) {
      this.record({ at: Date.now(), kind: input.kind, to: input.to, ok: true })
      return { ok: true }
    }
    const result = await sendMailMessage(config, {
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html
    })
    if (result.ok) {
      this.record({ at: Date.now(), kind: input.kind, to: input.to, ok: true })
      return { ok: true }
    }
    this.record({
      at: Date.now(),
      kind: input.kind,
      to: input.to,
      ok: false,
      error: result.error,
      detail: result.detail
    })
    return { ok: false, error: result.error, detail: result.detail }
  }

  /* ------------------------------ 注册 / 找回 ------------------------------ */

  /**
   * 申请验证码。
   * `deliver=false` 用于「忘记密码但邮箱不存在」：照常消耗限流配额并返回 ok，但不真的发信，
   * 保证外部无法通过响应差异枚举已注册邮箱。
   */
  async requestCode(
    input: { email: string; purpose: 'register' | 'reset'; address?: string; locale?: Locale },
    options: { deliver?: boolean } = {}
  ): Promise<CodeSendResult> {
    if (!this.isConfigured()) return { ok: false, error: 'mail_disabled' }
    this.rollDay()
    if (this.sentToday >= this.config.get().dailyLimit) return { ok: false, error: 'daily_limit' }
    const requested = this.verification.requestCode(input)
    if (!requested.ok) return requested
    if (options.deliver === false) {
      this.verification.discardCode(input.email, input.purpose)
      return {
        ok: true,
        maskedEmail: maskEmail(input.email),
        cooldownSec: requested.cooldownSec,
        expiresInSec: requested.expiresInSec
      }
    }
    const rendered = renderCodeMail({
      code: requested.code,
      purpose: input.purpose,
      expiresMinutes: Math.max(1, Math.round(requested.expiresInSec / 60)),
      locale: input.locale ?? 'zh-CN'
    })
    const sent = await this.deliver({
      kind: 'code',
      to: input.email,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html
    })
    if (!sent.ok) {
      this.verification.discardCode(input.email, input.purpose)
      return sent
    }
    return {
      ok: true,
      maskedEmail: maskEmail(input.email),
      cooldownSec: requested.cooldownSec,
      expiresInSec: requested.expiresInSec,
      ...(this.options.exposeCodes ? { debugCode: requested.code } : {})
    }
  }

  consumeRegisterTicket(email: string, deviceId: string, ticket: string): TicketResult {
    return this.verification.consumeRegisterTicket({ email, deviceId, ticket })
  }

  consumeResetTicket(email: string, ticket: string): TicketResult {
    return this.verification.consumeResetTicket({ email, ticket })
  }

  /* ------------------------------ 账号页换绑 ------------------------------ */

  async requestAccountCode(input: {
    accountId: string
    email: string
    currentEmail?: string
    address?: string
    locale?: Locale
  }): Promise<CodeSendResult> {
    if (!this.isConfigured()) return { ok: false, error: 'mail_disabled' }
    this.rollDay()
    if (this.sentToday >= this.config.get().dailyLimit) return { ok: false, error: 'daily_limit' }
    const requested = this.verification.requestAccountCode({
      accountId: input.accountId,
      email: input.email,
      address: input.address
    })
    if (!requested.ok) return requested
    const purpose: MailCodePurpose = input.email === input.currentEmail ? 'bind' : 'change'
    const rendered = renderCodeMail({
      code: requested.code,
      purpose,
      expiresMinutes: Math.max(1, Math.round(requested.expiresInSec / 60)),
      locale: input.locale ?? 'zh-CN'
    })
    const sent = await this.deliver({
      kind: 'code',
      to: input.email,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html
    })
    if (!sent.ok) {
      this.verification.discardAccountCode(input.accountId)
      return sent
    }
    return {
      ok: true,
      maskedEmail: maskEmail(input.email),
      cooldownSec: requested.cooldownSec,
      expiresInSec: requested.expiresInSec,
      ...(this.options.exposeCodes ? { debugCode: requested.code } : {})
    }
  }

  verifyAccountCode(accountId: string, email: string, code: string): AccountCodeResult {
    return this.verification.verifyAccountCode(accountId, email, code)
  }

  pendingAccountEmail(accountId: string): string | undefined {
    return this.verification.pendingAccountEmail(accountId)
  }

  /* -------------------------------- 通知 -------------------------------- */

  async sendPasswordChanged(account: Account): Promise<void> {
    if (!account.email || !this.isConfigured()) return
    const rendered = renderPasswordChangedMail({ name: account.name, at: Date.now(), locale: account.locale })
    const result = await this.deliver({
      kind: 'password_changed',
      to: account.email,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html
    })
    if (!result.ok) console.warn(`[mail] 密码变更通知发送失败：${result.error}`)
  }

  async sendEmailChanged(account: Account, oldEmail: string): Promise<void> {
    if (!this.isConfigured()) return
    const rendered = renderEmailChangedMail({
      name: account.name,
      oldEmail,
      newEmailMasked: account.email ? maskEmail(account.email) : '***',
      at: Date.now(),
      locale: account.locale
    })
    const result = await this.deliver({
      kind: 'email_changed',
      to: oldEmail,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html
    })
    if (!result.ok) console.warn(`[mail] 邮箱变更通知发送失败：${result.error}`)
  }

  /* -------------------------------- 后台 -------------------------------- */

  async sendTest(to: string, locale: Locale = 'zh-CN'): Promise<SendResult> {
    if (!this.isConfigured()) return { ok: false, error: 'mail_disabled' }
    const now = Date.now()
    if (this.lastTestAt && now - this.lastTestAt < TEST_COOLDOWN_MS) {
      return { ok: false, error: 'rate_limited', retryAfterSec: Math.ceil((TEST_COOLDOWN_MS - (now - this.lastTestAt)) / 1000) }
    }
    this.lastTestAt = now
    const zh = locale !== 'en-US'
    const subject = zh ? '【Factory Vue】SMTP 测试邮件' : '[Factory Vue] SMTP test'
    const text = zh
      ? `${subject}\n\n如果你收到这封邮件，说明官方发件邮箱配置可用。\n\n— Factory Vue 联机控制台`
      : `${subject}\n\nIf you received this message, the official sender mailbox is working.\n\n— Factory Vue`
    const html = `<div style="font-family:-apple-system,'Segoe UI','Microsoft YaHei',sans-serif;color:#1f2430;">
      <h2 style="font-size:18px;margin:0 0 12px;">${zh ? 'SMTP 测试邮件' : 'SMTP test message'}</h2>
      <p style="font-size:14px;line-height:1.8;margin:0;color:#3b4354;">${
        zh ? '如果你收到这封邮件，说明官方发件邮箱配置可用。' : 'If you received this message, the official sender mailbox is working.'
      }</p>
      <p style="font-size:12px;color:#7b8494;margin-top:18px;">Factory Vue · 联机控制台</p>
    </div>`
    const result = await this.deliver({
      kind: 'test',
      to,
      subject,
      text,
      html
    })
    return result
  }

  async verifyConnection(options: { skipThrottle?: boolean } = {}): Promise<SendResult> {
    if (!this.isConfigured()) return { ok: false, error: 'mail_disabled' }
    const now = Date.now()
    if (!options.skipThrottle) {
      if (now - this.lastVerifyAt < TEST_COOLDOWN_MS) {
        return {
          ok: false,
          error: 'rate_limited',
          retryAfterSec: Math.ceil((TEST_COOLDOWN_MS - (now - this.lastVerifyAt)) / 1000)
        }
      }
      this.lastVerifyAt = now
    }
    const result = await verifyMailTransport(this.config.get())
    if (result.ok) return { ok: true }
    this.lastError = { at: Date.now(), error: result.error, detail: result.detail }
    return { ok: false, error: result.error, detail: result.detail }
  }
}
