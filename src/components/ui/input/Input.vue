<template>
  <input
    v-model="modelValue"
    data-slot="input"
    :class="
      cn(
        'h-8 w-full min-w-0 rounded-[var(--r-ctl)] border border-[var(--line)] bg-[var(--surface-2)] px-2.5 text-xs text-[var(--text-1)] transition-colors outline-none',
        'placeholder:text-[var(--text-3)] selection:bg-[var(--accent-soft)] selection:text-[var(--text-1)]',
        'hover:border-[var(--line-strong)] focus:border-[var(--focus)] focus-visible:outline-none',
        'file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-[var(--text-2)]',
        'disabled:pointer-events-none disabled:cursor-not-allowed disabled:border-[var(--line)] disabled:bg-[var(--surface-3)] disabled:text-[var(--text-2)] disabled:opacity-100',
        'aria-invalid:border-[var(--danger)]',
        props.class
      )
    "
  />
</template>

<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { useVModel } from '@vueuse/core'
import { cn } from '@/lib/utils'

const props = defineProps<{
  defaultValue?: string | number
  modelValue?: string | number
  class?: HTMLAttributes['class']
}>()

const emits = defineEmits<{
  (e: 'update:modelValue', payload: string | number): void
}>()

const modelValue = useVModel(props, 'modelValue', emits, {
  passive: true,
  defaultValue: props.defaultValue
})
</script>

