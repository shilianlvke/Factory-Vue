/**
 * 后台领域服务：后台管理只通过这里读写世界状态与账号。
 *
 * 目的：
 * - adminServer 不再直接访问 `ServerState.players` / `Room` 私有字段；
 * - 所有写操作（重置/删除/恢复/迁移/合并/踢下线）都有明确方法，便于审计与测试；
 * - 备份文件操作仍由 persist.ts 负责，本层只处理领域对象。
 */
import type { AccountSummary } from '@/core/protocol'
import type { Player } from '@/types/game'
import {
  deserializeSiteCoordinate,
  formatAligned,
  formatFixed,
  formatSystemAddress,
  parseCoordinateAddress,
  type SiteCoordinate
} from '@/core/coordinates'
import type { CoordinateRegistry, Tombstone } from '../registry'
import type { Account, ServerState } from '../state'
import type { AccountService } from '../accounts'
import type { AccountActionResult } from '../accounts'
import type { Room, SaveMigrationResult } from '../room'
import type { RoomServices } from '../roomServices'

export interface AdminServerStats {
  online: number
  players: number
  saves: number
  tick: number
  /** 等待结算的命令数，用于态势感知的积压判断 */
  queueDepth: number
}

export type AdminMergeResult =
  | {
      ok: true
      account: AccountSummary
      merged: { id: string; name: string }
      saveMigrated: boolean
      released: string[]
      adopted?: string
      releaseError?: string
    }
  | { ok: false; error: string }

export class AdminDomainService {
  private readonly room: Room
  private readonly accounts: AccountService
  private readonly state: ServerState

  constructor(room: Room, accounts: AccountService, state: ServerState) {
    this.room = room
    this.accounts = accounts
    this.state = state
  }

  stats(): AdminServerStats {
    return {
      online: this.room.onlineCount,
      players: this.room.playerCount,
      saves: Object.keys(this.state.players).length,
      tick: this.room.tickCount,
      queueDepth: this.room.commandQueueDepth
    }
  }

  listAccounts(): AccountSummary[] {
    return this.accounts.listAccounts()
  }

  findAccount(accountId: string): Account | undefined {
    return this.accounts.findById(accountId)
  }

  listSaveSummaries(): ReturnType<RoomServices['saveAdmin']['playerSaveSummaries']> {
    return this.room.saveAdmin.playerSaveSummaries()
  }

  /** 只读玩家快照；调用方不得直接修改返回值 */
  listPlayers(): Player[] {
    return Object.values(this.state.players)
  }

  getPlayer(playerId: string): Player | undefined {
    return this.state.players[playerId]
  }

  isOnline(playerId: string): boolean {
    return this.room.onlinePlayerIds().includes(playerId)
  }

  resetSave(playerId: string): { ok: boolean; wasOnline: boolean } {
    return this.room.saveAdmin.resetPlayerSave(playerId)
  }

  deleteSave(playerId: string): { ok: boolean; wasOnline: boolean } {
    return this.room.saveAdmin.deletePlayerSave(playerId)
  }

  restoreSave(player: Player): boolean {
    return this.room.saveAdmin.replacePlayerSave(player)
  }

  migrateSave(targetId: string, sourceId: string, mode: 'move' | 'copy'): SaveMigrationResult {
    return this.room.saveAdmin.migratePlayerSave(targetId, sourceId, mode)
  }

  kick(playerId: string, reason?: string): boolean {
    return this.room.kick(playerId, reason)
  }

  persistNow(): boolean {
    return this.room.persistNow()
  }

  removeAccount(
    accountId: string
  ): { ok: true; playerId: string; released: string[] } | { ok: false; error: string } {
    // 先确认账号存在，避免释放坐标后才发现账号已不存在。
    if (!this.accounts.findById(accountId)) return { ok: false, error: 'account_not_found' }
    const released = this.releaseOwnedPlanets(accountId, 'account_deleted')
    if (!released.ok) return released
    const result = this.accounts.adminDeleteAccount(accountId)
    if (!result.ok) return { ok: false, error: result.error }
    this.room.saveAdmin.deletePlayerSave(accountId)
    // 没有在线玩家数据时也主动断开可能残留的账号会话。
    this.room.kick(accountId, 'account_deleted')
    return { ...result, released: released.addresses }
  }

  setStatus(accountId: string, status: 'active' | 'disabled'): AccountActionResult {
    return this.accounts.setStatus(accountId, status)
  }

  resetPassword(accountId: string, password: string): AccountActionResult {
    return this.accounts.adminResetPassword(accountId, password)
  }

  /**
   * 合并账号：按存档模式决定迁移或删除被合并玩家的存档，再把资料并入保留账号。
   * 备份由调用方在进入本方法前完成。
   */
  mergeAccounts(keepId: string, mergeId: string, saveMode: 'keep' | 'merge'): AdminMergeResult {
    const mergedPlayer = this.state.players[mergeId]
    let saveMigrated = false
    if (mergedPlayer && saveMode === 'merge') {
      const migrated = this.room.saveAdmin.migratePlayerSave(keepId, mergeId, 'move')
      if (!migrated.ok) return { ok: false, error: migrated.error ?? 'migrate_failed' }
      saveMigrated = true
    } else if (mergedPlayer) {
      this.room.kick(mergeId, 'account_merged')
      this.room.saveAdmin.deletePlayerSave(mergeId)
    }
    const merged = this.accounts.mergeAccounts(keepId, mergeId)
    if (!merged.ok) return { ok: false, error: merged.error }
    // 被合并账号已删除；它的坐标归属必须转给保留账号或释放，否则会变成孤儿归属。
    const registry = this.state.coordinateRegistry
    const mergedBodies = registry?.findOwnedPlanets(this.state.universeId, mergeId) ?? []
    const keepBodies = registry?.findOwnedPlanets(this.state.universeId, keepId) ?? []
    let adopted = ''
    try {
      if (registry && mergedBodies.length) {
        // 保留账号还没有母星时，优先继承与被合并账号落位一致的坐标；其余坐标释放。
        if (!keepBodies.length) {
          const keep = this.accounts.findById(keepId)
          const spawn = keep?.profile?.spawns?.[this.state.universeId]
          const spawnCoordinate = spawn ? deserializeSiteCoordinate(spawn.coordinate) : null
          const target =
            (spawnCoordinate
              ? mergedBodies.find(
                  body => formatAligned(body.coordinate) === formatAligned(spawnCoordinate)
                )
              : undefined) ?? mergedBodies[0]!
          registry.transferBodyOwner(target.coordinate, keepId)
          adopted = formatAligned(target.coordinate)
        }
        for (const body of mergedBodies) {
          const address = formatAligned(body.coordinate)
          if (address === adopted) continue
          registry.releaseBodyOwner(body.coordinate, 'account_merged')
        }
      }
    } catch (error) {
      return {
        ok: true,
        account: merged.account,
        merged: merged.merged,
        saveMigrated,
        released: [],
        releaseError: error instanceof Error ? error.message : 'release_failed',
        ...(adopted ? { adopted } : {})
      }
    }
    return {
      ok: true,
      account: merged.account,
      merged: merged.merged,
      saveMigrated,
      released: mergedBodies
        .map(body => formatAligned(body.coordinate))
        .filter(address => address !== adopted),
      ...(adopted ? { adopted } : {})
    }
  }

  /* ------------------------------ 坐标运营 ------------------------------ */

  /** 注册表概览；未配置坐标密钥时 enabled=false，后台只显示提示。 */
  coordinateOverview(): {
    enabled: boolean
    universeId: string
    counts: ReturnType<CoordinateRegistry['counts']>
  } {
    const registry = this.state.coordinateRegistry
    return {
      enabled: Boolean(registry),
      universeId: this.state.universeId,
      counts: registry?.counts() ?? {
        galaxies: 0,
        systems: 0,
        bodies: 0,
        planets: 0,
        satellites: 0,
        occupied: 0,
        tombstones: 0,
        claims: 0
      }
    }
  }

  /** 恒星系列表；query 支持地址片段与模板 ID。 */
  coordinateSystems(input: { query?: string; limit?: number } = {}): AdminSystemRow[] {
    const registry = this.state.coordinateRegistry
    if (!registry) return []
    const query = (input.query ?? '').trim().toLowerCase()
    const rows: AdminSystemRow[] = []
    for (const entry of registry.listSystems()) {
      const address = formatSystemAddress(entry.record)
      if (query && !address.toLowerCase().includes(query) && !entry.record.templateId.toLowerCase().includes(query)) {
        continue
      }
      rows.push({
        address,
        templateId: entry.record.templateId,
        templateVersion: entry.record.templateVersion,
        starClass: entry.record.starClass,
        planetCount: entry.record.planets.length,
        settlerCount: entry.record.settlerCount,
        status: entry.status,
        createdAt: entry.createdAt
      })
    }
    rows.sort((a, b) => b.createdAt - a.createdAt)
    return rows.slice(0, Math.min(500, Math.max(1, input.limit ?? 100)))
  }

  /** 天体列表；只投影坐标、归属与状态，不返回天体细节。 */
  coordinateBodies(input: { query?: string; limit?: number; occupiedOnly?: boolean } = {}): AdminBodyRow[] {
    const registry = this.state.coordinateRegistry
    if (!registry) return []
    const query = (input.query ?? '').trim().toLowerCase()
    const rows: AdminBodyRow[] = []
    for (const body of registry.listBodies()) {
      if (input.occupiedOnly && !body.ownerId) continue
      const address = formatAligned(body.coordinate)
      const ownerName = body.ownerId ? (this.accounts.findById(body.ownerId)?.name ?? '') : ''
      if (
        query &&
        !address.toLowerCase().includes(query) &&
        !(body.ownerId ?? '').toLowerCase().includes(query) &&
        !ownerName.toLowerCase().includes(query) &&
        !(body.name ?? '').toLowerCase().includes(query)
      ) {
        continue
      }
      rows.push({
        address,
        fixedAddress: formatFixed(body.coordinate),
        kind: body.kind,
        name: body.name ?? '',
        ownerId: body.ownerId ?? '',
        ownerName,
        baseId: body.baseId ?? '',
        status: body.status,
        createdAt: body.createdAt,
        releasedAt: body.releasedAt ?? null,
        releaseReason: body.releaseReason ?? ''
      })
    }
    rows.sort((a, b) => b.createdAt - a.createdAt)
    return rows.slice(0, Math.min(500, Math.max(1, input.limit ?? 100)))
  }

  /** 墓表；地址字段保留未退役层级为 undefined，后台显示为 * */
  coordinateTombstones(limit = 100): AdminTombstoneRow[] {
    const registry = this.state.coordinateRegistry
    if (!registry) return []
    return registry
      .listTombstones()
      .slice()
      .sort((a, b) => b.retiredAt - a.retiredAt)
      .slice(0, Math.min(500, Math.max(1, limit)))
      .map(tombstone => ({
        scope: tombstone.scope,
        address: addressOfTombstone(tombstone),
        reason: tombstone.reason,
        retiredAt: tombstone.retiredAt
      }))
  }

  /** 按精确地址或账号查坐标；地址必须带宇宙作用域。 */
  coordinateLookup(input: { address?: string; accountId?: string }): AdminCoordinateLookup {
    const registry = this.state.coordinateRegistry
    if (!registry) return { ok: false, error: 'registry_disabled' }
    const address = (input.address ?? '').trim()
    const accountId = (input.accountId ?? '').trim()
    let addressError = ''
    if (address) {
      let coordinate: SiteCoordinate | null = null
      const segments = address.split(':').length
      try {
        // 后台允许只输入恒星系（3 段）或行星（4 段）地址；行星段占位 1，只为通过坐标校验。
        const padded = segments === 3 ? `${address}:1:0` : segments === 4 ? `${address}:0` : address
        coordinate = parseCoordinateAddress(this.state.universeId, padded)
      } catch {
        addressError = 'address_invalid'
      }
      if (coordinate) {
        const system = registry.findSystem(coordinate.universeId, coordinate.region, coordinate.galaxy, coordinate.system)
        const body = segments === 3 ? undefined : registry.findBody(coordinate)
        if (!system && !body) return { ok: false, error: 'coordinate_not_found' }
        return {
          ok: true,
          coordinate: {
            address: formatAligned(coordinate),
            fixedAddress: formatFixed(coordinate),
            system: system
              ? {
                  templateId: system.record.templateId,
                  templateVersion: system.record.templateVersion,
                  starClass: system.record.starClass,
                  planetCount: system.record.planets.length,
                  settlerCount: system.record.settlerCount,
                  status: system.status
                }
              : null,
            body: body
              ? {
                  kind: body.kind,
                  name: body.name ?? '',
                  ownerId: body.ownerId ?? '',
                  ownerName: body.ownerId ? (this.accounts.findById(body.ownerId)?.name ?? '') : '',
                  baseId: body.baseId ?? '',
                  status: body.status,
                  createdAt: body.createdAt
                }
              : null
          }
        }
      }
    }
    if (!accountId) return { ok: false, error: addressError || 'query_required' }
    const account = this.accounts.findById(accountId) ?? this.accounts.listAccounts().find(item => item.name === accountId)
    const ownerId = account?.id ?? accountId
    const owned = registry
      .listBodies()
      .filter(body => body.ownerId === ownerId)
      .map(body => ({
        address: formatAligned(body.coordinate),
        fixedAddress: formatFixed(body.coordinate),
        status: body.status,
        createdAt: body.createdAt
      }))
    // 账号已注销但坐标仍有归属：允许按 ownerId 查到孤儿记录，交由运营释放。
    if (!account && !owned.length) return { ok: false, error: addressError || 'account_not_found' }
    const spawn = account?.profile?.spawns?.[this.state.universeId]
    const spawnCoordinate = spawn ? deserializeSiteCoordinate(spawn.coordinate) : null
    const player = account ? this.state.players[account.id] : undefined
    return {
      ok: true,
      account: {
        id: ownerId,
        name: account?.name ?? `${ownerId}（已注销）`,
        ...(account ? {} : { deleted: true }),
        spawn: spawnCoordinate
          ? {
              address: formatAligned(spawnCoordinate),
              fixedAddress: formatFixed(spawnCoordinate)
            }
          : null,
        planets: owned,
        online: account ? this.room.onlinePlayerIds().includes(account.id) : false,
        hasPlayer: Boolean(player)
      }
    }
  }

  /** 释放账号在当前宇宙的全部行星归属；注册表未启用时视为无坐标。 */
  private releaseOwnedPlanets(
    accountId: string,
    reason: string
  ): { ok: true; addresses: string[] } | { ok: false; error: string } {
    const registry = this.state.coordinateRegistry
    if (!registry) return { ok: true, addresses: [] }
    const addresses: string[] = []
    try {
      for (const body of registry.findOwnedPlanets(this.state.universeId, accountId)) {
        registry.releaseBodyOwner(body.coordinate, reason)
        addresses.push(formatAligned(body.coordinate))
      }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'release_failed' }
    }
    return { ok: true, addresses }
  }

  /**
   * 归属释放工单执行：解除注册表归属、清空该宇宙 spawn、删除玩家分片。
   * 天体坐标保持可用，不退休、不写墓表；调用方负责先备份分片并写审计。
   * 账号已注销时仍按 ownerId 释放孤儿归属，不要求账号存在。
   */
  releaseHomeworld(
    accountId: string,
    reason: string
  ): { ok: true; address: string; addresses: string[] } | { ok: false; error: string } {
    const registry = this.state.coordinateRegistry
    if (!registry) return { ok: false, error: 'registry_disabled' }
    const released = this.releaseOwnedPlanets(accountId, reason)
    if (!released.ok) return released
    if (!released.addresses.length) return { ok: false, error: 'homeworld_not_found' }
    const account = this.accounts.findById(accountId)
    if (account?.profile?.spawns?.[this.state.universeId]) {
      delete account.profile.spawns[this.state.universeId]
    }
    this.room.kick(accountId, 'homeworld_released')
    this.room.saveAdmin.deletePlayerSave(accountId)
    return {
      ok: true,
      address: released.addresses.join('、'),
      addresses: released.addresses
    }
  }
}

export interface AdminSystemRow {
  address: string
  templateId: string
  templateVersion: number
  starClass: string
  planetCount: number
  settlerCount: number
  status: string
  createdAt: number
}

export interface AdminBodyRow {
  address: string
  fixedAddress: string
  kind: 'planet' | 'satellite'
  name: string
  ownerId: string
  ownerName: string
  baseId: string
  status: string
  createdAt: number
  releasedAt: number | null
  releaseReason: string
}

export interface AdminTombstoneRow {
  scope: string
  address: string
  reason: string
  retiredAt: number
}

export type AdminCoordinateLookup =
  | {
      ok: true
      coordinate: {
        address: string
        fixedAddress: string
        system: {
          templateId: string
          templateVersion: number
          starClass: string
          planetCount: number
          settlerCount: number
          status: string
        } | null
        body: {
          kind: string
          name: string
          ownerId: string
          ownerName: string
          baseId: string
          status: string
          createdAt: number
        } | null
      }
    }
  | {
      ok: true
      account: {
        id: string
        name: string
        deleted?: boolean
        spawn: { address: string; fixedAddress: string } | null
        planets: Array<{ address: string; fixedAddress: string; status: string; createdAt: number }>
        online: boolean
        hasPlayer: boolean
      }
    }
  | { ok: false; error: string }

const addressOfTombstone = (tombstone: Tombstone): string => {
  const parts = [
    tombstone.universeId,
    tombstone.region,
    tombstone.galaxy.toString(),
    tombstone.system === undefined ? '*' : tombstone.system.toString(),
    tombstone.planet === undefined ? '*' : String(tombstone.planet),
    tombstone.satellite === undefined ? '*' : String(tombstone.satellite)
  ]
  return parts.join(':')
}
