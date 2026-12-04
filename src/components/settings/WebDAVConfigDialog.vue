<template>
  <SettingsDialog
    v-model:open="isOpen"
    :title="t('settings.webdav.configTitle')"
    :description="t('settings.webdav.configDesc')"
  >
    <div class="sw-field-group">
      <label class="sw-field-label" for="serverUrl">{{ t('settings.webdav.serverUrl') }}</label>
      <input
        id="serverUrl"
        v-model="config.serverUrl"
        class="sw-field"
        :placeholder="t('settings.webdav.serverUrlPlaceholder')"
      />
      <p class="sw-field-hint">{{ t('settings.webdav.serverUrlHint') }}</p>
    </div>

    <div class="sw-field-group">
      <label class="sw-field-label" for="username">{{ t('settings.webdav.username') }}</label>
      <input
        id="username"
        v-model="config.username"
        class="sw-field"
        :placeholder="t('settings.webdav.usernamePlaceholder')"
      />
    </div>

    <div class="sw-field-group">
      <label class="sw-field-label" for="password">{{ t('settings.webdav.password') }}</label>
      <input
        id="password"
        v-model="config.password"
        class="sw-field"
        type="password"
        :placeholder="t('settings.webdav.passwordPlaceholder')"
      />
      <p class="sw-field-hint">{{ t('settings.webdav.passwordHint') }}</p>
    </div>

    <div class="sw-field-group">
      <label class="sw-field-label" for="basePath">{{ t('settings.webdav.basePath') }}</label>
      <input
        id="basePath"
        v-model="config.basePath"
        class="sw-field"
        :placeholder="t('settings.webdav.basePathPlaceholder')"
      />
    </div>

    <div v-if="testResult" class="sw-test" :class="testResult.success ? 'ok' : 'err'">
      {{ testResult.message }}
    </div>

    <template #footer>
      <SettingsButton :disabled="isTesting || !isConfigValid" @click="handleTest">
        <Loader2 v-if="isTesting" class="sw-spin" />
        {{ t('settings.webdav.testConnection') }}
      </SettingsButton>
      <SettingsButton v-if="hasExistingConfig" variant="danger" @click="handleClear">
        {{ t('settings.webdav.clearConfig') }}
      </SettingsButton>
      <SettingsButton variant="primary" :disabled="!isConfigValid" @click="handleSave">
        {{ t('common.save') }}
      </SettingsButton>
    </template>
  </SettingsDialog>
</template>

<script setup lang="ts">
  import { computed, ref, watch } from 'vue'
  import { Loader2 } from 'lucide-vue-next'
  import { useI18n } from '@/composables/useI18n'
  import { useGameStore } from '@/stores/gameStore'
  import { type WebDAVConfig, testWebDAVConnection } from '@/services/webdavService'
  import SettingsDialog from './ui/SettingsDialog.vue'
  import SettingsButton from './ui/SettingsButton.vue'

  const { t } = useI18n()
  const gameStore = useGameStore()

  const isOpen = defineModel<boolean>('open', { default: false })

  const emit = defineEmits<{
    saved: [config: WebDAVConfig]
    cleared: []
  }>()

  const config = ref<WebDAVConfig>({
    serverUrl: '',
    username: '',
    password: '',
    basePath: '/factorio-saves/'
  })

  const isTesting = ref(false)
  const testResult = ref<{ success: boolean; message: string } | null>(null)
  const hasExistingConfig = ref(false)

  const isConfigValid = computed(() => {
    return config.value.serverUrl.trim() !== '' &&
      config.value.username.trim() !== '' &&
      config.value.password.trim() !== ''
  })

  watch(isOpen, (open) => {
    if (open) {
      const saved = gameStore.webdavConfig
      if (saved) {
        config.value = { ...saved }
        hasExistingConfig.value = true
      } else {
        config.value = {
          serverUrl: '',
          username: '',
          password: '',
          basePath: '/factorio-saves/'
        }
        hasExistingConfig.value = false
      }
      testResult.value = null
    }
  })

  async function handleTest(): Promise<void> {
    isTesting.value = true
    testResult.value = null
    try {
      const result = await testWebDAVConnection(config.value)
      testResult.value = {
        success: result.success,
        message: t(result.messageKey)
      }
    } finally {
      isTesting.value = false
    }
  }

  function handleSave(): void {
    gameStore.webdavConfig = { ...config.value }
    hasExistingConfig.value = true
    emit('saved', config.value)
    isOpen.value = false
  }

  function handleClear(): void {
    gameStore.webdavConfig = null
    hasExistingConfig.value = false
    config.value = {
      serverUrl: '',
      username: '',
      password: '',
      basePath: '/factorio-saves/'
    }
    testResult.value = null
    emit('cleared')
  }
</script>
