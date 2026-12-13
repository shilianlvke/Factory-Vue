/* ============================================================
   engine · world assembly
   ============================================================ */

import * as THREE from 'three'
import { Post } from './post'
import { Background } from './background'
import { createPlanet, SUN_DIR } from './planets'
import {
  createGate,
  createDeck,
  createUniverseOrb,
  createOrbitalBelt,
  createSatellite,
  createAuthConsole
} from './props'
import { EventManager } from './events'
import { Director } from './director'
import { planetById } from '../state'
import { UNIVERSES } from '../data'
import { createMapNode, createGlowSprite, createTagSprite } from './mapnodes'

const MAP_SPACES = {
  sector: { angle: 180, centerR: 760, camR: 330, halfW: 160, halfH: 105, fov: 40, camY: 150, targetY: 20 },
  system: { angle: 108, centerR: 620, camR: 300, halfW: 118, halfH: 80, fov: 40, camY: 140, targetY: 18 },
  orbit: { angle: 324, centerR: 420, camR: 120, halfW: 98, halfH: 98, fov: 40, camY: 110, targetY: 10 }
}

const QUALITY = {
  ultra: { dpr: 2.0, scale: 1.0, samples: 4 },
  high: { dpr: 1.75, scale: 0.9, samples: 4 },
  balanced: { dpr: 1.4, scale: 0.8, samples: 2 },
  saver: { dpr: 1.1, scale: 0.68, samples: 0 }
}

const MOON_TYPE = {
  id: 'moon',
  colors: {
    ocean: '#2e3338',
    land: '#7f8588',
    high: '#c2c8ca',
    ice: '#e1e8ea',
    cloud: '#9ba3a7',
    atmo: '#8aa6ae'
  }
}

export class World {
  [key: string]: any
  constructor(canvas: any) {
    this.canvas = canvas
    this.quality = 'high'
    this.paused = false
    this.frameHooks = []
    this.onEvent = null
    this.fps = 60
    this._fpsAccum = 0
    this._fpsFrames = 0
    this._last = performance.now()

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
      preserveDrawingBuffer: false
    })
    this.renderer.setClearColor(0x03050a, 1)
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace
    this.renderer.toneMapping = THREE.NoToneMapping
    this.renderer.shadowMap.enabled = false
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY.high.dpr))
    this.renderer.setSize(window.innerWidth, window.innerHeight, false)

    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.4, 16000)

    this.post = new Post(this.renderer)
    this.background = new Background(this.scene, this.renderer)

    this.buildLights()
    this.buildObjects()
    this.buildAnchors()

    this.authConsole = createAuthConsole()
    this.authPanelRect = null
    this.authPanelReveal = 0
    this.authPanelTarget = 0
    this.scene.add(this.authConsole)

    this.director = new Director({
      camera: this.camera,
      anchors: this.anchors,
      post: this.post,
      background: this.background
    })
    this.director.gate = this.gate

    this.events = new EventManager({
      scene: this.scene,
      camera: this.camera,
      post: this.post,
      background: this.background,
      onEvent: (e: any) => this.onEvent?.(e),
      getFrequency: () => this.events.frequency
    })

    this.resize()
    this.applyQuality(this.quality)
    this.bind()
  }

  buildLights() {
    this.scene.add(new THREE.AmbientLight(0x2a3644, 0.7))
    this.scene.add(new THREE.HemisphereLight(0x3b4b5c, 0x080a0e, 0.45))

    const key = new THREE.DirectionalLight(0xffefd6, 3.0)
    key.position.copy(SUN_DIR).multiplyScalar(1600)
    this.scene.add(key)
    this.keyLight = key

    const rim = new THREE.DirectionalLight(0x6fb4cc, 0.55)
    rim.position.set(-900, 500, 900)
    this.scene.add(rim)

    const gateLight = new THREE.PointLight(0xffa968, 900, 420, 2)
    gateLight.position.set(-500, 58, -380)
    this.scene.add(gateLight)
    this.gateLight = gateLight

    const deckLight = new THREE.PointLight(0x7fd8e6, 480, 300, 2)
    deckLight.position.set(176, 22, -448)
    this.scene.add(deckLight)
    this.deckLight = deckLight

    const previewLight = new THREE.PointLight(0xffb877, 700, 900, 2)
    previewLight.position.set(520, 120, 420)
    this.scene.add(previewLight)
    this.previewLight = previewLight
  }

  buildObjects() {
    // hero world
    this.hero = createPlanet({
      radius: 58,
      type: planetById('verdant'),
      seed: 1.7,
      segments: 112,
      ring: [1.34, 1.94],
      ringColor: '#cba474',
      ringOpacity: 0.3,
      cloudOpacity: 0.32
    })
    this.hero.group.position.set(168, 52, -300)
    this.hero.group.rotation.set(0.27, 0.34, 0.18)
    this.scene.add(this.hero.group)

    this.moon = createPlanet({
      radius: 4.4,
      type: MOON_TYPE,
      seed: 2.1,
      segments: 32,
      cloudOpacity: 0.06
    })
    this.moon.group.position.set(55, 26, -210)
    this.scene.add(this.moon.group)

    this.satHero = createSatellite()
    this.satHero.position.set(246, 96, -278)
    this.satHero.scale.setScalar(0.9)
    this.scene.add(this.satHero)

    // gate / auth
    this.gate = createGate(42)
    this.gate.position.set(-560, 58, -380)
    this.gate.rotation.set(0.03, 0.06, -0.05)
    this.scene.add(this.gate)

    this.authPlanet = createPlanet({
      radius: 24,
      type: planetById('verdant'),
      seed: 3.4,
      segments: 80,
      cloudOpacity: 0.34
    })
    this.authPlanet.group.position.set(-500, 62, -300)
    this.authPlanet.group.rotation.set(0.16, 0.4, 0.12)
    this.scene.add(this.authPlanet.group)

    this.authMoon = createPlanet({
      radius: 2.4,
      type: MOON_TYPE,
      seed: 4.8,
      segments: 24,
      cloudOpacity: 0.02
    })
    this.authMoon.group.position.set(-446, 142, -314)
    this.scene.add(this.authMoon.group)

    this.backdropPlanet = createPlanet({
      radius: 96,
      type: planetById('arid'),
      seed: 6.9,
      segments: 72,
      cloudOpacity: 0.16,
      atmosphere: 0.7
    })
    this.backdropPlanet.group.position.set(-1120, 178, -860)
    this.backdropPlanet.group.visible = false
    this.scene.add(this.backdropPlanet.group)

    this.satAuth = createSatellite()
    this.satAuth.position.set(-548, 46, -336)
    this.satAuth.rotation.set(0.2, 0.6, 0.1)
    this.scene.add(this.satAuth)

    // command deck
    this.deck = createDeck()
    this.deck.position.set(150, 0, -430)
    this.deck.rotation.y = -0.12
    this.scene.add(this.deck)

    this.deckPlanet = createPlanet({
      radius: 104,
      type: planetById('pelagic'),
      seed: 8.1,
      segments: 96,
      ring: [1.25, 1.62],
      ringColor: '#7fa9ba',
      ringOpacity: 0.22,
      cloudOpacity: 0.5
    })
    this.deckPlanet.group.position.set(388, 62, -828)
    this.deckPlanet.group.rotation.set(0.1, 0.2, 0.1)
    this.scene.add(this.deckPlanet.group)

    this.deckSat = createSatellite()
    this.deckSat.position.set(266, 66, -560)
    this.deckSat.scale.setScalar(1.3)
    this.scene.add(this.deckSat)

    // universe array
    this.universeOrbs = []
    const orbPos = [
      [-762, 66, 142],
      [-600, 74, 62],
      [-438, 64, -18]
    ]
    UNIVERSES.forEach((u: any, i: any) => {
      const orb = createUniverseOrb(i === 0 ? '#e0a061' : i === 1 ? '#8adbe6' : '#a99ad6', u.status)
      orb.position.set(...(orbPos[i] as [number, number, number]))
      orb.userData.index = i
      this.scene.add(orb)
      this.universeOrbs.push(orb)
    })

    this.universePlanet = createPlanet({
      radius: 150,
      type: planetById('relic'),
      seed: 9.7,
      segments: 80,
      cloudOpacity: 0.18,
      atmosphere: 0.8
    })
    this.universePlanet.group.position.set(-930, 220, -420)
    this.universePlanet.group.visible = false
    this.scene.add(this.universePlanet.group)

    // preview: low orbit colony
    this.previewPlanet = createPlanet({
      radius: 320,
      type: planetById('verdant'),
      seed: 2.2,
      segments: 128,
      cloudOpacity: 0.1,
      atmosphere: 1.2
    })
    this.previewPlanet.group.position.set(250, -520, 0)
    this.previewPlanet.group.rotation.set(0.1, 0.2, 0.05)
    this.scene.add(this.previewPlanet.group)

    this.belt = createOrbitalBelt(330, 420, 80)
    this.belt.position.copy(this.previewPlanet.group.position)
    this.belt.visible = false
    this.scene.add(this.belt)

    this.previewSat = createSatellite()
    this.previewSat.position.set(560, 96, 320)
    this.previewSat.scale.setScalar(2.4)
    this.previewSat.rotation.set(0.2, 0.7, 0.1)
    this.previewSat.visible = false
    this.scene.add(this.previewSat)
  }

  buildAnchors() {
    const V = (x: any, y: any, z: any) => new THREE.Vector3(x, y, z)
    this.anchors = {
      brand: { pos: V(0, 28, 210), target: V(24, 34, -120), fov: 40, drift: 1 },
      auth: { pos: V(-290, 62, -30), target: V(-455, 56, -330), fov: 40, drift: 0.7 },
      hub: { pos: V(250, 92, -250), target: V(40, 34, -540), fov: 42, drift: 0.6 },
      homeworld: { pos: V(120, 140, -170), target: V(20, 30, -560), fov: 44, drift: 0.5 },
      universe: { pos: V(-600, 90, 520), target: V(-600, 66, 160), fov: 42, drift: 0.5 },
      archive: { pos: V(-680, 92, 520), target: V(-680, 66, 160), fov: 42, drift: 0.5 },
      preview: { pos: V(600, 100, 560), target: V(380, 40, 220), fov: 46, drift: 0.4 }
    }

    this.labelPoints = {
      planet: this.deckPlanet.group.position.clone(),
      deck: this.deck.position.clone().add(new THREE.Vector3(20, 10, 0)),
      holo: this.deck.position.clone().add(new THREE.Vector3(78, 12, -70))
    }

    this.relocateSceneRigs()
  }

  relocateSceneRigs() {
    const Y = new THREE.Vector3(0, 1, 0)
    const RING = 2200
    const rotateXZ = (x: any, z: any, yaw: any) => ({
      x: x * Math.cos(yaw) + z * Math.sin(yaw),
      z: -x * Math.sin(yaw) + z * Math.cos(yaw)
    })
    const rigs: any[] = [
      { id: 'brand', angle: 0, pivot: new THREE.Vector3(168, 0, -300), anchors: ['brand'], objects: [this.hero.group, this.moon.group, this.satHero] },
      { id: 'auth', angle: 72, pivot: new THREE.Vector3(-510, 0, -335), anchors: ['auth'], objects: [this.gate, this.authPlanet.group, this.authMoon.group, this.satAuth, this.gateLight] },
      { id: 'hub', angle: 144, pivot: new THREE.Vector3(270, 0, -600), anchors: ['hub'], objects: [this.deck, this.deckPlanet.group, this.deckSat, this.deckLight] },
      { id: 'universe', angle: 216, pivot: new THREE.Vector3(-600, 0, 40), anchors: ['universe', 'archive'], objects: [...this.universeOrbs] },
      { id: 'preview', angle: 288, pivot: new THREE.Vector3(250, 0, 0), anchors: ['preview'], objects: [this.previewPlanet.group, this.belt, this.previewSat, this.previewLight] }
    ]
    for (const rig of rigs) {
      const angle = (rig.angle * Math.PI) / 180
      const cx = Math.cos(angle) * RING
      const cz = Math.sin(angle) * RING
      const cam = this.anchors[rig.anchors[0]].pos
      const yaw =
        Math.atan2(cam.z - rig.pivot.z, cam.x - rig.pivot.x) -
        Math.atan2(-Math.sin(angle), -Math.cos(angle))
      const root = new THREE.Group()
      root.name = `rig:${rig.id}`
      root.position.set(cx, 0, cz)
      root.rotation.y = yaw
      this.scene.add(root)
      for (const obj of rig.objects) {
        if (!obj) continue
        obj.position.set(obj.position.x - rig.pivot.x, obj.position.y, obj.position.z - rig.pivot.z)
        root.add(obj)
        obj.traverse((child: any) => {
          const mats = Array.isArray(child.material) ? child.material : child.material ? [child.material] : []
          for (const mat of mats) {
            if (mat.uniforms?.uSunDir) mat.uniforms.uSunDir.value.copy(SUN_DIR).applyAxisAngle(Y, -yaw)
          }
        })
      }
      for (const id of rig.anchors) {
        const a = this.anchors[id]
        const p = rotateXZ(a.pos.x - rig.pivot.x, a.pos.z - rig.pivot.z, yaw)
        const t = rotateXZ(a.target.x - rig.pivot.x, a.target.z - rig.pivot.z, yaw)
        a.pos.set(cx + p.x, a.pos.y, cz + p.z)
        a.target.set(cx + t.x, a.target.y, cz + t.z)
      }
      rig.root = root
    }

    this.scene.updateMatrixWorld(true)
    const deckWorld = this.deck.getWorldPosition(new THREE.Vector3())
    const hubYaw = rigs.find((rig: any) => rig.id === 'hub')?.root.rotation.y || 0
    this.labelPoints = {
      planet: this.deckPlanet.group.getWorldPosition(new THREE.Vector3()),
      deck: deckWorld.clone().add(new THREE.Vector3(20, 10, 0).applyAxisAngle(Y, hubYaw)),
      holo: deckWorld.clone().add(new THREE.Vector3(78, 12, -70).applyAxisAngle(Y, hubYaw))
    }

    this.mapGroups = {}
    this.mapNodes = []
    this.mapOrbitItems = []
    this.raycaster = new THREE.Raycaster()
    for (const kind of Object.keys(MAP_SPACES)) {
      const space = (MAP_SPACES as any)[kind]
      const rad = (space.angle * Math.PI) / 180
      this.anchors[kind] = {
        pos: new THREE.Vector3(Math.cos(rad) * space.camR, space.camY, Math.sin(rad) * space.camR),
        target: new THREE.Vector3(Math.cos(rad) * space.centerR, space.targetY, Math.sin(rad) * space.centerR),
        fov: space.fov,
        drift: 0.35
      }
    }
  }

  mapSpace(kind: string) {
    const space = (MAP_SPACES as any)[kind]
    const rad = (space.angle * Math.PI) / 180
    return {
      ...space,
      rad,
      center: new THREE.Vector3(Math.cos(rad) * space.centerR, 0, Math.sin(rad) * space.centerR),
      tangent: new THREE.Vector3(-Math.sin(rad), 0, Math.cos(rad))
    }
  }

  clearMapField(kind: string) {
    const group = this.mapGroups?.[kind]
    if (!group) return
    this.scene.remove(group)
    group.traverse((child: any) => {
      child.userData?.canvasTexture?.dispose?.()
      const mats = Array.isArray(child.material) ? child.material : child.material ? [child.material] : []
      for (const mat of mats) {
        mat.map?.dispose?.()
        mat.dispose?.()
      }
      child.geometry?.dispose?.()
    })
    delete this.mapGroups[kind]
    this.mapNodes = (this.mapNodes || []).filter((node: any) => node.userData.mapKind !== kind)
    if (kind === 'orbit') this.mapOrbitItems = []
  }

  showSectorField(regions: any[]) {
    this.clearMapField('sector')
    const space = this.mapSpace('sector')
    const group = new THREE.Group()
    group.position.copy(space.center)
    const xs = regions.map((item: any) => item.center?.x ?? 0)
    const ys = regions.map((item: any) => item.center?.y ?? 0)
    const minX = Math.min(...xs)
    const maxX = Math.max(...xs)
    const minY = Math.min(...ys)
    const maxY = Math.max(...ys)
    const nodes: any[] = []
    for (const region of regions) {
      const u = ((region.center?.x ?? 0) - (minX + maxX) / 2) / Math.max(1, maxX - minX) * space.halfW * 2
      const v = ((region.center?.y ?? 0) - (minY + maxY) / 2) / Math.max(1, maxY - minY) * space.halfH * 2
      const node = createMapNode({
        title: String(region.region).padStart(2, '0'),
        subtitle: region.name,
        accent: '#e0a061',
        width: 64,
        height: 32
      })
      node.position.set(space.tangent.x * u, v, space.tangent.z * u)
      node.userData.mapKind = 'sector'
      node.userData.mapId = region.region
      node.userData.baseScale = node.scale.clone()
      group.add(node)
      nodes.push(node)
    }
    this.scene.add(group)
    this.mapGroups.sector = group
    this.mapNodes.push(...nodes)
  }

  showSystemField(region: any) {
    this.clearMapField('system')
    const space = this.mapSpace('system')
    const group = new THREE.Group()
    group.position.copy(space.center)
    const systems = region.systems || []
    const xs = systems.map((item: any) => item.coords?.x ?? 0)
    const ys = systems.map((item: any) => item.coords?.y ?? 0)
    const minX = Math.min(...xs)
    const maxX = Math.max(...xs)
    const minY = Math.min(...ys)
    const maxY = Math.max(...ys)
    const nodes: any[] = []
    for (const system of systems) {
      const u = ((system.coords?.x ?? 0) - (minX + maxX) / 2) / Math.max(1, maxX - minX) * space.halfW * 2
      const v = ((system.coords?.y ?? 0) - (minY + maxY) / 2) / Math.max(1, maxY - minY) * space.halfH * 2
      const accent = system.danger >= 3 ? '#e0715c' : system.danger === 2 ? '#e0b061' : '#8adbe6'
      const node = createMapNode({
        title: String(system.index).padStart(2, '0'),
        subtitle: system.name,
        accent,
        width: 34,
        height: 16,
        danger: system.danger
      })
      node.position.set(space.tangent.x * u, v, space.tangent.z * u)
      node.userData.mapKind = 'system'
      node.userData.mapId = system.index
      node.userData.baseScale = node.scale.clone()
      group.add(node)
      nodes.push(node)
    }
    this.scene.add(group)
    this.mapGroups.system = group
    this.mapNodes.push(...nodes)
  }

  showOrbitField(profiles: any[]) {
    this.clearMapField('orbit')
    const space = this.mapSpace('orbit')
    const group = new THREE.Group()
    group.position.copy(space.center)

    const star = new THREE.Mesh(
      new THREE.SphereGeometry(5, 32, 24),
      new THREE.MeshBasicMaterial({ color: 0xfff1cf })
    )
    group.add(star)
    const flare = createGlowSprite('#ffd9a0', 34)
    group.add(flare)

    const items: any[] = []
    const nodes: any[] = []
    const count = profiles.length
    for (let i = 0; i < count; i++) {
      const radius = 26 + (i * (space.halfW - 26)) / Math.max(1, count - 1)
      const points: any[] = []
      for (let s = 0; s <= 96; s++) {
        const a = (s / 96) * Math.PI * 2
        const u = Math.cos(a) * radius
        const v = Math.sin(a) * radius
        points.push(new THREE.Vector3(space.tangent.x * u, v, space.tangent.z * u))
      }
      const ring = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(points),
        new THREE.LineBasicMaterial({ color: 0xe0a061, transparent: true, opacity: 0.18 })
      )
      group.add(ring)

      const angle = Math.PI * 0.35 + i * 0.55
      const u = Math.cos(angle) * radius
      const v = Math.sin(angle) * radius
      const profile = profiles[i]
      const planet = createPlanet({
        radius: 3.4 + (i % 3) * 0.8,
        type: planetById(profile.biome),
        seed: 1.2 + i * 1.7,
        segments: 32,
        cloudOpacity: 0.24
      })
      planet.group.position.set(space.tangent.x * u, v, space.tangent.z * u)
      group.add(planet.group)

      const tag = createTagSprite(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][i] || String(i + 1), '#e0a061', 16, 8)
      tag.position.copy(planet.group.position).add(new THREE.Vector3(0, 9.5, 0))
      group.add(tag)

      const hit = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, opacity: 0, depthWrite: false }))
      hit.scale.set(12, 12, 1)
      hit.position.copy(planet.group.position)
      hit.userData.mapKind = 'orbit'
      hit.userData.mapId = i + 1
      group.add(hit)
      nodes.push(hit)

      items.push({ index: i + 1, planet, ring, tag, hit, radius })
    }

    this.scene.add(group)
    this.mapGroups.orbit = group
    this.mapNodes.push(...nodes)
    this.mapOrbitItems = items
  }

  selectOrbit(index: number) {
    for (const item of this.mapOrbitItems || []) {
      const on = item.index === index
      item.planet.group.scale.setScalar(on ? 1.22 : 1)
      item.ring.material.opacity = on ? 0.55 : 0.18
      item.tag.material.color.set(on ? 0xffffff : 0xbfa98c)
    }
  }

  pickMapNode(clientX: number, clientY: number) {
    const nodes = this.mapNodes || []
    if (!nodes.length) return null
    const rect = this.renderer.domElement.getBoundingClientRect()
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    )
    this.raycaster.setFromCamera(ndc, this.camera)
    const hits = this.raycaster.intersectObjects(nodes, false)
    const hit = hits.find((item: any) => item.object?.visible)
    if (!hit) return null
    return { ...hit.object.userData, object: hit.object }
  }

  setMapHover(node: any) {
    const object = node?.object || null
    if (this.hoveredMapNode === object) return
    if (this.hoveredMapNode?.userData?.baseScale) {
      this.hoveredMapNode.scale.copy(this.hoveredMapNode.userData.baseScale)
    }
    this.hoveredMapNode = object
    if (object?.userData?.baseScale && object.userData.mapKind !== 'orbit') {
      object.scale.copy(object.userData.baseScale).multiplyScalar(1.16)
    }
  }

  clearMapHover() {
    if (this.hoveredMapNode?.userData?.baseScale) {
      this.hoveredMapNode.scale.copy(this.hoveredMapNode.userData.baseScale)
    }
    this.hoveredMapNode = null
  }

  bind() {
    this._onResize = () => this.resize()
    window.addEventListener('resize', this._onResize)
    this._onVisibility = () => {
      this.paused = document.hidden
      this._last = performance.now()
    }
    document.addEventListener('visibilitychange', this._onVisibility)
  }

  resize() {
    const w = window.innerWidth
    const h = window.innerHeight
    const q = (QUALITY as Record<string, any>)[this.quality] || QUALITY.high
    const dpr = Math.min(window.devicePixelRatio || 1, q.dpr)
    this.renderer.setPixelRatio(dpr)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.post.resize(w, h, dpr, q.scale, q.samples)
    this.background.setPixelRatio(dpr)
    // short laptop screens: keep the command-deck rim below the HUD stack
    if (this.deck) this.deck.position.y = h < 740 ? -45 : 0
    // and keep the preview horizon below the dashboard, not through it
    if (this.previewPlanet) this.previewPlanet.group.position.y = h < 780 ? -570 : -520
  }

  applyQuality(quality: any) {
    this.quality = (QUALITY as Record<string, any>)[quality] ? quality : 'high'
    const q = (QUALITY as Record<string, any>)[this.quality]
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.dpr))
    this.renderer.setSize(window.innerWidth, window.innerHeight, false)
    this.post.setQuality(this.quality)
    this.post.resize(
      window.innerWidth,
      window.innerHeight,
      Math.min(window.devicePixelRatio || 1, q.dpr),
      q.scale,
      q.samples
    )
    this.background.setQuality(this.quality)
    this.background.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.dpr))
  }

  setAuthPanelRect(rect: any) {
    this.authPanelRect = rect && rect.w > 1 && rect.h > 1 ? { ...rect } : null
  }

  updateAuthPanel(dt: any, time: any) {
    const panel = this.authConsole
    if (!panel) return
    const target = this.authPanelTarget
    const k = 1 - Math.exp(-dt * (target > 0 ? 3.6 : 7.5))
    this.authPanelReveal += (target - this.authPanelReveal) * k
    if (this.authPanelReveal < 0.002 && target === 0) {
      panel.visible = false
      this.authPanelRect = null
      return
    }
    if (!this.authPanelRect) {
      panel.visible = false
      this.authPanelReveal = 0
      return
    }
    panel.visible = true

    const rect = this.authPanelRect
    const vw = Math.max(1, window.innerWidth)
    const vh = Math.max(1, window.innerHeight)
    const cx = ((rect.x + rect.w * 0.5) / vw) * 2 - 1
    const cy = -(((rect.y + rect.h * 0.5) / vh) * 2 - 1)
    const dist = 18
    const halfH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) * dist
    const halfW = halfH * this.camera.aspect
    const worldW = (rect.w / vw) * 2 * halfW
    const worldH = (rect.h / vh) * 2 * halfH
    const center = new THREE.Vector3(cx * halfW, cy * halfH, -dist)
      .applyQuaternion(this.camera.quaternion)
      .add(this.camera.position)
    const reveal = this.authPanelReveal
    const scale = 0.94 + reveal * 0.06

    panel.position.copy(center)
    panel.quaternion.copy(this.camera.quaternion)
    panel.scale.set(worldW * scale, worldH * scale, 1)

    const ud = panel.userData
    ud.panelMat.uniforms.uTime.value = time
    ud.panelMat.uniforms.uReveal.value = reveal
    ud.panelMat.uniforms.uAspect.value = rect.w / Math.max(rect.h, 1)
    ud.backMat.opacity = 0.82 * reveal
    ud.barMat.opacity = 0.8 * reveal
    ud.tickMat.opacity = 0.42 * reveal
    ud.scanMat.opacity = 0.5 * reveal
    ud.halo.material.opacity = 0.12 * reveal
    ud.particleMat.opacity = 0.32 * reveal
    ud.scan.position.y = -0.5 + ((time * 0.11) % 1)
    const attr = ud.particles.geometry.attributes.position
    for (let i = 0; i < ud.particleSeed.length; i++) {
      attr.array[i * 3 + 1] = ud.particleBase[i] + Math.sin(time * 0.8 + ud.particleSeed[i]) * 0.014
    }
    attr.needsUpdate = true
  }

  setScene(scene: any) {
    this.authPanelTarget = scene === 'auth' ? 1 : 0
    if (scene === 'auth' && this.authConsole) this.authConsole.visible = true
  }

  setAuthPlanet(typeId: any) {
    const type = planetById(typeId)
    this.authPlanet.setType(type)
    this.authPlanet.group.scale.setScalar(0.92)
    this.authPulse = 1
  }

  setHomeworld(hw: any) {
    if (!hw) return
    const type = planetById(hw.planet)
    this.previewPlanet.setType(type)
  }

  setUniverseFocus(index: any) {
    this.universeOrbs.forEach((orb: any, i: any) => {
      orb.userData.selected = i === index
    })
  }

  addFrameHook(fn: any) {
    this.frameHooks.push(fn)
    return () => {
      this.frameHooks = this.frameHooks.filter((f: any) => f !== fn)
    }
  }

  project(vec: any) {
    const v = vec.clone().project(this.camera)
    return {
      x: (v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-v.y * 0.5 + 0.5) * window.innerHeight,
      visible: v.z > -1 && v.z < 1 && Math.abs(v.x) < 1.15 && Math.abs(v.y) < 1.15
    }
  }

  spawnEvent(type: any = null) {
    return this.events.spawn(type)
  }

  start() {
    this._last = performance.now()
    const loop = () => {
      this.raf = requestAnimationFrame(loop)
      if (this.paused) return
      const now = performance.now()
      let dt = (now - this._last) / 1000
      this._last = now
      dt = Math.min(dt, 0.05)
      this.time = (this.time || 0) + dt

      this.director.update(dt, this.time)
      this.background.update(dt, this.time)
      this.updateAuthPanel(dt, this.time)
      this.hero.update(dt, this.time)
      this.moon.update(dt, this.time)
      this.authPlanet.update(dt, this.time)
      this.authMoon.update(dt, this.time)
      this.backdropPlanet.update(dt, this.time)
      this.deckPlanet.update(dt, this.time)
      this.universePlanet.update(dt, this.time)
      this.previewPlanet.update(dt, this.time)

      if (this.authPulse) {
        this.authPulse = Math.max(0, this.authPulse - dt * 1.4)
        const s = 0.92 + Math.sin((1 - this.authPulse) * Math.PI) * 0.12
        this.authPlanet.group.scale.setScalar(s)
      }

      // deck hologram
      const holo = this.deck.userData
      if (holo.holoPlanet) {
        holo.holoPlanet.rotation.y += dt * 0.25
        holo.holoPlanet.rotation.x += dt * 0.05
        holo.holoMat.uniforms.uTime.value = this.time
        holo.holoGlow.material.opacity = 0.25 + Math.sin(this.time * 2.1) * 0.05
      }

      // satellites
      this.satHero.rotation.y += dt * 0.06
      this.satAuth.rotation.y += dt * 0.09
      this.deckSat.rotation.y += dt * 0.05
      this.previewSat.rotation.y += dt * 0.03

      if (this.mapOrbitItems?.length) {
        this.mapOrbitItems.forEach((item: any, i: any) => {
          item.planet.group.rotation.y += dt * (0.08 + i * 0.01)
        })
      }

      // universe orbs
      this.universeOrbs.forEach((orb: any, i: any) => {
        const u = orb.userData
        u.shellMat.uniforms.uTime.value = this.time
        orb.rotation.y += dt * (0.08 + i * 0.015)
        u.pts.rotation.y -= dt * 0.05
        u.ring.rotation.z += dt * 0.04
        const targetScale = u.selected ? 1.14 : 1.0
        orb.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), Math.min(1, dt * 3))
        const glowTarget = (u.selected ? 0.8 : 0.45) * u.active
        u.glow.material.opacity += (glowTarget - u.glow.material.opacity) * Math.min(1, dt * 3)
      })

      // orbital belt ships
      if (this.belt?.userData?.ships) {
        for (const ship of this.belt.userData.ships) {
          const d = ship.userData
          d.angle += dt * d.speed
          const x = Math.cos(d.angle) * d.radius
          const z = Math.sin(d.angle) * d.radius
          ship.position.set(x, d.y, z)
          ship.rotation.y = -d.angle + Math.PI / 2
        }
      }

      // gate energy idle
      this.gate.userData.energyMat.uniforms.uTime.value = this.time
      const beacons = this.gate.userData.beacons
      beacons.forEach((b: any, i: any) => {
        b.material.opacity = 0.55 + Math.sin(this.time * 2.2 + i * 0.7) * 0.35
      })

      this.events.update(dt, this.time)

      for (const fn of this.frameHooks) fn(dt, this.time, this)

      this.post.render(this.scene, this.camera, this.time)

      // fps
      this._fpsAccum += dt
      this._fpsFrames++
      if (this._fpsAccum > 0.5) {
        this.fps = Math.round(this._fpsFrames / this._fpsAccum)
        this._fpsAccum = 0
        this._fpsFrames = 0
      }
    }
    this.raf = requestAnimationFrame(loop)
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    window.removeEventListener('resize', this._onResize)
    document.removeEventListener('visibilitychange', this._onVisibility)
    this.post.base?.dispose()
    this.renderer.dispose()
  }
}
