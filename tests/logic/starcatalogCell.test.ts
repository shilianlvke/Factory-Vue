import { describe, expect, it } from 'vitest'
import {
  cellCenter,
  cellOfOrdinal,
  FIXED_GALAXY,
  GALAXY_BOX_LY,
  isValidSystemOrdinal,
  ordinalOfCell,
  permuteSystemOrdinal,
  SYSTEM_PREFIX,
  systemFromOrdinal,
  systemOrdinal,
  systemPosition,
  unpermuteSystemOrdinal
} from '@/logic/starcatalog/cell'

const KEY = 'test-cell-key'

describe('starcatalog cell', () => {
  it('固定星系与 32 位恒星系字段往返', () => {
    expect(FIXED_GALAXY).toBe(0xaaaaaaaaaaaan)
    expect(systemFromOrdinal(1)).toBe((SYSTEM_PREFIX << 32n) | 1n)
    for (const ordinal of [1, 2, 0x12345678, 0xfffffffe]) {
      expect(systemOrdinal(systemFromOrdinal(ordinal))).toBe(ordinal)
    }
  })

  it('保留编号与越界编号不可用', () => {
    expect(isValidSystemOrdinal(0)).toBe(false)
    expect(isValidSystemOrdinal(0xffffffff)).toBe(false)
    expect(isValidSystemOrdinal(1)).toBe(true)
    expect(() => systemFromOrdinal(0)).toThrow()
    expect(() => systemFromOrdinal(0xffffffff)).toThrow()
    expect(() => systemOrdinal((SYSTEM_PREFIX << 32n) | 0n)).toThrow()
  })

  it('32 位 Feistel 是双射且可逆', () => {
    const seen = new Set<number>()
    for (let index = 1; index <= 2000; index += 1) {
      const value = index * 7919
      const permuted = permuteSystemOrdinal(value, KEY)
      expect(unpermuteSystemOrdinal(permuted, KEY)).toBe(value)
      seen.add(permuted)
    }
    expect(seen.size).toBe(2000)
  })

  it('单元号与编号可逆，且单元覆盖整个星系盒', () => {
    for (const ordinal of [1, 2, 4096, 0x12345678, 0xfffffffe]) {
      const cell = cellOfOrdinal(ordinal, KEY)
      expect(ordinalOfCell(cell, KEY)).toBe(ordinal)
      const center = cellCenter(cell)
      expect(Math.abs(center.x)).toBeLessThanOrEqual(GALAXY_BOX_LY.x / 2)
      expect(Math.abs(center.y)).toBeLessThanOrEqual(GALAXY_BOX_LY.y / 2)
      expect(Math.abs(center.z)).toBeLessThanOrEqual(GALAXY_BOX_LY.z / 2)
    }
  })

  it('同一地址位置稳定，抖动不越出星系盒', () => {
    const system = systemFromOrdinal(0x00d34f56)
    const first = systemPosition(system, KEY, 'origin', 0x240e)
    const second = systemPosition(system, KEY, 'origin', 0x240e)
    expect(second).toEqual(first)
    expect(Math.abs(first.x)).toBeLessThan(GALAXY_BOX_LY.x / 2)
    expect(Math.abs(first.y)).toBeLessThan(GALAXY_BOX_LY.y / 2)
    expect(Math.abs(first.z)).toBeLessThan(GALAXY_BOX_LY.z / 2)
  })

  it('不同发行区/宇宙的抖动不同，但单元一致', () => {
    const system = systemFromOrdinal(0x00d34f56)
    const origin = systemPosition(system, KEY, 'origin', 0x240e)
    const otherRegion = systemPosition(system, KEY, 'origin', 0x240f)
    const otherUniverse = systemPosition(system, KEY, 'other', 0x240e)
    expect(otherRegion).not.toEqual(origin)
    expect(otherUniverse).not.toEqual(origin)
    expect(cellOfOrdinal(systemOrdinal(system), KEY)).toEqual(cellOfOrdinal(systemOrdinal(system), KEY))
  })
})
