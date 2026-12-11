/**
 * 抵达协议母星 → 游戏星球视觉的共享映射。
 *
 * 入口原型、单机存档与联机建号必须使用同一套映射，否则同一个账号在
 * 单机/联机里会看到不同母星外观。
 */
import type { ArrivalPlanetType, HomeworldSelection } from './protocol'
import type { PlanetVisualId } from '@/config/planetVisualIds'

export const STARTING_BODIES = {
  earth: { name: '地球', orbit: 3, planetType: 'verdant' },
  mars: { name: '火星', orbit: 4, planetType: 'arid' }
} as const

/** 判断联机出生点是否开放。 */
export const isStartingBodyId = (value: unknown): value is keyof typeof STARTING_BODIES =>
  value === 'earth' || value === 'mars'

export const ARRIVAL_PLANET_VISUAL: Record<ArrivalPlanetType, PlanetVisualId> = {
  verdant: 'verdant-home',
  pelagic: 'void-tide',
  arid: 'amber-dunes',
  cryo: 'pale-freeze',
  volcanic: 'ember-rift',
  gas: 'storm-gas',
  crystal: 'verdant-crystal',
  relic: 'ringed-relic'
}

export const visualForArrivalPlanet = (type: ArrivalPlanetType): PlanetVisualId =>
  ARRIVAL_PLANET_VISUAL[type] ?? 'verdant-home'

export const positionOfHomeworld = (
  homeworld: HomeworldSelection
): { galaxy: number; system: number; position: number } => ({
  galaxy: homeworld.galaxy,
  system: homeworld.system,
  position: homeworld.orbit
})
