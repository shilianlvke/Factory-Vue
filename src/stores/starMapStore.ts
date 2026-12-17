/**
 * 星图客户端缓存：局部星图与恒星系详情。
 *
 * 只缓存成功结果；局部视图按宇宙/发行区缓存，过期或强制刷新才重新请求。
 * 客户端不推算未下发的恒星。
 */
import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { StarmapLocalView, StarmapSystemDetailView } from '@/core/protocol'
import type { StarMapProvider } from '@/net/starMapClient'

export const STAR_MAP_LOCAL_LIMIT = 4
export const STAR_MAP_SYSTEM_LIMIT = 64
export const STAR_MAP_LOCAL_TTL_MS = 30_000

class LruMap<K, V> {
  private readonly values = new Map<K, V>()
  private readonly limit: number

  constructor(limit: number) {
    this.limit = limit
  }

  get(key: K): V | undefined {
    const value = this.values.get(key)
    if (value === undefined) return undefined
    this.values.delete(key)
    this.values.set(key, value)
    return value
  }

  set(key: K, value: V): void {
    this.values.delete(key)
    this.values.set(key, value)
    while (this.values.size > this.limit) {
      const oldest = this.values.keys().next().value as K | undefined
      if (oldest === undefined) break
      this.values.delete(oldest)
    }
  }

  clear(): void {
    this.values.clear()
  }

  get size(): number {
    return this.values.size
  }
}

interface LocalEntry {
  view: StarmapLocalView
  loadedAt: number
}

interface SystemEntry {
  detail: StarmapSystemDetailView
  loadedAt: number
}

interface UniverseEntry {
  local: LruMap<number, LocalEntry>
  systems: LruMap<string, SystemEntry>
}

const systemKey = (region: number, galaxy: string, system: string): string => `${region}:${galaxy}:${system}`

export class StarMapCache {
  private readonly universes = new Map<string, UniverseEntry>()
  private readonly inflight = new Map<string, Promise<unknown>>()
  private provider?: StarMapProvider

  constructor(provider?: StarMapProvider) {
    this.provider = provider
  }

  setProvider(provider: StarMapProvider | undefined): void {
    if (this.provider === provider) return
    this.provider = provider
    this.inflight.clear()
  }

  private universe(universeId: string): UniverseEntry {
    const existing = this.universes.get(universeId)
    if (existing) return existing
    const created: UniverseEntry = {
      local: new LruMap(STAR_MAP_LOCAL_LIMIT),
      systems: new LruMap(STAR_MAP_SYSTEM_LIMIT)
    }
    this.universes.set(universeId, created)
    return created
  }

  private requireProvider(): StarMapProvider {
    if (!this.provider) throw new Error('STARMAP_PROVIDER_MISSING')
    return this.provider
  }

  getLocal(universeId: string, region: number): StarmapLocalView | undefined {
    const entry = this.universe(universeId).local.get(region)
    if (!entry) return undefined
    if (Date.now() - entry.loadedAt > STAR_MAP_LOCAL_TTL_MS) return undefined
    return entry.view
  }

  getSystem(universeId: string, region: number, galaxy: string, system: string): StarmapSystemDetailView | undefined {
    return this.universe(universeId).systems.get(systemKey(region, galaxy, system))?.detail
  }

  async loadLocal(universeId: string, region: number, force = false): Promise<StarmapLocalView> {
    const cached = force ? undefined : this.getLocal(universeId, region)
    if (cached) return cached
    const key = `l:${universeId}:${region}`
    return this.dedupe(key, async () => {
      const view = await this.requireProvider().local(universeId, region)
      this.universe(universeId).local.set(region, { view, loadedAt: Date.now() })
      return view
    })
  }

  async loadSystem(
    universeId: string,
    region: number,
    galaxy: string,
    system: string
  ): Promise<StarmapSystemDetailView> {
    const cached = this.getSystem(universeId, region, galaxy, system)
    if (cached) return cached
    const key = `s:${universeId}:${region}:${galaxy}:${system}`
    return this.dedupe(key, async () => {
      const detail = await this.requireProvider().system(universeId, region, galaxy, system)
      this.universe(universeId).systems.set(systemKey(region, galaxy, system), { detail, loadedAt: Date.now() })
      return detail
    })
  }

  invalidateLocal(universeId: string, region?: number): void {
    const universe = this.universes.get(universeId)
    if (!universe) return
    if (region === undefined) universe.local.clear()
    else universe.local.clear()
  }

  /** 同一请求并发时复用同一个 Promise；失败后立即移除，允许重试。 */
  private dedupe<T>(key: string, load: () => Promise<T>): Promise<T> {
    const running = this.inflight.get(key) as Promise<T> | undefined
    if (running) return running
    const pending = load().finally(() => {
      if (this.inflight.get(key) === pending) this.inflight.delete(key)
    })
    this.inflight.set(key, pending)
    return pending
  }

  clearUniverse(universeId: string): void {
    this.universes.delete(universeId)
    for (const key of [...this.inflight.keys()]) {
      if (key.includes(`:${universeId}:`)) this.inflight.delete(key)
    }
  }

  clear(): void {
    this.universes.clear()
    this.inflight.clear()
  }

  stats(universeId: string): { local: number; systems: number } {
    const universe = this.universe(universeId)
    return { local: universe.local.size, systems: universe.systems.size }
  }
}

/** UI 只通过本 Store 读缓存；`revision` 用于触发依赖当前宇宙的视图刷新。 */
export const useStarMapStore = defineStore('starMap', () => {
  const cache = new StarMapCache()
  const activeUniverseId = ref('')
  const revision = ref(0)

  const touch = (): void => {
    revision.value += 1
  }

  const setProvider = (provider: StarMapProvider | undefined): void => {
    cache.setProvider(provider)
    touch()
  }

  const selectUniverse = (universeId: string): void => {
    activeUniverseId.value = universeId
    touch()
  }

  const local = (universeId: string, regionId: number) => {
    void revision.value
    return cache.getLocal(universeId, regionId)
  }

  const system = (universeId: string, regionId: number, galaxyId: string, systemId: string) => {
    void revision.value
    return cache.getSystem(universeId, regionId, galaxyId, systemId)
  }

  const loadLocal = async (universeId: string, regionId: number, force = false) => {
    const result = await cache.loadLocal(universeId, regionId, force)
    touch()
    return result
  }

  const loadSystem = async (universeId: string, regionId: number, galaxyId: string, systemId: string) => {
    const result = await cache.loadSystem(universeId, regionId, galaxyId, systemId)
    touch()
    return result
  }

  const invalidateLocal = (universeId: string): void => {
    cache.invalidateLocal(universeId)
    touch()
  }

  const clearUniverse = (universeId: string): void => {
    cache.clearUniverse(universeId)
    touch()
  }

  const clear = (): void => {
    cache.clear()
    touch()
  }

  return {
    activeUniverseId,
    revision,
    setProvider,
    selectUniverse,
    local,
    system,
    loadLocal,
    loadSystem,
    invalidateLocal,
    clearUniverse,
    clear
  }
})
