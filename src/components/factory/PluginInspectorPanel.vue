<template>
  <div v-if="panels.length" class="mt-4 space-y-3">
    <div class="flex items-center justify-between">
      <div class="text-sm font-medium">插件面板</div>
      <Badge variant="outline" class="text-[10px] font-normal">声明式 · 只读快照</Badge>
    </div>
    <section v-for="panel in panels" :key="panel.id" class="rounded-lg border bg-muted/20 p-3">
      <div class="mb-2">
        <div class="text-[12px] font-medium">{{ panel.title }}</div>
        <div v-if="panel.description" class="mt-0.5 text-[10px] text-muted-foreground">{{ panel.description }}</div>
      </div>
      <div class="space-y-2">
        <template v-for="(element, index) in panel.elements" :key="`${panel.id}-${index}`">
          <p v-if="element.type === 'text'" class="text-[11px]" :class="textTone(element.tone)">{{ element.text }}</p>
          <div v-else-if="element.type === 'divider'" class="border-t" />
          <div v-else-if="element.type === 'status'" class="flex items-center justify-between gap-2 text-[11px]">
            <span class="text-muted-foreground">{{ element.label }}</span>
            <Badge variant="outline" class="text-[10px]" :class="toneClass(element.tone)">{{ display(panel.id, element.value) }}</Badge>
          </div>
          <div v-else-if="element.type === 'progress'" class="space-y-1">
            <div class="flex items-center justify-between text-[11px]">
              <span class="text-muted-foreground">{{ element.label }}</span>
              <span class="font-medium tabular-nums">{{ progressLabel(panel.id, element) }}</span>
            </div>
            <Progress :model-value="progressPercent(panel.id, element)" class="h-1.5" />
          </div>
          <div v-else-if="element.type === 'kv'" class="grid gap-1.5 sm:grid-cols-2">
            <div v-for="item in element.items" :key="`${panel.id}-${item.label}`" class="flex items-center justify-between gap-2 rounded-md border bg-background/40 px-2 py-1 text-[10px]">
              <span class="text-muted-foreground">{{ item.label }}</span>
              <span class="font-medium tabular-nums" :class="toneClass(item.tone)">{{ display(panel.id, item.value) }}</span>
            </div>
          </div>
          <Button
            v-else-if="element.type === 'button'"
            :variant="element.variant === 'danger' ? 'destructive' : element.variant === 'outline' ? 'outline' : 'default'"
            size="sm"
            class="h-7 px-2 text-[10px]"
            @click="runCommand(panel.id, element.command, element.args)"
          >
            {{ element.label }}
          </Button>
        </template>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { toast } from 'vue-sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { useFactoryStore } from '@/stores/factoryStore'
import { getActivePlugins } from '@/plugins/active'
import type { BuildingInstance } from '@/types/factory'
import type { PluginUiElement, PluginUiPanel } from '@/plugins/schema'

const props = defineProps<{ instance: BuildingInstance; behavior: string }>()
const store = useFactoryStore()
const supervisor = getActivePlugins()

const panels = computed<PluginUiPanel[]>(() => supervisor?.panelsForBehavior(props.behavior) ?? [])

function pluginIdOf(panelId: string): string {
  return panelId.split(':')[0] ?? panelId
}

let snapshotRevision = -1
const snapshotCache = new Map<string, Record<string, unknown>>()

function snapshotOf(panelId: string): Record<string, unknown> {
  // 一个 revision 内复用同一份快照，避免每个字段都触发一次 WASM 调用。
  if (store.revision !== snapshotRevision) {
    snapshotCache.clear()
    snapshotRevision = store.revision
  }
  const cached = snapshotCache.get(panelId)
  if (cached) return cached
  const next = supervisor?.uiSnapshot(pluginIdOf(panelId), props.instance.id) ?? {}
  snapshotCache.set(panelId, next)
  return next
}

function display(panelId: string, key: string): string {
  const value = snapshotOf(panelId)[key]
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(2)
  return value === undefined || value === null || value === '' ? '—' : String(value)
}

function progressPercent(panelId: string, element: Extract<PluginUiElement, { type: 'progress' }>): number {
  const value = Number(snapshotOf(panelId)[element.value] ?? 0)
  const max = element.max ?? 1
  if (!Number.isFinite(value) || max <= 0) return 0
  return Math.max(0, Math.min(100, (value / max) * 100))
}

function progressLabel(panelId: string, element: Extract<PluginUiElement, { type: 'progress' }>): string {
  const value = snapshotOf(panelId)[element.value]
  const number = typeof value === 'number' ? value.toFixed(2) : display(panelId, element.value)
  return `${number}${element.unit ?? ''}`
}

function toneClass(tone?: 'ok' | 'warn' | 'danger' | 'muted'): string {
  if (tone === 'ok') return 'text-[var(--success)]'
  if (tone === 'warn') return 'text-[var(--warning)]'
  if (tone === 'danger') return 'text-destructive'
  if (tone === 'muted') return 'text-muted-foreground'
  return ''
}

function textTone(tone?: 'muted' | 'default' | 'danger'): string {
  if (tone === 'muted') return 'text-muted-foreground'
  if (tone === 'danger') return 'text-destructive'
  return ''
}

function runCommand(panelId: string, command: string, args?: Record<string, unknown>): void {
  const result = store.pluginCommand(pluginIdOf(panelId), command, { ...args, buildingId: props.instance.id })
  if (!result.ok) {
    console.warn('[plugin] 命令失败', command, result.reason)
    toast.error('插件命令执行失败')
    return
  }
  toast.success('插件命令已执行')
}
</script>
