<template>
  <Teleport to="body">
    <Transition name="sw">
      <section v-if="ui.settingsOpen" class="app-settings" role="dialog" aria-modal="true" aria-label="设置">
        <header class="app-sw-titlebar">
          <span class="app-sw-title">设置</span>
          <span class="sp" />
          <button type="button" class="app-tb-btn" aria-label="关闭设置" title="关闭设置" @click="requestClose">
            <X />
          </button>
        </header>

        <div class="app-sw-body">
          <nav class="app-sw-nav" aria-label="设置分组">
            <button
              v-for="section in sections"
              :key="section.id"
              type="button"
              class="app-sw-nav-item"
              :class="{ active: ui.settingsSection === section.id }"
              @click="go(section.id)"
            >
              <component :is="section.icon" />
              {{ section.label }}
              <span v-if="section.id === 'appearance' && prefs.appearanceDirty" class="dirty-dot" />
              <span v-if="section.id === 'background' && prefs.backgroundDirty" class="dirty-dot" />
            </button>
          </nav>

          <div class="app-sw-main">
            <div ref="scrollRef" class="app-sw-scroll">
              <section id="settings-appearance" class="app-sw-section">
                <h2>外观</h2>
                <p>主题、平台、强调色、材质与动效。</p>
                <AppearanceSettings />
              </section>

              <section id="settings-background" class="app-sw-section">
                <h2>背景</h2>
                <p>为整个应用窗口设置图片、纯色或幻灯片背景。</p>
                <BackgroundSettings />
              </section>

              <section class="app-sw-section app-sw-legacy">
                <SettingsView embedded />
              </section>
            </div>

            <footer class="app-sw-foot">
              <div class="dirty-info" :class="{ dirty: prefs.hasDirty }">
                <span class="dirty-dot" />
                <span>{{ prefs.hasDirty ? `${prefs.dirtyKeys.length} 项未保存` : '没有未保存的更改' }}</span>
              </div>
              <button
                type="button"
                class="app-btn ghost sm"
                :disabled="!currentGroupDirty"
                @click="resetCurrent"
              >
                恢复本页默认
              </button>
              <button type="button" class="app-btn sm" :disabled="!prefs.hasDirty" @click="discard">
                放弃更改
              </button>
              <button type="button" class="app-btn primary sm" :disabled="!prefs.hasDirty" @click="save">
                保存
              </button>
            </footer>
          </div>
        </div>
      </section>
    </Transition>
  </Teleport>

  <AlertDialog v-model:open="confirmClose">
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>放弃未保存的更改？</AlertDialogTitle>
        <AlertDialogDescription>关闭设置后，外观与背景的改动将不会保留。</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>继续编辑</AlertDialogCancel>
        <AlertDialogAction @click="finishClose">放弃并关闭</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>

<script setup lang="ts">
  import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
  import {
    Image as ImageIcon, Info, Keyboard, LayoutGrid, MonitorCog, Palette, Plug, SlidersHorizontal, Sun, X
  } from 'lucide-vue-next'
  import { useUiStore } from '@/stores/uiStore'
  import { usePrefsStore } from '@/stores/prefsStore'
  import AppearanceSettings from '@/components/settings/AppearanceSettings.vue'
  import BackgroundSettings from '@/features/background/BackgroundSettings.vue'
  import SettingsView from '@/views/SettingsView.vue'
  import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'

  const ui = useUiStore()
  const prefs = usePrefsStore()
  const scrollRef = ref<HTMLElement | null>(null)
  const confirmClose = ref(false)

  const sections = [
    { id: 'appearance', label: '外观', icon: Palette },
    { id: 'background', label: '背景', icon: ImageIcon },
    { id: 'shortcuts', label: '快捷键', icon: Keyboard },
    { id: 'data', label: '数据管理', icon: LayoutGrid },
    { id: 'online', label: '联机', icon: Plug },
    { id: 'game', label: '游戏设置', icon: MonitorCog },
    { id: 'notifications', label: '通知', icon: SlidersHorizontal },
    { id: 'hints', label: '提示与引导', icon: Info },
    { id: 'display', label: '显示', icon: Sun },
    { id: 'about', label: '关于', icon: Info }
  ]

  const groupOf = computed<'appearance' | 'background' | 'notification' | null>(() => {
    if (ui.settingsSection === 'appearance') return 'appearance'
    if (ui.settingsSection === 'background') return 'background'
    if (ui.settingsSection === 'notifications') return 'notification'
    return null
  })

  const currentGroupDirty = computed(() => {
    const group = groupOf.value
    if (group === 'appearance') return prefs.appearanceDirty
    if (group === 'background') return prefs.backgroundDirty
    if (group === 'notification') {
      return ['notification.browser', 'notification.inApp', 'notification.suppressInFocus',
        'notification.types.construction', 'notification.types.research', 'notification.types.unlock'
      ].some(key => JSON.stringify((prefs.draft as unknown as Record<string, unknown>)[key])
        !== JSON.stringify((prefs.saved as unknown as Record<string, unknown>)[key]))
    }
    return false
  })

  function go(id: string): void {
    ui.settingsSection = id
    const target = document.getElementById(`settings-${id}`)
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function resetCurrent(): void {
    const group = groupOf.value
    if (group) prefs.resetGroup(group)
  }

  function save(): void {
    prefs.save()
  }

  function discard(): void {
    prefs.discard()
  }

  function requestClose(): void {
    if (prefs.hasDirty) {
      confirmClose.value = true
      return
    }
    finishClose()
  }

  function finishClose(): void {
    confirmClose.value = false
    prefs.discard()
    ui.closeSettings()
  }

  function onKeydown(event: KeyboardEvent): void {
    if (!ui.settingsOpen) return
    if (event.key === 'Escape') {
      event.preventDefault()
      if (confirmClose.value) confirmClose.value = false
      else requestClose()
    }
  }

  watch(() => ui.settingsOpen, async open => {
    if (!open) return
    prefs.beginEdit()
    await nextTick()
    const first = document.getElementById(`settings-${ui.settingsSection}`)
    if (first && scrollRef.value) {
      scrollRef.value.scrollTop = 0
    }
  })

  onMounted(() => window.addEventListener('keydown', onKeydown, true))
  onUnmounted(() => window.removeEventListener('keydown', onKeydown, true))
</script>

<style scoped>
  .app-settings {
    position: fixed;
    inset: 0;
    z-index: 220;
    display: flex;
    flex-direction: column;
    background: color-mix(in srgb, var(--window-solid) 92%, transparent);
    backdrop-filter: blur(18px) saturate(1.08);
    color: var(--text-1);
  }

  .app-sw-titlebar {
    flex: none;
    height: 42px;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 14px;
    border-bottom: 1px solid var(--line);
  }

  .app-sw-titlebar .sp {
    flex: 1;
  }

  .app-sw-title {
    font-size: var(--fs-13);
    font-weight: 650;
  }

  .app-sw-body {
    flex: 1;
    min-height: 0;
    display: flex;
  }

  .app-sw-nav {
    flex: none;
    width: 200px;
    padding: 10px 8px;
    border-right: 1px solid var(--line);
    overflow-y: auto;
  }

  .app-sw-nav-item {
    width: 100%;
    min-height: 34px;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 9px;
    border-radius: var(--r-nav);
    color: var(--text-2);
    font-size: var(--fs-12);
    text-align: left;
    position: relative;
    cursor: pointer;
  }

  .app-sw-nav-item:hover {
    background: var(--hover);
    color: var(--text-1);
  }

  .app-sw-nav-item.active {
    background: var(--accent-soft);
    color: var(--accent-ink);
    font-weight: 600;
  }

  .app-sw-nav-item svg {
    width: 15px;
    height: 15px;
  }

  .app-sw-main {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .app-sw-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 18px 22px 26px;
    scrollbar-gutter: stable;
  }

  .app-sw-section {
    max-width: 980px;
    margin: 0 auto 22px;
    scroll-margin-top: 12px;
  }

  .app-sw-section h2 {
    font-size: var(--fs-16);
    font-weight: 680;
    letter-spacing: -0.01em;
  }

  .app-sw-section > p {
    margin: 3px 0 12px;
    color: var(--text-3);
    font-size: var(--fs-11);
  }

  .app-sw-legacy :deep(.container) {
    padding: 0;
  }

  .app-sw-foot {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 9px 14px;
    border-top: 1px solid var(--line);
    background: var(--chrome-solid);
  }

  .dirty-info {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--text-3);
    font-size: var(--fs-11);
  }

  .dirty-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--text-3);
    opacity: 0.4;
  }

  .dirty-info.dirty .dirty-dot,
  .app-sw-nav-item .dirty-dot {
    background: var(--accent);
    opacity: 1;
  }

  .app-sw-nav-item .dirty-dot {
    margin-left: auto;
  }

  .sw-enter-active,
  .sw-leave-active {
    transition: opacity 0.18s ease, transform 0.18s ease;
  }

  .sw-enter-from,
  .sw-leave-to {
    opacity: 0;
    transform: scale(0.99);
  }

  @media (max-width: 680px) {
    .app-sw-body {
      flex-direction: column;
    }

    .app-sw-nav {
      width: 100%;
      display: flex;
      gap: 4px;
      overflow-x: auto;
      border-right: 0;
      border-bottom: 1px solid var(--line);
      padding: 7px 8px;
    }

    .app-sw-nav-item {
      width: auto;
      flex: none;
      white-space: nowrap;
    }

    .app-sw-scroll {
      padding: 14px 12px 20px;
    }

    .app-sw-foot {
      flex-wrap: wrap;
    }

    .dirty-info {
      flex-basis: 100%;
    }
  }
</style>
