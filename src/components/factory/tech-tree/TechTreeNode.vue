<template>
  <button
    type="button"
    class="tech-node group relative flex h-full w-full items-center gap-2 overflow-hidden rounded-lg border px-2 text-left transition-[border-color,background-color,box-shadow,opacity] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
    :class="dimmed ? 'opacity-25 saturate-0' : ''"
    :style="rootStyle"
    :aria-pressed="selected"
    :title="titleAttr"
    @click="emit('select')"
    @mouseenter="emit('hover', true)"
    @mouseleave="emit('hover', false)"
  >
    <span
      class="absolute inset-y-2 left-0 w-[3px] rounded-r-full transition-opacity"
      :style="{ background: branchColor, opacity: state === 'locked' || state === 'infinite-locked' ? 0.45 : 0.95 }"
    />

    <span class="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-[9px] font-semibold tabular-nums" :style="iconStyle">
      <Check v-if="state === 'done'" class="h-3.5 w-3.5" />
      <Lock v-else-if="state === 'locked' || state === 'infinite-locked'" class="h-3 w-3" />
      <InfinityIcon v-else-if="variant === 'infinite'" class="h-3.5 w-3.5" />
      <span v-else>{{ badge }}</span>
    </span>

    <span class="min-w-0 flex-1">
      <span class="flex items-center gap-1">
        <span
          class="truncate text-[12px] font-medium leading-none"
          :class="state === 'locked' || state === 'infinite-locked' ? 'text-[#b9c5d7]' : 'text-[#e9eff9]'"
        >{{ title }}</span>
        <span v-if="researching" class="ml-auto h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-primary" />
      </span>
      <span class="mt-[4px] block truncate text-[9.5px] leading-none text-[#8494ad]">{{ subtitle }}</span>
    </span>

    <span
      v-if="extraPrereqs"
      class="absolute right-1.5 top-1.5 rounded-full border border-white/10 bg-black/20 px-1 text-[8px] font-medium leading-[12px] text-[#93a4bd]"
      :title="`另有 ${extraPrereqs} 项前置科技`"
    >
      +{{ extraPrereqs }}
    </span>

    <span v-if="researching" class="absolute inset-x-0 bottom-0 h-[2px] bg-black/25">
      <span class="block h-full bg-primary transition-[width] duration-500" :style="{ width: `${Math.max(2, Math.min(100, percent))}%` }" />
    </span>
  </button>
</template>

<script setup lang="ts">
  import { computed } from 'vue'
  import { Check, Infinity as InfinityIcon, Lock } from 'lucide-vue-next'

  type TechNodeState = 'done' | 'researching' | 'available' | 'locked' | 'infinite' | 'infinite-locked'

  const props = withDefaults(
    defineProps<{
      variant: 'tech' | 'infinite'
      title: string
      subtitle: string
      state: TechNodeState
      percent: number
      badge?: number
      researching?: boolean
      selected?: boolean
      dimmed?: boolean
      titleAttr?: string
      branchColor: string
      extraPrereqs?: number
    }>(),
    {
      badge: 0,
      researching: false,
      selected: false,
      dimmed: false,
      extraPrereqs: 0
    }
  )

  const emit = defineEmits<{
    select: []
    hover: [value: boolean]
  }>()

  const STATE_BORDER: Record<TechNodeState, string> = {
    done: 'color-mix(in oklab, #34d399 42%, transparent)',
    researching: 'color-mix(in oklab, var(--branch) 72%, transparent)',
    available: 'color-mix(in oklab, var(--branch) 38%, transparent)',
    locked: 'rgba(148, 163, 184, 0.12)',
    infinite: 'color-mix(in oklab, #22d3ee 45%, transparent)',
    'infinite-locked': 'rgba(148, 163, 184, 0.1)'
  }

  const STATE_BACKGROUND: Record<TechNodeState, string> = {
    done: 'color-mix(in oklab, #34d399 7%, #0b1422)',
    researching: 'color-mix(in oklab, var(--branch) 12%, #0b1422)',
    available: 'color-mix(in oklab, var(--branch) 7%, #0b1422)',
    locked: 'rgba(11, 20, 34, 0.42)',
    infinite: 'color-mix(in oklab, #22d3ee 8%, #0b1422)',
    'infinite-locked': 'rgba(11, 20, 34, 0.3)'
  }

  const rootStyle = computed(() => ({
    '--branch': props.branchColor,
    borderColor: props.selected ? props.branchColor : STATE_BORDER[props.state],
    borderStyle: props.state === 'infinite-locked' ? 'dashed' : 'solid',
    background: STATE_BACKGROUND[props.state],
    boxShadow: props.selected
      ? `0 0 0 2px color-mix(in oklab, ${props.branchColor} 72%, transparent), 0 10px 26px rgba(0, 0, 0, 0.38)`
      : 'none'
  }))

  const iconStyle = computed(() => {
    const locked = props.state === 'locked' || props.state === 'infinite-locked'
    const done = props.state === 'done'
    const color = done ? '#34d399' : locked ? '#94a3b8' : props.branchColor
    return {
      color,
      borderColor: `color-mix(in oklab, ${color} 40%, transparent)`,
      background: `color-mix(in oklab, ${color} 10%, transparent)`
    }
  })
</script>

<style scoped>
  .tech-node {
    font-family: inherit;
  }

  @media (prefers-reduced-motion: reduce) {
    .tech-node .animate-pulse {
      animation: none !important;
    }
  }
</style>
