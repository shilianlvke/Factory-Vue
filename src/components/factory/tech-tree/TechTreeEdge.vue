<template>
  <path
    class="tech-edge"
    :class="[`tech-edge--${state}`, primary ? '' : 'tech-edge--secondary']"
    :d="path"
    :style="{ '--edge': color }"
    vector-effect="non-scaling-stroke"
  />
</template>

<script setup lang="ts">
  import type { TechEdgeVisual } from './techTreeLayout'

  defineProps<{
    path: string
    state: TechEdgeVisual
    color: string
    primary: boolean
  }>()
</script>

<style scoped>
  .tech-edge {
    fill: none;
    stroke: var(--edge);
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
    opacity: var(--tech-edge-opacity, 0.68);
    transition:
      stroke var(--dur) var(--ease),
      opacity var(--dur) var(--ease),
      stroke-width var(--dur) var(--ease);
  }

  .tech-edge--secondary {
    stroke-dasharray: 3 5;
    stroke-width: 1;
    opacity: 0.22;
  }

  .tech-edge--idle {
    opacity: var(--tech-edge-opacity, 0.68);
  }

  .tech-edge--secondary.tech-edge--idle {
    opacity: 0.22;
  }

  .tech-edge--done {
    stroke: var(--tech-state-done);
    opacity: 0.62;
  }

  .tech-edge--researching {
    stroke-width: 1.8;
    stroke-dasharray: 5 5;
    opacity: 0.8;
    animation: tech-edge-flow 1.1s linear infinite;
  }

  .tech-edge--available {
    opacity: 0.55;
  }

  .tech-edge--infinite {
    stroke: var(--tech-state-infinite);
    stroke-dasharray: 4 4;
    opacity: 0.45;
  }

  .tech-edge--active {
    stroke-width: 2.2;
    stroke-dasharray: none;
    opacity: 0.95;
  }

  .tech-edge--secondary.tech-edge--active {
    stroke-dasharray: 4 3;
    stroke-width: 1.7;
    opacity: 0.75;
  }

  .tech-edge--dim {
    opacity: 0.05;
  }

  .tech-edge--hidden {
    opacity: 0 !important;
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
