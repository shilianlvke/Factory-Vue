<template>
  <Teleport to="body">
    <template v-if="visible && currentStep">
      <!-- 视觉蒙层：圆角挖洞，不接收事件 -->
      <svg
        class="pointer-events-none fixed inset-0 z-[95]"
        :width="viewport.w"
        :height="viewport.h"
        aria-hidden="true"
      >
        <defs>
          <mask
            id="guide-spotlight-mask"
            maskUnits="userSpaceOnUse"
            x="0"
            y="0"
            :width="viewport.w"
            :height="viewport.h"
          >
            <rect x="0" y="0" :width="viewport.w" :height="viewport.h" fill="white" />
            <rect
              v-if="hole"
              :x="hole.x"
              :y="hole.y"
              :width="hole.width"
              :height="hole.height"
              :rx="holeRadius"
              fill="black"
            />
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          :width="viewport.w"
          :height="viewport.h"
          fill="rgba(0, 0, 0, 0.62)"
          mask="url(#guide-spotlight-mask)"
        />
      </svg>

      <!-- 命中层：只有洞口四周拦截点击，洞口本身点击穿透 -->
      <template v-if="hole && isInteractive">
        <div class="fixed z-[95]" :style="blockerTop" aria-hidden="true" />
        <div class="fixed z-[95]" :style="blockerBottom" aria-hidden="true" />
        <div class="fixed z-[95]" :style="blockerLeft" aria-hidden="true" />
        <div class="fixed z-[95]" :style="blockerRight" aria-hidden="true" />
      </template>
      <div v-else class="fixed inset-0 z-[95]" aria-hidden="true" />

      <!-- 高亮描边 -->
      <div
        v-if="hole"
        class="pointer-events-none fixed z-[96] rounded-xl border-2 border-primary"
        :style="ringStyle"
        aria-hidden="true"
      />

      <!-- 引导卡片 -->
      <div
        ref="cardRef"
        class="guide-card fixed z-[97] w-[min(340px,calc(100vw-24px))] max-h-[calc(100svh-24px)] overflow-y-auto overscroll-contain rounded-xl border bg-card p-4 text-card-foreground shadow-2xl outline-none transition-opacity duration-150"
        :class="positioned ? 'opacity-100' : 'opacity-0'"
        :style="cardStyle"
        role="dialog"
        :aria-modal="isCenterStep"
        :aria-labelledby="titleId"
        tabindex="-1"
      >
        <div class="flex items-start gap-2">
          <div class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-primary/15 bg-primary/10 text-primary">
            <Compass class="h-4 w-4" />
          </div>
          <div class="min-w-0 flex-1">
            <div class="text-3xs uppercase tracking-wider text-muted-foreground">{{ progressText }}</div>
            <h3 :id="titleId" class="mt-0.5 text-sm font-semibold leading-snug">
              {{ t(stepTitleKey) }}
            </h3>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            class="-mr-1 -mt-1 h-6 w-6 shrink-0 text-muted-foreground"
            :aria-label="t('guide.skip')"
            @click="skipGuide"
          >
            <X class="h-3.5 w-3.5" />
          </Button>
        </div>

        <p class="mt-2 text-xs leading-relaxed text-muted-foreground">
          {{ t(stepContentKey) }}
        </p>
        <p v-if="stepTipKey" class="mt-1.5 text-2xs leading-snug text-[var(--text-2)]">
          {{ t(stepTipKey) }}
        </p>

        <div class="mt-3 h-1 overflow-hidden rounded-full bg-muted">
          <div class="h-full rounded-full bg-primary transition-all duration-200" :style="{ width: `${progressPercent}%` }" />
        </div>

        <div class="mt-3 flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            class="h-7 px-2 text-2xs text-muted-foreground"
            @click="skipGuide"
          >
            {{ t('guide.skip') }}
          </Button>
          <div class="ml-auto flex items-center gap-1.5">
            <Button
              v-if="stepIndex > 0"
              variant="outline"
              size="sm"
              class="h-7 px-2 text-2xs"
              @click="prevStep"
            >
              {{ t('guide.prev') }}
            </Button>
            <template v-if="isLastStep">
              <Button variant="outline" size="sm" class="h-7 px-2 text-2xs" @click="completeGuide">
                {{ t('guide.complete') }}
              </Button>
              <Button size="sm" class="h-7 px-3 text-2xs" @click="finishPrimary">
                {{ t(primaryLabelKey) }}
              </Button>
            </template>
            <Button v-else size="sm" class="h-7 px-3 text-2xs" @click="nextStep">
              {{ nextLabel }}
            </Button>
          </div>
        </div>
      </div>
    </template>

    <!-- 断点/路由中断后的继续入口 -->
    <div
      v-if="showGuideChip"
      class="guide-toolbar fixed bottom-4 left-4 z-[97] flex items-center gap-1 rounded-full border bg-card px-1.5 py-1 text-card-foreground shadow-lg"
    >
      <button type="button" class="flex items-center gap-1.5 rounded-full px-1.5 py-0.5 text-xs hover:bg-muted" @click="handleChipAction">
        <Compass class="h-3.5 w-3.5 text-primary" />
        <span>{{ chipLabel }}</span>
      </button>
      <button
        type="button"
        class="rounded-full p-1 text-muted-foreground hover:bg-muted"
        :aria-label="t('guide.skip')"
        @click="resumeHidden = true"
      >
        <X class="h-3 w-3" />
      </button>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
  import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type CSSProperties } from 'vue'
  import { useRoute } from 'vue-router'
  import { X, Compass } from 'lucide-vue-next'
  import { Button } from '@/components/ui/button'
  import { useGuide } from '@/composables/useGuide'
  import { useFloatingPanel } from '@/composables/useFloatingPanel'
  import { useI18n } from '@/composables/useI18n'
  import { useGameStore } from '@/stores/gameStore'
  import { useUiStore } from '@/stores/uiStore'
  import { GUIDE_STEPS, type GuideStep } from '@/config/guide'
  import { guideRequest } from '@/composables/guideActivity'

  interface Hole {
    x: number
    y: number
    width: number
    height: number
  }

  const {
    isGuideRunning,
    currentStep,
    stepIndex,
    stepNumber,
    totalSteps,
    runningStepNumber,
    hasRunningRecord,
    hasGuideRecord,
    readGuideRecord,
    refreshRecord,
    canAutoStart,
    startGuide,
    resumeGuide,
    abortGuide,
    nextStep,
    prevStep,
    skipGuide,
    completeGuide,
    finishPrimary
  } = useGuide()

  const route = useRoute()
  const ui = useUiStore()
  const gameStore = useGameStore()
  const { activeId: floatingPanelId } = useFloatingPanel()
  const { t } = useI18n()

  const step = currentStep
  const titleId = 'guide-step-title'
  const cardRef = ref<HTMLElement | null>(null)

  const viewport = ref({ w: window.innerWidth, h: window.innerHeight })
  const hole = ref<Hole | null>(null)
  const cardStyle = ref<CSSProperties>({ left: '-9999px', top: '0px' })
  const positioned = ref(false)
  const dialogOpen = ref(false)
  const resumeHidden = ref(false)
  const routeChipVisible = ref(false)
  const isMobile = ref(false)
  const reducedMotion = ref(false)

  const isLastStep = computed(() => step.value?.id === 'finish')
  const isCenterStep = computed(() => !step.value?.target)
  const isInteractive = computed(() => step.value?.interactive !== false && !isCenterStep.value)
  const holeRadius = computed(() => step.value?.radius ?? 12)
  const progressText = computed(() => t('guide.progress', { current: stepNumber.value, total: totalSteps }))
  const progressPercent = computed(() => Math.min(100, (stepNumber.value / totalSteps) * 100))
  const stepTitleKey = computed(() => {
    if (isMobile.value && step.value?.id === 'nav') return 'guide.nav.mobileTitle'
    return step.value?.titleKey ?? ''
  })
  const stepContentKey = computed(() => {
    if (isMobile.value && step.value?.id === 'nav') return 'guide.nav.mobileContent'
    return step.value?.contentKey ?? ''
  })
  const stepTipKey = computed(() => step.value?.tipKey)
  const primaryLabelKey = computed(() => step.value?.primaryKey ?? 'guide.complete')
  const nextLabel = computed(() => (step.value?.id === 'welcome' ? t('guide.start') : t('guide.next')))

  const routeMismatch = computed(() => {
    const current = step.value
    return !!current?.route && route.path !== current.route
  })
  const blockedByUi = computed(
    () => dialogOpen.value || floatingPanelId.value !== null || (ui.drawerOpen && ui.mqState.drawer)
  )
  const visible = computed(
    () => route.path !== '/' && isGuideRunning.value && !blockedByUi.value && !routeMismatch.value
  )

  const showResumeChip = computed(() => {
    if (resumeHidden.value) return false
    if (route.path === '/') return false
    if (ui.drawerOpen && ui.mqState.drawer) return false
    if (isGuideRunning.value) return routeChipVisible.value
    return hasRunningRecord.value
  })

  const showStartChip = computed(() => {
    if (resumeHidden.value) return false
    if (route.path === '/' || route.path === '/overview') return false
    if (ui.drawerOpen && ui.mqState.drawer) return false
    if (!gameStore.player.privacyAgreed) return false
    return !isGuideRunning.value && !hasGuideRecord.value
  })

  const showGuideChip = computed(() => showResumeChip.value || showStartChip.value)
  const chipLabel = computed(() =>
    isGuideRunning.value || hasRunningRecord.value
      ? t('guide.resumeWithStep', { current: isGuideRunning.value ? stepNumber.value : runningStepNumber.value })
      : t('guide.startChip')
  )

  const blockerTop = computed<CSSProperties>(() => ({
    left: '0px',
    top: '0px',
    width: '100vw',
    height: `${Math.max(0, hole.value?.y ?? 0)}px`
  }))
  const blockerBottom = computed<CSSProperties>(() => {
    const current = hole.value
    const top = current ? current.y + current.height : 0
    return { left: '0px', top: `${top}px`, width: '100vw', height: `${Math.max(0, viewport.value.h - top)}px` }
  })
  const blockerLeft = computed<CSSProperties>(() => ({
    left: '0px',
    top: `${hole.value?.y ?? 0}px`,
    width: `${Math.max(0, hole.value?.x ?? 0)}px`,
    height: `${hole.value?.height ?? 0}px`
  }))
  const blockerRight = computed<CSSProperties>(() => {
    const current = hole.value
    const left = current ? current.x + current.width : 0
    return {
      left: `${left}px`,
      top: `${current?.y ?? 0}px`,
      width: `${Math.max(0, viewport.value.w - left)}px`,
      height: `${current?.height ?? 0}px`
    }
  })
  const ringStyle = computed<CSSProperties>(() => {
    const current = hole.value
    if (!current) return {}
    return {
      left: `${current.x - 1}px`,
      top: `${current.y - 1}px`,
      width: `${current.width + 2}px`,
      height: `${current.height + 2}px`,
      borderRadius: `${holeRadius.value}px`,
      boxShadow: '0 0 0 6px color-mix(in srgb, var(--primary) 16%, transparent)'
    }
  })

  const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max)
  const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

  function syncMedia(): void {
    isMobile.value = window.matchMedia('(max-width: 767px)').matches
    reducedMotion.value = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  }

  function blockingUiNow(): boolean {
    if (floatingPanelId.value !== null) return true
    if (ui.drawerOpen && ui.mqState.drawer) return true
    return !!document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')
  }

  function resolveTarget(target: GuideStep): HTMLElement | null {
    const selector = isMobile.value && target.mobileTarget ? target.mobileTarget : target.target
    if (!selector) return null
    const element = document.querySelector(selector)
    if (!(element instanceof HTMLElement)) return null
    const style = window.getComputedStyle(element)
    if (style.display === 'none' || style.visibility === 'hidden') return null
    const rect = element.getBoundingClientRect()
    if (rect.width < 2 || rect.height < 2) return null
    return element
  }

  function setCardPosition(left: number, top: number): void {
    const nextLeft = `${Math.round(left)}px`
    const nextTop = `${Math.round(top)}px`
    if (cardStyle.value.left === nextLeft && cardStyle.value.top === nextTop) return
    cardStyle.value = { left: nextLeft, top: nextTop }
  }

  async function positionCentered(): Promise<void> {
    await nextTick()
    const vw = viewport.value.w
    const vh = viewport.value.h
    const width = cardRef.value?.offsetWidth ?? 340
    const height = cardRef.value?.offsetHeight ?? 200
    setCardPosition(Math.max(12, (vw - width) / 2), Math.max(12, (vh - height) / 2))
  }

  async function positionCard(current: Hole, preferred: GuideStep['placement']): Promise<void> {
    await nextTick()
    const vw = viewport.value.w
    const vh = viewport.value.h
    const width = cardRef.value?.offsetWidth ?? 340
    const height = cardRef.value?.offsetHeight ?? 200
    const gap = 12
    const margin = 12

    const fits = {
      bottom: vh - (current.y + current.height) >= height + gap,
      top: current.y >= height + gap,
      right: vw - (current.x + current.width) >= width + gap,
      left: current.x >= width + gap
    }

    let placement: GuideStep['placement'] | 'auto' = preferred ?? 'auto'
    if (placement === 'auto') {
      placement = (['bottom', 'top', 'right', 'left'] as const).find(side => fits[side]) ?? 'dock'
    } else if (placement !== 'dock' && placement !== 'center') {
      const side = placement as 'top' | 'bottom' | 'left' | 'right'
      if (!fits[side]) {
        const flip = { bottom: 'top', top: 'bottom', left: 'right', right: 'left' } as const
        const opposite = flip[side]
        if (fits[opposite]) {
          placement = opposite
        } else {
          // 小屏上左右都放不下时，优先试上下，最后才沉到底部
          const perpendicular = side === 'left' || side === 'right' ? (['top', 'bottom'] as const) : (['left', 'right'] as const)
          placement = perpendicular.find(item => fits[item]) ?? 'dock'
        }
      }
    }

    let left = 0
    let top = 0
    switch (placement) {
      case 'top':
        left = current.x + current.width / 2 - width / 2
        top = current.y - height - gap
        break
      case 'bottom':
        left = current.x + current.width / 2 - width / 2
        top = current.y + current.height + gap
        break
      case 'left':
        left = current.x - width - gap
        top = current.y + current.height / 2 - height / 2
        break
      case 'right':
        left = current.x + current.width + gap
        top = current.y + current.height / 2 - height / 2
        break
      case 'dock':
        left = (vw - width) / 2
        top = vh - height - 24
        break
      default:
        left = (vw - width) / 2
        top = (vh - height) / 2
    }

    setCardPosition(
      clamp(left, margin, Math.max(margin, vw - width - margin)),
      clamp(top, margin, Math.max(margin, vh - height - margin))
    )
  }

  let measuring = false
  async function measure(allowScroll: boolean, retry = 0): Promise<void> {
    if (!visible.value || !step.value) return
    if (measuring) return
    measuring = true
    try {
      const vw = window.innerWidth
      const vh = window.innerHeight
      viewport.value = { w: vw, h: vh }

      const current = step.value
      if (!current.target) {
        hole.value = null
        await positionCentered()
        positioned.value = true
        return
      }

      let element = resolveTarget(current)
      if (element && allowScroll) {
        const rect = element.getBoundingClientRect()
        if (rect.top < 8 || rect.bottom > vh - 8) {
          element.scrollIntoView({ block: 'center', behavior: reducedMotion.value ? 'auto' : 'smooth' })
          await sleep(260)
          element = resolveTarget(current)
        }
      }

      if (!element) {
        if (retry < 10) {
          await sleep(120)
          measuring = false
          await measure(allowScroll, retry + 1)
          return
        }
        hole.value = null
        await positionCentered()
        positioned.value = true
        return
      }

      const rect = element.getBoundingClientRect()
      const padding = current.padding ?? 8
      const x = clamp(rect.left - padding, 0, vw - 4)
      const y = clamp(rect.top - padding, 0, vh - 4)
      const width = clamp(rect.width + padding * 2, 4, vw - x)
      const height = clamp(rect.height + padding * 2, 4, vh - y)
      const next: Hole = { x, y, width, height }
      const previous = hole.value
      if (
        !previous ||
        Math.abs(previous.x - next.x) > 1 ||
        Math.abs(previous.y - next.y) > 1 ||
        Math.abs(previous.width - next.width) > 1 ||
        Math.abs(previous.height - next.height) > 1
      ) {
        hole.value = next
      }

      await positionCard(next, current.placement)
      positioned.value = true
    } finally {
      measuring = false
    }
  }

  async function prepareContext(current: GuideStep): Promise<void> {
    if (current.expandDrawer) {
      if (!ui.drawerOpen) {
        ui.drawerOpen = true
        await sleep(280)
      }
    } else if (ui.drawerOpen && ui.mqState.drawer) {
      ui.drawerOpen = false
      await sleep(200)
    }
  }

  watch(
    [visible, () => currentStep.value?.id],
    async ([show]) => {
      positioned.value = false
      hole.value = null
      if (!show || !currentStep.value) return
      await prepareContext(currentStep.value)
      await nextTick()
      await measure(true)
    },
    { immediate: true }
  )

  watch([visible, () => currentStep.value?.id], async ([show]) => {
    if (!show) return
    resumeHidden.value = false
    await nextTick()
    cardRef.value?.focus({ preventScroll: true })
  })

  // 从移动端抽屉里点「新手引导 / 继续引导」后，先收起抽屉再展示蒙层
  watch(guideRequest, () => {
    if (ui.drawerOpen && ui.mqState.drawer) ui.closeDrawer()
  })

  let routeChipTimer: ReturnType<typeof setTimeout> | null = null
  watch(routeMismatch, mismatch => {
    if (routeChipTimer) {
      clearTimeout(routeChipTimer)
      routeChipTimer = null
    }
    if (!mismatch) {
      routeChipVisible.value = false
      return
    }
    routeChipTimer = setTimeout(() => {
      routeChipVisible.value = true
    }, 600)
  })

  async function handleChipAction(): Promise<void> {
    resumeHidden.value = false
    if (isGuideRunning.value || hasRunningRecord.value) {
      await resumeGuide()
      return
    }
    await startGuide('auto')
  }

  function trapFocus(event: KeyboardEvent): void {
    const nodes = cardRef.value?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
    if (!nodes || nodes.length === 0) return
    const list = [...nodes]
    const first = list[0]
    const last = list[list.length - 1]
    if (!first || !last) return
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  function onKeydown(event: KeyboardEvent): void {
    if (!visible.value) return
    if (event.key === 'Escape') {
      event.preventDefault()
      skipGuide()
      return
    }
    if (event.key === 'Tab' && isCenterStep.value) {
      trapFocus(event)
      return
    }
    if (event.key !== 'Enter') return
    const target = event.target as HTMLElement | null
    if (target?.closest('button, a, input, textarea, select, [contenteditable="true"]')) return
    event.preventDefault()
    if (isLastStep.value) {
      void finishPrimary()
      return
    }
    void nextStep()
  }

  let pollTimer: ReturnType<typeof setInterval> | null = null
  let autoTimer: ReturnType<typeof setTimeout> | null = null
  let resumeTimer: ReturnType<typeof setTimeout> | null = null
  let measureFrame = 0

  function scheduleMeasure(): void {
    if (measureFrame) return
    measureFrame = requestAnimationFrame(() => {
      measureFrame = 0
      if (visible.value) void measure(false)
    })
  }

  function scheduleAutoStart(delay = 800, attempt = 0): void {
    if (autoTimer) clearTimeout(autoTimer)
    autoTimer = setTimeout(() => {
      autoTimer = null
      if (!canAutoStart()) return
      if (blockingUiNow()) {
        if (attempt < 10) scheduleAutoStart(1000, attempt + 1)
        return
      }
      void startGuide('auto')
    }, delay)
  }

  function scheduleResume(delay = 1200, attempt = 0): void {
    if (resumeTimer) clearTimeout(resumeTimer)
    resumeTimer = setTimeout(() => {
      resumeTimer = null
      if (isGuideRunning.value) return
      const saved = readGuideRecord()
      if (!saved || saved.status !== 'running') return
      const target = GUIDE_STEPS.find(item => item.id === saved.stepId)
      if (target?.route && route.path !== target.route) return
      if (blockingUiNow()) {
        if (attempt < 10) scheduleResume(1000, attempt + 1)
        return
      }
      void startGuide('resume')
    }, delay)
  }

  function clearTimers(): void {
    if (autoTimer) {
      clearTimeout(autoTimer)
      autoTimer = null
    }
    if (resumeTimer) {
      clearTimeout(resumeTimer)
      resumeTimer = null
    }
  }

  onMounted(() => {
    syncMedia()
    refreshRecord()

    window.addEventListener('resize', syncMedia)
    window.addEventListener('resize', scheduleMeasure)
    window.addEventListener('scroll', scheduleMeasure, true)
    window.visualViewport?.addEventListener('resize', scheduleMeasure)
    window.addEventListener('keydown', onKeydown)

    pollTimer = setInterval(() => {
      const hasDialog = !!document.querySelector(
        '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]'
      )
      if (hasDialog !== dialogOpen.value) dialogOpen.value = hasDialog
      if (visible.value) void measure(false)
    }, 300)

    if (route.path === '/overview' && canAutoStart()) scheduleAutoStart()
    else scheduleResume()
  })

  watch(
    () => route.path,
    () => {
      clearTimers()
      if (route.path === '/') return
      if (isGuideRunning.value) return
      const saved = readGuideRecord()
      if (!saved) {
        if (route.path === '/overview') scheduleAutoStart()
        return
      }
      if (saved.status === 'running') scheduleResume()
    }
  )

  watch(
    () => gameStore.player.id,
    () => {
      abortGuide()
      clearTimers()
      refreshRecord()
      if (route.path === '/overview' && canAutoStart()) scheduleAutoStart()
      else scheduleResume()
    }
  )

  onBeforeUnmount(() => {
    clearTimers()
    if (routeChipTimer) clearTimeout(routeChipTimer)
    if (pollTimer) clearInterval(pollTimer)
    if (measureFrame) cancelAnimationFrame(measureFrame)
    window.removeEventListener('resize', syncMedia)
    window.removeEventListener('resize', scheduleMeasure)
    window.removeEventListener('scroll', scheduleMeasure, true)
    window.visualViewport?.removeEventListener('resize', scheduleMeasure)
    window.removeEventListener('keydown', onKeydown)
    if (isGuideRunning.value) abortGuide()
  })
</script>

<style scoped>
  .guide-card {
    transition:
      left var(--dur) var(--ease),
      top var(--dur) var(--ease),
      opacity 0.15s ease;
  }

  @media (prefers-reduced-motion: reduce) {
    .guide-card {
      transition: opacity 0.12s ease;
    }
  }
</style>
