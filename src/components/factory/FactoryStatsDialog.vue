<template>
  <Dialog v-model:open="open">
    <DialogContent :overlay-level="80" data-factory-statistics @keydown="handleCategoryKey" class="flex max-h-[92vh] w-[min(1180px,96vw)] max-w-none flex-col gap-0 overflow-hidden p-0">
      <DialogHeader class="border-b px-4 py-3">
        <div class="pr-8">
          <DialogTitle class="flex flex-wrap items-center gap-2 text-base">
            <ChartSpline class="h-4 w-4 text-primary" />生产统计
            <Badge variant="outline" class="text-3xs">本次会话</Badge>
          </DialogTitle>
          <DialogDescription class="mt-0.5 text-2xs">
            物品和流体按当前速度显示每小时预计增减，电力以 kW 显示最近一小时的需求和可供功率。
          </DialogDescription>
        </div>
      </DialogHeader>

      <!-- 分类 -->
      <div class="flex flex-wrap items-center gap-1 border-b px-3 py-2">
        <Button
          v-for="(item, index) in categories"
          :key="item.id"
          size="sm"
          :variant="category === item.id ? 'secondary' : 'ghost'"
          :title="`${index + 1} · ${item.label}`"
          :aria-keyshortcuts="String(index + 1)"
          class="h-7 gap-1 px-2 text-2xs"
          @click="selectCategory(item.id)"
        >
          <component :is="item.icon" class="h-3.5 w-3.5" />{{ item.label }}
        </Button>
        <div v-if="category === 'items' || category === 'fluids'" class="ml-auto flex items-center gap-1.5">
          <div class="relative w-40">
            <Search class="absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
            <Input v-model="search" placeholder="搜索物品…" class="h-7 pl-7 text-2xs" />
          </div>
        </div>
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto p-3">
        <div v-if="category === 'items' || category === 'fluids'" class="space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-[var(--success-soft)] px-3 py-2">
            <span class="flex items-center gap-1.5 text-xs font-medium"><TrendingUp class="h-3.5 w-3.5 text-[var(--success)]" />生产</span>
            <span class="text-3xs text-muted-foreground">
              现有量 · 预计净增减
            </span>
          </div>

          <div class="grid grid-cols-6 gap-2 sm:grid-cols-8 xl:grid-cols-10">
            <button
              v-for="row in productionRows"
              :key="row.id"
              :data-recipe-material="row.id"
              :class="{ 'ring-2 ring-primary': ui.statsMaterialId === row.id }"
              type="button"
              class="flex min-w-0 flex-col items-center gap-1 rounded-lg border bg-card px-1 py-2 transition-colors hover:border-primary/40 hover:bg-accent/40"
              :title="materialTitle(row)"
              @click="selectedMaterial = row.id"
            >
              <FactoryIcon :id="row.id" size="lg" />
              <div class="flex max-w-full items-center gap-1 text-3xs leading-none tabular-nums">
                <span class="truncate text-muted-foreground">{{ formatNumber(row.stock) }}</span>
                <span v-if="formatChange(row.change)" class="shrink-0 font-medium" :class="rateClass(row.change ?? 0)">{{ formatChange(row.change) }}</span>
              </div>
            </button>
            <div v-if="productionRows.length === 0" class="col-span-full p-6 text-center text-2xs text-muted-foreground">当前时间范围暂无生产或库存记录</div>
          </div>
        </div>

        <!-- 电力 -->
        <div v-else-if="category === 'power'" class="space-y-3">
          <div class="grid grid-cols-2 gap-2 lg:grid-cols-5">
            <button
              v-for="metric in powerMetrics"
              :key="metric.key"
              type="button"
              class="rounded-xl border p-3 text-left hover:border-primary/50 hover:bg-muted/50"
              @click="selectedPower = metric.key"
            >
              <span class="flex justify-between text-xs text-muted-foreground">{{ metric.label }}<ChevronRight class="size-4" /></span>
              <span class="mt-1 block text-xl font-semibold tabular-nums">{{ formatPower(powerTotals[metric.key]) }}</span>
            </button>
            <div class="rounded-lg border p-2">
              <div class="text-3xs text-muted-foreground">全网满足率</div>
              <div class="text-lg font-semibold tabular-nums">{{ powerSatisfaction.toFixed(0) }}%</div>
            </div>
          </div>
          <div class="rounded-lg border p-2">
            <div class="mb-1 flex items-center justify-between text-2xs">
              <span class="flex items-center gap-1.5 font-medium"><Zap class="h-3.5 w-3.5 text-[var(--warn)]" />全网电力曲线</span>
              <span class="flex items-center gap-3 text-3xs text-muted-foreground">
                <span class="flex items-center gap-1"><i class="h-0.5 w-4 bg-[var(--chart-amber)]" />需求</span>
                <span class="flex items-center gap-1"><i class="w-4 border-t-2 border-dashed border-[var(--chart-emerald)]" />可供功率</span>
              </span>
            </div>
            <StatChart :points="powerSeriesDemand" :max="powerGraphMax" tone="amber" :range-label="rangeLabel" :secondary="powerSeriesAvailable" secondary-tone="emerald" :empty-text="powerPaused ? '连接断开，采样暂停' : '等待电力采样…'" />
            <p v-if="powerPaused && powerSeriesDemand.length" class="text-xs text-muted-foreground">连接断开，采样暂停</p>
          </div>
          <div class="grid gap-2 sm:grid-cols-3">
            <button
              v-for="source in powerSources"
              :key="source.key"
              type="button"
              class="rounded-lg border p-2 text-left"
              :class="{ 'border-primary': selectedSources.includes(source.key) }"
              :aria-pressed="selectedSources.includes(source.key)"
              :aria-disabled="selectedSources.length === 1 && selectedSources.includes(source.key)"
              @click="handlePowerSourceToggle(source.key)"
            >
              <div class="flex items-center justify-between text-2xs">
                <span class="flex items-center gap-1.5"><Zap class="h-3 w-3" :class="source.color" />{{ source.label }}</span>
                <span class="tabular-nums">{{ formatPower(source.used) }} / {{ formatPower(source.installed) }}</span>
              </div>
              <div class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                <div class="h-full rounded-full transition-all" :class="source.bar" :style="{ width: `${source.installed > 0 ? Math.min(100, (source.used / source.installed) * 100) : 0}%` }" />
              </div>
            </button>
          </div>
        </div>

        <!-- 建筑 -->
        <div v-else-if="category === 'buildings'" class="space-y-2">
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div class="rounded-lg border p-2"><div class="text-3xs text-muted-foreground">建筑实体</div><div class="text-lg font-semibold tabular-nums">{{ buildings.length }}</div></div>
            <div class="rounded-lg border p-2"><div class="text-3xs text-muted-foreground">运行中</div><div class="text-lg font-semibold tabular-nums text-[var(--success)]">{{ enabledBuildings }}</div></div>
            <div class="rounded-lg border p-2"><div class="text-3xs text-muted-foreground">断料</div><div class="text-lg font-semibold tabular-nums text-[var(--warn)]">{{ buildingStatus.counts.starved }}</div></div>
            <div class="rounded-lg border p-2"><div class="text-3xs text-muted-foreground">欠压</div><div class="text-lg font-semibold tabular-nums text-destructive">{{ buildingStatus.counts.undervolt }}</div></div>
          </div>
          <div class="overflow-hidden rounded-lg border">
            <div class="grid grid-cols-[minmax(8rem,1fr)_4rem_4rem_4rem] gap-2 border-b bg-muted/50 px-2 py-1 text-3xs text-muted-foreground">
              <span>建筑</span><span class="text-right">数量</span><span class="text-right">运行</span><span class="text-right">异常</span>
            </div>
            <div v-for="row in buildingRows" :key="row.id" class="grid grid-cols-[minmax(8rem,1fr)_4rem_4rem_4rem] items-center gap-2 border-b px-2 py-1 text-2xs last:border-b-0">
              <span class="flex min-w-0 items-center gap-1.5"><FactoryIcon :id="row.id" size="sm" /><span class="truncate">{{ row.name }}</span></span>
              <span class="text-right tabular-nums">{{ row.count }}</span>
              <span class="text-right tabular-nums text-[var(--success)]">{{ row.running }}</span>
              <span class="text-right tabular-nums" :class="row.abnormal > 0 ? 'text-[var(--warn)]' : 'text-muted-foreground'">{{ row.abnormal }}</span>
            </div>
            <div v-if="buildingRows.length === 0" class="p-4 text-center text-2xs text-muted-foreground">还没有建筑</div>
          </div>
        </div>

        <!-- 战斗 -->
        <div v-else class="space-y-3">
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div class="rounded-lg border p-2"><div class="text-3xs text-muted-foreground">总清剿波次</div><div class="text-lg font-semibold tabular-nums">{{ totalClears }}</div></div>
            <div class="rounded-lg border p-2"><div class="text-3xs text-muted-foreground">最高波次</div><div class="text-lg font-semibold tabular-nums">{{ maxClearedWave }}</div></div>
            <div class="rounded-lg border p-2"><div class="text-3xs text-muted-foreground">最近结果</div><div class="text-sm font-semibold" :class="lastWaveResult?.won ? 'text-[var(--success)]' : 'text-muted-foreground'">{{ lastWaveResult ? (lastWaveResult.won ? '胜利' : '失败') : '—' }}</div></div>
            <div class="rounded-lg border p-2"><div class="text-3xs text-muted-foreground">最近波次</div><div class="text-lg font-semibold tabular-nums">{{ lastWaveResult?.wave ?? '—' }}</div></div>
          </div>
          <div class="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-6">
            <div v-for="row in clearRows" :key="row.wave" class="rounded-md border bg-muted/20 px-2 py-1 text-2xs">
              <span class="text-muted-foreground">第 {{ row.wave }} 波</span>
              <span class="ml-1 font-medium tabular-nums">×{{ row.count }}</span>
            </div>
          </div>
        </div>
      </div>
    </DialogContent>
    <Dialog :open="selectedMaterial !== null" @update:open="!$event && (selectedMaterial = null)">
      <DialogContent :overlay-level="90" v-if="materialDetail" class="flex h-[min(38rem,80svh)] max-w-2xl flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>{{ materialDetail.name }}产耗明细</DialogTitle>
          <DialogDescription>
            库存 {{ formatNumber(materialDetail.stock) }} / {{ formatNumber(materialDetail.capacity) }}
            <span v-if="materialDetail.full"> · 仓库已满</span>
          </DialogDescription>
        </DialogHeader>
        <div class="grid grid-cols-2 gap-3">
          <div class="rounded-xl border bg-[var(--success-soft)] p-3">
            <p class="text-xs text-muted-foreground">预计产出</p>
            <p class="mt-1 text-lg font-semibold tabular-nums text-[var(--success)]">{{ formatChange(materialDetail.produced) || '—' }}</p>
          </div>
          <div class="rounded-xl border bg-[var(--danger)]/5 p-3">
            <p class="text-xs text-muted-foreground">预计消耗</p>
            <p class="mt-1 text-lg font-semibold tabular-nums text-[var(--danger)]">{{ formatChange(-materialDetail.consumed) || '—' }}</p>
          </div>
        </div>
        <p v-if="materialDetail.full" class="text-xs text-muted-foreground">满仓时会限制实际入库，仍显示当前产耗速度。</p>
        <div class="grid min-h-0 flex-1 content-start items-start gap-4 overflow-y-auto pr-1 sm:grid-cols-2">
          <section v-for="group in materialDetail.groups" :key="group.label" class="min-w-0 rounded-xl border">
            <h3 class="border-b bg-muted/40 px-3 py-2 text-sm font-medium">{{ group.label }}
              <button v-if="group.ids.length" class="float-right text-xs text-primary" @click="locate(group.ids)">选中全部 {{ group.ids.length }} 座</button>
            </h3>
            <p v-if="!group.regions.length" class="px-3 py-3 text-xs text-muted-foreground">当前无{{ group.label }}</p>
            <div v-for="region in group.regions" :key="region.key" class="border-b px-3 last:border-b-0">
              <div class="flex items-center gap-2 py-2 text-sm font-medium">
                <span class="min-w-0 flex-1 truncate">{{ region.name }}</span>
                <span class="tabular-nums" :class="group.sign === '+' ? 'text-[var(--success)]' : 'text-[var(--danger)]'">{{ group.sign }}{{ formatNumber(region.total) }}/h</span>
              </div>
              <ul class="divide-y pb-2">
                <li v-for="line in region.lines.values()" :key="line.name" class="flex justify-between gap-2 py-1.5 text-xs">
                  <button class="text-left hover:underline" @click="locate(line.buildings)">{{ line.name }} ×{{ line.buildings.size }} · 定位</button>
                  <span class="shrink-0 tabular-nums">{{ group.sign }}{{ formatNumber(line.total) }}/h</span>
                </li>
              </ul>
            </div>
          </section>
        </div>
      </DialogContent>
    </Dialog>
    <Dialog :open="selectedPower !== null" @update:open="!$event && (selectedPower = null)">
      <DialogContent :overlay-level="90" v-if="selectedPowerMetric" class="max-h-[80svh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{{ selectedPowerMetric.label }}明细</DialogTitle>
          <DialogDescription>{{ selectedPower === 'demand' ? '全网需电建筑按类型汇总。' : '按所选电源汇总。' }}</DialogDescription>
        </DialogHeader>
        <div class="rounded-xl border bg-muted/40 p-4 text-xl font-semibold tabular-nums">
          {{ formatPower(powerTotals[selectedPowerMetric.key]) }}
        </div>
        <ul v-if="powerDetails.length" class="divide-y rounded-xl border px-3">
          <li v-for="row in powerDetails" :key="row.label" class="flex items-center justify-between gap-3 py-3 text-sm">
            <span>{{ row.label }} <span v-if="row.count" class="text-muted-foreground">×{{ row.count }}</span></span>
            <span class="shrink-0 font-medium tabular-nums">{{ formatPower(row.value) }}</span>
          </li>
        </ul>
        <p v-else class="p-3 text-sm text-muted-foreground">当前没有电力需求。</p>
      </DialogContent>
    </Dialog>
  </Dialog>
</template>

<script setup lang="ts">
  import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
  import type { Component } from 'vue'
  import { ChartSpline, ChevronRight, Factory, Flame, Search, Swords, TrendingUp, Zap } from 'lucide-vue-next'
  import { Badge } from '@/components/ui/badge'
  import { Button } from '@/components/ui/button'
  import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
  import { Input } from '@/components/ui/input'
  import FactoryIcon from '@/components/factory/FactoryIcon.vue'
  import StatChart from '@/components/factory/StatChart.vue'
  import { useNetStore } from '@/stores/netStore'
  import { buildingPowerDemand, fluidCap, storageCap, type TickReport } from '@/logic/factory/engine'
  import { useGameStore } from '@/stores/gameStore'
  import { useRouter } from 'vue-router'
  import { useUiStore } from '@/stores/uiStore'
  import { liveMaterialRatesOfAccount } from '@/logic/factory/account'
  import { useFactoryStore } from '@/stores/factoryStore'
  import { MATERIALS } from '@/config/gameConfig'
  import { BUILDINGS } from '@/config/gameConfig'
  import { onlinePowerHistoryOf, statsHistoryOf } from '@/logic/factory/statsHistory'
  import type { BuildingId, MaterialId, PowerSourceKey, SlotStatus } from '@/types/factory'

  const ui = useUiStore()
  const router = useRouter()
  const store = useFactoryStore()
  const gameStore = useGameStore()
  const netStore = useNetStore()
  const powerMetrics = [
    { key: 'demand', label: '当前需求' },
    { key: 'used', label: '实际供电' },
    { key: 'available', label: '可供功率' },
    { key: 'installed', label: '装机容量' }
  ] as const
  const selectedPower = ref<typeof powerMetrics[number]['key'] | null>(null)
  const selectedPowerMetric = computed(() => powerMetrics.find(metric => metric.key === selectedPower.value))
  const selectedSources = ref<PowerSourceKey[]>(['thermal', 'solar', 'nuclear'])
  const selectedMaterial = ref<MaterialId | null>(null)
  const open = defineModel<boolean>('open', { default: false })

  type Category = 'items' | 'fluids' | 'power' | 'buildings' | 'combat'
  const categories: Array<{ id: Category; label: string; icon: Component }> = [
    { id: 'items', label: '物品', icon: TrendingUp },
    { id: 'fluids', label: '流体', icon: Flame },
    { id: 'power', label: '电力', icon: Zap },
    { id: 'buildings', label: '建筑', icon: Factory },
    { id: 'combat', label: '战斗', icon: Swords }
  ]

  const range = '1h'
  const hour = 3600
  const rangeLabel = '1小时'
  const category = ref<Category>('items')
  const search = ref('')
  const tick = ref(0)
  let timer: ReturnType<typeof setInterval> | null = null

  function handleCategoryKey(event: KeyboardEvent): void {
    if (!open.value || selectedMaterial.value !== null || selectedPower.value !== null) return
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
    if (event.target instanceof Element && event.target.closest(
      'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="combobox"]'
    )) return
    if (!/^[1-5]$/.test(event.key)) return
    const item = categories[Number(event.key) - 1]
    if (!item || item.id === category.value) return
    event.preventDefault()
    selectCategory(item.id)
  }

  function selectCategory(id: Category): void {
    category.value = id
    search.value = ''
  }

  watch(open, value => {
    if (value) {
      const id = ui.statsMaterialId
      if (id) {
        selectCategory(MATERIALS[id].fluid ? 'fluids' : 'items')
        void nextTick(() => requestAnimationFrame(() => {
          if (!open.value || ui.statsMaterialId !== id) return
          document.querySelector<HTMLElement>(`[data-factory-statistics] [data-recipe-material="${CSS.escape(id)}"]`)
            ?.scrollIntoView({ block: 'center', inline: 'nearest' })
        }))
      }
      tick.value += 1
      if (!timer) timer = setInterval(() => (tick.value += 1), 1000)
    } else if (timer) {
      selectedMaterial.value = null
      selectedPower.value = null
      clearInterval(timer)
      timer = null
    }
  })

  onUnmounted(() => {
    if (timer) clearInterval(timer)
  })

  const history = computed(() => {
    void store.revision
    return statsHistoryOf(store.account)
  })
  const liveRates = computed(() => {
    void store.revision
    return liveMaterialRatesOfAccount(store.account)
  })
  const activeRates = computed<Pick<TickReport, 'produced' | 'consumed'>>(() => gameStore.isPaused || !store.running ? { produced: {}, consumed: {} } : liveRates.value)
  const maxStock = (id: MaterialId) => MATERIALS[id].fluid ? fluidCap(store.factory) : storageCap(store.factory)
  async function locate(ids: Iterable<string>) {
    const targets = [...new Set(ids)]
    if (!targets.length) return
    selectedMaterial.value = null
    open.value = false
    if (ui.activeTool === 'recipes') ui.closeTool()
    await router.push({ path: '/base', query: { tab: 'factory' } })
    ui.factoryFocusIds = targets
  }
  const materialDetail = computed(() => {
    const id = selectedMaterial.value
    if (id === null) return
    const buildingsById = new Map(store.factory.buildings.map(inst => [inst.id, inst]))
    const zonesByCell = new Map((store.factory.zones ?? []).flatMap(zone => zone.cells.map(cell => [cell, zone] as const)))
    const groups = (['produced', 'consumed'] as const).map(side => {
      const regions = new Map<string, { key: string; name: string; total: number; lines: Map<string, { name: string; total: number; buildings: Set<string> }> }>()
      for (const device of gameStore.isPaused || !store.running ? [] : liveRates.value.devices) {
        const rate = device[side][id] ?? 0
        const inst = buildingsById.get(device.instanceId)
        if (!inst || rate <= 0) continue
        const zone = zonesByCell.get(`${inst.x},${inst.y}`)
        const key = zone?.id ?? ''
        const region = regions.get(key) ?? { key, name: zone?.name ?? '未分区', total: 0, lines: new Map() }
        const name = `${BUILDINGS[inst.type].name} · ${device.label}`
        const line = region.lines.get(name) ?? { name, total: 0, buildings: new Set<string>() }
        line.total += rate * hour
        line.buildings.add(inst.id)
        region.total += rate * hour
        region.lines.set(name, line)
        regions.set(key, region)
      }
      const ids = [...new Set(liveRates.value.plans.filter(plan => id in plan[side]).map(plan => plan.instanceId))]
      return { ids, label: side === 'produced' ? '生产' : '消耗', sign: side === 'produced' ? '+' : '-', regions: [...regions.values()] }
    })
    const stock = storeStock(id)
    const capacity = maxStock(id)
    return { name: MATERIALS[id].name, stock, capacity, full: stock >= capacity,
      produced: (activeRates.value.produced[id] ?? 0) * hour, consumed: (activeRates.value.consumed[id] ?? 0) * hour, groups }
  })
  const storeStock = (id: MaterialId): number => (MATERIALS[id].fluid ? store.factory.fluids[id] : store.factory.stock[id]) ?? 0

  const materialIds = computed(() => (Object.keys(MATERIALS) as MaterialId[]).filter(id => Boolean(MATERIALS[id].fluid) === (category.value === 'fluids')))

  interface MaterialRow {
    id: MaterialId
    name: string
    change?: number
    produced: number
    consumed: number
    stock: number
  }

  function makeRows(): MaterialRow[] {
    const query = search.value.trim().toLowerCase()
    const rows: MaterialRow[] = []
    for (const id of materialIds.value) {
      if (query && !MATERIALS[id].name.toLowerCase().includes(query) && !id.toLowerCase().includes(query)) continue
      const produced = (activeRates.value.produced[id] ?? 0) * hour
      const consumed = (activeRates.value.consumed[id] ?? 0) * hour
      const change = produced - consumed
      rows.push({ id, name: MATERIALS[id].name, change, produced, consumed, stock: storeStock(id) })
    }
    // 固定使用材料定义顺序；速率变化只更新数字，不移动卡片位置
    return rows
  }

  const productionRows = computed(() => makeRows())

  /* -------------------------------- 电力 -------------------------------- */
  const power = computed(() => store.factory.powerStats)
  const powerSatisfaction = computed(() => (power.value && power.value.demand > 0 ? Math.min(100, (power.value.supplied / power.value.demand) * 100) : 100))
  const powerSourceDefinitions = [
    { key: 'thermal', label: '火电', color: 'text-[var(--chart-orange)]', bar: 'bg-[var(--chart-orange)]' },
    { key: 'solar', label: '光电', color: 'text-[var(--warn)]', bar: 'bg-[var(--warn)]' },
    { key: 'nuclear', label: '核电', color: 'text-[var(--success)]', bar: 'bg-[var(--success)]' }
  ] as const
  const powerSources = computed(() => powerSourceDefinitions.map(source => {
    const stats = power.value?.[source.key]
    const storage = source.key === 'solar' ? power.value?.storageAvailable ?? 0 : 0
    return {
      ...source,
      installed: stats?.installed ?? 0,
      available: (stats?.available ?? 0) + storage,
      used: stats?.used ?? 0
    }
  }))
  const selectedPowerSources = computed(() => powerSources.value.filter(source => selectedSources.value.includes(source.key)))
  const powerTotals = computed(() => ({
    demand: power.value?.demand ?? 0,
    used: selectedPowerSources.value.reduce((total, source) => total + source.used, 0),
    available: selectedPowerSources.value.reduce((total, source) => total + source.available, 0),
    installed: selectedPowerSources.value.reduce((total, source) => total + source.installed, 0)
  }))

  function handlePowerSourceToggle(key: PowerSourceKey): void {
    if (!selectedSources.value.includes(key)) {
      selectedSources.value.push(key)
    } else if (selectedSources.value.length > 1) {
      selectedSources.value = selectedSources.value.filter(source => source !== key)
    }
  }

  const powerDetails = computed(() => {
    const metric = selectedPower.value
    if (!metric) return []
    if (metric !== 'demand') {
      return selectedPowerSources.value.map(source => ({ label: source.label, value: source[metric], count: 0 }))
    }
    const byType = new Map<BuildingId, { label: string; value: number; count: number }>()
    for (const inst of store.factory.buildings) {
      if (!inst.enabled) continue
      const demand = buildingPowerDemand(store.factory, inst)
      if (demand <= 0) continue
      const row = byType.get(inst.type) ?? { label: BUILDINGS[inst.type].name, value: 0, count: 0 }
      row.value += demand
      row.count += 1
      byType.set(inst.type, row)
    }
    return [...byType.values()].sort((a, b) => b.value - a.value)
  })
  const powerPaused = computed(() => netStore.enabled && !netStore.isOnline)
  const powerHistory = computed(() => {
    void store.revision
    return netStore.enabled ? onlinePowerHistoryOf(store.account) : history.value
  })
  const powerSeriesDemand = computed(() => {
    if (netStore.enabled) void netStore.lastPatchAt
    else void tick.value
    return powerHistory.value.powerSeries(range, 'demand')
  })
  const powerSeriesAvailable = computed(() => {
    if (netStore.enabled) void netStore.lastPatchAt
    else void tick.value
    return powerHistory.value.powerSeries(range, 'available')
  })
  const powerGraphMax = computed(() =>
    Math.max(1, ...powerSeriesDemand.value.map(point => point.value), ...powerSeriesAvailable.value.map(point => point.value)) * 1.15
  )

  /* -------------------------------- 建筑 -------------------------------- */
  const buildings = computed(() => store.factory.buildings)
  const enabledBuildings = computed(() => buildings.value.filter(inst => inst.enabled).length)

  function statusOf(statuses: SlotStatus[]): SlotStatus {
    if (!statuses.length) return 'idle'
    if (statuses.includes('undervolt')) return 'undervolt'
    if (statuses.includes('starved')) return 'starved'
    if (statuses.includes('blocked')) return 'blocked'
    if (statuses.includes('running')) return 'running'
    return 'idle'
  }

  const buildingStatus = computed(() => {
    const counts: Record<string, number> = {}
    const perType = new Map<BuildingId, { count: number; running: number; abnormal: number }>()
    for (const inst of buildings.value) {
      const status = statusOf(inst.slots.map(slot => slot.status))
      counts[status] = (counts[status] ?? 0) + 1
      const row = perType.get(inst.type) ?? { count: 0, running: 0, abnormal: 0 }
      row.count += 1
      if (inst.enabled && status === 'running') row.running += 1
      if (status === 'starved' || status === 'blocked' || status === 'undervolt' || !inst.enabled) row.abnormal += 1
      perType.set(inst.type, row)
    }
    return { counts, perType }
  })

  const buildingRows = computed(() => {
    const query = search.value.trim().toLowerCase()
    return [...buildingStatus.value.perType.entries()]
      .map(([id, row]) => ({ id, name: BUILDINGS[id].name, ...row }))
      .filter(row => !query || row.name.toLowerCase().includes(query))
      .sort((a, b) => b.count - a.count)
  })

  /* -------------------------------- 战斗 -------------------------------- */
  const lastWaveResult = computed(() => {
    void store.revision
    return store.account.wave.lastResult
  })
  const clearRows = computed(() => {
    void store.revision
    return Object.entries(store.account.wave.clearCounts)
      .map(([wave, count]) => ({ wave: Number(wave), count }))
      .sort((a, b) => b.wave - a.wave)
  })
  const totalClears = computed(() => clearRows.value.reduce((sum, row) => sum + row.count, 0))
  const maxClearedWave = computed(() => clearRows.value[0]?.wave ?? 0)

  /* -------------------------------- 格式化 -------------------------------- */
  function materialTitle(row: MaterialRow): string {
    const parts = [`${row.name} · 现有 ${formatNumber(row.stock)}`]
    const produced = formatChange(row.produced)
    const consumed = formatChange(-row.consumed)
    const change = formatChange(row.change)
    if (produced) parts.push(`预计产出 ${produced}`)
    if (consumed) parts.push(`预计消耗 ${consumed}`)
    if (change) parts.push(`净增减 ${change}`)
    return parts.join(' · ')
  }

  function formatChange(value = 0): string {
    if (Math.abs(value) < 0.05) return ''
    return `${value > 0 ? '+' : '-'}${formatNumber(Math.abs(value))}/h`
  }

  function rateClass(value: number): string {
    if (value > 0.05) return 'text-[var(--success)]'
    if (value < -0.05) return 'text-[var(--danger)]'
    return 'text-muted-foreground'
  }

  function formatNumber(value: number): string {
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`
    if (value >= 10_000) return `${(value / 10_000).toFixed(1)}万`
    if (value >= 1000) return `${(value / 1000).toFixed(1)}K`
    if (!Number.isInteger(value) && Math.abs(value) < 10) return value.toFixed(1)
    return Math.round(value).toString()
  }

  function formatPower(value: number): string {
    if (value >= 1000) {
      const mw = value / 1000
      return `${mw >= 100 ? mw.toFixed(0) : mw.toFixed(1)}MW`
    }
    return `${Math.round(value)}kW`
  }
</script>
