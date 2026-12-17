/**
 * 开局候选恒星系：只生成可预览的 `SystemRecord`，不写注册表。
 *
 * 候选恒星系显式预留 32 位编号；确认落位时才由注册器按同一编号注册。
 */

import {
  distanceBetweenSystems,
  FIXED_GALAXY,
  SYSTEM_ORDINAL_MAX,
  type SystemCoordinate,
  systemFromOrdinal
} from '@/core/coordinates'
import { sha256Hex } from '@/core/sha256'
import type { CellKey } from '@/logic/starcatalog/cell'
import {
  configHash,
  type GenerationConfig,
  generateSystem,
  getTemplate,
  normalizeConfig,
  type SystemRecord,
  type SystemTemplate,
  TemplateError
} from '@/logic/worldgen'

export interface CandidateSystem {
  candidateId: string
  galaxy: bigint
  system: bigint
  record: SystemRecord
  /** 每个候选独立保存模板与归一化参数；已注册候选只读。 */
  template: SystemTemplate
  config: GenerationConfig
  kind: 'virtual' | 'registered'
  /** 邀请码候选到锚点的航线距离；标准候选没有该值。 */
  distanceLy?: number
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
  source: 'standard' | 'invite'
  /** 邀请批次的内部关联，不进入协议。 */
  inviteId?: string
  /** 生成该批次时使用的星表密钥，只用于重生成候选。 */
  catalogKey: CellKey
  anchor?: SystemCoordinate
}

export interface CandidateInput {
  accountId: string
  universeId: string
  region: number
  template: SystemTemplate
  config?: Partial<GenerationConfig>
  /** 服务端星表密钥；候选距离必须与分配器使用同一把。 */
  catalogKey: CellKey
  isUsed?: (galaxy: bigint, system: bigint) => boolean
  nonce: number
  now?: number
}

const hashOf = (...parts: Array<string | number | bigint>): string => sha256Hex(parts.join('|'))

export class CandidateError extends Error {
  readonly code: 'CANDIDATE_GENERATION_FAILED' | 'INVITE_INVALID'

  constructor(code: 'CANDIDATE_GENERATION_FAILED' | 'INVITE_INVALID', message: string) {
    super(message)
    this.name = 'CandidateError'
    this.code = code
  }
}

const ordinalFrom = (hex: string): number => {
  const value = BigInt(`0x${hex}`) % (SYSTEM_ORDINAL_MAX - 1n)
  return Number(value + 1n)
}

const candidateIdOf = (seed: string): string => `cand_${seed.slice(0, 24)}`

export interface VirtualCandidateInput extends Omit<CandidateInput, 'nonce' | 'now'> {
  nonce: number
  index: number
  anchor?: SystemCoordinate
  minDistanceLy?: number
  maxDistanceLy?: number
  /** 已占用/已退役编号由服务端给出，生成阶段不写注册表。 */
  isUsed?: (galaxy: bigint, system: bigint) => boolean
}

export const createVirtualCandidate = (input: VirtualCandidateInput): CandidateSystem => {
  if (!input.template.homeworldAllowed) {
    throw new TemplateError('TEMPLATE_NOT_SETTLEABLE', '该模板不允许作为母星')
  }
  const config = normalizeConfig(input.template, input.config)
  const hash = configHash(config)
  const seed = hashOf(
    'candidate-system',
    input.accountId,
    input.universeId,
    input.template.id,
    input.template.version,
    hash,
    input.nonce,
    input.index
  )
  const anchorDistance = (system: bigint): number | undefined => {
    if (!input.anchor) return undefined
    return distanceBetweenSystems(
      input.anchor,
      {
        universeId: input.universeId,
        region: input.region,
        galaxy: FIXED_GALAXY,
        system
      },
      input.catalogKey
    ).distance
  }
  for (let attempt = 0; attempt < 512; attempt += 1) {
    const systemSeed = hashOf(seed, attempt)
    const galaxy = FIXED_GALAXY
    const system = systemFromOrdinal(ordinalFrom(systemSeed.slice(12, 20)))
    if (input.isUsed?.(galaxy, system)) continue
    const distanceLy = anchorDistance(system)
    if (
      distanceLy !== undefined &&
      (distanceLy < (input.minDistanceLy ?? 0) || distanceLy > (input.maxDistanceLy ?? Number.POSITIVE_INFINITY))
    ) {
      continue
    }
    const record = generateSystem(
      { universeId: input.universeId, region: input.region, galaxy, system },
      input.template,
      { ...config, seed: systemSeed.slice(26, 42) }
    )
    if (!record.planets.some(planet => planet.homeworldEligible)) continue
    return {
      candidateId: candidateIdOf(systemSeed),
      galaxy,
      system,
      record,
      template: input.template,
      config,
      kind: 'virtual',
      ...(distanceLy !== undefined ? { distanceLy } : {})
    }
  }
  throw new CandidateError('CANDIDATE_GENERATION_FAILED', '当前参数无法生成可落户候选')
}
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
  const systems = Array.from({ length: count }, (_, index) =>
    createVirtualCandidate({ ...input, nonce: input.nonce, index })
  )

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
    systems,
    source: 'standard',
    catalogKey: input.catalogKey
  }
}

export interface NearbyCandidateInput extends Omit<CandidateInput, 'nonce' | 'now'> {
  nonce: number
  now?: number
  inviteId: string
  anchor: SystemCoordinate
  registered: SystemRecord[]
  isPlanetOccupied: (record: SystemRecord, planetIndex: number) => boolean
  isUsed: (galaxy: bigint, system: bigint) => boolean
}

const NEARBY_BANDS = [
  { min: 30, max: 100 },
  { min: 100, max: 250 },
  { min: 250, max: 500 }
] as const

const HAZARD_RANK: Record<string, number> = { none: 0, low: 1, moderate: 2, high: 3, extreme: 4 }
const resourceDiversity = (candidate: CandidateSystem): number =>
  new Set(candidate.record.planets.map(planet => planet.resourceBias)).size
const biomeDiversity = (candidate: CandidateSystem): number =>
  new Set(candidate.record.planets.map(planet => planet.biome)).size
const highestHazard = (candidate: CandidateSystem): number =>
  Math.max(0, ...candidate.record.planets.map(planet => HAZARD_RANK[planet.hazard] ?? 4))

/** 邀请码候选：同星系、按距离逐级扩展；已注册优先，无主优先，不足虚拟补位。 */
export const createNearbyCandidateBatch = (input: NearbyCandidateInput): CandidateBatch => {
  if (input.anchor.universeId !== input.universeId || input.anchor.region !== input.region) {
    throw new CandidateError('INVITE_INVALID', '邀请锚点与当前作用域不一致')
  }
  const now = input.now ?? Date.now()
  const config = normalizeConfig(input.template, input.config)
  const registered = input.registered
    .filter(
      record =>
        record.status === 'active' &&
        record.universeId === input.universeId &&
        record.region === input.region &&
        record.galaxy === input.anchor.galaxy &&
        record.planets.some(planet => planet.homeworldEligible && !input.isPlanetOccupied(record, planet.index))
    )
    .map((record): CandidateSystem | undefined => {
      const template = getTemplate(record.templateId)
      if (!template) return undefined
      const distanceLy = distanceBetweenSystems(input.anchor, record, input.catalogKey).distance
      const planets = record.planets.filter(
        planet => planet.homeworldEligible && !input.isPlanetOccupied(record, planet.index)
      )
      return {
        candidateId: candidateIdOf(hashOf('invite-registered', input.inviteId, record.galaxy, record.system)),
        galaxy: record.galaxy,
        system: record.system,
        record: { ...record, planets },
        template,
        config: normalizeConfig(template, { seed: record.seed }),
        kind: 'registered' as const,
        distanceLy
      }
    })
    .filter((candidate): candidate is CandidateSystem => Boolean(candidate))
    .sort((left, right) => {
      if ((left.record.settlerCount === 0) !== (right.record.settlerCount === 0)) {
        return left.record.settlerCount === 0 ? -1 : 1
      }
      const band = (distance: number): number =>
        NEARBY_BANDS.findIndex(item => distance >= item.min && distance <= item.max)
      const bandDelta = band(left.distanceLy ?? 0) - band(right.distanceLy ?? 0)
      if (bandDelta) return bandDelta
      const habitability = (candidate: CandidateSystem): number =>
        Math.max(0, ...candidate.record.planets.map(planet => planet.habitability))
      const habitabilityDelta = habitability(right) - habitability(left)
      if (habitabilityDelta !== 0) return habitabilityDelta
      const resourceDelta = resourceDiversity(right) - resourceDiversity(left)
      if (resourceDelta !== 0) return resourceDelta
      const hazardDelta = highestHazard(left) - highestHazard(right)
      if (hazardDelta !== 0) return hazardDelta
      const distanceDelta = (left.distanceLy ?? 0) - (right.distanceLy ?? 0)
      if (distanceDelta !== 0) return distanceDelta
      return biomeDiversity(right) - biomeDiversity(left) || left.candidateId.localeCompare(right.candidateId)
    })
  const count = 3 + (Number.parseInt(hashOf('invite-count', input.inviteId, input.nonce).slice(0, 2), 16) % 3)
  const systems: CandidateSystem[] = []
  // 已注册记录按“无主 → 距离档 → 宜居度 → 资源多样性 → 低危险度 → 距离 → 类型多样性”排序。
  for (const candidate of registered) {
    if (systems.length >= count) break
    const distance = candidate.distanceLy ?? 0
    if (distance === 0 || (distance >= NEARBY_BANDS[0].min && distance <= NEARBY_BANDS[NEARBY_BANDS.length - 1]!.max)) {
      systems.push(candidate)
    }
  }
  // 距离 0 的锚点保留同系入住；30–500 ly 之外的对象不进入附近候选。
  let bandIndex = 0
  let attempts = 0
  while (systems.length < count && attempts < count * 3) {
    const band = NEARBY_BANDS[Math.min(bandIndex, NEARBY_BANDS.length - 1)]!
    try {
      const candidate = createVirtualCandidate({
        accountId: input.accountId,
        universeId: input.universeId,
        region: input.region,
        template: input.template,
        config,
        catalogKey: input.catalogKey,
        nonce: input.nonce,
        index: attempts,
        anchor: input.anchor,
        minDistanceLy: band.min,
        maxDistanceLy: band.max,
        isUsed: (galaxy, system) =>
          input.isUsed(galaxy, system) || systems.some(item => item.galaxy === galaxy && item.system === system)
      })
      systems.push(candidate)
    } catch {
      bandIndex += 1
    }
    attempts += 1
    if (attempts % count === 0) bandIndex += 1
  }
  if (systems.length === 0) throw new CandidateError('CANDIDATE_GENERATION_FAILED', '邀请附近没有可落户候选')
  return {
    batchId: `batch_${hashOf('invite-batch', input.inviteId, input.nonce).slice(0, 20)}`,
    accountId: input.accountId,
    universeId: input.universeId,
    region: input.region,
    templateId: input.template.id,
    templateVersion: input.template.version,
    configHash: configHash(config),
    config,
    nonce: input.nonce,
    createdAt: now,
    expiresAt: now + 15 * 60 * 1000,
    refreshAvailableAt: now + 5000,
    systems,
    source: 'invite',
    inviteId: input.inviteId,
    catalogKey: input.catalogKey,
    anchor: input.anchor
  }
}

export const candidateView = (
  candidate: CandidateSystem
): {
  candidateId: string
  galaxy: string
  system: string
  templateId: string
  templateVersion: number
  kind: 'virtual' | 'registered'
  configHash: string
  distanceLy?: number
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
  kind: candidate.kind,
  configHash: candidate.kind === 'registered' ? candidate.record.configHash : configHash(candidate.config),
  ...(candidate.distanceLy !== undefined ? { distanceLy: candidate.distanceLy } : {}),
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
