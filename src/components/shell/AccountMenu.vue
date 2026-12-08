<template>
  <Teleport to="body">
    <div
      v-if="open"
      id="account-menu"
      ref="root"
      class="app-account-menu"
      role="menu"
      aria-label="账户与基座菜单"
      :style="{ left: `${pos.left}px`, top: `${pos.top}px`, visibility: placed ? 'visible' : 'hidden' }"
      @keydown="onKeydown"
    >
      <div class="acc-head">
        <span class="acc-avatar">
          <img v-if="profile.avatarUrl" :src="profile.avatarUrl" alt="" />
          <template v-else>{{ profile.initial }}</template>
        </span>
        <div class="acc-main">
          <div class="acc-name-row">
            <b>{{ profile.displayName }}</b>
            <span class="acc-badge">{{ online ? '联机' : '本机' }}</span>
          </div>
          <span class="acc-sub">{{ statusLine }}</span>
        </div>
        <button type="button" class="acc-edit" role="menuitem" title="编辑资料" @click="go('profile')">
          编辑
        </button>
      </div>

      <button type="button" class="acc-id" :title="displayId" :aria-label="online ? '复制账号 ID' : '复制本机 ID'" @click="copyId">
        <span>{{ online ? '账号 ID' : '本机 ID' }}</span>
        <code>{{ online ? (netStore.accountId || '—') : profile.shortId }}</code>
        <Check v-if="copied" />
        <Copy v-else />
      </button>
      <div class="acc-sep" />

      <div class="acc-label">账户</div>
      <button type="button" class="acc-item" role="menuitem" @click="go('profile')">
        <UserRound />
        个人资料
        <span class="acc-meta">昵称 / 头像</span>
      </button>
      <button type="button" class="acc-item" role="menuitem" @click="go('account')">
        <ShieldCheck />
        账号管理
        <span class="acc-meta">{{ online ? '设备 / 密码' : '绑定联机账号' }}</span>
      </button>
      <button type="button" class="acc-item" role="menuitem" @click="go('appearance')">
        <Settings2 />
        设置
        <span class="acc-meta">外观与材质</span>
      </button>

      <div class="acc-label">个性化</div>
      <button type="button" class="acc-item" role="menuitem" @click="cycleTheme">
        <Sun />
        切换主题
        <span class="acc-meta">{{ themeLabel }}</span>
      </button>
      <button type="button" class="acc-item" role="menuitem" @click="go('background')">
        <ImageIcon />
        背景设置
      </button>
      <button type="button" class="acc-item" role="menuitem" @click="handleGuide">
        <Compass />
        {{ guideLabel }}
      </button>

      <div class="acc-label">关于</div>
      <button type="button" class="acc-item" role="menuitem" @click="go('about')">
        <Info />
        关于本作
      </button>

      <template v-if="netStore.enabled">
        <div class="acc-sep" />
        <button type="button" class="acc-item danger" role="menuitem" @click="disconnect">
          <LogOut />
          断开联机
        </button>
      </template>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
  import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
  import { useRouter } from 'vue-router'
  import {
    Check,
    Compass,
    Copy,
    Image as ImageIcon,
    Info,
    LogOut,
    Settings2,
    ShieldCheck,
    Sun,
    UserRound
  } from 'lucide-vue-next'
  import { toast } from 'vue-sonner'
  import { useUiStore } from '@/stores/uiStore'
  import { usePrefsStore } from '@/stores/prefsStore'
  import { useNetStore } from '@/stores/netStore'
  import { useProfileStore } from '@/stores/profileStore'
  import { copyText } from '@/features/profile/clipboard'
  import { useGuide } from '@/composables/useGuide'

  const props = defineProps<{ open: boolean }>()
  const emit = defineEmits<{ (e: 'close'): void }>()

  const ui = useUiStore()
  const prefs = usePrefsStore()
  const netStore = useNetStore()
  const profile = useProfileStore()
  const router = useRouter()
  const { isGuideRunning, hasRunningRecord, startGuide, resumeGuide } = useGuide()

  const root = ref<HTMLElement | null>(null)
  const pos = ref({ left: 0, top: 0 })
  const placed = ref(false)
  const copied = ref(false)
  let copiedTimer: number | undefined
  let lastFocus: HTMLElement | null = null
  let restoreFocus = false

  const online = computed(() => Boolean(netStore.account))
  const displayId = computed(() => (online.value ? netStore.accountId : profile.saved.userId))
  const statusLine = computed(() => {
    if (!online.value) return '本机存档 · 仅此设备'
    return netStore.isOnline ? '联机中' : '联机离线'
  })
  const themeLabel = computed(() => ({ light: '浅色', dark: '深色', auto: '自动' })[prefs.saved.theme])
  const guideLabel = computed(() => (isGuideRunning.value || hasRunningRecord.value ? '继续引导' : '新手引导'))

  function triggerElement(): HTMLElement | null {
    return document.querySelector<HTMLElement>('[data-account-avatar]')
  }

  function place(): void {
    const menu = root.value
    if (!menu) return
    const trigger = triggerElement()
    const triggerRect = trigger?.getBoundingClientRect()
    const margin = 8
    const gap = 10
    const vw = window.innerWidth
    const vh = window.innerHeight
    const width = menu.offsetWidth || 276
    const height = menu.offsetHeight || 280

    let left = triggerRect ? triggerRect.right + gap : 72
    if (left + width > vw - margin) left = Math.max(margin, vw - width - margin)
    if (left < margin) left = margin

    let top = triggerRect
      ? (vw <= 680 ? triggerRect.top - height - gap : triggerRect.bottom - height)
      : vh - height - 12
    if (top < margin) top = margin
    if (top + height > vh - margin) top = Math.max(margin, vh - height - margin)

    pos.value = { left, top }
    placed.value = true
  }

  function focusFirst(): void {
    let attempts = 0
    const tryFocus = (): void => {
      const first = root.value?.querySelector<HTMLElement>('.acc-item')
      if (first) {
        first.focus()
        if (document.activeElement === first) return
      }
      attempts += 1
      if (attempts < 4) window.requestAnimationFrame(tryFocus)
    }
    tryFocus()
  }

  function onViewportChange(): void {
    place()
  }

  function addListeners(): void {
    window.addEventListener('resize', onViewportChange)
    document.addEventListener('scroll', onViewportChange, true)
  }

  function removeListeners(): void {
    window.removeEventListener('resize', onViewportChange)
    document.removeEventListener('scroll', onViewportChange, true)
  }

  function closeMenu(shouldRestoreFocus = false): void {
    restoreFocus = shouldRestoreFocus
    emit('close')
  }

  function go(section: string): void {
    closeMenu()
    triggerElement()?.focus()
    ui.openSettings(section)
  }

  function cycleTheme(): void {
    prefs.cycleTheme()
  }

  function handleGuide(): void {
    closeMenu()
    if (isGuideRunning.value || hasRunningRecord.value) void resumeGuide()
    else void startGuide('restart')
  }

  function disconnect(): void {
    closeMenu()
    netStore.disconnect()
    void router.push('/')
  }

  async function copyId(): Promise<void> {
    const id = displayId.value
    if (!id) {
      toast.error('账号 ID 尚未加载')
      return
    }
    if (!await copyText(id)) {
      toast.error('复制失败，请手动选择 ID')
      return
    }
    copied.value = true
    toast.success(online.value ? '已复制账号 ID' : '已复制本机 ID')
    if (copiedTimer) window.clearTimeout(copiedTimer)
    copiedTimer = window.setTimeout(() => { copied.value = false }, 1600)
  }

  function menuItems(): HTMLElement[] {
    const items = root.value?.querySelectorAll<HTMLElement>('.acc-item, .acc-edit, .acc-id') ?? []
    return Array.from(items).filter(item => item.offsetParent !== null)
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      closeMenu(true)
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return
    const items = menuItems()
    if (!items.length) return
    event.preventDefault()
    const current = document.activeElement as HTMLElement | null
    const index = current ? items.indexOf(current) : -1
    let next = 0
    if (event.key === 'End') next = items.length - 1
    else if (event.key === 'Home') next = 0
    else if (event.key === 'ArrowDown') next = index < 0 ? 0 : (index + 1) % items.length
    else next = index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length
    items[next]?.focus()
  }

  function onGlobalKeydown(event: KeyboardEvent): void {
    if (!props.open || event.key !== 'Escape' || event.defaultPrevented) return
    const target = event.target as Node | null
    if (root.value?.contains(target)) return
    event.preventDefault()
    closeMenu(true)
  }

  function onPointerDown(event: PointerEvent): void {
    if (!props.open) return
    const target = event.target as Node | null
    if (root.value?.contains(target)) return
    if (triggerElement()?.contains(target)) return
    closeMenu()
  }

  watch(() => props.open, async (open) => {
    if (open) {
      lastFocus = document.activeElement as HTMLElement | null
      restoreFocus = false
      placed.value = false
      await nextTick()
      place()
      await nextTick()
      focusFirst()
      addListeners()
      document.addEventListener('keydown', onGlobalKeydown, true)
      return
    }
    removeListeners()
    document.removeEventListener('keydown', onGlobalKeydown, true)
    if (restoreFocus) {
      restoreFocus = false
      await nextTick()
      ;(triggerElement() ?? lastFocus)?.focus?.()
    }
    lastFocus = null
  }, { immediate: true })

  onMounted(() => document.addEventListener('pointerdown', onPointerDown))
  onBeforeUnmount(() => {
    document.removeEventListener('pointerdown', onPointerDown)
    document.removeEventListener('keydown', onGlobalKeydown, true)
    removeListeners()
    if (copiedTimer) window.clearTimeout(copiedTimer)
  })
</script>

<style scoped>
  .app-account-menu {
    position: fixed;
    z-index: 240;
    width: 276px;
    max-width: calc(100vw - 16px);
    max-height: calc(100vh - 16px);
    padding: 5px;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-card);
    background: var(--pop-bg);
    color: var(--text-1);
    box-shadow: var(--shadow-pop);
    backdrop-filter: var(--pop-blur);
    overflow-y: auto;
    overscroll-behavior: contain;
    transform-origin: bottom left;
    animation: acc-in 0.12s ease-out;
  }

  @keyframes acc-in {
    from { opacity: 0; transform: translateY(4px) scale(0.99); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }

  .acc-head {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px;
  }

  .acc-avatar {
    width: 34px;
    height: 34px;
    flex: none;
    border-radius: 50%;
    display: grid;
    place-items: center;
    overflow: hidden;
    background: #9c4f1f;
    color: #fff;
    font-weight: 650;
    border: 1px solid var(--line-strong);
  }

  .acc-avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .acc-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .acc-name-row {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .acc-name-row b {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--fs-12);
    font-weight: 650;
  }

  .acc-badge {
    flex: none;
    padding: 1px 5px;
    border: 1px solid var(--line);
    border-radius: 4px;
    color: var(--text-3);
    font-size: 10px;
    line-height: 1.35;
  }

  .acc-sub {
    margin-top: 2px;
    color: var(--text-3);
    font-size: 10px;
  }

  .acc-edit {
    flex: none;
    min-height: 24px;
    padding: 2px 8px;
    border: 1px solid var(--line-strong);
    border-radius: 6px;
    background: none;
    color: var(--text-2);
    font-size: 10px;
    white-space: nowrap;
    cursor: pointer;
  }

  .acc-edit:hover {
    border-color: var(--line-strong);
    background: var(--hover);
    color: var(--text-1);
  }

  .acc-id {
    width: calc(100% - 10px);
    margin: 0 5px 3px;
    min-height: 25px;
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 4px 8px;
    border: 1px solid var(--line);
    border-radius: 5px;
    background: var(--surface-3);
    color: var(--text-2);
    text-align: left;
    cursor: pointer;
    font-size: 10px;
  }

  .acc-id:hover {
    border-color: var(--line-strong);
    background: var(--hover);
    color: var(--text-2);
  }

  .acc-id code {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-2);
    font: 500 10px/1.4 ui-monospace, Consolas, monospace;
  }

  .acc-id svg {
    flex: none;
    width: 11px;
    height: 11px;
    color: var(--accent-ink);
  }

  .acc-label {
    padding: 6px 9px 2px;
    color: var(--text-3);
    font-size: 10px;
  }

  .acc-item {
    width: 100%;
    min-height: 34px;
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 6px 9px;
    border: 0;
    background: none;
    border-radius: 5px;
    color: var(--text-1);
    font-size: var(--fs-12);
    text-align: left;
    cursor: pointer;
  }

  .acc-item:hover,
  .acc-item:focus-visible {
    background: var(--hover);
  }

  .acc-item.danger {
    color: var(--danger);
  }

  .acc-item svg {
    width: 15px;
    height: 15px;
    flex: none;
  }

  .acc-meta {
    margin-left: auto;
    min-width: 0;
    max-width: 96px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-2);
    font-size: 10px;
  }

  .acc-sep {
    height: 1px;
    margin: 4px 7px;
    background: var(--line);
  }

  @media (max-width: 640px) {
    .app-account-menu {
      width: min(300px, calc(100vw - 16px));
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .app-account-menu {
      animation: none;
    }
  }
</style>
