/**
 * 引擎 tick 研究阶段对拍：冻结 TS 参考实现 vs MoonBit 生产实现。
 * 运行：pnpm run smoke:moonbit-research
 */
import assert from 'node:assert/strict'
import { TECH_MAP } from '@/config/factory/techs'
import { createFactoryState, grantBuilding, tickResearchPhase } from '@/logic/factory/engine'
import type { MaterialId, PlanetFactory, TechId } from '@/types/factory'
import { referenceTickResearchPhase } from './moonbit-research-reference'

const PACKS = ['automationPack', 'logisticPack', 'chemicalPack', 'militaryPack', 'productionPack', 'utilityPack'] as const

function makeFactory(
  techId: TechId,
  stock: Partial<Record<MaterialId, number>>,
  techs: TechId[] = ['power'],
  level = 2,
  speedModules = 1,
  progress = 0
): PlanetFactory {
  const factory = createFactoryState('standard')
  assert.equal(grantBuilding(factory, 'lab', level), true)
  const lab = factory.buildings[factory.buildings.length - 1]!
  lab.modules = Array.from({ length: speedModules }, () => 'speed' as const)
  for (const slot of lab.slots) slot.techId = undefined
  lab.slots[0]!.techId = techId
  factory.techs = [...techs]
  for (const [material, amount] of Object.entries(stock)) {
    factory.stock[material as MaterialId] = amount
  }
  if (progress > 0) factory.researchProgress[techId] = progress
  return factory
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const approx = (a: number, b: number) => Math.abs(a - b) < 1e-9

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

function compareCase(label: string, factory: PlanetFactory, ratio: number, dt = 1): void {
  const refState = clone(factory)
  const prodState = clone(factory)
  const refConsumed: Partial<Record<MaterialId, number>> = {}
  const prodConsumed: Partial<Record<MaterialId, number>> = {}
  const refResearched: TechId[] = []
  const prodResearched: TechId[] = []

  referenceTickResearchPhase(refState, ratio, dt, refConsumed, refResearched)
  tickResearchPhase(prodState, ratio, dt, prodConsumed, prodResearched)

  assert.deepEqual(prodState.techs, refState.techs, `${label}: techs`)
  compareNumbers(`${label}: progress`, prodState.researchProgress, refState.researchProgress)
  for (const pack of PACKS) {
    assert.ok(
      approx(prodState.stock[pack] ?? 0, refState.stock[pack] ?? 0),
      `${label}: stock ${pack} ${prodState.stock[pack]} != ${refState.stock[pack]}`
    )
  }
  const labSlots = (state: PlanetFactory) =>
    state.buildings
      .filter(building => building.type === 'lab')
      .flatMap(building => building.slots.map(slot => ({ techId: slot.techId ?? '', status: slot.status })))
  assert.deepEqual(labSlots(prodState), labSlots(refState), `${label}: lab slots`)
  compareNumbers(`${label}: consumed`, prodConsumed, refConsumed)
  assert.deepEqual(prodResearched, refResearched, `${label}: researched`)
  checks += 11
}

const layer2Tech = Object.keys(TECH_MAP).find(id => TECH_MAP[id as TechId]?.layer === 2) as TechId

compareCase('正常推进', makeFactory('automation', { automationPack: 10 }), 1)
compareCase('研究完成', makeFactory('automation', { automationPack: 10 }, ['power'], 2, 1, 9.9), 1)
compareCase('科技包不足', makeFactory('automation', { automationPack: 0 }), 1)
compareCase('电力不足', makeFactory('automation', { automationPack: 10 }), 0)
compareCase('无电力科技', makeFactory('automation', { automationPack: 10 }, []), 0)
compareCase('第二层科技包', makeFactory(layer2Tech, { automationPack: 10, logisticPack: 10 }), 1)
compareCase('已完成科技', makeFactory('automation', { automationPack: 10 }, ['power', 'automation']), 1)
compareCase('无效科技', makeFactory('notATech' as TechId, { automationPack: 10 }), 1)
compareCase('半秒步长', makeFactory('automation', { automationPack: 10 }), 1, 0.5)

console.log(`研究阶段对拍通过：${checks} 项，冻结参考与 MoonBit 生产实现一致`)
