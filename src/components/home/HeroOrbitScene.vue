<template>
  <div
    class="hero-scene relative h-32 w-32 shrink-0 sm:h-44 sm:w-44"
    aria-hidden="true"
    :style="{ '--hero-accent': home.accent, '--hero-secondary': home.secondary }"
  >
    <div class="hero-floor" />
    <div class="hero-scene__stage">
      <span class="hero-orbit hero-orbit--outer" />
      <span class="hero-orbit hero-orbit--inner" />
      <span class="hero-scan" />

      <div class="hero-core">
        <span class="hero-core__halo" />
        <span class="hero-core__ring" />
        <span class="hero-core__crosshair" />
        <div class="hero-core__planet">
          <img class="hero-core__image" :src="home.image" alt="" width="512" height="512" draggable="false" />
          <img
            class="hero-core__image hero-core__image--ghost hero-core__image--cyan"
            :src="home.image"
            alt=""
            width="512"
            height="512"
            draggable="false"
          />
          <img
            class="hero-core__image hero-core__image--ghost hero-core__image--red"
            :src="home.image"
            alt=""
            width="512"
            height="512"
            draggable="false"
          />
          <span class="hero-core__scanlines" />
          <span class="hero-core__glitch-band" />
          <span class="hero-core__rim" />
        </div>
      </div>

      <div
        v-for="satellite in satellites"
        :key="satellite.visual.id"
        class="hero-satellite"
        :class="satellite.className"
        :style="{ '--depth': satellite.depth, '--delay': satellite.delay, '--sat-accent': satellite.visual.accent }"
      >
        <div class="hero-satellite__orb">
          <img :src="satellite.visual.image" alt="" width="512" height="512" draggable="false" />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
  import { getVisualById } from '@/config/planetVisuals'

  const home = getVisualById('verdant-home')

  const satellites = [
    { visual: getVisualById('glacier-deep'), className: 'hero-satellite--top', depth: 48, delay: '-0.4s' },
    { visual: getVisualById('ember-rift'), className: 'hero-satellite--right-top', depth: 22, delay: '-1.6s' },
    { visual: getVisualById('abyss-ore'), className: 'hero-satellite--right-bottom', depth: 58, delay: '-2.8s' },
    { visual: getVisualById('harvest-field'), className: 'hero-satellite--left-bottom', depth: 34, delay: '-1.1s' },
    { visual: getVisualById('violet-basin'), className: 'hero-satellite--left-top', depth: 44, delay: '-2.2s' }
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
    background: radial-gradient(ellipse at center, color-mix(in oklab, var(--hero-accent) 26%, transparent), transparent 68%);
    filter: blur(3px);
    opacity: 0.85;
    pointer-events: none;
  }

  .hero-floor::before {
    content: '';
    position: absolute;
    inset: 28% 8% 0;
    background-image:
      linear-gradient(to right, color-mix(in oklab, var(--hero-accent) 28%, transparent) 1px, transparent 1px),
      linear-gradient(to bottom, color-mix(in oklab, var(--hero-accent) 28%, transparent) 1px, transparent 1px);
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
    border: 1px solid color-mix(in oklab, var(--hero-accent) 20%, transparent);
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
    border-color: color-mix(in oklab, var(--hero-accent) 26%, transparent);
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
    background: var(--hero-secondary);
    box-shadow: 0 0 12px var(--hero-secondary);
  }

  .hero-scan {
    position: absolute;
    left: 9%;
    right: 9%;
    top: 50%;
    height: 1px;
    background: linear-gradient(90deg, transparent, color-mix(in oklab, var(--hero-accent) 68%, transparent), transparent);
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
    inset: -28px;
    border-radius: 9999px;
    background: radial-gradient(circle, color-mix(in oklab, var(--hero-accent) 34%, transparent), transparent 69%);
    filter: blur(10px);
    animation: core-pulse 5s ease-in-out infinite;
  }

  .hero-core__ring {
    position: absolute;
    inset: -8px;
    border: 1px solid color-mix(in oklab, var(--hero-accent) 44%, transparent);
    border-radius: 9999px;
    box-shadow:
      0 0 20px color-mix(in oklab, var(--hero-accent) 22%, transparent),
      inset 0 0 14px color-mix(in oklab, var(--hero-secondary) 18%, transparent);
  }

  .hero-core__crosshair {
    position: absolute;
    inset: -18px;
    border-radius: 9999px;
    background:
      linear-gradient(color-mix(in oklab, var(--hero-accent) 38%, transparent), color-mix(in oklab, var(--hero-accent) 38%, transparent)) 50% 0 / 1px 7px no-repeat,
      linear-gradient(color-mix(in oklab, var(--hero-accent) 38%, transparent), color-mix(in oklab, var(--hero-accent) 38%, transparent)) 50% 100% / 1px 7px no-repeat,
      linear-gradient(90deg, color-mix(in oklab, var(--hero-accent) 38%, transparent), color-mix(in oklab, var(--hero-accent) 38%, transparent)) 0 50% / 7px 1px no-repeat,
      linear-gradient(90deg, color-mix(in oklab, var(--hero-accent) 38%, transparent), color-mix(in oklab, var(--hero-accent) 38%, transparent)) 100% 50% / 7px 1px no-repeat;
    opacity: 0.85;
    pointer-events: none;
  }

  .hero-core__planet {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--hero-accent) 54%, transparent);
    border-radius: 9999px;
    background: radial-gradient(circle at 36% 28%, var(--hero-secondary), #050a12 72%);
    box-shadow:
      inset -14px -10px 26px rgba(0, 0, 0, 0.46),
      0 20px 42px -16px color-mix(in oklab, var(--hero-accent) 68%, transparent),
      0 0 0 4px color-mix(in oklab, var(--hero-accent) 8%, transparent);
  }

  .hero-core__image {
    display: block;
    width: 112%;
    height: 112%;
    margin: -6%;
    object-fit: cover;
    filter: saturate(1.1) contrast(1.04);
  }

  .hero-core__image--ghost {
    position: absolute;
    inset: -6%;
    opacity: 0;
    pointer-events: none;
    mix-blend-mode: screen;
    animation-duration: 7s;
    animation-timing-function: steps(1);
    animation-iteration-count: infinite;
  }

  .hero-core__image--cyan {
    filter: grayscale(1) brightness(0.6) sepia(1) saturate(8) hue-rotate(150deg);
    animation-name: glitch-cyan;
  }

  .hero-core__image--red {
    filter: grayscale(1) brightness(0.6) sepia(1) saturate(8) hue-rotate(-30deg);
    animation-name: glitch-red;
  }

  .hero-core__scanlines {
    position: absolute;
    inset: 0;
    z-index: 3;
    pointer-events: none;
    opacity: 0.18;
    background: repeating-linear-gradient(
      to bottom,
      transparent 0 2px,
      color-mix(in oklab, var(--foreground) 20%, transparent) 2px 3px
    );
    mix-blend-mode: overlay;
  }

  .hero-core__glitch-band {
    position: absolute;
    left: 0;
    right: 0;
    top: 42%;
    z-index: 4;
    height: 2px;
    opacity: 0;
    pointer-events: none;
    background: linear-gradient(90deg, transparent, #22d3ee, #ff2d55, transparent);
    filter: blur(0.3px);
    animation: glitch-band 7s steps(1) infinite;
  }

  .hero-core__rim {
    position: absolute;
    inset: 0;
    z-index: 2;
    border-radius: 9999px;
    box-shadow:
      inset 0 0 0 1px color-mix(in oklab, var(--hero-accent) 50%, transparent),
      inset 0 0 22px color-mix(in oklab, var(--hero-secondary) 22%, transparent);
    pointer-events: none;
    mix-blend-mode: screen;
  }

  .hero-satellite {
    position: absolute;
    width: 30px;
    height: 30px;
    transform: translate(-50%, -50%) translateZ(calc(var(--depth) * 1px));
    pointer-events: none;
  }

  .hero-satellite__orb {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--sat-accent) 58%, transparent);
    border-radius: 9999px;
    background: radial-gradient(circle at 35% 30%, color-mix(in oklab, var(--sat-accent) 52%, transparent), #07101d 74%);
    box-shadow:
      0 0 0 3px color-mix(in oklab, var(--sat-accent) 9%, transparent),
      0 8px 18px -9px color-mix(in oklab, var(--sat-accent) 78%, transparent);
    animation: satellite-float 5.5s ease-in-out var(--delay, 0s) infinite;
  }

  .hero-satellite__orb::after {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: radial-gradient(circle at 28% 22%, rgba(255, 255, 255, 0.32), transparent 36%);
    content: '';
    pointer-events: none;
  }

  .hero-satellite__orb img {
    display: block;
    width: 118%;
    height: 118%;
    margin: -9%;
    object-fit: cover;
    filter: saturate(1.08) contrast(1.03);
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

  @keyframes glitch-cyan {
    0%,
    86%,
    100% {
      opacity: 0;
      transform: translate3d(0, 0, 0);
      clip-path: inset(0);
    }

    44% {
      opacity: 0.3;
      transform: translate3d(2px, 0, 0);
      clip-path: inset(20% 0 55% 0);
    }

    45% {
      opacity: 0;
    }

    87% {
      opacity: 0.7;
      transform: translate3d(-3px, 0, 0);
      clip-path: inset(8% 0 62% 0);
    }

    88% {
      opacity: 0.45;
      transform: translate3d(2px, 1px, 0);
      clip-path: inset(52% 0 20% 0);
    }

    89% {
      opacity: 0.55;
      transform: translate3d(-1px, -1px, 0);
      clip-path: inset(30% 0 42% 0);
    }

    90% {
      opacity: 0;
    }
  }

  @keyframes glitch-red {
    0%,
    86%,
    100% {
      opacity: 0;
      transform: translate3d(0, 0, 0);
      clip-path: inset(0);
    }

    44% {
      opacity: 0.25;
      transform: translate3d(-2px, 0, 0);
      clip-path: inset(55% 0 18% 0);
    }

    45% {
      opacity: 0;
    }

    87% {
      opacity: 0.55;
      transform: translate3d(3px, 0, 0);
      clip-path: inset(34% 0 38% 0);
    }

    88% {
      opacity: 0.7;
      transform: translate3d(-2px, -1px, 0);
      clip-path: inset(6% 0 68% 0);
    }

    89% {
      opacity: 0.4;
      transform: translate3d(1px, 1px, 0);
      clip-path: inset(60% 0 12% 0);
    }

    90% {
      opacity: 0;
    }
  }

  @keyframes glitch-band {
    0%,
    86%,
    100% {
      opacity: 0;
      transform: translateY(0);
    }

    44% {
      opacity: 0.35;
      transform: translateY(12px);
    }

    45% {
      opacity: 0;
    }

    87% {
      opacity: 0.85;
      transform: translateY(-18px);
    }

    88% {
      opacity: 0.6;
      transform: translateY(24px);
    }

    89% {
      opacity: 0.75;
      transform: translateY(-6px);
    }

    90% {
      opacity: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hero-scene,
    .hero-scene__stage,
    .hero-orbit,
    .hero-core__halo,
    .hero-satellite__orb,
    .hero-scan,
    .hero-core__image--ghost,
    .hero-core__glitch-band {
      animation: none !important;
      transition: none;
    }

    .hero-core__image--ghost,
    .hero-core__glitch-band {
      opacity: 0 !important;
    }
  }
</style>
