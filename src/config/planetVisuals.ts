import abyssOreImage from '@/assets/planets/abyss-ore.webp'
import amberDunesImage from '@/assets/planets/amber-dunes.webp'
import ancientMoonImage from '@/assets/planets/ancient-moon.webp'
import ancientWorldImage from '@/assets/planets/ancient-world.webp'
import ashQuarryImage from '@/assets/planets/ash-quarry.webp'
import auroraCoreImage from '@/assets/planets/aurora-core.webp'
import barrenPlanetImage from '@/assets/planets/barren-planet.webp'
import carbonMoonImage from '@/assets/planets/carbon-moon.webp'
import emberRiftImage from '@/assets/planets/ember-rift.webp'
import frozetaCraterImage from '@/assets/planets/frozeta-crater.webp'
import frozetaOceanImage from '@/assets/planets/frozeta-ocean.webp'
import glacierDeepImage from '@/assets/planets/glacier-deep.webp'
import harvestFieldImage from '@/assets/planets/harvest-field.webp'
import highGravityImage from '@/assets/planets/high-gravity.webp'
import lowGravityImage from '@/assets/planets/low-gravity.webp'
import metalMoonImage from '@/assets/planets/metal-moon.webp'
import mossMarshImage from '@/assets/planets/moss-marsh.webp'
import paleFreezeImage from '@/assets/planets/pale-freeze.webp'
import ringedRelicImage from '@/assets/planets/ringed-relic.webp'
import ringedWarmImage from '@/assets/planets/ringed-warm.webp'
import rustCanyonImage from '@/assets/planets/rust-canyon.webp'
import silverMoonImage from '@/assets/planets/silver-moon.webp'
import starAzureImage from '@/assets/planets/star-azure.webp'
import starGoldImage from '@/assets/planets/star-gold.webp'
import starGreenImage from '@/assets/planets/star-green.webp'
import starRedImage from '@/assets/planets/star-red.webp'
import starWhiteImage from '@/assets/planets/star-white.webp'
import stormGasImage from '@/assets/planets/storm-gas.webp'
import tellusVerdantImage from '@/assets/planets/tellus-verdant.webp'
import tidalLockedImage from '@/assets/planets/tidal-locked.webp'
import toxicMoonImage from '@/assets/planets/toxic-moon.webp'
import verdantCrystalImage from '@/assets/planets/verdant-crystal.webp'
import verdantHomeImage from '@/assets/planets/verdant-home.webp'
import violetBasinImage from '@/assets/planets/violet-basin.webp'
import voidTideImage from '@/assets/planets/void-tide.webp'
import volcanicMoonImage from '@/assets/planets/volcanic-moon.webp'

/**
 * 星球视觉目录：行星与卫星素材（31 个）均为项目原创生成的写实 3D 球体，
 * 统一为 512×512 透明 WebP；不再包含第三方星球像素。
 *
 * 恒星视觉中 `star-azure` / `star-gold` 仍来自 `space/starmap icons` 的 MIT 素材，
 * `star-red` / `star-white` / `star-green` 为项目原创生成。
 * 色值与资源倾向由图片主色调归纳，仅用于界面表达，不改变既有星系生成规则。
 */

export type PlanetResourceKey = 'metal' | 'oil' | 'crystal' | 'organic' | 'ice' | 'energy' | 'rare' | 'darkMatter'

/** 恒星视觉分类，与 `StarClass` 一一对应。 */
export type StarVisualClass = 'yellow' | 'red' | 'blue' | 'green' | 'white'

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
    image: verdantHomeImage,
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
  },
  {
    id: 'tellus-verdant',
    label: '泰勒斯绿洲',
    biome: '超级地球',
    image: tellusVerdantImage,
    accent: '#74d7c8',
    secondary: '#c4553f',
    description: '红色大陆、青蓝海洋与绿色植被交错，厚重云层覆盖着罕见的超级地球。',
    traits: [trait('organic', 97), trait('metal', 72), trait('ice', 66)]
  },
  {
    id: 'frozeta-crater',
    label: '霜蚀坑原',
    biome: '冰封坑原',
    image: frozetaCraterImage,
    accent: '#bfe6f5',
    secondary: '#3f6f86',
    description: '冰壳被密集撞击坑切碎，暗色基岩在霜层之间裸露。',
    traits: [trait('ice', 94), trait('metal', 58), trait('crystal', 46)]
  },
  {
    id: 'frozeta-ocean',
    label: '霜封冰海',
    biome: '冰下海洋',
    image: frozetaOceanImage,
    accent: '#d8f4ff',
    secondary: '#4aa8c8',
    description: '白色冰盖下存在全球性海洋，蓝色裂隙像潮汐脉络一样延伸。',
    traits: [trait('ice', 92), trait('organic', 76), trait('crystal', 54)]
  },
  {
    id: 'barren-planet',
    label: '贫瘠荒星',
    biome: '贫瘠岩原',
    image: barrenPlanetImage,
    accent: '#a8a29e',
    secondary: '#57534e',
    description: '地质死寂的灰色行星，撞击坑与断裂地垒连绵不断，没有大气也没有水体。',
    traits: [trait('metal', 82), trait('crystal', 40), trait('rare', 26)]
  },
  {
    id: 'metal-moon',
    label: '金属卫星',
    biome: '金属卫星',
    image: metalMoonImage,
    accent: '#cbd5e1',
    secondary: '#475569',
    description: '密度高得反常的卫星，撞击坑深处翻出裸露的金属矿脉，整片地表泛着冷硬金属光。',
    traits: [trait('metal', 96), trait('rare', 62), trait('crystal', 44)]
  },
  {
    id: 'volcanic-moon',
    label: '火山卫星',
    biome: '火山卫星',
    image: volcanicMoonImage,
    accent: '#f97316',
    secondary: '#1c1917',
    description: '被潮汐加热持续撕扯的卫星，熔岩裂缝贯穿玄武岩地壳，火山柱终年不熄。',
    traits: [trait('energy', 90), trait('metal', 66), trait('crystal', 42)]
  },
  {
    id: 'toxic-moon',
    label: '毒气卫星',
    biome: '毒气卫星',
    image: toxicMoonImage,
    accent: '#bef264',
    secondary: '#3f6212',
    description: '整颗卫星裹在酸性云层里，看不到地表，荧光黄绿的涡旋中夹着褐色化合沉积。',
    traits: [trait('oil', 88), trait('crystal', 61), trait('ice', 34)]
  },
  {
    id: 'carbon-moon',
    label: '碳质卫星',
    biome: '碳质卫星',
    image: carbonMoonImage,
    accent: '#7c8ba1',
    secondary: '#1e293b',
    description: '反照率极低的碳质卫星，表面接近沥青，只有坑缘的碳尘在受光面泛出冷灰蓝。',
    traits: [trait('oil', 74), trait('metal', 52), trait('ice', 28)]
  },
  {
    id: 'ancient-moon',
    label: '遗迹卫星',
    biome: '遗迹卫星',
    image: ancientMoonImage,
    accent: '#c4b5fd',
    secondary: '#4c1d95',
    description: '地壳里嵌着规则排列的几何构造，幽紫回路仍在缓慢供能，无人知道是谁留下的。',
    traits: [trait('darkMatter', 92), trait('rare', 71), trait('crystal', 55)]
  },
  {
    id: 'ringed-warm',
    label: '环带行星',
    biome: '环带岩原',
    image: ringedWarmImage,
    accent: '#e7c9a0',
    secondary: '#8a6a45',
    description: '赭石色岩质行星外围着一圈明亮的冰质星环，环隙里漂着尚未归拢的碎冰。',
    traits: [trait('ice', 84), trait('crystal', 63), trait('energy', 41)]
  },
  {
    id: 'tidal-locked',
    label: '潮汐锁定行星',
    biome: '潮汐锁定',
    image: tidalLockedImage,
    accent: '#fb923c',
    secondary: '#1e3a8a',
    description: '一面永昼烤成熔红色，一面永夜冻成深蓝冰壳，交界线是唯一能落脚的地带。',
    traits: [trait('energy', 93), trait('crystal', 58), trait('metal', 49)]
  },
  {
    id: 'high-gravity',
    label: '高重力行星',
    biome: '高重力世界',
    image: highGravityImage,
    accent: '#d97706',
    secondary: '#78350f',
    description: '质量过大的行星压着厚重的脏黄色大气，山脊被重力犁平，起降代价高昂。',
    traits: [trait('metal', 88), trait('oil', 57), trait('crystal', 45)]
  },
  {
    id: 'low-gravity',
    label: '低重力行星',
    biome: '低重力世界',
    image: lowGravityImage,
    accent: '#e2e8f0',
    secondary: '#94a3b8',
    description: '体量偏小的多孔岩质行星，地壳张开裂缝，稀薄到几乎不存在的大气托着浮尘。',
    traits: [trait('metal', 71), trait('crystal', 52), trait('ice', 38)]
  },
  {
    id: 'ancient-world',
    label: '远古遗迹行星',
    biome: '远古遗迹',
    image: ancientWorldImage,
    accent: '#5eead4',
    secondary: '#134e4a',
    description: '风化岩壳上残留着巨型几何遗迹与断裂构造线，熄灭的能源回路偶尔闪回一点青光。',
    traits: [trait('darkMatter', 79), trait('rare', 66), trait('crystal', 58)]
  }
]

export const STAR_VISUALS = {
  blue: starAzureImage,
  yellow: starGoldImage,
  red: starRedImage,
  white: starWhiteImage,
  green: starGreenImage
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

const STAR_IMAGE_BY_CLASS: Record<StarVisualClass, string> = {
  blue: STAR_VISUALS.blue,
  yellow: STAR_VISUALS.yellow,
  red: STAR_VISUALS.red,
  white: STAR_VISUALS.white,
  green: STAR_VISUALS.green
}

export const starImageForClass = (starClass: string | null | undefined): string =>
  STAR_IMAGE_BY_CLASS[(starClass as StarVisualClass) ?? 'yellow'] ?? STAR_VISUALS.yellow
