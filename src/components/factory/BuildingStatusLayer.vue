<template>
  <canvas ref="canvasEl" class="pointer-events-none absolute inset-0 z-[11]" aria-hidden="true" />
</template>

<script setup lang="ts">
  import { onMounted, onUnmounted, ref, watchEffect } from 'vue'
  import type { BuildingInstance } from '@/types/factory'

  const props = defineProps<{ buildings: BuildingInstance[]; cellSize: number; revision?: number }>()
  const canvasEl = ref<HTMLCanvasElement | null>(null)

  type StatusKey = 'running' | 'starved' | 'blocked' | 'undervolt' | 'idle'

  const readColor = (canvas: HTMLCanvasElement, name: string, fallback: string): string => {
    const value = getComputedStyle(canvas).getPropertyValue(name).trim()
    return value || fallback
  }

  function statusOf(inst: BuildingInstance): StatusKey {
    if (!inst.enabled) return 'idle'
    const statuses = inst.slots.map(slot => slot.status)
    if (statuses.includes('undervolt')) return 'undervolt'
    if (statuses.includes('starved')) return 'starved'
    if (statuses.includes('blocked')) return 'blocked'
    if (statuses.includes('running')) return 'running'
    return 'idle'
  }

  function draw(): void {
    const canvas = canvasEl.value
    if (!canvas) return
    const unit = props.cellSize
    const pixels = Math.max(1, Math.round(unit * 36))
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const width = Math.round(pixels * dpr)
    if (canvas.width !== width || canvas.height !== width) {
      canvas.width = width
      canvas.height = width
      canvas.style.width = `${pixels}px`
      canvas.style.height = `${pixels}px`
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const colors: Record<StatusKey, string> = {
      running: readColor(canvas, '--success', '#1f6f3f'),
      starved: readColor(canvas, '--warn', '#8a5a00'),
      blocked: readColor(canvas, '--chart-orange', '#a85108'),
      undervolt: readColor(canvas, '--danger', '#b4232f'),
      idle: readColor(canvas, '--text-3', '#667180')
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, pixels, pixels)
    const inset = Math.max(1.2, unit * 0.035)
    const dotRadius = Math.max(1.4, unit * 0.045)
    const dotOffset = Math.max(3, unit * 0.09)

    for (const inst of props.buildings) {
      const key = statusOf(inst)
      const left = inst.x * unit
      const top = inst.y * unit
      const color = colors[key]
      if (key !== 'idle') {
        ctx.globalAlpha = 0.14
        ctx.fillStyle = color
        ctx.fillRect(left + inset, top + inset, unit - inset * 2, unit - inset * 2)
        ctx.globalAlpha = 0.55
        ctx.strokeStyle = color
        ctx.lineWidth = 0.8
        ctx.strokeRect(left + inset, top + inset, unit - inset * 2, unit - inset * 2)
      }
      ctx.globalAlpha = inst.enabled ? 0.95 : 0.65
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(left + unit - dotOffset, top + dotOffset, dotRadius, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }

  // 1 Hz 仿真会同时改大量槽位状态；合并到每帧最多画一次，避免同一 tick 多次重绘
  let drawFrame = 0
  function scheduleDraw(): void {
    if (drawFrame) return
    drawFrame = requestAnimationFrame(() => {
      drawFrame = 0
      draw()
    })
  }

  watchEffect(() => {
    // 工厂对象是 markRaw 的普通对象，嵌套字段本身不可追踪；
    // revision 由 tick/命令层统一 bump，保证每批写入后至少重绘一次。
    void props.revision
    void props.cellSize
    for (const inst of props.buildings) {
      void inst.enabled
      for (const slot of inst.slots) void slot.status
    }
    scheduleDraw()
  })

  let themeObserver: MutationObserver | null = null

  onMounted(() => {
    draw()
    themeObserver = new MutationObserver(() => scheduleDraw())
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-accent', 'class', 'style']
    })
  })

  onUnmounted(() => {
    if (drawFrame) cancelAnimationFrame(drawFrame)
    drawFrame = 0
    themeObserver?.disconnect()
    themeObserver = null
  })
</script>
