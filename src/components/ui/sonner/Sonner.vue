<template>
  <Sonner
    :class="cn('toaster group', props.class)"
    :style="{
      '--normal-bg': 'var(--pop-bg)',
      '--normal-text': 'var(--popover-foreground)',
      '--normal-border': 'var(--border)',
      '--border-radius': 'var(--radius)'
    }"
    v-bind="props"
  >
    <template #success-icon>
      <CircleCheckIcon class="size-4" />
    </template>
    <template #info-icon>
      <InfoIcon class="size-4" />
    </template>
    <template #warning-icon>
      <TriangleAlertIcon class="size-4" />
    </template>
    <template #error-icon>
      <OctagonXIcon class="size-4" />
    </template>
    <template #loading-icon>
      <div>
        <Loader2Icon class="size-4 animate-spin" />
      </div>
    </template>
    <template #close-icon>
      <XIcon class="size-4" />
    </template>
  </Sonner>
</template>

<script lang="ts" setup>
  import type { ToasterProps } from 'vue-sonner'
  import { CircleCheckIcon, InfoIcon, Loader2Icon, OctagonXIcon, TriangleAlertIcon, XIcon } from 'lucide-vue-next'
  import { Toaster as Sonner } from 'vue-sonner'
  import { cn } from '@/lib/utils'
  import 'vue-sonner/style.css'

  const props = defineProps<ToasterProps>()
</script>

<style>
  [data-sonner-toast][data-styled='true'] {
    -webkit-backdrop-filter: var(--pop-blur);
    backdrop-filter: var(--pop-blur);
  }

  [data-sonner-toast][data-styled='true'] [data-description] {
    color: var(--text-2);
  }
</style>
