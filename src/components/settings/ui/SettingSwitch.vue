<template>
  <button
    type="button"
    class="sw-switch"
    role="switch"
    :aria-checked="modelValue"
    :aria-label="label"
    :disabled="disabled"
    @click="toggle"
  >
    <span class="sw-switch-knob" aria-hidden="true" />
  </button>
</template>

<script setup lang="ts">
  const props = withDefaults(defineProps<{
    modelValue: boolean
    label: string
    disabled?: boolean
  }>(), {
    disabled: false
  })

  const emit = defineEmits<{ (e: 'update:modelValue', value: boolean): void }>()

  function toggle(): void {
    if (props.disabled) return
    emit('update:modelValue', !props.modelValue)
  }
</script>
