/* ============================================================
   engine · stations, gates, deck, universe array
   ============================================================ */

import * as THREE from 'three'
import { createStarSprite } from './planets'

const METAL = () => new THREE.MeshStandardMaterial({ color: 0x272d36, metalness: 0.88, roughness: 0.38 })
const DARK = () => new THREE.MeshStandardMaterial({ color: 0x0d1117, metalness: 0.72, roughness: 0.5 })
const STRIP = (color: any = 0xffb877, opacity: any = 1) =>
  new THREE.MeshBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  })

const GATE_ENERGY_FRAG = /* glsl */ `
uniform float uTime;
uniform float uActive;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  vec2 p = vUv - 0.5;
  float r = length(p) * 2.0;
  float a = atan(p.y, p.x);
  float rings = 0.5 + 0.5 * sin(r * 44.0 - uTime * 2.4);
  float swirl = 0.5 + 0.5 * sin(a * 9.0 + r * 18.0 - uTime * 3.2);
  float core = pow(max(0.0, 1.0 - r), 3.0);
  float alpha = smoothstep(1.0, 0.55, r) * (0.035 + rings * 0.05 + swirl * 0.05 + core * 0.18);
  alpha *= (0.35 + uActive * 1.8);
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`

const HOLO_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  vec2 p = vUv - 0.5;
  float r = length(p) * 2.0;
  float ring = smoothstep(0.965, 1.0, sin(r * 34.0 - uTime * 1.6) * 0.5 + 0.5);
  float radial = smoothstep(0.0, 0.1, abs(fract(r * 6.0) - 0.5) - 0.42);
  float sweep = smoothstep(0.0, 0.06, abs(fract(atan(p.y, p.x) / 6.2831 * 12.0 + uTime * 0.04) - 0.5) - 0.44);
  float alpha = (ring * 0.28 + radial * 0.1 + sweep * 0.12) * smoothstep(1.0, 0.35, r);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`

const QUAD_UV_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const ORB_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uActive;
varying vec3 vN;
varying vec3 vW;
varying vec3 vP;
void main() {
  vec3 n = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  float fres = pow(1.0 - abs(dot(n, V)), 2.3);
  float bands = 0.5 + 0.5 * sin(vP.y * 9.0 + uTime * 0.45 + sin(vP.x * 7.0) * 1.2);
  vec3 col = uColor * (0.12 + fres * 1.05 + bands * 0.05);
  float alpha = (0.045 + fres * 0.5 + bands * 0.02) * uActive;
  gl_FragColor = vec4(col, alpha);
}
`

function glowSprite(size: any, color: any) {
  return createStarSprite(size, color)
}

export function createGate(radius: any = 36) {
  const g = new THREE.Group()
  const metal = METAL()
  const dark = DARK()

  const main = new THREE.Mesh(new THREE.TorusGeometry(radius, 1.5, 18, 120), metal)
  g.add(main)

  const outer = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.12, 0.42, 10, 120), metal)
  g.add(outer)

  const lit = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.12, 0.5, 8, 120), STRIP(0xffb877, 0.95))
  lit.scale.set(1.005, 1.005, 0.35)
  g.add(lit)

  const inner = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.86, 0.16, 6, 120), STRIP(0x89e4ff, 0.5))
  g.add(inner)

  // radial trusses
  const armGeo = new THREE.BoxGeometry(1.4, 1.0, radius * 0.16)
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2
    const arm = new THREE.Mesh(armGeo, i % 3 === 0 ? metal : dark)
    arm.position.set(Math.cos(a) * radius * 1.055, Math.sin(a) * radius * 1.055, 0)
    arm.rotation.z = a
    arm.rotation.y = Math.PI / 2
    g.add(arm)
  }

  // spokes / docking arms
  const spokeGeo = new THREE.BoxGeometry(radius * 0.2, 1.1, 1.1)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4
    const s = new THREE.Mesh(spokeGeo, metal)
    s.position.set(Math.cos(a) * radius * 1.02, Math.sin(a) * radius * 1.02, 0)
    s.rotation.z = a
    g.add(s)

    const pod = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.4, 3.8), dark)
    pod.position.set(Math.cos(a) * radius * 1.24, Math.sin(a) * radius * 1.24, 0)
    pod.rotation.z = a
    g.add(pod)

    const podLit = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.16, 0.5), STRIP(0xffc692, 0.9))
    podLit.position.copy(pod.position)
    podLit.position.z += 2.0
    podLit.rotation.z = a
    g.add(podLit)
  }

  // energy aperture
  const energyMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uActive: { value: 0 },
      uColor: { value: new THREE.Color(1.0, 0.66, 0.34) }
    },
    vertexShader: QUAD_UV_VERT,
    fragmentShader: GATE_ENERGY_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  })
  const energy = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.85, 80), energyMat)
  energy.position.z = -0.6
  g.add(energy)

  // beacons
  const beacons = []
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.1
    const sp = glowSprite(5.5, '#ffd2a0')
    sp.position.set(Math.cos(a) * radius * 1.155, Math.sin(a) * radius * 1.155, 0.4)
    g.add(sp)
    beacons.push(sp)
  }

  // central antenna / mast in front
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.5, radius * 0.34, 8), metal)
  mast.position.set(0, -radius * 1.24, 0)
  g.add(mast)
  const mastLight = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 8), STRIP(0xffd0a0, 1))
  mastLight.position.set(0, -radius * 1.42, 0)
  g.add(mastLight)

  g.userData = {
    energyMat,
    beacons,
    setActive(v: any) {
      ;(energyMat.uniforms.uActive as any).value = v
    }
  }

  return g
}

export function createDeck() {
  const g = new THREE.Group()
  const metal = METAL()
  const dark = DARK()

  const base = new THREE.Mesh(new THREE.CylinderGeometry(70, 76, 3.2, 72), metal)
  base.position.y = 0
  g.add(base)

  const floor = new THREE.Mesh(new THREE.CylinderGeometry(66, 66, 0.25, 72), dark)
  floor.position.y = 1.7
  g.add(floor)

  for (const r of [22, 40, 58]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.09, 5, 96), STRIP(0x7fd8e6, 0.35))
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 1.86
    g.add(ring)
  }

  const lineGeo = new THREE.BoxGeometry(0.18, 0.04, 43)
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    const line = new THREE.Mesh(lineGeo, STRIP(0xffb877, 0.22))
    line.position.set(Math.cos(a) * 44, 1.86, Math.sin(a) * 44)
    line.rotation.y = -a + Math.PI / 2
    g.add(line)
  }

  // railing
  const rail = new THREE.Mesh(new THREE.TorusGeometry(70, 0.32, 6, 100, Math.PI * 1.26), metal)
  rail.rotation.x = -Math.PI / 2
  rail.rotation.z = Math.PI * 0.62
  rail.position.y = 6.4
  g.add(rail)

  const postGeo = new THREE.CylinderGeometry(0.18, 0.18, 5, 6)
  for (let i = 0; i < 15; i++) {
    const a = Math.PI * 0.62 + (i / 14) * Math.PI * 1.26
    const post = new THREE.Mesh(postGeo, metal)
    post.position.set(Math.cos(a) * 70, 3.8, -Math.sin(a) * 70)
    g.add(post)
  }

  // consoles around the deck
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.5
    const consoleG = new THREE.Group()
    const body = new THREE.Mesh(new THREE.BoxGeometry(5.4, 1.3, 2.2), dark)
    body.position.y = 2.6
    consoleG.add(body)
    const screen = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.2, 0.9), STRIP(0x84e2ee, 0.55))
    screen.position.set(0, 3.28, 0.3)
    screen.rotation.x = -0.5
    consoleG.add(screen)
    consoleG.position.set(Math.cos(a) * 61, 0, Math.sin(a) * 61)
    consoleG.rotation.y = -a - Math.PI / 2
    g.add(consoleG)
  }

  // holo table
  const table = new THREE.Group()
  const base2 = new THREE.Mesh(new THREE.CylinderGeometry(10, 12, 2.4, 32), metal)
  base2.position.y = 2.4
  table.add(base2)
  const rim = new THREE.Mesh(new THREE.TorusGeometry(10, 0.16, 6, 64), STRIP(0xffb877, 0.8))
  rim.rotation.x = -Math.PI / 2
  rim.position.y = 3.7
  table.add(rim)

  const holoMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0.45, 0.85, 0.95) }
    },
    vertexShader: QUAD_UV_VERT,
    fragmentShader: HOLO_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  })
  const disc = new THREE.Mesh(new THREE.CircleGeometry(11, 64), holoMat)
  disc.rotation.x = -Math.PI / 2
  disc.position.y = 8.2
  table.add(disc)

  const holoPlanet = new THREE.Mesh(
    new THREE.IcosahedronGeometry(3.4, 2),
    new THREE.MeshBasicMaterial({ color: 0x7fe0ec, wireframe: true, transparent: true, opacity: 0.45 })
  )
  holoPlanet.position.y = 12.5
  table.add(holoPlanet)
  const holoGlow = glowSprite(16, '#7fe0ec')
  holoGlow.position.y = 12.5
  table.add(holoGlow)

  table.position.set(28, 0, -20)
  g.add(table)

  // edge lights
  const edge = new THREE.Mesh(new THREE.TorusGeometry(75.5, 0.14, 5, 96), STRIP(0xffb877, 0.55))
  edge.rotation.x = -Math.PI / 2
  edge.position.y = 1.6
  g.add(edge)

  g.userData = { holoMat, holoPlanet, holoGlow, table }
  return g
}

export function createUniverseOrb(colorHex: any = '#e0a061', status: any = 'online') {
  const g = new THREE.Group()
  const color = new THREE.Color(colorHex)
  const active = status === 'online' ? 1 : status === 'maintenance' ? 0.5 : 0.22

  const core = new THREE.Mesh(
    new THREE.SphereGeometry(7.5, 32, 24),
    new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(1.5), transparent: true, opacity: 0.9 })
  )
  g.add(core)

  const shellMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: color },
      uTime: { value: 0 },
      uActive: { value: active }
    },
    vertexShader: `
      varying vec3 vN; varying vec3 vW; varying vec3 vP;
      void main(){
        vN = normalize(mat3(modelMatrix) * normal);
        vP = normalize(position);
        vec4 wp = modelMatrix * vec4(position,1.0);
        vW = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: ORB_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  })
  const shell = new THREE.Mesh(new THREE.SphereGeometry(24, 48, 32), shellMat)
  g.add(shell)

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(33, 0.22, 6, 120),
    new THREE.MeshBasicMaterial({
      color: color.clone().multiplyScalar(0.9),
      transparent: true,
      opacity: 0.4 * active,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  )
  ring.rotation.x = Math.PI * 0.38
  ring.rotation.y = Math.PI * 0.1
  g.add(ring)

  const ring2 = new THREE.Mesh(
    new THREE.TorusGeometry(27, 0.08, 4, 120),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.16 * active,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  )
  ring2.rotation.x = Math.PI * 0.55
  ring2.rotation.y = -0.3
  g.add(ring2)

  const count = 240
  const geo = new THREE.BufferGeometry()
  const pos = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const r = 12 + Math.pow(Math.random(), 0.7) * 26
    const theta = Math.random() * Math.PI * 2
    const phi = Math.acos(Math.random() * 2 - 1)
    pos[i * 3] = Math.sin(phi) * Math.cos(theta) * r
    pos[i * 3 + 1] = Math.cos(phi) * r
    pos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  const pts = new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      color: color.clone().multiplyScalar(1.2),
      size: 0.55,
      transparent: true,
      opacity: 0.55 * active,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true
    })
  )
  g.add(pts)

  const glow = glowSprite(72, colorHex)
  glow.material.opacity = 0.5 * active
  g.add(glow)

  g.userData = { shellMat, ring, ring2, pts, glow, core, active, baseScale: 1 }
  return g
}

export function createOrbitalBelt(_planetRadius: any = 420, radius: any = 560, count: any = 90) {
  const g = new THREE.Group()
  const metal = METAL()

  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 1.6, 8, 160), metal)
  ring.rotation.x = Math.PI / 2
  g.add(ring)

  const rail = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 0.18, 5, 160),
    new THREE.MeshBasicMaterial({
      color: 0xffb877,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  )
  rail.rotation.x = Math.PI / 2
  rail.position.y = 0.2
  g.add(rail)

  const moduleGeo = new THREE.BoxGeometry(3.2, 1.4, 1.4)
  const moduleMat = new THREE.MeshStandardMaterial({
    color: 0x1a2028,
    metalness: 0.8,
    roughness: 0.4,
    emissive: new THREE.Color(0xffa563),
    emissiveIntensity: 0.18
  })
  const modules = new THREE.InstancedMesh(moduleGeo, moduleMat, count)
  const dummy = new THREE.Object3D()
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2
    dummy.position.set(Math.cos(a) * radius, Math.sin(a) * 1.2, Math.sin(a) * radius)
    dummy.rotation.set(0, -a, 0)
    dummy.scale.setScalar(0.7 + Math.random() * 0.8)
    dummy.updateMatrix()
    modules.setMatrixAt(i, dummy.matrix)
  }
  g.add(modules)

  const ships = []
  const shipGeo = new THREE.BoxGeometry(2.4, 0.28, 0.55)
  const shipMat = new THREE.MeshStandardMaterial({ color: 0x9aa4af, metalness: 0.9, roughness: 0.3 })
  for (let i = 0; i < 14; i++) {
    const ship = new THREE.Group()
    const body = new THREE.Mesh(shipGeo, shipMat)
    ship.add(body)
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 6), STRIP(i % 3 === 0 ? 0x8fe6ff : 0xffb877, 1))
    light.position.set(1.2, 0, 0)
    ship.add(light)
    const spr = glowSprite(3.2, i % 3 === 0 ? '#8fe6ff' : '#ffb877')
    spr.position.set(1.2, 0, 0)
    ship.add(spr)
    ship.userData = {
      angle: Math.random() * Math.PI * 2,
      speed: 0.035 + Math.random() * 0.06,
      radius: radius + (Math.random() - 0.5) * 10,
      y: (Math.random() - 0.5) * 4
    }
    g.add(ship)
    ships.push(ship)
  }

  g.userData = { ships }
  return g
}

const AUTH_CONSOLE_FRAG = /* glsl */ `
uniform float uTime;
uniform float uReveal;
uniform float uAspect;
uniform vec3 uAccent;
varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 p = vUv;
  vec2 q = (p - 0.5) * vec2(uAspect, 1.0);
  float edge = smoothstep(0.49, 0.5, max(abs(q.x), abs(q.y)));
  float gridX = smoothstep(0.992, 1.0, abs(sin(p.x * 84.0)));
  float gridY = smoothstep(0.992, 1.0, abs(sin(p.y * 54.0)));
  float grid = max(gridX, gridY);
  float scan = smoothstep(0.0, 0.012, abs(fract(p.y - uTime * 0.045) - 0.5));
  scan = 1.0 - scan;
  float grain = hash21(p * 480.0 + floor(uTime * 8.0));
  vec3 col = mix(vec3(0.028, 0.039, 0.060), vec3(0.008, 0.012, 0.022), p.y);
  col += uAccent * edge * 0.16;
  col += uAccent * grid * 0.035;
  col += uAccent * scan * 0.026;
  col += vec3(grain) * 0.006;
  float alpha = (0.62 + edge * 0.16 + grid * 0.06) * uReveal;
  gl_FragColor = vec4(col, alpha);
}
`

/**
 * 认证场景的全息控制台载体。
 *
 * 只把“材质、边框、扫描线、深度和光晕”放进 Three.js；
 * 输入框/文件选择/密码管理器仍由 DOM 承担，避免把中文输入法、
 * 可访问性和文本清晰度一起塞进 WebGL 纹理。
 */
export function createAuthConsole() {
  const g = new THREE.Group()
  g.renderOrder = 12

  const accent = new THREE.Color(0xffb877)
  const panelMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uReveal: { value: 0 },
      uAspect: { value: 1.35 },
      uAccent: { value: accent }
    },
    vertexShader: QUAD_UV_VERT,
    fragmentShader: AUTH_CONSOLE_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide
  })
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), panelMat)
  panel.renderOrder = 13
  panel.frustumCulled = false
  g.add(panel)

  const backMat = new THREE.MeshBasicMaterial({
    color: 0x05080d,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    depthTest: false
  })
  const back = new THREE.Mesh(new THREE.PlaneGeometry(1.055, 1.055), backMat)
  back.position.z = -0.018
  back.renderOrder = 12
  g.add(back)

  const bars: Array<{ mesh: THREE.Mesh; base: number }> = []
  const barMat = new THREE.MeshBasicMaterial({
    color: 0xffb877,
    transparent: true,
    opacity: 0.8,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false
  })
  const tickMat = new THREE.MeshBasicMaterial({
    color: 0x8fe6ff,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false
  })

  const bar = (w: number, h: number, x: number, y: number, mat: THREE.Material = barMat, base = 0.8) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat)
    mesh.position.set(x, y, 0.012)
    mesh.renderOrder = 14
    g.add(mesh)
    bars.push({ mesh, base })
    return mesh
  }

  // 主边框
  bar(1.07, 0.012, 0, 0.518)
  bar(1.07, 0.012, 0, -0.518)
  bar(0.012, 1.07, 0.522, 0)
  bar(0.012, 1.07, -0.522, 0)

  // 四角 L 形卡扣
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      bar(0.17, 0.016, sx * 0.465, sy * 0.508, barMat, 1)
      bar(0.016, 0.17, sx * 0.522, sy * 0.425, barMat, 1)
    }
  }

  // 外侧刻度：读起来像舰载终端，而不是普通网页卡片
  for (let i = 0; i < 7; i++) {
    const y = -0.39 + i * 0.13
    bar(i % 3 === 0 ? 0.05 : 0.026, 0.004, 0.556, y, tickMat, 0.38)
    bar(i % 3 === 0 ? 0.05 : 0.026, 0.004, -0.556, y, tickMat, 0.38)
  }

  const scanMat = new THREE.MeshBasicMaterial({
    color: 0xffc58d,
    transparent: true,
    opacity: 0.5,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false
  })
  const scan = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 0.004), scanMat)
  scan.position.z = 0.018
  scan.renderOrder = 15
  g.add(scan)

  const halo = glowSprite(1.5, '#ffb877')
  halo.position.z = -0.04
  halo.scale.set(1.42, 1.12, 1)
  halo.material.opacity = 0.12
  halo.renderOrder = 11
  g.add(halo)

  const particleCount = 24
  const particleGeo = new THREE.BufferGeometry()
  const particlePos = new Float32Array(particleCount * 3)
  const particleSeed: number[] = []
  const particleBase: number[] = []
  for (let i = 0; i < particleCount; i++) {
    const side = i % 2 === 0 ? -1 : 1
    const y = (Math.random() - 0.5) * 0.94
    particlePos[i * 3] = side * (0.55 + Math.random() * 0.16)
    particlePos[i * 3 + 1] = y
    particlePos[i * 3 + 2] = -0.02 - Math.random() * 0.06
    particleSeed.push(Math.random() * Math.PI * 2)
    particleBase.push(y)
  }
  particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePos, 3))
  const particleMat = new THREE.PointsMaterial({
    color: 0xffc58d,
    size: 2.2,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.32,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false
  })
  const particles = new THREE.Points(particleGeo, particleMat)
  particles.renderOrder = 15
  g.add(particles)

  g.visible = false
  g.userData = {
    panelMat,
    backMat,
    barMat,
    tickMat,
    scanMat,
    scan,
    halo,
    particles,
    particleMat,
    particleSeed,
    particleBase,
    bars,
    reveal: 0,
    _time: 0
  }
  return g
}

export function createSatellite() {
  const g = new THREE.Group()
  const metal = METAL()
  const dark = DARK()
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.6, 4.2), dark)
  g.add(body)
  const panelMat = new THREE.MeshStandardMaterial({
    color: 0x1b2d3a,
    metalness: 0.55,
    roughness: 0.25,
    emissive: new THREE.Color(0x2b7a8a),
    emissiveIntensity: 0.18
  })
  const panelGeo = new THREE.BoxGeometry(0.12, 3.4, 3.2)
  const p1 = new THREE.Mesh(panelGeo, panelMat)
  p1.position.x = 4.1
  g.add(p1)
  const p2 = p1.clone()
  p2.position.x = -4.1
  g.add(p2)
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3, 6), metal)
  arm.rotation.z = Math.PI / 2
  g.add(arm)
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 6), STRIP(0x89e6ff, 1))
  light.position.set(0, 1.5, 0)
  g.add(light)
  return g
}
