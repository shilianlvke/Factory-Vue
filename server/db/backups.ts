/** 备份文件只保存原件，数据库登记归属、摘要和关联成交笔数。 */
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { PoolClient } from 'pg'
import type { Player } from '@/types/game'
import type { PlayerBackupMeta } from '../persist'
import { STATE_VERSION } from '../state'
import { operation, requestSave } from './operations'
import type { Database } from './pool'

export interface AuditRecord {
  action: string
  target?: string
  reason: string
  result: string
}
export interface BackupRecord {
  meta: PlayerBackupMeta
  digest: string
  path: string
}
const digest = (raw: Buffer) => createHash('sha256').update(raw).digest('hex')
const boundarySql =
  'select count(*)::text as n from factory.market_trade where universe_id=$1 and (buyer_id=$2 or seller_id=$2)'

/** 文件先写后登记，未提交的文件不会出现在可恢复清单。 */
export function registerBackup(dir: string, meta: PlayerBackupMeta) {
  const path = `backups/${meta.id}/player.json`
  const op = operation()
  if (!op) return
  op.backups.push({ meta, digest: digest(readFileSync(join(dir, path))), path })
  requestSave()
}

/** 不记录登录口令、令牌、地址或整份玩家数据。 */
export function adminAudit(action: string, target?: string, result = 'ok', reason = action) {
  const op = operation()
  if (!op) return
  op.audit.push({ action, target, reason, result })
  requestSave()
}

/** 与业务修改同一事务，审计边界不允许后补。 */
export async function writeAdmin(client: PoolClient, universe: string) {
  const op = operation()
  if (!op) return
  for (const { meta, digest, path } of op.backups) {
    const {
      rows: [{ n }]
    } = await client.query(boundarySql, [universe, meta.playerId])
    await client.query(
      `insert into factory.save_backup(id,universe_id,player_id,state_version,object_path,sha256,verified_at)
      values($1,$2,$3,$4,$5,$6,now())`,
      [meta.id, universe, meta.playerId, STATE_VERSION, path, digest]
    )
    await client.query(
      `insert into factory.admin_log(id,universe_id,actor_id,action,target_id,reason,result,details)
      values($1,$2,'admin','backup.register',$3,$4,'ok',$5)`,
      [meta.id, universe, meta.playerId, meta.reason, { trades: n, meta }]
    )
  }
  for (const event of op.audit) {
    await client.query(
      `insert into factory.admin_log(id,universe_id,actor_id,action,target_id,reason,result)
      values($1,$2,'admin',$3,$4,$5,$6)`,
      [randomUUID(), universe, event.action, event.target, event.reason, event.result]
    )
  }
}

const backupSql = `select b.*,a.details from factory.save_backup b join factory.admin_log a
  on a.id=b.id and a.universe_id=b.universe_id and a.target_id=b.player_id and a.action='backup.register'
  where b.universe_id=$1 and b.player_id=$2 and b.state_version=$3 and b.verified_at is not null`

/** 只展示本宇宙已登记的备份。 */
export async function listBackups(db: Database, player: string): Promise<PlayerBackupMeta[]> {
  return db.transaction(async client => {
    const { rows } = await client.query(backupSql + ' order by b.created_at desc', [
      db.universeId,
      player,
      STATE_VERSION
    ])
    return rows.map(r => r.details.meta)
  })
}

/** 交易流水只追加。数量变化时不能单人回档。 */
export async function verifiedBackup(db: Database, dir: string, player: string, id: string): Promise<Player | null> {
  if (!/^[a-zA-Z0-9._-]{1,120}$/.test(id) || id.includes('..')) return null
  return db.transaction(async client => {
    const {
      rows: [row]
    } = await client.query(backupSql + ' and b.id=$4', [db.universeId, player, STATE_VERSION, id])
    if (!row || row.object_path !== `backups/${id}/player.json`) return null
    const {
      rows: [{ n }]
    } = await client.query(boundarySql, [db.universeId, player])
    if (row.details.trades !== n) return null
    try {
      const file = resolve(realpathSync(dir), row.object_path)
      if (realpathSync(file) !== file) return null
      const raw = readFileSync(file)
      if (digest(raw) !== row.sha256) return null
      const restored = JSON.parse(raw.toString('utf8')) as Player
      return restored.id === player && restored.factory && Array.isArray(restored.planets) ? restored : null
    } catch {
      return null
    }
  })
}

/** 外部 JSON 没有可信成交边界，有成交历史时必须人工核账。 */
export async function hasTrades(db: Database, player: string) {
  return db.transaction(async client => (await client.query(boundarySql, [db.universeId, player])).rows[0].n !== '0')
}
