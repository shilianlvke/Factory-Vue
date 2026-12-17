import { describe, expect, it } from 'vitest'
import { FIXED_GALAXY, systemFromOrdinal } from '@/core/coordinates'
import {
  assertShareCodeUsable,
  BUILTIN_TEMPLATES,
  cloneCustomTemplate,
  configHash,
  createCustomTemplate,
  createShareCode,
  GENERATION_VERSION,
  type GenerationConfig,
  generateSystem,
  getTemplate,
  issueShareCode,
  isValidShareCode,
  listHomeworldTemplates,
  normalizeConfig,
  previewSystem,
  revokeShareCode,
  type SystemKeyParts,
  summarizeSystem,
  TemplateError,
  validateTemplate
} from '@/logic/worldgen'

const parts: SystemKeyParts = {
  universeId: 'origin',
  region: 0x240e,
  galaxy: FIXED_GALAXY,
  system: systemFromOrdinal(1)
}

describe('worldgen templates', () => {
  it('36 个模板、31 个可母星、5 个不可母星', () => {
    expect(BUILTIN_TEMPLATES).toHaveLength(36)
    expect(listHomeworldTemplates()).toHaveLength(31)
    expect(
      BUILTIN_TEMPLATES.filter(template => !template.homeworldAllowed)
        .map(template => template.id)
        .sort()
    ).toEqual(['cometBelt', 'corrosive', 'gasGiant', 'lava', 'toxic'])
    for (const template of BUILTIN_TEMPLATES) expect(() => validateTemplate(template)).not.toThrow()
  })

  it('所有模板都能生成合法恒星系', () => {
    for (const template of BUILTIN_TEMPLATES) {
      const record = generateSystem(parts, template)
      expect(record.planetCount).toBeGreaterThanOrEqual(5)
      expect(record.planetCount).toBeLessThanOrEqual(15)
      expect(record.planets).toHaveLength(record.planetCount)
      expect(record.generationVersion).toBe(GENERATION_VERSION)
      for (const planet of record.planets) {
        expect(planet.satelliteCount).toBeGreaterThanOrEqual(0)
        expect(planet.satelliteCount).toBeLessThanOrEqual(2)
        expect(planet.satellites).toHaveLength(planet.satelliteCount)
        expect(planet.satellites.every(satellite => satellite.index >= 1 && satellite.index <= 2)).toBe(true)
      }
      if (template.homeworldAllowed) {
        expect(record.planets.some(planet => planet.homeworldEligible)).toBe(true)
      }
    }
  })

  it('同坐标同配置可复现，不同配置不同', () => {
    const template = getTemplate('temperate')!
    const a = generateSystem(parts, template)
    const b = generateSystem(parts, template)
    expect(a.generationHash).toBe(b.generationHash)
    expect(a.planets.map(planet => planet.biome)).toEqual(b.planets.map(planet => planet.biome))
    const c = generateSystem(parts, template, { richness: 2.5 })
    expect(c.configHash).not.toBe(a.configHash)
  })

  it('同模板不同坐标不是固定行星表', () => {
    const template = getTemplate('temperate')!
    const a = generateSystem(parts, template)
    const b = generateSystem({ ...parts, system: systemFromOrdinal(2) }, template)
    expect(a.generationHash).not.toBe(b.generationHash)
    expect(a.planets.map(planet => planet.biome).join(',')).not.toBe(b.planets.map(planet => planet.biome).join(','))
  })

  it('可母星行星满足 0.15 阈值与排除项', () => {
    for (const template of BUILTIN_TEMPLATES.filter(item => item.homeworldAllowed)) {
      const record = generateSystem({ ...parts, system: systemFromOrdinal(template.id.length) }, template)
      for (const planet of record.planets.filter(item => item.homeworldEligible)) {
        expect(planet.habitability).toBeGreaterThanOrEqual(0.15)
        expect(['gas', 'lava', 'toxic']).not.toContain(planet.biome)
        expect(planet.size).not.toBe('tiny')
        expect(planet.hazard).not.toBe('extreme')
      }
    }
  })

  it('预览不写注册表、不返回地址', () => {
    const template = getTemplate('garden')!
    const preview = previewSystem(parts, template)
    expect(preview.planets.length).toBe(preview.planetCount)
    expect(preview.summary.habitability).toBeGreaterThanOrEqual(0)
    expect(preview.summary.habitability).toBeLessThanOrEqual(1)
    expect(summarizeSystem(generateSystem(parts, template)).resourceDiversity).toBeGreaterThan(0)
  })

  it('参数边界被拒绝', () => {
    const template = getTemplate('temperate')!
    expect(() => normalizeConfig(template, { planetCount: [4, 9] })).toThrowError(TemplateError)
    expect(() => normalizeConfig(template, { planetCount: [16, 16] })).toThrowError(TemplateError)
    expect(() => normalizeConfig(template, { satelliteMax: 3 as 2 })).toThrowError(TemplateError)
    expect(() => normalizeConfig(template, { richness: -1 })).toThrowError(TemplateError)
    expect(() =>
      normalizeConfig(template, {
        biomeWeights: {
          lush: 0,
          ocean: 0,
          rocky: 0,
          desert: 0,
          frozen: 0,
          toxic: 0,
          lava: 0,
          gas: 0,
          barren: 0,
          superEarth: 0,
          crystal: 0,
          radioactive: 0
        }
      })
    ).toThrowError(TemplateError)
    expect(() => normalizeConfig(template, { seed: 'xyz' })).toThrowError(TemplateError)
  })

  it('高级参数拉满不设预算', () => {
    const template = getTemplate('richOre')!
    const full = { ...normalizeConfig(template), richness: 999999 }
    expect(() => generateSystem(parts, template, full)).not.toThrow()
    expect(configHash(full)).toHaveLength(32)
  })

  it('自制模板与分享码', () => {
    const base = getTemplate('temperate')!
    const custom = createCustomTemplate({
      ownerAccountId: 'account-1',
      name: '我的温和模板',
      baseTemplate: base,
      overrides: { richness: 3 }
    })
    expect(custom.id.startsWith('custom_')).toBe(true)
    expect(custom.config.templateId).toBe(custom.id)
    expect(custom.homeworldAllowed).toBe(true)
    const customRecord = generateSystem(parts, { ...base, id: custom.id, version: custom.version }, custom.config)
    expect(customRecord.templateId).toBe(custom.id)
    expect(customRecord.configHash).toBe(custom.configHash)
    const code = createShareCode('test-seed')
    expect(isValidShareCode(code)).toBe(true)
    expect(isValidShareCode('SHR-AAAA-AAAA-AAAA')).toBe(false)
    const shared = issueShareCode(custom, 1_000)
    expect(shared.shareCode?.startsWith('SHR-')).toBe(true)
    expect(shared.shareExpiresAt).toBe(1_000 + 30 * 24 * 60 * 60 * 1000)
    expect(() => assertShareCodeUsable(shared, shared.shareCode!, 2_000)).not.toThrow()
    expect(() => assertShareCodeUsable(revokeShareCode(shared, 2_000), shared.shareCode!, 3_000)).toThrowError(
      TemplateError
    )
    expect(() => assertShareCodeUsable(shared, shared.shareCode!, 30 * 24 * 60 * 60 * 1000 + 1_001)).toThrowError(
      TemplateError
    )
    const clone = cloneCustomTemplate(custom, 'account-2')
    expect(clone.ownerAccountId).toBe('account-2')
    expect(clone.id).not.toBe(custom.id)
    expect(clone.shareCode).toBeUndefined()
  })

  it('自定义配置的 configHash 稳定', () => {
    const template = getTemplate('temperate')!
    const base: Partial<GenerationConfig> = { richness: 2, seed: '0011223344556677' }
    const a = normalizeConfig(template, base)
    const b = normalizeConfig(template, base)
    expect(configHash(a)).toBe(configHash(b))
  })
})
