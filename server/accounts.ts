/**
 * 账号管理模块（服务端）
 *
 * 把「注册 / 登录 / 设备绑定 / 资料 / 密码 / 解绑 / 注销」从 Room 中拆出来，
 * 统一保证：
 * - 设备绑定归属账号：一台设备可以注册/登录多个账号，不再有全局独占绑定；
 * - 一个账号可绑定多台设备，超过上限时自动解绑该账号最早的一台（设备变更）；
 * - 每个设备有独立令牌，登录新设备不会让旧设备令牌立刻失效；
 * - 旧存档（无设备表 / 单令牌 / 无资料）首次登录时自动迁移。
 */
import { createToken, hashPassword, hashToken, verifyPassword } from './auth'
import type { Account, AccountToken, DeviceBinding, ServerState } from './state'
import { defaultAccountProfile, ensureAccountDeviceBindings, normalizeAccount, normalizeHomeworld } from './state'
import type {
  AccountProfile,
  AccountSummary,
  ArrivalFactionId,
  HomeworldSelection
} from '@/core/protocol'
import { ARRIVAL_FACTION_IDS } from '@/core/protocol'
import type { Locale } from '@/locales'
import { RegionBinder } from './regions/binder'
import type { RegistrationIpInput } from './regions/clientIp'
import { nullGeoIp } from './regions/geoip'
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
const MAX_DEVICE_LABEL = 48
/** 令牌默认有效期：30 天；每次成功使用会滑动续期 */
const DEFAULT_TOKEN_TTL_MS = 30 * 24 * 60 * 60_000

export type AccountAuthError =
  | 'device_required'
  | 'device_bound'
  | 'device_verification_failed'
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
  | 'device_not_found'
  | 'self_unbind_disabled'
  | 'account_disabled'
  | 'same_account'

export interface AccountPolicy {
  registrationMode: 'open' | 'closed'
  /** 0 表示不限制 */
  maxAccounts: number
  /** 每个账号最多绑定几台设备，>=1 */
  maxDevicesPerAccount: number
  allowDeviceSelfUnbind: boolean
  /** 新账号落库必须提供已验证邮箱（默认开启，由后台开关控制） */
  requireEmailVerification?: boolean
}

/** 账号服务只依赖这一层邮箱验证能力，避免与邮件实现互相 import */
export interface AccountEmailVerifier {
  consumeRegisterTicket(email: string, deviceId: string, ticket: string): 'ok' | 'invalid' | 'expired'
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
  deviceId?: string
  deviceLabel?: string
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
  deviceId?: string
  deviceLabel?: string
  deviceSecret?: string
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
  device: {
    id: string
    secret: string
    replaced?: { id: string; label: string }
  }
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

export interface AccountServiceOptions {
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

export const sanitizeDeviceId = (value?: string): string => {
  const cleaned = (value ?? '').trim()
  return /^[a-zA-Z0-9:_-]{8,80}$/.test(cleaned) ? cleaned : ''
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

export const sanitizeDeviceLabel = (value?: string): string => {
  const cleaned = (value ?? '').replace(CONTROL_CHARS, '').trim()
  if (!cleaned) return '未知设备'
  return Array.from(cleaned).slice(0, MAX_DEVICE_LABEL).join('')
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
    ...(homeworld ? { homeworld } : {})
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
      maxDevicesPerAccount: Math.max(1, Math.floor(policy.maxDevicesPerAccount) || 1),
      allowDeviceSelfUnbind: policy.allowDeviceSelfUnbind !== false,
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
    for (const account of Object.values(this.state.accounts)) {
      if (account.legacyTokenHash === hashed) return account
      // 兼容迁移前的内存状态（正常加载后明文已清空）
      if (account.token === token) return account
      for (const entry of Object.values(account.tokens ?? {})) {
        if (entry.hash === hashed || entry.token === token) return account
      }
    }
    return undefined
  }

  private tokenMatches(entry: AccountToken, presented: string, presentedHash: string): boolean {
    if (entry.hash) return entry.hash === presentedHash
    if (entry.token) return entry.token === presented
    return false
  }

  private findTokenEntry(
    account: Account,
    presented: string,
    presentedHash: string
  ): { deviceId: string; entry: AccountToken } | null {
    for (const [deviceId, entry] of Object.entries(account.tokens ?? {})) {
      if (this.tokenMatches(entry, presented, presentedHash)) return { deviceId, entry }
    }
    return null
  }

  private matchesLegacyToken(account: Account, presented: string, presentedHash: string): boolean {
    if (account.legacyTokenHash && account.legacyTokenHash === presentedHash) return true
    return Boolean(account.token && account.token === presented)
  }

  /** 账号摘要（供登录欢迎、账号管理界面使用） */
  summary(account: Account, currentDeviceId?: string): AccountSummary {
    const profile = account.profile ?? defaultAccountProfile()
    const region = account.regionBinding
    const devices = Object.values(account.deviceBindings ?? {})
      .sort((a, b) => a.boundAt - b.boundAt)
      .map(binding => ({
        id: binding.id,
        label: binding.label,
        boundAt: binding.boundAt,
        lastSeenAt: binding.lastSeenAt,
        current: binding.id === currentDeviceId
      }))
    return {
      id: account.id,
      name: account.name,
      ...(account.email ? { email: account.email } : {}),
      emailVerified: Boolean(account.email && account.emailVerifiedAt),
      role: account.role === 'admin' ? 'admin' : 'player',
      status: account.status === 'disabled' ? 'disabled' : 'active',
      createdAt: account.createdAt,
      lastSeenAt: account.lastSeenAt,
      hasPassword: Boolean(account.passwordHash && account.passwordSalt),
      passwordWeak: Boolean(account.passwordWeak),
      profile: {
        bio: profile.bio,
        avatarUrl: profile.avatarUrl,
        displayName: profile.displayName ?? '',
        ...(profile.faction ? { faction: profile.faction } : {}),
        ...(profile.homeworld ? { homeworld: profile.homeworld } : {})
      },
      ...(region
        ? {
            region: {
              code: region.regionCode,
              name: regionDisplayName(region.regionCode, region.registrationCountry),
              ...(region.registrationCountry ? { country: region.registrationCountry } : {}),
              confidence: region.geoConfidence,
              boundAt: region.boundAt,
              needsReview: Boolean(region.needsReview)
            }
          }
        : {}),
      devices
    }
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
    const result = this.authenticateInternal(input)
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
      if (blocked) {
        result = { ok: false, error: blocked }
      } else if (!account.passwordHash) {
        result = { ok: false, error: 'invalid_credentials' }
      } else if (account.lockedUntil && account.lockedUntil > now) {
        result = { ok: false, error: 'account_locked' }
      } else if (!password) {
        result = { ok: false, error: 'password_required' }
      } else if (!verifyPassword(password, account.passwordHash, account.passwordSalt)) {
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
        result = { ok: true, account: { ...this.summary(account, ''), devices: [] } }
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

  private authenticateInternal(input: AccountAuthInput): AccountAuthResult {
    const now = Date.now()
    if (this.tooManyAddressFailures(this.addressKey(input.address), now)) {
      return { ok: false, error: 'too_many_attempts' }
    }
    const policy = this.policy()
    const deviceId = sanitizeDeviceId(input.deviceId)
    if (!deviceId) return { ok: false, error: 'device_required' }
    const deviceLabel = sanitizeDeviceLabel(input.deviceLabel)

    let tokenAccount = this.findAccountByToken(input.token)
    // 令牌与请求身份不一致：同一浏览器多窗口共享令牌时，按新登录处理
    const tokenIdentity = (input.name ?? '').trim()
    const tokenIdentityMatches =
      !tokenIdentity ||
      (tokenAccount &&
        (sanitizeName(tokenIdentity) === tokenAccount.name ||
          Boolean(tokenAccount.email) && normalizeEmail(tokenIdentity) === tokenAccount.email))
    if (tokenAccount && !tokenIdentityMatches) {
      tokenAccount = undefined
    }

    if (tokenAccount) {
      const account = tokenAccount
      const blocked = this.assertAccountUsable(account)
      if (blocked) return { ok: false, error: blocked }
      const presented = input.token ?? ''
      const presentedHash = hashToken(presented)
      const tokenEntry = this.findTokenEntry(account, presented, presentedHash)
      // 令牌过期：删除该设备的令牌，客户端需要重新用密码登录
      if (tokenEntry?.entry.expiresAt && tokenEntry.entry.expiresAt <= now) {
        delete account.tokens![tokenEntry.deviceId]
        this.audit({
          type: 'account.token_expired',
          accountId: account.id,
          accountName: account.name,
          deviceId,
          deviceLabel
        })
        return { ok: false, error: 'token_expired' }
      }
      const binding = account.deviceBindings?.[deviceId]
      if (binding && input.deviceSecret && binding.secret && binding.secret !== input.deviceSecret) {
        return { ok: false, error: 'device_verification_failed' }
      }
      // 新设备绑定：只有令牌不足以接管账号，必须提供密码或有效设备密钥
      if (!binding) {
        let proven = false
        if (input.password && account.passwordHash) {
          if (!verifyPassword(input.password, account.passwordHash, account.passwordSalt)) {
            this.recordFailedPassword(account, now)
            return { ok: false, error: 'invalid_credentials' }
          }
          proven = true
        }
        if (!proven && input.deviceSecret) {
          proven = Object.values(account.deviceBindings ?? {}).some(
            item => item.accountId === account.id && item.secret && item.secret === input.deviceSecret
          )
        }
        if (!proven) return { ok: false, error: 'password_required' }
      }
      const bound = this.bindDevice(account, deviceId, deviceLabel, binding)
      const token = this.migrateOrKeepToken(account, deviceId, presented, presentedHash)
      account.lastSeenAt = now
      account.lastDeviceId = deviceId
      this.audit({
        type: bound.replaced ? 'device.rebind' : 'account.login',
        accountId: account.id,
        accountName: account.name,
        deviceId,
        deviceLabel
      })
      return {
        ok: true,
        account,
        isNew: false,
        token,
        summary: this.summary(account, deviceId),
        device: { id: deviceId, secret: bound.binding.secret, replaced: bound.replaced }
      }
    }

    const name = sanitizeName(input.name)
    const inputEmail = normalizeEmail(input.email) || (String(input.name ?? '').includes('@') ? normalizeEmail(input.name) : '')
    if (input.email && !normalizeEmail(input.email)) {
      return { ok: false, error: 'email_invalid' }
    }
    const existing = this.findByName(name) ?? (inputEmail ? this.findByEmail(inputEmail) : undefined)
    if (existing) {
      const blocked = this.assertAccountUsable(existing)
      if (blocked) return { ok: false, error: blocked }
      if (!existing.passwordHash) {
        // 老账号没有密码：只能靠原设备令牌登录；对外与密码错误使用同一文案
        return { ok: false, error: 'invalid_credentials' }
      }
      const binding = existing.deviceBindings?.[deviceId]
      if (!input.password) return { ok: false, error: 'password_required' }
      if (existing.lockedUntil && existing.lockedUntil > now) {
        return { ok: false, error: 'account_locked' }
      }
      if (!verifyPassword(input.password, existing.passwordHash, existing.passwordSalt)) {
        this.recordFailedPassword(existing, now)
        this.audit({
          type: 'account.login_failed',
          accountId: existing.id,
          accountName: existing.name,
          deviceId,
          deviceLabel
        })
        return { ok: false, error: 'invalid_credentials' }
      }
      existing.failedAttempts = 0
      delete existing.lockedUntil
      if (inputEmail && !existing.email) {
        const emailOwner = this.findByEmail(inputEmail)
        if (emailOwner && emailOwner.id !== existing.id) return { ok: false, error: 'email_taken' }
        existing.email = inputEmail
      }
      // 旧账号第一次从新入口登录时补全抵达档案；已有资料不覆盖。
      if (input.profile) this.mergeInitialProfile(existing, input.profile)
      // 旧账号短密码允许登录，但标记为弱密码，由客户端提示改密
      if (input.password.length < MIN_PASSWORD_LENGTH) existing.passwordWeak = true
      else delete existing.passwordWeak
      // 设备凭证丢失但密码正确：允许恢复，轮换 secret
      if (binding && input.deviceSecret && binding.secret && binding.secret !== input.deviceSecret) {
        this.audit({
          type: 'device.secret_recovered',
          accountId: existing.id,
          accountName: existing.name,
          deviceId,
          deviceLabel
        })
        binding.secret = createToken(18)
      }
      const bound = this.bindDevice(existing, deviceId, deviceLabel, binding)
      const token = this.rotateToken(existing, deviceId)
      existing.lastSeenAt = now
      existing.lastDeviceId = deviceId
      existing.locale = input.locale ?? existing.locale
      this.audit({
        type: bound.replaced ? 'device.rebind' : 'account.login',
        accountId: existing.id,
        accountName: existing.name,
        deviceId,
        deviceLabel
      })
      return {
        ok: true,
        account: existing,
        isNew: false,
        token,
        summary: this.summary(existing, deviceId),
        device: { id: deviceId, secret: bound.binding.secret, replaced: bound.replaced }
      }
    }

    // 新账号注册：同一台设备可以注册多个账号，不再做设备独占检查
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

    // 强制邮箱注册：密码/昵称/邮箱查重都通过后再消费票据，避免无效注册把票据烧掉
    let emailVerified = false
    if (policy.requireEmailVerification) {
      if (!input.email || !inputEmail) return { ok: false, error: 'email_required' }
      const verifier = this.options.emailVerifier
      if (!verifier) return { ok: false, error: 'email_verification_unavailable' }
      if (!input.emailTicket) return { ok: false, error: 'email_verification_required' }
      const ticket = verifier.consumeRegisterTicket(inputEmail, deviceId, input.emailTicket)
      if (ticket === 'expired') return { ok: false, error: 'email_ticket_expired' }
      if (ticket !== 'ok') return { ok: false, error: 'email_ticket_invalid' }
      emailVerified = true
    }

    const newAccount = this.createAccount(
      name,
      input.locale ?? 'zh-CN',
      input.password,
      deviceId,
      inputEmail,
      input.profile,
      input.registrationIp
    )
    if (emailVerified) newAccount.emailVerifiedAt = Date.now()
    const bound = this.bindDevice(newAccount, deviceId, deviceLabel)
    const token = this.rotateToken(newAccount, deviceId)
    this.audit({
      type: 'account.register',
      accountId: newAccount.id,
      accountName: newAccount.name,
      deviceId,
      deviceLabel
    })
    return {
      ok: true,
      account: newAccount,
      isNew: true,
      token,
      summary: this.summary(newAccount, deviceId),
      device: { id: deviceId, secret: bound.binding.secret }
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
    deviceId: string,
    email?: string,
    profile?: Partial<AccountProfile>,
    registrationIp?: RegistrationIpInput
  ): Account {
    let id = ''
    do {
      id = `p_${createToken(6)}`
    } while (this.state.accounts[id])
    const { hash, salt } = hashPassword(password)
    const account: Account = {
      id,
      name,
      ...(email ? { email } : {}),
      tokens: {},
      deviceBindings: {},
      locale,
      createdAt: Date.now(),
      lastSeenAt: Date.now(),
      passwordHash: hash,
      passwordSalt: salt,
      profile: normalizeAccountProfile({ ...defaultAccountProfile(), ...profile }),
      status: 'active',
      role: 'player',
      lastDeviceId: deviceId
    }
    const regionBinding = this.regionBinder.bind(registrationIp)
    account.regionBinding = regionBinding
    this.state.accounts[id] = account
    this.audit({
      type: 'account.region_bound',
      accountId: id,
      accountName: name,
      deviceId,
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
      homeworld: current.homeworld || incoming.homeworld
    }
  }

  /**
   * 账号的设备绑定；超过该账号的设备上限时自动解绑它最早绑定的设备。
   * 绑定归属 `account.deviceBindings`，同一台设备可以同时属于多个账号。
   */
  private bindDevice(
    account: Account,
    deviceId: string,
    label: string,
    existing?: DeviceBinding
  ): { binding: DeviceBinding; replaced?: { id: string; label: string } } {
    account.deviceBindings ??= {}
    const now = Date.now()
    if (existing) {
      existing.label = label
      existing.lastSeenAt = now
      return { binding: existing }
    }

    const owned = Object.values(account.deviceBindings).sort((a, b) => a.boundAt - b.boundAt)
    const limit = this.policy().maxDevicesPerAccount
    let replaced: { id: string; label: string } | undefined
    if (owned.length >= limit) {
      const oldest = owned[0]!
      replaced = { id: oldest.id, label: oldest.label }
      delete account.deviceBindings[oldest.id]
      if (account.tokens) delete account.tokens[oldest.id]
      this.audit({
        type: 'device.auto_unbind',
        accountId: account.id,
        accountName: account.name,
        deviceId: oldest.id,
        deviceLabel: oldest.label,
        detail: '超过设备上限，自动解绑最早设备'
      })
    }

    const binding: DeviceBinding = {
      id: deviceId,
      accountId: account.id,
      label,
      secret: createToken(18),
      boundAt: now,
      lastSeenAt: now
    }
    account.deviceBindings[deviceId] = binding
    this.audit({
      type: 'device.bind',
      accountId: account.id,
      accountName: account.name,
      deviceId,
      deviceLabel: label
    })
    return { binding, replaced }
  }

  /**
   * 令牌登录：保留原令牌并滑动续期；迁移旧单令牌；没有则签发新令牌。
   *
   * 返回给客户端的仍是明文令牌，服务端只保存 SHA-256。
   */
  private migrateOrKeepToken(account: Account, deviceId: string, presented: string, presentedHash: string): string {
    account.tokens ??= {}
    const now = Date.now()
    const existing = account.tokens[deviceId]
    if (existing && (!presented || this.tokenMatches(existing, presented, presentedHash))) {
      existing.lastUsedAt = now
      existing.expiresAt = now + this.tokenTtlMs()
      if (!existing.hash) existing.hash = presentedHash
      delete existing.token
      return presented
    }
    if (presented && this.matchesLegacyToken(account, presented, presentedHash)) {
      account.tokens[deviceId] = {
        hash: presentedHash,
        issuedAt: now,
        lastUsedAt: now,
        expiresAt: now + this.tokenTtlMs()
      }
      delete account.token
      delete account.legacyTokenHash
      return presented
    }
    return this.rotateToken(account, deviceId)
  }

  private rotateToken(account: Account, deviceId: string): string {
    const token = createToken(24)
    const now = Date.now()
    account.tokens ??= {}
    account.tokens[deviceId] = {
      hash: hashToken(token),
      issuedAt: now,
      lastUsedAt: now,
      expiresAt: now + this.tokenTtlMs()
    }
    // 旧单令牌已经迁移到设备维度，不再保留
    delete account.token
    delete account.legacyTokenHash
    return token
  }

  /* ------------------------------- 账号资料 ------------------------------- */

  updateProfile(accountId: string, patch: ProfilePatch, currentDeviceId?: string): AccountActionResult {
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
      ...(nextHomeworld ? { homeworld: nextHomeworld } : {})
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
    return { ok: true, account: this.summary(account, currentDeviceId) }
  }

  /**
   * 验证并更新邮箱（补验当前邮箱 / 换绑新邮箱共用）。
   * 验证码由账号页通过 WS 申请，服务端按 accountId 暂存，不依赖票据。
   */
  async changeEmail(
    accountId: string,
    email: string,
    code: string,
    currentDeviceId?: string
  ): Promise<AccountActionResult> {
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
    return { ok: true, account: this.summary(account, currentDeviceId), message: '邮箱已更新' }
  }

  /**
   * 忘记密码：用邮箱验证码票据重置。
   * 只对已验证邮箱生效；未验证邮箱不允许找回，避免抢注他人邮箱接管账号。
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
    // 票据只可能由真实发过码的邮箱获得；这里统一按无效处理，避免枚举账号
    if (!account) return { ok: false, error: 'ticket_invalid' }
    if (account.status === 'disabled') return { ok: false, error: 'account_disabled' }
    if (!account.emailVerifiedAt) return { ok: false, error: 'email_not_verified' }
    if (!input.password || input.password.length < MIN_PASSWORD_LENGTH) {
      return { ok: false, error: 'password_too_short' }
    }
    if (input.password.length > MAX_PASSWORD_LENGTH) return { ok: false, error: 'password_too_long' }

    const { hash, salt } = hashPassword(input.password)
    account.passwordHash = hash
    account.passwordSalt = salt
    account.failedAttempts = 0
    delete account.lockedUntil
    delete account.passwordWeak
    // 全部设备令牌失效：忘记密码通常意味着凭据可能已泄露
    account.tokens = {}
    delete account.token
    delete account.legacyTokenHash
    this.audit({
      type: 'account.password_reset_email',
      accountId: account.id,
      accountName: account.name
    })
    void this.options.mailNotifier?.sendPasswordChanged(account)
    return { ok: true, accountId: account.id }
  }

  changePassword(accountId: string, current: string, next: string, currentDeviceId?: string): AccountActionResult {
    const account = this.state.accounts[accountId]
    if (!account) return { ok: false, error: 'not_found' }
    const hasPassword = Boolean(account.passwordHash && account.passwordSalt)
    if (hasPassword) {
      if (!current) return { ok: false, error: 'password_required' }
      if (!verifyPassword(current, account.passwordHash, account.passwordSalt)) {
        return { ok: false, error: 'wrong_password' }
      }
    }
    if (!next || next.length < MIN_PASSWORD_LENGTH) return { ok: false, error: 'password_too_short' }
    if (next.length > MAX_PASSWORD_LENGTH) return { ok: false, error: 'password_too_long' }
    const { hash, salt } = hashPassword(next)
    account.passwordHash = hash
    account.passwordSalt = salt
    account.failedAttempts = 0
    delete account.lockedUntil
    delete account.passwordWeak
    // 其它设备的令牌全部失效；当前会话使用的设备保留
    const keep = currentDeviceId ? account.tokens?.[currentDeviceId] : undefined
    account.tokens = keep ? { [currentDeviceId!]: keep } : {}
    delete account.token
    this.audit({
      type: 'account.password',
      accountId: account.id,
      accountName: account.name,
      deviceId: currentDeviceId
    })
    return { ok: true, account: this.summary(account, currentDeviceId) }
  }

  /**
   * 让其他设备全部下线：保留当前设备的令牌，吊销其它设备令牌。
   * 需要账号密码确认；旧账号没有密码时允许直接执行。
   */
  revokeOtherTokens(accountId: string, password: string, currentDeviceId?: string): AccountActionResult {
    const account = this.state.accounts[accountId]
    if (!account) return { ok: false, error: 'not_found' }
    if (account.passwordHash) {
      if (!password) return { ok: false, error: 'password_required' }
      if (!verifyPassword(password, account.passwordHash, account.passwordSalt)) {
        return { ok: false, error: 'wrong_password' }
      }
    }
    const keep = currentDeviceId ? account.tokens?.[currentDeviceId] : undefined
    account.tokens = keep && currentDeviceId ? { [currentDeviceId]: keep } : {}
    delete account.token
    delete account.legacyTokenHash
    this.audit({
      type: 'account.logout_all',
      accountId: account.id,
      accountName: account.name,
      deviceId: currentDeviceId
    })
    return { ok: true, account: this.summary(account, currentDeviceId) }
  }

  unbindDevice(
    accountId: string,
    deviceId: string,
    password: string,
    options: { requirePassword?: boolean } = {},
    currentDeviceId?: string
  ): AccountActionResult {
    const account = this.state.accounts[accountId]
    if (!account) return { ok: false, error: 'not_found' }
    if (!this.policy().allowDeviceSelfUnbind && options.requirePassword !== false) {
      return { ok: false, error: 'self_unbind_disabled' }
    }
    if (options.requirePassword !== false) {
      if (!account.passwordHash) return { ok: false, error: 'password_required' }
      if (!password) return { ok: false, error: 'password_required' }
      if (!verifyPassword(password, account.passwordHash, account.passwordSalt)) {
        return { ok: false, error: 'wrong_password' }
      }
    }
    const binding = account.deviceBindings?.[deviceId]
    if (!binding) return { ok: false, error: 'device_not_found' }
    delete account.deviceBindings![deviceId]
    if (account.tokens) delete account.tokens[deviceId]
    this.audit({
      type: 'device.unbind',
      accountId: account.id,
      accountName: account.name,
      deviceId,
      deviceLabel: binding.label
    })
    return { ok: true, account: this.summary(account, currentDeviceId) }
  }

  /** 注销账号：返回被一并删除的玩家 ID，由 Room 清理世界数据 */
  deleteAccount(
    accountId: string,
    password: string
  ): { ok: true; playerId: string } | { ok: false; error: AccountActionError } {
    const account = this.state.accounts[accountId]
    if (!account) return { ok: false, error: 'not_found' }
    if (account.passwordHash) {
      if (!password) return { ok: false, error: 'password_required' }
      if (!verifyPassword(password, account.passwordHash, account.passwordSalt)) {
        return { ok: false, error: 'wrong_password' }
      }
    }
    this.removeAccountInternal(account)
    return { ok: true, playerId: accountId }
  }

  private removeAccountInternal(account: Account): void {
    // v3 遗留全局表可能还指向该账号；v4 正常加载后为空，这里兜底清理。
    for (const [deviceId, binding] of Object.entries(this.state.devices)) {
      if (binding.accountId === account.id) delete this.state.devices[deviceId]
    }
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
      // 禁用后该账号所有设备令牌立即失效；设备绑定保留，便于恢复后识别设备。
      // 绑定归属账号，不会阻止其它账号继续使用同一台设备。
      account.tokens = {}
      delete account.token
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
    const { hash, salt } = hashPassword(password)
    account.passwordHash = hash
    account.passwordSalt = salt
    account.failedAttempts = 0
    delete account.lockedUntil
    delete account.passwordWeak
    account.tokens = {}
    delete account.token
    this.audit({
      type: 'account.reset_password',
      accountId: account.id,
      accountName: account.name
    })
    return { ok: true, account: this.summary(account) }
  }

  adminUnbindDevice(accountId: string, deviceId: string): AccountActionResult {
    const account = this.state.accounts[accountId]
    if (!account) return { ok: false, error: 'not_found' }
    return this.unbindDevice(accountId, deviceId, '', { requirePassword: false })
  }

  adminDeleteAccount(accountId: string): { ok: true; playerId: string } | { ok: false; error: AccountActionError } {
    const account = this.state.accounts[accountId]
    if (!account) return { ok: false, error: 'not_found' }
    this.removeAccountInternal(account)
    return { ok: true, playerId: accountId }
  }

  /**
   * 合并两个账号：把 `mergeId` 的设备绑定与登录令牌并入 `keepId`，然后删除被合并账号。
   *
   * 只处理账号与设备；玩家存档由 Room 在调用前决定保留、删除或迁移。
   * 同一台设备可能已同时属于两个账号：保留账号已有的绑定优先，令牌冲突时保留当前令牌。
   */
  mergeAccounts(
    keepId: string,
    mergeId: string
  ):
    | { ok: true; account: AccountSummary; merged: { id: string; name: string }; devicesMoved: number }
    | { ok: false; error: AccountActionError } {
    if (keepId === mergeId) return { ok: false, error: 'same_account' }
    const keep = this.state.accounts[keepId]
    const merged = this.state.accounts[mergeId]
    if (!keep || !merged) return { ok: false, error: 'not_found' }

    keep.tokens ??= {}
    keep.deviceBindings ??= {}
    let devicesMoved = 0
    for (const [deviceId, binding] of Object.entries(merged.deviceBindings ?? {})) {
      const token = merged.tokens?.[deviceId]
      const existing = keep.deviceBindings[deviceId]
      if (existing) {
        // 同一设备上两个账号合并：保留账号绑定不被覆盖，只补时间与空密钥
        existing.lastSeenAt = Math.max(existing.lastSeenAt, binding.lastSeenAt)
        if (!existing.secret && binding.secret) existing.secret = binding.secret
        if (token && !keep.tokens[deviceId]) {
          keep.tokens[deviceId] = token
          delete merged.tokens?.[deviceId]
        }
        devicesMoved += 1
        continue
      }
      keep.deviceBindings[deviceId] = { ...binding, accountId: keep.id, lastSeenAt: Date.now() }
      if (token) {
        keep.tokens[deviceId] = token
        delete merged.tokens?.[deviceId]
      }
      devicesMoved += 1
    }
    // 兜底：只有令牌没有绑定的旧账号，把令牌一并并入保留账号
    for (const [deviceId, token] of Object.entries(merged.tokens ?? {})) {
      if (!keep.tokens[deviceId]) keep.tokens[deviceId] = token
      delete merged.tokens?.[deviceId]
    }

    // 保留账号资料为空时继承被合并账号的简介/头像，避免合并后资料丢失
    if (keep.profile && merged.profile) {
      if (!keep.profile.bio && merged.profile.bio) keep.profile.bio = merged.profile.bio
      if (!keep.profile.avatarUrl && merged.profile.avatarUrl) keep.profile.avatarUrl = merged.profile.avatarUrl
    }
    keep.lastSeenAt = Math.max(keep.lastSeenAt ?? 0, merged.lastSeenAt ?? 0)

    this.removeAccountInternal(merged)
    this.audit({
      type: 'account.merge',
      accountId: keep.id,
      accountName: keep.name,
      detail: `merged=${merged.id}/${merged.name}；devices=${devicesMoved}`
    })
    return {
      ok: true,
      account: this.summary(keep),
      merged: { id: merged.id, name: merged.name },
      devicesMoved
    }
  }

  /** 供启动迁移 / 测试使用：确保旧账号结构完整 */
  normalizeAll(): void {
    for (const account of Object.values(this.state.accounts)) {
      normalizeAccount(account)
      ensureAccountDeviceBindings(account)
    }
  }

  /**
   * 配置变更后收紧设备上限：按绑定时间从早到晚解绑多余设备。
   * 返回被解绑的设备，供 Room 断开对应在线会话。
   */
  enforceDeviceLimits(): Array<{ accountId: string; accountName: string; deviceId: string; label: string }> {
    const limit = this.policy().maxDevicesPerAccount
    const removed: Array<{ accountId: string; accountName: string; deviceId: string; label: string }> = []
    for (const account of Object.values(this.state.accounts)) {
      const owned = Object.values(account.deviceBindings ?? {}).sort((a, b) => a.boundAt - b.boundAt)
      while (owned.length > limit) {
        const oldest = owned.shift()!
        delete account.deviceBindings![oldest.id]
        if (account.tokens) delete account.tokens[oldest.id]
        removed.push({ accountId: account.id, accountName: account.name, deviceId: oldest.id, label: oldest.label })
        this.audit({
          type: 'device.auto_unbind',
          accountId: account.id,
          accountName: account.name,
          deviceId: oldest.id,
          deviceLabel: oldest.label,
          detail: '配置收紧设备上限，自动解绑最早设备'
        })
      }
    }
    return removed
  }
}
