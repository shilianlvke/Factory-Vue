import abyssOreImage from '@/assets/planets/abyss-ore.webp'
import amberDunesImage from '@/assets/planets/amber-dunes.webp'
import ashQuarryImage from '@/assets/planets/ash-quarry.webp'
import auroraCoreImage from '@/assets/planets/aurora-core.webp'
import emberRiftImage from '@/assets/planets/ember-rift.webp'
import glacierDeepImage from '@/assets/planets/glacier-deep.webp'
import harvestFieldImage from '@/assets/planets/harvest-field.webp'
import homeworldVerdantImage from '@/assets/planets/homeworld-verdant.webp'
import mossMarshImage from '@/assets/planets/moss-marsh.webp'
import paleFreezeImage from '@/assets/planets/pale-freeze.webp'
import ringedRelicImage from '@/assets/planets/ringed-relic.webp'
import rustCanyonImage from '@/assets/planets/rust-canyon.webp'
import silverMoonImage from '@/assets/planets/silver-moon.webp'
import starAzureImage from '@/assets/planets/star-azure.webp'
import starGoldImage from '@/assets/planets/star-gold.webp'
import stormGasImage from '@/assets/planets/storm-gas.webp'
import verdantCrystalImage from '@/assets/planets/verdant-crystal.webp'
import violetBasinImage from '@/assets/planets/violet-basin.webp'
import voidTideImage from '@/assets/planets/void-tide.webp'

/**
 * 星球视觉目录：全部图片来自 `space/starmap icons` 中文件名带 MIT 的素材。
 * 仓库内文件已统一改为自定义命名；色值与资源倾向由图片主色调归纳，
 * 仅用于界面表达，不改变既有星系生成规则。
 */

export type PlanetResourceKey = 'metal' | 'oil' | 'crystal' | 'organic' | 'ice' | 'energy' | 'rare' | 'darkMatter'

export interface PlanetTrait {
  key: PlanetResourceKey
  value: number
}

export interface PlanetVisual {
  id: string
  label: string
  biome: string
  image: string
  accent: string
  secondary: string
  description: string
  traits: PlanetTrait[]
}

export interface ResourceMeta {
  key: PlanetResourceKey
  labelKey: string
  color: string
}

export const RESOURCE_META: Record<PlanetResourceKey, ResourceMeta> = {
  metal: { key: 'metal', labelKey: 'galaxyResources.metal', color: '#e6b566' },
  oil: { key: 'oil', labelKey: 'galaxyResources.oil', color: '#e07a58' },
  crystal: { key: 'crystal', labelKey: 'galaxyResources.crystal', color: '#6fe3de' },
  organic: { key: 'organic', labelKey: 'galaxyResources.organic', color: '#91db72' },
  ice: { key: 'ice', labelKey: 'galaxyResources.ice', color: '#90c9ff' },
  energy: { key: 'energy', labelKey: 'galaxyResources.energy', color: '#f5d36b' },
  rare: { key: 'rare', labelKey: 'galaxyResources.rare', color: '#e78bfa' },
  darkMatter: { key: 'darkMatter', labelKey: 'galaxyResources.darkMatter', color: '#b795ff' }
}

export const RESOURCE_ORDER: PlanetResourceKey[] = [
  'metal',
  'oil',
  'crystal',
  'organic',
  'ice',
  'energy',
  'rare',
  'darkMatter'
]

const trait = (key: PlanetResourceKey, value: number): PlanetTrait => ({ key, value })

export const PLANET_VISUALS: PlanetVisual[] = [
  {
    id: 'amber-dunes',
    label: '金砂荒星',
    biome: '金色荒漠',
    image: amberDunesImage,
    accent: '#e0a45d',
    secondary: '#7a4e2a',
    description: '被恒星风打磨出的金色沙海，浅层矿脉裸露在环形山脊。',
    traits: [trait('metal', 86), trait('oil', 42), trait('crystal', 28)]
  },
  {
    id: 'ember-rift',
    label: '赤烬裂星',
    biome: '熔岩裂谷',
    image: emberRiftImage,
    accent: '#e56b4a',
    secondary: '#f0a15b',
    description: '地壳裂缝中翻涌着高温烃类，暗红熔岩与焦黑岩层交错。',
    traits: [trait('oil', 92), trait('metal', 54), trait('energy', 47)]
  },
  {
    id: 'moss-marsh',
    label: '苔沼星',
    biome: '苔原沼泽',
    image: mossMarshImage,
    accent: '#9aac83',
    secondary: '#5a5d4e',
    description: '潮湿的苔原覆盖古老沉积层，有机质在浅海泥沼中缓慢富集。',
    traits: [trait('organic', 88), trait('crystal', 40), trait('oil', 36)]
  },
  {
    id: 'verdant-crystal',
    label: '翠晶高地',
    biome: '晶簇高地',
    image: verdantCrystalImage,
    accent: '#a9c77d',
    secondary: '#4f7c74',
    description: '橄榄色晶簇沿断层生长，地表中空，回响着压电嗡鸣。',
    traits: [trait('crystal', 89), trait('rare', 58), trait('organic', 46)]
  },
  {
    id: 'abyss-ore',
    label: '深蓝矿海',
    biome: '深蓝矿海',
    image: abyssOreImage,
    accent: '#4fc3f7',
    secondary: '#1d4ed8',
    description: '深蓝色海洋之下埋藏着高密度稀有金属，潮汐带着微弱电流。',
    traits: [trait('rare', 93), trait('crystal', 66), trait('metal', 48)]
  },
  {
    id: 'harvest-field',
    label: '丰饶农原',
    biome: '黄绿农原',
    image: harvestFieldImage,
    accent: '#d6b44c',
    secondary: '#7f8f4a',
    description: '恒星光被厚重大气散射成金色，广阔农原拥有惊人的生物量。',
    traits: [trait('organic', 91), trait('energy', 69), trait('ice', 31)]
  },
  {
    id: 'violet-basin',
    label: '紫盐化合星',
    biome: '化合盆地',
    image: violetBasinImage,
    accent: '#c084fc',
    secondary: '#8b5e3c',
    description: '紫色菌毯与褐色盐盆交替，地下化学反应持续生成复杂烃类。',
    traits: [trait('oil', 83), trait('crystal', 77), trait('rare', 51)]
  },
  {
    id: 'glacier-deep',
    label: '冰封深海',
    biome: '冰封深海',
    image: glacierDeepImage,
    accent: '#7dd3fc',
    secondary: '#2563eb',
    description: '数公里厚的冰壳封存着远古海洋，重氢在高压冰层中结晶。',
    traits: [trait('ice', 94), trait('energy', 72), trait('crystal', 55)]
  },
  {
    id: 'silver-moon',
    label: '银灰卫星',
    biome: '银灰卫星',
    image: silverMoonImage,
    accent: '#cbd5e1',
    secondary: '#64748b',
    description: '没有大气的灰色卫星，撞击坑深处暴露着高纯度金属矿脉。',
    traits: [trait('metal', 78), trait('rare', 61), trait('crystal', 42)]
  },
  {
    id: 'verdant-home',
    label: '苍翠母星',
    biome: '生态母星',
    image: homeworldVerdantImage,
    accent: '#55d98b',
    secondary: '#38bdf8',
    description: '绿色大陆与浅蓝海洋构成稳定的生态循环，是远征舰队的理想母港。',
    traits: [trait('organic', 95), trait('ice', 54), trait('energy', 48)]
  },
  {
    id: 'ash-quarry',
    label: '灰烬矿星',
    biome: '灰烬矿脉',
    image: ashQuarryImage,
    accent: '#cbd5e1',
    secondary: '#94a3b8',
    description: '灰白色地壳被长期采掘切成阶梯状，深层仍保有致密金属矿层。',
    traits: [trait('metal', 94), trait('crystal', 52), trait('rare', 38)]
  },
  {
    id: 'aurora-core',
    label: '极光核心',
    biome: '极光能量带',
    image: auroraCoreImage,
    accent: '#60a5fa',
    secondary: '#c084fc',
    description: '磁层与恒星风碰撞出持续极光，大气中储存着可采集的电离能量。',
    traits: [trait('energy', 92), trait('ice', 63), trait('crystal', 49)]
  },
  {
    id: 'rust-canyon',
    label: '赤铁峡谷',
    biome: '赤红裂谷',
    image: rustCanyonImage,
    accent: '#f87171',
    secondary: '#2dd4bf',
    description: '锈红色铁氧化物覆盖大地，裂谷底部有翠色热泉与稀有矿物。',
    traits: [trait('metal', 83), trait('organic', 71), trait('crystal', 57)]
  },
  {
    id: 'storm-gas',
    label: '风暴气海',
    biome: '深蓝气海',
    image: stormGasImage,
    accent: '#38bdf8',
    secondary: '#818cf8',
    description: '厚重气态外层包裹着高压内核，闪电风暴提供几乎无尽的能量。',
    traits: [trait('energy', 89), trait('ice', 58), trait('rare', 44)]
  },
  {
    id: 'void-tide',
    label: '虚空潮汐',
    biome: '暗域潮汐',
    image: voidTideImage,
    accent: '#a78bfa',
    secondary: '#f472b6',
    description: '恒星光在此被尘埃吞没，紫色潮汐中漂浮着无法归类的暗物质。',
    traits: [trait('darkMatter', 96), trait('rare', 75), trait('energy', 46)]
  },
  {
    id: 'pale-freeze',
    label: '苍白冻原',
    biome: '永冻冰原',
    image: paleFreezeImage,
    accent: '#a5f3fc',
    secondary: '#60a5fa',
    description: '淡青色冰原反射着遥远星光，冰层下封存着高纯度重氢与晶体。',
    traits: [trait('ice', 95), trait('crystal', 57), trait('energy', 41)]
  },
  {
    id: 'ringed-relic',
    label: '暗环遗星',
    biome: '暗环遗迹',
    image: ringedRelicImage,
    accent: '#b795ff',
    secondary: '#6d5a86',
    description: '破碎星环围绕着一颗沉默的暗色天体，遗迹信号在环带间回响。',
    traits: [trait('darkMatter', 84), trait('rare', 68), trait('metal', 53)]
  }
]

export const STAR_VISUALS = {
  blue: starAzureImage,
  yellow: starGoldImage
} as const

const visualById = new Map(PLANET_VISUALS.map(visual => [visual.id, visual]))

export const getVisualById = (id: string): PlanetVisual => visualById.get(id) ?? PLANET_VISUALS[0]!

const hashString = (value: string): number => {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

/** 用稳定哈希把游戏内星球、星系或星区映射到某一张素材。 */
export const visualForKey = (key: string): PlanetVisual => PLANET_VISUALS[hashString(key) % PLANET_VISUALS.length]!

export const visualForPlanet = (
  planet:
    | {
        id: string
        name?: string
        ownerId?: string
        visualId?: string
        position?: { galaxy: number; system: number; position: number }
      }
    | null
    | undefined,
  homePlanetId?: string | null
): PlanetVisual | null => {
  if (!planet) return null
  // 新存档在创建时已随机分配类型并落盘，优先使用它，避免重载后变化。
  if (planet.visualId) return getVisualById(planet.visualId)
  if (homePlanetId && planet.id === homePlanetId) {
    // 旧存档没有 visualId：用玩家 id 做稳定种子，同一玩家始终同类型，
    // 不同新玩家会落到不同星球类型；保留 id 兜底以兼容没有 ownerId 的旧存档。
    return visualForKey(`home:${planet.ownerId ?? planet.id}`)
  }
  const positionKey = planet.position
    ? `${planet.position.galaxy}:${planet.position.system}:${planet.position.position}`
    : ''
  return visualForKey(`${planet.id}:${positionKey}`)
}

export const visualForSystem = (system: { id: string } | null | undefined): PlanetVisual | null =>
  system ? visualForKey(`system:${system.id}`) : null

export const visualForRegion = (region: { region: number } | null | undefined): PlanetVisual | null =>
  region ? visualForKey(`region:${region.region}`) : null

export const primaryTrait = (visual: PlanetVisual | null | undefined): PlanetTrait | null => {
  if (!visual) return null
  const first = visual.traits[0]
  if (!first) return null
  return visual.traits.reduce((best, current) => (current.value > best.value ? current : best), first)
}

export const traitMeta = (key: PlanetResourceKey): ResourceMeta => RESOURCE_META[key]

export const sortedTraits = (visual: PlanetVisual | null | undefined): PlanetTrait[] =>
  visual ? [...visual.traits].sort((left, right) => right.value - left.value) : []

export const starImageForClass = (starClass: string | null | undefined): string =>
  starClass === 'blue' ? STAR_VISUALS.blue : STAR_VISUALS.yellow
