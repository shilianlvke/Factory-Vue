<template>
  <div ref="root" class="local-map" @pointerdown="onPointerDown" @pointermove="onPointerMove" @pointerup="onPointerUp" @pointercancel="onPointerUp" @wheel.prevent="onWheel" @contextmenu.prevent>
    <canvas ref="canvas" class="local-map-canvas" />
    <div class="local-map-hud">
      <span>{{ systems.length }} 个恒星系</span>
      <span>{{ maxHops }} 跳网络</span>
      <span>曲速 {{ warpRangeLy }} ly</span>
    </div>
    <div class="local-map-network-note" aria-hidden="true">
      <span><i class="is-solid" />最近邻实线</span>
      <span><i class="is-dashed" />第 5 跳后方向</span>
    </div>
    <div class="local-map-legend" aria-hidden="true">
      <span v-for="item in legend" :key="item.key"><i :style="{ background: item.color, boxShadow: `0 0 8px ${item.color}` }" />{{ item.label }}</span>
    </div>
    <div v-if="systems.length === 0" class="local-map-empty">网络中没有恒星系</div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type {
  StarmapLocalFrontierView,
  StarmapLocalLinkView,
  StarmapLocalSystemView
} from '@/core/protocol'

const props = defineProps<{
  systems: StarmapLocalSystemView[]
  links: StarmapLocalLinkView[]
  frontier: StarmapLocalFrontierView[]
  anchor: { system: string; position: { x: number; y: number; z: number } } | null
  selectedSystem?: string
  extentLy: number
  warpRangeLy: number
  maxHops: number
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

const STAR_RGB: Record<string, [number, number, number]> = {
  yellow: [240, 201, 106],
  red: [217, 112, 95],
  green: [114, 214, 166],
  white: [223, 233, 247],
  blue: [119, 169, 255]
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
let frame = 0
let width = 1
let height = 1
let dpr = 1
let yaw = -0.7
let pitch = 0.58
let zoom = 1
let dragging = false
let moved = false
let pointerX = 0
let pointerY = 0

interface ProjectedPoint {
  x: number
  y: number
  depth: number
  depthT: number
  perspective: number
}

const projected = new Map<string, ProjectedPoint>()

const sceneRadius = computed(() => Math.max(5, props.extentLy || 5))
const cameraDistance = (): number => sceneRadius.value * 2.15

const project = (x: number, y: number, z: number): ProjectedPoint => {
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  const cp = Math.cos(pitch)
  const sp = Math.sin(pitch)
  const x1 = x * cy - y * sy
  const y1 = x * sy + y * cy
  const y2 = y1 * cp - z * sp
  const z2 = y1 * sp + z * cp
  const camera = cameraDistance()
  const clampedDepth = Math.max(-camera * 0.55, Math.min(camera * 0.55, z2))
  const perspective = camera / (camera - clampedDepth)
  const scale = (Math.min(width, height) * 0.4 * zoom) / sceneRadius.value
  const depthT = Math.max(0, Math.min(1, (z2 + sceneRadius.value) / (sceneRadius.value * 2)))
  return {
    x: width / 2 + x1 * scale * perspective,
    y: height / 2 - y2 * scale * perspective,
    depth: z2,
    depthT,
    perspective
  }
}

const rgba = (rgb: [number, number, number], alpha: number): string =>
  `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`

let dustKey = ''
let dust: Array<{ x: number; y: number; z: number }> = []
const ensureDust = (seedText: string): void => {
  if (dustKey === seedText) return
  dustKey = seedText
  let seed = 2166136261
  for (let index = 0; index < seedText.length; index += 1) {
    seed ^= seedText.charCodeAt(index)
    seed = Math.imul(seed, 16777619) >>> 0
  }
  const random = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  dust = Array.from({ length: 230 }, () => {
    const radius = sceneRadius.value * (0.42 + random() * 1.18)
    const theta = random() * Math.PI * 2
    const cosPhi = random() * 2 - 1
    const sinPhi = Math.sqrt(1 - cosPhi * cosPhi)
    return {
      x: radius * sinPhi * Math.cos(theta),
      y: radius * sinPhi * Math.sin(theta),
      z: radius * cosPhi
    }
  })
}

const drawDust = (context: CanvasRenderingContext2D): void => {
  for (const point of dust) {
    const screen = project(point.x, point.y, point.z)
    const size = 0.35 + screen.depthT * 0.9
    context.beginPath()
    context.arc(screen.x, screen.y, size, 0, Math.PI * 2)
    context.fillStyle = `rgba(154, 186, 226, ${0.045 + screen.depthT * 0.13})`
    context.fill()
  }
}

const shellRing = (
  context: CanvasRenderingContext2D,
  radius: number,
  z: number,
  color: string,
  lineWidth: number,
  dash: number[]
): void => {
  const planar = Math.sqrt(Math.max(0, radius * radius - z * z))
  context.beginPath()
  for (let index = 0; index <= 72; index += 1) {
    const angle = (index / 72) * Math.PI * 2
    const point = project(Math.cos(angle) * planar, Math.sin(angle) * planar, z)
    if (index === 0) context.moveTo(point.x, point.y)
    else context.lineTo(point.x, point.y)
  }
  context.closePath()
  context.setLineDash(dash)
  context.strokeStyle = color
  context.lineWidth = lineWidth
  context.stroke()
  context.setLineDash([])
}

const drawPlane = (context: CanvasRenderingContext2D): void => {
  const outer = sceneRadius.value
  for (const factor of [0.25, 0.5, 0.75, 1]) {
    shellRing(
      context,
      outer * factor,
      0,
      `rgba(93, 133, 189, ${factor === 1 ? 0.11 : 0.05})`,
      0.7,
      factor === 1 ? [2, 9] : []
    )
  }
  for (let index = 0; index < 8; index += 1) {
    const angle = (index / 8) * Math.PI * 2
    const inner = project(Math.cos(angle) * outer * 0.18, Math.sin(angle) * outer * 0.18, 0)
    const end = project(Math.cos(angle) * outer, Math.sin(angle) * outer, 0)
    context.beginPath()
    context.moveTo(inner.x, inner.y)
    context.lineTo(end.x, end.y)
    context.strokeStyle = 'rgba(93, 133, 189, 0.045)'
    context.lineWidth = 0.7
    context.stroke()
  }
}

const drawVolume = (context: CanvasRenderingContext2D): void => {
  const outer = sceneRadius.value
  for (const factor of [0.46, 0.72, 1]) {
    const radius = outer * factor
    const alpha = factor === 1 ? 0.16 : 0.075
    for (const latitude of [-0.55, 0, 0.55]) {
      shellRing(
        context,
        radius,
        radius * latitude,
        `rgba(94, 142, 202, ${alpha})`,
        0.9,
        factor === 1 ? [3, 7] : []
      )
    }
  }

  for (const angle of [0, Math.PI / 2]) {
    const meridian = outer * 0.96
    context.beginPath()
    for (let index = 0; index <= 72; index += 1) {
      const rotation = (index / 72) * Math.PI * 2
      const point = project(
        Math.cos(rotation) * meridian * Math.cos(angle),
        Math.sin(rotation) * meridian,
        Math.cos(rotation) * meridian * Math.sin(angle)
      )
      if (index === 0) context.moveTo(point.x, point.y)
      else context.lineTo(point.x, point.y)
    }
    context.strokeStyle = 'rgba(94, 142, 202, 0.09)'
    context.lineWidth = 0.8
    context.stroke()
  }

  if (props.warpRangeLy > 0) {
    const warpRadius = Math.min(props.warpRangeLy, outer * 0.98)
    for (const latitude of [-0.5, 0, 0.5]) {
      shellRing(
        context,
        warpRadius,
        warpRadius * latitude,
        'rgba(216, 169, 94, 0.14)',
        0.9,
        [4, 7]
      )
    }
  }
}

const drawFrontier = (context: CanvasRenderingContext2D): void => {
  const byKey = new Map(props.systems.map(system => [system.system, system]))
  const anchorPosition = props.anchor?.position ?? { x: 0, y: 0, z: 0 }
  for (const ray of props.frontier) {
    const from = byKey.get(ray.from)
    const fromPoint = projected.get(ray.from)
    if (!from || !fromPoint) continue
    const target = project(
      from.position.x - anchorPosition.x + ray.direction.x * ray.lengthLy,
      from.position.y - anchorPosition.y + ray.direction.y * ray.lengthLy,
      from.position.z - anchorPosition.z + ray.direction.z * ray.lengthLy
    )
    context.beginPath()
    context.moveTo(fromPoint.x, fromPoint.y)
    context.lineTo(target.x, target.y)
    context.setLineDash([2, 5])
    context.strokeStyle = 'rgba(158, 190, 226, 0.42)'
    context.lineWidth = 1
    context.stroke()
    context.setLineDash([])

    const angle = Math.atan2(target.y - fromPoint.y, target.x - fromPoint.x)
    context.beginPath()
    context.moveTo(target.x, target.y)
    context.lineTo(target.x - Math.cos(angle - 0.5) * 4.5, target.y - Math.sin(angle - 0.5) * 4.5)
    context.moveTo(target.x, target.y)
    context.lineTo(target.x - Math.cos(angle + 0.5) * 4.5, target.y - Math.sin(angle + 0.5) * 4.5)
    context.strokeStyle = 'rgba(158, 190, 226, 0.36)'
    context.stroke()
  }
}

const drawLinks = (context: CanvasRenderingContext2D): void => {
  const byKey = new Map(props.systems.map(system => [system.system, system]))
  const segments = props.links
    .map(link => {
      const from = projected.get(link.from)
      const to = projected.get(link.to)
      const fromSystem = byKey.get(link.from)
      const toSystem = byKey.get(link.to)
      if (!from || !to || !fromSystem || !toSystem) return null
      return { from, to, fromSystem, toSystem, depthT: (from.depthT + to.depthT) / 2 }
    })
    .filter((segment): segment is NonNullable<typeof segment> => segment !== null)
    .sort((left, right) => left.depthT - right.depthT)

  for (const segment of segments) {
    const visitedLink = segment.fromSystem.visited && segment.toSystem.visited
    const rgb: [number, number, number] = visitedLink ? [104, 211, 168] : [126, 174, 228]
    const alpha = 0.08 + segment.depthT * 0.24
    context.beginPath()
    context.moveTo(segment.from.x, segment.from.y)
    context.lineTo(segment.to.x, segment.to.y)
    context.strokeStyle = rgba(rgb, alpha * 0.26)
    context.lineWidth = 3.4
    context.stroke()
    context.strokeStyle = rgba(rgb, alpha)
    context.lineWidth = 0.6 + segment.depthT * 0.9
    context.stroke()
  }
}

const drawSelectedPath = (context: CanvasRenderingContext2D): void => {
  if (!props.selectedSystem) return
  const parent = new Map(props.links.map(link => [link.to, link.from]))
  const path: string[] = []
  let cursor: string | undefined = props.selectedSystem
  while (cursor) {
    path.push(cursor)
    cursor = parent.get(cursor)
    if (path.length > props.maxHops + 1) break
  }
  if (path.length < 2) return
  path.reverse()
  context.beginPath()
  for (let index = 0; index < path.length; index += 1) {
    const point = projected.get(path[index]!)
    if (!point) continue
    if (index === 0) context.moveTo(point.x, point.y)
    else context.lineTo(point.x, point.y)
  }
  context.strokeStyle = 'rgba(240, 201, 106, 0.18)'
  context.lineWidth = 4
  context.stroke()
  context.strokeStyle = 'rgba(240, 201, 106, 0.72)'
  context.lineWidth = 1.1
  context.stroke()
}

const drawNode = (
  context: CanvasRenderingContext2D,
  system: StarmapLocalSystemView,
  point: ProjectedPoint
): void => {
  const color = STAR_COLOR[system.starClass] ?? STAR_COLOR.white!
  const rgb = STAR_RGB[system.starClass] ?? STAR_RGB.white!
  const selected = system.system === props.selectedSystem
  const anchor = system.system === props.anchor?.system
  const baseSize = 1.7 + point.depthT * 3.1
  const glowRadius = 7 + point.depthT * 11
  const opacity = (system.visited ? 0.76 : 0.4) + point.depthT * 0.24

  const glow = context.createRadialGradient(point.x, point.y, 0, point.x, point.y, glowRadius)
  glow.addColorStop(0, rgba(rgb, 0.32 * opacity))
  glow.addColorStop(0.42, rgba(rgb, 0.12 * opacity))
  glow.addColorStop(1, rgba(rgb, 0))
  context.beginPath()
  context.arc(point.x, point.y, glowRadius, 0, Math.PI * 2)
  context.fillStyle = glow
  context.fill()

  context.beginPath()
  context.arc(point.x, point.y, baseSize, 0, Math.PI * 2)
  context.fillStyle = color
  context.globalAlpha = opacity
  context.fill()
  context.globalAlpha = 1

  if (system.scanned || system.registered) {
    context.beginPath()
    context.arc(point.x, point.y, baseSize + 2.2 + point.depthT * 1.2, 0, Math.PI * 2)
    context.strokeStyle = `rgba(104, 211, 168, ${0.34 + point.depthT * 0.3})`
    context.lineWidth = 0.9
    context.stroke()
  }

  if (anchor) {
    context.beginPath()
    context.arc(point.x, point.y, baseSize + 4.5, 0, Math.PI * 2)
    context.strokeStyle = 'rgba(104, 211, 168, 0.95)'
    context.lineWidth = 1.4
    context.stroke()
  }

  if (selected) {
    context.beginPath()
    context.arc(point.x, point.y, baseSize + 7, 0, Math.PI * 2)
    context.strokeStyle = 'rgba(240, 201, 106, 0.92)'
    context.lineWidth = 1.2
    context.stroke()
    context.beginPath()
    context.arc(point.x, point.y, baseSize + 10.5, 0, Math.PI * 2)
    context.strokeStyle = 'rgba(240, 201, 106, 0.24)'
    context.lineWidth = 0.8
    context.stroke()
  }

  if (anchor) {
    const labelX = point.x + 10
    const labelY = point.y + 14
    context.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace'
    const labelWidth = context.measureText('A').width + 6
    context.fillStyle = 'rgba(4, 10, 18, 0.82)'
    context.fillRect(labelX - 3, labelY - 9, labelWidth, 12)
    context.strokeStyle = 'rgba(104, 211, 168, 0.5)'
    context.lineWidth = 0.7
    context.strokeRect(labelX - 3, labelY - 9, labelWidth, 12)
    context.fillStyle = 'rgba(159, 238, 208, 0.96)'
    context.fillText('A', labelX, labelY)
  }
}

const drawNodes = (context: CanvasRenderingContext2D): void => {
  const ordered = props.systems
    .map(system => ({ system, point: projected.get(system.system) }))
    .filter((entry): entry is { system: StarmapLocalSystemView; point: ProjectedPoint } => Boolean(entry.point))
    .sort((left, right) => left.point.depthT - right.point.depthT)
  for (const entry of ordered) drawNode(context, entry.system, entry.point)
}

const draw = (): void => {
  frame = 0
  const element = canvas.value
  const context = element?.getContext('2d')
  if (!element || !context) return
  context.setTransform(dpr, 0, 0, dpr, 0, 0)
  context.clearRect(0, 0, width, height)

  const anchorPosition = props.anchor?.position ?? { x: 0, y: 0, z: 0 }
  ensureDust(`${props.anchor?.system ?? 'empty'}:${sceneRadius.value}`)
  projected.clear()
  for (const system of props.systems) {
    projected.set(
      system.system,
      project(
        system.position.x - anchorPosition.x,
        system.position.y - anchorPosition.y,
        system.position.z - anchorPosition.z
      )
    )
  }

  drawDust(context)
  drawPlane(context)
  drawVolume(context)
  drawFrontier(context)
  drawLinks(context)
  drawSelectedPath(context)
  drawNodes(context)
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
  pitch = Math.max(-1.3, Math.min(1.3, pitch + dy * 0.006))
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
  let best = 16
  for (const system of props.systems) {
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
  () => [props.systems, props.links, props.frontier, props.selectedSystem, props.extentLy, props.warpRangeLy],
  schedule,
  { deep: false }
)
</script>

<style scoped>
.local-map {
  position: absolute;
  inset: 0;
  overflow: hidden;
  cursor: grab;
  touch-action: none;
  background:
    radial-gradient(ellipse at 50% 48%, rgba(52, 96, 158, 0.2), transparent 52%),
    radial-gradient(circle at 74% 18%, rgba(189, 131, 74, 0.08), transparent 34%),
    radial-gradient(circle at 22% 82%, rgba(49, 112, 104, 0.09), transparent 38%),
    #040811;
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

.local-map-network-note {
  position: absolute;
  bottom: 26px;
  left: 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: rgba(230, 237, 246, 0.5);
  font-size: 10px;
  letter-spacing: 0.03em;
  pointer-events: none;
}

.local-map-network-note span {
  display: flex;
  align-items: center;
  gap: 7px;
}

.local-map-network-note i {
  display: inline-block;
  width: 18px;
  height: 1px;
}

.local-map-network-note i.is-solid {
  background: rgba(126, 174, 228, 0.62);
}

.local-map-network-note i.is-dashed {
  background: repeating-linear-gradient(
    to right,
    rgba(158, 190, 226, 0.62) 0 3px,
    transparent 3px 6px
  );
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

@media (max-width: 900px) {
  .local-map-legend {
    display: none;
  }
}
</style>
