import { describe, expect, it } from 'vitest'
import { warpDriveOf } from '@/config/warpConfig'
import { canWarp, distanceBetweenPositions, type WarpPoint, warpFuel, warpTimeSeconds } from '@/logic/warp'
import { planWarpRoute } from '@/logic/warp/route'

const point = (key: string, x: number, y = 0, z = 0, starClass: WarpPoint['starClass'] = 'yellow'): WarpPoint => ({
  key,
  position: { x, y, z },
  starClass
})

describe('warp range', () => {
  it('三维距离与射程边界', () => {
    const drive = warpDriveOf(1)
    expect(distanceBetweenPositions({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 })).toBe(5)
    expect(canWarp(drive, point('a', 0), point('b', 4))).toEqual({ ok: true, distanceLy: 4 })
    expect(canWarp(drive, point('a', 0), point('b', 4.0001))).toMatchObject({ ok: false, reason: 'WARP_OUT_OF_RANGE' })
  })

  it('星色门禁按驱动器等级生效', () => {
    const mk1 = warpDriveOf(1)
    const mk2 = warpDriveOf(2)
    const blue = point('blue', 3, 0, 0, 'blue')
    expect(canWarp(mk1, point('a', 0), blue)).toMatchObject({ ok: false, reason: 'STAR_CLASS_LOCKED' })
    expect(canWarp(mk2, point('a', 0), blue)).toMatchObject({ ok: false, reason: 'STAR_CLASS_LOCKED' })
    expect(canWarp(warpDriveOf(4), point('a', 0), blue)).toMatchObject({ ok: true })
  })

  it('时间与燃料按距离单调递增', () => {
    expect(warpTimeSeconds(0)).toBe(120)
    expect(warpTimeSeconds(10)).toBe(132)
    expect(warpFuel(0)).toBe(15)
    expect(warpFuel(10)).toBe(20)
    expect(warpFuel(10.1)).toBe(21)
  })
})

describe('warp route', () => {
  it('射程内直飞，返回单段航线', () => {
    const drive = warpDriveOf(2)
    const nodes = new Map([
      ['a', point('a', 0)],
      ['b', point('b', 7)]
    ])
    const plan = planWarpRoute('a', 'b', nodes, drive)
    expect(plan.feasible).toBe(true)
    expect(plan.legs).toHaveLength(1)
    expect(plan.totalDistanceLy).toBe(7)
    expect(plan.totalTimeSeconds).toBe(warpTimeSeconds(7))
    expect(plan.totalFuel).toBe(warpFuel(7))
  })

  it('超出射程时绕行，总时间与燃料等于各段之和', () => {
    const drive = warpDriveOf(2)
    const nodes = new Map([
      ['a', point('a', 0)],
      ['b', point('b', 5)],
      ['c', point('c', 10)]
    ])
    const plan = planWarpRoute('a', 'c', nodes, drive)
    expect(plan.feasible).toBe(true)
    expect(plan.legs.map(leg => leg.to)).toEqual(['b', 'c'])
    expect(plan.totalDistanceLy).toBe(10)
    expect(plan.totalTimeSeconds).toBe(warpTimeSeconds(5) + warpTimeSeconds(5))
    expect(plan.totalFuel).toBe(warpFuel(5) + warpFuel(5))
  })

  it('没有可用中继时返回 NO_ROUTE', () => {
    const drive = warpDriveOf(1)
    const nodes = new Map([
      ['a', point('a', 0)],
      ['b', point('b', 5)],
      ['c', point('c', 10)]
    ])
    expect(planWarpRoute('a', 'c', nodes, drive)).toEqual({
      feasible: false,
      legs: [],
      totalDistanceLy: 0,
      totalTimeSeconds: 0,
      totalFuel: 0,
      reason: 'NO_ROUTE'
    })
  })

  it('终点星色锁定视为不可达，起点与终点相同返回空航线', () => {
    const drive = warpDriveOf(1)
    const nodes = new Map([
      ['a', point('a', 0)],
      ['b', point('b', 2, 0, 0, 'blue')]
    ])
    expect(planWarpRoute('a', 'b', nodes, drive).feasible).toBe(false)
    expect(planWarpRoute('a', 'a', nodes, drive)).toEqual({
      feasible: true,
      legs: [],
      totalDistanceLy: 0,
      totalTimeSeconds: 0,
      totalFuel: 0
    })
  })
})
