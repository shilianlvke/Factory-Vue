/**
 * 本地市场撮合对拍：冻结 TS 参考实现 vs MoonBit 生产实现。
 * 运行：pnpm run smoke:moonbit-market
 */
import assert from 'node:assert/strict'
import { createFactoryState } from '@/logic/factory/engine'
import { matchMarket, type MarketOrder, type MarketState } from '@/logic/factory/market'
import type { MaterialId, PlanetFactory } from '@/types/factory'
import { referenceMatchMarket } from './moonbit-market-reference'

const NOW = 1_000_000
const approx = (a: number, b: number) => Math.abs(a - b) < 1e-9

function order(
  id: string,
  side: 'buy' | 'sell',
  material: MaterialId,
  price: number,
  amount: number,
  createdAt: number
): MarketOrder {
  return { id, side, material, price, amount, createdAt, expiresAt: NOW + 3600, escrow: false }
}

function makeFixture(
  credit = 100,
  stock: Partial<Record<MaterialId, number>> = { ironPlate: 10, copperPlate: 10 }
): { market: MarketState; factory: PlanetFactory } {
  const factory = createFactoryState('standard')
  for (const [id, amount] of Object.entries(stock)) {
    factory.stock[id as MaterialId] = amount
  }
  const market: MarketState = {
    credit,
    minersGuildRep: 100,
    orders: [
      order('b1', 'buy', 'ironPlate', 1.2, 10, 1),
      order('s1', 'sell', 'ironPlate', 1.1, 4, 2),
      order('b2', 'buy', 'ironPlate', 1.25, 5, 3),
      order('s2', 'sell', 'ironPlate', 1.2, 8, 4),
      order('b3', 'buy', 'copperPlate', 1.5, 6, 5),
      order('s3', 'sell', 'copperPlate', 1.4, 6, 6),
      order('b4', 'buy', 'coal', 0.9, 10, 7)
    ],
    book: [],
    notices: [],
    nextMatchAt: NOW + 60,
    log: []
  }
  return { market, factory }
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

function normalizeOrders(orders: MarketOrder[]): Array<{ id: string; amount: number }> {
  return orders
    .map(order => ({ id: order.id, amount: order.amount }))
    .sort((a, b) => a.id.localeCompare(b.id))
}

function normalizeNotices(notices: MarketState['notices']): Array<{ time: number; text: string; kind: string }> {
  return (notices ?? []).map(notice => ({ time: notice.time, text: notice.text, kind: notice.kind }))
}

let checks = 0

function compareFixture(label: string, fixture: { market: MarketState; factory: PlanetFactory }): void {
  const refMarket = clone(fixture.market)
  const refFactory = clone(fixture.factory)
  const prodMarket = clone(fixture.market)
  const prodFactory = clone(fixture.factory)

  const refEntries = referenceMatchMarket(refMarket, refFactory, NOW)
  const prodEntries = matchMarket(prodMarket, prodFactory, NOW)

  assert.ok(approx(prodMarket.credit, refMarket.credit), `${label}: credit ${prodMarket.credit} != ${refMarket.credit}`)
  assert.ok(approx(prodMarket.minersGuildRep, refMarket.minersGuildRep), `${label}: rep`)
  assert.deepEqual(normalizeOrders(prodMarket.orders), normalizeOrders(refMarket.orders), `${label}: orders`)
  for (const id of ['ironPlate', 'copperPlate', 'coal'] as MaterialId[]) {
    assert.equal(prodFactory.stock[id] ?? 0, refFactory.stock[id] ?? 0, `${label}: stock ${id}`)
  }
  assert.deepEqual(prodMarket.log, refMarket.log, `${label}: logs`)
  assert.deepEqual(normalizeNotices(prodMarket.notices), normalizeNotices(refMarket.notices), `${label}: notices`)
  assert.deepEqual(prodEntries, refEntries, `${label}: entries`)
  checks += 7
}

compareFixture('正常撮合', makeFixture())
compareFixture('星币不足', makeFixture(0))
compareFixture('库存不足', makeFixture(100, { ironPlate: 0, copperPlate: 10 }))
{
  const fixture = makeFixture(50)
  fixture.market.orders = []
  fixture.market.minersGuildRep = 10
  compareFixture('无挂单', fixture)
}

{
  const fixture = makeFixture()
  const market = clone(fixture.market)
  const factory = clone(fixture.factory)
  const entries = matchMarket(market, factory, NOW)
  assert.ok(entries.length >= 3, '正常夹具应产生至少 3 笔成交')
  assert.ok(market.notices && market.notices.length >= 1, '正常夹具应产生失败通知')
  assert.ok(market.credit < fixture.market.credit, '正常夹具应扣除手续费')
  checks += 3
}

console.log(`市场撮合对拍通过：${checks} 项，冻结参考与 MoonBit 生产实现一致`)
