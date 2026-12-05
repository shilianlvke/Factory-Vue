/**
 * 服务端世界状态：定义、创建、序列化
 */
import type { DebrisField, Planet, Player } from '@/types/game'
import type { Locale } from '@/locales'
import type { ContentHandshake } from '@/core/protocol'
import { contentMetaOf, getActiveContent } from '@/content/active'
import { sanitizeFactoryAccount } from '@/content/saveCompat'
import { createFactoryAccount, normalizeFactoryAccount } from '@/logic/factory/account'
import type { GlobalMarketState } from '@/logic/factory/globalMarket'
import { getActivePlugins } from '@/plugins/active'

/** 存档格式版本（v2：记录内容包哈希，可迁移 v1） */
export const STATE_VERSION = 2

/** 账号（令牌用于断线重连，密码用于换设备登录） */
export interface Account {
  id: string
  name: string
  token: string
  locale: Locale
  createdAt: number
  lastSeenAt: number
  /** 密码哈希（scrypt）；老账号可能没有，只能靠令牌重连 */
  passwordHash?: string
  passwordSalt?: string
}

/** 服务端完整世界 */
export interface ServerState {
  version: number
  createdAt: number
  gameSpeed: number
  locale: Locale
  accounts: Record<string, Account>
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
    players: {},
    planets: {},
    debrisFields: {},
    content: options.content ?? contentMetaOf(getActiveContent()),
    lastTickAt: Date.now()
  }
}

/** 序列化（落盘用） */
export const serializeState = (state: ServerState): string => {
  const plugins = getActivePlugins()
  if (plugins) {
    for (const player of Object.values(state.players)) {
      if (player.factory?.factory) plugins.captureState(player.factory.factory)
    }
  }
  return JSON.stringify(state)
}

/** 反序列化（带版本校验，失败返回 null） */
export const parseState = (raw: string): ServerState | null => {
  try {
    const parsed = JSON.parse(raw) as ServerState
    if (!parsed || typeof parsed !== 'object') return null
    if (parsed.version !== 1 && parsed.version !== STATE_VERSION) {
      console.warn(`[state] 存档版本不匹配：${parsed.version} != ${STATE_VERSION}`)
      return null
    }
    if (parsed.version === 1) {
      console.log('[state] 迁移 v1 存档：补写内容包元数据')
      parsed.version = STATE_VERSION
    }
    parsed.content ??= contentMetaOf(getActiveContent())
    parsed.accounts ??= {}
    parsed.players ??= {}
    parsed.planets ??= {}
    parsed.debrisFields ??= {}
    for (const player of Object.values(parsed.players)) {
      if (!player.factory) player.factory = createFactoryAccount()
      else {
        sanitizeFactoryAccount(player.factory, getActiveContent())
        normalizeFactoryAccount(player.factory)
        if (player.factory.factory) getActivePlugins()?.restoreState(player.factory.factory)
      }
    }
    return parsed
  } catch (error) {
    console.error('[state] 存档解析失败', error)
    return null
  }
}
