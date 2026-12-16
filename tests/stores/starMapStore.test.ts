import { describe, expect, it, vi } from 'vitest'
import { StarMapCache, STAR_MAP_GALAXY_LIMIT } from '@/stores/starMapStore'
import { createStarMapClient, StarMapRequestError, type StarMapProvider } from '@/net/starMapClient'
import type { StarmapSystemDetailView } from '@/core/protocol'

const system = (galaxy: string, id: string): StarmapSystemDetailView => ({
  galaxy,
  system: id,
  starClass: 'yellow',
  starCount: 1,
  planetCount: 1,
  satelliteCount: 0,
  scanned: false
})

const provider = (overrides: Partial<StarMapProvider> = {}): StarMapProvider => ({
  region: vi.fn(async () => [{ galaxy: '1', systemCount: 1, planetCount: 1 }]),
  galaxy: vi.fn(async (_universe, _region, galaxy) => [system(galaxy, '1')]),
  system: vi.fn(async (_universe, _region, galaxy, id) => system(galaxy, id)),
  ...overrides
})

describe('star map cache', () => {
  it('缓存发行区结果，并合并同一请求的并发调用', async () => {
    let release!: () => void
    const gate = new Promise<void>(resolve => {
      release = resolve
    })
    const region = vi.fn(async () => {
      await gate
      return [{ galaxy: '7', systemCount: 2, planetCount: 3 }]
    })
    const cache = new StarMapCache(provider({ region }))

    const first = cache.loadRegion('u1', 11776)
    const second = cache.loadRegion('u1', 11776)
    release()
    const [a, b] = await Promise.all([first, second])

    expect(a).toEqual(b)
    expect(region).toHaveBeenCalledTimes(1)
    expect(await cache.loadRegion('u1', 11776)).toBe(a)
    expect(region).toHaveBeenCalledTimes(1)
  })

  it('失败不写缓存，重试可以成功', async () => {
    const region = vi
      .fn<StarMapProvider['region']>()
      .mockRejectedValueOnce(new StarMapRequestError('RATE_LIMITED', 5000))
      .mockResolvedValueOnce([{ galaxy: '1', systemCount: 1, planetCount: 1 }])
    const cache = new StarMapCache(provider({ region }))

    await expect(cache.loadRegion('u1', 1)).rejects.toThrowError('RATE_LIMITED')
    expect(cache.getRegion('u1', 1)).toBeUndefined()
    expect(await cache.loadRegion('u1', 1)).toHaveLength(1)
    expect(region).toHaveBeenCalledTimes(2)
  })

  it('按宇宙隔离缓存，星系按 LRU 上限淘汰', async () => {
    const cache = new StarMapCache(provider())
    for (let index = 0; index <= STAR_MAP_GALAXY_LIMIT; index += 1) {
      await cache.loadGalaxy('u1', 1, String(index))
    }
    expect(cache.stats('u1').galaxies).toBe(STAR_MAP_GALAXY_LIMIT)
    expect(cache.getGalaxy('u1', 1, '0')).toBeUndefined()
    expect(cache.getGalaxy('u1', 1, String(STAR_MAP_GALAXY_LIMIT))).toBeDefined()

    await cache.loadGalaxy('u2', 1, '0')
    expect(cache.getGalaxy('u2', 1, '0')).toBeDefined()
    expect(cache.getGalaxy('u1', 1, '0')).toBeUndefined()

    cache.clearUniverse('u2')
    expect(cache.stats('u2')).toEqual({ regions: 0, galaxies: 0, systems: 0 })
  })

  it('恒星系缓存复用同一结果，清空后重新请求', async () => {
    const systemLoader = vi.fn(provider().system)
    const cache = new StarMapCache(provider({ system: systemLoader }))
    const first = await cache.loadSystem('u1', 2, '9', '4')
    expect(await cache.loadSystem('u1', 2, '9', '4')).toBe(first)
    expect(systemLoader).toHaveBeenCalledTimes(1)
    cache.clear()
    await cache.loadSystem('u1', 2, '9', '4')
    expect(systemLoader).toHaveBeenCalledTimes(2)
  })
})

describe('star map client', () => {
  it('把成功响应收敛为数据，把失败响应收敛为错误码', async () => {
    const client = createStarMapClient({
      requestStarmapRegion: async () => ({ t: 'starmap.region', requestId: 1, ok: true, galaxies: [] }),
      requestStarmapGalaxy: async () => ({
        t: 'starmap.galaxy',
        requestId: 2,
        ok: false,
        error: 'RATE_LIMITED',
        retryAfterMs: 3000
      }),
      requestStarmapSystem: async () => ({ t: 'starmap.system', requestId: 3, ok: true })
    })
    expect(await client.region('u1', 1)).toEqual([])
    await expect(client.galaxy('u1', 1, '2')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      retryAfterMs: 3000
    })
    await expect(client.system('u1', 1, '2', '3')).rejects.toThrowError('STARMAP_UNAVAILABLE')
  })
})