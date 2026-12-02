<template>
  <div class="space-y-4" @keydown.capture="handleKey">
    <div class="space-y-2 text-sm">
      <label class="flex gap-2"><input v-model="preferences.enabled" type="checkbox" />启用生产快捷键</label>
      <label class="flex gap-2"><input v-model="preferences.emptyOnly" type="checkbox" />粘贴仅填空槽</label>
      <label class="flex gap-2"><input v-model="preferences.confirmPaste" type="checkbox" />批量粘贴前确认</label>
      <label class="flex gap-2"><input v-model="preferences.fitOnFocus" type="checkbox" />居中时自动缩小以显示全部目标</label>
    </div>
    <div v-for="group in groups" :key="group.label" class="divide-y">
      <h3 class="pb-2 text-sm font-medium">{{ group.label }}</h3>
      <label v-if="group.items === PANEL_SHORTCUTS" class="flex gap-2 py-2 text-sm">
        <input v-model="preferences.panelsEnabled" type="checkbox" />启用右下角面板快捷键
      </label>
      <div v-for="item in group.items" :key="item.id" class="flex flex-wrap items-center gap-2 py-2 text-sm">
        <span class="mr-auto">{{ item.label }}</span>
        <Button size="sm" variant="outline" @click="startRecording(item.id)">
          {{ recording === item.id ? '按新键…' : preferences.keys[item.id] || '未绑定' }}
        </Button>
        <Button size="sm" variant="ghost" @click="assign(item.id, '')">清除</Button>
        <Button size="sm" variant="ghost" @click="assign(item.id, item.key)">恢复默认</Button>
      </div>
    </div>
    <div v-if="conflict" class="space-y-2 text-sm" role="status">
      <p>{{ conflict.key }} 已用于「{{ conflictLabel }}」。</p>
      <Button size="sm" variant="outline" @click="swap">交换键位</Button>
      <Button size="sm" variant="ghost" @click="startRecording(conflict.id)">重新输入</Button>
    </div>
    <p v-else-if="message" class="text-sm text-muted-foreground" role="status">{{ message }}</p>
    <p class="text-xs text-muted-foreground">方向键移动 · 空格拖动平移 · Esc 取消 · Ctrl/⌘ + A 全选 · Delete / Backspace 拆除确认</p>
    <Button size="sm" variant="outline" @click="restoreAll">恢复全部默认</Button>
  </div>
</template>

<script setup lang="ts">
  import { computed, ref } from 'vue'
  import { Button } from '@/components/ui/button'
  import { ALL_FACTORY_SHORTCUTS, FACTORY_SHORTCUTS, PANEL_SHORTCUTS, factoryShortcutKey, type FactoryShortcut, type FactoryShortcutPreferences } from '@/composables/useFactoryShortcuts'

  const groups = [
    { label: '生产操作', items: FACTORY_SHORTCUTS },
    { label: '右下角面板', items: PANEL_SHORTCUTS }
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
    const other = ALL_FACTORY_SHORTCUTS.find(item => item.id !== id && key && preferences.value.keys[item.id] === key)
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
