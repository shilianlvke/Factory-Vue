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
        <button
          v-if="netStore.isOnline"
          type="button"
          class="galaxy-icon-btn"
          :title="t('galaxyMap.locateSelf')"
          :aria-label="t('galaxyMap.locateSelf')"
          @click="locateSelf"
        >
          <Navigation class="h-4 w-4" />
        </button>
        <button
          v-if="netStore.isOnline"
          type="button"
          class="galaxy-icon-btn"
          :class="{ 'is-active': visitOpen }"
          :title="t('galaxyMap.visitTitle')"
          :aria-label="t('galaxyMap.visitTitle')"
          @click="visitOpen = !visitOpen"
        >
          <Ticket class="h-4 w-4" />
        </button>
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

    <section v-if="visitOpen" class="visit-panel" :aria-label="t('galaxyMap.visitTitle')">
      <div class="visit-panel-head">
        <span class="visit-panel-title">{{ t('galaxyMap.visitTitle') }}</span>
        <button type="button" class="visit-panel-close" :aria-label="t('galaxyMap.close')" @click="visitOpen = false">
          <X class="h-3.5 w-3.5" />
        </button>
      </div>
      <p class="visit-panel-hint">{{ t('galaxyMap.visitHint') }}</p>
      <div v-if="visitToken" class="visit-token-row">
        <code class="visit-token">{{ visitToken }}</code>
        <Button size="sm" variant="outline" @click="copyVisitToken">
          <Copy class="mr-1.5 h-3.5 w-3.5" />{{ t('galaxyMap.copy') }}
        </Button>
        <Button size="sm" variant="outline" @click="revokeVisitToken">
          <X class="mr-1.5 h-3.5 w-3.5" />{{ t('galaxyMap.visitRevoke') }}
        </Button>
      </div>
      <Button size="sm" variant="outline" :disabled="visitBusy" @click="issueVisit">
        <Share2 class="mr-1.5 h-3.5 w-3.5" />{{ t('galaxyMap.visitIssue') }}
      </Button>
      <div class="visit-divider" />
      <div class="visit-input-row">
        <input v-model="visitInput" class="visit-input" :placeholder="t('galaxyMap.visitPlaceholder')" @keyup.enter="useVisit" />
        <Button size="sm" :disabled="visitBusy" @click="useVisit">{{ t('galaxyMap.visitLocate') }}</Button>
      </div>
    </section>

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
            <div v-if="selectedBearing && mapView !== 'galaxy'" class="galaxy-panel-sub">
              {{ t('galaxyMap.stellarBearing') }} {{ selectedBearing }}
            </div>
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
                    {{ selectedSlot.solarBody ? t(selectedSlot.solarBody.nameKey) : selectedPlanetVisual?.label ?? (selectedSlot.planet ? t('galaxyResources.unknownPlanet') : t('galaxyResources.emptyOrbit')) }}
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

              <div v-if="selectedSlot.solarBody?.moonKeys?.length" class="galaxy-profile-row">
                <span>{{ t('solarSystem.moons') }}</span>
                <strong>{{ selectedSlot.solarBody.moonKeys.map(key => t(key)).join(' · ') }}</strong>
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
                <span class="galaxy-chip">{{ selectedSlot.solarBody && !selectedSlot.planet ? t('solarSystem.noBase') : slotOwnerLabel }}</span>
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
                      class="h-6 px-2 text-3xs"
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
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import FactoryIcon from '@/components/factory/FactoryIcon.vue'
import Galaxy25DMap from '@/components/galaxy/Galaxy25DMap.vue'
import PlanetOrb from '@/components/galaxy/PlanetOrb.vue'
import { computed, nextTick, ref } from 'vue'
import { regionOfGalaxy } from '@/config/galaxyConfig'
import { toast } from 'vue-sonner'
import { formatStellarBearing } from '@/logic/stellarBearing'
import { generateGalaxyName } from '@/logic/nameGenerator'
import { ArrowLeft, Copy, Home, Maximize2, Minus, Moon, Navigation, Pencil, Plus, Radar, Share2, Ticket, X } from 'lucide-vue-next'
import { useGalaxyView } from '../composables/useGalaxyView'

const { netStore, t, mapRef, mapView, currentGalaxy, currentSystem, selectedSlotPosition, selectedSystemId, selectedRegion, focusKind, renameDraft, renameOpen, scanInFlight, contextOpen, currentCycle, currentRegionName, systemSlots, selectedSlot, slotOwnerLabel, systemScan, selectedSystem, selectedSystemName, selectedSystemScan, selectedGate, selectedSignal, signalClaimed, lairCleared, isTradeSold, signalKindLabel, selectedRegionInfo, selectedRegionScanned, resourceLegend, resourceColor, resourceLabel, selectedPlanetVisual, selectedPlanetTraits, selectedSystemVisual, selectedRegionVisual, selectedPlanetProfile, occupiedSlots, rosterEntries, panelTitle, panelSubtitle, viewTabs, regionName, isOwnPlanet, closeFocus, exitGalaxy, setView, onSelectSlot, onSelectSystem, onSelectRegion, enterSelectedSystem, enterSelectedRegion, goToSlotPlanet, goToSlotMoon, scanSelectedSystem, renameSelectedSystem, handleSignal, handleTrade, handleLair } = useGalaxyView()

const visitOpen = ref(false)
const visitToken = ref('')
const visitInput = ref('')
const visitBusy = ref(false)

async function focusPosition(position: { galaxy: number; system: number; position: number }): Promise<void> {
  const { galaxy, system, position: slot } = position
  currentGalaxy.value = galaxy
  currentSystem.value = system
  selectedSystemId.value = `${currentCycle.value}:${regionOfGalaxy(galaxy)}:${system}`
  mapView.value = 'system'
  await nextTick()
  selectedSlotPosition.value = slot
  focusKind.value = 'planet'
}

async function locateSelf(): Promise<void> {
  const result = await netStore.locateSelf()
  if (!result?.position) {
    toast.error(t('galaxyMap.selfSiteUnavailable'))
    return
  }
  await focusPosition(result.position)
}

async function issueVisit(): Promise<void> {
  visitBusy.value = true
  const result = await netStore.grantVisit()
  visitBusy.value = false
  if (!result?.ok || !result.token) {
    toast.error(t('galaxyMap.visitIssueFailed'))
    return
  }
  visitToken.value = result.token
  toast.success(t('galaxyMap.visitIssued'))
}

async function copyVisitToken(): Promise<void> {
  try {
    await navigator.clipboard.writeText(visitToken.value)
    toast.success(t('galaxyMap.visitCopied'))
  } catch {
    toast.error(t('galaxyMap.copyFailed'))
  }
}

async function revokeVisitToken(): Promise<void> {
  if (!visitToken.value) return
  visitBusy.value = true
  const result = await netStore.revokeVisit(visitToken.value)
  visitBusy.value = false
  if (!result?.ok) {
    toast.error(t('galaxyMap.visitRevokeFailed'))
    return
  }
  visitToken.value = ''
  toast.success(t('galaxyMap.visitRevoked'))
}

async function useVisit(): Promise<void> {
  const token = visitInput.value.trim()
  if (!token) return
  visitBusy.value = true
  const result = await netStore.resolveVisit(token)
  visitBusy.value = false
  if (!result?.position) {
    toast.error(t('galaxyMap.visitInvalid'))
    return
  }
  await focusPosition(result.position)
}

const selectedBearing = computed(() => selectedSystem.value ? formatStellarBearing(selectedSystem.value).full : null)
</script>

<style scoped src="./GalaxyView.css"></style>
