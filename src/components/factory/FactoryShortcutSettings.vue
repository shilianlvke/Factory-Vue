<template>
  <div class="sw-key-settings" @keydown.capture="handleKey">
    <SettingRow title="启用生产快捷键" desc="使用键盘完成建造、复制、粘贴与拆除。">
      <SettingSwitch v-model="preferences.enabled" label="启用生产快捷键" />
    </SettingRow>

    <SettingRow title="WASD 移动灵敏度" desc="拖动滑块调整生产画布的移动速度。">
      <div class="flex items-center gap-2">
        <SettingRange
          v-model="preferences.panSpeed"
          :min="50"
          :max="200"
          :step="5"
          suffix="%"
          label="WASD 移动灵敏度"
          :disabled="!preferences.enabled"
        />
        <SettingsButton size="sm" variant="ghost" @click="preferences.panSpeed = 100">默认</SettingsButton>
      </div>
    </SettingRow>

    <SettingRow
      title="粘贴仅填空槽"
      desc="批量粘贴时跳过已有建筑，只填充空位。"
      :disabled="!preferences.enabled"
    >
      <SettingSwitch
        v-model="preferences.emptyOnly"
        label="粘贴仅填空槽"
        :disabled="!preferences.enabled"
      />
    </SettingRow>

    <SettingRow
      title="批量粘贴前确认"
      desc="粘贴多个槽位前先显示确认提示。"
      :disabled="!preferences.enabled"
    >
      <SettingSwitch
        v-model="preferences.confirmPaste"
        label="批量粘贴前确认"
        :disabled="!preferences.enabled"
      />
    </SettingRow>

    <SettingRow
      title="居中时自动缩小以显示全部目标"
      desc="跳转到目标区域时自动调整缩放。"
      :disabled="!preferences.enabled"
    >
      <SettingSwitch
        v-model="preferences.fitOnFocus"
        label="居中时自动缩小以显示全部目标"
        :disabled="!preferences.enabled"
      />
    </SettingRow>

    <div v-for="group in groups" :key="group.label">
      <div class="sw-group-label">{{ group.label }}</div>

      <SettingRow
        v-if="group.items === PANEL_SHORTCUTS"
        title="启用右下角面板快捷键"
        desc="用单个按键打开配方、进度或统计面板。"
        :disabled="!preferences.enabled"
      >
        <SettingSwitch
          v-model="preferences.panelsEnabled"
          label="启用右下角面板快捷键"
          :disabled="!preferences.enabled"
        />
      </SettingRow>

      <SettingRow
        v-for="item in group.items"
        :key="item.id"
        :title="item.label"
        :desc="`默认键位：${item.key || '未绑定'}`"
      >
        <SettingsButton
          size="sm"
          class="sw-key"
          :class="{ 'is-recording': recording === item.id }"
          :aria-label="`设置「${item.label}」快捷键`"
          @click="startRecording(item.id)"
        >
          <span :class="{ 'sw-key-empty': !preferences.keys[item.id] && recording !== item.id }">
            {{ recording === item.id ? '按新键…' : preferences.keys[item.id] || '未绑定' }}
          </span>
        </SettingsButton>
        <SettingsButton size="sm" variant="ghost" @click="assign(item.id, '')">清除</SettingsButton>
        <SettingsButton size="sm" variant="ghost" @click="assign(item.id, item.key)">恢复默认</SettingsButton>
      </SettingRow>
    </div>

    <div v-if="conflict" class="sw-note danger" role="status">
      <span class="sw-note-main">{{ conflict.key }} 已用于「{{ conflictLabel }}」。</span>
      <SettingsButton size="sm" @click="swap">交换键位</SettingsButton>
      <SettingsButton size="sm" variant="ghost" @click="startRecording(conflict.id)">重新输入</SettingsButton>
    </div>

    <p v-else-if="message" class="sw-note" role="status">{{ message }}</p>

    <div class="sw-block">
      <p class="sw-field-hint">方向键移动 · 空格拖动平移 · Esc 取消 · Ctrl/⌘ + A 全选 · Delete / Backspace 拆除确认</p>
      <div class="sw-inline-actions">
        <SettingsButton size="sm" @click="restoreAll">恢复全部默认</SettingsButton>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
  import { computed, ref } from 'vue'
  import {
    ALL_FACTORY_SHORTCUTS,
    FACTORY_SHORTCUTS,
    PANEL_SHORTCUTS,
    RECIPE_SHORTCUTS,
    shortcutsConflict,
    factoryShortcutKey,
    type FactoryShortcut,
    type FactoryShortcutPreferences
  } from '@/composables/useFactoryShortcuts'
  import SettingRow from '@/components/settings/ui/SettingRow.vue'
  import SettingRange from '@/components/settings/ui/SettingRange.vue'
  import SettingSwitch from '@/components/settings/ui/SettingSwitch.vue'
  import SettingsButton from '@/components/settings/ui/SettingsButton.vue'

  const groups = [
    { label: '生产操作', items: FACTORY_SHORTCUTS },
    { label: '右下角面板', items: PANEL_SHORTCUTS },
    { label: '图鉴材料操作', items: RECIPE_SHORTCUTS }
  ]

  const preferences = defineModel<FactoryShortcutPreferences>({ required: true })
  const emit = defineEmits<{ reset: [] }>()
  const recording = ref<FactoryShortcut>()
  const conflict = ref<{ id: FactoryShortcut; other: FactoryShortcut; key: string }>()
  const message = ref('')
  const conflictLabel = computed(() => ALL_FACTORY_SHORTCUTS.find(item => item.id === conflict.value?.other)?.label)

  function startRecording(id: FactoryShortcut): void {
    conflict.value = undefined
    message.value = ''
    recording.value = id
  }

  function assign(id: FactoryShortcut, key: string): void {
    recording.value = undefined
    message.value = ''
    const other = ALL_FACTORY_SHORTCUTS.find(item => item.id !== id && shortcutsConflict(id, item.id) && key && preferences.value.keys[item.id] === key)
    conflict.value = other ? { id, other: other.id, key } : undefined
    if (!other) preferences.value.keys[id] = key
  }

  function swap(): void {
    if (!conflict.value) return
    const { id, other, key } = conflict.value
    preferences.value.keys[other] = preferences.value.keys[id]
    preferences.value.keys[id] = key
    conflict.value = undefined
  }

  function restoreAll(): void {
    conflict.value = undefined
    recording.value = undefined
    message.value = ''
    emit('reset')
  }

  function handleKey(event: KeyboardEvent): void {
    if (!recording.value || event.isComposing || event.key === 'Shift') return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape') {
      recording.value = undefined
      message.value = ''
      return
    }
    const key = factoryShortcutKey(event)
    if (key) assign(recording.value, key)
    else message.value = '请选择字母、数字、=、+、-，或搭配 Shift 使用。'
  }
</script>
