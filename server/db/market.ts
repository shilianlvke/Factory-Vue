/** 市场订单顺序、请求回执和逐笔成交。 */
import { createHash } from 'node:crypto'
import type { PoolClient } from 'pg'
import type { GameCommand } from '@/core/commands'
import type { GlobalOrder, MarketFill } from '@/logic/factory/globalMarket'
import type { ServerState } from '../state'
import { operation, requestSave } from './operations'

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const RECEIPT_TTL_MS = 24 * 60 * 60 * 1000
const CLOCK_SKEW_MS = 60_000
export interface Receipt {
  digest: string
  ok: boolean
  reason?: string
  expires: number
}
export interface Trade extends MarketFill {
  key: string
  index: number
  receipt: Receipt
}

/** 拒绝过期请求，清理旧回执后也不能再次扣款。 */
export function marketRequest(state: ServerState, player: string, id: string, command: GameCommand) {
  if (typeof id !== 'string') return { error: '交易编号无效' }
  const issued = Number(id.split('.')[0])
  if (
    !/^\d{13}\.[a-f0-9-]{32,36}$/.test(id) ||
    issued > Date.now() + CLOCK_SKEW_MS ||
    issued + RECEIPT_TTL_MS <= Date.now()
  )
    return { error: '交易编号无效或已过期' }
  const digest = hash(JSON.stringify(command, Object.keys(command).sort()))
  const old = state.marketReceipts?.[player]?.[id]
  if (old) return old.digest === digest ? { receipt: old } : { error: '交易编号与原参数不一致' }
  const key = hash(JSON.stringify([state.universeId, player, command.type, id]))
  return {
    finish: (ok: boolean, reason?: string, fill?: MarketFill) => {
      state.marketReceipts ??= {}
      const records = (state.marketReceipts[player] ??= {})
      for (const [name, r] of Object.entries(records)) if (r.expires <= Date.now()) delete records[name]
      const receipt = { ok, reason, digest, expires: issued + RECEIPT_TTL_MS }
      records[id] = receipt
      if (fill) operation()?.trades.push({ ...fill, key, index: 0, receipt })
      requestSave()
    }
  }
}

/** 撮合编号由已保存的轮次、订单和批内顺序决定。 */
export function recordMatch(universe: string, round: number, fill: MarketFill) {
  const op = operation()
  if (!op) return
  const key = hash(JSON.stringify([universe, round, fill.buyOrder, fill.sellOrder]))
  op.trades.push({
    ...fill,
    key,
    index: op.trades.length,
    receipt: { ok: true, digest: hash(JSON.stringify(fill)), expires: 0 }
  })
  requestSave()
}

/** 全局订单按原始位置装配，不能按价格重新排序。 */
export async function readOrders(client: PoolClient, id: string): Promise<GlobalOrder[]> {
  const { rows } = await client.query('select * from factory.market_order where universe_id=$1 order by queue_no', [id])
  return rows.map(row => ({
    id: row.order_id,
    ownerId: row.owner_id,
    side: row.side,
    material: row.material,
    price: Number(row.price),
    amount: Number(row.amount),
    createdAt: row.created_s,
    expiresAt: row.expires_s,
    escrow: row.escrow
  }))
}

/** 仅当订单变化时替换本宇宙订单簿，整个过程在世界修订号保护下。 */
export async function writeMarket(client: PoolClient, state: ServerState, previous: string, trades: Trade[]) {
  const universe = state.universeId
  const orders = state.globalMarket?.orders ?? []
  const body = JSON.stringify(orders)
  if (previous !== body) {
    await client.query('delete from factory.market_order where universe_id=$1', [universe])
    for (const [position, o] of orders.entries()) {
      const unknown = Object.keys(o).find(
        k => !['id', 'ownerId', 'side', 'material', 'price', 'amount', 'createdAt', 'expiresAt', 'escrow'].includes(k)
      )
      if (unknown) throw new Error(`无法保存订单字段：globalMarket.orders[${position}].${unknown}`)
      await client.query(
        `insert into factory.market_order(universe_id,order_id,owner_id,side,material,price,amount,created_s,expires_s,escrow,queue_no)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          universe,
          o.id,
          o.ownerId,
          o.side,
          o.material,
          o.price,
          o.amount,
          o.createdAt,
          o.expiresAt,
          o.escrow ?? false,
          position
        ]
      )
    }
  }
  for (const t of trades) {
    const tradeId = hash(t.key + ':' + t.index)
    await client.query(
      `insert into factory.market_trade(universe_id,trade_id,request_key,fill_no,kind,buyer_id,seller_id,buy_order_id,sell_order_id,
      material,amount,unit_price,gross,fee,traded_s,receipt) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [
        universe,
        tradeId,
        t.key,
        t.index,
        t.kind,
        t.buyer,
        t.seller,
        t.buyOrder,
        t.sellOrder,
        t.material,
        t.amount,
        t.price,
        t.gross,
        t.fee,
        t.time,
        { ...t.receipt, tradeId }
      ]
    )
  }
  return body
}

/** 市场只修改库存和市场子树。串行队列内使用副本，失败时恢复提交前引用。 */
export function stageMarket(world: import('@/core/types').World, state: ServerState) {
  const op = operation()
  if (!op || !world.globalMarket) return
  const original = world.globalMarket
  const receipts = state.marketReceipts
  const before = (world.players ?? [world.player]).map(player => ({
    player,
    market: player.factory.market,
    stock: player.factory.factory.stock
  }))
  op.rollback.push(() => {
    world.globalMarket = state.globalMarket = original
    state.marketReceipts = receipts
    for (const { player, market, stock } of before) {
      player.factory.market = market
      player.factory.factory.stock = stock
    }
  })
  world.globalMarket = state.globalMarket = structuredClone(original)
  state.marketReceipts = structuredClone(receipts)
  for (const { player, market, stock } of before) {
    player.factory.market = structuredClone(market)
    player.factory.factory.stock = { ...stock }
  }
}
