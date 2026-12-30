/**
 * 星图只读查询：局部星图与恒星系详情。
 *
 * 数据来源只有坐标注册表与当前玩家已发现的恒星系；未扫描恒星系只返回骨架，
 * 不返回行星档案，也不返回他人坐标、归属或基地。
 */
import { discoveredSystemKey } from '@/core/coordinates'
import type { StarmapSystemDetailView, StarmapSystemResultMessage } from '@/core/protocol'
import type { Player } from '@/types/game'
import type { ServerState } from '../state'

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

const discoveredAt = (viewer: Player, entry: ReturnType<typeof activeSystems>[number]): boolean => {
  if (!entry) return false
  return Boolean(
    viewer.discoveredSystems?.[
      discoveredSystemKey({
        universeId: entry.record.universeId,
        region: entry.record.region,
        galaxy: entry.record.galaxy,
        system: entry.record.system
      })
    ]
  )
}

export const systemView = (
  state: ServerState,
  viewer: Player,
  region: number,
  galaxy: bigint,
  system: bigint
): StarmapSystemResultMessage => {
  const entry = state.coordinateRegistry?.findSystem(state.universeId, region, galaxy, system)
  if (!entry || entry.status !== 'active') {
    return { t: 'starmap.system', requestId: 0, ok: false, error: 'SYSTEM_NOT_FOUND' }
  }
  const scanned = discoveredAt(viewer, entry)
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
        if (Number.parseInt(planet.coordinate.region, 16) !== region) return false
        if (BigInt(`0x${planet.coordinate.galaxy}`) !== galaxy) return false
        return BigInt(`0x${planet.coordinate.system}`) === system
      })
      .map(planet => ({
        position: planet.position.position,
        name: planet.name,
        visualId: planet.visualId ?? '',
        occupied: true as const
      }))
    const key = [region, galaxy, system].join('/')
    for (const player of Object.values(state.players)) {
      if (player.id === viewer.id) continue
      for (const op of player.factory.outposts) {
        if (op.site?.systemKey === key) detail.neighbors.push({
          position: op.site.position, name: '已占用的前哨', visualId: '', occupied: true
        })
      }
    }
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
