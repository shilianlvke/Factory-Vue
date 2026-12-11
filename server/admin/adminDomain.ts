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
      devicesMoved: number
      saveMigrated: boolean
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

  deviceOf(playerId: string): string | undefined {
    return this.room.deviceOf(playerId)
  }

  persistNow(): boolean {
    return this.room.persistNow()
  }

  removeAccount(accountId: string): { ok: true; playerId: string } | { ok: false; error: string } {
    const result = this.accounts.adminDeleteAccount(accountId)
    if (!result.ok) return { ok: false, error: result.error }
    this.room.saveAdmin.deletePlayerSave(accountId)
    // 没有在线玩家数据时也主动断开可能残留的账号会话。
    this.room.kick(accountId, 'account_deleted')
    return result
  }

  unbindDevice(accountId: string, deviceId: string): AccountActionResult {
    return this.accounts.adminUnbindDevice(accountId, deviceId)
  }

  setStatus(accountId: string, status: 'active' | 'disabled'): AccountActionResult {
    return this.accounts.setStatus(accountId, status)
  }

  resetPassword(accountId: string, password: string): AccountActionResult {
    return this.accounts.adminResetPassword(accountId, password)
  }

  /**
   * 合并账号：按存档模式决定迁移或删除被合并玩家的存档，再把设备与令牌并入保留账号。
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
    return {
      ok: true,
      account: merged.account,
      merged: merged.merged,
      devicesMoved: merged.devicesMoved,
      saveMigrated
    }
  }
}
