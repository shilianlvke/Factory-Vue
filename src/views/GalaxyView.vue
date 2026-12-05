<template>
  <div class="galaxy-view absolute inset-0 overflow-hidden" @contextmenu.prevent="closeFocus">
    <div class="galaxy-ambient pointer-events-none" aria-hidden="true">
      <span class="galaxy-aurora galaxy-aurora--primary" />
      <span class="galaxy-aurora galaxy-aurora--warm" />
      <span class="galaxy-grid" />
      <span class="galaxy-vignette" />
    </div>

    <Galaxy25DMap
      ref="mapRef"
      class="galaxy-map"
      :view="mapView"
      :galaxy="currentGalaxy"
      :system="currentSystem"
      :slots="systemSlots"
      :focused-slot-position="focusKind === 'planet' ? selectedSlotPosition : null"
      :selected-planet-id="focusKind === 'planet' ? selectedSlot?.planet?.id ?? null : null"
      :selected-system-id="focusKind === 'system' ? selectedSystemId : null"
      :selected-region="focusKind === 'region' ? selectedRegion : null"
      :transparent-background="true"
      @select-slot="onSelectSlot"
      @select-system="onSelectSystem"
      @select-region="onSelectRegion"
      @exit-focus="closeFocus"
    />

    <header class="galaxy-topbar">
      <div class="galaxy-brand">
        <button
          type="button"
          class="galaxy-icon-btn"
          :title="t('nav.overview')"
          :aria-label="t('nav.overview')"
          @click="exitGalaxy"
        >
          <ArrowLeft class="h-4 w-4" />
        </button>
        <div class="min-w-0">
          <div class="galaxy-kicker">{{ t('galaxyView.title') }}</div>
          <div class="truncate text-sm font-semibold">{{ generateGalaxyName(currentCycle) }}</div>
          <div class="galaxy-coords">[{{ currentGalaxy }}:{{ currentSystem }}] · {{ currentRegionName }}</div>
        </div>
      </div>

      <div class="galaxy-switch" role="tablist" :aria-label="t('galaxyView.title')">
        <button
          v-for="view in viewTabs"
          :key="view.key"
          type="button"
          role="tab"
          :title="t(view.labelKey)"
          :aria-label="t(view.labelKey)"
          :aria-selected="mapView === view.key"
          class="galaxy-tab"
          :class="{ 'is-active': mapView === view.key }"
          @click="setView(view.key)"
        >
          <component :is="view.icon" class="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          <span class="galaxy-tab-label">{{ t(view.labelKey) }}</span>
        </button>
      </div>

      <div class="galaxy-controls">
        <button type="button" class="galaxy-icon-btn" :title="t('galaxyMap.zoomIn')" :aria-label="t('galaxyMap.zoomIn')" @click="mapRef?.zoomIn()">
          <Plus class="h-4 w-4" />
        </button>
        <button type="button" class="galaxy-icon-btn" :title="t('galaxyMap.zoomOut')" :aria-label="t('galaxyMap.zoomOut')" @click="mapRef?.zoomOut()">
          <Minus class="h-4 w-4" />
        </button>
        <span class="galaxy-control-divider" />
        <button type="button" class="galaxy-icon-btn" :title="t('galaxyMap.resetView')" :aria-label="t('galaxyMap.resetView')" @click="mapRef?.resetView()">
          <Maximize2 class="h-4 w-4" />
        </button>
      </div>
    </header>

    <div class="galaxy-legend">
      <span class="galaxy-legend-item"><i class="galaxy-legend-dot galaxy-legend-dot--own" />{{ t('galaxyMap.legendOwn') }}</span>
      <span class="galaxy-legend-item"><i class="galaxy-legend-dot galaxy-legend-dot--signal" />{{ t('galaxyMap.signal') }}</span>
      <span class="galaxy-legend-item"><i class="galaxy-legend-dot galaxy-legend-dot--scanned" />{{ t('galaxyMap.legendScanned') }}</span>
    </div>

    <Transition name="galaxy-panel">
      <aside v-if="contextOpen" class="galaxy-panel">
        <div class="galaxy-panel-head">
          <div class="min-w-0">
            <div class="galaxy-panel-title">{{ panelTitle }}</div>
            <div class="galaxy-panel-sub">{{ panelSubtitle }}</div>
          </div>
          <div class="galaxy-panel-tools">
            <button
              v-if="mapView === 'region' && selectedSystem"
              type="button"
              class="galaxy-icon-btn galaxy-icon-btn--compact"
              :title="t('galaxyMap.rename')"
              :aria-label="t('galaxyMap.rename')"
              @click="renameOpen = !renameOpen"
            >
              <Pencil class="h-3.5 w-3.5" />
            </button>
            <button type="button" class="galaxy-icon-btn galaxy-icon-btn--compact" :title="t('common.close')" :aria-label="t('common.close')" @click="closeFocus">
              <X class="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div class="galaxy-panel-body">
          <template v-if="mapView === 'system'">
            <template v-if="selectedSlot">
              <div class="galaxy-chiprow">
                <span class="galaxy-chip" :class="{ 'is-ok': systemScan }">
                  <i class="galaxy-chip-dot" :class="{ 'is-ok': systemScan }" />
                  {{ systemScan ? t('galaxyMap.scanned') : t('galaxyMap.unscanned') }}
                </span>
                <span class="galaxy-chip">{{ slotOwnerLabel }}</span>
              </div>

              <div class="galaxy-actions">
                <Button
                  v-if="!systemScan"
                  class="galaxy-action flex-1"
                  :variant="isOwnPlanet(selectedSlot.planet) ? 'outline' : 'default'"
                  @click="scanSelectedSystem"
                >
                  <Radar class="mr-2 h-4 w-4" />{{ t('galaxyMap.scan') }}
                </Button>
                <Button v-if="isOwnPlanet(selectedSlot.planet)" class="galaxy-action flex-1" @click="goToSlotPlanet">
                  <Home class="mr-2 h-4 w-4" />{{ t('galaxyMap.goToPlanet') }}
                </Button>
                <Button v-if="selectedSlot.moon" variant="outline" class="galaxy-action flex-1" @click="goToSlotMoon">
                  <Moon class="mr-2 h-4 w-4" />{{ t('galaxyMap.goToMoon') }}
                </Button>
              </div>
            </template>
            <div v-else class="galaxy-empty">{{ t('galaxyMap.selectHint') }}</div>
          </template>

          <template v-else-if="mapView === 'region'">
            <template v-if="selectedSystem">
              <div class="galaxy-chiprow">
                <span class="galaxy-chip">{{ t(`galaxy.economy.${selectedSystem.economy}`) }}</span>
                <span class="galaxy-chip">{{ t('galaxyMap.danger') }} {{ selectedSystem.danger }}</span>
                <span class="galaxy-chip">{{ t('galaxyMap.wealth') }} {{ selectedSystem.wealth }}</span>
                <span v-if="selectedSystem.hasStation" class="galaxy-chip">{{ t('galaxyMap.station') }}</span>
                <span class="galaxy-chip" :class="{ 'is-ok': selectedSystemScan }">{{ selectedSystemScan ? t('galaxyMap.scanned') : t('galaxyMap.unscanned') }}</span>
              </div>

              <div v-if="selectedGate" class="galaxy-row">
                <span>{{ t('galaxyMap.gate') }}</span>
                <span class="text-right">{{ selectedGate.owner === 'neutral' ? t('galaxyMap.neutral') : selectedGate.owner }} · {{ selectedGate.toll }}</span>
              </div>

              <div v-if="selectedSignal" class="galaxy-signal">
                <div class="galaxy-signal-head">
                  <span>{{ t('galaxyMap.signal') }} · {{ signalKindLabel(selectedSignal.kind) }}</span>
                </div>

                <Button
                  v-if="selectedSignal.kind === 'wormhole'"
                  size="sm"
                  variant="outline"
                  @click="handleSignal"
                >
                  {{ t('galaxyMap.warp') }}
                </Button>
                <Button
                  v-else-if="selectedSignal.kind === 'derelict' || selectedSignal.kind === 'ruin'"
                  size="sm"
                  variant="outline"
                  :disabled="signalClaimed"
                  @click="handleSignal"
                >
                  {{ signalClaimed ? t('galaxyMap.cleared') : t('galaxyMap.collect') }}
                </Button>

                <div v-else-if="selectedSignal.kind === 'tradingPost' && selectedSignal.goods" class="galaxy-trades">
                  <div v-for="(good, index) in selectedSignal.goods" :key="index" class="galaxy-trade-row">
                    <span class="flex items-center gap-1">
                      <FactoryIcon :id="good.material" size="sm" />
                      {{ good.amount.toLocaleString() }}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      class="h-6 px-2 text-[10px]"
                      :disabled="isTradeSold(index)"
                      @click="handleTrade(index)"
                    >
                      {{ isTradeSold(index) ? t('galaxyMap.soldOut') : t('galaxyMap.buyForDarkMatter', { price: good.price }) }}
                    </Button>
                  </div>
                </div>

                <div v-else-if="selectedSignal.kind === 'lair'" class="galaxy-trade-row">
                  <span>{{ t('galaxyMap.lairPower', { power: selectedSignal.lairPower ?? 0 }) }}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    :disabled="lairCleared"
                    @click="handleLair"
                  >
                    {{ lairCleared ? t('galaxyMap.cleared') : t('galaxyMap.challenge') }}
                  </Button>
                </div>
              </div>

              <div class="galaxy-actions">
                <Button class="galaxy-action flex-1" @click="enterSelectedSystem">
                  <Navigation class="mr-2 h-4 w-4" />{{ t('galaxyMap.enterSystem') }}
                </Button>
                <Button variant="outline" class="galaxy-action" :disabled="scanInFlight" @click="scanSelectedSystem">
                  <Radar class="mr-2 h-4 w-4" />{{ t('galaxyMap.scan') }}
                </Button>
              </div>

              <div v-if="renameOpen" class="galaxy-rename-row">
                <Input
                  v-model="renameDraft"
                  :maxlength="24"
                  :placeholder="t('galaxyMap.renamePlaceholder')"
                  class="h-8"
                  @keydown.enter="renameSelectedSystem"
                />
                <Button size="sm" variant="outline" @click="renameSelectedSystem">{{ t('galaxyMap.rename') }}</Button>
              </div>
            </template>
            <div v-else class="galaxy-empty">{{ t('galaxyMap.selectSystemHint') }}</div>
          </template>

          <template v-else>
            <template v-if="selectedRegionInfo">
              <div class="galaxy-chiprow">
                <span class="galaxy-chip">{{ t('galaxyMap.systems') }} {{ selectedRegionInfo.systems.length }}</span>
                <span class="galaxy-chip">{{ t('galaxyMap.scannedSystems') }} {{ selectedRegionScanned }}</span>
              </div>
              <Button class="galaxy-action w-full" @click="enterSelectedRegion">
                <Navigation class="mr-2 h-4 w-4" />{{ t('galaxyMap.enterRegion') }}
              </Button>
            </template>
            <div v-else class="galaxy-empty">{{ t('galaxyMap.selectHint') }}</div>
          </template>
        </div>
      </aside>
    </Transition>
  </div>
</template>
<script setup lang="ts">
  import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { useGameStore } from '@/stores/gameStore'
  import { useUniverseStore } from '@/stores/universeStore'
  import { useNetStore } from '@/stores/netStore'
  import { useUiStore } from '@/stores/uiStore'
  import { useI18n } from '@/composables/useI18n'
  import { Button } from '@/components/ui/button'
  import { Input } from '@/components/ui/input'
  import FactoryIcon from '@/components/factory/FactoryIcon.vue'
  import Galaxy25DMap from '@/components/galaxy/Galaxy25DMap.vue'
  import type { GalaxyMapSlot, GalaxyMapView } from '@/components/galaxy/types'
  import { DEFAULT_LAYOUT_SEED, GALAXY_CONFIG, regionOfGalaxy } from '@/config/galaxyConfig'
  import { buildCycleLayout } from '@/logic/galaxyGen'
  import { generateGalaxyName, generateRegionName, generateStellarName } from '@/logic/nameGenerator'
  import { buildGateInfos } from '@/logic/gateLogic'
  import { signalOf } from '@/logic/signalLogic'
  import * as gameLogic from '@/logic/gameLogic'
  import type { Planet } from '@/types/game'
  import type { StarSystem } from '@/types/galaxy'
  import { dispatchCommand } from '@/core/runtime'
  import { toast } from 'vue-sonner'
  import {
    ArrowLeft,
    Globe,
    Home,
    Maximize2,
    Minus,
    Moon,
    Navigation,
    Orbit,
    Pencil,
    Plus,
    Radar,
    X
  } from 'lucide-vue-next'

  const gameStore = useGameStore()
  const universeStore = useUniverseStore()
  const netStore = useNetStore()
  const ui = useUiStore()
  const router = useRouter()
  const route = useRoute()
  const { t } = useI18n()

  const mapRef = ref<InstanceType<typeof Galaxy25DMap> | null>(null)
  const mapView = ref<GalaxyMapView>(ui.galaxyView)
  watch(() => ui.galaxyView, value => {
    if (mapView.value !== value) mapView.value = value
  })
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
  const layout = computed(() => buildCycleLayout(DEFAULT_LAYOUT_SEED, currentCycle.value))
  const currentRegion = computed(() => regionOfGalaxy(currentGalaxy.value))
  const currentRegionLayout = computed(() => layout.value.regions.find(region => region.region === currentRegion.value))
  const currentSystemId = computed(() => `${currentCycle.value}:${currentRegion.value}:${currentSystem.value}`)
  const currentStar = computed(() => currentRegionLayout.value?.systems.find(system => system.index === currentSystem.value))
  const currentRegionName = computed(() => (currentRegionLayout.value ? regionName(currentRegionLayout.value) : ''))

  const systemSlots = computed<GalaxyMapSlot[]>(() => getSystemPlanets(currentGalaxy.value, currentSystem.value))
  const selectedSlot = computed(() => systemSlots.value.find(slot => slot.position === selectedSlotPosition.value) ?? null)
  const slotIsUnknown = computed(
    () => !!selectedSlot.value?.planet && !isOwnPlanet(selectedSlot.value.planet) && !systemScan.value
  )
  const slotDisplayName = computed(() => {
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
  const selectedSystemName = computed(() => (selectedSystem.value ? systemName(selectedSystem.value) : ''))
  const selectedSystemScan = computed(() =>
    selectedSystem.value ? gameStore.player.discoveredSystems?.[selectedSystem.value.id] : undefined
  )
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
    const positions = gameLogic.generateSystemPositions(galaxy, system)
    return positions.map(pos => {
      const key = gameLogic.generatePositionKey(galaxy, system, pos.position)
      const planet =
        gameStore.player.planets.find(
          item => item.position.galaxy === galaxy && item.position.system === system && item.position.position === pos.position
        ) ||
        universeStore.planets[key] ||
        null
      return { position: pos.position, planet, moon: null }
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
    router.push('/overview')
  }

  const setView = (view: GalaxyMapView): void => {
    focusKind.value = null
    if (view === 'galaxy') {
      selectedRegion.value = currentRegion.value
    }
    if (view === 'region') {
      selectedSystemId.value = currentSystemId.value
    }
    if (view === 'system' && selectedSlotPosition.value === null) {
      selectedSlotPosition.value = systemSlots.value.find(slot => slot.planet)?.position ?? 1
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
      selectedSlotPosition.value = systemSlots.value.find(slot => slot.planet)?.position ?? selectedSlotPosition.value ?? 1
    }
  })

  onBeforeUnmount(() => {
    if (scanInFlightTimer) window.clearTimeout(scanInFlightTimer)
    if (signalClock) window.clearInterval(signalClock)
    window.removeEventListener('keydown', handleKeydown)
  })
</script>

<style scoped>
  .galaxy-view {
    --galaxy-panel-bg: color-mix(in srgb, var(--surface-solid) 74%, transparent);
    --galaxy-panel-border: color-mix(in srgb, var(--line) 82%, transparent);
    isolation: isolate;
    color: var(--text-1);
  }

  .galaxy-ambient {
    position: absolute;
    inset: 0;
    z-index: 0;
    overflow: hidden;
    background:
      radial-gradient(1100px 760px at 12% 8%, color-mix(in oklab, var(--primary) 18%, transparent), transparent 64%),
      radial-gradient(900px 660px at 88% 92%, color-mix(in oklab, #f7bb83 14%, transparent), transparent 62%),
      linear-gradient(
        180deg,
        color-mix(in srgb, var(--window-solid) 68%, transparent),
        color-mix(in srgb, var(--window-solid) 42%, transparent) 48%,
        color-mix(in srgb, var(--window-solid) 78%, transparent)
      );
  }

  html[data-theme='light'] .galaxy-ambient {
    background:
      radial-gradient(1100px 760px at 12% 6%, color-mix(in oklab, var(--primary) 22%, transparent), transparent 64%),
      radial-gradient(900px 660px at 88% 94%, color-mix(in oklab, #f7bb83 16%, transparent), transparent 62%),
      linear-gradient(
        180deg,
        color-mix(in srgb, #e8f1fc 72%, transparent),
        color-mix(in srgb, #f3f7fc 46%, transparent) 48%,
        color-mix(in srgb, #e7eef8 78%, transparent)
      );
  }

  html[data-plugin-bg='image'] .galaxy-ambient,
  html[data-plugin-bg='slideshow'] .galaxy-ambient {
    -webkit-backdrop-filter: blur(18px) saturate(1.08);
    backdrop-filter: blur(18px) saturate(1.08);
  }

  .galaxy-aurora {
    position: absolute;
    border-radius: 9999px;
    pointer-events: none;
    opacity: 0.65;
    will-change: transform;
  }

  .galaxy-aurora--primary {
    top: -18%;
    left: -10%;
    width: 34rem;
    height: 34rem;
    background: radial-gradient(circle, color-mix(in oklab, var(--primary) 22%, transparent), transparent 70%);
    animation: galaxy-drift 20s ease-in-out infinite alternate;
  }

  .galaxy-aurora--warm {
    right: -12%;
    bottom: 2%;
    width: 28rem;
    height: 28rem;
    background: radial-gradient(circle, color-mix(in oklab, #f7bb83 18%, transparent), transparent 70%);
    animation: galaxy-drift 26s ease-in-out -7s infinite alternate-reverse;
  }

  .galaxy-grid {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(to right, color-mix(in srgb, var(--text-1) 7%, transparent) 1px, transparent 1px),
      linear-gradient(to bottom, color-mix(in srgb, var(--text-1) 7%, transparent) 1px, transparent 1px);
    background-size: 64px 64px;
    -webkit-mask-image: radial-gradient(ellipse 72% 68% at 50% 46%, #000 20%, transparent 80%);
    mask-image: radial-gradient(ellipse 72% 68% at 50% 46%, #000 20%, transparent 80%);
    opacity: 0.5;
  }

  .galaxy-vignette {
    position: absolute;
    inset: 0;
    background: radial-gradient(ellipse at 50% 46%, transparent 34%, color-mix(in srgb, var(--window-solid) 40%, transparent) 100%);
  }

  .galaxy-map {
    position: absolute;
    inset: 0;
    z-index: 1;
  }

  .galaxy-topbar {
    position: absolute;
    inset: 0 0 auto;
    z-index: 20;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: start;
    gap: 16px;
    padding: 18px 22px;
    pointer-events: none;
  }

  .galaxy-brand,
  .galaxy-switch,
  .galaxy-controls {
    pointer-events: auto;
  }

  .galaxy-brand {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 11px;
  }

  .galaxy-kicker {
    color: var(--text-3);
    font-family: var(--font-ui);
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.22em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .galaxy-coords {
    margin-top: 2px;
    color: var(--text-3);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 10px;
    line-height: 1.3;
  }

  .galaxy-icon-btn {
    display: inline-flex;
    width: 34px;
    height: 34px;
    flex: none;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--galaxy-panel-border);
    border-radius: 9px;
    background: color-mix(in srgb, var(--surface-solid) 58%, transparent);
    color: var(--text-2);
    box-shadow: 0 8px 24px -18px rgba(0, 0, 0, 0.65);
    -webkit-backdrop-filter: blur(14px) saturate(1.08);
    backdrop-filter: blur(14px) saturate(1.08);
    transition: background-color 150ms var(--ease), color 150ms var(--ease), border-color 150ms var(--ease);
  }

  .galaxy-icon-btn:hover {
    border-color: color-mix(in srgb, var(--accent) 38%, var(--line));
    background: color-mix(in srgb, var(--surface-solid) 80%, transparent);
    color: var(--text-1);
  }

  .galaxy-icon-btn--compact {
    width: 26px;
    height: 26px;
    border-radius: 7px;
  }

  .galaxy-switch {
    display: flex;
    align-items: center;
    gap: 2px;
    justify-self: center;
    padding: 3px;
    border: 1px solid var(--galaxy-panel-border);
    border-radius: 999px;
    background: color-mix(in srgb, var(--surface-solid) 54%, transparent);
    box-shadow: 0 12px 34px -22px rgba(0, 0, 0, 0.7);
    -webkit-backdrop-filter: blur(16px) saturate(1.1);
    backdrop-filter: blur(16px) saturate(1.1);
  }

  .galaxy-tab {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border-radius: 999px;
    padding: 7px 12px;
    color: var(--text-2);
    font-size: 11px;
    font-weight: 600;
    transition: background-color 150ms var(--ease), color 150ms var(--ease), box-shadow 150ms var(--ease);
  }

  .galaxy-tab:hover {
    background: color-mix(in srgb, var(--surface-solid) 36%, transparent);
    color: var(--text-1);
  }

  .galaxy-tab.is-active {
    background: var(--accent);
    color: var(--on-accent);
    box-shadow: 0 6px 16px -10px color-mix(in srgb, var(--accent) 70%, transparent);
  }

  .galaxy-controls {
    display: flex;
    align-items: center;
    justify-self: end;
    gap: 5px;
  }

  .galaxy-control-divider {
    width: 1px;
    height: 18px;
    margin: 0 2px;
    background: var(--galaxy-panel-border);
  }

  .galaxy-legend {
    position: absolute;
    bottom: 18px;
    left: 22px;
    z-index: 20;
    display: flex;
    align-items: center;
    gap: 13px;
    padding: 7px 10px;
    border: 1px solid var(--galaxy-panel-border);
    border-radius: 999px;
    background: color-mix(in srgb, var(--surface-solid) 50%, transparent);
    color: var(--text-3);
    font-size: 10px;
    -webkit-backdrop-filter: blur(14px) saturate(1.08);
    backdrop-filter: blur(14px) saturate(1.08);
  }

  .galaxy-legend-item {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
  }

  .galaxy-legend-dot {
    width: 5px;
    height: 5px;
    border-radius: 999px;
  }

  .galaxy-legend-dot--own {
    background: #60a5fa;
  }

  .galaxy-legend-dot--signal {
    background: var(--warn);
  }

  .galaxy-legend-dot--scanned {
    background: #67e8f9;
  }

  .galaxy-panel {
    position: absolute;
    top: 86px;
    right: 18px;
    z-index: 30;
    display: flex;
    width: min(360px, calc(100vw - 36px));
    max-height: calc(100vh - 120px);
    flex-direction: column;
    overflow: hidden;
    border: 1px solid var(--galaxy-panel-border);
    border-radius: 16px;
    background: var(--galaxy-panel-bg);
    box-shadow: 0 28px 80px -30px rgba(0, 0, 0, 0.7);
    -webkit-backdrop-filter: blur(22px) saturate(1.12);
    backdrop-filter: blur(22px) saturate(1.12);
  }

  .galaxy-panel-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    padding: 14px 16px;
    border-bottom: 1px solid var(--galaxy-panel-border);
  }

  .galaxy-panel-title {
    overflow: hidden;
    color: var(--text-1);
    font-size: 15px;
    font-weight: 650;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .galaxy-panel-sub {
    margin-top: 3px;
    color: var(--text-3);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 10px;
    line-height: 1.35;
  }

  .galaxy-panel-tools {
    display: flex;
    flex: none;
    align-items: center;
    gap: 5px;
  }

  .galaxy-panel-body {
    display: flex;
    min-height: 0;
    flex-direction: column;
    gap: 12px;
    overflow-y: auto;
    padding: 14px 16px 16px;
  }

  .galaxy-chiprow {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .galaxy-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    border: 1px solid var(--galaxy-panel-border);
    border-radius: 999px;
    padding: 3px 7px;
    background: color-mix(in srgb, var(--surface-2) 52%, transparent);
    color: var(--text-2);
    font-size: 10px;
    line-height: 1.3;
  }

  .galaxy-chip.is-ok {
    border-color: color-mix(in srgb, var(--success) 32%, var(--line));
    color: var(--success);
  }

  .galaxy-chip-dot {
    width: 5px;
    height: 5px;
    border-radius: 999px;
    background: var(--text-3);
  }

  .galaxy-chip-dot.is-ok {
    background: var(--success);
  }

  .galaxy-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .galaxy-action {
    min-height: 32px;
  }

  .galaxy-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    border-top: 1px solid var(--galaxy-panel-border);
    padding-top: 9px;
    color: var(--text-2);
    font-size: 11px;
  }

  .galaxy-signal {
    display: flex;
    flex-direction: column;
    gap: 8px;
    border: 1px solid var(--galaxy-panel-border);
    border-radius: 10px;
    padding: 10px;
    background: color-mix(in srgb, var(--surface-2) 42%, transparent);
  }

  .galaxy-signal-head {
    color: var(--text-1);
    font-size: 11px;
    font-weight: 650;
  }

  .galaxy-trades {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .galaxy-trade-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
    color: var(--text-2);
    font-size: 10px;
  }

  .galaxy-rename-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .galaxy-empty {
    padding: 8px 0;
    color: var(--text-3);
    font-size: 12px;
  }

  .galaxy-panel-enter-active,
  .galaxy-panel-leave-active {
    transition:
      opacity 0.36s ease,
      transform 0.42s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .galaxy-panel-enter-from,
  .galaxy-panel-leave-to {
    opacity: 0;
    transform: translateX(22px) scale(0.985);
  }

  @keyframes galaxy-drift {
    from {
      transform: translate3d(-2%, -1%, 0) scale(1);
    }
    to {
      transform: translate3d(3%, 2%, 0) scale(1.06);
    }
  }

  @media (max-width: 720px) {
    .galaxy-topbar {
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 8px;
      padding: 12px;
    }

    .galaxy-switch {
      grid-column: 1 / -1;
      grid-row: 2;
      justify-self: center;
      margin-top: 2px;
    }

    .galaxy-kicker {
      display: none;
    }

    .galaxy-coords {
      max-width: 42vw;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .galaxy-panel {
      inset: auto 12px 12px;
      width: auto;
      max-height: 58vh;
      border-radius: 16px;
    }

    .galaxy-legend {
      display: none;
    }

    .galaxy-panel-enter-from,
    .galaxy-panel-leave-to {
      transform: translateY(20px) scale(0.985);
    }
  }

  @media (max-width: 460px) {
    .galaxy-tab {
      padding: 7px 9px;
    }

    .galaxy-tab-label {
      display: none;
    }

    .galaxy-panel-body {
      padding: 12px 14px 14px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .galaxy-aurora {
      animation: none;
    }
  }
</style>