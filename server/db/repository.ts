/** 单个宇宙的显式初始化、启动加载和修订号保护。 */

import type { GameContextRef } from '@/core/context'
import type { CoordinateKeyRing } from '../registry'
import type { ServerState } from '../state'
import { readAccounts, readPassword, removeAccounts, type Versions, writeAccounts } from './accounts'
import { writeAdmin } from './backups'
import { readOrders, writeMarket } from './market'
import { operation } from './operations'
import { readPlayers, removePlayers, writePlayers } from './players'
import type { Database } from './pool'
import { captureWorld, restoreWorld, type WorldRow } from './snapshot'

/** 每份仓库只对应一个持有写锁的游戏进程。 */
export function worldRepository(db: Database, context: GameContextRef) {
  const id = db.universeId
  let orders = '[]'
  let players: Versions = new Map()
  let accounts: Versions = new Map()
  let revision: string | undefined

  async function initialize(create: () => ServerState) {
    // 重试事务时复用首次生成的坐标密钥和世界。
    let initial: ServerState | undefined
    await db.transaction(async client => {
      const existing = await client.query('select 1 from factory.universe where id=$1', [id])
      if (existing.rowCount) throw new Error('宇宙已存在，禁止重新初始化')
      const data = captureWorld((initial ??= create()), context)
      if (data.universeId !== id) throw new Error('初始化宇宙不匹配')
      await client.query(
        `insert into factory.universe(id,created_ms,game_speed,locale,address_prefix)
        values ($1,$2,$3,$4,$5)`,
        [id, data.createdAt, data.gameSpeed, data.locale, data.addressPrefix]
      )
      await client.query(
        `insert into factory.world_save(universe_id,state_version,last_tick_ms,next_match_s,payload)
        values ($1,$2,$3,$4,$5)`,
        [id, data.version, data.lastTickAt, data.nextMatch, data.payload]
      )
    })
  }

  async function load(keys: CoordinateKeyRing) {
    const row = await db.transaction(async client => {
      const result = await client.query<WorldRow>(
        `select u.*, w.state_version,w.last_tick_ms,w.next_match_s,w.payload,w.revision
        from factory.universe u join factory.world_save w on w.universe_id=u.id where u.id=$1`,
        [id]
      )
      if (!result.rowCount) throw new Error('世界不存在或缺少快照，请核对宇宙后显式初始化')
      const users = await readAccounts(client, id)
      const characters = await readPlayers(client, id, users.accounts)
      return { world: result.rows[0], users, characters, orders: await readOrders(client, id) }
    })
    const state = restoreWorld(row.world, id, context, keys, row.users.accounts, row.characters.players)
    if (row.orders.length && !state.globalMarket) throw new Error('市场时钟缺失')
    if (state.globalMarket) state.globalMarket.orders = row.orders
    orders = JSON.stringify(row.orders)
    state.marketReceipts = row.characters.receipts
    players = row.characters.versions
    accounts = row.users.versions
    revision = row.world.revision
    return state
  }

  async function save(state: ServerState) {
    const data = captureWorld(state, context)
    if (data.universeId !== id || revision === undefined) throw new Error('未加载该宇宙')
    const expected = revision
    const committed = await db.transaction(async client => {
      const result = await client.query<{ revision: string }>(
        `update factory.world_save
        set last_tick_ms=$2,next_match_s=$3,payload=$4,saved_at=now(),revision=revision+1
        where universe_id=$1 and revision=$5 and state_version=$6 returning revision`,
        [id, data.lastTickAt, data.nextMatch, data.payload, expected, data.version]
      )
      if (result.rowCount !== 1) throw new Error('世界修订号或版本冲突，拒绝覆盖')
      await client.query('update factory.universe set game_speed=$2,locale=$3,address_prefix=$4 where id=$1', [
        id,
        data.gameSpeed,
        data.locale,
        data.addressPrefix
      ])
      const users = await writeAccounts(client, data.snapshot, accounts)
      const characters = await writePlayers(client, data.snapshot, players, context)
      const book = await writeMarket(client, data.snapshot, orders, operation()?.trades ?? [])
      await removePlayers(client, id, players, characters)
      await removeAccounts(client, data.snapshot, users)
      await writeAdmin(client, id)
      return { revision: result.rows[0].revision, users, characters, book }
    })
    revision = committed.revision
    orders = committed.book
    players = committed.characters
    accounts = committed.users
    for (const [playerId, player] of Object.entries(data.snapshot.players)) {
      const live = state.players[playerId]
      if (live && player.saveMeta) live.saveMeta = player.saveMeta
    }
  }

  function loadPassword(accountId: string) {
    return db.transaction(client => readPassword(client, accountId))
  }

  return { initialize, load, save, loadPassword }
}
