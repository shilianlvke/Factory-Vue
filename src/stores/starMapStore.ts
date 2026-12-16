/**
 * 星图客户端缓存：按宇宙、发行区、星系、恒星系四级保存服务端下发结果。
 * 只缓存成功结果；失败与超时不缓存，不推算任何未下发的恒星系。
 */
import { defineStore } from 'pinia'
import { ref } from 'vue'
import type {
  StarmapRegionSummaryView,
  StarmapSystemDetailView,
  StarmapSystemSummaryView
} from '@/core/protocol'
import type { StarMapProvider } from '@/net/starMapClient'

export const STAR_MAP_REGION_LIMIT = 8
export const STAR_MAP_GALAXY_LIMIT = 32
export const STAR_MAP_SYSTEM_LIMIT = 256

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

  delete(key: K): void {
    this.values.delete(key)
  }

  clear(): void {
    this.values.clear()
  }

  get size(): number {
    return this.values.size
  }
}

interface RegionEntry {
  galaxies: StarmapRegionSummaryView[]
  loadedAt: number
}

interface GalaxyEntry {
  systems: StarmapSystemSummaryView[]
  loadedAt: number
}

interface SystemEntry {
  detail: StarmapSystemDetailView
  loadedAt: number
}

interface UniverseEntry {
  regions: LruMap<number, RegionEntry>
  galaxies: LruMap<string, GalaxyEntry>
  systems: LruMap<string, SystemEntry>
}

const galaxyKey = (region: number, galaxy: string): string => `g:${region}:${galaxy}`
const systemKey = (region: number, galaxy: string, system: string): string => `s:${region}:${galaxy}:${system}`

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
      regions: new LruMap(STAR_MAP_REGION_LIMIT),
      galaxies: new LruMap(STAR_MAP_GALAXY_LIMIT),
      systems: new LruMap(STAR_MAP_SYSTEM_LIMIT)
    }
    this.universes.set(universeId, created)
    return created
  }

  private requireProvider(): StarMapProvider {
    if (!this.provider) throw new Error('STARMAP_PROVIDER_MISSING')
    return this.provider
  }

  getRegion(universeId: string, region: number): StarmapRegionSummaryView[] | undefined {
    return this.universe(universeId).regions.get(region)?.galaxies
  }

  getGalaxy(universeId: string, region: number, galaxy: string): StarmapSystemSummaryView[] | undefined {
    return this.universe(universeId).galaxies.get(galaxyKey(region, galaxy))?.systems
  }

  getSystem(universeId: string, region: number, galaxy: string, system: string): StarmapSystemDetailView | undefined {
    return this.universe(universeId).systems.get(systemKey(region, galaxy, system))?.detail
  }

  async loadRegion(universeId: string, region: number): Promise<StarmapRegionSummaryView[]> {
    const cached = this.getRegion(universeId, region)
    if (cached) return cached
    const key = `r:${universeId}:${region}`
    return this.dedupe(key, async () => {
      const galaxies = await this.requireProvider().region(universeId, region)
      this.universe(universeId).regions.set(region, { galaxies, loadedAt: Date.now() })
      return galaxies
    })
  }

  async loadGalaxy(universeId: string, region: number, galaxy: string): Promise<StarmapSystemSummaryView[]> {
    const cached = this.getGalaxy(universeId, region, galaxy)
    if (cached) return cached
    const key = `g:${universeId}:${region}:${galaxy}`
    return this.dedupe(key, async () => {
      const systems = await this.requireProvider().galaxy(universeId, region, galaxy)
      this.universe(universeId).galaxies.set(galaxyKey(region, galaxy), { systems, loadedAt: Date.now() })
      return systems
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

  stats(universeId: string): { regions: number; galaxies: number; systems: number } {
    const universe = this.universe(universeId)
    return {
      regions: universe.regions.size,
      galaxies: universe.galaxies.size,
      systems: universe.systems.size
    }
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

  const region = (universeId: string, regionId: number) => {
    void revision.value
    return cache.getRegion(universeId, regionId)
  }

  const galaxy = (universeId: string, regionId: number, galaxyId: string) => {
    void revision.value
    return cache.getGalaxy(universeId, regionId, galaxyId)
  }

  const system = (universeId: string, regionId: number, galaxyId: string, systemId: string) => {
    void revision.value
    return cache.getSystem(universeId, regionId, galaxyId, systemId)
  }

  const loadRegion = async (universeId: string, regionId: number) => {
    const result = await cache.loadRegion(universeId, regionId)
    touch()
    return result
  }

  const loadGalaxy = async (universeId: string, regionId: number, galaxyId: string) => {
    const result = await cache.loadGalaxy(universeId, regionId, galaxyId)
    touch()
    return result
  }

  const loadSystem = async (universeId: string, regionId: number, galaxyId: string, systemId: string) => {
    const result = await cache.loadSystem(universeId, regionId, galaxyId, systemId)
    touch()
    return result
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
    region,
    galaxy,
    system,
    loadRegion,
    loadGalaxy,
    loadSystem,
    clearUniverse,
    clear
  }
})