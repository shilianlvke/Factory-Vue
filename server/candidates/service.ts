/**
 * 开局候选批次：内存保留当前批，刷新即替换，旧 candidateId 立即失效。
 */
import {
  createCandidateBatch,
  type CandidateBatch,
  type CandidateInput
} from '@/logic/starmap'
import { configHash, normalizeConfig } from '@/logic/worldgen'

export type CandidateRequestError =
  | 'CANDIDATE_REFRESH_COOLDOWN'
  | 'CANDIDATE_EXPIRED'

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
    const sameTemplate = current?.templateId === input.template.id && current?.configHash === hash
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

  clear(accountId: string): void {
    this.batches.delete(accountId)
  }
}

export const CANDIDATE_BATCH_TTL_MS = BATCH_TTL_MS
export const CANDIDATE_REFRESH_COOLDOWN_MS = REFRESH_COOLDOWN_MS