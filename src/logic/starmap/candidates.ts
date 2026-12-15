/**
 * 开局候选恒星系：只生成可预览的 `SystemRecord`，不写注册表。
 *
 * 候选坐标是显式预留用的 48/56 位编号；确认落位时才由注册器按同一编号注册。
 */
import { sha256Hex } from '@/core/sha256'
import {
  GALAXY_RESERVED,
  SYSTEM_RESERVED
} from '@/core/coordinates'
import {
  configHash,
  generateSystem,
  normalizeConfig,
  type GenerationConfig,
  type SystemRecord,
  type SystemTemplate,
  TemplateError
} from '@/logic/worldgen'

export interface CandidateSystem {
  candidateId: string
  galaxy: bigint
  system: bigint
  record: SystemRecord
}

export interface CandidateBatch {
  batchId: string
  accountId: string
  universeId: string
  region: number
  templateId: string
  templateVersion: number
  configHash: string
  /** 归一化后的模板参数；落位时与 `record.seed` 一起重放。 */
  config: GenerationConfig
  nonce: number
  createdAt: number
  expiresAt: number
  refreshAvailableAt: number
  systems: CandidateSystem[]
}

export interface CandidateInput {
  accountId: string
  universeId: string
  region: number
  template: SystemTemplate
  config?: Partial<GenerationConfig>
  nonce: number
  now?: number
}

const hashOf = (...parts: Array<string | number>): string => sha256Hex(parts.join('|'))

const coordinateFrom = (hex: string, reserved: bigint): bigint => {
  const value = BigInt(`0x${hex}`)
  return 1n + (value % (reserved - 1n))
}

const candidateIdOf = (seed: string): string => `cand_${seed.slice(0, 24)}`

/**
 * 同一 (账号、宇宙、模板版本、配置、nonce) 必得同一批候选。
 * 模板只提供权重，不同编号仍会生成不同行星。
 */
export const createCandidateBatch = (input: CandidateInput): CandidateBatch => {
  if (!input.template.homeworldAllowed) {
    throw new TemplateError('TEMPLATE_NOT_SETTLEABLE', '该模板不允许作为母星')
  }
  const config = normalizeConfig(input.template, input.config)
  const hash = configHash(config)
  const now = input.now ?? Date.now()
  const seed = hashOf(
    'candidate-batch',
    input.accountId,
    input.universeId,
    input.template.id,
    input.template.version,
    hash,
    input.nonce
  )
  const count = 3 + (Number.parseInt(seed.slice(0, 2), 16) % 3)
  const systems: CandidateSystem[] = []
  for (let index = 0; index < count; index += 1) {
    const systemSeed = hashOf(seed, 'system', index)
    const galaxy = coordinateFrom(systemSeed.slice(0, 12), GALAXY_RESERVED)
    const system = coordinateFrom(systemSeed.slice(12, 26), SYSTEM_RESERVED)
    const record = generateSystem(
      {
        universeId: input.universeId,
        region: input.region,
        galaxy,
        system
      },
      input.template,
      { ...config, seed: systemSeed.slice(26, 42) }
    )
    systems.push({
      candidateId: candidateIdOf(systemSeed),
      galaxy,
      system,
      record
    })
  }

  return {
    batchId: `batch_${seed.slice(0, 20)}`,
    accountId: input.accountId,
    universeId: input.universeId,
    region: input.region,
    templateId: input.template.id,
    templateVersion: input.template.version,
    configHash: hash,
    config,
    nonce: input.nonce,
    createdAt: now,
    expiresAt: now + 15 * 60 * 1000,
    refreshAvailableAt: now + 5000,
    systems
  }
}

export const candidateView = (candidate: CandidateSystem): {
  candidateId: string
  galaxy: string
  system: string
  templateId: string
  templateVersion: number
  starClass: string
  starCount: number
  planetCount: number
  planets: Array<{
    index: number
    biome: string
    size: string
    hazard: string
    habitability: number
    resourceBias: string
    richness: number
    satelliteCount: number
    homeworldEligible: boolean
  }>
} => ({
  candidateId: candidate.candidateId,
  galaxy: candidate.galaxy.toString(),
  system: candidate.system.toString(),
  templateId: candidate.record.templateId,
  templateVersion: candidate.record.templateVersion,
  starClass: candidate.record.starClass,
  starCount: candidate.record.starCount,
  planetCount: candidate.record.planetCount,
  planets: candidate.record.planets.map(planet => ({
    index: planet.index,
    biome: planet.biome,
    size: planet.size,
    hazard: planet.hazard,
    habitability: planet.habitability,
    resourceBias: planet.resourceBias,
    richness: planet.richness,
    satelliteCount: planet.satelliteCount,
    homeworldEligible: planet.homeworldEligible
  }))
})