<template>
  <Tooltip>
    <TooltipTrigger as-child>
      <Button variant="outline" size="icon" class="relative" aria-label="资源统计" :aria-expanded="open" @click="toggle('statistics')">
        <ChartSpline class="h-4 w-4" />
      </Button>
    </TooltipTrigger>
    <TooltipContent side="left">{{ title || '生产统计' }}</TooltipContent>
  </Tooltip>
  <FactoryStatsDialog v-model:open="open" />
</template>

<script setup lang="ts">
  import { computed } from 'vue'
  import { ChartSpline } from 'lucide-vue-next'
  import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
  import { Button } from '@/components/ui/button'
  import FactoryStatsDialog from '@/components/factory/FactoryStatsDialog.vue'

  import { useFloatingPanel } from '@/composables/useFloatingPanel'

  defineProps<{ title?: string }>()
  const { activeId, toggle, close } = useFloatingPanel()
  const open = computed({
    get: () => activeId.value === 'statistics',
    set: value => { if (!value) close('statistics') }
  })
</script>
