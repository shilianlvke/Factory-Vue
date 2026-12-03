/**
 * 电力阶段对拍：冻结 TS 参考实现 vs MoonBit 生产实现。
 * 运行：pnpm run smoke:moonbit-power
 */
import assert from 'node:assert/strict'
import { createFactoryState, grantBuilding, tickPowerPhase, type FactoryContext } from '@/logic/factory/engine'
import type { MaterialId, PlanetFactory } from '@/types/factory'
import { referenceTickPowerPhase } from './moonbit-power-reference'

const approx = (a: number, b: number) => Math.abs(a - b) < 1e-9

function makeFactory(): PlanetFactory {
  const factory = createFactoryState('standard')
  assert.equal(grantBuilding(factory, 'boiler'), true)
  const boiler = factory.buildings[factory.buildings.length - 1]!
  boiler.fuelType = 'coal'
  for (const slot of boiler.slots) slot.powerMachine = 'steamEngine'
  assert.equal(grantBuilding(factory, 'solarArray'), true)
  assert.equal(grantBuilding(factory, 'accumulatorBank'), true)
  factory.fluids.water = 10_000
  factory.stock.coal = 1_000
  factory.storedEnergy = 5
  factory.powerPriority = ['thermal', 'solar', 'nuclear']
  return factory
}

function makeCtx(now: number, satellitePower = 0): FactoryContext {
  return {
    now,
    preset: 'standard',
    techs: [],
    infinite: { mining: 0, smelting: 0, logistics: 0, weapon: 0 },
    satellitePower
  }
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

function compareNumbers(
  label: string,
  actual: Record<string, number | undefined>,
  expected: Record<string, number | undefined>
): void {
  for (const key of new Set([...Object.keys(actual), ...Object.keys(expected)])) {
    assert.ok(approx(actual[key] ?? 0, expected[key] ?? 0), `${label}: ${key} ${actual[key]} != ${expected[key]}`)
  }
}

let checks = 0

function compareCase(label: string, factory: PlanetFactory, demand: number, ctx: FactoryContext, dt = 1): void {
  const refState = clone(factory)
  const prodState = clone(factory)
  const refConsumed: Partial<Record<MaterialId, number>> = {}
  const prodConsumed: Partial<Record<MaterialId, number>> = {}
  const refRatio = referenceTickPowerPhase(refState, demand, dt, ctx, refConsumed)
  const prodRatio = tickPowerPhase(prodState, demand, dt, ctx, prodConsumed)

  assert.ok(approx(prodRatio, refRatio), `${label}: ratio`)
  assert.ok(approx(prodState.powerRatio ?? 0, refState.powerRatio ?? 0), `${label}: powerRatio`)
  assert.ok(approx(prodState.storedEnergy ?? 0, refState.storedEnergy ?? 0), `${label}: storedEnergy`)
  assert.deepEqual(prodState.powerStats, refState.powerStats, `${label}: powerStats`)
  compareNumbers(
    `${label}: fluids`,
    { water: prodState.fluids.water ?? 0, petroleumGas: prodState.fluids.petroleumGas ?? 0 },
    { water: refState.fluids.water ?? 0, petroleumGas: refState.fluids.petroleumGas ?? 0 }
  )
  compareNumbers(
    `${label}: stock`,
    {
      coal: prodState.stock.coal ?? 0,
      solidFuel: prodState.stock.solidFuel ?? 0,
      nuclearFuelCell: prodState.stock.nuclearFuelCell ?? 0,
      depleted: prodState.stock.depletedNuclearFuelCell ?? 0
    },
    {
      coal: refState.stock.coal ?? 0,
      solidFuel: refState.stock.solidFuel ?? 0,
      nuclearFuelCell: refState.stock.nuclearFuelCell ?? 0,
      depleted: refState.stock.depletedNuclearFuelCell ?? 0
    }
  )
  const statuses = (state: PlanetFactory) =>
    state.buildings
      .filter(building => building.type === 'boiler' || building.type === 'nuclearReactor')
      .flatMap(building => building.slots.map(slot => ({ powerMachine: slot.powerMachine ?? '', status: slot.status })))
  assert.deepEqual(statuses(prodState), statuses(refState), `${label}: slots`)
  compareNumbers(`${label}: consumed`, prodConsumed, refConsumed)
  checks += 9
}

compareCase('白天火电+光伏', makeFactory(), 1000, makeCtx(100))
compareCase('无负载备用', makeFactory(), 0, makeCtx(100))
compareCase('夜间蓄电', makeFactory(), 900, makeCtx(1100))
{
  const factory = makeFactory()
  factory.stock.coal = 0
  compareCase('缺煤', factory, 1000, makeCtx(100))
}
{
  const factory = makeFactory()
  factory.fluids.water = 0
  compareCase('缺水', factory, 1000, makeCtx(100))
}
{
  const factory = makeFactory()
  assert.equal(grantBuilding(factory, 'nuclearReactor'), true)
  const reactor = factory.buildings[factory.buildings.length - 1]!
  for (const slot of reactor.slots) slot.powerMachine = 'steamTurbine'
  factory.stock.nuclearFuelCell = 10
  compareCase('核电', factory, 5000, makeCtx(100))
}
compareCase('卫星供电', makeFactory(), 100, makeCtx(100, 500))

console.log(`电力阶段对拍通过：${checks} 项，冻结参考与 MoonBit 生产实现一致`)
