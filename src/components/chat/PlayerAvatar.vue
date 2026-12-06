<template>
  <span
    class="relative flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold text-primary-foreground"
    :style="fallbackStyle"
  >
    <img
      v-if="showImage"
      class="absolute inset-0 h-full w-full object-cover"
      :src="avatarUrl"
      alt=""
      draggable="false"
      @error="imageFailed = true"
    />
    <template v-else>{{ initial }}</template>
  </span>
</template>

<script setup lang="ts">
  import { computed, ref, watch } from 'vue'

  const props = withDefaults(
    defineProps<{
      id: string
      name: string
      avatarUrl?: string
    }>(),
    {
      avatarUrl: ''
    }
  )

  const imageFailed = ref(false)

  watch(
    () => props.avatarUrl,
    () => {
      imageFailed.value = false
    }
  )

  const showImage = computed(() => !!props.avatarUrl && !imageFailed.value)

  const initial = computed(() => (props.name.trim().slice(0, 2) || '?').toUpperCase())

  const fallbackStyle = computed<Record<string, string>>(() => {
    let hash = 0
    for (const char of props.id) hash = (hash * 31 + char.charCodeAt(0)) % 360
    return { backgroundColor: `hsl(${hash} 55% 36%)` }
  })
</script>
