/**
 * 多跳曲速航线：射程内任意两星为边，时间优先、燃料次键。
 */
import type { WarpDrive } from '@/config/warpConfig'
import { canWarp, type WarpLeg, type WarpPoint, warpFuel, warpLegOf, warpTimeSeconds } from './range'

export interface WarpPlan {
  feasible: boolean
  legs: WarpLeg[]
  totalDistanceLy: number
  totalTimeSeconds: number
  totalFuel: number
  reason?: 'NO_ROUTE'
}

interface Cost {
  time: number
  fuel: number
}

const isBetter = (left: Cost, right: Cost): boolean =>
  left.time < right.time || (left.time === right.time && left.fuel < right.fuel)

const noRoute = (): WarpPlan => ({
  feasible: false,
  legs: [],
  totalDistanceLy: 0,
  totalTimeSeconds: 0,
  totalFuel: 0,
  reason: 'NO_ROUTE'
})

/**
 * Dijkstra：节点是局部星图内的恒星，边是射程内任意两星。
 *
 * 不做空间索引；节点来自 5 跳最近邻网络（最多 180 个），后续如成为瓶颈再加网格桶。
 */
export const planWarpRoute = (
  startKey: string,
  goalKey: string,
  nodes: ReadonlyMap<string, WarpPoint>,
  drive: WarpDrive
): WarpPlan => {
  const start = nodes.get(startKey)
  const goal = nodes.get(goalKey)
  if (!start || !goal) return noRoute()
  if (startKey === goalKey) {
    return { feasible: true, legs: [], totalDistanceLy: 0, totalTimeSeconds: 0, totalFuel: 0 }
  }

  const best = new Map<string, Cost>([[startKey, { time: 0, fuel: 0 }]])
  const previous = new Map<string, string>()
  const visited = new Set<string>()

  while (visited.size < nodes.size) {
    let current: string | undefined
    let currentCost: Cost | undefined
    for (const [key, cost] of best) {
      if (visited.has(key)) continue
      if (!currentCost || isBetter(cost, currentCost)) {
        current = key
        currentCost = cost
      }
    }
    if (!current || !currentCost) break
    if (current === goalKey) break
    visited.add(current)

    const from = nodes.get(current)
    if (!from) continue
    for (const [nextKey, to] of nodes) {
      if (nextKey === current || visited.has(nextKey)) continue
      const jump = canWarp(drive, from, to)
      if (!jump.ok) continue
      const candidate: Cost = {
        time: currentCost.time + warpTimeSeconds(jump.distanceLy),
        fuel: currentCost.fuel + warpFuel(jump.distanceLy)
      }
      const existing = best.get(nextKey)
      if (!existing || isBetter(candidate, existing)) {
        best.set(nextKey, candidate)
        previous.set(nextKey, current)
      }
    }
  }

  if (!best.has(goalKey)) return noRoute()

  const keys: string[] = []
  let cursor: string | undefined = goalKey
  while (cursor) {
    keys.push(cursor)
    if (cursor === startKey) break
    cursor = previous.get(cursor)
  }
  if (keys[keys.length - 1] !== startKey) return noRoute()
  keys.reverse()

  const legs: WarpLeg[] = []
  for (let index = 0; index < keys.length - 1; index += 1) {
    const from = nodes.get(keys[index]!)
    const to = nodes.get(keys[index + 1]!)
    if (!from || !to) return noRoute()
    const jump = canWarp(drive, from, to)
    if (!jump.ok) return noRoute()
    legs.push(warpLegOf(from, to, jump.distanceLy))
  }

  return {
    feasible: true,
    legs,
    totalDistanceLy: legs.reduce((sum, leg) => sum + leg.distanceLy, 0),
    totalTimeSeconds: legs.reduce((sum, leg) => sum + leg.timeSeconds, 0),
    totalFuel: legs.reduce((sum, leg) => sum + leg.fuel, 0)
  }
}
