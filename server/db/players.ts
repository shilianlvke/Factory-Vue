/** 落户和玩家分片。选定母星到首次进入之间也保留落户记录。 */
import { isDeepStrictEqual } from 'node:util'
import type { PoolClient } from 'pg'
import type { GameContextRef } from '@/core/context'
import type { Player } from '@/types/game'
import { stampPlayerSaveMeta } from '../persist'
import { type ServerState, STATE_VERSION } from '../state'
import type { Versions } from './accounts'

/** 还原账号的当前宇宙出生记录，拒绝缺失分片和归属错误。 */
export async function readPlayers(client: PoolClient, universe: string, accounts: ServerState['accounts']) {
  const receipts: NonNullable<ServerState['marketReceipts']> = {}
  const players: ServerState['players'] = Object.create(null)
  const versions: Versions = new Map()
  const { rows } = await client.query(
    `select p.*,s.state_version,s.payload,s.revision from factory.player p
    left join factory.player_save s using(universe_id,player_id) where p.universe_id=$1 order by p.player_id`,
    [universe]
  )
  for (const row of rows) {
    const id = row.player_id
    const account = accounts[id]
    if (!account || row.account_id !== id || row.state_version !== STATE_VERSION || !row.payload)
      throw new Error(`角色归属或分片异常：${id}`)
    const { payload, spawn, homeworld_planet_id: home } = row
    if (account.profile?.spawns?.[universe]) throw new Error(`账号存在重复落户来源：${id}`)
    if (spawn) {
      if (spawn.universeId !== universe || !account.profile) throw new Error(`落户宇宙异常：${id}`)
      account.profile.spawns ??= {}
      account.profile.spawns[universe] = spawn
    }
    if (payload.marketReceipts) {
      receipts[id] = payload.marketReceipts
      delete payload.marketReceipts
    }
    if (payload.pendingArrival === true) {
      if (!spawn || home || Object.keys(payload).length !== 1) throw new Error(`首档状态异常：${id}`)
    } else {
      if (
        !payload.factory ||
        !Array.isArray(payload.planets) ||
        ['id', 'spawn', 'homeworldPlanetId'].some(k => Object.hasOwn(payload, k))
      )
        throw new Error(`角色快照异常：${id}`)
      players[id] = { ...payload, id, spawn: spawn ?? undefined, homeworldPlanetId: home ?? undefined }
    }
    versions.set(id, { revision: row.revision, body: '' })
  }
  return { players, versions, receipts }
}

function playerData(state: ServerState, id: string, context: GameContextRef, oldBody?: string) {
  const account = state.accounts[id]
  const player = state.players[id]
  const spawn = account?.profile?.spawns?.[state.universeId]
  if (!account || (player && (player.id !== id || !isDeepStrictEqual(spawn, player.spawn))))
    throw new Error(`出生记录冲突：${id}`)
  const home = player?.homeworldPlanetId
  if (!player) {
    if (!spawn) throw new Error(`缺少落户记录：${id}`)
    return { spawn, home, payload: { pendingArrival: true }, body: JSON.stringify(spawn) }
  }
  const { id: _id, spawn: _spawn, homeworldPlanetId: _home, saveMeta: _meta, ...payload } = player
  if (state.globalMarket) {
    const market = payload.factory.market as Partial<Player['factory']['market']>
    delete market.orders
    delete market.book
    delete market.global
    delete market.nextMatchAt
  }
  const marketReceipts = state.marketReceipts?.[id]
  const body = JSON.stringify([spawn, home, payload, marketReceipts])
  if (body !== oldBody) stampPlayerSaveMeta(player, context)
  return { spawn, home, payload: { ...payload, marketReceipts, saveMeta: player.saveMeta }, body }
}

/** 按角色 ID 加锁，修订号冲突时整批回滚。 */
export async function writePlayers(
  client: PoolClient,
  state: ServerState,
  previous: Versions,
  context: GameContextRef
) {
  const next: Versions = new Map()
  const universe = state.universeId
  const ids = new Set(Object.keys(state.players))
  for (const account of Object.values(state.accounts)) if (account.profile?.spawns?.[universe]) ids.add(account.id)
  for (const id of [...ids].sort()) {
    const old = previous.get(id)
    const data = playerData(state, id, context, old?.body)
    if (old && old.body === data.body) {
      next.set(id, old)
      continue
    }
    const owner = await client.query(
      `insert into factory.player(universe_id,account_id,player_id,spawn,homeworld_planet_id)
      values($1,$2,$2,$3,$4) on conflict(universe_id,player_id) do update set spawn=excluded.spawn,
      homeworld_planet_id=excluded.homeworld_planet_id where player.account_id=excluded.account_id`,
      [universe, id, data.spawn, data.home]
    )
    if (owner.rowCount !== 1) throw new Error('玩家账号归属冲突')
    const values = [universe, id, STATE_VERSION, data.payload]
    const result = old
      ? await client.query(
          `update factory.player_save set payload=$4,saved_at=now(),revision=revision+1
      where universe_id=$1 and player_id=$2 and state_version=$3 and revision=$5 returning revision`,
          [...values, old.revision]
        )
      : await client.query(
          `insert into factory.player_save(universe_id,player_id,state_version,payload) values($1,$2,$3,$4) returning revision`,
          values
        )
    if (result.rowCount !== 1) throw new Error(`角色修订号冲突：${id}`)
    next.set(id, { revision: result.rows[0].revision, body: data.body })
  }
  return next
}

/** 订单处理完后才允许删除角色。 */
export async function removePlayers(client: PoolClient, universe: string, previous: Versions, next: Versions) {
  for (const [id, old] of previous) {
    if (next.has(id)) continue
    const deleted = await client.query(
      'delete from factory.player_save where universe_id=$1 and player_id=$2 and revision=$3',
      [universe, id, old.revision]
    )
    if (deleted.rowCount !== 1) throw new Error(`删除角色修订冲突：${id}`)
    await client.query('delete from factory.player where universe_id=$1 and player_id=$2', [universe, id])
  }
}
