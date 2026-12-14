<template>
  <div ref="host" class="arrival-host" />
</template>

<script setup lang="ts">
  import { onBeforeUnmount, onMounted, ref } from 'vue'
  import baseCss from './styles/base.css?inline'
  import componentsCss from './styles/components.css?inline'
  import scenesCss from './styles/scenes.css?inline'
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
    shadow.addEventListener('webglcontextlost', () => {
      window.factoryDiagnostics?.suspect('图形上下文丢失', '抵达界面 WebGL')
      window.factoryDiagnostics?.record('抵达界面 WebGL 上下文丢失')
    }, true)
    shadow.addEventListener('webglcontextrestored', () => {
      window.factoryDiagnostics?.record('抵达界面 WebGL 上下文恢复')
    }, true)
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

    // 让根应用先结束挂载计时，再开始跟踪抵达界面自己的加载阶段。
    await Promise.resolve()
    if (disposed) return
    const diagnostics = window.factoryDiagnostics
    diagnostics?.record('加载抵达界面模块')
    diagnostics?.watch('加载抵达界面模块')
    try {
      const { startArrival, stopArrival } = await import('./app/ui/app')
      if (disposed) return
      diagnostics?.record('初始化抵达场景')
      diagnostics?.watch('初始化抵达场景')
      cleanup = stopArrival
      await startArrival(shadow, createArrivalBridge())
    } catch (error) {
      diagnostics?.failure('抵达界面启动异常')
      console.error('[arrival] 抵达界面启动异常', error)
    }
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
