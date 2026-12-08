import type { Planet } from '@/types/game'
import { randomPlanetVisualId } from '@/config/planetVisualIds'

/**
 * 创建初始星球（工厂版只保留身份与坐标）。
 * 资源、建筑、舰船、生产全部在 Player.factory。
 */
export const createInitialPlanet = (playerId: string, planetName: string = 'Home Planet'): Planet => ({
  id: 'planet1',
  name: planetName,
  ownerId: playerId,
  visualId: randomPlanetVisualId(),
  position: { galaxy: 1, system: 1, position: 1 }
})
