<template>
  <div v-if="panels.length" class="mt-4 space-y-3">
    <div class="flex items-center justify-between">
      <div class="text-sm font-medium">插件面板</div>
      <Badge variant="outline" class="text-[10px] font-normal">声明式 / 沙箱</Badge>
    </div>
    <section v-for="panel in panels" :key="panel.id" class="rounded-lg border bg-muted/20 p-3">
      <div class="mb-2">
        <div class="text-[12px] font-medium">{{ panel.title }}</div>
        <div v-if="panel.description" class="mt-0.5 text-[10px] text-muted-foreground">{{ panel.description }}</div>
      </div>
      <iframe
        v-if="panel.iframe"
        :title="panel.title"
        :srcdoc="iframeDocument(panel)"
        sandbox="allow-scripts"
        referrerpolicy="no-referrer"
        class="plugin-iframe h-56 w-full rounded-md border bg-background"
        @load="iframeLoaded(panel.id, $event)"
      />
      <div v-else-if="panel.elements" class="space-y-2">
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
      <p v-else class="text-[10px] text-muted-foreground">该面板没有可渲染内容。</p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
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

/** iframe 面板只允许脚本、内联样式和 data/blob 图片；网络与父级导航被 CSP 禁止。 */
const IFRAME_CSP =
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; font-src 'none'; media-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'">`

function iframeDocument(panel: PluginUiPanel): string {
  const html = panel.iframe?.html ?? ''
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, match => `${match}${IFRAME_CSP}`)
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, match => `${match}<head>${IFRAME_CSP}</head>`)
  return `<!doctype html><html><head>${IFRAME_CSP}</head><body>${html}</body></html>`
}

const iframeWindows = new Map<string, Window>()

function iframeLoaded(panelId: string, event: Event): void {
  const frame = event.target as HTMLIFrameElement | null
  if (!frame?.contentWindow) return
  iframeWindows.set(panelId, frame.contentWindow)
  frame.contentWindow.postMessage({ type: 'factory.plugin.host-ready', panelId }, '*')
}

function onIframeMessage(event: MessageEvent): void {
  const data = event.data as { type?: string; panelId?: string; command?: string; args?: Record<string, unknown> } | null
  if (!data || data.type !== 'factory.plugin.command' || typeof data.panelId !== 'string' || typeof data.command !== 'string') return
  // 只接受某个已挂载 iframe 自身发来的消息，防止其他 iframe 伪造 panelId 调用别的插件命令。
  const panel = panels.value.find(item => item.iframe && iframeWindows.get(item.id) === event.source)
  if (!panel || panel.id !== data.panelId) return
  // 只接受本面板所属插件的命令；实际归属仍由 store/监督器再次校验。
  if (!data.command.startsWith(`${pluginIdOf(panel.id)}:`)) return
  runCommand(panel.id, data.command, data.args)
}

onMounted(() => window.addEventListener('message', onIframeMessage))
onBeforeUnmount(() => {
  window.removeEventListener('message', onIframeMessage)
  iframeWindows.clear()
})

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
