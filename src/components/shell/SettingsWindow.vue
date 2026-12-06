<template>
  <Teleport to="body">
    <Transition name="sw-win">
      <div v-if="ui.settingsOpen" class="sw">
        <div class="sw-scrim" @click="requestClose" />

        <section ref="windowRef" class="sw-window" role="dialog" aria-modal="true" aria-labelledby="sw-title">
          <header class="sw-titlebar">
            <span id="sw-title" class="sw-title">设置</span>
            <span class="sw-spacer" />
            <button ref="closeBtn" type="button" class="sw-close" aria-label="关闭设置" title="关闭设置" @click="requestClose">
              <X />
            </button>
          </header>

          <div class="sw-body">
            <nav class="sw-nav" aria-label="设置分组">
              <div class="sw-search">
                <Search class="sw-search-ic" aria-hidden="true" />
                <input
                  v-model="query"
                  class="sw-field"
                  type="search"
                  placeholder="搜索设置"
                  aria-label="搜索设置"
                />
              </div>

              <div class="sw-nav-list">
                <template v-for="group in navGroups" :key="group.label">
                  <div class="sw-nav-group">{{ group.label }}</div>
                  <button
                    v-for="section in group.items"
                    :key="section.id"
                    type="button"
                    class="sw-nav-item"
                    :class="{ 'is-dirty': isSectionDirty(section.id) }"
                    :aria-current="ui.settingsSection === section.id ? 'page' : 'false'"
                    @click="go(section.id)"
                  >
                    <component :is="section.icon" aria-hidden="true" />
                    <span class="sw-nav-label">{{ section.label }}</span>
                    <span class="sw-dot" aria-hidden="true" />
                  </button>
                </template>
                <p v-if="!visibleSections.length" class="sw-nav-empty">没有匹配的设置</p>
              </div>
            </nav>

            <div class="sw-main">
              <div class="sw-head">
                <h2 id="sw-page-title" ref="titleRef" tabindex="-1">{{ currentMeta.label }}</h2>
                <p>{{ currentMeta.hint }}</p>
              </div>

              <div ref="scrollRef" class="sw-scroll">
                <component :is="currentPage" />
              </div>

              <footer v-if="currentMeta.id !== 'profile' && currentMeta.id !== 'account'" class="sw-foot">
                <div class="sw-dirty" :class="{ 'is-dirty': prefs.hasDirty }">
                  <span class="sw-dot" aria-hidden="true" />
                  <span>{{ dirtyText }}</span>
                </div>

                <Transition name="sw-fade">
                  <span v-if="savedFlash" class="sw-saved" role="status">已保存</span>
                </Transition>

                <SettingsButton
                  size="sm"
                  variant="ghost"
                  :disabled="!currentGroupDirty"
                  :title="currentGroup ? '把当前页恢复到默认值' : '此页设置即时生效'"
                  @click="resetCurrent"
                >
                  恢复本页默认
                </SettingsButton>
                <SettingsButton size="sm" :disabled="!prefs.hasDirty" @click="discardEdits">
                  放弃更改
                </SettingsButton>
                <SettingsButton size="sm" variant="primary" :disabled="!prefs.hasDirty" @click="save">
                  保存
                </SettingsButton>
              </footer>

              <footer v-else class="sw-foot sw-profile-foot">
                <div class="sw-dirty" :class="{ 'is-dirty': profile.dirty }">
                  <span class="sw-dot" aria-hidden="true" />
                  <span>{{ profile.dirty ? '资料有未保存的更改' : '资料已保存' }}</span>
                </div>

                <Transition name="sw-fade">
                  <span v-if="savedFlash" class="sw-saved" role="status">已保存</span>
                </Transition>

                <SettingsButton size="sm" variant="ghost" :disabled="!profile.dirty" @click="profile.resetDraft">
                  恢复
                </SettingsButton>
                <SettingsButton size="sm" variant="primary" :disabled="!profile.dirty" @click="saveProfile">
                  保存资料
                </SettingsButton>
              </footer>
            </div>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>

  <SettingsDialog
    v-model:open="confirmClose"
    title="放弃未保存的更改？"
    description="关闭设置后，未保存的外观、背景、通知与个人资料改动将不会保留。"
    size="sm"
  >
    <template #footer>
      <SettingsButton variant="ghost" @click="confirmClose = false">继续编辑</SettingsButton>
      <SettingsButton variant="danger" @click="finishClose">放弃并关闭</SettingsButton>
    </template>
  </SettingsDialog>
</template>

<script setup lang="ts">
  import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue'
  import { Search, X } from 'lucide-vue-next'
  import { useUiStore } from '@/stores/uiStore'
  import { NOTIFICATION_KEYS, usePrefsStore } from '@/stores/prefsStore'
  import { useProfileStore } from '@/stores/profileStore'
  import ProfilePage from '@/components/settings/pages/ProfilePage.vue'
  import AccountPage from '@/components/settings/pages/AccountPage.vue'
  import AppearanceSettings from '@/components/settings/AppearanceSettings.vue'
  import BackgroundSettings from '@/features/background/BackgroundSettings.vue'
  import ShortcutsPage from '@/components/settings/pages/ShortcutsPage.vue'
  import NotificationsPage from '@/components/settings/pages/NotificationsPage.vue'
  import HintsPage from '@/components/settings/pages/HintsPage.vue'
  import GamePage from '@/components/settings/pages/GamePage.vue'
  import ModsPage from '@/components/settings/pages/ModsPage.vue'
  import DataPage from '@/components/settings/pages/DataPage.vue'
  import OnlinePanel from '@/components/settings/OnlinePanel.vue'
  import DisplayPage from '@/components/settings/pages/DisplayPage.vue'
  import AboutPage from '@/components/settings/pages/AboutPage.vue'
  import SettingsButton from '@/components/settings/ui/SettingsButton.vue'
  import SettingsDialog from '@/components/settings/ui/SettingsDialog.vue'
  import { settingsOverlayCount } from '@/components/settings/ui/settingsLayers'
  import { SETTINGS_SECTIONS, findSettingsSection, type SettingsSection, type SettingsSectionId } from '@/components/settings/settingsSections'
  import '@/styles/settings.css'

  const ui = useUiStore()
  const prefs = usePrefsStore()
  const profile = useProfileStore()

  const PAGES: Record<SettingsSectionId, Component> = {
    profile: ProfilePage,
    account: AccountPage,
    appearance: AppearanceSettings,
    background: BackgroundSettings,
    display: DisplayPage,
    shortcuts: ShortcutsPage,
    notifications: NotificationsPage,
    hints: HintsPage,
    game: GamePage,
    mods: ModsPage,
    data: DataPage,
    online: OnlinePanel,
    about: AboutPage
  }

  const query = ref('')
  const confirmClose = ref(false)
  const savedFlash = ref(false)
  const scrollRef = ref<HTMLElement | null>(null)
  const titleRef = ref<HTMLElement | null>(null)
  const closeBtn = ref<HTMLButtonElement | null>(null)
  const windowRef = ref<HTMLElement | null>(null)

  let lastFocus: HTMLElement | null = null
  let flashTimer: number | undefined

  const currentMeta = computed(() => findSettingsSection(ui.settingsSection))
  const currentPage = computed(() => PAGES[currentMeta.value.id])

  const visibleSections = computed(() => {
    const keyword = query.value.trim().toLowerCase()
    if (!keyword) return SETTINGS_SECTIONS
    return SETTINGS_SECTIONS.filter(section => (
      `${section.label} ${section.hint} ${section.group} ${section.keywords ?? ''}`.toLowerCase().includes(keyword)
    ))
  })

  const navGroups = computed(() => {
    const groups: Array<{ label: string; items: SettingsSection[] }> = []
    for (const section of visibleSections.value) {
      let group = groups.find(item => item.label === section.group)
      if (!group) {
        group = { label: section.group, items: [] }
        groups.push(group)
      }
      group.items.push(section)
    }
    return groups
  })

  const dirtyCount = computed(() => prefs.dirtyKeys.length)
  const dirtyText = computed(() => (dirtyCount.value ? `${dirtyCount.value} 项未保存` : '没有未保存的更改'))

  const currentGroup = computed<'appearance' | 'background' | 'notification' | null>(() => {
    if (currentMeta.value.id === 'appearance') return 'appearance'
    if (currentMeta.value.id === 'background') return 'background'
    if (currentMeta.value.id === 'notifications') return 'notification'
    return null
  })

  const currentGroupDirty = computed(() => {
    if (currentGroup.value === 'appearance') return prefs.appearanceDirty
    if (currentGroup.value === 'background') return prefs.backgroundDirty
    if (currentGroup.value === 'notification') {
      return NOTIFICATION_KEYS.some(key => JSON.stringify(prefs.draft[key]) !== JSON.stringify(prefs.saved[key]))
    }
    return false
  })

  function isSectionDirty(id: SettingsSectionId): boolean {
    if (id === 'profile') return profile.dirty
    if (id === 'appearance') return prefs.appearanceDirty
    if (id === 'background') return prefs.backgroundDirty
    if (id === 'notifications') {
      return NOTIFICATION_KEYS.some(key => JSON.stringify(prefs.draft[key]) !== JSON.stringify(prefs.saved[key]))
    }
    return false
  }

  function setAppInert(inert: boolean): void {
    const root = document.querySelector('.app-desktop')
    if (!root) return
    if (inert) root.setAttribute('inert', '')
    else root.removeAttribute('inert')
  }

  function go(id: SettingsSectionId): void {
    ui.settingsSection = id
    void nextTick(() => {
      if (scrollRef.value) scrollRef.value.scrollTop = 0
      titleRef.value?.focus()
    })
  }

  function save(): void {
    if (!prefs.hasDirty) return
    prefs.save()
    savedFlash.value = true
    if (flashTimer) window.clearTimeout(flashTimer)
    flashTimer = window.setTimeout(() => {
      savedFlash.value = false
    }, 1800)
  }

  async function saveProfile(): Promise<void> {
    if (!profile.dirty) return
    if (!(await profile.save())) return
    savedFlash.value = true
    if (flashTimer) window.clearTimeout(flashTimer)
    flashTimer = window.setTimeout(() => {
      savedFlash.value = false
    }, 1800)
  }

  watch([() => prefs.hasDirty, () => profile.dirty], ([prefsDirty, profileDirty]) => {
    if (prefsDirty || profileDirty) savedFlash.value = false
  })

  function discardEdits(): void {
    prefs.discard()
    savedFlash.value = false
  }

  function resetCurrent(): void {
    if (!currentGroup.value) return
    prefs.resetGroup(currentGroup.value)
  }

  function requestClose(): void {
    if (prefs.hasDirty || profile.dirty) {
      confirmClose.value = true
      return
    }
    finishClose()
  }

  function finishClose(): void {
    confirmClose.value = false
    ui.closeSettings()
  }

  function onKeydown(event: KeyboardEvent): void {
    if (!ui.settingsOpen) return
    if (settingsOverlayCount.value > 0) return
    if (document.querySelector('.sw-dlg, [data-slot="dialog-content"]')) return

    if (event.key === 'Escape') {
      event.preventDefault()
      requestClose()
      return
    }
    if (event.key !== 'Tab') return

    const root = windowRef.value
    if (!root) return
    const list = Array.from(root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
    )).filter(el => el.offsetParent !== null)
    if (!list.length) return
    const first = list[0]!
    const last = list[list.length - 1]!
    if (event.shiftKey && (document.activeElement === first || document.activeElement === root)) {
      event.preventDefault()
      last.focus()
      return
    }
    if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  watch(() => ui.settingsOpen, async (open, wasOpen) => {
    if (open) {
      lastFocus = document.activeElement as HTMLElement | null
      prefs.beginEdit()
      profile.init()
      profile.beginEdit()
      query.value = ''
      confirmClose.value = false
      savedFlash.value = false
      if (!SETTINGS_SECTIONS.some(section => section.id === ui.settingsSection)) {
        ui.settingsSection = 'profile'
      }
      await nextTick()
      if (scrollRef.value) scrollRef.value.scrollTop = 0
      closeBtn.value?.focus()
      setAppInert(true)
      return
    }
    if (wasOpen) {
      setAppInert(false)
      prefs.discard()
      profile.discard()
      confirmClose.value = false
      savedFlash.value = false
      if (flashTimer) window.clearTimeout(flashTimer)
      lastFocus?.focus?.()
      lastFocus = null
    }
  }, { immediate: true })

  onMounted(() => {
    window.addEventListener('keydown', onKeydown, true)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeydown, true)
    setAppInert(false)
    if (flashTimer) window.clearTimeout(flashTimer)
  })
</script>
