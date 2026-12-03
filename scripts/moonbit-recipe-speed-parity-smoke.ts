/**
 * 配方槽位速度对拍：冻结 TS 参考实现 vs MoonBit 生产实现。
 * 运行：pnpm run smoke:moonbit-recipe-speed
 */
import assert from 'node:assert/strict'
import { MATERIALS } from '@/config/factory/materials'
import { RECIPES } from '@/config/factory/recipes'
import { createFactoryState, grantBuilding, tickRecipeSpeeds, type FactoryContext } from '@/logic/factory/engine'
import type { BuildingInstance, MaterialId, PlanetFactory, RecipeDef } from '@/types/factory'
import { referenceRecipeSpeeds } from './moonbit-recipe-speed-reference'

const approx = (a: number, b: number) => Math.abs(a - b) < 1e-9

function makeCtx(): FactoryContext {
  return {
    now: 0,
    preset: 'standard',
    techs: ['smeltingOptimization', 'advancedAssembly'],
    infinite: { mining: 0, smelting: 2, logistics: 0, weapon: 0 }
  }
}

function makeFactory(): PlanetFactory {
  const factory = createFactoryState('standard')
  factory.techs = ['smeltingOptimization', 'advancedAssembly']
  assert.equal(grantBuilding(factory, 'electricFurnace', 2), true)
  assert.equal(grantBuilding(factory, 'assembler', 3), true)
  assert.equal(grantBuilding(factory, 'chemicalPlant', 2), true)
  assert.equal(grantBuilding(factory, 'logisticsTower', 2), true)
  const assembler = factory.buildings.find(building => building.type === 'assembler')!
  assembler.modules = ['speed', 'speed']
  factory.recipeBonus = { ironPlate: 0.1 }
  return factory
}

function buildingOf(factory: PlanetFactory, type: string): BuildingInstance {
  return factory.buildings.find(building => building.type === type)!
}

const smeltRecipe = RECIPES.find(recipe => recipe.category === 'smelt')!
const craftRecipe = RECIPES.find(recipe => recipe.category === 'craft')!
const fluidRecipe = RECIPES.find(recipe => Object.keys(recipe.outputs).some(id => MATERIALS[id as MaterialId]?.fluid))!

let checks = 0

function compareCase(label: string, factory: PlanetFactory, slots: Array<{ inst: BuildingInstance; recipe: RecipeDef }>): void {
  const ctx = makeCtx()
  const expected = referenceRecipeSpeeds(slots, ctx, factory)
  const actual = tickRecipeSpeeds(slots, ctx, factory)
  assert.equal(actual.length, expected.length, `${label}: length`)
  actual.forEach((speed, index) => {
    assert.ok(approx(speed, expected[index]!), `${label}: slot ${index} ${speed} != ${expected[index]}`)
    checks += 1
  })
}

{
  const factory = makeFactory()
  compareCase('冶炼', factory, [{ inst: buildingOf(factory, 'electricFurnace'), recipe: smeltRecipe }])
}
{
  const factory = makeFactory()
  const furnace = buildingOf(factory, 'electricFurnace')
  furnace.coalMode = true
  compareCase('燃煤冶炼', factory, [{ inst: furnace, recipe: smeltRecipe }])
}
{
  const factory = makeFactory()
  compareCase('装配机', factory, [{ inst: buildingOf(factory, 'assembler'), recipe: craftRecipe }])
}
{
  const factory = makeFactory()
  compareCase('流体配方', factory, [{ inst: buildingOf(factory, 'chemicalPlant'), recipe: fluidRecipe }])
}
{
  const factory = makeFactory()
  compareCase('配方加成', factory, [{ inst: buildingOf(factory, 'electricFurnace'), recipe: smeltRecipe }])
}
{
  const factory = makeFactory()
  compareCase('多槽位', factory, [
    { inst: buildingOf(factory, 'electricFurnace'), recipe: smeltRecipe },
    { inst: buildingOf(factory, 'assembler'), recipe: craftRecipe },
    { inst: buildingOf(factory, 'chemicalPlant'), recipe: fluidRecipe }
  ])
}

console.log(`配方槽位速度对拍通过：${checks} 项，冻结参考与 MoonBit 生产实现一致`)
