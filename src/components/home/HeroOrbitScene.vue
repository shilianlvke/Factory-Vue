<template>
  <div class="hero-scene relative h-32 w-32 shrink-0 sm:h-44 sm:w-44" aria-hidden="true">
    <div class="hero-floor" />
    <div class="hero-scene__stage">
      <span class="hero-orbit hero-orbit--outer" />
      <span class="hero-orbit hero-orbit--inner" />
      <span class="hero-scan" />
      <div class="hero-core">
        <span class="hero-core__halo" />
        <span class="hero-core__ring" />
        <div class="hero-core__glass">
          <BrandLogo class="h-10 w-10 sm:h-16 sm:w-16" />
        </div>
      </div>
      <div
        v-for="satellite in satellites"
        :key="satellite.id"
        class="hero-satellite"
        :class="satellite.className"
        :style="{ '--depth': satellite.depth, '--delay': satellite.delay }"
      >
        <div class="hero-satellite__glass">
          <FactoryIcon :id="satellite.id" :size-px="24" />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
  import BrandLogo from '@/components/common/BrandLogo.vue'
  import FactoryIcon from '@/components/factory/FactoryIcon.vue'

  const satellites = [
    { id: 'boiler', className: 'hero-satellite--top', depth: 48, delay: '-0.4s' },
    { id: 'solarArray', className: 'hero-satellite--right-top', depth: 22, delay: '-1.6s' },
    { id: 'logisticsTower', className: 'hero-satellite--right-bottom', depth: 58, delay: '-2.8s' },
    { id: 'electricFurnace', className: 'hero-satellite--left-bottom', depth: 34, delay: '-1.1s' },
    { id: 'lab', className: 'hero-satellite--left-top', depth: 44, delay: '-2.2s' }
  ]
</script>

<style scoped>
  .hero-scene {
    perspective: 720px;
    transform: translate3d(0, calc(var(--scroll-shift, 0px) * -0.05), 0);
    transition: transform 0.3s ease-out;
  }

  .hero-scene__stage {
    position: relative;
    width: 100%;
    height: 100%;
    transform-style: preserve-3d;
    transform: rotateX(var(--hero-rx, 0deg)) rotateY(var(--hero-ry, 0deg));
    transition: transform 0.3s cubic-bezier(0.2, 0.8, 0.2, 1);
  }

  .hero-floor {
    position: absolute;
    left: 50%;
    bottom: 2%;
    width: 150%;
    height: 38%;
    transform: translateX(-50%);
    background: radial-gradient(
      ellipse at center,
      color-mix(in oklab, var(--primary) 28%, transparent),
      transparent 68%
    );
    filter: blur(3px);
    opacity: 0.85;
    pointer-events: none;
  }

  .hero-floor::before {
    content: '';
    position: absolute;
    inset: 28% 8% 0;
    background-image:
      linear-gradient(to right, color-mix(in oklab, var(--primary) 30%, transparent) 1px, transparent 1px),
      linear-gradient(to bottom, color-mix(in oklab, var(--primary) 30%, transparent) 1px, transparent 1px);
    background-size: 16px 16px;
    transform: perspective(220px) rotateX(62deg);
    transform-origin: bottom center;
    -webkit-mask-image: linear-gradient(to top, #000, transparent 80%);
    mask-image: linear-gradient(to top, #000, transparent 80%);
    opacity: 0.42;
  }

  .hero-orbit {
    position: absolute;
    left: 50%;
    top: 50%;
    border: 1px solid color-mix(in oklab, var(--primary) 18%, transparent);
    border-radius: 9999px;
    transform: translate(-50%, -50%) rotateX(66deg);
    pointer-events: none;
  }

  .hero-orbit--outer {
    width: 132%;
    height: 132%;
    border-style: dashed;
    animation: orbit-spin 28s linear infinite;
  }

  .hero-orbit--inner {
    width: 92%;
    height: 92%;
    border-color: color-mix(in oklab, var(--primary) 24%, transparent);
    animation: orbit-spin 18s linear infinite reverse;
  }

  .hero-orbit--outer::after {
    content: '';
    position: absolute;
    top: -3px;
    left: 50%;
    width: 5px;
    height: 5px;
    border-radius: 9999px;
    background: #f7bb83;
    box-shadow: 0 0 12px #f7bb83;
  }

  .hero-scan {
    position: absolute;
    left: 16%;
    right: 16%;
    top: 50%;
    height: 1px;
    background: linear-gradient(
      90deg,
      transparent,
      color-mix(in oklab, var(--primary) 50%, transparent),
      transparent
    );
    opacity: 0.5;
    animation: scan-sweep 4.8s ease-in-out infinite;
    pointer-events: none;
  }

  .hero-core {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 64px;
    height: 64px;
    transform: translate(-50%, -50%) translateZ(64px);
  }

  .hero-core__halo {
    position: absolute;
    inset: -24px;
    border-radius: 9999px;
    background: radial-gradient(
      circle,
      color-mix(in oklab, var(--primary) 30%, transparent),
      transparent 68%
    );
    filter: blur(10px);
    animation: core-pulse 5s ease-in-out infinite;
  }

  .hero-core__ring {
    position: absolute;
    inset: -7px;
    border: 1px solid color-mix(in oklab, var(--primary) 24%, transparent);
    border-radius: 9999px;
  }

  .hero-core__glass {
    position: relative;
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    border: 1px solid color-mix(in oklab, var(--primary) 24%, transparent);
    border-radius: 22px;
    background: linear-gradient(
      160deg,
      color-mix(in oklab, var(--card) 92%, white 8%),
      color-mix(in oklab, var(--card) 76%, transparent)
    );
    box-shadow:
      0 20px 40px -18px color-mix(in oklab, var(--primary) 55%, transparent),
      inset 0 1px 0 color-mix(in oklab, var(--foreground) 8%, transparent);
    backdrop-filter: blur(12px);
  }

  .hero-satellite {
    position: absolute;
    width: 30px;
    height: 30px;
    transform: translate(-50%, -50%) translateZ(calc(var(--depth) * 1px));
    pointer-events: none;
  }

  .hero-satellite__glass {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    border: 1px solid color-mix(in oklab, var(--primary) 22%, transparent);
    border-radius: 10px;
    background: color-mix(in oklab, var(--card) 78%, transparent);
    box-shadow: 0 10px 22px -12px color-mix(in oklab, var(--primary) 50%, transparent);
    backdrop-filter: blur(8px);
    animation: satellite-float 5.5s ease-in-out var(--delay, 0s) infinite;
  }

  .hero-satellite--top {
    left: 50%;
    top: 2%;
  }

  .hero-satellite--right-top {
    left: 92%;
    top: 26%;
  }

  .hero-satellite--right-bottom {
    left: 88%;
    top: 78%;
  }

  .hero-satellite--left-bottom {
    left: 14%;
    top: 78%;
  }

  .hero-satellite--left-top {
    left: 8%;
    top: 26%;
  }

  @media (min-width: 640px) {
    .hero-core {
      width: 88px;
      height: 88px;
    }

    .hero-satellite {
      width: 36px;
      height: 36px;
    }
  }

  @media (max-width: 639px) {
    .hero-satellite--right-top,
    .hero-satellite--left-top {
      display: none;
    }
  }

  @keyframes satellite-float {
    0%,
    100% {
      transform: translateY(-2px);
    }

    50% {
      transform: translateY(3px);
    }
  }

  @keyframes orbit-spin {
    to {
      transform: translate(-50%, -50%) rotateX(66deg) rotate(360deg);
    }
  }

  @keyframes core-pulse {
    0%,
    100% {
      opacity: 0.6;
      transform: scale(0.96);
    }

    50% {
      opacity: 1;
      transform: scale(1.04);
    }
  }

  @keyframes scan-sweep {
    0%,
    100% {
      transform: translateY(16px);
      opacity: 0;
    }

    30%,
    70% {
      opacity: 0.5;
    }

    50% {
      transform: translateY(52px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hero-scene,
    .hero-scene__stage,
    .hero-orbit,
    .hero-core__halo,
    .hero-satellite__glass,
    .hero-scan {
      animation: none !important;
      transition: none;
    }
  }
</style>
