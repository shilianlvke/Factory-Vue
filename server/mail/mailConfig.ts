/**
 * 官方发件邮箱配置
 *
 * 与 `server-config.json` 分开存放：这里含 SMTP 授权码，属于凭据，
 * 只允许后台读写，且任何接口都不回显明文密码。
 * 文件权限尽量收紧到 0600（Windows 上 chmod 不生效，属正常现象）。
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { MAX_EMAIL_LENGTH, normalizeEmail } from '../accounts'

export type MailSecureMode = 'tls' | 'starttls' | 'none'

export interface MailConfig {
  /** 总开关；关闭后验证码接口直接返回 mail_disabled */
  enabled: boolean
  /** SMTP 主机，如 smtp.qq.com */
  host: string
  port: number
  /** tls=465 直连；starttls=587 升级；none=明文（仅内网测试） */
  secure: MailSecureMode
  /** SMTP 登录名；部分服务商与发件地址不同 */
  user: string
  /** 授权码 / SMTP 密码；只在文件里保存，接口永不返回 */
  password: string
  /** 发件邮箱（官方邮箱） */
  fromAddress: string
  /** 发件人显示名 */
  fromName: string
  /** 回复地址，可空 */
  replyTo: string
  /** 每日发信上限，防止配额被刷 */
  dailyLimit: number
}

/** 后台可见的配置（密码脱敏） */
export type MailConfigView = Omit<MailConfig, 'password'> & { passwordSet: boolean }

export const DEFAULT_MAIL_CONFIG: MailConfig = {
  enabled: false,
  host: '',
  port: 465,
  secure: 'tls',
  user: '',
  password: '',
  fromAddress: '',
  fromName: 'Factory Vue',
  replyTo: '',
  dailyLimit: 500
}

export type MailFieldType = 'text' | 'password' | 'number' | 'boolean' | 'select'

export interface MailFieldMeta {
  key: keyof MailConfig
  label: string
  type: MailFieldType
  placeholder?: string
  help?: string
  unit?: string
  min?: number
  max?: number
  options?: Array<{ value: string; label: string }>
}

/** 后台表单字段描述：表单、帮助文案与保存校验共用一份，避免三处漂移 */
export const MAIL_FIELDS: readonly MailFieldMeta[] = [
  {
    key: 'enabled',
    label: '启用邮件服务',
    type: 'boolean',
    help: '关闭后验证码接口返回 mail_disabled；强制邮箱注册会因此无法完成。'
  },
  {
    key: 'host',
    label: 'SMTP 主机',
    type: 'text',
    placeholder: 'smtp.qq.com',
    help: 'QQ 邮箱 smtp.qq.com；163 邮箱 smtp.163.com；企业邮箱按服务商文档填写。'
  },
  {
    key: 'port',
    label: '端口',
    type: 'number',
    min: 1,
    max: 65535,
    help: 'TLS 常用 465，STARTTLS 常用 587。'
  },
  {
    key: 'secure',
    label: '加密方式',
    type: 'select',
    options: [
      { value: 'tls', label: 'TLS 直连（465）' },
      { value: 'starttls', label: 'STARTTLS（587）' },
      { value: 'none', label: '明文（仅内网测试）' }
    ],
    help: '优先 TLS；选中后端口会自动带出常用值。'
  },
  {
    key: 'user',
    label: 'SMTP 用户名',
    type: 'text',
    placeholder: 'noreply@example.com',
    help: '通常与发件邮箱相同；留空表示服务器不需要认证。'
  },
  {
    key: 'password',
    label: 'SMTP 密码 / 授权码',
    type: 'password',
    placeholder: '已设置，留空保持不变',
    help: 'QQ / 163 必须使用「授权码」，不是邮箱登录密码。'
  },
  {
    key: 'fromAddress',
    label: '发件邮箱（官方邮箱）',
    type: 'text',
    placeholder: 'noreply@example.com',
    help: '玩家收到的邮件显示此地址；建议与 SMTP 用户名同域。'
  },
  {
    key: 'fromName',
    label: '发件人显示名',
    type: 'text',
    placeholder: 'Factory Vue',
    help: '收件箱里显示的署名，最多 48 字。'
  },
  {
    key: 'replyTo',
    label: '回复地址',
    type: 'text',
    placeholder: 'support@example.com（可空）',
    help: '玩家点「回复」时的目标地址；留空则不设置。'
  },
  {
    key: 'dailyLimit',
    label: '每日发信上限',
    type: 'number',
    min: 1,
    max: 10000,
    unit: '封',
    help: '超出后拒发并记日志，保护服务商配额。'
  }
]

const HOST_PATTERN = /^[a-zA-Z0-9.-]{1,253}$/

const text = (value: unknown, max: number): string => {
  if (typeof value !== 'string') return ''
  return Array.from(value.replace(/[\u0000-\u001f\u007f]/g, '').trim())
    .slice(0, max)
    .join('')
}

const bool = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback)

const clampInt = (value: unknown, min: number, max: number, fallback: number): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.floor(value)))
}

/** 收敛任意输入为合法配置；密码为空字符串时表示「保持不变」由 update 处理 */
export const normalizeMailConfig = (raw: Partial<MailConfig>, base: MailConfig = DEFAULT_MAIL_CONFIG): MailConfig => {
  const host = text(raw.host ?? base.host, 253).toLowerCase()
  const secure: MailSecureMode =
    raw.secure === 'starttls' || raw.secure === 'none' || raw.secure === 'tls'
      ? raw.secure
      : base.secure
  return {
    enabled: bool(raw.enabled, base.enabled),
    host: HOST_PATTERN.test(host) ? host : '',
    port: clampInt(raw.port ?? base.port, 1, 65535, base.port),
    secure,
    user: text(raw.user ?? base.user, MAX_EMAIL_LENGTH),
    password: typeof raw.password === 'string' ? raw.password.slice(0, 256) : base.password,
    fromAddress: normalizeEmail(String(raw.fromAddress ?? base.fromAddress)),
    fromName: text(raw.fromName ?? base.fromName, 48) || 'Factory Vue',
    replyTo: normalizeEmail(String(raw.replyTo ?? base.replyTo)),
    dailyLimit: clampInt(raw.dailyLimit ?? base.dailyLimit, 1, 10_000, base.dailyLimit)
  }
}

/** 配置是否具备发信条件（认证可选） */
export const isMailReady = (config: MailConfig): boolean =>
  config.enabled && Boolean(config.host) && Boolean(config.fromAddress)

export const toMailView = (config: MailConfig): MailConfigView => {
  const { password, ...rest } = config
  return { ...rest, passwordSet: Boolean(password) }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

export class MailConfigStore {
  private current: MailConfig
  private readonly file: string | null

  constructor(file: string | null, initial: Partial<MailConfig> = {}) {
    this.file = file
    this.current = normalizeMailConfig(initial, DEFAULT_MAIL_CONFIG)
  }

  get(): Readonly<MailConfig> {
    return this.current
  }

  view(): MailConfigView {
    return toMailView(this.current)
  }

  ready(): boolean {
    return isMailReady(this.current)
  }

  /**
   * 合并保存。
   * - `password` 为空字符串：保持原值（后台占位「留空保持不变」）；
   * - `clearPassword`：显式清除，用于切换到免认证服务器。
   */
  update(patch: Record<string, unknown> & { clearPassword?: boolean }): MailConfig {
    const { clearPassword, ...rest } = patch
    const next = normalizeMailConfig(rest as Partial<MailConfig>, this.current)
    if (clearPassword === true) next.password = ''
    else if (!String(rest.password ?? '')) next.password = this.current.password
    // 加密方式与端口联动：用户只改加密方式时给出常用端口，避免 465+STARTTLS 这类必然失败的组合
    if (rest.secure !== undefined && rest.port === undefined) {
      if (next.secure === 'starttls') next.port = 587
      else if (next.secure === 'tls') next.port = 465
    }
    this.current = next
    this.save()
    return next
  }

  private save(): void {
    if (!this.file) return
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      const tmp = `${this.file}.tmp`
      writeFileSync(tmp, JSON.stringify(this.current, null, 2), { encoding: 'utf8', mode: 0o600 })
      try {
        chmodSync(tmp, 0o600)
      } catch {
        // Windows 等平台可能不支持，忽略
      }
      renameSync(tmp, this.file)
    } catch (error) {
      console.error('[mail] 保存邮件配置失败', error)
    }
  }
}

export const mailConfigFile = (dataDir: string): string => join(dataDir, 'mail.json')

/** 启动读取；文件损坏时回退默认值并保留原文件，方便人工排查 */
export const loadMailConfig = (dataDir: string | null, initial: Partial<MailConfig> = {}): MailConfigStore => {
  const file = dataDir ? mailConfigFile(dataDir) : null
  let stored: Partial<MailConfig> = {}
  if (file && existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown
      if (isRecord(parsed)) stored = parsed as Partial<MailConfig>
    } catch (error) {
      console.warn(`[mail] 读取 ${file} 失败，使用默认配置`, error)
    }
  }
  return new MailConfigStore(file, { ...initial, ...stored })
}
