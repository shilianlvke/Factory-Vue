/**
 * 服务端世界状态：定义、创建、序列化
 */
import { randomBytes } from 'node:crypto'
import { contentMetaOf } from '@/content/active'
import { sanitizeFactoryAccount } from '@/content/saveSanitize'
import { type GameContext, type GameContextRef, resolveContent, resolvePlugins } from '@/core/context'
import { deserializeSiteCoordinate, discoveredSystemKey } from '@/core/coordinates'
import type {
  AccountProfile,
  ArrivalFactionId,
  ArrivalPlanetType,
  ContentHandshake,
  HomeworldSelection
} from '@/core/protocol'
import { ARRIVAL_FACTION_IDS, ARRIVAL_PLANET_TYPES, HOMEWORLD_LIMITS } from '@/core/protocol'
import type { Locale } from '@/locales'
import { createFactoryAccount, normalizeFactoryAccount } from '@/logic/factory/account'
import type { GlobalMarketState } from '@/logic/factory/globalMarket'
import type { CustomTemplate } from '@/logic/worldgen'
import { configHash } from '@/logic/worldgen'
import type { DebrisField, Planet, Player, PlayerSpawn } from '@/types/game'
import { type InviteRecord, normalizeInviteRecords } from './invites/service'
import {
  createRegionRegistry,
  normalizeRegionBinding,
  normalizeRegionRegistry,
  type RegionBinding,
  type RegionRegistry
} from './regions/types'
import { type CoordinateKeyRing, CoordinateRegistry, type RegistrySnapshot } from './registry'

/** 存档格式版本（v8：删除星门/商队/航道旧模型） */
export const STATE_VERSION = 8

/** 账号当前登录会话；服务端只保存令牌哈希，不保存设备标识 */
export interface AccountSession {
  /** SHA-256(令牌) 十六进制 */
  hash: string
  issuedAt: number
  lastUsedAt: number
  expiresAt: number
}

/**
 * 账号。
 *
 * 身份只由邮箱、密码和会话令牌构成；不再保存设备 ID、设备密钥或设备列表。
 */
export interface Account {
  id: string
  name: string
  /** 统一账号邮箱；账号唯一登录标识 */
  email?: string
  /** 邮箱通过验证码确认归属的时间；缺失表示未验证 */
  emailVerifiedAt?: number
  /** 当前会话；同一账号新登录会替换它 */
  session?: AccountSession
  /** 被替换会话的哈希，仅用于返回明确的 session_replaced，不恢复该会话 */
  previousSessionHash?: string
  locale: Locale
  createdAt: number
  lastSeenAt: number
  /** 密码哈希（scrypt） */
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
  /** 注册时绑定的发行区；账号创建后不可更改 */
  regionBinding?: RegionBinding
  /** 账号级自制模板；跨宇宙共用，不随玩家存档删除 */
  templates?: CustomTemplate[]
}

/** 服务端完整世界 */
export interface ServerState {
  version: number
  /** 当前世界文件所属宇宙；账号 `spawns` 以它为键。 */
  universeId: string
  createdAt: number
  addressPrefix?: string
  gameSpeed: number
  locale: Locale
  accounts: Record<string, Account>
  players: Record<string, Player>
  /** 星球（key = galaxy:system:position），NPC 已下线后主要承载玩家前哨/星图记录 */
  planets: Record<string, Planet>
  debrisFields: Record<string, DebrisField>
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
  /** 真实恒星系 → 旧快照显示槽位的稳定映射。 */
  viewSystems?: Record<string, { galaxy: number; system: number }>
  /** 邀请码记录；只保存短引用与锚定恒星系，不保存明文坐标。 */
  invites?: InviteRecord[]
}

export interface CreateStateOptions {
  /** 世界文件所属宇宙；缺省为 default。 */
  universeId?: string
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
    universeId: options.universeId ?? 'default',
    createdAt: Date.now(),
    addressPrefix: randomBytes(6).toString('hex'),
    gameSpeed: options.gameSpeed ?? 1,
    locale,
    accounts: {},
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

/** 只接受当前坐标模型。 */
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
    const name = typeof source.name === 'string' ? Array.from(source.name.trim()).slice(0, 48).join('') : ''
    return {
      universeId: source.universeId,
      coordinate: source.coordinate as PlayerSpawn['coordinate'],
      templateId: source.templateId,
      templateVersion: source.templateVersion as number,
      claimId: source.claimId,
      claimedAt: source.claimedAt,
      ...(name ? { name } : {}),
      ...(typeof source.biome === 'string' ? { biome: source.biome } : {}),
      ...(typeof source.size === 'string' ? { size: source.size } : {}),
      ...(typeof source.hazard === 'string' ? { hazard: source.hazard } : {}),
      ...(Number.isInteger(source.satelliteCount) && (source.satelliteCount as number) >= 0
        ? { satelliteCount: source.satelliteCount as number }
        : {})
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

const normalizeTemplates = (raw: unknown, ownerAccountId: string): CustomTemplate[] => {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const templates: CustomTemplate[] = []
  for (const value of raw) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue
    const template = value as Partial<CustomTemplate>
    let hashMatches = false
    if (template.config && typeof template.config === 'object' && typeof template.configHash === 'string') {
      try {
        hashMatches = configHash(template.config) === template.configHash
      } catch {
        hashMatches = false
      }
    }
    if (
      typeof template.id !== 'string' ||
      !template.id.startsWith('custom_') ||
      seen.has(template.id) ||
      template.ownerAccountId !== ownerAccountId ||
      typeof template.name !== 'string' ||
      template.name.length === 0 ||
      template.name.length > 32 ||
      typeof template.baseTemplateId !== 'string' ||
      typeof template.configHash !== 'string' ||
      !hashMatches ||
      typeof template.version !== 'number' ||
      !Number.isSafeInteger(template.version) ||
      template.version < 1 ||
      typeof template.homeworldAllowed !== 'boolean' ||
      !template.config ||
      typeof template.config !== 'object' ||
      (template.visibility !== 'private' && template.visibility !== 'share_code') ||
      typeof template.createdAt !== 'number'
    ) {
      continue
    }
    seen.add(template.id)
    templates.push(template as CustomTemplate)
  }
  return templates.slice(0, 64)
}

const normalizeViewSystems = (raw: unknown): Record<string, { galaxy: number; system: number }> => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const result: Record<string, { galaxy: number; system: number }> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue
    const item = value as { galaxy?: unknown; system?: unknown }
    if (
      !Number.isInteger(item.galaxy) ||
      !Number.isInteger(item.system) ||
      !inRange(item.galaxy as number, HOMEWORLD_LIMITS.galaxy) ||
      !inRange(item.system as number, HOMEWORLD_LIMITS.system)
    ) {
      continue
    }
    result[key] = { galaxy: item.galaxy as number, system: item.system as number }
  }
  return result
}

/**
 * 账号归一化（幂等）。
 *
 * 业务层只认邮箱、密码与当前会话。
 */
export const normalizeAccount = (account: Account): Account => {
  const rawSession = account.session as unknown
  if (rawSession && typeof rawSession === 'object') {
    const session = rawSession as Partial<AccountSession>
    if (
      typeof session.hash !== 'string' ||
      !session.hash ||
      typeof session.issuedAt !== 'number' ||
      typeof session.lastUsedAt !== 'number' ||
      typeof session.expiresAt !== 'number'
    ) {
      delete account.session
    } else {
      account.session = {
        hash: session.hash,
        issuedAt: session.issuedAt,
        lastUsedAt: session.lastUsedAt,
        expiresAt: session.expiresAt
      }
    }
  } else {
    delete account.session
  }
  if (typeof account.previousSessionHash !== 'string' || !account.previousSessionHash) {
    delete account.previousSessionHash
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
  const regionBinding = normalizeRegionBinding(account.regionBinding)
  if (regionBinding) account.regionBinding = regionBinding
  else delete account.regionBinding
  if (account.status !== 'disabled') account.status = 'active'
  if (account.role !== 'admin') account.role = 'player'
  const templates = normalizeTemplates(account.templates, account.id)
  if (templates.length > 0) account.templates = templates
  else delete account.templates
  return account
}

/**
 * 世界整体重建：v7 以前的存档不迁移，只在启动入口备份。
 * 保留函数是为了让调用方明确失败，而不是半载入旧结构。
 */
export const migrateState = (state: ServerState): void => {
  if (state.version !== STATE_VERSION) {
    throw new Error(`存档版本 ${state.version} 不适用当前坐标体系，请先备份并重建世界`)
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
    if (typeof parsed.version !== 'number' || !Number.isInteger(parsed.version) || parsed.version !== STATE_VERSION) {
      console.warn(`[state] 存档版本不适用当前坐标体系：${parsed.version} != ${STATE_VERSION}`)
      return null
    }
    parsed.content ??= contentMetaOf(context?.content)
    if (typeof parsed.universeId !== 'string' || !parsed.universeId) parsed.universeId = 'default'
    parsed.viewSystems = normalizeViewSystems(parsed.viewSystems)
    parsed.invites = normalizeInviteRecords(parsed.invites)
    parsed.accounts ??= {}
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
      // 存储边界：旧存档没有母星 ID 时，以首个行星补齐一次；业务层不再回退 planets[0]。
      if (!player.homeworldPlanetId && player.planets?.[0]) {
        player.homeworldPlanetId = player.planets[0].id
      }
      if (!player.currentSystem && player.spawn) {
        try {
          const home = deserializeSiteCoordinate(player.spawn.coordinate)
          player.currentSystem = {
            universeId: home.universeId,
            region: home.region,
            system: home.system.toString()
          }
        } catch {
          // spawn 损坏时不猜测位置，交给到达流程重建。
        }
      }
      if (player.warpMission && !Array.isArray(player.warpMission.legs)) {
        delete player.warpMission
      }
      // 存储边界：到访记录只保留坐标地址键，旧 cycle:region:index 键无法映射到新星表。
      const discoveries = Object.fromEntries(
        Object.entries(player.discoveredSystems ?? {}).filter(([key]) => key.split(':').length === 4)
      )
      if (player.spawn) {
        try {
          const homeKey = discoveredSystemKey(deserializeSiteCoordinate(player.spawn.coordinate))
          discoveries[homeKey] ??= { at: Date.now(), scans: 1 }
        } catch {
          // 损坏的 spawn 由到达流程重新处理，这里不因到访记录阻断整份存档。
        }
      }
      player.discoveredSystems = discoveries
      if (!player.factory) player.factory = createFactoryAccount()
      else {
        sanitizeFactoryAccount(player.factory, resolveContent(context?.content))
        normalizeFactoryAccount(player.factory)
        if (player.factory.factory) resolvePlugins(context?.plugins)?.restoreState(player.factory.factory)
      }
    }
    migrateState(parsed)
    for (const account of Object.values(parsed.accounts)) {
      normalizeAccount(account)
    }
    return parsed
  } catch (error) {
    console.error('[state] 存档解析失败', error)
    return null
  }
}
