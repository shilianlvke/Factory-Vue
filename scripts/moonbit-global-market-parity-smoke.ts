/**
 * 全局市场撮合对拍：冻结 TS 参考实现 vs MoonBit 生产实现。
 * 运行：pnpm run smoke:moonbit-global-market
 */
import assert from 'node:assert/strict'
import type { World } from '@/core/types'
import { createFactoryState } from '@/logic/factory/engine'
import { createGlobalMarketState, matchGlobalMarket, type GlobalOrder } from '@/logic/factory/globalMarket'
import { createMarketState } from '@/logic/factory/market'
import type { Player } from '@/types/game'
import type { MaterialId } from '@/types/factory'
import { referenceMatchGlobalMarket } from './moonbit-global-market-reference'

const NOW = 1_000_000
const approx = (a: number, b: number) => Math.abs(a - b) < 1e-9

function makePlayer(
  id: string,
  name: string,
  credit: number,
  rep: number,
  stock: Partial<Record<MaterialId, number>>
): Player {
  const factory = createFactoryState('standard')
  for (const [material, amount] of Object.entries(stock)) {
    factory.stock[material as MaterialId] = amount
  }
  const market = createMarketState(0)
  market.credit = credit
  market.minersGuildRep = rep
  return { id, name, factory: { market, factory } } as unknown as Player
}

function makeOrder(
  id: string,
  ownerId: string,
  side: 'buy' | 'sell',
  material: MaterialId,
  price: number,
  amount: number,
  createdAt: number,
  expiresAt: number,
  escrow = false
): GlobalOrder {
  return { id, ownerId, side, material, price, amount, createdAt, expiresAt, escrow }
}

function makeWorld(): World {
  const alice = makePlayer('p1', 'Alice', 100, 100, { ironPlate: 10, copperPlate: 0, coal: 5 })
  const bob = makePlayer('p2', 'Bob', 100, 100, { ironPlate: 0, copperPlate: 5, coal: 5 })
  const market = createGlobalMarketState(0)
  market.orders = [
    makeOrder('s1', 'p1', 'sell', 'ironPlate', 1.2, 6, 1, NOW + 1000),
    makeOrder('b1', 'p2', 'buy', 'ironPlate', 1.3, 10, 2, NOW + 1000),
    makeOrder('b2', 'p1', 'buy', 'copperPlate', 1.6, 5, 3, NOW + 1000),
    makeOrder('s2', 'p2', 'sell', 'copperPlate', 1.4, 5, 4, NOW + 1000),
    makeOrder('s3', 'p1', 'sell', 'coal', 0.9, 2, 5, NOW - 1),
    makeOrder('b3', 'p2', 'buy', 'coal', 0.8, 3, 6, NOW - 1, true),
    makeOrder('s4', 'p1', 'sell', 'coal', 0.9, 2, 8, NOW - 1, true),
    makeOrder('b4', 'ghost', 'buy', 'ironPlate', 1.4, 3, 7, NOW + 1000)
  ]
  return { player: alice, players: [alice, bob], globalMarket: market } as unknown as World
}

function normalizeOrders(world: World): Array<{ id: string; ownerId: string; amount: number; escrow: boolean }> {
  return (world.globalMarket?.orders ?? [])
    .map(order => ({ id: order.id, ownerId: order.ownerId, amount: order.amount, escrow: order.escrow === true }))
    .sort((a, b) => a.id.localeCompare(b.id))
}

function normalizeNotices(player: Player): Array<{ time: number; text: string; kind: string }> {
  return (player.factory.market.notices ?? []).map(notice => ({ time: notice.time, text: notice.text, kind: notice.kind }))
}

let checks = 0

function compareWorld(label: string, factory: () => World): void {
  const refWorld = factory()
  const prodWorld = factory()
  const refFills = referenceMatchGlobalMarket(refWorld, NOW)
  const prodFills = matchGlobalMarket(prodWorld, NOW)

  assert.equal(prodFills, refFills, `${label}: fills`)
  assert.deepEqual(normalizeOrders(prodWorld), normalizeOrders(refWorld), `${label}: orders`)

  for (const id of ['p1', 'p2']) {
    const refPlayer = refWorld.players!.find(player => player.id === id)!
    const prodPlayer = prodWorld.players!.find(player => player.id === id)!
    assert.ok(approx(prodPlayer.factory.market.credit, refPlayer.factory.market.credit), `${label}: ${id} credit`)
    assert.ok(
      approx(prodPlayer.factory.market.minersGuildRep, refPlayer.factory.market.minersGuildRep),
      `${label}: ${id} rep`
    )
    for (const material of ['ironPlate', 'copperPlate', 'coal'] as MaterialId[]) {
      assert.equal(
        prodPlayer.factory.factory.stock[material] ?? 0,
        refPlayer.factory.factory.stock[material] ?? 0,
        `${label}: ${id} stock ${material}`
      )
    }
    assert.deepEqual(prodPlayer.factory.market.log, refPlayer.factory.market.log, `${label}: ${id} logs`)
    assert.deepEqual(normalizeNotices(prodPlayer), normalizeNotices(refPlayer), `${label}: ${id} notices`)
  }
  checks += 12
}

compareWorld('正常撮合', makeWorld)
{
  const make = () => {
    const world = makeWorld()
    world.players![1]!.factory.market.credit = 0
    return world
  }
  compareWorld('星币不足', make)
}
{
  const make = () => {
    const world = makeWorld()
    world.players![0]!.factory.factory.stock.ironPlate = 0
    return world
  }
  compareWorld('库存不足', make)
}
{
  const make = () => {
    const world = makeWorld()
    world.globalMarket!.orders = []
    return world
  }
  compareWorld('无挂单', make)
}

{
  const world = makeWorld()
  const fills = matchGlobalMarket(world, NOW)
  assert.equal(fills, 2, '正常夹具应产生 2 笔成交')
  assert.ok((world.globalMarket?.orders.length ?? 0) === 0, '正常夹具撮合后订单应为空')
  checks += 2
}

console.log(`全局市场撮合对拍通过：${checks} 项，冻结参考与 MoonBit 生产实现一致`)
