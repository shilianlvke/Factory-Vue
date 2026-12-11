<template>
  <div ref="host" class="arrival-host" />
</template>

<script setup lang="ts">
  import { onBeforeUnmount, onMounted, ref } from 'vue'
  import baseCss from './legacy/styles/base.css?inline'
  import componentsCss from './legacy/styles/components.css?inline'
  import scenesCss from './legacy/styles/scenes.css?inline'
  import fontsCss from './fonts.css?inline'
  import templateHtml from './template.html?raw'
  import { createArrivalBridge } from './bridge'

  const host = ref<HTMLDivElement | null>(null)
  let cleanup: (() => void) | null = null
  let disposed = false

  /**
   * 原型样式原本假设自己独占 document。这里把它收进 Shadow DOM：
   * - :root / html 映射到 :host
   * - body 映射到 .arrival-body
   * 这样入口与游戏壳层的同名类、全局标签样式完全隔离。
   */
  const scopeCss = (css: string): string =>
    css
      .replace(/:root/g, ':host')
      .replace(/(?<![-\w])html\b/g, ':host')
      .replace(/(?<![-\w])body\b/g, '.arrival-body')

  onMounted(async () => {
    const el = host.value
    if (!el) return

    const shadow = el.attachShadow({ mode: 'open' })
    const logoUrl = `${import.meta.env.BASE_URL}Logo.svg`
    const css = scopeCss([fontsCss, baseCss, componentsCss, scenesCss].join('\n\n'))
    const extra = `
      :host {
        display: block;
        width: 100%;
        height: 100%;
        min-height: 100%;
        background: #05070b;
      }
      .arrival-body {
        position: relative;
        width: 100%;
        height: 100%;
        min-height: 100%;
        overflow: hidden;
      }
    `
    shadow.innerHTML = `<style>${css}\n${extra}</style>${templateHtml.replace(/__LOGO__/g, logoUrl)}`

    const { startArrival, stopArrival } = await import('./legacy/js/ui/app.js')
    if (disposed) return
    void startArrival(shadow, createArrivalBridge())
    cleanup = stopArrival
  })

  onBeforeUnmount(() => {
    disposed = true
    cleanup?.()
    cleanup = null
  })
</script>

<style scoped>
  .arrival-host {
    display: block;
    width: 100%;
    height: 100%;
    min-height: 100%;
    background: #05070b;
  }
</style>
