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
            <div class="flex min-w-0 items-center gap-1.5 text-[10px] text-muted-foreground">
              <GitBranch class="h-3.5 w-3.5 shrink-0 text-primary" />
              <span class="font-medium text-foreground">科技树</span>
              <span class="text-border">/</span>
              <span class="hidden truncate sm:inline">拖动平移 · 滚轮缩放</span>
              <span class="truncate sm:hidden">拖动平移 · 双指缩放</span>
              <span class="text-border">/</span>
              <span class="shrink-0 tabular-nums">{{ doneCount }} / {{ TECHS.length }} 已完成</span>
            </div>
            <div class="flex shrink-0 items-center gap-0.5 text-[10px] text-muted-foreground">
              <Button variant="ghost" size="icon-sm" class="h-6 w-6" title="缩小" @click="zoomStep(-1)">
                <Minus class="h-3.5 w-3.5" />
              </Button>
              <button
                type="button"
                class="min-w-10 rounded px-1 tabular-nums transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                title="复位到 100%"
                @click="resetZoom"
              >
                {{ zoomPercent }}%
              </button>
              <Button variant="ghost" size="icon-sm" class="h-6 w-6" title="放大" @click="zoomStep(1)">
                <Plus class="h-3.5 w-3.5" />
              </Button>
              <span class="mx-0.5 h-3 w-px bg-border" />
              <Button variant="ghost" size="icon-sm" class="h-6 w-6" title="适应视图" @click="fitBoard">
                <Maximize2 class="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          <div class="relative h-[clamp(340px,62vh,680px)] w-full" role="region" aria-label="科技树">
            <VueFlow
              :id="FLOW_ID"
              :nodes="FLOW_NODES"
              :edges="FLOW_EDGES"
              :default-viewport="initialViewport"
              :min-zoom="0.35"
              :max-zoom="1.6"
              :nodes-draggable="false"
              :nodes-connectable="false"
              :nodes-focusable="false"
              :edges-focusable="false"
              :elements-selectable="false"
              :edges-updatable="false"
              :delete-key-code="null"
              :zoom-on-double-click="false"
              :pan-on-scroll="false"
              :prevent-scrolling="true"
              class="tech-flow"
            >
              <Background variant="dots" :gap="20" :size="1.1" color="var(--border)" />

              <template #node-lane="nodeProps">
                <TechTreeLane
                  :label="nodeProps.data.lane.label"
                  :count="nodeProps.data.lane.count"
                  :packs="nodeProps.data.lane.packs"
                  :infinite="nodeProps.data.lane.infinite"
                />
              </template>

              <template #node-tech="nodeProps">
                <TechTreeNode
                  variant="tech"
                  :title="nodeProps.data.tech.name"
                  :subtitle="nodeStatusText(nodeProps.data.tech)"
                  :state="techState(nodeProps.data.tech)"
                  :percent="statusFor(nodeProps.data.tech.id).percent"
                  :badge="nodeProps.data.tech.index"
                  :researching="statusFor(nodeProps.data.tech.id).researching"
                  :selected="selectedKey === nodeProps.data.tech.id"
                  :dimmed="isDimmedKey(nodeProps.data.tech.id)"
                  :title-attr="`${nodeProps.data.tech.name} · 第 ${nodeProps.data.tech.layer} 层 · ${nodeStatusText(nodeProps.data.tech)}`"
                  @select="selectNode(nodeProps.data.tech.id)"
                  @hover="onNodeHover(nodeProps.data.tech.id, $event)"
                />
              </template>

              <template #node-infinite="nodeProps">
                <TechTreeNode
                  variant="infinite"
                  :title="nodeProps.data.meta.name"
                  :subtitle="infiniteStatusText(nodeProps.data.meta)"
                  :state="infiniteUnlocked ? 'infinite' : 'infinite-locked'"
                  :percent="100"
                  :selected="selectedKey === `infinite:${nodeProps.data.meta.id}`"
                  :dimmed="isDimmedKey(`infinite:${nodeProps.data.meta.id}`)"
                  :title-attr="`${nodeProps.data.meta.name} · 无限研究 · ${infiniteStatusText(nodeProps.data.meta)}`"
                  @select="selectNode(`infinite:${nodeProps.data.meta.id}`)"
                  @hover="onNodeHover(`infinite:${nodeProps.data.meta.id}`, $event)"
                />
              </template>

              <template #edge-tech="edgeProps">
                <TechTreeEdge :path="edgeProps.data.spec.path" :state="edgeVisual(edgeProps.data.spec)" />
              </template>
            </VueFlow>

            <div v-if="matchedNodeCount === 0" class="pointer-events-none absolute inset-0 z-20 grid place-items-center">
              <div class="rounded-lg border bg-background/90 px-3 py-2 text-xs text-muted-foreground shadow-sm backdrop-blur">
                没有匹配的科技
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
    CheckCircle2,
    FlaskConical,
    GitBranch,
    Infinity as InfinityIcon,
    Lock,
    Maximize2,
    Minus,
    Plus,
    Search,
    X
  } from 'lucide-vue-next'
  import { VueFlow, useVueFlow, type Edge, type Node } from '@vue-flow/core'
  import { Background } from '@vue-flow/background'
  import '@vue-flow/core/dist/style.css'
  import { Badge } from '@/components/ui/badge'
  import { Button } from '@/components/ui/button'
  import { Input } from '@/components/ui/input'
  import { Progress } from '@/components/ui/progress'
  import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
  import FactoryPageHeader from '@/components/factory/FactoryPageHeader.vue'
  import FactoryMetric from '@/components/factory/FactoryMetric.vue'
  import TechDetailPanel from '@/components/factory/TechDetailPanel.vue'
  import TechTreeEdge from '@/components/factory/tech-tree/TechTreeEdge.vue'
  import TechTreeLane from '@/components/factory/tech-tree/TechTreeLane.vue'
  import TechTreeNode from '@/components/factory/tech-tree/TechTreeNode.vue'
  import {
    TECH_BOARD_HEIGHT,
    TECH_EDGES,
    TECH_LANE_INSET,
    TECH_LANES,
    TECH_LAYER_COUNT,
    TECH_NODE_HEIGHT,
    TECH_NODE_PLACEMENTS,
    TECH_NODE_POSITIONS,
    TECH_NODE_WIDTH,
    INFINITE_NODE_PLACEMENTS,
    type InfiniteNodePlacement,
    type TechEdgeSpec,
    type TechEdgeVisual,
    type TechLanePlacement,
    type TechNodePlacement
  } from '@/components/factory/tech-tree/techTreeLayout'
  import { useFactoryStore } from '@/stores/factoryStore'
  import { INFINITE_RESEARCH, LAYER_PACKS, TECH_MAP, TECHS } from '@/config/factory/techs'
  import { MATERIALS } from '@/config/factory/materials'
  import { materialToastIcon } from '@/utils/toastIcons'
  import type { InfiniteResearchId, MaterialId, SlotStatus, TechDef, TechId } from '@/types/factory'

  const props = defineProps<{ embedded?: boolean }>()
  const store = useFactoryStore()
  const router = useRouter()
  const isDesktop = useMediaQuery('(min-width: 1280px)')
  const isCompactViewport = useMediaQuery('(max-width: 767px)')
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

  // ---------------------------------------------------------------- 科技树画布
  const FLOW_ID = 'factory-tech-tree'
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const viewportDuration = reduceMotion ? 0 : 200
  const initialViewport = { x: 10, y: 10, zoom: isCompactViewport.value ? 0.78 : 1 }

  interface TechNodeData {
    kind: 'tech'
    tech: TechDef
  }

  interface InfiniteNodeData {
    kind: 'infinite'
    meta: (typeof INFINITE_RESEARCH)[number]
  }

  interface LaneNodeData {
    kind: 'lane'
    lane: TechLanePlacement
  }

  type TechFlowNodeData = TechNodeData | InfiniteNodeData | LaneNodeData

  function laneNode(lane: TechLanePlacement): Node<TechFlowNodeData> {
    return {
      id: lane.key,
      type: 'lane',
      position: { x: lane.x - TECH_LANE_INSET, y: 4 },
      data: { kind: 'lane', lane },
      draggable: false,
      selectable: false,
      connectable: false,
      focusable: false,
      deletable: false,
      zIndex: -1,
      style: {
        width: `${TECH_NODE_WIDTH + TECH_LANE_INSET * 2}px`,
        height: `${TECH_BOARD_HEIGHT - 8}px`,
        pointerEvents: 'none'
      }
    }
  }

  function techNode(placement: TechNodePlacement): Node<TechFlowNodeData> {
    return {
      id: placement.key,
      type: 'tech',
      position: { x: placement.x, y: placement.y },
      data: { kind: 'tech', tech: placement.tech },
      draggable: false,
      selectable: false,
      connectable: false,
      focusable: false,
      deletable: false,
      style: {
        width: `${TECH_NODE_WIDTH}px`,
        height: `${TECH_NODE_HEIGHT}px`,
        pointerEvents: 'all'
      }
    }
  }

  function infiniteNode(placement: InfiniteNodePlacement): Node<TechFlowNodeData> {
    return {
      id: placement.key,
      type: 'infinite',
      position: { x: placement.x, y: placement.y },
      data: { kind: 'infinite', meta: placement.meta },
      draggable: false,
      selectable: false,
      connectable: false,
      focusable: false,
      deletable: false,
      style: {
        width: `${TECH_NODE_WIDTH}px`,
        height: `${TECH_NODE_HEIGHT}px`,
        pointerEvents: 'all'
      }
    }
  }

  const FLOW_NODES: Node<TechFlowNodeData>[] = [
    ...TECH_LANES.map(laneNode),
    ...TECH_NODE_PLACEMENTS.map(techNode),
    ...INFINITE_NODE_PLACEMENTS.map(infiniteNode)
  ]

  const FLOW_EDGES: Edge<{ spec: TechEdgeSpec }>[] = TECH_EDGES.map(spec => ({
    id: spec.id,
    source: spec.from,
    target: spec.to,
    type: 'tech',
    data: { spec },
    selectable: false,
    focusable: false,
    updatable: false
  }))

  const flow = useVueFlow(FLOW_ID)
  const { fitView, zoomIn, zoomOut, zoomTo, setCenter, viewport } = flow

  const zoomPercent = computed(() => Math.round(viewport.value.zoom * 100))

  function zoomStep(direction: -1 | 1) {
    const options = { duration: viewportDuration }
    void (direction > 0 ? zoomIn(options) : zoomOut(options))
  }

  function resetZoom() {
    void zoomTo(1, { duration: viewportDuration })
  }

  function fitBoard() {
    void fitView({ padding: 0.08, maxZoom: 1, duration: viewportDuration })
  }

  function techState(tech: TechDef): 'done' | 'researching' | 'available' | 'locked' {
    const status = statusFor(tech.id)
    if (status.done) return 'done'
    if (status.researching) return 'researching'
    if (status.available) return 'available'
    return 'locked'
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

  function edgeVisual(edge: TechEdgeSpec): TechEdgeVisual {
    if (isDimmedKey(edge.from) || isDimmedKey(edge.to)) return 'dim'
    const highlighted =
      selectedKey.value === edge.from ||
      selectedKey.value === edge.to ||
      hoveredKey.value === edge.from ||
      hoveredKey.value === edge.to
    if (highlighted) return 'active'
    if (edge.kind === 'infinite') return infiniteUnlocked.value ? 'infinite' : 'idle'
    const target = statusFor(edge.to as TechId)
    if (target.done) return 'done'
    if (target.researching) return 'researching'
    if (target.available) return 'available'
    return 'idle'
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
    infinitePacks: layerPacks(TECH_LAYER_COUNT)
  }))

  watch(isDesktop, value => {
    if (value) mobileDetailOpen.value = false
  })

  function selectNode(key: string) {
    selectedKey.value = key
    if (!isDesktop.value) mobileDetailOpen.value = true
  }

  function onNodeHover(key: string, active: boolean) {
    hoveredKey.value = active ? key : null
  }

  function focusTech(techId: TechId) {
    selectedKey.value = techId
    const position = TECH_NODE_POSITIONS.get(techId)
    if (position) {
      void setCenter(position.x + TECH_NODE_WIDTH / 2, position.y + TECH_NODE_HEIGHT / 2, {
        zoom: isDesktop.value ? 1 : 0.85,
        duration: viewportDuration
      })
    }
    if (!isDesktop.value) mobileDetailOpen.value = true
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
  .tech-flow {
    background-color: color-mix(in oklab, var(--card) 55%, transparent);
  }
</style>
