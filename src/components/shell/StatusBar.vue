<template>
  <footer class="app-statusbar" :inert="ui.rightOpen && ui.mqState.right">
    <span class="app-sb-item" title="游戏引擎状态">
      <span class="app-sb-dot" :class="{ off: gameStore.isPaused }" />
      {{ gameStore.isPaused ? '已暂停' : netStore.isOnline ? '联机运行中' : '基座运行中' }}
    </span>
    <span class="app-sb-item app-hide-680">
      <StatusIcon name="clock" /> 第 {{ gameDay }} 天 {{ gameClock }} · {{ isNight ? '夜' : '昼' }}
    </span>
    <span class="app-sb-item app-hide-1100">速度 x{{ gameStore.gameSpeed }}</span>
    <span class="app-sb-spacer" />
    <span class="app-sb-item app-hide-1360 rounded hover:bg-accent/60" title="实际供电 / 装机容量"><StatusIcon class="!text-amber-500" name="power" /> {{ formatPower(totalUsed) }} / {{ formatPower(totalInstalled) }}</span>
    <span class="app-sb-item app-hide-1360 rounded hover:bg-accent/60" title="仓储容量"><StatusIcon class="!text-cyan-500" name="box" /> {{ formatNumber(storage) }}</span>
    <span class="app-sb-item app-hide-1100 rounded hover:bg-accent/60" title="建筑数量"><StatusIcon class="!text-blue-500" name="factory" /> {{ buildingCount }}</span>
    <span class="app-sb-item app-hide-1100 rounded hover:bg-accent/60" title="科技进度"><StatusIcon class="!text-purple-500" name="flask" /> {{ techCount }} / {{ techTotal }}</span>
    <span class="app-sb-item app-hide-680 rounded hover:bg-accent/60" title="联机状态">
      <StatusIcon :class="netStore.isOnline ? '!text-emerald-500' : ''" :name="netStore.isOnline ? 'wifi' : 'wifi-off'" />
      {{ netLabel }}
    </span>
    <span class="app-sb-item app-hide-1360 rounded hover:bg-accent/60" title="存档模式"><StatusIcon class="!text-teal-500" name="drive" /> {{ saveLabel }}</span>
    <button
      type="button"
      class="app-sb-btn"
      :aria-expanded="ui.bottomOpen"
      aria-controls="appActivityLog"
      title="活动日志"
      @click="ui.toggleBottom()"
    >
      <StatusIcon class="!text-indigo-500" name="terminal" />
      活动
      <span class="app-cnt">{{ logStore.logs.length }}</span>
    </button>
    <ToolDock />
    <span class="app-sb-item version app-hide-680">v{{ version }}</span>
  </footer>
</template>

<script setup lang="ts">
  import { computed } from 'vue'
  import { useGameStore } from '@/stores/gameStore'
  import { useFactoryStore } from '@/stores/factoryStore'
  import { useNetStore } from '@/stores/netStore'
  import { useUiStore } from '@/stores/uiStore'
  import { useLogStore } from '@/stores/logStore'
  import { storageCap } from '@/logic/factory/engine'
  import { DAY_SECONDS, NIGHT_SECONDS, TECH_MAP } from '@/config/legacyGameConfig'
  import { formatNumber } from '@/utils/format'
  import ToolDock from './ToolDock.vue'
  import StatusIcon from './StatusIcon.vue'
  import pkg from '../../../package.json'

  const gameStore = useGameStore()
  const store = useFactoryStore()
  const netStore = useNetStore()
  const ui = useUiStore()
  const logStore = useLogStore()
  const version = pkg.version

  const gameDay = computed(() => Math.floor(store.lastTickAt / DAY_SECONDS) + 1)
  const gameClock = computed(() => {
    const phase = ((store.lastTickAt % DAY_SECONDS) + DAY_SECONDS) % DAY_SECONDS
    const totalMinutes = Math.floor((phase / DAY_SECONDS) * 24 * 60)
    const hours = Math.floor(totalMinutes / 60) % 24
    const minutes = totalMinutes % 60
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
  })
  const isNight = computed(() => store.lastTickAt % DAY_SECONDS >= DAY_SECONDS - NIGHT_SECONDS)

  const powerStats = computed(() => store.factory.powerStats)
  const totalInstalled = computed(() => {
    const stats = powerStats.value
    return (stats?.thermal?.installed ?? 0) + (stats?.solar?.installed ?? 0) + (stats?.nuclear?.installed ?? 0)
  })
  const totalUsed = computed(() => {
    const stats = powerStats.value
    return (stats?.thermal?.used ?? 0) + (stats?.solar?.used ?? 0) + (stats?.nuclear?.used ?? 0)
  })
  const storage = computed(() => storageCap(store.factory))
  const buildingCount = computed(() => store.factory.buildings.length)
  const techCount = computed(() => store.factory.techs.length)
  const techTotal = computed(() => Object.keys(TECH_MAP).length)

  const netLabel = computed(() => {
    if (!netStore.enabled) return '本地'
    if (netStore.isOnline) return `在线 ${netStore.playerCount}`
    return netStore.isBusy ? '连接中' : '离线'
  })
  const saveLabel = computed(() => {
    if (netStore.enabled) return '联机存档'
    return gameStore.isUnstartedLocalGame ? '新存档' : '本地存档'
  })

  function formatPower(value: number): string {
    if (value >= 1000) {
      const mw = value / 1000
      return `${mw >= 100 ? mw.toFixed(0) : mw.toFixed(1)}MW`
    }
    return `${Math.round(value)}kW`
  }
</script>
