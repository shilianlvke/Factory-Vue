/**
 * 插件内容清理：禁用或加载失败的插件，其内容不能继续留在存档里。
 *
 * 只在读档时执行一次，避免“插件已禁用但建筑还在跑”的幽灵内容；清理是幂等的，
 * 不改变仍被当前内容索引解析的条目。
 */
import type { PlanetFactory } from '@/types/factory'

export interface PluginContentMigrationReport {
  removedBuildings: number
  removedItems: number
  removedRecipes: number
  removedTechs: number
  removedPluginStates: number
}

export function pluginNamespaceOf(id: string): string | undefined {
  const index = id.indexOf(':')
  if (index <= 0) return undefined
  return id.slice(0, index)
}

function isPluginIdAllowed(id: string, allowed: Set<string>): boolean {
  const namespace = pluginNamespaceOf(id)
  return namespace === undefined || allowed.has(namespace)
}

function removeRecordKeys<T>(record: Partial<Record<string, T>> | undefined, allowed: Set<string>): number {
  if (!record) return 0
  let removed = 0
  for (const key of Object.keys(record)) {
    if (!isPluginIdAllowed(key, allowed)) {
      delete record[key]
      removed += 1
    }
  }
  return removed
}

function removeStringList(list: string[] | undefined, allowed: Set<string>): number {
  if (!list) return 0
  const before = list.length
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (!isPluginIdAllowed(list[i]!, allowed)) list.splice(i, 1)
  }
  return before - list.length
}

/**
 * 就地清理工厂存档。返回移除统计，供 UI/日志展示；幂等，可重复调用。
 */
export function migratePluginContent(
  factory: PlanetFactory,
  allowedPluginIds: Iterable<string>
): PluginContentMigrationReport {
  const report: PluginContentMigrationReport = {
    removedBuildings: 0,
    removedItems: 0,
    removedRecipes: 0,
    removedTechs: 0,
    removedPluginStates: 0
  }
  const allowed = new Set([...allowedPluginIds].filter(Boolean))

  factory.buildings = factory.buildings.filter(building => {
    if (isPluginIdAllowed(building.type, allowed)) return true
    report.removedBuildings += 1
    return false
  })

  // 核心建筑槽位可能仍引用被禁用插件的配方；只清槽位，不删除核心建筑。
  for (const building of factory.buildings) {
    for (const slot of building.slots) {
      if (!slot.recipeId || isPluginIdAllowed(slot.recipeId, allowed)) continue
      slot.recipeId = null
      slot.progress = 0
      slot.status = 'idle'
      delete slot.outputItem
      delete slot.techId
      report.removedRecipes += 1
    }
  }

  for (const record of [
    factory.stock,
    factory.fluids,
    factory.payloads,
    factory.equipment,
    factory.oreReserve,
    factory.oreReserveMax
  ]) {
    report.removedItems += removeRecordKeys(record as Partial<Record<string, number>> | undefined, allowed)
  }

  report.removedTechs += removeStringList(factory.techs as string[], allowed)
  report.removedRecipes += removeStringList(factory.unlockedRecipes, allowed)
  removeRecordKeys(factory.researchProgress as Partial<Record<string, number>> | undefined, allowed)

  if (factory.recipeBonus) {
    for (const key of Object.keys(factory.recipeBonus)) {
      if (!isPluginIdAllowed(key, allowed)) {
        delete factory.recipeBonus[key]
        report.removedRecipes += 1
      }
    }
  }
  if (factory.priority) {
    for (const [material, recipes] of Object.entries(factory.priority)) {
      if (!isPluginIdAllowed(material, allowed)) {
        delete factory.priority[material as keyof typeof factory.priority]
        continue
      }
      if (Array.isArray(recipes)) report.removedRecipes += removeStringList(recipes, allowed)
    }
  }
  if (factory.templates) {
    for (const template of factory.templates) {
      for (const entry of template.entries) {
        if (!isPluginIdAllowed(entry.buildingType, allowed)) {
          entry.recipes = []
          report.removedBuildings += 1
          continue
        }
        if (Array.isArray(entry.recipes)) {
          for (let i = 0; i < entry.recipes.length; i += 1) {
            const recipe = entry.recipes[i]
            if (recipe && !isPluginIdAllowed(recipe, allowed)) {
              entry.recipes[i] = null
              report.removedRecipes += 1
            }
          }
        }
      }
    }
  }
  if (factory.pluginData) {
    for (const id of Object.keys(factory.pluginData)) {
      if (!allowed.has(id)) {
        delete factory.pluginData[id]
        report.removedPluginStates += 1
      }
    }
  }
  if (factory.orphaned) {
    for (const id of Object.keys(factory.orphaned)) {
      if (pluginNamespaceOf(id) && !allowed.has(pluginNamespaceOf(id)!)) {
        delete factory.orphaned[id]
        report.removedItems += 1
      }
    }
  }
  return report
}

/** 只读判断，不修改存档；用于 UI 诊断/迁移前提示。 */
export function pluginContentIdsInUse(factory: PlanetFactory): string[] {
  const ids = new Set<string>()
  for (const building of factory.buildings) {
    if (pluginNamespaceOf(building.type)) ids.add(building.type)
  }
  for (const record of [factory.stock, factory.fluids, factory.payloads, factory.equipment]) {
    for (const id of Object.keys(record ?? {})) if (pluginNamespaceOf(id)) ids.add(id)
  }
  return [...ids].sort()
}
