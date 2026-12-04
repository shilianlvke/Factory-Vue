<template>
  <button
    type="button"
    class="sw-btn"
    :class="{ primary: variant === 'primary', danger: variant === 'danger', ghost: variant === 'ghost', sm: size === 'sm', icon: size === 'icon' }"
    :disabled="disabled"
  >
    <slot />
  </button>
</template>

<script setup lang="ts">
  withDefaults(defineProps<{
    variant?: 'default' | 'primary' | 'danger' | 'ghost'
    size?: 'md' | 'sm' | 'icon'
    disabled?: boolean
  }>(), {
    variant: 'default',
    size: 'md',
    disabled: false
  })
</script>
