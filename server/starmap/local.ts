/**
 * 局部星图网络：以玩家当前恒星系为锚点，按最近邻向外扩散 5 跳。
 *
 * 不再用固定视野半径筛选恒星。分支数由恒星系确定性决定，允许叶子节点；
 * 每层至少保证 1 个分支，第 5 跳之后只返回方向，不返回可选中节点。
 * 不返回他人坐标、归属或基地。
 */
import { FIXED_GALAXY, type SiteCoordinate } from '@/core/coordinates'
import { discoveredSystemKey } from '@/core/coordinates/key'
import type {
  StarmapLocalFrontierView,
  StarmapLocalLinkView,
  StarmapLocalSystemView,
  StarmapLocalView
} from '@/core/protocol'
import { starPreviewOf } from '@/logic/explore/sampling'
import {
  type CellKey,
  catalogKeyOf,
  cellCenter,
  cellOfOrdinal,
  isValidStarCell,
  ordinalOfCell,
  type Point3,
  systemFromOrdinal,
  systemOrdinal,
  systemPosition
} from '@/logic/starcatalog/cell'
import type { Player } from '@/types/game'
import type { ServerState } from '../state'

/** 从锚点向外最多扩散的跳数。 */
export const LOCAL_NETWORK_MAX_HOPS = 5
/** 单个节点向下一层最多连接多少个最近邻。 */
export const LOCAL_NETWORK_MAX_BRANCHING = 4
/** 锚点固定展开的分支数，保证星图不会一开局就是单线。 */
export const LOCAL_NETWORK_ANCHOR_BRANCHING = 4
/** 单次局部星图的节点上限，避免极端区域拖慢渲染与航线规划。 */
export const LOCAL_NETWORK_NODE_CAP = 180
/** 第 5 跳之后的虚线方向长度（光年），只用于视觉提示。 */
export const LOCAL_NETWORK_FRONTIER_LY = 2.4

const SEARCH_CELLS = 2
const SEARCH_CELLS_FALLBACK = 4

const activeSystems = (state: ServerState) =>
  (state.coordinateRegistry?.listSystems() ?? []).filter(entry => entry.status === 'active')

const coordinateOf = (universeId: string, region: number, system: bigint): SiteCoordinate => ({
  universeId,
  region,
  galaxy: FIXED_GALAXY,
  system,
  planet: 0,
  satellite: 0
})

interface NetworkNode {
  key: string
  system: bigint
  position: Point3
  distanceLy: number
  depth: number
}

interface Candidate {
  key: string
  system: bigint
  position: Point3
  distanceSq: number
}

const normalized = (vector: Point3): Point3 => {
  const length = Math.hypot(vector.x, vector.y, vector.z) || 1
  return { x: vector.x / length, y: vector.y / length, z: vector.z / length }
}

/** 用恒星系编号与深度得到稳定分支数，同一地址在不同服务端/重启后保持一致。 */
const branchingOf = (node: NetworkNode): number => {
  if (node.depth === 0) return LOCAL_NETWORK_ANCHOR_BRANCHING
  let seed = (2166136261 ^ Math.imul(node.depth + 1, 0x9e3779b1)) >>> 0
  for (let index = 0; index < node.key.length; index += 1) {
    seed = Math.imul(seed ^ node.key.charCodeAt(index), 16777619) >>> 0
  }
  const roll = seed % 100
  if (roll < 10) return 0
  if (roll < 30) return 1
  if (roll < 60) return 2
  if (roll < 85) return 3
  return LOCAL_NETWORK_MAX_BRANCHING
}

export const localView = (
  state: ServerState,
  viewer: Player,
  region: number,
  anchor: SiteCoordinate,
  catalogKey: CellKey,
  warpRangeLy: number
): StarmapLocalView => {
  const anchorPosition = systemPosition(anchor.system, catalogKey, state.universeId, region)
  const registered = new Map(
    activeSystems(state)
      .filter(entry => entry.record.region === region)
      .map(entry => [catalogKeyOf(region, entry.record.system), entry] as const)
  )
  const positionCache = new Map<number, Point3>()
  const ordinalCache = new Map<string, number>()
  const positionOf = (system: bigint): Point3 => {
    const ordinal = systemOrdinal(system)
    const cached = positionCache.get(ordinal)
    if (cached) return cached
    const position = systemPosition(system, catalogKey, state.universeId, region)
    positionCache.set(ordinal, position)
    return position
  }

  const systems = new Map<string, StarmapLocalSystemView>()
  const links: StarmapLocalLinkView[] = []
  const used = new Set<string>()

  const addNode = (system: bigint, depth: number): NetworkNode => {
    const key = system.toString()
    const position = positionOf(system)
    const distanceLy = Math.hypot(
      position.x - anchorPosition.x,
      position.y - anchorPosition.y,
      position.z - anchorPosition.z
    )
    const entry = registered.get(catalogKeyOf(region, system))
    const coordinate = coordinateOf(state.universeId, region, system)
    const visited = Boolean(viewer.discoveredSystems?.[discoveredSystemKey(coordinate)])
    const preview = starPreviewOf(systemOrdinal(system))
    systems.set(key, {
      system: key,
      position,
      distanceLy,
      depth,
      starClass: entry?.record.starClass ?? preview.starClass,
      starCount: entry?.record.starCount ?? 1,
      planetCount: entry?.record.planets.length ?? preview.planetCount,
      satelliteCount: entry?.record.planets.reduce((sum, planet) => sum + planet.satelliteCount, 0) ?? 0,
      scanned: visited,
      visited,
      registered: Boolean(entry)
    })
    used.add(key)
    return { key, system, position, distanceLy, depth }
  }

  const nearestCandidates = (origin: NetworkNode, limit: number, excluded: Set<string>): Candidate[] => {
    const originCell = cellOfOrdinal(systemOrdinal(origin.system), catalogKey)
    const search = (cells: number): Candidate[] => {
      const best: Candidate[] = []
      const consider = (candidate: Candidate): void => {
        if (excluded.has(candidate.key) || systems.has(candidate.key)) return
        if (best.length < limit) {
          best.push(candidate)
          best.sort((left, right) => left.distanceSq - right.distanceSq)
          return
        }
        if (candidate.distanceSq >= best[best.length - 1]!.distanceSq) return
        best[best.length - 1] = candidate
        best.sort((left, right) => left.distanceSq - right.distanceSq)
      }

      for (let dx = -cells; dx <= cells; dx += 1) {
        for (let dy = -cells; dy <= cells; dy += 1) {
          for (let dz = -cells; dz <= cells; dz += 1) {
            const cell = { cx: originCell.cx + dx, cy: originCell.cy + dy, cz: originCell.cz + dz }
            if (!isValidStarCell(cell)) continue
            const cellKey = `${cell.cx}:${cell.cy}:${cell.cz}`
            const cached = ordinalCache.get(cellKey)
            const ordinal = cached ?? ordinalOfCell(cell, catalogKey)
            if (cached === undefined) ordinalCache.set(cellKey, ordinal)
            if (ordinal <= 0 || ordinal >= 0xffffffff) continue
            const system = systemFromOrdinal(ordinal)
            const key = system.toString()
            if (key === origin.key) continue
            const position = cellCenter(cell)
            const distanceSq =
              (position.x - origin.position.x) ** 2 +
              (position.y - origin.position.y) ** 2 +
              (position.z - origin.position.z) ** 2
            consider({ key, system, position, distanceSq })
          }
        }
      }
      return best
    }

    const nearby = search(SEARCH_CELLS)
    if (nearby.length >= limit) return nearby
    return search(SEARCH_CELLS_FALLBACK)
  }

  const anchorNode = addNode(anchor.system, 0)
  let frontier: NetworkNode[] = [anchorNode]

  for (let depth = 1; depth <= LOCAL_NETWORK_MAX_HOPS && frontier.length; depth += 1) {
    const next: NetworkNode[] = []
    for (const parent of frontier) {
      const remaining = LOCAL_NETWORK_NODE_CAP - systems.size
      if (remaining <= 0) break
      const desired = Math.min(branchingOf(parent), remaining)
      if (desired <= 0) continue
      const candidates = nearestCandidates(parent, desired, used)
      for (const candidate of candidates) {
        if (used.has(candidate.key)) continue
        const node = addNode(candidate.system, depth)
        links.push({ from: parent.key, to: node.key })
        next.push(node)
      }
    }

    // 允许叶子节点，但每层至少保留一个分支，避免星图提前断掉。
    if (next.length === 0 && systems.size < LOCAL_NETWORK_NODE_CAP) {
      const parent = frontier[0]
      const [candidate] = parent ? nearestCandidates(parent, 1, used) : []
      if (parent && candidate && !used.has(candidate.key)) {
        const node = addNode(candidate.system, depth)
        links.push({ from: parent.key, to: node.key })
        next.push(node)
      }
    }

    frontier = next
  }

  const frontierView: StarmapLocalFrontierView[] = []
  const frontierTargets = new Set(used)
  for (const parent of frontier) {
    if (parent.depth !== LOCAL_NETWORK_MAX_HOPS) continue
    const [target] = nearestCandidates(parent, 1, frontierTargets)
    if (!target) continue
    frontierTargets.add(target.key)
    const targetPosition = positionOf(target.system)
    const delta = {
      x: targetPosition.x - parent.position.x,
      y: targetPosition.y - parent.position.y,
      z: targetPosition.z - parent.position.z
    }
    frontierView.push({
      from: parent.key,
      direction: normalized(delta),
      lengthLy: Math.min(LOCAL_NETWORK_FRONTIER_LY, Math.hypot(delta.x, delta.y, delta.z))
    })
  }

  const nodes = [...systems.values()].sort(
    (left, right) =>
      left.depth - right.depth || left.distanceLy - right.distanceLy || left.system.localeCompare(right.system)
  )
  const extentLy = Math.max(1, ...nodes.map(node => node.distanceLy))

  return {
    region,
    anchor: { system: anchor.system.toString(), position: anchorPosition },
    maxHops: LOCAL_NETWORK_MAX_HOPS,
    extentLy,
    warpRangeLy,
    systems: nodes,
    links,
    frontier: frontierView
  }
}
