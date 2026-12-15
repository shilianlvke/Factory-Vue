/**
 * useGalaxyView：从视图抽出的状态与交互逻辑。
 *
 * 视图只保留模板与薄绑定；本文件可被单独导入测试。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useGameStore } from '@/stores/gameStore'
import { useUniverseStore } from '@/stores/universeStore'
import { useNetStore } from '@/stores/netStore'
import { useUiStore } from '@/stores/uiStore'
import { useI18n } from '@/composables/useI18n'
import Galaxy25DMap from '@/components/galaxy/Galaxy25DMap.vue'
import type { GalaxyMapSlot, GalaxyMapView } from '@/components/galaxy/types'
import {
  getVisualById,
  RESOURCE_META,
  RESOURCE_ORDER,
  primaryTrait,
  sortedTraits,
  visualForPlanet,
  visualForRegion,
  visualForSystem
} from '@/config/planetVisuals'
import type { PlanetResourceKey, PlanetVisual } from '@/config/planetVisuals'
import { DEFAULT_LAYOUT_SEED, GALAXY_CONFIG, regionOfGalaxy } from '@/config/galaxyConfig'
import { buildCycleLayout, getPlanetProfile } from '@/logic/galaxyGen'
import { solarBodyAt } from '@/config/solarSystem'
import { generateRegionName, generateStellarName } from '@/logic/nameGenerator'
import { buildGateInfos } from '@/logic/gateLogic'
import { signalOf } from '@/logic/signalLogic'
import * as playerBootstrap from '@/logic/playerBootstrap'
import type { Planet } from '@/types/game'
import type { StarSystem } from '@/types/galaxy'
import { dispatchCommand } from '@/core/runtime'
import { toast } from 'vue-sonner'
import { Globe, Navigation, Orbit } from 'lucide-vue-next'

export function useGalaxyView() {
  const gameStore = useGameStore()
  const universeStore = useUniverseStore()
  const netStore = useNetStore()
  const ui = useUiStore()
  const router = useRouter()
  const route = useRoute()
  const { t } = useI18n()

  const mapRef = ref<InstanceType<typeof Galaxy25DMap> | null>(null)
  const mapView = ref<GalaxyMapView>(ui.galaxyView)
  watch(
    () => ui.galaxyView,
    value => {
      if (mapView.value !== value) mapView.value = value
    }
  )
  watch(mapView, value => ui.setGalaxyView(value))
  const currentGalaxy = ref(1)
  const currentSystem = ref(1)
  const selectedSlotPosition = ref<number | null>(null)
  const selectedSystemId = ref<string | null>(null)
  const selectedRegion = ref<number | null>(null)
  const focusKind = ref<'planet' | 'system' | 'region' | null>(null)
  const renameDraft = ref('')
  const renameOpen = ref(false)
  const scanInFlight = ref(false)
  let scanInFlightTimer: number | undefined

  watch(selectedSystemId, () => {
    renameOpen.value = false
  })

  const contextOpen = computed(() => focusKind.value !== null)
  const currentCycle = computed(() => gameStore.player.cycle ?? 1)
  const homePlanetId = computed(() => gameStore.player.planets[0]?.id ?? null)
  const layout = computed(() => buildCycleLayout(DEFAULT_LAYOUT_SEED, currentCycle.value))
  const currentRegion = computed(() => regionOfGalaxy(currentGalaxy.value))
  const currentRegionLayout = computed(() => layout.value.regions.find(region => region.region === currentRegion.value))
  const currentSystemId = computed(() => `${currentCycle.value}:${currentRegion.value}:${currentSystem.value}`)
  const homeSystemId = computed(() => {
    const home = gameStore.player.planets[0]
    return home ? `${currentCycle.value}:${regionOfGalaxy(home.position.galaxy)}:${home.position.system}` : null
  })
  const currentStar = computed(() =>
    currentRegionLayout.value?.systems.find(system => system.index === currentSystem.value)
  )
  const currentRegionName = computed(() => (currentRegionLayout.value ? regionName(currentRegionLayout.value) : ''))

  const systemSlots = computed<GalaxyMapSlot[]>(() => getSystemPlanets(currentGalaxy.value, currentSystem.value))
  const selectedSlot = computed(
    () => systemSlots.value.find(slot => slot.position === selectedSlotPosition.value) ?? null
  )
  const slotIsUnknown = computed(
    () => !!selectedSlot.value?.planet && !isOwnPlanet(selectedSlot.value.planet) && !systemScan.value
  )
  const slotDisplayName = computed(() => {
    if (selectedSlot.value?.solarBody) return t(selectedSlot.value.solarBody.nameKey)
    if (!selectedSlot.value?.planet) return t('galaxyMap.unknownOrbit')
    if (isOwnPlanet(selectedSlot.value.planet) || systemScan.value) return selectedSlot.value.planet.name
    return `${t('galaxyMap.orbit')} ${selectedSlot.value.position} · ${t('galaxyMap.unscanned')}`
  })
  const slotOwnerLabel = computed(() => {
    if (!selectedSlot.value?.planet) return t('galaxyView.emptySlot')
    if (isOwnPlanet(selectedSlot.value.planet)) return t('galaxyView.mine')
    if (slotIsUnknown.value) return t('galaxyMap.unscanned')
    return t('galaxyMap.other')
  })
  const systemScan = computed(() => gameStore.player.discoveredSystems?.[currentSystemId.value])

  const selectedSystem = computed<StarSystem | null>(() => {
    if (selectedSystemId.value) return layout.value.systemIndex.get(selectedSystemId.value) ?? null
    return currentStar.value ?? null
  })
  const selectedSystemName = computed(() => {
    if (mapView.value === 'system' && systemSlots.value.some(slot => slot.solarBody)) return t('solarSystem.name')
    return selectedSystem.value ? systemName(selectedSystem.value) : ''
  })
  const selectedSystemScan = computed(() =>
    selectedSystem.value ? gameStore.player.discoveredSystems?.[selectedSystem.value.id] : undefined
  )
  const selectedSystemKnown = computed(() => {
    const system = selectedSystem.value
    if (!system) return false
    return !!selectedSystemScan.value || system.id === currentSystemId.value || system.id === homeSystemId.value
  })
  const selectedGate = computed(() =>
    selectedSystem.value ? buildGateInfos(layout.value)[selectedSystem.value.id] : undefined
  )
  const allSystemIds = computed(() => layout.value.regions.flatMap(region => region.systems.map(system => system.id)))
  /** 用于贸易站 6 小时批次与倒计时的轻量时钟 */
  const nowTs = ref(Date.now())
  const selectedSignal = computed(() =>
    selectedSystem.value
      ? signalOf(layout.value.seed, selectedSystem.value.id, allSystemIds.value, nowTs.value, currentCycle.value)
      : undefined
  )
  const selectedSignalRecord = computed(() =>
    selectedSystem.value ? gameStore.player.discoveredSystems?.[selectedSystem.value.id] : undefined
  )
  const signalClaimed = computed(() => Boolean(selectedSignalRecord.value?.signalClaimed))
  const lairCleared = computed(() => Boolean(selectedSignalRecord.value?.lairCleared))
  const isTradeSold = (index: number): boolean => {
    const record = selectedSignalRecord.value
    if (!record || !selectedSignal.value?.goods) return false
    if (record.tradeBucket !== selectedSignal.value.tradeBucket) return false
    return record.tradePurchased?.includes(index) ?? false
  }
  const signalKindLabel = (kind: string): string => {
    const key = `galaxyMap.signalKinds.${kind}`
    const translated = t(key)
    return translated === key ? kind : translated
  }
  const selectedRegionInfo = computed(() => {
    const regionNumber = selectedRegion.value ?? currentRegion.value
    return layout.value.regions.find(region => region.region === regionNumber) ?? null
  })
  const selectedRegionScanned = computed(() =>
    selectedRegionInfo.value
      ? selectedRegionInfo.value.systems.filter(system => !!gameStore.player.discoveredSystems?.[system.id]).length
      : 0
  )

  const resourceLegend = RESOURCE_ORDER.map(key => RESOURCE_META[key])

  const resourceColor = (key: PlanetResourceKey): string => RESOURCE_META[key].color

  const resourceLabel = (key: PlanetResourceKey, rich = false): string =>
    t(rich ? `galaxyResources.${key}Rich` : `galaxyResources.${key}`)

  const selectedPlanetVisual = computed<PlanetVisual | null>(() => {
    const slot = selectedSlot.value
    if (slot?.solarBody) return getVisualById(slot.solarBody.visualId)
    if (!slot?.planet || slotIsUnknown.value) return null
    return visualForPlanet(slot.planet, homePlanetId.value)
  })

  const selectedPlanetTraits = computed(() => sortedTraits(selectedPlanetVisual.value))

  const selectedSystemVisual = computed(() =>
    selectedSystemKnown.value ? visualForSystem(selectedSystem.value) : null
  )

  const selectedRegionVisual = computed(() => visualForRegion(selectedRegionInfo.value))

  const selectedPlanetProfile = computed(() => {
    const slot = selectedSlot.value
    if (slot?.solarBody) return slot.solarBody.profile
    if (!slot?.planet || !selectedPlanetVisual.value) return null
    const position = slot.planet.position
    return getPlanetProfile(
      DEFAULT_LAYOUT_SEED,
      currentCycle.value,
      regionOf(position.galaxy),
      position.system,
      position.position
    )
  })

  const occupiedSlots = computed(() => systemSlots.value.filter(slot => !!slot.planet).length)

  const rosterEntries = computed(() =>
    systemSlots.value.map(slot => {
      const planet = slot.planet
      const revealed = !!planet && (planet.ownerId === gameStore.player.id || !!systemScan.value)
      const visual = slot.solarBody ? getVisualById(slot.solarBody.visualId) : revealed && planet ? visualForPlanet(planet, homePlanetId.value) : null
      const primary = primaryTrait(visual)
      return {
        slot,
        visual,
        name: slot.solarBody ? t(slot.solarBody.nameKey) : !planet ? t('galaxyResources.emptyOrbit') : revealed ? planet.name : t('galaxyResources.unknownPlanet'),
        meta: `${t('galaxyMap.orbit')} ${String(slot.position).padStart(2, '0')}`,
        traitLabel: primary ? resourceLabel(primary.key, true) : planet ? t('galaxyResources.encrypted') : '—',
        traitColor: primary ? resourceColor(primary.key) : 'var(--text-3)'
      }
    })
  )

  const panelTitle = computed(() => {
    if (mapView.value === 'system') {
      return selectedSlot.value ? slotDisplayName.value : t('galaxyMap.unknownOrbit')
    }
    if (mapView.value === 'region') {
      return selectedSystemName.value || t('galaxyMap.selectSystemHint')
    }
    return selectedRegionInfo.value ? regionName(selectedRegionInfo.value) : t('galaxyMap.region')
  })

  const panelSubtitle = computed(() => {
    if (mapView.value === 'system' && selectedSlot.value) {
      return `${t('galaxyMap.orbit')} ${selectedSlot.value.position} · ${formatCoords({
        galaxy: currentGalaxy.value,
        system: currentSystem.value,
        position: selectedSlot.value.position
      })}`
    }
    if (mapView.value === 'region' && selectedSystem.value) {
      return `[${selectedSystem.value.galaxy}:${selectedSystem.value.index}] · ${t(`galaxy.economy.${selectedSystem.value.economy}`)}`
    }
    if (mapView.value === 'galaxy' && selectedRegionInfo.value) {
      return `${t('galaxyMap.region')} ${selectedRegionInfo.value.region} / ${GALAXY_CONFIG.REGIONS_PER_CYCLE}`
    }
    return ''
  })

  const homePlanet = computed(() => gameStore.player.planets[0])

  const viewTabs: Array<{ key: GalaxyMapView; labelKey: string; icon: typeof Orbit }> = [
    { key: 'system', labelKey: 'galaxyMap.system', icon: Orbit },
    { key: 'region', labelKey: 'galaxyMap.region', icon: Globe },
    { key: 'galaxy', labelKey: 'galaxyMap.galaxyLabel', icon: Navigation }
  ]

  const regionOf = (galaxy: number): number => regionOfGalaxy(galaxy)

  const systemName = (system: StarSystem): string => {
    const custom = gameStore.player.discoveredSystems?.[system.id]?.name
    return custom ?? system.name ?? generateStellarName(system.galaxy, system.index)
  }

  const regionName = (region: { region: number }): string => generateRegionName(region.region)

  const getSystemPlanets = (galaxy: number, system: number): GalaxyMapSlot[] => {
    const positions = playerBootstrap.systemSlotPositions(galaxy, system)
    const slots = positions.map(pos => {
      const key = playerBootstrap.positionKeyOf(galaxy, system, pos.position)
      const planet =
        gameStore.player.planets.find(
          item =>
            item.position.galaxy === galaxy &&
            item.position.system === system &&
            item.position.position === pos.position
        ) ||
        universeStore.planets[key] ||
        null
      return { position: pos.position, planet, moon: null }
    })
    if (!slots.some(slot => slot.planet?.systemTemplate === 'solar')) return slots
    return slots.flatMap(slot => {
      const solarBody = solarBodyAt(slot.position)
      return solarBody ? [{ ...slot, solarBody }] : slot.planet ? [slot] : []
    })
  }

  const isOwnPlanet = (planet: Planet | null): boolean => !!planet && planet.ownerId === gameStore.player.id

  const formatCoords = (position: { galaxy: number; system: number; position: number }): string =>
    `[${position.galaxy}:${position.system}:${position.position}]`

  const closeFocus = (): void => {
    focusKind.value = null
    renameOpen.value = false
  }

  const exitGalaxy = (): void => {
    const previous = router.options.history.state.back
    if (typeof previous === 'string' && router.resolve(previous).matched.length) router.back()
    else router.replace('/overview')
  }

  const setView = (view: GalaxyMapView): void => {
    focusKind.value = null
    if (view === 'galaxy') {
      selectedRegion.value = currentRegion.value
    }
    if (view === 'region') {
      selectedSystemId.value = currentSystemId.value
    }
    if (view === 'system') {
      selectedSystemId.value = currentSystemId.value
      if (selectedSlotPosition.value === null) {
        selectedSlotPosition.value = systemSlots.value.find(slot => slot.planet)?.position ?? 1
      }
    }
    mapView.value = view
  }

  const onSelectSlot = (slot: GalaxyMapSlot): void => {
    selectedSlotPosition.value = slot.position
    selectedSystemId.value = currentSystemId.value
    focusKind.value = 'planet'
  }

  const onSelectSystem = (system: StarSystem): void => {
    selectedSystemId.value = system.id
    focusKind.value = 'system'
  }

  const onSelectRegion = (region: { region: number }): void => {
    selectedRegion.value = region.region
    focusKind.value = 'region'
  }

  const enterSelectedSystem = (): void => {
    const system = selectedSystem.value
    if (!system) return
    currentGalaxy.value = system.galaxy
    currentSystem.value = system.index
    selectedSystemId.value = system.id
    selectedSlotPosition.value = systemSlots.value.find(slot => slot.planet)?.position ?? 1
    focusKind.value = null
    mapView.value = 'system'
  }

  const enterSelectedRegion = (): void => {
    if (!selectedRegionInfo.value) return
    const regionLayout = selectedRegionInfo.value
    selectedRegion.value = regionLayout.region
    currentGalaxy.value = (currentCycle.value - 1) * GALAXY_CONFIG.REGIONS_PER_CYCLE + regionLayout.region
    const nextSystem = regionLayout.systems[0]?.index ?? 1
    currentSystem.value = nextSystem
    selectedSystemId.value = regionLayout.systems[0]?.id ?? null
    selectedSlotPosition.value = null
    focusKind.value = null
    mapView.value = 'region'
  }

  const switchToPlanet = (planetId: string): void => {
    gameStore.currentPlanetId = planetId
    router.push('/overview')
  }

  const goToSlotPlanet = (): void => {
    const planet = selectedSlot.value?.planet
    if (planet) switchToPlanet(planet.id)
  }

  const goToSlotMoon = (): void => {
    const moon = selectedSlot.value?.moon
    if (moon) switchToPlanet(moon.id)
  }

  const scanSelectedSystem = (): void => {
    const system = selectedSystem.value
    const planet = homePlanet.value
    if (!system || !planet || scanInFlight.value) return
    scanInFlight.value = true
    if (scanInFlightTimer) window.clearTimeout(scanInFlightTimer)
    scanInFlightTimer = window.setTimeout(() => (scanInFlight.value = false), 800)
    const result = dispatchCommand({ type: 'galaxy.scan', planetId: planet.id, targetSystemId: system.id })
    if (!result.ok) toast.error(t(result.reason ?? 'errors.unknown'))
    else if (!netStore.isOnline) toast.success(t('galaxyMap.scanSuccess'))
  }

  const renameSelectedSystem = (): void => {
    const system = selectedSystem.value
    const name = renameDraft.value.trim()
    if (!system) return
    if (name.length < 2) {
      toast.error(t('errors.renameTooShort'))
      return
    }
    const result = dispatchCommand({ type: 'galaxy.rename', systemId: system.id, name })
    if (!result.ok) toast.error(t(result.reason ?? 'errors.unknown'))
    else {
      toast.success(t('galaxyMap.renameSuccess', { name }))
      renameDraft.value = ''
      renameOpen.value = false
    }
  }

  const handleSignal = (): void => {
    const signal = selectedSignal.value
    if (!signal || !selectedSystem.value) return
    const result = dispatchCommand({
      type: signal.kind === 'wormhole' ? 'signal.warp' : 'signal.collect',
      systemId: selectedSystem.value.id
    })
    if (!result.ok) toast.error(t(result.reason ?? 'errors.unknown'))
    else toast.success(t('galaxyMap.signalSuccess'))
  }

  const handleTrade = (goodIndex: number): void => {
    if (!selectedSystem.value) return
    const result = dispatchCommand({ type: 'signal.trade', systemId: selectedSystem.value.id, goodIndex })
    if (!result.ok) toast.error(t(result.reason ?? 'errors.unknown'))
    else toast.success(t('galaxyMap.tradeSuccess'))
  }

  const handleLair = (): void => {
    if (!selectedSystem.value) return
    const result = dispatchCommand({ type: 'signal.lair', systemId: selectedSystem.value.id })
    if (!result.ok) toast.error(t(result.reason ?? 'errors.unknown'))
    else toast.success(t('galaxyMap.lairCleared'))
  }

  const loadQueryOrHome = (): void => {
    const queryGalaxy = Number(route.query.galaxy)
    const querySystem = Number(route.query.system)
    if (Number.isFinite(queryGalaxy) && queryGalaxy > 0 && Number.isFinite(querySystem) && querySystem > 0) {
      currentGalaxy.value = queryGalaxy
      currentSystem.value = querySystem
    } else if (gameStore.currentPlanet) {
      currentGalaxy.value = gameStore.currentPlanet.position.galaxy
      currentSystem.value = gameStore.currentPlanet.position.system
    }
    if (route.query.highlightNpc) {
      // 旧链接可能带 highlightNpc；NPC 已下线，忽略即可
    }
    selectedRegion.value = regionOf(currentGalaxy.value)
    selectedSystemId.value = `${currentCycle.value}:${regionOf(currentGalaxy.value)}:${currentSystem.value}`
    selectedSlotPosition.value = gameStore.currentPlanet?.position.position ?? 1
  }

  const handleKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && focusKind.value) {
      closeFocus()
    }
  }

  let signalClock: number | undefined

  onMounted(() => {
    window.addEventListener('keydown', handleKeydown)
    signalClock = window.setInterval(() => (nowTs.value = Date.now()), 30_000)
    loadQueryOrHome()
    const first = systemSlots.value.find(slot => slot.planet)
    if (!selectedSlotPosition.value) selectedSlotPosition.value = first?.position ?? 1
  })

  watch([currentGalaxy, currentSystem], () => {
    selectedSystemId.value = `${currentCycle.value}:${regionOf(currentGalaxy.value)}:${currentSystem.value}`
    selectedRegion.value = regionOf(currentGalaxy.value)
    if (mapView.value === 'system') {
      selectedSlotPosition.value =
        systemSlots.value.find(slot => slot.planet)?.position ?? selectedSlotPosition.value ?? 1
    }
  })

  onBeforeUnmount(() => {
    if (scanInFlightTimer) window.clearTimeout(scanInFlightTimer)
    if (signalClock) window.clearInterval(signalClock)
    window.removeEventListener('keydown', handleKeydown)
  })

  return {
    gameStore,
    universeStore,
    netStore,
    ui,
    router,
    route,
    t,
    mapRef,
    mapView,
    currentGalaxy,
    currentSystem,
    selectedSlotPosition,
    selectedSystemId,
    selectedRegion,
    focusKind,
    renameDraft,
    renameOpen,
    scanInFlight,
    scanInFlightTimer,
    contextOpen,
    currentCycle,
    homePlanetId,
    layout,
    currentRegion,
    currentRegionLayout,
    currentSystemId,
    homeSystemId,
    currentStar,
    currentRegionName,
    systemSlots,
    selectedSlot,
    slotIsUnknown,
    slotDisplayName,
    slotOwnerLabel,
    systemScan,
    selectedSystem,
    selectedSystemName,
    selectedSystemScan,
    selectedSystemKnown,
    selectedGate,
    allSystemIds,
    nowTs,
    selectedSignal,
    selectedSignalRecord,
    signalClaimed,
    lairCleared,
    isTradeSold,
    signalKindLabel,
    selectedRegionInfo,
    selectedRegionScanned,
    resourceLegend,
    resourceColor,
    resourceLabel,
    selectedPlanetVisual,
    selectedPlanetTraits,
    selectedSystemVisual,
    selectedRegionVisual,
    selectedPlanetProfile,
    occupiedSlots,
    rosterEntries,
    panelTitle,
    panelSubtitle,
    homePlanet,
    viewTabs,
    regionOf,
    systemName,
    regionName,
    getSystemPlanets,
    isOwnPlanet,
    formatCoords,
    closeFocus,
    exitGalaxy,
    setView,
    onSelectSlot,
    onSelectSystem,
    onSelectRegion,
    enterSelectedSystem,
    enterSelectedRegion,
    switchToPlanet,
    goToSlotPlanet,
    goToSlotMoon,
    scanSelectedSystem,
    renameSelectedSystem,
    handleSignal,
    handleTrade,
    handleLair,
    loadQueryOrHome,
    handleKeydown,
    signalClock
  }
}
