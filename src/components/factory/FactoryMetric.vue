<template>
  <div class="flex min-w-0 items-center gap-2 rounded-lg border border-border/60 bg-background/55 px-2 py-1.5 backdrop-blur-sm">
    <div v-if="icon" class="flex h-7 w-7 shrink-0 items-center justify-center rounded-md" :class="iconClass">
      <component :is="icon" class="h-3.5 w-3.5" />
    </div>
    <div class="min-w-0">
      <div class="truncate text-[10px] uppercase tracking-wide text-muted-foreground">{{ label }}</div>
      <div class="flex items-baseline gap-1">
        <span class="truncate text-xs font-semibold tabular-nums sm:text-sm">{{ value }}</span>
        <span v-if="hint" class="truncate text-[10px] text-muted-foreground">{{ hint }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
  import { computed, type Component } from 'vue'

  const props = withDefaults(
    defineProps<{
      label: string
      value: string | number
      hint?: string
      icon?: Component
      tone?: 'primary' | 'amber' | 'sky' | 'emerald' | 'muted'
    }>(),
    { tone: 'primary' }
  )

  const iconClass = computed(() => {
    if (props.tone === 'amber') return 'bg-[var(--warn)]/10 text-[var(--warn)]'
    if (props.tone === 'sky') return 'bg-[var(--info)]/10 text-[var(--info)]'
    if (props.tone === 'emerald') return 'bg-[var(--success)]/10 text-[var(--success)]'
    if (props.tone === 'muted') return 'bg-muted text-muted-foreground'
    return 'bg-primary/10 text-primary'
  })
</script>

