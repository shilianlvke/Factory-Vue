/**
 * 进度领域契约。
 *
 * 这里只放类型与纯数据约定，不依赖 Vue / Node / Pinia，服务端后台、客户端 UI、
 * 测试脚本可以共用同一套结构。
 */
import type {
  BuildingId,
  CampaignChapter,
  CampaignGoal,
  CampaignQuest,
  CampaignReward,
  MaterialId,
  PayloadId
} from '@/types/factory'

/** 累计成就统计；由工厂运行时维护，进度规则只读 */
export interface AchievementStats {
  /** 建成过矿井 */
  builtMine: boolean
  /** 全部生产槽位连续无空转秒数 */
  fullLoadSeconds: number
  /** 经历过满足率 ≤ 20% 的欠压 */
  undervoltSeen: boolean
  /** 欠压后已恢复 */
  powerOut: boolean
  /** 通过精英波且防线未受损 */
  zeroLoss: boolean
  /** 建筑 ≤ 20 时发射火箭 */
  minimalLaunch: boolean
  /** 累计消耗锈群残骸（rustWreck） */
  salvagedWreck: number
  /** 累计击杀锈群 HP */
  rustHpKilled: number
  /** 破产起始世界时间（秒），0 = 未破产 */
  bankruptAt: number
}

export interface RetiredEntry {
  retiredAt: string
  retiredBy: string
  reason?: string
  mode: 'retire' | 'purge'
  hadPlayerRefs: boolean
}

export interface CampaignChapterDef {
  number: number
  name: string
  order: number
  enabled: boolean
}

export interface CampaignQuestDef extends Omit<CampaignQuest, 'order'> {
  /** 章节内稳定顺序；发布后不依赖数组位置 */
  order: number
  desc?: string
  enabled: boolean
  source: 'builtin' | 'admin'
  version: number
  createdAt: string
  updatedAt: string
  builtinHash?: string
  tags?: string[]
}

export type CounterKey =
  | `wave.clear.${number}`
  | 'launch.count'
  | 'outpost.max'
  | `building.built.${BuildingId}`
  | `research.completed.${string}`
  | 'market.trade.count'
  | 'cycle.max'

export type AchievementRule =
  | { kind: 'stat'; key: keyof AchievementStats; op: 'gte' | 'eq'; value: number | boolean }
  | { kind: 'counter'; key: CounterKey; gte: number }
  | { kind: 'flag'; key: string; value: true }
  | { kind: 'collection'; what: 'allMaterials'; min?: number }
  | { kind: 'predicate'; key: 'outpostsActive'; gte: number }
  | { kind: 'builtin'; evaluator: 'calculator'; params: { ratio: number } }
  | { kind: 'builtin'; evaluator: 'bankrupt'; params: { minTotal: number; windowSeconds: number } }

/** 成就定义（后台可编辑的当前结构）；内置 JSON 先经 `BuiltinAchievementDef` 归一化 */
export interface AchievementDef {
  id: string
  name: string
  desc: string
  reward: CampaignReward
  rule: AchievementRule
  enabled: boolean
  order: number
  hidden?: boolean
  source: 'builtin' | 'admin'
  version: number
  createdAt: string
  updatedAt: string
  builtinHash?: string
}

/** 内置成就 JSON 的原始形状；缺省规则在装配时回退为 flag */
export interface BuiltinAchievementDef {
  id: string
  name: string
  desc: string
  reward: CampaignReward
  rule?: AchievementRule
  order?: number
  hidden?: boolean
}

export interface ProgressionCatalog {
  schemaVersion: 1
  revision: string
  version: number
  rewardScale: number
  chapters: CampaignChapterDef[]
  quests: CampaignQuestDef[]
  achievements: AchievementDef[]
  retired: {
    quests: Record<string, RetiredEntry>
    achievements: Record<string, RetiredEntry>
  }
}

export interface ProgressionCatalogSnapshot {
  revision: string
  version: number
  source: 'server' | 'builtin'
  catalog: ProgressionCatalog
}

export interface CatalogFile {
  schemaVersion: 1
  kind: 'published' | 'draft' | 'backup' | 'baseline'
  revision: string
  version: number
  createdAt: string
  updatedAt: string
  actor?: string
  note?: string
  reason?: 'publish' | 'rollback' | 'import' | 'restore' | 'purge' | 'pre-restore' | 'bootstrap'
  fromVersion?: number
  backupId?: string
  size?: number
  catalog: Omit<ProgressionCatalog, 'revision' | 'version'>
}

export interface ProgressionState {
  schemaVersion: 2
  catalogRevision: string
  campaign: {
    claimed: string[]
    ready: string[]
    readyHash: Record<string, string>
    readyAt: Record<string, number>
    anchorId?: string
    anchorChapter?: number
    anchorOrder?: number
    skipped: string[]
    lastCheckAt: number
  }
  achievements: {
    unlocked: string[]
    unlockedAt: Record<string, number>
    stats: AchievementStats
    counters: Record<string, number>
    flags: Record<string, boolean>
  }
  revision: number
}

export interface FactoryScore {
  production: number
  launchCount: number
  maxWave: number
  outposts: number
  cycle: number
}

export interface LeaderboardEntry {
  playerId: string
  name: string
  cycle: number
  values: FactoryScore
  rank: number
  online: boolean
  lastSeenAt?: number
}

export interface LeaderboardQuery {
  cycle?: number
  category: 'production' | 'launchCount' | 'maxWave' | 'outposts'
  page: number
  pageSize: number
  search?: string
}

export interface LeaderboardPage {
  total: number
  entries: LeaderboardEntry[]
  generatedAt: number
  stale: boolean
}

export interface RewardSkip {
  kind: 'building' | 'buildingLevel' | 'recipe' | 'suit' | 'moduleSlot'
  id?: string
  amount?: number
  reason: 'maxInstances' | 'maxLevel' | 'alreadyUnlocked' | 'noSpace'
}

export interface RewardApplyResult {
  applied: boolean
  skipped: RewardSkip[]
  compensation?: Partial<Record<MaterialId, number>>
}

export interface ProgressionQuery {
  buildingCount(type: BuildingId): number
  buildingTotalLevel(type: BuildingId): number
  buildingTotal(): number
  materialAmount(id: MaterialId): number
  payloadCount(id: PayloadId): number
  shipCount(name: string): number
  hasTech(id: string): boolean
  waveClears(wave: number): number
  outpostCount(): number
  routeCapacity(): number
  cycle(): number
  launchCount(): number
  powerMachineCount(target: 'steamEngine' | 'steamTurbine'): number
  productionRate(id: MaterialId): number
  totalMaterials(): number
  materialKindsAtLeast(min: number): number
  allProductionSlotsRunning(): boolean
  outpostsActive(): number
}

/** 把 Catalog 的章节元数据与任务组装成 UI 现有结构 */
export const chaptersOfCatalog = (catalog: ProgressionCatalog): CampaignChapter[] =>
  [...catalog.chapters]
    .filter(chapter => chapter.enabled)
    .sort((a, b) => a.order - b.order || a.number - b.number)
    .map(chapter => ({
      number: chapter.number,
      name: chapter.name,
      quests: catalog.quests
        .filter(quest => quest.enabled && quest.chapter === chapter.number)
        .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
    }))

/** 目标类型白名单（后台校验与 UI 构建器共用） */
export const CAMPAIGN_GOAL_TYPES: CampaignGoal['type'][] = [
  'produce',
  'building',
  'buildingLevel',
  'buildingTotal',
  'material',
  'payload',
  'ship',
  'research',
  'wave',
  'outpost',
  'routeCapacity',
  'cycle',
  'launch',
  'powerMachine'
]

export const ACHIEVEMENT_RULE_KINDS: AchievementRule['kind'][] = [
  'stat',
  'counter',
  'flag',
  'collection',
  'predicate',
  'builtin'
]
