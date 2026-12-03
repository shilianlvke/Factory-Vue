<template>
  <div :class="props.embedded ? 'space-y-3' : 'container mx-auto space-y-3 p-4 sm:p-6'">
    <FactoryPageHeader
      title="科技研发"
      description="每座实验室提供 1 个研究槽位；优先完成前置科技，再用无限研究持续放大产能。"
      :icon="FlaskConical"
    >
      <template #badges>
        <Badge variant="outline" class="text-[10px]">实验槽 {{ boundSlots }} / {{ totalLabSlots }}</Badge>
        <Badge variant="secondary" class="text-[10px]">完成 {{ doneCount }} / {{ TECHS.length }}</Badge>
      </template>
      <template #stats>
        <FactoryMetric label="实验室槽位" :value="`${boundSlots} / ${totalLabSlots}`" :icon="FlaskConical" tone="primary" />
        <FactoryMetric label="已完成科技" :value="`${doneCount} / ${TECHS.length}`" :icon="CheckCircle2" tone="emerald" />
        <FactoryMetric label="研究中" :value="activeResearch.length" :icon="Activity" tone="amber" />
        <FactoryMetric label="无限研究" :value="infiniteUnlocked ? '已解锁' : '未解锁'" :icon="Lock" tone="sky" />
      </template>
    </FactoryPageHeader>

    <div v-if="totalLabSlots === 0" class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed bg-card/60 p-3">
      <div class="flex items-center gap-3">
        <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <FlaskConical class="h-5 w-5" />
        </span>
        <div>
          <div class="text-sm font-medium">还没有可用的实验室</div>
          <div class="text-xs text-muted-foreground">先在生产页建造实验室，研究才能开始。</div>
        </div>
      </div>
      <Button size="sm" @click="goFactory">去建造实验室</Button>
    </div>

    <!-- 进行中的研究 -->
    <div v-if="activeResearch.length" class="rounded-xl border bg-card/70 p-2.5">
      <div class="mb-2 flex flex-wrap items-center justify-between gap-1">
        <h3 class="flex items-center gap-1.5 text-sm font-semibold">
          <span class="h-2 w-2 animate-pulse rounded-full bg-primary" />
          正在研究
        </h3>
        <span class="text-[10px] text-muted-foreground">{{ activeResearch.length }} 项并行 · 点击定位节点</span>
      </div>
      <div class="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
        <div v-for="row in activeResearch" :key="row.techId" class="rounded-lg border border-primary/25 bg-primary/[0.04] p-2">
          <div class="flex items-center gap-1.5">
            <button type="button" class="flex min-w-0 flex-1 items-center gap-1.5 text-left" @click="focusTech(row.techId)">
              <span class="truncate text-xs font-medium">{{ row.name }}</span>
              <span
                v-if="row.state !== 'running'"
                class="shrink-0 rounded border px-1 text-[9px] text-amber-600 dark:text-amber-400"
              >
                {{ row.stateLabel }}
              </span>
              <span class="ml-auto shrink-0 text-[10px] tabular-nums text-muted-foreground">{{ Math.floor(row.percent) }}%</span>
            </button>
            <Button
              variant="ghost"
              size="icon-sm"
              class="h-6 w-6 text-muted-foreground hover:text-destructive"
              title="取消研究"
              @click="cancel(row.techId)"
            >
              <X class="h-3.5 w-3.5" />
            </Button>
          </div>
          <Progress :model-value="row.percent" class="mt-1 h-1" />
          <div class="mt-1 flex items-center justify-between text-[9px] text-muted-foreground">
            <span class="tabular-nums">{{ row.progress }} / {{ row.cost }}</span>
            <span>{{ row.slots }} 槽 · {{ row.stateLabel }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 筛选与搜索 -->
    <div class="rounded-xl border bg-card/70 p-2.5">
      <div class="flex flex-wrap items-center gap-2">
        <div class="relative w-full sm:w-56">
          <Search class="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input v-model="search" aria-label="搜索科技或解锁内容" placeholder="搜索科技或解锁内容…" class="h-8 pl-8 text-xs" />
        </div>
        <div class="flex flex-wrap items-center gap-1">
          <Button
            v-for="filter in statusFilters"
            :key="filter.value"
            size="sm"
            :variant="statusFilter === filter.value ? 'secondary' : 'ghost'"
            class="h-8 gap-1.5 text-xs"
            :aria-pressed="statusFilter === filter.value"
            @click="statusFilter = filter.value"
          >
            <span class="h-1.5 w-1.5 rounded-full" :class="FILTER_DOT[filter.value]" />
            {{ filter.label }}
          </Button>
        </div>
        <div class="ml-auto flex items-center gap-1.5 text-[10px] text-muted-foreground">
          <span class="tabular-nums">{{ matchedTechCount }} / {{ TECHS.length }} 项</span>
          <span class="hidden sm:inline">·</span>
          <span class="hidden sm:inline">点击节点查看详情</span>
          <Button v-if="hasNodeFilter" variant="ghost" size="sm" class="h-7 px-2 text-[10px]" @click="resetFilters">重置</Button>
        </div>
      </div>
      <div v-if="matchedNodeCount === 0" class="mt-2 rounded-md bg-muted/50 px-2 py-1 text-[10px] text-muted-foreground">
        没有匹配的科技，节点已淡化显示。
      </div>
    </div>

    <!-- 科技树 + 详情 -->
    <div class="grid gap-3 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div class="min-w-0">
        <div class="overflow-hidden rounded-xl border bg-card/60">
          <div class="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-2.5 py-1.5">
            <div class="flex items-center gap-1.5 text-[10px] text-muted-foreground">
              <GitBranch class="h-3.5 w-3.5 text-primary" />
              <span class="font-medium text-foreground">科技树</span>
              <span class="text-border">/</span>
              <span>从左向右推进</span>
            </div>
            <div class="flex items-center gap-1.5 text-[10px] text-muted-foreground">
              <Button variant="ghost" size="icon-sm" class="h-6 w-6" title="向左滚动" @click="scrollBoard(-1)">
                <ChevronLeft class="h-3.5 w-3.5" />
              </Button>
              <Button variant="ghost" size="icon-sm" class="h-6 w-6" title="向右滚动" @click="scrollBoard(1)">
                <ChevronRight class="h-3.5 w-3.5" />
              </Button>
              <span class="hidden sm:inline">横向滚动查看完整树</span>
              <span class="tabular-nums">{{ doneCount }} / {{ TECHS.length }} 已完成</span>
            </div>
          </div>

          <div
            ref="boardViewport"
            class="tech-board relative overflow-auto overscroll-x-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40"
            role="region"
            aria-label="科技树"
            tabindex="0"
          >
            <div class="relative" :style="{ width: `${boardWidth}px`, height: `${boardHeight}px` }">
              <!-- 层轨道 -->
              <div
                v-for="lane in lanes"
                :key="lane.key"
                class="absolute top-1 rounded-2xl bg-muted/15"
                :style="{ left: `${lane.x - 10}px`, width: `${NODE_W + 20}px`, height: `${boardHeight - 8}px` }"
              >
                <div class="flex h-[52px] flex-col justify-center gap-1 px-2.5">
                  <div class="flex items-center justify-between gap-1">
                    <span class="flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                      <InfinityIcon v-if="lane.infinite" class="h-3 w-3 text-sky-500" />
                      {{ lane.label }}
                    </span>
                    <span class="text-[9px] tabular-nums text-muted-foreground/70">{{ lane.count }} 项</span>
                  </div>
                  <div class="flex items-center gap-1">
                    <FactoryIcon v-for="pack in lane.packs" :key="pack" :id="pack" size="xs" :title="MATERIALS[pack].name" />
                  </div>
                </div>
              </div>

              <!-- 前置连线 -->
              <svg
                class="pointer-events-none absolute inset-0 z-10"
                :width="boardWidth"
                :height="boardHeight"
                :viewBox="`0 0 ${boardWidth} ${boardHeight}`"
                aria-hidden="true"
              >
                <path v-for="edge in edges" :key="edge.id" :d="edge.path" :class="edgeClass(edge)" vector-effect="non-scaling-stroke" />
              </svg>

              <!-- 科技节点 -->
              <button
                v-for="node in techNodeList"
                :key="node.tech.id"
                type="button"
                class="tech-node absolute z-20 flex items-center gap-2.5 rounded-xl border px-2.5 text-left backdrop-blur transition-all duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                :class="[
                  `tech-node--${techState(node.tech)}`,
                  techNodeClass(node.tech),
                  isDimmedKey(node.tech.id) ? 'opacity-30 saturate-0' : ''
                ]"
                :style="{ left: `${node.x}px`, top: `${node.y}px`, width: `${NODE_W}px`, height: `${NODE_H}px` }"
                :aria-pressed="selectedKey === node.tech.id"
                :title="`${node.tech.name} · 第 ${node.tech.layer} 层 · ${nodeStatusText(node.tech)}`"
                @click="selectNode(node.tech.id)"
                @mouseenter="hoveredKey = node.tech.id"
                @mouseleave="hoveredKey = null"
              >
                <span class="tech-hex shrink-0" :style="{ '--p': statusFor(node.tech.id).percent }">
                  <span class="tech-hex__inner">
                    <Check v-if="statusFor(node.tech.id).done" class="h-4 w-4" />
                    <Lock v-else-if="statusFor(node.tech.id).locked" class="h-3.5 w-3.5" />
                    <span v-else class="text-[10px] font-semibold tabular-nums">{{ node.tech.index }}</span>
                  </span>
                </span>
                <span class="min-w-0 flex-1">
                  <span class="flex items-center gap-1">
                    <span class="truncate text-xs font-medium">{{ node.tech.name }}</span>
                    <span
                      v-if="statusFor(node.tech.id).researching"
                      class="ml-auto h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-primary"
                    />
                  </span>
                  <span class="mt-0.5 block truncate text-[9.5px] text-muted-foreground">{{ nodeStatusText(node.tech) }}</span>
                </span>
              </button>

              <!-- 无限研究支线 -->
              <button
                v-for="node in infiniteNodeList"
                :key="node.key"
                type="button"
                class="tech-node absolute z-20 flex items-center gap-2.5 rounded-xl border px-2.5 text-left backdrop-blur transition-all duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                :class="[
                  `tech-node--${infiniteUnlocked ? 'infinite' : 'locked'}`,
                  infiniteNodeClass(node.meta),
                  isDimmedKey(node.key) ? 'opacity-30 saturate-0' : ''
                ]"
                :style="{ left: `${node.x}px`, top: `${node.y}px`, width: `${NODE_W}px`, height: `${NODE_H}px` }"
                :aria-pressed="selectedKey === node.key"
                :title="`${node.meta.name} · 无限研究 · ${infiniteStatusText(node.meta)}`"
                @click="selectNode(node.key)"
                @mouseenter="hoveredKey = node.key"
                @mouseleave="hoveredKey = null"
              >
                <span class="tech-hex shrink-0" :class="infiniteUnlocked ? 'text-sky-600 dark:text-sky-400' : ''" :style="{ '--p': 100 }">
                  <span class="tech-hex__inner">
                    <InfinityIcon class="h-4 w-4" />
                  </span>
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-xs font-medium">{{ node.meta.name }}</span>
                  <span class="mt-0.5 block truncate text-[9.5px] text-muted-foreground">{{ infiniteStatusText(node.meta) }}</span>
                </span>
              </button>

              <div v-if="matchedNodeCount === 0" class="pointer-events-none absolute inset-0 z-30 grid place-items-center">
                <div class="rounded-lg border bg-background/90 px-3 py-2 text-xs text-muted-foreground shadow-sm backdrop-blur">
                  没有匹配的科技
                </div>
              </div>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-x-3 gap-y-1 border-t bg-muted/10 px-2.5 py-1.5 text-[10px] text-muted-foreground">
            <span class="flex items-center gap-1"><span class="h-1.5 w-1.5 rounded-full bg-emerald-500" />已完成</span>
            <span class="flex items-center gap-1"><span class="h-1.5 w-1.5 rounded-full bg-primary" />研究中</span>
            <span class="flex items-center gap-1"><span class="h-1.5 w-1.5 rounded-full bg-primary/35 ring-1 ring-primary/50" />可研究</span>
            <span class="flex items-center gap-1"><span class="h-1.5 w-1.5 rounded-full bg-muted-foreground/35" />未解锁</span>
            <span class="flex items-center gap-1"><InfinityIcon class="h-3 w-3 text-sky-500" />无限支线</span>
            <span class="ml-auto hidden items-center gap-1 sm:flex"><GitBranch class="h-3 w-3" />连线 = 前置关系</span>
          </div>
        </div>
      </div>

      <!-- 桌面端详情 -->
      <aside class="hidden xl:block">
        <div class="sticky top-3 rounded-xl border bg-card/80 p-3 backdrop-blur-sm">
          <TechDetailPanel v-bind="detailProps" @start="start" @cancel="cancel" @buy="buy" />
        </div>
      </aside>
    </div>

    <!-- 移动端详情 -->
    <Sheet v-model:open="mobileDetailOpen">
      <SheetContent side="bottom" class="max-h-[82vh] overflow-y-auto rounded-t-2xl px-4 pb-6 pt-4">
        <SheetHeader class="sr-only">
          <SheetTitle>科技详情</SheetTitle>
          <SheetDescription>查看科技的研究需求、前置条件与解锁内容。</SheetDescription>
        </SheetHeader>
        <TechDetailPanel v-bind="detailProps" @start="start" @cancel="cancel" @buy="buy" />
      </SheetContent>
    </Sheet>
  </div>
</template>

<script setup lang="ts">
  import { computed, ref, watch } from 'vue'
  import { useRouter } from 'vue-router'
  import { useMediaQuery } from '@vueuse/core'
  import { toast } from 'vue-sonner'
  import {
    Activity,
    Check,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    FlaskConical,
    GitBranch,
    Infinity as InfinityIcon,
    Lock,
    Search,
    X
  } from 'lucide-vue-next'
  import { Badge } from '@/components/ui/badge'
  import { Button } from '@/components/ui/button'
  import { Input } from '@/components/ui/input'
  import { Progress } from '@/components/ui/progress'
  import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
  import FactoryIcon from '@/components/factory/FactoryIcon.vue'
  import FactoryPageHeader from '@/components/factory/FactoryPageHeader.vue'
  import FactoryMetric from '@/components/factory/FactoryMetric.vue'
  import TechDetailPanel from '@/components/factory/TechDetailPanel.vue'
  import { useFactoryStore } from '@/stores/factoryStore'
  import { INFINITE_RESEARCH, LAYER_PACKS, TECH_MAP, TECHS } from '@/config/factory/techs'
  import { MATERIALS } from '@/config/factory/materials'
  import { materialToastIcon } from '@/utils/toastIcons'
  import type { InfiniteResearchId, MaterialId, SlotStatus, TechDef, TechId } from '@/types/factory'

  const props = defineProps<{ embedded?: boolean }>()
  const store = useFactoryStore()
  const router = useRouter()
  const isDesktop = useMediaQuery('(min-width: 1280px)')
  const mobileDetailOpen = ref(false)

  const doneSet = computed(() => new Set(store.factory.techs))
  const doneCount = computed(() => store.factory.techs.length)
  const totalLabSlots = computed(() =>
    store.factory.buildings.filter(b => b.type === 'lab' && b.enabled).reduce((a, b) => a + b.slots.length, 0)
  )
  const boundSlots = computed(() =>
    store.factory.buildings.filter(b => b.type === 'lab').reduce((a, b) => a + b.slots.filter(s => s.techId).length, 0)
  )

  type ResearchState = SlotStatus | 'disabled'

  const RESEARCH_STATE_LABEL: Record<ResearchState, string> = {
    running: '研究中',
    starved: '等待科技包',
    blocked: '输出堵塞',
    undervolt: '电力不足',
    throttled: '限流',
    idle: '等待中',
    standby: '备用',
    disabled: '实验室已停用'
  }

  /** 实验室槽位里实际绑定的科技；研究进度可能还是 0，不能只用进度判断“研究中” */
  const researchSlots = computed(() => {
    const map = new Map<TechId, Array<{ status: SlotStatus; enabled: boolean }>>()
    for (const inst of store.factory.buildings) {
      if (inst.type !== 'lab') continue
      for (const slot of inst.slots) {
        if (!slot.techId) continue
        const list = map.get(slot.techId) ?? []
        list.push({ status: slot.status, enabled: inst.enabled })
        map.set(slot.techId, list)
      }
    }
    return map
  })

  function researchStateOf(techId: TechId): ResearchState {
    const slots = researchSlots.value.get(techId) ?? []
    const enabled = slots.filter(slot => slot.enabled)
    if (enabled.length === 0) return 'disabled'
    if (enabled.some(slot => slot.status === 'running')) return 'running'
    if (enabled.some(slot => slot.status === 'undervolt')) return 'undervolt'
    if (enabled.some(slot => slot.status === 'starved')) return 'starved'
    if (enabled.some(slot => slot.status === 'blocked')) return 'blocked'
    return 'idle'
  }

  function computeStatus(tech: TechDef) {
    const done = store.factory.techs.includes(tech.id)
    const progress = store.factory.researchProgress[tech.id] ?? 0
    // 槽位一旦绑定就算“研究中”，即使因为缺电/缺科技包导致进度仍为 0
    const researching = !done && (researchSlots.value.get(tech.id)?.length ?? 0) > 0
    const available = !done && !researching && tech.requires.every(r => store.factory.techs.includes(r))
    const state: ResearchState = researching ? researchStateOf(tech.id) : 'idle'
    return {
      done,
      researching,
      available,
      locked: !done && !researching && !available,
      progress,
      percent: Math.min(100, (progress / tech.cost) * 100),
      cost: tech.cost,
      state,
      stateLabel: researching ? RESEARCH_STATE_LABEL[state] : ''
    }
  }

  const techStatusMap = computed(() => {
    const map = new Map<TechId, ReturnType<typeof computeStatus>>()
    for (const tech of TECHS) map.set(tech.id, computeStatus(tech))
    return map
  })

  function statusFor(techId: TechId) {
    return techStatusMap.value.get(techId) ?? computeStatus(TECH_MAP[techId])
  }

  // ---------------------------------------------------------------- 科技树布局
  const LAYER_COUNT = 6
  const NODE_W = 184
  const NODE_H = 58
  const ROW_GAP = 18
  const COL_GAP = 76
  const PAD = 10
  const HEADER_H = 52
  const ROW_PITCH = NODE_H + ROW_GAP
  const COL_PITCH = NODE_W + COL_GAP

  interface TechNodeLayout {
    tech: TechDef
    x: number
    y: number
  }

  interface InfiniteNodeLayout {
    meta: (typeof INFINITE_RESEARCH)[number]
    key: string
    x: number
    y: number
  }

  const techNodeList: TechNodeLayout[] = (() => {
    const rows = new Map<number, number>()
    return TECHS.map(tech => {
      const row = rows.get(tech.layer) ?? 0
      rows.set(tech.layer, row + 1)
      return {
        tech,
        x: PAD + (tech.layer - 1) * COL_PITCH,
        y: PAD + HEADER_H + row * ROW_PITCH
      }
    })
  })()

  const techNodeMap = new Map<TechId, TechNodeLayout>(techNodeList.map(node => [node.tech.id, node]))

  const infiniteNodeList: InfiniteNodeLayout[] = INFINITE_RESEARCH.map((meta, index) => ({
    meta,
    key: `infinite:${meta.id}`,
    x: PAD + LAYER_COUNT * COL_PITCH,
    y: PAD + HEADER_H + index * ROW_PITCH
  }))

  const MAX_ROWS = Math.max(
    ...Array.from({ length: LAYER_COUNT }, (_, index) => TECHS.filter(tech => tech.layer === index + 1).length)
  )
  const boardWidth = PAD * 2 + LAYER_COUNT * COL_PITCH + NODE_W
  const boardHeight = PAD * 2 + HEADER_H + (MAX_ROWS - 1) * ROW_PITCH + NODE_H

  interface LaneLayout {
    key: string
    label: string
    x: number
    packs: MaterialId[]
    count: number
    infinite?: boolean
  }

  const lanes: LaneLayout[] = [
    ...Array.from({ length: LAYER_COUNT }, (_, index) => {
      const layer = index + 1
      return {
        key: `layer-${layer}`,
        label: `第 ${layer} 层`,
        x: PAD + index * COL_PITCH,
        packs: layerPacks(layer),
        count: TECHS.filter(tech => tech.layer === layer).length
      }
    }),
    {
      key: 'infinite',
      label: '无限研究',
      x: PAD + LAYER_COUNT * COL_PITCH,
      packs: layerPacks(LAYER_COUNT),
      count: INFINITE_RESEARCH.length,
      infinite: true
    }
  ]

  interface Point {
    x: number
    y: number
  }

  interface TreeEdge {
    id: string
    from: string
    to: string
    path: string
    kind: 'tech' | 'infinite'
  }

  interface RawEdge extends Omit<TreeEdge, 'path'> {
    source: Point
    target: Point
  }

  function roundedPolyline(points: Point[], radius = 8): string {
    if (points.length < 2) return ''
    const first = points[0]!
    let d = `M ${first.x} ${first.y}`
    for (let i = 1; i < points.length - 1; i += 1) {
      const prev = points[i - 1]!
      const curr = points[i]!
      const next = points[i + 1]!
      const inX = curr.x - prev.x
      const inY = curr.y - prev.y
      const outX = next.x - curr.x
      const outY = next.y - curr.y
      const inLen = Math.hypot(inX, inY)
      const outLen = Math.hypot(outX, outY)
      if (inLen === 0 || outLen === 0) {
        d += ` L ${curr.x} ${curr.y}`
        continue
      }
      const r = Math.min(radius, inLen / 2, outLen / 2)
      const beforeX = curr.x - (inX / inLen) * r
      const beforeY = curr.y - (inY / inLen) * r
      const afterX = curr.x + (outX / outLen) * r
      const afterY = curr.y + (outY / outLen) * r
      d += ` L ${beforeX} ${beforeY} Q ${curr.x} ${curr.y} ${afterX} ${afterY}`
    }
    const last = points[points.length - 1]!
    d += ` L ${last.x} ${last.y}`
    return d
  }

  function edgePath(a: Point, b: Point, index: number): string {
    const colA = Math.round((a.x - PAD) / COL_PITCH)
    const colB = Math.round((b.x - PAD) / COL_PITCH)
    const rowA = Math.round((a.y - PAD - HEADER_H) / ROW_PITCH)
    const rowB = Math.round((b.y - PAD - HEADER_H) / ROW_PITCH)

    // 同列前置：相邻行用柔和弧线，跨多行走右侧空档，避免压住中间节点
    if (colA === colB) {
      const centerX = a.x + NODE_W / 2
      if (Math.abs(rowB - rowA) <= 1) {
        const startY = a.y + NODE_H
        const endY = b.y
        const bow = NODE_W / 2 + 22
        return `M ${centerX} ${startY} C ${centerX + bow} ${startY + 10}, ${centerX + bow} ${endY - 10}, ${centerX} ${endY}`
      }
      const trackX = a.x + NODE_W + COL_GAP / 2 + ((index % 4) - 1.5) * 8
      const exitY = a.y + NODE_H + ROW_GAP / 2
      const entryY = b.y - ROW_GAP / 2
      return roundedPolyline(
        [
          { x: centerX, y: a.y + NODE_H },
          { x: centerX, y: exitY },
          { x: trackX, y: exitY },
          { x: trackX, y: entryY },
          { x: centerX, y: entryY },
          { x: centerX, y: b.y }
        ],
        6
      )
    }

    const xStart = a.x + NODE_W
    const yStart = a.y + NODE_H / 2
    const xEnd = b.x
    const yEnd = b.y + NODE_H / 2

    // 相邻列：贝塞尔控制在列间空档内
    if (colB - colA === 1) {
      const bend = Math.min(160, Math.max(44, (xEnd - xStart) * 0.42))
      return `M ${xStart} ${yStart} C ${xStart + bend} ${yStart}, ${xEnd - bend} ${yEnd}, ${xEnd} ${yEnd}`
    }

    // 跨列：沿目标行的行间走廊横穿中间列，避免连线被中间节点遮住
    const aboveY = b.y - ROW_GAP / 2
    const belowY = b.y + NODE_H + ROW_GAP / 2
    let corridorBase = aboveY
    if (rowB <= 0) corridorBase = belowY
    else if (rowB >= MAX_ROWS - 1) corridorBase = aboveY
    else corridorBase = Math.abs(aboveY - yStart) <= Math.abs(belowY - yStart) ? aboveY : belowY

    const corridorY = corridorBase + ((index % 5) - 2) * 2
    const trackOffset = ((index % 4) - 1.5) * 8
    const xTurn = xStart + COL_GAP / 2 + trackOffset
    const xEntry = xEnd - COL_GAP / 2 + trackOffset

    return roundedPolyline(
      [
        { x: xStart, y: yStart },
        { x: xTurn, y: yStart },
        { x: xTurn, y: corridorY },
        { x: xEntry, y: corridorY },
        { x: xEntry, y: yEnd },
        { x: xEnd, y: yEnd }
      ],
      8
    )
  }

  const rawEdges: RawEdge[] = []

  for (const node of techNodeList) {
    for (const required of node.tech.requires) {
      const source = techNodeMap.get(required)
      if (!source) continue
      rawEdges.push({
        id: `${required}->${node.tech.id}`,
        from: required,
        to: node.tech.id,
        kind: 'tech',
        source,
        target: node
      })
    }
  }

  const infiniteSource = techNodeMap.get('infiniteResearch')
  if (infiniteSource) {
    for (const node of infiniteNodeList) {
      rawEdges.push({
        id: `infiniteResearch->${node.key}`,
        from: 'infiniteResearch',
        to: node.key,
        kind: 'infinite',
        source: infiniteSource,
        target: node
      })
    }
  }

  const edges: TreeEdge[] = rawEdges.map((edge, index) => ({
    id: edge.id,
    from: edge.from,
    to: edge.to,
    kind: edge.kind,
    path: edgePath(edge.source, edge.target, index)
  }))

  const TECH_NODE_SELECTED_CLASS = 'border-primary/70 bg-primary/[0.08] ring-1 ring-primary/50 shadow-lg shadow-primary/10'
  const TECH_NODE_STATE_CLASS: Record<'done' | 'researching' | 'available' | 'locked', string> = {
    done: 'border-emerald-500/30 bg-emerald-500/[0.04] hover:border-emerald-500/55',
    researching: 'border-primary/60 bg-primary/[0.07]',
    available: 'border-primary/35 bg-card hover:border-primary/65 hover:bg-primary/[0.03]',
    locked: 'border-border bg-card/75 hover:border-muted-foreground/40'
  }

  function techState(tech: TechDef): 'done' | 'researching' | 'available' | 'locked' {
    const status = statusFor(tech.id)
    if (status.done) return 'done'
    if (status.researching) return 'researching'
    if (status.available) return 'available'
    return 'locked'
  }

  function techNodeClass(tech: TechDef): string {
    if (selectedKey.value === tech.id) return TECH_NODE_SELECTED_CLASS
    return TECH_NODE_STATE_CLASS[techState(tech)]
  }

  function infiniteNodeClass(meta: (typeof INFINITE_RESEARCH)[number]): string {
    if (selectedKey.value === `infinite:${meta.id}`) return TECH_NODE_SELECTED_CLASS
    if (!infiniteUnlocked.value) return 'border-dashed border-border bg-card/60 hover:border-muted-foreground/40'
    return 'border-sky-500/30 bg-sky-500/[0.04] hover:border-sky-500/60 hover:bg-sky-500/[0.07]'
  }

  function nodeStatusText(tech: TechDef): string {
    const status = statusFor(tech.id)
    if (status.done) return '已完成'
    if (status.researching) return `${status.stateLabel} · ${Math.floor(status.progress)}/${tech.cost}`
    if (status.available) return `可研究 · ${tech.cost} 单位`
    const missing = tech.requires.filter(required => !doneSet.value.has(required))
    return missing.length ? `需前置 ${missing.length} 项` : `未解锁 · ${tech.cost} 单位`
  }

  function infiniteStatusText(meta: (typeof INFINITE_RESEARCH)[number]): string {
    if (!infiniteUnlocked.value) return '完成无限研究后解锁'
    return `Lv.${levelOf(meta.id)} · ${costOf(meta)} 单位/包`
  }

  function edgeClass(edge: TreeEdge): string[] {
    if (isDimmedKey(edge.from) || isDimmedKey(edge.to)) return ['tech-edge', 'tech-edge--dim']
    const highlighted =
      selectedKey.value === edge.from ||
      selectedKey.value === edge.to ||
      hoveredKey.value === edge.from ||
      hoveredKey.value === edge.to
    if (highlighted) return ['tech-edge', 'tech-edge--active']
    if (edge.kind === 'infinite') return ['tech-edge', infiniteUnlocked.value ? 'tech-edge--infinite' : 'tech-edge--idle']
    const target = statusFor(edge.to as TechId)
    if (target.done) return ['tech-edge', 'tech-edge--done']
    if (target.researching) return ['tech-edge', 'tech-edge--researching']
    if (target.available) return ['tech-edge', 'tech-edge--available']
    return ['tech-edge']
  }

  // ---------------------------------------------------------------- 搜索与筛选
  const infiniteUnlocked = computed(() => store.factory.techs.includes('infiniteResearch'))
  const search = ref('')
  const statusFilters = [
    { value: 'all', label: '全部' },
    { value: 'available', label: '可研究' },
    { value: 'researching', label: '研究中' },
    { value: 'done', label: '已完成' },
    { value: 'locked', label: '未解锁' }
  ] as const
  const statusFilter = ref<(typeof statusFilters)[number]['value']>('all')
  const query = computed(() => search.value.trim().toLowerCase())
  const FILTER_DOT: Record<(typeof statusFilters)[number]['value'], string> = {
    all: 'bg-muted-foreground/40',
    available: 'bg-primary/40 ring-1 ring-primary/60',
    researching: 'bg-primary',
    done: 'bg-emerald-500',
    locked: 'bg-muted-foreground/25'
  }

  function matchesTech(tech: TechDef): boolean {
    if (statusFilter.value !== 'all' && !statusFor(tech.id)[statusFilter.value]) return false
    if (!query.value) return true
    return tech.name.toLowerCase().includes(query.value) || tech.unlocks.join(' ').toLowerCase().includes(query.value)
  }

  function matchesInfinite(meta: (typeof INFINITE_RESEARCH)[number]): boolean {
    if (query.value) return `${meta.name} ${meta.effect}`.toLowerCase().includes(query.value)
    // 无限研究没有“已完成/未解锁”这类科技状态，仅在有搜索词时参与筛选
    return statusFilter.value === 'all'
  }

  const hasNodeFilter = computed(() => query.value.length > 0 || statusFilter.value !== 'all')
  const matchedTechIds = computed(() => new Set(TECHS.filter(matchesTech).map(tech => tech.id)))
  const matchedInfiniteKeys = computed(
    () => new Set(INFINITE_RESEARCH.filter(matchesInfinite).map(meta => `infinite:${meta.id}`))
  )
  const matchedTechCount = computed(() => matchedTechIds.value.size)
  const matchedNodeCount = computed(() => matchedTechCount.value + matchedInfiniteKeys.value.size)

  function isDimmedKey(key: string): boolean {
    if (!hasNodeFilter.value) return false
    if (key.startsWith('infinite:')) return !matchedInfiniteKeys.value.has(key)
    return !matchedTechIds.value.has(key as TechId)
  }

  function resetFilters() {
    search.value = ''
    statusFilter.value = 'all'
  }

  // ---------------------------------------------------------------- 选中与交互
  interface ActiveResearchRow {
    techId: TechId
    name: string
    cost: number
    progress: number
    percent: number
    slots: number
    state: ResearchState
    stateLabel: string
  }

  const activeResearch = computed<ActiveResearchRow[]>(() => {
    const rows: ActiveResearchRow[] = []
    for (const tech of TECHS) {
      const status = statusFor(tech.id)
      if (!status.researching) continue
      rows.push({
        techId: tech.id,
        name: tech.name,
        cost: tech.cost,
        progress: Math.floor(status.progress),
        percent: status.percent,
        slots: slotCountOf(tech.id),
        state: status.state,
        stateLabel: status.stateLabel
      })
    }
    return rows
  })

  const selectedKey = ref<string | null>(null)
  const hoveredKey = ref<string | null>(null)
  const boardViewport = ref<HTMLElement | null>(null)

  const selectedTech = computed(() => (selectedKey.value ? TECHS.find(tech => tech.id === selectedKey.value) ?? null : null))
  const selectedInfinite = computed(() => {
    if (!selectedKey.value?.startsWith('infinite:')) return null
    const id = selectedKey.value.slice('infinite:'.length)
    return INFINITE_RESEARCH.find(meta => meta.id === id) ?? null
  })
  const selectedTechStatus = computed(() => (selectedTech.value ? statusFor(selectedTech.value.id) : null))
  const selectedPacks = computed(() => (selectedTech.value ? packStatus(selectedTech.value.id) : []))
  const selectedPrerequisites = computed(() =>
    selectedTech.value
      ? selectedTech.value.requires.map(required => ({
          id: required,
          name: TECH_MAP[required].name,
          done: doneSet.value.has(required)
        }))
      : []
  )
  const selectedSlotCount = computed(() => (selectedTech.value ? slotCountOf(selectedTech.value.id) : 0))
  const selectedInfiniteLevel = computed(() => (selectedInfinite.value ? levelOf(selectedInfinite.value.id) : 0))
  const selectedInfiniteCost = computed(() => (selectedInfinite.value ? costOf(selectedInfinite.value) : 0))
  const selectedInfiniteAffordable = computed(() => (selectedInfinite.value ? affordInfinite(selectedInfinite.value) : false))

  const detailProps = computed(() => ({
    tech: selectedTech.value,
    status: selectedTechStatus.value,
    packs: selectedPacks.value,
    prerequisites: selectedPrerequisites.value,
    labBound: boundSlots.value,
    labTotal: totalLabSlots.value,
    slotCount: selectedSlotCount.value,
    infinite: selectedInfinite.value,
    infiniteLevel: selectedInfiniteLevel.value,
    infiniteCost: selectedInfiniteCost.value,
    infiniteUnlocked: infiniteUnlocked.value,
    infiniteAffordable: selectedInfiniteAffordable.value,
    infinitePacks: layerPacks(LAYER_COUNT)
  }))

  watch(isDesktop, value => {
    if (value) mobileDetailOpen.value = false
  })

  function selectNode(key: string) {
    selectedKey.value = key
    if (!isDesktop.value) mobileDetailOpen.value = true
  }

  function focusTech(techId: TechId) {
    selectedKey.value = techId
    const node = techNodeMap.get(techId)
    if (node && boardViewport.value) {
      boardViewport.value.scrollTo({ left: Math.max(0, node.x - 32), behavior: 'smooth' })
    }
    if (!isDesktop.value) mobileDetailOpen.value = true
  }

  function scrollBoard(direction: -1 | 1) {
    const viewport = boardViewport.value
    if (!viewport) return
    viewport.scrollBy({ left: direction * Math.max(240, viewport.clientWidth * 0.7), behavior: 'smooth' })
  }

  function layerPacks(layer: number): MaterialId[] {
    return (LAYER_PACKS[layer] as MaterialId[]) ?? []
  }

  function slotCountOf(techId: TechId): number {
    return store.factory.buildings.filter(b => b.type === 'lab').reduce((a, b) => a + b.slots.filter(s => s.techId === techId).length, 0)
  }

  function packStatus(techId: TechId) {
    const tech = TECH_MAP[techId]
    const progress = store.factory.researchProgress[techId] ?? 0
    return layerPacks(tech.layer).map(id => ({
      id,
      name: MATERIALS[id]?.name ?? id,
      consumed: Math.floor(progress),
      required: tech.cost,
      percent: tech.cost > 0 ? Math.min(100, (progress / tech.cost) * 100) : 0
    }))
  }

  function start(techId: TechId) {
    const tech = TECH_MAP[techId]
    if (!tech) return
    if (totalLabSlots.value === 0) {
      toast.error('无法开始研究', { description: '需要先在基地生产页建造实验室。' })
      return
    }
    if (boundSlots.value >= totalLabSlots.value) {
      toast.error('无法开始研究', { description: `实验室 ${boundSlots.value}/${totalLabSlots.value} 槽已满，请取消一项研究或增建实验室。` })
      return
    }
    const missingTech = tech.requires.filter(required => !store.factory.techs.includes(required))
    if (missingTech.length) {
      toast.error('前置科技未完成', {
        description: `需要先完成：${missingTech.map(id => TECH_MAP[id]?.name ?? id).join('、')}`
      })
      return
    }

    const packs = layerPacks(tech.layer)
    const missingPacks = packs.filter(pack => (store.factory.stock[pack] ?? 0) < 1)
    if (missingPacks.length) {
      toast.error('缺少研究科技包', {
        description: `需要：${missingPacks.map(id => MATERIALS[id]?.name ?? id).join('、')} 各至少 1 个`,
        icon: materialToastIcon(missingPacks[0]!)
      })
      return
    }

    if (!store.startResearch(techId)) {
      toast.error('无法开始研究', { description: '实验室当前不可用，请检查实验室是否已启用。' })
      return
    }
    toast.success(`已开始研究：${tech.name}`, {
      description: `正在消耗 ${packs.map(id => MATERIALS[id]?.name ?? id).join('、')}`,
      icon: materialToastIcon(packs[0]!)
    })
  }

  function cancel(techId: TechId) {
    let cancelled = false
    for (const inst of store.factory.buildings) {
      if (inst.type !== 'lab') continue
      inst.slots.forEach((slot, index) => {
        if (slot.techId === techId && store.cancelResearch(inst.id, index)) cancelled = true
      })
    }
    if (cancelled) toast.success(`已取消研究：${TECH_MAP[techId].name}`)
    else toast.info('该研究已经没有可取消的实验室槽位')
  }

  function goFactory() {
    void router.push({ path: '/base', query: { tab: 'factory' } })
  }

  function levelOf(id: InfiniteResearchId): number {
    return store.factory.infiniteResearch[id]
  }

  function costOf(meta: (typeof INFINITE_RESEARCH)[number]): number {
    return Math.round(meta.baseCost * Math.pow(meta.growth, levelOf(meta.id)))
  }

  const ALL_PACKS: MaterialId[] = ['automationPack', 'logisticPack', 'chemicalPack', 'militaryPack', 'productionPack', 'utilityPack']
  function affordInfinite(meta: (typeof INFINITE_RESEARCH)[number]): boolean {
    const cost = costOf(meta)
    return ALL_PACKS.every(p => (store.factory.stock[p] ?? 0) >= cost)
  }

  function buy(id: InfiniteResearchId) {
    const meta = INFINITE_RESEARCH.find(entry => entry.id === id)
    if (!meta) return
    const cost = costOf(meta)
    const missing = ALL_PACKS.filter(pack => (store.factory.stock[pack] ?? 0) < cost)
    if (missing.length) {
      toast.error('科技包不足', {
        description: `还缺：${missing.map(pack => `${MATERIALS[pack]?.name ?? pack} ×${cost}`).join('、')}`,
        icon: materialToastIcon(missing[0]!)
      })
      return
    }
    if (store.buyInfinite(id)) {
      toast.success(`无限研究已升级：${meta.name}`, { icon: materialToastIcon('productionPack') })
    }
  }
</script>

<style scoped>
  .tech-board {
    background-image: radial-gradient(color-mix(in oklab, var(--border) 72%, transparent) 1px, transparent 1px);
    background-size: 20px 20px;
    background-position: 0 0;
    --tech-done: oklch(0.68 0.15 160);
    --tech-sky: oklch(0.66 0.14 235);
  }

  .tech-edge {
    fill: none;
    stroke: var(--border);
    stroke-width: 1.25;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition:
      stroke 0.2s ease,
      opacity 0.2s ease;
  }

  .tech-edge--dim {
    opacity: 0.16;
  }

  .tech-edge--active {
    stroke: var(--primary);
    stroke-width: 2;
  }

  .tech-edge--done {
    stroke: color-mix(in oklab, var(--tech-done) 55%, transparent);
  }

  .tech-edge--researching {
    stroke: var(--primary);
    stroke-width: 1.75;
    stroke-dasharray: 5 5;
    animation: tech-edge-flow 1s linear infinite;
  }

  .tech-edge--available {
    stroke: color-mix(in oklab, var(--primary) 38%, transparent);
  }

  .tech-edge--infinite {
    stroke: color-mix(in oklab, var(--tech-sky) 55%, transparent);
    stroke-dasharray: 4 4;
  }

  .tech-edge--idle {
    stroke: var(--border);
  }

  .tech-hex {
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    padding: 2px;
    clip-path: polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%);
    background: conic-gradient(
      from -90deg,
      currentColor calc(var(--p, 0) * 1%),
      color-mix(in oklab, currentColor 16%, transparent) 0
    );
  }

  .tech-hex__inner {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    clip-path: inherit;
    background: var(--card);
  }

  .tech-node--done .tech-hex {
    color: var(--tech-done);
    background: var(--tech-done);
  }

  .tech-node--done .tech-hex__inner {
    color: var(--tech-done);
    background: color-mix(in oklab, var(--tech-done) 18%, var(--card));
  }

  .tech-node--researching .tech-hex {
    color: var(--primary);
  }

  .tech-node--researching .tech-hex__inner {
    background: color-mix(in oklab, var(--primary) 14%, var(--card));
  }

  .tech-node--available .tech-hex {
    color: var(--primary);
  }

  .tech-node--available .tech-hex__inner {
    background: color-mix(in oklab, var(--primary) 10%, var(--card));
  }

  .tech-node--locked .tech-hex {
    color: var(--muted-foreground);
  }

  .tech-node--locked .tech-hex__inner {
    background: color-mix(in oklab, var(--muted-foreground) 6%, var(--card));
  }

  .tech-node--infinite .tech-hex__inner {
    background: color-mix(in oklab, currentColor 12%, var(--card));
  }

  @keyframes tech-edge-flow {
    to {
      stroke-dashoffset: -10;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .tech-edge--researching {
      animation: none;
    }

    .tech-node .animate-pulse {
      animation: none !important;
    }
  }
</style>
