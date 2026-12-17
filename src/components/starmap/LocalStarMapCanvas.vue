<template>
  <div ref="root" class="local-map" @pointerdown="onPointerDown" @pointermove="onPointerMove" @pointerup="onPointerUp" @pointercancel="onPointerUp" @wheel.prevent="onWheel" @contextmenu.prevent>
    <canvas ref="canvas" class="local-map-canvas" />
    <div class="local-map-hud">
      <span>{{ systems.length }} 颗恒星</span>
      <span>视野 {{ radiusLy }} ly</span>
      <span>曲速 {{ warpRangeLy }} ly</span>
    </div>
    <label class="local-map-slice">
      <span>银道面切片 ±{{ sliceLy }} ly</span>
      <input v-model.number="sliceLy" type="range" min="4" :max="Math.max(4, Math.round(radiusLy))" step="1" />
    </label>
    <div class="local-map-legend" aria-hidden="true">
      <span v-for="item in legend" :key="item.key"><i :style="{ background: item.color, boxShadow: `0 0 8px ${item.color}` }" />{{ item.label }}</span>
    </div>
    <div v-if="systems.length === 0" class="local-map-empty">视野内没有恒星</div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { StarmapLocalSystemView } from '@/core/protocol'

const props = defineProps<{
  systems: StarmapLocalSystemView[]
  anchor: { system: string; position: { x: number; y: number; z: number } } | null
  selectedSystem?: string
  radiusLy: number
  warpRangeLy: number
}>()

const emit = defineEmits<{
  (event: 'select', system: StarmapLocalSystemView): void
}>()

const STAR_COLOR: Record<string, string> = {
  yellow: '#f0c96a',
  red: '#d9705f',
  green: '#72d6a6',
  white: '#dfe9f7',
  blue: '#77a9ff'
}

const legend = [
  { key: 'yellow', label: '黄矮星', color: STAR_COLOR.yellow },
  { key: 'red', label: '红矮星', color: STAR_COLOR.red },
  { key: 'green', label: '绿星', color: STAR_COLOR.green },
  { key: 'white', label: '白矮星', color: STAR_COLOR.white },
  { key: 'blue', label: '蓝巨星', color: STAR_COLOR.blue }
]

const root = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const sliceLy = ref(50)
let frame = 0
let width = 1
let height = 1
let dpr = 1
let yaw = -0.55
let pitch = 0.95
let zoom = 1
let dragging = false
let moved = false
let pointerX = 0
let pointerY = 0

const projected = new Map<string, { x: number; y: number; depth: number }>()

const project = (x: number, y: number, z: number): { x: number; y: number; depth: number } => {
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  const cp = Math.cos(pitch)
  const sp = Math.sin(pitch)
  const x1 = x * cy - y * sy
  const y1 = x * sy + y * cy
  const y2 = y1 * cp - z * sp
  const z2 = y1 * sp + z * cp
  const scale = (Math.min(width, height) * 0.42 * zoom) / Math.max(10, props.radiusLy)
  return { x: width / 2 + x1 * scale, y: height / 2 - y2 * scale, depth: z2 }
}

const visible = computed(() => {
  const anchor = props.anchor?.position ?? { x: 0, y: 0, z: 0 }
  return props.systems.filter(system => Math.abs(system.position.z - anchor.z) <= sliceLy.value)
})

const draw = (): void => {
  frame = 0
  const element = canvas.value
  const context = element?.getContext('2d')
  if (!element || !context) return
  context.setTransform(dpr, 0, 0, dpr, 0, 0)
  context.clearRect(0, 0, width, height)

  const anchorPosition = props.anchor?.position ?? { x: 0, y: 0, z: 0 }
  projected.clear()
  context.save()
  context.translate(width / 2, height / 2)

  const scale = (Math.min(width, height) * 0.42 * zoom) / Math.max(10, props.radiusLy)
  context.lineWidth = 1
  context.strokeStyle = 'rgba(127, 166, 214, 0.18)'
  context.beginPath()
  context.arc(0, 0, props.radiusLy * scale, 0, Math.PI * 2)
  context.stroke()
  context.strokeStyle = 'rgba(216, 169, 94, 0.24)'
  context.setLineDash([5, 6])
  context.beginPath()
  context.arc(0, 0, props.warpRangeLy * scale, 0, Math.PI * 2)
  context.stroke()
  context.setLineDash([])
  context.restore()

  for (const system of visible.value) {
    const point = project(
      system.position.x - anchorPosition.x,
      system.position.y - anchorPosition.y,
      system.position.z - anchorPosition.z
    )
    projected.set(system.system, point)
    const selected = system.system === props.selectedSystem
    const color = STAR_COLOR[system.starClass] ?? '#dfe9f7'
    const size = selected ? 4.4 : system.scanned ? 2.6 : 1.8
    context.beginPath()
    context.arc(point.x, point.y, size, 0, Math.PI * 2)
    context.fillStyle = color
    context.globalAlpha = system.visited ? 1 : 0.72
    context.fill()
    context.globalAlpha = 1
    if (system.scanned || system.registered) {
      context.strokeStyle = 'rgba(104, 211, 168, 0.55)'
      context.beginPath()
      context.arc(point.x, point.y, size + 2.4, 0, Math.PI * 2)
      context.stroke()
    }
    if (selected) {
      context.strokeStyle = 'rgba(240, 201, 106, 0.9)'
      context.beginPath()
      context.arc(point.x, point.y, 9, 0, Math.PI * 2)
      context.stroke()
    }
  }

  const anchorPoint = project(0, 0, 0)
  context.strokeStyle = 'rgba(104, 211, 168, 0.9)'
  context.lineWidth = 1.4
  context.beginPath()
  context.arc(anchorPoint.x, anchorPoint.y, 5, 0, Math.PI * 2)
  context.stroke()
  context.fillStyle = '#68d3a8'
  context.beginPath()
  context.arc(anchorPoint.x, anchorPoint.y, 2, 0, Math.PI * 2)
  context.fill()

  const selected = props.selectedSystem ? projected.get(props.selectedSystem) : undefined
  if (selected) {
    context.strokeStyle = 'rgba(216, 169, 94, 0.6)'
    context.setLineDash([4, 5])
    context.beginPath()
    context.moveTo(anchorPoint.x, anchorPoint.y)
    context.lineTo(selected.x, selected.y)
    context.stroke()
    context.setLineDash([])
  }
}

const schedule = (): void => {
  if (frame) return
  frame = requestAnimationFrame(draw)
}

const resize = (): void => {
  const element = canvas.value
  if (!element) return
  dpr = window.devicePixelRatio || 1
  width = root.value?.clientWidth || 1
  height = root.value?.clientHeight || 1
  element.width = Math.round(width * dpr)
  element.height = Math.round(height * dpr)
  schedule()
}

const onPointerDown = (event: PointerEvent): void => {
  dragging = true
  moved = false
  pointerX = event.clientX
  pointerY = event.clientY
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

const onPointerMove = (event: PointerEvent): void => {
  if (!dragging) return
  const dx = event.clientX - pointerX
  const dy = event.clientY - pointerY
  if (Math.abs(dx) + Math.abs(dy) > 3) moved = true
  pointerX = event.clientX
  pointerY = event.clientY
  yaw -= dx * 0.006
  pitch = Math.max(-1.45, Math.min(1.45, pitch + dy * 0.006))
  schedule()
}

const onPointerUp = (event: PointerEvent): void => {
  dragging = false
  if (moved) return
  const rect = canvas.value?.getBoundingClientRect()
  if (!rect) return
  const x = event.clientX - rect.left
  const y = event.clientY - rect.top
  let nearest: StarmapLocalSystemView | null = null
  let best = 14
  for (const system of visible.value) {
    const point = projected.get(system.system)
    if (!point) continue
    const distance = Math.hypot(point.x - x, point.y - y)
    if (distance < best) {
      best = distance
      nearest = system
    }
  }
  if (nearest) emit('select', nearest)
}

const onWheel = (event: WheelEvent): void => {
  zoom = Math.max(0.4, Math.min(3.5, zoom * (event.deltaY > 0 ? 0.9 : 1.1)))
  schedule()
}

let observer: ResizeObserver | null = null
onMounted(() => {
  resize()
  observer = new ResizeObserver(resize)
  if (root.value) observer.observe(root.value)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  if (frame) cancelAnimationFrame(frame)
})

watch(
  () => props.radiusLy,
  value => {
    if (sliceLy.value > value) sliceLy.value = value
  },
  { immediate: true }
)
watch(() => [props.systems, props.selectedSystem, props.radiusLy, props.warpRangeLy, sliceLy.value], schedule, { deep: false })
</script>

<style scoped>
.local-map {
  position: absolute;
  inset: 0;
  overflow: hidden;
  cursor: grab;
  background:
    radial-gradient(circle at 50% 44%, rgba(86, 131, 194, 0.14), transparent 44%),
    radial-gradient(circle at 78% 22%, rgba(189, 131, 74, 0.08), transparent 34%),
    #05080f;
}

.local-map:active {
  cursor: grabbing;
}

.local-map-canvas {
  display: block;
  width: 100%;
  height: 100%;
}

.local-map-hud {
  position: absolute;
  top: 86px;
  left: 18px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  color: rgba(230, 237, 246, 0.62);
  font-size: 11px;
  letter-spacing: 0.04em;
  pointer-events: none;
}

.local-map-slice {
  position: absolute;
  bottom: 26px;
  left: 18px;
  display: flex;
  width: 190px;
  flex-direction: column;
  gap: 5px;
  color: rgba(230, 237, 246, 0.62);
  font-size: 10px;
}

.local-map-slice input {
  width: 100%;
  accent-color: #d8a95e;
}

.local-map-legend {
  position: absolute;
  right: 18px;
  bottom: 26px;
  display: flex;
  gap: 12px;
  color: rgba(230, 237, 246, 0.62);
  font-size: 10px;
}

.local-map-legend span {
  display: flex;
  align-items: center;
  gap: 5px;
}

.local-map-legend i {
  display: inline-block;
  width: 5px;
  height: 5px;
  border-radius: 50%;
}

.local-map-empty {
  position: absolute;
  top: 50%;
  left: 50%;
  color: rgba(143, 160, 181, 0.8);
  font-size: 12px;
  transform: translate(-50%, -50%);
}
</style>
