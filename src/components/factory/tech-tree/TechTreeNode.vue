<template>
  <button
    type="button"
    class="tech-node flex h-full w-full items-center gap-2.5 rounded-xl border px-2.5 text-left backdrop-blur transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
    :class="rootClass"
    :aria-pressed="selected"
    :title="titleAttr"
    @click="emit('select')"
    @mouseenter="emit('hover', true)"
    @mouseleave="emit('hover', false)"
  >
    <span class="tech-hex shrink-0" :style="{ '--p': percent }">
      <span class="tech-hex__inner">
        <Check v-if="state === 'done'" class="h-4 w-4" />
        <Lock v-else-if="state === 'locked' || state === 'infinite-locked'" class="h-3.5 w-3.5" />
        <InfinityIcon v-else-if="variant === 'infinite'" class="h-4 w-4" />
        <span v-else class="text-[10px] font-semibold tabular-nums">{{ badge }}</span>
      </span>
    </span>
    <span class="min-w-0 flex-1">
      <span class="flex items-center gap-1">
        <span class="truncate text-xs font-medium">{{ title }}</span>
        <span v-if="researching" class="ml-auto h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-primary" />
      </span>
      <span class="mt-0.5 block truncate text-[9.5px] text-muted-foreground">{{ subtitle }}</span>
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
    }>(),
    {
      badge: 0,
      researching: false,
      selected: false,
      dimmed: false
    }
  )

  const emit = defineEmits<{
    select: []
    hover: [value: boolean]
  }>()

  const STATE_CLASS: Record<TechNodeState, string> = {
    done: 'border-emerald-500/30 bg-emerald-500/[0.04] hover:border-emerald-500/55',
    researching: 'border-primary/60 bg-primary/[0.07]',
    available: 'border-primary/35 bg-card hover:border-primary/65 hover:bg-primary/[0.03]',
    locked: 'border-border bg-card/75 hover:border-muted-foreground/40',
    infinite: 'border-sky-500/30 bg-sky-500/[0.04] hover:border-sky-500/60 hover:bg-sky-500/[0.07]',
    'infinite-locked': 'border-dashed border-border bg-card/60 hover:border-muted-foreground/40'
  }

  const SELECTED_CLASS = 'border-primary/70 bg-primary/[0.08] ring-1 ring-primary/50 shadow-lg shadow-primary/10'

  /** 无限研究未解锁时沿用普通锁定节点的灰色六边形 */
  const hexClass = computed(() => (props.state === 'infinite-locked' ? 'tech-node--locked' : `tech-node--${props.state}`))

  const rootClass = computed(() => [
    hexClass.value,
    props.selected ? SELECTED_CLASS : STATE_CLASS[props.state],
    props.dimmed ? 'opacity-30 saturate-0' : ''
  ])
</script>

<style scoped>
  .tech-node {
    --tech-done: oklch(0.68 0.15 160);
    --tech-sky: oklch(0.66 0.14 235);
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

  .tech-node--infinite .tech-hex {
    color: var(--tech-sky);
  }

  .tech-node--infinite .tech-hex__inner {
    color: var(--tech-sky);
    background: color-mix(in oklab, var(--tech-sky) 12%, var(--card));
  }

  @media (prefers-reduced-motion: reduce) {
    .tech-node .animate-pulse {
      animation: none !important;
    }
  }
</style>
