/**
 * 星图视图状态：只读取服务端 `starmap.local` / `starmap.system` 或单机本地投影。
 *
 * 层级：恒星系（当前系统轨道）→ 局部星图（5 跳最近邻网络）。
 * 客户端不推算、不拼装未下发的恒星，也不持有整个星系。
 */

import { Globe, Orbit } from 'lucide-vue-next'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import type { GalaxyMapView } from '@/components/galaxy/types'
import { useI18n } from '@/composables/useI18n'
import type { PlanetVisual } from '@/config/planetVisuals'
import { getVisualById, visualForKey } from '@/config/planetVisuals'
import type { SerializedSiteCoordinate } from '@/core/coordinates'
import type {
  CandidatePlanetView,
  StarmapLocalSystemView,
  StarmapLocalView,
  StarmapSystemDetailView,
  WarpPlanView
} from '@/core/protocol'
import { createLocalStarMapProvider, type LocalHomeSite, localRegionOf } from '@/net/localStarMapProvider'
import { createStarMapClient } from '@/net/starMapClient'
import { createLocalWarpProvider, createWarpClient, type WarpProvider, WarpRequestError } from '@/net/warpClient'
import { useGameStore } from '@/stores/gameStore'
import { useNetStore } from '@/stores/netStore'
import { useStarMapStore } from '@/stores/starMapStore'
import { useUiStore } from '@/stores/uiStore'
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

const STAR_CLASS_LABEL: Record<string, string> = {
  yellow: '黄矮星',
  red: '红矮星',
  green: '绿星',
  white: '白矮星',
  blue: '蓝巨星'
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

export const shortCoordinate = (decimal: string, width = 4): string => hexOf(decimal).padStart(width, '0').slice(-width)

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
  watch(mapView, value => ui.setGalaxyView(value))

  const currentRegion = ref(0)
  const currentSystem = ref('')
  const selectedSystemId = ref('')
  const selectedPlanetIndex = ref<number | null>(null)
  const focusKind = ref<'planet' | 'system' | null>(null)
  const loading = ref(false)
  const error = ref('')
  const localView = ref<StarmapLocalView | null>(null)
  const systemDetail = ref<StarmapSystemDetailView | null>(null)
  const warpProvider = ref<WarpProvider>(createLocalWarpProvider())
  const warpPlan = ref<WarpPlanView | null>(null)
  const warpError = ref('')
  const warpPlanning = ref(false)
  const warpExecuting = ref(false)
  const warpMission = computed(() => gameStore.player.warpMission ?? null)
  const selectedWarpMission = computed(() => {
    const mission = warpMission.value
    if (!mission) return null
    if (mission.status === 'running') return mission
    return mission.destination === selectedSystemId.value ? mission : null
  })

  const homePlanet = computed<Planet | undefined>(() => {
    const player = gameStore.player
    return player.planets.find(planet => planet.id === player.homeworldPlanetId) ?? player.planets[0]
  })

  const homeSite = (): LocalHomeSite | null => {
    const coordinate =
      gameStore.player.spawn?.coordinate ?? homePlanet.value?.coordinate ?? syntheticCoordinate(homePlanet.value)
    if (!coordinate) return null
    return { coordinate, ...(homePlanet.value ? { planet: homePlanet.value } : {}) }
  }

  const homeCoordinate = computed(() => homeSite()?.coordinate)
  const universeId = computed(
    () => homeCoordinate.value?.universeId || (netStore.isOnline ? gameStore.player.spawn?.universeId || '' : 'local')
  )
  const region = computed(() => currentRegion.value || (homeCoordinate.value ? localRegionOf(homeCoordinate.value) : 0))
  const currentRegionHex = computed(() => regionHex(region.value))
  const currentGalaxy = computed(() => {
    const coordinate = homeCoordinate.value
    return coordinate ? BigInt(`0x${coordinate.galaxy}`).toString() : '0'
  })
  const currentSystemId = computed(() => currentSystem.value)
  const playerSystem = computed(() => gameStore.player.currentSystem?.system ?? '')
  const localSystems = computed<StarmapLocalSystemView[]>(() => localView.value?.systems ?? [])
  const localLinks = computed(() => localView.value?.links ?? [])
  const localFrontier = computed(() => localView.value?.frontier ?? [])
  const localMaxHops = computed(() => localView.value?.maxHops ?? 5)
  const localExtentLy = computed(() => localView.value?.extentLy ?? 8)
  const anchor = computed(() => localView.value?.anchor ?? null)
  const warpRangeLy = computed(() => localView.value?.warpRangeLy ?? 4)

  const configureProvider = (): void => {
    if (netStore.isOnline) {
      starMap.setProvider(createStarMapClient(netStore))
      warpProvider.value = createWarpClient(netStore)
    } else {
      starMap.setProvider(createLocalStarMapProvider(homeSite))
      warpProvider.value = createLocalWarpProvider()
    }
  }

  const loadLocal = async (force = false): Promise<void> => {
    if (!universeId.value || !region.value) return
    loading.value = true
    error.value = ''
    try {
      localView.value = await starMap.loadLocal(universeId.value, region.value, force)
    } catch (cause) {
      error.value = String((cause as Error)?.message || 'STARMAP_UNAVAILABLE')
    } finally {
      loading.value = false
    }
  }

  const loadSystem = async (system = currentSystem.value): Promise<void> => {
    if (!universeId.value || !region.value || !system) return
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

  watch(
    () => ui.galaxyView,
    value => {
      if (mapView.value === value) return
      mapView.value = value
      if (value === 'system') void loadSystem()
      else void loadLocal()
    }
  )

  const planSelectedWarp = async (): Promise<void> => {
    if (!netStore.isOnline || !selectedSystemId.value || warpPlanning.value) return
    warpPlanning.value = true
    warpError.value = ''
    try {
      warpPlan.value = await warpProvider.value.plan(universeId.value, region.value, selectedSystemId.value)
    } catch (cause) {
      warpPlan.value = cause instanceof WarpRequestError ? (cause.plan ?? null) : null
      warpError.value = String((cause as Error)?.message || 'WARP_UNAVAILABLE')
    } finally {
      warpPlanning.value = false
    }
  }

  const executeSelectedWarp = async (): Promise<void> => {
    if (!netStore.isOnline || !selectedSystemId.value || warpExecuting.value) return
    warpExecuting.value = true
    warpError.value = ''
    try {
      const result = await warpProvider.value.execute(universeId.value, region.value, selectedSystemId.value)
      warpPlan.value = result.plan
      toast.success(t('galaxyMap.warpStarted'))
    } catch (cause) {
      warpPlan.value = cause instanceof WarpRequestError ? (cause.plan ?? warpPlan.value) : warpPlan.value
      warpError.value = String((cause as Error)?.message || 'WARP_UNAVAILABLE')
    } finally {
      warpExecuting.value = false
    }
  }

  const refreshOnArrival = async (): Promise<void> => {
    if (!universeId.value || !region.value) return
    await loadLocal(true)
    const location = gameStore.player.currentSystem
    if (!location) return
    currentSystem.value = location.system
    if (selectedSystemId.value === location.system) {
      if (mapView.value === 'system') await loadSystem(location.system)
    }
  }

  watch(
    () => gameStore.player.currentSystem?.system,
    (next, previous) => {
      if (!next || next === previous) return
      warpPlan.value = null
      void refreshOnArrival()
    }
  )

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
  const selectedStar = computed<StarmapLocalSystemView | null>(
    () => localSystems.value.find(system => system.system === selectedSystemId.value) ?? null
  )

  const selectedSystemName = computed(() =>
    selectedSystem.value ? `恒星系 ${shortCoordinate(selectedSystem.value.system)}` : ''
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

  const starNodes = computed<StarMapNode[]>(() =>
    localSystems.value.map(system => ({
      id: system.system,
      label: `恒星系 ${shortCoordinate(system.system, 6)}`,
      sub: `${system.distanceLy.toFixed(1)} ly · ${STAR_CLASS_LABEL[system.starClass] ?? system.starClass}`,
      scanned: system.scanned
    }))
  )

  const viewTabs: Array<{ key: GalaxyMapView; labelKey: string; icon: typeof Orbit }> = [
    { key: 'system', labelKey: 'galaxyMap.system', icon: Orbit },
    { key: 'local', labelKey: 'galaxyMap.localLevel', icon: Globe }
  ]

  const panelTitle = computed(() => {
    if (mapView.value === 'system') return selectedSlot.value?.name || selectedSystemName.value || '恒星系'
    return selectedStar.value ? `恒星系 ${shortCoordinate(selectedStar.value.system, 6)}` : t('galaxyMap.localLevel')
  })

  const panelSubtitle = computed(() => {
    if (mapView.value === 'system' && selectedSlot.value) {
      return `${currentRegionHex.value}:${shortCoordinate(currentGalaxy.value, 6)}:${shortCoordinate(currentSystem.value, 6)}:${selectedSlot.value.position}`
    }
    if (mapView.value === 'local' && selectedStar.value) {
      return `${selectedStar.value.distanceLy.toFixed(1)} ly · ${STAR_CLASS_LABEL[selectedStar.value.starClass] ?? selectedStar.value.starClass}`
    }
    return `${localSystems.value.length} 个恒星系 · ${localMaxHops.value} 跳网络`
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
    if (view === 'system' && selectedStar.value && !selectedStar.value.registered) return
    focusKind.value = null
    mapView.value = view
    if (view === 'local') void loadLocal()
    else void loadSystem()
  }

  const onSelectStar = (node: StarMapNode): void => {
    selectedSystemId.value = node.id
    selectedPlanetIndex.value = null
    focusKind.value = 'system'
    warpPlan.value = null
    warpError.value = ''
  }

  const onSelectSystem = onSelectStar

  const onSelectPlanet = (slot: StarMapPlanetSlot): void => {
    selectedPlanetIndex.value = slot.position
    focusKind.value = 'planet'
  }

  const enterSelectedSystem = (): void => {
    if (!selectedSystemId.value || !selectedStar.value?.registered) return
    currentSystem.value = selectedSystemId.value
    void loadSystem(currentSystem.value)
    mapView.value = 'system'
    focusKind.value = null
  }

  const focusCoordinate = async (coordinate: SerializedSiteCoordinate): Promise<void> => {
    const parsed = coordinateOf(coordinate)
    currentRegion.value = parsed.region
    currentSystem.value = parsed.system
    selectedSystemId.value = parsed.system
    selectedPlanetIndex.value = coordinate.planet
    focusKind.value = 'planet'
    mapView.value = 'system'
    await Promise.all([loadLocal(), loadSystem()])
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
    const location = gameStore.player.currentSystem
    const system = location?.universeId === universeId.value ? location.system : parsed.system
    currentRegion.value = parsed.region
    currentSystem.value = system
    selectedSystemId.value = system
    selectedPlanetIndex.value = system === parsed.system ? site.coordinate.planet : null
    warpPlan.value = null
    warpError.value = ''
    mapView.value = ui.galaxyView
    await loadLocal()
    if (mapView.value === 'system') {
      await loadSystem(system)
      if (!systemDetail.value) mapView.value = 'local'
    }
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
    currentSystemId,
    playerSystem,
    selectedSystemId,
    selectedPlanetIndex,
    focusKind,
    loading,
    error,
    localView,
    localSystems,
    localLinks,
    localFrontier,
    localMaxHops,
    localExtentLy,
    anchor,
    warpRangeLy,
    warpPlan,
    warpError,
    warpPlanning,
    warpExecuting,
    warpMission,
    selectedWarpMission,
    planSelectedWarp,
    executeSelectedWarp,
    systemDetail,
    homePlanet,
    homeCoordinate,
    selectedSystem,
    selectedStar,
    selectedSystemName,
    selectedSlot,
    selectedPlanetVisual,
    slotOwnerLabel,
    occupiedSlots,
    systemSlots,
    rosterEntries,
    starNodes,
    viewTabs,
    panelTitle,
    panelSubtitle,
    closeFocus,
    exitGalaxy,
    setView,
    onSelectStar,
    onSelectSystem,
    onSelectPlanet,
    enterSelectedSystem,
    focusCoordinate,
    locateSelf,
    resolveVisit,
    goToPlanet
  }
}
