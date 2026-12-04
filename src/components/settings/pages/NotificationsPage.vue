<template>
  <div class="sw-page-body">
    <SettingsCard title="通知" hint="管理浏览器通知与游戏内页面提示。">
      <SettingRow
        title="浏览器通知"
        :desc="t('settings.browserPermission')"
        :dirty="dirty('notification.browser')"
      >
        <SettingSwitch
          :model-value="prefs.draft['notification.browser']"
          label="浏览器通知"
          @update:model-value="handleBrowserSwitch"
        />
      </SettingRow>

      <SettingRow
        title="页面聚焦时不发送浏览器通知"
        desc="应用窗口处于前台时，跳过系统级通知。"
        :dirty="dirty('notification.suppressInFocus')"
        :disabled="!prefs.draft['notification.browser']"
      >
        <SettingSwitch
          :model-value="prefs.draft['notification.suppressInFocus']"
          label="页面聚焦时不发送浏览器通知"
          :disabled="!prefs.draft['notification.browser']"
          @update:model-value="updateSuppressSetting"
        />
      </SettingRow>

      <SettingRow
        title="页面内通知"
        :desc="t('settings.inAppNotificationsDesc')"
        :dirty="dirty('notification.inApp')"
      >
        <SettingSwitch
          :model-value="prefs.draft['notification.inApp']"
          label="页面内通知"
          @update:model-value="updateInAppSetting"
        />
      </SettingRow>
    </SettingsCard>

    <section class="sw-card">
      <div
        class="sw-card-head sw-card-head-btn"
        role="button"
        tabindex="0"
        :aria-expanded="isTypesExpanded && !areMainSwitchesOff"
        :aria-disabled="areMainSwitchesOff"
        @click="toggleTypes"
        @keydown.enter.prevent="toggleTypes"
        @keydown.space.prevent="toggleTypes"
      >
        <div class="sw-card-head-text">
          <h3>{{ t('settings.notificationTypes') }}</h3>
          <p>{{ typesHint }}</p>
        </div>
        <ChevronDown class="sw-chev" :class="{ 'is-open': isTypesExpanded && !areMainSwitchesOff }" aria-hidden="true" />
      </div>

      <template v-if="isTypesExpanded && !areMainSwitchesOff">
        <SettingRow
          title="建筑完成"
          desc="建筑或升级完成时提醒。"
          :dirty="dirty('notification.types.construction')"
        >
          <SettingSwitch
            :model-value="prefs.draft['notification.types.construction']"
            label="建筑完成通知"
            @update:model-value="(value: boolean) => updateTypeSetting('construction', value)"
          />
        </SettingRow>
        <SettingRow
          title="研究完成"
          desc="科技研究完成时提醒。"
          :dirty="dirty('notification.types.research')"
        >
          <SettingSwitch
            :model-value="prefs.draft['notification.types.research']"
            label="研究完成通知"
            @update:model-value="(value: boolean) => updateTypeSetting('research', value)"
          />
        </SettingRow>
        <SettingRow
          title="解锁通知"
          desc="有新内容解锁时提醒。"
          :dirty="dirty('notification.types.unlock')"
        >
          <SettingSwitch
            :model-value="prefs.draft['notification.types.unlock']"
            label="解锁通知"
            @update:model-value="(value: boolean) => updateTypeSetting('unlock', value)"
          />
        </SettingRow>
      </template>
    </section>
  </div>
</template>

<script setup lang="ts">
  import { computed, ref } from 'vue'
  import { ChevronDown } from 'lucide-vue-next'
  import { usePrefsStore, type Prefs } from '@/stores/prefsStore'
  import { useGameStore } from '@/stores/gameStore'
  import { useI18n } from '@/composables/useI18n'
  import { toast } from 'vue-sonner'
  import SettingsCard from '../ui/SettingsCard.vue'
  import SettingRow from '../ui/SettingRow.vue'
  import SettingSwitch from '../ui/SettingSwitch.vue'

  const prefs = usePrefsStore()
  const gameStore = useGameStore()
  const { t } = useI18n()

  const isTypesExpanded = ref(false)

  const areMainSwitchesOff = computed(() => (
    !prefs.draft['notification.browser'] && !prefs.draft['notification.inApp']
  ))

  const typesHint = computed(() => {
    if (areMainSwitchesOff.value) return t('settings.notificationsDisabled')
    return isTypesExpanded.value ? t('settings.collapseTypes') : t('settings.expandTypes')
  })

  function dirty(key: keyof Prefs): boolean {
    return JSON.stringify(prefs.draft[key]) !== JSON.stringify(prefs.saved[key])
  }

  function toggleTypes(): void {
    if (areMainSwitchesOff.value) return
    isTypesExpanded.value = !isTypesExpanded.value
  }

  function updateInAppSetting(value: boolean): void {
    prefs.setDraft('notification.inApp', value)
  }

  function updateSuppressSetting(value: boolean): void {
    prefs.setDraft('notification.suppressInFocus', value)
  }

  function updateTypeSetting(key: 'construction' | 'research' | 'unlock', value: boolean): void {
    prefs.setDraft(`notification.types.${key}`, value)
  }

  async function handleBrowserSwitch(checked: boolean): Promise<void> {
    if (!checked) {
      prefs.setDraft('notification.browser', false)
      return
    }
    const granted = await gameStore.requestBrowserPermission()
    if (granted) {
      prefs.setDraft('notification.browser', true)
      toast.success(t('settings.permissionGranted'))
      return
    }
    prefs.setDraft('notification.browser', false)
    toast.error(t('settings.permissionDenied'))
  }
</script>
