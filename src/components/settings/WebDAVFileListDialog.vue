<template>
  <SettingsDialog
    v-model:open="isOpen"
    :title="t('settings.webdav.selectFile')"
    :description="t('settings.webdav.selectFileDesc')"
    size="lg"
  >
    <div v-if="isLoading" class="sw-dlg-status">
      <Loader2 class="sw-spin" />
      正在读取云端存档…
    </div>

    <div v-else-if="error" class="sw-dlg-status sw-dlg-status-col">
      <p class="sw-test err">{{ error }}</p>
      <SettingsButton size="sm" @click="loadFiles">
        <RefreshCw />
        {{ t('common.retry') }}
      </SettingsButton>
    </div>

    <div v-else-if="files.length === 0" class="sw-dlg-status">
      {{ t('settings.webdav.noFiles') }}
    </div>

    <div v-else class="sw-file-list">
      <div
        v-for="file in files"
        :key="file.name"
        class="sw-file"
        :class="{ selected: selectedFile === file.name }"
      >
        <button type="button" class="sw-file-main" @click="selectedFile = file.name">
          <div class="sw-file-name">{{ file.name }}</div>
          <div class="sw-file-meta">
            {{ formatFileSize(file.size) }} · {{ formatDate(file.lastModified) }}
          </div>
        </button>
        <button
          type="button"
          class="sw-icon-btn"
          :aria-label="`删除 ${file.name}`"
          :disabled="isDeleting"
          @click.stop="pendingDelete = file.name"
        >
          <Trash2 />
        </button>
      </div>
    </div>

    <div v-if="pendingDelete" class="sw-note danger">
      <span class="sw-note-main">{{ t('settings.webdav.confirmDelete', { name: pendingDelete }) }}</span>
      <SettingsButton size="sm" variant="danger" :disabled="isDeleting" @click="confirmDelete">
        <Loader2 v-if="isDeleting" class="sw-spin" />
        {{ t('common.confirm') }}
      </SettingsButton>
      <SettingsButton size="sm" variant="ghost" :disabled="isDeleting" @click="pendingDelete = null">
        {{ t('common.cancel') }}
      </SettingsButton>
    </div>

    <template #footer>
      <SettingsButton variant="ghost" @click="isOpen = false">
        {{ t('common.cancel') }}
      </SettingsButton>
      <SettingsButton variant="primary" :disabled="!selectedFile || isLoading" @click="handleSelect">
        {{ t('settings.webdav.download') }}
      </SettingsButton>
    </template>
  </SettingsDialog>
</template>

<script setup lang="ts">
  import { ref, watch } from 'vue'
  import { Loader2, RefreshCw, Trash2 } from 'lucide-vue-next'
  import { toast } from 'vue-sonner'
  import { useI18n } from '@/composables/useI18n'
  import {
    type WebDAVConfig,
    type WebDAVFile,
    listWebDAVFiles,
    deleteFromWebDAV
  } from '@/services/webdavService'
  import SettingsDialog from './ui/SettingsDialog.vue'
  import SettingsButton from './ui/SettingsButton.vue'

  const { t } = useI18n()

  const props = defineProps<{
    config: WebDAVConfig | null
  }>()

  const isOpen = defineModel<boolean>('open', { default: false })

  const emit = defineEmits<{
    select: [fileName: string]
  }>()

  const files = ref<WebDAVFile[]>([])
  const isLoading = ref(false)
  const isDeleting = ref(false)
  const error = ref<string | null>(null)
  const selectedFile = ref<string | null>(null)
  const pendingDelete = ref<string | null>(null)

  async function loadFiles(): Promise<void> {
    if (!props.config) return
    isLoading.value = true
    error.value = null
    selectedFile.value = null
    pendingDelete.value = null
    try {
      const result = await listWebDAVFiles(props.config)
      if (result.success && result.files) {
        files.value = result.files
      } else {
        error.value = t(result.messageKey) || t('settings.webdav.loadFailed')
      }
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    } finally {
      isLoading.value = false
    }
  }

  watch(isOpen, (open) => {
    if (open && props.config) {
      void loadFiles()
    }
  })

  function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  function formatDate(date: Date): string {
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    }).format(date)
  }

  function handleSelect(): void {
    if (selectedFile.value) {
      emit('select', selectedFile.value)
      isOpen.value = false
    }
  }

  async function confirmDelete(): Promise<void> {
    if (!props.config || !pendingDelete.value || isDeleting.value) return
    const fileName = pendingDelete.value
    isDeleting.value = true
    const result = await deleteFromWebDAV(props.config, fileName)
    isDeleting.value = false
    if (result.success) {
      toast.success(t('settings.webdav.deleteSuccess'))
      files.value = files.value.filter(file => file.name !== fileName)
      if (selectedFile.value === fileName) selectedFile.value = null
      pendingDelete.value = null
      return
    }
    toast.error(t(result.messageKey) || t('settings.webdav.deleteFailed'))
  }
</script>
