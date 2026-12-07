<template>
  <TooltipProvider :delay-duration="650" :skip-delay-duration="0">
    <div class="app-desktop" :class="{ 'is-login': isLogin, 'is-galaxy': isGalaxy, 'is-overview': isOverview }">
    <div class="app-window">
      <NavRail />
      <NavDrawer v-if="!isLogin && !isGalaxy" />
      <main id="appMain" class="app-main" :inert="ui.drawerOpen && ui.mqState.drawer">
        <TitleBar />
        <QuickActionsBar v-if="!isLogin && !isGalaxy" />
        <div class="app-content">
          <section class="app-main-card" :class="{ 'is-login': isLogin }" :inert="ui.rightOpen && ui.mqState.right">
            <div :class="pageClass">
              <RouterView v-slot="{ Component }">
                <Transition name="page" mode="out-in">
                  <component :is="Component" />
                </Transition>
              </RouterView>
            </div>
          </section>
          <RightDrawer />
        </div>
        <ActivityLog />
        <StatusBar v-if="!isLogin && !isGalaxy" />
      </main>
      <div v-if="ui.sideOverlayOpen" class="app-side-scrim" @click="ui.closeSideOverlays()" />
    </div>

    <ToolPanels v-if="!isLogin && !isGalaxy" />
    <CommandPalette />
    <SettingsWindow />
    <ModSyncDialog />
    <GuideOverlay v-if="!isGalaxy" />
    <HintToast v-if="!isGalaxy" />
    <Sonner position="top-center" />
    </div>
  </TooltipProvider>
</template>

<script setup lang="ts">
  import { computed, onMounted, watch } from 'vue'
  import { RouterView, useRoute, useRouter } from 'vue-router'
  import NavRail from './NavRail.vue'
  import NavDrawer from './NavDrawer.vue'
  import TitleBar from './TitleBar.vue'
  import QuickActionsBar from './QuickActionsBar.vue'
  import RightDrawer from './RightDrawer.vue'
  import ActivityLog from './ActivityLog.vue'
  import StatusBar from './StatusBar.vue'
  import ToolPanels from './ToolPanels.vue'
  import CommandPalette from './CommandPalette.vue'
  import SettingsWindow from './SettingsWindow.vue'
  import ModSyncDialog from './ModSyncDialog.vue'
  import GuideOverlay from '@/components/guide/GuideOverlay.vue'
  import HintToast from '@/components/notifications/HintToast.vue'
  import Sonner from '@/components/ui/sonner/Sonner.vue'
  import { TooltipProvider } from '@/components/ui/tooltip'
  import { useUiStore } from '@/stores/uiStore'
  import { useGameRuntime } from '@/composables/useGameRuntime'
  import { useShellShortcuts } from '@/composables/useShellShortcuts'
  import { useProfileStore } from '@/stores/profileStore'

  const ui = useUiStore()
  const route = useRoute()
  const router = useRouter()

  // 登录页（首页）独立全屏：隐藏六区壳的导航、标题栏与状态栏，页面铺满整个窗口
  const isLogin = computed(() => route.path === '/')
  // 星图同样使用全屏画布，壳层只保留全局快捷键与非视觉服务。
  const isGalaxy = computed(() => route.path === '/galaxy')
  // 总览页把氛围层铺到整个窗口，内容区不再作为一块深色面板盖住用户背景。
  const isOverview = computed(() => route.path === '/overview')

  useGameRuntime()
  useShellShortcuts()
  useProfileStore().init()
  ui.initMedia()

  const pageClass = computed(() => {
    if (route.path === '/base' || route.path === '/galaxy' || route.path === '/overview') {
      return 'app-page-scroll app-page-scroll--flush app-page-scroll--contain'
    }
    if (route.path === '/') return 'app-page-scroll app-page-scroll--flush'
    return 'app-page-scroll'
  })

  watch(
    () => route.path,
    path => {
      if (path === '/' || path === '/galaxy') {
        // 登录页/星图页不渲染壳层侧栏与抽屉，先收起，避免遗留遮罩或 inert 状态
        ui.closeDrawer()
        ui.closeRight()
      }
      if (path !== '/settings') return
      ui.openSettings('appearance')
      void router.replace('/overview')
    },
    { immediate: true }
  )

  onMounted(() => {
    ui.initMedia()
  })
</script>
