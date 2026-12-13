/* ============================================================
   data · 真实星图母星（16 星区 × 64 恒星系 × 10 轨道）
   ============================================================ */

import { GALAXY_CONFIG, regionOfGalaxy } from '@/config/galaxyConfig'
import { generateRegionName } from '@/logic/nameGenerator'
import {
  HOMEWORLD_CYCLE,
  HOMEWORLD_ORBIT_COUNT,
  ORBIT_ROMAN,
  homeworldCodeOf,
  homeworldLabelOf,
  homeworldLayout,
  homeworldProfileOf,
  homeworldSystemOf
} from '@/logic/homeworld'
import type { Biome, PlanetProfile, RegionLayout, StarSystem } from '@/types/galaxy'
import type { ArrivalPlanetType, HomeworldSelection } from '@/core/protocol'

export interface HomeworldDraft {
  galaxy: number
  system: number
  orbit: number
  planet: ArrivalPlanetType
  label?: string
}

export const BIOME_META: Record<
  ArrivalPlanetType,
  { id: ArrivalPlanetType; name: string; en: string; code: string; desc: string; tags: string[]; scene: string }
> = {
  lush: {
    id: 'lush',
    name: '乐土',
    en: 'LUSH',
    code: 'M-01',
    desc: '大气稳定、液态水充足，陆棚与海洋交错。适合长期定居，也适合从农业开始搭建第一条产业链。',
    tags: ['宜居', '有机圈', '温和'],
    scene: 'verdant'
  },
  ocean: {
    id: 'ocean',
    name: '海洋',
    en: 'OCEAN',
    code: 'O-02',
    desc: '全球性海洋覆盖，岛链是稀缺陆地。生物圈丰度极高，重氢与有机质在深海富集。',
    tags: ['海洋', '生物', '孤立'],
    scene: 'pelagic'
  },
  desert: {
    id: 'desert',
    name: '沙漠',
    en: 'DESERT',
    code: 'D-03',
    desc: '强辐射与尘暴塑造的赤色荒原，浅层金属矿脉裸露在地表。昼夜温差是唯一的常数。',
    tags: ['干旱', '矿脉', '温差'],
    scene: 'arid'
  },
  frozen: {
    id: 'frozen',
    name: '冰封',
    en: 'FROZEN',
    code: 'I-04',
    desc: '永冻地表之下存在液态海洋，冰层中封存高纯度重氢。寂静、稳定，适合长周期研究站。',
    tags: ['低温', '地下水', '稳定'],
    scene: 'cryo'
  },
  lava: {
    id: 'lava',
    name: '熔岩',
    en: 'LAVA',
    code: 'V-05',
    desc: '活跃火山带提供近乎无限的地热，也带来持续的地壳风险。这里没有平静的夜晚。',
    tags: ['高热', '地热', '危险'],
    scene: 'volcanic'
  },
  gas: {
    id: 'gas',
    name: '气态',
    en: 'GAS GIANT',
    code: 'G-06',
    desc: '没有固体表面。轨道浮空城与气体采集站是唯一落脚点，燃料与能源储备惊人。',
    tags: ['气态', '浮空', '燃料'],
    scene: 'gas'
  },
  toxic: {
    id: 'toxic',
    name: '毒气',
    en: 'TOXIC',
    code: 'T-07',
    desc: '酸性大气与化合盆地交替，地下化学反应持续生成复杂烃类。防护等级决定生存时间。',
    tags: ['腐蚀', '化合', '化工'],
    scene: 'crystal'
  },
  rocky: {
    id: 'rocky',
    name: '岩石',
    en: 'ROCKY',
    code: 'R-08',
    desc: '没有大气的岩石世界，撞击坑深处暴露着致密金属矿层。环境严酷，但矿脉极近地表。',
    tags: ['岩石', '矿脉', '无大气'],
    scene: 'relic'
  },
  barren: {
    id: 'barren',
    name: '贫瘠',
    en: 'BARREN',
    code: 'B-09',
    desc: '近乎死寂的荒原，地质活动早已停止。适合低维护的采矿前哨，不适合大规模定居。',
    tags: ['荒芜', '稳定', '低维护'],
    scene: 'cryo'
  }
}

export const STAR_CLASS_CN: Record<string, string> = {
  yellow: '黄矮星',
  red: '红矮星',
  blue: '蓝巨星',
  green: '绿星',
  white: '白矮星'
}

export const ECONOMY_CN: Record<string, string> = {
  mining: '矿业',
  industrial: '工业',
  tech: '科技',
  trade: '贸易',
  agriculture: '农业',
  military: '军事'
}

export const HAZARD_CN: Record<string, string> = {
  none: '无',
  storm: '风暴',
  radiation: '辐射',
  extremeCold: '极寒',
  extremeHeat: '极热'
}

export const RESOURCE_BIAS_CN: Record<string, string> = {
  metal: '矿产',
  crystal: '晶体',
  deuterium: '重氢',
  balanced: '均衡',
  darkMatter: '暗物质'
}

export const SIZE_CN: Record<number, string> = { 1: '小型', 2: '中型', 3: '大型' }

const LAYOUT = homeworldLayout()

export interface HomeworldRegion extends RegionLayout {
  name: string
  code: string
  dangerCounts: { low: number; medium: number; high: number }
}

export const HOMEWORLD_REGIONS: HomeworldRegion[] = LAYOUT.regions.map(region => {
  const dangerCounts = { low: 0, medium: 0, high: 0 }
  for (const system of region.systems) {
    if (system.danger === 1) dangerCounts.low += 1
    else if (system.danger === 2) dangerCounts.medium += 1
    else dangerCounts.high += 1
  }
  return {
    ...region,
    name: generateRegionName(region.region),
    code: `G-${String(region.region).padStart(2, '0')}`,
    dangerCounts
  }
})

export const homeworldRegion = (region: number): HomeworldRegion =>
  HOMEWORLD_REGIONS.find(item => item.region === region) ?? HOMEWORLD_REGIONS[0]!

export const regionSystems = (region: number): StarSystem[] => homeworldRegion(region).systems

export const systemById = (region: number, system: number): StarSystem | undefined =>
  regionSystems(region).find(item => item.index === system)

export const orbitProfile = (region: number, system: number, orbit: number): PlanetProfile =>
  homeworldProfileOf(
    { galaxy: (HOMEWORLD_CYCLE - 1) * GALAXY_CONFIG.REGIONS_PER_CYCLE + region, system, orbit },
    LAYOUT.seed,
    HOMEWORLD_CYCLE
  )

export const orbitBiome = (region: number, system: number, orbit: number): ArrivalPlanetType =>
  orbitProfile(region, system, orbit).biome

export const sceneTypeOfBiome = (biome: ArrivalPlanetType): string => BIOME_META[biome]?.scene ?? 'verdant'

const pickDefault = (): HomeworldDraft => {
  for (const region of HOMEWORLD_REGIONS) {
    for (const system of region.systems) {
      if (system.danger !== 1) continue
      for (let orbit = 1; orbit <= HOMEWORLD_ORBIT_COUNT; orbit += 1) {
        const profile = orbitProfile(region.region, system.index, orbit)
        if (profile.biome === 'lush' && profile.sizeClass >= 2) {
          return { galaxy: region.region, system: system.index, orbit, planet: profile.biome }
        }
      }
    }
  }
  const region = HOMEWORLD_REGIONS[0]!
  const system = region.systems.find(item => item.danger === 1) ?? region.systems[0]!
  const orbit = 3
  return {
    galaxy: region.region,
    system: system.index,
    orbit,
    planet: orbitBiome(region.region, system.index, orbit)
  }
}

export const DEFAULT_HOMEWORLD: HomeworldDraft = (() => {
  const draft = pickDefault()
  draft.label = homeworldLabelOf({
    galaxy: draft.galaxy,
    system: draft.system,
    orbit: draft.orbit,
    planetType: draft.planet
  })
  return draft
})()

export function defaultHomeworld(): HomeworldDraft {
  return { ...DEFAULT_HOMEWORLD }
}

/** 随机选一颗“可落脚”的母星：优先低危险恒星系与非气态轨道 */
export function randomHomeworld(): HomeworldDraft {
  const candidates: HomeworldDraft[] = []
  for (const region of HOMEWORLD_REGIONS) {
    for (const system of region.systems) {
      if (system.danger !== 1) continue
      for (let orbit = 1; orbit <= HOMEWORLD_ORBIT_COUNT; orbit += 1) {
        const profile = orbitProfile(region.region, system.index, orbit)
        if (profile.biome === 'gas') continue
        if (profile.biome === 'lush' || profile.biome === 'ocean' || profile.biome === 'desert') {
          candidates.push({ galaxy: region.region, system: system.index, orbit, planet: profile.biome })
        }
      }
    }
  }
  const pool = candidates.length
    ? candidates
    : HOMEWORLD_REGIONS.flatMap(region =>
        region.systems.slice(0, 4).map(system => {
          const orbit = 3
          return { galaxy: region.region, system: system.index, orbit, planet: orbitBiome(region.region, system.index, orbit) }
        })
      )
  const picked = pool[Math.floor(Math.random() * pool.length)]!
  return {
    ...picked,
    label: homeworldLabelOf({
      galaxy: picked.galaxy,
      system: picked.system,
      orbit: picked.orbit,
      planetType: picked.planet
    })
  }
}

/** 入口草稿（数字坐标 + 真实地貌）→ 协议选择 */
export const toHomeworldSelection = (homeworld: HomeworldDraft | HomeworldSelection): HomeworldSelection => {
  const galaxy = Number(homeworld.galaxy) || 1
  const system = Number(homeworld.system) || 1
  const orbit = Number(homeworld.orbit) || 1
  const planetType = (('planet' in homeworld ? homeworld.planet : homeworld.planetType) ||
    'lush') as ArrivalPlanetType
  const selection: HomeworldSelection = { galaxy, system, orbit, planetType }
  return { ...selection, label: homeworld.label || homeworldLabelOf(selection, LAYOUT, HOMEWORLD_CYCLE) }
}

/** 协议选择 → 入口草稿 */
export const fromHomeworldSelection = (homeworld: HomeworldSelection): HomeworldDraft => ({
  galaxy: homeworld.galaxy,
  system: homeworld.system,
  orbit: homeworld.orbit,
  planet: homeworld.planetType,
  label: homeworld.label
})

export interface HomeworldInfo {
  galaxy: HomeworldRegion & { en: string }
  system: StarSystem & { code: string; starLabel: string; economyLabel: string; dangerLabel: string; wealthLabel: string }
  orbit: { id: number; orbit: number; roman: string; name: string; dist: string; profile: PlanetProfile }
  planet: { id: ArrivalPlanetType; name: string; en: string; code: string; desc: string; tags: string[]; scene: string }
  planetType: ArrivalPlanetType
  planetName: string
  name: string
  label: string
  code: string
  coords: string[]
  orbitIndex: number
  profile: PlanetProfile
  sceneType: string
}

export function homeworldInfo(homeworld: HomeworldDraft | HomeworldSelection | null | undefined): HomeworldInfo {
  const selection = toHomeworldSelection(homeworld || DEFAULT_HOMEWORLD)
  const region = homeworldRegion(regionOfGalaxy(selection.galaxy))
  const layoutSystem = homeworldSystemOf(selection, LAYOUT, HOMEWORLD_CYCLE)
  const system = layoutSystem ?? region.systems[0]!
  const profile = homeworldProfileOf(selection, LAYOUT.seed, HOMEWORLD_CYCLE)
  const biome = profile.biome
  const planet = BIOME_META[biome] ?? BIOME_META.lush
  const roman = ORBIT_ROMAN[selection.orbit - 1] ?? String(selection.orbit)
  const label = selection.label?.trim() || homeworldLabelOf({ ...selection, planetType: biome }, LAYOUT, HOMEWORLD_CYCLE)
  const regionInfo = { ...region, en: `SECTOR ${String(region.region).padStart(2, '0')}` }
  const systemInfo = {
    ...system,
    code: `S-${String(system.index).padStart(2, '0')}`,
    starLabel: STAR_CLASS_CN[system.starClass] ?? system.starClass,
    economyLabel: ECONOMY_CN[system.economy] ?? system.economy,
    dangerLabel: system.danger === 1 ? '低' : system.danger === 2 ? '中' : '高',
    wealthLabel: ['I', 'II', 'III'][system.wealth - 1] ?? String(system.wealth)
  }
  return {
    galaxy: regionInfo,
    system: systemInfo,
    orbit: {
      id: selection.orbit,
      orbit: selection.orbit,
      roman,
      name: roman,
      dist: `${profile.orbitDistance} · 第 ${selection.orbit} 轨道`,
      profile
    },
    planet,
    planetType: biome,
    planetName: `${planet.name}·${system.name}`,
    name: label,
    label,
    code: homeworldCodeOf(selection),
    coords: [`G-${String(region.region).padStart(2, '0')}`, systemInfo.code, `P-${String(selection.orbit).padStart(2, '0')}`, planet.code],
    orbitIndex: selection.orbit - 1,
    profile,
    sceneType: sceneTypeOfBiome(biome)
  }
}

/** 兼容旧调用：只取展示名 */
export const homeworldName = (homeworld: HomeworldDraft | HomeworldSelection | null | undefined): string =>
  homeworldInfo(homeworld).name

export const BIOME_ORDER: ArrivalPlanetType[] = [
  'lush',
  'ocean',
  'desert',
  'frozen',
  'rocky',
  'lava',
  'toxic',
  'gas',
  'barren'
]

export const BIOME_BIAS: Record<Biome, string> = {
  lush: '均衡',
  rocky: '矿产',
  ocean: '重氢',
  desert: '矿产',
  frozen: '晶体',
  toxic: '暗物质',
  lava: '晶体',
  gas: '重氢',
  barren: '矿产'
}
