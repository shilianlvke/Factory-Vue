/**
 * 冻结的引擎 tick 研究阶段参考实现，仅用于 MoonBit 对拍。
 * 生产代码已切到 @moonbit/core；除非同步更新 moonbit/engine_tick.mbt 与对拍基线，不要修改这里的规则。
 */
import type { MaterialId, PlanetFactory, TechId } from '@/types/factory'
import { TECH_MAP } from '@/config/factory/techs'

const LAB_RESEARCH_SPEED_PER_LEVEL = 0.15
const MODULE_SPEED_BONUS = 0.2
const RESEARCH_UNITS_PER_SLOT = 1

const LAYER_PACK_IDS: Record<number, MaterialId[]> = {
  1: ['automationPack'],
  2: ['automationPack', 'logisticPack'],
  3: ['automationPack', 'logisticPack', 'chemicalPack'],
  4: ['automationPack', 'logisticPack', 'chemicalPack', 'militaryPack'],
  5: ['automationPack', 'logisticPack', 'chemicalPack', 'militaryPack', 'productionPack'],
  6: ['automationPack', 'logisticPack', 'chemicalPack', 'militaryPack', 'productionPack', 'utilityPack']
}

function packsForLayer(layer: number): MaterialId[] {
  return LAYER_PACK_IDS[layer] ?? LAYER_PACK_IDS[1]!
}

function labSpeed(level: number, speedModules: number): number {
  return (1 + Math.max(0, level - 1) * LAB_RESEARCH_SPEED_PER_LEVEL) * (1 + speedModules * MODULE_SPEED_BONUS)
}

export function referenceTickResearchPhase(
  state: PlanetFactory,
  ratio: number,
  dt: number,
  consumed: Partial<Record<MaterialId, number>>,
  researched: TechId[]
): void {
  for (const inst of state.buildings) {
    if (!inst.enabled || inst.type !== 'lab') continue
    const speed = labSpeed(inst.level, inst.modules.filter(module => module === 'speed').length)
    for (const slot of inst.slots) {
      const techId = slot.techId
      if (!techId) {
        slot.status = 'idle'
        continue
      }
      const tech = TECH_MAP[techId]
      if (!tech || state.techs.includes(techId)) {
        slot.techId = undefined
        slot.status = 'idle'
        continue
      }
      const packs = packsForLayer(tech.layer)
      const researchPower = state.techs.includes('power') ? ratio : 1
      if (researchPower <= 0) {
        slot.status = 'undervolt'
        continue
      }
      const units = RESEARCH_UNITS_PER_SLOT * dt * speed * researchPower
      const available = Math.min(...packs.map(pack => state.stock[pack] ?? 0))
      if (available <= 0) {
        slot.status = 'starved'
        continue
      }
      const consumedUnits = Math.min(units, available)
      for (const pack of packs) {
        state.stock[pack] = Math.max(0, (state.stock[pack] ?? 0) - consumedUnits)
        consumed[pack] = (consumed[pack] ?? 0) + consumedUnits
      }
      const next = (state.researchProgress[techId] ?? 0) + consumedUnits
      if (next >= tech.cost) {
        state.researchProgress[techId] = 0
        state.techs.push(techId)
        researched.push(techId)
        slot.techId = undefined
        slot.status = 'idle'
      } else {
        state.researchProgress[techId] = next
        slot.status = 'running'
      }
    }
  }
}
