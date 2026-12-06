<template>
  <div class="sw-page-body">
    <SettingsCard title="导出与导入" hint="备份包含游戏进度、地图数据与界面偏好。">
      <SettingRow title="导出数据" desc="将当前进度保存为 JSON 文件。">
        <SettingsButton :disabled="isExporting" @click="handleExport">
          <Loader2 v-if="isExporting" class="sw-spin" />
          <Download v-else />
          {{ isExporting ? t('settings.exporting') : t('settings.export') }}
        </SettingsButton>
      </SettingRow>

      <SettingRow title="导入数据" desc="从 JSON 文件恢复进度，会覆盖当前存档。">
        <input
          ref="fileInputRef"
          type="file"
          accept=".json,application/json,text/plain"
          class="sr-only"
          @change="handleFileSelect"
        />
        <SettingsButton @click="triggerFileInput">
          <Upload />
          {{ t('settings.selectFile') }}
        </SettingsButton>
      </SettingRow>
    </SettingsCard>

    <SettingsCard title="云同步" :hint="t('settings.webdav.desc')">
      <template v-if="webdavConfig" #action>
        <SettingsButton size="sm" variant="ghost" @click="showWebDAVConfig = true">
          <Settings2 />
          {{ t('settings.webdav.config') }}
        </SettingsButton>
      </template>

      <template v-if="webdavConfig">
        <div class="sw-info-row">
          <span>{{ t('settings.webdav.serverUrl') }}</span>
          <b>{{ webdavConfig.serverUrl }}</b>
        </div>
        <div class="sw-info-row">
          <span>{{ t('settings.webdav.basePath') }}</span>
          <b>{{ webdavConfig.basePath }}</b>
        </div>
        <SettingRow title="上传存档" desc="把当前进度上传到 WebDAV。">
          <SettingsButton :disabled="isWebDAVUploading" @click="handleWebDAVUpload">
            <Loader2 v-if="isWebDAVUploading" class="sw-spin" />
            <CloudUpload v-else />
            {{ isWebDAVUploading ? t('settings.webdav.uploading') : t('settings.webdav.upload') }}
          </SettingsButton>
        </SettingRow>
        <SettingRow title="云端存档" desc="从 WebDAV 选择存档并恢复。">
          <SettingsButton @click="showWebDAVFiles = true">
            <CloudDownload />
            {{ t('settings.webdav.download') }}
          </SettingsButton>
        </SettingRow>
      </template>

      <div v-else class="sw-block">
        <p class="sw-empty">{{ t('settings.webdav.notConfigured') }}</p>
        <div class="sw-inline-actions">
          <SettingsButton size="sm" @click="showWebDAVConfig = true">
            <Cloud />
            配置 WebDAV
          </SettingsButton>
        </div>
      </div>
    </SettingsCard>

    <SettingsCard title="危险操作" hint="以下操作不可撤销，请先导出备份。">
      <SettingRow title="清除数据" :desc="t('settings.clearDataDesc')">
        <SettingsButton variant="danger" @click="handleClearData">
          <Trash2 />
          {{ t('settings.clear') }}
        </SettingsButton>
      </SettingRow>
    </SettingsCard>

    <SettingsDialog
      :open="showConfirmDialog"
      :title="confirmTitle"
      size="sm"
      @update:open="handleConfirmOpen"
    >
      <p class="sw-dlg-text">{{ confirmMessage }}</p>
      <template #footer>
        <SettingsButton variant="ghost" @click="cancelAction">{{ t('common.cancel') }}</SettingsButton>
        <SettingsButton variant="danger" @click="confirmAction">{{ t('common.confirm') }}</SettingsButton>
      </template>
    </SettingsDialog>

    <WebDAVConfigDialog v-model:open="showWebDAVConfig" />
    <WebDAVFileListDialog v-model:open="showWebDAVFiles" :config="webdavConfig" @select="handleWebDAVDownload" />
  </div>
</template>

<script setup lang="ts">
  import { computed, ref } from 'vue'
  import { Cloud, CloudDownload, CloudUpload, Download, Loader2, Settings2, Trash2, Upload } from 'lucide-vue-next'
  import { saveAs } from 'file-saver'
  import { toast } from 'vue-sonner'
  import { saveStorage, flushSaveStorage } from '@/services/saveStorage'
  import { PREFS_KEY, normalizePrefs, usePrefsStore, type Prefs } from '@/stores/prefsStore'
  import { normalizeBackgroundPrefs, backgroundToPrefs } from '@/features/background/schema'
  import { getImageUrl } from '@/features/background/imageStore'
  import { useGameStore } from '@/stores/gameStore'
  import { useNetStore } from '@/stores/netStore'
  import { saveLocalGame, suspendLocalPersistence, resumeLocalPersistence } from '@/services/gamePersistence'
  import { useI18n } from '@/composables/useI18n'
  import { decryptData, encryptData } from '@/utils/crypto'
  import { APP_ID } from '@/config/brand'
  import { uploadToWebDAV, downloadFromWebDAV } from '@/services/webdavService'
  import SettingsCard from '../ui/SettingsCard.vue'
  import SettingRow from '../ui/SettingRow.vue'
  import SettingsButton from '../ui/SettingsButton.vue'
  import SettingsDialog from '../ui/SettingsDialog.vue'
  import WebDAVConfigDialog from '../WebDAVConfigDialog.vue'
  import WebDAVFileListDialog from '../WebDAVFileListDialog.vue'

  const prefs = usePrefsStore()
  const gameStore = useGameStore()
  const netStore = useNetStore()
  const { t } = useI18n()

  const fileInputRef = ref<HTMLInputElement>()
  const isExporting = ref(false)
  const showConfirmDialog = ref(false)
  const confirmTitle = ref('')
  const confirmMessage = ref('')
  let confirmCallback: (() => void | Promise<void>) | null = null

  const showWebDAVConfig = ref(false)
  const showWebDAVFiles = ref(false)
  const webdavConfig = computed(() => gameStore.webdavConfig)
  const isWebDAVUploading = ref(false)

  function prefsForExport(): Prefs {
    return {
      ...prefs.saved,
      'background.recent': prefs.saved['background.recent'].map(({ id, name }) => ({ id, name, thumb: '' }))
    }
  }

  async function applyImportedPrefs(raw: unknown): Promise<void> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
    const sanitized = normalizePrefs(raw as Partial<Prefs>)
    const background = normalizeBackgroundPrefs(sanitized as unknown as Record<string, unknown>)
    const exists = async (id: string): Promise<boolean> => !!id && !!(await getImageUrl(id))
    if (background.image && !(await exists(background.image))) background.image = ''
    const recent: typeof background.recent = []
    for (const item of background.recent) {
      if (await exists(item.id)) recent.push(item)
    }
    background.recent = recent
    const images: string[] = []
    for (const id of background.slideshow.images) {
      if (await exists(id)) images.push(id)
    }
    background.slideshow.images = images
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...sanitized, ...backgroundToPrefs(background) }))
  }

  async function handleExport(): Promise<void> {
    try {
      isExporting.value = true
      // 自动保存是 10 秒节流；导出前强制写一次，保证导出的是当前状态
      if (!netStore.enabled) saveLocalGame(gameStore)
      else await flushSaveStorage()
      const gameData = saveStorage.getItem(APP_ID)
      const universeData = saveStorage.getItem(`${APP_ID}-universe`)
      if (!gameData) {
        toast.error(t('settings.exportFailed'))
        return
      }
      const exportData = {
        game: gameData,
        universe: universeData || null,
        prefs: prefsForExport()
      }
      const fileName = `${APP_ID}-${new Date().toISOString().slice(0, 10)}-${Date.now()}.json`
      const jsonString = JSON.stringify(exportData, null, 2)
      saveAs(new Blob([jsonString], { type: 'application/json' }), fileName)
      toast.success(t('settings.exportSuccess'))
    } catch (error) {
      console.error('Export failed:', error)
      toast.error(t('settings.exportFailed'))
    } finally {
      isExporting.value = false
    }
  }

  function triggerFileInput(): void {
    fileInputRef.value?.click()
  }

  function handleFileSelect(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0]
    if (!file) return
    confirmTitle.value = t('settings.importConfirmTitle')
    confirmMessage.value = t('settings.importConfirmMessage')
    showConfirmDialog.value = true
    gameStore.isPaused = true
    confirmCallback = () => importData(file)
  }

  async function importData(file: File): Promise<void> {
    try {
      const reader = new FileReader()
      reader.onload = async event => {
        try {
          const result = event.target?.result
          if (typeof result !== 'string') {
            toast.error(t('settings.importFailed'))
            return
          }
          const parsed = JSON.parse(result)
          // 导入后马上刷新；禁止刷新前的 pagehide 自动保存把旧内存状态写回去
          suspendLocalPersistence()

          if (parsed.data) {
            const data = decryptData(parsed.data)
            const gameValue = encryptData(data.game)
            saveStorage.setItem(APP_ID, gameValue)
            saveStorage.setItem(`${APP_ID}-universe`, encryptData(data.universe))
            // localStorage 是启动时优先读取的兜底，必须同步导入，否则旧档会覆盖新档
            localStorage.setItem(APP_ID, gameValue)
            setTimeout(() => window.location.reload(), 1000)
            return
          }

          // 兼容旧版本：如果是旧格式（直接是字符串），只导入游戏数据
          if (typeof parsed === 'string' || !parsed.game) {
            saveStorage.setItem(APP_ID, result)
            localStorage.setItem(APP_ID, result)
            toast.success(t('settings.importSuccess'))
            setTimeout(() => window.location.reload(), 1000)
            return
          }

          if (parsed.game) {
            saveStorage.setItem(APP_ID, parsed.game)
            localStorage.setItem(APP_ID, parsed.game)
          }
          if (parsed.universe) saveStorage.setItem(`${APP_ID}-universe`, parsed.universe)

          await applyImportedPrefs(parsed.prefs)

          toast.success(t('settings.importSuccess'))
          setTimeout(() => window.location.reload(), 1000)
        } catch (error) {
          resumeLocalPersistence()
          const message = error instanceof Error ? error.message : String(error)
          toast.error(`${t('settings.importFailed')}: ${message}`)
        }
      }
      reader.readAsText(file)
    } catch (error) {
      console.error('Import failed:', error)
      toast.error(t('settings.importFailed'))
    }
  }

  function handleClearData(): void {
    gameStore.isPaused = true
    confirmTitle.value = t('settings.clearConfirmTitle')
    confirmMessage.value = t('settings.clearConfirmMessage')
    showConfirmDialog.value = true
    confirmCallback = clearData
  }

  async function clearData(): Promise<void> {
    gameStore.isPaused = true
    suspendLocalPersistence()
    try {
      saveStorage.clear()
      localStorage.removeItem(APP_ID)
      localStorage.removeItem(`${APP_ID}-universe`)
      // 清空请求是异步落盘的，必须等它写完再刷新，否则 IndexedDB 里会残留旧档
      await flushSaveStorage()
    } catch (error) {
      console.error('Failed to clear data:', error)
    }
    window.location.reload()
  }

  function handleConfirmOpen(open: boolean): void {
    if (open) {
      showConfirmDialog.value = true
      return
    }
    if (showConfirmDialog.value) cancelAction()
  }

  function confirmAction(): void {
    const callback = confirmCallback
    confirmCallback = null
    showConfirmDialog.value = false
    if (callback) void callback()
  }

  function cancelAction(): void {
    gameStore.isPaused = false
    confirmCallback = null
    showConfirmDialog.value = false
    if (fileInputRef.value) fileInputRef.value.value = ''
  }

  async function handleWebDAVUpload(): Promise<void> {
    if (!webdavConfig.value) return
    isWebDAVUploading.value = true
    try {
      const gameData = saveStorage.getItem(APP_ID)
      const universeData = saveStorage.getItem(`${APP_ID}-universe`)
      if (!gameData) {
        toast.error(t('settings.exportFailed'))
        return
      }
      const exportData = {
        game: gameData,
        universe: universeData || null,
        prefs: prefsForExport()
      }
      const result = await uploadToWebDAV(webdavConfig.value, JSON.stringify(exportData, null, 2))
      if (result.success) toast.success(t('settings.webdav.uploadSuccess'))
      else toast.error(t(result.messageKey) || t('settings.webdav.uploadFailed'))
    } catch (error) {
      console.error('WebDAV upload failed:', error)
      toast.error(t('settings.webdav.uploadFailed'))
    } finally {
      isWebDAVUploading.value = false
    }
  }

  async function handleWebDAVDownload(fileName: string): Promise<void> {
    if (!webdavConfig.value) return
    try {
      const result = await downloadFromWebDAV(webdavConfig.value, fileName)
      if (!result.success || !result.data) {
        toast.error(t(result.messageKey) || t('settings.webdav.downloadFailed'))
        return
      }

      confirmTitle.value = t('settings.importConfirmTitle')
      confirmMessage.value = t('settings.importConfirmMessage')
      showConfirmDialog.value = true
      gameStore.isPaused = true

      confirmCallback = async () => {
        try {
          const parsed = JSON.parse(result.data!)
          if (typeof parsed === 'string' || !parsed.game) {
            saveStorage.setItem(APP_ID, result.data!)
          } else {
            if (parsed.game) saveStorage.setItem(APP_ID, parsed.game)
            if (parsed.universe) saveStorage.setItem(`${APP_ID}-universe`, parsed.universe)
            await applyImportedPrefs(parsed.prefs)
          }
          toast.success(t('settings.importSuccess'))
          setTimeout(() => window.location.reload(), 1000)
        } catch (error) {
          resumeLocalPersistence()
          const message = error instanceof Error ? error.message : String(error)
          toast.error(`${t('settings.importFailed')}: ${message}`)
        }
      }
    } catch (error) {
      console.error('WebDAV download failed:', error)
      toast.error(t('settings.webdav.downloadFailed'))
    }
  }
</script>
