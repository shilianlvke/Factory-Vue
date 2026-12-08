<template>
  <SelectTrigger
    data-slot="select-trigger"
    :data-size="size"
    v-bind="forwardedProps"
    :class="
      cn(
        // 与 Input 完全同几何：surface-2 底、--line 描边、--r-ctl 圆角；
        // 焦点只改描边色（不叠加 ring），与输入框的豁免策略一致。
        'flex w-full min-w-0 items-center justify-between gap-2 rounded-[var(--r-ctl)] border border-[var(--line)] bg-[var(--surface-2)] px-2.5 text-xs whitespace-nowrap text-[var(--text-1)] outline-none transition-colors',
        'hover:border-[var(--line-strong)]',
        'focus-visible:border-[var(--focus)] focus-visible:ring-0',
        'aria-invalid:border-[var(--danger)]',
        'data-[placeholder]:text-[var(--text-3)]',
        'disabled:cursor-not-allowed disabled:border-[var(--line)] disabled:bg-[var(--surface-3)] disabled:text-[var(--text-2)] disabled:opacity-100',
        'data-[size=default]:h-8 data-[size=sm]:h-7',
        '*:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-2',
        '[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*=\'size-\'])]:size-4 [&_svg]:text-[var(--text-3)]',
        props.class
      )
    "
  >
    <slot />
    <SelectIcon as-child>
      <ChevronDown class="size-4 text-[var(--text-2)]" />
    </SelectIcon>
  </SelectTrigger>
</template>

<script setup lang="ts">
  import type { SelectTriggerProps } from 'reka-ui'
  import type { HTMLAttributes } from 'vue'
  import { reactiveOmit } from '@vueuse/core'
  import { ChevronDown } from 'lucide-vue-next'
  import { SelectIcon, SelectTrigger, useForwardProps } from 'reka-ui'
  import { cn } from '@/lib/utils'

  const props = withDefaults(defineProps<SelectTriggerProps & { class?: HTMLAttributes['class']; size?: 'sm' | 'default' }>(), {
    size: 'default'
  })

  const delegatedProps = reactiveOmit(props, 'class', 'size')
  const forwardedProps = useForwardProps(delegatedProps)
</script>

