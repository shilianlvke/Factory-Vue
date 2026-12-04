<template>
  <div class="space-y-3">
    <!-- 科技详情 -->
    <template v-if="tech && status">
      <div class="flex items-start justify-between gap-2 pr-6">
        <div class="flex min-w-0 items-center gap-2">
          <span
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border text-[10px] font-semibold tabular-nums"
            :style="{
              borderColor: `color-mix(in oklab, ${branchColor || 'var(--tech-branch-space)'} 35%, transparent)`,
              background: `color-mix(in oklab, ${branchColor || 'var(--tech-branch-space)'} 12%, transparent)`,
              color: `color-mix(in oklab, ${branchColor || 'var(--tech-branch-space)'} 78%, var(--text-1))`
            }"
          >
            {{ tech.index }}
          </span>
          <div class="min-w-0">
            <h3 class="truncate text-sm font-semibold">{{ tech.name }}</h3>
            <p class="text-[10px] text-muted-foreground">{{ branchLabel || '科技' }}分支 · 研究需求 {{ tech.cost }} 单位</p>
          </div>
        </div>
        <Badge variant="outline" class="shrink-0 text-[10px]" :class="badgeMeta.class">{{ badgeMeta.label }}</Badge>
      </div>

      <!-- 状态 / 进度 -->
      <div class="rounded-lg border bg-muted/20 p-2">
        <template v-if="status.researching">
          <div class="mb-1 flex items-center justify-between gap-2 text-[10px]">
            <span class="flex min-w-0 items-center gap-1.5 text-muted-foreground">
              <span class="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-primary" />
              <span class="truncate">{{ status.stateLabel }}</span>
            </span>
            <span class="shrink-0 tabular-nums text-muted-foreground">{{ Math.floor(status.progress) }} / {{ tech.cost }}</span>
          </div>
          <Progress :model-value="status.percent" class="h-1.5" />
          <div class="mt-1 flex items-center justify-between text-[10px] text-muted-foreground">
            <span>{{ slotCount }} 个实验室槽位</span>
            <span class="tabular-nums">{{ Math.floor(status.percent) }}%</span>
          </div>
        </template>
        <div v-else-if="status.done" class="flex items-center gap-2 text-[11px] text-[var(--success)]">
          <CheckCircle2 class="h-3.5 w-3.5 shrink-0" />
          研究已完成，效果已生效
        </div>
        <div v-else-if="status.available" class="flex items-center gap-2 text-[11px] text-primary">
          <Sparkles class="h-3.5 w-3.5 shrink-0" />
          前置条件已满足，可以开始研究
        </div>
        <div v-else class="flex items-center gap-2 text-[11px] text-muted-foreground">
          <Lock class="h-3.5 w-3.5 shrink-0" />
          完成全部前置科技后解锁
        </div>
      </div>

      <!-- 科技包消耗 -->
      <div>
        <div class="mb-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">科技包消耗</div>
        <div class="grid gap-1">
          <div v-for="pack in packs" :key="pack.id" class="rounded-md bg-muted/40 px-1.5 py-1 text-[10px]">
            <div class="flex items-center gap-1.5">
              <FactoryIcon :id="pack.id" size="xs" />
              <span class="min-w-0 flex-1 truncate text-muted-foreground">{{ pack.name }}</span>
              <span class="shrink-0 font-medium tabular-nums">{{ status.researching ? `${pack.consumed} / ${pack.required}` : `×${tech.cost}` }}</span>
            </div>
            <Progress v-if="status.researching" :model-value="pack.percent" class="mt-1 h-0.5" />
          </div>
        </div>
      </div>

      <!-- 前置科技 -->
      <div v-if="prerequisites.length">
        <div class="mb-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">前置科技</div>
        <div class="flex flex-wrap gap-1">
          <Badge
            v-for="req in prerequisites"
            :key="req.id"
            variant="outline"
            class="gap-0.5 text-[10px]"
            :class="req.done ? 'border-primary/35 text-primary' : 'text-muted-foreground'"
          >
            <Check v-if="req.done" class="h-2.5 w-2.5" />
            {{ req.name }}
          </Badge>
        </div>
      </div>

      <!-- 解锁内容 -->
      <div>
        <div class="mb-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">解锁内容</div>
        <p class="text-xs leading-relaxed text-muted-foreground">
          <span class="text-foreground">{{ tech.unlocks.join('、') }}</span>
        </p>
      </div>

      <!-- 操作 -->
      <div class="space-y-1">
        <Button v-if="status.done" variant="secondary" size="sm" class="w-full" disabled>已完成研究</Button>
        <Button v-else-if="status.researching" variant="outline" size="sm" class="w-full" @click="emit('cancel', tech.id)">
          取消研究
        </Button>
        <template v-else-if="status.available">
          <Button size="sm" class="w-full" @click="emit('start', tech.id)">开始研究</Button>
          <p v-if="labTotal === 0" class="text-center text-[10px] text-muted-foreground">需要先建造实验室</p>
          <p v-else-if="labBound >= labTotal" class="text-center text-[10px] text-muted-foreground">
            实验室槽位已满（{{ labBound }} / {{ labTotal }}）
          </p>
        </template>
        <p v-else class="rounded-md border border-dashed px-2 py-1.5 text-center text-[10px] text-muted-foreground">
          完成前置科技后解锁
        </p>
      </div>
    </template>

    <!-- 无限研究详情 -->
    <template v-else-if="infinite">
      <div class="flex items-start justify-between gap-2 pr-6">
        <div class="flex min-w-0 items-center gap-2">
          <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--info)]/25 bg-[var(--info)]/10 text-[var(--info)]">
            <InfinityIcon class="h-4 w-4" />
          </span>
          <div class="min-w-0">
            <h3 class="truncate text-sm font-semibold">{{ infinite.name }}</h3>
            <p class="text-[10px] text-muted-foreground">{{ infinite.effect }}</p>
          </div>
        </div>
        <Badge
          variant="outline"
          class="shrink-0 text-[10px]"
          :class="infiniteUnlocked ? 'border-[var(--info)]/40 bg-[var(--info)]/10 text-[var(--info)]' : 'text-muted-foreground'"
        >
          {{ infiniteUnlocked ? '已解锁' : '未解锁' }}
        </Badge>
      </div>

      <div class="grid grid-cols-2 gap-2">
        <div class="rounded-lg border bg-muted/20 p-2">
          <div class="text-[10px] text-muted-foreground">当前等级</div>
          <div class="text-lg font-semibold tabular-nums">Lv.{{ infiniteLevel }}</div>
        </div>
        <div class="rounded-lg border bg-muted/20 p-2">
          <div class="text-[10px] text-muted-foreground">本次成本</div>
          <div class="text-lg font-semibold tabular-nums">{{ infiniteCost }}</div>
        </div>
      </div>

      <div>
        <div class="mb-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">科技包消耗</div>
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-muted/40 px-2 py-1.5 text-[10px] text-muted-foreground">
          <span v-for="pack in infinitePacks" :key="pack" class="inline-flex items-center gap-0.5">
            <FactoryIcon :id="pack" size="xs" />
            {{ MATERIALS[pack]?.name ?? pack }} ×{{ infiniteCost }}
          </span>
        </div>
      </div>

      <p class="text-[10px] leading-relaxed text-muted-foreground">
        每种科技包各消耗 {{ infiniteCost }} 个；升级后效果累加，等级跨周目保留。
      </p>

      <Button size="sm" class="w-full" :disabled="!infiniteUnlocked || !infiniteAffordable" @click="emit('buy', infinite.id)">
        {{ infiniteUnlocked ? '升级' : '完成「无限研究」后解锁' }}
      </Button>
    </template>

    <!-- 未选中：图例 -->
    <template v-else>
      <div class="flex items-center gap-2">
        <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary">
          <InfinityIcon class="h-4 w-4" />
        </span>
        <div class="min-w-0">
          <h3 class="text-sm font-semibold">科技树</h3>
          <p class="text-[10px] text-muted-foreground">点击节点查看研究需求与解锁内容</p>
        </div>
      </div>
      <p class="text-xs leading-relaxed text-muted-foreground">
        连线表示前置关系；点击节点查看研究需求与解锁内容。
      </p>
      <div class="space-y-1.5">
        <div v-for="item in legend" :key="item.label" class="flex items-center gap-2 text-[11px]">
          <span class="h-2 w-2 shrink-0 rounded-full" :class="item.dot" />
          <span>{{ item.label }}</span>
          <span class="ml-auto text-[10px] text-muted-foreground">{{ item.desc }}</span>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
  import { computed } from 'vue'
  import { Check, CheckCircle2, Infinity as InfinityIcon, Lock, Sparkles } from 'lucide-vue-next'
  import { Badge } from '@/components/ui/badge'
  import { Button } from '@/components/ui/button'
  import { Progress } from '@/components/ui/progress'
  import FactoryIcon from '@/components/factory/FactoryIcon.vue'
  import { MATERIALS } from '@/config/factory/materials'
  import type { InfiniteResearchId, MaterialId, TechDef, TechId } from '@/types/factory'

  interface TechStatusView {
    done: boolean
    researching: boolean
    available: boolean
    progress: number
    percent: number
    stateLabel: string
  }

  interface TechPackView {
    id: MaterialId
    name: string
    consumed: number
    required: number
    percent: number
  }

  interface TechPrereqView {
    id: TechId
    name: string
    done: boolean
  }

  interface InfiniteResearchView {
    id: InfiniteResearchId
    name: string
    effect: string
  }

  const props = withDefaults(
    defineProps<{
      tech?: TechDef | null
      status?: TechStatusView | null
      packs?: TechPackView[]
      prerequisites?: TechPrereqView[]
      labBound?: number
      labTotal?: number
      slotCount?: number
      infinite?: InfiniteResearchView | null
      infiniteLevel?: number
      infiniteCost?: number
      infiniteUnlocked?: boolean
      infiniteAffordable?: boolean
      infinitePacks?: MaterialId[]
      branchLabel?: string
      branchColor?: string
    }>(),
    {
      packs: () => [],
      prerequisites: () => [],
      labBound: 0,
      labTotal: 0,
      slotCount: 0,
      infiniteLevel: 0,
      infiniteCost: 0,
      infiniteUnlocked: false,
      infiniteAffordable: false,
      infinitePacks: () => [],
      branchLabel: '',
      branchColor: ''
    }
  )

  const emit = defineEmits<{
    start: [id: TechId]
    cancel: [id: TechId]
    buy: [id: InfiniteResearchId]
  }>()

  const badgeMeta = computed(() => {
    if (!props.status) return { label: '', class: '' }
    if (props.status.done) {
      return { label: '已完成', class: 'border-[var(--success)]/40 bg-[var(--success)]/10 text-[var(--success)]' }
    }
    if (props.status.researching) {
      return { label: '研究中', class: 'border-primary/40 bg-primary/10 text-primary' }
    }
    if (props.status.available) {
      return { label: '可研究', class: 'border-primary/30 text-primary' }
    }
    return { label: '未解锁', class: 'text-muted-foreground' }
  })

  const legend = [
    { label: '已完成', desc: '效果已生效', dot: 'bg-[var(--success)]' },
    { label: '研究中', desc: '实验室正在推进', dot: 'bg-primary' },
    { label: '可研究', desc: '前置已满足', dot: 'bg-primary/35 ring-1 ring-primary/50' },
    { label: '未解锁', desc: '缺前置科技', dot: 'bg-muted-foreground/35' },
    { label: '无限研究', desc: '∞ 支线', dot: 'bg-[var(--info)]' }
  ]
</script>

