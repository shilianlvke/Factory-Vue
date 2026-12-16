/** 模板预览：与正式生成共用纯函数，但不写注册表、不返回最终地址。 */
import { generateSystem, summarizeSystem } from './generate'
import type { GenerationConfig, SystemKeyParts, SystemTemplate, TemplatePreview } from './types'

export const previewSystem = (
  parts: SystemKeyParts,
  template: SystemTemplate,
  overrides: Partial<GenerationConfig> = {}
): TemplatePreview => {
  const record = generateSystem(parts, template, overrides)
  return {
    templateId: record.templateId,
    templateVersion: record.templateVersion,
    configHash: record.configHash,
    starClass: record.starClass,
    starCount: record.starCount,
    planetCount: record.planetCount,
    planets: record.planets.map(planet => ({
      index: planet.index,
      biome: planet.biome,
      size: planet.size,
      hazard: planet.hazard,
      habitability: planet.habitability,
      resourceBias: planet.resourceBias,
      satelliteCount: planet.satelliteCount,
      homeworldEligible: planet.homeworldEligible
    })),
    summary: summarizeSystem(record)
  }
}