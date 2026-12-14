<template>
  <div ref="rootRef" class="tech-page relative h-full w-full overflow-hidden bg-[var(--tech-page-bg)]">
    <!-- 画布：整页就是科技树，不再有卡片、泳道或侧栏 -->
    <div class="absolute inset-0">
      <div class="tech-canvas-gradient pointer-events-none absolute inset-0" />
      <VueFlow
        :id="FLOW_ID"
        :nodes="FLOW_NODES"
        :edges="FLOW_EDGES"
        :min-zoom="fitZoom"
        :max-zoom="MAX_ZOOM"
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
        @init="onFlowReady"
        @pane-click="clearSelection"
      >
        <Background variant="dots" :gap="22" :size="1" color="var(--tech-grid-dot)" />

        <template #node-tech="nodeProps">
          <TechTreeNode
            variant="tech"
            :title="nodeProps.data.tech.name"
            :subtitle="`${branchLabelOf(nodeProps.data.branch)} · ${nodeStatusText(nodeProps.data.tech)}`"
            :state="techState(nodeProps.data.tech)"
            :percent="displayResearchPercent(nodeProps.data.tech.id)"
            :badge="nodeProps.data.tech.index"
            :researching="statusFor(nodeProps.data.tech.id).researching"
            :selected="selectedKey === nodeProps.data.tech.id"
            :dimmed="isDimmedKey(nodeProps.data.tech.id)"
            :branch-color="branchColorOf(nodeProps.data.branch)"
            :extra-prereqs="Math.max(0, nodeProps.data.tech.requires.length - 1)"
            :title-attr="`${nodeProps.data.tech.name} · ${branchLabelOf(nodeProps.data.branch)}分支 · ${nodeStatusText(nodeProps.data.tech)}`"
            @select="selectNode(nodeProps.data.tech.id)"
            @hover="onNodeHover(nodeProps.data.tech.id, $event)"
          />
        </template>

        <template #node-infinite="nodeProps">
          <TechTreeNode
            variant="infinite"
            :title="nodeProps.data.meta.name"
            :subtitle="`航天 · ${infiniteStatusText(nodeProps.data.meta)}`"
            :state="infiniteUnlocked ? 'infinite' : 'infinite-locked'"
            :percent="100"
            :selected="selectedKey === `infinite:${nodeProps.data.meta.id}`"
            :dimmed="isDimmedKey(`infinite:${nodeProps.data.meta.id}`)"
            :branch-color="branchColorOf('space')"
            :title-attr="`${nodeProps.data.meta.name} · 航天分支 · ${infiniteStatusText(nodeProps.data.meta)}`"
            @select="selectNode(`infinite:${nodeProps.data.meta.id}`)"
            @hover="onNodeHover(`infinite:${nodeProps.data.meta.id}`, $event)"
          />
        </template>

        <template #edge-tech="edgeProps">
          <TechTreeEdge
            :path="edgeProps.data.spec.path"
            :state="edgeVisual(edgeProps.data.spec)"
            :color="edgeColor(edgeProps.data.spec)"
            :primary="edgeProps.data.spec.primary"
          />
        </template>
      </VueFlow>
    </div>

    <!-- 浮动 HUD：全部直接浮在画布上，没有独立面板或底板 -->
    <div class="pointer-events-none absolute inset-0 z-20">
      <div class="pointer-events-auto absolute left-3 top-3 sm:left-4 sm:top-4">
        <div class="flex items-center gap-2">
          <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--tech-hud-border)] bg-[var(--tech-hud-bg)] text-primary">
            <FlaskConical class="h-4 w-4" />
          </span>
          <div class="min-w-0">
            <h1 class="text-[var(--fs-13)] font-semibold leading-tight tracking-wide text-[var(--tech-text-strong)]">科技研发</h1>
            <p class="mt-0.5 text-3xs leading-none text-[var(--tech-text-muted)]">
              完成 <span class="font-medium text-[var(--tech-text)]">{{ doneCount }}</span> / {{ TECHS.length }}
              <span class="mx-1 text-[var(--tech-text-faint)] opacity-40">·</span>
              实验槽 {{ boundSlots }} / {{ totalLabSlots }}
            </p>
          </div>
        </div>

        <button
          v-if="totalLabSlots === 0"
          type="button"
          class="mt-2 inline-flex items-center gap-1 rounded-full border border-[var(--tech-warning-border)] bg-[var(--tech-warning-bg)] px-2 py-0.5 text-3xs text-[var(--tech-warning-text)] transition-colors hover:bg-[var(--tech-warning-hover)]"
          @click="goFactory"
        >
          <FlaskConical class="h-3 w-3" />
          无可用实验室 · 去建造
          <ArrowUpRight class="h-2.5 w-2.5" />
        </button>

        <p class="mt-1.5 text-3xs text-[var(--tech-text-muted)] md:hidden">双指缩放 · 拖动浏览 · 点击节点查看详情</p>
      </div>

      <div class="pointer-events-auto absolute right-3 top-3 flex max-w-[46%] flex-col items-end gap-1.5 sm:right-4 sm:top-4">
        <div v-if="activeResearch.length" class="flex flex-wrap items-center justify-end gap-1">
          <span class="mr-0.5 hidden items-center gap-1 text-3xs text-[var(--tech-text-muted)] sm:flex">
            <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
            研究中
          </span>
          <button
            v-for="row in visibleResearch"
            :key="row.techId"
            type="button"
            class="flex items-center gap-1 rounded-full border border-primary/20 bg-primary/[0.07] px-2 py-0.5 text-3xs text-[var(--tech-text)] transition-colors hover:border-primary/40 hover:bg-primary/[0.12]"
            @click="focusTech(row.techId)"
          >
            <span class="hidden max-w-[82px] truncate sm:inline">{{ row.name }}</span>
            <span class="tabular-nums text-primary">{{ Math.floor(displayResearchPercent(row.techId)) }}%</span>
          </button>
          <button
            v-if="activeResearch.length > visibleResearch.length"
            type="button"
            class="rounded-full border border-[var(--tech-border)] px-1.5 py-0.5 text-3xs text-[var(--tech-text-muted)] transition-colors hover:text-[var(--tech-text)]"
            :title="activeResearch.slice(visibleResearch.length).map(row => row.name).join('、')"
            @click="focusNextResearch"
          >
            +{{ activeResearch.length - visibleResearch.length }}
          </button>
        </div>
        <div v-else class="text-3xs text-[var(--tech-text-faint)]">暂无进行中的研究</div>
      </div>

      <div class="pointer-events-auto absolute bottom-3 left-3 hidden max-w-[350px] flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-[var(--tech-hud-border)] bg-[var(--tech-hud-bg)] px-2.5 py-1.5 backdrop-blur-md md:flex sm:bottom-4 sm:left-4">
        <span v-for="branch in branches" :key="branch.id" class="flex items-center gap-1 text-3xs text-[var(--tech-text-muted)]">
          <span class="h-1.5 w-1.5 rounded-full" :style="{ background: branch.color }" />
          {{ branch.label }}
          <span class="tabular-nums text-[var(--tech-text-faint)]">{{ branch.count }}</span>
        </span>
        <span class="flex items-center gap-1 text-3xs text-[var(--tech-text-muted)]">
          <GitBranch class="h-3 w-3" />
          实线主线 · 选中查看支线
        </span>
      </div>

      <div class="pointer-events-auto absolute bottom-3 left-1/2 flex max-w-[calc(100%-24px)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-lg border border-[var(--tech-hud-border)] bg-[var(--tech-hud-bg)] px-2.5 py-1.5 text-3xs backdrop-blur-md sm:bottom-4">
        <span class="flex items-center gap-1.5">
          <Search class="h-3 w-3 shrink-0 text-[var(--tech-text-faint)]" />
          <input
            v-model="search"
            aria-label="搜索科技或解锁内容"
            placeholder="搜索科技"
            class="h-6 w-24 border-b border-[var(--tech-border)] bg-transparent text-2xs text-[var(--tech-text)] placeholder:text-[var(--tech-text-faint)] focus:border-primary/55 focus:outline-none sm:w-36"
          />
        </span>
        <span class="hidden h-3 w-px bg-[var(--tech-border)] sm:block" />
        <button
          v-for="filter in statusFilters"
          :key="filter.value"
          type="button"
          class="flex items-center gap-1 transition-colors"
          :class="statusFilter === filter.value ? 'text-[var(--tech-text)]' : 'text-[var(--tech-text-muted)] hover:text-[var(--tech-text)]'"
          :aria-pressed="statusFilter === filter.value"
          @click="statusFilter = filter.value"
        >
          <span class="h-1 w-1 rounded-full" :class="FILTER_DOT[filter.value]" />
          {{ filter.label }}
        </button>
        <span class="hidden tabular-nums text-[var(--tech-text-faint)] sm:inline">{{ matchedTechCount }}/{{ TECHS.length }}</span>
        <button v-if="hasNodeFilter" type="button" class="text-[var(--tech-text-muted)] transition-colors hover:text-[var(--tech-text)]" title="清除筛选" @click="resetFilters">
          <X class="h-3 w-3" />
        </button>
      </div>

      <div class="pointer-events-auto absolute bottom-3 right-3 hidden items-center gap-0.5 rounded-lg border border-[var(--tech-hud-border)] bg-[var(--tech-hud-bg)] px-1 py-0.5 text-[var(--tech-text-muted)] backdrop-blur-md sm:bottom-4 sm:right-16 sm:flex">
        <button
          type="button"
          class="flex h-6 w-6 items-center justify-center rounded-md transition-colors"
          :class="atMinZoom ? 'cursor-not-allowed text-[var(--tech-text-faint)]' : 'hover:bg-[var(--tech-hover-bg)] hover:text-[var(--tech-text)]'"
          :disabled="atMinZoom"
          :title="atMinZoom ? '已适应视图，无法继续缩小' : '缩小'"
          @click="zoomStep(-1)"
        >
          <Minus class="h-3.5 w-3.5" />
        </button>
        <button type="button" class="min-w-8 rounded px-0.5 text-3xs tabular-nums transition-colors hover:text-[var(--tech-text)]" title="复位到 100%" @click="resetZoom">
          {{ zoomPercent }}%
        </button>
        <button type="button" class="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--tech-hover-bg)] hover:text-[var(--tech-text)]" title="放大" @click="zoomStep(1)">
          <Plus class="h-3.5 w-3.5" />
        </button>
        <span class="mx-0.5 h-3 w-px bg-[var(--tech-border)]" />
        <button type="button" class="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--tech-hover-bg)] hover:text-[var(--tech-text)]" title="适应视图" @click="fitBoard">
          <Maximize2 class="h-3.5 w-3.5" />
        </button>
      </div>
    </div>

    <div
      v-if="matchedNodeCount === 0"
      class="pointer-events-none absolute left-1/2 top-16 z-20 -translate-x-1/2 rounded-full border border-[var(--tech-border)] bg-[var(--tech-tooltip-bg)] px-3 py-1 text-2xs text-[var(--tech-text-muted)] backdrop-blur"
    >
      没有匹配的科技，节点已淡化显示
    </div>

    <!-- 桌面端详情：锚定在选中节点旁的浮层，不是固定侧栏 -->
    <div v-if="selectedKey && isDesktop && popoverStyle" class="absolute z-30 w-[310px]" :style="popoverStyle">
      <div class="tech-popover max-h-[min(74vh,560px)] overflow-y-auto rounded-xl border border-border bg-card p-3 text-card-foreground">
        <button
          type="button"
          class="absolute right-2 top-2 z-10 flex h-5 w-5 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-[var(--tech-hover-bg)] hover:text-[var(--tech-text)]"
          title="关闭详情"
          @click="clearSelection"
        >
          <X class="h-3.5 w-3.5" />
        </button>
        <TechDetailPanel v-bind="detailProps" @start="start" @cancel="cancel" @buy="buy" />
      </div>
    </div>

    <!-- 移动端详情：底部模态，不是常驻面板 -->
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
  import { computed, nextTick, onActivated, onBeforeUnmount, onMounted, ref, watch } from 'vue'
  import { useRouter } from 'vue-router'
  import { useMediaQuery } from '@vueuse/core'
  import { toast } from 'vue-sonner'
  import { ArrowUpRight, FlaskConical, GitBranch, Maximize2, Minus, Plus, Search, X } from 'lucide-vue-next'
  import { VueFlow, useVueFlow, getTransformForBounds, type Edge, type Node } from '@vue-flow/core'
  import { Background } from '@vue-flow/background'
  import '@vue-flow/core/dist/style.css'
  import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
  import TechDetailPanel from '@/components/factory/TechDetailPanel.vue'
  import TechTreeEdge from '@/components/factory/tech-tree/TechTreeEdge.vue'
  import TechTreeNode from '@/components/factory/tech-tree/TechTreeNode.vue'
  import {
    branchOfKey,
    TECH_BRANCHES,
    TECH_EDGES,
    TECH_NODE_HEIGHT,
    TECH_NODE_PLACEMENTS,
    TECH_NODE_POSITIONS,
    TECH_NODE_WIDTH,
    INFINITE_NODE_PLACEMENTS,
    type InfiniteNodePlacement,
    type TechBranchId,
    type TechEdgeSpec,
    type TechEdgeVisual,
    type TechNodePlacement
  } from '@/components/factory/tech-tree/techTreeLayout'
  import { useFactoryProgress } from '@/composables/useFactoryProgress'
  import { packsForLayer, researchProgressRate } from '@/logic/factory/engine'
  import { useFactoryStore } from '@/stores/factoryStore'
  import { INFINITE_RESEARCH, LAYER_PACKS, TECH_MAP, TECHS } from '@/config/gameConfig'
  import { MATERIALS } from '@/config/gameConfig'
  import { materialToastIcon } from '@/utils/toastIcons'
  import type { InfiniteResearchId, MaterialId, SlotStatus, TechDef, TechId } from '@/types/factory'

  defineProps<{ embedded?: boolean }>()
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

  // ---------------------------------------------------------------- 科技树画布
  const FLOW_ID = 'factory-tech-tree'
  const FIT_PADDING = 0.02
  // 顶部标题、研究中标签与底部 HUD 都浮在画布上，fitView 必须给它们留出安全区。
  const FIT_INSETS = { top: 86, right: 24, bottom: 76, left: 24 }
  const MIN_ZOOM = 0.18
  // 手机首屏不能把整棵树缩成不可读的“地图”；保留可横向浏览的最小倍率。
  const MOBILE_MIN_ZOOM = 0.34
  const MOBILE_READABLE_ZOOM = 0.95
  // 放大不设产品上限，保留 Infinity 交给 d3 的 scaleExtent 处理
  const MAX_ZOOM = Number.POSITIVE_INFINITY
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const viewportDuration = reduceMotion ? 0 : 200

  /** 所有节点在画布坐标系里的实际包围盒，用于计算“适应视图”的缩放值 */
  const TECH_TREE_BOUNDS = (() => {
    const placements = [...TECH_NODE_PLACEMENTS, ...INFINITE_NODE_PLACEMENTS]
    const left = Math.min(...placements.map(node => node.x))
    const top = Math.min(...placements.map(node => node.y))
    const right = Math.max(...placements.map(node => node.x + TECH_NODE_WIDTH))
    const bottom = Math.max(...placements.map(node => node.y + TECH_NODE_HEIGHT))
    return { x: left, y: top, width: right - left, height: bottom - top }
  })()

  interface TechNodeData {
    kind: 'tech'
    tech: TechDef
    branch: TechBranchId
  }

  interface InfiniteNodeData {
    kind: 'infinite'
    meta: (typeof INFINITE_RESEARCH)[number]
    branch: 'space'
  }

  type TechFlowNodeData = TechNodeData | InfiniteNodeData

  function techNode(placement: TechNodePlacement): Node<TechFlowNodeData> {
    return {
      id: placement.key,
      type: 'tech',
      position: { x: placement.x, y: placement.y },
      data: { kind: 'tech', tech: placement.tech, branch: placement.branch },
      draggable: false,
      selectable: false,
      connectable: false,
      focusable: false,
      deletable: false,
      zIndex: 2,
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
      data: { kind: 'infinite', meta: placement.meta, branch: 'space' },
      draggable: false,
      selectable: false,
      connectable: false,
      focusable: false,
      deletable: false,
      zIndex: 2,
      style: {
        width: `${TECH_NODE_WIDTH}px`,
        height: `${TECH_NODE_HEIGHT}px`,
        pointerEvents: 'all'
      }
    }
  }

  const FLOW_NODES: Node<TechFlowNodeData>[] = [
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
    updatable: false,
    zIndex: 1
  }))

  const flow = useVueFlow(FLOW_ID)
  const { fitView, zoomIn, zoomOut, zoomTo, setCenter, viewport, dimensions } = flow

  const rootRef = ref<HTMLElement | null>(null)
  const resizeTick = ref(0)

  /** 适应视图的缩放值：桌面完整显示整棵树，手机以可读倍率浏览并允许平移 */
  const fitZoom = computed(() => {
    const { width, height } = dimensions.value
    if (!width || !height) return MIN_ZOOM
    const floor = isDesktop.value ? MIN_ZOOM : MOBILE_MIN_ZOOM
    const usableWidth = Math.max(1, width - FIT_INSETS.left - FIT_INSETS.right)
    const usableHeight = Math.max(1, height - FIT_INSETS.top - FIT_INSETS.bottom)
    return getTransformForBounds(TECH_TREE_BOUNDS, usableWidth, usableHeight, floor, 1, FIT_PADDING).zoom
  })
  const atMinZoom = computed(() => viewport.value.zoom <= fitZoom.value + 0.001)

  const zoomPercent = computed(() => Math.round(viewport.value.zoom * 100))

  function zoomStep(direction: -1 | 1) {
    if (direction === -1 && atMinZoom.value) return
    const options = { duration: viewportDuration }
    void (direction > 0 ? zoomIn(options) : zoomOut(options))
  }

  function resetZoom() {
    void zoomTo(1, { duration: viewportDuration })
  }

  function fitBoard() {
    if (!isDesktop.value) {
      focusMobileStart()
      return
    }
    // 显式传入 minZoom，避免容器缩小时被上一个较大的最小缩放值钳住
    void fitView({
      padding: {
        top: `${FIT_INSETS.top}px`,
        right: `${FIT_INSETS.right}px`,
        bottom: `${FIT_INSETS.bottom}px`,
        left: `${FIT_INSETS.left}px`
      },
      minZoom: MIN_ZOOM,
      maxZoom: 1,
      duration: viewportDuration
    })
  }

  /** 手机端首屏从当前研究/可研究节点开始，而不是把整棵树压成缩略图 */
  function focusMobileStart() {
    const target =
      TECH_NODE_PLACEMENTS.find(node => statusFor(node.tech.id).researching) ??
      TECH_NODE_PLACEMENTS.find(node => statusFor(node.tech.id).available) ??
      TECH_NODE_PLACEMENTS[0]
    if (!target) return
    void setCenter(target.x + TECH_NODE_WIDTH / 2, target.y + TECH_NODE_HEIGHT / 2, {
      zoom: MOBILE_READABLE_ZOOM,
      duration: viewportDuration
    })
  }

  // 容器变大/变小时，如果当前正处于旧的最小缩放，就重新适应视图；
  // 用户已经放大时保持当前视图，只更新可缩小的下限。
  watch(fitZoom, (next, previous) => {
    if (!isDesktop.value) return
    if (viewport.value.zoom < next - 0.001 || Math.abs(viewport.value.zoom - previous) <= 0.002) {
      fitBoard()
    }
  })

  function onFlowReady() {
    // 等节点完成测量再定位，避免初始画面停在左上角
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (isDesktop.value) fitBoard()
        else focusMobileStart()
      })
    )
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
    if (status.researching) return `${status.stateLabel} ${Math.floor(status.percent)}%`
    if (status.available) return `可研究 · ${tech.cost}`
    return `研究 ${tech.cost}`
  }

  function infiniteStatusText(meta: (typeof INFINITE_RESEARCH)[number]): string {
    if (!infiniteUnlocked.value) return '未解锁'
    return `Lv.${levelOf(meta.id)} · ${costOf(meta)}`
  }

  function edgeColor(edge: TechEdgeSpec): string {
    return branchColorOf(edge.branch)
  }

  function branchColorOf(branch: unknown): string {
    const id = branch as TechBranchId
    return id in TECH_BRANCHES ? `var(--tech-branch-${id})` : 'var(--tech-branch-space)'
  }

  function branchLabelOf(branch: unknown): string {
    return TECH_BRANCHES[branch as TechBranchId]?.label ?? '科技'
  }

  function edgeVisual(edge: TechEdgeSpec): TechEdgeVisual {
    if (isDimmedKey(edge.from) || isDimmedKey(edge.to)) return 'dim'
    const highlighted =
      selectedKey.value === edge.from ||
      selectedKey.value === edge.to ||
      hoveredKey.value === edge.from ||
      hoveredKey.value === edge.to
    if (highlighted) return 'active'
    if (!edge.primary) return 'hidden'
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
    done: 'bg-[var(--success)]',
    locked: 'bg-muted-foreground/25'
  }

  const branches = computed(() =>
    (Object.keys(TECH_BRANCHES) as TechBranchId[]).map(id => ({
      id,
      ...TECH_BRANCHES[id],
      color: branchColorOf(id),
      count: TECHS.filter(tech => branchOfKey(tech.id) === id).length
    }))
  )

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

  const visibleResearch = computed(() => activeResearch.value.slice(0, 2))

  const selectedKey = ref<string | null>(null)
  const hoveredKey = ref<string | null>(null)

  const selectedTech = computed(() => (selectedKey.value ? TECHS.find(tech => tech.id === selectedKey.value) ?? null : null))
  const selectedInfinite = computed(() => {
    if (!selectedKey.value?.startsWith('infinite:')) return null
    const id = selectedKey.value.slice('infinite:'.length)
    return INFINITE_RESEARCH.find(meta => meta.id === id) ?? null
  })
  const selectedBranch = computed(() => {
    if (!selectedKey.value) return null
    const id = branchOfKey(selectedKey.value)
    return { ...TECH_BRANCHES[id], color: branchColorOf(id) }
  })
  const { elapsedGameSeconds } = useFactoryProgress(computed(() => researchSlots.value.size > 0))
  const researchRates = computed(() => {
    void store.revision
    return new Map([...researchSlots.value.keys()].map(id => [id, researchProgressRate(store.factory, id)]))
  })

  function displayResearchPercent(id: TechId): number {
    const status = statusFor(id)
    const rate = researchRates.value.get(id)
    if (!rate || status.state !== 'running') return status.percent
    const stock = Math.min(...packsForLayer(TECH_MAP[id].layer).map(pack => store.factory.stock[pack] ?? 0))
    return Math.min(100, 100 * (status.progress + Math.min(stock, rate * elapsedGameSeconds.value)) / status.cost)
  }

  const selectedTechStatus = computed(() => {
    const tech = selectedTech.value
    return tech ? { ...statusFor(tech.id), percent: displayResearchPercent(tech.id) } : null
  })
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

  const TECH_LAYER_COUNT = 6

  const detailProps = computed(() => ({
    tech: selectedTech.value,    status: selectedTechStatus.value,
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
    infinitePacks: layerPacks(TECH_LAYER_COUNT),
    branchLabel: selectedBranch.value?.label ?? '',
    branchColor: selectedBranch.value?.color ?? ''
  }))

  const popoverStyle = computed(() => {
    const key = selectedKey.value
    if (!key || !isDesktop.value) return null
    const placement = TECH_NODE_POSITIONS.get(key)
    const root = rootRef.value
    if (!placement || !root) return null
    // 读取 resizeTick，让窗口尺寸变化时重新计算
    void resizeTick.value
    const rect = root.getBoundingClientRect()
    const current = viewport.value
    const nodeScreenX = placement.x * current.zoom + current.x
    const nodeScreenY = placement.y * current.zoom + current.y
    const nodeWidth = TECH_NODE_WIDTH * current.zoom
    const width = 310
    const estimatedHeight = 470
    let left = nodeScreenX + nodeWidth + 14
    if (left + width > rect.width - 10) left = nodeScreenX - width - 14
    left = Math.max(10, Math.min(left, rect.width - width - 10))
    let top = nodeScreenY - 18
    top = Math.max(10, Math.min(top, Math.max(10, rect.height - estimatedHeight - 10)))
    return { left: `${left}px`, top: `${top}px` }
  })

  watch(isDesktop, value => {
    if (value) mobileDetailOpen.value = false
    // 跨过桌面/移动断点时同步切换布局策略，避免保留上一档的缩放与中心点。
    if (value) fitBoard()
    else focusMobileStart()
  })

  function selectNode(key: string) {
    selectedKey.value = key
    if (!isDesktop.value) mobileDetailOpen.value = true
  }

  function clearSelection() {
    selectedKey.value = null
  }

  function onNodeHover(key: string, active: boolean) {
    hoveredKey.value = active ? key : null
  }

  function focusTech(techId: TechId) {
    selectedKey.value = techId
    const position = TECH_NODE_POSITIONS.get(techId)
    if (position) {
      void setCenter(position.x + TECH_NODE_WIDTH / 2, position.y + TECH_NODE_HEIGHT / 2, {
        zoom: isDesktop.value ? Math.max(0.85, Math.min(1, viewport.value.zoom)) : MOBILE_READABLE_ZOOM,
        duration: viewportDuration
      })
    }
    if (!isDesktop.value) mobileDetailOpen.value = true
  }

  function focusNextResearch() {
    const next = activeResearch.value[visibleResearch.value.length]
    if (next) focusTech(next.techId)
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

  let resizeObserver: ResizeObserver | null = null

  onMounted(() => {
    if (rootRef.value) {
      resizeObserver = new ResizeObserver(() => {
        resizeTick.value += 1
      })
      resizeObserver.observe(rootRef.value)
    }
    void nextTick(() => requestAnimationFrame(() => fitBoard()))
  })

  onActivated(() => {
    void nextTick(() => requestAnimationFrame(() => fitBoard()))
  })

  onBeforeUnmount(() => {
    resizeObserver?.disconnect()
    resizeObserver = null
  })
</script>

<style scoped>
  .tech-page {
    --tech-page-bg: #f4efe5;
    --tech-page-gradient: radial-gradient(ellipse at top, #fdfbf5 0%, #f5f0e6 46%, #e9e2d4 100%);
    --tech-grid-dot: rgba(71, 85, 105, 0.18);
    --tech-text: #263244;
    --tech-text-strong: #182234;
    --tech-text-muted: #5d6a7b;
    --tech-text-faint: #606d80;
    --tech-border: rgba(38, 50, 68, 0.14);
    --tech-hud-bg: rgba(255, 255, 255, 0.6);
    --tech-hud-border: rgba(38, 50, 68, 0.12);
    --tech-hover-bg: rgba(38, 50, 68, 0.06);
    --tech-tooltip-bg: rgba(255, 252, 246, 0.94);
    --tech-warning-text: #92400e;
    --tech-warning-bg: rgba(245, 158, 11, 0.12);
    --tech-warning-border: rgba(180, 83, 9, 0.28);
    --tech-warning-hover: rgba(245, 158, 11, 0.2);
    --tech-node-base: #fbf8f1;
    --tech-node-locked-bg: #f0ebe1;
    --tech-node-border: rgba(38, 50, 68, 0.16);
    --tech-node-title: #1f2937;
    --tech-node-title-muted: #5f6b7d;
    --tech-node-subtitle: #5c6a7c;
    --tech-node-icon-locked: #6b7789;
    --tech-node-icon-ink: #0b1220;
    --tech-node-badge-bg: rgba(38, 50, 68, 0.06);
    --tech-node-badge-text: #475569;
    --tech-node-track: rgba(38, 50, 68, 0.1);
    --tech-node-shadow: 0 1px 2px rgba(38, 50, 68, 0.07);
    --tech-node-selected-shadow: 0 8px 22px rgba(38, 50, 68, 0.16);
    --tech-popover-shadow: 0 24px 60px -18px rgba(38, 50, 68, 0.28);
    --tech-edge-opacity: 0.72;
  }

  .dark .tech-page {
    --tech-page-bg: #070d17;
    --tech-page-gradient: radial-gradient(ellipse at top, #14243d 0%, #0a1220 48%, #060b13 100%);
    --tech-grid-dot: rgba(148, 163, 184, 0.14);
    --tech-text: #e9eff9;
    --tech-text-strong: #e9eff9;
    --tech-text-muted: #8b9bb4;
    --tech-text-faint: #75869e;
    --tech-border: rgba(255, 255, 255, 0.1);
    --tech-hud-bg: rgba(255, 255, 255, 0.04);
    --tech-hud-border: rgba(255, 255, 255, 0.1);
    --tech-hover-bg: rgba(255, 255, 255, 0.06);
    --tech-tooltip-bg: rgba(11, 20, 34, 0.9);
    --tech-warning-text: #fcd34d;
    --tech-warning-bg: rgba(251, 191, 36, 0.1);
    --tech-warning-border: rgba(251, 191, 36, 0.25);
    --tech-warning-hover: rgba(251, 191, 36, 0.16);
    --tech-node-base: #0b1422;
    --tech-node-locked-bg: rgba(11, 20, 34, 0.42);
    --tech-node-border: rgba(148, 163, 184, 0.12);
    --tech-node-title: #e9eff9;
    --tech-node-title-muted: #b9c5d7;
    --tech-node-subtitle: #8494ad;
    --tech-node-icon-locked: #94a3b8;
    --tech-node-icon-ink: #eef4ff;
    --tech-node-badge-bg: rgba(0, 0, 0, 0.2);
    --tech-node-badge-text: #b9c5d7;
    --tech-node-track: rgba(0, 0, 0, 0.25);
    --tech-node-shadow: none;
    --tech-node-selected-shadow: 0 10px 26px rgba(0, 0, 0, 0.38);
    --tech-popover-shadow: 0 24px 60px -16px rgba(0, 0, 0, 0.85);
    --tech-edge-opacity: 0.68;
  }

  /* 材质开启时让画布成为玻璃层，保留少量顶部光晕而不是整块底色。 */
  html[data-material="on"] .tech-page {
    --tech-page-bg: transparent;
  }

  html[data-material="on"][data-theme="light"] .tech-page {
    --tech-page-gradient: radial-gradient(
      ellipse at 50% 0%,
      color-mix(in srgb, var(--surface-solid) 16%, transparent) 0%,
      transparent 68%
    );
  }

  html[data-material="on"][data-theme="dark"] .tech-page {
    --tech-page-gradient: radial-gradient(
      ellipse at 50% 0%,
      color-mix(in srgb, #071024 38%, transparent) 0%,
      transparent 70%
    );
  }

  .tech-canvas-gradient {
    background: var(--tech-page-gradient);
  }

  .tech-popover {
    box-shadow: var(--tech-popover-shadow);
  }

  .tech-flow {
    background-color: transparent;
  }

  .tech-flow :deep(.vue-flow__pane) {
    cursor: grab;
  }

  .tech-flow :deep(.vue-flow__pane.dragging) {
    cursor: grabbing;
  }

  .tech-flow :deep(.vue-flow__edge-path) {
    stroke-linecap: round;
  }
</style>
