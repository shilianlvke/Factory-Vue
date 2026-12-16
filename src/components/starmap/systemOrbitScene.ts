/**
 * 3D 恒星系轨道场景：星图恒星系层级与开局候选页共用这一套实现。
 *
 * 轨道固定 15 条，全部与恒星同心；每条轨道在圆与椭圆之间随机，
 * 相邻轨道按半径递增排布并限制离心率，保证任意两条轨道都不相交
 * （外轨道的最小半径始终大于内轨道的最大半径），因此行星不会视觉相撞。
 */
import * as THREE from 'three'
import { PLANET_TYPES } from '@/features/arrival/app/data'
import { createPlanet, createStarSprite } from '@/features/arrival/app/engine/planets'

export const ORBIT_LANES = 15

const BIOME_SCENE: Record<string, string> = {
  lush: 'verdant',
  ocean: 'pelagic',
  desert: 'arid',
  frozen: 'cryo',
  rocky: 'relic',
  lava: 'volcanic',
  toxic: 'volcanic',
  gas: 'gas',
  barren: 'relic',
  crystal: 'crystal',
  radioactive: 'volcanic',
  superEarth: 'verdant'
}

const STAR_TINT: Record<string, string> = {
  yellow: '#ffd9a0',
  red: '#ff9c78',
  blue: '#9fd2ff',
  white: '#eaf4ff',
  green: '#b6f0c8'
}

export interface OrbitScenePlanet {
  /** 轨道序号，1 起，对应恒星系里的行星编号 */
  lane: number
  biome: string
  name?: string
  meta?: string
  satellites?: number
  accent?: string
  /** 不可落户/他人占据：降低亮度但仍可见 */
  dimmed?: boolean
}

export interface OrbitSceneInput {
  starClass?: string
  planets: OrbitScenePlanet[]
}

export interface OrbitSceneHandle {
  setSystem(input: OrbitSceneInput): void
  select(lane: number | null): void
  resize(): void
  dispose(): void
}

interface OrbitLane {
  index: number
  a: number
  b: number
  rotation: number
  line: THREE.LineLoop
  material: THREE.LineBasicMaterial
}

interface OrbitBody {
  lane: number
  planet: any
  holder: THREE.Group
  picker: THREE.Mesh
  label: THREE.Sprite
  angle: number
  speed: number
  dimmed: boolean
  satellites: Array<{ mesh: THREE.Mesh; radius: number; speed: number; phase: number; tilt: number }>
  miniOrbits: THREE.LineLoop[]
  accent: string
}

const rngOf = (seed: number) => {
  let state = seed || 1
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296
    return state / 4294967296
  }
}

const orbitPoint = (lane: OrbitLane, angle: number, out: THREE.Vector3): THREE.Vector3 => {
  const x = Math.cos(angle) * lane.a
  const z = Math.sin(angle) * lane.b
  return out.set(x * Math.cos(lane.rotation) - z * Math.sin(lane.rotation), 0, x * Math.sin(lane.rotation) + z * Math.cos(lane.rotation))
}

const sceneTypeOf = (biome: string) => {
  const id = BIOME_SCENE[biome] || 'verdant'
  return PLANET_TYPES.find(item => item.id === id) || PLANET_TYPES[0]
}

/** 标签贴图：小字宽高比固定，避免远近变形。 */
const createLabel = (text: string, accent = '#e0a061'): THREE.Sprite => {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 64
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.font = '600 26px "Inter", "Noto Sans SC", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = accent
  ctx.shadowColor = 'rgba(0,0,0,0.85)'
  ctx.shadowBlur = 8
  ctx.fillText(text, 128, 34)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }))
  sprite.scale.set(13, 3.25, 1)
  sprite.renderOrder = 4
  return sprite
}

export function createOrbitScene(
  host: HTMLElement,
  options: { onPick?: (lane: number | null) => void; labels?: boolean } = {}
): OrbitSceneHandle {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setClearColor(0x000000, 0)
  renderer.domElement.className = 'orbit-scene-canvas'
  host.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(42, 1, 1, 900)
  camera.position.set(0, 74, 96)
  camera.lookAt(0, 0, 0)

  scene.add(new THREE.AmbientLight(0x6f86a8, 1.1))
  const starLight = new THREE.PointLight(0xffd9a0, 2.6, 0, 1.6)
  scene.add(starLight)
  const rimLight = new THREE.DirectionalLight(0x8fb6ff, 0.7)
  rimLight.position.set(-40, 60, -30)
  scene.add(rimLight)

  // 背景星尘：只提供纵深，不参与交互
  const dustGeometry = new THREE.BufferGeometry()
  const dust = new Float32Array(540 * 3)
  const dustRng = rngOf(9137)
  for (let i = 0; i < 540; i += 1) {
    const radius = 140 + dustRng() * 320
    const theta = dustRng() * Math.PI * 2
    const phi = Math.acos(2 * dustRng() - 1)
    dust[i * 3] = radius * Math.sin(phi) * Math.cos(theta)
    dust[i * 3 + 1] = radius * Math.cos(phi) * 0.6
    dust[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta)
  }
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(dust, 3))
  const dustMaterial = new THREE.PointsMaterial({ color: 0x9fc4ff, size: 1.4, transparent: true, opacity: 0.55, depthWrite: false })
  const dustPoints = new THREE.Points(dustGeometry, dustMaterial)
  scene.add(dustPoints)

  const root = new THREE.Group()
  scene.add(root)

  const starGroup = new THREE.Group()
  const starCore = new THREE.Mesh(
    new THREE.SphereGeometry(5, 48, 32),
    new THREE.MeshBasicMaterial({ color: STAR_TINT.yellow })
  )
  starGroup.add(starCore)
  const starGlow = createStarSprite(64, STAR_TINT.yellow)
  starGroup.add(starGlow)
  root.add(starGroup)

  const lanes: OrbitLane[] = []
  const laneRng = rngOf(20260115)
  let radius = 10
  for (let i = 0; i < ORBIT_LANES; i += 1) {
    // 间距 ×1.16 大于最大离心率带来的 1/(1-0.12)，同心的椭圆之间不会相交
    const a = radius
    const b = a * (1 - (0.05 + laneRng() * 0.07))
    const rotation = laneRng() * Math.PI
    const points: THREE.Vector3[] = []
    const lane: OrbitLane = { index: i + 1, a, b, rotation, line: null as any, material: null as any }
    for (let s = 0; s <= 180; s += 1) {
      points.push(orbitPoint(lane, (s / 180) * Math.PI * 2, new THREE.Vector3()))
    }
    const material = new THREE.LineBasicMaterial({ color: 0x8aa6c8, transparent: true, opacity: 0.16 })
    const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), material)
    lane.line = line
    lane.material = material
    root.add(line)
    lanes.push(lane)
    radius *= 1.16
  }

  let bodies: OrbitBody[] = []
  let selectedLane: number | null = null
  let hoveredLane: number | null = null
  let starTint = STAR_TINT.yellow ?? '#ffd9a0'
  let labelsVisible = options.labels !== false
  let disposed = false
  let frame = 0
  let clock = 0
  let last = performance.now()

  const resize = () => {
    const width = Math.max(1, host.clientWidth)
    const height = Math.max(1, host.clientHeight)
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    // 窄屏时拉远，保证 15 条轨道都在画面内
    const fit = Math.max(1, 1.5 / Math.max(0.55, camera.aspect))
    camera.position.set(0, 74 * fit, 96 * fit)
    camera.lookAt(0, 0, 0)
    camera.updateProjectionMatrix()
  }

  const clearBodies = () => {
    for (const body of bodies) {
      root.remove(body.holder)
      body.picker.geometry.dispose()
      ;(body.picker.material as THREE.Material).dispose()
      const labelMaterial = body.label.material as THREE.SpriteMaterial
      labelMaterial.map?.dispose()
      labelMaterial.dispose()
      body.holder.traverse(node => {
        const mesh = node as THREE.Mesh
        if (mesh.geometry) mesh.geometry.dispose()
        const material = mesh.material as THREE.Material | THREE.Material[] | undefined
        if (Array.isArray(material)) material.forEach(item => item.dispose())
        else material?.dispose()
      })
      body.miniOrbits.forEach(orbit => {
        orbit.geometry.dispose()
        ;(orbit.material as THREE.Material).dispose()
      })
    }
    bodies = []
  }

  const buildBodies = (input: OrbitSceneInput) => {
    clearBodies()
    const planets = [...input.planets].sort((a, b) => a.lane - b.lane)
    for (const planet of planets) {
      if (planet.lane < 1 || planet.lane > ORBIT_LANES) continue
      const lane = lanes[planet.lane - 1]!
      const accent = planet.accent || '#e0a061'
      const type = sceneTypeOf(planet.biome)
      const radiusScale = 0.9 + ((planet.lane * 37) % 11) / 22
      const bodyRadius = 1.5 * radiusScale
      const rendered = createPlanet({
        radius: bodyRadius,
        type,
        seed: 1.4 + planet.lane * 1.31,
        segments: 40,
        cloudOpacity: 0.28,
        atmosphere: 0.85,
        rotation: 0.008
      })
      if (planet.dimmed) {
        rendered.group.traverse(node => {
          const mesh = node as THREE.Mesh
          const material = mesh.material as THREE.Material & { opacity?: number; transparent?: boolean }
          if (material && 'opacity' in material) {
            material.transparent = true
            material.opacity = 0.55
          }
        })
      }
      const holder = new THREE.Group()
      holder.add(rendered.group)
      root.add(holder)

      const picker = new THREE.Mesh(
        new THREE.SphereGeometry(Math.max(3.2, bodyRadius * 2.4), 12, 10),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
      )
      holder.add(picker)

      const label = createLabel(planet.name || `P-${String(planet.lane).padStart(2, '0')}`, accent)
      label.position.set(0, bodyRadius + 2.6, 0)
      label.visible = labelsVisible && !planet.dimmed
      holder.add(label)

      const satellites: OrbitBody['satellites'] = []
      const miniOrbits: THREE.LineLoop[] = []
      const count = Math.min(3, Math.max(0, Math.floor(planet.satellites ?? 0)))
      for (let i = 0; i < count; i += 1) {
        const orbitRadius = bodyRadius * (2.1 + i * 0.62)
        const tilt = (i - 1) * 0.5
        const moon = new THREE.Mesh(
          new THREE.SphereGeometry(Math.max(0.24, bodyRadius * 0.2), 12, 10),
          new THREE.MeshStandardMaterial({ color: 0xc9d4e4, roughness: 0.9, metalness: 0.02 })
        )
        holder.add(moon)
        const points: THREE.Vector3[] = []
        for (let s = 0; s <= 64; s += 1) {
          const angle = (s / 64) * Math.PI * 2
          points.push(new THREE.Vector3(Math.cos(angle) * orbitRadius, Math.sin(angle) * orbitRadius * Math.sin(tilt), Math.sin(angle) * orbitRadius * Math.cos(tilt) * 0.6))
        }
        const orbit = new THREE.LineLoop(
          new THREE.BufferGeometry().setFromPoints(points),
          new THREE.LineBasicMaterial({ color: 0x9fb8d8, transparent: true, opacity: 0.22 })
        )
        holder.add(orbit)
        miniOrbits.push(orbit)
        satellites.push({
          mesh: moon,
          radius: orbitRadius,
          speed: 0.9 / (1 + i * 0.4),
          phase: i * 2.1 + planet.lane,
          tilt
        })
      }

      bodies.push({
        lane: planet.lane,
        planet: rendered,
        holder,
        picker,
        label,
        angle: ((planet.lane * 2.399) % (Math.PI * 2)),
        // 内圈快、外圈慢，速度随轨道半径衰减，同系里互不相同
        speed: 0.22 / Math.sqrt(lane.a / 12) * (0.86 + ((planet.lane * 13) % 7) / 25),
        dimmed: Boolean(planet.dimmed),
        satellites,
        miniOrbits,
        accent
      })
    }
    applyHighlight()
  }

  const applyHighlight = () => {
    for (const body of bodies) {
      const lane = lanes[body.lane - 1]
      if (!lane) continue
      const active = body.lane === hoveredLane || body.lane === selectedLane
      body.holder.scale.setScalar(active ? 1.18 : 1)
      lane.material.opacity = body.lane === selectedLane ? 0.62 : active ? 0.4 : 0.16
      lane.material.color.set(body.lane === selectedLane ? new THREE.Color(body.accent) : new THREE.Color(0x8aa6c8))
      // 不可落户的候选行星不挂常驻标签，选中或悬停时才显示
      body.label.visible = labelsVisible && (!body.dimmed || active)
    }
  }

  const setSystem = (input: OrbitSceneInput) => {
    starTint = STAR_TINT[String(input.starClass || 'yellow')] ?? STAR_TINT.yellow ?? '#ffd9a0'
    ;(starCore.material as THREE.MeshBasicMaterial).color.set(starTint)
    starLight.color.set(starTint)
    starGlow.material.color.set(starTint)
    buildBodies(input)
  }

  const select = (lane: number | null) => {
    selectedLane = lane
    applyHighlight()
  }

  const pointerToNdc = (event: PointerEvent) => {
    const rect = renderer.domElement.getBoundingClientRect()
    return new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
  }

  const pick = (event: PointerEvent): number | null => {
    if (!bodies.length) return null
    const raycaster = new THREE.Raycaster()
    raycaster.setFromCamera(pointerToNdc(event), camera)
    const hit = raycaster.intersectObjects(bodies.map(body => body.picker), false)[0]
    if (!hit) return null
    const body = bodies.find(item => item.picker === hit.object)
    return body ? body.lane : null
  }

  const onPointerMove = (event: PointerEvent) => {
    const lane = pick(event)
    if (lane === hoveredLane) return
    hoveredLane = lane
    renderer.domElement.style.cursor = lane ? 'pointer' : 'grab'
    applyHighlight()
  }

  const onPointerLeave = () => {
    if (hoveredLane === null) return
    hoveredLane = null
    applyHighlight()
  }

  const onClick = (event: PointerEvent) => {
    options.onPick?.(pick(event))
  }

  renderer.domElement.addEventListener('pointermove', onPointerMove)
  renderer.domElement.addEventListener('pointerleave', onPointerLeave)
  renderer.domElement.addEventListener('click', onClick)

  const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null
  observer?.observe(host)
  resize()

  const tick = () => {
    if (disposed) return
    frame = requestAnimationFrame(tick)
    const now = performance.now()
    const dt = Math.min(0.06, (now - last) / 1000)
    last = now
    clock += dt
    starCore.scale.setScalar(1 + Math.sin(clock * 1.1) * 0.02)
    starGlow.scale.setScalar(64 + Math.sin(clock * 0.7) * 2)
    dustPoints.rotation.y += dt * 0.008
    for (const body of bodies) {
      const lane = lanes[body.lane - 1]
      if (!lane) continue
      body.angle += dt * body.speed
      const point = orbitPoint(lane, body.angle, new THREE.Vector3())
      body.holder.position.copy(point)
      body.planet.update(dt, clock + body.lane)
      for (const satellite of body.satellites) {
        const angle = body.angle * 2 + clock * satellite.speed + satellite.phase
        satellite.mesh.position.set(
          Math.cos(angle) * satellite.radius,
          Math.sin(angle) * satellite.radius * Math.sin(satellite.tilt),
          Math.sin(angle) * satellite.radius * Math.cos(satellite.tilt) * 0.6
        )
      }
    }
    renderer.render(scene, camera)
  }
  tick()

  const dispose = () => {
    disposed = true
    cancelAnimationFrame(frame)
    observer?.disconnect()
    renderer.domElement.removeEventListener('pointermove', onPointerMove)
    renderer.domElement.removeEventListener('pointerleave', onPointerLeave)
    renderer.domElement.removeEventListener('click', onClick)
    clearBodies()
    for (const lane of lanes) {
      lane.line.geometry.dispose()
      lane.material.dispose()
    }
    starCore.geometry.dispose()
    ;(starCore.material as THREE.Material).dispose()
    const glowMaterial = starGlow.material as THREE.SpriteMaterial
    glowMaterial.map?.dispose()
    glowMaterial.dispose()
    dustGeometry.dispose()
    dustMaterial.dispose()
    renderer.dispose()
    renderer.domElement.remove()
  }

  return { setSystem, select, resize, dispose }
}
