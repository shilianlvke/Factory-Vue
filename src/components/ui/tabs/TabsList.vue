<template>
  <TabsListRoot
    data-slot="tabs-list"
    v-bind="delegatedProps"
    :class="
      cn(
        'inline-flex w-fit items-center justify-center gap-0.5 rounded-[var(--r-card)] border border-[var(--line)] bg-[var(--surface-3)] p-[3px] text-[var(--text-2)]',
        tabCount && tabCount > 3 ? (tabCount > 6 ? 'h-[85px] sm:h-8' : 'h-[65px] sm:h-8') : 'h-8',
        props.class
      )
    "
  >
    <slot />
  </TabsListRoot>
</template>

<script setup lang="ts">
  import type { TabsListProps } from 'reka-ui'
  import type { HTMLAttributes } from 'vue'
  import { reactiveOmit } from '@vueuse/core'
  import { TabsList as TabsListRoot } from 'reka-ui'
  import { cn } from '@/lib/utils'

  const props = defineProps<TabsListProps & { class?: HTMLAttributes['class']; tabCount?: number }>()

  const delegatedProps = reactiveOmit(props, 'class', 'tabCount')
</script>
