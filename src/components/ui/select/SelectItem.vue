<template>
  <SelectItem
    data-slot="select-item"
    v-bind="forwardedProps"
    :class="
      cn(
        'relative flex w-full cursor-default items-center gap-2 rounded-[var(--r-ctl)] py-1.5 pr-8 pl-2 text-xs outline-hidden select-none',
        // 悬停/键盘高亮=中性 --hover，选中=中性 --selection-bg + 强调左标，与壳层导航同语义
        'data-[highlighted]:bg-[var(--hover)] data-[highlighted]:text-[var(--text-1)]',
        'data-[state=checked]:bg-[var(--selection-bg)] data-[state=checked]:text-[var(--text-1)]',
        // 选中项再悬停时用更深的选中底，保证两种状态叠加仍可辨识
        'data-[state=checked]:data-[highlighted]:bg-[var(--selection-bg-hover)]',
        // 选中项左侧 2px 强调标，与列表选中态一致（12.4）
        'before:absolute before:inset-y-1 before:left-0 before:w-0.5 before:rounded-full before:bg-[var(--accent)] before:opacity-0 data-[state=checked]:before:opacity-100',
        'data-disabled:pointer-events-none data-disabled:text-[var(--text-3)] data-disabled:opacity-100',
        '[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*=\'size-\'])]:size-4',
        '*:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2',
        props.class
      )
    "
  >
    <span class="pointer-events-none absolute right-2 flex size-3.5 items-center justify-center">
      <SelectItemIndicator>
        <slot name="indicator-icon">
          <Check class="size-4 text-[var(--accent-ink)]" />
        </slot>
      </SelectItemIndicator>
    </span>

    <SelectItemText>
      <slot />
    </SelectItemText>
  </SelectItem>
</template>

<script setup lang="ts">
  import type { SelectItemProps } from 'reka-ui'
  import type { HTMLAttributes } from 'vue'
  import { reactiveOmit } from '@vueuse/core'
  import { Check } from 'lucide-vue-next'
  import { SelectItem, SelectItemIndicator, SelectItemText, useForwardProps } from 'reka-ui'
  import { cn } from '@/lib/utils'

  const props = defineProps<SelectItemProps & { class?: HTMLAttributes['class'] }>()

  const delegatedProps = reactiveOmit(props, 'class')

  const forwardedProps = useForwardProps(delegatedProps)
</script>
