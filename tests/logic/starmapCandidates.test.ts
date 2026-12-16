import { describe, expect, it } from 'vitest'
import { createCandidateBatch, createNearbyCandidateBatch } from '@/logic/starmap'
import { getTemplate } from '@/logic/worldgen'
import { createCoordinateKeyRing } from '../../server/registry/keys'
import { CoordinateRegistry } from '../../server/registry/registry'
import { distanceBetweenSystems } from '@/core/coordinates'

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

  it('邀请附近候选保留同系未占行星、注册优先并用虚拟候选补位', () => {
    const registry = new CoordinateRegistry(createCoordinateKeyRing({ test: 'nearby-secret' }, 'test', 1))
    registry.registerGalaxy({
      universeId: input.universeId,
      region: input.region,
      galaxy: 0x19e2n
    })
    const anchor = registry.registerSystem({
      universeId: input.universeId,
      region: input.region,
      galaxy: 0x19e2n,
      system: 0xd34f56n,
      template: input.template
    })
    const occupied = anchor.record.planets.find(planet => planet.homeworldEligible)!
    registry.claimPlanet({
      universeId: input.universeId,
      requestId: 'nearby-anchor',
      accountId: 'anchor-owner',
      galaxy: anchor.record.galaxy,
      system: anchor.record.system,
      planet: occupied.index,
      baseId: 'base-anchor'
    })
    const nearby = [anchor]
    for (let system = 1n; nearby.length < 2 && system < 1000n; system += 1n) {
      const record = registry.registerSystem({
        universeId: input.universeId,
        region: input.region,
        galaxy: anchor.record.galaxy,
        system,
        template: input.template
      })
      const distance = distanceBetweenSystems(anchor.record, record.record).distance
      if (distance >= 30 && distance <= 500) nearby.push(record)
      else registry.retireSystem(input.universeId, input.region, record.record.galaxy, record.record.system, 'test')
    }
    expect(nearby).toHaveLength(2)
    const batch = createNearbyCandidateBatch({
      ...input,
      inviteId: 'invite-nearby',
      anchor: anchor.record,
      registered: registry.listSystems().filter(entry => entry.status === 'active').map(entry => entry.record),
      isPlanetOccupied: (record, planetIndex) => registry.isPlanetOccupied(input.universeId, input.region, record.galaxy, record.system, planetIndex),
      isUsed: (galaxy, system) => registry.isSystemUsed(input.universeId, input.region, galaxy, system)
    })
    expect(batch.source).toBe('invite')
    expect(batch.systems.length).toBeGreaterThanOrEqual(3)
    expect(batch.systems.length).toBeLessThanOrEqual(5)
    const anchorCandidate = batch.systems.find(candidate => candidate.galaxy === anchor.record.galaxy && candidate.system === anchor.record.system)
    expect(anchorCandidate?.kind).toBe('registered')
    expect(anchorCandidate?.distanceLy).toBe(0)
    expect(anchorCandidate?.record.planets.map(planet => planet.index)).not.toContain(occupied.index)
    expect(batch.systems.slice(0, 2).every(candidate => candidate.kind === 'registered')).toBe(true)
    expect(batch.systems.some(candidate => candidate.kind === 'virtual')).toBe(true)
    for (const candidate of batch.systems) {
      expect(candidate.galaxy).toBe(anchor.record.galaxy)
      expect(candidate.distanceLy === 0 || (candidate.distanceLy! >= 30 && candidate.distanceLy! <= 500)).toBe(true)
      expect(candidate.kind === 'registered'
        ? candidate.record.planets.every(planet => planet.homeworldEligible)
        : candidate.record.planets.some(planet => planet.homeworldEligible)).toBe(true)
      expect(registry.isSystemUsed(input.universeId, input.region, candidate.galaxy, candidate.system)).toBe(candidate.kind === 'registered')
    }
  })
})