<template>
  <div class="sw-row" :class="{ 'is-changed': dirty, 'is-disabled': disabled }">
    <div class="sw-row-main">
      <div class="sw-row-title">
        <span>{{ title }}</span>
        <span class="sw-dot" aria-hidden="true" />
      </div>
      <p v-if="desc" class="sw-row-desc">{{ desc }}</p>
      <slot name="below" />
    </div>
    <div class="sw-row-ctl">
      <slot />
    </div>
  </div>
</template>

<script setup lang="ts">
  withDefaults(defineProps<{
    title: string
    desc?: string
    dirty?: boolean
    disabled?: boolean
  }>(), {
    desc: '',
    dirty: false,
    disabled: false
  })
</script>
