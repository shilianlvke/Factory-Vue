/**
 * 公开的坐标距离纯函数。
 *
 * 这里只做空间几何与单位换算；航道封锁、扫描状态、门成本等由调用方按
 * 当前世界状态叠加，不写回坐标。
 */
import { sha256Hex } from '@/core/sha256'
import {
  type SiteCoordinate,
  type SystemCoordinate,
  CoordinateError,
  sameSite,
  sameSystem
} from './fields'

export const S_REGION_LY = 6000
export const S_GALAXY_LY = 1200
export const AU_TO_KM = 149_597_870.7
export const LY_TO_AU = 63_241.077

export interface Point {
  x: number
  y: number
}

export type DistanceErrorCode = 'NO_ROUTE' | 'UNKNOWN_DISTANCE' | 'CROSS_UNIVERSE_UNAVAILABLE'
export type DistanceKind =
  | 'same-site'
  | 'planet-satellite'
  | 'satellite-satellite'
  | 'intra-system'
  | 'intra-galaxy'
  | 'intra-region'
  | 'cross-region'
  | 'cross-universe'

export interface DistanceResult {
  kind: DistanceKind
  distance: number
  unit: 'AU' | 'ly' | 'km'
  error?: DistanceErrorCode
}

const hashUnit = (domain: string, ...parts: Array<string | number | bigint>): number => {
  const hex = sha256Hex(`factory:${domain}:${parts.join(':')}`).slice(0, 16)
  return Number(BigInt(`0x${hex}`)) / 2 ** 64
}

const discPoint = (domain: string, radius: number, ...parts: Array<string | number | bigint>): Point => {
  const rho = radius * Math.sqrt(hashUnit(`${domain}-rho`, ...parts))
  const theta = 2 * Math.PI * hashUnit(`${domain}-theta`, ...parts)
  return { x: rho * Math.cos(theta), y: rho * Math.sin(theta) }
}

export const regionCenter = (region: number): Point => discPoint('region-center', S_REGION_LY, region)

export const galaxyCenter = (universeId: string, region: number, galaxy: bigint): Point => {
  const center = regionCenter(region)
  const offset = discPoint('galaxy-center', Math.max(0, S_REGION_LY - S_GALAXY_LY), universeId, region, galaxy)
  return { x: center.x + offset.x, y: center.y + offset.y }
}

export const systemPosition = (coordinate: SystemCoordinate): Point => {
  const center = galaxyCenter(coordinate.universeId, coordinate.region, coordinate.galaxy)
  const offset = discPoint('system-position', S_GALAXY_LY, coordinate.universeId, coordinate.region, coordinate.galaxy, coordinate.system)
  return { x: center.x + offset.x, y: center.y + offset.y }
}

export const pointDistance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)

const fail = (kind: DistanceKind, error: DistanceErrorCode): DistanceResult => ({
  kind,
  distance: 0,
  unit: 'ly',
  error
})

/** 恒星系到恒星系的几何/航道近似距离；同宇宙才定义。 */
export const distanceBetweenSystems = (a: SystemCoordinate, b: SystemCoordinate): DistanceResult => {
  if (a.universeId !== b.universeId) return fail('cross-universe', 'CROSS_UNIVERSE_UNAVAILABLE')
  if (sameSystem(a, b)) return { kind: 'intra-system', distance: 0, unit: 'ly' }
  if (a.region !== b.region) return fail('cross-region', 'NO_ROUTE')

  if (a.galaxy === b.galaxy) {
    return {
      kind: 'intra-galaxy',
      distance: pointDistance(systemPosition(a), systemPosition(b)) * 1.25,
      unit: 'ly',
      error: undefined
    }
  }

  const centerA = galaxyCenter(a.universeId, a.region, a.galaxy)
  const centerB = galaxyCenter(b.universeId, b.region, b.galaxy)
  return {
    kind: 'intra-region',
    distance: pointDistance(centerA, centerB) + S_GALAXY_LY * 0.5,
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
  return distanceBetweenSystems(a, b)
}