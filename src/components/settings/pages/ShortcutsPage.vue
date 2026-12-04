<template>
  <div class="sw-page-body">
    <SettingsCard title="生产快捷键" hint="这些快捷键只在工厂视图聚焦时生效；录制时按 Esc 取消。">
      <FactoryShortcutSettings v-model="preferences" @reset="reset" />
    </SettingsCard>
  </div>
</template>

<script setup lang="ts">
  import { useFactoryShortcuts } from '@/composables/useFactoryShortcuts'
  import FactoryShortcutSettings from '@/components/factory/FactoryShortcutSettings.vue'
  import SettingsCard from '../ui/SettingsCard.vue'

  const { preferences, reset } = useFactoryShortcuts()
</script>
