import type { Planet } from '@/types/game'
import type { PlanetVisualId } from '@/config/planetVisualIds'
import { randomPlanetVisualId } from '@/config/planetVisualIds'

export interface InitialPlanetOptions {
  visualId?: PlanetVisualId
  /** 银河坐标；入口只提供合法范围内的候选值 */
  position?: { galaxy: number; system: number; position: number }
}

/**
 * 创建初始星球（工厂版只保留身份与坐标）。
 * 资源、建筑、舰船、生产全部在 Player.factory。
 */
export const createInitialPlanet = (
  playerId: string,
  planetName: string = 'Home Planet',
  options: InitialPlanetOptions = {}
): Planet => ({
  id: 'planet1',
  name: planetName,
  ownerId: playerId,
  visualId: options.visualId ?? randomPlanetVisualId(),
  position: options.position ?? { galaxy: 1, system: 1, position: 1 }
})
