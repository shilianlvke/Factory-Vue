<template>
  <div class="sw-page-body">
    <SettingsCard title="提示与引导" hint="页面首次访问时的帮助提示，以及聚焦式新手引导。">
      <SettingRow
        :title="t('hints.hintsEnabled')"
        :desc="t('hints.hintsEnabledDesc')"
      >
        <SettingSwitch
          :model-value="hintsEnabled"
          :label="t('hints.hintsEnabled')"
          @update:model-value="setHintsEnabled"
        />
      </SettingRow>

      <SettingRow
        :title="t('hints.resetHints')"
        :desc="t('hints.resetHintsDesc')"
      >
        <SettingsButton size="sm" @click="handleResetHints">
          <RotateCcw />
          重置
        </SettingsButton>
      </SettingRow>

      <SettingRow
        :title="t('guide.settings.title')"
        :desc="t('guide.settings.desc')"
      >
        <SettingsButton size="sm" @click="handleReplayGuide">
          <Play />
          {{ t('guide.settings.replay') }}
        </SettingsButton>
      </SettingRow>
    </SettingsCard>
  </div>
</template>

<script setup lang="ts">
  import { nextTick } from 'vue'
  import { Play, RotateCcw } from 'lucide-vue-next'
  import { toast } from 'vue-sonner'
  import { useHints } from '@/composables/useHints'
  import { useGuide } from '@/composables/useGuide'
  import { useI18n } from '@/composables/useI18n'
  import { useUiStore } from '@/stores/uiStore'
  import SettingsCard from '../ui/SettingsCard.vue'
  import SettingRow from '../ui/SettingRow.vue'
  import SettingSwitch from '../ui/SettingSwitch.vue'
  import SettingsButton from '../ui/SettingsButton.vue'

  const { t } = useI18n()
  const ui = useUiStore()
  const { hintsEnabled, setHintsEnabled, resetHints } = useHints()
  const { startGuide: startGuideTour } = useGuide()

  function handleResetHints(): void {
    resetHints()
    toast.success(t('hints.resetHints'))
  }

  async function handleReplayGuide(): Promise<void> {
    ui.closeSettings()
    await nextTick()
    void startGuideTour('restart')
  }
</script>
