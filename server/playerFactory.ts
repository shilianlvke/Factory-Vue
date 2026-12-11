/**
 * 新玩家/母星创建：把坐标分配与初始存档构造从 Room 中拆出。
 */
import { randomBytes } from 'node:crypto'
import type { Planet, Position, Player } from '@/types/game'
import type { World } from '@/core/types'
import { getWorldLayout } from '@/core/galaxyContext'
import { positionKey, replaceArray } from '@/core/world'
import { getPlanetProfile } from '@/logic/galaxyGen'
import { generatePlanetName } from '@/logic/nameGenerator'
import { positionOfHomeworld, STARTING_BODIES, visualForArrivalPlanet } from '@/core/arrivalHomeworld'
import * as gameLogic from '@/logic/gameLogic'
import * as planetLogic from '@/logic/planetLogic'
import type { Account, ServerState } from './state'

/** 星图没有完整空置的起始恒星系。 */
export class StartingSystemUnavailable extends Error {}

const systemKey = ({ galaxy, system }: Position): string => galaxy + ':' + system

const allocateStartingSystem = (state: ServerState, world: World, orbit: number): Position => {
  const occupied = new Set(Object.values(state.planets).map(planet => systemKey(planet.position)))
  for (const player of Object.values(state.players)) {
    for (const planet of player.planets) occupied.add(systemKey(planet.position))
  }
  const available = getWorldLayout(world).regions.flatMap(region => region.systems)
    .filter(system => !occupied.has(system.galaxy + ':' + system.index))
  const system = available.find(candidate => candidate.danger === 1) ?? available[0]
  if (!system) throw new StartingSystemUnavailable()
  return { galaxy: system.galaxy, system: system.index, position: orbit }
}

const isPositionOccupied = (state: ServerState, position: Position): boolean => {
  const key = positionKey(position)
  if (state.planets[key]) return true
  for (const player of Object.values(state.players)) {
    for (const planet of player.planets) {
      if (systemKey(planet.position) === systemKey(position)) return true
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
  throw new StartingSystemUnavailable()
}

const createHomePlanet = (state: ServerState, world: World, account: Account): Planet => {
  const selected = account.profile?.homeworld
  if (selected?.startingBody) {
    const body = STARTING_BODIES[selected.startingBody]
    const planet = planetLogic.createInitialPlanet(account.id, body.name, {
      position: allocateStartingSystem(state, world, body.orbit),
      visualId: visualForArrivalPlanet(body.planetType)
    })
    state.addressPrefix ??= randomBytes(6).toString('hex')
    const systemCode = randomBytes(8).toString('hex')
    const orbitCode = body.orbit.toString(16).padStart(4, '0')
    planet.systemTemplate = 'solar'
    planet.siteAddress = `${state.addressPrefix}:0001:${systemCode}:${orbitCode}:0001`
    return planet
  }
  const selectedPosition = selected ? positionOfHomeworld(selected) : null
  const useSelection = Boolean(selectedPosition && !isPositionOccupied(state, selectedPosition))
  const position = useSelection && selectedPosition ? selectedPosition : allocateParadisePosition(state, world) ?? allocateHomePosition(state)
  // 母星名与语言无关：优先使用抵达协议里玩家看到的名称；旧账号回退到程序化英文名
  const name = useSelection && selected?.label ? selected.label : generatePlanetName(`home:${account.id}`)
  const planet = planetLogic.createInitialPlanet(account.id, name, {
    ...(useSelection && selected ? { visualId: visualForArrivalPlanet(selected.planetType) } : {}),
    position
  })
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
  // 游戏内展示名与入口档案保持一致；账号 id 仍是权威标识。
  const displayName = account.profile?.displayName?.trim() || account.name
  const player: Player = gameLogic.initializePlayer(account.id, displayName)
  // 账号资料是权威来源；新档（含删除存档后重建）也要带上头像/简介
  player.profile = { ...(account.profile ?? { bio: '', avatarUrl: '' }) }
  player.lastSeenAt = Date.now()
  const home = createHomePlanet(state, world, account)
  home.id = `planet_${account.id}_1`
  player.planets = [home]
  player.points = 0
  state.players[player.id] = player
  onCreated?.(player)
  return player
}
