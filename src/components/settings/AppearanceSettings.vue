<template>
  <div class="sw-page-body">
    <SettingsCard title="主题" hint="浅色、深色或跟随系统；切换后会立即预览。">
      <div class="sw-theme-grid" role="radiogroup" aria-label="主题">
        <button
          v-for="item in themes"
          :key="item.value"
          type="button"
          role="radio"
          class="sw-theme"
          :class="{ selected: prefs.theme === item.value }"
          :aria-checked="prefs.theme === item.value"
          :aria-label="`${item.label}：${item.desc}`"
          @click="set('theme', item.value)"
        >
          <span class="sw-theme-preview" :data-preview="item.value" aria-hidden="true" />
          <span class="sw-theme-name">{{ item.label }}</span>
          <span class="sw-theme-desc">{{ item.desc }}</span>
        </button>
      </div>

      <SettingRow
        title="平台风格"
        desc="窗口圆角、标题栏高度与控件密度会随平台切换。"
        :dirty="dirty('platform')"
      >
        <SettingSeg
          :model-value="prefs.platform"
          :options="platformOptions"
          label="平台风格"
          @update:model-value="setPlatform"
        />
      </SettingRow>
    </SettingsCard>

    <SettingsCard title="强调色" hint="用于选中态、开关、主按钮与焦点提示。">
      <SettingRow title="强调色" desc="选择一种主色，界面中的交互元素会同步变化。" :dirty="dirty('accent')">
        <div class="sw-accent-row" role="radiogroup" aria-label="强调色">
          <button
            v-for="color in accents"
            :key="color.value"
            type="button"
            role="radio"
            class="sw-accent"
            :class="{ selected: prefs.accent === color.value }"
            :aria-checked="prefs.accent === color.value"
            :aria-label="color.label"
            :style="{ '--choice': swatch(color.value) }"
            @click="set('accent', color.value)"
          >
            <span class="sw-accent-swatch">
              <Check />
            </span>
          </button>
        </div>
      </SettingRow>
    </SettingsCard>

    <SettingsCard title="界面材质与动效" hint="材质开启时面板会虚化背景；关闭后回到不透明底色。">
      <SettingRow
        title="界面材质"
        desc="半透明面板、弹出层与背景虚化。"
        :dirty="dirty('material')"
      >
        <SettingSwitch
          :model-value="prefs.material"
          label="界面材质"
          @update:model-value="set('material', $event)"
        />
      </SettingRow>
      <SettingRow
        title="不透明度"
        desc="窗口与侧栏的透明程度，仅在材质开启时生效。"
        :dirty="dirty('opacity')"
        :disabled="!prefs.material"
      >
        <SettingRange
          :model-value="prefs.opacity"
          :min="60"
          :max="100"
          suffix="%"
          label="界面不透明度"
          :disabled="!prefs.material"
          @update:model-value="set('opacity', $event)"
        />
      </SettingRow>
      <SettingRow
        title="背景模糊"
        desc="面板背后壁纸的虚化半径。"
        :dirty="dirty('blur')"
        :disabled="!prefs.material"
      >
        <SettingRange
          :model-value="prefs.blur"
          :min="0"
          :max="40"
          suffix="px"
          label="背景模糊"
          :disabled="!prefs.material"
          @update:model-value="set('blur', $event)"
        />
      </SettingRow>
      <SettingRow
        title="动效时长"
        desc="界面切换、悬停与开关动画的持续时间。"
        :dirty="dirty('motionDuration')"
      >
        <SettingRange
          :model-value="prefs.motionDuration"
          :min="0"
          :max="500"
          :step="10"
          suffix="ms"
          label="动效时长"
          @update:model-value="set('motionDuration', $event)"
        />
      </SettingRow>
    </SettingsCard>

    <p class="sw-footnote">外观修改会实时预览；点击设置窗口底部的“保存”后持久化。</p>
  </div>
</template>

<script setup lang="ts">
  import { computed } from 'vue'
  import { Check } from 'lucide-vue-next'
  import { usePrefsStore, type AccentMode, type PlatformMode, type Prefs, type ThemeMode } from '@/stores/prefsStore'
  import SettingsCard from './ui/SettingsCard.vue'
  import SettingRow from './ui/SettingRow.vue'
  import SettingSwitch from './ui/SettingSwitch.vue'
  import SettingSeg from './ui/SettingSeg.vue'
  import SettingRange from './ui/SettingRange.vue'

  const prefsStore = usePrefsStore()
  const prefs = computed(() => prefsStore.draft)

  const themes: Array<{ value: ThemeMode; label: string; desc: string }> = [
    { value: 'light', label: '浅色', desc: '明亮界面' },
    { value: 'dark', label: '深色', desc: '低光界面' },
    { value: 'auto', label: '自动', desc: '跟随系统' }
  ]

  const platformOptions = [
    { value: 'win', label: 'Windows 11' },
    { value: 'mac', label: 'macOS' }
  ]

  const accents: Array<{ value: AccentMode; label: string }> = [
    { value: 'blue', label: '蓝色' },
    { value: 'teal', label: '青色' },
    { value: 'green', label: '绿色' },
    { value: 'orange', label: '橙色' },
    { value: 'pink', label: '粉色' }
  ]

  const SWATCH_LIGHT: Record<AccentMode, string> = {
    blue: '#2f5fc4',
    teal: '#0f766e',
    green: '#287a42',
    orange: '#a85108',
    pink: '#a93670'
  }

  const SWATCH_DARK: Record<AccentMode, string> = {
    blue: '#9ab6ff',
    teal: '#75d5cb',
    green: '#8bd5a0',
    orange: '#efba7d',
    pink: '#eca0c2'
  }

  const resolvedDark = computed(() => (prefs.value.theme === 'auto' ? prefsStore.systemDark : prefs.value.theme === 'dark'))

  function swatch(value: AccentMode): string {
    return (resolvedDark.value ? SWATCH_DARK : SWATCH_LIGHT)[value]
  }

  function dirty<K extends keyof Prefs>(key: K): boolean {
    return JSON.stringify(prefs.value[key]) !== JSON.stringify(prefsStore.saved[key])
  }

  function set<K extends keyof Prefs>(key: K, value: Prefs[K]): void {
    prefsStore.setDraft(key, value)
    prefsStore.applyAppearance(prefsStore.draft)
  }

  function setPlatform(value: string): void {
    set('platform', value as PlatformMode)
  }
</script>
