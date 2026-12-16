/**
 * 36 个内置恒星系模板（6 族 × 6）。
 *
 * 模板只提供权重与区间，不提供固定行星表。所有模板共享 05 的枚举。
 */
import type {
  Biome,
  GenerationConfig,
  Hazard,
  ResourceBias,
  SatelliteType,
  SizeClass,
  StarClass,
  SystemTemplate,
  TemplateFamily,
  Variant
} from './types'

const DEFAULT_STAR: Partial<Record<StarClass, number>> = {
  yellow: 52,
  red: 22,
  blue: 8,
  green: 12,
  white: 6
}

const DEFAULT_SIZE: Partial<Record<SizeClass, number>> = {
  tiny: 10,
  small: 28,
  medium: 44,
  large: 18
}

const DEFAULT_VARIANT: Partial<Record<Variant, number>> = {
  ringed: 12,
  tidallyLocked: 8,
  highGravity: 10,
  lowGravity: 10,
  ancient: 5
}

const DEFAULT_SATELLITE_TYPES: Partial<Record<SatelliteType, number>> = {
  rocky: 30,
  icy: 22,
  metallic: 16,
  volcanic: 10,
  ocean: 8,
  toxic: 6,
  carbon: 5,
  ruin: 3
}

const ALL_RESOURCES: ResourceBias[] = [
  'ironOre',
  'copperOre',
  'coal',
  'stone',
  'crudeOil',
  'water',
  'uraniumOre',
  'balanced'
]

const resourceWeights = (values: Partial<Record<ResourceBias, number>>): Partial<Record<ResourceBias, number>> => {
  const result: Partial<Record<ResourceBias, number>> = {}
  for (const resource of ALL_RESOURCES) result[resource] = values[resource] ?? 1
  return result
}

interface TemplateInput {
  id: string
  name: string
  family: TemplateFamily
  homeworldAllowed: boolean
  planetCount: SystemTemplate['planetCount']
  biomeWeights: Partial<Record<Biome, number>>
  resources: Partial<Record<ResourceBias, number>>
  hazards: Partial<Record<Hazard, number>>
  satelliteMax: 0 | 1 | 2
  orbitProfile?: SystemTemplate['orbitProfile']
  starCount?: 1 | 2
  starClassWeights?: Partial<Record<StarClass, number>>
  sizeWeights?: Partial<Record<SizeClass, number>>
  variantWeights?: Partial<Record<Variant, number>>
  satelliteTypeWeights?: Partial<Record<SatelliteType, number>>
  richness?: number
  habitabilityTarget?: number
}

const template = (input: TemplateInput): SystemTemplate => ({
  id: input.id,
  version: 1,
  name: input.name,
  family: input.family,
  description: `${input.name}：模板权重生成的恒星系，不是固定行星表`,
  homeworldAllowed: input.homeworldAllowed,
  planetCount: input.planetCount,
  starClassWeights: input.starClassWeights ?? { ...DEFAULT_STAR },
  starCount: input.starCount ?? 1,
  orbitProfile: input.orbitProfile ?? 'standard',
  biomeWeights: input.biomeWeights,
  resourceWeights: resourceWeights(input.resources),
  hazardWeights: input.hazards,
  sizeWeights: input.sizeWeights ?? { ...DEFAULT_SIZE },
  variantWeights: input.variantWeights ?? { ...DEFAULT_VARIANT },
  satelliteMax: input.satelliteMax,
  satelliteTypeWeights: input.satelliteTypeWeights ?? { ...DEFAULT_SATELLITE_TYPES },
  richness: input.richness ?? 1,
  habitabilityTarget: input.habitabilityTarget ?? 0.5
})

const MEDIUM: [number, number] = [9, 11]
const MANY: [number, number] = [12, 15]
const FEW: [number, number] = [5, 8]

export const BUILTIN_TEMPLATES: SystemTemplate[] = [
  // 温和宜居族
  template({
    id: 'temperate', name: '温和型', family: 'habitable', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { lush: 28, ocean: 22, rocky: 20, desert: 10, frozen: 8, barren: 8, crystal: 4 },
    resources: { balanced: 40, water: 20, stone: 15, ironOre: 10, copperOre: 5, coal: 5, crudeOil: 5 },
    hazards: { none: 35, low: 40, moderate: 20, high: 5 }, satelliteMax: 1, habitabilityTarget: 0.65
  }),
  template({
    id: 'garden', name: '花园型', family: 'habitable', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { lush: 42, ocean: 24, superEarth: 10, rocky: 10, frozen: 6, crystal: 4, desert: 4 },
    resources: { water: 25, stone: 20, balanced: 25, ironOre: 10, copperOre: 10, coal: 5, crudeOil: 5 },
    hazards: { none: 45, low: 40, moderate: 13, high: 2 }, satelliteMax: 2, habitabilityTarget: 0.75
  }),
  template({
    id: 'ocean', name: '海洋型', family: 'habitable', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { ocean: 40, lush: 20, frozen: 15, rocky: 10, toxic: 5, gas: 5, barren: 5 },
    resources: { water: 35, crudeOil: 20, stone: 15, balanced: 15, ironOre: 5, copperOre: 5, coal: 5 },
    hazards: { none: 30, low: 45, moderate: 20, high: 5 }, satelliteMax: 2, habitabilityTarget: 0.65
  }),
  template({
    id: 'archipelago', name: '群岛型', family: 'habitable', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { ocean: 34, lush: 20, rocky: 20, desert: 10, frozen: 8, toxic: 8 },
    resources: { water: 25, ironOre: 15, copperOre: 10, stone: 15, balanced: 20, coal: 5, crudeOil: 5, uraniumOre: 5 },
    hazards: { none: 25, low: 35, moderate: 30, high: 10 }, satelliteMax: 2, habitabilityTarget: 0.55
  }),
  template({
    id: 'plateau', name: '高原型', family: 'habitable', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { rocky: 32, desert: 24, lush: 12, frozen: 10, barren: 12, crystal: 6, superEarth: 4 },
    resources: { ironOre: 20, copperOre: 15, stone: 25, balanced: 20, coal: 8, water: 5, crudeOil: 4, uraniumOre: 3 },
    hazards: { none: 20, low: 35, moderate: 30, high: 15 }, satelliteMax: 1, habitabilityTarget: 0.5
  }),
  template({
    id: 'frontier', name: '边疆型', family: 'habitable', homeworldAllowed: true, planetCount: MANY,
    biomeWeights: { rocky: 30, desert: 22, frozen: 18, barren: 15, lush: 8, crystal: 4, radioactive: 3 },
    resources: { balanced: 30, ironOre: 18, copperOre: 12, stone: 15, coal: 10, water: 8, crudeOil: 5, uraniumOre: 2 },
    hazards: { none: 15, low: 30, moderate: 30, high: 20, extreme: 5 }, satelliteMax: 1, habitabilityTarget: 0.45
  }),

  // 矿产工业族
  template({
    id: 'richOre', name: '富矿型', family: 'mining', homeworldAllowed: true, planetCount: MANY,
    biomeWeights: { rocky: 36, barren: 22, desert: 14, frozen: 10, crystal: 8, lava: 5, toxic: 5 },
    resources: { ironOre: 30, copperOre: 25, stone: 15, balanced: 10, coal: 8, uraniumOre: 5, water: 4, crudeOil: 3 },
    hazards: { none: 10, low: 20, moderate: 35, high: 25, extreme: 10 }, satelliteMax: 2, richness: 1.35, habitabilityTarget: 0.4
  }),
  template({
    id: 'heavyMetal', name: '重金属型', family: 'mining', homeworldAllowed: true, planetCount: MANY,
    biomeWeights: { rocky: 30, lava: 20, barren: 20, radioactive: 10, crystal: 10, desert: 6, toxic: 4 },
    resources: { ironOre: 28, copperOre: 24, uraniumOre: 15, stone: 12, balanced: 8, coal: 6, water: 4, crudeOil: 3 },
    hazards: { none: 5, low: 15, moderate: 30, high: 30, extreme: 20 }, satelliteMax: 2, richness: 1.4, habitabilityTarget: 0.3
  }),
  template({
    id: 'rareMetal', name: '稀有金属型', family: 'mining', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { rocky: 28, crystal: 24, barren: 16, radioactive: 12, desert: 8, frozen: 8, toxic: 4 },
    resources: { uraniumOre: 28, ironOre: 20, copperOre: 15, stone: 12, balanced: 12, water: 3, coal: 2 },
    hazards: { none: 8, low: 20, moderate: 30, high: 27, extreme: 15 }, satelliteMax: 2, richness: 1.3, habitabilityTarget: 0.35
  }),
  template({
    id: 'coalBelt', name: '煤矿带', family: 'mining', homeworldAllowed: true, planetCount: MANY,
    biomeWeights: { rocky: 30, desert: 24, barren: 20, frozen: 10, lush: 6, toxic: 6, lava: 4 },
    resources: { coal: 32, crudeOil: 24, stone: 14, ironOre: 10, balanced: 10, copperOre: 5, water: 3, uraniumOre: 2 },
    hazards: { none: 12, low: 25, moderate: 35, high: 22, extreme: 6 }, satelliteMax: 1, richness: 1.2, habitabilityTarget: 0.4
  }),
  template({
    id: 'stoneQuarry', name: '石料型', family: 'mining', homeworldAllowed: true, planetCount: MANY,
    biomeWeights: { rocky: 40, barren: 22, desert: 16, frozen: 10, lush: 5, crystal: 4, toxic: 3 },
    resources: { stone: 38, ironOre: 20, copperOre: 10, balanced: 15, coal: 7, water: 5, uraniumOre: 3, crudeOil: 2 },
    hazards: { none: 25, low: 35, moderate: 25, high: 12, extreme: 3 }, satelliteMax: 1, richness: 1.15, habitabilityTarget: 0.5
  }),
  template({
    id: 'rustBelt', name: '锈蚀带', family: 'mining', homeworldAllowed: true, planetCount: MANY,
    biomeWeights: { barren: 30, rocky: 26, toxic: 16, desert: 12, lava: 6, frozen: 6, radioactive: 4 },
    resources: { ironOre: 30, copperOre: 20, crudeOil: 14, balanced: 12, stone: 10, coal: 7, water: 4, uraniumOre: 3 },
    hazards: { none: 5, low: 15, moderate: 30, high: 35, extreme: 15 }, satelliteMax: 2, richness: 1.25, habitabilityTarget: 0.3
  }),

  // 能源族
  template({
    id: 'stellar', name: '恒星级', family: 'energy', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { desert: 28, rocky: 24, barren: 18, lava: 8, crystal: 8, frozen: 6, radioactive: 8 },
    resources: { stone: 22, ironOre: 18, balanced: 20, copperOre: 10, uraniumOre: 10, coal: 8, water: 6, crudeOil: 6 },
    hazards: { none: 8, low: 20, moderate: 32, high: 28, extreme: 12 }, satelliteMax: 1,
    starClassWeights: { yellow: 20, red: 10, blue: 40, green: 15, white: 15 }, habitabilityTarget: 0.4
  }),
  template({
    id: 'geothermal', name: '地热型', family: 'energy', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { lava: 26, rocky: 28, frozen: 12, barren: 10, desert: 8, toxic: 8, crystal: 8 },
    resources: { stone: 24, ironOre: 18, copperOre: 12, balanced: 16, coal: 10, water: 8, uraniumOre: 6, crudeOil: 6 },
    hazards: { none: 6, low: 16, moderate: 30, high: 32, extreme: 16 }, satelliteMax: 2,
    starClassWeights: { yellow: 35, red: 30, blue: 5, green: 15, white: 15 }, habitabilityTarget: 0.35
  }),
  template({
    id: 'tidal', name: '潮汐型', family: 'energy', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { ocean: 30, frozen: 22, rocky: 20, lush: 8, desert: 8, toxic: 6, barren: 6 },
    resources: { water: 30, stone: 18, balanced: 18, ironOre: 10, copperOre: 8, coal: 6, crudeOil: 5, uraniumOre: 5 },
    hazards: { none: 15, low: 30, moderate: 30, high: 20, extreme: 5 }, satelliteMax: 2, habitabilityTarget: 0.55
  }),
  template({
    id: 'nuclear', name: '核能型', family: 'energy', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { rocky: 28, barren: 20, crystal: 18, radioactive: 18, lava: 6, desert: 6, frozen: 4 },
    resources: { uraniumOre: 34, ironOre: 16, copperOre: 10, stone: 12, balanced: 12, coal: 6, water: 5, crudeOil: 5 },
    hazards: { none: 4, low: 10, moderate: 24, high: 34, extreme: 28 }, satelliteMax: 1, richness: 1.3, habitabilityTarget: 0.3
  }),
  template({
    id: 'storm', name: '风暴型', family: 'energy', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { ocean: 26, desert: 22, gas: 18, rocky: 12, frozen: 10, toxic: 6, barren: 6 },
    resources: { water: 22, crudeOil: 20, balanced: 18, stone: 14, ironOre: 8, copperOre: 6, coal: 6, uraniumOre: 6 },
    hazards: { none: 4, low: 12, moderate: 28, high: 34, extreme: 22 }, satelliteMax: 2,
    starClassWeights: { yellow: 25, red: 10, blue: 35, green: 15, white: 15 }, habitabilityTarget: 0.4
  }),
  template({
    id: 'iceGeyser', name: '冰泉型', family: 'energy', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { frozen: 36, ocean: 18, rocky: 14, barren: 10, toxic: 6, crystal: 6, desert: 6, gas: 4 },
    resources: { water: 32, stone: 18, balanced: 16, ironOre: 10, copperOre: 8, coal: 6, uraniumOre: 5, crudeOil: 5 },
    hazards: { none: 10, low: 25, moderate: 32, high: 25, extreme: 8 }, satelliteMax: 2,
    starClassWeights: { yellow: 20, red: 25, blue: 5, green: 20, white: 30 }, habitabilityTarget: 0.45
  }),

  // 寒冷冰族
  template({
    id: 'cold', name: '寒冷型', family: 'cold', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { frozen: 34, rocky: 22, barren: 14, ocean: 8, lush: 4, crystal: 8, toxic: 5, gas: 5 },
    resources: { water: 26, balanced: 22, stone: 16, ironOre: 12, copperOre: 8, coal: 6, uraniumOre: 5, crudeOil: 5 },
    hazards: { none: 12, low: 28, moderate: 32, high: 22, extreme: 6 }, satelliteMax: 2,
    starClassWeights: { yellow: 20, red: 35, blue: 5, green: 15, white: 25 }, habitabilityTarget: 0.5
  }),
  template({
    id: 'frozen', name: '冰封型', family: 'cold', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { frozen: 42, rocky: 18, barren: 14, ocean: 8, toxic: 6, crystal: 6, gas: 6 },
    resources: { water: 32, stone: 20, balanced: 16, ironOre: 10, copperOre: 6, coal: 6, uraniumOre: 5, crudeOil: 5 },
    hazards: { none: 8, low: 22, moderate: 30, high: 28, extreme: 12 }, satelliteMax: 2,
    starClassWeights: { yellow: 15, red: 30, blue: 5, green: 15, white: 35 }, habitabilityTarget: 0.42
  }),
  template({
    id: 'subglacial', name: '冰下海型', family: 'cold', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { frozen: 32, ocean: 24, rocky: 14, barren: 10, lush: 5, crystal: 5, toxic: 5, gas: 5 },
    resources: { water: 34, crudeOil: 14, stone: 16, balanced: 14, ironOre: 8, copperOre: 6, coal: 4, uraniumOre: 4 },
    hazards: { none: 12, low: 30, moderate: 32, high: 20, extreme: 6 }, satelliteMax: 2, habitabilityTarget: 0.55
  }),
  template({
    id: 'polar', name: '极地型', family: 'cold', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { frozen: 36, barren: 20, rocky: 20, ocean: 8, desert: 5, crystal: 5, toxic: 3, gas: 3 },
    resources: { water: 28, coal: 18, stone: 18, balanced: 16, ironOre: 8, copperOre: 5, uraniumOre: 4, crudeOil: 3 },
    hazards: { none: 10, low: 26, moderate: 32, high: 24, extreme: 8 }, satelliteMax: 1,
    starClassWeights: { yellow: 15, red: 25, blue: 5, green: 15, white: 40 }, habitabilityTarget: 0.48
  }),
  template({
    id: 'permafrost', name: '永冻型', family: 'cold', homeworldAllowed: true, planetCount: MANY,
    biomeWeights: { frozen: 34, barren: 24, rocky: 18, desert: 6, toxic: 6, crystal: 5, gas: 4, ocean: 3 },
    resources: { coal: 24, crudeOil: 20, water: 20, stone: 14, balanced: 12, ironOre: 5, copperOre: 3, uraniumOre: 2 },
    hazards: { none: 8, low: 20, moderate: 32, high: 28, extreme: 12 }, satelliteMax: 2, richness: 1.2, habitabilityTarget: 0.4
  }),
  template({
    id: 'cometBelt', name: '彗星带', family: 'cold', homeworldAllowed: false, planetCount: MANY,
    biomeWeights: { frozen: 32, barren: 24, rocky: 20, crystal: 8, gas: 8, toxic: 8 },
    resources: { water: 30, stone: 20, balanced: 14, ironOre: 10, copperOre: 8, coal: 6, uraniumOre: 6, crudeOil: 6 },
    hazards: { none: 4, low: 12, moderate: 26, high: 34, extreme: 24 }, satelliteMax: 2, richness: 1.4,
    starClassWeights: { yellow: 15, red: 35, blue: 5, green: 15, white: 30 }, habitabilityTarget: 0.2
  }),

  // 化工火山族
  template({
    id: 'chemical', name: '化工型', family: 'chemical', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { barren: 28, toxic: 22, rocky: 20, desert: 10, frozen: 8, lava: 6, crystal: 6 },
    resources: { crudeOil: 26, coal: 20, water: 18, balanced: 12, stone: 10, ironOre: 6, copperOre: 4, uraniumOre: 4 },
    hazards: { none: 4, low: 12, moderate: 26, high: 34, extreme: 24 }, satelliteMax: 2, richness: 1.2, habitabilityTarget: 0.3
  }),
  template({
    id: 'toxic', name: '毒气型', family: 'chemical', homeworldAllowed: false, planetCount: MEDIUM,
    biomeWeights: { toxic: 40, barren: 22, rocky: 16, lava: 8, crystal: 6, radioactive: 8 },
    resources: { crudeOil: 28, uraniumOre: 20, copperOre: 14, stone: 12, balanced: 10, coal: 6, water: 5, ironOre: 5 },
    hazards: { none: 2, low: 6, moderate: 18, high: 30, extreme: 44 }, satelliteMax: 1, richness: 1.35, habitabilityTarget: 0.1
  }),
  template({
    id: 'corrosive', name: '腐蚀型', family: 'chemical', homeworldAllowed: false, planetCount: MEDIUM,
    biomeWeights: { toxic: 42, barren: 22, rocky: 14, crystal: 8, lava: 8, radioactive: 6 },
    resources: { copperOre: 24, uraniumOre: 20, crudeOil: 18, stone: 12, balanced: 10, ironOre: 6, coal: 5, water: 5 },
    hazards: { none: 2, low: 5, moderate: 18, high: 30, extreme: 45 }, satelliteMax: 1, richness: 1.4, habitabilityTarget: 0.08
  }),
  template({
    id: 'volcanic', name: '火山型', family: 'chemical', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { lava: 34, rocky: 26, barren: 14, desert: 8, toxic: 8, crystal: 6, frozen: 4 },
    resources: { ironOre: 28, copperOre: 22, stone: 16, balanced: 12, coal: 8, uraniumOre: 6, water: 4, crudeOil: 4 },
    hazards: { none: 2, low: 8, moderate: 22, high: 38, extreme: 30 }, satelliteMax: 2, richness: 1.35, habitabilityTarget: 0.2
  }),
  template({
    id: 'lava', name: '熔岩型', family: 'chemical', homeworldAllowed: false, planetCount: MEDIUM,
    biomeWeights: { lava: 52, rocky: 20, barren: 12, toxic: 10, radioactive: 8 },
    resources: { ironOre: 30, copperOre: 24, stone: 14, uraniumOre: 10, balanced: 8, coal: 6, water: 4, crudeOil: 4 },
    hazards: { none: 1, low: 4, moderate: 15, high: 32, extreme: 48 }, satelliteMax: 1, richness: 1.45, habitabilityTarget: 0.05
  }),
  template({
    id: 'sulfur', name: '硫磺型', family: 'chemical', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { lava: 24, toxic: 22, barren: 20, rocky: 18, crystal: 8, desert: 8 },
    resources: { crudeOil: 24, copperOre: 20, stone: 16, balanced: 12, ironOre: 8, coal: 8, water: 6, uraniumOre: 6 },
    hazards: { none: 3, low: 10, moderate: 24, high: 36, extreme: 27 }, satelliteMax: 1, richness: 1.3, habitabilityTarget: 0.22
  }),

  // 特殊探索族
  template({
    id: 'nearOrbit', name: '近轨道探索型', family: 'exotic', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { rocky: 32, barren: 22, desert: 18, lava: 8, crystal: 8, frozen: 6, radioactive: 6 },
    resources: { ironOre: 22, stone: 20, balanced: 20, copperOre: 12, uraniumOre: 10, coal: 6, water: 5, crudeOil: 5 },
    hazards: { none: 8, low: 20, moderate: 30, high: 28, extreme: 14 }, satelliteMax: 1,
    orbitProfile: 'compact', starClassWeights: { yellow: 25, red: 10, blue: 30, green: 15, white: 20 }, habitabilityTarget: 0.4
  }),
  template({
    id: 'farOrbit', name: '远轨道型', family: 'exotic', homeworldAllowed: true, planetCount: FEW,
    biomeWeights: { frozen: 32, barren: 24, gas: 14, rocky: 14, crystal: 8, toxic: 4, desert: 4 },
    resources: { water: 24, balanced: 18, stone: 14, ironOre: 8, copperOre: 6, uraniumOre: 8, coal: 8 },
    hazards: { none: 6, low: 16, moderate: 28, high: 30, extreme: 20 }, satelliteMax: 2,
    orbitProfile: 'wide', starClassWeights: { yellow: 15, red: 30, blue: 5, green: 15, white: 35 }, habitabilityTarget: 0.35
  }),
  template({
    id: 'binary', name: '双星型', family: 'exotic', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { rocky: 28, desert: 22, frozen: 18, barren: 12, crystal: 8, lush: 6, toxic: 6 },
    resources: { balanced: 28, ironOre: 16, copperOre: 12, stone: 14, water: 10, coal: 8, uraniumOre: 6, crudeOil: 6 },
    hazards: { none: 8, low: 20, moderate: 30, high: 28, extreme: 14 }, satelliteMax: 2, starCount: 2,
    orbitProfile: 'eccentric', habitabilityTarget: 0.45
  }),
  template({
    id: 'ringBelt', name: '环带型', family: 'exotic', homeworldAllowed: true, planetCount: MEDIUM,
    biomeWeights: { gas: 24, rocky: 22, frozen: 16, barren: 12, crystal: 10, desert: 8, ocean: 8 },
    resources: { water: 22, crudeOil: 20, balanced: 18, stone: 14, ironOre: 8, copperOre: 6, coal: 6, uraniumOre: 6 },
    hazards: { none: 8, low: 22, moderate: 32, high: 26, extreme: 12 }, satelliteMax: 2, habitabilityTarget: 0.4
  }),
  template({
    id: 'relic', name: '遗迹型', family: 'exotic', homeworldAllowed: true, planetCount: FEW,
    biomeWeights: { barren: 30, crystal: 24, rocky: 20, radioactive: 10, frozen: 8, desert: 8 },
    resources: { uraniumOre: 28, stone: 18, balanced: 16, ironOre: 8, copperOre: 6, water: 5, coal: 5 },
    hazards: { none: 4, low: 12, moderate: 24, high: 32, extreme: 28 }, satelliteMax: 2, richness: 1.25, habitabilityTarget: 0.3
  }),
  template({
    id: 'gasGiant', name: '气态巨行星型', family: 'exotic', homeworldAllowed: false, planetCount: FEW,
    biomeWeights: { gas: 44, frozen: 18, barren: 16, rocky: 10, ocean: 6, toxic: 6 },
    resources: { crudeOil: 30, water: 24, balanced: 14, stone: 10, ironOre: 6, copperOre: 6, coal: 5, uraniumOre: 5 },
    hazards: { none: 2, low: 8, moderate: 20, high: 34, extreme: 36 }, satelliteMax: 2, richness: 1.3, habitabilityTarget: 0.1
  })
]

export const TEMPLATE_IDS = BUILTIN_TEMPLATES.map(template => template.id)

export const getTemplate = (id: string): SystemTemplate | undefined =>
  BUILTIN_TEMPLATES.find(template => template.id === id)

export const isBuiltinTemplate = (id: string): boolean => BUILTIN_TEMPLATES.some(template => template.id === id)

export const listHomeworldTemplates = (): SystemTemplate[] =>
  BUILTIN_TEMPLATES.filter(template => template.homeworldAllowed)

export const defaultGenerationConfig = (template: SystemTemplate): GenerationConfig => ({
  templateId: template.id,
  starClass: undefined,
  starCount: template.starCount,
  planetCount: Array.isArray(template.planetCount) ? [...template.planetCount] : [template.planetCount, template.planetCount],
  orbitProfile: template.orbitProfile,
  biomeWeights: { ...template.biomeWeights },
  resourceWeights: { ...template.resourceWeights },
  hazardWeights: { ...template.hazardWeights },
  sizeWeights: { ...template.sizeWeights },
  variantWeights: { ...template.variantWeights },
  satelliteMax: template.satelliteMax,
  satelliteTypeWeights: { ...template.satelliteTypeWeights },
  richness: template.richness,
  habitabilityTarget: template.habitabilityTarget,
  seed: undefined
})