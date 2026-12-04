<template>
  <div class="sw-number">
    <input
      class="sw-field"
      type="number"
      :value="modelValue"
      :min="min"
      :max="max"
      :step="step"
      :disabled="disabled"
      :aria-label="label"
      @change="onChange"
    />
    <span v-if="suffix" class="sw-number-unit">{{ suffix }}</span>
  </div>
</template>

<script setup lang="ts">
  withDefaults(defineProps<{
    modelValue: number
    label: string
    min?: number
    max?: number
    step?: number
    suffix?: string
    disabled?: boolean
  }>(), {
    min: undefined,
    max: undefined,
    step: 1,
    suffix: '',
    disabled: false
  })

  const emit = defineEmits<{ (e: 'update:modelValue', value: number): void }>()

  function onChange(event: Event): void {
    emit('update:modelValue', Number((event.target as HTMLInputElement).value))
  }
</script>
