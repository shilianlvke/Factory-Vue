/**
 * 账号管理模块（服务端）
 *
 * 身份只由邮箱、密码和当前会话构成：
 * - 不保存设备 ID、设备密钥或设备列表；
 * - 同一账号只保留一个活跃会话，新登录替换旧会话；
 * - 旧世界的设备字段在读档边界删除一次。
 */
import { operation } from './db/operations'
import { createToken, hashPassword, hashToken, verifyPassword } from './auth'
import type { Account, ServerState } from './state'
import { defaultAccountProfile, normalizeAccount, normalizeHomeworld } from './state'
import type { AccountProfile, AccountSummary, ArrivalFactionId, HomeworldSelection } from '@/core/protocol'
import { ARRIVAL_FACTION_IDS } from '@/core/protocol'
import type { Locale } from '@/locales'
import { RegionBinder } from './regions/binder'
import type { RegistrationIpInput } from './regions/clientIp'
import { nullGeoIp } from './regions/geoip'
import type { RegionBinding } from './regions/types'
import { regionDisplayName } from './regions/types'

export const MAX_NAME_LENGTH = 24
/** 新账号与改密的最短密码长度；旧账号短密码允许登录但会在账号页提示改密 */
export const MIN_PASSWORD_LENGTH = 8
export const MAX_PASSWORD_LENGTH = 64
export const MAX_BIO_LENGTH = 80
export const MAX_EMAIL_LENGTH = 120
/** 头像 data URL 上限（约 120KB base64，512px JPEG 足够） */
export const MAX_AVATAR_CHARS = 160_000
export const MAX_DISPLAY_NAME_LENGTH = 24
const MAX_FAILED_ATTEMPTS = 5
const LOCK_MS = 5 * 60_000
/** 同一连接地址在窗口内的失败上限（IP + 账号双限流） */
const MAX_ADDRESS_FAILURES = 20
const ADDRESS_FAILURE_WINDOW_MS = 10 * 60_000
/** 登录失败固定延迟，提高暴力破解成本 */
const FAILURE_DELAY_MS = 300
/** 令牌默认有效期：30 天；每次成功使用会滑动续期 */
const DEFAULT_TOKEN_TTL_MS = 30 * 24 * 60 * 60_000

export type AccountAuthError =
  | 'name_taken'
  | 'name_invalid'
  | 'email_taken'
  | 'email_invalid'
  | 'email_required'
  | 'email_verification_required'
  | 'email_ticket_invalid'
  | 'email_ticket_expired'
  | 'email_verification_unavailable'
  | 'wrong_password'
  /** 登录失败统一文案：不区分账号不存在 / 密码错误 / 旧账号无密码 */
  | 'invalid_credentials'
  /** 同一连接地址失败次数过多 */
  | 'too_many_attempts'
  | 'password_required'
  | 'registration_closed'
  | 'server_full'
  | 'account_disabled'
  | 'account_locked'
  | 'token_expired'
  | 'session_replaced'

export type AccountActionError =
  | 'not_found'
  | 'wrong_password'
  | 'password_required'
  | 'password_too_short'
  | 'password_too_long'
  | 'name_taken'
  | 'name_invalid'
  | 'email_taken'
  | 'email_invalid'
  | 'email_not_directly_editable'
  | 'email_not_verified'
  | 'email_code_invalid'
  | 'email_code_expired'
  | 'email_code_attempts_exceeded'
  | 'email_verification_unavailable'
  | 'ticket_invalid'
  | 'ticket_expired'
  | 'bio_too_long'
  | 'avatar_invalid'
  | 'avatar_too_large'
  | 'faction_invalid'
  | 'homeworld_invalid'
  | 'account_disabled'
  | 'same_account'
  /** 发行区不在待复核状态，没有可纠正的绑定 */
  | 'region_not_pending_review'
  /** 待复核纠偏只有一次，已用过 */
  | 'region_review_used'
  /** 账号已落户：发行区已写进母星坐标，不能再改 */
  | 'region_review_locked'

export interface AccountPolicy {
  registrationMode: 'open' | 'closed'
  /** 0 表示不限制 */
  maxAccounts: number
  /** 新账号落库必须提供已验证邮箱（默认开启，由后台开关控制） */
  requireEmailVerification?: boolean
}

/** 账号服务只依赖这一层邮箱验证能力，避免与邮件实现互相 import */
export interface AccountEmailVerifier {
  consumeRegisterTicket(email: string, ticket: string): 'ok' | 'invalid' | 'expired'
  consumeResetTicket(email: string, ticket: string): 'ok' | 'invalid' | 'expired'
  verifyAccountCode(
    accountId: string,
    email: string,
    code: string
  ): 'ok' | 'invalid' | 'expired' | 'attempts' | 'missing'
  pendingAccountEmail(accountId: string): string | undefined
}

/** 账号变更后的安全通知（邮件实现可选注入） */
export interface AccountMailNotifier {
  sendPasswordChanged(account: Account): void | Promise<void>
  sendEmailChanged(account: Account, oldEmail: string): void | Promise<void>
}

export interface AccountAuditEvent {
  type: string
  accountId?: string
  accountName?: string
  detail?: string
}

export interface AccountAuthInput {
  name?: string
  email?: string
  /** 注册票据：邮箱验证码通过后由 HTTP 接口下发，hello 时带回 */
  emailTicket?: string
  profile?: Partial<AccountProfile>
  password?: string
  token?: string
  locale?: Locale
  address?: string
  /** 注册时解析出的可信客户端地址；仅新账号写入发行区 */
  registrationIp?: RegistrationIpInput
}

export interface AccountAuthSuccess {
  ok: true
  account: Account
  isNew: boolean
  token: string
  summary: AccountSummary
}

export type AccountAuthResult = AccountAuthSuccess | { ok: false; error: AccountAuthError }

export interface AccountVerifyInput {
  identifier?: string
  password?: string
  address?: string
}

export type AccountVerifyResult = { ok: true; account: AccountSummary } | { ok: false; error: AccountAuthError }

export type ProfilePatch = {
  nickname?: string
  email?: string
  bio?: string
  avatarUrl?: string
  displayName?: string
  faction?: ArrivalFactionId
  homeworld?: HomeworldSelection
}

export type AccountActionResult<T = AccountSummary> =
  | { ok: true; account?: T; message?: string }
  | { ok: false; error: AccountActionError }

type Credentials = Pick<Account, 'passwordHash' | 'passwordSalt'>

export interface AccountServiceOptions {
  loadPassword?: (id: string) => Promise<Credentials | null>
  policy: () => AccountPolicy
  audit?: (event: AccountAuditEvent) => void
  /** 令牌有效期（毫秒）；未配置或非法时使用 30 天默认值 */
  tokenTtlMs?: () => number
  /** 登录失败延迟（毫秒）；测试可设为 0，生产默认 300 */
  failureDelayMs?: number
  /** 邮箱验证码 / 票据服务；未接入时为 undefined（相关功能返回不可用） */
  emailVerifier?: AccountEmailVerifier
  /** 账号安全通知（密码重置、邮箱变更）；可选 */
  mailNotifier?: AccountMailNotifier
  /** 发行区绑定器；未注入时使用无 GeoIP 的降级实例（仅测试/离线） */
  regionBinder?: RegionBinder
}

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g
/** 零宽 / 方向控制字符：界面上不可见，但会让昵称查重误判为不同名字 */
const INVISIBLE_NAME_CHARS = /[\u200b-\u200d\u202a-\u202e\u2060\ufeff]/g

/** 昵称清洗：去掉控制字符、零宽字符、首尾空格，最长 24 字符；空值回退 Commander。 */
export const sanitizeName = (name?: string): string => {
  const cleaned = (name ?? '').replace(CONTROL_CHARS, '').replace(INVISIBLE_NAME_CHARS, '').trim()
  return cleaned.length > 0 ? Array.from(cleaned).slice(0, MAX_NAME_LENGTH).join('') : 'Commander'
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** 邮箱只做格式/长度校验并转小写；不尝试 RFC 全量校验。 */
export const normalizeEmail = (value?: string): string => {
  const email = (value ?? '').trim().toLowerCase()
  if (!email || email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) return ''
  return email
}

/** 审计日志里的邮箱掩码：a***@domain，避免后台明文堆积 */
const maskEmailForAudit = (email: string): string => {
  const at = email.indexOf('@')
  return at > 0 ? `${email.slice(0, 1)}***${email.slice(at)}` : '***'
}

export const normalizeAccountProfile = (raw: Partial<AccountProfile> | undefined): AccountProfile => {
  const bio =
    typeof raw?.bio === 'string'
      ? Array.from(raw.bio.replace(CONTROL_CHARS, '').trim()).slice(0, MAX_BIO_LENGTH).join('')
      : ''
  const avatarUrl = typeof raw?.avatarUrl === 'string' ? raw.avatarUrl.trim() : ''
  const displayName =
    typeof raw?.displayName === 'string'
      ? Array.from(raw.displayName.replace(CONTROL_CHARS, '').trim()).slice(0, MAX_DISPLAY_NAME_LENGTH).join('')
      : ''
  const faction = ARRIVAL_FACTION_IDS.includes(raw?.faction as ArrivalFactionId)
    ? (raw?.faction as ArrivalFactionId)
    : undefined
  const homeworld = normalizeHomeworld(raw?.homeworld)
  return {
    bio,
    avatarUrl,
    displayName,
    ...(faction ? { faction } : {}),
    ...(homeworld ? { homeworld } : {}),
    ...(raw?.spawns ? { spawns: raw.spawns } : {})
  }
}

const isValidAvatar = (value: string): boolean => {
  if (!value) return true
  if (value.length > MAX_AVATAR_CHARS) return false
  return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(value)
}

export class AccountService {
  private readonly state: ServerState
  private readonly options: AccountServiceOptions
  private readonly regionBinder: RegionBinder
  /** 连接地址 → 窗口内失败次数（内存态，进程重启后清空） */
  private readonly addressFailures = new Map<string, { count: number; resetAt: number }>()

  constructor(state: ServerState, options: AccountServiceOptions) {
    this.state = state
    this.options = options
    this.regionBinder = options.regionBinder ?? new RegionBinder(state, nullGeoIp())
  }

  private audit(event: AccountAuditEvent): void {
    this.options.audit?.(event)
  }

  private policy(): AccountPolicy {
    const policy = this.options.policy()
    return {
      registrationMode: policy.registrationMode === 'closed' ? 'closed' : 'open',
      maxAccounts: Math.max(0, Math.floor(policy.maxAccounts) || 0),
      requireEmailVerification: policy.requireEmailVerification !== false
    }
  }

  private addressKey(address?: string): string {
    const value = (address ?? '').trim()
    return value || 'unknown'
  }

  private tooManyAddressFailures(address: string, now: number): boolean {
    const entry = this.addressFailures.get(address)
    if (!entry) return false
    if (now >= entry.resetAt) {
      this.addressFailures.delete(address)
      return false
    }
    return entry.count >= MAX_ADDRESS_FAILURES
  }

  private recordAddressFailure(address: string, now = Date.now()): void {
    const entry = this.addressFailures.get(address)
    if (!entry || now >= entry.resetAt) {
      this.addressFailures.set(address, { count: 1, resetAt: now + ADDRESS_FAILURE_WINDOW_MS })
      return
    }
    entry.count += 1
  }

  private clearAddressFailures(address: string): void {
    this.addressFailures.delete(address)
  }

  findById(accountId: string): Account | undefined {
    return this.state.accounts[accountId]
  }

  findByName(name: string): Account | undefined {
    const normalized = sanitizeName(name).toLowerCase()
    // 历史昵称可能带尾随空格或零宽字符，比较时统一清洗，避免“看起来同名”却绕过查重
    return Object.values(this.state.accounts).find(account => sanitizeName(account.name).toLowerCase() === normalized)
  }

  findByEmail(email: string): Account | undefined {
    const normalized = normalizeEmail(email)
    if (!normalized) return undefined
    return Object.values(this.state.accounts).find(account => account.email === normalized)
  }

  /** 令牌有效期（毫秒） */
  private tokenTtlMs(): number {
    const raw = this.options.tokenTtlMs?.()
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return DEFAULT_TOKEN_TTL_MS
    return Math.floor(raw)
  }

  /** 查找令牌所属账号（只比较 SHA-256，不保存明文） */
  findAccountByToken(token?: string): Account | undefined {
    if (!token) return undefined
    const hashed = hashToken(token)
    const now = Date.now()
    for (const account of Object.values(this.state.accounts)) {
      if (account.session?.hash === hashed && account.session.expiresAt > now) return account
    }
    return undefined
  }

  private isReplacedSession(account: Account, token: string): boolean {
    return Boolean(token && account.previousSessionHash === hashToken(token))
  }

  /** 账号摘要（供登录欢迎、账号管理界面使用） */
  summary(account: Account): AccountSummary {
    const profile = account.profile ?? defaultAccountProfile()
    const region = account.regionBinding
    return {
      id: account.id,
      name: account.name,
      ...(account.email ? { email: account.email } : {}),
      emailVerified: Boolean(account.email && account.emailVerifiedAt),
      role: account.role === 'admin' ? 'admin' : 'player',
      status: account.status === 'disabled' ? 'disabled' : 'active',
      createdAt: account.createdAt,
      lastSeenAt: account.lastSeenAt,
      hasPassword: account.hasPassword ?? Boolean(account.passwordHash && account.passwordSalt),
      passwordWeak: Boolean(account.passwordWeak),
      profile: {
        bio: profile.bio,
        avatarUrl: profile.avatarUrl,
        displayName: profile.displayName ?? '',
        ...(profile.faction ? { faction: profile.faction } : {}),
        ...(profile.homeworld ? { homeworld: profile.homeworld } : {}),
        ...(profile.spawns ? { spawns: profile.spawns } : {})
      },
      ...(region
        ? {
            region: {
              code: region.regionCode,
              name: regionDisplayName(region.regionCode, region.registrationCountry),
              ...(region.registrationCountry ? { country: region.registrationCountry } : {}),
              confidence: region.geoConfidence,
              boundAt: region.boundAt,
              needsReview: Boolean(region.needsReview),
              reviewUsed: Boolean(region.reviewReboundAt)
            }
          }
        : {})
    }
  }

  /**
   * 待复核账号的「首次复核纠偏」：用本次请求的可信地址重新解析发行区。
   *
   * 只有三个条件同时满足才允许：绑定仍是 `2e00` 待复核、这一次机会没用过、账号尚未落户。
   * 发行区是坐标第一段，一旦写进母星坐标就不再改动，因此已落户账号不允许纠偏。
   * 纠偏机会用掉后即使仍解析失败也不会再给第二次，`needsReview` 留给运营复核。
   */
  rebindRegion(accountId: string, registrationIp?: RegistrationIpInput): AccountActionResult {
    const account = this.state.accounts[accountId]
    if (!account) return { ok: false, error: 'not_found' }
    if (account.status === 'disabled') return { ok: false, error: 'account_disabled' }

    const current = account.regionBinding
    if (!current?.needsReview) return { ok: false, error: 'region_not_pending_review' }
    if (current.reviewReboundAt) return { ok: false, error: 'region_review_used' }
    if (this.hasLanded(account)) return { ok: false, error: 'region_review_locked' }

    const next = this.regionBinder.bind(registrationIp)
    const rebound: RegionBinding = { ...next, reviewReboundAt: Date.now() }
    account.regionBinding = rebound
    this.audit({
      type: 'account.region_rebound',
      accountId: account.id,
      accountName: account.name,
      detail: JSON.stringify({
        from_code: current.regionCode,
        from_fallback_reason: current.fallbackReason,
        to_code: rebound.regionCode,
        to_registration_country: rebound.registrationCountry ?? '',
        geo_db_version: rebound.geoDbVersion,
        geo_confidence: rebound.geoConfidence,
        fallback_reason: rebound.fallbackReason,
        ip_family: rebound.ipFamily,
        ip_hash: rebound.ipHash,
        needs_review: Boolean(rebound.needsReview)
      })
    })
    return {
      ok: true,
      account: this.summary(account),
      message: rebound.needsReview
        ? '仍未解析出国家/地区，已转入人工复核'
        : `发行区已校准为 ${regionDisplayName(rebound.regionCode, rebound.registrationCountry)}`
    }
  }

  /** 是否已经落户（任一宇宙写过 spawn，或选过母星）；发行区此时已固化进坐标。 */
  private hasLanded(account: Account): boolean {
    const spawns = account.profile?.spawns
    if (spawns && Object.keys(spawns).length > 0) return true
    return Boolean(account.profile?.homeworld)
  }

  /* ------------------------------- 登录 / 注册 ------------------------------- */

  /**
   * 登录 / 注册入口。
   *
   * - 失败响应统一延迟，降低暴力破解与枚举速度；
   * - IP（连接地址）+ 账号双限流：地址失败过多直接拒绝；
   * - 凭据类失败统一返回 `invalid_credentials`，不暴露账号是否存在。
   */
  async authenticate(input: AccountAuthInput): Promise<AccountAuthResult> {
    const result = await this.authenticateInternal(input)
    const addressKey = this.addressKey(input.address)
    if (result.ok) {
      this.clearAddressFailures(addressKey)
    } else if (result.error === 'invalid_credentials' || result.error === 'account_locked') {
      this.recordAddressFailure(addressKey)
    }
    const delay = this.options.failureDelayMs ?? FAILURE_DELAY_MS
    if (!result.ok && delay > 0) await new Promise(resolve => setTimeout(resolve, delay))
    return result
  }

  /**
   * 仅校验账号密码并返回摘要，不绑定设备、不创建会话、不轮换令牌。
   * 供新设备登录页恢复到服务端账号使用，避免登录页必须依赖本地档案。
   */
  async verifyCredentials(input: AccountVerifyInput): Promise<AccountVerifyResult> {
    const now = Date.now()
    const addressKey = this.addressKey(input.address)
    if (this.tooManyAddressFailures(addressKey, now)) {
      return { ok: false, error: 'too_many_attempts' }
    }
    const identifier = String(input.identifier ?? '').trim()
    const password = String(input.password ?? '')
    const email = identifier.includes('@') ? normalizeEmail(identifier) : ''
    const name = sanitizeName(identifier)
    const account = this.findByName(name) ?? (email ? this.findByEmail(email) : undefined)

    let result: AccountVerifyResult
    if (!account) {
      result = { ok: false, error: 'invalid_credentials' }
    } else {
      const blocked = this.assertAccountUsable(account)
      const credentials = blocked ? null : await this.credentialsFor(account)
      if (blocked) {
        result = { ok: false, error: blocked }
      } else if (!credentials?.passwordHash) {
        result = { ok: false, error: 'invalid_credentials' }
      } else if (account.lockedUntil && account.lockedUntil > now) {
        result = { ok: false, error: 'account_locked' }
      } else if (!password) {
        result = { ok: false, error: 'password_required' }
      } else if (!verifyPassword(password, credentials.passwordHash, credentials.passwordSalt)) {
        this.recordFailedPassword(account, now)
        this.audit({
          type: 'account.login_failed',
          accountId: account.id,
          accountName: account.name
        })
        result = { ok: false, error: 'invalid_credentials' }
      } else {
        account.failedAttempts = 0
        account.lastSeenAt = now
        this.audit({
          type: 'account.login',
          accountId: account.id,
          accountName: account.name
        })
        result = { ok: true, account: this.summary(account) }
      }
    }

    if (result.ok) {
      this.clearAddressFailures(addressKey)
    } else if (result.error === 'invalid_credentials' || result.error === 'account_locked') {
      this.recordAddressFailure(addressKey)
    }
    const delay = this.options.failureDelayMs ?? FAILURE_DELAY_MS
    if (!result.ok && delay > 0) await new Promise(resolve => setTimeout(resolve, delay))
    return result
  }

  /** 只在当前请求校验密码，数据库模式不回退到内存。 */
  async credentialsFor(account: Account): Promise<Credentials | null> {
    return this.options.loadPassword ? this.options.loadPassword(account.id) : account
  }

  private replacePassword(account: Account, password: string): void {
    const credentials = hashPassword(password)
    if (this.options.loadPassword) {
      const op = operation()
      if (!op) throw new Error('联机改密必须在账号事务内执行')
      op.passwordChanges.set(account.id, credentials)
      account.hasPassword = true
    } else {
      account.passwordHash = credentials.hash
      account.passwordSalt = credentials.salt
    }
  }

  private memoryCredentials(id: string): Credentials | null {
    return this.options.loadPassword ? null : (this.state.accounts[id] ?? null)
  }

  private issueSession(account: Account): string {
    const now = Date.now()
    const token = createToken()
    account.previousSessionHash = account.session?.hash
    account.session = {
      hash: hashToken(token),
      issuedAt: now,
      lastUsedAt: now,
      expiresAt: now + this.tokenTtlMs()
    }
    return token
  }

  private refreshSession(account: Account): void {
    if (!account.session) return
    const now = Date.now()
    account.session.lastUsedAt = now
    account.session.expiresAt = now + this.tokenTtlMs()
  }

  private findAccountBySessionHash(hash: string): Account | undefined {
    return Object.values(this.state.accounts).find(account => account.session?.hash === hash)
  }

  private async authenticateInternal(input: AccountAuthInput): Promise<AccountAuthResult> {
    const now = Date.now()
    if (this.tooManyAddressFailures(this.addressKey(input.address), now)) {
      return { ok: false, error: 'too_many_attempts' }
    }
    const policy = this.policy()
    const presented = input.token ?? ''

    if (presented) {
      const presentedHash = hashToken(presented)
      const tokenAccount = this.findAccountByToken(presented)
      if (tokenAccount) {
        const blocked = this.assertAccountUsable(tokenAccount)
        if (blocked) return { ok: false, error: blocked }
        this.refreshSession(tokenAccount)
        tokenAccount.lastSeenAt = now
        this.audit({ type: 'account.login', accountId: tokenAccount.id, accountName: tokenAccount.name })
        return {
          ok: true,
          account: tokenAccount,
          isNew: false,
          token: presented,
          summary: this.summary(tokenAccount)
        }
      }
      const expired = this.findAccountBySessionHash(presentedHash)
      if (expired) {
        delete expired.session
        this.audit({ type: 'account.token_expired', accountId: expired.id, accountName: expired.name })
        return { ok: false, error: 'token_expired' }
      }
      const replaced = Object.values(this.state.accounts).find(account => this.isReplacedSession(account, presented))
      if (replaced) return { ok: false, error: 'session_replaced' }
      // 只带失效令牌、没有昵称/邮箱/密码时不能落到新建账号分支
      if (!String(input.name ?? '').trim() && !input.email && !input.password) {
        return { ok: false, error: 'token_expired' }
      }
    }

    const name = sanitizeName(input.name)
    const inputEmail =
      normalizeEmail(input.email) || (String(input.name ?? '').includes('@') ? normalizeEmail(input.name) : '')
    if (input.email && !normalizeEmail(input.email)) {
      return { ok: false, error: 'email_invalid' }
    }
    const byName = this.findByName(name)
    const emailOwner = inputEmail ? this.findByEmail(inputEmail) : undefined
    if (byName && emailOwner && byName.id !== emailOwner.id) return { ok: false, error: 'email_taken' }
    const existing = byName ?? (String(input.name ?? '').includes('@') ? emailOwner : undefined)
    if (existing) {
      const blocked = this.assertAccountUsable(existing)
      if (blocked) return { ok: false, error: blocked }
      const credentials = await this.credentialsFor(existing)
      if (!credentials?.passwordHash) return { ok: false, error: 'invalid_credentials' }
      if (!input.password) return { ok: false, error: 'password_required' }
      if (existing.lockedUntil && existing.lockedUntil > now) {
        return { ok: false, error: 'account_locked' }
      }
      if (!verifyPassword(input.password, credentials.passwordHash, credentials.passwordSalt)) {
        this.recordFailedPassword(existing, now)
        this.audit({ type: 'account.login_failed', accountId: existing.id, accountName: existing.name })
        return { ok: false, error: 'invalid_credentials' }
      }
      existing.failedAttempts = 0
      delete existing.lockedUntil
      if (inputEmail && !existing.email) {
        const emailOwner = this.findByEmail(inputEmail)
        if (emailOwner && emailOwner.id !== existing.id) return { ok: false, error: 'email_taken' }
        existing.email = inputEmail
      }
      if (input.profile) this.mergeInitialProfile(existing, input.profile)
      if (input.password.length < MIN_PASSWORD_LENGTH) existing.passwordWeak = true
      else delete existing.passwordWeak
      const token = this.issueSession(existing)
      existing.lastSeenAt = now
      existing.locale = input.locale ?? existing.locale
      this.audit({ type: 'account.login', accountId: existing.id, accountName: existing.name })
      return {
        ok: true,
        account: existing,
        isNew: false,
        token,
        summary: this.summary(existing)
      }
    }

    if (policy.registrationMode === 'closed') return { ok: false, error: 'registration_closed' }
    if (policy.maxAccounts > 0 && Object.keys(this.state.accounts).length >= policy.maxAccounts) {
      return { ok: false, error: 'server_full' }
    }
    if (!input.password || input.password.length < MIN_PASSWORD_LENGTH) {
      return { ok: false, error: 'password_required' }
    }
    if (input.password.length > MAX_PASSWORD_LENGTH) {
      return { ok: false, error: 'password_required' }
    }
    if (input.email) {
      if (!inputEmail) return { ok: false, error: 'email_invalid' }
      if (this.findByEmail(inputEmail)) return { ok: false, error: 'email_taken' }
    }
    if (!name) return { ok: false, error: 'name_invalid' }
    if (this.findByName(name)) return { ok: false, error: 'name_taken' }

    let emailVerified = false
    if (policy.requireEmailVerification) {
      if (!input.email || !inputEmail) return { ok: false, error: 'email_required' }
      const verifier = this.options.emailVerifier
      if (!verifier) return { ok: false, error: 'email_verification_unavailable' }
      if (!input.emailTicket) return { ok: false, error: 'email_verification_required' }
      const ticket = verifier.consumeRegisterTicket(inputEmail, input.emailTicket)
      if (ticket === 'expired') return { ok: false, error: 'email_ticket_expired' }
      if (ticket !== 'ok') return { ok: false, error: 'email_ticket_invalid' }
      emailVerified = true
    }

    const newAccount = this.createAccount(
      name,
      input.locale ?? 'zh-CN',
      input.password,
      inputEmail,
      input.profile,
      input.registrationIp
    )
    if (emailVerified) newAccount.emailVerifiedAt = Date.now()
    const token = this.issueSession(newAccount)
    this.audit({ type: 'account.register', accountId: newAccount.id, accountName: newAccount.name })
    return {
      ok: true,
      account: newAccount,
      isNew: true,
      token,
      summary: this.summary(newAccount)
    }
  }

  private assertAccountUsable(account: Account): AccountAuthError | null {
    if (account.status === 'disabled') return 'account_disabled'
    return null
  }

  /** 记录密码失败次数；连续失败达到上限后锁定 */
  private recordFailedPassword(account: Account, now: number): void {
    account.failedAttempts = (account.failedAttempts ?? 0) + 1
    if (account.failedAttempts >= MAX_FAILED_ATTEMPTS) {
      account.failedAttempts = 0
      account.lockedUntil = now + LOCK_MS
    }
  }

  private createAccount(
    name: string,
    locale: Locale,
    password: string,
    email?: string,
    profile?: Partial<AccountProfile>,
    registrationIp?: RegistrationIpInput
  ): Account {
    let id = ''
    do {
      id = `p_${createToken(6)}`
    } while (this.state.accounts[id])
    const account: Account = {
      id,
      name,
      ...(email ? { email } : {}),
      locale,
      createdAt: Date.now(),
      lastSeenAt: Date.now(),
      profile: normalizeAccountProfile({ ...defaultAccountProfile(), ...profile }),
      status: 'active',
      role: 'player'
    }
    this.replacePassword(account, password)
    const regionBinding = this.regionBinder.bind(registrationIp)
    account.regionBinding = regionBinding
    this.state.accounts[id] = account
    this.audit({
      type: 'account.region_bound',
      accountId: id,
      accountName: name,
      detail: JSON.stringify({
        region_code: regionBinding.regionCode,
        registration_country: regionBinding.registrationCountry ?? '',
        geo_db_version: regionBinding.geoDbVersion,
        geo_confidence: regionBinding.geoConfidence,
        fallback_reason: regionBinding.fallbackReason,
        ip_family: regionBinding.ipFamily,
        ip_hash: regionBinding.ipHash,
        source: regionBinding.source,
        needs_review: Boolean(regionBinding.needsReview)
      })
    })
    return account
  }

  /** 登录时补全旧账号的空档案；服务端已有值优先。 */
  private mergeInitialProfile(account: Account, profile: Partial<AccountProfile>): void {
    const incoming = normalizeAccountProfile({ ...defaultAccountProfile(), ...profile })
    const current = account.profile ?? defaultAccountProfile()
    account.profile = {
      bio: current.bio || incoming.bio,
      avatarUrl: current.avatarUrl || incoming.avatarUrl,
      displayName: current.displayName || incoming.displayName,
      faction: current.faction || incoming.faction,
      homeworld: current.homeworld || incoming.homeworld,
      ...(current.spawns || incoming.spawns ? { spawns: { ...incoming.spawns, ...current.spawns } } : {})
    }
  }

  updateProfile(accountId: string, patch: ProfilePatch): AccountActionResult {
    const account = this.state.accounts[accountId]
    if (!account) return { ok: false, error: 'not_found' }

    // 先完整校验，再一次性提交，避免昵称已改但简介/头像校验失败留下半更新状态
    let nextName = account.name
    if (patch.nickname !== undefined) {
      const nickname = patch.nickname.replace(CONTROL_CHARS, '').replace(INVISIBLE_NAME_CHARS, '').trim()
      const length = Array.from(nickname).length
      if (length < 1 || length > MAX_NAME_LENGTH) return { ok: false, error: 'name_invalid' }
      const key = sanitizeName(nickname).toLowerCase()
      const duplicate = Object.values(this.state.accounts).find(
        item => item.id !== account.id && sanitizeName(item.name).toLowerCase() === key
      )
      if (duplicate) return { ok: false, error: 'name_taken' }
      nextName = nickname
    }

    const nextBio =
      patch.bio !== undefined ? normalizeAccountProfile({ bio: patch.bio }).bio : (account.profile?.bio ?? '')
    if (patch.bio !== undefined && Array.from(patch.bio).length > MAX_BIO_LENGTH) {
      return { ok: false, error: 'bio_too_long' }
    }
    if (patch.avatarUrl !== undefined) {
      if (patch.avatarUrl.length > MAX_AVATAR_CHARS) return { ok: false, error: 'avatar_too_large' }
      if (!isValidAvatar(patch.avatarUrl)) return { ok: false, error: 'avatar_invalid' }
    }
    const nextAvatar = patch.avatarUrl !== undefined ? patch.avatarUrl.trim() : (account.profile?.avatarUrl ?? '')

    // 邮箱必须走 changeEmail + 验证码，资料接口不允许直接改，避免绕过验证
    if (patch.email !== undefined) return { ok: false, error: 'email_not_directly_editable' }

    const currentProfile = normalizeAccountProfile(account.profile)
    let nextDisplayName = currentProfile.displayName ?? ''
    if (patch.displayName !== undefined) {
      if (Array.from(patch.displayName).length > MAX_DISPLAY_NAME_LENGTH) {
        return { ok: false, error: 'name_invalid' }
      }
      nextDisplayName = Array.from(patch.displayName.replace(CONTROL_CHARS, '').trim())
        .slice(0, MAX_DISPLAY_NAME_LENGTH)
        .join('')
    }
    if (patch.faction !== undefined && !ARRIVAL_FACTION_IDS.includes(patch.faction)) {
      return { ok: false, error: 'faction_invalid' }
    }
    const nextFaction = patch.faction !== undefined ? patch.faction : currentProfile.faction
    const nextHomeworld = patch.homeworld !== undefined ? normalizeHomeworld(patch.homeworld) : currentProfile.homeworld
    if (patch.homeworld !== undefined && !nextHomeworld) {
      return { ok: false, error: 'homeworld_invalid' }
    }

    account.name = nextName
    account.profile = {
      bio: nextBio,
      avatarUrl: nextAvatar,
      displayName: nextDisplayName,
      ...(nextFaction ? { faction: nextFaction } : {}),
      ...(nextHomeworld ? { homeworld: nextHomeworld } : {}),
      ...(currentProfile.spawns ? { spawns: currentProfile.spawns } : {})
    }
    const player = this.state.players[account.id]
    if (player) {
      player.name = nextDisplayName || nextName
      player.profile = { ...account.profile }
    }
    this.audit({
      type: 'account.profile',
      accountId: account.id,
      accountName: account.name
    })
    return { ok: true, account: this.summary(account) }
  }

  /**
   * 验证并更新邮箱（补验当前邮箱 / 换绑新邮箱共用）。
   * 验证码由账号页通过 WS 申请，服务端按 accountId 暂存，不依赖票据。
   */
  async changeEmail(accountId: string, email: string, code: string): Promise<AccountActionResult> {
    const account = this.state.accounts[accountId]
    if (!account) return { ok: false, error: 'not_found' }
    if (account.status === 'disabled') return { ok: false, error: 'account_disabled' }
    const nextEmail = normalizeEmail(email)
    if (!nextEmail) return { ok: false, error: 'email_invalid' }
    const owner = this.findByEmail(nextEmail)
    if (owner && owner.id !== account.id) return { ok: false, error: 'email_taken' }
    const verifier = this.options.emailVerifier
    if (!verifier) return { ok: false, error: 'email_verification_unavailable' }

    const verified = verifier.verifyAccountCode(accountId, nextEmail, code)
    if (verified === 'expired') return { ok: false, error: 'email_code_expired' }
    if (verified === 'attempts') return { ok: false, error: 'email_code_attempts_exceeded' }
    if (verified !== 'ok') return { ok: false, error: 'email_code_invalid' }

    const oldEmail = account.email
    const oldVerified = Boolean(oldEmail && account.emailVerifiedAt)
    account.email = nextEmail
    account.emailVerifiedAt = Date.now()
    this.audit({
      type: 'account.email_changed',
      accountId: account.id,
      accountName: account.name,
      detail: `email=${maskEmailForAudit(nextEmail)}`
    })
    // 旧邮箱只收到「已变更」通知，不含验证码；发送失败不影响换绑结果
    if (oldEmail && oldEmail !== nextEmail && oldVerified) {
      void this.options.mailNotifier?.sendEmailChanged(account, oldEmail)
    }
    return { ok: true, account: this.summary(account), message: '邮箱已更新' }
  }

  /**
   * 忘记密码：用邮箱验证码票据重置。
   * 只对已验证邮箱生效；未验证邮箱不允许找回，避免抢注他人邮箱接管账号。
   */
  /**
   * 忘记密码：用邮箱验证码票据重置。
   * 只对已验证邮箱生效；重置后当前会话失效，需用新密码重新登录。
   */
  async resetPasswordByEmail(input: {
    email: string
    ticket: string
    password: string
  }): Promise<{ ok: true; accountId: string } | { ok: false; error: AccountActionError }> {
    const email = normalizeEmail(input.email)
    if (!email) return { ok: false, error: 'email_invalid' }
    const verifier = this.options.emailVerifier
    if (!verifier) return { ok: false, error: 'email_verification_unavailable' }
    const ticket = verifier.consumeResetTicket(email, input.ticket)
    if (ticket === 'expired') return { ok: false, error: 'ticket_expired' }
    if (ticket !== 'ok') return { ok: false, error: 'ticket_invalid' }

    const account = this.findByEmail(email)
    if (!account) return { ok: false, error: 'ticket_invalid' }
    if (account.status === 'disabled') return { ok: false, error: 'account_disabled' }
    if (!account.emailVerifiedAt) return { ok: false, error: 'email_not_verified' }
    if (!input.password || input.password.length < MIN_PASSWORD_LENGTH) {
      return { ok: false, error: 'password_too_short' }
    }
    if (input.password.length > MAX_PASSWORD_LENGTH) return { ok: false, error: 'password_too_long' }

    this.replacePassword(account, input.password)
    account.failedAttempts = 0
    delete account.lockedUntil
    delete account.passwordWeak
    delete account.session
    delete account.previousSessionHash
    this.audit({
      type: 'account.password_reset_email',
      accountId: account.id,
      accountName: account.name
    })
    void this.options.mailNotifier?.sendPasswordChanged(account)
    return { ok: true, accountId: account.id }
  }

  changePassword(
    accountId: string,
    current: string,
    next: string,
    credentials = this.memoryCredentials(accountId)
  ): AccountActionResult {
    const account = this.state.accounts[accountId]
    if (!account || !credentials) return { ok: false, error: 'not_found' }
    const hasPassword = Boolean(credentials.passwordHash && credentials.passwordSalt)
    if (hasPassword) {
      if (!current) return { ok: false, error: 'password_required' }
      if (!verifyPassword(current, credentials.passwordHash, credentials.passwordSalt)) {
        return { ok: false, error: 'wrong_password' }
      }
    }
    if (!next || next.length < MIN_PASSWORD_LENGTH) return { ok: false, error: 'password_too_short' }
    if (next.length > MAX_PASSWORD_LENGTH) return { ok: false, error: 'password_too_long' }
    this.replacePassword(account, next)
    account.failedAttempts = 0
    delete account.lockedUntil
    delete account.passwordWeak
    delete account.previousSessionHash
    this.audit({
      type: 'account.password',
      accountId: account.id,
      accountName: account.name
    })
    return { ok: true, account: this.summary(account) }
  }

  /** 让当前会话失效；单会话模型下一次登录会换发新令牌。 */
  revokeSession(
    accountId: string,
    password: string,
    credentials = this.memoryCredentials(accountId)
  ): AccountActionResult {
    const account = this.state.accounts[accountId]
    if (!account || !credentials) return { ok: false, error: 'not_found' }
    if (credentials.passwordHash) {
      if (!password) return { ok: false, error: 'password_required' }
      if (!verifyPassword(password, credentials.passwordHash, credentials.passwordSalt)) {
        return { ok: false, error: 'wrong_password' }
      }
    }
    delete account.session
    delete account.previousSessionHash
    this.audit({
      type: 'account.logout',
      accountId: account.id,
      accountName: account.name
    })
    return { ok: true, account: this.summary(account) }
  }

  /** 注销账号：返回被一并删除的玩家 ID，由 Room 清理世界数据 */
  deleteAccount(
    accountId: string,
    password: string,
    credentials = this.memoryCredentials(accountId)
  ): { ok: true; playerId: string } | { ok: false; error: AccountActionError } {
    const account = this.state.accounts[accountId]
    if (!account || !credentials) return { ok: false, error: 'not_found' }
    if (credentials.passwordHash) {
      if (!password) return { ok: false, error: 'password_required' }
      if (!verifyPassword(password, credentials.passwordHash, credentials.passwordSalt)) {
        return { ok: false, error: 'wrong_password' }
      }
    }
    this.removeAccountInternal(account)
    return { ok: true, playerId: accountId }
  }

  private removeAccountInternal(account: Account): void {
    delete this.state.accounts[account.id]
    this.audit({
      type: 'account.delete',
      accountId: account.id,
      accountName: account.name
    })
  }

  /* ------------------------------- 后台管理 ------------------------------- */

  listAccounts(): AccountSummary[] {
    return Object.values(this.state.accounts)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(account => this.summary(account))
  }

  setStatus(accountId: string, status: 'active' | 'disabled'): AccountActionResult {
    const account = this.state.accounts[accountId]
    if (!account) return { ok: false, error: 'not_found' }
    account.status = status
    if (status === 'disabled') {
      delete account.session
      delete account.previousSessionHash
    }
    this.audit({
      type: status === 'disabled' ? 'account.disable' : 'account.enable',
      accountId: account.id,
      accountName: account.name
    })
    return { ok: true, account: this.summary(account) }
  }

  adminResetPassword(accountId: string, password: string): AccountActionResult {
    const account = this.state.accounts[accountId]
    if (!account) return { ok: false, error: 'not_found' }
    if (!password || password.length < MIN_PASSWORD_LENGTH) return { ok: false, error: 'password_too_short' }
    if (password.length > MAX_PASSWORD_LENGTH) return { ok: false, error: 'password_too_long' }
    this.replacePassword(account, password)
    account.failedAttempts = 0
    delete account.lockedUntil
    delete account.passwordWeak
    delete account.session
    delete account.previousSessionHash
    this.audit({
      type: 'account.reset_password',
      accountId: account.id,
      accountName: account.name
    })
    return { ok: true, account: this.summary(account) }
  }

  adminDeleteAccount(accountId: string): { ok: true; playerId: string } | { ok: false; error: AccountActionError } {
    const account = this.state.accounts[accountId]
    if (!account) return { ok: false, error: 'not_found' }
    this.removeAccountInternal(account)
    return { ok: true, playerId: accountId }
  }

  /**
   * 合并两个账号：保留 `keepId`，把 `mergeId` 的资料并入后删除被合并账号。
   * 账号保留哪一个由后台决定；玩家存档由 Room 在调用前决定保留、删除或迁移。
   */
  mergeAccounts(
    keepId: string,
    mergeId: string
  ):
    | { ok: true; account: AccountSummary; merged: { id: string; name: string } }
    | { ok: false; error: AccountActionError } {
    if (keepId === mergeId) return { ok: false, error: 'same_account' }
    const keep = this.state.accounts[keepId]
    const merged = this.state.accounts[mergeId]
    if (!keep || !merged) return { ok: false, error: 'not_found' }

    if (keep.profile && merged.profile) {
      if (!keep.profile.bio && merged.profile.bio) keep.profile.bio = merged.profile.bio
      if (!keep.profile.avatarUrl && merged.profile.avatarUrl) keep.profile.avatarUrl = merged.profile.avatarUrl
      if (!keep.profile.displayName && merged.profile.displayName) keep.profile.displayName = merged.profile.displayName
      if (!keep.profile.spawns && merged.profile.spawns) keep.profile.spawns = merged.profile.spawns
    }
    keep.lastSeenAt = Math.max(keep.lastSeenAt ?? 0, merged.lastSeenAt ?? 0)

    this.removeAccountInternal(merged)
    this.audit({
      type: 'account.merge',
      accountId: keep.id,
      accountName: keep.name,
      detail: `merged=${merged.id}/${merged.name}`
    })
    return {
      ok: true,
      account: this.summary(keep),
      merged: { id: merged.id, name: merged.name }
    }
  }

  /** 供启动归一化 / 测试使用：确保账号结构完整。 */
  normalizeAll(): void {
    for (const account of Object.values(this.state.accounts)) normalizeAccount(account)
  }
}
