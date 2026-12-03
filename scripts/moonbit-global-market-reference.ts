/**
 * 冻结的全局市场撮合参考实现，仅用于 MoonBit 对拍。
 * 生产代码已切到 @moonbit/core；除非同步更新 moonbit/global_market.mbt 与对拍基线，不要修改这里的规则。
 */
import type { World } from '@/core/types'
import type { Player } from '@/types/game'
import type { GlobalOrder } from '@/logic/factory/globalMarket'
import type { MarketLogEntry, MarketNotice } from '@/logic/factory/market'
import { MATERIALS } from '@/config/factory/materials'
import { tradableMaterials } from '@/config/factory/market'

const LOG_LIMIT = 30
const MARKET_REP_MAX = 1000
const MARKET_FEE_BASE = 0.03
const MARKET_FEE_MIN = 0.01

let noticeSeq = 0

const round2 = (n: number): number => Math.round(n * 100) / 100

function referenceMarketFeeRate(guildRep: number): number {
  const rep = Math.max(0, Math.min(MARKET_REP_MAX, guildRep))
  return MARKET_FEE_BASE - (rep / MARKET_REP_MAX) * (MARKET_FEE_BASE - MARKET_FEE_MIN)
}

function findPlayer(world: World, ownerId: string): Player | undefined {
  return world.players?.find(player => player.id === ownerId)
}

function refund(world: World, order: GlobalOrder): void {
  const player = findPlayer(world, order.ownerId)
  if (!player || !order.escrow) return
  if (order.side === 'sell') {
    player.factory.factory.stock[order.material] = (player.factory.factory.stock[order.material] ?? 0) + order.amount
  } else {
    player.factory.market.credit = round2(player.factory.market.credit + order.price * order.amount)
  }
}

function pushLog(player: Player, entry: MarketLogEntry): void {
  player.factory.market.log.push(entry)
  if (player.factory.market.log.length > LOG_LIMIT) {
    player.factory.market.log.splice(0, player.factory.market.log.length - LOG_LIMIT)
  }
}

function pushNotice(player: Player, text: string, kind: MarketNotice['kind'], now: number): void {
  const market = player.factory.market
  if (!Array.isArray(market.notices)) market.notices = []
  noticeSeq += 1
  market.notices.push({ id: `ref-notice-${noticeSeq}`, time: now, text, kind })
  if (market.notices.length > LOG_LIMIT) market.notices.splice(0, market.notices.length - LOG_LIMIT)
}

function expireGlobalOrders(world: World, now: number): void {
  const market = world.globalMarket
  if (!market) return
  const expired = market.orders.filter(order => order.expiresAt <= now)
  for (const order of expired) {
    const player = findPlayer(world, order.ownerId)
    if (player && !order.escrow) {
      pushNotice(
        player,
        `${order.side === 'buy' ? '买入' : '卖出'} ${MATERIALS[order.material]?.name ?? order.material} 挂单已过期`,
        'expired',
        now
      )
    }
    refund(world, order)
  }
  market.orders = market.orders.filter(order => order.expiresAt > now)
}

export function referenceMatchGlobalMarket(world: World, now: number): number {
  const market = world.globalMarket
  if (!market) return 0
  expireGlobalOrders(world, now)

  let fills = 0
  for (const material of tradableMaterials()) {
    const mine = market.orders.filter(order => order.material === material && !order.escrow)
    const buys = mine.filter(order => order.side === 'buy').sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    const sells = mine.filter(order => order.side === 'sell').sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    let bi = 0
    let si = 0
    let filled = false
    let lastPrice = 0
    while (bi < buys.length && si < sells.length) {
      const buy = buys[bi]!
      const sell = sells[si]!
      if (buy.amount <= 0) {
        bi += 1
        continue
      }
      if (sell.amount <= 0) {
        si += 1
        continue
      }
      if (buy.price < sell.price) break

      const buyer = findPlayer(world, buy.ownerId)
      const seller = findPlayer(world, sell.ownerId)
      if (!buyer) {
        buy.amount = 0
        bi += 1
        continue
      }
      if (!seller) {
        sell.amount = 0
        si += 1
        continue
      }

      const units = Math.min(buy.amount, sell.amount)
      const maker = buy.createdAt <= sell.createdAt ? buy : sell
      const tradePrice = maker.price
      const gross = round2(tradePrice * units)
      const fee = round2(gross * referenceMarketFeeRate(seller.factory.market.minersGuildRep))

      if (buyer.factory.market.credit < gross) {
        buy.amount = 0
        pushNotice(buyer, `买入 ${MATERIALS[material]?.name ?? material} 失败：星币不足`, 'failed', now)
        bi += 1
        continue
      }
      if ((seller.factory.factory.stock[material] ?? 0) < units) {
        sell.amount = 0
        pushNotice(seller, `卖出 ${MATERIALS[material]?.name ?? material} 失败：库存不足`, 'failed', now)
        si += 1
        continue
      }

      buyer.factory.market.credit = round2(buyer.factory.market.credit - gross)
      buyer.factory.factory.stock[material] = (buyer.factory.factory.stock[material] ?? 0) + units
      seller.factory.factory.stock[material] = (seller.factory.factory.stock[material] ?? 0) - units
      seller.factory.market.credit = round2(seller.factory.market.credit + gross - fee)
      buyer.factory.market.minersGuildRep = Math.min(1000, buyer.factory.market.minersGuildRep + units / 10_000)
      seller.factory.market.minersGuildRep = Math.min(1000, seller.factory.market.minersGuildRep + units / 10_000)

      pushLog(buyer, { time: now, material, side: 'buy', units, price: tradePrice, fee: 0, counterparty: 'player' })
      pushLog(seller, { time: now, material, side: 'sell', units, price: tradePrice, fee, counterparty: 'player' })
      buy.amount -= units
      sell.amount -= units
      filled = true
      lastPrice = tradePrice
      fills += 1
      if (buy.amount <= 0) bi += 1
      if (sell.amount <= 0) si += 1
    }

    if (filled) {
      for (const buy of buys) {
        if (buy.amount <= 0 || buy.price < lastPrice) continue
        const buyer = findPlayer(world, buy.ownerId)
        if (buyer) pushNotice(buyer, `买入 ${MATERIALS[material]?.name ?? material} 失败：已被先到的买家买走`, 'failed', now)
        buy.amount = 0
      }
      for (const sell of sells) {
        if (sell.amount <= 0 || sell.price > lastPrice) continue
        const seller = findPlayer(world, sell.ownerId)
        if (seller) pushNotice(seller, `卖出 ${MATERIALS[material]?.name ?? material} 失败：已被先到的卖家卖出`, 'failed', now)
        sell.amount = 0
      }
    }
  }

  market.orders = market.orders.filter(order => order.amount > 0)
  return fills
}
