<template>
  <div data-slot="card" :class="cn('flex flex-col gap-6 rounded-[var(--r-card)] border border-[var(--line)] bg-[var(--surface-2)] py-6 text-[var(--text-1)]', props.class)">
    <slot />
  </div>
</template>

<script setup lang="ts">
  import type { HTMLAttributes } from 'vue'
  import { cn } from '@/lib/utils'

  const props = defineProps<{
    class?: HTMLAttributes['class']
  }>()
</script>
