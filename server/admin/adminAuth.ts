/**
 * 后台管理鉴权
 *
 * - 密码哈希落盘 data/admin.json；首次启动没有配置时使用默认密码 123456 并在控制台打印一次。
 * - 登录成功发放 HttpOnly + SameSite=Strict 会话 Cookie，并返回 CSRF token。
 * - 会话保存在内存，进程重启后全部失效。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { hashPassword, verifyPassword } from '../auth'

export interface AdminSession {
  id: string
  csrf: string
  createdAt: number
  expiresAt: number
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

/** 首次部署且未配置 ADMIN_PASSWORD / data/admin.json 时使用的默认后台密码 */
export const DEFAULT_ADMIN_PASSWORD = '123456'

export const ADMIN_COOKIE = 'fv_admin'

const credentialFile = (dataDir: string): string => join(dataDir, 'admin.json')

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

export class AdminAuth {
  private credential: AdminCredentialFile | null = null
  private readonly sessions = new Map<string, AdminSession>()
  private readonly attempts = new Map<string, { count: number; resetAt: number }>()
  private readonly dataDir: string

  constructor(dataDir: string) {
    this.dataDir = dataDir
  }

  /** 初始化凭据；返回首次使用的明文密码（仅用于控制台提示一次） */
  init(envPassword?: string): { generatedPassword?: string; source: 'env' | 'file' | 'default' } {
    if (envPassword && envPassword.trim().length >= 6) {
      const password = envPassword.trim()
      const existing = this.credential ?? readCredential(this.dataDir)
      if (!existing || !verifyPassword(password, existing.passwordHash, existing.passwordSalt)) {
        this.credential = writeCredential(this.dataDir, password)
      } else {
        this.credential = existing
      }
      return { source: 'env' }
    }
    const existing = readCredential(this.dataDir)
    if (existing) {
      this.credential = existing
      return { source: 'file' }
    }
    const generated = DEFAULT_ADMIN_PASSWORD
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

  login(password: string, address: string): { ok: true; session: AdminSession } | { ok: false; error: string } {
    const now = Date.now()
    if (this.tooManyAttempts(address, now)) return { ok: false, error: 'too_many_attempts' }
    if (!this.credential) return { ok: false, error: 'not_initialized' }
    if (!password || !verifyPassword(password, this.credential.passwordHash, this.credential.passwordSalt)) {
      this.recordFailure(address, now)
      return { ok: false, error: 'wrong_password' }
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
    if (next.length < 6 || next.length > 128) return false
    this.credential = writeCredential(this.dataDir, next)
    // 密码变更后所有旧会话立即失效，避免已泄露的 Cookie 继续使用
    this.sessions.clear()
    return true
  }
}
