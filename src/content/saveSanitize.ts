/**
 * 存档清洗：存储边界上唯一一次结构归一。
 *
 * 读档时只处理“无法被当前 ContentIndex 解析”的引用，不改变可解析数据的数值；
 * 未知材料进入 `orphaned`，未知配方槽位清空，未知建筑/科技移除。业务层拿到的
 * 始终是当前结构，不再保留旧字段分支。
 */
import type { FactoryAccount, PlanetFactory } from '@/types/factory'
import type { ContentIndex } from './runtime'

export interface SaveSanitizeReport {
  orphaned: number
  clearedSlots: number
  removedBuildings: number
  removedTechs: number
}

function addOrphan(state: PlanetFactory, key: string, amount = 1): void {
  state.orphaned ??= {}
  state.orphaned[key] = (state.orphaned[key] ?? 0) + amount
}

export function sanitizePlanetFactory(state: PlanetFactory, content: ContentIndex): SaveSanitizeReport {
  const report: SaveSanitizeReport = { orphaned: 0, clearedSlots: 0, removedBuildings: 0, removedTechs: 0 }

  for (const [id, amount] of Object.entries(state.stock ?? {})) {
    if (!content.materials[id]) {
      addOrphan(state, `material:${id}`, amount ?? 0)
      delete state.stock[id as keyof typeof state.stock]
      report.orphaned += 1
    }
  }
  for (const [id, amount] of Object.entries(state.fluids ?? {})) {
    if (!content.materials[id]) {
      addOrphan(state, `fluid:${id}`, amount ?? 0)
      delete state.fluids[id as keyof typeof state.fluids]
      report.orphaned += 1
    }
  }
  for (const [id, amount] of Object.entries(state.payloads ?? {})) {
    if (!content.payloadName[id]) {
      addOrphan(state, `payload:${id}`, amount ?? 0)
      delete state.payloads[id as keyof typeof state.payloads]
      report.orphaned += 1
    }
  }
  for (const [id, amount] of Object.entries(state.equipment ?? {})) {
    if (!content.equipmentMeta[id]) {
      addOrphan(state, `equipment:${id}`, amount ?? 0)
      delete state.equipment[id as keyof typeof state.equipment]
      report.orphaned += 1
    }
  }

  const buildings = []
  for (const building of state.buildings ?? []) {
    if (!content.buildingMap[building.type]) {
      addOrphan(state, `building:${building.type}`, 1)
      report.removedBuildings += 1
      continue
    }
    for (const slot of building.slots ?? []) {
      const recipeId = slot.recipeId
      if (recipeId && !content.recipeMap[recipeId] && !content.materials[recipeId]) {
        addOrphan(state, `recipe:${recipeId}`, 1)
        slot.recipeId = null
        slot.progress = 0
        slot.status = 'idle'
        report.clearedSlots += 1
      }
      if (slot.techId && !content.techMap[slot.techId]) {
        slot.techId = undefined
        slot.progress = 0
        slot.status = 'idle'
        report.clearedSlots += 1
      }
    }
    buildings.push(building)
  }
  state.buildings = buildings

  const techs = (state.techs ?? []).filter(id => {
    if (content.techMap[id]) return true
    report.removedTechs += 1
    return false
  })
  state.techs = techs
  state.unlockedRecipes = (state.unlockedRecipes ?? []).filter(id => Boolean(content.recipeMap[id]))

  const priority: typeof state.priority = {}
  for (const [material, recipes] of Object.entries(state.priority ?? {})) {
    if (!content.materials[material]) continue
    const valid = (recipes ?? []).filter(id => Boolean(content.recipeMap[id]))
    priority[material as keyof typeof priority] = valid
  }
  state.priority = priority

  state.templates = (state.templates ?? []).map(template => ({
    ...template,
    entries: template.entries
      .filter(entry => Boolean(content.buildingMap[entry.buildingType]))
      .map(entry => ({
        ...entry,
        recipes: entry.recipes.map(id => (id && content.recipeMap[id] ? id : null))
      }))
  }))

  return report
}

export function sanitizeFactoryAccount(account: FactoryAccount, content: ContentIndex): SaveSanitizeReport {
  return sanitizePlanetFactory(account.factory, content)
}
