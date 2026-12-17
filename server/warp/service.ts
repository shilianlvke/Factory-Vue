/**
 * 曲速航行：规划只读，执行时由服务端重算并预留火箭燃料。
 *
 * 任务逐段推进；到达每一站才写入到访记录，断线后按已保存的 legIndex 继续。
 */

import { type WarpDriveTier, warpDriveOf } from '@/config/warpConfig'
import { assertSystem, discoveredSystemKey, FIXED_GALAXY, type SiteCoordinate } from '@/core/coordinates'
import type {
  WarpExecuteResultMessage,
  WarpMissionLegView,
  WarpMissionView,
  WarpPlanLegView,
  WarpPlanResultMessage,
  WarpPlanView
} from '@/core/protocol'
import type { CellKey } from '@/logic/starcatalog/cell'
import { systemPosition } from '@/logic/starcatalog/cell'
import type { WarpPoint } from '@/logic/warp/range'
import { planWarpRoute, type WarpPlan } from '@/logic/warp/route'
import type { Player, WarpMission, WarpMissionLeg } from '@/types/game'
import { localView } from '../starmap/local'
import type { ServerState } from '../state'
import { currentSiteOf } from './location'

const FUEL_MATERIAL = 'rocketFuel' as const
const MISSION_ID = (): string => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}-${Math.random()}`

const fuelOf = (player: Player): number => player.factory.factory.stock[FUEL_MATERIAL] ?? 0

const setFuel = (player: Player, value: number): void => {
  player.factory.factory.stock[FUEL_MATERIAL] = Math.max(0, value)
}

const destinationOf = (raw: string): bigint | null => {
  try {
    const system = BigInt(raw)
    assertSystem(system)
    return system
  } catch {
    return null
  }
}

const nodesOf = (
  state: ServerState,
  viewer: Player,
  anchor: SiteCoordinate,
  catalogKey: CellKey,
  goal: bigint
): Map<string, WarpPoint> => {
  const sensorTier = viewer.sensorTier ?? 1
  const warpTier = viewer.warpDriveTier ?? 1
  const drive = warpDriveOf(warpTier as WarpDriveTier)
  const anchorPosition = systemPosition(anchor.system, catalogKey, state.universeId, anchor.region)
  const goalPosition = systemPosition(goal, catalogKey, state.universeId, anchor.region)
  const goalDistance = Math.hypot(
    anchorPosition.x - goalPosition.x,
    anchorPosition.y - goalPosition.y,
    anchorPosition.z - goalPosition.z
  )
  const radiusLy = Math.min(drive.sensorLy, Math.max(drive.rangeLy, goalDistance + drive.rangeLy))
  const view = localView(state, viewer, anchor.region, anchor, catalogKey, radiusLy, sensorTier, drive.rangeLy)
  return new Map(
    view.systems.map(system => [
      system.system,
      { key: system.system, position: system.position, starClass: system.starClass as WarpPoint['starClass'] }
    ])
  )
}

const planView = (plan: WarpPlan, fuelAvailable: number): WarpPlanView => ({
  feasible: plan.feasible,
  reason: plan.reason,
  legs: plan.legs.map<WarpPlanLegView>(leg => ({
    from: leg.from,
    to: leg.to,
    region: 0,
    distanceLy: leg.distanceLy,
    timeSeconds: leg.timeSeconds,
    fuel: leg.fuel
  })),
  totalDistanceLy: plan.totalDistanceLy,
  totalTimeSeconds: plan.totalTimeSeconds,
  totalFuel: plan.totalFuel,
  fuelAvailable,
  fuelSufficient: plan.totalFuel <= fuelAvailable
})

const withRegion = (plan: WarpPlanView, region: number): WarpPlanView => ({
  ...plan,
  legs: plan.legs.map(leg => ({ ...leg, region }))
})

export const planWarp = (
  state: ServerState,
  viewer: Player,
  region: number,
  destination: string,
  requestId: number
): WarpPlanResultMessage => {
  const anchor = currentSiteOf(viewer, state.universeId)
  if (!anchor) return { t: 'warp.plan', requestId, ok: false, error: 'HOMEWORLD_REQUIRED' }
  if (anchor.region !== region) return { t: 'warp.plan', requestId, ok: false, error: 'REGION_MISMATCH' }
  const goal = destinationOf(destination)
  const catalogKey = state.coordinateRegistry?.catalogKey()
  if (!goal || !catalogKey) return { t: 'warp.plan', requestId, ok: false, error: 'INVALID_COORDINATE' }
  const drive = warpDriveOf((viewer.warpDriveTier ?? 1) as WarpDriveTier)
  const plan = planWarpRoute(
    anchor.system.toString(),
    goal.toString(),
    nodesOf(state, viewer, anchor, catalogKey, goal),
    drive
  )
  return {
    t: 'warp.plan',
    requestId,
    ok: true,
    plan: withRegion(planView(plan, fuelOf(viewer)), region)
  }
}

export const executeWarp = (
  state: ServerState,
  viewer: Player,
  region: number,
  destination: string,
  requestId: number,
  now: number = Date.now()
): WarpExecuteResultMessage => {
  const anchor = currentSiteOf(viewer, state.universeId)
  if (!anchor) return { t: 'warp.execute', requestId, ok: false, error: 'HOMEWORLD_REQUIRED' }
  if (anchor.region !== region) return { t: 'warp.execute', requestId, ok: false, error: 'REGION_MISMATCH' }
  if (viewer.warpMission?.status === 'running') {
    if (viewer.warpMission.requestId === requestId) {
      return { t: 'warp.execute', requestId, ok: true, mission: missionView(viewer.warpMission) }
    }
    return { t: 'warp.execute', requestId, ok: false, error: 'WARP_BUSY' }
  }
  const goal = destinationOf(destination)
  const catalogKey = state.coordinateRegistry?.catalogKey()
  if (!goal || !catalogKey) return { t: 'warp.execute', requestId, ok: false, error: 'INVALID_COORDINATE' }
  const drive = warpDriveOf((viewer.warpDriveTier ?? 1) as WarpDriveTier)
  const route = planWarpRoute(
    anchor.system.toString(),
    goal.toString(),
    nodesOf(state, viewer, anchor, catalogKey, goal),
    drive
  )
  const plan = withRegion(planView(route, fuelOf(viewer)), region)
  if (!route.feasible) {
    return { t: 'warp.execute', requestId, ok: false, error: route.reason ?? 'NO_ROUTE', plan }
  }
  if (route.legs.length === 0) return { t: 'warp.execute', requestId, ok: false, error: 'WARP_ALREADY_THERE', plan }
  if (!plan.fuelSufficient) return { t: 'warp.execute', requestId, ok: false, error: 'WARP_FUEL_INSUFFICIENT', plan }
  setFuel(viewer, plan.fuelAvailable - route.totalFuel)

  let arriveAt = now
  const legs: WarpMissionLeg[] = route.legs.map(leg => {
    arriveAt += Math.ceil(leg.timeSeconds * 1000)
    return {
      region,
      system: leg.to,
      arriveAt,
      distanceLy: leg.distanceLy,
      timeSeconds: leg.timeSeconds,
      fuel: leg.fuel
    }
  })
  const mission: WarpMission = {
    id: MISSION_ID(),
    requestId,
    origin: anchor.system.toString(),
    destination: goal.toString(),
    legs,
    legIndex: 0,
    status: 'running',
    startedAt: now,
    arriveAt,
    fuelReserved: route.totalFuel,
    fuelConsumed: 0
  }
  viewer.warpMission = mission
  return { t: 'warp.execute', requestId, ok: true, plan, mission: missionView(mission) }
}

export const missionView = (mission: WarpMission): WarpMissionView => ({
  id: mission.id,
  status: mission.status,
  origin: mission.origin,
  destination: mission.destination,
  legIndex: mission.legIndex,
  legs: mission.legs.map<WarpMissionLegView>((leg, index) => ({
    from: index === 0 ? mission.origin : (mission.legs[index - 1]?.system ?? mission.origin),
    to: leg.system,
    region: leg.region,
    distanceLy: leg.distanceLy,
    timeSeconds: leg.timeSeconds,
    fuel: leg.fuel,
    arriveAt: leg.arriveAt
  })),
  startedAt: mission.startedAt,
  arriveAt: mission.arriveAt,
  fuelReserved: mission.fuelReserved,
  fuelConsumed: mission.fuelConsumed,
  abortReason: mission.abortReason
})

const abort = (viewer: Player, mission: WarpMission, reason: string): void => {
  setFuel(viewer, fuelOf(viewer) + Math.max(0, mission.fuelReserved - mission.fuelConsumed))
  mission.status = 'aborted'
  mission.abortReason = reason
}

/**
 * 逐段推进；在 tick 中对所有玩家执行，不依赖在线宽限。
 * 返回是否改动了玩家位置或任务状态。
 */
export const advanceWarpMission = (player: Player, universeId: string, now: number): boolean => {
  const mission = player.warpMission
  if (mission?.status !== 'running') return false
  let changed = false
  while (mission.legIndex < mission.legs.length) {
    const leg = mission.legs[mission.legIndex]
    if (!leg || leg.arriveAt > now) break
    try {
      assertSystem(BigInt(leg.system))
    } catch {
      abort(player, mission, 'INVALID_LEG')
      changed = true
      break
    }
    player.currentSystem = {
      universeId,
      region: leg.region,
      system: leg.system
    }
    const key = discoveredSystemKey({
      universeId,
      region: leg.region,
      galaxy: FIXED_GALAXY,
      system: BigInt(leg.system)
    })
    const current = player.discoveredSystems ?? {}
    current[key] = { at: now, scans: Math.max(1, current[key]?.scans ?? 1) }
    player.discoveredSystems = current
    mission.fuelConsumed += leg.fuel
    mission.legIndex += 1
    changed = true
  }
  if (mission.legIndex >= mission.legs.length && mission.status === 'running') {
    mission.status = 'arrived'
    changed = true
  }
  return changed
}
