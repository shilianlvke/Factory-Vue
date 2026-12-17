/**
 * 确定性的恒星系生成器。
 *
 * 同一 (坐标, 模板版本, configHash, generationVersion) 必须得到同一结果。
 * 生成器不读注册表、不写注册表、不分配地址。
 */

import { systemOrdinal } from '@/core/coordinates/fields'
import { sha256Hex } from '@/core/sha256'
import {
  BIOMES,
  type Biome,
  type GenerationConfig,
  HAZARDS,
  type Hazard,
  type PlanetProfile,
  RESOURCE_BIASES,
  type ResourceBias,
  SATELLITE_TYPES,
  type SatelliteProfile,
  type SatelliteType,
  SIZES,
  type SizeClass,
  STAR_CLASSES,
  type StarClass,
  type SystemKeyParts,
  type SystemRecord,
  type SystemTemplate,
  TemplateError,
  VARIANTS
} from './types'
import {
  BIOME_BASE,
  configHash,
  HAZARD_PENALTY,
  isHomeworldEligible,
  normalizeConfig,
  SIZE_FACTOR,
  validateTemplate
} from './validate'

export const GENERATION_VERSION = 1

const ORBIT_RANGES: Record<GenerationConfig['orbitProfile'], [number, number]> = {
  compact: [0.3, 1.2],
  standard: [0.5, 3],
  wide: [1, 8],
  eccentric: [0.5, 3]
}

const STAR_ZONES: Record<StarClass, [number, number]> = {
  yellow: [0.8, 1.4],
  red: [0.3, 0.7],
  blue: [2, 5],
  green: [0.7, 1.2],
  white: [0.5, 1]
}

const SATELLITE_RESOURCE: Record<SatelliteType, ResourceBias> = {
  rocky: 'ironOre',
  icy: 'water',
  metallic: 'copperOre',
  volcanic: 'stone',
  ocean: 'water',
  toxic: 'crudeOil',
  carbon: 'coal',
  ruin: 'uraniumOre'
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value))

const hex = (value: number | bigint, width: number): string => value.toString(16).padStart(width, '0')

/** K 的字段顺序固定；不要在这里加入对象序列化，否则跨端 hash 可能变化。 */
export const buildGenerationKey = (
  parts: SystemKeyParts,
  templateId: string,
  templateVersion: number,
  hash: string
): string =>
  [
    parts.universeId,
    hex(parts.region, 4),
    hex(parts.galaxy, 12),
    String(systemOrdinal(parts.system)),
    templateId,
    String(templateVersion),
    hash
  ].join('|')

const hashHex = (domain: string, key: string, index?: string | number): string =>
  sha256Hex(`factory:${domain}:${key}${index === undefined ? '' : `:${index}`}`).slice(0, 16)

const hashValue = (domain: string, key: string, index?: string | number): number =>
  Number(BigInt(`0x${hashHex(domain, key, index)}`))

const hashUnit = (domain: string, key: string, index?: string | number): number =>
  hashValue(domain, key, index) / 2 ** 64

const pickWeighted = <K extends string>(
  domain: string,
  key: string,
  index: string | number | undefined,
  keys: readonly K[],
  weights: Partial<Record<K, number>>
): K => {
  const available = keys.filter(candidate => (weights[candidate] ?? 0) > 0)
  if (available.length === 0) throw new TemplateError('TEMPLATE_INVALID', `${domain} 权重不能全为 0`)
  const total = available.reduce((sum, candidate) => sum + (weights[candidate] ?? 0), 0)
  let cursor = hashUnit(domain, key, index) * total
  for (const candidate of available) {
    cursor -= weights[candidate] ?? 0
    if (cursor < 0) return candidate
  }
  return available[available.length - 1]!
}

const starZonePenalty = (starClass: StarClass, orbitDistanceAu: number): number => {
  const [low, high] = STAR_ZONES[starClass]
  if (orbitDistanceAu < low) return Math.min(0.15, ((low - orbitDistanceAu) / low) * 0.15)
  if (orbitDistanceAu > high) return Math.min(0.15, ((orbitDistanceAu - high) / high) * 0.15)
  return 0
}

const orbitDistance = (
  profile: GenerationConfig['orbitProfile'],
  index: number,
  count: number,
  planetSeed: string
): number => {
  const [low, high] = ORBIT_RANGES[profile]
  const progress = count <= 1 ? 0 : (index - 1) / (count - 1)
  const base = low + (high - low) * progress
  const jitter = (hashUnit('orbit-jitter', planetSeed) - 0.5) * ((high - low) / Math.max(2, count))
  const eccentric = profile === 'eccentric' ? hashUnit('orbit-eccentricity', planetSeed) * 0.4 : 0
  return Math.max(0.05, Number((base + jitter + eccentric).toFixed(4)))
}

const habitabilityFor = (
  biome: Biome,
  size: SizeClass,
  hazard: Hazard,
  starClass: StarClass,
  orbitDistanceAu: number
): number =>
  Number(
    clamp01(
      BIOME_BASE[biome] * SIZE_FACTOR[size] - HAZARD_PENALTY[hazard] - starZonePenalty(starClass, orbitDistanceAu)
    ).toFixed(4)
  )

const satelliteWeightsFor = (biome: Biome, template: SystemTemplate): Partial<Record<SatelliteType, number>> => {
  const base: Partial<Record<SatelliteType, number>> = {}
  const add = (type: SatelliteType, weight: number): void => {
    base[type] = (base[type] ?? 0) + weight
  }
  if (biome === 'rocky' || biome === 'desert' || biome === 'barren') {
    add('rocky', 35)
    add('metallic', 30)
    add('carbon', 15)
    add('icy', 12)
    add('ruin', 8)
  } else if (biome === 'gas' || biome === 'frozen') {
    add('icy', 40)
    add('ocean', 25)
    add('volcanic', 20)
    add('rocky', 10)
    add('ruin', 5)
  } else if (biome === 'lava') {
    add('volcanic', 50)
    add('metallic', 25)
    add('rocky', 20)
    add('ruin', 5)
  } else if (biome === 'ocean' || biome === 'lush') {
    add('carbon', 28)
    add('icy', 24)
    add('rocky', 20)
    add('metallic', 14)
    add('ruin', 6)
  } else if (biome === 'toxic') {
    add('toxic', 45)
    add('rocky', 20)
    add('metallic', 15)
    add('carbon', 10)
    add('ruin', 5)
  } else {
    add('rocky', 30)
    add('metallic', 20)
    add('icy', 18)
    add('carbon', 12)
    add('volcanic', 10)
    add('ruin', 5)
  }
  // 模板权重作为第二层加权，而不是硬覆盖；这样模板仍有偏向，地形仍有差异。
  for (const type of SATELLITE_TYPES)
    base[type] = (base[type] ?? 0) * (1 + (template.satelliteTypeWeights[type] ?? 0) / 100)
  return base
}

const buildSatellites = (
  planetSeed: string,
  parentBiome: Biome,
  template: SystemTemplate,
  config: GenerationConfig,
  planetIndex: number
): SatelliteProfile[] => {
  const max = Math.min(2, config.satelliteMax)
  const count = max === 0 ? 0 : hashValue('satellite-count', planetSeed) % (max + 1)
  const satellites: SatelliteProfile[] = []
  for (let index = 1; index <= count; index += 1) {
    const domain = `satellite-${planetIndex}-${index}`
    const type = pickWeighted(domain, planetSeed, 'type', SATELLITE_TYPES, satelliteWeightsFor(parentBiome, template))
    const size = pickWeighted(domain, planetSeed, 'size', SIZES, config.sizeWeights)
    const richness = Number((config.richness * (0.7 + hashUnit(domain, planetSeed, 'richness') * 0.6)).toFixed(3))
    const orbit = Number((0.0005 + hashUnit(domain, planetSeed, 'orbit') * 0.005).toFixed(6))
    satellites.push({
      index,
      type,
      size,
      resourceBias: SATELLITE_RESOURCE[type],
      richness,
      orbitDistanceAu: orbit
    })
  }
  return satellites
}

const buildPlanet = (
  index: number,
  key: string,
  template: SystemTemplate,
  config: GenerationConfig,
  starClass: StarClass,
  count: number
): PlanetProfile => {
  const planetSeed = hashHex('planet-seed', key, index)
  const biome = pickWeighted('biome', planetSeed, 'pick', BIOMES, config.biomeWeights)
  const variant = pickWeighted('variant', planetSeed, 'pick', VARIANTS, config.variantWeights)
  const size = pickWeighted('size', planetSeed, 'pick', SIZES, config.sizeWeights)
  const hazard = pickWeighted('hazard', planetSeed, 'pick', HAZARDS, config.hazardWeights)
  const resourceBias = pickWeighted('resource', planetSeed, 'pick', RESOURCE_BIASES, config.resourceWeights)
  const orbit = orbitDistance(config.orbitProfile, index, count, planetSeed)
  const habitability = habitabilityFor(biome, size, hazard, starClass, orbit)
  const satellites = buildSatellites(planetSeed, biome, template, config, index)
  return {
    index,
    biome,
    variant,
    size,
    hazard,
    habitability,
    homeworldEligible: isHomeworldEligible(biome, size, hazard, habitability),
    resourceBias,
    richness: Number((config.richness * (0.8 + hashUnit('richness', planetSeed) * 0.4)).toFixed(3)),
    orbitDistanceAu: orbit,
    satelliteCount: satellites.length,
    satellites,
    tags: [template.family, ...(variant === 'ancient' ? ['ancient'] : [])]
  }
}

const settlementFallback = (
  planets: PlanetProfile[],
  key: string,
  template: SystemTemplate,
  config: GenerationConfig,
  starClass: StarClass
): PlanetProfile[] => {
  if (!template.homeworldAllowed || planets.some(planet => planet.homeworldEligible)) return planets
  const eligibleBiomes = BIOMES.filter(
    biome => !['gas', 'lava', 'toxic'].includes(biome) && (config.biomeWeights[biome] ?? 0) > 0
  )
  const eligibleSizes = SIZES.filter(size => size !== 'tiny' && (config.sizeWeights[size] ?? 0) > 0)
  if (eligibleBiomes.length === 0 || eligibleSizes.length === 0) {
    throw new TemplateError('TEMPLATE_NOT_SETTLEABLE', '没有可用于母星兜底的地貌/尺寸权重')
  }
  const target = hashValue('homeworld-index', key) % planets.length
  const original = planets[target]!
  const biome = pickWeighted('homeworld-biome', key, target, eligibleBiomes, config.biomeWeights)
  const size = pickWeighted('homeworld-size', key, target, eligibleSizes, config.sizeWeights)
  const hazardWeights: Partial<Record<Hazard, number>> = {}
  for (const hazard of HAZARDS) {
    if (hazard !== 'extreme') hazardWeights[hazard] = config.hazardWeights[hazard] ?? 0
  }
  const hazard = pickWeighted('homeworld-hazard', key, target, HAZARDS, hazardWeights)
  const [zoneLow, zoneHigh] = STAR_ZONES[starClass]
  const orbit = Number(((zoneLow + zoneHigh) / 2).toFixed(4))
  const habitability = habitabilityFor(biome, size, hazard, starClass, orbit)
  if (!isHomeworldEligible(biome, size, hazard, habitability)) {
    // 兜底参数仍不达标时，使用最保守的合法组合；不伪造宜居值。
    const safeBiome: Biome = eligibleBiomes.includes('barren') ? 'barren' : eligibleBiomes[0]!
    const safeSize: SizeClass = eligibleSizes.includes('medium') ? 'medium' : eligibleSizes[0]!
    const safeHabitability = habitabilityFor(safeBiome, safeSize, 'none', starClass, orbit)
    if (!isHomeworldEligible(safeBiome, safeSize, 'none', safeHabitability)) {
      throw new TemplateError('TEMPLATE_NOT_SETTLEABLE', '母星兜底组合仍不可落户')
    }
    const safeSatellites = buildSatellites(
      hashHex('planet-seed', key, original.index),
      safeBiome,
      template,
      config,
      original.index
    )
    return planets.map(planet =>
      planet.index === original.index
        ? {
            ...planet,
            biome: safeBiome,
            size: safeSize,
            hazard: 'none',
            habitability: safeHabitability,
            homeworldEligible: true,
            orbitDistanceAu: orbit,
            satelliteCount: safeSatellites.length,
            satellites: safeSatellites
          }
        : planet
    )
  }
  const satellites = buildSatellites(
    hashHex('planet-seed', key, original.index),
    biome,
    template,
    config,
    original.index
  )
  return planets.map(planet =>
    planet.index === original.index
      ? {
          ...planet,
          biome,
          size,
          hazard,
          habitability,
          homeworldEligible: true,
          orbitDistanceAu: orbit,
          satelliteCount: satellites.length,
          satellites
        }
      : planet
  )
}

export const generateSystem = (
  parts: SystemKeyParts,
  template: SystemTemplate,
  overrides: Partial<GenerationConfig> = {}
): SystemRecord => {
  validateTemplate(template)
  const config = normalizeConfig(template, overrides)
  const hash = configHash(config)
  const key = buildGenerationKey(parts, config.templateId, template.version, hash)
  const starClass =
    config.starClass ?? pickWeighted('star-class', key, undefined, STAR_CLASSES, template.starClassWeights)
  const starCount = config.starCount
  const [lo, hi] = config.planetCount
  const planetCount = Math.max(5, Math.min(15, lo + (hashValue('planet-count', key) % (hi - lo + 1))))
  let planets = Array.from({ length: planetCount }, (_, offset) =>
    buildPlanet(offset + 1, key, template, config, starClass, planetCount)
  )
  planets = settlementFallback(planets, key, template, config, starClass)
  const seed = config.seed ?? hashHex('record-seed', key)
  const generationHash = sha256Hex(
    JSON.stringify({
      generationVersion: GENERATION_VERSION,
      starClass,
      starCount,
      planets: planets.map(planet => ({
        index: planet.index,
        biome: planet.biome,
        variant: planet.variant,
        size: planet.size,
        hazard: planet.hazard,
        habitability: planet.habitability,
        resourceBias: planet.resourceBias,
        orbitDistanceAu: planet.orbitDistanceAu,
        satellites: planet.satellites.map(satellite => ({
          index: satellite.index,
          type: satellite.type,
          size: satellite.size,
          resourceBias: satellite.resourceBias,
          orbitDistanceAu: satellite.orbitDistanceAu
        }))
      }))
    })
  )
  return {
    universeId: parts.universeId,
    region: parts.region,
    galaxy: parts.galaxy,
    system: parts.system,
    templateId: config.templateId,
    templateVersion: template.version,
    configHash: hash,
    generationVersion: GENERATION_VERSION,
    generationHash,
    starClass,
    starCount,
    seed,
    planetCount,
    planets,
    settlerCount: 0,
    status: 'active'
  }
}

/** 只给候选/预览用的轻量摘要，不写注册表。 */
export const summarizeSystem = (
  record: SystemRecord
): {
  habitability: number
  resourceDiversity: number
  danger: number
  satelliteCount: number
} => {
  const habitability = record.planets.reduce((sum, planet) => sum + planet.habitability, 0) / record.planetCount
  const resources = new Set(record.planets.map(planet => planet.resourceBias))
  const dangerScore: Record<Hazard, number> = { none: 0, low: 0.25, moderate: 0.5, high: 0.75, extreme: 1 }
  const danger = record.planets.reduce((sum, planet) => sum + dangerScore[planet.hazard], 0) / record.planetCount
  const satelliteCount = record.planets.reduce((sum, planet) => sum + planet.satelliteCount, 0)
  return {
    habitability: Number(habitability.toFixed(3)),
    resourceDiversity: resources.size,
    danger: Number(danger.toFixed(3)),
    satelliteCount
  }
}
