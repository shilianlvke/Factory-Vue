/**
 * 局部星图：只组装传感器视野内的三维恒星点。
 *
 * 星点来自星表抽样，已注册恒星系与本人到访记录优先覆盖骨架。
 * 不返回视野外的恒星，也不返回他人坐标、归属或基地。
 */
import { FIXED_GALAXY, type SiteCoordinate } from '@/core/coordinates'
import { discoveredSystemKey } from '@/core/coordinates/key'
import type { StarmapLocalSystemView, StarmapLocalView } from '@/core/protocol'
import { starPreviewOf } from '@/logic/explore/sampling'
import {
  type CellKey,
  catalogKeyOf,
  cellOfOrdinal,
  isValidStarCell,
  ordinalOfCell,
  STAR_CELL_LY,
  systemFromOrdinal,
  systemOrdinal,
  systemPosition
} from '@/logic/starcatalog/cell'
import type { Player } from '@/types/game'
import type { ServerState } from '../state'

/** 渲染上限；近处先保证，远处抽样补足。 */
export const LOCAL_STAR_LIMIT = 2600

const activeSystems = (state: ServerState) =>
  (state.coordinateRegistry?.listSystems() ?? []).filter(entry => entry.status === 'active')

const strideFor = (radiusCells: number): number => (radiusCells <= 8 ? 1 : radiusCells <= 16 ? 2 : 3)

const coordinateOf = (universeId: string, region: number, system: bigint): SiteCoordinate => ({
  universeId,
  region,
  galaxy: FIXED_GALAXY,
  system,
  planet: 0,
  satellite: 0
})

export const localView = (
  state: ServerState,
  viewer: Player,
  region: number,
  anchor: SiteCoordinate,
  catalogKey: CellKey,
  radiusLy: number,
  sensorTier: number,
  warpRangeLy: number
): StarmapLocalView => {
  const anchorPosition = systemPosition(anchor.system, catalogKey, state.universeId, region)
  const anchorOrdinal = systemOrdinal(anchor.system)
  const anchorCell = cellOfOrdinal(anchorOrdinal, catalogKey)
  const radiusCells = Math.ceil(radiusLy / STAR_CELL_LY)
  const stride = strideFor(radiusCells)
  const registered = new Map(
    activeSystems(state)
      .filter(entry => entry.record.region === region)
      .map(entry => [catalogKeyOf(region, entry.record.system), entry] as const)
  )
  const found = new Map<string, StarmapLocalSystemView>()

  const add = (system: bigint, position: { x: number; y: number; z: number }, distanceLy: number): void => {
    const catalogKey = catalogKeyOf(region, system)
    if (found.has(catalogKey)) return
    const entry = registered.get(catalogKey)
    const coordinate = coordinateOf(state.universeId, region, system)
    const visited = Boolean(viewer.discoveredSystems?.[discoveredSystemKey(coordinate)])
    if (entry) {
      found.set(catalogKey, {
        system: system.toString(),
        position,
        distanceLy,
        starClass: entry.record.starClass,
        starCount: entry.record.starCount,
        planetCount: entry.record.planets.length,
        satelliteCount: entry.record.planets.reduce((sum, planet) => sum + planet.satelliteCount, 0),
        scanned: visited,
        visited,
        registered: true
      })
      return
    }
    const preview = starPreviewOf(systemOrdinal(system))
    found.set(catalogKey, {
      system: system.toString(),
      position,
      distanceLy,
      starClass: preview.starClass,
      starCount: 1,
      planetCount: preview.planetCount,
      satelliteCount: 0,
      scanned: visited,
      visited,
      registered: false
    })
  }

  // 锚点恒星始终在视野内；抽样步长大于 1 时也不能把自己抽掉。
  add(anchor.system, anchorPosition, 0)

  for (let dx = -radiusCells; dx <= radiusCells; dx += stride) {
    for (let dy = -radiusCells; dy <= radiusCells; dy += stride) {
      for (let dz = -radiusCells; dz <= radiusCells; dz += stride) {
        const cell = { cx: anchorCell.cx + dx, cy: anchorCell.cy + dy, cz: anchorCell.cz + dz }
        if (!isValidStarCell(cell)) continue
        const ordinal = ordinalOfCell(cell, catalogKey)
        if (ordinal <= 0 || ordinal >= 0xffffffff) continue
        const system = systemFromOrdinal(ordinal)
        const position = systemPosition(system, catalogKey, state.universeId, region)
        const distanceLy = Math.hypot(
          position.x - anchorPosition.x,
          position.y - anchorPosition.y,
          position.z - anchorPosition.z
        )
        if (distanceLy > radiusLy) continue
        add(system, position, distanceLy)
      }
    }
  }

  for (const entry of registered.values()) {
    const system = entry.record.system
    const key = catalogKeyOf(region, system)
    if (found.has(key)) continue
    const position = systemPosition(system, catalogKey, state.universeId, region)
    const distanceLy = Math.hypot(
      position.x - anchorPosition.x,
      position.y - anchorPosition.y,
      position.z - anchorPosition.z
    )
    if (distanceLy <= radiusLy) add(system, position, distanceLy)
  }

  const systems = [...found.values()]
    .sort((a, b) => a.distanceLy - b.distanceLy || a.system.localeCompare(b.system))
    .slice(0, LOCAL_STAR_LIMIT)

  return {
    region,
    anchor: { system: anchor.system.toString(), position: anchorPosition },
    radiusLy,
    sensorTier,
    warpRangeLy,
    systems
  }
}
