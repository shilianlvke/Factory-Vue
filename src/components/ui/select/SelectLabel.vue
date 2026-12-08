<template>
  <SelectLabel data-slot="select-label" :class="cn('px-2 py-1.5 text-2xs font-medium text-[var(--text-3)]', props.class)">
    <slot />
  </SelectLabel>
</template>

<script setup lang="ts">
  import type { SelectLabelProps } from 'reka-ui'
  import type { HTMLAttributes } from 'vue'
  import { SelectLabel } from 'reka-ui'
  import { cn } from '@/lib/utils'

  const props = defineProps<SelectLabelProps & { class?: HTMLAttributes['class'] }>()
</script>
