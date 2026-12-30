/**
 * 候选落位事务：只写注册表与账号 `spawn`，玩家首档由下一次 join 按 spawn 创建。
 *
 * `requestId` 是幂等键；同一账号在同一宇宙只能有一个 spawn。
 */
import { deserializeSiteCoordinate, serializeSiteCoordinate } from '@/core/coordinates'
import type { PlayerSpawn } from '@/types/game'
import type { GenerationConfig, SystemTemplate } from '@/logic/worldgen'
import { RegistryError, type BodyEntry } from '../registry'
import type { CandidateSystem } from '@/logic/starmap'
import type { Account, ServerState } from '../state'

export class HomeworldClaimError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'HomeworldClaimError'
    this.code = code
  }
}

export interface ClaimHomeworldInput {
  state: ServerState
  account: Account
  universeId: string
  candidate: CandidateSystem
  template?: SystemTemplate
  config?: GenerationConfig
  planetIndex: number
  requestId: number
  /** 稳定幂等键；重试复用，缺省退回 requestId。 */
  claimId?: string
  name?: string
}

const claimIdOf = (input: Pick<ClaimHomeworldInput, 'requestId' | 'claimId'>): string =>
  `claim_${input.claimId || input.requestId}`

/** 在途船也占用落点，避免邀请落户与建站冲突。 */
export function isOutpostOccupied(state: ServerState, key: string, position: number): boolean {
  return Object.values(state.players).some(player => player.factory.outposts.some(op =>
    op.site?.systemKey === key && op.site.position === position))
}

export const claimHomeworld = (input: ClaimHomeworldInput): PlayerSpawn => {
  const { state, account, universeId, candidate, template, config, planetIndex } = input
  const claimId = claimIdOf(input)
  const registry = state.coordinateRegistry
  if (!registry) throw new HomeworldClaimError('COORDINATE_UNAVAILABLE', '坐标注册表未启用')

  const existing = account.profile?.spawns?.[universeId]
  if (existing) {
    const coordinate = deserializeSiteCoordinate(existing.coordinate)
    const same =
      existing.claimId === claimId &&
      coordinate.galaxy === candidate.galaxy &&
      coordinate.system === candidate.system &&
      coordinate.planet === planetIndex
    if (!same) throw new HomeworldClaimError('SPAWN_ALREADY_CLAIMED', '该账号在当前宇宙已有母星')
    return existing
  }

  const planet = candidate.record.planets.find(item => item.index === planetIndex)
  if (!planet) throw new HomeworldClaimError('PLANET_NOT_FOUND', '行星编号不存在')
  if (!planet.homeworldEligible) throw new HomeworldClaimError('PLANET_NOT_SETTLEABLE', '该行星不可作为母星')

  const region = candidate.record.region
  if (!registry.findGalaxy(universeId, region, candidate.galaxy)) {
    try {
      registry.registerGalaxy({
        universeId,
        region,
        galaxy: candidate.galaxy,
        seed: candidate.record.seed
      })
    } catch (error) {
      if (error instanceof RegistryError && error.code === 'COORDINATE_TAKEN') {
        throw new HomeworldClaimError('COORDINATE_TAKEN', '候选星系已被占用，请刷新候选')
      }
      throw error
    }
  }

  let system = registry.findSystem(universeId, region, candidate.galaxy, candidate.system)
  if (!system) {
    if (!template || !config) {
      throw new HomeworldClaimError('COORDINATE_UNAVAILABLE', '目标恒星系不存在，且没有生成模板')
    }
    try {
      system = registry.registerSystem({
        universeId,
        region,
        galaxy: candidate.galaxy,
        system: candidate.system,
        template,
        config: { ...config, seed: candidate.record.seed }
      })
    } catch (error) {
      if (error instanceof RegistryError && error.code === 'COORDINATE_TAKEN') {
        throw new HomeworldClaimError('COORDINATE_TAKEN', '候选恒星系已被占用，请刷新候选')
      }
      throw error
    }
  } else if (system.record.generationHash !== candidate.record.generationHash) {
    throw new HomeworldClaimError('COORDINATE_TAKEN', '候选恒星系已被其他记录占用，请刷新候选')
  }

  if (isOutpostOccupied(state, [region, candidate.galaxy, candidate.system].join('/'), planetIndex))
    throw new HomeworldClaimError('COORDINATE_TAKEN', '该行星已有前哨或殖民船正在前往')
  const planetId = `planet_${account.id}_1`
  const baseId = `base_${planetId}`
  let body: BodyEntry
  try {
    body = registry.claimPlanet({
      universeId,
      requestId: claimId,
      accountId: account.id,
      galaxy: candidate.galaxy,
      system: candidate.system,
      planet: planetIndex,
      baseId,
      name: input.name?.trim() || undefined
    }).body
  } catch (error) {
    if (error instanceof RegistryError) throw new HomeworldClaimError(error.code, error.message)
    throw error
  }

  const spawn: PlayerSpawn = {
    universeId,
    coordinate: serializeSiteCoordinate(body.coordinate),
    templateId: system.record.templateId,
    templateVersion: system.record.templateVersion,
    claimId,
    claimedAt: Date.now(),
    ...(input.name?.trim() ? { name: Array.from(input.name.trim()).slice(0, 48).join('') } : {}),
    biome: planet.biome,
    size: planet.size,
    hazard: planet.hazard,
    satelliteCount: planet.satelliteCount
  }
  account.profile = {
    ...(account.profile ?? { bio: '', avatarUrl: '', displayName: '' }),
    spawns: { ...(account.profile?.spawns ?? {}), [universeId]: spawn }
  }
  return spawn
}