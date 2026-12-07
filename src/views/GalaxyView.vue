<template>
  <div class="galaxy-view absolute inset-0 overflow-hidden" @contextmenu.prevent="closeFocus">
    <div class="galaxy-ambient pointer-events-none" aria-hidden="true">
      <span class="galaxy-aurora galaxy-aurora--primary" />
      <span class="galaxy-aurora galaxy-aurora--warm" />
      <span class="galaxy-grid" />
      <span class="galaxy-scanlines" />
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
          title="返回上一页"
          aria-label="返回上一页"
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

    <aside
      v-if="mapView === 'system'"
      class="galaxy-roster"
      :aria-label="t('galaxyResources.orbitIndex')"
    >
      <div class="galaxy-roster-head">
        <div>
          <div class="galaxy-kicker">{{ t('galaxyResources.orbitIndex') }}</div>
          <div class="galaxy-roster-title">{{ selectedSystemName }}</div>
        </div>
        <span class="galaxy-roster-count">{{ occupiedSlots }}/{{ systemSlots.length }}</span>
      </div>

      <div class="galaxy-roster-list">
        <button
          v-for="entry in rosterEntries"
          :key="entry.slot.position"
          type="button"
          class="galaxy-roster-item"
          :class="{
            'is-active': focusKind === 'planet' && selectedSlotPosition === entry.slot.position,
            'is-empty': !entry.slot.planet
          }"
          :aria-pressed="focusKind === 'planet' && selectedSlotPosition === entry.slot.position"
          :aria-label="`${entry.name} · ${entry.meta}`"
          @click="onSelectSlot(entry.slot)"
        >
          <PlanetOrb
            v-if="entry.visual"
            :visual="entry.visual"
            size="xs"
            :selected="focusKind === 'planet' && selectedSlotPosition === entry.slot.position"
          />
          <span v-else class="galaxy-roster-placeholder" aria-hidden="true">
            {{ entry.slot.planet ? '?' : '·' }}
          </span>
          <span class="galaxy-roster-copy">
            <span class="galaxy-roster-name">{{ entry.name }}</span>
            <span class="galaxy-roster-meta">{{ entry.meta }}</span>
          </span>
          <span class="galaxy-roster-resource" :style="{ '--resource-color': entry.traitColor }">
            {{ entry.traitLabel }}
          </span>
        </button>
      </div>
    </aside>

    <div class="galaxy-legend">
      <span class="galaxy-legend-item"><i class="galaxy-legend-dot galaxy-legend-dot--own" />{{ t('galaxyMap.legendOwn') }}</span>
      <span class="galaxy-legend-item"><i class="galaxy-legend-dot galaxy-legend-dot--signal" />{{ t('galaxyMap.signal') }}</span>
      <span class="galaxy-legend-item"><i class="galaxy-legend-dot galaxy-legend-dot--scanned" />{{ t('galaxyMap.legendScanned') }}</span>
      <span class="galaxy-legend-divider" aria-hidden="true" />
      <span class="galaxy-legend-resources">
        <span v-for="meta in resourceLegend" :key="meta.key" class="galaxy-legend-item">
          <i class="galaxy-legend-dot" :style="{ background: meta.color }" />{{ t(meta.labelKey) }}
        </span>
      </span>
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
              <div class="galaxy-dossier" :class="{ 'is-locked': !selectedPlanetVisual }">
                <div class="galaxy-dossier-art">
                  <PlanetOrb
                    v-if="selectedPlanetVisual"
                    :visual="selectedPlanetVisual"
                    size="lg"
                    class="galaxy-dossier-orb"
                    :selected="true"
                    :ring="selectedPlanetVisual.id === 'ringed-relic'"
                  />
                  <div v-else class="galaxy-dossier-unknown" aria-hidden="true">
                    {{ selectedSlot.planet ? '?' : '·' }}
                  </div>
                  <span class="galaxy-dossier-reticle" aria-hidden="true" />
                  <span class="galaxy-dossier-orbit">ORBIT {{ String(selectedSlot.position).padStart(2, '0') }}</span>
                </div>

                <div class="galaxy-dossier-copy">
                  <div class="galaxy-dossier-kicker">
                    {{ selectedPlanetVisual?.biome ?? t('galaxyResources.encrypted') }}
                  </div>
                  <div class="galaxy-dossier-title">
                    {{ selectedPlanetVisual?.label ?? (selectedSlot.planet ? t('galaxyResources.unknownPlanet') : t('galaxyResources.emptyOrbit')) }}
                  </div>
                  <p class="galaxy-dossier-desc">
                    {{ selectedPlanetVisual?.description ?? t('galaxyResources.scanToReveal') }}
                  </p>
                  <div v-if="selectedPlanetVisual" class="galaxy-dossier-tags">
                    <span
                      v-for="trait in selectedPlanetTraits.slice(0, 2)"
                      :key="trait.key"
                      class="galaxy-resource-tag"
                      :style="{ '--resource-color': resourceColor(trait.key) }"
                    >
                      <i aria-hidden="true" />{{ resourceLabel(trait.key, true) }}
                    </span>
                  </div>
                </div>
              </div>

              <section v-if="selectedSlot.planet" class="galaxy-resource-panel" :class="{ 'is-locked': !selectedPlanetVisual }">
                <div class="galaxy-resource-head">
                  <span>{{ t('galaxyResources.spectrum') }}</span>
                  <span class="galaxy-resource-head-note">
                    {{ selectedPlanetVisual ? t('galaxyResources.dominant') : t('galaxyResources.encrypted') }}
                  </span>
                </div>
                <div v-if="selectedPlanetVisual" class="galaxy-resource-list">
                  <div v-for="trait in selectedPlanetTraits" :key="trait.key" class="galaxy-resource-row">
                    <span class="galaxy-resource-label">
                      <i :style="{ background: resourceColor(trait.key) }" aria-hidden="true" />
                      {{ resourceLabel(trait.key) }}
                    </span>
                    <span class="galaxy-resource-track" aria-hidden="true">
                      <i :style="{ width: `${trait.value}%`, background: resourceColor(trait.key) }" />
                    </span>
                    <span class="galaxy-resource-value">{{ trait.value }}</span>
                  </div>
                </div>
                <p v-else class="galaxy-resource-locked">{{ t('galaxyResources.scanToReveal') }}</p>
              </section>

              <div v-if="selectedPlanetProfile && selectedPlanetVisual" class="galaxy-profile-row">
                <span>{{ t('galaxyMap.danger') }} {{ t(`galaxy.hazard.${selectedPlanetProfile.hazard}`) }}</span>
                <span>{{ selectedPlanetProfile.orbitDistance }} AU</span>
                <span>{{ selectedPlanetVisual.biome }}</span>
              </div>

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
              <div v-if="selectedSystemVisual" class="galaxy-dossier galaxy-dossier--compact">
                <PlanetOrb :visual="selectedSystemVisual" size="md" />
                <div class="galaxy-dossier-copy">
                  <div class="galaxy-dossier-kicker">{{ selectedSystemVisual.biome }}</div>
                  <div class="galaxy-dossier-title">{{ selectedSystemName }}</div>
                  <p class="galaxy-dossier-desc">{{ selectedSystemVisual.description }}</p>
                </div>
              </div>
              <div v-else class="galaxy-dossier galaxy-dossier--compact is-locked">
                <div class="galaxy-dossier-unknown galaxy-dossier-unknown--compact" aria-hidden="true">?</div>
                <div class="galaxy-dossier-copy">
                  <div class="galaxy-dossier-kicker">{{ t('galaxyResources.encrypted') }}</div>
                  <div class="galaxy-dossier-title">{{ selectedSystemName }}</div>
                  <p class="galaxy-dossier-desc">{{ t('galaxyResources.scanToReveal') }}</p>
                </div>
              </div>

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
              <div v-if="selectedRegionVisual" class="galaxy-dossier galaxy-dossier--compact">
                <PlanetOrb :visual="selectedRegionVisual" size="md" />
                <div class="galaxy-dossier-copy">
                  <div class="galaxy-dossier-kicker">{{ selectedRegionVisual.biome }}</div>
                  <div class="galaxy-dossier-title">{{ regionName(selectedRegionInfo) }}</div>
                  <p class="galaxy-dossier-desc">{{ selectedRegionVisual.description }}</p>
                </div>
              </div>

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
  import PlanetOrb from '@/components/galaxy/PlanetOrb.vue'
  import type { GalaxyMapSlot, GalaxyMapView } from '@/components/galaxy/types'
  import {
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
  const homePlanetId = computed(() => gameStore.player.planets[0]?.id ?? null)
  const layout = computed(() => buildCycleLayout(DEFAULT_LAYOUT_SEED, currentCycle.value))
  const currentRegion = computed(() => regionOfGalaxy(currentGalaxy.value))
  const currentRegionLayout = computed(() => layout.value.regions.find(region => region.region === currentRegion.value))
  const currentSystemId = computed(() => `${currentCycle.value}:${currentRegion.value}:${currentSystem.value}`)
  const homeSystemId = computed(() => {
    const home = gameStore.player.planets[0]
    return home
      ? `${currentCycle.value}:${regionOfGalaxy(home.position.galaxy)}:${home.position.system}`
      : null
  })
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
      const visual = revealed && planet ? visualForPlanet(planet, homePlanetId.value) : null
      const primary = primaryTrait(visual)
      return {
        slot,
        visual,
        name: !planet
          ? t('galaxyResources.emptyOrbit')
          : revealed
            ? planet.name
            : t('galaxyResources.unknownPlanet'),
        meta: `${t('galaxyMap.orbit')} ${String(slot.position).padStart(2, '0')}`,
        traitLabel: !planet
          ? '—'
          : primary
            ? resourceLabel(primary.key, true)
            : t('galaxyResources.encrypted'),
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

  .galaxy-scanlines {
    position: absolute;
    inset: 0;
    background: repeating-linear-gradient(
      0deg,
      color-mix(in srgb, var(--text-1) 4%, transparent) 0,
      color-mix(in srgb, var(--text-1) 4%, transparent) 1px,
      transparent 1px,
      transparent 4px
    );
    opacity: 0.5;
    -webkit-mask-image: linear-gradient(180deg, transparent, #000 18%, #000 82%, transparent);
    mask-image: linear-gradient(180deg, transparent, #000 18%, #000 82%, transparent);
    animation: galaxy-scan-drift 16s linear infinite;
    pointer-events: none;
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

  .galaxy-roster {
    position: absolute;
    top: 92px;
    left: 18px;
    z-index: 20;
    display: flex;
    width: 226px;
    max-height: calc(100vh - 240px);
    flex-direction: column;
    overflow: hidden;
    border: 1px solid var(--galaxy-panel-border);
    border-radius: 15px;
    background: color-mix(in srgb, var(--surface-solid) 54%, transparent);
    box-shadow: 0 24px 60px -34px rgba(0, 0, 0, 0.72);
    -webkit-backdrop-filter: blur(20px) saturate(1.12);
    backdrop-filter: blur(20px) saturate(1.12);
  }

  .galaxy-roster-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    padding: 12px 13px 10px;
    border-bottom: 1px solid var(--galaxy-panel-border);
  }

  .galaxy-roster-title {
    overflow: hidden;
    max-width: 150px;
    margin-top: 2px;
    color: var(--text-1);
    font-size: 12px;
    font-weight: 650;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .galaxy-roster-count {
    flex: none;
    border: 1px solid color-mix(in srgb, var(--accent) 32%, var(--line));
    border-radius: 999px;
    padding: 2px 6px;
    color: var(--accent);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 9px;
  }

  .galaxy-roster-list {
    display: flex;
    min-height: 0;
    flex-direction: column;
    gap: 2px;
    overflow-y: auto;
    padding: 6px;
    scrollbar-width: thin;
  }

  .galaxy-roster-item {
    display: grid;
    width: 100%;
    grid-template-columns: 28px minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    border: 1px solid transparent;
    border-radius: 10px;
    padding: 5px 6px;
    color: var(--text-2);
    text-align: left;
    transition: background-color 150ms var(--ease), border-color 150ms var(--ease), color 150ms var(--ease);
  }

  .galaxy-roster-item:hover {
    background: color-mix(in srgb, var(--surface-2) 52%, transparent);
    color: var(--text-1);
  }

  .galaxy-roster-item.is-active {
    border-color: color-mix(in srgb, var(--accent) 40%, var(--line));
    background:
      linear-gradient(90deg, color-mix(in srgb, var(--accent) 13%, transparent), transparent 80%),
      color-mix(in srgb, var(--surface-2) 46%, transparent);
    color: var(--text-1);
  }

  .galaxy-roster-item.is-empty {
    opacity: 0.68;
  }

  .galaxy-roster-placeholder {
    display: grid;
    width: 28px;
    height: 28px;
    place-items: center;
    border: 1px dashed color-mix(in srgb, var(--text-3) 58%, transparent);
    border-radius: 50%;
    color: var(--text-3);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11px;
    background: color-mix(in srgb, var(--surface-2) 32%, transparent);
  }

  .galaxy-roster-copy {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 1px;
  }

  .galaxy-roster-name {
    overflow: hidden;
    font-size: 11px;
    font-weight: 600;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .galaxy-roster-meta {
    color: var(--text-3);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 8px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .galaxy-roster-resource {
    max-width: 58px;
    overflow: hidden;
    color: var(--resource-color);
    font-size: 8px;
    font-weight: 650;
    line-height: 1.2;
    text-align: right;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  html[data-theme='light'] .galaxy-roster-resource,
  html[data-theme='light'] .galaxy-resource-tag {
    color: color-mix(in oklab, var(--resource-color) 58%, var(--text-1));
  }

  html[data-theme='light'] .galaxy-resource-tag {
    border-color: color-mix(in oklab, var(--resource-color) 44%, var(--line));
  }

  .galaxy-legend {
    position: absolute;
    bottom: 18px;
    left: 22px;
    z-index: 20;
    display: flex;
    max-width: min(920px, calc(100vw - 44px));
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
    padding: 7px 11px;
    border: 1px solid var(--galaxy-panel-border);
    border-radius: 14px;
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

  .galaxy-legend-resources {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px 10px;
  }

  .galaxy-legend-divider {
    width: 1px;
    height: 11px;
    background: var(--galaxy-panel-border);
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
    top: 88px;
    right: 18px;
    z-index: 30;
    display: flex;
    width: min(386px, calc(100vw - 36px));
    max-height: calc(100vh - 118px);
    flex-direction: column;
    overflow: hidden;
    border: 1px solid var(--galaxy-panel-border);
    border-radius: 18px;
    background: var(--galaxy-panel-bg);
    box-shadow:
      0 32px 90px -34px rgba(0, 0, 0, 0.78),
      inset 0 1px 0 color-mix(in srgb, var(--text-inverse, #fff) 8%, transparent);
    -webkit-backdrop-filter: blur(22px) saturate(1.12);
    backdrop-filter: blur(22px) saturate(1.12);
  }

  .galaxy-panel::before {
    position: absolute;
    z-index: 2;
    top: 0;
    right: 14%;
    left: 14%;
    height: 1px;
    background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--accent) 78%, transparent), transparent);
    content: '';
    pointer-events: none;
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

  .galaxy-dossier {
    position: relative;
    display: grid;
    grid-template-columns: 112px minmax(0, 1fr);
    align-items: center;
    gap: 14px;
    overflow: hidden;
    border: 1px solid color-mix(in srgb, var(--accent) 20%, var(--galaxy-panel-border));
    border-radius: 14px;
    padding: 12px;
    background:
      radial-gradient(circle at 20% 18%, color-mix(in srgb, var(--accent) 14%, transparent), transparent 52%),
      radial-gradient(circle at 88% 92%, color-mix(in srgb, #f7bb83 9%, transparent), transparent 58%),
      color-mix(in srgb, var(--surface-2) 46%, transparent);
  }

  .galaxy-dossier::after {
    position: absolute;
    inset: 0;
    background: repeating-linear-gradient(
      0deg,
      color-mix(in srgb, var(--text-1) 3%, transparent) 0,
      color-mix(in srgb, var(--text-1) 3%, transparent) 1px,
      transparent 1px,
      transparent 5px
    );
    opacity: 0.45;
    content: '';
    pointer-events: none;
  }

  .galaxy-dossier-art {
    position: relative;
    display: grid;
    width: 112px;
    height: 124px;
    place-items: center;
  }

  .galaxy-dossier-art :deep(.galaxy-dossier-orb) {
    width: 112px;
    height: 112px;
  }

  .galaxy-dossier-reticle {
    position: absolute;
    inset: 2px;
    border: 1px dashed color-mix(in srgb, var(--accent) 34%, transparent);
    border-radius: 50%;
    transform: scale(1.04) rotate(0deg);
    animation: galaxy-reticle-spin 24s linear infinite;
    pointer-events: none;
  }

  .galaxy-dossier-orbit {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    color: var(--text-3);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 8px;
    letter-spacing: 0.14em;
    text-align: center;
    text-transform: uppercase;
  }

  .galaxy-dossier-unknown {
    display: grid;
    width: 112px;
    height: 112px;
    place-items: center;
    border: 1px dashed color-mix(in srgb, var(--text-3) 46%, transparent);
    border-radius: 50%;
    background:
      radial-gradient(circle at 36% 30%, color-mix(in srgb, var(--text-3) 22%, transparent), transparent 34%),
      radial-gradient(circle at 50% 50%, color-mix(in srgb, var(--surface-2) 68%, transparent), #060b14 78%);
    color: color-mix(in srgb, var(--text-3) 76%, transparent);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 24px;
    box-shadow: inset -12px -10px 26px rgba(0, 0, 0, 0.42);
  }

  .galaxy-dossier-unknown--compact {
    width: 56px;
    height: 56px;
    font-size: 16px;
  }

  .galaxy-dossier.is-locked .galaxy-dossier-art {
    filter: saturate(0.4);
  }

  .galaxy-dossier-copy {
    position: relative;
    z-index: 1;
    min-width: 0;
  }

  .galaxy-dossier-kicker {
    color: var(--accent);
    font-size: 8px;
    font-weight: 700;
    letter-spacing: 0.16em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .galaxy-dossier-title {
    margin-top: 4px;
    overflow: hidden;
    color: var(--text-1);
    font-size: 17px;
    font-weight: 680;
    letter-spacing: -0.01em;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .galaxy-dossier-desc {
    display: -webkit-box;
    overflow: hidden;
    margin-top: 5px;
    color: var(--text-3);
    font-size: 10px;
    line-height: 1.45;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
  }

  .galaxy-dossier-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 7px;
  }

  .galaxy-resource-tag {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    border: 1px solid color-mix(in srgb, var(--resource-color) 40%, var(--line));
    border-radius: 999px;
    padding: 2px 5px;
    color: var(--resource-color);
    font-size: 8px;
    font-weight: 650;
    line-height: 1.2;
    white-space: nowrap;
  }

  .galaxy-resource-tag i {
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: var(--resource-color);
    box-shadow: 0 0 6px var(--resource-color);
  }

  .galaxy-dossier--compact {
    grid-template-columns: 64px minmax(0, 1fr);
    gap: 11px;
    padding: 9px 10px;
  }

  .galaxy-dossier--compact .galaxy-dossier-title {
    margin-top: 2px;
    font-size: 14px;
  }

  .galaxy-dossier--compact .galaxy-dossier-desc {
    margin-top: 3px;
    font-size: 9px;
    -webkit-line-clamp: 2;
  }

  .galaxy-resource-panel {
    border: 1px solid var(--galaxy-panel-border);
    border-radius: 12px;
    padding: 10px 11px;
    background:
      linear-gradient(180deg, color-mix(in srgb, var(--surface-2) 46%, transparent), transparent),
      color-mix(in srgb, var(--surface-solid) 28%, transparent);
  }

  .galaxy-resource-panel.is-locked {
    opacity: 0.76;
  }

  .galaxy-resource-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    color: var(--text-2);
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }

  .galaxy-resource-head-note {
    color: var(--accent);
    font-size: 8px;
    font-weight: 600;
    letter-spacing: 0.06em;
  }

  .galaxy-resource-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 8px;
  }

  .galaxy-resource-row {
    display: grid;
    grid-template-columns: 66px minmax(0, 1fr) 22px;
    align-items: center;
    gap: 8px;
    color: var(--text-2);
    font-size: 9px;
  }

  .galaxy-resource-label {
    display: inline-flex;
    min-width: 0;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
  }

  .galaxy-resource-label i {
    width: 5px;
    height: 5px;
    flex: none;
    border-radius: 50%;
    box-shadow: 0 0 7px currentColor;
  }

  .galaxy-resource-track {
    position: relative;
    display: block;
    height: 4px;
    overflow: hidden;
    border-radius: 999px;
    background: color-mix(in srgb, var(--text-3) 16%, transparent);
  }

  .galaxy-resource-track i {
    position: absolute;
    inset: 0 auto 0 0;
    border-radius: inherit;
    box-shadow: 0 0 10px currentColor;
    opacity: 0.92;
    transition: width 360ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .galaxy-resource-value {
    color: var(--text-1);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 9px;
    text-align: right;
  }

  .galaxy-resource-locked {
    margin-top: 7px;
    color: var(--text-3);
    font-size: 9px;
    line-height: 1.45;
  }

  .galaxy-profile-row {
    display: flex;
    flex-wrap: wrap;
    gap: 5px 10px;
    border-top: 1px solid var(--galaxy-panel-border);
    padding-top: 8px;
    color: var(--text-3);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 8px;
    letter-spacing: 0.04em;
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

  @keyframes galaxy-reticle-spin {
    to {
      transform: scale(1.04) rotate(360deg);
    }
  }

  @keyframes galaxy-scan-drift {
    from {
      background-position-y: 0;
    }
    to {
      background-position-y: 64px;
    }
  }

  @keyframes galaxy-drift {
    from {
      transform: translate3d(-2%, -1%, 0) scale(1);
    }
    to {
      transform: translate3d(3%, 2%, 0) scale(1.06);
    }
  }

  @media (max-width: 1180px) {
    .galaxy-roster {
      display: none;
    }
  }

  @media (max-width: 900px) {
    .galaxy-legend-resources,
    .galaxy-legend-divider {
      display: none;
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
      max-height: 64vh;
      border-radius: 16px;
    }

    .galaxy-panel-body {
      padding: 12px 14px 14px;
    }

    .galaxy-dossier {
      grid-template-columns: 96px minmax(0, 1fr);
      gap: 11px;
      padding: 10px;
    }

    .galaxy-dossier-art {
      width: 96px;
      height: 108px;
    }

    .galaxy-dossier-art :deep(.galaxy-dossier-orb) {
      width: 96px;
      height: 96px;
    }

    .galaxy-dossier-unknown {
      width: 96px;
      height: 96px;
      font-size: 20px;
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

    .galaxy-dossier {
      grid-template-columns: 76px minmax(0, 1fr);
      gap: 9px;
      padding: 9px;
    }

    .galaxy-dossier-art {
      width: 76px;
      height: 92px;
    }

    .galaxy-dossier-art :deep(.galaxy-dossier-orb) {
      width: 76px;
      height: 76px;
    }

    .galaxy-dossier-unknown {
      width: 76px;
      height: 76px;
      font-size: 18px;
    }

    .galaxy-dossier-title {
      font-size: 14px;
    }

    .galaxy-dossier-desc {
      -webkit-line-clamp: 2;
    }

    .galaxy-resource-row {
      grid-template-columns: 58px minmax(0, 1fr) 20px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .galaxy-aurora,
    .galaxy-scanlines,
    .galaxy-dossier-reticle {
      animation: none;
    }
  }
</style>