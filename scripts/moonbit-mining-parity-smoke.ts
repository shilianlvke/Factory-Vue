/**
 * 采掘阶段对拍：冻结 TS 参考实现 vs MoonBit 生产实现。
 * 运行：pnpm run smoke:moonbit-mining
 */
import assert from 'node:assert/strict'
import { createFactoryState, grantBuilding, tickMiningPhase, type FactoryContext } from '@/logic/factory/engine'
import type { MaterialId, PlanetFactory } from '@/types/factory'
import { referenceTickMiningPhase } from './moonbit-mining-reference'

const approx = (a: number, b: number) => Math.abs(a - b) < 1e-9

function makeFactory(): PlanetFactory {
  const factory = createFactoryState('standard')
  assert.equal(grantBuilding(factory, 'mine', 2), true)
  const mine = factory.buildings[factory.buildings.length - 1]!
  mine.slots[0]!.recipeId = 'ironOre'
  mine.slots[0]!.progress = 0
  assert.equal(grantBuilding(factory, 'waterPump'), true)
  const pump = factory.buildings[factory.buildings.length - 1]!
  pump.slots[0]!.recipeId = 'water'
  pump.slots[0]!.progress = 0
  assert.equal(grantBuilding(factory, 'oilWell'), true)
  const oil = factory.buildings[factory.buildings.length - 1]!
  oil.slots[0]!.recipeId = 'crudeOil'
  oil.slots[0]!.progress = 0
  factory.oreReserve = { ironOre: 1000, crudeOil: 500 }
  factory.oreReserveMax = { ironOre: 1000, crudeOil: 1000 }
  factory.stock.coal = 100
  factory.fluids.water = 0
  return factory
}

function makeCtx(): FactoryContext {
  return { now: 0, preset: 'standard', techs: [], infinite: { mining: 0, smelting: 0, logistics: 0, weapon: 0 } }
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

function compareNumbers(label: string, actual: Record<string, number | undefined>, expected: Record<string, number | undefined>): void {
  for (const key of new Set([...Object.keys(actual), ...Object.keys(expected)])) {
    assert.ok(approx(actual[key] ?? 0, expected[key] ?? 0), `${label}: ${key} ${actual[key]} != ${expected[key]}`)
  }
}

let checks = 0

function compareCase(label: string, factory: PlanetFactory, ratio = 1, dt = 1): void {
  const refState = clone(factory)
  const prodState = clone(factory)
  const refProduced: Partial<Record<MaterialId, number>> = {}
  const prodProduced: Partial<Record<MaterialId, number>> = {}
  const refConsumed: Partial<Record<MaterialId, number>> = {}
  const prodConsumed: Partial<Record<MaterialId, number>> = {}
  referenceTickMiningPhase(refState, ratio, dt, makeCtx(), refProduced, refConsumed)
  tickMiningPhase(prodState, ratio, dt, makeCtx(), prodProduced, prodConsumed)

  const slots = (state: PlanetFactory) =>
    state.buildings
      .filter(building => building.type === 'mine' || building.type === 'waterPump' || building.type === 'oilWell')
      .flatMap(building =>
        building.slots.map(slot => ({ recipeId: slot.recipeId ?? '', progress: slot.progress, status: slot.status }))
      )
  const refSlots = slots(refState)
  const prodSlots = slots(prodState)
  assert.equal(prodSlots.length, refSlots.length, `${label}: slot count`)
  refSlots.forEach((slot, index) => {
    const actual = prodSlots[index]!
    assert.equal(actual.recipeId, slot.recipeId, `${label}: slot ${index} recipe`)
    assert.ok(approx(actual.progress, slot.progress), `${label}: slot ${index} progress`)
    assert.equal(actual.status, slot.status, `${label}: slot ${index} status`)
  })

  compareNumbers(
    `${label}: stock`,
    { ironOre: prodState.stock.ironOre ?? 0, coal: prodState.stock.coal ?? 0, crudeOil: prodState.stock.crudeOil ?? 0 },
    { ironOre: refState.stock.ironOre ?? 0, coal: refState.stock.coal ?? 0, crudeOil: refState.stock.crudeOil ?? 0 }
  )
  compareNumbers(
    `${label}: fluids`,
    { water: prodState.fluids.water ?? 0 },
    { water: refState.fluids.water ?? 0 }
  )
  compareNumbers(`${label}: reserve`, prodState.oreReserve, refState.oreReserve)
  assert.equal(prodState.oilExtracted, refState.oilExtracted, `${label}: oilExtracted`)
  compareNumbers(`${label}: produced`, prodProduced, refProduced)
  compareNumbers(`${label}: consumed`, prodConsumed, refConsumed)
  checks += 8
}

compareCase('正常采掘', makeFactory())
{
  const factory = makeFactory()
  factory.oreReserve.ironOre = 100
  compareCase('低矿量', factory)
}
{
  const factory = makeFactory()
  const mine = factory.buildings.find(building => building.type === 'mine')!
  mine.coalMode = true
  compareCase('燃煤采掘', factory)
}
{
  const factory = makeFactory()
  const mine = factory.buildings.find(building => building.type === 'mine')!
  mine.coalMode = true
  factory.stock.coal = 0
  compareCase('缺煤', factory)
}
compareCase('断电', makeFactory(), 0)
{
  const factory = makeFactory()
  factory.oreReserve.crudeOil = 100
  compareCase('油井衰减', factory)
}
{
  const factory = makeFactory()
  factory.stock.ironOre = 50000
  compareCase('仓库满', factory)
}
{
  const factory = makeFactory()
  const mine = factory.buildings.find(building => building.type === 'mine')!
  mine.slots[0]!.recipeId = 'water'
  compareCase('非法矿种', factory)
}
{
  const factory = makeFactory()
  const mine = factory.buildings.find(building => building.type === 'mine')!
  mine.enabled = false
  compareCase('停用建筑', factory)
}

console.log(`采掘阶段对拍通过：${checks} 项，冻结参考与 MoonBit 生产实现一致`)
