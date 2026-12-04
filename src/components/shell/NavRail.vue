<template>
  <nav class="app-rail" :inert="ui.sideOverlayOpen" aria-label="主导航" data-tutorial="navigation">
    <button class="app-mark" type="button" title="启动台" aria-label="启动台" @click="router.push('/')">
      <Rocket />
    </button>
    <div class="app-rail-sep" aria-hidden="true" />
    <div class="app-rail-group" role="group" aria-label="页面">
      <button
        v-for="item in navItems"
        :key="item.path"
        type="button"
        class="app-rail-btn"
        :aria-current="isActive(item.path) ? 'page' : undefined"
        :title="item.label"
        :aria-label="item.label"
        @click="navigate(item.path)"
      >
        <component :is="item.icon" />
      </button>
    </div>
    <div class="app-rail-spacer" />
    <div class="app-rail-sep" aria-hidden="true" />
    <button
      type="button"
      class="app-rail-avatar"
      data-account-avatar
      :aria-label="'账户与基座菜单'"
      :aria-expanded="accountOpen"
      title="账户与基座菜单"
      @click="accountOpen = !accountOpen"
    >
      {{ initial }}
      <span v-if="hasLocalSave" class="app-rail-dot" aria-hidden="true" />
    </button>
    <AccountMenu :open="accountOpen" @close="accountOpen = false" />
  </nav>
</template>

<script setup lang="ts">
  import { computed, ref } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { Rocket } from 'lucide-vue-next'
  import { toast } from 'vue-sonner'
  import { SHELL_NAV } from '@/config/nav'
  import { useUiStore } from '@/stores/uiStore'
  import { useGameStore, hasLocalSave } from '@/stores/gameStore'
  import { useNetStore } from '@/stores/netStore'
  import AccountMenu from './AccountMenu.vue'

  const ui = useUiStore()
  const gameStore = useGameStore()
  const netStore = useNetStore()
  const route = useRoute()
  const router = useRouter()
  const accountOpen = ref(false)
  const navItems = SHELL_NAV

  const initial = computed(() => {
    const name = netStore.name || gameStore.player.name || 'A'
    return Array.from(name.trim())[0]?.toUpperCase() || 'A'
  })

  function isActive(path: string): boolean {
    if (path === '/base') return route.path === '/base'
    return route.path === path
  }

  function navigate(path: string): void {
    if (!gameStore.player.privacyAgreed) {
      toast.info('请先在启动台同意隐私协议')
      void router.push('/')
      return
    }
    void router.push(path)
  }
</script>
