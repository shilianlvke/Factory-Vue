/** 星图只读客户端：把协议响应收敛为可缓存的成功结果，失败抛出统一错误。 */
import type {
  StarmapGalaxyResultMessage,
  StarmapRegionResultMessage,
  StarmapRegionSummaryView,
  StarmapSystemDetailView,
  StarmapSystemResultMessage,
  StarmapSystemSummaryView
} from '@/core/protocol'

export interface StarMapTransport {
  requestStarmapRegion(universeId: string, region: number): Promise<StarmapRegionResultMessage | null>
  requestStarmapGalaxy(
    universeId: string,
    region: number,
    galaxy: string
  ): Promise<StarmapGalaxyResultMessage | null>
  requestStarmapSystem(
    universeId: string,
    region: number,
    galaxy: string,
    system: string
  ): Promise<StarmapSystemResultMessage | null>
}

export interface StarMapProvider {
  region(universeId: string, region: number): Promise<StarmapRegionSummaryView[]>
  galaxy(universeId: string, region: number, galaxy: string): Promise<StarmapSystemSummaryView[]>
  system(universeId: string, region: number, galaxy: string, system: string): Promise<StarmapSystemDetailView>
}

export class StarMapRequestError extends Error {
  readonly code: string
  readonly retryAfterMs?: number

  constructor(code: string, retryAfterMs?: number) {
    super(code)
    this.name = 'StarMapRequestError'
    this.code = code
    this.retryAfterMs = retryAfterMs
  }
}

const requireResult = <T extends { ok: boolean; error?: string; retryAfterMs?: number }>(
  result: T | null,
  fallback: string
): T => {
  if (!result) throw new StarMapRequestError(fallback)
  if (!result.ok) throw new StarMapRequestError(result.error || fallback, result.retryAfterMs)
  return result
}

/** 在线星图适配器；不缓存、不重试，缓存与并发合并交给 starMapStore。 */
export const createStarMapClient = (transport: StarMapTransport): StarMapProvider => ({
  async region(universeId, region) {
    const result = requireResult(
      await transport.requestStarmapRegion(universeId, region),
      'STARMAP_UNAVAILABLE'
    )
    return result.galaxies ?? []
  },

  async galaxy(universeId, region, galaxy) {
    const result = requireResult(
      await transport.requestStarmapGalaxy(universeId, region, galaxy),
      'STARMAP_UNAVAILABLE'
    )
    return result.systems ?? []
  },

  async system(universeId, region, galaxy, system) {
    const result = requireResult(
      await transport.requestStarmapSystem(universeId, region, galaxy, system),
      'STARMAP_UNAVAILABLE'
    )
    if (!result.detail) throw new StarMapRequestError('STARMAP_UNAVAILABLE')
    return result.detail
  }
})