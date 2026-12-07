import { describe, expect, it } from 'vitest'
import { TECH_MAP } from '@/config/legacyGameConfig'
import { createFactoryState } from '@/logic/factory/engine'
import { powerSummary, researchSummary, storageSummary } from '@/logic/factory/dashboardMetrics'
import type { BuildingInstance, PlanetFactory, TechId } from '@/types/factory'

const factory = (): PlanetFactory => createFactoryState()

describe('dashboardMetrics', () => {
  it('电力装机/使用/余量汇总', () => {
    const state = factory()
    state.powerStats = {
      thermal: { installed: 100, used: 40 },
      solar: { installed: 50, used: 10 },
      nuclear: { installed: 25, used: 20 }
    } as PlanetFactory['powerStats']
    expect(powerSummary(state)).toEqual({ installed: 175, used: 70, headroom: 105 })
  })

  it('仓储使用量与百分比封顶', () => {
    const state = factory()
    state.stock = { ironOre: 30, copperOre: 20 }
    const summary = storageSummary(state)
    expect(summary.used).toBe(50)
    expect(summary.percent).toBeGreaterThanOrEqual(0)
    expect(summary.percent).toBeLessThanOrEqual(100)
  })

  it('科技层级、无限研究与实验室进度', () => {
    const state = factory()
    const techId = Object.keys(TECH_MAP)[0] as TechId
    const tech = TECH_MAP[techId]!
    state.techs = [techId]
    state.infiniteResearch = { mining: 3, logistics: 2 } as PlanetFactory['infiniteResearch']
    state.researchProgress = { [techId]: tech.cost / 2 } as PlanetFactory['researchProgress']
    state.buildings = [
      {
        id: 'lab-1',
        type: 'lab',
        x: 0,
        y: 0,
        level: 1,
        enabled: true,
        slots: [{ techId, progress: 0, status: 'running' }]
      } as unknown as BuildingInstance
    ]
    const summary = researchSummary(state)
    expect(summary.maxTechLayer).toBe(tech.layer ?? 0)
    expect(summary.infiniteLevels).toBe(5)
    expect(summary.labCount).toBe(1)
    expect(summary.active?.name).toBe(tech.name)
    expect(summary.active?.percent).toBeCloseTo(50, 5)
  })
})
