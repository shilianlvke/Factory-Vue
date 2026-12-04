<template>
  <header class="app-titlebar" :inert="ui.rightOpen && ui.mqState.right">
    <button
      type="button"
      class="app-tb-btn"
      data-tutorial="mobile-menu"
      aria-label="切换导航抽屉"
      title="导航抽屉"
      :aria-expanded="ui.drawerOpen"
      aria-controls="appDrawer"
      @click="ui.toggleDrawer()"
    >
      <PanelLeft />
    </button>

    <div class="app-title">
      <span class="app-ic"><Rocket /></span>
      <span class="t">
        {{ APP_TITLE }}
        <span class="crumb">· {{ title }}<template v-if="planet"> · {{ planet.name }}</template></span>
      </span>
    </div>

    <div class="app-tb-spacer" />

    <div class="app-tb-tools">
      <button type="button" class="app-tb-search" aria-label="打开命令面板" title="命令面板" @click="ui.openPalette()">
        <Search />
        <span class="ph">搜索页面与工具…</span>
        <kbd class="app-kbd">{{ mod }} K</kbd>
      </button>

      <button
        type="button"
        class="app-tb-btn app-hide-680"
        :aria-label="'切换主题'"
        :title="themeTip"
        @click="prefs.cycleTheme()"
      >
        <Sun v-if="prefs.saved.theme === 'dark'" />
        <Moon v-else-if="prefs.saved.theme === 'light'" />
        <Laptop v-else />
      </button>

      <button
        type="button"
        class="app-tb-btn app-hide-680"
        aria-label="快捷操作"
        title="快捷操作"
        :aria-expanded="ui.topOpen"
        @click="ui.toggleTop()"
      >
        <Zap />
      </button>

      <button
        type="button"
        class="app-tb-btn"
        aria-label="事件面板"
        title="事件面板"
        :aria-expanded="ui.rightOpen"
        @click="ui.toggleRight()"
      >
        <Bell />
        <span v-if="feed.unreadCount" class="app-n-badge">{{ feed.unreadCount }}</span>
      </button>

      <button type="button" class="app-tb-btn" aria-label="设置" title="设置" @click="ui.openSettings('appearance')">
        <Settings2 />
      </button>
    </div>
  </header>
</template>

<script setup lang="ts">
  import { computed } from 'vue'
  import { useRoute } from 'vue-router'
  import { Bell, Laptop, Moon, PanelLeft, Rocket, Search, Settings2, Sun, Zap } from 'lucide-vue-next'
  import { APP_TITLE } from '@/config/brand'
  import { routeTitle } from '@/config/nav'
  import { useUiStore } from '@/stores/uiStore'
  import { usePrefsStore } from '@/stores/prefsStore'
  import { useGameStore } from '@/stores/gameStore'
  import { useFeedStore } from '@/stores/feedStore'

  const ui = useUiStore()
  const prefs = usePrefsStore()
  const gameStore = useGameStore()
  const feed = useFeedStore()
  const route = useRoute()

  const title = computed(() => routeTitle(route.path))
  const planet = computed(() => gameStore.currentPlanet)
  const mod = /Mac|iPhone|iPad/i.test(navigator.platform || '') ? '⌘' : 'Ctrl'
  const themeTip = computed(() => ({
    light: '切换到深色',
    dark: '切换到自动',
    auto: '切换到浅色'
  })[prefs.saved.theme])
</script>
