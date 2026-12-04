<template>
  <div ref="root" class="sw-select">
    <button
      ref="trigger"
      type="button"
      class="sw-select-btn"
      role="combobox"
      aria-haspopup="listbox"
      :aria-expanded="open"
      :aria-label="label"
      :disabled="disabled"
      @click="toggle"
      @keydown.down.prevent="onTriggerArrow(1)"
      @keydown.up.prevent="onTriggerArrow(-1)"
    >
      <span class="sw-select-value">{{ currentLabel }}</span>
      <ChevronDown class="caret" aria-hidden="true" />
    </button>
    <Teleport to="body">
      <Transition name="sw-pop">
        <div
          v-if="open"
          ref="menuEl"
          class="sw-select-menu"
          role="listbox"
          tabindex="-1"
          :aria-label="label"
          :aria-activedescendant="activeIndex >= 0 ? optionId(activeIndex) : undefined"
          :style="menuStyle"
          @keydown="onMenuKeydown"
        >
          <button
            v-for="(option, index) in options"
            :id="optionId(index)"
            :key="option.value"
            type="button"
            class="sw-select-opt"
            :class="{ 'is-active': index === activeIndex }"
            role="option"
            :aria-selected="option.value === modelValue"
            @mouseenter="activeIndex = index"
            @click="pick(option.value)"
          >
            <span>{{ option.label }}</span>
            <Check v-if="option.value === modelValue" class="check" aria-hidden="true" />
          </button>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
  import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
  import { Check, ChevronDown } from 'lucide-vue-next'
  import { popSettingsOverlay, pushSettingsOverlay } from './settingsLayers'

  export interface SelectOption {
    value: string
    label: string
  }

  const props = withDefaults(defineProps<{
    modelValue: string
    options: SelectOption[]
    label: string
    disabled?: boolean
    minWidth?: number
  }>(), {
    disabled: false,
    minWidth: 0
  })

  const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()

  let selectSeq = 0
  const uid = `sw-select-${++selectSeq}-${Math.random().toString(36).slice(2, 7)}`

  const root = ref<HTMLElement | null>(null)
  const trigger = ref<HTMLButtonElement | null>(null)
  const menuEl = ref<HTMLElement | null>(null)
  const open = ref(false)
  const activeIndex = ref(0)
  const menuStyle = ref<Record<string, string>>({})
  let pushedOverlay = false

  const currentLabel = computed(() => props.options.find(option => option.value === props.modelValue)?.label
    ?? props.options[0]?.label
    ?? '')

  function optionId(index: number): string {
    return `${uid}-${index}`
  }

  function toggle(): void {
    if (props.disabled) return
    if (open.value) close(true)
    else void openMenu()
  }

  async function openMenu(): Promise<void> {
    if (props.disabled || open.value) return
    open.value = true
    const index = props.options.findIndex(option => option.value === props.modelValue)
    activeIndex.value = index >= 0 ? index : 0
    await nextTick()
    place()
    menuEl.value?.focus()
  }

  function close(refocus = false): void {
    if (!open.value) return
    open.value = false
    if (refocus) trigger.value?.focus()
  }

  function pick(value: string): void {
    emit('update:modelValue', value)
    close(true)
  }

  function place(): void {
    const el = trigger.value
    if (!el) return
    const rect = el.getBoundingClientRect()
    const margin = 8
    const width = Math.max(Math.min(rect.width, window.innerWidth - margin * 2), Math.min(props.minWidth, window.innerWidth - margin * 2))
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin))
    const below = window.innerHeight - rect.bottom - margin
    const above = rect.top - margin
    const openUp = below < 168 && above > below
    const maxHeight = Math.max(96, Math.min(280, openUp ? above : below))
    menuStyle.value = {
      left: `${left}px`,
      width: `${width}px`,
      maxHeight: `${maxHeight}px`,
      ...(openUp ? { bottom: `${window.innerHeight - rect.top + 4}px` } : { top: `${rect.bottom + 4}px` })
    }
  }

  function onDocPointer(event: PointerEvent): void {
    const target = event.target as Node | null
    if (!target) return
    if (root.value?.contains(target) || menuEl.value?.contains(target)) return
    close(false)
  }

  async function scrollActive(): Promise<void> {
    await nextTick()
    menuEl.value?.querySelectorAll<HTMLElement>('.sw-select-opt').item(activeIndex.value)?.scrollIntoView({ block: 'nearest' })
  }

  function move(delta: number): void {
    const total = props.options.length
    if (!total) return
    activeIndex.value = (activeIndex.value + delta + total) % total
    void scrollActive()
  }

  async function onTriggerArrow(direction: number): Promise<void> {
    await openMenu()
    if (!open.value) return
    activeIndex.value = direction > 0 ? 0 : Math.max(0, props.options.length - 1)
    menuEl.value?.focus()
    void scrollActive()
  }

  function onMenuKeydown(event: KeyboardEvent): void {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        move(1)
        break
      case 'ArrowUp':
        event.preventDefault()
        move(-1)
        break
      case 'Home':
        event.preventDefault()
        activeIndex.value = 0
        void scrollActive()
        break
      case 'End':
        event.preventDefault()
        activeIndex.value = Math.max(0, props.options.length - 1)
        void scrollActive()
        break
      case 'Enter':
      case ' ': {
        event.preventDefault()
        const option = props.options[activeIndex.value]
        if (option) pick(option.value)
        break
      }
      case 'Escape':
        event.preventDefault()
        event.stopPropagation()
        close(true)
        break
      case 'Tab':
        close(true)
        break
      default:
        break
    }
  }

  watch(open, value => {
    if (value) {
      if (!pushedOverlay) {
        pushSettingsOverlay()
        pushedOverlay = true
      }
      document.addEventListener('pointerdown', onDocPointer, true)
      window.addEventListener('resize', place)
      window.addEventListener('scroll', place, true)
      return
    }
    if (pushedOverlay) {
      popSettingsOverlay()
      pushedOverlay = false
    }
    document.removeEventListener('pointerdown', onDocPointer, true)
    window.removeEventListener('resize', place)
    window.removeEventListener('scroll', place, true)
  })

  onBeforeUnmount(() => {
    if (pushedOverlay) {
      popSettingsOverlay()
      pushedOverlay = false
    }
    document.removeEventListener('pointerdown', onDocPointer, true)
    window.removeEventListener('resize', place)
    window.removeEventListener('scroll', place, true)
  })
</script>
