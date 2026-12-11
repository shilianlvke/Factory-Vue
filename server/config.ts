/**
 * 联机运行时配置
 *
 * 优先级：内置默认值 ← 环境变量 ← data/server-config.json（后台管理写入）。
 * 后台修改后：热配置立即作用于当前进程；重启配置写入文件，下次启动生效。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isLocale, type Locale } from '@/locales'

export interface OnlineConfig {
  /** 新账号注册开关 */
  registrationMode: 'open' | 'closed'
  /** 账号总数上限，0 = 不限 */
  maxAccounts: number
  /** 每个账号最多绑定设备数（>=1）；超过时自动解绑最早设备 */
  maxDevicesPerAccount: number
  /** 是否允许玩家自行解绑设备（需要密码） */
  allowDeviceSelfUnbind: boolean
  /** 新账号注册必须验证邮箱（默认开启）；关闭后回到昵称+密码直接注册 */
  requireEmailVerification: boolean
  gameSpeed: number
  visibility: 'public' | 'full'
  locale: Locale
  /** 登录页公告 */
  motd: string
  commandRateLimit: number
  tickMs: number
  autosaveMs: number
  /** 后台禁用的内容包 / 插件 ID（重启生效） */
  disabledMods: string[]
  disabledPlugins: string[]
  /** 只加载纯数据插件，禁用全部 WASM 行为（重启生效） */
  safeMode: boolean
}

export const ONLINE_CONFIG_DEFAULTS: OnlineConfig = {
  registrationMode: 'open',
  maxAccounts: 0,
  maxDevicesPerAccount: 1,
  allowDeviceSelfUnbind: true,
  requireEmailVerification: true,
  gameSpeed: 1,
  visibility: 'public',
  locale: 'zh-CN',
  motd: '',
  commandRateLimit: 30,
  tickMs: 1000,
  autosaveMs: 30_000,
  disabledMods: [],
  disabledPlugins: [],
  safeMode: false
}

/** 修改后无需重启即可生效的字段 */
export const HOT_CONFIG_KEYS = [
  'registrationMode',
  'maxAccounts',
  'maxDevicesPerAccount',
  'allowDeviceSelfUnbind',
  'requireEmailVerification',
  'gameSpeed',
  'visibility',
  'locale',
  'motd',
  'commandRateLimit'
] as const satisfies ReadonlyArray<keyof OnlineConfig>

/** 修改后必须重启服务端才生效的字段 */
export const RESTART_CONFIG_KEYS = [
  'tickMs',
  'autosaveMs',
  'disabledMods',
  'disabledPlugins',
  'safeMode'
] as const satisfies ReadonlyArray<keyof OnlineConfig>

const isHotKey = (key: keyof OnlineConfig): boolean => (HOT_CONFIG_KEYS as readonly string[]).includes(key)

const splitIds = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map(item => item.trim())
    .filter(Boolean)

const num = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

/* ----------------------------- 后台管理默认值 ----------------------------- */

/** 后台默认监听地址：默认只监听回环，远程访问必须显式配置。 */
export const ADMIN_DEFAULT_HOST = '127.0.0.1'

/** 是否为回环地址（含 localhost 与 IPv6 回环） */
export const isLoopbackHost = (host: string): boolean => {
  const normalized = host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
  if (!normalized) return false
  if (normalized === 'localhost' || normalized === '::1') return true
  return normalized === '127.0.0.1' || normalized.startsWith('127.')
}

export interface AdminExposureInput {
  host: string
  /** 是否显式配置了满足最小长度的 ADMIN_PASSWORD */
  hasExplicitPassword: boolean
  /** 是否已有落盘的后台凭据（data/admin.json） */
  hasStoredCredential: boolean
}

/**
 * 非回环地址启动后台的前置条件：
 * 必须显式设置强密码，或已经存在落盘凭据（首次启动生成的随机密码）。
 * 否则默认密码会随容器/端口映射直接暴露到公网。
 */
export const canStartRemoteAdmin = (input: AdminExposureInput): boolean =>
  isLoopbackHost(input.host) || input.hasExplicitPassword || input.hasStoredCredential

/** 从环境变量构造基线配置 */
export const configFromEnv = (env: NodeJS.ProcessEnv): OnlineConfig => ({
  ...ONLINE_CONFIG_DEFAULTS,
  maxAccounts: Math.max(0, Math.floor(num(env.MAX_ACCOUNT, ONLINE_CONFIG_DEFAULTS.maxAccounts))),
  gameSpeed: clamp(num(env.GAME_SPEED, ONLINE_CONFIG_DEFAULTS.gameSpeed), 0.1, 100),
  visibility: env.VISIBILITY === 'full' ? 'full' : 'public',
  locale: isLocale(env.FACTORY_LOCALE) ? env.FACTORY_LOCALE : 'zh-CN',
  requireEmailVerification: env.EMAIL_VERIFICATION === '0' ? false : ONLINE_CONFIG_DEFAULTS.requireEmailVerification,
  commandRateLimit: Math.max(1, Math.floor(num(env.COMMAND_RATE_LIMIT, ONLINE_CONFIG_DEFAULTS.commandRateLimit))),
  tickMs: Math.max(50, Math.floor(num(env.TICK_MS, ONLINE_CONFIG_DEFAULTS.tickMs))),
  autosaveMs: Math.max(1000, Math.floor(num(env.AUTOSAVE_MS, ONLINE_CONFIG_DEFAULTS.autosaveMs))),
  disabledPlugins: splitIds(env.FACTORY_DISABLED_PLUGINS),
  safeMode: env.FACTORY_SAFE_MODE === '1'
})

/**
 * 把补丁收敛到合法配置。
 *
 * 导出给后台"变更预演"用：预演必须与真实写入走同一套收敛逻辑，
 * 否则预览里看到的值和保存后落盘的值会不一致。
 */
export const normalizeConfig = (raw: Partial<OnlineConfig>, base: OnlineConfig): OnlineConfig => {
  const config: OnlineConfig = { ...base }
  if (raw.registrationMode === 'open' || raw.registrationMode === 'closed')
    config.registrationMode = raw.registrationMode
  if (typeof raw.maxAccounts === 'number' && Number.isFinite(raw.maxAccounts)) {
    config.maxAccounts = Math.max(0, Math.floor(raw.maxAccounts))
  }
  if (typeof raw.maxDevicesPerAccount === 'number' && Number.isFinite(raw.maxDevicesPerAccount)) {
    config.maxDevicesPerAccount = clamp(Math.floor(raw.maxDevicesPerAccount), 1, 32)
  }
  if (typeof raw.allowDeviceSelfUnbind === 'boolean') config.allowDeviceSelfUnbind = raw.allowDeviceSelfUnbind
  if (typeof raw.requireEmailVerification === 'boolean') {
    config.requireEmailVerification = raw.requireEmailVerification
  }
  if (typeof raw.gameSpeed === 'number' && Number.isFinite(raw.gameSpeed))
    config.gameSpeed = clamp(raw.gameSpeed, 0.1, 100)
  if (raw.visibility === 'public' || raw.visibility === 'full') config.visibility = raw.visibility
  if (isLocale(raw.locale)) config.locale = raw.locale
  if (typeof raw.motd === 'string')
    config.motd = Array.from(raw.motd.replace(/[\u0000-\u001f\u007f]/g, '').trim())
      .slice(0, 200)
      .join('')
  if (typeof raw.commandRateLimit === 'number' && Number.isFinite(raw.commandRateLimit)) {
    config.commandRateLimit = clamp(Math.floor(raw.commandRateLimit), 1, 1000)
  }
  if (typeof raw.tickMs === 'number' && Number.isFinite(raw.tickMs)) {
    config.tickMs = clamp(Math.floor(raw.tickMs), 50, 60_000)
  }
  if (typeof raw.autosaveMs === 'number' && Number.isFinite(raw.autosaveMs)) {
    config.autosaveMs = clamp(Math.floor(raw.autosaveMs), 1000, 3_600_000)
  }
  if (Array.isArray(raw.disabledMods)) {
    config.disabledMods = [
      ...new Set(
        raw.disabledMods
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          .map(id => id.trim())
      )
    ].slice(0, 200)
  }
  if (Array.isArray(raw.disabledPlugins)) {
    config.disabledPlugins = [
      ...new Set(
        raw.disabledPlugins
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          .map(id => id.trim())
      )
    ].slice(0, 200)
  }
  if (typeof raw.safeMode === 'boolean') config.safeMode = raw.safeMode
  return config
}

export interface ServerConfigChange {
  config: OnlineConfig
  changed: Array<keyof OnlineConfig>
  restartRequired: Array<keyof OnlineConfig>
}

/** 可持久化 + 可订阅的配置容器 */
export class ServerConfigStore {
  private current: OnlineConfig
  private readonly file: string | null
  private readonly listeners = new Set<(change: ServerConfigChange) => void>()

  constructor(initial: Partial<OnlineConfig>, options: { file?: string | null } = {}) {
    this.current = normalizeConfig(initial, ONLINE_CONFIG_DEFAULTS)
    this.file = options.file ?? null
  }

  get(): Readonly<OnlineConfig> {
    return this.current
  }

  onChange(listener: (change: ServerConfigChange) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** 合并更新；返回实际变化的字段与其中需要重启的字段 */
  update(patch: Partial<OnlineConfig>): ServerConfigChange {
    const next = normalizeConfig(patch, this.current)
    const changed: Array<keyof OnlineConfig> = []
    for (const key of Object.keys(next) as Array<keyof OnlineConfig>) {
      if (JSON.stringify(next[key]) !== JSON.stringify(this.current[key])) changed.push(key)
    }
    if (changed.length === 0) return { config: this.current, changed, restartRequired: [] }
    const restartRequired = changed.filter(key => !isHotKey(key))
    this.current = next
    this.save()
    const change = { config: next, changed, restartRequired }
    for (const listener of this.listeners) listener(change)
    return change
  }

  save(): void {
    if (!this.file) return
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      const tmp = `${this.file}.tmp`
      writeFileSync(tmp, JSON.stringify(this.current, null, 2), 'utf8')
      renameSync(tmp, this.file)
    } catch (error) {
      console.error('[config] 保存联机配置失败', error)
    }
  }
}

export const serverConfigFile = (dataDir: string): string => join(dataDir, 'server-config.json')

/** 启动时读取：默认值 ← 环境变量 ← 配置文件 */
export const loadServerConfig = (dataDir: string, env: NodeJS.ProcessEnv): ServerConfigStore => {
  const base = configFromEnv(env)
  const file = serverConfigFile(dataDir)
  let stored: Partial<OnlineConfig> = {}
  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) stored = parsed as Partial<OnlineConfig>
    } catch (error) {
      console.warn(`[config] 读取 ${file} 失败，使用环境变量配置`, error)
    }
  }
  return new ServerConfigStore({ ...base, ...stored }, { file })
}
