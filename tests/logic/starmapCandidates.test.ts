import { describe, expect, it } from 'vitest'
import { createCandidateBatch } from '@/logic/starmap'
import { getTemplate } from '@/logic/worldgen'

const input = {
  accountId: 'account-a',
  universeId: 'origin',
  region: 0x240e,
  template: getTemplate('temperate')!,
  nonce: 0,
  now: 1_700_000_000_000
}

describe('开局候选恒星系', () => {
  it('每批 3–5 个恒星系，且都有可落户行星', () => {
    for (const nonce of [0, 1, 2, 3, 4, 5]) {
      const batch = createCandidateBatch({ ...input, nonce })
      expect(batch.systems.length).toBeGreaterThanOrEqual(3)
      expect(batch.systems.length).toBeLessThanOrEqual(5)
      for (const candidate of batch.systems) {
        expect(candidate.record.planets.some(planet => planet.homeworldEligible)).toBe(true)
        expect(candidate.record.planetCount).toBeGreaterThanOrEqual(5)
        expect(candidate.record.planetCount).toBeLessThanOrEqual(15)
      }
    }
  })

  it('同账号、同模板、同 nonce 可复现', () => {
    const first = createCandidateBatch(input)
    const second = createCandidateBatch(input)
    expect(second.systems.map(system => system.record.generationHash)).toEqual(
      first.systems.map(system => system.record.generationHash)
    )
    expect(second.batchId).toBe(first.batchId)
  })

  it('刷新 nonce 会换一批候选', () => {
    const first = createCandidateBatch(input)
    const second = createCandidateBatch({ ...input, nonce: 1 })
    expect(second.batchId).not.toBe(first.batchId)
    expect(second.systems[0]?.record.generationHash).not.toBe(first.systems[0]?.record.generationHash)
  })

  it('候选编号在批次内唯一', () => {
    const batch = createCandidateBatch(input)
    const ids = batch.systems.map(system => system.candidateId)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('不可母星模板直接拒绝', () => {
    expect(() =>
      createCandidateBatch({ ...input, template: getTemplate('lava')! })
    ).toThrow(/不允许作为母星/)
  })

  it('资源拉满仍可生成候选', () => {
    const batch = createCandidateBatch({
      ...input,
      config: { richness: 99, habitabilityTarget: 1 }
    })
    expect(batch.systems.length).toBeGreaterThanOrEqual(3)
  })
})