<template>
  <span
    class="planet-orb"
    :class="[`planet-orb--${size}`, { 'is-selected': selected, 'is-dim': dim }]"
    :style="orbStyle"
  >
    <span class="planet-orb__halo" aria-hidden="true" />
    <span v-if="ring" class="planet-orb__ring" aria-hidden="true" />
    <img
      class="planet-orb__image"
      :src="visual.image"
      :alt="visual.label"
      width="512"
      height="512"
      draggable="false"
    />
    <span class="planet-orb__atmosphere" aria-hidden="true" />
    <span class="planet-orb__highlight" aria-hidden="true" />
  </span>
</template>

<script setup lang="ts">
  import { computed } from 'vue'
  import type { PlanetVisual } from '@/config/planetVisuals'

  const props = withDefaults(
    defineProps<{
      visual: PlanetVisual
      size?: 'xs' | 'sm' | 'md' | 'lg' | 'hero'
      selected?: boolean
      dim?: boolean
      ring?: boolean
    }>(),
    {
      size: 'md',
      selected: false,
      dim: false,
      ring: false
    }
  )

  const orbStyle = computed(() => ({
    '--orb-accent': props.visual.accent,
    '--orb-secondary': props.visual.secondary
  }))
</script>

<style scoped>
  .planet-orb {
    --orb-size: 64px;
    position: relative;
    display: inline-flex;
    flex: 0 0 auto;
    width: var(--orb-size);
    height: var(--orb-size);
    border-radius: 50%;
    isolation: isolate;
    vertical-align: middle;
  }

  .planet-orb--xs {
    --orb-size: 28px;
  }

  .planet-orb--sm {
    --orb-size: 40px;
  }

  .planet-orb--md {
    --orb-size: 64px;
  }

  .planet-orb--lg {
    --orb-size: 112px;
  }

  .planet-orb--hero {
    --orb-size: 164px;
  }

  .planet-orb__image {
    position: relative;
    z-index: 2;
    display: block;
    width: 100%;
    height: 100%;
    border-radius: 50%;
    object-fit: cover;
    filter: saturate(1.08) contrast(1.04);
    background: radial-gradient(circle at 35% 30%, var(--orb-secondary), #050a12 72%);
    box-shadow:
      inset -12px -8px 24px rgb(0 0 0 / 0.38),
      0 8px 24px rgb(0 0 0 / 0.28);
  }

  .planet-orb__halo {
    position: absolute;
    inset: -28%;
    z-index: 0;
    border-radius: 50%;
    background: radial-gradient(circle, color-mix(in srgb, var(--orb-accent) 42%, transparent), transparent 68%);
    filter: blur(12px);
    opacity: 0.72;
    pointer-events: none;
    transition: opacity 240ms ease, transform 240ms ease;
  }

  .planet-orb__ring {
    position: absolute;
    inset: -16%;
    z-index: 1;
    border: 1px solid color-mix(in srgb, var(--orb-accent) 64%, transparent);
    border-radius: 50%;
    box-shadow: 0 0 18px color-mix(in srgb, var(--orb-accent) 34%, transparent);
    transform: rotate(-22deg) scaleY(0.44);
    pointer-events: none;
  }

  .planet-orb__atmosphere {
    position: absolute;
    inset: 0;
    z-index: 3;
    border: 1px solid color-mix(in srgb, var(--orb-accent) 66%, transparent);
    border-radius: 50%;
    box-shadow:
      inset 0 0 18px color-mix(in srgb, var(--orb-accent) 44%, transparent),
      0 0 16px color-mix(in srgb, var(--orb-accent) 30%, transparent);
    pointer-events: none;
    mix-blend-mode: screen;
  }

  .planet-orb__highlight {
    position: absolute;
    inset: 3%;
    z-index: 4;
    border-radius: 50%;
    background: radial-gradient(circle at 28% 22%, rgb(255 255 255 / 0.34), transparent 34%);
    pointer-events: none;
    mix-blend-mode: screen;
    opacity: 0.6;
  }

  .planet-orb.is-selected .planet-orb__halo {
    opacity: 1;
    transform: scale(1.12);
  }

  .planet-orb.is-selected .planet-orb__atmosphere {
    border-color: var(--orb-accent);
    box-shadow:
      inset 0 0 22px color-mix(in srgb, var(--orb-accent) 54%, transparent),
      0 0 0 3px color-mix(in srgb, var(--orb-accent) 18%, transparent),
      0 0 28px color-mix(in srgb, var(--orb-accent) 52%, transparent);
  }

  .planet-orb.is-dim {
    opacity: 0.56;
    filter: grayscale(0.55);
  }
</style>
