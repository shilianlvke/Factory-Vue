<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-h-[85svh] max-w-2xl gap-4 overflow-auto">
      <DialogHeader>
        <DialogTitle>管理区域</DialogTitle>
        <DialogDescription>选中格子后可以调整区域范围。删除区域会保留建筑。</DialogDescription>
      </DialogHeader>
      <div class="flex flex-wrap items-end justify-between gap-3 rounded-xl border bg-muted/30 p-3">
        <label v-if="zones.length" class="grid min-w-44 flex-1 gap-1 text-xs font-medium text-muted-foreground">
          当前区域
          <Select v-model="zoneId">
            <SelectTrigger class="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem v-for="zone in zones" :key="zone.id" :value="zone.id">{{ zone.name }}（{{ zone.cells.length }} 格）</SelectItem>
            </SelectContent>
          </Select>
        </label>
        <p v-else class="text-sm text-muted-foreground">还没有区域。</p>
        <Button size="sm" variant="outline" :disabled="!cells.length" @click="emit('create')">从选区新建（{{ cells.length }} 格）</Button>
      </div>
      <template v-if="selected">
        <div class="space-y-3 rounded-xl border p-4">
          <div class="flex items-center gap-2">
            <span class="size-3 rounded-full ring-1 ring-border" :style="{ backgroundColor: selected.color }" />
            <h3 class="font-medium">{{ selected.name }}</h3>
            <span class="text-xs tabular-nums text-muted-foreground">{{ selected.cells.length }} 格</span>
            <Button size="sm" variant="ghost" class="ml-auto" @click="emit('locate', selected)">定位</Button>
          </div>
          <div class="grid grid-cols-[1fr_auto] gap-3">
            <label class="grid gap-1 text-xs text-muted-foreground">
              名称<input v-model="name" maxlength="24" class="h-8 rounded-md border bg-background px-2 text-xs text-foreground" />
            </label>
          </div>
          <div class="space-y-1 text-xs text-muted-foreground">
            <span>区域颜色</span>
            <ZoneColorPicker v-model="color" />
          </div>
          <div class="space-y-1 text-xs text-muted-foreground">
            <span>游戏图标</span>
            <input v-model="iconSearch" placeholder="搜索材料或建筑图标…" class="h-8 w-full rounded-md border bg-background px-2" />
            <div class="grid max-h-36 grid-cols-8 gap-1 overflow-y-auto rounded-md border p-1">
              <button type="button" title="无图标" aria-label="无图标" class="aspect-square rounded border hover:bg-accent" :aria-pressed="!icon" @click="icon = ''">无</button>
              <button v-for="item in filteredIcons" :key="item.id" type="button"
                class="grid aspect-square place-items-center rounded border hover:bg-accent"
                :class="icon === item.id ? 'border-primary bg-primary/10' : 'border-transparent'"
                :title="item.name" :aria-label="item.name" :aria-pressed="icon === item.id" @click="selectIcon(item.id, item.name)">
                <FactoryIcon :id="item.id" size="md" />
              </button>
            </div>
          </div>
          <Button size="sm" :disabled="!name.trim()" @click="save">保存信息</Button>
        </div>
        <div v-if="!pending" class="flex flex-wrap items-center gap-2 border-t pt-3">
          <Button size="sm" variant="outline" :disabled="!addCount" @click="pending = 'add'">加入 {{ addCount }} 格</Button>
          <Button size="sm" variant="outline" :disabled="!removeCount" @click="pending = 'remove'">移出 {{ removeCount }} 格</Button>
          <Button size="sm" variant="ghost" class="ml-auto text-destructive" @click="pending = 'delete'">删除区域</Button>
        </div>
        <div v-else class="space-y-3 rounded-xl border bg-muted/40 p-4 text-sm">
          <p v-if="pending === 'add'">将 {{ addCount }} 格加入「{{ selected.name }}」。{{ impact }}</p>
          <p v-else-if="pending === 'remove' && removeCount < selected.cells.length">从「{{ selected.name }}」移出 {{ removeCount }} 格？建筑会保留。</p>
          <p v-else>删除「{{ selected.name }}」的 {{ selected.cells.length }} 个区域标记？建筑会保留。</p>
          <div class="flex gap-2">
            <Button size="sm" variant="outline" @click="pending = null">取消</Button>
            <Button size="sm" @click="applyChange">确认</Button>
          </div>
        </div>
      </template>
    </DialogContent>
  </Dialog>
</template>

<script setup lang="ts">
  import { computed, ref, watch } from 'vue'
  import { toast } from 'vue-sonner'
  import FactoryIcon from './FactoryIcon.vue'
  import ZoneColorPicker from './ZoneColorPicker.vue'
  import { zoneColorForIcon } from '@/config/factory/zoneColors'
  import { Button } from '@/components/ui/button'
  import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
  import { BUILDINGS, MATERIALS } from '@/config/legacyGameConfig'
  import { useFactoryStore } from '@/stores/factoryStore'
  import type { FactoryZone } from '@/types/factory'

  const open = defineModel<boolean>('open', { required: true })
  const zoneId = defineModel<string>('zoneId', { required: true })
  const props = defineProps<{ zones: FactoryZone[]; cells: string[] }>()
  const emit = defineEmits<{ create: []; locate: [zone: FactoryZone] }>()
  const store = useFactoryStore()
  const name = ref('')
  const color = ref('#3b82f6')
  const icon = ref('')
  const pending = ref<'add' | 'remove' | 'delete' | null>(null)
  const iconSearch = ref('')
  const icons = computed(() => ({ ...MATERIALS, ...BUILDINGS }))
  const filteredIcons = computed(() => {
    const query = iconSearch.value.trim().toLowerCase()
    return Object.values(icons.value).filter(item => item.name.includes(query) || item.id.toLowerCase().includes(query))
  })
  function selectIcon(id: string, label: string): void {
    if (!name.value.trim()) name.value = label
    icon.value = id
    color.value = zoneColorForIcon(id)
  }
  const selected = computed(() => props.zones.find(zone => zone.id === zoneId.value))
  const selectedCells = computed(() => new Set(selected.value?.cells))
  const picked = computed(() => new Set(props.cells))
  const addCount = computed(() => props.cells.filter(cell => !selectedCells.value.has(cell)).length)
  const removeCount = computed(() => props.cells.filter(cell => selectedCells.value.has(cell)).length)
  const impact = computed(() => props.zones.flatMap(zone => {
    if (zone.id === zoneId.value) return []
    const count = zone.cells.filter(cell => picked.value.has(cell)).length
    return count ? [`「${zone.name}」移出 ${count} 格${count === zone.cells.length ? '并删除空区域' : ''}。`] : []
  }).join(''))

  watch([open, selected, () => props.zones.length], () => {
    if (!open.value) return
    if (!selected.value) zoneId.value = props.zones[0]?.id ?? ''
    const zone = selected.value
    if (zone) {
      name.value = zone.name
      color.value = zone.color
      icon.value = zone.icon ?? ''
    }
    iconSearch.value = ''
    pending.value = null
  })

  function save(): void {
    if (!store.updateZone(zoneId.value, { name: name.value, color: color.value, icon: icon.value }).ok) toast.error('保存区域失败')
  }

  function applyChange(): void {
    const mode = pending.value
    pending.value = null
    if (!mode) return
    const result = mode === 'delete' ? store.deleteZone(zoneId.value) : store.updateZone(zoneId.value, { mode, cells: props.cells })
    if (!result.ok) toast.error('调整区域失败')
  }
</script>
