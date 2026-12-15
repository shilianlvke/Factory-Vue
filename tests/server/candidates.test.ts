import { describe, expect, it } from 'vitest'
import { CandidateService } from '../../server/candidates/service'
import { getTemplate } from '@/logic/worldgen'

const base = {
  accountId: 'account-a',
  universeId: 'origin',
  region: 0x240e,
  template: getTemplate('temperate')!,
  refresh: false,
  now: 1_700_000_000_000
}

describe('候选批次服务', () => {
  it('首次请求生成 3–5 个候选', () => {
    const service = new CandidateService()
    const result = service.request(base)
    expect(result.ok).toBe(true)
    expect(result.batch?.systems.length).toBeGreaterThanOrEqual(3)
    expect(result.batch?.systems.length).toBeLessThanOrEqual(5)
  })

  it('未刷新时返回同一批', () => {
    const service = new CandidateService()
    const first = service.request(base)
    const second = service.request({ ...base, now: base.now + 1000 })
    expect(second.batch?.batchId).toBe(first.batch?.batchId)
  })

  it('5 秒内刷新返回冷却时间', () => {
    const service = new CandidateService()
    const first = service.request(base)
    const blocked = service.request({ ...base, refresh: true, now: base.now + 2000 })
    expect(blocked.ok).toBe(false)
    expect(blocked.error).toBe('CANDIDATE_REFRESH_COOLDOWN')
    expect(blocked.retryAfterMs).toBe(first.batch!.refreshAvailableAt - (base.now + 2000))
  })

  it('冷却结束后刷新会替换旧批次', () => {
    const service = new CandidateService()
    const first = service.request(base)
    const second = service.request({ ...base, refresh: true, now: base.now + 6000 })
    expect(second.ok).toBe(true)
    expect(second.batch?.batchId).not.toBe(first.batch?.batchId)
    expect(second.batch?.nonce).toBe(1)
    expect(service.current(base.accountId, base.now + 6000)?.batchId).toBe(second.batch?.batchId)
  })

  it('切换模板立即换批，不受 5 秒冷却限制', () => {
    const service = new CandidateService()
    const first = service.request(base)
    const switched = service.request({
      ...base,
      template: getTemplate('ocean')!,
      now: base.now + 1000
    })
    expect(switched.ok).toBe(true)
    expect(switched.batch?.batchId).not.toBe(first.batch?.batchId)
    expect(switched.batch?.templateId).toBe('ocean')
  })

  it('刷新后旧 candidateId 立即失效', () => {
    const service = new CandidateService()
    const first = service.request(base)
    const oldId = first.batch!.systems[0]!.candidateId
    service.request({ ...base, refresh: true, now: base.now + 6000 })
    expect(service.find(base.accountId, oldId, base.now + 6000)).toBeUndefined()
  })

  it('批次过期后重新生成', () => {
    const service = new CandidateService()
    const first = service.request(base)
    const later = service.request({ ...base, now: base.now + 16 * 60 * 1000 })
    expect(later.batch?.batchId).not.toBe(first.batch?.batchId)
  })

  it('只重生成指定虚拟候选，其余候选保持不变', () => {
    const service = new CandidateService()
    const first = service.request(base)
    const target = first.batch!.systems[0]!
    const regenerated = service.regenerate(
      base.accountId,
      target.candidateId,
      { ...first.batch!.config, richness: 99, moonDensity: 1 },
      base.now + 1000
    )
    expect(regenerated.ok).toBe(true)
    expect(regenerated.batch?.source).toBe('standard')
    expect(regenerated.batch?.nonce).toBe(first.batch!.nonce + 1)
    expect(regenerated.batch?.batchId).not.toBe(first.batch?.batchId)
    const nextTarget = regenerated.batch?.systems[0]
    expect(nextTarget?.candidateId).not.toBe(target.candidateId)
    expect(nextTarget?.record.generationHash).not.toBe(target.record.generationHash)
    expect(nextTarget?.config.richness).toBe(99)
    for (const previous of first.batch!.systems.slice(1)) {
      expect(regenerated.batch?.systems.find(candidate => candidate.candidateId === previous.candidateId)).toEqual(previous)
    }
  })

  it('邀请批次不会被标准请求复用，已注册候选拒绝重生成', () => {
    const service = new CandidateService()
    const standard = service.request(base)
    const anchor = standard.batch!.systems[0]!.record
    const invited = service.requestNearby({
      ...base,
      inviteId: 'invite-service',
      anchor,
      registered: [anchor],
      isPlanetOccupied: () => false,
      isUsed: () => false,
      refresh: false
    })
    expect(invited.ok).toBe(true)
    expect(invited.batch?.source).toBe('invite')
    const readonly = service.regenerate(
      base.accountId,
      invited.batch!.systems[0]!.candidateId,
      invited.batch!.config,
      base.now + 1000
    )
    expect(readonly).toEqual({ ok: false, error: 'CANDIDATE_REGISTERED_READONLY' })
    const current = service.request({ ...base, now: base.now + 1000 })
    expect(current.batch?.source).toBe('standard')
    expect(current.batch?.batchId).not.toBe(invited.batch?.batchId)
  })
})