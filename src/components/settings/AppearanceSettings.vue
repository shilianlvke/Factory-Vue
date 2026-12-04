<template>
  <section class="apx">
    <div class="apx-group">
      <div class="apx-head">
        <h3>主题</h3>
        <p>浅色、深色或跟随系统。</p>
      </div>
      <div class="apx-theme-grid" role="radiogroup" aria-label="主题">
        <button
          v-for="item in themes"
          :key="item.value"
          type="button"
          role="radio"
          class="apx-theme"
          :class="{ selected: prefs.theme === item.value }"
          :aria-checked="prefs.theme === item.value"
          @click="set('theme', item.value)"
        >
          <span class="apx-theme-preview" :data-preview="item.value" />
          <span class="apx-theme-name">{{ item.label }}</span>
          <span class="apx-theme-desc">{{ item.desc }}</span>
        </button>
      </div>
    </div>

    <div class="apx-group">
      <div class="apx-row">
        <span>平台风格</span>
        <div class="apx-seg" role="group" aria-label="平台风格">
          <button type="button" :class="{ on: prefs.platform === 'win' }" @click="set('platform', 'win')">Windows 11</button>
          <button type="button" :class="{ on: prefs.platform === 'mac' }" @click="set('platform', 'mac')">macOS</button>
        </div>
      </div>
      <div class="apx-row">
        <span>强调色</span>
        <div class="apx-accents" role="radiogroup" aria-label="强调色">
          <button
            v-for="color in accents"
            :key="color.value"
            type="button"
            role="radio"
            class="apx-accent"
            :class="{ selected: prefs.accent === color.value }"
            :aria-checked="prefs.accent === color.value"
            :aria-label="color.label"
            :style="{ background: color.hex }"
            @click="set('accent', color.value)"
          />
        </div>
      </div>
    </div>

    <div class="apx-group">
      <div class="apx-row">
        <span>界面材质</span>
        <label class="apx-switch">
          <input type="checkbox" :checked="prefs.material" @change="set('material', ($event.target as HTMLInputElement).checked)" />
          <span>{{ prefs.material ? '开' : '关' }}</span>
        </label>
      </div>
      <div class="apx-row" :class="{ disabled: !prefs.material }">
        <span>不透明度</span>
        <div class="apx-range">
          <input
            type="range"
            min="60"
            max="100"
            step="1"
            :value="prefs.opacity"
            :disabled="!prefs.material"
            @input="set('opacity', Number(($event.target as HTMLInputElement).value))"
          />
          <b>{{ prefs.opacity }}%</b>
        </div>
      </div>
      <div class="apx-row" :class="{ disabled: !prefs.material }">
        <span>背景模糊</span>
        <div class="apx-range">
          <input
            type="range"
            min="0"
            max="40"
            step="1"
            :value="prefs.blur"
            :disabled="!prefs.material"
            @input="set('blur', Number(($event.target as HTMLInputElement).value))"
          />
          <b>{{ prefs.blur }}px</b>
        </div>
      </div>
      <div class="apx-row">
        <span>动效时长</span>
        <div class="apx-range">
          <input
            type="range"
            min="0"
            max="500"
            step="10"
            :value="prefs.motionDuration"
            @input="set('motionDuration', Number(($event.target as HTMLInputElement).value))"
          />
          <b>{{ prefs.motionDuration }}ms</b>
        </div>
      </div>
    </div>

    <p class="apx-hint">外观修改会实时预览；点击设置窗口底部的“保存”后持久化。</p>
  </section>
</template>

<script setup lang="ts">
  import { computed } from 'vue'
  import { usePrefsStore, type AccentMode, type ThemeMode } from '@/stores/prefsStore'

  const prefsStore = usePrefsStore()
  const prefs = computed(() => prefsStore.draft)

  const themes: Array<{ value: ThemeMode; label: string; desc: string }> = [
    { value: 'light', label: '浅色', desc: '明亮界面' },
    { value: 'dark', label: '深色', desc: '低光界面' },
    { value: 'auto', label: '自动', desc: '跟随系统' }
  ]

  const accents: Array<{ value: AccentMode; label: string; hex: string }> = [
    { value: 'blue', label: '蓝色', hex: '#2f5fc4' },
    { value: 'teal', label: '青色', hex: '#0f766e' },
    { value: 'green', label: '绿色', hex: '#287a42' },
    { value: 'orange', label: '橙色', hex: '#a85108' },
    { value: 'pink', label: '粉色', hex: '#a93670' }
  ]

  function set<K extends keyof typeof prefsStore.draft>(key: K, value: (typeof prefsStore.draft)[K]): void {
    prefsStore.setDraft(key, value)
    prefsStore.applyAppearance(prefsStore.draft)
  }
</script>

<style scoped>
  .apx {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .apx-group {
    border: 1px solid var(--line);
    border-radius: var(--r-card);
    background: var(--surface-solid);
    overflow: hidden;
  }

  .apx-head {
    padding: 12px 14px 4px;
  }

  .apx-head h3 {
    font-size: var(--fs-13);
    font-weight: 650;
  }

  .apx-head p {
    margin-top: 2px;
    color: var(--text-3);
    font-size: var(--fs-11);
  }

  .apx-theme-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    padding: 10px 14px 14px;
  }

  .apx-theme {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 8px;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--surface-2);
    text-align: left;
  }

  .apx-theme.selected {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px var(--accent-softer);
  }

  .apx-theme-preview {
    display: block;
    height: 54px;
    border: 1px solid var(--line);
    border-radius: 4px;
  }

  .apx-theme-preview[data-preview="light"] {
    background: linear-gradient(160deg, #f7f9fc 55%, #dfe6ef);
  }

  .apx-theme-preview[data-preview="dark"] {
    background: linear-gradient(160deg, #1b222c 55%, #0f141b);
  }

  .apx-theme-preview[data-preview="auto"] {
    background: linear-gradient(90deg, #f7f9fc 50%, #1b222c 50%);
  }

  .apx-theme-name {
    font-size: var(--fs-12);
    font-weight: 600;
  }

  .apx-theme-desc {
    font-size: 10px;
    color: var(--text-3);
  }

  .apx-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 10px 14px;
    border-top: 1px solid var(--line);
    font-size: var(--fs-12);
    color: var(--text-2);
  }

  .apx-row:first-child {
    border-top: 0;
  }

  .apx-row.disabled {
    opacity: 0.45;
  }

  .apx-seg {
    display: inline-flex;
    padding: 2px;
    border: 1px solid var(--line);
    border-radius: calc(var(--r-ctl) + 2px);
    background: var(--surface-3);
  }

  .apx-seg button {
    min-height: 24px;
    padding: 0 9px;
    border-radius: var(--r-ctl);
    color: var(--text-2);
    font-size: var(--fs-11);
  }

  .apx-seg button.on {
    background: var(--surface-solid);
    color: var(--text-1);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
  }

  .apx-accents {
    display: inline-flex;
    gap: 7px;
  }

  .apx-accent {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    border: 1px solid rgba(0, 0, 0, 0.2);
  }

  .apx-accent.selected {
    box-shadow: inset 0 0 0 2px #fff, 0 0 0 2px var(--accent);
  }

  .apx-switch {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: var(--fs-11);
  }

  .apx-range {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .apx-range input {
    width: 150px;
  }

  .apx-range b {
    min-width: 42px;
    text-align: right;
    font-variant-numeric: tabular-nums;
    font-weight: 550;
  }

  .apx-hint {
    margin: 0;
    color: var(--text-3);
    font-size: var(--fs-11);
  }
</style>
