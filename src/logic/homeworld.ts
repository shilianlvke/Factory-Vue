/**
 * 母星坐标 ↔ 业务星图的唯一口径。
 *
 * 登录页、单机建号与服务端建号都必须经过这里：
 * - 坐标始终是业务星图的真实地址（galaxy 1..192 / system 1..64 / orbit 1..10）；
 * - 地貌由 `layoutSeed + 周目 + 星区 + 恒星系 + 轨道` 确定性推导；
 * - 展示名同样由真实恒星系名生成，保证“选哪颗，进游戏就是哪颗”。
 */
import { cycleOfGalaxy, regionOfGalaxy, DEFAULT_LAYOUT_SEED } from '@/config/galaxyConfig'
import { buildCycleLayout, getPlanetProfile } from '@/logic/galaxyGen'
import type { CycleLayout, PlanetProfile, StarSystem } from '@/types/galaxy'
import { ARRIVAL_PLANET_TYPES, type ArrivalPlanetType, type HomeworldSelection } from '@/core/protocol'

/** 新玩家总是从第 1 周目开始 */
export const HOMEWORLD_CYCLE = 1

/** 业务星图每颗恒星系的轨道数 */
export const HOMEWORLD_ORBIT_COUNT = 10

export const ORBIT_ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'] as const

/** 地貌中文名（与游戏内 i18n 的 galaxy.biome 保持一致） */
export const BIOME_LABEL: Record<ArrivalPlanetType, string> = {
  lush: '乐土',
  rocky: '岩石',
  ocean: '海洋',
  desert: '沙漠',
  frozen: '冰封',
  toxic: '毒气',
  lava: '熔岩',
  gas: '气态',
  barren: '贫瘠'
}

export const homeworldLayout = (seed: number = DEFAULT_LAYOUT_SEED): CycleLayout =>
  buildCycleLayout(seed, HOMEWORLD_CYCLE)

export const homeworldRegionOf = (selection: Pick<HomeworldSelection, 'galaxy'>): number =>
  regionOfGalaxy(selection.galaxy)

export const homeworldSystemOf = (
  selection: Pick<HomeworldSelection, 'galaxy' | 'system'>,
  layout: CycleLayout = homeworldLayout(),
  cycle: number = HOMEWORLD_CYCLE
): StarSystem | undefined =>
  layout.systemIndex.get(`${cycle}:${regionOfGalaxy(selection.galaxy)}:${selection.system}`)

export const homeworldProfileOf = (
  selection: Pick<HomeworldSelection, 'galaxy' | 'system' | 'orbit'>,
  seed: number = DEFAULT_LAYOUT_SEED,
  cycle: number = HOMEWORLD_CYCLE
): PlanetProfile =>
  getPlanetProfile(seed, cycle, regionOfGalaxy(selection.galaxy), selection.system, selection.orbit)

/** 展示名：`乐土·Xeloth III`；恒星系名不在布局里时退化为区域坐标 */
export const homeworldLabelOf = (
  selection: Pick<HomeworldSelection, 'galaxy' | 'system' | 'orbit' | 'planetType'>,
  layout: CycleLayout = homeworldLayout(),
  cycle: number = HOMEWORLD_CYCLE
): string => {
  const system = homeworldSystemOf(selection, layout, cycle)
  const roman = ORBIT_ROMAN[selection.orbit - 1] ?? String(selection.orbit)
  const biome = BIOME_LABEL[selection.planetType] ?? '未知地貌'
  return `${biome}·${system?.name ?? `星区 ${regionOfGalaxy(selection.galaxy)} 恒星系 ${selection.system}`} ${roman}`
}

/** 档案编号：`G-03 / S-27 / P-05`（星区 / 恒星系 / 轨道） */
export const homeworldCodeOf = (selection: Pick<HomeworldSelection, 'galaxy' | 'system' | 'orbit'>): string =>
  `G-${String(regionOfGalaxy(selection.galaxy)).padStart(2, '0')} / S-${String(selection.system).padStart(
    2,
    '0'
  )} / P-${String(selection.orbit).padStart(2, '0')}`

/** 坐标必须落在目标周目，且地貌必须与种子推导一致 */
export const isValidHomeworldForCycle = (selection: HomeworldSelection, cycle: number = HOMEWORLD_CYCLE): boolean => {
  if (cycleOfGalaxy(selection.galaxy) !== cycle) return false
  if (selection.system < 1 || selection.system > 64) return false
  if (selection.orbit < 1 || selection.orbit > HOMEWORLD_ORBIT_COUNT) return false
  return ARRIVAL_PLANET_TYPES.includes(selection.planetType)
}

/** 由坐标生成一份完整选择（地貌与展示名都由真实星图推导） */
export const homeworldSelectionAt = (
  galaxy: number,
  system: number,
  orbit: number,
  layout: CycleLayout = homeworldLayout(),
  cycle: number = HOMEWORLD_CYCLE
): HomeworldSelection => {
  const profile = homeworldProfileOf({ galaxy, system, orbit }, layout.seed, cycle)
  const selection: HomeworldSelection = {
    galaxy,
    system,
    orbit,
    planetType: profile.biome
  }
  return {
    ...selection,
    label: homeworldLabelOf(selection, layout, cycle)
  }
}
