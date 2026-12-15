<template>
  <div class="space-y-2">
    <div class="flex items-center justify-between text-xs">
      <span class="font-medium">模块 · {{ layout.filter(Boolean).length }} / {{ capacity }}</span>
      <span v-if="batch" class="text-muted-foreground">按位置应用，超出目标槽位的部分忽略</span>
    </div>
    <div class="grid grid-cols-9 gap-1 sm:gap-2">
      <button v-for="n in MODULE_LIMIT" :key="n" type="button" :title="hint(n)" :aria-label="hint(n)"
        class="flex min-w-0 flex-col items-center justify-center rounded-md border py-1 text-2xs transition-colors sm:py-2"
        :class="selected === n ? 'border-primary bg-primary/10' : n > capacity ? 'bg-muted text-muted-foreground' : 'hover:border-primary'"
        :aria-expanded="selected === n" :aria-disabled="n > capacity" @click="n <= capacity && (selected = selected === n ? 0 : n)">
        <Lock v-if="n > capacity" class="size-4 sm:size-5" />
        <FactoryIcon v-else-if="layout[n-1]" :id="MODULE_ITEMS[layout[n-1]!]" size="lg" class="max-w-full" />
        <Plus v-else class="size-4 text-muted-foreground sm:size-5" />
        <span>{{ n > capacity ? 'Lv'+unlock(n) : label(layout[n-1]) }}</span>
      </button>
    </div>
    <div v-if="selected" class="flex flex-wrap items-center gap-1 rounded-md border bg-muted/30 p-2 text-xs">
      <span>第 {{ selected }} 格</span>
      <button v-for="item in choices" :key="item.type" type="button" class="flex items-center gap-1 rounded border bg-card p-1.5 hover:border-primary disabled:opacity-50"
        :disabled="!batch && !stock(item.type) && layout[selected-1] !== item.type" @click="choose(item.type)">
        <FactoryIcon :id="MODULE_ITEMS[item.type]" size="md" />{{ item.name }} {{ item.effect }} · 库存 {{ stock(item.type) }}
      </button>
      <button type="button" class="rounded border p-1.5" @click="choose(null)">移除</button>
    </div>
  </div>
</template>
<script setup lang="ts">
  import { ref } from 'vue'
  import { Lock, Plus } from 'lucide-vue-next'
  import { MODULE_ITEMS, MODULE_LIMIT } from '@/logic/factory/engine'
  import { useFactoryStore } from '@/stores/factoryStore'
  import type { BuildingInstance, ModuleType } from '@/types/factory'
  import FactoryIcon from './FactoryIcon.vue'

  const props = defineProps<{ layout: BuildingInstance['modules']; capacity: number; level?: number; batch?: boolean }>()
  const emit = defineEmits<{ change: [layout: BuildingInstance['modules'], index: number] }>()
  const store = useFactoryStore()
  const selected = ref(0)
  const choices = [
    { type: 'speed', name: '速度', effect: '+20%' },
    { type: 'productivity', name: '产能', effect: '+10%' },
    { type: 'efficiency', name: '节能', effect: '−30%' }
  ] as const
  const stock = (type: ModuleType) => Math.floor(store.factory.stock[MODULE_ITEMS[type]] ?? 0)
  const unlock = (n: number) => 2 * (n - props.capacity + Math.floor((props.level ?? 1) / 2))
  const label = (type?: ModuleType | null) => choices.find(item => item.type === type)?.name ?? '空'
  function hint(n: number) {
    if (n > props.capacity) return `Lv${unlock(n)} 解锁`
    const item = choices.find(item => item.type === props.layout[n - 1])
    return `第 ${n} 格 · ${item ? item.name + '模块 ' + item.effect : '点击选择模块'}`
  }
  function choose(type: ModuleType | null) {
    const next = Array.from({ length: props.capacity }, (_, index) => props.layout[index] ?? null)
    next[selected.value - 1] = type
    emit('change', next, selected.value - 1)
    selected.value = 0
  }
</script>
