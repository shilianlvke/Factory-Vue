/**
 * 显示槽位分配：旧星图/快照仍以 `galaxy:system:position` 为键，新坐标模型用
 * `Planet.coordinate` 作为权威地点。这里为每个真实恒星系分配一个稳定的
 * 显示恒星系，再在系内分配不冲突的槽位；槽位不代表物理坐标。
 */
import { HOMEWORLD_LIMITS } from '@/core/protocol'
import type { SiteCoordinate } from '@/core/coordinates'
import { positionKey } from '@/core/world'
import type { Position } from '@/types/game'
import type { ServerState } from './state'

const [GALAXY_MIN, GALAXY_MAX] = HOMEWORLD_LIMITS.galaxy
const [SYSTEM_MIN, SYSTEM_MAX] = HOMEWORLD_LIMITS.system
const PLANET_MIN = 1
const PLANET_MAX = 15

export const viewSystemKey = (coordinate: SiteCoordinate): string =>
  `${coordinate.universeId}:${coordinate.region}:${coordinate.galaxy}:${coordinate.system}`

const occupiedSlots = (state: ServerState): Set<string> => {
  const occupied = new Set<string>()
  for (const planet of Object.values(state.planets)) occupied.add(positionKey(planet.position))
  for (const player of Object.values(state.players)) {
    for (const planet of player.planets) occupied.add(positionKey(planet.position))
  }
  return occupied
}

const allocateViewSystem = (
  state: ServerState,
  coordinate: SiteCoordinate
): { galaxy: number; system: number } => {
  const key = viewSystemKey(coordinate)
  const existing = state.viewSystems?.[key]
  if (existing) return existing

  const used = new Set(Object.values(state.viewSystems ?? {}).map(item => `${item.galaxy}:${item.system}`))
  for (const player of Object.values(state.players)) {
    for (const planet of player.planets) used.add(`${planet.position.galaxy}:${planet.position.system}`)
  }
  for (const planet of Object.values(state.planets)) used.add(`${planet.position.galaxy}:${planet.position.system}`)

  for (let galaxy = GALAXY_MIN; galaxy <= GALAXY_MAX; galaxy += 1) {
    for (let system = SYSTEM_MIN; system <= SYSTEM_MAX; system += 1) {
      const pair = `${galaxy}:${system}`
      if (used.has(pair)) continue
      state.viewSystems = { ...(state.viewSystems ?? {}), [key]: { galaxy, system } }
      return { galaxy, system }
    }
  }
  throw new Error('显示恒星系槽位已耗尽')
}

export const allocateViewPosition = (state: ServerState, coordinate: SiteCoordinate): Position => {
  const view = allocateViewSystem(state, coordinate)
  const occupied = occupiedSlots(state)
  for (let position = PLANET_MIN; position <= PLANET_MAX; position += 1) {
    if (!occupied.has(`${view.galaxy}:${view.system}:${position}`)) {
      return { galaxy: view.galaxy, system: view.system, position }
    }
  }
  throw new Error('显示行星槽位已耗尽')
}