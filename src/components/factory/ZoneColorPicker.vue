<template>
  <div class="flex flex-wrap items-center gap-1.5">
    <button
      v-for="item in ZONE_COLORS"
      :key="item.id"
      type="button"
      class="size-7 rounded-md border-2 transition-transform hover:scale-105"
      :class="color === item.color ? 'border-foreground' : 'border-transparent'"
      :style="{ backgroundColor: item.color }"
      :title="item.name"
      :aria-label="item.name"
      :aria-pressed="color === item.color"
      @click="color = item.color"
    />
    <label class="relative grid size-7 cursor-pointer place-items-center rounded-md border hover:bg-accent" :style="{ color }" title="自定义颜色">
      <Palette class="size-4" />
      <input v-model="color" type="color" class="absolute inset-0 size-full cursor-pointer opacity-0" aria-label="自定义颜色" />
    </label>
  </div>
</template>

<script setup lang="ts">
  import { Palette } from 'lucide-vue-next'
  import { ZONE_COLORS } from '@/config/legacyGameConfig'

  const color = defineModel<string>({ required: true })
</script>
