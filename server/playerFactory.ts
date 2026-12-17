/**
 * 新玩家/母星创建：把坐标校验与初始存档构造从 Room 中拆出。
 *
 * 自 v10 起不再自动挑选「起始太阳系」：母星必须落在账号档案里的真实坐标，
 * 被占用时返回明确错误，由入口页改选后重试。
 */

import { visualForHomeworldBiome } from '@/core/arrivalHomeworld'
import { deserializeSiteCoordinate, discoveredSystemKey } from '@/core/coordinates'
import type { ArrivalPlanetType } from '@/core/protocol'
import type { World } from '@/core/types'
import { replaceArray } from '@/core/world'
import * as planetLogic from '@/logic/planetLogic'
import * as playerBootstrap from '@/logic/playerBootstrap'
import type { Biome as WorldgenBiome } from '@/logic/worldgen'
import type { Player, PlayerSpawn } from '@/types/game'
import type { Account, ServerState } from './state'

/** 所选轨道已被其他玩家的母星占用。 */
export class HomeworldOccupied extends Error {}

/** 坐标不属于当前周目，或恒星系/轨道越界。 */
export class HomeworldInvalid extends Error {}

/** 账号没有母星坐标（旧客户端或档案损坏）。 */
export class HomeworldRequired extends Error {}

/** 让 World 里的 players 数组与存档保持一致（就地更新，避免断开引用） */
export const syncWorldPlayers = (state: ServerState, world: World): void => {
  const players = Object.values(state.players)
  if (!world.players) {
    world.players = players
  } else {
    replaceArray(world.players, players)
  }
  if (players.length > 0 && !players.includes(world.player)) {
    world.player = players[0]
  }
}

const WORLDGEN_BIOME_TO_ARRIVAL: Record<WorldgenBiome, ArrivalPlanetType> = {
  lush: 'lush',
  rocky: 'rocky',
  ocean: 'ocean',
  desert: 'desert',
  frozen: 'frozen',
  toxic: 'toxic',
  lava: 'lava',
  gas: 'gas',
  barren: 'barren',
  superEarth: 'lush',
  crystal: 'desert',
  radioactive: 'toxic'
}

/**
 * 按 `spawn` 创建首档：权威地点来自注册表。
 * 同一 `spawn` 重试会得到同一颗行星，不会重新选址。
 */
const createPlayerFromSpawn = (state: ServerState, account: Account, spawn: PlayerSpawn): Player => {
  const registry = state.coordinateRegistry
  const coordinate = deserializeSiteCoordinate(spawn.coordinate)
  if (coordinate.universeId !== state.universeId) throw new HomeworldInvalid()
  const entry = registry?.findSystem(coordinate.universeId, coordinate.region, coordinate.galaxy, coordinate.system)
  if (!entry || entry.status !== 'active') throw new HomeworldInvalid()
  const profile = entry.record.planets.find(item => item.index === coordinate.planet)
  if (!profile || !profile.homeworldEligible) throw new HomeworldInvalid()

  const displayName = account.profile?.displayName?.trim() || account.name
  const player = playerBootstrap.initializePlayer(account.id, displayName)
  player.profile = { ...(account.profile ?? { bio: '', avatarUrl: '' }) }
  player.lastSeenAt = Date.now()
  player.spawn = spawn

  const planetId = `planet_${account.id}_1`
  const home = planetLogic.createInitialPlanet(account.id, spawn.name?.trim() || `母星 ${coordinate.planet}`, {
    position: {
      galaxy: Number(BigInt(`0x${coordinate.galaxy}`)),
      system: Number(coordinate.system),
      position: coordinate.planet
    },
    visualId: visualForHomeworldBiome(WORLDGEN_BIOME_TO_ARRIVAL[profile.biome] ?? 'rocky')
  })
  home.id = planetId
  home.coordinate = spawn.coordinate
  home.templateId = spawn.templateId
  home.templateVersion = spawn.templateVersion
  home.baseId = `base_${planetId}`
  player.planets = [home]
  player.homeworldPlanetId = home.id
  player.discoveredSystems = {
    [discoveredSystemKey(coordinate)]: { at: Date.now() }
  }
  player.currentSystem = {
    universeId: coordinate.universeId,
    region: coordinate.region,
    system: coordinate.system.toString()
  }
  player.points = 0
  state.players[player.id] = player
  return player
}

/** 创建并写入一份新的玩家存档；返回同一个 Player 引用 */
export const createPlayerForAccount = (
  state: ServerState,
  account: Account,
  onCreated?: (player: Player) => void
): Player => {
  const spawn = account.profile?.spawns?.[state.universeId]
  if (!spawn) throw new HomeworldRequired()
  const player = createPlayerFromSpawn(state, account, spawn)
  onCreated?.(player)
  return player
}

