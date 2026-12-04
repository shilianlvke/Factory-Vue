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
          :class="state === 'locked' || state === 'infinite-locked' ? 'text-[var(--tech-node-title-muted)]' : 'text-[var(--tech-node-title)]'"
        >{{ title }}</span>
        <span v-if="researching" class="ml-auto h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-primary" />
      </span>
      <span class="mt-[4px] block truncate text-[10px] leading-none text-[var(--tech-node-subtitle)]">{{ subtitle }}</span>
    </span>

    <span
      v-if="extraPrereqs"
      class="absolute right-1.5 top-1.5 rounded-full border border-[var(--tech-node-border)] bg-[var(--tech-node-badge-bg)] px-1 text-[9px] font-medium leading-[13px] text-[var(--tech-node-badge-text)]"
      :title="`另有 ${extraPrereqs} 项前置科技`"
    >
      +{{ extraPrereqs }}
    </span>

    <span v-if="researching" class="absolute inset-x-0 bottom-0 h-[2px] bg-[var(--tech-node-track)]">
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
    done: 'color-mix(in oklab, var(--tech-state-done) 45%, transparent)',
    researching: 'color-mix(in oklab, var(--branch) 72%, transparent)',
    available: 'color-mix(in oklab, var(--branch) 40%, transparent)',
    locked: 'var(--tech-node-border)',
    infinite: 'color-mix(in oklab, var(--tech-state-infinite) 45%, transparent)',
    'infinite-locked': 'var(--tech-node-border)'
  }

  const STATE_BACKGROUND: Record<TechNodeState, string> = {
    done: 'color-mix(in oklab, var(--tech-state-done) 8%, var(--tech-node-base))',
    researching: 'color-mix(in oklab, var(--branch) 12%, var(--tech-node-base))',
    available: 'color-mix(in oklab, var(--branch) 7%, var(--tech-node-base))',
    locked: 'var(--tech-node-locked-bg)',
    infinite: 'color-mix(in oklab, var(--tech-state-infinite) 9%, var(--tech-node-base))',
    'infinite-locked': 'var(--tech-node-locked-bg)'
  }

  const rootStyle = computed(() => ({
    '--branch': props.branchColor,
    borderColor: props.selected ? props.branchColor : STATE_BORDER[props.state],
    borderStyle: props.state === 'infinite-locked' ? 'dashed' : 'solid',
    background: STATE_BACKGROUND[props.state],
    boxShadow: props.selected
      ? `0 0 0 2px color-mix(in oklab, ${props.branchColor} 68%, transparent), var(--tech-node-selected-shadow)`
      : 'var(--tech-node-shadow)'
  }))

  const iconStyle = computed(() => {
    const locked = props.state === 'locked' || props.state === 'infinite-locked'
    const done = props.state === 'done'
    const color = done ? 'var(--tech-state-done)' : locked ? 'var(--tech-node-icon-locked)' : `color-mix(in oklab, ${props.branchColor} 72%, var(--tech-node-icon-ink))`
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
