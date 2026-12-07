/**
 * 服务端世界状态：定义、创建、序列化
 */
import type { DebrisField, Planet, Player } from '@/types/game'
import type { Locale } from '@/locales'
import type { AccountProfile, ContentHandshake } from '@/core/protocol'
import { contentMetaOf } from '@/content/active'
import { sanitizeFactoryAccount } from '@/content/saveCompat'
import { createFactoryAccount, normalizeFactoryAccount } from '@/logic/factory/account'
import type { GlobalMarketState } from '@/logic/factory/globalMarket'
import { resolveContent, resolvePlugins, type GameContext, type GameContextRef } from '@/core/context'
import { hashToken } from './auth'

/** 存档格式版本（v3：设备绑定账号 + 账号资料 + 每设备令牌） */
export const STATE_VERSION = 3

/** 每个设备独立的重连令牌；换设备登录不会踢掉其它已绑定设备 */
export interface AccountToken {
  /** SHA-256(令牌) 十六进制；服务端不再保存明文令牌 */
  hash?: string
  /** 旧版明文令牌（仅迁移期读取；加载后立即转为 hash 并清空） */
  token?: string
  issuedAt: number
  lastUsedAt: number
  /** 过期时间戳；旧版令牌没有该字段，首次使用后补写 */
  expiresAt?: number
}

/**
 * 账号。
 *
 * v3 起账号不再只靠昵称识别：设备绑定表 `ServerState.devices` 决定
 * 「这台设备属于哪个账号」，账号本身可以绑定多台设备（上限由联机配置决定）。
 */
export interface Account {
  id: string
  name: string
  /** 旧版单令牌（v2 及以前）；首次登录后迁移到 tokens[deviceId]，然后清空 */
  token?: string
  /** 旧版单令牌的 SHA-256；加载迁移后代替明文 token 参与校验 */
  legacyTokenHash?: string
  /** 设备 ID → 令牌（v3） */
  tokens?: Record<string, AccountToken>
  locale: Locale
  createdAt: number
  lastSeenAt: number
  /** 密码哈希（scrypt）；老账号可能没有，只能靠令牌重连 */
  passwordHash?: string
  passwordSalt?: string
  /** 联机账号资料（头像/简介）；昵称就是 name */
  profile?: AccountProfile
  status?: 'active' | 'disabled'
  role?: 'player' | 'admin'
  /** 连续登录失败次数 / 锁定截止时间 */
  failedAttempts?: number
  lockedUntil?: number
  /** 旧账号密码短于当前策略：允许登录，但提示改密 */
  passwordWeak?: boolean
  /** 最近一次登录使用的设备（诊断） */
  lastDeviceId?: string
}

/** 设备 → 账号的独占绑定 */
export interface DeviceBinding {
  id: string
  accountId: string
  /** 展示名（Windows · Chrome），不参与身份判定 */
  label: string
  /** 服务端下发的设备密钥；客户端丢失时可用账号密码恢复 */
  secret: string
  boundAt: number
  lastSeenAt: number
  /** 最近一次连接地址，仅用于审计 */
  lastAddress?: string
}

/** 服务端完整世界 */
export interface ServerState {
  version: number
  createdAt: number
  gameSpeed: number
  locale: Locale
  accounts: Record<string, Account>
  /** 设备绑定表；每台设备最多指向一个账号 */
  devices: Record<string, DeviceBinding>
  players: Record<string, Player>
  /** 星球（key = galaxy:system:position），NPC 已下线后主要承载玩家前哨/星图记录 */
  planets: Record<string, Planet>
  debrisFields: Record<string, DebrisField>
  /** 星门状态（玩家占领结果需要落盘） */
  gates?: Record<string, import('@/logic/gateCaptureLogic').GateState>
  /** 全局异步市场订单簿 */
  globalMarket?: GlobalMarketState
  /** 世界创建/最近一次加载时使用的内容包快照 */
  content?: ContentHandshake
  /** 上次服务端 tick 的墙钟时间（ms），用于重启后的离线快进 */
  lastTickAt?: number
}

export interface CreateStateOptions {
  gameSpeed?: number
  locale?: Locale
  content?: ContentHandshake
  /** 显式内容/插件上下文；未提供时回退进程级单例（迁移期兼容） */
  context?: GameContext
}

/** 创建一份全新的世界状态（NPC 已下线，星球由玩家前哨/信号系统承载） */
export const createState = (options: CreateStateOptions = {}): ServerState => {
  const locale = options.locale ?? 'zh-CN'
  return {
    version: STATE_VERSION,
    createdAt: Date.now(),
    gameSpeed: options.gameSpeed ?? 1,
    locale,
    accounts: {},
    devices: {},
    players: {},
    planets: {},
    debrisFields: {},
    content: options.content ?? contentMetaOf(options.context?.content),
    lastTickAt: Date.now()
  }
}

/** 账号资料默认值 */
export const defaultAccountProfile = (): AccountProfile => ({ bio: '', avatarUrl: '' })

/**
 * 把旧账号补成 v3 结构（幂等）。
 *
 * 迁移期安全处理：任何旧版明文令牌（单令牌或设备令牌）都会转成 SHA-256 哈希后清空，
 * 保证落盘的 world.json 不再出现明文令牌。
 */
export const normalizeAccount = (account: Account): Account => {
  if (typeof account.token === 'string' && account.token) {
    account.legacyTokenHash = hashToken(account.token)
    delete account.token
  }
  if (!account.tokens || typeof account.tokens !== 'object' || Array.isArray(account.tokens)) {
    account.tokens = {}
  } else {
    for (const [deviceId, entry] of Object.entries(account.tokens)) {
      if (!entry || typeof entry !== 'object') {
        delete account.tokens[deviceId]
        continue
      }
      const legacyToken = (entry as { token?: unknown }).token
      if (typeof legacyToken === 'string' && legacyToken) entry.hash = hashToken(legacyToken)
      delete (entry as { token?: unknown }).token
      if (typeof entry.hash !== 'string' || !entry.hash) delete account.tokens[deviceId]
    }
  }
  const rawProfile = (account.profile ?? {}) as Partial<AccountProfile>
  account.profile = {
    bio: typeof rawProfile.bio === 'string' ? rawProfile.bio : '',
    avatarUrl: typeof rawProfile.avatarUrl === 'string' ? rawProfile.avatarUrl : ''
  }
  if (account.status !== 'disabled') account.status = 'active'
  if (account.role !== 'admin') account.role = 'player'
  return account
}

/**
 * 迁移旧存档：补设备表、账号资料与玩家资料镜像。
 * 旧账号没有设备绑定，第一次登录时由 AccountService 按密码/令牌补绑。
 */
export const migrateState = (state: ServerState): void => {
  state.devices ??= {}
  state.accounts ??= {}
  for (const account of Object.values(state.accounts)) normalizeAccount(account)
  // 清理指向不存在账号的孤儿设备绑定
  for (const [deviceId, binding] of Object.entries(state.devices)) {
    if (!binding || typeof binding !== 'object' || !state.accounts[binding.accountId]) {
      delete state.devices[deviceId]
      continue
    }
    binding.label = typeof binding.label === 'string' && binding.label ? binding.label : '未知设备'
    binding.secret = typeof binding.secret === 'string' ? binding.secret : ''
    binding.boundAt = typeof binding.boundAt === 'number' ? binding.boundAt : Date.now()
    binding.lastSeenAt = typeof binding.lastSeenAt === 'number' ? binding.lastSeenAt : binding.boundAt
  }
  for (const player of Object.values(state.players)) {
    const account = state.accounts[player.id]
    if (account) {
      player.name = account.name
      account.profile ??= defaultAccountProfile()
      player.profile = { ...account.profile }
    } else {
      player.profile ??= { bio: '', avatarUrl: '' }
    }
  }
}

/** 序列化（落盘用） */
export const serializeState = (state: ServerState, context?: GameContextRef): string => {
  const plugins = resolvePlugins(context?.plugins)
  if (plugins) {
    for (const player of Object.values(state.players)) {
      if (player.factory?.factory) plugins.captureState(player.factory.factory)
    }
  }
  return JSON.stringify(state)
}

/** 反序列化（带版本校验，失败返回 null） */
export const parseState = (raw: string, context?: GameContextRef): ServerState | null => {
  try {
    const parsed = JSON.parse(raw) as ServerState
    if (!parsed || typeof parsed !== 'object') return null
    if (parsed.version !== 1 && parsed.version !== 2 && parsed.version !== STATE_VERSION) {
      console.warn(`[state] 存档版本不匹配：${parsed.version} != ${STATE_VERSION}`)
      return null
    }
    if (parsed.version < STATE_VERSION) {
      console.log(`[state] 迁移 v${parsed.version} 存档：补写设备绑定与账号资料`)
      parsed.version = STATE_VERSION
    }
    parsed.content ??= contentMetaOf(context?.content)
    parsed.accounts ??= {}
    parsed.devices ??= {}
    parsed.players ??= {}
    parsed.planets ??= {}
    parsed.debrisFields ??= {}
    for (const player of Object.values(parsed.players)) {
      if (!player.factory) player.factory = createFactoryAccount()
      else {
        sanitizeFactoryAccount(player.factory, resolveContent(context?.content))
        normalizeFactoryAccount(player.factory)
        if (player.factory.factory) resolvePlugins(context?.plugins)?.restoreState(player.factory.factory)
      }
    }
    migrateState(parsed)
    return parsed
  } catch (error) {
    console.error('[state] 存档解析失败', error)
    return null
  }
}
