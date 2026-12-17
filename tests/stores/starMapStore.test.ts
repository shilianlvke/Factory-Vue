import { describe, expect, it, vi } from 'vitest'
import type { StarmapLocalView, StarmapSystemDetailView } from '@/core/protocol'
import { createStarMapClient, type StarMapProvider, StarMapRequestError } from '@/net/starMapClient'
import { STAR_MAP_LOCAL_LIMIT, STAR_MAP_LOCAL_TTL_MS, StarMapCache } from '@/stores/starMapStore'

const system = (galaxy: string, id: string): StarmapSystemDetailView => ({
  galaxy,
  system: id,
  starClass: 'yellow',
  starCount: 1,
  planetCount: 1,
  satelliteCount: 0,
  scanned: false
})

const local = (region: number): StarmapLocalView => ({
  region,
  anchor: { system: '1', position: { x: 0, y: 0, z: 0 } },
  maxHops: 5,
  extentLy: 1,
  warpRangeLy: 4,
  systems: [
    {
      system: '1',
      position: { x: 0, y: 0, z: 0 },
      distanceLy: 0,
      depth: 0,
      starClass: 'yellow',
      starCount: 1,
      planetCount: 1,
      satelliteCount: 0,
      scanned: true,
      visited: true,
      registered: true
    }
  ],
  links: [],
  frontier: []
})

const provider = (overrides: Partial<StarMapProvider> = {}): StarMapProvider => ({
  local: vi.fn(async (_universe, region) => local(region)),
  system: vi.fn(async (_universe, _region, galaxy, id) => system(galaxy, id)),
  ...overrides
})

describe('star map cache', () => {
  it('缓存局部星图结果，并合并同一请求的并发调用', async () => {
    let release!: () => void
    const gate = new Promise<void>(resolve => {
      release = resolve
    })
    const loadLocal = vi.fn(async (_universe: string, region: number) => {
      await gate
      return local(region)
    })
    const cache = new StarMapCache(provider({ local: loadLocal }))

    const first = cache.loadLocal('u1', 11776)
    const second = cache.loadLocal('u1', 11776)
    release()
    const [a, b] = await Promise.all([first, second])

    expect(a).toEqual(b)
    expect(loadLocal).toHaveBeenCalledTimes(1)
    expect(await cache.loadLocal('u1', 11776)).toBe(a)
    expect(loadLocal).toHaveBeenCalledTimes(1)
  })

  it('失败不写缓存，重试可以成功', async () => {
    const loadLocal = vi
      .fn<StarMapProvider['local']>()
      .mockRejectedValueOnce(new StarMapRequestError('RATE_LIMITED', 5000))
      .mockResolvedValueOnce(local(1))
    const cache = new StarMapCache(provider({ local: loadLocal }))

    await expect(cache.loadLocal('u1', 1)).rejects.toThrowError('RATE_LIMITED')
    expect(cache.getLocal('u1', 1)).toBeUndefined()
    expect(await cache.loadLocal('u1', 1)).toBeDefined()
    expect(loadLocal).toHaveBeenCalledTimes(2)
  })

  it('局部星图按 LRU 上限淘汰，清空后重新请求', async () => {
    const cache = new StarMapCache(provider())
    for (let index = 0; index <= STAR_MAP_LOCAL_LIMIT; index += 1) {
      await cache.loadLocal('u1', index)
    }
    expect(cache.stats('u1').local).toBe(STAR_MAP_LOCAL_LIMIT)
    expect(cache.getLocal('u1', 0)).toBeUndefined()
    expect(cache.getLocal('u1', STAR_MAP_LOCAL_LIMIT)).toBeDefined()
  })

  it('局部星图超过 TTL 后重新请求', async () => {
    const loadLocal = vi.fn(provider().local)
    const cache = new StarMapCache(provider({ local: loadLocal }))
    await cache.loadLocal('u1', 1)
    const realNow = Date.now
    Date.now = () => realNow() + STAR_MAP_LOCAL_TTL_MS + 1
    try {
      await cache.loadLocal('u1', 1)
      expect(loadLocal).toHaveBeenCalledTimes(2)
    } finally {
      Date.now = realNow
    }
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
      requestStarmapLocal: async (_universe, region) => ({
        t: 'starmap.local',
        requestId: 1,
        ok: true,
        view: local(region)
      }),
      requestStarmapSystem: async () => ({ t: 'starmap.system', requestId: 3, ok: false, error: 'RATE_LIMITED' })
    })
    expect((await client.local('u1', 1)).systems).toHaveLength(1)
    await expect(client.system('u1', 1, '2', '3')).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })
})
