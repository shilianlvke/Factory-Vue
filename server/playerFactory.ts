/**
 * 新玩家/母星创建：把坐标分配与初始存档构造从 Room 中拆出。
 */
import type { Planet, Position, Player } from '@/types/game'
import type { World } from '@/core/types'
import { getWorldLayout } from '@/core/galaxyContext'
import { positionKey, replaceArray } from '@/core/world'
import { getPlanetProfile } from '@/logic/galaxyGen'
import { generatePlanetName } from '@/logic/nameGenerator'
import * as gameLogic from '@/logic/gameLogic'
import * as planetLogic from '@/logic/planetLogic'
import type { Account, ServerState } from './state'

const isPositionOccupied = (state: ServerState, position: Position): boolean => {
  const key = positionKey(position)
  if (state.planets[key]) return true
  for (const player of Object.values(state.players)) {
    for (const planet of player.planets) {
      if (positionKey(planet.position) === key) return true
    }
  }
  return false
}

/**
 * 新玩家母星优先落在「乐土」（lush）：
 * 只在 danger=1 的恒星系里找 lush 轨道，找不到再退回普通分配。
 */
const allocateParadisePosition = (state: ServerState, world: World): Position | null => {
  const layout = getWorldLayout(world)
  const cycle = world.cycle ?? 1
  const safeSystems = layout.regions.flatMap(region => region.systems).filter(system => system.danger === 1)

  for (const system of safeSystems) {
    for (let orbit = 1; orbit <= 10; orbit += 1) {
      const profile = getPlanetProfile(layout.seed, cycle, system.region, system.index, orbit)
      if (profile.biome !== 'lush') continue
      const candidate: Position = { galaxy: system.galaxy, system: system.index, position: orbit }
      if (!isPositionOccupied(state, candidate)) return candidate
    }
  }
  return null
}

const allocateHomePosition = (state: ServerState): Position => {
  for (let galaxy = 1; galaxy <= 9; galaxy++) {
    for (let system = 1; system <= 10; system++) {
      for (let position = 1; position <= 10; position++) {
        const candidate = { galaxy, system, position }
        if (!isPositionOccupied(state, candidate)) return candidate
      }
    }
  }
  // 兜底（理论上 900 个坐标足够）
  return { galaxy: 1, system: 1, position: 1 }
}

const createHomePlanet = (state: ServerState, world: World, account: Account): Planet => {
  const position = allocateParadisePosition(state, world) ?? allocateHomePosition(state)
  // 母星名与语言无关：用账号 id 派生的程序化英文名（同一账号永远同名）
  const planet = planetLogic.createInitialPlanet(account.id, generatePlanetName(`home:${account.id}`))
  planet.id = `planet_${account.id}_1`
  planet.position = position
  return planet
}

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

/** 创建并写入一份新的玩家存档；返回同一个 Player 引用 */
export const createPlayerForAccount = (
  state: ServerState,
  world: World,
  account: Account,
  onCreated?: (player: Player) => void
): Player => {
  const player: Player = gameLogic.initializePlayer(account.id, account.name)
  // 账号资料是权威来源；新档（含删除存档后重建）也要带上头像/简介
  player.profile = { ...(account.profile ?? { bio: '', avatarUrl: '' }) }
  player.lastSeenAt = Date.now()
  player.planets = [createHomePlanet(state, world, account)]
  player.points = 0
  state.players[player.id] = player
  onCreated?.(player)
  return player
}
