<template>
  <div class="sw-page-body">
    <SettingsCard title="背景与材质" hint="壁纸、纯色与面板材质已经在独立页面中管理。">
      <SettingRow
        title="背景设置"
        desc="图片、纯色、幻灯片壁纸与背景模糊。"
      >
        <SettingsButton size="sm" @click="ui.openSettings('background')">
          <ImageIcon />
          打开背景设置
        </SettingsButton>
      </SettingRow>
    </SettingsCard>

    <SettingsCard title="语言 / Language" hint="切换界面语言；未翻译的文案会回退中文。">
      <SettingRow
        title="界面语言"
        desc="Interface language. English is a work in progress; missing strings fall back to Chinese."
      >
        <SettingSelect
          :model-value="locale"
          :options="localeOptions"
          label="Language"
          @update:model-value="changeLocale"
        />
      </SettingRow>
    </SettingsCard>

    <SettingsCard title="当前外观" hint="这些值来自正在编辑的外观草稿。">
      <div class="sw-info-row">
        <span>主题</span>
        <b>{{ themeLabel }}</b>
      </div>
      <div class="sw-info-row">
        <span>平台风格</span>
        <b>{{ platformLabel }}</b>
      </div>
      <div class="sw-info-row">
        <span>强调色</span>
        <b>{{ accentLabel }}</b>
      </div>
      <div class="sw-info-row">
        <span>界面材质</span>
        <b>{{ prefs.draft.material ? `开启 · ${prefs.draft.opacity}%` : '关闭' }}</b>
      </div>
      <div class="sw-info-row">
        <span>背景方式</span>
        <b>{{ backgroundLabel }}</b>
      </div>
    </SettingsCard>
  </div>
</template>

<script setup lang="ts">
  import { computed } from 'vue'
  import { Image as ImageIcon } from 'lucide-vue-next'
  import { usePrefsStore } from '@/stores/prefsStore'
  import { useUiStore } from '@/stores/uiStore'
  import SettingsCard from '../ui/SettingsCard.vue'
  import SettingRow from '../ui/SettingRow.vue'
  import SettingsButton from '../ui/SettingsButton.vue'
  import SettingSelect from '../ui/SettingSelect.vue'
  import { useI18n } from '@/composables/useI18n'
  import { LOCALES, isLocale, localeNames } from '@/locales'

  const prefs = usePrefsStore()
  const ui = useUiStore()
  const { locale, setLocale } = useI18n()

  const localeOptions = LOCALES.map(value => ({ value, label: localeNames[value] }))

  function changeLocale(value: string): void {
    if (isLocale(value)) void setLocale(value)
  }

  const themeLabel = computed(() => {
    const theme = { light: '浅色', dark: '深色', auto: '自动' }[prefs.draft.theme]
    const dark = prefs.draft.theme === 'auto' ? prefs.systemDark : prefs.draft.theme === 'dark'
    return prefs.draft.theme === 'auto' ? `${theme}（当前${dark ? '深色' : '浅色'}）` : theme
  })

  const platformLabel = computed(() => (prefs.draft.platform === 'mac' ? 'macOS' : 'Windows 11'))

  const accentLabel = computed(() => ({
    blue: '蓝色',
    teal: '青色',
    green: '绿色',
    orange: '橙色',
    pink: '粉色'
  })[prefs.draft.accent])

  const backgroundLabel = computed(() => {
    if (!prefs.draft['background.enabled']) return '已关闭'
    if (prefs.draft['background.mode'] === 'solid') return '纯色'
    if (prefs.draft['background.mode'] === 'slideshow') return '幻灯片'
    return '图片'
  })
</script>
