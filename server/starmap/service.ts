/**
 * 星图只读查询：发行区、星系、恒星级三层聚合。
 *
 * 数据来源只有坐标注册表与当前玩家已发现的显示恒星系；未扫描恒星系只返回骨架，
 * 不返回行星档案，也不返回他人坐标、归属或基地。
 */
import type {
  StarmapGalaxyResultMessage,
  StarmapRegionResultMessage,
  StarmapSystemDetailView,
  StarmapSystemResultMessage
} from '@/core/protocol'
import { systemIdAt } from '@/core/galaxyContext'
import type { World } from '@/core/types'
import type { Player } from '@/types/game'
import type { ServerState } from '../state'
import { viewSystemKey } from '../viewSlots'

const activeSystems = (state: ServerState) =>
  (state.coordinateRegistry?.listSystems() ?? []).filter(entry => entry.status === 'active')

const systemSummary = (entry: ReturnType<typeof activeSystems>[number], scanned: boolean) => ({
  galaxy: entry.record.galaxy.toString(),
  system: entry.record.system.toString(),
  starClass: entry.record.starClass,
  starCount: entry.record.starCount,
  planetCount: entry.record.planets.length,
  satelliteCount: entry.record.planets.reduce((sum, planet) => sum + planet.satelliteCount, 0),
  scanned
})

const discoveredAt = (state: ServerState, world: World, viewer: Player, entry: ReturnType<typeof activeSystems>[number]): boolean => {
  const view = state.viewSystems?.[
    viewSystemKey({
      universeId: entry.record.universeId,
      region: entry.record.region,
      galaxy: entry.record.galaxy,
      system: entry.record.system,
      planet: 0,
      satellite: 0
    })
  ]
  if (!view) return false
  return Boolean(viewer.discoveredSystems?.[systemIdAt(world, { ...view, position: 1 })])
}

export const regionView = (
  state: ServerState,
  _viewer: Player,
  region: number
): StarmapRegionResultMessage => {
  const systems = activeSystems(state).filter(entry => entry.record.region === region)
  const byGalaxy = new Map<string, { systemCount: number; planetCount: number }>()
  for (const entry of systems) {
    const key = entry.record.galaxy.toString()
    const current = byGalaxy.get(key) ?? { systemCount: 0, planetCount: 0 }
    current.systemCount += 1
    current.planetCount += entry.record.planets.length
    byGalaxy.set(key, current)
  }
  return {
    t: 'starmap.region',
    requestId: 0,
    ok: true,
    universeId: state.universeId,
    region,
    galaxies: Array.from(byGalaxy, ([galaxy, summary]) => ({ galaxy, ...summary })).sort((a, b) =>
      a.galaxy.localeCompare(b.galaxy)
    )
  }
}

export const galaxyView = (
  state: ServerState,
  world: World,
  viewer: Player,
  region: number,
  galaxy: bigint
): StarmapGalaxyResultMessage => {
  const systems = activeSystems(state)
    .filter(entry => entry.record.region === region && entry.record.galaxy === galaxy)
    .map(entry => systemSummary(entry, discoveredAt(state, world, viewer, entry)))
    .sort((a, b) => a.system.localeCompare(b.system))
  return {
    t: 'starmap.galaxy',
    requestId: 0,
    ok: true,
    universeId: state.universeId,
    region,
    galaxy: galaxy.toString(),
    systems
  }
}

export const systemView = (
  state: ServerState,
  world: World,
  viewer: Player,
  region: number,
  galaxy: bigint,
  system: bigint
): StarmapSystemResultMessage => {
  const entry = state.coordinateRegistry?.findSystem(state.universeId, region, galaxy, system)
  if (!entry || entry.status !== 'active') {
    return { t: 'starmap.system', requestId: 0, ok: false, error: 'SYSTEM_NOT_FOUND' }
  }
  const scanned = discoveredAt(state, world, viewer, entry)
  const detail: StarmapSystemDetailView = systemSummary(entry, scanned)
  if (scanned) {
    detail.planets = entry.record.planets.map(planet => ({
      index: planet.index,
      biome: planet.biome,
      size: planet.size,
      hazard: planet.hazard,
      habitability: planet.habitability,
      resourceBias: planet.resourceBias,
      richness: planet.richness,
      satelliteCount: planet.satelliteCount,
      homeworldEligible: planet.homeworldEligible
    }))
    detail.neighbors = Object.values(state.players)
      .filter(player => player.id !== viewer.id)
      .flatMap(player => player.planets)
      .filter(planet => {
        if (!planet.coordinate) return false
        if (planet.coordinate.universeId !== state.universeId) return false
        if (planet.coordinate.region !== String(region)) return false
        if (planet.coordinate.galaxy !== galaxy.toString()) return false
        return planet.coordinate.system === system.toString()
      })
      .map(planet => ({
        position: planet.position.position,
        name: planet.name,
        visualId: planet.visualId ?? '',
        occupied: true as const
      }))
  }
  return {
    t: 'starmap.system',
    requestId: 0,
    ok: true,
    universeId: state.universeId,
    region,
    galaxy: galaxy.toString(),
    system: system.toString(),
    detail
  }
}