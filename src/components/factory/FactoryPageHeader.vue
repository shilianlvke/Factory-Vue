<template>
  <header class="app-page-head">
    <div class="ph-ic"><component :is="icon" /></div>
    <div class="ph-tt min-w-0">
      <h1 :title="description">{{ title }}</h1>
      <div v-if="description" class="ph-sub" :title="description">{{ description }}</div>
    </div>
    <div v-if="$slots.badges" class="ph-badges">
      <slot name="badges" />
    </div>
    <div class="ph-acts">
      <slot name="stats" />
      <slot name="actions" />
    </div>
  </header>
</template>

<script setup lang="ts">
  import type { Component } from 'vue'

  defineProps<{
    title: string
    description?: string
    icon: Component
    /** 兼容旧调用；标题卡现在统一为紧凑单行 */
    compact?: boolean
  }>()
</script>
