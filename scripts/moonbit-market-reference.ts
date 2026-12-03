/**
 * 冻结的本地市场撮合参考实现，仅用于 MoonBit 对拍。
 * 生产代码已切到 @moonbit/core；除非同步更新 moonbit/market_match.mbt 与对拍基线，不要修改这里的规则。
 */
import type { PlanetFactory } from '@/types/factory'
import type { MarketLogEntry, MarketNotice, MarketState } from '@/logic/factory/market'
import { MATERIALS } from '@/config/factory/materials'
import { tradableMaterials } from '@/config/factory/market'

const LOG_LIMIT = 30
const MARKET_REP_MAX = 1000
const MARKET_FEE_BASE = 0.03
const MARKET_FEE_MIN = 0.01
const MARKET_REP_PER_TRADE_VOLUME = 10000

let noticeSeq = 0

const round2 = (n: number): number => Math.round(n * 100) / 100

function referenceMarketFeeRate(guildRep: number): number {
  const rep = Math.max(0, Math.min(MARKET_REP_MAX, guildRep))
  return MARKET_FEE_BASE - (rep / MARKET_REP_MAX) * (MARKET_FEE_BASE - MARKET_FEE_MIN)
}

function pushNotice(market: MarketState, text: string, kind: MarketNotice['kind'], now: number): void {
  if (!Array.isArray(market.notices)) market.notices = []
  noticeSeq += 1
  market.notices.push({ id: `ref-notice-${noticeSeq}`, time: now, text, kind })
  if (market.notices.length > LOG_LIMIT) market.notices.splice(0, market.notices.length - LOG_LIMIT)
}

function pushLog(market: MarketState, entry: MarketLogEntry): void {
  market.log.push(entry)
  if (market.log.length > LOG_LIMIT) market.log.splice(0, market.log.length - LOG_LIMIT)
}

function addRep(market: MarketState, units: number): void {
  market.minersGuildRep = Math.min(MARKET_REP_MAX, market.minersGuildRep + units / MARKET_REP_PER_TRADE_VOLUME)
}

export function referenceMatchMarket(market: MarketState, factory: PlanetFactory, now: number): MarketLogEntry[] {
  const entries: MarketLogEntry[] = []
  const feeRate = referenceMarketFeeRate(market.minersGuildRep)

  for (const material of tradableMaterials()) {
    const mine = market.orders.filter(o => o.material === material && !o.escrow)
    const buys = mine.filter(o => o.side === 'buy').sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    const sells = mine.filter(o => o.side === 'sell').sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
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

      const units = Math.min(buy.amount, sell.amount)
      const maker = buy.createdAt <= sell.createdAt ? buy : sell
      const tradePrice = maker.price
      const gross = round2(tradePrice * units)
      const fee = round2(gross * feeRate)

      if (market.credit < gross) {
        buy.amount = 0
        pushNotice(market, `买入 ${MATERIALS[material]?.name ?? material} 失败：星币不足`, 'failed', now)
        bi += 1
        continue
      }
      if ((factory.stock[material] ?? 0) < units) {
        sell.amount = 0
        pushNotice(market, `卖出 ${MATERIALS[material]?.name ?? material} 失败：库存不足`, 'failed', now)
        si += 1
        continue
      }

      market.credit = round2(market.credit - gross)
      factory.stock[material] = (factory.stock[material] ?? 0) + units
      factory.stock[material] = (factory.stock[material] ?? 0) - units
      market.credit = round2(market.credit + gross - fee)
      addRep(market, units)

      const entry: MarketLogEntry = { time: now, material, side: 'sell', units, price: tradePrice, fee, counterparty: 'player' }
      entries.push(entry)
      pushLog(market, entry)
      buy.amount -= units
      sell.amount -= units
      filled = true
      lastPrice = tradePrice
      if (buy.amount <= 0) bi += 1
      if (sell.amount <= 0) si += 1
    }

    if (filled) {
      for (const buy of buys) {
        if (buy.amount <= 0 || buy.price < lastPrice) continue
        buy.amount = 0
        pushNotice(market, `买入 ${MATERIALS[material]?.name ?? material} 失败：已被先到的买家买走`, 'failed', now)
      }
      for (const sell of sells) {
        if (sell.amount <= 0 || sell.price > lastPrice) continue
        sell.amount = 0
        pushNotice(market, `卖出 ${MATERIALS[material]?.name ?? material} 失败：已被先到的卖家卖出`, 'failed', now)
      }
    }
  }

  market.orders = market.orders.filter(o => o.amount > 0)
  return entries
}
