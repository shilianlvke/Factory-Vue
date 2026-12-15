import { describe, expect, it } from 'vitest'
import {
  BUILTIN_TEMPLATES,
  getTemplate,
  listHomeworldTemplates,
  listTemplateSummaries,
  previewTemplate
} from '@/logic/worldgen'

describe('template catalog', () => {
  it('母星目录只列可母星模板，库目录列全部', () => {
    const homeworld = listTemplateSummaries('homeworld')
    const library = listTemplateSummaries('library')
    expect(homeworld).toHaveLength(listHomeworldTemplates().length)
    expect(library).toHaveLength(BUILTIN_TEMPLATES.length)
    expect(homeworld.every(template => template.homeworldAllowed)).toBe(true)
    expect(library.filter(template => !template.homeworldAllowed)).toHaveLength(5)
  })

  it('摘要只给范围，不泄露权重', () => {
    const summary = listTemplateSummaries('library').find(template => template.id === 'temperate')!
    expect(summary.planetMin).toBeLessThanOrEqual(summary.planetMax)
    expect(summary.satelliteMax).toBeLessThanOrEqual(2)
    expect(summary).not.toHaveProperty('biomeWeights')
  })

  it('预览同模板同参数可复现，行星数在范围内', () => {
    const template = getTemplate('ocean')!
    const first = previewTemplate(template)
    const second = previewTemplate(template)
    expect(second.configHash).toBe(first.configHash)
    expect(second.planets.map(planet => planet.index)).toEqual(first.planets.map(planet => planet.index))
    const [min, max] = Array.isArray(template.planetCount)
      ? template.planetCount
      : [template.planetCount, template.planetCount]
    expect(first.planetCount).toBeGreaterThanOrEqual(min)
    expect(first.planetCount).toBeLessThanOrEqual(max)
    expect(first.planets.every(planet => planet.satelliteCount <= template.satelliteMax)).toBe(true)
  })

  it('不同模板给出不同预览', () => {
    const ocean = previewTemplate(getTemplate('ocean')!)
    const frozen = previewTemplate(getTemplate('frozen')!)
    expect(ocean.planets.map(planet => planet.biome).join(',')).not.toBe(
      frozen.planets.map(planet => planet.biome).join(',')
    )
  })
})