import { describe, expect, it } from 'vitest'
import {
  CoordinateError,
  deserializeSiteCoordinate,
  distanceBetweenSystems,
  FIXED_GALAXY,
  formatAligned,
  formatFixed,
  packCoordinate,
  parseCoordinateAddress,
  type SiteCoordinate,
  serializeSiteCoordinate,
  siteKey,
  systemFromOrdinal,
  unpackCoordinate
} from '@/core/coordinates'

const catalogKey = new TextEncoder().encode('coordinates-test-key')

const site: SiteCoordinate = {
  universeId: 'origin',
  region: 0x240e,
  galaxy: FIXED_GALAXY,
  system: systemFromOrdinal(0xd34f56),
  planet: 3,
  satellite: 0
}

describe('coordinates', () => {
  it('打包/解包 16/48/56/4/4', () => {
    const packed = packCoordinate(site)
    expect(packed >> 112n).toBe(0x240en)
    expect((packed >> 64n) & ((1n << 48n) - 1n)).toBe(FIXED_GALAXY)
    expect((packed >> 8n) & ((1n << 56n) - 1n)).toBe(site.system)
    expect(unpackCoordinate('origin', packed)).toEqual(site)
  })

  it('字段对齐与定长 8 段往返', () => {
    expect(formatAligned(site)).toBe('240e:aaaaaaaaaaaa:aaaaaa00d34f56:3:0')
    expect(formatFixed(site)).toBe('240e:aaaa:aaaa:aaaa:aaaa:aa00:d34f:5630')
    expect(parseCoordinateAddress('origin', '240e:aaaaaaaaaaaa:aaaaaa00d34f56:3:0')).toEqual(site)
    expect(parseCoordinateAddress('origin', '240e:aaaa:aaaa:aaaa:aaaa:aa00:d34f:5630')).toEqual(site)
    expect(siteKey(site)).toBe('240e:aaaa:aaaa:aaaa:aaaa:aa00:d34f:5630')
  })

  it('JSON 边界形式不丢 bigint 精度', () => {
    const serialized = serializeSiteCoordinate(site)
    expect(serialized).toEqual({
      universeId: 'origin',
      region: '240e',
      galaxy: 'aaaaaaaaaaaa',
      system: 'aaaaaa00d34f56',
      planet: 3,
      satellite: 0
    })
    expect(deserializeSiteCoordinate(serialized)).toEqual(site)
    expect(() => deserializeSiteCoordinate({ ...serialized, system: 'aaaaaa00000001' })).not.toThrow()
    expect(() => deserializeSiteCoordinate({ ...serialized, system: '1' })).toThrowError()
  })

  it('拒绝保留值、越界、非法字段数与非固定星系前缀', () => {
    expect(() => parseCoordinateAddress('origin', '0000:aaaaaaaaaaaa:aaaaaa00000001:1:0')).toThrowError(CoordinateError)
    expect(() => parseCoordinateAddress('origin', '240e::1:1:0')).toThrowError(CoordinateError)
    expect(() => parseCoordinateAddress('origin', '240e:aaaaaaaaaaaa:aaaaaa00000001:1')).toThrowError(CoordinateError)
    expect(() => parseCoordinateAddress('origin', '240e:aaaaaaaaaaaa:aaaaaa00000001:1:3')).toThrowError(CoordinateError)
    expect(() => parseCoordinateAddress('origin', '240e:aaaaaaaaaaaa:aaaaaa00000000:1:0')).toThrowError(CoordinateError)
    expect(() => parseCoordinateAddress('origin', '240e:aaaaaaaaaaaa:aaaaaaffffffff:1:0')).toThrowError(CoordinateError)
    expect(() => parseCoordinateAddress('origin', '240e:1:aaaaaa00000001:1:0')).toThrowError(CoordinateError)
    expect(() => parseCoordinateAddress('origin', '240e:aaaaaaaaaaaa:1:1:0')).toThrowError(CoordinateError)
  })

  it('距离零值、对称与跨区边界', () => {
    expect(distanceBetweenSystems(site, site, catalogKey)).toMatchObject({ kind: 'intra-system', distance: 0 })
    const near: SiteCoordinate = { ...site, system: systemFromOrdinal(0xd34f57) }
    const forward = distanceBetweenSystems(site, near, catalogKey)
    const backward = distanceBetweenSystems(near, site, catalogKey)
    expect(forward.kind).toBe('intra-galaxy')
    expect(forward.distance).toBeGreaterThan(0)
    expect(forward.distance).toBeCloseTo(backward.distance, 9)
    const crossRegion = distanceBetweenSystems(site, { ...site, region: 0x240f }, catalogKey)
    expect(crossRegion.error).toBe('NO_ROUTE')
    const crossUniverse = distanceBetweenSystems(site, { ...site, universeId: 'other' }, catalogKey)
    expect(crossUniverse.error).toBe('CROSS_UNIVERSE_UNAVAILABLE')
  })
})
