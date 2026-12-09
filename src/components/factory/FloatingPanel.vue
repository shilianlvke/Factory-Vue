<template>
  <Teleport to="body">
    <Transition name="factory-float">
      <div
        v-if="open"
        class="factory-float-panel fixed z-50 flex max-h-[calc(100svh-6rem)] flex-col overflow-hidden rounded-xl border border-[var(--line-strong)] bg-card text-foreground shadow-[var(--shadow-pop)]"
        :style="{ width: props.width, height: props.height }"
      >
        <div class="flex h-10 shrink-0 items-center justify-between border-b bg-muted/60 px-3">
          <span class="flex items-center gap-2 text-sm font-medium">
            <component :is="icon" class="h-4 w-4 text-primary" />
            {{ title }}
          </span>
          <Button variant="ghost" size="icon-sm" :title="'关闭'" @click="close(props.id)">
            <X class="h-4 w-4" />
          </Button>
        </div>
        <div v-if="$slots.toolbar" class="shrink-0 border-b px-2 py-1.5">
          <slot name="toolbar" />
        </div>
        <div
          :class="[
            'min-h-0 flex-1',
            props.bodyScroll ? 'overflow-y-auto' : 'overflow-hidden',
            props.flush ? 'p-0' : 'p-3'
          ]"
        >
          <slot :close="() => close(props.id)" />
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
  import { computed, type Component } from 'vue'
  import { X } from 'lucide-vue-next'
  import { Button } from '@/components/ui/button'
  import { useFloatingPanel } from '@/composables/useFloatingPanel'

  const props = withDefaults(
    defineProps<{
      id: string
      title: string
      icon: Component
      /** 面板宽度；图鉴等宽内容可覆盖默认窄栏 */
      width?: string
      /** 固定高度；不传时由内容撑开并受 max-height 限制 */
      height?: string
      /** 内容区是否允许纵向滚动 */
      bodyScroll?: boolean
      /** 内容区去掉默认内边距，由内容自行控制 */
      flush?: boolean
    }>(),
    {
      width: 'min(460px, calc(100vw - 5rem))',
      height: '',
      bodyScroll: true,
      flush: false
    }
  )

  const { activeId, close } = useFloatingPanel()
  const open = computed(() => activeId.value === props.id)
</script>

<style scoped>
  .factory-float-panel {
    right: 64px;
    bottom: calc(var(--status-h) + 16px);
    max-width: calc(100vw - 5rem);
  }

  @media (max-width: 640px) {
    .factory-float-panel {
      right: 8px;
      bottom: calc(56px + var(--status-h) + 8px);
      width: calc(100vw - 16px) !important;
      max-width: calc(100vw - 16px);
      max-height: calc(100svh - 140px);
    }
  }

  .factory-float-enter-active,
  .factory-float-leave-active {
    transition: opacity 0.15s ease, transform 0.15s ease;
  }
  .factory-float-enter-from,
  .factory-float-leave-to {
    opacity: 0;
    transform: translateY(8px) scale(0.98);
  }
</style>
