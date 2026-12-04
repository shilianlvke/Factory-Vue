<template>
  <div class="sw-seg" role="group" :aria-label="label">
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      :aria-pressed="modelValue === option.value"
      :disabled="disabled"
      @click="emit('update:modelValue', option.value)"
    >
      {{ option.label }}
    </button>
  </div>
</template>

<script setup lang="ts">
  export interface SegOption {
    value: string
    label: string
  }

  withDefaults(defineProps<{
    modelValue: string
    options: SegOption[]
    label: string
    disabled?: boolean
  }>(), {
    disabled: false
  })

  const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()
</script>
