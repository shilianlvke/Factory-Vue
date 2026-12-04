<template>
  <div class="sw-page">
    <header class="sw-page-head">
      <h1>设置</h1>
      <p>设置已改为独立窗口；这里保留各分页的入口。</p>
    </header>

    <div class="sw-page-list">
      <SettingsCard
        v-for="section in SETTINGS_SECTIONS"
        :key="section.id"
        :title="section.label"
        :hint="section.hint"
      >
        <template #action>
          <SettingsButton size="sm" variant="ghost" @click="ui.openSettings(section.id)">
            <component :is="section.icon" />
            打开
          </SettingsButton>
        </template>
      </SettingsCard>
    </div>
  </div>
</template>

<script setup lang="ts">
  import { useUiStore } from '@/stores/uiStore'
  import SettingsCard from '@/components/settings/ui/SettingsCard.vue'
  import SettingsButton from '@/components/settings/ui/SettingsButton.vue'
  import { SETTINGS_SECTIONS } from '@/components/settings/settingsSections'
  import '@/styles/settings.css'

  const ui = useUiStore()
</script>
