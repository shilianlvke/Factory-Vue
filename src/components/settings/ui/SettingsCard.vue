<template>
  <section class="sw-card">
    <header v-if="title || $slots.head || $slots.action" class="sw-card-head">
      <slot name="head">
        <div class="sw-card-head-text">
          <h3>{{ title }}</h3>
          <p v-if="hint">{{ hint }}</p>
        </div>
      </slot>
      <div v-if="$slots.action" class="sw-card-action">
        <slot name="action" />
      </div>
    </header>
    <slot />
  </section>
</template>

<script setup lang="ts">
  withDefaults(defineProps<{
    title?: string
    hint?: string
  }>(), {
    title: '',
    hint: ''
  })
</script>
