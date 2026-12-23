/**
 * 联机协议（客户端 ↔ 服务端）
 *
 * 设计原则：
 * - 命令上行、状态下行；客户端只负责渲染与输入；
 * - 首次 `welcome` 下发全量快照，之后每秒下发增量 `patch`；
 * - 「可见性」由服务端决定：自己的星球全量，其他玩家的星球只给公开字段。
 *
 * 注意：本文件是纯函数/纯类型，客户端与服务端共用，不依赖 Node 或 DOM。
 */

import { deserializeSiteCoordinate, discoveredSystemKey, type SerializedSiteCoordinate } from '@/core/coordinates'
import type { Locale } from '@/locales'
import type { FactoryScore } from '@/logic/progression/contracts'
import type { GenerationConfig } from '@/logic/worldgen'
import type { DebrisField, Planet, Player, PlayerSpawn } from '@/types/game'
import type { GameCommand } from './commands'
import { applyFactoryDelta, diffFactory, type FactoryDelta } from './factoryDelta'
import type { EngineEvent, World } from './types'
import { allPlayers, inCurrentCycle, positionKey } from './world'

/** 内容哈希算法；旧版本只有 64 位非密码学哈希，没有该字段 */
export type HashAlgorithm = 'sha256'

/** 内容包元数据：联机握手与存档外层共用 */
export interface ContentHandshake {
  /** 哈希算法版本；缺省视为旧版 16 位哈希 */
  hashAlgorithm?: HashAlgorithm
  hash: string
  packs: Array<{ id: string; version: string }>
}

/** 插件清单：联机握手时比对模拟插件；UI-only 插件不阻塞进入 */
export interface PluginHandshake {
  simHash: string
  uiHash?: string
  plugins: Array<{ id: string; version: string; codeHash: string; side: string }>
}

/**
 * 协议版本：客户端与服务端不一致时拒绝连接。
 * v8：内容/插件哈希升级为 SHA-256，握手携带 hashAlgorithm（v7 客户端必须升级）。
 */
export const PROTOCOL_VERSION = 10

/**
 * 可见性模式
 * - `full`：与单机一致，下发其它星球的完整数据（便于客户端改造过渡期使用）
 * - `public`：只下发公开字段（推荐，防止 F12 透视）
 */
export type VisibilityMode = 'full' | 'public'

/** 抵达协议阵营 ID（与入口原型保持一致） */
export type ArrivalFactionId = 'industry' | 'frontier' | 'council'

/**
 * 母星地貌 ID —— 与业务星图的 `Biome` 完全一致。
 *
 * 登录页不再让玩家自选一套演示星球类型，而是选定轨道后由星图种子推导，
 * 因此这里直接复用真实地貌枚举。
 */
export const HOMEWORLD_BIOMES = [
  'lush',
  'rocky',
  'ocean',
  'desert',
  'frozen',
  'toxic',
  'lava',
  'gas',
  'barren'
] as const
export type ArrivalPlanetType = (typeof HOMEWORLD_BIOMES)[number]

/**
 * 新指挥官的母星选择。
 *
 * 坐标使用游戏世界的真实区间：galaxy 1..192、system 1..64、orbit 1..10。
 * 入口页选择的是第 1 周目的 1..16 星区，保存后由服务端/单机按精确坐标落位。
 */
export interface HomeworldSelection {
  galaxy: number
  system: number
  orbit: number
  /** 该轨道的真实地貌，由星图种子推导 */
  planetType: ArrivalPlanetType
  /** 入口展示用名称，例如“乐土·Xeloth III”；不参与身份判定 */
  label?: string
}

/** 候选行星摘要；不包含卫星详情、归属或基地。 */
export interface CandidatePlanetView {
  index: number
  biome: string
  size: string
  hazard: string
  habitability: number
  resourceBias: string
  richness: number
  satelliteCount: number
  homeworldEligible: boolean
}

/** 候选恒星系摘要；编号只对当前账号的当前批次有效。 */
export interface CandidateSystemView {
  candidateId: string
  galaxy: string
  system: string
  templateId: string
  templateVersion: number
  kind: 'virtual' | 'registered'
  configHash: string
  distanceLy?: number
  starClass: string
  starCount: number
  planetCount: number
  planets: CandidatePlanetView[]
}

export interface CandidateBatchView {
  batchId: string
  nonce: number
  templateId: string
  templateVersion: number
  configHash: string
  expiresAt: number
  refreshAvailableAt: number
  source: 'standard' | 'invite'
  candidates: CandidateSystemView[]
}

/** 局部星图恒星系节点；从玩家当前恒星系向外扩散 5 跳。 */
export interface StarmapLocalSystemView {
  system: string
  position: { x: number; y: number; z: number }
  distanceLy: number
  /** 距锚点恒星系的跳数；锚点为 0。 */
  depth: number
  starClass: string
  starCount: number
  planetCount: number
  satelliteCount: number
  scanned: boolean
  visited: boolean
  registered: boolean
}

/** 实线网络连线；from 为靠近锚点的一侧。 */
export interface StarmapLocalLinkView {
  from: string
  to: string
}

/** 第 5 跳之后的星海方向；只给方向，不给可选中节点。 */
export interface StarmapLocalFrontierView {
  from: string
  direction: { x: number; y: number; z: number }
  lengthLy: number
}

/** 星图恒星系骨架；未扫描时没有 `planets`。 */
export interface StarmapSystemSummaryView {
  galaxy: string
  system: string
  starClass: string
  starCount: number
  planetCount: number
  satelliteCount: number
  scanned: boolean
}

export interface StarmapSystemDetailView extends StarmapSystemSummaryView {
  planets?: CandidatePlanetView[]
  /** 同系邻居投影；只给渲染位置，不给坐标或归属。 */
  neighbors?: Array<{ position: number; name: string; visualId: string; occupied: true }>
}

export interface StarmapLocalView {
  region: number
  anchor: {
    system: string
    position: { x: number; y: number; z: number }
  }
  maxHops: number
  /** 网络实际外接半径，仅用于投影缩放，不是可见性边界。 */
  extentLy: number
  warpRangeLy: number
  systems: StarmapLocalSystemView[]
  links: StarmapLocalLinkView[]
  frontier: StarmapLocalFrontierView[]
}

export interface HomeworldCandidatesRequestMessage {
  t: 'homeworld.candidates'
  requestId: number
  universeId: string
  templateId: string
  templateVersion?: number
  config?: GenerationConfig
  refresh?: boolean
  /** 只重生成该虚拟候选；其他候选不变。 */
  candidateId?: string
}

export interface HomeworldClaimRequestMessage {
  t: 'homeworld.claim'
  requestId: number
  /** 稳定的落位幂等键；重试必须复用，缺省退回消息 requestId。 */
  claimId?: string
  universeId: string
  candidateId: string
  planetIndex: number
  name?: string
}

export interface StarmapLocalRequestMessage {
  t: 'starmap.local'
  requestId: number
  universeId: string
  region: number
}

export interface StarmapSystemRequestMessage {
  t: 'starmap.system'
  requestId: number
  universeId: string
  region: number
  galaxy: string
  system: string
}

export interface StarmapLocalResultMessage {
  t: 'starmap.local'
  requestId: number
  ok: boolean
  universeId?: string
  view?: StarmapLocalView
  error?: string
  retryAfterMs?: number
}

export interface StarmapSystemResultMessage {
  t: 'starmap.system'
  requestId: number
  ok: boolean
  universeId?: string
  region?: number
  galaxy?: string
  system?: string
  detail?: StarmapSystemDetailView
  error?: string
  retryAfterMs?: number
}

/** 计划中的单段跃迁；只描述恒星系地址与成本，不含行星归属。 */
export interface WarpPlanLegView {
  from: string
  to: string
  region: number
  distanceLy: number
  timeSeconds: number
  fuel: number
}

export interface WarpPlanView {
  feasible: boolean
  reason?: string
  legs: WarpPlanLegView[]
  totalDistanceLy: number
  totalTimeSeconds: number
  totalFuel: number
  fuelAvailable: number
  fuelSufficient: boolean
}

export interface WarpMissionLegView extends WarpPlanLegView {
  arriveAt: number
}

export interface WarpMissionView {
  id: string
  status: 'running' | 'arrived' | 'aborted'
  origin: string
  destination: string
  legIndex: number
  legs: WarpMissionLegView[]
  startedAt: number
  arriveAt: number
  fuelReserved: number
  fuelConsumed: number
  abortReason?: string
}

export interface WarpPlanRequestMessage {
  t: 'warp.plan'
  requestId: number
  universeId: string
  region: number
  system: string
}

export interface WarpExecuteRequestMessage {
  t: 'warp.execute'
  requestId: number
  universeId: string
  region: number
  system: string
}

export interface WarpPlanResultMessage {
  t: 'warp.plan'
  requestId: number
  ok: boolean
  plan?: WarpPlanView
  error?: string
  retryAfterMs?: number
}

export interface WarpExecuteResultMessage {
  t: 'warp.execute'
  requestId: number
  ok: boolean
  plan?: WarpPlanView
  mission?: WarpMissionView
  error?: string
  retryAfterMs?: number
}

/** 探索候选：只给恒星骨架、距离与星色，不给行星档案。 */
export interface ExploreCandidateView {
  candidateId: string
  catalogKey: string
  system: string
  position: { x: number; y: number; z: number }
  distanceLy: number
  starClass: string
  planetCount: number
}

export interface ExploreCandidatesRequestMessage {
  t: 'explore.candidates'
  requestId: number
  universeId: string
  nonce: number
  refresh?: boolean
}

export interface ExploreCandidatesResultMessage {
  t: 'explore.candidates'
  requestId: number
  ok: boolean
  universeId?: string
  candidates?: ExploreCandidateView[]
  expiresAt?: number
  refreshAvailableAt?: number
  error?: string
  retryAfterMs?: number
}

export interface ExploreClaimRequestMessage {
  t: 'explore.claim'
  requestId: number
  universeId: string
  candidateId: string
}

export interface ExploreClaimResultMessage {
  t: 'explore.claim'
  requestId: number
  ok: boolean
  universeId?: string
  catalogKey?: string
  system?: string
  starClass?: string
  error?: string
  retryAfterMs?: number
}

/** 模板列表摘要；权重、范围和阈值不下发，预览时由服务端生成。 */
export interface TemplateSummaryView {
  id: string
  version: number
  name: string
  family: string
  description: string
  homeworldAllowed: boolean
  planetMin: number
  planetMax: number
  satelliteMax: number
  custom: boolean
  baseTemplateId?: string
  /** 自制模板当前有效的分享码；内置模板没有。 */
  shareCode?: string
  shareExpiresAt?: number
}

export interface TemplatePlanetPreviewView {
  index: number
  biome: string
  size: string
  hazard: string
  habitability: number
  resourceBias: string
  satelliteCount: number
  homeworldEligible: boolean
}

export interface TemplatePreviewView {
  templateId: string
  templateVersion: number
  configHash: string
  starClass: string
  starCount: number
  planetCount: number
  planets: TemplatePlanetPreviewView[]
  summary: {
    habitability: number
    resourceDiversity: number
    danger: number
    satelliteCount: number
  }
}

export interface TemplateListRequestMessage {
  t: 'template.list'
  requestId: number
  /** homeworld 只列可母星内置模板；library 列全部内置模板。 */
  scope?: 'homeworld' | 'library'
}

export interface TemplatePreviewRequestMessage {
  t: 'template.preview'
  requestId: number
  templateId: string
  templateVersion?: number
  config?: GenerationConfig
}

/** 保存自制模板：只收参数快照，不收脚本。 */
export interface TemplateCustomSaveRequestMessage {
  t: 'template.custom.save'
  requestId: number
  name: string
  baseTemplateId: string
  config?: Partial<GenerationConfig>
}

export interface TemplateCustomDeleteRequestMessage {
  t: 'template.custom.delete'
  requestId: number
  templateId: string
}

export interface TemplateShareCreateRequestMessage {
  t: 'template.share.create'
  requestId: number
  templateId: string
}

export interface TemplateShareRevokeRequestMessage {
  t: 'template.share.revoke'
  requestId: number
  templateId: string
}

export interface TemplateShareImportRequestMessage {
  t: 'template.share.import'
  requestId: number
  code: string
  name?: string
}

export const ARRIVAL_FACTION_IDS: readonly ArrivalFactionId[] = ['industry', 'frontier', 'council']
export const ARRIVAL_PLANET_TYPES: readonly ArrivalPlanetType[] = [...HOMEWORLD_BIOMES]
/** 与 GALAXY_CONFIG 保持一致；协议层只做边界校验，不反向依赖服务端配置。 */
export const HOMEWORLD_LIMITS = {
  galaxy: [1, 192],
  system: [1, 64],
  orbit: [1, 10]
} as const

/** 联机账号资料（服务端权威，随账号保存） */
export interface AccountProfile {
  bio: string
  /** data:image/... 头像；空字符串表示未设置 */
  avatarUrl: string
  /** 指挥官展示名；空字符串表示回退到账号昵称 */
  displayName?: string
  /** 抵达协议选择的阵营 */
  faction?: ArrivalFactionId
  /** 新指挥官母星；旧账号为空 */
  homeworld?: HomeworldSelection
  /** 按宇宙保存的首次落户记录；每个宇宙最多一条 */
  spawns?: Record<string, PlayerSpawn>
}

/** 注册时绑定的发行区摘要（只读，不含 IP 哈希） */
export interface AccountRegionSummary {
  /** 16 位发行区，例如 `240e` */
  code: string
  /** 显示名，例如 `中国` */
  name: string
  /** GeoIP 返回的国家/地区代码 */
  country?: string
  confidence: 'high' | 'medium' | 'low'
  boundAt: number
  /** `2e00` 回退账号，等待运营复核 */
  needsReview: boolean
  /** 待复核纠偏是否已经用过（每账号仅一次，且只在落户前可用） */
  reviewUsed?: boolean
}

/** 账号管理界面可见的账号信息（不含密码哈希 / 令牌） */
export interface AccountSummary {
  id: string
  name: string
  /** 统一账号邮箱；旧账号或未绑定邮箱时为空 */
  email?: string
  /** 邮箱是否已通过验证码确认归属（v10 起） */
  emailVerified: boolean
  role: 'player' | 'admin'
  status: 'active' | 'disabled'
  createdAt: number
  lastSeenAt: number
  /** 是否已设置密码；旧令牌账号可能为 false */
  hasPassword: boolean
  /** 旧账号短密码：允许登录，但客户端应提示改密 */
  passwordWeak?: boolean
  profile: AccountProfile
  /** 发行区绑定；旧账号或未绑定账号为空 */
  region?: AccountRegionSummary
}

/** 公开服务器信息（登录页通过 HTTP 获取，不鉴权） */
export interface ServerInfo {
  protocolVersion: number
  motd: string
  registrationMode: 'open' | 'closed'
  maxAccounts: number
  /** 新账号注册是否强制验证邮箱（v10 起） */
  emailVerification?: {
    required: boolean
    /** 官方发件邮箱是否可用；不可用时客户端应给出明确提示 */
    available: boolean
    codeTtlSec: number
    cooldownSec: number
  }
  content?: ContentHandshake
  online: number
  players: number
}

/** 公开玩家档案（排行榜、银河页展示用） */
export interface PlayerPublicProfile {
  id: string
  name: string
  points: number
  planetCount: number
  /** 当前是否在线（服务端实时判断） */
  online: boolean
  /** 最近一次离线/上线时间 */
  lastSeenAt?: number
  /** 账号资料（可选，旧服务端不返回） */
  bio?: string
  avatarUrl?: string
  /** 工厂排行榜指标 */
  factory?: FactoryScore
}

/* -------------------------------------------------------------------------- */
/*                                    客户端                                   */
/* -------------------------------------------------------------------------- */

/** 握手（首次连接） */
export interface HelloMessage {
  t: 'hello'
  protocolVersion: number
  name: string
  /** 统一账号邮箱：注册时绑定，或在旧账号首次登录时补绑 */
  email?: string
  /** 注册票据：邮箱验证码通过后由 HTTP 接口下发；强制邮箱注册时必填 */
  emailTicket?: string
  /** 密码：新账号注册时设置；老账号换设备登录时校验 */
  password?: string
  /** 新账号注册时一并写入的指挥官资料；旧账号忽略 */
  profile?: Partial<AccountProfile>
  /** 重连令牌：服务端在 welcome 中下发 */
  token?: string
  locale?: Locale
  /** 当前客户端活动内容包的稳定哈希 */
  contentHash?: string
  /** 内容哈希算法；v8 起为 sha256 */
  hashAlgorithm?: HashAlgorithm
  /** 当前客户端已装配的内容包清单（用于不一致时给出可读提示） */
  contentPacks?: Array<{ id: string; version: string }>
  /** 内容 + 模拟插件的联合哈希 */
  simHash?: string
  /** 仅 UI 插件的独立哈希，不参与服务端拒绝 */
  uiHash?: string
  /** 客户端模拟插件清单 */
  plugins?: Array<{ id: string; version: string; codeHash: string; side: string }>
}

/** 派发命令 */
export interface CommandMessage {
  t: 'cmd'
  marketId?: string
  seq: number
  command: GameCommand
}

/** 心跳 */
export interface PingMessage {
  t: 'ping'
  time: number
}

/**
 * 暂停接收增量补丁（主菜单/登录页）。
 *
 * 连接和世界都保留，只是服务端停止为该连接构建补丁；
 * 恢复时下发一份全量快照，避免菜单期间堆积大量增量。
 */
export interface PauseMessage {
  t: 'pause'
}

/** 恢复接收补丁，服务端会先回一份 `snapshot` */
export interface ResumeMessage {
  t: 'resume'
}

/**
 * 告诉服务端当前打开的建筑。
 * 服务端只为这一座建筑下发槽位 progress，其余槽位只同步状态/库存，
 * 避免 900 实体时每秒 2000+ 个 progress op。
 */
export interface FocusMessage {
  t: 'focus'
  buildingId?: string
}

/**
 * 账号管理请求（登录后可用）。
 * 所有会改变账号状态的请求都必须带密码，避免令牌被盗后直接改密。
 */
export interface AccountRequestMessage {
  t: 'account'
  /** 请求序号；服务端原样回传，便于并发请求匹配 */
  requestId?: string
  action: 'get' | 'profile' | 'password' | 'delete' | 'logout' | 'email_code' | 'email'
  /** profile：新昵称 */
  nickname?: string
  /** email_code / email：目标邮箱（换绑为新地址，补验为当前地址）；profile 不再接受该字段 */
  email?: string
  /** email：新邮箱收到的 6 位验证码 */
  code?: string
  /** profile：简介 */
  bio?: string
  /** profile：头像 data URL */
  avatarUrl?: string
  /** profile：指挥官展示名 */
  displayName?: string
  /** profile：抵达协议阵营 */
  faction?: ArrivalFactionId
  /** profile：母星选择 */
  homeworld?: HomeworldSelection
  /** password：当前密码 */
  current?: string
  /** password：新密码 */
  next?: string
  /** password / delete / logout：当前密码 */
  password?: string
}

export interface InviteCreateRequestMessage {
  t: 'invite.create'
  requestId: number
  universeId: string
  ttlDays?: 7 | 30
  maxUses?: 1 | 3 | 5
  note?: string
}

export interface InviteListRequestMessage {
  t: 'invite.list'
  requestId: number
  universeId: string
}

export interface InviteRevokeRequestMessage {
  t: 'invite.revoke'
  requestId: number
  code: string
}

export interface InviteResolveRequestMessage {
  t: 'invite.resolve'
  requestId: number
  code: string
  refresh?: boolean
  /** 仅重生成该虚拟补位候选。 */
  candidateId?: string
  config?: GenerationConfig
}

export interface InviteClaimRequestMessage {
  t: 'invite.claim'
  requestId: number
  /** 稳定落位幂等键；重试复用。 */
  claimId?: string
  universeId: string
  code: string
  candidateId: string
  planetIndex: number
  name?: string
}

export type ClientMessage =
  | HelloMessage
  | CommandMessage
  | { t: 'market.status'; marketId: string; seq: number }
  | PingMessage
  | PauseMessage
  | ResumeMessage
  | FocusMessage
  | AccountRequestMessage
  | HomeworldCandidatesRequestMessage
  | HomeworldClaimRequestMessage
  | InviteCreateRequestMessage
  | InviteListRequestMessage
  | InviteRevokeRequestMessage
  | InviteResolveRequestMessage
  | InviteClaimRequestMessage
  | StarmapLocalRequestMessage
  | StarmapSystemRequestMessage
  | WarpPlanRequestMessage
  | WarpExecuteRequestMessage
  | ExploreCandidatesRequestMessage
  | ExploreClaimRequestMessage
  | TemplateListRequestMessage
  | TemplatePreviewRequestMessage
  | TemplateCustomSaveRequestMessage
  | TemplateCustomDeleteRequestMessage
  | TemplateShareCreateRequestMessage
  | TemplateShareRevokeRequestMessage
  | TemplateShareImportRequestMessage
  | { t: 'site.self'; requestId: number }
  | { t: 'visit.grant'; requestId: number }
  | { t: 'visit.resolve'; requestId: number; token: string }
  | { t: 'visit.revoke'; requestId: number; token: string }

/* -------------------------------------------------------------------------- */
/*                                    服务端                                   */
/* -------------------------------------------------------------------------- */

/** 全量快照 */
export interface WorldSnapshot {
  tick: number
  serverTime: number
  /** 自己的完整玩家数据 */
  self: Player
  /**
   * 其它可见星球（其他玩家），key 为 `galaxy:system:position`；
   * 月球使用 `galaxy:system:position:moon`，避免与同坐标行星冲突。
   */
  planets: Record<string, Planet>
  debrisFields: Record<string, DebrisField>
  players: PlayerPublicProfile[]
}

/** 增量补丁 */
export interface ServerPatch {
  t: 'patch'
  tick: number
  serverTime: number
  /** 自己发生变化的顶层字段（浅合并；factory 单独用路径增量） */
  self?: Partial<Player>
  /** 工厂账户路径级增量 */
  factory?: FactoryDelta
  /** 报告类数组（变化时整体替换，客户端按 id 去重） */
  reports?: Record<string, unknown>
  /** 新增/变化的可见星球 */
  planets?: Record<string, Planet>
  /** 被移除的星球 key */
  removedPlanets?: string[]
  debrisFields?: Record<string, DebrisField>
  players?: PlayerPublicProfile[]
  events?: EngineEvent[]
}

/** 握手成功 */
export interface WelcomeMessage {
  t: 'welcome'
  protocolVersion: number
  playerId: string
  token: string
  tick: number
  serverTime: number
  /** 到达会话（unspawned）没有玩家快照；落位成功后重连才会带快照 */
  snapshot?: WorldSnapshot
  /** 账号已登录但本宇宙还没落位：只允许选模板、看候选、报价落位 */
  pending?: boolean
  /** 本服务端的宇宙标识：候选、落位、星图都以它为准 */
  universeId?: string
  /** 账号信息（v7 起） */
  account?: AccountSummary
  /** 服务端公告 */
  motd?: string
  /** 服务端当前内容包清单；客户端应在进入世界前核对 */
  content?: ContentHandshake
  /** 服务端当前模拟插件清单 */
  plugins?: PluginHandshake
  /** 服务端已发布的进度 Catalog；单机模式缺省时客户端使用内置 Catalog */
  progression?: import('@/logic/progression/contracts').ProgressionCatalogSnapshot
}

/** 进度 Catalog 热更新（维护窗口发布后广播） */
export interface ProgressionCatalogMessage {
  t: 'progression.catalog'
  progression: import('@/logic/progression/contracts').ProgressionCatalogSnapshot
}

/** 账号管理结果 */
export interface AccountResultMessage {
  t: 'account'
  requestId?: string
  action: AccountRequestMessage['action']
  ok: boolean
  /** 失败码；成功时为空 */
  error?: string
  /** 成功提示（如「已解绑」） */
  message?: string
  /** 最新账号信息 */
  account?: AccountSummary
  /** email_code：验证码投递结果（用于倒计时与掩码提示） */
  emailDelivery?: { maskedEmail: string; cooldownSec: number; expiresInSec: number }
}

/** 从主菜单恢复时的全量快照（不重新认证、不换令牌） */
export interface SnapshotMessage {
  t: 'snapshot'
  tick: number
  serverTime: number
  snapshot: WorldSnapshot
}

/** 命令被接受 */
export interface AckMessage {
  t: 'ack'
  seq: number
  batchBuild?: { built: number; skipped: number }
  batchConfig?: { buildings: number; slots: number; skipped: number }
  batchAction?: { buildings: number; slots: number; skipped: number }
}

/** 命令被拒绝 */
export interface RejectMessage {
  t: 'reject'
  seq?: number
  reason?: string
}

/** 心跳响应 */
export interface PongMessage {
  t: 'pong'
  time: number
}

/** 通用错误 */
export interface ErrorMessage {
  t: 'error'
  message: string
}

/** 只返回当前账号自己的母星位置；不解析地址、不查询他人。 */
export interface SiteSelfResultMessage {
  t: 'site.self'
  requestId: number
  position: import('@/types/game').Position | null
  /** 新坐标模型的权威地址；旧存档玩家可能为空。 */
  coordinate?: SerializedSiteCoordinate
  error?: 'SITE_UNAVAILABLE' | 'RATE_LIMITED'
  retryAfterMs?: number
}

export interface HomeworldCandidatesResultMessage {
  t: 'homeworld.candidates'
  requestId: number
  ok: boolean
  batch?: CandidateBatchView
  error?: string
  retryAfterMs?: number
}

export interface HomeworldClaimResultMessage {
  t: 'homeworld.claim'
  requestId: number
  ok: boolean
  spawn?: PlayerSpawn
  error?: string
  retryAfterMs?: number
}

export interface InviteSummaryView {
  code: string
  universeId: string
  regionCode: string
  galaxy: string
  system: string
  createdAt: number
  expiresAt: number
  maxUses: number
  usedCount: number
  status: 'active' | 'expired' | 'revoked' | 'exhausted'
  note?: string
}

/** 邀请锚点：只到恒星系层级；行星只列未占、可落户对象。 */
export interface InviteAnchorView {
  regionCode: string
  galaxy: string
  system: string
  starClass: string
  starCount: number
  planetCount: number
}

export interface InviteCreateResultMessage {
  t: 'invite.create'
  requestId: number
  ok: boolean
  invite?: InviteSummaryView
  error?: string
  retryAfterMs?: number
}

export interface InviteListResultMessage {
  t: 'invite.list'
  requestId: number
  ok: boolean
  invites?: InviteSummaryView[]
  error?: string
}

export interface InviteRevokeResultMessage {
  t: 'invite.revoke'
  requestId: number
  ok: boolean
  error?: string
}

export interface InviteResolveResultMessage {
  t: 'invite.resolve'
  requestId: number
  ok: boolean
  scope?: 'invite' | 'system'
  reason?: 'INVITE_UNIVERSE_MISMATCH' | 'INVITE_REGION_MISMATCH'
  invite?: InviteSummaryView
  /** 同区同宇宙：3–5 个附近候选；跨区/跨宇宙没有该字段。 */
  batch?: CandidateBatchView
  anchor?: InviteAnchorView
  error?: string
  retryAfterMs?: number
}

export interface InviteClaimResultMessage {
  t: 'invite.claim'
  requestId: number
  ok: boolean
  spawn?: PlayerSpawn
  error?: string
  retryAfterMs?: number
}

export interface TemplateListResultMessage {
  t: 'template.list'
  requestId: number
  ok: boolean
  templates?: TemplateSummaryView[]
  error?: string
}

export interface TemplatePreviewResultMessage {
  t: 'template.preview'
  requestId: number
  ok: boolean
  preview?: TemplatePreviewView
  error?: string
  retryAfterMs?: number
}

export interface TemplateCustomSaveResultMessage {
  t: 'template.custom.save'
  requestId: number
  ok: boolean
  template?: TemplateSummaryView
  error?: string
  retryAfterMs?: number
}

export interface TemplateCustomDeleteResultMessage {
  t: 'template.custom.delete'
  requestId: number
  ok: boolean
  error?: string
}

export interface TemplateShareCreateResultMessage {
  t: 'template.share.create'
  requestId: number
  ok: boolean
  code?: string
  expiresAt?: number
  error?: string
  retryAfterMs?: number
}

export interface TemplateShareRevokeResultMessage {
  t: 'template.share.revoke'
  requestId: number
  ok: boolean
  error?: string
}

export interface TemplateShareImportResultMessage {
  t: 'template.share.import'
  requestId: number
  ok: boolean
  template?: TemplateSummaryView
  error?: string
  retryAfterMs?: number
}

export interface VisitGrantResultMessage {
  t: 'visit.grant'
  requestId: number
  ok: boolean
  token?: string
  expiresAt?: number
  error?: 'SITE_UNAVAILABLE' | 'RATE_LIMITED'
  retryAfterMs?: number
}

export interface VisitResolveResultMessage {
  t: 'visit.resolve'
  requestId: number
  position: import('@/types/game').Position | null
  /** 票据授权范围内的权威地址；旧存档或旧票据可能为空。 */
  coordinate?: SerializedSiteCoordinate
  error?: 'SITE_UNAVAILABLE' | 'RATE_LIMITED'
  retryAfterMs?: number
}

export interface VisitRevokeResultMessage {
  t: 'visit.revoke'
  requestId: number
  ok: boolean
}

export type ServerMessage =
  | WelcomeMessage
  | SnapshotMessage
  | ServerPatch
  | AckMessage
  | RejectMessage
  | PongMessage
  | AccountResultMessage
  | SiteSelfResultMessage
  | HomeworldCandidatesResultMessage
  | HomeworldClaimResultMessage
  | InviteCreateResultMessage
  | InviteListResultMessage
  | InviteRevokeResultMessage
  | InviteResolveResultMessage
  | InviteClaimResultMessage
  | StarmapLocalResultMessage
  | StarmapSystemResultMessage
  | WarpPlanResultMessage
  | WarpExecuteResultMessage
  | ExploreCandidatesResultMessage
  | ExploreClaimResultMessage
  | TemplateListResultMessage
  | TemplatePreviewResultMessage
  | TemplateCustomSaveResultMessage
  | TemplateCustomDeleteResultMessage
  | TemplateShareCreateResultMessage
  | TemplateShareRevokeResultMessage
  | TemplateShareImportResultMessage
  | VisitGrantResultMessage
  | VisitResolveResultMessage
  | VisitRevokeResultMessage
  | ProgressionCatalogMessage
  | ErrorMessage

/* -------------------------------------------------------------------------- */
/*                                  可见性处理                                 */
/* -------------------------------------------------------------------------- */

const hashPublicId = (value: string): string => {
  let hash = 0x811c9dc5
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(36)
}

/** 公共行星 id 只用于本次视图内引用，不编码账号、地址或坐标。 */
export const publicPlanetId = (planet: Planet): string => {
  const key = positionKey(planet.position)
  return `pub_${hashPublicId(key)}${hashPublicId(`${key}#${planet.name}`)}`
}

/**
 * 星球公开视图：只保留身份与坐标。
 * 资源、建筑、舰队等旧数据已不在工厂版 Player 上。
 */
export const toPublicPlanet = (planet: Planet): Planet => ({
  id: publicPlanetId(planet),
  name: planet.name,
  occupied: Boolean(planet.ownerId),
  ...(planet.visualId ? { visualId: planet.visualId } : {}),
  position: planet.position
})

/** 星球在地图中的 key */
export const planetMapKey = (planet: Planet): string => positionKey(planet.position)

/** 当前视角下可见的「非自己」星球 */
export const collectVisiblePlanets = (world: World, viewer: Player): Record<string, Planet> => {
  const result: Record<string, Planet> = {}
  const discovered = viewer.discoveredSystems ?? {}
  const isDiscovered = (planet: Planet): boolean => {
    if (!planet.coordinate) return false
    return Boolean(discovered[discoveredSystemKey(deserializeSiteCoordinate(planet.coordinate))])
  }
  // 他人行星只作为「同系邻居」出现；其他已发现恒星系只保留骨架，不下发个体行星。
  const ownSystems = new Set(viewer.planets.map(planet => `${planet.position.galaxy}:${planet.position.system}`))

  for (const player of allPlayers(world)) {
    if (player.id === viewer.id) continue
    for (const planet of player.planets) {
      if (!ownSystems.has(`${planet.position.galaxy}:${planet.position.system}`)) continue
      if (!isDiscovered(planet)) continue
      result[planetMapKey(planet)] = planet
    }
  }

  for (const planet of Object.values(world.planets)) {
    if (!inCurrentCycle(world, planet) || !isDiscovered(planet)) continue
    result[planetMapKey(planet)] = planet
  }

  return result
}

/** 公开玩家档案列表；onlineIds 由服务端会话列表提供 */
/** 公开玩家档案的头像上限：超过则省略，避免多人大头像把补丁撑过 WebSocket 上限 */
export const PUBLIC_AVATAR_MAX_CHARS = 16_000

export const collectPlayerProfiles = (
  world: World,
  onlineIds?: readonly string[],
  factoryScores?: Record<string, FactoryScore>
): PlayerPublicProfile[] => {
  const onlineSet = new Set(onlineIds ?? [])
  return allPlayers(world).map(player => {
    const avatar = player.profile?.avatarUrl
    return {
      id: player.id,
      name: player.name,
      points: player.points,
      planetCount: player.planets.length,
      online: onlineSet.has(player.id),
      lastSeenAt: player.lastSeenAt,
      bio: player.profile?.bio,
      avatarUrl: avatar && avatar.length <= PUBLIC_AVATAR_MAX_CHARS ? avatar : undefined,
      factory: factoryScores?.[player.id]
    }
  })
}

/* -------------------------------------------------------------------------- */
/*                              快照 / 补丁构建                                */
/* -------------------------------------------------------------------------- */

const REPORT_KEYS = ['chatMessages'] as const

/** 把玩家数据拆成「常变字段」与「报告类字段（体积大、低频变化）」 */
const splitPlayer = (player: Player): { core: Record<string, unknown>; reports: Record<string, unknown> } => {
  const core: Record<string, unknown> = {}
  const reports: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(player)) {
    if (key === 'factory') continue
    // 存档元信息只给服务端后台使用，不进入联机补丁 / 快照
    if (key === 'saveMeta') continue
    if ((REPORT_KEYS as readonly string[]).includes(key)) {
      reports[key] = value
    } else {
      core[key] = value
    }
  }
  return { core, reports }
}

export interface SnapshotOptions {
  visibility?: VisibilityMode
  tick?: number
  now?: number
  /** 服务端当前在线玩家 ID；用于实时在线状态 */
  onlinePlayerIds?: readonly string[]
  /** 服务端排行榜共享分数；缺省时公开档案不带 factory 分数 */
  factoryScores?: Record<string, FactoryScore>
}

/** 构建全量快照 */
export const buildSnapshot = (world: World, viewer: Player, options: SnapshotOptions = {}): WorldSnapshot => {
  const visibility = options.visibility ?? 'public'
  const visiblePlanets = collectVisiblePlanets(world, viewer)
  const self = { ...viewer }
  // 存档元信息只给服务端后台，不进入联机快照
  delete self.saveMeta

  const planets: Record<string, Planet> = {}
  for (const [key, planet] of Object.entries(visiblePlanets)) {
    planets[key] = visibility === 'public' ? toPublicPlanet(planet) : planet
  }

  return {
    tick: options.tick ?? 0,
    serverTime: options.now ?? Date.now(),
    self,
    planets,
    debrisFields: world.debrisFields,
    players: collectPlayerProfiles(world, options.onlinePlayerIds, options.factoryScores)
  }
}

/** 增量状态（按客户端保存） */
export interface PatchState {
  planets: Record<string, string>
  players: string
  debris: string
  self: Record<string, string>
  reports: string
  factory: unknown
}

export const createPatchState = (): PatchState => ({
  planets: {},
  players: '',
  debris: '',
  self: {},
  reports: '',
  factory: null
})

/** 用快照初始化增量基线，避免客户端刚连上就收到一份等价的重复数据 */
export const seedPatchState = (state: PatchState, snapshot: WorldSnapshot): void => {
  state.planets = {}
  for (const [key, planet] of Object.entries(snapshot.planets)) {
    state.planets[key] = JSON.stringify(planet)
  }
  state.players = JSON.stringify(snapshot.players)
  state.debris = JSON.stringify(snapshot.debrisFields)
  state.self = {}
  const { core, reports } = splitPlayer(snapshot.self)
  for (const [key, value] of Object.entries(core)) {
    state.self[key] = JSON.stringify(value)
  }
  state.reports = JSON.stringify(reports)
  state.factory = JSON.parse(JSON.stringify(snapshot.self.factory))
}

export interface PatchShared {
  profiles: PlayerPublicProfile[]
  profilesJson: string
}

export interface PatchOptions extends SnapshotOptions {
  events?: EngineEvent[]
  /** 当前打开的建筑 id；只对这座建筑下发槽位 progress */
  focusBuildingId?: string
  /** 同一 tick 对所有连接共享的玩家档案，避免每个连接重复算排行榜分数 */
  shared?: PatchShared
}

/**
 * 构建增量补丁（会就地更新 `state`）
 *
 * 只有当内容真的变化时才携带对应字段，避免每秒重复下发全宇宙。
 */
export const buildPatch = (
  world: World,
  viewer: Player,
  state: PatchState,
  options: PatchOptions = {}
): ServerPatch => {
  const visibility = options.visibility ?? 'public'
  const now = options.now ?? Date.now()
  const patch: ServerPatch = { t: 'patch', tick: options.tick ?? 0, serverTime: now }

  // —— 可见星球 ——
  const visible = collectVisiblePlanets(world, viewer)
  const nextPlanets: Record<string, Planet> = {}
  for (const [key, planet] of Object.entries(visible)) {
    nextPlanets[key] = visibility === 'public' ? toPublicPlanet(planet) : planet
  }

  const changedPlanets: Record<string, Planet> = {}
  for (const [key, planet] of Object.entries(nextPlanets)) {
    const json = JSON.stringify(planet)
    if (state.planets[key] !== json) {
      changedPlanets[key] = planet
      state.planets[key] = json
    }
  }
  const removed = Object.keys(state.planets).filter(key => !(key in nextPlanets))
  removed.forEach(key => delete state.planets[key])
  if (Object.keys(changedPlanets).length > 0) patch.planets = changedPlanets
  if (removed.length > 0) patch.removedPlanets = removed

  // —— 玩家档案 ——
  const profiles =
    options.shared?.profiles ?? collectPlayerProfiles(world, options.onlinePlayerIds, options.factoryScores)
  const profilesJson = options.shared?.profilesJson ?? JSON.stringify(profiles)
  if (profilesJson !== state.players) {
    patch.players = profiles
    state.players = profilesJson
  }

  // —— 残骸场 ——
  const debrisJson = JSON.stringify(world.debrisFields)
  if (debrisJson !== state.debris) {
    patch.debrisFields = world.debrisFields
    state.debris = debrisJson
  }

  // —— 自己 ——
  const { core, reports } = splitPlayer(viewer)
  const changedSelf: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(core)) {
    const json = JSON.stringify(value)
    if (state.self[key] !== json) {
      changedSelf[key] = value
      state.self[key] = json
    }
  }
  if (Object.keys(changedSelf).length > 0) patch.self = changedSelf as Partial<Player>

  const reportsJson = JSON.stringify(reports)
  if (reportsJson !== state.reports) {
    patch.reports = reports
    state.reports = reportsJson
  }

  // —— 工厂账户：路径级增量，避免整个工厂（含全部槽位）每 tick 重发 ——
  if (state.factory !== null) {
    const buildings = viewer.factory.factory.buildings
    const focusIndex = options.focusBuildingId
      ? buildings.findIndex(building => building.id === options.focusBuildingId)
      : -1
    const ops = diffFactory(state.factory, viewer.factory, {
      skipSlotProgress: true,
      keepSlotProgressBuilding: focusIndex >= 0 ? focusIndex : undefined
    })
    if (ops.length > 0) {
      patch.factory = { ops }
      // 纯标量 op 直接应用到基线；一旦有数组/对象整段替换，仍用深拷贝，
      // 避免基线与在线玩家共享引用后漏掉下一次原地修改。
      const structural = ops.some(op => op.v !== null && typeof op.v === 'object')
      if (structural) state.factory = JSON.parse(JSON.stringify(viewer.factory))
      else applyFactoryDelta(state.factory as Record<string, unknown>, { ops })
    }
  } else {
    state.factory = JSON.parse(JSON.stringify(viewer.factory))
  }

  // —— 事件 ——
  if (options.events && options.events.length > 0) patch.events = options.events

  return patch
}
