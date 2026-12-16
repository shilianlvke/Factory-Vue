/**
 * 星图视图状态：只读取服务端 `starmap.*` 或单机本地投影。
 *
 * 层级：发行区（星系列表）→ 星系（恒星系列表）→ 恒星系（行星槽位）。
 * 客户端不推算、不拼装未下发的恒星系，也不把坐标写入旧布局缓存。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { Globe, Navigation, Orbit } from 'lucide-vue-next'
import { useGameStore } from '@/stores/gameStore'
import { useNetStore } from '@/stores/netStore'
import { useStarMapStore } from '@/stores/starMapStore'
import { useUiStore } from '@/stores/uiStore'
import { useI18n } from '@/composables/useI18n'
import { createStarMapClient } from '@/net/starMapClient'
import { createLocalStarMapProvider, localRegionOf, type LocalHomeSite } from '@/net/localStarMapProvider'
import type { CandidatePlanetView, StarmapRegionSummaryView, StarmapSystemDetailView, StarmapSystemSummaryView } from '@/core/protocol'
import type { GalaxyMapView } from '@/components/galaxy/types'
import type { SerializedSiteCoordinate } from '@/core/coordinates'
import { getVisualById, visualForKey } from '@/config/planetVisuals'
import type { PlanetVisual } from '@/config/planetVisuals'
import type { Planet } from '@/types/game'

const BIOME_LABEL: Record<string, string> = {
  lush: '乐土',
  rocky: '岩质',
  ocean: '海洋',
  desert: '荒漠',
  frozen: '冰封',
  toxic: '毒气',
  lava: '熔岩',
  gas: '气态',
  barren: '荒芜',
  superEarth: '超地球',
  crystal: '晶体',
  radioactive: '辐射'
}

export interface StarMapNode {
  id: string
  label: string
  sub: string
  scanned: boolean
}

export interface StarMapPlanetSlot {
  position: number
  planet: CandidatePlanetView | null
  neighbor?: { position: number; name: string; visualId: string; occupied: true }
  own: boolean
  occupied: boolean
  visual: PlanetVisual | null
  name: string
  meta: string
}

const hexOf = (decimal: string): string => {
  try {
    return BigInt(decimal).toString(16)
  } catch {
    return '0'
  }
}

export const shortCoordinate = (decimal: string, width = 4): string =>
  hexOf(decimal).padStart(width, '0').slice(-width)

const regionHex = (region: number): string => region.toString(16).padStart(4, '0')

const coordinateOf = (coordinate: SerializedSiteCoordinate): { galaxy: string; system: string; region: number } => ({
  galaxy: BigInt(`0x${coordinate.galaxy}`).toString(),
  system: BigInt(`0x${coordinate.system}`).toString(),
  region: Number.parseInt(coordinate.region, 16)
})

const syntheticCoordinate = (planet: Planet | undefined): SerializedSiteCoordinate | null => {
  if (!planet) return null
  return {
    universeId: 'local',
    region: '2e00',
    galaxy: planet.position.galaxy.toString(16).padStart(12, '0'),
    system: planet.position.system.toString(16).padStart(14, '0'),
    planet: Math.max(1, planet.position.position),
    satellite: 0
  }
}

export function useGalaxyView() {
  const gameStore = useGameStore()
  const netStore = useNetStore()
  const starMap = useStarMapStore()
  const ui = useUiStore()
  const router = useRouter()
  const { t } = useI18n()

  const mapView = ref<GalaxyMapView>(ui.galaxyView)
  watch(
    () => ui.galaxyView,
    value => {
      if (mapView.value !== value) mapView.value = value
    }
  )
  watch(mapView, value => ui.setGalaxyView(value))

  const currentRegion = ref(0)
  const currentGalaxy = ref('')
  const currentSystem = ref('')
  const selectedGalaxyId = ref('')
  const selectedSystemId = ref('')
  const selectedPlanetIndex = ref<number | null>(null)
  const focusKind = ref<'planet' | 'system' | 'galaxy' | null>(null)
  const loading = ref(false)
  const error = ref('')
  const regionGalaxies = ref<StarmapRegionSummaryView[]>([])
  const galaxySystems = ref<StarmapSystemSummaryView[]>([])
  const systemDetail = ref<StarmapSystemDetailView | null>(null)

  const homePlanet = computed<Planet | undefined>(() => {
    const player = gameStore.player
    return player.planets.find(planet => planet.id === player.homeworldPlanetId) ?? player.planets[0]
  })

  const homeSite = (): LocalHomeSite | null => {
    const coordinate = gameStore.player.spawn?.coordinate ?? homePlanet.value?.coordinate ?? syntheticCoordinate(homePlanet.value)
    if (!coordinate) return null
    return { coordinate, ...(homePlanet.value ? { planet: homePlanet.value } : {}) }
  }

  const homeCoordinate = computed(() => homeSite()?.coordinate)
  const universeId = computed(() => homeCoordinate.value?.universeId || (netStore.isOnline ? gameStore.player.spawn?.universeId || '' : 'local'))
  const region = computed(() => currentRegion.value || (homeCoordinate.value ? localRegionOf(homeCoordinate.value) : 0))
  const currentGalaxyId = computed(() => currentGalaxy.value)
  const currentSystemId = computed(() => currentSystem.value)
  const currentRegionHex = computed(() => regionHex(region.value))

  const configureProvider = (): void => {
    if (netStore.isOnline) starMap.setProvider(createStarMapClient(netStore))
    else starMap.setProvider(createLocalStarMapProvider(homeSite))
  }

  const loadRegion = async (target = region.value): Promise<void> => {
    if (!universeId.value || !target) return
    loading.value = true
    error.value = ''
    try {
      regionGalaxies.value = await starMap.loadRegion(universeId.value, target)
    } catch (cause) {
      error.value = String((cause as Error)?.message || 'STARMAP_UNAVAILABLE')
    } finally {
      loading.value = false
    }
  }

  const loadGalaxy = async (galaxy = currentGalaxy.value): Promise<void> => {
    if (!universeId.value || !region.value || !galaxy) return
    loading.value = true
    error.value = ''
    try {
      galaxySystems.value = await starMap.loadGalaxy(universeId.value, region.value, galaxy)
    } catch (cause) {
      error.value = String((cause as Error)?.message || 'STARMAP_UNAVAILABLE')
    } finally {
      loading.value = false
    }
  }

  const loadSystem = async (system = currentSystem.value): Promise<void> => {
    if (!universeId.value || !region.value || !currentGalaxy.value || !system) return
    loading.value = true
    error.value = ''
    try {
      systemDetail.value = await starMap.loadSystem(universeId.value, region.value, currentGalaxy.value, system)
    } catch (cause) {
      error.value = String((cause as Error)?.message || 'STARMAP_UNAVAILABLE')
    } finally {
      loading.value = false
    }
  }

  const ownPlanetPosition = computed(() => {
    const coordinate = homeCoordinate.value
    if (!coordinate) return null
    if (coordinate.galaxy !== hexOf(currentGalaxy.value).padStart(12, '0')) return null
    if (coordinate.system !== hexOf(currentSystem.value).padStart(14, '0')) return null
    return coordinate.planet
  })

  const neighborAt = (position: number) =>
    systemDetail.value?.neighbors?.find(neighbor => neighbor.position === position)

  const systemSlots = computed<StarMapPlanetSlot[]>(() => {
    const detail = systemDetail.value
    if (!detail) return []
    const count = Math.max(detail.planetCount, ...(detail.planets ?? []).map(planet => planet.index), 1)
    return Array.from({ length: count }, (_, offset) => {
      const position = offset + 1
      const planet = detail.planets?.find(item => item.index === position) ?? null
      const neighbor = neighborAt(position)
      const own = ownPlanetPosition.value === position
      const visual = neighbor?.visualId
        ? getVisualById(neighbor.visualId)
        : planet
          ? visualForKey(`${planet.biome}:${planet.index}`)
          : null
      const name = own
        ? homePlanet.value?.name || '我的母星'
        : neighbor
          ? neighbor.name
          : planet
            ? `${BIOME_LABEL[planet.biome] ?? planet.biome} ${position}`
            : '未知轨道'
      return {
        position,
        planet,
        ...(neighbor ? { neighbor } : {}),
        own,
        occupied: own || Boolean(neighbor),
        visual,
        name,
        meta: `轨道 ${String(position).padStart(2, '0')}`
      }
    })
  })

  const selectedSlot = computed<StarMapPlanetSlot | null>(
    () => systemSlots.value.find(slot => slot.position === selectedPlanetIndex.value) ?? null
  )

  const selectedSystem = computed<StarmapSystemDetailView | null>(() => systemDetail.value)

  const selectedSystemName = computed(() =>
    selectedSystem.value ? `恒星系 ${shortCoordinate(selectedSystem.value.system)}` : ''
  )

  const selectedGalaxy = computed(() =>
    regionGalaxies.value.find(galaxy => galaxy.galaxy === (selectedGalaxyId.value || currentGalaxy.value)) ?? null
  )

  const selectedPlanetVisual = computed(() => selectedSlot.value?.visual ?? null)

  const slotOwnerLabel = computed(() => {
    if (!selectedSlot.value) return ''
    if (selectedSlot.value.own) return t('galaxyView.mine')
    if (selectedSlot.value.neighbor) return t('galaxyMap.other')
    return t('galaxyView.emptySlot')
  })

  const occupiedSlots = computed(() => systemSlots.value.filter(slot => slot.occupied).length)

  const rosterEntries = computed(() =>
    systemSlots.value.map(slot => ({
      slot,
      visual: slot.visual,
      name: slot.name,
      meta: slot.meta,
      traitLabel: slot.planet ? `${Math.round(slot.planet.habitability * 100)}%` : '—'
    }))
  )

  const regionNodes = computed<StarMapNode[]>(() =>
    regionGalaxies.value.map(galaxy => ({
      id: galaxy.galaxy,
      label: `星系 ${shortCoordinate(galaxy.galaxy, 6)}`,
      sub: `${galaxy.systemCount} 恒星系 · ${galaxy.planetCount} 行星`,
      scanned: false
    }))
  )

  const galaxyNodes = computed<StarMapNode[]>(() =>
    galaxySystems.value.map(system => ({
      id: system.system,
      label: `恒星系 ${shortCoordinate(system.system, 6)}`,
      sub: `${system.planetCount} 行星 · ${system.satelliteCount} 卫星`,
      scanned: system.scanned
    }))
  )

  const viewTabs: Array<{ key: GalaxyMapView; labelKey: string; icon: typeof Orbit }> = [
    { key: 'system', labelKey: 'galaxyMap.system', icon: Orbit },
    { key: 'galaxy', labelKey: 'galaxyMap.galaxyLevel', icon: Globe },
    { key: 'region', labelKey: 'galaxyMap.regionLevel', icon: Navigation }
  ]

  const panelTitle = computed(() => {
    if (mapView.value === 'system') return selectedSlot.value?.name || selectedSystemName.value || '恒星系'
    if (mapView.value === 'galaxy') return selectedGalaxy.value ? `星系 ${shortCoordinate(selectedGalaxy.value.galaxy, 6)}` : '星系'
    return `发行区 ${currentRegionHex.value}`
  })

  const panelSubtitle = computed(() => {
    if (mapView.value === 'system' && selectedSlot.value) {
      return `${currentRegionHex.value}:${shortCoordinate(currentGalaxy.value, 6)}:${shortCoordinate(currentSystem.value, 6)}:${selectedSlot.value.position}`
    }
    if (mapView.value === 'galaxy' && selectedGalaxy.value) {
      return `${selectedGalaxy.value.systemCount} 恒星系 · ${selectedGalaxy.value.planetCount} 行星`
    }
    return `${regionGalaxies.value.length} 星系`
  })

  const closeFocus = (): void => {
    focusKind.value = null
  }

  const exitGalaxy = (): void => {
    const previous = router.options.history.state.back
    if (typeof previous === 'string' && router.resolve(previous).matched.length) router.back()
    else router.replace('/overview')
  }

  const setView = (view: GalaxyMapView): void => {
    focusKind.value = null
    mapView.value = view
    if (view === 'region') void loadRegion()
    else if (view === 'galaxy') void loadGalaxy(selectedGalaxyId.value || currentGalaxy.value)
    else void loadSystem()
  }

  const onSelectGalaxy = (node: StarMapNode): void => {
    selectedGalaxyId.value = node.id
    currentGalaxy.value = node.id
    selectedSystemId.value = ''
    systemDetail.value = null
    focusKind.value = 'galaxy'
    void loadGalaxy(node.id)
  }

  const onSelectSystem = (node: StarMapNode): void => {
    selectedSystemId.value = node.id
    currentSystem.value = node.id
    selectedPlanetIndex.value = null
    mapView.value = 'system'
    focusKind.value = 'system'
    void loadSystem(node.id)
  }

  const onSelectPlanet = (slot: StarMapPlanetSlot): void => {
    selectedPlanetIndex.value = slot.position
    focusKind.value = 'planet'
  }

  const enterSelectedGalaxy = (): void => {
    if (!selectedGalaxy.value) return
    currentGalaxy.value = selectedGalaxy.value.galaxy
    void loadGalaxy(currentGalaxy.value)
    mapView.value = 'galaxy'
    focusKind.value = null
  }

  const enterSelectedSystem = (): void => {
    if (!selectedSystemId.value) return
    currentSystem.value = selectedSystemId.value
    void loadSystem(currentSystem.value)
    mapView.value = 'system'
    focusKind.value = null
  }

  const focusCoordinate = async (coordinate: SerializedSiteCoordinate): Promise<void> => {
    const parsed = coordinateOf(coordinate)
    currentRegion.value = parsed.region
    currentGalaxy.value = parsed.galaxy
    currentSystem.value = parsed.system
    selectedGalaxyId.value = parsed.galaxy
    selectedSystemId.value = parsed.system
    selectedPlanetIndex.value = coordinate.planet
    focusKind.value = 'planet'
    mapView.value = 'system'
    await Promise.all([loadRegion(), loadGalaxy(), loadSystem()])
  }

  const locateSelf = async (): Promise<void> => {
    if (netStore.isOnline) {
      const result = await netStore.locateSelf()
      if (result?.coordinate) {
        await focusCoordinate(result.coordinate)
        return
      }
    }
    const site = homeSite()
    if (!site) {
      toast.error(t('galaxyMap.selfSiteUnavailable'))
      return
    }
    await focusCoordinate(site.coordinate)
  }

  const resolveVisit = async (token: string): Promise<boolean> => {
    const result = await netStore.resolveVisit(token)
    if (!result?.coordinate) return false
    await focusCoordinate(result.coordinate)
    return true
  }

  const goToPlanet = (): void => {
    if (selectedSlot.value?.own && homePlanet.value) {
      gameStore.currentPlanetId = homePlanet.value.id
      void router.push('/overview')
    }
  }

  const initialize = async (): Promise<void> => {
    configureProvider()
    const site = homeSite()
    if (!site) {
      error.value = 'NO_HOME_COORDINATE'
      return
    }
    const parsed = coordinateOf(site.coordinate)
    currentRegion.value = parsed.region
    currentGalaxy.value = parsed.galaxy
    currentSystem.value = parsed.system
    selectedGalaxyId.value = parsed.galaxy
    selectedSystemId.value = parsed.system
    selectedPlanetIndex.value = site.coordinate.planet
    mapView.value = 'system'
    await Promise.all([loadRegion(parsed.region), loadGalaxy(parsed.galaxy), loadSystem(parsed.system)])
  }

  watch(
    () => netStore.isOnline,
    () => {
      configureProvider()
      void initialize()
    }
  )

  onMounted(() => {
    void initialize()
  })

  onBeforeUnmount(() => {
    // 保留缓存供返回星图时复用；切宇宙时由外部调用 clearUniverse。
  })

  return {
    gameStore,
    netStore,
    ui,
    router,
    t,
    mapView,
    currentRegion,
    currentRegionHex,
    universeId,
    currentGalaxy,
    currentSystem,
    currentGalaxyId,
    currentSystemId,
    selectedGalaxyId,
    selectedSystemId,
    selectedPlanetIndex,
    focusKind,
    loading,
    error,
    regionGalaxies,
    galaxySystems,
    systemDetail,
    homePlanet,
    homeCoordinate,
    selectedGalaxy,
    selectedSystem,
    selectedSystemName,
    selectedSlot,
    selectedPlanetVisual,
    slotOwnerLabel,
    occupiedSlots,
    systemSlots,
    rosterEntries,
    regionNodes,
    galaxyNodes,
    viewTabs,
    panelTitle,
    panelSubtitle,
    closeFocus,
    exitGalaxy,
    setView,
    onSelectGalaxy,
    onSelectSystem,
    onSelectPlanet,
    enterSelectedGalaxy,
    enterSelectedSystem,
    focusCoordinate,
    locateSelf,
    resolveVisit,
    goToPlanet
  }
}