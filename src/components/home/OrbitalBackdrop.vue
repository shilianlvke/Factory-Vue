<template>
  <div class="orbital-backdrop pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
    <canvas ref="canvasRef" class="h-full w-full" />
  </div>
</template>

<script setup lang="ts">
  import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

  const props = withDefaults(defineProps<{ dark?: boolean }>(), { dark: false })

  interface Star {
    x: number
    y: number
    z: number
    radius: number
    alpha: number
    twinkle: number
    phase: number
  }

  interface Mote {
    x: number
    y: number
    z: number
    radius: number
    life: number
    phase: number
    tone: number
  }

  interface Streak {
    x: number
    y: number
    vx: number
    vy: number
    life: number
    maxLife: number
    length: number
  }

  const canvasRef = ref<HTMLCanvasElement | null>(null)
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  let ctx: CanvasRenderingContext2D | null = null
  let width = 0
  let height = 0
  let dpr = 1
  let raf = 0
  let stars: Star[] = []
  let motes: Mote[] = []
  let streak: Streak | null = null
  let nextStreakAt = 0
  let lastFrame = 0
  let lastDraw = 0
  let pointerX = 0
  let pointerY = 0
  let targetPointerX = 0
  let targetPointerY = 0
  let scrollY = 0
  let paused = false

  const palette = () =>
    props.dark
      ? { star: '255,255,255', cool: '125,211,252', warm: '251,191,36', alpha: 0.9 }
      : { star: '44,61,73', cool: '15,118,110', warm: '180,83,9', alpha: 0.42 }

  const random = (min: number, max: number) => min + Math.random() * (max - min)

  function resize() {
    const canvas = canvasRef.value
    if (!canvas) return
    dpr = Math.min(1.35, window.devicePixelRatio || 1)
    width = window.innerWidth
    height = window.innerHeight
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
    ctx = canvas.getContext('2d')
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0)
    build()
    if (reduceMotion) draw(performance.now(), 16)
  }

  function build() {
    const count = Math.min(140, Math.max(48, Math.round((width * height) / 16000)))
    stars = Array.from({ length: count }, () => ({
      x: Math.random(),
      y: Math.random(),
      z: random(0.25, 1),
      radius: random(0.45, 1.4),
      alpha: random(0.25, 0.9),
      twinkle: random(0.4, 1.6),
      phase: random(0, Math.PI * 2)
    }))
    motes = Array.from({ length: width < 640 ? 3 : 6 }, () => ({
      x: Math.random(),
      y: Math.random(),
      z: random(0.4, 1),
      radius: random(16, 38),
      life: random(0, Math.PI * 2),
      phase: random(0.4, 1.2),
      tone: Math.random()
    }))
    streak = null
    nextStreakAt = performance.now() + random(4000, 9000)
  }

  function draw(now: number, delta: number) {
    if (!ctx) return
    ctx.clearRect(0, 0, width, height)
    const colors = palette()

    for (const mote of motes) {
      const mx = ((((mote.x + pointerX * mote.z * 0.03) % 1) + 1) % 1) * width
      const my = ((((mote.y + pointerY * mote.z * 0.03 - scrollY * 0.00008 * mote.z) % 1) + 1) % 1) * height
      const tone = mote.tone > 0.72 ? colors.warm : mote.tone > 0.38 ? colors.cool : colors.star
      const pulse = 0.14 + 0.08 * Math.sin(now * 0.0006 * mote.phase + mote.life)
      const gradient = ctx.createRadialGradient(mx, my, 0, mx, my, mote.radius)
      gradient.addColorStop(0, `rgba(${tone},${pulse})`)
      gradient.addColorStop(1, `rgba(${tone},0)`)
      ctx.fillStyle = gradient
      ctx.beginPath()
      ctx.arc(mx, my, mote.radius, 0, Math.PI * 2)
      ctx.fill()
    }

    for (const star of stars) {
      const px = ((((star.x + pointerX * star.z * 0.035) % 1) + 1) % 1) * width
      const py = ((((star.y + pointerY * star.z * 0.035 - scrollY * 0.00012 * star.z) % 1) + 1) % 1) * height
      const twinkle = 0.65 + 0.35 * Math.sin(now * 0.001 * star.twinkle + star.phase)
      const alpha = star.alpha * colors.alpha * twinkle
      if (alpha <= 0.01) continue
      ctx.fillStyle = `rgba(${colors.star},${alpha.toFixed(3)})`
      ctx.beginPath()
      ctx.arc(px, py, star.radius, 0, Math.PI * 2)
      ctx.fill()
    }

    if (reduceMotion) return

    if (!streak && now >= nextStreakAt) {
      streak = {
        x: random(width * 0.55, width * 0.95),
        y: random(height * 0.05, height * 0.35),
        vx: random(-0.85, -0.55),
        vy: random(0.3, 0.55),
        life: 0,
        maxLife: random(900, 1300),
        length: random(80, 150)
      }
    }

    if (streak) {
      streak.life += delta
      streak.x += streak.vx * delta
      streak.y += streak.vy * delta
      const progress = streak.life / streak.maxLife
      const fade = Math.sin(Math.min(1, progress) * Math.PI)
      const tailX = streak.x - streak.vx * streak.length
      const tailY = streak.y - streak.vy * streak.length
      const gradient = ctx.createLinearGradient(streak.x, streak.y, tailX, tailY)
      gradient.addColorStop(0, `rgba(${colors.cool},${0.75 * fade})`)
      gradient.addColorStop(1, `rgba(${colors.cool},0)`)
      ctx.strokeStyle = gradient
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.moveTo(streak.x, streak.y)
      ctx.lineTo(tailX, tailY)
      ctx.stroke()
      if (progress >= 1) {
        streak = null
        nextStreakAt = now + random(7000, 15000)
      }
    }
  }

  function frame(now: number) {
    if (paused) {
      raf = 0
      return
    }
    const delta = lastFrame ? Math.min(64, now - lastFrame) : 16
    // 星空只是氛围层，30fps 足够；把主线程让给登录卡片和输入交互。
    if (now - lastDraw >= 32) {
      lastFrame = now
      lastDraw = now
      pointerX += (targetPointerX - pointerX) * Math.min(1, delta / 120)
      pointerY += (targetPointerY - pointerY) * Math.min(1, delta / 120)
      draw(now, delta)
    }
    raf = requestAnimationFrame(frame)
  }

  function start() {
    if (reduceMotion) {
      draw(performance.now(), 16)
      return
    }
    if (!raf) {
      lastFrame = 0
      lastDraw = 0
      raf = requestAnimationFrame(frame)
    }
  }

  function onResize() {
    resize()
    start()
  }

  function onPointerMove(event: PointerEvent) {
    targetPointerX = (event.clientX / Math.max(1, width) - 0.5) * 2
    targetPointerY = (event.clientY / Math.max(1, height) - 0.5) * 2
  }

  function onScroll() {
    scrollY = window.scrollY
  }

  function onVisibility() {
    paused = document.visibilityState !== 'visible'
    if (!paused) start()
    else if (raf) {
      cancelAnimationFrame(raf)
      raf = 0
    }
  }

  watch(
    () => props.dark,
    () => {
      if (reduceMotion) draw(performance.now(), 16)
    }
  )

  onMounted(() => {
    resize()
    start()
    window.addEventListener('resize', onResize, { passive: true })
    window.addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    if (!reduceMotion && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      window.addEventListener('pointermove', onPointerMove, { passive: true })
    }
  })

  onBeforeUnmount(() => {
    if (raf) cancelAnimationFrame(raf)
    window.removeEventListener('resize', onResize)
    window.removeEventListener('scroll', onScroll)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pointermove', onPointerMove)
  })
</script>
