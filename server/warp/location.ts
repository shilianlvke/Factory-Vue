/**
 * 玩家在星表中的当前位置：只保存恒星系地址，行星/卫星仍由母星与到访票据解析。
 */
import { assertSystem, deserializeSiteCoordinate, FIXED_GALAXY, type SiteCoordinate } from '@/core/coordinates'
import type { Player, PlayerSystemLocation } from '@/types/game'

export const systemLocationOf = (coordinate: SiteCoordinate): PlayerSystemLocation => ({
  universeId: coordinate.universeId,
  region: coordinate.region,
  system: coordinate.system.toString()
})

/** 当前恒星系坐标；缺省回落到 spawn，二者都不可用时返回 null。 */
export const currentSiteOf = (player: Player, universeId: string): SiteCoordinate | null => {
  const location = player.currentSystem
  if (location && location.universeId === universeId) {
    try {
      const system = BigInt(location.system)
      assertSystem(system)
      return {
        universeId,
        region: location.region,
        galaxy: FIXED_GALAXY,
        system,
        planet: 0,
        satellite: 0
      }
    } catch {
      return null
    }
  }
  if (!player.spawn) return null
  try {
    const coordinate = deserializeSiteCoordinate(player.spawn.coordinate)
    return coordinate.universeId === universeId ? coordinate : null
  } catch {
    return null
  }
}
