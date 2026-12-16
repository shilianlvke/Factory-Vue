/** 天体生成领域类型；枚举以 05 计划为唯一来源。 */

export const BIOMES = [
  'lush',
  'rocky',
  'ocean',
  'desert',
  'frozen',
  'toxic',
  'lava',
  'gas',
  'barren',
  'superEarth',
  'crystal',
  'radioactive'
] as const
export type Biome = (typeof BIOMES)[number]

export const VARIANTS = ['ringed', 'tidallyLocked', 'highGravity', 'lowGravity', 'ancient'] as const
export type Variant = (typeof VARIANTS)[number]

export const SIZES = ['tiny', 'small', 'medium', 'large'] as const
export type SizeClass = (typeof SIZES)[number]

export const HAZARDS = ['none', 'low', 'moderate', 'high', 'extreme'] as const
export type Hazard = (typeof HAZARDS)[number]

export const SATELLITE_TYPES = [
  'rocky',
  'icy',
  'metallic',
  'volcanic',
  'ocean',
  'toxic',
  'carbon',
  'ruin'
] as const
export type SatelliteType = (typeof SATELLITE_TYPES)[number]

export const STAR_CLASSES = ['yellow', 'red', 'blue', 'green', 'white'] as const
export type StarClass = (typeof STAR_CLASSES)[number]

export const RESOURCE_BIASES = [
  'ironOre',
  'copperOre',
  'coal',
  'stone',
  'crudeOil',
  'water',
  'uraniumOre',
  'balanced'
] as const
export type ResourceBias = (typeof RESOURCE_BIASES)[number]

export const ORBIT_PROFILES = ['compact', 'standard', 'wide', 'eccentric'] as const
export type OrbitProfile = (typeof ORBIT_PROFILES)[number]

export const TEMPLATE_FAMILIES = ['habitable', 'mining', 'energy', 'cold', 'chemical', 'exotic'] as const
export type TemplateFamily = (typeof TEMPLATE_FAMILIES)[number]

export type PlanetCount = number | [number, number]

export interface SystemTemplate {
  id: string
  version: number
  name: string
  family: TemplateFamily
  description: string
  homeworldAllowed: boolean
  planetCount: PlanetCount
  starClassWeights: Partial<Record<StarClass, number>>
  starCount: 1 | 2
  orbitProfile: OrbitProfile
  biomeWeights: Partial<Record<Biome, number>>
  resourceWeights: Partial<Record<ResourceBias, number>>
  hazardWeights: Partial<Record<Hazard, number>>
  sizeWeights: Partial<Record<SizeClass, number>>
  variantWeights: Partial<Record<Variant, number>>
  satelliteMax: 0 | 1 | 2
  satelliteTypeWeights: Partial<Record<SatelliteType, number>>
  richness: number
  habitabilityTarget: number
}

/** 归一化后的完整生成参数；configHash 只覆盖这份对象的固定字段。 */
export interface GenerationConfig {
  templateId: string
  starClass?: StarClass
  starCount: 1 | 2
  planetCount: [number, number]
  orbitProfile: OrbitProfile
  biomeWeights: Partial<Record<Biome, number>>
  resourceWeights: Partial<Record<ResourceBias, number>>
  hazardWeights: Partial<Record<Hazard, number>>
  sizeWeights: Partial<Record<SizeClass, number>>
  variantWeights: Partial<Record<Variant, number>>
  satelliteMax: 0 | 1 | 2
  satelliteTypeWeights: Partial<Record<SatelliteType, number>>
  richness: number
  habitabilityTarget: number
  seed?: string
}

export interface SatelliteProfile {
  index: number
  type: SatelliteType
  size: SizeClass
  resourceBias: ResourceBias
  richness: number
  orbitDistanceAu: number
  visualId?: string
  /** 写入层必须拒绝任何玩家归属字段；此处仅保留可读约束。 */
  ownerBaseId?: never
}

export interface PlanetProfile {
  index: number
  biome: Biome
  variant: Variant
  size: SizeClass
  hazard: Hazard
  habitability: number
  homeworldEligible: boolean
  resourceBias: ResourceBias
  richness: number
  orbitDistanceAu: number
  satelliteCount: number
  satellites: SatelliteProfile[]
  tags: string[]
}

export interface SystemRecord {
  universeId: string
  region: number
  galaxy: bigint
  system: bigint
  templateId: string
  templateVersion: number
  configHash: string
  generationVersion: number
  generationHash: string
  starClass: StarClass
  starCount: 1 | 2
  seed: string
  planetCount: number
  planets: PlanetProfile[]
  settlerCount: number
  firstSettledAt?: number
  status: 'active' | 'retired'
}

export interface SystemKeyParts {
  universeId: string
  region: number
  galaxy: bigint
  system: bigint
}

export interface TemplatePreview {
  templateId: string
  templateVersion: number
  configHash: string
  starClass: StarClass
  starCount: 1 | 2
  planetCount: number
  planets: Array<{
    index: number
    biome: Biome
    size: SizeClass
    hazard: Hazard
    habitability: number
    resourceBias: ResourceBias
    satelliteCount: number
    homeworldEligible: boolean
  }>
  summary: {
    habitability: number
    resourceDiversity: number
    danger: number
    satelliteCount: number
  }
}

export interface CustomTemplate {
  id: string
  ownerAccountId: string
  name: string
  baseTemplateId: string
  homeworldAllowed: boolean
  config: GenerationConfig
  configHash: string
  version: number
  visibility: 'private' | 'share_code'
  shareCode?: string
  shareExpiresAt?: number
  shareRevokedAt?: number
  createdAt: number
}

export type TemplateErrorCode =
  | 'TEMPLATE_INVALID'
  | 'TEMPLATE_VERSION_UNSUPPORTED'
  | 'TEMPLATE_CONFIG_MISMATCH'
  | 'TEMPLATE_NOT_SETTLEABLE'
  | 'TEMPLATE_NOT_FOUND'
  | 'CUSTOM_TEMPLATE_INVALID'
  | 'SHARE_CODE_INVALID'
  | 'SHARE_CODE_EXPIRED'
  | 'SHARE_CODE_REVOKED'

export class TemplateError extends Error {
  readonly code: TemplateErrorCode

  constructor(code: TemplateErrorCode, message: string) {
    super(message)
    this.name = 'TemplateError'
    this.code = code
  }
}