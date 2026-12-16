<template>
  <div class="container mx-auto space-y-4 p-4 sm:p-6">
    <FactoryPageHeader
      title="模板库"
      description="恒星系生成模板只提供权重与范围，同模板在不同坐标仍会生成不同的天体。模板库是浏览与管理的唯一入口，开局时在候选页选用。"
      :icon="Layers"
    >
      <template #badges>
        <Badge variant="outline" class="text-3xs">内置 {{ builtinCount }}</Badge>
        <Badge variant="secondary" class="text-3xs">我的模板 {{ customCount }}</Badge>
      </template>
      <template #actions>
        <Button variant="outline" size="sm" class="gap-1 text-3xs" @click="reload">
          <RefreshCw class="h-3.5 w-3.5" :class="loading ? 'animate-spin' : ''" />刷新
        </Button>
      </template>
    </FactoryPageHeader>

    <Card v-if="!net.isOnline">
      <CardContent class="flex items-start gap-2 p-4 text-xs text-muted-foreground">
        <Info class="mt-0.5 h-4 w-4 shrink-0 text-[var(--warn)]" />
        <span>模板库需要服务器账号。请先在启动台使用邮箱账号进入宇宙，再回到这里管理模板。</span>
      </CardContent>
    </Card>

    <Card v-else>
      <CardHeader class="pb-2">
        <CardTitle class="flex items-center gap-2 text-sm"><Download class="h-4 w-4 text-primary" />导入分享码</CardTitle>
        <CardDescription class="text-xs">分享码只引用不可变的模板版本；导入后会克隆为你自己的模板，不随原作者改版。</CardDescription>
      </CardHeader>
      <CardContent>
        <div class="grid gap-2 md:grid-cols-[1fr_auto]">
          <Input v-model="importCode" placeholder="SHR-XXXXXXXXXXXX" maxlength="64" />
          <Button class="gap-1" :disabled="importing || !importCode.trim()" @click="onImport">
            <Plus class="h-4 w-4" />导入
          </Button>
        </div>
        <p v-if="importMessage" class="mt-2 flex items-center gap-1 text-2xs text-muted-foreground">
          <Info class="h-3.5 w-3.5" />{{ importMessage }}
        </p>
      </CardContent>
    </Card>

    <div class="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h3 class="text-sm font-semibold">全部模板</h3>
        <p class="text-2xs text-muted-foreground">可母星模板能直接用于开局；其余模板只影响生成权重，不进入母星选择。</p>
      </div>
      <div class="flex flex-wrap gap-1">
        <Button
          v-for="filter in FILTERS"
          :key="filter.id"
          size="sm"
          :variant="activeFilter === filter.id ? 'secondary' : 'ghost'"
          class="h-7 px-2 text-3xs"
          @click="activeFilter = filter.id"
        >
          {{ filter.label }}
        </Button>
      </div>
    </div>

    <div v-if="!visibleTemplates.length" class="rounded-lg border border-dashed p-8 text-center text-xs text-muted-foreground">
      {{ net.isOnline ? '没有符合当前筛选的模板。' : '读取模板需要先连接服务器。' }}
    </div>

    <div v-else class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      <Card v-for="template in visibleTemplates" :key="`${template.id}:${template.version}`">
        <CardHeader class="pb-2">
          <CardTitle class="flex items-start justify-between gap-2 text-sm">
            <span class="flex min-w-0 items-center gap-1.5">
              <Layers class="h-4 w-4 shrink-0 text-primary" />
              <span class="truncate" :title="template.name">{{ template.name }}</span>
            </span>
            <Badge :variant="template.homeworldAllowed ? 'secondary' : 'outline'" class="shrink-0 text-3xs">
              {{ template.homeworldAllowed ? '可母星' : '不可母星' }}
            </Badge>
          </CardTitle>
          <CardDescription class="text-2xs">
            {{ familyLabel(template.family) }} · v{{ template.version }} · {{ template.custom ? '自制' : '内置' }}
          </CardDescription>
        </CardHeader>
        <CardContent class="space-y-2.5">
          <p class="min-h-[2.5rem] text-2xs leading-snug text-muted-foreground">{{ template.description }}</p>

          <div class="grid grid-cols-2 gap-1.5 text-center text-2xs">
            <div class="rounded-md border bg-muted/20 p-1.5">
              <div class="text-muted-foreground">行星</div>
              <div class="font-semibold tabular-nums">{{ template.planetMin }}–{{ template.planetMax }}</div>
            </div>
            <div class="rounded-md border bg-muted/20 p-1.5">
              <div class="text-muted-foreground">卫星上限</div>
              <div class="font-semibold tabular-nums">{{ template.satelliteMax }}</div>
            </div>
          </div>

          <div v-if="template.custom" class="rounded-md border p-2">
            <div class="flex items-center justify-between text-3xs">
              <span class="text-muted-foreground">分享码</span>
              <span class="tabular-nums" :class="shareState(template).live ? 'text-[var(--success)]' : 'text-muted-foreground'">{{ shareState(template).text }}</span>
            </div>
            <div class="mt-1.5 flex flex-wrap gap-1">
              <Button size="sm" variant="outline" class="h-7 px-2 text-3xs" :disabled="busy" @click="onShare(template)">
                {{ shareState(template).live ? '重签分享' : '生成分享码' }}
              </Button>
              <Button size="sm" variant="outline" class="h-7 px-2 text-3xs" :disabled="busy || !shareState(template).live" @click="onCopy(template)">
                复制
              </Button>
              <Button size="sm" variant="outline" class="h-7 px-2 text-3xs" :disabled="busy || !shareState(template).live" @click="onRevoke(template)">
                撤销
              </Button>
              <Button size="sm" variant="outline" class="h-7 px-2 text-3xs text-destructive" :disabled="busy" @click="onDelete(template)">
                {{ pendingDelete === template.id ? '确认删除' : '删除' }}
              </Button>
            </div>
          </div>

          <Button size="sm" variant="secondary" class="h-7 w-full gap-1 text-3xs" :disabled="previewing === template.id" @click="onPreview(template)">
            <Eye class="h-3.5 w-3.5" />查看示例天体
          </Button>
        </CardContent>
      </Card>
    </div>

    <Dialog :open="Boolean(preview)" @update:open="open => { if (!open) preview = null }">
      <DialogScrollContent class="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{{ previewTitle }}</DialogTitle>
          <DialogDescription>
            示例由固定种子生成，只用于比较权重差异；真实候选会按坐标与模板版本重新生成。
          </DialogDescription>
        </DialogHeader>
        <div v-if="preview" class="space-y-3">
          <div class="grid grid-cols-2 gap-1.5 text-center text-2xs sm:grid-cols-4">
            <div class="rounded-md border bg-muted/20 p-1.5">
              <div class="text-muted-foreground">恒星</div>
              <div class="font-semibold">{{ preview.starCount }} · {{ starLabel(preview.starClass) }}</div>
            </div>
            <div class="rounded-md border bg-muted/20 p-1.5">
              <div class="text-muted-foreground">行星</div>
              <div class="font-semibold tabular-nums">{{ preview.planetCount }}</div>
            </div>
            <div class="rounded-md border bg-muted/20 p-1.5">
              <div class="text-muted-foreground">平均宜居</div>
              <div class="font-semibold tabular-nums">{{ percent(preview.summary.habitability) }}</div>
            </div>
            <div class="rounded-md border bg-muted/20 p-1.5">
              <div class="text-muted-foreground">危险度</div>
              <div class="font-semibold tabular-nums">{{ percent(preview.summary.danger) }}</div>
            </div>
          </div>

          <div class="divide-y rounded-md border">
            <div v-for="planet in preview.planets" :key="planet.index" class="flex flex-wrap items-center justify-between gap-2 px-2 py-1.5 text-2xs">
              <span class="flex items-center gap-1.5">
                <span class="tabular-nums text-muted-foreground">{{ String(planet.index + 1).padStart(2, '0') }}</span>
                <b>{{ biomeLabel(planet.biome) }}</b>
                <span class="text-muted-foreground">{{ sizeLabel(planet.size) }} · {{ hazardLabel(planet.hazard) }}</span>
              </span>
              <span class="flex items-center gap-2">
                <span class="text-muted-foreground">资源 {{ resourceLabel(planet.resourceBias) }} · 卫星 {{ planet.satelliteCount }}</span>
                <Badge :variant="planet.homeworldEligible ? 'secondary' : 'outline'" class="text-3xs">
                  {{ planet.homeworldEligible ? '可落户' : '不可落户' }}
                </Badge>
                <span class="w-10 text-right font-semibold tabular-nums">{{ percent(planet.habitability) }}</span>
              </span>
            </div>
          </div>
          <p class="text-3xs text-muted-foreground">配置哈希 {{ preview.configHash.slice(0, 16) }} · 模板版本 v{{ preview.templateVersion }}</p>
        </div>
      </DialogScrollContent>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
  import { computed, onMounted, ref } from 'vue'
  import { toast } from 'vue-sonner'
  import { Layers, Download, Eye, Info, Plus, RefreshCw } from 'lucide-vue-next'
  import { Badge } from '@/components/ui/badge'
  import { Button } from '@/components/ui/button'
  import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
  import { Dialog, DialogDescription, DialogHeader, DialogScrollContent, DialogTitle } from '@/components/ui/dialog'
  import { Input } from '@/components/ui/input'
  import FactoryPageHeader from '@/components/factory/FactoryPageHeader.vue'
  import { useNetStore } from '@/stores/netStore'
  import type { TemplatePreviewView, TemplateSummaryView } from '@/core/protocol'

  const net = useNetStore()
  const templates = ref<TemplateSummaryView[]>([])
  const loading = ref(false)
  const busy = ref(false)
  const importing = ref(false)
  const importCode = ref('')
  const importMessage = ref('')
  const activeFilter = ref<'all' | 'homeworld' | 'library' | 'mine'>('all')
  const preview = ref<TemplatePreviewView | null>(null)
  const previewing = ref('')
  const pendingDelete = ref('')

  const FILTERS: Array<{ id: typeof activeFilter.value; label: string }> = [
    { id: 'all', label: '全部' },
    { id: 'homeworld', label: '可母星' },
    { id: 'library', label: '不可母星' },
    { id: 'mine', label: '我的模板' }
  ]

  const FAMILY_LABELS: Record<string, string> = {
    habitable: '温和型',
    mining: '富矿型',
    energy: '能源型',
    cold: '寒冷型',
    chemical: '化工型',
    exotic: '异质型'
  }

  const BIOME_LABELS: Record<string, string> = {
    lush: '乐土',
    rocky: '岩质',
    ocean: '海洋',
    desert: '荒漠',
    frozen: '冰封',
    toxic: '毒气',
    lava: '熔岩',
    gas: '气态',
    barren: '荒芜',
    superEarth: '超地球',
    crystal: '晶体',
    radioactive: '辐射'
  }

  const HAZARD_LABELS: Record<string, string> = {
    none: '无害',
    low: '低危',
    moderate: '中危',
    high: '高危',
    extreme: '极端'
  }

  const SIZE_LABELS: Record<string, string> = { tiny: '微型', small: '小型', medium: '中型', large: '大型' }

  const RESOURCE_LABELS: Record<string, string> = {
    ironOre: '铁矿',
    copperOre: '铜矿',
    coal: '煤炭',
    stone: '石料',
    crudeOil: '原油',
    water: '水',
    uraniumOre: '铀矿',
    balanced: '均衡'
  }

  const STAR_LABELS: Record<string, string> = {
    yellow: '黄矮星',
    red: '红矮星',
    blue: '蓝巨星',
    green: '绿星',
    white: '白矮星'
  }

  const builtinCount = computed(() => templates.value.filter(item => !item.custom).length)
  const customCount = computed(() => templates.value.filter(item => item.custom).length)

  const visibleTemplates = computed(() => {
    if (activeFilter.value === 'homeworld') return templates.value.filter(item => item.homeworldAllowed)
    if (activeFilter.value === 'library') return templates.value.filter(item => !item.homeworldAllowed)
    if (activeFilter.value === 'mine') return templates.value.filter(item => item.custom)
    return templates.value
  })

  const previewTitle = computed(() => {
    const template = templates.value.find(item => item.id === preview.value?.templateId)
    return template ? `${template.name} · 示例天体` : '示例天体'
  })

  const familyLabel = (family: string): string => FAMILY_LABELS[family] ?? family
  const biomeLabel = (biome: string): string => BIOME_LABELS[biome] ?? biome
  const hazardLabel = (hazard: string): string => HAZARD_LABELS[hazard] ?? hazard
  const sizeLabel = (size: string): string => SIZE_LABELS[size] ?? size
  const resourceLabel = (bias: string): string => RESOURCE_LABELS[bias] ?? bias
  const starLabel = (star: string): string => STAR_LABELS[star] ?? star
  const percent = (value: number): string => `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`

  const shareState = (template: TemplateSummaryView): { live: boolean; text: string } => {
    if (!template.shareCode) return { live: false, text: '未分享' }
    if (template.shareExpiresAt && template.shareExpiresAt <= Date.now()) return { live: false, text: '已过期' }
    return { live: true, text: template.shareCode }
  }

  async function reload(): Promise<void> {
    if (!net.isOnline) {
      templates.value = []
      return
    }
    loading.value = true
    try {
      const result = await net.requestTemplates('library')
      if (result?.ok && Array.isArray(result.templates)) templates.value = result.templates
      else if (result && !result.ok) toast.error(`读取模板失败：${result.error || 'unknown'}`)
    } finally {
      loading.value = false
    }
  }

  async function refreshList(): Promise<void> {
    const result = await net.requestTemplates('library')
    if (result?.ok && Array.isArray(result.templates)) templates.value = result.templates
  }

  async function onPreview(template: TemplateSummaryView): Promise<void> {
    if (previewing.value) return
    previewing.value = template.id
    try {
      const result = await net.previewTemplate(template.id, undefined, template.version)
      if (result?.ok && result.preview) preview.value = result.preview
      else toast.error(`预览失败：${result?.error || 'unknown'}`)
    } finally {
      previewing.value = ''
    }
  }

  async function onShare(template: TemplateSummaryView): Promise<void> {
    if (busy.value) return
    busy.value = true
    try {
      const result = await net.shareTemplate(template.id)
      if (!result?.ok || !result.code) {
        toast.error(result?.error === 'TEMPLATE_NOT_SETTLEABLE' ? '该模板不可作为母星，不能分享' : '分享码生成失败')
        return
      }
      const expiresAt = result.expiresAt ?? Date.now()
      importMessage.value = `已生成分享码 ${result.code}，有效期至 ${new Date(expiresAt).toLocaleDateString()}`
      toast.success('分享码已生成')
      await refreshList()
    } finally {
      busy.value = false
    }
  }

  async function onRevoke(template: TemplateSummaryView): Promise<void> {
    if (busy.value) return
    busy.value = true
    try {
      const result = await net.revokeTemplateShare(template.id)
      if (!result?.ok) {
        toast.error('撤销失败')
        return
      }
      toast.success('分享码已撤销')
      await refreshList()
    } finally {
      busy.value = false
    }
  }

  async function onCopy(template: TemplateSummaryView): Promise<void> {
    const code = shareState(template).text
    if (!shareState(template).live) return
    try {
      await navigator.clipboard.writeText(code)
      toast.success('分享码已复制')
    } catch {
      toast.error('复制失败，请手动选择分享码')
    }
  }

  async function onDelete(template: TemplateSummaryView): Promise<void> {
    if (busy.value) return
    if (pendingDelete.value !== template.id) {
      pendingDelete.value = template.id
      return
    }
    pendingDelete.value = ''
    busy.value = true
    try {
      const result = await net.deleteTemplate(template.id)
      if (!result?.ok) {
        toast.error(`删除失败：${result?.error || 'unknown'}`)
        return
      }
      toast.success('模板已删除')
      await refreshList()
    } finally {
      busy.value = false
    }
  }

  async function onImport(): Promise<void> {
    const code = importCode.value.trim()
    if (importing.value || !code) return
    importing.value = true
    try {
      const result = await net.importTemplate(code)
      if (!result?.ok || !result.template) {
        const text =
          result?.error === 'SHARE_CODE_EXPIRED'
            ? '分享码已过期'
            : result?.error === 'SHARE_CODE_REVOKED'
              ? '分享码已撤销'
              : result?.error === 'CUSTOM_TEMPLATE_INVALID'
                ? '自制模板数量已达上限'
                : '分享码无效'
        importMessage.value = text
        toast.error(text)
        return
      }
      importMessage.value = `已导入「${result.template.name}」，可在开局候选页选用。`
      importCode.value = ''
      toast.success('模板已导入')
      await refreshList()
    } finally {
      importing.value = false
    }
  }

  onMounted(() => {
    void reload()
  })
</script>
