<template>
  <ProgressRoot
    data-slot="progress"
    v-bind="delegatedProps"
    :class="cn('relative h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-3)]', props.class)"
  >
    <ProgressIndicator
      data-slot="progress-indicator"
      class="h-full w-full flex-1 bg-[var(--accent)]"
      :class="props.live ? 'transition-none' : 'transition-[transform] duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)]'"
      :style="`transform: translate3d(-${100 - (props.modelValue ?? 0)}%, 0, 0);`"
    />
  </ProgressRoot>
</template>

<script setup lang="ts">
  import type { ProgressRootProps } from 'reka-ui'
  import type { HTMLAttributes } from 'vue'
  import { reactiveOmit } from '@vueuse/core'
  import { ProgressIndicator, ProgressRoot } from 'reka-ui'
  import { cn } from '@/lib/utils'

  const props = withDefaults(defineProps<ProgressRootProps & { class?: HTMLAttributes['class']; live?: boolean }>(), {
    modelValue: 0
  })

  const delegatedProps = reactiveOmit(props, 'class', 'live')
</script>
