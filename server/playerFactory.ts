/**
 * 新玩家/母星创建：把坐标校验与初始存档构造从 Room 中拆出。
 *
 * 自 v10 起不再自动挑选「起始太阳系」：母星必须落在账号档案里的真实坐标，
 * 被占用时返回明确错误，由入口页改选后重试。
 */

import { cycleOfGalaxy, regionOfGalaxy } from '@/config/galaxyConfig'
import { visualForHomeworldBiome } from '@/core/arrivalHomeworld'
import { deserializeSiteCoordinate, discoveredSystemKey } from '@/core/coordinates'
import { getWorldLayout } from '@/core/galaxyContext'
import type { ArrivalPlanetType } from '@/core/protocol'
import type { World } from '@/core/types'
import { positionKey, replaceArray } from '@/core/world'
import { getPlanetProfile } from '@/logic/galaxyGen'
import { BIOME_LABEL, HOMEWORLD_ORBIT_COUNT, ORBIT_ROMAN } from '@/logic/homeworld'
import * as planetLogic from '@/logic/planetLogic'
import * as playerBootstrap from '@/logic/playerBootstrap'
import type { Biome as WorldgenBiome } from '@/logic/worldgen'
import type { Planet, Player, PlayerSpawn, Position } from '@/types/game'
import type { Account, ServerState } from './state'
import { allocateViewPosition } from './viewSlots'

/** 所选轨道已被其他玩家的母星占用。 */
export class HomeworldOccupied extends Error {}

/** 坐标不属于当前周目，或恒星系/轨道越界。 */
export class HomeworldInvalid extends Error {}

/** 账号没有母星坐标（旧客户端或档案损坏）。 */
export class HomeworldRequired extends Error {}

/** 只按“精确轨道”判断占用：同一恒星系的不同轨道可以容纳不同玩家。 */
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

export interface HomeworldAvailability {
  valid: boolean
  occupied: boolean
  reason?: 'cycle' | 'system' | 'orbit'
}

/** 出生坐标预检：与真正建号共用同一套周目、恒星系、轨道与占用规则。 */
export const checkHomeworldAvailability = (
  state: ServerState,
  world: World,
  selected: { galaxy: number; system: number; orbit: number }
): HomeworldAvailability => {
  const layout = getWorldLayout(world)
  const cycle = world.cycle ?? 1
  if (cycleOfGalaxy(selected.galaxy) !== cycle) return { valid: false, occupied: false, reason: 'cycle' }
  const region = regionOfGalaxy(selected.galaxy)
  const system = layout.systemIndex.get(`${cycle}:${region}:${selected.system}`)
  if (!system) return { valid: false, occupied: false, reason: 'system' }
  if (selected.orbit < 1 || selected.orbit > HOMEWORLD_ORBIT_COUNT) {
    return { valid: false, occupied: false, reason: 'orbit' }
  }
  return {
    valid: true,
    occupied: isPositionOccupied(state, { galaxy: selected.galaxy, system: selected.system, position: selected.orbit })
  }
}

const createHomePlanet = (state: ServerState, world: World, account: Account): Planet => {
  const selected = account.profile?.homeworld
  if (!selected) throw new HomeworldRequired()

  const layout = getWorldLayout(world)
  const cycle = world.cycle ?? 1
  const availability = checkHomeworldAvailability(state, world, selected)
  if (!availability.valid) throw new HomeworldInvalid()
  if (availability.occupied) throw new HomeworldOccupied()

  const region = regionOfGalaxy(selected.galaxy)
  const system = layout.systemIndex.get(`${cycle}:${region}:${selected.system}`)!
  const position: Position = {
    galaxy: selected.galaxy,
    system: selected.system,
    position: selected.orbit
  }

  const profile = getPlanetProfile(layout.seed, cycle, region, selected.system, selected.orbit)
  const name =
    selected.label?.trim() || `${BIOME_LABEL[profile.biome]}·${system.name} ${ORBIT_ROMAN[selected.orbit - 1]}`

  // 服务端是地貌的权威来源：把客户端草稿回写为种子推导结果，后续快照/恢复都一致。
  account.profile = {
    ...(account.profile ?? { bio: '', avatarUrl: '', displayName: '' }),
    homeworld: { ...selected, planetType: profile.biome, label: name }
  }

  return planetLogic.createInitialPlanet(account.id, name, {
    position,
    visualId: visualForHomeworldBiome(profile.biome)
  })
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
 * 按 `spawn` 创建首档：权威地点来自注册表，`position` 只是旧星图渲染槽位。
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
    position: allocateViewPosition(state, coordinate),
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
    [discoveredSystemKey(coordinate)]: { at: Date.now(), scans: 1 }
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
  world: World,
  account: Account,
  onCreated?: (player: Player) => void
): Player => {
  const spawn = account.profile?.spawns?.[state.universeId]
  const player = spawn ? createPlayerFromSpawn(state, account, spawn) : createLegacyPlayer(state, world, account)
  onCreated?.(player)
  return player
}

/** 旧账号没有 `spawn` 时的存储边界迁移：按抵达档案里的母星坐标建首档。 */
const createLegacyPlayer = (state: ServerState, world: World, account: Account): Player => {
  // 游戏内展示名与入口档案保持一致；账号 id 仍是权威标识。
  const displayName = account.profile?.displayName?.trim() || account.name
  const player: Player = playerBootstrap.initializePlayer(account.id, displayName)
  // 账号资料是权威来源；新档（含删除存档后重建）也要带上头像/简介
  player.profile = { ...(account.profile ?? { bio: '', avatarUrl: '' }) }
  player.lastSeenAt = Date.now()
  const home = createHomePlanet(state, world, account)
  home.id = `planet_${account.id}_1`
  player.planets = [home]
  player.homeworldPlanetId = home.id
  player.points = 0
  state.players[player.id] = player
  return player
}
