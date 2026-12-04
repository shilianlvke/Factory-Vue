<template>
  <div class="sw-range">
    <input
      type="range"
      :min="min"
      :max="max"
      :step="step"
      :value="modelValue"
      :disabled="disabled"
      :aria-label="label"
      :aria-valuetext="`${modelValue}${suffix}`"
      :style="{ '--fill': fill }"
      @input="onInput"
    />
    <output class="sw-range-value">{{ modelValue }}{{ suffix }}</output>
  </div>
</template>

<script setup lang="ts">
  import { computed } from 'vue'

  const props = withDefaults(defineProps<{
    modelValue: number
    min: number
    max: number
    step?: number
    suffix?: string
    label: string
    disabled?: boolean
  }>(), {
    step: 1,
    suffix: '',
    disabled: false
  })

  const emit = defineEmits<{ (e: 'update:modelValue', value: number): void }>()

  const fill = computed(() => {
    const span = props.max - props.min
    if (!span) return '0%'
    const ratio = Math.min(1, Math.max(0, (props.modelValue - props.min) / span))
    return `${(ratio * 100).toFixed(1)}%`
  })

  function onInput(event: Event): void {
    emit('update:modelValue', Number((event.target as HTMLInputElement).value))
  }
</script>
