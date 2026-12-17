import { describe, expect, it } from 'vitest'
import { localView } from '../../server/starmap/local'
import type { ServerState } from '../../server/state'
import { advanceWarpMission, executeWarp, planWarp } from '../../server/warp/service'
import { FIXED_GALAXY, systemFromOrdinal } from '../../src/core/coordinates'

const REGION = 0x2e00
const HOME = systemFromOrdinal(11)

const player = () =>
  ({
    id: 'viewer',
    planets: [],
    currentSystem: { universeId: 'origin', region: REGION, system: HOME.toString() },
    discoveredSystems: { [`origin:2e00:aaaaaaaaaaaa:${HOME.toString(16).padStart(14, '0')}`]: { at: 1, scans: 1 } },
    sensorTier: 4,
    warpDriveTier: 4,
    factory: { factory: { stock: { rocketFuel: 500 } } }
  }) as any

const stateOf = (viewer: any) =>
  ({
    universeId: 'origin',
    players: { viewer },
    coordinateRegistry: { catalogKey: () => 'test-catalog', listSystems: () => [] }
  }) as unknown as ServerState

const nearestStar = (state: ServerState, viewer: any): string => {
  const view = localView(
    state,
    viewer,
    REGION,
    {
      universeId: 'origin',
      region: REGION,
      galaxy: FIXED_GALAXY,
      system: HOME,
      planet: 0,
      satellite: 0
    },
    'test-catalog',
    50,
    4,
    20
  )
  return view.systems
    .filter(system => system.system !== HOME.toString())
    .sort((left, right) => left.distanceLy - right.distanceLy)[0]!.system
}

describe('warp 航行结算', () => {
  it('规划返回可达航线，不写燃料与位置', () => {
    const viewer = player()
    const state = stateOf(viewer)
    const target = nearestStar(state, viewer)
    const result = planWarp(state, viewer, REGION, target, 7)
    expect(result.ok).toBe(true)
    expect(result.plan?.feasible).toBe(true)
    expect(result.plan?.legs.length).toBeGreaterThan(0)
    expect(result.plan?.fuelAvailable).toBe(500)
    expect(viewer.currentSystem.system).toBe(HOME.toString())
    expect(viewer.factory.factory.stock.rocketFuel).toBe(500)
  })

  it('燃料不足时拒绝执行，不扣燃料', () => {
    const viewer = player()
    viewer.factory.factory.stock.rocketFuel = 0
    const state = stateOf(viewer)
    const target = nearestStar(state, viewer)
    const result = executeWarp(state, viewer, REGION, target, 8)
    expect(result.ok).toBe(false)
    expect(result.error).toBe('WARP_FUEL_INSUFFICIENT')
    expect(viewer.factory.factory.stock.rocketFuel).toBe(0)
    expect(viewer.warpMission).toBeUndefined()
  })

  it('执行后预留燃料，到站才更新位置并写到访记录', () => {
    const viewer = player()
    const state = stateOf(viewer)
    const target = nearestStar(state, viewer)
    const result = executeWarp(state, viewer, REGION, target, 9)
    expect(result.ok).toBe(true)
    expect(result.mission?.status).toBe('running')
    expect(viewer.factory.factory.stock.rocketFuel).toBeLessThan(500)
    expect(viewer.currentSystem.system).toBe(HOME.toString())

    const firstArrive = result.mission!.legs[0]!.arriveAt
    expect(advanceWarpMission(viewer, 'origin', firstArrive - 1)).toBe(false)
    expect(viewer.currentSystem.system).toBe(HOME.toString())
    expect(advanceWarpMission(viewer, 'origin', firstArrive)).toBe(true)
    const firstTo = result.mission!.legs[0]!.to
    expect(viewer.currentSystem.system).toBe(firstTo)
    expect(
      viewer.discoveredSystems[`origin:2e00:aaaaaaaaaaaa:${BigInt(firstTo).toString(16).padStart(14, '0')}`]
    ).toBeDefined()
  })

  it('同一 requestId 重试返回原任务，不重复扣燃料', () => {
    const viewer = player()
    const state = stateOf(viewer)
    const target = nearestStar(state, viewer)
    const first = executeWarp(state, viewer, REGION, target, 10)
    const fuel = viewer.factory.factory.stock.rocketFuel
    const second = executeWarp(state, viewer, REGION, target, 10)
    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    expect(second.mission?.id).toBe(first.mission?.id)
    expect(viewer.factory.factory.stock.rocketFuel).toBe(fuel)
  })
})
