/**
 * 游戏主配置：工厂、市场、装备、舰船与载荷的唯一配置入口。
 *
 * 可热更新的内容（材料、建筑、配方、科技）由当前内容包提供，其余系统常量
 * 以本文件导出的 TS 常量为准。业务代码统一从 `@/config/gameConfig` 读取，
 * 不再维护第二个配置桶。
 */
import type { BuildingId, MaterialId, TechId } from '@/types/factory'
import { BUILDINGS, DEFAULT_BUILDINGS } from './factory/buildings'
import { RECIPES } from './factory/recipes'
import { TECHS, TECH_MAP } from './factory/techs'
import {
  DEMOLISH_REFUND,
  MAX_LEVEL,
  UPGRADE_MULTIPLIER,
  UPGRADE_MULTIPLIER_POWER,
  UPGRADE_MULTIPLIER_SILO
} from './factory/balance'

export * from './factory/balance'
export * from './factory/buildings'
export * from './factory/materials'
export * from './factory/recipes'
export * from './factory/techs'
export * from './factory/icons'
export * from './factory/market'
export * from './factory/equipment'
export * from './factory/payloads'
export * from './factory/ships'
export * from './factory/zoneColors'

/** 建筑槽位数：等级即槽位数，上限 16 */
export function slotsOfLevel(level: number): number {
  return Math.max(1, Math.min(MAX_LEVEL, level))
}

/** 升级倍率，发电 1.6、发射井 2.0，其余 1.35 */
function upgradeMultiplier(id: BuildingId): number {
  if (id === 'rocketSilo') return UPGRADE_MULTIPLIER_SILO
  if (BUILDINGS[id].powerPerLevel) return UPGRADE_MULTIPLIER_POWER
  return UPGRADE_MULTIPLIER
}

/** 新建一座实例的成本 */
export function newCost(id: BuildingId): Partial<Record<MaterialId, number>> {
  return BUILDINGS[id].baseCost
}

/** 从当前等级升到 nextLevel 的成本；nextLevel 为 1 时等同新建 */
export function upgradeCost(id: BuildingId, nextLevel: number): Partial<Record<MaterialId, number>> {
  if (nextLevel <= 1) return newCost(id)
  const factor = Math.pow(upgradeMultiplier(id), nextLevel - 1)
  const out: Partial<Record<MaterialId, number>> = {}
  for (const [k, v] of Object.entries(BUILDINGS[id].baseCost)) {
    out[k as MaterialId] = Math.ceil((v as number) * factor)
  }
  return out
}

/** 拆除返还 */
export function demolishRefund(id: BuildingId, level: number): Partial<Record<MaterialId, number>> {
  const out: Partial<Record<MaterialId, number>> = {}
  for (const [k, v] of Object.entries(BUILDINGS[id].baseCost)) {
    out[k as MaterialId] = Math.floor((v as number) * level * DEMOLISH_REFUND)
  }
  return out
}

/** 依据已完成科技，得到可用的配方；配方的 unlockedBy 是唯一来源 */
export function unlockedRecipes(techs: readonly TechId[]): typeof RECIPES {
  return RECIPES.filter(recipe => !recipe.unlockedBy || techs.includes(recipe.unlockedBy))
}

/** 依据已完成科技，得到可用的建筑 */
export function unlockedBuildings(techs: readonly TechId[]): BuildingId[] {
  const set = new Set<BuildingId>(DEFAULT_BUILDINGS)
  for (const t of techs) {
    const def = TECH_MAP[t]
    def?.unlockBuildings?.forEach(b => set.add(b))
  }
  return [...set]
}

/** 科技当前是否可研究：前置全部完成 */
export function canResearch(id: TechId, techs: readonly TechId[]): boolean {
  const def = TECH_MAP[id]
  if (!def) return false
  if (techs.includes(id)) return false
  return def.requires.every(r => techs.includes(r))
}

/** 下一项可研究的科技 */
export function availableTechs(techs: readonly TechId[]): TechId[] {
  return TECHS.filter(t => canResearch(t.id, techs)).map(t => t.id)
}
