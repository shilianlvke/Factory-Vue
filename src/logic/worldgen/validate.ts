/**
 * 生成参数归一化、校验与 configHash。
 * 所有输入在进入生成器前都经过这里，生成器不再接受未校验参数。
 */
import { sha256Hex } from '@/core/sha256'
import {
  BIOMES,
  HAZARDS,
  ORBIT_PROFILES,
  RESOURCE_BIASES,
  SATELLITE_TYPES,
  SIZES,
  STAR_CLASSES,
  TemplateError,
  VARIANTS,
  type Biome,
  type GenerationConfig,
  type Hazard,
  type SizeClass,
  type SystemTemplate
} from './types'

export const BIOME_BASE: Record<Biome, number> = {
  lush: 0.9,
  ocean: 0.8,
  superEarth: 0.8,
  frozen: 0.45,
  desert: 0.35,
  rocky: 0.3,
  crystal: 0.3,
  barren: 0.25,
  radioactive: 0.2,
  toxic: 0.1,
  lava: 0.05,
  gas: 0
}

export const SIZE_FACTOR: Record<SizeClass, number> = {
  tiny: 0.6,
  small: 0.85,
  medium: 1,
  large: 0.95
}

export const HAZARD_PENALTY: Record<Hazard, number> = {
  none: 0,
  low: 0.05,
  moderate: 0.15,
  high: 0.3,
  extreme: 0.6
}

export const HOMEWORLD_HABITABILITY_MIN = 0.15

const HOMEWORLD_FORBIDDEN_BIOMES = new Set<Biome>(['gas', 'lava', 'toxic'])

export const isHomeworldEligible = (
  biome: Biome,
  size: SizeClass,
  hazard: Hazard,
  habitability: number
): boolean =>
  !HOMEWORLD_FORBIDDEN_BIOMES.has(biome) &&
  size !== 'tiny' &&
  hazard !== 'extreme' &&
  habitability >= HOMEWORLD_HABITABILITY_MIN

const assertFiniteWeight = (value: number, field: string): void => {
  if (!Number.isFinite(value) || value < 0) {
    throw new TemplateError('TEMPLATE_INVALID', `${field} 必须是非负有限数`)
  }
}

const validateWeightMap = <K extends string>(
  map: Partial<Record<K, number>> | undefined,
  keys: readonly K[],
  field: string
): void => {
  if (!map) return
  const allowed = new Set<string>(keys)
  for (const [key, value] of Object.entries(map)) {
    if (!allowed.has(key)) throw new TemplateError('TEMPLATE_INVALID', `${field} 含未知键 ${key}`)
    assertFiniteWeight(value as number, `${field}.${key}`)
  }
  const total = keys.reduce((sum, key) => sum + (map[key] ?? 0), 0)
  if (total <= 0) throw new TemplateError('TEMPLATE_INVALID', `${field} 不能全为 0`)
}

export const validateTemplate = (template: SystemTemplate): void => {
  if (!template.id || template.version < 1 || !Number.isInteger(template.version)) {
    throw new TemplateError('TEMPLATE_INVALID', '模板 ID/版本非法')
  }
  const [lo, hi] = Array.isArray(template.planetCount)
    ? template.planetCount
    : [template.planetCount, template.planetCount]
  if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < 5 || hi > 15 || lo > hi) {
    throw new TemplateError('TEMPLATE_INVALID', '模板行星数量必须是 5–15 的合法区间')
  }
  if (template.satelliteMax !== 0 && template.satelliteMax !== 1 && template.satelliteMax !== 2) {
    throw new TemplateError('TEMPLATE_INVALID', '模板 satelliteMax 只能是 0/1/2')
  }
  if (!Number.isFinite(template.richness) || template.richness < 0) {
    throw new TemplateError('TEMPLATE_INVALID', '模板 richness 必须是非负有限数')
  }
  validateWeightMap(template.starClassWeights, STAR_CLASSES, 'starClassWeights')
  validateWeightMap(template.biomeWeights, BIOMES, 'biomeWeights')
  validateWeightMap(template.resourceWeights, RESOURCE_BIASES, 'resourceWeights')
  validateWeightMap(template.hazardWeights, HAZARDS, 'hazardWeights')
  validateWeightMap(template.sizeWeights, SIZES, 'sizeWeights')
  validateWeightMap(template.variantWeights, VARIANTS, 'variantWeights')
  validateWeightMap(template.satelliteTypeWeights, SATELLITE_TYPES, 'satelliteTypeWeights')
  if (template.homeworldAllowed && !canTemplateSettle(template)) {
    throw new TemplateError('TEMPLATE_NOT_SETTLEABLE', '模板权重无法产生可母星组合')
  }
}

const maxHabitabilityFor = (biome: Biome, size: SizeClass, hazard: Hazard): number =>
  Math.min(1, Math.max(0, BIOME_BASE[biome] * SIZE_FACTOR[size] - HAZARD_PENALTY[hazard]))

/** 只检查权重是否存在合法组合；不模拟星带惩罚（星带只会降低，生成器另有兜底）。 */
export const canTemplateSettle = (template: SystemTemplate): boolean => {
  const hasBiome = BIOMES.some(biome => !HOMEWORLD_FORBIDDEN_BIOMES.has(biome) && (template.biomeWeights[biome] ?? 0) > 0)
  const hasSize = SIZES.some(size => size !== 'tiny' && (template.sizeWeights[size] ?? 0) > 0)
  const hasHazard = HAZARDS.some(hazard => hazard !== 'extreme' && (template.hazardWeights[hazard] ?? 0) > 0)
  if (!hasBiome || !hasSize || !hasHazard) return false
  return BIOMES.some(
    biome =>
      !HOMEWORLD_FORBIDDEN_BIOMES.has(biome) &&
      (template.biomeWeights[biome] ?? 0) > 0 &&
      SIZES.some(size => size !== 'tiny' && (template.sizeWeights[size] ?? 0) > 0 && maxHabitabilityFor(biome, size, 'none') >= HOMEWORLD_HABITABILITY_MIN)
  )
}

const orderedWeights = <K extends string>(
  keys: readonly K[],
  source: Partial<Record<K, number>> | undefined
): Record<K, number> => {
  const result = {} as Record<K, number>
  for (const key of keys) result[key] = source?.[key] ?? 0
  return result
}

const validateSeed = (seed: string | undefined): void => {
  if (seed !== undefined && !/^[0-9a-f]{16}$/i.test(seed)) {
    throw new TemplateError('TEMPLATE_INVALID', 'seed 必须是 16 位十六进制')
  }
}

/** 合并模板默认值与高级参数；未提供的项从模板补齐。 */
export const normalizeConfig = (
  template: SystemTemplate,
  overrides: Partial<GenerationConfig> = {}
): GenerationConfig => {
  const base: GenerationConfig = {
    templateId: overrides.templateId ?? template.id,
    starClass: overrides.starClass,
    starCount: overrides.starCount ?? template.starCount,
    planetCount: overrides.planetCount
      ? Array.isArray(overrides.planetCount)
        ? [overrides.planetCount[0], overrides.planetCount[1]]
        : [overrides.planetCount, overrides.planetCount]
      : Array.isArray(template.planetCount)
        ? [template.planetCount[0], template.planetCount[1]]
        : [template.planetCount, template.planetCount],
    orbitProfile: overrides.orbitProfile ?? template.orbitProfile,
    biomeWeights: { ...template.biomeWeights, ...overrides.biomeWeights },
    resourceWeights: { ...template.resourceWeights, ...overrides.resourceWeights },
    hazardWeights: { ...template.hazardWeights, ...overrides.hazardWeights },
    sizeWeights: { ...template.sizeWeights, ...overrides.sizeWeights },
    variantWeights: { ...template.variantWeights, ...overrides.variantWeights },
    satelliteMax: overrides.satelliteMax ?? template.satelliteMax,
    satelliteTypeWeights: { ...template.satelliteTypeWeights, ...overrides.satelliteTypeWeights },
    richness: overrides.richness ?? template.richness,
    habitabilityTarget: overrides.habitabilityTarget ?? template.habitabilityTarget,
    seed: overrides.seed
  }

  if (!base.templateId || (base.templateId.startsWith('custom_') && base.templateId.length <= 'custom_'.length)) {
    throw new TemplateError('TEMPLATE_INVALID', 'templateId 非法')
  }
  if (base.starClass && !STAR_CLASSES.includes(base.starClass)) {
    throw new TemplateError('TEMPLATE_INVALID', 'starClass 非法')
  }
  if (base.starCount !== 1 && base.starCount !== 2) {
    throw new TemplateError('TEMPLATE_INVALID', 'starCount 只能是 1/2')
  }
  if (!ORBIT_PROFILES.includes(base.orbitProfile)) {
    throw new TemplateError('TEMPLATE_INVALID', 'orbitProfile 非法')
  }
  if (!Number.isInteger(base.planetCount[0]) || !Number.isInteger(base.planetCount[1]) ||
    base.planetCount[0] < 5 || base.planetCount[1] > 15 || base.planetCount[0] > base.planetCount[1]) {
    throw new TemplateError('TEMPLATE_INVALID', 'planetCount 必须是 5–15 的合法区间')
  }
  if (base.satelliteMax !== 0 && base.satelliteMax !== 1 && base.satelliteMax !== 2) {
    throw new TemplateError('TEMPLATE_INVALID', 'satelliteMax 只能是 0/1/2')
  }
  if (!Number.isFinite(base.richness) || base.richness < 0) {
    throw new TemplateError('TEMPLATE_INVALID', 'richness 必须是非负有限数')
  }
  if (!Number.isFinite(base.habitabilityTarget)) {
    throw new TemplateError('TEMPLATE_INVALID', 'habitabilityTarget 必须是有限数')
  }
  base.habitabilityTarget = Math.min(1, Math.max(0, base.habitabilityTarget))
  validateSeed(base.seed)
  validateWeightMap(base.biomeWeights, BIOMES, 'biomeWeights')
  validateWeightMap(base.resourceWeights, RESOURCE_BIASES, 'resourceWeights')
  validateWeightMap(base.hazardWeights, HAZARDS, 'hazardWeights')
  validateWeightMap(base.sizeWeights, SIZES, 'sizeWeights')
  validateWeightMap(base.variantWeights, VARIANTS, 'variantWeights')
  validateWeightMap(base.satelliteTypeWeights, SATELLITE_TYPES, 'satelliteTypeWeights')
  validateWeightMap(base.starClass ? { [base.starClass]: 1 } : template.starClassWeights, STAR_CLASSES, 'starClassWeights')

  if (template.homeworldAllowed && !canSettleConfig(base)) {
    throw new TemplateError('TEMPLATE_NOT_SETTLEABLE', '参数无法产生可母星组合')
  }
  return base
}

export const canSettleConfig = (config: GenerationConfig): boolean => {
  const hasBiome = BIOMES.some(biome => !HOMEWORLD_FORBIDDEN_BIOMES.has(biome) && (config.biomeWeights[biome] ?? 0) > 0)
  const hasSize = SIZES.some(size => size !== 'tiny' && (config.sizeWeights[size] ?? 0) > 0)
  const hasHazard = HAZARDS.some(hazard => hazard !== 'extreme' && (config.hazardWeights[hazard] ?? 0) > 0)
  if (!hasBiome || !hasSize || !hasHazard) return false
  return BIOMES.some(
    biome =>
      !HOMEWORLD_FORBIDDEN_BIOMES.has(biome) &&
      (config.biomeWeights[biome] ?? 0) > 0 &&
      SIZES.some(
        size =>
          size !== 'tiny' &&
          (config.sizeWeights[size] ?? 0) > 0 &&
          maxHabitabilityFor(biome, size, 'none') >= HOMEWORLD_HABITABILITY_MIN
      )
  )
}

/** 归一化参数的稳定序列化；键顺序固定，确保跨端 hash 一致。 */
export const configHash = (config: GenerationConfig): string => {
  const payload = {
    templateId: config.templateId,
    starClass: config.starClass ?? null,
    starCount: config.starCount,
    planetCount: [config.planetCount[0], config.planetCount[1]],
    orbitProfile: config.orbitProfile,
    biomeWeights: orderedWeights(BIOMES, config.biomeWeights),
    resourceWeights: orderedWeights(RESOURCE_BIASES, config.resourceWeights),
    hazardWeights: orderedWeights(HAZARDS, config.hazardWeights),
    sizeWeights: orderedWeights(SIZES, config.sizeWeights),
    variantWeights: orderedWeights(VARIANTS, config.variantWeights),
    satelliteMax: config.satelliteMax,
    satelliteTypeWeights: orderedWeights(SATELLITE_TYPES, config.satelliteTypeWeights),
    richness: config.richness,
    habitabilityTarget: config.habitabilityTarget,
    seed: config.seed ?? null
  }
  return sha256Hex(JSON.stringify(payload)).slice(0, 32)
}

/** 自定义模板的配置复用同一套校验；config.templateId 写 custom_<id>。 */
export const validateCustomConfig = (template: SystemTemplate, config: GenerationConfig): string => {
  const normalized = normalizeConfig(template, config)
  return configHash(normalized)
}