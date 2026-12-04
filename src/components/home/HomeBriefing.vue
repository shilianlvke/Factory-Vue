<template>
  <section
    id="briefing"
    ref="sectionRef"
    class="briefing relative z-10 mx-auto w-full max-w-6xl px-4 pb-10 sm:px-6"
    :class="{ 'is-visible': visible }"
  >
    <div class="briefing-head flex flex-wrap items-end gap-3 sm:gap-4">
      <div class="min-w-0">
        <p class="font-mono text-[9px] uppercase tracking-[0.28em] text-muted-foreground/70">SYSTEM BRIEF / 02</p>
        <h2 class="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{{ t('home.briefTitle') }}</h2>
      </div>
      <span class="hidden h-px flex-1 bg-border/70 sm:block" />
      <Button variant="ghost" size="sm" class="h-8 px-2 text-[10px] text-muted-foreground hover:text-foreground" @click="backToTop">
        <ArrowUp class="mr-1.5 h-3.5 w-3.5" />
        {{ t('home.backToTop') }}
      </Button>
    </div>

    <div class="mt-5 grid gap-3 md:grid-cols-3">
      <article
        v-for="(panel, index) in panels"
        :key="panel.tag"
        class="brief-panel"
        :style="{ '--delay': `${index * 80}ms` }"
      >
        <div class="brief-panel__watermark">
          <FactoryIcon :id="panel.icon" :size-px="132" />
        </div>
        <div class="relative flex items-center justify-between">
          <span class="font-mono text-[9px] tracking-[0.22em] text-muted-foreground">{{ panel.index }}</span>
          <span class="font-mono text-[9px] uppercase tracking-[0.18em] text-muted-foreground/70">{{ panel.tag }}</span>
        </div>
        <div class="relative mt-8 flex items-center gap-3">
          <span class="brief-panel__badge">
            <component :is="panel.badge" class="h-4 w-4" />
          </span>
          <h3 class="text-base font-semibold">{{ panel.title }}</h3>
        </div>
        <p class="relative mt-2 text-xs leading-relaxed text-muted-foreground">{{ panel.desc }}</p>
      </article>
    </div>

    <div
      class="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-4 font-mono text-[9px] uppercase tracking-[0.18em] text-muted-foreground/60"
    >
      <span>{{ APP_TITLE }} / SECTOR 7G</span>
      <span>LOCAL-FIRST / NO TELEMETRY</span>
    </div>
  </section>
</template>

<script setup lang="ts">
  import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
  import { ArrowUp, Globe2, HardDrive, ShieldCheck } from 'lucide-vue-next'
  import { Button } from '@/components/ui/button'
  import FactoryIcon from '@/components/factory/FactoryIcon.vue'
  import { useI18n } from '@/composables/useI18n'
  import { APP_TITLE } from '@/config/brand'

  const { t } = useI18n()
  const sectionRef = ref<HTMLElement | null>(null)
  const visible = ref(false)
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let observer: IntersectionObserver | null = null

  const panels = computed(() => [
    {
      index: '01',
      tag: 'LOCAL',
      title: t('home.briefLocalTitle'),
      desc: t('home.modeSingleDesc'),
      icon: 'electricFurnace',
      badge: HardDrive
    },
    {
      index: '02',
      tag: 'ONLINE',
      title: t('home.briefOnlineTitle'),
      desc: t('home.modeOnlineDesc'),
      icon: 'logisticsTower',
      badge: Globe2
    },
    {
      index: '03',
      tag: 'CONTROL',
      title: t('home.briefPrivacyTitle'),
      desc: t('home.privacyAgreementDesc'),
      icon: 'lab',
      badge: ShieldCheck
    }
  ])

  onMounted(() => {
    if (!sectionRef.value) return
    if (reduceMotion || typeof IntersectionObserver === 'undefined') {
      visible.value = true
      return
    }
    observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          visible.value = true
          observer?.disconnect()
        }
      },
      { threshold: 0.18 }
    )
    observer.observe(sectionRef.value)
  })

  onBeforeUnmount(() => observer?.disconnect())

  function backToTop() {
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' })
  }
</script>

<style scoped>
  .briefing {
    scroll-margin-top: 24px;
  }

  .briefing-head {
    opacity: 0;
    transform: translateY(12px);
    transition:
      opacity 0.5s ease,
      transform 0.5s cubic-bezier(0.2, 0.8, 0.2, 1);
  }

  .briefing.is-visible .briefing-head {
    opacity: 1;
    transform: translateY(0);
  }

  .brief-panel {
    position: relative;
    overflow: hidden;
    padding: 1rem;
    border: 1px solid color-mix(in oklab, var(--border) 75%, transparent);
    border-radius: calc(var(--radius) + 6px);
    background: linear-gradient(
      160deg,
      color-mix(in oklab, var(--card) 72%, transparent),
      color-mix(in oklab, var(--card) 38%, transparent)
    );
    opacity: 0;
    transform: translateY(24px);
    transition:
      opacity 0.65s ease var(--delay, 0ms),
      transform 0.65s cubic-bezier(0.2, 0.8, 0.2, 1) var(--delay, 0ms),
      border-color 0.3s ease,
      box-shadow 0.3s ease;
  }

  .briefing.is-visible .brief-panel {
    opacity: 1;
    transform: translateY(0);
  }

  .brief-panel::before {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    height: 1px;
    background: linear-gradient(90deg, transparent, color-mix(in oklab, var(--primary) 40%, transparent), transparent);
    opacity: 0.6;
  }

  .brief-panel:hover {
    border-color: color-mix(in oklab, var(--primary) 35%, transparent);
    box-shadow: 0 18px 40px -28px color-mix(in oklab, var(--primary) 45%, transparent);
    transform: translateY(-3px);
  }

  .brief-panel__watermark {
    position: absolute;
    top: -1.5rem;
    right: -1.75rem;
    opacity: 0.14;
    transform: rotate(12deg) scale(1.1);
    pointer-events: none;
    filter: saturate(0.85);
    transition:
      opacity 0.3s ease,
      transform 0.5s ease;
  }

  .brief-panel:hover .brief-panel__watermark {
    opacity: 0.22;
    transform: rotate(8deg) scale(1.16);
  }

  .brief-panel__badge {
    display: grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border: 1px solid color-mix(in oklab, var(--primary) 20%, transparent);
    border-radius: 0.6rem;
    background: color-mix(in oklab, var(--primary) 10%, transparent);
    color: var(--primary);
  }

  @media (max-width: 639px) {
    .brief-panel__watermark {
      right: -2rem;
      opacity: 0.1;
      transform: rotate(12deg) scale(0.9);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .briefing-head,
    .brief-panel {
      opacity: 1;
      transform: none;
      transition: none;
    }

    .brief-panel:hover {
      transform: none;
    }
  }
</style>
