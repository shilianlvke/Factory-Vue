import { clearCharacterTraces } from './character/service'
import { syncGlobalMarketMirror } from '@/logic/factory/globalMarket'
/**
 * 存档后台门面：存档摘要、重置、删除、恢复、迁移与立即落盘。
 *
 * 后台管理与 Room 都通过这里操作玩家存档，避免把存档领域逻辑散落在房间里。
 */
import { requestSave } from './db/operations'
import type { Player } from '@/types/game'
import type { World } from '@/core/types'
import { deserializeSiteCoordinate } from '@/core/coordinates'
import { positionKey } from '@/core/world'
import { createFactoryAccount } from '@/logic/factory/account'
import type { PluginSupervisor } from '@/plugins/supervisor'
import type { Account, ServerState } from './state'
import type { SessionRegistry } from './sessionRegistry'

export interface SaveMigrationResult {
  ok: boolean
  error?: 'target_not_found' | 'source_not_found' | 'same_player'
  /** 迁移前目标是否在线（用于后台提示“已断开”） */
  targetOnline: boolean
  /** 迁移前源是否在线 */
  sourceOnline: boolean
}

export interface SaveAdminHost {
  readonly state: ServerState
  readonly sessions: SessionRegistry
  readonly world: World
  plugins(): PluginSupervisor | null
  dataDir(): string
  kick(playerId: string, reason?: string): boolean
  syncPlayers(): void
  markDirty(): void
  markPlayerDirty(playerId: string): void
  clearPlayerDirty(playerId: string): void
  createPlayer(account: Account): Player
}

export class SaveAdminFacade {
  private readonly host: SaveAdminHost

  constructor(host: SaveAdminHost) {
    this.host = host
  }

  private clearOrders(playerId: string) {
    const market = this.host.world.globalMarket
    if (market) market.orders = market.orders.filter(o => o.ownerId !== playerId)
    syncGlobalMarketMirror(this.host.world)
  }

  /** 玩家存档摘要（在线状态 + 存档元信息） */
  playerSaveSummaries(): Array<{
    id: string
    name: string
    accountId: string
    online: boolean
    points: number
    cycle: number
    planets: number
    lastSeenAt?: number
    saveMeta?: Player['saveMeta']
  }> {
    return Object.values(this.host.state.players)
      .sort((a, b) => (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0))
      .map(player => ({
        id: player.id,
        name: player.name,
        accountId: player.id,
        online: this.host.sessions.has(player.id),
        points: player.points,
        cycle: player.cycle ?? 1,
        planets: player.planets.length,
        lastSeenAt: player.lastSeenAt,
        saveMeta: player.saveMeta
      }))
  }

  /** 重置玩家进度：保留账号、身份与母星，工厂/科技/发现等回到新档 */
  resetPlayerSave(playerId: string): { ok: boolean; wasOnline: boolean } {
    const player = this.host.state.players[playerId]
    if (!player) return { ok: false, wasOnline: false }
    const wasOnline = this.host.sessions.has(playerId)
    this.host.kick(playerId, 'save_reset')
    player.factory = createFactoryAccount()
    this.clearOrders(playerId)
    player.points = 0
    player.cycle = 1
    delete player.warpMission
    if (player.spawn) {
      try {
        const home = deserializeSiteCoordinate(player.spawn.coordinate)
        player.currentSystem = {
          universeId: home.universeId,
          region: home.region,
          system: home.system.toString()
        }
      } catch {
        delete player.currentSystem
      }
    } else {
      delete player.currentSystem
    }
    player.chatMessages = []
    player.discoveredSystems = {}
    player.lastSimulatedAt = Date.now()
    player.lastSeenAt = Date.now()
    delete player.saveMeta
    const home = player.planets[0]
    for (const planet of player.planets.slice(1)) {
      const key = positionKey(planet.position)
      if (this.host.state.planets[key]?.ownerId === playerId) delete this.host.state.planets[key]
    }
    player.planets = home ? [home] : []
    this.host.markPlayerDirty(playerId)
    this.host.markDirty()
    this.host.syncPlayers()
    return { ok: true, wasOnline }
  }

  /** 删除玩家在线存档（账号保留，下次登录创建新档） */
  deletePlayerSave(playerId: string): { ok: boolean; wasOnline: boolean } {
    if (!this.host.state.players[playerId]) return { ok: false, wasOnline: false }
    const wasOnline = this.host.sessions.has(playerId)
    this.host.kick(playerId, 'save_deleted')
    this.removePlayerData(playerId)
    this.host.markDirty()
    this.host.syncPlayers()
    return { ok: true, wasOnline }
  }

  /** 用备份覆盖玩家存档（仅内存；落盘由自动存档/退出时完成） */
  replacePlayerSave(player: Player): boolean {
    if (!player || typeof player.id !== 'string' || !player.id) return false
    this.host.kick(player.id, 'save_restored')
    for (const [key, planet] of Object.entries(this.host.state.planets)) {
      if (planet.ownerId === player.id) delete this.host.state.planets[key]
    }
    const account = this.host.state.accounts[player.id]
    if (account) {
      player.name = account.name
      player.profile = { ...(account.profile ?? { bio: '', avatarUrl: '' }) }
    }
    if (player.factory?.factory) this.host.plugins()?.restoreState(player.factory.factory)
    this.host.state.players[player.id] = player
    this.host.markPlayerDirty(player.id)
    this.host.markDirty()
    this.host.syncPlayers()
    this.clearOrders(player.id)
    return true
  }

  /**
   * 把 `sourceId` 的存档迁移/复制到 `targetId`。
   *
   * - move：目标接管源进度，源玩家存档从世界与分片中移除（账号保留，下次登录新开档）；
   * - copy：源存档保持不变，目标获得一份进度副本。
   *
   * 目标账号的昵称、头像、简介、母星与本地偏好保留；只替换工厂、科技、资源、
   * 周目、发现等游戏进度。聊天记录不迁移，避免把源玩家的私聊带给另一个账号。
   */
  migratePlayerSave(targetId: string, sourceId: string, mode: 'move' | 'copy'): SaveMigrationResult {
    const sourceOnline = this.host.sessions.has(sourceId)
    if (targetId === sourceId) {
      return { ok: false, error: 'same_player', targetOnline: this.host.sessions.has(targetId), sourceOnline }
    }
    const source = this.host.state.players[sourceId]
    if (!source) {
      return { ok: false, error: 'source_not_found', targetOnline: this.host.sessions.has(targetId), sourceOnline }
    }
    const targetAccount = this.host.state.accounts[targetId]
    let target = this.host.state.players[targetId]
    if (!target) {
      if (!targetAccount) {
        return { ok: false, error: 'target_not_found', targetOnline: false, sourceOnline }
      }
      target = this.host.createPlayer(targetAccount)
    }

    const targetOnline = this.host.sessions.has(targetId)
    this.host.kick(targetId, 'save_migrated')
    if (mode === 'move') this.host.kick(sourceId, 'save_migrated')

    // 在线玩家的插件状态可能还在内存里，克隆前先捕获
    if (source.factory?.factory) this.host.plugins()?.captureState(source.factory.factory)
    const migrated = structuredClone(source)

    // 身份与本地偏好以目标为准；进度字段沿用源存档
    migrated.id = targetId
    migrated.name = targetAccount?.name ?? target.name
    migrated.profile = { ...(targetAccount?.profile ?? target.profile ?? { bio: '', avatarUrl: '' }) }
    // 母星归属以目标账号为准；源存档的 spawn 不能覆盖它，否则坐标归属与玩家位置会错位。
    migrated.homeworldPlanetId = target.homeworldPlanetId
    migrated.spawn = target.spawn
    migrated.planets = target.planets
    migrated.isGMEnabled = target.isGMEnabled
    migrated.tutorialProgress = target.tutorialProgress
    migrated.privacyAgreed = target.privacyAgreed
    migrated.dismissedHints = target.dismissedHints
    migrated.hintsEnabled = target.hintsEnabled
    migrated.backgroundEnabled = target.backgroundEnabled
    migrated.chatMessages = []
    migrated.lastSeenAt = Date.now()
    migrated.lastSimulatedAt = Date.now()
    if (migrated.factory) migrated.factory.lastActiveAt = Date.now()
    delete migrated.saveMeta

    if (migrated.factory?.factory) this.host.plugins()?.restoreState(migrated.factory.factory)

    this.host.state.players[targetId] = migrated
    if (mode === 'move') this.removePlayerData(sourceId)
    this.host.markPlayerDirty(targetId)
    this.host.markDirty()
    this.host.syncPlayers()
    this.clearOrders(targetId)
    return { ok: true, targetOnline, sourceOnline }
  }

  /** 从世界状态与分片中移除玩家存档 */
  removePlayerData(playerId: string): void {
    const player = this.host.state.players[playerId]
    if (player) {
      for (const planet of player.planets) {
        const key = positionKey(planet.position)
        if (this.host.state.planets[key]?.ownerId === playerId) delete this.host.state.planets[key]
      }
    }
    clearCharacterTraces(this.host.state, playerId, this.host.state.universeId)
    this.clearOrders(playerId)
    delete this.host.state.marketReceipts?.[playerId]
    delete this.host.state.players[playerId]
    this.host.clearPlayerDirty(playerId)
    this.host.markDirty()
    this.host.syncPlayers()
  }

  /** 请求在当前操作结束时提交，调用端在提交成功后才发布结果。 */
  persistNow(): boolean {
    this.host.markDirty()
    return requestSave()
  }
}
