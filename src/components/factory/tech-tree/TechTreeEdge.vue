<template>
  <path class="tech-edge" :class="`tech-edge--${state}`" :d="path" vector-effect="non-scaling-stroke" />
</template>

<script setup lang="ts">
  import type { TechEdgeVisual } from './techTreeLayout'

  defineProps<{
    path: string
    state: TechEdgeVisual
  }>()
</script>

<style scoped>
  .tech-edge {
    fill: none;
    stroke: var(--border);
    stroke-width: 1.25;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition:
      stroke 0.2s ease,
      opacity 0.2s ease;
  }

  .tech-edge--dim {
    opacity: 0.16;
  }

  .tech-edge--active {
    stroke: var(--primary);
    stroke-width: 2;
  }

  .tech-edge--done {
    stroke: color-mix(in oklab, oklch(0.68 0.15 160) 55%, transparent);
  }

  .tech-edge--researching {
    stroke: var(--primary);
    stroke-width: 1.75;
    stroke-dasharray: 5 5;
    animation: tech-edge-flow 1s linear infinite;
  }

  .tech-edge--available {
    stroke: color-mix(in oklab, var(--primary) 38%, transparent);
  }

  .tech-edge--infinite {
    stroke: color-mix(in oklab, oklch(0.66 0.14 235) 55%, transparent);
    stroke-dasharray: 4 4;
  }

  .tech-edge--idle {
    stroke: var(--border);
  }

  @keyframes tech-edge-flow {
    to {
      stroke-dashoffset: -10;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .tech-edge--researching {
      animation: none;
    }
  }
</style>
