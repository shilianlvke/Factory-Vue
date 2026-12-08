<template>
  <TabsTriggerRoot
    data-slot="tabs-trigger"
    :class="
      cn(
        'inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-[var(--r-ctl)] border border-transparent px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors',
        'text-[var(--text-3)] hover:bg-[var(--hover)] hover:text-[var(--text-1)]',
        // 标签页当前项：面底 + 描边，不使用强调实心（12.4）
        'data-[state=active]:border-[var(--line)] data-[state=active]:bg-[var(--surface-solid)] data-[state=active]:text-[var(--text-1)] data-[state=active]:shadow-sm',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)]',
        'disabled:pointer-events-none disabled:text-[var(--text-3)] disabled:opacity-100',
        '[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*=\'size-\'])]:size-4',
        props.class
      )
    "
    v-bind="forwardedProps"
  >
    <slot />
  </TabsTriggerRoot>
</template>

<script setup lang="ts">
  import type { TabsTriggerProps } from 'reka-ui'
  import type { HTMLAttributes } from 'vue'
  import { reactiveOmit } from '@vueuse/core'
  import { TabsTrigger as TabsTriggerRoot, useForwardProps } from 'reka-ui'
  import { cn } from '@/lib/utils'

  const props = defineProps<TabsTriggerProps & { class?: HTMLAttributes['class'] }>()

  const delegatedProps = reactiveOmit(props, 'class')

  const forwardedProps = useForwardProps(delegatedProps)
</script>
