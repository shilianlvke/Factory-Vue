/**
 * 内容包公开契约。
 *
 * 这里是阶段一的稳定数据格式：内容包只描述“有什么”，不执行代码。
 * 运行时会把它编译成游戏当前使用的只读视图。
 */

export type ContentSchemaVersion = 1

export interface ContentPackManifest {
  id: string
  name: string
  version: string
  schemaVersion: ContentSchemaVersion
  gameVersion?: string
  dependencies?: Array<string | { id: string; version?: string }>
  loadAfter?: string[]
  content: string[]
  locales?: string[]
  assets?: string[]
}

export type ContentItemKind = 'material' | 'fluid' | 'payload' | 'equipment' | 'suit'

export interface ContentItemDef {
  id: string
  kind: ContentItemKind
  name: string
  nameKey?: string
  /** 材料分级；非材料可省略 */
  tier?: string
  fluid?: boolean
  raw?: boolean
  drop?: boolean
  /** 矿井可开采；非矿石省略 */
  mineable?: boolean
  /** 资源 ID 或包内相对路径 */
  icon?: string
  description?: string
  /** 装备尺寸；suit 也复用 width/height 表示网格 */
  width?: number
  height?: number
  /** 装备个人电网：正数发电，负数耗电 */
  power?: number
  /** 装备储能 MJ */
  storage?: number
  /** 市场基准价；缺省时由核心定价推导或不可交易 */
  economy?: { baseValue?: number; tradable?: boolean }
}

export interface ContentAmount {
  item: string
  amount: number
  /** 缺省为 material */
  kind?: ContentItemKind
  /** 随机产出权重/概率；阶段一只用于拆解类产物 */
  probability?: number
}

export interface ContentRecipeUnlock {
  type: 'always' | 'tech'
  tech?: string
}

export interface ContentRecipeDef {
  id: string
  name: string
  nameKey?: string
  icon?: string
  category: string
  inputs: ContentAmount[]
  outputs: ContentAmount[]
  duration: number
  power: number
  coal?: number
  coalOnly?: boolean
  byproduct?: boolean
  unlock?: ContentRecipeUnlock
}

export interface ContentBuildingDef {
  id: string
  name: string
  nameKey?: string
  description: string
  /** 核心行为原型；阶段一不执行模组代码 */
  behavior: string
  categories: string[]
  cost: Record<string, number>
  yieldPerSlot?: number
  coalSpeedFactor?: number
  coalPerSlot?: number
  canElectrify?: boolean
  powerPerSlot?: number
  powerPerLevel?: number
  powerSlots?: string
  powerPerMachine?: number
  waterPerMachine?: number
  powerFuels?: string[]
  capacityPerLevel?: number
  storagePerLevel?: number
  fluidCapacityPerLevel?: number
  fluidThroughputPerLevel?: number
  ventPerSlot?: number
  dpsPerLevel?: number
  wallSecondsPerLevel?: number
  speed?: number
  moduleSlots?: boolean
  icon?: string
  unlock?: ContentRecipeUnlock
}

export interface ContentTechDef {
  id: string
  name: string
  nameKey?: string
  index: number
  layer: number
  cost: number
  requires: string[]
  unlocks: string[]
  unlockBuildings?: string[]
}

export interface ContentCategoryDef {
  id: string
  name: string
  nameKey?: string
  order: number
  process: string
}

export interface ContentAssetManifest {
  base?: string
  files: string[]
  /** 导入后的资源地址表：包内相对路径 / 文件名 → blob URL 或静态 URL */
  urls?: Record<string, string>
}

/** 数据型补丁：按稳定 ID 合并或替换已有内容，不允许按数组下标定位。 */
export interface ContentPatch {
  target: 'item' | 'recipe' | 'building' | 'tech' | 'category'
  id: string
  op?: 'merge' | 'replace'
  value: Record<string, unknown>
}

export interface ContentPackBundle {
  manifest: ContentPackManifest
  items: ContentItemDef[]
  recipes: ContentRecipeDef[]
  buildings: ContentBuildingDef[]
  techs: ContentTechDef[]
  categories: ContentCategoryDef[]
  patches?: ContentPatch[]
  assets?: ContentAssetManifest
  locales?: Record<string, Record<string, string>>
}

export interface ContentValidationIssue {
  level: 'error' | 'warning'
  code: string
  message: string
  packId?: string
  file?: string
  id?: string
}

export interface ContentValidationResult {
  ok: boolean
  issues: ContentValidationIssue[]
}
