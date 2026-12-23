/** 世界列与 JSON 快照之间的转换。账号、角色与订单分别存储。 */
import { deserializeSiteCoordinate } from '@/core/coordinates'
import type { GameContextRef } from '@/core/context'
import type { CoordinateKeyRing } from '../registry'
import { parseState, type ServerState, STATE_VERSION, serializeState } from '../state'

export interface WorldRow {
  id: string
  created_ms: string
  game_speed: number
  locale: string
  address_prefix: string | null
  state_version: number
  last_tick_ms: string | null
  next_match_s: number | null
  payload: Record<string, unknown>
  revision: string
}

/** 在等待数据库之前固定本次世界快照。 */
export function captureWorld(state: ServerState, context: GameContextRef) {
  if (state.version !== STATE_VERSION) throw new Error('世界存档版本不符')
  const snapshot = JSON.parse(serializeState(state, context)) as ServerState
  const {
    version,
    universeId,
    createdAt,
    gameSpeed,
    locale,
    addressPrefix,
    lastTickAt,
    marketReceipts: _receipts,
    accounts: _accounts,
    players: _players,
    globalMarket,
    ...payload
  } = snapshot

  return {
    snapshot,
    version,
    universeId,
    createdAt,
    gameSpeed,
    locale,
    addressPrefix,
    lastTickAt,
    nextMatch: globalMarket?.nextMatchAt,
    payload: JSON.stringify(payload)
  }
}

/** 只有完整且属于当前宇宙的快照才允许进入游戏。 */
export function restoreWorld(
  row: WorldRow,
  universeId: string,
  context: GameContextRef,
  keys: CoordinateKeyRing,
  accounts: ServerState['accounts'],
  players: ServerState['players']
) {
  if (row.id !== universeId || row.state_version !== STATE_VERSION) throw new Error('宇宙或存档版本不符')
  const fields = [
    'marketReceipts',
    'accounts',
    'players',
    'globalMarket',
    'version',
    'universeId',
    'createdAt',
    'gameSpeed',
    'locale',
    'addressPrefix',
    'lastTickAt'
  ]
  if (fields.some(key => Object.hasOwn(row.payload, key))) throw new Error('世界快照含重复字段')
  for (const key of ['planets', 'debrisFields']) {
    const value = row.payload[key]
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`世界数据损坏：${key}`)
  }
  // 归一化逻辑会重建缺少 orders 的整个市场，先补空镜像以保留余额、声望和日志。
  if (row.next_match_s !== null)
    for (const player of Object.values(players)) {
      const market = player.factory?.market
      if (!market) throw new Error('玩家市场数据缺失')
      market.orders = []
      market.global = true
      market.nextMatchAt = row.next_match_s
    }
  const state = parseState(
    JSON.stringify({
      ...row.payload,
      version: row.state_version,
      universeId,
      createdAt: Number(row.created_ms),
      gameSpeed: row.game_speed,
      locale: row.locale,
      addressPrefix: row.address_prefix ?? undefined,
      lastTickAt: row.last_tick_ms === null ? undefined : Number(row.last_tick_ms),
      globalMarket: row.next_match_s === null ? undefined : { orders: [], nextMatchAt: row.next_match_s },
      accounts,
      players
    }),
    context,
    keys
  )
  if (!state?.coordinateRegistry) throw new Error('世界或坐标注册表解析失败，停止启动')
  for (const account of Object.values(state.accounts)) {
    const spawn = account.profile?.spawns?.[universeId]
    if (!spawn) continue
    const coordinate = deserializeSiteCoordinate(spawn.coordinate)
    const body = state.coordinateRegistry.findOwnedPlanet(universeId, account.id)
    if (
      !body ||
      body.coordinate.system !== coordinate.system ||
      body.coordinate.galaxy !== coordinate.galaxy ||
      body.coordinate.region !== coordinate.region ||
      body.coordinate.planet !== coordinate.planet
    )
      throw new Error(`母星归属与出生记录不符：${account.id}`)
  }
  return state
}
