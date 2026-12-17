/** 单机星图：只投影本机母星所在恒星系，不生成或推算其他坐标。 */
import type { SerializedSiteCoordinate } from '@/core/coordinates'
import type { StarmapSystemDetailView } from '@/core/protocol'
import type { Planet } from '@/types/game'
import type { StarMapProvider } from './starMapClient'

export interface LocalHomeSite {
  coordinate: SerializedSiteCoordinate
  planet?: Planet
}

const galaxyDecimal = (coordinate: SerializedSiteCoordinate): string => BigInt(`0x${coordinate.galaxy}`).toString()
const systemDecimal = (coordinate: SerializedSiteCoordinate): string => BigInt(`0x${coordinate.system}`).toString()
const regionDecimal = (coordinate: SerializedSiteCoordinate): number => Number.parseInt(coordinate.region, 16)

/** 单机没有服务端注册表，只返回本机已存在的母星系统。 */
export const createLocalStarMapProvider = (home: () => LocalHomeSite | null): StarMapProvider => ({
  async local(_universeId, region) {
    const site = home()
    if (!site) {
      return {
        region,
        anchor: { system: '0', position: { x: 0, y: 0, z: 0 } },
        maxHops: 5,
        extentLy: 1,
        warpRangeLy: 4,
        systems: [],
        links: [],
        frontier: []
      }
    }
    return {
      region,
      anchor: { system: systemDecimal(site.coordinate), position: { x: 0, y: 0, z: 0 } },
      maxHops: 5,
      extentLy: 1,
      warpRangeLy: 4,
      systems: [
        {
          system: systemDecimal(site.coordinate),
          position: { x: 0, y: 0, z: 0 },
          distanceLy: 0,
          depth: 0,
          starClass: 'yellow',
          starCount: 1,
          planetCount: 1,
          satelliteCount: 0,
          scanned: true,
          visited: true,
          registered: true
        }
      ],
      links: [],
      frontier: []
    }
  },

  async system(_universeId, _region, galaxy, system) {
    const site = home()
    if (!site || galaxyDecimal(site.coordinate) !== galaxy || systemDecimal(site.coordinate) !== system) {
      throw new Error('SYSTEM_NOT_FOUND')
    }
    const detail: StarmapSystemDetailView = {
      galaxy,
      system,
      starClass: 'yellow',
      starCount: 1,
      planetCount: 1,
      satelliteCount: 0,
      scanned: true,
      planets: [
        {
          index: site.coordinate.planet,
          biome: 'lush',
          size: 'medium',
          hazard: 'none',
          habitability: 0.65,
          resourceBias: 'balanced',
          richness: 1,
          satelliteCount: 0,
          homeworldEligible: true
        }
      ],
      neighbors: []
    }
    return detail
  }
})

export const localRegionOf = (coordinate: SerializedSiteCoordinate): number => regionDecimal(coordinate)
