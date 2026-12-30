<template>
  <div class="galaxy-view absolute inset-0 overflow-hidden" @contextmenu.prevent="closeFocus">
    <div class="galaxy-ambient pointer-events-none" aria-hidden="true">
      <span class="galaxy-aurora galaxy-aurora--primary" />
      <span class="galaxy-aurora galaxy-aurora--warm" />
      <span class="galaxy-grid" />
      <span class="galaxy-scanlines" />
      <span class="galaxy-vignette" />
    </div>

    <SystemOrbitScene
      v-if="mapView === 'system'"
      class="galaxy-map"
      :star-class="systemDetail?.starClass"
      :planets="orbitPlanets"
      :selected="selectedPlanetIndex ?? null"
      @select="selectLane"
    />
    <LocalStarMapCanvas
      v-else
      class="galaxy-map"
      :systems="localSystems"
      :links="localLinks"
      :frontier="localFrontier"
      :anchor="anchor"
      :selected-system="selectedSystemId"
      :extent-ly="localExtentLy"
      :warp-range-ly="warpRangeLy"
      :max-hops="localMaxHops"
      @select="selectStar"
    />

    <header class="galaxy-topbar">
      <div class="galaxy-brand">
        <button type="button" class="galaxy-icon-btn" :title="t('galaxyMap.exit')" :aria-label="t('galaxyMap.exit')" @click="exitGalaxy">
          <ArrowLeft class="h-4 w-4" />
        </button>
        <div class="min-w-0">
          <div class="galaxy-kicker">{{ t('galaxyView.title') }}</div>
          <div class="truncate text-sm font-semibold">{{ currentUniverseLabel }}</div>
          <div class="galaxy-coords">{{ coordinateLabel }}</div>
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
          :disabled="view.key === 'system' && selectedStar !== null && !selectedStar.registered"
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
        <button type="button" class="galaxy-icon-btn" :title="t('galaxyMap.resetView')" :aria-label="t('galaxyMap.resetView')" @click="locateSelf">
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

    <aside v-if="mapView === 'system'" class="galaxy-roster" :aria-label="t('galaxyResources.orbitIndex')">
      <div class="galaxy-roster-head">
        <div>
          <div class="galaxy-kicker">{{ t('galaxyResources.orbitIndex') }}</div>
          <div class="galaxy-roster-title">{{ selectedSystemName || t('galaxyMap.system') }}</div>
        </div>
        <span class="galaxy-roster-count">{{ occupiedSlots + flightLabels.size }}/{{ systemSlots.length }}</span>
      </div>

      <div class="galaxy-roster-list">
        <button
          v-for="entry in rosterEntries"
          :key="entry.slot.position"
          type="button"
          class="galaxy-roster-item"
          :class="{
            'is-active': focusKind === 'planet' && selectedPlanetIndex === entry.slot.position,
            'is-empty': !entry.slot.planet && !entry.slot.neighbor
          }"
          :aria-pressed="focusKind === 'planet' && selectedPlanetIndex === entry.slot.position"
          :aria-label="`${entry.name} · ${entry.meta}`"
          @click="onSelectPlanet(entry.slot)"
        >
          <PlanetOrb v-if="entry.visual" :visual="entry.visual" size="xs" :selected="focusKind === 'planet' && selectedPlanetIndex === entry.slot.position" />
          <span v-else class="galaxy-roster-placeholder" aria-hidden="true">·</span>
          <span class="galaxy-roster-copy">
            <span class="galaxy-roster-name">{{ entry.name }}</span>
            <span class="galaxy-roster-meta">{{ entry.meta }}</span>
          </span>
          <span class="galaxy-roster-resource">{{ flightLabels.get(entry.slot.position) || entry.traitLabel }}</span>
        </button>
      </div>
    </aside>

    <div class="galaxy-legend">
      <span class="galaxy-legend-item"><i class="galaxy-legend-dot galaxy-legend-dot--own" />{{ t('galaxyMap.legendOwn') }}</span>
      <span class="galaxy-legend-item"><i class="galaxy-legend-dot galaxy-legend-dot--scanned" />{{ t('galaxyMap.legendScanned') }}</span>
      <span class="galaxy-legend-divider" aria-hidden="true" />
      <span class="galaxy-legend-item galaxy-legend-muted">{{ t(mapView === 'local' ? 'galaxyMap.localHint' : 'galaxyMap.systemHint') }}</span>
    </div>

    <Transition name="galaxy-panel">
      <aside v-if="focusKind" class="galaxy-panel">
        <div class="galaxy-panel-head">
          <div class="min-w-0">
            <div class="galaxy-panel-title">{{ panelTitle }}</div>
            <div class="galaxy-panel-sub">{{ panelSubtitle }}</div>
          </div>
          <div class="galaxy-panel-tools">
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
                  <PlanetOrb v-if="selectedPlanetVisual" :visual="selectedPlanetVisual" size="lg" class="galaxy-dossier-orb" :selected="true" />
                  <div v-else class="galaxy-dossier-unknown" aria-hidden="true">?</div>
                  <span class="galaxy-dossier-reticle" aria-hidden="true" />
                  <span class="galaxy-dossier-orbit">ORBIT {{ String(selectedSlot.position).padStart(2, '0') }}</span>
                </div>
                <div class="galaxy-dossier-copy">
                  <div class="galaxy-dossier-kicker">{{ selectedSlot.planet?.biome || t('galaxyMap.unknown') }}</div>
                  <div class="galaxy-dossier-title">{{ selectedSlot.name }}</div>
                  <p class="galaxy-dossier-desc">
                    {{ selectedSlot.planet ? t('galaxyMap.scannedPlanetDesc') : t('galaxyMap.unscannedPlanetDesc') }}
                  </p>
                </div>
              </div>

              <div v-if="selectedSlot.planet" class="galaxy-resource-panel">
                <div class="galaxy-resource-head">
                  <span>{{ t('galaxyMap.planetSummary') }}</span>
                  <span class="galaxy-resource-head-note">SCANNED</span>
                </div>
                <div class="galaxy-profile-row">
                  <span>{{ t('galaxyMap.habitability') }} {{ Math.round(selectedSlot.planet.habitability * 100) }}%</span>
                  <span>{{ t('galaxyMap.resources') }} {{ Math.round(selectedSlot.planet.richness * 100) }}%</span>
                  <span>{{ t('galaxyMap.satellites') }} {{ selectedSlot.planet.satelliteCount }}</span>
                </div>
                <div class="galaxy-chiprow">
                  <span class="galaxy-chip">{{ selectedSlot.planet.size }}</span>
                  <span class="galaxy-chip">{{ selectedSlot.planet.hazard }}</span>
                  <span class="galaxy-chip">{{ selectedSlot.planet.resourceBias }}</span>
                  <span class="galaxy-chip" :class="{ 'is-ok': selectedSlot.planet.homeworldEligible }">
                    {{ selectedSlot.planet.homeworldEligible ? t('galaxyMap.settleable') : t('galaxyMap.notSettleable') }}
                  </span>
                </div>
              </div>

              <div class="galaxy-chiprow">
                <span class="galaxy-chip" :class="{ 'is-ok': systemDetail?.scanned }">{{ systemDetail?.scanned ? t('galaxyMap.scanned') : t('galaxyMap.unscanned') }}</span>
                <span class="galaxy-chip">{{ flightLabels.get(selectedSlot.position) || slotOwnerLabel }}</span>
              </div>

              <div v-if="landing" class="galaxy-resource-panel space-y-2">
                <div class="galaxy-chiprow">
                  <span class="galaxy-chip">母星 → 轨道 {{ landing.position }}</span>
                  <span v-if="!landing.reason || landing.op" class="galaxy-chip">{{ MATERIALS[landing.ore].name }}</span>
                </div>
                <template v-if="landing.op">
                  <div v-if="landing.op.site?.remaining" class="space-y-1 text-xs">
                    航行中 · 剩余 {{ Math.ceil(landing.op.site.remaining) }} 秒
                    <progress class="w-full" :value="landing.seconds - landing.op.site.remaining" :max="landing.seconds" />
                  </div>
                  <div v-else class="text-xs">已着陆 · {{ landing.op.name }}</div>
                </template>
                <template v-else>
                  <div v-if="!landing.reason" class="text-xs">消耗 1 艘殖民船 · 航程 {{ landing.seconds }} 秒 · 着陆后自动采矿</div>
                  <Button class="galaxy-action w-full" :disabled="!!landing.reason || launching" @click="launchColony">
                    {{ landing.reason || (launching ? '等待发射确认' : '发射殖民船') }}
                  </Button>
                </template>
                <Button variant="outline" class="galaxy-action w-full" @click="router.push({ path: '/base', query: { tab: 'outpost', site: landing.op?.id } })">
                  {{ landing.op ? '管理前哨与航线' : '查看舰队与造船' }}
                </Button>
              </div>
              <div v-else class="galaxy-actions">
                <Button v-if="selectedSlot.own" class="galaxy-action flex-1" @click="goToPlanet">
                  <Home class="mr-2 h-4 w-4" />{{ t('galaxyMap.goToPlanet') }}
                </Button>
                <Button v-else variant="outline" class="galaxy-action flex-1" disabled>
                  <Radar class="mr-2 h-4 w-4" />{{ t('galaxyMap.unscanned') }}
                </Button>
              </div>

              <div v-if="selectedSlot.own" class="galaxy-invites">
                <Button variant="outline" class="galaxy-action w-full" :disabled="inviteBusy" @click="toggleInvites">
                  <Share2 class="mr-2 h-4 w-4" />{{ t('galaxyMap.inviteFriends') }}
                </Button>
                <div v-if="inviteOpen" class="galaxy-invite-panel">
                  <div class="galaxy-invite-form">
                    <label>
                      <span>{{ t('galaxyMap.inviteTtl') }}</span>
                      <select v-model.number="inviteTtl">
                        <option :value="7">{{ t('galaxyMap.days', { count: 7 }) }}</option>
                        <option :value="30">{{ t('galaxyMap.days', { count: 30 }) }}</option>
                      </select>
                    </label>
                    <label>
                      <span>{{ t('galaxyMap.inviteUses') }}</span>
                      <select v-model.number="inviteUses">
                        <option :value="1">{{ t('galaxyMap.uses', { count: 1 }) }}</option>
                        <option :value="3">{{ t('galaxyMap.uses', { count: 3 }) }}</option>
                        <option :value="5">{{ t('galaxyMap.uses', { count: 5 }) }}</option>
                      </select>
                    </label>
                    <label class="galaxy-invite-note">
                      <span>{{ t('galaxyMap.inviteNote') }}</span>
                      <input v-model="inviteNote" maxlength="80" :placeholder="t('galaxyMap.inviteNotePlaceholder')" />
                    </label>
                    <Button class="galaxy-action w-full" :disabled="inviteBusy" @click="createInvite">{{ t('galaxyMap.createInvite') }}</Button>
                  </div>
                  <p class="galaxy-invite-hint">{{ t('galaxyMap.inviteHint') }}</p>
                  <div v-if="inviteList.length" class="galaxy-invite-list">
                    <div v-for="item in inviteList" :key="item.code" class="galaxy-invite-item">
                      <div>
                        <div class="galaxy-invite-code">{{ item.code }}</div>
                        <div class="galaxy-invite-meta">
                          {{ inviteMeta(item) }}
                        </div>
                      </div>
                      <div class="galaxy-invite-ops">
                        <button type="button" @click="copyInvite(item.code)"><Copy class="h-3.5 w-3.5" /></button>
                        <button v-if="item.status === 'active'" type="button" @click="revokeInvite(item.code)"><X class="h-3.5 w-3.5" /></button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </template>
            <div v-else class="galaxy-empty">{{ t('galaxyMap.selectHint') }}</div>
          </template>

          <template v-else>
            <template v-if="selectedStar">
              <div class="galaxy-dossier galaxy-dossier--compact">
                <div class="galaxy-dossier-unknown galaxy-dossier-unknown--compact" aria-hidden="true">✦</div>
                <div class="galaxy-dossier-copy">
                  <div class="galaxy-dossier-kicker">{{ selectedStar.scanned ? t('galaxyMap.scanned') : t('galaxyMap.unscanned') }}</div>
                  <div class="galaxy-dossier-title">{{ panelTitle }}</div>
                  <p class="galaxy-dossier-desc">{{ t('galaxyMap.localStarDesc') }}</p>
                </div>
              </div>
              <div class="galaxy-chiprow">
                <span class="galaxy-chip">{{ panelSubtitle }}</span>
                <span class="galaxy-chip">{{ t('galaxyMap.planets') }} {{ selectedStar.planetCount }}</span>
                <span class="galaxy-chip">{{ t('galaxyMap.satellites') }} {{ selectedStar.satelliteCount }}</span>
                <span class="galaxy-chip" :class="{ 'is-ok': selectedStar.registered }">{{ selectedStar.registered ? t('galaxyMap.registered') : t('galaxyMap.unregistered') }}</span>
              </div>
              <Button class="galaxy-action w-full" :disabled="!selectedStar.registered" @click="enterSelectedSystem">
                <Orbit class="mr-2 h-4 w-4" />{{ selectedStar.registered ? t('galaxyMap.enterSystem') : t('galaxyMap.unregistered') }}
              </Button>

              <div v-if="netStore.isOnline" class="galaxy-resource-panel">
                <div class="galaxy-resource-head">
                  <span>{{ t('galaxyMap.warpTitle') }}</span>
                  <span class="galaxy-resource-head-note">{{ warpRangeLy }} LY</span>
                </div>
                <div v-if="selectedWarpMission?.status === 'running'" class="galaxy-chiprow">
                  <span class="galaxy-chip is-ok">
                    {{ t('galaxyMap.warpRunning', { current: selectedWarpMission.legIndex + 1, total: selectedWarpMission.legs.length }) }}
                  </span>
                  <span class="galaxy-chip">{{ selectedWarpMission.fuelConsumed }} / {{ selectedWarpMission.fuelReserved }}</span>
                </div>
                <div v-else-if="selectedWarpMission?.status === 'arrived'" class="galaxy-chiprow">
                  <span class="galaxy-chip is-ok">{{ t('galaxyMap.warpArrived') }}</span>
                  <span class="galaxy-chip">{{ selectedWarpMission.fuelConsumed }} FUEL</span>
                </div>
                <Button
                  variant="outline"
                  class="galaxy-action w-full"
                  :disabled="warpPlanning || selectedWarpMission?.status === 'running' || selectedSystemId === playerSystem"
                  @click="planSelectedWarp"
                >
                  <Radar class="mr-2 h-4 w-4" />{{ warpPlanning ? t('galaxyMap.warpPlanning') : t('galaxyMap.warpPlan') }}
                </Button>
                <template v-if="warpPlan">
                  <p v-if="!warpPlan.feasible" class="galaxy-dossier-desc">{{ t('galaxyMap.warpNoRoute') }}</p>
                  <p v-else class="galaxy-dossier-desc">
                    {{
                      t('galaxyMap.warpSegments', {
                        count: warpPlan.legs.length,
                        distance: warpPlan.totalDistanceLy.toFixed(1),
                        time: Math.max(1, Math.round(warpPlan.totalTimeSeconds / 60)),
                        fuel: warpPlan.totalFuel
                      })
                    }}
                  </p>
                  <p v-if="warpPlan.feasible && !warpPlan.fuelSufficient" class="galaxy-dossier-desc">
                    {{ t('galaxyMap.warpFuelShort', { need: warpPlan.totalFuel, have: warpPlan.fuelAvailable }) }}
                  </p>
                  <Button
                    class="galaxy-action w-full"
                    :disabled="!warpPlan.feasible || warpPlan.legs.length === 0 || !warpPlan.fuelSufficient || warpExecuting"
                    @click="executeSelectedWarp"
                  >
                    <Orbit class="mr-2 h-4 w-4" />{{ warpExecuting ? t('galaxyMap.warpExecuting') : t('galaxyMap.warpExecute') }}
                  </Button>
                </template>
                <p v-if="warpError" class="galaxy-dossier-desc">{{ warpError }}</p>
              </div>
            </template>
            <div v-else class="galaxy-empty">{{ t('galaxyMap.selectSystemHint') }}</div>
          </template>
        </div>
      </aside>
    </Transition>

    <div v-if="loading" class="starmap-loading" role="status">
      <span class="birth-spinner" />
      {{ t('galaxyMap.loading') }}
    </div>
    <div v-else-if="error" class="starmap-error" role="alert">
      <span>{{ error === 'NO_HOME_COORDINATE' ? t('galaxyMap.noHomeCoordinate') : t('galaxyMap.loadFailed') }}</span>
      <Button size="sm" variant="outline" @click="locateSelf">{{ t('common.retry') }}</Button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useFactoryStore } from '@/stores/factoryStore'
import { dispatchConfirmed } from '@/core/runtime'
import { flightPlan, MAX_OUTPOSTS } from '@/logic/factory/outposts'
import { MATERIALS } from '@/config/gameConfig'
import { Button } from '@/components/ui/button'
import PlanetOrb from '@/components/galaxy/PlanetOrb.vue'
import LocalStarMapCanvas from '@/components/starmap/LocalStarMapCanvas.vue'
import SystemOrbitScene from '@/components/starmap/SystemOrbitScene.vue'
import type { OrbitScenePlanet } from '@/components/starmap/systemOrbitScene'
import { toast } from 'vue-sonner'
import { ArrowLeft, Copy, Home, Maximize2, Navigation, Orbit, Radar, Share2, Ticket, X } from 'lucide-vue-next'
import { useGalaxyView, shortCoordinate } from '../composables/useGalaxyView'
import type { InviteSummaryView, StarmapLocalSystemView } from '@/core/protocol'

const {
  netStore,
  t,
  mapView,
  selectedSystemId,
  playerSystem,
  selectedPlanetIndex,
  focusKind,
  loading,
  error,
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
  selectedWarpMission,
  planSelectedWarp,
  executeSelectedWarp,
  systemSlots,
  systemDetail,
  selectedStar,
  selectedSystemName,
  selectedSlot,
  selectedPlanetVisual,
  slotOwnerLabel,
  occupiedSlots,
  rosterEntries,
  viewTabs,
  panelTitle,
  panelSubtitle,
  currentRegionHex,
  currentGalaxy,
  currentSystem,
  universeId,
  closeFocus,
  exitGalaxy,
  setView,
  onSelectStar,
  onSelectPlanet,
  enterSelectedSystem,
  locateSelf,
  resolveVisit,
  goToPlanet
} = useGalaxyView()

const factory = useFactoryStore()
const router = useRouter()
const launching = ref(false)
const homeOrbit = computed(() => systemSlots.value.find(slot => slot.own)?.position)
const flightLabels = computed(() => {
  const labels = new Map<number, string>()
  if (homeOrbit.value) for (const op of factory.outposts) {
    if (op.site) labels.set(op.site.position, op.site.remaining ? '航行中' : op.colony ? '我的殖民地' : '我的前哨')
  }
  return labels
})
const landing = computed(() => {
  const slot = selectedSlot.value
  if (!homeOrbit.value || !slot?.planet || slot.own || !netStore.isOnline) return
  const op = factory.outposts.find(item => item.site?.position === slot.position)
  const plan = flightPlan(homeOrbit.value, slot.position, slot.planet.resourceBias)
  const reason = slot.occupied ? '已有基地' : slot.planet.biome === 'gas' ? '气态行星无法着陆'
    : factory.outposts.length >= MAX_OUTPOSTS ? '前哨已达上限' : !factory.ships['殖民船'] ? '需要殖民船' : ''
  return { ...plan, position: slot.position, op, reason }
})

async function launchColony() {
  const target = landing.value
  if (!target || target.op || target.reason || launching.value) return
  launching.value = true
  try {
    const result = await dispatchConfirmed({ type: 'factory.outpost.launch', position: target.position })
    if (result.ok) toast.success('殖民船已发射 · 轨道 ' + target.position)
    else toast.error(result.reason === 'upgrade_timeout' ? '确认超时，请先查看前哨航程' : result.reason || '未能发射')
  } finally {
    launching.value = false
  }
}

const orbitPlanets = computed<OrbitScenePlanet[]>(() =>
  systemSlots.value
    .filter(slot => Boolean(slot.visual))
    .map(slot => ({
      lane: slot.position,
      biome: slot.planet?.biome || slot.visual?.biome || 'rocky',
      name: `轨道 ${String(slot.position).padStart(2, '0')}`,
      satellites: slot.planet?.satelliteCount ?? 0,
      accent: slot.visual?.accent,
      dimmed: !slot.planet && !slot.neighbor
    }))
)

const selectLane = (lane: number | null): void => {
  const slot = lane === null ? null : systemSlots.value.find(item => item.position === lane)
  if (slot) onSelectPlanet(slot)
}

const selectStar = (system: StarmapLocalSystemView): void => {
  onSelectStar({ id: system.system, label: system.system, sub: '', scanned: system.scanned })
}

const visitOpen = ref(false)
const visitToken = ref('')
const visitInput = ref('')
const visitBusy = ref(false)

const inviteOpen = ref(false)
const inviteBusy = ref(false)
const inviteList = ref<InviteSummaryView[]>([])
const inviteTtl = ref<7 | 30>(7)
const inviteUses = ref<1 | 3 | 5>(1)
const inviteNote = ref('')
const inviteStatusLabel = (status: InviteSummaryView['status']): string => {
  const key = {
    active: 'inviteStatusActive',
    expired: 'inviteStatusExpired',
    revoked: 'inviteStatusRevoked',
    exhausted: 'inviteStatusExhausted'
  }[status]
  return key ? t(`galaxyMap.${key}`) : status
}
const inviteMeta = (item: InviteSummaryView): string => t('galaxyMap.inviteMeta', {
  status: inviteStatusLabel(item.status),
  used: item.usedCount,
  max: item.maxUses,
  date: new Date(item.expiresAt).toLocaleDateString()
})

const currentUniverseLabel = computed(() => t('galaxyMap.currentRegionLabel', { code: currentRegionHex.value }))
const coordinateLabel = computed(() => {
  const galaxy = currentGalaxy.value ? shortCoordinate(currentGalaxy.value, 6) : '—'
  const system = currentSystem.value ? shortCoordinate(currentSystem.value, 6) : '—'
  return `${currentRegionHex.value}:${galaxy}:${system}`
})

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

async function toggleInvites(): Promise<void> {
  inviteOpen.value = !inviteOpen.value
  if (!inviteOpen.value) return
  inviteBusy.value = true
  const result = await netStore.listInvites(universeId.value)
  inviteBusy.value = false
  if (result?.ok && Array.isArray(result.invites)) inviteList.value = result.invites
}

async function createInvite(): Promise<void> {
  if (inviteBusy.value) return
  inviteBusy.value = true
  const result = await netStore.createInvite({
    universeId: universeId.value,
    ttlDays: inviteTtl.value,
    maxUses: inviteUses.value,
    ...(inviteNote.value.trim() ? { note: inviteNote.value.trim() } : {})
  })
  inviteBusy.value = false
  if (!result?.ok || !result.invite) {
    toast.error(t('galaxyMap.inviteCreateFailed'))
    return
  }
  inviteList.value = [result.invite, ...inviteList.value]
  inviteNote.value = ''
  toast.success(t('galaxyMap.inviteCreated'))
}

async function copyInvite(code: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(code)
    toast.success(t('galaxyMap.inviteCopied'))
  } catch {
    toast.error(t('galaxyMap.copyFailed'))
  }
}

async function revokeInvite(code: string): Promise<void> {
  if (inviteBusy.value) return
  inviteBusy.value = true
  const result = await netStore.revokeInvite(code)
  inviteBusy.value = false
  if (!result?.ok) {
    toast.error(t('galaxyMap.inviteRevokeFailed'))
    return
  }
  inviteList.value = inviteList.value.map(item =>
    item.code === code ? { ...item, status: 'revoked' as const } : item
  )
  toast.success(t('galaxyMap.inviteRevoked'))
}

async function useVisit(): Promise<void> {
  const token = visitInput.value.trim()
  if (!token) return
  visitBusy.value = true
  const ok = await resolveVisit(token)
  visitBusy.value = false
  if (!ok) {
    toast.error(t('galaxyMap.visitInvalid'))
    return
  }
  visitInput.value = ''
  visitOpen.value = false
}
</script>

<style scoped src="./GalaxyView.css"></style>
<style scoped src="./GalaxyInvite.css"></style>
