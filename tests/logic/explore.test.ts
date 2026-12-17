import { describe, expect, it } from 'vitest'
import { FIXED_GALAXY, type SiteCoordinate, systemFromOrdinal } from '@/core/coordinates'
import {
  exploreCandidateId,
  parseExploreCandidateId,
  sampleExploreCandidates,
  verifyExploreCandidateId
} from '@/logic/explore'
import { systemOrdinal, systemPosition } from '@/logic/starcatalog/cell'
import { getTemplate } from '@/logic/worldgen'
import type { Player } from '@/types/game'
import { ExploreService } from '../../server/explore/service'
import { createCoordinateKeyRing } from '../../server/registry/keys'
import { CoordinateRegistry } from '../../server/registry/registry'

const keyRing = createCoordinateKeyRing({ test: 'explore-secret' }, 'test', 1)
const catalogKey = keyRing.get().catalogKey

const anchor: SiteCoordinate = {
  universeId: 'origin',
  region: 0x240e,
  galaxy: FIXED_GALAXY,
  system: systemFromOrdinal(0xd34f56),
  planet: 1,
  satellite: 0
}

describe('explore sampling', () => {
  it('候选都在 2–4 光年球壳内且签名可复算', () => {
    const candidates = sampleExploreCandidates({
      universeId: anchor.universeId,
      region: anchor.region,
      anchor,
      catalogKey,
      visited: new Set(),
      nonce: 7,
      maxDistanceLy: 4,
      allowedStarClasses: ['yellow'],
      now: 1_700_000_000_000
    })
    expect(candidates.length).toBeGreaterThanOrEqual(3)
    expect(candidates.length).toBeLessThanOrEqual(5)
    const anchorPosition = systemPosition(anchor.system, catalogKey, anchor.universeId, anchor.region)
    for (const candidate of candidates) {
      expect(candidate.distanceLy).toBeGreaterThanOrEqual(2)
      expect(candidate.distanceLy).toBeLessThanOrEqual(4)
      expect(candidate.starClass).toBe('yellow')
      expect(
        Math.hypot(
          candidate.position.x - anchorPosition.x,
          candidate.position.y - anchorPosition.y,
          candidate.position.z - anchorPosition.z
        )
      ).toBeCloseTo(candidate.distanceLy, 9)
      const parsed = parseExploreCandidateId(candidate.candidateId)
      expect(parsed?.ordinal).toBe(systemOrdinal(candidate.system))
      expect(
        verifyExploreCandidateId(candidate.candidateId, catalogKey, {
          universeId: anchor.universeId,
          region: anchor.region,
          anchorOrdinal: systemOrdinal(anchor.system)
        })
      ).not.toBeNull()
    }
    expect(new Set(candidates.map(candidate => candidate.system)).size).toBe(candidates.length)
  })

  it('已到访恒星系被过滤', () => {
    const first = sampleExploreCandidates({
      universeId: anchor.universeId,
      region: anchor.region,
      anchor,
      catalogKey,
      visited: new Set(),
      nonce: 3,
      maxDistanceLy: 4,
      allowedStarClasses: ['yellow']
    })
    const visited = new Set(first.map(candidate => candidate.catalogKey))
    const next = sampleExploreCandidates({
      universeId: anchor.universeId,
      region: anchor.region,
      anchor,
      catalogKey,
      visited,
      nonce: 3,
      maxDistanceLy: 4,
      allowedStarClasses: ['yellow']
    })
    for (const candidate of next) expect(visited.has(candidate.catalogKey)).toBe(false)
  })

  it('5 秒冷却、claim 注册恒星系并写 visited', () => {
    const registry = new CoordinateRegistry(keyRing)
    registry.registerGalaxy({ universeId: anchor.universeId, region: anchor.region })
    const player = { id: 'account-a', name: 'A', discoveredSystems: {} } as unknown as Player
    const service = new ExploreService()
    const now = 1_700_000_000_000
    const first = service.candidates({
      playerId: player.id,
      anchor,
      catalogKey,
      visited: new Set(),
      nonce: 1,
      now
    })
    expect(first.ok).toBe(true)
    if (!first.ok) return
    const early = service.candidates({
      playerId: player.id,
      anchor,
      catalogKey,
      visited: new Set(),
      nonce: 2,
      now: now + 1000
    })
    expect(early).toMatchObject({ ok: false, error: 'EXPLORE_REFRESH_COOLDOWN' })

    const target = first.candidates[0]!
    const claimed = service.claim({
      player,
      anchor,
      catalogKey,
      candidateId: target.candidateId,
      registry,
      now: now + 1000
    })
    expect(claimed.ok).toBe(true)
    if (!claimed.ok) return
    const entry = registry.findSystem(anchor.universeId, anchor.region, FIXED_GALAXY, target.system)
    expect(entry?.record.templateId).toBe(getTemplate('temperate')!.id)
    expect(entry?.record.starClass).toBe(target.starClass)
    expect(Object.keys(player.discoveredSystems ?? {})).toHaveLength(1)
  })

  it('篡改候选编号被拒绝', () => {
    const registry = new CoordinateRegistry(keyRing)
    registry.registerGalaxy({ universeId: anchor.universeId, region: anchor.region })
    const service = new ExploreService()
    const player = { id: 'account-b', name: 'B', discoveredSystems: {} } as unknown as Player
    const result = service.claim({
      player,
      anchor,
      catalogKey,
      candidateId: exploreCandidateId(catalogKey, {
        universeId: anchor.universeId,
        region: anchor.region,
        anchorOrdinal: systemOrdinal(anchor.system),
        ordinal: 123,
        nonce: 1,
        expiresAt: Date.now() + 60_000
      }),
      registry
    })
    expect(result.ok).toBe(false)
  })
})
