/**
 * 后台管理鉴权
 *
 * - 密码哈希落盘 data/admin.json；首次启动没有配置时生成随机强密码并在控制台打印一次。
 * - 旧部署遗留的 `123456` 默认密码会在启动时自动轮换为随机密码。
 * - 登录成功发放 HttpOnly + SameSite=Strict 会话 Cookie，并返回 CSRF token。
 * - 可选 TOTP：配置 `ADMIN_TOTP_SECRET`（base32）后登录必须携带动态码。
 * - 会话保存在内存，进程重启后全部失效。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { hashPassword, verifyPassword } from '../auth'
import { isValidTotpSecret, verifyTotp } from './totp'

export interface AdminSession {
  id: string
  csrf: string
  createdAt: number
  expiresAt: number
  /** 审计用连接地址（可能是受信任代理后的真实地址） */
  address?: string
}

interface AdminCredentialFile {
  passwordHash: string
  passwordSalt: string
  updatedAt: number
}

const SESSION_TTL_MS = 8 * 60 * 60 * 1000
const MAX_LOGIN_ATTEMPTS = 5
const LOGIN_WINDOW_MS = 60_000
/** 旧版本内置的后台默认密码；启动检测到它会自动轮换 */
const INITIAL_DEFAULT_PASSWORD = '123456'
export const ADMIN_PASSWORD_MIN_LENGTH = 8

export const ADMIN_COOKIE = 'fv_admin'

const credentialFile = (dataDir: string): string => join(dataDir, 'admin.json')

/** 是否已经存在落盘的后台凭据（用于判断能否在非回环地址启动） */
export const hasStoredAdminCredential = (dataDir: string): boolean => existsSync(credentialFile(dataDir))

const writeCredential = (dataDir: string, password: string): AdminCredentialFile => {
  const { hash, salt } = hashPassword(password)
  const data: AdminCredentialFile = { passwordHash: hash, passwordSalt: salt, updatedAt: Date.now() }
  const file = credentialFile(dataDir)
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
  renameSync(tmp, file)
  return data
}

const readCredential = (dataDir: string): AdminCredentialFile | null => {
  const file = credentialFile(dataDir)
  if (!existsSync(file)) return null
  try {
    const data = JSON.parse(readFileSync(file, 'utf8')) as AdminCredentialFile
    if (!data.passwordHash || !data.passwordSalt) return null
    return data
  } catch {
    return null
  }
}

/** 生成随机后台初始密码（16 位 base64url，可由管理员登录后修改） */
const generateAdminPassword = (): string => randomBytes(12).toString('base64url')

export interface AdminAuthOptions {
  /** base32 编码的 TOTP 密钥；配置后登录必须提供动态码 */
  totpSecret?: string
}

export class AdminAuth {
  private credential: AdminCredentialFile | null = null
  private readonly sessions = new Map<string, AdminSession>()
  private readonly attempts = new Map<string, { count: number; resetAt: number }>()
  private readonly dataDir: string
  private readonly totpSecret: string

  constructor(dataDir: string, options: AdminAuthOptions = {}) {
    this.dataDir = dataDir
    const secret = (options.totpSecret ?? '').trim()
    if (secret && !isValidTotpSecret(secret)) {
      console.warn('[admin] ADMIN_TOTP_SECRET 不是合法的 base32 密钥，已忽略 TOTP')
      this.totpSecret = ''
    } else {
      this.totpSecret = secret
    }
  }

  get totpEnabled(): boolean {
    return Boolean(this.totpSecret)
  }

  /** 初始化凭据；返回本次生成的明文密码（仅用于控制台提示一次） */
  init(envPassword?: string): { generatedPassword?: string; source: 'env' | 'file' | 'default' } {
    const explicit = (envPassword ?? '').trim()
    if (explicit && explicit.length >= ADMIN_PASSWORD_MIN_LENGTH) {
      const existing = this.credential ?? readCredential(this.dataDir)
      if (!existing || !verifyPassword(explicit, existing.passwordHash, existing.passwordSalt)) {
        this.credential = writeCredential(this.dataDir, explicit)
      } else {
        this.credential = existing
      }
      return { source: 'env' }
    }
    if (explicit && explicit.length < ADMIN_PASSWORD_MIN_LENGTH) {
      console.warn(`[admin] ADMIN_PASSWORD 长度不足 ${ADMIN_PASSWORD_MIN_LENGTH} 位，已忽略并改用落盘密码或随机密码`)
    }
    const existing = readCredential(this.dataDir)
    if (existing) {
      // 旧版本默认密码必须退役：检测到 123456 时立即轮换为随机强密码
      if (verifyPassword(INITIAL_DEFAULT_PASSWORD, existing.passwordHash, existing.passwordSalt)) {
        const rotated = generateAdminPassword()
        this.credential = writeCredential(this.dataDir, rotated)
        return { generatedPassword: rotated, source: 'default' }
      }
      this.credential = existing
      return { source: 'file' }
    }
    const generated = generateAdminPassword()
    this.credential = writeCredential(this.dataDir, generated)
    return { generatedPassword: generated, source: 'default' }
  }

  private tooManyAttempts(address: string, now = Date.now()): boolean {
    const entry = this.attempts.get(address)
    if (!entry) return false
    if (now >= entry.resetAt) {
      this.attempts.delete(address)
      return false
    }
    return entry.count >= MAX_LOGIN_ATTEMPTS
  }

  private recordFailure(address: string, now = Date.now()): void {
    const entry = this.attempts.get(address)
    if (!entry || now >= entry.resetAt) {
      this.attempts.set(address, { count: 1, resetAt: now + LOGIN_WINDOW_MS })
      return
    }
    entry.count += 1
  }

  /**
   * 登录。
   *
   * @param address 限流桶键：必须是 TCP 连接地址，不能使用可伪造的 X-Forwarded-For。
   * @param totpCode 启用 TOTP 时必填。
   */
  login(
    password: string,
    address: string,
    totpCode?: string
  ): { ok: true; session: AdminSession } | { ok: false; error: string } {
    const now = Date.now()
    if (this.tooManyAttempts(address, now)) return { ok: false, error: 'too_many_attempts' }
    if (!this.credential) return { ok: false, error: 'not_initialized' }
    if (!password || !verifyPassword(password, this.credential.passwordHash, this.credential.passwordSalt)) {
      this.recordFailure(address, now)
      return { ok: false, error: 'wrong_password' }
    }
    if (this.totpEnabled && !totpCode) {
      this.recordFailure(address, now)
      return { ok: false, error: 'totp_required' }
    }
    if (this.totpEnabled && !verifyTotp(this.totpSecret, totpCode ?? '')) {
      this.recordFailure(address, now)
      return { ok: false, error: 'totp_invalid' }
    }
    this.attempts.delete(address)
    const session: AdminSession = {
      id: randomBytes(24).toString('hex'),
      csrf: randomBytes(18).toString('hex'),
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
      address
    }
    this.sessions.set(session.id, session)
    this.prune(now)
    return { ok: true, session }
  }

  private prune(now = Date.now()): void {
    for (const [id, session] of this.sessions) {
      if (session.expiresAt <= now) this.sessions.delete(id)
    }
    for (const [address, entry] of this.attempts) {
      if (entry.resetAt <= now) this.attempts.delete(address)
    }
  }

  session(id?: string | null): AdminSession | null {
    if (!id) return null
    const session = this.sessions.get(id)
    if (!session) return null
    if (session.expiresAt <= Date.now()) {
      this.sessions.delete(id)
      return null
    }
    return session
  }

  logout(id?: string | null): void {
    if (id) this.sessions.delete(id)
  }

  csrfMatches(session: AdminSession, token: string): boolean {
    if (!token) return false
    const a = Buffer.from(session.csrf)
    const b = Buffer.from(token)
    return a.length === b.length && timingSafeEqual(a, b)
  }

  /** 修改后台密码（需要已登录会话） */
  changePassword(current: string, next: string): boolean {
    if (!this.credential) return false
    if (!verifyPassword(current, this.credential.passwordHash, this.credential.passwordSalt)) return false
    if (next.length < ADMIN_PASSWORD_MIN_LENGTH || next.length > 128) return false
    this.credential = writeCredential(this.dataDir, next)
    // 密码变更后所有旧会话立即失效，避免已泄露的 Cookie 继续使用
    this.sessions.clear()
    return true
  }
}
