<template>
  <aside id="appDrawer" class="app-drawer" :class="{ 'is-open': ui.drawerOpen }" :inert="!ui.drawerOpen" aria-label="导航抽屉">
    <div class="app-drawer-head">
      <div class="tt">
        <h2>{{ title }}</h2>
        <p>{{ subtitle }}</p>
      </div>
      <button type="button" class="app-tb-btn" aria-label="收起导航抽屉" title="收起导航抽屉" @click="ui.closeDrawer()">
        <ChevronLeft />
      </button>
    </div>

    <div class="app-drawer-body">
      <div v-if="isBase" class="app-drawer-group" data-tutorial="base-tabs">
        <div class="app-g-tt">基地页签</div>
        <button
          v-for="tab in baseTabs"
          :key="tab.key"
          type="button"
          class="app-drawer-item"
          :aria-current="activeTab === tab.key ? 'page' : undefined"
          @click="selectTab(tab.key)"
        >
          <component :is="tab.icon" />
          {{ tab.label }}
          <span class="app-cnt">{{ tabCount(tab.key) }}</span>
        </button>
        <div class="app-mini-info"><span>固定入口</span><b>生产 / 科技 / 前线 / 市场</b></div>
      </div>

      <div v-else-if="isOverview" class="app-drawer-group">
        <div class="app-g-tt">快捷入口</div>
        <button
          v-for="tab in baseTabs"
          :key="tab.key"
          type="button"
          class="app-drawer-item"
          @click="goBase(tab.key)"
        >
          <component :is="tab.icon" />
          {{ tab.label }}
          <span class="app-cnt">{{ tabCount(tab.key) }}</span>
        </button>
        <div class="app-mini-info"><span>固定入口</span><b>生产 / 科技 / 前线 / 市场</b></div>
      </div>

      <div v-else-if="isGalaxy" class="app-drawer-group">
        <div class="app-g-tt">视图</div>
        <button
          v-for="view in galaxyViews"
          :key="view.key"
          type="button"
          class="app-drawer-item"
          :aria-current="ui.galaxyView === view.key ? 'page' : undefined"
          @click="setGalaxyView(view.key)"
        >
          <component :is="view.icon" />
          {{ view.label }}
        </button>
        <div class="app-g-tt" style="margin-top: 12px">图例</div>
        <div class="app-mini-info"><span>恒星系</span><b>可扫描 / 信号</b></div>
        <div class="app-mini-info"><span>星区</span><b>星门与势力</b></div>
        <div class="app-mini-info"><span>银河</span><b>全局星图</b></div>
      </div>

      <div v-else class="app-drawer-group">
        <div class="app-g-tt">启动台</div>
        <button type="button" class="app-drawer-item" @click="enter('/overview')">
          <LayoutDashboard /> 进入总览
        </button>
        <button type="button" class="app-drawer-item" @click="enter('/base')">
          <Factory /> 进入基地
        </button>
      </div>

      <div class="app-drawer-static">
        <div class="app-drawer-group">
          <div class="app-g-tt">当前星球</div>
          <Select v-if="planets.length" v-model="planetId" @update:model-value="switchPlanet">
            <SelectTrigger size="sm" class="w-full" aria-label="当前星球">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem v-for="item in planets" :key="item.id" :value="item.id">
                {{ item.name }} [{{ item.position.galaxy }}:{{ item.position.system }}:{{ item.position.position }}]
              </SelectItem>
            </SelectContent>
          </Select>
          <div v-else class="app-mini-info"><span>星球</span><b>尚未创建</b></div>
          <button v-if="planet" type="button" class="app-drawer-item" @click="openRename">
            <Pencil /> 重命名星球
          </button>
          <div class="app-mini-info"><span>周目</span><b>{{ cycle }}</b></div>
          <div class="app-mini-info"><span>游戏时间</span><b>第 {{ gameDay }} 天 {{ gameClock }} · {{ isNight ? '夜' : '昼' }}</b></div>
          <div class="app-mini-info"><span>建筑</span><b>{{ buildingCount }}</b></div>
        </div>

        <div class="app-drawer-group">
          <div class="app-g-tt">星球储量</div>
          <div v-for="entry in reserves" :key="entry.id" class="app-reserve">
            <div class="app-reserve-row">
              <span>{{ entry.name }}</span>
              <span>{{ formatNumber(entry.current) }} / {{ formatNumber(entry.max) }}</span>
            </div>
            <div class="app-reserve-bar">
              <i :style="{ width: `${Math.min(100, entry.percent)}%`, background: entry.percent < 20 ? 'var(--warn)' : 'var(--accent)' }" />
            </div>
          </div>
        </div>

        <div class="app-drawer-group">
          <button type="button" class="app-drawer-item" @click="handleGuide">
            <Compass /> {{ guideLabel }}
          </button>
          <button type="button" class="app-drawer-item" @click="ui.openSettings('shortcuts')">
            <Keyboard /> 快捷键
          </button>
          <div class="app-mini-info"><span>联机</span><b>{{ onlineLabel }}</b></div>
          <div class="app-mini-info"><span>版本</span><b>v{{ version }}</b></div>
        </div>
      </div>
    </div>

    <Dialog v-model:open="renameOpen">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>重命名星球</DialogTitle>
          <DialogDescription class="sr-only">修改当前星球名称</DialogDescription>
        </DialogHeader>
        <div class="py-3">
          <Input v-model="renameName" placeholder="星球名称" @keyup.enter="confirmRename" />
        </div>
        <DialogFooter>
          <Button variant="outline" @click="renameOpen = false">取消</Button>
          <Button :disabled="!renameName.trim()" @click="confirmRename">保存</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </aside>
</template>

<script setup lang="ts">
  import { computed, ref } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import {
    ChevronLeft, Compass, Factory, Globe2, Keyboard, LayoutDashboard, Orbit, Pencil, Sparkles
  } from 'lucide-vue-next'
  import { toast } from 'vue-sonner'
  import { BASE_TABS, baseTabLabel, routeTitle } from '@/config/nav'
  import { useUiStore } from '@/stores/uiStore'
  import { useGameStore } from '@/stores/gameStore'
  import { useFactoryStore } from '@/stores/factoryStore'
  import { useNetStore } from '@/stores/netStore'
  import { useGuide } from '@/composables/useGuide'
  import { useI18n } from '@/composables/useI18n'
  import { dispatchCommand } from '@/core/runtime'
  import { MATERIALS } from '@/config/legacyGameConfig'
  import { DAY_SECONDS, NIGHT_SECONDS } from '@/config/legacyGameConfig'
  import { formatNumber } from '@/utils/format'
  import type { MaterialId } from '@/types/factory'
  import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
  import { Input } from '@/components/ui/input'
  import { Button } from '@/components/ui/button'
  import pkg from '../../../package.json'

  const ui = useUiStore()
  const gameStore = useGameStore()
  const store = useFactoryStore()
  const netStore = useNetStore()
  const route = useRoute()
  const router = useRouter()
  const { t } = useI18n()
  const { isGuideRunning, hasRunningRecord, startGuide, resumeGuide } = useGuide()

  const baseTabs = BASE_TABS.filter(tab => !['factory', 'tech', 'combat', 'market'].includes(tab.key))
  const version = pkg.version
  const isBase = computed(() => route.path === '/base')
  const isOverview = computed(() => route.path === '/overview')
  const isGalaxy = computed(() => route.path === '/galaxy')
  const activeTab = computed(() => String(route.query.tab || 'factory'))
  const title = computed(() => (isBase.value ? baseTabLabel(activeTab.value) : routeTitle(route.path)))
  const subtitle = computed(() => {
    if (isBase.value) return '基地子页与当前星球信息'
    if (isOverview.value) return '总览与快捷入口'
    if (isGalaxy.value) return '星图视图与图例'
    return '启动台与本地存档'
  })

  const planets = computed(() => gameStore.player.planets)
  const planet = computed(() => gameStore.currentPlanet)
  const planetId = computed({
    get: () => gameStore.currentPlanetId,
    set: value => { gameStore.currentPlanetId = value }
  })

  const cycle = computed(() => store.cycle.cycle)
  const buildingCount = computed(() => store.factory.buildings.length)
  const gameDay = computed(() => Math.floor(store.lastTickAt / DAY_SECONDS) + 1)
  const gameClock = computed(() => {
    const phase = ((store.lastTickAt % DAY_SECONDS) + DAY_SECONDS) % DAY_SECONDS
    const totalMinutes = Math.floor((phase / DAY_SECONDS) * 24 * 60)
    const hours = Math.floor(totalMinutes / 60) % 24
    const minutes = totalMinutes % 60
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
  })
  const isNight = computed(() => store.lastTickAt % DAY_SECONDS >= DAY_SECONDS - NIGHT_SECONDS)

  const RESERVE_IDS: MaterialId[] = ['coal', 'ironOre', 'copperOre', 'stone', 'uraniumOre', 'crudeOil']
  const reserves = computed(() => RESERVE_IDS.map(id => {
    const current = store.factory.oreReserve?.[id] ?? 0
    const max = store.factory.oreReserveMax?.[id] ?? current
    return {
      id,
      name: MATERIALS[id]?.name ?? id,
      current,
      max,
      percent: max > 0 ? (current / max) * 100 : 0
    }
  }))

  const onlineLabel = computed(() => {
    if (!netStore.enabled) return '本地'
    if (netStore.isOnline) return `在线 · ${netStore.playerCount} 人`
    return netStore.isBusy ? '连接中' : '离线'
  })
  const guideLabel = computed(() => (isGuideRunning.value || hasRunningRecord.value ? '继续引导' : '新手引导'))

  const galaxyViews = [
    { key: 'system' as const, label: '恒星系', icon: Orbit },
    { key: 'region' as const, label: '星区', icon: Globe2 },
    { key: 'galaxy' as const, label: '银河', icon: Sparkles }
  ]

  function tabCount(tab: string): number {
    switch (tab) {
      case 'factory': return store.factory.buildings.length
      case 'tech': return store.factory.techs.length
      case 'combat': return Object.values(store.wave.clearCounts).reduce((sum, count) => sum + (count ?? 0), 0)
      case 'outpost': return store.outposts.length
      case 'market': return store.marketBook.length
      case 'launch': return store.cycle.launchCount
      default: return 0
    }
  }

  function ensureReady(): boolean {
    if (gameStore.player.privacyAgreed) return true
    toast.info('请先在启动台同意隐私协议')
    void router.push('/')
    return false
  }

  function enter(path: string): void {
    if (!ensureReady()) return
    void router.push(path)
    if (ui.mqState.drawer) ui.closeDrawer()
  }

  function selectTab(tab: string): void {
    if (!ensureReady()) return
    if (tab === activeTab.value) return
    void router.replace({ path: '/base', query: { ...route.query, tab } })
    if (ui.mqState.drawer) ui.closeDrawer()
  }

  function goBase(tab: string): void {
    if (!ensureReady()) return
    void router.push({ path: '/base', query: { ...route.query, tab } })
    if (ui.mqState.drawer) ui.closeDrawer()
  }

  function setGalaxyView(view: 'system' | 'region' | 'galaxy'): void {
    if (!ensureReady()) return
    ui.setGalaxyView(view)
    if (route.path !== '/galaxy') void router.push('/galaxy')
    if (ui.mqState.drawer) ui.closeDrawer()
  }

  function switchPlanet(): void {
    if (!ensureReady()) return
    if (route.path !== '/overview') void router.push('/overview')
  }

  function handleGuide(): void {
    if (isGuideRunning.value || hasRunningRecord.value) void resumeGuide()
    else void startGuide('restart')
    if (ui.mqState.drawer) ui.closeDrawer()
  }

  const renameOpen = ref(false)
  const renameName = ref('')

  function openRename(): void {
    if (!planet.value) return
    renameName.value = planet.value.name
    renameOpen.value = true
  }

  function confirmRename(): void {
    if (!planet.value || !renameName.value.trim()) return
    const result = dispatchCommand({
      type: 'planet.rename',
      planetId: planet.value.id,
      name: renameName.value.trim()
    })
    if (!result.ok) {
      toast.error(t(result.reason ?? 'errors.unknown'))
      return
    }
    renameOpen.value = false
  }
</script>
