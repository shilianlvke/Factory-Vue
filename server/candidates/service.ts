/**
 * 开局候选批次：内存保留当前批，刷新即替换，旧 candidateId 立即失效。
 */
import {
  type CandidateBatch,
  type CandidateInput,
  createCandidateBatch,
  createNearbyCandidateBatch,
  createVirtualCandidate,
  type NearbyCandidateInput
} from '@/logic/starmap'
import { configHash, normalizeConfig } from '@/logic/worldgen'

export type CandidateRequestError =
  | 'CANDIDATE_REFRESH_COOLDOWN'
  | 'CANDIDATE_EXPIRED'
  | 'CANDIDATE_NOT_FOUND'
  | 'CANDIDATE_REGISTERED_READONLY'

export interface CandidateRequestResult {
  ok: boolean
  batch?: CandidateBatch
  error?: CandidateRequestError
  retryAfterMs?: number
}

const REFRESH_COOLDOWN_MS = 5000
const BATCH_TTL_MS = 15 * 60 * 1000

export class CandidateService {
  private readonly batches = new Map<string, CandidateBatch>()

  request(input: Omit<CandidateInput, 'nonce'> & { refresh: boolean; now?: number }): CandidateRequestResult {
    const now = input.now ?? Date.now()
    const hash = configHash(normalizeConfig(input.template, input.config))
    const current = this.batches.get(input.accountId)
    const sameTemplate =
      current?.source === 'standard' && current.templateId === input.template.id && current.configHash === hash
    if (current && current.expiresAt > now && sameTemplate && !input.refresh) {
      return { ok: true, batch: current }
    }
    if (current && current.expiresAt > now && sameTemplate && input.refresh && now < current.refreshAvailableAt) {
      return {
        ok: false,
        error: 'CANDIDATE_REFRESH_COOLDOWN',
        retryAfterMs: current.refreshAvailableAt - now
      }
    }
    const nonce = current ? current.nonce + 1 : 0
    const batch = createCandidateBatch({
      ...input,
      nonce,
      now
    })
    this.batches.set(input.accountId, batch)
    return { ok: true, batch }
  }

  current(accountId: string, now = Date.now()): CandidateBatch | undefined {
    const batch = this.batches.get(accountId)
    if (!batch || batch.expiresAt <= now) {
      this.batches.delete(accountId)
      return undefined
    }
    return batch
  }

  /** 只认当前批次；刷新后的旧 candidateId 立即失效。 */
  find(accountId: string, candidateId: string, now = Date.now()): CandidateBatch['systems'][number] | undefined {
    return this.current(accountId, now)?.systems.find(system => system.candidateId === candidateId)
  }

  /** 邀请码附近批次：刷新只重查/重排已注册记录并重生成虚拟补位。 */
  requestNearby(
    input: Omit<NearbyCandidateInput, 'nonce' | 'now'> & { refresh: boolean; now?: number }
  ): CandidateRequestResult {
    const now = input.now ?? Date.now()
    const current = this.batches.get(input.accountId)
    const sameInvite = current?.source === 'invite' && current.inviteId === input.inviteId
    if (current && current.expiresAt > now && sameInvite && !input.refresh) return { ok: true, batch: current }
    if (current && current.expiresAt > now && sameInvite && input.refresh && now < current.refreshAvailableAt) {
      return {
        ok: false,
        error: 'CANDIDATE_REFRESH_COOLDOWN',
        retryAfterMs: current.refreshAvailableAt - now
      }
    }
    const batch = createNearbyCandidateBatch({
      ...input,
      nonce: sameInvite ? current.nonce + 1 : 0,
      now
    })
    this.batches.set(input.accountId, batch)
    return { ok: true, batch }
  }

  /** 只重生成当前虚拟候选，其余候选对象与 ID 保持不变。 */
  regenerate(
    accountId: string,
    candidateId: string,
    config: CandidateBatch['config'],
    now = Date.now(),
    isUsed?: (galaxy: bigint, system: bigint) => boolean
  ): CandidateRequestResult {
    const batch = this.current(accountId, now)
    if (!batch) return { ok: false, error: 'CANDIDATE_EXPIRED' }
    const index = batch.systems.findIndex(candidate => candidate.candidateId === candidateId)
    const previous = batch.systems[index]
    if (!previous) return { ok: false, error: 'CANDIDATE_NOT_FOUND' }
    if (previous.kind !== 'virtual') return { ok: false, error: 'CANDIDATE_REGISTERED_READONLY' }
    const replacement = createVirtualCandidate({
      accountId,
      universeId: batch.universeId,
      region: batch.region,
      template: previous.template,
      config: { ...previous.config, ...config },
      catalogKey: batch.catalogKey,
      nonce: batch.nonce + 1,
      index,
      anchor: batch.anchor,
      minDistanceLy: previous.distanceLy === undefined ? undefined : 30,
      maxDistanceLy: previous.distanceLy === undefined ? undefined : 500,
      isUsed: (galaxy, system) => {
        if (
          batch.systems.some(
            candidate =>
              candidate.candidateId !== candidateId && candidate.galaxy === galaxy && candidate.system === system
          )
        )
          return true
        return isUsed?.(galaxy, system) ?? false
      }
    })
    const next: CandidateBatch = {
      ...batch,
      batchId: `${batch.batchId}_r${batch.nonce + 1}`,
      nonce: batch.nonce + 1,
      systems: batch.systems.map((candidate, candidateIndex) => (candidateIndex === index ? replacement : candidate))
    }
    this.batches.set(accountId, next)
    return { ok: true, batch: next }
  }

  clear(accountId: string): void {
    this.batches.delete(accountId)
  }
}

export const CANDIDATE_BATCH_TTL_MS = BATCH_TTL_MS
export const CANDIDATE_REFRESH_COOLDOWN_MS = REFRESH_COOLDOWN_MS
