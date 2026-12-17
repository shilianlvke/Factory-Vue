import type { SerializedSiteCoordinate } from '@/core/coordinates'
import type { FactoryAccount } from './factory'

// 位置类型
export interface Position {
  galaxy: number
  system: number
  position: number
}

// 资源类型
export interface Resources {
  metal: number
  crystal: number
  deuterium: number
  darkMatter: number // 暗物质
  energy: number // 电量（实时计算，不存储）
}

// 星球矿脉储量
export interface OreDeposits {
  metal: number // 金属矿脉剩余储量
  crystal: number // 晶体矿脉剩余储量
  deuterium: number // 重氢储量
  // 存储星球位置，用于动态计算初始储量上限
  // 这样修改配置后，所有星球的上限都会自动更新
  position: { galaxy: number; system: number; position: number }
  /**
   * 生成时的星系修正（经济类型 / 繁荣度 / 资源偏向）。
   * 计算衰减效率时需要用它还原"初始储量"，否则会和生成值不一致。
   */
  modifiers?: { metal: number; crystal: number; deuterium: number }
}

// 建筑类型
export const BuildingType = {
  MetalMine: 'metalMine',
  CrystalMine: 'crystalMine',
  DeuteriumSynthesizer: 'deuteriumSynthesizer',
  SolarPlant: 'solarPlant',
  FusionReactor: 'fusionReactor', // 核聚变反应堆
  RoboticsFactory: 'roboticsFactory',
  NaniteFactory: 'naniteFactory', // 纳米工厂
  Shipyard: 'shipyard',
  Hangar: 'hangar', // 机库
  ResearchLab: 'researchLab',
  MetalStorage: 'metalStorage',
  CrystalStorage: 'crystalStorage',
  DeuteriumTank: 'deuteriumTank',
  DarkMatterCollector: 'darkMatterCollector', // 暗物质收集器
  DarkMatterTank: 'darkMatterTank', // 暗物质储罐
  MissileSilo: 'missileSilo', // 导弹发射井
  Terraformer: 'terraformer', // 地形改造器
  // 月球专属建筑
  LunarBase: 'lunarBase', // 月球基地
  SensorPhalanx: 'sensorPhalanx', // 传感器阵列
  // 特殊建筑
  PlanetDestroyerFactory: 'planetDestroyerFactory', // 行星毁灭者工厂
  GeoResearchStation: 'geoResearchStation', // 地质研究站（影响矿脉恢复速度）
  DeepDrillingFacility: 'deepDrillingFacility', // 深层钻探设施（提升矿脉上限）
  // 2moons新增建筑
  University: 'university', // 大学（加速研究）
  // 玩家贸易物流建筑
  Spaceport: 'spaceport', // 星球航空港（解锁玩家交易并降低交易损耗）
  // 星际通讯站建筑
  DeepSpaceArray: 'deepSpaceArray' // 深空通讯阵列（启用星际通讯站）
} as const

export type BuildingType = (typeof BuildingType)[keyof typeof BuildingType]

// 建筑配置
export interface BuildingConfig {
  id: BuildingType
  name: string
  description: string
  baseCost: Resources
  baseTime: number // 基础建造时间(秒)
  costMultiplier: number // 升级成本倍数
  spaceUsage: number // 占用空间
  fleetStorageBonus?: number // 每级增加的舰队仓储（可选）
  planetOnly?: boolean // 仅行星可建造
  moonOnly?: boolean // 仅月球可建造
  maxLevel?: number // 最大等级（可选，不设置则无上限）
  requirements?: Partial<Record<BuildingType | TechnologyType, number>> // 前置条件（初始解锁）
  levelRequirements?: Record<number, Partial<Record<BuildingType | TechnologyType, number>>> // 等级升级条件
}

// 建筑实例
export interface Building {
  type: BuildingType
  level: number
}

// 研究科技类型
export const TechnologyType = {
  EnergyTechnology: 'energyTechnology',
  LaserTechnology: 'laserTechnology',
  IonTechnology: 'ionTechnology',
  HyperspaceTechnology: 'hyperspaceTechnology',
  PlasmaTechnology: 'plasmaTechnology',
  ComputerTechnology: 'computerTechnology', // 计算机技术
  EspionageTechnology: 'espionageTechnology', // 间谍技术
  CombustionDrive: 'combustionDrive',
  ImpulseDrive: 'impulseDrive',
  HyperspaceDrive: 'hyperspaceDrive',
  WeaponsTechnology: 'weaponsTechnology', // 武器技术
  ShieldingTechnology: 'shieldingTechnology', // 护盾技术
  ArmourTechnology: 'armourTechnology', // 装甲技术
  Astrophysics: 'astrophysics', // 天体物理学
  GravitonTechnology: 'gravitonTechnology', // 引力技术
  DarkMatterTechnology: 'darkMatterTechnology', // 暗物质技术
  TerraformingTechnology: 'terraformingTechnology', // 地形改造技术
  PlanetDestructionTech: 'planetDestructionTech', // 行星毁灭技术
  MiningTechnology: 'miningTechnology', // 采矿技术（提升矿脉上限）
  // 2moons新增科技
  IntergalacticResearchNetwork: 'intergalacticResearchNetwork', // 星际研究网络（连接多个研究实验室）
  MineralResearch: 'mineralResearch', // 矿物研究（提升金属产量）
  CrystalResearch: 'crystalResearch', // 晶体研究（提升晶体产量）
  FuelResearch: 'fuelResearch', // 燃料研究（提升重氢产量）
  // 玩家贸易物流科技
  HyperspaceTransfer: 'hyperspaceTransfer', // 超时空转移技术（降低交易损耗）
  // 星际通讯站科技
  QuantumCommunication: 'quantumCommunication' // 量子通讯技术（启用星际通讯站）
} as const

export type TechnologyType = (typeof TechnologyType)[keyof typeof TechnologyType]

// 科技配置
export interface TechnologyConfig {
  id: TechnologyType
  name: string
  description: string
  baseCost: Resources
  baseTime: number
  costMultiplier: number
  fleetStorageBonus?: number // 每级增加的舰队仓储（全局，可选）
  maxLevel?: number // 最大等级（可选，不设置则无上限）
  requirements?: Partial<Record<BuildingType | TechnologyType, number>> // 前置条件（初始解锁）
  levelRequirements?: Record<number, Partial<Record<BuildingType | TechnologyType, number>>> // 等级升级条件
}

// 科技实例
export interface Technology {
  type: TechnologyType
  level: number
}

// 玩家在星表中的当前位置；缺省视为母星所在恒星系
export interface PlayerSystemLocation {
  universeId: string
  region: number
  system: string
}

export interface WarpMissionLeg {
  region: number
  /** 目的恒星系地址中的系统段，十进制字符串 */
  system: string
  arriveAt: number
  distanceLy: number
  timeSeconds: number
  fuel: number
}

/** 玩家航行任务：按段推进，断线后按已保存的段继续 */
export interface WarpMission {
  id: string
  requestId: number
  origin: string
  destination: string
  legs: WarpMissionLeg[]
  legIndex: number
  status: 'running' | 'arrived' | 'aborted'
  startedAt: number
  arriveAt: number
  /** 出发时从火箭燃料中预留的燃料；逐段记入 fuelConsumed */
  fuelReserved: number
  fuelConsumed: number
  abortReason?: string
}

// 聊天消息（联机模式）
export interface ChatMessage {
  id: string
  timestamp: number
  fromId: string
  fromName: string
  /** 私聊目标（为空表示银河公共频道） */
  toId?: string
  text: string
  read?: boolean
}

// 残骸场
export interface DebrisField {
  id: string
  position: { galaxy: number; system: number; position: number }
  resources: Pick<Resources, 'metal' | 'crystal'> // 残骸场只包含金属和晶体
  createdAt: number
  expiresAt?: number // 可选的过期时间
}

// 星球（工厂版只保留身份/坐标；资源与生产在 Player.factory）
/** 玩家在某个宇宙的首次落户记录；账号侧的权威副本存于 `AccountProfile.spawns`。 */
export interface PlayerSpawn {
  universeId: string
  coordinate: SerializedSiteCoordinate
  templateId: string
  templateVersion: number
  claimId: string
  claimedAt: number
  /** 玩家为母星起的名字；缺省由服务端生成。 */
  name?: string
  /** 生成结果快照，供单机首次建档投影视觉，不参与坐标权威。 */
  biome?: string
  size?: string
  hazard?: string
  satelliteCount?: number
}

export interface Planet {
  id: string
  /** 128 位坐标的 JSON 边界形式；新模型唯一地点标识。 */
  coordinate?: SerializedSiteCoordinate
  /** 该行星上玩家基地的唯一 ID；一个行星最多一个基地。 */
  baseId?: string
  templateId?: string
  templateVersion?: number
  name: string
  ownerId?: string
  /** 公共快照中的占用标记；不暴露具体归属。 */
  occupied?: boolean
  /** 创建时随机分配的视觉/地貌类型；旧存档没有该字段时由视觉层按玩家稳定推导。 */
  visualId?: string
  position: { galaxy: number; system: number; position: number }
}

// 月球特殊配置
export interface MoonConfig {
  minDebrisField: number // 生成月球所需的最小残骸场
  baseChance: number // 基础生成概率
  maxChance: number // 最大生成概率
  chancePerDebris: number // 每单位残骸增加的概率
}

// 军官类型
export const OfficerType = {
  Commander: 'commander', // 指挥官 - 增加建筑队列
  Admiral: 'admiral', // 上将 - 增加舰队槽位
  Engineer: 'engineer', // 工程师 - 增加防御和能量
  Geologist: 'geologist', // 地质学家 - 增加资源产量
  Technocrat: 'technocrat', // 技术专家 - 减少研究时间
  DarkMatterSpecialist: 'darkMatterSpecialist' // 暗物质专家 - 增加暗物质产量
} as const

export type OfficerType = (typeof OfficerType)[keyof typeof OfficerType]

// 军官配置
export interface OfficerConfig {
  id: OfficerType
  name: string
  description: string
  cost: Resources // 招募成本
  weeklyMaintenance: Resources // 每周维护费用
  benefits: {
    buildingSpeedBonus?: number // 建筑速度加成 (百分比)
    researchSpeedBonus?: number // 研究速度加成 (百分比)
    resourceProductionBonus?: number // 资源产量加成 (百分比)
    darkMatterProductionBonus?: number // 暗物质产量加成 (百分比)
    energyProductionBonus?: number // 电量产出加成 (百分比)
    fleetSpeedBonus?: number // 舰队速度加成 (百分比)
    fuelConsumptionReduction?: number // 燃料消耗减少 (百分比)
    defenseBonus?: number // 防御加成 (百分比)
    additionalBuildQueue?: number // 额外建筑队列
    additionalFleetSlots?: number // 额外舰队槽位
    storageCapacityBonus?: number // 仓储容量加成 (百分比)
  }
}

// 军官实例
export interface Officer {
  type: OfficerType
  active: boolean
  hiredAt?: number // 招募时间
  expiresAt?: number // 到期时间
  // 动态加成（与 OfficerConfig.benefits 结构相同）
  bonuses?: {
    buildingSpeedBonus?: number
    researchSpeedBonus?: number
    resourceProductionBonus?: number
    darkMatterProductionBonus?: number
    energyProductionBonus?: number
    fleetSpeedBonus?: number
    fuelConsumptionReduction?: number
    defenseBonus?: number
    additionalBuildQueue?: number
    additionalFleetSlots?: number
    storageCapacityBonus?: number
  }
}

// 玩家间交易资源
export interface PlayerTradeResources {
  metal: number
  crystal: number
  deuterium: number
}

// 玩家间交易提议
export interface PlayerTradeOffer {
  id: string
  fromId: string
  fromName: string
  toId: string
  toName: string
  /** 发起方给出的资源 */
  offer: PlayerTradeResources
  /** 发起方要求的资源 */
  request: PlayerTradeResources
  status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired'
  createdAt: number
  expiresAt: number
  /** 本次交易的损耗百分比（发起/接受时按双方较高损耗计算） */
  lossPercent?: number
}

// 玩家
export interface Player {
  id: string
  name: string
  /** 当前账号在这个宇宙的出生记录；切换宇宙不覆盖其他宇宙。 */
  spawn?: PlayerSpawn
  /** 母星的权威指针；不依赖 planets 数组顺序。 */
  homeworldPlanetId?: string
  /** 当前所在恒星系；缺省按 spawn 解析。 */
  currentSystem?: PlayerSystemLocation
  /** 正在执行或刚完成的航行任务；仅保留最近一条。 */
  warpMission?: WarpMission
  planets: Planet[]
  /** 工厂账户（唯一权威，随玩家存档/服务端快照同步） */
  factory: FactoryAccount
  points: number // 总积分（仅联机玩家列表展示）
  isGMEnabled?: boolean // GM模式开关（默认false，通过秘籍激活）
  // 新手引导字段
  tutorialProgress?: TutorialProgress // 新手引导进度
  // 隐私协议同意状态
  privacyAgreed?: boolean // 是否已同意隐私协议
  // 弱引导系统
  dismissedHints?: string[] // 已关闭的提示ID列表
  hintsEnabled?: boolean // 是否启用弱引导提示（默认true）
  // 显示设置
  backgroundEnabled?: boolean // 是否启用背景动画（默认false）
  /** 最近一次在线/离线时间（联机在线状态） */
  lastSeenAt?: number
  /** 服务端最近一次实际推进该玩家工厂的时间（重连懒结算用） */
  lastSimulatedAt?: number
  /** 账号资料镜像（头像/简介）；由服务端账号资料同步，随公开档案下发 */
  profile?: {
    bio?: string
    avatarUrl?: string
  }
  /** 存档元信息（服务端写入；用于后台识别存档所需内容包与插件） */
  saveMeta?: {
    savedAt: number
    stateVersion: number
    gameVersion: string
    contentHash?: string
    contentPacks?: Array<{ id: string; version: string }>
    plugins?: Array<{ id: string; version: string; codeHash: string; side: string }>
  }
  /** 所在周目（1 起；旧存档视为第 1 周目） */
  cycle?: number
  /** 曲速引擎等级 1–4；旧档按 1 级。 */
  warpDriveTier?: 1 | 2 | 3 | 4
  /** 传感器阵列等级 1–4，决定局部星图视野。 */
  sensorTier?: 1 | 2 | 3 | 4
  /**
   * 已发现/已到访的恒星系，key 为坐标地址 `region:galaxy:system`。
   * `at` 是最近一次到达时间。
   */
  discoveredSystems?: Record<
    string,
    {
      at: number
      signalClaimed?: boolean
      wormholeUsed?: boolean
      /** 贸易站最近一次刷新批次（6 小时 +1） */
      tradeBucket?: number
      /** 当前批次已购买的商品位（0~2） */
      tradePurchased?: number[]
      /** 巢穴是否已通关（一次性） */
      lairCleared?: boolean
    }
  >
  /** 聊天记录（联机模式；仅保留最近若干条） */
  chatMessages?: ChatMessage[]
}

export interface NotificationSettings {
  browser: boolean
  inApp: boolean
  suppressInFocus: boolean // 当页面聚焦时是否浏览器通知
  types: {
    construction: boolean
    research: boolean
    [key: string]: boolean
  }
}

// 新手引导系统
export interface TutorialStep {
  id: string
  title: string // 标题
  content: string // 内容描述
  target?: string // 目标元素的选择器或ID
  placement?: 'top' | 'bottom' | 'left' | 'right' | 'center' // 提示框位置
  route?: string // 需要跳转的路由
  action?: 'click' | 'build' | 'research' | 'none' // 需要完成的操作类型
  actionTarget?: string // 操作目标（建筑ID、科技ID等）
  completionCheck?: () => boolean // 完成条件检查函数（运行时注入）
  canSkip?: boolean // 是否可跳过此步骤
  highlightPadding?: number // 高亮区域的padding
}

export interface TutorialState {
  isActive: boolean // 引导是否激活
  currentStepIndex: number // 当前步骤索引
  completedSteps: string[] // 已完成的步骤ID列表
  skipped: boolean // 是否已跳过整个引导
  lastActiveTime?: number // 最后活跃时间
}

export interface TutorialProgress {
  tutorialCompleted: boolean // 是否完成了整个引导
  completedStepIds: string[] // 已完成的步骤ID
  currentStep: string | null // 当前步骤ID
  skippedAt?: number // 跳过的时间戳
}

// WebDAV 配置
export interface WebDAVConfig {
  serverUrl: string // WebDAV 服务器地址
  username: string // 用户名
  password: string // 密码或应用专用密码
  basePath: string // 存档存放路径
}
