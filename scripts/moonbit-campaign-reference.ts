/**
 * 冻结的战役目标判定参考实现，仅用于 MoonBit 对拍。
 * 生产代码已切到 @moonbit/core；除非同步更新 moonbit/campaign.mbt 与对拍基线，不要修改这里的规则。
 */
import type { BuildingId, CampaignGoal, CampaignQuest, MaterialId, PayloadId, PlanetFactory, TechId } from '@/types/factory'
import type { CampaignContext } from '@/logic/factory/campaign'
import { MATERIALS } from '@/config/factory/materials'

function instanceCount(factory: PlanetFactory, type: BuildingId): number {
  return factory.buildings.filter(building => building.type === type).length
}

function totalLevel(factory: PlanetFactory, type: BuildingId): number {
  return factory.buildings
    .filter(building => building.type === type && building.enabled)
    .reduce((sum, building) => sum + building.level, 0)
}

function materialAmount(factory: PlanetFactory, id: MaterialId): number {
  return MATERIALS[id]?.fluid ? (factory.fluids[id] ?? 0) : (factory.stock[id] ?? 0)
}

function powerMachineCount(factory: PlanetFactory, target: string): number {
  let count = 0
  for (const building of factory.buildings) {
    for (const slot of building.slots) if (slot.powerMachine === target) count += 1
  }
  return count
}

export function referenceIsGoalMet(goal: CampaignGoal, ctx: CampaignContext): boolean {
  const target = String(goal.target)
  switch (goal.type) {
    case 'produce':
      return (
        ctx.productionMaterialRates?.[target] ??
        ctx.productionWindow?.materialRate(target as MaterialId) ??
        ctx.productionRates?.[target] ??
        0
      ) >= goal.amount
    case 'building':
      return instanceCount(ctx.factory, target as BuildingId) >= goal.amount
    case 'buildingLevel':
      return totalLevel(ctx.factory, target as BuildingId) >= goal.amount
    case 'buildingTotal':
      return ctx.factory.buildings.length >= goal.amount
    case 'material':
      return materialAmount(ctx.factory, target as MaterialId) >= goal.amount
    case 'payload':
      return (ctx.factory.payloads[target as PayloadId] ?? 0) >= goal.amount
    case 'ship':
      return (ctx.ships[target] ?? 0) >= goal.amount
    case 'research':
      return ctx.factory.techs.includes(target as TechId)
    case 'wave':
      return (ctx.clearCounts[Number(target)] ?? 0) >= goal.amount
    case 'outpost':
      return ctx.outposts >= goal.amount
    case 'routeCapacity':
      return ctx.routeCapacity >= goal.amount
    case 'cycle':
      return ctx.cycle >= goal.amount
    case 'launch':
      return ctx.launchCount >= goal.amount
    case 'powerMachine':
      return powerMachineCount(ctx.factory, target) >= goal.amount
    default:
      return false
  }
}

export function referenceGoalProgress(goal: CampaignGoal, ctx: CampaignContext): { current: number; target: number } {
  const target = String(goal.target)
  let current = 0
  switch (goal.type) {
    case 'produce':
      current =
        ctx.productionMaterialRates?.[target] ??
        ctx.productionWindow?.materialRate(target as MaterialId) ??
        ctx.productionRates?.[target] ??
        0
      break
    case 'building':
      current = instanceCount(ctx.factory, target as BuildingId)
      break
    case 'buildingLevel':
      current = totalLevel(ctx.factory, target as BuildingId)
      break
    case 'buildingTotal':
      current = ctx.factory.buildings.length
      break
    case 'material':
      current = materialAmount(ctx.factory, target as MaterialId)
      break
    case 'payload':
      current = ctx.factory.payloads[target as PayloadId] ?? 0
      break
    case 'ship':
      current = ctx.ships[target] ?? 0
      break
    case 'research':
      current = ctx.factory.techs.includes(target as TechId) ? 1 : 0
      break
    case 'wave':
      current = ctx.clearCounts[Number(target)] ?? 0
      break
    case 'outpost':
      current = ctx.outposts
      break
    case 'routeCapacity':
      current = ctx.routeCapacity
      break
    case 'cycle':
      current = ctx.cycle
      break
    case 'launch':
      current = ctx.launchCount
      break
    case 'powerMachine':
      current = powerMachineCount(ctx.factory, target)
      break
  }
  return { current, target: goal.amount }
}

export function referenceIsQuestComplete(quest: CampaignQuest, ctx: CampaignContext): boolean {
  return referenceIsGoalMet(quest.main, ctx) && quest.sub.every(goal => referenceIsGoalMet(goal, ctx))
}
