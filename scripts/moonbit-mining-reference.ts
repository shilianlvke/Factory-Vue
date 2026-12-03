/**
 * 冻结的采掘阶段参考实现，仅用于 MoonBit 对拍。
 * 生产代码已切到 @moonbit/core；除非同步更新 moonbit/mining.mbt 与对拍基线，不要修改这里的规则。
 */
import type { BuildingId, MaterialId, PlanetFactory } from '@/types/factory'
import type { FactoryContext } from '@/logic/factory/engine'
import { BUILDINGS, DEFAULT_STORAGE, FLUID_CAPACITY } from '@/config/factory'
import { MATERIALS, MINEABLE } from '@/config/factory/materials'
import { OIL_DECAY_FLOOR } from '@/config/factory/balance'
import { equipmentEffects } from '@/logic/factory/equipment'

function totalLevel(state: PlanetFactory, type: string): number {
  return state.buildings.filter(building => building.type === type && building.enabled).reduce((sum, building) => sum + building.level, 0)
}

function storageCap(state: PlanetFactory): number {
  return DEFAULT_STORAGE + totalLevel(state, 'warehouse') * (BUILDINGS.warehouse.storagePerLevel ?? 5000)
}

function fluidCap(state: PlanetFactory): number {
  let cap = FLUID_CAPACITY
  for (const building of state.buildings) {
    if (!building.enabled || building.type !== 'fluidTank') continue
    cap += (BUILDINGS.fluidTank.fluidCapacityPerLevel ?? 0) * building.level
  }
  return cap
}

function isOreAllowedForBuilding(state: PlanetFactory, type: string, ore: MaterialId | null): boolean {
  if (ore === null) return true
  if (type === 'waterPump') return ore === 'water'
  if (type === 'oilWell') return ore === 'crudeOil'
  if (type === 'ventValve') return Boolean(MATERIALS[ore]?.fluid)
  if (type !== 'mine') return false
  if (!MINEABLE.includes(ore)) return false
  if (ore === 'uraniumOre' && !state.techs.includes('nuclear')) return false
  return true
}

function miningRate(state: PlanetFactory, ctx: FactoryContext, type: BuildingId, level: number, coalMode: boolean, ore: MaterialId): number {
  const def = BUILDINGS[type]
  let rate = def.yieldPerSlot ?? 0
  rate *= 1 + Math.max(0, level - 1) * 0.2
  if (def.canElectrify) {
    if (coalMode) rate *= def.coalSpeedFactor ?? 0.5
    else rate *= 1 + 0.1 * (ctx.techs.includes('miningEfficiency') ? 1 : 0)
  }
  rate *= 1 + 0.02 * ctx.infinite.mining
  rate *= 1 + equipmentEffects(state).speedBonus
  if (type === 'oilWell') {
    const max = state.oreReserveMax?.crudeOil ?? 0
    const left = state.oreReserve.crudeOil ?? 0
    const ratio = max > 0 ? left / max : 1
    rate *= Math.max(OIL_DECAY_FLOOR, ratio)
  } else if (ore) {
    const max = state.oreReserveMax?.[ore] ?? 0
    const left = state.oreReserve[ore] ?? 0
    const ratio = max > 0 ? left / max : 1
    rate *= ratio > 0.4 ? 1 : ratio > 0.2 ? 0.5 : 0.2
  }
  return rate
}

function pushStock(state: PlanetFactory, material: MaterialId, amount: number, cap: number): boolean {
  const def = MATERIALS[material]
  if (def.fluid) {
    const cur = state.fluids[material] ?? 0
    if (cur + amount > fluidCap(state)) return false
    state.fluids[material] = cur + amount
    return true
  }
  const cur = state.stock[material] ?? 0
  if (cur + amount > cap) return false
  state.stock[material] = cur + amount
  return true
}

export function referenceTickMiningPhase(
  state: PlanetFactory,
  ratio: number,
  dt: number,
  ctx: FactoryContext,
  produced: Partial<Record<MaterialId, number>>,
  consumed: Partial<Record<MaterialId, number>>
): void {
  const cap = storageCap(state)
  for (const inst of state.buildings) {
    if (!inst.enabled) continue
    const def = BUILDINGS[inst.type]
    if (!def.yieldPerSlot) continue
    for (const slot of inst.slots) {
      if (!slot.recipeId) continue
      const ore = slot.recipeId as MaterialId
      if (!MATERIALS[ore]) continue
      if (!isOreAllowedForBuilding(state, inst.type, ore)) {
        slot.recipeId = null
        slot.progress = 0
        slot.status = 'idle'
        continue
      }
      if (inst.coalMode) {
        const need = (def.coalPerSlot ?? 0) * dt
        if ((state.stock.coal ?? 0) < need) {
          slot.status = 'starved'
          continue
        }
        state.stock.coal = (state.stock.coal ?? 0) - need
        consumed.coal = (consumed.coal ?? 0) + need
      } else if ((def.powerPerSlot ?? 0) > 0 && ratio <= 0) {
        slot.status = 'undervolt'
        continue
      }
      const rate = miningRate(state, ctx, inst.type, inst.level, inst.coalMode === true, ore) * ((inst.coalMode || (def.powerPerSlot ?? 0) <= 0) ? 1 : ratio)
      slot.progress += rate * dt
      while (slot.progress >= 1) {
        const infiniteWater = inst.type === 'waterPump' && ore === 'water'
        if (!infiniteWater && (state.oreReserve[ore] ?? 0) < 1) break
        if (!pushStock(state, ore, 1, cap)) {
          slot.status = 'blocked'
          break
        }
        if (!infiniteWater) state.oreReserve[ore] = (state.oreReserve[ore] ?? 0) - 1
        if (inst.type === 'oilWell') state.oilExtracted += 1
        produced[ore] = (produced[ore] ?? 0) + 1
        slot.progress -= 1
        slot.status = 'running'
      }
    }
  }
}
