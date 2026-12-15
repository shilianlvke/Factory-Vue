/** 模板目录投影：列表只给摘要，预览复用正式生成但不写注册表。 */
import { previewSystem } from './preview'
import { BUILTIN_TEMPLATES, listHomeworldTemplates } from './templates'
import type { GenerationConfig, PlanetCount, SystemTemplate } from './types'

export type TemplateScope = 'homeworld' | 'library'

export interface TemplateSummary {
  id: string
  version: number
  name: string
  family: string
  description: string
  homeworldAllowed: boolean
  planetMin: number
  planetMax: number
  satelliteMax: number
}

const planetRange = (count: PlanetCount): [number, number] =>
  typeof count === 'number' ? [count, count] : [count[0], count[1]]

export const summarizeTemplate = (template: SystemTemplate): TemplateSummary => {
  const [planetMin, planetMax] = planetRange(template.planetCount)
  return {
    id: template.id,
    version: template.version,
    name: template.name,
    family: template.family,
    description: template.description,
    homeworldAllowed: template.homeworldAllowed,
    planetMin,
    planetMax,
    satelliteMax: template.satelliteMax
  }
}

export const listTemplateSummaries = (scope: TemplateScope = 'homeworld'): TemplateSummary[] =>
  (scope === 'library' ? BUILTIN_TEMPLATES : listHomeworldTemplates()).map(summarizeTemplate)

/** 示例预览固定坐标；同模板同参数结果稳定，不代表任何真实恒星系。 */
export const previewTemplate = (template: SystemTemplate, config: Partial<GenerationConfig> = {}) =>
  previewSystem(
    { universeId: 'preview', region: 0, galaxy: 1n, system: 1n },
    template,
    { ...config, seed: config.seed ?? '0000000000000000' }
  )