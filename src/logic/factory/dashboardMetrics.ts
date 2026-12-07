/**
 * 总览页聚合指标（纯函数，便于单测）。
 *
 * 视图只负责把 store 里的工厂状态传进来并展示结果。
 */
import type { PlanetFactory, TechId } from '@/types/factory'
import { TECH_MAP } from '@/config/legacyGameConfig'
import { storageCap } from './engine'

export interface PowerSummary {
  installed: number
  used: number
  headroom: number
}

export const powerSummary = (factory: PlanetFactory): PowerSummary => {
  const stats = factory.powerStats
  const installed = (stats?.thermal?.installed ?? 0) + (stats?.solar?.installed ?? 0) + (stats?.nuclear?.installed ?? 0)
  const used = (stats?.thermal?.used ?? 0) + (stats?.solar?.used ?? 0) + (stats?.nuclear?.used ?? 0)
  return { installed, used, headroom: Math.max(0, installed - used) }
}

export interface StorageSummary {
  cap: number
  used: number
  percent: number
}

export const storageSummary = (factory: PlanetFactory): StorageSummary => {
  const cap = storageCap(factory)
  const used = Object.values(factory.stock).reduce((sum, amount) => sum + (amount ?? 0), 0)
  return { cap, used, percent: cap > 0 ? Math.min(100, (used / cap) * 100) : 0 }
}

export interface ResearchSummary {
  maxTechLayer: number
  infiniteLevels: number
  labCount: number
  active: { name: string; percent: number } | null
}

export const researchSummary = (factory: PlanetFactory): ResearchSummary => {
  const maxTechLayer = factory.techs.reduce((max, id) => Math.max(max, TECH_MAP[id]?.layer ?? 0), 0)
  const infiniteLevels = Object.values(factory.infiniteResearch ?? {}).reduce((sum, level) => sum + (level ?? 0), 0)
  const labs = factory.buildings.filter(building => building.type === 'lab')
  for (const building of labs) {
    for (const slot of building.slots) {
      if (!slot.techId) continue
      const techId = slot.techId as TechId
      const tech = TECH_MAP[techId]
      const progress = factory.researchProgress[techId] ?? 0
      const percent = tech && tech.cost > 0 ? Math.min(100, (progress / tech.cost) * 100) : 0
      return { maxTechLayer, infiniteLevels, labCount: labs.length, active: { name: tech?.name ?? techId, percent } }
    }
  }
  return { maxTechLayer, infiniteLevels, labCount: labs.length, active: null }
}
