/**
 * 抵达协议母星 → 游戏星球视觉的共享映射。
 *
 * 入口原型、单机存档与联机建号必须使用同一套映射，否则同一个账号在
 * 单机/联机里会看到不同母星外观。
 *
 * 母星地貌直接取业务星图的 `Biome`；这里只负责“地貌 → 星球贴图”。
 */

import type { PlanetVisualId } from '@/config/planetVisualIds'
import type { ArrivalPlanetType, HomeworldSelection } from './protocol'

export const HOMEWORLD_BIOME_VISUAL: Record<ArrivalPlanetType, PlanetVisualId> = {
  lush: 'verdant-home',
  ocean: 'abyss-ore',
  desert: 'amber-dunes',
  frozen: 'glacier-deep',
  lava: 'ember-rift',
  gas: 'storm-gas',
  toxic: 'violet-basin',
  rocky: 'ash-quarry',
  barren: 'barren-planet'
}

export const visualForHomeworldBiome = (biome: ArrivalPlanetType): PlanetVisualId =>
  HOMEWORLD_BIOME_VISUAL[biome] ?? 'verdant-home'

export const positionOfHomeworld = (
  homeworld: HomeworldSelection
): { galaxy: number; system: number; position: number } => ({
  galaxy: homeworld.galaxy,
  system: homeworld.system,
  position: homeworld.orbit
})
