<template>
  <Teleport to="body">
    <Transition name="sw-dlg">
      <div v-if="open" class="sw-dlg-layer" @click.self="close">
        <section
          ref="panel"
          class="sw-dlg"
          :class="`is-${size}`"
          role="dialog"
          aria-modal="true"
          :aria-label="title"
          :aria-describedby="description ? descId : undefined"
          tabindex="-1"
          @keydown="onKeydown"
        >
          <header class="sw-dlg-head">
            <h3>{{ title }}</h3>
            <button type="button" class="sw-dlg-x" aria-label="关闭" @click="close">
              <X />
            </button>
          </header>
          <p v-if="description" :id="descId" class="sw-dlg-desc">{{ description }}</p>
          <div class="sw-dlg-body">
            <slot />
          </div>
          <footer v-if="$slots.footer" class="sw-dlg-foot">
            <slot name="footer" />
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
  import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
  import { X } from 'lucide-vue-next'
  import { popSettingsOverlay, pushSettingsOverlay } from './settingsLayers'

  let dialogSeq = 0
  const descId = `sw-dlg-desc-${++dialogSeq}-${Math.random().toString(36).slice(2, 7)}`

  const props = withDefaults(defineProps<{
    open: boolean
    title: string
    description?: string
    size?: 'sm' | 'md' | 'lg'
  }>(), {
    description: '',
    size: 'md'
  })

  const emit = defineEmits<{ (e: 'update:open', value: boolean): void }>()

  defineSlots<{
    default?: () => unknown
    footer?: () => unknown
  }>()

  const panel = ref<HTMLElement | null>(null)
  let lastFocus: HTMLElement | null = null
  let pushedOverlay = false

  function close(): void {
    emit('update:open', false)
  }

  function focusables(): HTMLElement[] {
    const root = panel.value
    if (!root) return []
    return Array.from(root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
    )).filter(el => el.offsetParent !== null)
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
      return
    }
    if (event.key !== 'Tab') return
    const list = focusables()
    if (!list.length) {
      event.preventDefault()
      panel.value?.focus()
      return
    }
    const first = list[0]!
    const last = list[list.length - 1]!
    const active = document.activeElement
    if (event.shiftKey && (active === first || active === panel.value)) {
      event.preventDefault()
      last.focus()
      return
    }
    if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  watch(() => props.open, async (value, previous) => {
    if (value) {
      lastFocus = document.activeElement as HTMLElement | null
      if (!pushedOverlay) {
        pushSettingsOverlay()
        pushedOverlay = true
      }
      await nextTick()
      const firstField = panel.value?.querySelector<HTMLElement>('input, textarea, select')
      ;(firstField ?? panel.value)?.focus()
      return
    }
    if (previous) {
      if (pushedOverlay) {
        popSettingsOverlay()
        pushedOverlay = false
      }
      lastFocus?.focus?.()
      lastFocus = null
    }
  }, { immediate: true })

  onBeforeUnmount(() => {
    if (pushedOverlay) {
      popSettingsOverlay()
      pushedOverlay = false
    }
  })
</script>
