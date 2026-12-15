/**
 * 服务端世界状态：定义、创建、序列化
 */
import { randomBytes } from 'node:crypto'
import type { DebrisField, Planet, Player, PlayerSpawn } from '@/types/game'
import type { Locale } from '@/locales'
import type {
  AccountProfile,
  ArrivalFactionId,
  ArrivalPlanetType,
  ContentHandshake,
  HomeworldSelection
} from '@/core/protocol'
import { ARRIVAL_FACTION_IDS, ARRIVAL_PLANET_TYPES, HOMEWORLD_LIMITS } from '@/core/protocol'
import { deserializeSiteCoordinate } from '@/core/coordinates'
import { CoordinateRegistry, type CoordinateKeyRing, type RegistrySnapshot } from './registry'
import { contentMetaOf } from '@/content/active'
import { sanitizeFactoryAccount } from '@/content/saveSanitize'
import { createFactoryAccount, normalizeFactoryAccount } from '@/logic/factory/account'
import type { GlobalMarketState } from '@/logic/factory/globalMarket'
import { resolveContent, resolvePlugins, type GameContext, type GameContextRef } from '@/core/context'
import { applyStateMigrations } from './migrations'
import { hashToken } from './auth'
import {
  createRegionRegistry,
  normalizeRegionBinding,
  normalizeRegionRegistry,
  type RegionBinding,
  type RegionRegistry
} from './regions/types'

/** 存档格式版本（v6：发行区绑定与动态分配表） */
export const STATE_VERSION = 6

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
 * v4 起设备绑定归属账号：`Account.deviceBindings` 记录该账号登录过的设备，
 * 一台设备可以同时出现在多个账号的设备列表里，不再有全局独占绑定。
 */
export interface Account {
  id: string
  name: string
  /** 统一账号邮箱；旧账号在首次带邮箱登录时补绑 */
  email?: string
  /** 邮箱通过验证码确认归属的时间；缺失表示未验证（旧账号 / 换绑前） */
  emailVerifiedAt?: number
  /** 旧版单令牌（v2 及以前）；首次登录后迁移到 tokens[deviceId]，然后清空 */
  token?: string
  /** 旧版单令牌的 SHA-256；加载迁移后代替明文 token 参与校验 */
  legacyTokenHash?: string
  /** 设备 ID → 令牌（v3） */
  tokens?: Record<string, AccountToken>
  /** 设备 ID → 该账号在该设备上的绑定（v4）；与 tokens 分开保存，吊销令牌不会丢设备展示信息 */
  deviceBindings?: Record<string, DeviceBinding>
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
  /** 注册时绑定的发行区；旧账号或未绑定账号可能没有 */
  regionBinding?: RegionBinding
}

/** 账号在某台设备上的绑定信息（v4 起由 Account.deviceBindings 持有） */
export interface DeviceBinding {
  id: string
  accountId: string
  /** 展示名（Windows · Chrome），不参与身份判定 */
  label: string
  /** 服务端下发的设备密钥；客户端丢失时可用账号密码恢复 */
  secret: string
  boundAt: number
  lastSeenAt: number
}

/** 服务端完整世界 */
export interface ServerState {
  version: number
  createdAt: number
  addressPrefix?: string
  gameSpeed: number
  locale: Locale
  accounts: Record<string, Account>
  /**
   * v3 及以前的全局设备绑定表；v4 起仅保留为空对象。
   * 新代码只读写 `Account.deviceBindings`，这里不再作为身份判据。
   */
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
  /** 动态分配的发行区表；静态国家表固定在代码中 */
  regions?: RegionRegistry
  /** 该宇宙的坐标注册表；只在配置了坐标密钥时创建 */
  coordinateRegistry?: CoordinateRegistry
}

export interface CreateStateOptions {
  gameSpeed?: number
  locale?: Locale
  content?: ContentHandshake
  /** 显式内容/插件上下文；未提供时回退进程级单例（迁移期兼容） */
  context?: GameContext
  /** 提供时创建该宇宙的坐标注册表 */
  coordinateKeys?: CoordinateKeyRing
}

/** 创建一份全新的世界状态（NPC 已下线，星球由玩家前哨/信号系统承载） */
export const createState = (options: CreateStateOptions = {}): ServerState => {
  const locale = options.locale ?? 'zh-CN'
  return {
    version: STATE_VERSION,
    createdAt: Date.now(),
    addressPrefix: randomBytes(6).toString('hex'),
    gameSpeed: options.gameSpeed ?? 1,
    locale,
    accounts: {},
    devices: {},
    players: {},
    planets: {},
    debrisFields: {},
    content: options.content ?? contentMetaOf(options.context?.content),
    lastTickAt: Date.now(),
    regions: createRegionRegistry(),
    ...(options.coordinateKeys ? { coordinateRegistry: new CoordinateRegistry(options.coordinateKeys) } : {})
  }
}

/** 账号资料默认值 */
export const defaultAccountProfile = (): AccountProfile => ({
  bio: '',
  avatarUrl: '',
  displayName: '',
  homeworld: undefined
})

const inRange = (value: unknown, [min, max]: readonly [number, number]): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

/** 服务端只接受协议内的枚举和合法坐标，避免旧/恶意客户端写入脏资料。 */
export const normalizeHomeworld = (raw: unknown): HomeworldSelection | undefined => {
  if (!raw || typeof raw !== 'object') return undefined
  const source = raw as Partial<HomeworldSelection>
  if (
    !inRange(source.galaxy, HOMEWORLD_LIMITS.galaxy) ||
    !inRange(source.system, HOMEWORLD_LIMITS.system) ||
    !inRange(source.orbit, HOMEWORLD_LIMITS.orbit) ||
    !ARRIVAL_PLANET_TYPES.includes(source.planetType as ArrivalPlanetType)
  ) {
    return undefined
  }
  const label = typeof source.label === 'string' ? Array.from(source.label.trim()).slice(0, 48).join('') : ''
  return {
    galaxy: source.galaxy,
    system: source.system,
    orbit: source.orbit,
    planetType: source.planetType as ArrivalPlanetType,
    ...(label ? { label } : {})
  }
}

/** 只接受当前坐标模型；旧 `siteAddress` 不映射、不补写。 */
export const normalizeSpawn = (raw: unknown): PlayerSpawn | undefined => {
  if (!raw || typeof raw !== 'object') return undefined
  const source = raw as Partial<PlayerSpawn>
  if (
    typeof source.universeId !== 'string' ||
    !source.universeId ||
    typeof source.templateId !== 'string' ||
    !Number.isInteger(source.templateVersion) ||
    typeof source.claimId !== 'string' ||
    !source.claimId ||
    typeof source.claimedAt !== 'number' ||
    !Number.isFinite(source.claimedAt)
  ) {
    return undefined
  }
  try {
    const coordinate = deserializeSiteCoordinate(source.coordinate as PlayerSpawn['coordinate'])
    if (coordinate.universeId !== source.universeId || coordinate.satellite !== 0) return undefined
    return {
      universeId: source.universeId,
      coordinate: source.coordinate as PlayerSpawn['coordinate'],
      templateId: source.templateId,
      templateVersion: source.templateVersion as number,
      claimId: source.claimId,
      claimedAt: source.claimedAt
    }
  } catch {
    return undefined
  }
}

const normalizeSpawns = (raw: unknown): Record<string, PlayerSpawn> => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const spawns: Record<string, PlayerSpawn> = {}
  for (const [universeId, value] of Object.entries(raw)) {
    const spawn = normalizeSpawn(value)
    if (spawn && spawn.universeId === universeId) spawns[universeId] = spawn
  }
  return spawns
}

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
  const spawns = normalizeSpawns(rawProfile.spawns)
  account.profile = {
    bio: typeof rawProfile.bio === 'string' ? rawProfile.bio : '',
    avatarUrl: typeof rawProfile.avatarUrl === 'string' ? rawProfile.avatarUrl : '',
    displayName: typeof rawProfile.displayName === 'string' ? rawProfile.displayName : '',
    ...(ARRIVAL_FACTION_IDS.includes(rawProfile.faction as ArrivalFactionId)
      ? { faction: rawProfile.faction as ArrivalFactionId }
      : {}),
    ...(normalizeHomeworld(rawProfile.homeworld) ? { homeworld: normalizeHomeworld(rawProfile.homeworld) } : {}),
    ...(Object.keys(spawns).length > 0 ? { spawns } : {})
  }
  if (typeof account.email === 'string') {
    const email = account.email.trim().toLowerCase()
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 120) account.email = email
    else delete account.email
  } else {
    delete account.email
  }
  if (typeof account.emailVerifiedAt !== 'number' || !Number.isFinite(account.emailVerifiedAt) || !account.email) {
    delete account.emailVerifiedAt
  }
  if (!account.deviceBindings || typeof account.deviceBindings !== 'object' || Array.isArray(account.deviceBindings)) {
    account.deviceBindings = {}
  } else {
    for (const [deviceId, binding] of Object.entries(account.deviceBindings)) {
      if (!binding || typeof binding !== 'object') {
        delete account.deviceBindings[deviceId]
        continue
      }
      binding.id = deviceId
      binding.accountId = account.id
      binding.label = typeof binding.label === 'string' && binding.label ? binding.label : '未知设备'
      binding.secret = typeof binding.secret === 'string' ? binding.secret : ''
      binding.boundAt = typeof binding.boundAt === 'number' ? binding.boundAt : Date.now()
      binding.lastSeenAt = typeof binding.lastSeenAt === 'number' ? binding.lastSeenAt : binding.boundAt
      // 账号表不长期保存原始 IP；旧档残留字段在加载时清除。
      delete (binding as DeviceBinding & { lastAddress?: string }).lastAddress
    }
  }
  const regionBinding = normalizeRegionBinding(account.regionBinding)
  if (regionBinding) account.regionBinding = regionBinding
  else delete account.regionBinding
  if (account.status !== 'disabled') account.status = 'active'
  if (account.role !== 'admin') account.role = 'player'
  return account
}

/**
 * 给只有令牌、没有设备绑定的账号补默认绑定（v4 加载/迁移兼容）。
 * 不覆盖已有绑定，避免把真实设备标签和设备密钥替换成默认值。
 */
export const ensureAccountDeviceBindings = (account: Account): void => {
  account.deviceBindings ??= {}
  for (const [deviceId, entry] of Object.entries(account.tokens ?? {})) {
    if (account.deviceBindings[deviceId]) continue
    const boundAt = typeof entry.issuedAt === 'number' ? entry.issuedAt : Date.now()
    const lastSeenAt = typeof entry.lastUsedAt === 'number' ? entry.lastUsedAt : boundAt
    account.deviceBindings[deviceId] = {
      id: deviceId,
      accountId: account.id,
      label: '未知设备',
      secret: '',
      boundAt,
      lastSeenAt
    }
  }
}

/**
 * 迁移旧存档：补设备表、账号资料与玩家资料镜像。
 * 旧账号没有设备绑定，第一次登录时由 AccountService 按密码/令牌补绑。
 */
export const migrateState = (state: ServerState): void => {
  if (state.version >= STATE_VERSION) return
  const from = state.version
  const result = applyStateMigrations(state, { normalizeAccount, defaultProfile: defaultAccountProfile })
  if (!result.ok) {
    console.warn('[state] 迁移失败，已回滚到迁移前快照', result.error)
    return
  }
  if (result.applied.length > 0) {
    console.log(`[state] 迁移 v${from} 存档 → v${state.version}：${result.applied.join(', ')}`)
    for (const account of Object.values(state.accounts)) ensureAccountDeviceBindings(account)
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
export const parseState = (
  raw: string,
  context?: GameContextRef,
  coordinateKeys?: CoordinateKeyRing
): ServerState | null => {
  try {
    const parsed = JSON.parse(raw) as ServerState
    if (!parsed || typeof parsed !== 'object') return null
    if (
      typeof parsed.version !== 'number' ||
      !Number.isInteger(parsed.version) ||
      parsed.version < 1 ||
      parsed.version > STATE_VERSION
    ) {
      console.warn(`[state] 存档版本不匹配：${parsed.version} != ${STATE_VERSION}`)
      return null
    }
    parsed.content ??= contentMetaOf(context?.content)
    parsed.accounts ??= {}
    parsed.devices ??= {}
    parsed.players ??= {}
    parsed.planets ??= {}
    parsed.debrisFields ??= {}
    parsed.regions = normalizeRegionRegistry(parsed.regions)
    const rawRegistry = (parsed as unknown as { coordinateRegistry?: unknown }).coordinateRegistry
    if (rawRegistry) {
      if (!coordinateKeys) {
        console.error('[state] 存档包含坐标注册表，但当前进程没有配置坐标密钥')
        return null
      }
      parsed.coordinateRegistry = CoordinateRegistry.fromJSON(rawRegistry as RegistrySnapshot, coordinateKeys)
    }
    for (const player of Object.values(parsed.players)) {
      if (!player.factory) player.factory = createFactoryAccount()
      else {
        sanitizeFactoryAccount(player.factory, resolveContent(context?.content))
        normalizeFactoryAccount(player.factory)
        if (player.factory.factory) resolvePlugins(context?.plugins)?.restoreState(player.factory.factory)
      }
    }
    migrateState(parsed)
    // v4 起设备绑定只存在于 Account.deviceBindings；旧全局表即使被手工写入也不再作为判据
    if (parsed.version >= 4) parsed.devices = {}
    // 版本号相同也可能残留旧明文令牌（如手工编辑/旧写盘路径）；
    // 加载时统一归一化，保证服务端内存与下次落盘都不再出现明文。
    for (const account of Object.values(parsed.accounts)) {
      normalizeAccount(account)
      ensureAccountDeviceBindings(account)
    }
    return parsed
  } catch (error) {
    console.error('[state] 存档解析失败', error)
    return null
  }
}
