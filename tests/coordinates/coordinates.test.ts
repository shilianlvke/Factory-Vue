import { describe, expect, it } from 'vitest'
import {
  CoordinateError,
  distanceBetweenSystems,
  formatAligned,
  formatFixed,
  packCoordinate,
  parseCoordinateAddress,
  serializeSiteCoordinate,
  deserializeSiteCoordinate,
  siteKey,
  unpackCoordinate,
  type SiteCoordinate
} from '@/core/coordinates'

const site: SiteCoordinate = {
  universeId: 'origin',
  region: 0x240e,
  galaxy: 0x19e2n,
  system: 0xd34f56n,
  planet: 3,
  satellite: 0
}

describe('coordinates', () => {
  it('打包/解包 16/48/56/4/4', () => {
    const packed = packCoordinate(site)
    expect(packed >> 112n).toBe(0x240en)
    expect((packed >> 64n) & ((1n << 48n) - 1n)).toBe(0x19e2n)
    expect((packed >> 8n) & ((1n << 56n) - 1n)).toBe(0xd34f56n)
    expect(unpackCoordinate('origin', packed)).toEqual(site)
  })

  it('字段对齐与定长 8 段往返', () => {
    expect(formatAligned(site)).toBe('240e:19e2:d34f56:3:0')
    expect(formatFixed(site)).toBe('240e:0000:0000:19e2:0000:0000:d34f:5630')
    expect(parseCoordinateAddress('origin', '240e:19e2:d34f56:3:0')).toEqual(site)
    expect(parseCoordinateAddress('origin', '240e:0000:0000:19e2:0000:0000:d34f:5630')).toEqual(site)
    expect(siteKey(site)).toBe('240e:0000:0000:19e2:0000:0000:d34f:5630')
  })

  it('JSON 边界形式不丢 bigint 精度', () => {
    const serialized = serializeSiteCoordinate(site)
    expect(serialized).toEqual({
      universeId: 'origin',
      region: '240e',
      galaxy: '0000000019e2',
      system: '00000000d34f56',
      planet: 3,
      satellite: 0
    })
    expect(deserializeSiteCoordinate(serialized)).toEqual(site)
    expect(() => deserializeSiteCoordinate({ ...serialized, system: '1' })).toThrowError()
  })

  it('拒绝保留值、越界、非法字段数', () => {
    expect(() => parseCoordinateAddress('origin', '0000:1:1:1:0')).toThrowError(CoordinateError)
    expect(() => parseCoordinateAddress('origin', '240e::1:1:0')).toThrowError(CoordinateError)
    expect(() => parseCoordinateAddress('origin', '240e:1:1:0')).toThrowError(CoordinateError)
    expect(() => parseCoordinateAddress('origin', '240e:1:1:1:3')).toThrowError(CoordinateError)
    expect(() => parseCoordinateAddress('origin', '240e:1:1:1')).toThrowError(CoordinateError)
  })

  it('距离零值、对称与跨区边界', () => {
    expect(distanceBetweenSystems(site, site)).toMatchObject({ kind: 'intra-system', distance: 0 })
    const near: SiteCoordinate = { ...site, system: 0xd34f57n }
    const forward = distanceBetweenSystems(site, near)
    const backward = distanceBetweenSystems(near, site)
    expect(forward.distance).toBeCloseTo(backward.distance, 9)
    const crossRegion = distanceBetweenSystems(site, { ...site, region: 0x240f })
    expect(crossRegion.error).toBe('NO_ROUTE')
    const crossUniverse = distanceBetweenSystems(site, { ...site, universeId: 'other' })
    expect(crossUniverse.error).toBe('CROSS_UNIVERSE_UNAVAILABLE')
  })
})