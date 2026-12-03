/**
 * 冻结的配方槽位速度参考实现，仅用于 MoonBit 对拍。
 * 生产代码已切到 @moonbit/core；除非同步更新 moonbit/recipe_speed.mbt 与对拍基线，不要修改这里的规则。
 */
import type { BuildingInstance, MaterialId, PlanetFactory, RecipeDef } from '@/types/factory'
import type { FactoryContext } from '@/logic/factory/engine'
import { BUILDINGS } from '@/config/factory'
import { MATERIALS } from '@/config/factory/materials'
import { equipmentEffects } from '@/logic/factory/equipment'
import { fluidThroughput } from '@/logic/factory/engine'

export function referenceRecipeSpeeds(
  recipeSlots: Array<{ inst: BuildingInstance; recipe: RecipeDef }>,
  ctx: FactoryContext,
  state: PlanetFactory
): number[] {
  return recipeSlots.map(({ inst, recipe }) => {
    const def = BUILDINGS[inst.type]
    let speed = def.speed ?? 1
    speed *= 1 + Math.max(0, inst.level - 1) * 0.2
    if (inst.coalMode) speed *= def.coalSpeedFactor ?? 0.5
    speed *= 1 + inst.modules.filter(module => module === 'speed').length * 0.2
    if (recipe.category === 'smelt') speed *= 1 + 0.1 * (ctx.techs.includes('smeltingOptimization') ? 1 : 0) + 0.05 * ctx.infinite.smelting
    if (inst.type === 'assembler') speed *= 1 + 0.1 * (ctx.techs.includes('advancedAssembly') ? 1 : 0)
    speed *= 1 + (state.recipeBonus?.[recipe.id] ?? 0)
    speed *= 1 + equipmentEffects(state).speedBonus
    if (Object.keys(recipe.outputs).some(id => MATERIALS[id as MaterialId]?.fluid)) {
      speed *= fluidThroughput(state) / 100
    }
    return speed
  })
}
