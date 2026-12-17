/**
 * 探索服务：球壳候选与到访认领。
 *
 * 候选不写注册表；认领时才按签名候选注册恒星系并写入玩家的 `discoveredSystems`。
 * 探索不创建玩家、不占行星，也不改变任何归属。
 */

import { type WarpDriveTier, warpDriveOf } from '@/config/warpConfig'
import type { SiteCoordinate } from '@/core/coordinates'
import { discoveredSystemKey } from '@/core/coordinates'
import {
  EXPLORE_REFRESH_MS,
  EXPLORE_TTL_MS,
  type ExploreCandidate,
  exploreSystemCoordinate,
  sampleExploreCandidates,
  verifyExploreCandidateId
} from '@/logic/explore/sampling'
import { systemOrdinal } from '@/logic/starcatalog/cell'
import { getTemplate } from '@/logic/worldgen'
import type { Player } from '@/types/game'
import type { CoordinateRegistry } from '../registry/registry'

export interface ExploreCandidatesInput {
  playerId: string
  anchor: SiteCoordinate
  catalogKey: Buffer
  visited: ReadonlySet<string>
  nonce: number
  warpTier?: WarpDriveTier
  now?: number
}

export interface ExploreCandidatesResult {
  ok: true
  candidates: ExploreCandidate[]
  expiresAt: number
  refreshAvailableAt: number
}

export interface ExploreError {
  ok: false
  error: string
  retryAfterMs?: number
}

export interface ExploreClaimInput {
  player: Player
  anchor: SiteCoordinate
  catalogKey: Buffer
  candidateId: string
  registry: CoordinateRegistry
  warpTier?: WarpDriveTier
  now?: number
}

export class ExploreService {
  private readonly refreshAt = new Map<string, number>()

  candidates(input: ExploreCandidatesInput): ExploreCandidatesResult | ExploreError {
    const now = input.now ?? Date.now()
    const readyAt = this.refreshAt.get(input.playerId) ?? 0
    if (now < readyAt) {
      return { ok: false, error: 'EXPLORE_REFRESH_COOLDOWN', retryAfterMs: readyAt - now }
    }
    const drive = warpDriveOf(input.warpTier ?? 1)
    const candidates = sampleExploreCandidates({
      universeId: input.anchor.universeId,
      region: input.anchor.region,
      anchor: input.anchor,
      catalogKey: input.catalogKey,
      visited: input.visited,
      nonce: input.nonce,
      now,
      maxDistanceLy: Math.min(10, drive.rangeLy),
      allowedStarClasses: drive.allowedStarClasses
    })
    if (candidates.length === 0) return { ok: false, error: 'EXPLORE_NO_CANDIDATE' }
    const expiresAt = now + EXPLORE_TTL_MS
    const refreshAvailableAt = now + EXPLORE_REFRESH_MS
    this.refreshAt.set(input.playerId, refreshAvailableAt)
    return { ok: true, candidates, expiresAt, refreshAvailableAt }
  }

  claim(input: ExploreClaimInput): { ok: true; coordinate: SiteCoordinate; starClass: string } | ExploreError {
    const now = input.now ?? Date.now()
    const drive = warpDriveOf(input.warpTier ?? 1)
    const anchorOrdinal = systemOrdinal(input.anchor.system)
    // 候选签名绑定锚点；解析出的编号必须还在当前射程和允许星色内。
    const parsed = verifyExploreCandidateId(input.candidateId, input.catalogKey, {
      universeId: input.anchor.universeId,
      region: input.anchor.region,
      anchorOrdinal
    })
    if (!parsed || parsed.expiresAt <= now) return { ok: false, error: 'EXPLORE_CANDIDATE_INVALID' }

    const candidates = sampleExploreCandidates({
      universeId: input.anchor.universeId,
      region: input.anchor.region,
      anchor: input.anchor,
      catalogKey: input.catalogKey,
      visited: new Set(),
      nonce: parsed.nonce,
      now: parsed.expiresAt - EXPLORE_TTL_MS,
      maxDistanceLy: Math.min(10, drive.rangeLy),
      allowedStarClasses: drive.allowedStarClasses
    })
    const candidate = candidates.find(item => item.candidateId === input.candidateId)
    if (!candidate) return { ok: false, error: 'EXPLORE_CANDIDATE_INVALID' }

    const template = getTemplate('temperate')
    if (!template) return { ok: false, error: 'TEMPLATE_NOT_FOUND' }
    const coordinate = exploreSystemCoordinate(input.anchor.universeId, input.anchor.region, candidate.system)
    try {
      input.registry.registerGalaxy({ universeId: input.anchor.universeId, region: input.anchor.region })
      const existing = input.registry.findSystem(
        input.anchor.universeId,
        input.anchor.region,
        coordinate.galaxy,
        coordinate.system
      )
      if (!existing) {
        input.registry.registerSystem({
          universeId: input.anchor.universeId,
          region: input.anchor.region,
          galaxy: coordinate.galaxy,
          system: coordinate.system,
          template,
          config: { starClass: candidate.starClass }
        })
      }
    } catch {
      return { ok: false, error: 'EXPLORE_UNAVAILABLE' }
    }

    const key = discoveredSystemKey(coordinate)
    input.player.discoveredSystems ??= {}
    input.player.discoveredSystems[key] = {
      at: now,
      scans: Math.max(1, input.player.discoveredSystems[key]?.scans ?? 0)
    }
    return { ok: true, coordinate, starClass: candidate.starClass }
  }
}
