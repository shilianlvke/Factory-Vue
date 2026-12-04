<template>
  <Teleport to="body">
    <div v-if="open" ref="root" class="app-account-menu" role="menu" aria-label="账户与基座菜单">
      <div class="acc-head">
        <span class="acc-avatar">{{ initial }}</span>
        <div class="acc-main">
          <b>{{ playerName }}</b>
          <span>{{ netStore.enabled ? (netStore.isOnline ? '联机中' : '离线') : '本地存档' }}</span>
        </div>
      </div>
      <button type="button" class="acc-item" role="menuitem" @click="go('appearance')">
        <Settings2 /> 设置
      </button>
      <button type="button" class="acc-item" role="menuitem" @click="cycleTheme">
        <Sun /> 切换主题（{{ themeLabel }}）
      </button>
      <button type="button" class="acc-item" role="menuitem" @click="go('background')">
        <ImageIcon /> 背景设置
      </button>
      <button type="button" class="acc-item" role="menuitem" @click="handleGuide">
        <Compass /> {{ guideLabel }}
      </button>
      <button type="button" class="acc-item" role="menuitem" @click="go('about')">
        <Info /> 关于
      </button>
      <button v-if="netStore.enabled" type="button" class="acc-item danger" role="menuitem" @click="disconnect">
        <LogOut /> 断开联机
      </button>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
  import { computed, onMounted, onUnmounted, ref } from 'vue'
  import { useRouter } from 'vue-router'
  import { Compass, Image as ImageIcon, Info, LogOut, Settings2, Sun } from 'lucide-vue-next'
  import { useUiStore } from '@/stores/uiStore'
  import { usePrefsStore } from '@/stores/prefsStore'
  import { useGameStore } from '@/stores/gameStore'
  import { useNetStore } from '@/stores/netStore'
  import { useGuide } from '@/composables/useGuide'

  const props = defineProps<{ open: boolean }>()
  const emit = defineEmits<{ (e: 'close'): void }>()

  const ui = useUiStore()
  const prefs = usePrefsStore()
  const gameStore = useGameStore()
  const netStore = useNetStore()
  const router = useRouter()
  const { isGuideRunning, hasRunningRecord, startGuide, resumeGuide } = useGuide()

  const root = ref<HTMLElement | null>(null)
  const playerName = computed(() => netStore.name || gameStore.player.name || '指挥官')
  const initial = computed(() => Array.from(playerName.value.trim())[0]?.toUpperCase() || 'A')
  const themeLabel = computed(() => ({ light: '浅色', dark: '深色', auto: '自动' })[prefs.saved.theme])
  const guideLabel = computed(() => (isGuideRunning.value || hasRunningRecord.value ? '继续引导' : '新手引导'))

  function go(section: string): void {
    ui.openSettings(section)
    emit('close')
  }

  function cycleTheme(): void {
    prefs.cycleTheme()
  }

  function handleGuide(): void {
    if (isGuideRunning.value || hasRunningRecord.value) void resumeGuide()
    else void startGuide('restart')
    emit('close')
  }

  function disconnect(): void {
    netStore.disconnect()
    emit('close')
    // 退出登录回到主菜单（登录页），本次会话已由上一步关闭
    void router.push('/')
  }

  function onPointerDown(event: PointerEvent): void {
    if (!props.open) return
    const target = event.target as Node | null
    if (root.value?.contains(target)) return
    const railAvatar = document.querySelector('[data-account-avatar]')
    if (railAvatar?.contains(target)) return
    emit('close')
  }

  onMounted(() => document.addEventListener('pointerdown', onPointerDown))
  onUnmounted(() => document.removeEventListener('pointerdown', onPointerDown))
</script>

<style scoped>
  .app-account-menu {
    position: fixed;
    left: 72px;
    bottom: 12px;
    z-index: 120;
    width: 236px;
    padding: 6px;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-card);
    background: var(--pop-bg);
    color: var(--text-1);
    box-shadow: var(--shadow-pop);
    backdrop-filter: var(--pop-blur);
  }

  .acc-head {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 8px;
    margin-bottom: 4px;
    border-bottom: 1px solid var(--line);
  }

  .acc-avatar {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: #b45f27;
    color: #fff;
    font-weight: 650;
  }

  .acc-main {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .acc-main b {
    font-size: var(--fs-12);
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .acc-main span {
    font-size: 10px;
    color: var(--text-3);
  }

  .acc-item {
    width: 100%;
    min-height: 34px;
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 6px 9px;
    border-radius: var(--r-nav);
    color: var(--text-2);
    font-size: var(--fs-12);
    text-align: left;
    cursor: pointer;
  }

  .acc-item:hover {
    background: var(--hover);
    color: var(--text-1);
  }

  .acc-item.danger {
    color: var(--danger);
  }

  .acc-item svg {
    width: 15px;
    height: 15px;
  }

  @media (max-width: 680px) {
    .app-account-menu {
      left: 8px;
      bottom: 64px;
      width: min(260px, calc(100vw - 16px));
    }
  }
</style>
