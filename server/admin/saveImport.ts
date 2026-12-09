/**
 * 后台导入存档：校验上传的完整玩家 JSON，并确定要覆盖的目标账号。
 *
 * 文件格式与 `GET /api/saves/:id/download` 一致：直接是 `Player` JSON。
 * 允许通过 `targetId` 把文件导入到另一个已有账号；没有 targetId 时使用文件内 id。
 * 目标必须有账号或已有存档，避免导入成无法登录的孤儿档。
 */
import type { Player } from '@/types/game'
import type { Account } from '../state'

export interface SaveImportLookup {
  account(id: string): Account | undefined
  player(id: string): Player | undefined
}

export type SaveImportResolution =
  | {
      ok: true
      /** 已按目标账号重写 id / name / profile 的玩家存档 */
      player: Player
      /** 文件内原始玩家 id */
      sourceId: string
      /** 实际写入的目标玩家 id */
      targetId: string
      /** 目标账号；孤儿存档导入时为 undefined */
      account?: Account
      /** 目标是否已有存档（决定是否需要导入前备份） */
      existing: boolean
    }
  | { ok: false; error: string }

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

export const resolveSaveImport = (body: unknown, lookup: SaveImportLookup): SaveImportResolution => {
  if (!isRecord(body)) return { ok: false, error: 'invalid_body' }
  const raw = body.player
  if (!isRecord(raw)) return { ok: false, error: 'invalid_save' }
  if (typeof raw.id !== 'string' || !raw.id.trim()) return { ok: false, error: 'invalid_save' }
  if (!Array.isArray(raw.planets) || raw.planets.length === 0) return { ok: false, error: 'invalid_save' }
  if (!raw.planets.every(isRecord)) return { ok: false, error: 'invalid_save' }
  if (!isRecord(raw.factory)) return { ok: false, error: 'invalid_save' }

  const requestedTarget = body.targetId
  if (requestedTarget !== undefined && typeof requestedTarget !== 'string') {
    return { ok: false, error: 'invalid_target' }
  }
  const sourceId = raw.id.trim()
  const targetId = requestedTarget && requestedTarget.trim() ? requestedTarget.trim() : sourceId
  if (!ID_PATTERN.test(targetId)) return { ok: false, error: 'invalid_target' }

  const account = lookup.account(targetId)
  const existing = Boolean(lookup.player(targetId))
  if (!account && !existing) return { ok: false, error: 'target_not_found' }

  const player = structuredClone(raw) as unknown as Player
  player.id = targetId
  if (account) {
    player.name = account.name
    player.profile = { ...(account.profile ?? { bio: '', avatarUrl: '' }) }
  }
  // 导入到另一个账号时，星球归属也要跟着改写，否则客户端会认为母星不属于当前玩家
  for (const planet of player.planets) planet.ownerId = targetId
  return { ok: true, player, sourceId, targetId, account, existing }
}
