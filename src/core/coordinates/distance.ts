/**
 * 公开的坐标距离纯函数。
 *
 * 这里只做空间几何与单位换算；曲速射程、星色门禁与航线由 `logic/warp` 叠加。
 * 恒星系位置来自服务端密钥驱动的三维星表，因此调用方必须传入星表密钥。
 */
import { type CellKey, systemPosition as catalogPosition, type Point3 } from '@/logic/starcatalog/cell'
import { CoordinateError, type SiteCoordinate, type SystemCoordinate, sameSite, sameSystem } from './fields'

export const AU_TO_KM = 149_597_870.7
export const LY_TO_AU = 63_241.077

export type Point = Point3

export type DistanceErrorCode = 'NO_ROUTE' | 'UNKNOWN_DISTANCE' | 'CROSS_UNIVERSE_UNAVAILABLE'
export type DistanceKind =
  | 'same-site'
  | 'planet-satellite'
  | 'satellite-satellite'
  | 'intra-system'
  | 'intra-galaxy'
  | 'cross-region'
  | 'cross-universe'

export interface DistanceResult {
  kind: DistanceKind
  distance: number
  unit: 'AU' | 'ly' | 'km'
  error?: DistanceErrorCode
}

export const systemPosition = (coordinate: SystemCoordinate, key: CellKey): Point =>
  catalogPosition(coordinate.system, key, coordinate.universeId, coordinate.region)

export const pointDistance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

const fail = (kind: DistanceKind, error: DistanceErrorCode): DistanceResult => ({
  kind,
  distance: 0,
  unit: 'ly',
  error
})

/** 恒星系到恒星系的三维直线距离；只有同宇宙、同发行区才定义。 */
export const distanceBetweenSystems = (a: SystemCoordinate, b: SystemCoordinate, key: CellKey): DistanceResult => {
  if (a.universeId !== b.universeId) return fail('cross-universe', 'CROSS_UNIVERSE_UNAVAILABLE')
  if (sameSystem(a, b)) return { kind: 'intra-system', distance: 0, unit: 'ly' }
  if (a.region !== b.region) return fail('cross-region', 'NO_ROUTE')
  return {
    kind: 'intra-galaxy',
    distance: pointDistance(systemPosition(a, key), systemPosition(b, key)),
    unit: 'ly'
  }
}

export interface BodyOrbit {
  planet: number
  satellite: number
  planetOrbitAu: number
  satelliteOrbitAu?: number
}

const keyOf = (body: BodyOrbit): string => `${body.planet}:${body.satellite}`

/** 同一恒星系内的天体距离；轨道数据由恒星系档案提供。 */
export const distanceBetweenBodies = (
  a: BodyOrbit,
  b: BodyOrbit,
  orbits: Map<string, BodyOrbit> = new Map()
): DistanceResult => {
  const left = orbits.get(keyOf(a)) ?? a
  const right = orbits.get(keyOf(b)) ?? b
  if (left.planet === right.planet && left.satellite === right.satellite) {
    return { kind: 'same-site', distance: 0, unit: 'AU' }
  }
  const planetGap = Math.abs(left.planetOrbitAu - right.planetOrbitAu)
  if (left.planet === right.planet) {
    const leftMoon = left.satelliteOrbitAu ?? 0
    const rightMoon = right.satelliteOrbitAu ?? 0
    if (left.satellite === 0 || right.satellite === 0) {
      return { kind: 'planet-satellite', distance: left.satellite === 0 ? rightMoon : leftMoon, unit: 'AU' }
    }
    return { kind: 'satellite-satellite', distance: leftMoon + rightMoon, unit: 'AU' }
  }
  if (left.satellite === 0 && right.satellite === 0) {
    return { kind: 'intra-system', distance: planetGap, unit: 'AU' }
  }
  return {
    kind: 'intra-system',
    distance: planetGap + (left.satelliteOrbitAu ?? 0) + (right.satelliteOrbitAu ?? 0),
    unit: 'AU'
  }
}

/** 显示层单位：同一行星/卫星小于 0.01 AU 用 km，否则行星系用 AU、星际用 ly。 */
export const formatDistance = (result: DistanceResult): string => {
  if (result.error) return result.error
  if (result.unit === 'ly') return `${result.distance.toFixed(2)} ly`
  if (result.unit === 'AU' && result.distance < 0.01) return `${Math.round(result.distance * AU_TO_KM)} km`
  return `${result.distance.toFixed(3)} ${result.unit}`
}

export const assertSameUniverse = (a: SiteCoordinate, b: SiteCoordinate): void => {
  if (a.universeId !== b.universeId) {
    throw new CoordinateError('CROSS_UNIVERSE_UNAVAILABLE', '跨宇宙没有普通航线')
  }
}

export const siteDistance = (
  a: SiteCoordinate,
  b: SiteCoordinate,
  key: CellKey,
  orbits: Map<string, BodyOrbit> = new Map()
): DistanceResult => {
  assertSameUniverse(a, b)
  if (sameSite(a, b)) return { kind: 'same-site', distance: 0, unit: 'AU' }
  if (sameSystem(a, b)) {
    if (!orbits.has(`${a.planet}:${a.satellite}`) || !orbits.has(`${b.planet}:${b.satellite}`)) {
      return { kind: 'intra-system', distance: 0, unit: 'AU', error: 'UNKNOWN_DISTANCE' }
    }
    return distanceBetweenBodies(
      { planet: a.planet, satellite: a.satellite, planetOrbitAu: 0 },
      { planet: b.planet, satellite: b.satellite, planetOrbitAu: 0 },
      orbits
    )
  }
  return distanceBetweenSystems(a, b, key)
}
