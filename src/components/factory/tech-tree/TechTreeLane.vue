<template>
  <div class="flex h-full w-full flex-col rounded-2xl bg-muted/15">
    <div class="flex h-[58px] shrink-0 flex-col justify-center gap-1 px-2.5">
      <div class="flex items-center justify-between gap-1">
        <span class="flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
          <InfinityIcon v-if="infinite" class="h-3 w-3 text-[var(--info)]" />
          {{ label }}
        </span>
        <span class="text-[10px] tabular-nums text-muted-foreground">{{ count }} 项</span>
      </div>
      <div class="flex flex-wrap items-center gap-1">
        <FactoryIcon v-for="pack in packs" :key="pack" :id="pack" size="xs" :title="MATERIALS[pack]?.name ?? pack" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
  import { Infinity as InfinityIcon } from 'lucide-vue-next'
  import FactoryIcon from '@/components/factory/FactoryIcon.vue'
  import { MATERIALS } from '@/config/factory/materials'
  import type { MaterialId } from '@/types/factory'

  withDefaults(
    defineProps<{
      label: string
      count: number
      packs: MaterialId[]
      infinite?: boolean
    }>(),
    { infinite: false }
  )
</script>
