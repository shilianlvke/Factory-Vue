import type { Planet, Player } from '@/types/game'
import { createFactoryAccount } from './factory/account'

/**
 * 玩家存档的最小初始状态：空行星表、空工厂账户、零积分。
 * 星图与服务端共用这里的槽位与坐标键工具。
 */
export const initializePlayer = (playerId: string, playerName: string = 'Commander'): Player => ({
  id: playerId,
  name: playerName,
  cycle: 1,
  planets: [],
  factory: createFactoryAccount(),
  fleetMissions: [],
  points: 0
})

/** 新存档判定：还没有任何行星 */
export const needsPlayerInit = (planets: Planet[]): boolean => planets.length === 0

/** 恒星系内的行星槽位：工厂版只维护槽位序号，行星由扫描结果填充 */
export const systemSlotPositions = (
  _galaxy: number,
  _system: number,
  count: number = 10
): Array<{ position: number; planet: Planet | null }> =>
  Array.from({ length: count }, (_, index) => ({ position: index + 1, planet: null }))

/** 星系坐标键：galaxy:system:position */
export const positionKeyOf = (galaxy: number, system: number, position: number): string =>
  `${galaxy}:${system}:${position}`
