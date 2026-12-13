/* ============================================================
   engine · random deep-space events
   ============================================================ */

import * as THREE from 'three'
import { EVENT_COPY } from '../data'
import { createStarSprite } from './planets'

const TYPES = ['comet', 'meteor', 'flare', 'signal', 'derelict', 'eclipse', 'swarm', 'aurora']
const WEIGHTS = { comet: 22, meteor: 18, flare: 14, signal: 14, derelict: 12, eclipse: 8, swarm: 8, aurora: 4 }

function makeDotTexture() {
  const c = document.createElement('canvas')
  c.width = 64
  c.height = 64
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.25, 'rgba(255,255,255,0.85)')
  g.addColorStop(0.55, 'rgba(255,255,255,0.2)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 64)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function pickType() {
  const total = Object.values(WEIGHTS).reduce((a: any, b: any) => a + b, 0)
  let r = Math.random() * total
  for (const t of TYPES) {
    r -= (WEIGHTS as Record<string, number>)[t]!
    if (r <= 0) return t
  }
  return 'comet'
}

export class EventManager {
  [key: string]: any
  constructor({ scene, camera, post, background, onEvent, getFrequency }: any) {
    this.scene = scene
    this.camera = camera
    this.post = post
    this.background = background
    this.onEvent = onEvent
    this.getFrequency = getFrequency
    this.dot = makeDotTexture()
    this.active = []
    this.timer = 16
    this.lastType = null
    this.enabled = true
    this.frequency = 'standard'
  }

  setFrequency(freq: any) {
    this.frequency = freq
    this.enabled = freq !== 'off'
    if (this.enabled) this.timer = Math.min(this.timer, this.range()[0]!)
  }

  range() {
    if (this.frequency === 'frequent') return [16, 28]
    if (this.frequency === 'rare') return [62, 96]
    return [32, 54]
  }

  screenPoint(nx: any, ny: any, dist: any) {
    const cam = this.camera
    const tan = Math.tan(THREE.MathUtils.degToRad(cam.fov * 0.5))
    const aspect = cam.aspect
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0)
    const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1)
    const fwd = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 2).multiplyScalar(-1)
    return cam.position
      .clone()
      .addScaledVector(fwd, dist)
      .addScaledVector(right, nx * dist * tan * aspect)
      .addScaledVector(up, ny * dist * tan)
  }

  spawn(type: any = null) {
    let t = type
    if (!t) {
      t = pickType()
      if (t === this.lastType && Math.random() < 0.7) t = pickType()
    }
    this.lastType = t
    const effect = this.build(t)
    if (!effect) return null
    this.active.push(effect)
    const copy = (EVENT_COPY as Record<string, any>)[t] || EVENT_COPY.comet
    this.onEvent?.({ type: t, ...copy })
    if (t === 'aurora') this.background.pulseAurora(1.1)
    return effect
  }

  build(type: any) {
    switch (type) {
      case 'comet':
        return this.buildComet()
      case 'meteor':
        return this.buildMeteor()
      case 'flare':
        return this.buildFlare()
      case 'signal':
        return this.buildSignal()
      case 'derelict':
        return this.buildDerelict()
      case 'eclipse':
        return this.buildEclipse()
      case 'swarm':
        return this.buildSwarm()
      case 'aurora':
        return this.buildAurora()
      default:
        return null
    }
  }

  add(group: any, duration: any, update: any, dispose: any = null) {
    this.scene.add(group)
    return {
      group,
      t: 0,
      duration,
      update,
      dispose: () => {
        this.scene.remove(group)
        group.traverse((o: any) => {
          if (o.geometry) o.geometry.dispose()
          if (o.material) {
            const mats = Array.isArray(o.material) ? o.material : [o.material]
            mats.forEach((m: any) => {
              if (m.map && m.map !== this.dot) m.map.dispose()
              m.dispose()
            })
          }
        })
        dispose?.()
      }
    }
  }

  buildComet() {
    const g = new THREE.Group()
    const start = this.screenPoint(-1.15, 0.52, 980)
    const end = this.screenPoint(1.1, -0.16, 980)
    const dir = end.clone().sub(start).normalize()
    const side = new THREE.Vector3().crossVectors(dir, this.camera.up).normalize()

    const head = createStarSprite(26, '#cfefff')
    head.position.copy(start)
    g.add(head)

    const tailCount = 110
    const geo = new THREE.BufferGeometry()
    const pos = new Float32Array(tailCount * 3)
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const mat = new THREE.PointsMaterial({
      map: this.dot,
      color: 0xaee6ff,
      size: 3.1,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true
    })
    const tail = new THREE.Points(geo, mat)
    g.add(tail)

    const headPos = start.clone()
    const update = (_dt: any, t: any, progress: any) => {
      const p = Math.min(1, progress)
      const ease = p * p * (3 - 2 * p)
      headPos.copy(start).lerp(end, ease)
      head.position.copy(headPos)
      const fade = Math.min(1, t * 2.2) * Math.min(1, (1 - p) * 5.5)
      head.material.opacity = fade
      mat.opacity = 0.7 * fade
      const arr = geo.attributes.position!.array
      for (let i = 0; i < tailCount; i++) {
        const k = i / tailCount
        const spread = k * 4.2
        arr[i * 3] = headPos.x - dir.x * k * 78 + side.x * Math.sin(t * 2 + i) * spread * 0.12
        arr[i * 3 + 1] = headPos.y - dir.y * k * 78 + side.y * Math.sin(t * 2 + i) * spread * 0.12
        arr[i * 3 + 2] = headPos.z - dir.z * k * 78 + side.z * Math.sin(t * 2 + i) * spread * 0.12
      }
      geo.attributes.position!.needsUpdate = true
    }

    return this.add(g, 11, update)
  }

  buildMeteor() {
    const g = new THREE.Group()
    const origin = this.screenPoint(0.05, 1.35, 520)
    const dir = this.screenPoint(0.45, -1.2, 520).sub(origin).normalize()
    const count = 90
    const geo = new THREE.BufferGeometry()
    const pos = new Float32Array(count * 3)
    const base: any[] = []
    for (let i = 0; i < count; i++) {
      base.push({
        offset: new THREE.Vector3(
          (Math.random() - 0.5) * 260,
          (Math.random() - 0.5) * 120,
          (Math.random() - 0.5) * 120
        ),
        speed: 240 + Math.random() * 360,
        delay: Math.random() * 1.6,
        size: 1.5 + Math.random() * 2.5
      })
      pos[i * 3] = origin.x
      pos[i * 3 + 1] = origin.y
      pos[i * 3 + 2] = origin.z
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const mat = new THREE.PointsMaterial({
      map: this.dot,
      color: 0xffd9aa,
      size: 2.8,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true
    })
    const pts = new THREE.Points(geo, mat)
    g.add(pts)

    const flash = createStarSprite(160, '#ffe2bc')
    flash.position.copy(origin)
    g.add(flash)

    const update = (_dt: any, t: any) => {
      const arr = geo.attributes.position!.array
      for (let i = 0; i < count; i++) {
        const b = base[i]
        const local = Math.max(0, t - b.delay)
        const d = local * b.speed
        arr[i * 3] = origin.x + b.offset.x + dir.x * d
        arr[i * 3 + 1] = origin.y + b.offset.y + dir.y * d
        arr[i * 3 + 2] = origin.z + b.offset.z + dir.z * d
      }
      geo.attributes.position!.needsUpdate = true
      mat.opacity = 0.9 * Math.min(1, t * 3) * Math.min(1, (4.4 - t) * 1.2)
      flash.material.opacity = Math.max(0, 1 - t * 1.5) * 0.9
      flash.scale.setScalar(160 * (0.4 + t * 0.5))
    }

    return this.add(g, 4.6, update)
  }

  buildFlare() {
    const g = new THREE.Group()
    const pos = this.background.sunPos.clone().add(new THREE.Vector3(-90, -40, 120))
    const glow = createStarSprite(980, '#ffd8a8')
    glow.position.copy(pos)
    glow.material.opacity = 0
    g.add(glow)
    const core = createStarSprite(220, '#ffffff')
    core.position.copy(pos)
    g.add(core)

    const update = (_dt: any, _t: any, progress: any) => {
      const p = Math.sin(Math.min(1, progress) * Math.PI)
      glow.material.opacity = p * 0.55
      glow.scale.setScalar(980 * (0.7 + p * 0.6))
      core.scale.setScalar(220 * (1 + p * 0.35))
      this.post.compositeMat.uniforms.uExposure.value = 1.06 + p * 0.16
    }
    return this.add(g, 7.5, update, () => {
      this.post.compositeMat.uniforms.uExposure.value = 1.06
    })
  }

  buildSignal() {
    const g = new THREE.Group()
    const pos = this.screenPoint(-0.52, 0.18, 760)
    const rings: any[] = []
    for (let i = 0; i < 4; i++) {
      const r = new THREE.Mesh(
        new THREE.RingGeometry(1, 1.03, 96),
        new THREE.MeshBasicMaterial({
          color: 0x9ff0d2,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide
        })
      )
      r.position.copy(pos)
      g.add(r)
      rings.push(r)
    }
    const dot = createStarSprite(20, '#a8ffe0')
    dot.position.copy(pos)
    g.add(dot)

    const update = (_dt: any, t: any, progress: any) => {
      const p = Math.min(1, progress)
      rings.forEach((r: any, i: any) => {
        const local = (t * 0.28 + i * 0.25) % 1
        r.scale.setScalar(4 + local * 110)
        r.material.opacity = (1 - local) * 0.45 * Math.min(1, t * 2) * Math.min(1, (1 - p) * 8)
        r.lookAt(this.camera.position)
      })
      dot.material.opacity = 0.45 + Math.sin(t * 6) * 0.25
    }
    return this.add(g, 7, update)
  }

  buildDerelict() {
    const g = new THREE.Group()
    const start = this.screenPoint(-1.2, -0.05, 480)
    const end = this.screenPoint(1.15, 0.22, 480)
    const metal = new THREE.MeshStandardMaterial({ color: 0x2c3238, metalness: 0.75, roughness: 0.48 })
    const dark = new THREE.MeshStandardMaterial({ color: 0x101418, metalness: 0.7, roughness: 0.6 })

    const hull = new THREE.Mesh(new THREE.BoxGeometry(34, 5.5, 8), metal)
    g.add(hull)
    const spine = new THREE.Mesh(new THREE.BoxGeometry(10, 2.4, 5.5), dark)
    spine.position.set(14, 1.4, 0)
    g.add(spine)
    const broken = new THREE.Mesh(new THREE.BoxGeometry(7, 3.2, 6), metal)
    broken.position.set(-15, -1.6, 1.2)
    broken.rotation.z = 0.35
    g.add(broken)
    for (let i = 0; i < 4; i++) {
      const win = new THREE.Mesh(
        new THREE.BoxGeometry(0.8, 0.4, 0.12),
        new THREE.MeshBasicMaterial({
          color: 0xffb877,
          transparent: true,
          opacity: 0.7,
          blending: THREE.AdditiveBlending
        })
      )
      win.position.set(-2 + i * 3.2, 1.2, 4.05)
      g.add(win)
    }
    const blinker = createStarSprite(8, '#ff9d72')
    blinker.position.set(-15, 2.2, 0)
    g.add(blinker)
    const nav = createStarSprite(5, '#8fe6ff')
    nav.position.set(19, -0.6, 0)
    g.add(nav)

    g.position.copy(start)
    g.rotation.set(0.1, 0.4, 0.12)

    const update = (_dt: any, t: any, progress: any) => {
      const p = Math.min(1, progress)
      const e = p * p * (3 - 2 * p)
      g.position.copy(start).lerp(end, e)
      g.rotation.y = 0.4 + t * 0.04
      g.rotation.z = 0.12 + Math.sin(t * 0.4) * 0.03
      const vis = Math.min(1, t * 2) * Math.min(1, (1 - p) * 4)
      blinker.material.opacity = (Math.sin(t * 5) > 0.4 ? 0.95 : 0.05) * vis
      nav.material.opacity = 0.8 * vis
      g.scale.setScalar(0.9)
    }

    return this.add(g, 19, update)
  }

  buildEclipse() {
    const g = new THREE.Group()
    const start = this.screenPoint(1.25, 0.15, 980)
    const end = this.screenPoint(0.35, 0.42, 980)
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(120, 48, 32),
      new THREE.MeshBasicMaterial({ color: 0x010204 })
    )
    g.add(sphere)
    const rimMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(0.52, 0.82, 0.88) } },
      vertexShader: `
        varying vec3 vN; varying vec3 vW;
        void main(){ vN = normalize(mat3(modelMatrix)*normal); vec4 wp = modelMatrix*vec4(position,1.0); vW=wp.xyz; gl_Position = projectionMatrix*viewMatrix*wp; }
      `,
      fragmentShader: `
        uniform vec3 uColor; varying vec3 vN; varying vec3 vW;
        void main(){ vec3 V = normalize(cameraPosition - vW); float f = pow(1.0 - max(dot(normalize(vN), V), 0.0), 5.0); gl_FragColor = vec4(uColor, f*0.75); }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
    const rim = new THREE.Mesh(new THREE.SphereGeometry(121, 48, 32), rimMat)
    g.add(rim)
    g.position.copy(start)

    const update = (_dt: any, t: any, progress: any) => {
      const p = Math.min(1, progress)
      const e = p * p * (3 - 2 * p)
      g.position.copy(start).lerp(end, e)
      const vis = Math.min(1, t * 1.2) * Math.min(1, (1 - p) * 3)
      sphere.material.opacity = vis
      sphere.material.transparent = true
      rimMat.opacity = vis
    }

    return this.add(g, 17, update)
  }

  buildSwarm() {
    const g = new THREE.Group()
    const start = this.screenPoint(-1.2, 0.5, 640)
    const end = this.screenPoint(1.2, 0.1, 640)
    const ships: any[] = []
    const bodyGeo = new THREE.ConeGeometry(0.7, 4.2, 5)
    bodyGeo.rotateX(Math.PI / 2)
    for (let i = 0; i < 26; i++) {
      const ship = new THREE.Group()
      const mat = new THREE.MeshBasicMaterial({ color: 0x9ab2c0 })
      const body = new THREE.Mesh(bodyGeo, mat)
      ship.add(body)
      const light = createStarSprite(3.2, i % 4 === 0 ? '#ffb877' : '#9fe8ff')
      light.position.z = 2.2
      ship.add(light)
      const offset = new THREE.Vector3(
        (Math.random() - 0.5) * 90,
        (Math.random() - 0.5) * 36,
        (Math.random() - 0.5) * 60
      )
      ship.userData = { offset, delay: Math.random() * 0.5, speed: 0.85 + Math.random() * 0.3 }
      g.add(ship)
      ships.push(ship)
    }

    const update = (_dt: any, t: any, progress: any) => {
      const p = Math.min(1, progress)
      ships.forEach((s: any, i: any) => {
        const local = Math.max(0, Math.min(1, p * s.userData.speed - s.userData.delay * 0.2))
        const pos = start.clone().lerp(end, local).add(s.userData.offset)
        pos.y += Math.sin(t * 0.8 + i) * 1.5
        s.position.copy(pos)
        s.lookAt(end.clone().add(s.userData.offset))
      })
    }

    return this.add(g, 16, update)
  }

  buildAurora() {
    const g = new THREE.Group()
    const update = (_dt: any, _t: any, progress: any) => {
      const p = Math.sin(Math.min(1, progress) * Math.PI)
      this.background.aurora = Math.max(this.background.aurora, p * 1.05)
    }
    return this.add(g, 9, update)
  }

  update(dt: any, _time: any) {
    if (this.enabled) {
      this.timer -= dt
      if (this.timer <= 0) {
        this.spawn()
        const [a, b] = this.range() as [number, number]
        this.timer = a + Math.random() * (b - a)
      }
    }
    for (let i = this.active.length - 1; i >= 0; i--) {
      const e = this.active[i]
      e.t += dt
      e.update(dt, e.t, Math.min(1, e.t / e.duration))
      if (e.t >= e.duration) {
        e.dispose()
        this.active.splice(i, 1)
      }
    }
  }
}
